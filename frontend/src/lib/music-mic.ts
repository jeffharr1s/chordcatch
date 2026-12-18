// Browsers open the mic for voice calls: echo cancellation, noise
// suppression and automatic gain are on unless asked otherwise. Those
// treat music as noise and squash it, which starves transcription and
// chord detection. expo-audio's web recorder doesn't expose these
// options, so we turn them off on every audio request the page makes.

const MUSIC: MediaTrackConstraints = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
};

export function musicAudioConstraints(
  audio: boolean | MediaTrackConstraints | undefined,
): boolean | MediaTrackConstraints | undefined {
  if (!audio) return audio;
  return { ...(audio === true ? {} : audio), ...MUSIC };
}

// ---- Chosen microphone (item 0.7) ----

const MIC_KEY = "chordcatch.micDeviceId";

type KeyValueStore = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

// Storage can throw (privacy settings, blocked site data). A failure must
// never stop recording: it just means "no saved mic".
function browserStore(): KeyValueStore | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function getMicDeviceId(store: KeyValueStore | null = browserStore()): string | null {
  try {
    return store?.getItem(MIC_KEY) || null;
  } catch {
    return null;
  }
}

export function setMicDeviceId(id: string | null, store: KeyValueStore | null = browserStore()): void {
  if (!store) return;
  try {
    if (id) store.setItem(MIC_KEY, id);
    else store.removeItem(MIC_KEY);
  } catch {
    // Not saved; recordings use the default mic.
  }
}

// "ideal", not "exact": if the chosen mic is unplugged the browser uses
// the default one instead of refusing to record.
export function withPreferredMic(
  audio: boolean | MediaTrackConstraints | undefined,
  deviceId: string | null,
): boolean | MediaTrackConstraints | undefined {
  if (!audio || !deviceId) return audio;
  if (audio !== true && audio.deviceId) return audio;
  return { ...(audio === true ? {} : audio), deviceId: { ideal: deviceId } };
}

export type MicOption = { id: string | null; label: string };

type DeviceLike = { kind: string; deviceId: string; label: string };

// Chrome adds "default" and "communications" entries that repeat a real
// device; "System default" stands in for them.
export function micOptions(devices: DeviceLike[]): MicOption[] {
  const inputs = devices.filter(
    // Before mic permission Chrome returns one placeholder with an empty id.
    (d) => d.kind === "audioinput" && d.deviceId && d.deviceId !== "default" && d.deviceId !== "communications",
  );
  return [
    { id: null, label: "System default" },
    ...inputs.map((d, i) => ({ id: d.deviceId, label: d.label || `Microphone ${i + 1}` })),
  ];
}

// Browsers hide device names (and ids) until the page may use the mic.
export function micNamesHidden(devices: DeviceLike[]): boolean {
  return devices.some((d) => d.kind === "audioinput" && !d.label);
}

// ---- Wrapper ----

type MediaDevicesLike = {
  getUserMedia: (constraints?: MediaStreamConstraints) => Promise<unknown>;
};

const INSTALLED = Symbol.for("chordcatch.musicMic");

export function installMusicMic(
  mediaDevices: MediaDevicesLike | undefined,
  chosenMic: () => string | null = () => null,
): void {
  if (!mediaDevices?.getUserMedia) return;
  const original = mediaDevices.getUserMedia as MediaDevicesLike["getUserMedia"] & {
    [INSTALLED]?: true;
  };
  if (original[INSTALLED]) return;
  const wrapped = (constraints?: MediaStreamConstraints) =>
    original.call(
      mediaDevices,
      constraints?.audio
        ? { ...constraints, audio: musicAudioConstraints(withPreferredMic(constraints.audio, chosenMic())) }
        : constraints,
    );
  (wrapped as typeof original)[INSTALLED] = true;
  mediaDevices.getUserMedia = wrapped;
}
