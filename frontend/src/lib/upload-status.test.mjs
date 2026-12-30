import { test } from "node:test";
import assert from "node:assert/strict";

import { uploadStatusText } from "./upload-status.ts";

test("counts the clips still to upload", () => {
  assert.equal(uploadStatusText(12, null), "Uploading: 12 clips left");
  assert.equal(uploadStatusText(1, null), "Uploading: 1 clip left");
});

test("says when everything is uploaded", () => {
  assert.equal(uploadStatusText(0, null), "All clips uploaded");
});

test("a failing upload is not shown as progress", () => {
  assert.equal(uploadStatusText(3, "Network request failed"),
    "Upload problem, 3 clips waiting: Network request failed");
});
