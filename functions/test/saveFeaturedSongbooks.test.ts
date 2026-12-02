import { getFirestore } from "firebase-admin/firestore";
import { beforeEach, describe, expect, it } from "vitest";
import { saveFeaturedSongbooksHandler } from "../src/saveFeaturedSongbooks";
import { resetFirestore, useEmulators } from "./emulator";

const owner = { uid: "site-owner", emailVerified: true };
const read = async () => (await getFirestore()
  .doc("siteSettings/featuredSongbooks").get()).data();
const save = (ids: unknown) =>
  saveFeaturedSongbooksHandler(owner, owner.uid, { songbookIds: ids });

useEmulators();

beforeEach(async () => {
  await resetFirestore();
  const db = getFirestore();
  const batch = db.batch();
  batch.set(db.doc("projects/live"), { deletedAt: null });
  batch.set(db.doc("projects/live/members/admin"), { role: "admin" });
  batch.set(db.doc("projects/archived"), { deletedAt: new Date() });
  for (const id of ["a", "b", "draft", "deleted", "archived", "orphan"]) {
    batch.set(db.doc(`songbooks/${id}`), {
      projectId: id === "archived" ? "archived" : id === "orphan" ?
        "missing" : "live",
      isPublished: id !== "draft",
      deletedAt: id === "deleted" ? new Date() : null,
    });
  }
  await batch.commit();
});

describe("saveFeaturedSongbooks", () => {
  it("persists order and allows an intentional empty list", async () => {
    await save(["b", "a"]);
    expect(await read()).toEqual({ songbookIds: ["b", "a"] });
    await save([]);
    expect(await read()).toEqual({ songbookIds: [] });
  });

  it("denies wrong or unverified identity and missing config", async () => {
    const data = { songbookIds: ["a"] };
    await expect(saveFeaturedSongbooksHandler(undefined, owner.uid, data))
      .rejects.toMatchObject({ code: "unauthenticated" });
    for (const uid of ["admin", "visitor"]) {
      const caller = { uid, emailVerified: true };
      await expect(saveFeaturedSongbooksHandler(caller, owner.uid, data))
        .rejects.toMatchObject({ code: "permission-denied" });
    }
    await expect(saveFeaturedSongbooksHandler(
      { ...owner, emailVerified: false }, owner.uid, data,
    )).rejects.toMatchObject({ code: "permission-denied" });
    await expect(saveFeaturedSongbooksHandler(owner, "", data))
      .rejects.toMatchObject({ code: "permission-denied" });
    expect(await read()).toBeUndefined();
  });

  it("rejects malformed, duplicate, and over-limit lists", async () => {
    for (const ids of ["a", ["a", "a"], ["a/b"], ["."], [1],
      Array.from({ length: 13 }, (_, i) => `book-${i}`)]) {
      await expect(save(ids)).rejects.toMatchObject({
        code: "invalid-argument",
      });
    }
  });

  it("rejects unavailable books without replacing the saved list", async () => {
    await save(["a"]);
    for (const id of ["missing", "draft", "deleted", "archived", "orphan"]) {
      await expect(save([id])).rejects.toMatchObject({
        code: "failed-precondition",
      });
    }
    expect(await read()).toEqual({ songbookIds: ["a"] });
  });
});
