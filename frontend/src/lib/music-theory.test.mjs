import assert from "node:assert/strict";
import test from "node:test";

import {
  findCurrentChartIndex,
  getChartProgression,
  getNextChartChord,
  getScaleNotes,
  parseKey,
} from "./music-theory.ts";

test("parses major, minor, and flat keys", () => {
  assert.equal(parseKey("A")?.minor, false);
  assert.equal(parseKey("Em")?.minor, true);
  assert.equal(parseKey("Bb minor")?.root, "A#");
  assert.equal(parseKey("not a key"), null);
});

test("builds the expected pentatonic notes", () => {
  assert.deepEqual(getScaleNotes("A", "major-pentatonic"), ["A", "B", "C#", "E", "F#"]);
  assert.deepEqual(getScaleNotes("E minor", "minor-pentatonic"), ["E", "G", "A", "B", "D"]);
});

test("extracts a clean chart progression and collapses repeated adjacent chords", () => {
  const progression = getChartProgression([
    {
      section: "Verse",
      lines: [
        { chords: "A7   A7 | D7", lyrics: "line one" },
        { chords: "E7  A7", lyrics: "line two" },
      ],
    },
  ]);
  assert.deepEqual(progression, ["A7", "D7", "E7", "A7"]);
  assert.equal(getNextChartChord(progression, "D"), "E7");
  assert.equal(getNextChartChord(progression, "F"), null);
});

test("finds where the detected chord sits in the progression, ignoring extensions", () => {
  const progression = ["A7", "D7", "A7", "E7"];
  assert.equal(findCurrentChartIndex(progression, "D"), 1);
  assert.equal(findCurrentChartIndex(progression, "A"), 0);
  assert.equal(findCurrentChartIndex(progression, "Am"), -1);
  assert.equal(findCurrentChartIndex(progression, null), -1);
});