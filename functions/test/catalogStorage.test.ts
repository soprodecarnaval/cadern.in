// Runs against the emulators: `npm run test:functions` from the repo root.
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CATALOG_PATH, type Catalog } from "../src/catalogFormat";
import {
  catalogIncludes, joinCalls, rebuildCatalog,
} from "../src/catalogStorage";
import { resetFirestore, useEmulators } from "./emulator";

useEmulators();

const db = () => getFirestore();
const bucket = () => getStorage().bucket("demo-cadernin.appspot.com");
const stored = async () => JSON.parse(
  (await bucket().file(CATALOG_PATH).download())[0].toString()) as Catalog;

beforeEach(async () => {
  await resetFirestore();
  await bucket().file(CATALOG_PATH).delete({ ignoreNotFound: true });
  await db().doc("projects/A").set({ title: "A", deletedAt: null });
  await db().doc("scores/a1").set({
    projectId: "A", title: "One", createdAt: Timestamp.fromMillis(5),
    published: { revisionId: "r1", songbookIds: [] }, deletedAt: null,
  });
  await db().doc("scores/a1/scoreRevisions/r1").set({
    revisionNumber: 1, uploadedAt: Timestamp.fromMillis(7), notes: "first",
  });
});

describe("rebuildCatalog", () => {
  it("stores a compressed, cacheable file", async () => {
    await rebuildCatalog(db(), bucket());
    expect((await stored()).scores).toEqual([{
      id: "a1", projectId: "A", title: "One", createdAt: 5,
      revision: { id: "r1", revisionNumber: 1, uploadedAt: 7, notes: "first" },
    }]);
    const [metadata] = await bucket().file(CATALOG_PATH).getMetadata();
    expect(metadata).toMatchObject({
      contentType: "application/json", contentEncoding: "gzip",
      cacheControl: "public, max-age=60",
    });
  });

  it("knows which writes it includes", async () => {
    const ref = db().doc("scores/a1");
    const before = await ref.get();
    expect(await catalogIncludes(bucket(), before)).toBe(false);
    await rebuildCatalog(db(), bucket());
    expect(await catalogIncludes(bucket(), before)).toBe(true);
    // Right after the read, in the same second.
    await ref.update({ published: null });
    expect(await catalogIncludes(bucket(), await ref.get())).toBe(false);
    await ref.delete();
    expect(await catalogIncludes(bucket(), await ref.get())).toBe(false);
  });

  it("reuses stored revisions unless a full rebuild is asked", async () => {
    await rebuildCatalog(db(), bucket());
    await db().doc("scores/a1/scoreRevisions/r1").update({ notes: "fixed" });
    await rebuildCatalog(db(), bucket());
    expect((await stored()).scores[0].revision.notes).toBe("first");
    await rebuildCatalog(db(), bucket(), { full: true });
    expect((await stored()).scores[0].revision.notes).toBe("fixed");
  });

  it("reads only published scores and their ancestors", async () => {
    const deletedAt = Timestamp.fromMillis(10);
    const put = (id: string, parent: string, fields: object = {}) =>
      db().doc(`scores/${id}`).set({
        projectId: "A", title: id, forkedFrom: { scoreId: parent },
        createdAt: Timestamp.fromMillis(5), ...fields,
      });
    await Promise.all([
      put("a0", "ancestor", {
        published: { revisionId: "z", songbookIds: [] },
      }),
      put("dead", "never-read", {
        deletedAt, published: { revisionId: "x", songbookIds: [] },
      }),
      put("ancestor", "missing", { deletedAt, published: null }),
      db().doc("scores/a1").update({ forkedFrom: { scoreId: "ancestor" } }),
      db().doc("scores/a0/scoreRevisions/z").set({ uploadedAt: deletedAt }),
    ]);

    const before = await rebuildCatalog(db(), bucket(), { dryRun: true });
    await Promise.all(Array.from({ length: 12 }, (_, i) =>
      put(`unrelated-${i}`, "never-read", i % 2 ? {} : { published: null })));
    const { catalog, reads } = await rebuildCatalog(db(), bucket(),
      { dryRun: true });

    expect(catalog.scores.map(({ id }) => id)).toEqual(["a0", "a1"]);
    expect(catalog.parents).toEqual({
      a0: "ancestor", ancestor: "missing", a1: "ancestor",
    });
    expect(reads).toEqual({
      projects: 1, publishedScores: 3, ancestors: 2, revisions: 2,
    });
    expect(reads).toEqual(before.reads);
  });

  it("rebuilds over an unreadable file", async () => {
    await bucket().file(CATALOG_PATH).save("not json");
    await rebuildCatalog(db(), bucket());
    expect((await stored()).scores).toHaveLength(1);
  });

  it("writes nothing on a dry run", async () => {
    const { catalog } = await rebuildCatalog(db(), bucket(), { dryRun: true });
    expect(catalog.scores).toHaveLength(1);
    expect((await bucket().file(CATALOG_PATH).exists())[0]).toBe(false);
  });

  it("only replaces the generation it started from", async () => {
    await rebuildCatalog(db(), bucket());
    const [{ generation }] = await bucket().file(CATALOG_PATH).getMetadata();
    const target = bucket();
    const file = target.file(CATALOG_PATH);
    const save = vi.spyOn(file, "save").mockResolvedValue();
    vi.spyOn(target, "file").mockReturnValue(file);
    await rebuildCatalog(db(), target);
    expect(save.mock.calls[0][1]).toMatchObject(
      { preconditionOpts: { ifGenerationMatch: generation } });
  });
});

describe("joinCalls", () => {
  it("shares a waiting run and starts another once it began", async () => {
    vi.useFakeTimers();
    try {
      let finish = () => undefined as void;
      const run = vi.fn(() => new Promise<void>((resolve) => {
        finish = resolve;
      }));
      const joined = joinCalls(100, run);
      const first = Promise.all([joined(), joined()]);
      await vi.advanceTimersByTimeAsync(100);
      expect(run).toHaveBeenCalledTimes(1);
      const late = joined();
      finish();
      await first;
      await vi.advanceTimersByTimeAsync(100);
      expect(run).toHaveBeenCalledTimes(2);
      finish();
      await late;
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports a failure to every caller and recovers", async () => {
    const run = vi.fn().mockRejectedValueOnce(new Error("conflict"))
      .mockResolvedValue(undefined);
    const joined = joinCalls(1, run);
    const results = await Promise.allSettled([joined(), joined()]);
    expect(results.map((r) => r.status)).toEqual(["rejected", "rejected"]);
    await joined();
    expect(run).toHaveBeenCalledTimes(2);
  });
});
