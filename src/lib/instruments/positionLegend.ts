// The "position(valves)" key printed beside a songbook page, for players who
// learned valve numbers: 1(0), 2(2), 3(1) …
//
// Stored pages don't say which notation they were drawn with, and older
// trumpet parts are numbered by valves, so the notation is read from the
// page's own fingerings. A page that could be either gets no key.
import type { Instrument } from "../../../types/instrument";
import { TUBA_3V_LOWEST, TUBA_LOW_VALVES, VALVE_POSITIONS } from "./fingerings";
import { chosenFamily } from "./index";

const VALVES: ReadonlyMap<number, string> = new Map([
  ...Object.entries(VALVE_POSITIONS).map(([valves, position]) => [position, valves] as const),
  // Tuba notes below the 3-valve range continue the count, as fingeringFunction writes them.
  ...Object.entries(TUBA_LOW_VALVES).map(([index, valves]) => [7 + TUBA_3V_LOWEST - Number(index), valves] as const),
]);
const VALVE_TEXTS: ReadonlySet<string> = new Set(VALVES.values());
const LAST_3V_POSITION = 7;

/** The fingering texts of a page drawn by the browser renderer (MuseScore exports have none). */
export const pageFingerings = (svg: string): string[] =>
  [...svg.matchAll(/<g\b[^>]*\sclass="fing"[^>]*>([\s\S]*?)<\/text>/g)]
    .map(([, content]) => content.replace(/<[^>]*>/g, "").trim())
    .filter(Boolean);

export type LegendEntry = { position: number; valves: string };

/** Whether a part's positions are valve positions for whoever plays it. */
function playedWithValves(part: Instrument, player: Instrument): boolean {
  const family = chosenFamily(part);
  if (family !== "trombone") {return family !== null;}
  // Slide positions, unless a Bb valve instrument reads the part as its fallback: both
  // lower Bb by a semitone each. On an Eb tuba the same numbers are other notes.
  return player === "bombardino" || player === "tuba";
}

/**
 * The key's entries for a page of `part`, or none when it isn't numbered by valve positions.
 * `player` is the songbook's instrument, which may read another instrument's part.
 */
export function positionLegend(svg: string, part: Instrument, player: Instrument = part): LegendEntry[] {
  if (!playedWithValves(part, player)) {return [];}
  const fingerings = pageFingerings(svg);
  const positions = fingerings.map(Number);
  if (!positions.every((position) => VALVES.has(position))) {return [];}
  // "1", "2" and "12" exist in both notations: some other number has to tell.
  if (!fingerings.some((text) => !VALVE_TEXTS.has(text))) {return [];}
  const last = Math.max(LAST_3V_POSITION, ...positions);
  return [...VALVES]
    .filter(([position]) => position <= last)
    .sort(([a], [b]) => a - b)
    .map(([position, valves]) => ({ position, valves }));
}
