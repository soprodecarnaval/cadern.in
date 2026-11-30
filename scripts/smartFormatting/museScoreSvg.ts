// Reads a part page exported by MuseScore 3 (the hand-formatted corpus, ticket 045) into the page
// geometry of smart formatting (src/lib/smartFormatting/geometry.ts), so the same trim and overlap
// checks run on the hand-formatted page and on the browser's.
//
// MuseScore writes a flat list of `<path>` and `<polyline>` elements, each with the element's class
// ("Note", "Fingering", "StaffText"…) and text drawn as glyph outlines: there is no text and no
// font size, only shapes. Boxes come from the path coordinates (control points included, so curves
// get a slightly larger box). The page is scaled to `widthMm` wide, as the songbook prints it.
import type { Box, BoxKind, PageGeometry, StaffLines, SystemGeometry } from "../../src/lib/smartFormatting/geometry";

/** MuseScore element classes as the Verovio class the browser page has for the same thing. */
const VEROVIO_CLASS: Record<string, string> = {
  Note: "note", Stem: "stem", Beam: "beam", BarLine: "barLine", Fingering: "fing", StaffText: "dir",
  SystemText: "dir", Tempo: "tempo", RehearsalMark: "reh", VoltaSegment: "ending", Jump: "dir",
  Marker: "repeatMark", Accidental: "accid", Articulation: "artic", NoteDot: "dots", Hook: "flag",
  LedgerLine: "ledgerLines", TieSegment: "tie", SlurSegment: "slur", Tuplet: "tupletNum", Clef: "clef",
  KeySig: "keySig", TimeSig: "meterSig", Rest: "rest", MeasureNumber: "mNum", Dynamic: "dynam",
  HairpinSegment: "hairpin", Harmony: "harm", Lyrics: "syl", LyricsLineSegment: "syl", Fermata: "fermata",
  TrillSegment: "trill", GlissandoSegment: "gliss", Bracket: "bracket", InstrumentName: "label",
};
const KIND: Record<string, BoxKind> = {
  fing: "fingering", tempo: "text", dir: "text", reh: "text", mNum: "text", label: "text", harm: "text",
  syl: "text", dynam: "dynamic", hairpin: "dynamic", slur: "curve", tie: "curve", note: "notehead",
  stem: "stem", beam: "line", barLine: "line", ending: "line", ledgerLines: "line",
};
/** The classes the Formatação editor can move, as in geometry.ts. */
const MOVABLE = new Set(["fing", "reh", "tempo", "dir", "repeatMark", "ending"]);
/** MuseScore classes of the markings smart formatting places. */
const MARKINGS = new Set(["Fingering", "StaffText", "SystemText", "Tempo", "RehearsalMark", "VoltaSegment", "Jump", "Marker"]);
/** Text classes drawn in several paths (one per font run) that sit side by side on one line. */
const RUNS = new Set(["StaffText", "SystemText", "Tempo", "Jump", "Marker"]);
/** Classes whose parts (a frame, a hook, a text) are drawn as separate paths, one inside the other. */
const COMPOUND = new Set([...RUNS, "RehearsalMark", "VoltaSegment", "Harmony"]);

type Rect = { x: number; y: number; w: number; h: number };
/** A drawn shape: `path` for glyphs and text outlines, `line` for polylines and polygons. */
export type MuseScoreElement = { museScoreClass: string; rect: Rect; shape?: "path" | "line" };

export type MuseScorePage = {
  geometry: PageGeometry;
  /** The MuseScore class of each box of `geometry`, by box id. */
  museScoreClass: Map<string, string>;
  /** Number of drawn measures on the page, in order of systems. */
  measures: number;
};

const NUMBER = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;

/** The box of an SVG path's points (absolute and relative commands; arcs by their end points). */
export function pathBounds(d: string): Rect | null {
  let x = 0, y = 0, startX = 0, startY = 0;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const add = (px: number, py: number) => {
    minX = Math.min(minX, px); maxX = Math.max(maxX, px); minY = Math.min(minY, py); maxY = Math.max(maxY, py);
  };
  for (const match of d.matchAll(/([MLCQSTHVAZmlcqsthvaz])([^MLCQSTHVAZmlcqsthvaz]*)/g)) {
    const command = match[1];
    const values = (match[2].match(NUMBER) ?? []).map(Number);
    const relative = command === command.toLowerCase();
    switch (command.toUpperCase()) {
      case "Z": x = startX; y = startY; break;
      case "H": for (const value of values) { x = relative ? x + value : value; add(x, y); } break;
      case "V": for (const value of values) { y = relative ? y + value : value; add(x, y); } break;
      case "A":
        for (let i = 0; i + 7 <= values.length; i += 7) {
          x = relative ? x + values[i + 5] : values[i + 5]; y = relative ? y + values[i + 6] : values[i + 6]; add(x, y);
        }
        break;
      default: {
        // M, L, T: pairs; C: three pairs; Q, S: two pairs. Every pair is a point of the outline or
        // a control point; the last one of each segment is the new current point.
        const size = { M: 2, L: 2, T: 2, C: 6, Q: 4, S: 4 }[command.toUpperCase()] ?? 2;
        for (let i = 0; i + size <= values.length; i += size) {
          const baseX = relative ? x : 0, baseY = relative ? y : 0;
          for (let j = 0; j < size; j += 2) {add(baseX + values[i + j], baseY + values[i + j + 1]);}
          x = baseX + values[i + size - 2]; y = baseY + values[i + size - 1];
          if (command.toUpperCase() === "M" && i === 0) { startX = x; startY = y; }
        }
      }
    }
  }
  return Number.isFinite(minX) ? { x: minX, y: minY, w: maxX - minX, h: maxY - minY } : null;
}

const attribute = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? null;

/** `matrix(a,b,c,d,e,f)` or `translate(x,y)` applied to a box (no rotation in MuseScore pages). */
function transformed(rect: Rect, transform: string | null): Rect {
  if (!transform) {return rect;}
  const matrix = /matrix\(([^)]*)\)/.exec(transform)?.[1].match(NUMBER)?.map(Number);
  const translate = /translate\(([^)]*)\)/.exec(transform)?.[1].match(NUMBER)?.map(Number);
  const [a, , , d, e, f] = matrix ?? [1, 0, 0, 1, translate?.[0] ?? 0, translate?.[1] ?? 0];
  const x1 = a * rect.x + e, x2 = a * (rect.x + rect.w) + e, y1 = d * rect.y + f, y2 = d * (rect.y + rect.h) + f;
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
}

/** The classed shapes of a MuseScore SVG page in drawing order, in page units, and its viewBox. */
export function museScoreElements(svg: string): { width: number; height: number; elements: MuseScoreElement[] } {
  const viewBox = (/<svg\b[^>]*\sviewBox="([^"]*)"/.exec(svg)?.[1].match(NUMBER) ?? []).map(Number);
  const [, , width, height] = viewBox;
  if (!(width > 0 && height > 0)) {throw new Error("Not a MuseScore page");}
  const elements: MuseScoreElement[] = [];
  for (const match of svg.matchAll(/<(path|polyline|polygon)\b([^>]*)>/g)) {
    const tag = match[2];
    const museScoreClass = attribute(tag, "class");
    if (!museScoreClass) {continue;}
    let rect: Rect | null;
    if (match[1] === "path") {rect = pathBounds(attribute(tag, "d") ?? "");}
    else {
      const values = (attribute(tag, "points") ?? "").match(NUMBER)?.map(Number) ?? [];
      const xs = values.filter((_, i) => i % 2 === 0), ys = values.filter((_, i) => i % 2 === 1);
      rect = xs.length ? { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) } : null;
    }
    if (rect) {elements.push({ museScoreClass, rect: transformed(rect, attribute(tag, "transform")), shape: match[1] === "path" ? "path" : "line" });}
  }
  return { width, height, elements };
}

const area = (rect: Rect) => Math.max(rect.w, 0) * Math.max(rect.h, 0);
const intersection = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const union = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

/**
 * Joins the shapes of one element: consecutive shapes of a compound class when one lies inside the
 * other (a rehearsal mark's frame and letter), for texts, runs on the same line less than `gap`
 * apart (a tempo's note and "= 120"), and for voltas, the lines that follow the number on the same
 * line (MuseScore draws the number, then the hooks and the line; a new number starts a new volta).
 */
export function mergeElements(elements: readonly MuseScoreElement[], gap: number): MuseScoreElement[] {
  const merged: MuseScoreElement[] = [];
  for (const element of elements) {
    const previous = merged.at(-1);
    if (previous && previous.museScoreClass === element.museScoreClass && COMPOUND.has(element.museScoreClass)) {
      const a = previous.rect, b = element.rect;
      const smaller = Math.min(area(a), area(b));
      const inside = smaller > 0 ? intersection(a, b) / smaller >= 0.8 : intersection(a, b) > 0 || (b.x >= a.x && b.x + b.w <= a.x + a.w && b.y >= a.y && b.y + b.h <= a.y + a.h);
      const sameLine = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) >= 0.5 * Math.min(a.h, b.h);
      const near = Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w) <= gap;
      const voltaLine = element.museScoreClass === "VoltaSegment" && element.shape === "line" &&
        Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) >= 0 && Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w) <= 2 * gap;
      if (inside || voltaLine || (RUNS.has(element.museScoreClass) && sameLine && near)) {
        merged[merged.length - 1] = { ...previous, rect: union(a, b) };
        continue;
      }
    }
    merged.push(element);
  }
  return merged;
}

/** Staves from the staff lines: lines closer than twice the smallest gap belong to one staff. */
function stavesOf(lines: readonly Rect[]): { top: number; bottom: number; left: number; right: number; lines: number }[] {
  const sorted = [...lines].sort((a, b) => a.y - b.y);
  const gaps = sorted.slice(1).map((line, i) => line.y - sorted[i].y).filter((gap) => gap > 0.5);
  const smallest = gaps.length ? Math.min(...gaps) : 0;
  const staves: { top: number; bottom: number; left: number; right: number; lines: number }[] = [];
  for (const line of sorted) {
    const last = staves.at(-1);
    if (last && line.y - last.bottom <= smallest * 1.5 + 0.5) {
      last.bottom = line.y; last.left = Math.min(last.left, line.x); last.right = Math.max(last.right, line.x + line.w); last.lines++;
    } else {
      staves.push({ top: line.y, bottom: line.y, left: line.x, right: line.x + line.w, lines: 1 });
    }
  }
  return staves;
}

/**
 * The geometry of a MuseScore part page, in mm on a page `widthMm` wide. Each staff is a system
 * (the corpus parts have one staff); every element goes to the nearest staff. Measures are counted
 * from the barlines that have notes or rests on both sides, so start-repeat barlines after the clef
 * and the final barline do not count; a multi-measure rest is one measure, as it is drawn.
 */
export function readMuseScorePage(svg: string, widthMm: number): MuseScorePage {
  const { width, height, elements } = museScoreElements(svg);
  const mm = widthMm / width;
  const staffLines = elements.filter((element) => element.museScoreClass === "StaffLines").map((element) => element.rect);
  const staves = stavesOf(staffLines);
  const space = (() => {
    const five = staves.filter((staff) => staff.lines === 5).map((staff) => (staff.bottom - staff.top) / 4).sort((a, b) => a - b);
    return five.length ? five[Math.floor(five.length / 2)] : 0;
  })();
  const others = mergeElements(elements.filter((element) => element.museScoreClass !== "StaffLines"), space);
  const nearestStaff = (rect: Rect) => {
    const middle = rect.y + rect.h / 2;
    let best = 0, distance = Infinity;
    staves.forEach((staff, index) => {
      const gap = Math.max(staff.top - middle, middle - staff.bottom, 0);
      if (gap < distance) { distance = gap; best = index; }
    });
    return best;
  };
  const fixed = new Map(others.filter((element) => !MARKINGS.has(element.museScoreClass))
    .map((element) => [element, nearestStaff(element.rect)]));
  // Markings go above the staff they belong to, so one between two staves belongs to the lower one,
  // unless it starts right under the upper one; a fingering goes to the staff with a note under it.
  const markingSystem = (element: MuseScoreElement) => {
    const { rect } = element;
    const middle = rect.y + rect.h / 2;
    const lower = staves.findIndex((staff) => staff.top > middle);
    const upper = lower > 0 ? lower - 1 : lower === -1 ? staves.length - 1 : -1;
    if (lower < 0 || upper < 0 || middle <= staves[upper].bottom) {return nearestStaff(rect);}
    if (element.museScoreClass === "Fingering" || element.museScoreClass === "StaffText") {
      const centre = rect.x + rect.w / 2;
      const under = (system: number) => [...fixed].some(([other, at]) => at === system && other.museScoreClass === "Note" &&
        Math.abs(other.rect.x + other.rect.w / 2 - centre) <= Math.max(other.rect.w, space));
      if (under(lower)) {return lower;}
      if (under(upper)) {return upper;}
    }
    // Markings drawn up to a staff space below a staff are that staff's.
    return rect.y - staves[upper].bottom < space ? upper : lower;
  };
  const placed = others.map((element) => ({ ...element, system: fixed.get(element) ?? markingSystem(element) }));

  // Measure boundaries per system: barline clusters (within a staff space) with notes or rests on
  // both sides.
  const boundaries = staves.map((_, system) => {
    const events = placed.filter((element) => element.system === system && (element.museScoreClass === "Note" || element.museScoreClass === "Rest"))
      .map((element) => element.rect.x + element.rect.w / 2);
    const bars = placed.filter((element) => element.system === system && element.museScoreClass === "BarLine")
      .map((element) => element.rect.x + element.rect.w / 2).sort((a, b) => a - b);
    const clusters: number[][] = [];
    for (const x of bars) {
      const last = clusters.at(-1);
      if (last && x - last[last.length - 1] <= Math.max(space, 1)) {last.push(x);} else {clusters.push([x]);}
    }
    return clusters
      .filter((cluster) => events.some((x) => x < cluster[0]) && events.some((x) => x > cluster[cluster.length - 1]))
      .map((cluster) => (cluster[0] + cluster[cluster.length - 1]) / 2);
  });
  const firstMeasure: number[] = [];
  let measures = 0;
  for (const bars of boundaries) { firstMeasure.push(measures); measures += bars.length + 1; }

  const round = (value: number) => Math.round(value * 100) / 100;
  const museScoreClass = new Map<string, string>();
  const systems: SystemGeometry[] = staves.map((staff): SystemGeometry => ({
    staves: [{ top: round(staff.top * mm), bottom: round(staff.bottom * mm), left: round(staff.left * mm), right: round(staff.right * mm) } satisfies StaffLines],
    elements: [],
  }));
  if (!systems.length) {systems.push({ staves: [], elements: [] });}
  placed.forEach((element, index) => {
    const name = VEROVIO_CLASS[element.museScoreClass] ?? element.museScoreClass.charAt(0).toLowerCase() + element.museScoreClass.slice(1);
    const id = `${element.museScoreClass}-${index}`;
    // A volta starts at its measure's barline and may span several: its measure is the first.
    const at = element.museScoreClass === "VoltaSegment" ? element.rect.x + space : element.rect.x + element.rect.w / 2;
    const measure = staves.length ? firstMeasure[element.system] + (boundaries[element.system] ?? []).filter((x) => x < at).length : -1;
    const box: Box = {
      id, kind: KIND[name] ?? "symbol", class: name,
      x: round(element.rect.x * mm), y: round(element.rect.y * mm), w: round(element.rect.w * mm), h: round(element.rect.h * mm),
      movable: MOVABLE.has(name), measure, system: element.system,
    };
    museScoreClass.set(id, element.museScoreClass);
    systems[element.system].elements.push(box);
  });
  return {
    geometry: { staffSpaceMm: Math.round(space * mm * 1000) / 1000, area: { widthMm, heightMm: round(height * mm) }, systems, clamped: [] },
    museScoreClass,
    measures,
  };
}
