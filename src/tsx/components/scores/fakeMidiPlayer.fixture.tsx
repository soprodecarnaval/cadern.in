import { useEffect, useRef, useState } from "react";
import type { MidiPlayerProps } from "../audio/MidiPlayer";
import { cursorFixtureFrames } from "./playbackCursor.fixture";

const DURATION_MS = cursorFixtureFrames.at(-1)?.timeMs ?? 0;

/**
 * Stands in for the MIDI player without audio: a clock that reports the
 * playback time as html-midi-player does, through onPlaybackTime.
 */
export function fakePlayer(autoplay: boolean, startMs: number) {
  return function FakeMidiPlayer({ onPlaybackTime }: MidiPlayerProps) {
    const [playing, setPlaying] = useState(autoplay);
    const [time, setTime] = useState(startMs);
    const clockMs = useRef(startMs);
    const report = useRef(onPlaybackTime);
    report.current = onPlaybackTime;
    useEffect(() => {
      // Paused at a set time: report it once, as a seek would.
      if (!autoplay && startMs > 0) {report.current?.(startMs / 1000);}
    }, []);
    useEffect(() => {
      if (!playing) {return;}
      let frame = 0;
      let last = performance.now();
      const tick = (now: number) => {
        const elapsed = clockMs.current + (now - last);
        // Loop with a short pause after the last note.
        clockMs.current = elapsed > DURATION_MS + 800 ? 0 : elapsed;
        last = now;
        setTime(clockMs.current);
        report.current?.(clockMs.current <= DURATION_MS ? clockMs.current / 1000 : null);
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(frame);
    }, [playing]);
    return (
      <div className="d-flex align-items-center gap-2 my-2">
        <button type="button" className="btn btn-primary" aria-label={playing ? "Pausar" : "Reproduzir"}
          onClick={() => { if (playing) {report.current?.(null);} setPlaying(!playing); }}>
          {playing ? "❚❚" : "▶"}
        </button>
        <span style={{ fontVariantNumeric: "tabular-nums" }}>{(Math.min(time, DURATION_MS) / 1000).toFixed(1)} s</span>
      </div>
    );
  };
}

