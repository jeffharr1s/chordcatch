import assert from "node:assert/strict";
import test from "node:test";

import {
  chordNumber,
  chordTones,
  findCurrentChartIndex,
  intervalLabel,
  getChartProgression,
  getNextChartChord,
  getScaleNotes,
  parseKey,
  positionFrets,
  keyDetails,
  mainChords,
  wheelPosition,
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
test("places keys and chords on the circle of fifths", () => {
  assert.deepEqual(wheelPosition("C"), { index: 0, minor: false });
  assert.deepEqual(wheelPosition("G7"), { index: 1, minor: false });
  assert.deepEqual(wheelPosition("Am"), { index: 0, minor: true }); // under C
  assert.deepEqual(wheelPosition("A#"), { index: 10, minor: false }); // shown as Bb
  assert.equal(wheelPosition(null), null);
});

test("places minor roots that wrap past B back onto the wheel", () => {
  assert.deepEqual(wheelPosition("A#m"), { index: 7, minor: true }); // Bbm, under Db
  assert.deepEqual(wheelPosition("Bm"), { index: 2, minor: true }); // under D
});

test("a spaced full-word minor key lands on the minor ring, not the major one", () => {
  assert.deepEqual(wheelPosition("A minor"), { index: 0, minor: true }); // under C, same slot as "Am"
});

test("lists a key's notes and numbered chords", () => {
  const a = keyDetails({ index: 3, minor: false });
  assert.deepEqual(a.notes, ["A", "B", "C#", "D", "E", "F#", "G#"]);
  assert.deepEqual(a.chords.map((c) => c.numeral), ["I", "ii", "iii", "IV", "V", "vi", "vii\u00b0"]);
  assert.deepEqual(a.chords.map((c) => c.name), ["A", "Bm", "C#m", "D", "E", "F#m", "G#dim"]);
  const am = keyDetails({ index: 0, minor: true });
  assert.deepEqual(am.notes, ["A", "B", "C", "D", "E", "F", "G"]);
  assert.deepEqual(am.chords.map((c) => c.name), ["Am", "Bdim", "C", "Dm", "Em", "F", "G"]);
});

test("spells flat keys with flats, not their sharp enharmonic equivalent", () => {
  const f = keyDetails({ index: 11, minor: false }); // F major: one flat (Bb)
  assert.deepEqual(f.notes, ["F", "G", "A", "Bb", "C", "D", "E"]);
  assert.deepEqual(f.chords.map((c) => c.name), ["F", "Gm", "Am", "Bb", "C", "Dm", "Edim"]);
  const bbm = keyDetails({ index: 7, minor: true }); // Bb minor: same signature as Db major
  assert.deepEqual(bbm.notes, ["Bb", "C", "Db", "Eb", "F", "Gb", "Ab"]);
});

test("spells a minor key's sharps using its own key signature", () => {
  const dsm = keyDetails({ index: 6, minor: true }); // D# minor: same signature as F# major (6 sharps)
  assert.deepEqual(dsm.notes, ["D#", "E#", "F#", "G#", "A#", "B", "C#"]);
  assert.deepEqual(dsm.chords.map((c) => c.name), ["D#m", "E#dim", "F#", "G#m", "A#m", "B", "C#"]);
});

test("numbers chords by their place in the key", () => {
  const labels = (key, chords) => chords.map((c) => chordNumber(key, c)?.label ?? null);
  assert.deepEqual(labels("G", ["G", "C", "D7", "Em", "F#dim", "A#"]), ["1", "4", "5", "6m", "7", null]);
  assert.deepEqual(labels("Gm", ["Gm", "Cm", "D", "Dm", "Bb"]), ["1m", "4m", "5", "5m", "3"]);
  assert.equal(chordNumber("Bb", "D#")?.degree, 4); // Eb, as the mic names it
  assert.equal(chordNumber(null, "G"), null);
  assert.equal(chordNumber("G", null), null);
});

test("lists the 1, 4 and 5 chords of a key", () => {
  assert.deepEqual(mainChords("G"), ["G", "C", "D"]);
  assert.deepEqual(mainChords("Gm"), ["Gm", "Cm", "Dm"]);
  assert.deepEqual(mainChords("A# major"), ["Bb", "Eb", "F"]);
  assert.deepEqual(mainChords(null), []);
});

test("playing positions move with the key", () => {
  assert.deepEqual(positionFrets("Am", 12), [3, 5, 8, 10, 12]);
  assert.deepEqual(positionFrets("C", 12), [3, 5, 8, 10, 12]);
  assert.deepEqual(positionFrets("G", 12), [3, 5, 7, 10, 12]);
  assert.deepEqual(positionFrets(null, 12), []);
});
