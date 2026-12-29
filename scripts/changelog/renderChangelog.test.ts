import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderChangelog } from "./renderChangelog";

describe("renderChangelog", () => {
  it("renders every release, topic and link in the repository's changelog", () => {
    const markdown = readFileSync(new URL("../../CHANGELOG.md", import.meta.url), "utf8");
    const html = renderChangelog(markdown);
    const dates = [...markdown.matchAll(/^## (\d{4}-\d{2}-\d{2})$/gm)].map(match => match[1]);
    expect([...html.matchAll(/<article class="release" id="([^"]+)"/g)].map(match => match[1]))
      .toEqual([...dates].sort().reverse());
    for (const date of dates) expect(html).toContain(`<a href="#${date}"><time datetime="${date}">`);
    for (const [, topic] of markdown.matchAll(/^### (.+)$/gm)) expect(html).toContain(`<h3>${topic}</h3>`);
    for (const [, href] of markdown.matchAll(/\]\((https?:\/\/[^)]+)\)/g)) expect(html).toContain(`href="${href}"`);
    expect(html.match(/class="latest">Mais recente</g)).toHaveLength(1);
  });

  it("groups the sorted dates by month and preserves Markdown formatting", () => {
    const html = renderChangelog(`# Novidades

Intro

## 2026-01-01

### Acervo

- **Busca** com \`filtros\`.

## 2026-12-31

- Leia [sobre](/sobre).
`);
    expect(html.indexOf("id=\"2026-12-31\"")).toBeLessThan(html.indexOf("id=\"2026-01-01\""));
    expect(html).toContain("31 de dezembro de 2026");
    expect(html).toContain("1 de janeiro de 2026");
    expect(html).toContain('<p class="month">janeiro de 2026</p>');
    expect(html).toContain("<strong>Busca</strong> com <code>filtros</code>");
    expect(html).toContain('<a href="/sobre">sobre</a>');
    expect(html).not.toContain("Intro");
  });

  it.each([
    ["## 2025-02-29\n\n- Mudança", "data inválida"],
    ["## 2026-12-24\n\n- A\n\n## 2026-12-24\n\n- B", "data duplicada"],
    ["# Novidades", "nenhuma data"],
    ["## 2026-12-24\n\n### Acervo", "entrada sem conteúdo"],
    ["## 2026-12-24\n\n<iframe></iframe>", "HTML não permitido"],
    ["## 2026-12-24\n\n- [link](inventado:exemplo)", "endereço de link inválido"],
  ])("rejects an invalid release (%s)", (markdown, message) => {
    expect(() => renderChangelog(markdown)).toThrow(message);
  });
});
