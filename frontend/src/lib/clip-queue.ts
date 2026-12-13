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
  stopped: number;
  unrecovered: number;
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
  private captureListeners = new Set<(id: string) => void>();
  private stoppedCaptures = new Map<string, string>();
  private finishingCaptures = new Map<string, { uri: string; promise: Promise<void> }>();
  private interruptingCaptures = new Map<string, Promise<void>>();
  private unrecoveredCaptures = new Set<string>();
  private readonly deps: ClipQueueDependencies<Result>;
  private readonly retryDelayMs: number;

  constructor(deps: ClipQueueDependencies<Result>, retryDelayMs = 5000) {
    this.deps = deps;
    this.retryDelayMs = retryDelayMs;
  }

  start(): Promise<void> {
    if (!this.initialising) {
      this.initialising = Promise.resolve().then(() => this.deps.load()).then(async (items) => {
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
      }).catch((error: unknown) => {
        this.initialising = null;
        throw error;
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

  onCaptureRecovered(listener: (id: string) => void): () => void {
    this.captureListeners.add(listener);
    return () => this.captureListeners.delete(listener);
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

  async discardUnstartedCapture(id: string): Promise<void> {
    const discarded = await this.mutate(async () => {
      const index = this.items.findIndex((clip) => clip.id === id && clip.capture === "active");
      if (index < 0) throw new Error("Active clip not found.");
      const next = this.items.filter((_, itemIndex) => itemIndex !== index);
      try {
        await this.deps.save(next);
      } catch (error) {
        console.warn("Could not discard unstarted capture; preserving it instead", error);
        return false;
      }
      this.items = next;
      this.emit();
      return true;
    });
    if (discarded) this.kick();
    else await this.recoverCapture(id);
  }

  async finishCapture(id: string, uri: string): Promise<void> {
    const ongoing = this.finishingCaptures.get(id);
    if (ongoing) {
      if (ongoing.uri !== uri) throw new Error("Capture URI changed during completion.");
      return ongoing.promise;
    }
    const previousUri = this.stoppedCaptures.get(id);
    if (previousUri !== undefined && previousUri !== uri) {
      throw new Error("Stopped capture URI does not match.");
    }
    const promise = this.changeCapture(id, (clip) => {
      const { capture: _capture, ...ready } = clip;
      return { ...ready, uri };
    }).then(() => {
      if (this.stoppedCaptures.delete(id)) {
        for (const listener of this.captureListeners) listener(id);
      }
      this.emit();
      this.kick();
    }, (error: unknown) => {
      this.stoppedCaptures.set(id, uri);
      this.emit();
      throw error;
    }).finally(() => {
      this.finishingCaptures.delete(id);
    });
    this.finishingCaptures.set(id, { uri, promise });
    return promise;
  }

  async recoverCapture(id: string): Promise<void> {
    const ongoing = this.finishingCaptures.get(id);
    if (ongoing) return ongoing.promise;
    const uri = this.stoppedCaptures.get(id);
    if (uri !== undefined) return this.finishCapture(id, uri);
    const interrupting = this.interruptingCaptures.get(id);
    if (interrupting) return interrupting;
    const promise = this.changeCapture(id, (clip) => ({ ...clip, capture: "interrupted" }), false)
      .then(() => {
        if (this.unrecoveredCaptures.delete(id)) {
          for (const listener of this.captureListeners) listener(id);
        }
        this.emit();
        this.kick();
      }, (error: unknown) => {
        this.unrecoveredCaptures.add(id);
        this.emit();
        throw error;
      }).finally(() => {
        this.interruptingCaptures.delete(id);
      });
    this.interruptingCaptures.set(id, promise);
    return promise;
  }

  async retryStoppedCaptures(): Promise<void> {
    for (const [id, uri] of this.stoppedCaptures) {
      await this.finishCapture(id, uri);
    }
  }

  async retryUnrecoveredCaptures(): Promise<void> {
    for (const id of this.unrecoveredCaptures) {
      await this.recoverCapture(id);
    }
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
    requireActive = true,
  ): Promise<void> {
    await this.mutate(async () => {
      const index = this.items.findIndex((clip) => clip.id === id && clip.capture === "active");
      if (index < 0) {
        // Recovery can race with a successful completion and upload.
        if (!requireActive) return;
        throw new Error("Active clip not found.");
      }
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
      stopped: this.stoppedCaptures.size,
      unrecovered: this.unrecoveredCaptures.size,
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
