import { DOMParser } from "@xmldom/xmldom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Part, ScoreSession, SheetLayout, SheetMeasure } from "../browserScore/types";
import { DEFAULT_FORMATTING_PROFILE } from "../../../types/formattingProfile";
import { SMART_FORMATTING_VERSION, partResult, runSmartFormatting, type SmartFormattingProgress } from ".";

const part = (ordinal: number, name: string) => ({ part: { id: `p${ordinal}`, ordinal, name } as Part, instrument: "tuba" as const });
// A page with nothing on it: nothing crosses any side.
const EMPTY_PAGE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 190 128"><svg class="definition-scale" viewBox="0 0 19000 12800"/></svg>`;

/** A session whose parts fit up to 1.8 mm of staff space and fingering scale 1; part 1 has fingerings. */
function fakeSession() {
  const layouts: Array<{ partId: string; layout: SheetLayout }> = [];
  const measureSheet = vi.fn((partId: string, layout: SheetLayout): Promise<SheetMeasure> => {
    layouts.push({ partId, layout });
    const fits = layout.staffSpaceMm! <= 1.8 + 1e-9 && layout.fingeringScale! <= 1 + 1e-9;
    return Promise.resolve({ pageCount: fits ? 1 : 2, staffSpaceMm: layout.staffSpaceMm!, fingeringScale: layout.fingeringScale!, fingered: partId === "p1",
      ...(fits ? { page: { svg: EMPTY_PAGE, fingerings: [] } } : {}) });
  });
  const session = { measureSheet } as unknown as ScoreSession;
  return { session, layouts, measureSheet };
}
const options = (signal: AbortSignal, onProgress?: (step: SmartFormattingProgress) => void) => ({
  signal, onProgress, useProfile: () => { throw new Error("The sizing search measures without changing the profile"); },
});

describe("runSmartFormatting", () => {
  beforeEach(() => { vi.stubGlobal("DOMParser", DOMParser); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("sizes each part with the search and reports progress", async () => {
    const { session, layouts } = fakeSession();
    const progress: SmartFormattingProgress[] = [];
    const result = await runSmartFormatting(session, [part(1, "Pete"), part(2, "Tuba")], DEFAULT_FORMATTING_PROFILE,
      options(new AbortController().signal, (step) => progress.push(step)));
    expect(progress).toEqual([{ done: 0, total: 2, part: "Pete" }, { done: 1, total: 2, part: "Tuba" }]);
    expect(SMART_FORMATTING_VERSION).toBe(1);
    expect(result).toEqual({
      version: SMART_FORMATTING_VERSION,
      parts: [
        { ordinal: 1, formatting: { staffSize: 1.8, fingering: { size: 1 } }, pages: [], unresolved: [], warnings: [] },
        { ordinal: 2, formatting: { staffSize: 1.8 }, pages: [], unresolved: [], warnings: [] },
      ],
    });
    // Measured with the part's own spacing (the profile's default).
    expect(layouts[0].layout).toMatchObject({ spacingLinear: 0.21, spacingNonLinear: 0.6 });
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

  it("reports a staff reduced for the fingerings", () => {
    expect(partResult(3, { ...sizes, reducedFromMm: 1.8 }, given).warnings).toEqual([{ kind: "staff-reduced-for-fingerings", fromMm: 1.8, toMm: 1.75 }]);
  });

  it("reports what is cut off, on more pages or at the sides", () => {
    expect(partResult(3, { ...sizes, fits: false, pages: 2 }, given).warnings).toEqual([{ kind: "overflow", pages: 2 }]);
    expect(partResult(3, { ...sizes, trim: { top: 0.4, bottom: 0, left: 0, right: 1 } }, given).warnings)
      .toEqual([{ kind: "trimmed", sides: ["top", "right"] }]);
  });

  it("writes a tightened spacing", () => {
    const tight = { spacingLinear: 0.15, spacingNonLinear: 0.55 };
    expect(partResult(3, { ...sizes, spacing: tight }, given).formatting).toEqual({ staffSize: 1.75, fingering: { size: 1.4 }, spacing: { linear: 0.15, nonLinear: 0.55 } });
  });
});
