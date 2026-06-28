# ChordCatch — Product Requirements

## Vision
A mobile app that listens to any music around you and produces a chord-over-lyrics chart in real time. The user taps a single red record button; the app captures rolling audio chunks, identifies songs, transcribes lyrics, and progressively structures everything into clean Verse/Chorus sections.

## Modes (per session)
- **Identify**: ACRCloud audio fingerprinting → song title/artist/album → canonical chord progression.
- **AI Listen**: Whisper transcription only, Claude inferred chords. Works for any audio incl. unknown / live performances.

## Core flow
1. Home → choose mode → tap big record button → session created.
2. Record screen begins a rolling-chunk capture (15s clips) using `expo-audio`.
3. Each clip is uploaded to `POST /api/sessions/{id}/clip`. Backend:
   - Whisper transcribes the clip.
   - ACRCloud identifies (if mode=identify).
   - Boundary detection: if ACRCloud title changes vs the previous song → start a new song card. Otherwise append.
   - Claude Sonnet 4.5 outputs a structured chord chart (JSON sections + lines `{chords, lyrics}`).
   - Persists in MongoDB with `refinement_level` (0 raw → 1 identified → 2 final).
4. The UI re-renders each song card as updates stream in. User can tap "Re-structure" to force a final refinement.
5. Sessions screen lists every recording session; tapping opens its songs with monospace chord-over-lyric charts.

## Progressive refinement
- Level 0: raw stream (first clip, no song id yet).
- Level 1: song identified — Claude tightens chart using canonical knowledge.
- Level 2: final pass — Claude restructures into Intro/Verse/Chorus/Bridge/Outro, de-duplicates lines, polishes.

## Backend API (all `/api`)
- `POST /sessions` create session
- `GET /sessions` list sessions
- `GET /sessions/{id}` session + songs
- `DELETE /sessions/{id}` delete
- `POST /sessions/{id}/clip` multipart upload (`audio`, `mode`) → returns `ClipUploadResult`
- `GET /songs/{id}` single song
- `POST /songs/{id}/refine` bump refinement_level → 2

## Integrations
- ACRCloud (`identify-us-west-2.acrcloud.com`) — HMAC-SHA1 signed `/v1/identify`.
- Emergent Universal LLM Key — Whisper (`whisper-1`) + Claude (`claude-sonnet-4-5-20250929`) via `emergentintegrations`.

## Design
Dark studio vibe: obsidian background (#0A0A0A), neon red (#EF4444) record button with pulsing ring, amber (#F59E0B) chord accents, monospace chord/lyric typography. Waveform visualizer animates while recording.

## Platform support
Native iOS / Android only for recording (uses `expo-audio` + `requestRecordingPermissionsAsync`). Web preview shows a clear "open on phone" placeholder on the record screen.

## Not in MVP
- User accounts / auth
- Cloud sync between devices
- Audio playback of original recordings
- Export to PDF / ChordPro
