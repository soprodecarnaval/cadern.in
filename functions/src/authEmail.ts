import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { error } from "firebase-functions/logger";
import { HttpsError } from "firebase-functions/v2/https";
import { escapeHtml, unlinkText, type Mailer } from "./transactionalSmtp";

const actions = {
  reset: {
    mode: "resetPassword",
    subject: "Crie uma nova senha no cadern.in",
    template: readTemplate("redefinir-senha.html"),
  },
  verify: {
    mode: "verifyEmail",
    subject: "Confirme seu email no cadern.in",
    template: readTemplate("confirmar-email.html"),
  },
};
type Action = keyof typeof actions;
const RESEND_WAIT_MS = 90_000;
const PER_ACCOUNT_PER_DAY = 5;
const PER_ACTION_PER_DAY = 75;

/**
 * @param {string} file Template filename.
 * @return {string} HTML packaged with the Functions deployment.
 */
function readTemplate(file: string): string {
  return readFileSync(join(__dirname, "../templates", file), "utf8");
}

/**
 * Reserves delivery before generating a link, including on concurrent calls.
 * Separate budgets prevent reset requests from using up verification capacity.
 * @param {Action} kind Email action.
 * @param {string} uid Firebase account.
 * @return {Promise<boolean>} Whether to attempt delivery.
 */
async function reserveEmail(kind: Action, uid: string): Promise<boolean> {
  const db = getFirestore();
  const refs = db.collection("_authEmailLimits");
  const total = refs.doc(kind);
  const account = refs.doc(kind).collection("accounts").doc(uid);
  const now = Date.now();
  const day = Math.floor(now / 86_400_000);
  return db.runTransaction(async (tx) => {
    const [budget, recent] = await tx.getAll(total, account);
    const used = budget.get("day") === day ? budget.get("used") : 0;
    const accountUsed = recent.get("day") === day ? recent.get("used") : 0;
    if (used >= PER_ACTION_PER_DAY || accountUsed >= PER_ACCOUNT_PER_DAY ||
        now - (recent.get("last") ?? 0) < RESEND_WAIT_MS) {
      return false;
    }
    tx.set(total, { day, used: used + 1 });
    tx.set(account, { day, used: accountUsed + 1, last: now });
    return true;
  });
}

/**
 * Sends our template with the code issued and validated by Firebase Auth.
 * Public reset requests never disclose the account or its delivery status.
 * @param {string | undefined} callerUid The authenticated user, if any.
 * @param {unknown} data Action and (only for password recovery) address.
 * @param {Mailer} mailer Environment-specific SMTP transport.
 */
export async function sendAuthActionEmail(
  callerUid: string | undefined,
  data: unknown,
  mailer: Mailer,
): Promise<void> {
  const { kind, email } = (data ?? {}) as { kind?: unknown; email?: unknown };
  if (kind !== "verify" && kind !== "reset") {
    throw new HttpsError("invalid-argument", "Invalid email action.");
  }
  if (kind === "verify" && !callerUid) {
    throw new HttpsError("unauthenticated", "Sign in to verify your email.");
  }
  const address = typeof email === "string" ? email.trim() : "";
  if (kind === "reset" && (address.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address))) {
    throw new HttpsError("invalid-argument", "Invalid email address.");
  }

  try {
    const auth = getAuth();
    const user = kind === "reset" ? await auth.getUserByEmail(address) :
      callerUid ? await auth.getUser(callerUid) : null;
    if (!user?.email || user.disabled ||
        (kind === "verify" && user.emailVerified)) {
      return;
    }
    if (!await reserveEmail(kind, user.uid)) {
      if (kind === "verify") {
        throw new HttpsError("resource-exhausted", "Try again later.");
      }
      return;
    }

    const spec = actions[kind];
    const generated = kind === "verify" ?
      await auth.generateEmailVerificationLink(user.email) :
      await auth.generatePasswordResetLink(user.email);
    const code = new URL(generated).searchParams.get("oobCode");
    if (!code) {
      throw new Error("Missing Firebase email action code.");
    }
    // Use only the code from Firebase. The destination is always our own
    // handler in the same environment, never a client-supplied URL.
    const link = new URL("/nova-senha", mailer.site);
    // Keep the one-time code out of the HTTP request and referrer.
    link.hash = new URLSearchParams({ mode: spec.mode, oobCode: code })
      .toString();
    const displayName = user.displayName?.trim();
    const values: Record<string, string> = {
      "%LINK%": link.href,
      "%EMAIL%": unlinkText(user.email),
      "%GREETING%": unlinkText(displayName ? `Olá, ${displayName}!` : "Olá!"),
      "%LOGO_URL%": new URL("/email/logo.png", mailer.site).href,
    };
    await mailer.send({
      to: user.email,
      subject: spec.subject,
      html: spec.template.replace(/%LINK%|%EMAIL%|%GREETING%|%LOGO_URL%/g,
        (key) => escapeHtml(values[key])),
      text: `${spec.subject}\n\n${link.href}`,
    });
  } catch (err) {
    if (typeof err === "object" && err !== null &&
        "code" in err && err.code === "auth/user-not-found") {
      return;
    }
    if (err instanceof HttpsError && err.code === "resource-exhausted") {
      throw err;
    }
    // Do not leak an address, link, or SMTP response to logs or to a caller.
    error("Auth email handoff failed", { kind });
    if (kind === "verify") {
      throw new HttpsError("unavailable", "Could not send verification.");
    }
  }
}
