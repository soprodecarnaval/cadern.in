import type { FormattingProfile } from "../../types/formattingProfile";
import type { Part, ScoreSession } from "../../src/lib/browserScore/types";
import { outcomeOf, searchSheetSizes } from "../../src/lib/smartFormatting/sheetSizes";
import { fingerMm, searchSizes, staffMm } from "../../src/lib/smartFormatting/sizing";
import { SIZING_CONSTANTS } from "../../src/lib/smartFormatting/sizingConstants";
import type { SizingCandidate } from "./rendered";
import type { Calibration } from "./calibration";

export async function measureSizingCandidates(
  session: ScoreSession,
  part: Part,
  profile: FormattingProfile,
  sizing: Calibration["sizing"] | undefined,
): Promise<SizingCandidate[]> {
  const constants = {
    ...SIZING_CONSTANTS,
    ...(sizing && {
      fingeringMin: sizing.F_MIN,
      fingeringMax: sizing.F_MAX,
      digitHeight: sizing.FINGER_DIGIT_PER_SCALE,
    }),
    tradeOffSteps: 0,
  };
  const signal = new AbortController().signal;
  const largest = await searchSheetSizes(session, part, profile, { signal, constants });
  if (!largest.fits || largest.fingeringScale === null) {return [];}
  const candidate = (steps: number, staff: number, scale: number) => ({
    steps, staffMm: staff, digitMm: fingerMm(scale, staff, constants),
  });
  const found = [candidate(0, largest.staffSpaceMm, largest.fingeringScale)];
  const floor = Math.max(1, sizing?.STAFF_MIN ?? SIZING_CONSTANTS.staffMinMm);
  for (let steps = 1; steps <= 3; steps++) {
    const staff = Math.round((largest.staffSpaceMm - steps * 0.05) * 100) / 100;
    if (staff < floor) {break;}
    const next = await searchSizes({
      fixed: { staffSpaceMm: staff },
      spacings: [largest.spacing],
      constants,
      signal,
      fit: async (unit, fingeringScale, spacing) => outcomeOf(await session.measureSheet(
        part.id, { staffSpaceMm: staffMm(unit), fingeringScale, ...spacing }, { signal },
      )),
    });
    if (next.fits && next.fingeringScale !== null) {found.push(candidate(steps, staff, next.fingeringScale));}
  }
  return found;
}
