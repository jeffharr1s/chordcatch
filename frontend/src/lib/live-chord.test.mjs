import { test } from "node:test";
import assert from "node:assert/strict";

import { ChordTracker, spectrumToChroma } from "./live-chord.ts";

const BIN_HZ = 48000 / 16384;

// A spectrum with each note's first five overtones, like a plucked string.
function strum(midiNotes, { noiseDb = -95, loudDb = -40 } = {}) {
  const db = new Float32Array(8192).fill(noiseDb);
  for (const midi of midiNotes) {
    const f0 = 440 * 2 ** ((midi - 69) / 12);
    for (let h = 1; h <= 5; h++) {
      const at = (f0 * h) / BIN_HZ;
      for (let i = Math.floor(at) - 3; i <= at + 4; i++) {
        db[i] = Math.max(db[i], loudDb - 6 * (h - 1) - 6 * (i - at) ** 2);
      }
    }
  }
  return spectrumToChroma(db, BIN_HZ);
}

// Open guitar chords as they are really fingered (MIDI notes).
const OPEN = {
  E: [40, 47, 52, 56, 59, 64],
  Em: [40, 47, 52, 55, 59, 64],
  A: [45, 52, 57, 61, 64],
  Am: [45, 52, 57, 60, 64],
  D: [50, 57, 62, 66],
  Dm: [50, 57, 62, 65],
  G: [43, 47, 50, 55, 59, 67],
  C: [48, 52, 55, 60, 64],
  F: [41, 48, 53, 57, 60, 65],
  Bm: [47, 54, 59, 62, 66],
};

test("names open guitar chords", () => {
  for (const [name, notes] of Object.entries(OPEN)) {
    const tracker = new ChordTracker();
    for (let i = 0; i < 5; i++) tracker.read(strum(notes));
    assert.equal(tracker.chord, name);
  }
});

test("follows a change within a second and lists the progression", () => {
  const tracker = new ChordTracker();
  for (const name of ["Am", "F", "C", "G"]) {
    let readings = 0;
    while (tracker.chord !== name) {
      tracker.read(strum(OPEN[name]));
      readings += 1;
      assert.ok(readings <= 9, `${name} took more than ${readings - 1} readings`); // 9 x 80 ms
    }
    for (let i = 0; i < 10; i++) tracker.read(strum(OPEN[name]));
  }
  assert.deepEqual(tracker.heard, ["Am", "F", "C", "G"]);
});

test("one stray reading doesn't change the chord", () => {
  const tracker = new ChordTracker();
  for (let i = 0; i < 10; i++) tracker.read(strum(OPEN.C));
  tracker.read(strum(OPEN.E));
  for (let i = 0; i < 5; i++) tracker.read(strum(OPEN.C));
  assert.deepEqual(tracker.heard, ["C"]);
});

test("silence is not a chord, and a pause keeps the last one", () => {
  assert.equal(spectrumToChroma(new Float32Array(8192).fill(-120), BIN_HZ), null);
  assert.equal(spectrumToChroma(new Float32Array(8192).fill(-Infinity), BIN_HZ), null);
  const tracker = new ChordTracker();
  assert.equal(tracker.read(null), false);
  assert.equal(tracker.chord, null);
  for (let i = 0; i < 5; i++) tracker.read(strum(OPEN.G));
  tracker.read(null);
  assert.equal(tracker.chord, "G");
});

test("a new song starts its own list from the chord playing", () => {
  const tracker = new ChordTracker();
  for (const name of ["Am", "F"]) for (let i = 0; i < 12; i++) tracker.read(strum(OPEN[name]));
  tracker.startSong();
  assert.deepEqual(tracker.heard, ["F"]);
});
