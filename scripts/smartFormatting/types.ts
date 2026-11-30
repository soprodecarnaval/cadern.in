// Records of the corpus harness (ticket 045), shared by corpus.ts, report.ts and calibration.ts.
import type { MarkingClass } from "./markings";
import type { PartMetrics } from "./metrics";
import type { OverrideCounts } from "./mscx";
import type { PositionCounts } from "./rendered";

export type ScoreEntry = {
  /** A hash of the score's path in the corpus: names stay out of anything committed. */
  id: string;
  path: string;
  stem: string;
  collection: string;
  set: "primary" | "secondary";
};

export type ScoreResult = {
  score: ScoreEntry;
  split: "train" | "test";
  parts: PartMetrics[];
  /** Hand-formatted parts with no browser part of the same name. */
  unmatchedParts: string[];
  /** Position overrides in the .mscx, over all its parts. */
  overrides: Record<MarkingClass, OverrideCounts>;
  /** Position attributes in each part's MusicXML as the browser import exported it. */
  positions: PositionCounts[];
  noHandPages?: boolean;
  error?: string;
  ms: number;
};
