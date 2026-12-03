// Read-only: hashes every revision's .mscz (lib/scoreDedup.ts) and writes
// duplicates.json, the groups of live scores sharing music, with each score's
// revisions, fingerprints and the live songbooks that use it. dedupScores.ts
// applies it.
//
//   npx tsx scripts/maintenance/findDuplicateScores.ts --out=<dir> [--cache=<dir>]
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { getFirestore, type Timestamp } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { initAdminApp } from "../lib/firebaseAdmin";
import {
  scoreFingerprints,
  type DedupScore,
  type ScoreFingerprints,
  type SongbookEntry,
} from "./lib/scoreDedup";

const arg = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const outDir = arg("out") ?? ".";
const cacheDir = arg("cache") ?? path.join(outDir, "mscz-cache");
fs.mkdirSync(cacheDir, { recursive: true });

const app = initAdminApp();
const db = getFirestore(app);
const bucket = getStorage(app).bucket();

interface ScoreFields {
  projectId: string;
  title: string;
  cachedMetadata?: { title: string };
  metadataOverride?: { title?: string };
  createdAt?: Timestamp;
  latestRevisionId: string;
  deletedAt?: Timestamp | null;
}
interface Revision {
  scoreId: string;
  revisionId: string;
  revisionNumber: number;
  isLatest: boolean;
  msczPath: string;
  fp?: ScoreFingerprints;
  error?: string;
}
interface Usage {
  songbookId: string;
  isPublished: boolean;
  pinnedRevisionId: string | null;
}

const groupBy = <T, K>(items: T[], key: (item: T) => K): Map<K, T[]> => {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  }
  return groups;
};

const download = async (storagePath: string) => {
  const name = createHash("sha256").update(storagePath).digest("hex").slice(0, 16);
  const local = path.join(cacheDir, `${name}.mscz`);
  if (!fs.existsSync(local)) {
    const [bytes] = await bucket.file(storagePath).download();
    fs.writeFileSync(local, bytes);
  }
  return new Uint8Array(fs.readFileSync(local));
};

const liveProjects = new Set(
  (await db.collection("projects").get()).docs
    .filter((d) => !d.get("deletedAt"))
    .map((d) => d.id),
);
const scoreDocs = (await db.collection("scores").get()).docs.filter((d) => {
  const s = d.data() as ScoreFields;
  return !s.deletedAt && liveProjects.has(s.projectId);
});
console.log(`${scoreDocs.length} live scores`);

const revisions: Revision[] = [];
for (const d of scoreDocs) {
  const latest = (d.data() as ScoreFields).latestRevisionId;
  for (const r of (await d.ref.collection("scoreRevisions").get()).docs) {
    revisions.push({
      scoreId: d.id,
      revisionId: r.id,
      revisionNumber: r.get("revisionNumber") as number,
      isLatest: r.id === latest,
      msczPath: r.get("mscz.path") as string,
    });
  }
}
console.log(`${revisions.length} revisions; hashing`);

let done = 0;
const queue = [...revisions];
await Promise.all(
  Array.from({ length: 12 }, async () => {
    for (let r = queue.shift(); r; r = queue.shift()) {
      try {
        r.fp = scoreFingerprints(await download(r.msczPath));
      } catch (error) {
        r.error = String(error);
      }
      if (++done % 100 === 0) {
        console.log(`  ${done}/${revisions.length}`);
      }
    }
  }),
);

const usage = new Map<string, Usage[]>();
for (const b of (await db.collection("songbooks").get()).docs) {
  if (b.get("deletedAt") || !liveProjects.has(b.get("projectId") as string)) {
    continue;
  }
  const current = await b.ref
    .collection("songbookRevisions")
    .doc(b.get("currentRevisionId") as string)
    .get();
  const pins = (current.get("pins") ?? {}) as Record<string, string>;
  for (const e of (current.get("entries") ?? []) as SongbookEntry[]) {
    if (e.type === "score") {
      usage.set(e.scoreId, [
        ...(usage.get(e.scoreId) ?? []),
        {
          songbookId: b.id,
          isPublished: b.get("isPublished") === true,
          pinnedRevisionId: pins[e.scoreId] ?? null,
        },
      ]);
    }
  }
}

const revisionsOf = groupBy(revisions, (r) => r.scoreId);
const scores = new Map(
  scoreDocs.map((d): [string, DedupScore & { forkedFrom: unknown; usedBy: Usage[] }] => {
    const s = d.data() as ScoreFields;
    return [
      d.id,
      {
        id: d.id,
        projectId: s.projectId,
        title: s.metadataOverride?.title ?? s.cachedMetadata?.title ?? s.title,
        createdAt: s.createdAt?.toDate().toISOString() ?? "",
        latestRevisionId: s.latestRevisionId,
        forkedFrom: d.get("forkedFrom") ?? null,
        revisions: revisionsOf.get(d.id) ?? [],
        usedBy: usage.get(d.id) ?? [],
      },
    ];
  }),
);

// Scores sharing the music of any revision belong to one group.
const parent = new Map<string, string>();
const find = (id: string): string => {
  const p = parent.get(id) ?? id;
  if (p === id) {
    return id;
  }
  const root = find(p);
  parent.set(id, root);
  return root;
};
for (const same of groupBy(
  revisions.filter((r) => r.fp),
  (r) => r.fp?.music,
).values()) {
  for (const r of same.slice(1)) {
    parent.set(find(r.scoreId), find(same[0].scoreId));
  }
}
const groups = [...groupBy([...scores.keys()], find).values()]
  .filter((ids) => ids.length > 1)
  .map((ids) =>
    ids
      .flatMap((id) => scores.get(id) ?? [])
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
  )
  .sort((a, b) => a[0].title.localeCompare(b[0].title, "pt-BR"));

fs.writeFileSync(
  path.join(outDir, "duplicates.json"),
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      liveScores: scores.size,
      revisions: revisions.length,
      errors: revisions.filter((r) => r.error),
      groups,
    },
    null,
    2,
  ),
);
console.log(
  `${groups.length} groups of duplicates, ${groups.reduce((n, g) => n + g.length - 1, 0)} newer copies`,
);
