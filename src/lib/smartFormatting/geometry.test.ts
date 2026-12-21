import { readFileSync } from "node:fs";
import { DOMParser } from "@xmldom/xmldom";
import { describe, expect, it } from "vitest";
import { overlapsOf, pageGeometry, tightestLineMm, trimOf, type Box, type FingeringPlacement } from "./geometry";

const parse = (svg: string) => new DOMParser().parseFromString(svg, "image/svg+xml") as unknown as Document;
const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

// A page as Verovio 6.4 draws it with svgBoundingBoxes (definition unit 0.01 mm, page 100 × 50 mm,
// margin translate(100, 200)): one system, one staff with lines from y 1000 to 1800 (2 mm spaces).
const box = (id: string, className: string, x: number, y: number, w: number, h: number) =>
  `<g id="bbox-${id}" class="${className} bounding-box"><rect x="${x}" y="${y}" height="${h}" width="${w}" fill="transparent" stroke-width="0" /></g>`;
const text = (id: string, className: string, x: number, y: number, w: number, h: number, baseline = y + Math.round(h * 0.765), extra = "") =>
  `<g id="${id}" class="${className}"${extra}><g id="bbox-${id}" class="${className} bounding-box"${extra} />` +
  `<text x="${x}" y="${baseline}" font-size="0px"><tspan id="${id}-t" class="text">${box(`${id}-t`, "text", x, y, w, h)}` +
  `<tspan font-size="400px">x</tspan></tspan></text></g>`;
const lines = [1000, 1200, 1400, 1600, 1800].map((y) => `<path d="M0 ${y} L9800 ${y}" stroke-width="13" />`).join("");
const page = (markings = "") => `<svg viewBox="0 0 100 50" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
  <svg class="definition-scale" viewBox="0 0 10000 5000"><g class="page-margin" transform="translate(100, 200)">
    <g id="sy" class="system"><g id="bbox-sy" class="system bounding-box" />
      <g id="m1" class="measure"><g id="bbox-m1" class="measure bounding-box" />
        <g id="st" class="staff">${box("st", "staff", 0, 994, 9800, 812)}${lines}
          <g id="ly" class="layer"><g id="bbox-ly" class="layer bounding-box" />
            <g id="n1" class="note">${box("n1", "note", 1000, 1300, 260, 220)}<g class="notehead"><use transform="translate(1000, 1400)" /></g>
              <g id="s1" class="stem">${box("s1", "stem", 1240, 700, 20, 700)}<path d="M1250 700 L1250 1400" /></g></g>
          </g>
        </g>
        ${markings}
      </g>
    </g>
  </g></svg></svg>`;
const fingering = (x: number, y: number) =>
  text("f1", "fing", x, y, 150, 270, y + 205, ' data-startid="#n1"');
const geometryOf = (markings = "", fingerings: FingeringPlacement[] = []) => pageGeometry(parse(page(markings)), fingerings);
const elements = (markings = "", fingerings: FingeringPlacement[] = []) => geometryOf(markings, fingerings).systems[0].elements;
const ids = (boxes: readonly Box[]) => boxes.map((element) => element.id);
const NONE = { top: 0, bottom: 0, left: 0, right: 0, elements: { top: [], bottom: [], left: [], right: [] } };

describe("pageGeometry", () => {
  it("moves an ending box with the displayed volta bracket", () => {
    const volta = `<g id="e1" class="ending systemMilestone">${box("e1", "ending", 3000, 600, 2010, 500)}` +
      `<g class="voltaBracket" transform="translate(200 -300)"><path d="M3000 600 L5010 600" /></g></g>`;
    expect(elements(volta).find(({ id }) => id === "e1")).toMatchObject({ x: 33, y: 5, w: 20.1, h: 5, voltaLine: { left: 33, right: 53.1, y: 5 } });
  });

  it("measures each segment of a volta broken across systems from its own strokes", () => {
    // Verovio gives both segments the box of the last one (bbox-e1 at 711, 3573): the first
    // segment really ends the first system at the top right.
    const shared = box("e1", "ending", 711, 3573, 2414, 389);
    const bracket = (x1: number, x2: number, y: number) =>
      `<g class="voltaBracket"><text x="${x1 + 80}" y="${y + 374}">1</text><path d="M${x1} ${y} L${x2} ${y}" /><path d="M${x1} ${y} L${x1} ${y + 374}" /></g>`;
    const voltas = `<g id="e1" class="ending systemMilestone">${shared}${bracket(7000, 9300, 115)}</g>` +
      `<g class="ending id-e1 spanning">${shared}${bracket(719, 3118, 3580)}</g>` +
      `<g id="e2" class="ending systemMilestone">${box("e2", "ending", 3293, 3573, 1415, 389)}${bracket(3301, 4701, 3580)}</g>`;
    const endings = elements(voltas).filter((element) => element.class === "ending");
    expect(endings).toEqual([
      expect.objectContaining({ id: "e1", x: 71, y: 3.15, w: 23, h: 3.74, voltaIndex: 0 }),
      expect.objectContaining({ id: "", x: 8.19, y: 37.8, w: 23.99, h: 3.74, voltaIndex: 1 }),
      // A volta of its own keeps Verovio's box.
      expect.objectContaining({ id: "e2", x: 33.93, y: 37.73, w: 14.15, h: 3.89, voltaIndex: 2 }),
    ]);
  });

  it("boxes each element of a synthetic page in mm on the page", () => {
    const geometry = geometryOf(fingering(1000, 400));
    expect(geometry.staffSpaceMm).toBe(2);
    expect(geometry.area).toEqual({ widthMm: 100, heightMm: 50 });
    expect(geometry.systems).toHaveLength(1);
    expect(geometry.systems[0].staves).toEqual([{ top: 12, bottom: 20, left: 1, right: 99 }]);
    expect(geometry.systems[0].elements).toEqual([
      { id: "n1", kind: "notehead", class: "note", x: 11, y: 15, w: 2.6, h: 2.2, movable: false, measure: 0, system: 0 },
      { id: "s1", kind: "stem", class: "stem", x: 13.4, y: 9, w: 0.2, h: 7, movable: false, measure: 0, system: 0 },
      { id: "f1", kind: "fingering", class: "fing", x: 11, y: 6, w: 1.5, h: 2.7, startId: "n1", movable: true, measure: 0, system: 0 },
    ]);
    expect(geometry.clamped).toEqual([]);
  });

  it("moves and enlarges fingering boxes as placeFingerings moved the numbers", () => {
    // Anchor (1000, 605): enlarged 2× about it, then raised 1 mm.
    const [moved] = elements(fingering(1000, 400), [{ id: "f1", dy: -100, scale: 2, clampedBy: 0 }]).filter((element) => element.class === "fing");
    expect(moved).toMatchObject({ x: 11, y: 2.95, w: 3, h: 5.4 });
  });

  it("keeps every line of a text broken over two lines (D.C. al Fine)", () => {
    // Verovio boxes each line on its own <tspan class="text">; after a line break the tspan
    // carries the next line's baseline (y 900), not the <text>'s (y 406).
    const daCapo = '<g id="dc" class="dir dacapo"><g id="bbox-dc" class="dir bounding-box" />' +
      '<text x="5000" y="406" text-anchor="end" font-size="0px"><tspan class="rend">' +
      `<tspan id="dc-1" class="text">${box("dc-1", "text", 4300, 100, 700, 400)}<tspan font-size="400px">D.C. </tspan></tspan>` +
      '<tspan class="lb" />' +
      `<tspan id="dc-2" class="text" x="5000" y="900">${box("dc-2", "text", 4100, 590, 900, 400)}<tspan font-size="400px">al Fine</tspan></tspan>` +
      "</tspan></text></g>";
    expect(elements(daCapo).find((element) => element.class === "dir")).toMatchObject({ x: 42, y: 3, w: 9, h: 8.9 });
  });

  it("hangs a text box that misses its own baseline from that baseline", () => {
    const label = elements(text("lb", "label", 0, 3000, 900, 400, 1500)).find((element) => element.class === "label");
    expect(label).toMatchObject({ kind: "text", class: "label", y: 13.94, h: 4 });
  });

  it("reads a page drawn by the renderer", () => {
    const fingerings = JSON.parse(fixture("marcha.fingerings.json")) as FingeringPlacement[];
    const geometry = pageGeometry(parse(fixture("marcha.svg")), fingerings);
    expect(geometry.staffSpaceMm).toBe(2.1);
    expect(geometry.area).toEqual({ widthMm: 190, heightMm: 128 });
    expect(geometry.systems).toHaveLength(1);
    expect(geometry.systems[0].staves).toEqual([{ top: 19.41, bottom: 27.81, left: 24.09, right: 190.03 }]);
    const all = geometry.systems[0].elements;
    const fingers = all.filter((element) => element.kind === "fingering");
    expect(fingers.map((element) => element.startId)).toEqual(
      ["hju2rxn", "n16gprxv", "rgx8bjh", "izv1mc9", "l1wb3e2s", "h1a2rmes", "l1e7ub62", "o1awc8ol", "rxq6cll"]);
    // Verovio drew the first one 2.55 mm lower; placeFingerings raised it.
    expect(fingers[0]).toMatchObject({ id: "leeh8fz", x: 49.9, y: 11.15, w: 2.12, h: 3.77, movable: true, measure: 0 });
    expect(all.find((element) => element.class === "clef")).toMatchObject({ y: 16.62, h: 14.59 });
    expect(ids(all.filter((element) => element.movable))).toHaveLength(9 + 8);
    expect(all.filter((element) => element.class === "ending").map((element) => element.measure)).toEqual([-1, -1]);
  });
});

describe("trimOf", () => {
  it("finds nothing trimmed on a page that fits", () => {
    expect(trimOf(geometryOf(fingering(1000, 400)))).toEqual(NONE);
    const marcha = pageGeometry(parse(fixture("marcha.svg")), JSON.parse(fixture("marcha.fingerings.json")) as FingeringPlacement[]);
    expect(trimOf(marcha)).toEqual(NONE);
  });

  it.each([
    ["top", text("t1", "tempo", 2000, -500, 1500, 400), 3],
    ["bottom", text("d1", "dir", 2000, 4600, 1500, 400), 2],
    ["left", text("d1", "dir", -400, 2500, 1500, 400), 3],
    ["right", text("d1", "dir", 9000, 2500, 1500, 400), 6],
  ] as const)("measures what crosses the %s side", (side, marking, mm) => {
    const trim = trimOf(geometryOf(marking));
    expect(trim).toEqual({ ...NONE, [side]: mm, elements: { ...NONE.elements, [side]: [expect.objectContaining({ id: marking.slice(7, 9) })] } });
  });

  it("allows 0.2 mm", () => {
    expect(trimOf(geometryOf(text("d1", "dir", 8000, 2500, 1920, 400))).right).toBe(0);
    expect(trimOf(geometryOf(text("d1", "dir", 8000, 2500, 1921, 400))).right).toBe(0.21);
  });

  it("counts a fingering clamped at the top as top overflow", () => {
    const placements = [{ id: "f1", dy: -150, scale: 1, clampedBy: 150 }];
    const geometry = geometryOf(fingering(1000, 400), placements);
    expect(geometry.clamped).toEqual([{ id: "f1", overflowMm: 1.5 }]);
    const trim = trimOf(geometry);
    expect(trim.top).toBe(1.5);
    expect(ids(trim.elements.top)).toEqual(["f1"]);
    expect(trim.bottom + trim.left + trim.right).toBe(0);
  });
});

describe("tightestLineMm", () => {
  it("divides the staff width by the note positions on the line", () => {
    // One note on a 98 mm staff; a second note at the same x (a chord) is the same position.
    const chord = `<g id="n2" class="note">${box("n2", "note", 1000, 1500, 260, 220)}</g>`;
    expect(tightestLineMm(geometryOf())).toBe(98);
    expect(tightestLineMm(geometryOf(chord))).toBe(98);
    const next = `<g id="n3" class="note">${box("n3", "note", 3000, 1500, 260, 220)}</g>`;
    expect(tightestLineMm(geometryOf(next))).toBe(49);
  });
});

describe("overlapsOf", () => {
  it("reports a fingering on a tempo text", () => {
    // Tempo 10–25 mm × 3–7 mm; the fingering below, 11–12.5 mm × 6–8.7 mm, reaches 1 mm into it.
    const overlaps = overlapsOf(geometryOf(fingering(1000, 400) + text("t1", "tempo", 900, 100, 1500, 400)));
    expect(overlaps.map(({ a, b, ...overlap }) => ({ a: a.id, b: b.id, ...overlap }))).toEqual([{
      a: "t1", b: "f1",
      classes: ["tempo", "fing"],
      area: 0.375,
      // The tempo moves up by the 1 mm it overlaps.
      escape: { dx: 0, dy: -1 },
      staffDistance: 5,
    }]);
  });

  it("ignores pairs that touch by design and fixed elements", () => {
    // The note and its stem overlap; a volta's hook stands on a barline.
    const barline = `<g id="b1" class="barLine">${box("b1", "barLine", 5000, 994, 30, 812)}</g>`;
    const volta = `<g id="e1" class="ending systemMilestone">${box("e1", "ending", 3000, 600, 2010, 500)}</g>`;
    const geometry = geometryOf(barline + volta);
    expect(geometry.systems[0].elements.map((element) => element.class)).toEqual(["note", "stem", "barLine", "ending"]);
    expect(overlapsOf(geometry)).toEqual([]);
    expect(trimOf(geometry)).toEqual(NONE);
  });

  it("lists the collisions of the renderer's page", () => {
    const marcha = pageGeometry(parse(fixture("marcha.svg")), JSON.parse(fixture("marcha.fingerings.json")) as FingeringPlacement[]);
    expect(overlapsOf(marcha).map(({ a, b, area, escape, staffDistance }) => [a.class, a.id, b.class, b.id, area, escape, staffDistance])).toEqual([
      ["repeatMark", "d1iiegxs", "fing", "leeh8fz", 0.976, { dx: 0, dy: -2.03 }, 6.23],
      ["ending", "au36i87", "fing", "n1p91bt0", 0.875, { dx: 0, dy: -1.82 }, 5.76],
      ["dir", "rivwb27", "fing", "j1s8kxne", 1.279, { dx: 0, dy: -2.66 }, 4.81],
      ["fing", "s1xjwapg", "fermata", "ulubfbi", 2.24, { dx: 0, dy: -2.33 }, 8.42],
    ]);
  });
});
