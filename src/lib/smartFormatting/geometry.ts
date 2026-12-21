// Page geometry for smart formatting (ticket 042): a box for every element of a part page drawn by
// the renderer with Verovio's `svgBoundingBoxes`, a four-side trim check and a list of collisions.
//
// Verovio 6.4 writes, as a child of each element, a `<g class="… bounding-box">` that holds one
// transparent `<rect>` in the page's definition units, or nothing. Text is boxed on its
// `<tspan class="text">` (inside the `<text>` of a `fing`, `tempo`, `dir`…), and container elements
// (system, measure, layer, chord) have empty boxes. Sampled text widths agree with the pinned
// Liberation font advances within the 0.3 mm tolerance of ticket 042.
//
// Only DOM Level 2 calls are used (getElementsByTagName, parentNode, childNodes, getAttribute), so
// the functions run on the browser's DOM and on @xmldom/xmldom in tests.

/** How the renderer's placeFingerings moved a fingering after Verovio drew it (page units). */
export type FingeringPlacement = { id: string; dy: number; scale: number; clampedBy: number };

export type BoxKind = "fingering" | "text" | "dynamic" | "curve" | "notehead" | "stem" | "line" | "symbol";

/** An element of the page, in mm from the top-left corner of the page (the fit area). */
export type Box = {
  /** The element's SVG id (Verovio's), "" when it has none. */
  id: string;
  kind: BoxKind;
  /** Verovio's element class: "fing", "tempo", "note", "stem"… */
  class: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** The note a fingering belongs to. */
  startId?: string;
  /** The horizontal stroke of a volta, in page coordinates. */
  voltaLine?: { left: number; right: number; y: number };
  /**
   * A volta bracket's place among the page's brackets in document order, as the 021 editor counts
   * them: a volta broken across systems draws one bracket per system, under one ending id.
   */
  voltaIndex?: number;
  /** Markings the Formatação editor (021) can move: fingerings, tempo, texts, rehearsal marks, segno and coda, voltas. */
  movable: boolean;
  /** Index of the measure on the page, in drawing order; -1 for elements drawn across measures (voltas). */
  measure: number;
  /** Index of the system on the page. */
  system: number;
};

/** A staff of a system: the y of its top and bottom lines and the x range of its lines, in mm. */
export type StaffLines = { top: number; bottom: number; left: number; right: number };

export type SystemGeometry = { staves: StaffLines[]; elements: Box[] };

/** A fingering held at the top of the page lower than it should be: a hidden overflow at the top. */
export type ClampedFingering = { id: string; overflowMm: number };

export type PageGeometry = {
  staffSpaceMm: number;
  /** The page (the fit area) in mm. */
  area: { widthMm: number; heightMm: number };
  systems: SystemGeometry[];
  clamped: ClampedFingering[];
};

export type Side = "top" | "bottom" | "left" | "right";

/** How far, in mm, something goes outside each side of the area (0 = inside), and what does. */
export type Trim = Record<Side, number> & { elements: Record<Side, Box[]> };

export type Overlap = {
  /** The movable element; for two movable elements, the first along x. */
  a: Box;
  b: Box;
  classes: [string, string];
  /** Area of the intersection in staff spaces². */
  area: number;
  /** The shortest move of `a` out of `b`, in mm (one of the two is 0). */
  escape: { dx: number; dy: number };
  /** Vertical distance in mm from `a` to the nearest staff of its system (0 when it reaches into it). */
  staffDistance: number;
};

/** Overflow below this, in mm, is not trimming. */
export const TRIM_TOLERANCE_MM = 0.2;
// Height of a Liberation text box above its baseline, as a share of the box (measured on Verovio 6.4 boxes).
const TEXT_ASCENT = 0.765;

const SVG_CONTAINERS = new Set([
  "mdiv", "score", "system", "measure", "staff", "layer", "chord", "tuplet", "page-margin",
  "pageMilestone", "pageMilestoneEnd", "systemMilestone", "systemMilestoneEnd",
]);
// Mirrors the markings collisionSvg.ts lets the Formatação editor drag.
const MOVABLE = new Set(["fing", "reh", "tempo", "dir", "repeatMark", "ending"]);
const KINDS: Record<string, BoxKind> = {
  fing: "fingering", tempo: "text", dir: "text", reh: "text", mNum: "text", label: "text", labelAbbr: "text",
  harm: "text", verse: "text", syl: "text", dynam: "dynamic", hairpin: "dynamic", slur: "curve", tie: "curve",
  note: "notehead", stem: "stem", beam: "line", barLine: "line", ending: "line", tupletBracket: "line",
  ledgerLines: "line",
};

/** Class pairs that touch by design: never reported as collisions. */
export const BENIGN_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["note", "stem"], ["note", "accid"], ["note", "artic"], ["note", "dots"], ["note", "flag"],
  ["note", "ledgerLines"], ["stem", "flag"], ["stem", "beam"], ["note", "beam"], ["stem", "artic"],
  ["slur", "stem"], ["slur", "note"], ["slur", "beam"], ["slur", "flag"], ["slur", "tie"], ["slur", "artic"],
  ["tie", "note"], ["tie", "stem"], ["tie", "dots"], ["tie", "accid"],
  ["tupletBracket", "tupletNum"], ["tupletBracket", "stem"], ["tupletBracket", "beam"],
  // A volta's hooks stand on the barlines, and the next volta starts where one ends.
  ["ending", "barLine"], ["ending", "ending"],
];
const benign = new Set(BENIGN_PAIRS.flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]));

const classOf = (element: Element) => (element.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
const childElements = (parent: Node): Element[] =>
  Array.from(parent.childNodes).filter((node): node is Element => node.nodeType === 1);
const nameOf = (node: Node) => (node as Element).localName ?? node.nodeName;
const numbers = (value: string | null) => (value ?? "").trim().split(/[\s,]+/).map(Number);
const round = (mm: number) => Math.round(mm * 100) / 100;

/** The nearest ancestor `g` (or `svg`) of a node. */
function groupOf(node: Node): Element | null {
  for (let parent = node.parentNode; parent && parent.nodeType === 1; parent = parent.parentNode) {
    if (nameOf(parent) === "g" || nameOf(parent) === "svg") {return parent as Element;}
  }
  return null;
}

/** The nearest ancestor element that passes `test`. */
function ancestor(node: Node, test: (element: Element) => boolean): Element | null {
  for (let parent = node.parentNode; parent && parent.nodeType === 1; parent = parent.parentNode) {
    if (test(parent as Element)) {return parent as Element;}
  }
  return null;
}

function translationOf(element: Element): [number, number] {
  const translate = /translate\(\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s*\)/.exec(element.getAttribute("transform") ?? "");
  return translate ? [Number(translate[1]), Number(translate[2])] : [0, 0];
}

/** Sum of the `translate(x, y)` transforms of the groups between a node and the definition scale. */
function offsetOf(node: Node, scale: Element): [number, number] {
  let x = 0, y = 0;
  for (let parent = node.parentNode; parent && parent !== scale && parent.nodeType === 1; parent = parent.parentNode) {
    const [dx, dy] = translationOf(parent as Element);
    x += dx;
    y += dy;
  }
  return [x, y];
}

type Rect = { x: number; y: number; w: number; h: number };
const union = (a: Rect | undefined, b: Rect): Rect => {
  if (!a) {return b;}
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

/**
 * The geometry of one page drawn with `svgBoundingBoxes` (the renderer's `boxes[n]`), with the
 * fingerings where placeFingerings moved them.
 */
export function pageGeometry(document: Document, fingerings: readonly FingeringPlacement[] = []): PageGeometry {
  const root = document.documentElement;
  const scale = Array.from(document.getElementsByTagName("svg")).find((svg) => classOf(svg).includes("definition-scale"));
  if (!root || !scale) {throw new Error("Not a Verovio page");}
  const [, , widthMm, heightMm] = numbers(root.getAttribute("viewBox"));
  const [, , unitsWide] = numbers(scale.getAttribute("viewBox"));
  const mm = widthMm / unitsWide;
  if (!(mm > 0)) {throw new Error("Not a Verovio page");}

  const groupNames = new Map<Element, string>();
  const systems = new Map<Element, number>();
  const measures = new Map<Element, number>();
  const staffGroups: Element[] = [];
  const boxGroups: Element[] = [];
  for (const group of Array.from(document.getElementsByTagName("g"))) {
    const classes = classOf(group);
    if (classes.includes("bounding-box")) {
      boxGroups.push(group);
      continue;
    }
    const name = classes[0];
    groupNames.set(group, name);
    if (name === "system") {systems.set(group, systems.size);}
    if (name === "measure") {measures.set(group, measures.size);}
    if (name === "staff") {staffGroups.push(group);}
  }
  const placements = new Map(fingerings.map((placement) => [placement.id, placement]));

  // Staff lines: horizontal paths directly in a staff group, merged across the system's measures
  // (page units until converted).
  const staves = Array.from(systems, () => new Map<number, StaffLines>());
  let staffSpace = NaN;
  for (const staff of staffGroups) {
    const system = ancestor(staff, (element) => systems.has(element));
    const paths = childElements(staff).filter((child) => nameOf(child) === "path");
    const lines = paths
      .map((path) => /^M\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s*L\s*(-?[\d.]+)[\s,]+(-?[\d.]+)$/.exec(path.getAttribute("d") ?? ""))
      .filter((match): match is RegExpExecArray => !!match && match[2] === match[4]);
    if (!system || lines.length < 2) {continue;}
    const [dx, dy] = offsetOf(paths[0], scale);
    const ys = lines.map((line) => Number(line[2]) + dy);
    const xs = lines.flatMap((line) => [Number(line[1]) + dx, Number(line[3]) + dx]);
    const top = Math.min(...ys), bottom = Math.max(...ys);
    if (Number.isNaN(staffSpace)) {staffSpace = (bottom - top) / (lines.length - 1);}
    const merged = staves[systems.get(system)!];
    const known = merged.get(top);
    merged.set(top, { top, bottom, left: Math.min(known?.left ?? Infinity, ...xs), right: Math.max(known?.right ?? -Infinity, ...xs) });
  }

  // Each box rect belongs to the nearest group around its bounding-box group: the element itself,
  // or, for text, the element whose <text> holds it.
  const owners = new Map<Element, Rect>();
  const voltaLines = new Map<Element, NonNullable<Box["voltaLine"]>>();
  // Volta brackets, by their ending group. Verovio gives every segment of a volta broken across
  // systems the box of its last segment (one bounding-box id in each), so such a bracket is measured
  // from its own strokes instead.
  const voltaIndexes = new Map<Element, number>();
  const brackets: [Element, Element][] = [];
  for (const group of groupNames.keys()) {
    const parent = group.parentNode as Element | null;
    if (groupNames.get(group) === "voltaBracket" && parent && groupNames.get(parent) === "ending") {
      voltaIndexes.set(parent, voltaIndexes.size);
      brackets.push([parent, group]);
    }
  }
  const boxIdOf = (ending: Element) => childElements(ending).find((child) => classOf(child).includes("bounding-box"))?.getAttribute("id") ?? "";
  const sharedBoxes = new Map<string, number>();
  for (const [ending] of brackets) {
    const id = boxIdOf(ending);
    if (id) {sharedBoxes.set(id, (sharedBoxes.get(id) ?? 0) + 1);}
  }
  for (const [parent, group] of brackets) {
    if ((sharedBoxes.get(boxIdOf(parent)) ?? 0) > 1) {
      for (const path of childElements(group)) {
        const stroke = nameOf(path) === "path" && /^M\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s*L\s*(-?[\d.]+)[\s,]+(-?[\d.]+)$/.exec(path.getAttribute("d") ?? "");
        if (!stroke) {continue;}
        const [dx, dy] = offsetOf(path, scale);
        const [x1, y1, x2, y2] = stroke.slice(1).map(Number);
        owners.set(parent, union(owners.get(parent), {
          x: Math.min(x1, x2) + dx, y: Math.min(y1, y2) + dy, w: Math.abs(x2 - x1), h: Math.abs(y2 - y1),
        }));
      }
    }
  }
  for (const box of boxGroups) {
    const owner = groupOf(box);
    const ownerClass = owner && (groupNames.get(owner) ?? classOf(owner)[0]);
    if (!owner || SVG_CONTAINERS.has(ownerClass ?? "")) {continue;}
    // The editor moves the printed volta bracket. Verovio stores its box beside it, on the
    // enclosing ending group, so the box needs the bracket's translation too.
    const volta = ownerClass === "ending" ? childElements(owner).find((child) => groupNames.get(child) === "voltaBracket") : undefined;
    const [voltaX, voltaY] = volta ? translationOf(volta) : [0, 0];
    if (volta && !voltaLines.has(owner)) {
      for (const path of childElements(volta)) {
        if (nameOf(path) !== "path") {continue;}
        const line = /^M\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s*L\s*(-?[\d.]+)[\s,]+(-?[\d.]+)$/.exec(path.getAttribute("d") ?? "");
        if (!line || line[2] !== line[4] || line[1] === line[3]) {continue;}
        const [dx, dy] = offsetOf(path, scale);
        const [from, to] = [Number(line[1]), Number(line[3])];
        voltaLines.set(owner, {
          left: round((Math.min(from, to) + dx) * mm),
          right: round((Math.max(from, to) + dx) * mm),
          y: round((Number(line[2]) + dy) * mm),
        });
        break;
      }
    }
    // Measured from its strokes above.
    if (volta && owners.has(owner)) {continue;}
    for (const rect of childElements(box).filter((child) => nameOf(child) === "rect")) {
      const [x, y, w, h] = ["x", "y", "width", "height"].map((name) => Number(rect.getAttribute(name)));
      if (![x, y, w, h].every(Number.isFinite) || (w <= 0 && h <= 0)) {continue;}
      let area: Rect = { x, y, w, h };
      const text = ancestor(rect, (element) => nameOf(element) === "text");
      // A line after a line break (D.C. al Fine) has its own baseline on its <tspan>.
      const line = text && ancestor(rect, (element) => element === text || (nameOf(element) === "tspan" && element.hasAttribute("y")));
      const anchor = line && line !== text ? line : text;
      const tx = Number(anchor?.getAttribute("x") ?? x), ty = Number(anchor?.getAttribute("y") ?? y);
      // Verovio leaves the box of a system's label where the system was before vertical
      // justification: hang a text box that misses its own baseline from that baseline.
      if (text && Number.isFinite(ty) && (ty < y || ty > y + h)) {area = { ...area, y: Math.round(ty - h * TEXT_ASCENT) };}
      const placement = groupNames.get(owner) === "fing" ? placements.get(owner.getAttribute("id") ?? "") : undefined;
      if (placement) {
        // Enlarged about the text's anchor point, then moved to the placed baseline.
        const s = placement.scale;
        area = { x: tx + (area.x - tx) * s, y: ty + (area.y - ty) * s + placement.dy, w: area.w * s, h: area.h * s };
      }
      const [dx, dy] = offsetOf(box, scale);
      owners.set(owner, union(owners.get(owner), { ...area, x: area.x + dx + voltaX, y: area.y + dy + voltaY }));
    }
  }

  const geometry: PageGeometry = {
    staffSpaceMm: round(staffSpace * mm),
    area: { widthMm, heightMm },
    systems: staves.map((merged) => ({
      staves: [...merged.values()].sort((a, b) => a.top - b.top)
        .map((staff) => ({ top: round(staff.top * mm), bottom: round(staff.bottom * mm), left: round(staff.left * mm), right: round(staff.right * mm) })),
      elements: [],
    })),
    clamped: fingerings.filter((placement) => placement.clampedBy > 0)
      .map((placement) => ({ id: placement.id, overflowMm: round(placement.clampedBy * mm) })),
  };
  if (!geometry.systems.length) {geometry.systems.push({ staves: [], elements: [] });}
  for (const [owner, rect] of owners) {
    const name = groupNames.get(owner) ?? classOf(owner)[0];
    const system = ancestor(owner, (element) => systems.has(element));
    const measure = ancestor(owner, (element) => measures.has(element));
    const startId = owner.getAttribute("data-startid")?.replace(/^#/, "");
    const voltaLine = voltaLines.get(owner);
    const voltaIndex = voltaIndexes.get(owner);
    const box: Box = {
      id: owner.getAttribute("id") ?? "", kind: KINDS[name] ?? "symbol", class: name,
      x: round(rect.x * mm), y: round(rect.y * mm), w: round(rect.w * mm), h: round(rect.h * mm),
      ...(startId ? { startId } : {}),
      ...(voltaLine ? { voltaLine } : {}),
      ...(voltaIndex !== undefined ? { voltaIndex } : {}),
      movable: MOVABLE.has(name),
      measure: measure ? measures.get(measure)! : -1,
      system: system ? systems.get(system)! : 0,
    };
    geometry.systems[box.system].elements.push(box);
  }
  return geometry;
}

/**
 * How far the page's elements go outside each side of the area, in mm (0 = inside, within
 * `tolerance`), and which elements do. A fingering clamped at the top counts as top overflow.
 */
export function trimOf(geometry: PageGeometry, tolerance = TRIM_TOLERANCE_MM): Trim {
  const trim: Trim = { top: 0, bottom: 0, left: 0, right: 0, elements: { top: [], bottom: [], left: [], right: [] } };
  const { widthMm, heightMm } = geometry.area;
  const cross = (side: Side, box: Box, overflow: number) => {
    const mm = round(overflow);
    if (mm <= tolerance) {return;}
    trim[side] = Math.max(trim[side], mm);
    if (!trim.elements[side].includes(box)) {trim.elements[side].push(box);}
  };
  const clamped = new Map(geometry.clamped.map((fingering) => [fingering.id, fingering.overflowMm]));
  for (const system of geometry.systems) {
    for (const box of system.elements) {
      cross("top", box, Math.max(-box.y, box.kind === "fingering" ? clamped.get(box.id) ?? 0 : 0));
      cross("bottom", box, box.y + box.h - heightMm);
      cross("left", box, -box.x);
      cross("right", box, box.x + box.w - widthMm);
    }
  }
  return trim;
}

/**
 * Room per note position on the page's most crowded line, in mm: each line's staff width divided by
 * the distinct horizontal positions of its noteheads (a chord is one). Infinity without notes.
 */
export function tightestLineMm(geometry: PageGeometry): number {
  let tightest = Infinity;
  for (const system of geometry.systems) {
    const staff = system.staves[0];
    const positions = new Set(system.elements.filter((box) => box.class === "note").map((box) => Math.round((box.x + box.w / 2) * 2)));
    if (staff && positions.size) {tightest = Math.min(tightest, (staff.right - staff.left) / positions.size);}
  }
  return tightest;
}

/** Shortest of the four moves that take `a` out of `b`. */
function escapeOf(a: Box, b: Box): { dx: number; dy: number } {
  const moves = [
    { dx: b.x - (a.x + a.w), dy: 0 }, { dx: b.x + b.w - a.x, dy: 0 },
    { dx: 0, dy: b.y - (a.y + a.h) }, { dx: 0, dy: b.y + b.h - a.y },
  ];
  const best = moves.reduce((shortest, move) =>
    Math.abs(move.dx + move.dy) < Math.abs(shortest.dx + shortest.dy) ? move : shortest);
  return { dx: round(best.dx), dy: round(best.dy) };
}

function staffDistance(box: Box, staves: readonly StaffLines[]): number {
  let nearest = Infinity;
  for (const staff of staves) {
    const gap = Math.max(staff.top - (box.y + box.h), box.y - staff.bottom, 0);
    nearest = Math.min(nearest, gap);
  }
  return Number.isFinite(nearest) ? round(nearest) : 0;
}

/**
 * Overlaps on the page between a movable element and a fixed one, or two movable ones, found by
 * sweeping each system along x. Pairs that touch by design (BENIGN_PAIRS) are left out.
 */
export function overlapsOf(geometry: PageGeometry): Overlap[] {
  const overlaps: Overlap[] = [];
  const space2 = geometry.staffSpaceMm ** 2;
  for (const system of geometry.systems) {
    const sorted = [...system.elements].sort((a, b) => a.x - b.x || a.y - b.y);
    let active: Box[] = [];
    for (const box of sorted) {
      active = active.filter((other) => other.x + other.w > box.x);
      for (const other of active) {
        if (!other.movable && !box.movable) {continue;}
        if (benign.has(`${other.class}|${box.class}`)) {continue;}
        const w = Math.min(other.x + other.w, box.x + box.w) - box.x;
        const h = Math.min(other.y + other.h, box.y + box.h) - Math.max(other.y, box.y);
        if (w <= 0 || h <= 0) {continue;}
        const [a, b] = other.movable ? [other, box] : [box, other];
        overlaps.push({
          a, b, classes: [a.class, b.class],
          area: Math.round(w * h / space2 * 1000) / 1000,
          escape: escapeOf(a, b),
          staffDistance: staffDistance(a, system.staves),
        });
      }
      active.push(box);
    }
  }
  return overlaps;
}
