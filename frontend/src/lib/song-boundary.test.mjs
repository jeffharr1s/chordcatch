import assert from "node:assert/strict";
import test from "node:test";

import { resolveSongBoundaryUpload } from "./song-boundary.ts";

test("re-arms the boundary after a failed upload", () => {
  assert.equal(resolveSongBoundaryUpload(1, 1, false), true);
});

test("clears the boundary after a successful upload", () => {
  assert.equal(resolveSongBoundaryUpload(1, 1, true), false);
});

test("does not overwrite a newer boundary mark", () => {
  assert.equal(resolveSongBoundaryUpload(2, 1, false), null);
  assert.equal(resolveSongBoundaryUpload(2, 1, true), null);
});
