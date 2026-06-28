import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";

import { colors } from "@/src/lib/api";

export type RecordMode = "identify" | "listen";

type Props = {
  value: RecordMode;
  onChange: (m: RecordMode) => void;
};

const OPTIONS: { key: RecordMode; label: string; sub: string; icon: keyof typeof Feather.glyphMap }[] = [
  { key: "identify", label: "Identify", sub: "Match known songs", icon: "search" },
  { key: "listen", label: "AI Listen", sub: "Transcribe anything", icon: "headphones" },
];

export function ModeToggle({ value, onChange }: Props) {
  return (
    <View style={styles.wrap} testID="recording-mode-selector">
      {OPTIONS.map((opt) => {
        const active = value === opt.key;
        return (
          <Pressable
            key={opt.key}
            testID={`mode-option-${opt.key}`}
            onPress={() => onChange(opt.key)}
            style={[styles.pill, active && styles.active]}
          >
            <Feather
              name={opt.icon}
              size={18}
              color={active ? colors.text : colors.textDim}
            />
            <View style={{ marginLeft: 10 }}>
              <Text style={[styles.label, active && { color: colors.text }]}>
                {opt.label}
              </Text>
              <Text style={styles.sub}>{opt.sub}</Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: "row",
    backgroundColor: "rgba(255,255,255,0.04)",
    borderRadius: 18,
    padding: 6,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 6,
  },
  pill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
  },
  active: {
    backgroundColor: "rgba(255,255,255,0.10)",
  },
  label: { color: colors.textDim, fontSize: 15, fontWeight: "700" },
  sub: { color: colors.textDim, fontSize: 11, marginTop: 2, opacity: 0.7 },
});
