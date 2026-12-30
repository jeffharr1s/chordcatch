// API client for the ChordCatch backend.
const BASE = process.env.EXPO_PUBLIC_BACKEND_URL;

export type ChordLine = { chords: string; lyrics: string };
export type ChordSection = { section: string; lines: ChordLine[] };

export type Song = {
  id: string;
  session_id: string;
  order: number;
  title: string | null;
  artist: string | null;
  album: string | null;
  identified: boolean;
  raw_lyrics: string;
  chart: ChordSection[];
  key_guess: string | null;
  current_chord: string | null;
  bpm: number | null;
  refinement_level: number;
  can_undo?: boolean;
  clip_count: number;
  clip_urls: string[];
  created_at: string;
  updated_at: string;
};

export type Session = {
  id: string;
  name: string;
  created_at: string;
  song_count: number;
};

export type TranscriberSetting = {
  selected: string | null;
  options: {
    id: string;
    label: string;
    cost_per_hour: number;
    available: boolean;
    key_name: string;
  }[];
};

export type ClipResult = {
  session_id: string;
  song: Song;
  new_song_started: boolean;
  transcript_added: string;
};

export type ClipUploadStatus =
  | { status: "not_found" | "processing" | "uncertain" }
  | { status: "completed"; result: ClipResult };

async function requestWithTimeout<T>(
  url: string,
  options: RequestInit,
  timeoutMs: number,
  read: (response: Response) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    return await read(response);
  } finally {
    clearTimeout(timer);
  }
}

// The backend explains failures as {"detail": "..."}; validation errors use a list instead.
function serverDetail(text: string): string | null {
  try {
    const detail: unknown = JSON.parse(text)?.detail;
    return typeof detail === "string" ? detail : null;
  } catch {
    return null;
  }
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const text = await res.text();
    const detail = serverDetail(text);
    if (detail) throw new Error(detail);
    throw new Error(`API ${res.status}: ${text.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

// Browser recordings live in memory at blob: URLs; native ones are file paths.
export function isBrowserRecording(uri: string): boolean {
  return uri.startsWith("blob:");
}

// The backend picks the file extension from the upload's filename, and
// Whisper uses it to decode the audio, so it must match what the browser recorded.
export function clipFilename(mimeType: string): string {
  const ext = mimeType.includes("mp4") ? "mp4" : "webm";
  return `clip-${Date.now()}.${ext}`;
}

let clipProtocolVerified = false;

async function ensureClipUploadProtocol(): Promise<void> {
  if (clipProtocolVerified) return;
  const capabilities = await requestWithTimeout(
    `${BASE}/api/clip-upload-capabilities`,
    {},
    15000,
    json<{ protocol: number }>,
  );
  if (capabilities.protocol !== 1) {
    throw new Error("The backend does not support safe recording uploads.");
  }
  clipProtocolVerified = true;
}

export const api = {
  async createSession(name?: string): Promise<Session> {
    return requestWithTimeout(
      `${BASE}/api/sessions`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      },
      15000,
      json<Session>,
    ).catch((e: unknown) => {
      if (e instanceof Error && e.name === "AbortError") {
        throw new Error("The backend did not respond within 15 seconds.");
      }
      throw e;
    });
  },
  async listSessions(): Promise<Session[]> {
    return requestWithTimeout(`${BASE}/api/sessions`, {}, 15000, json<Session[]>);
  },
  async getSession(id: string): Promise<{ session: Session; songs: Song[] }> {
    return requestWithTimeout(
      `${BASE}/api/sessions/${id}`,
      {},
      15000,
      json<{ session: Session; songs: Song[] }>,
    );
  },
  async deleteSession(id: string): Promise<void> {
    await json(await fetch(`${BASE}/api/sessions/${id}`, { method: "DELETE" }));
  },
  async uploadClip(
    sessionId: string,
    fileUri: string,
    mode: "identify" | "listen",
    newSong: boolean,
    clipId: string,
  ): Promise<ClipResult> {
    await ensureClipUploadProtocol();
    const form = new FormData();
    if (isBrowserRecording(fileUri)) {
      // Browser: read the in-memory recording and send it as a real file.
      const blob = await (await fetch(fileUri)).blob();
      form.append("audio", blob, clipFilename(blob.type));
    } else {
      // React Native FormData file shape
      form.append("audio", {
        uri: fileUri,
        name: `clip-${Date.now()}.m4a`,
        type: "audio/m4a",
      } as any);
    }
    form.append("mode", mode);
    form.append("new_song", newSong ? "true" : "false");
    form.append("clip_id", clipId);
    return requestWithTimeout(
      `${BASE}/api/sessions/${sessionId}/clip`,
      { method: "POST", body: form },
      60000,
      json<ClipResult>,
    );
  },
  async getClipUploadStatus(
    sessionId: string,
    clipId: string,
  ): Promise<ClipUploadStatus> {
    await ensureClipUploadProtocol();
    return requestWithTimeout(
      `${BASE}/api/sessions/${sessionId}/clips/${clipId}/status`,
      {},
      15000,
      async (res): Promise<ClipUploadStatus> => {
        if (res.status === 404) return { status: "not_found" };
        const body = await json<{ status: string; result: ClipResult | null }>(res);
        if (body.status === "completed" && body.result) {
          return { status: "completed", result: body.result };
        }
        if (body.status === "processing" || body.status === "uncertain") {
          return { status: body.status };
        }
        throw new Error("Invalid clip upload status response");
      },
    );
  },
  async getTranscriber(): Promise<TranscriberSetting> {
    return requestWithTimeout(
      `${BASE}/api/settings/transcriber`, {}, 15000, json<TranscriberSetting>,
    );
  },
  async setTranscriber(id: string): Promise<TranscriberSetting> {
    return requestWithTimeout(
      `${BASE}/api/settings/transcriber`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      },
      15000,
      json<TranscriberSetting>,
    );
  },
  async refineSong(songId: string): Promise<Song> {
    const res = await fetch(`${BASE}/api/songs/${songId}/refine`, {
      method: "POST",
    });
    return json<Song>(res);
  },
  async undoRestructure(songId: string): Promise<Song> {
    const res = await fetch(`${BASE}/api/songs/${songId}/undo-restructure`, {
      method: "POST",
    });
    return json<Song>(res);
  },
  setlistPdfUrl(sessionId: string): string {
    return `${BASE}/api/sessions/${sessionId}/setlist.pdf`;
  },
};

export const colors = {
  bg: "#0A0A0A",
  surface: "#121212",
  elevated: "#1C1C1E",
  accent: "#EF4444",
  amber: "#F59E0B",
  text: "#FAFAFA",
  textDim: "#A1A1AA",
  border: "rgba(255,255,255,0.10)",
};
