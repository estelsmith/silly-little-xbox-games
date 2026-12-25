import {
  acquireAudioContext,
  disconnectOnEnded,
  subscribeVisibilityChange,
  WebAudioLookaheadScheduler,
} from "../../shared/audio.ts";
import type { DayPhase, DinoSpeciesId, SimEvent } from "./types.ts";

export type ArkMusicMode = "off" | "explore" | "night" | "combat" | "obelisk";

const MASTER_GAIN_LEVEL = 0.56;

// Gareth-Coker-inspired D minor pentatonic heroic exploration horn & marimba motif
const EXPLORE_HORN: readonly (number | null)[] = [
  146.83,
  null,
  null,
  null,
  220.0,
  null,
  196.0,
  null,
  174.61,
  null,
  null,
  null,
  130.81,
  null,
  146.83,
  null,
  146.83,
  null,
  null,
  null,
  261.63,
  null,
  220.0,
  null,
  196.0,
  null,
  174.61,
  null,
  146.83,
  null,
  null,
  null,
];

const EXPLORE_MARIMBA: readonly (number | null)[] = [
  293.66,
  null,
  349.23,
  440.0,
  null,
  349.23,
  392.0,
  null,
  293.66,
  null,
  329.63,
  349.23,
  null,
  261.63,
  293.66,
  null,
  293.66,
  null,
  440.0,
  523.25,
  null,
  440.0,
  392.0,
  null,
  349.23,
  null,
  329.63,
  293.66,
  null,
  220.0,
  293.66,
  null,
];

// Nocturnal hush pad + sparse cricket shimmer
const NIGHT_PAD: readonly (number | null)[] = [
  110.0,
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  130.81,
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  98.0,
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  110.0,
  null,
  null,
  null,
  null,
  null,
  null,
  null,
];

// Tribal predator combat pulse (driving low brass + toms)
const COMBAT_BASS: readonly (number | null)[] = [
  73.42,
  73.42,
  null,
  87.31,
  73.42,
  null,
  98.0,
  87.31,
  73.42,
  73.42,
  null,
  110.0,
  98.0,
  null,
  87.31,
  65.41,
  73.42,
  73.42,
  null,
  87.31,
  73.42,
  null,
  110.0,
  98.0,
  87.31,
  73.42,
  65.41,
  73.42,
  87.31,
  null,
  65.41,
  null,
];

// Ethereal Alien Obelisk harmonic shimmer chords
const OBELISK_CHORDS: readonly (readonly number[])[] = [
  [220.0, 329.63, 440.0, 659.25],
  [196.0, 293.66, 392.0, 587.33],
  [174.61, 261.63, 349.23, 523.25],
  [220.0, 329.63, 493.88, 659.25],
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
 * Procedural Web Audio synth & adaptive music engine for ARK: Survival Evolved.
 * - Reuses shared `AudioContext` when provided (never closes a shared context).
 * - Gates all SFX, param ramps, and lookahead music scheduling on `ctx.state === "running"`.
 * - Cleans up all transient audio nodes via `disconnectOnEnded()`.
 */
export class ArkAudioEngine {
  private ctx: AudioContext | null = null;
  private ownedContext = false;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private readonly getSharedContext: (() => AudioContext | null) | undefined;
  private readonly unsubscribeVisibility: () => void;
  private readonly scheduler: WebAudioLookaheadScheduler;

  private musicActive = false;
  private dayPhase: DayPhase = "day";
  private inCombat = false;
  private nearObelisk = false;
  private muted = false;
  private pageHidden = typeof document !== "undefined" ? document.hidden : false;
  private disposed = false;
  private resumePending = false;
  private lastSyncedGainMuted: boolean | null = null;

  constructor(getSharedContext?: () => AudioContext | null) {
    this.getSharedContext = getSharedContext;
    this.scheduler = new WebAudioLookaheadScheduler({
      tickMs: 50,
      lookaheadSec: 0.18,
      stepDurationSec: 0.21,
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

  getMusicMode(): ArkMusicMode {
    if (!this.musicActive || this.disposed) {
      return "off";
    }
    if (this.inCombat) {
      return "combat";
    }
    if (this.nearObelisk) {
      return "obelisk";
    }
    if (this.dayPhase === "night") {
      return "night";
    }
    return "explore";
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
      this.triggerResume(ctx);
    } else if (ctx.state === "running") {
      this.syncMasterGainIfNeeded();
      if (this.musicActive && !this.muted && !this.pageHidden && !this.scheduler.isRunning) {
        this.scheduler.start(ctx, false);
      }
    }
  }

  setMusicState(
    active: boolean,
    dayPhase: DayPhase,
    inCombat: boolean,
    nearObelisk: boolean,
  ): void {
    this.musicActive = active;
    this.dayPhase = dayPhase;
    this.inCombat = inCombat;
    this.nearObelisk = nearObelisk;

    if (!active || this.muted || this.pageHidden || this.disposed) {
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
      case "harvest-hit":
        this.playHarvestHit(event.kind, event.depleted);
        break;
      case "punch-bruise":
        this.playPunchBruise();
        break;
      case "weapon-swing":
        this.playWeaponSwing(event.tool);
        break;
      case "projectile-fire":
        this.playProjectileFire(event.kind);
        break;
      case "dino-hit":
        this.playDinoHit(event.species, event.torporHit);
        break;
      case "dino-ko":
        this.playDinoKo(event.species);
        break;
      case "dino-feed":
        this.playDinoFeed(event.narcotic);
        break;
      case "dino-tamed":
        this.playDinoTamed(event.species);
        break;
      case "dino-roar":
        this.playDinoVocal(event.species, event.intense);
        break;
      case "dino-mount":
        this.playDinoMount(event.mounted, event.species);
        break;
      case "player-hurt":
        this.playPlayerHurt(event.venom);
        break;
      case "player-death":
        this.playPlayerDeath();
        break;
      case "drink-water":
        this.playDrinkWater();
        break;
      case "eat-food":
        this.playEatFood();
        break;
      case "craft-item":
        this.playCraftItem();
        break;
      case "place-structure":
        this.playPlaceStructure(event.kind === "campfire");
        break;
      case "level-up":
        this.playLevelUp();
        break;
      case "whistle":
        this.playWhistle(event.order === "follow");
        break;
      case "beacon-descend":
        this.playBeaconDescend();
        break;
      case "beacon-loot":
        this.playBeaconLoot();
        break;
      case "ascension":
        this.playAscension();
        break;
    }
  }

  playUiMove(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 480, 580, 0.045, 0.09, "triangle", 0);
  }

  playUiConfirm(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 523.25, 659.25, 0.07, 0.11, "sine", 0);
    this.scheduleTone(ctx, 783.99, 880, 0.1, 0.1, "sine", 0.055);
  }

  playUiBack(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 440, 310, 0.08, 0.1, "sine", 0);
  }

  private playHarvestHit(kind: string, depleted: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (kind === "boulder" || kind === "beach-stone") {
      // Flint / stone clink
      this.scheduleTone(ctx, 1380, 920, 0.08, 0.14, "triangle", 0);
      this.scheduleTone(ctx, 2120, 1540, 0.055, 0.09, "sine", 0.015);
    } else if (kind === "berry-bush") {
      // Leafy bush rustle
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
        filterType: "highpass",
        freqStart: 2200,
        freqEnd: 3800,
        q: 1.4,
        peak: 0.16,
        dur: 0.14,
      });
    } else {
      // Wood thwack
      this.scheduleTone(ctx, 195, 92, 0.09, 0.17, "triangle", 0);
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
        filterType: "bandpass",
        freqStart: 950,
        freqEnd: 420,
        q: 1.8,
        peak: 0.16,
        dur: 0.09,
      });
    }
    if (depleted) {
      this.scheduleTone(ctx, 140, 62, 0.22, 0.16, "sawtooth", 0.04);
    }
  }

  private playPunchBruise(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 165, 85, 0.11, 0.15, "sawtooth", 0);
  }

  private playWeaponSwing(tool: string): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const pitchBoost = tool === "wooden-spear" ? 1.25 : 1.0;
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
      filterType: "bandpass",
      freqStart: 620 * pitchBoost,
      freqEnd: 1650 * pitchBoost,
      q: 2.0,
      peak: 0.13,
      dur: 0.1,
    });
  }

  private playProjectileFire(kind: string): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (kind === "slingshot" || kind === "stone") {
      this.scheduleTone(ctx, 240, 520, 0.09, 0.14, "triangle", 0);
    } else if (kind === "tranq-arrow") {
      this.scheduleTone(ctx, 320, 740, 0.09, 0.13, "sine", 0);
      this.scheduleTone(ctx, 920, 1280, 0.08, 0.09, "triangle", 0.02);
    } else if (kind === "venom") {
      this.scheduleTone(ctx, 680, 260, 0.14, 0.13, "sawtooth", 0);
    } else {
      // Spear throw whoosh
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
        filterType: "bandpass",
        freqStart: 1200,
        freqEnd: 420,
        q: 2.2,
        peak: 0.18,
        dur: 0.14,
      });
    }
  }

  private playDinoHit(species: DinoSpeciesId, torporHit: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 180, 95, 0.1, 0.16, "triangle", 0);
    if (torporHit) {
      // Purple narcotic chime-bonk
      this.scheduleTone(ctx, 540, 390, 0.14, 0.13, "sine", 0.02);
      this.scheduleTone(ctx, 810, 620, 0.11, 0.09, "triangle", 0.04);
    } else if (species === "trex" || species === "trike") {
      this.scheduleTone(ctx, 110, 68, 0.14, 0.15, "sawtooth", 0.01);
    }
  }

  private playDinoKo(species: DinoSpeciesId): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const heavy = species === "trex" || species === "trike";
    this.scheduleTone(ctx, heavy ? 110 : 155, 42, 0.32, 0.2, "triangle", 0);
    this.scheduleTone(ctx, 520, 330, 0.18, 0.11, "sine", 0.08);
    this.scheduleTone(ctx, 390, 260, 0.22, 0.1, "sine", 0.18);
  }

  private playDinoFeed(narcotic: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (narcotic) {
      this.scheduleTone(ctx, 420, 640, 0.12, 0.12, "sine", 0);
      this.scheduleTone(ctx, 640, 480, 0.14, 0.1, "triangle", 0.09);
    } else {
      this.scheduleTone(ctx, 240, 175, 0.07, 0.13, "triangle", 0);
      this.scheduleTone(ctx, 280, 195, 0.08, 0.12, "triangle", 0.08);
    }
  }

  private playDinoTamed(species: DinoSpeciesId): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    // Triumphant brass fanfare
    this.scheduleTone(ctx, 293.66, 293.66, 0.14, 0.16, "sawtooth", 0);
    this.scheduleTone(ctx, 369.99, 369.99, 0.14, 0.16, "sawtooth", 0.12);
    this.scheduleTone(ctx, 440.0, 440.0, 0.16, 0.17, "triangle", 0.24);
    this.scheduleTone(ctx, 587.33, 587.33, 0.38, 0.18, "sine", 0.36);
    if (species === "trex") {
      this.scheduleTone(ctx, 146.83, 146.83, 0.45, 0.18, "sawtooth", 0.36);
    }
  }

  private playDinoVocal(species: DinoSpeciesId, intense: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    switch (species) {
      case "dodo":
        this.scheduleTone(ctx, 680, 520, 0.09, 0.11, "triangle", 0);
        this.scheduleTone(ctx, 590, 740, 0.08, 0.1, "triangle", 0.09);
        break;
      case "parasaur":
        // Resonant tubular crest honk / sonar ping
        this.scheduleTone(ctx, 310, 460, 0.22, 0.15, "sawtooth", 0);
        if (intense) {
          this.scheduleTone(ctx, 880, 1320, 0.28, 0.11, "sine", 0.06);
        }
        break;
      case "dilophosaur":
        this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
          filterType: "bandpass",
          freqStart: 2400,
          freqEnd: 1100,
          q: 3.2,
          peak: 0.18,
          dur: 0.2,
        });
        this.scheduleTone(ctx, 540, 320, 0.16, 0.12, "sawtooth", 0.02);
        break;
      case "trike":
        this.scheduleTone(ctx, 145, 95, 0.28, 0.19, "sawtooth", 0);
        if (intense) {
          this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now + 0.04, {
            filterType: "lowpass",
            freqStart: 480,
            freqEnd: 140,
            q: 1.5,
            peak: 0.22,
            dur: 0.24,
          });
        }
        break;
      case "raptor":
        this.scheduleTone(ctx, 480, 790, 0.1, 0.14, "sawtooth", 0);
        this.scheduleTone(ctx, 740, 360, 0.12, 0.14, "sawtooth", 0.09);
        break;
      case "trex":
        // Layered earth-shaking sub-bass roar
        this.scheduleTone(ctx, 135, 58, 0.62, 0.24, "sawtooth", 0);
        this.scheduleTone(ctx, 82, 42, 0.68, 0.22, "triangle", 0.03);
        this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now + 0.04, {
          filterType: "bandpass",
          freqStart: 760,
          freqEnd: 240,
          q: 1.4,
          peak: intense ? 0.26 : 0.18,
          dur: 0.55,
        });
        break;
    }
  }

  private playDinoMount(mounted: boolean, species: DinoSpeciesId): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, mounted ? 220 : 340, mounted ? 380 : 190, 0.12, 0.14, "triangle", 0);
    if (mounted) {
      this.playDinoVocal(species, false);
    }
  }

  private playPlayerHurt(venom: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, venom ? 420 : 190, venom ? 170 : 88, 0.18, 0.18, "sawtooth", 0);
  }

  private playPlayerDeath(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 320, 140, 0.35, 0.18, "sawtooth", 0);
    this.scheduleTone(ctx, 180, 75, 0.45, 0.2, "triangle", 0.22);
  }

  private playDrinkWater(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 380, 620, 0.08, 0.11, "sine", 0);
    this.scheduleTone(ctx, 480, 760, 0.09, 0.11, "sine", 0.09);
  }

  private playEatFood(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 290, 210, 0.07, 0.12, "triangle", 0);
    this.scheduleTone(ctx, 330, 240, 0.07, 0.11, "triangle", 0.08);
  }

  private playCraftItem(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 440, 660, 0.08, 0.12, "triangle", 0);
    this.scheduleTone(ctx, 660, 880, 0.11, 0.13, "sine", 0.07);
  }

  private playPlaceStructure(isCampfire: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 160, 95, 0.15, 0.18, "triangle", 0);
    if (isCampfire) {
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime + 0.05, {
        filterType: "bandpass",
        freqStart: 1400,
        freqEnd: 2800,
        q: 1.5,
        peak: 0.14,
        dur: 0.22,
      });
    }
  }

  private playLevelUp(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 440, 440, 0.11, 0.14, "triangle", 0);
    this.scheduleTone(ctx, 554.37, 554.37, 0.11, 0.14, "triangle", 0.09);
    this.scheduleTone(ctx, 659.25, 659.25, 0.13, 0.15, "triangle", 0.18);
    this.scheduleTone(ctx, 880, 880, 0.28, 0.16, "sine", 0.27);
  }

  private playWhistle(isFollow: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (isFollow) {
      this.scheduleTone(ctx, 1480, 2180, 0.12, 0.13, "sine", 0);
      this.scheduleTone(ctx, 1760, 2440, 0.15, 0.13, "sine", 0.11);
    } else {
      this.scheduleTone(ctx, 2100, 1340, 0.16, 0.13, "sine", 0);
    }
  }

  private playBeaconDescend(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 660, 440, 0.28, 0.11, "sine", 0);
    this.scheduleTone(ctx, 990, 660, 0.34, 0.09, "triangle", 0.08);
  }

  private playBeaconLoot(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 587.33, 880, 0.12, 0.14, "sine", 0);
    this.scheduleTone(ctx, 880, 1174.66, 0.2, 0.15, "triangle", 0.09);
  }

  private playAscension(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const notes = [293.66, 440.0, 587.33, 739.99, 880.0, 1174.66];
    for (let i = 0; i < notes.length; i += 1) {
      const freq = notes[i];
      if (freq !== undefined) {
        this.scheduleTone(ctx, freq, freq * 1.01, 0.65, 0.12, "sine", i * 0.09);
      }
    }
  }

  private scheduleMusicStep(ctx: AudioContext, stepTime: number, stepIndex: number): void {
    if (!this.masterGain || ctx.state !== "running") {
      return;
    }
    this.syncMasterGainIfNeeded();

    const mode = this.getMusicMode();
    if (mode === "off") {
      return;
    }

    if (mode === "combat") {
      const bass = COMBAT_BASS[stepIndex % COMBAT_BASS.length];
      if (bass) {
        this.scheduleMusicNote(ctx, bass, stepTime, 0.16, 0.12, "sawtooth");
      }
      if (stepIndex % 2 === 0) {
        this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), stepTime, {
          filterType: "lowpass",
          freqStart: 320,
          freqEnd: 110,
          q: 1.4,
          peak: stepIndex % 4 === 0 ? 0.13 : 0.07,
          dur: 0.08,
        });
      }
      return;
    }

    if (mode === "obelisk") {
      if (stepIndex % 8 === 0) {
        const chordIdx = Math.floor(stepIndex / 8) % OBELISK_CHORDS.length;
        const chord = OBELISK_CHORDS[chordIdx];
        if (chord) {
          for (const freq of chord) {
            this.scheduleMusicNote(ctx, freq, stepTime, 1.35, 0.036, "sine");
          }
        }
      }
      return;
    }

    if (mode === "night") {
      const pad = NIGHT_PAD[stepIndex % NIGHT_PAD.length];
      if (pad) {
        this.scheduleMusicNote(ctx, pad, stepTime, 1.2, 0.06, "sine");
      }
      if (stepIndex % 8 === 5) {
        this.scheduleMusicNote(ctx, 2960, stepTime, 0.05, 0.025, "sine");
        this.scheduleMusicNote(ctx, 3120, stepTime + 0.06, 0.05, 0.022, "sine");
      }
      return;
    }

    // Explore: sweeping pentatonic horn + tropical marimba pulse
    const horn = EXPLORE_HORN[stepIndex % EXPLORE_HORN.length];
    if (horn) {
      this.scheduleMusicNote(ctx, horn, stepTime, 0.58, 0.075, "triangle");
    }
    const marimba = EXPLORE_MARIMBA[stepIndex % EXPLORE_MARIMBA.length];
    if (marimba) {
      this.scheduleMusicNote(ctx, marimba, stepTime, 0.17, 0.045, "sine");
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
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);
    osc.connect(gain);
    gain.connect(this.masterGain);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.02);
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
    const effectivelyMuted = this.muted || this.pageHidden;
    const initialGain = effectivelyMuted ? 0.0001 : MASTER_GAIN_LEVEL;
    if (this.ctx.state === "running") {
      this.masterGain.gain.setValueAtTime(initialGain, this.ctx.currentTime);
      this.lastSyncedGainMuted = effectivelyMuted;
    } else {
      this.masterGain.gain.value = initialGain;
      this.lastSyncedGainMuted = null;
    }
    this.masterGain.connect(this.ctx.destination);
    return this.ctx;
  }

  private triggerResume(ctx: AudioContext): void {
    if (this.resumePending || ctx.state !== "suspended") {
      return;
    }
    this.resumePending = true;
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
      .catch(() => {})
      .finally(() => {
        this.resumePending = false;
      });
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
      this.triggerResume(ctx);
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
    const length = Math.floor(sampleRate * 0.55);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 0x41524b99;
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
    gain.gain.linearRampToValueAtTime(opts.peak, startTime + Math.min(0.015, opts.dur * 0.25));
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
    this.musicActive = false;
    this.scheduler.stop();
    this.scheduler.reset();
    this.unsubscribeVisibility();
    if (this.masterGain) {
      try {
        this.masterGain.disconnect();
      } catch {
        // Ignore disconnect errors during teardown
      }
      this.masterGain = null;
    }
    if (this.ctx) {
      if (this.ownedContext) {
        void this.ctx.close().catch(() => {});
      }
      this.ctx = null;
    }
    this.ownedContext = false;
    this.resumePending = false;
    this.noiseBuffer = null;
  }
}
