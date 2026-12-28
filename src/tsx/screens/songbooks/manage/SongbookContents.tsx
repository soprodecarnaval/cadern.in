import { useEffect, useId, useMemo, useState } from "react";
import { BsChat, BsChevronDown, BsChevronRight } from "react-icons/bs";
import { Link } from "react-router-dom";
import type { NumberedSongbookItemViewModel, NumberedSongbookScoreViewModel } from "../../../../../types/viewModels";
import { scorePath, songbookScorePath } from "../../../../lib/routes";
import {
  REMOVED_SCORES_NOTE,
  hasNewerVersion,
  isSongbookSection,
  songbookScoreVersionLabel,
} from "../../../../lib/songbook";
import {
  loadPinnedCommentCounts,
  summarizePinnedCommentCounts,
  type CountComments,
  type PinnedCommentCounts,
} from "../../../../lib/songbookCommentCounts";
import { Badge } from "../../../atoms/Badge";
import { Button } from "../../../atoms/Button";
import "./SongbookContents.css";

function groupContents(items: readonly NumberedSongbookItemViewModel[]) {
  type Group = { key: string; title?: string; scores: NumberedSongbookScoreViewModel[] };
  const groups: Group[] = [];
  let group: Group = { key: "unsectioned", scores: [] };
  items.forEach((item, index) => {
    if (isSongbookSection(item)) {
      if (group.title !== undefined || group.scores.length) {
        groups.push(group);
      }
      // Two sections can share a title.
      group = { key: `${index}:${item.title}`, title: item.title || "Seção sem título", scores: [] };
    } else {
      group.scores.push(item);
    }
  });
  if (group.title !== undefined || group.scores.length) {
    groups.push(group);
  }
  return groups;
}

type DisplayCount = number | "loading" | "restricted" | "error" | "unavailable";

const commentLabel = (count: number) => `${count} comentário${count === 1 ? "" : "s"}`;

function CommentCount({ count }: { count: DisplayCount }) {
  if (count === "restricted") {
    return <span className="songbook-comment-count text-muted">
      Sem acesso<span className="visually-hidden"> aos comentários</span>
    </span>;
  }
  const label = typeof count === "number" ? commentLabel(count)
    : count === "loading" ? "Carregando comentários" : "Contagem de comentários indisponível";
  return (
    <span
      className={`songbook-comment-count${typeof count !== "number" || count === 0 ? " text-muted" : ""}`}
      title={label}
    >
      <BsChat aria-hidden="true" />
      <span aria-hidden="true">{typeof count === "number" ? count : count === "loading" ? "…" : "—"}</span>
      <span className="visually-hidden">{label}</span>
    </span>
  );
}

export function SongbookContents({
  projectId,
  songbookSlug,
  items,
  countComments,
  collapsedSections,
  onToggleSection,
  onOpenNewVersions,
  forks,
  onSwap,
}: {
  projectId: string;
  songbookSlug: string;
  items: readonly NumberedSongbookItemViewModel[];
  countComments: CountComments;
  collapsedSections: ReadonlySet<string>;
  onToggleSection: (key: string) => void;
  onOpenNewVersions?: (scoreId: string) => void;
  forks: ReadonlyMap<string, string>;
  onSwap?: (scoreId: string, forkId: string) => void;
}) {
  const id = useId();
  const groups = useMemo(() => groupContents(items), [items]);
  const [result, setResult] = useState<{ items: typeof items; counts: PinnedCommentCounts }>();
  // Don't show an earlier snapshot's counts while this one is loading.
  const counts = result?.items === items ? result.counts : undefined;
  useEffect(() => {
    const request = new AbortController();
    void loadPinnedCommentCounts(items, countComments, request.signal).then((counts) => {
      if (!request.signal.aborted) {
        setResult({ items, counts });
      }
    });
    return () => request.abort();
  }, [items, countComments]);

  const total = summarizePinnedCommentCounts(items, counts);
  const outcomes = counts ? new Set(counts.values()) : undefined;
  return (
    <section className="songbook-contents mb-4" aria-labelledby={`${id}-title`}>
      <div className="songbook-contents-heading">
        <h2 id={`${id}-title`}>Músicas do caderninho</h2>
        {groups.length > 0 && (
          <p className="songbook-contents-total" role="status">
            <BsChat aria-hidden="true" />
            <span>{typeof total === "number" ? <><strong>{commentLabel(total)}</strong> nas versões fixadas</>
              : total === "loading" ? "Carregando contagem de comentários…" : "Total de comentários indisponível"}
            </span>
          </p>
        )}
      </div>
      {groups.length === 0 && <p className="text-muted mb-0">Nenhuma música neste caderninho.</p>}
      <div className="songbook-contents-groups">
        {groups.map(({ key, title, scores }, index) => {
          const open = !collapsedSections.has(key);
          const cardsId = `${id}-cards-${index}`;
          return (
            <div key={key}>
              {title !== undefined && (
                <h3 className="songbook-contents-section-title">
                  {scores.length === 0 ? <span className="songbook-contents-section">{title}</span> : (
                    <button
                      type="button"
                      className="songbook-contents-section"
                      aria-expanded={open}
                      aria-controls={cardsId}
                      onClick={() => onToggleSection(key)}
                    >
                      {open ? <BsChevronDown aria-hidden="true" /> : <BsChevronRight aria-hidden="true" />}
                      <span className="songbook-contents-section-name">{title}</span>
                      <span className="songbook-contents-section-size">
                        {scores.length} música{scores.length === 1 ? "" : "s"}
                      </span>
                      {!open && (
                        <span className="songbook-contents-subtotal">
                          <CommentCount count={summarizePinnedCommentCounts(scores, counts)} />
                        </span>
                      )}
                    </button>
                  )}
                </h3>
              )}
              {scores.length > 0 && (
                <ol className="songbook-contents-grid" id={cardsId} role="list" hidden={!open}>
                  {open && scores.map((item) => (
                    <SongbookScoreCard
                      key={item.score.id}
                      item={item}
                      projectId={projectId}
                      songbookSlug={songbookSlug}
                      count={counts?.get(item.score.id) ?? "loading"}
                      forkId={forks.get(item.score.id)}
                      onOpenNewVersions={onOpenNewVersions}
                      onSwap={onSwap}
                    />
                  ))}
                </ol>
              )}
            </div>
          );
        })}
      </div>
      {outcomes?.has("restricted") && (
        <p className="songbook-contents-note">A contagem só aparece nas versões cujos comentários você pode ver.</p>
      )}
      {outcomes?.has("error") && (
        <p className="songbook-contents-note">Não foi possível carregar a contagem de comentários de todas as versões.</p>
      )}
      {items.some((item) => !isSongbookSection(item) && item.deleted) && (
        <p className="songbook-contents-note">{REMOVED_SCORES_NOTE}</p>
      )}
    </section>
  );
}

function SongbookScoreCard({
  item,
  projectId,
  songbookSlug,
  count,
  forkId,
  onOpenNewVersions,
  onSwap,
}: {
  item: NumberedSongbookScoreViewModel;
  projectId: string;
  songbookSlug: string;
  count: DisplayCount;
  forkId?: string;
  onOpenNewVersions?: (scoreId: string) => void;
  onSwap?: (scoreId: string, forkId: string) => void;
}) {
  const { score, deleted } = item;
  return (
    <li className={`songbook-contents-card${deleted ? " text-muted" : ""}`}>
      <span className="songbook-contents-number">{item.index}</span>
      <div className="songbook-contents-card-body">
        <div className="songbook-contents-card-heading">
          {deleted ? <s>{score.title}</s> : (
            <Link to={songbookScorePath(projectId, songbookSlug, score.id)}>{score.title}</Link>
          )}
          {hasNewerVersion(item) && (onOpenNewVersions ? (
            <button
              type="button"
              className="songbook-contents-badge"
              aria-haspopup="dialog"
              aria-label={`nova versão de ${score.title}: comparar e atualizar`}
              onClick={() => onOpenNewVersions(score.id)}
            >
              <Badge variant="accent">nova versão</Badge>
            </button>
          ) : (
            <Link to={scorePath(score.id)}>
              <Badge variant="accent">nova versão</Badge>
            </Link>
          ))}
        </div>
        <p className="songbook-contents-composer" title={score.composer}>{score.composer}</p>
        <div className="songbook-contents-revision">
          <span className="songbook-contents-version">
            <span className="visually-hidden">Versão fixada: </span>
            {songbookScoreVersionLabel(item, projectId)}
          </span>
          {!deleted && <CommentCount count={count} />}
        </div>
        {!deleted && forkId && (
          <div className="songbook-contents-fork">
            <Link to={scorePath(forkId)}><Badge variant="accent">derivação disponível</Badge></Link>
            {onSwap && (
              <Button size="sm" variant="text" className="py-0 px-0 small" onClick={() => onSwap(score.id, forkId)}>
                trocar pela derivação
              </Button>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
