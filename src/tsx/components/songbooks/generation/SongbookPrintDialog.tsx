import { useEffect, useId, useState } from "react";
import { Alert } from "react-bootstrap";
import type { FingeringOrigin, SongbookDoc, SongbookPrintSettings, SongbookRevisionDoc } from "../../../../../types/docs";
import type { NumberedSongbookItemViewModel } from "../../../../../types/viewModels";
import type { Instrument } from "../../../../../types/instrument";
import type { WithId } from "../../../../lib/db";
import { buildSongbookSections, type Section } from "../../../../lib/pdfGeneration";
import { instrumentLabel } from "../../../../lib/preferredInstrument";
import { fromSongbookRevision, readerRevisionId } from "../../../../lib/songbook";
import { printableInstruments, printOptions, publishedPdfUrls } from "../../../../lib/songbookPrint";
import { legacyTrumpetFor, unverifiedTrumpetParts } from "../../../../lib/trumpetDuplex";
import { downloadAs } from "../../../../lib/scoreDownload";
import { safeFilename } from "../../../../lib/partFiles";
import { Button } from "../../../atoms/Button";
import { Checkbox } from "../../../atoms/Choice";
import { Modal } from "../../../atoms/Modal";
import type { ArrangementPdfEntry } from "../../../../createSongBook";

export type SongbookPrintServices = Pick<typeof import("../../../../lib/db"), "getSongbookRevision"> & {
  loadPinnedScores: typeof import("../../../../lib/songbookScores").loadPinnedScores;
};

type PrintBook = {
  sections: Section[];
  covers: SongbookRevisionDoc["covers"];
  print: SongbookRevisionDoc["print"];
  instruments: Instrument[];
  // Instruments printed from their fallback's parts (038), e.g. tuba → trombone.
  via: Map<Instrument, Instrument>;
  arrangements: ArrangementPdfEntry[];
  withoutArrangement: number;
  fingeringOrigin?: FingeringOrigin;
};

/** "Tuba (com trombone)" when the parts come from a fallback (038). */
function printLabel(instrument: Instrument, via: Instrument | undefined): string {
  return via ? `${instrumentLabel(instrument)} (com ${via})` : instrumentLabel(instrument);
}

/** A version already loaded, as Gerenciar's print settings have it. */
export type SongbookPrintSource = {
  revision: Pick<SongbookRevisionDoc, "covers" | "print" | "fingeringBaseRevisionId">;
  items: NumberedSongbookItemViewModel[];
};

/**
 * Imprimir: chooses parts and arrangements and downloads the PDFs with the
 * version's saved print settings (038). From the print settings, `source`
 * gives the version already loaded and `settings` those not yet saved,
 * for a test print.
 */
export function SongbookPrintDialog({ songbook, onHide, settings, ...from }: {
  songbook: WithId<SongbookDoc>;
  onHide: () => void;
  settings?: SongbookPrintSettings;
} & (
  | { services: SongbookPrintServices; source?: never }
  | { source: SongbookPrintSource; services?: never }
)) {
  const { services, source } = from;
  const revisionId = readerRevisionId(songbook);
  const heading = useId();
  const [book, setBook] = useState<PrintBook | null>(null);
  const [selectedParts, setSelectedParts] = useState<Instrument[]>([]);
  const [includeArrangements, setIncludeArrangements] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        let loaded: SongbookPrintSource;
        if (source) {
          loaded = source;
        } else {
          const revision = await services.getSongbookRevision(songbook.id, revisionId);
          if (!revision) {throw new Error("Caderninho não encontrado.");}
          loaded = { revision, items: fromSongbookRevision(revision, await services.loadPinnedScores(revision)) };
        }
        const revision = { covers: loaded.revision.covers, print: settings ?? loaded.revision.print };
        const sections = buildSongbookSections(loaded.items);
        const scores = sections.flatMap((section) => section.scores).filter((item) => !item.deleted);
        // With parts, or through an enabled fallback (038).
        const printable = printableInstruments(sections, revision);
        const instruments = printable.map((p) => p.instrument);
        const via = new Map(printable.flatMap((p) => p.via ? [[p.instrument, p.via] as const] : []));
        const arrangements = scores.flatMap(({ score, revision }) => revision.arrangementSvg?.length
          ? [{ title: score.title, urls: revision.arrangementSvg }]
          : []);
        const withoutArrangement = scores.length - arrangements.length;
        if (active) {
          const baseRevisionId = loaded.revision.fingeringBaseRevisionId;
          const origin = baseRevisionId ? { songbookId: songbook.id, baseRevisionId } : undefined;
          const fingeringOrigin = scores.some(({ revision }) =>
            revision.parts.some((part) => legacyTrumpetFor(part, origin)?.svg.length)) ? origin : undefined;
          setBook({ sections, covers: revision.covers, print: revision.print, instruments, via, arrangements, withoutArrangement, fingeringOrigin });
        }
      } catch {
        if (active) {setError("Não foi possível carregar este caderninho.");}
      }
    })();
    return () => {active = false;};
  }, [songbook.id, revisionId, services, source, settings, attempt]);

  const hasSelection = selectedParts.length > 0 || includeArrangements;
  const allPartsSelected = !!book?.instruments.length && selectedParts.length === book.instruments.length;
  // The saved choice of the trumpet's back page (029); the modal only prints it.
  const duplex = book?.print?.trumpetBack === "legacy" && selectedParts.includes("trompete") ? book.fingeringOrigin : undefined;
  const blankBacks = book && duplex ? unverifiedTrumpetParts(book.sections, duplex) : [];

  const print = async () => {
    if (!book || !hasSelection || printing) {return;}
    setPrinting(true);
    setError(null);
    try {
      // "Imprimir teste" uses unsaved settings and must always render locally.
      const urls = !source && publishedPdfUrls(songbook, revisionId);
      const printParts = async (instruments: Instrument[], origin?: FingeringOrigin) => {
        if (!instruments.length) {return;}
        if (urls) {
          for (const instrument of instruments) {
            const url = urls[instrument];
            if (!url) {throw new Error("PDF não encontrado.");}
            await downloadAs(url, `${safeFilename(songbook.title)}-${instrument}.pdf`);
          }
          return;
        }
        const { generateSongbookPdfs } = await import("../../../../lib/generateSongbookPdfs");
        await generateSongbookPdfs({
          title: songbook.title,
          sections: book.sections,
          instruments,
          covers: Object.fromEntries(instruments.map((instrument) => [instrument, book.covers[instrument]?.url ?? ""])),
          carnivalMode: false,
          trumpetDuplex: origin,
          // The version's saved print settings (038).
          ...printOptions({ print: book.print }, songbook.id),
        });
      };
      await printParts(book.instruments.filter((instrument) =>
        selectedParts.includes(instrument) && (!duplex || instrument !== "trompete")));
      if (includeArrangements) {
        const { createArrangementSongbookPdf } = await import("../../../../createSongBook");
        await createArrangementSongbookPdf(book.arrangements, songbook.title);
      }
      if (duplex) {
        try {
          await printParts(["trompete"], duplex);
        } catch (failure) {
          setError(`PDF de trompete frente e verso não gerado. ${failure instanceof Error ? failure.message : ""}`);
        }
      }
    } catch {
      setError("Não foi possível baixar o PDF. Tente novamente.");
    } finally {
      setPrinting(false);
    }
  };

  return (
    <Modal show onHide={onHide} aria-labelledby={heading} centered>
      <Modal.Header closeButton closeLabel="Fechar">
        <Modal.Title id={heading}>Imprimir {songbook.title}</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        {error && <Alert variant="danger">{error}{" "}
          {!book && <Button size="sm" variant="text" onClick={() => {setError(null); setAttempt((n) => n + 1);}}>Tentar novamente</Button>}
        </Alert>}
        {!book && !error && <p role="status">Carregando opções de impressão…</p>}
        {book && <>
          <fieldset disabled={printing}>
            <legend className="fs-6 fw-bold">Partes</legend>
            {book.instruments.length > 0 ? <>
              <Checkbox className="is-block mb-2" id={`${heading}-all`} label="Todas as partes" checked={allPartsSelected}
                indeterminate={selectedParts.length > 0 && !allPartsSelected} onChange={(event) => {
                setSelectedParts(event.target.checked ? book.instruments : []);
                setError(null);
              }} />
              <div className="ms-4 mb-3 d-flex flex-column gap-2">
                {book.instruments.map((instrument) => (
                  <Checkbox key={instrument} id={`${heading}-${instrument.replace(/ /g, "-")}`}
                    label={printLabel(instrument, book.via.get(instrument))} checked={selectedParts.includes(instrument)} onChange={(event) => {
                      setSelectedParts(event.target.checked
                        ? [...selectedParts, instrument]
                        : selectedParts.filter((part) => part !== instrument));
                      setError(null);
                    }} />
                ))}
              </div>
            </> : <p className="text-muted">Nenhuma parte disponível.</p>}
          </fieldset>
          {duplex && (
            <p className="text-muted mb-3">
              O trompete sai em frente e verso, com o pirata antigo no verso.
              {blankBacks.length > 0 && <> Sem pirata antigo para parear, com o verso em branco: {blankBacks.join("; ")}.</>}
            </p>
          )}
          <Checkbox className="is-block" id={`${heading}-arrangements`} label="Arranjos (A4 horizontal)"
            checked={includeArrangements} disabled={printing || !book.arrangements.length} onChange={(event) => {
              setIncludeArrangements(event.target.checked);
              setError(null);
            }} />
          {!book.arrangements.length && <p className="text-muted mt-2 mb-0">Nenhum arranjo disponível nesta versão do caderninho.</p>}
          {includeArrangements && book.withoutArrangement > 0 && (
            <p className="text-muted mt-2 mb-0">{book.withoutArrangement} {book.withoutArrangement === 1
              ? "partitura sem arranjo ficará fora do PDF."
              : "partituras sem arranjo ficarão fora do PDF."}</p>
          )}
        </>}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" onClick={onHide}>Fechar</Button>
        <Button disabled={!book || !hasSelection || printing} onClick={() => void print()}>
          {printing ? "Gerando PDF…" : "Baixar PDFs"}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
