import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  COLLISION_CONSTANTS,
  markingDefaults,
} from "../../src/lib/smartFormatting/collisionConstants";
import { resolveCollisions } from "../../src/lib/smartFormatting/collisions";
import type { PageGeometry } from "../../src/lib/smartFormatting/geometry";
import type { Calibration } from "./calibration";
import type { RenderedScore } from "./rendered";
import type { ScoreResult } from "./types";

type TrainingPart = { geometry: PageGeometry; handCollisions: number };
type CollisionFit = { cost: Calibration["cost"]; parts: number; scores: number; partsAtTarget: number; collisions: number; fingeringsMoved: number };

export async function fitCollisionCosts(
  results: readonly ScoreResult[], cacheDir: string, placement: Calibration["placement"],
): Promise<CollisionFit | null> {
  const training = results.filter((result) => result.score.set === "primary" && result.split === "train" && !result.error);
  const scored = training.flatMap((result) => result.parts
    .filter((part) => part.hand.pages === 1 && part.rendered.pages === 1
      && (part.rendered.collisions.count > 0 || Object.values(part.rendered.trim).some((value) => value > 0)))
    .map((part) => ({
      id: result.score.id,
      part,
      order: createHash("sha256").update(`collision:${result.score.id}:${part.ordinal}`).digest("hex"),
    })));
  // Cap offline search time on a deterministic sample of parts that need a move.
  const selected = scored.sort((a, b) => a.order.localeCompare(b.order)).slice(0, 200);
  const examples: TrainingPart[] = [];
  const scores = new Set<string>();
  for (const { id, part } of selected) {
    const cached = join(cacheDir, `${id}.json`);
    if (!existsSync(cached)) {continue;}
    const render = JSON.parse(await readFile(cached, "utf8")) as RenderedScore;
    const geometry = render.parts.find((candidate) => candidate.ordinal === part.ordinal)?.pages[0]?.geometry;
    if (geometry) {
      examples.push({ geometry, handCollisions: part.hand.collisions.count });
      scores.add(id);
    }
  }
  if (examples.length < 10) {return null;}
  const defaults = markingDefaults(placement);
  let winner: CollisionFit | null = null;
  // W_DIST is the distance unit. W_PREF remains zero until an optional 046 model exists.
  for (const wOverlap of [20, 10, 40]) {
    for (const wStyle of [2, 1, 0.5, 4]) {
      const constants = { ...COLLISION_CONSTANTS, wOverlap, wStyle, wDist: 1, wPref: 0 };
      let partsAtTarget = 0, collisions = 0, fingeringsMoved = 0;
      for (const { geometry, handCollisions } of examples) {
        const result = resolveCollisions(geometry, { constants, defaults });
        partsAtTarget += Number(result.after <= handCollisions);
        collisions += result.after;
        fingeringsMoved += result.shifts.filter(({ box }) => box.class === "fing").length;
      }
      const better = winner === null || partsAtTarget > winner.partsAtTarget
        || (partsAtTarget === winner.partsAtTarget && (collisions < winner.collisions
          || (collisions === winner.collisions && fingeringsMoved < winner.fingeringsMoved)));
      if (better) {
        winner = { cost: { W_OVERLAP: wOverlap, W_STYLE: wStyle, W_DIST: 1, W_PREF: 0 },
          parts: examples.length, scores: scores.size, partsAtTarget, collisions, fingeringsMoved };
      }
    }
  }
  return winner;
}
