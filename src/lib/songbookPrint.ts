import type { FingeringOrigin, SongbookDoc, SongbookPrintSettings, SongbookRevisionDoc } from "../../types/docs";
import { partsFor, printInstruments, type Instrument } from "../../types/instrument";
import { instrumentFallbacks, type Section } from "./pdfGeneration";

/** Never use an earlier publication's files for a new draft, or vice versa. */
export function publishedPdfUrls(songbook: SongbookDoc, revisionId: string) {
  return songbook.publication?.revisionId === revisionId
    ? songbook.publication.urls
    : undefined;
}

/** What an older revision without print settings prints with (037). */
export const defaultPrintSettings: SongbookPrintSettings = {
  fallbacks: [],
  backSheetPageNumber: false,
  antiAssedioPages: false,
};

export function printSettingsOf(
  revision: Pick<SongbookRevisionDoc, "print">,
): SongbookPrintSettings {
  return revision.print ?? defaultPrintSettings;
}

/** The conversion whose old pirata a version's trumpet prints on the back, when it is set to (029). */
export function trumpetDuplexOf(
  revision: Pick<SongbookRevisionDoc, "print" | "fingeringBaseRevisionId">,
  songbookId: string,
): FingeringOrigin | undefined {
  const baseRevisionId = revision.fingeringBaseRevisionId;
  return printSettingsOf(revision).trumpetBack === "legacy" && baseRevisionId ? { songbookId, baseRevisionId } : undefined;
}

/**
 * The saved settings as `generateSongbookPdfs` options (038), for every place
 * that prints: Imprimir and the readers' PDF download.
 */
export function printOptions(
  revision: Pick<SongbookRevisionDoc, "print" | "fingeringBaseRevisionId">,
  songbookId: string,
) {
  const print = printSettingsOf(revision);
  const trumpetDuplex = trumpetDuplexOf(revision, songbookId);
  return {
    fallbackInstruments: new Set<Instrument>(print.fallbacks),
    backSheetPageNumber: print.backSheetPageNumber,
    antiAssedioPages: print.antiAssedioPages,
    ...(trumpetDuplex ? { trumpetDuplex } : {}),
  };
}

export interface PrintableInstrument {
  instrument: Instrument;
  // Set when the instrument has no parts of its own and prints its
  // fallback's, so the UI can say "(com trombone)".
  via?: Instrument;
}

/**
 * Instruments a songbook can be printed for: those with parts, plus those
 * with an enabled fallback that has parts. Order follows the instrument list.
 */
export function printableInstruments(
  sections: Section[],
  revision: Pick<SongbookRevisionDoc, "print">,
): PrintableInstrument[] {
  const scores = sections.flatMap((s) => s.scores).filter((s) => !s.deleted);
  const has = (instrument: Instrument) =>
    scores.some(({ revision: r }) => partsFor(r.parts, instrument).length > 0);
  const enabled = new Set(printSettingsOf(revision).fallbacks);
  return printInstruments.flatMap((instrument): PrintableInstrument[] => {
    if (has(instrument)) {
      return [{ instrument }];
    }
    const fallback = instrumentFallbacks[instrument];
    return fallback && enabled.has(instrument) && has(fallback)
      ? [{ instrument, via: fallback }]
      : [];
  });
}

/** Whether two settings are the same, for the dialog's Salvar (037). */
export function samePrintSettings(a: SongbookPrintSettings, b: SongbookPrintSettings): boolean {
  return a.backSheetPageNumber === b.backSheetPageNumber &&
    a.antiAssedioPages === b.antiAssedioPages &&
    (a.trumpetBack ?? "number") === (b.trumpetBack ?? "number") &&
    a.fallbacks.length === b.fallbacks.length &&
    a.fallbacks.every((f) => b.fallbacks.includes(f));
}
