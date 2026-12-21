import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Part, ScoreSession, SheetLayout, SheetMeasure } from "../browserScore/types";
import { DEFAULT_FORMATTING_PROFILE, type FormattingProfile } from "../../../types/formattingProfile";
import { SIZING_CONSTANTS } from "./sizingConstants";
import { SMART_FORMATTING_VERSION, escalationSizes, extraSystem, partResult, profileWithSmartFormatting, runSmartFormatting, withPartFormatting, type SmartFormattingProgress } from ".";

const part = (ordinal: number, name: string) => ({ part: { id: `p${ordinal}`, ordinal, name } as Part, instrument: "tuba" as const });
// A page with nothing on it: nothing crosses any side.
const EMPTY_PAGE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 190 128"><svg class="definition-scale" viewBox="0 0 19000 12800"/></svg>`;
// A boxed page (svgBoundingBoxes) with one staff, a note and a tempo text on it: 100 × 50 mm in
// 0.01 mm units, staff lines from 20 to 28 mm. The tempo (28–36 × 17–20 mm) covers the note's top.
const bbox = (id: string, x: number, y: number, w: number, h: number) =>
  `<g id="bbox-${id}" class="x bounding-box"><rect x="${x}" y="${y}" width="${w}" height="${h}"/></g>`;
const COLLIDING_PAGE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><svg class="definition-scale" viewBox="0 0 10000 5000">
  <g id="sy" class="system"><g id="m1" class="measure"><g id="st" class="staff">
    ${[2000, 2200, 2400, 2600, 2800].map((y) => `<path d="M500 ${y} L9500 ${y}"/>`).join("")}
    <g id="n1" class="note">${bbox("n1", 3000, 1900, 200, 200)}</g></g>
    <g id="t1" class="tempo">${bbox("t1", 2800, 1700, 800, 300)}<text x="2800" y="1930"/></g>
  </g></g></svg></svg>`;
// The same page as renderPage draws it: no boxes.
const UPLOAD_PAGE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><svg class="definition-scale" viewBox="0 0 10000 5000">
  <g id="sy" class="system"><g id="m1" class="measure"><g id="t1" class="tempo"><text x="2800" y="1930">Marcha</text></g></g></g></svg></svg>`;

/** A session whose parts fit up to 1.8 mm of staff space and fingering scale 1; part 1 has fingerings. */
function fakeSession(boxed = EMPTY_PAGE) {
  const layouts: Array<{ partId: string; layout: SheetLayout }> = [];
  const measureSheet = vi.fn((partId: string, layout: SheetLayout, _options?: { includeFirstPageOnOverflow?: boolean }): Promise<SheetMeasure> => {
    layouts.push({ partId, layout });
    const fits = layout.staffSpaceMm! <= 1.8 + 1e-9 && layout.fingeringScale! <= 1 + 1e-9;
    return Promise.resolve({ pageCount: fits ? 1 : 2, staffSpaceMm: layout.staffSpaceMm!, fingeringScale: layout.fingeringScale!, fingered: partId === "p1",
      ...(fits ? { page: { svg: boxed, fingerings: [] } } : {}) });
  });
  const getPages = vi.fn(() => Promise.resolve({ revision: 3, pageCount: 1 }));
  const renderPage = vi.fn(() => Promise.resolve({ svg: boxed === EMPTY_PAGE ? EMPTY_PAGE : UPLOAD_PAGE }));
  const session = { measureSheet, getPages, renderPage } as unknown as ScoreSession;
  return { session, layouts, measureSheet, getPages, renderPage };
}
const options = (signal: AbortSignal, onProgress?: (step: SmartFormattingProgress) => void, useProfile = vi.fn()) => ({
  signal, onProgress, useProfile,
});
const UPWARD_MOVE = { id: "t1", x: 0, y: expect.any(Number) as number };

describe("runSmartFormatting", () => {
  beforeEach(() => {
    vi.stubGlobal("DOMParser", DOMParser);
    vi.stubGlobal("XMLSerializer", XMLSerializer);
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("sizes each part with the search and reports progress", async () => {
    const { session, layouts } = fakeSession();
    const progress: SmartFormattingProgress[] = [];
    const result = await runSmartFormatting(session, [part(1, "Pete"), part(2, "Tuba")], DEFAULT_FORMATTING_PROFILE,
      options(new AbortController().signal, (step) => progress.push(step)));
    expect(progress).toEqual([{ done: 0, total: 2, part: "Pete" }, { done: 1, total: 2, part: "Tuba" }]);
    expect(SMART_FORMATTING_VERSION).toBe(5);
    // Nothing collides: each part's first page, with no moves (its hand-made positions are cleared).
    const page = { page: 1, svg: EMPTY_PAGE, moves: [] };
    expect(result).toEqual({
      version: SMART_FORMATTING_VERSION,
      parts: [
        { ordinal: 1, formatting: { staffSize: 1.8, fingering: { size: 1 } }, pages: [page], unresolved: [], warnings: [] },
        { ordinal: 2, formatting: { staffSize: 1.8 }, pages: [page], unresolved: [], warnings: [] },
      ],
    });
    // Measured with the part's own spacing (the profile's default).
    expect(layouts[0].layout).toMatchObject({ spacingLinear: 0.15, spacingNonLinear: 0.55 });
  });

  it("moves markings out of collisions on the upload-ready page drawn at the sizes chosen", async () => {
    const { session, renderPage } = fakeSession(COLLIDING_PAGE);
    const useProfile = vi.fn();
    const result = await runSmartFormatting(session, [part(2, "Tuba")], DEFAULT_FORMATTING_PROFILE,
      options(new AbortController().signal, undefined, useProfile));
    // The page is drawn with the part's new sizes, as the upload will draw it.
    expect(useProfile).toHaveBeenCalledWith(expect.objectContaining({ parts: { "#2": { staffSize: 1.8 } } }));
    expect(renderPage).toHaveBeenCalledWith({ kind: "part", partId: "p2" }, 1, expect.objectContaining({ expectedRevision: 3 }));
    // The calibrated choice clears the note.
    const moved = result.parts[0].pages[0].moves[0];
    expect(moved.y).toBeLessThanOrEqual(-100);
    expect(result.parts[0].pages).toEqual([{
      page: 1, svg: UPLOAD_PAGE, moves: [{ ...UPWARD_MOVE, y: moved.y }],
    }]);
    expect(result.parts[0].unresolved).toEqual([]);
  });

  it("reports unresolved collisions at their original positions when the upload SVG lacks a target", async () => {
    const { session, renderPage } = fakeSession(COLLIDING_PAGE);
    renderPage.mockResolvedValue({ svg: UPLOAD_PAGE.replace('id="t1"', 'id="another"') });
    const result = await runSmartFormatting(session, [part(2, "Tuba")], DEFAULT_FORMATTING_PROFILE,
      options(new AbortController().signal));
    expect(result.parts[0]).toMatchObject({
      pages: [{ moves: [] }],
      unresolved: [{ reason: "fixed", classes: ["tempo", "note"] }, { reason: "unmatched", classes: ["tempo"] }],
      warnings: [{ kind: "unresolved-collision", count: 2 }],
    });
  });

  it("still resolves a one-page fallback with fixed trim", async () => {
    const trimmed = COLLIDING_PAGE.replace('<g id="n1"', `<g id="bar" class="barLine">${bbox("bar", -100, 2000, 20, 800)}</g><g id="n1"`);
    const { session } = fakeSession(trimmed);
    const result = await runSmartFormatting(session, [part(2, "Tuba")], DEFAULT_FORMATTING_PROFILE,
      options(new AbortController().signal));
    expect(result.parts[0]).toMatchObject({
      pages: [{ moves: [UPWARD_MOVE] }],
      unresolved: [],
      warnings: [{ kind: "trimmed", sides: ["left"] }],
    });
  });

  it("resolves only the first page of a multipage part and reports overflow", async () => {
    const { session, measureSheet, getPages, renderPage } = fakeSession(COLLIDING_PAGE);
    measureSheet.mockImplementation((_, layout, measureOptions) =>
      Promise.resolve({
        pageCount: 2, staffSpaceMm: layout.staffSpaceMm!, fingeringScale: layout.fingeringScale!, fingered: false,
        ...(measureOptions?.includeFirstPageOnOverflow ? { page: { svg: COLLIDING_PAGE, fingerings: [] } } : {}),
      }));
    getPages.mockResolvedValue({ revision: 3, pageCount: 2 });
    const result = await runSmartFormatting(session, [part(2, "Tuba")], DEFAULT_FORMATTING_PROFILE, options(new AbortController().signal));
    expect(result.parts[0]).toMatchObject({
      pages: [{ page: 1, moves: [UPWARD_MOVE] }],
      unresolved: [],
      warnings: [{ kind: "overflow", pages: 2 }],
    });
    expect(renderPage).toHaveBeenCalledTimes(1);
    expect(renderPage).toHaveBeenCalledWith({ kind: "part", partId: "p2" }, 1, { expectedRevision: 3 });
  });

  it("stops between layouts when aborted", async () => {
    const { session, layouts, measureSheet } = fakeSession();
    const controller = new AbortController();
    measureSheet.mockImplementationOnce(() => {
      controller.abort();
      return Promise.resolve({ pageCount: 2, staffSpaceMm: 1, fingeringScale: 0.6, fingered: true });
    });
    const run = runSmartFormatting(session, [part(1, "Pete"), part(2, "Tuba")], DEFAULT_FORMATTING_PROFILE, options(controller.signal));
    await expect(run).rejects.toThrow();
    expect(measureSheet).toHaveBeenCalledTimes(1);
    expect(layouts).toHaveLength(0);
  });
});

describe("partResult", () => {
  const given = { spacingLinear: 0.21, spacingNonLinear: 0.6 };
  const sizes = { staffSpaceMm: 1.75, fingeringScale: 1.4, spacing: given, stage: "C" as const, fits: true, pages: 1,
    trim: { top: 0, bottom: 0, left: 0, right: 0 }, layouts: 20, warnings: [] };

  it("does not ask for a look at a staff made smaller for taller digits", () => {
    expect(partResult(3, { ...sizes, reducedFromMm: 1.8 }, given).warnings).toEqual([]);
  });

  it("reports what is cut off, on more pages or at the sides", () => {
    expect(partResult(3, { ...sizes, fits: false, pages: 2 }, given).warnings).toEqual([{ kind: "overflow", pages: 2 }]);
    expect(partResult(3, { ...sizes, trim: { top: 0.4, bottom: 0, left: 0, right: 1 } }, given).warnings)
      .toEqual([{ kind: "trimmed", sides: ["top", "right"] }]);
  });

  it("reports the sides as the collision search left them", () => {
    const crossing = { ...sizes, trim: { top: 0, bottom: 0, left: 0, right: 1 } };
    expect(partResult(3, crossing, given, { trim: { top: 0, bottom: 0, left: 0, right: 0 } }).warnings).toEqual([]);
  });

  it("writes a tightened spacing", () => {
    const tight = { spacingLinear: 0.15, spacingNonLinear: 0.55 };
    expect(partResult(3, { ...sizes, spacing: tight }, given).formatting).toEqual({ staffSize: 1.75, fingering: { size: 1.4 }, spacing: { linear: 0.15, nonLinear: 0.55 } });
  });

  it("writes the number of systems the part is drawn with", () => {
    expect(partResult(3, sizes, given, { systems: 4 }).formatting).toEqual({ staffSize: 1.75, fingering: { size: 1.4 }, systemsPerPage: 4 });
    expect(partResult(3, sizes, given).formatting).not.toHaveProperty("systemsPerPage");
  });
});

describe("extraSystem", () => {
  const parse = (svg: string) => new DOMParser().parseFromString(svg, "image/svg+xml") as unknown as Document;
  /** A page with `count` empty systems (nothing crosses a side). */
  const measured = (count: number, pageCount = 1): SheetMeasure => ({
    pageCount, staffSpaceMm: 1.8, fingeringScale: 1, fingered: true,
    page: { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><svg class="definition-scale" viewBox="0 0 10000 5000">${
      Array.from({ length: count }, (_, i) => `<g id="s${i}" class="system"/>`).join("")}</svg></svg>`, fingerings: [] },
  });
  const tuba = { ordinal: 2, name: "Tuba" };
  const fixedCount = { ...DEFAULT_FORMATTING_PROFILE, parts: { "#2": { systemsPerPage: 5 } } };

  it("takes one more system when it still fits one page", async () => {
    const more = measured(4);
    const withSystems = vi.fn((count: number) => Promise.resolve(count === 4 ? more : measured(count, 2)));
    expect(await extraSystem(DEFAULT_FORMATTING_PROFILE, tuba, measured(3), withSystems, parse)).toEqual({ systems: 4, measure: more });
    expect(withSystems).toHaveBeenCalledTimes(1);
  });

  it("keeps the count the spacing gives when one more does not fit, writing it only over a count set", async () => {
    const natural = measured(3);
    const overflowing = () => Promise.resolve({ ...measured(4, 2), page: undefined });
    expect(await extraSystem(DEFAULT_FORMATTING_PROFILE, tuba, natural, overflowing, parse)).toEqual({ systems: undefined, measure: natural });
    expect(await extraSystem(fixedCount, tuba, natural, overflowing, parse)).toEqual({ systems: 3, measure: natural });
  });

  it("does not take a count the renderer could not draw (more systems than measures)", async () => {
    const natural = measured(3);
    expect(await extraSystem(DEFAULT_FORMATTING_PROFILE, tuba, natural, () => Promise.resolve(measured(3)), parse))
      .toEqual({ systems: undefined, measure: natural });
  });

  it("tries nothing for a part that does not fit one page", async () => {
    const withSystems = vi.fn(() => Promise.resolve(measured(4)));
    const natural = measured(5, 2);
    expect(await extraSystem(fixedCount, tuba, natural, withSystems, parse)).toEqual({ systems: undefined, measure: natural });
    expect(withSystems).not.toHaveBeenCalled();
  });
});

describe("escalationSizes", () => {
  const sizing = { ...SIZING_CONSTANTS, fingeringMin: 0.6, staffMinMm: 1.5 };
  it("tries the next smaller fingerings, then the next smaller staff with them", () => {
    expect(escalationSizes({ staffSpaceMm: 1.8, fingeringScale: 1 }, sizing)).toEqual([
      { staffSpaceMm: 1.8, fingeringScale: 1 }, { staffSpaceMm: 1.8, fingeringScale: 0.95 }, { staffSpaceMm: 1.75, fingeringScale: 0.95 },
    ]);
  });

  it("stays within the sizing search's bounds", () => {
    expect(escalationSizes({ staffSpaceMm: 1.5, fingeringScale: 0.6 }, sizing)).toEqual([{ staffSpaceMm: 1.5, fingeringScale: 0.6 }]);
    expect(escalationSizes({ staffSpaceMm: 1.6, fingeringScale: 0.6 }, sizing)).toEqual([
      { staffSpaceMm: 1.6, fingeringScale: 0.6 }, { staffSpaceMm: 1.55, fingeringScale: 0.6 },
    ]);
  });

  it("never retries a part without fingerings", () => {
    expect(escalationSizes({ staffSpaceMm: 1.8, fingeringScale: null })).toEqual([{ staffSpaceMm: 1.8, fingeringScale: null }]);
  });
});

describe("withPartFormatting", () => {
  it("changes the part's own settings, keyed by ordinal, keeping the rest", () => {
    const profile: FormattingProfile = { ...DEFAULT_FORMATTING_PROFILE, parts: { Tuba: { fingering: { enabled: true, size: 0.8 } }, "#3": { staffSize: 2 } } };
    expect(withPartFormatting(profile, { ordinal: 2, name: "Tuba" }, { staffSize: 1.7, fingering: { size: 1.1 } }).parts).toEqual({
      "#3": { staffSize: 2 },
      "#2": { staffSize: 1.7, fingering: { enabled: true, size: 1.1 } },
    });
  });
});

describe("profileWithSmartFormatting", () => {
  beforeEach(() => {
    vi.stubGlobal("DOMParser", DOMParser);
    vi.stubGlobal("XMLSerializer", XMLSerializer);
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  const part = { ordinal: 1, name: "Trompete" };
  const page = '<svg xmlns="http://www.w3.org/2000/svg"><g id="a" class="reh"><text>A</text></g></svg>';
  const result = (warnings: { kind: "overflow"; pages: number }[] = []) => ({
    version: SMART_FORMATTING_VERSION,
    parts: [{ ordinal: 1, formatting: { staffSize: 1.8 }, pages: [{ page: 1, svg: page, moves: [{ id: "a", x: 0, y: -3 }] }], unresolved: [], warnings }],
  });
  const laterPage = { target: { id: "b" }, identity: "page 2", x: 0, y: -1 };

  it("writes the number of systems", () => {
    const run = result();
    const withSystems = { ...run, parts: [{ ...run.parts[0], formatting: { staffSize: 1.8, systemsPerPage: 4 } }] };
    expect(profileWithSmartFormatting(DEFAULT_FORMATTING_PROFILE, withSystems, [part]).parts?.["#1"]).toMatchObject({ staffSize: 1.8, systemsPerPage: 4 });
  });

  it("writes the sizes and page-1 moves and records the run", () => {
    const profile = profileWithSmartFormatting(DEFAULT_FORMATTING_PROFILE, result(), [part]);
    expect(profile.parts?.["#1"]?.staffSize).toBe(1.8);
    expect(profile.manualOffsets?.["1"]).toEqual([expect.objectContaining({ target: { id: "a" }, x: 0, y: -3 })]);
    expect(profile.smartFormatting).toEqual({ version: SMART_FORMATTING_VERSION, parts: [1] });
  });

  it("keeps the offsets of later pages only when the part takes more than one page", () => {
    const stored: FormattingProfile = { ...DEFAULT_FORMATTING_PROFILE, manualOffsets: { 1: [laterPage] } };
    expect(profileWithSmartFormatting(stored, result([{ kind: "overflow", pages: 2 }]), [part]).manualOffsets?.["1"])
      .toEqual([expect.objectContaining({ target: { id: "a" } }), laterPage]);
    expect(profileWithSmartFormatting(stored, result(), [part]).manualOffsets?.["1"])
      .toEqual([expect.objectContaining({ target: { id: "a" } })]);
  });
});
