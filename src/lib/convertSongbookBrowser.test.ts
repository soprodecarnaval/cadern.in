import type { User } from "firebase/auth";
import { describe, expect, it, vi } from "vitest";
import type { Candidate, ConversionServices } from "./convertSongbook";

const run = vi.hoisted(() => ({ steps: (_services: ConversionServices<unknown>) => Promise.resolve() }));
vi.mock("./convertSongbook", async (actual) => ({
  ...await actual<typeof import("./convertSongbook")>(),
  convertSongbook: async (_snapshot: unknown, _user: unknown, services: ConversionServices<unknown>) => {
    await run.steps(services);
    return { converted: [], outsideBase: [] };
  },
}));
vi.mock("./db", () => ({ getScore: vi.fn(() => Promise.resolve(null)), getScoreRevision: vi.fn() }));
vi.mock("./uploadTarget", () => ({ resolveUploadTarget: vi.fn() }));
vi.mock("./scoreEngine", () => ({ loadScoreLibrary: vi.fn() }));
vi.mock("./scoreRender/reformatPositions", () => ({
  reformatPositions: vi.fn(() => Promise.resolve({ kind: "rendered", parsed: {} })),
}));
vi.mock("./scoreRender/reformatSource", () => ({
  downloadReformatSource: vi.fn(() => Promise.resolve({})),
  fetchLegacyPages: vi.fn(() => Promise.resolve(new Map())),
}));
vi.spyOn(console, "info").mockImplementation(() => undefined);
vi.spyOn(console, "table").mockImplementation(() => undefined);

const { convertSongbookInBrowser } = await import("./convertSongbookBrowser");
const { resolveUploadTarget } = await import("./uploadTarget");
const { reformatPositions } = await import("./scoreRender/reformatPositions");

const user = { uid: "admin" } as User;
const snapshot = { songbookId: "bloco~caderno", revisionId: "book-v2", isPublished: false };
const candidate = {
  currentId: "samba",
  score: { id: "samba", title: "Samba" },
  source: { id: "samba-v1", mscz: { url: "/samba.mscz" }, parts: [] },
  origin: { songbookId: snapshot.songbookId, baseRevisionId: "book-v1" },
} as unknown as Candidate;
const target = { kind: "fork", scoreId: "samba", source: { scoreId: "samba", revisionId: "samba-v1" } };

describe("convertSongbookInBrowser", () => {
  it("looks up the next score's upload target while the engine works on the current one", async () => {
    let resolveTarget!: (value: unknown) => void;
    vi.mocked(resolveUploadTarget).mockReturnValueOnce(new Promise((resolve) => {resolveTarget = resolve;}) as never);
    run.steps = async (services) => {
      services.prefetch?.(candidate, "convert", "bloco");
      expect(resolveUploadTarget).toHaveBeenCalledOnce();
      const prepared = services.prepare(candidate, "bloco", user);
      resolveTarget(target);
      await expect(prepared).resolves.toMatchObject({ kind: "rendered", target });
    };
    await convertSongbookInBrowser(snapshot, user);
    expect(resolveUploadTarget).toHaveBeenCalledOnce();
    expect(reformatPositions).toHaveBeenCalledOnce();
  });

  it("reports a lookahead that failed when that score is prepared, and looks it up again next time", async () => {
    vi.mocked(resolveUploadTarget).mockClear().mockRejectedValueOnce(new Error("sem rede")).mockResolvedValueOnce(target as never);
    run.steps = async (services) => {
      services.prefetch?.(candidate, "convert", "bloco");
      await expect(services.prepare(candidate, "bloco", user)).rejects.toThrow("sem rede");
      await expect(services.prepare(candidate, "bloco", user)).resolves.toMatchObject({ kind: "rendered" });
    };
    await convertSongbookInBrowser(snapshot, user);
    expect(resolveUploadTarget).toHaveBeenCalledTimes(2);
  });
});
