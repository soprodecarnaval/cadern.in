import type { User } from "firebase/auth";
import { describe, expect, it, vi } from "vitest";
import { convertSongbook, isConversionOf, type Candidate, type ConversionServices } from "./convertSongbook";

const user = { uid: "admin" } as User;
const snapshot = { songbookId: "bloco~caderno", revisionId: "book-v2", isPublished: true };
const cover = { trompete: { path: "new-cover", url: "/new-cover" } };
const print = { fallbacks: [], backSheetPageNumber: true, antiAssedioPages: false };
const section = { type: "section" as const, title: "Ordem nova", order: 0 };
/** Most cases exercise converting a converted book again from its sources. */
const redo = { redo: true };
const entry = (scoreId: string, index: number) => ({ type: "score" as const, scoreId, order: index, index });

/** Without the added song, the book holds only the first run's two conversions. */
function fixture({ addedSong = true } = {}) {
  const current = {
    id: "book-v2", revisionNumber: 2, fingeringBaseRevisionId: "book-v1", covers: cover, print,
    entries: [section, ...addedSong ? [entry("new-song", 1)] : [], entry("local-fork", 2), entry("same-score", 3)],
    pins: { ...addedSong ? { "new-song": "new-v1" } : {}, "local-fork": "local-v2", "same-score": "same-v2" } as Record<string, string>,
  };
  const marker = (sourceRevisionId: string) => ({ positionConversion: { songbookId: snapshot.songbookId, baseRevisionId: "book-v1", sourceRevisionId } });
  // new-song was added after the first run; the other two pin that run's conversions.
  const revisions: Record<string, object> = {
    "new-song/new-v1": { parts: [] },
    "local-fork/local-v2": { parts: [], ...marker("foreign-v1") },
    "foreign-score/foreign-v1": { parts: [] },
    "same-score/same-v2": { parts: [], ...marker("same-v1") },
    "same-score/same-v1": { parts: [] },
  };
  const base = {
    id: "book-v1", revisionNumber: 1, covers: {},
    entries: [entry("same-score", 1), entry("removed", 2), entry("foreign-score", 3)],
    pins: { "same-score": "same-v1", removed: "removed-v1", "foreign-score": "foreign-v1" },
  };
  const book = { id: snapshot.songbookId, projectId: "bloco", currentRevisionId: current.id, isPublished: true };
  type Services = ConversionServices<Candidate>;
  const prepare = vi.fn<Services["prepare"]>((candidate) => Promise.resolve(candidate));
  const store = vi.fn<Services["store"]>((candidate) =>
    Promise.resolve({ scoreId: candidate.currentId, revisionId: `${candidate.currentId}-v3` }));
  const prefetch = vi.fn<NonNullable<Services["prefetch"]>>();
  const check = vi.fn<ConversionServices["check"]>(() => Promise.resolve(true));
  const createSongbookRevision = vi.fn<ConversionServices["createSongbookRevision"]>(() => Promise.resolve("book-v3"));
  const getSongbookById = vi.fn(() => Promise.resolve(book)) as unknown as ConversionServices["getSongbookById"];
  const getMemberRole = vi.fn<ConversionServices["getMemberRole"]>(() => Promise.resolve("admin"));
  const getScoreRevision = vi.fn((id: string, revisionId: string) => {
    const revision = revisions[`${id}/${revisionId}`];
    return Promise.resolve(revision && { id: revisionId, scoreId: id, ...revision });
  }) as unknown as ConversionServices["getScoreRevision"];
  const services: Services = {
    getSongbookById,
    getSongbookRevision: vi.fn((_id: string, rev: string) => Promise.resolve(rev === current.id ? current : base)) as unknown as ConversionServices["getSongbookRevision"],
    getScore: vi.fn((id: string) => Promise.resolve({
      id, title: id, projectId: id === "foreign-score" ? "other" : "bloco",
      ...(id === "local-fork" ? { forkedFrom: { scoreId: "foreign-score" } } : {}),
    })) as unknown as ConversionServices["getScore"],
    getScoreRevision, getMemberRole, check, prefetch, prepare, store, createSongbookRevision,
  };
  return { services, book, current, revisions, store, prepare, prefetch, check, getMemberRole, getScoreRevision, createSongbookRevision };
}

describe("convertSongbook", () => {
  it("converts each conversion's source and songs added after the first run, keeping the structure", async () => {
    const { services, current, prepare, createSongbookRevision } = fixture();
    const result = await convertSongbook(snapshot, user, services, redo);
    expect(result).toEqual({
      revisionId: "book-v3", converted: ["new-song", "foreign-score", "same-score"], outsideBase: [],
    });
    expect(prepare.mock.calls.map(([candidate]) => [candidate.currentId, candidate.score.id, candidate.source.id])).toEqual([
      ["new-song", "new-song", "new-v1"],
      ["local-fork", "foreign-score", "foreign-v1"],
      ["same-score", "same-score", "same-v1"],
    ]);
    expect(prepare.mock.calls[0][0].origin).toEqual({ songbookId: snapshot.songbookId, baseRevisionId: "book-v1" });
    expect(createSongbookRevision).toHaveBeenCalledWith(snapshot.songbookId, {
      entries: current.entries, covers: cover, print, fingeringBaseRevisionId: "book-v1",
      pins: { "new-song": "new-song-v3", "local-fork": "local-fork-v3", "same-score": "same-score-v3" },
    }, {
      createdBy: user.uid, expected: { revisionId: "book-v2", isPublished: true },
      note: "Piratas por posição (base: v1)",
    });
    expect(current.pins["same-score"]).toBe("same-v2");
  });

  it("by default converts only the songs still on the old pirata", async () => {
    const { services, prepare, createSongbookRevision } = fixture();
    const result = await convertSongbook(snapshot, user, services);
    expect(result).toMatchObject({ revisionId: "book-v3", converted: ["new-song"] });
    expect(prepare.mock.calls.map(([candidate]) => candidate.currentId)).toEqual(["new-song"]);
    expect(createSongbookRevision).toHaveBeenCalledWith(snapshot.songbookId, expect.objectContaining({
      pins: { "new-song": "new-song-v3", "local-fork": "local-v2", "same-score": "same-v2" },
    }), expect.anything());
  });

  it("converts a version pinned after a conversion rather than the conversion's source", async () => {
    const { services, current, revisions, prepare } = fixture();
    current.pins["same-score"] = "same-v4";
    revisions["same-score/same-v4"] = { parts: [] };
    await convertSongbook(snapshot, user, services, redo);
    expect(prepare.mock.calls.find(([candidate]) => candidate.currentId === "same-score")?.[0].source.id).toBe("same-v4");
  });

  it("falls back to the base for unmarked earlier conversions and keeps those outside it", async () => {
    const { services, revisions, prepare } = fixture();
    const converted = { parts: [{ legacyTrumpet: {} }] };
    revisions["same-score/same-v2"] = converted;
    revisions["new-song/new-v1"] = converted;
    const result = await convertSongbook(snapshot, user, services, redo);
    expect(result.outsideBase).toEqual(["new-song"]);
    expect(prepare.mock.calls.find(([candidate]) => candidate.currentId === "same-score")?.[0].source.id).toBe("same-v1");
  });

  it("stops before any write when a conversion's source is gone", async () => {
    const { services, revisions, store } = fixture();
    delete revisions["same-score/same-v1"];
    await expect(convertSongbook(snapshot, user, services, redo)).rejects.toThrow("same-score: Versão original indisponível.");
    expect(store).not.toHaveBeenCalled();
  });

  it("records the current revision as the base on the first successful run", async () => {
    const { services, current, createSongbookRevision } = fixture();
    const first = { ...current, fingeringBaseRevisionId: undefined };
    vi.mocked(services.getSongbookRevision).mockResolvedValue(first as unknown as NonNullable<Awaited<ReturnType<ConversionServices["getSongbookRevision"]>>>);
    await convertSongbook(snapshot, user, services, redo);
    expect(createSongbookRevision).toHaveBeenCalledWith(snapshot.songbookId,
      expect.objectContaining({ fingeringBaseRevisionId: current.id }), expect.anything());
  });

  it("does no writes on a preflight error or when there is nothing eligible", async () => {
    const { services, check, store, createSongbookRevision } = fixture();
    check.mockRejectedValueOnce(new Error("parte ambígua"));
    await expect(convertSongbook(snapshot, user, services, redo)).rejects.toThrow("new-song: parte ambígua");
    check.mockResolvedValue(false);
    await expect(convertSongbook(snapshot, user, services, redo)).resolves.toMatchObject({ converted: [] });
    expect(store).not.toHaveBeenCalled();
    expect(createSongbookRevision).not.toHaveBeenCalled();
  });

  it("requires a project administrator", async () => {
    const { services, getMemberRole, store } = fixture();
    getMemberRole.mockResolvedValue("editor");
    await expect(convertSongbook(snapshot, user, services, redo)).rejects.toThrow("Apenas administradores");
    expect(store).not.toHaveBeenCalled();
  });

  it("preserves the book and reports already-written scores when a later upload fails", async () => {
    const { services, store, createSongbookRevision } = fixture({ addedSong: false });
    store.mockResolvedValueOnce({ scoreId: "local-fork", revisionId: "fork-v3" }).mockRejectedValueOnce(new Error("envio falhou"));
    await expect(convertSongbook(snapshot, user, services, redo)).rejects.toThrow("Versões de partituras já gravadas: foreign-score.");
    expect(createSongbookRevision).not.toHaveBeenCalled();
  });

  it("checks two scores at a time and fetches the next one ahead", async () => {
    const { services, check, prefetch } = fixture();
    const finish: ((ready: boolean) => void)[] = [];
    const held = () => new Promise<boolean>((resolve) => {finish.push(resolve);});
    check.mockImplementationOnce(held).mockImplementationOnce(held);
    const run = convertSongbook(snapshot, user, services, redo);
    await vi.waitFor(() => expect(check).toHaveBeenCalledTimes(2));
    expect(prefetch.mock.calls.map(([candidate, pass]) => [candidate.currentId, pass])).toEqual([["same-score", "check"]]);
    finish.forEach((resolve) => resolve(true));
    await run;
    expect(check.mock.calls.map(([candidate]) => candidate.currentId)).toEqual(["new-song", "local-fork", "same-score"]);
    expect(prefetch.mock.invocationCallOrder[0]).toBeLessThan(check.mock.invocationCallOrder[2]);
  });

  it("keeps book order in the messages when checks finish out of order", async () => {
    const { services, check } = fixture();
    check.mockImplementationOnce(() => new Promise((_, reject) => setTimeout(() => reject(new Error("lenta")), 10)))
      .mockRejectedValueOnce(new Error("rápida"));
    await expect(convertSongbook(snapshot, user, services, redo)).rejects.toThrow("new-song: lenta\nlocal-fork: rápida");
  });

  it("prepares two scores at a time and fetches the next one ahead", async () => {
    const { services, prepare, prefetch } = fixture();
    const finish: (() => void)[] = [];
    const held = (candidate: Candidate) => new Promise<Candidate>((resolve) => {finish.push(() => resolve(candidate));});
    prepare.mockImplementationOnce(held).mockImplementationOnce(held);
    const run = convertSongbook(snapshot, user, services, redo);
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledTimes(2));
    const convertPrefetch = prefetch.mock.calls.findIndex(([, pass]) => pass === "convert");
    expect(prefetch.mock.calls[convertPrefetch][0].currentId).toBe("same-score");
    finish.forEach((resolve) => resolve());
    await expect(run).resolves.toMatchObject({ converted: ["new-song", "foreign-score", "same-score"] });
    expect(prepare.mock.calls.map(([candidate]) => candidate.currentId)).toEqual(["new-song", "local-fork", "same-score"]);
  });

  it("prepares the next score while the previous one is still uploading", async () => {
    const { services, store, prepare, createSongbookRevision } = fixture({ addedSong: false });
    let finishUpload!: () => void;
    store.mockImplementationOnce((candidate) => new Promise((resolve) => {
      finishUpload = () => resolve({ scoreId: candidate.currentId, revisionId: "fork-v3" });
    }));
    const run = convertSongbook(snapshot, user, services, redo);
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledTimes(2));
    expect(createSongbookRevision).not.toHaveBeenCalled();
    finishUpload();
    await expect(run).resolves.toMatchObject({ revisionId: "book-v3", converted: ["foreign-score", "same-score"] });
  });

  it("does not advance the book if publication changes during an upload", async () => {
    const { services, book, store, createSongbookRevision } = fixture({ addedSong: false });
    store.mockImplementationOnce(() => {
      book.isPublished = false;
      return Promise.resolve({ scoreId: "local-fork", revisionId: "fork-v3" });
    });
    await expect(convertSongbook(snapshot, user, services, redo)).rejects.toThrow("O caderninho mudou");
    expect(createSongbookRevision).not.toHaveBeenCalled();
  });
});

describe("isConversionOf", () => {
  const candidate = { source: { id: "same-v1" }, origin: { songbookId: "bloco~caderno", baseRevisionId: "book-v1" } } as
    Parameters<typeof isConversionOf>[1];
  const marker = { songbookId: "bloco~caderno", baseRevisionId: "book-v1", sourceRevisionId: "same-v1" };
  const trumpet = (origin: typeof candidate.origin) =>
    ({ legacyTrumpet: { svg: [], midi: { path: "", url: "" }, origin } }) as unknown as Parameters<typeof isConversionOf>[0]["parts"][number];

  it("reuses a revision saved by an interrupted run of the same conversion", () => {
    expect(isConversionOf({ id: "same-v3", positionConversion: marker, parts: [], uploadedBy: "other" }, candidate, user.uid)).toBe(true);
    expect(isConversionOf({ id: "same-v3", positionConversion: { ...marker, sourceRevisionId: "same-v0" }, parts: [], uploadedBy: "admin" }, candidate, user.uid)).toBe(false);
    expect(isConversionOf({ id: "same-v3", positionConversion: { ...marker, baseRevisionId: "book-v0" }, parts: [], uploadedBy: "admin" }, candidate, user.uid)).toBe(false);
  });

  it("recognizes earlier unmarked conversions by their old trumpet", () => {
    const saved = { id: "same-v3", kind: "reformat" as const, uploadedBy: "admin", parts: [trumpet(candidate.origin)] };
    expect(isConversionOf(saved, candidate, user.uid)).toBe(true);
    expect(isConversionOf({ ...saved, uploadedBy: "other" }, candidate, user.uid)).toBe(false);
    expect(isConversionOf({ ...saved, parts: [trumpet({ ...candidate.origin, baseRevisionId: "book-v0" })] }, candidate, user.uid)).toBe(false);
    expect(isConversionOf({ ...saved, kind: undefined }, candidate, user.uid)).toBe(false);
  });

  it("does not take someone's reformat of a conversion for the run's output", () => {
    const reformat = { id: "same-v4", reformatOf: "same-v3", kind: "reformat" as const, uploadedBy: "admin" };
    expect(isConversionOf({ ...reformat, positionConversion: marker, parts: [] }, candidate, user.uid)).toBe(false);
    expect(isConversionOf({ ...reformat, parts: [trumpet(candidate.origin)] }, candidate, user.uid)).toBe(false);
  });

  it("renders again when the book already pins the conversion from a finished run", () => {
    const saved = { id: "same-v3", positionConversion: marker, parts: [], uploadedBy: "admin" };
    expect(isConversionOf(saved, { ...candidate, currentPin: "same-v3" }, user.uid)).toBe(false);
  });
});
