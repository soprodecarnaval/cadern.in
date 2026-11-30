// What the browser half of the corpus harness (browserEntry.ts) returns for one score.
import type { SheetLayoutResult } from "../../src/lib/browserScore/types";
import type { PageGeometry } from "../../src/lib/smartFormatting/geometry";

/** MusicXML elements whose position attributes (default-x/y, relative-x/y) are counted. */
export const POSITION_ELEMENTS = ["fingering", "words", "rehearsal", "metronome", "ending", "segno", "coda"] as const;
export type PositionCounts = Partial<Record<(typeof POSITION_ELEMENTS)[number], { elements: number; positioned: number }>>;

export type RenderedPage = {
  geometry: PageGeometry;
  /** Text of each movable element, by SVG id. */
  texts: Record<string, string>;
  /** Digit height of each fingering in mm, by SVG id. */
  digitMm: Record<string, number>;
  /** Measures drawn on the page. */
  measures: number;
};

export type SizingCandidate = {
  /** Staff steps below the largest fitting staff (0 = largest). */
  steps: number;
  staffMm: number;
  digitMm: number;
};

export type RenderedPart = {
  ordinal: number;
  name: string;
  key: string;
  instrument: string;
  fingered: boolean;
  pages: RenderedPage[];
  layout: SheetLayoutResult | null;
  warnings: string[];
  /** Position attributes in the part's MusicXML as the browser import exported it. */
  positions: PositionCounts;
  sizingCandidates?: SizingCandidate[];
  moves?: {
    total: number;
    fingerings: number;
    reportedFirstPageCollisions: number;
  };
  ms: number;
};

export type RenderedScore = { parts: RenderedPart[] };

/** A part name as the MuseScore part SVGs spell it in `<score>_<PART>-<page>.svg`. */
export const partKeyOf = (name: string) =>
  name.normalize("NFC").toUpperCase().replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_|_$/g, "");
