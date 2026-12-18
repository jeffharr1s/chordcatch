import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { colors } from "@/src/lib/api";

// compact: a short strip that sits beside the top-bar record button.
// level: live input loudness 0..1 from the recorder. When given, the bars
// follow the real sound; without it they play a decorative animation.
type Props = { active: boolean; compact?: boolean; level?: number };

const BARS = 28;

// Taller in the middle, with a fixed per-bar variation so it reads like an EQ.
const SHAPE = Array.from({ length: BARS }, (_, i) => {
  const d = (i - (BARS - 1) / 2) / (BARS / 4);
  return (0.35 + 0.65 * Math.exp(-d * d)) * (0.7 + 0.3 * (((i * 37) % 10) / 10));
});

function Bar({
  index,
  active,
  scale,
  level,
}: {
  index: number;
  active: boolean;
  scale: number;
  level?: number;
}) {
  const rest = 8 * scale;
  const h = useSharedValue(rest);
  const live = active && level !== undefined;

  useEffect(() => {
    if (!live) return;
    h.set(withTiming(rest + (level ?? 0) * SHAPE[index] * 52 * scale, { duration: 90 }));
  }, [live, level, index, h, rest, scale]);

  useEffect(() => {
    if (live) return;
    if (active) {
      const peak = (14 + Math.random() * 46) * scale;
      h.set(withDelay(
        index * 30,
        withRepeat(
          withTiming(peak, {
            duration: 350 + Math.random() * 350,
            easing: Easing.inOut(Easing.ease),
          }),
          -1,
          true,
        ),
      ));
    } else {
      cancelAnimation(h);
      h.set(withTiming(rest, { duration: 250 }));
    }
    return () => cancelAnimation(h);
  }, [live, active, index, h, rest, scale]);

  const style = useAnimatedStyle(() => ({ height: h.value }));
  // Alternate color: red on outer bars, amber in the middle
  const center = Math.abs(index - BARS / 2);
  const isAmber = center < BARS * 0.25;

  return (
    <Animated.View
      style={[
        styles.bar,
        { backgroundColor: isAmber ? colors.amber : colors.accent },
        style,
      ]}
    />
  );
}

export function Waveform({ active, compact, level }: Props) {
  const scale = compact ? 0.5 : 1;
  return (
    <View style={[styles.wrap, compact && styles.wrapCompact]} testID="waveform">
      {Array.from({ length: BARS }).map((_, i) => (
        <Bar key={i} index={i} active={active} scale={scale} level={level} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    height: 60,
    gap: 4,
  },
  wrapCompact: { height: 32, gap: 3 },
  bar: { width: 3, borderRadius: 2 },
});
