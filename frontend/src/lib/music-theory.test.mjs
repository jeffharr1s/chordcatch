import assert from "node:assert/strict";
import test from "node:test";

import {
  chordTones,
  findCurrentChartIndex,
  intervalLabel,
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
test("chord tones spell the notes of common chord types with their roles", () => {
  assert.deepEqual(chordTones("A7"), [
    { note: "A", role: "R" }, { note: "C#", role: "3" }, { note: "E", role: "5" }, { note: "G", role: "b7" },
  ]);
  assert.deepEqual(chordTones("Bm").map((t) => t.note), ["B", "D", "F#"]);
  assert.deepEqual(chordTones("Cmaj7").map((t) => t.role), ["R", "3", "5", "7"]);
  assert.deepEqual(chordTones("Am7").map((t) => t.role), ["R", "b3", "5", "b7"]);
  assert.deepEqual(chordTones("Bdim").map((t) => t.note), ["B", "D", "F"]);
  assert.deepEqual(chordTones("Dsus4").map((t) => t.note), ["D", "G", "A"]);
  assert.deepEqual(chordTones("G/B").map((t) => t.note), ["G", "B", "D"]);
  assert.deepEqual(chordTones("Tm"), []);
  assert.deepEqual(chordTones(null), []);
});

test("interval labels name each note's role relative to a root", () => {
  assert.equal(intervalLabel("A", "A"), "R");
  assert.equal(intervalLabel("A", "C#"), "3");
  assert.equal(intervalLabel("A", "C"), "b3");
  assert.equal(intervalLabel("A", "G"), "b7");
  assert.equal(intervalLabel("G", "D"), "5");
});

test("Mixolydian is available for blues and rock over dominant 7th chords", () => {
  assert.deepEqual(getScaleNotes("A", "mixolydian"), ["A", "B", "C#", "D", "E", "F#", "G"]);
});