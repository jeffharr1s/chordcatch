import assert from "node:assert/strict";
import test from "node:test";

import { startRecordingSession } from "./session-start.ts";

for (const mode of ["identify", "listen"]) {
  test(`starts a ${mode} session`, async () => {
    const result = await startRecordingSession(mode, async () => ({ id: "s1" }), "http://x:8001");
    assert.deepEqual(result, {
      ok: true,
      route: { pathname: "/record", params: { id: "s1", mode } },
    });
  });
}

test("reports the underlying error without assuming it is a network failure", async () => {
  const result = await startRecordingSession(
    "identify",
    async () => {
      throw new Error("API 500: database error");
    },
    "http://192.168.86.60:8001",
  );
  assert.equal(result.ok, false);
  assert.match(result.message, /http:\/\/192\.168\.86\.60:8001/);
  assert.match(result.message, /API 500: database error/);
  assert.doesNotMatch(result.message, /could not reach/i);
});

test("shows when the backend address is not set", async () => {
  const result = await startRecordingSession(
    "listen",
    async () => {
      throw new Error("Network request failed");
    },
    undefined,
  );
  assert.equal(result.ok, false);
  assert.match(result.message, /\(not set\)/);
});
