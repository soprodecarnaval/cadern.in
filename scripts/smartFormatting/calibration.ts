// Calibration of smart formatting's constants on the hand-formatted corpus (ticket 045): the sizing
// thresholds of 043 and the per-class placement defaults of 044, fitted on 80% of the primary scores
// (split by score, deterministic) and written to src/lib/smartFormatting/constants.ts. The other 20%
// is only reported.
import { createHash } from "node:crypto";
import { MARKING_CLASSES, type MarkingClass, type Side } from "./markings";
import { median } from "./metrics";
import { quantile } from "./report";
import type { SizingCandidate } from "./rendered";
import type { ScoreResult } from "./types";

export const SPLIT_SEED = 45;
/** Share of the scores used for calibration; the rest is held out. */
export const TRAIN_SHARE = 0.8;

/** Train or test, by a hash of the score id: the same score always lands on the same side. */
export function splitOf(id: string, seed = SPLIT_SEED): "train" | "test" {
  const value = parseInt(createHash("sha1").update(`${seed}:${id}`).digest("hex").slice(0, 8), 16);
  return value / 0x100000000 < TRAIN_SHARE ? "train" : "test";
}

/** Values 043 asks for until the corpus says otherwise (ticket 043). */
export const PLACEHOLDERS = { F_MIN: 0.6, F_MAX: 1.4, K: 3, GAIN_MIN: 0.4, STAFF_MIN: 1.5, FINGER_COMFORT: 2.6 } as const;
/** 044's cost weights: the ticket names them but gives no values, and only its search can fit them. */
export const COST_PLACEHOLDERS = { W_OVERLAP: 20, W_DIST: 1, W_STYLE: 2, W_PREF: 0 } as const;
/** Staff sizes 043 steps through: SHEET_UNITS in renderer.js, 0.05 mm of staff space apart. */
const STAFF_STEP_MM = 0.05;

export type MarkingDefault = {
  side: Exclude<Side, "inside">;
  /** Median clearance from the staff on that side, in staff spaces. */
  distance: number;
  /** Median horizontal offset from the anchor, in staff spaces. */
  dx: number;
  /** Interquartile range of the clearance, in staff spaces. */
  spread: number;
  /** Share of the markings on `side`. */
  sideShare: number;
  samples: number;
};

export type Calibration = {
  version: number;
  corpus: { scores: number; parts: number; trainScores: number; trainParts: number; testScores: number; testParts: number; fingeredTrainParts: number };
  sizing: {
    F_MIN: number; F_MAX: number; K: number; GAIN_MIN: number; STAFF_MIN: number; FINGER_COMFORT: number;
    /** Digit height of a fingering over its scale and the staff space: fingerMm(F) = F × staffSpaceMm × this. */
    FINGER_DIGIT_PER_SCALE: number;
  };
  placement: Record<MarkingClass, MarkingDefault | null>;
  cost: Record<keyof typeof COST_PLACEHOLDERS, number>;
  placeholders: string[];
  /** The data behind the values, and what 043's search will need to fit the placeholders. */
  evidence: Record<string, unknown>;
};

const floorTo = (value: number, step: number) => Math.round(Math.floor(value / step + 1e-9) * step * 1000) / 1000;
const ceilTo = (value: number, step: number) => Math.round(Math.ceil(value / step - 1e-9) * step * 1000) / 1000;
const round = (value: number, places = 3) => Math.round(value * 10 ** places) / 10 ** places;
const summary = (values: readonly number[]) => ({
  n: values.length, p05: nullable(quantile(values, 0.05)), p25: nullable(quantile(values, 0.25)), median: nullable(median(values)),
  p75: nullable(quantile(values, 0.75)), p95: nullable(quantile(values, 0.95)),
});
const nullable = (value: number | null) => value === null ? null : round(value);

type SizingObservation = { handStaffMm: number; handDigitMm: number; candidates: SizingCandidate[] };

function fitTradeOff(
  observations: readonly SizingObservation[], staffMin: number,
  range: { min: number; max: number; digitPerScale: number },
) {
  if (observations.length < 10) {return null;}
  // Cap each measured largest-fitting digit at the candidate scale. For smaller scales the
  // production search makes the same choice at each staff as long as fitting is monotone (043).
  const min = Math.min(range.max, round(range.min + 0.05, 2));
  const caps = Array.from({ length: Math.round((range.max - min) / 0.05) + 1 }, (_, i) => round(range.max - i * 0.05, 2));
  type Choice = { cap: number; k: number; gain: number; comfort: number; error: number; n: number };
  let best: Choice | null = null;
  let fullRange: Choice | null = null;
  const gains = [0.4, 0.35, 0.45, 0.3, 0.5, 0.25, 0.55, 0.2, 0.6, 0.15, 0.1, 0.05];
  const comforts = [2.6, 2.5, 2.7, 2.4, 2.8, 2.3, 2.9, 2.2, 3, 2.1, 3.1, 2, 3.2, 3.3, 3.4, 3.5, 3.6];
  for (const cap of caps) {
    const capped = observations.map((part) => ({
      ...part,
      candidates: part.candidates.map((candidate) => ({
        ...candidate, digitMm: Math.min(candidate.digitMm, candidate.staffMm * range.digitPerScale * cap),
      })),
    }));
    const n = capped.filter(({ candidates }) => candidates.slice(1).some((candidate) =>
      candidate.staffMm >= staffMin && candidate.digitMm > candidates[0].digitMm + 1e-9,
    )).length;
    // When tightening the scale range leaves too few trade-offs, use the thresholds we could
    // identify with the full measured range.
    const fallback: Pick<Choice, "k" | "gain" | "comfort"> = fullRange ?? { k: PLACEHOLDERS.K, gain: PLACEHOLDERS.GAIN_MIN, comfort: PLACEHOLDERS.FINGER_COMFORT };
    for (const k of n >= 10 ? [3, 2, 1] : [fallback.k]) {
      for (const gain of n >= 10 ? gains : [fallback.gain]) {
        for (const comfort of n >= 10 ? comforts : [fallback.comfort]) {
          const error = capped.reduce((sum, { handStaffMm, handDigitMm, candidates }) => {
            const largest = candidates[0];
            const tradeOff = largest.digitMm < comfort && candidates.slice(1).find((candidate) =>
              candidate.steps <= k && candidate.staffMm >= staffMin && candidate.digitMm - largest.digitMm >= gain - 1e-9,
            );
            const selected = tradeOff || largest;
            return sum + Math.abs(selected.staffMm / handStaffMm - 1) + Math.abs(selected.digitMm / handDigitMm - 1);
          }, 0) / (2 * capped.length);
          const choice: Choice = { cap, k, gain, comfort, error, n };
          if (cap === range.max && n >= 10 && (!fullRange || error < fullRange.error - 1e-9)) {fullRange = choice;}
          if (best === null || error < best.error - 1e-9) {best = choice;}
        }
      }
    }
  }
  return best && { ...best, fittedOn: best.n >= 10 ? best.n : fullRange?.n ?? 0 };
}

/** Fits the constants on the primary set's training split. */
export function calibrate(results: readonly ScoreResult[], version = 1, sizingResults: readonly ScoreResult[] = []): Calibration {
  const primary = results.filter((result) => result.score.set === "primary" && !result.error && result.parts.length > 0);
  const train = primary.filter((result) => result.split === "train");
  const test = primary.filter((result) => result.split === "test");
  const parts = train.flatMap((result) => result.parts);
  const fingered = parts.filter((part) => part.fingered && part.hand.digitMm && part.hand.staffSpaceMm);
  const placeholders: string[] = [];

  // fingerMm(F) = F × staff space × ratio, measured on the browser's own fingerings.
  const ratios = fingered.flatMap((part) => part.rendered.digitMm && part.rendered.fingeringScale && part.rendered.staffSpaceMm
    ? [part.rendered.digitMm / (part.rendered.fingeringScale * part.rendered.staffSpaceMm)] : []);
  const ratio = median(ratios);
  const digitPerScale = ratio === null ? 1.6 : round(ratio);
  if (ratio === null) {placeholders.push("sizing.FINGER_DIGIT_PER_SCALE");}

  // The fingering scale each hand-formatted part amounts to.
  const handScales = fingered.map((part) => part.hand.digitMm! / (part.hand.staffSpaceMm! * digitPerScale));
  const handStaff = fingered.map((part) => part.hand.staffSpaceMm!);
  const enough = handScales.length >= 10;
  const fMin = enough ? Math.max(0.3, floorTo(quantile(handScales, 0.05)!, 0.05)) : PLACEHOLDERS.F_MIN;
  const fMax = enough ? Math.min(2, ceilTo(quantile(handScales, 0.95)!, 0.05)) : PLACEHOLDERS.F_MAX;
  // The smallest staff contributors chose for fingered parts, leaving out the 10% of long parts that
  // needed less.
  const staffMin = enough ? floorTo(quantile(handStaff, 0.1)!, STAFF_STEP_MM) : PLACEHOLDERS.STAFF_MIN;
  if (!enough) {placeholders.push("sizing.F_MIN", "sizing.F_MAX", "sizing.STAFF_MIN");}

  const trainingIds = new Set(train.map((result) => result.score.id));
  const observations: SizingObservation[] = sizingResults
    .filter((result) => trainingIds.has(result.score.id) && result.split === "train")
    .flatMap((result) => result.parts.flatMap((part) => {
      const { staffSpaceMm, digitMm } = part.hand;
      return staffSpaceMm && digitMm && part.sizingCandidates?.length
        ? [{ handStaffMm: staffSpaceMm, handDigitMm: digitMm, candidates: part.sizingCandidates }] : [];
    }));
  const searchMax = Math.max(fMax, fMin);
  const tradeOff = fitTradeOff(observations, staffMin, { min: fMin, max: searchMax, digitPerScale });
  if (!tradeOff || tradeOff.fittedOn < 10) {placeholders.push("sizing.K", "sizing.GAIN_MIN", "sizing.FINGER_COMFORT");}

  const placement = Object.fromEntries(MARKING_CLASSES.map((name) => {
    const list = parts.flatMap((part) => part.handPlacements.filter((found) => found.class === name).map((found) => found.placement));
    if (list.length < 10) { placeholders.push(`placement.${name}`); return [name, null]; }
    const above = list.filter((found) => found.side === "above").length, below = list.filter((found) => found.side === "below").length;
    const side: "above" | "below" = above >= below ? "above" : "below";
    const onSide = list.filter((found) => found.side === side);
    if (onSide.length < 10) { placeholders.push(`placement.${name}`); return [name, null]; }
    const distances = onSide.map((found) => found.dy);
    return [name, {
      side, distance: round(median(distances)!, 2), dx: round(median(onSide.map((found) => found.dx))!, 2),
      spread: round(quantile(distances, 0.75)! - quantile(distances, 0.25)!, 2), sideShare: round(onSide.length / list.length, 3), samples: list.length,
    } satisfies MarkingDefault];
  })) as Record<MarkingClass, MarkingDefault | null>;
  placeholders.push(...Object.keys(COST_PLACEHOLDERS).map((name) => `cost.${name}`));

  const handDigits = fingered.map((part) => part.hand.digitMm!);
  return {
    version,
    corpus: {
      scores: primary.length, parts: primary.reduce((n, result) => n + result.parts.length, 0),
      trainScores: train.length, trainParts: parts.length, testScores: test.length,
      testParts: test.reduce((n, result) => n + result.parts.length, 0), fingeredTrainParts: fingered.length,
    },
    sizing: { F_MIN: fMin, F_MAX: tradeOff?.cap ?? searchMax, K: tradeOff?.k ?? PLACEHOLDERS.K, GAIN_MIN: tradeOff?.gain ?? PLACEHOLDERS.GAIN_MIN, STAFF_MIN: staffMin, FINGER_COMFORT: tradeOff?.comfort ?? PLACEHOLDERS.FINGER_COMFORT, FINGER_DIGIT_PER_SCALE: digitPerScale },
    placement,
    cost: { ...COST_PLACEHOLDERS },
    placeholders,
    evidence: {
      handFingeringScale: summary(handScales),
      handStaffMmFingered: summary(handStaff),
      handStaffMmUnfingered: summary(parts.filter((part) => !part.fingered && part.hand.staffSpaceMm).map((part) => part.hand.staffSpaceMm!)),
      handDigitMm: summary(handDigits),
      browserDigitMm: summary(fingered.flatMap((part) => part.rendered.digitMm ?? [])),
      digitPerScale: summary(ratios),
      sizingTrainingSampleScores: sizingResults.filter((result) => trainingIds.has(result.score.id) && result.split === "train").length,
      sizingSearchRangeMax: searchMax,
      sizingPartsWithCandidates: observations.length,
      sizingPartsWithTradeOff: tradeOff?.n ?? 0,
      sizingThresholdFitParts: tradeOff?.fittedOn ?? 0,
      tradeOffTrainingError: tradeOff ? round(tradeOff.error, 4) : null,
      // Pairs for fitting GAIN_MIN and FINGER_COMFORT: the hand-chosen staff and digit height against
      // the baseline's, per fingered training part (no names).
      fingeredParts: fingered.map((part) => ({
        handStaffMm: part.hand.staffSpaceMm, handDigitMm: part.hand.digitMm,
        browserStaffMm: part.rendered.staffSpaceMm, browserDigitMm: part.rendered.digitMm, browserPages: part.rendered.pages,
      })),
    },
  };
}

const json = (value: unknown) => JSON.stringify(value);

/** The constants module, as written to src/lib/smartFormatting/constants.ts. */
export function constantsSource(calibration: Calibration): string {
  const { corpus, sizing, placement, cost, placeholders, evidence } = calibration;
  const marked = (path: string) => placeholders.includes(path) ? " // PLACEHOLDER: not calibrated yet" : "";
  const lines = [
    "// Smart formatting constants (040), generated by scripts/smartFormatting/corpus.ts --calibrate",
    "// (ticket 045) from the hand-formatted corpus. Do not edit by hand: run the script again.",
    `// Corpus: ${corpus.scores} primary scores (${corpus.parts} parts), split by score (seed ${SPLIT_SEED}):`,
    `// ${corpus.trainScores} scores (${corpus.trainParts} parts, ${corpus.fingeredTrainParts} with fingerings) for calibration,`,
    `// ${corpus.testScores} (${corpus.testParts} parts) held out for the report.`,
    ...(evidence.sizingTrainingSampleScores ? [
      `// Sizing candidates measured on ${Number(evidence.sizingTrainingSampleScores)} training scores (${Number(evidence.sizingPartsWithCandidates)} fingered parts).`,
    ] : []),
    "// Values marked PLACEHOLDER keep the tickets' initial values until 043/044 can be fitted on the corpus.",
    "",
    "/** Recorded with each result so a stored revision can be traced back to these constants. */",
    `export const SMART_FORMATTING_VERSION = ${calibration.version};`,
    "",
    "/** Default placement of a marking class (044), in staff spaces, from the hand-formatted medians. */",
    "export type MarkingDefault = {",
    "  side: \"above\" | \"below\";",
    "  /** Clearance from the staff on that side. */",
    "  distance: number;",
    "  /** Offset from the anchor: a fingering's note centre, else the nearest note or rest's left edge. */",
    "  dx: number;",
    "  /** Interquartile range of the clearance. */",
    "  spread: number;",
    "  /** Share of the hand-formatted markings on `side`. */",
    "  sideShare: number;",
    "  samples: number;",
    "};",
    "",
    "export const SIZING = {",
    `  /** Smallest fingering scale the search tries (043). */`,
    `  F_MIN: ${sizing.F_MIN},${marked("sizing.F_MIN")}`,
    `  /** Largest fingering scale the search tries (043). */`,
    `  F_MAX: ${sizing.F_MAX},${marked("sizing.F_MAX")}`,
    `  /** Staff steps (0.05 mm) the trade-off may go below the largest fitting staff. */`,
    `  K: ${sizing.K},${marked("sizing.K")}`,
    `  /** Fingering growth in mm that justifies a smaller staff. */`,
    `  GAIN_MIN: ${sizing.GAIN_MIN},${marked("sizing.GAIN_MIN")}`,
    `  /** Smallest staff space in mm the trade-off may reach. */`,
    `  STAFF_MIN: ${sizing.STAFF_MIN},${marked("sizing.STAFF_MIN")}`,
    `  /** Fingering digit height in mm above which the staff is never reduced for fingerings. */`,
    `  FINGER_COMFORT: ${sizing.FINGER_COMFORT},${marked("sizing.FINGER_COMFORT")}`,
    `  /** fingerMm(F) = F × staffSpaceMm × FINGER_DIGIT_PER_SCALE (digit height, measured on the renderer). */`,
    `  FINGER_DIGIT_PER_SCALE: ${sizing.FINGER_DIGIT_PER_SCALE},${marked("sizing.FINGER_DIGIT_PER_SCALE")}`,
    "} as const;",
    "",
    "export const PLACEMENT: Readonly<Record<\"fingering\" | \"staffText\" | \"tempo\" | \"rehearsal\" | \"volta\" | \"jump\", MarkingDefault | null>> = {",
    ...MARKING_CLASSES.map((name) => `  ${name}: ${placement[name] ? json(placement[name]).replace(/"(\w+)":/g, "$1: ").replace(/,(?=\w)/g, ", ").replace(/^\{/, "{ ").replace(/\}$/, " }") : "null"},${marked(`placement.${name}`)}`),
    "};",
    "",
    "/** Collision cost weights (044). */",
    "export const COST = {",
    ...Object.entries(cost).map(([name, value]) => `  ${name}: ${value},${marked(`cost.${name}`)}`),
    "} as const;",
    "",
    "/** The constants that are still the tickets' initial values. */",
    `export const PLACEHOLDERS: readonly string[] = ${json(placeholders).replace(/,/g, ", ")};`,
    "",
  ];
  return lines.join("\n");
}
