import { describe, expect, it } from "vitest";
import type { ScoreViewModel } from "../../types/viewModels";
import {
  appendedToRevision,
  fromSongbookRevision,
  hasNewerVersion,
  numberSongbookItems,
  pinnedToRevision,
  repinNote,
  repinnedContent,
  songbookScore,
  songbookScoreVersionLabel,
  songbookSection,
  toSongbookRevisionContent,
} from "./songbook";

const score = (id: string, revisionId = `${id}-r1`) =>
  ({
    id,
    title: id,
    latestRevision: { id: revisionId },
  }) as unknown as ScoreViewModel;

describe("numberSongbookItems", () => {
  it("numbers scores by position, skipping sections", () => {
    const a = songbookScore(score("a"));
    const b = songbookScore(score("b"));
    const section = songbookSection("S");
    expect(numberSongbookItems([a, section, b])).toEqual([
      { ...a, index: 1 },
      section,
      { ...b, index: 2 },
    ]);
  });
});

describe("toSongbookRevisionContent", () => {
  it("numbers scores only and pins each to its shown revision", () => {
    const content = toSongbookRevisionContent([
      songbookSection("Marchinhas"),
      songbookScore(score("a")),
      songbookScore(score("b", "b-r7")),
      songbookSection("Sambas"),
      songbookScore(score("c")),
    ]);
    expect(content.entries).toEqual([
      { type: "section", title: "Marchinhas", order: 0 },
      { type: "score", scoreId: "a", order: 1, index: 1 },
      { type: "score", scoreId: "b", order: 2, index: 2 },
      { type: "section", title: "Sambas", order: 3 },
      { type: "score", scoreId: "c", order: 4, index: 3 },
    ]);
    expect(content.pins).toEqual({ a: "a-r1", b: "b-r7", c: "c-r1" });
    expect(content.covers).toEqual({});
  });

  it("rejects a score that appears twice", () => {
    expect(() =>
      toSongbookRevisionContent([
        songbookScore(score("a")),
        songbookScore(score("a")),
      ]),
    ).toThrow();
  });
});

describe("fromSongbookRevision", () => {
  it("restores list order, numbers and deletions, and skips missing scores", () => {
    const a = score("a");
    const b = score("b");
    const items = fromSongbookRevision(
      {
        entries: [
          { type: "score", scoreId: "missing", order: 3, index: 3 },
          { type: "score", scoreId: "b", order: 2, index: 2 },
          { type: "score", scoreId: "a", order: 1, index: 1 },
          { type: "section", title: "S", order: 0 },
        ],
      },
      new Map([
        ["a", { score: a, deleted: false }],
        ["b", { score: b, deleted: true }],
      ]),
    );
    expect(items).toEqual([
      songbookSection("S"),
      { ...songbookScore(a), index: 1, deleted: false },
      { ...songbookScore(b), index: 2, deleted: true },
    ]);
  });
});

describe("newer versions", () => {
  const pinned = (id: string, latest: string, deleted = false) => ({
    ...songbookScore(score(id, `${id}-r1`)),
    latestRevisionId: latest,
    deleted,
  });

  it("flags pins behind the score's latest version, unless deleted", () => {
    expect(hasNewerVersion(pinned("a", "a-r1"))).toBe(false);
    expect(hasNewerVersion(pinned("a", "a-r2"))).toBe(true);
    expect(hasNewerVersion(pinned("a", "a-r2", true))).toBe(false);
  });

  it("re-pins only the requested stale scores, keeping entries and covers", () => {
    const current = {
      entries: [{ type: "score" as const, scoreId: "a", order: 0, index: 1 }],
      pins: { a: "a-r1", b: "b-r1", c: "c-r1" },
      covers: {},
    };
    const items = [
      pinned("a", "a-r2"),
      pinned("b", "b-r3"),
      pinned("c", "c-r1"),
    ];
    const { content, note } = repinnedContent(current, items, ["a", "c"]);
    expect(content).toEqual({
      ...current,
      pins: { a: "a-r2", b: "b-r1", c: "c-r1" },
    });
    expect(note).toBe("atualiza: a");
  });

  it("saves the note given, trimmed, instead of the automatic one", () => {
    const current = { entries: [], pins: { a: "a-r1" }, covers: {} };
    const items = [pinned("a", "a-r2")];
    expect(
      repinnedContent(current, items, ["a"], "  Para o ensaio  ").note,
    ).toBe("Para o ensaio");
  });

  it("falls back to the automatic note when the one given is blank", () => {
    const current = { entries: [], pins: { a: "a-r1", b: "b-r1" }, covers: {} };
    const items = [pinned("a", "a-r2"), pinned("b", "b-r2")];
    expect(repinnedContent(current, items, ["a", "b"], "   ").note).toBe(
      "atualiza: a, b",
    );
  });

  it("names the scores in the automatic note", () => {
    expect(repinNote(["Cidade Maravilhosa", "Mamãe Eu Quero"])).toBe(
      "atualiza: Cidade Maravilhosa, Mamãe Eu Quero",
    );
  });
});

describe("songbook score version labels", () => {
  const item = {
    ...songbookScore({ ...score("a"), projectId: "own", projectTitle: "Same title", latestRevision: { ...score("a").latestRevision, revisionNumber: 5 } }),
    revision: { ...score("a", "pinned-r2").latestRevision, revisionNumber: 2 },
    latestRevisionId: "latest-r5",
  };

  it("uses the explicit pin instead of latest for its version", () => {
    expect(songbookScoreVersionLabel(item, "own")).toBe("v2");
  });

  it("uses project identity, even with duplicate or unavailable titles", () => {
    expect(songbookScoreVersionLabel(item, "another")).toBe("own/v2");
    expect(songbookScoreVersionLabel({ ...item, score: { ...item.score, projectTitle: "" } }, "another")).toBe("own/v2");
  });

  it("keeps the pinned label for deleted entries", () => {
    expect(songbookScoreVersionLabel({ ...item, deleted: true }, "own")).toBe("v2");
  });

  it("uses the loaded pin when no explicit revision override exists", () => {
    expect(songbookScoreVersionLabel({ ...item, revision: undefined }, "own")).toBe("v5");
  });
});

describe("pinnedToRevision", () => {
  it("pins the given score to the given revision, leaving other pins alone", () => {
    const current = {
      entries: [{ type: "score" as const, scoreId: "a", order: 0, index: 1 }],
      pins: { a: "a-r1", b: "b-r1" },
      covers: {},
    };
    const { content, note } = pinnedToRevision(current, "a", "a-r2", "Música A");
    expect(content).toEqual({ ...current, pins: { a: "a-r2", b: "b-r1" } });
    expect(note).toBe("atualiza: Música A");
  });
});

describe("appendedToRevision", () => {
  it("adds the score at the end, numbered after the last one", () => {
    const current = {
      entries: [
        { type: "score" as const, scoreId: "a", order: 0, index: 1 },
        { type: "section" as const, title: "Bis", order: 1 },
        { type: "score" as const, scoreId: "b", order: 2, index: 2 },
      ],
      pins: { a: "a-r1", b: "b-r1" },
      covers: {},
    };
    const { content, note } = appendedToRevision(current, "c", "c-r1", "Música C");
    expect(content.entries.at(-1)).toEqual({ type: "score", scoreId: "c", order: 3, index: 3 });
    expect(content.entries.slice(0, 3)).toEqual(current.entries);
    expect(content.pins).toEqual({ a: "a-r1", b: "b-r1", c: "c-r1" });
    expect(note).toBe("adiciona: Música C");
  });

  it("starts an empty songbook at number 1", () => {
    const { content } = appendedToRevision({ entries: [], pins: {}, covers: {} }, "c", "c-r1", "C");
    expect(content.entries).toEqual([{ type: "score", scoreId: "c", order: 0, index: 1 }]);
  });

  it("only re-pins a score already in the songbook", () => {
    const current = {
      entries: [{ type: "score" as const, scoreId: "a", order: 0, index: 1 }],
      pins: { a: "a-r1" },
      covers: {},
    };
    const { content, note } = appendedToRevision(current, "a", "a-r2", "Música A");
    expect(content).toEqual({ ...current, pins: { a: "a-r2" } });
    expect(note).toBe("atualiza: Música A");
  });
});
