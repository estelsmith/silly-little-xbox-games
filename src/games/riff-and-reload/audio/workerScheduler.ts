export interface LookaheadScheduler {
  start(onTick: () => void): void;
  stop(): void;
  dispose(): void;
}

/**
 * Web Worker-driven lookahead timer (Chris Wilson pattern).
 * Runs the 25ms scheduling tick off the main UI/game thread so heavy projectile
 * frames never cause rhythmic drift. Falls back cleanly to global setInterval
 * in environments without Web Workers (e.g. headless Node / Vitest).
 */
export class WorkerLookaheadScheduler implements LookaheadScheduler {
  private worker: Worker | null = null;
  private workerFailed = false;
  private fallbackTimerId: ReturnType<typeof setInterval> | null = null;
  private tickCallback: (() => void) | null = null;

  constructor(private readonly intervalMs = 25) {}

  private ensureWorker(): Worker | null {
    if (this.workerFailed) {
      return null;
    }
    if (this.worker) {
      return this.worker;
    }
    if (typeof Worker !== "function") {
      return null;
    }
    try {
      const worker = new Worker(new URL("./scheduler.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = (): void => {
        this.tickCallback?.();
      };
      worker.onerror = (): void => {
        this.workerFailed = true;
        worker.onmessage = null;
        worker.onerror = null;
        worker.terminate();
        if (this.worker === worker) {
          this.worker = null;
        }
        if (
          this.tickCallback !== null &&
          this.fallbackTimerId === null &&
          typeof globalThis.setInterval === "function"
        ) {
          this.fallbackTimerId = globalThis.setInterval(() => {
            this.tickCallback?.();
          }, this.intervalMs);
        }
      };
      this.worker = worker;
      return worker;
    } catch {
      this.workerFailed = true;
      return null;
    }
  }

  start(onTick: () => void): void {
    this.tickCallback = onTick;
    const worker = this.ensureWorker();
    if (worker) {
      if (this.fallbackTimerId !== null && typeof globalThis.clearInterval === "function") {
        globalThis.clearInterval(this.fallbackTimerId);
        this.fallbackTimerId = null;
      }
      worker.postMessage({ type: "start", intervalMs: this.intervalMs });
      return;
    }
    if (this.fallbackTimerId === null && typeof globalThis.setInterval === "function") {
      this.fallbackTimerId = globalThis.setInterval(() => {
        this.tickCallback?.();
      }, this.intervalMs);
    }
  }

  stop(): void {
    this.tickCallback = null;
    if (this.worker) {
      this.worker.postMessage({ type: "stop" });
    }
    if (this.fallbackTimerId !== null && typeof globalThis.clearInterval === "function") {
      globalThis.clearInterval(this.fallbackTimerId);
      this.fallbackTimerId = null;
    }
  }

  dispose(): void {
    this.stop();
    if (this.worker) {
      this.worker.onmessage = null;
      this.worker.onerror = null;
      this.worker.terminate();
      this.worker = null;
    }
  }
}
