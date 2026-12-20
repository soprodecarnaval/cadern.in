/** Wall time per stage of a long browser job, summed over its calls. Parallel calls overlap. */
export class StageTimings {
  private readonly stages = new Map<string, { ms: number; count: number }>();
  private readonly started: number;

  constructor(private readonly now: () => number = () => performance.now()) {
    this.started = now();
  }

  async time<T>(stage: string, run: () => Promise<T>): Promise<T> {
    const start = this.now();
    try {
      return await run();
    } finally {
      this.add(stage, this.now() - start);
    }
  }

  /** Record a duration measured elsewhere; `count` can tally items instead of calls. */
  add(stage: string, ms: number, count = 1): void {
    const entry = this.stages.get(stage) ?? { ms: 0, count: 0 };
    entry.ms += ms;
    entry.count += count;
    this.stages.set(stage, entry);
  }

  /** Milliseconds on this instance's clock. */
  clock(): number {
    return this.now();
  }

  /** One row per stage, in first-use order, plus the total since construction. */
  summary(): { stage: string; seconds: number; count: number; averageSeconds: number }[] {
    const row = (stage: string, ms: number, count: number) => ({
      stage, seconds: Math.round(ms / 100) / 10, count, averageSeconds: count ? Math.round(ms / count / 100) / 10 : 0,
    });
    return [
      ...[...this.stages].map(([stage, { ms, count }]) => row(stage, ms, count)),
      row("total", this.now() - this.started, 1),
    ];
  }
}
