import { marked, type Token, type Tokens } from "marked";

const locale = "pt-BR";
const dateLong = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" });
const dateShort = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
const dateMonth = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" });

function fail(message: string): never {
  throw new Error(`CHANGELOG.md: ${message}`);
}

export function renderChangelog(markdown: string) {
  const tokens = marked.lexer(markdown);
  const releases = new Map<string, Token[]>();
  let body: Token[] | undefined;

  for (const token of tokens) {
    if (token.type === "heading") {
      const heading = token as Tokens.Heading;
      if (heading.depth === 2) {
        const key = heading.text;
        const date = new Date(key);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !Number.isFinite(date.getTime()) ||
          date.toISOString().slice(0, 10) !== key) {
          fail(`data inválida "${key}"; use AAAA-MM-DD`);
        }
        if (releases.has(key)) fail(`data duplicada: ${key}`);
        body = [];
        releases.set(key, body);
        continue;
      }
      if (body && heading.depth === 1) fail("use títulos de nível 3 ou mais dentro de uma data");
    }
    body?.push(token);
  }
  if (!releases.size) fail("nenhuma data encontrada");

  const groups = new Map<string, string[]>();
  const entries = [...releases].sort(([left], [right]) => right.localeCompare(left)).map(([key, body], index) => {
    if (!body.some(token => token.type !== "space" && token.type !== "heading")) {
      fail(`entrada sem conteúdo: ${key}`);
    }
    marked.walkTokens(body, token => {
      if (token.type === "html") fail(`HTML não permitido na entrada de ${key}`);
      if (token.type === "link" || token.type === "image") {
        const { href } = token as Tokens.Link | Tokens.Image;
        if (!/^(?:https?:\/\/|mailto:|\/|#|\.{1,2}\/)/i.test(href)) {
          fail(`endereço de link inválido na entrada de ${key}: ${href}`);
        }
      }
    });

    const date = new Date(key);
    const month = dateMonth.format(date);
    const shortLabel = dateShort.formatToParts(date).filter(part => part.type !== "literal").map(part => part.value).join(" ");
    const days = groups.get(month) ?? [];
    days.push(`<li><a href="#${key}"><time datetime="${key}">${shortLabel}</time><span aria-hidden="true">↘</span></a></li>`);
    groups.set(month, days);

    const label = dateLong.format(date);
    return `<article class="release" id="${key}" tabindex="-1" aria-labelledby="release-${key}">
  <header class="release-head">
    <h2 id="release-${key}"><time datetime="${key}">${label}</time></h2>
    ${index === 0 ? '<span class="latest">Mais recente</span>' : ""}
    <a class="permalink" href="#${key}" aria-label="Link para ${label}"><span aria-hidden="true">#</span></a>
  </header>
  <div class="release-body">${marked.parser(body)}</div>
</article>`;
  });

  const months = [...groups].map(([month, days]) => `<p class="month">${month}</p>
    <ul>${days.join("\n")}</ul>`).join("\n");

  return `<nav class="date-index" aria-labelledby="date-index-title">
  <h2 id="date-index-title">Ir para uma data</h2>
  ${months}
</nav>
<div>
${entries.join("\n")}
<a class="back-top" href="#novidades">↑ Voltar ao topo</a>
</div>`;
}
