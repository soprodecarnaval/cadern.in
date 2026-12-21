import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import type { User } from "firebase/auth";
import { storage } from "../firebase";
import { zInstrument, type Instrument } from "../../types/instrument";
import type {
  CoverFile,
  SongbookDoc,
  SongbookPrintSettings,
  SongbookRevisionDoc,
  StorageFile,
} from "../../types/docs";
import {
  createSongbookRevision,
  getSongbook,
  getSongbookRevision,
  newSongbookRevisionId,
  type WithId,
} from "./db";
import { slugify } from "./slugify";
import { readerRevisionId } from "./songbook";
import { songbookRevisionStoragePath } from "./storagePaths";
import {
  coverExtension,
  coverUploadMetadata,
  makeCoverVersions,
} from "./coverImages";

export const COVER_TYPES = ["image/png", "image/jpeg"];

/** The image a page shows for a cover: its web copy, or the print file before copies existed. */
export function coverDisplayUrl(file: CoverFile | undefined): string | undefined {
  return file?.web?.url || file?.url || undefined;
}

/**
 * One cover to represent the whole songbook: the first instrument, in the
 * instrument list's order, that has one.
 */
export function representativeCoverUrl(
  covers: SongbookRevisionDoc["covers"],
): string | undefined {
  for (const instrument of zInstrument.options) {
    const url = coverDisplayUrl(covers[instrument]);
    if (url) {
      return url;
    }
  }
  return undefined;
}

/** Each instrument's cover image, for the instruments that have one. */
export type CoverUrls = Partial<Record<Instrument, string>>;

/**
 * One instrument's cover picked at random, so a page shows the different
 * instruments' covers across visits; undefined without covers. `random`
 * returns a number in [0, 1), as Math.random does.
 */
export function randomCoverUrl(
  coverUrls: CoverUrls | undefined,
  random: () => number = Math.random,
): string | undefined {
  const urls = Object.values(coverUrls ?? {}).filter((url): url is string => !!url);
  return urls.length ? urls[Math.floor(random() * urls.length)] : undefined;
}

/**
 * The songbook with the reader's covers: `coverUrls` per instrument
 * and `coverUrl`, the representative one. Without covers, or if the revision
 * fails to load, it comes back without them.
 */
export async function withCovers<T extends WithId<SongbookDoc>>(
  songbook: T,
): Promise<T & { coverUrl?: string; coverUrls?: CoverUrls }> {
  try {
    const revision = await getSongbookRevision(
      songbook.id,
      readerRevisionId(songbook),
    );
    if (!revision) {
      return songbook;
    }
    const coverUrls: CoverUrls = {};
    for (const [instrument, file] of Object.entries(revision.covers)) {
      const url = coverDisplayUrl(file);
      if (url) {
        coverUrls[instrument as Instrument] = url;
      }
    }
    const coverUrl = representativeCoverUrl(revision.covers);
    return coverUrl ? { ...songbook, coverUrl, coverUrls } : songbook;
  } catch (err) {
    console.error(`Failed to load the cover of ${songbook.id}`, err);
    return songbook;
  }
}

/**
 * Uploads the new covers under the next revision's path, each as a print file
 * (at most A4 at 300 dpi) and a small web copy, then creates that
 * revision with the current one's entries and pins, the updated covers and,
 * when given, the print settings changed along with them. The note lists what
 * changed.
 */
export async function saveSongbookCovers(input: {
  songbook: WithId<SongbookDoc>;
  added: Map<Instrument, File>;
  removed: Instrument[];
  print?: SongbookPrintSettings;
  user: User;
}): Promise<SongbookRevisionDoc["covers"]> {
  for (const file of input.added.values()) {
    if (!COVER_TYPES.includes(file.type)) {
      throw new Error("Selecione uma imagem PNG ou JPEG.");
    }
  }
  // The current revision, read fresh: another save may have moved it.
  const latest = await getSongbook(input.songbook.projectId, input.songbook.slug);
  const current = latest && await getSongbookRevision(input.songbook.id, latest.currentRevisionId);
  if (!current) {
    throw new Error("Não foi possível ler a versão atual. Tente novamente.");
  }
  const revisionId = newSongbookRevisionId(input.songbook.title);
  const base = songbookRevisionStoragePath(
    input.songbook.projectId, input.songbook.id, revisionId,
  );
  const covers = { ...current.covers };
  for (const instrument of input.removed) {
    delete covers[instrument];
  }
  for (const [instrument, file] of input.added) {
    const versions = await makeCoverVersions(file);
    const name = `${base}/covers/${slugify(instrument)}`;
    const print = await uploadCoverVersion(`${name}.${coverExtension(versions.print.type)}`, versions.print);
    const web = await uploadCoverVersion(`${name}-web.${coverExtension(versions.web.type)}`, versions.web);
    covers[instrument] = { ...print, web };
  }

  const changes = [
    ...[...input.added.keys()],
    ...input.removed.map((i) => `sem ${i}`),
  ];
  await createSongbookRevision(
    input.songbook.id,
    {
      entries: current.entries,
      pins: current.pins,
      covers,
      ...(input.print ? { print: input.print } : {}),
    },
    {
      createdBy: input.user.uid,
      note: `${input.print ? "Configurações de impressão; " : ""}capas: ${changes.join(", ")}`,
      revisionId,
    },
  );
  return covers;
}

async function uploadCoverVersion(path: string, blob: Blob): Promise<StorageFile> {
  const fileRef = ref(storage, path);
  await uploadBytes(fileRef, blob, coverUploadMetadata(blob));
  return { path, url: await getDownloadURL(fileRef) };
}
