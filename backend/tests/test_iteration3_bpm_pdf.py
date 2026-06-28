"""
Iteration 3 — BPM detection + setlist PDF export.

Covers:
  - BPM is detected on identify-mode clip upload and is a sensible int
    (sample.mp3 ~136 BPM)
  - Running-average BPM merge: uploading the same clip twice keeps a
    single song and bpm remains a number
  - bpm field present on GET /api/songs/{id} and inside GET /api/sessions/{id}
  - GET /api/sessions/{id}/setlist.pdf returns a real PDF with %PDF magic
    bytes, application/pdf content type, Content-Disposition, and >1000 bytes
  - Setlist PDF works for an EMPTY session (cover-only PDF still valid)
  - GET /api/sessions/{bogus-id}/setlist.pdf returns 404
  - PDF endpoint reachable on both internal localhost:8001 and external preview
"""
from __future__ import annotations

import requests


SAMPLE_AUDIO = "/tmp/audio/sample.mp3"


# ---------- BPM detection on clip upload ----------
class TestBpmDetection:
    session_id: str = ""
    song_id: str = ""
    first_bpm: int | None = None

    @classmethod
    def setup_class(cls):
        # Created once in setup so we can chain identify -> same-clip tests
        r = requests.post(
            "https://song-notate.preview.emergentagent.com/api/sessions",
            json={"name": "TEST_bpm_detection"},
            timeout=15,
        )
        assert r.status_code == 200, r.text
        cls.session_id = r.json()["id"]

    @classmethod
    def teardown_class(cls):
        if cls.session_id:
            try:
                requests.delete(
                    f"https://song-notate.preview.emergentagent.com/api/sessions/{cls.session_id}",
                    timeout=15,
                )
            except Exception:
                pass

    def test_first_clip_bpm_is_int_in_sensible_range(self, base_url, sample_audio_path):
        with open(sample_audio_path, "rb") as fh:
            files = {"audio": ("sample.mp3", fh, "audio/mpeg")}
            r = requests.post(
                f"{base_url}/api/sessions/{self.session_id}/clip",
                files=files,
                data={"mode": "identify"},
                timeout=180,
            )
        assert r.status_code == 200, r.text
        song = r.json()["song"]
        assert "bpm" in song, f"bpm field missing from SongOut: {song}"
        bpm = song["bpm"]
        assert bpm is not None, "BPM should be detected for sample.mp3 (~136 BPM)"
        assert isinstance(bpm, int), f"bpm should be int, got {type(bpm).__name__}: {bpm}"
        # sample.mp3 is ~136 BPM. librosa sometimes locks onto half/double.
        # Accept the canonical band 60..200, with a tighter expectation noted.
        assert 60 <= bpm <= 200, f"bpm {bpm} out of sensible range"
        TestBpmDetection.song_id = song["id"]
        TestBpmDetection.first_bpm = bpm

    def test_running_bpm_merge_same_clip_twice(self, base_url, sample_audio_path):
        """Uploading the SAME clip a second time must not null-out bpm and must
        keep a single song (running average stays a number)."""
        with open(sample_audio_path, "rb") as fh:
            files = {"audio": ("sample.mp3", fh, "audio/mpeg")}
            r = requests.post(
                f"{base_url}/api/sessions/{self.session_id}/clip",
                files=files,
                data={"mode": "identify"},
                timeout=180,
            )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["new_song_started"] is False
        song = body["song"]
        assert song["id"] == TestBpmDetection.song_id
        assert song["clip_count"] == 2
        bpm = song["bpm"]
        assert bpm is not None, "Running BPM merge should NOT null-out bpm"
        assert isinstance(bpm, int), f"bpm should remain int, got {type(bpm).__name__}: {bpm}"
        assert 60 <= bpm <= 200, f"bpm after merge {bpm} out of sensible range"

        # Verify only one song in the session
        s = requests.get(f"{base_url}/api/sessions/{self.session_id}", timeout=15).json()
        assert len(s["songs"]) == 1, f"Expected 1 song, got {len(s['songs'])}"

    def test_bpm_present_on_get_song(self, base_url):
        r = requests.get(f"{base_url}/api/songs/{self.song_id}", timeout=15)
        assert r.status_code == 200
        song = r.json()
        assert "bpm" in song
        assert isinstance(song["bpm"], int)

    def test_bpm_present_on_session_song_list(self, base_url):
        r = requests.get(f"{base_url}/api/sessions/{self.session_id}", timeout=15)
        assert r.status_code == 200
        body = r.json()
        assert len(body["songs"]) == 1
        s0 = body["songs"][0]
        assert "bpm" in s0, f"bpm missing from session->songs: {s0}"
        assert isinstance(s0["bpm"], int)


# ---------- Setlist PDF export ----------
class TestSetlistPdf:
    session_id_with_song: str = ""
    session_id_empty: str = ""

    @classmethod
    def setup_class(cls):
        # Session with one song
        r = requests.post(
            "https://song-notate.preview.emergentagent.com/api/sessions",
            json={"name": "TEST_pdf_with_song"},
            timeout=15,
        )
        assert r.status_code == 200
        cls.session_id_with_song = r.json()["id"]

        with open(SAMPLE_AUDIO, "rb") as fh:
            files = {"audio": ("sample.mp3", fh, "audio/mpeg")}
            r = requests.post(
                f"https://song-notate.preview.emergentagent.com/api/sessions/{cls.session_id_with_song}/clip",
                files=files,
                data={"mode": "identify"},
                timeout=180,
            )
        assert r.status_code == 200, r.text

        # Empty session for cover-only PDF
        r = requests.post(
            "https://song-notate.preview.emergentagent.com/api/sessions",
            json={"name": "TEST_pdf_empty"},
            timeout=15,
        )
        assert r.status_code == 200
        cls.session_id_empty = r.json()["id"]

    @classmethod
    def teardown_class(cls):
        for sid in (cls.session_id_with_song, cls.session_id_empty):
            if sid:
                try:
                    requests.delete(
                        f"https://song-notate.preview.emergentagent.com/api/sessions/{sid}",
                        timeout=15,
                    )
                except Exception:
                    pass

    def _assert_valid_pdf_response(self, r: requests.Response, min_size: int = 1000) -> None:
        assert r.status_code == 200, f"status={r.status_code} body[:200]={r.text[:200]}"
        ct = r.headers.get("Content-Type", "")
        assert ct.startswith("application/pdf"), f"Content-Type was {ct!r}"
        cd = r.headers.get("Content-Disposition", "")
        assert cd, "Content-Disposition header is missing"
        assert "filename=" in cd, f"Content-Disposition missing filename: {cd!r}"
        body = r.content
        assert body.startswith(b"%PDF"), f"Body does not start with %PDF magic: {body[:8]!r}"
        assert len(body) > min_size, f"PDF body suspiciously small: {len(body)} bytes"

    def test_pdf_with_song_external(self, base_url):
        r = requests.get(
            f"{base_url}/api/sessions/{self.session_id_with_song}/setlist.pdf",
            timeout=30,
        )
        self._assert_valid_pdf_response(r, min_size=1000)

    def test_pdf_with_song_internal(self, internal_url):
        r = requests.get(
            f"{internal_url}/api/sessions/{self.session_id_with_song}/setlist.pdf",
            timeout=30,
        )
        self._assert_valid_pdf_response(r, min_size=1000)

    def test_pdf_empty_session_still_valid(self, base_url):
        """An empty session (no songs) should still produce a valid cover-only PDF."""
        r = requests.get(
            f"{base_url}/api/sessions/{self.session_id_empty}/setlist.pdf",
            timeout=30,
        )
        # Cover-only PDF will be smaller — relax min_size but still must be a real PDF.
        self._assert_valid_pdf_response(r, min_size=400)

    def test_pdf_404_for_bogus_session(self, base_url):
        r = requests.get(
            f"{base_url}/api/sessions/does-not-exist-zzz/setlist.pdf",
            timeout=15,
        )
        assert r.status_code == 404, f"Expected 404, got {r.status_code}"

    def test_pdf_404_for_bogus_session_internal(self, internal_url):
        r = requests.get(
            f"{internal_url}/api/sessions/does-not-exist-zzz/setlist.pdf",
            timeout=15,
        )
        assert r.status_code == 404
