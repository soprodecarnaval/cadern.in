/**
 * Rebuilds the published catalog file from scratch (task 037), rereading
 * every published revision. Deploy workflows run it last; run it by hand
 * after changing revisions in place or purging data.
 *
 * Usage (from the repo root):
 *   npm --prefix functions run rebuild:catalog            # dry run
 *   npm --prefix functions run rebuild:catalog -- --execute
 *   ENV_FILE=.env.prod-scripts.local npm --prefix functions run ...
 *
 * Reads SCRIPTS_FIREBASE_PROJECT_ID, SCRIPTS_FIREBASE_STORAGE_BUCKET and
 * GOOGLE_APPLICATION_CREDENTIALS.
 */

import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { CATALOG_PATH } from "../src/catalogFormat";
import { rebuildCatalog } from "../src/catalogStorage";
import { initAdminApp } from "./adminApp";

/** Runs the rebuild. */
async function main(): Promise<void> {
  const execute = process.argv.includes("--execute");
  const bucket = process.env.SCRIPTS_FIREBASE_STORAGE_BUCKET;
  if (!bucket) {
    throw new Error("SCRIPTS_FIREBASE_STORAGE_BUCKET is not set.");
  }
  console.log(`Firebase project: ${initAdminApp()}, bucket: ${bucket}`);
  const { catalog, bytes, reads } = await rebuildCatalog(
    getFirestore(), getStorage().bucket(bucket),
    { full: true, dryRun: !execute });
  console.log(`${catalog.scores.length} scores, ` +
    `${catalog.projects.length} projects, ${Math.ceil(bytes / 1024)} KB`);
  console.log("Firestore documents requested:", reads);
  console.log(execute ? `Written to ${CATALOG_PATH}` :
    "DRY RUN — pass --execute to write it");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
