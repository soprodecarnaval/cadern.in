import { defineJsonSecret } from "firebase-functions/params";
import { createTransport } from "nodemailer";

type SmtpConfig = {
  host: string;
  port: number;
  username: string;
  password: string;
  from: string;
  site: string;
  authEmails: boolean;
};

export type Mailer = {
  site: string;
  send: (message: { to: string; subject: string; html: string; text: string })
    => Promise<unknown>;
};

export const escapeHtml = (value: string) => value
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/**
 * Mail apps turn anything that looks like an address (an email, or a name
 * such as "cadern.in") into a blue link. An invisible zero-width non-joiner
 * after each @ and before each dot inside a word stops that; the text reads
 * the same. Only for text, never for URLs.
 * @param {string} value Text shown in an email.
 * @return {string} The same text, no longer detected as an address.
 */
export const unlinkText = (value: string) => value
  .replace(/@/g, "@\u200C").replace(/\.(?=[^\s.])/g, "\u200C.");

export const transactionalSmtp = defineJsonSecret<Partial<SmtpConfig>>(
  "TRANSACTIONAL_SMTP",
);

/** @return {object | undefined} Validated transport, or none if disabled. */
export function transactionalMailer(): (Mailer & { authEmails: boolean }) |
  undefined {
  // The Auth/Firestore emulators never send real mail.
  if (process.env.FUNCTIONS_EMULATOR === "true") {
    return undefined;
  }
  const config = transactionalSmtp.value();
  if (!Object.keys(config).length) {
    return undefined;
  }
  const { host, port, username, password, from, site } = config;
  if (!host || (port !== 465 && port !== 587) || !username ||
      !password || !from || !site || new URL(site).origin !== site ||
      !site.startsWith("https://")) {
    throw new Error("Invalid TRANSACTIONAL_SMTP config.");
  }
  const transport = createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: true,
    auth: { user: username, pass: password },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  }, { from: { name: "cadern.in", address: from } });
  return {
    site,
    send: (message) => transport.sendMail(message),
    authEmails: config.authEmails === true,
  };
}
