// Replaces copied scores with references to their original, from the
// duplicates.json findDuplicateScores.ts writes. Dry run by default; --apply
// writes. Back up first (backupFirestore.ts, backupStorage.ts).
//
// The rules are in lib/scoreDedup.ts: the oldest score is the original, and a
// copy is merged only if its latest revision matches the original's, ignoring
// the identity stamp and the metaTags (the original's metadata wins). Then:
// every live songbook whose current revision uses a copy gets a new revision
// pointing at the original; live forks of a copy point at the original; the
// copies are soft-deleted; and `published` markers are recomputed. Nothing is
// hard-deleted, and each write's previous value goes to a rollback log first.
//
//   npx tsx scripts/maintenance/dedupScores.ts --report=<duplicates.json> --out=<dir>
//     [--exclude=<scoreId,...>] [--apply]
import fs from "node:fs";
import path from "node:path";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { newRevisionId, revisionSlug } from "../../src/lib/revisionId";
import * as publishedScoresModule from "../../functions/src/publishedScores";
import { initAdminApp } from "../lib/firebaseAdmin";
import { requireCaderninUid } from "../lib/siteIdentity";
import {
  decideMerges,
  rewriteSongbook,
  type DedupScore,
  type SongbookContent,
  type SongbookRewrite,
} from "./lib/scoreDedup";

const arg = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const apply = process.argv.includes("--apply");
const reportPath = arg("report");
const outDir = arg("out") ?? ".";
if (!reportPath) {
  throw new Error("--report=<duplicates.json> is required");
}
const excluded = new Set((arg("exclude") ?? "").split(",").filter(Boolean));

const report = JSON.parse(fs.readFileSync(reportPath, "utf8")) as { groups: DedupScore[][] };
const db = getFirestore(initAdminApp());
// New songbook revisions are written as the cadern.in account.
const caderninUid = await requireCaderninUid(db);

// tsx loads the deployed Functions package as CommonJS from these ESM scripts.
const publishedScores = publishedScoresModule as typeof publishedScoresModule & {
  default?: typeof publishedScoresModule;
};
const { recomputePublished } = publishedScores.default ?? publishedScores;

const { merges, skipped } = decideMerges(report.groups, excluded);
const originalOf = new Map(merges.map((m) => [m.copy.id, m.original]));

// ---- Compare with the live database ----
const liveProjects = new Set(
  (await db.collection("projects").get()).docs
    .filter((d) => !d.get("deletedAt"))
    .map((d) => d.id),
);
const scoreSnaps = new Map((await db.collection("scores").get()).docs.map((d) => [d.id, d]));
const problems: string[] = [];
for (const s of merges.flatMap((m) => [m.copy, m.original])) {
  const live = scoreSnaps.get(s.id);
  if (!live || live.get("deletedAt")) {
    problems.push(`${s.id} is missing or deleted`);
  } else if (live.get("latestRevisionId") !== s.latestRevisionId) {
    problems.push(`${s.id} has a new revision since the report; rerun findDuplicateScores`);
  }
}

interface SongbookPlan extends SongbookRewrite {
  songbookId: string;
  title: string;
  currentRevisionId: string;
  revisionNumber: number;
  covers: unknown;
  print: unknown;
}
const songbookPlans: SongbookPlan[] = [];
for (const book of (await db.collection("songbooks").get()).docs) {
  if (book.get("deletedAt") || !liveProjects.has(book.get("projectId") as string)) {
    continue;
  }
  const currentRevisionId = book.get("currentRevisionId") as string;
  const current = await book.ref.collection("songbookRevisions").doc(currentRevisionId).get();
  const rewrite = rewriteSongbook(
    {
      entries: (current.get("entries") ?? []) as SongbookContent["entries"],
      pins: (current.get("pins") ?? {}) as SongbookContent["pins"],
    },
    originalOf,
  );
  if (rewrite) {
    songbookPlans.push({
      ...rewrite,
      songbookId: book.id,
      title: book.get("title") as string,
      currentRevisionId,
      revisionNumber: (current.get("revisionNumber") as number) + 1,
      covers: current.get("covers") ?? {},
      print: current.get("print") ?? null,
    });
  }
}

const forkPlans = [...scoreSnaps.values()].flatMap((s) => {
  const source = originalOf.get(s.get("forkedFrom.scoreId") as string);
  if (s.get("deletedAt") || originalOf.has(s.id) || !source) {
    return [];
  }
  return [
    {
      scoreId: s.id,
      before: s.get("forkedFrom") as unknown,
      after: { scoreId: source.id, revisionId: source.latestRevisionId, projectId: source.projectId },
    },
  ];
});

// Review comments stay with the copies' revisions, out of sight once deleted.
const withComments: string[] = [];
for (const { copy } of merges) {
  let comments = 0;
  for (const r of copy.revisions) {
    const count = await db
      .collection("scores")
      .doc(copy.id)
      .collection("scoreRevisions")
      .doc(r.revisionId)
      .collection("comments")
      .count()
      .get();
    comments += count.data().count;
  }
  if (comments) {
    withComments.push(`${copy.id}: ${comments} review comments`);
  }
}

// ---- Plan ----
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
fs.mkdirSync(outDir, { recursive: true });
const planFile = path.join(outDir, `dedup-plan-${stamp}.json`);
fs.writeFileSync(
  planFile,
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      apply,
      merges: merges.map((m) => ({
        copy: m.copy.id,
        copyProject: m.copy.projectId,
        copyTitle: m.copy.title,
        original: m.original.id,
        originalProject: m.original.projectId,
        originalTitle: m.original.title,
        level: m.level,
      })),
      skipped,
      songbooks: songbookPlans.map(({ songbookId, currentRevisionId, swaps, dropped }) => ({
        songbookId,
        currentRevisionId,
        swaps,
        dropped,
      })),
      forks: forkPlans,
      withComments,
      problems,
    },
    null,
    2,
  ),
);
const swapCount = songbookPlans.reduce((n, p) => n + p.swaps.length, 0);
const dropCount = songbookPlans.reduce((n, p) => n + p.dropped.length, 0);
console.log(
  `${merges.length} copies → ${new Set(merges.map((m) => m.original.id)).size} originals; ` +
    `${skipped.length} skipped; ${songbookPlans.length} songbooks get a new revision ` +
    `(${swapCount} swaps, ${dropCount} entries dropped as already present); ` +
    `${forkPlans.length} forks repointed; ${withComments.length} copies with comments; ` +
    `${problems.length} problems`,
);
console.log(`plan → ${planFile}`);
if (problems.length) {
  console.log(problems.join("\n"));
  process.exit(1);
}
if (!apply) {
  process.exit(0);
}

// ---- Apply ----
const rollbackFile = path.join(outDir, `dedup-rollback-${stamp}.jsonl`);
const log = (entry: object) => fs.appendFileSync(rollbackFile, JSON.stringify(entry) + "\n");

for (const p of songbookPlans) {
  const ref = db.collection("songbooks").doc(p.songbookId);
  const revisionId = newRevisionId(revisionSlug(p.title, new Date()));
  await db.runTransaction(async (tx) => {
    const book = await tx.get(ref);
    if (book.get("currentRevisionId") !== p.currentRevisionId) {
      throw new Error(`${p.songbookId} changed since the plan; rerun the dry run`);
    }
    tx.create(ref.collection("songbookRevisions").doc(revisionId), {
      entries: p.entries,
      pins: p.pins,
      covers: p.covers,
      ...(p.print ? { print: p.print } : {}),
      revisionNumber: p.revisionNumber,
      prevRevisionId: p.currentRevisionId,
      createdBy: caderninUid,
      note: "deduplicação: cópias trocadas pelas partituras originais",
      createdAt: FieldValue.serverTimestamp(),
    });
    tx.update(ref, {
      currentRevisionId: revisionId,
      ...(book.get("isPublished") && !book.get("publication") ? {
        publication: { revisionId: p.currentRevisionId, revisionNumber: p.revisionNumber - 1 },
      } : {}),
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
  log({
    kind: "songbook",
    songbookId: p.songbookId,
    restoreCurrentRevisionId: p.currentRevisionId,
    createdRevisionId: revisionId,
  });
  console.log(`songbook ${p.songbookId}: ${p.swaps.length} swapped, ${p.dropped.length} dropped`);
}

for (const f of forkPlans) {
  log({ kind: "fork", scoreId: f.scoreId, restoreForkedFrom: f.before });
  await db.collection("scores").doc(f.scoreId).update({ forkedFrom: f.after });
}

for (const { copy } of merges) {
  log({ kind: "score", scoreId: copy.id, restoreDeletedAt: null });
  await db.collection("scores").doc(copy.id).update({ deletedAt: FieldValue.serverTimestamp() });
}

const touchedSongbooks = songbookPlans.map((p) => p.songbookId);
const changes = await recomputePublished(
  db,
  merges.flatMap((m) => [m.copy.id, m.original.id]),
  { extra: () => touchedSongbooks },
);
log({ kind: "published", changes });
console.log(`${changes.length} published markers updated; rollback log → ${rollbackFile}`);
