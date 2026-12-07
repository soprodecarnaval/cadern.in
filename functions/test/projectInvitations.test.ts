import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { beforeEach, expect, it, vi } from "vitest";
import {
  claimProjectInvitationsHandler as claim,
  inviteProjectMemberHandler,
} from "../src/projectInvitations";
import { resetAuth, resetFirestore, useEmulators } from "./emulator";

useEmulators();

const address = "carla@example.com";
const site = "https://staging.example.com";
const project = () => getFirestore().collection("projects").doc("projeto");
const members = () => project().collection("members");
const signupInvites = () => project().collection("signupInvitations");
const invitation = () => project().collection("invitations").doc("carla");
const send = vi.fn();
const invite = (
  caller: string | undefined, role = "reviewer", email = address,
) =>
  inviteProjectMemberHandler(caller, { projectId: "projeto", role, email },
    () => ({ site, send }));
const createCarla = (emailVerified = true) =>
  getAuth().createUser({
    uid: "carla", email: address, emailVerified, displayName: "Carla",
  });

beforeEach(async () => {
  await resetAuth();
  await resetFirestore();
  send.mockReset();
  await Promise.all([
    project().set({ title: "Samba & Choro" }),
    ...["owner", "admin", "editor"].map((role) =>
      members().doc(role).set({ role })),
    getAuth().createUser({
      uid: "owner", email: "owner@example.com",
      emailVerified: true, displayName: "Léo <b>",
    }),
    getAuth().createUser({
      uid: "admin", email: "admin@example.com", emailVerified: true,
    }),
  ]);
});

it("lets only the owner invite an existing account as admin", async () => {
  await createCarla();
  await expect(invite("admin", "admin")).rejects
    .toMatchObject({ code: "permission-denied" });
  await expect(invite("owner", "admin", " CARLA@example.com ")).resolves
    .toEqual({ status: "invited", displayName: "Carla" });
  const saved = (await invitation().get()).data();
  expect(saved).toMatchObject({
    role: "admin", accepted: null, toUserId: "carla",
  });
  expect(saved).not.toHaveProperty("email");
  expect((await members().doc("carla").get()).exists).toBe(false);
  await expect(invite("admin", "editor")).resolves
    .toEqual({ status: "already-invited" });
  expect((await invitation().get()).get("role")).toBe("admin");
});

it("does not create new invitations for existing members", async () => {
  await createCarla();
  await members().doc("carla").set({ role: "editor" });
  await expect(invite("owner", "admin")).resolves
    .toEqual({ status: "already-member", displayName: "Carla" });
  expect((await invitation().get()).exists).toBe(false);
});

it("emails signup instructions and waits for verification", async () => {
  await expect(invite("owner", "admin", " Carla@Example.com ")).resolves
    .toEqual({ status: "awaiting-signup", emailSent: true });
  expect(send).toHaveBeenCalledWith(expect.objectContaining({
    to: address,
    html: expect.stringContaining("crie e confirme uma conta com"),
    text: expect.stringContaining("Caixa de entrada"),
  }));
  expect(send.mock.calls[0][0].html).toContain("Léo &lt;b&gt;");
  await expect(invite("admin")).resolves.toEqual({ status: "already-invited" });
  expect(send).toHaveBeenCalledTimes(1);
  expect((await signupInvites().get()).size).toBe(1);

  await getAuth().createUser({
    uid: "another", email: "another@example.com", emailVerified: true,
  });
  await claim("another");
  await createCarla(false);
  await claim("carla");
  expect((await project().collection("invitations").get()).empty).toBe(true);
  expect((await signupInvites().get()).size).toBe(1);

  await getAuth().updateUser("carla", { emailVerified: true });
  await claim("carla");
  const pending = await invitation().get();
  expect(pending.data()).toMatchObject({
    role: "admin", toUserId: "carla", accepted: null, deletedAt: null,
    fromUserId: "owner", projectTitle: "Samba & Choro",
  });
  expect(pending.data()).not.toHaveProperty("email");
  expect((await signupInvites().get()).empty).toBe(true);
  expect((await members().doc("carla").get()).exists).toBe(false);
  await claim("carla");
  expect((await invitation().get()).updateTime).toEqual(pending.updateTime);
});

it.each(["cancelled", "project deleted"])(
  "does not materialize a signup invitation when %s",
  async (reason) => {
    await invite("admin", "editor");
    if (reason === "cancelled") {
      const pending = await signupInvites().get();
      await pending.docs[0].ref.delete();
    } else {
      await project().update({ deletedAt: new Date() });
    }
    await createCarla();
    await claim("carla");
    expect((await invitation().get()).exists).toBe(false);
  },
);

it("retains the invitation when mail handoff fails", async () => {
  send.mockRejectedValue(new Error("SMTP failed"));
  await expect(invite("admin")).resolves
    .toEqual({ status: "awaiting-signup", emailSent: false });
  expect((await signupInvites().get()).size).toBe(1);
});

it("rejects unauthorized invitations and malformed emails", async () => {
  await expect(invite(undefined)).rejects
    .toMatchObject({ code: "unauthenticated" });
  await expect(invite("editor")).rejects
    .toMatchObject({ code: "permission-denied" });
  await expect(invite("admin", "admin")).rejects
    .toMatchObject({ code: "permission-denied" });
  await expect(invite("owner", "owner")).rejects
    .toMatchObject({ code: "invalid-argument" });
  await expect(invite("owner", "reviewer", "other,carla@example.com"))
    .rejects.toMatchObject({ code: "invalid-argument" });
  expect(send).not.toHaveBeenCalled();
});
