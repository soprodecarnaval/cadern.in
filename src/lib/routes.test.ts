import { describe, expect, it } from "vitest";
import {
  ROUTE_PATTERNS,
  articlePath,
  isReservedProjectSlug,
  isReservedSongbookSlug,
  isYearOnlySlug,
  newProjectPath,
  projectPath,
  projectSettingsPath,
  publicSongbookPath,
  scorePath,
  scoreRevisionPath,
  siteAdminPath,
  songbookEditPath,
  songbookPath,
  songbookScorePath,
} from "./routes";

describe("route patterns", () => {
  it("uses the canonical GitHub-style paths", () => {
    expect(ROUTE_PATTERNS).toMatchObject({
      projects: "/projetos",
      newProject: "/projetos/novo",
      project: "/:slug",
      projectSettings: "/:slug/config",
      publicSongbook: "/:slug/:songbookSlug",
      songbook: "/:slug/:songbookSlug/gerenciar",
      songbookEdit: "/:slug/:songbookSlug/editar",
      songbookScore:
        "/:slug/:songbookSlug/gerenciar/partituras/:scoreId",
      score: "/partituras/:scoreId",
      scoreRevision: "/partituras/:scoreId/versoes/:revisionId",
    });
  });
});

describe("route builders", () => {
  it("builds project routes", () => {
    expect(newProjectPath()).toBe("/projetos/novo");
    expect(projectPath("bloco-exemplo")).toBe("/bloco-exemplo");
    expect(projectSettingsPath("bloco-exemplo")).toBe(
      "/bloco-exemplo/config",
    );
  });

  it("builds songbook routes", () => {
    expect(publicSongbookPath("bloco-exemplo", "carnaval")).toBe(
      "/bloco-exemplo/carnaval",
    );
    expect(songbookPath("bloco-exemplo", "carnaval")).toBe(
      "/bloco-exemplo/carnaval/gerenciar",
    );
    expect(songbookEditPath("bloco-exemplo", "carnaval")).toBe(
      "/bloco-exemplo/carnaval/editar",
    );
    expect(songbookScorePath("bloco-exemplo", "carnaval", "score-1")).toBe(
      "/bloco-exemplo/carnaval/gerenciar/partituras/score-1",
    );
  });

  it("builds score and article routes", () => {
    expect(scorePath("score-1")).toBe("/partituras/score-1");
    expect(scoreRevisionPath("score-1", "revision-1")).toBe(
      "/partituras/score-1/versoes/revision-1",
    );
    expect(articlePath("do-xerox-ao-codigo-aberto")).toBe(
      "/artigos/do-xerox-ao-codigo-aberto",
    );
  });

  it("builds the site administration route and section links", () => {
    expect(siteAdminPath()).toBe("/admin");
    expect(siteAdminPath("scores")).toBe("/admin");
    expect(siteAdminPath("projects")).toBe("/admin?secao=projetos");
    expect(siteAdminPath("songbooks")).toBe("/admin?secao=caderninhos");
    expect(siteAdminPath("users")).toBe("/admin?secao=usuarios");
  });

  it("encodes identifiers without changing slashes in the path", () => {
    expect(projectPath("bloco exemplo")).toBe("/bloco%20exemplo");
    expect(scorePath("score/1")).toBe("/partituras/score%2F1");
    expect(publicSongbookPath("bloco", "carnaval 2026")).toBe(
      "/bloco/carnaval%202026",
    );
  });
});

describe("reserved slugs", () => {
  it("reserves static, app and legacy top-level names", () => {
    for (const slug of [
      "projetos",
      "partituras",
      "artigos",
      "novidades",
      "apoie",
      // The old address of apoie, kept as a redirect.
      "contribua",
      "montar",
      "biblioteca",
      "curadoria",
      "admin",
      "plugin",
      "assets",
      "browser-score",
      "projects",
      "project",
      "score",
    ]) {
      expect(isReservedProjectSlug(slug)).toBe(true);
    }
    expect(isReservedProjectSlug("bloco-exemplo")).toBe(false);
  });

  it("reserves every year-only project slug", () => {
    expect(isYearOnlySlug("2026")).toBe(true);
    expect(isReservedProjectSlug("2026")).toBe(true);
    expect(isReservedProjectSlug("20260")).toBe(false);
  });

  it("reserves config and enviar as songbook slugs", () => {
    expect(isReservedSongbookSlug("config")).toBe(true);
    expect(isReservedSongbookSlug("enviar")).toBe(true);
    expect(isReservedSongbookSlug("exportador")).toBe(true);
    expect(isReservedProjectSlug("exportador")).toBe(true);
    expect(isReservedSongbookSlug("carnaval")).toBe(false);
  });
});
