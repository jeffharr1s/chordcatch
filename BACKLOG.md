# Backlog

Ideas that aren't scheduled yet. Each has a purpose and a one-line done criterion.
Ordered safest and smallest first. Scheduled work lives in [ROADMAP.md](./ROADMAP.md).

| # | Idea | Purpose | Done when |
|---|---|---|---|
| B1 | Reject invalid chord names from Claude (e.g. "Tm") | Charts never show chords that don't exist | A chart containing "Tm" is cleaned before display; unit test covers it |
| B2 | Sessions list: music-note icon looks like a play button but isn't | Avoid a misleading control | The icon is clearly decorative, or it opens playback |
| B3 | Setlist PDF export on web | Export currently relies on phone file storage | Clicking export in the browser downloads the PDF |
| B4 | Triad shapes and CAGED positions on the fretboard (basic chord shapes come first, in P5) | Learn chord shapes all over the neck | Picking a chord shows its triad shapes by string set |
| B5 | Fretboard color schemes | Personal preference | A setting switches between at least two schemes |
| B7 | Settings page: microphone, lyrics language, listening focus, keyboard shortcuts | Choose options once instead of guessing each time | A Settings screen saves these choices and the recorder uses them |
| B9 | Tighten the invented-phrase filter (review findings on PR #41) | Fewer junk lines and no real lyric lost next to junk | "Don't forget to subscribe", "Music Outro" and lone music-note lines are dropped; "ご視聴ありがとうございました Let it be" keeps "Let it be"; unit tests cover both |
| B10 | Retry a clip when Whisper fails (PR #44 review) | A network or API error today saves the clip with no lyrics, silently | A failed transcription marks the clip for retry instead of completed; unit test covers it |
| B11 | Usage cap before the backend is ever public (PR #44 review) | Anyone who can reach the server could run up the OpenAI bill | Uploads need a key or a per-day minute limit; only needed if the server leaves your home network |
| B12 | Overlapping saves (PR #44 review) | Two tabs recording into one session, or Re-structure tapped before the last clip lands, can hide or drop a lyric line | Lyric append is one atomic database update; Re-structure ignores its result if lyrics changed meanwhile |
| B13 | Small layout leftovers (PR #45 review) | The slimmer layout made phone buttons small and changed the phone legend; resizing past the two-panel width resets the neck view | Record and back buttons have a 44px tap area; the phone legend stacks vertically again; Scale/Chord and Notes/Intervals choices survive a resize |
| B14 | Instrument separation trial | Find out if a free local tool (Demucs) can split vocals, bass, drums and the rest well enough to help practice and chord detection | 3 of your songs are split on this PC, with quality and time per song written down; no app work yet |
| B15 | Export chords to MIDI/MusicXML | Use the detected chords in other music software | An exported chords-only file opens in one other program with the chords at the right times; needs P2 |
| B16 | Recording start edge cases (PR #47 review) | Two browser tabs recording into one session can interleave their first clips or give two songs the same position; a recording that fails to start can leave an empty capture that later becomes an empty song | The server gives each song a unique position and decides the song boundary in one atomic step; an unstarted capture is discarded when `record()` fails; unit tests cover both. Related to B12 |
| B17 | Key total edge cases (PR #48 review) | Two clips of one song processed at the same moment can overwrite each other's contribution to the running key total (same cause as B16: two tabs recording into one session); a short final clip counts as much as a full 10 s clip | Each clip's chroma is added to the stored total in one atomic database step, weighted by clip length; a test sends two clips at once and both are counted |
| B18 | Upload records fill the free database | Each clip's retry record stores a full copy of the song so far, so a long recording grows roughly with the square of its length: a 3-hour test filled the free 512 MB Atlas cluster on 2026-12-21 and blocked all writes | A retry record holds only a small done marker and the answer is rebuilt from the song, with an expiry as a safety net; a test with 200 clips keeps `clip_uploads` under a few hundred KB |
| B19 | Clips for a deleted session retry forever | A clip whose session no longer exists gets `404 Session not found` and the app keeps retrying it (seen 2026-12-22 after the database was cleared), flooding the log | The app drops a clip on a 404 for its session and says so once; a unit test in `clip-queue.test.mjs` covers it |
| B21 | Pop a panel out into its own window (asked 2026-12-27) | Chords on one monitor, lyrics on the other | A Pop out button opens the lyrics in a second window that follows the same song live; needs B20 |
| B22 | Highlight the playing positions on the neck (asked 2026-12-27) | See where to put your hand without reading every note | Frets where the scale falls on the low E string (3, 5, 8, 10, 12 in Am) get a soft background that moves with the key; root, 3rd and 5th stand out from the other notes |
| B23 | Song structure from the chord pattern (asked 2026-12-27) | Split lyrics into sections when a 1-4-5 pattern repeats | Trial on 3 real songs shows the sections land in the right places; needs 0.10 |
| B6 | Open dependency update PRs (Dependabot #3–#34) and stale PR #6 | Keep dependencies current | Each is merged or closed with a reason |
