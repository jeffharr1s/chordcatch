// How the song view is split between chords and lyrics, remembered between visits.

export type PanelMode = "chords" | "both" | "lyrics";
export type PanelLayout = { mode: PanelMode; split: number }; // split: lyrics' share in "both"

export const DEFAULT_LAYOUT: PanelLayout = { mode: "both", split: 0.5 };
const KEY = "chordcatch.panels";

// The neck needs room, so lyrics can't take more than a bit over half here.
export function clampSplit(value: number): number {
  return Number.isFinite(value) ? Math.min(0.58, Math.max(0.25, value)) : DEFAULT_LAYOUT.split;
}

export function parseLayout(raw: string | null | undefined): PanelLayout {
  try {
    const saved = JSON.parse(raw ?? "") as Partial<PanelLayout>;
    return {
      mode: saved.mode === "chords" || saved.mode === "lyrics" ? saved.mode : "both",
      split: clampSplit(saved.split ?? NaN),
    };
  } catch {
    return DEFAULT_LAYOUT;
  }
}

// One shared value, so every song card on the page changes together.
let current: PanelLayout | null = null;
const listeners = new Set<() => void>();

export function getPanelLayout(): PanelLayout {
  if (current) return current;
  try {
    current = parseLayout(localStorage.getItem(KEY));
  } catch {
    current = DEFAULT_LAYOUT; // no storage: not remembered
  }
  return current;
}

export function setPanelLayout(patch: Partial<PanelLayout>): void {
  const next = { ...getPanelLayout(), ...patch };
  current = { mode: next.mode, split: clampSplit(next.split) };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Still applies until the page is closed.
  }
  listeners.forEach((listener) => listener());
}

export function subscribePanelLayout(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
