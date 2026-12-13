export type QueuedClip = {
  id: string;
  sessionId: string;
  uri: string;
  mode: "identify" | "listen";
  newSong: boolean;
  createdAt: number;
  durable: boolean;
  sent: boolean;
  capture?: "active" | "interrupted";
};

export type UploadStatus<Result> =
  | { status: "not_found" | "processing" | "uncertain" }
  | { status: "completed"; result: Result };

export type QueueSnapshot = {
  pending: number;
  error: string | null;
  interrupted: number;
};

export type ClipQueueDependencies<Result> = {
  load: () => Promise<QueuedClip[]>;
  save: (items: QueuedClip[]) => Promise<void>;
  preserve: (clip: QueuedClip) => Promise<string>;
  upload: (clip: QueuedClip) => Promise<Result>;
  status: (clip: QueuedClip) => Promise<UploadStatus<Result>>;
};

export class ClipQueue<Result> {
  private items: QueuedClip[] = [];
  private mutations: Promise<void> = Promise.resolve();
  private initialising: Promise<void> | null = null;
  private running = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private lastCreatedAt = 0;
  private error: string | null = null;
  private listeners = new Set<(snapshot: QueueSnapshot) => void>();
  private resultListeners = new Set<(clip: QueuedClip, result: Result) => void>();
  private readonly deps: ClipQueueDependencies<Result>;
  private readonly retryDelayMs: number;

  constructor(deps: ClipQueueDependencies<Result>, retryDelayMs = 5000) {
    this.deps = deps;
    this.retryDelayMs = retryDelayMs;
  }

  start(): Promise<void> {
    if (!this.initialising) {
      this.initialising = this.deps.load().then(async (items) => {
        const restored = items.map((clip) =>
          clip.capture === "active" ? { ...clip, capture: "interrupted" as const } : clip,
        );
        if (restored.some((clip, index) => clip !== items[index])) {
          await this.deps.save(restored);
        }
        this.items = restored.sort((a, b) => a.createdAt - b.createdAt);
        this.lastCreatedAt = this.items.at(-1)?.createdAt ?? 0;
        this.emit();
        this.kick();
      });
    }
    return this.initialising;
  }

  subscribe(listener: (snapshot: QueueSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => this.listeners.delete(listener);
  }

  onResult(listener: (clip: QueuedClip, result: Result) => void): () => void {
    this.resultListeners.add(listener);
    return () => this.resultListeners.delete(listener);
  }

  async enqueue(
    input: Pick<QueuedClip, "id" | "sessionId" | "uri" | "mode" | "newSong">,
  ): Promise<void> {
    await this.start();
    await this.mutate(async () => {
      this.lastCreatedAt = Math.max(Date.now(), this.lastCreatedAt + 1);
      const clip: QueuedClip = {
        ...input,
        createdAt: this.lastCreatedAt,
        durable: false,
        sent: false,
      };
      const next = [...this.items, clip];
      await this.deps.save(next);
      this.items = next;
      this.emit();
    });
    this.kick();
  }

  async beginCapture(
    input: Pick<QueuedClip, "id" | "sessionId" | "uri" | "mode" | "newSong">,
  ): Promise<void> {
    await this.start();
    await this.mutate(async () => {
      this.lastCreatedAt = Math.max(Date.now(), this.lastCreatedAt + 1);
      const next: QueuedClip[] = [...this.items, {
        ...input,
        createdAt: this.lastCreatedAt,
        durable: false,
        sent: false,
        capture: "active",
      }];
      await this.deps.save(next);
      this.items = next;
      this.emit();
    });
  }

  async markCapture(id: string): Promise<void> {
    await this.changeCapture(id, (clip) => ({ ...clip, newSong: true }));
  }

  async finishCapture(id: string, uri: string): Promise<void> {
    await this.changeCapture(id, (clip) => {
      const { capture: _capture, ...ready } = clip;
      return { ...ready, uri };
    });
    this.kick();
  }

  async recoverInterrupted(): Promise<void> {
    await this.mutate(async () => {
      const next = this.items.map((clip) => {
        if (clip.capture !== "interrupted") return clip;
        const { capture: _capture, ...ready } = clip;
        return ready;
      });
      await this.deps.save(next);
      this.items = next;
      this.emit();
    });
    this.kick();
  }

  private async changeCapture(
    id: string,
    change: (clip: QueuedClip) => QueuedClip,
  ): Promise<void> {
    await this.mutate(async () => {
      const index = this.items.findIndex((clip) => clip.id === id && clip.capture === "active");
      if (index < 0) throw new Error("Active clip not found.");
      const next = [...this.items];
      next[index] = change(next[index]);
      await this.deps.save(next);
      this.items = next;
      this.emit();
    });
  }

  private mutate<T>(action: () => Promise<T>): Promise<T> {
    const result = this.mutations.then(action);
    this.mutations = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private snapshot(): QueueSnapshot {
    return {
      pending: this.items.filter((clip) => clip.capture !== "active").length,
      error: this.error,
      interrupted: this.items.filter((clip) => clip.capture === "interrupted").length,
    };
  }

  private emit(): void {
    const snapshot = this.snapshot();
    for (const listener of this.listeners) listener(snapshot);
  }

  private retryLater(): void {
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.kick();
    }, this.retryDelayMs);
  }

  private kick(): void {
    if (this.running || this.retryTimer || this.items.length === 0 || this.items[0].capture) return;
    this.running = true;
    void this.process().catch((error: unknown) => {
      this.error = error instanceof Error ? error.message : String(error);
      console.warn("Clip queue failed; recordings are retained", error);
      this.emit();
      this.retryLater();
    }).finally(() => {
      this.running = false;
      if (!this.retryTimer) this.kick();
    });
  }

  private async updateHead(clip: QueuedClip): Promise<void> {
    await this.mutate(async () => {
      const next = [clip, ...this.items.slice(1)];
      await this.deps.save(next);
      this.items = next;
      this.emit();
    });
  }

  private async process(): Promise<void> {
    while (this.items.length > 0) {
      let clip = this.items[0];
      if (clip.capture) return;
      if (!clip.durable) {
        const uri = await this.deps.preserve(clip);
        clip = { ...clip, uri, durable: true };
        await this.updateHead(clip);
      }

      let result: Result;
      if (clip.sent) {
        const status = await this.deps.status(clip);
        if (status.status === "processing" || status.status === "uncertain") {
          this.error =
            status.status === "uncertain"
              ? "A clip's server outcome is uncertain; it remains saved locally."
              : null;
          this.emit();
          this.retryLater();
          return;
        }
        if (status.status === "completed") {
          result = status.result;
        } else {
          result = await this.deps.upload(clip);
        }
      } else {
        clip = { ...clip, sent: true };
        await this.updateHead(clip);
        result = await this.deps.upload(clip);
      }

      await this.mutate(async () => {
        const next = this.items.slice(1);
        await this.deps.save(next);
        this.items = next;
        this.error = null;
        this.emit();
      });
      for (const listener of this.resultListeners) listener(clip, result);
    }
  }
}
