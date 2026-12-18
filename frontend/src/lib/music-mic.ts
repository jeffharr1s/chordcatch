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

type MediaDevicesLike = {
  getUserMedia: (constraints?: MediaStreamConstraints) => Promise<unknown>;
};

const INSTALLED = Symbol.for("chordcatch.musicMic");

export function installMusicMic(mediaDevices: MediaDevicesLike | undefined): void {
  if (!mediaDevices?.getUserMedia) return;
  const original = mediaDevices.getUserMedia as MediaDevicesLike["getUserMedia"] & {
    [INSTALLED]?: true;
  };
  if (original[INSTALLED]) return;
  const wrapped = (constraints?: MediaStreamConstraints) =>
    original.call(
      mediaDevices,
      constraints?.audio ? { ...constraints, audio: musicAudioConstraints(constraints.audio) } : constraints,
    );
  (wrapped as typeof original)[INSTALLED] = true;
  mediaDevices.getUserMedia = wrapped;
}
