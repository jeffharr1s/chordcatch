import React, { useEffect } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { Feather } from "@expo/vector-icons";

import { colors } from "@/src/lib/api";

type Props = {
  recording: boolean;
  onPress: () => void;
  disabled?: boolean;
  label?: string;
};

export function RecordButton({ recording, onPress, disabled, label }: Props) {
  const pulse = useSharedValue(1);

  useEffect(() => {
    if (recording) {
      pulse.value = withRepeat(
        withTiming(1.35, { duration: 900, easing: Easing.inOut(Easing.ease) }),
        -1,
        true,
      );
    } else {
      cancelAnimation(pulse);
      pulse.value = withTiming(1, { duration: 250 });
    }
    return () => cancelAnimation(pulse);
  }, [recording, pulse]);

  const ringStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
    opacity: recording ? 0.5 - (pulse.value - 1) * 0.8 : 0,
  }));

  return (
    <View style={styles.wrap}>
      <Animated.View
        pointerEvents="none"
        style={[styles.pulseRing, ringStyle]}
      />
      <Pressable
        testID="record-toggle-button"
        accessibilityRole="button"
        accessibilityLabel={recording ? "Stop recording" : "Start recording"}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [
          styles.button,
          recording && styles.buttonActive,
          pressed && { transform: [{ scale: 0.96 }] },
          disabled && { opacity: 0.55 },
        ]}
      >
        {recording ? (
          <View style={styles.stopIcon} />
        ) : (
          <Feather name="mic" size={34} color="#FFFFFF" />
        )}
      </Pressable>
      {label ? (
        <Pressable
          accessibilityRole="button"
          disabled={disabled}
          onPress={onPress}
          hitSlop={8}
        >
          <Text style={styles.label} testID="record-button-label">
            {label}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", justifyContent: "center" },
  pulseRing: {
    position: "absolute",
    width: 124,
    height: 124,
    borderRadius: 62,
    backgroundColor: colors.accent,
  },
  button: {
    width: 92,
    height: 92,
    borderRadius: 46,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: colors.accent,
    shadowOpacity: 0.55,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 0 },
    elevation: 12,
  },
  buttonActive: { backgroundColor: "#DC2626" },
  stopIcon: {
    width: 30,
    height: 30,
    borderRadius: 6,
    backgroundColor: "#FFFFFF",
  },
  label: {
    marginTop: 10,
    color: colors.textDim,
    fontSize: 11,
    letterSpacing: 2,
    textTransform: "uppercase",
  },
});
