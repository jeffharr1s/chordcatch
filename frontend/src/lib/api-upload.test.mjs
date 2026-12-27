import assert from "node:assert/strict";
import test from "node:test";

process.env.EXPO_PUBLIC_BACKEND_URL = "http://localhost:8001";

test("createSession posts to /api/sessions and returns the session", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push([url, options.method]);
    return new Response(JSON.stringify({ id: "s1", name: "n", created_at: "", song_count: 0 }), {
      status: 200,
    });
  };
  try {
    const { api } = await import("./api.ts");
    const session = await api.createSession();
    assert.equal(session.id, "s1");
    assert.deepEqual(calls, [["http://localhost:8001/api/sessions", "POST"]]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("createSession fails with a clear error when the backend never responds", async (t) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (url, options) =>
    new Promise((_, reject) => {
      options.signal.addEventListener("abort", () => {
        const error = new Error("aborted");
        error.name = "AbortError";
        reject(error);
      });
    });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const { api } = await import("./api.ts");
    const pending = api.createSession();
    t.mock.timers.tick(15000);
    await assert.rejects(pending, /did not respond within 15 seconds/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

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

test("uploads a browser blob: recording as a real .webm file", async () => {
  const originalFetch = globalThis.fetch;
  let posted = null;
  globalThis.fetch = async (url, options = {}) => {
    if (url === "blob:http://localhost:8081/abc") {
      return new Response(new Blob(["webm-bytes"], { type: "audio/webm;codecs=opus" }));
    }
    if (url.endsWith("/api/clip-upload-capabilities")) {
      return new Response(JSON.stringify({ protocol: 1 }), { status: 200 });
    }
    posted = { url, body: options.body };
    return new Response(JSON.stringify({ song: null, new_song_started: false }), { status: 200 });
  };
  try {
    const { api } = await import("./api.ts");
    await api.uploadClip("s1", "blob:http://localhost:8081/abc", "listen", false, "c1");
    assert.equal(posted.url, "http://localhost:8001/api/sessions/s1/clip");
    const audio = posted.body.get("audio");
    assert.ok(audio instanceof Blob, "audio part should be a Blob, not a React Native file object");
    assert.match(audio.name, /\.webm$/);
    assert.equal(await audio.text(), "webm-bytes");
    assert.equal(posted.body.get("clip_id"), "c1");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a failed Re-structure shows the server's own explanation", async () => {
  const originalFetch = globalThis.fetch;
  const { api } = await import("./api.ts");
  try {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ detail: "Claude's chart was cut off." }), { status: 502 });
    await assert.rejects(api.refineSong("s1"), { message: "Claude's chart was cut off." });
    globalThis.fetch = async () => new Response("Internal Server Error", { status: 500 });
    await assert.rejects(api.refineSong("s1"), { message: "API 500: Internal Server Error" });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("deleteSession reports a failure instead of pretending it worked", async () => {
  const originalFetch = globalThis.fetch;
  const { api } = await import("./api.ts");
  try {
    globalThis.fetch = async () => new Response("boom", { status: 500 });
    await assert.rejects(api.deleteSession("s1"), /API 500/);
    globalThis.fetch = async () => new Response('{"deleted":true}', { status: 200 });
    await api.deleteSession("s1");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("loading sessions gives up when the backend never responds", async (t) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (url, options) =>
    new Promise((_, reject) => {
      options?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const { api } = await import("./api.ts");
    for (const load of [() => api.listSessions(), () => api.getSession("s1")]) {
      const pending = load();
      const outcome = Promise.race([
        pending.then(() => "loaded", () => "gave up"),
        new Promise((resolve) => setImmediate(() => resolve("still waiting"))),
      ]);
      t.mock.timers.tick(15000);
      assert.equal(await outcome, "gave up");
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});
