import type { User } from "firebase/auth";
import { describe, expect, it, vi } from "vitest";
import { convertSongbook, isConversionOf, type Candidate, type ConversionServices } from "./convertSongbook";

const user = { uid: "admin" } as User;
const snapshot = { songbookId: "bloco~caderno", revisionId: "book-v2", isPublished: true };
const cover = { trompete: { path: "new-cover", url: "/new-cover" } };
const print = { fallbacks: [], backSheetPageNumber: true, antiAssedioPages: false };
const section = { type: "section" as const, title: "Ordem nova", order: 0 };
const entry = (scoreId: string, index: number) => ({ type: "score" as const, scoreId, order: index, index });

function fixture() {
  const current = {
    id: "book-v2", revisionNumber: 2, fingeringBaseRevisionId: "book-v1", covers: cover, print,
    entries: [section, entry("new-song", 1), entry("local-fork", 2), entry("same-score", 3)],
    pins: { "new-song": "new-v1", "local-fork": "local-v2", "same-score": "same-v2" },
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
  const getScoreRevision = vi.fn((id: string, revisionId: string) =>
    Promise.resolve({ id: revisionId, scoreId: id })) as unknown as ConversionServices["getScoreRevision"];
  const services: Services = {
    getSongbookById,
    getSongbookRevision: vi.fn((_id: string, rev: string) => Promise.resolve(rev === current.id ? current : base)) as unknown as ConversionServices["getSongbookRevision"],
    getScore: vi.fn((id: string) => Promise.resolve({
      id, title: id, projectId: id === "foreign-score" ? "other" : "bloco",
      ...(id === "local-fork" ? { forkedFrom: { scoreId: "foreign-score" } } : {}),
    })) as unknown as ConversionServices["getScore"],
    getScoreRevision, getMemberRole, check, prefetch, prepare, store, createSongbookRevision,
  };
  return { services, book, current, store, prepare, prefetch, check, getMemberRole, getScoreRevision, createSongbookRevision };
}

describe("convertSongbook", () => {
  it("uses v1 score pins on a rerun but carries the current structure and added songs into v3", async () => {
    const { services, current, getScoreRevision, createSongbookRevision } = fixture();
    const result = await convertSongbook(snapshot, user, services);
    expect(result).toEqual({
      revisionId: "book-v3", converted: ["foreign-score", "same-score"], outsideBase: ["new-song"],
    });
    expect(getScoreRevision).toHaveBeenNthCalledWith(1, "foreign-score", "foreign-v1");
    expect(getScoreRevision).toHaveBeenNthCalledWith(2, "same-score", "same-v1");
    expect(createSongbookRevision).toHaveBeenCalledWith(snapshot.songbookId, {
      entries: current.entries, covers: cover, print, fingeringBaseRevisionId: "book-v1",
      pins: { "new-song": "new-v1", "local-fork": "local-fork-v3", "same-score": "same-score-v3" },
    }, {
      createdBy: user.uid, expected: { revisionId: "book-v2", isPublished: true },
      note: "Piratas por posição (base: v1)",
    });
    expect(current.pins["same-score"]).toBe("same-v2");
  });

  it("records the current revision as the base on the first successful run", async () => {
    const { services, current, createSongbookRevision } = fixture();
    const first = { ...current, fingeringBaseRevisionId: undefined };
    vi.mocked(services.getSongbookRevision).mockResolvedValue(first as unknown as NonNullable<Awaited<ReturnType<ConversionServices["getSongbookRevision"]>>>);
    await convertSongbook(snapshot, user, services);
    expect(createSongbookRevision).toHaveBeenCalledWith(snapshot.songbookId,
      expect.objectContaining({ fingeringBaseRevisionId: current.id }), expect.anything());
  });

  it("does no writes on a preflight error or when there is nothing eligible", async () => {
    const { services, check, store, createSongbookRevision } = fixture();
    check.mockRejectedValueOnce(new Error("parte ambígua"));
    await expect(convertSongbook(snapshot, user, services)).rejects.toThrow("local-fork: parte ambígua");
    check.mockResolvedValue(false);
    await expect(convertSongbook(snapshot, user, services)).resolves.toMatchObject({ converted: [] });
    expect(store).not.toHaveBeenCalled();
    expect(createSongbookRevision).not.toHaveBeenCalled();
  });

  it("requires a project administrator", async () => {
    const { services, getMemberRole, store } = fixture();
    getMemberRole.mockResolvedValue("editor");
    await expect(convertSongbook(snapshot, user, services)).rejects.toThrow("Apenas administradores");
    expect(store).not.toHaveBeenCalled();
  });

  it("preserves the book and reports already-written scores when a later upload fails", async () => {
    const { services, store, createSongbookRevision } = fixture();
    store.mockResolvedValueOnce({ scoreId: "local-fork", revisionId: "fork-v3" }).mockRejectedValueOnce(new Error("envio falhou"));
    await expect(convertSongbook(snapshot, user, services)).rejects.toThrow("Versões de partituras já gravadas: foreign-score.");
    expect(createSongbookRevision).not.toHaveBeenCalled();
  });

  it("fetches the next score ahead while checking the current one", async () => {
    const { services, check, prefetch } = fixture();
    await convertSongbook(snapshot, user, services);
    expect(check.mock.calls.map(([candidate]) => candidate.currentId)).toEqual(["local-fork", "same-score"]);
    expect(prefetch.mock.calls.map(([candidate, pass]) => [candidate.currentId, pass])).toEqual([["same-score", "check"], ["same-score", "convert"]]);
    expect(prefetch.mock.invocationCallOrder[0]).toBeLessThan(check.mock.invocationCallOrder[0]);
  });

  it("fetches the next score ahead while preparing the current one", async () => {
    const { services, prepare, prefetch } = fixture();
    await convertSongbook(snapshot, user, services);
    const convertPrefetch = prefetch.mock.invocationCallOrder[prefetch.mock.calls.findIndex(([, pass]) => pass === "convert")];
    expect(convertPrefetch).toBeLessThan(prepare.mock.invocationCallOrder[0]);
    expect(prepare.mock.calls.map(([candidate]) => candidate.currentId)).toEqual(["local-fork", "same-score"]);
  });

  it("prepares the next score while the previous one is still uploading", async () => {
    const { services, store, prepare, createSongbookRevision } = fixture();
    let finishUpload!: () => void;
    store.mockImplementationOnce((candidate) => new Promise((resolve) => {
      finishUpload = () => resolve({ scoreId: candidate.currentId, revisionId: "fork-v3" });
    }));
    const run = convertSongbook(snapshot, user, services);
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledTimes(2));
    expect(createSongbookRevision).not.toHaveBeenCalled();
    finishUpload();
    await expect(run).resolves.toMatchObject({ revisionId: "book-v3", converted: ["foreign-score", "same-score"] });
  });

  it("does not advance the book if publication changes during an upload", async () => {
    const { services, book, store, createSongbookRevision } = fixture();
    store.mockImplementationOnce(() => {
      book.isPublished = false;
      return Promise.resolve({ scoreId: "local-fork", revisionId: "fork-v3" });
    });
    await expect(convertSongbook(snapshot, user, services)).rejects.toThrow("O caderninho mudou");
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

  it("renders again when the book already pins the conversion from a finished run", () => {
    const saved = { id: "same-v3", positionConversion: marker, parts: [], uploadedBy: "admin" };
    expect(isConversionOf(saved, { ...candidate, currentPin: "same-v3" }, user.uid)).toBe(false);
  });
});
