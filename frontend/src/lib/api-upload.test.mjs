import assert from "node:assert/strict";
import test from "node:test";

process.env.EXPO_PUBLIC_BACKEND_URL = "http://localhost:8001";

test("refuses to upload to a backend without the idempotency protocol", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(url);
    return new Response("Not found", { status: 404 });
  };
  try {
    const { api } = await import("./api.ts");
    await assert.rejects(
      api.uploadClip("session", "file://clip.m4a", "listen", true, "clip-id"),
    );
    assert.deepEqual(calls, ["http://localhost:8001/api/clip-upload-capabilities"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
