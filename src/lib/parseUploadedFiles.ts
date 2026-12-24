import z from "zod";
import type { Instrument } from "../../types/instrument";
import {
  zMetajson,
  type Metajson,
  type ScoreIdentity,
} from "../../types/metajson";
import type { Warning } from "../result";
import type { PartData, PositionConversion, StorageFile } from "../../types/docs";
import { detectNotations } from "./fingeringNotation";

export type ParsedPlayback = { midi: string; timing: string };
export type ParsedArrangement = { svg: string[]; playback?: ParsedPlayback };

export interface ParsedPart {
  /** Display name. Authored in MuseScore; arbitrary. */
  name: string;
  /**
   * File stem. Keys `fileMap` and, downstream, Storage paths — so it must stay
   * filesystem-safe even when `name` is not.
   */
  basename: string;
  instrument: Instrument;
  svg: string[];
  midi: string;
  playback?: ParsedPlayback;
  fingeringNotation?: PartData["fingeringNotation"];
  legacyTrumpet?: PartData["legacyTrumpet"];
}

export interface ParsedScore {
  title: string;
  composer: string;
  /** "Arranjador"; empty when the file names none. */
  arranger?: string;
  sub: string;
  tags: string[];
  parts: ParsedPart[];
  arrangement?: ParsedArrangement;
  fileMap: Map<string, File>;
  /** Files the new revision points at instead of uploading: existing Storage files by bundle key. */
  linked?: Map<string, StorageFile>;
  warnings: Warning[];
  /** The score and version the exported .mscz came from, if it says. */
  source?: ScoreIdentity;
  /** The version this is a reformat of. */
  reformatOf?: string;
  /** The conversion the reformatted version came from (029). */
  positionConversion?: PositionConversion;
}

interface MetajsonFields {
  composer: string;
  arranger: string;
  sub: string;
  tags: string[];
}

interface ReadMetajson {
  fields: MetajsonFields;
  /** Present only for v2 sidecars; pre-v2 leaves parts to be inferred. */
  manifest: Metajson | null;
}

const metajsonFields = (data: {
  composer?: string;
  arranger?: string;
  previousSource?: string;
  poet?: string;
}): MetajsonFields => ({
  composer: data.composer ?? "",
  arranger: data.arranger ?? "",
  sub: data.previousSource ?? "",
  tags: data.poet?.split(",").map((t: string) => t.trim()) ?? [],
});

async function readMetajson(file: File): Promise<ReadMetajson | null> {
  try {
    const data = JSON.parse(await file.text()) as Record<string, unknown>;
    // Keyed on the version literal, not on the presence of `parts`: MuseScore
    // writes its own metajson with a differently-shaped `parts` array.
    const parsed = zMetajson.safeParse(data);
    return {
      fields: metajsonFields(data),
      manifest: parsed.success ? parsed.data : null,
    };
  } catch {
    return null;
  }
}

function removeExtension(filename: string): string {
  const dotIdx = filename.lastIndexOf(".");
  return dotIdx > 0 ? filename.substring(0, dotIdx) : filename;
}

export async function parseUploadedFiles(files: File[]): Promise<ParsedScore> {
  const warnings: Warning[] = [];
  const fileMap = new Map<string, File>();

  let title = "";
  let meta: MetajsonFields = { composer: "", arranger: "", sub: "", tags: [] };
  let manifest: Metajson | null = null;
  let msczFile: File | undefined;

  // Determine song title from the mscz filename
  const msczFiles = files.filter((f) => f.name.endsWith(".mscz"));
  if (msczFiles.length === 1) {
    msczFile = msczFiles[0];
    title = removeExtension(msczFile.name);
  } else if (msczFiles.length > 1) {
    warnings.push({
      code: "MULTIPLE_MSCZ",
      meta: { files: msczFiles.map((f) => f.name) },
    });
    msczFile = msczFiles[0];
    title = removeExtension(msczFile.name);
  } else {
    warnings.push({ code: "NO_MSCZ", meta: {} });
  }
  if (msczFile) {
    fileMap.set("mscz", msczFile);
  }

  // Read the sidecar before anything else: a v2 manifest replaces filename
  // inference entirely, so the inference pass must not run and warn first.
  const metajsonFile = files.find((f) => f.name.endsWith(".metajson"));
  if (metajsonFile) {
    const parsed = await readMetajson(metajsonFile);
    if (parsed) {
      meta = parsed.fields;
      manifest = parsed.manifest;
      fileMap.set("metajson", metajsonFile);
    } else {
      warnings.push({
        code: "METAJSON_PARSE_FAILED",
        meta: { file: metajsonFile.name },
      });
    }
  }

  if (manifest) {
    const parsed = buildFromManifest(files, manifest, meta, title, fileMap, warnings);
    if (!msczFile) {return parsed;}
    const archive = msczFile;
    const notations = await detectNotations(parsed.parts, {
      formatting: manifest.formatting ?? null,
      readArchive: async () => new Uint8Array(await archive.arrayBuffer()),
    });
    return { ...parsed, parts: parsed.parts.map((part, index) => {
      const fingeringNotation = notations[index];
      return fingeringNotation ? { ...part, fingeringNotation } : part;
    }) };
  }
  warnings.push({ code: "METAJSON_LEGACY", meta: {} });

  // No manifest: nothing is inferred any more, so there is nothing to upload.
  // validateParsedScore rejects parts.length === 0, so this surfaces as a
  // refusal.
  warnings.push({ code: "METAJSON_LEGACY", meta: {} });
  return {
    title,
    composer: meta.composer,
    arranger: meta.arranger,
    sub: meta.sub,
    tags: meta.tags,
    parts: [],
    fileMap,
    warnings,
  };
}

/**
 * v2: the sidecar lists every file by name, so nothing is inferred. Storage keys
 * are still derived from the part's stem and page index rather than the supplied
 * filenames, keeping them stable and identical to what pre-v2 produced.
 */
function buildFromManifest(
  files: File[],
  manifest: Metajson,
  meta: MetajsonFields,
  title: string,
  fileMap: Map<string, File>,
  warnings: Warning[],
): ParsedScore {
  const byName = new Map(files.map((file) => [file.name, file]));
  const claimed = new Set<string>();
  const parts: ParsedPart[] = [];

  for (const part of manifest.parts) {
    const basename = part.midi.replace(/\.midi$/, "");

    const midiFile = byName.get(part.midi);
    if (midiFile) {
      claimed.add(part.midi);
      fileMap.set(`parts/${basename}.midi`, midiFile);
    } else {
      warnings.push({ code: "PART_NO_MIDI", meta: { partName: part.name } });
    }

    const svgKeys = part.svg.map((filename, index) => {
      const key = `parts/${basename}-${index + 1}.svg`;
      const file = byName.get(filename);
      if (file) {
        claimed.add(filename);
        fileMap.set(key, file);
      } else {
        warnings.push({ code: "METAJSON_FILE_MISSING", meta: { file: filename } });
      }
      return key;
    });
    if (svgKeys.length === 0) {
      warnings.push({ code: "PART_NO_SVG", meta: { partName: part.name } });
    }

    parts.push({
      name: part.name,
      basename,
      instrument: part.instrument,
      svg: svgKeys,
      midi: `parts/${basename}.midi`,
    });
  }

  // The full-score midi is the one no part claimed.
  const scoreMidi = files.find(
    (file) => file.name.endsWith(".midi") && !claimed.has(file.name),
  );
  if (scoreMidi) {
    fileMap.set("midi", scoreMidi);
  }

  return {
    title,
    composer: meta.composer,
    arranger: meta.arranger,
    sub: meta.sub,
    tags: meta.tags,
    parts,
    fileMap,
    warnings,
    source: manifest.source,
  };
}

const zParsedScoreValidation = z.object({
  title: z.string(),
  composer: z.string(),
  sub: z.string(),
  tags: z.array(z.string()),
  parts: z.array(
    z.object({
      name: z.string().min(1),
      basename: z.string().min(1),
      instrument: z.string(),
      svg: z.array(z.string()),
      midi: z.string(),
    }),
  ),
});

export function validateParsedScore(parsed: ParsedScore): Warning[] {
  const result = zParsedScoreValidation.safeParse({
    title: parsed.title,
    composer: parsed.composer,
    sub: parsed.sub,
    tags: parsed.tags,
    parts: parsed.parts,
  });
  if (result.success) {
    return [];
  }

  return result.error.errors.map((e) => ({
    code: "VALIDATION_ERROR" as const,
    meta: { path: e.path.join("."), zodMessage: e.message },
  }));
}
