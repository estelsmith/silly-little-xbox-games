import { ProceduralAudioBus, type EnvelopeShape } from "../../shared/proceduralAudio.ts";
import type { WeaponId } from "./config.ts";

const SNAPPY_ENVELOPE: EnvelopeShape = {
  maxAttackSec: 0.008,
  attackRatio: Number.POSITIVE_INFINITY,
  stopTailSec: 0.015,
};

export class SquirrelSoundPlayer {
  private readonly bus: ProceduralAudioBus;

  constructor(getSharedContext?: () => AudioContext | null) {
    this.bus = new ProceduralAudioBus({
      getSharedContext,
      masterGain: 0.68,
      noise: { durationSec: 0.55, seed: 0x2f6e2b1 },
      toneEnvelope: SNAPPY_ENVELOPE,
      noiseEnvelope: SNAPPY_ENVELOPE,
    });
  }

  playWeaponFire(weaponId: WeaponId): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) {
      return;
    }
    const now = ctx.currentTime;
    switch (weaponId) {
      case "pistol":
        this.bus.scheduleNoiseBurst(ctx, now, {
          filterType: "bandpass",
          freqStart: 2200,
          freqEnd: 420,
          q: 1.3,
          peak: 0.34,
          dur: 0.12,
        });
        this.bus.scheduleTone(ctx, 310, 72, 0.11, 0.28, "triangle");
        break;
      case "smg":
        this.bus.scheduleNoiseBurst(ctx, now, {
          filterType: "bandpass",
          freqStart: 2800,
          freqEnd: 720,
          q: 1.8,
          peak: 0.24,
          dur: 0.065,
        });
        this.bus.scheduleTone(ctx, 420, 130, 0.055, 0.19, "square");
        break;
      case "shotgun":
        this.bus.scheduleNoiseBurst(ctx, now, {
          filterType: "lowpass",
          freqStart: 2600,
          freqEnd: 220,
          q: 0.9,
          peak: 0.5,
          dur: 0.26,
        });
        this.bus.scheduleTone(ctx, 165, 36, 0.25, 0.44, "sawtooth");
        this.bus.scheduleTone(ctx, 110, 32, 0.28, 0.38, "sine");
        break;
      case "rocket":
        this.bus.scheduleNoiseBurst(ctx, now, {
          filterType: "bandpass",
          freqStart: 920,
          freqEnd: 240,
          q: 1.6,
          peak: 0.36,
          dur: 0.34,
        });
        this.bus.scheduleTone(ctx, 220, 78, 0.28, 0.3, "sawtooth");
        break;
    }
  }

  playExplosion(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) {
      return;
    }
    const now = ctx.currentTime;
    this.bus.scheduleNoiseBurst(ctx, now, {
      filterType: "lowpass",
      freqStart: 1400,
      freqEnd: 110,
      q: 0.8,
      peak: 0.54,
      dur: 0.48,
    });
    this.bus.scheduleTone(ctx, 130, 28, 0.45, 0.48, "sine");
    this.bus.scheduleTone(ctx, 92, 24, 0.38, 0.32, "sawtooth", 0.02);
  }

  playBite(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) {
      return;
    }
    // Playful squirrel squeak + snappy chomp
    this.bus.scheduleTone(ctx, 1180, 1860, 0.08, 0.17, "triangle");
    this.bus.scheduleTone(ctx, 260, 95, 0.09, 0.24, "sawtooth", 0.06);
  }

  playReloadStart(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) {
      return;
    }
    this.bus.scheduleTone(ctx, 620, 880, 0.07, 0.13, "triangle");
    this.bus.scheduleTone(ctx, 880, 1180, 0.08, 0.14, "sine", 0.08);
  }

  playReloadComplete(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) {
      return;
    }
    this.bus.scheduleTone(ctx, 783.99, 1046.5, 0.09, 0.18, "triangle");
    this.bus.scheduleTone(ctx, 1318.5, 1318.5, 0.12, 0.16, "sine", 0.07);
  }

  playAcornPickup(golden: boolean): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) {
      return;
    }
    if (!golden) {
      this.bus.scheduleTone(ctx, 659.25, 987.77, 0.09, 0.15, "sine");
      return;
    }
    const fanfare = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    for (let i = 0; i < fanfare.length; i += 1) {
      const freq = fanfare[i] ?? 523.25;
      this.bus.scheduleTone(ctx, freq, freq * 1.01, 0.24, 0.2, "triangle", i * 0.075);
    }
  }

  playUmbrellaBounce(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) {
      return;
    }
    this.bus.scheduleTone(ctx, 180, 560, 0.2, 0.26, "sine");
    this.bus.scheduleTone(ctx, 280, 680, 0.16, 0.14, "triangle", 0.04);
  }

  playTakedownStart(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) {
      return;
    }
    // Dramatic slow-mo bass drop
    this.bus.scheduleTone(ctx, 140, 38, 0.45, 0.36, "sine");
    this.bus.scheduleTone(ctx, 520, 180, 0.24, 0.14, "sawtooth", 0.03);
  }

  playTakedownImpact(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) {
      return;
    }
    const now = ctx.currentTime;
    this.bus.scheduleNoiseBurst(ctx, now, {
      filterType: "lowpass",
      freqStart: 2400,
      freqEnd: 260,
      q: 1.0,
      peak: 0.48,
      dur: 0.28,
    });
    this.bus.scheduleTone(ctx, 180, 36, 0.32, 0.42, "sawtooth");
    this.bus.scheduleTone(ctx, 880, 1318.5, 0.22, 0.16, "triangle", 0.09);
  }

  playAgentAlert(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) {
      return;
    }
    this.bus.scheduleTone(ctx, 587.33, 880, 0.11, 0.15, "square");
  }

  playAgentHit(crit: boolean): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) {
      return;
    }
    this.bus.scheduleTone(
      ctx,
      crit ? 1240 : 720,
      crit ? 1680 : 480,
      0.08,
      crit ? 0.2 : 0.14,
      "triangle",
    );
  }

  playPlayerDamaged(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) {
      return;
    }
    const now = ctx.currentTime;
    this.bus.scheduleTone(ctx, 320, 120, 0.18, 0.28, "sawtooth");
    this.bus.scheduleNoiseBurst(ctx, now, {
      filterType: "bandpass",
      freqStart: 1100,
      freqEnd: 320,
      q: 1.5,
      peak: 0.2,
      dur: 0.12,
    });
  }

  playJump(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) {
      return;
    }
    this.bus.scheduleTone(ctx, 280, 520, 0.09, 0.12, "sine");
  }

  playDash(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) {
      return;
    }
    const now = ctx.currentTime;
    this.bus.scheduleNoiseBurst(ctx, now, {
      filterType: "bandpass",
      freqStart: 1800,
      freqEnd: 620,
      q: 2.0,
      peak: 0.18,
      dur: 0.14,
    });
  }

  playTargetHit(wingCleared = false): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) {
      return;
    }
    this.bus.scheduleTone(ctx, 880, 1320, 0.09, 0.2, "triangle");
    if (wingCleared) {
      const chord = [659.25, 880, 1174.66, 1567.98];
      for (let i = 0; i < chord.length; i += 1) {
        const freq = chord[i] ?? 880;
        this.bus.scheduleTone(ctx, freq, freq * 1.01, 0.22, 0.18, "triangle", 0.06 + i * 0.065);
      }
    }
  }

  playSlideWhoosh(allComplete = false): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) {
      return;
    }
    const now = ctx.currentTime;
    this.bus.scheduleNoiseBurst(ctx, now, {
      filterType: "bandpass",
      freqStart: 1800,
      freqEnd: 620,
      q: 1.4,
      peak: 0.24,
      dur: 0.28,
    });
    this.bus.scheduleTone(ctx, 523.25, 1046.5, 0.18, 0.2, "sine", 0.04);
    if (allComplete) {
      const fanfare = [783.99, 987.77, 1174.66, 1567.98];
      for (let i = 0; i < fanfare.length; i += 1) {
        const freq = fanfare[i] ?? 783.99;
        this.bus.scheduleTone(ctx, freq, freq * 1.01, 0.24, 0.2, "triangle", 0.1 + i * 0.07);
      }
    }
  }

  playLavaSizzle(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) {
      return;
    }
    const now = ctx.currentTime;
    this.bus.scheduleNoiseBurst(ctx, now, {
      filterType: "highpass",
      freqStart: 1400,
      freqEnd: 4200,
      q: 0.9,
      peak: 0.36,
      dur: 0.34,
    });
    this.bus.scheduleTone(ctx, 240, 88, 0.24, 0.26, "sawtooth");
  }

  playWaterSplash(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) {
      return;
    }
    const now = ctx.currentTime;
    this.bus.scheduleNoiseBurst(ctx, now, {
      filterType: "bandpass",
      freqStart: 1200,
      freqEnd: 3200,
      q: 1.1,
      peak: 0.26,
      dur: 0.22,
    });
    this.bus.scheduleTone(ctx, 260, 620, 0.14, 0.2, "sine");
  }

  playTankCannon(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) {
      return;
    }
    const now = ctx.currentTime;
    this.bus.scheduleNoiseBurst(ctx, now, {
      filterType: "lowpass",
      freqStart: 1200,
      freqEnd: 140,
      q: 0.85,
      peak: 0.52,
      dur: 0.38,
    });
    this.bus.scheduleTone(ctx, 128, 30, 0.36, 0.46, "sawtooth");
    this.bus.scheduleTone(ctx, 86, 26, 0.38, 0.4, "sine");
  }

  playTankStun(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) {
      return;
    }
    const now = ctx.currentTime;
    // Mechanical power-down + hydraulic hatch pop chime
    this.bus.scheduleTone(ctx, 460, 110, 0.36, 0.3, "sawtooth");
    this.bus.scheduleNoiseBurst(ctx, now + 0.1, {
      filterType: "bandpass",
      freqStart: 1600,
      freqEnd: 720,
      q: 1.5,
      peak: 0.26,
      dur: 0.18,
    });
    this.bus.scheduleTone(ctx, 659.25, 1318.5, 0.22, 0.22, "triangle", 0.16);
  }

  playTankHatchHit(phaseCleared = false): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) {
      return;
    }
    const now = ctx.currentTime;
    this.bus.scheduleTone(ctx, 980, 1480, 0.1, 0.24, "triangle");
    this.bus.scheduleTone(ctx, 280, 140, 0.12, 0.22, "square", 0.03);
    if (phaseCleared) {
      this.bus.scheduleNoiseBurst(ctx, now + 0.05, {
        filterType: "lowpass",
        freqStart: 1500,
        freqEnd: 130,
        q: 0.9,
        peak: 0.48,
        dur: 0.4,
      });
      this.bus.scheduleTone(ctx, 523.25, 1046.5, 0.24, 0.22, "triangle", 0.08);
    }
  }

  playTankDefeated(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) {
      return;
    }
    const now = ctx.currentTime;
    this.bus.scheduleNoiseBurst(ctx, now, {
      filterType: "lowpass",
      freqStart: 1600,
      freqEnd: 95,
      q: 0.75,
      peak: 0.56,
      dur: 0.52,
    });
    this.bus.scheduleTone(ctx, 140, 26, 0.48, 0.48, "sawtooth");
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    for (let i = 0; i < notes.length; i += 1) {
      const freq = notes[i] ?? 523.25;
      this.bus.scheduleTone(ctx, freq, freq * 1.01, 0.26, 0.22, "triangle", 0.14 + i * 0.08);
    }
  }

  playVictory(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) {
      return;
    }
    const notes = [523.25, 659.25, 783.99, 1046.5, 987.77, 1046.5];
    for (let i = 0; i < notes.length; i += 1) {
      const freq = notes[i] ?? 523.25;
      this.bus.scheduleTone(ctx, freq, freq, 0.26, 0.2, "triangle", i * 0.095);
    }
  }

  playDefeat(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) {
      return;
    }
    const notes = [392.0, 349.23, 311.13, 261.63];
    for (let i = 0; i < notes.length; i += 1) {
      const freq = notes[i] ?? 261.63;
      this.bus.scheduleTone(ctx, freq, freq * 0.96, 0.28, 0.2, "sawtooth", i * 0.13);
    }
  }

  dispose(): void {
    this.bus.dispose();
  }
}
