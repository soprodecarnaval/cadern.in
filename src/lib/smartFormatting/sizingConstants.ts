// Constants of the sizing search (043). Versioned with SMART_FORMATTING_VERSION (index.ts): a change
// here that can change a result needs a new version.
//
// PLACEHOLDERS: the thresholds below are the starting values given in ticket 043. They are to be
// replaced by the values the corpus calibration (045) derives, then the version bumped.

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
  fingeringMin: 0.6, // placeholder (045)
  fingeringMax: 1.4, // placeholder (045)
  fingeringStep: 0.05,
  tradeOffSteps: 3, // placeholder (045)
  gainMinMm: 0.4, // placeholder (045)
  staffMinMm: 1.5, // placeholder (045)
  fingerComfortMm: 2.6, // placeholder (045)
  digitHeight: 1.6,
  placeholder: true,
});

/**
 * Staff sizes the search tries, largest first: Verovio `unit` (half a staff space, in tenths of a
 * mm), 2.1 mm to 1.0 mm of staff space in steps of 0.05 mm. Mirrors the renderer's SHEET_UNITS
 * (checked by a test), so a staff the search picks is one the renderer would have tried.
 */
export const SHEET_UNITS: readonly number[] = Object.freeze(Array.from({ length: 23 }, (_, i) => 10.5 - i * 0.25));

/**
 * Horizontal spacing tried, in order, when the part fits no staff size with its own spacing.
 * Mirrors the renderer's TIGHTER_SPACING (checked by a test).
 */
export const TIGHTER_SPACING: ReadonlyArray<{ readonly spacingLinear: number; readonly spacingNonLinear: number }> = Object.freeze([
  { spacingLinear: 0.15, spacingNonLinear: 0.55 },
  { spacingLinear: 0.1, spacingNonLinear: 0.5 },
]);
