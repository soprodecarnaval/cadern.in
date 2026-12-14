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

/**
 * The key's entries for a page, or none when it isn't numbered by positions or `player` has no
 * valves. `player` is the songbook's instrument: low brass may be reading a trombone part. Tunings
 * change which position a note gets, never the valves of a position.
 */
export function positionLegend(svg: string, player: Instrument): LegendEntry[] {
  const family = chosenFamily(player);
  if (!family || family === "trombone") {return [];}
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

/**
 * The page as `player` should see it. An Eb tuba reading a trombone part as its fallback gets no
 * fingerings: the trombone's are for Bb and would play other notes.
 */
export function pageForPlayer(svg: string, part: Instrument, player: Instrument): string {
  if (player !== "tuba eb" || chosenFamily(part) !== "trombone") {return svg;}
  return svg
    .replace(/<g\b[^>]*\sclass="fing"[^>]*>[\s\S]*?<\/text>\s*<\/g>/g, "")
    // MuseScore exports draw each fingering as a path.
    .replace(/<path\b[^>]*\sclass="Fingering"[^>]*?(?:\/>|>\s*<\/path>)/g, "");
}
