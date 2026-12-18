// The recorder reports loudness in dBFS: 0 is the loudest possible,
// -160 is silence. Anything below -60 dB is treated as quiet.
const FLOOR_DB = -60;

export function meterLevel(db: number | undefined): number {
  if (db === undefined || !Number.isFinite(db)) return 0;
  return Math.min(1, Math.max(0, (db - FLOOR_DB) / -FLOOR_DB));
}
