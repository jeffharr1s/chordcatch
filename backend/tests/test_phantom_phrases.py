import os
import unittest

os.environ.setdefault("MONGO_URL", "mongodb://127.0.0.1:27017")
os.environ.setdefault("DB_NAME", "chordcatch_test")

import server

strip = server.strip_phantom_phrases


class StripPhantomPhrasesTests(unittest.TestCase):
    # Item 0.5: on music or silence Whisper invents video-caption text.

    def test_drops_whole_junk_clip(self):
        self.assertEqual(strip("Thank you for watching!"), "")
        self.assertEqual(strip("Thanks for watching."), "")
        self.assertEqual(strip("Please subscribe to my channel."), "")

    def test_drops_thank_you_variants(self):
        # Seen live 2026-12-24: "thank you for listening" got through.
        for junk in (
            "Thank you for listening.",
            "Thanks for listening!",
            "Thank you so much for listening.",
            "Thank you very much for watching.",
            "Thank you all for watching",
            "Thanks everyone for watching.",
        ):
            self.assertEqual(strip(junk), "", junk)

    def test_keeps_real_thank_you_lyrics(self):
        for lyric in ("Thank you for the music", "Thank you", "I was listening for your car"):
            self.assertEqual(strip(lyric), lyric)

    def test_keeps_real_lines_around_junk(self):
        text = (
            "She's going to be a great partner. Thank you for watching! "
            "If you find the video useful, please like, share and subscribe."
        )
        self.assertEqual(strip(text), "She's going to be a great partner.")

    def test_drops_non_latin_leftovers(self):
        text = "ご視聴ありがとうございました Thank you for watching. Let it be."
        self.assertEqual(strip(text), "Let it be.")
        self.assertEqual(strip("시청 해주셔서 감사합니다."), "")

    def test_keeps_lyrics_that_share_words(self):
        for line in [
            "I'm watching you, you're watching me.",
            "I subscribe to your love.",
            "Thank you for the music.",
        ]:
            self.assertEqual(strip(line), line)

    def test_empty(self):
        self.assertEqual(strip(""), "")


if __name__ == "__main__":
    unittest.main()
