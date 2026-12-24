import type { PartData } from "../../types/docs";
import type { ScoreDisplayPart } from "../tsx/components/scores/detail/ScoreDisplay";
import { partInstrumentLabels } from "./preferredInstrument";

const displayFiles = ({ svg, midi, playback }: Pick<PartData, "svg" | "midi" | "playback">) => ({
  svgUrls: svg.map(({ url }) => url),
  midiUrl: midi.url || null,
  playback: playback && { midiUrl: playback.midi.url, timingUrl: playback.timing.url },
});

/**
 * A version's parts as the score pages show them. A converted trumpet is followed by the old
 * pirata it was saved with (029), under a name of its own so comment pins don't mix.
 */
export function toDisplayParts(parts: readonly PartData[]): ScoreDisplayPart[] {
  const labels = partInstrumentLabels(parts);
  return parts.flatMap((part): ScoreDisplayPart[] => {
    const shown = { name: part.name, instrument: part.instrument, ...displayFiles(part) };
    if (!part.legacyTrumpet?.svg.length) {return [shown];}
    return [shown, {
      name: `${part.name} (pirata antigo)`,
      label: `${labels.get(part) ?? part.name} (pirata antigo)`,
      instrument: part.instrument,
      ...displayFiles(part.legacyTrumpet),
    }];
  });
}
