import {
  acquireAudioContext,
  disconnectOnEnded,
  subscribeVisibilityChange,
  WebAudioLookaheadScheduler,
} from "../../shared/audio.ts";
import type { DayPhase, SimEvent } from "./types.ts";

export type ScheduleOneMusicMode = "off" | "day" | "curfew" | "wanted";

const MASTER_GAIN_LEVEL = 0.58;

// Pacific NW lo-fi Rhodes 4-chord progression (Fmaj7 -> Em7 -> Dm7 -> Cmaj7)
const DAY_CHORDS: readonly (readonly number[])[] = [
  [174.61, 220.0, 261.63, 329.63], // Fmaj7
  [164.81, 196.0, 246.94, 293.66], // Em7
  [146.83, 174.61, 220.0, 261.63], // Dm7
  [130.81, 164.81, 196.0, 246.94], // Cmaj7
];

const DAY_BASS: readonly (number | null)[] = [
  87.31,
  null,
  null,
  87.31,
  null,
  null,
  98.0,
  null,
  82.41,
  null,
  null,
  82.41,
  null,
  null,
  98.0,
  null,
  73.42,
  null,
  null,
  73.42,
  null,
  null,
  82.41,
  null,
  65.41,
  null,
  null,
  65.41,
  null,
  73.42,
  null,
  null,
];

// Curfew nocturnal stealth sub-bass groove (A minor)
const CURFEW_BASS: readonly (number | null)[] = [
  55.0,
  null,
  55.0,
  null,
  null,
  null,
  65.41,
  null,
  55.0,
  null,
  null,
  73.42,
  null,
  65.41,
  null,
  null,
  55.0,
  null,
  55.0,
  null,
  null,
  null,
  61.74,
  null,
  49.0,
  null,
  55.0,
  null,
  null,
  65.41,
  null,
  null,
];

// Wanted pursuit tense synth pulse
const WANTED_BASS: readonly (number | null)[] = [
  110.0, 110.0, 130.81, 110.0, 146.83, 110.0, 130.81, 98.0, 110.0, 110.0, 130.81, 146.83, 164.81,
  146.83, 130.81, 110.0, 110.0, 110.0, 130.81, 110.0, 146.83, 110.0, 130.81, 98.0, 123.47, 110.0,
  98.0, 110.0, 130.81, 123.47, 110.0, 98.0,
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
 * Adaptive procedural Web Audio synthesizer & music engine for Schedule I.
 * Reuses the shared AudioContext when provided (never closes it), gates all
 * scheduling on `ctx.state === "running"`, and cleans up transient nodes via
 * `disconnectOnEnded()`.
 */
export class ScheduleOneAudio {
  private ctx: AudioContext | null = null;
  private ownedContext = false;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private readonly getSharedContext: (() => AudioContext | null) | undefined;
  private readonly unsubscribeVisibility: () => void;
  private readonly scheduler: WebAudioLookaheadScheduler;

  private musicActive = false;
  private dayPhase: DayPhase = "morning";
  private wantedLevel = 0;
  private muted = false;
  private pageHidden = typeof document !== "undefined" ? document.hidden : false;
  private disposed = false;
  private lastSyncedGainMuted: boolean | null = null;

  constructor(getSharedContext?: () => AudioContext | null) {
    this.getSharedContext = getSharedContext;
    this.scheduler = new WebAudioLookaheadScheduler({
      tickMs: 50,
      lookaheadSec: 0.18,
      stepDurationSec: 0.19,
      loopSteps: 32,
      canSchedule: () => this.musicActive && !this.muted && !this.pageHidden && !this.disposed,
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
          this.musicActive &&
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

  getMusicMode(): ScheduleOneMusicMode {
    if (!this.musicActive || this.disposed) {
      return "off";
    }
    if (this.wantedLevel >= 2) {
      return "wanted";
    }
    if (this.dayPhase === "night") {
      return "curfew";
    }
    return "day";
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
      this.musicActive &&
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
          if (this.musicActive && !this.muted && !this.pageHidden && !this.scheduler.isRunning) {
            this.scheduler.start(ctx, false);
          }
        })
        .catch(() => {});
    } else if (ctx.state === "running") {
      this.syncMasterGainIfNeeded();
      if (this.musicActive && !this.muted && !this.pageHidden && !this.scheduler.isRunning) {
        this.scheduler.start(ctx, false);
      }
    }
  }

  setMusicState(active: boolean, dayPhase: DayPhase, wantedLevel: number): void {
    this.musicActive = active;
    this.dayPhase = dayPhase;
    this.wantedLevel = wantedLevel;

    if (!active || this.muted || this.pageHidden || this.disposed) {
      this.scheduler.stop();
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    if (ctx.state !== "running") {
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
      case "phone-ping":
        this.playPhonePing();
        break;
      case "soil-pour":
        this.playSoilPour();
        break;
      case "water-splash":
        this.playWaterSplash();
        break;
      case "plant-harvest":
        this.playHarvest();
        break;
      case "strain-mixed":
        this.playStrainMixed(event.isNew);
        break;
      case "packaged":
        this.playPackaged(event.packageType);
        break;
      case "deal-completed":
        this.playCashRegister(event.curfewBonus > 0);
        if (event.effects.length > 0) {
          this.playMutationPop();
        }
        break;
      case "sample-accepted":
        this.playMutationPop();
        break;
      case "sample-rejected":
        this.playRejected();
        break;
      case "dead-drop-ready":
        this.playPhonePing();
        break;
      case "dead-drop-looted":
        this.playLootPickup();
        break;
      case "atm-deposit":
        this.playAtmChime();
        break;
      case "shop-buy":
        this.playCashRegister(false);
        break;
      case "skateboard-toggle":
        this.playSkateboardToggle(event.riding);
        break;
      case "jump":
        this.playJump(event.onSkateboard);
        break;
      case "rank-up":
        this.playRankUp();
        break;
      case "police-alert":
        this.playPoliceChirp(event.level >= 2);
        break;
      case "busted":
        this.playBusted();
        break;
      case "sleep-advance":
        this.playSleepChime();
        break;
    }
  }

  // ============================================================================
  // Procedural SFX Library
  // ============================================================================

  playUiMove(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 480, 560, 0.045, 0.09, "triangle", 0);
  }

  playUiConfirm(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 523.25, 659.25, 0.07, 0.12, "sine", 0);
    this.scheduleTone(ctx, 783.99, 783.99, 0.11, 0.11, "sine", 0.055);
  }

  playUiBack(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 440, 330, 0.08, 0.11, "sine", 0);
  }

  playPhonePing(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 880, 880, 0.08, 0.14, "sine", 0);
    this.scheduleTone(ctx, 1174.66, 1174.66, 0.13, 0.14, "sine", 0.085);
  }

  playSoilPour(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
      filterType: "lowpass",
      freqStart: 920,
      freqEnd: 340,
      q: 1.2,
      peak: 0.24,
      dur: 0.24,
    });
    this.scheduleTone(ctx, 180, 95, 0.14, 0.12, "triangle", 0.02);
  }

  playWaterSplash(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
      filterType: "bandpass",
      freqStart: 1850,
      freqEnd: 780,
      q: 2.6,
      peak: 0.2,
      dur: 0.22,
    });
    this.scheduleTone(ctx, 460, 720, 0.08, 0.09, "sine", 0.03);
    this.scheduleTone(ctx, 620, 960, 0.08, 0.08, "sine", 0.1);
  }

  playHarvest(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Snip-snip metallic shears + leafy rustle
    this.scheduleTone(ctx, 2100, 1450, 0.05, 0.12, "triangle", 0);
    this.scheduleTone(ctx, 2400, 1600, 0.05, 0.12, "triangle", 0.08);
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now + 0.04, {
      filterType: "highpass",
      freqStart: 2200,
      freqEnd: 3800,
      q: 1.5,
      peak: 0.16,
      dur: 0.15,
    });
  }

  playStrainMixed(isNew: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Blender whir
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
      filterType: "bandpass",
      freqStart: 540,
      freqEnd: 1680,
      q: 2.2,
      peak: 0.22,
      dur: 0.26,
    });
    this.scheduleTone(ctx, 240, 480, 0.2, 0.12, "sawtooth", 0);
    if (isNew) {
      // Discovery fanfare arpeggio
      this.scheduleTone(ctx, 523.25, 523.25, 0.12, 0.13, "triangle", 0.18);
      this.scheduleTone(ctx, 659.25, 659.25, 0.12, 0.13, "triangle", 0.26);
      this.scheduleTone(ctx, 783.99, 1046.5, 0.2, 0.15, "sine", 0.34);
    }
  }

  playPackaged(packageType: "baggie" | "jar"): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (packageType === "jar") {
      // Hollow glass pop
      this.scheduleTone(ctx, 320, 620, 0.09, 0.16, "sine", 0);
      this.scheduleTone(ctx, 980, 820, 0.08, 0.1, "triangle", 0.05);
    } else {
      // Crisp baggie zip/crinkle
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
        filterType: "highpass",
        freqStart: 3200,
        freqEnd: 4600,
        q: 1.8,
        peak: 0.18,
        dur: 0.12,
      });
      this.scheduleTone(ctx, 740, 1120, 0.06, 0.09, "triangle", 0.04);
    }
  }

  playCashRegister(curfewBonus: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 1318.5, 1318.5, 0.09, 0.15, "triangle", 0);
    this.scheduleTone(ctx, 1760, 1760, 0.18, 0.16, "sine", 0.075);
    if (curfewBonus) {
      this.scheduleTone(ctx, 2093, 2093, 0.2, 0.14, "sine", 0.15);
    }
  }

  playMutationPop(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    // Goofy cartoon boing/whoosh
    this.scheduleTone(ctx, 220, 880, 0.18, 0.14, "sine", 0.04);
    this.scheduleTone(ctx, 640, 320, 0.14, 0.1, "triangle", 0.16);
  }

  playRejected(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 310, 210, 0.14, 0.13, "sawtooth", 0);
    this.scheduleTone(ctx, 200, 140, 0.16, 0.12, "triangle", 0.1);
  }

  playLootPickup(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 440, 660, 0.08, 0.13, "triangle", 0);
    this.scheduleTone(ctx, 660, 990, 0.12, 0.14, "sine", 0.07);
  }

  playAtmChime(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 659.25, 659.25, 0.07, 0.12, "sine", 0);
    this.scheduleTone(ctx, 880, 880, 0.07, 0.12, "sine", 0.07);
    this.scheduleTone(ctx, 1318.5, 1318.5, 0.14, 0.13, "sine", 0.14);
  }

  playSkateboardToggle(riding: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.scheduleTone(ctx, riding ? 160 : 260, riding ? 300 : 120, 0.11, 0.16, "triangle", 0);
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now + 0.02, {
      filterType: "lowpass",
      freqStart: 640,
      freqEnd: 260,
      q: 1.1,
      peak: 0.18,
      dur: 0.14,
    });
  }

  playJump(onSkateboard: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (onSkateboard) {
      // Crisp tail-pop ollie crack
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
        filterType: "bandpass",
        freqStart: 1600,
        freqEnd: 520,
        q: 2.2,
        peak: 0.24,
        dur: 0.09,
      });
      this.scheduleTone(ctx, 260, 520, 0.1, 0.14, "triangle", 0);
    } else {
      this.scheduleTone(ctx, 190, 340, 0.09, 0.1, "sine", 0);
    }
  }

  playRankUp(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 523.25, 523.25, 0.12, 0.15, "triangle", 0);
    this.scheduleTone(ctx, 659.25, 659.25, 0.12, 0.15, "triangle", 0.1);
    this.scheduleTone(ctx, 783.99, 783.99, 0.14, 0.15, "triangle", 0.2);
    this.scheduleTone(ctx, 1046.5, 1046.5, 0.28, 0.17, "sine", 0.3);
  }

  playPoliceChirp(urgent: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 680, urgent ? 1320 : 980, 0.16, urgent ? 0.17 : 0.12, "sawtooth", 0);
    if (urgent) {
      this.scheduleTone(ctx, 1320, 680, 0.18, 0.16, "sawtooth", 0.17);
    }
  }

  playBusted(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 360, 160, 0.28, 0.2, "sawtooth", 0);
    this.scheduleTone(ctx, 220, 95, 0.36, 0.22, "triangle", 0.18);
  }

  playSleepChime(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 392.0, 392.0, 0.22, 0.12, "sine", 0);
    this.scheduleTone(ctx, 493.88, 493.88, 0.22, 0.11, "sine", 0.12);
    this.scheduleTone(ctx, 587.33, 587.33, 0.32, 0.12, "sine", 0.24);
  }

  // ============================================================================
  // Adaptive Lookahead Music Scheduler
  // ============================================================================

  private scheduleMusicStep(ctx: AudioContext, stepTime: number, stepIndex: number): void {
    if (!this.masterGain || ctx.state !== "running") {
      return;
    }
    this.syncMasterGainIfNeeded();

    const mode = this.getMusicMode();
    if (mode === "off") {
      return;
    }

    if (mode === "wanted") {
      const note = WANTED_BASS[stepIndex % WANTED_BASS.length];
      if (note) {
        this.scheduleMusicNote(ctx, note, stepTime, 0.14, 0.11, "sawtooth");
      }
      if (stepIndex % 4 === 0) {
        this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), stepTime, {
          filterType: "highpass",
          freqStart: 4200,
          freqEnd: 5600,
          q: 1.6,
          peak: 0.06,
          dur: 0.05,
        });
      }
      return;
    }

    if (mode === "curfew") {
      const bass = CURFEW_BASS[stepIndex % CURFEW_BASS.length];
      if (bass) {
        this.scheduleMusicNote(ctx, bass, stepTime, 0.28, 0.12, "triangle");
      }
      if (stepIndex % 4 === 2) {
        this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), stepTime, {
          filterType: "bandpass",
          freqStart: 3600,
          freqEnd: 2400,
          q: 3.0,
          peak: 0.04,
          dur: 0.045,
        });
      }
      return;
    }

    // Day / Afternoon / Dusk: chill Pacific NW lo-fi Rhodes chords + warm bass
    const bass = DAY_BASS[stepIndex % DAY_BASS.length];
    if (bass) {
      this.scheduleMusicNote(ctx, bass, stepTime, 0.34, 0.09, "sine");
    }
    if (stepIndex % 8 === 0) {
      const chordIdx = Math.floor(stepIndex / 8) % DAY_CHORDS.length;
      const chord = DAY_CHORDS[chordIdx];
      if (chord) {
        for (const freq of chord) {
          this.scheduleMusicNote(ctx, freq, stepTime, 0.85, 0.032, "triangle");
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
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);
    osc.connect(gain);
    gain.connect(this.masterGain);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.02);
  }

  // ============================================================================
  // Context & Node Helpers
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
    const length = Math.floor(sampleRate * 0.45);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 0x51a7e21d;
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
    gain.gain.linearRampToValueAtTime(
      Math.max(0.0002, opts.peak),
      startTime + Math.min(0.014, opts.dur * 0.2),
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + opts.dur);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    disconnectOnEnded(noise, [noise, filter, gain]);
    noise.start(startTime);
    noise.stop(startTime + opts.dur + 0.015);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.musicActive = false;
    this.scheduler.stop();
    this.scheduler.reset();
    this.unsubscribeVisibility();
    this.lastSyncedGainMuted = null;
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
