import assert from "node:assert/strict";
import test from "node:test";

import { chordShapes, shapeChord } from "./chord-shapes.ts";
import { chordTones } from "./music-theory.ts";

const PITCHES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const OPEN_STRINGS = [4, 9, 2, 7, 11, 4];

test("every shape sounds exactly its chord and fits one hand", () => {
  for (const root of PITCHES) {
    for (const chord of [root, `${root}m`]) {
      const shapes = chordShapes(chord);
      assert.equal(shapes.length, 2, chord);
      for (const { name, frets, fingers } of shapes) {
        const sounded = frets.flatMap((fret, s) => (fret < 0 ? [] : [PITCHES[(OPEN_STRINGS[s] + fret) % 12]]));
        assert.deepEqual(new Set(sounded), new Set(chordTones(chord).map((t) => t.note)), `${chord} ${name}`);
        assert.equal(sounded[0], root, `${chord} ${name}: root is the lowest note`);
        const pressed = frets.filter((fret) => fret > 0);
        assert.ok(Math.max(...pressed) - Math.min(...pressed) <= 3, `${chord} ${name}: stretch`);
        frets.forEach((fret, s) => assert.equal(fingers[s] > 0, fret > 0, `${chord} ${name}: finger on string ${s}`));
      }
    }
  }
});

test("open chords come first, and unknown kinds have no shape", () => {
  assert.equal(chordShapes("G")[0].name, "Open chord");
  assert.equal(chordShapes("F")[0].name, "Barre, fret 1");
  assert.equal(shapeChord("Am7"), "Am");
  assert.equal(shapeChord("Bb"), "A#");
  assert.deepEqual(chordShapes("Dsus4"), []);
  assert.deepEqual(chordShapes("Bdim"), []);
  assert.deepEqual(chordShapes(null), []);
});
