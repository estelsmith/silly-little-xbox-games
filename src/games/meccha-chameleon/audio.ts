import { ProceduralAudioBus } from "../../shared/proceduralAudio.ts";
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

/**
 * Procedural Web Audio synthesizer & adaptive game-show music engine for Meccha Chameleon.
 * Reuses a shared AudioContext when provided (never closes it), gates all audio scheduling
 * and AudioParam ramps on `ctx.state === "running"`, and disconnects transient nodes on end.
 */
export class MecchaAudio {
  private readonly bus: ProceduralAudioBus;

  private musicMode: MecchaMusicMode = "off";
  private phaseTimeRemaining = 60;
  private heartbeatIntensity = 0;

  constructor(getSharedContext?: () => AudioContext | null) {
    this.bus = new ProceduralAudioBus({
      getSharedContext,
      masterGain: MASTER_GAIN_LEVEL,
      noise: { durationSec: 0.4, seed: 0x3a91c25b },
      music: {
        tickMs: 45,
        lookaheadSec: 0.18,
        stepDurationSec: 0.175,
        loopSteps: 32,
        isActive: () => this.musicMode !== "off",
        onStep: (ctx, stepTime, stepIndex) => {
          this.scheduleMusicStep(ctx, stepTime, stepIndex);
        },
      },
    });
  }

  getMusicMode(): MecchaMusicMode {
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
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleTone(ctx, 480, 580, 0.045, 0.09, "triangle");
  }

  playUiConfirm(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleTone(ctx, 523.25, 659.25, 0.075, 0.13, "sine");
    this.bus.scheduleTone(ctx, 783.99, 880, 0.12, 0.12, "sine", 0.055);
  }

  playUiBack(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleTone(ctx, 460, 330, 0.085, 0.11, "sine");
  }

  playEyedropper(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    // Tactile suction pop + crystalline ding
    this.bus.scheduleTone(ctx, 320, 960, 0.07, 0.15, "sine");
    this.bus.scheduleTone(ctx, 1180, 1480, 0.09, 0.11, "triangle", 0.055);
  }

  playBrushStroke(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.bus.scheduleNoiseBurst(ctx, now, {
      filterType: "bandpass",
      freqStart: 1400,
      freqEnd: 2400,
      q: 2.2,
      peak: 0.14,
      dur: 0.085,
    });
    this.bus.scheduleTone(ctx, 380, 490, 0.055, 0.06, "sine");
  }

  playPaintFill(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Juicy paint splash + bubbly pitch rise
    this.bus.scheduleNoiseBurst(ctx, now, {
      filterType: "bandpass",
      freqStart: 1900,
      freqEnd: 620,
      q: 2.0,
      peak: 0.22,
      dur: 0.18,
    });
    this.bus.scheduleTone(ctx, 260, 640, 0.12, 0.13, "sine", 0.02);
    this.bus.scheduleTone(ctx, 520, 820, 0.1, 0.1, "triangle", 0.08);
  }

  playPoseSwitch(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    // Springy mannequin stretch/boing
    this.bus.scheduleTone(ctx, 220, 560, 0.11, 0.14, "triangle");
    this.bus.scheduleTone(ctx, 540, 410, 0.08, 0.09, "sine", 0.075);
  }

  playWallStick(stuck: boolean): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    if (stuck) {
      // Suction-cup splat!
      this.bus.scheduleTone(ctx, 180, 620, 0.09, 0.17, "sine");
      this.bus.scheduleTone(ctx, 640, 290, 0.06, 0.11, "triangle", 0.06);
    } else {
      // Pop-off release
      this.bus.scheduleTone(ctx, 420, 190, 0.09, 0.14, "sine");
    }
  }

  playWhistleTaunt(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    // Jaunty rising-and-dipping slide whistle
    this.bus.scheduleTone(ctx, 740, 1520, 0.16, 0.15, "sine");
    this.bus.scheduleTone(ctx, 1520, 1180, 0.11, 0.13, "sine", 0.16);
    this.bus.scheduleTone(ctx, 1180, 1760, 0.16, 0.14, "sine", 0.27);
  }

  playShotgunFire(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Punchy paint-cannon boom + rainbow sparkle tail
    this.bus.scheduleNoiseBurst(ctx, now, {
      filterType: "lowpass",
      freqStart: 2400,
      freqEnd: 260,
      q: 1.1,
      peak: 0.34,
      dur: 0.24,
    });
    this.bus.scheduleTone(ctx, 195, 58, 0.2, 0.24, "sawtooth");
    this.bus.scheduleTone(ctx, 980, 1560, 0.14, 0.09, "triangle", 0.04);
  }

  playShotMiss(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Wet paint splat + comedic downward sad-honk
    this.bus.scheduleNoiseBurst(ctx, now + 0.03, {
      filterType: "bandpass",
      freqStart: 1200,
      freqEnd: 420,
      q: 2.5,
      peak: 0.18,
      dur: 0.15,
    });
    this.bus.scheduleTone(ctx, 340, 210, 0.16, 0.12, "triangle", 0.08);
  }

  playChameleonSpotted(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    // Bright party-horn gotcha chime!
    this.bus.scheduleTone(ctx, 523.25, 783.99, 0.1, 0.17, "triangle");
    this.bus.scheduleTone(ctx, 783.99, 1046.5, 0.14, 0.17, "sine", 0.08);
    this.bus.scheduleTone(ctx, 1046.5, 1318.5, 0.22, 0.16, "sine", 0.17);
  }

  playSonarPing(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleTone(ctx, 1320, 1320, 0.28, 0.14, "sine");
    this.bus.scheduleTone(ctx, 1760, 1760, 0.22, 0.09, "sine", 0.14);
  }

  playBuriedBuzz(): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    this.bus.scheduleTone(ctx, 170, 145, 0.11, 0.14, "sawtooth");
    this.bus.scheduleTone(ctx, 150, 125, 0.12, 0.13, "sawtooth", 0.12);
  }

  playRevealFanfare(won: boolean): void {
    const ctx = this.bus.getRunningContext();
    if (!ctx) return;
    if (won) {
      this.bus.scheduleTone(ctx, 523.25, 523.25, 0.12, 0.16, "triangle");
      this.bus.scheduleTone(ctx, 659.25, 659.25, 0.12, 0.16, "triangle", 0.1);
      this.bus.scheduleTone(ctx, 783.99, 783.99, 0.14, 0.16, "triangle", 0.2);
      this.bus.scheduleTone(ctx, 1046.5, 1046.5, 0.34, 0.18, "sine", 0.31);
    } else {
      this.bus.scheduleTone(ctx, 440, 392, 0.16, 0.15, "triangle");
      this.bus.scheduleTone(ctx, 370, 330, 0.18, 0.15, "triangle", 0.15);
      this.bus.scheduleTone(ctx, 311.13, 246.94, 0.32, 0.16, "sine", 0.32);
    }
  }

  // ============================================================================
  // Adaptive Lookahead Music Scheduler
  // ============================================================================

  private scheduleMusicStep(ctx: AudioContext, stepTime: number, stepIndex: number): void {
    if (this.musicMode === "off") {
      return;
    }

    if (this.musicMode === "prep") {
      const lead = PREP_MELODY[stepIndex % PREP_MELODY.length];
      if (lead) {
        this.bus.scheduleMusicNote(ctx, lead, stepTime, 0.13, 0.065, "triangle");
      }
      const bass = PREP_BASS[stepIndex % PREP_BASS.length];
      if (bass) {
        this.bus.scheduleMusicNote(ctx, bass, stepTime, 0.26, 0.085, "sine");
      }
      if (this.phaseTimeRemaining <= 10 && stepIndex % 4 === 0) {
        this.bus.scheduleMusicNote(ctx, 1046.5, stepTime, 0.05, 0.05, "sine");
      }
      return;
    }

    if (this.musicMode === "hunt") {
      const pizz = HUNT_PIZZ[stepIndex % HUNT_PIZZ.length];
      if (pizz) {
        this.bus.scheduleMusicNote(ctx, pizz, stepTime, 0.12, 0.08, "triangle");
      }
      // Subtle low heartbeat thump scaled by proximity to AI Seeker
      if (this.heartbeatIntensity > 0.08) {
        const beatMod = this.heartbeatIntensity > 0.65 ? 4 : 8;
        if (stepIndex % beatMod === 0) {
          const vol = 0.06 + this.heartbeatIntensity * 0.16;
          this.bus.scheduleMusicNote(ctx, 64, stepTime, 0.11, vol, "sine");
          this.bus.scheduleMusicNote(ctx, 54, stepTime + 0.11, 0.09, vol * 0.72, "sine");
        }
      }
      if (this.phaseTimeRemaining <= 10 && stepIndex % 2 === 0) {
        this.bus.scheduleNoiseBurst(ctx, stepTime, {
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
          this.bus.scheduleMusicNote(ctx, freq, stepTime, 0.9, 0.036, "triangle");
        }
      }
    }
  }

  dispose(): void {
    this.musicMode = "off";
    this.bus.dispose();
  }
}
