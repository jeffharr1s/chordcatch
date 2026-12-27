import type { ChordSection } from "@/src/lib/api";

const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT_TO_SHARP: Record<string, string> = {
  Db: "C#",
  Eb: "D#",
  Gb: "F#",
  Ab: "G#",
  Bb: "A#",
};

export type ScaleName =
  | "major-pentatonic"
  | "minor-pentatonic"
  | "major"
  | "minor"
  | "blues"
  | "mixolydian"
  | "dorian";

export const SCALE_OPTIONS: { name: ScaleName; label: string; intervals: number[] }[] = [
  { name: "major-pentatonic", label: "Major pent.", intervals: [0, 2, 4, 7, 9] },
  { name: "minor-pentatonic", label: "Minor pent.", intervals: [0, 3, 5, 7, 10] },
  { name: "major", label: "Major", intervals: [0, 2, 4, 5, 7, 9, 11] },
  { name: "minor", label: "Natural minor", intervals: [0, 2, 3, 5, 7, 8, 10] },
  { name: "blues", label: "Blues", intervals: [0, 3, 5, 6, 7, 10] },
  // Major with a flat 7: the classic blues/rock sound over dominant 7th chords.
  { name: "mixolydian", label: "Mixolydian", intervals: [0, 2, 4, 5, 7, 9, 10] },
  // Minor with a natural 6: jazzy/funky minor (Santana, "Oye Como Va").
  { name: "dorian", label: "Dorian", intervals: [0, 2, 3, 5, 7, 9, 10] },
];

// Role of each semitone distance from a root, as guitarists name them.
const INTERVAL_LABELS = ["R", "b2", "2", "b3", "3", "4", "b5", "5", "b6", "6", "b7", "7"];

export function intervalLabel(root: string, note: string): string {
  const r = NOTES.indexOf(FLAT_TO_SHARP[root] ?? root);
  const n = NOTES.indexOf(FLAT_TO_SHARP[note] ?? note);
  if (r < 0 || n < 0) return "";
  return INTERVAL_LABELS[(n - r + 12) % 12];
}

export type ChordTone = { note: string; role: string };

// Notes of a chord symbol with their roles, e.g. A7 -> A(R) C#(3) E(5) G(b7).
// Covers triads, sus, and 6/7 chords; slash bass notes are ignored. [] if unreadable.
export function chordTones(chord: string | null | undefined): ChordTone[] {
  if (!chord) return [];
  const match = chord.trim().match(/^([A-G])([#b]?)([^/]*)/);
  if (!match) return [];
  const rootToken = `${match[1]}${match[2]}`;
  const rootIndex = NOTES.indexOf(FLAT_TO_SHARP[rootToken] ?? rootToken);
  if (rootIndex < 0) return [];
  const q = match[3].toLowerCase();

  const minor = /^m(?!aj)|^min/.test(q);
  let intervals: number[];
  if (q.startsWith("dim")) intervals = [0, 3, 6];
  else if (q.startsWith("aug") || q.startsWith("+")) intervals = [0, 4, 8];
  else if (q.includes("sus2")) intervals = [0, 2, 7];
  else if (q.includes("sus")) intervals = [0, 5, 7];
  else if (!minor && q !== "" && !/^(maj|\d|add)/.test(q)) return []; // e.g. "Tm": not a chord
  else intervals = minor ? [0, 3, 7] : [0, 4, 7];

  if (/maj7|maj9|ma7/.test(q)) intervals.push(11);
  else if (/(^|[^a-z])(7|9|11|13)/.test(q) || /^m(in)?(7|9|11|13)/.test(q)) intervals.push(10);
  else if (/6/.test(q)) intervals.push(9);

  return intervals.map((i) => ({
    note: NOTES[(rootIndex + i) % 12],
    role: INTERVAL_LABELS[i % 12],
  }));
}

export type ParsedKey = {
  root: string;
  rootIndex: number;
  minor: boolean;
};

export function parseKey(value: string | null | undefined): ParsedKey | null {
  if (!value) return null;
  const match = value.trim().match(/^([A-G])([#b]?)(?:\s*(major|minor|maj|min|m))?$/i);
  if (!match) return null;

  const accidentalRoot = `${match[1].toUpperCase()}${match[2]}`;
  const root = FLAT_TO_SHARP[accidentalRoot] ?? accidentalRoot;
  const rootIndex = NOTES.indexOf(root);
  if (rootIndex < 0) return null;

  const quality = (match[3] ?? "").toLowerCase();
  return {
    root,
    rootIndex,
    minor: quality === "m" || quality === "min" || quality === "minor",
  };
}

export function getScaleNotes(
  key: string | null | undefined,
  scaleName: ScaleName,
): string[] {
  const parsed = parseKey(key);
  const scale = SCALE_OPTIONS.find((option) => option.name === scaleName);
  if (!parsed || !scale) return [];
  return scale.intervals.map((interval) => NOTES[(parsed.rootIndex + interval) % NOTES.length]);
}

export function getChartProgression(sections: ChordSection[]): string[] {
  const chordPattern =
    /(?:^|[\s|()[\]{}:,;])([A-G](?:#|b)?(?:(?:maj|min|dim|aug|sus|add|m)?\d*(?:b5|#5|b9|#9)?)?(?:\/[A-G](?:#|b)?)?)(?=$|[\s|()[\]{}:,;])/gi;
  const progression: string[] = [];

  for (const section of sections) {
    for (const line of section.lines) {
      for (const match of line.chords.matchAll(chordPattern)) {
        const chord = match[1];
        if (progression[progression.length - 1] !== chord) {
          progression.push(chord);
        }
      }
    }
  }

  return progression;
}

// Index of the first chart chord matching the detected chord's root and quality
// (extensions like 7 are ignored, since audio detection only reports triads), or -1.
export function findCurrentChartIndex(
  progression: string[],
  currentChord: string | null | undefined,
): number {
  const parsedCurrent = parseChord(currentChord);
  if (!parsedCurrent) return -1;
  return progression.findIndex((chord) => {
    const parsedChartChord = parseChord(chord);
    return (
      parsedChartChord?.rootIndex === parsedCurrent.rootIndex &&
      parsedChartChord.minor === parsedCurrent.minor
    );
  });
}

export function getNextChartChord(
  progression: string[],
  currentChord: string | null | undefined,
): string | null {
  const currentIndex = findCurrentChartIndex(progression, currentChord);
  return currentIndex >= 0 ? progression[currentIndex + 1] ?? null : null;
}

function parseChord(value: string | null | undefined): ParsedKey | null {
  if (!value) return null;
  const match = value.trim().match(/^([A-G])([#b]?)(.*)$/i);
  if (!match) return null;
  const rootToken = `${match[1].toUpperCase()}${match[2]}`;
  const root = FLAT_TO_SHARP[rootToken] ?? rootToken;
  const rootIndex = NOTES.indexOf(root);
  if (rootIndex < 0) return null;

  const quality = match[3].trim().toLowerCase();
  return {
    root,
    rootIndex,
    minor: /^m(?!aj)|^min/.test(quality),
  };
}

// Circle of fifths: slot 0 is C (top) and each step clockwise is a fifth up.
// Each slot holds a major key (outer ring) and its relative minor (inner ring).
export const FIFTHS_MAJOR = ["C", "G", "D", "A", "E", "B", "F#", "Db", "Ab", "Eb", "Bb", "F"];
export const FIFTHS_MINOR = ["Am", "Em", "Bm", "F#m", "C#m", "G#m", "D#m", "Bbm", "Fm", "Cm", "Gm", "Dm"];

export type WheelPosition = { index: number; minor: boolean };

// Where a chord or key sits on the wheel. Only major/minor matters (G7 is under G).
export function wheelPosition(chord: string | null | undefined): WheelPosition | null {
  const parsed = parseChord(chord);
  if (!parsed) return null;
  // A minor key shares a slot with the major key 3 semitones above it.
  const majorRoot = parsed.minor ? (parsed.rootIndex + 3) % 12 : parsed.rootIndex;
  return { index: (majorRoot * 7) % 12, minor: parsed.minor };
}

const MAJOR_DEGREES = {
  qualities: ["", "m", "m", "", "", "m", "dim"],
  numerals: ["I", "ii", "iii", "IV", "V", "vi", "vii\u00b0"],
};
const MINOR_DEGREES = {
  qualities: ["m", "dim", "", "m", "m", "", ""],
  numerals: ["i", "ii\u00b0", "III", "iv", "v", "VI", "VII"],
};

export type ChordNumber = { degree: number; label: string };

// A chord's number in the key, the way bands call them: in G, C is 4 and Em is
// 6m. Null when there's no key or the chord's root is outside it.
export function chordNumber(
  key: string | null | undefined,
  chord: string | null | undefined,
): ChordNumber | null {
  const parsedKey = parseKey(key);
  const parsedChord = parseChord(chord);
  if (!parsedKey || !parsedChord) return null;
  const steps = parsedKey.minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
  const degree = steps.indexOf((parsedChord.rootIndex - parsedKey.rootIndex + 12) % 12) + 1;
  return degree > 0 ? { degree, label: `${degree}${parsedChord.minor ? "m" : ""}` } : null;
}

// The 1, 4 and 5 chords: what most songs in the key are built on.
export function mainChords(key: string | null | undefined): string[] {
  const position = wheelPosition(parseKey(key) ? key : null);
  if (!position) return [];
  const { chords } = keyDetails(position);
  return [chords[0], chords[3], chords[4]].map((chord) => chord.name);
}

// Frets to put your hand at: where the key's pentatonic falls on the low E
// string (3, 5, 8, 10, 12 in A minor). They move with the key.
export function positionFrets(key: string | null | undefined, frets: number): number[] {
  const parsed = parseKey(key);
  if (!parsed) return [];
  const notes = getScaleNotes(key, parsed.minor ? "minor-pentatonic" : "major-pentatonic");
  return Array.from({ length: frets }, (_, i) => i + 1).filter((fret) => notes.includes(NOTES[(4 + fret) % 12]));
}

const LETTERS = ["C", "D", "E", "F", "G", "A", "B"];
const SHARP_ORDER = ["F", "C", "G", "D", "A", "E", "B"];
const FLAT_ORDER = ["B", "E", "A", "D", "G", "C", "F"];

// A key's 7-note scale, spelled with the letters and sharps/flats its own key
// signature uses (so G major reads G A B C D E F#, never Gb). sharps is
// negative for a flat signature, e.g. -5 = 5 flats (Db major, Bb minor...).
function diatonicScale(rootLetter: string, sharps: number): string[] {
  const start = LETTERS.indexOf(rootLetter);
  const scale = Array.from({ length: 7 }, (_, i) => LETTERS[(start + i) % 7]);
  const accidentals = sharps >= 0 ? SHARP_ORDER.slice(0, sharps) : FLAT_ORDER.slice(0, -sharps);
  const suffix = sharps >= 0 ? "#" : "b";
  return scale.map((letter) => (accidentals.includes(letter) ? letter + suffix : letter));
}

// Sharps (0-6) or flats (-1..-5) in the signature at this wheel slot; a minor
// key shares its relative major's signature, which is why this ignores `minor`.
const signatureAt = (index: number) => (index <= 6 ? index : index - 12);

// The notes and numbered chords of the key in one wheel slot.
export function keyDetails({ index, minor }: WheelPosition) {
  const degrees = minor ? MINOR_DEGREES : MAJOR_DEGREES;
  const name = minor ? FIFTHS_MINOR[index] : FIFTHS_MAJOR[index];
  const notes = diatonicScale(name[0], signatureAt(index));
  return {
    name,
    notes,
    chords: notes.map((note, i) => ({ name: note + degrees.qualities[i], numeral: degrees.numerals[i] })),
  };
}
