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

- **Identify mode:** records audio on a supported mobile device, asks ACRCloud
  to identify recognized songs, and requests a transcript and chord chart.
- **AI Listen mode:** requests a transcript and generated chart without
  identifying the recording through ACRCloud.
- **Music information:** estimates a key, current chord, and BPM. The UI shows
  chart-derived progression, a scale/fretboard view, and session details.
- **Sessions:** create, list, open, and delete recording sessions. Song detail
  includes captured-clip playback, chart restructuring, chart-image sharing,
  and setlist PDF export.

These are best-effort estimates, not guaranteed transcription or music theory
results. The app records rolling 10-second chunks on mobile and uploads them
to the backend; it is not a continuous low-latency audio analyzer.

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

## Run the web UI preview

Use Windows PowerShell:

```powershell
cd D:\dev\claude-code\chordcatch\frontend
corepack yarn install
Copy-Item .env.example .env
```

Set `EXPO_PUBLIC_BACKEND_URL` in `frontend/.env` to the backend base URL
without `/api`. For a browser on the same computer, use
`http://127.0.0.1:8001`. Then run:

```powershell
corepack yarn web
```

Recording works in the browser; choose the microphone under Settings (gear on
the home page). The home and session screens require the backend to load or
create sessions.

## Run on a phone with Expo Go

On Windows, you can install the computer prerequisites with:

```powershell
cd D:\dev\claude-code\chordcatch
powershell -ExecutionPolicy Bypass -File .\scripts\install-prerequisites.ps1
```

Follow the installer and agreement prompts. In the MongoDB installer, select
**Install MongoD as a Service**. Install Expo Go separately on your phone at
https://expo.dev/go. The script does not configure the app or provider keys.

1. Make sure the backend is running and reachable from the phone.
2. Set `EXPO_PUBLIC_BACKEND_URL` in `frontend/.env` to the computer's LAN IP,
   for example `http://192.168.1.23:8001` (use your actual IP, not this
   example and not `localhost`).
3. Start Expo:

   ```powershell
   cd D:\dev\claude-code\chordcatch\frontend
   corepack yarn start --lan
   ```

4. Keep the phone and computer on the same local network, open Expo Go, and
   scan the QR code. Allow microphone access when prompted.

The phone and computer must have network access to the backend. A local
firewall may need to allow port 8001. Expo Go compatibility depends on its
supported Expo SDK; a development build may be needed for native-module
testing.

## Run the backend locally

The backend reads `backend/.env`. Copy `backend/.env.example` to `.env` and set
at least `MONGO_URL` and `DB_NAME`; MongoDB must be available at that URL.
Provider credentials are optional in the code, but transcription, song
identification, and chart generation need their respective services and
credentials.

```powershell
cd D:\dev\claude-code\chordcatch\backend
Copy-Item .env.example .env
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn server:app --reload --host 0.0.0.0 --port 8001
```

Do not commit either `.env` file. Keep provider secrets in the backend only;
anything prefixed `EXPO_PUBLIC_` is included in the frontend bundle and is
public. The backend currently permits all CORS origins, which must be
restricted before public deployment.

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

Frontend checks:

```powershell
cd D:\dev\claude-code\chordcatch\frontend
corepack yarn lint
npx tsc --noEmit
```

The music-theory helper tests can be run with Node 22:

```powershell
node --experimental-strip-types --experimental-default-type=module --test src/lib/music-theory.test.mjs
```

The upload queue and backend idempotency regressions can be run with:

```powershell
node --experimental-strip-types --experimental-default-type=module --test src/lib/clip-queue.test.mjs src/lib/api-upload.test.mjs
cd ..\backend
.\.venv\Scripts\python.exe -m unittest discover -s tests -p test_clip_upload_idempotency.py -v
```

These are simulated failure tests, not a substitute for testing recording,
network interruptions and app restarts on a phone with a real MongoDB server.

The existing backend tests use an external preview service by default and
expect a Linux sample-audio path (`/tmp/audio/sample.mp3`). They are not yet a
self-contained GitHub Actions test suite. Do not assume they are local or
offline tests.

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
