import { describe, expect, it, vi } from "vitest";
import type { ScoreMetadata, ScoreRevisionDoc } from "../../../types/docs";
import { DEFAULT_FORMATTING_PROFILE } from "../../../types/formattingProfile";
import { reformatPositions } from "./reformatPositions";
import { downloadReformatSource, openScoreParts, type DownloadedSource } from "./reformatSource";
import type { LibraryPool } from "./libraryPool";
import type { ScoreLibrary } from "../browserScore/types";

vi.mock("../scoreEngine", () => ({ loadScoreLibrary: vi.fn() }));
vi.mock("./reformatSource", () => ({ downloadReformatSource: vi.fn(), openScoreParts: vi.fn() }));
vi.mock("./positionConversion", () => ({
  positionConversionParts: () => ({ choices: [{ ordinal: 1 }], untouched: new Set(), profile: {} }),
}));

const file = (path: string) => ({ path, url: `https://scores.example/${path}` });
const revision = {
  mscz: file("score.mscz"),
  metajson: file("score.metajson"),
  midi: file("score.midi"),
  parts: [{ name: "Trompete", instrument: "trompete pirata", svg: [file("t.svg")], midi: file("t.midi") }],
} as unknown as ScoreRevisionDoc;
const source = {
  profile: DEFAULT_FORMATTING_PROFILE, parts: [], partPages: new Map(), musicXml: undefined,
  readArchive: () => Promise.resolve(new Uint8Array()), archive: new Uint8Array([1, 2, 3]),
} as DownloadedSource;

describe("reformatPositions", () => {
  it("opens the archive the job's source cache holds instead of downloading it", async () => {
    const dispose = vi.fn(() => Promise.resolve());
    vi.mocked(openScoreParts).mockResolvedValue({
      session: { dispose }, catalog: { parts: [] }, fromMusicXml: false,
    } as unknown as Awaited<ReturnType<typeof openScoreParts>>);
    const sources = { load: vi.fn(() => Promise.resolve(source)), drop: vi.fn() };
    const libraries = { get: vi.fn(() => Promise.resolve({} as ScoreLibrary)) } as unknown as LibraryPool;
    const legacyPages = { load: vi.fn(), drop: vi.fn() };
    const result = await reformatPositions(revision, { title: "Cilada" } as ScoreMetadata, "check", { sources, libraries, legacyPages });
    expect(result).toEqual({ kind: "ready" });
    expect(sources.load).toHaveBeenCalledWith(revision);
    expect(downloadReformatSource).not.toHaveBeenCalled();
    expect(vi.mocked(openScoreParts).mock.calls[0][1]).toEqual({ name: "Cilada.mscz", bytes: source.archive });
    expect(dispose).toHaveBeenCalled();
    expect(legacyPages.load).not.toHaveBeenCalled();
  });
});
