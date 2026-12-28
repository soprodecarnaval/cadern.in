import { partsFor } from "../../types/instrument";
import type { PartViewModel } from "../../types/viewModels";
import type { Section } from "./pdfGeneration";

/**
 * The first trumpet with old pirata pages, whichever songbook converted it (029): what makes the
 * old pirata available in a songbook is the version it pins.
 */
export function legacyTrumpetPart(parts: readonly PartViewModel[]): PartViewModel | undefined {
  return partsFor(parts, "trompete").find(({ legacyTrumpet }) => legacyTrumpet?.svg.length);
}

/** Whether any song has an old pirata to print on the trumpet's back. */
export const hasLegacyTrumpet = (sections: readonly Section[]): boolean =>
  sections.some(({ scores }) => scores.some(({ revision, deleted }) => !deleted && !!legacyTrumpetPart(revision.parts)));

/** No persisted page-to-measure map exists for legacy SVGs. A single page on
 * each side covers the whole matched part; equal multi-page counts prove nothing. */
export function trumpetBack({ svg, legacyTrumpet }: PartViewModel): string | undefined {
  return svg.length === 1 && !!svg[0] && legacyTrumpet?.svg.length === 1
    ? legacyTrumpet.svg[0] || undefined
    : undefined;
}

export function unverifiedTrumpetParts(sections: Section[]): string[] {
  return sections.flatMap(({ scores }) => scores.flatMap(({ score, revision, deleted }) =>
    deleted ? [] : partsFor(revision.parts, "trompete").flatMap((part) =>
      trumpetBack(part) ? [] : [`${score.title} — ${part.name}`])));
}

/** PDFKit counts from zero. A recto is an even index (physical page 1, 3, …). */
export const needsTrumpetDuplexBlank = (lastPageIndex: number) => lastPageIndex % 2 === 0;
