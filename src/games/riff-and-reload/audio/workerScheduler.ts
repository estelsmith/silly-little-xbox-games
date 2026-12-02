export interface LookaheadScheduler {
  start(onTick: () => void): void;
  stop(): void;
  dispose(): void;
}

const WORKER_SCRIPT = `
let timerId = null;
self.onmessage = function(e) {
  if (e.data && e.data.type === "start") {
    if (timerId !== null) clearInterval(timerId);
    const intervalMs = typeof e.data.intervalMs === "number" ? e.data.intervalMs : 25;
    timerId = setInterval(function() {
      self.postMessage("tick");
    }, intervalMs);
  } else if (e.data && e.data.type === "stop") {
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
  }
};
`;

/**
 * Web Worker-driven lookahead timer (Chris Wilson pattern).
 * Runs the 25ms scheduling tick off the main UI/game thread so heavy projectile
 * frames never cause rhythmic drift. Falls back cleanly to global setInterval
 * in environments without Web Workers (e.g. headless Node / Vitest).
 */
export class WorkerLookaheadScheduler implements LookaheadScheduler {
  private worker: Worker | null = null;
  private blobUrl: string | null = null;
  private fallbackTimerId: ReturnType<typeof setInterval> | null = null;
  private tickCallback: (() => void) | null = null;

  constructor(private readonly intervalMs = 25) {}

  private ensureWorker(): Worker | null {
    if (this.worker) {
      return this.worker;
    }
    if (
      typeof Worker !== "function" ||
      typeof Blob !== "function" ||
      typeof URL === "undefined" ||
      typeof URL.createObjectURL !== "function"
    ) {
      return null;
    }
    try {
      const blob = new Blob([WORKER_SCRIPT], { type: "application/javascript" });
      this.blobUrl = URL.createObjectURL(blob);
      const worker = new Worker(this.blobUrl);
      worker.onmessage = (): void => {
        this.tickCallback?.();
      };
      this.worker = worker;
      return worker;
    } catch {
      this.cleanupBlob();
      return null;
    }
  }

  private cleanupBlob(): void {
    if (this.blobUrl && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(this.blobUrl);
    }
    this.blobUrl = null;
  }

  start(onTick: () => void): void {
    this.tickCallback = onTick;
    const worker = this.ensureWorker();
    if (worker) {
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
      this.worker.terminate();
      this.worker = null;
    }
    this.cleanupBlob();
  }
}
