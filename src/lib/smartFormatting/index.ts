// Smart formatting (040): picks explicit staff and fingering sizes and marking
// moves for each part. Loaded with import() only when the flag is on and the
// user confirms the dialog (041). The sizes come from the sizing search (043);
// marking moves (044) are still to come, so `pages` stays empty.
import type { RunSmartFormatting, SmartFormattingPartResult, SmartFormattingReason, TrimSide } from "./types";
import { searchSheetSizes, spacingsFor, type SheetSpacing } from "./sheetSizes";
import type { SizingResult } from "./sizing";

export type * from "./types";

/**
 * The version of the constants (and later the weights) that produced a result; recorded with the
 * revision. 0: the stub. 1: the sizing search (043) with ticket 043's placeholder constants
 * (sizingConstants.ts), pending the corpus calibration (045).
 */
export const SMART_FORMATTING_VERSION = 1;

/** Lets the page paint (and a cancel arrive) between parts. */
const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const SIDES: readonly TrimSide[] = ["top", "bottom", "left", "right"];

/** A part's result from its sizes: explicit settings, and why it needs a look. */
export function partResult(ordinal: number, sizes: SizingResult<SheetSpacing>, given: SheetSpacing): SmartFormattingPartResult {
  const warnings: SmartFormattingReason[] = [];
  if (sizes.pages > 1) {warnings.push({ kind: "overflow", pages: sizes.pages });}
  // Until 044 moves them back in, markings across the left or right side are reported too.
  const sides = SIDES.filter((side) => sizes.trim[side] > 0);
  if (sides.length) {warnings.push({ kind: "trimmed", sides });}
  if (sizes.reducedFromMm !== undefined) {
    warnings.push({ kind: "staff-reduced-for-fingerings", fromMm: sizes.reducedFromMm, toMm: sizes.staffSpaceMm });
  }
  const tightened = sizes.spacing.spacingLinear !== given.spacingLinear || sizes.spacing.spacingNonLinear !== given.spacingNonLinear;
  return {
    ordinal,
    formatting: {
      staffSize: sizes.staffSpaceMm,
      ...(sizes.fingeringScale !== null ? { fingering: { size: sizes.fingeringScale } } : {}),
      // The spacing the sizes were found with, so the part is drawn as it was measured.
      ...(tightened ? { spacing: { linear: sizes.spacing.spacingLinear, nonLinear: sizes.spacing.spacingNonLinear } } : {}),
    },
    pages: [],
    unresolved: [],
    warnings,
  };
}

/**
 * Sizes each part with the sizing search. Sizes the user set by hand are replaced, as the dialog
 * says (and as a second run must replace the first run's), so nothing is passed as fixed.
 */
export const runSmartFormatting: RunSmartFormatting = async (session, parts, profile, { signal, onProgress }) => {
  const results: SmartFormattingPartResult[] = [];
  for (const [index, { part }] of parts.entries()) {
    signal.throwIfAborted();
    onProgress?.({ done: index, total: parts.length, part: part.name });
    await nextTask();
    signal.throwIfAborted();
    const sizes = await searchSheetSizes(session, part, profile, { signal });
    results.push(partResult(part.ordinal, sizes, spacingsFor(profile, part)[0]));
  }
  return { version: SMART_FORMATTING_VERSION, parts: results };
};
