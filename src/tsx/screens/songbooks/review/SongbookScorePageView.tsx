import { Page } from "../../../atoms/Page";
import { useEffect, useMemo, useState } from "react";
import { Alert, Col, Row, Spinner } from "react-bootstrap";
import { Badge } from "../../../atoms/Badge";
import { Link, useParams } from "react-router-dom";

import type { CommentAnchor, ReviewCommentDoc, ScoreMetadata } from "../../../../../types/docs";
import type { WithId } from "../../../../lib/db";
import { commentThreads } from "../../../../lib/comments";
import { toDisplayParts } from "../../../../lib/displayParts";
import { canEditScoreMetadata, canEditSongbook, isEditor, isReviewer } from "../../../../lib/roles";
import { useMemberRoleValue } from "../../../../lib/useMemberRoleValue";
import { resolveScoreMetadata, uploadedScoreMetadata } from "../../../../lib/scoreMetadata";
import { publicSongbookPath, scoreRevisionPath, songbookEditPath, songbookPath } from "../../../../lib/routes";
import { buildExportDeepLink } from "../../../../../types/exportDeepLink";
import { FEATURE_FLAG_BROWSER_UPLOAD } from "../../../../featureFlags";
import { uploadPath } from "../../../../lib/uploadPath";
import { Button } from "../../../atoms/Button";
import { Link as ButtonLink } from "../../../atoms/Link";
import { ProjectBreadcrumb } from "../../../components/navigation/ProjectBreadcrumb";
import { useDocumentTitle } from "../../../components/navigation/useDocumentTitle";
import { EditCopyButton, type EditCopyButtonServices } from "../../../components/scores/EditCopyButton";
import { ScorePageHeader } from "../../../components/scores/detail/ScorePageHeader";
import { ScoreRevisionListView, type ScoreRevisionListServices } from "../../../components/scores/detail/ScoreRevisionListView";

import type { ScoreDisplayArrangement, ScoreDisplayPart, ScorePin } from "../../../components/scores/detail/ScoreDisplay";

interface LoadedScoreThread extends ScoreMetadata {
  songbookId: string;
  songbookTitle: string;
  songbookProjectId: string;
  // Missing if the project could not be read: the breadcrumb shows its slug.
  songbookProjectTitle?: string;
  // The songbook's revision this page loaded against — the "nova versão"
  // launch link's expected revision (010), so a stale songbook never gets a
  // silent re-pin after the upload.
  songbookRevisionId: string;
  // The score's own project, which may differ from the songbook's — review
  // is authorized by the songbook's membership either way (009); mutating
  // the score itself is not (unaffected by this page, which has no such
  // controls).
  foreign: boolean;
  scoreProjectId: string;
  scoreProjectTitle: string;
  scorePublished: boolean;
  // The revision this songbook pins, which may be older than the latest.
  revisionId: string;
  revisionNumber: number;
  // The score's latest revision: what an upload or a reformat from here
  // expects to replace, so a pin to an older version doesn't read as stale.
  latestRevisionId: string;
  uploaded: ScoreMetadata;
  msczUrl: string;
  musicXmlUrl: string | null;
  arrangementMidiUrl: string | null;
  arrangement?: ScoreDisplayArrangement;
  parts: ScoreDisplayPart[];
}

async function load(
  projectId: string,
  songbookSlug: string,
  scoreId: string,
  services: SongbookScorePageServices,
): Promise<LoadedScoreThread | null | "missing"> {
  const [songbook, project] = await Promise.all([
    services.getSongbook(projectId, songbookSlug),
    services.getProjectBySlug(projectId).catch(() => null),
  ]);
  if (!songbook || songbook.deletedAt) {
    return null;
  }
  const revision = await services
    .getSongbookRevision(songbook.id, songbook.currentRevisionId)
    .catch(() => null);
  const revisionId = revision?.pins[scoreId];
  if (!revision || !revisionId) {
    return "missing";
  }
  const [score, scoreRevision] = await Promise.all([
    services.getScore(scoreId),
    services.getScoreRevision(scoreId, revisionId),
  ]);
  if (!score || score.deletedAt || !scoreRevision) {
    return "missing";
  }
  const foreign = score.projectId !== songbook.projectId;
  const scoreProject = foreign
    ? await services.getProjectBySlug(score.projectId).catch(() => null)
    : project;
  return {
    songbookId: songbook.id,
    songbookTitle: songbook.title,
    songbookProjectId: songbook.projectId,
    songbookProjectTitle: project?.title,
    songbookRevisionId: songbook.currentRevisionId,
    foreign,
    scoreProjectId: score.projectId,
    scoreProjectTitle: scoreProject?.title ?? score.projectId,
    scorePublished: !!score.published,
    revisionId,
    revisionNumber: scoreRevision.revisionNumber,
    latestRevisionId: score.latestRevisionId,
    ...resolveScoreMetadata(score),
    uploaded: uploadedScoreMetadata(score),
    msczUrl: scoreRevision.mscz.url,
    musicXmlUrl: scoreRevision.musicxml?.url || null,
    arrangementMidiUrl: scoreRevision.midi.url || null,
    arrangement: scoreRevision.arrangement && {
      svgUrls: scoreRevision.arrangement.svg.map(({ url }) => url),
      playback: scoreRevision.arrangement.playback && {
        midiUrl: scoreRevision.arrangement.playback.midi.url,
        timingUrl: scoreRevision.arrangement.playback.timing.url,
      },
    },
    parts: toDisplayParts(scoreRevision.parts),
  };
}

/**
 * Member-only songbook-scoped score review (009): shows the revision this
 * songbook pins, not the score's latest. The thread follows the score
 * revision and its access policy, independent of this songbook.
 * Editors send new versions from here (a score of
 * another project becomes this project's copy); reviewers can edit a copy in
 * a project of their own (031).
 */
export type SongbookScorePageServices = Pick<
  typeof import("../../../../lib/db"),
  "getSongbook" | "getSongbookRevision" | "getScore" | "getScoreRevision"
  | "getProjectBySlug" | "getMemberRole" | "getComments" | "addComment" | "editComment" | "softDeleteComment"
> & EditCopyButtonServices & ScoreRevisionListServices;

export function SongbookScorePageView({
  services,
  currentUser,
  role,
  components,
}: {
  services: SongbookScorePageServices;
  currentUser: import("firebase/auth").User | null;
  role: import("../../../../lib/roles").Role | "loading";
  components: {
    ScoreDisplay: typeof import("../../../components/scores/detail/ScoreDisplay").ScoreDisplay;
    ReviewCommentsPanel: typeof import("../../../components/review/ReviewCommentsPanelView").ReviewCommentsPanelView;
    ScoreReviewRequests: typeof import("../../../components/review/ScoreReviewRequests").ScoreReviewRequests;
    ScoreMetadataEditor: typeof import("../../scores/ScoreMetadataEditor").ScoreMetadataEditor;
  };
}) {
  const { slug: projectId, songbookSlug, scoreId } = useParams<{
    slug: string;
    songbookSlug: string;
    scoreId: string;
  }>();
  const [loaded, setLoaded] = useState<
    LoadedScoreThread | null | "missing" | "loading"
  >("loading");
  const [editing, setEditing] = useState(false);
  const [comments, setComments] = useState<WithId<ReviewCommentDoc>[]>([]);
  const [commentReloads, setCommentReloads] = useState(0);
  const [selectedCommentId, setSelectedCommentId] = useState<string | null>(
    null,
  );
  const [picking, setPicking] = useState(false);
  const [pendingAnchor, setPendingAnchor] = useState<CommentAnchor | null>(
    null,
  );

  const isMember = role !== "loading" && role !== undefined;
  const threadScore = typeof loaded === "object" ? loaded : null;
  useDocumentTitle(threadScore?.title, threadScore?.songbookTitle);
  const scoreRole = useMemberRoleValue(
    threadScore?.foreign ? threadScore.scoreProjectId : undefined,
    currentUser?.uid,
    services.getMemberRole,
  );
  const threadRole = threadScore?.foreign ? scoreRole : role;
  // The score's own project decides who corrects its metadata or handles its
  // review requests, even when another project's songbook pins it.
  const canEditMetadata = threadRole !== "loading" && canEditScoreMetadata(threadRole);
  const canRequestReview = threadRole !== "loading" && isReviewer(threadRole);
  const threadRevisionId = threadScore?.revisionId;
  const canReadThread = isMember && !!threadScore &&
    (threadScore.scorePublished || canRequestReview);

  useEffect(() => {
    if (!projectId || !songbookSlug || !scoreId || !isMember) {
      return;
    }
    setLoaded("loading");
    void load(projectId, songbookSlug, scoreId, services).then(setLoaded);
  }, [projectId, songbookSlug, scoreId, isMember, services]);

  useEffect(() => {
    setComments([]);
    if (!canReadThread || !threadRevisionId || !scoreId) { return; }
    let active = true;
    void services
      .getComments(scoreId, threadRevisionId)
      .then(
        (next) => { if (active) { setComments(next); } },
        () => { if (active) { setComments([]); } },
      );
    return () => { active = false; };
  }, [canReadThread, threadRevisionId, scoreId, commentReloads, services]);

  const threads = useMemo(() => commentThreads(comments), [comments]);
  const pins: ScorePin[] = threads.flatMap((t) =>
    t.pinNumber !== null && t.root.anchor
      ? [{ id: t.root.id, number: t.pinNumber, anchor: t.root.anchor }]
      : [],
  );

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

  if (loaded === "missing") {
    return (
      <Page className="mt-4">
        <Alert variant="warning">
          Esta partitura não está mais neste caderninho.{" "}
          {projectId && songbookSlug && (
            <Link to={songbookPath(projectId, songbookSlug)}>
              Voltar ao caderninho
            </Link>
          )}
        </Alert>
      </Page>
    );
  }

  if (!loaded || !projectId || !songbookSlug || !scoreId) {
    return (
      <Page className="mt-4">
        <Alert variant="danger">Caderninho não encontrado.</Alert>
      </Page>
    );
  }

  const uploadContext = {
    projectId: loaded.songbookProjectId,
    scoreId,
    expectedScoreRevisionId: loaded.latestRevisionId,
    songbookId: loaded.songbookId,
    expectedSongbookRevisionId: loaded.songbookRevisionId,
  };
  return (
    <Page className="mt-4">
      <ProjectBreadcrumb
        member
        project={{ id: loaded.songbookProjectId, title: loaded.songbookProjectTitle }}
        songbook={{ slug: songbookSlug, title: loaded.songbookTitle, member: true }}
        current={loaded.title}
      />
      <ScorePageHeader
        title={loaded.title}
        revisionNumber={loaded.revisionNumber}
        badges={loaded.foreign && <Badge variant="muted">de outro projeto</Badge>}
        context={<>
          Fixada em{" "}
          <Link to={songbookPath(projectId, songbookSlug)}>
            {loaded.songbookTitle}
          </Link>
          {canEditSongbook(role) && (
            <>
              {" · "}
              <Link to={songbookEditPath(projectId, songbookSlug)}>Editar caderninho</Link>
            </>
          )}
          {" · "}
          <Link to={scoreRevisionPath(scoreId, loaded.revisionId)}>Abrir página da partitura</Link>
        </>}
        files={{
          projectTitle: loaded.scoreProjectTitle,
          msczUrl: loaded.msczUrl,
          musicXmlUrl: loaded.musicXmlUrl,
        }}
        actions={<>
          {isEditor(role) && FEATURE_FLAG_BROWSER_UPLOAD && (
            <>
              <ButtonLink to={uploadPath(uploadContext)} size="sm" variant="primary">
                Enviar nova versão
              </ButtonLink>
              <ButtonLink
                to={uploadPath({ ...uploadContext, baseRevisionId: loaded.revisionId, mode: "reformat" })}
                size="sm"
              >
                Reformatar
              </ButtonLink>
            </>
          )}
          {/* Without the upload page (which links to the Exportador), MuseScore is the only way in. */}
          {isEditor(role) && !FEATURE_FLAG_BROWSER_UPLOAD && (
            <a className="btn btn-outline-secondary ds-button btn-sm" href={buildExportDeepLink(uploadContext)}>
              Enviar nova versão pelo MuseScore
            </a>
          )}
          {!isEditor(role) && FEATURE_FLAG_BROWSER_UPLOAD && (
            <EditCopyButton
              score={{ scoreId, projectId: loaded.scoreProjectId, title: loaded.title, revisionId: loaded.revisionId }}
              user={currentUser}
              services={services}
              variant="primary"
            />
          )}
          {canEditMetadata && (
            <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
              Editar metadados
            </Button>
          )}
        </>}
      />
      {canRequestReview && currentUser && (
        <components.ScoreReviewRequests
          key={`${scoreId}/${loaded.revisionId}`}
          projectId={loaded.scoreProjectId}
          scoreId={scoreId}
          revisionId={loaded.revisionId}
          uid={currentUser.uid}
          admin={canEditMetadata}
        />
      )}
      <Row>
        <Col as="section" aria-label="Prévia da partitura" lg={canReadThread && currentUser ? 8 : 12}>
          <components.ScoreDisplay
            title={loaded.title}
            composer={loaded.composer}
            arranger={loaded.arranger}
            sub={loaded.sub}
            tags={loaded.tags}
            arrangementMidiUrl={loaded.arrangementMidiUrl}
            arrangement={loaded.arrangement}
            parts={loaded.parts}
            pinsProps={{
              pins,
              selectedPinId: selectedCommentId,
              onPinClick: setSelectedCommentId,
              picking,
              onPick: (anchor) => {
                setPendingAnchor(anchor);
                setPicking(false);
              },
            }}
          />
        </Col>
        {canReadThread && currentUser && (
          <Col lg={4}>
            <div style={{ position: "sticky", top: 16 }}>
              <components.ReviewCommentsPanel
                services={services}
                scoreId={scoreId}
                revisionId={loaded.revisionId}
                user={currentUser}
                threads={threads}
                selectedId={selectedCommentId}
                picking={picking}
                pendingAnchor={pendingAnchor}
                onStartPicking={() => setPicking((p) => !p)}
                onClearAnchor={() => setPendingAnchor(null)}
                onChanged={() => setCommentReloads((n) => n + 1)}
              />
            </div>
          </Col>
        )}
      </Row>
      <section className="mt-4 pt-3 border-top" aria-labelledby="songbook-score-history">
        <h3 id="songbook-score-history" className="h5">Histórico de versões</h3>
        <p className="text-muted small">Abrir outra versão não muda a que está fixada no caderninho.</p>
        <ScoreRevisionListView
          key={scoreId}
          services={services}
          scoreId={scoreId}
          projectId={loaded.scoreProjectId}
          pinnedRevisionId={loaded.revisionId}
          latestRevisionId={loaded.latestRevisionId}
          showCommentCounts={canReadThread}
          reloadKey={commentReloads}
        />
      </section>
      {editing && (
        <components.ScoreMetadataEditor
          show
          scoreId={scoreId}
          uploaded={loaded.uploaded}
          current={loaded}
          notice="A correção vale para a partitura em todo o site, não só neste caderninho."
          onHide={() => setEditing(false)}
          onSaved={(metadataOverride) => setLoaded({
            ...loaded,
            ...resolveScoreMetadata({
              ...loaded.uploaded,
              cachedMetadata: loaded.uploaded,
              metadataOverride,
            }),
          })}
        />
      )}
    </Page>
  );
}
