import asyncio
import copy
import io
import os
import tempfile
import unittest
import uuid
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

os.environ.setdefault("MONGO_URL", "mongodb://127.0.0.1:27017")
os.environ.setdefault("DB_NAME", "chordcatch_test")

from fastapi import HTTPException, UploadFile
from httpx import ASGITransport, AsyncClient
from pymongo.errors import DuplicateKeyError

import server


class Collection:
    def __init__(self):
        self.docs = {}

    async def insert_one(self, doc):
        if doc["_id"] in self.docs:
            raise DuplicateKeyError("duplicate key")
        self.docs[doc["_id"]] = dict(doc)

    async def find_one(self, query, projection=None, sort=None):
        if "_id" in query:
            return copy.deepcopy(self.docs.get(query["_id"]))
        if "id" in query:
            return copy.deepcopy(self.docs.get(query["id"]))
        for doc in reversed(list(self.docs.values())):
            if doc.get("session_id") != query.get("session_id"):
                continue
            for key in query:
                if key.startswith("processed_clips."):
                    if key.split(".", 1)[1] not in doc.get("processed_clips", {}):
                        break
            else:
                return copy.deepcopy(doc)
        return None

    async def update_one(self, query, update, upsert=False):
        if "_id" in query:
            doc = self.docs.get(query["_id"])
            if doc is None:
                return SimpleNamespace(matched_count=0)
            doc.update(update["$set"])
            return SimpleNamespace(matched_count=1)
        doc = self.docs.setdefault(query["id"], {})
        for key, value in update["$set"].items():
            if key.startswith("processed_clips."):
                clip_id = key.split(".", 1)[1]
                doc.setdefault("processed_clips", {})[clip_id] = copy.deepcopy(value)
            else:
                doc[key] = copy.deepcopy(value)
        return SimpleNamespace(matched_count=1)


class ClipUploadIdempotencyTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.sessions = Collection()
        self.sessions.docs["session"] = {"id": "session"}
        self.songs = Collection()
        self.jobs = Collection()
        self.stack = [
            patch.object(server, "db", SimpleNamespace(
                sessions=self.sessions, songs=self.songs, clip_uploads=self.jobs
            )),
            patch.object(server, "UPLOAD_DIR", Path(self.tmp.name)),
            patch.object(server, "detect_bpm", return_value=None),
            patch.object(server, "analyze_harmony", return_value=(None, None)),
            patch.object(server, "whisper_transcribe", new=AsyncMock(return_value="lyrics")),
            patch.object(server, "generate_chord_chart", new=AsyncMock(
                return_value={"key": None, "sections": []}
            )),
        ]
        for item in self.stack:
            item.start()
            self.addCleanup(item.stop)

    async def upload(self, clip_id, content=b"audio", new_song="true"):
        return await server.upload_clip(
            "session", UploadFile(file=io.BytesIO(content), filename="test.m4a"),
            "listen", new_song, clip_id,
        )

    async def test_lost_response_and_retry_do_not_create_another_song(self):
        clip_id = uuid.uuid4()
        first = await self.upload(clip_id)
        status = await server.get_clip_upload_status("session", clip_id)
        self.assertEqual(self.jobs.docs[f"session:{clip_id}"]["status"], "completed")
        await self.upload(uuid.uuid4())
        retry = await self.upload(clip_id)
        self.assertEqual(status.status, "completed")
        self.assertEqual(retry.song.id, first.song.id)
        self.assertEqual(retry.model_dump(), first.model_dump())
        self.assertEqual(len(self.songs.docs), 2)
        self.assertEqual(retry.song.clip_count, 1)
        with self.assertRaises(HTTPException) as error:
            await self.upload(clip_id, b"different")
        self.assertEqual(error.exception.status_code, 409)

    async def test_http_status_and_duplicate_upload(self):
        clip_id = str(uuid.uuid4())
        async with AsyncClient(
            transport=ASGITransport(app=server.app), base_url="http://test"
        ) as client:
            response = await client.post(
                "/api/sessions/session/clip",
                data={"clip_id": clip_id, "mode": "listen", "new_song": "true"},
                files={"audio": ("test.m4a", b"audio", "audio/m4a")},
            )
            self.assertEqual(response.status_code, 200)
            status = await client.get(f"/api/sessions/session/clips/{clip_id}/status")
            self.assertEqual(status.status_code, 200)
            self.assertEqual(status.json()["status"], "completed")
            retry = await client.post(
                "/api/sessions/session/clip",
                data={"clip_id": clip_id, "mode": "listen", "new_song": "true"},
                files={"audio": ("test.m4a", b"audio", "audio/m4a")},
            )
            self.assertEqual(retry.json(), response.json())
            self.assertEqual(len(self.songs.docs), 1)

    async def test_retry_while_processing_does_not_run_a_second_upload(self):
        started = asyncio.Event()
        release = asyncio.Event()

        async def slow_transcription(_):
            started.set()
            await release.wait()
            return "lyrics"

        clip_id = uuid.uuid4()
        with patch.object(server, "whisper_transcribe", side_effect=slow_transcription):
            first = asyncio.create_task(self.upload(clip_id))
            await started.wait()
            self.assertEqual(
                (await server.get_clip_upload_status("session", clip_id)).status,
                "processing",
            )
            with self.assertRaises(HTTPException) as error:
                await self.upload(clip_id)
            self.assertEqual(error.exception.status_code, 409)
            release.set()
            await first
        self.assertEqual(len(self.songs.docs), 1)

    async def test_commit_with_lost_database_response_is_reconciled(self):
        clip_id = uuid.uuid4()
        original_update = self.songs.update_one

        async def committed_then_disconnected(*args, **kwargs):
            await original_update(*args, **kwargs)
            raise ConnectionError("response lost after commit")

        with patch.object(self.songs, "update_one", side_effect=committed_then_disconnected):
            with self.assertLogs("chordcatch", level="ERROR"):
                with self.assertRaises(ConnectionError):
                    await self.upload(clip_id)
        status = await server.get_clip_upload_status("session", clip_id)
        self.assertEqual(status.status, "completed")
        self.assertEqual((await self.upload(clip_id)).song.id, status.result.song.id)
        self.assertEqual(len(self.songs.docs), 1)

    async def test_failed_processing_remains_uncertain_and_is_not_replayed(self):
        clip_id = uuid.uuid4()
        with patch.object(server, "whisper_transcribe", side_effect=RuntimeError("failed")):
            with self.assertLogs("chordcatch", level="ERROR"):
                with self.assertRaises(RuntimeError):
                    await self.upload(clip_id)
        self.assertEqual(
            (await server.get_clip_upload_status("session", clip_id)).status,
            "uncertain",
        )
        with self.assertRaises(HTTPException) as error:
            await self.upload(clip_id)
        self.assertEqual(error.exception.status_code, 409)
        self.assertEqual(len(self.songs.docs), 0)

    async def test_missing_completion_marker_is_not_reported_as_completed(self):
        clip_id = uuid.uuid4()
        result = await self.upload(clip_id)
        self.songs.docs[result.song.id]["processed_clips"].clear()
        status = await server.get_clip_upload_status("session", clip_id)
        self.assertEqual(status.status, "uncertain")
        self.assertIsNone(status.result)

    async def test_concurrent_uploads_preserve_each_completion_marker(self):
        initial_id = uuid.uuid4()
        initial = await self.upload(initial_id)
        first_id, second_id = uuid.uuid4(), uuid.uuid4()
        original_update = self.songs.update_one
        all_ready = asyncio.Event()
        updates = 0

        async def update_together(*args, **kwargs):
            nonlocal updates
            updates += 1
            if updates == 3:
                all_ready.set()
            await asyncio.wait_for(all_ready.wait(), timeout=2)
            return await original_update(*args, **kwargs)

        with patch.object(self.songs, "update_one", side_effect=update_together):
            await asyncio.gather(
                self.upload(first_id, new_song="false"),
                self.upload(second_id, new_song="false"),
                self.upload(None, new_song="false"),
            )

        markers = self.songs.docs[initial.song.id]["processed_clips"]
        self.assertEqual(set(markers), {str(initial_id), str(first_id), str(second_id)})
        for clip_id, new_song in (
            (initial_id, "true"), (first_id, "false"), (second_id, "false")
        ):
            status = await server.get_clip_upload_status("session", clip_id)
            self.assertEqual(status.status, "completed")
            retry = await self.upload(clip_id, new_song=new_song)
            self.assertEqual(retry.song.id, initial.song.id)

    async def test_refine_does_not_remove_a_concurrently_uploaded_clip(self):
        first = await self.upload(uuid.uuid4())
        clip_id = uuid.uuid4()
        started = asyncio.Event()
        release = asyncio.Event()

        async def slow_chart(**kwargs):
            started.set()
            await release.wait()
            return {"key": None, "sections": []}

        with patch.object(server, "generate_chord_chart", side_effect=slow_chart):
            refining = asyncio.create_task(server.refine_song(first.song.id))
            await started.wait()
            await self.upload(clip_id, new_song="false")
            release.set()
            await refining

        status = await server.get_clip_upload_status("session", clip_id)
        self.assertEqual(status.status, "completed")
        self.assertEqual(self.songs.docs[first.song.id]["clip_count"], 2)


if __name__ == "__main__":
    unittest.main()
