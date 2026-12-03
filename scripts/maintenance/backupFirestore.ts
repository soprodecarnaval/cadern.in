// Local backup of the whole Firestore database before a data fix: every
// document, recursively, one JSON line each, with Firestore types tagged
// (lib/firestoreJson.ts) so any document can be restored exactly.
//
//   npx tsx scripts/maintenance/backupFirestore.ts --out=<dir>
import fs from "node:fs";
import path from "node:path";
import { getFirestore, type CollectionReference } from "firebase-admin/firestore";
import { FIREBASE_PROJECT_ID } from "../lib/env";
import { initAdminApp } from "../lib/firebaseAdmin";
import { encodeFirestoreValue } from "./lib/firestoreJson";

const arg = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const outDir = path.join(arg("out") ?? "backups", `firestore-${FIREBASE_PROJECT_ID}-${stamp}`);

const db = getFirestore(initAdminApp());

/** Runs `fn` over `items`, `limit` at a time. */
const pool = async <T>(items: T[], limit: number, fn: (item: T) => Promise<void>) => {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: limit }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
        await fn(item);
      }
    }),
  );
};

fs.mkdirSync(outDir, { recursive: true });
const file = path.join(outDir, "documents.jsonl");
const out = fs.createWriteStream(file);
const counts: Record<string, number> = {};
let total = 0;

const dumpCollection = async (collection: CollectionReference): Promise<void> => {
  const [snap, refs] = await Promise.all([collection.get(), collection.listDocuments()]);
  const key = collection.path.replace(/\/[^/]+\//g, "/*/");
  for (const doc of snap.docs) {
    out.write(JSON.stringify({ path: doc.ref.path, data: encodeFirestoreValue(doc.data()) }) + "\n");
    counts[key] = (counts[key] ?? 0) + 1;
    if (++total % 1000 === 0) {
      console.log(`  ${total} documents`);
    }
  }
  // listDocuments also returns ids that only have subcollections.
  await pool(refs, 16, async (ref) => {
    for (const sub of await ref.listCollections()) {
      await dumpCollection(sub);
    }
  });
};

for (const collection of await db.listCollections()) {
  console.log(`dumping ${collection.id}`);
  await dumpCollection(collection);
}
await new Promise((resolve) => out.end(resolve));
fs.writeFileSync(
  path.join(outDir, "counts.json"),
  JSON.stringify({ project: FIREBASE_PROJECT_ID, takenAt: stamp, total, counts }, null, 2),
);
console.log(`${total} documents → ${file}`);
console.log(counts);
