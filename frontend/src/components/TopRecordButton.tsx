import React, { useEffect } from "react";
import { Pressable, StyleSheet, View } from "react-native";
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
  busy?: boolean;
  onPress: () => void;
  disabled?: boolean;
};

// Compact record toggle for the top bar. Doubles as the activity indicator:
// while `busy` an amber arc spins around it ("thinking"), and while recording
// a red ring pulses. Frees the whole lower screen for chords & lyrics.
export function TopRecordButton({ recording, busy, onPress, disabled }: Props) {
  const spin = useSharedValue(0);
  const pulse = useSharedValue(1);

  useEffect(() => {
    if (busy) {
      spin.value = withRepeat(
        withTiming(1, { duration: 850, easing: Easing.linear }),
        -1,
        false,
      );
    } else {
      cancelAnimation(spin);
      spin.value = 0;
    }
    return () => cancelAnimation(spin);
  }, [busy, spin]);

  useEffect(() => {
    if (recording) {
      pulse.value = withRepeat(
        withTiming(1.28, { duration: 900, easing: Easing.inOut(Easing.ease) }),
        -1,
        true,
      );
    } else {
      cancelAnimation(pulse);
      pulse.value = withTiming(1, { duration: 200 });
    }
    return () => cancelAnimation(pulse);
  }, [recording, pulse]);

  const spinStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${spin.value * 360}deg` }],
    opacity: busy ? 1 : 0,
  }));

  const pulseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
    opacity: recording ? 0.45 - (pulse.value - 1) * 1.2 : 0,
  }));

  return (
    <View style={styles.wrap}>
      <Animated.View pointerEvents="none" style={[styles.pulseRing, pulseStyle]} />
      <Animated.View pointerEvents="none" style={[styles.busyRing, spinStyle]} />
      <Pressable
        testID="record-toggle-button"
        accessibilityRole="button"
        accessibilityLabel={recording ? "Stop recording" : "Start recording"}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [
          styles.button,
          recording && styles.buttonActive,
          pressed && { transform: [{ scale: 0.94 }] },
          disabled && { opacity: 0.5 },
        ]}
      >
        {recording ? (
          <View style={styles.stopIcon} />
        ) : (
          <Feather name="mic" size={16} color="#FFFFFF" />
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: 38, height: 38, alignItems: "center", justifyContent: "center" },
  button: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: colors.accent,
    shadowOpacity: 0.5,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 0 },
    elevation: 8,
  },
  buttonActive: { backgroundColor: "#DC2626" },
  stopIcon: { width: 12, height: 12, borderRadius: 3, backgroundColor: "#FFFFFF" },
  pulseRing: {
    position: "absolute",
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.accent,
  },
  busyRing: {
    position: "absolute",
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 3,
    borderColor: "transparent",
    borderTopColor: colors.amber,
  },
});
