// Runs against the auth and firestore emulators: `npm run test:functions`
// from the repo root.
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { beforeEach, describe, expect, it } from "vitest";
import {
  claimEmailInvitationsHandler,
} from "../src/claimEmailInvitations";
import { resetAuth, resetFirestore, useEmulators } from "./emulator";

const PROJECT = "acervo";
const OTHER = "outro";
const EMAIL = "nova@x.com";

useEmulators();

const project = (id = PROJECT) => getFirestore().collection("projects").doc(id);
const emailInvitation = (id = PROJECT, email = EMAIL) =>
  project(id).collection("emailInvitations").doc(email);
const invitation = (uid: string, id = PROJECT) =>
  project(id).collection("invitations").doc(uid);

const inviteEmail = (id = PROJECT, extra: Record<string, unknown> = {}) =>
  emailInvitation(id).set({
    email: EMAIL,
    fromUserId: "admin",
    projectId: id,
    role: "reviewer",
    projectTitle: id === PROJECT ? "Acervo" : "Outro",
    fromDisplayName: "Admin",
    claimedBy: null,
    createdAt: new Date("2026-11-01T12:00:00Z"),
    updatedAt: new Date("2026-11-01T12:00:00Z"),
    deletedAt: null,
    ...extra,
  });

const caller = (uid: string, email = EMAIL, verified = true) =>
  ({ uid, token: { email, email_verified: verified } });

beforeEach(async () => {
  await resetAuth();
  await resetFirestore();
  for (const id of [PROJECT, OTHER]) {
    await project(id).set({ title: id, deletedAt: null });
    await project(id).collection("members").doc("admin")
      .set({ uid: "admin", role: "admin" });
  }
  await getAuth().createUser({
    uid: "nova", email: EMAIL, displayName: "Nova Pessoa",
  });
});

describe("claimEmailInvitations", () => {
  it("turns invitations to the confirmed email into regular ones", async () => {
    await inviteEmail(PROJECT);
    await inviteEmail(OTHER);

    await expect(claimEmailInvitationsHandler(caller("nova")))
      .resolves.toEqual({ claimed: 2 });

    const created = await invitation("nova").get();
    expect(created.data()).toMatchObject({
      fromUserId: "admin",
      toUserId: "nova",
      projectId: PROJECT,
      role: "reviewer",
      accepted: null,
      projectTitle: "Acervo",
      fromDisplayName: "Admin",
      toDisplayName: "Nova Pessoa",
      deletedAt: null,
    });
    expect(created.get("createdAt").toDate())
      .toEqual(new Date("2026-11-01T12:00:00Z"));
    expect((await invitation("nova", OTHER).get()).exists).toBe(true);

    const closed = await emailInvitation().get();
    expect(closed.get("claimedBy")).toBe("nova");
    expect(closed.get("deletedAt")).not.toBeNull();
  });

  it("matches the email case-insensitively", async () => {
    await inviteEmail();
    await expect(
      claimEmailInvitationsHandler(caller("nova", " Nova@X.com")),
    ).resolves.toEqual({ claimed: 1 });
  });

  it("does nothing the second time", async () => {
    await inviteEmail();
    await claimEmailInvitationsHandler(caller("nova"));
    await expect(claimEmailInvitationsHandler(caller("nova")))
      .resolves.toEqual({ claimed: 0 });
  });

  it("rejects an unconfirmed email, leaving the invitation open", async () => {
    await inviteEmail();
    await expect(
      claimEmailInvitationsHandler(caller("nova", EMAIL, false)),
    ).rejects.toMatchObject({ code: "failed-precondition" });
    await expect(claimEmailInvitationsHandler(undefined))
      .rejects.toMatchObject({ code: "unauthenticated" });
    expect((await emailInvitation().get()).get("deletedAt")).toBeNull();
    expect((await invitation("nova").get()).exists).toBe(false);
  });

  it("ignores invitations to other emails", async () => {
    await inviteEmail();
    await getAuth().createUser({ uid: "outra", email: "outra@x.com" });
    await expect(
      claimEmailInvitationsHandler(caller("outra", "outra@x.com")),
    ).resolves.toEqual({ claimed: 0 });
    expect((await emailInvitation().get()).get("deletedAt")).toBeNull();
  });

  it("skips cancelled invitations", async () => {
    await inviteEmail(PROJECT, { deletedAt: new Date() });
    await expect(claimEmailInvitationsHandler(caller("nova")))
      .resolves.toEqual({ claimed: 0 });
    expect((await invitation("nova").get()).exists).toBe(false);
  });

  it("closes without inviting when the project was deleted", async () => {
    await inviteEmail();
    await project().update({ deletedAt: new Date() });
    await expect(claimEmailInvitationsHandler(caller("nova")))
      .resolves.toEqual({ claimed: 0 });
    expect((await invitation("nova").get()).exists).toBe(false);
    const closed = await emailInvitation().get();
    expect(closed.get("deletedAt")).not.toBeNull();
    expect(closed.get("claimedBy")).toBeNull();
  });

  it("keeps an existing membership or pending invitation", async () => {
    await inviteEmail(PROJECT);
    await project().collection("members").doc("nova")
      .set({ uid: "nova", role: "editor" });
    await inviteEmail(OTHER);
    await invitation("nova", OTHER).set({
      role: "editor", accepted: null, deletedAt: null, toUserId: "nova",
    });

    await expect(claimEmailInvitationsHandler(caller("nova")))
      .resolves.toEqual({ claimed: 0 });
    expect((await invitation("nova").get()).exists).toBe(false);
    expect((await invitation("nova", OTHER).get()).get("role")).toBe("editor");
    expect((await emailInvitation(PROJECT).get()).get("claimedBy"))
      .toBe("nova");
    expect((await emailInvitation(OTHER).get()).get("claimedBy"))
      .toBe("nova");
  });

  it("replaces a closed invitation by account", async () => {
    await inviteEmail();
    await invitation("nova").set({
      role: "editor", accepted: false, deletedAt: new Date(), toUserId: "nova",
    });
    await expect(claimEmailInvitationsHandler(caller("nova")))
      .resolves.toEqual({ claimed: 1 });
    expect((await invitation("nova").get()).get("role")).toBe("reviewer");
  });
});
