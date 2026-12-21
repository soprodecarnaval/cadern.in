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

  it("adds durations and item counts measured elsewhere", () => {
    let clock = 0;
    const timings = new StageTimings(() => clock);
    const start = timings.clock();
    clock += 3000;
    timings.add("upload files", timings.clock() - start);
    timings.add("files sent", 0, 12);
    timings.add("files sent", 0, 8);
    expect(timings.summary()).toEqual([
      { stage: "upload files", seconds: 3, count: 1, averageSeconds: 3 },
      { stage: "files sent", seconds: 0, count: 20, averageSeconds: 0 },
      { stage: "total", seconds: 3, count: 1, averageSeconds: 3 },
    ]);
  });
});
