import type { PlaybackFrame } from "../../../types/scorePlayback";
// SPDX-License-Identifier: GPL-3.0-only
/** `Object.hasOwn` for the ES2020 target. */
export const hasOwn = (object: object, key: PropertyKey) => Object.prototype.hasOwnProperty.call(object, key);
export class ScoreError extends Error {
    readonly name = 'ScoreError';
    constructor(
        public readonly code: string,
        public readonly operation: string,
        message: string,
        public readonly sessionInvalidated = false,
        public readonly capability?: string
    ) {
        super(message);
    }
}
/** 'musicxml': uncompressed partwise MusicXML, e.g. a revision's stored full score; its parts are generated. */
export type Format = 'mscx' | 'mscz' | 'musicxml';
export type Warning = { code: string; message: string };
export type Limits = { inputBytes: number; expandedBytes: number; archiveEntries: number; operationMs: number };
export type Operation = { signal?: AbortSignal };
export type PartId = string;
export type Revision = number;
/**
 * One instrument of a part, as the MSCX writes it: MuseScore's instrument id (`<Instrument id>`,
 * e.g. `bb-tuba-treble`), the MusicXML sound id (`<instrumentId>`, e.g. `brass.tuba`) and the names.
 */
export type PartInstrument = { id: string; soundId: string | null; longName: string; shortName: string };
export type Part = {
    id: PartId; name: string; ordinal: number; origin: 'existing' | 'generated'; instrumentNames: readonly string[]; staffCount: number | null;
    /** The part's instruments, read from the MSCX; empty when they could not be matched. */
    instruments: readonly PartInstrument[];
    /** `instruments[].id`, or the sound id when an instrument has no MuseScore id. */
    instrumentIds: readonly string[];
    /**
     * Set on parts added with `addMusicXmlParts` (056): the part's id in the host MusicXML it is
     * drawn from. Engine parts leave it out.
     */
    musicXmlPartId?: string;
};
export type PartCatalog = { revision: Revision; parts: readonly Part[]; coverage: 'complete' | 'incomplete' | 'unknown'; warnings: readonly Warning[] };
export type View = { kind: 'score' } | { kind: 'part'; partId: PartId };
export type PageSet = { revision: Revision; pageCount: number };
/** One instrument part of the full-score MusicXML, with the catalog part it corresponds to when known. */
export type MusicXmlPart = {
    id: string; name: string; instrumentNames: readonly string[];
    /** Semitones from written to sounding pitch (MusicXML chromatic + 12 × octave-change); null when untransposed. */
    transposeChromatic: number | null;
    catalogPart: { id: PartId; name: string; origin: Part['origin'] } | null;
};
export type { PlaybackFrame };
export type ArrangementRender = { pages: readonly string[]; playback: PartPlayback | null; staffSpaceMm: number };
export type PartPlayback = { midi: Uint8Array; frames: readonly PlaybackFrame[] };
export type MidiExport = { view: View; revision: Revision; midi: Uint8Array; filename: string; warnings: readonly Warning[] };
export type MusicXmlExport = {
    revision: Revision; filename: string; musicXml: string; parts: readonly MusicXmlPart[];
    partMapping: 'complete' | 'partial' | 'none'; warnings: readonly Warning[];
};
/** How a 'songbook' or 'fitted' part was laid out. `fillRatio` is the height the music needs over the box height. */
export type SheetLayoutResult = { staffSpaceMm: number; systems: number; fillRatio: number; fingeringScale: number };
export type SvgPage = { view: View; revision: Revision; pageNumber: number; pageCount: number; widthMm: number; heightMm: number; svg: string; filename: string; warnings: readonly Warning[];
    /** 'shared-fonts': the text fonts are the manifest's textFonts files, not in the SVG. */
    portability: 'self-contained' | 'shared-fonts';
    /** Present on 'songbook' and 'fitted' pages. */
    layout?: SheetLayoutResult;
    /** The page drawn with Verovio's bounding boxes, when the part layout asked for them (`boundingBoxes`). */
    boxes?: SheetPageBoxes };
/**
 * A 'songbook' or 'fitted' page drawn again with Verovio's `svgBoundingBoxes`, for smart formatting's
 * page geometry (src/lib/smartFormatting/geometry.ts): `svg` has the box markup and Verovio's
 * fingering positions, `fingerings` how the renderer then moved each fingering (page units).
 */
export type SheetPageBoxes = { svg: string; fingerings: readonly { id: string; dy: number; scale: number; clampedBy: number }[] };
/**
 * Layout a host fixes for one 'songbook' or 'fitted' part instead of searching it: the staff space
 * in mm (otherwise the largest that fits one page), the number of systems (otherwise balanced) and
 * Verovio's spacing (`spacingLinear`, `spacingNonLinear`, `spacingSystem`) and fingering size.
 */
export type SheetLayout = { staffSpaceMm?: number; systems?: number; spacingLinear?: number; spacingNonLinear?: number; spacingSystem?: number;
    evenNoteSpacing?: boolean;
    /** Verovio fingeringScale: fingering text size relative to the staff (default 0.9). */
    fingeringScale?: number;
    /** Also draw each page with bounding boxes (SvgPage.boxes); the pages themselves are unchanged. */
    boundingBoxes?: boolean };
/**
 * One layout of a 'songbook' or 'fitted' part at fixed sizes (smart formatting's sizing search, 043).
 * `page` is the first page drawn with Verovio's bounding boxes
 * (svgBoundingBoxes), and how the renderer then moved each fingering (`dy`, `scale` and `clampedBy`
 * in page units). It is never a page to show or store. For multipage layouts it is opt-in.
 */
export type SheetMeasure = { pageCount: number; staffSpaceMm: number; fingeringScale: number; fingered: boolean;
    page?: { svg: string; fingerings: readonly { id: string; dy: number; scale: number; clampedBy: number }[] } };
export const capabilities = [
    'import.mscx', 'import.mscz', 'import.musicxml', 'parts.enumerate', 'parts.generateIfAbsent',
    'svg.page', 'export.musicxml', 'export.midi', 'selection.note', 'edit.pitch', 'edit.rhythm', 'edit.pageLayout',
    'history', 'save.mscx', 'save.mscz'
] as const;
export type Capability = typeof capabilities[number];
export type Support = { available: boolean; reason?: string };
export type LibraryOptions = Operation & {
    adapter: 'webmscore-1.2.1';
    assets: { manifestUrl: URL; workerUrl: URL };
    execution: 'worker' | 'main-thread';
    fonts?: readonly { name: string; bytes: Uint8Array }[];
    limits?: Partial<Limits>;
    /**
     * Part page style.
     * - 'songbook' (default): one sheet per part on ISO B6 landscape (176 × 125 mm) with the
     *   booklet header and footer, the staff sized to fit one page.
     * - 'fitted': the music only, fitted to `fitArea` at the largest staff size that keeps the
     *   part on one page, with systems balanced. For hosts that draw their own header and footer.
     * - 'plain': renderer pages sized by `partPageSize`.
     */
    partPageStyle?: PartPageStyle;
    /** Include matching audio and note timings for interactive part previews. */
    partPlayback?: boolean;
    /**
     * Text fonts of 'fitted' and 'plain' part pages. 'embedded' (default): each SVG carries its fonts
     * as data URIs. 'shared': the SVG only names the families; the fonts are the manifest's
     * `textFonts` files, which hosts load once (the reader injects them, the songbook PDF registers them).
     */
    textFonts?: 'embedded' | 'shared';
    /**
     * Paper for 'plain' part pages: ISO B6 portrait, 125 × 176 mm (default), the score's own
     * page layout, or a custom size. A custom size without margins keeps the score's margins,
     * scaled to the new page width.
     */
    partPageSize?: 'B6' | 'score' | PageSize;
    /** Box the music is fitted to for 'fitted' pages; defaults to the songbook sheet's music area. */
    fitArea?: AreaSize;
};
export type PartPageStyle = 'songbook' | 'fitted' | 'plain';
export type AreaSize = { widthMm: number; heightMm: number };
/** Margins are [top, right, bottom, left], in millimetres. */
export type PageSize = AreaSize & { marginsMm?: readonly [number, number, number, number] };
/**
 * Songbook sheet header. Fields left out come from the score: title from the
 * `workTitle` meta tag, the MusicXML title or the score file name; subtitle from
 * `subtitle` or `source`; composer from `composer`; genre from `lyricist` (the
 * booklet convention). The song number is not stored in scores.
 */
export type SongbookInfo = { title?: string; subtitle?: string; composer?: string; genre?: string; number?: string };
export interface ScoreSession {
    readonly id: string;
    readonly capabilities: Readonly<Record<Capability, Support>>;
    readonly importInfo: {
        inputFormat: Format; fileVersion: string; compatibility: 'unverified';
        warnings: readonly Warning[];
        /** The score's meta tags (workTitle, composer, source, ...) as written in the file. */
        metaTags: Readonly<Record<string, string>>;
    };
    listParts(options?: Operation): Promise<PartCatalog>;
    prepareParts(options: Operation & { policy: 'preserveExistingOrGenerateIfNone'; expectedRevision: Revision }): Promise<PartCatalog>;
    getPages(view: View, options?: Operation): Promise<PageSet>;
    renderPage(view: View, pageNumber: number, options: Operation & { expectedRevision: Revision; background?: 'transparent' | 'white' }): Promise<SvgPage>;
    renderArrangement(options: Operation & {
        expectedRevision: Revision;
        marginMm?: number;
        staffSizeMm?: number;
        staffSpacing?: number;
        labels?: Readonly<Record<number, string>>;
        fallbackLabel?: (names: readonly string[]) => string | undefined;
        /** Which parts added with addMusicXmlParts the grid draws; all of them when left out. */
        addedParts?: readonly PartId[];
    }): Promise<ArrangementRender>;
    /**
     * Lays a 'songbook' or 'fitted' part out with `layout` over the host's partLayout, without
     * searching the sizes it fixes, and measures it (SheetMeasure). Touches no drawn pages: previews
     * and invalidate() are unaffected. Aborting stops before the layout; one already started
     * finishes, so the session stays open.
     */
    measureSheet(partId: PartId, layout: SheetLayout, options?: Operation & { includeFirstPageOnOverflow?: boolean }): Promise<SheetMeasure>;
    getPartPlayback(partId: PartId, options: Operation & { expectedRevision: Revision }): Promise<PartPlayback | null>;
    /**
     * Standard MIDI file of the full score or one part, from the engine (repeats expanded, RPNs
     * written, as desktop MuseScore exports). Parts are the engine's excerpts: saved parts as
     * saved, generated parts after prepareParts.
     */
    exportMidi(view: View, options: Operation & { expectedRevision: Revision }): Promise<MidiExport>;
    /**
     * Forget the drawn pages of one part (or of every part), so the next getPages/renderPage draws
     * them again: for hosts whose partTransform or partLayout output changed.
     */
    invalidate(view?: View): void;
    /**
     * Add parts that exist only in a MusicXML of the host's, such as the adapted low brass (056):
     * `musicXml` is a full score that holds them, `parts` their ids there. They join the catalog after
     * the engine's parts, with the next ordinals, `origin: 'generated'` and `musicXmlPartId` set, and
     * draw (through the partTransform and partLayout), play and measure like the others; their MIDI is
     * their playback (part playback must be on). The engine's parts, the score MIDI and exportMusicXml
     * are unchanged. Calling it again replaces them and draws them again; a part with the same
     * MusicXML id keeps its catalog id. No parts clears them, and then `musicXml` is not read. The
     * revision is unchanged. Bad input fails with INVALID_INPUT. Optional: hosts check for it.
     */
    addMusicXmlParts?(input: { musicXml: string; parts: readonly { musicXmlPartId: string; name: string; instruments?: readonly PartInstrument[] }[] },
        options?: Operation): Promise<PartCatalog>;
    /** Full-score MusicXML (partwise, uncompressed) with every instrument part. */
    exportMusicXml(options: Operation & { expectedRevision: Revision }): Promise<MusicXmlExport>;
    hitTest(...args: unknown[]): Promise<never>;
    apply(...args: unknown[]): Promise<never>;
    history(options?: Operation): Promise<never>;
    undo(...args: unknown[]): Promise<never>;
    redo(...args: unknown[]): Promise<never>;
    save(...args: unknown[]): Promise<never>;
    dispose(): Promise<void>;
}
/**
 * A host transform of one part's MusicXML, run after the part is extracted from the full score and
 * before it is drawn (clean-up, fingerings, notation changes). `musicXmlPartIds` are the full-score
 * MusicXML part ids it contains. Must be deterministic: its output is cached per part and revision.
 */
export type PartTransform = (input: { musicXml: string; part: Part; musicXmlPartIds: readonly string[] }) =>
    { musicXml: string; warnings?: readonly Warning[] };
/** What draws the pages: this library's layout version, the engine and renderer, and the asset digests. */
export type PartLabel = { name: string; ordinal: number };
export type PartRelabel = (parts: readonly PartLabel[]) => readonly PartLabel[];
export type RendererInfo = { library: string; engine: string; renderer: string; manifestSha256: string; fonts: readonly { path: string; sha256: string }[] };
export interface ScoreLibrary {
    readonly renderer: RendererInfo;
    open(input: { bytes: Uint8Array; format: Format; name: string },
         options?: Operation & { compatibility?: 'strict' | 'allowUnverified'; songbook?: SongbookInfo; partTransform?: PartTransform;
                   /** Layout per part for 'songbook' and 'fitted' pages. Must be deterministic, like partTransform. */
                   partLayout?: (part: Part) => SheetLayout | undefined;
                   /**
                    * Names and ordinals for the listed parts, one per part in order with distinct positive
                    * ordinals: e.g. a reformat's stored ones for parts generated from MusicXML. Called when
                    * the part list is read; anything else fails with INVALID_INPUT.
                    */
                   relabelParts?: PartRelabel }): Promise<ScoreSession>;
    dispose(): Promise<void>;
}
