---
title: Adapt the tuba part for bombardino and tuba E♭
status: in-progress
type: feature
milestone: browser-score-upload
---

# 016 — Adapt the tuba part for bombardino and tuba E♭

Issue: [#512](https://github.com/soprodecarnaval/cadern.in/issues/512)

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

- [x] With the flag on, a score with a tuba part offers "Bombardino" and "Tuba E♭" in Partes (new
      upload) and Formatação (reformat). The option is hidden for a target the score already has, and
      the whole option is hidden without a tuba part or with the flag off.
- [x] The adapted parts preview, play, get piratas and fit to one page like any other part.
- [x] Every note of an adapted part lies within the target range. Notes already in range keep their
      sounding pitch. Each note out of range moved by the smallest number of octaves.
- [x] The uploaded revision lists the adapted parts. Its `score.musicxml` contains them as `<part>`s
      named "Bombardino" / "Tuba em E♭" with the right sound, MIDI program and transposition, mapped in
      the part map.
- [x] Reformatting that revision keeps the adapted parts without offering them again. Reformatting a
      revision without them can add them.
- [x] With the option off, uploads are byte-for-byte what they are today (same MusicXML, same parts).

## Failure cases

- The tuba part changes instrument mid-score: not offered as a source (same rule as 009).
- The tuba part can't be matched to the full-score MusicXML, or the adaptation fails: the option
  shows "Não foi possível adaptar a tuba. As outras partes podem ser enviadas.", the targets are
  unchecked, and the score can still be sent.
- An adapted part fails to draw: the error appears on that part, as for any part (022).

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

## Decisions (2026-12-10)

1. **Range:** 3-valve tables only. No 4th-valve notes.
2. **Notation:** the bombardino in bass clef at concert pitch. The tuba E♭ with the existing tuba
   notation (009).

## Result (2026-12-10, local branch `feat/low-brass-octave-adaptation`)

Implemented behind `VITE_FEATURE_FLAG_LOW_BRASS_ADAPTATION` (off by default; the deploy workflows
read `vars.FEATURE_FLAG_LOW_BRASS_ADAPTATION`, which is not set).

- `src/lib/scoreRender/lowBrassAdaptation.ts` (055): range rule, concert-pitch copy of the tuba part
  renamed as the target, and `withAdaptedParts` for the stored MusicXML.
- `ScoreSession.addMusicXmlParts` (056): parts drawn from a host MusicXML, ported from `cf7d4cf4`.
- Send screen (057, 058): the option in Partes, and in Formatação for reformats from stored MusicXML.
  Adapted rows have an "Adaptada" badge and the number of notes moved. `renderForUpload` writes the
  adapted parts that are sent into `score.musicxml` and its part map.

Changes from the plan:

- No `lowBrassAdaptation` record in the formatting profile. The stored MusicXML already holds the
  adapted parts, and a reformat that falls back to the `.mscz` shows Partes, where the option is offered
  again.
- The full arrangement ("Arranjo completo", its preview on the send screen and its playback) draws
  the adapted parts that are sent, each after the tuba (`renderArrangement` copies them in with
  `withMusicXmlParts`; `addedParts` picks the sent ones). The downloadable score MIDI still comes
  from the engine's score and doesn't include them.
- Adapted parts take the ordinals after the score's parts, in the order bombardino, tuba E♭. Checking
  or unchecking one target can move the other's ordinal, and with it any per-part settings made on it.

Bigger staffs by default (asked during review):

- Default spacing is tight and even for every part: horizontal 0.15 / 0.55 (was 0.21 / 0.6) and
  2 staff spaces between systems (was 4). Tighter horizontal spacing is still tried when nothing fits.
- The automatic staff search goes up to 3.0 mm of staff space (was 2.1 mm): one page is the limit.
- The staff is never made smaller to enlarge fingerings (stage C off: `tradeOffSteps` 0). The order is
  staff, then fingerings, then the collision adjustment.
- BUYO with smart formatting: flauta and sax alto 1.95 → 2.10 mm, sax tenor 2.00 → 2.15 mm; trompete
  (1.85), trombone and tuba (1.40) unchanged, held by their number of systems. Horizontal spacing alone
  changed nothing; the gap between systems did.

### Checks

- Unit: `lowBrassAdaptation` (19), `renderForUpload` (10), `lowBrassState` (7), `addMusicXmlParts` (7,
  in Chromium with a fake engine). The full unit suite: 811 tests pass. The only failing file is
  `scripts/migrations/lib/migrationKinds.test.ts`, because `sharp` is not installed in this checkout
  (unrelated, as are the two `sharp` errors from `npx tsc --noEmit`).
- `npm run lint`, `npm run typecheck:storybook`, `git diff --check`: clean.
- Storybook: 328/328 stories pass (8 new `Screens/EnviarPage` LowBrassAdaptation stories with `play`
  tests). They were checked at 390 px and 1280 px. `npm run build-storybook` builds.
- Keyboard: Tab reaches the checkboxes and Space toggles them. Focus is visible (box shadow). In forced
  colors, the shared `Checkbox` atom shows focus as a system highlight border.
- Emulators (auth, Firestore, Storage; dev site with the flag on), with corpus scores
  (`public/collection` at `a7a568dd^`):
  - CHEGUEI (2026) has B♭ tuba, bombardino and tuba E♭: no option shown.
  - BUYO (2024) has only a B♭ tuba: both targets offered. Bombardino: 14 notes moved. Tuba E♭: none
    moved. The stored `score.musicxml` has `P-adapt-bombardino` "Bombardino" and `P-adapt-tuba-eb`
    "Tuba em E♭", with the same 205 notes as the source tuba. Every pitched note is in range, and
    the only changes are whole octaves on notes that were out of range. The part map and
    `.metajson` list both. The score page shows the Bombardino and Tuba Eb tabs.
  - Reformatting that revision: the adapted parts come back as ordinary parts, and the option is
    not shown.
  - CIRANDA DE MALUCO (2024), sent without adaptation and then reformatted: the option is in
    Formatação. Checking Bombardino adds the part, and the new revision stores it.

Found on the way, not caused by this work: a reformat from stored MusicXML renames some score
parts in the new `score.musicxml` (CIRANDA: "Mezzo-Soprano Saxophone", "Melody Saxophone",
"Wagner Tuba"), with or without the adaptation.
