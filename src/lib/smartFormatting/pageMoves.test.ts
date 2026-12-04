import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { moveMarking, readManualOffsets } from "../scoreRender/collisionSvg";
import type { Box } from "./geometry";
import { markingMoves, pageMarkings } from "./pageMoves";

// An upload-ready page: 100 × 50 mm drawn in 0.01 mm units, a fingering and two voltas.
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><svg class="definition-scale" viewBox="0 0 10000 5000">
  <g class="page-margin" transform="translate(100, 200)"><g id="s" class="system"><g id="m" class="measure">
    <g id="f1" class="fing" data-startid="#n1"><text x="1000" y="600"><tspan class="text"><tspan font-size="400px">2</tspan></tspan></text></g>
  </g>
  <g id="e1" class="ending systemMilestone"><g class="voltaBracket"><text>1</text><path d="M0 0 L10 0"/></g></g>
  <g id="e2" class="ending systemMilestone"><g class="voltaBracket"><text>2</text><path d="M20 0 L30 0"/></g></g>
  </g></g></svg></svg>`;
const parse = (svg: string) => new DOMParser().parseFromString(svg, "image/svg+xml") as unknown as Document;
const box = (id: string, className: string): Box =>
  ({ id, kind: "text", class: className, x: 10, y: 5, w: 2, h: 2, movable: true, measure: 0, system: 0 });

describe("markingMoves", () => {
  beforeEach(() => {
    vi.stubGlobal("DOMParser", DOMParser);
    vi.stubGlobal("XMLSerializer", XMLSerializer);
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("turns mm on the page into the 021 editor's moves, by id and by volta index", () => {
    const markings = pageMarkings(parse(SVG));
    expect(markings.unitsPerMm).toBe(100);
    const { moves, unmatched } = markingMoves(markings, [
      { box: box("f1", "fing"), dx: 0, dy: -1.5 },
      { box: box("e2", "ending"), dx: 0.25, dy: -2 },
      { box: box("gone", "dir"), dx: 1, dy: 0 },
    ]);
    expect(moves).toEqual([{ id: "f1", x: 0, y: -150 }, { voltaIndex: 1, x: 25, y: -200 }]);
    expect(unmatched.map(({ box: { id } }) => id)).toEqual(["gone"]);
  });

  it("moves one segment of a broken volta by its own bracket index", () => {
    const broken = SVG.replace('<g id="e2" class="ending systemMilestone">', '<g class="ending id-e1 spanning">');
    const { moves } = markingMoves(pageMarkings(parse(broken)), [{ box: { ...box("", "ending"), voltaIndex: 1 }, dx: 0, dy: 1 }]);
    expect(moves).toEqual([{ voltaIndex: 1, x: 0, y: 100 }]);
  });

  it("gives moves the 041 apply step reads back as manual offsets", () => {
    const { moves } = markingMoves(pageMarkings(parse(SVG)), [{ box: box("f1", "fing"), dx: 0.5, dy: -1 }]);
    const moved = moves.reduce((svg, move) => moveMarking(svg, move) ?? svg, SVG);
    expect(readManualOffsets(SVG, moved)).toEqual([expect.objectContaining({ target: { id: "f1" }, x: 50, y: -100 })]);
  });
});
