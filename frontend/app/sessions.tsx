import React, { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useFocusEffect, useRouter, Stack } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import { api, colors, type Session } from "@/src/lib/api";
import { LoadError } from "@/src/components/LoadError";
import { goBack } from "@/src/lib/navigation";
import { confirmDestructive, showAlert } from "@/src/lib/show-alert";

function formatDate(iso: string) {
  try {
    const d = new Date(iso);
    return d.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export default function SessionsList() {
  const router = useRouter();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.listSessions();
      setSessions(list);
      setFailed(false);
    } catch (e) {
      console.warn("Could not load sessions", e);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  const deleteSession = async (s: Session) => {
    const yes = await confirmDestructive(
      `Delete "${s.name}"?`,
      `Its ${s.song_count} song${s.song_count === 1 ? "" : "s"} and all recorded audio will be permanently deleted. This can't be undone.`,
      "Delete",
    );
    if (!yes) return;
    try {
      await api.deleteSession(s.id);
    } catch (e) {
      showAlert("Could not delete the session", e instanceof Error ? e.message : String(e));
    }
    refresh();
  };

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.header}>
        <Pressable
          testID="sessions-back"
          onPress={() => goBack(router, "/")}
          style={styles.iconBtn}
        >
          <Feather name="chevron-left" size={22} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>Sessions</Text>
        <View style={styles.iconBtn} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {failed && !loading ? (
          <LoadError onRetry={refresh} />
        ) : sessions.length === 0 ? (
          <View style={styles.empty}>
            <Feather name="disc" size={32} color={colors.textDim} />
            <Text style={styles.emptyTitle}>
              {loading ? "Loading…" : "No sessions yet"}
            </Text>
          </View>
        ) : (
          sessions.map((s) => (
            <Pressable
              key={s.id}
              testID={`sessions-row-${s.id}`}
              onPress={() => router.push(`/session/${s.id}`)}
              style={styles.row}
            >
              <View style={styles.cover}>
                <Feather name="music" size={20} color={colors.amber} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{s.name}</Text>
                <Text style={styles.meta}>
                  {formatDate(s.created_at)} · {s.song_count} song
                  {s.song_count === 1 ? "" : "s"}
                </Text>
              </View>
              <Pressable
                testID={`sessions-delete-${s.id}`}
                onPress={() => deleteSession(s)}
                accessibilityLabel={`Delete ${s.name}`}
                style={styles.delBtn}
                hitSlop={8}
              >
                <Feather name="trash-2" size={16} color={colors.textDim} />
              </Pressable>
            </Pressable>
          ))
        )}
        <View style={{ height: 60 }} />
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
  title: { color: colors.text, fontSize: 17, fontWeight: "800", letterSpacing: 0.5 },
  scroll: { padding: 18, paddingTop: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: 14,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.04)",
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 10,
  },
  cover: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "rgba(245,158,11,0.12)",
    borderWidth: 1,
    borderColor: "rgba(245,158,11,0.3)",
    alignItems: "center",
    justifyContent: "center",
  },
  name: { color: colors.text, fontSize: 15, fontWeight: "700" },
  meta: { color: colors.textDim, fontSize: 12, marginTop: 3 },
  delBtn: { padding: 6 },
  empty: { alignItems: "center", padding: 40, gap: 12 },
  emptyTitle: { color: colors.text, fontSize: 15, fontWeight: "700" },
});
