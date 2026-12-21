import { COST, PLACEMENT, PLACEHOLDERS, type MarkingDefault } from "./constants";

export type CollisionConstants = {
  /** Overlaps from this area on, in staff spaces², are collisions (the 045 corpus metric). */
  readonly minAreaSp2: number;
  /** Step of the candidate positions, in staff spaces. */
  readonly stepSp: number;
  /** Largest vertical move tried, in staff spaces, each way. */
  readonly maxDySp: number;
  /**
   * Largest upward move tried, in staff spaces, for the markings that rise over the fingerings
   * (RAISED_OVER_FINGERINGS); they may go up to a staff space below the system above.
   */
  readonly maxRiseSp: number;
  /**
   * Room, in staff spaces, those markings keep from the fingering digits: any overlap with a digit
   * counts there, not only one from minAreaSp2, so a segno does not sit wedged between two digits.
   */
  readonly digitClearanceSp: number;
  /** Largest horizontal move tried, in staff spaces, each way (beyond it only to bring a marking inside the page). */
  readonly maxDxSp: number;
  /** Room left between a marking brought back inside the page and the page's edge, in mm. */
  readonly edgeMarginMm: number;
  /** Cost of each staff space² of overlap with a marking already placed. */
  readonly wOverlap: number;
  /** Cost of each staff space² of overlap, below a collision, with a fixed element (touching). */
  readonly wTouch: number;
  /** Cost of each staff space moved (horizontal moves count `xDistance` times). */
  readonly wDist: number;
  /** Weight of a horizontal staff space against a vertical one in the distance. */
  readonly xDistance: number;
  /** Cost of each unit of house-style penalty (tempo below the staff, fingering off its note…). */
  readonly wStyle: number;
  /** Cost of each unit of the learned placement preference (046); 0 until it exists. */
  readonly wPref: number;
  /** Retries of the layout with smaller sizes when fingerings stay in collisions (043 escalation). */
  readonly maxRetries: number;
  /** True while the values are hand-picked placeholders, not 045's calibration. */
  readonly placeholder: boolean;
};

export const COLLISION_CONSTANTS: CollisionConstants = Object.freeze({
  minAreaSp2: 0.1,
  stepSp: 0.5,
  maxDySp: 3,
  // Enough to clear digits at fingering scale 1.5, about 2.2 staff spaces tall (task 033).
  maxRiseSp: 6,
  digitClearanceSp: 0.3,
  maxDxSp: 2,
  edgeMarginMm: 0.25, // placeholder (045)
  wOverlap: COST.W_OVERLAP,
  wTouch: 2, // placeholder (045)
  wDist: COST.W_DIST,
  xDistance: 1.5, // placeholder (045)
  wStyle: COST.W_STYLE,
  wPref: COST.W_PREF,
  maxRetries: 2,
  placeholder: PLACEHOLDERS.some((name) => name.startsWith("cost.")),
});

/**
 * The order markings are resolved in: each class keeps the room the classes before it took.
 * Fingerings (`fing`) come last, and move only when nothing else clears them.
 */
export const RESOLUTION_ORDER: readonly string[] = Object.freeze(["ending", "reh", "tempo", "repeatMark", "dir", "fing"]);

/** Markings that rise over the fingerings, up to maxRiseSp: voltas, rehearsal marks, segno and coda (task 033). */
export const RAISED_OVER_FINGERINGS: readonly string[] = Object.freeze(["ending", "reh", "repeatMark"]);

/**
 * What a fingering may touch without the collision counting as left unresolved (task 033): no
 * warning and no smaller sizes for it. Digits on an accent, an accidental or another digit still read.
 */
export const ACCEPTED_WITH_FINGERING: readonly string[] = Object.freeze(["fing", "artic", "accid"]);

/** Classes that may also sit below their staff (house style prefers above; the penalty says how much). */
export const BELOW_STAFF_PENALTY: Readonly<Record<string, number>> = Object.freeze({
  ending: 1, reh: 1, tempo: 1, repeatMark: 1, fing: 1, dir: 0.5,
});

/** Mapping from Verovio geometry classes to the hand-formatting labels. */
export type MarkingDefaults = Readonly<Record<string, MarkingDefault | null | undefined>>;
export const markingDefaults = (placement: typeof PLACEMENT): MarkingDefaults => Object.freeze({
  ending: placement.volta,
  reh: placement.rehearsal,
  tempo: placement.tempo,
  repeatMark: placement.jump,
  dir: placement.staffText,
  fing: placement.fingering,
});

export const MARKING_DEFAULTS = markingDefaults(PLACEMENT);
