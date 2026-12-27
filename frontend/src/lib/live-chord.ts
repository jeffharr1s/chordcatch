// Names the chord playing right now from the mic's frequency spectrum, in the
// browser, so it doesn't wait for a 10 s clip to be recorded and uploaded.
// Major and minor triads only, like the server's per-clip chord.

const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const LOW_HZ = 75; // just below a guitar's low E
const HIGH_HZ = 1600;
const QUIET_DB = -80; // loudest peak below this: nobody is playing
const PEAK_RANGE_DB = 40; // ignore peaks this far below the loudest one

export const READ_EVERY_MS = 80;
const SMOOTHING = 0.35; // share of each new reading in the running average
const HOLD_READINGS = 3; // a new chord must win this many readings in a row
const SWITCH_MARGIN = 0.02; // ...and beat the shown chord by this much
const MIN_SCORE = 0.7; // worse fits are noise, drums or speech
const HEARD_LIMIT = 16;

/** How strongly each of the 12 notes sounds (sums to 1), or null when it's too quiet. */
export function spectrumToChroma(db: ArrayLike<number>, binHz: number): number[] | null {
  const from = Math.max(1, Math.ceil(LOW_HZ / binHz));
  const to = Math.min(db.length - 2, Math.floor(HIGH_HZ / binHz));
  let loudest = -Infinity;
  for (let i = from; i <= to; i++) loudest = Math.max(loudest, db[i]);
  if (!(loudest > QUIET_DB)) return null;

  const chroma = new Array<number>(12).fill(0);
  for (let i = from; i <= to; i++) {
    if (db[i] < loudest - PEAK_RANGE_DB || db[i] <= db[i - 1] || db[i] < db[i + 1]) continue;
    // The true peak lies between bins; a parabola through three bins finds it.
    const bend = db[i - 1] - 2 * db[i] + db[i + 1];
    const offset = bend < 0 ? (0.5 * (db[i - 1] - db[i + 1])) / bend : 0;
    const midi = 69 + 12 * Math.log2(((i + offset) * binHz) / 440);
    // Square root of the amplitude, so one loud string doesn't hide the others.
    chroma[((Math.round(midi) % 12) + 12) % 12] += 10 ** (db[i] / 40);
  }
  const total = chroma.reduce((a, b) => a + b, 0);
  return total > 0 ? chroma.map((v) => v / total) : null;
}

// Every string also sounds its overtones: a fifth, then a major third above it.
const TEMPLATES = NOTES.flatMap((name, root) =>
  [
    { chord: name, third: 4 },
    { chord: `${name}m`, third: 3 },
  ].map(({ chord, third }) => {
    const notes = new Array<number>(12).fill(0);
    for (const interval of [0, third, 7]) {
      notes[(root + interval) % 12] += 1;
      notes[(root + interval + 7) % 12] += 0.25;
      notes[(root + interval + 4) % 12] += 0.1;
    }
    const length = Math.hypot(...notes);
    return { chord, notes: notes.map((v) => v / length) };
  }),
);

function scores(chroma: number[]): Map<string, number> {
  const length = Math.hypot(...chroma) || 1;
  return new Map(
    TEMPLATES.map((t) => [t.chord, t.notes.reduce((sum, v, i) => sum + v * chroma[i], 0) / length]),
  );
}

/** Turns a stream of readings into a steady chord name. */
export class ChordTracker {
  chord: string | null = null;
  heard: string[] = []; // each chord change, oldest first
  private average: number[] | null = null;
  private candidate: string | null = null;
  private wins = 0;

  /** Returns true when the chord changed. */
  read(chroma: number[] | null): boolean {
    if (!chroma) {
      this.average = null;
      this.wins = 0;
      return false; // a pause keeps the last chord on screen
    }
    this.average = this.average
      ? this.average.map((v, i) => v + SMOOTHING * (chroma[i] - v))
      : chroma;
    const all = scores(this.average);
    let best = "";
    let bestScore = -1;
    for (const [chord, score] of all) {
      if (score > bestScore) [best, bestScore] = [chord, score];
    }
    const shown = this.chord ? (all.get(this.chord) ?? 0) : 0;
    if (best === this.chord || bestScore < MIN_SCORE || bestScore - shown < SWITCH_MARGIN) {
      this.wins = 0;
      return false;
    }
    this.wins = best === this.candidate ? this.wins + 1 : 1;
    this.candidate = best;
    if (this.wins < HOLD_READINGS) return false;
    this.wins = 0;
    this.chord = best;
    this.heard = [...this.heard, best].slice(-HEARD_LIMIT);
    return true;
  }

  /** A new song starts its own list. */
  startSong(): void {
    this.heard = this.chord ? [this.chord] : [];
  }
}
