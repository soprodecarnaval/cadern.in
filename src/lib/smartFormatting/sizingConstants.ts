import { PLACEHOLDERS, SIZING } from "./constants";

export type SizingConstants = {
  /** Smallest fingering scale (Verovio fingeringScale); the staff search (stage A) runs at it. */
  readonly fingeringMin: number;
  /** Largest fingering scale tried; above Verovio's cap of 1 the renderer enlarges the digits. */
  readonly fingeringMax: number;
  /** Step of the fingering scales tried, from fingeringMin. */
  readonly fingeringStep: number;
  /** How many staff steps (0.05 mm of staff space each) stage C may go below the largest fitting staff. */
  readonly tradeOffSteps: number;
  /** How much taller, in mm, the digits must get for stage C to take a smaller staff. */
  readonly gainMinMm: number;
  /** Stage C, and the collision search's escalation, never take the staff space below this, in mm. */
  readonly staffMinMm: number;
  /**
   * Room per note a line needs, as a multiple of the digit height (lines.ts): below it, one more line
   * is tried with a smaller staff.
   */
  readonly minRoomPerDigit: number;
  /** How many staff steps smaller one more line (or even lines) may take (lines.ts), below staffMinMm too. */
  readonly extraLineStaffSteps: number;
  /** Height of the fingering digits, in staff spaces, at fingering scale 1. */
  readonly digitHeight: number;
  /** True while the values are ticket 043's placeholders, not 045's calibration. */
  readonly placeholder: boolean;
};

/** Staff sizes the search tries (SHEET_UNITS). */
const SHEET_UNIT_COUNT = 41;

export const SIZING_CONSTANTS: SizingConstants = Object.freeze({
  fingeringMin: SIZING.F_MIN,
  // Digits first for a part with fingerings (task 033): up to 1.5 (about 2.2 staff spaces tall),
  // down to a 1.5 mm staff space, the smallest the calibrated search already picked. A smaller
  // staff for less than 0.05 mm taller digits is a tie, and the larger staff stays.
  fingeringMax: 1.5,
  fingeringStep: 0.05,
  tradeOffSteps: SHEET_UNIT_COUNT,
  gainMinMm: 0.05,
  staffMinMm: 1.5,
  // Crowded lines (task 033): the layouts judged crowded in the sample had 1.00–1.16 digit heights
  // of room per note, those judged good 1.29 and up; Andança (tuba) needed 4 steps for its 4th line.
  minRoomPerDigit: 1.25,
  extraLineStaffSteps: 4,
  digitHeight: SIZING.FINGER_DIGIT_PER_SCALE,
  placeholder: PLACEHOLDERS.some((name) => name.startsWith("sizing.")),
});

/**
 * Staff sizes the search tries, largest first: Verovio `unit` (half a staff space, in tenths of a
 * mm), 3.0 mm to 1.0 mm of staff space in steps of 0.05 mm. Mirrors the renderer's SHEET_UNITS
 * (checked by a test), so a staff the search picks is one the renderer would have tried.
 */
export const SHEET_UNITS: readonly number[] = Object.freeze(Array.from({ length: SHEET_UNIT_COUNT }, (_, i) => 15 - i * 0.25));

/**
 * Horizontal spacing tried, in order, when the part fits no staff size with its own spacing.
 * Mirrors the renderer's TIGHTER_SPACING (checked by a test).
 */
export const TIGHTER_SPACING: ReadonlyArray<{ readonly spacingLinear: number; readonly spacingNonLinear: number }> = Object.freeze([
  { spacingLinear: 0.15, spacingNonLinear: 0.55 },
  { spacingLinear: 0.1, spacingNonLinear: 0.5 },
]);
