// Corpus harness for smart formatting (ticket 045): renders hand-formatted scores with the browser
// pipeline and compares each part with the MuseScore part SVGs contributors formatted by hand —
// pages, trim on each side, collisions, staff and fingering sizes, marking placement — then
// calibrates the constants of 043 and 044 on 80% of the scores.
//
// The corpus stays outside the repository, and so does everything this script writes: the report
// names scores. The corpus is the collection deleted from the repository (.mscz files, the part SVGs
// MuseScore exported for them, named <score>_<PART>-<page>.svg, and .metajson):
//
//   git archive a7a568dd^ public/collection | tar -x -C <dir>
//   npm run browser-score:assets
//   npx tsx scripts/smartFormatting/corpus.ts --corpus <dir>/public/collection --out <dir outside the repo>
// Options:
//   --set primary|secondary|all  which scores (default all); primary: collections named like --primary
//   --primary <regexp>           collection folders of the primary set (default: 2026$)
//   --sample <n>                 a deterministic sample of n scores per set
//   --jobs <n>                   scores rendered at once (default 3)
//   --strip-positions            drop MusicXML position attributes before rendering (go/no-go check)
//   --calibrate                  write src/lib/smartFormatting/constants.ts from the primary training split
//   --fresh                      render again instead of reusing <out>/cache
// Env: CHROME=/path/to/chrome (default /usr/bin/google-chrome).
import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync } from "node:fs";
import { appendFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { build } from "esbuild";
import { unzipSync, strFromU8 } from "fflate";
import { chromium, type Browser } from "playwright-core";
import { SONGBOOK_FIT_AREA } from "../../types/formattingProfile";
import { calibrate, constantsSource, splitOf } from "./calibration";
import { partMetrics, type PartMetrics } from "./metrics";
import { overrideCounts, readMscx, type MscxPart } from "./mscx";
import { readMuseScorePage } from "./museScoreSvg";
import { partKeyOf, type RenderedScore } from "./rendered";
import { calibrationSection, writeReport } from "./report";
import type { ScoreEntry, ScoreResult } from "./types";

const { values: args } = parseArgs({
  options: {
    corpus: { type: "string" },
    out: { type: "string" },
    set: { type: "string", default: "all" },
    primary: { type: "string", default: "2026$" },
    sample: { type: "string" },
    jobs: { type: "string", default: "3" },
    "strip-positions": { type: "boolean", default: false },
    calibrate: { type: "boolean", default: false },
    fresh: { type: "boolean", default: false },
  },
});
if (!args.corpus || !args.out) {throw new Error("Pass --corpus <dir> and --out <dir>.");}
const corpus = resolve(args.corpus);
const out = resolve(args.out);
if (!relative(process.cwd(), out).startsWith("..")) {throw new Error("--out must be outside the repository: the report names scores.");}
const strip = args["strip-positions"] === true;
const cacheDir = join(out, strip ? "cache-stripped" : "cache");
await mkdir(cacheDir, { recursive: true });


/** Every .mscz of the corpus with part SVGs next to it, by set. */
async function discover(): Promise<ScoreEntry[]> {
  const found: ScoreEntry[] = [];
  const primary = new RegExp(args.primary!, "i");
  const walk = async (dir: string) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {await walk(path);}
      else if (extname(entry.name).toLowerCase() === ".mscz") {
        const collection = relative(corpus, path).split("/")[0];
        found.push({ id: createHash("sha1").update(relative(corpus, path)).digest("hex").slice(0, 12), path,
          stem: basename(entry.name, extname(entry.name)), collection, set: primary.test(collection) ? "primary" : "secondary" });
      }
    }
  };
  await walk(corpus);
  return found.sort((a, b) => a.id.localeCompare(b.id));
}

/** The hand-formatted part pages next to a score, by part key, in page order. */
async function handPartsOf(score: ScoreEntry): Promise<Map<string, string[]>> {
  const parts = new Map<string, { page: number; file: string }[]>();
  const prefix = `${score.stem.normalize("NFC")}_`;
  for (const entry of await readdir(dirname(score.path))) {
    const name = entry.normalize("NFC");
    const match = name.startsWith(prefix) ? /^(.+)-(\d+)\.svg$/.exec(name.slice(prefix.length)) : null;
    if (!match) {continue;}
    const key = partKeyOf(match[1]);
    parts.set(key, [...(parts.get(key) ?? []), { page: Number(match[2]), file: join(dirname(score.path), entry) }]);
  }
  return new Map([...parts].map(([key, pages]) => [key, pages.sort((a, b) => a.page - b.page).map((page) => page.file)]));
}

const mscxOf = (bytes: Uint8Array): string => {
  const files = unzipSync(bytes, { filter: (file) => file.name.endsWith(".mscx") && !file.name.includes("/") });
  const name = Object.keys(files)[0];
  if (!name) {throw new Error("No .mscx in the .mscz");}
  return strFromU8(files[name]);
};

// The browser half, served with the engine assets to headless Chrome.
const bundle = (await build({
  entryPoints: [resolve("scripts/smartFormatting/browserEntry.ts")],
  bundle: true, format: "esm", platform: "browser", target: "es2022", write: false,
  define: { "import.meta.env": "{}" },
})).outputFiles[0].contents;
const assets = resolve("public/browser-score");
if (!existsSync(join(assets, "manifest.json"))) {throw new Error("Run npm run browser-score:assets first.");}
const serve = async (request: IncomingMessage, response: ServerResponse) => {
  const name = new URL(request.url ?? "/", "http://localhost").pathname;
  if (name === "/") { response.setHeader("Content-Type", "text/html"); return response.end("<!doctype html><title>Corpus</title>"); }
  if (name === "/browser.js") { response.setHeader("Content-Type", "text/javascript"); return response.end(bundle); }
  const path = resolve("public" + name);
  if (!path.startsWith(assets + "/")) {return response.writeHead(403).end();}
  try {
    response.setHeader("Content-Type", extname(path) === ".wasm" ? "application/wasm" : [".js", ".mjs"].includes(extname(path)) ? "text/javascript" : "application/octet-stream");
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
};
const server = createServer((request, response) => void serve(request, response));
await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
const address = server.address();
const origin = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;

async function render(browser: Browser, score: ScoreEntry, bytes: Uint8Array, handParts: { key: string; fingered: boolean }[]): Promise<RenderedScore> {
  const cached = join(cacheDir, `${score.id}.json`);
  if (!args.fresh && existsSync(cached)) {return JSON.parse(await readFile(cached, "utf8")) as RenderedScore;}
  const page = await browser.newPage();
  try {
    await page.goto(origin + "/");
    const rendered = await page.evaluate(async (request) => {
      // @ts-expect-error served by the script's own server
      const m = await import("/browser.js") as typeof import("./browserEntry");
      return m.renderScore(request);
    }, { bytes: [...bytes], name: `${score.stem}.mscz`, handParts, stripPositions: strip });
    await writeFile(cached, JSON.stringify(rendered));
    return rendered;
  } finally {
    await page.close();
  }
}


async function analyse(browser: Browser, score: ScoreEntry): Promise<ScoreResult> {
  const started = Date.now();
  const split = splitOf(score.id);
  const base = { score, split, parts: [] as PartMetrics[], unmatchedParts: [] as string[], positions: [] as ScoreResult["positions"] };
  let overrides = overrideCounts([]);
  try {
    const bytes = new Uint8Array(await readFile(score.path));
    const files = mscxOf(bytes);
    const fileParts = readMscx(files);
    overrides = overrideCounts(fileParts.flatMap((part) => part.markings));
    const hand = await handPartsOf(score);
    const fileOf = (key: string): MscxPart | null => fileParts.find((part) => partKeyOf(part.name) === key) ?? null;
    const handParts = [...hand.keys()].map((key) => {
      const file = fileOf(key);
      return { key, fingered: file ? file.markings.some((found) => found.class === "fingering") : false };
    });
    const rendered = await render(browser, score, bytes, handParts);
    const parts: PartMetrics[] = [];
    for (const part of rendered.parts) {
      const pages = hand.get(part.key);
      if (!pages) {continue;}
      const handPages = await Promise.all(pages.map(async (file) => readMuseScorePage(await readFile(file, "utf8"), SONGBOOK_FIT_AREA.widthMm)));
      parts.push(partMetrics(handPages, fileOf(part.key), part));
    }
    return { ...base, parts, overrides, positions: rendered.parts.map((part) => part.positions),
      unmatchedParts: [...hand.keys()].filter((key) => !rendered.parts.some((part) => part.key === key)), ms: Date.now() - started };
  } catch (error) {
    return { ...base, overrides, error: error instanceof Error ? error.message : String(error), ms: Date.now() - started };
  }
}

/** A deterministic sample: the first n scores by a hash of their id. */
const sample = (scores: ScoreEntry[], n: number) =>
  [...scores].sort((a, b) => createHash("sha1").update(`sample:${a.id}`).digest("hex").localeCompare(createHash("sha1").update(`sample:${b.id}`).digest("hex"))).slice(0, n);

const all = await discover();
const sets = args.set === "all" ? ["primary", "secondary"] : [args.set];
const chosen = sets.flatMap((set) => {
  const scores = all.filter((score) => score.set === set);
  return args.sample ? sample(scores, Number(args.sample)) : scores;
});
console.log(`${chosen.length} scores (${sets.join(", ")}), ${all.length} in the corpus`);
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true });
const results: ScoreResult[] = [];
const started = Date.now();
try {
  let next = 0;
  const worker = async () => {
    while (next < chosen.length) {
      const score = chosen[next++];
      const result = await analyse(browser, score);
      results.push(result);
      console.log(`[${results.length}/${chosen.length}] ${score.set} ${score.id} ${result.error ? `error: ${result.error}` : `${result.parts.length} parts`} ${Math.round(result.ms / 100) / 10} s`);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Number(args.jobs)) }, worker));
} finally {
  await browser.close();
  await new Promise((done) => server.close(done));
}
results.sort((a, b) => a.score.id.localeCompare(b.score.id));
const elapsedMs = Date.now() - started;
await writeFile(join(out, strip ? "results-stripped.json" : "results.json"), JSON.stringify(results));
await writeReport(out, results, { elapsedMs, strip, sample: args.sample ? Number(args.sample) : null });
if (args.calibrate) {
  const calibration = calibrate(results);
  await writeFile(join(out, "calibration.json"), JSON.stringify(calibration, null, 2));
  await appendFile(join(out, strip ? "report-stripped.md" : "report.md"), calibrationSection(calibration));
  await writeFile(resolve("src/lib/smartFormatting/constants.ts"), constantsSource(calibration));
  console.log("Wrote src/lib/smartFormatting/constants.ts");
}
console.log(`Done in ${Math.round(elapsedMs / 1000)} s. Report: ${join(out, "report.md")}`);
