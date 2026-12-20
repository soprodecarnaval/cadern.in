import type { User } from "firebase/auth";
import type { FingeringOrigin, ScoreDoc, ScoreRevisionDoc, SongbookRevisionContent } from "../../types/docs";
import type { ScoreIdentity } from "../../types/metajson";
import type { WithId } from "./db";
import { canEditSongbook } from "./roles";
import { resolveScoreMetadata } from "./scoreMetadata";

export type ConversionSnapshot = { songbookId: string; revisionId: string; isPublished: boolean };
export type ConversionProgress = { stage: "checking" | "converting"; done: number; total: number; title?: string };
export type ConversionResult = { revisionId?: string; converted: string[]; outsideBase: string[] };

type Candidate = {
  currentId: string;
  score: WithId<ScoreDoc>;
  source: WithId<ScoreRevisionDoc>;
  origin: FingeringOrigin;
  /** The score's pin in the book being converted. */
  currentPin?: string;
};

export type ConversionServices = Pick<typeof import("./db"),
  "getSongbookById" | "getSongbookRevision" | "getScore" | "getScoreRevision" | "getMemberRole" | "createSongbookRevision"
> & {
  check: (candidate: Candidate, signal?: AbortSignal) => Promise<boolean>;
  save: (candidate: Candidate, projectId: string, user: User, signal?: AbortSignal) => Promise<ScoreIdentity>;
};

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
 * already pins came from a finished run, and converting again renders anew. Revisions saved
 * before the marker existed are recognized by their old trumpet's origin.
 */
export function isConversionOf(
  revision: WithId<Pick<ScoreRevisionDoc, "positionConversion" | "kind" | "uploadedBy" | "parts">>,
  candidate: Pick<Candidate, "source" | "origin" | "currentPin">,
  uid: string,
): boolean {
  if (revision.id === candidate.currentPin) {return false;}
  const { songbookId, baseRevisionId } = candidate.origin;
  const marker = revision.positionConversion;
  if (marker) {
    return marker.songbookId === songbookId && marker.baseRevisionId === baseRevisionId &&
      marker.sourceRevisionId === candidate.source.id;
  }
  return revision.kind === "reformat" && revision.uploadedBy === uid && revision.parts.some(({ legacyTrumpet }) =>
    legacyTrumpet?.origin.songbookId === songbookId && legacyTrumpet.origin.baseRevisionId === baseRevisionId);
}

const changed = "O caderninho mudou durante a conversão. Confira a versão atual e tente de novo.";

export async function convertSongbook(
  snapshot: ConversionSnapshot,
  user: User,
  services: ConversionServices,
  { onProgress, signal }: { onProgress?: (progress: ConversionProgress) => void; signal?: AbortSignal } = {},
): Promise<ConversionResult> {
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
  for (const [done, id] of ids.entries()) {
    signal?.throwIfAborted();
    const score = await services.getScore(id);
    const title = score ? resolveScoreMetadata(score).title : id;
    onProgress?.({ stage: "checking", done, total: ids.length, title });
    if (score?.deletedAt) {continue;}
    const origin = score?.forkedFrom?.scoreId;
    const sourceId = base.pins[id] ? id : origin && base.pins[origin] ? origin : null;
    if (!sourceId) {outsideBase.push(title); continue;}
    try {
      const [sourceScore, source] = await Promise.all([
        sourceId === id ? score : services.getScore(sourceId),
        services.getScoreRevision(sourceId, base.pins[sourceId]),
      ]);
      if (!sourceScore || sourceScore.deletedAt || !source) {throw new Error("Versão fixada indisponível.");}
      const candidate = {
        currentId: id, score: sourceScore, source, origin: { songbookId: book.id, baseRevisionId: baseId }, currentPin: current.pins[id],
      };
      if (await services.check(candidate, signal)) {ready.push(candidate);}
    } catch (error) {
      signal?.throwIfAborted();
      missing.push(`${title}: ${error instanceof Error ? error.message : "Não foi possível abrir a versão original."}`);
    }
  }
  if (missing.length) {throw new Error(missing.join("\n"));}
  if (new Set(ready.map(({ score }) => score.id)).size !== ready.length) {
    throw new Error("O caderninho contém mais de uma derivação da mesma partitura original.");
  }
  const convertedNames: string[] = [];
  if (!ready.length) {return { outsideBase, converted: convertedNames };}

  // Uploads are individual immutable score revisions. The book advances only
  // once all of them exist and the confirmed snapshot is still current.
  await assertCurrent();
  const converted = new Map<string, ScoreIdentity>();
  const occupied = new Set(ids);
  try {
    for (const [done, candidate] of ready.entries()) {
      signal?.throwIfAborted();
      const title = resolveScoreMetadata(candidate.score).title;
      onProgress?.({ stage: "converting", done, total: ready.length, title });
      const result = await services.save(candidate, book.projectId, user, signal);
      convertedNames.push(title);
      if (result.scoreId !== candidate.currentId && occupied.has(result.scoreId)) {
        throw new Error(`A cópia de “${title}” já aparece neste caderninho.`);
      }
      occupied.add(result.scoreId);
      converted.set(candidate.currentId, result);
    }
    await assertCurrent();
    const revisionId = await services.createSongbookRevision(book.id, {
      ...replacingPins(current, converted),
      fingeringBaseRevisionId: baseId,
    }, {
      createdBy: user.uid,
      note: `Piratas por posição (base: v${base.revisionNumber})`,
      expected: { revisionId: snapshot.revisionId, isPublished: snapshot.isPublished },
    });
    return { revisionId, outsideBase, converted: convertedNames };
  } catch (error) {
    if (!convertedNames.length) {throw error;}
    throw new Error(
      `${error instanceof Error ? error.message : "A conversão não foi concluída."}\n` +
      `Versões de partituras já gravadas: ${convertedNames.join(", ")}. Nenhuma versão do caderninho foi criada. ` +
      "Ao converter de novo, essas versões são reaproveitadas.",
    );
  }
}
