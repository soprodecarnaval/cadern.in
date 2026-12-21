import { describe, expect, it } from "vitest";
import { chooseLines, crowded, type LineLayout, type LineSizes } from "./lines";
import { fingerMm } from "./sizing";
import { SIZING_CONSTANTS } from "./sizingConstants";

type Call = { staff: number; scale: number | null; systems: number | undefined };
/**
 * A part laid out by rules: `natural` lines as the spacing draws them; `fits(staff, scale, lines)`
 * for a set number of lines; the room per note on the most crowded line is `room / lines × staff`.
 */
function model({ natural = 3, fits, room = 2 }: { natural?: number; fits: (staff: number, scale: number | null, lines: number) => boolean; room?: number }) {
  const calls: Call[] = [];
  const lay = (sizes: LineSizes, systems: number | undefined): Promise<LineLayout<string>> => {
    calls.push({ staff: sizes.staffSpaceMm, scale: sizes.fingeringScale, systems });
    const lines = systems ?? natural;
    const ok = systems === undefined || fits(sizes.staffSpaceMm, sizes.fingeringScale, lines);
    return Promise.resolve({ fits: ok, systems: lines, tightestMm: room * lines * sizes.staffSpaceMm, page: `${sizes.staffSpaceMm}/${String(sizes.fingeringScale)}/${lines}` });
  };
  return { calls, lay };
}
const sizes = { staffSpaceMm: 1.8, fingeringScale: 1.5 };
// Digits at 1.5 on a 1.8 mm staff are 4.0 mm tall: crowded below 5.0 mm of room per note.
const roomy = 1.2; // 3 lines × 1.8 mm × 1.2 = 6.5 mm
const tight = 0.8; // 4.3 mm with 3 lines, 5.8 mm with 4

describe("crowded", () => {
  it("compares the room per note on the tightest line with the digit height", () => {
    const digit = fingerMm(1.5, 1.8);
    expect(crowded({ tightestMm: SIZING_CONSTANTS.minRoomPerDigit * digit - 0.01 }, sizes)).toBe(true);
    expect(crowded({ tightestMm: SIZING_CONSTANTS.minRoomPerDigit * digit }, sizes)).toBe(false);
    expect(crowded({ tightestMm: 0.1 }, { staffSpaceMm: 1.8, fingeringScale: null })).toBe(false);
  });
});

describe("chooseLines", () => {
  it("keeps the lines the spacing gives when they are even and roomy, writing them only over a set count", async () => {
    const { lay } = model({ fits: (_staff, _scale, lines) => lines <= 3, room: roomy });
    expect(await chooseLines({ sizes, lay, own: "auto" })).toMatchObject({ sizes, systems: undefined, rule: "spacing" });
    expect(await chooseLines({ sizes, lay, own: 5 })).toMatchObject({ sizes, systems: 3, rule: "spacing" });
  });

  it("steps the fingerings down until the lines can be even, instead of Verovio's uneven breaks", async () => {
    // Even lines fit from scale 1.45 down; the spacing's own drawing (uneven) fits at 1.5.
    const { lay } = model({ fits: (_staff, scale, lines) => lines <= 3 && scale! <= 1.45, room: roomy });
    expect(await chooseLines({ sizes, lay, own: "auto" })).toMatchObject({
      sizes: { staffSpaceMm: 1.8, fingeringScale: 1.45 }, systems: 3, rule: "even", layout: { page: "1.8/1.45/3" },
    });
  });

  it("takes one more line whenever it fits at the same sizes", async () => {
    const { lay } = model({ fits: (_staff, _scale, lines) => lines <= 4, room: roomy });
    expect(await chooseLines({ sizes, lay, own: "auto" })).toMatchObject({ sizes, systems: 4, rule: "extra" });
  });

  it("gives crowded lines one more line on a staff up to four steps smaller", async () => {
    // 4 lines fit from 1.6 mm (4 steps down) at any scale.
    const { lay } = model({ fits: (staff, _scale, lines) => lines <= 3 || staff <= 1.6 + 1e-9, room: tight });
    expect(await chooseLines({ sizes, lay, own: "auto" })).toMatchObject({
      sizes: { staffSpaceMm: 1.6, fingeringScale: 1.5 }, systems: 4, rule: "crowded",
    });
    const tooFar = model({ fits: (staff, _scale, lines) => lines <= 3 || staff <= 1.55 + 1e-9, room: tight });
    expect(await chooseLines({ sizes, lay: tooFar.lay, own: "auto" })).toMatchObject({ sizes, systems: undefined, rule: "spacing" });
    expect(Math.min(...tooFar.calls.map((call) => call.staff))).toBeCloseTo(1.6);
  });

  it("takes the tallest digits among the layouts with one more line", async () => {
    // At 1.8 mm only scale 1.3 fits (3.47 mm digits); at 1.6 mm, 1.5 does (3.55 mm).
    const { lay } = model({ fits: (staff, scale, lines) => lines <= 3 || scale! <= 1.3 || staff <= 1.6 + 1e-9, room: tight });
    expect(await chooseLines({ sizes, lay, own: "auto" })).toMatchObject({ sizes: { staffSpaceMm: 1.6, fingeringScale: 1.5 }, rule: "crowded" });
  });

  it("never gives the digits up beyond what four staff steps at the same scale would", async () => {
    // One more line fits only at scale 1.2 (3.2 mm digits, under the 3.55 mm of 1.5 at 1.6 mm).
    const { lay } = model({ fits: (_staff, scale, lines) => lines <= 3 || scale! <= 1.2, room: tight });
    expect(await chooseLines({ sizes, lay, own: "auto" })).toMatchObject({ sizes, systems: undefined, rule: "spacing" });
  });

  it("does not shrink anything for roomy lines or parts without fingerings", async () => {
    const roomyPart = model({ fits: (staff, _scale, lines) => lines <= 3 || staff <= 1.6 + 1e-9, room: roomy });
    expect(await chooseLines({ sizes, lay: roomyPart.lay, own: "auto" })).toMatchObject({ sizes, rule: "spacing" });
    expect(roomyPart.calls.every((call) => call.staff === 1.8 && call.scale === 1.5)).toBe(true);
    const plain = model({ fits: (staff, _scale, lines) => lines <= 3 || staff <= 1.6 + 1e-9, room: 0.1 });
    const noFingerings = { staffSpaceMm: 1.8, fingeringScale: null };
    expect(await chooseLines({ sizes: noFingerings, lay: plain.lay, own: "auto" })).toMatchObject({ sizes: noFingerings, rule: "spacing" });
  });

  it("tries nothing else for a part that does not fit one page", async () => {
    const calls: Call[] = [];
    const lay = (at: LineSizes, systems: number | undefined) => {
      calls.push({ staff: at.staffSpaceMm, scale: at.fingeringScale, systems });
      return Promise.resolve({ fits: false, systems: 0, tightestMm: Infinity, page: "" });
    };
    expect(await chooseLines({ sizes, lay, own: 4 })).toMatchObject({ sizes, systems: undefined, rule: "spacing" });
    expect(calls).toHaveLength(1);
  });
});
