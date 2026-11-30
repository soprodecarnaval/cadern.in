// The contract of smart formatting (040). Ticket 041 owns the shell around it;
// 043 fills in the sizes, 044 the marking moves. Types only, so the upload
// screen can name them without loading the engine (index.ts, a lazy chunk).
import type { FormattingProfile } from "../../../types/formattingProfile";
import type { Instrument } from "../../../types/instrument";
import type { Part, ScoreSession } from "../browserScore/types";
import type { MarkingMove, MarkingTarget } from "../scoreRender/collisionSvg";

/** A part to adjust, filed under the instrument the user chose for it. */
export type SmartFormattingTarget = {
  part: Part;
  instrument: Instrument;
};

export type SmartFormattingProgress = {
  /** Parts finished so far (0-based index of the part being adjusted). */
  done: number;
  total: number;
  /** The name of the part being adjusted. */
  part: string;
};

export type SmartFormattingOptions = {
  /** Aborting stops the run; nothing is applied. Engine calls take it too. */
  signal: AbortSignal;
  onProgress?: (progress: SmartFormattingProgress) => void;
  /**
   * Makes the session lay parts out with this profile, invalidating the parts it changes; the
   * caller restores the draft profile afterwards. The sizing search (043) does not use it: it
   * measures candidates with ScoreSession.measureSheet, which leaves the previews alone. The
   * collision step (044) does, to draw the upload-ready page its moves apply to.
   */
  useProfile: (profile: FormattingProfile) => void;
};

export type TrimSide = "top" | "bottom" | "left" | "right";

/** Why a part needs a look before it is sent. */
export type SmartFormattingReason =
  /** Something still crosses these edges of the page (042/043). */
  | { kind: "trimmed"; sides: readonly TrimSide[] }
  /** The part still takes more than one page. */
  | { kind: "overflow"; pages: number }
  /** Collisions 044 could not resolve. */
  | { kind: "unresolved-collision"; count: number }
  /** The trade-off (043) chose a smaller staff to get larger piratas. */
  | { kind: "staff-reduced-for-fingerings"; fromMm: number; toMm: number };

/** A rectangle on the page, in mm from its top-left corner (the fit area). */
export type PageRect = { x: number; y: number; w: number; h: number };

/**
 * A collision 044 could not resolve, on a given page: the marking (where it ends up) overlaps a
 * fixed element or another marking, leaves the page, or its move could not be matched to the page.
 */
export type UnresolvedCollision = {
  page: number;
  /** The markings involved, as the 021 editor finds them; empty when the page lacks them. */
  targets: readonly MarkingTarget[];
  box: PageRect;
  /** The class of the marking and of what it overlaps ("fing", "note"…). */
  classes: readonly string[];
  reason: "fixed" | "marking" | "outside" | "unmatched";
};

/**
 * What the preview overlay ("Mostrar ajustes") outlines on a page: each moved marking where it
 * ends up, and each unresolved collision. Only for display: never drawn into a stored SVG.
 */
export type SmartFormattingOverlay = {
  widthMm: number;
  heightMm: number;
  moved: readonly PageRect[];
  unresolved: readonly PageRect[];
};

/**
 * The marking moves for one page (044), in the format of collisionSvg.ts: each move translates
 * one marking of `svg`, the page as the engine rendered it with the part's new `formatting`.
 */
export type SmartFormattingPage = {
  page: number;
  svg: string;
  moves: readonly MarkingMove[];
  overlay: SmartFormattingOverlay;
};

export type SmartFormattingPartResult = {
  ordinal: number;
  /**
   * Explicit settings for the part (043): numbers, never "auto". Empty when the engine
   * leaves the part's sizes as they are.
   */
  formatting: {
    staffSize?: number;
    fingering?: { size?: number };
    /** The horizontal spacing the sizes were found with, when the part's own fit no staff size (043). */
    spacing?: { linear?: number; nonLinear?: number };
  };
  /**
   * Marking moves per page (044). A part with a page here has its hand-made positions replaced
   * by these moves (an empty `moves` clears them); a part without pages keeps its positions.
   * Only page 1 is moved: the 021 editor and `manualOffsets` cover the first page (044, 7b).
   */
  pages: readonly SmartFormattingPage[];
  unresolved: readonly UnresolvedCollision[];
  warnings: readonly SmartFormattingReason[];
};

export type SmartFormattingResult = {
  /** SMART_FORMATTING_VERSION of the constants that produced it. */
  version: number;
  parts: readonly SmartFormattingPartResult[];
};

export type RunSmartFormatting = (
  session: ScoreSession,
  parts: readonly SmartFormattingTarget[],
  profile: FormattingProfile,
  options: SmartFormattingOptions,
) => Promise<SmartFormattingResult>;
