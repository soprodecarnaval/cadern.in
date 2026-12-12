import { PLACEHOLDERS, SIZING } from "./constants";

export type SizingConstants = {
  /** Smallest fingering scale (Verovio fingeringScale); the staff search (stage A) runs at it. */
  readonly fingeringMin: number;
  /** Largest fingering scale tried; above Verovio's cap of 1 the renderer enlarges the digits. */
  readonly fingeringMax: number;
  /** Step of the fingering scales tried, from fingeringMin. */
  readonly fingeringStep: number;
  /** How many staff steps (0.05 mm of staff space each) the trade-off (stage C) may give up. */
  readonly tradeOffSteps: number;
  /** Least growth of the fingering digits, in mm, that justifies a smaller staff. */
  readonly gainMinMm: number;
  /** The trade-off never takes the staff space below this, in mm. */
  readonly staffMinMm: number;
  /** Fingerings at least this tall, in mm, are comfortable: no trade-off is tried. */
  readonly fingerComfortMm: number;
  /** Height of the fingering digits, in staff spaces, at fingering scale 1. */
  readonly digitHeight: number;
  /** True while the values are ticket 043's placeholders, not 045's calibration. */
  readonly placeholder: boolean;
};

export const SIZING_CONSTANTS: SizingConstants = Object.freeze({
  fingeringMin: SIZING.F_MIN,
  fingeringMax: SIZING.F_MAX,
  fingeringStep: 0.05,
  // The staff is never made smaller for larger fingerings: staff first, then fingerings (016).
  tradeOffSteps: 0,
  gainMinMm: SIZING.GAIN_MIN,
  staffMinMm: SIZING.STAFF_MIN,
  fingerComfortMm: SIZING.FINGER_COMFORT,
  digitHeight: SIZING.FINGER_DIGIT_PER_SCALE,
  placeholder: PLACEHOLDERS.some((name) => name.startsWith("sizing.")),
});

/**
 * Staff sizes the search tries, largest first: Verovio `unit` (half a staff space, in tenths of a
 * mm), 3.0 mm to 1.0 mm of staff space in steps of 0.05 mm. Mirrors the renderer's SHEET_UNITS
 * (checked by a test), so a staff the search picks is one the renderer would have tried.
 */
export const SHEET_UNITS: readonly number[] = Object.freeze(Array.from({ length: 41 }, (_, i) => 15 - i * 0.25));

/**
 * Horizontal spacing tried, in order, when the part fits no staff size with its own spacing.
 * Mirrors the renderer's TIGHTER_SPACING (checked by a test).
 */
export const TIGHTER_SPACING: ReadonlyArray<{ readonly spacingLinear: number; readonly spacingNonLinear: number }> = Object.freeze([
  { spacingLinear: 0.15, spacingNonLinear: 0.55 },
  { spacingLinear: 0.1, spacingNonLinear: 0.5 },
]);
