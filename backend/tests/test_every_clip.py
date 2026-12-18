"""Item 0.9: every clip is transcribed, lyrics only grow, no chart while recording."""
import io
import uuid
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi import UploadFile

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

    async def test_song_recognition_keeps_its_schedule(self):
        acr = MagicMock(return_value=None)
        with patch.object(server, "acrcloud_identify", new=acr):
            await self.send("true", mode="identify")
            for _ in range(5):
                await self.send("false", mode="identify")
        # clip 1, then clips 3 and 6
        self.assertEqual(acr.call_count, 3)


# The parent class's own tests would run twice via this import; hide them here.
for _name in [n for n in dir(base.ClipUploadIdempotencyTests) if n.startswith("test_")]:
    setattr(EveryClipTests, _name, None)
