import { comparePartsByInstrument, partInstrumentLabel, partInstrumentLabels } from "../preferredInstrument";
// One call from a raw .mscz to the ParsedScore that resolveUploadTarget and
// uploadScore accept (ticket 010): open → prepare parts → clean-up, tuba
// notation and fingerings per part → fitted pages → MIDI → identity, with the
// formatting profile and renderer recorded in the v2 .metajson.
import { applyManualOffsets, manualOffsetsFor, recoverManualOffsets } from "./collisionSvg";
import type { FingeringOrigin, PartData, ScoreMetadata, ScoreRevisionDoc } from "../../../types/docs";
import type { FormattingProfile } from "../../../types/formattingProfile";
import type { Instrument } from "../../../types/instrument";
import { METAJSON_VERSION, type Metajson } from "../../../types/metajson";
import type { Warning as AppWarning } from "../../result";
import type { MusicXmlExport, Part, PartCatalog, RendererInfo, PartPlayback, ScoreLibrary, ScoreSession, SheetLayoutResult, Warning } from "../browserScore/types";
import { fetchWithRetry } from "../fetchRetry";
import type { StageTimings } from "../stageTimings";
import { guessInstrument, pirataInstrument } from "../instruments";
import { packageMscx, readMsczIdentityBytes } from "../msczIdentity";
import { buildPartBasenames, safeFilename } from "../partFiles";
import type { ParsedArrangement, ParsedPart, ParsedPlayback, ParsedScore } from "../parseUploadedFiles";
import { caderninhoPartTransform, partSettings, type PartTransformReport } from "./partTransform";
import { libraryOptionsFor, partKey, partOverride, resolvePartFormatting, sheetLayoutFor } from "./profile";
import { refiledInstrument, rewritePartInstrument } from "./instrumentXml";
import { withPartMap } from "./musicXmlPartMap";
import { withAdaptedParts } from "./lowBrassAdaptation";

function savePlayback(files: Map<string, File>, stem: string, playback: PartPlayback | null | undefined, folder = "playback"): ParsedPlayback | undefined {
  if (!playback?.frames.length) {return;}
  const midiName = `${stem}-playback.midi`;
  const timingName = `${stem}-timing.json`;
  const midi = `${folder}/${midiName}`;
  const timing = `${folder}/${timingName}`;
  files.set(midi, new File([playback.midi], midiName, { type: "audio/midi" }));
  files.set(timing, new File([JSON.stringify({ version: 1, frames: playback.frames })], timingName, { type: "application/json" }));
  return { midi, timing };
}

/** Package an unchanged asset under the new revision's own filenames. */
async function copyAsset(asset: PartData["midi"], name: string, signal?: AbortSignal) {
  const type = name.endsWith(".svg") ? "image/svg+xml"
    : name.endsWith(".midi") ? "audio/midi" : "application/json";
  return fetchWithRetry(asset.url, async (response) => {
    if (!response.ok) {throw new Error(`Não foi possível preservar o arquivo ${asset.path}.`);}
    return new File([await response.blob()], name, { type });
  }, { signal });
}

async function keepFile(files: Map<string, File>, asset: PartData["midi"], key: string, signal?: AbortSignal) {
  files.set(key, await copyAsset(asset, key.split("/").at(-1)!, signal));
  return key;
}

/** A saved part's files under the new revision's names. */
async function keepUntouched(files: Map<string, File>, basename: string, original: PartData, signal?: AbortSignal) {
  const svg = await Promise.all(original.svg.map((asset, i) =>
    keepFile(files, asset, `parts/${basename}-${i + 1}.svg`, signal)));
  const midi = await keepFile(files, original.midi, `parts/${basename}.midi`, signal);
  const playback = await keepPlayback(files, basename, original.playback, signal);
  return {
    part: { svg, midi, ...(playback ? { playback } : {}) },
    metajson: { svg: svg.map((key) => key.split("/").at(-1)!), midi: `${basename}.midi` },
  };
}

async function keepPlayback(
  files: Map<string, File>, stem: string, playback: PartData["playback"], signal?: AbortSignal, folder = "playback",
): Promise<ParsedPlayback | undefined> {
  if (!playback) {return;}
  return {
    midi: await keepFile(files, playback.midi, `${folder}/${stem}-playback.midi`, signal),
    timing: await keepFile(files, playback.timing, `${folder}/${stem}-timing.json`, signal),
  };
}

/**
 * The full-score MusicXML with the parts filed under another instrument rewritten as it (025).
 * Each catalog part is found by the export's part mapping; the rest of the file is the engine's.
 */
export function correctedMusicXml(
  exported: Pick<MusicXmlExport, "musicXml" | "parts">,
  refiled: readonly { partId: string; instrument: Instrument | null }[],
  codec = { parse: (text: string) => new DOMParser().parseFromString(text, "application/xml"), serialize: (document: Document) => new XMLSerializer().serializeToString(document) },
): string {
  const changes = refiled.filter((entry): entry is { partId: string; instrument: Instrument } => !!entry.instrument);
  if (!changes.length) {return exported.musicXml;}
  const document = codec.parse(exported.musicXml);
  for (const { partId, instrument } of changes) {
    for (const part of exported.parts.filter((candidate) => candidate.catalogPart?.id === partId)) {
      rewritePartInstrument(document, part.id, instrument);
    }
  }
  return codec.serialize(document);
}

/** What the user chose for one part of the score; parts not listed are not uploaded. */
export type PartChoice = {
  /** The part's ordinal in the score (1-based), stable across sessions of the same file. */
  ordinal: number;
  /** The instrument the part is filed under; "pirata" is added when it gets fingerings. */
  instrument: Instrument;
  /** Display name; defaults to the part name in the file. */
  name?: string;
  /** Fingerings on or off; defaults to the profile (by instrument). */
  fingerings?: boolean;
};

export function arrangementOptions(profile: Pick<FormattingProfile, "arrangementMarginMm" | "arrangementStaffSizeMm" | "arrangementStaffSpacing">, rows: readonly { ordinal: number; instrument: Instrument | null }[]) {
  const mapped = rows.filter(({ instrument }) => !!instrument);
  const labels = partInstrumentLabels(mapped);
  return {
    marginMm: profile.arrangementMarginMm,
    staffSizeMm: profile.arrangementStaffSizeMm,
    staffSpacing: profile.arrangementStaffSpacing,
    labels: Object.fromEntries(mapped.map((row) => [row.ordinal, labels.get(row) ?? ""])),
    fallbackLabel: (names: readonly string[]) => {
      const instrument = guessInstrument([...names]);
      return instrument ? partInstrumentLabel(instrument) : undefined;
    },
  };
}

export type PartRenderReport = {
  ordinal: number;
  name: string;
  instrument: Instrument;
  basename: string;
  pages: number;
  layout: SheetLayoutResult | null;
  warnings: readonly Warning[];
  transform: PartTransformReport | null;
};

export type RenderReport = { parts: PartRenderReport[]; profile: FormattingProfile };

export type RenderProgress = { step: "open" | "parts" | "render" | "midi" | "done"; done: number; total: number; part?: string };

export type RenderOptions = {
  signal?: AbortSignal;
  arrangementRows?: readonly { ordinal: number; instrument: Instrument | null }[];
  /** Metadata the user checked (send screen); without it the file's tags are used. */
  metadata?: ScoreMetadata;
  onProgress?: (progress: RenderProgress) => void;
  legacyPartPages?: ReadonlyMap<string, string>;
  /** A position conversion re-engraves only selected parts, not the other saved assets. */
  conversion?: {
    origin: FingeringOrigin;
    original: Pick<ScoreRevisionDoc, "midi" | "arrangement">;
    untouched: ReadonlyMap<number, PartData>;
    /** Saved parts with no part in the catalog, copied as they are. */
    unmatched?: readonly PartData[];
    legacyTrumpets: ReadonlyMap<number, PartData>;
  };
  /** Times the files copied unchanged ("copy"), part of the render. */
  timings?: StageTimings;
  /** A library created with `libraryOptionsFor(profile)`; created (and disposed) here when absent. */
  library?: ScoreLibrary;
  /** Creates the library when none is given (the app passes loadScoreLibrary). */
  createLibrary?: (options: ReturnType<typeof libraryOptionsFor> & { partPlayback: boolean }) => Promise<ScoreLibrary>;
  /**
   * An open session of the same file (the send screen's), so pages already drawn for the preview
   * are reused instead of drawn again. Its transforms must read the profile `useProfile` receives;
   * `useProfile` is called with the final profile before any page is read, and should forget the
   * pages drawn with other settings (session.invalidate). Not disposed here.
   */
  /**
   * The MusicXML the session's added parts are drawn from (tuba adaptation, 016): the uploaded
   * ones are written into the stored full-score MusicXML.
   */
  adaptedMusicXml?: string;
  openSession?: {
    session: ScoreSession;
    catalog: PartCatalog;
    /** The library's renderer record, for the .metajson. */
    renderer: RendererInfo;
    useProfile: (profile: FormattingProfile) => void;
  };
};

const metajsonFields = (tags: Readonly<Record<string, string>>) => ({
  composer: tags.composer ?? "",
  arranger: tags.arranger ?? "",
  previousSource: tags.source ?? "",
  poet: tags.lyricist ?? "",
});

/** The profile with the user's fingering choices written in as part overrides. */
export function profileWithChoices(
  profile: FormattingProfile,
  parts: readonly Pick<Part, "ordinal" | "name">[],
  choices: readonly PartChoice[],
): FormattingProfile {
  const overrides = { ...profile.parts };
  for (const choice of choices) {
    const part = parts.find((candidate) => candidate.ordinal === choice.ordinal);
    if (!part || choice.fingerings === undefined) {continue;}
    const current = partOverride(profile, part);
    delete overrides[part.name];
    overrides[partKey(part)] = { ...current, fingering: { ...current.fingering, enabled: choice.fingerings } };
  }
  return Object.keys(overrides).length ? { ...profile, parts: overrides } : { ...profile };
}

export async function renderForUpload(
  bytes: Uint8Array,
  fileName: string,
  profile: FormattingProfile,
  choices: readonly PartChoice[],
  options: RenderOptions = {},
): Promise<{ parsed: ParsedScore; report: RenderReport }> {
  const { signal, onProgress } = options;
  const copying = <T>(run: () => Promise<T>) => options.timings ? options.timings.time("copy", run) : run();
  if (!choices.length) {throw new Error("Choose at least one part");}
  onProgress?.({ step: "open", done: 0, total: choices.length });
  const reused = options.openSession;
  const library = reused
    ? null
    : options.library ??
      (await (options.createLibrary ?? ((o) => import("../scoreEngine").then((m) => m.loadScoreLibrary(o))))(
        { ...libraryOptionsFor(profile), partPlayback: true },
      ));
  const owned = !reused && !options.library;
  try {
    // The catalog is needed before the profile can be completed, so it is read first and the
    // transforms look the effective profile up when the pages are drawn.
    let effective = profile;
    const transforms = new Map<string, PartTransformReport>();
    const session = reused
      ? reused.session
      : await library!.open(
          { bytes, format: fileName.toLowerCase().endsWith(".mscx") ? "mscx" : "mscz", name: fileName },
          {
            signal,
            compatibility: "allowUnverified",
            partTransform: (input) =>
              caderninhoPartTransform(effective, (report) => transforms.set(input.part.id, report),
                (part) => choices.find((choice) => choice.ordinal === part.ordinal)?.instrument)(input),
            partLayout: (part) => sheetLayoutFor(resolvePartFormatting(effective, part)),
          },
        );
    try {
      const catalog = reused
        ? reused.catalog
        : await session.prepareParts({ policy: "preserveExistingOrGenerateIfNone", expectedRevision: 0, signal });
      onProgress?.({ step: "parts", done: 0, total: choices.length });
      effective = profileWithChoices(profile, catalog.parts, choices);
      reused?.useProfile(effective);
      const renderer = reused?.renderer ?? library!.renderer;
      const chosen = [...choices]
        .sort((a, b) => a.ordinal - b.ordinal)
        .map((choice) => {
          const part = catalog.parts.find((candidate) => candidate.ordinal === choice.ordinal);
          if (!part) {throw new Error(`Part ${choice.ordinal} is not in the score`);}
          const formatting = resolvePartFormatting(effective, part);
          const { settings } = partSettings(part, choice.instrument);
          const fingered =
            !!settings?.fingering &&
            (formatting.fingering.enabled === "byInstrument" || formatting.fingering.enabled);
          return { part, choice, instrument: pirataInstrument(choice.instrument, fingered) };
        })
        .sort(comparePartsByInstrument);

      const tags = session.importInfo.metaTags;
      const stem = fileName.replace(/\.(mscz|mscx)$/i, "");
      const title = safeFilename((options.metadata ? options.metadata.title : tags.workTitle)?.trim() || stem);
      const kept = (options.conversion?.unmatched ?? []).map((original, index) => ({ id: `kept-${index}`, original }));
      const basenames = buildPartBasenames(title, [
        ...chosen.map(({ part, instrument }) => ({ id: part.id, instrument })),
        ...kept.map(({ id, original }) => ({ id, instrument: original.instrument })),
      ]);
      const fileMap = new Map<string, File>();
      const parts: ParsedPart[] = [];
      const reportParts: PartRenderReport[] = [];
      const metajsonParts: Metajson["parts"] = [];

      for (const [index, { part, choice, instrument }] of chosen.entries()) {
        const name = choice.name?.trim() || part.name;
        onProgress?.({ step: "render", done: index, total: chosen.length, part: name });
        const basename = basenames.get(part.id)!;
        const untouched = options.conversion?.untouched.get(part.ordinal);
        const legacy = options.conversion?.legacyTrumpets.get(part.ordinal);
        const legacyTrumpet = legacy && options.conversion
          ? { origin: options.conversion.origin, svg: legacy.svg, midi: legacy.midi, ...(legacy.playback ? { playback: legacy.playback } : {}) }
          : undefined;
        if (untouched) {
          const copied = await copying(() => keepUntouched(fileMap, basename, untouched, signal));
          parts.push({ name, basename, instrument: untouched.instrument, ...copied.part, ...(legacyTrumpet ? { legacyTrumpet } : {}) });
          metajsonParts.push({ name, instrument: untouched.instrument, ...copied.metajson });
          continue;
        }
        const view = { kind: "part" as const, partId: part.id };
        const { pageCount } = await session.getPages(view, { signal });
        const svg: string[] = [];
        const svgNames: string[] = [];
        let layout: SheetLayoutResult | null = null;
        let warnings: readonly Warning[] = [];
        const stored = manualOffsetsFor(effective, part.ordinal);
        let pendingOffsets = stored ?? [];
        for (let page = 1; page <= pageCount; page++) {
          const rendered = await session.renderPage(view, page, { expectedRevision: catalog.revision, signal });
          const key = `parts/${basename}-${page}.svg`;
          const fileName = `${basename}-${page}.svg`;
          if (!stored && page === 1) {
            const recovered = await recoverManualOffsets(rendered.svg, options.legacyPartPages?.get(part.name), signal);
            if (recovered.length) {
              pendingOffsets = recovered;
              effective = { ...effective, manualOffsets: { ...effective.manualOffsets, [part.ordinal]: recovered } };
            }
          }
          const corrected = applyManualOffsets(rendered.svg, pendingOffsets, pageCount === 1);
          pendingOffsets = corrected.unmatched;
          fileMap.set(key, new File([corrected.svg], fileName, { type: "image/svg+xml" }));
          svg.push(key);
          svgNames.push(fileName);
          layout ??= rendered.layout ?? null;
          if (page === 1) {warnings = rendered.warnings;}
        }
        onProgress?.({ step: "midi", done: index, total: chosen.length, part: name });
        const playback = await session.getPartPlayback?.(part.id, { expectedRevision: catalog.revision, signal });
        // A part filed under another instrument than its staff's plays as that instrument: its MIDI
        // is the playback's, made from the rewritten part MusicXML; the engine's plays the staff's (025).
        const refiled = refiledInstrument(part, choice.instrument) && playback?.midi.length ? playback : null;
        const midi = refiled
          ? { midi: refiled.midi, warnings: [{ code: "MIDI_FROM_PART_MUSICXML", message: "This part's MIDI was made from its MusicXML, filed under the chosen instrument." }] }
          : await session.exportMidi(view, { expectedRevision: catalog.revision, signal });
        fileMap.set(`parts/${basename}.midi`, new File([midi.midi], `${basename}.midi`, { type: "audio/midi" }));
        const uploadedPart: ParsedPart = { name, basename, instrument, svg, midi: `parts/${basename}.midi` };
        uploadedPart.playback = savePlayback(fileMap, basename, playback);
        if (legacyTrumpet) {uploadedPart.legacyTrumpet = legacyTrumpet;}
        parts.push(uploadedPart);
        metajsonParts.push({ name, instrument, svg: svgNames, midi: `${basename}.midi` });
        reportParts.push({
          ordinal: part.ordinal,
          name,
          instrument,
          basename,
          pages: pageCount,
          layout,
          warnings: [...warnings, ...midi.warnings],
          transform: transforms.get(part.id) ?? null,
        });
      }

      for (const { id, original } of kept) {
        const basename = basenames.get(id)!;
        const copied = await copying(() => keepUntouched(fileMap, basename, original, signal));
        parts.push({ name: original.name, basename, instrument: original.instrument, ...copied.part });
        metajsonParts.push({ name: original.name, instrument: original.instrument, ...copied.metajson });
      }
      if (kept.length) {
        const sorted = parts.map((part, index) => ({ part, meta: metajsonParts[index] }))
          .sort((a, b) => comparePartsByInstrument(a.part, b.part));
        parts.splice(0, parts.length, ...sorted.map(({ part }) => part));
        metajsonParts.splice(0, metajsonParts.length, ...sorted.map(({ meta }) => meta));
      }

      if (options.conversion) {
        const original = options.conversion.original;
        fileMap.set("midi", await copying(() => copyAsset(original.midi, `${title}.midi`, signal)));
      } else {
        const scoreMidi = await session.exportMidi({ kind: "score" }, { expectedRevision: catalog.revision, signal });
        fileMap.set("midi", new File([scoreMidi.midi], `${title}.midi`, { type: "audio/midi" }));
      }
      // The full score as MusicXML, with each part filed under another instrument rewritten as it (025).
      const exported = await session.exportMusicXml({ expectedRevision: catalog.revision, signal });
      const refiledXml = correctedMusicXml(exported, chosen.map(({ part, choice }) => ({ partId: part.id, instrument: refiledInstrument(part, choice.instrument) })));
      // Parts added from the host's MusicXML (016) are written in as they were drawn.
      const addedIds = chosen.flatMap(({ part }) => (part.musicXmlPartId === undefined ? [] : [part.musicXmlPartId]));
      const corrected = addedIds.length && options.adaptedMusicXml
        ? withAdaptedParts(refiledXml, options.adaptedMusicXml, undefined, addedIds)
        : refiledXml;
      // Which score parts each uploaded part is drawn from, so a reformat can start from this file.
      const musicXml = withPartMap(corrected, chosen.map(({ part, choice }) => ({
        ordinal: part.ordinal,
        name: choice.name?.trim() || part.name,
        musicXmlParts: part.musicXmlPartId !== undefined
          ? [part.musicXmlPartId]
          : exported.parts.filter((candidate) => candidate.catalogPart?.id === part.id).map((candidate) => candidate.id),
      })));
      fileMap.set("musicxml", new File([musicXml], `${title}.musicxml`, { type: "application/vnd.recordare.musicxml+xml" }));
      // The grid draws the adapted parts sent (016), as the stored MusicXML has them.
      const addedParts = chosen.flatMap(({ part }) => (part.musicXmlPartId === undefined ? [] : [part.id]));
      const arrangementRender = options.conversion ? undefined
        : await session.renderArrangement?.({ ...arrangementOptions(effective, options.arrangementRows ?? choices), addedParts, expectedRevision: catalog.revision, signal });
      let arrangement: ParsedArrangement | undefined;
      const originalArrangement = options.conversion?.original.arrangement;
      if (originalArrangement) {
        const [svg, playback] = await copying(() => Promise.all([
          Promise.all(originalArrangement.svg.map((asset, i) => keepFile(fileMap, asset, `arrangement/arrangement-${i + 1}.svg`, signal))),
          keepPlayback(fileMap, "full", originalArrangement.playback, signal, "arrangement"),
        ]));
        arrangement = { svg, ...(playback ? { playback } : {}) };
      } else if (arrangementRender) {
        const svg = arrangementRender.pages.map((markup, index) => {
          const name = `arrangement-${index + 1}.svg`;
          const key = `arrangement/${name}`;
          fileMap.set(key, new File([markup], name, { type: "image/svg+xml" }));
          return key;
        });
        arrangement = { svg, playback: savePlayback(fileMap, "full", arrangementRender.playback, "arrangement") };
      }
      const archive = fileName.toLowerCase().endsWith(".mscx") ? packageMscx(bytes) : bytes;
      fileMap.set("mscz", new File([archive], `${title}.mscz`, { type: "application/octet-stream" }));
      const source = readMsczIdentityBytes(archive);
      const fields = options.metadata
        ? {
          composer: options.metadata.composer,
          arranger: options.metadata.arranger ?? "",
          previousSource: options.metadata.sub,
          poet: options.metadata.tags.join(", "),
        }
        : metajsonFields(tags);
      const metajson: Metajson = {
        version: METAJSON_VERSION,
        ...(source ? { source } : {}),
        ...fields,
        parts: metajsonParts,
        formatting: effective,
        renderer: { ...renderer, fonts: renderer.fonts.map((font) => ({ ...font })) },
      };
      fileMap.set(
        "metajson",
        new File([JSON.stringify(metajson, null, 2)], `${title}.metajson`, { type: "application/json" }),
      );
      const warnings: AppWarning[] = [];
      onProgress?.({ step: "done", done: chosen.length, total: chosen.length });
      return {
        parsed: {
          title,
          composer: fields.composer,
          arranger: fields.arranger,
          sub: fields.previousSource,
          // As parseUploadedFiles reads the .metajson.
          tags: options.metadata ? [...options.metadata.tags] : fields.poet.split(",").map((tag) => tag.trim()),
          parts,
          ...(arrangement ? { arrangement } : {}),
          fileMap,
          warnings,
          ...(source ? { source } : {}),
        },
        report: { parts: reportParts, profile: effective },
      };
    } finally {
      if (!reused) {await session.dispose();}
    }
  } finally {
    if (owned) {await library!.dispose();}
  }
}
