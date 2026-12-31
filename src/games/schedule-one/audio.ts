import { ProceduralAudioBus, type EnvelopeShape } from "../../shared/proceduralAudio.ts";
import type { DayPhase, SimEvent } from "./types.ts";

export type ScheduleOneMusicMode = "off" | "day" | "curfew" | "wanted";

const MASTER_GAIN_LEVEL = 0.58;
const NOISE_ENVELOPE: EnvelopeShape = {
  maxAttackSec: 0.014,
  attackRatio: 0.2,
  stopTailSec: 0.015,
};
const MUSIC_NOTE_ENVELOPE: EnvelopeShape = {
  maxAttackSec: 0.02,
  attackRatio: Number.POSITIVE_INFINITY,
  stopTailSec: 0.02,
};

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

/**
 * Adaptive procedural Web Audio synthesizer & music engine for Schedule I.
 * Reuses the shared AudioContext when provided (never closes it), gates all
 * scheduling on `ctx.state === "running"`, and cleans up transient nodes via
 * `disconnectOnEnded()`.
 */
export class ScheduleOneAudio {
  private readonly bus: ProceduralAudioBus;

  private musicActive = false;
  private dayPhase: DayPhase = "morning";
  private wantedLevel = 0;

  constructor(getSharedContext?: () => AudioContext | null) {
    this.bus = new ProceduralAudioBus({
      getSharedContext,
      masterGain: MASTER_GAIN_LEVEL,
      noise: { durationSec: 0.45, seed: 0x51a7e21d },
      noiseEnvelope: NOISE_ENVELOPE,
      noteEnvelope: MUSIC_NOTE_ENVELOPE,
      music: {
        tickMs: 50,
        lookaheadSec: 0.18,
        stepDurationSec: 0.19,
        loopSteps: 32,
        isActive: () => this.musicActive,
        onStep: (ctx, stepTime, stepIndex) => {
          this.scheduleMusicStep(ctx, stepTime, stepIndex);
        },
      },
    });
  }

  getMusicMode(): ScheduleOneMusicMode {
    if (!this.musicActive) {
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
    return this.bus.isMuted();
  }

  setMuted(muted: boolean): void {
    this.bus.setMuted(muted);
  }

  unlock(): void {
    this.bus.unlock();
  }

  setMusicState(active: boolean, dayPhase: DayPhase, wantedLevel: number): void {
    this.musicActive = active;
    this.dayPhase = dayPhase;
    this.wantedLevel = wantedLevel;
    this.bus.syncMusic();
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
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleTone(ctx, 480, 560, 0.045, 0.09, "triangle");
  }

  playUiConfirm(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleTone(ctx, 523.25, 659.25, 0.07, 0.12, "sine");
    this.bus.scheduleTone(ctx, 783.99, 783.99, 0.11, 0.11, "sine", 0.055);
  }

  playUiBack(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleTone(ctx, 440, 330, 0.08, 0.11, "sine");
  }

  playPhonePing(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleTone(ctx, 880, 880, 0.08, 0.14, "sine");
    this.bus.scheduleTone(ctx, 1174.66, 1174.66, 0.13, 0.14, "sine", 0.085);
  }

  playSoilPour(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.bus.scheduleNoiseBurst(ctx, now, {
      filterType: "lowpass",
      freqStart: 920,
      freqEnd: 340,
      q: 1.2,
      peak: 0.24,
      dur: 0.24,
    });
    this.bus.scheduleTone(ctx, 180, 95, 0.14, 0.12, "triangle", 0.02);
  }

  playWaterSplash(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.bus.scheduleNoiseBurst(ctx, now, {
      filterType: "bandpass",
      freqStart: 1850,
      freqEnd: 780,
      q: 2.6,
      peak: 0.2,
      dur: 0.22,
    });
    this.bus.scheduleTone(ctx, 460, 720, 0.08, 0.09, "sine", 0.03);
    this.bus.scheduleTone(ctx, 620, 960, 0.08, 0.08, "sine", 0.1);
  }

  playHarvest(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Snip-snip metallic shears + leafy rustle
    this.bus.scheduleTone(ctx, 2100, 1450, 0.05, 0.12, "triangle");
    this.bus.scheduleTone(ctx, 2400, 1600, 0.05, 0.12, "triangle", 0.08);
    this.bus.scheduleNoiseBurst(ctx, now + 0.04, {
      filterType: "highpass",
      freqStart: 2200,
      freqEnd: 3800,
      q: 1.5,
      peak: 0.16,
      dur: 0.15,
    });
  }

  playStrainMixed(isNew: boolean): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Blender whir
    this.bus.scheduleNoiseBurst(ctx, now, {
      filterType: "bandpass",
      freqStart: 540,
      freqEnd: 1680,
      q: 2.2,
      peak: 0.22,
      dur: 0.26,
    });
    this.bus.scheduleTone(ctx, 240, 480, 0.2, 0.12, "sawtooth");
    if (isNew) {
      // Discovery fanfare arpeggio
      this.bus.scheduleTone(ctx, 523.25, 523.25, 0.12, 0.13, "triangle", 0.18);
      this.bus.scheduleTone(ctx, 659.25, 659.25, 0.12, 0.13, "triangle", 0.26);
      this.bus.scheduleTone(ctx, 783.99, 1046.5, 0.2, 0.15, "sine", 0.34);
    }
  }

  playPackaged(packageType: "baggie" | "jar"): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (packageType === "jar") {
      // Hollow glass pop
      this.bus.scheduleTone(ctx, 320, 620, 0.09, 0.16, "sine");
      this.bus.scheduleTone(ctx, 980, 820, 0.08, 0.1, "triangle", 0.05);
    } else {
      // Crisp baggie zip/crinkle
      this.bus.scheduleNoiseBurst(ctx, now, {
        filterType: "highpass",
        freqStart: 3200,
        freqEnd: 4600,
        q: 1.8,
        peak: 0.18,
        dur: 0.12,
      });
      this.bus.scheduleTone(ctx, 740, 1120, 0.06, 0.09, "triangle", 0.04);
    }
  }

  playCashRegister(curfewBonus: boolean): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleTone(ctx, 1318.5, 1318.5, 0.09, 0.15, "triangle");
    this.bus.scheduleTone(ctx, 1760, 1760, 0.18, 0.16, "sine", 0.075);
    if (curfewBonus) {
      this.bus.scheduleTone(ctx, 2093, 2093, 0.2, 0.14, "sine", 0.15);
    }
  }

  playMutationPop(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    // Goofy cartoon boing/whoosh
    this.bus.scheduleTone(ctx, 220, 880, 0.18, 0.14, "sine", 0.04);
    this.bus.scheduleTone(ctx, 640, 320, 0.14, 0.1, "triangle", 0.16);
  }

  playRejected(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleTone(ctx, 310, 210, 0.14, 0.13, "sawtooth");
    this.bus.scheduleTone(ctx, 200, 140, 0.16, 0.12, "triangle", 0.1);
  }

  playLootPickup(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleTone(ctx, 440, 660, 0.08, 0.13, "triangle");
    this.bus.scheduleTone(ctx, 660, 990, 0.12, 0.14, "sine", 0.07);
  }

  playAtmChime(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleTone(ctx, 659.25, 659.25, 0.07, 0.12, "sine");
    this.bus.scheduleTone(ctx, 880, 880, 0.07, 0.12, "sine", 0.07);
    this.bus.scheduleTone(ctx, 1318.5, 1318.5, 0.14, 0.13, "sine", 0.14);
  }

  playSkateboardToggle(riding: boolean): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.bus.scheduleTone(ctx, riding ? 160 : 260, riding ? 300 : 120, 0.11, 0.16, "triangle");
    this.bus.scheduleNoiseBurst(ctx, now + 0.02, {
      filterType: "lowpass",
      freqStart: 640,
      freqEnd: 260,
      q: 1.1,
      peak: 0.18,
      dur: 0.14,
    });
  }

  playJump(onSkateboard: boolean): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (onSkateboard) {
      // Crisp tail-pop ollie crack
      this.bus.scheduleNoiseBurst(ctx, now, {
        filterType: "bandpass",
        freqStart: 1600,
        freqEnd: 520,
        q: 2.2,
        peak: 0.24,
        dur: 0.09,
      });
      this.bus.scheduleTone(ctx, 260, 520, 0.1, 0.14, "triangle");
    } else {
      this.bus.scheduleTone(ctx, 190, 340, 0.09, 0.1, "sine");
    }
  }

  playRankUp(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleTone(ctx, 523.25, 523.25, 0.12, 0.15, "triangle");
    this.bus.scheduleTone(ctx, 659.25, 659.25, 0.12, 0.15, "triangle", 0.1);
    this.bus.scheduleTone(ctx, 783.99, 783.99, 0.14, 0.15, "triangle", 0.2);
    this.bus.scheduleTone(ctx, 1046.5, 1046.5, 0.28, 0.17, "sine", 0.3);
  }

  playPoliceChirp(urgent: boolean): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleTone(ctx, 680, urgent ? 1320 : 980, 0.16, urgent ? 0.17 : 0.12, "sawtooth");
    if (urgent) {
      this.bus.scheduleTone(ctx, 1320, 680, 0.18, 0.16, "sawtooth", 0.17);
    }
  }

  playBusted(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleTone(ctx, 360, 160, 0.28, 0.2, "sawtooth");
    this.bus.scheduleTone(ctx, 220, 95, 0.36, 0.22, "triangle", 0.18);
  }

  playSleepChime(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleTone(ctx, 392.0, 392.0, 0.22, 0.12, "sine");
    this.bus.scheduleTone(ctx, 493.88, 493.88, 0.22, 0.11, "sine", 0.12);
    this.bus.scheduleTone(ctx, 587.33, 587.33, 0.32, 0.12, "sine", 0.24);
  }

  // ============================================================================
  // Adaptive Lookahead Music Scheduler
  // ============================================================================

  private scheduleMusicStep(ctx: AudioContext, stepTime: number, stepIndex: number): void {
    const mode = this.getMusicMode();
    if (mode === "off") {
      return;
    }

    if (mode === "wanted") {
      const note = WANTED_BASS[stepIndex % WANTED_BASS.length];
      if (note) {
        this.bus.scheduleMusicNote(ctx, note, stepTime, 0.14, 0.11, "sawtooth");
      }
      if (stepIndex % 4 === 0) {
        this.bus.scheduleNoiseBurst(ctx, stepTime, {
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
        this.bus.scheduleMusicNote(ctx, bass, stepTime, 0.28, 0.12, "triangle");
      }
      if (stepIndex % 4 === 2) {
        this.bus.scheduleNoiseBurst(ctx, stepTime, {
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
      this.bus.scheduleMusicNote(ctx, bass, stepTime, 0.34, 0.09, "sine");
    }
    if (stepIndex % 8 === 0) {
      const chordIdx = Math.floor(stepIndex / 8) % DAY_CHORDS.length;
      const chord = DAY_CHORDS[chordIdx];
      if (chord) {
        for (const freq of chord) {
          this.bus.scheduleMusicNote(ctx, freq, stepTime, 0.85, 0.032, "triangle");
        }
      }
    }
  }

  dispose(): void {
    this.musicActive = false;
    this.bus.dispose();
  }
}
