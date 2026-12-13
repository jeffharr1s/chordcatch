import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";

import { colors } from "@/src/lib/api";

type Props = {
  clipUrls: string[];
  testIDPrefix?: string;
};

const BASE = process.env.EXPO_PUBLIC_BACKEND_URL ?? "";

/**
 * Plays a song's captured audio clips sequentially. The clip URLs come from
 * the backend (`/api/uploads/...`) — we prefix them with EXPO_PUBLIC_BACKEND_URL.
 */
export function ClipPlayer({ clipUrls, testIDPrefix = "clip-player" }: Props) {
  const [index, setIndex] = useState(0);
  const [wasPlaying, setWasPlaying] = useState(false);
  const currentUrl = clipUrls[index];
  const fullUrl = currentUrl ? `${BASE}${currentUrl}` : null;

  const player = useAudioPlayer(fullUrl);
  const status = useAudioPlayerStatus(player);
  const indexRef = useRef(index);
  useLayoutEffect(() => {
    indexRef.current = index;
  }, [index]);

  // When a clip finishes, advance to the next one (if any).
  useEffect(() => {
    if (!status.didJustFinish) return;
    const next = indexRef.current + 1;
    if (next < clipUrls.length) {
      setIndex(next);
      // Once the new source loads, auto-play will be handled by the effect below.
      setWasPlaying(true);
    } else {
      setWasPlaying(false);
    }
  }, [status.didJustFinish, clipUrls.length]);

  // Resume play after advancing to next clip
  useEffect(() => {
    if (wasPlaying && status.isLoaded && !status.playing) {
      try {
        player.seekTo(0);
        player.play();
      } catch {}
    }
    // intentionally limited deps to mirror clip change
  }, [index, status.isLoaded]); // eslint-disable-line react-hooks/exhaustive-deps

  if (clipUrls.length === 0) {
    return (
      <View style={styles.wrap}>
        <Text style={styles.empty}>No audio captured.</Text>
      </View>
    );
  }

  const toggle = () => {
    if (status.playing) {
      player.pause();
      setWasPlaying(false);
    } else {
      try {
        player.play();
        setWasPlaying(true);
      } catch {}
    }
  };

  const restart = () => {
    setIndex(0);
    try {
      player.seekTo(0);
      player.play();
      setWasPlaying(true);
    } catch {}
  };

  const dur = Math.max(status.duration ?? 0, 0.001);
  const pos = Math.max(status.currentTime ?? 0, 0);
  const progress = Math.min(pos / dur, 1);

  return (
    <View style={styles.wrap} testID={testIDPrefix}>
      <Pressable
        testID={`${testIDPrefix}-toggle`}
        onPress={toggle}
        style={[styles.playBtn, status.playing && styles.playBtnActive]}
        disabled={!status.isLoaded}
      >
        {!status.isLoaded ? (
          <ActivityIndicator color={colors.amber} size="small" />
        ) : (
          <Feather
            name={status.playing ? "pause" : "play"}
            size={18}
            color={colors.bg}
          />
        )}
      </Pressable>
      <View style={styles.barWrap}>
        <View style={styles.barTrack}>
          <View style={[styles.barFill, { width: `${progress * 100}%` }]} />
        </View>
        <Text style={styles.meta} testID={`${testIDPrefix}-meta`}>
          Clip {index + 1} / {clipUrls.length}
          {dur > 0.01 ? `  ·  ${fmt(pos)} / ${fmt(dur)}` : ""}
        </Text>
      </View>
      <Pressable
        testID={`${testIDPrefix}-restart`}
        onPress={restart}
        style={styles.iconBtn}
      >
        <Feather name="rotate-ccw" size={16} color={colors.textDim} />
      </Pressable>
    </View>
  );
}

function fmt(sec: number) {
  const s = Math.floor(sec);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, "0")}`;
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.04)",
    borderWidth: 1,
    borderColor: colors.border,
    marginTop: 16,
  },
  playBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.amber,
    alignItems: "center",
    justifyContent: "center",
  },
  playBtnActive: { backgroundColor: colors.accent },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  barWrap: { flex: 1 },
  barTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.08)",
    overflow: "hidden",
  },
  barFill: {
    height: "100%",
    backgroundColor: colors.amber,
    borderRadius: 2,
  },
  meta: {
    color: colors.textDim,
    fontSize: 11,
    marginTop: 6,
    fontVariant: Platform.OS === "ios" ? ["tabular-nums"] : undefined,
  },
  empty: { color: colors.textDim, fontSize: 13, paddingVertical: 4 },
});
