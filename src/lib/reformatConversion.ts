import type { ScoreRevisionDoc } from "../../types/docs";
import type { WithId } from "./db";
import { chosenFamily } from "./instruments";
import type { ParsedScore } from "./parseUploadedFiles";

/** Whether the valve parts that have a pirata are all on another than the new one. */
function leftPositions(parts: ParsedScore["parts"]): boolean {
  const fingered = parts.filter(({ instrument, fingeringNotation }) => {
    const family = chosenFamily(instrument);
    return family && family !== "trombone" && fingeringNotation !== "none";
  });
  return fingered.length > 0 && fingered.every(({ fingeringNotation }) => fingeringNotation !== "positions");
}

/**
 * A reformat with what its base version keeps from a songbook conversion (029): the trumpets' old
 * pages and the marker. Without them the song would read as unconverted, and converting it again
 * would save the new pirata as the old one. A reformat back to valve fingerings is unconverted.
 */
export function withBaseConversion(parsed: ParsedScore, base: Pick<WithId<ScoreRevisionDoc>, "id" | "parts" | "positionConversion">): ParsedScore {
  const reformat = { ...parsed, reformatOf: base.id };
  if (leftPositions(parsed.parts)) {return reformat;}
  return {
    ...reformat,
    parts: parsed.parts.map((part) => {
      const originals = base.parts.filter(({ name }) => name === part.name);
      const legacyTrumpet = originals.length === 1 && chosenFamily(part.instrument) === "trumpet"
        ? originals[0].legacyTrumpet : undefined;
      return legacyTrumpet ? { ...part, legacyTrumpet } : part;
    }),
    ...(base.positionConversion ? { positionConversion: base.positionConversion } : {}),
  };
}
