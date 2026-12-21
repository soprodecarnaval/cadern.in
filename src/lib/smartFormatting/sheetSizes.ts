// The sizing search (sizing.ts) on a real part: each candidate is one layout by the session's
// measureSheet, checked on all four sides with the page geometry of 042.
import type { FormattingProfile } from "../../../types/formattingProfile";
import type { Part, ScoreSession, SheetMeasure } from "../browserScore/types";
import { resolvePartFormatting } from "../scoreRender/profile";
import { pageGeometry, trimOf } from "./geometry";
import { searchSizes, staffMm, type FitOutcome, type SizingResult } from "./sizing";
import { TIGHTER_SPACING, type SizingConstants } from "./sizingConstants";

export type SheetSpacing = { spacingLinear: number; spacingNonLinear: number };

/**
 * `systems` for a layout with as many systems as the spacing gives (the renderer's default), in
 * place of a count the profile set: sizes are chosen afresh by every run, and so is the count.
 */
export const AUTO_SYSTEMS = 0;

/** Parses an SVG page; the browser's DOMParser by default. */
export type ParseSvg = (svg: string) => Document;
const parseSvg: ParseSvg = (svg) => new DOMParser().parseFromString(svg, "image/svg+xml");

/** How a measured layout fits (sizing.ts `FitOutcome`), from its boxed page. */
export function outcomeOf(measure: SheetMeasure, parse: ParseSvg = parseSvg): FitOutcome {
  const none = { top: 0, bottom: 0, left: 0, right: 0 };
  if (measure.pageCount !== 1 || !measure.page) {
    return { pages: Math.max(measure.pageCount, 1), trim: none, sidesMovable: false, fingered: measure.fingered };
  }
  const trim = trimOf(pageGeometry(parse(measure.page.svg), measure.page.fingerings));
  return {
    pages: 1,
    trim: { top: trim.top, bottom: trim.bottom, left: trim.left, right: trim.right },
    sidesMovable: [...trim.elements.left, ...trim.elements.right].every((box) => box.movable),
    fingered: measure.fingered,
  };
}

/** The part's own spacing, then the renderer's tighter ones (only those tighter than it). */
export function spacingsFor(profile: FormattingProfile, part: Pick<Part, "ordinal" | "name">): [SheetSpacing, ...SheetSpacing[]] {
  const { spacing } = resolvePartFormatting(profile, part);
  const given = { spacingLinear: spacing.linear, spacingNonLinear: spacing.nonLinear };
  return [given, ...TIGHTER_SPACING.filter((tight) => tight.spacingLinear < given.spacingLinear).map((tight) => ({ ...tight }))];
}

export type SearchSheetSizesOptions = {
  /** Checked before every layout; a layout already started finishes. */
  signal: AbortSignal;
  /** Sizes to keep instead of choosing them. */
  fixed?: { staffSpaceMm?: number; fingeringScale?: number };
  constants?: SizingConstants;
  parse?: ParseSvg;
};

/**
 * Chooses the staff and fingering sizes of one part of an open session (043). The part is laid out
 * with the host's partTransform and partLayout (the draft profile `profile` describes), with only the
 * staff size, fingering scale, number of systems (as the spacing gives) and, when nothing fits, the
 * horizontal spacing replaced. Measuring draws no preview and invalidates nothing, so previews may
 * render meanwhile.
 */
export function searchSheetSizes(
  session: ScoreSession,
  part: Part,
  profile: FormattingProfile,
  options: SearchSheetSizesOptions,
): Promise<SizingResult<SheetSpacing>> {
  const { signal, parse } = options;
  return searchSizes<SheetSpacing>({
    spacings: spacingsFor(profile, part),
    fixed: options.fixed,
    constants: options.constants,
    signal,
    fit: async (unit, fingeringScale, spacing) =>
      outcomeOf(await session.measureSheet(part.id, { staffSpaceMm: staffMm(unit), fingeringScale, systems: AUTO_SYSTEMS, ...spacing }, { signal }), parse),
  });
}
