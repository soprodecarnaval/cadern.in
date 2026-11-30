// The markings of a part page, how each sits relative to its anchor, and the pairing of the
// hand-formatted markings with the browser's (ticket 045). Both pages are read into the page
// geometry of src/lib/smartFormatting/geometry.ts first, so this works on boxes only.
import type { Box, PageGeometry, SystemGeometry } from "../../src/lib/smartFormatting/geometry";

export const MARKING_CLASSES = ["fingering", "staffText", "tempo", "rehearsal", "volta", "jump"] as const;
export type MarkingClass = (typeof MARKING_CLASSES)[number];

/** D.S., D.C., Fine/Fim, Coda, Segno and "al …" texts: repeat instructions, not plain directions. */
export const JUMP_TEXT = /\b(d\.?\s?[sc]\.?|da capo|dal segno|fine|fim|to coda|al coda|coda|segno)\b/i;

/** The marking class of a box (Verovio class names, as both readers give them), or null. */
export function markingClassOf(box: Pick<Box, "class">, text: string | null): MarkingClass | null {
  switch (box.class) {
    case "fing": return "fingering";
    case "tempo": return "tempo";
    case "reh": return "rehearsal";
    case "ending": return "volta";
    case "repeatMark": return "jump";
    case "dir": return text && JUMP_TEXT.test(text) ? "jump" : "staffText";
    default: return null;
  }
}

/** Text compared across the two pages: tempo by its numbers, others by letters and digits. */
export function normalizedText(markingClass: MarkingClass, text: string | null | undefined): string | null {
  if (text === null || text === undefined) {return null;}
  const plain = text.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const kept = markingClass === "tempo" ? plain.replace(/[^0-9]/g, "") : plain.replace(/<[^>]*>/g, "").replace(/[^a-z0-9]/g, "");
  // A symbol alone (a segno drawn as a glyph) has no comparable text.
  return kept || null;
}

export type Side = "above" | "below" | "inside";

/** Where a marking sits, in staff spaces: from the staff (dy, positive = clear of it) and from its anchor (dx). */
export type Placement = { side: Side; dy: number; dx: number };

export type Marking = {
  class: MarkingClass;
  box: Box;
  page: number;
  system: number;
  /** Measure index in the part (across pages), from 0; -1 when unknown. */
  measure: number;
  text: string | null;
  placement: Placement;
  /** Digit height of a fingering in mm, when known. */
  digitMm?: number;
};

const round = (value: number, places = 2) => Math.round(value * 10 ** places) / 10 ** places;

/**
 * Placement of a box in its system: the side of the nearest staff and the clearance from it in
 * staff spaces (negative when it reaches into the staff); dx from its anchor: for a fingering the
 * centre of its note (by `startId`, else the notehead below it), for other markings the left edge
 * of the nearest note or rest.
 */
export function placementOf(box: Box, system: SystemGeometry, staffSpaceMm: number): Placement {
  const space = staffSpaceMm > 0 ? staffSpaceMm : 1;
  const middle = box.y + box.h / 2;
  const staff = [...system.staves].sort((a, b) =>
    Math.abs((a.top + a.bottom) / 2 - middle) - Math.abs((b.top + b.bottom) / 2 - middle))[0];
  let side: Side = "inside", dy = 0;
  if (staff) {
    const aboveGap = staff.top - (box.y + box.h), belowGap = box.y - staff.bottom;
    if (middle < staff.top) { side = "above"; dy = aboveGap; }
    else if (middle > staff.bottom) { side = "below"; dy = belowGap; }
    else {dy = Math.max(aboveGap, belowGap);}
  }
  const events = system.elements.filter((element) => element.class === "note" || element.class === "rest");
  let dx = 0;
  if (box.class === "fing") {
    const centre = box.x + box.w / 2;
    const own = box.startId ? events.find((element) => element.id === box.startId) : undefined;
    const below = events.filter((element) => element.class === "note" && element.y >= box.y && Math.abs(element.x + element.w / 2 - centre) <= Math.max(element.w, space));
    const note = own ?? below.sort((a, b) => a.y - b.y)[0] ?? nearest(events, centre, (element) => element.x + element.w / 2);
    if (note) {dx = centre - (note.x + note.w / 2);}
  } else {
    const event = nearest(events, box.x, (element) => element.x);
    if (event) {dx = box.x - event.x;}
  }
  return { side, dy: round(dy / space), dx: round(dx / space) };
}

function nearest(boxes: readonly Box[], x: number, at: (box: Box) => number): Box | undefined {
  let best: Box | undefined, distance = Infinity;
  for (const box of boxes) {
    const gap = Math.abs(at(box) - x);
    if (gap < distance) { distance = gap; best = box; }
  }
  return best;
}

/** Measure of a box drawn across measures (a volta): the measure of the nearest note or rest to its right. */
function measureAt(box: Box, system: SystemGeometry): number {
  if (box.measure >= 0) {return box.measure;}
  const events = system.elements.filter((element) => (element.class === "note" || element.class === "rest") && element.measure >= 0);
  const right = events.filter((element) => element.x >= box.x).sort((a, b) => a.x - b.x)[0];
  return right?.measure ?? nearest(events, box.x, (element) => element.x)?.measure ?? -1;
}

/**
 * The markings of a part's pages in reading order (page, system, x, then bottom to top), with
 * measures counted across pages: `measureCounts[n]` is the number of measures on page n.
 */
export function markingsOf(
  pages: readonly PageGeometry[],
  measureCounts: readonly number[],
  textOf: (box: Box) => string | null,
  digitMmOf: (box: Box) => number | undefined = () => undefined,
  /** The class of a box; by default from its Verovio class and text (markingClassOf). */
  classOf: (box: Box, text: string | null, page: number) => MarkingClass | null = (box, text) => markingClassOf(box, text),
): Marking[] {
  const markings: Marking[] = [];
  let first = 0;
  pages.forEach((page, pageIndex) => {
    page.systems.forEach((system, systemIndex) => {
      const found = system.elements
        .map((box) => ({ box, text: textOf(box) }))
        .map(({ box, text }) => ({ box, text, markingClass: classOf(box, text, pageIndex) }))
        .filter((entry): entry is { box: Box; text: string | null; markingClass: MarkingClass } => entry.markingClass !== null)
        .sort((a, b) => a.box.x - b.box.x || b.box.y - a.box.y);
      for (const { box, text, markingClass } of found) {
        const measure = measureAt(box, system);
        const digitMm = markingClass === "fingering" ? digitMmOf(box) : undefined;
        markings.push({
          class: markingClass, box, page: pageIndex, system: systemIndex,
          measure: measure < 0 ? -1 : first + measure, text,
          placement: placementOf(box, system, page.staffSpaceMm),
          ...(digitMm !== undefined ? { digitMm } : {}),
        });
      }
    });
    first += measureCounts[pageIndex] ?? 0;
  });
  return markings;
}

/**
 * Gives the hand-formatted markings their text from the .mscx, class by class, in order, when the
 * page has as many markings of the class as the file (otherwise the order cannot be trusted).
 */
export function withFileTexts(markings: readonly Marking[], texts: Readonly<Partial<Record<MarkingClass, readonly string[]>>>): Marking[] {
  const byClass = new Map<MarkingClass, Marking[]>();
  for (const found of markings) {byClass.set(found.class, [...(byClass.get(found.class) ?? []), found]);}
  const labelled = new Map<Marking, string>();
  for (const [markingClass, list] of byClass) {
    const source = texts[markingClass];
    if (source && source.length === list.length) {list.forEach((found, index) => labelled.set(found, source[index]));}
  }
  return markings.map((found) => labelled.has(found) ? { ...found, text: labelled.get(found)! } : found);
}

export type MatchedPair = { hand: Marking; rendered: Marking };

export type ClassMatch = {
  hand: number;
  rendered: number;
  matched: number;
  /** Matched pairs in the same measure. */
  sameMeasure: number;
  /** Matched pairs whose texts were both known and equal. */
  sameText: number;
};

export type MatchResult = { pairs: MatchedPair[]; byClass: Record<MarkingClass, ClassMatch> };

/**
 * Pairs the markings of a part, class by class, keeping their order (an alignment like a diff):
 * two markings can pair when their texts agree (or one is unknown; fingerings pair whatever their
 * digits) and their measures are at most `measureSlack` apart. Among alignments with the most pairs, the one with the most pairs in the
 * same measure, then with equal text, wins. Unpaired markings are dropped.
 */
export function matchMarkings(hand: readonly Marking[], rendered: readonly Marking[], measureSlack = 2): MatchResult {
  const pairs: MatchedPair[] = [];
  const byClass = {} as Record<MarkingClass, ClassMatch>;
  for (const markingClass of MARKING_CLASSES) {
    const a = hand.filter((found) => found.class === markingClass);
    const b = rendered.filter((found) => found.class === markingClass);
    const textsOf = (list: readonly Marking[]) => new Map(list.map((found) => [found, normalizedText(markingClass, found.text)]));
    const handTexts = textsOf(a), renderedTexts = textsOf(b);
    const score = (x: Marking, y: Marking): number => {
      const tx = handTexts.get(x) ?? null, ty = renderedTexts.get(y) ?? null;
      // Fingering digits depend on the notation (valves or positions), so they only break ties.
      if (markingClass !== "fingering" && tx !== null && ty !== null && tx !== ty) {return 0;}
      // Equal texts pair across any distance: the hand-formatted page counts a multi-measure rest as
      // one measure, so its measures can lag behind.
      const sameText = markingClass !== "fingering" && tx !== null && tx === ty;
      if (!sameText && x.measure >= 0 && y.measure >= 0 && Math.abs(x.measure - y.measure) > measureSlack) {return 0;}
      // One pair outweighs any number of tie-breaks.
      return 1000 + (x.measure === y.measure && x.measure >= 0 ? 10 : 0) + (tx !== null && tx === ty ? 1 : 0);
    };
    const n = a.length, m = b.length;
    const table = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        const pair = score(a[i], b[j]);
        table[i][j] = Math.max(table[i + 1][j], table[i][j + 1], pair > 0 ? pair + table[i + 1][j + 1] : 0);
      }
    }
    const found: MatchedPair[] = [];
    for (let i = 0, j = 0; i < n && j < m;) {
      const pair = score(a[i], b[j]);
      if (pair > 0 && table[i][j] === pair + table[i + 1][j + 1]) { found.push({ hand: a[i], rendered: b[j] }); i++; j++; }
      else if (table[i][j] === table[i + 1][j]) {i++;}
      else {j++;}
    }
    pairs.push(...found);
    byClass[markingClass] = {
      hand: n, rendered: m, matched: found.length,
      sameMeasure: found.filter((pair) => pair.hand.measure >= 0 && pair.hand.measure === pair.rendered.measure).length,
      sameText: found.filter((pair) => {
        const tx = handTexts.get(pair.hand) ?? null;
        return tx !== null && tx === renderedTexts.get(pair.rendered);
      }).length,
    };
  }
  return { pairs, byClass };
}
