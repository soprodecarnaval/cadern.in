import { describe, expect, it, vi } from "vitest";
import { Timestamp } from "firebase/firestore";
import type { SongbookDoc, SongbookRevisionDoc } from "../../types/docs";
import type { NumberedSongbookScoreViewModel } from "../../types/viewModels";
import type { WithId } from "./db";
import { generateSongbookPdfs } from "./generateSongbookPdfs";
import { publishSongbook, type PublicationProgress, type PublicationServices } from "./publishSongbook";
import { publishedSongbookRevisionId, readerRevisionId } from "./songbook";
import { publishedPdfUrls } from "./songbookPrint";
import { createSongBook } from "../createSongBook";

vi.mock("../createSongBook", () => ({
  createSongBook: vi.fn<typeof createSongBook>((_options, onPdf) => {
    if (!onPdf) {throw new Error("Unexpected local download");}
    return onPdf(new Blob(["PDF"]));
  }),
}));

const date = Timestamp.fromMillis(0);
const songbook: WithId<SongbookDoc> = {
  id: "p~book", title: "Carnaval", projectId: "p", slug: "book", currentRevisionId: "r2", isPublished: false,
  createdAt: date, updatedAt: date, deletedAt: null,
};
const revision: WithId<SongbookRevisionDoc> = {
  id: "r2", revisionNumber: 2, prevRevisionId: "r1", createdBy: "owner", createdAt: date, note: "",
  entries: [{ type: "score", scoreId: "s", order: 0, index: 7 }],
  pins: { s: "v1" },
  print: { fallbacks: ["tuba"], backSheetPageNumber: true, antiAssedioPages: true },
  covers: { tuba: { url: "cover.png", path: "cover" } },
};
const item: NumberedSongbookScoreViewModel = {
  type: "score", index: 7,
  score: {
    id: "s", title: "Eva", composer: "", sub: "", tags: [], projectId: "p", projectTitle: "P",
    latestRevision: {
      id: "v1", revisionNumber: 1, uploadedAt: date, uploadedBy: "owner",
      mscz: "", metajson: "", midi: "", notes: "",
      parts: [{ name: "Trombone", instrument: "trombone", svg: ["part.svg"], midi: "" }],
    },
  },
};

function services() {
  return {
    generateSongbookPdfs,
    uploadSongbookPdf: vi.fn<PublicationServices["uploadSongbookPdf"]>(
      (_songbook, _id, instrument, _pdf, progress) => {
        progress(100);
        return Promise.resolve(`https://example.com/${instrument}.pdf`);
      },
    ),
    finishSongbookPublication: vi.fn<PublicationServices["finishSongbookPublication"]>().mockResolvedValue(),
  };
}

describe("songbook publication", () => {
  it("keeps the same reader revision before and after the first edit of a legacy publication", () => {
    const legacy = { ...songbook, isPublished: true };
    const edited = {
      ...legacy, currentRevisionId: "r3", publication: { revisionId: "r2", revisionNumber: 2 },
    };
    expect(readerRevisionId(legacy)).toBe("r2");
    expect(readerRevisionId(edited)).toBe("r2");
    expect(publishedPdfUrls(edited, "r2")).toBeUndefined();
    const withdrawn = { ...edited, isPublished: false };
    expect(publishedSongbookRevisionId(withdrawn)).toBeUndefined();
    expect(readerRevisionId(withdrawn)).toBe("r3");
  });

  it("renders and uploads one part at a time before publishing all links together", async () => {
    const api = services();
    const steps: PublicationProgress[] = [];
    const pdfPublication = await publishSongbook(api, songbook, revision, [item], (step) => steps.push(step));
    expect(steps).toEqual([
      { stage: "generating", instrument: "trombone", number: 1, total: 2 },
      { stage: "uploading", instrument: "trombone", number: 1, total: 2, percent: 0 },
      { stage: "uploading", instrument: "trombone", number: 1, total: 2, percent: 100 },
      { stage: "generating", instrument: "tuba", number: 2, total: 2 },
      { stage: "uploading", instrument: "tuba", number: 2, total: 2, percent: 0 },
      { stage: "uploading", instrument: "tuba", number: 2, total: 2, percent: 100 },
      { stage: "publishing" },
    ]);
    expect(createSongBook).toHaveBeenCalledWith(expect.objectContaining({
      instrument: "tuba", fallbackInstrument: "trombone", coverImageUrl: "cover.png",
      backSheetPageNumber: true, antiAssedioPages: true,
    }), expect.any(Function));
    expect(api.finishSongbookPublication).toHaveBeenCalledWith(songbook, {
      revisionId: "r2", revisionNumber: 2,
      urls: { trombone: "https://example.com/trombone.pdf", tuba: "https://example.com/tuba.pdf" },
    });
    const unpublished = { ...songbook, publication: pdfPublication };
    expect(publishedPdfUrls(unpublished, "r2")).toEqual(pdfPublication.urls);
    expect(publishedPdfUrls(unpublished, "r3")).toBeUndefined();
  });

  it.each([
    ["with the old pirata of another songbook's conversion", ["old.svg"], true],
    ["without any old pirata", [], undefined],
  ])("publishes the saved duplex trumpet layout %s", async (_, svg, trumpetDuplex) => {
    const trumpet = {
      ...item.score.latestRevision,
      parts: [{
        name: "Trompete", instrument: "trompete pirata" as const, svg: ["part.svg"], midi: "",
        legacyTrumpet: { svg, midi: "", origin: { songbookId: "another-book", baseRevisionId: "v1" } },
      }],
    };
    await publishSongbook(services(), songbook, {
      ...revision,
      print: { ...revision.print!, trumpetBack: "legacy" },
    }, [{ ...item, revision: trumpet }], vi.fn());
    const [options] = vi.mocked(createSongBook).mock.lastCall!;
    expect(options.instrument).toBe("trompete");
    expect(options.trumpetDuplex).toBe(trumpetDuplex);
  });

  it.each(["generation", "upload"])("never publishes partial results after %s fails", async (stage) => {
    const api = services();
    const failure = new Error(stage);
    if (stage === "generation") {
      vi.mocked(createSongBook).mockRejectedValueOnce(failure);
    } else {
      api.uploadSongbookPdf.mockResolvedValueOnce("https://example.com/trombone.pdf").mockRejectedValueOnce(failure);
    }
    await expect(publishSongbook(api, songbook, revision, [item], vi.fn())).rejects.toBe(failure);
    expect(api.finishSongbookPublication).not.toHaveBeenCalled();
  });

  it("rejects missing scores, an outdated revision and a book without printable parts", async () => {
    const api = services();
    await expect(publishSongbook(api, songbook, revision, [], vi.fn())).rejects.toThrow(/versão completa/);
    await expect(publishSongbook(api, songbook, { ...revision, id: "r1" }, [item], vi.fn())).rejects.toThrow(/versão completa/);
    await expect(publishSongbook(api, songbook, revision, [{ ...item, deleted: true }], vi.fn())).rejects.toThrow(/partes/);
    expect(api.uploadSongbookPdf).not.toHaveBeenCalled();
    expect(api.finishSongbookPublication).not.toHaveBeenCalled();
  });
});
