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
  | "blues";

export const SCALE_OPTIONS: { name: ScaleName; label: string; intervals: number[] }[] = [
  { name: "major-pentatonic", label: "Major pent.", intervals: [0, 2, 4, 7, 9] },
  { name: "minor-pentatonic", label: "Minor pent.", intervals: [0, 3, 5, 7, 10] },
  { name: "major", label: "Major", intervals: [0, 2, 4, 5, 7, 9, 11] },
  { name: "minor", label: "Natural minor", intervals: [0, 2, 3, 5, 7, 8, 10] },
  { name: "blues", label: "Blues", intervals: [0, 3, 5, 6, 7, 10] },
];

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

  const quality = match[3].toLowerCase();
  return {
    root,
    rootIndex,
    minor: /^m(?!aj)|^min/.test(quality),
  };
}
