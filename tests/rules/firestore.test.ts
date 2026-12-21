// Baseline for the deployed firestore.rules. Tests named "BUG" pin behaviour the
// collab-flow plan changes; the slice that fixes it flips the assertion.
import { assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  arrayRemove,
  arrayUnion,
  deleteField,
  serverTimestamp,
  type Firestore,
} from "firebase/firestore";
import { describe, expect, it } from "vitest";
import {
  ADMIN,
  EDITOR,
  OUTSIDER,
  OWNER,
  PROJECT,
  REVIEWER,
  SCORE,
  firestoreAs,
  seedProject,
  useTestEnv,
} from "./testEnv";

const testEnv = useTestEnv();

const as = (uid: string | null): Firestore => firestoreAs(testEnv(), uid);

async function seed(fn: (db: Firestore) => Promise<void>) {
  await testEnv().withSecurityRulesDisabled(async (ctx) => {
    await fn(ctx.firestore() as unknown as Firestore);
  });
}

it("keeps the auth email limits private and server-writable only", async () => {
  const paths = ["_authEmailLimits/reset", `_authEmailLimits/reset/accounts/${OWNER}`];
  await seed(async (db) => {
    for (const path of paths) {
      await setDoc(doc(db, path), { used: 1 });
    }
  });
  for (const uid of [null, OWNER, ADMIN]) {
    for (const path of paths) {
      const ref = doc(as(uid), path);
      await assertFails(getDoc(ref));
      await assertFails(setDoc(ref, { used: 0 }));
    }
  }
});

describe("homepage curation", () => {
  it("exposes only the site identity document and prevents all client edits", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "_meta", "site"), { caderninUid: OWNER });
      await setDoc(doc(db, "_meta", "schema"), { version: "demo" });
    });
    const snap = await assertSucceeds(getDoc(doc(as(null), "_meta", "site")));
    expect(snap.data()).toEqual({ caderninUid: OWNER });
    await assertFails(getDocs(collection(as(null), "_meta")));
    await assertFails(getDoc(doc(as(null), "_meta", "schema")));
    await assertFails(getDoc(doc(as(OWNER), "_meta", "schema")));
    for (const uid of [null, OWNER, ADMIN]) {
      const ref = doc(as(uid), "_meta", "site");
      await assertFails(setDoc(ref, { caderninUid: ADMIN }));
      await assertFails(deleteDoc(ref));
    }
  });

  it("allows anonymous configuration reads but no direct writes or listing", async () => {
    await seed((db) => setDoc(doc(db, "siteSettings", "featuredSongbooks"), {
      songbookIds: ["public"],
    }));
    const settings = (uid: string | null) => doc(as(uid), "siteSettings", "featuredSongbooks");
    const snap = await assertSucceeds(getDoc(settings(null)));
    expect(snap.data()).toEqual({ songbookIds: ["public"] });
    await assertFails(getDocs(collection(as(null), "siteSettings")));
    for (const uid of [null, OWNER, ADMIN, "site-owner"]) {
      await assertFails(setDoc(settings(uid), { songbookIds: [] }));
    }
  });

  it("authorizes each carousel read independently of stale saved IDs", async () => {
    await seedProject(testEnv());
    await seed(async (db) => {
      for (const id of ["public", "draft", "deleted"]) {
        await setDoc(doc(db, "songbooks", id), {
          projectId: PROJECT,
          isPublished: id !== "draft",
          deletedAt: id === "deleted" ? new Date() : null,
        });
      }
    });
    const readBook = (uid: string | null, id: string) =>
      getDoc(doc(as(uid), "songbooks", id));
    await assertSucceeds(readBook(null, "public"));
    await assertFails(readBook(null, "draft"));
    await assertFails(readBook(null, "deleted"));
    await assertSucceeds(readBook(OWNER, "draft"));
  });
});

describe("users", () => {
  it("lets a user read and write their own doc", async () => {
    const ref = doc(as(EDITOR), "users", EDITOR);
    await assertSucceeds(setDoc(ref, { displayName: "E", email: "e@x.com" }));
    await assertSucceeds(getDoc(ref));
  });

  it("denies reading another user's doc", async () => {
    await assertFails(getDoc(doc(as(EDITOR), "users", OWNER)));
  });

  it("denies querying users by email (lookups run in inviteProjectMember)", async () => {
    await seed((db) =>
      setDoc(doc(db, "users", OUTSIDER), {
        displayName: "O",
        email: "o@x.com",
      }),
    );
    await assertFails(
      getDocs(
        query(collection(as(ADMIN), "users"), where("email", "==", "o@x.com")),
      ),
    );
  });
});

describe("projects", () => {
  const newProject = (owner: string) => ({
    title: "Novo",
    slug: "novo",
    memberIds: [owner],
    deletedAt: null,
  });
  const ownerDoc = (uid: string) => ({
    uid,
    role: "owner",
    displayName: uid,
    addedBy: uid,
  });

  it("is world-readable", async () => {
    await seedProject(testEnv());
    await assertSucceeds(getDoc(doc(as(null), "projects", PROJECT)));
  });

  it("lets a user create a project with their owner doc in one batch", async () => {
    const db = as(OUTSIDER);
    const batch = writeBatch(db);
    batch.set(doc(db, "projects", "novo"), newProject(OUTSIDER));
    batch.set(
      doc(db, "projects", "novo", "members", OUTSIDER),
      ownerDoc(OUTSIDER),
    );
    await assertSucceeds(batch.commit());
  });

  it("denies creating a project for someone else", async () => {
    const db = as(OUTSIDER);
    await assertFails(setDoc(doc(db, "projects", "novo"), newProject(OWNER)));
  });

  it("denies creating a project with the legacy members map", async () => {
    await assertFails(
      setDoc(doc(as(OUTSIDER), "projects", "novo"), {
        ...newProject(OUTSIDER),
        members: { [OUTSIDER]: "owner" },
      }),
    );
  });

  it("denies reserved project IDs", async () => {
    for (const projectId of ["projetos", "partituras", "admin", "apoie", "browser-score", "2026"]) {
      const db = as(OUTSIDER);
      const batch = writeBatch(db);
      batch.set(doc(db, "projects", projectId), {
        ...newProject(OUTSIDER),
        slug: projectId,
      });
      batch.set(
        doc(db, "projects", projectId, "members", OUTSIDER),
        ownerDoc(OUTSIDER),
      );
      await assertFails(batch.commit());
    }
  });

  it("denies claiming ownership of an existing project", async () => {
    await seedProject(testEnv());
    await assertFails(
      setDoc(
        doc(as(OUTSIDER), "projects", PROJECT, "members", OUTSIDER),
        ownerDoc(OUTSIDER),
      ),
    );
  });

  it("ignores the legacy members map", async () => {
    await seed((db) =>
      setDoc(doc(db, "projects", PROJECT), {
        title: "Acervo",
        slug: PROJECT,
        memberIds: [OUTSIDER],
        members: { [OUTSIDER]: "owner" },
      }),
    );
    await assertFails(
      updateDoc(doc(as(OUTSIDER), "projects", PROJECT), { title: "Outro" }),
    );
  });

  it("lets an editor change the title only", async () => {
    await seedProject(testEnv());
    const ref = doc(as(EDITOR), "projects", PROJECT);
    await assertSucceeds(updateDoc(ref, { title: "Outro" }));
    await assertFails(updateDoc(ref, { memberIds: arrayUnion(OUTSIDER) }));
  });

  it("denies a reviewer changing the title", async () => {
    await seedProject(testEnv());
    await assertFails(
      updateDoc(doc(as(REVIEWER), "projects", PROJECT), { title: "Outro" }),
    );
  });

  it("lets an admin maintain memberIds", async () => {
    await seedProject(testEnv());
    await assertSucceeds(
      updateDoc(doc(as(ADMIN), "projects", PROJECT), {
        memberIds: arrayRemove(REVIEWER),
      }),
    );
  });

  it("denies a non-member adding themselves to memberIds", async () => {
    await seedProject(testEnv());
    await assertFails(
      updateDoc(doc(as(OUTSIDER), "projects", PROJECT), {
        memberIds: arrayUnion(OUTSIDER),
      }),
    );
  });

  it("denies everyone hard-deleting the project", async () => {
    await seedProject(testEnv());
    await assertFails(deleteDoc(doc(as(OWNER), "projects", PROJECT)));
    await assertFails(deleteDoc(doc(as(ADMIN), "projects", PROJECT)));
  });

  it("lets only the owner soft-delete the project", async () => {
    await seedProject(testEnv());
    const deleted = { deletedAt: serverTimestamp() };
    await assertFails(updateDoc(doc(as(ADMIN), "projects", PROJECT), deleted));
    await assertSucceeds(
      updateDoc(doc(as(OWNER), "projects", PROJECT), deleted),
    );
  });

  it("tolerates projects created before deletedAt existed", async () => {
    await seedProject(testEnv());
    await seed((db) =>
      updateDoc(doc(db, "projects", PROJECT), { deletedAt: deleteField() }),
    );
    await assertSucceeds(
      updateDoc(doc(as(EDITOR), "projects", PROJECT), { title: "Outro" }),
    );
  });
});

describe("a soft-deleted project", () => {
  async function seedDeleted() {
    await seedProject(testEnv());
    await seed((db) =>
      updateDoc(doc(db, "projects", PROJECT), { deletedAt: new Date() }),
    );
  }

  it("stays readable, as do its scores", async () => {
    await seedDeleted();
    await assertSucceeds(getDoc(doc(as(null), "projects", PROJECT)));
    await assertSucceeds(getDoc(doc(as(null), "scores", SCORE)));
  });

  it("can't be restored or renamed, even by its owner", async () => {
    await seedDeleted();
    const ref = doc(as(OWNER), "projects", PROJECT);
    await assertFails(updateDoc(ref, { deletedAt: null }));
    await assertFails(updateDoc(ref, { title: "Outro" }));
  });

  it("takes every write away from its members", async () => {
    await seedDeleted();
    await assertFails(
      setDoc(doc(as(EDITOR), "scores", "acervo-nova"), {
        projectId: PROJECT,
        uploadedBy: EDITOR,
        latestRevisionId: "",
        title: "x",
        composer: "",
        sub: "",
        tags: [],
        published: null,
        deletedAt: null,
      }),
    );
    await assertFails(
      updateDoc(doc(as(ADMIN), "scores", SCORE), {
        metadataOverride: { title: "x" },
      }),
    );
    await assertFails(
      updateDoc(doc(as(OWNER), "projects", PROJECT, "members", EDITOR), {
        role: "reviewer",
      }),
    );
  });

  it("can't be joined through a pending invitation", async () => {
    await seedDeleted();
    await seed((db) =>
      setDoc(doc(db, "projects", PROJECT, "invitations", OUTSIDER), {
        fromUserId: ADMIN,
        toUserId: OUTSIDER,
        projectId: PROJECT,
        role: "editor",
        accepted: null,
        deletedAt: null,
      }),
    );
    const db = as(OUTSIDER);
    const batch = writeBatch(db);
    batch.update(doc(db, "projects", PROJECT, "invitations", OUTSIDER), {
      accepted: true,
      deletedAt: serverTimestamp(),
    });
    batch.set(doc(db, "projects", PROJECT, "members", OUTSIDER), {
      uid: OUTSIDER,
      role: "editor",
      displayName: OUTSIDER,
      addedBy: ADMIN,
    });
    batch.update(doc(db, "projects", PROJECT), {
      memberIds: arrayUnion(OUTSIDER),
    });
    await assertFails(batch.commit());
  });
});

describe("members", () => {
  const member = (uid: string, role: string) => ({
    uid,
    role,
    displayName: uid,
    addedBy: OWNER,
  });
  const ref = (db: Firestore, uid: string) =>
    doc(db, "projects", PROJECT, "members", uid);

  it("is world-readable", async () => {
    await seedProject(testEnv());
    await assertSucceeds(getDoc(ref(as(null), EDITOR)));
  });

  it("lets an admin add editors and reviewers only", async () => {
    await seedProject(testEnv());
    await assertSucceeds(
      setDoc(ref(as(ADMIN), OUTSIDER), member(OUTSIDER, "editor")),
    );
    await assertFails(setDoc(ref(as(ADMIN), "x"), member("x", "admin")));
    await assertFails(setDoc(ref(as(ADMIN), "y"), member("y", "owner")));
  });

  it("lets an admin move people between editor and reviewer only", async () => {
    await seedProject(testEnv());
    await assertSucceeds(
      updateDoc(ref(as(ADMIN), EDITOR), { role: "reviewer" }),
    );
    await assertFails(updateDoc(ref(as(ADMIN), REVIEWER), { role: "admin" }));
    await assertFails(updateDoc(ref(as(ADMIN), OWNER), { role: "editor" }));
  });

  it("denies an admin removing anyone", async () => {
    await seedProject(testEnv());
    await assertFails(deleteDoc(ref(as(ADMIN), REVIEWER)));
  });

  it("lets the owner grant admin and remove members", async () => {
    await seedProject(testEnv());
    await assertSucceeds(updateDoc(ref(as(OWNER), EDITOR), { role: "admin" }));
    await assertSucceeds(deleteDoc(ref(as(OWNER), REVIEWER)));
  });

  it("never allows a second owner", async () => {
    await seedProject(testEnv());
    await assertFails(updateDoc(ref(as(OWNER), ADMIN), { role: "owner" }));
    await assertFails(
      setDoc(ref(as(OWNER), OUTSIDER), member(OUTSIDER, "owner")),
    );
  });

  it("denies the owner demoting or removing themselves", async () => {
    await seedProject(testEnv());
    await assertFails(updateDoc(ref(as(OWNER), OWNER), { role: "admin" }));
    await assertFails(deleteDoc(ref(as(OWNER), OWNER)));
  });

  it("denies editors managing members", async () => {
    await seedProject(testEnv());
    await assertFails(
      setDoc(ref(as(EDITOR), OUTSIDER), member(OUTSIDER, "reviewer")),
    );
    await assertFails(updateDoc(ref(as(EDITOR), REVIEWER), { role: "editor" }));
  });

  it("denies changing anything but the role", async () => {
    await seedProject(testEnv());
    await assertFails(updateDoc(ref(as(OWNER), EDITOR), { uid: OUTSIDER }));
  });
});

const META = { title: "Olha pro céu", composer: "C", sub: "S", tags: [] };

describe("scores", () => {
  const newScore = (uploadedBy = EDITOR) => ({
    projectId: PROJECT,
    uploadedBy,
    latestRevisionId: "",
    ...META,
    cachedMetadata: META,
    published: null,
    deletedAt: null,
  });
  const ref = (db: Firestore, id = SCORE) => doc(db, "scores", id);

  it("is world-readable", async () => {
    await seedProject(testEnv());
    await assertSucceeds(getDoc(ref(as(null))));
  });

  it("lets an editor create an empty score as its uploader", async () => {
    await seedProject(testEnv());
    await assertSucceeds(setDoc(ref(as(EDITOR), "acervo-nova"), newScore()));
  });

  it("denies creating a score for someone else, with revisions or published", async () => {
    await seedProject(testEnv());
    const db = as(EDITOR);
    await assertFails(setDoc(ref(db, "acervo-nova"), newScore(OWNER)));
    await assertFails(
      setDoc(ref(db, "acervo-nova"), { ...newScore(), latestRevisionId: "1" }),
    );
    await assertFails(
      setDoc(ref(db, "acervo-nova"), {
        ...newScore(),
        published: { revisionId: "1", songbookIds: [] },
      }),
    );
  });

  it("denies a reviewer or outsider creating a score", async () => {
    await seedProject(testEnv());
    await assertFails(setDoc(ref(as(REVIEWER), "acervo-nova"), newScore()));
    await assertFails(setDoc(ref(as(OUTSIDER), "acervo-nova"), newScore()));
  });

  it("denies an editor editing metadata or the pointer directly", async () => {
    await seedProject(testEnv());
    await assertFails(updateDoc(ref(as(EDITOR)), { title: "Outro" }));
    await assertFails(updateDoc(ref(as(EDITOR)), { latestRevisionId: "2" }));
  });

  it("lets an admin set metadataOverride, but not an editor", async () => {
    await seedProject(testEnv());
    const override = { metadataOverride: { composer: "Fixed" } };
    await assertSucceeds(updateDoc(ref(as(ADMIN)), override));
    await assertFails(updateDoc(ref(as(EDITOR)), override));
  });

  it("lets the creator abandon a score only while it has no revision", async () => {
    await seedProject(testEnv());
    await seed((db) => setDoc(ref(db, "acervo-nova"), newScore()));
    await assertFails(
      updateDoc(ref(as(REVIEWER), "acervo-nova"), {
        deletedAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(
      updateDoc(ref(as(EDITOR), "acervo-nova"), {
        deletedAt: serverTimestamp(),
      }),
    );
    // SCORE already has a revision.
    await assertFails(
      updateDoc(ref(as(EDITOR)), { deletedAt: serverTimestamp() }),
    );
  });

  it("lets the owner soft-delete a score", async () => {
    await seedProject(testEnv());
    await assertSucceeds(
      updateDoc(ref(as(OWNER)), { deletedAt: serverTimestamp() }),
    );
  });

  it("denies writing the published marker", async () => {
    await seedProject(testEnv());
    await assertFails(
      updateDoc(ref(as(OWNER)), {
        published: { revisionId: "1", songbookIds: [] },
      }),
    );
  });

  describe("direct publish (task 027)", () => {
    const seedRevision = () => seed((db) =>
      setDoc(doc(db, "scores", SCORE, "scoreRevisions", "1"), { revisionNumber: 1 }));
    const publish = (revisionId = "1") => ({
      directPublish: { revisionId, publishedAt: serverTimestamp() },
    });

    it("lets admins publish an existing version and withdraw it", async () => {
      await seedProject(testEnv());
      await seedRevision();
      for (const uid of [EDITOR, REVIEWER, OUTSIDER, null]) {
        await assertFails(updateDoc(ref(as(uid)), publish()));
      }
      await assertSucceeds(updateDoc(ref(as(ADMIN)), publish()));
      await assertFails(updateDoc(ref(as(EDITOR)), { directPublish: null }));
      await assertSucceeds(updateDoc(ref(as(ADMIN)), { directPublish: null }));
      await assertSucceeds(updateDoc(ref(as(OWNER)), publish()));
      await assertSucceeds(updateDoc(ref(as(OWNER)), { directPublish: null }));
    });

    it("denies admins publishing in a deleted project", async () => {
      await seedProject(testEnv());
      await seedRevision();
      await seed((db) => updateDoc(doc(db, "projects", PROJECT), { deletedAt: new Date() }));
      await assertFails(updateDoc(ref(as(ADMIN)), publish()));
      await assertFails(updateDoc(ref(as(OWNER)), publish()));
    });

    it("denies a missing version, a client time or extra fields", async () => {
      await seedProject(testEnv());
      await seedRevision();
      const db = as(OWNER);
      await assertFails(updateDoc(ref(db), publish("2")));
      await assertFails(updateDoc(ref(db), {
        directPublish: { revisionId: "1", publishedAt: new Date(0) },
      }));
      await assertFails(updateDoc(ref(db), {
        directPublish: { revisionId: "1", publishedAt: serverTimestamp(), songbookIds: [] },
      }));
      await assertFails(updateDoc(ref(db), { ...publish(), title: "Outro" }));
    });

    it("denies publishing a deleted score or creating a published one", async () => {
      await seedProject(testEnv());
      await seedRevision();
      await seed((db) => updateDoc(doc(db, "scores", SCORE), { deletedAt: new Date() }));
      await assertFails(updateDoc(ref(as(OWNER)), publish()));
      await assertFails(setDoc(ref(as(OWNER), "acervo-nova"), {
        ...newScore(OWNER),
        directPublish: { revisionId: "1", publishedAt: serverTimestamp() },
      }));
    });
  });

  it("denies everyone hard-deleting a score", async () => {
    await seedProject(testEnv());
    await assertFails(deleteDoc(ref(as(OWNER))));
    await assertFails(deleteDoc(ref(as(ADMIN))));
  });
});

describe("score revisions", () => {
  // SCORE's latest revision is "1" (seedProject).
  const revision = (prevRevisionId: string | null, uploadedBy = EDITOR) => ({
    revisionNumber: 2,
    uploadedBy,
    prevRevisionId,
    slug: "olha-pro-ceu-20261008T140509",
    metadata: META,
    origin: { type: "upload" },
  });
  const newRef = (db: Firestore, id = "2", scoreId = SCORE) =>
    doc(db, "scores", scoreId, "scoreRevisions", id);
  const legacyRef = (db: Firestore, id: string, scoreId = SCORE) =>
    doc(db, "scores", scoreId, "revisions", id);

  async function seedLatest() {
    await seedProject(testEnv());
    await seed(async (db) => {
      await setDoc(newRef(db, "1"), { ...revision(null), revisionNumber: 1 });
      await setDoc(legacyRef(db, "1"), {
        ...revision(null),
        revisionNumber: 1,
        isLatest: true,
      });
    });
  }

  /** The writes commitScoreRevision makes in its transaction. */
  function commitBatch(
    db: Firestore,
    data: ReturnType<typeof revision>,
    { id = "2", scoreId = SCORE, prev = "1" as string | null } = {},
  ) {
    const batch = writeBatch(db);
    batch.set(newRef(db, id, scoreId), data);
    batch.set(legacyRef(db, id, scoreId), { ...data, isLatest: true });
    if (prev) {
      batch.update(legacyRef(db, prev, scoreId), { isLatest: false });
    }
    batch.update(doc(db, "scores", scoreId), {
      latestRevisionId: id,
      cachedMetadata: META,
      ...META,
    });
    return batch;
  }

  it("is world-readable, including the legacy collection-group query", async () => {
    await seedLatest();
    await assertSucceeds(getDoc(newRef(as(null), "1")));
    await assertSucceeds(
      getDocs(
        query(
          collectionGroup(as(null), "revisions"),
          where("isLatest", "==", true),
        ),
      ),
    );
  });

  it("lets an editor append a revision to the chain", async () => {
    await seedLatest();
    await assertSucceeds(commitBatch(as(EDITOR), revision("1")).commit());
  });

  it("keeps the arranger in cachedMetadata only, like commitScoreRevision", async () => {
    await seedLatest();
    const withArranger = { ...META, arranger: "Ana" };
    const commit = (topLevel: Record<string, unknown>) => {
      const db = as(EDITOR);
      const data = { ...revision("1"), metadata: withArranger };
      const batch = writeBatch(db);
      batch.set(newRef(db, "2"), data);
      batch.set(legacyRef(db, "2"), { ...data, isLatest: true });
      batch.update(legacyRef(db, "1"), { isLatest: false });
      batch.update(doc(db, "scores", SCORE), {
        latestRevisionId: "2",
        cachedMetadata: withArranger,
        ...topLevel,
      });
      return batch.commit();
    };
    // The legacy top-level copy takes no new fields.
    await assertFails(commit(withArranger));
    await assertSucceeds(commit(META));
  });

  it("lets an editor add the first revision of a new score", async () => {
    await seedProject(testEnv());
    await seed((db) =>
      setDoc(doc(db, "scores", "acervo-nova"), {
        projectId: PROJECT,
        uploadedBy: EDITOR,
        latestRevisionId: "",
      }),
    );
    await assertSucceeds(
      commitBatch(as(EDITOR), revision(null), {
        id: "1",
        scoreId: "acervo-nova",
        prev: null,
      }).commit(),
    );
  });

  it("denies forking or skipping the chain", async () => {
    await seedLatest();
    await assertFails(commitBatch(as(EDITOR), revision(null)).commit());
    await assertFails(commitBatch(as(EDITOR), revision("0")).commit());
  });

  it("denies a revision that doesn't become the latest", async () => {
    await seedLatest();
    await assertFails(setDoc(newRef(as(EDITOR)), revision("1")));
  });

  it("denies a reviewer, or an editor posing as another uploader", async () => {
    await seedLatest();
    await assertFails(
      commitBatch(as(REVIEWER), revision("1", REVIEWER)).commit(),
    );
    await assertFails(commitBatch(as(EDITOR), revision("1", OWNER)).commit());
  });

  it("denies everyone updating or deleting a revision", async () => {
    await seedLatest();
    await assertFails(updateDoc(newRef(as(OWNER), "1"), { notes: "x" }));
    await assertFails(deleteDoc(newRef(as(OWNER), "1")));
  });

  it("lets an editor flip only isLatest on a legacy revision", async () => {
    await seedLatest();
    await assertSucceeds(
      updateDoc(legacyRef(as(EDITOR), "1"), { isLatest: false }),
    );
    await assertFails(
      updateDoc(legacyRef(as(EDITOR), "1"), { uploadedBy: OUTSIDER }),
    );
  });
});

describe("songbooks", () => {
  const SB = `${PROJECT}~carnaval-2026`;
  const content = (pins: Record<string, string> = { [SCORE]: "1" }) => ({
    entries: [{ type: "score", scoreId: SCORE, order: 0, index: 1 }],
    pins,
    covers: {},
  });
  const container = (currentRevisionId = "r1", isPublished = false) => ({
    title: "Carnaval 2026",
    projectId: PROJECT,
    slug: "carnaval-2026",
    currentRevisionId,
    isPublished,
    deletedAt: null,
  });
  const revision = (
    revisionNumber: number,
    prevRevisionId: string | null,
    createdBy = ADMIN,
    pins?: Record<string, string>,
  ) => ({
    ...content(pins),
    revisionNumber,
    prevRevisionId,
    createdBy,
    note: "",
  });
  const sbRef = (db: Firestore, id = SB) => doc(db, "songbooks", id);
  const revRef = (db: Firestore, rev: string) =>
    doc(db, "songbooks", SB, "songbookRevisions", rev);

  async function seedSongbook(isPublished = false) {
    await seedProject(testEnv());
    await seed(async (db) => {
      await setDoc(sbRef(db), container("r1", isPublished));
      await setDoc(revRef(db, "r1"), revision(1, null));
    });
  }

  /** What createSongbook commits. */
  function createBatch(db: Firestore, id = SB, slug = "carnaval-2026") {
    const batch = writeBatch(db);
    batch.set(sbRef(db, id), { ...container(), slug });
    batch.set(
      doc(db, "songbooks", id, "songbookRevisions", "r1"),
      revision(1, null),
    );
    return batch;
  }

  /** What createSongbookRevision commits. */
  function reviseBatch(
    db: Firestore,
    data: ReturnType<typeof revision> & { print?: unknown; fingeringBaseRevisionId?: string | null },
    rev = "r2",
    extra = {},
  ) {
    const batch = writeBatch(db);
    batch.set(revRef(db, rev), data);
    batch.update(sbRef(db), { currentRevisionId: rev, ...extra });
    return batch;
  }

  it("lets an admin create a songbook with its first revision", async () => {
    await seedProject(testEnv());
    await assertSucceeds(createBatch(as(ADMIN)).commit());
  });

  it("denies an editor creating a songbook", async () => {
    await seedProject(testEnv());
    const db = as(EDITOR);
    const batch = writeBatch(db);
    batch.set(sbRef(db), container());
    batch.set(revRef(db, "r1"), revision(1, null, EDITOR));
    await assertFails(batch.commit());
  });

  it("denies an id that doesn't match project and slug", async () => {
    await seedProject(testEnv());
    await assertFails(createBatch(as(ADMIN), `${PROJECT}~outro`).commit());
  });

  it("denies a reserved songbook slug", async () => {
    await seedProject(testEnv());
    for (const slug of ["config", "enviar"]) {
      await assertFails(
        createBatch(as(ADMIN), `${PROJECT}~${slug}`, slug).commit(),
      );
    }
  });

  it("denies creating a published songbook", async () => {
    await seedProject(testEnv());
    const db = as(ADMIN);
    const batch = writeBatch(db);
    batch.set(sbRef(db), container("r1", true));
    batch.set(revRef(db, "r1"), revision(1, null));
    await assertFails(batch.commit());
  });

  it("lets an admin revise anything on top of the current revision", async () => {
    await seedSongbook();
    const changed = { ...revision(2, "r1"), entries: [] };
    await assertSucceeds(reviseBatch(as(ADMIN), changed).commit());
  });

  it("only lets admins set the conversion base to the current revision, and preserves it on later saves", async () => {
    await seedSongbook(true);
    const freeze = { publication: { revisionId: "r1", revisionNumber: 1 } };
    await assertFails(reviseBatch(as(EDITOR), {
      ...revision(2, "r1", EDITOR), fingeringBaseRevisionId: null,
    }, "r2", freeze).commit());
    await assertFails(reviseBatch(as(EDITOR), {
      ...revision(2, "r1", EDITOR), fingeringBaseRevisionId: "r1",
    }, "r2", freeze).commit());
    await assertFails(reviseBatch(as(ADMIN), {
      ...revision(2, "r1"), fingeringBaseRevisionId: "unrelated",
    }, "r2", freeze).commit());
    await assertSucceeds(reviseBatch(as(ADMIN), {
      ...revision(2, "r1"), fingeringBaseRevisionId: "r1",
    }, "r2", freeze).commit());
    await assertSucceeds(getDoc(revRef(as(null), "r1")));
    await assertFails(getDoc(revRef(as(null), "r2")));
    await assertFails(reviseBatch(as(ADMIN), {
      ...revision(3, "r2"), fingeringBaseRevisionId: "r2",
    }, "r3").commit());
    await assertFails(reviseBatch(as(EDITOR), revision(3, "r2", EDITOR), "r3").commit());
    await assertSucceeds(reviseBatch(as(EDITOR), {
      ...revision(3, "r2", EDITOR, { [SCORE]: "2" }), fingeringBaseRevisionId: "r1",
    }, "r3").commit());
  });

  it("lets an editor re-pin, and nothing else", async () => {
    await seedSongbook();
    await assertSucceeds(
      reviseBatch(
        as(EDITOR),
        revision(2, "r1", EDITOR, { [SCORE]: "2" }),
      ).commit(),
    );
  });

  it("freezes a legacy publication on its first edit without granting editors publication rights", async () => {
    await seedSongbook(true);
    const db = as(EDITOR);
    const next = revision(2, "r1", EDITOR);
    const publication = { revisionId: "r1", revisionNumber: 1 };
    await assertFails(reviseBatch(db, next).commit());
    await assertFails(reviseBatch(db, next, "r2", { isPublished: false }).commit());
    await assertFails(reviseBatch(db, next, "r2", { publication: { ...publication, revisionId: "r2" } }).commit());
    await assertFails(reviseBatch(db, next, "r2", { publication: { ...publication, urls: {} } }).commit());
    await assertSucceeds(reviseBatch(db, next, "r2", { publication }).commit());
    await assertSucceeds(getDoc(revRef(as(null), "r1")));
    await assertFails(getDoc(revRef(as(null), "r2")));
    await assertSucceeds(getDoc(revRef(as(REVIEWER), "r2")));
    await assertFails(updateDoc(sbRef(db), { currentRevisionId: "r1" }));
  });

  it("keeps the reader and PDF links on v1 until an admin publishes v3", async () => {
    await seedSongbook();
    const publish = (n: number) => ({
      isPublished: true,
      publication: { revisionId: `r${n}`, revisionNumber: n, urls: { flauta: `https://example.com/${n}.pdf` } },
    });
    const owner = sbRef(as(OWNER));
    await assertSucceeds(updateDoc(owner, publish(1)));
    await assertSucceeds(reviseBatch(as(ADMIN), revision(2, "r1")).commit());
    await assertFails(reviseBatch(as(ADMIN), revision(3, "r2"), "r3", publish(3)).commit());
    await assertSucceeds(reviseBatch(as(EDITOR), revision(3, "r2", EDITOR), "r3").commit());
    expect((await getDoc(sbRef(as(null)))).get("publication")).toEqual(publish(1).publication);
    await assertSucceeds(getDoc(revRef(as(null), "r1")));
    await assertFails(getDoc(revRef(as(null), "r3")));
    await assertFails(updateDoc(sbRef(as(EDITOR)), publish(3)));
    await assertFails(updateDoc(sbRef(as(ADMIN)), publish(2)));
    await assertSucceeds(updateDoc(sbRef(as(ADMIN)), publish(3)));
    await assertFails(getDoc(revRef(as(null), "r1")));
    await assertSucceeds(getDoc(revRef(as(null), "r3")));
  });

  it("denies an editor changing entries", async () => {
    await seedSongbook();
    await assertFails(
      reviseBatch(as(EDITOR), {
        ...revision(2, "r1", EDITOR),
        entries: [],
      }).commit(),
    );
  });

  it("lets an admin change the print settings", async () => {
    await seedSongbook();
    await assertSucceeds(reviseBatch(as(ADMIN), {
      ...revision(2, "r1"),
      print: { fallbacks: ["tuba"], backSheetPageNumber: true, antiAssedioPages: false },
    }).commit());
  });

  it("denies an editor changing the print settings", async () => {
    await seedSongbook();
    await assertFails(reviseBatch(as(EDITOR), {
      ...revision(2, "r1", EDITOR, { [SCORE]: "2" }),
      print: { fallbacks: [], backSheetPageNumber: true, antiAssedioPages: false },
    }).commit());
  });

  it("lets an editor re-pin when it carries the print settings over", async () => {
    const print = { fallbacks: ["tuba"], backSheetPageNumber: true, antiAssedioPages: false };
    await seedSongbook();
    await seed(async (db) => {
      await setDoc(revRef(db, "r2"), { ...revision(2, "r1"), print });
      await updateDoc(sbRef(db), { currentRevisionId: "r2" });
    });
    await assertSucceeds(reviseBatch(as(EDITOR), {
      ...revision(3, "r2", EDITOR, { [SCORE]: "2" }), print,
    }, "r3").commit());
    // Dropping them is a change too.
    await assertFails(reviseBatch(as(EDITOR), revision(3, "r2", EDITOR, { [SCORE]: "2" }), "r3").commit());
  });

  it("denies building on anything but the current revision", async () => {
    await seedSongbook();
    await seed(async (db) => {
      await setDoc(revRef(db, "r2"), revision(2, "r1"));
      await updateDoc(sbRef(db), { currentRevisionId: "r2" });
    });
    // An editor naming r1 as predecessor would roll back r2's entries.
    await assertFails(
      reviseBatch(as(EDITOR), revision(3, "r1", EDITOR), "r3").commit(),
    );
    await assertFails(reviseBatch(as(ADMIN), revision(3, "r1"), "r3").commit());
  });

  it("denies a revision that doesn't become current, or a reviewer's", async () => {
    await seedSongbook();
    await assertFails(setDoc(revRef(as(ADMIN), "r2"), revision(2, "r1")));
    await assertFails(
      reviseBatch(as(REVIEWER), revision(2, "r1", REVIEWER)).commit(),
    );
  });

  it("makes revisions immutable", async () => {
    await seedSongbook();
    await assertFails(updateDoc(revRef(as(OWNER), "r1"), { note: "x" }));
    await assertFails(deleteDoc(revRef(as(OWNER), "r1")));
  });

  it("restricts an unpublished songbook and its revisions to members", async () => {
    await seedSongbook(false);
    await assertFails(getDoc(sbRef(as(OUTSIDER))));
    await assertFails(getDoc(revRef(as(OUTSIDER), "r1")));
    await assertSucceeds(getDoc(sbRef(as(REVIEWER))));
    await assertSucceeds(getDoc(revRef(as(REVIEWER), "r1")));
  });

  it("shows non-members only the current revision of a published songbook", async () => {
    await seedSongbook(true);
    await seed(async (db) => {
      await setDoc(revRef(db, "r2"), revision(2, "r1"));
      await updateDoc(sbRef(db), { currentRevisionId: "r2" });
    });
    await assertSucceeds(getDoc(sbRef(as(null))));
    await assertSucceeds(getDoc(revRef(as(null), "r2")));
    await assertFails(getDoc(revRef(as(null), "r1")));
  });

  it("lets non-members list published songbooks only", async () => {
    await seedSongbook(true);
    const list = (db: Firestore, publishedOnly: boolean) =>
      getDocs(
        query(
          collection(db, "songbooks"),
          where("projectId", "==", PROJECT),
          where("deletedAt", "==", null),
          ...(publishedOnly ? [where("isPublished", "==", true)] : []),
        ),
      );
    await assertSucceeds(list(as(null), true));
    await assertFails(list(as(null), false));
    await assertSucceeds(list(as(REVIEWER), false));
  });

  it("lets admins publish, unpublish and rename, and only the owner delete", async () => {
    await seedSongbook();
    const publication = { revisionId: "r1", revisionNumber: 1, urls: { trompete: "https://example.com/trompete.pdf" } };
    const publish = { isPublished: true, publication };
    for (const uid of [EDITOR, REVIEWER, OUTSIDER, null]) {
      await assertFails(updateDoc(sbRef(as(uid)), publish));
      await assertFails(updateDoc(sbRef(as(uid)), { title: "Outro" }));
    }
    await assertFails(updateDoc(sbRef(as(ADMIN)), { isPublished: true }));
    await assertFails(updateDoc(sbRef(as(ADMIN)), { ...publish, publication: { ...publication, revisionId: "old" } }));
    await assertFails(updateDoc(sbRef(as(ADMIN)), { ...publish, publication: { ...publication, revisionNumber: 2 } }));
    await assertFails(updateDoc(sbRef(as(ADMIN)), { ...publish, publication: { ...publication, urls: {} } }));
    await assertFails(updateDoc(sbRef(as(ADMIN)), { ...publish, title: "Outro" }));
    await assertSucceeds(updateDoc(sbRef(as(ADMIN)), publish));
    await assertSucceeds(getDoc(sbRef(as(null))));
    await assertFails(updateDoc(sbRef(as(EDITOR)), { isPublished: false }));
    await assertSucceeds(updateDoc(sbRef(as(ADMIN)), { isPublished: false }));
    await assertFails(getDoc(sbRef(as(null))));
    expect((await getDoc(sbRef(as(REVIEWER)))).get("publication")).toEqual(publication);
    await assertSucceeds(updateDoc(sbRef(as(OWNER)), publish));
    await assertSucceeds(updateDoc(sbRef(as(OWNER)), { isPublished: false }));
    await assertSucceeds(updateDoc(sbRef(as(ADMIN)), { title: "Outro" }));
    await assertSucceeds(updateDoc(sbRef(as(OWNER)), { title: "Mais outro" }));
    await assertFails(updateDoc(sbRef(as(OWNER)), { slug: "outro" }));
    await assertFails(updateDoc(sbRef(as(ADMIN)), { slug: "outro" }));
    await assertFails(updateDoc(sbRef(as(ADMIN)), { deletedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(sbRef(as(OWNER)), { deletedAt: serverTimestamp() }));
    await assertFails(updateDoc(sbRef(as(ADMIN)), publish));
    await assertFails(deleteDoc(sbRef(as(OWNER))));
  });

  it("freezes publishing and renaming in a deleted project", async () => {
    await seedSongbook(true);
    await seed((db) => updateDoc(doc(db, "projects", PROJECT), { deletedAt: new Date() }));
    await assertFails(updateDoc(sbRef(as(ADMIN)), { isPublished: false }));
    await assertFails(updateDoc(sbRef(as(ADMIN)), { title: "Outro" }));
    await assertFails(updateDoc(sbRef(as(OWNER)), { isPublished: false }));
  });
});

describe("songbook-scoped review comments", () => {
  const SB = `${PROJECT}~carnaval-2026`;
  const OTHER = "outro";
  const FOREIGN_SCORE = "outro-samba";
  const threadRef = (db: Firestore, scoreId = SCORE, revisionId = "1", id = "c1") =>
    doc(db, "songbooks", SB, "scoreThreads", `${scoreId}_${revisionId}`, "comments", id);
  const comment = (authorId: string, extra: Record<string, unknown> = {}) => ({
    authorId,
    authorName: authorId,
    body: "Acorde errado no compasso 9",
    parentId: null,
    anchor: null,
    deletedAt: null,
    ...extra,
  });

  async function seedSongbookThread() {
    await seedProject(testEnv());
    await seed(async (db) => {
      await setDoc(doc(db, "songbooks", SB), {
        title: "Carnaval 2026",
        projectId: PROJECT,
        slug: "carnaval-2026",
        currentRevisionId: "r1",
        isPublished: false,
        deletedAt: null,
      });
      await setDoc(doc(db, "songbooks", SB, "songbookRevisions", "r1"), {
        entries: [{ type: "score", scoreId: SCORE, order: 0, index: 1 }],
        pins: { [SCORE]: "1" },
        covers: {},
        revisionNumber: 1,
        prevRevisionId: null,
        createdBy: OWNER,
        note: "",
      });
      // A score owned by a different project, to exercise foreign-score
      // review authorization — reviewing it never depends on membership
      // there, only on the songbook's own project (009).
      await setDoc(doc(db, "projects", OTHER), {
        title: "Outro bloco", slug: OTHER, memberIds: [], deletedAt: null,
      });
      await setDoc(doc(db, "scores", FOREIGN_SCORE), {
        title: "Samba", projectId: OTHER, uploadedBy: OUTSIDER,
        latestRevisionId: "1", deletedAt: null,
      });
    });
  }

  const seedRoot = () =>
    seed((db) => setDoc(threadRef(db), comment(REVIEWER)));

  it("lets any songbook project member comment on the pinned revision", async () => {
    await seedSongbookThread();
    await assertSucceeds(setDoc(threadRef(as(REVIEWER)), comment(REVIEWER)));
    await assertSucceeds(
      setDoc(threadRef(as(EDITOR), SCORE, "1", "c2"), comment(EDITOR)),
    );
  });

  it("denies outsiders and impersonation", async () => {
    await seedSongbookThread();
    await assertFails(setDoc(threadRef(as(OUTSIDER)), comment(OUTSIDER)));
    await assertFails(setDoc(threadRef(as(EDITOR)), comment(REVIEWER)));
  });

  it("authorizes a foreign score by the songbook's project, not the score's", async () => {
    await seedSongbookThread();
    // REVIEWER has no role on OTHER, yet reviews fine via the songbook.
    await assertSucceeds(
      setDoc(
        threadRef(as(REVIEWER), FOREIGN_SCORE, "1"),
        comment(REVIEWER),
      ),
    );
    // Mutating the foreign score itself is untouched by this rule and still
    // denied by the scores rules (unrelated to comments).
    await assertFails(
      updateDoc(doc(as(REVIEWER), "scores", FOREIGN_SCORE), {
        "metadataOverride.title": "x",
      }),
    );
  });

  it("isolates threads per songbook, even for the same score and revision", async () => {
    await seedSongbookThread();
    // A second songbook of the same project pinning the same score at the
    // same revision: same thread id, a different thread. Threads aren't
    // validated against a current pin (009) — access stays gated purely by
    // songbook membership, like songbookRevisions — so isolation rests on
    // the path itself: the two never alias each other.
    const SB2 = `${PROJECT}~outro-caderninho`;
    const sb2ThreadRef = (db: Firestore, id = "c1") =>
      doc(db, "songbooks", SB2, "scoreThreads", `${SCORE}_1`, "comments", id);
    await seed(async (db) => {
      await setDoc(doc(db, "songbooks", SB2), {
        title: "Outro caderninho", projectId: PROJECT, slug: "outro-caderninho",
        currentRevisionId: "r1", isPublished: false, deletedAt: null,
      });
      await setDoc(doc(db, "songbooks", SB2, "songbookRevisions", "r1"), {
        entries: [{ type: "score", scoreId: SCORE, order: 0, index: 1 }],
        pins: { [SCORE]: "1" },
        covers: {},
        revisionNumber: 1,
        prevRevisionId: null,
        createdBy: OWNER,
        note: "",
      });
    });
    await assertSucceeds(
      setDoc(threadRef(as(REVIEWER)), comment(REVIEWER, { body: "Do caderninho" })),
    );
    await assertSucceeds(
      setDoc(sb2ThreadRef(as(REVIEWER)), comment(REVIEWER, { body: "Do outro" })),
    );
    // Same thread and comment ids under two songbooks stay two docs:
    // writing one never reaches the other.
    expect((await getDoc(threadRef(as(REVIEWER)))).data()?.body)
      .toBe("Do caderninho");
    expect((await getDoc(sb2ThreadRef(as(REVIEWER)))).data()?.body)
      .toBe("Do outro");
  });

  it("allows replies to roots only, without an anchor", async () => {
    await seedSongbookThread();
    await seedRoot();
    await assertSucceeds(
      setDoc(
        threadRef(as(EDITOR), SCORE, "1", "r1"),
        comment(EDITOR, { parentId: "c1", anchor: null }),
      ),
    );
    await assertFails(
      setDoc(
        threadRef(as(EDITOR), SCORE, "1", "r2"),
        comment(EDITOR, { parentId: "missing", anchor: null }),
      ),
    );
  });

  it("restricts reading to songbook project members", async () => {
    await seedSongbookThread();
    await seedRoot();
    await assertSucceeds(getDoc(threadRef(as(REVIEWER))));
    await assertFails(getDoc(threadRef(as(OUTSIDER))));
    await assertFails(getDoc(threadRef(as(null))));
  });

  it("lets authors edit and soft-delete their own, and nobody else", async () => {
    await seedSongbookThread();
    await seedRoot();
    await assertSucceeds(
      updateDoc(threadRef(as(REVIEWER)), { body: "Acorde corrigido" }),
    );
    await assertSucceeds(
      updateDoc(threadRef(as(REVIEWER)), { deletedAt: serverTimestamp() }),
    );
    await assertFails(updateDoc(threadRef(as(OWNER)), { body: "x" }));
  });
});

describe("invitations", () => {
  const invitation = (role = "editor") => ({
    fromUserId: ADMIN,
    toUserId: OUTSIDER,
    projectId: PROJECT,
    role,
    accepted: null,
    projectTitle: "Acervo",
    fromDisplayName: ADMIN,
    toDisplayName: OUTSIDER,
    deletedAt: null,
  });
  const ref = (db: Firestore, uid = OUTSIDER) =>
    doc(db, "projects", PROJECT, "invitations", uid);
  const seedInvitation = (role = "editor") =>
    seed((db) => setDoc(ref(db), invitation(role)));

  /** The batch acceptUserProjectInvitation commits. */
  function acceptBatch(db: Firestore, role = "editor") {
    const batch = writeBatch(db);
    batch.update(ref(db), { accepted: true, deletedAt: serverTimestamp() });
    batch.set(doc(db, "projects", PROJECT, "members", OUTSIDER), {
      uid: OUTSIDER,
      role,
      displayName: OUTSIDER,
      addedBy: ADMIN,
    });
    batch.update(doc(db, "projects", PROJECT), {
      memberIds: arrayUnion(OUTSIDER),
    });
    return batch;
  }

  it("requires the invite callable even for owners and admins", async () => {
    await seedProject(testEnv());
    await assertFails(setDoc(ref(as(ADMIN)), invitation("reviewer")));
    await assertFails(setDoc(ref(as(ADMIN)), invitation("admin")));
    await assertFails(setDoc(ref(as(OWNER)), {
      ...invitation("admin"), fromUserId: OWNER,
    }));
  });

  it("denies overwriting an invitation to change the role", async () => {
    await seedProject(testEnv());
    await seedInvitation("admin");
    await assertFails(setDoc(ref(as(ADMIN)), invitation("editor")));
  });

  it("lets the invitee and admins read it, nobody else", async () => {
    await seedProject(testEnv());
    await seedInvitation();
    await assertSucceeds(getDoc(ref(as(OUTSIDER))));
    await assertSucceeds(getDoc(ref(as(ADMIN))));
    await assertFails(getDoc(ref(as(EDITOR))));
  });

  it("lets the invitee list their pending invitations across projects", async () => {
    await seedProject(testEnv());
    await seedInvitation();
    const pending = (db: Firestore, uid: string) =>
      getDocs(
        query(
          collectionGroup(db, "invitations"),
          where("toUserId", "==", uid),
          where("accepted", "==", null),
          where("deletedAt", "==", null),
        ),
      );
    await assertSucceeds(pending(as(OUTSIDER), OUTSIDER));
    await assertFails(pending(as(EDITOR), OUTSIDER));
  });

  it("lets the invitee accept: invitation, member doc and memberIds", async () => {
    await seedProject(testEnv());
    await seedInvitation();
    await assertSucceeds(acceptBatch(as(OUTSIDER)).commit());
  });

  it("lets the invitee accept a server-issued admin invitation at that role", async () => {
    await seedProject(testEnv());
    await seedInvitation("admin");
    await assertFails(acceptBatch(as(OUTSIDER), "owner").commit());
    await assertSucceeds(acceptBatch(as(OUTSIDER), "admin").commit());
  });

  it("denies accepting at a different role than invited", async () => {
    await seedProject(testEnv());
    await seedInvitation("reviewer");
    await assertFails(acceptBatch(as(OUTSIDER), "editor").commit());
  });

  it("denies joining without closing the invitation", async () => {
    await seedProject(testEnv());
    await seedInvitation();
    const db = as(OUTSIDER);
    const batch = writeBatch(db);
    batch.set(doc(db, "projects", PROJECT, "members", OUTSIDER), {
      uid: OUTSIDER,
      role: "editor",
      displayName: OUTSIDER,
      addedBy: ADMIN,
    });
    batch.update(doc(db, "projects", PROJECT), {
      memberIds: arrayUnion(OUTSIDER),
    });
    await assertFails(batch.commit());
  });

  it("denies accepting a cancelled invitation", async () => {
    await seedProject(testEnv());
    await seed((db) =>
      setDoc(ref(db), { ...invitation(), deletedAt: new Date() }),
    );
    await assertFails(acceptBatch(as(OUTSIDER)).commit());
  });

  it("denies joining with no invitation", async () => {
    await seedProject(testEnv());
    const db = as(OUTSIDER);
    await assertFails(
      setDoc(doc(db, "projects", PROJECT, "members", OUTSIDER), {
        uid: OUTSIDER,
        role: "editor",
        displayName: OUTSIDER,
        addedBy: ADMIN,
      }),
    );
  });

  it("lets the invitee decline and an admin cancel", async () => {
    await seedProject(testEnv());
    await seedInvitation();
    await assertSucceeds(
      updateDoc(ref(as(OUTSIDER)), {
        accepted: false,
        deletedAt: serverTimestamp(),
      }),
    );
    await seedInvitation();
    await assertSucceeds(
      updateDoc(ref(as(ADMIN)), { deletedAt: serverTimestamp() }),
    );
  });

  it("lets only the owner cancel an admin invitation", async () => {
    await seedProject(testEnv());
    await seedInvitation("admin");
    await assertFails(updateDoc(ref(as(ADMIN)), { deletedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(ref(as(OWNER)), { deletedAt: serverTimestamp() }));
  });

  it("denies the invitee changing the role", async () => {
    await seedProject(testEnv());
    await seedInvitation("reviewer");
    await assertFails(updateDoc(ref(as(OUTSIDER)), { role: "editor" }));
  });

  it("denies writing top-level invitations, which no longer exist", async () => {
    await seedProject(testEnv());
    await assertFails(
      setDoc(doc(as(ADMIN), "invitations", "inv"), invitation()),
    );
  });
});

describe("signup invitations", () => {
  const ref = (db: Firestore) => doc(db, "projects", PROJECT, "signupInvitations", "address-key");
  const invite = { email: "invitee@example.com", role: "admin" };

  it("keeps signup addresses private to the project's administrators", async () => {
    await seedProject(testEnv());
    await seed((db) => setDoc(ref(db), invite));
    await assertSucceeds(getDocs(collection(as(ADMIN), "projects", PROJECT, "signupInvitations")));
    await assertFails(getDoc(ref(as(EDITOR))));
    await assertFails(getDoc(ref(as(OUTSIDER))));
    await assertFails(getDocs(collectionGroup(as(ADMIN), "signupInvitations")));
  });

  it("requires the server to issue signup invites; only owners can cancel an admin invite", async () => {
    await seedProject(testEnv());
    await assertFails(setDoc(ref(as(OWNER)), invite));
    await seed((db) => setDoc(ref(db), invite));
    await assertFails(updateDoc(ref(as(OWNER)), { role: "reviewer" }));
    await assertFails(deleteDoc(ref(as(ADMIN))));
    await assertSucceeds(deleteDoc(ref(as(OWNER))));
  });
});

describe("score review requests", () => {
  it("allows members to query requests, but forbids direct client writes and public reads", async () => {
    await seedProject(testEnv());
    const path = ["projects", PROJECT, "scoreReviewRequests"] as const;
    await seed((db) => setDoc(doc(db, ...path, "request"), {
      scoreId: SCORE, revisionId: "1", assigneeId: REVIEWER, status: "pending",
    }));
    await assertSucceeds(getDocs(query(collection(as(REVIEWER), ...path), where("assigneeId", "==", REVIEWER))));
    await assertFails(getDoc(doc(as(OUTSIDER), ...path, "request")));
    await assertFails(getDoc(doc(as(null), ...path, "request")));
    await assertFails(updateDoc(doc(as(OWNER), ...path, "request"), { status: "dismissed" }));
  });
});

describe("review comments", () => {
  const seedScore = async () => {
    await seedProject(testEnv());
    await seed((db) => setDoc(doc(db, "scores", SCORE, "scoreRevisions", "1"), {}));
  };
  const ref = (db: Firestore, id = "c1") =>
    doc(db, "scores", SCORE, "scoreRevisions", "1", "comments", id);
  const comment = (authorId: string, extra: Record<string, unknown> = {}) => ({
    authorId,
    authorName: authorId,
    body: "Compasso 12 está errado",
    parentId: null,
    anchor: { partName: "Trompete", page: 1, x: 0.5, y: 0.25 },
    deletedAt: null,
    ...extra,
  });
  const seedRoot = () =>
    seed((db) => setDoc(ref(db, "root"), comment(REVIEWER)));

  it("lets any member comment, pinned or on the whole version", async () => {
    await seedScore();
    await assertSucceeds(setDoc(ref(as(REVIEWER)), comment(REVIEWER)));
    await assertSucceeds(
      setDoc(ref(as(EDITOR), "c2"), comment(EDITOR, { anchor: null })),
    );
  });

  it("denies comments on nonexistent revisions of public scores", async () => {
    await seedScore();
    await seed((db) => updateDoc(doc(db, "scores", SCORE), {
      published: { revisionId: "1" },
    }));
    await assertFails(setDoc(
      doc(as(OUTSIDER), "scores", SCORE, "scoreRevisions", "missing", "comments", "c1"),
      comment(OUTSIDER),
    ));
  });

  it("denies outsiders, impersonation and empty or malformed comments", async () => {
    await seedScore();
    await assertFails(setDoc(ref(as(OUTSIDER)), comment(OUTSIDER)));
    await assertFails(setDoc(ref(as(EDITOR)), comment(REVIEWER)));
    await assertFails(setDoc(ref(as(EDITOR)), comment(EDITOR, { body: "" })));
    await assertFails(
      setDoc(
        ref(as(EDITOR)),
        comment(EDITOR, {
          anchor: { partName: "Trompete", page: 0, x: 0.5, y: 0.5 },
        }),
      ),
    );
    await assertFails(
      setDoc(
        ref(as(EDITOR)),
        comment(EDITOR, {
          anchor: { partName: "Trompete", page: 1, x: 1.5, y: 0.5 },
        }),
      ),
    );
    await assertFails(
      setDoc(ref(as(EDITOR)), comment(EDITOR, { resolved: true })),
    );
  });

  it("allows replies to roots only, without an anchor", async () => {
    await seedScore();
    await seedRoot();
    await assertSucceeds(
      setDoc(
        ref(as(EDITOR), "r1"),
        comment(EDITOR, { parentId: "root", anchor: null }),
      ),
    );
    await assertFails(
      setDoc(ref(as(EDITOR), "r2"), comment(EDITOR, { parentId: "root" })),
    );
    await assertFails(
      setDoc(
        ref(as(EDITOR), "r3"),
        comment(EDITOR, { parentId: "missing", anchor: null }),
      ),
    );
    await assertFails(
      setDoc(
        ref(as(EDITOR), "r4"),
        comment(EDITOR, { parentId: "r1", anchor: null }),
      ),
    );
  });

  it("restricts reading private score discussions to members", async () => {
    await seedProject(testEnv());
    await seedRoot();
    await assertSucceeds(getDoc(ref(as(REVIEWER), "root")));
    await assertFails(getDoc(ref(as(OUTSIDER), "root")));
    await assertFails(getDoc(ref(as(null), "root")));
  });

  it("lets anyone read public score discussions and signed-in outsiders comment", async () => {
    await seedScore();
    await seedRoot();
    await seed((db) => updateDoc(doc(db, "scores", SCORE), {
      published: { revisionId: "1" },
    }));
    await assertSucceeds(getDoc(ref(as(null), "root")));
    await assertFails(setDoc(ref(as(null)), comment(OUTSIDER)));
    await assertSucceeds(setDoc(ref(as(OUTSIDER)), comment(OUTSIDER)));
    await assertSucceeds(updateDoc(ref(as(OUTSIDER)), { body: "Novo comentário" }));
    await assertFails(updateDoc(ref(as(OUTSIDER), "root"), { body: "Outro autor" }));
  });

  it("lets authors edit and soft-delete their own, and nobody else", async () => {
    await seedProject(testEnv());
    await seedRoot();
    await assertSucceeds(
      updateDoc(ref(as(REVIEWER), "root"), { body: "Compasso 13" }),
    );
    await assertSucceeds(
      updateDoc(ref(as(REVIEWER), "root"), { deletedAt: serverTimestamp() }),
    );
    await assertFails(updateDoc(ref(as(OWNER), "root"), { body: "x" }));
    await assertFails(
      updateDoc(ref(as(REVIEWER), "root"), {
        anchor: { partName: "Trombone", page: 1, x: 0, y: 0 },
      }),
    );
    await assertFails(deleteDoc(ref(as(REVIEWER), "root")));
  });

  it("freezes comments of a deleted project", async () => {
    await seedProject(testEnv());
    await seed((db) =>
      updateDoc(doc(db, "projects", PROJECT), { deletedAt: new Date() }),
    );
    await assertFails(setDoc(ref(as(REVIEWER)), comment(REVIEWER)));
  });
});

describe("forks", () => {
  const OTHER = "outro";
  const SOURCE = "outro-samba";
  const fork = (forkedFrom: Record<string, string>, projectId = PROJECT) => ({
    projectId,
    uploadedBy: EDITOR,
    latestRevisionId: "",
    title: "Samba",
    composer: "",
    sub: "",
    tags: [],
    forkedFrom,
    published: null,
    deletedAt: null,
  });
  const source = { scoreId: SOURCE, revisionId: "r1", projectId: OTHER };
  const ref = (db: Firestore) => doc(db, "scores", "acervo-samba");

  async function seedSource() {
    await seedProject(testEnv());
    await seed((db) =>
      setDoc(doc(db, "scores", SOURCE), {
        projectId: OTHER,
        uploadedBy: OUTSIDER,
        latestRevisionId: "r1",
      }),
    );
  }

  it("lets an editor fork another project's score", async () => {
    await seedSource();
    await assertSucceeds(setDoc(ref(as(EDITOR)), fork(source)));
  });

  it("denies a reviewer forking into the project", async () => {
    await seedSource();
    await assertFails(
      setDoc(ref(as(REVIEWER)), { ...fork(source), uploadedBy: REVIEWER }),
    );
  });

  it("denies a missing source or a misstated source project", async () => {
    await seedSource();
    await assertFails(
      setDoc(ref(as(EDITOR)), fork({ ...source, scoreId: "nao-existe" })),
    );
    await assertFails(
      setDoc(ref(as(EDITOR)), fork({ ...source, projectId: "outra-coisa" })),
    );
  });

  it("denies forking a score of the same project", async () => {
    await seedSource();
    await assertFails(
      setDoc(
        ref(as(EDITOR)),
        fork({ scoreId: SCORE, revisionId: "1", projectId: PROJECT }),
      ),
    );
  });
});
