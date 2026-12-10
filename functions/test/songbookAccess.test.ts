import { getFirestore } from "firebase-admin/firestore";
import { beforeEach, describe, expect, it } from "vitest";
import {
  recordSongbookAccessHandler,
  songbookStatsPath,
} from "../src/songbookAccess";
import { resetFirestore, useEmulators } from "./emulator";

const count = async (id: string) => (await getFirestore()
  .doc(songbookStatsPath(id)).get()).get("accessCount");

useEmulators();

beforeEach(async () => {
  await resetFirestore();
  const db = getFirestore();
  const batch = db.batch();
  for (const id of ["live", "draft", "deleted"]) {
    batch.set(db.doc(`songbooks/${id}`), {
      projectId: "p",
      isPublished: id !== "draft",
      deletedAt: id === "deleted" ? new Date() : null,
    });
  }
  await batch.commit();
});

describe("recordSongbookAccess", () => {
  it("counts each visit to a published songbook", async () => {
    await recordSongbookAccessHandler({ songbookId: "live" });
    expect(await count("live")).toBe(1);
    await Promise.all([1, 2, 3].map(() =>
      recordSongbookAccessHandler({ songbookId: "live" })));
    expect(await count("live")).toBe(4);
  });

  it("does not count drafts, deleted or unknown songbooks", async () => {
    for (const songbookId of ["draft", "deleted", "missing"]) {
      await expect(recordSongbookAccessHandler({ songbookId }))
        .rejects.toMatchObject({ code: "not-found" });
      expect(await count(songbookId)).toBeUndefined();
    }
  });

  it("rejects a missing or malformed id", async () => {
    for (const data of [undefined, {}, { songbookId: 3 },
      { songbookId: "" }, { songbookId: "live/x" }]) {
      await expect(recordSongbookAccessHandler(data))
        .rejects.toMatchObject({ code: "invalid-argument" });
    }
  });
});
