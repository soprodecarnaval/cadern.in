import { moveMarking, readManualOffsets } from "../../../lib/scoreRender/collisionSvg";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { zFormattingProfile } from "../../../../types/formattingProfile";
import type { SmartFormattingResult } from "../../../lib/smartFormatting/types";
import {
  acceptsPirataNotation, applySmartFormatting, choicesFrom, formattingOf, hasOverride, initialState, metadataFromTags, metadataProblem,
  partRows, pirataOptionsFor, reformatMetadata, stepsFor, reviewReasonText, smartFormattingReport, tagsFromText, rowsFromStored, undoSmartFormatting,
  withFingerings, withFormatting, withFormattingForAll, withInstrument, withoutOverride,
} from "./enviarState";

const part = (ordinal: number, name: string, id: string, soundId: string | null = null, longName = name) =>
  ({ ordinal, name, instruments: id || soundId ? [{ id, soundId, longName, shortName: "" }] : [] });

describe("partRows", () => {
  const rows = partRows([
    part(1, "Flauta", "flute"),
    part(2, "Pete", "bb-trumpet"),
    part(3, "Bone", "tenor-trombone", "brass.trombone"),
    part(4, "Tuba Eb", "eb-tuba"),
    part(5, "Órgão", "pipe-organ"),
    part(6, "Sax Tenor", "", null),
  ]);

  it("maps by MuseScore id, then sound id, and files fingered parts as piratas", () => {
    expect(rows.map((row) => [row.instrument, row.fingerings, row.include])).toEqual([
      ["flauta", false, true],
      ["trompete pirata", true, true],
      ["trombone pirata", true, true],
      ["tuba eb", true, true],
      [null, false, false],
      ["sax tenor", false, true],
    ]);
    expect(rows[5].guessed).toBe(true);
    expect(rows[3].family).toBe("tuba");
  });

  it("switches pirata instruments with fingerings, and keeps the rule on a new instrument", () => {
    const off = withFingerings(rows[1], false);
    expect(off.instrument).toBe("trompete");
    expect(withFingerings(off, true).instrument).toBe("trompete pirata");
    expect(withFingerings(rows[0], true)).toMatchObject({ fingerings: true, instrument: "flauta" });
    expect(withFingerings(rows[4], true).fingerings).toBe(false);
    expect(withInstrument(rows[1], "trombone").instrument).toBe("trombone pirata");
    const picked = withInstrument(rows[4], "bombardino");
    expect([picked.instrument, picked.include]).toEqual(["bombardino", true]);
    expect(withInstrument(rows[0], null).include).toBe(false);
  });

  it("hands the included parts with an instrument to renderForUpload", () => {
    const choices = choicesFrom([{ ...rows[0], include: false }, ...rows.slice(1)]);
    expect(choices.map((choice) => choice.ordinal)).toEqual([2, 3, 4, 6]);
    expect(choices[0]).toEqual({ ordinal: 2, instrument: "trompete pirata", name: "Pete", fingerings: true });
  });
});

describe("formatting controls", () => {
  const profile = zFormattingProfile.parse({ profileVersion: 1, staffSize: 1.5, fingering: { notation: "valves" } });

  it("edits the score's settings or one part's, which inherits the rest", () => {
    const part = { ordinal: 5, name: "Tuba" };
    const tuba = withFormatting(profile, part, { fingering: { dynamicTrombone: true } });
    expect(tuba.parts).toEqual({ "#5": { fingering: { dynamicTrombone: true } } });
    expect(formattingOf(tuba, part).fingering).toEqual({ notation: "valves", dynamicTrombone: true });
    expect(formattingOf(tuba, part).staffSize).toBe(1.5);
    expect(formattingOf(tuba, null).fingering).toEqual({ notation: "valves" });
    expect(hasOverride(tuba, part)).toBe(true);
    const score = withFormatting(tuba, null, { staffSize: "auto", cleanup: { staffText: false } });
    expect(score.staffSize).toBe("auto");
    expect(score.cleanup).toEqual({ staffText: false });
    expect(zFormattingProfile.safeParse(score).success).toBe(true);
    expect(hasOverride(withoutOverride(tuba, part), part)).toBe(false);
  });

  it("keeps the settings of two parts with the same name apart (023)", () => {
    const first = { ordinal: 1, name: "Trompete" }, second = { ordinal: 2, name: "Trompete" };
    const next = withFormatting(profile, first, { staffSize: 2 });
    expect(formattingOf(next, first).staffSize).toBe(2);
    expect(formattingOf(next, second).staffSize).toBe(1.5);
  });

  it("reads and replaces settings stored by part name", () => {
    const stored = zFormattingProfile.parse({ profileVersion: 1, parts: { Tuba: { systemsPerPage: 3 } } });
    const part = { ordinal: 4, name: "Tuba" };
    expect(formattingOf(stored, part).systemsPerPage).toBe(3);
    expect(withFormatting(stored, part, { staffSize: 2 }).parts).toEqual({ "#4": { systemsPerPage: 3, staffSize: 2 } });
    expect(withoutOverride(stored, part).parts).toEqual({});
  });
});

describe("rowsFromStored", () => {
  const rows = partRows([
    part(1, "Flauta", "flute"),
    part(2, "Pete", "bb-trumpet"),
    part(3, "Tuba", "bb-tuba"),
    part(4, "Bone", "trombone"),
  ]);

  it("restores the stored parts, instruments and fingerings, leaving the others out", () => {
    const profile = zFormattingProfile.parse({ profileVersion: 1, parts: { Tuba: { fingering: { enabled: false } } } });
    const restored = rowsFromStored(rows, [
      { name: "Pete", instrument: "trompete" },
      { name: "Tuba", instrument: "tuba" },
      { name: "Bone", instrument: "trombone pirata" },
    ], profile);
    expect(restored.map((row) => [row.name, row.include, row.instrument, row.fingerings])).toEqual([
      ["Flauta", false, "flauta", false],
      ["Pete", true, "trompete", false],
      ["Tuba", true, "tuba", false],
      ["Bone", true, "trombone pirata", true],
    ]);
  });

  it("restores woodwind note-name opt-in without appending pirata", () => {
    const profile = zFormattingProfile.parse({
      profileVersion: 1,
      parts: { Flauta: { fingering: { enabled: true, notation: "notes" } } },
    });
    const restored = rowsFromStored(rows, [{ name: "Flauta", instrument: "flauta" }], profile);
    expect(restored[0]).toMatchObject({ name: "Flauta", include: true, instrument: "flauta", fingerings: true });
    const defaultRestored = rowsFromStored(rows, [{ name: "Flauta", instrument: "flauta" }], zFormattingProfile.parse({ profileVersion: 1 }));
    expect(defaultRestored[0]).toMatchObject({ name: "Flauta", include: true, instrument: "flauta", fingerings: false });
  });

  it("keeps the mapped rows for revisions without a parts list", () => {
    expect(rowsFromStored(rows, [], zFormattingProfile.parse({ profileVersion: 1 }))).toEqual(rows);
  });
});

describe("woodwind Piratas options", () => {
  const rows = partRows([
    part(1, "Flauta", "flute"),
    part(2, "Sax Soprano", "soprano-saxophone"),
    part(3, "Pete", "bb-trumpet"),
    part(4, "Bone", "trombone"),
    part(5, "Órgão", "pipe-organ"),
  ]);

  it("exposes notes/file/off for woodwinds and hides positions/valves", () => {
    for (const row of [rows[0], rows[1]]) {
      expect(pirataOptionsFor(row)).toEqual([
        ["notes", "Nome da nota (Dó, Ré, Mi…)"],
        ["file", "Do arquivo"],
        ["off", "Desligado"],
      ]);
      expect(acceptsPirataNotation(row, "notes")).toBe(true);
      expect(acceptsPirataNotation(row, "file")).toBe(true);
      expect(acceptsPirataNotation(row, "off")).toBe(true);
      expect(acceptsPirataNotation(row, "positions")).toBe(false);
      expect(acceptsPirataNotation(row, "valves")).toBe(false);
      expect(withFingerings(row, true)).toMatchObject({ fingerings: true, instrument: row.instrument });
      expect(withFingerings(row, true).instrument).not.toMatch(/ pirata$/);
    }
  });

  it("keeps brass options separate from notes and hides all options for unsupported parts", () => {
    expect(pirataOptionsFor(rows[2])).toEqual([
      ["positions", "Posições (1–7)"],
      ["valves", "Pistos"],
      ["file", "Do arquivo"],
      ["off", "Desligado"],
    ]);
    expect(pirataOptionsFor(rows[3])).toEqual([
      ["positions", "Posições (1–7)"],
      ["file", "Do arquivo"],
      ["off", "Desligado"],
    ]);
    expect(acceptsPirataNotation(rows[2], "notes")).toBe(false);
    expect(acceptsPirataNotation(rows[3], "notes")).toBe(false);
    expect(pirataOptionsFor(rows[4])).toEqual([]);
    expect(acceptsPirataNotation(rows[4], "off")).toBe(false);
  });
});

describe("stepsFor", () => {
  const labels = (reformat: boolean, partsFromRevision: boolean) => stepsFor(reformat, partsFromRevision).map(({ label }) => label);

  it("shows every step for a new score or a new revision", () => {
    expect(labels(false, false)).toEqual(["Arquivo", "Partes", "Dados", "Formatação", "Enviar"]);
  });

  it("keeps a reformat's parts when they come from its MusicXML", () => {
    expect(labels(true, true)).toEqual(["Formatação", "Enviar"]);
  });

  it("shows a reformat's parts when it starts from the .mscz, so they can be remapped", () => {
    expect(labels(true, false)).toEqual(["Partes", "Formatação", "Enviar"]);
  });
});

describe("reformatMetadata", () => {
  const uploaded = { title: "Cilada", composer: "Tim Maia", arranger: "Ana Silva", sub: "", tags: ["marcha"] };
  const score = { ...uploaded, cachedMetadata: uploaded };
  it("opens with the score's saved metadata, corrections included", () => {
    expect(reformatMetadata({ ...score, metadataOverride: { title: "Cilada (Ensaio)", tags: [] } }, { ...uploaded, title: "Old" }, "s1"))
      .toEqual({ title: "Cilada (Ensaio)", composer: "Tim Maia", arranger: "Ana Silva", sub: "", tags: [] });
  });
  it("falls back to the base revision, then to the score id", () => {
    expect(reformatMetadata(null, uploaded, "s1")).toEqual(uploaded);
    expect(reformatMetadata(null, undefined, "s1")).toEqual({ title: "s1", composer: "", arranger: "", sub: "", tags: [] });
  });
});

describe("metadataFromTags", () => {
  it("reads title, composer, arranger, source as Letra and lyricist as tags", () => {
    expect(metadataFromTags({ workTitle: " Cilada ", composer: "Tim Maia", arranger: " Ana Silva ", source: "Refrão", lyricist: "marcha, , frevo" }, "x.mscz"))
      .toEqual({ title: "Cilada", composer: "Tim Maia", arranger: "Ana Silva", sub: "Refrão", tags: ["marcha", "frevo"] });
  });
  it("falls back to the file name, with empty fields", () => {
    expect(metadataFromTags({}, "Eva.mscz")).toEqual({ title: "Eva", composer: "", arranger: "", sub: "", tags: [] });
  });
  it("splits typed tags and needs a title", () => {
    expect(tagsFromText(" a,b ,, ")).toEqual(["a", "b"]);
    expect(metadataProblem({ title: "  ", composer: "", sub: "", tags: [] })).toBe("Dê um título à partitura.");
    expect(metadataProblem({ title: "Eva", composer: "", sub: "", tags: [] })).toBeNull();
  });
});

describe("withFormattingForAll", () => {
  it("makes the same change to each part, keeping their other settings", () => {
    const profile = zFormattingProfile.parse({ profileVersion: 1, parts: { Pete: { systemsPerPage: 2, fingering: { notation: "valves" } } } });
    const parts = [{ ordinal: 1, name: "Pete" }, { ordinal: 2, name: "Tuba" }];
    const next = withFormattingForAll(profile, parts, { fingering: { size: 0.8 } });
    expect(next.parts).toEqual({ "#1": { systemsPerPage: 2, fingering: { notation: "valves", size: 0.8 } }, "#2": { fingering: { size: 0.8 } } });
    expect(withFormattingForAll(profile, parts, { staffSize: "auto" }).parts?.["#2"]).toEqual({ staffSize: "auto" });
  });
});

describe("withInstrument", () => {
  const [flute, trumpet] = partRows([
    { ordinal: 1, name: "Flauta", instruments: [{ id: "flute", soundId: null, longName: "Flauta", shortName: "" }] },
    { ordinal: 2, name: "Pete", instruments: [{ id: "bb-trumpet", soundId: null, longName: "Trompete", shortName: "" }] },
  ]);
  it("makes the part the chosen instrument, whatever the file declares", () => {
    const asTrumpet = withInstrument(flute, "trompete");
    expect([asTrumpet.instrument, asTrumpet.fingeringsAvailable, asTrumpet.fingerings, asTrumpet.family]).toEqual(["trompete pirata", true, true, "trumpet"]);
    const asFlute = withInstrument(trumpet, "flauta");
    expect([asFlute.instrument, asFlute.fingeringsAvailable, asFlute.fingerings, asFlute.family]).toEqual(["flauta", false, false, null]);
  });
  it("keeps piratas off when switching between instruments that have them", () => {
    const off = withFingerings(trumpet, false);
    expect(withInstrument(off, "trombone")).toMatchObject({ instrument: "trombone", fingerings: false, family: "trombone" });
  });
});

describe("partRows: the part name over a contradicting instrument (024)", () => {
  // From the 2026 scores: staves reused for another instrument.
  const rows = partRows([
    part(1, "SAX TENOR", "", "brass.trumpet", "Bb"),
    part(2, "TENOR", "", "brass.trumpet", "Saxofone Tenor"),
    part(3, "BONE PIRATA", "bb-trumpet"),
    part(4, "TUBA", "euphonium", null, "Bombardino"),
    part(5, "TUBA", "eb-tuba", null, "E♭ Tuba"),
    part(6, "PETE", "bb-trumpet"),
    part(7, "Bb", "bb-trumpet"),
  ]);

  it("files the part by its name when the name is another instrument family", () => {
    expect(rows.slice(0, 4).map((row) => [row.instrument, row.idInstrument, row.fingerings])).toEqual([
      ["sax tenor", "trompete", false],
      ["sax tenor", "trompete", false],
      ["trombone pirata", "trompete", true],
      ["tuba", "bombardino", true],
    ]);
    expect(rows[2].family).toBe("trombone");
  });

  it("keeps the id for the same family or a name without an instrument", () => {
    expect(rows.slice(4).map((row) => [row.instrument, row.idInstrument])).toEqual([
      ["tuba eb", undefined],
      ["trompete pirata", undefined],
      ["trompete pirata", undefined],
    ]);
  });

  it("drops the note when the instrument is changed by hand", () => {
    expect(withInstrument(rows[0], "flauta").idInstrument).toBeUndefined();
  });
});

describe("smart formatting (041)", () => {
  const rows = partRows([part(1, "Pete", "bb-trumpet"), part(2, "Tuba", "bb-tuba")]);
  const fresh = { ...initialState(), rows };
  const page = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><g id="f1" class="fing"><text>3</text></g></svg>`;
  const box = { x: 10, y: 10, w: 4, h: 3 };
  const result = (parts: SmartFormattingResult["parts"]): SmartFormattingResult => ({ version: 7, parts });
  const adjusted = (ordinal: number, change: Partial<SmartFormattingResult["parts"][number]> = {}) =>
    ({ ordinal, formatting: {}, pages: [], unresolved: [], warnings: [], ...change });
  beforeEach(() => {
    vi.stubGlobal("DOMParser", DOMParser);
    vi.stubGlobal("XMLSerializer", XMLSerializer);
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("writes sizes as part settings and moves as manual offsets, and records the run", () => {
    const applied = applySmartFormatting(fresh, result([
      adjusted(1, { formatting: { staffSize: 1.8, fingering: { size: 0.9 } }, pages: [{ page: 1, svg: page, moves: [{ id: "f1", x: 2, y: -3 }] }] }),
      adjusted(2),
    ]));
    expect(formattingOf(applied.profile, rows[0])).toMatchObject({ staffSize: 1.8, fingering: { size: 0.9 } });
    expect(formattingOf(applied.profile, rows[1]).staffSize).toBeUndefined();
    expect(applied.profile.manualOffsets?.[1]).toEqual([expect.objectContaining({ target: { id: "f1" }, x: 2, y: -3 })]);
    expect(applied.profile.manualOffsets?.[2]).toBeUndefined();
    // Part 2 came back unchanged: it is not recorded as adjusted.
    expect(applied.profile.smartFormatting).toEqual({ version: 7, parts: [1] });
    expect(zFormattingProfile.safeParse(applied.profile).success).toBe(true);
    expect(applied.smartFormatting.notice).toMatchObject({ adjusted: 2, review: 0 });
  });

  it("writes the spacing the sizes were found with", () => {
    const applied = applySmartFormatting(fresh, result([
      adjusted(1, { formatting: { staffSize: 1.1, spacing: { linear: 0.15, nonLinear: 0.55 } } }),
    ]));
    expect(formattingOf(applied.profile, rows[0])).toMatchObject({ staffSize: 1.1, spacing: { linear: 0.15, nonLinear: 0.55 } });
  });

  it("writes the number of systems the part is drawn with", () => {
    const applied = applySmartFormatting(fresh, result([adjusted(1, { formatting: { staffSize: 1.8, systemsPerPage: 4 } })]));
    expect(formattingOf(applied.profile, rows[0])).toMatchObject({ staffSize: 1.8, systemsPerPage: 4 });
  });

  it("records nothing when the run changes nothing", () => {
    const before = { ...fresh, profile: withFormatting(fresh.profile, rows[0], { staffSize: 1.8, fingering: { size: 0.9 } }) };
    const applied = applySmartFormatting(before, result([
      adjusted(1, { formatting: { staffSize: 1.8, fingering: { size: 0.9 } }, pages: [{ page: 1, svg: page, moves: [] }] }),
      adjusted(2, { warnings: [{ kind: "overflow", pages: 2 }] }),
    ]));
    expect(applied.profile).toBe(before.profile);
    expect(applied.smartFormatting.review[2]).toEqual([{ kind: "overflow", pages: 2 }]);
    expect(applied.smartFormatting.notice).toMatchObject({ adjusted: 2, review: 1 });
  });

  it("replaces hand-made positions only on parts with a page result", () => {
    const offset = { target: { id: "x" }, identity: "[]", x: 1, y: 1 };
    const draft = { original: page, signature: "s", history: [page] };
    const edited = { ...fresh, profile: { ...fresh.profile, manualOffsets: { 1: [offset], 2: [offset] } }, collisions: { 1: draft, 2: draft } };
    const applied = applySmartFormatting(edited, result([adjusted(1, { pages: [{ page: 1, svg: page, moves: [] }] }), adjusted(2)]));
    expect(applied.profile.manualOffsets).toEqual({ 1: [], 2: [offset] });
    expect(Object.keys(applied.collisions)).toEqual(["2"]);
  });

  it("keeps offsets on later pages when adjusting the first page", () => {
    const [first] = readManualOffsets(page, moveMarking(page, { id: "f1", x: 2, y: 3 })!);
    const later = { ...first, target: { id: "on-page-2" } };
    const edited = { ...fresh, profile: { ...fresh.profile, manualOffsets: { 1: [first, later] } } };
    const applied = applySmartFormatting(edited, result([adjusted(1, {
      pages: [{ page: 1, svg: page, moves: [{ id: "f1", x: 4, y: 5 }] }],
      warnings: [{ kind: "overflow", pages: 2 }],
    })]));
    expect(applied.profile.manualOffsets?.[1]).toEqual([{ ...first, x: 4, y: 5 }, later]);
  });

  it("lists the parts that need review, with their reasons", () => {
    const applied = applySmartFormatting(fresh, result([
      adjusted(1, { warnings: [{ kind: "trimmed", sides: ["top", "right"] }], unresolved: [{ page: 1, targets: [{ id: "f1" }], box, classes: ["fing", "note"], reason: "fixed" }] }),
      adjusted(2),
    ]));
    expect(applied.smartFormatting.review[1].map(reviewReasonText)).toEqual(["Algo ficou cortado em cima e à direita."]);
    expect(applied.smartFormatting.review[2]).toBeUndefined();
    expect(smartFormattingReport(applied.smartFormatting.notice!)).toBe("2 partes ajustadas · Revisar 1");
    expect(smartFormattingReport({ adjusted: 1, review: 0 })).toBe("1 parte ajustada");
  });

  it("does not flag a part for review over collisions alone", () => {
    const collision = { page: 1, targets: [{ id: "f1" }], box, classes: ["fing", "note"], reason: "fixed" } as const;
    const applied = applySmartFormatting(fresh, result([
      adjusted(1, { unresolved: [collision], warnings: [{ kind: "unresolved-collision", count: 1 }] }),
    ]));
    expect(applied.smartFormatting.review[1]).toBeUndefined();
    expect(smartFormattingReport(applied.smartFormatting.notice!)).toBe("1 parte ajustada");
  });

  it("undoes to the exact previous profile and edits", () => {
    const draft = { original: page, signature: "s", history: [page] };
    const before = { ...fresh, profile: withFormatting(fresh.profile, rows[0], { staffSize: 2.5 }), collisions: { 1: draft } };
    const applied = { ...before, ...applySmartFormatting(before, result([
      adjusted(1, { formatting: { staffSize: 1.6 }, pages: [{ page: 1, svg: page, moves: [{ id: "f1", x: 1, y: 1 }] }], warnings: [{ kind: "overflow", pages: 2 }] }),
    ])) };
    expect(formattingOf(applied.profile, rows[0]).staffSize).toBe(1.6);
    const undone = undoSmartFormatting(applied);
    expect(undone.profile).toBe(before.profile);
    expect(undone.collisions).toBe(before.collisions);
    expect(undone.smartFormatting.review).toEqual({});
    expect(undone.smartFormatting.notice).toBeNull();
    // Nothing left to undo: unchanged.
    const restored = { ...applied, ...undone };
    expect(undoSmartFormatting(restored).profile).toBe(restored.profile);
  });
});
