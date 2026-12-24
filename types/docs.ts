import z from "zod";
import { Timestamp } from "firebase/firestore";
import { zInstrument } from "./instrument";

const zTimestamp = z.custom<Timestamp>();

export const zStorageFile = z.object({
  path: z.string(),
  url: z.string(),
});
export type StorageFile = z.infer<typeof zStorageFile>;

const zPlaybackFiles = z.object({ midi: zStorageFile, timing: zStorageFile });

const zPartFiles = z.object({
  svg: z.array(zStorageFile),
  midi: zStorageFile,
  playback: zPlaybackFiles.optional(),
});
const zFingeringOrigin = z.object({ songbookId: z.string(), baseRevisionId: z.string() });
export type FingeringOrigin = z.infer<typeof zFingeringOrigin>;
const zPositionConversion = zFingeringOrigin.extend({ sourceRevisionId: z.string() });
export type PositionConversion = z.infer<typeof zPositionConversion>;
const zFingeringNotation = z.enum(["valves", "positions", "none"]);
export type FingeringNotation = z.infer<typeof zFingeringNotation>;
export const zPartData = zPartFiles.extend({
  name: z.string(),
  instrument: zInstrument,
  /** The pirata on a brass part's pages: valves is the old one (029). Absent when it isn't known. */
  fingeringNotation: zFingeringNotation.optional(),
  /** Original trumpet pages from a songbook's first conversion base. */
  legacyTrumpet: zPartFiles.extend({ origin: zFingeringOrigin }).optional(),
});
export type PartData = z.infer<typeof zPartData>;

export const zUserData = z.object({
  displayName: z.string(),
  email: z.string().email(),
});
export const zUserDoc = zUserData.extend({ createdAt: zTimestamp });
export type UserDoc = z.infer<typeof zUserDoc>;

export const zUserProjectRole = z.enum(["owner", "admin", "editor", "reviewer"]);
export type UserProjectRole = z.infer<typeof zUserProjectRole>;

export const zInvitableRole = z.enum(["admin", "editor", "reviewer"]);
export type InvitableRole = z.infer<typeof zInvitableRole>;

export const zProjectCreateData = z.object({
  title: z.string(),
});
export type ProjectCreateData = z.infer<typeof zProjectCreateData>;

export const zProjectData = z.object({
  title: z.string(),
  slug: z.string(),
  // Query index for "my projects" only — never consulted for permissions.
  memberIds: z.array(z.string()),
  // Legacy role map, superseded by `projects/{id}/members`. Read only by
  // flag-off code; dropped in collab-flow M9.
  members: z.record(zUserProjectRole).optional(),
});
export const zProjectDoc = zProjectData.extend({
  createdAt: zTimestamp,
  // Optional until collab-flow M1 backfills it.
  deletedAt: zTimestamp.nullable().optional(),
});
export type ProjectDoc = z.infer<typeof zProjectDoc>;

export const zProjectMemberData = z.object({
  uid: z.string(),
  role: zUserProjectRole,
  displayName: z.string(),
  addedBy: z.string(),
});
export const zProjectMemberDoc = zProjectMemberData.extend({
  addedAt: zTimestamp,
});
export type ProjectMemberDoc = z.infer<typeof zProjectMemberDoc>;

export const zScoreMetadata = z.object({
  title: z.string(),
  composer: z.string(),
  // "Arranjador". Optional: scores saved before it existed have none.
  arranger: z.string().optional(),
  sub: z.string(),
  tags: z.array(z.string()),
});
export type ScoreMetadata = z.infer<typeof zScoreMetadata>;

export const zScoreData = z.object({
  projectId: z.string(),
  uploadedBy: z.string(),
  latestRevisionId: z.string(),
  // Legacy display fields, read by flag-off code. Dual-written with
  // `cachedMetadata` until collab-flow M9; read through resolveScoreMetadata.
  title: z.string(),
  composer: z.string(),
  sub: z.string(),
  tags: z.array(z.string()),
  // Latest revision's metadata. Optional until collab-flow M4 backfills it.
  cachedMetadata: zScoreMetadata.optional(),
  // Admin corrections; win over `cachedMetadata` field by field.
  metadataOverride: zScoreMetadata.partial().optional(),
  forkedFrom: z
    .object({ scoreId: z.string(), revisionId: z.string(), projectId: z.string() })
    .optional(),
  // The owner's own "publish this version", without a songbook (task 027).
  // One more source of `published`; the newer of it and the songbook pins
  // wins.
  directPublish: z
    .object({ revisionId: z.string(), publishedAt: zTimestamp })
    .nullable()
    .optional(),
  // Maintained server-side (collab-flow §2.2.1); clients never write it.
  // `direct` is present (true) only when `directPublish` is one of the
  // sources; `songbookIds` may then be empty.
  published: z
    .object({
      revisionId: z.string(),
      songbookIds: z.array(z.string()),
      direct: z.literal(true).optional(),
    })
    .nullable()
    .optional(),
  // The first songbook ever to publish this score, and when (collab-flow
  // §008). Written once by the server the first time `published` goes from
  // null to non-null; never overwritten afterwards — unlike `published`,
  // this is history, not a live cache. Optional until 008's migration
  // backfills it.
  // `songbookId` is null when the score was first published directly.
  firstPublished: z
    .object({
      songbookId: z.string().nullable(),
      projectId: z.string(),
      publishedAt: zTimestamp,
    })
    .nullable()
    .optional(),
});
export type ScoreData = z.infer<typeof zScoreData>;
export const zScoreDoc = zScoreData.extend({
  createdAt: zTimestamp,
  deletedAt: zTimestamp.nullable().optional(),
});
export type ScoreDoc = z.infer<typeof zScoreDoc>;

export const zScoreRevisionOrigin = z.discriminatedUnion("type", [
  z.object({ type: z.literal("upload") }),
  z.object({
    type: z.literal("fork"),
    sourceScoreId: z.string(),
    sourceRevisionId: z.string(),
    sourceProjectId: z.string(),
  }),
]);

export const zScoreRevisionData = z.object({
  revisionNumber: z.number().int().positive(),
  uploadedBy: z.string(),
  mscz: zStorageFile,
  metajson: zStorageFile,
  midi: zStorageFile,
  /** Full-score MusicXML, parts filed under their chosen instruments (025); browser uploads only. */
  musicxml: zStorageFile.optional(),
  parts: z.array(zPartData),
  arrangement: z.object({ svg: z.array(zStorageFile).min(1), playback: zPlaybackFiles.optional() }).optional(),
  notes: z.string(),
  // Optional until collab-flow M3/M4 backfill them; every new revision has
  // them (zNewScoreRevisionData).
  prevRevisionId: z.string().nullable().optional(),
  slug: z.string().optional(),
  metadata: zScoreMetadata.optional(),
  origin: zScoreRevisionOrigin.optional(),
  /** "reformat": the same .mscz as the revision before, formatted again in the browser (ticket 013). */
  kind: z.enum(["upload", "reformat"]).optional(),
  /** The version someone reformatted into this one; a songbook conversion's own output has none (029). */
  reformatOf: z.string().optional(),
  /** The songbook conversion the parts came from, kept by later reformats (029). */
  positionConversion: zPositionConversion.optional(),
});
export const zScoreRevisionDoc = zScoreRevisionData.extend({
  uploadedAt: zTimestamp,
});
export type ScoreRevisionDoc = z.infer<typeof zScoreRevisionDoc>;

export const zNewScoreRevisionData = zScoreRevisionData.required({
  prevRevisionId: true,
  slug: true,
  metadata: true,
  origin: true,
});
export type NewScoreRevisionData = z.infer<typeof zNewScoreRevisionData>;

// Shape of `scores/{id}/revisions/{id}`, which flag-off code still reads. Kept
// in sync by dual-writes until the legacy subcollection is dropped (M9).
export const zLegacyRevisionData = zScoreRevisionData.extend({
  isLatest: z.boolean(),
});

export const zSongbookScoreEntry = z.object({
  type: z.literal("score"),
  scoreId: z.string(),
  order: z.number().int(),
  // Frozen when the revision is created, so every instrument's PDF shares the
  // numbering (collab-flow §2.6). Sections don't take a number.
  index: z.number().int().positive(),
});
export type SongbookScoreEntry = z.infer<typeof zSongbookScoreEntry>;

export const zSongbookSectionEntry = z.object({
  type: z.literal("section"),
  title: z.string(),
  order: z.number().int(),
});
export type SongbookSectionEntry = z.infer<typeof zSongbookSectionEntry>;

export const zSongbookEntry = z.discriminatedUnion("type", [
  zSongbookScoreEntry,
  zSongbookSectionEntry,
]);
export type SongbookEntry = z.infer<typeof zSongbookEntry>;

// Legacy books have no stored PDFs. Their first edit freezes the previously
// public version here before moving currentRevisionId.
const zSongbookPublication = z.object({
  revisionId: z.string(),
  revisionNumber: z.number().int().positive(),
});
export const zSongbookPdfPublication = zSongbookPublication.extend({
  urls: z.record(zInstrument, z.string().url().regex(/^https?:\/\//)),
});
export type SongbookPdfPublication = z.infer<typeof zSongbookPdfPublication>;

export const zSongbookData = z.object({
  title: z.string(),
  projectId: z.string(),
  // Unique within the project and fixed at creation: the id is
  // `${projectId}~${slug}` and public URLs use it.
  slug: z.string(),
  currentRevisionId: z.string(),
  isPublished: z.boolean(),
  // Last successful publication. Unpublishing doesn't revoke its downloads.
  publication: zSongbookPdfPublication.partial({ urls: true }).optional(),
});
export const zSongbookDoc = zSongbookData.extend({
  createdAt: zTimestamp,
  updatedAt: zTimestamp,
  deletedAt: zTimestamp.nullable(),
});
export type SongbookDoc = z.infer<typeof zSongbookDoc>;

// How the songbook prints (037): per revision, like covers, so a printed
// version never changes silently. Absent on older revisions = the defaults.
export const zSongbookPrintSettings = z.object({
  // Instruments whose missing parts are filled with their fallback's.
  fallbacks: z.array(zInstrument),
  backSheetPageNumber: z.boolean(),
  antiAssedioPages: z.boolean(),
  // The trumpet's back page, where a song has an old pirata (029): the number page,
  // or the old pirata of the same song. Absent = the number page.
  trumpetBack: z.enum(["number", "legacy"]).optional(),
});
export type SongbookPrintSettings = z.infer<typeof zSongbookPrintSettings>;

// A cover as uploaded for print, at most A4 at 300 dpi, with `web`, a small
// copy for pages to show. Covers saved before the copy existed lack `web`.
export const zCoverFile = zStorageFile.extend({
  web: zStorageFile.optional(),
});
export type CoverFile = z.infer<typeof zCoverFile>;

export const zSongbookRevisionContent = z.object({
  // Structure: which scores, in what order, under which sections. Admin-only.
  entries: z.array(zSongbookEntry),
  // Which revision of each score is used, keyed by score id. Editors may
  // change only this (collab-flow §5.5), which is why it isn't in `entries`.
  pins: z.record(z.string()),
  // Per-instrument cover image. Admin-only.
  covers: z.record(zInstrument, zCoverFile),
  // Print settings. Admin-only; carried over by every other write.
  print: zSongbookPrintSettings.optional(),
  /** Immutable starting revision for position conversion reruns; not inherited by duplicates. */
  fingeringBaseRevisionId: z.string().optional(),
});
export type SongbookRevisionContent = z.infer<typeof zSongbookRevisionContent>;

export const zSongbookRevisionData = zSongbookRevisionContent.extend({
  revisionNumber: z.number().int().positive(),
  prevRevisionId: z.string().nullable(),
  createdBy: z.string(),
  note: z.string(),
});
export const zSongbookRevisionDoc = zSongbookRevisionData.extend({
  createdAt: zTimestamp,
});
export type SongbookRevisionDoc = z.infer<typeof zSongbookRevisionDoc>;

/** A point on one page of one part, normalized to the page's size. */
export const zCommentAnchor = z.object({
  partName: z.string(),
  page: z.number().int().positive(),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
});
export type CommentAnchor = z.infer<typeof zCommentAnchor>;

/**
 * A comment on one score version (collab-flow §2.4). Threads are one level
 * deep: roots may point at a spot (`anchor`) or at the version as a whole
 * (`null`); replies have a `parentId` and no anchor. There is no "resolved"
 * state — a new version starts with no comments.
 */
export const zReviewCommentData = z.object({
  authorId: z.string(),
  // Denormalized from Firebase Auth when written; may go stale on rename.
  authorName: z.string(),
  body: z.string().min(1).max(5000),
  parentId: z.string().nullable(),
  anchor: zCommentAnchor.nullable(),
});
export const zReviewCommentDoc = zReviewCommentData.extend({
  createdAt: zTimestamp,
  updatedAt: zTimestamp,
  deletedAt: zTimestamp.nullable(),
});
export type ReviewCommentDoc = z.infer<typeof zReviewCommentDoc>;


export const zUserProjectInvitationData = z.object({
  fromUserId: z.string(),
  toUserId: z.string(),
  projectId: z.string(),
  role: zInvitableRole,
  accepted: z.boolean().nullable(),
  // Denormalized: neither side can read the other's user record.
  projectTitle: z.string(),
  fromDisplayName: z.string(),
  toDisplayName: z.string(),
});
export const zUserProjectInvitationDoc = zUserProjectInvitationData.extend({
  createdAt: zTimestamp,
  updatedAt: zTimestamp,
  deletedAt: zTimestamp.nullable(),
});
export type UserProjectInvitationDoc = z.infer<typeof zUserProjectInvitationDoc>;

export const zSignupProjectInvitationDoc = z.object({
  email: z.string(),
  role: zInvitableRole,
  createdAt: zTimestamp,
});
