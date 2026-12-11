// The send screen's tuba adaptation (016), without the engine: which tuba part can be adapted,
// to which instruments, and the part rows of the adapted parts.
import type { Instrument } from "../../../../types/instrument";
import { plainInstrument } from "../../../../types/instrument";
import type { Part } from "../../../lib/browserScore/types";
import { pirataInstrument } from "../../../lib/instruments";
import type { PartRow } from "./enviarState";

import type { LowBrassTarget } from "../../../lib/scoreRender/lowBrassAdaptation";

export type { LowBrassTarget };
export const LOW_BRASS_TARGETS: readonly LowBrassTarget[] = ["bombardino", "tuba eb"];

/** What the user asked for: the tuba part to adapt (by ordinal) and the instruments to adapt it to. */
export type LowBrassChoice = { source: number | null; targets: readonly LowBrassTarget[] };

export const LOW_BRASS_LABELS: Readonly<Record<LowBrassTarget, string>> = { bombardino: "Bombardino", "tuba eb": "Tuba E♭" };

export type LowBrassOffer = {
  /** The parts that can be adapted: filed as a B♭ tuba, one instrument throughout. */
  sources: readonly { ordinal: number; name: string }[];
  /** The instruments the score has no part for. */
  targets: readonly LowBrassTarget[];
};

/**
 * What the score offers to adapt. Adapted rows are neither sources nor count as the score's own parts.
 * A part that changes instrument is not a source (as tuba notation skips it, 009).
 */
export function lowBrassOffer(
  rows: readonly PartRow[],
  parts: readonly Pick<Part, "ordinal" | "instruments">[],
): LowBrassOffer {
  const own = rows.filter((row) => !row.adaptation && row.instrument);
  const sources = own
    .filter((row) => plainInstrument(row.instrument!) === "tuba")
    .filter((row) => (parts.find((part) => part.ordinal === row.ordinal)?.instruments.length ?? 0) <= 1)
    .map(({ ordinal, name }) => ({ ordinal, name }));
  const present = new Set<Instrument>(own.map((row) => plainInstrument(row.instrument!)));
  return { sources, targets: sources.length ? LOW_BRASS_TARGETS.filter((target) => !present.has(target)) : [] };
}

/** The choice kept to what the offer allows: a known source (the first by default) and offered targets. */
export function effectiveLowBrass(choice: LowBrassChoice, offer: LowBrassOffer): LowBrassChoice {
  const targets = choice.targets.filter((target) => offer.targets.includes(target));
  const source = offer.sources.some(({ ordinal }) => ordinal === choice.source) ? choice.source : (offer.sources[0]?.ordinal ?? null);
  return source === null || !targets.length ? { source, targets: [] } : { source, targets };
}

/** An adapted part as the session lists it. */
export type AdaptedPart = { ordinal: number; target: LowBrassTarget; moved: number };

/** The rows with the adapted parts replaced: each is filed under its target, fingered, and sent. */
export function withAdaptedRows(rows: readonly PartRow[], adapted: readonly AdaptedPart[]): PartRow[] {
  const own = rows.filter((row) => !row.adaptation);
  const previous = new Map(rows.filter((row) => row.adaptation).map((row) => [row.adaptation!.target, row]));
  return [
    ...own,
    ...adapted.map(({ ordinal, target, moved }): PartRow => {
      const kept = previous.get(target);
      const fingerings = kept?.fingerings ?? true;
      return {
        ordinal,
        name: kept?.name ?? LOW_BRASS_LABELS[target],
        museScoreInstrument: "Adaptada da tuba",
        instrument: pirataInstrument(target, fingerings),
        guessed: false,
        fingeringsAvailable: true,
        fingerings,
        family: target === "bombardino" ? "euphonium" : "tuba",
        include: true,
        adaptation: { target, moved },
      };
    }),
  ];
}

/** The note under an adapted part's name: how many notes moved an octave. */
export const adaptationNote = (moved: number) =>
  moved === 0 ? "Nenhuma nota oitavada" : moved === 1 ? "1 nota oitavada" : `${moved} notas oitavadas`;
