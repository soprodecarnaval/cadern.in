---
title: Adapt the tuba part for bombardino and tuba E♭
status: open
type: feature
milestone: browser-score-upload
---

# 016 — Adapt the tuba part for bombardino and tuba E♭

## Request (2026-12-10)

> When someone is importing a score (or reformatting) a score there should be an option to adapt the
> tuba part to bombardino and tuba Eb. The adaptation should be octaving the notes the instrument
> can't reach.
>
> The new parts should be included in the MusicXML.

## Objective

On `/:slug/enviar` (new score, new version, and `modo=reformatar`), a score with a tuba (B♭) part
and no bombardino or tuba E♭ part can get one or both, derived from the tuba part. Each derived part
plays the tuba's notes at the same sounding pitch, except notes outside the target instrument's
range. Those move by whole octaves until they fit. The derived parts are uploaded like any other part
(SVG, MIDI, playback, piratas, songbook) and are written into the stored `score.musicxml` as real
`<part>`s, so downloads and later reformats include them.

## Scope

- **Source:** a part filed as `tuba` (B♭ tuba or sousaphone, any notation of 009). With several tuba
  parts, the contributor picks one (default: the first).
- **Targets:** `bombardino` and `tuba eb`. Each target is offered only when no part is filed under it.
- **Off by default.** Two checkboxes: "Bombardino" and "Tuba E♭".
- **Flows:** a new score and a new version (Partes step). Reformat (Formatação step, because a
  reformat from MusicXML skips Partes). A reformat of a revision that already stored adapted parts
  keeps them as ordinary parts.
- **Rollout:** behind `VITE_FEATURE_FLAG_LOW_BRASS_ADAPTATION` (on only when the browser upload is
  on), off in shared environments until accepted.

Out of scope: adapting from a tuba E♭ or bombardino source, arranging new lines (tickets 047–054),
and per-phrase octave choices. These are possible follow-ups once contributors have used it.

## Range rule

The range is "what the instrument can reach": the notes its 3-valve fingering table (008) covers,
in sounding pitch. Then every adapted note also gets a pirata.

| Target | Table (C-indexed) | `transpositionForTable` | Sounding range |
|---|---|---|---|
| Bombardino | `EUPHONIUM_VALVES` 42–74 | +2 | E2–C5 (MIDI 40–72) |
| Tuba E♭ | `TUBA_VALVES` 30–62 | −3 | A1–F4 (MIDI 33–65) |

The ranges are computed from the tables, not copied, so a table change moves them too.

Per note (sounding pitch = written + the part's `<transpose>`):

- below the range: up an octave until it fits. Above the range: down an octave until it fits.
- Only `<octave>` changes, so the spelling and accidentals stay as written.
- Tied notes move together. Chord notes that land on the same pitch after the move are merged.
- Grace and cue notes follow the same rule. Rests and unpitched notes are left alone.
- The part reports how many notes moved, shown as "N notas oitavadas".

## Plan

| Ticket (`.ai-dev/tickets/`) | Work | Depends on |
|---|---|---|
| 055 | `adaptLowBrass`: range rule over one MusicXML part (pure, tested) | — |
| 056 | `ScoreSession.addMusicXmlParts`: draw parts that exist only in a host MusicXML (port of `cf7d4cf4`) | — |
| 057 | Upload and reformat pipeline: derived parts in choices, files, `.metajson` and `score.musicxml` | 055, 056 |
| 058 | Send screen option, stories, browser check, PR with screenshots | 057 (stories can start after 055) |

055 and 056 are independent and can be developed in parallel (two worktrees from this branch).

## Acceptance criteria

- [ ] With the flag on, a score with a tuba part offers "Bombardino" and "Tuba E♭" in Partes (new
      upload) and Formatação (reformat). The option is hidden for a target the score already has, and
      the whole option is hidden without a tuba part or with the flag off.
- [ ] The adapted parts preview, play, get piratas and fit to one page like any other part.
- [ ] Every note of an adapted part lies within the target range. Notes already in range keep their
      sounding pitch. Each note out of range moved by the smallest number of octaves.
- [ ] The uploaded revision lists the adapted parts. Its `score.musicxml` contains them as `<part>`s
      named "Bombardino" / "Tuba em E♭" with the right sound, MIDI program and transposition, mapped in
      the part map.
- [ ] Reformatting that revision keeps the adapted parts without offering them again. Reformatting a
      revision without them can add them.
- [ ] With the option off, uploads are byte-for-byte what they are today (same MusicXML, same parts).

## Failure cases

- The tuba part changes instrument mid-score: not offered as a source (same rule as 009).
- The tuba part can't be matched to the full-score MusicXML: the option is disabled, with a reason.
- An adapted part fails to draw: the error appears on that part, and the score can still be sent
  without it.

## Validation

- `VITE_USE_EMULATORS=true npm test -- --run src/lib/scoreRender/lowBrassAdaptation.test.ts` and the
  touched suites (`renderForUpload`, `enviarState`, `musicXmlPartMap`).
- `npm run typecheck:storybook`, `npm run test:storybook` (new `Screens/EnviarPage` stories with
  `play` tests), `npx tsc --noEmit`, `npm run lint`, `git diff --check`.
- Browser check at 390 px and 1280 px, with visible focus on the new controls. Forced colors on the
  checkboxes.
- Emulator upload of `test-scores/tuba-notation.mscz` and a carnaval marchinha with a tuba part:
  check the stored MusicXML and a reformat round trip.
- PR with screenshots: the option on Partes, the option on reformat, an adapted part's preview with
  the moved notes, and the stored parts on the score page.

## Open questions

1. **Range:** 3-valve tables, or allow the 4th-valve notes (tuba E♭ down to E1)? Default: 3 valves.
   A brass player should confirm, as for the 008 tables.
2. **Notation:** the bombardino in bass clef at concert pitch, as the euphonium today. The tuba E♭
   with the tuba notation (009, F 8vb). Default as stated.
