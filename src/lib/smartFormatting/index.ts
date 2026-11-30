// Smart formatting (040): picks explicit staff and fingering sizes and marking
// moves for each part. Loaded with import() only when the flag is on and the
// user confirms the dialog (041). This is the stub: it reports progress and
// honours cancellation, but changes nothing. 043 and 044 fill it in.
import type { RunSmartFormatting, SmartFormattingPartResult } from "./types";

export type * from "./types";

/** The version of the constants (and later the weights) that produced a result; recorded with the revision. 0: the stub. */
export const SMART_FORMATTING_VERSION = 0;

/** Lets the page paint (and a cancel arrive) between parts. */
const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export const runSmartFormatting: RunSmartFormatting = async (_session, parts, _profile, { signal, onProgress }) => {
  const results: SmartFormattingPartResult[] = [];
  for (const [index, { part }] of parts.entries()) {
    signal.throwIfAborted();
    onProgress?.({ done: index, total: parts.length, part: part.name });
    await nextTask();
    signal.throwIfAborted();
    results.push({ ordinal: part.ordinal, formatting: {}, pages: [], unresolved: [], warnings: [] });
  }
  return { version: SMART_FORMATTING_VERSION, parts: results };
};
