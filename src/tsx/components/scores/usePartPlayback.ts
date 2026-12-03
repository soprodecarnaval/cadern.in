import { useEffect, useMemo, useState } from "react";
import { zScorePlaybackTiming, type PlaybackFrame } from "../../../../types/scorePlayback";
import { notesAtTime } from "../../../lib/browserScore/playbackNotes";
import { cursorAnchors, cursorAt, type CursorSystem, type CursorTarget } from "../../../lib/browserScore/playbackCursor";
import { measureCursorGeometry, type PageCursorGeometry } from "./cursorGeometry";

/** Where the playback band is drawn on one page, in the page's pixels. */
export interface PageCursor {
  x: number;
  top: number;
  bottom: number;
}

/** A part's audio: its plain MIDI, and the MIDI and timing the band follows. */
export interface PartPlaybackSource {
  midiUrl: string | null;
  playback?: { midiUrl: string; timingUrl: string };
}

const noNotes: readonly string[] = [];

/**
 * The part's systems in reading order across its pages, and each note's
 * position in that order, so one cursor timeline runs through every page.
 */
function partCursorGeometry(pages: readonly (PageCursorGeometry | undefined)[]) {
  const systems: (CursorSystem & { page: number })[] = [];
  const targets = new Map<string, CursorTarget>();
  let measures = 0;
  pages.forEach((geometry, page) => {
    if (!geometry) {return;}
    const offset = systems.length;
    systems.push(...geometry.systems.map((system) => ({ ...system, page })));
    for (const [id, target] of geometry.targets) {
      targets.set(id, { ...target, system: offset + target.system, measure: target.measure === undefined ? undefined : measures + target.measure });
    }
    measures += geometry.measures;
  });
  return { systems, targets };
}

/**
 * Plays a part with the yellow band: loads its timing, measures its pages and
 * turns the player's clock into the notes playing and the band's position.
 * Without timing, only the plain MIDI plays.
 */
export function usePartPlayback({ midiUrl, playback }: PartPlaybackSource) {
  const timingUrl = playback?.midiUrl ? playback.timingUrl : undefined;
  const initialFrames = timingUrl ? null : undefined;
  // null while the timing loads; undefined without timing or if it failed.
  const [frames, setFrames] = useState<readonly PlaybackFrame[] | null | undefined>(initialFrames);
  const [notes, setNotes] = useState<readonly string[]>(noNotes);
  const [playbackMs, setPlaybackMs] = useState<number | null>(null);
  const [pageGeometry, setPageGeometry] = useState<readonly (PageCursorGeometry | undefined)[]>([]);

  // Another part (or song) starts over.
  const source = `${midiUrl ?? ""}\n${playback?.midiUrl ?? ""}\n${timingUrl ?? ""}`;
  const [shownSource, setShownSource] = useState(source);
  if (shownSource !== source) {
    setShownSource(source);
    setFrames(initialFrames);
    setNotes(noNotes);
    setPlaybackMs(null);
    setPageGeometry([]);
  }

  useEffect(() => {
    if (!timingUrl) {return;}
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(timingUrl, { signal: controller.signal });
        if (!response.ok) {throw new Error(`Timing HTTP ${response.status}`);}
        const timing = zScorePlaybackTiming.parse(await response.json());
        if (!controller.signal.aborted) {setFrames(timing.frames);}
      } catch {
        if (!controller.signal.aborted) {setFrames(undefined);}
      }
    })();
    return () => controller.abort();
  }, [timingUrl]);

  const geometry = useMemo(() => partCursorGeometry(pageGeometry), [pageGeometry]);
  const anchors = useMemo(
    () => (frames ? cursorAnchors(frames, (id) => geometry.targets.get(id), geometry.systems) : []),
    [frames, geometry],
  );
  const cursor = playbackMs === null ? null : cursorAt(anchors, geometry.systems, playbackMs);
  const cursorSystem = cursor ? geometry.systems[cursor.system] : undefined;

  const measurePage = (index: number, doc: Document) => {
    const measured = measureCursorGeometry(doc);
    setPageGeometry((current) => {
      const next = [...current];
      next[index] = measured;
      return next;
    });
  };

  return {
    timed: !!timingUrl,
    loading: frames === null,
    // The MIDI to play: the one the timing describes, once it has loaded.
    playerUrl: (frames ? playback?.midiUrl : midiUrl) || null,
    activeNotes: timingUrl ? notes : undefined,
    // Called with each page's frame, once drawn and again when resized.
    measurePage: timingUrl ? measurePage : undefined,
    cursorOnPage: (page: number): PageCursor | undefined =>
      cursor && cursorSystem?.page === page ? { x: cursor.x, top: cursorSystem.top, bottom: cursorSystem.bottom } : undefined,
    // The band's system in reading order, null when it isn't shown.
    cursorSystem: cursor ? cursor.system : null,
    // For the player: the notes playing at that time, if timed.
    onPlaybackTime: frames
      ? (seconds: number | null): readonly string[] => {
        const active = notesAtTime(frames, seconds);
        setNotes(active);
        setPlaybackMs(seconds === null ? null : seconds * 1000);
        return active;
      }
      : undefined,
  };
}
