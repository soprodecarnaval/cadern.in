import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { beforeEach, expect, it, vi } from "vitest";
import { deliverInvitationEmail } from "../src/invitationEmail";
import { resetAuth, resetFirestore, useEmulators } from "./emulator";

useEmulators();

const site = "https://staging.example.com";
const pending = {
  projectId: "projeto",
  toUserId: "invitee",
  fromUserId: "owner",
  accepted: null,
  deletedAt: null,
  role: "reviewer",
  fromDisplayName: "Forged sender",
  projectTitle: "Forged title",
};
const project = () => getFirestore().collection("projects").doc("projeto");
const invite = () => project().collection("invitations").doc("invitee");

beforeEach(async () => {
  await resetAuth();
  await resetFirestore();
  await Promise.all([
    getAuth().createUser({ uid: "owner", displayName: "Léo <b>" }),
    getAuth().createUser({ uid: "invitee", email: "invitee@example.com" }),
    project().set({ title: "Samba & Choro" }),
    project().collection("members").doc("owner").set({ role: "owner" }),
  ]);
});

it("sends the branded email once for duplicate events", async () => {
  await invite().set(pending);
  const after = await invite().get();
  const send = vi.fn();
  await Promise.all([
    deliverInvitationEmail(undefined, after, site, send),
    deliverInvitationEmail(undefined, after, site, send),
  ]);

  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith(expect.objectContaining({
    to: "invitee@example.com",
    subject: "Léo <b> convidou você para o projeto Samba & Choro",
    text: expect.stringContaining("Revisor"),
  }));
  const html = send.mock.calls[0][0].html;
  expect(html).toContain("Samba &amp; Choro");
  expect(html).toContain("Léo &lt;b&gt;");
  expect(html).toContain(`href="${site}/"`);
  expect(html).toContain(`src="${site}/email/logo.png"`);
  expect(html).not.toMatch(/Forged|{{|[Cc]rie uma nova/);
  // Mail apps don't turn the address or the site's name into blue links.
  expect(html).toContain("invitee@\u200Cexample\u200C.com");
  expect(html).not.toMatch(/<body[\s\S]*>[^<]*(invitee@example|cadern\.in)/);
  expect((await invite().get()).data()).toEqual(pending);
});

it("ignores edits, cancellations, and stale events", async () => {
  const send = vi.fn();
  await invite().set(pending);
  const initial = await invite().get();
  await invite().update({ role: "editor" });
  const edited = await invite().get();
  await invite().update({ deletedAt: new Date() });
  const cancelled = await invite().get();
  await deliverInvitationEmail(initial, edited, site, send);
  await deliverInvitationEmail(edited, cancelled, site, send);
  await deliverInvitationEmail(undefined, initial, site, send);
  expect(send).not.toHaveBeenCalled();

  await invite().set({ ...pending, role: "editor" });
  await deliverInvitationEmail(cancelled, await invite().get(), site, send);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith(expect.objectContaining({
    text: expect.stringContaining("Editor"),
  }));
});

it("skips a recipient who joined the project before delivery", async () => {
  const send = vi.fn();
  await invite().set(pending);
  await project().collection("members").doc("invitee").set({ role: "editor" });
  await deliverInvitationEmail(undefined, await invite().get(), site, send);
  expect(send).not.toHaveBeenCalled();
});

it("notifies someone invited as a project admin", async () => {
  const send = vi.fn();
  await invite().set({ ...pending, role: "admin" });
  await deliverInvitationEmail(undefined, await invite().get(), site, send);
  expect(send).toHaveBeenCalledWith(expect.objectContaining({
    text: expect.stringContaining("Admin"),
  }));
});

it("does not email a disabled account", async () => {
  const send = vi.fn();
  await invite().set(pending);
  await getAuth().updateUser("invitee", { disabled: true });
  await deliverInvitationEmail(undefined, await invite().get(), site, send);
  expect(send).not.toHaveBeenCalled();
});
