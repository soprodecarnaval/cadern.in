import { describe, expect, it } from "vitest";
import { StageTimings } from "./stageTimings";

describe("StageTimings", () => {
  it("sums each stage's calls, failed ones included, and reports the total", async () => {
    let clock = 0;
    const timings = new StageTimings(() => clock);
    await timings.time("download", () => { clock += 1500; return Promise.resolve(); });
    await timings.time("render", () => { clock += 4000; return Promise.resolve(); });
    await expect(timings.time("download", () => { clock += 500; return Promise.reject(new Error("cut")); })).rejects.toThrow();
    expect(timings.summary()).toEqual([
      { stage: "download", seconds: 2, count: 2, averageSeconds: 1 },
      { stage: "render", seconds: 4, count: 1, averageSeconds: 4 },
      { stage: "total", seconds: 6, count: 1, averageSeconds: 6 },
    ]);
  });
});
