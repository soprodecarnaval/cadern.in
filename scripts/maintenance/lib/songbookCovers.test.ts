import { describe, expect, it } from "vitest";
import {
  coverContentType,
  coverExtension,
  coverInstrument,
  coverNote,
  planCovers,
} from "./songbookCovers";

describe("coverInstrument", () => {
  it("reads the instrument after the year, with underscores for spaces", () => {
    expect(coverInstrument("capa_garota_2025_flauta.png")).toBe("flauta");
    expect(coverInstrument("/x/capa garota/capa_garota_2025_sax_alto.png")).toBe("sax alto");
    expect(coverInstrument("capa_carnaval_2026_tuba_eb.png")).toBe("tuba eb");
    expect(coverInstrument("CAPA_QUEIMANDO_2024_TROMPETE.PNG")).toBe("trompete");
  });

  it("is undefined without a known instrument", () => {
    expect(coverInstrument("capa_carnaval_2024.jpeg")).toBeUndefined();
    expect(coverInstrument("capa_besourinhos_2025_escaleta.png")).toBeUndefined();
    expect(coverInstrument("trompete.png")).toBeUndefined();
  });
});

describe("coverContentType", () => {
  it("accepts PNG and JPEG only", () => {
    expect(coverContentType("a.png")).toBe("image/png");
    expect(coverContentType("a.JPG")).toBe("image/jpeg");
    expect(coverContentType("a.jpeg")).toBe("image/jpeg");
    expect(coverContentType("a.pdf")).toBeUndefined();
  });

  it("names files as the site does", () => {
    expect(coverExtension("image/png")).toBe("png");
    expect(coverExtension("image/jpeg")).toBe("jpg");
  });
});

describe("planCovers", () => {
  const current = { flauta: { path: "p", url: "u" } };
  const files = [
    { instrument: "flauta" as const, file: "f.png" },
    { instrument: "trompete" as const, file: "t.png" },
  ];

  it("adds missing covers and keeps existing ones", () => {
    expect(planCovers(current, files, false)).toEqual({
      add: [files[1]],
      replace: [],
      keep: [files[0]],
    });
  });

  it("replaces existing covers when asked", () => {
    expect(planCovers(current, files, true)).toEqual({
      add: [files[1]],
      replace: [files[0]],
      keep: [],
    });
  });

  it("refuses two covers for one instrument", () => {
    expect(() => planCovers({}, [files[0], { ...files[0], file: "g.png" }], false))
      .toThrow("Duas capas para flauta");
  });
});

it("notes the change as the site does", () => {
  expect(coverNote(["flauta", "sax alto"])).toBe("capas: flauta, sax alto");
});
