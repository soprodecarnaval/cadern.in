import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { zMetajson } from "../../../types/metajson";
import type { FingeringNotation, PartData, ScoreRevisionDoc, StorageFile } from "../../../types/docs";
import { detectNotations } from "../../../src/lib/fingeringNotation";
import { chosenFamily } from "../../../src/lib/instruments";
import { readPartMap } from "../../../src/lib/scoreRender/musicXmlPartMap";

const codec = {
  parse: (text: string) => new DOMParser().parseFromString(text, "application/xml") as unknown as Document,
  serialize: (document: Document) => new XMLSerializer().serializeToString(document as never),
};

export type RevisionNotations = {
  /** The parts with what could be told added; null when there is nothing to write. */
  parts: PartData[] | null;
  found: { name: string; notation: FingeringNotation }[];
  /** Brass parts whose notation can't be told; left as they are. */
  unknown: string[];
};

/** What the notation backfill writes to one saved version. Parts that already have it are kept. */
export async function revisionNotations(
  revision: Pick<ScoreRevisionDoc, "parts" | "metajson" | "musicxml" | "mscz">,
  read: (file: StorageFile) => Promise<Uint8Array>,
): Promise<RevisionNotations> {
  const missing = (part: PartData) => !!chosenFamily(part.instrument) && !part.fingeringNotation;
  if (!revision.parts.some(missing)) {return { parts: null, found: [], unknown: [] };}
  const text = async (file: StorageFile) => new TextDecoder().decode(await read(file));
  // A sidecar that can't be downloaded stops here: without it, a browser upload would pass for a plugin's.
  const sidecar = revision.metajson.path ? zMetajson.safeParse(JSON.parse(await text(revision.metajson))) : null;
  const formatting = sidecar?.success ? sidecar.data.formatting ?? null : null;
  const ownSettings = Object.keys(formatting?.parts ?? {}).length > 0;
  const map = ownSettings && revision.musicxml ? readPartMap(await text(revision.musicxml), codec) : null;
  const notations = await detectNotations(revision.parts, { formatting, map, readArchive: () => read(revision.mscz) });

  const found: RevisionNotations["found"] = [];
  const unknown: string[] = [];
  const parts = revision.parts.map((part, index) => {
    if (!missing(part)) {return part;}
    const notation = notations[index];
    if (!notation) {
      unknown.push(part.name);
      return part;
    }
    found.push({ name: part.name, notation });
    return { ...part, fingeringNotation: notation };
  });
  return { parts: found.length ? parts : null, found, unknown };
}
