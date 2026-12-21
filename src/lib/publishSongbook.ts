import type { SongbookDoc, SongbookPdfPublication, SongbookRevisionDoc } from "../../types/docs";
import type { Instrument } from "../../types/instrument";
import type { NumberedSongbookItemViewModel } from "../../types/viewModels";
import type { WithId } from "./db";
import { buildSongbookSections } from "./pdfGeneration";
import { printableInstruments, printOptions } from "./songbookPrint";

export interface PublicationServices {
  generateSongbookPdfs: typeof import("./generateSongbookPdfs").generateSongbookPdfs;
  uploadSongbookPdf: typeof import("./uploadSongbookPdf").uploadSongbookPdf;
  finishSongbookPublication: typeof import("./db").finishSongbookPublication;
}

export class PublicationError extends Error {}

export type PublicationProgress =
  | { stage: "generating"; instrument: Instrument; number: number; total: number }
  | { stage: "uploading"; instrument: Instrument; number: number; total: number; percent: number }
  | { stage: "publishing" };

export async function publishSongbook(
  services: PublicationServices,
  songbook: WithId<SongbookDoc>,
  revision: WithId<SongbookRevisionDoc>,
  items: NumberedSongbookItemViewModel[],
  progress: (state: PublicationProgress) => void,
): Promise<SongbookPdfPublication> {
  if (revision.id !== songbook.currentRevisionId || revision.entries.length !== items.length) {
    throw new PublicationError("Não foi possível carregar a versão completa. Recarregue a página.");
  }
  const sections = buildSongbookSections(items);
  const instruments = printableInstruments(sections, revision).map(({ instrument }) => instrument);
  const total = instruments.length;
  if (!total) {
    throw new PublicationError("Esta versão não tem partes para imprimir.");
  }

  // Separate attempts never overwrite links, even when republishing the same version.
  const publicationId = crypto.randomUUID();
  const urls: SongbookPdfPublication["urls"] = {};
  let number = 0;
  await services.generateSongbookPdfs({
    title: songbook.title,
    sections,
    instruments,
    covers: Object.fromEntries(instruments.map((i) => [i, revision.covers[i]?.url ?? ""])),
    carnivalMode: false,
    ...printOptions(revision, songbook.id),
    onStart(instrument) {
      number++;
      progress({ stage: "generating", instrument, number, total });
    },
    async onPdf(instrument, pdf) {
      const report = (percent: number) => progress({ stage: "uploading", instrument, number, total, percent });
      report(0);
      urls[instrument] = await services.uploadSongbookPdf(songbook, publicationId, instrument, pdf, report);
    },
  });
  if (instruments.some((i) => !urls[i])) {
    throw new Error("Não foi possível enviar todos os PDFs.");
  }
  progress({ stage: "publishing" });
  const publication = { revisionId: revision.id, revisionNumber: revision.revisionNumber, urls };
  await services.finishSongbookPublication(songbook, publication);
  return publication;
}
