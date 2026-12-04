import type { ComponentProps } from "react";
import { MidiPlayer } from "../../audio/MidiPlayer";
import { SongbookReader } from "./SongbookReader";

/** The songbook reader with the part's MIDI player in its top bar. */
export function PlayableSongbookReader(
  props: Omit<ComponentProps<typeof SongbookReader>, "MidiPlayer">,
) {
  return <SongbookReader {...props} MidiPlayer={MidiPlayer} />;
}
