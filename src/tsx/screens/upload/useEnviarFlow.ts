// The send screen's flow (ticket 012): open the file in the browser-score
// engine, list its parts, render previews with the formatting profile
// (re-rendering only the parts whose settings changed, debounced), then
// render for upload, revalidate and upload. Every engine call takes the
// current AbortSignal; leaving the page disposes the engine.
import type { User } from "firebase/auth";
import { fontFaceCss, loadTextFonts, withTextFonts } from "../../../lib/sharedFonts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormattingProfile, ManualOffset } from "../../../../types/formattingProfile";
import { DEFAULT_FORMATTING_PROFILE } from "../../../../types/formattingProfile";
import type { Part, PartCatalog, PartLabel, ScoreLibrary, ScoreSession } from "../../../lib/browserScore/types";
import { packageMscx, readMsczIdentityBytes, stampMsczIdentityBytes } from "../../../lib/msczIdentity";
import { caderninhoPartTransform } from "../../../lib/scoreRender/partTransform";
import { keyedByOrdinal, libraryOptionsFor, resolvePartFormatting, sheetLayoutFor, type PartRef } from "../../../lib/scoreRender/profile";
import { arrangementOptions, profileWithChoices, renderForUpload } from "../../../lib/scoreRender/renderForUpload";
import { commitUpload, prepareUpload, type UploadContext, type UploadFlowServices } from "../../../lib/uploadFlow";
import {
  MAX_SCORE_BYTES, applySmartFormatting, choicesFrom, initialSmartFormatting, initialState, metadataFromTags, reformatMetadata,
  partLabels, partRows, rowsFromStored, undoSmartFormatting, type EnviarState, type PartRow, type Step, type StoredPart,
} from "./enviarState";
import { zMetajson } from "../../../../types/metajson";
import type { ScoreMetadata } from "../../../../types/docs";
import { applyManualOffsets, manualOffsetsFor, moveMarking, readManualOffsets, recoverManualOffsets, type MarkingMove } from "../../../lib/scoreRender/collisionSvg";
import type { Instrument } from "../../../../types/instrument";
import type { RunSmartFormatting, SmartFormattingTarget } from "../../../lib/smartFormatting/types";
import { readPartMap, type PartMap } from "../../../lib/scoreRender/musicXmlPartMap";
import { adaptLowBrass } from "../../../lib/scoreRender/lowBrassAdaptation";
import type { PartInstrument } from "../../../lib/browserScore/types";
import { LOW_BRASS_LABELS, LOW_BRASS_TARGETS, effectiveLowBrass, lowBrassOffer, withAdaptedRows, type LowBrassChoice, type LowBrassTarget } from "./lowBrassState";

export { initialState, MAX_SCORE_BYTES, type EnviarState } from "./enviarState";
export type { Preview, Status } from "./enviarState";

export type EnviarDeps = {
  context: UploadContext;
  user: User | null;
  services: UploadFlowServices & Pick<typeof import("../../../lib/db"), "getScoreRevision">;
  loadLibrary: (options: ReturnType<typeof libraryOptionsFor> & { signal: AbortSignal; partPlayback: boolean }) => Promise<ScoreLibrary>;
  upload: Parameters<typeof commitUpload>[4]["upload"];
  /**
   * Smart formatting (041), only with its flag on: loads the engine (a lazy chunk) when the user
   * confirms the dialog. Left out, nothing of it is offered or loaded.
   */
  smartFormatting?: { load: () => Promise<RunSmartFormatting> };
  /** Tuba adaptation (016), only with its flag on. */
  lowBrass?: boolean;
};

/** How an adapted part is listed: the MuseScore instrument its settings (fingerings, tuba notation) come from. */
const ADAPTED_INSTRUMENT: Readonly<Record<LowBrassTarget, PartInstrument>> = {
  bombardino: { id: "euphonium", soundId: "brass.euphonium", longName: "Bombardino", shortName: "Bomb." },
  "tuba eb": { id: "eb-tuba", soundId: "brass.tuba", longName: "Tuba em E♭", shortName: "Tba. E♭" },
};
type AdaptedSpec = { musicXmlPartId: string; name: string; instruments: PartInstrument[]; target: LowBrassTarget; moved: number };
const ADAPTATION_FAILED = "Não foi possível adaptar a tuba. As outras partes podem ser enviadas.";


const RERENDER_DELAY_MS = 400;

let textFontCssCache: Promise<string> | null = null;
/** The shared text fonts as @font-face CSS, loaded once; empty if they can't be loaded. */
const textFontCss = () => (textFontCssCache ??= loadTextFonts().then(fontFaceCss).catch(() => ""));

const message = (error: unknown) => {
  if (error && typeof error === "object" && "name" in error && (error as { name: string }).name === "AbortError") {return null;}
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code: string }).code;
    if (code === "ABORTED" || code === "DISPOSED") {return null;}
    if (code === "RESOURCE_LIMIT") {return "O arquivo é grande demais para abrir no navegador (máximo de 32 MB).";}
    if (code === "INVALID_INPUT" || code === "UNSUPPORTED_FORMAT") {return "Não foi possível ler este arquivo. Envie o .mscz salvo no MuseScore.";}
    if (code === "ASSET_LOAD_FAILED" || code === "ASSET_MISMATCH") {return "Não foi possível carregar o motor de partituras. Recarregue a página e tente de novo.";}
    if (code === "ENGINE_FATAL") {return "O motor de partituras parou. Recarregue a página e tente de novo.";}
    // A part that cannot be drawn (e.g. not matched to the full score) blocks only itself (022).
    if (code === "UNSUPPORTED_CAPABILITY") {return "Não foi possível desenhar esta parte. Desmarque-a em Partes para enviar as outras.";}
  }
  return error instanceof Error ? error.message : String(error);
};

/** What a part's pages depend on: its resolved settings and the instrument it is filed under. */
const pageSignature = (profile: FormattingProfile, part: PartRef, instrument: Instrument | undefined) =>
  JSON.stringify([instrument ?? null, resolvePartFormatting(profile, part)]);

export function useEnviarFlow(deps: EnviarDeps) {
  const [state, setState] = useState<EnviarState>(initialState);
  const library = useRef<ScoreLibrary | null>(null);
  const session = useRef<ScoreSession | null>(null);
  const parts = useRef<readonly Part[]>([]);
  const catalogRef = useRef<PartCatalog | null>(null);
  /** The .mscz (or .mscx) that is uploaded, and opened unless a reformat starts from MusicXML. */
  const bytes = useRef<Uint8Array | null>(null);
  /** A reformat's stored MusicXML and part map, opened instead of the .mscz while its parts line up. */
  const musicXmlSource = useRef<{ bytes: Uint8Array; map: PartMap } | null>(null);
  /** The adapted parts (016) and the MusicXML they are drawn from; added again when the session reopens. */
  const adapted = useRef<{ musicXml: string; parts: AdaptedSpec[] } | null>(null);
  const [lowBrassStatus, setLowBrassStatus] = useState<{ working: boolean; error: string | null }>({ working: false, error: null });
  const midiUrls = useRef(new Map<number, string>());
  const controller = useRef(new AbortController());
  const adjustedOnImport = useRef(false);
  const smartController = useRef<AbortController | null>(null);
  const effective = useRef<FormattingProfile>(DEFAULT_FORMATTING_PROFILE);
  const rendered = useRef(new Map<number, string>());
  const legacyPartPages = useRef<ReadonlyMap<string, string>>(new Map());
  const recoveredOffsets = useRef(new Map<number, ManualOffset[]>());
  const depsRef = useRef(deps);
  depsRef.current = deps;
  // The instrument each part is filed under: it, not the file's instrument, drives the formatting.
  const instruments = useRef(new Map<number, Instrument>());
  instruments.current = new Map(choicesFrom(state.rows).map((choice) => [choice.ordinal, choice.instrument]));

  const update = useCallback((change: Partial<EnviarState> | ((state: EnviarState) => Partial<EnviarState>)) =>
    setState((current) => ({ ...current, ...(typeof change === "function" ? change(current) : change) })), []);
  const fail = useCallback((error: unknown) => {
    const text = message(error);
    if (text) {update({ status: { kind: "error", message: text } });}
  }, [update]);

  const closeSession = useCallback(async () => {
    const open = session.current;
    session.current = null;
    catalogRef.current = null;
    rendered.current.clear();
    await open?.dispose().catch(() => undefined);
  }, []);

  /** Opens the score; `fromMusicXml` says the parts came from a reformat's stored MusicXML. */
  const openSession = useCallback(async (fileName: string, signal: AbortSignal): Promise<{ session: ScoreSession; catalog: PartCatalog; fromMusicXml: boolean }> => {
    const musicXml = musicXmlSource.current;
    let linedUp = true;
    let open: ScoreSession | null = null;
    try {
      open = await library.current!.open(
        musicXml
          ? { bytes: musicXml.bytes, format: "musicxml", name: fileName.replace(/\.(mscz|mscx)$/i, ".musicxml") }
          : { bytes: bytes.current!, format: fileName.toLowerCase().endsWith(".mscx") ? "mscx" : "mscz", name: fileName },
        {
          signal,
          compatibility: "allowUnverified",
          partTransform: (input) => caderninhoPartTransform(effective.current, undefined, (part) => instruments.current.get(part.ordinal))(input),
          partLayout: (part) => sheetLayoutFor(resolvePartFormatting(effective.current, part)),
          // Parts generated from the MusicXML take the stored names and ordinals.
          ...(musicXml ? { relabelParts: (listed: readonly PartLabel[]) => {
            const labels = partLabels(listed, musicXml.map);
            linedUp = !!labels;
            return labels ?? listed;
          } } : {}),
        },
      );
      if (signal.aborted) {
        await open.dispose();
        signal.throwIfAborted();
      }
      session.current = open;
      const catalog = await open.prepareParts({ policy: "preserveExistingOrGenerateIfNone", expectedRevision: 0, signal });
      signal.throwIfAborted();
      if (!musicXml || linedUp) {
        // Only the parts the revision had are offered.
        const offered = musicXml
          ? { ...catalog, parts: catalog.parts.filter((part) => musicXml.map.parts.some(({ ordinal }) => ordinal === part.ordinal)) }
          : catalog;
        let listed = offered;
        const added = adapted.current;
        if (added && open.addMusicXmlParts) {
          const withAdded = await open.addMusicXmlParts({ musicXml: added.musicXml, parts: added.parts.map(({ musicXmlPartId, name, instruments }) => ({ musicXmlPartId, name, instruments })) }, { signal });
          listed = { ...offered, revision: withAdded.revision, parts: [...offered.parts, ...withAdded.parts.filter((part) => part.musicXmlPartId !== undefined)] };
        }
        parts.current = listed.parts;
        catalogRef.current = listed;
        return { session: open, catalog: listed, fromMusicXml: !!musicXml };
      }
    } catch (error) {
      if (!musicXml || signal.aborted) {throw error;}
    }
    // The MusicXML could not be opened or its parts don't line up: start from the .mscz.
    musicXmlSource.current = null;
    if (session.current === open) {session.current = null;}
    await open?.dispose().catch(() => undefined);
    return openSession(fileName, signal);
  }, []);

  const clearMidi = useCallback(() => {
    for (const url of midiUrls.current.values()) {URL.revokeObjectURL(url);}
    midiUrls.current.clear();
  }, []);

  // Leaving the page cancels whatever runs and frees the engine.
  useEffect(() => () => {
    controller.current.abort();
    smartController.current?.abort();
    void session.current?.dispose().catch(() => undefined);
    void library.current?.dispose().catch(() => undefined);
    clearMidi();
  }, [clearMidi]);

  /** Opens score bytes in the engine and lists its parts; `stored` restores a reformatted revision's choices. */
  const openBytes = useCallback(async (
    read: (signal: AbortSignal) => Promise<Uint8Array>,
    fileName: string,
    stored?: { profile: FormattingProfile; parts: readonly StoredPart[]; metadata: ScoreMetadata; partPages: ReadonlyMap<string, string> },
    musicXml?: { bytes: Uint8Array; map: PartMap },
  ) => {
    controller.current.abort();
    controller.current = new AbortController();
    const signal = controller.current.signal;
    clearMidi();
    legacyPartPages.current = stored?.partPages ?? new Map();
    musicXmlSource.current = musicXml ?? null;
    adapted.current = null;
    setLowBrassStatus({ working: false, error: null });
    recoveredOffsets.current.clear();
    update({ fileName, midi: {}, previews: {}, collisions: {}, status: { kind: "opening" } });
    await closeSession();
    try {
      const fileBytes = await read(signal);
      signal.throwIfAborted();
      if (fileBytes.length > MAX_SCORE_BYTES) {throw new Error("O arquivo passa de 32 MB, o limite para abrir no navegador.");}
      bytes.current = fileBytes;
      if (!library.current) {
        update({ fileName, status: { kind: "loading-engine" } });
        const loaded = await depsRef.current.loadLibrary({ ...libraryOptionsFor(DEFAULT_FORMATTING_PROFILE), signal, partPlayback: true });
        if (signal.aborted) {
          await loaded.dispose();
          signal.throwIfAborted();
        }
        library.current = loaded;
      }
      update({ fileName, status: { kind: "opening" } });
      const { session: open, catalog, fromMusicXml } = await openSession(fileName, signal);
      const tags = open.importInfo.metaTags;
      const rows = partRows(catalog.parts);
      update({
        // A reformat's data is the stored revision's. Its parts are too when they come from the
        // MusicXML, and it opens on the formatting; from the .mscz it opens on the parts to remap.
        step: depsRef.current.context.mode === "reformat" && fromMusicXml ? "formatacao" : "partes",
        partsFromRevision: depsRef.current.context.mode === "reformat" && fromMusicXml,
        status: { kind: "idle" },
        metadata: stored?.metadata ?? metadataFromTags(tags, fileName),
        rows: stored ? rowsFromStored(rows, stored.parts, stored.profile) : rows,
        // Part settings stored by name move to each part's ordinal (023).
        profile: stored ? keyedByOrdinal(stored.profile, catalog.parts) : DEFAULT_FORMATTING_PROFILE,
        previews: {},
        target: null,
        checks: null,
        result: null,
        lowBrass: { source: null, targets: [] },
      });
    } catch (error) {
      if (!signal.aborted) {fail(error);}
    }
  }, [clearMidi, closeSession, fail, openSession, update]);

  /**
   * Makes the adapted parts the choice asks for (016) and lists them in the session and the rows:
   * each target is adapted from the source tuba part of the session's full-score MusicXML.
   * No targets removes them. A failure leaves the score without adapted parts.
   */
  const adaptTuba = useCallback(async (choice: LowBrassChoice) => {
    const open = session.current;
    const catalog = catalogRef.current;
    update({ lowBrass: choice });
    if (!open?.addMusicXmlParts || !catalog) {return;}
    const signal = controller.current.signal;
    const engineParts = catalog.parts.filter((part) => part.musicXmlPartId === undefined);
    const list = async (musicXml: string, specs: AdaptedSpec[]) => {
      const listed = await open.addMusicXmlParts!({ musicXml, parts: specs.map(({ musicXmlPartId, name, instruments }) => ({ musicXmlPartId, name, instruments })) }, { signal });
      if (signal.aborted || session.current !== open) {return;}
      const added = listed.parts.filter((part) => part.musicXmlPartId !== undefined);
      adapted.current = specs.length ? { musicXml, parts: specs } : null;
      parts.current = [...engineParts, ...added];
      catalogRef.current = { ...catalog, revision: listed.revision, parts: parts.current };
      for (const part of added) {rendered.current.delete(part.ordinal);}
      update((current) => ({
        rows: withAdaptedRows(current.rows, added.flatMap((part) => {
          const spec = specs.find(({ musicXmlPartId }) => musicXmlPartId === part.musicXmlPartId);
          return spec ? [{ ordinal: part.ordinal, target: spec.target, moved: spec.moved }] : [];
        })),
      }));
    };
    setLowBrassStatus({ working: true, error: null });
    try {
      const source = engineParts.find((part) => part.ordinal === choice.source);
      const targets = LOW_BRASS_TARGETS.filter((target) => choice.targets.includes(target));
      const specs: AdaptedSpec[] = [];
      let musicXml = "";
      if (source && targets.length) {
        const exported = await open.exportMusicXml({ expectedRevision: catalog.revision, signal });
        const sourceId = exported.parts.find((part) => part.catalogPart?.id === source.id)?.id;
        if (!sourceId) {throw new Error("The tuba part is not in the full-score MusicXML.");}
        musicXml = exported.musicXml;
        for (const target of targets) {
          const result = adaptLowBrass(musicXml, sourceId, target);
          musicXml = result.musicXml;
          specs.push({ musicXmlPartId: result.partId, name: LOW_BRASS_LABELS[target], instruments: [{ ...ADAPTED_INSTRUMENT[target] }], target, moved: result.report.moved });
        }
      }
      await list(musicXml, specs);
      if (!signal.aborted) {setLowBrassStatus({ working: false, error: null });}
    } catch (error) {
      if (signal.aborted || message(error) === null) {return;}
      console.error("Tuba adaptation failed", error);
      update({ lowBrass: { source: choice.source, targets: [] } });
      await list("", []).catch(() => undefined);
      setLowBrassStatus({ working: false, error: ADAPTATION_FAILED });
    }
  }, [update]);

  // Reformat (ticket 013): load the base revision's .mscz and the profile it was rendered with.
  // Revisions from before the browser upload have no profile and open with the default one.
  const reformatLoaded = useRef(false);
  useEffect(() => {
    const { context, services } = depsRef.current;
    if (context.mode !== "reformat" || !context.scoreId || !context.baseRevisionId || reformatLoaded.current) {return;}
    reformatLoaded.current = true;
    void (async () => {
      try {
        update({ status: { kind: "opening" } });
        const [score, revision] = await Promise.all([
          services.getScore(context.scoreId!),
          services.getScoreRevision(context.scoreId!, context.baseRevisionId!),
        ]);
        if (!revision?.mscz.url) {throw new Error("Não foi possível encontrar esta versão da partitura.");}
        const metajson = revision.metajson.url
          ? zMetajson.safeParse(await fetch(revision.metajson.url).then((response) => (response.ok ? response.json() : null)).catch(() => null))
          : null;
        const manifest = metajson?.success ? metajson.data : null;
        const metadata = reformatMetadata(score, revision.metadata, context.scoreId!);
        // Start from the stored full-score MusicXML when it says which parts were uploaded;
        // revisions stored before that (or without MusicXML) start from their .mscz.
        const musicXmlText = revision.musicxml?.url
          ? await fetch(revision.musicxml.url).then((response) => (response.ok ? response.text() : null)).catch(() => null)
          : null;
        const map = musicXmlText ? readPartMap(musicXmlText) : null;
        await openBytes(
          (signal) => fetch(revision.mscz.url, { signal }).then(async (response) => {
            if (!response.ok) {throw new Error("Não foi possível baixar o arquivo desta versão.");}
            return new Uint8Array(await response.arrayBuffer());
          }),
          `${metadata.title}.mscz`,
          {
            profile: manifest?.formatting ?? DEFAULT_FORMATTING_PROFILE,
            parts: manifest?.parts ?? [],
            partPages: new Map(revision.parts.flatMap((part) =>
              part.svg[0]?.url && revision.parts.filter(({ name }) => name === part.name).length === 1
                ? [[part.name, part.svg[0].url] as const] : [],
            )),
            metadata,
          },
          map ? { bytes: new TextEncoder().encode(musicXmlText!), map } : undefined,
        );
      } catch (error) {
        fail(error);
      }
    })();
  }, [fail, openBytes, update]);

  const chooseFile = useCallback(async (file: File) => {
    if (file.size > MAX_SCORE_BYTES) {
      update({ status: { kind: "error", message: "O arquivo passa de 32 MB, o limite para abrir no navegador." } });
      return;
    }
    if (!/\.(mscz|mscx)$/i.test(file.name)) {
      update({ status: { kind: "error", message: "Envie um arquivo .mscz (ou .mscx) salvo no MuseScore." } });
      return;
    }
    // A new file gets its own automatic run, report and undo.
    smartController.current?.abort();
    smartController.current = null;
    adjustedOnImport.current = false;
    update({ smartFormatting: initialSmartFormatting() });
    await openBytes(() => file.arrayBuffer().then((buffer) => new Uint8Array(buffer)), file.name);
  }, [openBytes, update]);

  // Previews: re-render the included parts whose resolved settings changed, after a pause.
  const signatures = useMemo(() => {
    const choices = choicesFrom(state.rows);
    const profile = profileWithChoices(state.profile, parts.current, choices);
    return {
      profile,
      parts: Object.fromEntries(choices.map((choice) => {
        const part = parts.current.find((candidate) => candidate.ordinal === choice.ordinal);
        return [choice.ordinal, part ? pageSignature(profile, part, choice.instrument) : ""];
      })),
    };
  }, [state.profile, state.rows]);

  const adjusting = state.status.kind === "smart-formatting";
  useEffect(() => {
    if (state.step !== "formatacao" || !session.current || adjusting) {return;}
    const open = session.current;
    const stale = Object.entries(signatures.parts).filter(([ordinal, signature]) => rendered.current.get(Number(ordinal)) !== signature);
    const pending = new Set(stale.map(([ordinal]) => Number(ordinal)));
    update((current) => ({
      previews: Object.fromEntries(Object.keys(signatures.parts).map((key) => {
        const ordinal = Number(key);
        const previous = current.previews[ordinal];
        return [ordinal, {
          ...previous,
          ordinal,
          svg: previous?.svg ?? null,
          pages: previous?.pages ?? 0,
          layout: previous?.layout ?? null,
          automaticFingeringSize: previous?.automaticFingeringSize,
          warnings: previous?.warnings ?? [],
          rendering: pending.has(ordinal),
        }];
      })),
    }));
    if (!stale.length) {return;}
    const signal = controller.current.signal;
    let superseded = false;
    const timer = setTimeout(() => {
      void (async () => {
        effective.current = signatures.profile;
        for (const [key, signature] of stale) {
          const ordinal = Number(key);
          const part = parts.current.find((candidate) => candidate.ordinal === ordinal);
          // A newer change or a cancel supersedes this pass.
          if (!part || signal.aborted || session.current !== open || superseded) {return;}
          try {
            open.invalidate({ kind: "part", partId: part.id });
            const view = { kind: "part" as const, partId: part.id };
            const { revision, pageCount } = await open.getPages(view, { signal });
            const page = await open.renderPage(view, 1, { expectedRevision: revision, signal });
            const storedOffsets = manualOffsetsFor(signatures.profile, ordinal) ?? recoveredOffsets.current.get(ordinal);
            const offsets = storedOffsets ?? await recoverManualOffsets(page.svg, legacyPartPages.current.get(part.name), signal);
            const corrected = applyManualOffsets(page.svg, offsets, pageCount === 1);
            // Pages name their shared text fonts; a preview shown as an image needs them embedded (014).
            const fontCss = page.portability === "shared-fonts" ? await textFontCss() : "";
            const svg = fontCss ? withTextFonts(page.svg, fontCss) : page.svg;
            if (signal.aborted || session.current !== open || superseded) {return;}
            if (!storedOffsets && offsets.length) {recoveredOffsets.current.set(ordinal, offsets);}
            rendered.current.set(ordinal, signature);
            const automaticFingeringSize = resolvePartFormatting(signatures.profile, part).fingering.size === "auto"
              ? page.layout?.fingeringScale
              : undefined;
            update((current) => {
              const collisions = { ...current.collisions };
              const draft = collisions[ordinal];
              if (draft?.original !== page.svg || draft.signature !== signature) {
                if (corrected.svg !== page.svg) {
                  collisions[ordinal] = { original: page.svg, signature, history: [corrected.svg] };
                } else {
                  delete collisions[ordinal];
                }
              }
              const warnings = corrected.unmatched.length
                ? [...page.warnings, { code: "MANUAL_OFFSETS_UNMATCHED", message: "Manual offsets could not be matched to this page." }]
                : page.warnings;
              return { collisions, previews: { ...current.previews, [ordinal]: {
                ordinal, svg, pageSvg: page.svg, fontCss, signature, pages: pageCount,
                layout: page.layout ?? null, automaticFingeringSize, warnings, rendering: false,
              } } };
            });
          } catch (error) {
            const text = message(error);
            if (text && !signal.aborted && !superseded) {update((current) => ({ previews: { ...current.previews, [ordinal]: { ...current.previews[ordinal], ordinal, rendering: false, error: text } } }));}
          }
        }
      })();
    }, RERENDER_DELAY_MS);
    return () => {
      clearTimeout(timer);
      superseded = true;
    };
  }, [adjusting, signatures, state.step, update]);

  /** Lays parts out with `profile` in the open session, invalidating the parts whose pages it changes. */
  const layoutWith = useCallback((open: ScoreSession, profile: FormattingProfile) => {
    const previous = effective.current;
    effective.current = profile;
    for (const part of catalogRef.current?.parts ?? []) {
      const instrument = instruments.current.get(part.ordinal);
      if (pageSignature(previous, part, instrument) !== pageSignature(profile, part, instrument)) {
        open.invalidate({ kind: "part", partId: part.id });
        rendered.current.delete(part.ordinal);
      }
    }
  }, []);

  const goTo = useCallback(async (step: Step) => {
    const signal = controller.current.signal;
    if (step === "formatacao" && !session.current && bytes.current) {
      try {
        update({ status: { kind: "opening" } });
        await openSession(state.fileName ?? "partitura.mscz", signal);
        update({ status: { kind: "idle" } });
      } catch (error) {
        if (!signal.aborted) {fail(error);}
        return;
      }
    }
    if (signal.aborted) {return;}
    if (step === "enviar") {
      const { context, user, services } = depsRef.current;
      if (!user) {
        update({ step, status: { kind: "error", message: "Entre na sua conta para enviar partituras." } });
        return;
      }
      update({ step, status: { kind: "preparing" }, target: null, checks: null });
      try {
        const archive = bytes.current && state.fileName?.toLowerCase().endsWith(".mscx")
          ? packageMscx(bytes.current)
          : bytes.current;
        const source = archive ? readMsczIdentityBytes(archive) : null;
        const prepared = await prepareUpload(context, { title: state.metadata.title, ...(source ? { source } : {}) }, user.uid, services);
        if (signal.aborted) {return;}
        if (!prepared.ok) {
          update({ status: { kind: "error", message: prepared.reason } });
          return;
        }
        update({ status: { kind: "idle" }, target: prepared.target, checks: prepared.checks });
      } catch (error) {
        if (!signal.aborted) {fail(error);}
      }
      return;
    }
    update({ step, status: { kind: "idle" } });
  }, [fail, openSession, state.fileName, state.metadata.title, update]);

  const send = useCallback(async () => {
    const { context, user, services, upload } = depsRef.current;
    if (!user || !state.target || !bytes.current || !library.current) {return;}
    const signal = controller.current.signal;
    update({ status: { kind: "rendering" } });
    try {
      // Reuse the preview session: pages already drawn with the final settings are not drawn again.
      const fileName = state.fileName ?? "partitura.mscz";
      if (!session.current || !catalogRef.current) {await openSession(fileName, signal);}
      const open = session.current!;
      const profile = recoveredOffsets.current.size ? {
        ...state.profile,
        manualOffsets: { ...Object.fromEntries(recoveredOffsets.current), ...state.profile.manualOffsets },
      } : state.profile;
      const { parsed } = await renderForUpload(bytes.current, fileName, profile, choicesFrom(state.rows), {
        signal,
        metadata: state.metadata,
        arrangementRows: state.rows,
        legacyPartPages: legacyPartPages.current,
        ...(adapted.current ? { adaptedMusicXml: adapted.current.musicXml } : {}),
        openSession: {
          session: open,
          catalog: catalogRef.current!,
          renderer: library.current.renderer,
          useProfile: (profile) => layoutWith(open, profile),
        },
        onProgress: (progress) => {if (!signal.aborted) {update({ status: { kind: "rendering", progress } });}},
      });
      signal.throwIfAborted();
      update({ status: { kind: "uploading" } });
      const result = await commitUpload(context, parsed, state.target, user, {
        services,
        upload,
        signal,
        onProgress: (progress) => {if (!signal.aborted) {update({ status: { kind: "uploading", progress } });}},
        stampMscz: async (file, identity) => new File([stampMsczIdentityBytes(new Uint8Array(await file.arrayBuffer()), identity)], file.name, { type: file.type }),
      });
      if (signal.aborted) {return;}
      if (!result.ok) {
        update({ status: { kind: "error", message: result.reason } });
        return;
      }
      update({ step: "feito", status: { kind: "idle" }, result: { identity: result.identity, target: result.target, repin: result.repin } });
    } catch (error) {
      if (!signal.aborted) {fail(error);}
    }
  }, [fail, layoutWith, openSession, state.fileName, state.metadata, state.profile, state.rows, state.target, update]);

  const previewArrangement = useCallback(async (signal: AbortSignal) => {
    const open = session.current;
    const catalog = catalogRef.current;
    if (!open || !catalog) {throw new Error("Abra a partitura para visualizar o arranjo.");}
    const { pages, staffSpaceMm } = await open.renderArrangement({
      ...arrangementOptions({
        arrangementMarginMm: state.profile.arrangementMarginMm,
        arrangementStaffSizeMm: state.profile.arrangementStaffSizeMm,
        arrangementStaffSpacing: state.profile.arrangementStaffSpacing,
      }, state.rows),
      // The adapted parts that will be sent (016).
      addedParts: parts.current.filter((part) => part.musicXmlPartId !== undefined &&
        state.rows.some((row) => row.ordinal === part.ordinal && row.include)).map((part) => part.id),
      expectedRevision: catalog.revision,
      signal,
    });
    const css = await textFontCss();
    signal.throwIfAborted();
    return { svg: css ? withTextFonts(pages[0], css) : pages[0], staffSpaceMm };
  }, [state.profile.arrangementMarginMm, state.profile.arrangementStaffSizeMm, state.profile.arrangementStaffSpacing, state.rows]);

  const listen = useCallback(async (ordinal: number) => {
    const open = session.current;
    const part = parts.current.find((candidate) => candidate.ordinal === ordinal);
    const preview = state.previews[ordinal];
    if (!open || !part || !preview?.pageSvg || preview.rendering || preview.error ||
        preview.signature !== signatures.parts[ordinal]) {return;}
    if (state.midi[ordinal]?.pageSvg === preview.pageSvg) {return;}
    const pageSvg = preview.pageSvg;
    const signal = controller.current.signal;
    try {
      const { revision } = await open.getPages({ kind: "part", partId: part.id }, { signal });
      const playback = await open.getPartPlayback(part.id, { expectedRevision: revision, signal });
      const midi = playback ?? await open.exportMidi({ kind: "part", partId: part.id }, { expectedRevision: revision, signal });
      if (signal.aborted || session.current !== open) {return;}
      const url = URL.createObjectURL(new Blob([midi.midi], { type: "audio/midi" }));
      const previous = midiUrls.current.get(ordinal);
      if (previous) {URL.revokeObjectURL(previous);}
      midiUrls.current.set(ordinal, url);
      update((current) => ({
        midi: { ...current.midi, [ordinal]: { url, pageSvg, frames: playback?.frames ?? [] } },
      }));
    } catch (error) {
      if (!signal.aborted) {fail(error);}
    }
  }, [fail, signatures.parts, state.midi, state.previews, update]);

  /**
   * Runs smart formatting on the given parts and applies the result to the draft, with an undo
   * snapshot. Cancelling (or a failure) leaves the draft as it was.
   */
  const runSmartFormatting = useCallback(async (ordinals: readonly number[]) => {
    const smart = depsRef.current.smartFormatting;
    const open = session.current;
    const targets = choicesFrom(state.rows).flatMap((choice): SmartFormattingTarget[] => {
      const part = parts.current.find((candidate) => candidate.ordinal === choice.ordinal);
      return part && ordinals.includes(choice.ordinal) ? [{ part, instrument: choice.instrument }] : [];
    });
    if (!smart || !open || !targets.length) {return;}
    smartController.current?.abort();
    const run = new AbortController();
    smartController.current = run;
    const { signal } = run;
    const draft = signatures.profile;
    // The sizing search measures without changing the session's profile; only an engine step that
    // lays parts out with another profile (useProfile) needs the draft restored afterwards.
    let replaced = false;
    update({ status: { kind: "smart-formatting", progress: { done: 0, total: targets.length, part: targets[0].part.name } } });
    try {
      const engine = await smart.load();
      signal.throwIfAborted();
      const result = await engine(open, targets, draft, {
        signal,
        onProgress: (progress) => {if (!signal.aborted) {update({ status: { kind: "smart-formatting", progress } });}},
        useProfile: (profile) => {
          replaced = true;
          layoutWith(open, profile);
        },
      });
      signal.throwIfAborted();
      // Pages whose marking moves changed are drawn again, so the 021 draft is rebuilt from the new offsets.
      for (const part of result.parts) {if (part.pages.length) {rendered.current.delete(part.ordinal);}}
      setState((current) => ({ ...current, ...applySmartFormatting(current, result), status: { kind: "idle" } }));
    } catch (error) {
      if (!signal.aborted) {fail(error);}
    } finally {
      if (replaced && session.current === open) {layoutWith(open, draft);}
      if (smartController.current === run) {smartController.current = null;}
    }
  }, [fail, layoutWith, signatures.profile, state.rows, update]);

  useEffect(() => {
    if (state.step !== "formatacao" || state.status.kind !== "idle" || adjustedOnImport.current ||
        !deps.smartFormatting || deps.context.mode === "reformat" || !session.current) {return;}
    const ordinals = choicesFrom(state.rows).map(({ ordinal }) => ordinal);
    if (!ordinals.length) {return;}
    adjustedOnImport.current = true;
    void runSmartFormatting(ordinals);
  }, [deps.context.mode, deps.smartFormatting, runSmartFormatting, state.rows, state.status.kind, state.step]);

  const cancel = useCallback(() => {
    // Cancelling smart formatting stops only it: the previews and the draft stay as they are.
    if (smartController.current) {
      smartController.current.abort();
      smartController.current = null;
      update({ status: { kind: "idle" } });
      return;
    }
    controller.current.abort();
    controller.current = new AbortController();
    rendered.current.clear();
    update((current) => ({
      status: { kind: "idle" },
      previews: Object.fromEntries(Object.entries(current.previews).map(([key, preview]) => [key, { ...preview, rendering: false }])),
    }));
  }, [update]);

  const changeFormatting = (rows: PartRow[], profile: FormattingProfile) => {
    if (smartController.current) {return false;}
    const choices = choicesFrom(rows);
    const nextProfile = profileWithChoices(profile, parts.current, choices);
    const nextCollisions = Object.fromEntries(choices.flatMap((choice) => {
      const draft = state.collisions[choice.ordinal];
      const part = parts.current.find((candidate) => candidate.ordinal === choice.ordinal);
      return draft && part && draft.signature === pageSignature(nextProfile, part, choice.instrument)
        ? [[choice.ordinal, draft] as const] : [];
    }));
    update({ rows, profile, collisions: nextCollisions });
    return true;
  };

  const editCollision = (ordinal: number, action: MarkingMove | "undo" | "reset") => {
    if (smartController.current) {return;}
    update((current) => {
      const preview = current.previews[ordinal];
      if (!preview?.pageSvg || !preview.signature || preview.rendering || preview.error ||
          preview.signature !== signatures.parts[ordinal]) {return {};}
      const existing = current.collisions[ordinal];
      const draft = existing?.original === preview.pageSvg && existing.signature === preview.signature
        ? existing : { original: preview.pageSvg, signature: preview.signature, history: [] };
      let history: readonly string[] = [];
      if (action === "undo") {history = draft.history.slice(0, -1);}
      else if (action !== "reset") {
        const svg = moveMarking(draft.history.at(-1) ?? draft.original, action);
        if (!svg) {return {};}
        history = [...draft.history, svg];
      }
      const collisions = { ...current.collisions };
      if (history.length) {collisions[ordinal] = { ...draft, history };}
      else {delete collisions[ordinal];}
      const saved = manualOffsetsFor(current.profile, ordinal) ?? recoveredOffsets.current.get(ordinal) ?? [];
      const unmatched = action === "reset" ? [] : applyManualOffsets(preview.pageSvg, saved, preview.pages === 1).unmatched;
      const offsets = history.length ? readManualOffsets(preview.pageSvg, history[history.length - 1]) : [];
      return {
        collisions,
        profile: { ...current.profile, manualOffsets: { ...current.profile.manualOffsets, [ordinal]: [...offsets, ...unmatched] } },
        previews: { ...current.previews, [ordinal]: {
          ...preview, warnings: action === "reset" ? preview.warnings.filter(({ code }) => code !== "MANUAL_OFFSETS_UNMATCHED") : preview.warnings,
        } },
      };
    });
  };

  return {
    state,
    chooseFile,
    goTo,
    send,
    cancel,
    listen,
    previewArrangement,
    setRows: (rows: PartRow[], profile = state.profile) => changeFormatting(rows, profile),
    setProfile: (profile: FormattingProfile) => changeFormatting(state.rows, profile),
    editCollision,
    setMetadata: (metadata: ScoreMetadata) => update({ metadata }),
    setEditing: (editing: number | null) => update({ editing }),
    dismissError: () => update({ status: { kind: "idle" } }),
    smartFormatting: deps.smartFormatting ? {
      onRun: (ordinals: readonly number[]) => void runSmartFormatting(ordinals),
      onUndo: () => {
        if (!smartController.current) {update(undoSmartFormatting);}
      },
      onCloseNotice: () => update((current) => ({ smartFormatting: { ...current.smartFormatting, notice: null } })),
    } : undefined,
    lowBrass: deps.lowBrass ? {
      offer: lowBrassOffer(state.rows, parts.current),
      working: lowBrassStatus.working,
      error: lowBrassStatus.error,
      onChange: (choice: LowBrassChoice) => {
        if (smartController.current || lowBrassStatus.working) {return;}
        void adaptTuba(effectiveLowBrass(choice, lowBrassOffer(state.rows, parts.current)));
      },
    } : undefined,
    reset: () => {
      adjustedOnImport.current = false;
      adapted.current = null;
      controller.current.abort();
      smartController.current?.abort();
      smartController.current = null;
      controller.current = new AbortController();
      void closeSession();
      clearMidi();
      bytes.current = null;
      musicXmlSource.current = null;
      parts.current = [];
      setState(initialState());
    },
  };
}
