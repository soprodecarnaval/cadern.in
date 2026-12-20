// The sizing search of smart formatting (043): per part, the largest staff that fits one page with
// nothing cut off; for a part with fingerings, then the staff and fingering scale that give the
// tallest fingering digits (task 033). Pure: the layouts come from an injected `fit`, so the
// decisions are tested without the engine (sheetSizes.ts wires it to the renderer).
import type { TrimSide } from "./types";
import { SHEET_UNITS, SIZING_CONSTANTS, type SizingConstants } from "./sizingConstants";

/** What one layout of the part gave. */
export type FitOutcome = {
  pages: number;
  /** How far the page's elements cross each side, in mm (0 = inside); all 0 when `pages` > 1. */
  trim: Readonly<Record<TrimSide, number>>;
  /** Whether everything that crosses the left or right side is a marking 044 can move. */
  sidesMovable: boolean;
  /** Whether the part has fingerings. */
  fingered: boolean;
};

/**
 * One page, nothing cut off at the top or bottom, and on the left or right only markings that can
 * be moved back in (044).
 */
export function fits(outcome: FitOutcome): boolean {
  const { pages, trim, sidesMovable } = outcome;
  return pages === 1 && trim.top === 0 && trim.bottom === 0 && (sidesMovable || (trim.left === 0 && trim.right === 0));
}

export type SizingWarning = "STAFF_REDUCED_FOR_FINGERINGS" | "SHEET_SPACING_TIGHTENED" | `TRIMMED_${Uppercase<TrimSide>}`;

export type SizingResult<Spacing> = {
  staffSpaceMm: number;
  /** The fingering scale chosen; null for a part without fingerings. */
  fingeringScale: number | null;
  /** The spacing the sizes were found with: `spacings[0]` unless the part fit no staff with it. */
  spacing: Spacing;
  /** The stage that decided: A (staff only), B (fingerings grown at that staff) or C (a smaller staff, taller digits). */
  stage: "A" | "B" | "C";
  /** Whether the chosen layout fits (false: nothing did, and this is the best attempt). */
  fits: boolean;
  pages: number;
  trim: Readonly<Record<TrimSide, number>>;
  /** The largest staff that fit, when stage C took a smaller one for taller digits. */
  reducedFromMm?: number;
  /** Distinct layouts the search asked for. */
  layouts: number;
  warnings: readonly SizingWarning[];
};

export type SizingInput<Spacing> = {
  /** Lays the part out at a staff size (Verovio unit), fingering scale and spacing. */
  fit: (unit: number, fingeringScale: number, spacing: Spacing) => Promise<FitOutcome>;
  /** The part's own spacing first, then tighter ones tried only when no staff fits with it. */
  spacings: readonly [Spacing, ...Spacing[]];
  /** Sizes the search keeps instead of choosing: their stage is skipped. */
  fixed?: { staffSpaceMm?: number; fingeringScale?: number };
  constants?: SizingConstants;
  /** Checked before every layout. */
  signal?: AbortSignal;
};

const SIDES: readonly TrimSide[] = ["top", "bottom", "left", "right"];
const round = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits;
/** Staff space in mm for a Verovio unit (half a staff space, in tenths of a mm). */
export const staffMm = (unit: number) => round(unit / 5, 4);
/** Height of the fingering digits in mm. */
export const fingerMm = (fingeringScale: number, staffSpaceMm: number, constants: SizingConstants = SIZING_CONSTANTS) =>
  fingeringScale * staffSpaceMm * constants.digitHeight;

/** The fingering scales tried, smallest first. */
export function fingeringScales(constants: SizingConstants = SIZING_CONSTANTS): number[] {
  const steps = Math.round((constants.fingeringMax - constants.fingeringMin) / constants.fingeringStep);
  return Array.from({ length: steps + 1 }, (_, i) => round(constants.fingeringMin + i * constants.fingeringStep, 3));
}

/**
 * Index of the largest staff (units, largest first) that fits, null when none does, or "pages" when
 * the part takes more than one page even at the smallest staff. As in the renderer's largestFitting,
 * the smallest staff is laid out first and a binary search finds where the sizes that fit start: a
 * smaller staff never takes more pages. Trimming is not as regular (Verovio can stretch a single
 * system a little past the right edge at the smallest staffs), so the smallest staff only has to
 * take one page for the search to go on.
 */
async function largestUnit(units: readonly number[], outcomeAt: (unit: number) => Promise<FitOutcome>): Promise<number | null | "pages"> {
  const last = units.length - 1;
  if ((await outcomeAt(units[last])).pages > 1) {return "pages";}
  let low = 0, high = last; // the largest that may fit
  while (low < high) {
    const middle = (low + high) >> 1;
    if (fits(await outcomeAt(units[middle]))) {high = middle;} else {low = middle + 1;}
  }
  return fits(await outcomeAt(units[high])) ? high : null;
}

/** Index of the largest scale (smallest first) that fits, given that scales[from] does. */
async function largestScale(scales: readonly number[], from: number, fitsAt: (scale: number) => Promise<boolean>): Promise<number> {
  let low = from, high = scales.length - 1; // scales[low] fits
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (await fitsAt(scales[middle])) {low = middle;} else {high = middle - 1;}
  }
  return low;
}

/**
 * Chooses the staff and fingering sizes of one part:
 * A. the largest staff that fits with the smallest fingerings (tighter spacing only when none does);
 * B. at that staff, the largest fingerings that fit;
 * C. one staff step smaller at a time, down to staffMinMm (at most tradeOffSteps steps): the
 *    smallest scale whose digits beat the tallest so far by gainMinMm is laid out, and when it fits,
 *    larger scales one step at a time while they fit. The tallest digits win; on a near tie (less than
 *    gainMinMm taller) the larger staff stays. The largest scale that fits grows in jumps as the
 *    staff shrinks (a system fewer frees room at once), so a step that does not fit does not end
 *    the search; it ends when even fingeringMax at that staff would not beat the tallest digits.
 * Deterministic, and each layout is asked for once.
 */
export async function searchSizes<Spacing>(input: SizingInput<Spacing>): Promise<SizingResult<Spacing>> {
  const constants = input.constants ?? SIZING_CONSTANTS;
  const { fixed = {}, signal } = input;
  const fixedUnit = fixed.staffSpaceMm === undefined ? undefined : fixed.staffSpaceMm * 5;
  const units = fixedUnit === undefined ? SHEET_UNITS : [fixedUnit];
  const scales = fixed.fingeringScale === undefined ? fingeringScales(constants) : [fixed.fingeringScale];

  const outcomes = new Map<string, FitOutcome>();
  const layout = async (unit: number, scale: number, spacing: number): Promise<FitOutcome> => {
    const key = `${unit}|${scale}|${spacing}`;
    const known = outcomes.get(key);
    if (known) {return known;}
    signal?.throwIfAborted();
    const outcome = await input.fit(unit, scale, input.spacings[spacing]);
    signal?.throwIfAborted();
    outcomes.set(key, outcome);
    return outcome;
  };
  const result = async (
    unit: number, scale: number, spacing: number, stage: SizingResult<Spacing>["stage"], extra: Partial<SizingResult<Spacing>> = {},
  ): Promise<SizingResult<Spacing>> => {
    const outcome = await layout(unit, scale, spacing);
    const fit = fits(outcome);
    const warnings: SizingWarning[] = [];
    if (extra.reducedFromMm !== undefined) {warnings.push("STAFF_REDUCED_FOR_FINGERINGS");}
    if (spacing > 0) {warnings.push("SHEET_SPACING_TIGHTENED");}
    if (!fit) {
      for (const side of SIDES) {if (outcome.trim[side] > 0) {warnings.push(`TRIMMED_${side.toUpperCase() as Uppercase<TrimSide>}`);}}
    }
    return {
      staffSpaceMm: staffMm(unit), fingeringScale: outcome.fingered ? scale : null, spacing: input.spacings[spacing], stage,
      fits: fit, pages: outcome.pages, trim: { ...outcome.trim }, ...extra, layouts: outcomes.size, warnings,
    };
  };

  // A. The largest staff that fits with the smallest fingerings; a tighter spacing only when the
  // part takes more than one page at every staff size (as the renderer does).
  const smallest = scales[0];
  let found: number | null | "pages" = "pages", spacing = 0;
  for (; spacing < input.spacings.length; spacing++) {
    const at = spacing;
    found = await largestUnit(units, (unit) => layout(unit, smallest, at));
    if (found !== "pages") {break;}
  }
  if (found === null || found === "pages") {
    // Nothing fits: the best attempt, as the renderer draws it (smallest staff, the part's spacing).
    return result(units[units.length - 1], smallest, 0, "A");
  }
  const unit = units[found];
  const atStaff = await layout(unit, smallest, spacing);
  if (!atStaff.fingered || scales.length === 1) {return result(unit, smallest, spacing, "A");}

  // B. The largest fingerings at that staff.
  const best = scales[await largestScale(scales, 0, async (scale) => fits(await layout(unit, scale, spacing)))];

  // C. A smaller staff, when that makes the digits taller.
  let tallest = { unit, scale: best, mm: fingerMm(best, staffMm(unit), constants) };
  if (fixedUnit === undefined) {
    for (let k = 1; k <= constants.tradeOffSteps && found + k < units.length; k++) {
      const smaller = units[found + k];
      if (staffMm(smaller) < constants.staffMinMm - 1e-9) {break;}
      const target = tallest.mm + constants.gainMinMm - 1e-9;
      if (fingerMm(scales[scales.length - 1], staffMm(smaller), constants) < target) {break;}
      // The smallest scale that would beat the tallest digits at this staff: when it does not fit,
      // no larger one does.
      const needed = scales.findIndex((scale) => fingerMm(scale, staffMm(smaller), constants) >= target);
      if (!fits(await layout(smaller, scales[needed], spacing))) {continue;}
      // Up one scale at a time: one staff step rarely fits more than a step or two larger.
      let largest = needed;
      while (largest + 1 < scales.length && fits(await layout(smaller, scales[largest + 1], spacing))) {largest++;}
      tallest = { unit: smaller, scale: scales[largest], mm: fingerMm(scales[largest], staffMm(smaller), constants) };
    }
  }
  if (tallest.unit !== unit) {return result(tallest.unit, tallest.scale, spacing, "C", { reducedFromMm: staffMm(unit) });}
  return result(unit, best, spacing, "B");
}
