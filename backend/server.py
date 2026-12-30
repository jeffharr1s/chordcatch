"""
ChordCatch backend.

Pipeline per uploaded audio clip:
  1. Whisper (via Emergent LLM key) -> lyric transcript
  2. ACRCloud (if mode=='identify')  -> song metadata (title/artist/album)
  3. Boundary detection: if recognised title differs from the last song
     in the session, OR there is no prior song, start a NEW song.
     Otherwise append the new transcript to the in-progress song.
  4. Claude Sonnet 4.5 (via Emergent LLM key) -> structured chord-over-lyric chart
     The chart is JSON: [{section, lines:[{chords, lyrics}]}].
     refinement_level: 0 = raw stream, 1 = identified, 2 = restructured.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import os
import re
import shutil
import tempfile
import threading
import time
import uuid
import wave
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx
from dotenv import load_dotenv
from fastapi import APIRouter, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.staticfiles import StaticFiles
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel
from pymongo.errors import DuplicateKeyError
from starlette.middleware.cors import CORSMiddleware

from openai import AsyncOpenAI
from anthropic import APIStatusError, AsyncAnthropic

# Heavy local deps — imported lazily inside helper functions to keep cold start fast.
# librosa  -> BPM detection
# reportlab -> setlist PDF export


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

UPLOAD_DIR = ROOT_DIR / "uploads"
UPLOAD_DIR.mkdir(exist_ok=True)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger("chordcatch")

# ---------- config ----------
MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]
ACR_HOST = os.environ.get("ACRCLOUD_HOST", "")
ACR_KEY = os.environ.get("ACRCLOUD_ACCESS_KEY", "")
ACR_SECRET = os.environ.get("ACRCLOUD_ACCESS_SECRET", "")
OPENAI_API_KEY = os.environ.get("OPENAI_API_KEY", "")
GROQ_API_KEY = os.environ.get("GROQ_API_KEY", "")
ANTHROPIC_API_KEY = os.environ.get("ANTHROPIC_API_KEY", "")

client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]

app = FastAPI(title="ChordCatch API")
api_router = APIRouter(prefix="/api")


# ---------- Pydantic models ----------
class SessionCreate(BaseModel):
    name: Optional[str] = None


class SessionOut(BaseModel):
    id: str
    name: str
    created_at: str
    song_count: int = 0


class ChordLyricLine(BaseModel):
    chords: str
    lyrics: str


class ChordSection(BaseModel):
    section: str
    lines: List[ChordLyricLine]


class SongOut(BaseModel):
    id: str
    session_id: str
    order: int
    title: Optional[str] = None
    artist: Optional[str] = None
    album: Optional[str] = None
    identified: bool = False
    raw_lyrics: str = ""
    chart: List[ChordSection] = []
    key_guess: Optional[str] = None
    current_chord: Optional[str] = None
    bpm: Optional[int] = None
    refinement_level: int = 0
    clip_count: int = 0
    clip_urls: List[str] = []
    can_undo: bool = False
    created_at: str
    updated_at: str


class ClipUploadResult(BaseModel):
    session_id: str
    song: SongOut
    new_song_started: bool
    transcript_added: str


class ClipUploadStatus(BaseModel):
    status: str
    result: Optional[ClipUploadResult] = None


# ---------- helpers ----------
def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def public_song(doc: Dict[str, Any]) -> SongOut:
    clips: List[str] = doc.get("clips", []) or []
    song_id = doc["id"]
    clip_urls = [f"/api/uploads/{song_id}/{name}" for name in clips]
    return SongOut(
        id=doc["id"],
        session_id=doc["session_id"],
        order=doc.get("order", 0),
        title=doc.get("title"),
        artist=doc.get("artist"),
        album=doc.get("album"),
        identified=doc.get("identified", False),
        raw_lyrics=doc.get("raw_lyrics", ""),
        chart=doc.get("chart", []),
        key_guess=doc.get("key_guess"),
        current_chord=doc.get("current_chord"),
        bpm=doc.get("bpm"),
        refinement_level=doc.get("refinement_level", 0),
        clip_count=doc.get("clip_count", 0),
        clip_urls=clip_urls,
        can_undo=bool(doc.get("before_restructure")),
        created_at=doc.get("created_at", ""),
        updated_at=doc.get("updated_at", ""),
    )


# ---------- ACRCloud ----------
def acrcloud_identify(file_path: str) -> Optional[Dict[str, Any]]:
    """Return the first identified track's dict or None if nothing recognised."""
    if not (ACR_HOST and ACR_KEY and ACR_SECRET):
        return None

    http_method = "POST"
    http_uri = "/v1/identify"
    data_type = "audio"
    signature_version = "1"
    timestamp = int(time.time())

    string_to_sign = "\n".join(
        [http_method, http_uri, ACR_KEY, data_type, signature_version, str(timestamp)]
    )
    digest = hmac.new(
        ACR_SECRET.encode("ascii"),
        string_to_sign.encode("ascii"),
        hashlib.sha1,
    ).digest()
    signature = base64.b64encode(digest).decode("ascii")

    sample_bytes = os.path.getsize(file_path)
    with open(file_path, "rb") as fh:
        files = {"sample": (os.path.basename(file_path), fh, "audio/mpeg")}
        data = {
            "access_key": ACR_KEY,
            "sample_bytes": str(sample_bytes),
            "timestamp": str(timestamp),
            "signature": signature,
            "data_type": data_type,
            "signature_version": signature_version,
        }
        url = f"https://{ACR_HOST}{http_uri}"
        try:
            with httpx.Client(timeout=20.0) as hc:
                resp = hc.post(url, files=files, data=data)
                resp.raise_for_status()
                payload = resp.json()
        except Exception as e:  # noqa: BLE001
            logger.warning("ACRCloud call failed: %s", e)
            return None

    status = payload.get("status", {})
    if status.get("code") != 0:
        logger.info("ACRCloud no match: %s", status.get("msg"))
        return None
    tracks = payload.get("metadata", {}).get("music", [])
    if not tracks:
        return None
    t = tracks[0]
    artists = t.get("artists", [{}])
    return {
        "title": t.get("title"),
        "artist": artists[0].get("name") if artists else None,
        "album": (t.get("album") or {}).get("name"),
        "isrc": (t.get("external_ids") or {}).get("isrc"),
        "genres": [g.get("name") for g in (t.get("genres") or []) if g.get("name")],
        "release_date": t.get("release_date"),
    }


# ---------- Whisper ----------
# On music or silence Whisper "hears" text from the video captions it was
# trained on. Any sentence matching one of these is dropped. Add new ones
# here as they show up in recordings.
PHANTOM_PHRASES = re.compile(
    r"|".join([
        r"\bthanks? (you )?((all|everyone|guys) )?((so|very) much )?for (watching|listening)\b",
        r"\blike,? (and )?subscribe\b",
        r"\bshare,? and subscribe\b",
        r"\bsubscribe to (my|our|the) channel\b",
        r"\bif you find (this|the) video useful\b",
        r"\bsee you (in the )?next (video|time)\b",
        r"\bskip translation\b",
        r"\bback to this video\b",
        r"\bsubtitles? by\b",
        r"\btranscri(bed|ption) by\b",
        r"\bamara\.org\b",
    ]),
    re.IGNORECASE,
)
# Japanese, Chinese and Korean letters: never real lyrics now that Whisper
# is told the audio is English, so they are always invented.
CJK_CHARS = re.compile(r"[\u1100-\u11ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]")


def strip_phantom_phrases(text: str) -> str:
    """Remove sentences Whisper invented rather than heard."""
    sentences = re.split(r"(?<=[.!?\u3002\uff01\uff1f])\s+", text.strip())
    kept = [
        s for s in sentences
        if s and not PHANTOM_PHRASES.search(s) and not CJK_CHARS.search(s)
    ]
    return " ".join(kept)


# Services that can turn a clip into lyrics, best value first: the first one
# with a key is used until the user picks another in Settings. Costs are rough
# US dollars per hour of recording, shown for reference (checked 2026-12-24).
class Transcriber(BaseModel):
    id: str
    provider: str
    label: str
    model: str
    cost_per_hour: float


TRANSCRIBERS = [
    Transcriber(id="groq-turbo", provider="groq", label="Groq: Whisper Large v3 Turbo",
                model="whisper-large-v3-turbo", cost_per_hour=0.04),
    Transcriber(id="groq-large", provider="groq", label="Groq: Whisper Large v3",
                model="whisper-large-v3", cost_per_hour=0.11),
    Transcriber(id="openai-mini", provider="openai", label="OpenAI: GPT-4o mini Transcribe",
                model="gpt-4o-mini-transcribe", cost_per_hour=0.18),
    Transcriber(id="openai-whisper", provider="openai", label="OpenAI: Whisper",
                model="whisper-1", cost_per_hour=0.36),
]


def transcriber_key(option: Transcriber) -> str:
    return GROQ_API_KEY if option.provider == "groq" else OPENAI_API_KEY


async def current_transcriber() -> Optional[Transcriber]:
    """The user's choice if its key is set, else the first option with a key."""
    usable = [t for t in TRANSCRIBERS if transcriber_key(t)]
    saved = await db.settings.find_one({"_id": "app"}) or {}
    chosen = [t for t in usable if t.id == saved.get("transcriber")]
    return next(iter(chosen + usable), None)


async def whisper_transcribe(file_path: str) -> str:
    try:
        option = await current_transcriber()
        if option is None:
            return ""
        # Groq accepts the same requests as OpenAI, at its own address.
        oai = AsyncOpenAI(
            api_key=transcriber_key(option),
            base_url="https://api.groq.com/openai/v1" if option.provider == "groq" else None,
        )
        with open(file_path, "rb") as fh:
            result = await oai.audio.transcriptions.create(
                file=fh,
                model=option.model,
                response_format="json",
                # Without this Whisper guesses the language per clip and
                # sometimes writes music as Korean/Japanese text.
                language="en",
            )
        return strip_phantom_phrases(getattr(result, "text", None) or "")
    except Exception as e:  # noqa: BLE001
        logger.warning("Whisper transcription failed: %s", e)
        return ""


# ---------- BPM detection (librosa) ----------
def detect_bpm(file_path: str) -> Optional[int]:
    """Return a rounded integer BPM for the clip, or None on failure.

    Uses librosa's beat tracker on the first ~20 seconds of the audio
    at 22.05kHz mono — fast enough to run inline with the upload pipeline.
    """
    try:
        import librosa  # heavy; imported lazily

        y, sr = librosa.load(file_path, sr=22050, mono=True, duration=20.0)
        if y.size == 0:
            return None
        tempo, _ = librosa.beat.beat_track(y=y, sr=sr)
        # librosa may return a 0-d ndarray or a python float depending on version
        if hasattr(tempo, "__len__"):
            tempo_val = float(tempo[0])
        else:
            tempo_val = float(tempo)
        if tempo_val <= 0 or tempo_val > 240:
            return None
        return int(round(tempo_val))
    except Exception as e:  # noqa: BLE001
        logger.warning("BPM detection failed: %r", e)
        return None


# ---------- Harmony: key + current chord (librosa chroma) ----------
# Tonal weight profiles for a major and a (natural) minor key, tonic-first.
# A clip's chroma (which of the 12 notes it holds) gives its "current" chord:
# the tail of the clip is matched to the nearest triad, so it tracks the
# progression. The KEY is not decided per clip (10 s is too little and it
# jumped between B, A#, Bm, D, ...): each clip's chroma is added to a running
# total for the song, and the key is Krumhansl-Schmuckler on that total.
_MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
_MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]
_PITCHES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
# A new key must beat the current one by this much to replace it, so a song
# that sits between a major key and its relative minor (C / Am) stays put.
KEY_SWITCH_MARGIN = 0.03


def _corr(a: Any, b: Any) -> float:
    import numpy as np

    a = a - a.mean()
    b = b - b.mean()
    denom = float(np.sqrt((a * a).sum() * (b * b).sum()))
    return float((a * b).sum() / denom) if denom else 0.0


def key_scores(chroma: List[float]) -> Dict[str, float]:
    """How well each of the 24 keys fits a 12-note chroma, e.g. {'C': 0.8, 'Am': 0.7, ...}."""
    import numpy as np

    total = np.asarray(chroma, dtype=float)
    scores: Dict[str, float] = {}
    for i in range(12):
        for prof, suf in ((_MAJOR_PROFILE, ""), (_MINOR_PROFILE, "m")):
            scores[_PITCHES[i] + suf] = _corr(total, np.roll(prof, i))
    return scores


def settle_key(chroma_total: List[float], current_key: Optional[str]) -> Optional[str]:
    """The song's key from all its chroma so far; the current key stays unless clearly beaten."""
    if not any(chroma_total):
        return current_key
    scores = key_scores(chroma_total)
    best = max(scores, key=lambda k: scores[k])
    if current_key in scores and scores[best] - scores[current_key] < KEY_SWITCH_MARGIN:
        return current_key
    return best


def analyze_harmony(file_path: str) -> "tuple[Optional[List[float]], Optional[str]]":
    """Return (clip_chroma, current_chord) from audio, e.g. ([0.3, ...12 numbers], 'Am'). Either may be None."""
    try:
        import librosa  # heavy; imported lazily
        import numpy as np

        y, sr = librosa.load(file_path, sr=22050, mono=True, duration=30.0)
        if y.size == 0:
            return None, None
        chroma = librosa.feature.chroma_cqt(y=y, sr=sr)
        if chroma.size == 0:
            return None, None
        full_mean = chroma.mean(axis=1)
        # NaN/inf (a bad audio file) would poison the song's running total for good.
        if not np.all(np.isfinite(full_mean)) or not np.any(full_mean):
            return None, None
        # Tail (~last 3s) for the "current" chord; ~43 frames/sec at default hop.
        tail = chroma[:, -130:].mean(axis=1) if chroma.shape[1] > 130 else full_mean

        # Current chord (nearest major/minor triad to the tail).
        best_c, chord_label = -2.0, None
        for i in range(12):
            for intervals, suf in (((0, 4, 7), ""), ((0, 3, 7), "m")):
                tmpl = np.zeros(12)
                for iv in intervals:
                    tmpl[(i + iv) % 12] = 1.0
                s = _corr(tail, tmpl)
                if s > best_c:
                    best_c, chord_label = s, _PITCHES[i] + suf

        return [float(v) for v in full_mean], chord_label
    except Exception as e:  # noqa: BLE001
        logger.warning("Harmony analysis failed: %r", e)
        return None, None


# ---------- Claude chord chart ----------
CHART_SYSTEM = (
    "You are an expert music theorist, transcriber and producer. "
    "Given partial-or-full lyrics for a song, optionally with its title/artist, you produce "
    "a structured chord-over-lyric chart. Always answer with STRICT JSON only — no prose. "
    "Schema:\n"
    "{\n"
    '  "key": "G",                  // best guess at the song key (e.g. G, Em, C#, etc.) or null\n'
    '  "sections": [\n'
    '    {\n'
    '      "section": "Verse 1",    // section label\n'
    '      "lines": [\n'
    '        { "chords": "G       D        Em      C", "lyrics": "She was just seventeen, you know what I mean" }\n'
    "      ]\n"
    "    }\n"
    "  ]\n"
    "}\n"
    "Rules:\n"
    "- Use only common chord symbols (G, Em, Cmaj7, F#m, Bb, A7, etc.).\n"
    "- IMPORTANT: 'chords' must use spaces so each chord lines up roughly above the syllable it falls on. "
    "Use a monospace mental model: count characters.\n"
    "- If you receive only fragmented/messy lyrics with no clear structure, still emit a best-effort chart "
    "with whatever sections you can infer (e.g. 'Stream', 'Fragment') and short lines. "
    "Refinement happens later — produce something useful now.\n"
    "- If a known song is given by title+artist, use the canonical chord progression for that song.\n"
    "- Never include explanation, markdown fences or comments. Output JSON only."
)


def _extract_json(raw: str) -> Optional[Dict[str, Any]]:
    if not raw:
        return None
    try:
        return json.loads(raw)
    except Exception:
        pass
    m = re.search(r"\{.*\}", raw, re.DOTALL)
    if not m:
        return None
    try:
        return json.loads(m.group(0))
    except Exception:
        return None


class ChartError(Exception):
    """No usable chart. The message is shown to the user."""


def claude_failure(error: Exception) -> str:
    """Why Claude refused, in words that say what to do about it."""
    if "credit balance is too low" in str(error):
        return (
            "Your Anthropic API account is out of credit. Add credit in the Claude Console "
            "under Billing (a Claude subscription does not cover this)."
        )
    status = error.status_code if isinstance(error, APIStatusError) else None
    if status in (401, 403):
        return "Claude rejected ANTHROPIC_API_KEY. Check the key in backend/.env."
    if status in (429, 529):
        return "Claude is busy or your usage limit is reached. Try again in a minute."
    return "Claude could not be reached or refused the request."


async def generate_chord_chart(
    *,
    lyrics: str,
    title: Optional[str],
    artist: Optional[str],
    refinement_level: int,
) -> Dict[str, Any]:
    """Return {"key", "sections"} with at least one section, or raise ChartError."""
    if not ANTHROPIC_API_KEY:
        raise ChartError("ANTHROPIC_API_KEY is not set in backend/.env.")

    if refinement_level >= 2:
        instruction = (
            "FINAL PASS. Re-organise the lyrics into clean, standard song sections "
            "(Intro/Verse/Pre-Chorus/Chorus/Bridge/Outro). Merge duplicate lines, "
            "clean obvious transcription errors, and produce a polished final chart."
        )
    elif refinement_level == 1:
        instruction = (
            "Song identified. Produce a tighter chart using the canonical progression "
            "for this song if known, while staying faithful to the transcribed lyrics."
        )
    else:
        instruction = (
            "First pass on a freshly recorded clip. The lyrics may be short, partial, "
            "or messy — emit a best-effort chart with whatever sections fit."
        )

    user_prompt = (
        f"{instruction}\n\n"
        f"Title: {title or 'Unknown'}\n"
        f"Artist: {artist or 'Unknown'}\n\n"
        f"Lyrics so far:\n\"\"\"\n{lyrics.strip() or '[no lyrics yet]'}\n\"\"\"\n\n"
        "Respond with the JSON chart only."
    )

    # Live passes use fast Haiku for low latency; the final "refine" pass uses
    # the higher-quality Sonnet. This roughly halves the wait while recording.
    fast = refinement_level < 2
    model = "claude-haiku-4-5-20251001" if fast else "claude-sonnet-4-6"
    # A whole song's chart needs far more than 2000 tokens; only used ones cost money.
    max_tokens = 1200 if fast else 8000

    try:
        ant = AsyncAnthropic(api_key=ANTHROPIC_API_KEY)
        message = await ant.messages.create(
            model=model,
            max_tokens=max_tokens,
            system=CHART_SYSTEM,
            messages=[{"role": "user", "content": user_prompt}],
        )
        raw = message.content[0].text if message.content else ""
    except Exception as e:  # noqa: BLE001
        logger.warning("Claude chord generation failed: %s", e)
        raise ChartError(claude_failure(e)) from e

    if message.stop_reason == "max_tokens":
        raise ChartError("This song is too long: Claude's chart was cut off.")
    parsed = _extract_json(raw)
    if not isinstance(parsed, dict):
        parsed = {}
    sections = parsed.get("sections") or []
    cleaned: List[Dict[str, Any]] = []
    for s in sections:
        if not isinstance(s, dict):
            continue
        lines = s.get("lines") or []
        cleaned_lines = []
        for line in lines:
            if not isinstance(line, dict):
                continue
            cleaned_lines.append(
                {
                    "chords": str(line.get("chords") or ""),
                    "lyrics": str(line.get("lyrics") or ""),
                }
            )
        if cleaned_lines:
            cleaned.append(
                {"section": str(s.get("section") or "Section"), "lines": cleaned_lines}
            )
    if not cleaned:
        raise ChartError("Claude's reply did not contain a usable chart.")
    return {"key": parsed.get("key"), "sections": cleaned}


# ---------- routes ----------
@api_router.get("/")
async def root():
    return {"service": "chordcatch", "ok": True}


@api_router.get("/clip-upload-capabilities")
async def clip_upload_capabilities():
    return {"protocol": 1}


class TranscriberOption(BaseModel):
    id: str
    label: str
    cost_per_hour: float
    available: bool  # its API key is set in backend/.env
    key_name: str


class TranscriberSetting(BaseModel):
    selected: Optional[str]
    options: List[TranscriberOption]


class TranscriberChoice(BaseModel):
    id: str


@api_router.get("/settings/transcriber", response_model=TranscriberSetting)
async def get_transcriber():
    current = await current_transcriber()
    return TranscriberSetting(
        selected=current.id if current else None,
        options=[
            TranscriberOption(
                id=t.id, label=t.label, cost_per_hour=t.cost_per_hour,
                available=bool(transcriber_key(t)), key_name=f"{t.provider.upper()}_API_KEY",
            )
            for t in TRANSCRIBERS
        ],
    )


@api_router.put("/settings/transcriber", response_model=TranscriberSetting)
async def set_transcriber(body: TranscriberChoice):
    if not any(t.id == body.id and transcriber_key(t) for t in TRANSCRIBERS):
        raise HTTPException(status_code=400, detail="That service is unknown or has no API key")
    await db.settings.update_one(
        {"_id": "app"}, {"$set": {"transcriber": body.id}}, upsert=True
    )
    return await get_transcriber()


@api_router.post("/sessions", response_model=SessionOut)
async def create_session(body: SessionCreate):
    sid = str(uuid.uuid4())
    doc = {
        "id": sid,
        "name": (body.name or f"Session {datetime.now().strftime('%b %d, %H:%M')}").strip(),
        "created_at": now_iso(),
    }
    await db.sessions.insert_one(doc)
    return SessionOut(id=sid, name=doc["name"], created_at=doc["created_at"], song_count=0)


@api_router.get("/sessions", response_model=List[SessionOut])
async def list_sessions():
    sessions = await db.sessions.find({}, {"_id": 0}).sort("created_at", -1).to_list(500)
    out: List[SessionOut] = []
    for s in sessions:
        count = await db.songs.count_documents({"session_id": s["id"]})
        out.append(
            SessionOut(
                id=s["id"],
                name=s.get("name", "Untitled"),
                created_at=s.get("created_at", ""),
                song_count=count,
            )
        )
    return out


@api_router.get("/sessions/{session_id}")
async def get_session(session_id: str):
    session = await db.sessions.find_one({"id": session_id}, {"_id": 0})
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    songs = (
        await db.songs.find({"session_id": session_id}, {"_id": 0})
        .sort("order", 1)
        .to_list(500)
    )
    return {
        "session": session,
        "songs": [public_song(s).dict() for s in songs],
    }


@api_router.delete("/sessions/{session_id}")
async def delete_session(session_id: str):
    # Collect song IDs first so we can remove their audio files on disk.
    songs = await db.songs.find({"session_id": session_id}, {"_id": 0, "id": 1}).to_list(500)
    await db.songs.delete_many({"session_id": session_id})
    res = await db.sessions.delete_one({"id": session_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Session not found")
    await db.clip_uploads.delete_many({"session_id": session_id})
    for s in songs:
        song_dir = UPLOAD_DIR / s["id"]
        if song_dir.exists():
            shutil.rmtree(song_dir, ignore_errors=True)
    return {"deleted": True}


async def clip_upload_status(session_id: str, clip_id: str) -> ClipUploadStatus:
    job = await db.clip_uploads.find_one({"_id": f"{session_id}:{clip_id}"})
    if job is None:
        raise HTTPException(status_code=404, detail="Clip upload not found")
    song = await db.songs.find_one(
        {"session_id": session_id, f"processed_clips.{clip_id}": {"$exists": True}},
        {"_id": 0},
    )
    if song:
        if "result" not in job:
            raise HTTPException(status_code=500, detail="Clip result is unavailable")
        return ClipUploadStatus(
            status="completed",
            result=ClipUploadResult(**job["result"]),
        )
    status = job.get("status", "processing")
    if status == "completed":
        status = "uncertain"
    if status == "processing":
        started = datetime.fromisoformat(job["created_at"])
        if (datetime.now(timezone.utc) - started).total_seconds() > 180:
            status = "uncertain"
    return ClipUploadStatus(status=status)


@api_router.get(
    "/sessions/{session_id}/clips/{clip_id}/status", response_model=ClipUploadStatus
)
async def get_clip_upload_status(session_id: str, clip_id: uuid.UUID):
    return await clip_upload_status(session_id, str(clip_id))


@api_router.post("/sessions/{session_id}/clip", response_model=ClipUploadResult)
async def upload_clip(
    session_id: str,
    audio: UploadFile = File(...),
    mode: str = Form("identify"),
    new_song: str = Form("false"),
    clip_id: Optional[uuid.UUID] = Form(None),
):
    session = await db.sessions.find_one({"id": session_id}, {"_id": 0})
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    content = await audio.read()
    request_id = str(clip_id) if clip_id else None
    if request_id:
        job_id = f"{session_id}:{request_id}"
        digest = hashlib.sha256(content).hexdigest()
        try:
            await db.clip_uploads.insert_one(
                {
                    "_id": job_id,
                    "session_id": session_id,
                    "sha256": digest,
                    "mode": mode,
                    "new_song": new_song,
                    "created_at": now_iso(),
                    "status": "processing",
                }
            )
        except DuplicateKeyError:
            job = await db.clip_uploads.find_one({"_id": job_id})
            if (
                not job
                or job["sha256"] != digest
                or job["mode"] != mode
                or job["new_song"] != new_song
            ):
                raise HTTPException(status_code=409, detail="Clip ID already used")
            status = await clip_upload_status(session_id, request_id)
            if status.result is not None:
                return status.result
            raise HTTPException(status_code=409, detail="Clip upload is processing")

    try:
        return await process_clip(
            session_id, audio.filename, content, mode, new_song, request_id
        )
    except Exception:
        if request_id:
            await db.clip_uploads.update_one(
                {"_id": f"{session_id}:{request_id}"},
                {"$set": {"status": "uncertain"}},
            )
        logger.exception("Clip processing failed for session %s", session_id)
        raise


async def process_clip(
    session_id: str,
    filename: Optional[str],
    content: bytes,
    mode: str,
    new_song: str,
    clip_id: Optional[str],
) -> ClipUploadResult:
    suffix = os.path.splitext(filename or "")[1].lower() or ".m4a"
    if suffix not in (".mp3", ".m4a", ".mp4", ".wav", ".webm", ".mpga", ".mpeg"):
        suffix = ".m4a"

    # Persist the uploaded clip to disk so it can be played back later.
    clip_filename = f"{uuid.uuid4().hex}{suffix}"

    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        tmp.write(content)
        tmp_path = tmp.name

    # Always run cheap operations for real-time chord/key/BPM updates
    clip_bpm = detect_bpm(tmp_path)
    clip_chroma, clip_chord = analyze_harmony(tmp_path)

    # Song recognition (ACRCloud) runs only on a subset of chunks
    transcript = ""
    acr_meta: Optional[Dict[str, Any]] = None
    run_song_recognition = False

    last_song = await db.songs.find_one(
        {"session_id": session_id}, {"_id": 0}, sort=[("order", -1)]
    )

    # Manual "New Song" marker from the app forces a fresh song boundary.
    force_new = str(new_song).strip().lower() in ("1", "true", "yes")

    new_song_started = False
    if last_song is None or force_new:
        new_song_started = True
    else:
        # Defer acr_cloud_identify until we know if this chunk runs expensive AI
        pass

    if new_song_started:
        order = (last_song.get("order", -1) + 1) if last_song else 0
        next_clip_count = 1
        chroma_total = [float(v) for v in clip_chroma] if clip_chroma else [0.0] * 12
        song_doc: Dict[str, Any] = {
            "id": str(uuid.uuid4()),
            "session_id": session_id,
            "order": order,
            "title": None,
            "artist": None,
            "album": None,
            "identified": False,
            "raw_lyrics": "",
            "chart": [],
            "key_guess": None,
            "audio_key": settle_key(chroma_total, None),
            "chroma_total": chroma_total,
            "current_chord": clip_chord,
            "bpm": clip_bpm,
            "refinement_level": 0,
            "clip_count": next_clip_count,
            "clips": [clip_filename],
            "created_at": now_iso(),
            "updated_at": now_iso(),
        }
        # Always try song recognition on the first clip of a new song
        run_song_recognition = True
    else:
        song_doc = dict(last_song)  # type: ignore[arg-type]
        next_clip_count = song_doc.get("clip_count", 0) + 1
        song_doc["clip_count"] = next_clip_count
        song_doc["clips"] = list(song_doc.get("clips") or []) + [clip_filename]

        # Then every 3rd chunk (clip counts 3, 6, 9, ...)
        run_song_recognition = next_clip_count % 3 == 0

        # Update cheap realtime metrics on every chunk
        if clip_bpm:
            existing = song_doc.get("bpm")
            song_doc["bpm"] = (
                clip_bpm if not existing else int(round((existing + clip_bpm) / 2))
            )
        if clip_chroma:
            # Songs saved before this change have no running total yet; they start one now.
            chroma_total = [
                a + b for a, b in zip(song_doc.get("chroma_total") or [0.0] * 12, clip_chroma)
            ]
            song_doc["chroma_total"] = chroma_total
            song_doc["audio_key"] = settle_key(chroma_total, song_doc.get("audio_key"))
        if clip_chord:
            song_doc["current_chord"] = clip_chord

    # Now that we know which song this clip belongs to, write it to disk
    song_dir = UPLOAD_DIR / song_doc["id"]
    song_dir.mkdir(parents=True, exist_ok=True)
    with open(song_dir / clip_filename, "wb") as out_fh:
        out_fh.write(content)

    # The temp file must survive until here — Whisper and ACRCloud read it from disk.
    try:
        # Every clip is transcribed, and its words go on a new line at the
        # bottom. Lines already shown are never rewritten while recording; the
        # chord chart comes later from an on-demand cleanup (PLAN item 0.13).
        transcript = (await whisper_transcribe(tmp_path)).strip()
        if transcript:
            previous = "" if new_song_started else song_doc.get("raw_lyrics", "")
            song_doc["raw_lyrics"] = f"{previous}\n{transcript}" if previous else transcript
            # A chart built earlier no longer matches the lyrics, and the app
            # shows a chart in place of the raw lines, so retire it.
            song_doc["chart"] = []
            song_doc["refinement_level"] = 0
            song_doc["before_restructure"] = None
        if song_doc.get("audio_key"):
            song_doc["key_guess"] = song_doc["audio_key"]

        # Song recognition keeps the old schedule (clip 1, then every 3rd) to save quota.
        if run_song_recognition:
            if mode == "identify":
                acr_meta = acrcloud_identify(tmp_path)
                if acr_meta and acr_meta.get("title"):
                    if not song_doc.get("identified"):
                        song_doc["title"] = acr_meta.get("title")
                        song_doc["artist"] = acr_meta.get("artist")
                        song_doc["album"] = acr_meta.get("album")
                        song_doc["identified"] = True
    finally:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass

    song_doc["updated_at"] = now_iso()
    result = ClipUploadResult(
        session_id=session_id,
        song=public_song(song_doc),
        new_song_started=new_song_started,
        transcript_added=transcript,
    )
    if clip_id:
        saved = await db.clip_uploads.update_one(
            {"_id": f"{session_id}:{clip_id}"},
            {"$set": {"result": result.model_dump()}},
        )
        if saved.matched_count != 1:
            raise RuntimeError("Clip upload record disappeared before commit")
    song_fields = {
        k: v for k, v in song_doc.items() if k not in ("_id", "processed_clips")
    }
    if clip_id:
        song_fields[f"processed_clips.{clip_id}"] = True

    await db.songs.update_one(
        {"id": song_doc["id"]},
        {"$set": song_fields},
        upsert=True,
    )

    if clip_id:
        await db.clip_uploads.update_one(
            {"_id": f"{session_id}:{clip_id}"},
            {"$set": {"status": "completed"}},
        )

    return result


@api_router.post("/songs/{song_id}/refine", response_model=SongOut)
async def refine_song(song_id: str):
    song = await db.songs.find_one({"id": song_id}, {"_id": 0})
    if not song:
        raise HTTPException(status_code=404, detail="Song not found")

    new_level = 2
    try:
        chart_payload = await generate_chord_chart(
            lyrics=song.get("raw_lyrics", ""),
            title=song.get("title"),
            artist=song.get("artist"),
            refinement_level=new_level,
        )
    except ChartError as e:
        # Nothing is saved, so the chart the song already has stays.
        raise HTTPException(
            status_code=502 if ANTHROPIC_API_KEY else 503,
            detail=f"{e} Your chart was not changed.",
        ) from e
    # Kept so Undo can put it back. A second Re-structure keeps the first copy,
    # or two bad charts in a row would leave no way back.
    song["before_restructure"] = song.get("before_restructure") or {
        "chart": song.get("chart", []),
        "key_guess": song.get("key_guess"),
        "refinement_level": song.get("refinement_level", 0),
    }
    song["chart"] = chart_payload["sections"]
    song["key_guess"] = song.get("audio_key") or chart_payload.get("key")
    song["refinement_level"] = new_level
    song["updated_at"] = now_iso()
    await db.songs.update_one(
        {"id": song_id},
        {"$set": {
            "before_restructure": song["before_restructure"],
            "chart": song["chart"],
            "key_guess": song["key_guess"],
            "refinement_level": song["refinement_level"],
            "updated_at": song["updated_at"],
        }},
    )
    return public_song(song)


@api_router.post("/songs/{song_id}/undo-restructure", response_model=SongOut)
async def undo_restructure(song_id: str):
    song = await db.songs.find_one({"id": song_id}, {"_id": 0})
    if not song:
        raise HTTPException(status_code=404, detail="Song not found")
    previous = song.get("before_restructure")
    if not previous:
        raise HTTPException(status_code=409, detail="There is nothing to undo.")
    changes = {**previous, "before_restructure": None, "updated_at": now_iso()}
    await db.songs.update_one({"id": song_id}, {"$set": changes})
    return public_song({**song, **changes})


@api_router.get("/songs/{song_id}", response_model=SongOut)
async def get_song(song_id: str):
    song = await db.songs.find_one({"id": song_id}, {"_id": 0})
    if not song:
        raise HTTPException(status_code=404, detail="Song not found")
    return public_song(song)


# ---------- PDF setlist ----------
def _render_setlist_pdf(session: Dict[str, Any], songs: List[Dict[str, Any]]) -> bytes:
    """Render the session into a printable setlist PDF as bytes."""
    import io
    from reportlab.lib.pagesizes import LETTER
    from reportlab.lib.units import inch
    from reportlab.pdfgen import canvas

    buf = io.BytesIO()
    pdf = canvas.Canvas(buf, pagesize=LETTER)
    width, height = LETTER

    margin_x = 0.6 * inch
    cursor_y = height - 0.7 * inch

    def ensure_space(needed: float) -> None:
        nonlocal cursor_y
        if cursor_y - needed < 0.6 * inch:
            pdf.showPage()
            cursor_y = height - 0.7 * inch

    # Cover header
    pdf.setFillColorRGB(0.94, 0.27, 0.27)
    pdf.setFont("Helvetica-Bold", 9)
    pdf.drawString(margin_x, cursor_y, "CHORDCATCH · SETLIST")
    cursor_y -= 22

    pdf.setFillColorRGB(0.1, 0.1, 0.1)
    pdf.setFont("Helvetica-Bold", 22)
    pdf.drawString(margin_x, cursor_y, session.get("name", "Session"))
    cursor_y -= 18

    pdf.setFillColorRGB(0.45, 0.45, 0.5)
    pdf.setFont("Helvetica", 10)
    pdf.drawString(
        margin_x,
        cursor_y,
        f"{len(songs)} song{'s' if len(songs) != 1 else ''}  ·  {session.get('created_at','')}",
    )
    cursor_y -= 22
    pdf.setStrokeColorRGB(0.85, 0.85, 0.9)
    pdf.line(margin_x, cursor_y, width - margin_x, cursor_y)
    cursor_y -= 18

    for idx, song in enumerate(songs):
        ensure_space(90)
        # Song header line
        pdf.setFillColorRGB(0.1, 0.1, 0.1)
        pdf.setFont("Helvetica-Bold", 14)
        title = song.get("title") or f"Song {idx + 1}"
        pdf.drawString(margin_x, cursor_y, f"{idx + 1}. {title}")

        meta_bits: List[str] = []
        if song.get("artist"):
            meta_bits.append(song["artist"])
        if song.get("key_guess"):
            meta_bits.append(f"Key {song['key_guess']}")
        if song.get("bpm"):
            meta_bits.append(f"{song['bpm']} BPM")
        meta_text = "  ·  ".join(meta_bits)

        if meta_text:
            pdf.setFillColorRGB(0.5, 0.32, 0.04)
            pdf.setFont("Helvetica", 9.5)
            pdf.drawRightString(width - margin_x, cursor_y, meta_text)
        cursor_y -= 18

        sections = song.get("chart") or []
        if not sections:
            ensure_space(18)
            pdf.setFillColorRGB(0.5, 0.5, 0.55)
            pdf.setFont("Helvetica-Oblique", 9)
            pdf.drawString(margin_x, cursor_y, "(no chord chart yet)")
            cursor_y -= 24
            continue

        for sec in sections:
            ensure_space(36)
            pdf.setFillColorRGB(0.5, 0.32, 0.04)
            pdf.setFont("Helvetica-Bold", 9)
            pdf.drawString(margin_x, cursor_y, str(sec.get("section", "")).upper())
            cursor_y -= 14

            for line in sec.get("lines", []):
                ensure_space(28)
                pdf.setFillColorRGB(0.55, 0.36, 0.04)
                pdf.setFont("Courier-Bold", 10)
                pdf.drawString(margin_x, cursor_y, str(line.get("chords", "")))
                cursor_y -= 12

                pdf.setFillColorRGB(0.1, 0.1, 0.12)
                pdf.setFont("Courier", 10)
                pdf.drawString(margin_x, cursor_y, str(line.get("lyrics", "")))
                cursor_y -= 14
            cursor_y -= 4

        cursor_y -= 10
        pdf.setStrokeColorRGB(0.92, 0.92, 0.95)
        pdf.line(margin_x, cursor_y, width - margin_x, cursor_y)
        cursor_y -= 14

    # Footer on last page
    pdf.setFillColorRGB(0.6, 0.6, 0.65)
    pdf.setFont("Helvetica", 8)
    pdf.drawCentredString(
        width / 2, 0.4 * inch, "Caught with ChordCatch · hear it · catch it · play it"
    )

    pdf.showPage()
    pdf.save()
    return buf.getvalue()


@api_router.get("/sessions/{session_id}/setlist.pdf")
async def session_setlist_pdf(session_id: str):
    from fastapi.responses import Response

    session = await db.sessions.find_one({"id": session_id}, {"_id": 0})
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    songs = (
        await db.songs.find({"session_id": session_id}, {"_id": 0})
        .sort("order", 1)
        .to_list(500)
    )
    pdf_bytes = _render_setlist_pdf(session, songs)
    safe_name = re.sub(r"[^A-Za-z0-9_-]+", "_", session.get("name", "setlist")) or "setlist"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'inline; filename="{safe_name}.pdf"',
        },
    )


# ---------- app wiring ----------
app.include_router(api_router)

# Serve uploaded audio clips so the mobile app can play them back.
# This path lives under /api/* so the Kubernetes ingress routes it to port 8001.
app.mount("/api/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def warm_up_audio() -> None:
    """Analyse one second of noise so the first real clip isn't slow.

    librosa loads and compiles itself on first use, which took about 12 s on
    the first clip after a restart and about 1 s on every clip after it.
    """
    path = None
    try:
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
            path = tmp.name
        with wave.open(path, "wb") as wav:
            wav.setnchannels(1)
            wav.setsampwidth(2)
            wav.setframerate(22050)
            wav.writeframes(os.urandom(22050 * 2))
        detect_bpm(path)
        analyze_harmony(path)
        logger.info("Audio analysis is warmed up")
    except Exception as e:  # noqa: BLE001
        logger.warning("Audio warm-up failed: %r", e)
    finally:
        if path:
            try:
                os.unlink(path)
            except OSError:
                pass


@app.on_event("startup")
async def start_audio_warm_up():
    # In the background, so the server answers right away.
    threading.Thread(target=warm_up_audio, daemon=True).start()


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
