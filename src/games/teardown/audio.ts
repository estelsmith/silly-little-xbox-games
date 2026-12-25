import {
  acquireAudioContext,
  disconnectOnEnded,
  subscribeVisibilityChange,
  WebAudioLookaheadScheduler,
} from "../../shared/audio.ts";
import { VoxelMaterial, type GameMode, type HeistPhase, type SimEvent } from "./types.ts";

export type TeardownMusicMode = "off" | "planning" | "alarm";

export interface ContinuousAudioState {
  readonly blowtorch: boolean;
  readonly extinguisher: boolean;
  readonly inVehicle: boolean;
  readonly vehicleSpeedRatio: number; // 0..1
  readonly paused: boolean;
}

const MASTER_GAIN_LEVEL = 0.56;
// 132 BPM driving heist 16th-note grid: 60 / 132 / 4 ≈ 0.1136s
const HEIST_STEP_SEC = 60 / 132 / 4;

// Calm Nordic D-minor planning chord tones
const PLANNING_CHORDS: readonly (readonly number[])[] = [
  [146.83, 220.0, 261.63, 329.63], // Dm9
  [130.81, 196.0, 246.94, 293.66], // Cmaj9
  [116.54, 174.61, 220.0, 261.63], // Bbmaj7
  [110.0, 164.81, 196.0, 261.63], // Am7
];

// Driving 132 BPM heist synth-bassline (D minor)
const ALARM_BASS: readonly (number | null)[] = [
  73.42,
  null,
  73.42,
  null,
  87.31,
  null,
  82.41,
  null,
  73.42,
  null,
  110.0,
  null,
  98.0,
  null,
  87.31,
  82.41,
  65.41,
  null,
  65.41,
  null,
  73.42,
  null,
  87.31,
  null,
  82.41,
  null,
  73.42,
  null,
  65.41,
  null,
  55.0,
  null,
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
  const safeTarget = Number.isFinite(target) ? target : 0.0001;
  param.setValueAtTime(current, now);
  param.linearRampToValueAtTime(safeTarget, now + durationSec);
}

/**
 * Procedural Web Audio synthesizer, continuous tool/engine loops, and two-phase heist music
 * for Teardown. Reuses a shared AudioContext when provided (never closes it), gates all
 * audio/AudioParam mutations on `ctx.state === "running"`, and disconnects transient nodes.
 */
export class TeardownAudio {
  private ctx: AudioContext | null = null;
  private ownedContext = false;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Lazy continuous sound nodes (initialized only while ctx.state === "running")
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private hissSource: AudioBufferSourceNode | null = null;
  private hissFilter: BiquadFilterNode | null = null;
  private hissGain: GainNode | null = null;

  private readonly getSharedContext: (() => AudioContext | null) | undefined;
  private readonly unsubscribeVisibility: () => void;
  private readonly scheduler: WebAudioLookaheadScheduler;

  private musicMode: TeardownMusicMode = "off";
  private alarmTimeRemaining = 60;
  private muted = false;
  private pageHidden = typeof document !== "undefined" ? document.hidden : false;
  private disposed = false;
  private lastSyncedGainMuted: boolean | null = null;
  private continuousSilenced = true;
  private lastEngineFreq = 52;
  private lastEngineGain = 0.0001;
  private lastHissFreq = 2400;
  private lastHissGain = 0.0001;

  constructor(getSharedContext?: () => AudioContext | null) {
    this.getSharedContext = getSharedContext;
    this.scheduler = new WebAudioLookaheadScheduler({
      tickMs: 40,
      lookaheadSec: 0.16,
      stepDurationSec: HEIST_STEP_SEC,
      loopSteps: 64,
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
        this.silenceContinuousNodes();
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

  getMusicMode(): TeardownMusicMode {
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
      this.silenceContinuousNodes();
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

  updateMusic(
    mode: GameMode,
    phase: HeistPhase,
    alarmTimeRemaining: number,
    isPaused: boolean,
  ): void {
    this.alarmTimeRemaining = Math.max(
      0,
      Number.isFinite(alarmTimeRemaining) ? alarmTimeRemaining : 0,
    );

    if (mode !== "playing" || isPaused) {
      this.musicMode = "off";
    } else if (phase === "alarm") {
      this.musicMode = "alarm";
    } else {
      this.musicMode = "planning";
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

  updateContinuous(state: ContinuousAudioState): void {
    if (this.disposed || this.muted || this.pageHidden || state.paused) {
      this.silenceContinuousNodes();
      return;
    }
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") {
      return;
    }
    this.syncMasterGainIfNeeded();

    const wantEngine = state.inVehicle;
    const wantHiss = state.blowtorch || state.extinguisher;
    if (wantEngine && !this.engineOsc) {
      this.ensureEngineNode(ctx);
    }
    if (wantHiss && !this.hissSource) {
      this.ensureHissNode(ctx);
    }

    const now = ctx.currentTime;
    let anyActive = false;

    if (this.engineOsc && this.engineGain) {
      const ratio = Number.isFinite(state.vehicleSpeedRatio)
        ? Math.max(0, Math.min(1, state.vehicleSpeedRatio))
        : 0;
      const targetFreq = wantEngine ? 52 + ratio * 95 : 52;
      const targetGain = wantEngine ? 0.065 + ratio * 0.055 : 0.0001;
      if (Math.abs(targetFreq - this.lastEngineFreq) > 1e-4) {
        rampParamSmooth(this.engineOsc.frequency, targetFreq, now, 0.06);
        this.lastEngineFreq = targetFreq;
      }
      if (Math.abs(targetGain - this.lastEngineGain) > 1e-4) {
        rampParamSmooth(this.engineGain.gain, targetGain, now, 0.06);
        this.lastEngineGain = targetGain;
      }
      if (wantEngine) {
        anyActive = true;
      }
    }

    if (this.hissFilter && this.hissGain) {
      const targetFreq = state.blowtorch ? 3200 : 1200;
      const targetGain = wantHiss ? (state.blowtorch ? 0.14 : 0.11) : 0.0001;
      if (wantHiss && Math.abs(targetFreq - this.lastHissFreq) > 1e-4) {
        rampParamSmooth(this.hissFilter.frequency, targetFreq, now, 0.05);
        this.lastHissFreq = targetFreq;
      }
      if (Math.abs(targetGain - this.lastHissGain) > 1e-4) {
        rampParamSmooth(this.hissGain.gain, targetGain, now, 0.05);
        this.lastHissGain = targetGain;
      }
      if (wantHiss) {
        anyActive = true;
      }
    }

    this.continuousSilenced = !anyActive;
  }

  handleEvents(events: readonly SimEvent[]): void {
    for (const event of events) {
      this.handleEvent(event);
    }
  }

  handleEvent(event: SimEvent): void {
    switch (event.type) {
      case "voxel-break":
        this.playVoxelBreak(event.material, event.count);
        break;
      case "explosion":
        this.playExplosion(event.strength);
        break;
      case "tool-use":
        if (event.tool === "sledgehammer") {
          this.playSledgeSwing();
        } else if (event.tool === "shotgun") {
          this.playShotgun();
        } else if (event.tool === "spray-can") {
          this.playSpray();
        } else if (event.tool === "pipe-bomb") {
          this.playBombThrow();
        }
        break;
      case "plank-placed":
        this.playPlankSnap();
        break;
      case "spray-painted":
        break;
      case "target-collected":
        this.playTargetGrab();
        break;
      case "alarm-triggered":
        this.playAlarmKlaxon();
        break;
      case "vehicle-ram":
        this.playVehicleRam(event.intensity);
        break;
      case "vehicle-enter":
      case "vehicle-exit":
        this.playUiClick();
        break;
      case "fire-extinguished":
        this.playFireExtinguish();
        break;
      case "mission-victory":
        this.playVictory();
        break;
      case "mission-failed":
        this.playFail();
        break;
    }
  }

  // ============================================================================
  // Procedural SFX Library
  // ============================================================================

  playUiMove(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 440, 520, 0.04, 0.09, "triangle", 0);
  }

  playUiClick(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 560, 740, 0.06, 0.12, "sine", 0);
  }

  playSledgeSwing(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
      filterType: "bandpass",
      freqStart: 620,
      freqEnd: 240,
      q: 1.4,
      peak: 0.16,
      dur: 0.12,
    });
    this.scheduleTone(ctx, 180, 78, 0.11, 0.16, "triangle", 0);
  }

  playBombThrow(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
      filterType: "bandpass",
      freqStart: 950,
      freqEnd: 380,
      q: 1.2,
      peak: 0.12,
      dur: 0.1,
    });
    this.scheduleTone(ctx, 260, 145, 0.085, 0.1, "triangle", 0);
  }

  playShotgun(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
      filterType: "lowpass",
      freqStart: 3200,
      freqEnd: 280,
      q: 0.9,
      peak: 0.38,
      dur: 0.28,
    });
    this.scheduleTone(ctx, 165, 42, 0.22, 0.28, "sawtooth", 0);
  }

  playPlankSnap(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    // Pneumatic nailgun pop + wooden knock
    this.scheduleTone(ctx, 420, 170, 0.075, 0.16, "square", 0);
    this.scheduleTone(ctx, 260, 110, 0.09, 0.14, "triangle", 0.045);
  }

  playSpray(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
      filterType: "highpass",
      freqStart: 2800,
      freqEnd: 4600,
      q: 1.5,
      peak: 0.11,
      dur: 0.085,
    });
  }

  playVoxelBreak(material: VoxelMaterial, count = 1): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const gainScale = Math.min(1.4, 0.75 + Math.log2(Math.max(1, count)) * 0.15);

    if (material === VoxelMaterial.Glass) {
      // Crystalline glass shatter
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
        filterType: "highpass",
        freqStart: 3800,
        freqEnd: 2200,
        q: 1.8,
        peak: 0.2 * gainScale,
        dur: 0.22,
      });
      this.scheduleTone(ctx, 2400, 1650, 0.08, 0.08, "sine", 0);
      this.scheduleTone(ctx, 3100, 2100, 0.09, 0.07, "triangle", 0.035);
      return;
    }

    if (material === VoxelMaterial.Steel) {
      // Metallic ring / melt pop
      this.scheduleTone(ctx, 880, 620, 0.14, 0.14 * gainScale, "square", 0);
      this.scheduleTone(ctx, 1340, 1020, 0.11, 0.08 * gainScale, "triangle", 0.02);
      return;
    }

    if (material === VoxelMaterial.Wood || material === VoxelMaterial.Foliage) {
      // Dry timber crack
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
        filterType: "bandpass",
        freqStart: 1200,
        freqEnd: 420,
        q: 2.0,
        peak: 0.19 * gainScale,
        dur: 0.14,
      });
      this.scheduleTone(ctx, 290, 120, 0.09, 0.12 * gainScale, "triangle", 0);
      return;
    }

    // Brick / Concrete / Trim heavy masonry crumble
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
      filterType: "lowpass",
      freqStart: 1350,
      freqEnd: 220,
      q: 1.1,
      peak: 0.24 * gainScale,
      dur: 0.2,
    });
    this.scheduleTone(ctx, 145, 58, 0.15, 0.16 * gainScale, "triangle", 0);
  }

  playExplosion(strength = 5): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const scale = Math.max(0.6, Math.min(1.3, strength / 5));
    // Sub-bass shockwave + roaring debris blast
    this.scheduleTone(ctx, 118, 28, 0.55, 0.34 * scale, "sawtooth", 0);
    this.scheduleTone(ctx, 76, 22, 0.65, 0.3 * scale, "sine", 0.02);
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
      filterType: "lowpass",
      freqStart: 1800,
      freqEnd: 140,
      q: 0.8,
      peak: 0.42 * scale,
      dur: 0.62,
    });
  }

  playVehicleRam(intensity = 0.7): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const k = Math.max(0.3, Math.min(1, intensity));
    this.scheduleTone(ctx, 130, 48, 0.22, 0.24 * k, "sawtooth", 0);
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
      filterType: "lowpass",
      freqStart: 1500,
      freqEnd: 240,
      q: 1.0,
      peak: 0.28 * k,
      dur: 0.26,
    });
  }

  playTargetGrab(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 523.25, 659.25, 0.08, 0.16, "triangle", 0);
    this.scheduleTone(ctx, 783.99, 1046.5, 0.14, 0.16, "sine", 0.065);
  }

  playAlarmKlaxon(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 740, 560, 0.22, 0.2, "sawtooth", 0);
    this.scheduleTone(ctx, 740, 560, 0.22, 0.2, "sawtooth", 0.28);
  }

  playFireExtinguish(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
      filterType: "bandpass",
      freqStart: 1800,
      freqEnd: 850,
      q: 1.6,
      peak: 0.15,
      dur: 0.16,
    });
  }

  playVictory(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 440, 440, 0.11, 0.16, "triangle", 0);
    this.scheduleTone(ctx, 554.37, 554.37, 0.11, 0.16, "triangle", 0.1);
    this.scheduleTone(ctx, 659.25, 659.25, 0.14, 0.17, "triangle", 0.2);
    this.scheduleTone(ctx, 880, 880, 0.36, 0.18, "sine", 0.32);
  }

  playFail(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 329.63, 293.66, 0.18, 0.17, "sawtooth", 0);
    this.scheduleTone(ctx, 277.18, 220, 0.22, 0.17, "sawtooth", 0.18);
    this.scheduleTone(ctx, 196, 146.83, 0.38, 0.18, "triangle", 0.38);
  }

  // ============================================================================
  // Two-Phase Lookahead Heist Music
  // ============================================================================

  private scheduleMusicStep(ctx: AudioContext, stepTime: number, stepIndex: number): void {
    if (!this.masterGain || ctx.state !== "running") {
      return;
    }
    this.syncMasterGainIfNeeded();

    if (this.musicMode === "planning") {
      // Calm Nordic ambient chord every 16 steps (~1.8s)
      if (stepIndex % 16 === 0) {
        const chord = PLANNING_CHORDS[Math.floor(stepIndex / 16) % PLANNING_CHORDS.length];
        if (chord) {
          for (const freq of chord) {
            this.scheduleMusicNote(ctx, freq, stepTime, 1.55, 0.024, "sine");
          }
        }
      }
      return;
    }

    if (this.musicMode === "alarm") {
      // 132 BPM driving heist synth-bassline
      const bass = ALARM_BASS[stepIndex % ALARM_BASS.length];
      if (bass) {
        this.scheduleMusicNote(ctx, bass, stepTime, 0.1, 0.095, "sawtooth");
      }
      // Snare / hi-hat percussion
      if (stepIndex % 8 === 4) {
        this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), stepTime, {
          filterType: "bandpass",
          freqStart: 2400,
          freqEnd: 900,
          q: 1.2,
          peak: 0.085,
          dur: 0.08,
        });
      } else if (stepIndex % 2 === 0) {
        this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), stepTime, {
          filterType: "highpass",
          freqStart: 6000,
          freqEnd: 7200,
          q: 1.5,
          peak: 0.028,
          dur: 0.028,
        });
      }
      // Final-15s security chopper rotor thump + high tension tick
      if (this.alarmTimeRemaining <= 15 && stepIndex % 4 === 0) {
        this.scheduleMusicNote(ctx, 56, stepTime, 0.09, 0.11, "sine");
        if (stepIndex % 8 === 0) {
          this.scheduleMusicNote(ctx, 987.77, stepTime, 0.045, 0.04, "triangle");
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
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.014);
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

  private ensureEngineNode(ctx: AudioContext): void {
    if (!this.masterGain || ctx.state !== "running" || this.engineOsc) {
      return;
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(52, now);
    gain.gain.setValueAtTime(0.0001, now);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    this.engineOsc = osc;
    this.engineGain = gain;
    this.lastEngineFreq = 52;
    this.lastEngineGain = 0.0001;
  }

  private ensureHissNode(ctx: AudioContext): void {
    if (!this.masterGain || ctx.state !== "running" || this.hissSource) {
      return;
    }
    const buf = this.getNoiseBuffer(ctx);
    if (!buf) {
      return;
    }
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.setValueAtTime(1.4, now);
    filter.frequency.setValueAtTime(2400, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    this.hissSource = src;
    this.hissFilter = filter;
    this.hissGain = gain;
    this.lastHissFreq = 2400;
    this.lastHissGain = 0.0001;
  }

  private silenceContinuousNodes(): void {
    if (this.continuousSilenced) {
      return;
    }
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") {
      return;
    }
    const now = ctx.currentTime;
    if (this.engineGain && Math.abs(this.lastEngineGain - 0.0001) > 1e-4) {
      rampParamSmooth(this.engineGain.gain, 0.0001, now, 0.04);
      this.lastEngineGain = 0.0001;
    }
    if (this.hissGain && Math.abs(this.lastHissGain - 0.0001) > 1e-4) {
      rampParamSmooth(this.hissGain.gain, 0.0001, now, 0.04);
      this.lastHissGain = 0.0001;
    }
    this.continuousSilenced = true;
  }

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
    if (this.ctx.state === "running") {
      const effectivelyMuted = this.muted || this.pageHidden;
      this.masterGain.gain.setValueAtTime(
        effectivelyMuted ? 0.0001 : MASTER_GAIN_LEVEL,
        this.ctx.currentTime,
      );
      this.lastSyncedGainMuted = effectivelyMuted;
    } else {
      this.lastSyncedGainMuted = null;
    }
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
    const length = Math.floor(sampleRate * 0.5);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 0x714a29c3;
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
    const safePeak = Number.isFinite(opts.peak) ? Math.max(0.0002, opts.peak) : 0.0002;
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(safePeak, startTime + Math.min(0.012, opts.dur * 0.25));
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

    if (this.engineOsc) {
      try {
        this.engineOsc.stop();
      } catch {
        // Ignore already-stopped source
      }
      this.engineOsc.disconnect();
      this.engineOsc = null;
    }
    if (this.engineGain) {
      this.engineGain.disconnect();
      this.engineGain = null;
    }
    if (this.hissSource) {
      try {
        this.hissSource.stop();
      } catch {
        // Ignore already-stopped source
      }
      this.hissSource.disconnect();
      this.hissSource = null;
    }
    if (this.hissFilter) {
      this.hissFilter.disconnect();
      this.hissFilter = null;
    }
    if (this.hissGain) {
      this.hissGain.disconnect();
      this.hissGain = null;
    }

    if (this.masterGain) {
      this.masterGain.disconnect();
      this.masterGain = null;
    }
    this.continuousSilenced = true;
    this.lastEngineFreq = 52;
    this.lastEngineGain = 0.0001;
    this.lastHissFreq = 2400;
    this.lastHissGain = 0.0001;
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
