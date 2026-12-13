import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { ClipQueue } from "./clip-queue.ts";
import { prepareToLeaveRecording, recoverRecording } from "./recording-recovery.ts";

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

test("queue initialization can be retried after a transient storage failure", async () => {
  let attempts = 0;
  const queue = new ClipQueue({
    load: async () => {
      if (++attempts === 1) throw new Error("storage unavailable");
      return [];
    },
    save: async () => {},
    preserve: async (item) => item.uri,
    upload: async (item) => item.id,
    status: async () => ({ status: "not_found" }),
  }, 5);
  await assert.rejects(queue.start(), /storage unavailable/);
  await queue.start();
  assert.equal(attempts, 2);
});

test("restoration retries a failed save without reclassifying later active captures", async () => {
  const saved = storage();
  await saved.save([{ ...clip("interrupted"), createdAt: 1, durable: false, sent: false, capture: "active" }]);
  let fail = true;
  const queue = new ClipQueue({
    load: saved.load,
    save: async (items) => {
      if (fail) throw new Error("storage unavailable");
      await saved.save(items);
    },
    preserve: async (item) => item.uri,
    upload: async (item) => item.id,
    status: async () => ({ status: "not_found" }),
  }, 5);
  await assert.rejects(queue.start(), /storage unavailable/);
  fail = false;
  await queue.start();
  await queue.beginCapture(clip("live"));
  await queue.start();
  assert.equal(saved.items[0].capture, "interrupted");
  assert.equal(saved.items[1].capture, "active");
});

test("navigation waits for recording to stop and preserves failed captures", async () => {
  let stopped = 0;
  const stop = async () => { stopped++; return true; };
  assert.equal(await prepareToLeaveRecording(true, true, stop, () => false), "busy");
  assert.equal(stopped, 0);
  assert.equal(await prepareToLeaveRecording(false, true, async () => false, () => true), "recover");
  assert.equal(await prepareToLeaveRecording(false, false, stop, () => true), "recover");
  assert.equal(await prepareToLeaveRecording(false, true, stop, () => false), "ready");
  assert.equal(stopped, 1);
});

test("recording recovery retains an interrupted clip and requires a successful stop", async () => {
  const saved = storage();
  const queue = new ClipQueue({
    load: saved.load,
    save: saved.save,
    preserve: async (item) => item.uri,
    upload: async (item) => item.id,
    status: async () => ({ status: "not_found" }),
  }, 5);
  await queue.beginCapture(clip("first"));
  await queue.markCapture("first");
  let failStop = true;
  const recorder = {
    isRecording: true,
    getStatus: () => ({ canRecord: true, isRecording: true }),
    stop: async () => {
      if (failStop) throw new Error("microphone unavailable");
      recorder.isRecording = false;
    },
  };
  await assert.rejects(recoverRecording(recorder, queue, "first"), /microphone unavailable/);
  assert.equal(saved.items[0].capture, "active");
  failStop = false;
  await recoverRecording(recorder, queue, "first");
  assert.equal(saved.items[0].capture, "interrupted");
  assert.equal(saved.items[0].newSong, true);
  assert.equal(saved.items[0].uri, "file://first.m4a");
  await queue.recoverInterrupted();
  await waitFor(() => saved.items.length === 0);
});

test("a stopped clip can be saved after its screen is reopened", async () => {
  const saved = storage();
  const saveGate = deferred();
  let failFinish = true;
  let finishSaves = 0;
  const uploads = [];
  const queue = new ClipQueue({
    load: saved.load,
    save: async (items) => {
      if (
        items.some((item) => item.id === "first" && !item.capture) &&
        saved.items.some((item) => item.id === "first" && item.capture === "active")
      ) {
        finishSaves++;
        if (failFinish) throw new Error("storage unavailable");
        await saveGate.promise;
      }
      await saved.save(items);
    },
    preserve: async (item) => item.uri,
    upload: async (item) => {
      uploads.push([item.id, item.uri, item.newSong]);
      return item.id;
    },
    status: async () => ({ status: "not_found" }),
  }, 5);
  await queue.beginCapture(clip("first"));
  await queue.markCapture("first");
  await assert.rejects(queue.finishCapture("first", "file://stopped.m4a"), /storage unavailable/);
  await queue.enqueue(clip("second"));

  let snapshot;
  const unsubscribe = queue.subscribe((value) => { snapshot = value; });
  unsubscribe();
  queue.subscribe((value) => { snapshot = value; });
  assert.equal(snapshot.stopped, 1);
  assert.equal(saved.items[0].capture, "active");
  assert.deepEqual(uploads, []);
  await assert.rejects(queue.retryStoppedCaptures(), /storage unavailable/);
  assert.equal(snapshot.stopped, 1);

  failFinish = false;
  const retry = queue.retryStoppedCaptures();
  await waitFor(() => finishSaves === 3);
  const recovery = recoverRecording({
    isRecording: false,
    getStatus: () => ({ canRecord: false, isRecording: false }),
    stop: async () => { throw new Error("already stopped"); },
  }, queue, "first");
  saveGate.resolve();
  await Promise.all([retry, recovery]);
  await waitFor(() => saved.items.length === 0);
  assert.equal(snapshot.stopped, 0);
  assert.equal(finishSaves, 3);
  assert.deepEqual(uploads, [
    ["first", "file://stopped.m4a", true],
    ["second", "file://second.m4a", false],
  ]);
});

test("a failed unmount recovery remains visible and can be retried", async () => {
  const saved = storage();
  let fail = false;
  const queue = new ClipQueue({
    load: saved.load,
    save: async (items) => {
      if (fail) throw new Error("storage unavailable");
      await saved.save(items);
    },
    preserve: async (item) => item.uri,
    upload: async (item) => item.id,
    status: async () => ({ status: "not_found" }),
  }, 5);
  await queue.beginCapture(clip("first"));
  fail = true;
  await assert.rejects(queue.recoverCapture("first"), /storage unavailable/);
  let snapshot;
  queue.subscribe((value) => { snapshot = value; });
  assert.equal(snapshot.unrecovered, 1);
  fail = false;
  await queue.retryUnrecoveredCaptures();
  assert.equal(snapshot.unrecovered, 0);
  assert.equal(saved.items[0].capture, "interrupted");
  await queue.recoverInterrupted();
  await waitFor(() => saved.items.length === 0);
});

test("an unstarted capture is discarded without blocking later clips", async () => {
  const saved = storage();
  const uploads = [];
  const queue = new ClipQueue({
    load: saved.load,
    save: saved.save,
    preserve: async (item) => item.uri,
    upload: async (item) => { uploads.push(item.id); return item.id; },
    status: async () => ({ status: "not_found" }),
  }, 5);
  await queue.beginCapture(clip("unstarted"));
  await queue.enqueue(clip("next"));
  await queue.discardUnstartedCapture("unstarted");
  await waitFor(() => saved.items.length === 0);
  assert.deepEqual(uploads, ["next"]);
});

test("a failed unstarted-capture discard retains a recoverable queue entry", async () => {
  const saved = storage();
  let fail = false;
  const queue = new ClipQueue({
    load: saved.load,
    save: async (items) => {
      if (fail) throw new Error("storage unavailable");
      await saved.save(items);
    },
    preserve: async (item) => item.uri,
    upload: async (item) => item.id,
    status: async () => ({ status: "not_found" }),
  }, 5);
  await queue.beginCapture(clip("unstarted"));
  let snapshot;
  queue.subscribe((value) => { snapshot = value; });
  fail = true;
  await assert.rejects(queue.discardUnstartedCapture("unstarted"), /storage unavailable/);
  assert.equal(snapshot.unrecovered, 1);
  assert.equal(saved.items[0].capture, "active");
  fail = false;
  await queue.retryUnrecoveredCaptures();
  assert.equal(snapshot.unrecovered, 0);
  assert.equal(saved.items[0].capture, "interrupted");
});

test("a failed discard falls back to preserving the capture", async () => {
  const saved = storage();
  let failDiscard = false;
  const queue = new ClipQueue({
    load: saved.load,
    save: async (items) => {
      if (failDiscard && items.length === 0) throw new Error("storage unavailable");
      await saved.save(items);
    },
    preserve: async (item) => item.uri,
    upload: async (item) => item.id,
    status: async () => ({ status: "not_found" }),
  }, 5);
  await queue.beginCapture(clip("unstarted"));
  failDiscard = true;
  await queue.discardUnstartedCapture("unstarted");
  assert.equal(saved.items[0].capture, "interrupted");
});

test("completed recovery is idempotent and does not affect a reused capture ID", async () => {
  const saved = storage();
  let failFinish = true;
  const queue = new ClipQueue({
    load: saved.load,
    save: async (items) => {
      if (failFinish && items.some((item) => item.id === "first" && !item.capture)) {
        throw new Error("storage unavailable");
      }
      await saved.save(items);
    },
    preserve: async (item) => item.uri,
    upload: async (item) => item.id,
    status: async () => ({ status: "not_found" }),
  }, 5);
  await queue.beginCapture(clip("first"));
  await assert.rejects(queue.finishCapture("first", "file://first.m4a"), /storage unavailable/);
  failFinish = false;
  await queue.retryStoppedCaptures();
  await waitFor(() => saved.items.length === 0);
  await queue.recoverCapture("first");
  await queue.recoverCapture("first");
  await queue.beginCapture(clip("first"));
  await queue.recoverCapture("first");
  assert.equal(saved.items[0].capture, "interrupted");
});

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

test("an in-flight duplicate response is reconciled before the next clip", async () => {
  const saved = storage();
  const calls = [];
  let statusChecks = 0;
  const queue = new ClipQueue({
    load: saved.load,
    save: saved.save,
    preserve: async (item) => item.uri,
    upload: async (item) => {
      calls.push(item.id);
      if (item.id === "first") {
        throw new Error(calls.length === 1 ? "timeout" : "API 409: processing");
      }
      return item.id;
    },
    status: async () => {
      statusChecks++;
      if (statusChecks === 1) return { status: "not_found" };
      if (statusChecks === 2) return { status: "processing" };
      if (statusChecks === 3) return { status: "uncertain" };
      return { status: "completed", result: "first" };
    },
  }, 5);
  await queue.enqueue(clip("first", true));
  await queue.enqueue(clip("second"));
  await waitFor(() => saved.items.length === 0);
  assert.deepEqual(calls, ["first", "first", "second"]);
  assert.equal(statusChecks, 4);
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
