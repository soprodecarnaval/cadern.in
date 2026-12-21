import { useId, useState } from "react";
import { Alert, Spinner } from "react-bootstrap";
import type { SongbookDoc, SongbookRevisionDoc } from "../../../../../types/docs";
import type { NumberedSongbookItemViewModel } from "../../../../../types/viewModels";
import type { WithId } from "../../../../lib/db";
import { instrumentLabel } from "../../../../lib/preferredInstrument";
import {
  PublicationError,
  publishSongbook,
  type PublicationProgress,
  type PublicationServices,
} from "../../../../lib/publishSongbook";
import { publicSongbookPath } from "../../../../lib/routes";
import { publishedSongbookRevisionId } from "../../../../lib/songbook";
import { Button } from "../../../atoms/Button";
import { Link } from "../../../atoms/Link";
import { Modal } from "../../../atoms/Modal";

type State =
  | { stage: "closed" | "confirm" | "confirmUnpublish" | "unpublishing" }
  | { stage: "done"; replaced: boolean }
  | { stage: "failed" | "unpublishFailed"; message: string }
  | PublicationProgress;

export function SongbookPublicationButton({ services, songbook, revision, items, onChange }: {
  services: PublicationServices & Pick<typeof import("../../../../lib/db"), "unpublishSongbook">;
  songbook: WithId<SongbookDoc>;
  revision: WithId<SongbookRevisionDoc>;
  items: NumberedSongbookItemViewModel[];
  onChange: (updated: WithId<SongbookDoc>) => void;
}) {
  const heading = useId();
  const [state, setState] = useState<State>({ stage: "closed" });
  const publishedId = publishedSongbookRevisionId(songbook);
  const publishedNumber = songbook.publication?.revisionNumber ?? revision.revisionNumber;
  const latest = `v${revision.revisionNumber}`;
  const publishing = state.stage === "generating" || state.stage === "uploading" || state.stage === "publishing";
  const withdrawing = state.stage === "confirmUnpublish" || state.stage === "unpublishing" || state.stage === "unpublishFailed";
  const busy = publishing || state.stage === "unpublishing";
  const done = state.stage === "done";
  const close = () => setState({ stage: "closed" });

  async function publish() {
    try {
      const publication = await publishSongbook(services, songbook, revision, items, setState);
      onChange({ ...songbook, isPublished: true, publication });
      setState({ stage: "done", replaced: !!publishedId });
    } catch (error) {
      setState({
        stage: "failed",
        message: error instanceof PublicationError ? error.message : "Não foi possível publicar o caderninho. Tente novamente.",
      });
    }
  }

  async function unpublish() {
    setState({ stage: "unpublishing" });
    try {
      await services.unpublishSongbook(songbook);
      onChange({ ...songbook, isPublished: false });
      close();
    } catch (error) {
      setState({
        stage: "unpublishFailed",
        message: error instanceof PublicationError ? error.message : "Não foi possível despublicar o caderninho. Tente novamente.",
      });
    }
  }

  return (
    <>
      {publishedId !== revision.id && (
        <Button size="sm" aria-haspopup="dialog" onClick={() => setState({ stage: "confirm" })}>
          Publicar {latest}
        </Button>
      )}
      {publishedId && (
        <Button size="sm" variant="text" aria-haspopup="dialog" onClick={() => setState({ stage: "confirmUnpublish" })}>
          Despublicar v{publishedNumber}
        </Button>
      )}
      <Modal
        show={state.stage !== "closed"}
        onHide={close}
        backdrop={busy ? "static" : true}
        keyboard={!busy}
        aria-labelledby={heading}
        centered
      >
        <Modal.Header closeButton={!busy} closeLabel="Fechar">
          <Modal.Title id={heading}>
            {withdrawing ? `Despublicar v${publishedNumber}?` : done ? `${latest} publicada` :
              publishing ? `Publicando ${latest}` : `Publicar ${latest}?`}
          </Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <p className="text-break"><strong>{songbook.title}</strong></p>
          {withdrawing ? (
            <>
              <p>Só os membros do projeto poderão abrir o caderninho. Nenhuma versão será apagada.</p>
              <p className="mb-0">Os links dos PDFs já compartilhados continuarão funcionando.</p>
              {state.stage === "unpublishing" && <p role="status">Despublicando…</p>}
            </>
          ) : publishing ? (
            <div role="status">
              {state.stage === "publishing" ? "Concluindo publicação…" : (
                <>
                  <p>PDF {state.number} de {state.total} · {instrumentLabel(state.instrument)}</p>
                  {state.stage === "generating" ? (
                    <><Spinner animation="border" size="sm" aria-hidden /> Gerando PDF…</>
                  ) : (
                    <>
                      Enviando PDF… {state.percent}%
                      <progress className="w-100" style={{ accentColor: "var(--ds-ink)" }}
                        aria-label="Envio do PDF" value={state.percent} max={100} />
                    </>
                  )}
                </>
              )}
            </div>
          ) : done ? (
            <>
              <p>{state.replaced
                ? "O link do caderninho é o mesmo. Os links dos PDFs anteriores continuam válidos."
                : "Agora qualquer pessoa pode abrir o caderninho."}</p>
              <Link to={publicSongbookPath(songbook.projectId, songbook.slug)} variant="primary">
                Abrir caderninho
              </Link>
              <p className="mt-4 mb-2 fw-bold">PDFs da {latest}</p>
              <div className="d-flex gap-2">
                {Object.entries(songbook.publication?.urls ?? {}).map(([instrument, url]) => (
                  <Link key={instrument} size="sm" to={url} reloadDocument download>
                    {instrumentLabel(instrument)}
                  </Link>
                ))}
              </div>
            </>
          ) : (
            <>
              {publishedId ? (
                <p>A {latest} vai substituir a v{publishedNumber} no mesmo link só depois do envio de todos os PDFs.</p>
              ) : (
                <p>Vamos gerar e enviar um PDF por instrumento. Depois, qualquer pessoa poderá abrir o caderninho.</p>
              )}
              <p className="mb-0">Os links dos PDFs continuarão funcionando mesmo se você despublicar o caderninho.</p>
            </>
          )}
          {"message" in state && <Alert className="mt-3 mb-0" variant="danger">{state.message}</Alert>}
        </Modal.Body>
        {!busy && (
          <Modal.Footer>
            <Button variant="secondary" onClick={close}>{done ? "Fechar" : "Cancelar"}</Button>
            {withdrawing ? (
              <Button variant="danger-secondary" onClick={() => void unpublish()}>Despublicar v{publishedNumber}</Button>
            ) : !done && (
              <Button onClick={() => void publish()}>
                {state.stage === "failed" ? "Tentar novamente" : `Publicar ${latest}`}
              </Button>
            )}
          </Modal.Footer>
        )}
      </Modal>
    </>
  );
}
