import {
  acquireAudioContext,
  disconnectOnEnded,
  subscribeVisibilityChange,
  WebAudioLookaheadScheduler,
} from "../../shared/audio.ts";
import { type AudioBufferDecoder, SoundBank } from "../../shared/soundAssets.ts";
import { AUDIO_ASSET_LIST } from "./assets/audio.generated.ts";
import type {
  DayPhase,
  DinoSpeciesId,
  DinoVocalCue,
  FootstepGait,
  FootstepSurface,
  MountFootstepWeight,
  SimEvent,
  StegoPlateMode,
  WeatherKind,
  WhistleOrder,
} from "./types.ts";

export type PrimalMusicMode = "off" | "title" | "combat" | "boss" | "obelisk";

export interface PrimalAudioEnvironmentState {
  readonly beachWeight: number;
  readonly jungleWeight: number;
  /** Open highland wind bed, complementary to the northern edge of the jungle bed. */
  readonly highlandWeight?: number;
  readonly isNight: boolean;
  readonly campfireDistance: number;
  readonly obeliskDistance: number;
  readonly active: boolean;
  readonly weather?: WeatherKind;
  readonly underwater?: boolean;
  readonly torchHeld?: boolean;
  readonly hpRatio?: number;
  readonly dt?: number;
}

export interface PrimalAudioEngineOptions {
  readonly loader?: AudioBufferDecoder;
  readonly suppressProceduralDuringPreload?: boolean;
}

interface PrimalSpatialAudioMix {
  readonly pan?: number;
  readonly gainScale?: number;
}

export type PrimalSpatialEventResolver = (
  event: SimEvent,
) => PrimalSpatialAudioMix | number | undefined;

const PROCEDURAL_MASTER_GAIN = 0.3;
const BANK_MASTER_GAIN = 0.85;
const BANK_MUSIC_GAIN = 0.36;
const BANK_MUSIC_UNDERWATER_GAIN = 0.2;
const BANK_SFX_GAIN = 0.88;
const BANK_AMBIENCE_GAIN = 1;
const BANK_REVERB_WET = 0.07;

const PRIORITY_CLIP_IDS: readonly string[] = [
  "music-title",
  "amb-beach-waves",
  "amb-jungle-day",
  "ui-click",
  "ui-confirm",
  "ui-back",
  "step-sand-1",
  "step-sand-2",
  "step-sand-3",
  "step-sand-4",
  "step-dirt-1",
  "step-dirt-2",
  "step-dirt-3",
  "step-dirt-4",
  "step-rock-1",
  "step-wood-1",
  "step-water-1",
  "dino-stomp-heavy",
  "dino-stomp-light",
  "harvest-wood-1",
  "harvest-wood-2",
  "harvest-stone-1",
  "harvest-stone-2",
  "harvest-bush",
  "melee-swing",
  "hit-flesh",
  "club-bonk",
  "player-land",
  "player-hurt",
  "build-snap",
  "craft-complete",
  "dino-eat-crunch",
  "drink-water",
  "amb-jungle-night",
  "amb-highland-wind",
  "loop-campfire",
  "dino-dodo",
  "dino-parasaur",
  "dino-raptor",
  "dino-dilo-hiss",
  "music-combat",
];

const AMBIENT_DINO_VOCAL_SPECIES_COOLDOWN_SEC = 12;
const AMBIENT_DINO_VOCAL_GLOBAL_COOLDOWN_SEC = 5;

interface DinoVocalCueMix {
  /** Minimum gap between any two calls of this cue, so a herd stays a sequence of voices. */
  readonly globalSec: number;
  readonly speciesSec: number;
  readonly gain: number;
  readonly rate: number;
}

const DINO_VOCAL_CUE_MIX: Readonly<Record<DinoVocalCue, DinoVocalCueMix>> = {
  idle: {
    globalSec: AMBIENT_DINO_VOCAL_GLOBAL_COOLDOWN_SEC,
    speciesSec: AMBIENT_DINO_VOCAL_SPECIES_COOLDOWN_SEC,
    gain: 0.76,
    rate: 0.97,
  },
  aggro: { globalSec: 0.6, speciesSec: 2.5, gain: 0.98, rate: 1.03 },
  attack: { globalSec: 0.45, speciesSec: 1.2, gain: 0.88, rate: 1.07 },
  hurt: { globalSec: 0.35, speciesSec: 0.9, gain: 0.8, rate: 1.12 },
};
/** Smallest gap between two creature calls of any cue except an intense roar. */
const DINO_VOCAL_ANY_CUE_GAP_SEC = 0.22;
const DINO_VOCAL_MAX_CONCURRENT = 2;
const MOUNT_ATTACK_VOCAL_GAP_SEC = 0.5;
const WILD_FOOTSTEP_GAP_SEC = 0.16;
const WILD_FOOTSTEP_MAX_CONCURRENT = 3;
const MOUNTED_STOMP_COOLDOWN_SEC = 0.14;

/** Distance-faded events below this gain are inaudible and must not spend cooldowns or voices. */
const MIN_AUDIBLE_GAIN_SCALE = 0.015;

/** A blunt hit must follow the swing that caused it this closely to use the club impact. */
const BLUNT_SWING_WINDOW_SEC = 0.4;

/** Added to the simulation's own combat tail (4.5 s) so range-edge flicker cannot restart the track. */
const COMBAT_MUSIC_HOLD_SEC = 2;
const COMBAT_MUSIC_RELEASE_FADE_SEC = 3.5;

const STINGER_DUCK_RELEASE_SEC = 0.9;

const CAMPFIRE_MAX_DIST_M = 14;
const OBELISK_MAX_DIST_M = 32;

const SURFACE_LOWPASS_HZ = 20000;
const MASTER_SURFACE_LOWPASS_HZ = 20000;
const UNDERWATER_LOWPASS_HZ = 550;
const UNDERWATER_MUFFLE_RAMP_SEC = 0.25;
const UNDERWATER_SURFACE_DUCK = 0.35;
const RAIN_DRY_JUNGLE_DUCK = 0.4;
const CRITICAL_HP_RATIO = 0.28;

const THUNDER_INITIAL_DELAY_SEC = 6.0;
const THUNDER_INTERVALS_SEC: readonly number[] = [16, 22, 14, 25, 18, 21];
const THUNDER_PANS: readonly number[] = [-0.55, 0.45, -0.2, 0.6, 0.1, -0.4];

const MUSIC_CLIP_BY_MODE: Readonly<
  Record<Exclude<PrimalMusicMode, "off">, { readonly clipId: string; readonly fadeSec: number }>
> = {
  title: { clipId: "music-title", fadeSec: 1.4 },
  combat: { clipId: "music-combat", fadeSec: 0.65 },
  boss: { clipId: "music-boss", fadeSec: 0.8 },
  obelisk: { clipId: "music-obelisk", fadeSec: 1.6 },
};

const DINO_VOCAL_CLIP_BY_SPECIES: Readonly<Record<DinoSpeciesId, string>> = {
  dodo: "dino-dodo",
  parasaur: "dino-parasaur",
  dilophosaur: "dino-dilo-hiss",
  trike: "dino-trike",
  raptor: "dino-raptor",
  trex: "dino-trex-roar",
  pteranodon: "dino-ptera",
  stego: "dino-stego",
  anky: "dino-anky",
  carno: "dino-carno",
  megalodon: "dino-megalodon",
};

type EnvLoopId =
  | "amb-beach-waves"
  | "amb-jungle-day"
  | "amb-jungle-night"
  | "amb-highland-wind"
  | "amb-rain-storm"
  | "amb-underwater"
  | "loop-campfire"
  | "loop-obelisk-hum"
  | "loop-torch-flame"
  | "loop-heartbeat";

interface EnvLoopCacheEntry {
  initialized: boolean;
  active: boolean;
  gain: number;
  lowpassHz: number;
  playbackRate: number;
}

const MIN_LOOP_WEIGHT = 0.001;
const ENV_LOOP_GAIN_EPSILON = 0.008;
const ENV_LOOP_LOWPASS_EPSILON = 40;
const ENV_LOOP_RATE_EPSILON = 0.02;

const ENV_LOOP_IDS: readonly EnvLoopId[] = [
  "amb-beach-waves",
  "amb-jungle-day",
  "amb-jungle-night",
  "amb-highland-wind",
  "amb-rain-storm",
  "amb-underwater",
  "loop-campfire",
  "loop-obelisk-hum",
  "loop-torch-flame",
  "loop-heartbeat",
];

/**
 * Loudness plan for every ambience loop.
 * - `clipLufs` mirrors the clip's mastered `targetLufs` in `assets-src/primal-survival/audio.json`.
 * - `outputLufs` is the level the loop should reach at the master output at full weight; the bible
 *   rubric asks for a bed between -32 and -26 LUFS.
 */
export const AMBIENCE_LOOP_LOUDNESS: Readonly<
  Record<EnvLoopId, { readonly clipLufs: number; readonly outputLufs: number }>
> = {
  "amb-beach-waves": { clipLufs: -24, outputLufs: -29 },
  "amb-jungle-day": { clipLufs: -24, outputLufs: -29 },
  "amb-jungle-night": { clipLufs: -24, outputLufs: -29 },
  "amb-highland-wind": { clipLufs: -24, outputLufs: -29.5 },
  "amb-rain-storm": { clipLufs: -23, outputLufs: -28.5 },
  "amb-underwater": { clipLufs: -22, outputLufs: -28.5 },
  "loop-campfire": { clipLufs: -23, outputLufs: -29 },
  "loop-obelisk-hum": { clipLufs: -22, outputLufs: -29.5 },
  "loop-torch-flame": { clipLufs: -23, outputLufs: -33 },
  "loop-heartbeat": { clipLufs: -18, outputLufs: -28 },
};
/** Combined ceiling for all loops playing at once. */
const AMBIENCE_SUM_CEILING_LUFS = -26.5;
/** Make-up gain of the shared SoundBank compressor for signals below its threshold. */
const BANK_COMPRESSOR_MAKEUP_DB = 1.5;
const DEFAULT_LOOP_ASSET_GAIN = 0.72;

function dbToAmplitude(db: number): number {
  return Math.pow(10, db / 20);
}

function dbToPower(db: number): number {
  return Math.pow(10, db / 10);
}

function mapEnvLoops(compute: (loopId: EnvLoopId) => number): Record<EnvLoopId, number> {
  return {
    "amb-beach-waves": compute("amb-beach-waves"),
    "amb-jungle-day": compute("amb-jungle-day"),
    "amb-jungle-night": compute("amb-jungle-night"),
    "amb-highland-wind": compute("amb-highland-wind"),
    "amb-rain-storm": compute("amb-rain-storm"),
    "amb-underwater": compute("amb-underwater"),
    "loop-campfire": compute("loop-campfire"),
    "loop-obelisk-hum": compute("loop-obelisk-hum"),
    "loop-torch-flame": compute("loop-torch-flame"),
    "loop-heartbeat": compute("loop-heartbeat"),
  };
}

/** `syncLoop` gain that puts each loop at its planned output loudness at full weight. */
const ENV_LOOP_FULL_GAIN: Readonly<Record<EnvLoopId, number>> = mapEnvLoops((loopId) => {
  const { clipLufs, outputLufs } = AMBIENCE_LOOP_LOUDNESS[loopId];
  const assetGain =
    AUDIO_ASSET_LIST.find((asset) => asset.id === loopId)?.gain ?? DEFAULT_LOOP_ASSET_GAIN;
  return (
    dbToAmplitude(outputLufs - clipLufs - BANK_COMPRESSOR_MAKEUP_DB) /
    (BANK_MASTER_GAIN * BANK_AMBIENCE_GAIN * assetGain)
  );
});

const ENV_LOOP_FULL_POWER: Readonly<Record<EnvLoopId, number>> = mapEnvLoops((loopId) =>
  dbToPower(AMBIENCE_LOOP_LOUDNESS[loopId].outputLufs),
);
const AMBIENCE_SUM_CEILING_POWER = dbToPower(AMBIENCE_SUM_CEILING_LUFS);

const GROUP_CLIP_IDS: Readonly<Record<string, readonly string[]>> = {
  "harvest-wood": ["harvest-wood-1", "harvest-wood-2"],
  "harvest-stone": ["harvest-stone-1", "harvest-stone-2"],
  "step-sand": ["step-sand-1", "step-sand-2", "step-sand-3", "step-sand-4"],
  "step-dirt": ["step-dirt-1", "step-dirt-2", "step-dirt-3", "step-dirt-4"],
  "step-rock": ["step-rock-1", "step-rock-2", "step-rock-3"],
  "step-wood": ["step-wood-1", "step-wood-2", "step-wood-3"],
  "step-water": ["step-water-1", "step-water-2"],
  "step-swim": ["step-swim-1", "step-swim-2"],
};

const FOOTSTEP_GROUP_BY_SURFACE: Readonly<Record<FootstepSurface, string>> = {
  sand: "step-sand",
  dirt: "step-dirt",
  rock: "step-rock",
  wood: "step-wood",
  water: "step-water",
  swim: "step-swim",
};

const FOOTSTEP_GAIT_MIX: Readonly<
  Record<FootstepGait, { readonly gain: number; readonly rate: number }>
> = {
  crouch: { gain: 0.52, rate: 0.92 },
  walk: { gain: 0.78, rate: 1.0 },
  sprint: { gain: 1.0, rate: 1.07 },
  swim: { gain: 0.72, rate: 0.96 },
};

// Heroic D minor pentatonic horn & marimba fallback motif for the title screen
const TITLE_HORN: readonly (number | null)[] = [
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

const TITLE_MARIMBA: readonly (number | null)[] = [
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

const BOSS_BRASS: readonly (number | null)[] = [
  146.83,
  null,
  146.83,
  174.61,
  220.0,
  null,
  207.65,
  174.61,
  146.83,
  null,
  130.81,
  146.83,
  220.0,
  null,
  261.63,
  220.0,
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

function clampGainScale(gainScale: number | undefined): number {
  if (gainScale === undefined || !Number.isFinite(gainScale)) {
    return 1;
  }
  return clamp(gainScale, 0, 1);
}

function isHeavyDino(species: DinoSpeciesId): boolean {
  return (
    species === "trex" ||
    species === "trike" ||
    species === "stego" ||
    species === "anky" ||
    species === "megalodon"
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

function createEnvLoopCache(): Record<EnvLoopId, EnvLoopCacheEntry> {
  return {
    "amb-beach-waves": {
      initialized: false,
      active: false,
      gain: 0,
      lowpassHz: SURFACE_LOWPASS_HZ,
      playbackRate: 1,
    },
    "amb-jungle-day": {
      initialized: false,
      active: false,
      gain: 0,
      lowpassHz: SURFACE_LOWPASS_HZ,
      playbackRate: 1,
    },
    "amb-jungle-night": {
      initialized: false,
      active: false,
      gain: 0,
      lowpassHz: SURFACE_LOWPASS_HZ,
      playbackRate: 1,
    },
    "amb-highland-wind": {
      initialized: false,
      active: false,
      gain: 0,
      lowpassHz: SURFACE_LOWPASS_HZ,
      playbackRate: 1,
    },
    "amb-rain-storm": {
      initialized: false,
      active: false,
      gain: 0,
      lowpassHz: SURFACE_LOWPASS_HZ,
      playbackRate: 1,
    },
    "amb-underwater": {
      initialized: false,
      active: false,
      gain: 0,
      lowpassHz: SURFACE_LOWPASS_HZ,
      playbackRate: 1,
    },
    "loop-campfire": {
      initialized: false,
      active: false,
      gain: 0,
      lowpassHz: SURFACE_LOWPASS_HZ,
      playbackRate: 1,
    },
    "loop-obelisk-hum": {
      initialized: false,
      active: false,
      gain: 0,
      lowpassHz: SURFACE_LOWPASS_HZ,
      playbackRate: 1,
    },
    "loop-torch-flame": {
      initialized: false,
      active: false,
      gain: 0,
      lowpassHz: 4200,
      playbackRate: 1,
    },
    "loop-heartbeat": {
      initialized: false,
      active: false,
      gain: 0,
      lowpassHz: 450,
      playbackRate: 1,
    },
  };
}

/**
 * Sample-backed adaptive Web Audio engine for Primal Survival.
 * - Plays every compiled MP3 clip (`music-*`, `amb-*`, `loop-*`, `stinger-*`, 11-species dino
 *   vocals, harvesting/weapon/footstep/weather/underwater/physiology/UI foley) via `SoundBank`.
 * - Falls back seamlessly to lightweight procedural Web Audio synth while buffers decode or in
 *   headless unit tests without fetch/decode.
 * - Reuses shared `AudioContext` when provided (NEVER closes a shared context).
 * - Gates every playback, AudioParam ramp, loop update, and music tick on `ctx.state === "running"`.
 */
export class PrimalAudioEngine {
  private ctx: AudioContext | null = null;
  private ownedContext = false;
  private masterGain: GainNode | null = null;
  private underwaterFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private bankAttached = false;
  private preloadStarted = false;
  private preloadInFlight = false;
  private preloadCompleted = false;

  private readonly soundBank: SoundBank;
  private readonly suppressProceduralDuringPreload: boolean;
  private readonly getSharedContext: (() => AudioContext | null) | undefined;
  private readonly unsubscribeVisibility: () => void;
  private readonly scheduler: WebAudioLookaheadScheduler;

  private musicActive = false;
  private dayPhase: DayPhase = "day";
  private inCombat = false;
  private nearObelisk = false;
  private isTitle = false;
  private bossActive = false;
  private musicStateSynced = false;
  private lastEnvState: PrimalAudioEnvironmentState | null = null;
  private readonly envLoopCache: Record<EnvLoopId, EnvLoopCacheEntry> = createEnvLoopCache();
  private hasUnderwaterState = false;
  private lastUnderwater = false;
  private syncedUnderwaterMuffle: boolean | null = null;
  private hasTorchState = false;
  private lastTorchHeld = false;
  private lastTorchIgniteTime = Number.NEGATIVE_INFINITY;
  private lastWaterSubmergeTime = Number.NEGATIVE_INFINITY;
  private readonly lastDinoVocalByCue: Record<DinoVocalCue, number> = {
    idle: Number.NEGATIVE_INFINITY,
    aggro: Number.NEGATIVE_INFINITY,
    attack: Number.NEGATIVE_INFINITY,
    hurt: Number.NEGATIVE_INFINITY,
  };
  private readonly lastDinoVocalBySpecies: Record<DinoVocalCue, Map<DinoSpeciesId, number>> = {
    idle: new Map(),
    aggro: new Map(),
    attack: new Map(),
    hurt: new Map(),
  };
  private lastDinoVocalAnyCue = Number.NEGATIVE_INFINITY;
  private lastMountAttackVocalTime = Number.NEGATIVE_INFINITY;
  private lastWildFootstepTime = Number.NEGATIVE_INFINITY;
  private lastMountedStompTime = Number.NEGATIVE_INFINITY;
  private lastSwingTool: string | null = null;
  private lastSwingTime = Number.NEGATIVE_INFINITY;
  private combatHoldUntil = Number.NEGATIVE_INFINITY;
  private musicFadeOutSec = 1.6;
  private stingerDuckDepth = 0;
  private stingerDuckUntil = Number.NEGATIVE_INFINITY;
  private syncedMusicBusGain = Number.NaN;
  private readonly envLoopWeights: Record<EnvLoopId, number> = mapEnvLoops(() => 0);
  private thunderTimerSec = THUNDER_INITIAL_DELAY_SEC;
  private thunderRollCount = 0;

  private muted = false;
  private pageHidden = typeof document !== "undefined" ? document.hidden : false;
  private disposed = false;
  private resumePending = false;
  private lastSyncedGainMuted: boolean | null = null;

  constructor(
    getSharedContext?: () => AudioContext | null,
    options: PrimalAudioEngineOptions = {},
  ) {
    this.getSharedContext = getSharedContext;
    this.suppressProceduralDuringPreload =
      options.suppressProceduralDuringPreload ??
      (options.loader === undefined && typeof globalThis.fetch === "function");
    this.soundBank = new SoundBank(AUDIO_ASSET_LIST, {
      ...(options.loader !== undefined ? { loader: options.loader } : {}),
      masterGain: BANK_MASTER_GAIN,
      musicGain: BANK_MUSIC_GAIN,
      sfxGain: BANK_SFX_GAIN,
      ambienceGain: BANK_AMBIENCE_GAIN,
      reverbWet: BANK_REVERB_WET,
      priorityIds: PRIORITY_CLIP_IDS,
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

  getMusicMode(): PrimalMusicMode {
    if (!this.musicActive || this.disposed) {
      return "off";
    }
    if (this.isTitle) {
      return "title";
    }
    if (this.bossActive) {
      return "boss";
    }
    if (this.inCombat) {
      return "combat";
    }
    if (this.nearObelisk) {
      return "obelisk";
    }
    // Natural survival mix: normal day/night exploration breathes in calm island ambience
    // without nonstop looping music (Dawn/Dusk stingers mark cycle transitions).
    return "off";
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

  /**
   * Starts decoding before the first sound is needed. Only uses an already existing shared context
   * (decoding works while it is suspended) and never creates one ahead of a user gesture.
   */
  preload(): void {
    if (this.disposed || this.preloadStarted) {
      return;
    }
    if (!this.ctx && !this.getSharedContext?.()) {
      return;
    }
    const ctx = this.ensureContext();
    if (ctx && ctx.state !== "closed") {
      this.startPreload(ctx);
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
    bossActive = false,
  ): void {
    const heldCombat = this.resolveHeldCombat(active && !isTitle, inCombat);
    const unchanged =
      this.musicActive === active &&
      this.dayPhase === dayPhase &&
      this.inCombat === heldCombat &&
      this.nearObelisk === nearObelisk &&
      this.isTitle === isTitle &&
      this.bossActive === bossActive;

    if (unchanged && this.musicStateSynced) {
      return;
    }

    this.musicFadeOutSec =
      this.inCombat && !heldCombat && active ? COMBAT_MUSIC_RELEASE_FADE_SEC : 1.6;
    this.musicActive = active;
    this.dayPhase = dayPhase;
    this.inCombat = heldCombat;
    this.nearObelisk = nearObelisk;
    this.isTitle = isTitle;
    this.bossActive = bossActive;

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

  /**
   * Combat flag with a release hold, so a dinosaur hovering at the range edge keeps one continuous
   * track instead of restarting it from the first bar every few seconds.
   */
  private resolveHeldCombat(playing: boolean, inCombat: boolean): boolean {
    if (!playing || !this.ctx) {
      this.combatHoldUntil = Number.NEGATIVE_INFINITY;
      return inCombat;
    }
    const now = this.ctx.currentTime;
    if (inCombat) {
      this.combatHoldUntil = now + COMBAT_MUSIC_HOLD_SEC;
      return true;
    }
    return now < this.combatHoldUntil;
  }

  syncEnvironmentLoops(env: PrimalAudioEnvironmentState): void {
    this.lastEnvState = env;
    if (this.disposed) {
      return;
    }
    this.syncMusicBusGain();
    if (!env.active) {
      this.clearListenerState();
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

  handleEvents(
    events: readonly SimEvent[],
    resolveSpatial?: PrimalSpatialEventResolver | number,
  ): void {
    let hasImpactEvent = false;
    for (let i = 0; i < events.length; i += 1) {
      const event = events[i];
      if (
        event &&
        (event.type === "harvest-hit" ||
          event.type === "carcass-harvest" ||
          event.type === "dino-hit")
      ) {
        hasImpactEvent = true;
      }
      if (event?.type === "weapon-swing") {
        // Recorded before the swing is skipped below, so the hit knows which tool landed.
        this.lastSwingTool = event.tool;
        this.lastSwingTime = this.ctx?.currentTime ?? Number.NEGATIVE_INFINITY;
      }
    }
    const isResolver = typeof resolveSpatial === "function";
    const staticPan = typeof resolveSpatial === "number" ? resolveSpatial : undefined;
    for (let i = 0; i < events.length; i += 1) {
      const event = events[i];
      if (!event) {
        continue;
      }
      if (hasImpactEvent && event.type === "weapon-swing" && event.tool !== "bola") {
        continue;
      }
      if (isResolver) {
        const resolved = resolveSpatial(event);
        if (typeof resolved === "number") {
          this.handleEvent(event, resolved);
        } else if (resolved !== undefined) {
          this.handleEvent(event, resolved.pan, resolved.gainScale);
        } else {
          this.handleEvent(event);
        }
      } else {
        this.handleEvent(event, staticPan);
      }
    }
  }

  handleEvent(event: SimEvent, spatialPan?: number, gainScale = 1): void {
    const pan = clampPan(spatialPan);
    const scale = clampGainScale(gainScale);
    // The loss of a tamed companion keeps its unpositioned stinger at any distance.
    const alwaysAudible = event.type === "dino-died" && event.tamed;
    if (scale < MIN_AUDIBLE_GAIN_SCALE && !alwaysAudible) {
      return;
    }
    switch (event.type) {
      case "harvest-hit":
        this.playHarvestHit(event.kind, event.depleted, pan, scale);
        break;
      case "carcass-harvest":
        this.playHarvest("carcass", pan, scale);
        break;
      case "punch-bruise":
        this.playPunchBruise();
        break;
      case "weapon-swing":
        this.playWeaponSwing(event.tool);
        break;
      case "projectile-fire":
        this.playProjectileFire(event.kind, pan, scale);
        break;
      case "dino-hit":
        this.playDinoHit(event.species, event.torporHit, pan, scale);
        break;
      case "dino-ko":
        this.playDinoKo(event.species, pan, scale);
        break;
      case "dino-feed":
        this.playDinoFeed(event.sedative);
        break;
      case "dino-passive-feed":
        this.playDinoFeed(false);
        this.playDinoVocal(event.species, false, pan, true, scale);
        break;
      case "dino-tamed":
        this.playTameComplete();
        break;
      case "dino-unclaimed":
        this.playDinoUnclaimed();
        break;
      case "dino-roar":
        this.playDinoVocal(event.species, event.intense, pan, false, scale);
        break;
      case "dino-vocal":
        this.playDinoVocalCue(event.species, event.cue, pan, scale);
        break;
      case "dino-footstep":
        this.playDinoFootstep(event.weight, pan, scale);
        break;
      case "mount-attack":
        this.playMountAttack(event.species, event.hit);
        break;
      case "structure-demolish":
        this.playStructureDemolish();
        break;
      case "player-land":
        this.playPlayerLand(event.hard);
        break;
      case "dino-mount":
        this.playDinoMount(event.mounted, event.species, pan, scale);
        break;
      case "dino-died":
        this.playDinoDied(event.tamed, pan, scale);
        break;
      case "bola-trap":
        this.playBolaTrap(pan, scale);
        break;
      case "boss-summon":
        this.playBossSummon(pan, scale);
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
        this.playPlaceStructure(event.kind === "campfire" || event.kind === "refining-forge");
        break;
      case "level-up":
        this.playLevelUp();
        break;
      case "whistle":
        this.playWhistle(event.order);
        break;
      case "beacon-descend":
        this.playBeaconDescend(pan, scale);
        break;
      case "beacon-loot":
        this.playBeaconLoot(pan, scale);
        break;
      case "ascension":
        this.playAscension();
        break;
      case "footstep":
        this.playFootstep(event.surface, event.mounted, scale, event.gait, event.mountWeight);
        break;
      case "bow-draw":
        this.playBowDraw();
        break;
      case "spear-break":
        this.playSpearBreak();
        break;
      case "torch-ignite":
        this.playTorchIgnite();
        break;
      case "water-submerge":
        this.playWaterSubmerge(event.submerged);
        break;
      case "field-journal":
        this.playFieldJournal();
        break;
      case "day-phase-change":
        this.playDayPhaseTransition(event.phase);
        break;
      case "status-shiver":
        this.playStatusShiver();
        break;
      case "stego-plate-swap":
        this.playStegoPlateSwap(event.mode, pan, scale);
        break;
      case "door-toggle":
        this.playDoorToggle(event.open, pan, scale);
        break;
    }
  }

  playFootstep(
    surface: FootstepSurface,
    mounted: boolean,
    gainScale = 1,
    gait: FootstepGait = "walk",
    mountWeight: MountFootstepWeight = "heavy",
  ): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;

    const scale = clampGainScale(gainScale);

    if (mounted) {
      if (surface === "swim") {
        if (
          this.tryBankGroup("step-swim", {
            gain: 0.9 * scale,
            rate: 0.85,
            rateJitter: 0.04,
            cooldownSec: 0.22,
            sendToReverb: 0,
          })
        ) {
          return;
        }
        this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
          filterType: "lowpass",
          freqStart: 540,
          freqEnd: 210,
          q: 1.1,
          peak: 0.13 * scale,
          dur: 0.2,
        });
        return;
      }

      const stompClipId = mountWeight === "light" ? "dino-stomp-light" : "dino-stomp-heavy";
      // The bank cooldown is per clip: a wild footfall that just used it must not mute the mount.
      const stompCooldownSec =
        this.lastWildFootstepTime > this.lastMountedStompTime ? 0 : MOUNTED_STOMP_COOLDOWN_SEC;
      this.lastMountedStompTime = ctx.currentTime;

      if (surface === "water") {
        const playedSplash = this.tryBankGroup("step-water", {
          gain: 0.95 * scale,
          rate: mountWeight === "heavy" ? 0.84 : 0.96,
          rateJitter: 0.04,
          cooldownSec: 0.14,
          sendToReverb: 0,
        });
        const playedThud = this.tryBankClip(stompClipId, {
          gain: 0.38 * scale,
          rate: mountWeight === "heavy" ? 0.94 : 1.0,
          rateJitter: 0.04,
          cooldownSec: stompCooldownSec,
          sendToReverb: 0,
        });
        if (playedSplash || playedThud) {
          return;
        }
        this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
          filterType: "bandpass",
          freqStart: 1200,
          freqEnd: 2300,
          q: 1.3,
          peak: 0.13 * scale,
          dur: 0.13,
        });
        this.scheduleTone(
          ctx,
          mountWeight === "light" ? 118 : 86,
          mountWeight === "light" ? 56 : 38,
          0.12,
          0.09 * scale,
          "triangle",
          0,
        );
        return;
      }

      const stompGain = (gait === "sprint" ? 1.0 : 0.82) * scale;
      if (
        this.tryBankClip(stompClipId, {
          gain: stompGain,
          rate: gait === "sprint" ? 1.06 : 1.0,
          rateJitter: 0.04,
          cooldownSec: stompCooldownSec,
          sendToReverb: 0,
        })
      ) {
        return;
      }
      this.scheduleTone(
        ctx,
        mountWeight === "light" ? 128 : 92,
        mountWeight === "light" ? 58 : 42,
        mountWeight === "light" ? 0.1 : 0.14,
        (mountWeight === "light" ? 0.12 : 0.16) * stompGain,
        "triangle",
        0,
      );
      return;
    }

    const gaitMix = FOOTSTEP_GAIT_MIX[gait];
    const stepGain = gaitMix.gain * scale;
    const groupId = FOOTSTEP_GROUP_BY_SURFACE[surface];
    if (
      this.tryBankGroup(groupId, {
        gain: stepGain,
        rate: gaitMix.rate,
        rateJitter: 0.04,
        cooldownSec: surface === "swim" ? 0.22 : 0.11,
        sendToReverb: 0,
      })
    ) {
      return;
    }

    if (surface === "swim") {
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
        filterType: "lowpass",
        freqStart: 620,
        freqEnd: 260,
        q: 1.2,
        peak: 0.1 * stepGain,
        dur: 0.16,
      });
      return;
    }

    if (surface === "water") {
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
        filterType: "bandpass",
        freqStart: 1400,
        freqEnd: 2600,
        q: 1.4,
        peak: 0.12 * stepGain,
        dur: 0.11,
      });
      return;
    }

    if (surface === "rock") {
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
        filterType: "bandpass",
        freqStart: 1800,
        freqEnd: 920,
        q: 2.2,
        peak: 0.09 * stepGain,
        dur: 0.055,
      });
      return;
    }

    if (surface === "wood") {
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
        filterType: "bandpass",
        freqStart: 520,
        freqEnd: 240,
        q: 2.4,
        peak: 0.09 * stepGain,
        dur: 0.065,
      });
      return;
    }

    if (surface === "dirt") {
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
        filterType: "bandpass",
        freqStart: 680,
        freqEnd: 340,
        q: 1.5,
        peak: 0.08 * stepGain,
        dur: 0.07,
      });
      return;
    }

    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
      filterType: "bandpass",
      freqStart: 1200,
      freqEnd: 720,
      q: 1.5,
      peak: 0.08 * stepGain,
      dur: 0.07,
    });
  }

  /** Footfall of a dinosaur the player is not riding: positional, quiet and globally thinned. */
  private playDinoFootstep(weight: MountFootstepWeight, pan?: number, gainScale = 1): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this.lastWildFootstepTime < WILD_FOOTSTEP_GAP_SEC) {
      return;
    }
    this.lastWildFootstepTime = now;
    const heavy = weight === "heavy";
    const gain = (heavy ? 0.6 : 0.34) * clampGainScale(gainScale);
    if (
      this.tryBankClip(heavy ? "dino-stomp-heavy" : "dino-stomp-light", {
        ...(pan !== undefined ? { pan } : {}),
        gain,
        rate: heavy ? 0.92 : 1.08,
        rateJitter: 0.06,
        maxConcurrent: WILD_FOOTSTEP_MAX_CONCURRENT,
        sendToReverb: 0,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, heavy ? 88 : 124, heavy ? 40 : 60, 0.12, 0.14 * gain, "triangle", 0);
  }

  private playStructureDemolish(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (
      this.tryBankClip("structure-demolish", { rateJitter: 0.05, sendToReverb: 0 }) ||
      this.tryBankClip("build-snap", { rate: 0.7, gain: 0.95, sendToReverb: 0 })
    ) {
      return;
    }
    this.scheduleTone(ctx, 150, 54, 0.26, 0.17, "sawtooth", 0);
  }

  private playPlayerLand(hard: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (
      this.tryBankClip("player-land", {
        gain: hard ? 1 : 0.6,
        rate: hard ? 0.92 : 1.05,
        rateJitter: 0.05,
        cooldownSec: 0.15,
        sendToReverb: 0,
      }) ||
      this.tryBankClip("dino-stomp-light", {
        gain: hard ? 0.6 : 0.32,
        rate: 1.12,
        cooldownSec: 0.15,
        sendToReverb: 0,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 130, 58, 0.1, hard ? 0.15 : 0.08, "triangle", 0);
  }

  playDinoUnclaimed(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (
      this.tryBankClip("ui-back", { rate: 0.92, gain: 0.9, sendToReverb: 0, cooldownSec: 0.08 })
    ) {
      return;
    }
    this.scheduleTone(ctx, 420, 260, 0.12, 0.1, "triangle", 0);
    this.scheduleTone(ctx, 290, 195, 0.14, 0.09, "sine", 0.06);
  }

  playDiloSpit(pan?: number, gainScale = 1): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const clampedPan = clampPan(pan);
    const scale = clampGainScale(gainScale);
    if (
      this.tryBankClip("venom-splash", {
        ...(clampedPan !== undefined ? { pan: clampedPan } : {}),
        gain: scale,
        rateJitter: 0.06,
        sendToReverb: 0,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 680, 260, 0.14, 0.13 * scale, "sawtooth", 0);
  }

  playBolaThrow(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (
      this.tryBankClip("bola-throw", {
        rateJitter: 0.05,
        cooldownSec: 0.12,
        sendToReverb: 0,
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

  playBowDraw(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (
      this.tryBankClip("bow-draw", {
        rateJitter: 0.04,
        cooldownSec: 0.18,
        sendToReverb: 0,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 210, 340, 0.22, 0.08, "triangle", 0);
  }

  playFieldJournal(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (this.tryStinger("stinger-field-journal", 0.35, { sendToReverb: 0 })) {
      return;
    }
    this.scheduleTone(ctx, 587.33, 880.0, 0.14, 0.12, "sine", 0);
    this.scheduleTone(ctx, 880.0, 1174.66, 0.24, 0.13, "triangle", 0.09);
  }

  playWhistle(order: WhistleOrder): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (order === "attack-target") {
      if (
        this.tryBankClip("whistle-attack", {
          gain: 0.85,
          sendToReverb: 0.2,
          cooldownSec: 0.15,
        })
      ) {
        return;
      }
      this.scheduleTone(ctx, 1960, 2640, 0.09, 0.14, "sine", 0);
      this.scheduleTone(ctx, 2180, 2860, 0.1, 0.14, "sine", 0.11);
      return;
    }

    const clipId = order === "stay" ? "whistle-stay" : "whistle-follow";
    const rate = order === "move-to" ? 1.14 : 1.0;
    if (
      this.tryBankClip(clipId, {
        gain: 0.85,
        rate,
        sendToReverb: 0.2,
        cooldownSec: 0.15,
      })
    ) {
      return;
    }
    if (order === "stay") {
      this.scheduleTone(ctx, 2100, 1340, 0.16, 0.13, "sine", 0);
    } else if (order === "move-to") {
      this.scheduleTone(ctx, 1680, 2460, 0.13, 0.13, "sine", 0);
    } else {
      this.scheduleTone(ctx, 1480, 2180, 0.12, 0.13, "sine", 0);
      this.scheduleTone(ctx, 1760, 2440, 0.15, 0.13, "sine", 0.11);
    }
  }

  playHarvest(material: "wood" | "stone" | "bush" | "carcass", pan?: number, gainScale = 1): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const clampedPan = clampPan(pan);
    const scale = clampGainScale(gainScale);

    if (material === "stone") {
      if (
        this.tryBankGroup("harvest-stone", {
          ...(clampedPan !== undefined ? { pan: clampedPan } : {}),
          gain: scale,
          rateJitter: 0.06,
          cooldownSec: 0.07,
          sendToReverb: 0,
        })
      ) {
        return;
      }
      this.scheduleTone(ctx, 1380, 920, 0.08, 0.14 * scale, "triangle", 0);
      this.scheduleTone(ctx, 2120, 1540, 0.055, 0.09 * scale, "sine", 0.015);
      return;
    }

    if (material === "bush") {
      if (
        this.tryBankClip("harvest-bush", {
          ...(clampedPan !== undefined ? { pan: clampedPan } : {}),
          gain: scale,
          rateJitter: 0.07,
          cooldownSec: 0.07,
          sendToReverb: 0,
        })
      ) {
        return;
      }
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
        filterType: "highpass",
        freqStart: 2200,
        freqEnd: 3800,
        q: 1.4,
        peak: 0.16 * scale,
        dur: 0.14,
      });
      return;
    }

    if (material === "carcass") {
      if (
        this.tryBankClip("harvest-carcass", {
          ...(clampedPan !== undefined ? { pan: clampedPan } : {}),
          gain: scale,
          rateJitter: 0.06,
          cooldownSec: 0.07,
          sendToReverb: 0,
        })
      ) {
        return;
      }
      this.scheduleTone(ctx, 165, 86, 0.1, 0.15 * scale, "triangle", 0);
      return;
    }

    if (
      this.tryBankGroup("harvest-wood", {
        ...(clampedPan !== undefined ? { pan: clampedPan } : {}),
        gain: scale,
        rateJitter: 0.06,
        cooldownSec: 0.07,
        sendToReverb: 0,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 195, 92, 0.09, 0.17 * scale, "triangle", 0);
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
      filterType: "bandpass",
      freqStart: 950,
      freqEnd: 420,
      q: 1.8,
      peak: 0.16 * scale,
      dur: 0.09,
    });
  }

  playTameComplete(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (this.tryStinger("stinger-tame-complete", 0.4, { sendToReverb: 0 })) {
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

  private playHarvestHit(kind: string, depleted: boolean, pan?: number, gainScale = 1): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const scale = clampGainScale(gainScale);
    if (kind === "metal-node") {
      if (
        !this.tryBankGroup("harvest-stone", {
          ...(pan !== undefined ? { pan } : {}),
          gain: scale,
          rate: 1.18,
          rateJitter: 0.05,
          cooldownSec: 0.07,
          sendToReverb: 0,
        })
      ) {
        this.scheduleTone(ctx, 1860, 1340, 0.09, 0.14 * scale, "triangle", 0);
      }
    } else if (kind === "silica-pearl") {
      if (
        !this.tryBankGroup("harvest-stone", {
          ...(pan !== undefined ? { pan } : {}),
          rate: 1.28,
          gain: 0.78 * scale,
          rateJitter: 0.06,
          cooldownSec: 0.07,
          sendToReverb: 0,
        })
      ) {
        this.scheduleTone(ctx, 1620, 2140, 0.08, 0.1 * scale, "sine", 0);
      }
    } else if (kind === "boulder" || kind === "beach-stone") {
      this.playHarvest("stone", pan, scale);
    } else if (kind === "berry-bush") {
      this.playHarvest("bush", pan, scale);
    } else {
      this.playHarvest("wood", pan, scale);
    }

    if (depleted) {
      if (kind === "palm-tree") {
        if (
          !this.tryBankClip("harvest-tree-fall", {
            ...(pan !== undefined ? { pan } : {}),
            gain: scale,
            rateJitter: 0.05,
            sendToReverb: 0,
          })
        ) {
          this.scheduleTone(ctx, 140, 52, 0.32, 0.18 * scale, "sawtooth", 0.04);
        }
      } else if (
        !this.tryBankClip("build-snap", {
          ...(pan !== undefined ? { pan } : {}),
          rate: 0.78,
          gain: 0.75 * scale,
          sendToReverb: 0,
        })
      ) {
        this.scheduleTone(ctx, 140, 62, 0.22, 0.16 * scale, "sawtooth", 0.04);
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
        sendToReverb: 0,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 165, 85, 0.11, 0.15, "sawtooth", 0);
  }

  private playSpearBreak(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (
      this.tryBankClip("spear-break", {
        gain: 1.0,
        rateJitter: 0.05,
        sendToReverb: 0,
      })
    ) {
      return;
    }
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
      filterType: "bandpass",
      freqStart: 2200,
      freqEnd: 740,
      q: 2.0,
      peak: 0.18,
      dur: 0.14,
    });
  }

  private playTorchIgnite(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now >= this.lastTorchIgniteTime && now - this.lastTorchIgniteTime < 0.25) {
      return;
    }
    this.lastTorchIgniteTime = now;
    if (
      this.tryBankClip("torch-ignite", {
        rateJitter: 0.05,
        cooldownSec: 0.25,
        sendToReverb: 0,
      })
    ) {
      return;
    }
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
      filterType: "bandpass",
      freqStart: 900,
      freqEnd: 2400,
      q: 1.4,
      peak: 0.15,
      dur: 0.2,
    });
  }

  private playWaterSubmerge(submerged: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now >= this.lastWaterSubmergeTime && now - this.lastWaterSubmergeTime < 0.25) {
      return;
    }
    this.lastWaterSubmergeTime = now;
    if (
      this.tryBankClip("water-submerge", {
        rate: submerged ? 1.0 : 1.14,
        cooldownSec: 0.25,
        sendToReverb: 0,
      })
    ) {
      return;
    }
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
      filterType: "lowpass",
      freqStart: submerged ? 1400 : 800,
      freqEnd: submerged ? 320 : 1800,
      q: 1.4,
      peak: 0.16,
      dur: 0.24,
    });
  }

  private playThunderRoll(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const pan = THUNDER_PANS[this.thunderRollCount % THUNDER_PANS.length];
    this.thunderRollCount += 1;
    if (
      this.tryBankClip("sfx-thunder-roll", {
        ...(pan !== undefined ? { pan } : {}),
        // Weather, not an event: it rolls over the rain without topping the action sounds.
        gain: 0.55,
        rateJitter: 0.08,
        sendToReverb: 0.2,
      })
    ) {
      return;
    }
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
      filterType: "lowpass",
      freqStart: 420,
      freqEnd: 95,
      q: 1.2,
      peak: 0.22,
      dur: 0.52,
    });
  }

  private playDayPhaseTransition(phase: DayPhase): void {
    if (phase !== "dawn" && phase !== "dusk") {
      return;
    }
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const clipId = phase === "dawn" ? "stinger-dawn" : "stinger-dusk";
    if (this.tryStinger(clipId, 0.25, { sendToReverb: 0, cooldownSec: 2.0 })) {
      return;
    }
    if (phase === "dawn") {
      this.scheduleTone(ctx, 293.66, 440.0, 0.24, 0.11, "triangle", 0);
      this.scheduleTone(ctx, 440.0, 587.33, 0.32, 0.1, "sine", 0.14);
    } else {
      this.scheduleTone(ctx, 440.0, 293.66, 0.28, 0.1, "sine", 0);
      this.scheduleTone(ctx, 293.66, 220.0, 0.34, 0.09, "triangle", 0.16);
    }
  }

  private playStatusShiver(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (
      this.tryBankClip("status-shiver", {
        rateJitter: 0.06,
        cooldownSec: 4.0,
        sendToReverb: 0,
      })
    ) {
      return;
    }
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
      filterType: "bandpass",
      freqStart: 1600,
      freqEnd: 900,
      q: 2.2,
      peak: 0.08,
      dur: 0.2,
    });
  }

  private playStegoPlateSwap(mode: StegoPlateMode, pan?: number, gainScale = 1): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const scale = clampGainScale(gainScale);
    const rate = mode === "hardened" ? 0.92 : mode === "heavy" ? 1.04 : 1.16;
    const playedSnap = this.tryBankClip("build-snap", {
      ...(pan !== undefined ? { pan } : {}),
      rate,
      gain: 0.72 * scale,
      sendToReverb: 0,
    });
    const playedGrunt = this.tryBankClip("dino-stego", {
      ...(pan !== undefined ? { pan } : {}),
      rate: rate * 0.96,
      gain: 0.52 * scale,
      cooldownSec: 0.18,
      sendToReverb: 0.2,
    });
    if (!playedSnap && !playedGrunt) {
      this.scheduleTone(ctx, 180 * rate, 120 * rate, 0.14, 0.13 * scale, "triangle", 0);
    }
  }

  private playDoorToggle(open: boolean, pan?: number, gainScale = 1): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const scale = clampGainScale(gainScale);
    if (
      this.tryBankClip("build-snap", {
        ...(pan !== undefined ? { pan } : {}),
        rate: open ? 1.12 : 0.88,
        gain: 0.72 * scale,
        sendToReverb: 0,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, open ? 220 : 280, open ? 310 : 180, 0.11, 0.12 * scale, "triangle", 0);
  }

  private playWeaponSwing(tool: string): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (tool === "bola") {
      this.playBolaThrow();
      return;
    }
    if (tool === "wooden-spear" || tool === "pike") {
      if (
        this.tryBankClip("spear-thrust", {
          rate: tool === "pike" ? 0.92 : 1.0,
          rateJitter: 0.06,
          cooldownSec: 0.06,
          sendToReverb: 0,
        })
      ) {
        return;
      }
    } else if (
      this.tryBankClip("melee-swing", {
        rate: tool === "metal-pick" || tool === "metal-hatchet" ? 1.08 : 1.0,
        rateJitter: 0.07,
        cooldownSec: 0.06,
        sendToReverb: 0,
      })
    ) {
      return;
    }
    const pitchBoost = tool === "wooden-spear" || tool === "pike" ? 1.25 : 1.0;
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
      filterType: "bandpass",
      freqStart: 620 * pitchBoost,
      freqEnd: 1650 * pitchBoost,
      q: 2.0,
      peak: 0.13,
      dur: 0.1,
    });
  }

  private playProjectileFire(kind: string, pan?: number, gainScale = 1): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (kind === "venom") {
      this.playDiloSpit(pan, gainScale);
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
          sendToReverb: 0,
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
          sendToReverb: 0,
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
        sendToReverb: 0,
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

  private playDinoHit(
    species: DinoSpeciesId,
    torporHit: boolean,
    pan?: number,
    gainScale = 1,
  ): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const scale = clampGainScale(gainScale);
    // Only a club or a fist knocks: torpor arrows and slingshot stones land as sharp body hits.
    const blunt =
      torporHit &&
      (this.lastSwingTool === "wooden-club" || this.lastSwingTool === "fists") &&
      ctx.currentTime - this.lastSwingTime <= BLUNT_SWING_WINDOW_SEC;
    const clipId = blunt ? "club-bonk" : "hit-flesh";
    const heavy = isHeavyDino(species);
    const projectileRate = torporHit && !blunt ? 1.18 : 1;
    if (
      this.tryBankClip(clipId, {
        ...(pan !== undefined ? { pan } : {}),
        gain: (projectileRate > 1 ? 0.88 : 1) * scale,
        rate: (heavy ? 0.9 : 1.0) * projectileRate,
        rateJitter: 0.06,
        cooldownSec: 0.06,
        sendToReverb: 0,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 180, 95, 0.1, 0.16 * scale, "triangle", 0);
    if (blunt) {
      this.scheduleTone(ctx, 540, 390, 0.14, 0.13 * scale, "sine", 0.02);
      this.scheduleTone(ctx, 810, 620, 0.11, 0.09 * scale, "triangle", 0.04);
    } else if (heavy) {
      this.scheduleTone(ctx, 110, 68, 0.14, 0.15 * scale, "sawtooth", 0.01);
    }
  }

  private playDinoKo(species: DinoSpeciesId, pan?: number, gainScale = 1): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const scale = clampGainScale(gainScale);
    const heavy = isHeavyDino(species);
    if (
      this.tryBankClip("dino-ko-thud", {
        ...(pan !== undefined ? { pan } : {}),
        gain: scale,
        rate: heavy ? 0.86 : 1.04,
        sendToReverb: 0,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, heavy ? 110 : 155, 42, 0.32, 0.2 * scale, "triangle", 0);
    this.scheduleTone(ctx, 520, 330, 0.18, 0.11 * scale, "sine", 0.08);
    this.scheduleTone(ctx, 390, 260, 0.22, 0.1 * scale, "sine", 0.18);
  }

  private playDinoFeed(sedative: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (
      this.tryBankClip("dino-eat-crunch", {
        rate: sedative ? 1.12 : 1.0,
        rateJitter: 0.05,
        cooldownSec: 0.08,
        sendToReverb: 0,
      })
    ) {
      return;
    }
    if (sedative) {
      this.scheduleTone(ctx, 420, 640, 0.12, 0.12, "sine", 0);
      this.scheduleTone(ctx, 640, 480, 0.14, 0.1, "triangle", 0.09);
    } else {
      this.scheduleTone(ctx, 240, 175, 0.07, 0.13, "triangle", 0);
      this.scheduleTone(ctx, 280, 195, 0.08, 0.12, "triangle", 0.08);
    }
  }

  private playDinoVocal(
    species: DinoSpeciesId,
    intense: boolean,
    pan?: number,
    bypassAmbientThrottle = false,
    gainScale = 1,
  ): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const scale = clampGainScale(gainScale);

    const now = ctx.currentTime;
    if (!intense && !bypassAmbientThrottle) {
      if (!this.claimDinoVocalSlot(species, "idle", now)) {
        return;
      }
    } else if (intense) {
      // A roar already announces the attack: hold back the matching aggro call.
      this.lastDinoVocalByCue.aggro = now;
      this.lastDinoVocalBySpecies.aggro.set(species, now);
      this.lastDinoVocalAnyCue = now;
    }

    const duckMusic = species === "trex" && intense ? 0.35 * scale : undefined;
    this.playDinoVocalClip(
      ctx,
      species,
      intense,
      (intense ? 0.98 : 0.76) * scale,
      intense ? 1.03 : 0.97,
      pan,
      scale,
      duckMusic,
    );
  }

  private claimDinoVocalSlot(species: DinoSpeciesId, cue: DinoVocalCue, now: number): boolean {
    const mix = DINO_VOCAL_CUE_MIX[cue];
    const bySpecies = this.lastDinoVocalBySpecies[cue];
    if (
      now - this.lastDinoVocalAnyCue < DINO_VOCAL_ANY_CUE_GAP_SEC ||
      now - this.lastDinoVocalByCue[cue] < mix.globalSec ||
      now - (bySpecies.get(species) ?? Number.NEGATIVE_INFINITY) < mix.speciesSec
    ) {
      return false;
    }
    this.lastDinoVocalAnyCue = now;
    this.lastDinoVocalByCue[cue] = now;
    bySpecies.set(species, now);
    return true;
  }

  private playDinoVocalCue(
    species: DinoSpeciesId,
    cue: DinoVocalCue,
    pan?: number,
    gainScale = 1,
  ): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.claimDinoVocalSlot(species, cue, ctx.currentTime)) return;
    const scale = clampGainScale(gainScale);
    const mix = DINO_VOCAL_CUE_MIX[cue];
    this.playDinoVocalClip(ctx, species, cue === "aggro", mix.gain * scale, mix.rate, pan, scale);
  }

  /** The player's own mount: centred, immediate, with an air whoosh when nothing was hit. */
  private playMountAttack(species: DinoSpeciesId, hit: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (!hit) {
      this.tryBankClip("melee-swing", {
        rate: isHeavyDino(species) ? 0.7 : 0.86,
        gain: 0.8,
        cooldownSec: 0.06,
        sendToReverb: 0,
      });
    }
    const now = ctx.currentTime;
    if (now - this.lastMountAttackVocalTime < MOUNT_ATTACK_VOCAL_GAP_SEC) {
      return;
    }
    this.lastMountAttackVocalTime = now;
    this.lastDinoVocalAnyCue = now;
    this.playDinoVocalClip(ctx, species, false, 0.9, 1.08, undefined, 1);
  }

  private playDinoVocalClip(
    ctx: AudioContext,
    species: DinoSpeciesId,
    intense: boolean,
    gain: number,
    rate: number,
    pan: number | undefined,
    scale: number,
    duckMusic?: number,
  ): void {
    const now = ctx.currentTime;
    const clipId = DINO_VOCAL_CLIP_BY_SPECIES[species];
    if (
      this.tryBankClip(clipId, {
        ...(pan !== undefined ? { pan } : {}),
        ...(duckMusic !== undefined ? { duckMusic } : {}),
        rate,
        gain,
        rateJitter: 0.05,
        sendToReverb: 0.2,
        cooldownSec: 0.2,
        maxConcurrent: DINO_VOCAL_MAX_CONCURRENT,
      })
    ) {
      return;
    }
    if (
      species === "megalodon" &&
      this.tryBankClip("water-submerge", {
        ...(pan !== undefined ? { pan } : {}),
        rate: 0.72 * rate,
        gain,
        rateJitter: 0.05,
        sendToReverb: 0.2,
        cooldownSec: 0.2,
        maxConcurrent: DINO_VOCAL_MAX_CONCURRENT,
      })
    ) {
      return;
    }
    if (
      species === "anky" &&
      this.tryBankClip("dino-stego", {
        ...(pan !== undefined ? { pan } : {}),
        rate: 0.9 * rate,
        gain,
        rateJitter: 0.05,
        sendToReverb: 0.2,
        cooldownSec: 0.2,
        maxConcurrent: DINO_VOCAL_MAX_CONCURRENT,
      })
    ) {
      return;
    }
    switch (species) {
      case "dodo":
        this.scheduleTone(ctx, 680, 520, 0.09, 0.11 * scale, "triangle", 0);
        this.scheduleTone(ctx, 590, 740, 0.08, 0.1 * scale, "triangle", 0.09);
        break;
      case "parasaur":
        this.scheduleTone(ctx, 310, 460, 0.22, 0.15 * scale, "sawtooth", 0);
        if (intense) {
          this.scheduleTone(ctx, 880, 1320, 0.28, 0.11 * scale, "sine", 0.06);
        }
        break;
      case "dilophosaur":
        this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
          filterType: "bandpass",
          freqStart: 2400,
          freqEnd: 1100,
          q: 3.2,
          peak: 0.18 * scale,
          dur: 0.2,
        });
        this.scheduleTone(ctx, 540, 320, 0.16, 0.12 * scale, "sawtooth", 0.02);
        break;
      case "trike":
        this.scheduleTone(ctx, 145, 95, 0.28, 0.19 * scale, "sawtooth", 0);
        if (intense) {
          this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now + 0.04, {
            filterType: "lowpass",
            freqStart: 480,
            freqEnd: 140,
            q: 1.5,
            peak: 0.22 * scale,
            dur: 0.24,
          });
        }
        break;
      case "raptor":
        this.scheduleTone(ctx, 480, 790, 0.1, 0.14 * scale, "sawtooth", 0);
        this.scheduleTone(ctx, 740, 360, 0.12, 0.14 * scale, "sawtooth", 0.09);
        break;
      case "trex":
        this.scheduleTone(ctx, 135, 58, 0.62, 0.24 * scale, "sawtooth", 0);
        this.scheduleTone(ctx, 82, 42, 0.68, 0.22 * scale, "triangle", 0.03);
        this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now + 0.04, {
          filterType: "bandpass",
          freqStart: 760,
          freqEnd: 240,
          q: 1.4,
          peak: (intense ? 0.26 : 0.18) * scale,
          dur: 0.55,
        });
        break;
      case "pteranodon":
        this.scheduleTone(ctx, 1480, 920, 0.22, 0.14 * scale, "sawtooth", 0);
        this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now + 0.12, {
          filterType: "bandpass",
          freqStart: 620,
          freqEnd: 280,
          q: 1.6,
          peak: 0.14 * scale,
          dur: 0.18,
        });
        break;
      case "stego":
      case "anky":
        this.scheduleTone(ctx, 118, 72, 0.34, 0.18 * scale, "triangle", 0);
        this.scheduleTone(ctx, 172, 112, 0.26, 0.12 * scale, "sawtooth", 0.04);
        break;
      case "carno":
        this.scheduleTone(ctx, 290, 148, 0.26, 0.2 * scale, "sawtooth", 0);
        this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now + 0.02, {
          filterType: "bandpass",
          freqStart: 1120,
          freqEnd: 460,
          q: 1.8,
          peak: (intense ? 0.22 : 0.15) * scale,
          dur: 0.28,
        });
        break;
      case "megalodon":
        this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
          filterType: "lowpass",
          freqStart: 460,
          freqEnd: 140,
          q: 1.3,
          peak: (intense ? 0.2 : 0.13) * scale,
          dur: 0.28,
        });
        this.scheduleTone(ctx, 96, 46, 0.24, 0.16 * scale, "triangle", 0.02);
        break;
    }
  }

  private playDinoMount(
    mounted: boolean,
    species: DinoSpeciesId,
    pan?: number,
    gainScale = 1,
  ): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const scale = clampGainScale(gainScale);
    const playedSaddle = this.tryBankClip("dino-saddle-mount", {
      ...(pan !== undefined ? { pan } : {}),
      rate: mounted ? 1.0 : 0.9,
      gain: (mounted ? 0.92 : 0.78) * scale,
      sendToReverb: 0,
    });
    if (mounted) {
      this.playDinoVocal(species, false, pan, true, scale);
      return;
    }
    if (playedSaddle) {
      return;
    }
    this.scheduleTone(ctx, 340, 190, 0.12, 0.14 * scale, "triangle", 0);
  }

  private playDinoDied(tamed: boolean, pan?: number, gainScale = 1): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const scale = clampGainScale(gainScale);
    const playedThud = this.tryBankClip("dino-ko-thud", {
      ...(pan !== undefined ? { pan } : {}),
      gain: scale,
      rate: 0.85,
      sendToReverb: 0,
    });
    if (tamed) {
      const playedStinger = this.tryStinger("stinger-death", 0.35, {
        gain: 0.72,
        sendToReverb: 0,
      });
      if (!playedStinger) {
        this.scheduleTone(ctx, 280, 135, 0.3, 0.16, "triangle", 0.04);
      }
      return;
    }
    if (!playedThud) {
      this.scheduleTone(ctx, 140, 52, 0.26, 0.16 * scale, "triangle", 0);
    }
  }

  private playBolaTrap(pan?: number, gainScale = 1): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const scale = clampGainScale(gainScale);
    if (
      this.tryBankClip("hit-flesh", {
        ...(pan !== undefined ? { pan } : {}),
        rate: 1.15,
        gain: 0.85 * scale,
        sendToReverb: 0,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 260, 130, 0.14, 0.15 * scale, "triangle", 0);
  }

  private playBossSummon(pan?: number, gainScale = 1): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const scale = clampGainScale(gainScale);
    const playedRoar = this.tryBankClip("dino-trex-roar", {
      ...(pan !== undefined ? { pan } : {}),
      rate: 0.86,
      gain: 1.04 * scale,
      duckMusic: 0.45 * scale,
      sendToReverb: 0.2,
    });
    const playedChime = this.tryBankClip("beacon-chime", {
      ...(pan !== undefined ? { pan } : {}),
      rate: 0.78,
      gain: 0.85 * scale,
      sendToReverb: 0.2,
    });
    if (!playedRoar && !playedChime) {
      this.scheduleTone(ctx, 110, 48, 0.7, 0.24 * scale, "sawtooth", 0);
      this.scheduleTone(ctx, 440, 293.66, 0.45, 0.14 * scale, "sine", 0.06);
    }
  }

  private playBossDefeated(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const playedFanfare = this.tryStinger("stinger-level-up", 0.45, {
      rate: 0.9,
      gain: 1.0,
      sendToReverb: 0,
    });
    const playedShimmer = this.tryBankClip("stinger-field-journal", {
      rate: 1.0,
      gain: 0.62,
      sendToReverb: 0,
    });
    if (playedFanfare || playedShimmer) {
      return;
    }
    this.scheduleTone(ctx, 293.66, 440.0, 0.24, 0.17, "sawtooth", 0);
    this.scheduleTone(ctx, 440.0, 587.33, 0.42, 0.18, "sine", 0.18);
  }

  private playPlayerHurt(venom: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const clipId = venom ? "venom-splash" : "player-hurt";
    if (
      this.tryBankClip(clipId, {
        rateJitter: 0.06,
        cooldownSec: 0.08,
        sendToReverb: 0,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, venom ? 420 : 190, venom ? 170 : 88, 0.18, 0.18, "sawtooth", 0);
  }

  private playFallDamage(amount: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const gain = clamp(0.7 + amount * 0.012, 0.7, 1.05);
    if (
      this.tryBankClip("player-hurt", {
        rate: 0.86,
        gain,
        sendToReverb: 0,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 150, 62, 0.18, 0.18, "triangle", 0);
  }

  private playPlayerDeath(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (this.tryStinger("stinger-death", 0.45, { sendToReverb: 0 })) {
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
        sendToReverb: 0,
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
        sendToReverb: 0,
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
        sendToReverb: 0,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 440, 660, 0.08, 0.12, "triangle", 0);
    this.scheduleTone(ctx, 660, 880, 0.11, 0.13, "sine", 0.07);
  }

  private playPlaceStructure(isFireStation: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (
      this.tryBankClip("build-snap", {
        rate: isFireStation ? 1.08 : 0.98,
        sendToReverb: 0,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 160, 95, 0.15, 0.18, "triangle", 0);
    if (isFireStation) {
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
    if (this.tryStinger("stinger-level-up", 0.4, { sendToReverb: 0 })) {
      return;
    }
    this.scheduleTone(ctx, 440, 440, 0.11, 0.14, "triangle", 0);
    this.scheduleTone(ctx, 554.37, 554.37, 0.11, 0.14, "triangle", 0.09);
    this.scheduleTone(ctx, 659.25, 659.25, 0.13, 0.15, "triangle", 0.18);
    this.scheduleTone(ctx, 880, 880, 0.28, 0.16, "sine", 0.27);
  }

  private playBeaconDescend(pan?: number, gainScale = 1): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const scale = clampGainScale(gainScale);
    if (
      this.tryBankClip("beacon-chime", {
        ...(pan !== undefined ? { pan } : {}),
        gain: scale,
        rate: 0.94,
        sendToReverb: 0.2,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 660, 440, 0.28, 0.11 * scale, "sine", 0);
    this.scheduleTone(ctx, 990, 660, 0.34, 0.09 * scale, "triangle", 0.08);
  }

  private playBeaconLoot(pan?: number, gainScale = 1): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const scale = clampGainScale(gainScale);
    if (
      this.tryBankClip("beacon-chime", {
        ...(pan !== undefined ? { pan } : {}),
        gain: scale,
        rate: 1.16,
        sendToReverb: 0.2,
      })
    ) {
      return;
    }
    this.scheduleTone(ctx, 587.33, 880, 0.12, 0.14 * scale, "sine", 0);
    this.scheduleTone(ctx, 880, 1174.66, 0.2, 0.15 * scale, "triangle", 0.09);
  }

  private playAscension(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (this.tryStinger("stinger-ascension", 0.5, { sendToReverb: 0 })) {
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

  /**
   * Plays a stinger and holds the music bus down for its whole length. The bank's own `duckMusic`
   * lets go after 0.65 s at most, which leaves the music fighting the rest of a 2-5 s stinger.
   */
  private tryStinger(
    clipId: string,
    duckDepth: number,
    options: Parameters<SoundBank["playClip"]>[1] = {},
  ): boolean {
    if (!this.bankAttached || !this.soundBank.hasBuffer(clipId)) {
      return false;
    }
    if (this.soundBank.playClip(clipId, options) && this.ctx) {
      const now = this.ctx.currentTime;
      const clipSec =
        (AUDIO_ASSET_LIST.find((asset) => asset.id === clipId)?.durationSec ?? 1) /
        (options.rate ?? 1);
      // Release into the stinger's own tail rather than after it.
      const holdUntil = now + Math.max(0, clipSec - STINGER_DUCK_RELEASE_SEC);
      this.stingerDuckDepth =
        now < this.stingerDuckUntil ? Math.max(this.stingerDuckDepth, duckDepth) : duckDepth;
      this.stingerDuckUntil = Math.max(holdUntil, this.stingerDuckUntil);
      this.syncMusicBusGain();
    }
    return true;
  }

  /** Merges the underwater music level with the stinger duck; only writes when the level moves. */
  private syncMusicBusGain(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running" || !this.bankAttached) {
      return;
    }
    const base = this.lastUnderwater ? BANK_MUSIC_UNDERWATER_GAIN : BANK_MUSIC_GAIN;
    const released = clamp(
      (ctx.currentTime - this.stingerDuckUntil) / STINGER_DUCK_RELEASE_SEC,
      0,
      1,
    );
    if (released >= 1) {
      this.stingerDuckDepth = 0;
    }
    const target = base * (1 - this.stingerDuckDepth * (1 - released));
    if (Math.abs(target - this.syncedMusicBusGain) < 0.002) {
      return;
    }
    this.syncedMusicBusGain = target;
    this.soundBank.setBusVolumes({ music: target });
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

  private canUseProceduralFallback(): boolean {
    if (!this.suppressProceduralDuringPreload) {
      return true;
    }
    if (this.preloadInFlight) {
      return false;
    }
    return this.preloadCompleted && this.soundBank.getLoadedCount() === 0;
  }

  private attachSoundBankIfRunning(ctx: AudioContext): void {
    if (this.disposed || ctx.state !== "running") {
      return;
    }
    if (!this.bankAttached) {
      this.soundBank.attachContext(ctx);
      this.soundBank.setBusVolumes({
        master: this.muted ? 0 : BANK_MASTER_GAIN,
        ambience: BANK_AMBIENCE_GAIN,
      });
      this.soundBank.setMasterLowpassHz(
        this.lastUnderwater ? UNDERWATER_LOWPASS_HZ : MASTER_SURFACE_LOWPASS_HZ,
        0.01,
      );
      this.soundBank.setSuspended(this.muted || this.pageHidden);
      this.bankAttached = true;
      this.syncedMusicBusGain = Number.NaN;
      this.syncMusicBusGain();
      this.resetEnvLoopCache();
    }
    this.startPreload(ctx);
  }

  private startPreload(ctx: AudioContext): void {
    if (!this.preloadStarted) {
      this.preloadStarted = true;
      this.preloadInFlight = true;
      void this.soundBank
        .preload(ctx, {
          priorityIds: PRIORITY_CLIP_IDS,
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
        .catch(() => {})
        .finally(() => {
          this.preloadInFlight = false;
          this.preloadCompleted = true;
        });
    }
  }

  private syncMusicPlayback(ctx: AudioContext): void {
    const mode = this.getMusicMode();
    if (mode === "off" || this.muted || this.pageHidden || this.disposed) {
      this.scheduler.stop();
      if (this.bankAttached) {
        const fadeSec =
          this.musicActive && !this.muted && !this.pageHidden ? this.musicFadeOutSec : 0.35;
        this.soundBank.setMusicTrack(null, fadeSec);
      }
      return;
    }

    const spec = MUSIC_CLIP_BY_MODE[mode];
    if (this.bankAttached && this.soundBank.setMusicTrack(spec.clipId, spec.fadeSec)) {
      this.scheduler.stop();
      return;
    }

    if (!this.canUseProceduralFallback()) {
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
      entry.lowpassHz = SURFACE_LOWPASS_HZ;
      entry.playbackRate = 1;
    }
  }

  private syncEnvLoop(
    loopId: EnvLoopId,
    active: boolean,
    targetGain: number,
    fadeSec: number,
    lowpassHz?: number,
    playbackRate?: number,
  ): void {
    const entry = this.envLoopCache[loopId];
    const normalizedGain = active ? targetGain : 0;
    const normalizedLowpass = lowpassHz ?? SURFACE_LOWPASS_HZ;
    const normalizedRate = playbackRate ?? 1;
    const isSilenceTransition = normalizedGain === 0 && entry.gain !== 0;

    if (
      entry.initialized &&
      entry.active === active &&
      !isSilenceTransition &&
      Math.abs(normalizedGain - entry.gain) < ENV_LOOP_GAIN_EPSILON &&
      (!active ||
        (Math.abs(normalizedLowpass - entry.lowpassHz) < ENV_LOOP_LOWPASS_EPSILON &&
          Math.abs(normalizedRate - entry.playbackRate) < ENV_LOOP_RATE_EPSILON))
    ) {
      return;
    }

    if (active && !this.soundBank.hasBuffer(loopId)) {
      return;
    }

    const applied = this.soundBank.syncLoop(loopId, {
      active,
      gain: normalizedGain,
      fadeSec,
      bus: "ambience",
      ...(lowpassHz !== undefined ? { lowpassHz } : {}),
      ...(playbackRate !== undefined ? { playbackRate } : {}),
    });

    if (applied || !active) {
      entry.initialized = true;
      entry.active = active;
      entry.gain = normalizedGain;
      entry.lowpassHz = normalizedLowpass;
      entry.playbackRate = normalizedRate;
    }
  }

  private syncUnderwaterMuffle(underwater: boolean): void {
    if (this.syncedUnderwaterMuffle === underwater) {
      return;
    }
    this.syncedUnderwaterMuffle = underwater;
    const ctx = this.ctx;
    if (ctx && ctx.state === "running") {
      if (this.underwaterFilter) {
        rampParamSmooth(
          this.underwaterFilter.frequency,
          underwater ? UNDERWATER_LOWPASS_HZ : MASTER_SURFACE_LOWPASS_HZ,
          ctx.currentTime,
          UNDERWATER_MUFFLE_RAMP_SEC,
        );
      }
      if (this.bankAttached) {
        this.soundBank.setMasterLowpassHz(
          underwater ? UNDERWATER_LOWPASS_HZ : MASTER_SURFACE_LOWPASS_HZ,
          UNDERWATER_MUFFLE_RAMP_SEC,
        );
        this.syncMusicBusGain();
      }
    }
  }

  /**
   * Pause, death and title screens are heard above water, and coming back must not replay a dive
   * splash or a torch ignite for a state that never changed.
   */
  private clearListenerState(): void {
    this.hasUnderwaterState = false;
    this.lastUnderwater = false;
    this.hasTorchState = false;
    this.lastTorchHeld = false;
    this.syncUnderwaterMuffle(false);
  }

  /** Scales every loop so the sum of all active loops stays inside the planned ceiling. */
  private computeAmbienceCeilingScale(): number {
    const weights = this.envLoopWeights;
    let bedPower = 0;
    for (const loopId of ENV_LOOP_IDS) {
      if (loopId !== "loop-heartbeat") {
        bedPower += ENV_LOOP_FULL_POWER[loopId] * weights[loopId] * weights[loopId];
      }
    }
    // The heartbeat is a survival cue: the bed makes room for it, not the other way round.
    const heartbeat = weights["loop-heartbeat"];
    const heartbeatPower = ENV_LOOP_FULL_POWER["loop-heartbeat"] * heartbeat * heartbeat;
    const available = Math.max(
      AMBIENCE_SUM_CEILING_POWER * 0.25,
      AMBIENCE_SUM_CEILING_POWER - heartbeatPower,
    );
    return bedPower > available ? Math.sqrt(available / bedPower) : 1;
  }

  private syncWeightedLoop(
    loopId: EnvLoopId,
    ceilingScale: number,
    fadeSec: number,
    lowpassHz: number,
    playbackRate?: number,
  ): void {
    const weight = this.envLoopWeights[loopId];
    const gain = weight * ENV_LOOP_FULL_GAIN[loopId] * ceilingScale;
    const active = weight > MIN_LOOP_WEIGHT;
    this.syncEnvLoop(loopId, active, active ? gain : 0, fadeSec, lowpassHz, playbackRate);
  }

  private applyEnvironmentLoops(env: PrimalAudioEnvironmentState): void {
    if (!this.bankAttached || this.muted || this.pageHidden || this.disposed || !env.active) {
      this.stopAllEnvironmentLoops();
      return;
    }

    const rawBeach = clamp(env.beachWeight, 0, 1);
    const rawJungle = clamp(env.jungleWeight, 0, 1);
    const rawHighland = clamp(env.highlandWeight ?? 0, 0, 1);
    const biomeNorm = 1 / Math.max(1, rawBeach + rawJungle + rawHighland);
    // Equal-power weights: the overall bed keeps its level halfway between two biomes.
    const beachWeight = Math.sqrt(rawBeach * biomeNorm);
    const jungleWeight = Math.sqrt(rawJungle * biomeNorm);
    const highlandWeight = Math.sqrt(rawHighland * biomeNorm);

    const weather: WeatherKind = env.weather ?? "clear";
    const underwater = env.underwater === true;
    const torchHeld = env.torchHeld === true;
    const hpRatio = env.hpRatio;
    const dt = env.dt !== undefined && Number.isFinite(env.dt) ? Math.max(0, env.dt) : 0;

    if (this.hasUnderwaterState && this.lastUnderwater !== underwater) {
      this.playWaterSubmerge(underwater);
    }
    this.hasUnderwaterState = true;
    this.lastUnderwater = underwater;
    this.syncUnderwaterMuffle(underwater);

    if (this.hasTorchState && !this.lastTorchHeld && torchHeld && !underwater) {
      this.playTorchIgnite();
    }
    this.hasTorchState = true;
    this.lastTorchHeld = torchHeld;

    const surfaceScale = underwater ? UNDERWATER_SURFACE_DUCK : 1;
    const surfaceLowpass = underwater ? UNDERWATER_LOWPASS_HZ : SURFACE_LOWPASS_HZ;
    const rainActive = weather === "rain";
    const rainDryDuck = rainActive ? RAIN_DRY_JUNGLE_DUCK : 1;

    const campfireProx = Number.isFinite(env.campfireDistance)
      ? clamp(1 - env.campfireDistance / CAMPFIRE_MAX_DIST_M, 0, 1)
      : 0;
    const obeliskProx = Number.isFinite(env.obeliskDistance)
      ? clamp(1 - env.obeliskDistance / OBELISK_MAX_DIST_M, 0, 1)
      : 0;
    const lowHpActive =
      hpRatio !== undefined &&
      Number.isFinite(hpRatio) &&
      hpRatio > 0 &&
      hpRatio < CRITICAL_HP_RATIO;
    const severity = lowHpActive
      ? clamp((CRITICAL_HP_RATIO - hpRatio) / CRITICAL_HP_RATIO, 0, 1)
      : 0;

    // South Beach (jungleWeight === 0) plays ONLY warm ocean waves: no cicada floor.
    const weights = this.envLoopWeights;
    const jungleBed = jungleWeight * rainDryDuck * surfaceScale;
    weights["amb-beach-waves"] = beachWeight * surfaceScale;
    weights["amb-jungle-day"] = env.isNight ? 0 : jungleBed;
    weights["amb-jungle-night"] = env.isNight ? jungleBed : 0;
    weights["amb-highland-wind"] = highlandWeight * surfaceScale;
    weights["amb-rain-storm"] = rainActive ? surfaceScale : 0;
    weights["amb-underwater"] = underwater ? 1 : 0;
    weights["loop-campfire"] = campfireProx * campfireProx * surfaceScale;
    weights["loop-obelisk-hum"] = obeliskProx * obeliskProx * surfaceScale;
    weights["loop-torch-flame"] = torchHeld && !underwater ? 1 : 0;
    weights["loop-heartbeat"] = lowHpActive ? 0.5 + severity * 0.5 : 0;
    const ceilingScale = this.computeAmbienceCeilingScale();

    this.syncWeightedLoop("amb-beach-waves", ceilingScale, 0.35, surfaceLowpass);
    this.syncWeightedLoop("amb-jungle-day", ceilingScale, 0.45, surfaceLowpass);
    this.syncWeightedLoop("amb-jungle-night", ceilingScale, 0.45, surfaceLowpass);
    this.syncWeightedLoop("amb-highland-wind", ceilingScale, 0.6, surfaceLowpass);
    this.syncWeightedLoop("amb-rain-storm", ceilingScale, 0.5, surfaceLowpass);

    if (rainActive && !underwater) {
      if (dt > 0) {
        this.thunderTimerSec -= dt;
        if (this.thunderTimerSec <= 0) {
          this.playThunderRoll();
          const nextInterval =
            THUNDER_INTERVALS_SEC[this.thunderRollCount % THUNDER_INTERVALS_SEC.length] ?? 18;
          this.thunderTimerSec = nextInterval;
        }
      }
    } else if (!rainActive) {
      this.thunderTimerSec = THUNDER_INITIAL_DELAY_SEC;
    }

    this.syncWeightedLoop("amb-underwater", ceilingScale, 0.3, 800);

    const campfireLowpass = 1200 + campfireProx * 3600;
    this.syncWeightedLoop(
      "loop-campfire",
      ceilingScale,
      0.2,
      underwater ? Math.min(UNDERWATER_LOWPASS_HZ, campfireLowpass) : campfireLowpass,
    );
    const obeliskLowpass = 1000 + obeliskProx * 3200;
    this.syncWeightedLoop(
      "loop-obelisk-hum",
      ceilingScale,
      0.25,
      underwater ? Math.min(UNDERWATER_LOWPASS_HZ, obeliskLowpass) : obeliskLowpass,
    );
    this.syncWeightedLoop("loop-torch-flame", ceilingScale, 0.2, 4200);
    this.syncWeightedLoop("loop-heartbeat", 1, 0.3, 450, 0.95 + severity * 0.33);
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

    if (mode === "boss") {
      const brass = BOSS_BRASS[stepIndex % BOSS_BRASS.length];
      if (brass) {
        this.scheduleMusicNote(ctx, brass, stepTime, 0.2, 0.13, "sawtooth");
        this.scheduleMusicNote(ctx, brass * 1.5, stepTime, 0.18, 0.08, "triangle");
      }
      if (stepIndex % 2 === 0) {
        this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), stepTime, {
          filterType: "lowpass",
          freqStart: 360,
          freqEnd: 95,
          q: 1.5,
          peak: stepIndex % 4 === 0 ? 0.16 : 0.09,
          dur: 0.09,
        });
      }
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

    // Title fallback: sweeping pentatonic horn + tropical marimba pulse
    const horn = TITLE_HORN[stepIndex % TITLE_HORN.length];
    if (horn) {
      this.scheduleMusicNote(ctx, horn, stepTime, 0.58, 0.095, "triangle");
    }
    const marimba = TITLE_MARIMBA[stepIndex % TITLE_MARIMBA.length];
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
    if (typeof this.ctx.createBiquadFilter === "function") {
      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      const initialCutoff = this.lastUnderwater ? UNDERWATER_LOWPASS_HZ : MASTER_SURFACE_LOWPASS_HZ;
      if (this.ctx.state === "running") {
        filter.frequency.setValueAtTime(initialCutoff, this.ctx.currentTime);
      } else {
        filter.frequency.value = initialCutoff;
      }
      this.masterGain.connect(filter);
      filter.connect(this.ctx.destination);
      this.underwaterFilter = filter;
    } else {
      this.masterGain.connect(this.ctx.destination);
      this.underwaterFilter = null;
    }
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
        this.syncedUnderwaterMuffle = null;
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
    if (!this.masterGain || !this.canUseProceduralFallback()) {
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
    if (!buffer || !this.masterGain || !this.canUseProceduralFallback()) {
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
    this.bossActive = false;
    this.musicStateSynced = false;
    this.resetEnvLoopCache();
    this.scheduler.stop();
    this.scheduler.reset();
    this.unsubscribeVisibility();
    this.soundBank.detachContext();
    this.soundBank.dispose();
    this.bankAttached = false;
    this.preloadStarted = false;
    this.preloadInFlight = false;
    this.preloadCompleted = false;
    this.lastEnvState = null;
    this.hasUnderwaterState = false;
    this.lastUnderwater = false;
    this.syncedUnderwaterMuffle = null;
    this.hasTorchState = false;
    this.lastTorchHeld = false;
    this.lastDinoVocalBySpecies.idle.clear();
    this.lastDinoVocalBySpecies.aggro.clear();
    this.lastDinoVocalBySpecies.attack.clear();
    this.lastDinoVocalBySpecies.hurt.clear();
    this.lastSwingTool = null;
    this.combatHoldUntil = Number.NEGATIVE_INFINITY;
    this.thunderTimerSec = THUNDER_INITIAL_DELAY_SEC;
    this.thunderRollCount = 0;

    if (this.underwaterFilter) {
      try {
        this.underwaterFilter.disconnect();
      } catch {
        // Ignore disconnect errors during teardown
      }
      this.underwaterFilter = null;
    }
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
