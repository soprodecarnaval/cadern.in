// Runs against the firestore emulator: `npm run test:functions` from the repo
// root. Calls the trigger handlers directly with before/after data.
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { beforeEach, describe, expect, it } from "vitest";
import {
  onProjectWritten,
  onScoreWritten,
  onSongbookWritten,
  rebuildPublished,
} from "../src/publishedScores";
import { unpublishSiteAdminSongbookHandler } from "../src/siteAdministration";
import { SITE_IDENTITY_PATH } from "../src/siteIdentity";
import { resetFirestore, useEmulators } from "./emulator";

useEmulators();

const db = () => getFirestore();

/** Projects A and B, scores a1, a2 (in A) and b1 (in B). */
beforeEach(async () => {
  await resetFirestore();
  for (const id of ["A", "B"]) {
    await db().collection("projects").doc(id).set({ deletedAt: null });
  }
  for (const [id, projectId] of [["a1", "A"], ["a2", "A"], ["b1", "B"]]) {
    await db().collection("scores").doc(id).set({
      projectId,
      latestRevisionId: `${id}-r2`,
      published: null,
      deletedAt: null,
    });
  }
});

/**
 * Writes a songbook and its current revision, as the client would.
 * @param {string} id The songbook id.
 * @param {object} data Container fields and the revision's pins.
 * @return {Promise<object>} The container data written.
 */
async function songbook(
  id: string,
  data: {
    projectId?: string;
    pins: Record<string, string>;
    isPublished?: boolean;
    revision?: string;
    createdAt?: number;
  },
) {
  const revision = data.revision ?? "r1";
  const ref = db().collection("songbooks").doc(id);
  await ref.collection("songbookRevisions").doc(revision).set({
    pins: data.pins,
    createdAt: Timestamp.fromMillis(data.createdAt ?? 1000),
  });
  const container = {
    projectId: data.projectId ?? "A",
    currentRevisionId: revision,
    isPublished: data.isPublished ?? true,
    deletedAt: null,
  };
  await ref.set(container);
  return container;
}

const published = async (scoreId: string) =>
  (await db().collection("scores").doc(scoreId).get()).get("published");

const firstPublished = async (scoreId: string) =>
  (await db().collection("scores").doc(scoreId).get()).get("firstPublished");

describe("onSongbookWritten", () => {
  it("publishes pinned versions, also of other projects' scores", async () => {
    const after = await songbook("A~sb", {
      pins: { a1: "a1-r1", b1: "b1-r2" },
    });
    await onSongbookWritten(db(), "A~sb", undefined, after);
    expect(await published("a1")).toEqual({
      revisionId: "a1-r1",
      songbookIds: ["A~sb"],
    });
    expect(await published("b1")).toEqual({
      revisionId: "b1-r2",
      songbookIds: ["A~sb"],
    });
    expect(await published("a2")).toBeNull();
  });

  it("unpublishes when the songbook is unpublished or deleted", async () => {
    const before = await songbook("A~sb", { pins: { a1: "a1-r1" } });
    await onSongbookWritten(db(), "A~sb", undefined, before);

    const site = { uid: "site-account", emailVerified: true };
    await db().doc(SITE_IDENTITY_PATH).set({ caderninUid: site.uid });
    await unpublishSiteAdminSongbookHandler(site, { songbookId: "A~sb" });
    const unpublished = (await db().doc("songbooks/A~sb").get()).data();
    await onSongbookWritten(db(), "A~sb", before, unpublished);
    expect(await published("a1")).toBeNull();

    await db().collection("songbooks").doc("A~sb").set(before);
    await onSongbookWritten(db(), "A~sb", unpublished, before);
    expect(await published("a1")).not.toBeNull();

    const deleted = { ...before, deletedAt: Timestamp.now() };
    await db().collection("songbooks").doc("A~sb").set(deleted);
    await onSongbookWritten(db(), "A~sb", before, deleted);
    expect(await published("a1")).toBeNull();
  });

  it("keeps the old pins through edits and rebuilds until republished",
    async () => {
      const before = await songbook("A~sb", {
        pins: { a1: "a1-r1", b1: "b1-r1" },
      });
      await onSongbookWritten(db(), "A~sb", undefined, before);
      const book = await songbook("A~sb", {
        pins: { a1: "a1-r2", a2: "a2-r1" },
        revision: "r2",
        createdAt: 2000,
      });
      const ref = db().doc("songbooks/A~sb");
      const draft = { ...book, publication: { revisionId: "r1" } };
      await ref.set(draft);
      await onSongbookWritten(db(), "A~sb", before, draft);
      expect((await published("a1")).revisionId).toBe("a1-r1");
      expect((await published("b1")).revisionId).toBe("b1-r1");
      expect(await published("a2")).toBeNull();
      expect(await firstPublished("a2")).toBeUndefined();
      expect(await rebuildPublished(db(), true)).toEqual([]);

      const after = { ...book, publication: { revisionId: "r2" } };
      await ref.set(after);
      await onSongbookWritten(db(), "A~sb", draft, after);
      expect((await published("a1")).revisionId).toBe("a1-r2");
      expect(await published("b1")).toBeNull();
      expect((await published("a2")).revisionId).toBe("a2-r1");
    });

  it("lets the most recent songbook revision name the version", async () => {
    const older = await songbook("A~old", {
      pins: { a1: "a1-r1" }, createdAt: 1000,
    });
    await onSongbookWritten(db(), "A~old", undefined, older);
    const newer = await songbook("B~new", {
      projectId: "B", pins: { a1: "a1-r2" }, createdAt: 2000,
    });
    await onSongbookWritten(db(), "B~new", undefined, newer);
    expect(await published("a1")).toEqual({
      revisionId: "a1-r2",
      songbookIds: ["A~old", "B~new"],
    });
  });

  it("ignores writes that change nothing it depends on", async () => {
    const data = await songbook("A~sb", { pins: { a1: "a1-r1" } });
    const changes = await onSongbookWritten(db(), "A~sb", data,
      { ...data, title: "Outro" });
    expect(changes).toEqual([]);
    expect(await published("a1")).toBeNull();
  });
});

describe("onScoreWritten and onProjectWritten", () => {
  it("unpublishes a deleted score and republishes it on restore",
    async () => {
      const sb = await songbook("A~sb", { pins: { a1: "a1-r1" } });
      await onSongbookWritten(db(), "A~sb", undefined, sb);
      const score = db().collection("scores").doc("a1");
      const before = (await score.get()).data();

      await score.update({ deletedAt: Timestamp.now() });
      await onScoreWritten(db(), "a1", before, (await score.get()).data());
      expect(await published("a1")).toBeNull();

      const deleted = (await score.get()).data();
      await score.update({ deletedAt: null });
      await onScoreWritten(db(), "a1", deleted, (await score.get()).data());
      expect(await published("a1")).toEqual({
        revisionId: "a1-r1",
        songbookIds: ["A~sb"],
      });
    });

  it("unpublishes a deleted project's scores and its songbooks' pins",
    async () => {
      const sb = await songbook("A~sb", { pins: { a1: "a1-r1", b1: "b1-r1" } });
      await onSongbookWritten(db(), "A~sb", undefined, sb);
      await db().doc("songbooks/A~sb").update({
        currentRevisionId: "draft", publication: { revisionId: "r1" },
      });
      await db().collection("projects").doc("A")
        .update({ deletedAt: Timestamp.now() });
      await onProjectWritten(db(), "A", { deletedAt: null },
        { deletedAt: Timestamp.now() });
      expect(await published("a1")).toBeNull();
      // b1 belongs to B, but its only songbook was in A.
      expect(await published("b1")).toBeNull();

      await db().collection("projects").doc("A").update({ deletedAt: null });
      await onProjectWritten(db(), "A", { deletedAt: Timestamp.now() },
        { deletedAt: null });
      expect(await published("a1")).not.toBeNull();
      expect(await published("b1")).not.toBeNull();
    });
});

/**
 * Sets or clears a score's direct publish, as its owner would, and runs the
 * score trigger.
 * @param {string} scoreId The score.
 * @param {object | null} direct The version and time, or null to unpublish.
 */
async function publishDirectly(
  scoreId: string,
  direct: { revisionId: string; at: number } | null,
) {
  const ref = db().collection("scores").doc(scoreId);
  const before = (await ref.get()).data();
  await ref.update({
    directPublish: direct && {
      revisionId: direct.revisionId,
      publishedAt: Timestamp.fromMillis(direct.at),
    },
  });
  await onScoreWritten(db(), scoreId, before, (await ref.get()).data());
}

describe("direct publish (task 027)", () => {
  it("publishes and unpublishes a score without any songbook", async () => {
    await publishDirectly("a2", { revisionId: "a2-r1", at: 1000 });
    expect(await published("a2")).toEqual({
      revisionId: "a2-r1",
      songbookIds: [],
      direct: true,
    });
    const first = await firstPublished("a2");
    expect(first.songbookId).toBeNull();
    expect(first.projectId).toBe("A");

    await publishDirectly("a2", null);
    expect(await published("a2")).toBeNull();
    // History, not a live cache.
    expect(await firstPublished("a2")).toEqual(first);
  });

  it("lets the most recent of songbook pins and direct publish win",
    async () => {
      const sb = await songbook("A~sb", {
        pins: { a1: "a1-r1" }, createdAt: 1000,
      });
      await onSongbookWritten(db(), "A~sb", undefined, sb);

      await publishDirectly("a1", { revisionId: "a1-r2", at: 2000 });
      expect(await published("a1")).toEqual({
        revisionId: "a1-r2",
        songbookIds: ["A~sb"],
        direct: true,
      });

      // A later re-pin wins over the earlier direct publish.
      const repinned = await songbook("A~sb", {
        pins: { a1: "a1-r1" }, revision: "r2", createdAt: 3000,
      });
      await onSongbookWritten(db(), "A~sb", sb, repinned);
      expect((await published("a1")).revisionId).toBe("a1-r1");

      // Unpublishing directly leaves the songbook's publication.
      await publishDirectly("a1", null);
      expect(await published("a1")).toEqual({
        revisionId: "a1-r1",
        songbookIds: ["A~sb"],
      });
    });

  it("hides a deleted score and restores its direct publish", async () => {
    await publishDirectly("a1", { revisionId: "a1-r1", at: 1000 });
    const ref = db().collection("scores").doc("a1");
    const live = (await ref.get()).data();
    await ref.update({ deletedAt: Timestamp.now() });
    await onScoreWritten(db(), "a1", live, (await ref.get()).data());
    expect(await published("a1")).toBeNull();

    const deleted = (await ref.get()).data();
    await ref.update({ deletedAt: null });
    await onScoreWritten(db(), "a1", deleted, (await ref.get()).data());
    expect((await published("a1")).direct).toBe(true);
  });

  it("is kept by rebuildPublished", async () => {
    await publishDirectly("b1", { revisionId: "b1-r2", at: 1000 });
    expect(await rebuildPublished(db(), false)).toEqual([]);
    expect((await published("b1")).revisionId).toBe("b1-r2");
  });
});

describe("firstPublished", () => {
  it("is set the first time a score becomes published", async () => {
    const sb = await songbook("A~sb", { pins: { a1: "a1-r1" } });
    await onSongbookWritten(db(), "A~sb", undefined, sb);
    const marker = await firstPublished("a1");
    expect(marker.songbookId).toBe("A~sb");
    expect(marker.projectId).toBe("A");
    expect(marker.publishedAt).toBeTruthy();
    // a2 was never published.
    expect(await firstPublished("a2")).toBeFalsy();
  });

  it("is never overwritten by unpublish, re-pin or a second songbook",
    async () => {
      const before = await songbook("A~sb", { pins: { a1: "a1-r1" } });
      await onSongbookWritten(db(), "A~sb", undefined, before);
      const original = await firstPublished("a1");

      // Unpublish, then republish from a different songbook.
      const unpublished = { ...before, isPublished: false };
      await db().collection("songbooks").doc("A~sb").set(unpublished);
      await onSongbookWritten(db(), "A~sb", before, unpublished);
      expect(await firstPublished("a1")).toEqual(original);

      const other = await songbook("B~sb", {
        projectId: "B", pins: { a1: "a1-r1" }, createdAt: 500,
      });
      await onSongbookWritten(db(), "B~sb", undefined, other);
      expect(await published("a1")).not.toBeNull();
      expect(await firstPublished("a1")).toEqual(original);

      // Re-pin a newer revision: `published` changes, `firstPublished` doesn't.
      const repinned = await songbook("B~sb", {
        projectId: "B", pins: { a1: "a1-r2" }, revision: "r2", createdAt: 1500,
      });
      await onSongbookWritten(db(), "B~sb", other, repinned);
      expect((await published("a1")).revisionId).toBe("a1-r2");
      expect(await firstPublished("a1")).toEqual(original);
    });

  it("is untouched by dry runs", async () => {
    const sb = await songbook("A~sb", { pins: { a1: "a1-r1" } });
    await onSongbookWritten(db(), "A~sb", undefined, sb);
    await rebuildPublished(db(), true);
    expect(await firstPublished("a1")).not.toBeNull();
    // Delete and dry-run restore to make sure a dry run never sets it fresh.
    await db().collection("scores").doc("a2").update({ firstPublished: null });
    const changes = await rebuildPublished(db(), true);
    expect(changes.some((c) => c.scoreId === "a2")).toBe(false);
    expect(await firstPublished("a2")).toBeNull();
  });
});

describe("rebuildPublished", () => {
  it("computes every marker from scratch and can dry-run", async () => {
    await songbook("A~sb", { pins: { a1: "a1-r1", b1: "b1-r1" } });
    const dry = await rebuildPublished(db(), true);
    expect(dry.map((c) => c.scoreId).sort()).toEqual(["a1", "b1"]);
    expect(await published("a1")).toBeNull();
    await rebuildPublished(db(), false);
    expect((await published("b1")).revisionId).toBe("b1-r1");
  });
});
