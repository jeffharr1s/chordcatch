import assert from "node:assert/strict";
import test from "node:test";

import { clipFilename } from "./api.ts";
import { initialCaptureUri } from "./web-capture.ts";

test("native recorders must provide a file path before recording", () => {
  assert.equal(initialCaptureUri("file:///doc/rec.m4a", "c1", false), "file:///doc/rec.m4a");
  assert.throws(() => initialCaptureUri(null, "c1", false), /did not provide a clip file/);
});

test("web recorders get a placeholder, even if a stale blob URL from the last clip is present", () => {
  assert.equal(initialCaptureUri(null, "c1", true), "web-capture:c1");
  assert.equal(initialCaptureUri("blob:http://localhost:8081/old", "c2", true), "web-capture:c2");
});

test("clip filenames follow the recorded format so the backend keeps the right extension", () => {
  assert.match(clipFilename("audio/webm;codecs=opus"), /^clip-\d+\.webm$/);
  assert.match(clipFilename("audio/mp4"), /\.mp4$/);
  assert.match(clipFilename(""), /\.webm$/);
});
