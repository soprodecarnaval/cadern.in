import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { beforeEach, describe, expect, it } from "vitest";
import { ADMIN_SECTIONS, type AdminSection } from "../src/siteAdminData";
import { listSiteAdminDataHandler } from "../src/siteAdministration";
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
  batch.set(db.doc("songbooks/public"), { ...book, isPublished: true });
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
