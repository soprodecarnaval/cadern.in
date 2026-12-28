import type { User } from "firebase/auth";
import type { FingeringOrigin, ScoreDoc, ScoreRevisionDoc, SongbookRevisionContent } from "../../types/docs";
import type { ScoreIdentity } from "../../types/metajson";
import type { WithId } from "./db";
import { eachWithLimit, pipeline } from "./concurrency";
import { canEditSongbook } from "./roles";
import { resolveScoreMetadata } from "./scoreMetadata";

export type ConversionSnapshot = { songbookId: string; revisionId: string; isPublished: boolean };
export type ConversionProgress = { stage: "checking" | "converting"; done: number; total: number; title?: string };
export type ConversionResult = { revisionId?: string; converted: string[]; outsideBase: string[] };

export type Candidate = {
  currentId: string;
  score: WithId<ScoreDoc>;
  source: WithId<ScoreRevisionDoc>;
  origin: FingeringOrigin;
  /** The score's pin in the book being converted. */
  currentPin?: string;
};

/** `prepare` uses the engine and runs one score at a time; `store` only uploads and overlaps the next `prepare`. */
export type ConversionServices<Prepared = unknown> = Pick<typeof import("./db"),
  "getSongbookById" | "getSongbookRevision" | "getScore" | "getScoreRevision" | "getMemberRole" | "createSongbookRevision"
> & {
  check: (candidate: Candidate, signal?: AbortSignal) => Promise<boolean>;
  /** Starts fetching what the next `check` or `prepare` of a candidate will read. */
  prefetch?: (candidate: Candidate, pass: "check" | "convert", projectId: string) => void;
  prepare: (candidate: Candidate, projectId: string, user: User, signal?: AbortSignal) => Promise<Prepared>;
  store: (prepared: Prepared, projectId: string, user: User, signal?: AbortSignal) => Promise<ScoreIdentity>;
};

export type ConversionOptions = {
  /**
   * Also convert songs whose pin is already a conversion, again from its source (to redraw them
   * with newer formatting). Without it, only the songs still on the old pirata are converted.
   */
  redo?: boolean;
  onProgress?: (progress: ConversionProgress) => void;
  signal?: AbortSignal;
  timings?: { time: <T>(stage: string, run: () => Promise<T>) => Promise<T> };
};

/** Score and version records read at once while listing the book. */
const LOOKUP_CONCURRENCY = 6;
/**
 * Scores uploading while the engine prepares the next one. With uncompressed pages, three at once
 * filled the upload link on carnaval-bh/2026 and slowed every request; compressed, an upload is
 * bound by round trips and two keep the engine from waiting (task 029).
 */
const UPLOADS_IN_FLIGHT = 2;
/**
 * Scores checked or prepared at once, each with its own engine worker: the engine, not our
 * JavaScript, takes most of a score's time (main thread idle 85% of it, 029).
 */
export const ENGINES = 2;

type Lookup = { title: string } & (
  | { kind: "deleted" | "outsideBase" | "converted" }
  | { kind: "unavailable"; message: string }
  | { kind: "candidate"; candidate: Candidate }
);

/** The result is the current book with only the selected pins (and any fork IDs) replaced. */
function replacingPins(
  current: SongbookRevisionContent, converted: ReadonlyMap<string, ScoreIdentity>,
): SongbookRevisionContent {
  const pins = { ...current.pins };
  for (const [id, result] of converted) {
    if (id !== result.scoreId) {delete pins[id];}
    pins[result.scoreId] = result.revisionId;
  }
  return {
    pins,
    covers: current.covers,
    ...(current.print ? { print: current.print } : {}),
    entries: current.entries.map((entry) => entry.type === "score" && converted.has(entry.scoreId)
      ? { ...entry, scoreId: converted.get(entry.scoreId)!.scoreId } : entry),
  };
}

/**
 * Whether a saved revision is this candidate's conversion from an interrupted run. One the book
 * already pins came from a finished run, and converting again renders anew. A reformat of a
 * conversion carries its marker but is someone's own edit, not the run's output. Revisions saved
 * before the marker existed are recognized by their old trumpet's origin.
 */
export function isConversionOf(
  revision: WithId<Pick<ScoreRevisionDoc, "positionConversion" | "reformatOf" | "kind" | "uploadedBy" | "parts">>,
  candidate: Pick<Candidate, "source" | "origin" | "currentPin">,
  uid: string,
): boolean {
  if (revision.id === candidate.currentPin || revision.reformatOf) {return false;}
  const { songbookId, baseRevisionId } = candidate.origin;
  const marker = revision.positionConversion;
  if (marker) {
    return marker.songbookId === songbookId && marker.baseRevisionId === baseRevisionId &&
      marker.sourceRevisionId === candidate.source.id;
  }
  return revision.kind === "reformat" && revision.uploadedBy === uid && revision.parts.some(({ legacyTrumpet }) =>
    legacyTrumpet?.origin.songbookId === songbookId && legacyTrumpet.origin.baseRevisionId === baseRevisionId);
}

const failureMessage = (error: unknown) =>
  error instanceof Error ? error.message : "Não foi possível abrir a versão original.";

const changed = "O caderninho mudou durante a conversão. Confira a versão atual e tente de novo.";

export async function convertSongbook<Prepared>(
  snapshot: ConversionSnapshot,
  user: User,
  services: ConversionServices<Prepared>,
  { onProgress, signal, timings, redo = false }: ConversionOptions = {},
): Promise<ConversionResult> {
  const time = <T>(stage: string, run: () => Promise<T>) => timings ? timings.time(stage, run) : run();
  const assertCurrent = async () => {
    signal?.throwIfAborted();
    const book = await services.getSongbookById(snapshot.songbookId);
    if (!book || book.deletedAt || book.currentRevisionId !== snapshot.revisionId ||
        book.isPublished !== snapshot.isPublished) {throw new Error(changed);}
    if (!canEditSongbook(await services.getMemberRole(book.projectId, user.uid))) {
      throw new Error("Apenas administradores do projeto podem converter este caderninho.");
    }
    return book;
  };
  const book = await assertCurrent();
  const current = await services.getSongbookRevision(book.id, snapshot.revisionId);
  if (!current) {throw new Error("Não foi possível ler a versão atual do caderninho.");}
  const baseId = current.fingeringBaseRevisionId ?? current.id;
  const base = baseId === current.id ? current : await services.getSongbookRevision(book.id, baseId);
  if (!base) {throw new Error("Não foi possível ler a versão original para a conversão.");}

  const ids = current.entries.flatMap((entry) => entry.type === "score" ? [entry.scoreId] : []);
  const ready: Candidate[] = [];
  const missing: string[] = [];
  const outsideBase: string[] = [];
  type Original = { score: WithId<ScoreDoc>; revision: WithId<ScoreRevisionDoc> };
  const revisionOn = async (scoreId: string, revisionId: string, known?: WithId<ScoreDoc>): Promise<Original | null> => {
    const [score, revision] = await Promise.all([
      known ?? services.getScore(scoreId), services.getScoreRevision(scoreId, revisionId),
    ]);
    if (!score || score.deletedAt || !revision) {return null;}
    return { score, revision };
  };
  /**
   * The version to convert: a conversion's own source, so a rerun never converts its output, or
   * the pinned version itself. Songs added after the first run convert like any other.
   */
  const originalOf = async (id: string, score: WithId<ScoreDoc>, pinned: WithId<ScoreRevisionDoc>): Promise<Original | "outsideBase"> => {
    const fork = score.forkedFrom?.scoreId;
    const marker = pinned.positionConversion;
    if (marker) {
      const original = await revisionOn(id, marker.sourceRevisionId, score) ??
        (fork ? await revisionOn(fork, marker.sourceRevisionId) : null);
      if (!original) {throw new Error("Versão original indisponível.");}
      return original;
    }
    // Conversions saved before the marker existed only know their book's base.
    if (pinned.parts.some(({ legacyTrumpet }) => legacyTrumpet)) {
      const sourceId = base.pins[id] ? id : fork && base.pins[fork] ? fork : null;
      if (!sourceId) {return "outsideBase";}
      const original = await revisionOn(sourceId, base.pins[sourceId], sourceId === id ? score : undefined);
      if (!original) {throw new Error("Versão fixada indisponível.");}
      return original;
    }
    return { score, revision: pinned };
  };
  const lookUp = async (id: string): Promise<Lookup> => {
    signal?.throwIfAborted();
    const score = await services.getScore(id);
    const title = score ? resolveScoreMetadata(score).title : id;
    if (score?.deletedAt) {return { kind: "deleted", title };}
    try {
      const pinned = score && current.pins[id] ? await services.getScoreRevision(id, current.pins[id]) : null;
      if (!score || !pinned) {throw new Error("Versão fixada indisponível.");}
      // Marked, or from before the marker: recognized by the old trumpet it carries.
      const converted = !!pinned.positionConversion || pinned.parts.some(({ legacyTrumpet }) => legacyTrumpet);
      if (converted && !redo) {return { kind: "converted", title };}
      const original = await originalOf(id, score, pinned);
      if (original === "outsideBase") {return { kind: "outsideBase", title };}
      return {
        kind: "candidate",
        title,
        candidate: {
          currentId: id, score: original.score, source: original.revision,
          origin: { songbookId: book.id, baseRevisionId: baseId }, currentPin: current.pins[id],
        },
      };
    } catch (error) {
      signal?.throwIfAborted();
      return { kind: "unavailable", title, message: failureMessage(error) };
    }
  };
  const lookups: Lookup[] = [];
  await time("lookups", () => eachWithLimit([...ids.entries()], LOOKUP_CONCURRENCY, async ([index, id]) => {
    lookups[index] = await lookUp(id);
  }));
  const checking = lookups.flatMap((lookup) => lookup.kind === "candidate" ? [lookup] : []);
  // Checked ENGINES at a time; the messages and the scores to convert keep book order.
  const checks = new Map<Lookup, { ready: boolean; message?: string }>();
  let checked = 0;
  await eachWithLimit([...checking.entries()], ENGINES, async ([index, lookup]) => {
    signal?.throwIfAborted();
    onProgress?.({ stage: "checking", done: checked, total: checking.length, title: lookup.title });
    const next = checking[index + ENGINES];
    if (next) {services.prefetch?.(next.candidate, "check", book.projectId);}
    try {
      checks.set(lookup, { ready: await services.check(lookup.candidate, signal) });
    } catch (error) {
      signal?.throwIfAborted();
      checks.set(lookup, { ready: false, message: `${lookup.title}: ${failureMessage(error)}` });
    }
    checked++;
  });
  for (const lookup of lookups) {
    if (lookup.kind === "outsideBase") {outsideBase.push(lookup.title);}
    if (lookup.kind === "unavailable") {missing.push(`${lookup.title}: ${lookup.message}`);}
    const check = checks.get(lookup);
    if (lookup.kind === "candidate" && check?.ready) {ready.push(lookup.candidate);}
    if (check?.message) {missing.push(check.message);}
  }
  if (missing.length) {throw new Error(missing.join("\n"));}
  if (new Set(ready.map(({ score }) => score.id)).size !== ready.length) {
    throw new Error("O caderninho contém mais de uma derivação da mesma partitura original.");
  }
  const stored: string[] = [];
  const convertedNames = () => stored.filter(Boolean);
  if (!ready.length) {return { outsideBase, converted: [] };}

  // Uploads are individual immutable score revisions. The book advances only
  // once all of them exist and the confirmed snapshot is still current.
  await assertCurrent();
  const converted = new Map<string, ScoreIdentity>();
  const occupied = new Set(ids);
  try {
    await pipeline(ready, {
      preparing: ENGINES,
      inFlight: UPLOADS_IN_FLIGHT,
      signal,
      wait: (run) => time("waiting for upload", run),
      prepare: (candidate, done) => {
        onProgress?.({ stage: "converting", done, total: ready.length, title: resolveScoreMetadata(candidate.score).title });
        const next = ready[done + ENGINES];
        if (next) {services.prefetch?.(next, "convert", book.projectId);}
        return services.prepare(candidate, book.projectId, user, signal);
      },
      store: async (prepared, candidate, index) => {
        const result = await services.store(prepared, book.projectId, user, signal);
        const title = resolveScoreMetadata(candidate.score).title;
        stored[index] = title;
        if (result.scoreId !== candidate.currentId && occupied.has(result.scoreId)) {
          throw new Error(`A cópia de “${title}” já aparece neste caderninho.`);
        }
        occupied.add(result.scoreId);
        converted.set(candidate.currentId, result);
      },
    });
    await assertCurrent();
    const revisionId = await services.createSongbookRevision(book.id, {
      ...replacingPins(current, converted),
      fingeringBaseRevisionId: baseId,
    }, {
      createdBy: user.uid,
      note: `Piratas por posição (base: v${base.revisionNumber})`,
      expected: { revisionId: snapshot.revisionId, isPublished: snapshot.isPublished },
    });
    return { revisionId, outsideBase, converted: convertedNames() };
  } catch (error) {
    if (!convertedNames().length) {throw error;}
    throw new Error(
      `${error instanceof Error ? error.message : "A conversão não foi concluída."}\n` +
      `Versões de partituras já gravadas: ${convertedNames().join(", ")}. Nenhuma versão do caderninho foi criada. ` +
      "Ao converter de novo, essas versões são reaproveitadas.",
    );
  }
}
