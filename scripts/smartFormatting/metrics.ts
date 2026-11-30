// Per-part metrics of the corpus harness (ticket 045): the browser's page against the
// hand-formatted one, both read into smart formatting's page geometry.
import { overlapsOf, trimOf, type Box, type Overlap, type PageGeometry, type Side } from "../../src/lib/smartFormatting/geometry";
import { MARKING_CLASSES, markingsOf, matchMarkings, withFileTexts, type ClassMatch, type MarkingClass, type Marking, type Placement } from "./markings";
import type { MscxPart } from "./mscx";
import type { MuseScorePage } from "./museScoreSvg";
import type { RenderedPart, SizingCandidate } from "./rendered";

/** Overlaps smaller than this, in staff spaces², are boxes touching, not collisions. */
export const COLLISION_MIN_AREA = 0.1;
const SIDES: Side[] = ["top", "bottom", "left", "right"];

const HAND_CLASSES: Record<string, MarkingClass> = {
  Fingering: "fingering", StaffText: "staffText", SystemText: "staffText", Tempo: "tempo",
  RehearsalMark: "rehearsal", VoltaSegment: "volta", Jump: "jump", Marker: "jump",
};

export const median = (values: readonly number[]): number | null => {
  if (!values.length) {return null;}
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const round = (value: number | null, places = 3) => value === null ? null : Math.round(value * 10 ** places) / 10 ** places;

export type Collisions = {
  count: number;
  /** Collisions with a fingering on one side. */
  fingering: number;
  /** Count by class pair ("fing|note"). */
  pairs: Record<string, number>;
};

export function collisionsOf(pages: readonly PageGeometry[]): Collisions {
  const collisions: Collisions = { count: 0, fingering: 0, pairs: {} };
  for (const page of pages) {
    for (const overlap of overlapsOf(page).filter((found: Overlap) => found.area >= COLLISION_MIN_AREA)) {
      collisions.count++;
      if (overlap.classes.includes("fing")) {collisions.fingering++;}
      const key = [...overlap.classes].sort().join("|");
      collisions.pairs[key] = (collisions.pairs[key] ?? 0) + 1;
    }
  }
  return collisions;
}

/** The largest overflow of the part's pages on each side, in mm. */
export function trimOfPages(pages: readonly PageGeometry[]): Record<Side, number> {
  const trim = { top: 0, bottom: 0, left: 0, right: 0 };
  for (const page of pages) {
    const found = trimOf(page);
    for (const side of SIDES) {trim[side] = Math.max(trim[side], found[side]);}
  }
  return trim;
}

export type PlacementPair = { class: MarkingClass; hand: Placement; rendered: Placement; sameMeasure: boolean };

export type PartMetrics = {
  part: string;
  ordinal: number;
  fingered: boolean;
  hand: {
    pages: number;
    staffSpaceMm: number | null;
    /** Median digit height of the fingerings in mm (glyph outlines). */
    digitMm: number | null;
    trim: Record<Side, number>;
    collisions: Collisions;
    markings: Record<MarkingClass, number>;
  };
  rendered: {
    pages: number;
    staffSpaceMm: number | null;
    fingeringScale: number | null;
    digitMm: number | null;
    systems: number | null;
    warnings: string[];
    trim: Record<Side, number>;
    collisions: Collisions;
    ms: number;
  };
  /** rendered / hand − 1. */
  staffDelta: number | null;
  digitDelta: number | null;
  match: Record<MarkingClass, ClassMatch>;
  placements: PlacementPair[];
  /** Placements of every hand-formatted marking (matched or not), for the per-class defaults. */
  handPlacements: { class: MarkingClass; placement: Placement }[];
  sizingCandidates?: SizingCandidate[];
  moves?: RenderedPart["moves"] & { measuredFirstPageCollisions: number };
};

/**
 * Staff texts of the hand-formatted page classed as the file classes them: older plugin versions
 * wrote the piratas as staff texts, which only the .mscx tells apart (by their digits). The page's
 * staff texts are taken in order when there are as many as in the file; otherwise all of them are
 * fingerings when all of the file's are.
 */
export function staffTextsAsFile(markings: readonly Marking[], file: MscxPart | null): Marking[] {
  const texts = (file?.markings ?? []).filter((found) => found.element === "StaffText" || found.element === "SystemText");
  if (texts.every((found) => found.class === "staffText")) {return [...markings];}
  const drawn = markings.filter((found) => found.class === "staffText");
  const all = texts.every((found) => found.class === "fingering");
  if (drawn.length !== texts.length && !all) {return [...markings];}
  const classOf = new Map(drawn.map((found, index) => [found, all ? "fingering" as const : texts[index].class]));
  return markings.map((found) => classOf.has(found) ? { ...found, class: classOf.get(found)! } : found);
}

/** Compares one part of a score: the hand-formatted pages and .mscx part with the browser's pages. */
export function partMetrics(hand: readonly MuseScorePage[], file: MscxPart | null, rendered: RenderedPart): PartMetrics {
  const handPages = hand.map((page) => page.geometry);
  const handMarkings: Marking[] = withFileTexts(
    staffTextsAsFile(markingsOf(handPages, hand.map((page) => page.measures), () => null, (box) => box.h,
      (box, _text, pageIndex) => HAND_CLASSES[hand[pageIndex].museScoreClass.get(box.id) ?? ""] ?? null), file),
    Object.fromEntries(MARKING_CLASSES.map((name) => [name, (file?.markings ?? []).filter((found) => found.class === name).map((found) => found.text)])),
  );
  const renderedPages = rendered.pages.map((page) => page.geometry);
  const renderedMarkings = markingsOf(renderedPages, rendered.pages.map((page) => page.measures),
    (box: Box) => rendered.pages.flatMap((page) => page.texts[box.id] ?? [])[0] ?? null,
    (box: Box) => rendered.pages.map((page) => page.digitMm[box.id]).find((value) => value !== undefined));
  const match = matchMarkings(handMarkings, renderedMarkings);
  const count = (markings: readonly Marking[]) =>
    Object.fromEntries(MARKING_CLASSES.map((name) => [name, markings.filter((found) => found.class === name).length])) as Record<MarkingClass, number>;
  const handStaff = median(handPages.map((page) => page.staffSpaceMm).filter((value) => value > 0));
  const handDigit = median(handMarkings.filter((found) => found.class === "fingering").map((found) => found.box.h));
  const renderedStaff = rendered.layout?.staffSpaceMm ?? median(renderedPages.map((page) => page.staffSpaceMm));
  const renderedDigit = median(renderedMarkings.flatMap((found) => found.digitMm !== undefined ? [found.digitMm] : []));
  return {
    part: rendered.name,
    ordinal: rendered.ordinal,
    fingered: rendered.fingered,
    hand: {
      pages: hand.length, staffSpaceMm: round(handStaff), digitMm: round(handDigit),
      trim: trimOfPages(handPages), collisions: collisionsOf(handPages), markings: count(handMarkings),
    },
    rendered: {
      pages: rendered.pages.length, staffSpaceMm: round(renderedStaff), fingeringScale: rendered.fingered ? rendered.layout?.fingeringScale ?? null : null,
      digitMm: round(renderedDigit), systems: rendered.layout?.systems ?? null, warnings: rendered.warnings,
      trim: trimOfPages(renderedPages), collisions: collisionsOf(renderedPages), ms: rendered.ms,
    },
    staffDelta: handStaff && renderedStaff ? round(renderedStaff / handStaff - 1, 4) : null,
    digitDelta: handDigit && renderedDigit ? round(renderedDigit / handDigit - 1, 4) : null,
    match: match.byClass,
    placements: match.pairs.map((pair) => ({ class: pair.hand.class, hand: pair.hand.placement, rendered: pair.rendered.placement,
      sameMeasure: pair.hand.measure >= 0 && pair.hand.measure === pair.rendered.measure })),
    handPlacements: handMarkings.map((found) => ({ class: found.class, placement: found.placement })),
    sizingCandidates: rendered.sizingCandidates,
    moves: rendered.moves && {
      ...rendered.moves,
      measuredFirstPageCollisions: collisionsOf(renderedPages.slice(0, 1)).count,
    },
  };
}
