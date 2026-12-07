import { getAuth, type UserRecord } from "firebase-admin/auth";
import { FieldValue, getFirestore, type DocumentSnapshot } from
  "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import { isInvitationRole } from "./invitationEmail";
import { isDocumentId } from "./projectAdministration";

const normalizeEmail = (email: string) => email.trim().toLowerCase();
const displayName = (user: UserRecord) =>
  user.displayName?.trim() || "Usuário sem nome";

type InviteResult =
  | { status: "invited" | "already-member"; displayName: string }
  | { status: "not-found" }
  | { status: "already-invited" };

const mayInvite = (actor: unknown, role: string) =>
  actor === "owner" || (actor === "admin" && role !== "admin");

const isPending = (snap: DocumentSnapshot) =>
  snap.get("accepted") === null && snap.get("deletedAt") === null;

/**
 * @param {string} email The normalized destination address.
 * @return {Promise<UserRecord | undefined>} The Auth account, if any.
 */
async function findRecipient(email: string): Promise<UserRecord | undefined> {
  try {
    return await getAuth().getUserByEmail(email);
  } catch (err) {
    if ((err as { code?: string }).code !== "auth/user-not-found") {
      throw err;
    }
    return undefined;
  }
}

/**
 * @param {string | undefined} callerUid The authenticated inviter.
 * @param {unknown} data Project, destination email and role.
 * @return {Promise<InviteResult>} Outcome for the settings page.
 */
export async function inviteProjectMemberHandler(
  callerUid: string | undefined,
  data: unknown,
): Promise<InviteResult> {
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Sign in to invite members.");
  }
  const { projectId, email, role } = (data ?? {}) as {
    projectId?: unknown; email?: unknown; role?: unknown;
  };
  const address = typeof email === "string" ? normalizeEmail(email) : "";
  // Accept one address, not mail headers or a recipient list.
  const localPart = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
  const domain = /^([a-z0-9-]+\.)+[a-z0-9-]+$/;
  const [local = "", host = "", ...extra] = address.split("@");
  if (!isDocumentId(projectId) || !isInvitationRole(role) ||
      address.length > 254 || extra.length ||
      !localPart.test(local) || !domain.test(host)) {
    throw new HttpsError("invalid-argument", "Invalid project, email or role.");
  }

  const db = getFirestore();
  const project = db.collection("projects").doc(projectId);
  const members = project.collection("members");
  const inviter = members.doc(callerUid);
  const denied = () =>
    new HttpsError("permission-denied", "Cannot invite at this role.");
  if (!mayInvite((await inviter.get()).get("role"), role)) {
    throw denied();
  }
  const sender = await getAuth().getUser(callerUid);
  if (sender.disabled || !sender.emailVerified) {
    throw denied();
  }

  const recipient = await findRecipient(address);
  const fromDisplayName = displayName(sender);
  return db.runTransaction(async (tx): Promise<InviteResult> => {
    const [projectSnap, senderMember] = await tx.getAll(project, inviter);
    const projectTitle = projectSnap.get("title");
    if (typeof projectTitle !== "string" || projectSnap.get("deletedAt") ||
        !mayInvite(senderMember.get("role"), role)) {
      throw denied();
    }
    if (recipient?.disabled) {
      throw new HttpsError("failed-precondition", "Account unavailable.");
    }

    if (!recipient?.emailVerified) {
      return { status: "not-found" };
    }
    const details = { fromUserId: callerUid, fromDisplayName, role };
    const invitation = project.collection("invitations").doc(recipient.uid);
    const toDisplayName = displayName(recipient);
    const [member, pending] =
      await tx.getAll(members.doc(recipient.uid), invitation);
    if (member.exists) {
      return { status: "already-member", displayName: toDisplayName };
    }
    if (isPending(pending)) {
      return { status: "already-invited" };
    }
    tx.set(invitation, {
      ...details,
      projectId,
      projectTitle,
      toUserId: recipient.uid,
      toDisplayName,
      accepted: null,
      deletedAt: null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { status: "invited", displayName: toDisplayName };
  });
}
