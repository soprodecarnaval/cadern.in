import { describe, expect, it } from "vitest";
import type { Instrument } from "../../types/instrument";
import type { NumberedSongbookItemViewModel, ScoreRevisionViewModel } from "../../types/viewModels";
import { pirataStatus } from "./pirataStatus";

const pinned = (instruments: Instrument[], extra: Partial<ScoreRevisionViewModel> = {}): ScoreRevisionViewModel => ({
  id: "r", revisionNumber: 1, uploadedBy: "u", uploadedAt: null as never, mscz: "", metajson: "", midi: "", notes: "",
  parts: instruments.map((instrument) => ({ name: instrument, instrument, svg: [], midi: "" })),
  ...extra,
});
let index = 0;
const song = (title: string, revision: ScoreRevisionViewModel, deleted = false): NumberedSongbookItemViewModel => ({
  type: "score", index: ++index, revision, ...(deleted ? { deleted } : {}),
  score: { id: title, title, composer: "", sub: "", tags: [], projectId: "p", projectTitle: "P", latestRevision: revision },
});
const legacyTrumpet = { svg: [], midi: "", origin: { songbookId: "b", baseRevisionId: "v1" } };

describe("pirataStatus", () => {
  it("lists the songs whose valve parts may still use the old pirata, before the first conversion", () => {
    const items = [
      { type: "section" as const, title: "Abertura" },
      song("Marcha", pinned(["trompete pirata", "sax alto"])),
      song("Samba", pinned(["tuba"])),
      song("Frevo", pinned(["bombardino"])),
      song("Choro", pinned(["sax alto", "trombone pirata"])),
    ];
    expect(pirataStatus({}, items)).toEqual({ kind: "pending", converted: false, titles: ["Marcha", "Samba", "Frevo"] });
  });

  it("counts conversions as done, and the songs a new run would convert again, marked or recognized by their old trumpet, and skips deleted songs", () => {
    const items = [
      song("Marcha", pinned(["trompete pirata"], { positionConversion: true })),
      song("Samba", pinned(["tuba"], { parts: [{ name: "Trompete", instrument: "trompete pirata", svg: [], midi: "", legacyTrumpet }] })),
      song("Removida", pinned(["tuba"]), true),
    ];
    expect(pirataStatus({ fingeringBaseRevisionId: "v1" }, items)).toEqual({ kind: "converted", songs: 2 });
  });

  it("reports songs added after a conversion", () => {
    const items = [
      song("Marcha", pinned(["trompete pirata"], { positionConversion: true })),
      song("Nova", pinned(["trompete pirata"])),
    ];
    expect(pirataStatus({ fingeringBaseRevisionId: "v1" }, items)).toEqual({ kind: "pending", converted: true, titles: ["Nova"] });
  });

  it("goes by the pirata each part was saved with", () => {
    const saved = (fingeringNotation?: "valves" | "positions" | "none") =>
      pinned(["trompete pirata"], { parts: [{ name: "Trompete", instrument: "trompete pirata", svg: [], midi: "", fingeringNotation }] });
    const uploaded = song("Nova", saved("positions"));
    expect(pirataStatus({}, [uploaded, song("Antiga", saved("valves")), song("Sem marca", saved())]))
      .toEqual({ kind: "pending", converted: false, titles: ["Antiga", "Sem marca"] });
    expect(pirataStatus({}, [uploaded])).toEqual({ kind: "converted", songs: 0 });
    expect(pirataStatus({}, [song("Lisa", saved("none"))])).toEqual({ kind: "none" });
  });

  it("has nothing to show for a songbook without valve parts", () => {
    expect(pirataStatus({}, [song("Choro", pinned(["sax alto", "trombone pirata"]))])).toEqual({ kind: "none" });
  });
});
