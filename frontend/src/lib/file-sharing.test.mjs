import assert from "node:assert/strict";
import test from "node:test";

import { copyForSharing, downloadPdf } from "./file-sharing.ts";

test("downloads a successful PDF and rejects non-success responses", async () => {
  const task = {
    downloadAsync: async () => ({ uri: "file://setlist.pdf", status: 200 }),
    cancelAsync: async () => {},
  };
  assert.equal(await downloadPdf(task), "file://setlist.pdf");
  task.downloadAsync = async () => ({ uri: "file://error.json", status: 404 });
  await assert.rejects(downloadPdf(task), /HTTP 404/);
});

test("a stalled download times out even if cancellation stalls", async () => {
  let cancelled = false;
  const never = new Promise(() => {});
  await assert.rejects(downloadPdf({
    downloadAsync: () => never,
    cancelAsync: () => { cancelled = true; return never; },
  }, 10), /timed out/);
  assert.equal(cancelled, true);
});

test("shares the original image when copying fails", async () => {
  const originalWarn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(
      await copyForSharing("original", "copy", async () => { throw new Error("disk"); }),
      "original",
    );
    assert.equal(await copyForSharing("original", "copy", async () => {}), "copy");
  } finally {
    console.warn = originalWarn;
  }
});
