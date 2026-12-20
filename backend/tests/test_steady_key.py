"""Item 0.9c: the key comes from the whole song so far, not from one clip."""
import unittest
from unittest.mock import patch

import server
from tests import test_clip_upload_idempotency as base
from tests.test_every_clip import EveryClipTests

# Which of the 12 notes (C, C#, D, ...) a stretch of music holds, loudest = 1.
C_MAJOR = [1.0, 0, 0.6, 0, 0.8, 0.7, 0, 0.9, 0, 0.6, 0, 0.5]  # C D E F G A B
A_MINOR = [0.8, 0, 0.5, 0, 0.9, 0.6, 0, 0.5, 0, 1.0, 0, 0.4]  # A B C D E F G


class SettleKeyTests(unittest.TestCase):
    def test_picks_the_key_the_notes_fit(self):
        self.assertEqual(server.settle_key(C_MAJOR, None), "C")

    def test_silence_changes_nothing(self):
        self.assertIsNone(server.settle_key([0.0] * 12, None))
        self.assertEqual(server.settle_key([0.0] * 12, "G"), "G")

    def test_a_close_call_keeps_the_current_key(self):
        # Blend C major and A minor until the two keys score almost the same.
        def blend(w):
            return [w * a + (1 - w) * b for a, b in zip(C_MAJOR, A_MINOR)]

        def gap(w):
            scores = server.key_scores(blend(w))
            return abs(scores["C"] - scores["Am"])

        both = blend(min((w / 100 for w in range(101)), key=gap))
        self.assertLess(gap(min((w / 100 for w in range(101)), key=gap)), server.KEY_SWITCH_MARGIN)
        # Whichever of the two it already says, it stays.
        self.assertEqual(server.settle_key(both, "C"), "C")
        self.assertEqual(server.settle_key(both, "Am"), "Am")

    def test_a_clear_winner_replaces_the_current_key(self):
        self.assertEqual(server.settle_key(C_MAJOR, "F#"), "C")


class AnalyzeHarmonyTests(unittest.TestCase):
    def test_a_clip_with_nan_notes_is_skipped(self):
        import numpy as np

        bad = np.full((12, 50), np.nan)
        with patch("librosa.load", return_value=(np.ones(22050), 22050)), patch(
            "librosa.feature.chroma_cqt", return_value=bad
        ):
            self.assertEqual(server.analyze_harmony("x.wav"), (None, None))


class SteadyKeyTests(EveryClipTests):
    # Reuses the in-memory database from the clip tests (their own tests run again; harmless).

    async def send_with(self, chroma, new_song="false"):
        with patch.object(server, "analyze_harmony", return_value=(chroma, "C")):
            return await self.send(new_song)

    async def test_one_odd_clip_does_not_move_the_key(self):
        first = await self.send_with(C_MAJOR, "true")
        self.assertEqual(first.song.key_guess, "C")
        for _ in range(4):
            await self.send_with(C_MAJOR)
        # A single clip that on its own says F# major.
        odd = [0, 1.0, 0, 0.6, 0, 0.8, 0.7, 0, 0.9, 0, 0.6, 0]
        result = await self.send_with(odd)
        self.assertEqual(result.song.key_guess, "C")
        # ...and every clip, including the odd one, went into the running total.
        total = self.songs.docs[first.song.id]["chroma_total"]
        expected = [5 * a + b for a, b in zip(C_MAJOR, odd)]
        self.assertEqual(total, expected)

    async def test_a_clip_with_no_harmony_leaves_the_key_alone(self):
        await self.send_with(C_MAJOR, "true")
        result = await self.send_with(None)
        self.assertEqual(result.song.key_guess, "C")

    async def test_a_song_saved_before_this_change_starts_its_total(self):
        first = await self.send_with(C_MAJOR, "true")
        del self.songs.docs[first.song.id]["chroma_total"]
        result = await self.send_with(C_MAJOR)
        self.assertEqual(result.song.key_guess, "C")
        self.assertEqual(self.songs.docs[first.song.id]["chroma_total"], C_MAJOR)

    async def test_the_running_total_is_not_sent_to_the_app(self):
        result = await self.send_with(C_MAJOR, "true")
        self.assertNotIn("chroma_total", result.song.model_dump())
