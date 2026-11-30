// Constants of the collision search (044). Versioned with SMART_FORMATTING_VERSION (index.ts): a
// change here that can change a result needs a new version.
//
// PLACEHOLDERS: the weights and steps below are hand-picked starting values, to be replaced by the
// values the corpus calibration (045, constants.ts) derives, then the version bumped.

export type CollisionConstants = {
  /** Overlaps from this area on, in staff spaces², are collisions (the 045 corpus metric). */
  readonly minAreaSp2: number;
  /** Step of the candidate positions, in staff spaces. */
  readonly stepSp: number;
  /** Largest vertical move tried, in staff spaces, each way. */
  readonly maxDySp: number;
  /** Largest horizontal move tried, in staff spaces, each way (beyond it only to bring a marking inside the page). */
  readonly maxDxSp: number;
  /** Largest horizontal move of a fingering, in staff spaces, each way. */
  readonly fingeringMaxDxSp: number;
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
  maxDxSp: 2,
  fingeringMaxDxSp: 0.5,
  edgeMarginMm: 0.25, // placeholder (045)
  wOverlap: 20, // placeholder (045)
  wTouch: 2, // placeholder (045)
  wDist: 1, // placeholder (045)
  xDistance: 1.5, // placeholder (045)
  wStyle: 2, // placeholder (045)
  wPref: 0,
  maxRetries: 2,
  placeholder: true,
});

/**
 * The order markings are resolved in: each class keeps the room the classes before it took.
 * Fingerings (`fing`) come last, and move only when nothing else clears them.
 */
export const RESOLUTION_ORDER: readonly string[] = Object.freeze(["ending", "reh", "tempo", "repeatMark", "dir", "fing"]);

/** Classes that may also sit below their staff (house style prefers above; the penalty says how much). */
export const BELOW_STAFF_PENALTY: Readonly<Record<string, number>> = Object.freeze({
  ending: 1, reh: 1, tempo: 1, repeatMark: 1, fing: 1, dir: 0.5,
});
