import { Page } from "../../../atoms/Page";
import { printOptions, publishedPdfUrls } from "../../../../lib/songbookPrint";
import { useEffect, useState } from "react";
import { Alert, Spinner } from "react-bootstrap";
import { useParams, useSearchParams } from "react-router-dom";

import type { WithId } from "../../../../lib/db";
import type { SongbookDoc, SongbookRevisionDoc } from "../../../../../types/docs";
import type { NumberedSongbookItemViewModel } from "../../../../../types/viewModels";
import { fromSongbookRevision, publishedSongbookRevisionId, readerRevisionId } from "../../../../lib/songbook";
import { buildSongbookSections } from "../../../../lib/pdfGeneration";
import { isReviewer, type Role } from "../../../../lib/roles";
import { Badge } from "../../../atoms/Badge";
import { ProjectBreadcrumb } from "../../../components/navigation/ProjectBreadcrumb";
import { useDocumentTitle } from "../../../components/navigation/useDocumentTitle";

interface Loaded {
  songbook: WithId<SongbookDoc>;
  revision: WithId<SongbookRevisionDoc>;
  items: NumberedSongbookItemViewModel[];
  // Missing if the project could not be read: the breadcrumb shows its slug.
  projectTitle?: string;
}

// Members also read an unpublished songbook and its earlier versions
// (?versao=); the security rules allow both only to them.
async function load(
  projectId: string,
  slug: string,
  member: boolean,
  revisionId: string | null,
  services: SongbookPageServices,
): Promise<Loaded | null> {
  const [songbook, project] = await Promise.all([
    services.getSongbook(projectId, slug).catch(() => null),
    services.getProjectBySlug(projectId).catch(() => null),
  ]);
  if (!songbook || songbook.deletedAt || (!member && !songbook.isPublished)) {
    return null;
  }
  const revision = await services
    .getSongbookRevision(
      songbook.id,
      (member ? revisionId : null) ?? readerRevisionId(songbook),
    )
    .catch(() => null);
  if (!revision) {
    return null;
  }
  const items = fromSongbookRevision(
    revision,
    await services.loadPinnedScores(revision),
  );
  return { songbook, revision, items, projectTitle: project?.title };
}

/**
 * Public reader for a published songbook: its published revision only, no
 * review history (008). For reading only: editing, managing and duplicating
 * are on the project's page and in the member workspace (/gerenciar).
 */
export type SongbookPageServices = {
  generateSongbookPdfs: typeof import("../../../../lib/generateSongbookPdfs").generateSongbookPdfs;
} & Pick<
  typeof import("../../../../lib/db"),
  "getSongbook" | "getSongbookRevision" | "getProjectBySlug"
> & {
    loadPinnedScores: typeof import("../../../../lib/songbookScores").loadPinnedScores;
  };

export function SongbookPageView({
  services,
  components,
  role,
}: {
  services: SongbookPageServices;
  // The viewer's role in the songbook's project, for the breadcrumb.
  role?: Role | "loading";
  components: {
    SongbookReader: typeof import("../../../components/songbooks/reader/SongbookReader").SongbookReader;
  };
}) {
  const { slug: projectId, songbookSlug } = useParams<{
    slug: string;
    songbookSlug: string;
  }>();
  const [searchParams] = useSearchParams();
  const revisionParam = searchParams.get("versao");
  const [loaded, setLoaded] = useState<Loaded | null | "loading">("loading");
  const page = typeof loaded === "object" ? loaded : null;
  useDocumentTitle(page?.songbook.title, page?.projectTitle);
  const myRole = role === "loading" ? undefined : role;
  const member = isReviewer(myRole);

  // Waits for the role: what a member may read differs.
  useEffect(() => {
    if (!projectId || !songbookSlug || role === "loading") {
      return;
    }
    setLoaded("loading");
    void load(projectId, songbookSlug, member, revisionParam, services).then(setLoaded);
  }, [projectId, songbookSlug, role, member, revisionParam, services]);

  if (loaded === "loading") {
    return (
      <Page className="mt-4">
        <Spinner animation="border" />
      </Page>
    );
  }
  if (!loaded) {
    return (
      <Page className="mt-4">
        <Alert variant="danger">Caderninho não encontrado.</Alert>
      </Page>
    );
  }

  const { songbook, revision, items } = loaded;
  const isPublic = revision.id === publishedSongbookRevisionId(songbook);
  const pdfUrls = publishedPdfUrls(songbook, revision.id);
  const actions = (
    <ProjectBreadcrumb
      member={member}
      project={{ id: songbook.projectId, title: loaded.projectTitle }}
      songbook={{ slug: songbook.slug, title: songbook.title }}
    />
  );
  return (
    <components.SongbookReader
      title={songbook.title}
      badges={
        <>
          {!songbook.isPublished && <Badge variant="muted">não publicado</Badge>}
          {!isPublic && songbook.isPublished && <Badge variant="muted">prévia da v{revision.revisionNumber}</Badge>}
          {!isPublic && revision.id !== songbook.currentRevisionId && (
            <Badge variant="accent">versão antiga</Badge>
          )}
        </>
      }
      items={items}
      fingeringOrigin={revision.fingeringBaseRevisionId ? { songbookId: songbook.id, baseRevisionId: revision.fingeringBaseRevisionId } : undefined}
      actions={actions}
      pdfUrls={pdfUrls}
      onDownloadPdf={pdfUrls ? undefined : (instrument) =>
        services.generateSongbookPdfs({
          sections: buildSongbookSections(items),
          instruments: [instrument],
          title: songbook.title,
          covers: { [instrument]: revision.covers[instrument]?.url ?? "" },

          carnivalMode: false,
          // The version's saved print settings (038).
          ...printOptions(revision, songbook.id),
        })
      }
    />
  );
}
