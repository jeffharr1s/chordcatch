import os
import unittest
from unittest.mock import patch

os.environ.setdefault("MONGO_URL", "mongodb://127.0.0.1:27017")
os.environ.setdefault("DB_NAME", "chordcatch_test")

import server


class WarmUpTests(unittest.TestCase):
    def test_runs_both_analyses_on_a_real_file_then_removes_it(self):
        seen = []

        def record(path):
            seen.append((path, os.path.getsize(path) > 0))

        with patch.object(server, "detect_bpm", side_effect=record), \
                patch.object(server, "analyze_harmony", side_effect=record):
            server.warm_up_audio()
        self.assertEqual([existed for _, existed in seen], [True, True])
        self.assertFalse(os.path.exists(seen[0][0]))

    def test_a_failure_does_not_stop_the_server(self):
        with patch.object(server, "detect_bpm", side_effect=RuntimeError("no audio")):
            server.warm_up_audio()


if __name__ == "__main__":
    unittest.main()
