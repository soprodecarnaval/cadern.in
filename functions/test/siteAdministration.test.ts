import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { beforeEach, describe, expect, it } from "vitest";
import { ADMIN_SECTIONS, type AdminSection } from "../src/siteAdminData";
import {
  listSiteAdminDataHandler, unpublishSiteAdminSongbookHandler,
} from "../src/siteAdministration";
import { SITE_IDENTITY_PATH } from "../src/siteIdentity";
import { resetAuth, resetFirestore, useEmulators } from "./emulator";

const site = { uid: "site-account", emailVerified: true };
const when = new Date("2026-11-18T12:00:00Z");
const list = (section: AdminSection) =>
  listSiteAdminDataHandler(site, { section });

useEmulators();
beforeEach(async () => {
  await resetFirestore();
  const db = getFirestore();
  const batch = db.batch();
  batch.set(db.doc(SITE_IDENTITY_PATH), { caderninUid: site.uid });
  batch.set(db.doc("projects/ensemble"), {
    title: "Banda do Coreto", slug: "ensemble",
    memberIds: ["project-admin", "owner"], createdAt: when,
    deletedAt: null,
  });
  batch.set(db.doc("projects/ensemble/members/project-admin"), {
    role: "admin", displayName: "Rui Paiva",
  });
  batch.set(db.doc("projects/ensemble/members/owner"), {
    role: "owner", displayName: "Lia Campos",
  });
  batch.set(db.doc("projects/archived"), {
    title: "Projeto excluído", deletedAt: when,
  });
  const score = {
    title: "Original", composer: "Rui", createdAt: when,
    projectId: "ensemble", deletedAt: null,
  };
  batch.set(db.doc("scores/source"), {
    ...score, latestRevisionId: "original-head",
    published: { revisionId: "original-head" },
  });
  batch.set(db.doc("scores/source/scoreRevisions/original-head"), {
    revisionNumber: 9, privateField: "ignore",
  });
  batch.set(db.doc("scores/source/revisions/source-v2"), {
    revisionNumber: 2,
  });
  batch.set(db.doc("scores/fork"), {
    ...score, title: "Rascunho antigo",
    cachedMetadata: { title: "Título enviado", composer: "Lia" },
    metadataOverride: { title: "Título corrigido" },
    latestRevisionId: "fork-head",
    forkedFrom: {
      scoreId: "source", revisionId: "source-v2", projectId: "ensemble",
    },
  });
  batch.set(db.doc("scores/fork/scoreRevisions/fork-head"), {
    revisionNumber: 3,
  });
  batch.set(db.doc("scores/unfinished"), { ...score, latestRevisionId: "" });
  batch.set(db.doc("scores/missing-source"), {
    ...score, latestRevisionId: "missing-head",
    forkedFrom: {
      scoreId: "missing-score", revisionId: "missing-revision",
      projectId: "ensemble",
    },
  });
  batch.set(db.doc("scores/deleted"), { ...score, deletedAt: when });
  batch.set(db.doc("scores/archived"), { ...score, projectId: "archived" });
  batch.set(db.doc("scores/orphaned"), {
    ...score, projectId: "missing-project",
  });
  const book = {
    title: "Choros", updatedAt: when, projectId: "ensemble",
    deletedAt: null, isPublished: false,
  };
  batch.set(db.doc("songbooks/draft"), book);
  batch.set(db.doc("songbooks/public"), {
    ...book, isPublished: true, currentRevisionId: "r1",
  });
  batch.set(db.doc("songbooks/public/songbookRevisions/r1"), {
    title: "Choros", pins: { source: "original-head" },
  });
  batch.set(db.doc("songbooks/deleted"), { ...book, deletedAt: when });
  batch.set(db.doc("songbooks/archived"), { ...book, projectId: "archived" });
  batch.set(db.doc("songbooks/orphaned"), {
    ...book, projectId: "missing-project",
  });
  await batch.commit();
});

describe("site administration", () => {
  it("rejects unauthenticated callers, ordinary users, project admins " +
    "and owners, and the unverified site UID", async () => {
    for (const section of ADMIN_SECTIONS) {
      await expect(listSiteAdminDataHandler(undefined, { section }))
        .rejects.toMatchObject({ code: "unauthenticated" });
      for (const uid of ["user", "project-admin", "owner"]) {
        await expect(listSiteAdminDataHandler({ uid, emailVerified: true }, {
          section, uid: site.uid, emailVerified: true,
        })).rejects.toMatchObject({ code: "permission-denied" });
      }
      await expect(listSiteAdminDataHandler(
        { ...site, emailVerified: false }, { section },
      )).rejects.toMatchObject({ code: "permission-denied" });
    }
  });

  it("requires valid current configuration and follows UID rotation",
    async () => {
      const identity = getFirestore().doc(SITE_IDENTITY_PATH);
      const denied = { code: "permission-denied" };
      await identity.delete();
      await expect(list("projects")).rejects.toMatchObject(denied);
      await identity.set({ caderninUid: "invalid/uid" });
      await expect(list("projects")).rejects.toMatchObject(denied);
      await identity.set({ caderninUid: "next-account" });
      await expect(list("projects")).rejects.toMatchObject(denied);
      await expect(listSiteAdminDataHandler(
        { uid: "next-account", emailVerified: true }, { section: "projects" },
      )).resolves.toMatchObject({
        section: "projects", rows: [{ id: "ensemble" }],
      });
    });

  it("rejects arbitrary sections", async () => {
    const invalidData = [
      null, {}, { section: "projects/ensemble/members" },
      { section: ["users"] },
    ];
    for (const data of invalidData) {
      await expect(listSiteAdminDataHandler(site, data))
        .rejects.toMatchObject({ code: "invalid-argument" });
    }
  });

  it("lists live scores with corrected metadata, independent version " +
    "counts and fork lineage", async () => {
    const result = await list("scores");
    const row = (rowId: string) => result.rows.find(({ id }) => id === rowId);
    expect(result.rows.map(({ id }) => id).sort())
      .toEqual(["fork", "missing-source", "source", "unfinished"]);
    expect(row("fork")).toEqual({
      id: "fork", name: "Título corrigido", composer: "Lia",
      date: when.getTime(), published: false,
      project: { id: "ensemble", name: "Banda do Coreto" }, versions: 3,
      forkedFrom: {
        scoreId: "source", name: "Original", revisionId: "source-v2",
        version: 2,
      },
    });
    expect(row("source"))
      .toMatchObject({ published: true, versions: 9, forkedFrom: null });
    expect(row("unfinished")).toMatchObject({ versions: 0 });
    expect(row("missing-source")).toMatchObject({
      versions: null,
      forkedFrom: {
        scoreId: "missing-score", name: null,
        revisionId: "missing-revision", version: null,
      },
    });
  });

  it("returns only active projects and songbooks, with the owner name",
    async () => {
      expect(await list("projects")).toEqual({ section: "projects", rows: [{
        id: "ensemble", name: "Banda do Coreto", slug: "ensemble", members: 2,
        date: when.getTime(), ownerName: "Lia Campos",
      }] });
      expect(await list("songbooks")).toEqual({
        section: "songbooks",
        rows: ["draft", "public"].map((id) => ({
          id, name: "Choros", date: when.getTime(), published: id === "public",
          project: { id: "ensemble", name: "Banda do Coreto" },
        })),
      });
    });

  it("follows ownership transfers without relying on the member index order",
    async () => {
      const members = getFirestore()
        .collection("projects/ensemble/members");
      const batch = getFirestore().batch();
      batch.update(members.doc("owner"), { role: "admin" });
      batch.update(members.doc("project-admin"), { role: "owner" });
      await batch.commit();
      await expect(list("projects")).resolves.toMatchObject({
        rows: [{ id: "ensemble", ownerName: "Rui Paiva" }],
      });
      await members.doc("project-admin").delete();
      await expect(list("projects")).resolves.toMatchObject({
        rows: [{ id: "ensemble", ownerName: null }],
      });
    });

  it("lists Firebase Auth accounts without Firestore profiles or emails",
    async () => {
      await resetAuth();
      await expect(list("users")).resolves.toEqual({
        section: "users", rows: [],
      });
      const auth = getAuth();
      const [owner, unnamed] = await Promise.all([
        auth.createUser({
          uid: site.uid, email: "site@example.test",
          displayName: "Conta do site", emailVerified: true,
        }),
        auth.createUser({ uid: "user", email: "lia@example.test" }),
      ]);
      const result = await list("users");
      expect(result.section).toBe("users");
      expect(result.rows).toHaveLength(2);
      expect(result.rows).toEqual(expect.arrayContaining([
        {
          id: owner.uid, name: "Conta do site", siteAccount: true,
          date: Date.parse(owner.metadata.creationTime),
        },
        {
          id: unnamed.uid, name: null, siteAccount: false,
          date: Date.parse(unnamed.metadata.creationTime),
        },
      ]));
    });
});

describe("unpublish site admin songbook", () => {
  const unpublish = (songbookId: string) =>
    unpublishSiteAdminSongbookHandler(site, { songbookId });

  it("checks the current site UID even for verified project owners and admins",
    async () => {
      const data = { songbookId: "public", uid: site.uid };
      await expect(unpublishSiteAdminSongbookHandler(undefined, data))
        .rejects.toMatchObject({ code: "unauthenticated" });
      for (const caller of [{ ...site, emailVerified: false },
        ...["user", "project-admin", "owner"].map((uid) => ({ ...site, uid })),
      ]) {
        await expect(unpublishSiteAdminSongbookHandler(caller, data))
          .rejects.toMatchObject({ code: "permission-denied" });
      }
      const db = getFirestore();
      await db.doc(SITE_IDENTITY_PATH).set({ caderninUid: "new-site-account" });
      await expect(unpublish("public"))
        .rejects.toMatchObject({ code: "permission-denied" });
      expect((await db.doc("songbooks/public").get()).get("isPublished"))
        .toBe(true);
    });

  it("changes only publication and timestamp and is safe to repeat",
    async () => {
      const db = getFirestore();
      const book = db.doc("songbooks/public");
      const revision = book.collection("songbookRevisions").doc("r1");
      const before = (await book.get()).data();
      const contents = (await revision.get()).data();
      const result = await unpublish("public");
      const after = await book.get();
      expect(after.data()).toEqual({
        ...before, isPublished: false, updatedAt: after.get("updatedAt"),
      });
      expect(result.updatedAt).toBe(after.get("updatedAt").toMillis());
      expect(after.get("updatedAt")).not.toEqual(before?.updatedAt);
      expect((await revision.get()).data()).toEqual(contents);
      await expect(unpublish("public")).resolves.toEqual(result);
      await expect(unpublishSiteAdminSongbookHandler(site, {
        songbookId: "draft", isPublished: true,
      })).resolves.toEqual({ updatedAt: when.getTime() });
      expect((await db.doc("songbooks/draft").get()).get("isPublished"))
        .toBe(false);
    });

  it("rejects invalid IDs, missing or deleted songbooks and inactive projects",
    async () => {
      for (const id of ["", "public/songbookRevisions/r1"]) {
        await expect(unpublish(id))
          .rejects.toMatchObject({ code: "invalid-argument" });
      }
      for (const id of ["missing", "deleted", "archived", "orphaned"]) {
        await expect(unpublish(id))
          .rejects.toMatchObject({ code: "not-found" });
      }
    });
});
