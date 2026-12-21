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
import { pageGeometry, type PageGeometry } from "../../src/lib/smartFormatting/geometry";
import { outcomeOf, spacingsFor } from "../../src/lib/smartFormatting/sheetSizes";
import { fingerMm, fits, staffMm } from "../../src/lib/smartFormatting/sizing";
import { SHEET_UNITS, SIZING_CONSTANTS } from "../../src/lib/smartFormatting/sizingConstants";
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

/** One candidate layout of an experiment part: its sizes, how crowded its lines are and its page 1. */
export type Candidate = {
  score: string; part: string; label: string; systems: number; staffMm: number; fingeringScale: number; digitMm: number;
  fits: boolean; pages: number;
  /** Measures on each line. */
  measures: number[];
  /** Room per note onset on each line, in mm (line width / distinct note positions). */
  roomMm: number[];
  /** Page 1 as measured (with bounding boxes), and how the renderer then moved and scaled each fingering. */
  svg?: string;
  fingerings?: readonly { id: string; dy: number; scale: number }[];
};
const candidates: Candidate[] = [];
let experiment = new Set<string>();
/** Parts ("Score/PART") to lay out in candidate layouts after smart formatting; call before the first score. */
export const useExperiment = (parts: string[]) => { experiment = new Set(parts); };

/** Measures and note onsets per line of a page. */
function lines(geometry: PageGeometry) {
  return geometry.systems.map((system) => {
    const staff = system.staves[0];
    const width = staff ? staff.right - staff.left : 0;
    const onsets = new Set(system.elements.filter((box) => box.class === "note").map((box) => Math.round((box.x + box.w / 2) / 0.5)));
    const measures = new Set(system.elements.filter((box) => box.measure >= 0).map((box) => box.measure));
    return { measures: measures.size, roomMm: onsets.size ? Math.round(width / onsets.size * 100) / 100 : width };
  });
}

/**
 * Candidate layouts of a part at the sizes smart formatting chose: as drawn (the spacing's count of
 * systems); that count spread evenly at the largest staff that fits; one more system, spread evenly,
 * at the first two staffs that fit. Each with the largest fingering scale that fits.
 */
async function layOutCandidates(
  session: ScoreSession, score: string, partName: string, partId: string,
  chosen: { staffMm: number; scale: number; spacing: { spacingLinear: number; spacingNonLinear: number } },
) {
  const measure = async (label: string, systems: number, staff: number, scale: number, keep = true) => {
    const measured = await session.measureSheet(partId, { staffSpaceMm: staff, fingeringScale: scale, systems, ...chosen.spacing }, { includeFirstPageOnOverflow: true });
    const fit = fits(outcomeOf(measured));
    const perLine = measured.page ? lines(pageGeometry(new DOMParser().parseFromString(measured.page.svg, "image/svg+xml"), measured.page.fingerings)) : [];
    const candidate: Candidate = {
      score, part: partName, label, systems: perLine.length, staffMm: staff, fingeringScale: scale,
      digitMm: Math.round(fingerMm(scale, staff) * 100) / 100, fits: fit, pages: measured.pageCount,
      measures: perLine.map((line) => line.measures), roomMm: perLine.map((line) => line.roomMm),
      ...(keep && measured.page ? { svg: measured.page.svg, fingerings: measured.page.fingerings } : {}),
    };
    return candidate;
  };
  const drawn = await measure("linhas do espaçamento", 0, chosen.staffMm, chosen.scale);
  candidates.push(drawn);
  const count = drawn.systems;
  const index = SHEET_UNITS.findIndex((unit) => Math.abs(staffMm(unit) - chosen.staffMm) < 1e-6);
  // `systems` lines spread evenly, at the first staff steps down that fit (`wanted` of them), each with
  // the largest fingering scale that fits there.
  const spread = async (systems: number, wanted: number) => {
    let kept = 0;
    for (let step = 0; step <= 20 && kept < wanted && index + step < SHEET_UNITS.length; step++) {
      const staff = staffMm(SHEET_UNITS[index + step]);
      for (let scale = chosen.scale; scale >= SIZING_CONSTANTS.fingeringMin - 1e-9; scale = Math.round((scale - SIZING_CONSTANTS.fingeringStep) * 100) / 100) {
        const label = `${systems} linhas iguais, pauta −${step}`;
        const tried = await measure(label, systems, staff, scale, false);
        if (tried.fits && tried.systems === systems) {
          candidates.push(await measure(label, systems, staff, scale));
          kept++;
          break;
        }
      }
    }
  };
  await spread(count, 1);
  await spread(count + 1, 2);
}
/** Smart formatting as the conversion runs it, keeping the sizes it chose for each part. */
const recording = (score: string): RunSmartFormatting => async (session, parts, profile, options) => {
  const result = await runSmartFormatting(session, parts, profile, options);
  for (const part of result.parts) {
    const target = parts.find(({ part: candidate }) => candidate.ordinal === part.ordinal)?.part;
    const { staffSize, fingering, spacing } = part.formatting;
    if (target && experiment.has(`${score}/${target.name}`) && staffSize !== undefined) {
      const given = spacingsFor(profile, target)[0];
      await layOutCandidates(session, score, target.name, target.id, {
        staffMm: staffSize, scale: fingering?.size ?? SIZING_CONSTANTS.fingeringMin,
        spacing: spacing ? { spacingLinear: spacing.linear ?? given.spacingLinear, spacingNonLinear: spacing.nonLinear ?? given.spacingNonLinear } : given,
      });
    }
  }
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

export const summary = () => ({ stages: stages.summary(), calls: calls.summary(), sizes, candidates });
export const dispose = () => libraries.dispose();
