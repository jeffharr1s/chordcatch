import React, { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter, Stack } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import * as FileSystem from "expo-file-system/legacy";
import * as Crypto from "expo-crypto";
import * as Sharing from "expo-sharing";

import { ChordLyricView } from "@/src/components/ChordLyricView";
import { ChordInsights } from "@/src/components/ChordInsights";
import { SongPanels } from "@/src/components/SongPanels";
import { LoadError } from "@/src/components/LoadError";
import { ClipPlayer } from "@/src/components/ClipPlayer";
import { ShareChartButton } from "@/src/components/ShareChartButton";
import { api, colors, type Session, type Song } from "@/src/lib/api";
import { downloadPdf } from "@/src/lib/file-sharing";
import { goBack } from "@/src/lib/navigation";
import { showAlert, showRestructureError } from "@/src/lib/show-alert";

export default function SessionDetail() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const sessionId = (id ?? "") as string;
  const [session, setSession] = useState<Session | null>(null);
  const [songs, setSongs] = useState<Song[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refining, setRefining] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getSession(sessionId);
      setSession(res.session);
      setSongs(res.songs);
      setFailed(false);
    } catch (e) {
      console.warn("Could not load the session", e);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  const refine = async (songId: string) => {
    setRefining(songId);
    try {
      const updated = await api.refineSong(songId);
      setSongs((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    } catch (e) {
      showRestructureError(e);
    } finally {
      setRefining(null);
    }
  };

  const undo = async (songId: string) => {
    setRefining(songId);
    try {
      const updated = await api.undoRestructure(songId);
      setSongs((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    } catch (e) {
      showRestructureError(e);
    } finally {
      setRefining(null);
    }
  };

  const exportSetlist = async () => {
    if (!session) return;
    setExporting(true);
    try {
      const safeName = (session.name || "setlist").replace(/[^a-z0-9-_]+/gi, "_");
      if (!FileSystem.cacheDirectory) throw new Error("Temporary storage is unavailable.");
      const dest = `${FileSystem.cacheDirectory}${safeName}-${Crypto.randomUUID()}.pdf`;
      const url = api.setlistPdfUrl(session.id);
      const uri = await downloadPdf(FileSystem.createDownloadResumable(url, dest));
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: "application/pdf",
          dialogTitle: `Share ${session.name} setlist`,
          UTI: "com.adobe.pdf",
        });
      } else {
        throw new Error("Sharing is unavailable on this device.");
      }
    } catch (e) {
      console.warn("setlist export failed", e);
      showAlert("Setlist export failed", e instanceof Error ? e.message : "Please try again.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.header}>
        <Pressable
          testID="session-back"
          onPress={() => goBack(router, "/sessions")}
          style={styles.iconBtn}
        >
          <Feather name="chevron-left" size={22} color={colors.text} />
        </Pressable>
        <Text style={styles.title} numberOfLines={1}>
          {session?.name ?? "Session"}
        </Text>
        <Pressable
          testID="session-export-pdf"
          onPress={exportSetlist}
          style={styles.iconBtn}
          disabled={exporting || !session || songs.length === 0}
        >
          {exporting ? (
            <ActivityIndicator color={colors.amber} size="small" />
          ) : (
            <Feather
              name="file-text"
              size={18}
              color={songs.length === 0 ? colors.textDim : colors.amber}
            />
          )}
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {loading ? (
          <View style={styles.empty}>
            <ActivityIndicator color={colors.amber} />
          </View>
        ) : failed ? (
          <LoadError onRetry={refresh} />
        ) : songs.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>No songs in this session.</Text>
          </View>
        ) : (
          songs.map((song, idx) => (
            <View
              key={song.id}
              style={styles.songCard}
              testID={`session-detail-song-${idx}`}
            >
              <SongPanels
                header={
                  <View style={styles.songHead}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.songTitle}>
                        {song.title || `Song ${idx + 1}`}
                      </Text>
                      <Text style={styles.songMeta}>
                        {song.artist
                          ? `${song.artist}${song.album ? ` · ${song.album}` : ""}`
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
                          .join("  ·  ") || `CLIPS · ${song.clip_count}`}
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
                    currentChord={song.current_chord}
                    bpm={song.bpm}
                    chart={song.chart}
                  />
                }
              />
              <ClipPlayer
                clipUrls={song.clip_urls}
                testIDPrefix={`session-clipplayer-${song.id}`}
              />
              <View style={styles.actionRow}>
                <Pressable
                  testID={`session-refine-${song.id}`}
                  style={styles.refineBtn}
                  onPress={() => refine(song.id)}
                  disabled={refining === song.id}
                >
                  {refining === song.id ? (
                    <ActivityIndicator color={colors.amber} size="small" />
                  ) : (
                    <Feather name="zap" size={14} color={colors.amber} />
                  )}
                  <Text style={styles.refineText}>
                    {refining === song.id ? "Restructuring…" : "Re-structure"}
                  </Text>
                </Pressable>
                {song.can_undo && (
                  <Pressable
                    testID={`session-undo-refine-${song.id}`}
                    style={styles.refineBtn}
                    onPress={() => undo(song.id)}
                    disabled={refining === song.id}
                  >
                    <Feather name="rotate-ccw" size={14} color={colors.amber} />
                    <Text style={styles.refineText}>Undo</Text>
                  </Pressable>
                )}
                <ShareChartButton
                  songId={song.id}
                  title={song.title || `Song ${idx + 1}`}
                  artist={song.artist}
                  keyGuess={song.key_guess}
                  bpm={song.bpm}
                  sections={song.chart}
                  rawLyrics={song.raw_lyrics}
                  refinementLevel={song.refinement_level}
                />
              </View>
            </View>
          ))
        )}
        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: "row",
    alignItems: "center",
    padding: 16,
    justifyContent: "space-between",
    gap: 12,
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
  title: {
    flex: 1,
    textAlign: "center",
    color: colors.text,
    fontSize: 16,
    fontWeight: "700",
  },
  scroll: { padding: 18 },
  empty: { padding: 40, alignItems: "center" },
  emptyText: { color: colors.textDim, fontSize: 14 },
  songCard: {
    backgroundColor: colors.elevated,
    borderRadius: 22,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 16,
  },
  songHead: { flexDirection: "row", alignItems: "center", gap: 10 },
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
  },
  refineText: {
    color: colors.amber,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 18,
    flexWrap: "wrap",
  },
});
