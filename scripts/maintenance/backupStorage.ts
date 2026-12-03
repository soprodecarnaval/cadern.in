// Local backup of the whole Storage bucket (.mscz, SVG, MIDI, ...), keeping
// object paths, plus a manifest with each object's size, md5 and metadata.
// Rerunning into the same --dir skips files already downloaded intact.
// About 1.7 GB for staging (December 2026); check the size before running.
//
//   npx tsx scripts/maintenance/backupStorage.ts --out=<dir> [--dir=<existing backup>]
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { getStorage } from "firebase-admin/storage";
import { FIREBASE_PROJECT_ID } from "../lib/env";
import { initAdminApp } from "../lib/firebaseAdmin";

const arg = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const outDir =
  arg("dir") ?? path.join(arg("out") ?? "backups", `storage-${FIREBASE_PROJECT_ID}-${stamp}`);
const filesDir = path.join(outDir, "files");

const bucket = getStorage(initAdminApp()).bucket();
const [files] = await bucket.getFiles();
console.log(`${files.length} objects in ${bucket.name} → ${outDir}`);

const md5 = (file: string) => createHash("md5").update(fs.readFileSync(file)).digest("base64");

let done = 0;
const failed: string[] = [];
const queue = files.filter((f) => !f.name.endsWith("/"));
await Promise.all(
  Array.from({ length: 16 }, async () => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      const local = path.join(filesDir, file.name);
      try {
        if (!(fs.existsSync(local) && md5(local) === file.metadata.md5Hash)) {
          fs.mkdirSync(path.dirname(local), { recursive: true });
          await file.download({ destination: local, validation: "md5" });
        }
      } catch (error) {
        failed.push(`${file.name}: ${String(error)}`);
      }
      if (++done % 1000 === 0) {
        console.log(`  ${done}/${files.length}`);
      }
    }
  }),
);

fs.writeFileSync(
  path.join(outDir, "manifest.json"),
  JSON.stringify(
    {
      bucket: bucket.name,
      takenAt: stamp,
      objects: files.map((f) => ({
        name: f.name,
        size: Number(f.metadata.size),
        md5Hash: f.metadata.md5Hash,
        contentType: f.metadata.contentType,
        metadata: f.metadata.metadata ?? {},
      })),
      failed,
    },
    null,
    2,
  ),
);
console.log(`${files.length - failed.length} downloaded, ${failed.length} failed`);
if (failed.length) {
  console.log(failed.slice(0, 20).join("\n"));
  process.exitCode = 1;
}
