import React, { useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import ViewShot, { captureRef } from "react-native-view-shot";
import * as Sharing from "expo-sharing";
import * as FileSystem from "expo-file-system";
import { Feather } from "@expo/vector-icons";

import { ChordLyricView } from "@/src/components/ChordLyricView";
import { colors, type ChordSection } from "@/src/lib/api";

type Props = {
  songId: string;
  title: string;
  artist: string | null;
  keyGuess: string | null;
  bpm?: number | null;
  sections: ChordSection[];
  rawLyrics: string;
  refinementLevel: number;
};

/**
 * Renders a Share button. When tapped:
 *   1. Snapshots the (off-screen) chart card into a PNG using react-native-view-shot.
 *   2. Saves the PNG to the cache directory.
 *   3. Hands it to the OS share sheet via expo-sharing.
 *
 * The chart itself is rendered in a hidden ViewShot at a fixed width so the
 * exported image is consistent regardless of the device.
 */
export function ShareChartButton({
  songId,
  title,
  artist,
  keyGuess,
  bpm,
  sections,
  rawLyrics,
  refinementLevel,
}: Props) {
  const ref = useRef<View>(null);
  const [busy, setBusy] = useState(false);

  const share = async () => {
    setBusy(true);
    try {
      const uri = await captureRef(ref, {
        format: "png",
        quality: 1,
        result: "tmpfile",
      });
      // Move to a stable path so the file extension is correct for sharing.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const cacheDir = (FileSystem as any).cacheDirectory as string | undefined;
      const dest = cacheDir
        ? `${cacheDir}chordcatch-${songId}.png`
        : uri;
      try {
        if (dest !== uri) {
          await FileSystem.copyAsync({ from: uri, to: dest });
        }
      } catch {
        // ignore; we'll just share the temp uri
      }
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(dest, {
          mimeType: "image/png",
          dialogTitle: `Share "${title}" chord chart`,
        });
      }
    } catch (e) {
      console.warn("share failed", e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Pressable
        testID={`share-chart-${songId}`}
        onPress={share}
        style={styles.btn}
        disabled={busy}
      >
        {busy ? (
          <ActivityIndicator size="small" color={colors.text} />
        ) : (
          <Feather name="share-2" size={14} color={colors.text} />
        )}
        <Text style={styles.btnText}>
          {busy ? "Preparing…" : "Share Chart"}
        </Text>
      </Pressable>

      {/* Off-screen render target for the screenshot. Position keeps it out of
          the user's view while still mounted/measurable. */}
      <View style={styles.offscreen} pointerEvents="none">
        <ViewShot ref={ref} style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.brand}>CHORDCATCH</Text>
            <View style={styles.badgeStack}>
              {keyGuess ? (
                <View style={styles.keyBadge}>
                  <Text style={styles.keyBadgeText}>KEY · {keyGuess}</Text>
                </View>
              ) : null}
              {bpm ? (
                <View style={styles.keyBadge}>
                  <Text style={styles.keyBadgeText}>{bpm} BPM</Text>
                </View>
              ) : null}
            </View>
          </View>
          <Text style={styles.cardTitle} numberOfLines={2}>
            {title}
          </Text>
          {artist ? <Text style={styles.cardArtist}>{artist}</Text> : null}
          <View style={styles.divider} />
          <ChordLyricView
            sections={sections}
            rawLyrics={rawLyrics}
            refinementLevel={refinementLevel}
            compact
          />
          <Text style={styles.footer}>
            Caught with ChordCatch · hear it, catch it, play it
          </Text>
        </ViewShot>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  btn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: "rgba(239,68,68,0.12)",
    borderWidth: 1,
    borderColor: "rgba(239,68,68,0.4)",
  },
  btnText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  offscreen: {
    position: "absolute",
    left: -10000,
    top: 0,
    width: 720,
  },
  card: {
    width: 720,
    backgroundColor: "#0A0A0A",
    padding: 40,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 24,
  },
  brand: {
    color: colors.accent,
    fontSize: 14,
    fontWeight: "900",
    letterSpacing: 4,
  },
  keyBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(245,158,11,0.4)",
    backgroundColor: "rgba(245,158,11,0.08)",
  },
  keyBadgeText: {
    color: colors.amber,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.5,
  },
  badgeStack: {
    flexDirection: "row",
    gap: 8,
  },
  cardTitle: {
    color: colors.text,
    fontSize: 36,
    fontWeight: "900",
    letterSpacing: -0.5,
  },
  cardArtist: {
    color: colors.textDim,
    fontSize: 18,
    marginTop: 6,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginTop: 22,
  },
  footer: {
    marginTop: 30,
    color: colors.textDim,
    fontSize: 12,
    letterSpacing: 2,
    textAlign: "center",
    fontWeight: "700",
  },
});
