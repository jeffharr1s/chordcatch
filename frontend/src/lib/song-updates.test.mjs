import assert from "node:assert/strict";
import test from "node:test";

import { reconcileSong } from "./song-updates.ts";

test("replayed upload results cannot replace a newer song", () => {
  const refined = { id: "song", updated_at: "2026-01-01T12:00:00.123456+00:00", chart: "refined" };
  const older = { ...refined, updated_at: "2026-01-01T12:00:00.123400+00:00", chart: "old" };
  const songs = [refined];
  assert.equal(reconcileSong(songs, older), songs);
  const newer = { ...refined, updated_at: "2026-01-01T12:00:00.123457+00:00", chart: "new" };
  assert.deepEqual(reconcileSong(songs, newer), [newer]);
  const other = { ...older, id: "other" };
  assert.deepEqual(reconcileSong(songs, other), [refined, other]);
});
