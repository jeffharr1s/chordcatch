# ChordCatch Roadmap

Ordered list. Each item becomes one or more small PRs following the workflow in
[PLAN.md](./PLAN.md). Studio-mode audio requirements:
[docs/studio-mode-requirements.md](./docs/studio-mode-requirements.md).

**Order:** practice player → 1 → 2 (done) → 3 → 8 → 9 → 4 → 5 → 6 → 7 → 10 → 11 → 12
(The user asked for 8–11 before 4–7. 10 needs 6's separate track of your
playing, and 11 needs 4's song recognition, so they come after. Approved 2026-12-17.)

## First: practice player

Approved 2026-12-19, right after items 0.9b, 0.9c and 0.10. Steps P1-P6 are in
[PLAN.md](./PLAN.md): open a song file, chord timeline, slow down at the same
pitch, loop a section, finger positions, then mic recordings in the same player.

## Then: quick wins

1. **One recording mode + keyboard shortcuts.** Song recognition always runs in the background (no Identify/AI Listen choice). Space = start/stop, N = new song, M = mark this moment.
2. **Microphone picker.** Choose the webcam mic or the audio interface (XLR). Needed before Studio mode.
3. **Fretboard with character.** Looks like a real neck (rosewood, metal frets, pearl inlays, nut, string gauges); color dots by role (root, 3rd, 5th…); show open strings (fret 0). Every note stays clearly readable.

## Next: theory and rhythm

8. **Theory panel** under the scales: the chords of the key numbered (I, ii, iii, IV, V, vi) with the song's chords highlighted; a circle of fifths with the key and neighbors marked (built earlier as PLAN item 0.9d); a plain-English note on how it applies to this song; click any part for a popup with more detail. It can also suggest which scales fit best, and explain why the song's chords work together with alternatives to try.
9. **Rhythm chart view:** `G7 | //// | //// |` with the current bar lit up. Needs beat/bar tracking from the audio. **Design check with the user before code.**

## After that: core song features

4. **Song mode for recognized songs.** Full time-synced lyrics (LRCLIB) with the current line highlighted karaoke-style, the position in the song (ACRCloud `play_offset_ms`), tempo, and the song's known chords labeled "Reference". Setting: **Follow the record** (your playing can't change it) or **Follow me**. Only works for commercially released recordings.
5. **Proper session playback.** One continuous, seekable recording per session (not 10-second clips), with M markers to jump to. Also fixes the reported play-button problem. Mostly delivered by practice player step P6.
6. **Studio mode.** Band (computer audio via loopback) and You (XLR mic via interface) recorded as two separate tracks; playback mixer (Band / You / Both); song analysis from the Band track only, so your playing can't confuse it. Asks before a session what to capture. Computer only.
7. **Live lyric feed for unrecognized songs.** Lines only get added, never rewritten in front of you; every clip transcribed; chords over the exact word; karaoke highlighting from word timestamps; chorus memory; "Next" chord fixed. Costs about $0.50–1 per hour of recording; **needs the user's OK.**

## Later

10. **Practice feedback.** From your own track (needs 6): where you were off, what to practice, and keeping the cool moments.
11. **Practice and Performance modes** for songs it already knows (needs 4): the full known chart from the start, following along; then a clean big-text view for playing live.
12. **Music tutor.** "Explain this section" in plain English, and what to practice next. Needs 8 and reliable chords first, or it confidently explains wrong ones. Exercises built from the song come after this.

## Release foundation (when sharing beyond this PC)

- Backend authentication before exposing sessions on a network; restrict CORS; validate upload sizes and types.
- Retention/deletion policy for audio; privacy notes about microphone, system audio and external AI processing.
- Deployment, monitoring, cost limits, backups.

## Not recommended for now

- Scraping chord websites (Ultimate Guitar etc.): against their terms and fragile. Reference chords come from Claude's knowledge, labeled as such.
- AI separation of your guitar from speaker audio: Studio mode's separate tracks make it unnecessary.
- Automatic guitar tabs: unreliable from a full mix, and wrong tab is worse than none. Reconsider if the instrument separation trial (backlog B14) goes well.
- Ear training: a different product, and wrong detected chords would teach wrong answers.
- Learning dashboard: nothing to track until the song library and practice player are in use.
- Color themes for the whole app.
- Capturing protected/exclusive-mode audio that Windows loopback doesn't expose.
