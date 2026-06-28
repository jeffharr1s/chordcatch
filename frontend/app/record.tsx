import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useLocalSearchParams, useRouter, Stack } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";

import { ChordLyricView } from "@/src/components/ChordLyricView";
import { RecordButton } from "@/src/components/RecordButton";
import { Waveform } from "@/src/components/Waveform";
import { api, colors, type Song } from "@/src/lib/api";

// Length of each rolling audio chunk (ms). Short enough for fast feedback,
// long enough for Whisper / ACRCloud to have a chance.
const CHUNK_MS = 15000;

type RecordMode = "identify" | "listen";

function fmtTime(s: number) {
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${sec.toString().padStart(2, "0")}`;
}

export default function RecordScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string; mode: RecordMode }>();
  const sessionId = (params.id ?? "") as string;
  const mode: RecordMode = (params.mode ?? "identify") as RecordMode;

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recState = useAudioRecorderState(recorder);

  const [songs, setSongs] = useState<Song[]>([]);
  const [permError, setPermError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [unsupported, setUnsupported] = useState(false);

  // refs so async callbacks see latest values
  const recordingRef = useRef(false);
  const songsRef = useRef<Song[]>([]);
  songsRef.current = songs;

  // Setup permissions / audio mode
  useEffect(() => {
    if (Platform.OS === "web") {
      setUnsupported(true);
      return;
    }
    (async () => {
      try {
        const perm = await requestRecordingPermissionsAsync();
        if (!perm.granted) {
          setPermError(
            perm.canAskAgain
              ? "Microphone access is required to capture audio."
              : "Microphone permission was denied. Enable it in Settings.",
          );
          return;
        }
        await setAudioModeAsync({
          playsInSilentMode: true,
          allowsRecording: true,
        });
      } catch (e) {
        console.warn("audio mode error", e);
      }
    })();
  }, []);

  // Elapsed timer
  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, [recording]);

  // Upload a finished clip URI and update songs list
  const uploadAndUpdate = useCallback(
    async (uri: string) => {
      setUploading(true);
      try {
        const res = await api.uploadClip(sessionId, uri, mode);
        setSongs((prev) => {
          const idx = prev.findIndex((s) => s.id === res.song.id);
          if (idx === -1) return [...prev, res.song];
          const next = [...prev];
          next[idx] = res.song;
          return next;
        });
        if (res.new_song_started && songsRef.current.length > 0) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
            () => {},
          );
        }
      } catch (e) {
        console.warn("upload failed", e);
      } finally {
        setUploading(false);
      }
    },
    [sessionId, mode],
  );

  // Rolling chunk loop: while recording, every CHUNK_MS we stop, upload, restart.
  const startChunkLoop = useCallback(async () => {
    recordingRef.current = true;
    setRecording(true);
    setElapsed(0);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

    const startNew = async () => {
      try {
        await recorder.prepareToRecordAsync();
        recorder.record();
      } catch (e) {
        console.warn("prepare/record failed", e);
        recordingRef.current = false;
        setRecording(false);
      }
    };

    await startNew();

    while (recordingRef.current) {
      await new Promise((r) => setTimeout(r, CHUNK_MS));
      if (!recordingRef.current) break;
      try {
        await recorder.stop();
        const uri = recorder.uri;
        if (uri) uploadAndUpdate(uri).catch(() => {});
      } catch (e) {
        console.warn("rotate stop failed", e);
      }
      if (!recordingRef.current) break;
      await startNew();
    }
  }, [recorder, uploadAndUpdate]);

  const handleStart = async () => {
    if (recordingRef.current) {
      // Stop
      recordingRef.current = false;
      setRecording(false);
      try {
        await recorder.stop();
        const uri = recorder.uri;
        if (uri) await uploadAndUpdate(uri);
      } catch (e) {
        console.warn("stop failed", e);
      }
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
      return;
    }
    if (permError) return;
    startChunkLoop();
  };

  const currentSong = songs[songs.length - 1];

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.topBar}>
        <Pressable
          testID="back-button"
          onPress={async () => {
            recordingRef.current = false;
            try {
              if (recState.isRecording) await recorder.stop();
            } catch {}
            router.back();
          }}
          style={styles.iconBtn}
        >
          <Feather name="chevron-left" size={22} color={colors.text} />
        </Pressable>
        <View style={styles.topBarMid}>
          <Text style={styles.mode}>
            MODE · {mode === "identify" ? "IDENTIFY" : "AI LISTEN"}
          </Text>
          <Text style={styles.elapsed}>{fmtTime(elapsed)}</Text>
        </View>
        <View style={styles.iconBtn}>
          {uploading ? <ActivityIndicator color={colors.amber} /> : <View />}
        </View>
      </View>

      {unsupported ? (
        <View style={styles.unsupported}>
          <Feather name="smartphone" size={32} color={colors.amber} />
          <Text style={styles.unsupportedTitle}>Use on your phone</Text>
          <Text style={styles.unsupportedSub}>
            Recording uses native microphone APIs. Open ChordCatch in Expo Go on
            your Android or iOS device to capture audio.
          </Text>
        </View>
      ) : (
        <>
          <View style={styles.waveWrap}>
            <Waveform active={recording} />
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {songs.length === 0 ? (
              <View style={styles.placeholder}>
                <Text style={styles.placeholderTitle}>
                  {recording
                    ? "Listening…"
                    : "Tap record to capture your first song"}
                </Text>
                <Text style={styles.placeholderSub}>
                  {recording
                    ? "First chord chart will appear in about 15 seconds."
                    : "Chords & lyrics will appear here and structure themselves as more is heard."}
                </Text>
              </View>
            ) : (
              songs.map((song, idx) => (
                <View
                  key={song.id}
                  style={styles.songCard}
                  testID={`session-song-card-${idx}`}
                >
                  <View style={styles.songHead}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.songTitle} numberOfLines={1}>
                        {song.title || `Song ${idx + 1}`}
                      </Text>
                      <Text style={styles.songMeta}>
                        {song.artist
                          ? `${song.artist}${song.album ? ` · ${song.album}` : ""}`
                          : song.identified
                            ? "Unknown artist"
                            : "Unidentified"}
                      </Text>
                    </View>
                    <View style={styles.keyBadge}>
                      <Text style={styles.keyBadgeText}>
                        {[
                          song.key_guess ? `KEY ${song.key_guess}` : null,
                          song.bpm ? `${song.bpm} BPM` : null,
                        ]
                          .filter(Boolean)
                          .join("  ·  ") || `CLIP · ${song.clip_count}`}
                      </Text>
                    </View>
                  </View>

                  <ChordLyricView
                    sections={song.chart}
                    rawLyrics={song.raw_lyrics}
                    refinementLevel={song.refinement_level}
                  />

                  {song === currentSong && (
                    <Pressable
                      testID={`refine-song-${song.id}`}
                      style={styles.refineBtn}
                      onPress={async () => {
                        try {
                          setUploading(true);
                          const refined = await api.refineSong(song.id);
                          setSongs((prev) =>
                            prev.map((s) => (s.id === refined.id ? refined : s)),
                          );
                        } finally {
                          setUploading(false);
                        }
                      }}
                    >
                      <Feather name="zap" size={14} color={colors.amber} />
                      <Text style={styles.refineText}>
                        Re-structure with all lyrics so far
                      </Text>
                    </Pressable>
                  )}
                </View>
              ))
            )}
            <View style={{ height: 200 }} />
          </ScrollView>

          <View style={styles.footer}>
            {permError ? (
              <Text style={styles.permError}>{permError}</Text>
            ) : null}
            <RecordButton
              recording={recording}
              onPress={handleStart}
              disabled={!!permError}
              label={
                recording
                  ? `RECORDING · ${songs.length} ${songs.length === 1 ? "song" : "songs"}`
                  : songs.length > 0
                    ? "TAP TO STOP"
                    : "TAP TO RECORD"
              }
            />
          </View>
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  topBarMid: { flex: 1, alignItems: "center" },
  mode: {
    color: colors.amber,
    fontSize: 11,
    letterSpacing: 3,
    fontWeight: "800",
  },
  elapsed: {
    color: colors.text,
    fontSize: 22,
    fontWeight: "700",
    marginTop: 4,
    fontVariant: ["tabular-nums"],
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.05)",
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  waveWrap: {
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  scroll: { flex: 1 },
  scrollContent: { padding: 18, paddingTop: 10 },
  placeholder: {
    marginTop: 30,
    padding: 22,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.03)",
    borderWidth: 1,
    borderColor: colors.border,
  },
  placeholderTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "700",
  },
  placeholderSub: {
    color: colors.textDim,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 8,
  },
  songCard: {
    backgroundColor: colors.elevated,
    borderRadius: 22,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 16,
  },
  songHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  songTitle: { color: colors.text, fontSize: 18, fontWeight: "800" },
  songMeta: { color: colors.textDim, fontSize: 12, marginTop: 4 },
  keyBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(245,158,11,0.4)",
    backgroundColor: "rgba(245,158,11,0.08)",
  },
  keyBadgeText: {
    color: colors.amber,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.5,
  },
  refineBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: "rgba(245,158,11,0.08)",
    borderWidth: 1,
    borderColor: "rgba(245,158,11,0.25)",
    marginTop: 18,
    alignSelf: "flex-start",
  },
  refineText: {
    color: colors.amber,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  footer: {
    position: "absolute",
    bottom: 24,
    left: 0,
    right: 0,
    alignItems: "center",
  },
  permError: {
    color: colors.accent,
    fontSize: 12,
    marginBottom: 12,
    textAlign: "center",
    paddingHorizontal: 24,
  },
  unsupported: {
    flex: 1,
    padding: 36,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  unsupportedTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: "700",
    marginTop: 4,
  },
  unsupportedSub: {
    color: colors.textDim,
    textAlign: "center",
    fontSize: 13,
    lineHeight: 20,
  },
});
