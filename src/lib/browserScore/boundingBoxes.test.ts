import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { describe, expect, it, vi } from "vitest";
import { moveMarking, readManualOffsets } from "../scoreRender/collisionSvg";
import { resolveCollisions } from "../smartFormatting/collisions";
import { pageGeometry } from "../smartFormatting/geometry";
import { markingMoves, pageMarkings } from "../smartFormatting/pageMoves";
import type { SheetMeasure } from "./types";
import tubas from "../scoreRender/fixtures/allInstrumentsTubas.json";
// @ts-expect-error plain JS engine module, loaded in the worker at run time
import { measureSheet, renderSheet, verovioScale, withNoteHeightFingerings } from "./engine/renderer.js";

// The renderer loads Verovio from the copied engine assets; tests use the npm package.
vi.mock("./verovio/verovio-module.mjs", () => import("verovio/wasm"));
vi.mock("./verovio/verovio.mjs", () => import("verovio/esm"));

type Placement = { id: string; dy: number; scale: number; clampedBy: number };
type Sheet = { pages: string[]; staffSpaceMm: number; fingeringScale: number; boxes?: { svg: string; fingerings: Placement[] }[] };
const placeAsPages = withNoteHeightFingerings as (svg: string, unit: number, fontMultiplier?: number) => string;
const unitOf = (staffSpaceMm: number) => (verovioScale as (unit: number) => { verovioUnit: number })(staffSpaceMm * 5).verovioUnit;
// svgBoundingBoxes adds a <g class="… bounding-box"> to each element, empty or holding one <rect>.
const withoutBoxes = (svg: string) =>
  svg.replace(/\n[ \t]*<g\b[^>]*\bclass="[^"]*\bbounding-box\b[^"]*"[^>]*?(?:\/>|>\s*<rect\b[^>]*\/>\s*<\/g>)/g, "");
// Verovio numbers a few elements it creates while drawing (volta numbers) differently with the
// option, and writes an element left empty either way.
const comparable = (svg: string) => svg.replace(/ id="[^"]*"/g, "").replace(/(<g\b[^>]*[^/])>\s*<\/g>/g, "$1 />");
const render = renderSheet as (musicXml: string, area: { widthMm: number; heightMm: number }, widths: number[], layout?: object) => Promise<Sheet>;
const marcha = readFileSync(new URL("../smartFormatting/fixtures/marcha.musicxml", import.meta.url), "utf8");
const AREA = { widthMm: 190, heightMm: 128 };
const measures = (musicXml: string) => Array<number>((musicXml.match(/<measure\b/g) ?? []).length).fill(1);
const sha256 = (pages: readonly string[]) => createHash("sha256").update(pages.join("\n")).digest("hex");

describe("renderSheet bounding boxes", () => {
  const { musicXml } = tubas["bb-tuba"];

  it("draws the same pages as before when the option is off", async () => {
    const sheet = await render(musicXml, AREA, measures(musicXml));
    expect(sheet.pages).toHaveLength(1);
    expect(sha256(sheet.pages)).toMatchInlineSnapshot(`"8c302573de8edfd9af2c089f4941a59a61c920f1abf7e5715e3aa254e5a91368"`);
  }, 30_000);

  it("draws the same fingered pages as before when the option is off", async () => {
    const plain = await render(marcha, AREA, measures(marcha));
    expect(sha256(plain.pages)).toMatchInlineSnapshot(`"f074b080ae127a29f9f227dba733487c4b48db3ac5c6a3a3ecddf312f833d9be"`);
    const enlarged = await render(marcha, AREA, measures(marcha), { fingeringScale: 1.4 });
    expect(sha256(enlarged.pages)).toMatchInlineSnapshot(`"76f47d596c82a469c19088abbbf999463e02213b6c610bed612c1176ab7d0a01"`);
  }, 30_000);

  it("returns the same pages, and the boxes beside them, with the option", async () => {
    for (const [xml, layout] of [[musicXml, {}], [marcha, {}], [marcha, { fingeringScale: 1.4 }], [marcha, { unit: 13 }]] as const) {
      const plain = await render(xml, AREA, measures(xml), layout);
      const boxed = await render(xml, AREA, measures(xml), { ...layout, boundingBoxes: true });
      expect(boxed.pages).toEqual(plain.pages);
      expect(plain.boxes).toBeUndefined();
      expect(boxed.boxes).toHaveLength(plain.pages.length);
      boxed.boxes!.forEach((page, index) => {
        expect(page.svg).toContain("bounding-box");
        // The boxes come from the same layout as the page.
        const placed = placeAsPages(withoutBoxes(page.svg), unitOf(boxed.staffSpaceMm), Math.max(1, boxed.fingeringScale));
        expect(comparable(placed)).toBe(comparable(boxed.pages[index]));
        // Boxed where they are drawn: Verovio boxes clefs where the system was before vertical
        // justification when the option is turned on after the layout.
        const clefs = [...page.svg.matchAll(/class="clef bounding-box">\s*<rect x="\d+" y="(\d+)" height="(\d+)"[\s\S]*?translate\(\d+, (\d+)\)/g)];
        expect(clefs.length).toBeGreaterThan(0);
        for (const [, y, height, glyph] of clefs) {expect(Number(glyph)).toBeGreaterThan(Number(y)); expect(Number(glyph)).toBeLessThan(Number(y) + Number(height));}
      });
    }
  }, 60_000);

  it("reports how each fingering was moved", async () => {
    const { boxes } = await render(marcha, AREA, measures(marcha), { boundingBoxes: true });
    const fingerings = boxes![0].fingerings;
    expect(fingerings).toHaveLength(9);
    expect(new Set(fingerings.map((fingering) => fingering.id)).size).toBe(9);
    for (const fingering of fingerings) {
      expect(boxes![0].svg).toContain(`id="${fingering.id}" class="fing"`);
      expect(fingering.scale).toBe(1);
      expect(fingering.clampedBy).toBeGreaterThanOrEqual(0);
    }
    const enlarged = await render(marcha, AREA, measures(marcha), { boundingBoxes: true, fingeringScale: 1.4 });
    for (const fingering of enlarged.boxes![0].fingerings) {expect(fingering.scale).toBeCloseTo(1.4, 2);}
  }, 30_000);

  it("can opt in to boxes for the first page on overflow", async () => {
    const measure = measureSheet as (
      xml: string, area: { widthMm: number; heightMm: number }, widths: number[],
      layout: { unit: number; systems: number; includeFirstPageOnOverflow?: boolean },
    ) => Promise<SheetMeasure>;
    const layout = { unit: 9, systems: measures(marcha).length };
    const area = { widthMm: AREA.widthMm, heightMm: 40 };
    const regular = await measure(marcha, area, measures(marcha), layout);
    expect(regular.pageCount).toBeGreaterThan(1);
    expect(regular.page).toBeUndefined();
    const overflow = await measure(marcha, area, measures(marcha), { ...layout, includeFirstPageOnOverflow: true });
    expect(overflow.pageCount).toBe(regular.pageCount);
    expect(overflow.page?.svg).toContain("bounding-box");
  }, 30_000);

  it("applies calculated moves from boxed geometry to upload-ready SVG", async () => {
    vi.stubGlobal("DOMParser", DOMParser);
    vi.stubGlobal("XMLSerializer", XMLSerializer);
    try {
      const { pages: [page], boxes } = await render(marcha, AREA, measures(marcha), { boundingBoxes: true });
      const [boxed] = boxes!;
      const parse = (svg: string) => new DOMParser().parseFromString(svg, "image/svg+xml") as unknown as Document;
      const { shifts } = resolveCollisions(pageGeometry(parse(boxed.svg), boxed.fingerings));
      const { moves, unmatched } = markingMoves(pageMarkings(parse(page)), shifts);
      expect(moves.length).toBeGreaterThan(0);
      expect(unmatched).toEqual([]);
      const moved = moves.reduce((svg, move) => {
        const updated = moveMarking(svg, move);
        expect(updated).not.toBeNull();
        return updated ?? svg;
      }, page);
      expect(readManualOffsets(page, moved)).toHaveLength(moves.length);
      expect(moved).not.toContain("bounding-box");
    } finally {
      vi.unstubAllGlobals();
    }
  }, 30_000);
});
