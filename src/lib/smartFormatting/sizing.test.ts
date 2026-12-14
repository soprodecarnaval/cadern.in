import { describe, expect, it } from "vitest";
// @ts-expect-error plain JS engine module, loaded in the worker at run time
import * as renderer from "../browserScore/engine/renderer.js";
import { fingerMm, fingeringScales, fits, searchSizes, staffMm, type FitOutcome, type SizingInput } from "./sizing";
import { SIZING } from "./constants";
import { SHEET_UNITS, SIZING_CONSTANTS, TIGHTER_SPACING } from "./sizingConstants";

const testSizing = {
  ...SIZING_CONSTANTS,
  fingeringMin: 0.6,
  fingeringMax: 1.4,
  tradeOffSteps: 3,
  gainMinMm: 0.4,
  staffMinMm: 1.5,
  fingerComfortMm: 2.6,
  digitHeight: 1.6,
};
const NO_TRIM = { top: 0, bottom: 0, left: 0, right: 0 };
const fitting = (fingered = true): FitOutcome => ({ pages: 1, trim: NO_TRIM, sidesMovable: true, fingered });
const overflowing = (fingered = true): FitOutcome => ({ pages: 2, trim: NO_TRIM, sidesMovable: true, fingered });

type Call = { staff: number; scale: number; spacing: string };
/**
 * A part that fits when `ok(staff space in mm, fingering scale, spacing)`; records each layout.
 * Fitting is monotone in both sizes, as it is for the renderer.
 */
function model(ok: (staff: number, scale: number, spacing: string) => boolean, fingered = true) {
  const calls: Call[] = [];
  const fit = (unit: number, scale: number, spacing: string) => {
    calls.push({ staff: staffMm(unit), scale, spacing });
    return Promise.resolve(ok(staffMm(unit), scale, spacing) ? fitting(fingered) : overflowing(fingered));
  };
  return { calls, fit };
}
/** The largest fingering scale that fits at each staff space, by thresholds (largest staff first). */
const maxScale = (steps: ReadonlyArray<readonly [number, number]>) => (staff: number, scale: number) => {
  const step = steps.find(([above]) => staff >= above - 1e-9);
  return step !== undefined && scale <= step[1] + 1e-9;
};
/** The layouts after stage A (which tries every staff at the smallest fingerings). */
const grown = (calls: readonly Call[]) => calls.filter((call) => call.scale > 0.6);
const search = (fit: SizingInput<string>["fit"], extra: Partial<SizingInput<string>> = {}) =>
  searchSizes<string>({ fit, spacings: ["given", "tight", "tighter"], constants: testSizing, ...extra });

describe("fits", () => {
  it("wants one page with nothing cut at the top or bottom, and only movable markings at the sides", () => {
    expect(fits(fitting())).toBe(true);
    expect(fits(overflowing())).toBe(false);
    expect(fits({ ...fitting(), trim: { ...NO_TRIM, top: 0.5 } })).toBe(false);
    expect(fits({ ...fitting(), trim: { ...NO_TRIM, bottom: 0.5 } })).toBe(false);
    expect(fits({ ...fitting(), trim: { ...NO_TRIM, right: 2 } })).toBe(true);
    expect(fits({ ...fitting(), trim: { ...NO_TRIM, left: 2 }, sidesMovable: false })).toBe(false);
  });
});

describe("searchSizes", () => {
  it("mirrors the renderer's staff sizes and spacing variants", () => {
    expect(SHEET_UNITS).toEqual(renderer.SHEET_UNITS);
    expect(TIGHTER_SPACING).toEqual(renderer.TIGHTER_SPACING);
    const scales = fingeringScales();
    expect(scales[0]).toBe(SIZING.F_MIN);
    expect(scales[scales.length - 1]).toBe(SIZING.F_MAX);
  });

  it("goes up to 3 mm of staff space and, by default, never shrinks the staff for fingerings", async () => {
    expect(staffMm(SHEET_UNITS[0])).toBe(3);
    expect(staffMm(SHEET_UNITS[SHEET_UNITS.length - 1])).toBe(1);
    expect(SIZING_CONSTANTS.tradeOffSteps).toBe(0);
    // Small fingerings at the largest staff (1.0 at 1.8 mm is below comfort) keep that staff.
    const { fit } = model((staff, scale) => staff <= 1.8 && scale <= 1);
    expect(await searchSizes({ fit, spacings: ["given"] })).toMatchObject({ staffSpaceMm: 1.8, stage: "B" });
  });

  it("only sizes the staff of a part without fingerings", async () => {
    const { calls, fit } = model((staff) => staff <= 1.8, false);
    const result = await search(fit);
    expect(result).toMatchObject({ staffSpaceMm: 1.8, fingeringScale: null, stage: "A", fits: true, pages: 1, spacing: "given", warnings: [] });
    expect(calls.every((call) => call.scale === 0.6)).toBe(true);
    expect(result.layouts).toBe(calls.length);
    expect(result.layouts).toBeLessThanOrEqual(8);
  });

  it("grows the fingerings at the largest staff", async () => {
    // 1.0 at 1.8 mm: 2.88 mm digits, comfortable, so no trade-off is tried.
    const { calls, fit } = model(maxScale([[1.81, -1], [1.8, 1.0], [0, 1.4]]));
    const result = await search(fit);
    expect(result).toMatchObject({ staffSpaceMm: 1.8, fingeringScale: 1, stage: "B", fits: true, warnings: [] });
    expect(grown(calls).every((call) => call.staff === 1.8)).toBe(true);
  });

  it("takes a smaller staff when small fingerings grow enough", async () => {
    // 0.6 at 1.8 mm is 1.73 mm; one step smaller, 1.4 at 1.75 mm is 3.92 mm.
    const { fit } = model(maxScale([[1.81, -1], [1.8, 0.6], [0, 1.4]]));
    const result = await search(fit);
    expect(result).toMatchObject({ staffSpaceMm: 1.75, fingeringScale: 1.4, stage: "C", reducedFromMm: 1.8, fits: true,
      warnings: ["STAFF_REDUCED_FOR_FINGERINGS"] });
  });

  it("prefers the smallest step that qualifies", async () => {
    // One step smaller gains 0.65 × 1.75 × 1.6 − 1.728 = 0.09 mm; two steps, 1.2 × 1.7 × 1.6 − 1.728 = 1.54 mm.
    const { fit } = model(maxScale([[1.81, -1], [1.8, 0.6], [1.75, 0.65], [1.7, 1.2], [0, 1.4]]));
    expect(await search(fit)).toMatchObject({ staffSpaceMm: 1.7, fingeringScale: 1.2, stage: "C", reducedFromMm: 1.8 });
  });

  it("refuses the trade-off when the fingerings would not grow enough", async () => {
    // 0.65 at 1.65–1.75 mm is at most 1.82 mm: a gain under 0.4 mm.
    const { fit } = model(maxScale([[1.81, -1], [1.8, 0.6], [1.65, 0.65], [0, 1.4]]));
    expect(await search(fit)).toMatchObject({ staffSpaceMm: 1.8, fingeringScale: 0.6, stage: "B", warnings: [] });
  });

  it("refuses the trade-off below the smallest staff", async () => {
    const { calls, fit } = model(maxScale([[1.51, -1], [1.5, 0.6], [0, 1.4]]));
    expect(await search(fit)).toMatchObject({ staffSpaceMm: 1.5, fingeringScale: 0.6, stage: "B" });
    expect(grown(calls).every((call) => call.staff === 1.5)).toBe(true);
  });

  it("refuses the trade-off when the fingerings are already comfortable", async () => {
    // 0.8 at 2.1 mm is 2.69 mm.
    const { calls, fit } = model(maxScale([[2.11, -1], [2.1, 0.8], [0, 1.4]]));
    expect(await search(fit)).toMatchObject({ staffSpaceMm: 2.1, fingeringScale: 0.8, stage: "B" });
    expect(grown(calls).every((call) => call.staff === 2.1)).toBe(true);
    expect(fingerMm(0.8, 2.1, testSizing)).toBeGreaterThanOrEqual(testSizing.fingerComfortMm);
  });

  it("keeps a fixed staff and only sizes the fingerings", async () => {
    const { calls, fit } = model(maxScale([[1.81, -1], [1.8, 0.6], [0, 1.4]]));
    const result = await search(fit, { fixed: { staffSpaceMm: 1.6 } });
    expect(result).toMatchObject({ staffSpaceMm: 1.6, fingeringScale: 1.4, stage: "B", fits: true });
    expect(new Set(calls.map((call) => call.staff))).toEqual(new Set([1.6]));
  });

  it("keeps a fixed fingering size and only sizes the staff", async () => {
    const { calls, fit } = model(maxScale([[1.91, -1], [1.9, 1.0], [0, 1.4]]));
    const result = await search(fit, { fixed: { fingeringScale: 1 } });
    expect(result).toMatchObject({ staffSpaceMm: 1.9, fingeringScale: 1, stage: "A", fits: true });
    expect(new Set(calls.map((call) => call.scale))).toEqual(new Set([1]));
  });

  it("returns the best attempt and what is cut off when nothing fits", async () => {
    const calls: Call[] = [];
    const result = await search((unit, scale, spacing) => {
      calls.push({ staff: staffMm(unit), scale, spacing });
      return Promise.resolve({ pages: 1, trim: { top: 1.2, bottom: 0, left: 0, right: 3 }, sidesMovable: false, fingered: true });
    });
    expect(result).toMatchObject({ staffSpaceMm: 1, fingeringScale: 0.6, stage: "A", fits: false, spacing: "given",
      trim: { top: 1.2, bottom: 0, left: 0, right: 3 }, warnings: ["TRIMMED_TOP", "TRIMMED_RIGHT"] });
    // One page at the smallest staff: tighter spacing would not help, and is not tried.
    expect(calls.every((call) => call.spacing === "given")).toBe(true);
    const twoPages = model(() => false);
    expect(await search(twoPages.fit)).toMatchObject({ staffSpaceMm: 1, fits: false, pages: 2, spacing: "given", warnings: [] });
    // Each spacing is tried once, at the smallest staff.
    expect(twoPages.calls).toEqual(["given", "tight", "tighter"].map((spacing) => ({ staff: 1, scale: 0.6, spacing })));
  });

  it("finds the largest staff when only the smallest ones are cut at a side", async () => {
    // Verovio can stretch a single system a little past the right edge at the smallest staffs.
    const result = await search((unit) => {
      const staff = staffMm(unit);
      if (staff > 1.9) {return Promise.resolve(overflowing(false));}
      return Promise.resolve({ ...fitting(false), trim: { ...NO_TRIM, right: staff < 1.2 ? 0.23 : 0 }, sidesMovable: false });
    });
    expect(result).toMatchObject({ staffSpaceMm: 1.9, fits: true, stage: "A" });
  });

  it("tightens the spacing only when no staff fits with the part's own", async () => {
    const { calls, fit } = model((staff, scale, spacing) => spacing === "tight" && staff <= 1.2 && scale <= 0.6);
    const result = await search(fit);
    expect(result).toMatchObject({ staffSpaceMm: 1.2, spacing: "tight", stage: "B", warnings: ["SHEET_SPACING_TIGHTENED"] });
    expect(calls.filter((call) => call.spacing === "given")).toHaveLength(1);
    expect(calls.some((call) => call.spacing === "tighter")).toBe(false);
  });

  it("is deterministic and bounded in layouts", async () => {
    // Monotone parts of every shape: the largest scale that fits falls as the staff grows.
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let worst = 0, worstPlain = 0;
    for (let trial = 0; trial < 3000; trial++) {
      const top = Math.floor(random() * (SHEET_UNITS.length + 2)) - 1;
      const thresholds: Array<readonly [number, number]> = [];
      let scale = 0.6 + Math.floor(random() * 4) * 0.05;
      for (let index = SHEET_UNITS.length - 1; index >= 0; index--) {
        if (index < top) {break;}
        scale = Math.min(1.4, scale + Math.floor(random() * 3) * 0.05 * (random() < 0.3 ? 4 : 1));
        thresholds.unshift([staffMm(SHEET_UNITS[index]), scale]);
      }
      const ok = (staff: number, candidate: number) => {
        const step = [...thresholds].reverse().find(([at]) => Math.abs(at - staff) < 1e-9);
        return step !== undefined && candidate <= step[1] + 1e-9;
      };
      const fingered = random() < 0.8;
      const first = model(ok, fingered), second = model(ok, fingered);
      const [a, b] = [await search(first.fit), await search(second.fit)];
      expect(a).toEqual(b);
      expect(first.calls).toEqual(second.calls);
      // Each layout is asked for once.
      expect(new Set(first.calls.map((call) => JSON.stringify(call))).size).toBe(first.calls.length);
      if (fingered) {worst = Math.max(worst, a.layouts);} else {worstPlain = Math.max(worstPlain, a.layouts);}
    }
    expect(worst).toBeLessThanOrEqual(30);
    expect(worstPlain).toBeLessThanOrEqual(8);
  });

  it("stops between layouts when aborted", async () => {
    const controller = new AbortController();
    let layouts = 0;
    const run = search(() => {
      layouts++;
      if (layouts === 3) {controller.abort();}
      return Promise.resolve(fitting());
    }, { signal: controller.signal });
    await expect(run).rejects.toThrow();
    expect(layouts).toBe(3);
  });
});
