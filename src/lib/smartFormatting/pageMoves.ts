// The moves of the collision search (collisions.ts, in mm on the page) as the 021 editor's marking
// moves (collisionSvg.ts) on the upload-ready page: translations in the page's definition units, by
// SVG id, or by volta index for volta brackets (whose ids the engine numbers per drawing).
// DOM Level 2 only, like geometry.ts, so it runs on @xmldom/xmldom in tests.
import type { MarkingMove, MarkingTarget } from "../scoreRender/collisionSvg";
import type { Box } from "./geometry";
import type { MarkingShift } from "./collisions";

const SVG_NS = "http://www.w3.org/2000/svg";
const classOf = (element: Element) => (element.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
const numbers = (value: string | null) => (value ?? "").trim().split(/[\s,]+/).map(Number);

export type PageMarkings = {
  /** Definition units per mm of the page. */
  unitsPerMm: number;
  /** Where the 021 editor finds a marking of the page geometry; empty when the page lacks it. */
  targetsOf: (box: Box) => MarkingTarget[];
};

/** The markings of an upload-ready page (renderPage's SVG), for the boxes of its geometry. */
export function pageMarkings(document: Document): PageMarkings {
  const root = document.documentElement;
  const scale = Array.from(document.getElementsByTagName("svg")).find((svg) => classOf(svg).includes("definition-scale"));
  const [, , widthMm] = numbers(root?.getAttribute("viewBox") ?? null);
  const [, , unitsWide] = numbers(scale?.getAttribute("viewBox") ?? null);
  const unitsPerMm = unitsWide / widthMm;
  if (!(unitsPerMm > 0) || !Number.isFinite(unitsPerMm)) {throw new Error("Not a Verovio page");}
  const classesById = new Map<string, string[]>();
  // Volta brackets in document order, as collisionSvg.ts counts them, by the id of their ending.
  const brackets = new Map<string, number[]>();
  let voltaIndex = 0;
  for (const group of Array.from(root.getElementsByTagNameNS(SVG_NS, "g"))) {
    const id = group.getAttribute("id");
    const classes = classOf(group);
    if (id) {classesById.set(id, classes);}
    const parent = group.parentNode as Element | null;
    if (classes.includes("voltaBracket") && parent?.localName === "g" && classOf(parent).includes("ending")) {
      const ending = parent.getAttribute("id") ?? classOf(parent).find((name) => name.startsWith("id-"))?.slice(3) ?? "";
      brackets.set(ending, [...brackets.get(ending) ?? [], voltaIndex++]);
    }
  }
  return {
    unitsPerMm,
    // A volta bracket by its own place (each segment of a broken volta is one); else every bracket of its ending.
    targetsOf: (box) => box.class === "ending"
      ? (box.voltaIndex !== undefined && box.voltaIndex < voltaIndex ? [{ voltaIndex: box.voltaIndex }]
        : (brackets.get(box.id) ?? []).map((index) => ({ voltaIndex: index })))
      : box.id && classesById.get(box.id)?.includes(box.class) ? [{ id: box.id }] : [],
  };
}

const units = (mm: number, perMm: number) => Math.round(mm * perMm * 100) / 100;

/** The shifts as marking moves of the page, and the shifts whose marking the page lacks. */
export function markingMoves(markings: PageMarkings, shifts: readonly MarkingShift[]): { moves: MarkingMove[]; unmatched: MarkingShift[] } {
  const moves: MarkingMove[] = [];
  const unmatched: MarkingShift[] = [];
  for (const shift of shifts) {
    const targets = markings.targetsOf(shift.box);
    const x = units(shift.dx, markings.unitsPerMm), y = units(shift.dy, markings.unitsPerMm);
    if (!targets.length) { unmatched.push(shift); continue; }
    if (!x && !y) {continue;}
    for (const target of targets) {moves.push({ ...target, x, y });}
  }
  return { moves, unmatched };
}
