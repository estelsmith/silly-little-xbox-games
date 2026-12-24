import {
  WebAudioLookaheadScheduler,
  disconnectOnEnded,
  subscribeVisibilityChange,
} from "../../shared/audio.ts";

interface MusicBar {
  readonly bassHz: number;
  readonly pickupBassHz: number;
  readonly chordHz: readonly number[];
  readonly melodyHz: readonly (number | null)[];
}

// 76 BPM gentle eighth-note step (~395ms) across a 16-bar (~50s) warm F-major / D-minor acoustic loop
const MUSIC_STEP_MS = 395;
const MUSIC_STEPS_PER_BAR = 8;
const MUSIC_BUS_GAIN = 0.55;

const F_MAJ9: readonly number[] = [220.0, 261.63, 329.63, 392.0];
const D_MIN9: readonly number[] = [174.61, 220.0, 261.63, 329.63];
const BB_MAJ7: readonly number[] = [233.08, 293.66, 349.23, 440.0];
const C_69: readonly number[] = [261.63, 293.66, 329.63, 440.0];
const A_MIN7: readonly number[] = [220.0, 261.63, 329.63, 392.0];
const G_MIN9: readonly number[] = [196.0, 233.08, 293.66, 349.23];
const C_9SUS4: readonly number[] = [233.08, 261.63, 293.66, 349.23];

const BACKYARD_MUSIC_BARS: readonly MusicBar[] = [
  // Section A — Sunlit Backyard
  {
    bassHz: 87.31,
    pickupBassHz: 110.0,
    chordHz: F_MAJ9,
    melodyHz: [523.25, null, null, 587.33, null, 659.25, null, null],
  },
  {
    bassHz: 73.42,
    pickupBassHz: 87.31,
    chordHz: D_MIN9,
    melodyHz: [null, null, 523.25, null, 440.0, null, null, null],
  },
  {
    bassHz: 116.54,
    pickupBassHz: 98.0,
    chordHz: BB_MAJ7,
    melodyHz: [587.33, null, null, 523.25, null, 440.0, null, null],
  },
  {
    bassHz: 130.81,
    pickupBassHz: 98.0,
    chordHz: C_69,
    melodyHz: [null, null, 392.0, null, 440.0, null, 523.25, null],
  },
  {
    bassHz: 87.31,
    pickupBassHz: 110.0,
    chordHz: F_MAJ9,
    melodyHz: [698.46, null, null, 659.25, null, 587.33, null, null],
  },
  {
    bassHz: 110.0,
    pickupBassHz: 98.0,
    chordHz: A_MIN7,
    melodyHz: [null, null, 523.25, null, 440.0, null, null, null],
  },
  {
    bassHz: 98.0,
    pickupBassHz: 116.54,
    chordHz: G_MIN9,
    melodyHz: [587.33, null, 523.25, null, null, 440.0, null, null],
  },
  {
    bassHz: 130.81,
    pickupBassHz: 116.54,
    chordHz: C_9SUS4,
    melodyHz: [null, null, 392.0, null, null, null, 440.0, null],
  },
  // Section B — Cozy Subterranean Drift
  {
    bassHz: 73.42,
    pickupBassHz: 110.0,
    chordHz: D_MIN9,
    melodyHz: [null, 523.25, null, null, 659.25, null, 587.33, null],
  },
  {
    bassHz: 116.54,
    pickupBassHz: 87.31,
    chordHz: BB_MAJ7,
    melodyHz: [null, null, 523.25, null, null, 440.0, null, null],
  },
  {
    bassHz: 87.31,
    pickupBassHz: 130.81,
    chordHz: F_MAJ9,
    melodyHz: [698.46, null, null, 783.99, null, 659.25, null, null],
  },
  {
    bassHz: 130.81,
    pickupBassHz: 98.0,
    chordHz: C_69,
    melodyHz: [null, null, 587.33, null, 523.25, null, null, null],
  },
  {
    bassHz: 98.0,
    pickupBassHz: 116.54,
    chordHz: G_MIN9,
    melodyHz: [440.0, null, null, 523.25, null, 587.33, null, null],
  },
  {
    bassHz: 110.0,
    pickupBassHz: 98.0,
    chordHz: A_MIN7,
    melodyHz: [null, null, 659.25, null, 523.25, null, null, null],
  },
  {
    bassHz: 116.54,
    pickupBassHz: 98.0,
    chordHz: BB_MAJ7,
    melodyHz: [587.33, null, null, 523.25, null, null, 440.0, null],
  },
  {
    bassHz: 130.81,
    pickupBassHz: 87.31,
    chordHz: C_69,
    melodyHz: [null, null, 392.0, null, null, null, null, null],
  },
];

export class DigSoundPlayer {
  private sharedCtx: AudioContext | null = null;
  private ownedCtx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private jetpackSource: AudioBufferSourceNode | null = null;
  private jetpackFilter: BiquadFilterNode | null = null;
  private jetpackGain: GainNode | null = null;
  private jetpackActive = false;

  // Isolated soft music bus & low-pass depth filter
  private musicBus: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private readonly musicScheduler: WebAudioLookaheadScheduler;
  private musicDesired = false;
  private musicDepth = 0;
  private lastMusicCutoffHz = -1;

  private mutedByVisibility = typeof document !== "undefined" ? document.hidden : false;
  private resumePending = false;
  private disposed = false;
  private readonly unsubscribeVisibility: () => void;

  constructor(private readonly getSharedContext?: () => AudioContext | null) {
    this.musicScheduler = new WebAudioLookaheadScheduler({
      tickMs: 100,
      lookaheadSec: 0.15,
      stepDurationSec: MUSIC_STEP_MS / 1000,
      loopSteps: BACKYARD_MUSIC_BARS.length * MUSIC_STEPS_PER_BAR,
      canSchedule: () => this.musicDesired && !this.disposed && !this.mutedByVisibility,
      onStep: (ctx, stepTimeSec, step) => {
        this.playMusicStep(ctx, stepTimeSec, step);
      },
    });
    this.unsubscribeVisibility = subscribeVisibilityChange((hidden) => {
      this.mutedByVisibility = hidden;
      if (this.mutedByVisibility) {
        this.setJetpackLoop(false);
        this.pauseMusicTimer();
      } else if (this.musicDesired) {
        this.startMusicTimer();
      }
    });
  }

  private triggerResume(ctx: AudioContext): void {
    if (this.resumePending || ctx.state !== "suspended") {
      return;
    }
    this.resumePending = true;
    void ctx
      .resume()
      .then(() => {
        if (!this.disposed && !this.mutedByVisibility && this.musicDesired) {
          this.startMusicTimer();
          this.updateMusicFilterCutoff();
        }
      })
      .catch(() => {})
      .finally(() => {
        this.resumePending = false;
      });
  }

  private resolveContext(): AudioContext | null {
    if (this.disposed || this.mutedByVisibility) {
      return null;
    }

    if (!this.sharedCtx && !this.ownedCtx) {
      this.sharedCtx = this.getSharedContext?.() ?? null;
    }
    const existing = this.sharedCtx ?? this.ownedCtx;
    if (existing) {
      if (existing.state === "closed") {
        return null;
      }
      if (existing.state === "suspended") {
        this.triggerResume(existing);
      }
      return existing;
    }

    if (typeof AudioContext === "undefined") {
      return null;
    }
    try {
      this.ownedCtx = new AudioContext();
      if (this.ownedCtx.state === "closed") {
        return null;
      }
      if (this.ownedCtx.state === "suspended") {
        this.triggerResume(this.ownedCtx);
      }
      return this.ownedCtx;
    } catch {
      return null;
    }
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = Math.max(1, Math.floor(ctx.sampleRate * 0.6));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      channel[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  playDig(depth: number): void {
    const ctx = this.resolveContext();
    if (!ctx || ctx.state !== "running") return;
    const now = ctx.currentTime;

    // Crunchy soil noise burst
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(Math.max(240, 560 - depth * 10), now);
    filter.Q.setValueAtTime(1.1, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    disconnectOnEnded(src, [src, filter, gain]);
    src.start(now);
    src.stop(now + 0.15);

    // Low earthy thump
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.11);
    const oGain = ctx.createGain();
    oGain.gain.setValueAtTime(0.18, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(oGain);
    oGain.connect(ctx.destination);
    disconnectOnEnded(osc, [osc, oGain]);
    osc.start(now);
    osc.stop(now + 0.125);
  }

  playHardClink(): void {
    const ctx = this.resolveContext();
    if (!ctx || ctx.state !== "running") return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "square";
    osc.frequency.setValueAtTime(840, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.09);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(ctx.destination);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playLoot(value: number): void {
    const ctx = this.resolveContext();
    if (!ctx || ctx.state !== "running") return;
    const now = ctx.currentTime;
    const base = value >= 180 ? 660 : value >= 70 ? 540 : 440;
    const notes = [base, base * 1.25, base * 1.5];
    for (let i = 0; i < notes.length; i += 1) {
      const freq = notes[i];
      if (!freq) continue;
      const start = now + i * 0.055;
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.11, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      disconnectOnEnded(osc, [osc, gain]);
      osc.start(start);
      osc.stop(start + 0.19);
    }
  }

  playSellOrUpgrade(): void {
    const ctx = this.resolveContext();
    if (!ctx || ctx.state !== "running") return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    for (let i = 0; i < notes.length; i += 1) {
      const freq = notes[i];
      if (!freq) continue;
      const start = now + i * 0.05;
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, start);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.12, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      disconnectOnEnded(osc, [osc, gain]);
      osc.start(start);
      osc.stop(start + 0.17);
    }
  }

  playExplosion(): void {
    const ctx = this.resolveContext();
    if (!ctx || ctx.state !== "running") return;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(480, now);
    filter.frequency.exponentialRampToValueAtTime(60, now + 0.45);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    disconnectOnEnded(src, [src, filter, gain]);
    src.start(now);
    src.stop(now + 0.5);

    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.4);
    const oGain = ctx.createGain();
    oGain.gain.setValueAtTime(0.24, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(oGain);
    oGain.connect(ctx.destination);
    disconnectOnEnded(osc, [osc, oGain]);
    osc.start(now);
    osc.stop(now + 0.43);
  }

  playPipeZap(): void {
    const ctx = this.resolveContext();
    if (!ctx || ctx.state !== "running") return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.linearRampToValueAtTime(620, now + 0.08);
    osc.frequency.linearRampToValueAtTime(190, now + 0.24);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(gain);
    gain.connect(ctx.destination);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + 0.27);
  }

  playLampClick(): void {
    const ctx = this.resolveContext();
    if (!ctx || ctx.state !== "running") return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(720, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.05);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain);
    gain.connect(ctx.destination);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  playVictory(): void {
    const ctx = this.resolveContext();
    if (!ctx || ctx.state !== "running") return;
    const now = ctx.currentTime;
    const chord = [392.0, 493.88, 587.33, 783.99, 987.77];
    for (let i = 0; i < chord.length; i += 1) {
      const freq = chord[i];
      if (!freq) continue;
      const start = now + i * 0.08;
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, start);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.13, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      disconnectOnEnded(osc, [osc, gain]);
      osc.start(start);
      osc.stop(start + 0.47);
    }
  }

  setJetpackLoop(active: boolean): void {
    const shouldPlay = active && !this.disposed && !this.mutedByVisibility;
    if (shouldPlay === this.jetpackActive) {
      return;
    }
    this.jetpackActive = shouldPlay;

    if (!shouldPlay) {
      if (this.jetpackSource) {
        this.jetpackSource.onended = null;
        try {
          this.jetpackSource.stop();
        } catch {
          // Already stopped
        }
        this.jetpackSource.disconnect();
        this.jetpackSource = null;
      }
      if (this.jetpackFilter) {
        this.jetpackFilter.disconnect();
        this.jetpackFilter = null;
      }
      if (this.jetpackGain) {
        this.jetpackGain.disconnect();
        this.jetpackGain = null;
      }
      return;
    }

    const ctx = this.resolveContext();
    if (!ctx || ctx.state !== "running") {
      this.jetpackActive = false;
      return;
    }

    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(340, ctx.currentTime);
    filter.Q.setValueAtTime(1.4, ctx.currentTime);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.08, ctx.currentTime);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    disconnectOnEnded(src, [src, filter, gain]);
    src.start();
    this.jetpackSource = src;
    this.jetpackFilter = filter;
    this.jetpackGain = gain;
  }

  setMusicState(active: boolean, depth = 0): void {
    this.musicDepth = Math.max(0, depth);
    const shouldPlay = active && !this.disposed;
    if (shouldPlay !== this.musicDesired) {
      this.musicDesired = shouldPlay;
      if (shouldPlay && !this.mutedByVisibility) {
        this.startMusicTimer();
      } else {
        this.pauseMusicTimer();
      }
    } else if (shouldPlay && !this.mutedByVisibility && !this.musicScheduler.isRunning) {
      this.startMusicTimer();
    }
    this.updateMusicFilterCutoff();
  }

  private ensureMusicBus(ctx: AudioContext): BiquadFilterNode {
    if (this.musicFilter && this.musicBus) {
      return this.musicFilter;
    }
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(1950, ctx.currentTime);
    filter.Q.setValueAtTime(0.65, ctx.currentTime);

    const bus = ctx.createGain();
    bus.gain.setValueAtTime(MUSIC_BUS_GAIN, ctx.currentTime);

    filter.connect(bus);
    bus.connect(ctx.destination);
    this.musicFilter = filter;
    this.musicBus = bus;
    this.lastMusicCutoffHz = 1950;
    return filter;
  }

  private rampParam(
    ctx: AudioContext,
    param: AudioParam,
    target: number,
    durationSec: number,
  ): void {
    if (ctx.state !== "running") {
      return;
    }
    const now = ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(target, now + durationSec);
  }

  private updateMusicFilterCutoff(): void {
    const ctx = this.sharedCtx ?? this.ownedCtx;
    if (
      !this.musicDesired ||
      this.mutedByVisibility ||
      !ctx ||
      ctx.state !== "running" ||
      !this.musicFilter
    ) {
      return;
    }
    // Warm sunlit cutoff on the surface (1950 Hz) -> hushed cozy subterranean tone at depth (820 Hz)
    const depthFactor = Math.max(0, Math.min(1, this.musicDepth / 28));
    const targetHz = Math.round(1950 - depthFactor * 1130);
    if (Math.abs(targetHz - this.lastMusicCutoffHz) < 20) {
      return;
    }
    this.lastMusicCutoffHz = targetHz;
    this.rampParam(ctx, this.musicFilter.frequency, targetHz, 0.25);
  }

  private startMusicTimer(): void {
    if (this.musicScheduler.isRunning || this.disposed || this.mutedByVisibility) {
      return;
    }
    const ctx = this.resolveContext();
    if (!ctx || ctx.state !== "running") {
      return;
    }
    this.ensureMusicBus(ctx);
    if (this.musicBus) {
      this.rampParam(ctx, this.musicBus.gain, MUSIC_BUS_GAIN, 0.25);
    }
    this.musicScheduler.start(ctx, true);
  }

  private pauseMusicTimer(skipRamp = false): void {
    this.musicScheduler.stop();
    if (skipRamp) {
      return;
    }
    const ctx = this.sharedCtx ?? this.ownedCtx;
    if (ctx && ctx.state === "running" && this.musicBus) {
      this.rampParam(ctx, this.musicBus.gain, 0.0001, 0.18);
    }
  }

  private playMusicStep(ctx: AudioContext, stepTimeSec: number, step: number): void {
    const dest = this.ensureMusicBus(ctx);
    const barIdx = Math.floor(step / MUSIC_STEPS_PER_BAR);
    const beatStep = step % MUSIC_STEPS_PER_BAR;
    const bar = BACKYARD_MUSIC_BARS[barIdx];
    if (!bar) {
      return;
    }

    // 1. Warm Rhodes-like sine chord pad on beat 1 of each bar
    if (beatStep === 0) {
      for (let i = 0; i < bar.chordHz.length; i += 1) {
        const hz = bar.chordHz[i];
        if (!hz) continue;
        // Subtle gentle micro-detune per voice for lush organic warmth
        const detuneRatio = 1 + (i - 1.5) * 0.0008;
        this.scheduleSoftVoice(ctx, dest, "sine", hz * detuneRatio, stepTimeSec, 0.22, 2.95, 0.024);
      }
      // Deep warm sub-bass root on beat 1
      this.scheduleSoftVoice(ctx, dest, "sine", bar.bassHz, stepTimeSec, 0.07, 1.75, 0.055);
    } else if (beatStep === 6) {
      // Gentle bass pickup note leading smoothly into the next chord
      this.scheduleSoftVoice(ctx, dest, "sine", bar.pickupBassHz, stepTimeSec, 0.05, 0.72, 0.036);
    }

    // 2. Sparse soft kalimba / acoustic pluck melody
    const melodyHz = bar.melodyHz[beatStep];
    if (melodyHz) {
      this.scheduleSoftVoice(ctx, dest, "triangle", melodyHz, stepTimeSec, 0.018, 0.82, 0.034);
      // Very quiet airy harmonic shimmer an octave above
      this.scheduleSoftVoice(ctx, dest, "sine", melodyHz * 2, stepTimeSec, 0.02, 0.42, 0.007);
    }
  }

  private scheduleSoftVoice(
    ctx: AudioContext,
    dest: AudioNode,
    type: OscillatorType,
    hz: number,
    startTime: number,
    attackSec: number,
    releaseSec: number,
    peakGain: number,
  ): void {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(hz, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + attackSec);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + attackSec + releaseSec);

    osc.connect(gain);
    gain.connect(dest);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(startTime);
    osc.stop(startTime + attackSec + releaseSec + 0.02);
  }

  dispose(): void {
    this.disposed = true;
    this.musicDesired = false;
    this.pauseMusicTimer(true);
    this.setJetpackLoop(false);
    this.unsubscribeVisibility();
    if (this.musicFilter) {
      this.musicFilter.disconnect();
      this.musicFilter = null;
    }
    if (this.musicBus) {
      this.musicBus.disconnect();
      this.musicBus = null;
    }
    if (this.ownedCtx) {
      void this.ownedCtx.close().catch(() => {});
      this.ownedCtx = null;
    }
    this.sharedCtx = null;
    this.noiseBuffer = null;
  }
}
