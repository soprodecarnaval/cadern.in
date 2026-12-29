import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Connect, Plugin } from "vite";
import { ROUTE_PATTERNS } from "../../src/lib/routes";
import { renderChangelog } from "./renderChangelog";

const page = ROUTE_PATTERNS.changelog;
const entry = `${page}/index.html`;
const placeholder = "<!-- CHANGELOG -->";

// Vite serves directory indexes with a trailing slash. Also support the
// canonical no-slash URL that the shared footer and Firebase Hosting use.
const serveChangelog: Connect.NextHandleFunction = (req, _res, next) => {
  if (req.url?.split("?")[0] === page) req.url = entry + req.url.slice(page.length);
  next();
};

export function changelogPage(): Plugin {
  let root: string;
  return {
    name: "cadernin-changelog",
    configResolved(config) {
      root = config.root;
    },
    configureServer(server) {
      server.middlewares.use(serveChangelog);
    },
    configurePreviewServer(server) {
      server.middlewares.use(serveChangelog);
    },
    transformIndexHtml: {
      order: "pre",
      async handler(html, { filename }) {
        if (filename !== resolve(root, `.${entry}`)) return;
        if (!html.includes(placeholder)) throw new Error(`${entry}: falta ${placeholder}`);
        const markdown = await readFile(resolve(root, "CHANGELOG.md"), "utf8");
        return html.replace(placeholder, () => renderChangelog(markdown));
      },
    },
  };
}
