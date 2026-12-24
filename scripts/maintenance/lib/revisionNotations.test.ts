import { describe, expect, it, vi } from "vitest";
import type { PartData } from "../../../types/docs";
import { revisionNotations } from "./revisionNotations";

const file = (path: string) => ({ path, url: `https://files/${path}` });
const part = (name: string, instrument: PartData["instrument"], extra: Partial<PartData> = {}): PartData =>
  ({ name, instrument, svg: [file(`${name}.svg`)], midi: file(`${name}.midi`), ...extra });
const sidecar = (formatting?: object) => new TextEncoder().encode(JSON.stringify({
  version: 2, composer: "", previousSource: "", poet: "", parts: [], ...(formatting ? { formatting } : {}),
}));
const revision = (parts: PartData[]) => ({ parts, metajson: file("score.metajson"), mscz: file("score.mscz") });

describe("revisionNotations", () => {
  it("adds only the notation, and leaves other parts and fields as they are", async () => {
    const parts = [part("Trompete", "trompete pirata"), part("Flauta", "flauta")];
    const result = await revisionNotations(revision(parts), () => Promise.resolve(sidecar({ profileVersion: 1, fingering: { notation: "valves" } })));
    expect(result.parts).toEqual([{ ...parts[0], fingeringNotation: "valves" }, parts[1]]);
    expect(result.unknown).toEqual([]);
  });

  it("reads nothing when every part already has it, so it can be run again", async () => {
    const read = vi.fn();
    const result = await revisionNotations(revision([part("Trompete", "trompete pirata", { fingeringNotation: "valves" }), part("Flauta", "flauta")]), read);
    expect(result.parts).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });

  it("lists what it can't tell without writing it", async () => {
    const read = (stored: { path: string }) => Promise.resolve(stored.path === "score.mscz" ? new Uint8Array([1]) : sidecar());
    expect(await revisionNotations(revision([part("pete", "trompete")]), read)).toEqual({ parts: null, found: [], unknown: ["pete"] });
  });

  it("fails rather than mistake a browser upload for a plugin's when the sidecar can't be read", async () => {
    await expect(revisionNotations(revision([part("pete", "trompete")]), () => Promise.reject(new Error("offline")))).rejects.toThrow("offline");
  });
});
