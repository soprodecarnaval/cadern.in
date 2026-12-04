import { describe, expect, it } from "vitest";
import { scoreDownloadName } from "./scoreDownload";

describe("scoreDownloadName", () => {
  it("joins project, title and revision", () => {
    expect(
      scoreDownloadName({ projectTitle: "Carnaval BH 2026", title: "Frevo Mulher", revisionNumber: 3 }, "mscz"),
    ).toBe("Carnaval BH 2026 - Frevo Mulher - versão 3.mscz");
  });

  it("replaces characters that file systems reject", () => {
    expect(
      scoreDownloadName({ projectTitle: "Bloco A/B", title: 'Marcha: "Ó abre alas"?', revisionNumber: 1 }, "musicxml"),
    ).toBe("Bloco A-B - Marcha- -Ó abre alas-- - versão 1.musicxml");
  });

  it("skips an empty project title", () => {
    expect(scoreDownloadName({ projectTitle: " ", title: "Tema", revisionNumber: 2 }, "mscz")).toBe(
      "Tema - versão 2.mscz",
    );
  });
});
