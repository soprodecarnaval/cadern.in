// SDK-free contract shared by the callable and the web app.
export const ADMIN_SECTIONS = [
  "scores", "projects", "songbooks", "users",
] as const;
export type AdminSection = typeof ADMIN_SECTIONS[number];

type AdminRowBase = { id: string; name: string | null; date: number | null };
type ProjectSummary = { project: { id: string; name: string | null } };

export type AdminScore = AdminRowBase & ProjectSummary & {
  composer: string | null;
  published: boolean;
  versions: number | null;
  forkedFrom: {
    scoreId: string;
    name: string | null;
    revisionId: string;
    version: number | null;
  } | null;
};

export type AdminProject = AdminRowBase & {
  slug: string;
  ownerName: string | null;
  members: number | null;
};
export type AdminSongbook = AdminRowBase & ProjectSummary & {
  published: boolean;
};
export type AdminUser = AdminRowBase & { siteAccount: boolean };

export type AdminSongbookUnpublishResult = { updatedAt: number | null };

export type AdminData =
  | { section: "scores"; rows: AdminScore[] }
  | { section: "projects"; rows: AdminProject[] }
  | { section: "songbooks"; rows: AdminSongbook[] }
  | { section: "users"; rows: AdminUser[] };
