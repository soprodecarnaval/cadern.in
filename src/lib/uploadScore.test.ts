import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "firebase/auth";
import type { ParsedScore } from "./parseUploadedFiles";
import type { UploadTarget } from "./uploadTarget";
import { uploadScore } from "./uploadScore";
import { commitScoreRevision, createScore } from "./db";
import { ref, uploadBytes } from "firebase/storage";

vi.mock("../firebase", () => ({ storage: {} }));
vi.mock("firebase/storage", () => ({
  ref: vi.fn((_storage: unknown, path: string) => ({ fullPath: path })),
  uploadBytes: vi.fn().mockResolvedValue({}),
  getDownloadURL: vi.fn().mockResolvedValue("https://example.com/asset"),
}));
vi.mock("./db", () => ({
  commitScoreRevision: vi.fn().mockResolvedValue(undefined),
  createScore: vi.fn().mockResolvedValue(undefined),
  createProject: vi.fn(), getProject: vi.fn(), softDeleteScore: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
});
const user = { uid: "editor" } as User;
const parsed: ParsedScore = {
  title: "Abre Alas", composer: "", sub: "", tags: [], warnings: [],
  parts: [{ name: "Trompete", basename: "trompete", instrument: "trompete", svg: ["parts/trompete-1.svg"], midi: "parts/trompete.midi" }],
  fileMap: new Map(["mscz", "metajson", "midi", "parts/trompete-1.svg", "parts/trompete.midi"].map(key => [key, new File(["x"], key)])),
};

describe("project-scoped score uploads", () => {
  it("stores matched audio and timing with the part revision", async () => {
    const playback = { midi: "playback/trompete-playback.midi", timing: "playback/trompete-timing.json" };
    const arrangement = { svg: ["arrangement/arrangement-1.svg"], playback: { midi: "arrangement/full-playback.midi", timing: "arrangement/full-timing.json" } };
    const assets = [...Object.values(playback), ...arrangement.svg, ...Object.values(arrangement.playback)];
    const score: ParsedScore = {
      ...parsed,
      parts: [{ ...parsed.parts[0], playback }],
      arrangement,
      fileMap: new Map([...parsed.fileMap, ...assets.map(key => [key, new File(["x"], key)] as const)]),
    };
    const identity = await uploadScore(score, "destination", { kind: "new", scoreId: "new-score" }, user);
    const revision = vi.mocked(commitScoreRevision).mock.calls[0][2];
    const stored = revision.parts[0];
    const base = `projects/destination/scores/new-score/${identity.revisionId}`;
    expect(stored.playback).toEqual({
      midi: { path: `${base}/${playback.midi}`, url: "https://example.com/asset" },
      timing: { path: `${base}/${playback.timing}`, url: "https://example.com/asset" },
    });
    expect(revision.arrangement?.svg[0].path).toBe(`${base}/arrangement/arrangement-1.svg`);
    expect(revision.arrangement?.playback?.timing.path).toBe(`${base}/arrangement/full-timing.json`);
    expect(stored.midi.path).toBe(`${base}/parts/trompete.midi`);
  });

  it("gzips text files only when asked", async () => {
    const page = `<svg>${"<g/>".repeat(100)}</svg>`;
    const score: ParsedScore = {
      ...parsed,
      fileMap: new Map([
        ["mscz", new File([page], "score.mscz", { type: "application/octet-stream" })],
        ["parts/trompete-1.svg", new File([page], "trompete-1.svg", { type: "image/svg+xml" })],
      ]),
    };
    const sent = () => new Map(vi.mocked(uploadBytes).mock.calls.map(([target, bytes, metadata]) =>
      [(target as unknown as { fullPath: string }).fullPath.split("/").pop(), { size: (bytes as ArrayBuffer | Uint8Array).byteLength, metadata }]));
    await uploadScore(score, "destination", { kind: "new", scoreId: "new-score" }, user, { compressText: true });
    expect(sent().get("trompete-1.svg")).toEqual({ size: expect.any(Number) as number, metadata: { contentType: "image/svg+xml", contentEncoding: "gzip" } });
    expect(sent().get("trompete-1.svg")!.size).toBeLessThan(page.length);
    expect(sent().get("score.mscz")).toEqual({ size: page.length, metadata: { contentType: "application/octet-stream" } });
    vi.mocked(uploadBytes).mockClear();
    await uploadScore(score, "destination", { kind: "new", scoreId: "new-score" }, user);
    expect(sent().get("trompete-1.svg")).toEqual({ size: page.length, metadata: { contentType: "image/svg+xml" } });
  });

  it("points at linked files without uploading them", async () => {
    const base = { path: "projects/destination/scores/abre/v1/parts/flauta-1.svg", url: "https://example.com/v1-flauta" };
    const midi = { path: "projects/destination/scores/abre/v1/score.midi", url: "https://example.com/v1-midi" };
    const score: ParsedScore = {
      ...parsed,
      parts: [...parsed.parts, { name: "Flauta", basename: "flauta", instrument: "flauta", svg: ["parts/flauta-1.svg"], midi: "parts/trompete.midi" }],
      fileMap: new Map([...parsed.fileMap].filter(([key]) => key !== "midi")),
      linked: new Map([["parts/flauta-1.svg", base], ["midi", midi]]),
    };
    await uploadScore(score, "destination", { kind: "version", scoreId: "abre", title: "Abre Alas" }, user);
    expect(uploadBytes).toHaveBeenCalledTimes(4);
    const revision = vi.mocked(commitScoreRevision).mock.calls[0][2];
    expect(revision.parts[1].svg).toEqual([base]);
    expect(revision.midi).toEqual(midi);
  });

  it("saves what a reformat keeps from its base version", async () => {
    const file = { path: "old", url: "https://example.com/old" };
    const legacyTrumpet = { svg: [file], midi: file, origin: { songbookId: "book", baseRevisionId: "b1" } };
    const positionConversion = { songbookId: "book", baseRevisionId: "b1", sourceRevisionId: "v3" };
    await uploadScore({ ...parsed, parts: [{ ...parsed.parts[0], legacyTrumpet }], reformatOf: "v4", positionConversion },
      "destination", { kind: "version", scoreId: "abre", title: "Abre Alas" }, user, { kind: "reformat" });
    const revision = vi.mocked(commitScoreRevision).mock.calls[0][2];
    expect(revision).toMatchObject({ kind: "reformat", reformatOf: "v4", positionConversion });
    expect(revision.parts[0].legacyTrumpet).toEqual(legacyTrumpet);
  });

  it.each<UploadTarget>([
    { kind: "new", scoreId: "new-score" },
    { kind: "version", scoreId: "legacy-score-id", title: "Abre Alas" },
    { kind: "fork", scoreId: "fork-score", sourceTitle: "Abre Alas", sourceProjectTitle: "Other", source: { projectId: "other", scoreId: "original", revisionId: "r1" } },
  ])("uses the destination project's namespace for $kind uploads", async target => {
    const identity = await uploadScore(parsed, "destination", target, user);
    const base = `projects/destination/scores/${target.scoreId}/${identity.revisionId}`;
    const paths = vi.mocked(ref).mock.calls.map(call => call[1]);
    expect(paths).toEqual([
      `${base}/score.mscz`, `${base}/score.metajson`, `${base}/score.midi`,
      `${base}/parts/trompete-1.svg`, `${base}/parts/trompete.midi`,
    ]);
    expect(uploadBytes).toHaveBeenCalledTimes(5);
    const revision = vi.mocked(commitScoreRevision).mock.calls[0][2];
    expect(revision.mscz.path).toBe(`${base}/score.mscz`);
    expect(revision.parts[0].svg[0].path).toBe(`${base}/parts/trompete-1.svg`);
    expect(revision.parts[0].midi.path).toBe(`${base}/parts/trompete.midi`);
    expect(createScore).toHaveBeenCalledTimes(target.kind === "version" ? 0 : 1);
  });
});
