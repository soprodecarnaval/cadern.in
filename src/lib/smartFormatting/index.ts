// Smart formatting (040): picks explicit staff and fingering sizes and marking
// moves for each part. Loaded with import() when a flagged upload starts an
// automatic adjustment. The sizes come from the sizing search (043),
// the marking moves from the collision search (044).
import { SMART_FORMATTING_VERSION } from "./constants";
import type { FormattingProfile, PartFormatting } from "../../../types/formattingProfile";
import type { Part, ScoreSession, SheetMeasure } from "../browserScore/types";
import { partKey, partOverride, resolvePartFormatting } from "../scoreRender/profile";
import { applyManualOffsets, manualOffsetsFromMoves } from "../scoreRender/collisionSvg";
import type {
  PageRect, RunSmartFormatting, SmartFormattingPage, SmartFormattingPartResult, SmartFormattingReason, SmartFormattingResult,
  TrimSide, UnresolvedCollision,
} from "./types";
import { AUTO_SYSTEMS, outcomeOf, searchSheetSizes, spacingsFor, type ParseSvg, type SheetSpacing } from "./sheetSizes";
import { fits, staffMm, type SizingResult } from "./sizing";
import { SHEET_UNITS, SIZING_CONSTANTS, type SizingConstants } from "./sizingConstants";
import { COLLISION_CONSTANTS, type CollisionConstants } from "./collisionConstants";
import { resolveWithEscalation, shiftedGeometry, unresolvedOf } from "./collisions";
import { pageGeometry, trimOf, type Box } from "./geometry";
import { markingMoves, pageMarkings } from "./pageMoves";

export type * from "./types";

export { SMART_FORMATTING_VERSION } from "./constants";

/**
 * Lets the page paint (and a cancel arrive) between parts. A message, not a timer: a background
 * tab runs timers about once a second, which slowed a whole songbook conversion by half (029).
 */
const nextTask = () => new Promise<void>((resolve) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    port1.close();
    resolve();
  };
  port2.postMessage(null);
});

const SIDES: readonly TrimSide[] = ["top", "bottom", "left", "right"];
const parseSvg: ParseSvg = (svg) => new DOMParser().parseFromString(svg, "image/svg+xml");

/** A part's result from its sizes: explicit settings, and why it needs a look. */
export function partResult(
  ordinal: number, sizes: SizingResult<SheetSpacing>, given: SheetSpacing,
  { trim = sizes.trim, systems }: {
    /** What crosses each side once the collision search moved the markings (default: the sizing's). */
    trim?: Readonly<Record<TrimSide, number>>;
    /** Systems on the page, when the part is drawn with a set count. */
    systems?: number;
  } = {},
): SmartFormattingPartResult {
  const warnings: SmartFormattingReason[] = [];
  if (sizes.pages > 1) {warnings.push({ kind: "overflow", pages: sizes.pages });}
  const sides = SIDES.filter((side) => trim[side] > 0);
  if (sides.length) {warnings.push({ kind: "trimmed", sides });}
  // A staff made smaller for taller digits is the rule for parts with fingerings (task 033), not a
  // reason to look again; results stored before it may still carry "staff-reduced-for-fingerings".
  const tightened = sizes.spacing.spacingLinear !== given.spacingLinear || sizes.spacing.spacingNonLinear !== given.spacingNonLinear;
  return {
    ordinal,
    formatting: {
      staffSize: sizes.staffSpaceMm,
      ...(sizes.fingeringScale !== null ? { fingering: { size: sizes.fingeringScale } } : {}),
      // The spacing the sizes were found with, so the part is drawn as it was measured.
      ...(tightened ? { spacing: { linear: sizes.spacing.spacingLinear, nonLinear: sizes.spacing.spacingNonLinear } } : {}),
      ...(systems !== undefined ? { systemsPerPage: systems } : {}),
    },
    pages: [],
    unresolved: [],
    warnings,
  };
}

/** The sizes of one layout: staff space in mm, and the fingering scale (null without fingerings). */
export type LayoutSizes = { staffSpaceMm: number; fingeringScale: number | null };

/**
 * The sizes the collision search tries, in order: the sizing search's, then (escalation, 044 item 7)
 * the next smaller fingering scale, then the next smaller staff with it, within the sizing search's
 * bounds (fingeringMin, the staff sizes it tries and staffMinMm). Parts without fingerings get no retry.
 */
export function escalationSizes(
  first: LayoutSizes,
  sizing: SizingConstants = SIZING_CONSTANTS,
  collision: CollisionConstants = COLLISION_CONSTANTS,
): [LayoutSizes, ...LayoutSizes[]] {
  const sizes: [LayoutSizes, ...LayoutSizes[]] = [first];
  const { staffSpaceMm } = first;
  let { fingeringScale } = first;
  if (fingeringScale === null) {return sizes;}
  if (fingeringScale - sizing.fingeringStep >= sizing.fingeringMin - 1e-9) {
    fingeringScale = Math.round((fingeringScale - sizing.fingeringStep) * 1000) / 1000;
    sizes.push({ staffSpaceMm, fingeringScale });
  }
  const index = SHEET_UNITS.findIndex((unit) => Math.abs(staffMm(unit) - staffSpaceMm) < 1e-6);
  const smaller = index >= 0 ? SHEET_UNITS[index + 1] : undefined;
  if (smaller !== undefined && staffMm(smaller) >= sizing.staffMinMm - 1e-9) {
    sizes.push({ staffSpaceMm: staffMm(smaller), fingeringScale });
  }
  return sizes.slice(0, 1 + collision.maxRetries) as [LayoutSizes, ...LayoutSizes[]];
}

/** The profile with a part's own settings changed, as the size controls write them (keyed by ordinal). */
export function withPartFormatting(profile: FormattingProfile, part: Pick<Part, "ordinal" | "name">, change: PartFormatting): FormattingProfile {
  const base = partOverride(profile, part);
  const { [partKey(part)]: _byOrdinal, [part.name]: _byName, ...others } = profile.parts ?? {};
  return {
    ...profile,
    parts: {
      ...others,
      [partKey(part)]: {
        ...base,
        ...change,
        ...(change.fingering ? { fingering: { ...base.fingering, ...change.fingering } } : {}),
        ...(change.spacing ? { spacing: { ...base.spacing, ...change.spacing } } : {}),
      },
    },
  };
}

/**
 * The profile with a run applied, as the upload screen applies it on import, without the screen's
 * undo and review state: each part's sizes as its own settings, its page-1 moves as manual offsets
 * (offsets for later pages kept when the part overflows), and the run recorded. A run that changed
 * nothing returns the profile as it was.
 */
export function profileWithSmartFormatting(
  profile: FormattingProfile, result: SmartFormattingResult, parts: readonly Pick<Part, "ordinal" | "name">[],
): FormattingProfile {
  let next = profile;
  const adjusted: number[] = [];
  for (const part of result.parts) {
    const target = parts.find((candidate) => candidate.ordinal === part.ordinal);
    if (!target) {continue;}
    const { staffSize, fingering, spacing, systemsPerPage } = part.formatting;
    const change: PartFormatting = {
      ...(staffSize !== undefined ? { staffSize } : {}),
      ...(fingering?.size !== undefined ? { fingering: { size: fingering.size } } : {}),
      ...(spacing ? { spacing: { ...spacing } } : {}),
      ...(systemsPerPage !== undefined ? { systemsPerPage } : {}),
    };
    if (Object.keys(change).length) {
      const changed = withPartFormatting(next, target, change);
      if (JSON.stringify(resolvePartFormatting(changed, target)) !== JSON.stringify(resolvePartFormatting(next, target))) {
        next = changed;
        adjusted.push(part.ordinal);
      }
    }
    const page = part.pages.find((candidate) => candidate.page === 1);
    if (!page) {continue;}
    const previous = next.manualOffsets?.[part.ordinal];
    const onOtherPages = previous?.length && part.warnings.some((warning) => warning.kind === "overflow")
      ? applyManualOffsets(page.svg, previous, false).unmatched
      : [];
    const offsets = [...manualOffsetsFromMoves(page.svg, page.moves), ...onOtherPages];
    if (JSON.stringify(offsets) !== JSON.stringify(previous ?? [])) {
      next = { ...next, manualOffsets: { ...next.manualOffsets, [part.ordinal]: offsets } };
      if (!adjusted.includes(part.ordinal)) {adjusted.push(part.ordinal);}
    }
  }
  return adjusted.length ? { ...next, smartFormatting: { version: result.version, parts: adjusted } } : profile;
}

const rect = ({ x, y, w, h }: Box): PageRect => ({ x, y, w, h });

/**
 * The systems a part is drawn with (task 033): one more than the spacing gives when the part still
 * fits one page with nothing cut at the sizes chosen, so dense lines get room; else the count the
 * spacing gives, written only when the part had a count set (the sizes were found without it).
 * `natural` is the layout at the sizes chosen with the spacing's count; `withSystems` lays it out
 * with a set count. Returns the count to write (undefined: leave the part's own) and its layout.
 */
export async function extraSystem(
  profile: FormattingProfile, part: Pick<Part, "ordinal" | "name">, natural: SheetMeasure,
  withSystems: (count: number) => Promise<SheetMeasure>, parse: ParseSvg = parseSvg,
): Promise<{ systems: number | undefined; measure: SheetMeasure }> {
  const own = resolvePartFormatting(profile, part).systemsPerPage;
  if (natural.pageCount !== 1 || !natural.page) {return { systems: undefined, measure: natural };}
  const count = pageGeometry(parse(natural.page.svg), natural.page.fingerings).systems.length;
  const more = await withSystems(count + 1);
  // The renderer never makes more systems than measures: a count it could not draw is not taken.
  if (more.page && fits(outcomeOf(more, parse)) && pageGeometry(parse(more.page.svg), more.page.fingerings).systems.length === count + 1) {
    return { systems: count + 1, measure: more };
  }
  return { systems: own === "auto" ? undefined : count, measure: natural };
}

/**
 * The marking moves of a part's first page (044): resolves the collisions at the sizes chosen,
 * escalating to smaller sizes while fingerings stay in collisions, then draws the upload-ready page
 * at the sizes kept and expresses the moves on it. When there are other pages, it reports the
 * overflow and only supplies moves on page 1 (044, 7b).
 */
async function resolvePart(
  session: ScoreSession, part: Part, profile: FormattingProfile, sizes: SizingResult<SheetSpacing>, given: SheetSpacing,
  { signal, useProfile: applyProfile, parse = parseSvg }: { signal: AbortSignal; useProfile: (profile: FormattingProfile) => void; parse?: ParseSvg },
): Promise<{ result: SmartFormattingPartResult; profile: FormattingProfile } | null> {
  const first = { staffSpaceMm: sizes.staffSpaceMm, fingeringScale: sizes.fingeringScale };
  const measureAt = ({ staffSpaceMm, fingeringScale }: LayoutSizes, systems: number, includeFirstPageOnOverflow = false) =>
    session.measureSheet(part.id, {
      staffSpaceMm, fingeringScale: fingeringScale ?? SIZING_CONSTANTS.fingeringMin, systems, ...sizes.spacing,
    }, { signal, includeFirstPageOnOverflow });
  const { systems, measure: firstMeasure } = await extraSystem(
    profile, part, await measureAt(first, AUTO_SYSTEMS, true), (count) => measureAt(first, count), parse);
  const layouts = new Map<LayoutSizes, { geometry: ReturnType<typeof pageGeometry>; pageCount: number }>();
  const { attempt } = await resolveWithEscalation<LayoutSizes>({
    sizes: escalationSizes(first),
    signal,
    layout: async (candidate) => {
      const measure = candidate === first ? firstMeasure : await measureAt(candidate, systems ?? AUTO_SYSTEMS);
      if (!measure.page) {return null;}
      const geometry = pageGeometry(parse(measure.page.svg), measure.page.fingerings);
      if (candidate !== first) {
        const trim = trimOf(geometry);
        const sidesMovable = [...trim.elements.left, ...trim.elements.right].every((box) => box.movable);
        if (!fits({ pages: measure.pageCount, trim, sidesMovable, fingered: measure.fingered })) {return null;}
      }
      layouts.set(candidate, { geometry, pageCount: measure.pageCount });
      return geometry;
    },
  });
  if (!attempt) {return null;}
  const measured = layouts.get(attempt.sizes)!;
  const kept: SizingResult<SheetSpacing> = { ...sizes, ...attempt.sizes, pages: measured.pageCount };
  const { resolution } = attempt;
  const base = partResult(part.ordinal, kept, given, { systems });
  // The upload-ready page at the sizes kept: the page the moves apply to (as renderForUpload draws it).
  const drawnWith = withPartFormatting(profile, part, base.formatting);
  signal.throwIfAborted();
  applyProfile(drawnWith);
  const view = { kind: "part" as const, partId: part.id };
  // Abort between calls so an in-flight render does not tear down the upload's score session.
  const { revision, pageCount } = await session.getPages(view);
  signal.throwIfAborted();
  if (pageCount !== measured.pageCount) {return { result: partResult(part.ordinal, { ...kept, pages: pageCount }, given, { systems }), profile: drawnWith };}
  const page = await session.renderPage(view, 1, { expectedRevision: revision });
  signal.throwIfAborted();
  const markings = pageMarkings(parse(page.svg));
  const { moves, unmatched } = markingMoves(markings, resolution.shifts);
  const missing = new Set(unmatched);
  const applied = resolution.shifts.filter((shift) => !missing.has(shift));
  const finalGeometry = unmatched.length
    ? shiftedGeometry(measured.geometry, new Map(applied.map((shift) => [shift.box, shift])))
    : resolution.geometry;
  const unresolved: UnresolvedCollision[] = [
    ...unresolvedOf(finalGeometry).map(({ box, with: other, reason }) => ({
      page: 1,
      targets: [box, ...(other?.movable ? [other] : [])].flatMap(markings.targetsOf),
      box: rect(box),
      classes: [box.class, ...(other ? [other.class] : [])],
      reason,
    })),
    ...unmatched.map(({ box }) => ({
      page: 1, targets: [], box: rect(box), classes: [box.class], reason: "unmatched" as const,
    })),
  ];
  const pages: SmartFormattingPage[] = [{ page: 1, svg: page.svg, moves }];
  const final = partResult(part.ordinal, kept, given, { trim: trimOf(finalGeometry), systems });
  const warnings = unresolved.length
    ? [...final.warnings, { kind: "unresolved-collision" as const, count: unresolved.length }]
    : final.warnings;
  return { result: { ...final, pages, unresolved, warnings }, profile: drawnWith };
}

/**
 * Sizes each part with the sizing search, then moves its markings out of collisions. Sizes the user
 * set by hand can be replaced by another run, so nothing is passed as fixed.
 */
export const runSmartFormatting: RunSmartFormatting = async (session, parts, profile, { signal, onProgress, useProfile }) => {
  const results: SmartFormattingPartResult[] = [];
  let drawing = profile;
  for (const [index, { part }] of parts.entries()) {
    signal.throwIfAborted();
    onProgress?.({ done: index, total: parts.length, part: part.name });
    await nextTask();
    signal.throwIfAborted();
    const sizes = await searchSheetSizes(session, part, profile, { signal });
    const given = spacingsFor(profile, part)[0];
    const resolved = await resolvePart(session, part, drawing, sizes, given, { signal, useProfile });
    if (resolved) {drawing = resolved.profile;}
    results.push(resolved?.result ?? partResult(part.ordinal, sizes, given));
  }
  return { version: SMART_FORMATTING_VERSION, parts: results };
};
