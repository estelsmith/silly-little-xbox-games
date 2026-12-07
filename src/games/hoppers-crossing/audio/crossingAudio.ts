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

const STEP_INTERVAL_MS = 165;

function disconnectOnEnded(source: AudioScheduledSourceNode, nodes: readonly AudioNode[]): void {
  source.onended = (): void => {
    source.onended = null;
    for (const node of nodes) {
      node.disconnect();
    }
  };
}

/**
 * Self-contained procedural arcade Web Audio engine for Hopper's Crossing.
 * Separates musicBus and sfxBus so upbeat chiptune grooves never drown out
 * ribbit hops, water splashes, traffic splats, or home bay fanfares.
 */
export class CrossingAudioEngine {
  private ctx: AudioContext | null = null;
  private ownsContext = false;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private stepTimer: ReturnType<typeof setInterval> | null = null;
  private stepIndex = 0;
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
    this.playTone({
      type: "triangle",
      startHz: 240,
      endHz: 540,
      durationSec: 0.085,
      gain: 0.2,
    });
  }

  playSplash(): void {
    this.playTone({
      type: "sine",
      startHz: 420,
      endHz: 105,
      durationSec: 0.26,
      gain: 0.24,
    });
    this.playTone({
      type: "triangle",
      startHz: 260,
      endHz: 70,
      durationSec: 0.3,
      gain: 0.16,
      delaySec: 0.05,
    });
  }

  playSplat(): void {
    this.playTone({
      type: "sawtooth",
      startHz: 185,
      endHz: 46,
      durationSec: 0.28,
      gain: 0.28,
    });
    this.playTone({
      type: "square",
      startHz: 120,
      endHz: 38,
      durationSec: 0.22,
      gain: 0.18,
      delaySec: 0.04,
    });
  }

  playBayScored(): void {
    this.playTone({
      type: "square",
      startHz: 523.25,
      endHz: 523.25,
      durationSec: 0.09,
      gain: 0.18,
    });
    this.playTone({
      type: "square",
      startHz: 659.25,
      endHz: 659.25,
      durationSec: 0.09,
      gain: 0.18,
      delaySec: 0.08,
    });
    this.playTone({
      type: "triangle",
      startHz: 783.99,
      endHz: 1046.5,
      durationSec: 0.22,
      gain: 0.22,
      delaySec: 0.16,
    });
  }

  playBonusPickup(): void {
    this.playTone({
      type: "sine",
      startHz: 783.99,
      endHz: 1174.66,
      durationSec: 0.12,
      gain: 0.2,
    });
    this.playTone({
      type: "sine",
      startHz: 1046.5,
      endHz: 1567.98,
      durationSec: 0.16,
      gain: 0.2,
      delaySec: 0.09,
    });
  }

  playLevelClear(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    for (let i = 0; i < notes.length; i += 1) {
      const hz = notes[i] ?? 523.25;
      this.playTone({
        type: "square",
        startHz: hz,
        endHz: hz * 1.02,
        durationSec: i === notes.length - 1 ? 0.34 : 0.11,
        gain: 0.2,
        delaySec: i * 0.095,
      });
    }
  }

  playTimeWarning(): void {
    this.playTone({
      type: "square",
      startHz: 880,
      endHz: 740,
      durationSec: 0.075,
      gain: 0.16,
    });
  }

  playExtraLife(): void {
    const notes = [659.25, 783.99, 1318.51, 1046.5, 1174.66, 1567.98];
    for (let i = 0; i < notes.length; i += 1) {
      const hz = notes[i] ?? 659.25;
      this.playTone({
        type: "triangle",
        startHz: hz,
        endHz: hz,
        durationSec: 0.095,
        gain: 0.22,
        delaySec: i * 0.075,
      });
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
    this.stepTimer ??= setInterval(() => {
      this.playMusicStep();
    }, STEP_INTERVAL_MS);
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

  private playMusicStep(): void {
    if (!this.running || !this.ctx || !this.musicBus || this.ctx.state !== "running") {
      return;
    }
    const now = this.ctx.currentTime;
    const bassFreq = ARCADE_BASS_HZ[this.stepIndex % ARCADE_BASS_HZ.length] ?? 130.81;

    const bassOsc = this.ctx.createOscillator();
    const bassGain = this.ctx.createGain();
    bassOsc.type = "triangle";
    bassOsc.frequency.setValueAtTime(bassFreq, now);
    bassGain.gain.setValueAtTime(0.24, now);
    bassGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    bassOsc.connect(bassGain);
    bassGain.connect(this.musicBus);
    disconnectOnEnded(bassOsc, [bassOsc, bassGain]);
    bassOsc.start(now);
    bassOsc.stop(now + 0.145);

    const leadFreq = ARCADE_MELODY_HZ[this.stepIndex % ARCADE_MELODY_HZ.length] ?? null;
    if (leadFreq !== null && Math.floor(this.stepIndex / 16) % 2 === 0) {
      const leadOsc = this.ctx.createOscillator();
      const leadGain = this.ctx.createGain();
      leadOsc.type = "square";
      leadOsc.frequency.setValueAtTime(leadFreq, now);
      leadGain.gain.setValueAtTime(0.09, now);
      leadGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      leadOsc.connect(leadGain);
      leadGain.connect(this.musicBus);
      disconnectOnEnded(leadOsc, [leadOsc, leadGain]);
      leadOsc.start(now);
      leadOsc.stop(now + 0.14);
    }

    this.stepIndex = (this.stepIndex + 1) % 64;
  }

  private playTone(options: {
    readonly type: OscillatorType;
    readonly startHz: number;
    readonly endHz: number;
    readonly durationSec: number;
    readonly gain: number;
    readonly delaySec?: number;
  }): void {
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
    const startAt = ctx.currentTime + (options.delaySec ?? 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = options.type;
    osc.frequency.setValueAtTime(Math.max(20, options.startHz), startAt);
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(20, options.endHz),
      startAt + options.durationSec,
    );
    gain.gain.setValueAtTime(options.gain, startAt);
    gain.gain.exponentialRampToValueAtTime(0.001, startAt + options.durationSec);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(startAt);
    osc.stop(startAt + options.durationSec + 0.01);
  }
}
