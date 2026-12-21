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
//   npx tsx scripts/smartFormatting/corpus.ts --corpus <dir>/public/collection --out <private dir> --calibrate
//   Repeat with --mode sizing --set primary --split train --sample 24, omitting --calibrate.
//   Regenerate the constants with --out <private dir> --calibrate --reuse-results.
//   Then run with --mode smart --set primary --split test against the same output directory.
// Options:
//   --set primary|secondary|all  which scores (default all); primary: collections named like --primary
//   --primary <regexp>           collection folders of the primary set (default: 2026$)
//   --sample <n>                 a deterministic sample of n scores per set
//   --jobs <n>                   scores rendered at once (default 3)
//   --mode baseline|sizing|smart baseline measurement, sizing candidates, or the smart formatting run
//   --split all|train|test      select the score split (default all)
//   --assets <dir>              use browser engine assets from another directory
//   --strip-positions            drop MusicXML position attributes before rendering (go/no-go check)
//   --calibrate                  write src/lib/smartFormatting/constants.ts from the primary training split
//   --reuse-results             regenerate calibration from the reports in --out; no new browser runs
//   --fresh                      render again instead of reusing <out>/cache
// Env: CHROME=/path/to/chrome (default /usr/bin/google-chrome).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, realpath, rename, writeFile } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { build } from "esbuild";
import { unzipSync, strFromU8 } from "fflate";
import { chromium, type BrowserContext } from "playwright-core";
import { SONGBOOK_FIT_AREA } from "../../types/formattingProfile";
import type { RenderRequest } from "./browserEntry";
import { calibrate, constantsSource, splitOf, type Calibration } from "./calibration";
import { fitCollisionCosts } from "./collisionCalibration";
import { partMetrics, type PartMetrics } from "./metrics";
import { overrideCounts, readMscx, type MscxPart } from "./mscx";
import { readMuseScorePage } from "./museScoreSvg";
import { partKeyOf, type RenderedScore } from "./rendered";
import { calibrationSection, writeComparison, writeReport } from "./report";
import type { ScoreEntry, ScoreResult } from "./types";

const { values: args } = parseArgs({
  options: {
    corpus: { type: "string" },
    out: { type: "string" },
    set: { type: "string", default: "all" },
    primary: { type: "string", default: "2026$" },
    sample: { type: "string" },
    jobs: { type: "string", default: "3" },
    mode: { type: "string", default: "baseline" },
    split: { type: "string", default: "all" },
    assets: { type: "string" },
    "strip-positions": { type: "boolean", default: false },
    calibrate: { type: "boolean", default: false },
    "reuse-results": { type: "boolean", default: false },
    fresh: { type: "boolean", default: false },
  },
});
if (!args.out) {throw new Error("Pass --out <dir>.");}
const selectedMode = args.mode;
if (selectedMode !== "baseline" && selectedMode !== "sizing" && selectedMode !== "smart") {throw new Error("Expected --mode baseline|sizing|smart.");}
const mode: RenderRequest["mode"] = selectedMode;
if (args.split !== "all" && args.split !== "train" && args.split !== "test") {throw new Error("Expected --split all|train|test.");}
if (args.set !== "primary" && args.set !== "secondary" && args.set !== "all") {throw new Error("Expected --set primary|secondary|all.");}
const jobs = Number(args.jobs);
if (!Number.isSafeInteger(jobs) || jobs < 1) {throw new Error("Expected a positive integer for --jobs.");}
const sampleSize = args.sample === undefined ? null : Number(args.sample);
if (sampleSize !== null && (!Number.isSafeInteger(sampleSize) || sampleSize < 1)) {throw new Error("Expected a positive integer for --sample.");}
const strip = args["strip-positions"] === true;
if ((args.calibrate || strip) && mode !== "baseline") {throw new Error("--calibrate and --strip-positions require baseline mode.");}
const suffix = mode === "baseline" ? strip ? "-stripped" : "" : `-${mode}`;
const commonGitDir = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8" }).trim();
const mainRoot = dirname(commonGitDir);
const isInside = (parent: string, path: string) => {
  const relativePath = relative(parent, path);
  return relativePath !== ".." && !relativePath.startsWith(`..${sep}`) && !isAbsolute(relativePath);
};

// Validate the nearest existing ancestor before creating a directory, even when the requested
// path passes through a symlink.
async function externalPath(path: string): Promise<string> {
  let existing = resolve(path);
  while (!existsSync(existing)) {existing = dirname(existing);}
  const physical = resolve(await realpath(existing), relative(existing, resolve(path)));
  if ([mainRoot, process.cwd()].some((root) => isInside(root, physical))) {
    throw new Error("--out must be outside the repository: the report names scores.");
  }
  return physical;
}
const out = await externalPath(args.out);
const sizingPath = join(out, "calibration.json");
const baselinePath = join(out, "results.json");
const reportFile = join(out, `report${suffix}.md`);

async function writeCalibration(results: readonly ScoreResult[]) {
  const sizingResultsPath = join(out, "results-sizing.json");
  const sizingResults = existsSync(sizingResultsPath)
    ? JSON.parse(await readFile(sizingResultsPath, "utf8")) as ScoreResult[] : [];
  // 5: digits first for parts with fingerings (task 033).
  const calibration = calibrate(results, 5, sizingResults);
  if (!strip) {
    const fit = await fitCollisionCosts(results, join(out, "cache"), calibration.placement);
    if (fit) {
      const { cost, ...evidence } = fit;
      calibration.cost = cost;
      calibration.placeholders = calibration.placeholders.filter((name) => !name.startsWith("cost."));
      calibration.evidence.collisionFit = evidence;
    }
  }
  await writeFile(sizingPath, JSON.stringify(calibration, null, 2));
  const report = (await readFile(reportFile, "utf8")).split("\n## Calibration (primary set, training split)")[0];
  await writeFile(reportFile, report + calibrationSection(calibration));
  await writeFile(resolve("src/lib/smartFormatting/constants.ts"), constantsSource(calibration));
  console.log("Wrote src/lib/smartFormatting/constants.ts");
}

if (args["reuse-results"]) {
  if (!args.calibrate || strip) {throw new Error("--reuse-results requires --calibrate on the baseline.");}
  await writeCalibration(JSON.parse(await readFile(baselinePath, "utf8")) as ScoreResult[]);
  process.exit(0);
}
if (!args.corpus) {throw new Error("Pass --corpus <dir>.");}
const corpus = await realpath(args.corpus);

const priorCalibration = mode === "sizing" && existsSync(sizingPath)
  ? JSON.parse(await readFile(sizingPath, "utf8")) as Calibration : null;
const sizing = priorCalibration ? {
  ...priorCalibration.sizing,
  F_MAX: Number(priorCalibration.evidence.sizingSearchRangeMax ?? priorCalibration.sizing.F_MAX),
} : undefined;
if (mode === "sizing" && !sizing) {throw new Error("Run the baseline with --calibrate before measuring sizing candidates.");}

const splitFor = (score: ScoreEntry) => splitOf(partKeyOf(score.stem));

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
const assets = resolve(args.assets ?? "public/browser-score");
const manifest = join(assets, "manifest.json");
if (!existsSync(manifest)) {throw new Error("Run npm run browser-score:assets first.");}
const cacheKey = mode === "baseline" ? "" : "-" + createHash("sha256")
  .update(bundle).update(await readFile(manifest)).update(JSON.stringify(sizing ?? null)).digest("hex").slice(0, 16);
const cacheDir = join(out, `cache${suffix}${cacheKey}`);
await mkdir(cacheDir, { recursive: true });
const serve = async (request: IncomingMessage, response: ServerResponse) => {
  const name = new URL(request.url ?? "/", "http://localhost").pathname;
  if (name === "/") { response.setHeader("Content-Type", "text/html"); return response.end("<!doctype html><title>Corpus</title>"); }
  if (name === "/browser.js") { response.setHeader("Content-Type", "text/javascript"); return response.end(bundle); }
  if (!name.startsWith("/browser-score/")) {return response.writeHead(404).end();}
  const path = resolve(assets, name.slice("/browser-score/".length));
  if (!isInside(assets, path)) {return response.writeHead(403).end();}
  try {
    response.setHeader("Cache-Control", "public, max-age=3600");
    response.setHeader("Content-Type", extname(path) === ".wasm" ? "application/wasm" : [".js", ".mjs"].includes(extname(path)) ? "text/javascript" : "application/octet-stream");
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
};
const server = createServer((request, response) => void serve(request, response));
await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
const address = server.address();
const origin = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;

async function render(context: BrowserContext, score: ScoreEntry, bytes: Uint8Array, handParts: { key: string; fingered: boolean }[]): Promise<RenderedScore> {
  const cached = join(cacheDir, `${score.id}.json`);
  if (!args.fresh && existsSync(cached)) {
    try {
      return JSON.parse(await readFile(cached, "utf8")) as RenderedScore;
    } catch (error) {
      if (!(error instanceof SyntaxError)) {throw error;}
      // A cache item written by an interrupted older run can be incomplete.
    }
  }
  const page = await context.newPage();
  try {
    await page.goto(origin + "/");
    const request: RenderRequest = { bytes: [...bytes], name: `${score.stem}.mscz`, handParts, stripPositions: strip, mode, sizing };
    const rendered = await page.evaluate(async (request) => {
      // @ts-expect-error served by the script's own server
      const m = await import("/browser.js") as typeof import("./browserEntry");
      return m.renderScore(request);
    }, request);
    const temporary = `${cached}.${process.pid}.tmp`;
    await writeFile(temporary, JSON.stringify(rendered));
    await rename(temporary, cached);
    return rendered;
  } finally {
    await page.close();
  }
}


async function analyse(context: BrowserContext, score: ScoreEntry): Promise<ScoreResult> {
  const started = Date.now();
  const split = splitFor(score);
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
    if (!hand.size) {return { ...base, overrides, noHandPages: true, ms: Date.now() - started };}
    const rendered = await render(context, score, bytes, handParts);
    const parts: PartMetrics[] = [];
    for (const part of rendered.parts) {
      const pages = hand.get(part.key);
      if (!pages) {continue;}
      const handPages = await Promise.all(pages.map(async (file) => readMuseScorePage(await readFile(file, "utf8"), SONGBOOK_FIT_AREA.widthMm)));
      parts.push(partMetrics(handPages, fileOf(part.key), part));
    }
    return { ...base, parts, overrides, positions: rendered.parts.map((part) => part.positions),
      unmatchedParts: handParts.filter(({ key, fingered }) => (mode !== "sizing" || fingered) && !rendered.parts.some((part) => part.key === key)).map(({ key }) => key),
      ms: Date.now() - started };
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
  const scores = all.filter((score) => score.set === set && (args.split === "all" || splitFor(score) === args.split));
  return sampleSize ? sample(scores, sampleSize) : scores;
});
console.log(`${chosen.length} scores (${sets.join(", ")}), ${all.length} in the corpus`);
const results: ScoreResult[] = [];
const started = Date.now();
try {
  // Recycle Chrome between batches so WASM renderers cannot accumulate memory over a long run.
  const batchSize = 40;
  for (let offset = 0; offset < chosen.length; offset += batchSize) {
    const end = Math.min(chosen.length, offset + batchSize);
    const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true });
    let next = offset;
    try {
      const context = await browser.newContext();
      const worker = async () => {
        while (next < end) {
          const score = chosen[next++];
          const result = await analyse(context, score);
          if (!browser.isConnected()) {throw new Error("Chrome disconnected. Rerun to resume from cached scores.");}
          results.push(result);
          const status = result.error ? `error: ${result.error}`
            : result.noHandPages ? "no hand-formatted SVGs" : `${result.parts.length} parts`;
          console.log(`[${results.length}/${chosen.length}] ${score.set} ${score.id} ${status} ${Math.round(result.ms / 100) / 10} s`);
        }
      };
      await Promise.allSettled(Array.from({ length: Math.min(jobs, end - offset) }, worker)).then((settled) => {
        for (const result of settled) {if (result.status === "rejected") {throw result.reason;}}
      });
    } finally {
      await browser.close();
    }
  }
} finally {
  await new Promise((done) => server.close(done));
}
results.sort((a, b) => a.score.id.localeCompare(b.score.id));
const elapsedMs = Date.now() - started;
await writeFile(join(out, `results${suffix}.json`), JSON.stringify(results));
await writeReport(out, results, { elapsedMs, suffix, mode, sample: sampleSize });
if (args.calibrate) {await writeCalibration(results);}
if (mode === "smart" && existsSync(baselinePath)) {
  const baseline = JSON.parse(await readFile(baselinePath, "utf8")) as ScoreResult[];
  await writeComparison(out, baseline, results);
}
console.log(`Done in ${Math.round(elapsedMs / 1000)} s. Report: ${reportFile}`);
