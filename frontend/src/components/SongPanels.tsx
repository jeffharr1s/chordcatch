import React from "react";
import { Platform, StyleSheet, useWindowDimensions, View, type ViewStyle } from "react-native";

// Wide enough for a readable lyric column plus the guitar panel's 22-fret neck.
export const WIDE_BREAKPOINT = 1100;

export function useWideLayout(): boolean {
  return useWindowDimensions().width >= WIDE_BREAKPOINT;
}

type Props = {
  header: React.ReactNode; // song name + key/BPM
  lyrics: React.ReactNode;
  guitar: React.ReactNode;
};

// Computer: lyrics on the left, guitar info on the right, like two windows.
// The guitar panel stays pinned in view while long lyrics scroll past.
// The song header sits above the lyrics so the guitar panel gets the full height.
// Phone: stacked, header then guitar info first, as before.
export function SongPanels({ header, lyrics, guitar }: Props) {
  const wide = useWideLayout();
  if (!wide) {
    return (
      <>
        {header}
        {guitar}
        {lyrics}
      </>
    );
  }
  return (
    <View style={styles.row}>
      <View style={styles.lyricsPane}>
        {header}
        {lyrics}
      </View>
      <View style={[styles.guitarPane, stickyOnWeb]}>{guitar}</View>
    </View>
  );
}

// Web-only CSS that React Native's style types don't include. If the panel is
// ever taller than the window, it scrolls by itself instead of being cut off.
const stickyOnWeb =
  Platform.OS === "web" ? ({
        position: "sticky",
        top: 0,
        maxHeight: "calc(100vh - 64px)",
        overflowY: "auto",
      } as unknown as ViewStyle) : null;

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start", gap: 24 },
  lyricsPane: { flex: 1, minWidth: 0 },
  guitarPane: { flex: 1, minWidth: 0 },
});
