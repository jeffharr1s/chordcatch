import type { QueueSnapshot } from "./clip-queue";

// The user waits for this line before changing a song, so it must never claim
// more progress than there is.
export function uploadStatusText(queue: QueueSnapshot, recording: boolean): string {
  const { pending, error, interrupted, stopped, unrecovered } = queue;
  if (stopped || unrecovered) return "Not finished: a recording is not saved yet";
  if (interrupted) return "Not finished: an interrupted recording needs recovery";
  if (pending === 0) return recording ? "Recording: earlier clips uploaded" : "All clips uploaded";
  const clips = `${pending} ${pending === 1 ? "clip" : "clips"}`;
  return error ? `Upload problem, ${clips} waiting: ${error}` : `Uploading: ${clips} left`;
}
