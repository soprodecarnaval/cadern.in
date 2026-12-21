import { useEffect, useId, useRef, useState } from "react";
import { Link as RouterLink } from "react-router-dom";
import type { ConversionProgress, ConversionResult } from "../../../lib/convertSongbook";
import { VALVE_POSITIONS } from "../../../lib/instruments/fingerings";
import type { PirataStatus } from "../../../lib/pirataStatus";
import { articlePath } from "../../../lib/routes";
import { Badge } from "../../atoms/Badge";
import { Button } from "../../atoms/Button";
import "./ConvertSongbookBanner.css";

/** About what a run of carnaval-bh/2026 took per song (029). */
const SECONDS_PER_SONG = 3.3;
const ARTICLE = articlePath("novo-pirata-trompete");
const songs = (count: number) => `${count} ${count === 1 ? "música" : "músicas"}`;
const minutes = (count: number) => {
  const total = Math.max(1, Math.round((count * SECONDS_PER_SONG) / 60));
  return `${total} ${total === 1 ? "minuto" : "minutos"}`;
};

type Run =
  | { kind: "idle"; error?: string; cancelled?: boolean }
  | { kind: "running"; progress?: ConversionProgress }
  | { kind: "done"; result: ConversionResult };

export type ConvertSongbookBannerProps = {
  /** `converted`: an administrator opened it from the badge to convert every song again. */
  status: Extract<PirataStatus, { kind: "pending" | "converted" }>;
  revisionNumber: number;
  isPublished: boolean;
  /** Without it (editors), the banner explains and points to an administrator. */
  onConvert?: (onProgress: (progress: ConversionProgress) => void, signal: AbortSignal) => Promise<ConversionResult>;
  /** After a run that created a version: show it. */
  onDone: () => void;
  /** Closes the banner opened from the badge. */
  onClose?: () => void;
};

/**
 * The move to position piratas on a songbook's manage page (029): explains it, converts the songs
 * still on the old pirata with the progress, cancel and result in place, and tells editors who can.
 */
export function ConvertSongbookBanner({ status, revisionNumber, isPublished, onConvert, onDone, onClose }: ConvertSongbookBannerProps) {
  const detailsId = useId();
  const [run, setRun] = useState<Run>({ kind: "idle" });
  const [open, setOpen] = useState(false);
  const active = useRef<AbortController>();
  useEffect(() => () => {active.current?.abort();}, []);
  const count = status.kind === "pending" ? status.titles.length : status.songs;

  const start = async () => {
    if (!onConvert || active.current) {return;}
    const controller = new AbortController();
    active.current = controller;
    setRun({ kind: "running" });
    try {
      const result = await onConvert((progress) => {
        if (!controller.signal.aborted) {setRun({ kind: "running", progress });}
      }, controller.signal);
      if (!controller.signal.aborted) {setRun({ kind: "done", result });}
    } catch (failure) {
      if (!controller.signal.aborted) {
        setRun({ kind: "idle", error: failure instanceof Error ? failure.message : "Não foi possível converter o caderninho." });
      }
    } finally {
      active.current = undefined;
    }
  };
  const cancel = () => {
    active.current?.abort();
    active.current = undefined;
    setRun({ kind: "idle", cancelled: true });
  };

  if (run.kind === "running") {
    const { progress } = run;
    return (
      <section className="convert-banner" aria-label="Conversão para o pirata novo">
        <span className="convert-banner-icon" aria-hidden>🏴‍☠️</span>
        <div className="convert-banner-body">
          <p role="status">
            <strong>{progress
              ? `${progress.stage === "checking" ? "Verificando" : "Convertendo"} ${progress.done + 1} de ${progress.total}`
              : "Preparando a conversão…"}</strong>
            {progress?.title ? `: ${progress.title}…` : ""}
          </p>
          <progress className="convert-banner-progress" max={progress?.total ?? 1}
            value={progress?.done}
            aria-label="Progresso da conversão" />
          <div className="convert-banner-actions">
            <span className="convert-banner-note">A aba pode ficar em segundo plano enquanto converte.</span>
            <Button size="sm" variant="secondary" className="ms-auto" onClick={cancel}>Cancelar</Button>
          </div>
        </div>
      </section>
    );
  }

  if (run.kind === "done") {
    const { result } = run;
    return (
      <section className="convert-banner is-calm" aria-label="Conversão para o pirata novo">
        <span className="convert-banner-icon" aria-hidden>🏴‍☠️</span>
        <div className="convert-banner-body">
          <p role="status">{result.revisionId
            ? <><strong>Pronto! Versão #{revisionNumber + 1} criada com o pirata novo.</strong> {songs(result.converted.length)} {result.converted.length === 1 ? "convertida" : "convertidas"}.</>
            : <strong>Nenhuma música precisava ser convertida.</strong>}</p>
          {result.outsideBase.length > 0 && <>
            <p className="mt-2">Mantidas por não ter sido possível encontrar a versão original:</p>
            <ul className="mb-0">{result.outsideBase.map((name, i) => <li key={i}>{name}</li>)}</ul>
          </>}
          {result.revisionId && (
            <div className="convert-banner-actions">
              <Button size="sm" onClick={onDone}>Ver versão #{revisionNumber + 1}</Button>
            </div>
          )}
        </div>
      </section>
    );
  }

  const outcome = <>
    {run.cancelled && <p className="convert-banner-note mt-2" role="status">Conversão cancelada. Nenhuma versão do caderninho foi criada.</p>}
    {run.error && <div className="convert-banner-error" role="alert">{run.error.split("\n").map((line, i) => <div key={i}>{line}</div>)}</div>}
  </>;
  const newVersion = `Cria a versão #${revisionNumber + 1}${isPublished ? ", que fica pública assim que a conversão terminar" : ""}.`;

  if (status.kind === "converted") {
    return (
      <section className="convert-banner is-calm" aria-label="Pirata novo">
        <span className="convert-banner-icon" aria-hidden>🏴‍☠️</span>
        <div className="convert-banner-body">
          <p><strong>Este caderninho já usa o pirata novo.</strong><br />
            Reconverter refaz {count === 1 ? "a música" : `todas as ${songs(count)}`} a partir do pirata antigo, por exemplo
            depois de uma melhoria na formatação. {newVersion} Leva cerca de {minutes(count)}.</p>
          <div className="convert-banner-actions">
            {onConvert && <Button size="sm" onClick={() => void start()}>Reconverter {count === 1 ? "a música" : "todas as músicas"}</Button>}
            {onClose && <Button size="sm" variant="text" onClick={onClose}>Fechar</Button>}
          </div>
          {outcome}
        </div>
      </section>
    );
  }

  const added = status.converted;
  return (
    <section className={`convert-banner ${added ? "is-calm" : ""}`} aria-label="Pirata novo">
      <span className="convert-banner-icon" aria-hidden>🏴‍☠️</span>
      <div className="convert-banner-body">
        {added
          ? <p><strong>{count === 1 ? "1 música ainda está" : `${count} músicas ainda estão`} com o pirata antigo:</strong> {status.titles.join(", ")}.</p>
          : <p><strong>A mudança para o novo pirata é totalmente automática!</strong><br />
            A versão com o pirata antigo permanece disponível e pode ser impressa no verso do caderno.</p>}
        {!onConvert && <p className="convert-banner-note mt-2">Peça a um administrador do projeto para converter este caderninho.</p>}
        {(onConvert || !added) && (
          <div className="convert-banner-actions">
            {onConvert && <Button size="sm" onClick={() => void start()}>Converter {songs(count)}</Button>}
            {!added && (
              <Button size="sm" variant="text" aria-expanded={open} aria-controls={detailsId} onClick={() => setOpen(!open)}>
                {open ? "Fechar" : "O que muda?"}
              </Button>
            )}
          </div>
        )}
        {outcome}
        {!added && (
          <div id={detailsId} className="convert-banner-details" hidden={!open}>
            <p><strong>Cada combinação de pistos vira um número de posição, de 1 a 7.</strong> É o mesmo número para trompete, tuba, bombardino e trombone.</p>
            <div className="convert-banner-table-scroll" role="region" aria-label="Pistos e posições" tabIndex={0}>
              <table className="convert-banner-table">
                <tbody>
                  <tr><th scope="row">Pirata antigo</th>{Object.keys(VALVE_POSITIONS).map((valves) => <td key={valves}>{valves}</td>)}</tr>
                  <tr><th scope="row">Pirata novo</th>{Object.values(VALVE_POSITIONS).map((position) => <td key={position}><strong>{position}</strong></td>)}</tr>
                </tbody>
              </table>
            </div>
            <ul>
              <li><strong>Muda:</strong> as partes de trompete, tuba e bombardino. Os números ficam maiores e a partitura é reformatada.</li>
              <li><strong>Não muda:</strong> trombone de vara, os outros instrumentos, a ordem, as seções e as capas.</li>
              <li><strong>Continua disponível:</strong> o trompete com o pirata antigo, no leitor como «Trompete (pirata antigo)», e no verso do PDF de trompete, se escolhido em Configurações de PDF e impressão.</li>
              <li><strong>Versões:</strong> a conversão cria a versão #{revisionNumber + 1}. A #{revisionNumber} continua no Histórico.{isPublished ? ` Como o caderninho está publicado, a #${revisionNumber + 1} fica pública assim que a conversão terminar.` : ""}</li>
              <li><strong>Tempo:</strong> cerca de {minutes(count)} para {songs(count)}. A aba pode ficar em segundo plano.</li>
            </ul>
            <p>Para entender mais sobre o novo pirata, leia <RouterLink to={ARTICLE}>o artigo no nosso blog</RouterLink>.</p>
          </div>
        )}
      </div>
    </section>
  );
}

/** The mark of a converted songbook; for administrators, it opens the banner to convert again. */
export function PirataBadge({ expanded, onToggle }: { expanded?: boolean; onToggle?: () => void }) {
  if (!onToggle) {return <Badge variant="accent">🏴‍☠️ pirata novo</Badge>;}
  return (
    <button type="button" className="pirata-badge-toggle" aria-expanded={!!expanded} onClick={onToggle}>
      <Badge variant="accent">🏴‍☠️ pirata novo <span aria-hidden>{expanded ? "▴" : "▾"}</span></Badge>
    </button>
  );
}
