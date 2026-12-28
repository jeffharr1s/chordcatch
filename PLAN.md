# ChordCatch Plan

Living document. Update it as work happens so a new session can resume cold.
Roadmap order: [ROADMAP.md](./ROADMAP.md). Ideas not yet scheduled: [BACKLOG.md](./BACKLOG.md).

## Goal

A play-along tool on a computer: while a song plays, show everything a
guitarist needs to play it: lyrics with chords above them on the left, and on the
right the current/next chord, key, tempo, progression, scales and a full
fretboard. Phone support stays, but the computer is the main screen.

## Workflow (applies to every item)

Changed 2026-12-27: `main` always has everything, and the human tests `main`.

1. Start from the latest `main`. One active ChordCatch session at a time.
2. One small item per branch and PR. Write the **how to test it** note before the code.
3. Make the smallest change that meets the goal.
4. Merge when CI is green and any safe live checks pass, then confirm the PR shows as merged.
5. The human tests `main` and marks items verified or broken. Broken: fix or undo that piece first.
6. End every session by updating **Current status** below. Work is saved to GitHub whether or not it works: finished work through a PR, unfinished work on its own branch. [scripts/sync-work.ps1](./scripts/sync-work.ps1) does the saving; see [docs/autosave.md](./docs/autosave.md).

Never report something as tested, merged or saved unless it was. New ideas go
to BACKLOG.md, not into the current item.

## Known-good checkpoint

Tag `checkpoint-2026-12-17-good`: desktop recording plus the two-panel song
view (lyrics left, guitar info pinned right). The user approved this layout on
2026-12-17. "Go back to where it was good" means this tag.

## Current status

2026-12-27: test recordings erased from GitHub history (old pull-request copies need GitHub Support). Re-structure needs credit on the Anthropic API account. Merged: chord numbers and colors; resizable panels (B20); neck highlights (B22); finger positions (P5).

**Waiting on:** the human's check of `main` (panels, chord numbers, neck highlights, finger positions, 0.12 live chord, lyrics service picker, delete, Re-structure).

**Next:** the pop-out window (B21), then 0.10 and P1.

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

- [x] **0.9b A new recording starts a new song.** Today pressing Record again in an existing session keeps adding to that session's last song (the 0.9 test landed in a song with 1,002 clips from 3 hours of earlier recordings). The New song button still splits songs within one recording. *Rule approved 2026-12-18.* Also the first step of song memory: one recording = one take.
  - *Test:* in one session, record about 25 s, Stop, then Record again for about 25 s. **Pass:** the second recording appears as its own song below the first, and the first song's lyrics and clip count don't change after that. **Broken:** the second recording's words land in the first song, or one recording splits into several songs without you pressing New song.
- [x] **0.9c Key from the whole song, not one clip.** The key is worked out from each 10 s clip alone, so it jumps (last 20 clips of the 0.9 test: B, A#, Bm, D, Dm, F, Am). Accumulate across the song so the key settles. Chords per clip stay per clip.
  - *Test:* record 2-3 minutes of a song whose key you know. **Pass:** the key may change in the first 30 s or so, then stays put, and it's the right key or its relative (e.g. C and Am). **Broken:** it keeps jumping after the first minute.
  - *How:* each clip adds its 12-note profile to a running total kept with the song; the key is worked out from that total, and a new key must beat the current one by a small margin (so C / Am can't flip back and forth). *Checked on the 105 real clips from the 0.9 test:* the old per-clip key changed 66 times (A#m, A#, Bm, B, Gm); the new one settled on Bm after 4 clips and changed once. Needs a backend restart to test.
- [x] **0.9d Circle of fifths.** Requested and design approved 2026-12-19 (moved up from roadmap item 8). Built as a "Circle of fifths" view next to Scale and Chord tones, in place of the fretboard (the design said popup); the lyrics stay visible. Outer ring: major keys; inner ring: relative minors. Comes after 0.9c, because the wheel follows the key and a jumping key would spin it at random.
  - **Auto:** the wheel turns to put the song's key at the top (Am at the top for a song in A minor) and mostly stays still; the chord playing now lights up and moves around it.
  - **Manual:** dragging the wheel or clicking a key switches to manual and it stays there. Clicking the centre goes back to auto.
  - Under the wheel: the notes and the numbered chords (I, ii, iii, IV…) of the key at the top. The neck keeps following the song, even in manual.
  - No new dependency and no AI calls.
  - *Test:* open it on a song with a key, then while recording. **Pass:** the song's key is at the top and the current chord lights up and moves; dragging or clicking a key turns the wheel and changes the notes and chords; it stays put in manual while the song goes on; clicking the centre returns to the song's key. **Broken:** wrong notes (A major must be A B C# D E F# G#), the wheel moves by itself in manual, or it can't be closed.
- [ ] **Later: song memory, every listen improves the song** (phases M1-M4, design check first). See [docs/song-memory.md](./docs/song-memory.md).
- [ ] **0.8 Start session starts recording.** Tapping Start session on the home page opens the record screen already recording.
  - *Test:* tap Start session. **Pass:** the timer runs and the stop button shows without a second click.

- [ ] **0.10 Chord above the word, at the moment it changes.** Ask Whisper for word timings and compute a chord timeline from the same clip (librosa, every ~0.5 s); when the chord changes, put it above the word being sung at that moment. Raw, no AI guessing. A chord only shows once it has held about 1 s (no flicker). Chord detection from a full mix is rough: right most of the time on simple songs, wrong on busy ones. *Design approved 2026-12-18.*
  - *Added 2026-12-19:* the chord detection accepts audio of any length and returns `[{start, end, chord}]` in seconds, so P1 can reuse it on a whole song.
- [ ] **0.11 Capture choice before recording.** Before each session: 10 s clips (most accurate words) or 5 s clips (words arrive faster). Remembered as the default in Settings.
- [ ] **0.12 Live chord in the browser.** The browser reads the mic directly and shows the current chord about half a second after it changes, with the chords heard so far until there is a chart. Major and minor chords only; busy songs will be rougher. Falls back to the chord from each clip if the mic can't be opened twice. *Approved and built 2026-12-27; waiting for a check with a real guitar and a real song.*
  - *Test:* on a computer, start AI Listen and strum Am, F, C, G slowly. **Pass:** CURRENT · LIVE follows each change in under a second, CHORDS HEARD lists them, lyrics still arrive. **Broken:** the chord flickers, stays wrong on clean strums, or recording stops.
- [ ] **0.13 Review & clean up (after Stop).** Per song in a session: a Clean up button. Claude finds the sections from repeating chord + lyric patterns (verse/chorus/bridge/outro), fixes obvious word errors, and lists suggestions ("you were close to X — want it?") that the human accepts or rejects one by one; the raw take is always kept. *Design check before code.*

### Practice player (P1-P6)

Open a song file you own, see its chords move in time with the music, see where
to put your fingers, slow it down at the same pitch, and loop the hard part.
Approved 2026-12-19. Starts after 0.9b, 0.9c and 0.10. P1-P5 are for the
computer browser only and add no API cost beyond one Whisper pass per imported
song (about $0.02-0.03 for 4 minutes).

**Before P2:** run 0.10's chord detection on 3 songs whose chords the human
knows. If results are poor, improve detection before building more on top.

- [ ] **P1 Open a song file.** Home gets an "Open a song file" button (MP3, M4A, WAV; 60 MB limit; the browser's own file picker). `POST /api/songs/import` creates a session with one song, saves the file under `uploads/<song_id>/` and returns at once with status `analyzing`. A worker thread then finds BPM, whole-song key (0.9c), timed chords and timed words (0.10). New practice screen with play/pause and a seek bar, in the two-panel layout.
  - `SongOut` and the `Song` type gain `audio_url`, `analysis_status` and `chord_timeline`; old songs get safe defaults.
  - Failed analysis shows a message and Try again; analysis cut off by a server restart is marked failed.
  - Whisper takes 25 MB at most, so bigger files are shrunk with ffmpeg first.
  - Starlette 0.37.2 can't serve part of a file, which breaks seeking in Chrome, so the app loads the whole file into the browser first.
  - *Test:* open an MP3 you own. **Pass:** it plays, clicking mid-song jumps there, and key, BPM and lyrics appear. **Broken:** seeking returns to the start, or analysis never ends.
- [ ] **P2 Chord timeline that follows the song.** A strip of chord blocks sized by duration; the current one is lit; clicking one jumps there. Current, Next and the neck follow the playhead (position updates every 50 ms). `ChordInsights` gets an optional `nextChord` prop, because its own "next" uses the first matching chord in the chart. Logic in `frontend/src/lib/practice.ts` with unit tests.
  - *Test:* play a simple song you know. **Pass:** blocks change with the music, Current matches the lit block, and chord tones on the neck follow. **Broken:** highlight clearly early or late, or stuck after a jump. An occasional wrong chord is a known limit, not a failure.
- [ ] **P3 Slow down without changing pitch.** 50, 60, 70, 80, 90, 100% buttons, using the player's `setPlaybackRate(rate, "high")` (`"high"` keeps the pitch on web).
  - *Test:* play at 70% with your guitar in tune. **Pass:** slower, same pitch, timeline still in step. **Broken:** pitch drops or chords drift.
- [ ] **P4 Loop a section.** Set A, Set B, "loop this chord change" (current and next block) and Clear; the loop is shaded on the timeline and works at any speed. Not saved in this version.
  - *Test:* loop a two-chord change at 60% for a minute. **Pass:** repeats reliably with no drift. **Broken:** runs past B or stops. A tiny gap at the repeat is acceptable.
- [ ] **P5 Where to put your fingers.** (Built 2026-12-27 as a chord box in a Fingers view; waiting on the human's test.) A third neck view, Chord shape: string, fret and finger number, with muted and open strings (adds fret 0 to the neck). One common open shape where there is one, plus E-shape and A-shape barre chords, major and minor; others say "no shape yet". Tests check every shape against `chordTones()`.
  - *Test:* step through G, C, D, Em, Bm. **Pass:** each shape is playable and sounds right. **Broken:** a wrong note or an impossible shape.
- [ ] **P6 Mic recordings in the same player.** Record the whole take continuously alongside the 10-second clips, upload it at Stop and run it through P1's analysis. Delivers most of roadmap item 5. *Design check before code:* several songs in one recording, very long takes, tab closed before upload. Its pass/fail live check is written at that design check and must cover a failed upload (the take must not be lost silently).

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
- 2026-12-19: Practice player approved (P1-P6), after 0.9b, 0.9c and 0.10 and before 0.8 and 0.11-0.13. Practice audio comes from song files first, then mic recordings.
- 2026-12-19: Circle of fifths popup approved as 0.9d, right after 0.9c. In auto it follows the key, not the chord, so each chord can be seen in relation to the key.
- 2026-12-19: Not recommended for now: automatic guitar tabs, ear training, learning dashboard (reasons in ROADMAP.md).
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
| 0.9b | 2026-12-19 | Verified (human: "0.9b verified") | PR #47. Browser check with a fake mic: before the fix both recordings went into one song, after it they make two. Three Sourcery findings (two browser tabs recording at once; a failed start can leave an empty song) moved to B16 |
| 0.9c | 2026-12-20 | Verified (human: key stayed steady in a live browser recording) | PR #48. Review fixes: clips with NaN notes are skipped; test now checks every clip reaches the total. Two review findings moved to B17, two declined (old songs are not continued since 0.9b; rollback is theoretical). Offline check on the 105 clips from the 0.9 test: old key changed 66 times, new one settled on Bm after 4 clips and changed once |
| 0.9d | 2026-12-28 | Verified (human: "passes") | PR #49. Touch dragging on a phone not tested |
| 0.7 | 2026-12-18 | Verified (human: works; waveform now reacts to the real mic) | PR #43. Waveform was decorative; made it a real level meter for this check. 3 review fixes + README; 3 comments skipped (rare timing / cross-tab), 1 wrong (based on stale README) |
