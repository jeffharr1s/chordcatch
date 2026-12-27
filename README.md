# ChordCatch

ChordCatch is a prototype for musicians who want to capture music and get a
song chart with lyrics, chords, key, and tempo. It has an Expo/React Native
client and a FastAPI backend.

## Current status

Recording works on mobile and in the browser on a computer. In the browser,
Settings lets you choose the microphone, and the mic records music without
phone-call processing (echo cancellation, noise suppression, auto gain).
There is no system-audio loopback, output selector, installable PWA, Windows
desktop capture app, or production release build yet.
See [PLAN.md](./PLAN.md) and [ROADMAP.md](./ROADMAP.md) before choosing the
next feature.

This is not yet a production-ready public service. The backend has no user
authentication, requires a MongoDB connection, and can send audio or
transcripts to configured external recognition/AI providers. Do not expose it
publicly until access control, privacy/retention, and deployment security are
addressed.

## What exists today

- **Identify mode:** records, transcribes the words, and asks ACRCloud which
  song it is.
- **AI Listen mode:** the same, without the song lookup.
- **Chord chart:** made by Claude when you press Re-structure after recording.
  Its chords come from the lyrics and title, not from the audio.
- **Music information:** estimates a key, current chord, and BPM. The UI shows
  chart-derived progression, a scale/fretboard view, and session details.
- **Sessions:** create, list, open, and delete recording sessions. Song detail
  includes captured-clip playback, chart restructuring, chart-image sharing,
  and setlist PDF export.

These are best-effort estimates, not guaranteed transcription or music theory
results. The app records in 10-second clips and uploads them to the backend; it is not a continuous low-latency audio analyzer.

## Recording upload recovery

The mobile app queues clips in recording order and continues recording while
uploads run. Before recording each clip, it saves the clip's ID, intended file
location and queue metadata. After a timeout or restart, the app checks the
backend's recorded outcome before retrying with the same ID. The backend must
support the clip upload protocol; deploy the updated backend before using
this client.

An uncertain server outcome is retained locally and blocks later uploads:
there is currently no automatic resolution for every failed server operation.
Do not clear app storage or delete the session while clips are pending. Keep
the app open and connected to allow retries; if the uncertainty persists, the
backend's database, logs and stored files need operator investigation. The
app currently keeps original and copied audio even after upload, so storage use
grows over time. Do not remove these files without backing them up first.

After an unexpected app shutdown, an interrupted recording is kept in the
queue. The app offers to upload it, but it may be incomplete or unplayable
because the operating system did not finish writing the audio. It is not sent
automatically. Keep app storage until the recording has been checked and backed
up. Leaving the recording screen stops and queues the current clip first.
If recording stops with an error, use **Recover recording** to make the
screen usable again; an unfinished clip is kept for the same explicit upload
decision. If saving a stopped clip fails, use **Retry saving** in the upload
banner; the clip remains queued ahead of later clips while the app is running.
If preserving an interrupted clip fails, use **Retry preserving** in the same
banner. Clip IDs are checked within their recording session.

## How audio works (and what does not work yet)

The recording screen uses `expo-audio` microphone recording on iOS/Android.
It does not let the user choose a microphone or speaker. A phone microphone
captures sound in the room; it cannot directly capture audio playing inside
another app. Headphones, distance, room acoustics, and operating-system
echo/noise processing can make playback difficult for a microphone to hear.

On web, the recording screen records the microphone chosen in Settings
(`getUserMedia`, with echo cancellation, noise suppression and auto gain
turned off so music isn't squashed). It cannot record a browser tab or
computer-wide audio.

The intended desktop workflow is broader than tab capture: capture the audio
being played through a selected Windows output device, regardless of which
app produced it, and optionally capture the microphone at the same time.
Windows provides system loopback capture for this kind of desktop workflow,
but ChordCatch does not implement it yet. This requires a Windows desktop
application or native capture component; neither the current Expo web preview
nor an installed PWA can record all other computer apps. A browser tab-capture
flow would only capture a user-selected tab and would not meet this goal.
See the Windows audio-capture MVPs in [PLAN.md](./PLAN.md).

The planned design keeps system and microphone audio as separate, synchronized
original tracks. Mixing is optional; a mix/export must be a new derived asset
and must never replace an original. The user will choose whether to play,
export, or analyze an individual track or a mix. Dual-track capture and these
controls are not implemented yet.

## Repository layout

```text
backend/
  server.py                 FastAPI API and audio-processing pipeline
  requirements.txt          Python runtime dependencies
  tests/                    Backend API tests
  uploads/                  Local captured clips (ignored by Git)
frontend/
  app/                      Expo Router screens and routes
  src/components/           Reusable UI
  src/lib/                  API client and music-theory helpers
  src/utils/storage/        Platform-specific local storage
  package.json              Expo scripts and dependencies
memory/PRD.md               Original product requirements
PLAN.md                     Proposed next MVP choices and acceptance criteria
ROADMAP.md                  Staged product direction
```

## Set up on Windows

You need Python 3.12, Node.js 22.13 or newer, MongoDB and ffmpeg. ffmpeg
reads the browser's recordings; without it, key, chord and BPM stay empty.

Run every block below from the repository folder.

### 1. Install the prerequisites

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-prerequisites.ps1
```

It installs only what is missing. In the MongoDB installer, select **Install
MongoD as a Service**. Skip this step if you already have all four, or if you
use a hosted MongoDB such as Atlas and install the other three yourself.
Open a new PowerShell window afterwards.

### 2. Set up and start the backend

```powershell
cd backend
Copy-Item .env.example .env
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Open `backend/.env` and add your keys. `MONGO_URL` and `DB_NAME` are required;
the example values work with a local MongoDB.

| Key | Without it |
| --- | --- |
| `OPENAI_API_KEY` | No lyrics |
| `ANTHROPIC_API_KEY` | Re-structure can't make a chord chart |
| `ACRCLOUD_*` (three values) | Songs aren't recognised by name |

You pay these services directly for what you use. Transcription with OpenAI
Whisper costs about $0.36 per hour of recording (checked December 2026).

Then start it, and leave the window open:

```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn server:app --host 127.0.0.1 --port 8001
```

### 3. Set up and start the app

In a second PowerShell window:

```powershell
cd frontend
corepack yarn install
Copy-Item .env.example .env
corepack yarn web
```

Open http://localhost:8081. Choose the microphone under Settings (the gear on
the home page).

## Use it from a phone

There is no login. While the backend listens on your network, anyone on it can
open or delete your sessions and spend your API credits. Only do this on a
network you trust.

1. Install Expo Go on the phone: https://expo.dev/go
2. Start the backend with `--host 0.0.0.0` instead of `--host 127.0.0.1`.
   Windows Firewall may ask to allow port 8001.
3. In `frontend/.env`, set `EXPO_PUBLIC_BACKEND_URL` to the computer's address
   on your network, for example `http://192.168.1.23:8001` (`ipconfig` shows it).
4. In `frontend`, run `corepack yarn start --lan` and scan the QR code. Phone
   and computer must be on the same network.

Expo Go must support this project's Expo SDK; otherwise a development build is
needed.

## Your data and keys

- Recordings are kept in `backend/uploads/` until you delete their session.
  Songs and lyrics are kept in your MongoDB database.
- Clips go to OpenAI for transcription and, in Identify mode, some go to
  ACRCloud. Re-structure sends the lyrics and title to Anthropic. A service
  whose key is not set gets nothing.
- Keep keys in `backend/.env` only. Anything starting with `EXPO_PUBLIC_` is
  visible to everyone who can open the app. Never commit a `.env` file.
- The backend accepts requests from any website (CORS). Restrict that, and add
  a login and cost limits, before putting it on the internet.

## API overview

The API is mounted under `/api`:

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/` | Health check |
| `GET` | `/api/clip-upload-capabilities` | Check upload protocol support |
| `POST` | `/api/sessions` | Create a session |
| `GET` | `/api/sessions` | List sessions |
| `GET` | `/api/sessions/{id}` | Get a session and its songs |
| `DELETE` | `/api/sessions/{id}` | Delete a session and its stored clips |
| `POST` | `/api/sessions/{id}/clip` | Upload and analyze an audio clip |
| `GET` | `/api/sessions/{id}/clips/{clip_id}/status` | Check an upload's persisted outcome |
| `GET` | `/api/songs/{id}` | Get a song |
| `POST` | `/api/songs/{id}/refine` | Generate a refined chart |
| `GET` | `/api/sessions/{id}/setlist.pdf` | Export a setlist PDF |

## Tests and verification

GitHub Actions runs all of these on every pull request. None of them needs
keys, a database or the internet.

```powershell
cd frontend
corepack yarn lint
npx tsc --noEmit
node --test (Get-ChildItem src -Recurse -Filter *.test.mjs).FullName
```

```powershell
cd backend
$env:MONGO_URL = "mongodb://127.0.0.1:27017"; $env:DB_NAME = "chordcatch_test"
.\.venv\Scripts\python.exe -m unittest tests.test_clip_upload_idempotency tests.test_whisper tests.test_phantom_phrases tests.test_every_clip tests.test_steady_key -v
```

They simulate failures. They don't replace a real recording test.
`test_chordcatch.py` and `test_iteration3_bpm_pdf.py` are older tests that call
an old hosted preview server; don't run them.

## Dependency updates

Dependabot checks frontend npm and backend Python dependencies weekly and
opens update pull requests. Updates are not auto-merged: review compatibility
and run the relevant checks, especially when updating coordinated frameworks
such as Expo/React Native or FastAPI/Starlette.

## Before publishing to GitHub

- Review `git status` and inspect the complete diff; retain only intended
  changes.
- Keep `.env`, keys, tokens, private data, and `backend/uploads/` out of Git.
- Decide on a repository license before accepting outside contributions.
- Do not publish a public backend until authentication, access control,
  CORS, storage, privacy, and cost limits are addressed.
