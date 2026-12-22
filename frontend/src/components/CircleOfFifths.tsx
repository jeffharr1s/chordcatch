import React, { useRef, useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
} from "react-native";

import { colors } from "@/src/lib/api";
import {
  FIFTHS_MAJOR,
  FIFTHS_MINOR,
  keyDetails,
  wheelPosition,
  type WheelPosition,
} from "@/src/lib/music-theory";

// Plain Views, no drawing library: each key is a round button placed by angle.
const SIZE = 250;
const CENTER = SIZE / 2;
const OUTER = { radius: 104, dot: 36 };
const INNER = { radius: 67, dot: 31 };
const DRAG_START = 6; // pixels; smaller movements stay a click

type Props = { keyGuess: string | null; currentChord: string | null };

export function CircleOfFifths({ keyGuess, currentChord }: Props) {
  // null = auto: the song's key sits at the top.
  const [manual, setManual] = useState<WheelPosition | null>(null);
  const songKey = wheelPosition(keyGuess);
  const playing = wheelPosition(currentChord);
  const top = manual ?? songKey ?? { index: 0, minor: false };
  const details = keyDetails(top);

  const wheel = useRef<React.ComponentRef<typeof View>>(null);
  // x/y: where the press began. cx/cy: centre of the wheel. angle/index: when the drag took over.
  const drag = useRef({ x: 0, y: 0, cx: 0, cy: 0, angle: 0, index: 0 });
  const angleAt = (x: number, y: number) =>
    (Math.atan2(y - drag.current.cy, x - drag.current.cx) * 180) / Math.PI;

  // A press goes to the key under the finger; only once it moves does the wheel take it over.
  const dragHandlers = {
    onStartShouldSetResponderCapture: (e: GestureResponderEvent) => {
      drag.current.x = e.nativeEvent.pageX;
      drag.current.y = e.nativeEvent.pageY;
      wheel.current?.measureInWindow((x, y, width, height) => {
        drag.current.cx = x + width / 2;
        drag.current.cy = y + height / 2;
      });
      return false;
    },
    onMoveShouldSetResponderCapture: (e: GestureResponderEvent) =>
      Math.hypot(e.nativeEvent.pageX - drag.current.x, e.nativeEvent.pageY - drag.current.y) > DRAG_START,
    onResponderTerminationRequest: () => false,
    onResponderGrant: () => {
      drag.current.angle = angleAt(drag.current.x, drag.current.y);
      drag.current.index = top.index;
    },
    onResponderMove: (e: GestureResponderEvent) => {
      const turned = angleAt(e.nativeEvent.pageX, e.nativeEvent.pageY) - drag.current.angle;
      // Turning the wheel clockwise brings the key on the left to the top.
      const index = (((drag.current.index - Math.round(turned / 30)) % 12) + 12) % 12;
      if (index !== top.index) setManual({ index, minor: top.minor });
    },
  };

  const ring = (minor: boolean) => {
    const { radius, dot } = minor ? INNER : OUTER;
    return (minor ? FIFTHS_MINOR : FIFTHS_MAJOR).map((name, index) => {
      const angle = (((index - top.index) * 30 - 90) * Math.PI) / 180;
      const lit = playing?.index === index && playing.minor === minor;
      const isTop = top.index === index && top.minor === minor;
      return (
        <Pressable
          key={name}
          accessibilityRole="button"
          accessibilityState={{ selected: isTop }}
          testID={`fifths-${name}`}
          onPress={() => setManual({ index, minor })}
          style={[
            styles.key,
            {
              width: dot,
              height: dot,
              borderRadius: dot / 2,
              left: CENTER + radius * Math.cos(angle) - dot / 2,
              top: CENTER + radius * Math.sin(angle) - dot / 2,
            },
            minor && styles.minorKey,
            isTop && styles.topKey,
            lit && styles.litKey,
          ]}
        >
          <Text style={[styles.keyText, minor && styles.minorText, lit && styles.litText]}>{name}</Text>
        </Pressable>
      );
    });
  };

  return (
    <View testID="circle-of-fifths">
      <View ref={wheel} style={styles.wheel} {...dragHandlers}>
        {ring(false)}
        {ring(true)}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Follow the song's key"
          testID="fifths-auto"
          onPress={() => setManual(null)}
          style={[styles.center, manual && styles.centerManual]}
        >
          <Text style={styles.centerText}>{manual ? "BACK TO\nSONG" : "AUTO"}</Text>
        </Pressable>
      </View>
      <Text style={styles.heading}>
        {details.name} · {details.notes.join("  ")}
      </Text>
      <View style={styles.chords}>
        {details.chords.map((chord) => (
          <View key={chord.numeral} style={styles.chord}>
            <Text style={styles.numeral}>{chord.numeral}</Text>
            <Text style={styles.chordName}>{chord.name}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // userSelect: dragging must not highlight the letters in the browser.
  wheel: { width: SIZE, height: SIZE, alignSelf: "center", userSelect: "none" },
  key: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#292725",
  },
  minorKey: { backgroundColor: "rgba(255,255,255,0.03)" },
  topKey: { borderColor: colors.amber, borderWidth: 2 },
  litKey: { backgroundColor: colors.amber, borderColor: colors.amber },
  keyText: { color: colors.text, fontSize: 13, fontWeight: "800" },
  minorText: { color: colors.textDim, fontSize: 10 },
  litText: { color: "#171615" },
  center: {
    position: "absolute",
    left: CENTER - 30,
    top: CENTER - 30,
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  centerManual: { borderWidth: 1, borderColor: colors.amber },
  centerText: { color: colors.amber, fontSize: 9, fontWeight: "800", textAlign: "center" },
  heading: { color: colors.text, fontSize: 12, fontWeight: "700", textAlign: "center", marginTop: 8 },
  chords: { flexDirection: "row", justifyContent: "space-between", marginTop: 8 },
  chord: { flex: 1, alignItems: "center" },
  numeral: { color: colors.amber, fontSize: 10, fontWeight: "800" },
  chordName: { color: colors.text, fontSize: 13, fontWeight: "700", marginTop: 2 },
});
