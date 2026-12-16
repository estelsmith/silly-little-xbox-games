export interface AudioContextLike {
  readonly state: string;
  readonly currentTime: number;
  readonly destination: AudioDestinationNode;
  resume(): Promise<void>;
  createOscillator(): OscillatorNode;
  createGain(): GainNode;
  close(): Promise<void>;
}

export interface AcquiredAudioContext {
  readonly context: AudioContext;
  readonly owned: boolean;
}

/**
 * Disconnects transient Web Audio nodes when a scheduled source finishes playing
 * and clears its `onended` handler so audio graphs never leak across long runs.
 */
export function disconnectOnEnded(
  source: AudioScheduledSourceNode,
  nodes: readonly AudioNode[],
): void {
  source.onended = (): void => {
    source.onended = null;
    for (const node of nodes) {
      node.disconnect();
    }
  };
}

/**
 * Resolves either a shared host `AudioContext` (never owned/closed by the caller)
 * or creates a fallback browser `AudioContext` owned by the caller.
 */
export function acquireAudioContext(
  getShared?: () => AudioContext | null,
): AcquiredAudioContext | null {
  if (getShared) {
    const shared = getShared();
    return shared ? { context: shared, owned: false } : null;
  }
  if (typeof window === "undefined") {
    return null;
  }
  const Ctor =
    (window as { AudioContext?: typeof AudioContext }).AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) {
    return null;
  }
  try {
    return { context: new Ctor(), owned: true };
  } catch {
    return null;
  }
}

/**
 * Subscribes to `document`'s `visibilitychange` event and invokes `onChange(hidden)`
 * whenever tab visibility toggles. Returns an idempotent unsubscribe function.
 */
export function subscribeVisibilityChange(onChange: (hidden: boolean) => void): () => void {
  if (typeof document === "undefined" || typeof document.addEventListener !== "function") {
    return () => {};
  }
  let active = true;
  const handler = (): void => {
    const isHidden = document.hidden || document.visibilityState === "hidden";
    onChange(isHidden);
  };
  document.addEventListener("visibilitychange", handler);
  return (): void => {
    if (!active) {
      return;
    }
    active = false;
    if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("visibilitychange", handler);
    }
  };
}

export interface WebAudioLookaheadOptions {
  readonly tickMs: number;
  readonly lookaheadSec: number;
  readonly stepDurationSec: number;
  readonly loopSteps?: number;
  readonly onStep: (ctx: AudioContext, stepTimeSec: number, stepIndex: number) => void;
  readonly canSchedule?: (ctx: AudioContext) => boolean;
}

/**
 * Reusable Web Audio lookahead step scheduler that pumps steps ahead of `ctx.currentTime`
 * so main-thread frame/GC jitter never warps procedural music timing.
 */
export class WebAudioLookaheadScheduler {
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextNoteTimeSec = 0;
  private stepIndex = 0;
  private ctx: AudioContext | null = null;
  private readonly loopSteps: number;

  constructor(private readonly options: WebAudioLookaheadOptions) {
    this.loopSteps = Math.max(1, options.loopSteps ?? 64);
  }

  get currentStepIndex(): number {
    return this.stepIndex;
  }

  get isRunning(): boolean {
    return this.timer !== null;
  }

  start(ctx: AudioContext, immediatePump = true): void {
    this.ctx = ctx;
    if (this.timer !== null) {
      return;
    }
    if (ctx.state === "running") {
      this.nextNoteTimeSec = ctx.currentTime + 0.01;
    } else {
      this.nextNoteTimeSec = 0;
    }
    if (immediatePump) {
      this.pump();
    }
    if (typeof globalThis.setInterval === "function") {
      this.timer = globalThis.setInterval(() => {
        this.pump();
      }, this.options.tickMs);
    }
  }

  stop(): void {
    if (this.timer !== null && typeof globalThis.clearInterval === "function") {
      globalThis.clearInterval(this.timer);
      this.timer = null;
    }
  }

  reset(): void {
    this.stepIndex = 0;
    this.nextNoteTimeSec = 0;
  }

  pump(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") {
      return;
    }
    if (this.options.canSchedule && !this.options.canSchedule(ctx)) {
      return;
    }
    const now = ctx.currentTime;
    if (this.nextNoteTimeSec < now || this.nextNoteTimeSec > now + 0.5) {
      this.nextNoteTimeSec = now + 0.01;
    }
    while (this.nextNoteTimeSec < now + this.options.lookaheadSec) {
      this.options.onStep(ctx, this.nextNoteTimeSec, this.stepIndex);
      this.nextNoteTimeSec += this.options.stepDurationSec;
      this.stepIndex = (this.stepIndex + 1) % this.loopSteps;
    }
  }
}

export class UiSoundPlayer {
  private context: AudioContextLike | null = null;
  private unlocked = false;
  private resumePending = false;

  constructor(private readonly createContext?: () => AudioContextLike | null) {}

  get isUnlocked(): boolean {
    return this.unlocked && this.context?.state === "running";
  }

  /**
   * Returns the shared browser AudioContext (creating it lazily if available) so
   * games can reuse the hardware context already unlocked during the Splash gesture.
   */
  getAudioContext(): AudioContext | null {
    const ctx = this.ensureContext();
    if (
      ctx &&
      typeof window !== "undefined" &&
      typeof window.AudioContext === "function" &&
      ctx instanceof window.AudioContext
    ) {
      return ctx;
    }
    return null;
  }

  private ensureContext(): AudioContextLike | null {
    if (this.context) {
      return this.context;
    }

    if (this.createContext) {
      this.context = this.createContext();
    } else if (typeof window !== "undefined" && typeof window.AudioContext === "function") {
      this.context = new window.AudioContext();
    }

    return this.context;
  }

  private triggerResume(ctx: AudioContextLike): void {
    if (this.resumePending || ctx.state !== "suspended") {
      return;
    }
    this.resumePending = true;
    void ctx
      .resume()
      .catch(() => {})
      .finally(() => {
        this.resumePending = false;
      });
  }

  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    if ((this.unlocked && ctx.state === "running") || this.resumePending) {
      return;
    }
    if (ctx.state === "suspended") {
      this.triggerResume(ctx);
    }
    this.unlocked = true;
    // Prime the audio hardware synchronously inside the user gesture handler
    // so subsequent tones triggered from rAF/keyboard/gamepad play immediately.
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.00001, now);
    osc.connect(gain);
    gain.connect(ctx.destination);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + 0.001);
  }

  private scheduleTone(
    ctx: AudioContextLike,
    startFreq: number,
    endFreq: number,
    durationSec: number,
    volume: number,
    type: OscillatorType,
    delaySec: number,
  ): void {
    const now = ctx.currentTime + delaySec;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();

    oscillator.type = type;
    oscillator.frequency.setValueAtTime(startFreq, now);
    if (endFreq !== startFreq) {
      oscillator.frequency.exponentialRampToValueAtTime(endFreq, now + durationSec);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    oscillator.connect(gain);
    gain.connect(ctx.destination);
    disconnectOnEnded(oscillator, [oscillator, gain]);

    oscillator.start(now);
    oscillator.stop(now + durationSec + 0.01);
  }

  private playTone(
    startFreq: number,
    endFreq: number,
    durationSec: number,
    volume: number,
    type: OscillatorType = "triangle",
    delaySec = 0,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }

    if (ctx.state !== "running") {
      if (ctx.state === "suspended") {
        this.triggerResume(ctx);
      }
      return;
    }

    this.scheduleTone(ctx, startFreq, endFreq, durationSec, volume, type, delaySec);
  }

  playMove(): void {
    this.playTone(440, 540, 0.055, 0.12, "triangle");
  }

  playConfirm(): void {
    this.playTone(523.25, 587.33, 0.08, 0.14, "sine", 0);
    this.playTone(783.99, 783.99, 0.14, 0.14, "sine", 0.065);
  }

  playBack(): void {
    this.playTone(523.25, 440, 0.075, 0.14, "sine", 0);
    this.playTone(392, 349.23, 0.11, 0.13, "sine", 0.055);
  }

  dispose(): void {
    this.unlocked = false;
    this.resumePending = false;
    if (this.context) {
      void this.context.close().catch(() => {});
      this.context = null;
    }
  }
}
