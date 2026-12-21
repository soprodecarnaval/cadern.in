// Times a songbook's position conversion without uploading anything (task 029): reads a sample of
// the versions the conversion would read, read-only, then runs the conversion's own check and
// convert passes on them in headless Chrome and prints the time of each stage and engine call.
//
//   npm run browser-score:assets
//   GOOGLE_APPLICATION_CREDENTIALS=<staging key> SCRIPTS_FIREBASE_PROJECT_ID=cadernin-staging \
//   SCRIPTS_FIREBASE_STORAGE_BUCKET=cadernin-staging.firebasestorage.app \
//   npx tsx scripts/smartFormatting/profileConversion.ts --songbook carnaval-bh~2026 --out <dir>
// Options:
//   --every <n>   every n-th score of the book, in ID order (default 12; 1 = the whole book)
//   --engines <n> scores converted at once, each with its own engine (default: the conversion's ENGINES)
//   --pages       also write page 1 of each part to <out>/pages/<score> - <part>.svg
//   --profile     also write <out>/main.cpuprofile, the main thread's CPU profile
//   --refetch     read the sample again instead of reusing <out>/sample.json
//   --only <titles>       only the sampled scores with these titles (comma-separated)
//   --experiment <parts>  lay these parts ("Score/PART", comma-separated) out in candidate layouts,
//                 written to <out>/experiment/ with experiment.json (task 033)
// Env: CHROME=/path/to/chrome (default: Google Chrome on macOS). The files are cached in <out>/cache.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import type { ScoreRevisionDoc } from "../../types/docs";
import { ENGINES } from "../../src/lib/convertSongbook";

const { values: args } = parseArgs({
  options: {
    songbook: { type: "string" },
    out: { type: "string" },
    every: { type: "string", default: "12" },
    engines: { type: "string" },
    profile: { type: "boolean", default: false },
    pages: { type: "boolean", default: false },
    refetch: { type: "boolean", default: false },
    only: { type: "string" },
    experiment: { type: "string" },
  },
});
if (!args.songbook || !args.out) {throw new Error("Pass --songbook <id> and --out <dir>.");}
const every = Number(args.every);
if (!Number.isSafeInteger(every) || every < 1) {throw new Error("Expected a positive integer for --every.");}
const engines = Number(args.engines ?? ENGINES);
if (!Number.isSafeInteger(engines) || engines < 1) {throw new Error("Expected a positive integer for --engines.");}
const out = resolve(args.out);
await mkdir(join(out, "cache"), { recursive: true });

type Sample = { id: string; title: string; revision: ScoreRevisionDoc };

/** The version the conversion reads for each sampled pin: a conversion's source, or the pin itself. */
async function readSample(songbookId: string): Promise<Sample[]> {
  const { getFirestore } = await import("firebase-admin/firestore");
  const { FIRESTORE_DATABASE_ID } = await import("../lib/env");
  const { initAdminApp } = await import("../lib/firebaseAdmin");
  initAdminApp();
  const db = getFirestore(FIRESTORE_DATABASE_ID);
  const book = await db.doc(`songbooks/${songbookId}`).get();
  if (!book.exists) {throw new Error(`Songbook ${songbookId} not found.`);}
  const current = await db.doc(`songbooks/${songbookId}/songbookRevisions/${book.get("currentRevisionId") as string}`).get();
  const pins = current.get("pins") as Record<string, string>;
  const sample: Sample[] = [];
  for (const id of Object.keys(pins).sort().filter((_, index) => index % every === 0)) {
    const score = await db.doc(`scores/${id}`).get();
    const pinned = (await db.doc(`scores/${id}/revisions/${pins[id]}`).get()).data() as ScoreRevisionDoc;
    let revision = pinned;
    const sourceId = pinned.positionConversion?.sourceRevisionId;
    if (sourceId) {
      const fork = score.get("forkedFrom.scoreId") as string | undefined;
      const own = await db.doc(`scores/${id}/revisions/${sourceId}`).get();
      const source = own.exists ? own : fork ? await db.doc(`scores/${fork}/revisions/${sourceId}`).get() : own;
      if (!source.exists) {throw new Error(`${id}: source ${sourceId} not found.`);}
      revision = source.data() as ScoreRevisionDoc;
    }
    const title = (score.get("cachedMetadata.title") ?? score.get("title") ?? id) as string;
    sample.push({ id, title, revision: JSON.parse(JSON.stringify(revision)) as ScoreRevisionDoc });
  }
  return sample;
}

const samplePath = join(out, "sample.json");
const sampled: Sample[] = !args.refetch && existsSync(samplePath)
  ? JSON.parse(await readFile(samplePath, "utf8")) as Sample[]
  : await readSample(args.songbook);
await writeFile(samplePath, JSON.stringify(sampled));
const only = args.only?.split(",").map((title) => title.trim());
const sample = only ? sampled.filter(({ title }) => only.includes(title)) : sampled;

const bundle = (await build({
  entryPoints: [resolve("scripts/smartFormatting/profileConversionEntry.ts")], bundle: true, format: "esm",
  platform: "browser", target: "es2022", write: false, define: { "import.meta.env": "{}" },
})).outputFiles[0].contents;
const assets = resolve("public/browser-score");
if (!existsSync(join(assets, "manifest.json"))) {throw new Error("Run npm run browser-score:assets first.");}

// Storage URLs go through this server, which caches them, so the page needs no CORS access.
const server = createServer((request, response) => void (async () => {
  const url = new URL(request.url ?? "/", "http://localhost");
  if (url.pathname === "/") { response.setHeader("Content-Type", "text/html"); return response.end("<!doctype html><title>Profile</title>"); }
  if (url.pathname === "/browser.js") { response.setHeader("Content-Type", "text/javascript"); return response.end(bundle); }
  if (url.pathname === "/proxy") {
    const upstream = url.searchParams.get("u") ?? "";
    const file = join(out, "cache", createHash("sha256").update(upstream).digest("hex"));
    if (!existsSync(file)) {
      const fetched = await fetch(upstream);
      if (!fetched.ok) { return response.writeHead(fetched.status).end(); }
      await writeFile(file, Buffer.from(await fetched.arrayBuffer()));
    }
    return response.end(await readFile(file));
  }
  if (!url.pathname.startsWith("/browser-score/")) { return response.writeHead(404).end(); }
  const path = resolve(assets, url.pathname.slice("/browser-score/".length));
  if (!path.startsWith(assets)) { return response.writeHead(403).end(); }
  try {
    response.setHeader("Content-Type", extname(path) === ".wasm" ? "application/wasm" : [".js", ".mjs"].includes(extname(path)) ? "text/javascript" : "application/octet-stream");
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
})());
await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
const address = server.address();
const origin = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
const proxied = (value: unknown): unknown => typeof value === "string" && value.startsWith("https://")
  ? `${origin}/proxy?u=${encodeURIComponent(value)}`
  : Array.isArray(value) ? value.map(proxied)
    : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, proxied(item)])) : value;

type Entry = typeof import("./profileConversionEntry");
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true,
});
try {
  const page = await browser.newPage();
  await page.goto(origin + "/");
  await page.evaluate(async () => { (globalThis as unknown as { entry: unknown }).entry = await import("/browser.js" as string); });
  const cdp = await page.context().newCDPSession(page);
  if (args.profile) {
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
    await cdp.send("Profiler.start");
  }
  await page.evaluate((engines) => (globalThis as unknown as { entry: Entry }).entry.useEngines(engines), engines);
  if (args.experiment) {
    const parts = args.experiment.split(",").map((part) => part.trim());
    await page.evaluate((parts) => (globalThis as unknown as { entry: Entry }).entry.useExperiment(parts), parts);
  }
  // Peak resident memory of all Chrome processes (page, engine workers), sampled every second.
  let peakMb = 0;
  const sampler = setInterval(() => {
    const rss = execFileSync("ps", ["-A", "-o", "rss=,command="], { encoding: "utf8" }).split("\n")
      .filter((line) => line.includes("Chrome") && line.includes("--headless"))
      .reduce((sum, line) => sum + Number(line.trim().split(/\s+/)[0]), 0);
    peakMb = Math.max(peakMb, rss / 1024);
  }, 1000);
  const started = Date.now();
  let next = 0;
  await Promise.all(Array.from({ length: engines }, async () => {
    while (next < sample.length) {
      const { title, revision } = sample[next++];
      const result = await page.evaluate(([revision, title, pages]) =>
        (globalThis as unknown as { entry: Entry }).entry.convert(revision, title, pages),
      [proxied(revision) as ScoreRevisionDoc, title, args.pages] as const);
      for (const { part, svg } of result.pages) {
        await mkdir(join(out, "pages"), { recursive: true });
        await writeFile(join(out, "pages", `${title} - ${part}.svg`.replace(/[/\\]/g, "_")), svg);
      }
      console.log(`${title}: ${result.kind}, check ${(result.check / 1000).toFixed(2)} s, convert ${(result.convert / 1000).toFixed(2)} s, ${result.files} parts`);
    }
  }));
  clearInterval(sampler);
  console.log(`total ${((Date.now() - started) / 1000).toFixed(1)} s for ${sample.length} scores with ${engines} engine(s); Chrome peak ${Math.round(peakMb)} MB`);
  if (args.profile) {
    const { profile } = await cdp.send("Profiler.stop");
    await writeFile(join(out, "main.cpuprofile"), JSON.stringify(profile));
  }
  const summary = await page.evaluate(() => (globalThis as unknown as { entry: Entry }).entry.summary());
  const { candidates, ...rest } = summary;
  await writeFile(join(out, "summary.json"), JSON.stringify(rest, null, 1));
  if (candidates.length) {
    await mkdir(join(out, "experiment"), { recursive: true });
    for (const [index, { svg, fingerings, ...candidate }] of candidates.entries()) {
      if (svg) {
        await writeFile(join(out, "experiment", `${index}.svg`), svg);
        await writeFile(join(out, "experiment", `${index}.fingerings.json`), JSON.stringify(fingerings ?? []));
      }
      console.log(`${`${candidate.score} / ${candidate.part}`.padEnd(40)} ${candidate.label.padEnd(24)} staff ${candidate.staffMm.toFixed(2)} scale ${candidate.fingeringScale.toFixed(2)} digits ${candidate.digitMm.toFixed(2)} ${candidate.fits ? "fits" : `no (${candidate.pages} p)`} measures ${candidate.measures.join("/")} room ${candidate.roomMm.join("/")}`);
    }
    await writeFile(join(out, "experiment.json"), JSON.stringify(candidates.map(({ svg, fingerings: _fingerings, ...candidate }, index) => ({ ...candidate, index, svg: !!svg })), null, 1));
  }
  const row = ({ stage, seconds, count }: { stage: string; seconds: number; count: number }) =>
    `${stage.padEnd(44)} ${seconds.toFixed(2).padStart(8)} s ${String(count).padStart(6)}`;
  console.log("\nstages\n" + summary.stages.map(row).join("\n"));
  const mm = (value?: number) => value === undefined ? "—" : value.toFixed(2);
  console.log("\nsizes (parts smart formatting adjusted)\n" + summary.sizes.map((part) =>
    `${`${part.score} / ${part.part}`.padEnd(48)} staff ${mm(part.staffMm)} mm  scale ${mm(part.fingeringScale)}  digits ${mm(part.digitMm)} mm  ${part.pages} p  ${part.warnings.join(",")}`).join("\n"));
  console.log("\ncalls\n" + [...summary.calls].sort((a, b) => b.seconds - a.seconds).map(row).join("\n"));
  await page.evaluate(() => (globalThis as unknown as { entry: Entry }).entry.dispose());
} finally {
  await browser.close();
  server.close();
}
