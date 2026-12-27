import React, { useCallback, useState } from "react";
import {
  ImageBackground,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";

import { LoadError } from "@/src/components/LoadError";
import { ModeToggle, type RecordMode } from "@/src/components/ModeToggle";
import { RecordButton } from "@/src/components/RecordButton";
import { Waveform } from "@/src/components/Waveform";
import { api, colors, type Session } from "@/src/lib/api";
import { startRecordingSession } from "@/src/lib/session-start";
import { showAlert } from "@/src/lib/show-alert";
import { storage } from "@/src/utils/storage";

const BG_IMAGE =
  "https://images.unsplash.com/photo-1668749092870-9e3d91dca34f?crop=entropy&cs=srgb&fm=jpg&ixid=M3w3NTY2NzB8MHwxfHNlYXJjaHwzfHxhYnN0cmFjdCUyMG5lb24lMjB3YXZlZm9ybSUyMG11c2ljfGVufDB8fHx8MTc4MjY4MjczNHww&ixlib=rb-4.1.0&q=85";

export default function Home() {
  const router = useRouter();
  const [mode, setMode] = useState<RecordMode>("identify");
  const [sessions, setSessions] = useState<Session[]>([]);
  const [failed, setFailed] = useState(false);

  const loadSessions = useCallback(async (isActive: () => boolean = () => true) => {
    try {
      const list = await api.listSessions();
      if (!isActive()) return;
      setSessions(list);
      setFailed(false);
    } catch (e) {
      console.warn("Could not load sessions", e);
      if (isActive()) setFailed(true);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        const saved = await storage.getItem<string>("chordcatch.mode", "identify");
        if (active && (saved === "identify" || saved === "listen")) {
          setMode(saved);
        }
        await loadSessions(() => active);
      })();
      return () => {
        active = false;
      };
    }, [loadSessions]),
  );

  const handleModeChange = (m: RecordMode) => {
    setMode(m);
    storage.setItem("chordcatch.mode", m);
  };

  const startSession = async () => {
    const result = await startRecordingSession(
      mode,
      () => api.createSession(),
      process.env.EXPO_PUBLIC_BACKEND_URL,
    );
    if (result.ok) {
      router.push(result.route);
    } else {
      console.warn("create session failed", result.message);
      showAlert(result.title, result.message);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <ImageBackground
        source={{ uri: BG_IMAGE }}
        style={styles.bgImage}
        imageStyle={{ opacity: 0.18 }}
      >
        <LinearGradient
          colors={["rgba(10,10,10,0.4)", colors.bg]}
          style={StyleSheet.absoluteFill}
        />

        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <View>
              <Text style={styles.brand} testID="app-brand">
                CHORDCATCH
              </Text>
              <Text style={styles.tagline}>Hear it. Catch it. Play it.</Text>
            </View>
            <View style={styles.headerButtons}>
              <Pressable
                testID="sessions-button"
                onPress={() => router.push("/sessions")}
                style={styles.iconBtn}
                accessibilityLabel="All sessions"
              >
                <Feather name="layers" size={20} color={colors.text} />
              </Pressable>
              <Pressable
                testID="settings-button"
                onPress={() => router.push("/settings")}
                style={styles.iconBtn}
                accessibilityLabel="Settings"
              >
                <Feather name="settings" size={20} color={colors.text} />
              </Pressable>
            </View>
          </View>

          <View style={styles.heroCard}>
            <ModeToggle value={mode} onChange={handleModeChange} />
            <View style={styles.heroBody}>
              <Waveform active={false} />
              <RecordButton
                recording={false}
                onPress={startSession}
                label="TAP TO START A SESSION"
              />
            </View>
            <Text style={styles.heroHint}>
              Lyrics appear as you record. Press New Song when the next one
              starts, and Re-structure afterwards for a chord chart.
            </Text>
          </View>

          <View style={styles.sectionHead}>
            <Text style={styles.sectionTitle}>Recent Sessions</Text>
            <Pressable
              testID="see-all-sessions"
              onPress={() => router.push("/sessions")}
            >
              <Text style={styles.linkText}>See all</Text>
            </Pressable>
          </View>

          {failed ? (
            <LoadError onRetry={() => loadSessions()} />
          ) : sessions.length === 0 ? (
            <View style={styles.emptyCard}>
              <Feather name="disc" size={28} color={colors.textDim} />
              <Text style={styles.emptyTitle}>No sessions yet</Text>
              <Text style={styles.emptySub}>
                Tap the record button to capture your first jam.
              </Text>
            </View>
          ) : (
            sessions.slice(0, 4).map((s) => (
              <Pressable
                key={s.id}
                testID={`session-row-${s.id}`}
                onPress={() => router.push(`/session/${s.id}`)}
                style={styles.sessionRow}
              >
                <View style={styles.sessionCover}>
                  <Feather name="music" size={20} color={colors.amber} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sessionName}>{s.name}</Text>
                  <Text style={styles.sessionMeta}>
                    {s.song_count} song{s.song_count === 1 ? "" : "s"}
                  </Text>
                </View>
                <Feather name="chevron-right" size={20} color={colors.textDim} />
              </Pressable>
            ))
          )}

          <View style={{ height: 40 }} />
        </ScrollView>
      </ImageBackground>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  bgImage: { flex: 1 },
  scroll: { padding: 22, paddingBottom: 40 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 28,
  },
  brand: {
    color: colors.text,
    fontSize: 22,
    fontWeight: "900",
    letterSpacing: 4,
  },
  tagline: {
    color: colors.textDim,
    fontSize: 12,
    marginTop: 4,
    letterSpacing: 0.5,
  },
  headerButtons: { flexDirection: "row", gap: 10 },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.06)",
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  heroCard: {
    backgroundColor: colors.elevated,
    borderRadius: 26,
    padding: 22,
    borderWidth: 1,
    borderColor: colors.border,
  },
  heroBody: {
    alignItems: "center",
    marginTop: 30,
    marginBottom: 18,
    gap: 36,
  },
  heroHint: {
    textAlign: "center",
    color: colors.textDim,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 6,
  },
  sectionHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 36,
    marginBottom: 12,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  linkText: { color: colors.amber, fontSize: 13, fontWeight: "600" },
  emptyCard: {
    alignItems: "center",
    padding: 28,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.03)",
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  emptyTitle: { color: colors.text, fontSize: 15, fontWeight: "700", marginTop: 8 },
  emptySub: { color: colors.textDim, fontSize: 13, textAlign: "center" },
  sessionRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.04)",
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 10,
    gap: 14,
  },
  sessionCover: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "rgba(245,158,11,0.12)",
    borderWidth: 1,
    borderColor: "rgba(245,158,11,0.3)",
    alignItems: "center",
    justifyContent: "center",
  },
  sessionName: { color: colors.text, fontSize: 15, fontWeight: "700" },
  sessionMeta: { color: colors.textDim, fontSize: 12, marginTop: 3 },
});
