import { getAuth } from "firebase-admin/auth";
import {
  type DocumentReference, type DocumentSnapshot, type Firestore,
  getFirestore, Timestamp,
} from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import {
  ADMIN_SECTIONS, type AdminData, type AdminProject, type AdminScore,
  type AdminSection, type AdminSongbookUnpublishResult, type AdminUser,
} from "./siteAdminData";
import { parseCaderninUid, SITE_IDENTITY_PATH } from "./siteIdentity";

type Caller = { uid: string; emailVerified: boolean };
const SCORE_REVISIONS = "scoreRevisions";
const SCORE_LABEL_FIELDS = [
  "title", "composer", "cachedMetadata.title", "cachedMetadata.composer",
  "metadataOverride.title", "metadataOverride.composer",
];

const text = (value: unknown) => typeof value === "string" ? value : null;

const date = (snapshot: DocumentSnapshot, field: string) => {
  const value: unknown = snapshot.get(field);
  return value instanceof Timestamp ? value.toMillis() : null;
};

const documentId = (value: unknown) =>
  typeof value === "string" && !!value.trim() && value !== "." &&
  value !== ".." && !value.includes("/") && !/^__.*__$/.test(value) &&
  Buffer.byteLength(value) <= 1500 ? value : null;

// Same precedence as resolveScoreMetadata on the web.
const scoreLabel = (snapshot: DocumentSnapshot, field: "title" | "composer") =>
  text(snapshot.get(`metadataOverride.${field}`)) ??
  text(snapshot.get(`cachedMetadata.${field}`)) ?? text(snapshot.get(field));

const revisionNumber = (snapshot: DocumentSnapshot | undefined) => {
  const value: unknown = snapshot?.get("revisionNumber");
  return typeof value === "number" && Number.isSafeInteger(value) &&
    value > 0 ? value : null;
};

const live = (
  snapshot: DocumentSnapshot | undefined,
): snapshot is DocumentSnapshot =>
  !!snapshot?.exists && snapshot.get("deletedAt") == null;

const getByPath = async (
  db: Firestore, refs: DocumentReference[], fieldMask: string[],
) => {
  const unique = [...new Map(refs.map((ref) => [ref.path, ref])).values()];
  const snapshots = new Map<string, DocumentSnapshot>();
  for (let i = 0; i < unique.length; i += 200) {
    const batch = await db.getAll(...unique.slice(i, i + 200), { fieldMask });
    for (const snapshot of batch) {
      snapshots.set(snapshot.ref.path, snapshot);
    }
  }
  return snapshots;
};

const inLiveProjects = async (db: Firestore, items: DocumentSnapshot[]) => {
  const linked = items.filter(live).flatMap((doc) => {
    const id = documentId(doc.get("projectId"));
    return id ? [{ doc, projectRef: db.collection("projects").doc(id) }] : [];
  });
  const projects = await getByPath(
    db, linked.map(({ projectRef }) => projectRef), ["title", "deletedAt"],
  );
  return linked.flatMap(({ doc, projectRef }) => {
    const project = projects.get(projectRef.path);
    return live(project) ?
      [{ doc, project: { id: project.id, name: text(project.get("title")) } }] :
      [];
  });
};

/**
 * Join score summaries to their latest version and any fork source.
 * @param {Firestore} db Database.
 * @return {Promise<AdminData>} Score summaries only.
 */
async function listScores(db: Firestore): Promise<AdminData> {
  const scores = await db.collection("scores").select(
    ...SCORE_LABEL_FIELDS, "projectId", "latestRevisionId", "deletedAt",
    "createdAt",
    "published.revisionId", "forkedFrom.scoreId", "forkedFrom.revisionId",
  ).get();
  const items = await inLiveProjects(db, scores.docs);
  const visible = items.map(({ doc, project }) => {
    const head = documentId(doc.get("latestRevisionId"));
    const sourceId = documentId(doc.get("forkedFrom.scoreId"));
    const sourceRevisionId = documentId(doc.get("forkedFrom.revisionId"));
    const sourceRef = sourceId ? db.collection("scores").doc(sourceId) : null;
    return {
      doc, project, sourceRef, sourceRevisionId,
      headRef: head ? doc.ref.collection(SCORE_REVISIONS).doc(head) : null,
      sourceRevision: sourceRef && sourceRevisionId ?
        sourceRef.collection(SCORE_REVISIONS).doc(sourceRevisionId) : null,
    };
  });
  const revisionRefs = visible.flatMap(({ headRef, sourceRevision }) => [
    ...(headRef ? [headRef] : []), ...(sourceRevision ? [sourceRevision] : []),
  ]);
  const sourceRefs = visible.flatMap(({ sourceRef }) =>
    sourceRef ? [sourceRef] : [],
  );
  const [revisions, sources] = await Promise.all([
    getByPath(db, revisionRefs, ["revisionNumber"]),
    getByPath(db, sourceRefs, SCORE_LABEL_FIELDS),
  ]);
  // Older scores can still have revisions only in the legacy collection.
  const legacyRef = (ref: DocumentReference) =>
    ref.parent.parent?.collection("revisions").doc(ref.id);
  const legacyRefs = revisionRefs.flatMap((ref) => {
    const fallback = revisions.get(ref.path)?.exists ?
      undefined : legacyRef(ref);
    return fallback ? [fallback] : [];
  });
  const legacy = await getByPath(db, legacyRefs, ["revisionNumber"]);
  const versionOf = (ref: DocumentReference | null) => {
    if (!ref) {
      return null;
    }
    const snapshot = revisions.get(ref.path);
    return revisionNumber(snapshot?.exists ? snapshot :
      legacy.get(legacyRef(ref)?.path ?? ""));
  };

  const rows: AdminScore[] = visible.map(({
    doc, project, headRef, sourceRef, sourceRevisionId, sourceRevision,
  }) => {
    const source = sourceRef ? sources.get(sourceRef.path) : undefined;
    const isNew = doc.get("latestRevisionId") === "";
    return {
      id: doc.id, name: scoreLabel(doc, "title"), date: date(doc, "createdAt"),
      composer: scoreLabel(doc, "composer"), project,
      published: !!documentId(doc.get("published.revisionId")),
      // Revisions are append-only and numbered from 1 within each score.
      versions: isNew ? 0 : versionOf(headRef),
      forkedFrom: sourceRef && sourceRevisionId ? {
        scoreId: sourceRef.id,
        name: source?.exists ? scoreLabel(source, "title") : null,
        revisionId: sourceRevisionId,
        version: versionOf(sourceRevision),
      } : null,
    };
  });
  return { section: "scores", rows };
}

const loaders = {
  scores: listScores,
  projects: async (db: Firestore): Promise<AdminData> => {
    const result = await db.collection("projects").select(
      "title", "slug", "createdAt", "deletedAt", "memberIds",
    ).get();
    const projects = result.docs.filter(live);
    const rows: AdminProject[] = [];
    // Membership roles, not memberIds, are the source of truth for ownership.
    const batchSize = 20;
    for (let i = 0; i < projects.length; i += batchSize) {
      const batch = projects.slice(i, i + batchSize);
      rows.push(...await Promise.all(batch.map(async (doc) => {
        const owners = await doc.ref.collection("members")
          .where("role", "==", "owner").select("displayName").limit(2).get();
        const ownerName = owners.size === 1 ?
          text(owners.docs[0].get("displayName"))?.trim() || null : null;
        const members: unknown = doc.get("memberIds");
        const memberCount = Array.isArray(members) ?
          new Set(members.filter((uid) => typeof uid === "string")).size : null;
        return {
          id: doc.id, name: text(doc.get("title")),
          date: date(doc, "createdAt"),
          slug: text(doc.get("slug")) ?? doc.id,
          ownerName,
          members: memberCount,
        };
      })));
    }
    return { section: "projects", rows };
  },
  songbooks: async (db: Firestore): Promise<AdminData> => {
    const result = await db.collection("songbooks").select(
      "title", "projectId", "isPublished", "updatedAt", "deletedAt",
    ).get();
    const items = await inLiveProjects(db, result.docs);
    return {
      section: "songbooks",
      rows: items.map(({ doc, project }) => ({
        id: doc.id, name: text(doc.get("title")), date: date(doc, "updatedAt"),
        project, published: doc.get("isPublished") === true,
      })),
    };
  },
  users: async (_db: Firestore, uid: string): Promise<AdminData> => {
    const auth = getAuth();
    const rows: AdminUser[] = [];
    let pageToken: string | undefined;
    do {
      const page = await auth.listUsers(1000, pageToken);
      for (const user of page.users) {
        const createdAt = Date.parse(user.metadata.creationTime);
        rows.push({
          id: user.uid, name: user.displayName?.trim() || null,
          date: Number.isFinite(createdAt) ? createdAt : null,
          siteAccount: user.uid === uid,
        });
      }
      pageToken = page.pageToken;
    } while (pageToken);
    return { section: "users", rows };
  },
} satisfies Record<AdminSection, (db: Firestore, uid: string) =>
  Promise<AdminData>>;

const verifiedUid = (caller: Caller | undefined) => {
  if (!caller) {
    throw new HttpsError("unauthenticated", "Sign in to administer the site.");
  }
  if (!caller.emailVerified) {
    throw new HttpsError("permission-denied", "Site account must be verified.");
  }
  return caller.uid;
};

const assertSiteAccount = (uid: string, identity: DocumentSnapshot) => {
  if (uid !== parseCaderninUid(identity.get("caderninUid"))) {
    throw new HttpsError("permission-denied", "Only the site account.");
  }
};

/**
 * Authorize the site account before querying any administration section.
 * @param {Caller | undefined} caller Verified callable identity.
 * @param {unknown} data Requested section.
 * @return {Promise<AdminData>} The section's read-only projection.
 */
export async function listSiteAdminDataHandler(
  caller: Caller | undefined, data: unknown,
): Promise<AdminData> {
  const uid = verifiedUid(caller);
  const db = getFirestore();
  assertSiteAccount(uid, await db.doc(SITE_IDENTITY_PATH).get());
  const requested = (data as { section?: unknown } | null)?.section;
  const section = ADMIN_SECTIONS.find((value) => value === requested);
  if (!section) {
    throw new HttpsError("invalid-argument", "Unknown admin section.");
  }
  return loaders[section](db, uid);
}

/**
 * Remove a songbook from public view without changing its revisions.
 * @param {Caller | undefined} caller Verified callable identity.
 * @param {unknown} data Target songbook.
 * @return {Promise<AdminSongbookUnpublishResult>} Updated timestamp for UI.
 */
export async function unpublishSiteAdminSongbookHandler(
  caller: Caller | undefined, data: unknown,
): Promise<AdminSongbookUnpublishResult> {
  const uid = verifiedUid(caller);
  const db = getFirestore();
  return db.runTransaction(async (tx) => {
    // Include identity in the write transaction so rotation is respected.
    assertSiteAccount(uid, await tx.get(db.doc(SITE_IDENTITY_PATH)));
    const requested = data as { songbookId?: unknown } | null;
    const id = documentId(requested?.songbookId);
    if (!id) {
      throw new HttpsError("invalid-argument", "Expected a songbook ID.");
    }
    const songbook = await tx.get(db.collection("songbooks").doc(id));
    const projectId = documentId(songbook.get("projectId"));
    if (!live(songbook) || !projectId ||
        !live(await tx.get(db.collection("projects").doc(projectId)))) {
      throw new HttpsError("not-found", "Songbook is not available.");
    }
    if (songbook.get("isPublished") !== true) {
      return { updatedAt: date(songbook, "updatedAt") };
    }
    const now = Timestamp.now();
    tx.update(songbook.ref, { isPublished: false, updatedAt: now });
    return { updatedAt: now.toMillis() };
  });
}

export const listSiteAdminData = onCall(({ auth, data }) =>
  listSiteAdminDataHandler(auth && {
    uid: auth.uid, emailVerified: auth.token.email_verified === true,
  }, data),
);

export const unpublishSiteAdminSongbook = onCall(({ auth, data }) =>
  unpublishSiteAdminSongbookHandler(auth && {
    uid: auth.uid, emailVerified: auth.token.email_verified === true,
  }, data),
);
