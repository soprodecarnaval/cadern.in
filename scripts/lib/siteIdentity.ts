import type { Auth } from "firebase-admin/auth";
import type { Firestore } from "firebase-admin/firestore";
import * as identityContract from "../../functions/src/siteIdentity";

// tsx loads the deployed Functions package as CommonJS from these ESM scripts.
const contract = identityContract as typeof identityContract & { default?: typeof identityContract };
const { parseCaderninUid, SITE_IDENTITY_PATH } = contract.default ?? contract;
export { SITE_IDENTITY_PATH };

export async function requireCaderninUid(db: Firestore): Promise<string> {
  const doc = await db.doc(SITE_IDENTITY_PATH).get();
  const uid = parseCaderninUid(doc.get("caderninUid"));
  if (!uid) {
    throw new Error(`Missing or invalid ${SITE_IDENTITY_PATH}.caderninUid; configure the site identity first.`);
  }
  return uid;
}

/** Bootstrap, or compare-and-set a deliberate rotation; never edits project roles. */
export async function configureSiteIdentity(
  db: Firestore,
  auth: Auth,
  { uid, replace, execute }: { uid: string; replace?: string; execute: boolean },
) {
  if (!parseCaderninUid(uid) || (replace !== undefined && !parseCaderninUid(replace))) {
    throw new Error("Invalid Firebase UID.");
  }
  const user = await auth.getUser(uid);
  if (user.disabled || !user.emailVerified) {
    throw new Error("The new cadern.in account must be enabled and email-verified.");
  }

  const ref = db.doc(SITE_IDENTITY_PATH);
  return db.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);
    const current = parseCaderninUid(snapshot.get("caderninUid"));
    if (current === uid) { return "unchanged"; }
    if (snapshot.exists && (!current || current !== replace)) {
      throw new Error("Existing site identity does not match --replace. No changes made.");
    }
    if (!snapshot.exists && replace !== undefined) {
      throw new Error("Cannot rotate a missing site identity. Bootstrap without --replace.");
    }
    if (execute) { tx.set(ref, { caderninUid: uid }); }
    return snapshot.exists ? "rotate" : "bootstrap";
  });
}
