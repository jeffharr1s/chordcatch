// Where to put your fingers for a chord: common open shapes plus the two movable
// barre shapes. Strings run low E to high e. -1 = don't play, 0 = open string.
// Fingers: 1 index, 2 middle, 3 ring, 4 pinky, 0 = none.
import { chordTones } from "./music-theory.ts";

export type ChordShape = { name: string; frets: number[]; fingers: number[] };

const OPEN: Record<string, [number[], number[]]> = {
  C: [[-1, 3, 2, 0, 1, 0], [0, 3, 2, 0, 1, 0]],
  A: [[-1, 0, 2, 2, 2, 0], [0, 0, 1, 2, 3, 0]],
  G: [[3, 2, 0, 0, 0, 3], [2, 1, 0, 0, 0, 3]],
  E: [[0, 2, 2, 1, 0, 0], [0, 2, 3, 1, 0, 0]],
  D: [[-1, -1, 0, 2, 3, 2], [0, 0, 0, 1, 3, 2]],
  Am: [[-1, 0, 2, 2, 1, 0], [0, 0, 2, 3, 1, 0]],
  Em: [[0, 2, 2, 0, 0, 0], [0, 2, 3, 0, 0, 0]],
  Dm: [[-1, -1, 0, 2, 3, 1], [0, 0, 0, 2, 3, 1]],
};

const PITCHES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

// The chord as these shapes know it: plain major or minor (a 7th is left out).
// Null for sus, dim and aug chords, which have no shape here yet.
export function shapeChord(chord: string | null | undefined): string | null {
  const tones = chordTones(chord);
  if (tones.length === 0) return null;
  const third = tones[1].role;
  if (tones[2].role !== "5" || (third !== "3" && third !== "b3")) return null;
  return tones[0].note + (third === "b3" ? "m" : "");
}

// Up to two ways to play it, easiest first.
export function chordShapes(chord: string | null | undefined): ChordShape[] {
  const name = shapeChord(chord);
  if (!name) return [];
  const minor = name.endsWith("m");
  const root = PITCHES.indexOf(minor ? name.slice(0, -1) : name);

  // A barre shape slides up the neck until its root string hits the root note.
  const barre = (stringPitch: number) => (root - stringPitch + 12) % 12 || 12;
  const low = barre(4);
  const fifth = barre(9);
  const barres = [
    {
      name: `Barre, fret ${low}`,
      frets: [low, low + 2, low + 2, minor ? low : low + 1, low, low],
      fingers: minor ? [1, 3, 4, 1, 1, 1] : [1, 3, 4, 2, 1, 1],
    },
    {
      name: `Barre, fret ${fifth}`,
      frets: [-1, fifth, fifth + 2, fifth + 2, minor ? fifth + 1 : fifth + 2, fifth],
      fingers: minor ? [0, 1, 3, 4, 2, 1] : [0, 1, 2, 3, 4, 1],
    },
  ].sort((a, b) => a.frets[1] - b.frets[1]);

  const open = OPEN[name];
  return open ? [{ name: "Open chord", frets: open[0], fingers: open[1] }, barres[0]] : barres;
}
