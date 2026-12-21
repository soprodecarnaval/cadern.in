import { readFile } from "node:fs/promises";
import { Writable } from "node:stream";
import PDFDocument from "pdfkit";
import { afterEach, expect, it, vi } from "vitest";
import type { PartViewModel } from "../types/viewModels";
import { createSongBook, type CreateSongBookOptions } from "./createSongBook";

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

it.each([false, true])("generates one addressed recto/verso pair per part (number backs setting: %s)", async (numberBacks) => {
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
    if (url.endsWith(".ttf")) {
      const file = await readFile(new URL(`../public${url}`, import.meta.url));
      return new Response(new Uint8Array(file));
    }
    return new Response('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><path d="M1 1L5 2" stroke="black"/></svg>');
  });
  vi.stubGlobal("fetch", fetchFile);

  await createSongBook(options(numberBacks));
  expect(fetchFile.mock.calls.filter(([url]) => url.endsWith(".svg")).flat())
    .toEqual(["/front-1.svg", "/back-1.svg", "/front-2.svg", "/back-2.svg"]);
  expect(fetchFile.mock.calls.some(([url]) => url.includes("patrocinio"))).toBe(false);
  const drawn = switchPage.mock.calls.map(([page]) => Number(page));
  expect(drawn).toHaveLength(8);
  const first = drawn[0];
  expect(first % 2).toBe(0);
  expect(drawn).toEqual([first, first, first + 1, first + 1, first + 2, first + 2, first + 3, first + 3]);
  expect(destination.mock.calls.map(([id]) => id)).toEqual(["one_0", "one_1"]);
  expect(link.download).toBe("Teste_trompete_frente-e-verso.pdf");
  expect(link.click).toHaveBeenCalledOnce();
});

it("does not start a PDF when the legacy multi-page pairing can't be verified", async () => {
  const pages = [{ ...part(1), svg: ["p1", "p2"], legacyTrumpet: { origin, svg: ["v1", "v2"], midi: "" } }];
  await expect(createSongBook(options(false, pages))).rejects.toThrow("Sem verso verificável: Marcha — P1.");
});
