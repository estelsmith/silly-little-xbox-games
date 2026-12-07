// Playful retro arcade bass & melody in C major / A minor pentatonic
const ARCADE_BASS_HZ: readonly number[] = [
  130.81, 130.81, 164.81, 196.0, 146.83, 146.83, 174.61, 220.0, 130.81, 130.81, 164.81, 196.0,
  196.0, 174.61, 164.81, 146.83,
];

const ARCADE_MELODY_HZ: readonly (number | null)[] = [
  523.25,
  null,
  659.25,
  783.99,
  659.25,
  null,
  587.33,
  null,
  523.25,
  659.25,
  783.99,
  null,
  880.0,
  783.99,
  659.25,
  null,
];

const LEVEL_CLEAR_NOTES_HZ: readonly number[] = [523.25, 659.25, 783.99, 1046.5, 1318.51];
const EXTRA_LIFE_NOTES_HZ: readonly number[] = [659.25, 783.99, 1318.51, 1046.5, 1174.66, 1567.98];

const STEP_INTERVAL_SEC = 0.165;
const LOOKAHEAD_SEC = 0.1;
const SCHEDULER_TICK_MS = 40;

function disconnectOnEnded(source: AudioScheduledSourceNode, gain: GainNode): void {
  source.onended = (): void => {
    source.onended = null;
    source.disconnect();
    gain.disconnect();
  };
}

/**
 * Self-contained procedural arcade Web Audio engine for Hopper's Crossing.
 * Separates musicBus and sfxBus so upbeat chiptune grooves never drown out
 * ribbit hops, water splashes, traffic splats, or home bay fanfares, and uses
 * a Web Audio lookahead clock to eliminate main-thread timer jitter.
 */
export class CrossingAudioEngine {
  private ctx: AudioContext | null = null;
  private ownsContext = false;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private stepTimer: ReturnType<typeof setInterval> | null = null;
  private stepIndex = 0;
  private nextStepTime = 0;
  private running = false;
  private visibilityListenerAttached = false;

  private readonly handleVisibilityChange = (): void => {
    if (!this.running || typeof document === "undefined") {
      return;
    }
    if (document.visibilityState === "hidden") {
      this.pauseLoops();
    } else {
      this.resumeLoops();
    }
  };

  constructor(private readonly getSharedAudioContext?: () => AudioContext | null) {}

  get isRunning(): boolean {
    return this.running;
  }

  start(): void {
    if (this.running) {
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    this.running = true;
    this.attachVisibilityListener();
    if (typeof document === "undefined" || document.visibilityState !== "hidden") {
      this.resumeLoops();
    }
  }

  stop(): void {
    this.running = false;
    this.detachVisibilityListener();
    this.pauseLoops();
  }

  dispose(): void {
    this.stop();
    this.musicBus?.disconnect();
    this.sfxBus?.disconnect();
    this.musicBus = null;
    this.sfxBus = null;
    if (this.ctx && this.ownsContext) {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.ownsContext = false;
  }

  playHop(): void {
    this.playTone("triangle", 240, 540, 0.085, 0.2);
  }

  playSplash(): void {
    this.playTone("sine", 420, 105, 0.26, 0.24);
    this.playTone("triangle", 260, 70, 0.3, 0.16, 0.05);
  }

  playSplat(): void {
    this.playTone("sawtooth", 185, 46, 0.28, 0.28);
    this.playTone("square", 120, 38, 0.22, 0.18, 0.04);
  }

  playBayScored(): void {
    this.playTone("square", 523.25, 523.25, 0.09, 0.18);
    this.playTone("square", 659.25, 659.25, 0.09, 0.18, 0.08);
    this.playTone("triangle", 783.99, 1046.5, 0.22, 0.22, 0.16);
  }

  playBonusPickup(): void {
    this.playTone("sine", 783.99, 1174.66, 0.12, 0.2);
    this.playTone("sine", 1046.5, 1567.98, 0.16, 0.2, 0.09);
  }

  playLevelClear(): void {
    for (let i = 0; i < LEVEL_CLEAR_NOTES_HZ.length; i += 1) {
      const hz = LEVEL_CLEAR_NOTES_HZ[i] ?? 523.25;
      this.playTone(
        "square",
        hz,
        hz * 1.02,
        i === LEVEL_CLEAR_NOTES_HZ.length - 1 ? 0.34 : 0.11,
        0.2,
        i * 0.095,
      );
    }
  }

  playTimeWarning(): void {
    this.playTone("square", 880, 740, 0.075, 0.16);
  }

  playExtraLife(): void {
    for (let i = 0; i < EXTRA_LIFE_NOTES_HZ.length; i += 1) {
      const hz = EXTRA_LIFE_NOTES_HZ[i] ?? 659.25;
      this.playTone("triangle", hz, hz, 0.095, 0.22, i * 0.075);
    }
  }

  private attachVisibilityListener(): void {
    if (
      this.visibilityListenerAttached ||
      typeof document === "undefined" ||
      typeof document.addEventListener !== "function"
    ) {
      return;
    }
    document.addEventListener("visibilitychange", this.handleVisibilityChange);
    this.visibilityListenerAttached = true;
  }

  private detachVisibilityListener(): void {
    if (
      !this.visibilityListenerAttached ||
      typeof document === "undefined" ||
      typeof document.removeEventListener !== "function"
    ) {
      return;
    }
    document.removeEventListener("visibilitychange", this.handleVisibilityChange);
    this.visibilityListenerAttached = false;
  }

  private resumeLoops(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state === "closed") {
      return;
    }
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    this.nextStepTime = ctx.currentTime;
    this.stepTimer ??= setInterval(() => {
      this.pumpMusicScheduler();
    }, SCHEDULER_TICK_MS);
  }

  private pauseLoops(): void {
    if (this.stepTimer !== null) {
      clearInterval(this.stepTimer);
      this.stepTimer = null;
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) {
      return this.ctx;
    }
    let resolved: AudioContext | null = null;
    if (this.getSharedAudioContext) {
      resolved = this.getSharedAudioContext();
    } else if (typeof window !== "undefined") {
      const Ctor =
        (window as { AudioContext?: typeof AudioContext }).AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctor) {
        try {
          resolved = new Ctor();
          this.ownsContext = true;
        } catch {
          resolved = null;
        }
      }
    }
    if (!resolved) {
      return null;
    }
    this.ctx = resolved;
    this.musicBus = resolved.createGain();
    this.musicBus.gain.value = 0.16;
    this.musicBus.connect(resolved.destination);

    this.sfxBus = resolved.createGain();
    this.sfxBus.gain.value = 0.72;
    this.sfxBus.connect(resolved.destination);
    return resolved;
  }

  private pumpMusicScheduler(): void {
    if (!this.running || !this.ctx || !this.musicBus || this.ctx.state !== "running") {
      return;
    }
    const now = this.ctx.currentTime;
    // Recover cleanly after tab suspension or long stalls without bursting notes
    if (this.nextStepTime < now - STEP_INTERVAL_SEC) {
      this.nextStepTime = now;
    }
    const horizon = now + LOOKAHEAD_SEC;
    while (this.nextStepTime < horizon) {
      this.scheduleMusicStep(this.nextStepTime);
      this.nextStepTime += STEP_INTERVAL_SEC;
    }
  }

  private scheduleMusicStep(when: number): void {
    if (!this.ctx || !this.musicBus) {
      return;
    }
    const bassFreq = ARCADE_BASS_HZ[this.stepIndex % ARCADE_BASS_HZ.length] ?? 130.81;

    const bassOsc = this.ctx.createOscillator();
    const bassGain = this.ctx.createGain();
    bassOsc.type = "triangle";
    bassOsc.frequency.setValueAtTime(bassFreq, when);
    bassGain.gain.setValueAtTime(0.24, when);
    bassGain.gain.exponentialRampToValueAtTime(0.001, when + 0.14);
    bassOsc.connect(bassGain);
    bassGain.connect(this.musicBus);
    disconnectOnEnded(bassOsc, bassGain);
    bassOsc.start(when);
    bassOsc.stop(when + 0.145);

    const leadFreq = ARCADE_MELODY_HZ[this.stepIndex % ARCADE_MELODY_HZ.length] ?? null;
    if (leadFreq !== null && Math.floor(this.stepIndex / 16) % 2 === 0) {
      const leadOsc = this.ctx.createOscillator();
      const leadGain = this.ctx.createGain();
      leadOsc.type = "square";
      leadOsc.frequency.setValueAtTime(leadFreq, when);
      leadGain.gain.setValueAtTime(0.09, when);
      leadGain.gain.exponentialRampToValueAtTime(0.001, when + 0.13);
      leadOsc.connect(leadGain);
      leadGain.connect(this.musicBus);
      disconnectOnEnded(leadOsc, leadGain);
      leadOsc.start(when);
      leadOsc.stop(when + 0.14);
    }

    this.stepIndex = (this.stepIndex + 1) % 64;
  }

  private playTone(
    type: OscillatorType,
    startHz: number,
    endHz: number,
    durationSec: number,
    gainLevel: number,
    delaySec = 0,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus || ctx.state === "closed") {
      return;
    }
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
      return;
    }
    if (ctx.state !== "running") {
      return;
    }
    const safeDuration = Math.max(0.01, durationSec);
    const safeStartHz = Math.max(20, startHz);
    const safeEndHz = Math.max(20, endHz);
    const safeGain = Math.max(0.001, gainLevel);
    const startAt = ctx.currentTime + Math.max(0, delaySec);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(safeStartHz, startAt);
    if (safeEndHz !== safeStartHz) {
      osc.frequency.exponentialRampToValueAtTime(safeEndHz, startAt + safeDuration);
    }
    gain.gain.setValueAtTime(safeGain, startAt);
    gain.gain.exponentialRampToValueAtTime(0.001, startAt + safeDuration);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    disconnectOnEnded(osc, gain);
    osc.start(startAt);
    osc.stop(startAt + safeDuration + 0.01);
  }
}
