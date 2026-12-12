import { readFileSync } from "node:fs";
import { DOMParser } from "@xmldom/xmldom";
import { describe, expect, it, vi } from "vitest";
import tubas from "../scoreRender/fixtures/allInstrumentsTubas.json";
// @ts-expect-error plain JS engine module, loaded in the worker at run time
import { measureSheet as measure, renderSheet as render } from "../browserScore/engine/renderer.js";
import type { Part, ScoreSession, SheetLayout, SheetMeasure } from "../browserScore/types";
import { DEFAULT_FORMATTING_PROFILE } from "../../../types/formattingProfile";
import { pageGeometry, trimOf, type FingeringPlacement } from "./geometry";
import { outcomeOf, searchSheetSizes, spacingsFor } from "./sheetSizes";

// The renderer loads Verovio from the copied engine assets; tests use the npm package.
vi.mock("./verovio/verovio-module.mjs", () => import("verovio/wasm"));
vi.mock("./verovio/verovio.mjs", () => import("verovio/esm"));

type Area = { widthMm: number; heightMm: number };
type RendererLayout = { unit?: number; fingeringScale?: number; spacingLinear?: number; spacingNonLinear?: number; boundingBoxes?: boolean };
const measureSheet = measure as (musicXml: string, area: Area, widths: number[], layout?: RendererLayout) => Promise<SheetMeasure>;
const renderSheet = render as (musicXml: string, area: Area, widths: number[], layout?: RendererLayout) =>
  Promise<{ pages: string[]; staffSpaceMm: number; boxes?: { svg: string; fingerings: FingeringPlacement[] }[] }>;
const parse = (svg: string) => new DOMParser().parseFromString(svg, "image/svg+xml") as unknown as Document;
const marcha = readFileSync(new URL("fixtures/marcha.musicxml", import.meta.url), "utf8");
const AREA = { widthMm: 171.7, heightMm: 98.2 };
const widths = (musicXml: string) => Array<number>((musicXml.match(/<measure\b/g) ?? []).length).fill(1);
const part = { id: "p1", ordinal: 1, name: "Marcha" } as Part;

/** A session that measures one MusicXML part with the renderer, as the library's measureSheet does. */
function sessionFor(musicXml: string) {
  let layouts = 0;
  const session = {
    measureSheet: async (_partId: string, layout: SheetLayout) => {
      layouts++;
      return measureSheet(musicXml, AREA, widths(musicXml), {
        unit: layout.staffSpaceMm! * 5, fingeringScale: layout.fingeringScale, spacingLinear: layout.spacingLinear, spacingNonLinear: layout.spacingNonLinear,
      });
    },
  } as unknown as ScoreSession;
  return { session, layouts: () => layouts };
}

describe("measureSheet", () => {
  it("measures the page renderSheet draws at the same sizes", async () => {
    for (const layout of [{ unit: 10.5, fingeringScale: 0.6 }, { unit: 9, fingeringScale: 1.3 }]) {
      const measured = await measureSheet(marcha, AREA, widths(marcha), layout);
      const drawn = await renderSheet(marcha, AREA, widths(marcha), { ...layout, boundingBoxes: true });
      expect(measured).toMatchObject({ pageCount: 1, staffSpaceMm: layout.unit / 5, fingeringScale: layout.fingeringScale, fingered: true });
      expect(drawn.pages).toHaveLength(1);
      expect(measured.page).toEqual(drawn.boxes![0]);
    }
  }, 30_000);

  it("only counts the pages when the part takes more than one", async () => {
    const measured = await measureSheet(marcha, { widthMm: 60, heightMm: 30 }, widths(marcha), { unit: 10.5, fingeringScale: 0.6 });
    expect(measured.pageCount).toBeGreaterThan(1);
    expect(measured.page).toBeUndefined();
  }, 30_000);
});

describe("searchSheetSizes", () => {
  it("chooses sizes the renderer draws on one page with nothing cut at the top or bottom", async () => {
    for (const musicXml of [marcha, tubas["bb-tuba"].musicXml]) {
      const { session, layouts } = sessionFor(musicXml);
      const sizes = await searchSheetSizes(session, part, DEFAULT_FORMATTING_PROFILE, { signal: new AbortController().signal, parse });
      expect(sizes).toMatchObject({ fits: true, pages: 1 });
      expect(sizes.layouts).toBe(layouts());
      expect(sizes.layouts).toBeLessThanOrEqual(sizes.fingeringScale === null ? 8 : 30);
      // Drawn as the preview will draw it, with the sizes written into the profile.
      const drawn = await renderSheet(musicXml, AREA, widths(musicXml), {
        unit: sizes.staffSpaceMm * 5, ...(sizes.fingeringScale !== null ? { fingeringScale: sizes.fingeringScale } : {}), boundingBoxes: true,
      });
      expect(drawn.pages).toHaveLength(1);
      const trim = trimOf(pageGeometry(parse(drawn.boxes![0].svg), drawn.boxes![0].fingerings));
      expect([trim.top, trim.bottom]).toEqual([0, 0]);
    }
  }, 60_000);

  it("reads each side of a measured page", () => {
    expect(outcomeOf({ pageCount: 3, staffSpaceMm: 1, fingeringScale: 0.6, fingered: true }, parse))
      .toEqual({ pages: 3, trim: { top: 0, bottom: 0, left: 0, right: 0 }, sidesMovable: false, fingered: true });
  });

  it("tries tighter spacing only below the part's own", () => {
    expect(spacingsFor(DEFAULT_FORMATTING_PROFILE, part)).toEqual([
      { spacingLinear: 0.15, spacingNonLinear: 0.55 }, { spacingLinear: 0.1, spacingNonLinear: 0.5 },
    ]);
    const wide = { ...DEFAULT_FORMATTING_PROFILE, spacing: { linear: 0.21, nonLinear: 0.6 } };
    expect(spacingsFor(wide, part)).toEqual([
      { spacingLinear: 0.21, spacingNonLinear: 0.6 }, { spacingLinear: 0.15, spacingNonLinear: 0.55 }, { spacingLinear: 0.1, spacingNonLinear: 0.5 },
    ]);
    const tight = { ...DEFAULT_FORMATTING_PROFILE, spacing: { linear: 0.12, nonLinear: 0.5 } };
    expect(spacingsFor(tight, part)).toEqual([{ spacingLinear: 0.12, spacingNonLinear: 0.5 }, { spacingLinear: 0.1, spacingNonLinear: 0.5 }]);
  });
});
