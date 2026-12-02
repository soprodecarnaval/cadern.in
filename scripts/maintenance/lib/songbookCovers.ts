import { basename, extname } from "node:path";
import { zInstrument, type Instrument } from "../../../types/instrument";
import type { StorageFile } from "../../../types/docs";

/** The image types the site accepts for covers (src/lib/songbookCovers.ts). */
const CONTENT_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};

export function coverContentType(file: string): string | undefined {
  return CONTENT_TYPES[extname(file).toLowerCase()];
}

/** Same extension the site gives an uploaded cover. */
export function coverExtension(contentType: string): "png" | "jpg" {
  return contentType === "image/png" ? "png" : "jpg";
}

/**
 * The instrument named at the end of a cover file, `capa_<bloco>_<ano>_<instrumento>`
 * with underscores for spaces: `capa_garota_2025_sax_alto.png` → "sax alto".
 * `undefined` when the name doesn't end in a known instrument.
 */
export function coverInstrument(file: string): Instrument | undefined {
  const stem = basename(file, extname(file)).toLowerCase();
  const match = /_\d{4}_(.+)$/.exec(stem);
  if (!match) {
    return undefined;
  }
  const parsed = zInstrument.safeParse(match[1].replace(/_/g, " "));
  return parsed.success ? parsed.data : undefined;
}

export interface CoverFile {
  instrument: Instrument;
  file: string;
}

export interface CoverPlan {
  add: CoverFile[];
  replace: CoverFile[];
  // Already have a cover, left as they are without --replace.
  keep: CoverFile[];
}

/** Which covers a run adds, replaces or leaves, given the current revision's. */
export function planCovers(
  current: Partial<Record<Instrument, StorageFile>>,
  files: CoverFile[],
  replace: boolean,
): CoverPlan {
  const plan: CoverPlan = { add: [], replace: [], keep: [] };
  const seen = new Set<Instrument>();
  for (const cover of files) {
    if (seen.has(cover.instrument)) {
      throw new Error(`Duas capas para ${cover.instrument}: escolha uma.`);
    }
    seen.add(cover.instrument);
    if (!current[cover.instrument]?.url) {
      plan.add.push(cover);
    } else if (replace) {
      plan.replace.push(cover);
    } else {
      plan.keep.push(cover);
    }
  }
  return plan;
}

/** The revision note, in the format the site uses for a cover save. */
export function coverNote(instruments: Instrument[]): string {
  return `capas: ${instruments.join(", ")}`;
}
