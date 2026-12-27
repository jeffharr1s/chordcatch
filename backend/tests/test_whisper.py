import asyncio
import os
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

os.environ.setdefault("MONGO_URL", "mongodb://127.0.0.1:27017")
os.environ.setdefault("DB_NAME", "chordcatch_test")

import server


class WhisperTranscribeTests(unittest.TestCase):
    def test_asks_whisper_for_english(self):
        # Without a language, Whisper guesses per clip and sometimes
        # "hears" Korean or Japanese in music (item 0.4 in PLAN.md).
        create = AsyncMock(return_value=SimpleNamespace(text=" hello "))
        fake_client = SimpleNamespace(
            audio=SimpleNamespace(transcriptions=SimpleNamespace(create=create))
        )
        with tempfile.NamedTemporaryFile(suffix=".webm", delete=False) as fh:
            fh.write(b"fake audio")
            path = fh.name
        try:
            with patch.object(
                server, "current_transcriber", new=AsyncMock(return_value=server.TRANSCRIBERS[0])
            ), patch.object(server, "AsyncOpenAI", return_value=fake_client):
                text = asyncio.run(server.whisper_transcribe(path))
        finally:
            os.unlink(path)

        self.assertEqual(text, "hello")
        self.assertEqual(create.call_args.kwargs.get("language"), "en")


if __name__ == "__main__":
    unittest.main()
