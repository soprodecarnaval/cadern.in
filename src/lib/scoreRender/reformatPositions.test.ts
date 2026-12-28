import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScoreMetadata, ScoreRevisionDoc } from "../../../types/docs";
import { DEFAULT_FORMATTING_PROFILE } from "../../../types/formattingProfile";
import { positionConversionParts } from "./positionConversion";
import { reformatPositions } from "./reformatPositions";
import { downloadReformatSource, openScoreParts, type DownloadedSource } from "./reformatSource";
import { renderForUpload } from "./renderForUpload";
import type { LibraryPool } from "./libraryPool";
import type { ScoreLibrary } from "../browserScore/types";
import type { RunSmartFormatting } from "../smartFormatting/types";

vi.mock("../scoreEngine", () => ({ loadScoreLibrary: vi.fn() }));
vi.mock("./reformatSource", () => ({ downloadReformatSource: vi.fn(), openScoreParts: vi.fn() }));
vi.mock("./renderForUpload", async (importOriginal) => ({
  ...await importOriginal<typeof import("./renderForUpload")>(),
  renderForUpload: vi.fn(() => Promise.resolve({ parsed: { title: "Cilada" } })),
}));
// Part 1 (trumpet) is converted; part 2 (flute) stays as saved.
vi.mock("./positionConversion", () => ({
  positionConversionParts: vi.fn(() => ({
    choices: [{ ordinal: 1, instrument: "trompete pirata" }, { ordinal: 2, instrument: "flauta" }],
    untouched: new Map([[2, {}]]),
    unmatched: [],
    legacyTrumpets: new Map(),
    converted: new Map([[1, {}]]),
    profile: { profileVersion: 1, parts: { "#1": { fingering: { enabled: true, notation: "positions" } } } },
  })),
}));

const file = (path: string) => ({ path, url: `https://scores.example/${path}` });
const revision = {
  mscz: file("score.mscz"),
  metajson: file("score.metajson"),
  midi: file("score.midi"),
  parts: [{ name: "Trompete", instrument: "trompete pirata", svg: [file("t.svg")], midi: file("t.midi") }],
} as unknown as ScoreRevisionDoc;
const source = {
  profile: DEFAULT_FORMATTING_PROFILE, formatting: null, parts: [], partPages: new Map(), musicXml: undefined,
  readArchive: () => Promise.resolve(new Uint8Array()), archive: new Uint8Array([1, 2, 3]),
} as DownloadedSource;
const trumpet = { id: "p1", ordinal: 1, name: "Trompete" };
const flute = { id: "p2", ordinal: 2, name: "Flauta" };
const page = '<svg xmlns="http://www.w3.org/2000/svg"><g id="mark" class="reh"><text>A</text></g></svg>';
const origin = { songbookId: "bloco~caderno", baseRevisionId: "book-v1" };

let session: { dispose: ReturnType<typeof vi.fn>; invalidate: ReturnType<typeof vi.fn> };
const job = () => {
  const library = { renderer: {} } as ScoreLibrary;
  const pool = {
    get: vi.fn(() => Promise.resolve(library)),
    release: vi.fn(() => Promise.resolve()),
    discard: vi.fn(() => Promise.resolve()),
  };
  return { sources: { load: vi.fn(() => Promise.resolve(source)), drop: vi.fn() }, libraries: pool as unknown as LibraryPool, pool, library };
};

beforeEach(() => {
  vi.stubGlobal("DOMParser", DOMParser);
  vi.stubGlobal("XMLSerializer", XMLSerializer);
  session = { dispose: vi.fn(() => Promise.resolve()), invalidate: vi.fn() };
  vi.mocked(openScoreParts).mockResolvedValue({
    session, catalog: { parts: [trumpet, flute] }, fromMusicXml: false,
  } as unknown as Awaited<ReturnType<typeof openScoreParts>>);
  vi.mocked(renderForUpload).mockClear();
});
afterEach(() => {vi.unstubAllGlobals();});

describe("reformatPositions", () => {
  it("opens the archive the job's source cache holds instead of downloading it", async () => {
    const legacyPages = { load: vi.fn(), drop: vi.fn() };
    const smartFormatting = vi.fn<RunSmartFormatting>();
    const { sources, libraries, pool, library } = job();
    const result = await reformatPositions(revision, { title: "Cilada" } as ScoreMetadata, "check", { sources, libraries, legacyPages, smartFormatting });
    expect(result).toEqual({ kind: "ready" });
    expect(sources.load).toHaveBeenCalledWith(revision);
    expect(downloadReformatSource).not.toHaveBeenCalled();
    expect(vi.mocked(openScoreParts).mock.calls[0][1]).toEqual({ name: "Cilada.mscz", bytes: source.archive });
    expect(session.dispose).toHaveBeenCalled();
    // Given back for the next score, so two scores at once each get their own engine.
    expect(pool.release).toHaveBeenCalledWith(library);
    expect(pool.discard).not.toHaveBeenCalled();
    expect(legacyPages.load).not.toHaveBeenCalled();
    expect(smartFormatting).not.toHaveBeenCalled();
  });

  it("adjusts the converted parts automatically and renders them with the sizes and marking moves", async () => {
    const smartFormatting = vi.fn<RunSmartFormatting>(async (_session, _parts, profile, { useProfile }) => {
      useProfile({ ...profile, parts: { ...profile.parts, "#1": { ...profile.parts?.["#1"], staffSize: 1.8 } } });
      return Promise.resolve({
        version: 3,
        parts: [{
          ordinal: 1,
          formatting: { staffSize: 1.8, fingering: { size: 1.05 } },
          pages: [{ page: 1, svg: page, moves: [{ id: "mark", x: 1, y: -2 }] }],
          unresolved: [],
          warnings: [],
        }],
      });
    });
    const result = await reformatPositions(revision, { title: "Cilada" } as ScoreMetadata, origin, { ...job(), smartFormatting });

    expect(result).toEqual({ kind: "rendered", parsed: { title: "Cilada" } });
    expect(smartFormatting).toHaveBeenCalledOnce();
    const [, parts, given] = smartFormatting.mock.calls[0];
    expect(parts).toEqual([{ part: trumpet, instrument: "trompete pirata" }]);
    expect(given.parts?.["#1"]?.fingering).toMatchObject({ enabled: true, notation: "positions" });
    // The engine redraws the part whose layout the adjustment changed, and only that one.
    expect(session.invalidate).toHaveBeenCalledWith({ kind: "part", partId: "p1" });
    expect(session.invalidate).not.toHaveBeenCalledWith({ kind: "part", partId: "p2" });

    const rendered = vi.mocked(renderForUpload).mock.calls[0][2];
    expect(rendered.parts?.["#1"]).toMatchObject({ staffSize: 1.8, fingering: { enabled: true, notation: "positions", size: 1.05 } });
    expect(rendered.manualOffsets?.["1"]).toEqual([expect.objectContaining({ target: { id: "mark" }, x: 1, y: -2 })]);
    expect(rendered.smartFormatting).toEqual({ version: 3, parts: [1] });
  });

  it("renders with the conversion's profile when the adjustment changes nothing", async () => {
    const smartFormatting = vi.fn<RunSmartFormatting>(() => Promise.resolve({
      version: 3, parts: [{ ordinal: 1, formatting: {}, pages: [{ page: 1, svg: page, moves: [] }], unresolved: [], warnings: [] }],
    }));
    await reformatPositions(revision, { title: "Cilada" } as ScoreMetadata, origin, { ...job(), smartFormatting });
    const rendered = vi.mocked(renderForUpload).mock.calls[0][2];
    expect(rendered.manualOffsets).toBeUndefined();
    expect(rendered.smartFormatting).toBeUndefined();
  });

  it("saves two trumpets with the same notes, one in each pirata, as one with its old page", async () => {
    const { positionConversionParts: actual } = await vi.importActual<typeof import("./positionConversion")>("./positionConversion");
    const saved = (name: string, fingeringNotation: "valves" | "positions") => ({ ...revision.parts[0], name, fingeringNotation });
    const valves = saved("Bb", "valves");
    const positions = saved("Bb - Pirata", "positions");
    const parts = [{ id: "p1", ordinal: 1, name: "Bb" }, { id: "p2", ordinal: 2, name: "Bb - Pirata" }];
    const xml = (second: string) => `<score-partwise>${["C", second].map((step, index) =>
      `<part id="P${index + 1}"><measure><note><pitch><step>${step}</step><octave>4</octave></pitch><duration>1</duration></note></measure></part>`).join("")}</score-partwise>`;
    const convert = async (second: string) => {
      vi.mocked(positionConversionParts).mockImplementationOnce(actual);
      const exportMusicXml = vi.fn(() => Promise.resolve({
        musicXml: xml(second), parts: parts.map((catalogPart, index) => ({ id: `P${index + 1}`, catalogPart })),
      }));
      vi.mocked(openScoreParts).mockResolvedValue({
        session: { ...session, exportMusicXml }, catalog: { parts, revision: 0 }, fromMusicXml: false,
      } as unknown as Awaited<ReturnType<typeof openScoreParts>>);
      const result = await reformatPositions({ ...revision, parts: [valves, positions] }, { title: "Alalaô" } as ScoreMetadata, origin, job());
      expect(result.kind).toBe("rendered");
      const [, , , choices, options] = vi.mocked(renderForUpload).mock.lastCall!;
      return { names: choices.map(({ name }) => name), legacy: [...options!.conversion!.legacyTrumpets], untouched: [...options!.conversion!.untouched] };
    };
    expect(await convert("C")).toEqual({ names: ["Bb - Pirata"], legacy: [[2, valves]], untouched: [[2, positions]] });
    expect(await convert("D")).toEqual({ names: ["Bb", "Bb - Pirata"], legacy: [[1, valves]], untouched: [[2, positions]] });
  });
});
