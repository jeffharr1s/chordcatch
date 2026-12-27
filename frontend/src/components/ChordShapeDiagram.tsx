import React from "react";
import { StyleSheet, Text, View } from "react-native";

import { colors } from "@/src/lib/api";
import type { ChordShape } from "@/src/lib/chord-shapes";

const FRETS_SHOWN = 4;
const FINGERS = ["index", "middle", "ring", "pinky"];

// The usual chord box: the neck seen head on, low E on the left, nut at the top.
export function ChordShapeDiagram({ shape }: { shape: ChordShape }) {
  const pressed = shape.frets.filter((fret) => fret > 0);
  const first = Math.max(...pressed) <= FRETS_SHOWN ? 1 : Math.min(...pressed);

  return (
    <View style={styles.box}>
      <Text style={styles.title}>{shape.name}</Text>
      <View style={styles.row}>
        <Text style={styles.fretLabel} />
        {shape.frets.map((fret, s) => (
          <Text key={s} style={[styles.cell, styles.mark]}>
            {fret < 0 ? "×" : fret === 0 ? "○" : ""}
          </Text>
        ))}
      </View>
      <View style={first === 1 ? styles.nut : styles.top} />
      {Array.from({ length: FRETS_SHOWN }, (_, i) => first + i).map((fret) => (
        <View key={fret} style={[styles.row, styles.fret]}>
          <Text style={styles.fretLabel}>{fret}</Text>
          {shape.frets.map((pressedFret, s) => (
            <View key={s} style={styles.cell}>
              <View style={styles.string} />
              {pressedFret === fret ? (
                <View style={styles.finger}>
                  <Text style={styles.fingerText}>{shape.fingers[s]}</Text>
                </View>
              ) : null}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

export function FingerKey() {
  return <Text style={styles.key}>{FINGERS.map((name, i) => `${i + 1} = ${name}`).join("  ·  ")}</Text>;
}

const CELL = 34;
const styles = StyleSheet.create({
  box: { alignItems: "flex-start" },
  title: { color: colors.textDim, fontSize: 11, fontWeight: "700", marginLeft: 22, marginBottom: 6 },
  row: { flexDirection: "row", alignItems: "center" },
  fretLabel: { width: 22, color: colors.textDim, fontSize: 10 },
  cell: { width: CELL, alignItems: "center", justifyContent: "center", alignSelf: "stretch" },
  mark: { color: colors.text, fontSize: 14, textAlign: "center", height: 18 },
  nut: { marginLeft: 22 + CELL / 2, width: CELL * 5, height: 5, backgroundColor: colors.text },
  top: { marginLeft: 22 + CELL / 2, width: CELL * 5, height: 1, backgroundColor: colors.textDim },
  fret: { height: 38 },
  string: { position: "absolute", top: 0, bottom: 0, width: 1, backgroundColor: "rgba(255,255,255,0.35)" },
  finger: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#E8E3D9",
  },
  fingerText: { color: "#171615", fontSize: 13, fontWeight: "900" },
  key: { color: colors.textDim, fontSize: 11, marginTop: 12 },
});
