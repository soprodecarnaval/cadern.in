import { describe, expect, it } from "vitest";
import type { Box, PageGeometry } from "../../src/lib/smartFormatting/geometry";
import type { Marking } from "./markings";
import { collisionsOf, median, staffTextsAsFile, trimOfPages } from "./metrics";
import type { MscxMarking, MscxPart } from "./mscx";

const box = (fields: Partial<Box> & Pick<Box, "id" | "class">): Box => ({
  kind: "symbol", x: 0, y: 0, w: 2, h: 2, movable: false, measure: 0, system: 0, ...fields,
});
const page = (elements: Box[]): PageGeometry => ({
  staffSpaceMm: 1, area: { widthMm: 100, heightMm: 50 },
  systems: [{ staves: [{ top: 20, bottom: 24, left: 0, right: 100 }], elements }], clamped: [],
});

describe("collisionsOf", () => {
  it("counts overlaps of at least 0.1 staff space², by class pair", () => {
    const collisions = collisionsOf([page([
      box({ id: "f", class: "fing", x: 10, y: 10, w: 2, h: 2, movable: true }),
      box({ id: "e", class: "ending", x: 11, y: 11, w: 20, h: 2, movable: true }),
      // Touching only: 0.04 staff space².
      box({ id: "r", class: "reh", x: 40, y: 10, w: 2, h: 2, movable: true }),
      box({ id: "n", class: "note", x: 41.98, y: 10, w: 2, h: 2 }),
    ])]);
    expect(collisions).toEqual({ count: 1, fingering: 1, pairs: { "ending|fing": 1 } });
  });
});

describe("trimOfPages", () => {
  it("keeps the largest overflow on each side over the pages", () => {
    const trim = trimOfPages([
      page([box({ id: "a", class: "reh", x: -3, y: 10 })]),
      page([box({ id: "b", class: "reh", x: -1, y: 49 })]),
    ]);
    expect(trim).toEqual({ top: 0, bottom: 1, left: 3, right: 0 });
  });
});

describe("median", () => {
  it("handles odd, even and empty lists", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});

const marking = (fields: Partial<Marking> & Pick<Marking, "class">): Marking => ({
  box: box({ id: "", class: "dir" }), page: 0, system: 0, measure: 0, text: null,
  placement: { side: "above", dy: 1, dx: 0 }, ...fields,
});
const fileMarking = (fields: Partial<MscxMarking> & Pick<MscxMarking, "class" | "element" | "text">): MscxMarking => ({
  measure: 0, offset: null, autoplaceOff: false, placement: null, ...fields,
});
const file = (markings: MscxMarking[]): MscxPart => ({ name: "PETE", measures: 4, markings });

describe("staffTextsAsFile", () => {
  const drawn = [marking({ class: "staffText" }), marking({ class: "rehearsal" }), marking({ class: "staffText" })];

  it("classes the page's staff texts as the file does, in order", () => {
    const classed = staffTextsAsFile(drawn, file([
      fileMarking({ class: "fingering", element: "StaffText", text: "12" }),
      fileMarking({ class: "jump", element: "SystemText", text: "D.S." }),
    ]));
    expect(classed.map((found) => found.class)).toEqual(["fingering", "rehearsal", "jump"]);
  });

  it("makes every staff text a fingering when all of the file's are, whatever the counts", () => {
    const classed = staffTextsAsFile(drawn, file([fileMarking({ class: "fingering", element: "StaffText", text: "0" })]));
    expect(classed.map((found) => found.class)).toEqual(["fingering", "rehearsal", "fingering"]);
  });

  it("leaves the page alone when the file has plain staff texts only, or the counts disagree", () => {
    expect(staffTextsAsFile(drawn, file([fileMarking({ class: "staffText", element: "StaffText", text: "Solo" })]))).toEqual(drawn);
    expect(staffTextsAsFile(drawn, file([fileMarking({ class: "jump", element: "StaffText", text: "Fim" })]))).toEqual(drawn);
    expect(staffTextsAsFile(drawn, null)).toEqual(drawn);
  });
});
