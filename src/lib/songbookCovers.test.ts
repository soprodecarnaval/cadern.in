import { beforeEach, describe, expect, it, vi } from "vitest";
import { randomCoverUrl, representativeCoverUrl, saveSongbookCovers, withCovers } from "./songbookCovers";
import { createSongbookRevision, getSongbookRevision, type WithId } from "./db";
import { ref, uploadBytes } from "firebase/storage";
import type { User } from "firebase/auth";
import type { SongbookDoc, SongbookRevisionDoc } from "../../types/docs";

vi.mock("../firebase", () => ({ storage: {} }));
vi.mock("firebase/storage", () => ({
  ref: vi.fn((_storage: unknown, path: string) => ({ fullPath: path })),
  uploadBytes: vi.fn().mockResolvedValue({}),
  getDownloadURL: vi.fn().mockResolvedValue("https://example.com/new-cover"),
}));
vi.mock("./coverImages", async (importOriginal) => ({
  ...await importOriginal<typeof import("./coverImages")>(),
  // Decoding images needs a browser: the chosen file is the print version.
  makeCoverVersions: vi.fn((file: File) => Promise.resolve({
    print: file,
    web: new Blob(["w"], { type: "image/webp" }),
    size: { width: 2126, height: 1535 },
  })),
}));
vi.mock("./db", () => ({
  createSongbookRevision: vi.fn().mockResolvedValue("r2"),
  getSongbook: vi.fn().mockResolvedValue({ currentRevisionId: "r1" }),
  getSongbookRevision: vi.fn(),
  newSongbookRevisionId: () => "r2",
}));

beforeEach(() => {
  vi.clearAllMocks();
});

const file = (name: string, type = "image/png") => new File(["x"], name, { type });

it("loads the library cover from the published version, not the new draft", async () => {
  const book = {
    id: "acervo~carnaval", currentRevisionId: "r2", isPublished: true,
    publication: { revisionId: "r1", revisionNumber: 1 },
  } as WithId<SongbookDoc>;
  vi.mocked(getSongbookRevision).mockResolvedValueOnce(null);
  await withCovers(book);
  expect(getSongbookRevision).toHaveBeenCalledWith(book.id, "r1");
});

describe("project-scoped cover uploads", () => {
  it("stores new covers in the project namespace and preserves existing legacy covers", async () => {
    const oldCover = { path: "songbooks/acervo~carnaval/r1/covers/trombone.png", url: "https://example.com/legacy-cover" };
    const current = { entries: [], pins: { song: "r1" }, covers: { trombone: oldCover } } as unknown as SongbookRevisionDoc;
    vi.mocked(getSongbookRevision).mockResolvedValue(current as WithId<SongbookRevisionDoc>);
    const saved = await saveSongbookCovers({
      songbook: { id: "acervo~carnaval", projectId: "acervo", title: "Carnaval" } as WithId<SongbookDoc>,
      added: new Map([["trompete", file("trompete.png")]]),
      removed: [],
      user: { uid: "owner" } as User,
    });
    const path = "projects/acervo/songbooks/acervo~carnaval/r2/covers/trompete.png";
    const webPath = "projects/acervo/songbooks/acervo~carnaval/r2/covers/trompete-web.webp";
    expect(ref).toHaveBeenCalledWith(expect.anything(), path);
    expect(ref).toHaveBeenCalledWith(expect.anything(), webPath);
    expect(uploadBytes).toHaveBeenCalledTimes(2);
    const [songbookId, content, revision] = vi.mocked(createSongbookRevision).mock.calls[0];
    expect(songbookId).toBe("acervo~carnaval");
    expect(content.pins).toEqual(current.pins);
    expect(content.covers.trombone).toEqual(oldCover);
    expect(content.covers.trompete).toEqual({
      path,
      url: "https://example.com/new-cover",
      web: { path: webPath, url: "https://example.com/new-cover" },
    });
    expect(revision.revisionId).toBe("r2");
    expect(saved).toEqual(content.covers);
  });
});

describe("cover save failures and isolation", () => {
  const current = {
    entries: [], pins: { score: "pinned-r3" },
    covers: {
      flauta: { path: "fl.png", url: "fl" },
      trompete: { path: "tr.png", url: "tr" },
    },
  } as unknown as SongbookRevisionDoc;
  const input = {
    songbook: { id: "project~book", projectId: "project", title: "Book" } as WithId<SongbookDoc>,
    user: { uid: "owner" } as User,
  };
  beforeEach(() => {
    vi.mocked(getSongbookRevision).mockResolvedValue(current as WithId<SongbookRevisionDoc>);
  });

  it("saves print settings changed along with the covers in the same revision", async () => {
    const print = { fallbacks: [], backSheetPageNumber: true, antiAssedioPages: false };
    await saveSongbookCovers({ ...input, added: new Map(), removed: ["flauta"], print });
    expect(createSongbookRevision).toHaveBeenCalledTimes(1);
    const [, content, revision] = vi.mocked(createSongbookRevision).mock.calls[0];
    expect(content.print).toEqual(print);
    expect(revision.note).toBe("Configurações de impressão; capas: sem flauta");
  });

  it("uploads nothing when the current revision can't be read", async () => {
    vi.mocked(getSongbookRevision).mockResolvedValue(null);
    await expect(saveSongbookCovers({ ...input,
      added: new Map([["flauta", file("cover.png")]]), removed: [],
    })).rejects.toThrow("versão atual");
    expect(uploadBytes).not.toHaveBeenCalled();
  });

  it("removes only the selected instrument and preserves pins and other covers", async () => {
    const saved = await saveSongbookCovers({ ...input, added: new Map(), removed: ["flauta"] });
    expect(saved).toEqual({ trompete: current.covers.trompete });
    expect(createSongbookRevision).toHaveBeenCalledWith(input.songbook.id,
      { entries: current.entries, pins: current.pins, covers: saved }, expect.anything());
    expect(uploadBytes).not.toHaveBeenCalled();
    expect(current.covers.flauta).toBeDefined();
  });

  it("rejects unsupported files before upload or revision creation", async () => {
    await expect(saveSongbookCovers({ ...input,
      added: new Map([["flauta", file("bad.gif", "image/gif")]]), removed: [],
    })).rejects.toThrow("PNG ou JPEG");
    expect(uploadBytes).not.toHaveBeenCalled();
    expect(createSongbookRevision).not.toHaveBeenCalled();
  });

  it("does not create a revision after upload failure", async () => {
    vi.mocked(uploadBytes).mockRejectedValueOnce(new Error("offline"));
    await expect(saveSongbookCovers({ ...input,
      added: new Map([["flauta", file("cover.png")]]), removed: [],
    })).rejects.toThrow("offline");
    expect(createSongbookRevision).not.toHaveBeenCalled();
  });

  it("does not report success if creating the revision fails", async () => {
    vi.mocked(createSongbookRevision).mockRejectedValueOnce(new Error("write denied"));
    await expect(saveSongbookCovers({ ...input, added: new Map(), removed: ["flauta"] })).rejects.toThrow("write denied");
    expect(current.covers.flauta).toBeDefined();
  });
});

describe("representativeCoverUrl", () => {
  const file = (url: string) => ({ path: `p/${url}`, url });

  it("picks the first instrument in list order, not insertion order", () => {
    expect(
      representativeCoverUrl({ tuba: file("tuba"), flauta: file("flauta") }),
    ).toBe("flauta");
  });

  it("prefers the web copy to the print file", () => {
    expect(
      representativeCoverUrl({ flauta: { ...file("flauta"), web: file("flauta-web") } }),
    ).toBe("flauta-web");
  });

  it("skips covers without a url", () => {
    expect(
      representativeCoverUrl({ bombardino: file(""), trombone: file("trombone") }),
    ).toBe("trombone");
  });

  it("is undefined when there are no covers", () => {
    expect(representativeCoverUrl({})).toBeUndefined();
  });
});

describe("randomCoverUrl", () => {
  const coverUrls = { trompete: "t.webp", trombone: "tb.webp", tuba: "tu.webp" };

  it("picks among every instrument's cover", () => {
    expect(randomCoverUrl(coverUrls, () => 0)).toBe("t.webp");
    expect(randomCoverUrl(coverUrls, () => 0.5)).toBe("tb.webp");
    expect(randomCoverUrl(coverUrls, () => 0.999)).toBe("tu.webp");
  });

  it("returns undefined without covers", () => {
    expect(randomCoverUrl(undefined)).toBeUndefined();
    expect(randomCoverUrl({})).toBeUndefined();
  });
});
