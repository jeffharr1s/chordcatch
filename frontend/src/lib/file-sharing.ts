type DownloadResult = { uri: string; status: number };
type DownloadTask = {
  downloadAsync: () => Promise<DownloadResult | undefined>;
  cancelAsync: () => Promise<void>;
};

export async function downloadPdf(task: DownloadTask, timeoutMs = 30000): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      task.downloadAsync(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          void task.cancelAsync().catch((error: unknown) =>
            console.warn("Could not cancel timed-out PDF download", error),
          );
          reject(new Error("Setlist download timed out."));
        }, timeoutMs);
      }),
    ]);
    if (!result) throw new Error("Setlist download was cancelled.");
    if (result.status < 200 || result.status >= 300) {
      throw new Error(`Setlist download failed (HTTP ${result.status}).`);
    }
    return result.uri;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function copyForSharing(
  uri: string,
  dest: string,
  copy: (from: string, to: string) => Promise<void>,
): Promise<string> {
  if (uri === dest) return uri;
  try {
    await copy(uri, dest);
    return dest;
  } catch (error) {
    console.warn("Could not copy chart image; sharing the original", error);
    return uri;
  }
}
