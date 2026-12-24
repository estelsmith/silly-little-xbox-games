import {
  acquireAudioContext,
  disconnectOnEnded,
  subscribeVisibilityChange,
} from "../../shared/audio.ts";
import type { WeaponId } from "./config.ts";

export class SquirrelSoundPlayer {
  private ctx: AudioContext | null = null;
  private ownedContext = false;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private readonly getSharedContext: (() => AudioContext | null) | undefined;
  private readonly unsubscribeVisibility: () => void;
  private pageHidden = typeof document !== "undefined" ? document.hidden : false;
  private disposed = false;

  constructor(getSharedContext?: () => AudioContext | null) {
    this.getSharedContext = getSharedContext;
    this.unsubscribeVisibility = subscribeVisibilityChange((hidden) => {
      this.pageHidden = hidden;
    });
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
    this.masterGain.gain.setValueAtTime(0.68, this.ctx.currentTime);
    this.masterGain.connect(this.ctx.destination);
    return this.ctx;
  }

  private getRunningContext(): AudioContext | null {
    const ctx = this.ensureContext();
    if (!ctx || this.pageHidden) {
      return null;
    }
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
      return null;
    }
    return ctx.state === "running" ? ctx : null;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
    if (this.noiseBuffer) {
      return this.noiseBuffer;
    }
    if (typeof ctx.createBuffer !== "function") {
      return null;
    }
    const sampleRate = ctx.sampleRate || 44100;
    const length = Math.floor(sampleRate * 0.55);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 0x2f6e2b1;
    for (let i = 0; i < length; i += 1) {
      seed = (seed * 1664525 + 1013904223) | 0;
      data[i] = (seed >>> 16) / 32768 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private playNoiseBurst(
    ctx: AudioContext,
    startTime: number,
    durationSec: number,
    volume: number,
    filterType: BiquadFilterType,
    startFreq: number,
    endFreq: number,
    q = 1.4,
  ): void {
    if (!this.masterGain) return;
    const buffer = this.getNoiseBuffer(ctx);
    if (!buffer) return;
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.setValueAtTime(q, startTime);
    filter.frequency.setValueAtTime(startFreq, startTime);
    if (endFreq !== startFreq) {
      filter.frequency.exponentialRampToValueAtTime(endFreq, startTime + durationSec);
    }
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    disconnectOnEnded(noise, [noise, filter, gain]);
    noise.start(startTime);
    noise.stop(startTime + durationSec + 0.015);
  }

  private playTone(
    ctx: AudioContext,
    startTime: number,
    startFreq: number,
    endFreq: number,
    durationSec: number,
    volume: number,
    type: OscillatorType,
  ): void {
    if (!this.masterGain) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, startTime);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + durationSec);
    }
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);
    osc.connect(gain);
    gain.connect(this.masterGain);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.015);
  }

  playWeaponFire(weaponId: WeaponId): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    switch (weaponId) {
      case "pistol":
        this.playNoiseBurst(ctx, now, 0.12, 0.34, "bandpass", 2200, 420, 1.3);
        this.playTone(ctx, now, 310, 72, 0.11, 0.28, "triangle");
        break;
      case "smg":
        this.playNoiseBurst(ctx, now, 0.065, 0.24, "bandpass", 2800, 720, 1.8);
        this.playTone(ctx, now, 420, 130, 0.055, 0.19, "square");
        break;
      case "shotgun":
        this.playNoiseBurst(ctx, now, 0.26, 0.5, "lowpass", 2600, 220, 0.9);
        this.playTone(ctx, now, 165, 36, 0.25, 0.44, "sawtooth");
        this.playTone(ctx, now, 110, 32, 0.28, 0.38, "sine");
        break;
      case "rocket":
        this.playNoiseBurst(ctx, now, 0.34, 0.36, "bandpass", 920, 240, 1.6);
        this.playTone(ctx, now, 220, 78, 0.28, 0.3, "sawtooth");
        break;
    }
  }

  playExplosion(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    this.playNoiseBurst(ctx, now, 0.48, 0.54, "lowpass", 1400, 110, 0.8);
    this.playTone(ctx, now, 130, 28, 0.45, 0.48, "sine");
    this.playTone(ctx, now + 0.02, 92, 24, 0.38, 0.32, "sawtooth");
  }

  playBite(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    // Playful squirrel squeak + snappy chomp
    this.playTone(ctx, now, 1180, 1860, 0.08, 0.17, "triangle");
    this.playTone(ctx, now + 0.06, 260, 95, 0.09, 0.24, "sawtooth");
  }

  playReloadStart(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    this.playTone(ctx, now, 620, 880, 0.07, 0.13, "triangle");
    this.playTone(ctx, now + 0.08, 880, 1180, 0.08, 0.14, "sine");
  }

  playReloadComplete(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    this.playTone(ctx, now, 783.99, 1046.5, 0.09, 0.18, "triangle");
    this.playTone(ctx, now + 0.07, 1318.5, 1318.5, 0.12, 0.16, "sine");
  }

  playAcornPickup(golden: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    if (!golden) {
      this.playTone(ctx, now, 659.25, 987.77, 0.09, 0.15, "sine");
      return;
    }
    const fanfare = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    for (let i = 0; i < fanfare.length; i += 1) {
      const freq = fanfare[i] ?? 523.25;
      this.playTone(ctx, now + i * 0.075, freq, freq * 1.01, 0.24, 0.2, "triangle");
    }
  }

  playUmbrellaBounce(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    this.playTone(ctx, now, 180, 560, 0.2, 0.26, "sine");
    this.playTone(ctx, now + 0.04, 280, 680, 0.16, 0.14, "triangle");
  }

  playTakedownStart(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    // Dramatic slow-mo bass drop
    this.playTone(ctx, now, 140, 38, 0.45, 0.36, "sine");
    this.playTone(ctx, now + 0.03, 520, 180, 0.24, 0.14, "sawtooth");
  }

  playTakedownImpact(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    this.playNoiseBurst(ctx, now, 0.28, 0.48, "lowpass", 2400, 260, 1.0);
    this.playTone(ctx, now, 180, 36, 0.32, 0.42, "sawtooth");
    this.playTone(ctx, now + 0.09, 880, 1318.5, 0.22, 0.16, "triangle");
  }

  playAgentAlert(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    this.playTone(ctx, now, 587.33, 880, 0.11, 0.15, "square");
  }

  playAgentHit(crit: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    this.playTone(
      ctx,
      now,
      crit ? 1240 : 720,
      crit ? 1680 : 480,
      0.08,
      crit ? 0.2 : 0.14,
      "triangle",
    );
  }

  playPlayerDamaged(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    this.playTone(ctx, now, 320, 120, 0.18, 0.28, "sawtooth");
    this.playNoiseBurst(ctx, now, 0.12, 0.2, "bandpass", 1100, 320, 1.5);
  }

  playJump(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    this.playTone(ctx, now, 280, 520, 0.09, 0.12, "sine");
  }

  playDash(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    this.playNoiseBurst(ctx, now, 0.14, 0.18, "bandpass", 1800, 620, 2.0);
  }

  playTargetHit(wingCleared = false): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    this.playTone(ctx, now, 880, 1320, 0.09, 0.2, "triangle");
    if (wingCleared) {
      const chord = [659.25, 880, 1174.66, 1567.98];
      for (let i = 0; i < chord.length; i += 1) {
        const freq = chord[i] ?? 880;
        this.playTone(ctx, now + 0.06 + i * 0.065, freq, freq * 1.01, 0.22, 0.18, "triangle");
      }
    }
  }

  playSlideWhoosh(allComplete = false): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    this.playNoiseBurst(ctx, now, 0.28, 0.24, "bandpass", 1800, 620, 1.4);
    this.playTone(ctx, now + 0.04, 523.25, 1046.5, 0.18, 0.2, "sine");
    if (allComplete) {
      const fanfare = [783.99, 987.77, 1174.66, 1567.98];
      for (let i = 0; i < fanfare.length; i += 1) {
        const freq = fanfare[i] ?? 783.99;
        this.playTone(ctx, now + 0.1 + i * 0.07, freq, freq * 1.01, 0.24, 0.2, "triangle");
      }
    }
  }

  playLavaSizzle(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    this.playNoiseBurst(ctx, now, 0.34, 0.36, "highpass", 1400, 4200, 0.9);
    this.playTone(ctx, now, 240, 88, 0.24, 0.26, "sawtooth");
  }

  playWaterSplash(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    this.playNoiseBurst(ctx, now, 0.22, 0.26, "bandpass", 1200, 3200, 1.1);
    this.playTone(ctx, now, 260, 620, 0.14, 0.2, "sine");
  }

  playTankCannon(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    this.playNoiseBurst(ctx, now, 0.38, 0.52, "lowpass", 1200, 140, 0.85);
    this.playTone(ctx, now, 128, 30, 0.36, 0.46, "sawtooth");
    this.playTone(ctx, now, 86, 26, 0.38, 0.4, "sine");
  }

  playTankStun(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    // Mechanical power-down + hydraulic hatch pop chime
    this.playTone(ctx, now, 460, 110, 0.36, 0.3, "sawtooth");
    this.playNoiseBurst(ctx, now + 0.1, 0.18, 0.26, "bandpass", 1600, 720, 1.5);
    this.playTone(ctx, now + 0.16, 659.25, 1318.5, 0.22, 0.22, "triangle");
  }

  playTankHatchHit(phaseCleared = false): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    this.playTone(ctx, now, 980, 1480, 0.1, 0.24, "triangle");
    this.playTone(ctx, now + 0.03, 280, 140, 0.12, 0.22, "square");
    if (phaseCleared) {
      this.playNoiseBurst(ctx, now + 0.05, 0.4, 0.48, "lowpass", 1500, 130, 0.9);
      this.playTone(ctx, now + 0.08, 523.25, 1046.5, 0.24, 0.22, "triangle");
    }
  }

  playTankDefeated(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    this.playNoiseBurst(ctx, now, 0.52, 0.56, "lowpass", 1600, 95, 0.75);
    this.playTone(ctx, now, 140, 26, 0.48, 0.48, "sawtooth");
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    for (let i = 0; i < notes.length; i += 1) {
      const freq = notes[i] ?? 523.25;
      this.playTone(ctx, now + 0.14 + i * 0.08, freq, freq * 1.01, 0.26, 0.22, "triangle");
    }
  }

  playVictory(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5, 987.77, 1046.5];
    for (let i = 0; i < notes.length; i += 1) {
      const freq = notes[i] ?? 523.25;
      this.playTone(ctx, now + i * 0.095, freq, freq, 0.26, 0.2, "triangle");
    }
  }

  playDefeat(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    const notes = [392.0, 349.23, 311.13, 261.63];
    for (let i = 0; i < notes.length; i += 1) {
      const freq = notes[i] ?? 261.63;
      this.playTone(ctx, now + i * 0.13, freq, freq * 0.96, 0.28, 0.2, "sawtooth");
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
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
