import {
  WebAudioLookaheadScheduler,
  acquireAudioContext,
  disconnectOnEnded,
  subscribeVisibilityChange,
} from "../../../shared/audio.ts";
import { CRUISE_SPEED_MPH, MAX_SPEED_MPH, MIN_SPEED_MPH } from "../config.ts";

// Driving spy-action bass ostinato in E minor (classic Spy Hunter / Peter Gunn energy)
const SPY_BASS_HZ: readonly number[] = [
  82.41, 82.41, 92.5, 82.41, 98.0, 82.41, 110.0, 103.83, 82.41, 82.41, 92.5, 82.41, 123.47, 110.0,
  98.0, 92.5,
];

const SPY_LEAD_HZ: readonly (number | null)[] = [
  329.63,
  null,
  392.0,
  null,
  493.88,
  null,
  440.0,
  392.0,
  329.63,
  null,
  null,
  293.66,
  329.63,
  null,
  493.88,
  587.33,
];

const STEP_INTERVAL_MS = 145;

function cancelScheduledParam(param: AudioParam, now: number): void {
  const cancel = (param as { cancelScheduledValues?: (t: number) => AudioParam })
    .cancelScheduledValues;
  if (typeof cancel === "function") {
    cancel.call(param, now);
  }
}

/**
 * Self-contained procedural spy-action Web Audio engine for Highway Interceptor.
 * Separates musicBus and sfxBus (inspired by Riff & Reload) so driving basslines
 * never drown out twin MG bursts, ram impacts, explosions, or Weapons Van chimes.
 */
export class HighwayAudioEngine {
  private ctx: AudioContext | null = null;
  private ownsContext = false;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private readonly scheduler: WebAudioLookaheadScheduler;
  private running = false;
  private loopsActive = false;
  private currentSpeedMph = CRUISE_SPEED_MPH;
  private lastAppliedSpeedMph = -1;
  private unsubscribeVisibility: (() => void) | null = null;

  constructor(private readonly getSharedAudioContext?: () => AudioContext | null) {
    this.scheduler = new WebAudioLookaheadScheduler({
      tickMs: 40,
      lookaheadSec: 0.1,
      stepDurationSec: STEP_INTERVAL_MS / 1000,
      loopSteps: 64,
      canSchedule: () =>
        this.running &&
        this.loopsActive &&
        !this.isDocumentHidden() &&
        !!this.ctx &&
        !!this.musicBus &&
        this.ctx.state === "running",
      onStep: (_ctx, when, step) => {
        this.scheduleMusicStep(step, when);
      },
    });
  }

  get isRunning(): boolean {
    return this.running;
  }

  get musicStepIndex(): number {
    return this.scheduler.currentStepIndex;
  }

  resetSequence(): void {
    this.scheduler.reset();
    if (
      this.running &&
      this.loopsActive &&
      !this.isDocumentHidden() &&
      this.ctx &&
      this.ctx.state !== "closed"
    ) {
      this.scheduler.start(this.ctx, false);
    }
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
    if (!this.isDocumentHidden()) {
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
    this.resetSequence();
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

  setSpeedMph(speedMph: number): void {
    this.currentSpeedMph = speedMph;
    if (!this.ctx || this.ctx.state !== "running" || !this.engineOsc || !this.engineGain) {
      return;
    }
    if (Math.abs(speedMph - this.lastAppliedSpeedMph) < 0.25) {
      return;
    }
    this.lastAppliedSpeedMph = speedMph;
    const t = Math.max(
      0,
      Math.min(1, (speedMph - MIN_SPEED_MPH) / Math.max(1, MAX_SPEED_MPH - MIN_SPEED_MPH)),
    );
    const freq = 52 + t * 88;
    const gain = 0.04 + t * 0.045;
    const now = this.ctx.currentTime;
    cancelScheduledParam(this.engineOsc.frequency, now);
    cancelScheduledParam(this.engineGain.gain, now);
    this.engineOsc.frequency.setTargetAtTime(freq, now, 0.05);
    this.engineGain.gain.setTargetAtTime(gain, now, 0.05);
  }

  playMachineGun(): void {
    this.playTone({
      type: "square",
      startHz: 340 + Math.random() * 50,
      endHz: 110,
      durationSec: 0.055,
      gain: 0.14,
    });
  }

  playRocketLaunch(): void {
    this.playTone({
      type: "sawtooth",
      startHz: 240,
      endHz: 680,
      durationSec: 0.22,
      gain: 0.22,
    });
  }

  playSmokeDeploy(): void {
    this.playTone({
      type: "triangle",
      startHz: 460,
      endHz: 140,
      durationSec: 0.24,
      gain: 0.16,
    });
  }

  playOilDeploy(): void {
    this.playTone({
      type: "sine",
      startHz: 280,
      endHz: 95,
      durationSec: 0.18,
      gain: 0.18,
    });
  }

  playRamImpact(): void {
    this.playTone({
      type: "sawtooth",
      startHz: 155,
      endHz: 48,
      durationSec: 0.14,
      gain: 0.25,
    });
  }

  playExplosion(): void {
    this.playTone({
      type: "sawtooth",
      startHz: 120,
      endHz: 28,
      durationSec: 0.34,
      gain: 0.3,
    });
  }

  playSpinOut(): void {
    this.playTone({
      type: "triangle",
      startHz: 620,
      endHz: 220,
      durationSec: 0.26,
      gain: 0.18,
    });
  }

  playVanAlert(): void {
    this.playTone({
      type: "sine",
      startHz: 587.33,
      endHz: 880,
      durationSec: 0.18,
      gain: 0.2,
    });
  }

  playVanDock(): void {
    this.playTone({
      type: "triangle",
      startHz: 440,
      endHz: 880,
      durationSec: 0.28,
      gain: 0.24,
    });
  }

  playCivilianPenalty(): void {
    this.playTone({
      type: "sawtooth",
      startHz: 185,
      endHz: 110,
      durationSec: 0.24,
      gain: 0.22,
    });
  }

  playPlayerHit(): void {
    this.playTone({
      type: "square",
      startHz: 140,
      endHz: 42,
      durationSec: 0.22,
      gain: 0.26,
    });
  }

  playEnemyShot(): void {
    this.playTone({
      type: "sawtooth",
      startHz: 420,
      endHz: 160,
      durationSec: 0.14,
      gain: 0.16,
    });
  }

  private attachVisibilityListener(): void {
    if (this.unsubscribeVisibility) {
      return;
    }
    this.unsubscribeVisibility = subscribeVisibilityChange((hidden) => {
      if (!this.running) {
        return;
      }
      if (hidden) {
        this.pauseLoops();
      } else {
        this.resumeLoops();
      }
    });
  }

  private detachVisibilityListener(): void {
    this.unsubscribeVisibility?.();
    this.unsubscribeVisibility = null;
  }

  private isDocumentHidden(): boolean {
    return (
      typeof document !== "undefined" && (document.hidden || document.visibilityState === "hidden")
    );
  }

  private resumeLoops(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state === "closed" || this.isDocumentHidden()) {
      return;
    }
    this.loopsActive = true;
    if (ctx.state === "suspended") {
      void ctx
        .resume()
        .then(() => {
          if (
            this.running &&
            this.loopsActive &&
            !this.isDocumentHidden() &&
            this.ctx === ctx &&
            ctx.state === "running"
          ) {
            this.startEngineLoop(ctx);
            this.scheduler.pump();
          }
        })
        .catch(() => {});
    } else if (ctx.state === "running") {
      this.startEngineLoop(ctx);
    }
    this.scheduler.start(ctx, false);
  }

  private pauseLoops(): void {
    this.loopsActive = false;
    this.scheduler.stop();
    this.stopEngineLoop();
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) {
      return this.ctx;
    }
    const acquired = acquireAudioContext(this.getSharedAudioContext);
    if (!acquired) {
      return null;
    }
    const resolved = acquired.context;
    this.ownsContext = acquired.owned;
    this.ctx = resolved;
    this.musicBus = resolved.createGain();
    this.musicBus.gain.value = 0.22;
    this.musicBus.connect(resolved.destination);

    this.sfxBus = resolved.createGain();
    this.sfxBus.gain.value = 0.72;
    this.sfxBus.connect(resolved.destination);
    return resolved;
  }

  private startEngineLoop(ctx: AudioContext): void {
    if (this.engineOsc || !this.sfxBus) {
      return;
    }
    let osc: OscillatorNode | null = null;
    let gain: GainNode | null = null;
    try {
      osc = ctx.createOscillator();
      gain = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.value = 68;
      gain.gain.value = 0.05;
      osc.connect(gain);
      gain.connect(this.sfxBus);
      osc.start();
      this.engineOsc = osc;
      this.engineGain = gain;
      this.lastAppliedSpeedMph = -1;
      this.setSpeedMph(this.currentSpeedMph);
    } catch {
      osc?.disconnect();
      gain?.disconnect();
      this.engineOsc = null;
      this.engineGain = null;
      this.lastAppliedSpeedMph = -1;
    }
  }

  private stopEngineLoop(): void {
    this.lastAppliedSpeedMph = -1;
    if (this.engineOsc) {
      try {
        this.engineOsc.stop();
      } catch {
        // Ignore already stopped oscillator
      }
      this.engineOsc.disconnect();
      this.engineOsc = null;
    }
    if (this.engineGain) {
      this.engineGain.disconnect();
      this.engineGain = null;
    }
  }

  private scheduleMusicStep(step: number, when: number): void {
    if (
      !this.running ||
      !this.loopsActive ||
      this.isDocumentHidden() ||
      !this.ctx ||
      !this.musicBus ||
      this.ctx.state !== "running"
    ) {
      return;
    }
    if (!this.engineOsc) {
      this.startEngineLoop(this.ctx);
    }
    const bassFreq = SPY_BASS_HZ[step % SPY_BASS_HZ.length] ?? 82.41;

    // Punchy synth bass ostinato
    const bassOsc = this.ctx.createOscillator();
    const bassGain = this.ctx.createGain();
    bassOsc.type = "sawtooth";
    bassOsc.frequency.setValueAtTime(bassFreq, when);
    bassGain.gain.setValueAtTime(0.24, when);
    bassGain.gain.exponentialRampToValueAtTime(0.001, when + 0.13);
    bassOsc.connect(bassGain);
    bassGain.connect(this.musicBus);
    disconnectOnEnded(bassOsc, [bassOsc, bassGain]);
    bassOsc.start(when);
    bassOsc.stop(when + 0.135);

    // Spy-brass lead accent every second bar
    const leadFreq = SPY_LEAD_HZ[step % SPY_LEAD_HZ.length] ?? null;
    if (leadFreq !== null && Math.floor(step / 16) % 2 === 1) {
      const leadOsc = this.ctx.createOscillator();
      const leadGain = this.ctx.createGain();
      leadOsc.type = "triangle";
      leadOsc.frequency.setValueAtTime(leadFreq, when);
      leadGain.gain.setValueAtTime(0.14, when);
      leadGain.gain.exponentialRampToValueAtTime(0.001, when + 0.18);
      leadOsc.connect(leadGain);
      leadGain.connect(this.musicBus);
      disconnectOnEnded(leadOsc, [leadOsc, leadGain]);
      leadOsc.start(when);
      leadOsc.stop(when + 0.19);
    }
  }

  private playTone(options: {
    readonly type: OscillatorType;
    readonly startHz: number;
    readonly endHz: number;
    readonly durationSec: number;
    readonly gain: number;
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
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = options.type;
    osc.frequency.setValueAtTime(Math.max(20, options.startHz), now);
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(20, options.endHz),
      now + options.durationSec,
    );
    gain.gain.setValueAtTime(options.gain, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + options.durationSec);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + options.durationSec + 0.01);
  }
}
