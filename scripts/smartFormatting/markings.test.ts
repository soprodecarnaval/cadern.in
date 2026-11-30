import { describe, expect, it } from "vitest";
import type { Box, PageGeometry } from "../../src/lib/smartFormatting/geometry";
import { markingClassOf, markingsOf, matchMarkings, normalizedText, placementOf, withFileTexts, type Marking } from "./markings";

const box = (fields: Partial<Box> & Pick<Box, "id" | "class">): Box => ({
  kind: "symbol", x: 0, y: 0, w: 2, h: 2, movable: false, measure: 0, system: 0, ...fields,
});
// One system, staff lines from y 20 to 28 (staff space 2 mm).
const system = {
  staves: [{ top: 20, bottom: 28, left: 0, right: 200 }],
  elements: [
    box({ id: "n1", class: "note", x: 10, y: 19, w: 2, h: 2, measure: 0 }),
    box({ id: "n2", class: "note", x: 30, y: 23, w: 2, h: 2, measure: 0 }),
    box({ id: "r1", class: "rest", x: 60, y: 22, w: 2, h: 4, measure: 1 }),
    box({ id: "f1", class: "fing", x: 10.5, y: 12, w: 1, h: 3, movable: true, startId: "n1", measure: 0 }),
    box({ id: "f2", class: "fing", x: 30.2, y: 13, w: 1, h: 3, movable: true, measure: 0 }),
    box({ id: "t1", class: "dir", x: 58, y: 31, w: 10, h: 3, movable: true, measure: 1 }),
    box({ id: "v1", class: "ending", x: 55, y: 8, w: 40, h: 5, movable: true, measure: -1 }),
  ],
};
const page: PageGeometry = { staffSpaceMm: 2, area: { widthMm: 200, heightMm: 100 }, systems: [system], clamped: [] };
const texts: Record<string, string> = { f1: "1", f2: "12", t1: "Fim", v1: "1." };

describe("markingClassOf and normalizedText", () => {
  it("classes markings, with repeat instructions apart from plain directions", () => {
    expect(markingClassOf({ class: "fing" }, null)).toBe("fingering");
    expect(markingClassOf({ class: "dir" }, "D.S. al Coda")).toBe("jump");
    expect(markingClassOf({ class: "dir" }, "Fim")).toBe("jump");
    expect(markingClassOf({ class: "dir" }, "Solo")).toBe("staffText");
    expect(markingClassOf({ class: "repeatMark" }, null)).toBe("jump");
    expect(markingClassOf({ class: "note" }, null)).toBeNull();
  });

  it("compares tempo by its numbers and other texts by letters and digits", () => {
    expect(normalizedText("tempo", "<metNoteQuarterUp> = 150")).toBe("150");
    expect(normalizedText("rehearsal", "Não é")).toBe("naoe");
    expect(normalizedText("jump", "<segno>")).toBeNull();
    expect(normalizedText("volta", null)).toBeNull();
  });
});

describe("placementOf", () => {
  it("measures a fingering from the staff top and from its note's centre", () => {
    expect(placementOf(system.elements[3], system, 2)).toEqual({ side: "above", dy: 2.5, dx: 0 });
    // Without startId: the notehead under it.
    expect(placementOf(system.elements[4], system, 2)).toEqual({ side: "above", dy: 2, dx: -0.15 });
  });

  it("measures other markings from the staff side they are on and the nearest note or rest", () => {
    expect(placementOf(system.elements[5], system, 2)).toEqual({ side: "below", dy: 1.5, dx: -1 });
  });
});

describe("markingsOf", () => {
  it("lists the markings in reading order, with voltas in the measure they start", () => {
    const found = markingsOf([page, page], [2, 2], (b) => texts[b.id] ?? null, (b) => b.h);
    expect(found.map((marking) => [marking.class, marking.measure, marking.text])).toEqual([
      ["fingering", 0, "1"], ["fingering", 0, "12"], ["volta", 1, "1."], ["jump", 1, "Fim"],
      ["fingering", 2, "1"], ["fingering", 2, "12"], ["volta", 3, "1."], ["jump", 3, "Fim"],
    ]);
    expect(found[0].digitMm).toBe(3);
    expect(found[2].digitMm).toBeUndefined();
  });
});

const marking = (fields: Partial<Marking> & Pick<Marking, "class">): Marking => ({
  box: box({ id: "", class: "dir" }), page: 0, system: 0, measure: 0, text: null,
  placement: { side: "above", dy: 1, dx: 0 }, ...fields,
});

describe("withFileTexts", () => {
  it("gives the file's texts in order only when the counts agree", () => {
    const hand = [marking({ class: "rehearsal" }), marking({ class: "rehearsal" }), marking({ class: "jump" })];
    const labelled = withFileTexts(hand, { rehearsal: ["A", "B"], jump: ["D.S.", "Fim"] });
    expect(labelled.map((found) => found.text)).toEqual(["A", "B", null]);
  });
});

describe("matchMarkings", () => {
  it("pairs in order by class, text and measure, and drops the rest", () => {
    const hand = [
      marking({ class: "rehearsal", measure: 0, text: "A" }),
      marking({ class: "rehearsal", measure: 8, text: "B" }),
      marking({ class: "jump", measure: 12, text: "D.S." }),
    ];
    const rendered = [
      marking({ class: "rehearsal", measure: 0, text: "A" }),
      marking({ class: "rehearsal", measure: 4, text: "C" }),
      marking({ class: "rehearsal", measure: 12, text: "B" }),
      marking({ class: "jump", measure: 20, text: "D.S." }),
    ];
    const { pairs, byClass } = matchMarkings(hand, rendered);
    expect(pairs.map((pair) => [pair.hand.text, pair.rendered.measure])).toEqual([["A", 0], ["B", 12], ["D.S.", 20]]);
    expect(byClass.rehearsal).toEqual({ hand: 2, rendered: 3, matched: 2, sameMeasure: 1, sameText: 2 });
    expect(byClass.tempo).toEqual({ hand: 0, rendered: 0, matched: 0, sameMeasure: 0, sameText: 0 });
  });

  it("pairs fingerings whatever their digits, within the measure slack", () => {
    const hand = [0, 1, 5].map((measure) => marking({ class: "fingering", measure, text: "12" }));
    const rendered = [0, 1, 1, 9].map((measure) => marking({ class: "fingering", measure, text: "4" }));
    const { byClass } = matchMarkings(hand, rendered);
    expect(byClass.fingering).toEqual({ hand: 3, rendered: 4, matched: 2, sameMeasure: 2, sameText: 0 });
  });

  it("prefers pairs in the same measure among alignments of the same size", () => {
    const hand = [marking({ class: "volta", measure: 3 })];
    const rendered = [marking({ class: "volta", measure: 2 }), marking({ class: "volta", measure: 3 })];
    expect(matchMarkings(hand, rendered).pairs[0].rendered.measure).toBe(3);
  });
});
