# ChordCatch Plan

Living document. Update it as work happens so a new session can resume cold.
Roadmap order: [ROADMAP.md](./ROADMAP.md). Ideas not yet scheduled: [BACKLOG.md](./BACKLOG.md).

## Goal

A play-along tool on a computer: while a song plays, show everything a
guitarist needs to play it: lyrics with chords above them on the left, and on the
right the current/next chord, key, tempo, progression, scales and a full
fretboard. Phone support stays, but the computer is the main screen.

## Workflow (applies to every item)

1. One small item per branch and PR, testable by a human in 5–10 minutes. Split it if it's bigger.
2. Write the **how to test it** note below before writing code.
3. Make the smallest change that meets the goal.
4. CI (lint, type-check, unit tests) must be green, plus any safe live checks the assistant can run.
5. **The human does a short live check** and marks the item verified or broken.
6. Merge only after it passes, then confirm the PR shows as merged. Nothing new starts while a verification is waiting.

Never report something as tested, merged or saved unless it was. New ideas go
to BACKLOG.md, not into the current item.

## Known-good checkpoint

Tag `checkpoint-2026-12-17-good`: desktop recording plus the two-panel song
view (lyrics left, guitar info pinned right). The user approved this layout on
2026-12-17. "Go back to where it was good" means this tag.

## Current status

**Waiting on:** nothing. Next: a docs PR adding the practice player plan (approved 2026-12-19), then 0.9b, 0.9c, 0.10.

## Items

### 0. Process and pending work

- [x] **0.1 CI + plan files.** GitHub Actions runs frontend lint, type-check and unit tests and the self-contained backend test; adds PLAN.md, ROADMAP.md, BACKLOG.md and docs/studio-mode-requirements.md.
  - *Test:* the PR's CI checks run and pass. Human: read ROADMAP.md and confirm the order.
- [x] **0.2 Checkpoint PR** (desktop recording plus two-panel view, commit 6ea10af).
  - *Test:* on a computer, open http://localhost:8081, start AI Listen, record 30 s of a song. **Pass:** chords and lyrics appear; lyrics on the left, guitar info on the right staying put while lyrics scroll; Back returns Home. **Broken:** recording won't start, nothing appears after about 30 s, or panels stack on a wide window.
  - *Verified by the human 2026-12-17:* recorded several sessions from the browser and approved the layout.
- [x] **0.3 Fretboard markers, chord tones, intervals, more scales** (branch `feat/fretboard-markers-chord-tones`).
  - *Test:* open a saved session on a computer. **Pass:** frets 3/5/7/9/15/17/19/21 have amber numbers; 12 shows a highlighted band and "12 ••"; the row under the numbers reads G A B C# E G A B C#; "Chord tones (arpeggio)" shows only the current chord's notes (e.g. Bm → B, D, F#); "Intervals" switches dots to R/b3/5…; Mixolydian and Dorian buttons exist; the legend is under the neck. **Broken:** wrong notes (e.g. Bm shows a C), a switch that does nothing, or a layout overflowing the panel.

- [x] **0.4 Lyrics in the right language (bug).** Whisper is called with no language, so it guesses per 10-second clip and sometimes writes Korean/Japanese (e.g. "시청해주셔서 감사합니다", "thank you for watching"). Fix: pass `language="en"` to Whisper.
  - *Test:* record 60 s of an English song. **Pass:** every new lyric line is English (Latin letters). **Broken:** any Korean/Japanese/Chinese characters appear in new lyrics. Wrong-but-English words are a separate known limitation (backlog B8), not a failure of this item.

- [x] **0.5 Filter Whisper's invented phrases.** On music or silence Whisper makes up caption-style text ("thanks for watching", "subscribe…", "skip translation… back to this video"). Drop known phrases before they reach the lyrics or chart.
  - *Test:* start a NEW recording, play 60 s of an English song with a quiet intro or gap. Pass = no "thank you for watching", "like/share/subscribe", "skip translation" or similar lines appear; real sung lines still appear.
  - *Follow-up (backlog B9):* review bots found gaps: "Don't forget to subscribe" / "Subscribe for more" still pass; CJK text with no punctuation before a real lyric takes the lyric with it.

- [x] **0.6 Mic hears music, not a phone call.** The browser opens the mic with echo cancellation, noise suppression and auto gain on (built for voice calls); they squash music. Turn all three off for ChordCatch's mic on web.
  - *Test:* F5, start a NEW recording, play 60 s of an English song at normal volume. **Pass:** the waveform moves steadily with the music (not pumping to near-flat), and the lyrics catch more real lines than the last test. **Broken:** recording fails to start, or no lyrics at all.

- [x] **0.9 Hear every clip; raw lyrics only grow.** The server sent only clips 1, 3, 6, 9… to Whisper, so about two-thirds of each song was never transcribed, and Claude rewrote the whole lyrics panel every third clip. Now: Whisper on every clip, each clip's words added as a new line at the bottom, and no Claude chart while recording (the raw take stays raw; cleanup is item 0.13). Song recognition (ACRCloud) keeps its old schedule (clip 1, then every 3rd) to save quota. Key, chord and BPM still update every clip from the audio.
  - *Test:* start a NEW recording, play 60 s of an English song with steady vocals. **Pass:** a new lyric line appears roughly every 10 s while singing continues; lines already shown never change or move; key/chord/BPM still update. **Broken:** gaps of 20 s+ with singing but no new line, earlier lines rewritten, or chords-over-words sections appearing during recording.
  - *Cost:* Whisper on every clip ≈ $0.36 per hour of recording; Claude no longer runs during recording.

- [x] **0.9a Everything fits in one window** (branch `feat/fit-one-window`, built on 0.9). Requested by the human with a screenshot: slimmer recording bar; song name and key/BPM move into the left panel above the lyrics; the guitar panel starts at the top and is compact enough to show the whole fretboard and legend.
  - *Test:* F5 on the computer, window maximised, open a recording with a key detected. **Pass:** without scrolling, the right panel shows everything from the current chord down to the legend; key/BPM sits above the lyrics on the left; the top bar is clearly slimmer. **Broken:** any part of the fretboard or legend is cut off, or the right panel moves while lyrics scroll.

- [ ] **0.9b A new recording starts a new song.** Today pressing Record again in an existing session keeps adding to that session's last song (the 0.9 test landed in a song with 1,002 clips from 3 hours of earlier recordings). The New song button still splits songs within one recording. *Rule approved 2026-12-18.* Also the first step of song memory: one recording = one take.
- [ ] **0.9c Key from the whole song, not one clip.** The key is worked out from each 10 s clip alone, so it jumps (last 20 clips of the 0.9 test: B, A#, Bm, D, Dm, F, Am). Accumulate across the song so the key settles. Chords per clip stay per clip.
- [ ] **Later: song memory, every listen improves the song** (phases M1-M4, design check first). See [docs/song-memory.md](./docs/song-memory.md).
- [ ] **0.8 Start session starts recording.** Tapping Start session on the home page opens the record screen already recording.
  - *Test:* tap Start session. **Pass:** the timer runs and the stop button shows without a second click.

- [ ] **0.10 Chord above the word, at the moment it changes.** Ask Whisper for word timings and compute a chord timeline from the same clip (librosa, every ~0.5 s); when the chord changes, put it above the word being sung at that moment. Raw, no AI guessing. A chord only shows once it has held about 1 s (no flicker). Chord detection from a full mix is rough: right most of the time on simple songs, wrong on busy ones. *Design approved 2026-12-18.*
- [ ] **0.11 Capture choice before recording.** Before each session: 10 s clips (most accurate words) or 5 s clips (words arrive faster). Remembered as the default in Settings.
- [ ] **0.12 Live chord/note in the browser.** Analyse the mic directly in the browser and show the current chord/note several times a second (no server wait). Adds a third choice to 0.11. *Design check before code.*
- [ ] **0.13 Review & clean up (after Stop).** Per song in a session: a Clean up button. Claude finds the sections from repeating chord + lyric patterns (verse/chorus/bridge/outro), fixes obvious word errors, and lists suggestions ("you were close to X — want it?") that the human accepts or rejects one by one; the raw take is always kept. *Design check before code.*

### 1. One recording mode + keyboard shortcuts
- [ ] Remove the Identify/AI Listen choice; always try song recognition when it's configured. Space = start/stop, N = new song, M = mark moment (marker stored; playback of markers comes with item 5).
  - *Test:* write before code.

### 2. Microphone picker (item 0.7, right after 0.6)
- [x] Settings screen with a microphone list (USB mic, webcam, audio interface); the choice is remembered and used for every recording.
  - *Test:* open Settings, pick the USB mic, start a recording, tap the mic and watch the waveform jump. **Pass:** the waveform reacts to the chosen mic, and the choice is still selected after F5.

### 3. Fretboard with character
- [ ] Real-neck look (wood, metal frets, pearl inlays, nut, thicker low strings), color by role, open strings (fret 0). Every note stays readable.
  - *Test:* write before code.

Items 8, 9, 4–7, 10, 11 are listed in ROADMAP.md and move here when they're next.

## Decisions

- 2026-12-17: The computer (browser at localhost:8081, or installed via Edge "Install as app") is the main screen; no Electron for now.
- 2026-12-17: On web, recorded clips are held in memory only; a tab refresh mid-recording can lose the last unsent clip. Accepted by the user.
- 2026-12-17: Two-panel layout approved and tagged as the known-good checkpoint.
- 2026-12-17: Workflow above adopted.
- 2026-12-17: Order 1–3, 8, 9, 4–7, 10, 11 (10 needs 6; 11 needs 4). Approved by the user ("ok, continue").
- 2026-12-17: Whisper phrase filter (was backlog B8) moved up to item 0.5, right after the language fix. Approved with the same "ok".
- 2026-12-18: Transcribe every clip (≈ $0.36/hour Whisper) approved. No Claude rewrite while recording: raw take stays raw; chart and suggestions come from an on-demand cleanup after Stop (0.13).
- 2026-12-18: 0.10 moved ahead of 0.8 and its design approved ("yes build 0.10 that way after 0.9 is verified").
- 2026-12-18: Re-structure button on the record screen hidden while recording (raw take stays raw); shows after Stop.
- 2026-12-18: A new recording always starts a new song (0.9b). Approved.
- 2026-12-18: Song memory vision agreed (docs/song-memory.md); starts after 0.9-0.13. Raw takes are never overwritten.
- 2026-12-18: Live lyrics from the browser's built-in speech recognition: not recommended (built for speech, poor over music, and Chrome sends audio to Google anyway). Browser-side analysis is used for chords/notes only (0.12).

## Verification results

| Item | Date | Result | Notes |
|---|---|---|---|
| 0.1 | 2026-12-17 | Verified (CI green + human OK of order) | PR #35 |
| 0.2 | 2026-12-17 | Verified (human) | Recorded from the browser; approved layout ("nearly perfect"). Merged PR #36 |
| 0.3 | 2026-12-17 | Verified (human: "0.3 verified") | PR #38 |
| 0.4 | 2026-12-17 | Verified (human: "0.4 verified"; 201 Whisper calls in log) | PR #39 |
| 0.5 | 2026-12-17 | Verified (human: no junk phrases; saved lyrics checked: real lines kept) | PR #41. Merged before reading bot comments (process slip); follow-ups in B9 |
| 0.6 | 2026-12-17 | Verified (human: "0.6 verified") | PR #42; two review fixes applied before merge, two comments declined with reasons |
| 0.9 | 2026-12-18 | Failed first live check | Test went into an old song whose stale chart hid the new raw lines (all 32 lines were saved). Fix: new lyrics retire an old chart. Re-test pending |
| 0.9 | 2026-12-19 | Verified (human: "0.9 verified"; saved data checked: 98 lyric lines from 105 clips, no chart made while recording) | PR #44. Bot findings already in B10-B12 |
| 0.9a | 2026-12-19 | Verified (human: "0.9a verified") | PR #45. Three small bot findings moved to B13 |
| 0.7 | 2026-12-18 | Verified (human: works; waveform now reacts to the real mic) | PR #43. Waveform was decorative; made it a real level meter for this check. 3 review fixes + README; 3 comments skipped (rare timing / cross-tab), 1 wrong (based on stale README) |
