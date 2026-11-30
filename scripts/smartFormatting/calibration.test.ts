import { describe, expect, it } from "vitest";
import { calibrate, constantsSource, PLACEHOLDERS, splitOf } from "./calibration";
import { MARKING_CLASSES } from "./markings";
import type { PartMetrics } from "./metrics";
import { overrideCounts } from "./mscx";
import type { ScoreResult } from "./types";

const noTrim = { top: 0, bottom: 0, left: 0, right: 0 };
const none = { count: 0, fingering: 0, pairs: {} };
const matches = Object.fromEntries(MARKING_CLASSES.map((name) => [name, { hand: 0, rendered: 0, matched: 0, sameMeasure: 0, sameText: 0 }])) as PartMetrics["match"];

/** A fingered part: the hand chose `handStaff` and `handDigit`; the browser drew F 0.9 at `browserStaff`. */
const part = (handStaff: number, handDigit: number, browserStaff: number, fingered = true): PartMetrics => ({
  part: "TUBA", ordinal: 1, fingered,
  hand: { pages: 1, staffSpaceMm: handStaff, digitMm: handDigit, trim: noTrim, collisions: none, markings: { fingering: 1, staffText: 0, tempo: 0, rehearsal: 0, volta: 0, jump: 0 } },
  rendered: { pages: 1, staffSpaceMm: browserStaff, fingeringScale: 0.9, digitMm: 0.9 * browserStaff * 1.5, systems: 3, warnings: [], trim: noTrim, collisions: none, ms: 1 },
  staffDelta: browserStaff / handStaff - 1, digitDelta: null, match: matches, placements: [],
  handPlacements: [
    { class: "fingering", placement: { side: "above", dy: 2, dx: 0 } },
    { class: "rehearsal", placement: { side: "above", dy: 3, dx: -1 } },
  ],
});

const result = (id: string, parts: PartMetrics[]): ScoreResult => ({
  score: { id, path: "", stem: "", collection: "", set: "primary" }, split: splitOf(id), parts,
  unmatchedParts: [], overrides: overrideCounts([]), positions: [], ms: 0,
});

describe("splitOf", () => {
  it("is deterministic and keeps about 80% of the scores for calibration", () => {
    const ids = Array.from({ length: 1000 }, (_, i) => `score-${i}`);
    expect(ids.map((id) => splitOf(id))).toEqual(ids.map((id) => splitOf(id)));
    const train = ids.filter((id) => splitOf(id) === "train").length;
    expect(train).toBeGreaterThan(760);
    expect(train).toBeLessThan(840);
    expect(splitOf("score-1", 1)).not.toBe(undefined);
  });
});

describe("calibrate", () => {
  // 40 training scores: staff 1.2–1.59 mm, digits 2.4 mm at 1.5 × staff per unit of scale.
  const results = Array.from({ length: 60 }, (_, i) => result(`s${i}`, [
    part(1.2 + (i % 40) / 100, 2.4, 1.2 + (i % 40) / 100 + 0.1),
    // The same score's part without fingerings: the browser draws the hand-chosen staff.
    part(1.5, 0, 1.5, false),
  ]));
  const calibration = calibrate(results);

  it("fits the sizing constants on the training split only", () => {
    expect(calibration.corpus.trainScores + calibration.corpus.testScores).toBe(60);
    expect(calibration.corpus.trainParts).toBe(2 * calibration.corpus.trainScores);
    expect(calibration.sizing.FINGER_DIGIT_PER_SCALE).toBe(1.5);
    // Hand scales are 2.4 / (staff × 1.5): 1.01–1.33.
    expect(calibration.sizing.F_MIN).toBeGreaterThanOrEqual(1);
    expect(calibration.sizing.F_MAX).toBeLessThanOrEqual(1.35);
    expect(calibration.sizing.STAFF_MIN).toBeGreaterThanOrEqual(1.2);
    expect(calibration.sizing.K).toBe(PLACEHOLDERS.K);
    expect(calibration.sizing.GAIN_MIN).toBe(PLACEHOLDERS.GAIN_MIN);
    expect(calibration.placeholders).toEqual(expect.arrayContaining(["sizing.GAIN_MIN", "sizing.FINGER_COMFORT", "cost.W_OVERLAP", "placement.volta"]));
    expect(calibration.placeholders).not.toContain("sizing.F_MIN");
  });

  it("fits the trade-off only to measured candidates from training scores", () => {
    const candidate = { steps: 1, staffMm: 1.5, digitMm: 2.4 };
    const sizing = results.map((found) => ({
      ...found,
      parts: found.parts.filter((p) => p.fingered).map((p) => ({
        ...p,
        hand: { ...p.hand, staffSpaceMm: candidate.staffMm, digitMm: candidate.digitMm },
        sizingCandidates: [{ steps: 0, staffMm: 1.55, digitMm: 2.2 }, candidate],
      })),
    }));
    const fitted = calibrate(results, 2, sizing);
    expect(fitted.sizing.GAIN_MIN).toBeLessThanOrEqual(0.2);
    expect(fitted.sizing.FINGER_COMFORT).toBeGreaterThan(2.2);
    expect(fitted.evidence.sizingPartsWithTradeOff).toBe(fitted.corpus.trainScores);
    expect(fitted.evidence.tradeOffTrainingError).toBe(0);
    expect(fitted.placeholders).not.toContain("sizing.GAIN_MIN");
  });

  it("fits the scale cap against the hand digit height at the renderer's staff size", () => {
    const sizing = results.map((found) => ({
      ...found,
      parts: found.parts.filter((p) => p.fingered).map((p) => ({
        ...p,
        hand: { ...p.hand, staffSpaceMm: 1.55, digitMm: 2.44125 },
        sizingCandidates: [{ steps: 0, staffMm: 1.55, digitMm: 3.25 }],
      })),
    }));
    const fitted = calibrate(results, 3, sizing);
    expect(fitted.sizing.F_MAX).toBe(1.05);
    expect(fitted.evidence.tradeOffTrainingError).toBe(0);
    expect(fitted.placeholders).toContain("sizing.GAIN_MIN");
  });

  it("sets each class's default side and distance from the hand-formatted medians", () => {
    expect(calibration.placement.rehearsal).toMatchObject({ side: "above", distance: 3, dx: -1, spread: 0, sideShare: 1 });
    expect(calibration.placement.tempo).toBeNull();
  });

  it("keeps the tickets' values when there is too little data", () => {
    const small = calibrate(results.slice(0, 3));
    expect(small.sizing).toMatchObject({ F_MIN: PLACEHOLDERS.F_MIN, F_MAX: PLACEHOLDERS.F_MAX, K: PLACEHOLDERS.K, STAFF_MIN: PLACEHOLDERS.STAFF_MIN });
    expect(small.placeholders).toEqual(expect.arrayContaining(["sizing.F_MIN", "sizing.K", "placement.fingering"]));
  });

  it("writes a constants module that marks the placeholders and names no score", () => {
    const source = constantsSource(calibration);
    expect(source).toContain("export const SMART_FORMATTING_VERSION = 1;");
    expect(source).toMatch(/GAIN_MIN: 0\.4, \/\/ PLACEHOLDER/);
    expect(source).toMatch(/rehearsal: \{ side: "above", distance: 3,/);
    expect(source).toContain("tempo: null, // PLACEHOLDER");
    expect(source).not.toMatch(/s\d+|TUBA/);
  });
});
