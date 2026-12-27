import React, { createContext, useContext, useRef, useState, useSyncExternalStore } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
  type ScrollViewInstance,
  type ViewStyle,
} from "react-native";

import { colors } from "@/src/lib/api";
import {
  DEFAULT_LAYOUT,
  getPanelLayout,
  setPanelLayout,
  subscribePanelLayout,
  type PanelMode,
} from "@/src/lib/panel-layout";

// Wide enough for a readable lyric column plus the guitar panel's 22-fret neck.
export const WIDE_BREAKPOINT = 1100;
const CORNER_WIDTH = 300;

export function useWideLayout(): boolean {
  return useWindowDimensions().width >= WIDE_BREAKPOINT;
}

// Tells a panel how much room it has: "mini" is the small corner view.
export type PanelSize = "mini" | "normal" | "large";
const PanelContext = createContext<PanelSize>("normal");
export const usePanelSize = () => useContext(PanelContext);

const MODES: { value: PanelMode; label: string }[] = [
  { value: "chords", label: "Big chords" },
  { value: "both", label: "Both" },
  { value: "lyrics", label: "Big lyrics" },
];

type Props = {
  header: React.ReactNode; // song name + key/BPM
  lyrics: React.ReactNode;
  guitar: React.ReactNode;
  follow?: boolean; // keep the newest lyrics in view in the corner box
};

// Computer: lyrics on the left, guitar info on the right. Either one can be made
// the main thing, which moves the other into a small view in the corner.
// Phone: stacked, header then guitar info first.
export function SongPanels({ header, lyrics, guitar, follow }: Props) {
  const wide = useWideLayout();
  const { mode, split } = useSyncExternalStore(subscribePanelLayout, getPanelLayout, () => DEFAULT_LAYOUT);
  const [dragging, setDragging] = useState(false);
  const row = useRef<React.ComponentRef<typeof View>>(null);
  const bounds = useRef({ x: 0, width: 0 });
  const lyricsScroll = useRef<ScrollViewInstance>(null);

  if (!wide) {
    return (
      <>
        {header}
        {guitar}
        {lyrics}
      </>
    );
  }

  const drag = (event: GestureResponderEvent) => {
    const { x, width } = bounds.current;
    if (width > 0) setPanelLayout({ split: (event.nativeEvent.pageX - x) / width });
  };
  const lyricsSize: PanelSize = mode === "chords" ? "mini" : mode === "lyrics" ? "large" : "normal";
  const guitarSize: PanelSize = mode === "lyrics" ? "mini" : mode === "chords" ? "large" : "normal";
  const paneStyle = (size: PanelSize, share: number) =>
    size === "mini" ? styles.corner : { flexGrow: size === "large" ? 1 : share, flexShrink: 1, flexBasis: 0, minWidth: 0 };

  // The same tree in every mode, so switching never resets the neck view.
  return (
    <View>
      <View style={styles.modes}>
        {MODES.map((option) => (
          <Pressable
            key={option.value}
            testID={`panels-${option.value}`}
            accessibilityRole="button"
            accessibilityState={{ selected: mode === option.value }}
            onPress={() => setPanelLayout({ mode: option.value })}
            style={[styles.mode, mode === option.value && styles.modeSelected]}
          >
            <Text style={[styles.modeText, mode === option.value && styles.modeTextSelected]}>{option.label}</Text>
          </Pressable>
        ))}
      </View>
      <View ref={row} style={[styles.row, mode === "chords" && styles.rowReversed, dragging && noSelect]}>
        <View
          style={[paneStyle(lyricsSize, split), lyricsSize === "mini" && [styles.cornerBox, stickyOnWeb]]}
          testID="panel-lyrics"
        >
          {header}
          <ScrollView
            ref={lyricsScroll}
            nestedScrollEnabled
            style={[styles.lyricsScroll, lyricsSize === "mini" && styles.lyricsScrollMini]}
            onContentSizeChange={() => {
              if (follow && lyricsSize === "mini") lyricsScroll.current?.scrollToEnd({ animated: false });
            }}
          >
            <PanelContext.Provider value={lyricsSize}>{lyrics}</PanelContext.Provider>
          </ScrollView>
        </View>
        {mode === "both" ? (
          <View
            testID="panel-divider"
            style={[styles.divider, resizeCursor]}
            onStartShouldSetResponder={() => true}
            onResponderTerminationRequest={() => false}
            onResponderGrant={() => {
              setDragging(true);
              row.current?.measureInWindow((x, _y, width) => (bounds.current = { x, width }));
            }}
            onResponderMove={drag}
            onResponderRelease={() => setDragging(false)}
            onResponderTerminate={() => setDragging(false)}
          >
            <View style={[styles.grip, dragging && styles.gripActive]} />
          </View>
        ) : (
          <View style={styles.gap} />
        )}
        <View style={[paneStyle(guitarSize, 1 - split), stickyOnWeb]} testID="panel-guitar">
          <PanelContext.Provider value={guitarSize}>{guitar}</PanelContext.Provider>
        </View>
      </View>
    </View>
  );
}

// Web-only CSS that React Native's style types don't include. If a pinned panel
// is taller than the window, it scrolls by itself instead of being cut off.
const webOnly = (style: object) => (Platform.OS === "web" ? (style as unknown as ViewStyle) : null);
const stickyOnWeb = webOnly({ position: "sticky", top: 0, maxHeight: "calc(100vh - 64px)", overflowY: "auto" });
const resizeCursor = webOnly({ cursor: "col-resize", userSelect: "none" });
const noSelect = webOnly({ userSelect: "none" });

const styles = StyleSheet.create({
  modes: { flexDirection: "row", justifyContent: "flex-end", gap: 6, marginBottom: 10 },
  mode: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modeSelected: { backgroundColor: "rgba(245,158,11,0.16)", borderColor: colors.amber },
  modeText: { color: colors.textDim, fontSize: 11, fontWeight: "600" },
  modeTextSelected: { color: colors.amber },
  row: { flexDirection: "row", alignItems: "flex-start" },
  rowReversed: { flexDirection: "row-reverse" },
  corner: { width: CORNER_WIDTH, flexGrow: 0, flexShrink: 0 },
  cornerBox: { padding: 10, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
  lyricsScroll: { flexGrow: 0, flexShrink: 0, flexBasis: "auto" },
  lyricsScrollMini: { maxHeight: 240 },
  divider: { width: 24, alignSelf: "stretch", alignItems: "center" },
  grip: { flex: 1, width: 4, borderRadius: 2, backgroundColor: colors.border },
  gripActive: { backgroundColor: colors.amber },
  gap: { width: 24 },
});
