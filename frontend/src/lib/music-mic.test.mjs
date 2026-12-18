import { test } from "node:test";
import assert from "node:assert/strict";

import { musicAudioConstraints, installMusicMic } from "./music-mic.ts";

const OFF = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

test("audio: true becomes call processing turned off", () => {
  assert.deepEqual(musicAudioConstraints(true), OFF);
});

test("keeps a chosen device while turning processing off", () => {
  assert.deepEqual(musicAudioConstraints({ deviceId: { exact: "usb-mic" } }), {
    deviceId: { exact: "usb-mic" },
    ...OFF,
  });
});

test("no audio requested stays as it was", () => {
  assert.equal(musicAudioConstraints(false), false);
  assert.equal(musicAudioConstraints(undefined), undefined);
});

test("installMusicMic rewrites audio requests and leaves video alone", async () => {
  const seen = [];
  // A real getUserMedia fails when called without its mediaDevices receiver.
  const mediaDevices = {
    async getUserMedia(c) {
      if (this !== mediaDevices) throw new TypeError("Illegal invocation");
      seen.push(c);
      return "stream";
    },
  };
  installMusicMic(mediaDevices);
  installMusicMic(mediaDevices); // a second install must not wrap twice

  assert.equal(await mediaDevices.getUserMedia({ audio: true }), "stream");
  await mediaDevices.getUserMedia({ video: true });

  assert.deepEqual(seen[0], { audio: OFF });
  assert.deepEqual(seen[1], { video: true });
});
