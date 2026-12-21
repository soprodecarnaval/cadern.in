// Collision resolution of smart formatting (044): moves markings out of collisions the way
// contributors do by hand, fingerings last. Pure: it works on a page geometry (042), in mm, so it is
// tested without the engine; index.ts measures the page and turns the moves into SVG moves.
//
// Markings are resolved in a priority order (RESOLUTION_ORDER: voltas, rehearsal marks, tempo,
// repeat marks, directions, fingerings), each keeping the room the ones before it took. A marking
// in a collision (or outside the page) tries positions on a grid around its own and takes the
// cheapest one that is clear:
//
//   ∞ if it overlaps a fixed element or leaves the page (or enters a staff, or leaves its measure)
//   + wOverlap × overlap with the other markings, where they stand now
//   + wTouch × overlap, below a collision, with fixed elements
//   + wDist × distance from the original position (horizontal × xDistance)
//   + wStyle × house-style penalty (below the staff, fingering off its note)
//   + wPref × learned preference (046, when given)
//
// Fingerings never move: the other markings move off them (voltas, rehearsal marks, segno and coda
// may rise further for that, and keep digitClearanceSp away from the digits), and a fingering collision nothing else can clear is left as it is
// (unresolved, for the person to see), unless it is with something a digit may touch
// (ACCEPTED_WITH_FINGERING).
import {
  ACCEPTED_WITH_FINGERING, BELOW_STAFF_PENALTY, COLLISION_CONSTANTS, MARKING_DEFAULTS, RAISED_OVER_FINGERINGS, RESOLUTION_ORDER, type CollisionConstants, type MarkingDefaults } from "./collisionConstants";
import { BENIGN_PAIRS, overlapsOf, trimOf, TRIM_TOLERANCE_MM, type Box, type PageGeometry, type StaffLines } from "./geometry";

export type Shift = { dx: number; dy: number };

/** A marking moved by `dx`, `dy` mm from where the engine drew it (`box`). */
export type MarkingShift = Shift & { box: Box };

/** Why a marking is still in trouble: it overlaps a fixed element, another marking, or leaves the page. */
export type UnresolvedReason = "fixed" | "marking" | "outside";

/** A collision (or a marking outside the page) left after the run; `box` is where the marking ends up. */
export type UnresolvedBox = { box: Box; with?: Box; reason: UnresolvedReason };

export type Resolution = {
  /** The markings moved, in the order they were resolved; never a zero move. */
  shifts: MarkingShift[];
  /** The page with the moves applied. */
  geometry: PageGeometry;
  /** Every collision (≥ minAreaSp2) and every marking outside the page that remains. */
  unresolved: UnresolvedBox[];
  /** Unresolved entries with a fingering on either side: what escalation (043) retries for. */
  fingeringsUnresolved: number;
  /** Collisions on the page before and after (overlaps ≥ minAreaSp2, as the 045 metric counts them). */
  before: number;
  after: number;
};

/** A learned placement preference (046): a cost for moving `box` by `shift`; lower is better. */
export type Preference = (box: Box, shift: Shift) => number;

export type ResolveOptions = {
  constants?: CollisionConstants;
  defaults?: MarkingDefaults;
  preference?: Preference;
};

type Rect = { x: number; y: number; w: number; h: number };

const benign = new Set(BENIGN_PAIRS.flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]));
const isBenign = (a: Box, b: Box) => benign.has(`${a.class}|${b.class}`);
const at = (box: Rect, shift: Shift): Rect => ({ x: box.x + shift.dx, y: box.y + shift.dy, w: box.w, h: box.h });
const intersection = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const touches = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const round = (mm: number) => Math.round(mm * 100) / 100;
const ZERO: Shift = Object.freeze({ dx: 0, dy: 0 });
const centerX = (rect: Rect) => rect.x + rect.w / 2;
const centerY = (rect: Rect) => rect.y + rect.h / 2;
const priority = (box: Box) => {
  const index = RESOLUTION_ORDER.indexOf(box.class);
  return index < 0 ? RESOLUTION_ORDER.length : index;
};
/** Resolution order: by class priority, then down the page and along each system. */
const byPriority = (a: Box, b: Box) =>
  priority(a) - priority(b) || a.system - b.system || a.x - b.x || a.y - b.y || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The page with each marking moved by its shift. */
export function shiftedGeometry(geometry: PageGeometry, shifts: ReadonlyMap<Box, Shift>): PageGeometry {
  return {
    ...geometry,
    systems: geometry.systems.map((system) => ({
      staves: system.staves,
      elements: system.elements.map((box) => {
        const shift = shifts.get(box);
        if (!shift || (!shift.dx && !shift.dy)) {return box;}
        const { voltaLine } = box;
        return {
          ...box, x: round(box.x + shift.dx), y: round(box.y + shift.dy),
          ...(voltaLine ? { voltaLine: {
            left: round(voltaLine.left + shift.dx), right: round(voltaLine.right + shift.dx), y: round(voltaLine.y + shift.dy),
          } } : {}),
        };
      }),
    })),
  };
}

/** Collisions on the page as the 045 corpus metric counts them: overlaps of at least `minAreaSp2`. */
export function collisionsOf(geometry: PageGeometry, constants: CollisionConstants = COLLISION_CONSTANTS) {
  return overlapsOf(geometry).filter((overlap) => overlap.area >= constants.minAreaSp2);
}

/** Whether a collision is one a fingering may have (ACCEPTED_WITH_FINGERING). */
const accepted = (a: Box, b: Box) =>
  (a.class === "fing" && ACCEPTED_WITH_FINGERING.includes(b.class)) || (b.class === "fing" && ACCEPTED_WITH_FINGERING.includes(a.class));

/**
 * What remains after the moves: every collision but those a fingering may have, and every marking
 * still outside the page.
 */
export function unresolvedOf(geometry: PageGeometry, constants: CollisionConstants = COLLISION_CONSTANTS): UnresolvedBox[] {
  const unresolved: UnresolvedBox[] = collisionsOf(geometry, constants)
    .filter(({ a, b }) => !accepted(a, b))
    .map(({ a, b }) => ({ box: a, with: b, reason: b.movable ? "marking" : "fixed" }));
  const trim = trimOf(geometry);
  const outside = new Set<Box>();
  for (const side of ["top", "bottom", "left", "right"] as const) {
    for (const box of trim.elements[side]) {if (box.movable) {outside.add(box);}}
  }
  for (const box of outside) {unresolved.push({ box, reason: "outside" });}
  return unresolved;
}

/**
 * Moves the page's markings out of collisions and back inside the page. Deterministic: the same
 * geometry and constants give the same moves.
 */
export function resolveCollisions(geometry: PageGeometry, options: ResolveOptions = {}): Resolution {
  const constants = options.constants ?? COLLISION_CONSTANTS;
  const { preference, defaults = MARKING_DEFAULTS } = options;
  const sp = geometry.staffSpaceMm > 0 ? geometry.staffSpaceMm : 1;
  const sp2 = sp * sp;
  const step = constants.stepSp * sp;
  const { widthMm, heightMm } = geometry.area;
  const tolerance = TRIM_TOLERANCE_MM;
  // A collision as overlapsOf rounds it (to 0.001 staff space²).
  const colliding = (area: number) => Math.round(area / sp2 * 1000) / 1000 >= constants.minAreaSp2;

  const elements = geometry.systems.flatMap((system) => system.elements);
  const movable = elements.filter((box) => box.movable);
  const fixed = elements.filter((box) => !box.movable);
  const staves: Array<StaffLines & { system: number }> = geometry.systems.flatMap((system, index) =>
    system.staves.map((staff) => ({ ...staff, system: index })));
  // The midpoints between adjacent systems separate the markings belonging to each system.
  const systems = geometry.systems.map(({ staves }) => staves.length
    ? { top: Math.min(...staves.map((staff) => staff.top)), bottom: Math.max(...staves.map((staff) => staff.bottom)) }
    : undefined);
  const notes = elements.filter((box) => box.class === "note");
  const notesById = new Map(notes.map((note) => [note.id, note]));
  // The x range of each measure, from what is drawn in it (curves and voltas reach across measures).
  const measures = new Map<string, { left: number; right: number }>();
  for (const box of fixed) {
    if (box.measure < 0 || box.kind === "curve" || box.class === "hairpin") {continue;}
    const key = `${box.system}:${box.measure}`;
    const known = measures.get(key);
    measures.set(key, { left: Math.min(known?.left ?? Infinity, box.x), right: Math.max(known?.right ?? -Infinity, box.x + box.w) });
  }

  const placed = new Map<Box, Shift>(movable.map((box) => [box, ZERO]));
  const current = (box: Box) => at(box, placed.get(box) ?? ZERO);
  const staffBand = (staff: StaffLines): Rect => ({ x: staff.left, y: staff.top, w: staff.right - staff.left, h: staff.bottom - staff.top });
  const intrusion = (rect: Rect) => staves.reduce((sum, staff) => sum + intersection(rect, staffBand(staff)), 0) / sp2;
  /** The staff a marking belongs to: the nearest one of its system. */
  const ownStaff = (box: Box) => {
    let nearest: StaffLines | undefined, distance = Infinity;
    for (const staff of geometry.systems[box.system]?.staves ?? []) {
      const gap = Math.abs(centerY(box) - (staff.top + staff.bottom) / 2);
      if (gap < distance) { nearest = staff; distance = gap; }
    }
    return nearest;
  };
  const outside = (rect: Rect) =>
    rect.x < -tolerance || rect.y < -tolerance || rect.x + rect.w > widthMm + tolerance || rect.y + rect.h > heightMm + tolerance;

  const clearance = constants.digitClearanceSp * sp;
  /** A marking that rises over the fingerings (at `rect`) closer to a fingering than digitClearanceSp. */
  const crowdsDigit = (box: Box, rect: Rect, other: Box) => RAISED_OVER_FINGERINGS.includes(box.class) && other.class === "fing"
    && intersection({ x: rect.x - clearance, y: rect.y - clearance, w: rect.w + 2 * clearance, h: rect.h + 2 * clearance }, current(other)) > 0;

  /** What the marking collides with where it stands now. */
  function conflicts(box: Box) {
    const rect = current(box);
    return {
      outside: outside(rect),
      fixed: fixed.filter((other) => !isBenign(box, other) && touches(rect, other) && colliding(intersection(rect, other))),
      markings: movable.filter((other) => other !== box && !isBenign(box, other) && touches(rect, current(other))
        && (colliding(intersection(rect, current(other))) || crowdsDigit(box, rect, other))).sort(byPriority),
    };
  }

  /** Candidate shifts for a marking, in a fixed order (the current position first). */
  function candidates(box: Box): Shift[] {
    const ys = Math.round(constants.maxDySp / constants.stepSp);
    const xs = Math.round(constants.maxDxSp / constants.stepSp);
    const dys = Array.from({ length: 2 * ys + 1 }, (_, i) => (i - ys) * step);
    if (RAISED_OVER_FINGERINGS.includes(box.class)) {
      for (let k = ys + 1; k <= Math.round(constants.maxRiseSp / constants.stepSp); k++) {dys.push(-k * step);}
    }
    // A volta marks its measures: it only moves up or down (or back inside the page).
    const dxs = box.class === "ending" ? [0] : Array.from({ length: 2 * xs + 1 }, (_, i) => (i - xs) * step);
    // The moves that bring a marking across a side back inside, with a margin.
    const margin = constants.edgeMarginMm;
    if (box.x < -tolerance) {dxs.push(-box.x + margin);}
    if (box.x + box.w > widthMm + tolerance) {dxs.push(widthMm - box.x - box.w - margin);}
    if (box.y < -tolerance) {dys.push(-box.y + margin);}
    if (box.y + box.h > heightMm + tolerance) {dys.push(heightMm - box.y - box.h - margin);}
    // Classes allowed on both sides also try the other side of their staff.
    const staff = ownStaff(box);
    if (staff && BELOW_STAFF_PENALTY[box.class] !== undefined && BELOW_STAFF_PENALTY[box.class] < 1) {
      for (let k = 1; k <= ys; k++) {
        dys.push(centerY(box) < (staff.top + staff.bottom) / 2
          ? staff.bottom + k * step - box.y
          : staff.top - k * step - (box.y + box.h));
      }
    }
    const shifts: Shift[] = [];
    for (const dy of dys) {
      for (const dx of dxs) {shifts.push({ dx: round(dx), dy: round(dy) });}
    }
    // Nearest first, so that equal costs keep the smaller move.
    return shifts.sort((a, b) => Math.abs(a.dx) + Math.abs(a.dy) - Math.abs(b.dx) - Math.abs(b.dy) || a.dy - b.dy || a.dx - b.dx);
  }

  /** `clean`: no collision with another marking; `clear`: clean, and digitClearanceSp from the digits. */
  type Scored = { shift: Shift; cost: number; clean: boolean; clear: boolean };

  /**
   * Scores the shifts of a marking: null for infeasible ones (a fixed element, outside the page, into
   * a staff, out of its measure, a fingering nearer another note, or onto `avoid`).
   */
  function scorer(box: Box, shifts: readonly Shift[], avoid?: Box, moving: readonly Box[] = []) {
    const envelope = shifts.reduce<Rect>((union, shift) => {
      const rect = at(box, shift);
      const x = Math.min(union.x, rect.x), y = Math.min(union.y, rect.y);
      return { x, y, w: Math.max(union.x + union.w, rect.x + rect.w) - x, h: Math.max(union.y + union.h, rect.y + rect.h) - y };
    }, { ...box });
    const nearFixed = fixed.filter((other) => !isBenign(box, other) && touches(envelope, other));
    const nearMarkings = movable.filter((other) => other !== box && !moving.includes(other) && !isBenign(box, other) && touches(envelope, current(other)))
      .map((other) => current(other));
    const nearDigits = RAISED_OVER_FINGERINGS.includes(box.class)
      ? movable.filter((other) => other.class === "fing" && !moving.includes(other)
        && touches({ x: envelope.x - clearance, y: envelope.y - clearance, w: envelope.w + 2 * clearance, h: envelope.h + 2 * clearance }, current(other)))
      : [];
    const ownIntrusion = intrusion(box);
    const measure = box.measure >= 0 ? measures.get(`${box.system}:${box.measure}`) : undefined;
    const inMeasure = (rect: Rect) => !measure || (centerX(rect) >= measure.left - step && centerX(rect) <= measure.right + step);
    const measureBound = !!measure && inMeasure(box);
    const own = box.class === "fing" && box.startId ? notesById.get(box.startId) : undefined;
    const others = own ? notes.filter((note) => note.system === box.system && Math.abs(centerX(note) - centerX(own)) > 0.1) : [];
    const system = systems[box.system];
    const previous = systems[box.system - 1];
    const next = systems[box.system + 1];
    const originalY = centerY(box);
    const aboveSystem = previous && system ? Math.min(originalY, (previous.bottom + system.top) / 2) : -Infinity;
    // A marking that rises over the fingerings may pass the middle, up to a staff space below the system above.
    const raised = RAISED_OVER_FINGERINGS.includes(box.class);
    const ceiling = previous && system ? Math.min(box.y, previous.bottom + sp) : -Infinity;
    const belowSystem = next && system ? Math.max(originalY, (system.bottom + next.top) / 2) : Infinity;
    const staff = ownStaff(box);
    const fallbackBelow = BELOW_STAFF_PENALTY[box.class] ?? 0;
    const preferred = defaults[box.class];

    return (shift: Shift): Scored | null => {
      const rect = at(box, shift);
      if (outside(rect) || (raised ? rect.y < ceiling : centerY(rect) < aboveSystem) || centerY(rect) > belowSystem) {return null;}
      let touch = 0;
      for (const other of nearFixed) {
        if (!touches(rect, other)) {continue;}
        const area = intersection(rect, other);
        if (colliding(area)) {return null;}
        touch += area / sp2;
      }
      if (avoid && colliding(intersection(rect, current(avoid)))) {return null;}
      if (intrusion(rect) > ownIntrusion + 0.05) {return null;}
      if (measureBound && !inMeasure(rect)) {return null;}
      if (own) {
        const distance = Math.abs(centerX(rect) - centerX(own));
        if (others.some((note) => Math.abs(centerX(rect) - centerX(note)) <= distance)) {return null;}
      }
      let overlap = 0, clean = true;
      for (const other of nearMarkings) {
        const area = intersection(rect, other);
        if (area <= 0) {continue;}
        overlap += area / sp2;
        if (colliding(area)) {clean = false;}
      }
      const clear = clean && !nearDigits.some((digit) => crowdsDigit(box, rect, digit));
      let style = 0;
      if (staff) {
        const isBelow = centerY(rect) > (staff.top + staff.bottom) / 2;
        if (preferred && preferred.sideShare >= 2 / 3) {
          const wantsBelow = preferred.side === "below";
          const distance = (isBelow ? rect.y - staff.bottom : staff.top - rect.y - rect.h) / sp;
          // Limit the preference so a typical clearance never outweighs a long move.
          style += Math.min(1, Math.abs(distance - preferred.distance) / Math.max(1, preferred.spread));
          if (isBelow !== wantsBelow) {style += preferred.sideShare;}
        } else if (isBelow) {style += fallbackBelow;}
      }
      if (box.class === "fing") {style += Math.abs(shift.dx) / sp + (shift.dy > 0 ? 0.25 : 0);}
      const cost = constants.wOverlap * overlap + constants.wTouch * touch
        + constants.wDist * (constants.xDistance * Math.abs(shift.dx) + Math.abs(shift.dy)) / sp
        + constants.wStyle * style + (preference ? constants.wPref * preference(box, shift) : 0);
      return { shift, cost, clean, clear };
    };
  }

  /** The cheapest feasible shift (when `clean`, a clear one, else a clean one), or null. */
  function cheapest(box: Box, shifts: readonly Shift[], { clean = false, avoid }: { clean?: boolean; avoid?: Box } = {}): Shift | null {
    const score = scorer(box, shifts, avoid);
    let best: Scored | null = null, bestClear: Scored | null = null;
    for (const shift of shifts) {
      const scored = score(shift);
      if (!scored || (clean && !scored.clean)) {continue;}
      if (!best || scored.cost < best.cost - 1e-9) {best = scored;}
      if (scored.clear && (!bestClear || scored.cost < bestClear.cost - 1e-9)) {bestClear = scored;}
    }
    return ((clean ? bestClear : null) ?? best)?.shift ?? null;
  }

  // Everything but fingerings, in priority order.
  const queue = [...movable].sort(byPriority);
  for (const box of queue.filter((candidate) => candidate.class !== "fing")) {
    const conflict = conflicts(box);
    if (!conflict.outside && !conflict.fixed.length && !conflict.markings.length) {continue;}
    const shifts = candidates(box);
    const blocked = conflict.outside || conflict.fixed.length > 0;
    // A clear place; else, when where it stands is not allowed, the cheapest allowed one.
    const shift = cheapest(box, shifts, { clean: true }) ?? (blocked ? cheapest(box, shifts) : null);
    if (shift) {placed.set(box, shift);}
  }

  // Side-by-side endings on the same staff share the height of their printed horizontal strokes.
  const aligned = new Set<Box>();
  for (const system of geometry.systems) {
    const endings = system.elements.filter((box) => box.movable && box.voltaLine)
      .sort((a, b) => a.voltaLine!.left - b.voltaLine!.left);
    const byStaff = new Map<StaffLines | undefined, Box[][]>();
    for (const ending of endings) {
      const staff = ownStaff(ending);
      const groups = byStaff.get(staff) ?? [];
      const group = groups.at(-1);
      const previous = group?.at(-1);
      const gap = previous ? ending.voltaLine!.left - previous.voltaLine!.right : Infinity;
      // Neighbors: touching, or apart by no more than a repeat barline between them.
      if (group && gap >= -0.5 * sp && gap <= VOLTA_NEIGHBOR_GAP_SP * sp) {group.push(ending);}
      else {groups.push([ending]);}
      byStaff.set(staff, groups);
    }
    for (const group of [...byStaff.values()].flat()) {
      if (group.length < 2) {continue;}
      const heights = new Set(group.map((box) => round(box.voltaLine!.y + placed.get(box)!.dy)));
      const last = group.at(-1)!;
      const staff = ownStaff(last);
      const rehearsal = staff && system.elements.find((box) => box.class === "reh" && box.movable && ownStaff(box) === staff
        && box.x + box.w >= last.voltaLine!.right - 0.5 * sp
        && box.x <= last.voltaLine!.right + 1.5 * sp
        && box.y + box.h >= last.voltaLine!.y - sp && box.y < last.voltaLine!.y + 0.5 * sp);
      const alreadyAligned = heights.size === 1;
      if (alreadyAligned && !rehearsal) {
        for (const box of group) {aligned.add(box);}
        continue;
      }
      for (const box of group) {
        for (const shift of candidates(box)) {heights.add(round(box.voltaLine!.y + shift.dy));}
      }
      const rows = [...heights].map((height) => group.map((box) => ({
        dx: placed.get(box)!.dx, dy: round(height - box.voltaLine!.y),
      })));
      // "clear" rows keep away from the digits, "clean" ones only out of collisions; "any": rows whose
      // strokes overlap other markings count too (a level row beats a clear one).
      const scoreRows = (choices: readonly Shift[][], level: "clear" | "clean" | "any") => {
        const scores = group.map((box, index) => scorer(box, choices.map((row) => row[index])));
        let best: { row: Shift[]; cost: number } | undefined;
        for (const row of choices) {
          let cost = 0;
          for (const [index, shift] of row.entries()) {
            const candidate = scores[index](shift);
            const within = shift.dy <= constants.maxDySp * sp && -shift.dy <= Math.max(constants.maxDySp, constants.maxRiseSp) * sp;
            const allowed = level === "any" || (level === "clean" ? candidate?.clean : candidate?.clear);
            cost += candidate && allowed && within ? candidate.cost : Infinity;
          }
          if (Number.isFinite(cost) && (!best || cost < best.cost)) {best = { row, cost };}
        }
        return best;
      };

      // A rehearsal mark at the end of the run reads more clearly beneath the volta strokes.
      let best: Shift[] | undefined;
      if (rehearsal && staff) {
        const previous = placed.get(rehearsal)!;
        const lower = candidates(rehearsal).filter(({ dy }) => dy > 0
          && rehearsal.y + rehearsal.h + dy <= staff.top);
        const scoreRehearsal = scorer(rehearsal, lower, undefined, group);
        let preferred: { row: Shift[]; mark: Shift; cost: number } | undefined;
        for (const mark of lower) {
          const score = scoreRehearsal(mark);
          if (!score?.clean) {continue;}
          placed.set(rehearsal, mark);
          const clear = scoreRows(rows.filter((row) => row.every(({ dy }) => dy < 0)
            && last.voltaLine!.y + row.at(-1)!.dy <= rehearsal.y + mark.dy - 0.5 * sp), "clean");
          if (clear && (!preferred || clear.cost + score.cost < preferred.cost)) {
            preferred = { row: clear.row, mark, cost: clear.cost + score.cost };
          }
        }
        placed.set(rehearsal, preferred?.mark ?? previous);
        best = preferred?.row;
        if (preferred) {aligned.add(rehearsal);}
      }
      // Voltas side by side always share a height: a clear one, else the cheapest that is allowed at all.
      if (!best && !alreadyAligned) {best = (scoreRows(rows, "clear") ?? scoreRows(rows, "clean") ?? scoreRows(rows, "any"))?.row;}
      if (!best && alreadyAligned) {
        for (const box of group) {aligned.add(box);}
      }
      if (best) {
        for (const [index, box] of group.entries()) {
          placed.set(box, best[index]);
          aligned.add(box);
        }
      }
    }
  }

  // Fingerings last: they never move, but the markings on them may still move off.
  for (const box of queue.filter((candidate) => candidate.class === "fing")) {
    const conflict = conflicts(box);
    if (!conflict.outside && !conflict.fixed.length && !conflict.markings.length) {continue;}
    if (!conflict.outside && !conflict.fixed.length && conflict.markings.every((other) => other.class !== "fing" && !aligned.has(other))) {
      const before = new Map(conflict.markings.map((other) => [other, placed.get(other) ?? ZERO]));
      let cleared = true;
      for (const other of conflict.markings) {
        const shift = cheapest(other, candidates(other), { clean: true, avoid: box });
        if (!shift) { cleared = false; break; }
        placed.set(other, shift);
      }
      if (cleared && !conflicts(box).markings.length) {continue;}
      for (const [other, shift] of before) {placed.set(other, shift);}
    }
  }

  const moved = new Map([...placed].filter(([, shift]) => shift.dx || shift.dy));
  const after = shiftedGeometry(geometry, moved);
  const unresolved = unresolvedOf(after, constants);
  return {
    shifts: [...moved].sort(([a], [b]) => byPriority(a, b)).map(([box, shift]) => ({ box, dx: round(shift.dx), dy: round(shift.dy) })),
    geometry: after,
    unresolved,
    fingeringsUnresolved: unresolved.filter(({ box, with: other }) => box.class === "fing" || other?.class === "fing").length,
    before: collisionsOf(geometry, constants).length,
    after: collisionsOf(after, constants).length,
  };
}

/** How far apart (in staff spaces) the strokes of two voltas may be and still share a height. */
const VOLTA_NEIGHBOR_GAP_SP = 4;

/** One layout tried by the escalation, with what the collision search made of it. */
export type Attempt<Sizes> = { sizes: Sizes; resolution: Resolution };

export type EscalationInput<Sizes> = {
  /** The sizes chosen by the sizing search first, then the smaller ones to retry with, in order. */
  sizes: readonly [Sizes, ...Sizes[]];
  /** Lays the part out at these sizes; null when that layout does not fit one page. */
  layout: (sizes: Sizes) => Promise<PageGeometry | null>;
  options?: ResolveOptions;
  signal?: AbortSignal;
};

export type Escalation<Sizes> = {
  /** The attempt kept: the first with the fewest fingerings left in collisions; null when none fit. */
  attempt: Attempt<Sizes> | null;
  /** Layouts with smaller sizes tried (never more than maxRetries). */
  retries: number;
};

/**
 * Resolves the collisions at the sizes of the sizing search and, while fingerings stay in
 * collisions, retries with the next smaller sizes (043): never more than `maxRetries` times. A
 * retry is kept only when it leaves fewer fingerings in collisions.
 */
export async function resolveWithEscalation<Sizes>(input: EscalationInput<Sizes>): Promise<Escalation<Sizes>> {
  const constants = input.options?.constants ?? COLLISION_CONSTANTS;
  const { signal } = input;
  const attempt = async (sizes: Sizes): Promise<Attempt<Sizes> | null> => {
    signal?.throwIfAborted();
    const geometry = await input.layout(sizes);
    signal?.throwIfAborted();
    return geometry ? { sizes, resolution: resolveCollisions(geometry, input.options) } : null;
  };
  let best = await attempt(input.sizes[0]);
  let retries = 0;
  for (const sizes of input.sizes.slice(1, 1 + constants.maxRetries)) {
    if (!best || best.resolution.fingeringsUnresolved === 0) {break;}
    retries++;
    const next = await attempt(sizes);
    if (next && next.resolution.fingeringsUnresolved < best.resolution.fingeringsUnresolved) {best = next;}
  }
  return { attempt: best, retries };
}
