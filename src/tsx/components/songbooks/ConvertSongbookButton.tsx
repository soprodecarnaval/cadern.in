import { useEffect, useId, useRef, useState } from "react";
import { Alert } from "react-bootstrap";
import type { ConversionProgress, ConversionResult } from "../../../lib/convertSongbook";
import { Button } from "../../atoms/Button";
import { Modal } from "../../atoms/Modal";

export function ConvertSongbookButton({
  isPublished, rerun, onConvert, onDone,
}: {
  isPublished: boolean;
  rerun: boolean;
  onConvert: (onProgress: (progress: ConversionProgress) => void, signal: AbortSignal) => Promise<ConversionResult>;
  onDone: () => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ConversionProgress>();
  const [result, setResult] = useState<ConversionResult>();
  const [error, setError] = useState("");
  const active = useRef<AbortController>();
  useEffect(() => () => {active.current?.abort();}, []);
  const close = () => {
    if (busy) {return;}
    setOpen(false);
    if (result?.revisionId) {onDone();}
  };
  const start = async () => {
    if (active.current) {return;}
    const run = new AbortController();
    active.current = run;
    setBusy(true);
    setProgress(undefined);
    setError("");
    try {
      const done = await onConvert(setProgress, run.signal);
      if (!run.signal.aborted) {setResult(done);}
    } catch (failure) {
      if (!run.signal.aborted) {setError(failure instanceof Error ? failure.message : "Não foi possível converter o caderninho.");}
    } finally {
      active.current = undefined;
      if (!run.signal.aborted) {setBusy(false);}
    }
  };
  return <>
    <Button size="sm" variant="secondary" onClick={() => {
      setError("");
      setResult(undefined);
      setOpen(true);
    }}>
      {rerun ? "Refazer piratas por posição" : "Converter piratas por posição"}
    </Button>
    <Modal show={open} onHide={close} aria-labelledby={id} centered>
      <Modal.Header closeButton={!busy} closeLabel="Fechar">
        <Modal.Title id={id}>Converter piratas por posição</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        {!result && <>
          <p>Serão criadas novas versões das partituras e deste caderninho. As versões anteriores não serão alteradas.</p>
          {rerun && <p>As partituras já convertidas serão reformatadas a partir das versões originais. As edições deste caderninho serão mantidas.</p>}
          {isPublished && <Alert variant="warning">A nova versão ficará pública assim que a conversão terminar.</Alert>}
        </>}
        {busy && <p role="status">
          {progress ? `${progress.stage === "checking" ? "Verificando" : "Convertendo"} ${progress.done + 1} de ${progress.total}${progress.title ? `: ${progress.title}` : ""}…` : "Preparando a conversão…"}
        </p>}
        {error && <Alert variant="danger">{error.split("\n").map((line, i) => <div key={i}>{line}</div>)}</Alert>}
        {result && <>
          <p role="status">{result.revisionId
            ? `Nova versão criada. ${result.converted.length} partitura(s) convertida(s).`
            : "Nenhuma partitura precisava ser convertida nesta versão."}</p>
          {result.outsideBase.length > 0 && <>
            <p>Partituras mantidas por não ter sido possível encontrar a versão original:</p>
            <ul>{result.outsideBase.map((name, i) => <li key={i}>{name}</li>)}</ul>
          </>}
        </>}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" disabled={busy} onClick={close}>{result ? "Concluir" : "Cancelar"}</Button>
        {!result && <Button disabled={busy} onClick={() => void start()}>{busy ? "Convertendo…" : "Converter"}</Button>}
      </Modal.Footer>
    </Modal>
  </>;
}
