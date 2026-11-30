import { describe, expect, it } from "vitest";
import type { Part, ScoreSession } from "../browserScore/types";
import { DEFAULT_FORMATTING_PROFILE } from "../../../types/formattingProfile";
import { SMART_FORMATTING_VERSION, runSmartFormatting, type SmartFormattingProgress } from ".";

const part = (ordinal: number, name: string) => ({ part: { ordinal, name } as Part, instrument: "tuba" as const });
const session = {} as ScoreSession;

describe("runSmartFormatting (041 stub)", () => {
  it("reports progress per part and changes nothing", async () => {
    const progress: SmartFormattingProgress[] = [];
    const result = await runSmartFormatting(session, [part(1, "Pete"), part(2, "Tuba")], DEFAULT_FORMATTING_PROFILE, {
      signal: new AbortController().signal,
      onProgress: (step) => progress.push(step),
      useProfile: () => { throw new Error("The stub lays nothing out"); },
    });
    expect(progress).toEqual([{ done: 0, total: 2, part: "Pete" }, { done: 1, total: 2, part: "Tuba" }]);
    expect(result).toEqual({
      version: SMART_FORMATTING_VERSION,
      parts: [1, 2].map((ordinal) => ({ ordinal, formatting: {}, pages: [], unresolved: [], warnings: [] })),
    });
  });

  it("stops when aborted", async () => {
    const controller = new AbortController();
    const run = runSmartFormatting(session, [part(1, "Pete"), part(2, "Tuba")], DEFAULT_FORMATTING_PROFILE, {
      signal: controller.signal,
      onProgress: () => controller.abort(),
      useProfile: () => undefined,
    });
    await expect(run).rejects.toThrow();
  });
});
