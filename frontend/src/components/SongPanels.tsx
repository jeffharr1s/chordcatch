import React from "react";
import { Platform, StyleSheet, useWindowDimensions, View, type ViewStyle } from "react-native";

// Wide enough for a readable lyric column plus the guitar panel's 22-fret neck.
export const WIDE_BREAKPOINT = 1100;

export function useWideLayout(): boolean {
  return useWindowDimensions().width >= WIDE_BREAKPOINT;
}

type Props = {
  lyrics: React.ReactNode;
  guitar: React.ReactNode;
};

// Computer: lyrics on the left, guitar info on the right, like two windows.
// The guitar panel stays pinned in view while long lyrics scroll past.
// Phone: stacked, guitar info first, as before.
export function SongPanels({ lyrics, guitar }: Props) {
  const wide = useWideLayout();
  if (!wide) {
    return (
      <>
        {guitar}
        {lyrics}
      </>
    );
  }
  return (
    <View style={styles.row}>
      <View style={styles.lyricsPane}>{lyrics}</View>
      <View style={[styles.guitarPane, stickyOnWeb]}>{guitar}</View>
    </View>
  );
}

// CSS sticky is web-only; React Native's style types don't include it.
const stickyOnWeb =
  Platform.OS === "web" ? ({ position: "sticky", top: 0 } as unknown as ViewStyle) : null;

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start", gap: 24 },
  lyricsPane: { flex: 1, minWidth: 0 },
  guitarPane: { flex: 1, minWidth: 0 },
});
