import type { ScoreRevisionDoc } from "../../../types/docs";
import { fetchWithRetry } from "../fetchRetry";
import { DEFAULT_FORMATTING_PROFILE } from "../../../types/formattingProfile";
import { zMetajson } from "../../../types/metajson";
import type { PartCatalog, PartLabel, ScoreLibrary, ScoreSession } from "../browserScore/types";
import { readPartMap, type PartMap } from "./musicXmlPartMap";
import { chosenFamily } from "../instruments";
import { fetchLegacyPage } from "./collisionSvg";

type ReformatRevision = Pick<ScoreRevisionDoc, "mscz" | "metajson" | "musicxml" | "parts">;
type MappedMusicXml = { bytes: Uint8Array; map: PartMap };
type FetchFile = (url: string, init?: RequestInit) => Promise<Response>;

/** Read from the supplied revision only. Older revisions can lack a manifest or a part map. */
export async function loadReformatSource(
  revision: ReformatRevision,
  { signal, fetchFile = fetch }: { signal?: AbortSignal; fetchFile?: FetchFile } = {},
) {
  if (!revision.mscz.url) {throw new Error("Não foi possível encontrar esta versão da partitura.");}
  const optional = async <T>(url: string | undefined, read: (response: Response) => Promise<T>) => {
    if (!url) {return null;}
    try {
      return await fetchWithRetry(url, async (response) => response.ok ? await read(response) : null, { signal, fetchFile });
    } catch {
      signal?.throwIfAborted();
      return null;
    }
  };
  const [sidecar, musicXml] = await Promise.all([
    optional(revision.metajson.url, (response) => response.json() as Promise<unknown>),
    optional(revision.musicxml?.url, (response) => response.text()),
  ]);
  signal?.throwIfAborted();
  const parsed = zMetajson.safeParse(sidecar);
  const manifest = parsed.success ? parsed.data : null;
  const map = musicXml && readPartMap(musicXml);
  return {
    profile: manifest?.formatting ?? DEFAULT_FORMATTING_PROFILE,
    /** The saved formatting, or null for uploads not formatted in the browser. */
    formatting: manifest?.formatting ?? null,
    parts: manifest?.parts ?? [],
    partPages: firstPartPages(revision),
    musicXml: map && musicXml ? { bytes: new TextEncoder().encode(musicXml), map } : undefined,
    readArchive: (readSignal = signal) => readReformatArchive(revision, { signal: readSignal, fetchFile }),
  };
}

/** Each uniquely named part's stored first page, where old manual edits can be recovered. */
function firstPartPages(revision: Pick<ScoreRevisionDoc, "parts">): Map<string, string> {
  return new Map(revision.parts.flatMap((part) =>
    part.svg[0]?.url && revision.parts.filter(({ name }) => name === part.name).length === 1
      ? [[part.name, part.svg[0].url] as const] : [],
  ));
}

/**
 * Fetch the first pages a position conversion reads, those of parts with valve fingerings, all at
 * once. A page that can't be read is null, like a page that has no manual edits.
 */
export async function fetchLegacyPages(
  revision: Pick<ScoreRevisionDoc, "parts">,
  { signal, fetchFile }: { signal?: AbortSignal; fetchFile?: FetchFile } = {},
): Promise<Map<string, string | null>> {
  const valved = new Set(revision.parts.flatMap(({ name, instrument }) => chosenFamily(instrument) ? [name] : []));
  const pages = [...firstPartPages(revision)].filter(([name]) => valved.has(name));
  return new Map(await Promise.all(pages.map(async ([name, url]) =>
    [name, await fetchLegacyPage(url, { signal, fetchFile })] as const)));
}

export function readReformatArchive(
  revision: Pick<ScoreRevisionDoc, "mscz">,
  { signal, fetchFile = fetch }: { signal?: AbortSignal; fetchFile?: FetchFile } = {},
): Promise<Uint8Array> {
  return fetchWithRetry(revision.mscz.url, async (response) => {
    if (!response.ok) {throw new Error("Não foi possível baixar o arquivo desta versão.");}
    return new Uint8Array(await response.arrayBuffer());
  }, { signal, fetchFile });
}

export type DownloadedSource = Awaited<ReturnType<typeof loadReformatSource>> & { archive: Uint8Array };

/** Everything a reformat reads from storage, the archive fetched alongside the manifest and MusicXML. */
export async function downloadReformatSource(
  revision: ReformatRevision,
  options: { signal?: AbortSignal; fetchFile?: FetchFile } = {},
): Promise<DownloadedSource> {
  const [source, archive] = await Promise.all([loadReformatSource(revision, options), readReformatArchive(revision, options)]);
  return { ...source, archive };
}

/**
 * A stored MusicXML file generates one part per score part. Restore the saved names and
 * ordinals for the uploaded subset; unmatched source parts are not offered for reformat.
 */
function partLabels(parts: readonly PartLabel[], map: PartMap): PartLabel[] | null {
  if (parts.length !== map.scoreParts.length || parts.some((part, index) => part.name !== map.scoreParts[index].name)) {return null;}
  const last = Math.max(...map.parts.map(({ ordinal }) => ordinal));
  return map.scoreParts.map(({ id }, index) => {
    const entry = map.parts.find(({ musicXmlParts }) => musicXmlParts[0] === id);
    return entry ? { name: entry.name, ordinal: entry.ordinal } : { name: parts[index].name, ordinal: last + index + 1 };
  });
}

type OpenOptions = NonNullable<Parameters<ScoreLibrary["open"]>[1]>;
type OpenedScore = { session: ScoreSession; catalog: PartCatalog; fromMusicXml: boolean };

/** Prefer the stored MusicXML only when its part map matches the engine catalog. */
export async function openScoreParts(
  library: Pick<ScoreLibrary, "open">,
  archive: { name: string; bytes: Uint8Array },
  musicXml: MappedMusicXml | undefined | null,
  options: Omit<OpenOptions, "relabelParts">,
): Promise<OpenedScore> {
  const { signal } = options;
  signal?.throwIfAborted();
  const prepare = (session: ScoreSession) =>
    session.prepareParts({ policy: "preserveExistingOrGenerateIfNone", expectedRevision: 0, signal });
  if (musicXml) {
    let linedUp = false;
    let keep = false;
    let session: ScoreSession | undefined;
    try {
      session = await library.open({
        format: "musicxml",
        name: archive.name.replace(/\.(mscz|mscx)$/i, ".musicxml"),
        bytes: musicXml.bytes,
      }, {
        ...options,
        relabelParts(parts) {
          const labels = partLabels(parts, musicXml.map);
          linedUp = !!labels;
          return labels ?? parts;
        },
      });
      signal?.throwIfAborted();
      const catalog = await prepare(session);
      signal?.throwIfAborted();
      if (linedUp) {
        const offered = new Set(musicXml.map.parts.map(({ ordinal }) => ordinal));
        keep = true;
        return { session, catalog: { ...catalog, parts: catalog.parts.filter(({ ordinal }) => offered.has(ordinal)) }, fromMusicXml: true };
      }
    } catch {
      signal?.throwIfAborted();
    } finally {
      if (!keep) {await session?.dispose().catch(() => undefined);}
    }
  }
  signal?.throwIfAborted();
  const session = await library.open({
    ...archive,
    format: /\.mscx$/i.test(archive.name) ? "mscx" : "mscz",
  }, options);
  try {
    signal?.throwIfAborted();
    const catalog = await prepare(session);
    signal?.throwIfAborted();
    return { session, catalog, fromMusicXml: false };
  } catch (error) {
    await session.dispose().catch(() => undefined);
    throw error;
  }
}
