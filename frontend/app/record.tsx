import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  type ScrollViewInstance,
  View,
} from "react-native";
import { useLocalSearchParams, useRouter, Stack } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import * as Crypto from "expo-crypto";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";

import { ChordLyricView } from "@/src/components/ChordLyricView";
import { ChordInsights } from "@/src/components/ChordInsights";
import { TopRecordButton } from "@/src/components/TopRecordButton";
import { Waveform } from "@/src/components/Waveform";
import { api, colors, type Song } from "@/src/lib/api";
import { clipQueue } from "@/src/lib/persistent-clip-queue";

// Length of each rolling audio chunk (ms). Short enough for fast feedback,
// long enough for Whisper / ACRCloud to have a chance.
const CHUNK_MS = 10000;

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

  const recorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    directory: "document",
  });
  const recState = useAudioRecorderState(recorder);

  const [songs, setSongs] = useState<Song[]>([]);
  const [permError, setPermError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [queuePending, setQueuePending] = useState(0);
  const [transitioning, setTransitioning] = useState(false);
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const unsupported = Platform.OS === "web";
  const [newSongArmed, setNewSongArmed] = useState(false);

  // refs so async callbacks see latest values
  const recordingRef = useRef(false);
  const activeClipRef = useRef<string | null>(null);
  const transitionRef = useRef(false);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const songsRef = useRef<Song[]>([]);

  useEffect(() => {
    songsRef.current = songs;
  }, [songs]);

  useEffect(() => {
    if (unsupported) return;
    const unsubscribeQueue = clipQueue.subscribe((snapshot) => {
      setQueuePending(snapshot.pending);
    });
    const unsubscribeResults = clipQueue.onResult((clip, res) => {
      if (clip.sessionId !== sessionId) return;
      setSongs((prev) => {
        const idx = prev.findIndex((song) => song.id === res.song.id);
        if (idx === -1) return [...prev, res.song];
        const next = [...prev];
        next[idx] = res.song;
        return next;
      });
      if (res.new_song_started && songsRef.current.length > 0) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
          (error: unknown) => console.warn("notification haptic failed", error),
        );
      }
    });
    return () => {
      unsubscribeQueue();
      unsubscribeResults();
    };
  }, [sessionId, unsupported]);

  // Setup permissions / audio mode
  useEffect(() => {
    if (unsupported) return;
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
  }, [unsupported]);

  // Elapsed timer
  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, [recording]);

  const queueFinishedClip = useCallback(async (uri: string) => {
    const id = activeClipRef.current;
    if (!id) throw new Error("Recording has no saved queue entry.");
    await clipQueue.finishCapture(id, uri);
    activeClipRef.current = null;
    setNewSongArmed(false);
  }, []);

  const startNew = useCallback(async () => {
    await recorder.prepareToRecordAsync();
    const uri = recorder.uri;
    if (!uri) throw new Error("The recorder did not provide a clip file.");
    const id = Crypto.randomUUID();
    await clipQueue.beginCapture({ id, sessionId, uri, mode, newSong: false });
    activeClipRef.current = id;
    recorder.record();
  }, [mode, recorder, sessionId]);

  // Rolling chunk loop: while recording, every CHUNK_MS we stop, upload, restart.
  const startChunkLoop = useCallback(async () => {
    recordingRef.current = true;
    setRecording(true);
    setElapsed(0);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

    transitionRef.current = true;
    setTransitioning(true);
    try {
      await clipQueue.start();
      await startNew();
    } catch (error) {
      console.warn("Could not initialise recording uploads", error);
      recordingRef.current = false;
      setRecording(false);
      setRecordingError("Could not start recording or restore its queue. Do not clear app storage.");
    } finally {
      transitionRef.current = false;
      setTransitioning(false);
    }

    while (recordingRef.current) {
      await new Promise((r) => setTimeout(r, CHUNK_MS));
      if (!recordingRef.current) break;
      if (transitionRef.current) continue;
      transitionRef.current = true;
      setTransitioning(true);
      let uri: string | null = null;
      try {
        await recorder.stop();
        uri = recorder.uri;
        if (!uri) throw new Error("The recorder did not provide a clip file.");
        await queueFinishedClip(uri);
        await startNew();
      } catch (e) {
        console.warn("Could not save recording clip", e);
        recordingRef.current = false;
        setRecording(false);
        setRecordingError(
          `Recording stopped unexpectedly. Do not clear app storage.${uri ? ` Original file: ${uri}` : ""}`,
        );
        if (recorder.isRecording) {
          try {
            await recorder.stop();
          } catch (stopError) {
            console.warn("Could not stop the recorder", stopError);
          }
        }
      } finally {
        transitionRef.current = false;
        setTransitioning(false);
      }
      if (!recordingRef.current) break;
    }
  }, [recorder, startNew, queueFinishedClip]);

  const handleStart = async () => {
    if (transitionRef.current) return false;
    if (recordingRef.current) {
      // Stop
      transitionRef.current = true;
      setTransitioning(true);
      recordingRef.current = false;
      setRecording(false);
      let uri: string | null = null;
      try {
        await recorder.stop();
        uri = recorder.uri;
        if (!uri) throw new Error("The recorder did not provide a clip file.");
        await queueFinishedClip(uri);
      } catch (e) {
        console.warn("stop failed", e);
        setRecordingError(
          `Could not queue the final clip.${uri ? ` Original file: ${uri}` : ""}`,
        );
        return false;
      } finally {
        transitionRef.current = false;
        setTransitioning(false);
      }
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
      return true;
    }
    if (permError || recordingError) return false;
    startChunkLoop();
    return true;
  };

  // Mark a song boundary: the next uploaded chunk starts a fresh song.
  const handleNewSong = async () => {
    if (!recordingRef.current || transitionRef.current || !activeClipRef.current) return;
    transitionRef.current = true;
    setTransitioning(true);
    try {
      await clipQueue.markCapture(activeClipRef.current);
      setNewSongArmed(true);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    } catch (error) {
      console.warn("Could not save song boundary", error);
      setRecordingError("Could not save the song marker. Stop recording and keep app storage.");
    } finally {
      transitionRef.current = false;
      setTransitioning(false);
    }
  };

  const currentSong = songs[songs.length - 1];

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.topBar}>
        <Pressable
          testID="back-button"
          onPress={async () => {
            if (transitionRef.current) return;
            if (recordingRef.current && !(await handleStart())) return;
            if (recState.isRecording && recorder.isRecording) {
              console.warn("Recorder is still active; refusing to leave.");
              return;
            }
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
        <TopRecordButton
          recording={recording}
          busy={uploading || queuePending > 0}
          onPress={handleStart}
          disabled={!!permError || (!recording && !!recordingError) || transitioning}
        />
      </View>

      {!unsupported && recording ? (
        <View style={styles.topControls}>
          <Pressable
            testID="new-song-button"
            onPress={handleNewSong}
            disabled={transitioning}
            style={[styles.newSongBtn, newSongArmed && styles.newSongBtnArmed]}
          >
            <Feather
              name={newSongArmed ? "check" : "skip-forward"}
              size={14}
              color={colors.amber}
            />
            <Text style={styles.newSongText}>
              {newSongArmed ? "MARKED" : "NEW SONG"}
            </Text>
          </Pressable>
        </View>
      ) : null}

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
            ref={scrollRef}
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            onContentSizeChange={() => {
              // Follow along with the song: keep the newest chart lines in view
              // while recording. After you stop, you can scroll freely.
              if (recordingRef.current) {
                scrollRef.current?.scrollToEnd({ animated: true });
              }
            }}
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
                    ? "First chord chart will appear in about 10 seconds."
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

                  <ChordInsights
                    keyGuess={song.key_guess}
                    currentChord={song.current_chord}
                    bpm={song.bpm}
                    chart={song.chart}
                  />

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
            <View style={{ height: 32 }} />
          </ScrollView>

          {permError || recordingError ? (
            <View style={styles.permBanner}>
              <Text style={styles.permError}>{permError || recordingError}</Text>
            </View>
          ) : null}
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
  permBanner: {
    position: "absolute",
    bottom: 24,
    left: 16,
    right: 16,
    alignItems: "center",
  },
  topControls: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    paddingHorizontal: 16,
    paddingTop: 2,
    paddingBottom: 6,
  },
  newSongBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 999,
    backgroundColor: "rgba(245,158,11,0.10)",
    borderWidth: 1,
    borderColor: "rgba(245,158,11,0.35)",
  },
  newSongBtnArmed: {
    backgroundColor: "rgba(245,158,11,0.22)",
    borderColor: colors.amber,
  },
  newSongText: {
    color: colors.amber,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1.5,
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
