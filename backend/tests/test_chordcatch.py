"""
ChordCatch backend pytest test suite.

Covers:
  - Session CRUD (create/list/get/delete + 404)
  - Clip upload pipeline in 'identify' and 'listen' modes (Whisper + ACRCloud + Claude)
  - Boundary detection (same audio twice should not create two songs)
  - Song refinement (level -> 2)
  - GET song (existing + 404)
  - /api prefix routing on both internal and external base URLs
  - Response payloads contain NO MongoDB '_id' fields
"""
from __future__ import annotations

import json
import os
import time
from typing import Any, Dict, List

import pytest
import requests


def _has_mongo_id(value: Any) -> bool:
    """Recursively check if any '_id' key exists anywhere in a JSON value."""
    if isinstance(value, dict):
        if "_id" in value:
            return True
        return any(_has_mongo_id(v) for v in value.values())
    if isinstance(value, list):
        return any(_has_mongo_id(v) for v in value)
    return False


# ---------- root / health ----------
class TestHealth:
    def test_external_root(self, base_url):
        r = requests.get(f"{base_url}/api/", timeout=15)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body.get("ok") is True
        assert body.get("service") == "chordcatch"

    def test_internal_root(self, internal_url):
        r = requests.get(f"{internal_url}/api/", timeout=15)
        assert r.status_code == 200, r.text
        assert r.json().get("ok") is True


# ---------- Sessions CRUD ----------
class TestSessions:
    created_session_ids: List[str] = []

    def test_create_session(self, base_url):
        payload = {"name": "TEST_session_alpha"}
        r = requests.post(f"{base_url}/api/sessions", json=payload, timeout=15)
        assert r.status_code == 200, r.text
        data = r.json()
        for k in ("id", "name", "created_at", "song_count"):
            assert k in data, f"missing key {k}"
        assert data["name"] == "TEST_session_alpha"
        assert data["song_count"] == 0
        assert isinstance(data["id"], str) and len(data["id"]) > 0
        assert not _has_mongo_id(data)
        TestSessions.created_session_ids.append(data["id"])

    def test_create_session_default_name(self, base_url):
        # No name -> server should auto-generate
        r = requests.post(f"{base_url}/api/sessions", json={}, timeout=15)
        assert r.status_code == 200, r.text
        data = r.json()
        assert isinstance(data.get("name"), str) and len(data["name"]) > 0
        TestSessions.created_session_ids.append(data["id"])

    def test_list_sessions_newest_first(self, base_url):
        r = requests.get(f"{base_url}/api/sessions", timeout=15)
        assert r.status_code == 200, r.text
        data = r.json()
        assert isinstance(data, list)
        # newest-first => created_at desc
        timestamps = [s["created_at"] for s in data]
        assert timestamps == sorted(timestamps, reverse=True), "Sessions not newest-first"
        # Our created sessions are present
        ids = {s["id"] for s in data}
        for sid in TestSessions.created_session_ids:
            assert sid in ids
        assert not _has_mongo_id(data)

    def test_get_session_shape(self, base_url):
        sid = TestSessions.created_session_ids[0]
        r = requests.get(f"{base_url}/api/sessions/{sid}", timeout=15)
        assert r.status_code == 200, r.text
        data = r.json()
        assert "session" in data and "songs" in data
        assert data["session"]["id"] == sid
        assert isinstance(data["songs"], list)
        assert not _has_mongo_id(data)

    def test_get_session_404(self, base_url):
        r = requests.get(f"{base_url}/api/sessions/does-not-exist-xxx", timeout=15)
        assert r.status_code == 404

    def test_delete_session_404(self, base_url):
        r = requests.delete(f"{base_url}/api/sessions/does-not-exist-yyy", timeout=15)
        assert r.status_code == 404

    @classmethod
    def teardown_class(cls):
        for sid in cls.created_session_ids:
            try:
                requests.delete(f"https://song-notate.preview.emergentagent.com/api/sessions/{sid}", timeout=15)
            except Exception:
                pass


# ---------- Clip upload pipeline ----------
class TestClipPipeline:
    session_id: str = ""
    song_id: str = ""

    @classmethod
    def setup_class(cls):
        r = requests.post(
            "https://song-notate.preview.emergentagent.com/api/sessions",
            json={"name": "TEST_clip_pipeline"},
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

    def test_identify_first_clip(self, base_url, sample_audio_path):
        with open(sample_audio_path, "rb") as fh:
            files = {"audio": ("sample.mp3", fh, "audio/mpeg")}
            data = {"mode": "identify"}
            r = requests.post(
                f"{base_url}/api/sessions/{self.session_id}/clip",
                files=files,
                data=data,
                timeout=120,
            )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["session_id"] == self.session_id
        assert body["new_song_started"] is True
        assert "transcript_added" in body
        song = body["song"]
        # ACRCloud should identify the instrumental track
        assert song["identified"] is True, f"Expected identified=true, got song: {song}"
        assert song["title"], "Title should be set after identification"
        assert song["refinement_level"] == 1, f"Expected level=1 after identify, got {song['refinement_level']}"
        assert "chart" in song and isinstance(song["chart"], list)
        assert song["clip_count"] == 1
        assert not _has_mongo_id(body)
        TestClipPipeline.song_id = song["id"]
        # Stash title for boundary-test assertion
        TestClipPipeline.song_title = song["title"]

    def test_boundary_detection_same_audio(self, base_url, sample_audio_path):
        """Uploading the SAME audio again should NOT create a new song."""
        with open(sample_audio_path, "rb") as fh:
            files = {"audio": ("sample.mp3", fh, "audio/mpeg")}
            data = {"mode": "identify"}
            r = requests.post(
                f"{base_url}/api/sessions/{self.session_id}/clip",
                files=files,
                data=data,
                timeout=120,
            )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["new_song_started"] is False, (
            f"Same title clip created a new song: {body}"
        )
        song = body["song"]
        assert song["id"] == TestClipPipeline.song_id, "Should reuse existing song id"
        assert song["clip_count"] == 2, f"clip_count should be 2, got {song['clip_count']}"
        assert song["title"] == TestClipPipeline.song_title

        # Verify songs count via session GET
        s = requests.get(f"{base_url}/api/sessions/{self.session_id}", timeout=15).json()
        assert len(s["songs"]) == 1, f"Expected exactly 1 song, got {len(s['songs'])}"

    def test_listen_mode_does_not_identify(self, base_url, sample_audio_path):
        """In listen mode ACRCloud must NOT be called -> identified stays based on song state.

        Spec says: listen mode should NOT call ACRCloud — song.identified=false,
        song.refinement_level=0. Test in a fresh session to avoid prior identification state.
        """
        r = requests.post(
            f"{base_url}/api/sessions",
            json={"name": "TEST_listen_only"},
            timeout=15,
        )
        sid = r.json()["id"]
        try:
            with open(sample_audio_path, "rb") as fh:
                files = {"audio": ("sample.mp3", fh, "audio/mpeg")}
                data = {"mode": "listen"}
                r = requests.post(
                    f"{base_url}/api/sessions/{sid}/clip",
                    files=files,
                    data=data,
                    timeout=120,
                )
            assert r.status_code == 200, r.text
            body = r.json()
            song = body["song"]
            assert song["identified"] is False, f"listen mode should not identify: {song}"
            assert song["refinement_level"] == 0
            # Whisper transcript should still come through (file has a short spoken intro)
            # Allow empty for noisy environments but log
            assert "transcript_added" in body
        finally:
            requests.delete(f"{base_url}/api/sessions/{sid}", timeout=15)

    def test_refine_song(self, base_url):
        assert TestClipPipeline.song_id, "Need a song id from earlier test"
        r = requests.post(
            f"{base_url}/api/songs/{TestClipPipeline.song_id}/refine",
            timeout=120,
        )
        assert r.status_code == 200, r.text
        song = r.json()
        assert song["refinement_level"] == 2
        assert song["id"] == TestClipPipeline.song_id
        assert not _has_mongo_id(song)

    def test_get_song_ok(self, base_url):
        r = requests.get(
            f"{base_url}/api/songs/{TestClipPipeline.song_id}", timeout=15
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["id"] == TestClipPipeline.song_id
        assert not _has_mongo_id(body)

    def test_get_song_404(self, base_url):
        r = requests.get(f"{base_url}/api/songs/not-a-real-song-id", timeout=15)
        assert r.status_code == 404


# ---------- Session deletion cascades to songs ----------
class TestSessionDeletionCascades:
    def test_delete_session_removes_songs(self, base_url, sample_audio_path):
        # Create session
        r = requests.post(f"{base_url}/api/sessions", json={"name": "TEST_cascade"}, timeout=15)
        assert r.status_code == 200
        sid = r.json()["id"]

        # Add a song via clip upload
        with open(sample_audio_path, "rb") as fh:
            files = {"audio": ("sample.mp3", fh, "audio/mpeg")}
            r = requests.post(
                f"{base_url}/api/sessions/{sid}/clip",
                files=files,
                data={"mode": "identify"},
                timeout=120,
            )
        assert r.status_code == 200
        song_id = r.json()["song"]["id"]

        # Delete session
        r = requests.delete(f"{base_url}/api/sessions/{sid}", timeout=15)
        assert r.status_code == 200, r.text
        assert r.json().get("deleted") is True

        # Session should be gone
        assert requests.get(f"{base_url}/api/sessions/{sid}", timeout=15).status_code == 404
        # Song should be gone
        assert requests.get(f"{base_url}/api/songs/{song_id}", timeout=15).status_code == 404


# ---------- Iteration 2: clip_urls + static uploads ----------
class TestClipUrlsAndUploads:
    """Verify clip_urls population, static /api/uploads serving, and on-disk cleanup."""

    session_id: str = ""
    song_id: str = ""
    clip_urls: List[str] = []

    @classmethod
    def setup_class(cls):
        r = requests.post(
            "https://song-notate.preview.emergentagent.com/api/sessions",
            json={"name": "TEST_clip_urls"},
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

    def test_first_clip_has_clip_urls_len_1(self, base_url, sample_audio_path):
        with open(sample_audio_path, "rb") as fh:
            files = {"audio": ("sample.mp3", fh, "audio/mpeg")}
            r = requests.post(
                f"{base_url}/api/sessions/{self.session_id}/clip",
                files=files,
                data={"mode": "identify"},
                timeout=120,
            )
        assert r.status_code == 200, r.text
        song = r.json()["song"]
        assert "clip_urls" in song, f"clip_urls missing in SongOut: {song}"
        urls = song["clip_urls"]
        assert isinstance(urls, list) and len(urls) == 1, f"Expected 1 clip_url, got: {urls}"
        # Verify URL format: /api/uploads/{song_id}/{filename}
        prefix = f"/api/uploads/{song['id']}/"
        assert urls[0].startswith(prefix), f"clip_url format wrong: {urls[0]}"
        TestClipUrlsAndUploads.song_id = song["id"]
        TestClipUrlsAndUploads.clip_urls = urls
        assert not _has_mongo_id(r.json())

    def test_second_clip_same_song_appends_clip_urls(self, base_url, sample_audio_path):
        with open(sample_audio_path, "rb") as fh:
            files = {"audio": ("sample.mp3", fh, "audio/mpeg")}
            r = requests.post(
                f"{base_url}/api/sessions/{self.session_id}/clip",
                files=files,
                data={"mode": "identify"},
                timeout=120,
            )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["new_song_started"] is False
        song = body["song"]
        assert song["id"] == TestClipUrlsAndUploads.song_id
        urls = song["clip_urls"]
        assert len(urls) == 2, f"Expected clip_urls length 2, got {len(urls)}: {urls}"
        prefix = f"/api/uploads/{song['id']}/"
        for u in urls:
            assert u.startswith(prefix), f"Bad clip_url: {u}"
        # All filenames unique
        assert len(set(urls)) == 2
        TestClipUrlsAndUploads.clip_urls = urls

    def test_get_session_returns_clip_urls(self, base_url):
        r = requests.get(f"{base_url}/api/sessions/{self.session_id}", timeout=15)
        assert r.status_code == 200
        body = r.json()
        assert len(body["songs"]) == 1
        song = body["songs"][0]
        assert song["id"] == TestClipUrlsAndUploads.song_id
        assert len(song["clip_urls"]) == 2
        assert sorted(song["clip_urls"]) == sorted(TestClipUrlsAndUploads.clip_urls)
        assert not _has_mongo_id(body)

    def test_get_song_returns_clip_urls(self, base_url):
        r = requests.get(f"{base_url}/api/songs/{self.song_id}", timeout=15)
        assert r.status_code == 200
        song = r.json()
        assert len(song["clip_urls"]) == 2
        assert sorted(song["clip_urls"]) == sorted(TestClipUrlsAndUploads.clip_urls)

    def test_static_clip_route_serves_audio_external(self, base_url):
        clip_path = TestClipUrlsAndUploads.clip_urls[0]
        r = requests.get(f"{base_url}{clip_path}", timeout=30)
        assert r.status_code == 200, f"Expected 200, got {r.status_code}: {r.text[:200]}"
        # Should be audio bytes; non-empty content
        assert len(r.content) > 1000, f"Audio body suspiciously small: {len(r.content)} bytes"
        # Roughly equal to source size (1.5MB)
        assert len(r.content) > 100_000

    def test_static_clip_route_serves_audio_internal(self, internal_url):
        clip_path = TestClipUrlsAndUploads.clip_urls[0]
        r = requests.get(f"{internal_url}{clip_path}", timeout=30)
        assert r.status_code == 200
        assert len(r.content) > 100_000

    def test_static_clip_route_404_bogus_song(self, base_url):
        r = requests.get(f"{base_url}/api/uploads/not-a-song-id/nope.mp3", timeout=15)
        assert r.status_code == 404

    def test_static_clip_route_404_bogus_filename(self, base_url):
        r = requests.get(
            f"{base_url}/api/uploads/{self.song_id}/does-not-exist.mp3", timeout=15
        )
        assert r.status_code == 404


class TestSessionDeleteRemovesClipFiles:
    """Spec: DELETE /api/sessions/{id} removes clip files; subsequent GET on clip URL -> 404."""

    def test_delete_removes_disk_files(self, base_url, sample_audio_path):
        # Create session + upload
        r = requests.post(f"{base_url}/api/sessions", json={"name": "TEST_disk_cleanup"}, timeout=15)
        assert r.status_code == 200
        sid = r.json()["id"]

        with open(sample_audio_path, "rb") as fh:
            files = {"audio": ("sample.mp3", fh, "audio/mpeg")}
            r = requests.post(
                f"{base_url}/api/sessions/{sid}/clip",
                files=files,
                data={"mode": "identify"},
                timeout=120,
            )
        assert r.status_code == 200
        song = r.json()["song"]
        clip_url = song["clip_urls"][0]

        # Sanity: clip is fetchable BEFORE delete
        assert requests.get(f"{base_url}{clip_url}", timeout=30).status_code == 200

        # Delete session
        rd = requests.delete(f"{base_url}/api/sessions/{sid}", timeout=15)
        assert rd.status_code == 200
        assert rd.json().get("deleted") is True

        # Clip should now 404 (file removed from disk)
        r404 = requests.get(f"{base_url}{clip_url}", timeout=15)
        assert r404.status_code == 404, (
            f"Expected 404 after session delete, got {r404.status_code}"
        )


# ---------- Internal vs External /api prefix parity ----------
class TestApiPrefixRouting:
    def test_internal_and_external_sessions(self, base_url, internal_url):
        # Create via internal
        r_int = requests.post(f"{internal_url}/api/sessions", json={"name": "TEST_prefix"}, timeout=15)
        assert r_int.status_code == 200, r_int.text
        sid = r_int.json()["id"]

        # Should be visible via external
        r_ext = requests.get(f"{base_url}/api/sessions/{sid}", timeout=15)
        assert r_ext.status_code == 200, r_ext.text
        assert r_ext.json()["session"]["id"] == sid

        # Cleanup
        requests.delete(f"{base_url}/api/sessions/{sid}", timeout=15)
