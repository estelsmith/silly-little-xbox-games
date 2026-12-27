import {
  acquireAudioContext,
  disconnectOnEnded,
  subscribeVisibilityChange,
  WebAudioLookaheadScheduler,
} from "../../shared/audio.ts";
import { type AudioBufferDecoder, SoundBank } from "../../shared/soundAssets.ts";
import { AUDIO_ASSET_LIST } from "./assets/audio.generated.ts";
import type { DayPhase, DinoSpeciesId, SimEvent, WhistleOrder } from "./types.ts";

export type ArkMusicMode = "off" | "title" | "explore" | "night" | "combat" | "obelisk";

export interface ArkAudioEnvironmentState {
  readonly beachWeight: number;
  readonly jungleWeight: number;
  readonly isNight: boolean;
  readonly campfireDistance: number;
  readonly obeliskDistance: number;
  readonly active: boolean;
}

export interface ArkAudioEngineOptions {
  readonly loader?: AudioBufferDecoder;
}

const PROCEDURAL_MASTER_GAIN = 0.56;
const BANK_MASTER_GAIN = 0.85;
const BANK_MUSIC_GAIN = 0.42;
const BANK_SFX_GAIN = 0.92;
const BANK_REVERB_WET = 0.14;

const CAMPFIRE_MAX_DIST_M = 14;
const OBELISK_MAX_DIST_M = 32;

const MUSIC_CLIP_BY_MODE: Readonly<
  Record<Exclude<ArkMusicMode, "off">, { readonly clipId: string; readonly fadeSec: number }>
> = {
  title: { clipId: "music-title", fadeSec: 1.4 },
  explore: { clipId: "music-explore", fadeSec: 1.8 },
  night: { clipId: "music-night", fadeSec: 2.0 },
  combat: { clipId: "music-combat", fadeSec: 0.65 },
  obelisk: { clipId: "music-obelisk", fadeSec: 1.6 },
};

const DINO_VOCAL_CLIP_BY_SPECIES: Readonly<Record<DinoSpeciesId, string>> = {
  dodo: "dino-dodo",
  parasaur: "dino-parasaur",
  dilophosaur: "dino-dilo-hiss",
  trike: "dino-trike",
  raptor: "dino-raptor",
  trex: "dino-trex-roar",
};

type EnvLoopId =
  "amb-beach-waves" | "amb-jungle-day" | "amb-jungle-night" | "loop-campfire" | "loop-obelisk-hum";

interface EnvLoopCacheEntry {
  initialized: boolean;
  active: boolean;
  gain: number;
}

const ENV_LOOP_GAIN_EPSILON = 0.008;

const ENV_LOOP_IDS: readonly EnvLoopId[] = [
  "amb-beach-waves",
  "amb-jungle-day",
  "amb-jungle-night",
  "loop-campfire",
  "loop-obelisk-hum",
];

const GROUP_CLIP_IDS: Readonly<Record<string, readonly string[]>> = {
  "harvest-wood": ["harvest-wood-1", "harvest-wood-2"],
  "harvest-stone": ["harvest-stone-1", "harvest-stone-2"],
  "step-sand": ["step-sand-1", "step-sand-2"],
};

// Gareth-Coker-inspired D minor pentatonic heroic exploration horn & marimba fallback motif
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

const OBELISK_CHORDS: readonly (readonly number[])[] = [
  [220.0, 329.63, 440.0, 659.25],
  [196.0, 293.66, 392.0, 587.33],
  [174.61, 261.63, 349.23, 523.25],
  [220.0, 329.63, 493.88, 659.25],
];

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.max(min, Math.min(max, value));
}

function clampPan(pan: number | undefined): number | undefined {
  if (pan === undefined || !Number.isFinite(pan) || pan === 0) {
    return undefined;
  }
  return clamp(pan, -0.8, 0.8);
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
 * Sample-backed adaptive Web Audio engine for ARK: Survival Evolved.
 * - Plays all 49 compiled MP3 clips (`music-*`, `amb-*`, `loop-*`, `stinger-*`, dino vocals,
 *   harvesting/weapon/footstep/UI foley) through shared `SoundBank`.
 * - Falls back seamlessly to lightweight procedural Web Audio synth while buffers decode or in
 *   headless unit tests without fetch/decode.
 * - Reuses shared `AudioContext` when provided (NEVER closes a shared context).
 * - Gates every playback, AudioParam ramp, loop update, and music tick on `ctx.state === "running"`.
 */
export class ArkAudioEngine {
  private ctx: AudioContext | null = null;
  private ownedContext = false;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private bankAttached = false;
  private preloadStarted = false;

  private readonly soundBank: SoundBank;
  private readonly getSharedContext: (() => AudioContext | null) | undefined;
  private readonly unsubscribeVisibility: () => void;
  private readonly scheduler: WebAudioLookaheadScheduler;

  private musicActive = false;
  private dayPhase: DayPhase = "day";
  private inCombat = false;
  private nearObelisk = false;
  private isTitle = false;
  private musicStateSynced = false;
  private lastEnvState: ArkAudioEnvironmentState | null = null;
  private readonly envLoopCache: Record<EnvLoopId, EnvLoopCacheEntry> = {
    "amb-beach-waves": { initialized: false, active: false, gain: 0 },
    "amb-jungle-day": { initialized: false, active: false, gain: 0 },
    "amb-jungle-night": { initialized: false, active: false, gain: 0 },
    "loop-campfire": { initialized: false, active: false, gain: 0 },
    "loop-obelisk-hum": { initialized: false, active: false, gain: 0 },
  };
  private muted = false;
  private pageHidden = typeof document !== "undefined" ? document.hidden : false;
  private disposed = false;
  private resumePending = false;
  private lastSyncedGainMuted: boolean | null = null;

  constructor(getSharedContext?: () => AudioContext | null, options: ArkAudioEngineOptions = {}) {
    this.getSharedContext = getSharedContext;
    this.soundBank = new SoundBank(AUDIO_ASSET_LIST, {
      ...(options.loader !== undefined ? { loader: options.loader } : {}),
      masterGain: BANK_MASTER_GAIN,
      musicGain: BANK_MUSIC_GAIN,
      sfxGain: BANK_SFX_GAIN,
      reverbWet: BANK_REVERB_WET,
      enableCompressor: true,
    });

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
      this.resetEnvLoopCache();
      this.musicStateSynced = false;
      this.soundBank.setSuspended(hidden || this.muted);
      if (hidden) {
        this.scheduler.stop();
        this.syncMasterGain();
        this.stopAllEnvironmentLoops();
      } else {
        this.syncMasterGain();
        if (this.ctx && this.ctx.state === "running" && !this.muted && !this.disposed) {
          this.syncMusicPlayback(this.ctx);
          this.musicStateSynced = true;
          if (this.lastEnvState) {
            this.applyEnvironmentLoops(this.lastEnvState);
          }
        }
      }
    });
  }

  getMusicMode(): ArkMusicMode {
    if (!this.musicActive || this.disposed) {
      return "off";
    }
    if (this.isTitle) {
      return "title";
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
    this.resetEnvLoopCache();
    this.musicStateSynced = false;
    this.soundBank.setBusVolumes({ master: muted ? 0 : BANK_MASTER_GAIN });
    this.soundBank.setSuspended(muted || this.pageHidden);
    this.syncMasterGain();

    if (muted) {
      this.scheduler.stop();
      this.stopAllEnvironmentLoops();
      return;
    }

    if (this.ctx && this.ctx.state === "running" && !this.pageHidden && !this.disposed) {
      this.attachSoundBankIfRunning(this.ctx);
      this.syncMusicPlayback(this.ctx);
      this.musicStateSynced = true;
      if (this.lastEnvState) {
        this.applyEnvironmentLoops(this.lastEnvState);
      }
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
      this.attachSoundBankIfRunning(ctx);
      this.syncMasterGainIfNeeded();
      this.syncMusicPlayback(ctx);
      if (this.lastEnvState) {
        this.applyEnvironmentLoops(this.lastEnvState);
      }
    }
  }

  setMusicState(
    active: boolean,
    dayPhase: DayPhase,
    inCombat: boolean,
    nearObelisk: boolean,
    isTitle = false,
  ): void {
    const unchanged =
      this.musicActive === active &&
      this.dayPhase === dayPhase &&
      this.inCombat === inCombat &&
      this.nearObelisk === nearObelisk &&
      this.isTitle === isTitle;

    if (unchanged && this.musicStateSynced) {
      return;
    }

    this.musicActive = active;
    this.dayPhase = dayPhase;
    this.inCombat = inCombat;
    this.nearObelisk = nearObelisk;
    this.isTitle = isTitle;

    if (!active || this.muted || this.pageHidden || this.disposed) {
      this.scheduler.stop();
      if (this.bankAttached) {
        this.soundBank.setMusicTrack(null, 0.35);
      }
      this.musicStateSynced = true;
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== "running") {
      this.scheduler.stop();
      this.musicStateSynced = false;
      return;
    }
    this.attachSoundBankIfRunning(ctx);
    this.syncMasterGainIfNeeded();
    this.syncMusicPlayback(ctx);
    this.musicStateSynced = true;
  }

  syncEnvironmentLoops(env: ArkAudioEnvironmentState): void {
    this.lastEnvState = env;
    if (this.disposed) {
      return;
    }
    if (!env.active || this.muted || this.pageHidden) {
      this.stopAllEnvironmentLoops();
      return;
    }
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") {
      this.resetEnvLoopCache();
      return;
    }
    this.attachSoundBankIfRunning(ctx);
    this.applyEnvironmentLoops(env);
  }

  handleEvents(events: readonly SimEvent[], spatialPan?: number): void {
    for (const event of events) {
      this.handleEvent(event, spatialPan);
    }
  }

  handleEvent(event: SimEvent, spatialPan?: number): void {
    const pan = clampPan(spatialPan);
    switch (event.type) {
      case "harvest-hit":
        this.playHarvestHit(event.kind, event.depleted);
        break;
      case "carcass-harvest":
        this.playHarvest("carcass");
        break;
      case "punch-bruise":
        this.playPunchBruise();
        break;
      case "weapon-swing":
        this.playWeaponSwing(event.tool);
        break;
      case "projectile-fire":
        this.playProjectileFire(event.kind, pan);
        break;
      case "dino-hit":
        this.playDinoHit(event.species, event.torporHit, pan);
        break;
      case "dino-ko":
        this.playDinoKo(event.species, pan);
        break;
      case "dino-feed":
        this.playDinoFeed(event.narcotic);
        break;
      case "dino-tamed":
        this.playTameComplete();
        break;
      case "dino-roar":
        this.playDinoVocal(event.species, event.intense, pan);
        break;
      case "dino-mount":
        this.playDinoMount(event.mounted, event.species, pan);
        break;
      case "dino-died":
        this.playDinoDied(event.tamed, pan);
        break;
      case "bola-trap":
        this.playBolaTrap(pan);
        break;
      case "boss-summon":
        this.playBossSummon(pan);
        break;
      case "boss-defeated":
        this.playBossDefeated();
        break;
      case "player-hurt":
        this.playPlayerHurt(event.venom);
        break;
      case "fall-damage":
        this.playFallDamage(event.amount);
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
        this.playWhistle(event.order);
        break;
      case "beacon-descend":
        this.playBeaconDescend(pan);
        break;
      case "beacon-loot":
        this.playBeaconLoot(pan);
        break;
      case "ascension":
        this.playAscension();
        break;
      case "footstep":
        this.playFootstep(event.surface, event.mounted);
        break;
    }
  }

  playFootstep(surface: "sand" | "dirt" | "water", mounted: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;

    if (mounted) {
      if (
        this.tryBankClip("dino-stomp", {
          rateJitter: 0.07,
          cooldownSec: 0.14,
          sendToReverb: 0.12,
        })
      ) {
        return;
      }
      this.scheduleTone(ctx, 92, 42, 0.14, 0.16, "triangle", 0);
      return;
    }

    if (surface === "water") {
      if (
        this.tryBankClip("step-water", {
          rateJitter: 0.08,
          cooldownSec: 0.12,
          sendToReverb: 0.1,
        })
      ) {
        return;
      }
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
        filterType: "bandpass",
        freqStart: 1400,
        freqEnd: 2600,
        q: 1.4,
        peak: 0.12,
        dur: 0.11,
      });
      return;
    }

    if (
      this.tryBankGroup("step-sand", {
        rate: surface === "dirt" ? 0.92 : 1.02,
        rateJitter: 0.08,
        cooldownSec: 0.12,
        sendToReverb: 0.06,
      })
    ) {
      return;
    }
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
      filterType: "bandpass",
      freqStart: surface === "dirt" ? 680 : 1200,
      freqEnd: surface === "dirt" ? 340 : 720,
      q: 1.5,
      peak: 0.08,
      dur: 0.07,
    });
  }

  playDiloSpit(pan?: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const clampedPan = clampPan(pan);
    if (
      this.tryBankClip("venom-splash", {
        ...(clampedPan !== undefined ? { pan: clampedPan } : {}),
        rateJitter: 0.06,
        sendToReverb: 0.14,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 680, 260, 0.14, 0.13, "sawtooth", 0);
  }

  playBolaThrow(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (
      this.tryBankClip("bola-throw", {
        rateJitter: 0.05,
        cooldownSec: 0.12,
        sendToReverb: 0.1,
      })
    ) {
      return;
    }
    const now = ctx.currentTime;
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
      filterType: "bandpass",
      freqStart: 540,
      freqEnd: 1320,
      q: 2.4,
      peak: 0.14,
      dur: 0.16,
    });
  }

  playWhistle(order: WhistleOrder): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const clipId = order === "follow" ? "whistle-follow" : "whistle-stay";
    if (
      this.tryBankClip(clipId, {
        sendToReverb: 0.28,
        cooldownSec: 0.15,
      })
    ) {
      return;
    }
    if (order === "follow") {
      this.scheduleTone(ctx, 1480, 2180, 0.12, 0.13, "sine", 0);
      this.scheduleTone(ctx, 1760, 2440, 0.15, 0.13, "sine", 0.11);
    } else {
      this.scheduleTone(ctx, 2100, 1340, 0.16, 0.13, "sine", 0);
    }
  }

  playHarvest(material: "wood" | "stone" | "bush" | "carcass"): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;

    if (material === "stone") {
      if (
        this.tryBankGroup("harvest-stone", {
          rateJitter: 0.06,
          cooldownSec: 0.07,
          sendToReverb: 0.12,
        })
      ) {
        return;
      }
      this.scheduleTone(ctx, 1380, 920, 0.08, 0.14, "triangle", 0);
      this.scheduleTone(ctx, 2120, 1540, 0.055, 0.09, "sine", 0.015);
      return;
    }

    if (material === "bush") {
      if (
        this.tryBankClip("harvest-bush", {
          rateJitter: 0.07,
          cooldownSec: 0.07,
          sendToReverb: 0.08,
        })
      ) {
        return;
      }
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
        filterType: "highpass",
        freqStart: 2200,
        freqEnd: 3800,
        q: 1.4,
        peak: 0.16,
        dur: 0.14,
      });
      return;
    }

    if (material === "carcass") {
      if (
        this.tryBankClip("hit-flesh", {
          rate: 0.92,
          rateJitter: 0.07,
          cooldownSec: 0.07,
          sendToReverb: 0.08,
        })
      ) {
        return;
      }
      this.scheduleTone(ctx, 165, 86, 0.1, 0.15, "triangle", 0);
      return;
    }

    if (
      this.tryBankGroup("harvest-wood", {
        rateJitter: 0.06,
        cooldownSec: 0.07,
        sendToReverb: 0.1,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 195, 92, 0.09, 0.17, "triangle", 0);
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
      filterType: "bandpass",
      freqStart: 950,
      freqEnd: 420,
      q: 1.8,
      peak: 0.16,
      dur: 0.09,
    });
  }

  playTameComplete(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (
      this.tryBankClip("stinger-tame-complete", {
        duckMusic: 0.4,
        sendToReverb: 0.2,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 293.66, 293.66, 0.14, 0.16, "sawtooth", 0);
    this.scheduleTone(ctx, 369.99, 369.99, 0.14, 0.16, "sawtooth", 0.12);
    this.scheduleTone(ctx, 440.0, 440.0, 0.16, 0.17, "triangle", 0.24);
    this.scheduleTone(ctx, 587.33, 587.33, 0.38, 0.18, "sine", 0.36);
  }

  playUiMove(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (this.tryBankClip("ui-click", { sendToReverb: 0, cooldownSec: 0.03 })) {
      return;
    }
    this.scheduleTone(ctx, 480, 580, 0.045, 0.09, "triangle", 0);
  }

  playUiConfirm(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (this.tryBankClip("ui-confirm", { sendToReverb: 0, cooldownSec: 0.04 })) {
      return;
    }
    this.scheduleTone(ctx, 523.25, 659.25, 0.07, 0.11, "sine", 0);
    this.scheduleTone(ctx, 783.99, 880, 0.1, 0.1, "sine", 0.055);
  }

  playUiBack(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (this.tryBankClip("ui-back", { sendToReverb: 0, cooldownSec: 0.04 })) {
      return;
    }
    this.scheduleTone(ctx, 440, 310, 0.08, 0.1, "sine", 0);
  }

  getLoadedClipCount(): number {
    return this.soundBank.getLoadedCount();
  }

  getTotalClipCount(): number {
    return this.soundBank.getTotalCount();
  }

  private playHarvestHit(kind: string, depleted: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (kind === "boulder" || kind === "beach-stone") {
      this.playHarvest("stone");
    } else if (kind === "berry-bush") {
      this.playHarvest("bush");
    } else {
      this.playHarvest("wood");
    }
    if (depleted) {
      if (
        !this.tryBankClip("build-snap", {
          rate: 0.78,
          gain: 0.75,
          sendToReverb: 0.16,
        })
      ) {
        this.scheduleTone(ctx, 140, 62, 0.22, 0.16, "sawtooth", 0.04);
      }
    }
  }

  private playPunchBruise(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (
      this.tryBankClip("club-bonk", {
        rate: 1.08,
        gain: 0.85,
        sendToReverb: 0.08,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 165, 85, 0.11, 0.15, "sawtooth", 0);
  }

  private playWeaponSwing(tool: string): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (tool === "bola") {
      this.playBolaThrow();
      return;
    }
    if (tool === "wooden-spear") {
      if (
        this.tryBankClip("spear-thrust", {
          rateJitter: 0.06,
          cooldownSec: 0.06,
          sendToReverb: 0.08,
        })
      ) {
        return;
      }
    } else if (
      this.tryBankClip("melee-swing", {
        rateJitter: 0.07,
        cooldownSec: 0.06,
        sendToReverb: 0.08,
      })
    ) {
      return;
    }
    const pitchBoost = tool === "wooden-spear" ? 1.25 : 1.0;
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
      filterType: "bandpass",
      freqStart: 620 * pitchBoost,
      freqEnd: 1650 * pitchBoost,
      q: 2.0,
      peak: 0.13,
      dur: 0.1,
    });
  }

  private playProjectileFire(kind: string, pan?: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (kind === "venom") {
      this.playDiloSpit(pan);
      return;
    }
    if (kind === "bola") {
      this.playBolaThrow();
      return;
    }
    if (kind === "slingshot" || kind === "stone") {
      if (
        this.tryBankClip("slingshot-fire", {
          rateJitter: 0.06,
          sendToReverb: 0.08,
        })
      ) {
        return;
      }
      this.scheduleTone(ctx, 240, 520, 0.09, 0.14, "triangle", 0);
      return;
    }
    if (kind === "tranq-arrow") {
      if (
        this.tryBankClip("bow-release", {
          rateJitter: 0.05,
          sendToReverb: 0.1,
        })
      ) {
        return;
      }
      this.scheduleTone(ctx, 320, 740, 0.09, 0.13, "sine", 0);
      this.scheduleTone(ctx, 920, 1280, 0.08, 0.09, "triangle", 0.02);
      return;
    }
    if (
      this.tryBankClip("spear-thrust", {
        rateJitter: 0.05,
        sendToReverb: 0.1,
      })
    ) {
      return;
    }
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
      filterType: "bandpass",
      freqStart: 1200,
      freqEnd: 420,
      q: 2.2,
      peak: 0.18,
      dur: 0.14,
    });
  }

  private playDinoHit(species: DinoSpeciesId, torporHit: boolean, pan?: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const clipId = torporHit ? "club-bonk" : "hit-flesh";
    if (
      this.tryBankClip(clipId, {
        ...(pan !== undefined ? { pan } : {}),
        rate: species === "trex" || species === "trike" ? 0.9 : 1.0,
        rateJitter: 0.06,
        cooldownSec: 0.06,
        sendToReverb: 0.1,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 180, 95, 0.1, 0.16, "triangle", 0);
    if (torporHit) {
      this.scheduleTone(ctx, 540, 390, 0.14, 0.13, "sine", 0.02);
      this.scheduleTone(ctx, 810, 620, 0.11, 0.09, "triangle", 0.04);
    } else if (species === "trex" || species === "trike") {
      this.scheduleTone(ctx, 110, 68, 0.14, 0.15, "sawtooth", 0.01);
    }
  }

  private playDinoKo(species: DinoSpeciesId, pan?: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const heavy = species === "trex" || species === "trike";
    if (
      this.tryBankClip("dino-ko-thud", {
        ...(pan !== undefined ? { pan } : {}),
        rate: heavy ? 0.86 : 1.04,
        sendToReverb: 0.18,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, heavy ? 110 : 155, 42, 0.32, 0.2, "triangle", 0);
    this.scheduleTone(ctx, 520, 330, 0.18, 0.11, "sine", 0.08);
    this.scheduleTone(ctx, 390, 260, 0.22, 0.1, "sine", 0.18);
  }

  private playDinoFeed(narcotic: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (
      this.tryBankClip("dino-eat-crunch", {
        rate: narcotic ? 1.12 : 1.0,
        rateJitter: 0.05,
        cooldownSec: 0.08,
        sendToReverb: 0.08,
      })
    ) {
      return;
    }
    if (narcotic) {
      this.scheduleTone(ctx, 420, 640, 0.12, 0.12, "sine", 0);
      this.scheduleTone(ctx, 640, 480, 0.14, 0.1, "triangle", 0.09);
    } else {
      this.scheduleTone(ctx, 240, 175, 0.07, 0.13, "triangle", 0);
      this.scheduleTone(ctx, 280, 195, 0.08, 0.12, "triangle", 0.08);
    }
  }

  private playDinoVocal(species: DinoSpeciesId, intense: boolean, pan?: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const clipId = DINO_VOCAL_CLIP_BY_SPECIES[species];
    const duckMusic = species === "trex" && intense ? 0.4 : undefined;
    if (
      this.tryBankClip(clipId, {
        ...(pan !== undefined ? { pan } : {}),
        ...(duckMusic !== undefined ? { duckMusic } : {}),
        gain: intense ? 1.04 : 0.84,
        rateJitter: 0.05,
        sendToReverb: 0.28,
        cooldownSec: 0.16,
        maxConcurrent: 2,
      })
    ) {
      return;
    }

    const now = ctx.currentTime;
    switch (species) {
      case "dodo":
        this.scheduleTone(ctx, 680, 520, 0.09, 0.11, "triangle", 0);
        this.scheduleTone(ctx, 590, 740, 0.08, 0.1, "triangle", 0.09);
        break;
      case "parasaur":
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

  private playDinoMount(mounted: boolean, species: DinoSpeciesId, pan?: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (mounted) {
      this.playDinoVocal(species, false, pan);
      return;
    }
    if (
      this.tryBankClip("melee-swing", {
        rate: 0.82,
        gain: 0.72,
        sendToReverb: 0.08,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 340, 190, 0.12, 0.14, "triangle", 0);
  }

  private playDinoDied(tamed: boolean, pan?: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const playedThud = this.tryBankClip("dino-ko-thud", {
      ...(pan !== undefined ? { pan } : {}),
      rate: 0.85,
      sendToReverb: 0.18,
    });
    if (tamed) {
      const playedStinger = this.tryBankClip("stinger-death", {
        gain: 0.72,
        duckMusic: 0.35,
        sendToReverb: 0.2,
      });
      if (!playedStinger) {
        this.scheduleTone(ctx, 280, 135, 0.3, 0.16, "triangle", 0.04);
      }
      return;
    }
    if (!playedThud) {
      this.scheduleTone(ctx, 140, 52, 0.26, 0.16, "triangle", 0);
    }
  }

  private playBolaTrap(pan?: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (
      this.tryBankClip("hit-flesh", {
        ...(pan !== undefined ? { pan } : {}),
        rate: 1.15,
        gain: 0.85,
        sendToReverb: 0.12,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 260, 130, 0.14, 0.15, "triangle", 0);
  }

  private playBossSummon(pan?: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const playedRoar = this.tryBankClip("dino-trex-roar", {
      ...(pan !== undefined ? { pan } : {}),
      rate: 0.86,
      gain: 1.1,
      duckMusic: 0.45,
      sendToReverb: 0.32,
    });
    const playedChime = this.tryBankClip("beacon-chime", {
      ...(pan !== undefined ? { pan } : {}),
      rate: 0.78,
      gain: 0.85,
      sendToReverb: 0.28,
    });
    if (!playedRoar && !playedChime) {
      this.scheduleTone(ctx, 110, 48, 0.7, 0.24, "sawtooth", 0);
      this.scheduleTone(ctx, 440, 293.66, 0.45, 0.14, "sine", 0.06);
    }
  }

  private playBossDefeated(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (
      this.tryBankClip("stinger-tame-complete", {
        gain: 1.05,
        duckMusic: 0.45,
        sendToReverb: 0.24,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 293.66, 587.33, 0.45, 0.18, "sine", 0);
  }

  private playPlayerHurt(venom: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const clipId = venom ? "venom-splash" : "player-hurt";
    if (
      this.tryBankClip(clipId, {
        rateJitter: 0.06,
        cooldownSec: 0.08,
        sendToReverb: 0.1,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, venom ? 420 : 190, venom ? 170 : 88, 0.18, 0.18, "sawtooth", 0);
  }

  private playFallDamage(amount: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const gain = clamp(0.7 + amount * 0.012, 0.7, 1.15);
    if (
      this.tryBankClip("player-hurt", {
        rate: 0.86,
        gain,
        sendToReverb: 0.12,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 150, 62, 0.18, 0.18, "triangle", 0);
  }

  private playPlayerDeath(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (
      this.tryBankClip("stinger-death", {
        duckMusic: 0.45,
        sendToReverb: 0.22,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 320, 140, 0.35, 0.18, "sawtooth", 0);
    this.scheduleTone(ctx, 180, 75, 0.45, 0.2, "triangle", 0.22);
  }

  private playDrinkWater(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (
      this.tryBankClip("drink-water", {
        rateJitter: 0.04,
        sendToReverb: 0.06,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 380, 620, 0.08, 0.11, "sine", 0);
    this.scheduleTone(ctx, 480, 760, 0.09, 0.11, "sine", 0.09);
  }

  private playEatFood(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (
      this.tryBankClip("dino-eat-crunch", {
        rate: 1.06,
        gain: 0.82,
        rateJitter: 0.06,
        sendToReverb: 0.05,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 290, 210, 0.07, 0.12, "triangle", 0);
    this.scheduleTone(ctx, 330, 240, 0.07, 0.11, "triangle", 0.08);
  }

  private playCraftItem(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (
      this.tryBankClip("craft-complete", {
        rateJitter: 0.04,
        sendToReverb: 0.1,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 440, 660, 0.08, 0.12, "triangle", 0);
    this.scheduleTone(ctx, 660, 880, 0.11, 0.13, "sine", 0.07);
  }

  private playPlaceStructure(isCampfire: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (
      this.tryBankClip("build-snap", {
        rate: isCampfire ? 1.08 : 0.98,
        sendToReverb: 0.14,
      })
    ) {
      return;
    }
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
    if (
      this.tryBankClip("stinger-level-up", {
        duckMusic: 0.4,
        sendToReverb: 0.2,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 440, 440, 0.11, 0.14, "triangle", 0);
    this.scheduleTone(ctx, 554.37, 554.37, 0.11, 0.14, "triangle", 0.09);
    this.scheduleTone(ctx, 659.25, 659.25, 0.13, 0.15, "triangle", 0.18);
    this.scheduleTone(ctx, 880, 880, 0.28, 0.16, "sine", 0.27);
  }

  private playBeaconDescend(pan?: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (
      this.tryBankClip("beacon-chime", {
        ...(pan !== undefined ? { pan } : {}),
        rate: 0.94,
        sendToReverb: 0.3,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 660, 440, 0.28, 0.11, "sine", 0);
    this.scheduleTone(ctx, 990, 660, 0.34, 0.09, "triangle", 0.08);
  }

  private playBeaconLoot(pan?: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (
      this.tryBankClip("beacon-chime", {
        ...(pan !== undefined ? { pan } : {}),
        rate: 1.16,
        sendToReverb: 0.26,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 587.33, 880, 0.12, 0.14, "sine", 0);
    this.scheduleTone(ctx, 880, 1174.66, 0.2, 0.15, "triangle", 0.09);
  }

  private playAscension(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (
      this.tryBankClip("stinger-ascension", {
        duckMusic: 0.5,
        sendToReverb: 0.3,
      })
    ) {
      return;
    }
    const notes = [293.66, 440.0, 587.33, 739.99, 880.0, 1174.66];
    for (let i = 0; i < notes.length; i += 1) {
      const freq = notes[i];
      if (freq !== undefined) {
        this.scheduleTone(ctx, freq, freq * 1.01, 0.65, 0.12, "sine", i * 0.09);
      }
    }
  }

  private tryBankClip(clipId: string, options: Parameters<SoundBank["playClip"]>[1] = {}): boolean {
    if (!this.bankAttached || !this.soundBank.hasBuffer(clipId)) {
      return false;
    }
    this.soundBank.playClip(clipId, options);
    return true;
  }

  private tryBankGroup(
    group: string,
    options: Parameters<SoundBank["playGroup"]>[1] = {},
  ): boolean {
    if (!this.bankAttached) {
      return false;
    }
    const members = GROUP_CLIP_IDS[group];
    if (!members || !members.some((id) => this.soundBank.hasBuffer(id))) {
      return false;
    }
    this.soundBank.playGroup(group, options);
    return true;
  }

  private attachSoundBankIfRunning(ctx: AudioContext): void {
    if (this.disposed || ctx.state !== "running") {
      return;
    }
    if (!this.bankAttached) {
      this.soundBank.attachContext(ctx);
      this.soundBank.setBusVolumes({ master: this.muted ? 0 : BANK_MASTER_GAIN });
      this.soundBank.setSuspended(this.muted || this.pageHidden);
      this.bankAttached = true;
      this.resetEnvLoopCache();
    }
    if (!this.preloadStarted) {
      this.preloadStarted = true;
      void this.soundBank
        .preload(ctx, {
          onClipLoaded: (_loaded, _total, clipId) => {
            if (this.disposed || this.ctx !== ctx || ctx.state !== "running") {
              return;
            }
            if (clipId.startsWith("music-")) {
              this.syncMusicPlayback(ctx);
            } else if (
              this.lastEnvState &&
              (clipId.startsWith("amb-") || clipId.startsWith("loop-"))
            ) {
              if (this.isEnvLoopId(clipId)) {
                this.envLoopCache[clipId].initialized = false;
              }
              this.applyEnvironmentLoops(this.lastEnvState);
            }
          },
        })
        .catch(() => {});
    }
  }

  private syncMusicPlayback(ctx: AudioContext): void {
    const mode = this.getMusicMode();
    if (mode === "off" || this.muted || this.pageHidden || this.disposed) {
      this.scheduler.stop();
      if (this.bankAttached) {
        this.soundBank.setMusicTrack(null, 0.35);
      }
      return;
    }

    const spec = MUSIC_CLIP_BY_MODE[mode];
    if (this.bankAttached && this.soundBank.setMusicTrack(spec.clipId, spec.fadeSec)) {
      this.scheduler.stop();
      return;
    }

    if (!this.scheduler.isRunning) {
      this.scheduler.start(ctx, false);
    }
  }

  private isEnvLoopId(clipId: string): clipId is EnvLoopId {
    return Object.prototype.hasOwnProperty.call(this.envLoopCache, clipId);
  }

  private resetEnvLoopCache(): void {
    for (const loopId of ENV_LOOP_IDS) {
      const entry = this.envLoopCache[loopId];
      entry.initialized = false;
      entry.active = false;
      entry.gain = 0;
    }
  }

  private syncEnvLoop(
    loopId: EnvLoopId,
    active: boolean,
    targetGain: number,
    fadeSec: number,
    lowpassHz?: number,
  ): void {
    const entry = this.envLoopCache[loopId];
    const normalizedGain = active ? targetGain : 0;
    const isSilenceTransition = normalizedGain === 0 && entry.gain !== 0;

    if (
      entry.initialized &&
      entry.active === active &&
      !isSilenceTransition &&
      Math.abs(normalizedGain - entry.gain) < ENV_LOOP_GAIN_EPSILON
    ) {
      return;
    }

    if (active && !this.soundBank.hasBuffer(loopId)) {
      return;
    }

    const applied = this.soundBank.syncLoop(
      loopId,
      lowpassHz !== undefined
        ? { active, gain: normalizedGain, lowpassHz, fadeSec }
        : { active, gain: normalizedGain, fadeSec },
    );

    if (applied || !active) {
      entry.initialized = true;
      entry.active = active;
      entry.gain = normalizedGain;
    }
  }

  private applyEnvironmentLoops(env: ArkAudioEnvironmentState): void {
    if (!this.bankAttached || this.muted || this.pageHidden || this.disposed || !env.active) {
      this.stopAllEnvironmentLoops();
      return;
    }

    const beachWeight = clamp(env.beachWeight, 0, 1);
    const jungleWeight = clamp(env.jungleWeight, 0, 1);

    const beachGain = 0.08 + beachWeight * 0.47;
    this.syncEnvLoop("amb-beach-waves", beachGain > 0.02, beachGain, 0.35);

    const jungleDayGain = env.isNight ? 0 : 0.16 + jungleWeight * 0.3;
    this.syncEnvLoop("amb-jungle-day", !env.isNight && jungleDayGain > 0.02, jungleDayGain, 0.45);

    const jungleNightGain = env.isNight ? 0.28 + jungleWeight * 0.2 : 0;
    this.syncEnvLoop(
      "amb-jungle-night",
      env.isNight && jungleNightGain > 0.02,
      jungleNightGain,
      0.45,
    );

    const campfireProx = Number.isFinite(env.campfireDistance)
      ? clamp(1 - env.campfireDistance / CAMPFIRE_MAX_DIST_M, 0, 1)
      : 0;
    const campfireActive = campfireProx > 0.01;
    this.syncEnvLoop(
      "loop-campfire",
      campfireActive,
      campfireActive ? campfireProx * campfireProx * 0.65 : 0,
      0.2,
      1800 + campfireProx * 6700,
    );

    const obeliskProx = Number.isFinite(env.obeliskDistance)
      ? clamp(1 - env.obeliskDistance / OBELISK_MAX_DIST_M, 0, 1)
      : 0;
    const obeliskActive = obeliskProx > 0.01;
    this.syncEnvLoop(
      "loop-obelisk-hum",
      obeliskActive,
      obeliskActive ? obeliskProx * obeliskProx * 0.62 : 0,
      0.25,
      1400 + obeliskProx * 6600,
    );
  }

  private stopAllEnvironmentLoops(): void {
    if (!this.bankAttached) {
      return;
    }
    for (const loopId of ENV_LOOP_IDS) {
      this.syncEnvLoop(loopId, false, 0, 0.22);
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

    // Explore / Title fallback: sweeping pentatonic horn + tropical marimba pulse
    const horn = EXPLORE_HORN[stepIndex % EXPLORE_HORN.length];
    if (horn) {
      this.scheduleMusicNote(
        ctx,
        horn,
        stepTime,
        0.58,
        mode === "title" ? 0.095 : 0.075,
        "triangle",
      );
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
    const target = effectivelyMuted ? 0.0001 : PROCEDURAL_MASTER_GAIN;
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
    const initialGain = effectivelyMuted ? 0.0001 : PROCEDURAL_MASTER_GAIN;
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
        this.resetEnvLoopCache();
        this.musicStateSynced = false;
        this.attachSoundBankIfRunning(ctx);
        this.syncMasterGainIfNeeded();
        this.syncMusicPlayback(ctx);
        this.musicStateSynced = true;
        if (this.lastEnvState) {
          this.applyEnvironmentLoops(this.lastEnvState);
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
    this.attachSoundBankIfRunning(ctx);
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
    this.musicStateSynced = false;
    this.resetEnvLoopCache();
    this.scheduler.stop();
    this.scheduler.reset();
    this.unsubscribeVisibility();
    this.soundBank.detachContext();
    this.soundBank.dispose();
    this.bankAttached = false;
    this.preloadStarted = false;
    this.lastEnvState = null;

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
