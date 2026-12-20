import { useEffect, useRef, useState } from "react";
import { Spinner } from "react-bootstrap";
import { Link } from "react-router-dom";
import { Badge } from "../../../atoms/Badge";
import { Button } from "../../../atoms/Button";
import { Checkbox } from "../../../atoms/Choice";
import { Input } from "../../../atoms/Input";
import { Modal } from "../../../atoms/Modal";
import { repinNote } from "../../../../lib/songbook";
import { scoreRevisionPath } from "../../../../lib/routes";
import "./SongbookNewVersionsModal.css";

export interface NewVersionRevision {
  id: string;
  // "v3", or "outro-projeto/v3" for another project's score.
  label: string;
  revisionNumber: number;
  uploadedAt: Date | null;
  // Null when the uploader isn't a member of the songbook's project.
  uploaderName: string | null;
  notes: string;
  reformat: boolean;
}

export interface NewVersionRow {
  scoreId: string;
  index: number;
  title: string;
  composer: string;
  pinned: NewVersionRevision;
  latest: NewVersionRevision;
}

export type NewVersionRows = NewVersionRow[] | "loading" | "error";

const NOTE_LABEL = "O que mudou nesta versão? (opcional)";

function revisionMeta(revision: NewVersionRevision): string {
  return [
    revision.uploadedAt?.toLocaleDateString("pt-BR"),
    revision.uploaderName,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Lists the songbook's scores that have a newer version, with links to the
 * pinned and latest versions, and saves one songbook version re-pinning the
 * ones checked. Nothing starts checked: each update is a deliberate choice.
 */
export function SongbookNewVersionsModalView({
  show,
  rows,
  focusScoreId = null,
  onRetry,
  onSave,
  onClose,
}: {
  show: boolean;
  rows: NewVersionRows;
  // Scrolled to, highlighted and focused on open (a row's "nova versão").
  focusScoreId?: string | null;
  onRetry: () => void;
  // Resolves to the new songbook version's number.
  onSave: (scoreIds: string[], note: string) => Promise<number>;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState<{ revisionNumber: number; titles: string[] } | null>(null);
  // Hidden as soon as they're saved, before the page reloads its list.
  const [updated, setUpdated] = useState<ReadonlySet<string>>(new Set());
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const focusTarget = useRef<HTMLInputElement>(null);

  const loaded = Array.isArray(rows);
  const remaining = loaded ? rows.filter((r) => !updated.has(r.scoreId)) : [];
  const chosen = remaining.filter((r) => selected.has(r.scoreId));
  const automaticNote = chosen.length > 0 ? repinNote(chosen.map((r) => r.title)) : "";

  // Once the rows are there: the asked-for score, in view and focused.
  useEffect(() => {
    if (!show || !loaded || !focusScoreId || !focusTarget.current) {
      return;
    }
    focusTarget.current.scrollIntoView({ block: "center" });
    focusTarget.current.focus();
    setHighlighted(focusScoreId);
    const timer = setTimeout(() => setHighlighted(null), 1500);
    return () => clearTimeout(timer);
  }, [show, loaded, focusScoreId]);

  const toggle = (scoreId: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(scoreId)) {
        next.add(scoreId);
      }
      return next;
    });
  };

  const handleSave = async () => {
    const ids = chosen.map((r) => r.scoreId);
    setPending(true);
    setError(false);
    setSaved(null);
    try {
      const revisionNumber = await onSave(ids, note);
      setSaved({ revisionNumber, titles: chosen.map((r) => r.title) });
      setUpdated((current) => new Set([...current, ...ids]));
      setSelected(new Set());
      setNote("");
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  };

  const close = () => {
    if (!pending) {
      onClose();
    }
  };

  return (
    <Modal
      show={show}
      onHide={close}
      size="lg"
      aria-labelledby="songbook-new-versions-title"
      className="songbook-new-versions"
    >
      <Modal.Header closeButton closeLabel="Fechar">
        <Modal.Title id="songbook-new-versions-title">
          Partituras com nova versão
        </Modal.Title>
      </Modal.Header>
      <Modal.Body>
        {saved && (
          <p className="alert alert-success" role="status">
            Caderninho salvo como versão #{saved.revisionNumber}:{" "}
            {saved.titles.join(", ")}.
          </p>
        )}
        {error && (
          <p className="alert alert-danger" role="alert">
            Não foi possível salvar. Nada foi alterado; tente de novo.
          </p>
        )}
        {rows === "loading" && (
          <div className="d-flex align-items-center gap-2">
            <Spinner animation="border" size="sm" /> Carregando as versões…
          </div>
        )}
        {rows === "error" && (
          <div role="alert">
            <p>Não foi possível carregar as versões.</p>
            <Button variant="secondary" onClick={onRetry}>
              Tentar de novo
            </Button>
          </div>
        )}
        {loaded && remaining.length === 0 && (
          <p className="text-muted text-center my-3">
            Todas as partituras estão na versão mais recente.
          </p>
        )}
        {remaining.length > 0 && (
          <>
            <p className="songbook-new-versions-intro">
              Abra as duas versões para comparar e marque as que quer
              atualizar. Os links abrem em outra aba.
            </p>
            <ul className="songbook-new-versions-list">
              {remaining.map((row) => (
                <li
                  key={row.scoreId}
                  className={[
                    "songbook-new-versions-row",
                    selected.has(row.scoreId) ? "is-selected" : "",
                    highlighted === row.scoreId ? "is-highlighted" : "",
                  ].join(" ")}
                >
                  <Checkbox
                    ref={row.scoreId === focusScoreId ? focusTarget : undefined}
                    className="is-block"
                    checked={selected.has(row.scoreId)}
                    disabled={pending}
                    onChange={() => toggle(row.scoreId)}
                    aria-describedby={`new-versions-${row.scoreId}`}
                    label={
                      <>
                        <span className="text-muted me-2">{row.index}</span>
                        <span className="songbook-new-versions-title">{row.title}</span>
                        {row.composer && (
                          <span className="text-muted"> · {row.composer}</span>
                        )}
                        {row.latest.reformat && (
                          <Badge className="ms-2">reformatação</Badge>
                        )}
                      </>
                    }
                  />
                  <div
                    className="songbook-new-versions-details"
                    id={`new-versions-${row.scoreId}`}
                  >
                    <dl className="songbook-new-versions-versions">
                      {(
                        [
                          ["No caderninho", "versão no caderninho", row.pinned],
                          ["Mais recente", "versão mais recente", row.latest],
                        ] as const
                      ).map(([term, name, revision]) => (
                        <div key={term}>
                          <dt>{term}</dt>
                          <dd>
                            <Link
                              to={scoreRevisionPath(row.scoreId, revision.id)}
                              target="_blank"
                              rel="noopener"
                              aria-label={`${row.title}: ${name}, ${revision.label} (abre em outra aba)`}
                            >
                              {revision.label} ↗
                            </Link>
                            <span className="text-muted">
                              {revisionMeta(revision)}
                              {revision === row.latest &&
                                row.latest.revisionNumber -
                                  row.pinned.revisionNumber >
                                  1 &&
                                ` · ${row.latest.revisionNumber - row.pinned.revisionNumber} versões depois`}
                            </span>
                          </dd>
                        </div>
                      ))}
                    </dl>
                    {row.latest.notes && (
                      <p className="songbook-new-versions-note">
                        “{row.latest.notes}”
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <label htmlFor="songbook-new-versions-note" className="form-label mt-3">
              {NOTE_LABEL}
            </label>
            <Input
              id="songbook-new-versions-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={automaticNote}
              disabled={pending}
              aria-describedby="songbook-new-versions-note-hint"
            />
            <p
              id="songbook-new-versions-note-hint"
              className="songbook-new-versions-hint text-muted"
            >
              {automaticNote
                ? `Se ficar vazio: “${automaticNote}”.`
                : "Se ficar vazio, a nota lista as partituras atualizadas."}
            </p>
          </>
        )}
      </Modal.Body>
      <Modal.Footer className="songbook-new-versions-footer">
        {remaining.length > 0 ? (
          <>
            <p className="songbook-new-versions-count text-muted" aria-live="polite">
              {chosen.length === 0
                ? "Nenhuma marcada."
                : `${chosen.length} de ${remaining.length} marcada${chosen.length === 1 ? "" : "s"}.`}
            </p>
            {/* Once something is saved, there is nothing left to cancel. */}
            <Button variant="secondary" disabled={pending} onClick={close}>
              {saved ? "Fechar" : "Cancelar"}
            </Button>
            <Button
              disabled={pending || chosen.length === 0}
              onClick={() => void handleSave()}
            >
              {pending
                ? "Salvando…"
                : chosen.length > 0
                  ? `Atualizar ${chosen.length}`
                  : "Atualizar"}
            </Button>
          </>
        ) : (
          <Button onClick={close}>Fechar</Button>
        )}
      </Modal.Footer>
    </Modal>
  );
}
