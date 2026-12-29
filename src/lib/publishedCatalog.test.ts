import { Timestamp } from "firebase/firestore";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectDoc, ScoreDoc, ScoreRevisionDoc } from "../../types/docs";
import { buildCatalog, type StoredDoc } from "../../functions/src/publishedCatalog";
import type { WithId } from "./db";
import { fetchPublishedCatalog, parsePublishedCatalog } from "./publishedCatalog";
import { buildPublishedCollection, collectionOf } from "./publishedCollection";
import { toScoreViewModel } from "./viewModels";

vi.mock("../firebase", () => ({ storage: { app: { options: { storageBucket: "bucket" } } } }));

const time = (ms: number) => Timestamp.fromMillis(ms);
const file = (path: string) => ({ path, url: `https://files/${path}` });
const project = (id: string, deleted = false): WithId<ProjectDoc> => ({
  id, title: `Projeto ${id}`, slug: id, memberIds: [], createdAt: time(1), deletedAt: deleted ? time(2) : null,
});
const score = (id: string, extra: Partial<ScoreDoc> = {}): WithId<ScoreDoc> => ({
  id, projectId: "bh", title: id, composer: "", sub: "", tags: ["axé"], uploadedBy: "u",
  latestRevisionId: "draft", createdAt: time(1), deletedAt: null,
  published: { revisionId: `${id}-r1`, songbookIds: [] }, ...extra,
});
const from = (scoreId: string) => ({ forkedFrom: { scoreId, revisionId: "r", projectId: "bh" } });
const revision = (id: string): WithId<ScoreRevisionDoc> => ({
  id, revisionNumber: 2, uploadedBy: "u", uploadedAt: time(3), notes: "n", slug: "s",
  mscz: file("a.mscz"), metajson: file("a.json"), midi: file("a.midi"),
  parts: [{ name: "Trompete", instrument: "trompete", svg: [file("1.svg")], midi: file("t.midi"),
    playback: { midi: file("p.midi"), timing: file("p.json") },
    legacyTrumpet: { svg: [file("old.svg")], midi: file("old.midi"), origin: { songbookId: "b", baseRevisionId: "r" } } }],
  arrangement: { svg: [file("full.svg")] },
  positionConversion: { songbookId: "b", baseRevisionId: "r", sourceRevisionId: "s" },
});

const projects = [project("bh"), project("garota"), project("morto", true)];
const scores = [
  score("root", { cachedMetadata: { title: "Raiz", composer: "x", arranger: "y", sub: "", tags: [] } }),
  score("hidden", { published: null, ...from("root") }),
  score("deleted", { deletedAt: time(9), ...from("hidden") }),
  score("leaf", { ...from("deleted"), metadataOverride: { title: "Folha" } }),
  score("sibling-b", { ...from("root"), createdAt: time(4) }),
  score("other-project", { projectId: "garota", ...from("leaf") }),
  score("dead-project", { projectId: "morto" }),
  score("no-revision", from("leaf")),
  score("unrelated-draft", { published: null }),
  score("alone"),
];
const readRevision = (scoreId: string, id: string) =>
  Promise.resolve(scoreId === "no-revision" ? null : revision(id));

const asStored = (docs: { id: string }[]): StoredDoc[] =>
  (docs as WithId<object>[]).map(({ id, ...data }) => ({ id, data }));

/** The file as a browser gets it: built by the function, through JSON. */
async function catalogJson(): Promise<Record<string, unknown>> {
  const catalog = await buildCatalog(5, asStored(projects), asStored(scores), (refs) =>
    Promise.all(refs.map(async ({ scoreId, revisionId }) =>
      (await readRevision(scoreId, revisionId)) ?? undefined)), null);
  return JSON.parse(JSON.stringify(catalog)) as Record<string, unknown>;
}

afterEach(() => { vi.unstubAllGlobals(); });

describe("published catalog", () => {
  it("gives the same collection as reading Firestore", async () => {
    const expected = await buildPublishedCollection(projects, scores, readRevision);
    expect(expected.allScores).toHaveLength(5);
    expect(expected.searchScores.map((s) => s.id)).toEqual(["leaf", "other-project", "alone"]);
    expect(parsePublishedCatalog(await catalogJson())).toEqual(expected);
  });

  it("loads only the missing ancestors without changing the previous search results", async () => {
    const known = scores.filter((doc) => doc.published);
    const readParents = vi.fn((ids: string[]) => Promise.resolve(new Map(
      ids.map((id) => [id, scores.find((doc) => doc.id === id)?.forkedFrom?.scoreId]),
    )));
    // Original full-scan grouping, independent of the new ancestry traversal.
    const available = (await Promise.all(scores.map(async (doc) => {
      const project = projects.find((p) => p.id === doc.projectId);
      if (!project || project.deletedAt || doc.deletedAt || !doc.published) { return []; }
      const rev = await readRevision(doc.id, doc.published.revisionId);
      return rev ? [{ doc, score: toScoreViewModel(doc, rev, project.title) }] : [];
    }))).flat();
    const expected = collectionOf(available, scores);
    const read = vi.fn(readRevision);

    expect(await buildPublishedCollection(projects, known, read, readParents)).toEqual(expected);
    expect(readParents).toHaveBeenCalledTimes(1);
    expect(readParents).toHaveBeenCalledWith(["hidden"]);
    expect(read.mock.calls.map(([id]) => id)).toEqual([
      "root", "leaf", "sibling-b", "other-project", "no-revision", "alone",
    ]);
  });

  it.each([
    ["another version", { version: 2 }],
    ["a missing list", { scores: undefined }],
    ["a malformed score", { scores: [{ id: "x" }] }],
  ])("refuses %s", async (_name, change) => {
    const json = { ...await catalogJson(), ...change };
    expect(() => parsePublishedCatalog(json)).toThrow();
  });

  it("downloads the public file without a token", async () => {
    const json = await catalogJson();
    const fetched = vi.fn(() => Promise.resolve(new Response(JSON.stringify(json))));
    vi.stubGlobal("fetch", fetched);
    expect((await fetchPublishedCatalog()).allScores).toHaveLength(5);
    expect(fetched.mock.calls).toEqual([[expect.stringMatching(/\/v0\/b\/bucket\/o\/catalog%2Fv1\.json\?alt=media$/)]]);
  });

  it("fails when the file is missing, so the caller can fall back", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(new Response("", { status: 404 })));
    await expect(fetchPublishedCatalog()).rejects.toThrow("404");
  });
});
