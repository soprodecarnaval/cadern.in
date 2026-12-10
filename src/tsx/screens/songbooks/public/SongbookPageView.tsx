import { Page } from "../../../atoms/Page";
import { printOptions } from "../../../../lib/songbookPrint";
import { useEffect, useState } from "react";
import { Alert, Spinner } from "react-bootstrap";
import { useParams } from "react-router-dom";

import type { WithId } from "../../../../lib/db";
import type { SongbookDoc, SongbookRevisionDoc } from "../../../../../types/docs";
import type { NumberedSongbookItemViewModel } from "../../../../../types/viewModels";
import { fromSongbookRevision } from "../../../../lib/songbook";
import { buildSongbookSections } from "../../../../lib/pdfGeneration";
import { isReviewer, type Role } from "../../../../lib/roles";
import { ProjectBreadcrumb } from "../../../components/navigation/ProjectBreadcrumb";

interface Loaded {
  songbook: WithId<SongbookDoc>;
  revision: WithId<SongbookRevisionDoc>;
  items: NumberedSongbookItemViewModel[];
}

async function load(
  projectId: string,
  slug: string,
  services: SongbookPageServices,
): Promise<Loaded | null> {
  const songbook = await services.getSongbook(projectId, slug);
  if (!songbook || songbook.deletedAt || !songbook.isPublished) {
    return null;
  }
  const revision = await services
    .getSongbookRevision(songbook.id, songbook.currentRevisionId)
    .catch(() => null);
  if (!revision) {
    return null;
  }
  const items = fromSongbookRevision(
    revision,
    await services.loadPinnedScores(revision),
  );
  return { songbook, revision, items };
}

/**
 * Public reader for a published songbook: its current revision only, no
 * review history (008). For reading only: editing, managing and duplicating
 * are on the project's page.
 */
export type SongbookPageServices = {
  generateSongbookPdfs: typeof import("../../../../lib/generateSongbookPdfs").generateSongbookPdfs;
} & Pick<
  typeof import("../../../../lib/db"),
  "getSongbook" | "getSongbookRevision"
> & {
    loadPinnedScores: typeof import("../../../../lib/songbookScores").loadPinnedScores;
    /** Counts the visit, for the Biblioteca's "Mais acessados" order. */
    recordSongbookAccess?: (songbookId: string) => void;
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
  const [loaded, setLoaded] = useState<Loaded | null | "loading">("loading");

  useEffect(() => {
    if (!projectId || !songbookSlug) {
      return;
    }
    setLoaded("loading");
    void load(projectId, songbookSlug, services).then((result) => {
      setLoaded(result);
      if (result) {
        services.recordSongbookAccess?.(result.songbook.id);
      }
    });
  }, [projectId, songbookSlug, services]);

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
  const myRole = role === "loading" ? undefined : role;
  const actions = (
    <ProjectBreadcrumb
      member={isReviewer(myRole)}
      project={{ id: songbook.projectId }}
      songbook={{ slug: songbook.slug, title: songbook.title }}
    />
  );
  return (
    <components.SongbookReader
      title={songbook.title}
      items={items}
      actions={actions}
      onDownloadPdf={(instrument) =>
        services.generateSongbookPdfs({
          sections: buildSongbookSections(items),
          instruments: [instrument],
          title: songbook.title,
          covers: { [instrument]: revision.covers[instrument]?.url ?? "" },

          carnivalMode: false,
          // The version's saved print settings (038).
          ...printOptions(revision),
        })
      }
    />
  );
}
