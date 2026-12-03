import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";

// Keep in sync with src/lib/displayName.ts.
const UNNAMED_USER = "Usuário sem nome";

/** The parts of the caller's ID token this handler trusts. */
export interface ClaimCaller {
  uid: string;
  token: { email?: string; email_verified?: boolean };
}

/** Mirrored by `ClaimEmailInvitationsResult` in src/lib/db.ts. */
export interface ClaimEmailInvitationsResult {
  claimed: number;
}

/**
 * Turns invitations sent to the caller's email before they had an account
 * into regular invitations, keyed by their uid. The email must be confirmed,
 * so nobody can take invitations meant for an address they don't own.
 * Running it again does nothing: claimed invitations are closed.
 * @param {ClaimCaller | undefined} caller Verified caller identity.
 * @return {Promise<ClaimEmailInvitationsResult>} How many were added.
 */
export async function claimEmailInvitationsHandler(
  caller: ClaimCaller | undefined,
): Promise<ClaimEmailInvitationsResult> {
  if (!caller) {
    throw new HttpsError("unauthenticated", "Entre na sua conta.");
  }
  const email = caller.token.email?.trim().toLowerCase();
  if (!email || caller.token.email_verified !== true) {
    throw new HttpsError("failed-precondition", "Confirme seu email.");
  }
  const { uid } = caller;

  const db = getFirestore();
  const pending = await db.collectionGroup("emailInvitations")
    .where("email", "==", email)
    .where("deletedAt", "==", null)
    .get();
  if (pending.empty) {
    return { claimed: 0 };
  }

  const user = await getAuth().getUser(uid);
  const toDisplayName = user.displayName?.trim() || UNNAMED_USER;

  let claimed = 0;
  for (const emailInvitation of pending.docs) {
    const project = emailInvitation.ref.parent.parent;
    if (!project) {
      continue;
    }
    const invitation = project.collection("invitations").doc(uid);
    const member = project.collection("members").doc(uid);
    const added = await db.runTransaction(async (tx) => {
      const [current, projectSnap, memberSnap, invitationSnap] =
        await tx.getAll(emailInvitation.ref, project, member, invitation);
      // Cancelled or claimed since the query ran.
      if (!current.exists || current.get("deletedAt") != null) {
        return false;
      }
      const close = (claimedBy: string | null) =>
        tx.update(emailInvitation.ref, {
          claimedBy,
          deletedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      if (!projectSnap.exists || projectSnap.get("deletedAt") != null) {
        close(null);
        return false;
      }
      // Already in, or already invited by account: keep what's there.
      const alreadyInvited = invitationSnap.exists &&
        invitationSnap.get("accepted") === null &&
        invitationSnap.get("deletedAt") === null;
      if (memberSnap.exists || alreadyInvited) {
        close(uid);
        return false;
      }
      tx.set(invitation, {
        fromUserId: current.get("fromUserId"),
        toUserId: uid,
        projectId: project.id,
        role: current.get("role"),
        accepted: null,
        projectTitle: current.get("projectTitle"),
        fromDisplayName: current.get("fromDisplayName"),
        toDisplayName,
        createdAt: current.get("createdAt") ?? FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        deletedAt: null,
      });
      close(uid);
      return true;
    });
    if (added) {
      claimed++;
    }
  }
  return { claimed };
}

export const claimEmailInvitations = onCall((request) =>
  claimEmailInvitationsHandler(request.auth),
);
