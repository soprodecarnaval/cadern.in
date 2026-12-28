import type { FingeringNotation, PartData } from "../../types/docs";
import type { FormattingProfile } from "../../types/formattingProfile";
import { chosenFamily } from "./instruments";
import { fileNotation, readMsczFingerings, type FileFingerings } from "./msczFingerings";
import type { PartMap } from "./scoreRender/musicXmlPartMap";
import { resolvePartFormatting } from "./scoreRender/profile";

type NamedPart = Pick<PartData, "name" | "instrument">;

/** The file's fingerings, or none known when it can't be read. */
export function readFingerings(mscz: Uint8Array): FileFingerings[] {
  try {
    return readMsczFingerings(mscz);
  } catch {
    return [];
  }
}

/** What the saved formatting drew; "file" when the page kept the file's own fingerings. */
function drawnNotation(part: NamedPart, formatting: FormattingProfile, map: PartMap | null | undefined): FingeringNotation | "file" | undefined {
  const { name, instrument } = part;
  const ordinal = map?.parts.find((entry) => entry.name === name)?.ordinal;
  const overrides = Object.keys(formatting.parts ?? {}).filter((key) => key.startsWith("#"));
  // Settings are saved by the part's ordinal; without it, only what every part shares is known.
  const ordinals = ordinal !== undefined ? [ordinal] : [-1, ...overrides.map((key) => Number(key.slice(1)))];
  const drawn = new Set(ordinals.map((candidate) => {
    const { fingering } = resolvePartFormatting(formatting, { name, ordinal: candidate });
    const family = chosenFamily(instrument);
    // Trumpet and trombone say it in the instrument; tuba and bombardino only in the formatting.
    const fingered = family === "trumpet" || family === "trombone" ? instrument.endsWith(" pirata") : fingering.enabled !== false;
    return fingered ? fingering.notation : "none";
  }));
  return drawn.size === 1 ? [...drawn][0] : undefined;
}

/**
 * Each saved part's notation, undefined when it has no fingerings to speak of or can't be told.
 * Browser uploads say it in their formatting; the others print the file's own fingerings.
 */
export async function detectNotations(
  parts: readonly NamedPart[],
  source: { formatting: FormattingProfile | null; map?: PartMap | null; readArchive: () => Promise<Uint8Array> },
): Promise<(FingeringNotation | undefined)[]> {
  const { formatting } = source;
  const drawn = parts.map((part) => !chosenFamily(part.instrument) ? undefined
    : formatting ? drawnNotation(part, formatting, source.map) : "file");
  const file = drawn.includes("file") ? readFingerings(await source.readArchive()) : [];
  return drawn.map((notation, index) => notation === "file" ? fileNotation(parts[index], file) : notation);
}
