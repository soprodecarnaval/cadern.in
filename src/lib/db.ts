import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  collectionGroup,
  deleteDoc,
  deleteField,
  doc,
  getCountFromServer,
  getDocs,
  getDoc,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { FirebaseError } from "firebase/app";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../firebase";
import { inDocumentIdOrder, PUBLISHED_REVISION_FIELD, type ScoreParents } from "../../functions/src/catalogLineage";
import { PublicationError } from "./publishSongbook";
import { publishedSongbookRevisionId } from "./songbook";
import { isReservedProjectSlug, isReservedSongbookSlug } from "./routes";
import { newRevisionId, revisionSlug } from "./revisionId";
import {
  zScoreDoc,
  zScoreData,
  zScoreMetadata,
  zReviewCommentData,
  zReviewCommentDoc,
  zSongbookData,
  zSongbookDoc,
  zSongbookPdfPublication,
  zSongbookRevisionData,
  zSongbookRevisionDoc,
  zScoreRevisionDoc,
  zNewScoreRevisionData,
  zLegacyRevisionData,
  zProjectDoc,
  zProjectData,
  zProjectCreateData,
  zProjectMemberData,
  zProjectMemberDoc,
  zUserProjectInvitationDoc,
  zSignupProjectInvitationDoc,
  type ScoreData,
  type ScoreDoc,
  type CommentAnchor,
  type ReviewCommentDoc,
  type SongbookDoc,
  type SongbookPdfPublication,
  type SongbookPrintSettings,
  type SongbookRevisionContent,
  type SongbookRevisionDoc,
  type ScoreMetadata,
  type NewScoreRevisionData,
  type ScoreRevisionDoc,
  type ProjectDoc,
  type ProjectCreateData,
  type ProjectMemberDoc,
  type InvitableRole,
  type UserProjectRole,
  type UserProjectInvitationDoc,
} from "../../types/docs";

export type WithId<T> = T & { id: string };

// -- Scores --

export async function getScore(id: string): Promise<WithId<ScoreDoc> | null> {
  const snap = await getDoc(doc(db, "scores", id));
  if (!snap.exists()) {
    return null;
  }
  return { id: snap.id, ...zScoreDoc.parse(snap.data()) };
}

// Score revisions live in two subcollections until the legacy one is dropped
// (collab-flow M9). Every write goes to both, with the same data; reads stay on
// the legacy one — the only one flag-off code and older export-app builds know —
// until the launch (collab-flow 007).
const SCORE_REVISIONS = "scoreRevisions";
const LEGACY_REVISIONS = "revisions";

export async function getScoreRevision(
  scoreId: string,
  revisionId: string,
): Promise<WithId<ScoreRevisionDoc> | null> {
  const snap = await getDoc(
    doc(db, "scores", scoreId, LEGACY_REVISIONS, revisionId),
  );
  if (!snap.exists()) {
    return null;
  }
  return { id: snap.id, ...zScoreRevisionDoc.parse(snap.data()) };
}

export async function getScoreRevisions(
  scoreId: string,
): Promise<WithId<ScoreRevisionDoc>[]> {
  const snap = await getDocs(
    collection(db, "scores", scoreId, LEGACY_REVISIONS),
  );
  return snap.docs
    .map((d) => ({ id: d.id, ...zScoreRevisionDoc.parse(d.data()) }))
    .sort((a, b) => b.revisionNumber - a.revisionNumber);
}

export async function getProjectScores(
  projectId: string,
): Promise<WithId<ScoreDoc>[]> {
  const snap = await getDocs(
    query(collection(db, "scores"), where("projectId", "==", projectId)),
  );
  return snap.docs
    .map((d) => ({ id: d.id, ...zScoreDoc.parse(d.data()) }))
    .filter((s) => !s.deletedAt);
}

export async function getAllScores(): Promise<WithId<ScoreDoc>[]> {
  const snap = await getDocs(collection(db, "scores"));
  return snap.docs.map((d) => ({ id: d.id, ...zScoreDoc.parse(d.data()) }));
}

/** Live forks of a score, in any project. */
export async function getScoreForks(
  scoreId: string,
): Promise<WithId<ScoreDoc>[]> {
  const snap = await getDocs(
    query(collection(db, "scores"), where("forkedFrom.scoreId", "==", scoreId)),
  );
  return snap.docs
    .map((d) => ({ id: d.id, ...zScoreDoc.parse(d.data()) }))
    .filter((s) => !s.deletedAt);
}

/**
 * Scores with a published revision, including any that still need to be
 * filtered out following a delete. The marker is maintained by Functions.
 */
export async function getPublishedScores(): Promise<WithId<ScoreDoc>[]> {
  const snap = await getDocs(
    query(collection(db, "scores"), where(PUBLISHED_REVISION_FIELD, "!=", null)),
  );
  return inDocumentIdOrder(snap.docs)
    .map((d) => ({ id: d.id, ...zScoreDoc.parse(d.data()) }));
}

/** These documents are used only for lineage, not as catalog entries. */
export async function getScoreParents(ids: string[]): Promise<ScoreParents> {
  return new Map(await Promise.all(ids.map(async (id) => {
    const snap = await getDoc(doc(db, "scores", id));
    const parent: unknown = snap.get("forkedFrom.scoreId");
    return [id, typeof parent === "string" ? parent : undefined] as const;
  })));
}

export async function getLatestScoreRevisions(): Promise<
  (WithId<ScoreRevisionDoc> & { scoreId: string })[]
> {
  const snap = await getDocs(
    query(collectionGroup(db, LEGACY_REVISIONS), where("isLatest", "==", true)),
  );
  return snap.docs.map((d) => ({
    id: d.id,
    scoreId: d.ref.parent.parent!.id,
    ...zScoreRevisionDoc.parse(d.data()),
  }));
}

function scoreRef(id: string) {
  return doc(db, "scores", id);
}

/**
 * Creates the container before any revision exists (`latestRevisionId: ""`).
 * Firestore rules read it when the first revision is committed.
 */
export async function createScore(
  id: string,
  data: {
    projectId: string;
    uploadedBy: string;
    metadata: ScoreMetadata;
    forkedFrom?: ScoreData["forkedFrom"];
  },
): Promise<void> {
  const metadata = zScoreMetadata.parse(data.metadata);
  await setDoc(scoreRef(id), {
    ...zScoreData.parse({
      projectId: data.projectId,
      uploadedBy: data.uploadedBy,
      latestRevisionId: "",
      ...metadata,
      cachedMetadata: metadata,
      ...(data.forkedFrom ? { forkedFrom: data.forkedFrom } : {}),
    }),
    published: null,
    createdAt: serverTimestamp(),
    deletedAt: null,
  });
}

/**
 * Sets the admin corrections over the score's revision metadata. Fields left
 * out fall back to the latest revision's; an empty override is removed.
 */
export async function updateScoreMetadataOverride(
  id: string,
  override: Partial<ScoreMetadata>,
): Promise<void> {
  const parsed = zScoreMetadata.partial().parse(override);
  await updateDoc(scoreRef(id), {
    metadataOverride: Object.keys(parsed).length > 0 ? parsed : deleteField(),
  });
}

export async function softDeleteScore(id: string): Promise<void> {
  await updateDoc(doc(db, "scores", id), {
    deletedAt: serverTimestamp(),
  });
}

/**
 * Publishes one version of a score without a songbook, or withdraws it with
 * `null` (task 027). Owner only. A function folds it into `published`, so the
 * public sees it a few seconds later.
 */
export async function setScoreDirectPublish(
  scoreId: string,
  revisionId: string | null,
): Promise<void> {
  await updateDoc(doc(db, "scores", scoreId), {
    directPublish: revisionId === null
      ? null
      : { revisionId, publishedAt: serverTimestamp() },
  });
}

/**
 * Appends a revision to the score's chain, in one transaction: the new
 * revision links to the current latest (`prevRevisionId`), takes the next
 * `revisionNumber`, and becomes `latestRevisionId`, with its metadata cached on
 * the container. Concurrent uploads retry rather than overwrite each other.
 *
 * Writes both revision subcollections; the legacy copy also carries `isLatest`
 * and the container its legacy metadata fields (collab-flow §0).
 */
export async function commitScoreRevision(
  scoreId: string,
  revisionId: string,
  data: Omit<NewScoreRevisionData, "revisionNumber" | "prevRevisionId">,
): Promise<{ revisionNumber: number }> {
  return runTransaction(db, async (tx) => {
    const scoreSnap = await tx.get(scoreRef(scoreId));
    if (!scoreSnap.exists()) {
      throw new Error(`Score ${scoreId} not found`);
    }
    const prevRevisionId =
      zScoreDoc.parse(scoreSnap.data()).latestRevisionId || null;

    let revisionNumber = 1;
    if (prevRevisionId) {
      const prevSnap = await tx.get(
        doc(db, "scores", scoreId, LEGACY_REVISIONS, prevRevisionId),
      );
      revisionNumber =
        zScoreRevisionDoc.parse(prevSnap.data()).revisionNumber + 1;
    }

    const revision = zNewScoreRevisionData.parse({
      ...data,
      revisionNumber,
      prevRevisionId,
    });
    tx.set(doc(db, "scores", scoreId, SCORE_REVISIONS, revisionId), {
      ...revision,
      uploadedAt: serverTimestamp(),
    });
    tx.set(doc(db, "scores", scoreId, LEGACY_REVISIONS, revisionId), {
      ...zLegacyRevisionData.parse({ ...revision, isLatest: true }),
      uploadedAt: serverTimestamp(),
    });
    if (prevRevisionId) {
      tx.update(doc(db, "scores", scoreId, LEGACY_REVISIONS, prevRevisionId), {
        isLatest: false,
      });
    }
    tx.update(scoreRef(scoreId), {
      latestRevisionId: revisionId,
      cachedMetadata: revision.metadata,
      // The legacy top-level copy has these fields only (the rules allow no
      // others); newer ones, like the arranger, live in cachedMetadata.
      title: revision.metadata.title,
      composer: revision.metadata.composer,
      sub: revision.metadata.sub,
      tags: revision.metadata.tags,
    });
    return { revisionNumber };
  });
}

// -- Projects --

function projectRef(slug: string) {
  return doc(db, "projects", slug);
}

function parseProject(snap: {
  id: string;
  data(): Record<string, unknown>;
}): WithId<ProjectDoc> {
  return { id: snap.id, ...zProjectDoc.parse(snap.data()) };
}

export async function getProjectBySlug(
  slug: string,
): Promise<WithId<ProjectDoc> | null> {
  const snap = await getDoc(projectRef(slug));
  if (!snap.exists()) {
    return null;
  }
  return parseProject(snap);
}

/** @deprecated use getProjectBySlug */
export const getProject = getProjectBySlug;

// Filtered in code, not with `where("deletedAt", "==", null)`: that would also
// drop projects created before the field existed.
const isLive = (project: ProjectDoc) => !project.deletedAt;

export async function getUserMemberProjects(
  uid: string,
): Promise<WithId<ProjectDoc>[]> {
  const snap = await getDocs(
    query(
      collection(db, "projects"),
      where("memberIds", "array-contains", uid),
    ),
  );
  return snap.docs.map(parseProject).filter(isLive);
}

export async function getAllProjects(): Promise<WithId<ProjectDoc>[]> {
  const snap = await getDocs(collection(db, "projects"));
  return snap.docs.map(parseProject).filter(isLive);
}

function memberRef(slug: string, uid: string) {
  return doc(db, "projects", slug, "members", uid);
}

/** Writes the project and its creator's owner member document together. */
export async function createProject(
  slug: string,
  data: ProjectCreateData,
  owner: { uid: string; displayName: string },
): Promise<void> {
  const { title } = zProjectCreateData.parse(data);
  if (isReservedProjectSlug(slug)) {
    throw new Error("Esse nome de URL é reservado.");
  }
  const batch = writeBatch(db);
  batch.set(projectRef(slug), {
    ...zProjectData.parse({ title, slug, memberIds: [owner.uid] }),
    createdAt: serverTimestamp(),
    deletedAt: null,
  });
  batch.set(memberRef(slug, owner.uid), {
    ...zProjectMemberData.parse({
      uid: owner.uid,
      role: "owner",
      displayName: owner.displayName,
      addedBy: owner.uid,
    }),
    addedAt: serverTimestamp(),
  });
  await batch.commit();
}

/**
 * Soft-deletes the project, cancelling its pending invitations in the same
 * batch so they leave invitees' inboxes. Its scores and members stay; nothing
 * under a deleted project can be written any more (firestore.rules `alive`).
 */
export async function softDeleteProject(slug: string): Promise<void> {
  const pending = await getProjectPendingInvitations(slug);
  const batch = writeBatch(db);
  batch.update(projectRef(slug), { deletedAt: serverTimestamp() });
  for (const inv of pending) {
    if (inv.kind === "signup") {
      batch.delete(signupInvitationRef(slug, inv.id));
    } else {
      batch.update(invitationRef(slug, inv.id), cancelledInvitation());
    }
  }
  await batch.commit();
}

export async function updateProjectTitle(
  slug: string,
  title: string,
): Promise<void> {
  await updateDoc(projectRef(slug), { title });
}

// -- Members --

export async function getProjectMembers(
  slug: string,
): Promise<ProjectMemberDoc[]> {
  const snap = await getDocs(collection(db, "projects", slug, "members"));
  return snap.docs.map((d) => zProjectMemberDoc.parse(d.data()));
}

export async function getMemberRole(
  slug: string,
  uid: string,
): Promise<UserProjectRole | undefined> {
  const snap = await getDoc(memberRef(slug, uid));
  return snap.exists() ? zProjectMemberDoc.parse(snap.data()).role : undefined;
}

export async function updateProjectMemberRole(
  slug: string,
  uid: string,
  role: InvitableRole,
): Promise<void> {
  await updateDoc(memberRef(slug, uid), { role });
}

export async function transferProjectOwnership(
  projectId: string,
  toUid: string,
): Promise<void> {
  await httpsCallable<{ projectId: string; toUid: string }, null>(
    functions, "transferProjectOwnership",
  )({ projectId, toUid });
}

export async function removeProjectMember(
  slug: string,
  uid: string,
): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(memberRef(slug, uid));
  batch.update(projectRef(slug), { memberIds: arrayRemove(uid) });
  await batch.commit();
}

// -- Invitations --

// One invitation per (project, invitee), keyed by the invitee, so security
// rules can find it when the invitee accepts.
function invitationRef(projectId: string, toUserId: string) {
  return doc(db, "projects", projectId, "invitations", toUserId);
}

function parseInvitation(snap: {
  id: string;
  data(): Record<string, unknown>;
}): WithId<UserProjectInvitationDoc> {
  return { id: snap.id, ...zUserProjectInvitationDoc.parse(snap.data()) };
}

export async function getPendingUserProjectInvitations(
  toUserId: string,
): Promise<WithId<UserProjectInvitationDoc>[]> {
  await httpsCallable<void, null>(functions, "claimProjectInvitations")();
  const snap = await getDocs(
    query(
      collectionGroup(db, "invitations"),
      where("toUserId", "==", toUserId),
      where("accepted", "==", null),
      where("deletedAt", "==", null),
    ),
  );
  return snap.docs.map(parseInvitation);
}

export type ProjectPendingInvitation = {
  id: string;
  kind: "account" | "signup";
  recipient: string;
  role: InvitableRole;
  createdAt: UserProjectInvitationDoc["createdAt"];
};

function signupInvitationRef(projectId: string, id: string) {
  return doc(db, "projects", projectId, "signupInvitations", id);
}

export async function getProjectPendingInvitations(
  projectId: string,
): Promise<ProjectPendingInvitation[]> {
  const [accountInvites, signupInvites] = await Promise.all([
    getDocs(query(
      collection(db, "projects", projectId, "invitations"),
      where("accepted", "==", null),
      where("deletedAt", "==", null),
    )),
    getDocs(collection(db, "projects", projectId, "signupInvitations")),
  ]);
  return [
    ...accountInvites.docs.map((snap): ProjectPendingInvitation => {
      const { id, toDisplayName, role, createdAt } = parseInvitation(snap);
      return { id, kind: "account", recipient: toDisplayName, role, createdAt };
    }),
    ...signupInvites.docs.map((snap): ProjectPendingInvitation => {
      const { email, role, createdAt } = zSignupProjectInvitationDoc.parse(snap.data());
      return { id: snap.id, kind: "signup", recipient: email, role, createdAt };
    }),
  ];
}

/**
 * The invitee closes the invitation, creates their own member document and
 * adds themselves to `memberIds` — one batch, so rules see all three at once.
 */
export async function acceptUserProjectInvitation(
  invitation: UserProjectInvitationDoc,
  displayName: string,
): Promise<void> {
  const { projectId, toUserId } = invitation;
  const batch = writeBatch(db);
  batch.update(invitationRef(projectId, toUserId), {
    accepted: true,
    updatedAt: serverTimestamp(),
    deletedAt: serverTimestamp(),
  });
  batch.set(memberRef(projectId, toUserId), {
    ...zProjectMemberData.parse({
      uid: toUserId,
      role: invitation.role,
      displayName,
      addedBy: invitation.fromUserId,
    }),
    addedAt: serverTimestamp(),
  });
  batch.update(projectRef(projectId), { memberIds: arrayUnion(toUserId) });
  await batch.commit();
}

export async function denyUserProjectInvitation(
  projectId: string,
  toUserId: string,
): Promise<void> {
  await updateDoc(invitationRef(projectId, toUserId), {
    accepted: false,
    updatedAt: serverTimestamp(),
    deletedAt: serverTimestamp(),
  });
}

const cancelledInvitation = () => ({
  deletedAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
});

export async function cancelProjectInvitation(
  projectId: string,
  invitation: ProjectPendingInvitation,
): Promise<void> {
  if (invitation.kind === "signup") {
    await deleteDoc(signupInvitationRef(projectId, invitation.id));
  } else {
    await updateDoc(invitationRef(projectId, invitation.id), cancelledInvitation());
  }
}

/** Mirrors the inviteProjectMember callable in functions/src/projectInvitations.ts. */
type InviteProjectMemberResult =
  | { status: "invited" | "already-member"; displayName: string }
  | { status: "awaiting-signup"; emailSent: boolean }
  | { status: "already-invited" };

export async function inviteProjectMember(
  projectId: string,
  email: string,
  role: InvitableRole,
): Promise<InviteProjectMemberResult> {
  const call = httpsCallable<
    { projectId: string; email: string; role: InvitableRole },
    InviteProjectMemberResult
  >(functions, "inviteProjectMember");
  return (await call({ projectId, email, role })).data;
}

// -- Songbooks --

export const newSongbookRevisionId = (title: string): string =>
  newRevisionId(revisionSlug(title, new Date()));

/** Deterministic, so a slug is unique within its project. */
export function songbookId(projectId: string, slug: string): string {
  return `${projectId}~${slug}`;
}

function songbookRef(id: string) {
  return doc(db, "songbooks", id);
}

function songbookRevisionRef(songbookId: string, revisionId: string) {
  return doc(db, "songbooks", songbookId, "songbookRevisions", revisionId);
}

const isPermissionDenied = (err: unknown) =>
  err instanceof FirebaseError && err.code === "permission-denied";

export async function getSongbookById(id: string): Promise<WithId<SongbookDoc> | null> {
  try {
    const snap = await getDoc(songbookRef(id));
    return snap.exists() ? { id: snap.id, ...zSongbookDoc.parse(snap.data()) } : null;
  } catch (err) {
    if (isPermissionDenied(err)) { return null; }
    throw err;
  }
}

/**
 * `null` when it doesn't exist or the caller may not see it (unpublished and
 * not a member) — the two are indistinguishable by design.
 */
export async function getSongbook(
  projectId: string,
  slug: string,
): Promise<WithId<SongbookDoc> | null> {
  try {
    const snap = await getDoc(songbookRef(songbookId(projectId, slug)));
    return snap.exists()
      ? { id: snap.id, ...zSongbookDoc.parse(snap.data()) }
      : null;
  } catch (err) {
    if (isPermissionDenied(err)) {
      return null;
    }
    throw err;
  }
}

/**
 * A project's live songbooks. Non-members must pass `publishedOnly`: the
 * rules only let them query what they can read.
 */
export async function getProjectSongbooks(
  projectId: string,
  { publishedOnly }: { publishedOnly: boolean },
): Promise<WithId<SongbookDoc>[]> {
  const constraints = [
    where("projectId", "==", projectId),
    where("deletedAt", "==", null),
    ...(publishedOnly ? [where("isPublished", "==", true)] : []),
  ];
  const snap = await getDocs(
    query(collection(db, "songbooks"), ...constraints),
  );
  return snap.docs.map((d) => ({ id: d.id, ...zSongbookDoc.parse(d.data()) }));
}

/**
 * Public songbooks, newest first within the fetched subset. The legacy home
 * fallback limits by document ID before sorting locally by updatedAt.
 */
export async function getPublishedSongbooks(
  max?: number,
): Promise<WithId<SongbookDoc>[]> {
  const snap = await getDocs(
    query(
      collection(db, "songbooks"),
      where("isPublished", "==", true),
      where("deletedAt", "==", null),
      ...(max === undefined ? [] : [limit(max)]),
    ),
  );
  return snap.docs
    .map((d) => ({ id: d.id, ...zSongbookDoc.parse(d.data()) }))
    .sort((a, b) => b.updatedAt.toMillis() - a.updatedAt.toMillis());
}

export async function getSongbookRevision(
  songbookId: string,
  revisionId: string,
): Promise<WithId<SongbookRevisionDoc> | null> {
  const snap = await getDoc(songbookRevisionRef(songbookId, revisionId));
  return snap.exists()
    ? { id: snap.id, ...zSongbookRevisionDoc.parse(snap.data()) }
    : null;
}

/** Newest first. Members only. */
export async function getSongbookRevisions(
  songbookId: string,
): Promise<WithId<SongbookRevisionDoc>[]> {
  const snap = await getDocs(
    collection(db, "songbooks", songbookId, "songbookRevisions"),
  );
  return snap.docs
    .map((d) => ({ id: d.id, ...zSongbookRevisionDoc.parse(d.data()) }))
    .sort((a, b) => b.revisionNumber - a.revisionNumber);
}

/** Creates the songbook with its first revision. */
export async function createSongbook(input: {
  projectId: string;
  slug: string;
  title: string;
  content: SongbookRevisionContent;
  createdBy: string;
  // The first revision's note, e.g. where a copy came from (ticket 029).
  note?: string;
}): Promise<string> {
  if (isReservedSongbookSlug(input.slug)) {
    throw new Error("Esse nome de URL é reservado.");
  }
  const id = songbookId(input.projectId, input.slug);
  const revisionId = newSongbookRevisionId(input.title);
  const batch = writeBatch(db);
  batch.set(songbookRef(id), {
    ...zSongbookData.parse({
      title: input.title,
      projectId: input.projectId,
      slug: input.slug,
      currentRevisionId: revisionId,
      isPublished: false,
    }),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    deletedAt: null,
  });
  batch.set(songbookRevisionRef(id, revisionId), {
    ...zSongbookRevisionData.parse({
      ...input.content,
      revisionNumber: 1,
      prevRevisionId: null,
      createdBy: input.createdBy,
      note: input.note ?? "",
    }),
    createdAt: serverTimestamp(),
  });
  await batch.commit();
  return id;
}

/**
 * Copy-on-write: a new revision on top of the current one, which it then
 * replaces as `currentRevisionId` — in one transaction, so concurrent edits
 * retry instead of overwriting (collab-flow §5.5).
 */
export async function createSongbookRevision(
  id: string,
  content: SongbookRevisionContent,
  input: {
    createdBy: string;
    note: string;
    // Known up front when files are uploaded under the revision's path first.
    revisionId?: string;
    /** Required by batch operations whose inputs were confirmed before rendering. */
    expected?: { revisionId: string; isPublished: boolean };
  },
): Promise<string> {
  return runTransaction(db, async (tx) => {
    const songbookSnap = await tx.get(songbookRef(id));
    const songbook = zSongbookDoc.parse(songbookSnap.data());
    if (input.expected && (songbook.deletedAt ||
        songbook.currentRevisionId !== input.expected.revisionId ||
        songbook.isPublished !== input.expected.isPublished)) {
      throw new Error("O caderninho mudou durante a conversão. Confira a versão atual e tente de novo.");
    }
    const prevSnap = await tx.get(
      songbookRevisionRef(id, songbook.currentRevisionId),
    );
    const prev = zSongbookRevisionDoc.parse(prevSnap.data());
    const revisionId =
      input.revisionId ?? newSongbookRevisionId(songbook.title);
    const fingeringBaseRevisionId = prev.fingeringBaseRevisionId ?? content.fingeringBaseRevisionId;
    tx.set(songbookRevisionRef(id, revisionId), {
      ...zSongbookRevisionData.parse({
        ...content,
        // Print settings carry over unless the write sets them (037), so a
        // re-pin, cover or editor save never drops them. Left out when there
        // are none: Firestore rejects undefined.
        ...((content.print ?? prev.print) ? { print: content.print ?? prev.print } : {}),
        ...(fingeringBaseRevisionId ? { fingeringBaseRevisionId } : {}),
        revisionNumber: prev.revisionNumber + 1,
        prevRevisionId: songbook.currentRevisionId,
        createdBy: input.createdBy,
        note: input.note,
      }),
      createdAt: serverTimestamp(),
    });
    tx.update(songbookRef(id), {
      currentRevisionId: revisionId,
      ...(songbook.isPublished && !songbook.publication ? {
        publication: { revisionId: prevSnap.id, revisionNumber: prev.revisionNumber },
      } : {}),
      updatedAt: serverTimestamp(),
    });
    return revisionId;
  });
}

/**
 * Saves a songbook's print settings (037) as a revision of its own, with the
 * current revision's entries, pins and covers, as a cover save does.
 */
export async function saveSongbookPrintSettings(
  songbook: Pick<WithId<SongbookDoc>, "id" | "projectId" | "slug">,
  print: SongbookPrintSettings,
  createdBy: string,
): Promise<string> {
  // The current revision, read fresh: another save may have moved it.
  const latest = await getSongbook(songbook.projectId, songbook.slug);
  const current = latest && await getSongbookRevision(songbook.id, latest.currentRevisionId);
  if (!current) {
    throw new Error("Não foi possível ler a versão atual. Tente novamente.");
  }
  return createSongbookRevision(
    songbook.id,
    { entries: current.entries, pins: current.pins, covers: current.covers, print },
    { createdBy, note: "Configurações de impressão" },
  );
}

/** Only replace or withdraw the publication the owner actually confirmed. */
async function changeSongbookPublication(
  songbook: WithId<SongbookDoc>,
  publication: SongbookPdfPublication | null,
): Promise<void> {
  const ref = songbookRef(songbook.id);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const current = snap.exists() && zSongbookDoc.parse(snap.data());
    if (!current || current.deletedAt || current.title !== songbook.title ||
        current.currentRevisionId !== songbook.currentRevisionId ||
        publishedSongbookRevisionId(current) !== publishedSongbookRevisionId(songbook) ||
        (publication && publication.revisionId !== current.currentRevisionId)) {
      throw new PublicationError("O caderninho mudou. Recarregue a página antes de continuar.");
    }
    tx.update(ref, {
      ...(publication ? { publication: zSongbookPdfPublication.parse(publication) } : {}),
      isPublished: publication !== null,
      updatedAt: serverTimestamp(),
    });
  });
}

export function finishSongbookPublication(songbook: WithId<SongbookDoc>, publication: SongbookPdfPublication) {
  return changeSongbookPublication(songbook, publication);
}

export function unpublishSongbook(songbook: WithId<SongbookDoc>) {
  return changeSongbookPublication(songbook, null);
}

/**
 * Owner-only. Changes the title only: the slug, and so the id and URLs, stay.
 */
export async function renameSongbook(id: string, title: string): Promise<void> {
  const trimmed = title.trim();
  if (!trimmed) {
    throw new Error("O nome não pode ficar vazio.");
  }
  await updateDoc(songbookRef(id), {
    title: trimmed,
    updatedAt: serverTimestamp(),
  });
}

/** Owner-only. The songbook's scores are untouched (collab-flow §6). */
export async function softDeleteSongbook(id: string): Promise<void> {
  await updateDoc(songbookRef(id), {
    deletedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

// -- Review comments --

function commentsRef(scoreId: string, revisionId: string) {
  return collection(
    db,
    "scores",
    scoreId,
    SCORE_REVISIONS,
    revisionId,
    "comments",
  );
}

/** Oldest first. Project members only. */
export async function getComments(
  scoreId: string,
  revisionId: string,
): Promise<WithId<ReviewCommentDoc>[]> {
  const snap = await getDocs(commentsRef(scoreId, revisionId));
  return snap.docs
    .map((d) => ({ id: d.id, ...zReviewCommentDoc.parse(d.data()) }))
    .sort(
      (a, b) =>
        (a.createdAt?.toMillis() ?? Infinity) -
        (b.createdAt?.toMillis() ?? Infinity),
    );
}

/** Live (not deleted) comments on one version. Members only. */
export async function countComments(
  scoreId: string,
  revisionId: string,
): Promise<number> {
  const snap = await getCountFromServer(
    query(commentsRef(scoreId, revisionId), where("deletedAt", "==", null)),
  );
  return snap.data().count;
}

/** A new thread (`parentId: null`, optional anchor) or a reply. */
export async function addComment(
  scoreId: string,
  revisionId: string,
  input: {
    authorId: string;
    authorName: string;
    body: string;
    parentId: string | null;
    anchor: CommentAnchor | null;
  },
): Promise<string> {
  const ref = await addDoc(commentsRef(scoreId, revisionId), {
    ...zReviewCommentData.parse(input),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    deletedAt: null,
  });
  return ref.id;
}

export async function editComment(
  scoreId: string,
  revisionId: string,
  commentId: string,
  body: string,
): Promise<void> {
  await updateDoc(doc(commentsRef(scoreId, revisionId), commentId), {
    body: zReviewCommentData.shape.body.parse(body),
    updatedAt: serverTimestamp(),
  });
}

export async function softDeleteComment(
  scoreId: string,
  revisionId: string,
  commentId: string,
): Promise<void> {
  await updateDoc(doc(commentsRef(scoreId, revisionId), commentId), {
    deletedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

// -- Songbook-scoped review comments (009) --
//
// A thread belongs to the songbook, not the score: two songbooks pinning the
// same score never share one. Keyed by the pinned `(scoreId, revisionId)`
// pair rather than `songbookRevisions` (those are immutable per-save
// snapshots), so a thread survives unrelated songbook edits and only resets
// when the entry itself is re-pinned to a different score or revision.

export function songbookScoreThreadId(
  scoreId: string,
  revisionId: string,
): string {
  return `${scoreId}_${revisionId}`;
}

function songbookCommentsRef(
  songbookId: string,
  scoreId: string,
  revisionId: string,
) {
  return collection(
    db,
    "songbooks",
    songbookId,
    "scoreThreads",
    songbookScoreThreadId(scoreId, revisionId),
    "comments",
  );
}

/** Oldest first. Members of the songbook's project only. */
export async function getSongbookComments(
  songbookId: string,
  scoreId: string,
  revisionId: string,
): Promise<WithId<ReviewCommentDoc>[]> {
  const snap = await getDocs(
    songbookCommentsRef(songbookId, scoreId, revisionId),
  );
  return snap.docs
    .map((d) => ({ id: d.id, ...zReviewCommentDoc.parse(d.data()) }))
    .sort(
      (a, b) =>
        (a.createdAt?.toMillis() ?? Infinity) -
        (b.createdAt?.toMillis() ?? Infinity),
    );
}

/** A new thread (`parentId: null`, optional anchor) or a reply. */
export async function addSongbookComment(
  songbookId: string,
  scoreId: string,
  revisionId: string,
  input: {
    authorId: string;
    authorName: string;
    body: string;
    parentId: string | null;
    anchor: CommentAnchor | null;
  },
): Promise<string> {
  const ref = await addDoc(songbookCommentsRef(songbookId, scoreId, revisionId), {
    ...zReviewCommentData.parse(input),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    deletedAt: null,
  });
  return ref.id;
}

export async function editSongbookComment(
  songbookId: string,
  scoreId: string,
  revisionId: string,
  commentId: string,
  body: string,
): Promise<void> {
  await updateDoc(
    doc(songbookCommentsRef(songbookId, scoreId, revisionId), commentId),
    {
      body: zReviewCommentData.shape.body.parse(body),
      updatedAt: serverTimestamp(),
    },
  );
}

export async function softDeleteSongbookComment(
  songbookId: string,
  scoreId: string,
  revisionId: string,
  commentId: string,
): Promise<void> {
  await updateDoc(
    doc(songbookCommentsRef(songbookId, scoreId, revisionId), commentId),
    {
      deletedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
  );
}

/**
 * Replaces a songbook entry's score with its fork, keeping the entry's place
 * and number. Server-side: editors may only change pins, and rules cannot check
 * a change to one list item (collab-flow §5.5).
 */
export async function swapSongbookEntryToFork(
  songbookId: string,
  scoreId: string,
  forkId: string,
): Promise<void> {
  await httpsCallable(functions, "swapSongbookEntryToFork")({
    songbookId,
    scoreId,
    forkId,
  });
}
