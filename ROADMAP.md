# ChordCatch Roadmap

This roadmap is capability-based rather than date-based. Dates should be
assigned only after the audio-capture approach and deployment target are
chosen.

## Now — Stabilize and establish a reliable baseline

- Keep the working Expo app screens and avoid the destructive
  `reset-project` script.
- Use one package manager consistently (the project declares Yarn).
- Confirm local web preview, Expo Go, backend reachability, and environment
  setup from a clean checkout.
- Record known platform gaps: web recording, input selection, system audio,
  authentication, production hosting, and release signing.

## Next — Validate Windows system audio plus microphone capture

- Prove OS-level loopback capture from the active Windows playback endpoint
  while recording an explicitly selected microphone into independent tracks.
- Test YouTube, a different browser, a local audio file, and microphone speech
  simultaneously.
- Preserve both original tracks and synchronized timing; test independent and
  combined playback without mixing the source files together.
- Document platform and audio-endpoint limitations; do not treat browser
  tab-capture as equivalent to system-wide loopback.

## Then — Build the Windows desktop recording and settings experience

- Choose a Windows desktop shell or native capture helper based on the
  feasibility spike.
- Implement playback endpoint and microphone selection, optional mic capture,
  source meters, independent storage, shared timestamps, and the recording
  lifecycle.
- Replace the misleading Home settings shortcut with actual audio settings.
- Surface permission, network, upload, and analysis failures instead of
  silently presenting empty sessions.
- Validate transcription quality on system audio and microphone audio
  independently.

## After that — Finish the musician's session workflow

- Improve organization and editing of saved sessions.
- Add synchronized dual-track session playback, independent and combined
  listening, volume/mute/solo controls, and source comparison.
- Keep chart, chord/key/scale, tempo, and playback useful in saved sessions.
- Label estimates and chart-derived information clearly.
- Refine responsive layout and accessibility for desktop and phone.

## Optional — Non-destructive mixing and source-selectable analysis

- Let the user create a mix/export on demand from selected tracks and levels.
- Store each mix as a new derived asset with provenance; never overwrite or
  discard source tracks.
- Let the user analyze either original track or a selected mix.
- Keep auto-mixing off by default; combined playback is not a saved mix.

## Release candidate — Desktop app, optional web companion, and controlled deployment

- Package and test the Windows desktop app; optionally host an HTTPS PWA
  companion for viewing sessions. The PWA is not the system-audio capture
  component.
- Verify that source tracks, derived mixes, and analysis selections remain
  distinct and synchronized through export.
- Secure the API, database, clip storage, upload limits, CORS, and secrets.
- Decide retention/deletion policy and publish accurate privacy disclosures.
- Make unit/API tests self-contained and run them in CI.
- Test browser and native flows on real target devices; only then plan a public
  release or a signed Android build.

## Not scheduled yet

- Capture of protected or exclusive-mode audio that Windows does not expose
  through the selected loopback endpoint.
- Accounts, multi-user access, and cross-device sync.
- Public store release, paid plans, or production deployment.
