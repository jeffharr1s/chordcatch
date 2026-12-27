import React from "react";
import { Platform, StyleSheet, Text, View, type TextStyle } from "react-native";

import { usePanelSize } from "@/src/components/SongPanels";
import { colors } from "@/src/lib/api";
import type { ChordSection } from "@/src/lib/api";

type Props = {
  sections: ChordSection[];
  rawLyrics?: string;
  refinementLevel: number;
  compact?: boolean;
};

const MONO = Platform.select({
  ios: "Menlo",
  android: "monospace",
  default: "monospace",
}) as string;

// Chords and lyrics scale together, so each chord stays over its word.
const TEXT_SCALE = { mini: 0.8, normal: 1, large: 1.5 };

// Spaces place each chord over its word. Browsers squeeze them on one-line text.
const KEEP_SPACES = Platform.select({ web: { whiteSpace: "pre" }, default: {} }) as TextStyle;

export function ChordLyricView({
  sections,
  rawLyrics,
  refinementLevel,
  compact,
}: Props) {
  const scale = TEXT_SCALE[usePanelSize()];
  const sized = (size: number, lineHeight: number) => ({
    fontSize: size * scale,
    lineHeight: lineHeight * scale,
  });
  if (!sections || sections.length === 0) {
    if (rawLyrics && rawLyrics.trim().length > 0) {
      return (
        <View style={styles.fallback} testID="live-transcription-view">
          <Text style={styles.fallbackLabel}>STREAM</Text>
          <Text style={[styles.fallbackText, sized(14, 22), { fontFamily: MONO }]}>
            {rawLyrics}
          </Text>
        </View>
      );
    }
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyText}>Listening for chords & lyrics…</Text>
      </View>
    );
  }

  return (
    <View testID="live-transcription-view">
      {sections.map((sec, sIdx) => (
        <View key={`${sec.section}-${sIdx}`} style={[styles.section, compact && { marginTop: 12 }]}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionLabel}>{sec.section.toUpperCase()}</Text>
            <View style={styles.sectionLine} />
            {refinementLevel < 2 && sIdx === 0 ? (
              <Text style={styles.draftTag}>
                {refinementLevel === 0 ? "RAW" : "DRAFT"}
              </Text>
            ) : null}
          </View>
          {sec.lines.map((ln, lIdx) => (
            <View
              key={`${sIdx}-${lIdx}`}
              style={styles.lineGroup}
              testID={`chord-line-${sIdx}-${lIdx}`}
            >
              <Text
                style={[styles.chords, KEEP_SPACES, sized(15, 20), { fontFamily: MONO }]}
                numberOfLines={1}
                ellipsizeMode="clip"
              >
                {ln.chords || " "}
              </Text>
              <Text
                style={[styles.lyrics, sized(15, 22), { fontFamily: MONO }]}
                numberOfLines={2}
              >
                {ln.lyrics || " "}
              </Text>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 22 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
  },
  sectionLabel: {
    color: colors.amber,
    fontSize: 11,
    letterSpacing: 2.5,
    fontWeight: "800",
    marginRight: 10,
  },
  sectionLine: {
    flex: 1,
    height: 1,
    backgroundColor: "rgba(245,158,11,0.25)",
  },
  draftTag: {
    marginLeft: 10,
    color: colors.accent,
    fontSize: 10,
    letterSpacing: 2,
    fontWeight: "800",
  },
  lineGroup: { marginBottom: 10 },
  chords: {
    color: colors.amber,
    fontSize: 15,
    letterSpacing: 0.5,
    lineHeight: 20,
  },
  lyrics: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 22,
  },
  fallback: {
    paddingVertical: 8,
  },
  fallbackLabel: {
    color: colors.accent,
    fontSize: 11,
    letterSpacing: 2.5,
    fontWeight: "800",
    marginBottom: 8,
  },
  fallbackText: {
    color: colors.text,
    fontSize: 14,
    lineHeight: 22,
    opacity: 0.85,
  },
  empty: { paddingVertical: 24, alignItems: "center" },
  emptyText: { color: colors.textDim, fontSize: 14 },
});
