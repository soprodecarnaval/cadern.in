import { partInstrumentLabel } from "./lib/preferredInstrument";
import { needsTrumpetDuplexBlank, trumpetBack } from "./lib/trumpetDuplex";
import type { FingeringOrigin } from "../types/docs";
import { safeFilename } from "./lib/partFiles";
import SVGtoPDF from "svg-to-pdfkit";
import { loadTextFonts, pdfFontName, textFontCallback } from "./lib/sharedFonts";
import { partsFor, type Instrument } from "../types/instrument";
import type { ScoreViewModel, PartViewModel } from "../types/viewModels";
import { Section } from "./lib/pdfGeneration";
import { COVER_LAYOUT, POINTS_PER_CM, carnivalCoverUrl } from "./lib/pdfPreview";
import { REMOVED_SCORES_NOTE } from "./lib/songbook";
import { indexLayout } from "./lib/songbookIndexLayout";
import { positionLegend, type LegendEntry } from "./lib/instruments/positionLegend";

interface PDFBlobStream extends NodeJS.WritableStream {
  toBlob(type: string): Blob;
  toBlobURL(type: string): string;
}

declare const window: Window &
  typeof globalThis & {
    PDFDocument: new (options: PDFKit.PDFDocumentOptions) => PDFKit.PDFDocument;
    blobStream: () => PDFBlobStream;
  };

const cm2pt = POINTS_PER_CM;

const pageWidth = COVER_LAYOUT.pageWidth;
const pageHeight = COVER_LAYOUT.pageHeight;
const BACK_SHEET_FOOTER = "A MÚSICA É SAGRADA";
// Measured on the sponsor panel (patrocinio-2026.png): its artwork spans
// 1.62–11.9 cm from the top, 0.84 cm from the left edge, with a divider at
// 5.36 cm. The footer sits on the artwork's bottom line.
const SPONSOR_ARTWORK_TOP = 1.62 * POINTS_PER_CM;
const BACK_SHEET_FOOTER_BASELINE = 11.9 * POINTS_PER_CM;
const SPONSOR_COLUMN_X = (5.36 + 0.84) * POINTS_PER_CM;
const SPONSOR_COLUMN_WIDTH = pageWidth - 0.84 * POINTS_PER_CM - SPONSOR_COLUMN_X;
// Roboto's cap (and digit) height and ascent as fractions of the font size.
const ROBOTO_CAP_HEIGHT = 1456 / 2048;
const ROBOTO_ASCENT = 1900 / 2048;

// Footer of a song page, under the score's frame.
const FOOTER_X = 0.44 * POINTS_PER_CM;
const FOOTER_WIDTH = 17.1 * POINTS_PER_CM;
const FOOTER_FONT_SIZE = 9;
const FOOTER_MIN_FONT_SIZE = 6;
const FOOTER_BASELINE = 12.5 * POINTS_PER_CM + ROBOTO_ASCENT * FOOTER_FONT_SIZE;
const FOOTER_GAP = 0.4 * POINTS_PER_CM;
// The position key with the tuba's low positions (up to 12) is set smaller.
const LONG_LEGEND_ENTRIES = 8;
const LONG_LEGEND_FONT_SIZE = 7;

// TODO: use SongBook type instead of CreateSongBookOptions
export interface CreateSongBookOptions {
  title: string;
  instrument: Instrument;
  fallbackInstrument?: Instrument;
  sections: Section[];
  coverImageUrl: string;
  backSheetPageNumber: boolean;
  trumpetDuplex?: FingeringOrigin;
  carnivalMode: boolean;
  antiAssedioPages: boolean;
  debugBoundingBoxes?: boolean;
}

export const sanitizeFontText = (text: string): string =>
  text.replace(/♭/g, "b").replace(/♯/g, "#");

const fitText = (
  doc: PDFKit.PDFDocument,
  text: string,
  font: string,
  maxFontSize: number,
  minFontSize: number,
  maxWidth: number,
): number => {
  for (let size = maxFontSize; size >= minFontSize; size--) {
    doc.font(font).fontSize(size);
    if (doc.widthOfString(text) <= maxWidth) {return size;}
  }
  return minFontSize;
};

const debugRect = (
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  debug: boolean,
) => {
  if (!debug) {return;}
  doc.save().rect(x, y, w, h).strokeColor(color).stroke().restore();
};

export const createSongBook = async (
  opts: CreateSongBookOptions,
  onPdf?: (pdf: Blob) => Promise<void>,
) => {
  if (opts.trumpetDuplex) {
    if (opts.instrument !== "trompete") {throw new Error("O verso de transição é exclusivo do trompete.");}
  }
  const doc = createDoc();
  await loadFonts(doc);

  const { sections, instrument } = opts;
  const promises = drawCoverPage(doc, opts);
  let pageNumber = 0;
  if (!opts.coverImageUrl && opts.carnivalMode) {
    doc.addPage();
    pageNumber++;
  }
  pageNumber += addIndexPage(doc, opts);

  if (opts.antiAssedioPages) {
    const addBlank = opts.backSheetPageNumber;

    doc.addPage();
    pageNumber++;
    promises.push(drawImage(doc, "/assets/anti_assedio_2026_1.png", pageNumber));

    if (addBlank) {
      doc.addPage();
      pageNumber++;
    }

    doc.addPage();
    pageNumber++;
    promises.push(drawImage(doc, "/assets/anti_assedio_2026_2.png", pageNumber));

    if (addBlank) {
      doc.addPage();
      pageNumber++;
    }

    doc.addPage();
    pageNumber++;
    promises.push(drawImage(doc, "/assets/anti_assedio_2026_3.png", pageNumber));

    if (addBlank) {
      doc.addPage();
      pageNumber++;
    }

    doc.addPage();
    pageNumber++;
    promises.push(drawImage(doc, "/assets/anti_assedio_2026_4.png", pageNumber));
  }

  if (opts.trumpetDuplex) {
    pageNumber = doc.bufferedPageRange().count - 1;
    if (needsTrumpetDuplexBlank(pageNumber)) {
      doc.addPage();
      pageNumber++;
    }
  }

  const { outline } = doc;

  for (const { title, scores } of sections) {
    const topItem = outline.addItem(sanitizeFontText(title.toUpperCase()));
    sectionTitleOutlines.set(title, topItem);

    for (const { score, revision, deleted, index: songPageIndex } of scores) {
      // A deleted score keeps its number in the index but gets no pages.
      if (deleted) {
        continue;
      }
      // Get all parts for the current instrument, with optional fallback
      const partsForInstrument = partsFor(revision.parts, instrument, opts.fallbackInstrument);

      if (partsForInstrument.length > 0) {
        const isMultiPart = partsForInstrument.length > 1;

        for (let partIdx = 0; partIdx < partsForInstrument.length; partIdx++) {
          const part = partsForInstrument[partIdx];
          if (onPdf && !part.svg.length) {
            throw new Error("Parte sem páginas para publicação.");
          }
          const partLabel = isMultiPart ? `${partInstrumentLabel(part.instrument)} ${partIdx + 1}` : undefined;
          const displayNumber = isMultiPart
            ? `${songPageIndex}.${partIdx + 1}`
            : `${songPageIndex}`;
          const destId = isMultiPart ? `${score.id}_${partIdx}` : score.id;

          const [pageCount, addSongPagePromises] = await addSongPage(
            doc,
            score,
            part,
            pageNumber,
            songPageIndex,
            displayNumber,
            partLabel,
            destId,
            title,
            opts,
            !!onPdf || !!opts.trumpetDuplex,
          );
          pageNumber += pageCount;
          promises.push(...addSongPagePromises);
        }
      }
    }
  }
  await Promise.all(promises);
  if (onPdf) {
    const stream = await finishPdf(doc);
    await onPdf(stream.toBlob("application/pdf"));
  } else if (promises.length > 0) {
    await download(doc, createFileName(opts));
  }
};

function drawCoverPage(doc: PDFKit.PDFDocument, opts: CreateSongBookOptions) {
  const { title, instrument, coverImageUrl, carnivalMode } = opts;
  const promises: Promise<void>[] = [];

  const safeTitle = sanitizeFontText(title.toUpperCase());
  const safeInstrument = sanitizeFontText(instrument.toUpperCase());

  if (coverImageUrl != "") {
    // A cover in another proportion fills the page, cropped at the edges.
    promises.push(drawImage(doc, coverImageUrl, 0, "fill"));
    doc
      .fontSize(COVER_LAYOUT.titleFontSize)
      .text(safeTitle, COVER_LAYOUT.textX, COVER_LAYOUT.titleY)
      .fontSize(COVER_LAYOUT.instrumentFontSize)
      .text(safeInstrument, COVER_LAYOUT.textX, COVER_LAYOUT.instrumentY);
  } else if (carnivalMode) {
    promises.push(
      drawImage(
        doc,
        carnivalCoverUrl(instrument),
        0,
      ),
    );
  } else {
    doc
      .fontSize(COVER_LAYOUT.titleFontSize)
      .text(safeTitle, COVER_LAYOUT.textX, COVER_LAYOUT.titleY)
      .fontSize(COVER_LAYOUT.instrumentFontSize)
      .text(safeInstrument, COVER_LAYOUT.textX, COVER_LAYOUT.instrumentY);
  }

  return promises;
}

const sectionTitleOutlines = new Map<string, PDFKit.PDFOutline>();

const finishPdf = (doc: PDFKit.PDFDocument): Promise<PDFBlobStream> =>
  new Promise((resolve, reject) => {
    const stream = doc.pipe(window.blobStream());
    stream.on("error", reject);
    doc.on("error", reject);
    stream.on("finish", () => resolve(stream));
    doc.end();
  });

const download = async (doc: PDFKit.PDFDocument, fileName: string) => {
  const stream = await finishPdf(doc);
  const url = stream.toBlobURL("application/pdf");
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
};

type FooterRun = { font: "Roboto-Bold" | "Roboto-Medium"; text: string };

interface SongFooter {
  instrument: Instrument;
  title: string;
  /** " · página (1/2)", or empty for a single page. */
  pageLabel: string;
  section: string;
  number: string;
}

/**
 * "instrument | title" on the left; on the right, the song number after the position key, or after
 * the section on pages without one.
 */
const drawFooter = (doc: PDFKit.PDFDocument, footer: SongFooter, legend: LegendEntry[]) => {
  const widthOf = (runs: FooterRun[], size: number) =>
    runs.reduce((sum, { font, text }) => sum + doc.font(font).fontSize(size).widthOfString(text), 0);
  const draw = (runs: FooterRun[], size: number, left: number) => {
    let x = left;
    for (const { font, text } of runs) {
      doc.font(font).fontSize(size).text(text, x, FOOTER_BASELINE, { baseline: "alphabetic", lineBreak: false });
      x += doc.widthOfString(text);
    }
  };
  doc.save().fillColor("black");

  const right = FOOTER_X + FOOTER_WIDTH;
  const number: FooterRun[] = [{ font: "Roboto-Medium", text: footer.number }];
  const numberX = right - widthOf(number, FOOTER_FONT_SIZE);
  draw(number, FOOTER_FONT_SIZE, numberX);

  const beside: FooterRun[] = legend.length
    ? legend.flatMap(({ position, valves }, index): FooterRun[] => [
      { font: "Roboto-Bold", text: `${index ? "  " : ""}${position}` },
      { font: "Roboto-Medium", text: `(${valves})` },
    ])
    : [{ font: "Roboto-Medium", text: sanitizeFontText(footer.section.toUpperCase()) }];
  const besideSize = legend.length >= LONG_LEGEND_ENTRIES ? LONG_LEGEND_FONT_SIZE : FOOTER_FONT_SIZE;
  const besideX = numberX - FOOTER_GAP - widthOf(beside, besideSize);
  draw(beside, besideSize, besideX);

  const safeTitle = sanitizeFontText(footer.title);
  const safeInstrument = sanitizeFontText(footer.instrument.toUpperCase());
  const safePageLabel = sanitizeFontText(footer.pageLabel);
  const available = besideX - FOOTER_GAP - FOOTER_X;
  const left = (title: string): FooterRun[] => [
    { font: "Roboto-Bold", text: safeInstrument },
    { font: "Roboto-Medium", text: `  |  ${title}${safePageLabel}` },
  ];
  let size = FOOTER_FONT_SIZE;
  while (size > FOOTER_MIN_FONT_SIZE && widthOf(left(safeTitle), size) > available) {size -= 0.5;}
  let title = safeTitle;
  for (let end = title.length - 1; end > 0 && widthOf(left(title), size) > available; end--) {
    title = `${safeTitle.slice(0, end).trimEnd()}…`;
  }
  draw(left(title), size, FOOTER_X);
  doc.restore();
};

const drawSvg = async (doc: PDFKit.PDFDocument, url: string, page: number, footer: SongFooter, strict = false): Promise<void> => {
  let legend: LegendEntry[] = [];
  try {
    const resp = await fetch(url);
    const svg = await resp.text();
    if (strict && (!resp.ok || !/<svg\b/.test(svg))) {throw new Error(`Não foi possível ler a página de ${footer.title}.`);}
    legend = positionLegend(svg, footer.instrument);
    doc.switchToPage(page);
    // Saved part SVGs can run to the right edge of their viewport.
    const width = (17.17 - 0.15) * cm2pt;
    const height = 9.82 * cm2pt;
    SVGtoPDF(doc, svg, 0.44 * cm2pt, 2.55 * cm2pt, {
      width: width,
      height: height,
      preserveAspectRatio: "xMinYMin meet",
      fontCallback: textFontCallback(sharedFonts.get(doc) ?? new Set()),
    });
  } catch (e) {
    if (strict) {throw e;}
    console.error(e);
  }
  doc.switchToPage(page);
  drawFooter(doc, footer, legend);
};

const loadImage = (url: string): Promise<string> => {
  return new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "Anonymous";

    img.onload = () => {
      // resolve(img)
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      canvas.height = img.naturalHeight;
      canvas.width = img.naturalWidth;
      ctx?.drawImage(img, 0, 0);
      const dataUrl = canvas.toDataURL();
      resolve(dataUrl);
    };

    img.onerror = () => {
      reject(new Error(`Failed to load image's URL: ${url}`));
    };
    img.src = url;
  });
};

// JPEG and PNG go into the PDF as they are, so a print cover keeps its
// resolution without being re-encoded (a large JPEG as PNG would multiply the
// PDF's size). Other images are drawn through a canvas, as PNG.
const loadImageBytes = async (url: string): Promise<ArrayBuffer | string> => {
  try {
    const resp = await fetch(url);
    if (resp.ok) {
      const bytes = await resp.arrayBuffer();
      const head = new Uint8Array(bytes, 0, Math.min(4, bytes.byteLength));
      const jpeg = head[0] === 0xff && head[1] === 0xd8;
      const png = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
      if (jpeg || png) {
        return bytes;
      }
    }
  } catch (e) {
    console.error(e);
  }
  return loadImage(url);
};

/** Draws an image centered on a page: whole inside it ("fit"), or covering it
    and cropped at the page's edges ("fill"). */
const drawImage = (
  doc: PDFKit.PDFDocument,
  imageUrl: string,
  pageNumber: number,
  mode: "fit" | "fill" = "fit",
): Promise<void> => {
  return loadImageBytes(imageUrl).then((img) => {
    doc.switchToPage(pageNumber);
    const page: [number, number] = [pageWidth, pageHeight];
    if (mode === "fit") {
      doc.image(img, 0, 0, { fit: page, align: "center", valign: "center" });
      return;
    }
    doc.save();
    doc.rect(0, 0, pageWidth, pageHeight).clip();
    doc.image(img, 0, 0, { cover: page, align: "center", valign: "center" });
    doc.restore();
  });
};

const createDoc = () => {
  return new window.PDFDocument({
    layout: "landscape",
    size: [pageHeight, pageWidth],
    bufferPages: true,
    margin: 0,
  });
};

// PDFKit names of the shared text fonts registered in each document (014).
const sharedFonts = new WeakMap<PDFKit.PDFDocument, Set<string>>();

const loadFonts = async (doc: PDFKit.PDFDocument) => {
  const fonts = ["Roboto-Medium", "Roboto-Bold"];
  for (const font of fonts) {
    const resp = await fetch(`/${font}.ttf`);
    const buffer = await resp.arrayBuffer();
    doc.registerFont(font, buffer);
  }
  await registerSharedTextFonts(doc);
};

const registerSharedTextFonts = async (doc: PDFKit.PDFDocument) => {
  // Library-rendered pages name their text fonts instead of embedding them:
  // register them once per document, so the text stays text in the PDF.
  const names = new Set<string>();
  try {
    for (const { font, bytes } of await loadTextFonts("ttf")) {
      const name = pdfFontName(font);
      doc.registerFont(name, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      names.add(name);
    }
  } catch (e) {
    console.error("Shared text fonts unavailable; library pages fall back to standard fonts", e);
  }
  sharedFonts.set(doc, names);
};


const loadArrangementPages = (urls: readonly string[]) =>
  Promise.all(urls.map(async (url) => {
    const response = await fetch(url);
    if (!response.ok) {throw new Error("Não foi possível carregar todas as páginas do arranjo.");}
    return response.text();
  }));

/** Download only the stored full-score pages, one SVG per A4 landscape page. */
export function createArrangementPdf(urls: readonly string[], title: string): Promise<void> {
  return downloadArrangements([{ title, urls }], title, false);
}

export type ArrangementPdfEntry = { title: string; urls: readonly string[] };

export function createArrangementSongbookPdf(entries: readonly ArrangementPdfEntry[], title: string): Promise<void> {
  return downloadArrangements(entries, title, true);
}

async function downloadArrangements(entries: readonly ArrangementPdfEntry[], title: string, withIndex: boolean) {
  const arrangements = await Promise.all(entries.filter(({ urls }) => urls.length).map(async (entry) => ({
    title: entry.title,
    pages: await loadArrangementPages(entry.urls),
  })));
  if (!arrangements.length) {throw new Error("O arranjo ainda não tem páginas.");}

  const doc = new window.PDFDocument({ size: "A4", layout: "landscape", margin: 0, autoFirstPage: false });
  await registerSharedTextFonts(doc);
  const margin = 28;
  const rowsPerPage = 25;
  const indexPageCount = withIndex ? Math.ceil(arrangements.length / rowsPerPage) : 0;
  const pageWidth = () => doc.page.width - 2 * margin;
  const addTitledPage = (subtitle: string, pageNumber: number) => {
    doc.addPage();
    doc.font("Helvetica-Bold").fontSize(18)
      .text(title, margin, 19, { width: pageWidth(), height: 23, ellipsis: true });
    doc.font("Helvetica").fontSize(12)
      .text(subtitle, margin, 43, { width: pageWidth(), height: 17, ellipsis: true })
      .text(String(pageNumber), margin, doc.page.height - 23, { width: pageWidth(), align: "right" });
  };

  if (withIndex) {
    let firstScorePage = indexPageCount + 1;
    arrangements.forEach((arrangement, index) => {
      const row = index % rowsPerPage;
      if (row === 0) {addTitledPage("Índice de arranjos", Math.floor(index / rowsPerPage) + 1);}
      const y = 76 + row * 19;
      doc.fontSize(12)
        .text(arrangement.title, margin, y, { width: pageWidth() - 48, height: 17, ellipsis: true })
        .text(String(firstScorePage), doc.page.width - margin - 40, y, { width: 40, align: "right" });
      firstScorePage += arrangement.pages.length;
    });
  }

  let pageNumber = indexPageCount;
  for (const arrangement of arrangements) {
    for (const svg of arrangement.pages) {
      if (withIndex) {
        addTitledPage(arrangement.title, ++pageNumber);
      } else {
        doc.addPage();
      }
      const scoreTop = withIndex ? 65 : 0;
      SVGtoPDF(doc, svg, 0, scoreTop, {
        width: doc.page.width,
        height: doc.page.height - scoreTop - (withIndex ? 28 : 0),
        fontCallback: textFontCallback(sharedFonts.get(doc) ?? new Set()),
      });
    }
  }
  await download(doc, `${safeFilename(title || "Partitura")}-arranjo.pdf`);
}


const addSongPage = async (
  doc: PDFKit.PDFDocument,
  score: ScoreViewModel,
  part: PartViewModel,
  currentPage: number,
  songPageIndex: number,
  displayNumber: string,
  partLabel: string | undefined,
  destId: string,
  sectionTitle: string,
  {
    instrument,
    backSheetPageNumber,
    trumpetDuplex,
    debugBoundingBoxes,
  }: CreateSongBookOptions,
  strict: boolean,
): Promise<[number, Promise<void>[]]> => {
  const initialPage = currentPage;
  const promises: Promise<void>[] = [];

  // Title with optional part label
  const rawTitle = score.title.toUpperCase();
  const safeScoreTitle = sanitizeFontText(rawTitle);
  const displayTitle = sanitizeFontText(
    (partLabel ? `${score.title}: ${partLabel}` : score.title).toUpperCase(),
  );

  const hasSponsor = true;

  if (backSheetPageNumber && !trumpetDuplex) {
    const fontSize = hasSponsor ? 6.3 * cm2pt : 9 * cm2pt;
    const titleSpacing = 6 * cm2pt;
    const numberSpacing = 0;
    // Number, title and footer share one centered column: right of the
    // sponsor panel's divider, with the panel's own margin on both sides.
    const columnX = hasSponsor ? SPONSOR_COLUMN_X : 1 * cm2pt;
    const columnWidth = hasSponsor ? SPONSOR_COLUMN_WIDTH : 16 * cm2pt;

    doc.addPage();
    currentPage++;

    if (hasSponsor) {
      await drawImage(doc, `/assets/patrocinio-2026.png`, currentPage);

      // Top of the digits on the top of the panel's artwork. Placed by its
      // line top: a baseline-placed line this tall makes pdfkit break the page.
      const numberBaseline = SPONSOR_ARTWORK_TOP + ROBOTO_CAP_HEIGHT * fontSize;
      doc
        .font("Roboto-Bold")
        .fontSize(fontSize)
        .text(String(songPageIndex), columnX, numberBaseline - ROBOTO_ASCENT * fontSize, {
          align: "center",
          width: columnWidth,
          lineBreak: false,
        }); // Número do verso (somente número da música, sem número da parte)

      const titleBoxWidth = 8 * cm2pt;
      const titleY = numberBaseline + 0.8 * cm2pt;
      doc
        .font("Roboto-Medium")
        .fontSize(1 * cm2pt)
        .text(safeScoreTitle, columnX + (columnWidth - titleBoxWidth) / 2, titleY, {
          align: "center",
          width: titleBoxWidth,
          // Stop well above the footer.
          height: BACK_SHEET_FOOTER_BASELINE - 1.3 * cm2pt - titleY,
        }); // Título do verso
    } else {
      doc
        .font("Roboto-Bold")
        .fontSize(fontSize)
        .text(String(songPageIndex), 1 * cm2pt, 0.5 * cm2pt + numberSpacing, {
          align: "center",
          width: 16 * cm2pt,
          height: fontSize,
        }); // Número do verso (somente número da música, sem número da parte)
      doc
        .font("Roboto-Medium")
        .fontSize(1 * cm2pt)
        .text(safeScoreTitle, columnX, 4 * cm2pt + titleSpacing, {
          align: "center",
          width: columnWidth,
          height: 9 * cm2pt,
        }); // Título do verso
    }

    doc
      .font("Roboto-Medium")
      .fontSize(0.5 * cm2pt)
      .text(BACK_SHEET_FOOTER, columnX, BACK_SHEET_FOOTER_BASELINE, {
        align: "center",
        width: columnWidth,
        baseline: "alphabetic",
        lineBreak: false,
      }); // Rodapé do verso
  }

  const totalSvgPages = part.svg.length;
  const isMultiPage = totalSvgPages > 1;
  const back = trumpetDuplex ? trumpetBack(part, trumpetDuplex) : undefined;
  const pages = back ? [part.svg[0], back] : part.svg;

  for (let svgPageIdx = 0; svgPageIdx < pages.length; svgPageIdx++) {
    doc.addPage();
    currentPage++;

    // Only add outline and destination on first page
    if (svgPageIdx === 0) {
      sectionTitleOutlines.get(sectionTitle)?.addItem(displayTitle);
      // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-explicit-any
      (doc as any).addNamedDestination(destId);
    }

    // Measure displayNumber width to calculate available title space
    const numberFontSize = 1.2 * cm2pt;
    doc.font("Roboto-Bold").fontSize(numberFontSize);
    const numberWidth = doc.widthOfString(displayNumber);
    const padding = 0.3 * cm2pt;
    const totalWidth = 17.1 * cm2pt;
    const columnX = 0.39 * cm2pt;
    const titleY = 1.2 * cm2pt;
    const availableTitleWidth = totalWidth - numberWidth - padding;

    // Fit title to available space
    const titleFontSize = fitText(
      doc,
      displayTitle,
      "Roboto-Bold",
      22,
      12,
      availableTitleWidth,
    );
    doc.font("Roboto-Bold").fontSize(titleFontSize);
    const columnWidth = doc.widthOfString(displayTitle);
    const titleHeight = doc.currentLineHeight();
    debugRect(
      doc,
      columnX,
      titleY,
      columnWidth,
      titleHeight,
      "red",
      !!debugBoundingBoxes,
    );

    doc.text(displayTitle, columnX, titleY, {}); // Título

    // Debug rect for number
    const numberX = 0.44 * cm2pt + totalWidth - numberWidth;
    const numberY = 0.93 * cm2pt;
    doc.font("Roboto-Bold").fontSize(numberFontSize);
    const numberHeight = doc.currentLineHeight();
    debugRect(
      doc,
      numberX,
      numberY,
      numberWidth,
      numberHeight,
      "blue",
      !!debugBoundingBoxes,
    );

    doc.fontSize(numberFontSize).text(displayNumber, 0.44 * cm2pt, numberY, {
      align: "right",
      width: totalWidth,
    }); // Número topo página

    const backLinkText = "‹ Índice";
    const backLinkFontSize = 7.5;
    const backLinkY = 0.38 * cm2pt;
    doc.save().font("Roboto-Medium").fontSize(backLinkFontSize).fillColor("#555555");
    const backLinkWidth = doc.widthOfString(backLinkText);
    doc.text(backLinkText, 0.44 * cm2pt + totalWidth - backLinkWidth, backLinkY, {
      width: backLinkWidth + 1,
      lineBreak: false,
      goTo: "toc_page_1",
    });
    doc.restore();

    doc
      .rect(0.44 * cm2pt, 2.14 * cm2pt, 17.17 * cm2pt, 0.41 * cm2pt)
      .fillAndStroke(); // Retângulo do trecho da letra

    // Composer takes max 30% of line, sub takes remaining 70%
    const subComposerY = 2.21 * cm2pt;
    const subX = 0.5 * cm2pt;
    const subPadding = 0.3 * cm2pt;
    const maxComposerWidth = totalWidth * 0.3;
    const availableSubWidth =
      totalWidth * 0.7 - subPadding - (subX - 0.44 * cm2pt);

    // Fit composer to max 30%
    const composerText = sanitizeFontText(score.composer.toUpperCase());
    const composerFontSize = fitText(
      doc,
      composerText,
      "Roboto-Bold",
      9,
      6,
      maxComposerWidth,
    );
    doc.font("Roboto-Bold").fontSize(composerFontSize);
    const composerWidth = doc.widthOfString(composerText);
    const composerHeight = doc.currentLineHeight();

    // Fit sub to available space
    const subText = sanitizeFontText(score.sub.toUpperCase());
    const subFontSize = fitText(
      doc,
      subText,
      "Roboto-Bold",
      9,
      6,
      availableSubWidth,
    );
    doc.font("Roboto-Bold").fontSize(subFontSize);
    const subWidth = doc.widthOfString(subText);
    const subHeight = doc.currentLineHeight();
    debugRect(
      doc,
      subX,
      subComposerY,
      subWidth,
      subHeight,
      "green",
      !!debugBoundingBoxes,
    );

    doc.fillColor("white").text(subText, subX, subComposerY); // Trecho da letra

    // Debug rect for composer
    doc.font("Roboto-Bold").fontSize(composerFontSize);
    const composerX = 0.44 * cm2pt + totalWidth - composerWidth;
    debugRect(
      doc,
      composerX,
      subComposerY,
      composerWidth,
      composerHeight,
      "purple",
      !!debugBoundingBoxes,
    );

    doc.text(composerText, 0.44 * cm2pt, subComposerY, {
      align: "right",
      width: totalWidth,
    }); // Compositor

    doc.rect(0.44 * cm2pt, 2.55 * cm2pt, 17.17 * cm2pt, 9.82 * cm2pt).stroke(); // Retângulo da partitura
    doc.fillColor("black");

    if (trumpetDuplex && doc.bufferedPageRange().count !== currentPage + 1) {
      throw new Error(`A paginação de “${score.title}” não mantém a frente e o verso na mesma folha.`);
    }

    // The footer waits for the page, whose fingerings say whether it gets the position key.
    promises.push(
      drawSvg(doc, pages[svgPageIdx], currentPage, {
        instrument,
        title: back && svgPageIdx === 1 ? `${displayTitle} (pirata antigo)` : displayTitle,
        pageLabel: isMultiPage ? ` · página (${svgPageIdx + 1}/${totalSvgPages})` : "",
        section: sectionTitle,
        number: displayNumber,
      }, strict),
    );
  }

  // Without a paired old pirata the back stays blank, so the next part starts on a recto.
  if (trumpetDuplex && !back && pages.length % 2 === 1) {
    doc.addPage();
    currentPage++;
  }

  return [currentPage - initialPage, promises];
};

const createFileName = ({ title, instrument, trumpetDuplex }: CreateSongBookOptions) => {
  return `${title.replace(/[ -]/g, "_")}_${instrument}${trumpetDuplex ? "_frente-e-verso" : ""}.pdf`;
};

const addIndexPage = (
  doc: PDFKit.PDFDocument,
  {
    sections,
    carnivalMode,
    instrument,
    fallbackInstrument,
    backSheetPageNumber,
  }: CreateSongBookOptions,
): number => {
  let pageCount = 0;

  // Count total lines (one per song, same layout for all instruments)
  const totalSongCount = sections.reduce(
    (acc, { scores }) => acc + scores.length,
    0,
  );
  let totalLineCount = totalSongCount + sections.length * 2;
  const layout = indexLayout({
    songCount: totalSongCount,
    sectionCount: sections.length,
    backSheetPageNumber,
  });
  const splitIndex = layout.pageCount > 1;
  let { columnCount, maxLinesPerColumn, fontSize, columnWidth } = layout;

  // A split index replaces the carnival's fixed layout and page break.
  if (carnivalMode && !splitIndex) {
    totalLineCount = 90;
    columnCount = 3;
    maxLinesPerColumn = 31;
    fontSize = 9;
    columnWidth = 163;
  }

  let cursorStartPosition = [1.44 * cm2pt, 1.55 * cm2pt];
  let currentColumn = 0;
  let currentLine = 0;
  let itemCount = 0;
  let songCount = 0;
  let firstPage = true;
  const resetCursorPosition = () => {
    cursorStartPosition = [1.44 * cm2pt, 1.55 * cm2pt];
    currentColumn = 0;
    currentLine = 0;
    itemCount = 0;
  };
  const nextCursorPosition = () => {
    if (itemCount == 0) {
      itemCount++;
      return cursorStartPosition;
    }
    currentColumn = Math.ceil((itemCount + 1) / (maxLinesPerColumn + 1)) - 1;
    // A split index continues on its next page once the columns are full.
    if (splitIndex && currentColumn >= columnCount) {
      doc.addPage();
      pageCount++;
      resetCursorPosition();
      itemCount++;
      return cursorStartPosition;
    }
    currentLine = itemCount % (maxLinesPerColumn + 1);
    itemCount++;
    return [
      cursorStartPosition[0] + currentColumn * columnWidth + 1,
      cursorStartPosition[1] + currentLine * fontSize,
    ];
  };
  let [currentX, currentY] = nextCursorPosition();

  doc.addPage();
  pageCount++;
  // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-explicit-any
  (doc as any).addNamedDestination("toc_page_1");

  // .fontSize(25)
  // .font("Roboto-Bold")
  // .text("ÍNDICE", currentX + 0.3 * cm2pt, 1.2 * cm2pt);

  sections.forEach(({ title, scores }, styleIdx) => {
    if (carnivalMode) {
      if (
        !splitIndex &&
        firstPage &&
        songCount + (styleIdx + 1) * 2 + scores.length + 2 > totalLineCount
      ) {
        firstPage = false;
        resetCursorPosition();
        [currentX, currentY] = nextCursorPosition();
        doc.addPage().addPage();
        pageCount += 2;
      }

      // gambiarra do carnaval 2026, força a quebra de coluna no índice
      if (
        title.toLocaleLowerCase() == "pagode" ||
        title.toLocaleLowerCase() == "moments"
      ) {
        itemCount = 2 * (maxLinesPerColumn + 1);
        [currentX, currentY] = nextCursorPosition();
      } else if (title.toLocaleLowerCase() == "ebb") {
        itemCount = maxLinesPerColumn + 1;
        [currentX, currentY] = nextCursorPosition();
      }
    }

    scores.forEach(({ score, revision, deleted, index }, scoreIdx) => {
      if (scoreIdx == 0) {
        if (currentLine == maxLinesPerColumn) {
          [currentX, currentY] = nextCursorPosition();
        }
        // título da seção
        if (title.length > 0) {
          doc
            .font("Roboto-Bold")
            .fontSize(fontSize - 2)
            .text(sanitizeFontText(title.toUpperCase()), currentX + 0.3 * cm2pt, currentY);
          [currentX, currentY] = nextCursorPosition();
        }
      }

      const partsForInstrument = partsFor(revision.parts, instrument, fallbackInstrument);
      const hasInstrument = !deleted && partsForInstrument.length > 0;
      const isMultiPart = partsForInstrument.length > 1;
      songCount++;
      const songNumber = index;
      // Link to first part for multi-part, or score.id for single part
      const destId = isMultiPart ? `${score.id}_0` : score.id;

      // Right-align the number by hand: a fixed-width box wraps 3-digit
      // numbers at the larger font of a split index.
      const numberText = String(songNumber);
      doc.font("Roboto-Bold").fontSize(fontSize - 2);
      const numberWidth = Math.ceil(doc.widthOfString(numberText));
      doc.text(numberText, currentX + 0.1 * cm2pt - numberWidth, currentY, {
        width: numberWidth,
        lineBreak: false,
        goTo: hasInstrument ? destId : undefined,
      });

      if (hasInstrument) {
        doc
          .font("Roboto-Medium")
          .fillColor("black")
          .text(
            sanitizeFontText(score.title.toUpperCase()),
            currentX + 0.3 * cm2pt,
            currentY,
            {
              goTo: destId,
              width: columnWidth - 0.3 * cm2pt,
              height: fontSize,
              lineBreak: false,
            },
          );
      } else {
        doc
          .font("Roboto-Medium")
          .fillColor("gray")
          .text(
            sanitizeFontText(score.title.toUpperCase()),
            currentX + 0.3 * cm2pt,
            currentY,
            {
              width: columnWidth - 0.3 * cm2pt,
              height: fontSize,
              lineBreak: false,
              strike: true,
            },
          )
          .fillColor("black");
      }
      [currentX, currentY] = nextCursorPosition();
    });
    if (currentLine != 0) {[currentX, currentY] = nextCursorPosition();}
  });
  if (sections.some(({ scores }) => scores.some((s) => s.deleted))) {
    doc
      .font("Roboto-Medium")
      .fontSize(8)
      .fillColor("gray")
      .text(REMOVED_SCORES_NOTE, 1.44 * cm2pt, pageHeight - 0.8 * cm2pt, {
        lineBreak: false,
      })
      .fillColor("black");
  }

  if (splitIndex) {
    // Keep the page parity of an unsplit index (odd, or even with the
    // carnival's trailing page) so back sheets still face their scores.
    while (pageCount % 2 !== (carnivalMode ? 0 : 1)) {
      doc.addPage();
      pageCount++;
    }
  } else if (carnivalMode) {
    doc.addPage();
    pageCount++;
  }

  return pageCount;
};
