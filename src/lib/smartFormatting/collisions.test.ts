import { readFileSync } from "node:fs";
import { DOMParser } from "@xmldom/xmldom";
import { describe, expect, it, vi } from "vitest";
import { COLLISION_CONSTANTS } from "./collisionConstants";
import { collisionsOf, resolveCollisions, resolveWithEscalation, type Resolution } from "./collisions";
import { pageGeometry, trimOf, type Box, type FingeringPlacement, type PageGeometry } from "./geometry";

// Synthetic pages in mm: 100 × 50 mm, staff space 2 mm, one system with one staff from y 20 to 28
// (x 5–95). Boxes are given as [class, id, x, y, w, h].
type Spec = [className: string, id: string, x: number, y: number, w: number, h: number, extra?: Partial<Box>];
const MOVABLE = new Set(["fing", "reh", "tempo", "dir", "repeatMark", "ending"]);
const boxOf = ([className, id, x, y, w, h, extra = {}]: Spec): Box => ({
  id, kind: className === "fing" ? "fingering" : className === "note" ? "notehead" : "text", class: className,
  x, y, w, h, movable: MOVABLE.has(className), measure: className === "ending" ? -1 : 0, system: 0, ...extra,
});
const page = (...specs: Spec[]): PageGeometry => ({
  staffSpaceMm: 2,
  area: { widthMm: 100, heightMm: 50 },
  systems: [{ staves: [{ top: 20, bottom: 28, left: 5, right: 95 }], elements: specs.map(boxOf) }],
  clamped: [],
});
// A measure from x 5 to 95: a barline at each end.
const BARS: Spec[] = [["barLine", "b0", 5, 20, 0.2, 8], ["barLine", "b1", 94.8, 20, 0.2, 8]];
const NOTE: Spec = ["note", "n1", 40, 22, 2, 2];
const shifts = (resolution: Resolution) => resolution.shifts.map(({ box, dx, dy }) => [box.id, dx, dy]);

describe("resolveCollisions", () => {
  it("moves a marking off a fixed element", () => {
    // A tempo text over the top of a note on the top line.
    const geometry = page(...BARS, ["note", "n1", 30, 19, 2, 2], ["tempo", "t1", 28, 17, 8, 3]);
    expect(collisionsOf(geometry)).toHaveLength(1);
    const resolution = resolveCollisions(geometry, { defaults: {} });
    expect(shifts(resolution)).toEqual([["t1", 0, -1]]);
    expect(resolution).toMatchObject({ unresolved: [], fingeringsUnresolved: 0, before: 1, after: 0 });
  });

  it("uses a preferred clearance to choose among nearby positions", () => {
    const geometry = page(...BARS, ["note", "n1", 30, 19, 2, 2], ["tempo", "t1", 28, 17, 8, 3]);
    const resolution = resolveCollisions(geometry, {
      constants: { ...COLLISION_CONSTANTS, wStyle: 2 },
      defaults: { tempo: { side: "above", distance: 1.5, dx: 0, spread: 1, sideShare: 1, samples: 20 } },
    });
    expect(shifts(resolution)).toEqual([["t1", 0, -3]]);
    expect(resolution.unresolved).toEqual([]);
  });

  it("leaves a fingering alone when moving the tempo clears it", () => {
    const geometry = page(...BARS, NOTE, ["fing", "f1", 40.2, 15, 1.6, 2.6, { startId: "n1" }], ["tempo", "t1", 37, 14, 10, 3]);
    const resolution = resolveCollisions(geometry);
    expect(shifts(resolution).map(([id]) => id)).toEqual(["t1"]);
    expect(resolution.shifts[0].dy).toBeLessThan(0);
    expect(resolution.unresolved).toEqual([]);
  });

  it("moves a volta before the fingering under it", () => {
    const geometry = page(...BARS, NOTE, ["fing", "f1", 40.2, 15, 1.6, 2.6, { startId: "n1" }], ["ending", "e1", 30, 13, 30, 3]);
    // 1 mm clears the digit; one more step keeps digitClearanceSp (0.6 mm) from it.
    expect(shifts(resolveCollisions(geometry))).toEqual([["e1", 0, -2]]);
  });

  it("raises a volta over tall digits, past the 3 staff spaces other moves get", () => {
    // Digits from y 9 to 17.5 under a volta at 13–16: it has to rise 7 mm (3.5 staff spaces), and
    // a step more to keep clear of them.
    const geometry = page(...BARS, NOTE, ["fing", "f1", 40, 9, 3, 8.5, { startId: "n1" }], ["ending", "e1", 30, 13, 30, 3]);
    const resolution = resolveCollisions(geometry);
    expect(shifts(resolution)).toEqual([["e1", 0, -8]]);
    expect(resolution.unresolved).toEqual([]);
    const lower = resolveCollisions(geometry, { constants: { ...COLLISION_CONSTANTS, maxRiseSp: 3 } });
    expect(lower.unresolved.map(({ box, with: other }) => [box.id, other?.id])).toEqual([["e1", "f1"]]);
  });

  it("raises rehearsal marks and segno over digits up to a staff space below the system above", () => {
    // A system above with its staff from y 5 to 13; this one's staff from 30 to 38. The digits are
    // too wide for a move sideways.
    const twoSystems = (digitTop: number, marking: string): PageGeometry => ({
      ...page(),
      systems: [
        { staves: [{ top: 5, bottom: 13, left: 5, right: 95 }], elements: [] },
        { staves: [{ top: 30, bottom: 38, left: 5, right: 95 }], elements: ([
          ["barLine", "b0", 5, 30, 0.2, 8], ["barLine", "b1", 94.8, 30, 0.2, 8], ["note", "n1", 40, 31, 2, 2],
          ["fing", "f1", 30, digitTop, 20, 28 - digitTop, { startId: "n1" }], [marking, "m1", 38, 25, 4, 3],
        ] as Spec[]).map((spec) => ({ ...boxOf(spec), system: 1 })) },
      ],
    });
    for (const marking of ["reh", "repeatMark"]) {
      // Clear above digits from 19: at y 16, past the middle between the systems (21.5).
      expect(resolveCollisions(twoSystems(19, marking)).unresolved).toEqual([]);
      // Digits from 17 would need it at 14, less than a staff space below the staff above (13).
      expect(resolveCollisions(twoSystems(17, marking)).unresolved.map(({ box, with: other }) => [box.id, other?.id].sort()))
        .toEqual([["f1", "m1"]]);
    }
  });

  it("lifts a segno wedged between two digits above them", () => {
    // Digits at 15–18 mm; the segno between them overlaps each by 0.1 mm, below a collision.
    const geometry = page(...BARS, NOTE, ["note", "n2", 46, 22, 2, 2],
      ["fing", "f1", 40, 15, 2, 3, { startId: "n1" }], ["fing", "f2", 46, 15, 2, 3, { startId: "n2" }],
      ["repeatMark", "s1", 41.9, 15, 4.2, 3]);
    expect(collisionsOf(geometry)).toEqual([]);
    const [shift] = resolveCollisions(geometry).shifts;
    expect(shift).toMatchObject({ dx: 0 });
    // Its bottom at least digitClearanceSp (0.6 mm) above the digits' top.
    expect(15 + shift.dy + 3).toBeLessThanOrEqual(15 - 0.6);
  });

  it("takes a place out of the collision without the margin when none keeps it", () => {
    // A volta at the top of the page on a digit; below them, notes fill the measure. Up 1 mm clears
    // the digit but leaves 0.5 mm to it; 2 mm would leave the page.
    const geometry = page(...BARS, NOTE, ["note", "n9", 30, 7, 30, 13],
      ["fing", "f1", 40, 4, 2, 2.6, { startId: "n1" }], ["ending", "e1", 30, 1.5, 30, 3]);
    const resolution = resolveCollisions(geometry);
    expect(shifts(resolution)).toEqual([["e1", 0, -1]]);
    expect(resolution.unresolved).toEqual([]);
  });

  it("accepts digits on accents, accidentals and other digits", () => {
    const geometry = page(...BARS, NOTE,
      ["fing", "f1", 40, 15, 2, 3, { startId: "n1" }], ["artic", "a1", 40.5, 17, 1, 1],
      ["fing", "f2", 41.2, 15, 2, 3, { startId: "n1" }], ["accid", "x1", 60, 21, 1.5, 3],
      ["fing", "f3", 59.8, 20, 2, 3, { startId: "n1" }]);
    const resolution = resolveCollisions(geometry);
    expect(resolution).toMatchObject({ unresolved: [], fingeringsUnresolved: 0 });
    // The corpus metric still counts them.
    expect(resolution.after).toBe(resolution.before);
    expect(resolution.after).toBeGreaterThan(0);
  });

  it("keeps adjacent volta strokes aligned when only one clearance changes", () => {
    const geometry = page(...BARS,
      ["ending", "e1", 15, 11, 28, 5, { voltaLine: { left: 15, right: 43, y: 12 } }],
      ["ending", "e2", 44, 12, 28, 4, { voltaLine: { left: 44, right: 72, y: 12 } }],
      ["fing", "f1", 25, 14, 2, 3]);
    const resolution = resolveCollisions(geometry);
    const [first, second] = resolution.geometry.systems[0].elements.filter((box) => box.voltaLine);
    expect(first.voltaLine!.y).toBe(second.voltaLine!.y);
    expect(first.voltaLine!.y).toBeLessThan(12);
    expect(shifts(resolution).map(([id]) => id)).toEqual(["e1", "e2"]);
    expect(resolution.unresolved).toEqual([]);
  });

  it("levels neighboring voltas even when no height is clear of every fingering", () => {
    // A column of fingerings crosses every height the first volta may take.
    const geometry = page(...BARS,
      ["ending", "e1", 15, 11, 28, 4, { voltaLine: { left: 15, right: 43, y: 12 } }],
      ["ending", "e2", 44, 12, 28, 4, { voltaLine: { left: 44, right: 72, y: 13 } }],
      ["fing", "f1", 20, 4, 2, 15]);
    const [first, second] = resolveCollisions(geometry).geometry.systems[0].elements.filter((box) => box.voltaLine);
    expect(first.voltaLine!.y).toBe(second.voltaLine!.y);
  });

  it("levels a first and second ending across the repeat barline between them, moving them only up or down", () => {
    // 1 and 2 apart by 3.3 mm (a repeat barline); the second sits on fingerings.
    const geometry = page(...BARS,
      ["ending", "e1", 15, 11, 28, 4, { voltaLine: { left: 15, right: 43, y: 11 } }],
      ["ending", "e2", 46.3, 11, 20, 4, { voltaLine: { left: 46.3, right: 66.3, y: 11 } }],
      ["fing", "f1", 50, 12, 2, 3]);
    const resolution = resolveCollisions(geometry);
    const [first, second] = resolution.geometry.systems[0].elements.filter((box) => box.voltaLine);
    expect(first.voltaLine!.y).toBe(second.voltaLine!.y);
    expect(resolution.shifts.filter(({ box }) => box.class === "ending").every(({ dx }) => dx === 0)).toBe(true);
  });

  it("raises neighboring voltas together and lowers the rehearsal mark at their right edge", () => {
    const geometry = page(...BARS,
      ["ending", "e1", 15, 11, 28, 4, { voltaLine: { left: 15, right: 43, y: 11 } }],
      ["ending", "e2", 44, 12, 28, 4, { voltaLine: { left: 44, right: 72, y: 12 } }],
      ["reh", "f", 71.9, 10, 4, 4]);
    const result = resolveCollisions(geometry);
    const [first, second, mark] = result.geometry.systems[0].elements.slice(-3);
    expect(first.voltaLine!.y).toBe(second.voltaLine!.y);
    expect(first.voltaLine!.y).toBeLessThan(11);
    expect(mark.y).toBeGreaterThan(10);
    expect(mark.y + mark.h).toBeLessThanOrEqual(20);
    expect(result.unresolved).toEqual([]);
  });

  it("never moves a fingering, even when nothing else can clear it", () => {
    // A fermata (fixed) over the fingering: the collision is left for the person to see.
    const geometry = page(...BARS, NOTE, ["fing", "f1", 40.2, 15, 1.6, 2.6, { startId: "n1" }], ["fermata", "x1", 39, 16, 4, 2]);
    const resolution = resolveCollisions(geometry);
    expect(resolution.shifts).toEqual([]);
    expect(resolution.unresolved.map(({ box: { id }, reason }) => [id, reason])).toEqual([["f1", "fixed"]]);
    expect(resolution.fingeringsUnresolved).toBe(1);
  });

  it("never moves a fingering when the marking on it is held in place", () => {
    // The direction is boxed in by fixed elements: neither it nor the fingering moves.
    const geometry = page(...BARS, NOTE,
      ["fing", "f1", 40.2, 15, 1.6, 2.6, { startId: "n1" }], ["dir", "d1", 39, 13.5, 4, 2.5],
      ["symbol", "w1", 20, 6, 60, 7.4], ["symbol", "w2", 33, 13.5, 5.9, 6], ["symbol", "w3", 43.1, 13.5, 6, 6],
      ["symbol", "w4", 20, 28.5, 60, 10], ["symbol", "g1", 38.9, 16, 1.2, 4], ["symbol", "g2", 41.9, 16, 1.2, 4]);
    const resolution = resolveCollisions(geometry);
    expect(resolution.shifts.filter(({ box }) => box.class === "fing")).toEqual([]);
    expect(resolution.fingeringsUnresolved).toBe(1);
  });

  it("never moves a fingering sideways either", () => {
    // Blocked above and below, with a gap on the left only.
    const blocks: Spec[] = [["symbol", "up", 38, 5, 8, 9.9], ["symbol", "right", 41.2, 14, 4, 6], ["symbol", "low", 38, 17.5, 8, 2.5]];
    const geometry = page(...BARS, NOTE, ["note", "n2", 36, 22, 2, 2], ["fing", "f1", 40.2, 15, 1.6, 2.6, { startId: "n1" }], ...blocks);
    const resolution = resolveCollisions(geometry);
    expect(resolution.shifts).toEqual([]);
    expect(resolution.fingeringsUnresolved).toBe(1);
  });

  it("brings D.S. text across the right side back inside", () => {
    const geometry = page(...BARS, ["dir", "ds", 93, 15, 9, 3, { measure: 0 }]);
    expect(trimOf(geometry).right).toBe(2);
    const resolution = resolveCollisions(geometry);
    expect(shifts(resolution)).toEqual([["ds", -2, 0]]);
    expect(trimOf(resolution.geometry).right).toBe(0);
    expect(resolution.unresolved).toEqual([]);
  });

  it("keeps a marking on its own side of the gap between systems", () => {
    const geometry = page(
      ["tempo", "t1", 30, 29, 12, 5],
      ["symbol", "wall", 20, 10, 50, 21.5],
    );
    geometry.systems.push({ staves: [{ top: 38, bottom: 46, left: 5, right: 95 }], elements: [] });
    const resolution = resolveCollisions(geometry);
    expect(shifts(resolution)).toEqual([]);
    expect(resolution.unresolved.map(({ reason }) => reason)).toEqual(["fixed"]);
  });

  it("reports what it cannot resolve, and moves nothing for it", () => {
    // A fingering inside a slur box with no room within ±3 staff spaces.
    const geometry = page(...BARS, NOTE, ["fing", "f1", 40.2, 15, 1.6, 2.6, { startId: "n1" }], ["slur", "s1", 30, 7, 20, 13]);
    const resolution = resolveCollisions(geometry);
    expect(resolution.shifts).toEqual([]);
    expect(resolution.unresolved.map(({ box, with: other, reason }) => ({ id: box.id, other: other?.id, reason })))
      .toEqual([{ id: "f1", other: "s1", reason: "fixed" }]);
    expect(resolution).toMatchObject({ fingeringsUnresolved: 1, before: 1, after: 1 });
  });

  it("reports a marking it cannot bring back inside", () => {
    const geometry = page(["dir", "d1", -5, 15, 4, 3, { measure: -1 }], ["symbol", "w", 0, 0, 30, 50]);
    const resolution = resolveCollisions(geometry);
    expect(resolution.unresolved.map(({ box, reason }) => ({ id: box.id, reason }))).toEqual([{ id: "d1", reason: "outside" }]);
  });

  it("gives the same moves for the same geometry and constants", () => {
    const fingerings = JSON.parse(readFileSync(new URL("./fixtures/marcha.fingerings.json", import.meta.url), "utf8")) as FingeringPlacement[];
    const svg = readFileSync(new URL("./fixtures/marcha.svg", import.meta.url), "utf8");
    const geometry = () => pageGeometry(new DOMParser().parseFromString(svg, "image/svg+xml") as unknown as Document, fingerings);
    const first = resolveCollisions(geometry());
    expect(shifts(resolveCollisions(geometry()))).toEqual(shifts(first));
    // The renderer's page: repeat mark, volta and direction moved off their fingerings; the
    // fingering under the fermata stays where it is, a collision left for the person to see.
    expect(first.before).toBe(4);
    expect(first.after).toBeLessThan(first.before);
    expect(first.shifts.map(({ box }) => box.class)).toEqual(["ending", "ending", "repeatMark", "dir"]);
    const endingHeights = first.geometry.systems.flatMap(({ elements }) => elements.flatMap(({ voltaLine }) => voltaLine ? [voltaLine.y] : []));
    expect(new Set(endingHeights).size).toBe(1);
    expect(first.unresolved.map(({ box: { class: name }, reason }) => [name, reason])).toEqual([["fing", "fixed"]]);
  });

  it("weighs a learned preference when given", () => {
    const geometry = page(...BARS, ["note", "n1", 30, 19, 2, 2], ["tempo", "t1", 28, 17, 8, 3]);
    const preference = vi.fn((_box: Box, shift: { dx: number; dy: number }) => (shift.dy < 0 ? 10 : 0));
    const resolution = resolveCollisions(geometry, { constants: { ...COLLISION_CONSTANTS, wPref: 1 }, preference });
    expect(preference).toHaveBeenCalled();
    // Sideways instead of up.
    expect(shifts(resolution)).toEqual([["t1", 4, 0]]);
  });
});

describe("resolveWithEscalation", () => {
  // The fingering in the slur can only be cleared at smaller sizes.
  const stuck = page(...BARS, NOTE, ["fing", "f1", 40.2, 15, 1.6, 2.6, { startId: "n1" }], ["slur", "s1", 30, 7, 20, 13]);
  const clear = page(...BARS, NOTE, ["fing", "f1", 40.2, 15, 1.6, 2.6, { startId: "n1" }]);

  it("keeps the first sizes when nothing stays in a collision", async () => {
    const layout = vi.fn(() => Promise.resolve(clear));
    const escalation = await resolveWithEscalation({ sizes: ["S", "F-1", "S-1"], layout });
    expect(layout).toHaveBeenCalledTimes(1);
    expect(escalation).toMatchObject({ attempt: { sizes: "S" }, retries: 0 });
  });

  it("retries with the next smaller sizes, never more than twice", async () => {
    const layout = vi.fn((_sizes: string) => Promise.resolve(stuck));
    const escalation = await resolveWithEscalation({ sizes: ["S", "F-1", "S-1", "S-2"], layout });
    expect(layout.mock.calls.map(([sizes]) => sizes)).toEqual(["S", "F-1", "S-1"]);
    expect(escalation).toMatchObject({ attempt: { sizes: "S" }, retries: 2 });
    expect(escalation.attempt?.resolution.fingeringsUnresolved).toBe(1);
  });

  it("stops at the first retry that clears the fingerings, and skips sizes that do not fit", async () => {
    const pages: Record<string, PageGeometry | null> = { S: stuck, "F-1": null, "S-1": clear };
    const layout = vi.fn((sizes: string) => Promise.resolve(pages[sizes]));
    const escalation = await resolveWithEscalation({ sizes: ["S", "F-1", "S-1"], layout });
    expect(layout).toHaveBeenCalledTimes(3);
    expect(escalation).toMatchObject({ attempt: { sizes: "S-1" }, retries: 2 });
    const once = await resolveWithEscalation({ sizes: ["S", "S-1", "S-2"], layout: (sizes: string) => Promise.resolve(sizes === "S" ? stuck : clear) });
    expect(once).toMatchObject({ attempt: { sizes: "S-1" }, retries: 1 });
  });

  it("stops when aborted", async () => {
    const controller = new AbortController();
    const layout = vi.fn(() => { controller.abort(); return Promise.resolve(stuck); });
    await expect(resolveWithEscalation({ sizes: ["S", "F-1"], layout, signal: controller.signal })).rejects.toThrow();
    expect(layout).toHaveBeenCalledTimes(1);
  });
});
