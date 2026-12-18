import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useState } from "react";
import { LogBox, Platform, Pressable, Text, View } from "react-native";

import { useIconFonts } from "@/src/hooks/use-icon-fonts";
import { clipQueue } from "@/src/lib/persistent-clip-queue";
import type { QueueSnapshot } from "@/src/lib/clip-queue";
import { getMicDeviceId, installMusicMic } from "@/src/lib/music-mic";

// Record music as-is: no phone-call echo/noise/volume processing.
if (Platform.OS === "web" && typeof navigator !== "undefined") {
  installMusicMic(navigator.mediaDevices, () => getMicDeviceId());
}

// Disable logbox errors etc so that users can see the app
// and agent works as expected.
LogBox.ignoreAllLogs(true)

// Keep the native splash visible from cold start until icon fonts register.
// Required because @expo/vector-icons' componentDidMount fallback fires
// Font.loadAsync against a broken vendor path if any <Icon> mounts before
// the family is registered — which throws on Android Expo Go.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useIconFonts();
  const [queue, setQueue] = useState<QueueSnapshot>({ pending: 0, error: null, interrupted: 0, stopped: 0, unrecovered: 0 });
  const [recoveryError, setRecoveryError] = useState<string | null>(null);

  useEffect(() => {
    if (loaded || error) {
      SplashScreen.hideAsync();
    }
  }, [loaded, error]);

  useEffect(() => {
    if (Platform.OS === "web") return;
    const unsubscribe = clipQueue.subscribe(setQueue);
    clipQueue.start().catch((err: unknown) => {
      console.warn("Could not restore the clip queue", err);
      setQueue({
        pending: 0,
        error: "Could not restore saved recordings. Do not clear app storage.",
        interrupted: 0,
        stopped: 0,
        unrecovered: 0,
      });
    });
    return unsubscribe;
  }, []);

  // If the CDN is unreachable we fall through on error rather than wedging
  // the app — icons will tofu, but the app still boots.
  if (!loaded && !error) return null;

  return (
    <View style={{ flex: 1 }}>
      {(queue.pending > 0 || queue.error || queue.stopped > 0 || queue.unrecovered > 0) && (
        <View style={{ backgroundColor: "#3A2A12", padding: 8 }}>
          <Text accessibilityLiveRegion="polite" style={{ color: "#FFFFFF" }}>
            {recoveryError || (queue.stopped > 0 || queue.unrecovered > 0
              ? "A recording could not be saved to the queue. Do not clear app storage."
              : queue.error
              ? `Recording upload: ${queue.error}`
              : `${queue.pending} recording clip${queue.pending === 1 ? "" : "s"} waiting to upload`)}
          </Text>
          {queue.stopped > 0 && (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                clipQueue.retryStoppedCaptures().then(() => setRecoveryError(null)).catch((error: unknown) => {
                  console.warn("Could not save stopped recordings", error);
                  setRecoveryError("Could not save stopped recordings. Keep app storage and try again.");
                });
              }}
            >
              <Text style={{ color: "#FFFFFF", textDecorationLine: "underline" }}>
                Retry saving {queue.stopped} stopped clip{queue.stopped === 1 ? "" : "s"}
              </Text>
            </Pressable>
          )}
          {queue.unrecovered > 0 && (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                clipQueue.retryUnrecoveredCaptures().then(() => setRecoveryError(null)).catch((error: unknown) => {
                  console.warn("Could not preserve interrupted recordings", error);
                  setRecoveryError("Could not preserve interrupted recordings. Keep app storage and try again.");
                });
              }}
            >
              <Text style={{ color: "#FFFFFF", textDecorationLine: "underline" }}>
                Retry preserving {queue.unrecovered} interrupted clip{queue.unrecovered === 1 ? "" : "s"}
              </Text>
            </Pressable>
          )}
          {queue.interrupted > 0 && (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                clipQueue.recoverInterrupted().then(() => setRecoveryError(null)).catch((error: unknown) => {
                  console.warn("Could not recover interrupted recordings", error);
                  setRecoveryError("Could not recover interrupted recordings. Do not clear app storage.");
                });
              }}
            >
              <Text style={{ color: "#FFFFFF", textDecorationLine: "underline" }}>
                Upload {queue.interrupted} interrupted clip{queue.interrupted === 1 ? "" : "s"} (audio may be incomplete)
              </Text>
            </Pressable>
          )}
        </View>
      )}
      <Stack screenOptions={{ headerShown: false }} />
    </View>
  );
}
