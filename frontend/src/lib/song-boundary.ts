export function resolveSongBoundaryUpload(
  currentVersion: number,
  submittedVersion: number,
  succeeded: boolean,
): boolean | null {
  if (currentVersion !== submittedVersion) return null;
  return !succeeded;
}
