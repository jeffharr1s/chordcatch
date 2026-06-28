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

type Props = { active: boolean };

const BARS = 28;

function Bar({ index, active }: { index: number; active: boolean }) {
  const h = useSharedValue(8);
  useEffect(() => {
    if (active) {
      const peak = 14 + Math.random() * 46;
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
      h.value = withTiming(8, { duration: 250 });
    }
    return () => cancelAnimation(h);
  }, [active, index, h]);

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

export function Waveform({ active }: Props) {
  return (
    <View style={styles.wrap} testID="waveform">
      {Array.from({ length: BARS }).map((_, i) => (
        <Bar key={i} index={i} active={active} />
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
  bar: { width: 3, borderRadius: 2 },
});
