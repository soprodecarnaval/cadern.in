import type { ScoreRevisionDoc } from "../../types/docs";
import type { WithId } from "./db";
import { chosenFamily } from "./instruments";
import type { ParsedScore } from "./parseUploadedFiles";
import { resolvePartFormatting } from "./scoreRender/profile";
import type { RenderReport } from "./scoreRender/renderForUpload";

type Rendered = {
  parsed: ParsedScore;
  report: Pick<RenderReport, "profile"> & { parts: Pick<RenderReport["parts"][number], "ordinal" | "name" | "instrument">[] };
};

/** Whether the valve fingerings, if any, are all drawn in another notation than positions. */
function leftPositions({ profile, parts }: Rendered["report"]): boolean {
  const notations = parts.flatMap(({ ordinal, name, instrument }) => {
    const family = chosenFamily(instrument);
    if (!family || family === "trombone") {return [];}
    const { fingering } = resolvePartFormatting(profile, { ordinal, name });
    const fingered = fingering.enabled === true || (fingering.enabled === "byInstrument" && instrument !== "trompete");
    return fingered ? [fingering.notation] : [];
  });
  return notations.length > 0 && notations.every((notation) => notation !== "positions");
}

/**
 * A reformat with what its base version keeps from a songbook conversion (029): the trumpets' old
 * pages and the marker. Without them the song would read as unconverted, and converting it again
 * would save the new pirata as the old one. A reformat back to valve fingerings is unconverted.
 */
export function withBaseConversion({ parsed, report }: Rendered, base: Pick<WithId<ScoreRevisionDoc>, "id" | "parts" | "positionConversion">): ParsedScore {
  const reformat = { ...parsed, reformatOf: base.id };
  if (leftPositions(report)) {return reformat;}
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
