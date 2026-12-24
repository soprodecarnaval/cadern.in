import { Timestamp, type DocumentData } from "firebase-admin/firestore";
import { describe, expect, it, vi } from "vitest";
import {
  buildCatalog, projectChangesCatalog, scoreChangesCatalog, type RevisionRef,
} from "../src/publishedCatalog";

const at = (ms: number) => Timestamp.fromMillis(ms);
const project = (id: string, data: DocumentData = {}) =>
  ({ id, data: { title: `Project ${id}`, memberIds: ["m"], ...data } });
const score = (id: string, data: DocumentData = {}) => ({ id, data: {
  projectId: "A", title: id, composer: "c", sub: "", tags: ["axé"],
  uploadedBy: "u", latestRevisionId: "draft", createdAt: at(5),
  deletedAt: null, published: { revisionId: "r1", songbookIds: ["A~sb"] },
  ...data,
} });
const fork = (scoreId: string) =>
  ({ forkedFrom: { scoreId, revisionId: "r1", projectId: "A" } });
const read = () => vi.fn((refs: RevisionRef[]) =>
  Promise.resolve<(DocumentData | undefined)[]>(refs.map(() => ({
    revisionNumber: 1, uploadedBy: "u", uploadedAt: at(7), notes: "",
    parts: [], slug: "internal",
  }))));

describe("buildCatalog", () => {
  it("has only live published scores, at their published version", async () => {
    const readRevisions = read();
    const catalog = await buildCatalog(9, [
      project("A"), project("empty"), project("gone", { deletedAt: at(1) }),
    ], [
      score("shown"),
      score("draft", { published: null }),
      score("deleted", { deletedAt: at(1) }),
      score("hidden", { projectId: "gone" }),
      score("orphan", { projectId: "missing" }),
    ], readRevisions, null);
    expect(readRevisions.mock.calls).toEqual([
      [[{ scoreId: "shown", revisionId: "r1" }]],
    ]);
    expect(catalog).toEqual({
      version: 1,
      builtAt: 9,
      projects: [{ id: "A", title: "Project A" }],
      scores: [{
        id: "shown", projectId: "A", createdAt: 5, title: "shown",
        composer: "c", sub: "", tags: ["axé"],
        revision: { id: "r1", revisionNumber: 1, uploadedBy: "u",
          uploadedAt: 7, notes: "", parts: [] },
      }],
      parents: {},
    });
  });

  it("links forks through unpublished ancestors, by id only", async () => {
    const catalog = await buildCatalog(9, [project("A")], [
      score("root"),
      score("secret-mid",
        { published: null, title: "Secret", ...fork("root") }),
      score("leaf", fork("secret-mid")),
      score("secret-leaf", { published: null, ...fork("leaf") }),
      score("x", fork("y")),
      score("y", fork("x")),
    ], read(), null);
    expect(catalog.parents).toEqual(
      { "secret-mid": "root", "leaf": "secret-mid", "x": "y", "y": "x" });
    expect(JSON.stringify(catalog)).not.toContain("Secret");
  });

  it("reads only versions the previous catalog lacks", async () => {
    const scores = [score("same"), score("moved")];
    const first = await buildCatalog(1, [project("A")], scores, read(), null);
    scores[1].data.published.revisionId = "r2";
    const readRevisions = read();
    const next = await buildCatalog(
      2, [project("A")], scores, readRevisions, first);
    expect(readRevisions.mock.calls).toEqual([
      [[{ scoreId: "moved", revisionId: "r2" }]],
    ]);
    expect(next.scores.map((s) => s.revision.id)).toEqual(["r1", "r2"]);
  });

  it("leaves out a score whose published version is missing", async () => {
    const catalog = await buildCatalog(1, [project("A")], [score("a")],
      (refs) => Promise.resolve(refs.map(() => undefined)), null);
    expect(catalog.scores).toEqual([]);
  });
});

describe("what triggers a rebuild", () => {
  const shown = score("s").data;
  it.each<[string, DocumentData | undefined, DocumentData | undefined,
    boolean]>([
      ["published", { ...shown, published: null }, shown, true],
      ["unpublished", shown, { ...shown, published: null }, true],
      ["deleted", shown, { ...shown, deletedAt: at(1) }, true],
      ["purged", shown, undefined, true],
      ["another version", shown,
        { ...shown, published: { revisionId: "r2" } }, true],
      ["metadata", shown, { ...shown, metadataOverride: { title: "n" } }, true],
      ["one more songbook", shown, { ...shown,
        published: { revisionId: "r1", songbookIds: ["a", "b"] } }, false],
      ["a draft upload", shown, { ...shown, latestRevisionId: "n" }, false],
      ["an unpublished score", { ...shown, published: null },
        { ...shown, published: null, title: "n" }, false],
      ["a new score", undefined, { ...shown, published: null }, false],
    ])("score: %s", (_name, before, after, expected) => {
      expect(scoreChangesCatalog(before, after)).toBe(expected);
    });

  const live = project("A").data;
  it.each<[string, DocumentData | undefined, DocumentData | undefined,
    boolean]>([
      ["renamed", live, { ...live, title: "n" }, true],
      ["deleted", live, { ...live, deletedAt: at(1) }, true],
      ["restored", { ...live, deletedAt: at(1) }, live, true],
      ["new member", live, { ...live, memberIds: ["m", "n"] }, false],
      ["created", undefined, live, false],
    ])("project: %s", (_name, before, after, expected) => {
      expect(projectChangesCatalog(before, after)).toBe(expected);
    });
});
