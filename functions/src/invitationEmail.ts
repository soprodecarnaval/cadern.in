import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getAuth } from "firebase-admin/auth";
import type { DocumentSnapshot } from "firebase-admin/firestore";
import { escapeHtml, unlinkText, type Mailer } from "./transactionalSmtp";

const template = readFileSync(
  join(__dirname, "../templates/convite-projeto.html"), "utf8",
);

const roles = {
  reviewer: {
    label: "Revisor",
    description:
      "Pode ver o que o projeto ainda não publicou e comentar nas partituras.",
  },
  editor: {
    label: "Editor",
    description: "Pode enviar partituras e atualizar os cadernos do projeto" +
      " para as versões novas.",
  },
  admin: {
    label: "Admin",
    description: "Pode administrar o projeto e convidar editores e revisores.",
  },
};

export const isInvitationRole = (role: unknown): role is keyof typeof roles =>
  role === "reviewer" || role === "editor" || role === "admin";

/**
 * @param {string} site Public origin of this environment.
 * @param {object} details Invitation and recipient details.
 * @return {object} Branded email for SMTP.
 */
export function invitationMessage(site: string, details: {
  email: string;
  fromDisplayName: string;
  projectTitle: string;
  role: keyof typeof roles;
  recipientName?: string;
  signup?: boolean;
}): Parameters<Mailer["send"]>[0] {
  const { email, fromDisplayName, projectTitle, role, recipientName, signup } =
    details;
  // Text the reader sees goes through unlinkText; the URLs don't.
  const values: Record<string, string> = {
    fromDisplayName: unlinkText(fromDisplayName),
    greeting: unlinkText(recipientName ? `Olá, ${recipientName}!` : "Olá!"),
    projectTitle: unlinkText(projectTitle),
    toEmail: unlinkText(email),
    roleLabel: roles[role].label,
    roleDescription: roles[role].description,
    accountAction: signup ? "crie e confirme uma conta com" : "entre com",
    buttonLabel: signup ? "Criar conta" : "Ver convite",
    inviteUrl: new URL("/", site).href,
    logoUrl: new URL("/email/logo.png", site).href,
  };
  const subject =
    `${fromDisplayName} convidou você para o projeto ${projectTitle}`
      .replace(/[\r\n]+/g, " ");
  return {
    to: email,
    subject,
    html: template.replace(/\{\{(\w+)\}\}/g, (_match, name) =>
      escapeHtml(values[name])),
    text: [
      subject,
      `${values.roleLabel}: ${values.roleDescription}`,
      `Para aceitar ou recusar, ${values.accountAction} ${email} ` +
        "no cadern.in e abra Caixa de entrada no menu da conta:",
      values.inviteUrl,
    ].join("\n\n"),
  };
}

const isPending = (snapshot: DocumentSnapshot | undefined) =>
  snapshot?.get("accepted") === null && snapshot.get("deletedAt") === null;

/**
 * Notifies an existing account when an invitation first becomes pending.
 * @param {DocumentSnapshot | undefined} before Previous invitation.
 * @param {DocumentSnapshot | undefined} after New invitation.
 * @param {string} site Public origin of this environment.
 * @param {Function} send Mail transport.
 */
export async function deliverInvitationEmail(
  before: DocumentSnapshot | undefined,
  after: DocumentSnapshot | undefined,
  site: string,
  send: Mailer["send"],
): Promise<void> {
  if (!after?.updateTime || isPending(before) || !isPending(after)) {
    return;
  }
  const { ref, id: toUid, updateTime } = after;
  const project = ref.parent.parent;
  const fromUid = after.get("fromUserId");
  const role: unknown = after.get("role");
  if (!project || after.get("projectId") !== project.id ||
      after.get("toUserId") !== toUid ||
      typeof fromUid !== "string" || !fromUid || fromUid.includes("/") ||
      fromUid === toUid || !isInvitationRole(role)) {
    return;
  }

  const { users } = await getAuth().getUsers([
    { uid: fromUid }, { uid: toUid },
  ]);
  const sender = users.find((user) => user.uid === fromUid);
  const recipient = users.find((user) => user.uid === toUid);
  if (!sender || sender.disabled || !recipient?.email || recipient.disabled) {
    return;
  }

  const db = ref.firestore;
  // One private attempt marker per invitation. It contains no email address.
  const marker = project.collection("invitationMailAttempts").doc(toUid);
  const projectTitle = await db.runTransaction(async (transaction) => {
    const [invitation, projectSnap, senderMember, recipientMember, attempt] =
      await transaction.getAll(ref, project,
        project.collection("members").doc(fromUid),
        project.collection("members").doc(toUid), marker);
    const senderRole = senderMember.get("role");
    const title = projectSnap.get("title");
    const attemptedVersion = attempt.get("invitationVersion");
    if (!invitation.updateTime?.isEqual(updateTime) ||
        !projectSnap.exists || projectSnap.get("deletedAt") ||
        (senderRole !== "owner" && senderRole !== "admin") ||
        recipientMember.exists || typeof title !== "string" ||
        (attemptedVersion && updateTime.isEqual(attemptedVersion))) {
      return null;
    }
    transaction.set(marker, { invitationVersion: updateTime });
    return title;
  });
  if (projectTitle === null) {
    return;
  }

  await send(invitationMessage(site, {
    email: recipient.email,
    fromDisplayName: sender.displayName?.trim() || "Uma pessoa do cadern.in",
    projectTitle,
    recipientName: recipient.displayName?.trim(),
    role,
  }));
}
