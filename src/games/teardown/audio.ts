import {
  ProceduralAudioBus,
  rampParamSmooth,
  type EnvelopeShape,
} from "../../shared/proceduralAudio.ts";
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
const MUSIC_NOTE_ENVELOPE: EnvelopeShape = {
  maxAttackSec: 0.014,
  attackRatio: Number.POSITIVE_INFINITY,
  stopTailSec: 0.02,
};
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

/**
 * Procedural Web Audio synthesizer, continuous tool/engine loops, and two-phase heist music
 * for Teardown. Reuses a shared AudioContext when provided (never closes it), gates all
 * audio/AudioParam mutations on `ctx.state === "running"`, and disconnects transient nodes.
 */
export class TeardownAudio {
  private readonly bus: ProceduralAudioBus;

  // Lazy continuous sound nodes (initialized only while ctx.state === "running")
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private hissSource: AudioBufferSourceNode | null = null;
  private hissFilter: BiquadFilterNode | null = null;
  private hissGain: GainNode | null = null;

  private musicMode: TeardownMusicMode = "off";
  private alarmTimeRemaining = 60;
  private continuousSilenced = true;
  private lastEngineFreq = 52;
  private lastEngineGain = 0.0001;
  private lastHissFreq = 2400;
  private lastHissGain = 0.0001;

  constructor(getSharedContext?: () => AudioContext | null) {
    this.bus = new ProceduralAudioBus({
      getSharedContext,
      masterGain: MASTER_GAIN_LEVEL,
      noise: { durationSec: 0.5, seed: 0x714a29c3 },
      noteEnvelope: MUSIC_NOTE_ENVELOPE,
      music: {
        tickMs: 40,
        lookaheadSec: 0.16,
        stepDurationSec: HEIST_STEP_SEC,
        loopSteps: 64,
        isActive: () => this.musicMode !== "off",
        onStep: (ctx, stepTime, stepIndex) => {
          this.scheduleMusicStep(ctx, stepTime, stepIndex);
        },
      },
      onSilencedChange: (silenced) => {
        if (silenced) {
          this.silenceContinuousNodes();
        }
      },
    });
  }

  getMusicMode(): TeardownMusicMode {
    return this.musicMode;
  }

  isMuted(): boolean {
    return this.bus.isMuted();
  }

  setMuted(muted: boolean): void {
    this.bus.setMuted(muted);
  }

  unlock(): void {
    this.bus.unlock();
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

    this.bus.syncMusic();
  }

  updateContinuous(state: ContinuousAudioState): void {
    if (this.bus.isSilenced() || state.paused) {
      this.silenceContinuousNodes();
      return;
    }
    const ctx = this.bus.context?.state === "running" ? this.bus.getRunningContext() : null;
    if (!ctx) {
      return;
    }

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
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleTone(ctx, 440, 520, 0.04, 0.09, "triangle");
  }

  playUiClick(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleTone(ctx, 560, 740, 0.06, 0.12, "sine");
  }

  playSledgeSwing(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.bus.scheduleNoiseBurst(ctx, now, {
      filterType: "bandpass",
      freqStart: 620,
      freqEnd: 240,
      q: 1.4,
      peak: 0.16,
      dur: 0.12,
    });
    this.bus.scheduleTone(ctx, 180, 78, 0.11, 0.16, "triangle");
  }

  playBombThrow(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.bus.scheduleNoiseBurst(ctx, now, {
      filterType: "bandpass",
      freqStart: 950,
      freqEnd: 380,
      q: 1.2,
      peak: 0.12,
      dur: 0.1,
    });
    this.bus.scheduleTone(ctx, 260, 145, 0.085, 0.1, "triangle");
  }

  playShotgun(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.bus.scheduleNoiseBurst(ctx, now, {
      filterType: "lowpass",
      freqStart: 3200,
      freqEnd: 280,
      q: 0.9,
      peak: 0.38,
      dur: 0.28,
    });
    this.bus.scheduleTone(ctx, 165, 42, 0.22, 0.28, "sawtooth");
  }

  playPlankSnap(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    // Pneumatic nailgun pop + wooden knock
    this.bus.scheduleTone(ctx, 420, 170, 0.075, 0.16, "square");
    this.bus.scheduleTone(ctx, 260, 110, 0.09, 0.14, "triangle", 0.045);
  }

  playSpray(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleNoiseBurst(ctx, ctx.currentTime, {
      filterType: "highpass",
      freqStart: 2800,
      freqEnd: 4600,
      q: 1.5,
      peak: 0.11,
      dur: 0.085,
    });
  }

  playVoxelBreak(material: VoxelMaterial, count = 1): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const gainScale = Math.min(1.4, 0.75 + Math.log2(Math.max(1, count)) * 0.15);

    if (material === VoxelMaterial.Glass) {
      // Crystalline glass shatter
      this.bus.scheduleNoiseBurst(ctx, now, {
        filterType: "highpass",
        freqStart: 3800,
        freqEnd: 2200,
        q: 1.8,
        peak: 0.2 * gainScale,
        dur: 0.22,
      });
      this.bus.scheduleTone(ctx, 2400, 1650, 0.08, 0.08, "sine");
      this.bus.scheduleTone(ctx, 3100, 2100, 0.09, 0.07, "triangle", 0.035);
      return;
    }

    if (material === VoxelMaterial.Steel) {
      // Metallic ring / melt pop
      this.bus.scheduleTone(ctx, 880, 620, 0.14, 0.14 * gainScale, "square");
      this.bus.scheduleTone(ctx, 1340, 1020, 0.11, 0.08 * gainScale, "triangle", 0.02);
      return;
    }

    if (material === VoxelMaterial.Wood || material === VoxelMaterial.Foliage) {
      // Dry timber crack
      this.bus.scheduleNoiseBurst(ctx, now, {
        filterType: "bandpass",
        freqStart: 1200,
        freqEnd: 420,
        q: 2.0,
        peak: 0.19 * gainScale,
        dur: 0.14,
      });
      this.bus.scheduleTone(ctx, 290, 120, 0.09, 0.12 * gainScale, "triangle");
      return;
    }

    // Brick / Concrete / Trim heavy masonry crumble
    this.bus.scheduleNoiseBurst(ctx, now, {
      filterType: "lowpass",
      freqStart: 1350,
      freqEnd: 220,
      q: 1.1,
      peak: 0.24 * gainScale,
      dur: 0.2,
    });
    this.bus.scheduleTone(ctx, 145, 58, 0.15, 0.16 * gainScale, "triangle");
  }

  playExplosion(strength = 5): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const scale = Math.max(0.6, Math.min(1.3, strength / 5));
    // Sub-bass shockwave + roaring debris blast
    this.bus.scheduleTone(ctx, 118, 28, 0.55, 0.34 * scale, "sawtooth");
    this.bus.scheduleTone(ctx, 76, 22, 0.65, 0.3 * scale, "sine", 0.02);
    this.bus.scheduleNoiseBurst(ctx, now, {
      filterType: "lowpass",
      freqStart: 1800,
      freqEnd: 140,
      q: 0.8,
      peak: 0.42 * scale,
      dur: 0.62,
    });
  }

  playVehicleRam(intensity = 0.7): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const k = Math.max(0.3, Math.min(1, intensity));
    this.bus.scheduleTone(ctx, 130, 48, 0.22, 0.24 * k, "sawtooth");
    this.bus.scheduleNoiseBurst(ctx, now, {
      filterType: "lowpass",
      freqStart: 1500,
      freqEnd: 240,
      q: 1.0,
      peak: 0.28 * k,
      dur: 0.26,
    });
  }

  playTargetGrab(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleTone(ctx, 523.25, 659.25, 0.08, 0.16, "triangle");
    this.bus.scheduleTone(ctx, 783.99, 1046.5, 0.14, 0.16, "sine", 0.065);
  }

  playAlarmKlaxon(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleTone(ctx, 740, 560, 0.22, 0.2, "sawtooth");
    this.bus.scheduleTone(ctx, 740, 560, 0.22, 0.2, "sawtooth", 0.28);
  }

  playFireExtinguish(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleNoiseBurst(ctx, ctx.currentTime, {
      filterType: "bandpass",
      freqStart: 1800,
      freqEnd: 850,
      q: 1.6,
      peak: 0.15,
      dur: 0.16,
    });
  }

  playVictory(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleTone(ctx, 440, 440, 0.11, 0.16, "triangle");
    this.bus.scheduleTone(ctx, 554.37, 554.37, 0.11, 0.16, "triangle", 0.1);
    this.bus.scheduleTone(ctx, 659.25, 659.25, 0.14, 0.17, "triangle", 0.2);
    this.bus.scheduleTone(ctx, 880, 880, 0.36, 0.18, "sine", 0.32);
  }

  playFail(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleTone(ctx, 329.63, 293.66, 0.18, 0.17, "sawtooth");
    this.bus.scheduleTone(ctx, 277.18, 220, 0.22, 0.17, "sawtooth", 0.18);
    this.bus.scheduleTone(ctx, 196, 146.83, 0.38, 0.18, "triangle", 0.38);
  }

  // ============================================================================
  // Two-Phase Lookahead Heist Music
  // ============================================================================

  private scheduleMusicStep(ctx: AudioContext, stepTime: number, stepIndex: number): void {
    if (this.musicMode === "planning") {
      // Calm Nordic ambient chord every 16 steps (~1.8s)
      if (stepIndex % 16 === 0) {
        const chord = PLANNING_CHORDS[Math.floor(stepIndex / 16) % PLANNING_CHORDS.length];
        if (chord) {
          for (const freq of chord) {
            this.bus.scheduleMusicNote(ctx, freq, stepTime, 1.55, 0.024, "sine");
          }
        }
      }
      return;
    }

    if (this.musicMode === "alarm") {
      // 132 BPM driving heist synth-bassline
      const bass = ALARM_BASS[stepIndex % ALARM_BASS.length];
      if (bass) {
        this.bus.scheduleMusicNote(ctx, bass, stepTime, 0.1, 0.095, "sawtooth");
      }
      // Snare / hi-hat percussion
      if (stepIndex % 8 === 4) {
        this.bus.scheduleNoiseBurst(ctx, stepTime, {
          filterType: "bandpass",
          freqStart: 2400,
          freqEnd: 900,
          q: 1.2,
          peak: 0.085,
          dur: 0.08,
        });
      } else if (stepIndex % 2 === 0) {
        this.bus.scheduleNoiseBurst(ctx, stepTime, {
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
        this.bus.scheduleMusicNote(ctx, 56, stepTime, 0.09, 0.11, "sine");
        if (stepIndex % 8 === 0) {
          this.bus.scheduleMusicNote(ctx, 987.77, stepTime, 0.045, 0.04, "triangle");
        }
      }
    }
  }

  // ============================================================================
  // Context & Node Management
  // ============================================================================

  private ensureEngineNode(ctx: AudioContext): void {
    const { output } = this.bus;
    if (!output || this.engineOsc) {
      return;
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(52, now);
    gain.gain.setValueAtTime(0.0001, now);
    osc.connect(gain);
    gain.connect(output);
    osc.start(now);
    this.engineOsc = osc;
    this.engineGain = gain;
    this.lastEngineFreq = 52;
    this.lastEngineGain = 0.0001;
  }

  private ensureHissNode(ctx: AudioContext): void {
    const { output } = this.bus;
    const buf = this.bus.getNoiseBuffer(ctx);
    if (!output || !buf || this.hissSource) {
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
    gain.connect(output);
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
    const ctx = this.bus.context;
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

  dispose(): void {
    this.musicMode = "off";
    for (const source of [this.engineOsc, this.hissSource]) {
      try {
        source?.stop();
      } catch {
        // Ignore already-stopped source
      }
      source?.disconnect();
    }
    this.engineGain?.disconnect();
    this.hissFilter?.disconnect();
    this.hissGain?.disconnect();
    this.engineOsc = null;
    this.engineGain = null;
    this.hissSource = null;
    this.hissFilter = null;
    this.hissGain = null;
    this.continuousSilenced = true;
    this.bus.dispose();
  }
}
