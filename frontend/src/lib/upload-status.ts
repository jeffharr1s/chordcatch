export function uploadStatusText(pending: number, error: string | null): string {
  if (pending === 0) return "All clips uploaded";
  const clips = `${pending} ${pending === 1 ? "clip" : "clips"}`;
  return error ? `Upload problem, ${clips} waiting: ${error}` : `Uploading: ${clips} left`;
}
