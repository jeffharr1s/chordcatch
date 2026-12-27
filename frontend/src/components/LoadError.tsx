import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";

import { colors } from "@/src/lib/api";

// Shown when loading fails, so an unreachable backend never looks like "nothing saved".
export function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={styles.wrap} testID="load-error">
      <Feather name="wifi-off" size={28} color={colors.amber} />
      <Text style={styles.title}>Can&apos;t load your recordings</Text>
      <Text style={styles.text}>
        Check that the ChordCatch backend is running, then try again.
      </Text>
      <Pressable accessibilityRole="button" onPress={onRetry} style={styles.button} testID="load-retry">
        <Text style={styles.buttonText}>Try again</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", gap: 10, padding: 24 },
  title: { color: colors.text, fontSize: 16, fontWeight: "700" },
  text: { color: colors.textDim, fontSize: 13, lineHeight: 19, textAlign: "center" },
  button: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 20,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.amber,
  },
  buttonText: { color: colors.amber, fontSize: 13, fontWeight: "700" },
});
