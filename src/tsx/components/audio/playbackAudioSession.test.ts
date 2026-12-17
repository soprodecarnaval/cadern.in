import { afterEach, expect, it, vi } from "vitest";
import { setPlaybackAudioSession } from "./playbackAudioSession";

afterEach(() => { vi.unstubAllGlobals(); });

it("requests media playback instead of the default audio session", () => {
  const session = { type: "auto" };
  vi.stubGlobal("navigator", { audioSession: session });

  setPlaybackAudioSession();

  expect(session.type).toBe("playback");
});

it("does not block playback in browsers without the Audio Session API", () => {
  vi.stubGlobal("navigator", {});

  expect(setPlaybackAudioSession).not.toThrow();
});

it("does not block playback if the browser rejects the session type", () => {
  const setType = vi.fn().mockImplementation(() => {
    throw new DOMException("Not allowed", "NotAllowedError");
  });
  vi.stubGlobal("navigator", {
    audioSession: { set type(value: string) { setType(value); } },
  });

  expect(setPlaybackAudioSession).not.toThrow();
  expect(setType).toHaveBeenCalledWith("playback");
});
