import { parseArgs } from "node:util";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { FIRESTORE_DATABASE_ID } from "../lib/env";
import { initAdminApp } from "../lib/firebaseAdmin";
import { configureSiteIdentity } from "../lib/siteIdentity";

async function main() {
  const { values } = parseArgs({ options: {
    uid: { type: "string" },
    replace: { type: "string" },
    execute: { type: "boolean", default: false },
  } });
  if (!values.uid) {
    throw new Error("Usage: configureSiteIdentity.ts --uid=<uid> [--replace=<old-uid>] [--execute]");
  }
  const app = initAdminApp();
  const result = await configureSiteIdentity(getFirestore(app, FIRESTORE_DATABASE_ID), getAuth(app), {
    uid: values.uid, replace: values.replace, execute: values.execute === true,
  });
  console.log(`${values.execute ? "EXECUTE" : "DRY RUN"} (${FIRESTORE_DATABASE_ID}): ${result}`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
