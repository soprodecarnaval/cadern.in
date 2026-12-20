import { DOMParser } from "@xmldom/xmldom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_FORMATTING_PROFILE } from "../../../types/formattingProfile";
import { downloadReformatSource, fetchLegacyPages, loadReformatSource, openScoreParts } from "./reformatSource";
import type { Part, PartLabel, ScoreLibrary, ScoreSession } from "../browserScore/types";

const xml = `<score-partwise><identification><miscellaneous>
<miscellaneous-field name="cadernin-part">{"name":"Trompete","ordinal":4,"musicXmlParts":["P1"]}</miscellaneous-field>
</miscellaneous></identification><part-list>
<score-part id="P1"><part-name>Bb</part-name></score-part>
<score-part id="P2"><part-name>Flauta</part-name></score-part>
</part-list></score-partwise>`;
const archive = { name: "Cilada.mscz", bytes: new Uint8Array([1, 2, 3]) };
const file = (path: string) => ({ path, url: `https://scores.example/${path}` });
const score = {
  mscz: file("pinned.mscz"),
  metajson: file("pinned.metajson"),
  musicxml: file("pinned.musicxml"),
  parts: [{
    name: "Trompete",
    instrument: "trompete pirata" as const,
    svg: [file("pinned-trumpet.svg")],
    midi: file("pinned-trumpet.midi"),
  }],
};
const fixtureFetch = (xmlText: string | null, manifest: unknown = null) =>
  vi.fn((url: string) => {
    if (url === score.musicxml.url && xmlText !== null) {return Promise.resolve(new Response(xmlText));}
    if (url === score.metajson.url && manifest !== null) {return Promise.resolve(Response.json(manifest));}
    if (url === score.mscz.url) {return Promise.resolve(new Response(archive.bytes));}
    return Promise.resolve(new Response(null, { status: 404 }));
  });

afterEach(() => {vi.unstubAllGlobals();});

describe("loadReformatSource", () => {
  it("uses the supplied revision's archive, profile and mapped MusicXML", async () => {
    vi.stubGlobal("DOMParser", DOMParser);
    const fetchFile = fixtureFetch(xml, {
      version: 2, composer: "", previousSource: "", poet: "",
      parts: [{ name: "Trompete", instrument: "trompete pirata", svg: ["part.svg"], midi: "part.midi" }],
      formatting: { profileVersion: 1, fingering: { notation: "valves" } },
    });
    const source = await loadReformatSource(score, { fetchFile });
    expect(source.profile.fingering?.notation).toBe("valves");
    expect(source.musicXml?.map.parts).toEqual([{ name: "Trompete", ordinal: 4, musicXmlParts: ["P1"] }]);
    expect(source.partPages.get("Trompete")).toBe(score.parts[0].svg[0].url);
    expect(source.parts.map(({ name }) => name)).toEqual(["Trompete"]);
    expect(await source.readArchive()).toEqual(archive.bytes);
    expect(fetchFile.mock.calls.map(([url]) => url)).toEqual([score.metajson.url, score.musicxml.url, score.mscz.url]);
  });

  it("uses the pinned .mscz when the map or sidecar isn't usable", async () => {
    vi.stubGlobal("DOMParser", DOMParser);
    const source = await loadReformatSource(score, { fetchFile: fixtureFetch("<score-partwise/>", {}) });
    expect(source.profile).toEqual(DEFAULT_FORMATTING_PROFILE);
    expect(source.musicXml).toBeUndefined();
    expect(await source.readArchive()).toEqual(archive.bytes);
  });

  it("downloads the archive again when the first response is cut short", async () => {
    const fetchFile = vi.fn()
      .mockResolvedValueOnce({ ok: true, arrayBuffer: () => Promise.reject(new TypeError("network error")) })
      .mockResolvedValueOnce(new Response(archive.bytes));
    const source = await loadReformatSource({ ...score, metajson: { path: "", url: "" }, musicxml: undefined }, { fetchFile });
    vi.useFakeTimers();
    const read = source.readArchive();
    await vi.runAllTimersAsync();
    vi.useRealTimers();
    expect(await read).toEqual(archive.bytes);
  });
});

describe("downloadReformatSource", () => {
  it("requests the archive without waiting for the manifest and MusicXML", async () => {
    vi.stubGlobal("DOMParser", DOMParser);
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const serve = fixtureFetch(xml, {});
    const fetchFile = vi.fn(async (url: string) => {
      if (url !== score.mscz.url) {await held;}
      return serve(url);
    });
    const download = downloadReformatSource(score, { fetchFile });
    await vi.waitFor(() => expect(fetchFile.mock.calls.map(([url]) => url)).toContain(score.mscz.url));
    release();
    const source = await download;
    expect(source.archive).toEqual(archive.bytes);
    expect(source.musicXml?.map.parts).toHaveLength(1);
  });
});

describe("fetchLegacyPages", () => {
  it("fetches the first page of each valve part and reads a failed one as null", async () => {
    const revision = { parts: [
      score.parts[0],
      { ...score.parts[0], name: "Trompete 2", svg: [file("broken.svg")] },
      { ...score.parts[0], name: "Flauta", instrument: "flauta" as const, svg: [file("flute.svg")] },
    ] };
    const fetchFile = vi.fn((url: string) => Promise.resolve(url.endsWith("broken.svg")
      ? new Response(null, { status: 404 }) : new Response(`<svg data-url="${url}"/>`)));
    const pages = await fetchLegacyPages(revision, { fetchFile });
    expect(pages).toEqual(new Map([
      ["Trompete", `<svg data-url="${score.parts[0].svg[0].url}"/>`],
      ["Trompete 2", null],
    ]));
    expect(fetchFile.mock.calls.map(([url]) => url)).not.toContain(file("flute.svg").url);
  });
});

describe("openScoreParts", () => {
  const mapped = {
    bytes: new TextEncoder().encode(xml),
    map: {
      scoreParts: [{ id: "P1", name: "Bb" }, { id: "P2", name: "Flauta" }],
      parts: [{ name: "Trompete", ordinal: 4, musicXmlParts: ["P1"] }],
    },
  };
  const part = (label: PartLabel): Part => ({
    ...label, id: `p${label.ordinal}`, origin: "generated", staffCount: 1,
    instrumentNames: [], instruments: [], instrumentIds: [],
  });
  const libraryFixture = (names: string[], failAfterMapping = false) => {
    const abandoned = vi.fn(() => Promise.resolve());
    const open = vi.fn((...[input, options]: Parameters<ScoreLibrary["open"]>) => {
      const labels = input.format === "musicxml"
        ? names.map((name, i) => ({ name, ordinal: i + 1 }))
        : [{ name: "Parte do MSCZ", ordinal: 1 }];
      const session = {
        prepareParts: () => {
          const mapped = options?.relabelParts?.(labels) ?? labels;
          if (input.format === "musicxml" && failAfterMapping) {return Promise.reject(new Error("broken catalog"));}
          return Promise.resolve({ parts: mapped.map(part), revision: 1, coverage: "complete", warnings: [] });
        },
        dispose: input.format === "musicxml" ? abandoned : () => Promise.resolve(),
      } as unknown as ScoreSession;
      return Promise.resolve(session);
    });
    return { open, abandoned };
  };

  it("relabels mapped parts by the source part IDs and offers only the stored subset", async () => {
    const library = libraryFixture(["Bb", "Flauta"]);
    const opened = await openScoreParts(library, archive, mapped, {});
    expect(opened.fromMusicXml).toBe(true);
    expect(opened.catalog.parts.map(({ name, ordinal }) => ({ name, ordinal }))).toEqual([{ name: "Trompete", ordinal: 4 }]);
    expect(library.open).toHaveBeenCalledTimes(1);
    expect(library.abandoned).not.toHaveBeenCalled();
  });

  it("does not open either file after cancellation", async () => {
    const library = libraryFixture(["Bb", "Flauta"]);
    const controller = new AbortController();
    controller.abort();
    await expect(openScoreParts(library, archive, mapped, { signal: controller.signal }))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(library.open).not.toHaveBeenCalled();
  });

  it.each([
    { names: ["Flauta", "Bb"], failAfterMapping: false },
    { names: ["Bb"], failAfterMapping: false },
    { names: ["Bb", "Flauta"], failAfterMapping: true },
  ])("closes a MusicXML session that can't supply the mapped parts and falls back", async ({ names, failAfterMapping }) => {
    const library = libraryFixture(names, failAfterMapping);
    const opened = await openScoreParts(library, archive, mapped, {});
    expect(opened.fromMusicXml).toBe(false);
    expect(opened.catalog.parts.map(({ name }) => name)).toEqual(["Parte do MSCZ"]);
    expect(library.abandoned).toHaveBeenCalledTimes(1);
    expect(library.open).toHaveBeenLastCalledWith({ ...archive, format: "mscz" }, {});
  });
});
