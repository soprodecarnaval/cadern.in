import { strToU8, zipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";
import type { FormattingProfile } from "../../types/formattingProfile";
import { detectNotations } from "./fingeringNotation";

const valvesFile = zipSync({ "score.mscx": strToU8(
  '<museScore><Score><Part><Staff id="1"/><trackName>Trompete</trackName><Instrument id="bb-trumpet"/></Part>' +
  '<Staff id="1"><Fingering><text>12</text></Fingering></Staff></Score></museScore>') });
const readArchive = () => Promise.resolve(valvesFile);
const profile = (extra: Partial<FormattingProfile> = {}): FormattingProfile => ({ profileVersion: 1, ...extra });
const trumpet = { name: "Trompete", instrument: "trompete pirata" as const };
const tuba = { name: "Tuba", instrument: "tuba" as const };

describe("detectNotations", () => {
  it("reads a browser upload from its formatting, not from the file", async () => {
    const unread = vi.fn(readArchive);
    const parts = [trumpet, { ...trumpet, name: "Lisa", instrument: "trompete" as const }, tuba, { name: "Flauta", instrument: "flauta" as const }];
    expect(await detectNotations(parts, { formatting: profile(), readArchive: unread })).toEqual(["positions", "none", "positions", undefined]);
    expect(await detectNotations(parts, { formatting: profile({ fingering: { notation: "valves" } }), readArchive: unread }))
      .toEqual(["valves", "none", "valves", undefined]);
    expect(unread).not.toHaveBeenCalled();
  });

  it("finds each part's own setting through the part map, and doesn't guess without it", async () => {
    const formatting = profile({ parts: { "#1": { fingering: { notation: "valves" } }, "#2": { fingering: { enabled: false } } } });
    const map = { scoreParts: [], parts: [{ ordinal: 1, name: "Trompete", musicXmlParts: ["P1"] }, { ordinal: 2, name: "Tuba", musicXmlParts: ["P2"] }] };
    expect(await detectNotations([trumpet, tuba], { formatting, map, readArchive })).toEqual(["valves", "none"]);
    expect(await detectNotations([trumpet, tuba], { formatting, readArchive })).toEqual([undefined, undefined]);
  });

  it("reads the file for plugin uploads and for pages that keep the file's fingerings", async () => {
    expect(await detectNotations([trumpet], { formatting: null, readArchive })).toEqual(["valves"]);
    expect(await detectNotations([trumpet], { formatting: profile({ fingering: { notation: "file" } }), readArchive })).toEqual(["valves"]);
    expect(await detectNotations([trumpet], { formatting: null, readArchive: () => Promise.resolve(new Uint8Array([1])) })).toEqual([undefined]);
  });
});
