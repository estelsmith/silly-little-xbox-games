import {
  acquireAudioContext,
  disconnectOnEnded,
  subscribeVisibilityChange,
  WebAudioLookaheadScheduler,
} from "../../shared/audio.ts";
import type { GameMode, SimEvent } from "./types.ts";

export type MecchaMusicMode = "off" | "prep" | "hunt" | "reveal";

const MASTER_GAIN_LEVEL = 0.56;

// Playful bouncy game-show marimba melody during Prep (C major / pentatonic sparkle)
const PREP_MELODY: readonly (number | null)[] = [
  523.25,
  null,
  659.25,
  null,
  783.99,
  659.25,
  880.0,
  null,
  783.99,
  null,
  659.25,
  587.33,
  523.25,
  null,
  392.0,
  null,
  587.33,
  null,
  659.25,
  null,
  783.99,
  null,
  1046.5,
  null,
  880.0,
  783.99,
  659.25,
  587.33,
  523.25,
  null,
  null,
  null,
];

const PREP_BASS: readonly (number | null)[] = [
  130.81,
  null,
  null,
  null,
  196.0,
  null,
  null,
  null,
  146.83,
  null,
  null,
  null,
  196.0,
  null,
  null,
  null,
  130.81,
  null,
  null,
  null,
  164.81,
  null,
  null,
  null,
  174.61,
  null,
  196.0,
  null,
  130.81,
  null,
  null,
  null,
];

// Sneaky tiptoe pizzicato bass during Hunt (A minor chromatic stealth)
const HUNT_PIZZ: readonly (number | null)[] = [
  110.0,
  null,
  130.81,
  null,
  146.83,
  null,
  138.59,
  null,
  110.0,
  null,
  null,
  164.81,
  146.83,
  null,
  130.81,
  null,
  98.0,
  null,
  110.0,
  null,
  130.81,
  null,
  123.47,
  null,
  110.0,
  null,
  164.81,
  null,
  146.83,
  130.81,
  110.0,
  null,
];

// Jazzy game-show Reveal chords (Fmaj7 -> G6 -> Cmaj9)
const REVEAL_CHORDS: readonly (readonly number[])[] = [
  [261.63, 329.63, 392.0, 493.88],
  [293.66, 349.23, 440.0, 523.25],
  [329.63, 392.0, 493.88, 587.33],
  [261.63, 329.63, 392.0, 523.25],
];

function rampParamSmooth(
  param: AudioParam,
  target: number,
  now: number,
  durationSec: number,
): void {
  if (typeof param.cancelScheduledValues === "function") {
    param.cancelScheduledValues(now);
  }
  const current = typeof param.value === "number" && Number.isFinite(param.value) ? param.value : 0;
  param.setValueAtTime(current, now);
  param.linearRampToValueAtTime(target, now + durationSec);
}

/**
 * Procedural Web Audio synthesizer & adaptive game-show music engine for Meccha Chameleon.
 * Reuses a shared AudioContext when provided (never closes it), gates all audio scheduling
 * and AudioParam ramps on `ctx.state === "running"`, and disconnects transient nodes on end.
 */
export class MecchaAudio {
  private ctx: AudioContext | null = null;
  private ownedContext = false;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private readonly getSharedContext: (() => AudioContext | null) | undefined;
  private readonly unsubscribeVisibility: () => void;
  private readonly scheduler: WebAudioLookaheadScheduler;

  private musicMode: MecchaMusicMode = "off";
  private phaseTimeRemaining = 60;
  private heartbeatIntensity = 0;
  private muted = false;
  private pageHidden = typeof document !== "undefined" ? document.hidden : false;
  private disposed = false;
  private lastSyncedGainMuted: boolean | null = null;

  constructor(getSharedContext?: () => AudioContext | null) {
    this.getSharedContext = getSharedContext;
    this.scheduler = new WebAudioLookaheadScheduler({
      tickMs: 45,
      lookaheadSec: 0.18,
      stepDurationSec: 0.175,
      loopSteps: 32,
      canSchedule: () =>
        this.musicMode !== "off" && !this.muted && !this.pageHidden && !this.disposed,
      onStep: (ctx, stepTime, stepIndex) => {
        this.scheduleMusicStep(ctx, stepTime, stepIndex);
      },
    });

    this.unsubscribeVisibility = subscribeVisibilityChange((hidden) => {
      this.pageHidden = hidden;
      if (hidden) {
        this.scheduler.stop();
        this.syncMasterGain();
      } else {
        this.syncMasterGain();
        if (
          this.musicMode !== "off" &&
          this.ctx &&
          this.ctx.state === "running" &&
          !this.muted &&
          !this.disposed
        ) {
          this.scheduler.start(this.ctx, false);
        }
      }
    });
  }

  getMusicMode(): MecchaMusicMode {
    return this.disposed ? "off" : this.musicMode;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    if (this.muted === muted) {
      return;
    }
    this.muted = muted;
    this.syncMasterGain();
    if (muted) {
      this.scheduler.stop();
    } else if (
      this.musicMode !== "off" &&
      this.ctx &&
      this.ctx.state === "running" &&
      !this.pageHidden &&
      !this.disposed
    ) {
      this.scheduler.start(this.ctx, false);
    }
  }

  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    if (ctx.state === "suspended") {
      void ctx
        .resume()
        .then(() => {
          if (this.disposed || this.ctx !== ctx || ctx.state !== "running") {
            return;
          }
          this.syncMasterGainIfNeeded();
          if (
            this.musicMode !== "off" &&
            !this.muted &&
            !this.pageHidden &&
            !this.scheduler.isRunning
          ) {
            this.scheduler.start(ctx, false);
          }
        })
        .catch(() => {});
    } else if (ctx.state === "running") {
      this.syncMasterGainIfNeeded();
      if (
        this.musicMode !== "off" &&
        !this.muted &&
        !this.pageHidden &&
        !this.scheduler.isRunning
      ) {
        this.scheduler.start(ctx, false);
      }
    }
  }

  updateMusic(mode: GameMode, phaseTimeRemaining: number, heartbeatIntensity: number): void {
    this.phaseTimeRemaining = Math.max(
      0,
      Number.isFinite(phaseTimeRemaining) ? phaseTimeRemaining : 0,
    );
    this.heartbeatIntensity = Math.max(
      0,
      Math.min(1, Number.isFinite(heartbeatIntensity) ? heartbeatIntensity : 0),
    );

    if (mode === "prep") {
      this.musicMode = "prep";
    } else if (mode === "hunt") {
      this.musicMode = "hunt";
    } else if (mode === "reveal") {
      this.musicMode = "reveal";
    } else {
      this.musicMode = "off";
    }

    if (this.musicMode === "off" || this.muted || this.pageHidden || this.disposed) {
      this.scheduler.stop();
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== "running") {
      this.scheduler.stop();
      return;
    }
    this.syncMasterGainIfNeeded();
    if (!this.scheduler.isRunning) {
      this.scheduler.start(ctx, false);
    }
  }

  handleEvents(events: readonly SimEvent[]): void {
    for (const event of events) {
      this.handleEvent(event);
    }
  }

  handleEvent(event: SimEvent): void {
    switch (event.type) {
      case "ui-move":
        this.playUiMove();
        break;
      case "ui-confirm":
        this.playUiConfirm();
        break;
      case "ui-back":
        this.playUiBack();
        break;
      case "eyedropper-sample":
        this.playEyedropper();
        break;
      case "paint-stroke":
        this.playBrushStroke();
        break;
      case "paint-fill":
        this.playPaintFill();
        break;
      case "pose-changed":
        this.playPoseSwitch();
        break;
      case "wall-stick":
        this.playWallStick(event.stuck);
        break;
      case "whistle-taunt":
        this.playWhistleTaunt();
        break;
      case "taunt-survived":
      case "close-call":
        this.playUiConfirm();
        break;
      case "shotgun-fired":
        this.playShotgunFire();
        break;
      case "shot-miss":
        this.playShotMiss();
        break;
      case "chameleon-spotted":
        this.playChameleonSpotted();
        break;
      case "sonar-ping":
        this.playSonarPing();
        break;
      case "buried-warning":
        this.playBuriedBuzz();
        break;
      case "round-reveal":
        this.playRevealFanfare(event.breakdown.won);
        break;
      case "phase-changed":
        break;
    }
  }

  // ============================================================================
  // Procedural SFX Library
  // ============================================================================

  playUiMove(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 480, 580, 0.045, 0.09, "triangle", 0);
  }

  playUiConfirm(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 523.25, 659.25, 0.075, 0.13, "sine", 0);
    this.scheduleTone(ctx, 783.99, 880, 0.12, 0.12, "sine", 0.055);
  }

  playUiBack(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 460, 330, 0.085, 0.11, "sine", 0);
  }

  playEyedropper(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    // Tactile suction pop + crystalline ding
    this.scheduleTone(ctx, 320, 960, 0.07, 0.15, "sine", 0);
    this.scheduleTone(ctx, 1180, 1480, 0.09, 0.11, "triangle", 0.055);
  }

  playBrushStroke(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
      filterType: "bandpass",
      freqStart: 1400,
      freqEnd: 2400,
      q: 2.2,
      peak: 0.14,
      dur: 0.085,
    });
    this.scheduleTone(ctx, 380, 490, 0.055, 0.06, "sine", 0);
  }

  playPaintFill(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Juicy paint splash + bubbly pitch rise
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
      filterType: "bandpass",
      freqStart: 1900,
      freqEnd: 620,
      q: 2.0,
      peak: 0.22,
      dur: 0.18,
    });
    this.scheduleTone(ctx, 260, 640, 0.12, 0.13, "sine", 0.02);
    this.scheduleTone(ctx, 520, 820, 0.1, 0.1, "triangle", 0.08);
  }

  playPoseSwitch(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    // Springy mannequin stretch/boing
    this.scheduleTone(ctx, 220, 560, 0.11, 0.14, "triangle", 0);
    this.scheduleTone(ctx, 540, 410, 0.08, 0.09, "sine", 0.075);
  }

  playWallStick(stuck: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (stuck) {
      // Suction-cup splat!
      this.scheduleTone(ctx, 180, 620, 0.09, 0.17, "sine", 0);
      this.scheduleTone(ctx, 640, 290, 0.06, 0.11, "triangle", 0.06);
    } else {
      // Pop-off release
      this.scheduleTone(ctx, 420, 190, 0.09, 0.14, "sine", 0);
    }
  }

  playWhistleTaunt(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    // Jaunty rising-and-dipping slide whistle
    this.scheduleTone(ctx, 740, 1520, 0.16, 0.15, "sine", 0);
    this.scheduleTone(ctx, 1520, 1180, 0.11, 0.13, "sine", 0.16);
    this.scheduleTone(ctx, 1180, 1760, 0.16, 0.14, "sine", 0.27);
  }

  playShotgunFire(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Punchy paint-cannon boom + rainbow sparkle tail
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
      filterType: "lowpass",
      freqStart: 2400,
      freqEnd: 260,
      q: 1.1,
      peak: 0.34,
      dur: 0.24,
    });
    this.scheduleTone(ctx, 195, 58, 0.2, 0.24, "sawtooth", 0);
    this.scheduleTone(ctx, 980, 1560, 0.14, 0.09, "triangle", 0.04);
  }

  playShotMiss(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Wet paint splat + comedic downward sad-honk
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now + 0.03, {
      filterType: "bandpass",
      freqStart: 1200,
      freqEnd: 420,
      q: 2.5,
      peak: 0.18,
      dur: 0.15,
    });
    this.scheduleTone(ctx, 340, 210, 0.16, 0.12, "triangle", 0.08);
  }

  playChameleonSpotted(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    // Bright party-horn gotcha chime!
    this.scheduleTone(ctx, 523.25, 783.99, 0.1, 0.17, "triangle", 0);
    this.scheduleTone(ctx, 783.99, 1046.5, 0.14, 0.17, "sine", 0.08);
    this.scheduleTone(ctx, 1046.5, 1318.5, 0.22, 0.16, "sine", 0.17);
  }

  playSonarPing(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 1320, 1320, 0.28, 0.14, "sine", 0);
    this.scheduleTone(ctx, 1760, 1760, 0.22, 0.09, "sine", 0.14);
  }

  playBuriedBuzz(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 170, 145, 0.11, 0.14, "sawtooth", 0);
    this.scheduleTone(ctx, 150, 125, 0.12, 0.13, "sawtooth", 0.12);
  }

  playRevealFanfare(won: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (won) {
      this.scheduleTone(ctx, 523.25, 523.25, 0.12, 0.16, "triangle", 0);
      this.scheduleTone(ctx, 659.25, 659.25, 0.12, 0.16, "triangle", 0.1);
      this.scheduleTone(ctx, 783.99, 783.99, 0.14, 0.16, "triangle", 0.2);
      this.scheduleTone(ctx, 1046.5, 1046.5, 0.34, 0.18, "sine", 0.31);
    } else {
      this.scheduleTone(ctx, 440, 392, 0.16, 0.15, "triangle", 0);
      this.scheduleTone(ctx, 370, 330, 0.18, 0.15, "triangle", 0.15);
      this.scheduleTone(ctx, 311.13, 246.94, 0.32, 0.16, "sine", 0.32);
    }
  }

  // ============================================================================
  // Adaptive Lookahead Music Scheduler
  // ============================================================================

  private scheduleMusicStep(ctx: AudioContext, stepTime: number, stepIndex: number): void {
    if (!this.masterGain || ctx.state !== "running") {
      return;
    }
    this.syncMasterGainIfNeeded();

    if (this.musicMode === "off") {
      return;
    }

    if (this.musicMode === "prep") {
      const lead = PREP_MELODY[stepIndex % PREP_MELODY.length];
      if (lead) {
        this.scheduleMusicNote(ctx, lead, stepTime, 0.13, 0.065, "triangle");
      }
      const bass = PREP_BASS[stepIndex % PREP_BASS.length];
      if (bass) {
        this.scheduleMusicNote(ctx, bass, stepTime, 0.26, 0.085, "sine");
      }
      if (this.phaseTimeRemaining <= 10 && stepIndex % 4 === 0) {
        this.scheduleMusicNote(ctx, 1046.5, stepTime, 0.05, 0.05, "sine");
      }
      return;
    }

    if (this.musicMode === "hunt") {
      const pizz = HUNT_PIZZ[stepIndex % HUNT_PIZZ.length];
      if (pizz) {
        this.scheduleMusicNote(ctx, pizz, stepTime, 0.12, 0.08, "triangle");
      }
      // Subtle low heartbeat thump scaled by proximity to AI Seeker
      if (this.heartbeatIntensity > 0.08) {
        const beatMod = this.heartbeatIntensity > 0.65 ? 4 : 8;
        if (stepIndex % beatMod === 0) {
          const vol = 0.06 + this.heartbeatIntensity * 0.16;
          this.scheduleMusicNote(ctx, 64, stepTime, 0.11, vol, "sine");
          this.scheduleMusicNote(ctx, 54, stepTime + 0.11, 0.09, vol * 0.72, "sine");
        }
      }
      if (this.phaseTimeRemaining <= 10 && stepIndex % 2 === 0) {
        this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), stepTime, {
          filterType: "highpass",
          freqStart: 4200,
          freqEnd: 5400,
          q: 1.8,
          peak: 0.04,
          dur: 0.035,
        });
      }
      return;
    }

    // Reveal jazzy game-show chords
    if (stepIndex % 8 === 0) {
      const chord = REVEAL_CHORDS[Math.floor(stepIndex / 8) % REVEAL_CHORDS.length];
      if (chord) {
        for (const freq of chord) {
          this.scheduleMusicNote(ctx, freq, stepTime, 0.9, 0.036, "triangle");
        }
      }
    }
  }

  private scheduleMusicNote(
    ctx: AudioContext,
    freq: number,
    startTime: number,
    durationSec: number,
    volume: number,
    type: OscillatorType,
  ): void {
    if (!this.masterGain) {
      return;
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.016);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);
    osc.connect(gain);
    gain.connect(this.masterGain);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.02);
  }

  // ============================================================================
  // Context & Node Management
  // ============================================================================

  private syncMasterGain(): void {
    if (!this.ctx || !this.masterGain || this.ctx.state !== "running") {
      return;
    }
    const effectivelyMuted = this.muted || this.pageHidden;
    const target = effectivelyMuted ? 0.0001 : MASTER_GAIN_LEVEL;
    rampParamSmooth(this.masterGain.gain, target, this.ctx.currentTime, 0.03);
    this.lastSyncedGainMuted = effectivelyMuted;
  }

  private syncMasterGainIfNeeded(): void {
    const effectivelyMuted = this.muted || this.pageHidden;
    if (effectivelyMuted !== this.lastSyncedGainMuted) {
      this.syncMasterGain();
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.disposed) {
      return null;
    }
    if (this.ctx) {
      return this.ctx;
    }
    const acquired = acquireAudioContext(this.getSharedContext);
    if (!acquired) {
      return null;
    }
    this.ctx = acquired.context;
    this.ownedContext = acquired.owned;
    this.masterGain = this.ctx.createGain();
    const effectivelyMuted = this.muted || this.pageHidden;
    this.masterGain.gain.setValueAtTime(
      effectivelyMuted ? 0.0001 : MASTER_GAIN_LEVEL,
      this.ctx.currentTime,
    );
    this.lastSyncedGainMuted = this.ctx.state === "running" ? effectivelyMuted : null;
    this.masterGain.connect(this.ctx.destination);
    return this.ctx;
  }

  private getRunningContext(): AudioContext | null {
    if (this.muted || this.pageHidden || this.disposed) {
      return null;
    }
    const ctx = this.ensureContext();
    if (!ctx) {
      return null;
    }
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
      return null;
    }
    if (ctx.state !== "running") {
      return null;
    }
    this.syncMasterGainIfNeeded();
    return ctx;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
    if (this.noiseBuffer) {
      return this.noiseBuffer;
    }
    if (typeof ctx.createBuffer !== "function") {
      return null;
    }
    const sampleRate = ctx.sampleRate || 44100;
    const length = Math.floor(sampleRate * 0.4);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 0x3a91c25b;
    for (let i = 0; i < length; i += 1) {
      seed = (seed * 1664525 + 1013904223) | 0;
      data[i] = (seed >>> 16) / 32768 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private scheduleTone(
    ctx: AudioContext,
    startFreq: number,
    endFreq: number,
    durationSec: number,
    volume: number,
    type: OscillatorType,
    delaySec: number,
  ): void {
    if (!this.masterGain) {
      return;
    }
    const t = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, t);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), t + durationSec);
    }
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(
      Math.max(0.0002, volume),
      t + Math.min(0.015, durationSec * 0.25),
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, t + durationSec);
    osc.connect(gain);
    gain.connect(this.masterGain);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(t);
    osc.stop(t + durationSec + 0.015);
  }

  private scheduleNoiseBurst(
    ctx: AudioContext,
    buffer: AudioBuffer | null,
    startTime: number,
    opts: {
      readonly filterType: BiquadFilterType;
      readonly freqStart: number;
      readonly freqEnd: number;
      readonly q: number;
      readonly peak: number;
      readonly dur: number;
    },
  ): void {
    if (!buffer || !this.masterGain) {
      return;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = opts.filterType;
    filter.Q.setValueAtTime(opts.q, startTime);
    filter.frequency.setValueAtTime(opts.freqStart, startTime);
    if (opts.freqEnd !== opts.freqStart) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(20, opts.freqEnd),
        startTime + opts.dur,
      );
    }
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(opts.peak, startTime + Math.min(0.012, opts.dur * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + opts.dur);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    disconnectOnEnded(noise, [noise, filter, gain]);
    noise.start(startTime);
    noise.stop(startTime + opts.dur + 0.02);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.musicMode = "off";
    this.scheduler.stop();
    this.scheduler.reset();
    this.unsubscribeVisibility();

    if (this.masterGain) {
      this.masterGain.disconnect();
      this.masterGain = null;
    }
    this.noiseBuffer = null;

    if (this.ctx) {
      if (this.ownedContext) {
        void this.ctx.close().catch(() => {});
      }
      this.ctx = null;
      this.ownedContext = false;
    }
  }
}
