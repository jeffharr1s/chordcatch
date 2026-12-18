import { test } from "node:test";
import assert from "node:assert/strict";

import {
  musicAudioConstraints,
  installMusicMic,
  withPreferredMic,
  getMicDeviceId,
  setMicDeviceId,
  micOptions,
  micNamesHidden,
} from "./music-mic.ts";

function memoryStore() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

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

// Item 0.7: microphone picker.

test("the chosen mic is saved, read back, and cleared", () => {
  const store = memoryStore();
  assert.equal(getMicDeviceId(store), null);
  setMicDeviceId("usb-mic", store);
  assert.equal(getMicDeviceId(store), "usb-mic");
  setMicDeviceId(null, store);
  assert.equal(getMicDeviceId(store), null);
});

test("blocked storage means no chosen mic instead of an error", () => {
  const blocked = {
    getItem() { throw new Error("SecurityError"); },
    setItem() { throw new Error("SecurityError"); },
    removeItem() { throw new Error("SecurityError"); },
  };
  assert.equal(getMicDeviceId(blocked), null);
  setMicDeviceId("usb-mic", blocked); // must not throw
});

test("no storage (native app) means no chosen mic", () => {
  assert.equal(getMicDeviceId(null), null);
  setMicDeviceId("usb-mic", null); // must not throw
});

test("the chosen mic is preferred, so an unplugged mic falls back to the default", () => {
  assert.deepEqual(withPreferredMic(true, "usb-mic"), { deviceId: { ideal: "usb-mic" } });
  assert.equal(withPreferredMic(true, null), true);
  assert.equal(withPreferredMic(false, "usb-mic"), false);
});

test("a device the recorder asked for explicitly wins over the saved one", () => {
  const asked = { deviceId: { exact: "webcam" } };
  assert.deepEqual(withPreferredMic(asked, "usb-mic"), asked);
});

test("recordings use the chosen mic with call processing off", async () => {
  const seen = [];
  const mediaDevices = { async getUserMedia(c) { seen.push(c); return "stream"; } };
  installMusicMic(mediaDevices, () => "usb-mic");
  await mediaDevices.getUserMedia({ audio: true });
  assert.deepEqual(seen[0], { audio: { deviceId: { ideal: "usb-mic" }, ...OFF } });
});

test("micOptions lists real inputs after a System default entry", () => {
  const devices = [
    { kind: "audioinput", deviceId: "default", label: "Default - USB Mic" },
    { kind: "audioinput", deviceId: "communications", label: "Communications - Webcam" },
    { kind: "audioinput", deviceId: "usb", label: "USB Mic (Blue Yeti)" },
    { kind: "audiooutput", deviceId: "spk", label: "Speakers" },
    { kind: "audioinput", deviceId: "cam", label: "" },
  ];
  assert.deepEqual(micOptions(devices), [
    { id: null, label: "System default" },
    { id: "usb", label: "USB Mic (Blue Yeti)" },
    { id: "cam", label: "Microphone 2" },
  ]);
  assert.equal(micNamesHidden(devices), true);
});

test("before mic permission only System default is offered", () => {
  const devices = [{ kind: "audioinput", deviceId: "", label: "" }];
  assert.deepEqual(micOptions(devices), [{ id: null, label: "System default" }]);
  assert.equal(micNamesHidden(devices), true);
  assert.equal(micNamesHidden([{ kind: "audioinput", deviceId: "usb", label: "USB Mic" }]), false);
});
