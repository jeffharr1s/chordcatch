import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { ChordShapeDiagram, FingerKey } from "@/src/components/ChordShapeDiagram";
import { colors } from "@/src/lib/api";
import { chordShapes, shapeChord } from "@/src/lib/chord-shapes";

type Props = {
  currentChord: string | null;
  chords: string[]; // the song's chords, to study any of them
};

// Follows the chord being played until one is picked.
export function FingerView({ currentChord, chords }: Props) {
  const [picked, setPicked] = useState<string | null>(null);
  const chord = picked ?? currentChord;
  const shown = shapeChord(chord);
  const shapes = chordShapes(chord);
  const choices = [...new Set(chords)];

  return (
    <View testID="finger-view">
      <View style={styles.choices}>
        <Choice label="Follow playing" selected={picked === null} onPress={() => setPicked(null)} />
        {choices.map((name) => (
          <Choice key={name} label={name} selected={picked === name} onPress={() => setPicked(name)} />
        ))}
      </View>
      {shapes.length > 0 ? (
        <>
          <Text style={styles.title}>
            {shown}
            {shown !== chord ? <Text style={styles.note}> · the simple form of {chord}</Text> : null}
          </Text>
          <View style={styles.shapes}>
            {shapes.map((shape) => (
              <ChordShapeDiagram key={shape.name} shape={shape} />
            ))}
          </View>
          <FingerKey />
          <Text style={styles.note}>× = don’t play that string · ○ = play it open</Text>
        </>
      ) : (
        <Text style={styles.note}>
          {chord ? `No shape yet for ${chord}.` : "A shape appears when a chord is detected."}
        </Text>
      )}
    </View>
  );
}

function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.choice, selected && styles.choiceSelected]}
    >
      <Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 12 },
  choice: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 999, borderWidth: 1, borderColor: colors.border },
  choiceSelected: { backgroundColor: "rgba(245,158,11,0.16)", borderColor: colors.amber },
  choiceText: { color: colors.textDim, fontSize: 12, fontWeight: "700" },
  choiceTextSelected: { color: colors.amber },
  title: { color: colors.text, fontSize: 24, fontWeight: "800", marginBottom: 10 },
  shapes: { flexDirection: "row", flexWrap: "wrap", gap: 28 },
  note: { color: colors.textDim, fontSize: 12, fontWeight: "400", marginTop: 8 },
});
