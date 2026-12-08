import { createHash } from "node:crypto";
import { getAuth, type UserRecord } from "firebase-admin/auth";
import { FieldValue, getFirestore, type DocumentSnapshot } from
  "firebase-admin/firestore";
import { error } from "firebase-functions/logger";
import { HttpsError } from "firebase-functions/v2/https";
import { invitationMessage, isInvitationRole } from "./invitationEmail";
import { isDocumentId } from "./projectAdministration";
import type { Mailer } from "./transactionalSmtp";

const SIGNUP_INVITATIONS = "signupInvitations";
const SIGNUP_INVITES_PER_DAY = 20;
const normalizeEmail = (email: string) => email.trim().toLowerCase();
const displayName = (user: UserRecord) =>
  user.displayName?.trim() || "Usuário sem nome";

type InviteResult =
  | { status: "invited" | "already-member"; displayName: string }
  | { status: "awaiting-signup"; emailSent: boolean }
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
 * @param {Function} getMailer The environment's SMTP transport.
 * @return {Promise<InviteResult>} Outcome for the settings page.
 */
export async function inviteProjectMemberHandler(
  callerUid: string | undefined,
  data: unknown,
  getMailer: () => Mailer | undefined,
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
  const signupId = createHash("sha256").update(address).digest("hex");
  const signup = project.collection(SIGNUP_INVITATIONS).doc(signupId);
  const budget = db.collection("_signupInvitationLimits").doc(callerUid);
  const day = Math.floor(Date.now() / 86_400_000);
  const fromDisplayName = displayName(sender);
  const result = await db.runTransaction(async (tx): Promise<
    Exclude<InviteResult, { status: "awaiting-signup" }> |
    { status: "send-signup"; projectTitle: string }
  > => {
    const [projectSnap, senderMember, pendingSignup] =
      await tx.getAll(project, inviter, signup);
    const projectTitle = projectSnap.get("title");
    if (typeof projectTitle !== "string" || projectSnap.get("deletedAt") ||
        !mayInvite(senderMember.get("role"), role)) {
      throw denied();
    }
    if (recipient?.disabled) {
      throw new HttpsError("failed-precondition", "Account unavailable.");
    }

    const details = { fromUserId: callerUid, fromDisplayName, role };
    if (recipient?.emailVerified) {
      const invitation = project.collection("invitations").doc(recipient.uid);
      const toDisplayName = displayName(recipient);
      const [member, pending] =
        await tx.getAll(members.doc(recipient.uid), invitation);
      if (member.exists) {
        return { status: "already-member", displayName: toDisplayName };
      }
      if (isPending(pending) || pendingSignup.exists) {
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
    }

    if (pendingSignup.exists) {
      return { status: "already-invited" };
    }
    const limit = await tx.get(budget);
    const used = limit.get("day") === day ? limit.get("used") : 0;
    if (used >= SIGNUP_INVITES_PER_DAY) {
      throw new HttpsError("resource-exhausted", "Signup invitation limit.");
    }
    tx.set(budget, { day, used: used + 1 });
    tx.create(signup, {
      ...details,
      email: address,
      createdAt: FieldValue.serverTimestamp(),
    });
    return { status: "send-signup", projectTitle };
  });
  if (result.status !== "send-signup") {
    return result;
  }

  try {
    const mailer = getMailer();
    if (mailer) {
      await mailer.send(invitationMessage(mailer.site, {
        email: address, fromDisplayName, projectTitle: result.projectTitle,
        role, signup: true,
      }));
      return { status: "awaiting-signup", emailSent: true };
    }
  } catch {
    // Do not retry an ambiguous send or expose addresses or provider details.
    error("Signup invitation email handoff failed", { projectId });
  }
  return { status: "awaiting-signup", emailSent: false };
}

/**
 * Materialize invitations for the caller's verified address, never an
 * address supplied by the client. Accepting still uses the normal inbox.
 * @param {string | undefined} callerUid The authenticated recipient.
 */
export async function claimProjectInvitationsHandler(
  callerUid: string | undefined,
): Promise<void> {
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "Sign in to load invitations.");
  }
  const user = await getAuth().getUser(callerUid);
  if (!user.email || !user.emailVerified || user.disabled) {
    return;
  }
  const address = normalizeEmail(user.email);
  const db = getFirestore();
  const matches = await db.collectionGroup(SIGNUP_INVITATIONS)
    .where("email", "==", address).get();

  for (const { ref } of matches.docs) {
    const project = ref.parent.parent;
    if (!project || project.parent.path !== "projects") {
      continue;
    }
    const invitation = project.collection("invitations").doc(callerUid);
    const member = project.collection("members").doc(callerUid);
    await db.runTransaction(async (tx) => {
      const [signup, projectSnap, existingMember, pending] =
        await tx.getAll(ref, project, member, invitation);
      if (signup.get("email") !== address) {
        return;
      }
      const projectTitle = projectSnap.get("title");
      const role = signup.get("role");
      if (typeof projectTitle === "string" && !projectSnap.get("deletedAt") &&
          !existingMember.exists && !isPending(pending) &&
          isInvitationRole(role)) {
        tx.set(invitation, {
          fromUserId: signup.get("fromUserId"),
          fromDisplayName: signup.get("fromDisplayName"),
          projectId: project.id,
          projectTitle,
          role,
          toUserId: callerUid,
          toDisplayName: displayName(user),
          accepted: null,
          deletedAt: null,
          createdAt: signup.get("createdAt"),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      tx.delete(ref);
    });
  }
}
