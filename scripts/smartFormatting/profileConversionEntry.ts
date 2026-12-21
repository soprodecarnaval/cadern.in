// The browser half of profileConversion.ts: one score through the conversion's check and convert
// passes (smart formatting and render included, no upload), with each engine call and SVG parse timed.
import type { ScoreRevisionDoc } from "../../types/docs";
import type { ScoreLibrary, ScoreSession } from "../../src/lib/browserScore/types";
import { loadScoreLibrary } from "../../src/lib/scoreEngine";
import { libraryPool } from "../../src/lib/scoreRender/libraryPool";
import { reformatPositions } from "../../src/lib/scoreRender/reformatPositions";
import { downloadReformatSource, fetchLegacyPages } from "../../src/lib/scoreRender/reformatSource";
import { sourceCache } from "../../src/lib/scoreRender/sourceCache";
import { runSmartFormatting, type RunSmartFormatting } from "../../src/lib/smartFormatting";
import { SIZING_CONSTANTS } from "../../src/lib/smartFormatting/sizingConstants";
import { StageTimings } from "../../src/lib/stageTimings";

const calls = new StageTimings();
let phase = "";
const timed = <T>(name: string, run: () => Promise<T>) => calls.time(`${phase} ${name}`, run);

function wrapped<T extends object>(object: T, wrap: (key: string, run: (...args: unknown[]) => unknown) => (...args: unknown[]) => unknown): T {
  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(object)) {
    const value = (object as Record<string, unknown>)[key];
    copy[key] = typeof value === "function" ? wrap(key, (value as (...args: unknown[]) => unknown).bind(object)) : value;
  }
  return copy as T;
}
const wrapSession = (session: ScoreSession) => wrapped(session, (key, run) => (...args) => {
  const result = run(...args);
  return result instanceof Promise ? timed(`engine.${key}`, () => result) : result;
});
const wrapLibrary = (library: ScoreLibrary) => wrapped(library, (key, run) => key === "open"
  ? async (...args) => wrapSession(await timed("engine.open", () => run(...args) as Promise<ScoreSession>))
  : run);
// Every SVG and XML parse on the main thread is timed, whoever calls it.
const nativeParse = Object.getOwnPropertyDescriptor(DOMParser.prototype, "parseFromString")!.value as (...args: unknown[]) => Document;
Object.defineProperty(DOMParser.prototype, "parseFromString", {
  value(this: DOMParser, text: string, type: DOMParserSupportedType) {
    const start = performance.now();
    try {
      return Reflect.apply(nativeParse, this, [text, type]);
    } finally {
      calls.add(`${phase} main.parse ${type}`, performance.now() - start);
    }
  },
});

let libraries = libraryPool(async (options) => wrapLibrary(await loadScoreLibrary(options)));
/** Engines kept at once, as the conversion's ENGINES; call before the first score. */
export const useEngines = (capacity: number) => {
  libraries = libraryPool(async (options) => wrapLibrary(await loadScoreLibrary(options)), { capacity });
};
const stages = new StageTimings();
const sources = sourceCache((revision: ScoreRevisionDoc) => downloadReformatSource(revision));
const legacyPages = sourceCache((revision: ScoreRevisionDoc) => fetchLegacyPages(revision));

/** One score's check and convert passes; with `pages`, also page 1 of each part rendered (not linked to old files). */
export async function convert(revision: ScoreRevisionDoc, title: string, pages = false) {
  const metadata = { title, composer: "", tags: [] } as never;
  await sources.load(revision);
  await legacyPages.load(revision);
  const job = { libraries, timings: stages, sources, legacyPages };
  phase = "check";
  const t0 = performance.now();
  const checked = await stages.time("check", () => reformatPositions(revision, metadata, "check", job));
  const t1 = performance.now();
  phase = "convert";
  const result = checked.kind === "ready"
    ? await reformatPositions(revision, metadata, { songbookId: "profile", baseRevisionId: "profile" }, { ...job, smartFormatting: recording(title) })
    : null;
  const t2 = performance.now();
  const parsed = result?.kind === "rendered" ? result.parsed : null;
  const firstPages = pages && parsed
    ? await Promise.all(parsed.parts.filter((part) => parsed.fileMap.has(part.svg[0])).map(async (part) =>
      ({ part: part.name, svg: await parsed.fileMap.get(part.svg[0])!.text() })))
    : [];
  return { kind: checked.kind, check: t1 - t0, convert: t2 - t1, files: parsed?.parts.length ?? 0, pages: firstPages };
}
export type PartSizes = {
  score: string; part: string; staffMm?: number; fingeringScale?: number; digitMm?: number; pages: number; warnings: string[];
  /** Collisions left on page 1: the box in mm on the page, the classes involved and why. */
  unresolved: { box: { x: number; y: number; w: number; h: number }; classes: readonly string[]; reason: string }[];
};
const sizes: PartSizes[] = [];
/** Smart formatting as the conversion runs it, keeping the sizes it chose for each part. */
const recording = (score: string): RunSmartFormatting => async (session, parts, profile, options) => {
  const result = await runSmartFormatting(session, parts, profile, options);
  for (const part of result.parts) {
    const { staffSize, fingering } = part.formatting;
    const overflow = part.warnings.find((warning) => warning.kind === "overflow");
    sizes.push({
      score,
      part: parts.find(({ part: candidate }) => candidate.ordinal === part.ordinal)?.part.name ?? String(part.ordinal),
      staffMm: staffSize,
      fingeringScale: fingering?.size,
      digitMm: staffSize !== undefined && fingering?.size !== undefined ? fingering.size * staffSize * SIZING_CONSTANTS.digitHeight : undefined,
      pages: overflow && "pages" in overflow ? overflow.pages : 1,
      warnings: part.warnings.map(({ kind }) => kind),
      unresolved: part.unresolved.map(({ box, classes, reason }) => ({ box, classes, reason })),
    });
  }
  return result;
};

export const summary = () => ({ stages: stages.summary(), calls: calls.summary(), sizes });
export const dispose = () => libraries.dispose();
