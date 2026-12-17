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
type Props = { active: boolean; compact?: boolean };

const BARS = 28;

function Bar({ index, active, scale }: { index: number; active: boolean; scale: number }) {
  const rest = 8 * scale;
  const h = useSharedValue(rest);
  useEffect(() => {
    if (active) {
      const peak = (14 + Math.random() * 46) * scale;
      h.value = withDelay(
        index * 30,
        withRepeat(
          withTiming(peak, {
            duration: 350 + Math.random() * 350,
            easing: Easing.inOut(Easing.ease),
          }),
          -1,
          true,
        ),
      );
    } else {
      cancelAnimation(h);
      h.value = withTiming(rest, { duration: 250 });
    }
    return () => cancelAnimation(h);
  }, [active, index, h, rest, scale]);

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

export function Waveform({ active, compact }: Props) {
  const scale = compact ? 0.5 : 1;
  return (
    <View style={[styles.wrap, compact && styles.wrapCompact]} testID="waveform">
      {Array.from({ length: BARS }).map((_, i) => (
        <Bar key={i} index={i} active={active} scale={scale} />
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
  wrapCompact: { height: 34, gap: 3 },
  bar: { width: 3, borderRadius: 2 },
});
