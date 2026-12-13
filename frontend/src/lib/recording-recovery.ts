type Recorder = {
  isRecording: boolean;
  getStatus: () => { canRecord: boolean; isRecording: boolean };
  stop: () => Promise<void>;
};

type CaptureQueue = {
  start: () => Promise<void>;
  recoverCapture: (id: string) => Promise<void>;
};

export async function recoverRecording(
  recorder: Recorder,
  queue: CaptureQueue,
  activeClipId: string | null,
): Promise<void> {
  await queue.start();
  const status = recorder.getStatus();
  if (recorder.isRecording || status.isRecording || status.canRecord) {
    await recorder.stop();
  }
  if (activeClipId) await queue.recoverCapture(activeClipId);
}

export async function prepareToLeaveRecording(
  transitioning: boolean,
  recording: boolean,
  stop: () => Promise<boolean>,
  hasCapture: () => boolean,
): Promise<"ready" | "busy" | "recover"> {
  if (transitioning) return "busy";
  if (recording && !(await stop())) return "recover";
  return hasCapture() ? "recover" : "ready";
}
