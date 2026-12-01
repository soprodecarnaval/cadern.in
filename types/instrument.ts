import z from "zod";

export const zInstrument = z.enum([
  "trompete",
  "trompete pirata",
  "trombone",
  "trombone pirata",
  "sax alto",
  "sax soprano",
  "sax tenor",
  "sax baritono",
  "flauta",
  "bombardino",
  "tuba",
  "tuba eb",
  "clarinete",
]);
export type Instrument = z.infer<typeof zInstrument>;

/** "trompete pirata" → "trompete": piratas are read and printed as their instrument. */
export const plainInstrument = (instrument: Instrument): Instrument =>
  instrument.replace(/ pirata$/, "") as Instrument;

/** The instruments a songbook is read and printed for: all but the piratas. */
export const printInstruments = zInstrument.options.filter(
  (instrument) => plainInstrument(instrument) === instrument,
);

/**
 * An instrument's parts, pirata or not, or its fallback's when it has
 * none of its own.
 */
export function partsFor<T extends { instrument: Instrument }>(
  parts: readonly T[] | undefined,
  instrument: Instrument,
  fallback?: Instrument,
): T[] {
  const of = (wanted: Instrument) =>
    (parts ?? []).filter((p) => plainInstrument(p.instrument) === plainInstrument(wanted));
  const own = of(instrument);
  return own.length === 0 && fallback ? of(fallback) : own;
}


const instrumentOrder = new Map<string, number>(zInstrument.options.map((instrument, index) => [instrument, index]));

export function compareInstrumentOrder(a: string | null, b: string | null): number {
  return (instrumentOrder.get(a ?? "") ?? instrumentOrder.size) -
    (instrumentOrder.get(b ?? "") ?? instrumentOrder.size);
}
