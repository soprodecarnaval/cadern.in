import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { beforeEach, expect, it, vi } from "vitest";
import { sendAuthActionEmail } from "../src/authEmail";
import type { Mailer } from "../src/transactionalSmtp";
import { resetAuth, resetFirestore, useEmulators } from "./emulator";

const site = "https://staging.example.com";
const email = "ana@example.com";
const uid = "ana";

useEmulators();

beforeEach(async () => {
  await resetAuth();
  await resetFirestore();
  await getAuth().createUser({
    uid, email, password: "old-password", displayName: "Ana <3",
  });
});

const fakeMailer = () => ({
  site,
  send: vi.fn<Mailer["send"]>().mockResolvedValue(undefined),
});

const authAction = async (action: string, body: object) => {
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const response = await fetch(
    `http://${host}/identitytoolkit.googleapis.com/v1/accounts:${action}?key=demo`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  expect(response.ok, JSON.stringify(await response.json())).toBe(true);
};

const emailedCode = (html: string, mode: string) => {
  const link = html.match(/href="([^"]+\/nova-senha#[^"]+)"/)?.[1];
  if (!link) {
    throw new Error("Email is missing the action link.");
  }
  const action = new URL(link.replace(/&amp;/g, "&"));
  expect(action.origin).toBe(site);
  expect(action.search).toBe("");
  const params = new URLSearchParams(action.hash.slice(1));
  expect(params.get("mode")).toBe(mode);
  const code = params.get("oobCode");
  expect(code).toBeTruthy();
  return code;
};

it("emails a usable Firebase reset code", async () => {
  const mailer = fakeMailer();
  await sendAuthActionEmail(undefined, { kind: "reset", email }, mailer);
  expect(mailer.send).toHaveBeenCalledTimes(1);
  const message = mailer.send.mock.calls[0][0];
  expect(message.to).toBe(email);
  expect(message.html).toContain(`${site}/email/logo.png`);
  const oobCode = emailedCode(message.html, "resetPassword");
  await authAction("resetPassword", { oobCode, newPassword: "new-password" });
  await authAction("signInWithPassword", { email, password: "new-password" });
});

it("verifies the signed-in account with the emailed code", async () => {
  const mailer = fakeMailer();
  await expect(sendAuthActionEmail(undefined, { kind: "verify" }, mailer))
    .rejects.toMatchObject({ code: "unauthenticated" });
  await sendAuthActionEmail(uid, {
    kind: "verify", email: "another@example.com",
  }, mailer);
  const message = mailer.send.mock.calls[0][0];
  expect(message.to).toBe(email);
  expect(message.html).toContain("Ana &lt;3");
  expect(message.html).not.toMatch(/%LINK%|%GREETING%|%EMAIL%|%LOGO_URL%/);
  // Mail apps don't turn the address or the site's name into blue links.
  expect(message.html).toContain("ana@\u200Cexample\u200C.com");
  expect(message.html)
    .not.toMatch(/<body[\s\S]*>[^<]*(ana@example|cadern\.in)/);
  const oobCode = emailedCode(message.html, "verifyEmail");
  await authAction("update", { oobCode });
  expect((await getAuth().getUser(uid)).emailVerified).toBe(true);
  await sendAuthActionEmail(uid, { kind: "verify" }, mailer);
  expect(mailer.send).toHaveBeenCalledTimes(1);
});

it("does not reveal the result to reset callers", async () => {
  const mailer = fakeMailer();
  const unknown = await sendAuthActionEmail(undefined, {
    kind: "reset", email: "missing@example.com",
  }, mailer);
  expect(mailer.send).not.toHaveBeenCalled();
  mailer.send.mockRejectedValueOnce(new Error("SMTP rejected"));
  const failed = await sendAuthActionEmail(undefined, {
    kind: "reset", email,
  }, mailer);
  expect(failed).toEqual(unknown);
});

it("enforces the same reset cooldown on concurrent requests", async () => {
  const mailer = fakeMailer();
  const reset = () => sendAuthActionEmail(undefined, {
    kind: "reset", email: ` ${email.toUpperCase()} `,
  }, mailer);
  const responses = await Promise.all([reset(), reset(), reset()]);
  expect(mailer.send).toHaveBeenCalledTimes(1);
  expect(responses).toEqual([undefined, undefined, undefined]);
});

it("does not let a full reset budget block account verification", async () => {
  const mailer = fakeMailer();
  const day = Math.floor(Date.now() / 86_400_000);
  await getFirestore().doc("_authEmailLimits/reset").set({ day, used: 75 });
  await sendAuthActionEmail(undefined, { kind: "reset", email }, mailer);
  expect(mailer.send).not.toHaveBeenCalled();
  await sendAuthActionEmail(uid, { kind: "verify" }, mailer);
  expect(mailer.send).toHaveBeenCalledTimes(1);
  await expect(sendAuthActionEmail(uid, { kind: "verify" }, mailer))
    .rejects.toMatchObject({ code: "resource-exhausted" });
});
