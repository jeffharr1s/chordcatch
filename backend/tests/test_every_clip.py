"""Item 0.9: every clip is transcribed, lyrics only grow, no chart while recording."""
import io
import json
import unittest
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import httpx
from anthropic import APIStatusError
from fastapi import HTTPException, UploadFile

import server
from tests import test_clip_upload_idempotency as base


class EveryClipTests(base.ClipUploadIdempotencyTests):
    # Reuses the in-memory db setup from the idempotency tests.

    async def send(self, new_song, mode="listen"):
        return await server.upload_clip(
            "session", UploadFile(file=io.BytesIO(uuid.uuid4().bytes), filename="t.m4a"),
            mode, new_song, uuid.uuid4(),
        )

    async def test_every_clip_is_transcribed_and_appended_as_a_line(self):
        whisper = AsyncMock(side_effect=["line one", "", "line two", "line three"])
        with patch.object(server, "whisper_transcribe", new=whisper):
            await self.send("true")
            for _ in range(3):
                result = await self.send("false")
        self.assertEqual(whisper.await_count, 4)
        self.assertEqual(result.song.raw_lyrics, "line one\nline two\nline three")
        self.assertEqual(result.transcript_added, "line three")

    async def test_no_chord_chart_while_recording(self):
        chart = AsyncMock(return_value={"key": "C", "sections": [{"section": "V", "lines": []}]})
        with patch.object(server, "generate_chord_chart", new=chart):
            await self.send("true")
            for _ in range(3):
                result = await self.send("false")
        chart.assert_not_awaited()
        self.assertEqual(result.song.chart, [])

    async def test_new_lyrics_retire_an_old_chart(self):
        # A song charted by the old code (or Re-structure) gets more clips:
        # the stale chart must go, or it hides the new raw lines.
        first = await self.send("true")
        self.songs.docs[first.song.id]["chart"] = [
            {"section": "Verse", "lines": [{"chords": "Em", "lyrics": "old words"}]}
        ]
        with patch.object(server, "whisper_transcribe", new=AsyncMock(return_value="")):
            silent = await self.send("false")
        self.assertEqual(len(silent.song.chart), 1)  # nothing new heard: keep it
        result = await self.send("false")
        self.assertEqual(result.song.chart, [])
        self.assertTrue(result.song.raw_lyrics.endswith("\nlyrics"))

    async def test_a_second_recording_leaves_the_first_song_alone(self):
        # Item 0.9b: the app marks the first clip of every recording as a new song.
        whisper = AsyncMock(side_effect=["one a", "one b", "two a", "two b"])
        with patch.object(server, "whisper_transcribe", new=whisper):
            await self.send("true")
            first = (await self.send("false")).song
            await self.send("true")
            second = (await self.send("false")).song
        self.assertNotEqual(first.id, second.id)
        self.assertEqual((first.order, second.order), (0, 1))
        saved = self.songs.docs[first.id]
        self.assertEqual((saved["raw_lyrics"], saved["clip_count"]), ("one a\none b", 2))
        self.assertEqual((second.raw_lyrics, second.clip_count), ("two a\ntwo b", 2))

    async def test_undo_puts_back_what_restructure_replaced(self):
        first = await self.send("true")
        song_id = first.song.id
        bad = {"key": "C", "sections": [{"section": "Fragment", "lines": [{"chords": "", "lyrics": "no music"}]}]}
        with patch.object(server, "generate_chord_chart", new=AsyncMock(return_value=bad)):
            refined = await server.refine_song(song_id)
        self.assertTrue(refined.can_undo)
        undone = await server.undo_restructure(song_id)
        self.assertEqual((undone.chart, undone.refinement_level), ([], 0))
        self.assertEqual(undone.raw_lyrics, "lyrics")
        self.assertFalse(undone.can_undo)
        self.assertGreaterEqual(undone.updated_at, refined.updated_at)  # the app drops older ones
        with self.assertRaises(HTTPException) as again:
            await server.undo_restructure(song_id)
        self.assertEqual(again.exception.status_code, 409)

    async def test_undo_after_restructuring_twice_returns_to_the_start(self):
        first = await self.send("true")
        chart = {"key": "C", "sections": [{"section": "V", "lines": [{"chords": "C", "lyrics": "x"}]}]}
        with patch.object(server, "generate_chord_chart", new=AsyncMock(return_value=chart)):
            await server.refine_song(first.song.id)
            await server.refine_song(first.song.id)
        undone = await server.undo_restructure(first.song.id)
        self.assertEqual((undone.chart, undone.refinement_level), ([], 0))

    async def test_new_lyrics_drop_the_undo(self):
        # The saved chart no longer matches the lyrics once more words arrive.
        first = await self.send("true")
        chart = {"key": "C", "sections": [{"section": "V", "lines": [{"chords": "C", "lyrics": "x"}]}]}
        with patch.object(server, "generate_chord_chart", new=AsyncMock(return_value=chart)):
            await server.refine_song(first.song.id)
        result = await self.send("false")
        self.assertFalse(result.song.can_undo)

    async def test_song_recognition_keeps_its_schedule(self):
        recognised = []
        clip = 0

        def acr(_path):
            recognised.append(clip)

        with patch.object(server, "acrcloud_identify", side_effect=acr):
            for clip in range(1, 7):
                await self.send("true" if clip == 1 else "false", mode="identify")
        self.assertEqual(recognised, [1, 3, 6])


# The parent class's own tests would run twice via this import; hide them here.
for _name in [n for n in dir(base.ClipUploadIdempotencyTests) if n.startswith("test_")]:
    setattr(EveryClipTests, _name, None)


class RestructureKeepsChartTests(unittest.IsolatedAsyncioTestCase):
    """A failed Re-structure must leave the saved chart alone and say why."""

    OLD_CHART = [{"section": "Verse", "lines": [{"chords": "Em", "lyrics": "old words"}]}]
    GOOD_REPLY = json.dumps(
        {"key": "G", "sections": [{"section": "Chorus", "lines": [{"chords": "G", "lyrics": "new"}]}]}
    )

    async def refine(self, reply=None, stop_reason="end_turn", error=None, key="test-key"):
        songs = base.Collection()
        songs.docs["song"] = {
            "id": "song", "session_id": "session", "raw_lyrics": "la la",
            "chart": self.OLD_CHART, "refinement_level": 2,
        }
        create = AsyncMock(side_effect=error, return_value=SimpleNamespace(
            content=[SimpleNamespace(type="text", text=reply)], stop_reason=stop_reason,
        ))
        claude = SimpleNamespace(messages=SimpleNamespace(create=create))
        with patch.object(server, "db", SimpleNamespace(songs=songs)), patch.object(
            server, "ANTHROPIC_API_KEY", key
        ), patch.object(server, "AsyncAnthropic", return_value=claude):
            try:
                await server.refine_song("song")
                failure = None
            except HTTPException as e:
                failure = e
        return songs.docs["song"]["chart"], failure

    async def test_good_reply_replaces_the_chart(self):
        chart, failure = await self.refine(self.GOOD_REPLY)
        self.assertIsNone(failure)
        self.assertEqual(chart[0]["section"], "Chorus")

    async def test_failures_keep_the_old_chart(self):
        cases = {
            "cut off": dict(reply=self.GOOD_REPLY[:40], stop_reason="max_tokens"),
            "cut off but still valid": dict(reply=self.GOOD_REPLY, stop_reason="max_tokens"),
            "not JSON": dict(reply="Sorry, I can't do that."),
            "JSON but not an object": dict(reply="[]"),
            "no sections": dict(reply='{"key": "G", "sections": []}'),
            "API error": dict(error=RuntimeError("secret detail")),
        }
        for name, kwargs in cases.items():
            with self.subTest(name):
                chart, failure = await self.refine(**kwargs)
                self.assertEqual(chart, self.OLD_CHART)
                self.assertEqual(failure.status_code, 502)
                self.assertNotIn("secret", failure.detail)

    async def test_refusals_say_what_to_do(self):
        def refused(status, message):
            response = httpx.Response(status, request=httpx.Request("POST", "http://claude.test"))
            return APIStatusError(message, response=response, body=None)

        cases = {
            "out of credit": refused(400, "Your credit balance is too low to access the Anthropic API."),
            "backend/.env": refused(401, "invalid x-api-key"),
            "Try again": refused(429, "rate limited"),
        }
        for expected, error in cases.items():
            with self.subTest(expected):
                chart, failure = await self.refine(error=error)
                self.assertEqual(chart, self.OLD_CHART)
                self.assertIn(expected, failure.detail)

    async def test_missing_key_says_so(self):
        chart, failure = await self.refine(self.GOOD_REPLY, key="")
        self.assertEqual(chart, self.OLD_CHART)
        self.assertEqual(failure.status_code, 503)
        self.assertIn("ANTHROPIC_API_KEY", failure.detail)
