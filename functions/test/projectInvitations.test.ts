import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { beforeEach, expect, it } from "vitest";
import { inviteProjectMemberHandler } from "../src/projectInvitations";
import { resetAuth, resetFirestore, useEmulators } from "./emulator";

useEmulators();

const address = "carla@example.com";
const project = () => getFirestore().collection("projects").doc("projeto");
const members = () => project().collection("members");
const invitation = () => project().collection("invitations").doc("carla");
const invite = (
  caller: string | undefined, role = "reviewer", email = address,
) =>
  inviteProjectMemberHandler(caller, { projectId: "projeto", role, email });
const createCarla = (emailVerified = true) =>
  getAuth().createUser({
    uid: "carla", email: address, emailVerified, displayName: "Carla",
  });

beforeEach(async () => {
  await resetAuth();
  await resetFirestore();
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

it("does not invite an address without a verified account", async () => {
  await expect(invite("owner", "admin")).resolves
    .toEqual({ status: "not-found" });
  await createCarla(false);
  await expect(invite("owner", "admin")).resolves
    .toEqual({ status: "not-found" });
  expect((await invitation().get()).exists).toBe(false);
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
});
