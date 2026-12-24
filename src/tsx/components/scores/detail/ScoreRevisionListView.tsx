import { List } from "../../../atoms/List";
import { useEffect, useState } from "react";
import { Spinner } from "react-bootstrap";
import { Badge } from "../../../atoms/Badge";
import { Link } from "react-router-dom";
import { scoreRevisionPath } from "../../../../lib/routes";
import type { ScoreRevisionDoc } from "../../../../../types/docs";
import type { WithId } from "../../../../lib/db";

// Shown for uploaders who are no longer project members (member docs are the
// only readable source of names).
export const UNKNOWN_UPLOADER = "—";

function formatDate(revision: ScoreRevisionDoc): string {
  return revision.uploadedAt?.toDate().toLocaleDateString("pt-BR") ?? "—";
}

export type ScoreRevisionListServices = Pick<
  typeof import("../../../../lib/db"),
  "countComments" | "getProjectMembers" | "getScoreRevisions"
>;

export function ScoreRevisionListView({
  services,

  scoreId,
  projectId,
  currentRevisionId,
  pinnedRevisionId,
  latestRevisionId,
  showCommentCounts = false,
  reloadKey,
}: {
  services: ScoreRevisionListServices;

  scoreId: string;
  projectId: string;
  currentRevisionId?: string;
  pinnedRevisionId?: string;
  latestRevisionId: string;
  // Members only; counts never carry over, so the latest's reads as open
  // feedback (collab-flow §5.4).
  showCommentCounts?: boolean;
  // Changes when comments change, to refresh the counts.
  reloadKey?: number;
}) {
  const [history, setHistory] = useState<{
    revisions: WithId<ScoreRevisionDoc>[];
    names: Map<string, string>;
  } | "error" | null>(null);
  const [counts, setCounts] = useState<Map<string, number>>(new Map());

  useEffect(() => {
    let active = true;
    setHistory(null);
    void Promise.all([
      services.getScoreRevisions(scoreId),
      services.getProjectMembers(projectId).catch(() => []),
    ]).then(
      ([revisions, members]) => {
        if (active) {
          setHistory({ revisions, names: new Map(members.map((m) => [m.uid, m.displayName])) });
        }
      },
      () => { if (active) { setHistory("error"); } },
    );
    return () => { active = false; };
  }, [scoreId, projectId, services]);

  const revisions = history && history !== "error" ? history.revisions : null;
  useEffect(() => {
    if (!showCommentCounts || !revisions) {
      return;
    }
    let active = true;
    void Promise.all(
      revisions.map(
        async (rev) =>
          [rev.id, await services.countComments(scoreId, rev.id)] as const,
      ),
    ).then(
      (entries) => { if (active) { setCounts(new Map(entries)); } },
      () => { if (active) { setCounts(new Map()); } },
    );
    return () => { active = false; };
  }, [showCommentCounts, revisions, scoreId, reloadKey, services]);

  if (!history) {
    return <Spinner animation="border" size="sm" role="status" aria-label="Carregando versões" />;
  }
  if (history === "error") {
    return <p className="text-danger mb-0" role="alert">Não foi possível carregar o histórico de versões.</p>;
  }
  if (!history.revisions.some((rev) => rev.id !== pinnedRevisionId)) {
    return <p className="text-muted mb-0">{pinnedRevisionId ? "Ainda não há versões anteriores." : "Nenhuma versão encontrada."}</p>;
  }

  return (
    <List>
      {history.revisions.map((rev) => (
        <List.Item
          key={rev.id}
          action
          as={Link}
          to={scoreRevisionPath(scoreId, rev.id)}
          active={rev.id === currentRevisionId}
          aria-current={rev.id === currentRevisionId ? "page" : undefined}
          className="d-flex flex-wrap justify-content-between align-items-center gap-2"
        >
          <span>
            Versão #{rev.revisionNumber} · {formatDate(rev)} ·{" "}
            {history.names.get(rev.uploadedBy) ?? UNKNOWN_UPLOADER}
          </span>
          <span className="d-flex flex-wrap gap-2">
            {showCommentCounts && !!counts.get(rev.id) && (
              <Badge>
                {counts.get(rev.id)} comentário
                {counts.get(rev.id) === 1 ? "" : "s"}
              </Badge>
            )}
            {rev.kind === "reformat" && <Badge>reformatação</Badge>}
            {rev.id === latestRevisionId && <Badge>{pinnedRevisionId ? "Mais recente" : "atual"}</Badge>}
            {rev.id === pinnedRevisionId && <Badge variant="accent">Fixada neste caderninho</Badge>}
          </span>
        </List.Item>
      ))}
    </List>
  );
}
