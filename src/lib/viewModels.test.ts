import { describe, expect, it } from "vitest";
import type { Timestamp } from "firebase/firestore";
import type { ScoreRevisionDoc } from "../../types/docs";
import type { WithId } from "./db";
import { toScoreRevisionViewModel } from "./viewModels";

const file = (path: string) => ({ path, url: `https://example.com/${path}` });

const revision = (parts: ScoreRevisionDoc["parts"]): WithId<ScoreRevisionDoc> => ({
  id: "rev-1",
  revisionNumber: 1,
  uploadedBy: "user-1",
  uploadedAt: {} as Timestamp,
  mscz: file("score.mscz"),
  metajson: file("score.json"),
  midi: file("score.midi"),
  parts,
  notes: "",
});

describe("toScoreRevisionViewModel", () => {
  it("gives each part the URLs of its playback MIDI and timing", () => {
    const [part] = toScoreRevisionViewModel(revision([{
      name: "Trompete",
      instrument: "trompete",
      svg: [file("trompete-1.svg")],
      midi: file("trompete.midi"),
      playback: { midi: file("trompete-playback.midi"), timing: file("trompete-timing.json") },
    }])).parts;
    expect(part).toEqual({
      name: "Trompete",
      instrument: "trompete",
      svg: ["https://example.com/trompete-1.svg"],
      midi: "https://example.com/trompete.midi",
      playback: {
        midi: "https://example.com/trompete-playback.midi",
        timing: "https://example.com/trompete-timing.json",
      },
    });
  });

  it("leaves playback out for parts rendered without it", () => {
    const [part] = toScoreRevisionViewModel(revision([{
      name: "Trompete",
      instrument: "trompete",
      svg: [file("trompete-1.svg")],
      midi: file("trompete.midi"),
    }])).parts;
    expect(part).not.toHaveProperty("playback");
  });
});
