import { Select } from "../../../atoms/Select";
import { Page } from "../../../atoms/Page";
import { List } from "../../../atoms/List";
import { Input } from "../../../atoms/Input";
import { Modal } from "../../../atoms/Modal";
import { Button } from "../../../atoms/Button";
import { CardPointerSensor } from "../../../../lib/cardPointerSensor";
import { useDraggable, useDroppable } from "@dnd-kit/react";
import { useEffect, useMemo, useState } from "react";
import { Alert, Form, Spinner, Table } from "react-bootstrap";
import { BsArrowUpRight, BsChevronDown, BsChevronRight, BsEye, BsGlobe } from "react-icons/bs";
import { TbPencil } from "react-icons/tb";
import { Badge } from "../../../atoms/Badge";
import {
  Link,
  useMatch,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";

import type { WithId } from "../../../../lib/db";
import type { PublicationServices } from "../../../../lib/publishSongbook";
import { SongbookPublicationButton } from "../../../components/songbooks/generation/SongbookPublicationButton";
import {
  ROUTE_PATTERNS,
  projectPath,
  publicSongbookPath,
  scorePath,
  songbookEditPath,
  songbookPath,
  songbookScorePath,
} from "../../../../lib/routes";
import { Link as ButtonLink } from "../../../atoms/Link";
import { uploadPath } from "../../../../lib/uploadPath";
import { FEATURE_FLAG_BROWSER_UPLOAD } from "../../../../featureFlags";
import { ConvertSongbookBanner, PirataBadge } from "../../../components/songbooks/ConvertSongbookBanner";
import { pirataStatus } from "../../../../lib/pirataStatus";
import {
  canDeleteSongbook,
  canDuplicateSongbook,
  canEditSongbook,
  canPublishSongbook,
  canRenameSongbook,
  canRepinSongbook,
  isEditor,
  isReviewer,
} from "../../../../lib/roles";
import { groupScoreVersions, scoreSongbookSources } from "../../../../lib/scorePicker";
import {
  REMOVED_SCORES_NOTE,
  fromSongbookRevision,
  hasNewerVersion,
  isSongbookSection,
  publishedSongbookRevisionId,
  readerRevisionId,
  repinnedContent,
  songbookScoreVersionLabel,
  toSongbookRevisionContent,
} from "../../../../lib/songbook";

import type {
  ScoreDoc,
  SongbookDoc,
  SongbookRevisionDoc,
} from "../../../../../types/docs";
import type {
  NumberedSongbookItemViewModel,
  NumberedSongbookScoreViewModel,
  ScoreViewModel,
  SongbookItemViewModel,
} from "../../../../../types/viewModels";
import { resolveScoreMetadata } from "../../../../lib/scoreMetadata";
import { toScoreViewModel } from "../../../../lib/viewModels";

import { AddButton } from "../../../components/scores/AddButton";
import { DragHandle } from "../../../components/songbooks/editor/DragHandle";

import { substringRange } from "../../../../lib/highlight";

import { SongbookDragProvider } from "../../../components/songbooks/editor/SongbookDragProvider";
import { ColumnDivider, type CollapsedSide } from "../../../components/songbooks/editor/ColumnDivider";
import "./SongbookContents.css";
import "./SongbookEditColumns.css";
import { SearchField } from "../../builder/search/SearchField";
import { createCollectionSearch } from "../../../../lib/collectionSearch";
import { PaginationBar } from "../../../components/pagination/PaginationBar";
import { SortMenuButton } from "../../../components/songbooks/editor/toolbar/SortMenuButton";
import { DEFAULT_SORT, parseSortValue } from "../../../components/scores/sortOptions";
import { FilterMenuButton } from "../../builder/search/FilterMenuButton";
import {
  filterCount,
  filterOptions,
  filterScores,
  NO_FILTERS,
  type ResultsFilters,
} from "../../builder/search/resultsFilter";
import { sortByColumn } from "../../../../utils/sort";
import { SongbookEditorList, SongbookEditorToolbar } from "../../../components/songbooks/editor/SongbookEditor";
import { useSongbookEditor } from "../../../components/songbooks/editor/useSongbookEditor";

import { ProjectBreadcrumb } from "../../../components/navigation/ProjectBreadcrumb";
import { useDocumentTitle } from "../../../components/navigation/useDocumentTitle";
import {
  DuplicateSongbookButton,
  type DuplicateSongbookButtonServices,
} from "../../../components/songbooks/DuplicateSongbookButton";
import {
  SongbookNewVersionsModal,
  type SongbookNewVersionsModalServices,
} from "../../../components/songbooks/new-versions/SongbookNewVersionsModal";

interface Loaded {
  songbook: WithId<SongbookDoc>;
  revision: WithId<SongbookRevisionDoc>;
  items: NumberedSongbookItemViewModel[];
  // Missing if the project could not be read: the breadcrumb shows its slug.
  projectTitle?: string;
}

async function load(
  projectId: string,
  slug: string,
  revisionId: string | null,
  services: SongbookManagePageServices,
): Promise<Loaded | null> {
  const [songbook, project] = await Promise.all([
    services.getSongbook(projectId, slug),
    services.getProjectBySlug(projectId).catch(() => null),
  ]);
  if (!songbook || songbook.deletedAt) {
    return null;
  }
  const revision = await services
    .getSongbookRevision(songbook.id, revisionId ?? songbook.currentRevisionId)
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
 * Member workspace for a songbook: edit, re-pin, publish, delete, history —
 * the owning project's membership gates all of it, checked below before any
 * of this ever loads (008). The public reader lives in SongbookPageView.
 */
export type SongbookManagePageServices = PublicationServices & {
  convertSongbook?: typeof import("../../../../lib/convertSongbookBrowser").convertSongbookInBrowser;
} & Pick<
  typeof import("../../../../lib/db"),
  | "createSongbookRevision"
  | "getAllProjects"
  | "getAllScores"
  | "getProjectScores"
  | "getProjectSongbooks"
  | "getMemberRole"
  | "getScoreRevision"
  | "getSongbook"
  | "getSongbookRevision"
  | "getProjectBySlug"
  | "getSongbookRevisions"
  | "renameSongbook"
  | "unpublishSongbook"
  | "softDeleteSongbook"
  | "swapSongbookEntryToFork"
> & {
    loadPinnedScores: typeof import("../../../../lib/songbookScores").loadPinnedScores;
  } & DuplicateSongbookButtonServices
  & SongbookNewVersionsModalServices;

export function SongbookManagePageView({
  services,
  currentUser,
  role,
  components,
  browserUpload = FEATURE_FLAG_BROWSER_UPLOAD,
}: {
  services: SongbookManagePageServices;
  currentUser: import("firebase/auth").User | null;
  role: import("../../../../lib/roles").Role | "loading";
  /** Editar's "Enviar partitura"; the browser upload flag by default. */
  browserUpload?: boolean;
  components: {
    ScoreCard: typeof import("../../../components/scores/card/ScoreCard").ScoreCard;
    SongbookPrintSettingsSection: typeof import("../../../components/songbooks/generation/SongbookPrintSettingsSection").SongbookPrintSettingsSection;
  };
}) {
  const { slug: projectId, songbookSlug } = useParams<{
    slug: string;
    songbookSlug: string;
  }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const revisionParam = searchParams.get("versao");
  const onEditRoute = useMatch(ROUTE_PATTERNS.songbookEdit) !== null;
  const navigate = useNavigate();
  const [loaded, setLoaded] = useState<Loaded | null | "loading">("loading");
  const page = typeof loaded === "object" ? loaded : null;
  useDocumentTitle(page?.songbook.title, page?.projectTitle);
  const [reloads, setReloads] = useState(0);
  // Opened from the badge, for administrators to convert every song again (029).
  const [reconvertOpen, setReconvertOpen] = useState(false);
  const [forks, setForks] = useState<Map<string, string>>(new Map());
  // Sections open in the list of songs, by key: all start folded. Kept here
  // since a re-pin reloads the list.
  const [openSections, setOpenSections] = useState<ReadonlySet<string>>(new Set());
  // "Novas versões": open, and the score a row's badge asked for. `opened`
  // remounts it on each open, so it starts with nothing checked.
  const [newVersions, setNewVersions] = useState<{
    show: boolean;
    focusScoreId: string | null;
    opened: number;
  }>({ show: false, focusScoreId: null, opened: 0 });

  // Membership of the songbook's owning project, not just a role check in
  // the UI: a non-member never triggers the loads below (008).
  const isMember = role !== "loading" && isReviewer(role);

  useEffect(() => {
    if (!projectId || !songbookSlug || !isMember) {
      return;
    }
    setLoaded("loading");
    void load(projectId, songbookSlug, revisionParam, services).then(setLoaded);
  }, [projectId, songbookSlug, revisionParam, reloads, services, isMember]);

  // This project's forks, by the score they derive from.
  useEffect(() => {
    if (!projectId || !isMember) {
      setForks(new Map());
      return;
    }
    void services
      .getProjectScores(projectId)
      .then((scores) =>
        setForks(
          new Map(
            scores.flatMap((s) =>
              s.forkedFrom ? [[s.forkedFrom.scoreId, s.id] as const] : [],
            ),
          ),
        ),
      );
  }, [projectId, isMember, reloads, services]);

  if (role === "loading") {
    return (
      <Page className="mt-4">
        <Spinner animation="border" />
      </Page>
    );
  }

  if (!isMember) {
    return (
      <Page className="mt-4">
        <Alert variant="warning">
          Você não é membro deste projeto.{" "}
          {projectId && songbookSlug && (
            <Link to={publicSongbookPath(projectId, songbookSlug)}>
              Ver caderninho público
            </Link>
          )}
        </Alert>
      </Page>
    );
  }

  if (loaded === "loading") {
    return (
      <Page className="mt-4">
        <Spinner animation="border" />
      </Page>
    );
  }
  if (!loaded || !projectId) {
    return (
      <Page className="mt-4">
        <Alert variant="danger">Caderninho não encontrado.</Alert>
      </Page>
    );
  }

  const { songbook, revision, items } = loaded;
  // Editing has its own address (/editar); leaving it replaces the entry.
  const setEditing = (on: boolean) => {
    void navigate(
      {
        pathname: on
          ? songbookEditPath(projectId, songbook.slug)
          : songbookPath(projectId, songbook.slug),
        search: searchParams.toString(),
      },
      { replace: !on },
    );
  };
  // Saved print settings make a version of their own: reload without the
  // spinner, which would unmount the section and drop its unsaved changes.
  const refreshQuietly = () => {
    void load(projectId, songbook.slug, revisionParam, services).then(setLoaded);
  };
  const handleEditDone = (saved: boolean) => {
    setEditing(false);
    if (saved) {
      setReloads((n) => n + 1);
    }
  };
  const isCurrent = revision.id === songbook.currentRevisionId;
  const editing = isCurrent && canEditSongbook(role) && onEditRoute;
  const stale = items.filter(
    (i): i is NumberedSongbookScoreViewModel =>
      !isSongbookSection(i) && hasNewerVersion(i),
  );
  const canRepin = isCurrent && canRepinSongbook(role);

  // One songbook version for the scores checked in "Novas versões". Reloads
  // without the spinner, which would unmount the modal, and only resolves
  // after it: a next save must start from this version, not the one before.
  // Resolves to the new version's number for its confirmation. Only creating
  // the version can fail the save: once it exists, a failed read or reload
  // must not report "nothing changed", which would invite a duplicate.
  const handleRepin = async (scoreIds: string[], written: string) => {
    if (!currentUser) {
      throw new Error("Not signed in");
    }
    const { content, note } = repinnedContent(revision, items, scoreIds, written);
    const id = await services.createSongbookRevision(songbook.id, content, {
      createdBy: currentUser.uid,
      note,
    });
    const expected = revision.revisionNumber + 1;
    try {
      const created = await services.getSongbookRevision(songbook.id, id);
      setLoaded(await load(projectId, songbook.slug, revisionParam, services));
      return created?.revisionNumber ?? expected;
    } catch {
      refreshQuietly();
      return expected;
    }
  };
  const openNewVersions = (focusScoreId: string | null) =>
    setNewVersions((current) => ({
      show: true,
      focusScoreId,
      opened: current.opened + 1,
    }));

  const handleSwap = async (scoreId: string, forkId: string) => {
    await services.swapSongbookEntryToFork(songbook.id, scoreId, forkId);
    setReloads((n) => n + 1);
  };

  // Waits for the reload, so the header shows the new title as it closes.
  const handleRename = async (title: string) => {
    await services.renameSongbook(songbook.id, title);
    setLoaded(await load(projectId, songbook.slug, revisionParam, services));
  };

  // The move to position piratas (029): a banner while songs are on the old one, then a badge.
  const pirata = pirataStatus(revision, items);
  const canConvert = canEditSongbook(role) && browserUpload && !!currentUser && !!services.convertSongbook;
  const canReconvert = isCurrent && pirata.kind === "converted" && pirata.songs > 0 && canConvert;
  const showPirataBanner = isCurrent && browserUpload &&
    ((pirata.kind === "pending" && isEditor(role)) || (canReconvert && reconvertOpen));
  const showConvertedVersion = () => {
    setReconvertOpen(false);
    if (revisionParam) {
      const next = new URLSearchParams(searchParams);
      next.delete("versao");
      setSearchParams(next, { replace: true });
    } else {
      setReloads((n) => n + 1);
    }
  };

  const publicPath = publicSongbookPath(projectId, songbook.slug);
  const publishedId = publishedSongbookRevisionId(songbook);
  const publishedNumber = songbook.publication?.revisionNumber ?? (isCurrent ? revision.revisionNumber : null);
  const previewPath = `${publicPath}?versao=${encodeURIComponent(revision.id)}`;

  return (
    <Page className="mt-4">
      <ProjectBreadcrumb
        member={isMember}
        project={{ id: songbook.projectId, title: loaded.projectTitle }}
        songbook={{ slug: songbook.slug, title: songbook.title, member: true }}
      />
      <div className="d-flex flex-wrap align-items-baseline gap-2 mb-3">
        <SongbookTitle
          title={songbook.title}
          canRename={!editing && canRenameSongbook(role)}
          onRename={handleRename}
        />
        {/* What changed in it shows in Histórico, not here. */}
        <span className="text-muted">v{revision.revisionNumber}</span>
        {!isCurrent && <Badge variant="muted">versão antiga</Badge>}
        {!publishedId ? <Badge variant="muted">não publicado</Badge> : !editing && (
          <Link to={publicPath} className="songbook-reader-link" target="_blank" rel="noopener">
            <BsGlobe aria-hidden /> Versão publicada{publishedNumber && `: v${publishedNumber}`} <BsArrowUpRight aria-hidden />
          </Link>
        )}
        {pirata.kind === "converted" && (canReconvert
          ? <PirataBadge expanded={reconvertOpen} onToggle={() => setReconvertOpen(!reconvertOpen)} />
          : <PirataBadge />)}
        {/* At the right edge; not while editing: the breadcrumb leads back. */}
        {!editing && (
          <Link to={previewPath} className="songbook-reader-link ms-md-auto">
            <BsEye aria-hidden /> Prévia da v{revision.revisionNumber}
          </Link>
        )}
      </div>

      {editing ? (
        <SongbookEditor
          services={services}
          currentUser={currentUser}
          components={components}
          projectId={projectId}
          songbook={songbook}
          initialItems={items}
          browserUpload={browserUpload}
          onDone={handleEditDone}
        />
      ) : (
        <>
          {showPirataBanner && (
            <ConvertSongbookBanner
              key={pirata.kind}
              status={pirata}
              revisionNumber={revision.revisionNumber}
              isPublished={songbook.isPublished}
              {...(canConvert && currentUser ? {
                onConvert: (onProgress, signal) => services.convertSongbook!({
                  songbookId: songbook.id, revisionId: revision.id, isPublished: songbook.isPublished,
                }, currentUser, { onProgress, signal, redo: pirata.kind === "converted" }),
              } : {})}
              onDone={showConvertedVersion}
              onClose={() => setReconvertOpen(false)}
            />
          )}
          {isCurrent && (
            // Duplicar, Editar, Publicar: each only for those allowed to.
            <div className="d-flex flex-wrap gap-2 mb-3">
              {canDuplicateSongbook(role) && (
                <DuplicateSongbookButton songbook={songbook} user={currentUser} services={services} />
              )}
              {canEditSongbook(role) && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setEditing(true)}
                >
                  Editar
                </Button>
              )}
              {canPublishSongbook(role) && (
                <SongbookPublicationButton
                  key={revision.id}
                  services={services}
                  songbook={songbook}
                  revision={revision}
                  items={items}
                  onChange={(updated) => setLoaded({ ...loaded, songbook: updated })}
                />
              )}
              {canRepin && stale.length > 0 && (
                <Button
                  size="sm"
                  variant="primary"
                  aria-haspopup="dialog"
                  onClick={() => openNewVersions(null)}
                >
                  Novas versões ({stale.length})
                </Button>
              )}
            </div>
          )}
          <SongbookContents
            projectId={songbook.projectId}
            songbookSlug={songbook.slug}
            items={items}
            openSections={openSections}
            onToggleSection={(key) =>
              setOpenSections((open) => {
                const next = new Set(open);
                if (!next.delete(key)) {next.add(key);}
                return next;
              })
            }
            showNewerVersions={isReviewer(role)}
            onOpenNewVersions={canRepin ? openNewVersions : undefined}
            forks={forks}
            onSwap={
              canRepin
                ? (scoreId, forkId) => void handleSwap(scoreId, forkId)
                : undefined
            }
          />
          {canRepin && (
            <SongbookNewVersionsModal
              key={newVersions.opened}
              services={services}
              projectId={songbook.projectId}
              stale={stale}
              show={newVersions.show}
              focusScoreId={newVersions.focusScoreId}
              onSave={handleRepin}
              onClose={() =>
                setNewVersions((current) => ({ ...current, show: false }))
              }
            />
          )}
          {/* Print settings (037): only for those who can edit. */}
          {isCurrent && canEditSongbook(role) && (
            <components.SongbookPrintSettingsSection
              key={songbook.id}
              songbook={songbook}
              revision={revision}
              items={items}
              onSaved={refreshQuietly}
            />
          )}
          {isReviewer(role) && (
            <SongbookHistory
              services={services}
              songbookId={songbook.id}
              currentRevisionId={songbook.currentRevisionId}
              publishedRevisionId={publishedId}
              shownRevisionId={revision.id}
            />
          )}
          {canDeleteSongbook(role) && (
            <DeleteSongbookSection
              services={services}
              songbook={songbook}
              onDeleted={() => void navigate(projectPath(projectId))}
            />
          )}
        </>
      )}
    </Page>
  );
}

/**
 * The songbook's title, with a pencil for the owner to rename it in place.
 * Only the title changes: the slug, and so its URLs, stay.
 */
function SongbookTitle({
  title,
  canRename,
  onRename,
}: {
  title: string;
  canRename: boolean;
  onRename: (title: string) => Promise<void>;
}) {
  // The name being typed; null when not renaming.
  const [draft, setDraft] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  if (draft === null) {
    return (
      <span className="d-inline-flex align-items-center gap-1">
        <h2 className="mb-0">{title}</h2>
        {canRename && (
          // The same pencil as Montar's section and song rows.
          <Button
            variant="text"
            className="p-0 lh-1"
            // The title's size (.ds-page h2), so the 1em pencil matches it.
            style={{ fontSize: "var(--ds-heading)" }}
            aria-label="Renomear caderninho"
            title="Renomear caderninho"
            onClick={() => {
              setDraft(title);
              setError("");
            }}
          >
            {/* Baseline shift: 2px up, to sit with the title's capitals. */}
            <TbPencil
              className="tabler-icon"
              aria-hidden="true"
              style={{ transform: "translateY(-2px)" }}
            />
          </Button>
        )}
      </span>
    );
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const next = draft.trim();
    if (!next) {
      setError("O nome não pode ficar vazio.");
      return;
    }
    if (next === title) {
      setDraft(null);
      return;
    }
    setPending(true);
    setError("");
    try {
      await onRename(next);
      setDraft(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro ao salvar");
    } finally {
      setPending(false);
    }
  };

  return (
    <Form
      onSubmit={(e) => void handleSave(e)}
      className="d-flex flex-wrap align-items-center gap-2"
    >
      <Form.Control
        as={Input}
        aria-label="Nome do caderninho"
        value={draft}
        autoFocus
        disabled={pending}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setDraft(null);
          }
        }}
        style={{ width: 320, maxWidth: "100%" }}
      />
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? <Spinner animation="border" size="sm" /> : "Salvar"}
      </Button>
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() => setDraft(null)}
      >
        Cancelar
      </Button>
      {error && (
        <div className="text-danger w-100" role="alert">
          {error}
        </div>
      )}
    </Form>
  );
}

/** Owner-only; asks for the title. The songbook's scores are untouched. */
function DeleteSongbookSection({
  services,

  songbook,
  onDeleted,
}: {
  services: SongbookManagePageServices;

  songbook: WithId<SongbookDoc>;
  onDeleted: () => void;
}) {
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const handleDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    setPending(true);
    setError("");
    try {
      await services.softDeleteSongbook(songbook.id);
      onDeleted();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro ao excluir");
      setPending(false);
    }
  };

  return (
    <section className="mt-5 border border-danger rounded p-3">
      <h5 className="text-danger">Zona de perigo</h5>
      <p className="mb-2">
        Excluir o caderninho não mexe nas partituras. Para confirmar, digite o
        título: <strong>{songbook.title}</strong>
      </p>
      <Form
        onSubmit={(e) => void handleDelete(e)}
        className="d-flex gap-2 align-items-start flex-wrap"
      >
        <Form.Control as={Input}
          value={confirmation}
          onChange={(e) => setConfirmation(e.target.value)}
          placeholder={songbook.title}
          style={{ width: 240 }}
        />
        <Button
          type="submit"
          variant="danger"
          disabled={pending || confirmation !== songbook.title}
        >
          {pending ? (
            <Spinner animation="border" size="sm" />
          ) : (
            "Excluir caderninho"
          )}
        </Button>
      </Form>
      {error && <div className="text-danger mt-2">{error}</div>}
    </section>
  );
}

function SongbookContents({
  projectId,
  songbookSlug,
  items,
  openSections,
  onToggleSection,
  showNewerVersions,
  onOpenNewVersions,
  forks,
  onSwap,
}: {
  projectId: string;
  songbookSlug: string;
  items: NumberedSongbookItemViewModel[];
  // By key; songs before the first section are always shown.
  openSections: ReadonlySet<string>;
  onToggleSection: (key: string) => void;
  // Members see which scores have a newer version than the one pinned; the
  // public sees the songbook as published.
  showNewerVersions: boolean;
  // Given to editors and up: "nova versão" opens "Novas versões" at the
  // score, to compare before updating; for the rest it links to the score.
  onOpenNewVersions?: (scoreId: string) => void;
  // This project's forks, by the score they derive from.
  forks: Map<string, string>;
  // Given to editors and up: replaces an entry's score with its fork.
  onSwap?: (scoreId: string, forkId: string) => void;
}) {
  const anyDeleted = items.some((i) => !isSongbookSection(i) && i.deleted);
  // Each item's section, and how many songs each section has.
  const sectionOf: (number | null)[] = [];
  const counts = new Map<number, number>();
  let current: number | null = null;
  items.forEach((item, i) => {
    if (isSongbookSection(item)) {current = i;}
    else if (current !== null) {counts.set(current, (counts.get(current) ?? 0) + 1);}
    sectionOf.push(current);
  });
  // Two sections may share a title: the position tells them apart.
  const sectionKey = (i: number) => {
    const section = items[i];
    return isSongbookSection(section) ? `${i}:${section.title}` : "";
  };
  return (
    <>
      <Table size="sm" className={anyDeleted ? "mb-1" : "mb-4"}>
        <tbody>
          {items.map((item, i) => {
            const section = sectionOf[i];
            const open = section === null || openSections.has(sectionKey(section));
            if (isSongbookSection(item)) {
              const count = counts.get(i) ?? 0;
              return (
                <tr key={`s-${i}`}>
                  <th colSpan={4}>
                    {count === 0 ? item.title : (
                      <button
                        type="button"
                        className="songbook-contents-section"
                        aria-expanded={open}
                        onClick={() => onToggleSection(sectionKey(i))}
                      >
                        {open ? <BsChevronDown aria-hidden="true" /> : <BsChevronRight aria-hidden="true" />}
                        {item.title}
                        {!open && (
                          <span className="songbook-contents-count">
                            {" "}· {count} música{count === 1 ? "" : "s"}
                          </span>
                        )}
                      </button>
                    )}
                  </th>
                </tr>
              );
            }
            return open && (
              <tr
                key={item.score.id}
                className={item.deleted ? "text-muted" : ""}
              >
                <td className="text-muted" style={{ width: 40 }}>
                  {item.index}
                </td>
                <td>
                  {item.deleted ? (
                    <s>{item.score.title}</s>
                  ) : (
                    <Link
                      to={songbookScorePath(
                        projectId,
                        songbookSlug,
                        item.score.id,
                      )}
                    >
                      {item.score.title}
                    </Link>
                  )}
                </td>
                <td className="text-muted">{item.score.composer}</td>
                <td className="text-end">
                  {!item.deleted && forks.has(item.score.id) && (
                    <>
                      <Link
                        to={scorePath(forks.get(item.score.id)!)}
                      >
                        <Badge variant="accent">
                          derivação disponível
                        </Badge>
                      </Link>
                      {onSwap && (
                        <Button
                          size="sm"
                          variant="text"
                          className="py-0"
                          onClick={() =>
                            onSwap(item.score.id, forks.get(item.score.id)!)
                          }
                        >
                          trocar pela derivação
                        </Button>
                      )}
                    </>
                  )}
                  {showNewerVersions && hasNewerVersion(item) && (
                    onOpenNewVersions ? (
                      <button
                        type="button"
                        className="songbook-contents-badge"
                        aria-haspopup="dialog"
                        aria-label={`nova versão de ${item.score.title}: comparar e atualizar`}
                        onClick={() => onOpenNewVersions(item.score.id)}
                      >
                        <Badge variant="accent">nova versão</Badge>
                      </button>
                    ) : (
                      <Link to={scorePath(item.score.id)}>
                        <Badge variant="accent">
                          nova versão
                        </Badge>
                      </Link>
                    )
                  )}
                  {/* The pinned version, last on the row's line, so every
                      row's version lines up on the right edge. */}
                  {songbookScoreVersionLabel(item, projectId) && (
                    <span className="text-muted small text-break ms-2">
                      {songbookScoreVersionLabel(item, projectId)}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      {anyDeleted && (
        <p className="text-muted small mb-4">{REMOVED_SCORES_NOTE}</p>
      )}
    </>
  );
}

function SongbookEditor({
  services,
  currentUser,
  components,

  projectId,
  songbook,
  initialItems,
  browserUpload,
  onDone,
}: {
  services: SongbookManagePageServices;
  currentUser: import("firebase/auth").User | null;
  components: {
    ScoreCard: typeof import("../../../components/scores/card/ScoreCard").ScoreCard;
    SongbookPrintSettingsSection: typeof import("../../../components/songbooks/generation/SongbookPrintSettingsSection").SongbookPrintSettingsSection;
  };

  projectId: string;
  songbook: WithId<SongbookDoc>;
  initialItems: SongbookItemViewModel[];
  browserUpload: boolean;
  onDone: (saved: boolean) => void;
}) {
  // Montar's Caderninho editor.
  const editor = useSongbookEditor(initialItems);
  const { items } = editor;
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  // Partituras (left) or Caderninho (right) hidden by the column divider.
  const [collapsed, setCollapsed] = useState<CollapsedSide>(null);
  // The toolbar's save button opens "Salvar versão", with its note.
  const [showSave, setShowSave] = useState(false);
  // Montar's search, over the scores Partituras offers.
  const [query, setQuery] = useState("");
  // "Enviar partitura" leaves the page: confirm first when there are changes.
  const [confirmSend, setConfirmSend] = useState(false);
  const navigate = useNavigate();
  // A songbook without a score: the send adds the score to its end.
  const sendPath = uploadPath({ projectId: songbook.projectId, songbookId: songbook.id });
  const sendAction = browserUpload && (
    <ButtonLink
      to={sendPath}
      variant="secondary"
      onClick={(e) => {
        if (editor.history.canUndo) {
          e.preventDefault();
          setConfirmSend(true);
        }
      }}
    >
      Enviar partitura
    </ButtonLink>
  );

  const handleSave = async () => {
    if (!currentUser) {
      return;
    }
    setPending(true);
    setError("");
    try {
      // Covers belong to each version: carry over the current one's. Read
      // fresh, since saving a cover on this page makes a version of its own.
      const latest = await services.getSongbook(songbook.projectId, songbook.slug);
      const current = latest && await services.getSongbookRevision(
        songbook.id,
        latest.currentRevisionId,
      );
      if (!current) {
        // Saving without them would drop the covers.
        throw new Error("Não foi possível ler a versão atual. Tente novamente.");
      }
      await services.createSongbookRevision(
        songbook.id,
        toSongbookRevisionContent(items, current.covers),
        {
          createdBy: currentUser.uid,
          note: note.trim(),
        },
      );
      onDone(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro ao salvar");
      setPending(false);
    }
  };

  return (
    <>
      <SongbookDragProvider
        songbookRef={editor.listRef}
        onAddAt={editor.add}
        onRemove={editor.remove}
      >
        <div
          className={
            collapsed
              ? `songbook-edit-columns is-${collapsed}-collapsed`
              : "songbook-edit-columns"
          }
        >
          {/* As on Montar: the search box and the toolbar share the top row,
              Partituras and the Caderninho the one below. */}
          <div className="songbook-edit-cell songbook-edit-search">
            <SearchField value={query} onChange={setQuery} />
          </div>
          <div className="songbook-edit-cell songbook-edit-toolbar">
            <SongbookEditorToolbar
              editor={editor}
              saveLabel="Salvar versão"
              canSave
              onSave={() => setShowSave(true)}
            />
          </div>
          <div className="songbook-edit-cell songbook-edit-picker">
            <ScorePicker
              services={services}
              currentUser={currentUser}
              components={components}
              projectId={projectId}
              selected={items}
              query={query}
              onAdd={(score) => editor.add(score)}
            />
          </div>
          <ColumnDivider
            collapsed={collapsed}
            onChange={setCollapsed}
            leftLabel="Partituras"
            rightLabel="Caderninho"
          />
          <div className="songbook-edit-cell songbook-edit-songbook">
            <SongbookEditorList
              editor={editor}
              Card={components.ScoreCard}
              countAction={
                <>
                  {sendAction}
                  {/* Leaves editing without saving; at the right edge. */}
                  <Button className="ms-auto" variant="secondary" onClick={() => onDone(false)}>
                    Cancelar
                  </Button>
                </>
              }
            />
          </div>
        </div>
      </SongbookDragProvider>
      <Modal
        show={confirmSend}
        onHide={() => setConfirmSend(false)}
        aria-labelledby="songbook-send-score-title"
        centered
      >
        <Modal.Header closeButton closeLabel="Fechar">
          <Modal.Title id="songbook-send-score-title">Enviar partitura</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          As mudanças não salvas neste caderninho serão perdidas. A partitura
          enviada é adicionada ao final da versão salva.
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={() => setConfirmSend(false)}>
            Continuar editando
          </Button>
          <Button onClick={() => void navigate(sendPath)}>
            Descartar e enviar
          </Button>
        </Modal.Footer>
      </Modal>
      <Modal
        show={showSave}
        onHide={() => { if (!pending) { setShowSave(false); } }}
        aria-labelledby="songbook-save-version-title"
        centered
      >
        <Modal.Header closeButton closeLabel="Fechar">
          <Modal.Title id="songbook-save-version-title">Salvar versão</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <Form.Control as={Input}
            aria-label="O que mudou nesta versão? (opcional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="O que mudou nesta versão? (opcional)"
            autoFocus
          />
          {error && <div className="text-danger mt-2" role="alert">{error}</div>}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" disabled={pending} onClick={() => setShowSave(false)}>
            Cancelar
          </Button>
          <Button disabled={pending} onClick={() => void handleSave()}>
            {pending ? <Spinner animation="border" size="sm" /> : "Salvar versão"}
          </Button>
        </Modal.Footer>
      </Modal>
    </>
  );
}

interface PickerScore {
  doc: WithId<ScoreDoc>;
  title: string;
  composer: string;
  tags: string[];
  projectTitle: string;
  songbooks: string[];
}

// Scores per page, as Montar's Resultados.
const PICKER_PAGE_SIZE = 10;

/**
 * Linked scores are grouped per project, with the newest descendant first.
 */
function ScorePicker({
  services,
  currentUser,
  components,

  projectId,
  selected,
  query,
  onAdd,
}: {
  services: SongbookManagePageServices;
  currentUser: import("firebase/auth").User | null;
  components: {
    ScoreCard: typeof import("../../../components/scores/card/ScoreCard").ScoreCard;
    SongbookPrintSettingsSection: typeof import("../../../components/songbooks/generation/SongbookPrintSettingsSection").SongbookPrintSettingsSection;
  };

  projectId: string;
  selected: SongbookItemViewModel[];
  /** What the search box above holds. */
  query: string;
  onAdd: (score: ScoreViewModel) => void;
}) {
  const uid = currentUser?.uid;
  const [groups, setGroups] = useState<PickerScore[][] | null>(null);
  const [error, setError] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  // A new search starts on the first page.
  useEffect(() => setCurrentPage(1), [query]);
  // Montar's search over every version, also matching songbook names.
  const versionSearch = useMemo(() => {
    const versions = (groups ?? []).flatMap((versions, group) =>
      versions.map((version) => ({ ...version, group })));
    return createCollectionSearch(versions, ["songbooks"]);
  }, [groups]);
  // Montar's "Filtrar" and "Ordenar por", beside the pages.
  const [filters, setFilters] = useState<ResultsFilters>(NO_FILTERS);
  const [sortValue, setSortValue] = useState(DEFAULT_SORT);

  useEffect(() => {
    let cancelled = false;
    setGroups(null);
    setError("");
    void (async () => {
      const [docs, projects] = await Promise.all([
        services.getAllScores(),
        services.getAllProjects(),
      ]);
      const books = (
        await Promise.all(
          projects.map(async (project) => {
            const role = uid
              ? await services.getMemberRole(project.id, uid)
              : undefined;
            const publishedOnly = !isReviewer(role);
            const books = await services.getProjectSongbooks(project.id, { publishedOnly });
            return books.map((book) => ({
              book,
              revisionId: publishedOnly ? readerRevisionId(book) : book.currentRevisionId,
            }));
          }),
        )
      ).flat();
      const sources = scoreSongbookSources(
        await Promise.all(
          books.map(async ({ book, revisionId }) => ({
            book,
            revision: await services.getSongbookRevision(book.id, revisionId),
          })),
        ),
      );
      const titles = new Map(projects.map((p) => [p.id, p.title]));
      const live = docs.flatMap((doc): PickerScore[] => {
        const projectTitle = titles.get(doc.projectId);
        return projectTitle && !doc.deletedAt && doc.latestRevisionId
          ? [
              {
                doc,
                ...resolveScoreMetadata(doc),
                projectTitle,
                songbooks: sources.get(doc.id) ?? [],
              },
            ]
          : [];
      });
      const own = (s: PickerScore) => (s.doc.projectId === projectId ? 0 : 1);
      const grouped = groupScoreVersions(live, docs).sort(
        (a, b) =>
          own(a[0]) - own(b[0]) ||
          a[0].title.localeCompare(b[0].title, "pt-BR"),
      );
      if (!cancelled) {
        setGroups(grouped);
      }
    })().catch(() => {
      if (!cancelled) {
        setError("Não foi possível carregar as músicas. Tente novamente.");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, uid, services]);

  const selectedIds = useMemo(
    () =>
      new Set(
        selected.flatMap((i) => (isSongbookSection(i) ? [] : [i.score.id])),
      ),
    [selected],
  );

  const handleAdd = async ({ doc, projectTitle }: PickerScore) => {
    const revision = await services.getScoreRevision(
      doc.id,
      doc.latestRevisionId,
    );
    if (!revision) {
      throw new Error("Score revision not found");
    }
    onAdd(toScoreViewModel(doc, revision, projectTitle));
  };

  // Drop zone for songbook cards dragged back out: removes them, regardless
  // of where in this list they're dropped.
  const { ref: dropRef } = useDroppable({
    id: "available-dropzone",
    data: { group: "available" },
    accept: (source) =>
      (source.data as { group?: string; itemType?: string }).group ===
        "songbook" &&
      (source.data as { itemType?: string }).itemType === "score",
  });

  if (error) {
    return <Alert variant="danger">{error}</Alert>;
  }
  if (!groups) {
    return <Spinner animation="border" size="sm" />;
  }
  // For highlighting: the words searched, without Montar's exact-search marks.
  const needle = query.replace(/["^']/g, "").trim().toLocaleLowerCase("pt-BR");
  // The groups with a matching version, best match first (as listed when
  // nothing is searched), leaving out those already all in the songbook.
  const matchedGroups = [...new Set(versionSearch.search(query.trim()).map((s) => s.group))];
  const matches = matchedGroups
    .map((group) => groups[group])
    .filter((versions) => versions.some((s) => !selectedIds.has(s.doc.id)));
  // Filtered and sorted by each group's newest version, as it is shown.
  const rows = matches.map((versions) => ({ ...versions[0], versions }));
  const filterChoices = filterOptions(rows);
  const filtered = filterScores(rows, filters);
  const shown = (sortValue ? sortByColumn(filtered, ...parseSortValue(sortValue)) : filtered)
    .map((row) => row.versions);
  const filtering = filterCount(filters) > 0;
  const maxNumberPages = Math.max(1, Math.ceil(shown.length / PICKER_PAGE_SIZE));
  const page = Math.min(currentPage, maxNumberPages);
  const handlePageChange = (pageNumber: number) => {
    setCurrentPage(Number.isFinite(pageNumber) ? Math.max(1, Math.min(pageNumber, maxNumberPages)) : 1);
  };

  return (
    <>
      {/* As Montar's "Resultados". */}
      <h3 className="results songbook-editor-title">Partituras</h3>
      <div ref={dropRef} className="score-card-list">
        {shown.slice((page - 1) * PICKER_PAGE_SIZE, page * PICKER_PAGE_SIZE).map((versions) => (
          <ScorePickerVersions
            services={services}
            components={components}
            key={versions[0].doc.id}
            versions={versions}
            selectedIds={selectedIds}
            needle={needle}
            onAdd={handleAdd}
          />
        ))}
        {shown.length === 0 && filtering && (
          <p className="text-muted m-0">Nenhuma música com esses filtros.</p>
        )}
      </div>
      {/* As Montar's Resultados: the pages, only when the scores need more
          than one, and "Filtrar" and "Ordenar por" at the right. */}
      <div className="d-flex align-items-center justify-content-between" style={{ marginTop: "15px" }}>
        {maxNumberPages > 1 && (
          <PaginationBar onChange={handlePageChange} currentPage={page} maxNumberPages={maxNumberPages} />
        )}
        <div className="d-flex gap-2 ms-auto">
          <FilterMenuButton
            options={filterChoices}
            value={filters}
            onChange={(next) => {
              setFilters(next);
              setCurrentPage(1);
            }}
          />
          <SortMenuButton small value={sortValue} onSort={(value) => {
            setSortValue(value);
            setCurrentPage(1);
          }} />
        </div>
      </div>
    </>
  );
}

function ScorePickerVersions({
  services,
  components,
  versions,
  selectedIds,
  needle,
  onAdd,
}: {
  services: SongbookManagePageServices;
  components: {
    ScoreCard: typeof import("../../../components/scores/card/ScoreCard").ScoreCard;
    SongbookPrintSettingsSection: typeof import("../../../components/songbooks/generation/SongbookPrintSettingsSection").SongbookPrintSettingsSection;
  };

  versions: PickerScore[];
  selectedIds: Set<string>;
  needle: string;
  onAdd: (score: PickerScore) => Promise<void>;
}) {
  const [chosenId, setChosenId] = useState(versions[0].doc.id);
  const [mode, setMode] = useState<"compact" | "expanded">("compact");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [score, setScore] = useState<ScoreViewModel | null>(null);
  const chosen = versions.find((s) => s.doc.id === chosenId) ?? versions[0];

  // Fetched lazily per row (only for the page shown) —
  // needed for ScoreCard's parts/midi/mscz, re-fetched when the chosen
  // version changes.
  useEffect(() => {
    let cancelled = false;
    setScore(null);
    void services
      .getScoreRevision(chosen.doc.id, chosen.doc.latestRevisionId)
      .then((revision) => {
        if (!cancelled && revision) {
          setScore(toScoreViewModel(chosen.doc, revision, chosen.projectTitle));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [chosen, services]);

  // Pointer-only: no stable order to preserve, so no keyboard drag affordance
  // here — keyboard users add via the "Adicionar" button instead.
  const { ref, handleRef } = useDraggable({
    id: `available:${chosen.doc.id}`,
    data: { group: "available", score: score ?? undefined },
    sensors: [CardPointerSensor],
    disabled: !score,
  });

  const add = async () => {
    setAdding(true);
    setError("");
    try {
      await onAdd(chosen);
    } catch {
      setError("Não foi possível adicionar a música. Tente novamente.");
    } finally {
      setAdding(false);
    }
  };

  if (!score) {
    return (
      <div className="text-muted p-2">
        <Spinner animation="border" size="sm" /> {chosen.title}
      </div>
    );
  }

  return (
    <div ref={ref}>
      <components.ScoreCard
        score={score}
        mode={mode}
        onToggleMode={() =>
          setMode(mode === "compact" ? "expanded" : "compact")
        }
        highlight={{
          title: substringRange(score.title, needle),
          projectTitle: substringRange(score.projectTitle, needle),
          composer: substringRange(score.composer, needle),
        }}
        leading={
          <DragHandle
            label={`Arraste ${score.title} para o caderninho`}
            handleRef={handleRef}
            onPrepareDrag={() => undefined}
          />
        }
        trailing={
          <div className="score-card-trailing">
            <AddButton
              label={`Adicionar ${chosen.title}`}
              addedLabel={`${chosen.title} já adicionada`}
              disabled={adding}
              added={selectedIds.has(chosen.doc.id)}
              onClick={() => void add()}
            />
            {error && <div className="text-danger small">{error}</div>}
          </div>
        }
        details={
          <div className="score-card-versions">
            <div className="text-muted small mb-1">
              {chosen.songbooks.join(", ") || "Sem caderninho"}
            </div>
            {versions.length > 1 && (
              <Select
                size="sm"
                aria-label={`Versão de ${versions[0].title} (${chosen.projectTitle})`}
                value={chosenId}
                onChange={(e) => setChosenId(e.target.value)}
              >
                {versions.map((s, index) => (
                  <option key={s.doc.id} value={s.doc.id}>
                    {s.title} — {s.songbooks.join(", ") || "Sem caderninho"}
                    {index === 0 ? " · mais recente" : ""}
                    {selectedIds.has(s.doc.id) ? " · adicionada" : ""}
                  </option>
                ))}
              </Select>
            )}
          </div>
        }
      />
    </div>
  );
}

function SongbookHistory({
  services,

  songbookId,
  currentRevisionId,
  publishedRevisionId,
  shownRevisionId,
}: {
  services: SongbookManagePageServices;

  songbookId: string;
  currentRevisionId: string;
  publishedRevisionId?: string;
  shownRevisionId: string;
}) {
  const [revisions, setRevisions] = useState<
    WithId<SongbookRevisionDoc>[] | null
  >(null);

  useEffect(() => {
    void services.getSongbookRevisions(songbookId).then(setRevisions);
  }, [songbookId, currentRevisionId, services]);

  if (!revisions) {
    return null;
  }
  return (
    <section className="mt-4">
      <h5>Histórico</h5>
      <List>
        {revisions.map((rev) => (
          <List.Item
            key={rev.id}
            action
            as={Link}
            to={
              rev.id === currentRevisionId
                ? "?"
                : `?versao=${encodeURIComponent(rev.id)}`
            }
            active={rev.id === shownRevisionId}
            aria-current={rev.id === shownRevisionId ? "page" : undefined}
          >
            v{rev.revisionNumber}{" "}
            {rev.id === currentRevisionId && <Badge variant="muted">Mais recente</Badge>}{" "}
            {rev.id === publishedRevisionId && <Badge variant="accent"><BsGlobe aria-hidden /> Publicada</Badge>} ·{" "}
            {rev.createdAt?.toDate().toLocaleDateString("pt-BR") ?? "—"}
            {rev.note && <> · {rev.note}</>}
          </List.Item>
        ))}
      </List>
    </section>
  );
}
