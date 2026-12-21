import type { SongbookRevisionDoc } from "../../types/docs";
import type { NumberedSongbookItemViewModel } from "../../types/viewModels";
import { chosenFamily } from "./instruments";
import { getScoreRevision, isSongbookSection } from "./songbook";

/**
 * Where a songbook stands in the move to position piratas (029), from what its page already loads:
 * - `none`: no song has a part the conversion changes; no banner;
 * - `pending`: songs whose valve parts may still use the old pirata, before (`converted` false) or
 *   after a first conversion;
 * - `converted`: converted, and nothing pending.
 * A valve part's pirata can be turned off in its formatting, which the page doesn't load, so such
 * a part counts as pending until a conversion leaves it as it was.
 */
export type PirataStatus =
  | { kind: "none" }
  | { kind: "pending"; converted: boolean; titles: string[] }
  | { kind: "converted" };

const VALVE_FAMILIES = new Set(["trumpet", "tuba", "euphonium"]);

export function pirataStatus(
  revision: Pick<SongbookRevisionDoc, "fingeringBaseRevisionId">,
  items: readonly NumberedSongbookItemViewModel[],
): PirataStatus {
  const converted = !!revision.fingeringBaseRevisionId;
  const titles = items.flatMap((item) => {
    if (isSongbookSection(item) || item.deleted) {return [];}
    const pinned = getScoreRevision(item);
    const done = pinned.positionConversion || pinned.parts.some(({ legacyTrumpet }) => legacyTrumpet);
    const valved = pinned.parts.some(({ instrument }) => VALVE_FAMILIES.has(chosenFamily(instrument) ?? ""));
    return valved && !done ? [item.score.title] : [];
  });
  if (titles.length) {return { kind: "pending", converted, titles };}
  return converted ? { kind: "converted" } : { kind: "none" };
}
