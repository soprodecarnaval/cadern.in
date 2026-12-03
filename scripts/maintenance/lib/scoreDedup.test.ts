import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { stampMsczIdentityBytes } from "../../../src/lib/msczIdentity";
import {
  decideMerges,
  rewriteSongbook,
  scoreFingerprints,
  type DedupScore,
  type ScoreFingerprints,
} from "./scoreDedup";

const mscz = (body: string, meta: Record<string, string> = {}) =>
  zipSync({
    "META-INF/container.xml": strToU8(
      '<container><rootfiles><rootfile full-path="song.mscx"/></rootfiles></container>',
    ),
    "song.mscx": strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>\n<museScore version="4.20">\n  <Score>\n${Object.entries(
        meta,
      )
        .map(([k, v]) => `    <metaTag name="${k}">${v}</metaTag>\n`)
        .join("")}    <Staff id="1">${body}</Staff>\n  </Score>\n</museScore>\n`,
    ),
  });

describe("scoreFingerprints", () => {
  const original = mscz("<Chord/>", { composer: "Ary" });

  it("matches a stamped copy on content but not on bytes", () => {
    const stamped = stampMsczIdentityBytes(original, { scoreId: "s", revisionId: "r" });
    const a = scoreFingerprints(original);
    const b = scoreFingerprints(stamped);
    expect(b.exact).not.toBe(a.exact);
    expect(b.content).toBe(a.content);
    expect(b.music).toBe(a.music);
  });

  it("matches different metadata only on music", () => {
    const a = scoreFingerprints(original);
    const b = scoreFingerprints(mscz("<Chord/>", { composer: "Ary Barroso" }));
    expect(b.content).not.toBe(a.content);
    expect(b.music).toBe(a.music);
  });

  it("tells different music apart", () => {
    const a = scoreFingerprints(original);
    const b = scoreFingerprints(mscz("<Rest/>", { composer: "Ary" }));
    expect(b.music).not.toBe(a.music);
  });

  it("rejects an archive without a score", () => {
    expect(() => scoreFingerprints(zipSync({ "a.txt": strToU8("x") }))).toThrow(
      /no \.mscx/,
    );
  });
});

const fp = (content: string, music = content): ScoreFingerprints => ({
  exact: content,
  content,
  music,
});
const score = (
  id: string,
  createdAt: string,
  latest: ScoreFingerprints,
  older: ScoreFingerprints[] = [],
): DedupScore => ({
  id,
  projectId: id.split("-")[0],
  title: id,
  createdAt,
  latestRevisionId: `${id}-latest`,
  revisions: [
    ...older.map((f, i) => ({ revisionId: `${id}-${i}`, isLatest: false, fp: f })),
    { revisionId: `${id}-latest`, isLatest: true, fp: latest },
  ],
});

describe("decideMerges", () => {
  it("keeps the oldest score as the original, whatever its project", () => {
    const { merges } = decideMerges([
      [
        score("carnaval-a", "2026-03-18T15:00:00Z", fp("x")),
        score("blocae-a", "2026-03-18T14:00:00Z", fp("x")),
      ],
    ]);
    expect(merges.map((m) => [m.original.id, m.copy.id, m.level])).toEqual([
      ["blocae-a", "carnaval-a", "content"],
    ]);
  });

  it("merges metadata-only differences at the music level", () => {
    const { merges } = decideMerges([
      [score("a-1", "1", fp("x", "m")), score("b-1", "2", fp("y", "m"))],
    ]);
    expect(merges[0].level).toBe("music");
  });

  it("skips a copy whose latest revision changed after copying", () => {
    const { merges, skipped } = decideMerges([
      [score("a-1", "1", fp("x")), score("b-1", "2", fp("z"), [fp("x")])],
    ]);
    expect(merges).toEqual([]);
    expect(skipped).toEqual([
      { copy: "b-1", original: "a-1", reason: "latest revisions differ musically" },
    ]);
  });

  it("skips excluded scores", () => {
    const { merges, skipped } = decideMerges(
      [[score("a-1", "1", fp("x")), score("b-1", "2", fp("x"))]],
      new Set(["b-1"]),
    );
    expect(merges).toEqual([]);
    expect(skipped[0].reason).toBe("excluded");
  });
});

describe("rewriteSongbook", () => {
  const originalOf = new Map([
    ["copy-a", { id: "orig-a", latestRevisionId: "ra" }],
    ["copy-b", { id: "orig-b", latestRevisionId: "rb" }],
  ]);

  it("returns null when no copy is used", () => {
    expect(
      rewriteSongbook(
        { entries: [{ type: "score", scoreId: "x", order: 0, index: 1 }], pins: { x: "1" } },
        originalOf,
      ),
    ).toBeNull();
  });

  it("swaps a copy in place, keeping order and number, and pins the original's latest", () => {
    const result = rewriteSongbook(
      {
        entries: [
          { type: "section", title: "Marchinhas", order: 0 },
          { type: "score", scoreId: "copy-a", order: 1, index: 1 },
          { type: "score", scoreId: "x", order: 2, index: 2 },
        ],
        pins: { "copy-a": "old", x: "1" },
      },
      originalOf,
    );
    expect(result?.entries).toEqual([
      { type: "section", title: "Marchinhas", order: 0 },
      { type: "score", scoreId: "orig-a", order: 1, index: 1 },
      { type: "score", scoreId: "x", order: 2, index: 2 },
    ]);
    expect(result?.pins).toEqual({ "orig-a": "ra", x: "1" });
    expect(result?.swaps).toEqual([{ from: "copy-a", to: "orig-a", pin: "ra" }]);
    expect(result?.dropped).toEqual([]);
  });

  it("drops a copy whose original is already there, keeping the original's pin", () => {
    const result = rewriteSongbook(
      {
        entries: [
          { type: "score", scoreId: "orig-a", order: 0, index: 1 },
          { type: "score", scoreId: "copy-a", order: 1, index: 2 },
        ],
        pins: { "orig-a": "older", "copy-a": "c" },
      },
      originalOf,
    );
    expect(result?.entries).toEqual([{ type: "score", scoreId: "orig-a", order: 0, index: 1 }]);
    expect(result?.pins).toEqual({ "orig-a": "older" });
    expect(result?.dropped).toEqual([{ scoreId: "copy-a", index: 2 }]);
  });

  it("keeps only the first of two copies of the same original", () => {
    const twoCopies = new Map([...originalOf, ["copy-a2", { id: "orig-a", latestRevisionId: "ra" }]]);
    const result = rewriteSongbook(
      {
        entries: [
          { type: "score", scoreId: "copy-a2", order: 1, index: 2 },
          { type: "score", scoreId: "copy-a", order: 0, index: 1 },
        ],
        pins: { "copy-a": "1", "copy-a2": "2" },
      },
      twoCopies,
    );
    expect(result?.entries).toEqual([{ type: "score", scoreId: "orig-a", order: 0, index: 1 }]);
    expect(result?.dropped).toEqual([{ scoreId: "copy-a2", index: 2 }]);
  });
});
