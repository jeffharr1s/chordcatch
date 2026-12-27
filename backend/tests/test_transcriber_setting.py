"""Settings: choose which service turns audio into lyrics."""
import os
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

os.environ.setdefault("MONGO_URL", "mongodb://127.0.0.1:27017")
os.environ.setdefault("DB_NAME", "chordcatch_test")

from fastapi import HTTPException

import server


class FakeSettings:
    def __init__(self):
        self.doc = None

    async def find_one(self, _query):
        return self.doc

    async def update_one(self, _query, change, upsert=False):
        self.doc = {**(self.doc or {}), **change["$set"]}


class TranscriberSettingTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.settings = FakeSettings()
        self.use(db=SimpleNamespace(settings=self.settings),
                 OPENAI_API_KEY="openai-key", GROQ_API_KEY="groq-key")

    def use(self, **values):
        for name, value in values.items():
            p = patch.object(server, name, value)
            p.start()
            self.addCleanup(p.stop)

    async def choose(self, option_id):
        return await server.set_transcriber(server.TranscriberChoice(id=option_id))

    async def transcribe(self):
        create = AsyncMock(return_value=SimpleNamespace(text="hello"))
        client = SimpleNamespace(audio=SimpleNamespace(transcriptions=SimpleNamespace(create=create)))
        with tempfile.NamedTemporaryFile(suffix=".webm", delete=False) as fh:
            fh.write(b"audio")
        self.addCleanup(os.unlink, fh.name)
        with patch.object(server, "AsyncOpenAI", return_value=client) as make:
            text = await server.whisper_transcribe(fh.name)
        return text, make, create

    async def test_lists_options_with_cost_and_never_the_keys(self):
        out = await server.get_transcriber()
        self.assertEqual(out.selected, "groq-turbo")
        self.assertTrue(all(o.cost_per_hour > 0 and o.available for o in out.options))
        self.assertNotIn("groq-key", out.model_dump_json())
        self.assertNotIn("openai-key", out.model_dump_json())

    async def test_each_choice_calls_its_own_service_model_and_key(self):
        for option_id, model, key, host in [
            ("groq-turbo", "whisper-large-v3-turbo", "groq-key", "api.groq.com"),
            ("groq-large", "whisper-large-v3", "groq-key", "api.groq.com"),
            ("openai-mini", "gpt-4o-mini-transcribe", "openai-key", None),
            ("openai-whisper", "whisper-1", "openai-key", None),
        ]:
            with self.subTest(option_id):
                self.assertEqual((await self.choose(option_id)).selected, option_id)
                text, make, create = await self.transcribe()
                self.assertEqual(text, "hello")
                self.assertEqual(create.call_args.kwargs["model"], model)
                self.assertEqual(create.call_args.kwargs["language"], "en")
                self.assertEqual(make.call_args.kwargs["api_key"], key)
                base_url = make.call_args.kwargs["base_url"]
                self.assertTrue(base_url is None if host is None else host in base_url)

    async def test_rejects_unknown_or_keyless_choice(self):
        self.use(GROQ_API_KEY="")
        for option_id in ("nonsense", "groq-turbo"):
            with self.subTest(option_id), self.assertRaises(HTTPException) as caught:
                await self.choose(option_id)
            self.assertEqual(caught.exception.status_code, 400)
        self.assertIsNone(self.settings.doc)

    async def test_without_a_groq_key_openai_still_works(self):
        self.use(GROQ_API_KEY="")
        out = await server.get_transcriber()
        self.assertTrue(out.selected.startswith("openai"))

    async def test_no_keys_means_no_call(self):
        self.use(GROQ_API_KEY="", OPENAI_API_KEY="")
        self.assertIsNone((await server.get_transcriber()).selected)
        text, make, _ = await self.transcribe()
        self.assertEqual(text, "")
        make.assert_not_called()


if __name__ == "__main__":
    unittest.main()
