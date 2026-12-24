import {
  acquireAudioContext,
  disconnectOnEnded,
  subscribeVisibilityChange,
  WebAudioLookaheadScheduler,
} from "../../shared/audio.ts";
import type { BreakMaterial, LevelMusicTheme, WeaponId } from "./config.ts";
import type { SimEvent } from "./simulation.ts";

export type BarMusicMode = "off" | "calm" | "brawl";

export interface HitSoundOptions {
  readonly weaponId: WeaponId;
  readonly sharp: boolean;
  readonly heavy: boolean;
  readonly ko: boolean;
  readonly byPlayer: boolean;
}

// Roadhouse blues-rock bass riff in E minor (Hz)
const CALM_BASS_NOTES: readonly (number | null)[] = [
  82.41,
  null,
  98.0,
  null,
  110.0,
  null,
  98.0,
  null,
  82.41,
  null,
  110.0,
  null,
  123.47,
  null,
  110.0,
  null,
  82.41,
  null,
  98.0,
  null,
  110.0,
  null,
  123.47,
  null,
  110.0,
  null,
  98.0,
  null,
  73.42,
  null,
  82.41,
  null,
];

// Driving aggressive bar-brawl rock riff in E minor pentatonic (Hz)
const BRAWL_BASS_NOTES: readonly (number | null)[] = [
  82.41,
  82.41,
  null,
  98.0,
  110.0,
  null,
  82.41,
  110.0,
  123.47,
  null,
  110.0,
  98.0,
  82.41,
  null,
  73.42,
  82.41,
  82.41,
  82.41,
  null,
  110.0,
  123.47,
  null,
  146.83,
  123.47,
  110.0,
  null,
  98.0,
  82.41,
  73.42,
  82.41,
  98.0,
  null,
];

// 1978 Disco funk octave bassline in A minor (Hz): A2/A3, C3/C4, D3/D4, G2/G3
const DISCO_CALM_BASS_NOTES: readonly (number | null)[] = [
  110.0,
  null,
  220.0,
  null,
  110.0,
  null,
  220.0,
  null,
  130.81,
  null,
  261.63,
  null,
  146.83,
  null,
  293.66,
  null,
  110.0,
  null,
  220.0,
  null,
  98.0,
  null,
  196.0,
  null,
  130.81,
  null,
  261.63,
  null,
  146.83,
  null,
  196.0,
  null,
];

const DISCO_BRAWL_BASS_NOTES: readonly (number | null)[] = [
  110.0, 220.0, 110.0, 220.0, 130.81, 261.63, 130.81, 261.63, 146.83, 293.66, 146.83, 293.66,
  164.81, 329.63, 146.83, 220.0, 110.0, 220.0, 110.0, 220.0, 98.0, 196.0, 110.0, 220.0, 130.81,
  261.63, 146.83, 293.66, 164.81, 329.63, 196.0, 220.0,
];

const DISCO_BRAWL_SYNTH_NOTES: readonly (number | null)[] = [
  440.0,
  null,
  null,
  523.25,
  659.25,
  null,
  523.25,
  null,
  587.33,
  null,
  659.25,
  null,
  783.99,
  null,
  659.25,
  null,
  440.0,
  null,
  523.25,
  null,
  659.25,
  null,
  783.99,
  null,
  880.0,
  null,
  783.99,
  null,
  659.25,
  587.33,
  523.25,
  null,
];

// 1994 Prison industrial pulse & riot bass in D minor / Phrygian (Hz)
const PRISON_CALM_BASS_NOTES: readonly (number | null)[] = [
  73.42,
  null,
  null,
  null,
  73.42,
  null,
  null,
  null,
  65.41,
  null,
  null,
  null,
  73.42,
  null,
  87.31,
  null,
  73.42,
  null,
  null,
  null,
  73.42,
  null,
  null,
  null,
  77.78,
  null,
  null,
  null,
  65.41,
  null,
  73.42,
  null,
];

const PRISON_BRAWL_BASS_NOTES: readonly (number | null)[] = [
  73.42,
  73.42,
  null,
  77.78,
  73.42,
  null,
  87.31,
  77.78,
  73.42,
  73.42,
  null,
  110.0,
  98.0,
  null,
  77.78,
  73.42,
  73.42,
  73.42,
  null,
  77.78,
  87.31,
  null,
  110.0,
  87.31,
  73.42,
  null,
  65.41,
  73.42,
  77.78,
  73.42,
  65.41,
  null,
];

const MASTER_GAIN_LEVEL = 0.64;

function isWoodWeapon(weaponId: WeaponId): boolean {
  return (
    weaponId === "pool-cue" ||
    weaponId === "bar-stool" ||
    weaponId === "wooden-chair" ||
    weaponId === "baseball-bat" ||
    weaponId === "pimp-cane" ||
    weaponId === "nunchucks"
  );
}

function isMetalWeapon(weaponId: WeaponId): boolean {
  return weaponId === "cafeteria-tray" || weaponId === "dumbbell" || weaponId === "police-baton";
}

function isGlassWeapon(weaponId: WeaponId): boolean {
  return weaponId === "beer-bottle" || weaponId === "broken-bottle";
}

function isHeavyWeapon(weaponId: WeaponId): boolean {
  return (
    weaponId === "bar-stool" ||
    weaponId === "wooden-chair" ||
    weaponId === "baseball-bat" ||
    weaponId === "pimp-cane" ||
    weaponId === "dumbbell"
  );
}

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
 * Procedural Web Audio synthesizer & dynamic roadhouse jukebox/brawl engine
 * for Paint the Bar Red. Strictly reuses shared AudioContext when provided
 * and gates all scheduling on `ctx.state === "running"`.
 */
export class BarSoundEngine {
  private ctx: AudioContext | null = null;
  private ownedContext = false;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private berserkHumOsc: OscillatorNode | null = null;
  private berserkHumGain: GainNode | null = null;

  private readonly getSharedContext: (() => AudioContext | null) | undefined;
  private readonly unsubscribeVisibility: () => void;
  private readonly scheduler: WebAudioLookaheadScheduler;

  private musicActive = false;
  private brawlActive = false;
  private berserkActive = false;
  private musicTheme: LevelMusicTheme = "roadhouse";
  private muted = false;
  private pageHidden = typeof document !== "undefined" ? document.hidden : false;
  private disposed = false;

  constructor(getSharedContext?: () => AudioContext | null) {
    this.getSharedContext = getSharedContext;
    this.scheduler = new WebAudioLookaheadScheduler({
      tickMs: 45,
      lookaheadSec: 0.16,
      stepDurationSec: 0.145,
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
        if (this.musicActive && this.ctx && !this.muted && !this.disposed) {
          this.scheduler.start(this.ctx, false);
          if (this.berserkActive && !this.berserkHumOsc && this.ctx.state === "running") {
            this.startBerserkHum(this.ctx);
          }
        }
      }
    });
  }

  getMusicMode(): BarMusicMode {
    if (!this.musicActive || this.disposed) {
      return "off";
    }
    return this.brawlActive ? "brawl" : "calm";
  }

  getMusicTheme(): LevelMusicTheme {
    return this.musicTheme;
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
      this.stopBerserkHum();
    } else if (this.musicActive && this.ctx && !this.pageHidden && !this.disposed) {
      this.scheduler.start(this.ctx, false);
      if (this.berserkActive && !this.berserkHumOsc && this.ctx.state === "running") {
        this.startBerserkHum(this.ctx);
      }
    }
  }

  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
  }

  setMusicState(
    active: boolean,
    brawlActive: boolean,
    berserkActive = this.berserkActive,
    theme: LevelMusicTheme = this.musicTheme,
  ): void {
    this.musicActive = active;
    this.brawlActive = brawlActive;
    this.berserkActive = berserkActive;
    this.musicTheme = theme;

    if (!berserkActive && this.berserkHumOsc) {
      this.stopBerserkHum();
    }

    if (!active || this.muted || this.pageHidden || this.disposed) {
      this.scheduler.stop();
      if (!active) {
        this.stopBerserkHum();
      }
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    if (!this.scheduler.isRunning) {
      this.scheduler.start(ctx, false);
    }
    if (this.berserkActive && !this.berserkHumOsc && ctx.state === "running") {
      this.startBerserkHum(ctx);
    }
  }

  handleEvents(events: readonly SimEvent[]): void {
    for (const event of events) {
      this.handleEvent(event);
    }
  }

  handleEvent(event: SimEvent): void {
    switch (event.type) {
      case "brawlStarted":
        this.playBrawlStarted();
        break;
      case "bossEntered":
        this.playBossEntered();
        break;
      case "swing":
        this.playSwing(event.weaponId, event.heavy, event.comboStep);
        break;
      case "kick":
        this.playKick();
        break;
      case "hit":
        this.playHit({
          weaponId: event.weaponId,
          sharp: event.sharp,
          heavy: event.heavy,
          ko: event.ko,
          byPlayer: event.byPlayer,
        });
        break;
      case "parry":
        this.playParry();
        break;
      case "playerHurt":
        this.playPlayerHurt(event.blocked);
        break;
      case "weaponPickup":
        this.playWeaponPickup(event.fromMooseHead);
        break;
      case "weaponThrow":
        this.playWeaponThrow(event.weaponId);
        break;
      case "weaponBreak":
        this.playWeaponBreak(event.material);
        break;
      case "enemyKo":
        this.playEnemyKo(event.archetype === "boss");
        break;
      case "shockwave":
        this.playShockwave();
        break;
      case "berserkStart":
        this.playBerserkStart();
        break;
      case "berserkEnd":
        this.playBerserkEnd();
        break;
      case "victory":
        this.playVictory();
        break;
      case "defeat":
        this.playDefeat();
        break;
      case "uiMove":
        this.playUiMove();
        break;
      case "uiConfirm":
        this.playUiConfirm();
        break;
      case "uiBack":
        this.playUiBack();
        break;
      case "bloodBurst":
      case "bloodSplatter":
        break;
    }
  }

  // ==========================================================================
  // Synthesized Combat, Environment & UI SFX
  // ==========================================================================

  playSwing(weaponId: WeaponId, heavy: boolean, comboStep = 0): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    const sharp =
      weaponId === "broken-bottle" ||
      weaponId === "kitchen-cleaver" ||
      weaponId === "machete" ||
      weaponId === "katana";
    const heavyProp = isHeavyWeapon(weaponId);
    const dur = heavy ? 0.24 : heavyProp ? 0.2 : 0.14;
    const pitchBoost = 1 + (comboStep % 3) * 0.08;

    const buffer = this.getNoiseBuffer(ctx);
    if (buffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.setValueAtTime(sharp ? 3.2 : 1.7, now);
      const startFreq = (sharp ? 2400 : heavyProp ? 780 : 1250) * pitchBoost;
      const endFreq = sharp ? 620 : heavyProp ? 220 : 340;
      bp.frequency.setValueAtTime(startFreq, now);
      bp.frequency.exponentialRampToValueAtTime(endFreq, now + dur);

      const gain = ctx.createGain();
      const peak = heavy ? 0.34 : 0.22;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peak, now + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      noise.connect(bp);
      bp.connect(gain);
      gain.connect(this.masterGain);
      disconnectOnEnded(noise, [noise, bp, gain]);
      noise.start(now);
      noise.stop(now + dur + 0.02);
    }

    // Subtle tonal whoosh tail for heavy swings, steel blades, or twin-flick nunchucks
    if (weaponId === "nunchucks") {
      this.scheduleNoiseBurst(ctx, buffer, now + 0.06, {
        filterType: "bandpass",
        freqStart: 2200 * pitchBoost,
        freqEnd: 740,
        q: 2.8,
        peak: heavy ? 0.28 : 0.2,
        dur: 0.09,
      });
      this.scheduleTone(ctx, 980 * pitchBoost, 460, 0.08, 0.09, "triangle", 0.05);
    } else if (heavy || sharp) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = sharp ? "triangle" : "sine";
      osc.frequency.setValueAtTime(sharp ? 1320 * pitchBoost : 240, now);
      osc.frequency.exponentialRampToValueAtTime(sharp ? 520 : 88, now + dur * 0.85);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(sharp ? 0.09 : 0.14, now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(g);
      g.connect(this.masterGain);
      disconnectOnEnded(osc, [osc, g]);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    }
  }

  playHit(opts: HitSoundOptions): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    const scale = opts.byPlayer ? 1.0 : 0.55;
    const heavyMult = opts.heavy || opts.ko ? 1.25 : 1.0;

    // 1. Core meaty body thump
    const thump = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thump.type = "sine";
    thump.frequency.setValueAtTime(opts.heavy ? 165 : 195, now);
    thump.frequency.exponentialRampToValueAtTime(38, now + 0.17);
    thumpGain.gain.setValueAtTime(0.0001, now);
    thumpGain.gain.linearRampToValueAtTime(0.32 * scale * heavyMult, now + 0.008);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    thump.connect(thumpGain);
    thumpGain.connect(this.masterGain);
    disconnectOnEnded(thump, [thump, thumpGain]);
    thump.start(now);
    thump.stop(now + 0.2);

    // 2. Material-specific impact layer
    const buffer = this.getNoiseBuffer(ctx);
    if (isGlassWeapon(opts.weaponId)) {
      // Bottle crunch + bright glass tinkle
      this.scheduleNoiseBurst(ctx, buffer, now, {
        filterType: "highpass",
        freqStart: 2800,
        freqEnd: 4600,
        q: 1.8,
        peak: 0.26 * scale,
        dur: 0.15,
      });
      this.scheduleTone(ctx, 2900, 1850, 0.09, 0.11 * scale, "triangle", 0);
    } else if (opts.sharp) {
      // Sharp blade slice + crimson wet rip
      this.scheduleNoiseBurst(ctx, buffer, now, {
        filterType: "bandpass",
        freqStart: 3600,
        freqEnd: 920,
        q: 2.8,
        peak: 0.3 * scale * heavyMult,
        dur: 0.14,
      });
      this.scheduleTone(ctx, 1840, 740, 0.11, 0.12 * scale, "sawtooth", 0);
    } else if (isMetalWeapon(opts.weaponId)) {
      if (opts.weaponId === "cafeteria-tray") {
        // Resonant institutional steel cafeteria-tray CLANG
        this.scheduleNoiseBurst(ctx, buffer, now, {
          filterType: "bandpass",
          freqStart: 2400,
          freqEnd: 980,
          q: 3.1,
          peak: 0.28 * scale * heavyMult,
          dur: 0.16,
        });
        this.scheduleTone(ctx, 680, 610, 0.22, 0.16 * scale * heavyMult, "triangle", 0);
        this.scheduleTone(ctx, 1140, 1020, 0.19, 0.12 * scale * heavyMult, "square", 0.004);
        this.scheduleTone(ctx, 1710, 1520, 0.14, 0.08 * scale, "sine", 0.008);
      } else if (opts.weaponId === "dumbbell") {
        // Heavy cast-iron gym dumbbell crunch + iron ring
        this.scheduleNoiseBurst(ctx, buffer, now, {
          filterType: "lowpass",
          freqStart: 1450,
          freqEnd: 260,
          q: 1.4,
          peak: 0.34 * scale * heavyMult,
          dur: 0.16,
        });
        this.scheduleTone(ctx, 320, 110, 0.18, 0.26 * scale * heavyMult, "triangle", 0);
        this.scheduleTone(ctx, 920, 740, 0.16, 0.12 * scale, "square", 0.005);
      } else {
        // Police nightstick / tactical baton punchy polymer-steel thwack
        this.scheduleNoiseBurst(ctx, buffer, now, {
          filterType: "bandpass",
          freqStart: 1750,
          freqEnd: 480,
          q: 2.5,
          peak: 0.3 * scale * heavyMult,
          dur: 0.12,
        });
        this.scheduleTone(ctx, 560, 195, 0.11, 0.21 * scale * heavyMult, "triangle", 0);
      }
    } else if (isWoodWeapon(opts.weaponId)) {
      // Resonant wooden crack (bat / cue / chair / stool / pimp-cane / nunchucks)
      const isNunchucks = opts.weaponId === "nunchucks";
      const isCane = opts.weaponId === "pimp-cane";
      this.scheduleNoiseBurst(ctx, buffer, now, {
        filterType: "bandpass",
        freqStart: isNunchucks ? 1850 : isCane ? 1220 : 1350,
        freqEnd: isNunchucks ? 620 : 420,
        q: isNunchucks ? 2.8 : 2.2,
        peak: 0.3 * scale * heavyMult,
        dur: isNunchucks ? 0.1 : 0.13,
      });
      this.scheduleTone(
        ctx,
        isNunchucks ? 560 : isCane ? 360 : 420,
        isNunchucks ? 210 : 145,
        0.11,
        0.22 * scale * heavyMult,
        "triangle",
        0,
      );
      if (isNunchucks) {
        this.scheduleTone(ctx, 740, 290, 0.075, 0.14 * scale, "triangle", 0.032);
      }
    } else {
      // Blunt knuckle crunch / slap transient
      this.scheduleNoiseBurst(ctx, buffer, now, {
        filterType: "lowpass",
        freqStart: 1850,
        freqEnd: 340,
        q: 1.0,
        peak: 0.26 * scale * heavyMult,
        dur: 0.11,
      });
    }
  }

  playKick(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;

    // Deep sub-bass boot thump
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = "sine";
    sub.frequency.setValueAtTime(145, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.22);
    subGain.gain.setValueAtTime(0.0001, now);
    subGain.gain.linearRampToValueAtTime(0.42, now + 0.01);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    sub.connect(subGain);
    subGain.connect(this.masterGain);
    disconnectOnEnded(sub, [sub, subGain]);
    sub.start(now);
    sub.stop(now + 0.26);

    // Boot air-kick snap
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
      filterType: "bandpass",
      freqStart: 980,
      freqEnd: 240,
      q: 1.4,
      peak: 0.24,
      dur: 0.14,
    });
  }

  playParry(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    // Bright metallic clang: dual inharmonic steel partials
    this.scheduleTone(ctx, 1380, 1290, 0.26, 0.2, "triangle", 0);
    this.scheduleTone(ctx, 2140, 1980, 0.22, 0.16, "square", 0.005);
    this.scheduleTone(ctx, 3260, 2900, 0.16, 0.09, "sine", 0.01);
  }

  playPlayerHurt(blocked: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    if (blocked) {
      // Crisp guard block thud
      this.scheduleTone(ctx, 310, 120, 0.12, 0.22, "triangle", 0);
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
        filterType: "bandpass",
        freqStart: 1200,
        freqEnd: 460,
        q: 2.0,
        peak: 0.18,
        dur: 0.09,
      });
      return;
    }

    // Low muffled impact when player takes clean hit
    this.scheduleTone(ctx, 125, 42, 0.22, 0.34, "sine", 0);
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
      filterType: "lowpass",
      freqStart: 760,
      freqEnd: 180,
      q: 1.0,
      peak: 0.26,
      dur: 0.16,
    });
  }

  playWeaponPickup(fromMooseHead: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    // Crisp grab clack
    this.scheduleTone(ctx, 340, 520, 0.07, 0.16, "triangle", 0);
    this.scheduleTone(ctx, 520, 680, 0.08, 0.13, "sine", 0.045);

    if (fromMooseHead) {
      // Iconic Moose-Head Machete steel draw shimmer!
      this.scheduleTone(ctx, 1180, 2240, 0.24, 0.15, "sawtooth", 0.03);
      this.scheduleTone(ctx, 1760, 2640, 0.22, 0.12, "triangle", 0.05);
    }
  }

  playWeaponThrow(weaponId: WeaponId): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    const heavy = isHeavyWeapon(weaponId);
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
      filterType: "bandpass",
      freqStart: heavy ? 860 : 1900,
      freqEnd: heavy ? 240 : 480,
      q: 2.4,
      peak: 0.28,
      dur: 0.18,
    });
    this.scheduleTone(ctx, heavy ? 260 : 580, heavy ? 110 : 210, 0.16, 0.12, "triangle", 0);
  }

  playWeaponBreak(material: BreakMaterial): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain || material === "none") {
      return;
    }
    const now = ctx.currentTime;
    const buffer = this.getNoiseBuffer(ctx);

    if (material === "glass") {
      // Sparkling emerald bottle glass shatter!
      this.scheduleNoiseBurst(ctx, buffer, now, {
        filterType: "highpass",
        freqStart: 3200,
        freqEnd: 5400,
        q: 1.5,
        peak: 0.34,
        dur: 0.28,
      });
      const shards = [2850, 3620, 4480, 3190, 5120];
      for (let i = 0; i < shards.length; i += 1) {
        const freq = shards[i] ?? 3200;
        this.scheduleTone(ctx, freq, freq * 0.78, 0.09, 0.08, "triangle", i * 0.024);
      }
      return;
    }

    // Splintering wood crack (chair / stool / cue / bat)
    this.scheduleNoiseBurst(ctx, buffer, now, {
      filterType: "bandpass",
      freqStart: 1650,
      freqEnd: 380,
      q: 1.9,
      peak: 0.34,
      dur: 0.22,
    });
    this.scheduleTone(ctx, 480, 140, 0.12, 0.22, "sawtooth", 0);
    this.scheduleTone(ctx, 320, 95, 0.14, 0.18, "triangle", 0.045);
  }

  playEnemyKo(isBoss: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    // Dramatic heavy KO thud + visceral crunch
    this.scheduleTone(
      ctx,
      isBoss ? 120 : 155,
      32,
      isBoss ? 0.42 : 0.28,
      isBoss ? 0.44 : 0.34,
      "sine",
      0,
    );
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now + 0.02, {
      filterType: "lowpass",
      freqStart: 1450,
      freqEnd: 240,
      q: 1.2,
      peak: isBoss ? 0.36 : 0.26,
      dur: 0.22,
    });
    if (isBoss) {
      this.scheduleTone(ctx, 220, 110, 0.45, 0.18, "sawtooth", 0.05);
      this.scheduleTone(ctx, 330, 165, 0.45, 0.14, "triangle", 0.08);
    }
  }

  playShockwave(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    // Massive resonant bass drop + sweeping shockwave blast
    this.scheduleTone(ctx, 185, 28, 0.56, 0.46, "sine", 0);
    this.scheduleTone(ctx, 310, 62, 0.42, 0.22, "sawtooth", 0.01);
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
      filterType: "bandpass",
      freqStart: 1900,
      freqEnd: 160,
      q: 1.3,
      peak: 0.38,
      dur: 0.44,
    });
  }

  playBerserkStart(): void {
    this.berserkActive = true;
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    // Deep power roar + rising adrenaline chord
    this.scheduleTone(ctx, 82.41, 164.81, 0.46, 0.28, "sawtooth", 0);
    this.scheduleTone(ctx, 123.47, 246.94, 0.46, 0.2, "sawtooth", 0.04);
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
      filterType: "bandpass",
      freqStart: 420,
      freqEnd: 2100,
      q: 1.6,
      peak: 0.26,
      dur: 0.42,
    });
    this.startBerserkHum(ctx);
  }

  playBerserkEnd(): void {
    this.berserkActive = false;
    this.stopBerserkHum();
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    this.scheduleTone(ctx, 220, 82.41, 0.36, 0.16, "triangle", 0);
  }

  playBrawlStarted(theme: LevelMusicTheme = this.musicTheme): void {
    this.brawlActive = true;
    this.musicTheme = theme;
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;

    if (theme === "prison") {
      // Punchy Prison Riot Klaxon / Lockdown Buzzer + steel cell-door slam!
      this.scheduleTone(ctx, 495, 430, 0.22, 0.24, "sawtooth", 0);
      this.scheduleTone(ctx, 622, 540, 0.22, 0.18, "square", 0.01);
      this.scheduleTone(ctx, 495, 420, 0.26, 0.24, "sawtooth", 0.26);
      this.scheduleTone(ctx, 622, 530, 0.26, 0.18, "square", 0.27);
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now + 0.04, {
        filterType: "bandpass",
        freqStart: 1100,
        freqEnd: 260,
        q: 1.8,
        peak: 0.34,
        dur: 0.24,
      });
      // Heavy industrial D5 riot power slam
      for (const freq of [73.42, 110.0, 146.83]) {
        this.scheduleTone(ctx, freq, freq * 0.98, 0.48, 0.17, "sawtooth", 0.14);
      }
      return;
    }

    if (theme === "disco") {
      // 1978 Vinyl turntable rip + bright funk disco horn/synth chord hit!
      this.scheduleTone(ctx, 1650, 210, 0.14, 0.22, "sawtooth", 0);
      this.scheduleTone(ctx, 320, 1180, 0.09, 0.16, "triangle", 0.09);
      for (const freq of [220.0, 261.63, 329.63, 440.0]) {
        this.scheduleTone(ctx, freq, freq, 0.42, 0.13, "sawtooth", 0.16);
      }
      return;
    }

    // Roadhouse: Record-scratch jukebox rip + bottle smash + heavy bar-rock power chord slam!
    this.scheduleTone(ctx, 1480, 190, 0.16, 0.22, "sawtooth", 0);
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now + 0.06, {
      filterType: "highpass",
      freqStart: 3000,
      freqEnd: 4800,
      q: 1.4,
      peak: 0.28,
      dur: 0.2,
    });
    // Heavy E5 rock power chord slam
    for (const freq of [82.41, 123.47, 164.81]) {
      this.scheduleTone(ctx, freq, freq * 0.99, 0.48, 0.16, "sawtooth", 0.12);
    }
  }

  playBossEntered(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    // Menacing low brass/overdriven bar-guitar boss sting
    const sting = [
      { freq: 82.41, delay: 0, dur: 0.32 },
      { freq: 98.0, delay: 0.16, dur: 0.24 },
      { freq: 77.78, delay: 0.3, dur: 0.62 },
    ] as const;
    for (const note of sting) {
      this.scheduleTone(ctx, note.freq, note.freq * 0.98, note.dur, 0.22, "sawtooth", note.delay);
      this.scheduleTone(
        ctx,
        note.freq * 1.5,
        note.freq * 1.48,
        note.dur,
        0.13,
        "square",
        note.delay,
      );
    }
  }

  playVictory(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    // Triumphant roadhouse rock fanfare (E major power resolution)
    const notes = [164.81, 207.65, 246.94, 329.63];
    for (let i = 0; i < notes.length; i += 1) {
      const freq = notes[i] ?? 164.81;
      this.scheduleTone(ctx, freq, freq, 0.55, 0.15, "sawtooth", i * 0.09);
      this.scheduleTone(ctx, freq * 0.5, freq * 0.5, 0.6, 0.14, "triangle", i * 0.09);
    }
  }

  playDefeat(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    // Heavy descending knocked-out cadence
    const notes = [196.0, 164.81, 146.83, 110.0];
    for (let i = 0; i < notes.length; i += 1) {
      const freq = notes[i] ?? 110.0;
      this.scheduleTone(ctx, freq, freq * 0.94, 0.38, 0.16, "triangle", i * 0.13);
    }
  }

  playUiMove(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    this.scheduleTone(ctx, 410, 520, 0.055, 0.11, "triangle", 0);
  }

  playUiConfirm(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    this.scheduleTone(ctx, 440, 523.25, 0.075, 0.14, "triangle", 0);
    this.scheduleTone(ctx, 659.25, 659.25, 0.13, 0.14, "sine", 0.06);
  }

  playUiBack(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    this.scheduleTone(ctx, 440, 349.23, 0.075, 0.13, "triangle", 0);
    this.scheduleTone(ctx, 329.63, 261.63, 0.11, 0.12, "sine", 0.05);
  }

  // ==========================================================================
  // Dynamic 3-Theme Procedural Music Sequencer (Roadhouse, Disco, Prison)
  // ==========================================================================

  private scheduleMusicStep(ctx: AudioContext, stepTime: number, stepIndex: number): void {
    if (!this.masterGain || ctx.state !== "running" || this.muted || this.pageHidden) {
      return;
    }

    if (this.musicTheme === "disco") {
      this.scheduleDiscoStep(ctx, stepTime, stepIndex);
      return;
    }

    if (this.musicTheme === "prison") {
      this.schedulePrisonStep(ctx, stepTime, stepIndex);
      return;
    }

    this.scheduleRoadhouseStep(ctx, stepTime, stepIndex);
  }

  private scheduleRoadhouseStep(ctx: AudioContext, stepTime: number, stepIndex: number): void {
    if (!this.masterGain) {
      return;
    }

    if (!this.brawlActive) {
      // Calm phase: laid-back jukebox roadhouse bass groove + brushed backbeat
      const bassNote = CALM_BASS_NOTES[stepIndex % CALM_BASS_NOTES.length];
      if (bassNote) {
        this.scheduleFilteredNote(ctx, stepTime, bassNote, "triangle", 520, 0.085, 0.24);
      }

      // Soft brushed bar-room pulse on beats 2 & 4
      if (stepIndex % 8 === 4) {
        this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), stepTime, {
          filterType: "bandpass",
          freqStart: 2200,
          freqEnd: 1400,
          q: 1.8,
          peak: 0.032,
          dur: 0.06,
        });
      }
      return;
    }

    // Brawl phase: energetic driving bar-brawl rock drums + crunchy bass riff!
    const energy = this.berserkActive ? 1.25 : 1.0;

    // Kick drum on 0, 6, 8, 14
    const mod16 = stepIndex % 16;
    if (mod16 === 0 || mod16 === 6 || mod16 === 8 || mod16 === 14) {
      this.scheduleKickDrum(ctx, stepTime, 132, 38, 0.18 * energy, 0.12);
    }

    // Punchy rock snare on 4 & 12
    if (mod16 === 4 || mod16 === 12) {
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), stepTime, {
        filterType: "bandpass",
        freqStart: 2100,
        freqEnd: 920,
        q: 1.4,
        peak: 0.12 * energy,
        dur: 0.095,
      });
    } else if (stepIndex % 2 === 0) {
      // Driving 8th-note hi-hat chug
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), stepTime, {
        filterType: "highpass",
        freqStart: 5600,
        freqEnd: 6200,
        q: 1.0,
        peak: 0.038 * energy,
        dur: 0.035,
      });
    }

    // Gritty rock bass / power guitar riff
    const riffNote = BRAWL_BASS_NOTES[stepIndex % BRAWL_BASS_NOTES.length];
    if (riffNote) {
      this.scheduleFilteredNote(
        ctx,
        stepTime,
        riffNote,
        "sawtooth",
        this.berserkActive ? 1550 : 1120,
        0.095 * energy,
        0.13,
      );
    }
  }

  private scheduleDiscoStep(ctx: AudioContext, stepTime: number, stepIndex: number): void {
    if (!this.masterGain) {
      return;
    }

    const mod16 = stepIndex % 16;
    const energy = this.brawlActive ? (this.berserkActive ? 1.25 : 1.0) : 0.72;

    // Signature four-on-the-floor disco kick (0, 4, 8, 12)
    if (mod16 % 4 === 0) {
      this.scheduleKickDrum(ctx, stepTime, 126, 42, 0.16 * energy, 0.11);
    }

    if (!this.brawlActive) {
      // Calm 1978 disco: crisp off-beat hi-hats + bouncy octave funk bassline + light chord stabs
      if (mod16 % 4 === 2) {
        this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), stepTime, {
          filterType: "highpass",
          freqStart: 6600,
          freqEnd: 7400,
          q: 1.2,
          peak: 0.042,
          dur: 0.055,
        });
      }
      const bassNote = DISCO_CALM_BASS_NOTES[stepIndex % DISCO_CALM_BASS_NOTES.length];
      if (bassNote) {
        this.scheduleFilteredNote(ctx, stepTime, bassNote, "triangle", 820, 0.088, 0.16);
      }
      if (mod16 === 4 || mod16 === 10 || mod16 === 14) {
        this.scheduleFilteredNote(ctx, stepTime, 440.0, "sawtooth", 1450, 0.032, 0.09);
        this.scheduleFilteredNote(ctx, stepTime, 523.25, "triangle", 1600, 0.028, 0.09);
      }
      return;
    }

    // Brawl 1978 disco: hyped double-time octave bass, disco clap/snare, 16th hi-hats & bright synth stabs!
    if (mod16 === 4 || mod16 === 12) {
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), stepTime, {
        filterType: "bandpass",
        freqStart: 2500,
        freqEnd: 1200,
        q: 1.6,
        peak: 0.125 * energy,
        dur: 0.085,
      });
    } else if (mod16 % 2 === 1 || mod16 % 4 === 2) {
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), stepTime, {
        filterType: "highpass",
        freqStart: 7000,
        freqEnd: 8200,
        q: 1.1,
        peak: (mod16 % 4 === 2 ? 0.055 : 0.03) * energy,
        dur: mod16 % 4 === 2 ? 0.06 : 0.028,
      });
    }

    const brawlBass = DISCO_BRAWL_BASS_NOTES[stepIndex % DISCO_BRAWL_BASS_NOTES.length];
    if (brawlBass) {
      this.scheduleFilteredNote(
        ctx,
        stepTime,
        brawlBass,
        "sawtooth",
        this.berserkActive ? 1680 : 1240,
        0.086 * energy,
        0.12,
      );
    }

    const synthStab = DISCO_BRAWL_SYNTH_NOTES[stepIndex % DISCO_BRAWL_SYNTH_NOTES.length];
    if (synthStab) {
      this.scheduleFilteredNote(
        ctx,
        stepTime,
        synthStab,
        "triangle",
        this.berserkActive ? 2800 : 2100,
        0.058 * energy,
        0.11,
      );
    }
  }

  private schedulePrisonStep(ctx: AudioContext, stepTime: number, stepIndex: number): void {
    if (!this.masterGain) {
      return;
    }

    const mod16 = stepIndex % 16;

    if (!this.brawlActive) {
      // Calm Cellblock 94: tense low industrial pulse + sparse metallic bar clinks
      const bassNote = PRISON_CALM_BASS_NOTES[stepIndex % PRISON_CALM_BASS_NOTES.length];
      if (bassNote) {
        this.scheduleFilteredNote(ctx, stepTime, bassNote, "triangle", 360, 0.088, 0.28);
      }
      if (stepIndex % 16 === 6 || stepIndex % 32 === 26) {
        // Distant metallic cell-bar clink
        this.scheduleFilteredNote(ctx, stepTime, 1480, "sine", 2600, 0.024, 0.085);
        this.scheduleFilteredNote(ctx, stepTime, 2210, "triangle", 3200, 0.018, 0.07);
      }
      if (mod16 === 12) {
        this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), stepTime, {
          filterType: "bandpass",
          freqStart: 1600,
          freqEnd: 780,
          q: 2.2,
          peak: 0.036,
          dur: 0.065,
        });
      }
      return;
    }

    // Prison Riot Brawl: heavy industrial stomp percussion + metallic clangs + aggressive bass riff
    const energy = this.berserkActive ? 1.25 : 1.0;

    if (mod16 === 0 || mod16 === 3 || mod16 === 4 || mod16 === 8 || mod16 === 11 || mod16 === 12) {
      this.scheduleKickDrum(ctx, stepTime, 118, 34, 0.2 * energy, 0.13);
    }

    if (mod16 === 4 || mod16 === 12) {
      // Industrial metallic snare clang
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), stepTime, {
        filterType: "bandpass",
        freqStart: 1950,
        freqEnd: 620,
        q: 2.1,
        peak: 0.14 * energy,
        dur: 0.11,
      });
      this.scheduleFilteredNote(ctx, stepTime, 860, "square", 1800, 0.042 * energy, 0.08);
    } else if (stepIndex % 2 === 0) {
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), stepTime, {
        filterType: "highpass",
        freqStart: 4800,
        freqEnd: 5600,
        q: 1.4,
        peak: 0.04 * energy,
        dur: 0.035,
      });
    }

    const riotBass = PRISON_BRAWL_BASS_NOTES[stepIndex % PRISON_BRAWL_BASS_NOTES.length];
    if (riotBass) {
      this.scheduleFilteredNote(
        ctx,
        stepTime,
        riotBass,
        "sawtooth",
        this.berserkActive ? 1480 : 980,
        0.105 * energy,
        0.135,
      );
    }

    // Pulsing warning alarm tension stab on beats 1 & 3
    if (mod16 === 0 || mod16 === 8) {
      this.scheduleFilteredNote(
        ctx,
        stepTime,
        mod16 === 0 ? 440 : 466.16,
        "sawtooth",
        1350,
        0.034 * energy,
        0.095,
      );
    }
  }

  private scheduleKickDrum(
    ctx: AudioContext,
    stepTime: number,
    startFreq: number,
    endFreq: number,
    peak: number,
    dur: number,
  ): void {
    if (!this.masterGain) {
      return;
    }
    const kick = ctx.createOscillator();
    const kGain = ctx.createGain();
    kick.type = "sine";
    kick.frequency.setValueAtTime(startFreq, stepTime);
    kick.frequency.exponentialRampToValueAtTime(endFreq, stepTime + dur * 0.9);
    kGain.gain.setValueAtTime(0.0001, stepTime);
    kGain.gain.linearRampToValueAtTime(peak, stepTime + 0.006);
    kGain.gain.exponentialRampToValueAtTime(0.0001, stepTime + dur);
    kick.connect(kGain);
    kGain.connect(this.masterGain);
    disconnectOnEnded(kick, [kick, kGain]);
    kick.start(stepTime);
    kick.stop(stepTime + dur + 0.015);
  }

  private scheduleFilteredNote(
    ctx: AudioContext,
    stepTime: number,
    freq: number,
    type: OscillatorType,
    cutoffHz: number,
    peak: number,
    dur: number,
  ): void {
    if (!this.masterGain) {
      return;
    }
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, stepTime);
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(cutoffHz, stepTime);
    gain.gain.setValueAtTime(0.0001, stepTime);
    gain.gain.linearRampToValueAtTime(peak, stepTime + Math.min(0.014, dur * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, stepTime + dur);
    osc.connect(lp);
    lp.connect(gain);
    gain.connect(this.masterGain);
    disconnectOnEnded(osc, [osc, lp, gain]);
    osc.start(stepTime);
    osc.stop(stepTime + dur + 0.015);
  }

  // ==========================================================================
  // Internal Node & Context Management
  // ==========================================================================

  private startBerserkHum(ctx: AudioContext): void {
    if (!this.masterGain || this.berserkHumOsc || ctx.state !== "running") {
      return;
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(55, now);
    gain.gain.setValueAtTime(0.0001, now);
    rampParamSmooth(gain.gain, 0.055, now, 0.18);
    osc.connect(gain);
    gain.connect(this.masterGain);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    this.berserkHumOsc = osc;
    this.berserkHumGain = gain;
  }

  private stopBerserkHum(): void {
    const osc = this.berserkHumOsc;
    const gain = this.berserkHumGain;
    this.berserkHumOsc = null;
    this.berserkHumGain = null;
    if (!osc || !gain) {
      return;
    }
    const ctx = this.ctx;
    if (ctx && ctx.state === "running") {
      const now = ctx.currentTime;
      rampParamSmooth(gain.gain, 0.0001, now, 0.08);
      try {
        osc.stop(now + 0.1);
      } catch {
        osc.disconnect();
        gain.disconnect();
      }
    } else {
      try {
        osc.stop();
      } catch {
        // Ignore already-stopped oscillator
      }
      osc.disconnect();
      gain.disconnect();
    }
  }

  private syncMasterGain(): void {
    if (!this.ctx || !this.masterGain || this.ctx.state !== "running") {
      return;
    }
    const target = this.muted || this.pageHidden ? 0.0001 : MASTER_GAIN_LEVEL;
    rampParamSmooth(this.masterGain.gain, target, this.ctx.currentTime, 0.03);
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
    this.masterGain.gain.setValueAtTime(
      this.muted || this.pageHidden ? 0.0001 : MASTER_GAIN_LEVEL,
      this.ctx.currentTime,
    );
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
    const length = Math.floor(sampleRate * 0.5);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 0x4b1d2e3f;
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
      t + Math.min(0.014, durationSec * 0.25),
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
      startTime + Math.min(0.012, opts.dur * 0.2),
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
    this.brawlActive = false;
    this.berserkActive = false;
    this.scheduler.stop();
    this.unsubscribeVisibility();
    this.stopBerserkHum();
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
