// The corpus report (ticket 045): a Markdown summary and CSVs, written outside the repository
// because they name scores.
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MARKING_CLASSES } from "./markings";
import { median, type PartMetrics } from "./metrics";
import { POSITION_ELEMENTS } from "./rendered";
import type { Calibration } from "./calibration";
import type { ScoreResult } from "./types";

const SIDES = ["top", "bottom", "left", "right"] as const;

export const quantile = (values: readonly number[], q: number): number | null => {
  if (!values.length) {return null;}
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * q;
  const low = Math.floor(position), high = Math.ceil(position);
  return sorted[low] + (sorted[high] - sorted[low]) * (position - low);
};
const fixed = (value: number | null | undefined, places = 2) => value === null || value === undefined || !Number.isFinite(value) ? "–" : value.toFixed(places);
const percent = (part: number, whole: number) => whole ? `${(part / whole * 100).toFixed(1)}%` : "–";
const signedPercent = (value: number | null) => value === null ? "–" : `${value >= 0 ? "+" : ""}${(value * 100).toFixed(1)}%`;
const csvCell = (value: unknown) => {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
const csv = (rows: readonly (readonly unknown[])[]) => rows.map((row) => row.map(csvCell).join(",")).join("\n") + "\n";

type Group = { label: string; results: ScoreResult[]; smart?: boolean };

function distribution(label: string, values: readonly number[], format: (value: number | null) => string) {
  return `| ${label} | ${values.length} | ${format(quantile(values, 0.1))} | ${format(median(values))} | ${format(quantile(values, 0.9))} |`;
}

/** The baseline section for one group of scores. */
export function groupSection({ label, results, smart }: Group): string {
  const parts = results.flatMap((result) => result.parts);
  const errors = results.filter((result) => result.error);
  const fingered = parts.filter((part) => part.fingered);
  const lines: string[] = [`## ${label}`, ""];
  lines.push(`Scores: ${results.length} (${errors.length} failed, ${results.filter((result) => result.noHandPages).length} without hand-formatted SVGs), parts compared: ${parts.length} (${fingered.length} with fingerings), hand parts without a browser part: ${results.reduce((n, result) => n + result.unmatchedParts.length, 0)}.`, "");
  lines.push("### Pages and trim", "", `| | Browser (${smart ? "smart" : "baseline"}) | Hand-formatted |`, "|---|---|---|");
  lines.push(`| Parts on more than one page | ${parts.filter((part) => part.rendered.pages > 1).length} (${percent(parts.filter((part) => part.rendered.pages > 1).length, parts.length)}) | ${parts.filter((part) => part.hand.pages > 1).length} (${percent(parts.filter((part) => part.hand.pages > 1).length, parts.length)}) |`);
  for (const side of SIDES) {
    const rendered = parts.filter((part) => part.rendered.trim[side] > 0), hand = parts.filter((part) => part.hand.trim[side] > 0);
    lines.push(`| Parts trimmed at the ${side} (median / max mm) | ${rendered.length} (${percent(rendered.length, parts.length)}; ${fixed(median(rendered.map((part) => part.rendered.trim[side])))} / ${fixed(Math.max(0, ...rendered.map((part) => part.rendered.trim[side])))}) | ${hand.length} (${percent(hand.length, parts.length)}; ${fixed(median(hand.map((part) => part.hand.trim[side])))} / ${fixed(Math.max(0, ...hand.map((part) => part.hand.trim[side])))}) |`);
  }
  const anyTrim = (part: PartMetrics, side: "rendered" | "hand") => SIDES.some((name) => part[side].trim[name] > 0);
  lines.push(`| Parts trimmed on any side | ${parts.filter((part) => anyTrim(part, "rendered")).length} (${percent(parts.filter((part) => anyTrim(part, "rendered")).length, parts.length)}) | ${parts.filter((part) => anyTrim(part, "hand")).length} (${percent(parts.filter((part) => anyTrim(part, "hand")).length, parts.length)}) |`, "");

  lines.push("### Collisions per part (overlaps ≥ 0.1 staff space²)", "", "| | Parts | p10 | Median | p90 | Mean |", "|---|---|---|---|---|---|");
  const row = (name: string, values: number[]) => `| ${name} | ${values.length} | ${fixed(quantile(values, 0.1), 1)} | ${fixed(median(values), 1)} | ${fixed(quantile(values, 0.9), 1)} | ${fixed(values.reduce((a, b) => a + b, 0) / (values.length || 1), 2)} |`;
  lines.push(row("Browser, all", parts.map((part) => part.rendered.collisions.count)));
  lines.push(row("Hand-formatted, all", parts.map((part) => part.hand.collisions.count)));
  lines.push(row("Browser, with a fingering", fingered.map((part) => part.rendered.collisions.fingering)));
  lines.push(row("Hand-formatted, with a fingering", fingered.map((part) => part.hand.collisions.fingering)), "");
  lines.push(`Parts where the browser has no more collisions than the hand-formatted page: ${percent(parts.filter((part) => part.rendered.collisions.count <= part.hand.collisions.count).length, parts.length)}.`, "");
  const pairs = new Map<string, [number, number]>();
  for (const part of parts) {
    for (const [key, count] of Object.entries(part.rendered.collisions.pairs)) {pairs.set(key, [(pairs.get(key)?.[0] ?? 0) + count, pairs.get(key)?.[1] ?? 0]);}
    for (const [key, count] of Object.entries(part.hand.collisions.pairs)) {pairs.set(key, [pairs.get(key)?.[0] ?? 0, (pairs.get(key)?.[1] ?? 0) + count]);}
  }
  lines.push("Most frequent class pairs (browser / hand): " + [...pairs].sort((a, b) => b[1][0] + b[1][1] - a[1][0] - a[1][1]).slice(0, 10).map(([key, [r, h]]) => `${key} ${r}/${h}`).join(", ") + ".", "");

  lines.push("### Sizes against the hand-formatted page (browser / hand − 1)", "", "| | Parts | p10 | Median | p90 |", "|---|---|---|---|---|");
  const deltas = (list: PartMetrics[], key: "staffDelta" | "digitDelta") => list.flatMap((part) => part[key] === null ? [] : [part[key]!]);
  lines.push(distribution("Staff space, all parts", deltas(parts, "staffDelta"), signedPercent));
  lines.push(distribution("Staff space, parts without fingerings", deltas(parts.filter((part) => !part.fingered), "staffDelta"), signedPercent));
  lines.push(distribution("Staff space, parts with fingerings", deltas(fingered, "staffDelta"), signedPercent));
  lines.push(distribution("Fingering digit height", deltas(fingered, "digitDelta"), signedPercent));
  lines.push(distribution("|Staff space difference|", deltas(parts, "staffDelta").map(Math.abs), signedPercent));
  lines.push(distribution("|Fingering difference|", deltas(fingered, "digitDelta").map(Math.abs), signedPercent), "");
  lines.push("| Absolute sizes (mm) | Parts | p10 | Median | p90 |", "|---|---|---|---|---|");
  const mm = (value: number | null) => fixed(value, 3);
  lines.push(distribution("Hand staff space", parts.flatMap((part) => part.hand.staffSpaceMm ?? []), mm));
  lines.push(distribution("Browser staff space", parts.flatMap((part) => part.rendered.staffSpaceMm ?? []), mm));
  lines.push(distribution("Hand staff space, fingered parts", fingered.flatMap((part) => part.hand.staffSpaceMm ?? []), mm));
  lines.push(distribution("Hand fingering digit height", fingered.flatMap((part) => part.hand.digitMm ?? []), mm));
  lines.push(distribution("Browser fingering digit height", fingered.flatMap((part) => part.rendered.digitMm ?? []), mm), "");

  lines.push("### Marking matches", "", "| Class | Hand | Browser | Matched | of hand | of browser | same measure | same text |", "|---|---|---|---|---|---|---|---|");
  for (const name of MARKING_CLASSES) {
    const sum = (key: "hand" | "rendered" | "matched" | "sameMeasure" | "sameText") => parts.reduce((n, part) => n + part.match[name][key], 0);
    lines.push(`| ${name} | ${sum("hand")} | ${sum("rendered")} | ${sum("matched")} | ${percent(sum("matched"), sum("hand"))} | ${percent(sum("matched"), sum("rendered"))} | ${percent(sum("sameMeasure"), sum("matched"))} | ${percent(sum("sameText"), sum("matched"))} |`);
  }
  lines.push("");

  lines.push("### Placement of matched markings (staff spaces)", "", "| Class | Pairs | Hand side above | Same side | Hand dy median | Browser dy median | median |Δdy| | median |Δdx| |", "|---|---|---|---|---|---|---|---|");
  for (const name of MARKING_CLASSES) {
    const list = parts.flatMap((part) => part.placements.filter((pair) => pair.class === name));
    lines.push(`| ${name} | ${list.length} | ${percent(list.filter((pair) => pair.hand.side === "above").length, list.length)} | ${percent(list.filter((pair) => pair.hand.side === pair.rendered.side).length, list.length)} | ${fixed(median(list.map((pair) => pair.hand.dy)))} | ${fixed(median(list.map((pair) => pair.rendered.dy)))} | ${fixed(median(list.map((pair) => Math.abs(pair.hand.dy - pair.rendered.dy))))} | ${fixed(median(list.map((pair) => Math.abs(pair.hand.dx - pair.rendered.dx))))} |`);
  }
  lines.push("");

  lines.push("### Position overrides in the .mscx (all parts of the file)", "", "| Class | Elements | `<offset>` | offset with x ≠ 0 | `autoplace` off | `<placement>` |", "|---|---|---|---|---|---|");
  for (const name of MARKING_CLASSES) {
    const sum = (key: "elements" | "offset" | "offsetX" | "autoplaceOff" | "placement") => results.reduce((n, result) => n + result.overrides[name][key], 0);
    lines.push(`| ${name} | ${sum("elements")} | ${sum("offset")} (${percent(sum("offset"), sum("elements"))}) | ${sum("offsetX")} | ${sum("autoplaceOff")} | ${sum("placement")} |`);
  }
  lines.push("", "MusicXML from the browser import (per rendered part, before the clean-up): elements with a position attribute (default-x/y, relative-x/y):", "");
  lines.push("| Element | Elements | Positioned |", "|---|---|---|");
  for (const name of POSITION_ELEMENTS) {
    const total = results.flatMap((result) => result.positions).reduce((n, counts) => n + (counts[name]?.elements ?? 0), 0);
    const positioned = results.flatMap((result) => result.positions).reduce((n, counts) => n + (counts[name]?.positioned ?? 0), 0);
    lines.push(`| ${name} | ${total} | ${positioned} (${percent(positioned, total)}) |`);
  }
  lines.push("");
  const times = parts.map((part) => part.rendered.ms);
  lines.push(`Time: median ${fixed((median(results.map((result) => result.ms)) ?? 0) / 1000, 1)} s per score (cached renders are near 0), median ${fixed((median(times) ?? 0) / 1000, 2)} s per part render.`, "");
  if (errors.length) {lines.push("Failures: " + errors.map((result) => `${result.score.stem} (${result.error ?? ""})`).join("; ") + ".", "");}
  return lines.join("\n");
}

export async function writeReport(out: string, results: readonly ScoreResult[], run: { elapsedMs: number; suffix: string; mode: "baseline" | "sizing" | "smart"; sample: number | null }): Promise<void> {
  const primary = results.filter((result) => result.score.set === "primary");
  const secondary = results.filter((result) => result.score.set === "secondary");
  const groups: Group[] = [
    { label: "Primary set (2026 collections)", results: primary },
    { label: "Primary set, held-out 20%", results: primary.filter((result) => result.split === "test") },
    { label: "Secondary set (older collections)", results: secondary },
  ].filter((group) => group.results.length);
  const header = [
    `# Smart formatting corpus report (045)${run.suffix === "-stripped" ? " — MusicXML position attributes stripped" : ""}`, "",
    run.mode === "smart" ? "Smart formatting: the upload run applied to each matched part, with geometry read after the saved moves." :
      run.mode === "sizing" ? "Calibration candidates: parts with fingerings, measured at the largest fitting staff and up to three smaller staff sizes." :
      "Baseline: the default profile, using the hand-formatted part selection and fingering choices.", "",
    `Run: ${results.length} scores${run.sample ? ` (deterministic sample of ${run.sample} per set)` : ""}, ${Math.round(run.elapsedMs / 1000)} s in total.`, "",
  ];
  const { suffix } = run;
  await writeFile(join(out, `report${suffix}.md`), [...header, ...groups.map((group) => groupSection({ ...group, smart: run.mode === "smart" }))].join("\n"));

  const partRows: unknown[][] = [[
    "set", "split", "collection", "score", "part", "fingered", "hand_pages", "browser_pages", "hand_staff_mm", "browser_staff_mm", "staff_delta",
    "hand_digit_mm", "browser_digit_mm", "digit_delta", "fingering_scale", "systems",
    ...SIDES.map((side) => `browser_trim_${side}`), ...SIDES.map((side) => `hand_trim_${side}`),
    "browser_collisions", "hand_collisions", "browser_fingering_collisions", "hand_fingering_collisions",
    ...MARKING_CLASSES.flatMap((name) => [`${name}_hand`, `${name}_browser`, `${name}_matched`]), "warnings", "ms",
  ]];
  const markingRows: unknown[][] = [["set", "split", "score", "part", "class", "same_measure", "hand_side", "hand_dy", "hand_dx", "browser_side", "browser_dy", "browser_dx"]];
  for (const result of results) {
    for (const part of result.parts) {
      partRows.push([result.score.set, result.split, result.score.collection, result.score.stem, part.part, part.fingered,
        part.hand.pages, part.rendered.pages, part.hand.staffSpaceMm, part.rendered.staffSpaceMm, part.staffDelta,
        part.hand.digitMm, part.rendered.digitMm, part.digitDelta, part.rendered.fingeringScale, part.rendered.systems,
        ...SIDES.map((side) => part.rendered.trim[side]), ...SIDES.map((side) => part.hand.trim[side]),
        part.rendered.collisions.count, part.hand.collisions.count, part.rendered.collisions.fingering, part.hand.collisions.fingering,
        ...MARKING_CLASSES.flatMap((name) => [part.match[name].hand, part.match[name].rendered, part.match[name].matched]),
        part.rendered.warnings.join(" "), part.rendered.ms]);
      for (const pair of part.placements) {
        markingRows.push([result.score.set, result.split, result.score.stem, part.part, pair.class, pair.sameMeasure,
          pair.hand.side, pair.hand.dy, pair.hand.dx, pair.rendered.side, pair.rendered.dy, pair.rendered.dx]);
      }
    }
  }
  await writeFile(join(out, `parts${suffix}.csv`), csv(partRows));
  await writeFile(join(out, `markings${suffix}.csv`), csv(markingRows));
}

/** The calibrated constants and the evidence behind them, appended to the report. */
export function calibrationSection(calibration: Calibration): string {
  const { corpus, sizing, placement, cost, placeholders, evidence } = calibration;
  const flag = (path: string) => placeholders.includes(path) ? " (placeholder)" : "";
  const lines = [
    "", "## Calibration (primary set, training split)", "",
    `Version ${calibration.version}. ${corpus.trainScores} scores (${corpus.trainParts} parts, ${corpus.fingeredTrainParts} with fingerings) for calibration, ${corpus.testScores} scores (${corpus.testParts} parts) held out.`, "",
    "| Constant | Value |", "|---|---|",
    ...Object.entries(sizing).map(([name, value]) => `| ${name} | ${value}${flag(`sizing.${name}`)} |`),
    ...Object.entries(cost).map(([name, value]) => `| ${name} | ${value}${flag(`cost.${name}`)} |`), "",
    "| Class | Side | Distance (sp) | dx (sp) | IQR (sp) | Side share | Samples |", "|---|---|---|---|---|---|---|",
    ...MARKING_CLASSES.map((name) => {
      const found = placement[name];
      return found ? `| ${name} | ${found.side} | ${found.distance} | ${found.dx} | ${found.spread} | ${percent(found.sideShare, 1)} | ${found.samples} |` : `| ${name} | – | – | – | – | – | too few (placeholder) |`;
    }), "",
    "Evidence (quantiles p05 / p25 / median / p75 / p95):", "",
  ];
  const fit = evidence.collisionFit as { parts: number; scores: number; partsAtTarget: number; collisions: number; fingeringsMoved: number } | undefined;
  if (fit) {
    lines.push(`Collision weights fitted on ${fit.parts} one-page baseline parts needing a move (${fit.scores} training scores): ${fit.partsAtTarget} parts with at most as many collisions as hand, ${fit.collisions} remaining collisions and ${fit.fingeringsMoved} fingering moves.`, "");
  }
  for (const [name, value] of Object.entries(evidence)) {
    if (name === "collisionFit") {continue;}
    if (Array.isArray(value)) {continue;}
    const stats = value as { n?: number; p05?: number; p25?: number; median?: number; p75?: number; p95?: number } | number | null;
    lines.push(typeof stats === "object" && stats !== null
      ? `- ${name}: n ${stats.n ?? 0}, ${[stats.p05, stats.p25, stats.median, stats.p75, stats.p95].map((v) => fixed(v, 3)).join(" / ")}`
      : `- ${name}: ${fixed(stats, 2)}`);
  }
  lines.push("", "The hand-chosen and baseline sizes of every fingered training part are in calibration.json (evidence.fingeredParts).", "");
  return lines.join("\n");
}


/** Paired baseline, smart and hand-formatting metrics for the held-out primary scores. */
export async function writeComparison(out: string, baseline: readonly ScoreResult[], smart: readonly ScoreResult[]): Promise<void> {
  const baselineScores = new Map(baseline.map((result) => [result.score.id, result]));
  const tested = smart.filter((result) => result.score.set === "primary" && result.split === "test");
  const pairs = tested.flatMap((result) => {
    const originals = baselineScores.get(result.score.id)?.parts ?? [];
    const byOrdinal = new Map(originals.map((part) => [part.ordinal, part]));
    return result.parts.flatMap((part) => {
      const original = byOrdinal.get(part.ordinal);
      return original ? [{ score: result.score, baseline: original, smart: part }] : [];
    });
  });
  const compare = (part: "baseline" | "smart") => {
    const parts = pairs.map((pair) => pair[part]);
    const counts = {
      moreThanOnePage: parts.filter((p) => p.rendered.pages > 1).length,
      trimmed: parts.filter((p) => SIDES.some((side) => p.rendered.trim[side] > 0)).length,
      collisions: parts.reduce((sum, p) => sum + p.rendered.collisions.count, 0),
      collisionTarget: parts.filter((p) => p.rendered.collisions.count <= p.hand.collisions.count).length,
      staffDelta: median(parts.flatMap((p) => p.staffDelta === null ? [] : [Math.abs(p.staffDelta)])),
      digitDelta: median(parts.flatMap((p) => p.digitDelta === null ? [] : [Math.abs(p.digitDelta)])),
    };
    return counts;
  };
  const b = compare("baseline"), s = compare("smart");
  const moves = pairs.reduce((totals, { smart: part }) => ({
    all: totals.all + (part.moves?.total ?? 0),
    fingerings: totals.fingerings + (part.moves?.fingerings ?? 0),
    firstPageMismatch: totals.firstPageMismatch + Number(!!part.moves && part.moves.reportedFirstPageCollisions !== part.moves.measuredFirstPageCollisions),
    laterCollisions: totals.laterCollisions + (part.moves ? part.rendered.collisions.count - part.moves.measuredFirstPageCollisions : 0),
  }), { all: 0, fingerings: 0, firstPageMismatch: 0, laterCollisions: 0 });
  const lines = [
    "# Smart formatting on held-out primary scores", "",
    `${tested.length} selected scores, ${tested.filter((result) => result.error).length} smart runs failed. Paired ${pairs.length} of ${tested.reduce((n, result) => n + result.parts.length, 0)} smart-rendered parts with their baseline.`, "",
    "| Measure | Baseline | Smart |", "|---|---:|---:|",
    `| Parts on more than one page | ${b.moreThanOnePage} | ${s.moreThanOnePage} |`,
    `| Parts trimmed on any side | ${b.trimmed} | ${s.trimmed} |`,
    ...SIDES.map((side) => `| Parts trimmed at the ${side} | ${pairs.filter((p) => p.baseline.rendered.trim[side] > 0).length} | ${pairs.filter((p) => p.smart.rendered.trim[side] > 0).length} |`),
    `| Median absolute staff-size difference from hand | ${signedPercent(b.staffDelta)} | ${signedPercent(s.staffDelta)} |`,
    `| Median absolute fingering-size difference from hand | ${signedPercent(b.digitDelta)} | ${signedPercent(s.digitDelta)} |`,
    `| Collisions | ${b.collisions} | ${s.collisions} |`,
    `| Parts with at most as many collisions as hand | ${percent(b.collisionTarget, pairs.length)} | ${percent(s.collisionTarget, pairs.length)} |`,
    `| Applied moves | — | ${moves.all} |`,
    `| Fingering moves | — | ${moves.fingerings} (${percent(moves.fingerings, moves.all)}) |`,
    `| Parts whose reported first-page collisions differ from measured | — | ${moves.firstPageMismatch} |`,
    `| Remaining collisions on later pages (overflow review) | — | ${moves.laterCollisions} |`,
    "",
  ];
  lines.push("## Placement error by marking class", "",
    "Each column uses same-measure matches above or below the staff on the paired parts. Match counts can differ between renders.",
    "Distance is in staff spaces, with the vertical coordinate signed by the side of the staff.", "",
    "| Class | Baseline matches | Baseline median distance | Smart matches | Smart median distance |",
    "|---|---:|---:|---:|---:|");
  for (const name of MARKING_CLASSES) {
    const distances = (mode: "baseline" | "smart") => pairs.flatMap((pair) =>
      pair[mode].placements.filter(({ class: markingClass, sameMeasure, hand, rendered }) =>
        markingClass === name && sameMeasure && hand.side !== "inside" && rendered.side !== "inside")
        .map(({ hand, rendered }) => {
          const dy = hand.side === rendered.side ? hand.dy - rendered.dy : hand.dy + rendered.dy;
          return Math.hypot(hand.dx - rendered.dx, dy);
        }));
    const before = distances("baseline"), after = distances("smart");
    lines.push(`| ${name} | ${before.length} | ${fixed(median(before))} | ${after.length} | ${fixed(median(after))} |`);
  }
  lines.push("");
  const layoutKeys = ["pages", "staffSpaceMm", "digitMm"] as const;
  const headings = [...layoutKeys, ...SIDES.map((side) => `trim_${side}`), "collisions"];
  const layout = (part: PartMetrics["rendered"] | PartMetrics["hand"]) =>
    [...layoutKeys.map((key) => part[key]), ...SIDES.map((side) => part.trim[side]), part.collisions.count];
  await writeFile(join(out, "comparison.md"), lines.join("\n"));
  await writeFile(join(out, "comparison.csv"), csv([
    ["collection", "score", "part", ...["hand", "baseline", "smart"].flatMap((label) => headings.map((key) => `${label}_${key}`)), "smart_moves", "smart_fingering_moves"],
    ...pairs.map(({ score, baseline: base, smart: part }) => [
      score.collection, score.stem, part.part, ...layout(part.hand), ...layout(base.rendered), ...layout(part.rendered), part.moves?.total, part.moves?.fingerings,
    ]),
  ]));
}
