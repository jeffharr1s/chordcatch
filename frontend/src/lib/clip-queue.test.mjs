import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { ClipQueue } from "./clip-queue.ts";

const clip = (id, newSong = false) => ({
  id,
  sessionId: "session",
  uri: `file://${id}.m4a`,
  mode: "listen",
  newSong,
});

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

async function waitFor(predicate) {
  const deadline = Date.now() + 2000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error("Timed out waiting for queue");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function storage() {
  let items = [];
  return {
    load: async () => structuredClone(items),
    save: async (next) => { items = structuredClone(next); },
    get items() { return structuredClone(items); },
  };
}

test("slow uploads preserve recording order and song boundaries", async () => {
  const saved = storage();
  const first = deferred();
  const calls = [];
  const queue = new ClipQueue({
    load: saved.load,
    save: saved.save,
    preserve: async (item) => `document://${item.id}`,
    upload: async (item) => {
      calls.push([item.id, item.newSong]);
      if (item.id === "first") await first.promise;
      return item.id;
    },
    status: async () => ({ status: "not_found" }),
  }, 5);
  await queue.enqueue(clip("first", true));
  await queue.enqueue(clip("second"));
  await waitFor(() => calls.length === 1);
  assert.deepEqual(calls, [["first", true]]);
  assert.equal(saved.items.length, 2);
  first.resolve();
  await waitFor(() => saved.items.length === 0);
  assert.deepEqual(calls, [["first", true], ["second", false]]);
});

test("a lost response is reconciled before another upload", async () => {
  const saved = storage();
  const calls = [];
  let committed = false;
  const queue = new ClipQueue({
    load: saved.load,
    save: saved.save,
    preserve: async (item) => `document://${item.id}`,
    upload: async (item) => {
      calls.push(item.id);
      if (item.id === "first") {
        committed = true;
        throw new Error("response lost");
      }
      return item.id;
    },
    status: async () => committed
      ? { status: "completed", result: "first" }
      : { status: "not_found" },
  }, 5);
  await queue.enqueue(clip("first", true));
  await queue.enqueue(clip("second"));
  await waitFor(() => saved.items.length === 0);
  assert.deepEqual(calls, ["first", "second"]);
});

test("a restart restores saved clips and checks status before retrying", async () => {
  const saved = storage();
  const stalled = deferred();
  const firstQueue = new ClipQueue({
    load: saved.load,
    save: saved.save,
    preserve: async (item) => `document://${item.id}`,
    upload: async () => stalled.promise,
    status: async () => ({ status: "not_found" }),
  }, 5);
  await firstQueue.enqueue(clip("first", true));
  await waitFor(() => saved.items[0]?.sent === true);
  assert.equal(saved.items[0].uri, "document://first");

  const operations = [];
  let checks = 0;
  const restarted = new ClipQueue({
    load: saved.load,
    save: saved.save,
    preserve: async () => { throw new Error("already preserved"); },
    upload: async (item) => { operations.push(`upload:${item.id}`); return item.id; },
    status: async (item) => {
      operations.push(`status:${item.id}`);
      checks += 1;
      return checks === 1
        ? { status: "processing" }
        : { status: "completed", result: item.id };
    },
  }, 5);
  await restarted.start();
  await waitFor(() => saved.items.length === 0);
  assert.deepEqual(operations, ["status:first", "status:first"]);
});

test("a missing server request retries the same clip ID", async () => {
  const saved = storage();
  const calls = [];
  const queue = new ClipQueue({
    load: saved.load,
    save: saved.save,
    preserve: async (item) => `document://${item.id}`,
    upload: async (item) => {
      calls.push(item.id);
      if (calls.length === 1) throw new Error("offline");
      return item.id;
    },
    status: async () => ({ status: "not_found" }),
  }, 5);
  await queue.enqueue(clip("first", true));
  await waitFor(() => saved.items.length === 0);
  assert.deepEqual(calls, ["first", "first"]);
});

test("an unknown outcome stays saved and blocks later clips", async () => {
  const saved = storage();
  const calls = [];
  let confirm;
  const confirmed = new Promise((resolve) => { confirm = resolve; });
  const queue = new ClipQueue({
    load: saved.load,
    save: saved.save,
    preserve: async (item) => `document://${item.id}`,
    upload: async (item) => {
      calls.push(item.id);
      if (item.id === "first") throw new Error("timeout");
      return item.id;
    },
    status: async () => {
      await confirmed;
      return { status: "completed", result: "first" };
    },
  }, 5);
  await queue.enqueue(clip("first", true));
  await queue.enqueue(clip("second"));
  await waitFor(() => calls.length === 1);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(calls, ["first"]);
  assert.equal(saved.items.length, 2);
  confirm();
  await waitFor(() => saved.items.length === 0);
  assert.deepEqual(calls, ["first", "second"]);
});

test("an interrupted capture survives restart and requires explicit recovery", async () => {
  const saved = storage();
  const calls = [];
  const dependencies = {
    load: saved.load,
    save: saved.save,
    preserve: async (item) => item.uri,
    upload: async (item) => { calls.push([item.id, item.newSong]); return item.id; },
    status: async () => ({ status: "not_found" }),
  };
  const original = new ClipQueue(dependencies, 5);
  await original.beginCapture(clip("first"));
  await original.markCapture("first");
  assert.equal(saved.items[0].capture, "active");
  assert.equal(saved.items[0].newSong, true);
  assert.deepEqual(calls, []);

  const restarted = new ClipQueue(dependencies, 5);
  let snapshot;
  restarted.subscribe((value) => { snapshot = value; });
  await restarted.start();
  assert.equal(saved.items[0].capture, "interrupted");
  assert.equal(snapshot.interrupted, 1);
  assert.deepEqual(calls, []);
  await restarted.recoverInterrupted();
  await waitFor(() => saved.items.length === 0);
  assert.deepEqual(calls, [["first", true]]);
});

test("a new capture is registered while the preceding upload is slow", async () => {
  const saved = storage();
  const slow = deferred();
  const calls = [];
  const queue = new ClipQueue({
    load: saved.load,
    save: saved.save,
    preserve: async (item) => item.uri,
    upload: async (item) => {
      calls.push(item.id);
      if (item.id === "first") await slow.promise;
      return item.id;
    },
    status: async () => ({ status: "not_found" }),
  }, 5);
  await queue.beginCapture(clip("first"));
  await queue.finishCapture("first", "file://first.m4a");
  await waitFor(() => calls.length === 1);
  await queue.beginCapture(clip("second"));
  assert.equal(saved.items[1].capture, "active");
  await queue.finishCapture("second", "file://second.m4a");
  assert.deepEqual(calls, ["first"]);
  slow.resolve();
  await waitFor(() => saved.items.length === 0);
  assert.deepEqual(calls, ["first", "second"]);
});

test("a failed older upload does not discard a newer marked capture", async () => {
  const saved = storage();
  const finishFirst = deferred();
  const allowStatus = deferred();
  const calls = [];
  let statusStarted = false;
  const queue = new ClipQueue({
    load: saved.load,
    save: saved.save,
    preserve: async (item) => item.uri,
    upload: async (item) => {
      calls.push([item.id, item.newSong]);
      if (item.id === "first") {
        await finishFirst.promise;
        throw new Error("response lost");
      }
      return item.id;
    },
    status: async () => {
      statusStarted = true;
      await allowStatus.promise;
      return { status: "completed", result: "first" };
    },
  }, 5);
  await queue.beginCapture(clip("first"));
  await queue.markCapture("first");
  await queue.finishCapture("first", "file://first.m4a");
  await waitFor(() => calls.length === 1);
  await queue.beginCapture(clip("second"));
  await queue.markCapture("second");
  await queue.finishCapture("second", "file://second.m4a");
  finishFirst.resolve();
  await waitFor(() => statusStarted);
  assert.deepEqual(saved.items.map((item) => [item.id, item.newSong]), [
    ["first", true], ["second", true],
  ]);
  allowStatus.resolve();
  await waitFor(() => saved.items.length === 0);
  assert.deepEqual(calls, [["first", true], ["second", true]]);
});

test("capture metadata survives a process restart", async () => {
  const directory = await mkdtemp(join(tmpdir(), "chordcatch-queue-test-"));
  const file = join(directory, "queue.json");
  const script = `
    import assert from "node:assert/strict";
    import { readFile, writeFile } from "node:fs/promises";
    import { ClipQueue } from ${JSON.stringify(new URL("./clip-queue.ts", import.meta.url).href)};
    const file = ${JSON.stringify(file)};
    const queue = new ClipQueue({
      load: async () => JSON.parse(await readFile(file, "utf8")),
      save: async items => writeFile(file, JSON.stringify(items)),
      preserve: async clip => clip.uri,
      upload: async clip => clip.id,
      status: async () => ({ status: "not_found" }),
    }, 5);
    if (process.argv[1] === "capture") {
      await writeFile(file, "[]");
      await queue.beginCapture({ id: "clip", sessionId: "session", uri: "file://clip.m4a", mode: "listen", newSong: false });
      await queue.markCapture("clip");
    } else {
      let snapshot;
      queue.subscribe(value => { snapshot = value; });
      await queue.start();
      assert.equal(snapshot.interrupted, 1);
      assert.equal(JSON.parse(await readFile(file, "utf8"))[0].newSong, true);
      await queue.recoverInterrupted();
      const deadline = Date.now() + 2000;
      while (snapshot.pending) {
        if (Date.now() > deadline) throw new Error("Recovery timed out");
        await new Promise(resolve => setTimeout(resolve, 5));
      }
    }
  `;
  try {
    for (const phase of ["capture", "restart"]) {
      const child = spawnSync(process.execPath, [
        "--experimental-strip-types", "--input-type=module", "-e", script, phase,
      ], { encoding: "utf8" });
      assert.equal(child.status, 0, child.stderr);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
