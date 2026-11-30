// Reads the markings of a MuseScore 3 score (.mscx) per part (ticket 045): their class, measure,
// text and the manual position overrides contributors leave in the file — `<offset>` (a drag),
// `<autoplace>0</autoplace>` (automatic placement off) and `<placement>` (moved to the other side
// of the staff). Parts are the excerpts (`<Score>` inside the main `<Score>`), as MuseScore exports
// them to the part SVGs.
import { DOMParser } from "@xmldom/xmldom";
import { JUMP_TEXT, MARKING_CLASSES, type MarkingClass } from "./markings";

export type MscxMarking = {
  class: MarkingClass;
  /** MuseScore's element name: Fingering, StaffText, Tempo, RehearsalMark, Volta, Jump, Marker… */
  element: string;
  /** Index of the measure in the part, from 0. */
  measure: number;
  text: string;
  offset: { x: number; y: number } | null;
  autoplaceOff: boolean;
  placement: string | null;
};

export type MscxPart = { name: string; measures: number; markings: MscxMarking[] };

export type OverrideCounts = {
  elements: number;
  /** With an `<offset>` (any). */
  offset: number;
  /** With an `<offset>` that moves it sideways: a hand drag rather than the plugin's vertical placement. */
  offsetX: number;
  autoplaceOff: number;
  placement: number;
};

const ELEMENTS: Record<string, MarkingClass> = {
  Fingering: "fingering", StaffText: "staffText", SystemText: "staffText", Tempo: "tempo",
  RehearsalMark: "rehearsal", Volta: "volta", Jump: "jump", Marker: "jump",
};

const children = (node: Element, name?: string): Element[] =>
  Array.from(node.childNodes).filter((child): child is Element => child.nodeType === 1 && (!name || (child as Element).nodeName === name));
const child = (node: Element, name: string) => children(node, name)[0] ?? null;

/** Text of a MuseScore text element: `<text>` (with `<sym>` and formatting tags), else `<beginText>`/`<label>`. */
function textOf(element: Element): string {
  const source = child(element, "text") ?? child(element, "beginText") ?? child(element, "label");
  if (!source) {return "";}
  const parts: string[] = [];
  const walk = (node: Node) => {
    for (const next of Array.from(node.childNodes)) {
      if (next.nodeType === 3) {parts.push(next.nodeValue ?? "");}
      else if (next.nodeType === 1) {
        if ((next as Element).nodeName === "sym") {parts.push(`<${next.textContent ?? ""}>`);} else {walk(next);}
      }
    }
  };
  walk(source);
  return parts.join("").replace(/\s+/g, " ").trim();
}

function marking(element: Element, measure: number): MscxMarking | null {
  const name = element.nodeName;
  const markingClass = ELEMENTS[name];
  if (!markingClass) {return null;}
  if (child(element, "visible")?.textContent?.trim() === "0") {return null;}
  // A volta's start; its end (`<prev>` only) has no <Volta>.
  const offsetElement = child(element, "offset") ?? children(element, "Segment").map((segment) => child(segment, "offset")).find(Boolean) ?? null;
  const offset = offsetElement ? { x: Number(offsetElement.getAttribute("x") ?? 0), y: Number(offsetElement.getAttribute("y") ?? 0) } : null;
  const text = textOf(element);
  return {
    // Older plugin versions wrote the piratas as staff texts holding only the digits; D.S. and Fim
    // are sometimes plain staff texts too.
    class: markingClass !== "staffText" ? markingClass : /^\d{1,3}$/.test(text) ? "fingering" : JUMP_TEXT.test(text) ? "jump" : markingClass,
    element: name, measure, text,
    offset,
    autoplaceOff: child(element, "autoplace")?.textContent?.trim() === "0",
    placement: child(element, "placement")?.textContent?.trim() ?? null,
  };
}

/** The markings of one score's first staff, measure by measure, in file order. */
function markingsOfScore(score: Element): { measures: number; markings: MscxMarking[] } {
  const staff = children(score, "Staff").find((candidate) => children(candidate, "Measure").length > 0);
  if (!staff) {return { measures: 0, markings: [] };}
  const markings: MscxMarking[] = [];
  const measures = children(staff, "Measure");
  measures.forEach((measure, index) => {
    const visit = (node: Element) => {
      for (const element of children(node)) {
        if (element.nodeName === "Spanner") {
          const volta = child(element, "Volta");
          if (element.getAttribute("type") === "Volta" && volta) {
            const found = marking(volta, index);
            if (found) {markings.push(found);}
          }
          continue;
        }
        const found = marking(element, index);
        if (found) { markings.push(found); continue; }
        if (["voice", "Chord", "Note"].includes(element.nodeName)) {visit(element);}
      }
    };
    visit(measure);
  });
  return { measures: measures.length, markings };
}

/** The parts of a MuseScore 3 file: its excerpts, else the score itself as one part. */
export function readMscx(xml: string): MscxPart[] {
  const document = new DOMParser().parseFromString(xml, "text/xml");
  const root = document.documentElement;
  const score = root ? child(root as unknown as Element, "Score") : null;
  if (!score) {throw new Error("Not a MuseScore file");}
  const excerpts = children(score, "Score");
  const nameOf = (part: Element) =>
    child(part, "name")?.textContent?.trim() ||
    children(part, "metaTag").find((tag) => tag.getAttribute("name") === "partName")?.textContent?.trim() || "";
  return (excerpts.length ? excerpts : [score]).map((part) => ({ name: nameOf(part), ...markingsOfScore(part) }));
}

export function overrideCounts(markings: readonly MscxMarking[]): Record<MarkingClass, OverrideCounts> {
  const counts = Object.fromEntries(MARKING_CLASSES.map((name) =>
    [name, { elements: 0, offset: 0, offsetX: 0, autoplaceOff: 0, placement: 0 }])) as Record<MarkingClass, OverrideCounts>;
  for (const found of markings) {
    const count = counts[found.class];
    count.elements++;
    if (found.offset) {count.offset++;}
    if (found.offset && Math.abs(found.offset.x) > 1e-3) {count.offsetX++;}
    if (found.autoplaceOff) {count.autoplaceOff++;}
    if (found.placement) {count.placement++;}
  }
  return counts;
}
