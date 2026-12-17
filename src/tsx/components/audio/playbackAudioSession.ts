type NavigatorWithAudioSession = Navigator & { audioSession?: { type: string } };

export function setPlaybackAudioSession() {
  try {
    const session = (navigator as NavigatorWithAudioSession).audioSession;
    // iOS otherwise treats Web Audio as ambient sound, silenced by Silent Mode.
    if (session) {session.type = "playback";}
  } catch {
    // If the browser denies the session change, still let the player start.
  }
}
