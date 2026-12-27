import React, { useCallback, useEffect, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";

import { api, colors, type TranscriberSetting } from "@/src/lib/api";
import { goBack } from "@/src/lib/navigation";
import {
  getMicDeviceId,
  micNamesHidden,
  micOptions,
  setMicDeviceId,
  type MicOption,
} from "@/src/lib/music-mic";

const isWeb = Platform.OS === "web";

// Which service turns the recording into lyrics. Saved on the backend, so it
// applies to every device.
function TranscriberPicker() {
  const [setting, setSetting] = useState<TranscriberSetting | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getTranscriber().then(setSetting).catch(() =>
      setError("Could not load the lyrics services. Is the backend running?"),
    );
  }, []);

  const choose = async (id: string) => {
    setSaving(true);
    try {
      setSetting(await api.setTranscriber(id));
      setError(null);
    } catch {
      setError("Could not save that choice. Is the backend running?");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Text style={[styles.sectionTitle, styles.nextSection]}>LYRICS SERVICE</Text>
      <Text style={styles.hint}>
        Turns what it hears into lyrics, starting with the next clip. Costs are estimates per hour of recording.
      </Text>
      {setting?.options.map((o) => {
        const active = o.id === setting.selected;
        return (
          <Pressable
            key={o.id}
            testID={`transcriber-${o.id}`}
            onPress={() => choose(o.id)}
            disabled={!o.available || saving}
            style={[styles.option, active && styles.optionActive, !o.available && styles.optionOff]}
            accessibilityRole="radio"
            accessibilityState={{ selected: active, disabled: !o.available || saving }}
          >
            <Feather
              name={active ? "check-circle" : "circle"}
              size={18}
              color={active ? colors.amber : colors.textDim}
            />
            <View style={{ flex: 1 }}>
              <Text style={[styles.optionText, active && styles.optionTextActive]}>{o.label}</Text>
              {!o.available && (
                <Text style={styles.cost}>Needs {o.key_name} in backend/.env</Text>
              )}
            </View>
            <Text style={styles.cost}>about ${o.cost_per_hour.toFixed(2)}/hour</Text>
          </Pressable>
        );
      })}
      {error && <Text style={styles.warning}>{error}</Text>}
    </>
  );
}

export default function SettingsScreen() {
  const router = useRouter();
  const [options, setOptions] = useState<MicOption[]>([]);
  const [selected, setSelected] = useState<string | null>(() => getMicDeviceId());
  const [needsPermission, setNeedsPermission] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDevices = useCallback(
    () =>
      navigator.mediaDevices
        .enumerateDevices()
        .then((devices) => {
          setOptions(micOptions(devices));
          setNeedsPermission(micNamesHidden(devices));
          setError(null);
        })
        .catch(() => setError("Could not list microphones.")),
    [],
  );

  useEffect(() => {
    if (!isWeb || !navigator.mediaDevices?.enumerateDevices) return;
    loadDevices();
    navigator.mediaDevices.addEventListener("devicechange", loadDevices);
    return () => navigator.mediaDevices.removeEventListener("devicechange", loadDevices);
  }, [loadDevices]);

  const showNames = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      await loadDevices();
    } catch {
      setError("Microphone access was blocked. Allow it in the browser's address bar, then try again.");
    }
  };

  const choose = (id: string | null) => {
    setMicDeviceId(id);
    setSelected(id);
  };

  // While the browser hides device ids we can't tell whether the saved mic
  // is connected, so don't warn.
  const chosenMissing =
    selected !== null && !needsPermission && options.length > 0 && !options.some((o) => o.id === selected);

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.topBar}>
        <Pressable onPress={() => goBack(router, "/")} style={styles.backBtn} accessibilityLabel="Back">
          <Feather name="chevron-left" size={22} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>Settings</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.sectionTitle}>MICROPHONE</Text>
        <Text style={styles.hint}>
          Used for every recording from the next one you start. Pick the mic closest to the music.
        </Text>

        {!isWeb ? (
          <Text style={styles.hint}>Microphone choice is available in the computer (browser) version.</Text>
        ) : (
          <>
            {needsPermission && (
              <Pressable onPress={showNames} style={styles.permissionBtn}>
                <Text style={styles.permissionText}>Show microphone names</Text>
              </Pressable>
            )}
            {chosenMissing && (
              <Text style={styles.warning}>
                Your chosen mic isn&apos;t connected right now, so the system default is used.
              </Text>
            )}
            {options.map((o) => {
              const active = o.id === selected;
              return (
                <Pressable
                  key={o.id ?? "default"}
                  onPress={() => choose(o.id)}
                  style={[styles.option, active && styles.optionActive]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                >
                  <Feather
                    name={active ? "check-circle" : "circle"}
                    size={18}
                    color={active ? colors.amber : colors.textDim}
                  />
                  <Text style={[styles.optionText, active && styles.optionTextActive]}>{o.label}</Text>
                </Pressable>
              );
            })}
            {error && <Text style={styles.warning}>{error}</Text>}
          </>
        )}

        <TranscriberPicker />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.06)",
  },
  title: { color: colors.text, fontSize: 18, fontWeight: "700" },
  scroll: { padding: 20, gap: 10, maxWidth: 640, width: "100%", alignSelf: "center" },
  sectionTitle: { color: colors.amber, fontSize: 12, fontWeight: "800", letterSpacing: 2 },
  hint: { color: colors.textDim, fontSize: 13, marginBottom: 6 },
  warning: { color: colors.amber, fontSize: 13 },
  permissionBtn: {
    alignSelf: "flex-start",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.amber,
  },
  permissionText: { color: colors.amber, fontWeight: "700" },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  optionOff: { opacity: 0.5 },
  nextSection: { marginTop: 20 },
  cost: { color: colors.textDim, fontSize: 13 },
  optionActive: { borderColor: colors.amber, backgroundColor: "rgba(245,158,11,0.08)" },
  optionText: { color: colors.text, fontSize: 15, flexShrink: 1 },
  optionTextActive: { color: colors.amber, fontWeight: "700" },
});
