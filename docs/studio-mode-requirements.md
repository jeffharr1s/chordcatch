# Studio mode requirements

Carried over unchanged from the earlier PLAN.md (2026-12) so they are not lost. These apply to roadmap item 6 (Studio mode: two synchronized tracks).

## Confirmed audio requirements

1. Capture Windows playback audio and microphone audio simultaneously as two
   independent tracks.
2. Preserve both original tracks for the whole recording session.
3. Keep them synchronized during capture, playback, and export.
4. Support separate playback and combined playback, with independent volume,
   mute, and solo controls.
5. Let the user compare each source to judge recording quality.
6. Make mixing and combined-audio export optional.
7. Let the user analyze either original track or a combined mix.
8. Never overwrite, permanently merge, or discard an original track when
   creating a mix or export. A mix is a new, derived asset.
9. Do not mix automatically as a condition of recording. A combined playback
   preview is acceptable; the user controls which sources are mixed, analyzed,
   and exported.

“System audio” means audio rendered through the selected Windows playback
endpoint, regardless of which ordinary application produced it. Windows
loopback may not capture every protected or exclusive-mode audio path; MVP 1
must document real limitations rather than promise universal capture.

## Architecture requirements

- Record loopback and microphone sources independently; retain each original
  as an immutable source recording.
- Use a shared recording clock and preserve per-track timestamps, start
  offsets, duration, and format/sample-rate metadata so the tracks stay aligned.
- If drift or device changes occur, detect and handle them without silently
  replacing original media.
- Store each optional mix/export as a separate derived file with source-track
  references and mix settings. Never render over either original.
- Let analysis select system track, microphone track, or a user-created mix.
  Running analysis must not change the source recordings.
- The existing backend accepts a single clip file. Supporting dual tracks
  requires a track-aware API/data model; do not pretend the current endpoint
  already supports it.


## Staged approach (from the earlier plan)

### MVP 1 — Prove Windows loopback and microphone capture (recommended first)

Build a small, isolated Windows feasibility test before changing the current
app or choosing its desktop shell.

- Capture the selected Windows playback endpoint using an OS-level loopback
  API, independent of whether the sound comes from YouTube, another browser,
  or a local player.
- Capture an explicitly selected microphone at the same time.
- Save both source captures separately and record timing/format metadata.
- Test playback of each track and together; verify alignment at the beginning
  and end of a longer test.
- Document Windows version, endpoint changes, permissions, drift, and
  protected/exclusive-mode limitations.

**Done when:** a local proof captures YouTube, a different app, and microphone
speech simultaneously as two separate recordings; both can be played
independently and together while remaining synchronized.

### MVP 2 — Windows desktop recorder and audio settings

Turn the successful proof into a ChordCatch desktop recording flow. Choose
Electron, Tauri, or a native capture helper only after MVP 1 establishes the
working capture path.

- Add real Settings/Audio controls and replace the misleading Home settings
  shortcut.
- Let the user choose the playback endpoint and microphone, enable/disable
  microphone capture, and see separate source meters.
- Start/stop both tracks against one session clock and preserve independent
  source files and metadata.
- Show clear device, permission, recording, and failure states.
- Keep current mobile recording behavior separate unless a later milestone
  explicitly ports it.

**Done when:** a desktop session contains two independently stored, aligned
tracks from the selected playback endpoint and microphone.

### MVP 3 — Synchronized session track workspace

Make saved sessions usable for inspecting and comparing the source recordings.

- Show system and microphone tracks distinctly, with a shared timeline.
- Provide individual playback and combined playback.
- Provide independent volume, mute, and solo controls.
- Let the user compare sources without changing the saved originals.
- Keep chord/lyric charts and key/tempo estimates visible and clearly labeled
  as estimates.

**Done when:** the user can listen to either source or both, adjust each
source, and confirm synchronization throughout the recording.

### MVP 4 — Optional non-destructive mix, export, and analysis selection

- Allow the user to create a mix only when wanted and choose its source tracks
  and levels.
- Save the mix/export as a separate derived asset; preserve both originals.
- Allow analysis of system audio, microphone audio, or a selected mix.
- Record which source/derived asset was analyzed and keep analysis results
  associated with that choice.
- Test export/playback synchronization and never silently auto-mix or replace
  a source.

**Done when:** users can compare originals, optionally make/export a mix, and
choose an analysis source without altering either original recording.

