import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";

import { api, type ClipResult } from "./api";
import { ClipQueue, type QueuedClip } from "./clip-queue";

const STORAGE_KEY = "chordcatch.clipQueue.v1";

function isQueuedClip(value: unknown): value is QueuedClip {
  if (!value || typeof value !== "object") return false;
  const clip = value as Record<string, unknown>;
  return (
    typeof clip.id === "string" &&
    typeof clip.sessionId === "string" &&
    typeof clip.uri === "string" &&
    (clip.mode === "identify" || clip.mode === "listen") &&
    typeof clip.newSong === "boolean" &&
    typeof clip.createdAt === "number" &&
    Number.isFinite(clip.createdAt) &&
    typeof clip.durable === "boolean" &&
    typeof clip.sent === "boolean" &&
    (clip.capture === undefined || clip.capture === "active" || clip.capture === "interrupted")
  );
}

// Browser: clips live only in memory (blob: URLs die with the tab), so there is
// nothing worth saving or restoring across page loads. Agreed MVP trade-off: a
// tab refresh mid-recording loses the last unsent clip or two.
const webQueue = (): ClipQueue<ClipResult> => {
  return new ClipQueue<ClipResult>({
    load: async () => [],
    save: async () => {},
    preserve: async (clip) => clip.uri,
    async upload(clip) {
      const result = await api.uploadClip(
        clip.sessionId, clip.uri, clip.mode, clip.newSong, clip.id,
      );
      URL.revokeObjectURL(clip.uri); // free the recording's memory once the server has it
      return result;
    },
    status: (clip) => api.getClipUploadStatus(clip.sessionId, clip.id),
  });
};

const nativeQueue = (): ClipQueue<ClipResult> => new ClipQueue<ClipResult>({
  async load() {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || !parsed.every(isQueuedClip)) {
      throw new Error("Saved clip queue is invalid; recordings were not removed.");
    }
    return parsed;
  },
  save: (items) => AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items)),
  async preserve(clip) {
    if (!FileSystem.documentDirectory) {
      throw new Error("Persistent recording storage is unavailable.");
    }
    const dir = `${FileSystem.documentDirectory}chordcatch-clips/`;
    const target = `${dir}${clip.id}.m4a`;
    const temporary = `${target}.copying`;
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    if (!(await FileSystem.getInfoAsync(target)).exists) {
      if ((await FileSystem.getInfoAsync(temporary)).exists) {
        await FileSystem.deleteAsync(temporary);
      }
      await FileSystem.copyAsync({ from: clip.uri, to: temporary });
      await FileSystem.moveAsync({ from: temporary, to: target });
    }
    return target;
  },
  upload: (clip) =>
    api.uploadClip(clip.sessionId, clip.uri, clip.mode, clip.newSong, clip.id),
  status: (clip) => api.getClipUploadStatus(clip.sessionId, clip.id),
});

export const clipQueue = Platform.OS === "web" ? webQueue() : nativeQueue();
