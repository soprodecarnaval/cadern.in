/**
 * Records which pirata (valves, positions or none) each brass part of every saved version uses
 * (`parts[].fingeringNotation`, 029), read from its formatting or from its MuseScore file.
 * Changes nothing else and leaves what it can't tell without the field; can be run again.
 *
 * Not a migration: those run on deploy, and this one is run by hand after its dry run is reviewed.
 *
 *   npm run backfill:notation                 dry run: counts, and every part it can't tell
 *   npm run backfill:notation -- --execute    writes
 */
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { zScoreRevisionData } from "../../types/docs";
import { eachWithLimit } from "../../src/lib/concurrency";
import { FIRESTORE_DATABASE_ID } from "../lib/env";
import { initAdminApp } from "../lib/firebaseAdmin";
import { revisionsByScore } from "../lib/scoreRevisions";
import { revisionNotations } from "./lib/revisionNotations";

const CONCURRENCY = 8;
const execute = process.argv.includes("--execute");

async function main(): Promise<void> {
  initAdminApp();
  const db = getFirestore(FIRESTORE_DATABASE_ID);
  const bucket = getStorage().bucket();
  if (!execute) {console.log("DRY RUN — pass --execute to write\n");}

  const versions = [...await revisionsByScore(db)].flatMap(([scoreId, revisions]) =>
    [...revisions].map(([revisionId, copies]) => ({ id: `${scoreId}/${revisionId}`, copies })));
  const totals = { valves: 0, positions: 0, none: 0 };
  const unknown: string[] = [];
  const failed: string[] = [];
  let written = 0;
  await eachWithLimit(versions, CONCURRENCY, async ({ id, copies }) => {
    try {
      // The same version is kept in both subcollections; each copy gets its own parts back.
      for (const [index, copy] of copies.entries()) {
        const revision = zScoreRevisionData.pick({ parts: true, metajson: true, musicxml: true, mscz: true }).parse(copy.data());
        const result = await revisionNotations(revision, async ({ path }) => (await bucket.file(path).download())[0]);
        if (index === 0) {
          for (const { notation } of result.found) {totals[notation]++;}
          unknown.push(...result.unknown.map((name) => `${id}: ${name}`));
        }
        if (!result.parts) {continue;}
        if (execute) {
          // Onto the stored parts, not the parsed ones, which lack any field the schema doesn't know.
          const parts = (copy.get("parts") as object[]).map((part, at) => {
            const fingeringNotation = result.parts?.[at].fingeringNotation;
            return fingeringNotation ? { ...part, fingeringNotation } : part;
          });
          await copy.ref.update({ parts }, { lastUpdateTime: copy.updateTime });
        }
        written++;
      }
    } catch (error) {
      failed.push(`${id}: ${String(error)}`);
    }
  });

  console.log(`${versions.length} versions; ${written} documents ${execute ? "written" : "to write"}`);
  console.log(`parts: ${totals.valves} valves, ${totals.positions} positions, ${totals.none} without pirata, ${unknown.length} unknown`);
  for (const line of unknown.sort()) {console.log(`  ? ${line}`);}
  for (const line of failed.sort()) {console.error(`  ! ${line}`);}
  if (failed.length) {throw new Error(`${failed.length} versions failed; safe to run again.`);}
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
