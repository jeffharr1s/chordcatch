import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";

import { ChordTracker, READ_EVERY_MS, spectrumToChroma } from "@/src/lib/live-chord";

type LiveChord = { chord: string | null; heard: string[] };
const NOTHING: LiveChord = { chord: null, heard: [] };

// Listens to the mic beside the recorder while `active`. Browser only: on a
// phone app, or if the mic can't be opened twice, the chord stays null and the
// screen falls back to the server's chord from each clip.
export function useLiveChord(active: boolean): LiveChord & { startSong: () => void } {
  const [live, setLive] = useState<LiveChord>(NOTHING);
  const trackerRef = useRef<ChordTracker | null>(null);

  useEffect(() => {
    if (!active || Platform.OS !== "web") return;
    const tracker = new ChordTracker();
    trackerRef.current = tracker;
    let closed = false;
    let stream: MediaStream | null = null;
    let context: AudioContext | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;

    const close = () => {
      clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
      if (context && context.state !== "closed") void context.close();
    };

    void (async () => {
      try {
        // installMusicMic adds the chosen mic and turns voice processing off.
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (closed) return close();
        setLive(NOTHING);
        context = new AudioContext();
        await context.resume();
        if (closed) return close();
        const analyser = context.createAnalyser();
        analyser.fftSize = 16384; // about 1/3 s: enough to tell low notes apart
        analyser.smoothingTimeConstant = 0;
        context.createMediaStreamSource(stream).connect(analyser);
        const spectrum = new Float32Array(analyser.frequencyBinCount);
        const binHz = context.sampleRate / analyser.fftSize;
        timer = setInterval(() => {
          analyser.getFloatFrequencyData(spectrum);
          if (tracker.read(spectrumToChroma(spectrum, binHz))) {
            setLive({ chord: tracker.chord, heard: tracker.heard });
          }
        }, READ_EVERY_MS);
      } catch (error) {
        console.warn("Live chords are off; using the chord from each clip", error);
        close();
      }
    })();

    return () => {
      closed = true;
      close();
    };
  }, [active]);

  const startSong = useCallback(() => {
    const tracker = trackerRef.current;
    if (!tracker) return;
    tracker.startSong();
    setLive({ chord: tracker.chord, heard: tracker.heard });
  }, []);

  return { ...live, startSong };
}
