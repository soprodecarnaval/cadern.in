import { partsFor } from "../../types/instrument";
import type { FingeringOrigin } from "../../types/docs";
import type { PartViewModel } from "../../types/viewModels";
import type { Section } from "./pdfGeneration";

/** No persisted page-to-measure map exists for legacy SVGs. A single page on
 * each side covers the whole matched part; equal multi-page counts prove nothing. */
export function legacyTrumpetFor(part: PartViewModel, origin?: FingeringOrigin) {
  const legacy = part.legacyTrumpet;
  return origin && legacy?.origin.songbookId === origin.songbookId && legacy.origin.baseRevisionId === origin.baseRevisionId
    ? legacy
    : undefined;
}

export function trumpetBack(part: PartViewModel, origin: FingeringOrigin): string | undefined {
  const legacy = legacyTrumpetFor(part, origin);
  return part.svg.length === 1 && !!part.svg[0] && legacy?.svg.length === 1
    ? legacy.svg[0] || undefined
    : undefined;
}

export function unverifiedTrumpetParts(sections: Section[], origin: FingeringOrigin): string[] {
  return sections.flatMap(({ scores }) => scores.flatMap(({ score, revision, deleted }) =>
    deleted ? [] : partsFor(revision.parts, "trompete").flatMap((part) =>
      trumpetBack(part, origin) ? [] : [`${score.title} — ${part.name}`])));
}

/** PDFKit counts from zero. A recto is an even index (physical page 1, 3, …). */
export const needsTrumpetDuplexBlank = (lastPageIndex: number) => lastPageIndex % 2 === 0;
