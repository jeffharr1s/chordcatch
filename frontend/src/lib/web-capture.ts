// Browser recording differs from native in one important way: expo-audio's web
// recorder only creates its blob: URL when a clip *stops*, while native recorders
// know their file path as soon as they are prepared. The clip queue needs a uri
// when a capture begins, so web captures start with a placeholder that
// finishCapture() later replaces with the real blob: URL.

export const WEB_CAPTURE_PREFIX = "web-capture:";

export function initialCaptureUri(
  recorderUri: string | null,
  clipId: string,
  isWeb: boolean,
): string {
  // On web, recorder.uri may still hold the previous clip's blob URL, so never trust it here.
  if (isWeb) return `${WEB_CAPTURE_PREFIX}${clipId}`;
  if (!recorderUri) throw new Error("The recorder did not provide a clip file.");
  return recorderUri;
}
