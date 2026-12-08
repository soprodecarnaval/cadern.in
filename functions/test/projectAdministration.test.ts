import { getFirestore } from "firebase-admin/firestore";
import { beforeEach, expect, it } from "vitest";
import { transferProjectOwnershipHandler } from "../src/projectAdministration";
import { resetFirestore, useEmulators } from "./emulator";

useEmulators();

const project = () => getFirestore().collection("projects").doc("projeto");
const member = (uid: string) => project().collection("members").doc(uid);
const transfer = (from: string | undefined, to: string) =>
  transferProjectOwnershipHandler(from, { projectId: "projeto", toUid: to });

beforeEach(async () => {
  await resetFirestore();
  await Promise.all([
    project().set({
      title: "Projeto", memberIds: ["owner", "admin", "editor"],
    }),
    member("owner").set({ role: "owner", displayName: "Léo" }),
    member("admin").set({ role: "admin", displayName: "Cris" }),
    member("editor").set({ role: "editor", displayName: "Bia" }),
  ]);
});

it("transfers ownership without changing membership", async () => {
  await transfer("owner", "editor");
  expect((await member("owner").get()).data())
    .toEqual({ role: "admin", displayName: "Léo" });
  expect((await member("editor").get()).data())
    .toEqual({ role: "owner", displayName: "Bia" });
  expect((await project().get()).get("memberIds"))
    .toEqual(["owner", "admin", "editor"]);
  await expect(transfer("owner", "admin")).rejects
    .toMatchObject({ code: "permission-denied" });
  await expect(transfer("editor", "admin")).resolves.toBeUndefined();
});

it("rejects unauthorized callers and invalid recipients", async () => {
  await expect(transfer(undefined, "admin")).rejects
    .toMatchObject({ code: "unauthenticated" });
  await expect(transfer("admin", "editor")).rejects
    .toMatchObject({ code: "permission-denied" });
  await expect(transfer("owner", "owner")).rejects
    .toMatchObject({ code: "invalid-argument" });
  await expect(transfer("owner", "outsider")).rejects
    .toMatchObject({ code: "failed-precondition" });
  expect((await member("owner").get()).get("role")).toBe("owner");
});

it("does not transfer a deleted project", async () => {
  await project().update({ deletedAt: new Date() });
  await expect(transfer("owner", "editor")).rejects
    .toMatchObject({ code: "permission-denied" });
});

it("leaves exactly one owner after competing transfers", async () => {
  const results = await Promise.allSettled([
    transfer("owner", "admin"),
    transfer("owner", "editor"),
  ]);
  expect(results.filter((result) => result.status === "fulfilled"))
    .toHaveLength(1);
  const owners = await project().collection("members")
    .where("role", "==", "owner").get();
  expect(owners.size).toBe(1);
  expect(owners.docs[0].id).not.toBe("owner");
});
