import { getFirestore } from "firebase-admin/firestore";
import { FIRESTORE_DATABASE_ID } from "../lib/env";
import { initAdminApp } from "../lib/firebaseAdmin";
import { requireCaderninUid } from "../lib/siteIdentity";
import { assertCatalog, loadCollabCatalog, reportAssignments } from "./lib/collabCatalog";
import { planProjectMembers } from "./lib/collabProjects";
import { planSongbooks, reportSongbooks } from "./lib/collabSongbooks";
import { planReviewedScores, reportReviewedScores } from "./lib/collabReview";

async function main() {
  if (process.argv.length > 2) throw new Error("Usage: tsx --env-file=<env file> scripts/collab/planCollabMigration.ts (read-only)");
  initAdminApp();
  const db = getFirestore(FIRESTORE_DATABASE_ID);
  const [catalog, caderninUid] = await Promise.all([loadCollabCatalog(db), requireCaderninUid(db)]);
  reportAssignments(catalog.assignments);
  reportReviewedScores(planReviewedScores(catalog));
  const books = planSongbooks(catalog);
  reportSongbooks(books);
  assertCatalog([...new Set([...planProjectMembers(catalog, caderninUid).errors, ...books.errors])]);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
