import { readFile } from "node:fs/promises";
import { Writable } from "node:stream";
import PDFDocument from "pdfkit";
import { afterEach, expect, it, vi } from "vitest";
import type { PartViewModel } from "../types/viewModels";
import { createSongBook, sanitizeFontText, type CreateSongBookOptions } from "./createSongBook";

vi.mock("./lib/sharedFonts", async (importOriginal) => ({
  ...await importOriginal<typeof import("./lib/sharedFonts")>(),
  loadTextFonts: () => Promise.resolve([]),
}));

afterEach(() => {vi.restoreAllMocks(); vi.unstubAllGlobals();});

const origin = { songbookId: "book", baseRevisionId: "v1" };
const part = (n: number): PartViewModel => ({
  name: `P${n}`, instrument: "trompete pirata", svg: [`/front-${n}.svg`], midi: "",
  legacyTrumpet: { origin, svg: [`/back-${n}.svg`], midi: "" },
});

function options(backSheetPageNumber: boolean, pages = [part(1), part(2)]): CreateSongBookOptions {
  return {
    title: "Teste", instrument: "trompete", coverImageUrl: "", carnivalMode: false, antiAssedioPages: false,
    backSheetPageNumber, trumpetDuplex: origin,
    sections: [{ title: "Marchas", scores: [
      { score: { id: "one", title: "Marcha", composer: "Compositor", sub: "" }, revision: { parts: pages }, index: 1 },
      ...Array.from({ length: 95 }, (_, i) => ({
        score: { id: `deleted-${i}`, title: `Removida ${i}` }, revision: { parts: [] }, deleted: true, index: i + 2,
      })),
    ] }] as unknown as CreateSongBookOptions["sections"],
  };
}

function stubBrowser() {
  const link = { href: "", download: "", click: vi.fn(), remove: vi.fn() };
  const stream = new Writable({ write(_chunk, _encoding, done) {done();} });
  vi.stubGlobal("window", {
    PDFDocument, blobStream: () => Object.assign(stream, { toBlobURL: () => "blob:trumpet" }),
    URL: { revokeObjectURL: vi.fn() },
  });
  vi.stubGlobal("document", { createElement: () => link, body: { appendChild: vi.fn() } });
  const switchPage = vi.spyOn(PDFDocument.prototype, "switchToPage");
  const destination = vi.spyOn(PDFDocument.prototype, "addNamedDestination");
  const fetchFile = vi.fn(async (url: string) => {
    if (url.endsWith(".ttf") || url.endsWith(".png")) {
      const file = await readFile(new URL(`../public${url}`, import.meta.url));
      return new Response(new Uint8Array(file));
    }
    return new Response('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><path d="M1 1L5 2" stroke="black"/></svg>');
  });
  vi.stubGlobal("fetch", fetchFile);
  return { link, switchPage, destination, fetchFile };
}

it.each([false, true])("generates one addressed recto/verso pair per part (number backs setting: %s)", async (numberBacks) => {
  const { link, switchPage, destination, fetchFile } = stubBrowser();
  await createSongBook(options(numberBacks));
  expect(fetchFile.mock.calls.filter(([url]) => url.endsWith(".svg")).flat())
    .toEqual(["/front-1.svg", "/back-1.svg", "/front-2.svg", "/back-2.svg"]);
  expect(fetchFile.mock.calls.some(([url]) => url.includes("patrocinio"))).toBe(false);
  const drawn = switchPage.mock.calls.map(([page]) => Number(page));
  expect(drawn).toHaveLength(8);
  const first = drawn[0];
  expect(first % 2).toBe(0);
  expect(drawn).toEqual([first, first, first + 1, first + 1, first + 2, first + 2, first + 3, first + 3]);
  expect(destination.mock.calls.map(([id]) => id)).toEqual(["toc_page_1", "one_0", "one_1"]);
  expect(link.download).toBe("Teste_trompete_frente-e-verso.pdf");
  expect(link.click).toHaveBeenCalledOnce();
});

it("leaves the back blank when the old pirata can't be paired, keeping the next part on a recto", async () => {
  const { switchPage, fetchFile } = stubBrowser();
  const multiPage = { ...part(1), svg: ["/p1.svg", "/p2.svg", "/p3.svg"], legacyTrumpet: { origin, svg: ["/v1.svg", "/v2.svg"], midi: "" } };
  const unconverted = { ...part(2), legacyTrumpet: undefined };
  await createSongBook(options(false, [multiPage, unconverted, part(3)]));
  expect(fetchFile.mock.calls.filter(([url]) => url.endsWith(".svg")).flat())
    .toEqual(["/p1.svg", "/p2.svg", "/p3.svg", "/front-2.svg", "/front-3.svg", "/back-3.svg"]);
  const drawn = [...new Set(switchPage.mock.calls.map(([page]) => Number(page)))];
  const first = drawn[0];
  expect(first % 2).toBe(0);
  // p1–p3, blank, front-2, blank, front-3, back-3.
  expect(drawn).toEqual([first, first + 1, first + 2, first + 4, first + 6, first + 7]);
});

it("sanitizes flat and sharp glyphs without uppercasing replacement b", () => {
  expect(sanitizeFontText("B♭ F♯ G♭m C♯")).toBe("Bb F# Gbm C#");
  expect(sanitizeFontText("Sem acidentes")).toBe("Sem acidentes");
});

it("sanitizes accidental glyphs across index, header, composer, subtitle, footer, and back sheet", async () => {
  const { destination, fetchFile } = stubBrowser();
  const textSpy = vi.spyOn(PDFDocument.prototype, "text");

  const singleIndexOpts: CreateSongBookOptions = {
    title: "Livro B♭",
    instrument: "trompete",
    coverImageUrl: "",
    carnivalMode: false,
    antiAssedioPages: false,
    backSheetPageNumber: true,
    sections: [
      {
        title: "Seção F♯",
        scores: [
          {
            score: {
              id: "blues-bb",
              title: "Blues em B♭",
              composer: "Tom C♯",
              sub: "Intro em E♭",
            },
            revision: {
              parts: [{ name: "Trompete 1", instrument: "trompete", svg: ["/s1.svg", "/s2.svg"], midi: "" }],
            },
            index: 1,
          },
        ],
      },
    ] as unknown as CreateSongBookOptions["sections"],
  };

  await createSongBook(singleIndexOpts);
  expect(fetchFile.mock.calls.some(([url]) => url === "/s1.svg")).toBe(true);
  expect(destination.mock.calls.map(([id]) => id)).toEqual(["toc_page_1", "blues-bb"]);

  const recorded = textSpy.mock.calls.map((args) => {
    const [rawText, xOrOpts, y, opts] = args as [
      unknown,
      number | PDFKit.Mixins.TextOptions | undefined,
      number | undefined,
      PDFKit.Mixins.TextOptions | undefined,
    ];
    return {
      text: typeof rawText === "string" ? rawText : "",
      y: typeof y === "number" ? y : undefined,
      options: typeof xOrOpts === "object" ? xOrOpts : opts,
    };
  });

  const joined = recorded.map((c) => c.text).join("\n");
  expect(joined).not.toMatch(/[♭♯]/);
  expect(joined).toContain("LIVRO Bb");
  expect(joined).toContain("SEÇÃO F#");
  expect(joined).toContain("BLUES EM Bb");
  expect(joined).toContain("TOM C#");
  expect(joined).toContain("INTRO EM Eb");

  const backLinks = recorded.filter((c) => c.text === "‹ Índice");
  expect(backLinks).toHaveLength(2);
  for (const link of backLinks) {
    expect(link.options?.goTo).toBe("toc_page_1");
    expect(link.y).toBeDefined();
    expect(link.y!).toBeLessThan(0.93 * 28.3465);
  }
});

it("adds toc_page_1 exactly once on split indices and links every duplex song page back to it", async () => {
  const { destination } = stubBrowser();
  const textSpy = vi.spyOn(PDFDocument.prototype, "text");

  await createSongBook(options(false));
  expect(destination.mock.calls.filter(([id]) => id === "toc_page_1")).toHaveLength(1);

  const backLinks = textSpy.mock.calls
    .map((args) => {
      const [rawText, xOrOpts, , opts] = args as [
        unknown,
        number | PDFKit.Mixins.TextOptions | undefined,
        number | undefined,
        PDFKit.Mixins.TextOptions | undefined,
      ];
      return {
        text: typeof rawText === "string" ? rawText : "",
        options: typeof xOrOpts === "object" ? xOrOpts : opts,
      };
    })
    .filter((c) => c.text === "‹ Índice");

  // Two duplex pairs = 4 song pages (front-1, back-1, front-2, back-2).
  expect(backLinks).toHaveLength(4);
  for (const link of backLinks) {
    expect(link.options?.goTo).toBe("toc_page_1");
  }
});
