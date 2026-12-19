import { Page } from "../../atoms/Page";
import { Button } from "../../atoms/Button";
import { useEffect, useMemo, useState, type MouseEvent } from "react";
import { Alert, Col, Row, Spinner } from "react-bootstrap";
import { Badge } from "../../atoms/Badge";

import { Link, useNavigate, useParams } from "react-router-dom";
import type { WithId } from "../../../lib/db";

import type { CommentAnchor, ReviewCommentDoc } from "../../../../types/docs";
import { commentThreads } from "../../../lib/comments";
import type { LoadedScore } from "../../../lib/loadScore";
import { canDeleteScore, canEditScoreMetadata, canPublishScore, isEditor, isReviewer } from "../../../lib/roles";
import { FEATURE_FLAG_BROWSER_UPLOAD } from "../../../featureFlags";
import { buildExportDeepLink } from "../../../../types/exportDeepLink";
import { Link as ButtonLink } from "../../atoms/Link";
import { ProjectBreadcrumb } from "../../components/navigation/ProjectBreadcrumb";
import { EditCopyButton, type EditCopyButtonServices } from "../../components/scores/EditCopyButton";
import { uploadPath } from "../../../lib/uploadPath";
import { projectPath } from "../../../lib/routes";
import { useMemberRoleValue } from "../../../lib/useMemberRoleValue";
import { downloadAs, scoreDownloadName } from "../../../lib/scoreDownload";

import type { ScorePin } from "../../components/scores/detail/ScoreDisplay";
import { useDocumentTitle } from "../../components/navigation/useDocumentTitle";

export type ScorePageServices = Pick<
  typeof import("../../../lib/db"),
  "softDeleteScore" | "setScoreDirectPublish" | "getComments" | "getMemberRole"
> & { loadScore: typeof import("../../../lib/loadScore").loadScore } & EditCopyButtonServices;

// Whether the public sees the shown version through the owner's direct
// publish. A newer songbook revision can shadow it; publishing again makes the
// direct publish the newest.
function isDirectlyPublic(score: LoadedScore): boolean {
  return score.directPublishRevisionId === score.revisionId &&
    score.publishedRevisionId === score.revisionId;
}

export function ScorePageView({
  services,
  currentUser,
  collabEnabled,
  components,
}: {
  services: ScorePageServices;
  currentUser: import("firebase/auth").User | null;
  collabEnabled: boolean;
  components: {
    ScoreDisplay: typeof import("../../components/scores/detail/ScoreDisplay").ScoreDisplay;
    ScoreLineage: typeof import("../../components/scores/detail/ScoreLineage").ScoreLineage;
    ScoreRevisionList: typeof import("../../components/scores/detail/ScoreRevisionList").ScoreRevisionList;
    ReviewCommentsPanel: typeof import("../../components/review/ReviewCommentsPanel").ReviewCommentsPanel;
    ScoreMetadataEditor: typeof import("./ScoreMetadataEditor").ScoreMetadataEditor;
    ScoreReviewRequests?: typeof import("../../components/review/ScoreReviewRequests").ScoreReviewRequests;
  };
}) {
  const { scoreId, revisionId } = useParams<{
    scoreId: string;
    revisionId?: string;
  }>();
  const [score, setScore] = useState<LoadedScore | null>(null);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishNote, setPublishNote] = useState("");
  useDocumentTitle(score?.title, score?.projectTitle);
  const role = useMemberRoleValue(
    collabEnabled ? score?.projectId : undefined,
    currentUser?.uid,
    services.getMemberRole,
  );
  const reviewing = collabEnabled && !!score &&
    (score.publishedRevisionId !== null || (role !== "loading" && isReviewer(role)));
  const [comments, setComments] = useState<WithId<ReviewCommentDoc>[]>([]);
  const [commentReloads, setCommentReloads] = useState(0);
  const [selectedCommentId, setSelectedCommentId] = useState<string | null>(
    null,
  );
  const [picking, setPicking] = useState(false);
  const [pendingAnchor, setPendingAnchor] = useState<CommentAnchor | null>(
    null,
  );

  const shownScoreId = score?.scoreId;
  const shownRevisionId = score?.revisionId;
  useEffect(() => {
    if (!reviewing || !shownScoreId || !shownRevisionId) {
      setComments([]);
      return;
    }
    let active = true;
    setComments([]);
    void services.getComments(shownScoreId, shownRevisionId).then(
      (next) => { if (active) { setComments(next); } },
      () => { if (active) { setComments([]); } },
    );
    return () => { active = false; };
  }, [reviewing, shownScoreId, shownRevisionId, commentReloads, services]);

  const threads = useMemo(() => commentThreads(comments), [comments]);
  const pins: ScorePin[] = threads.flatMap((t) =>
    t.pinNumber !== null && t.root.anchor
      ? [{ id: t.root.id, number: t.pinNumber, anchor: t.root.anchor }]
      : [],
  );

  useEffect(() => {
    if (!scoreId) {
      return;
    }
    setScore(null);
    setError("");
    services
      .loadScore(scoreId, revisionId, currentUser?.uid)
      .then(setScore)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Erro"));
  }, [scoreId, revisionId, currentUser, services]);

  const handleDelete = async () => {
    if (
      !score ||
      !confirm(`Excluir "${score.title}"? Ela some do site e do projeto.`)
    ) {
      return;
    }
    setDeleting(true);
    try {
      await services.softDeleteScore(score.scoreId);
      void navigate(projectPath(score.projectId));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Erro ao excluir");
      setDeleting(false);
    }
  };

  // Publishes the shown version without a songbook, or withdraws it (task
  // 027). The server recomputes `published` a few seconds later.
  const handleToggleDirectPublish = async () => {
    if (!score) {
      return;
    }
    const withdraw = isDirectlyPublic(score);
    setPublishing(true);
    setPublishNote("");
    try {
      await services.setScoreDirectPublish(
        score.scoreId,
        withdraw ? null : score.revisionId,
      );
      setScore({
        ...score,
        directPublishRevisionId: withdraw ? null : score.revisionId,
        // A fresh direct publish is the newest, so it wins. Withdrawn, any
        // published songbook's pin takes over, at a version only the server
        // knows: show none as published until the page reloads.
        publishedRevisionId: withdraw ? null : score.revisionId,
      });
      setPublishNote(!withdraw
        ? "Versão publicada. Pode levar alguns segundos para aparecer no site."
        : score.publishedInSongbooks
          ? "Publicação retirada. Em alguns segundos, vale a versão fixada no caderninho publicado."
          : "Publicação retirada. Pode levar alguns segundos para sumir do site.");
    } catch (e: unknown) {
      setPublishNote(e instanceof Error ? e.message : "Erro ao publicar");
    } finally {
      setPublishing(false);
    }
  };

  if (error) {
    return (
      <Page className="mt-4">
        <Alert variant="danger">{error}</Alert>
      </Page>
    );
  }

  if (!score) {
    return (
      <Page className="mt-4">
        <Spinner animation="border" />
      </Page>
    );
  }

  const canUpload = collabEnabled && role !== "loading" && isEditor(role);
  const sendContext = {
    projectId: score.projectId,
    scoreId: score.scoreId,
    expectedScoreRevisionId: score.latestRevisionId,
  };
  const msczName = scoreDownloadName(score, "mscz");
  const musicXmlName = scoreDownloadName(score, "musicxml");
  const saveAs = (event: MouseEvent, url: string, filename: string) => {
    event.preventDefault();
    void downloadAs(url, filename);
  };
  return (
    <Page className="mt-4">
      {collabEnabled && (
        <ProjectBreadcrumb
          member={role !== "loading" && isReviewer(role)}
          project={{ id: score.projectId, title: score.projectTitle }}
          score={{ id: score.scoreId, title: score.title }}
        />
      )}
      <div className="d-flex align-items-baseline gap-2 mb-1">
        <h2 className="mb-0">{score.title}</h2>
        <span className="text-muted">versão #{score.revisionNumber}</span>
        {collabEnabled && score.revisionId === score.publishedRevisionId && (
          <Badge variant="accent">publicada</Badge>
        )}
      </div>
      {!collabEnabled && (
        <p className="mb-2"><Link to={projectPath(score.projectId)}>{score.projectTitle}</Link></p>
      )}
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
        <div className="d-flex flex-wrap gap-2">
          {FEATURE_FLAG_BROWSER_UPLOAD && canUpload && (
            <>
              <ButtonLink to={uploadPath(sendContext)} size="sm" variant="primary">
                Enviar nova versão
              </ButtonLink>
              <ButtonLink
                to={uploadPath({ ...sendContext, baseRevisionId: score.revisionId, mode: "reformat" })}
                size="sm"
              >
                Reformatar
              </ButtonLink>
            </>
          )}
          {/* Without the upload page (which links to the Exportador), MuseScore is the only way in. */}
          {canUpload && !FEATURE_FLAG_BROWSER_UPLOAD && (
            <a className="btn btn-outline-secondary ds-button btn-sm" href={buildExportDeepLink(sendContext)}>
              Enviar nova versão pelo MuseScore
            </a>
          )}
          {FEATURE_FLAG_BROWSER_UPLOAD && collabEnabled && role !== "loading" && !isEditor(role) && (
            <EditCopyButton
              score={{ scoreId: score.scoreId, projectId: score.projectId, title: score.title, revisionId: score.revisionId }}
              user={currentUser}
              services={services}
              variant="primary"
            />
          )}
          {collabEnabled && role !== "loading" && canPublishScore(role) && (
            <Button
              variant="secondary"
              size="sm"
              disabled={publishing}
              onClick={() => void handleToggleDirectPublish()}
            >
              {isDirectlyPublic(score)
                ? "Despublicar versão"
                : "Publicar esta versão"}
            </Button>
          )}
          {role !== "loading" && canEditScoreMetadata(role) && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setEditing(true)}
            >
              Editar metadados
            </Button>
          )}
        </div>
        <div className="d-flex flex-wrap gap-2">
          <a className="btn btn-outline-secondary ds-button btn-sm" href={score.msczUrl}
            download={msczName} onClick={(event) => saveAs(event, score.msczUrl, msczName)}>
            Baixar .mscz
          </a>
          {score.musicXmlUrl && (
            <a className="btn btn-outline-secondary ds-button btn-sm" href={score.musicXmlUrl}
              download={musicXmlName} onClick={(event) => saveAs(event, score.musicXmlUrl!, musicXmlName)}>
              Baixar MusicXML
            </a>
          )}
          {role !== "loading" && canDeleteScore(role) && (
            <Button
              variant="danger-secondary"
              size="sm"
              disabled={deleting}
              onClick={() => void handleDelete()}
            >
              Excluir partitura
            </Button>
          )}
        </div>
      </div>
      {publishNote && (
        <p className="text-muted small mb-3" role="status">{publishNote}</p>
      )}
      {collabEnabled && (
        <components.ScoreLineage
          scoreId={score.scoreId}
          forkedFrom={score.forkedFrom}
        />
      )}
      {collabEnabled && currentUser && role !== "loading" && isReviewer(role) && components.ScoreReviewRequests && (
        <components.ScoreReviewRequests key={`${score.scoreId}/${score.revisionId}`}
          projectId={score.projectId} scoreId={score.scoreId} revisionId={score.revisionId}
          uid={currentUser.uid} admin={canEditScoreMetadata(role)} />
      )}
      <Row>
        <Col lg={reviewing ? 8 : 12}>
          <components.ScoreDisplay
            title={score.title}
            composer={score.composer}
            arranger={score.arranger}
            sub={score.sub}
            tags={score.tags}
            arrangementMidiUrl={score.arrangementMidiUrl}
            arrangement={score.arrangement}
            parts={score.parts}
            pinsProps={
              reviewing
                ? {
                    pins,
                    selectedPinId: selectedCommentId,
                    onPinClick: setSelectedCommentId,
                    picking,
                    onPick: (anchor) => {
                      setPendingAnchor(anchor);
                      setPicking(false);
                    },
                  }
                : undefined
            }
          />
        </Col>
        {reviewing && (
          <Col lg={4}>
            <div style={{ position: "sticky", top: 16 }}>
              <components.ReviewCommentsPanel
                scoreId={score.scoreId}
                revisionId={score.revisionId}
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
      {collabEnabled && (
        <section className="mt-4">
          <h5>Versões</h5>
          <components.ScoreRevisionList
            scoreId={score.scoreId}
            projectId={score.projectId}
            currentRevisionId={score.revisionId}
            latestRevisionId={score.latestRevisionId}
            showCommentCounts={reviewing}
            reloadKey={commentReloads}
          />
        </section>
      )}
      {editing && (
        <components.ScoreMetadataEditor
          show
          scoreId={score.scoreId}
          uploaded={score.uploaded}
          current={score}
          onHide={() => setEditing(false)}
          onSaved={(override) =>
            setScore({ ...score, ...score.uploaded, ...override })
          }
        />
      )}
    </Page>
  );
}
