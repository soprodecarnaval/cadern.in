import { describe, expect, it } from "vitest";
import type { ScoreDoc } from "../../types/docs";
import type { WithId } from "./db";
import { findSavedScore } from "./savedScore";
import { resolveUploadTarget } from "./uploadTarget";

const score = (id: string, projectId: string, extra: Partial<ScoreDoc> = {}): WithId<ScoreDoc> => ({
  id, projectId, latestRevisionId: `${id}-latest`, title: id, composer: "Compositora", sub: "", tags: ["marcha"], ...extra,
}) as WithId<ScoreDoc>;
const lookups = (...scores: WithId<ScoreDoc>[]) => ({
  getScore: (id: string) => Promise.resolve(scores.find((candidate) => candidate.id === id) ?? null),
  getScoreForks: (id: string) => Promise.resolve(scores.filter((candidate) => candidate.forkedFrom?.scoreId === id)),
  revisionExists: () => Promise.resolve(true),
  projectTitle: (id: string) => Promise.resolve(`Projeto ${id}`),
});
const find = (context: Parameters<typeof findSavedScore>[0], file: Parameters<typeof findSavedScore>[1], db: ReturnType<typeof lookups>) =>
  findSavedScore(context, file, db.getScore, db);

describe("findSavedScore", () => {
  it("reads the current data of the score the file identifies, and what an admin corrected", async () => {
    const db = lookups(score("p-eva", "p", {
      cachedMetadata: { title: "EVA", composer: "Compositora", arranger: "Ana", sub: "", tags: [] },
      metadataOverride: { title: "Eva", tags: ["frevo"] },
    }));
    expect(await find({ projectId: "p" }, { title: "Outro", source: { scoreId: "p-eva", revisionId: "old" } }, db)).toEqual({
      kind: "version",
      source: { scoreId: "p-eva", revisionId: "p-eva-latest" },
      metadata: { title: "Eva", composer: "Compositora", arranger: "Ana", sub: "", tags: ["frevo"] },
      corrected: ["title", "tags"],
    });
  });

  it("uses the launching score for a file without an identity, whatever its title", async () => {
    const db = lookups(score("p-eva", "p"), score("p-outro", "p"));
    expect(await find({ projectId: "p", scoreId: "p-eva" }, { title: "Outro", source: null }, db))
      .toMatchObject({ kind: "version", source: { scoreId: "p-eva" }, metadata: { title: "p-eva" }, corrected: [] });
  });

  it("follows the file's identity over the launching score", async () => {
    const db = lookups(score("p-eva", "p"), score("p-outro", "p"));
    expect(await find({ projectId: "p", scoreId: "p-eva" }, { title: "Eva", source: { scoreId: "p-outro", revisionId: "r" } }, db))
      .toMatchObject({ source: { scoreId: "p-outro" } });
  });

  it("matches a file without an identity by title, and keeps the match when the title is changed", async () => {
    const db = lookups(score("p-eva", "p", { title: "Outro nome" }));
    const saved = await find({ projectId: "p" }, { title: "Eva", source: null }, db);
    expect(saved).toMatchObject({ kind: "version", source: { scoreId: "p-eva" } });
    // The saved title would resolve to a new score without the kept identity.
    expect(await resolveUploadTarget({ title: "Outro nome" }, "p", db)).toMatchObject({ kind: "new" });
    expect(await resolveUploadTarget({ title: "Outro nome", source: saved!.source }, "p", db))
      .toMatchObject({ kind: "version", scoreId: "p-eva" });
  });

  it("starts a copy from the original's data, all editable", async () => {
    const db = lookups(score("q-eva", "q", { metadataOverride: { composer: "Corrigida" } }));
    expect(await find({ projectId: "p" }, { title: "Eva", source: { scoreId: "q-eva", revisionId: "r1" } }, db)).toMatchObject({
      kind: "fork", source: { scoreId: "q-eva", revisionId: "r1" }, metadata: { composer: "Corrigida" }, corrected: [], projectTitle: "Projeto q",
    });
  });

  it("starts from the copy already in the project", async () => {
    const db = lookups(score("q-eva", "q"),
      score("p-eva", "p", { title: "Cópia", forkedFrom: { scoreId: "q-eva", revisionId: "r1", projectId: "q" } }));
    expect(await find({ projectId: "p" }, { title: "Eva", source: { scoreId: "q-eva", revisionId: "r1" } }, db))
      .toMatchObject({ kind: "version", source: { scoreId: "p-eva" }, metadata: { title: "Cópia" } });
  });

  it("finds nothing for a new score or a deleted one", async () => {
    const db = lookups(score("p-gone", "p", { deletedAt: {} as ScoreDoc["deletedAt"] }));
    expect(await find({ projectId: "p" }, { title: "Nova", source: null }, db)).toBeNull();
    expect(await find({ projectId: "p" }, { title: "Gone", source: { scoreId: "p-gone", revisionId: "r" } }, db)).toBeNull();
  });
});
