export class ReplayAborted extends Error {
  constructor() {
    super("Registro abortado. Lo que el portal ya guardó se conserva.");
    this.name = "ReplayAborted";
  }
}

class ReplayRunControl {
  private controller: AbortController | null = null;
  private aborted = false;

  start(): void {
    this.controller = new AbortController();
    this.aborted = false;
  }

  abort(): void {
    if (this.aborted) return;
    this.aborted = true;
    this.controller?.abort();
  }

  isAborted(): boolean {
    return this.aborted;
  }

  assertRunning(): void {
    if (this.aborted) throw new ReplayAborted();
  }

  subscribe(listener: () => void): () => void {
    const signal = this.controller?.signal;
    if (!signal) return () => undefined;
    const callback = () => listener();
    if (signal.aborted) {
      queueMicrotask(callback);
      return () => undefined;
    }
    signal.addEventListener("abort", callback, { once: true });
    return () => signal.removeEventListener("abort", callback);
  }
}

export class ReplayCoordinator<T> {
  private active: Promise<T> | null = null;
  private activeAborted = false;
  private pending: { promise: Promise<T>; cancel: () => void } | null = null;

  run(task: () => Promise<T>, abortedValue: T): Promise<T> {
    if (this.active && !this.activeAborted) return this.active;
    if (this.active) {
      if (this.pending) return this.pending.promise;
      let cancelled = false;
      const promise = this.active.then(() => {
        this.pending = null;
        if (cancelled) return abortedValue;
        return this.start(task);
      });
      this.pending = { promise, cancel: () => { cancelled = true; } };
      return promise;
    }
    return this.start(task);
  }

  abort(): void {
    if (this.active) this.activeAborted = true;
    this.pending?.cancel();
  }

  async waitActive(): Promise<void> {
    await this.active;
  }

  private start(task: () => Promise<T>): Promise<T> {
    this.activeAborted = false;
    const promise = task();
    this.active = promise;
    void promise.then(() => this.clear(promise), () => this.clear(promise));
    return promise;
  }

  private clear(promise: Promise<T>): void {
    if (this.active === promise) this.active = null;
  }
}

export const replayRunControl = new ReplayRunControl();
export const assertReplayRunning = () => replayRunControl.assertRunning();
export const isReplayAborted = () => replayRunControl.isAborted();
export const subscribeReplayAbort = (listener: () => void) => replayRunControl.subscribe(listener);
