import type { Song } from "./api";

export function reconcileSong(songs: Song[], incoming: Song): Song[] {
  const index = songs.findIndex((song) => song.id === incoming.id);
  if (index < 0) return [...songs, incoming];
  const current = songs[index];
  // The backend emits UTC ISO timestamps, including microsecond precision.
  if (current.updated_at && incoming.updated_at && incoming.updated_at < current.updated_at) {
    return songs;
  }
  const next = [...songs];
  next[index] = incoming;
  return next;
}
