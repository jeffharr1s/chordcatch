import { test } from "node:test";
import assert from "node:assert/strict";

import { uploadStatusText } from "./upload-status.ts";

const queue = (over = {}) => ({
  pending: 0, error: null, interrupted: 0, stopped: 0, unrecovered: 0, ...over,
});

test("counts the clips still to upload", () => {
  assert.equal(uploadStatusText(queue({ pending: 12 }), false), "Uploading: 12 clips left");
  assert.equal(uploadStatusText(queue({ pending: 1 }), true), "Uploading: 1 clip left");
});

test("says all uploaded only when not recording", () => {
  assert.equal(uploadStatusText(queue(), false), "All clips uploaded");
  assert.equal(uploadStatusText(queue(), true), "Recording: earlier clips uploaded");
});

test("a failing upload is not shown as progress", () => {
  assert.equal(uploadStatusText(queue({ pending: 3, error: "Network request failed" }), false),
    "Upload problem, 3 clips waiting: Network request failed");
});

test("interrupted or unsaved clips are never reported as uploading or done", () => {
  assert.equal(uploadStatusText(queue({ pending: 2, interrupted: 1 }), false),
    "Not finished: an interrupted recording needs recovery");
  for (const over of [{ stopped: 1 }, { unrecovered: 1 }]) {
    assert.equal(uploadStatusText(queue(over), false), "Not finished: a recording is not saved yet");
  }
});
