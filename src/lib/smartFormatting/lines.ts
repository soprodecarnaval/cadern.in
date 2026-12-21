// How many lines (systems) a part is drawn with once its sizes are chosen (task 033). Pure: the
// layouts come from an injected `lay`, so the decisions are tested without the engine; index.ts
// wires it to measureSheet.
//
// 1. Even lines. The renderer spreads the measures evenly over the lines the spacing gives; when
//    that does not fit one page it falls back to Verovio's breaks, which fill the first lines and
//    leave the last one short. Instead, the fingering scale and then the staff step down until the
//    even lines fit.
// 2. One more line at the same sizes, whenever it fits.
// 3. Crowded lines. When the most crowded line has less room per note than minRoomPerDigit times
//    the digit height, one more line is tried down to extraLineStaffSteps staffs smaller (below
//    staffMinMm too), each with the largest fingering scale that fits. Of those no longer crowded,
//    the tallest digits win, and never shorter than the same scale extraLineStaffSteps staffs smaller.
import { fingerMm, fingeringScales, staffMm } from "./sizing";
import { SHEET_UNITS, SIZING_CONSTANTS, type SizingConstants } from "./sizingConstants";

export type LineSizes = { staffSpaceMm: number; fingeringScale: number | null };

/** What one layout gave. */
export type LineLayout<Page> = {
  /** One page with nothing cut (sizing.ts `fits`). */
  fits: boolean;
  /** Lines drawn on page 1. */
  systems: number;
  /** Room per note position on the most crowded line, in mm (Infinity without notes). */
  tightestMm: number;
  page: Page;
};

export type LinesInput<Page> = {
  sizes: LineSizes;
  /** The layout as the spacing draws it (`systems` undefined), or with a set number of lines. */
  lay: (sizes: LineSizes, systems: number | undefined) => Promise<LineLayout<Page>>;
  /** The number of lines the part has set, if any: written back when the lines are not changed. */
  own: "auto" | number;
  constants?: SizingConstants;
};

export type LinesResult<Page> = {
  sizes: LineSizes;
  /** The number of lines to write; undefined to leave the part's own. */
  systems: number | undefined;
  layout: LineLayout<Page>;
  /** Which rule decided. */
  rule: "spacing" | "even" | "extra" | "crowded";
};

/** Whether a layout's most crowded line has less room per note than the digits need. */
export function crowded(layout: Pick<LineLayout<unknown>, "tightestMm">, sizes: LineSizes, constants: SizingConstants = SIZING_CONSTANTS): boolean {
  if (sizes.fingeringScale === null) {return false;}
  return layout.tightestMm < constants.minRoomPerDigit * fingerMm(sizes.fingeringScale, sizes.staffSpaceMm, constants);
}

export async function chooseLines<Page>(input: LinesInput<Page>): Promise<LinesResult<Page>> {
  const constants = input.constants ?? SIZING_CONSTANTS;
  const { sizes } = input;
  const known = new Map<string, Promise<LineLayout<Page>>>();
  const lay = (at: LineSizes, systems: number | undefined) => {
    const key = `${at.staffSpaceMm}|${String(at.fingeringScale)}|${String(systems)}`;
    if (!known.has(key)) {known.set(key, input.lay(at, systems));}
    return known.get(key)!;
  };
  const natural = await lay(sizes, undefined);
  const spacing: LinesResult<Page> = { sizes, systems: input.own === "auto" ? undefined : natural.systems, layout: natural, rule: "spacing" };
  if (!natural.fits) {return { ...spacing, systems: undefined };}
  const count = natural.systems;
  const drawn = (layout: LineLayout<Page>, systems: number) => layout.fits && layout.systems === systems;

  /** For each staff from `from` down `steps` steps, the largest scale with which `systems` lines fit. */
  async function* largest(systems: number, from: LineSizes, steps: number) {
    const index = SHEET_UNITS.findIndex((unit) => Math.abs(staffMm(unit) - from.staffSpaceMm) < 1e-6);
    const staffs = index < 0 ? [from.staffSpaceMm] : SHEET_UNITS.slice(index, index + steps + 1).map(staffMm);
    const scales = from.fingeringScale === null ? [null] : fingeringScales(constants).filter((scale) => scale <= from.fingeringScale! + 1e-9);
    for (const staffSpaceMm of staffs) {
      const at = (scale: number | null) => ({ staffSpaceMm, fingeringScale: scale });
      // Fitting is monotone in the scale: the smallest first, then a binary search.
      if (!drawn(await lay(at(scales[0]), systems), systems)) {continue;}
      let low = 0, high = scales.length - 1;
      while (low < high) {
        const middle = (low + high + 1) >> 1;
        if (drawn(await lay(at(scales[middle]), systems), systems)) {low = middle;} else {high = middle - 1;}
      }
      yield { sizes: at(scales[low]), layout: await lay(at(scales[low]), systems) };
    }
  }
  const digits = (at: LineSizes) => at.fingeringScale === null ? 0 : fingerMm(at.fingeringScale, at.staffSpaceMm, constants);

  // 1. Even lines.
  let current = spacing;
  const even = await lay(sizes, count);
  if (!drawn(even, count)) {
    // The first staff where they fit.
    for await (const found of largest(count, sizes, constants.extraLineStaffSteps)) {
      current = { sizes: found.sizes, systems: count, layout: found.layout, rule: "even" };
      break;
    }
  }
  // 2. One more line at the same sizes.
  const more = await lay(current.sizes, count + 1);
  if (drawn(more, count + 1)) {return { sizes: current.sizes, systems: count + 1, layout: more, rule: "extra" };}
  // 3. Crowded lines: one more line, down to extraLineStaffSteps staffs smaller.
  if (crowded(current.layout, current.sizes, constants)) {
    const index = SHEET_UNITS.findIndex((unit) => Math.abs(staffMm(unit) - current.sizes.staffSpaceMm) < 1e-6);
    const lowest = SHEET_UNITS[Math.min(index + constants.extraLineStaffSteps, SHEET_UNITS.length - 1)];
    const shortest = index < 0 ? digits(current.sizes) : digits({ ...current.sizes, staffSpaceMm: staffMm(lowest) });
    let best: { sizes: LineSizes; layout: LineLayout<Page> } | null = null;
    for await (const found of largest(count + 1, current.sizes, constants.extraLineStaffSteps)) {
      if (crowded(found.layout, found.sizes, constants) || digits(found.sizes) < shortest - 1e-9) {continue;}
      if (!best || digits(found.sizes) > digits(best.sizes) + 1e-9) {best = found;}
    }
    if (best) {return { sizes: best.sizes, systems: count + 1, layout: best.layout, rule: "crowded" };}
  }
  return current;
}
