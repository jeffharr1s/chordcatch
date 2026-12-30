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
import { useLocalSearchParams, usePreventRemove, useRouter, Stack } from "expo-router";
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
import { SongPanels } from "@/src/components/SongPanels";
import { TopRecordButton } from "@/src/components/TopRecordButton";
import { Waveform } from "@/src/components/Waveform";
import { api, colors, type Song } from "@/src/lib/api";
import { goBack } from "@/src/lib/navigation";
import { clipQueue } from "@/src/lib/persistent-clip-queue";
import { uploadStatusText } from "@/src/lib/upload-status";
import type { QueueSnapshot } from "@/src/lib/clip-queue";
import { prepareToLeaveRecording, recoverRecording } from "@/src/lib/recording-recovery";
import { showRestructureError } from "@/src/lib/show-alert";
import { reconcileSong } from "@/src/lib/song-updates";
import { initialCaptureUri } from "@/src/lib/web-capture";
import { meterLevel } from "@/src/lib/meter";
import { useLiveChord } from "@/src/lib/use-live-chord";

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
    isMeteringEnabled: true,
  });
  // Live input level for the waveform (polled ~12x a second).
  const recorderState = useAudioRecorderState(recorder, 80);
  const [songs, setSongs] = useState<Song[]>([]);
  const [permError, setPermError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [restructuring, setRestructuring] = useState(false);
  const [queuePending, setQueuePending] = useState(0);
  const [uploadQueue, setUploadQueue] = useState<QueueSnapshot | null>(null);
  const [transitioning, setTransitioning] = useState(false);
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const [captureOwned, setCaptureOwned] = useState(false);
  const isWeb = Platform.OS === "web";
  const [newSongArmed, setNewSongArmed] = useState(false);
  // The clips' chord is 10-15 s old; this one comes straight from the mic.
  const live = useLiveChord(recording);

  // refs so async callbacks see latest values
  const recordingRef = useRef(false);
  const mountedRef = useRef(true);
  const activeClipRef = useRef<string | null>(null);
  const transitionRef = useRef(false);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const songsRef = useRef<Song[]>([]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      recordingRef.current = false;
      const id = activeClipRef.current;
      if (id) {
        void clipQueue.recoverCapture(id).catch((error: unknown) =>
          console.warn("Could not preserve capture after screen removal", error),
        );
      }
    };
  }, []);

  useEffect(() => {
    songsRef.current = songs;
  }, [songs]);

  useEffect(() => {
    const unsubscribeQueue = clipQueue.subscribe((snapshot) => {
      setQueuePending(snapshot.pending);
      setUploadQueue(snapshot);
    });
    const unsubscribeResults = clipQueue.onResult((clip, res) => {
      if (clip.sessionId !== sessionId) return;
      setSongs((prev) => reconcileSong(prev, res.song));
      if (res.new_song_started && songsRef.current.length > 0) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
          (error: unknown) => console.warn("notification haptic failed", error),
        );
      }
    });
    const unsubscribeRecovery = clipQueue.onCaptureRecovered((id) => {
      if (activeClipRef.current === id) {
        activeClipRef.current = null;
        setCaptureOwned(false);
        setNewSongArmed(false);
      }
    });
    return () => {
      unsubscribeQueue();
      unsubscribeResults();
      unsubscribeRecovery();
    };
  }, [sessionId]);

  // Setup permissions / audio mode
  useEffect(() => {
    (async () => {
      try {
        const perm = await requestRecordingPermissionsAsync();
        if (!perm.granted) {
          setPermError(
            isWeb
              ? "Microphone blocked. Click the icon at the left of the address bar, allow the microphone, then reload."
              : perm.canAskAgain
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
  }, [isWeb]);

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
    if (mountedRef.current) {
      setCaptureOwned(false);
      setNewSongArmed(false);
    }
  }, []);

  const startNew = useCallback(async (newSong: boolean) => {
    await recorder.prepareToRecordAsync();
    if (!mountedRef.current) return;
    const id = Crypto.randomUUID();
    const uri = initialCaptureUri(recorder.uri, id, isWeb);
    await clipQueue.beginCapture({ id, sessionId, uri, mode, newSong });
    if (!mountedRef.current) {
      await clipQueue.discardUnstartedCapture(id);
      return;
    }
    activeClipRef.current = id;
    setCaptureOwned(true);
    recorder.record();
  }, [isWeb, mode, recorder, sessionId]);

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
      if (!mountedRef.current) return;
      // A new recording is a new take, so its first clip starts a new song.
      await startNew(true);
    } catch (error) {
      console.warn("Could not initialise recording uploads", error);
      recordingRef.current = false;
      if (mountedRef.current) {
        setRecording(false);
        setRecordingError("Could not start recording or restore its queue. Do not clear app storage.");
      }
    } finally {
      transitionRef.current = false;
      if (mountedRef.current) setTransitioning(false);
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
        if (!mountedRef.current) break;
        uri = recorder.uri;
        if (!uri) throw new Error("The recorder did not provide a clip file.");
        await queueFinishedClip(uri);
        if (!mountedRef.current) break;
        await startNew(false);
      } catch (e) {
        console.warn("Could not save recording clip", e);
        recordingRef.current = false;
        if (!mountedRef.current) break;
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
        if (mountedRef.current) setTransitioning(false);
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
        if (!mountedRef.current) return false;
        uri = recorder.uri;
        if (!uri) throw new Error("The recorder did not provide a clip file.");
        await queueFinishedClip(uri);
      } catch (e) {
        console.warn("stop failed", e);
        if (mountedRef.current) {
          setRecordingError(
            `Could not queue the final clip.${uri ? ` Original file: ${uri}` : ""}`,
          );
        }
        return false;
      } finally {
        transitionRef.current = false;
        if (mountedRef.current) setTransitioning(false);
      }
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
      return true;
    }
    if (permError || recordingError) return false;
    startChunkLoop();
    return true;
  };

  usePreventRemove(recording || transitioning || captureOwned, ({ repeat }) => {
    void prepareToLeaveRecording(
      transitionRef.current,
      recordingRef.current,
      handleStart,
      () => recorder.isRecording || activeClipRef.current !== null,
    ).then((result) => {
      if (!mountedRef.current) return;
      if (result === "ready") repeat();
      if (result === "recover") {
        setRecordingError((current) =>
          current || "Recover the interrupted recording before leaving this screen.",
        );
      }
    }).catch((error: unknown) => {
      console.warn("Could not stop recording before leaving", error);
      if (mountedRef.current) setRecordingError("Could not stop recording. Keep app storage.");
    });
  });

  // Mark a song boundary: the next uploaded chunk starts a fresh song.
  const handleNewSong = async () => {
    if (!recordingRef.current || transitionRef.current || !activeClipRef.current) return;
    transitionRef.current = true;
    setTransitioning(true);
    try {
      await clipQueue.markCapture(activeClipRef.current);
      setNewSongArmed(true);
      live.startSong();
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    } catch (error) {
      console.warn("Could not save song boundary", error);
      if (mountedRef.current) {
        setRecordingError("Could not save the song marker. Stop recording and keep app storage.");
      }
    } finally {
      transitionRef.current = false;
      if (mountedRef.current) setTransitioning(false);
    }
  };

  const retryRecording = async () => {
    if (transitionRef.current || recordingRef.current) return;
    transitionRef.current = true;
    setTransitioning(true);
    try {
      await recoverRecording(recorder, clipQueue, activeClipRef.current);
      activeClipRef.current = null;
      if (mountedRef.current) {
        setCaptureOwned(false);
        setNewSongArmed(false);
        setRecordingError(null);
      }
    } catch (error) {
      console.warn("Could not recover recording", error);
      if (mountedRef.current) {
        setRecordingError("Could not recover the recording. Keep app storage and try again.");
      }
    } finally {
      transitionRef.current = false;
      if (mountedRef.current) setTransitioning(false);
    }
  };

  const currentSong = songs[songs.length - 1];

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.topBar}>
        <Pressable
          testID="back-button"
          onPress={() => goBack(router, "/")}
          style={styles.iconBtn}
        >
          <Feather name="chevron-left" size={18} color={colors.text} />
        </Pressable>
        {/* One slim bar: status on the left, controls on the right. Everything
            below it is lyrics + guitar info. */}
        <View style={styles.topBarStatus}>
          <Text style={styles.mode}>{mode === "identify" ? "IDENTIFY" : "AI LISTEN"}</Text>
          <Text style={styles.elapsed}>{fmtTime(elapsed)}</Text>
        </View>
        {recording ? (
          <Pressable
            testID="new-song-button"
            onPress={handleNewSong}
            disabled={transitioning}
            style={[styles.newSongBtn, newSongArmed && styles.newSongBtnArmed]}
          >
            <Feather
              name={newSongArmed ? "check" : "skip-forward"}
              size={12}
              color={colors.amber}
            />
            <Text style={styles.newSongText}>
              {newSongArmed ? "MARKED" : "NEW SONG"}
            </Text>
          </Pressable>
        ) : null}
        <Waveform active={recording} compact level={meterLevel(recorderState.metering)} />
        <TopRecordButton
          recording={recording}
          busy={restructuring || queuePending > 0}
          onPress={handleStart}
          disabled={!!permError || (!recording && !!recordingError) || transitioning}
        />
      </View>

      <>
          {uploadQueue && (
            <Text style={styles.uploadStatus} testID="upload-status" accessibilityLiveRegion="polite">
              {uploadStatusText(uploadQueue, recording)}
            </Text>
          )}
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
            {songs.length === 0 && recording && live.chord ? (
              <View style={styles.songCard}>
                <SongPanels
                  header={null}
                  lyrics={<Text style={styles.placeholderSub}>Lyrics follow about 10 seconds behind.</Text>}
                  guitar={
                    <ChordInsights
                      keyGuess={null}
                      currentChord={live.chord}
                      bpm={null}
                      chart={[]}
                      live
                      heard={live.heard}
                    />
                  }
                />
              </View>
            ) : songs.length === 0 ? (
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
                  <SongPanels
                    follow={recording}
                    header={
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
                    }
                    lyrics={
                      <ChordLyricView
                        sections={song.chart}
                        rawLyrics={song.raw_lyrics}
                        refinementLevel={song.refinement_level}
                      />
                    }
                    guitar={
                      <ChordInsights
                        keyGuess={song.key_guess}
                        currentChord={
                          (recording && song === currentSong && live.chord) || song.current_chord
                        }
                        bpm={song.bpm}
                        chart={song.chart}
                        live={recording && song === currentSong && live.chord !== null}
                        heard={song === currentSong ? live.heard : undefined}
                      />
                    }
                  />

                  {/* Raw take stays raw while recording; restructure only after Stop. */}
                  {song === currentSong && !recording && (
                    <Pressable
                      testID={`refine-song-${song.id}`}
                      style={styles.refineBtn}
                      disabled={restructuring}
                      onPress={async () => {
                        try {
                          setRestructuring(true);
                          const refined = await api.refineSong(song.id);
                          setSongs((prev) => reconcileSong(prev, refined));
                        } catch (e) {
                          showRestructureError(e);
                        } finally {
                          setRestructuring(false);
                        }
                      }}
                    >
                      <Feather name="zap" size={14} color={colors.amber} />
                      <Text style={styles.refineText}>
                        {restructuring ? "Re-structuring…" : "Re-structure with all lyrics so far"}
                      </Text>
                    </Pressable>
                  )}
                  {song === currentSong && !recording && song.can_undo && (
                    <Pressable
                      testID={`undo-refine-song-${song.id}`}
                      style={styles.refineBtn}
                      disabled={restructuring}
                      onPress={async () => {
                        try {
                          setRestructuring(true);
                          const undone = await api.undoRestructure(song.id);
                          setSongs((prev) => reconcileSong(prev, undone));
                        } catch (e) {
                          showRestructureError(e);
                        } finally {
                          setRestructuring(false);
                        }
                      }}
                    >
                      <Feather name="rotate-ccw" size={14} color={colors.amber} />
                      <Text style={styles.refineText}>Undo re-structure</Text>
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
              {recordingError && !recording && !permError && (
                <Pressable
                  accessibilityRole="button"
                  disabled={transitioning}
                  onPress={retryRecording}
                  testID="retry-recording"
                >
                  <Text style={[styles.permError, { textDecorationLine: "underline" }]}>
                    Recover recording
                  </Text>
                </Pressable>
              )}
            </View>
          ) : null}
      </>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 2,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  topBarStatus: { flex: 1, flexDirection: "row", alignItems: "baseline", gap: 10 },
  mode: {
    color: colors.amber,
    fontSize: 11,
    letterSpacing: 3,
    fontWeight: "800",
  },
  elapsed: {
    color: colors.text,
    fontSize: 15,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  uploadStatus: {
    color: colors.textDim,
    fontSize: 12,
    textAlign: "center",
    paddingVertical: 2,
  },
  iconBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "rgba(255,255,255,0.05)",
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },

  scroll: { flex: 1 },
  scrollContent: { padding: 12, paddingTop: 8 },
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
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 16,
  },
  songHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  songTitle: { color: colors.text, fontSize: 15, fontWeight: "800" },
  songMeta: { color: colors.textDim, fontSize: 11, marginTop: 2 },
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

  newSongBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 4,
    paddingHorizontal: 12,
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
    fontSize: 10,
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
});
