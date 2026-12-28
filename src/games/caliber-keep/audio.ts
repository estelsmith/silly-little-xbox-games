import {
  WebAudioLookaheadScheduler,
  acquireAudioContext,
  disconnectOnEnded,
  subscribeVisibilityChange,
} from "../../shared/audio.ts";
import {
  SoundBank,
  type CompiledAudioAsset,
  type PlaySfxOptions,
} from "../../shared/soundAssets.ts";
import { AUDIO_ASSET_LIST } from "./assets/audio.generated.ts";
import type {
  ActiveItemId,
  ChamberNumber,
  GunId,
  GunReloadClass,
  PickupState,
  SimEvent,
} from "./types.ts";

export type GungeonMusicMood =
  | "title"
  | "breach"
  | "dungeon"
  | "chamber-1"
  | "chamber-2"
  | "chamber-3"
  | "chamber-4"
  | "chamber-5"
  | "shop"
  | "boss"
  | "dragun"
  | "silent";

export type GungeonStingerKind = "boss-intro" | "victory" | "death";
export type GungeonUiFoleyCue = "hover" | "confirm" | "cancel" | "page-turn" | "wheel-open";
export type GungeonFloorSurface = "stone" | "wood";
export type GungeonBeamElement = "fire" | "energy" | "water";

// Split compiled manifest into always-preloaded SFX/loop bank (~10.5 MB PCM) and lazy LRU music tracks (<= 2 cached, ~28.5 MB peak)
const SFX_ASSETS: readonly CompiledAudioAsset[] = AUDIO_ASSET_LIST.filter(
  (asset) => asset.kind !== "music",
);
const SFX_ASSETS_BY_ID: ReadonlyMap<string, CompiledAudioAsset> = new Map(
  SFX_ASSETS.map((asset) => [asset.id, asset]),
);
const MUSIC_ASSETS_BY_ID: ReadonlyMap<string, CompiledAudioAsset> = new Map(
  AUDIO_ASSET_LIST.filter((asset) => asset.kind === "music").map((asset) => [asset.id, asset]),
);

const MAX_CACHED_MUSIC_BANKS = 2;

// Lightweight fallback synth patterns used ONLY while MP3 buffers decode or in headless Vitest
const DUNGEON_BASS_HZ: readonly number[] = [
  73.42, 73.42, 87.31, 73.42, 98.0, 73.42, 110.0, 82.41, 73.42, 73.42, 87.31, 98.0, 110.0, 98.0,
  87.31, 82.41,
];

const DUNGEON_LEAD_HZ: readonly (number | null)[] = [
  293.66,
  null,
  349.23,
  329.63,
  293.66,
  null,
  220.0,
  null,
  293.66,
  349.23,
  440.0,
  null,
  392.0,
  349.23,
  329.63,
  null,
];

const BOSS_BASS_HZ: readonly number[] = [
  73.42, 73.42, 77.78, 73.42, 110.0, 73.42, 103.83, 98.0, 73.42, 73.42, 116.54, 110.0, 98.0, 87.31,
  77.78, 73.42,
];

const BOSS_LEAD_HZ: readonly (number | null)[] = [
  440.0,
  440.0,
  466.16,
  null,
  587.33,
  523.25,
  466.16,
  440.0,
  392.0,
  null,
  440.0,
  523.25,
  587.33,
  null,
  466.16,
  440.0,
];

const SHOP_BASS_HZ: readonly number[] = [
  110.0, 130.81, 146.83, 130.81, 110.0, 146.83, 164.81, 146.83, 98.0, 123.47, 146.83, 123.47, 110.0,
  130.81, 146.83, 164.81,
];

const SHOP_LEAD_HZ: readonly (number | null)[] = [
  329.63,
  null,
  392.0,
  null,
  440.0,
  392.0,
  329.63,
  null,
  293.66,
  null,
  349.23,
  null,
  392.0,
  329.63,
  293.66,
  null,
];

const STEP_INTERVAL_SEC = 0.145;
const LOOKAHEAD_SEC = 0.1;
const SCHEDULER_TICK_MS = 38;
const ENEMY_HIT_FALLBACK_COOLDOWN_SEC = 0.035;
const CASING_BOUNCE_FALLBACK_COOLDOWN_SEC = 0.055;
const PICKUP_FALLBACK_COOLDOWN_SEC = 0.035;
const STEREO_PAN_SPAN_PX = 480;
const STEREO_PAN_MAX = 0.75;

const GROUP_CLIP_IDS: Readonly<Record<string, readonly string[]>> = {
  "gun-rifle": ["gun-rifle-1", "gun-rifle-2"],
  "enemy-hit": ["enemy-hit-1", "enemy-hit-2"],
  "enemy-death": ["enemy-death-1", "enemy-death-2"],
  "bullet-ricochet": ["bullet-ricochet-1", "bullet-ricochet-2"],
  footstep: ["footstep-1", "footstep-2"],
};

interface MutableSfxOptions {
  gain?: number;
  rate?: number;
  rateJitter?: number;
  detuneCents?: number;
  pan?: number;
  sendToReverb?: number;
  duckMusic?: number;
  cooldownSec?: number;
  maxConcurrent?: number;
}

interface MusicBankEntry {
  readonly clipId: string;
  readonly bank: SoundBank;
  preloadStarted: boolean;
  lastUsedSeq: number;
}

// Hoisted static SFX option presets (zero per-event allocation; all gains <= 1.05; dry rapid combat)
const SFX_STINGER_BOSS_INTRO: PlaySfxOptions = {
  gain: 1.0,
  duckMusic: 0.35,
  sendToReverb: 0.12,
  cooldownSec: 0.25,
  maxConcurrent: 1,
};
const SFX_STINGER_VICTORY: PlaySfxOptions = {
  gain: 1.0,
  duckMusic: 0.38,
  sendToReverb: 0.1,
  cooldownSec: 0.25,
  maxConcurrent: 1,
};
const SFX_STINGER_DEATH: PlaySfxOptions = {
  gain: 0.98,
  duckMusic: 0.48,
  sendToReverb: 0.14,
  cooldownSec: 0.25,
  maxConcurrent: 1,
};
const SFX_DRY_FIRE: PlaySfxOptions = {
  gain: 0.86,
  rateJitter: 0.05,
  cooldownSec: 0.12,
  maxConcurrent: 2,
};
const SFX_WEAPON_SWAP: PlaySfxOptions = {
  gain: 0.82,
  rateJitter: 0.06,
  cooldownSec: 0.06,
  maxConcurrent: 2,
};
const SFX_RELOAD_START: PlaySfxOptions = {
  gain: 0.88,
  rateJitter: 0.04,
  cooldownSec: 0.08,
  maxConcurrent: 2,
};
const SFX_RELOAD_COMPLETE: PlaySfxOptions = {
  gain: 0.94,
  rateJitter: 0.03,
  cooldownSec: 0.08,
  maxConcurrent: 2,
};
const SFX_DODGE_START: PlaySfxOptions = {
  gain: 0.84,
  rateJitter: 0.06,
  cooldownSec: 0.12,
  maxConcurrent: 2,
};
const SFX_DODGE_LAND: PlaySfxOptions = {
  gain: 0.55,
  rateJitter: 0.06,
  cooldownSec: 0.1,
  maxConcurrent: 2,
};
const SFX_FOOTSTEP_STONE: PlaySfxOptions = {
  gain: 0.4,
  rateJitter: 0.1,
  cooldownSec: 0.15,
  maxConcurrent: 2,
};
const SFX_FOOTSTEP_WOOD: PlaySfxOptions = {
  gain: 0.42,
  rateJitter: 0.1,
  cooldownSec: 0.15,
  maxConcurrent: 2,
};
const SFX_BLANK_BLAST: PlaySfxOptions = {
  gain: 1.04,
  duckMusic: 0.42,
  sendToReverb: 0.14,
  cooldownSec: 0.12,
  maxConcurrent: 2,
};
const SFX_TABLE_FLIP: PlaySfxOptions = {
  gain: 0.96,
  rateJitter: 0.06,
  cooldownSec: 0.08,
  maxConcurrent: 2,
};
const SFX_TABLE_SLIDE: PlaySfxOptions = {
  gain: 0.78,
  rateJitter: 0.06,
  cooldownSec: 0.1,
  maxConcurrent: 2,
};
const SFX_TABLE_BREAK: PlaySfxOptions = {
  gain: 0.96,
  rateJitter: 0.07,
  cooldownSec: 0.06,
  maxConcurrent: 3,
};
const SFX_ENEMY_HIT: PlaySfxOptions = {
  gain: 0.88,
  rateJitter: 0.07,
  cooldownSec: 0.035,
  maxConcurrent: 4,
};
const SFX_ENEMY_FIRE: PlaySfxOptions = {
  gain: 0.58,
  rateJitter: 0.1,
  cooldownSec: 0.07,
  maxConcurrent: 3,
};
const SFX_ENEMY_KILL_NORMAL: PlaySfxOptions = {
  gain: 0.92,
  rateJitter: 0.07,
  cooldownSec: 0.04,
  maxConcurrent: 4,
};
const SFX_ENEMY_KILL_BOSS: PlaySfxOptions = {
  gain: 1.04,
  duckMusic: 0.3,
  sendToReverb: 0.12,
  cooldownSec: 0.15,
  maxConcurrent: 1,
};
const SFX_PLAYER_HURT: PlaySfxOptions = {
  gain: 0.98,
  duckMusic: 0.22,
  cooldownSec: 0.08,
  maxConcurrent: 2,
};
const SFX_ARMOR_BREAK: PlaySfxOptions = {
  gain: 1.0,
  duckMusic: 0.24,
  sendToReverb: 0.1,
  cooldownSec: 0.1,
  maxConcurrent: 2,
};
const SFX_PIT_FALL: PlaySfxOptions = {
  gain: 0.88,
  cooldownSec: 0.15,
  maxConcurrent: 1,
};
const SFX_BURN_EXTINGUISH: PlaySfxOptions = {
  gain: 0.82,
  cooldownSec: 0.12,
  maxConcurrent: 2,
};
const SFX_CHEST_OPEN: PlaySfxOptions = {
  gain: 0.96,
  duckMusic: 0.22,
  sendToReverb: 0.08,
  cooldownSec: 0.12,
  maxConcurrent: 2,
};
const SFX_SHOP_BUY: PlaySfxOptions = {
  gain: 0.94,
  cooldownSec: 0.08,
  maxConcurrent: 2,
};
const SFX_SHOP_ERROR: PlaySfxOptions = {
  gain: 0.86,
  cooldownSec: 0.12,
  maxConcurrent: 2,
};
const SFX_BELLO_CALM: PlaySfxOptions = {
  gain: 0.84,
  rateJitter: 0.06,
  cooldownSec: 0.22,
  maxConcurrent: 1,
};
const SFX_BELLO_ANGRY: PlaySfxOptions = {
  gain: 0.96,
  rateJitter: 0.04,
  cooldownSec: 0.22,
  maxConcurrent: 1,
};
const SFX_RICOCHET: PlaySfxOptions = {
  gain: 0.62,
  rateJitter: 0.12,
  cooldownSec: 0.045,
  maxConcurrent: 3,
};
const SFX_ROOM_LOCK: PlaySfxOptions = {
  gain: 0.96,
  sendToReverb: 0.1,
  cooldownSec: 0.15,
  maxConcurrent: 1,
};
const SFX_DOOR_OPEN: PlaySfxOptions = {
  gain: 0.88,
  sendToReverb: 0.08,
  cooldownSec: 0.15,
  maxConcurrent: 2,
};
const SFX_ROOM_CLEAR_CHIME: PlaySfxOptions = {
  gain: 0.86,
  sendToReverb: 0.08,
  cooldownSec: 0.2,
  maxConcurrent: 1,
};
const SFX_TELEPORTER_WARP: PlaySfxOptions = {
  gain: 0.94,
  duckMusic: 0.2,
  sendToReverb: 0.1,
  cooldownSec: 0.2,
  maxConcurrent: 1,
};
const SFX_SECRET_REVEAL: PlaySfxOptions = {
  gain: 0.98,
  duckMusic: 0.28,
  sendToReverb: 0.12,
  cooldownSec: 0.25,
  maxConcurrent: 1,
};
const SFX_SYNERGY_UNLOCK: PlaySfxOptions = {
  gain: 0.96,
  duckMusic: 0.24,
  sendToReverb: 0.1,
  cooldownSec: 0.25,
  maxConcurrent: 1,
};
const SFX_SHRINE_USE: PlaySfxOptions = {
  gain: 0.94,
  duckMusic: 0.2,
  sendToReverb: 0.12,
  cooldownSec: 0.2,
  maxConcurrent: 1,
};
const SFX_HEART_DISPENSER: PlaySfxOptions = {
  gain: 0.88,
  cooldownSec: 0.12,
  maxConcurrent: 2,
};
const SFX_EXPLOSION: PlaySfxOptions = {
  gain: 1.02,
  duckMusic: 0.3,
  sendToReverb: 0.12,
  cooldownSec: 0.07,
  maxConcurrent: 3,
};
const SFX_CASING_BOUNCE: PlaySfxOptions = {
  gain: 0.44,
  rateJitter: 0.14,
  cooldownSec: 0.06,
  maxConcurrent: 3,
};
const SFX_CHAMBER_ENTER: PlaySfxOptions = {
  gain: 0.96,
  duckMusic: 0.22,
  sendToReverb: 0.12,
  cooldownSec: 0.25,
  maxConcurrent: 1,
};
const SFX_PROP_BREAK: PlaySfxOptions = {
  gain: 0.84,
  rateJitter: 0.1,
  cooldownSec: 0.05,
  maxConcurrent: 3,
};
const SFX_ENEMY_VOCAL: PlaySfxOptions = {
  gain: 0.84,
  rateJitter: 0.08,
  cooldownSec: 0.12,
  maxConcurrent: 2,
};
const SFX_BOSS_CUE: PlaySfxOptions = {
  gain: 0.98,
  sendToReverb: 0.1,
  cooldownSec: 0.2,
  maxConcurrent: 2,
};
const SFX_UI_HOVER: PlaySfxOptions = { gain: 0.62, cooldownSec: 0.035, maxConcurrent: 2 };
const SFX_UI_CONFIRM: PlaySfxOptions = { gain: 0.84, cooldownSec: 0.05, maxConcurrent: 2 };
const SFX_UI_CANCEL: PlaySfxOptions = { gain: 0.78, cooldownSec: 0.05, maxConcurrent: 2 };
const SFX_UI_PAGE_TURN: PlaySfxOptions = {
  gain: 0.8,
  rateJitter: 0.06,
  cooldownSec: 0.07,
  maxConcurrent: 2,
};
const SFX_UI_WHEEL_OPEN: PlaySfxOptions = { gain: 0.82, cooldownSec: 0.08, maxConcurrent: 1 };

// Firearms (0 reverb haze, crisp 0ms punch, gains <= 1.02)
const SFX_GUN_PISTOL: PlaySfxOptions = {
  gain: 0.94,
  rateJitter: 0.05,
  cooldownSec: 0.04,
  maxConcurrent: 4,
};
const SFX_GUN_REVOLVER: PlaySfxOptions = {
  gain: 0.96,
  rateJitter: 0.04,
  cooldownSec: 0.05,
  maxConcurrent: 4,
};
const SFX_GUN_HEAVY: PlaySfxOptions = {
  gain: 1.02,
  rateJitter: 0.04,
  cooldownSec: 0.08,
  maxConcurrent: 3,
};
const SFX_GUN_RIFLE: PlaySfxOptions = {
  gain: 0.9,
  rateJitter: 0.05,
  cooldownSec: 0.04,
  maxConcurrent: 4,
};
const SFX_GUN_SMG: PlaySfxOptions = {
  gain: 0.84,
  rateJitter: 0.07,
  cooldownSec: 0.035,
  maxConcurrent: 4,
};
const SFX_GUN_CROSSBOW: PlaySfxOptions = {
  gain: 0.92,
  rateJitter: 0.04,
  cooldownSec: 0.07,
  maxConcurrent: 3,
};
const SFX_GUN_LASER: PlaySfxOptions = {
  gain: 0.9,
  rateJitter: 0.05,
  cooldownSec: 0.045,
  maxConcurrent: 4,
};
const SFX_GUN_ROGUE: PlaySfxOptions = {
  gain: 0.84,
  rate: 1.16,
  rateJitter: 0.05,
  cooldownSec: 0.045,
  maxConcurrent: 4,
};
const SFX_GUN_ARCANE: PlaySfxOptions = {
  gain: 0.92,
  rateJitter: 0.05,
  cooldownSec: 0.06,
  maxConcurrent: 3,
};
const SFX_GUN_SCRAMBLER: PlaySfxOptions = {
  gain: 0.9,
  rate: 1.14,
  rateJitter: 0.06,
  cooldownSec: 0.06,
  maxConcurrent: 3,
};
const SFX_GUN_SHOCK: PlaySfxOptions = {
  gain: 0.92,
  rate: 1.24,
  rateJitter: 0.06,
  cooldownSec: 0.05,
  maxConcurrent: 3,
};
const SFX_GUN_RPG: PlaySfxOptions = {
  gain: 1.0,
  rateJitter: 0.03,
  cooldownSec: 0.14,
  maxConcurrent: 2,
};
const SFX_GUN_MELEE: PlaySfxOptions = {
  gain: 0.9,
  rateJitter: 0.07,
  cooldownSec: 0.07,
  maxConcurrent: 2,
};
const SFX_GUN_DEFLECT: PlaySfxOptions = {
  gain: 0.96,
  rateJitter: 0.06,
  cooldownSec: 0.05,
  maxConcurrent: 3,
};
const SFX_GUN_THROW: PlaySfxOptions = {
  gain: 0.9,
  rateJitter: 0.05,
  cooldownSec: 0.12,
  maxConcurrent: 2,
};
const SFX_GUN_FLAME_IGNITE: PlaySfxOptions = {
  gain: 0.9,
  rateJitter: 0.06,
  cooldownSec: 0.08,
  maxConcurrent: 2,
};

// Active items (dedicated 1-to-1)
const SFX_ACTIVE_STD: PlaySfxOptions = {
  gain: 0.94,
  cooldownSec: 0.1,
  maxConcurrent: 2,
};
const SFX_ACTIVE_REFLECT: PlaySfxOptions = {
  gain: 0.84,
  rateJitter: 0.08,
  cooldownSec: 0.05,
  maxConcurrent: 3,
};

// Pickups (dedicated 1-to-1)
const SFX_PICKUP_CASING: PlaySfxOptions = {
  gain: 0.8,
  rateJitter: 0.1,
  cooldownSec: 0.035,
  maxConcurrent: 4,
};
const SFX_PICKUP_STD: PlaySfxOptions = {
  gain: 0.9,
  rateJitter: 0.04,
  cooldownSec: 0.05,
  maxConcurrent: 3,
};
const SFX_PICKUP_HEART_HALF: PlaySfxOptions = {
  gain: 0.88,
  rate: 1.12,
  rateJitter: 0.04,
  cooldownSec: 0.06,
  maxConcurrent: 3,
};
const SFX_PICKUP_SPREAD_AMMO: PlaySfxOptions = {
  gain: 0.92,
  rate: 1.1,
  cooldownSec: 0.06,
  maxConcurrent: 2,
};
const SFX_PICKUP_MAJOR_DROP: PlaySfxOptions = {
  gain: 0.94,
  duckMusic: 0.18,
  sendToReverb: 0.08,
  cooldownSec: 0.1,
  maxConcurrent: 2,
};
const SFX_PICKUP_HEGEMONY: PlaySfxOptions = {
  gain: 0.94,
  duckMusic: 0.16,
  sendToReverb: 0.08,
  cooldownSec: 0.25,
  maxConcurrent: 2,
};

interface MoodTrackConfig {
  readonly clipId: string | null;
  readonly musicGain: number;
  readonly fadeSec: number;
  readonly dynamicCombatLayer: boolean;
}

function getChamberTrackId(chamber: ChamberNumber): string {
  switch (chamber) {
    case 1:
      return "music-ch1-keep";
    case 2:
      return "music-ch2-proper";
    case 3:
      return "music-ch3-mine";
    case 4:
      return "music-ch4-hollow";
    case 5:
      return "music-ch5-forge";
  }
}

function getMoodTrackConfig(mood: GungeonMusicMood, chamber: ChamberNumber): MoodTrackConfig {
  switch (mood) {
    case "title":
      return { clipId: "music-title", musicGain: 0.5, fadeSec: 0.6, dynamicCombatLayer: false };
    case "breach":
      return { clipId: "music-breach", musicGain: 0.46, fadeSec: 0.8, dynamicCombatLayer: false };
    case "dungeon":
      return {
        clipId: getChamberTrackId(chamber),
        musicGain: 0.48,
        fadeSec: 0.85,
        dynamicCombatLayer: true,
      };
    case "chamber-1":
      return {
        clipId: "music-ch1-keep",
        musicGain: 0.48,
        fadeSec: 0.85,
        dynamicCombatLayer: true,
      };
    case "chamber-2":
      return {
        clipId: "music-ch2-proper",
        musicGain: 0.48,
        fadeSec: 0.85,
        dynamicCombatLayer: true,
      };
    case "chamber-3":
      return {
        clipId: "music-ch3-mine",
        musicGain: 0.48,
        fadeSec: 0.85,
        dynamicCombatLayer: true,
      };
    case "chamber-4":
      return {
        clipId: "music-ch4-hollow",
        musicGain: 0.46,
        fadeSec: 0.85,
        dynamicCombatLayer: true,
      };
    case "chamber-5":
      return {
        clipId: "music-ch5-forge",
        musicGain: 0.5,
        fadeSec: 0.85,
        dynamicCombatLayer: true,
      };
    case "shop":
      return { clipId: "music-shop", musicGain: 0.48, fadeSec: 0.65, dynamicCombatLayer: false };
    case "boss":
      return { clipId: "music-boss", musicGain: 0.54, fadeSec: 0.45, dynamicCombatLayer: false };
    case "dragun":
      return { clipId: "music-dragun", musicGain: 0.56, fadeSec: 0.45, dynamicCombatLayer: false };
    case "silent":
      return { clipId: null, musicGain: 0.48, fadeSec: 0.35, dynamicCombatLayer: false };
  }
}

export class GungeonAudio {
  private ctx: AudioContext | null = null;
  private ownsContext = false;
  private readonly sfxBank: SoundBank;
  private readonly musicBanks = new Map<string, MusicBankEntry>();
  private musicLruSeq = 0;
  private activeMusicClipId: string | null = null;

  private masterBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private sfxBus: GainNode | null = null;
  private readonly scheduler: WebAudioLookaheadScheduler;

  private musicActive = false;
  private muted = false;
  private hidden = false;
  private mood: GungeonMusicMood = "dungeon";
  private chamber: ChamberNumber = 1;
  private inCombat = false;
  private slowMoActive = false;
  private surface: GungeonFloorSurface = "stone";
  private activeBeamElement: GungeonBeamElement | null = null;
  private fireLoopActive = false;
  private listenerX = 0;

  private sfxPreloadStarted = false;
  private unsubscribeVisibility: (() => void) | null = null;
  private lastEnemyHitFallbackTime = -1;
  private lastCasingFallbackTime = -1;
  private lastPickupFallbackTime = -1;
  private resumePending = false;
  private lifecycleGen = 0;
  private unlocked = false;
  private musicDuckMultiplier = 1;
  private musicDuckHoldTimer: ReturnType<typeof setTimeout> | null = null;
  private musicDuckReleaseTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly scratchSfxOptions: MutableSfxOptions = {};

  constructor(private readonly getSharedAudioContext?: () => AudioContext | null) {
    this.sfxBank = new SoundBank(SFX_ASSETS, {
      masterGain: 1,
      sfxGain: 0.9,
      musicGain: 0.5,
      reverbWet: 0.06,
      enableCompressor: true,
    });
    this.scheduler = new WebAudioLookaheadScheduler({
      tickMs: SCHEDULER_TICK_MS,
      lookaheadSec: LOOKAHEAD_SEC,
      stepDurationSec: STEP_INTERVAL_SEC,
      loopSteps: 64,
      canSchedule: () =>
        this.musicActive &&
        !this.muted &&
        !this.hidden &&
        this.mood !== "silent" &&
        this.musicBus !== null &&
        !this.isActiveMoodSampleLoaded(),
      onStep: (_ctx, when, stepIndex) => {
        this.scheduleFallbackMusicStep(when, stepIndex);
      },
    });
  }

  get currentMood(): GungeonMusicMood {
    return this.mood;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  get isMusicRunning(): boolean {
    return this.musicActive;
  }

  get loadedClipCount(): number {
    let loaded = this.sfxBank.getLoadedCount();
    for (const entry of this.musicBanks.values()) {
      loaded += entry.bank.getLoadedCount();
    }
    return loaded;
  }

  get totalClipCount(): number {
    return AUDIO_ASSET_LIST.length;
  }

  unlock(): void {
    if (this.unlocked && this.ctx?.state === "running") {
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    this.startSfxPreloadIfNeeded(ctx);
    if (ctx.state === "suspended") {
      this.unlocked = false;
      this.requestResume(ctx);
    } else if (ctx.state === "running") {
      this.unlocked = true;
      this.syncMasterGain();
      this.applyFallbackFilterForMood();
      this.applyMusicAndSfxLowpass(0.14);
      if (this.musicActive && !this.isDocumentHidden()) {
        this.syncMusicPlayback();
      }
    }
  }

  setChamber(chamber: ChamberNumber): void {
    if (this.chamber === chamber) {
      return;
    }
    this.chamber = chamber;
    if (this.mood === "dungeon") {
      const config = getMoodTrackConfig(this.mood, this.chamber);
      this.applyDynamicMusicVolumes();
      this.applyMusicAndSfxLowpass(0.22);
      if (this.musicActive && !this.hidden) {
        this.syncMusicPlayback(config.fadeSec);
      }
    }
  }

  setMood(mood: GungeonMusicMood): void {
    if (this.mood === mood) {
      return;
    }
    this.mood = mood;
    this.applyFallbackFilterForMood();
    this.applyDynamicMusicVolumes();
    this.applyMusicAndSfxLowpass(0.22);
    if (this.musicActive && !this.hidden) {
      const config = getMoodTrackConfig(mood, this.chamber);
      this.syncMusicPlayback(config.fadeSec);
    }
  }

  setCombatIntensity(inCombat: boolean): void {
    if (this.inCombat === inCombat) {
      return;
    }
    this.inCombat = inCombat;
    this.applyDynamicMusicVolumes();
    this.applyMusicAndSfxLowpass(inCombat ? 0.22 : 0.35);
    this.applyFallbackFilterForMood();
  }

  setSlowMo(active: boolean): void {
    if (this.slowMoActive === active) {
      return;
    }
    this.slowMoActive = active;
    this.applyDynamicMusicVolumes();
    this.applyMusicAndSfxLowpass(0.14);
    this.applyFallbackFilterForMood();
  }

  duckActiveMusic(depth: number, holdSec = 0.2, releaseSec = 0.35): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running" || this.muted || this.hidden || !this.musicActive) {
      return;
    }
    const clampedDepth = Math.max(0, Math.min(0.85, depth));
    if (clampedDepth <= 0) {
      return;
    }
    const targetMult = Math.max(0.15, 1 - clampedDepth);
    this.musicDuckMultiplier = Math.min(this.musicDuckMultiplier, targetMult);
    this.applyDynamicMusicVolumes();

    this.clearMusicDuckTimers(false);
    const gen = this.lifecycleGen;
    const holdMs = Math.max(30, Math.round(Math.max(0, holdSec) * 1000));
    const safeReleaseSec = Math.max(0.06, releaseSec);

    this.musicDuckHoldTimer = setTimeout(() => {
      this.musicDuckHoldTimer = null;
      if (
        gen !== this.lifecycleGen ||
        !this.ctx ||
        this.ctx.state !== "running" ||
        !this.musicActive ||
        this.muted ||
        this.hidden
      ) {
        this.musicDuckMultiplier = 1;
        return;
      }
      const startMult = this.musicDuckMultiplier;
      const steps = Math.max(1, Math.min(4, Math.round(safeReleaseSec / 0.08)));
      const stepMs = Math.max(40, Math.round((safeReleaseSec * 1000) / steps));
      let stepIndex = 0;

      const tickRelease = (): void => {
        this.musicDuckReleaseTimer = null;
        if (
          gen !== this.lifecycleGen ||
          !this.ctx ||
          this.ctx.state !== "running" ||
          !this.musicActive ||
          this.muted ||
          this.hidden
        ) {
          this.musicDuckMultiplier = 1;
          return;
        }
        stepIndex += 1;
        const progress = Math.min(1, stepIndex / steps);
        this.musicDuckMultiplier = startMult + (1 - startMult) * progress;
        this.applyDynamicMusicVolumes();
        if (stepIndex < steps) {
          this.musicDuckReleaseTimer = setTimeout(tickRelease, stepMs);
        } else {
          this.musicDuckMultiplier = 1;
        }
      };

      tickRelease();
    }, holdMs);
  }

  setSurface(surface: GungeonFloorSurface): void {
    this.surface = surface;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.clearMusicDuckTimers(true);
    }
    this.syncMasterGain();
    if (!muted) {
      this.applyDynamicMusicVolumes();
    }
  }

  setListenerX(worldX: number): void {
    if (Number.isFinite(worldX)) {
      this.listenerX = worldX;
    }
  }

  startMusic(): void {
    if (this.musicActive) {
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    this.startSfxPreloadIfNeeded(ctx);
    this.musicActive = true;
    this.hidden = this.isDocumentHidden();
    this.setAllBanksSuspended(this.hidden);
    this.attachVisibilityListener();
    this.syncMasterGain();
    this.applyFallbackFilterForMood();
    if (!this.hidden) {
      this.resumeMusic();
    }
  }

  stopMusic(): void {
    this.clearMusicDuckTimers(true);
    if (!this.musicActive) {
      return;
    }
    this.musicActive = false;
    this.detachVisibilityListener();
    this.scheduler.stop();
    this.detachFallbackMusicBus();
    this.stopAllMusicBanks(0.25);
    this.activeMusicClipId = null;
  }

  syncBeamLoop(element: GungeonBeamElement | null): void {
    if (this.activeBeamElement === element && element === null) {
      return;
    }
    this.activeBeamElement = element;
    const mutedOrHidden = this.muted || this.hidden;
    const rate = this.slowMoActive ? 0.72 : 1.0;
    const lp = this.slowMoActive ? 900 : 18000;
    this.sfxBank.syncLoop("loop-beam-fire", {
      active: !mutedOrHidden && element === "fire",
      gain: 0.68,
      playbackRate: rate,
      lowpassHz: lp,
      fadeSec: 0.06,
    });
    this.sfxBank.syncLoop("loop-beam-energy", {
      active: !mutedOrHidden && element === "energy",
      gain: 0.66,
      playbackRate: rate,
      lowpassHz: lp,
      fadeSec: 0.06,
    });
    this.sfxBank.syncLoop("loop-beam-water", {
      active: !mutedOrHidden && element === "water",
      gain: 0.66,
      playbackRate: rate,
      lowpassHz: lp,
      fadeSec: 0.06,
    });
  }

  syncFireLoop(active: boolean): void {
    if (this.fireLoopActive === active && !active) {
      return;
    }
    this.fireLoopActive = active;
    this.sfxBank.syncLoop("loop-fire-crackle", {
      active: active && !this.muted && !this.hidden,
      gain: 0.45,
      playbackRate: this.slowMoActive ? 0.75 : 1.0,
      lowpassHz: this.slowMoActive ? 850 : 16000,
      fadeSec: 0.14,
    });
  }

  playUiFoley(cue: GungeonUiFoleyCue): void {
    switch (cue) {
      case "hover":
        if (!this.tryPlaySample("ui-hover-click", SFX_UI_HOVER)) {
          this.playTone("triangle", 1100, 880, 0.02, 0.06);
        }
        break;
      case "confirm":
        if (!this.tryPlaySample("ui-confirm-latch", SFX_UI_CONFIRM)) {
          this.playTone("square", 520, 780, 0.045, 0.1);
        }
        break;
      case "cancel":
        if (!this.tryPlaySample("ui-cancel-thud", SFX_UI_CANCEL)) {
          this.playTone("triangle", 260, 140, 0.045, 0.09);
        }
        break;
      case "page-turn":
        if (!this.tryPlaySample("ui-page-turn", SFX_UI_PAGE_TURN)) {
          this.playTone("triangle", 480, 720, 0.06, 0.07);
        }
        break;
      case "wheel-open":
        if (!this.tryPlaySample("ui-wheel-open", SFX_UI_WHEEL_OPEN)) {
          this.playTone("sine", 540, 320, 0.07, 0.09);
        }
        break;
    }
  }

  playUiHover(): void {
    this.playUiFoley("hover");
  }

  playUiConfirm(): void {
    this.playUiFoley("confirm");
  }

  playUiCancel(): void {
    this.playUiFoley("cancel");
  }

  playPageTurn(): void {
    this.playUiFoley("page-turn");
  }

  playStinger(kind: GungeonStingerKind): void {
    if (this.muted || this.hidden) {
      return;
    }
    switch (kind) {
      case "boss-intro":
        if (!this.tryPlaySample("stinger-boss-intro", SFX_STINGER_BOSS_INTRO)) {
          this.playTone("sawtooth", 110, 82.41, 0.28, 0.26);
          this.playTone("square", 220, 146.83, 0.34, 0.22, 0.12);
        }
        break;
      case "victory":
        if (!this.tryPlaySample("stinger-victory", SFX_STINGER_VICTORY)) {
          this.playTone("square", 523.25, 659.25, 0.12, 0.2);
          this.playTone("square", 659.25, 783.99, 0.12, 0.2, 0.11);
          this.playTone("triangle", 783.99, 1046.5, 0.3, 0.24, 0.22);
        }
        break;
      case "death":
        if (!this.tryPlaySample("stinger-death", SFX_STINGER_DEATH)) {
          this.playTone("sawtooth", 220, 72, 0.24, 0.28);
          this.playTone("triangle", 146.83, 73.42, 0.45, 0.22, 0.16);
        }
        break;
    }
  }

  playEvents(events: readonly SimEvent[]): void {
    for (const ev of events) {
      this.playEvent(ev);
    }
  }

  playEvent(ev: SimEvent): void {
    switch (ev.type) {
      case "gun-fire":
        this.playGunshot(ev.gunId, ev.x);
        break;
      case "gun-throw":
        if (!this.tryPlaySample("gun-throw", SFX_GUN_THROW, this.computePan(ev.x))) {
          this.playTone("sine", 540, 260, 0.1, 0.14);
        }
        break;
      case "melee-swing": {
        const pan = this.computePan(ev.x);
        if (!this.tryPlaySample("gun-melee-swing", SFX_GUN_MELEE, pan)) {
          this.playTone("triangle", 460, 220, 0.08, 0.14);
        }
        if (ev.deflected && !this.tryPlaySample("gun-melee-deflect", SFX_GUN_DEFLECT, pan)) {
          this.playTone("sine", 1760, 2640, 0.1, 0.16);
        }
        break;
      }
      case "dry-fire":
        if (!this.tryPlaySample("gun-dry-fire", SFX_DRY_FIRE, this.computePan(ev.x))) {
          this.playTone("square", 860, 620, 0.03, 0.12);
        }
        break;
      case "weapon-swap":
        if (!this.tryPlaySample("weapon-swap", SFX_WEAPON_SWAP)) {
          this.playTone("triangle", 420, 560, 0.045, 0.11);
        }
        break;
      case "reload-start":
        this.playReloadStart(ev.reloadClass);
        break;
      case "reload-complete":
        this.playReloadComplete(ev.reloadClass);
        break;
      case "dodge-start":
        if (!this.tryPlaySample("dodge-roll", SFX_DODGE_START, this.computePan(ev.x))) {
          this.playTone("sine", 240, 480, 0.09, 0.16);
        }
        break;
      case "dodge-land":
        if (!this.tryPlaySample("dodge-land", SFX_DODGE_LAND, this.computePan(ev.x))) {
          this.playTone("triangle", 150, 75, 0.06, 0.12);
        }
        break;
      case "footstep": {
        const pan = this.computePan(ev.x);
        if (this.surface === "wood") {
          if (!this.tryPlaySample("footstep-wood", SFX_FOOTSTEP_WOOD, pan)) {
            this.playTone("triangle", 190, 105, 0.03, 0.04);
          }
        } else if (!this.tryPlayGroup("footstep", SFX_FOOTSTEP_STONE, pan)) {
          this.playTone("triangle", 170, 92, 0.03, 0.04);
        }
        break;
      }
      case "blank-blast":
        if (!this.tryPlaySample("blank-blast", SFX_BLANK_BLAST, this.computePan(ev.x))) {
          this.playTone("sine", 620, 70, 0.34, 0.3);
          this.playTone("sawtooth", 280, 52, 0.28, 0.22, 0.02);
        }
        break;
      case "active-item-use":
        this.playActiveItemUse(ev.itemId, ev.x);
        break;
      case "active-result": {
        const pan = this.computePan(ev.x);
        if (ev.result === "jam") {
          if (!this.tryPlaySample("active-lockpick-jam", SFX_ACTIVE_STD, pan)) {
            this.playTone("sawtooth", 160, 110, 0.1, 0.15);
          }
        } else if (ev.result === "reflect") {
          if (!this.tryPlaySample("active-lead-reflect", SFX_ACTIVE_REFLECT, pan)) {
            this.playTone("sine", 2200, 3200, 0.06, 0.12);
          }
        } else if (!this.tryPlaySample("active-lockpick-rattle", SFX_ACTIVE_STD, pan)) {
          this.playTone("sine", 880, 1320, 0.08, 0.14);
        }
        break;
      }
      case "table-flip":
        if (!this.tryPlaySample("table-flip", SFX_TABLE_FLIP, this.computePan(ev.x))) {
          this.playTone("sawtooth", 190, 95, 0.12, 0.22);
          this.playTone("triangle", 320, 140, 0.08, 0.14, 0.05);
        }
        break;
      case "table-slide":
        if (!this.tryPlaySample("table-slide", SFX_TABLE_SLIDE, this.computePan(ev.x))) {
          this.playTone("triangle", 380, 620, 0.08, 0.1);
        }
        break;
      case "table-break":
        if (!this.tryPlaySample("table-break", SFX_TABLE_BREAK, this.computePan(ev.x))) {
          this.playTone("sawtooth", 240, 62, 0.16, 0.24);
        }
        break;
      case "enemy-hit":
        if (
          !this.tryPlayGroup("enemy-hit", SFX_ENEMY_HIT, this.computePan(ev.x)) &&
          this.allowRateLimitedFallback("enemy-hit")
        ) {
          this.playTone("square", 320, 180, 0.045, 0.12);
        }
        break;
      case "enemy-fire":
        if (!this.tryPlaySample("enm-gun-fire", SFX_ENEMY_FIRE, this.computePan(ev.x))) {
          this.playTone("triangle", 380, 180, 0.045, 0.07);
        }
        break;
      case "enemy-kill": {
        const pan = this.computePan(ev.x);
        if (ev.isBoss) {
          if (!this.tryPlaySample("boss-death", SFX_ENEMY_KILL_BOSS, pan)) {
            this.playTone("sawtooth", 220, 52, 0.35, 0.26);
          }
        } else if (!this.tryPlayGroup("enemy-death", SFX_ENEMY_KILL_NORMAL, pan)) {
          this.playTone("sawtooth", 280, 64, 0.14, 0.22);
        }
        break;
      }
      case "enemy-vocal":
        this.playEnemyVocal(ev.cue, ev.x);
        break;
      case "boss-cue":
        this.playBossCue(ev.cue, ev.x);
        break;
      case "player-hit": {
        const pan = this.computePan(ev.x);
        if (!this.tryPlaySample("player-hurt", SFX_PLAYER_HURT, pan)) {
          this.playTone("sawtooth", 170, 58, 0.22, 0.28);
          this.playTone("square", 110, 48, 0.18, 0.2, 0.03);
        }
        if (ev.armorBroken && !this.tryPlaySample("armor-break", SFX_ARMOR_BREAK, pan)) {
          this.playTone("square", 980, 240, 0.14, 0.22);
        }
        break;
      }
      case "pit-fall":
        if (!this.tryPlaySample("pit-fall", SFX_PIT_FALL, this.computePan(ev.x))) {
          this.playTone("sine", 780, 180, 0.22, 0.16);
        }
        break;
      case "burn-extinguish":
        if (!this.tryPlaySample("burn-extinguish", SFX_BURN_EXTINGUISH, this.computePan(ev.x))) {
          this.playTone("triangle", 1200, 480, 0.09, 0.1);
        }
        break;
      case "pickup":
        this.playPickup(ev.kind, ev.x);
        break;
      case "chest-open":
        if (!this.tryPlaySample("chest-open", SFX_CHEST_OPEN, this.computePan(ev.x))) {
          this.playTone("triangle", 392, 523.25, 0.11, 0.2);
          this.playTone("triangle", 523.25, 783.99, 0.18, 0.22, 0.09);
        }
        break;
      case "shop-buy":
        if (!this.tryPlaySample("shop-buy", SFX_SHOP_BUY, this.computePan(ev.x))) {
          this.playTone("sine", 659.25, 987.77, 0.09, 0.18);
          this.playTone("sine", 987.77, 1318.51, 0.13, 0.18, 0.075);
        }
        break;
      case "shop-error":
        if (!this.tryPlaySample("shop-error", SFX_SHOP_ERROR, this.computePan(ev.x))) {
          this.playTone("sawtooth", 185, 130, 0.12, 0.18);
        }
        break;
      case "bello-speak":
        if (
          !this.tryPlaySample(
            ev.angry ? "bello-angry-grunt" : "bello-mumble",
            ev.angry ? SFX_BELLO_ANGRY : SFX_BELLO_CALM,
          )
        ) {
          this.playTone("triangle", ev.angry ? 140 : 210, ev.angry ? 95 : 250, 0.08, 0.09);
        }
        break;
      case "bullet-ricochet":
      case "pillar-chip":
        if (!this.tryPlayGroup("bullet-ricochet", SFX_RICOCHET, this.computePan(ev.x))) {
          this.playTone("sine", 1450, 920, 0.04, 0.08);
        }
        break;
      case "pot-shatter":
        if (!this.tryPlaySample("prop-pot-shatter", SFX_PROP_BREAK, this.computePan(ev.x))) {
          this.playTone("square", 1400, 620, 0.06, 0.1);
        }
        break;
      case "goop-splash": {
        const pan = this.computePan(ev.x);
        const clip = ev.kind === "poison" ? "prop-poison-hiss" : "prop-water-splash";
        if (!this.tryPlaySample(clip, SFX_PROP_BREAK, pan)) {
          this.playTone("sine", 420, 840, 0.07, 0.1);
        }
        break;
      }
      case "heart-dispenser-use":
        if (!this.tryPlaySample("heart-dispenser", SFX_HEART_DISPENSER, this.computePan(ev.x))) {
          this.playTone("sine", 587.33, 880, 0.1, 0.14);
        }
        break;
      case "shrine-use":
        if (!this.tryPlaySample("shrine-activate", SFX_SHRINE_USE, this.computePan(ev.x))) {
          this.playTone("sine", 293.66, 587.33, 0.25, 0.18);
        }
        break;
      case "room-lock":
        if (!this.tryPlaySample("door-lock", SFX_ROOM_LOCK)) {
          this.playTone("sawtooth", 140, 68, 0.14, 0.2);
        }
        break;
      case "room-clear":
        if (!this.tryPlaySample("door-open", SFX_DOOR_OPEN)) {
          this.playTone("triangle", 440, 554.37, 0.1, 0.16);
        }
        this.tryPlaySample("room-clear-chime", SFX_ROOM_CLEAR_CHIME);
        break;
      case "door-open":
        if (!this.tryPlaySample("door-open", SFX_DOOR_OPEN)) {
          this.playTone("triangle", 260, 390, 0.11, 0.14);
        }
        break;
      case "teleporter-warp":
        if (!this.tryPlaySample("teleporter-warp", SFX_TELEPORTER_WARP, this.computePan(ev.x))) {
          this.playTone("sine", 260, 1180, 0.28, 0.2);
          this.playTone("triangle", 520, 1560, 0.22, 0.14, 0.06);
        }
        break;
      case "secret-open":
        if (!this.tryPlaySample("secret-reveal", SFX_SECRET_REVEAL, this.computePan(ev.x))) {
          this.playTone("triangle", 587.33, 880, 0.14, 0.2);
          this.playTone("triangle", 880, 1174.66, 0.24, 0.22, 0.11);
        }
        break;
      case "synergy-unlock":
        if (!this.tryPlaySample("synergy-unlock", SFX_SYNERGY_UNLOCK)) {
          this.playTone("triangle", 587.33, 880, 0.14, 0.18);
          this.playTone("triangle", 880, 1174.66, 0.24, 0.2, 0.1);
        }
        break;
      case "boss-intro":
        this.playStinger("boss-intro");
        break;
      case "boss-defeated":
        this.playStinger("victory");
        this.tryPlaySample("pickup-hegemony", SFX_PICKUP_HEGEMONY);
        break;
      case "explosion":
        if (!this.tryPlaySample("explosion", SFX_EXPLOSION, this.computePan(ev.x))) {
          this.playTone("sawtooth", 150, 38, 0.28, 0.3);
          this.playTone("triangle", 95, 32, 0.32, 0.24, 0.03);
        }
        break;
      case "casing-bounce":
        if (
          !this.tryPlaySample("casing-bounce", SFX_CASING_BOUNCE) &&
          this.allowRateLimitedFallback("casing-bounce")
        ) {
          this.playTone("sine", 1600, 1280, 0.025, 0.05);
        }
        break;
      case "chamber-enter":
        this.setChamber(ev.chamber);
        if (!this.tryPlaySample("chamber-enter", SFX_CHAMBER_ENTER)) {
          this.playTone("triangle", 196, 293.66, 0.18, 0.2);
          this.playTone("triangle", 293.66, 392, 0.25, 0.2, 0.15);
        }
        break;
      case "world-popup":
        if (ev.text.includes("KEEP CREDIT")) {
          if (!this.tryPlaySample("pickup-hegemony", SFX_PICKUP_HEGEMONY, this.computePan(ev.x))) {
            this.playTone("triangle", 783.99, 1174.66, 0.14, 0.16);
          }
        }
        break;
      case "mag-eject":
        // Pure visual telemetry event
        break;
    }
  }

  dispose(): void {
    this.lifecycleGen += 1;
    this.clearMusicDuckTimers(true);
    this.stopMusic();
    this.syncBeamLoop(null);
    this.syncFireLoop(false);
    this.detachVisibilityListener();
    this.scheduler.reset();
    this.sfxBank.detachContext();
    this.sfxBank.dispose();
    for (const entry of this.musicBanks.values()) {
      entry.bank.detachContext();
      entry.bank.dispose();
    }
    this.musicBanks.clear();
    this.disconnectFallbackBus();
    if (this.ctx && this.ownsContext) {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.ownsContext = false;
    this.sfxPreloadStarted = false;
    this.activeMusicClipId = null;
    this.inCombat = false;
    this.slowMoActive = false;
    this.resumePending = false;
    this.unlocked = false;
    this.hidden = false;
    this.lastEnemyHitFallbackTime = -1;
    this.lastCasingFallbackTime = -1;
    this.lastPickupFallbackTime = -1;
  }

  private playGunshot(gunId: GunId, worldX: number): void {
    const pan = this.computePan(worldX);
    switch (gunId) {
      case "marine-sidearm":
        if (!this.tryPlaySample("gun-pistol", SFX_GUN_PISTOL, pan)) {
          this.playTone("square", 340, 110, 0.075, 0.19);
        }
        break;
      case "rusty-sidearm":
        if (!this.tryPlaySample("gun-rusty", SFX_GUN_PISTOL, pan)) {
          this.playTone("square", 300, 96, 0.08, 0.19);
        }
        break;
      case "budget-revolver":
        if (!this.tryPlaySample("gun-revolver", SFX_GUN_REVOLVER, pan)) {
          this.playTone("sawtooth", 270, 84, 0.095, 0.21);
        }
        break;
      case "magnum":
        if (!this.tryPlaySample("gun-magnum", SFX_GUN_HEAVY, pan)) {
          this.playTone("sawtooth", 220, 62, 0.12, 0.24);
        }
        break;
      case "sawed-off":
        if (!this.tryPlaySample("gun-sawed-off", SFX_GUN_HEAVY, pan)) {
          this.playTone("sawtooth", 185, 58, 0.13, 0.25);
        }
        break;
      case "shotgun-full":
        if (!this.tryPlaySample("gun-shotgun", SFX_GUN_HEAVY, pan)) {
          this.playTone("sawtooth", 170, 52, 0.14, 0.26);
        }
        break;
      case "ak-47":
        if (!this.tryPlayGroup("gun-rifle", SFX_GUN_RIFLE, pan)) {
          this.playTone("square", 320, 102, 0.065, 0.2);
        }
        break;
      case "thompson":
        if (!this.tryPlaySample("gun-smg", SFX_GUN_SMG, pan)) {
          this.playTone("square", 360, 128, 0.055, 0.18);
        }
        break;
      case "sniper-rifle":
        if (!this.tryPlaySample("gun-sniper", SFX_GUN_HEAVY, pan)) {
          this.playTone("sawtooth", 420, 72, 0.14, 0.24);
        }
        break;
      case "crossbow":
        if (!this.tryPlaySample("gun-crossbow", SFX_GUN_CROSSBOW, pan)) {
          this.playTone("triangle", 420, 190, 0.075, 0.18);
        }
        break;
      case "laser-rifle":
        if (!this.tryPlaySample("gun-laser", SFX_GUN_LASER, pan)) {
          this.playTone("sine", 860, 260, 0.09, 0.18);
        }
        break;
      case "rogue-special":
        if (!this.tryPlaySample("gun-laser", SFX_GUN_ROGUE, pan)) {
          this.playTone("sine", 940, 310, 0.075, 0.17);
        }
        break;
      case "megahand":
        if (!this.tryPlaySample("gun-plasma-charge", SFX_GUN_HEAVY, pan)) {
          this.playTone("sine", 980, 180, 0.14, 0.22);
        }
        break;
      case "railgun":
        if (!this.tryPlaySample("gun-railgun", SFX_GUN_HEAVY, pan)) {
          this.playTone("sawtooth", 1200, 140, 0.16, 0.24);
        }
        break;
      case "hexagun":
        if (!this.tryPlaySample("gun-arcane", SFX_GUN_ARCANE, pan)) {
          this.playTone("triangle", 640, 210, 0.11, 0.2);
        }
        break;
      case "scrambler":
        if (!this.tryPlaySample("gun-arcane", SFX_GUN_SCRAMBLER, pan)) {
          this.playTone("triangle", 760, 260, 0.1, 0.19);
        }
        break;
      case "shock-rifle":
        if (!this.tryPlaySample("gun-arcane", SFX_GUN_SHOCK, pan)) {
          this.playTone("sine", 1100, 320, 0.08, 0.18);
        }
        break;
      case "rpg-launcher":
        if (!this.tryPlaySample("gun-rpg-launch", SFX_GUN_RPG, pan)) {
          this.playTone("sawtooth", 130, 44, 0.22, 0.28);
        }
        break;
      case "blasphemy":
      case "casey":
        if (!this.tryPlaySample("gun-melee-swing", SFX_GUN_MELEE, pan)) {
          this.playTone("triangle", 460, 220, 0.08, 0.14);
        }
        break;
      case "demon-head":
      case "flamethrower":
        if (!this.tryPlaySample("gun-flame-whoosh", SFX_GUN_FLAME_IGNITE, pan)) {
          this.playTone("sawtooth", 240, 110, 0.08, 0.14);
        }
        break;
      case "proton-backpack":
        if (!this.tryPlaySample("gun-laser", SFX_GUN_LASER, pan)) {
          this.playTone("sine", 780, 340, 0.08, 0.14);
        }
        break;
      case "mega-douser":
        if (!this.tryPlaySample("prop-water-splash", SFX_GUN_SMG, pan)) {
          this.playTone("sine", 420, 680, 0.07, 0.12);
        }
        break;
    }
  }

  private playReloadStart(reloadClass?: GunReloadClass): void {
    switch (reloadClass) {
      case "revolver":
        if (!this.tryPlaySample("reload-revolver-spin", SFX_RELOAD_START)) {
          this.playTone("triangle", 520, 340, 0.08, 0.14);
        }
        break;
      case "shotgun":
        if (!this.tryPlaySample("reload-start", SFX_RELOAD_START)) {
          this.playTone("sawtooth", 240, 120, 0.08, 0.16);
        }
        break;
      case "energy":
        if (!this.tryPlaySample("reload-energy-vent", SFX_RELOAD_START)) {
          this.playTone("sine", 880, 320, 0.09, 0.14);
        }
        break;
      case "crossbow":
        if (!this.tryPlaySample("reload-crossbow-winch", SFX_RELOAD_START)) {
          this.playTone("triangle", 360, 520, 0.08, 0.14);
        }
        break;
      default:
        if (!this.tryPlaySample("reload-start", SFX_RELOAD_START)) {
          this.playTone("triangle", 320, 210, 0.06, 0.14);
        }
        break;
    }
  }

  private playReloadComplete(reloadClass?: GunReloadClass): void {
    if (reloadClass === "shotgun") {
      if (!this.tryPlaySample("reload-shotgun-pump", SFX_RELOAD_COMPLETE)) {
        this.playTone("square", 320, 540, 0.08, 0.16);
      }
      return;
    }
    if (!this.tryPlaySample("reload-complete", SFX_RELOAD_COMPLETE)) {
      this.playTone("square", 460, 680, 0.06, 0.15);
      this.playTone("triangle", 760, 920, 0.08, 0.16, 0.055);
    }
  }

  private playActiveItemUse(itemId: ActiveItemId, worldX: number): void {
    const pan = this.computePan(worldX);
    switch (itemId) {
      case "supply-drop":
        if (!this.tryPlaySample("active-supply-drop", SFX_ACTIVE_STD, pan)) {
          this.playTone("triangle", 340, 520, 0.14, 0.18);
        }
        break;
      case "trusty-lockpicks":
        if (!this.tryPlaySample("active-lockpick-rattle", SFX_ACTIVE_STD, pan)) {
          this.playTone("sine", 740, 980, 0.09, 0.16);
        }
        break;
      case "molotov":
        if (!this.tryPlaySample("active-molotov-shatter", SFX_ACTIVE_STD, pan)) {
          this.playTone("sawtooth", 300, 140, 0.14, 0.16);
        }
        break;
      case "medkit":
        if (!this.tryPlaySample("active-medkit", SFX_ACTIVE_STD, pan)) {
          this.playTone("sine", 587.33, 880, 0.18, 0.18);
        }
        break;
      case "potion-of-lead-skin":
        if (!this.tryPlaySample("active-lead-skin", SFX_ACTIVE_STD, pan)) {
          this.playTone("square", 320, 740, 0.18, 0.18);
        }
        break;
      case "bomb":
        if (!this.tryPlaySample("active-bomb-fuse", SFX_ACTIVE_STD, pan)) {
          this.playTone("triangle", 210, 110, 0.1, 0.16);
        }
        break;
      case "ice-cube":
        if (!this.tryPlaySample("active-ice-cube", SFX_ACTIVE_STD, pan)) {
          this.playTone("sine", 1174.66, 1760, 0.16, 0.16);
        }
        break;
      case "double-vision":
        if (!this.tryPlaySample("active-double-vision", SFX_ACTIVE_STD, pan)) {
          this.playTone("sine", 440, 659.25, 0.16, 0.16);
        }
        break;
      case "elder-blank":
        if (!this.tryPlaySample("blank-blast", SFX_BLANK_BLAST, pan)) {
          this.playTone("sine", 620, 70, 0.34, 0.3);
        }
        break;
      case "chaff-grenade":
        if (!this.tryPlaySample("active-chaff", SFX_ACTIVE_STD, pan)) {
          this.playTone("square", 680, 220, 0.12, 0.16);
        }
        break;
    }
  }

  private playEnemyVocal(
    cue: "kin" | "shotgun" | "blob" | "book" | "bat" | "sniper-lock" | "mimic",
    worldX: number,
  ): void {
    const pan = this.computePan(worldX);
    const clipMap: Readonly<Record<typeof cue, string>> = {
      kin: "enm-kin-chirp",
      shotgun: "enm-shotgun-groan",
      blob: "enm-blob-squelch",
      book: "enm-book-pages",
      bat: "enm-bat-squeak",
      "sniper-lock": "enm-sniper-lock",
      mimic: "enm-mimic-roar",
    };
    if (!this.tryPlaySample(clipMap[cue], SFX_ENEMY_VOCAL, pan)) {
      this.playTone("triangle", cue === "sniper-lock" ? 1600 : 320, 240, 0.08, 0.1);
    }
  }

  private playBossCue(
    cue:
      | "king-laugh"
      | "twins-whistle"
      | "twins-rage"
      | "gull-squawk"
      | "gull-spinup"
      | "beholster-beam"
      | "gorgun-shriek"
      | "dragun-roar",
    worldX: number,
  ): void {
    const pan = this.computePan(worldX);
    const clipMap: Readonly<Record<typeof cue, string>> = {
      "king-laugh": "boss-king-laugh",
      "twins-whistle": "boss-twins-whistle",
      "twins-rage": "boss-twins-rage",
      "gull-squawk": "boss-gull-squawk",
      "gull-spinup": "boss-gull-spinup",
      "beholster-beam": "boss-beholster-beam",
      "gorgun-shriek": "boss-gorgun-shriek",
      "dragun-roar": "boss-dragun-roar",
    };
    if (!this.tryPlaySample(clipMap[cue], SFX_BOSS_CUE, pan)) {
      this.playTone("sawtooth", 220, 140, 0.18, 0.18);
    }
  }

  private playPickup(kind: PickupState["kind"], worldX: number): void {
    const pan = this.computePan(worldX);
    switch (kind) {
      case "casing":
        if (
          !this.tryPlaySample("pickup-casing", SFX_PICKUP_CASING, pan) &&
          this.allowRateLimitedFallback("pickup")
        ) {
          this.playTone("sine", 987.77, 1318.51, 0.06, 0.13);
        }
        break;
      case "key":
        if (
          !this.tryPlaySample("pickup-key", SFX_PICKUP_STD, pan) &&
          this.allowRateLimitedFallback("pickup")
        ) {
          this.playTone("triangle", 740, 1110, 0.09, 0.15);
        }
        break;
      case "heart-full":
      case "heart-half":
        if (
          !this.tryPlaySample(
            "pickup-heart",
            kind === "heart-full" ? SFX_PICKUP_STD : SFX_PICKUP_HEART_HALF,
            pan,
          ) &&
          this.allowRateLimitedFallback("pickup")
        ) {
          this.playTone("sine", 587.33, 880, 0.1, 0.16);
        }
        break;
      case "ammo-box":
      case "spread-ammo-box":
        if (
          !this.tryPlaySample(
            "pickup-ammo",
            kind === "spread-ammo-box" ? SFX_PICKUP_SPREAD_AMMO : SFX_PICKUP_STD,
            pan,
          ) &&
          this.allowRateLimitedFallback("pickup")
        ) {
          this.playTone("square", 360, 540, 0.09, 0.15);
        }
        break;
      case "armor":
        if (
          !this.tryPlaySample("pickup-armor", SFX_PICKUP_STD, pan) &&
          this.allowRateLimitedFallback("pickup")
        ) {
          this.playTone("triangle", 520, 820, 0.1, 0.16);
        }
        break;
      case "blank":
        if (
          !this.tryPlaySample("pickup-blank", SFX_PICKUP_STD, pan) &&
          this.allowRateLimitedFallback("pickup")
        ) {
          this.playTone("sine", 880, 1320, 0.1, 0.16);
        }
        break;
      case "master-round":
        if (!this.tryPlaySample("synergy-unlock", SFX_PICKUP_MAJOR_DROP, pan)) {
          this.playTone("triangle", 587.33, 880, 0.12, 0.18);
          this.playTone("triangle", 880, 1174.66, 0.18, 0.2, 0.08);
        }
        break;
      case "gun-drop":
      case "passive-drop":
      case "active-drop":
        if (!this.tryPlaySample("chest-open", SFX_PICKUP_MAJOR_DROP, pan)) {
          this.playTone("triangle", 440, 659.25, 0.1, 0.18);
          this.playTone("triangle", 659.25, 880, 0.16, 0.2, 0.08);
        }
        break;
      case "junk":
        if (
          !this.tryPlaySample("pickup-junk", SFX_PICKUP_STD, pan) &&
          this.allowRateLimitedFallback("pickup")
        ) {
          this.playTone("triangle", 240, 180, 0.06, 0.12);
        }
        break;
    }
  }

  private resolveSfxOptions(base: PlaySfxOptions, pan?: number): PlaySfxOptions {
    if (pan === undefined || pan === 0) {
      return base;
    }
    const s = this.scratchSfxOptions;
    s.gain = base.gain;
    s.rate = base.rate;
    s.rateJitter = base.rateJitter;
    s.detuneCents = base.detuneCents;
    s.pan = pan;
    s.sendToReverb = base.sendToReverb;
    s.duckMusic = base.duckMusic;
    s.cooldownSec = base.cooldownSec;
    s.maxConcurrent = base.maxConcurrent;
    return s;
  }

  private tryPlaySample(clipId: string, baseOptions: PlaySfxOptions, pan?: number): boolean {
    if (this.muted || this.hidden) {
      return true;
    }
    const ctx = this.ensureContext();
    if (!ctx || ctx.state === "closed") {
      return true;
    }
    this.startSfxPreloadIfNeeded(ctx);
    if (ctx.state === "suspended") {
      this.unlocked = false;
      this.requestResume(ctx);
      return true;
    }
    if (ctx.state !== "running") {
      return true;
    }
    if (this.sfxBank.hasBuffer(clipId)) {
      const played = this.sfxBank.playClip(clipId, this.resolveSfxOptions(baseOptions, pan));
      if (played && baseOptions.duckMusic !== undefined && baseOptions.duckMusic > 0) {
        this.triggerCrossBankDuck(clipId, baseOptions.duckMusic);
      }
      return true;
    }
    return false;
  }

  private triggerCrossBankDuck(clipId: string, depth: number): void {
    const asset = SFX_ASSETS_BY_ID.get(clipId);
    const dur = asset?.durationSec ?? 0.5;
    const holdSec = Math.max(0.08, Math.min(1.1, dur * 0.45));
    const releaseSec = Math.max(0.24, Math.min(0.65, dur * 0.4));
    this.duckActiveMusic(depth, holdSec, releaseSec);
  }

  private clearMusicDuckTimers(resetMultiplier: boolean): void {
    if (this.musicDuckHoldTimer !== null) {
      clearTimeout(this.musicDuckHoldTimer);
      this.musicDuckHoldTimer = null;
    }
    if (this.musicDuckReleaseTimer !== null) {
      clearTimeout(this.musicDuckReleaseTimer);
      this.musicDuckReleaseTimer = null;
    }
    if (resetMultiplier) {
      this.musicDuckMultiplier = 1;
    }
  }

  private tryPlayGroup(group: string, baseOptions: PlaySfxOptions, pan?: number): boolean {
    if (this.muted || this.hidden) {
      return true;
    }
    const ctx = this.ensureContext();
    if (!ctx || ctx.state === "closed") {
      return true;
    }
    this.startSfxPreloadIfNeeded(ctx);
    if (ctx.state === "suspended") {
      this.unlocked = false;
      this.requestResume(ctx);
      return true;
    }
    if (ctx.state !== "running") {
      return true;
    }
    if (this.hasLoadedGroup(group)) {
      this.sfxBank.playGroup(group, this.resolveSfxOptions(baseOptions, pan));
      return true;
    }
    return false;
  }

  private hasLoadedGroup(group: string): boolean {
    const ids = GROUP_CLIP_IDS[group];
    if (!ids) {
      return false;
    }
    for (const id of ids) {
      if (this.sfxBank.hasBuffer(id)) {
        return true;
      }
    }
    return false;
  }

  private isActiveMoodSampleLoaded(): boolean {
    const clipId = getMoodTrackConfig(this.mood, this.chamber).clipId;
    if (clipId === null) {
      return false;
    }
    const entry = this.musicBanks.get(clipId);
    return entry !== undefined && entry.bank.hasBuffer(clipId);
  }

  private computePan(worldX: number): number {
    if (!Number.isFinite(worldX)) {
      return 0;
    }
    const raw = (worldX - this.listenerX) / STEREO_PAN_SPAN_PX;
    return Math.max(-STEREO_PAN_MAX, Math.min(STEREO_PAN_MAX, raw));
  }

  private isDocumentHidden(): boolean {
    return typeof document !== "undefined" && document.visibilityState === "hidden";
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) {
      return this.ctx;
    }
    const acquired = acquireAudioContext(this.getSharedAudioContext);
    if (!acquired) {
      return null;
    }
    const resolved = acquired.context;
    this.ownsContext = acquired.owned;
    this.ctx = resolved;

    this.sfxBank.setMasterLowpassHz(this.computeSfxLowpassHz(), 0.01);
    this.sfxBank.attachContext(resolved);
    this.sfxBank.setBusVolumes({
      master: this.muted ? 0 : 1,
      sfx: 0.9,
      reverbWet: 0.06,
    });
    this.sfxBank.setSuspended(this.hidden);
    const musicCutoffHz = this.computeMusicLowpassHz();
    for (const entry of this.musicBanks.values()) {
      entry.bank.setMasterLowpassHz(musicCutoffHz, 0.01);
      entry.bank.attachContext(resolved);
      entry.bank.setSuspended(this.hidden);
    }
    this.applyDynamicMusicVolumes();
    return resolved;
  }

  private ensureMusicBankEntry(ctx: AudioContext, clipId: string): MusicBankEntry | null {
    const existing = this.musicBanks.get(clipId);
    if (existing) {
      this.musicLruSeq += 1;
      existing.lastUsedSeq = this.musicLruSeq;
      existing.bank.attachContext(ctx);
      return existing;
    }
    const asset = MUSIC_ASSETS_BY_ID.get(clipId);
    if (!asset) {
      return null;
    }
    // Enforce <= 2 decoded music banks in memory (Xbox UWP WebView2 ~28.5 MB peak audio RAM)
    while (this.musicBanks.size >= MAX_CACHED_MUSIC_BANKS) {
      let oldest: MusicBankEntry | null = null;
      for (const candidate of this.musicBanks.values()) {
        if (candidate.clipId === this.activeMusicClipId) {
          continue;
        }
        if (oldest === null || candidate.lastUsedSeq < oldest.lastUsedSeq) {
          oldest = candidate;
        }
      }
      if (!oldest) {
        break;
      }
      oldest.bank.detachContext();
      oldest.bank.dispose();
      this.musicBanks.delete(oldest.clipId);
    }

    const bank = new SoundBank([asset], {
      masterGain: this.muted ? 0 : 1,
      sfxGain: 0,
      musicGain: this.computeEffectiveMusicGain(),
      reverbWet: 0,
      enableCompressor: false,
    });
    bank.setMasterLowpassHz(this.computeMusicLowpassHz(), 0.01);
    bank.attachContext(ctx);
    bank.setSuspended(this.hidden);
    this.musicLruSeq += 1;
    const entry: MusicBankEntry = {
      clipId,
      bank,
      preloadStarted: false,
      lastUsedSeq: this.musicLruSeq,
    };
    this.musicBanks.set(clipId, entry);
    return entry;
  }

  private startMusicEntryPreload(ctx: AudioContext, entry: MusicBankEntry): void {
    if (entry.preloadStarted) {
      return;
    }
    const gen = this.lifecycleGen;
    entry.preloadStarted = true;
    void entry.bank
      .preload(ctx, {
        concurrency: 1,
        onClipLoaded: (_loaded, _total, id) => {
          if (gen === this.lifecycleGen) {
            this.handleMusicClipLoaded(id);
          }
        },
      })
      .catch(() => {});
  }

  private stopAllMusicBanks(fadeSec: number, exceptClipId?: string): void {
    for (const entry of this.musicBanks.values()) {
      if (exceptClipId !== undefined && entry.clipId === exceptClipId) {
        continue;
      }
      entry.bank.setMusicTrack(null, fadeSec);
    }
  }

  private setAllBanksSuspended(hidden: boolean): void {
    this.sfxBank.setSuspended(hidden);
    for (const entry of this.musicBanks.values()) {
      entry.bank.setSuspended(hidden);
    }
  }

  private computeEffectiveMusicGain(): number {
    const config = getMoodTrackConfig(this.mood, this.chamber);
    let gain = config.musicGain;
    if (config.dynamicCombatLayer) {
      gain *= this.inCombat ? 1.04 : 0.8;
    }
    if (this.slowMoActive) {
      gain *= 0.65;
    }
    return gain * this.musicDuckMultiplier;
  }

  private computeMusicLowpassHz(): number {
    if (this.slowMoActive) {
      return 650;
    }
    const config = getMoodTrackConfig(this.mood, this.chamber);
    if (config.dynamicCombatLayer && !this.inCombat) {
      return 3600;
    }
    return 20000;
  }

  private computeSfxLowpassHz(): number {
    return this.slowMoActive ? 650 : 20000;
  }

  private applyDynamicMusicVolumes(): void {
    const musicGain = this.computeEffectiveMusicGain();
    for (const entry of this.musicBanks.values()) {
      entry.bank.setBusVolumes({
        master: this.muted ? 0 : 1,
        music: musicGain,
      });
    }
    const ctx = this.ctx;
    const fallbackMusic = this.musicBus;
    if (ctx && fallbackMusic && ctx.state === "running") {
      const now = ctx.currentTime;
      const target = 0.14 * this.musicDuckMultiplier * (this.slowMoActive ? 0.65 : 1);
      fallbackMusic.gain.cancelScheduledValues(now);
      fallbackMusic.gain.setValueAtTime(fallbackMusic.gain.value, now);
      fallbackMusic.gain.linearRampToValueAtTime(target, now + 0.03);
    }
  }

  private applyMusicAndSfxLowpass(rampSec: number): void {
    const musicCutoffHz = this.computeMusicLowpassHz();
    for (const entry of this.musicBanks.values()) {
      entry.bank.setMasterLowpassHz(musicCutoffHz, rampSec);
    }
    this.sfxBank.setMasterLowpassHz(this.computeSfxLowpassHz(), rampSec);
  }

  private ensureFallbackMasterBus(ctx: AudioContext): GainNode | null {
    if (ctx.state === "closed") {
      return null;
    }
    if (!this.masterBus) {
      this.masterBus = ctx.createGain();
      this.masterBus.gain.value = this.muted ? 0.0001 : 1.0;
      this.masterBus.connect(ctx.destination);
    }
    return this.masterBus;
  }

  private ensureFallbackSfxBus(ctx: AudioContext): GainNode | null {
    if (this.sfxBus) {
      return this.sfxBus;
    }
    const master = this.ensureFallbackMasterBus(ctx);
    if (!master) {
      return null;
    }
    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 0.68;
    this.sfxBus.connect(master);
    return this.sfxBus;
  }

  private ensureFallbackMusicBus(ctx: AudioContext): GainNode | null {
    if (this.musicBus) {
      return this.musicBus;
    }
    const master = this.ensureFallbackMasterBus(ctx);
    if (!master) {
      return null;
    }
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.14;
    if (typeof ctx.createBiquadFilter === "function") {
      this.musicFilter = ctx.createBiquadFilter();
      this.musicFilter.type = "lowpass";
      this.musicFilter.frequency.value = this.computeFallbackFilterHz();
      this.musicBus.connect(this.musicFilter);
      this.musicFilter.connect(master);
    } else {
      this.musicBus.connect(master);
    }
    return this.musicBus;
  }

  private computeFallbackFilterHz(): number {
    if (this.slowMoActive) {
      return 620;
    }
    if (this.mood === "shop") {
      return 720;
    }
    if (this.mood === "boss" || this.mood === "dragun") {
      return 5200;
    }
    return this.inCombat ? 3800 : 2600;
  }

  private detachFallbackMusicBus(): void {
    if (this.musicFilter) {
      this.musicFilter.disconnect();
      this.musicFilter = null;
    }
    if (this.musicBus) {
      this.musicBus.disconnect();
      this.musicBus = null;
    }
    if (this.sfxBus === null && this.masterBus !== null) {
      this.masterBus.disconnect();
      this.masterBus = null;
    }
  }

  private disconnectFallbackBus(): void {
    this.detachFallbackMusicBus();
    if (this.sfxBus) {
      this.sfxBus.disconnect();
      this.sfxBus = null;
    }
    if (this.masterBus) {
      this.masterBus.disconnect();
      this.masterBus = null;
    }
  }

  private startSfxPreloadIfNeeded(ctx: AudioContext): void {
    if (this.sfxPreloadStarted) {
      return;
    }
    this.sfxPreloadStarted = true;
    void this.sfxBank
      .preload(ctx, {
        concurrency: 6,
      })
      .catch(() => {});
  }

  private handleMusicClipLoaded(clipId: string): void {
    if (!this.musicActive || this.hidden) {
      return;
    }
    const config = getMoodTrackConfig(this.mood, this.chamber);
    if (config.clipId === clipId) {
      this.syncMusicPlayback(0.5);
    }
  }

  private syncMusicPlayback(fadeOverrideSec?: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running" || !this.musicActive || this.hidden) {
      return;
    }
    const config = getMoodTrackConfig(this.mood, this.chamber);
    const fadeSec = fadeOverrideSec ?? config.fadeSec;
    this.applyDynamicMusicVolumes();

    if (config.clipId === null) {
      this.clearMusicDuckTimers(true);
      this.scheduler.stop();
      this.detachFallbackMusicBus();
      this.stopAllMusicBanks(fadeSec);
      this.activeMusicClipId = null;
      return;
    }

    const entry = this.ensureMusicBankEntry(ctx, config.clipId);
    if (entry) {
      this.startMusicEntryPreload(ctx, entry);
      if (entry.bank.hasBuffer(config.clipId)) {
        this.scheduler.stop();
        this.detachFallbackMusicBus();
        this.stopAllMusicBanks(fadeSec, config.clipId);
        entry.bank.setMasterLowpassHz(this.computeMusicLowpassHz(), 0.08);
        entry.bank.setMusicTrack(config.clipId, fadeSec);
        this.activeMusicClipId = config.clipId;
        return;
      }
    }

    // Fallback synth groove runs only until the lazy music MP3 finishes decoding
    if (this.ensureFallbackMusicBus(ctx)) {
      this.scheduler.start(ctx);
    }
  }

  private syncMasterGain(): void {
    const masterTarget = this.muted ? 0 : 1;
    this.sfxBank.setBusVolumes({ master: masterTarget });
    for (const entry of this.musicBanks.values()) {
      entry.bank.setBusVolumes({ master: masterTarget });
    }
    if (this.muted) {
      this.syncBeamLoop(null);
      this.syncFireLoop(false);
    }

    const ctx = this.ctx;
    const master = this.masterBus;
    if (!ctx || !master || ctx.state !== "running") {
      return;
    }
    const now = ctx.currentTime;
    const target = this.muted ? 0.0001 : 1.0;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.linearRampToValueAtTime(target, now + 0.04);
  }

  private requestResume(ctx: AudioContext): void {
    if (this.resumePending || ctx.state !== "suspended") {
      return;
    }
    const gen = this.lifecycleGen;
    this.resumePending = true;
    void ctx
      .resume()
      .then(() => {
        if (gen !== this.lifecycleGen || this.ctx !== ctx || ctx.state !== "running") {
          return;
        }
        this.unlocked = true;
        this.syncMasterGain();
        this.applyFallbackFilterForMood();
        this.applyMusicAndSfxLowpass(0.14);
        if (this.musicActive && !this.isDocumentHidden()) {
          this.syncMusicPlayback();
        }
      })
      .catch(() => {})
      .finally(() => {
        if (gen === this.lifecycleGen && this.ctx === ctx) {
          this.resumePending = false;
        }
      });
  }

  private applyFallbackFilterForMood(): void {
    const ctx = this.ctx;
    const filter = this.musicFilter;
    if (!ctx || !filter || ctx.state !== "running") {
      return;
    }
    const now = ctx.currentTime;
    const targetHz = this.computeFallbackFilterHz();
    filter.frequency.cancelScheduledValues(now);
    filter.frequency.setValueAtTime(filter.frequency.value, now);
    filter.frequency.linearRampToValueAtTime(targetHz, now + 0.16);
  }

  private attachVisibilityListener(): void {
    if (this.unsubscribeVisibility) {
      return;
    }
    this.unsubscribeVisibility = subscribeVisibilityChange((hidden) => {
      this.hidden = hidden;
      this.setAllBanksSuspended(hidden);
      if (hidden) {
        this.clearMusicDuckTimers(true);
      }
      if (!this.musicActive) {
        return;
      }
      if (hidden) {
        this.scheduler.stop();
      } else {
        this.resumeMusic();
      }
    });
  }

  private detachVisibilityListener(): void {
    this.unsubscribeVisibility?.();
    this.unsubscribeVisibility = null;
  }

  private resumeMusic(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state === "closed") {
      return;
    }
    if (ctx.state === "running") {
      this.syncMasterGain();
      this.applyFallbackFilterForMood();
      this.applyMusicAndSfxLowpass(0.14);
      this.syncMusicPlayback();
    } else if (ctx.state === "suspended") {
      this.requestResume(ctx);
    }
  }

  private allowRateLimitedFallback(kind: "enemy-hit" | "casing-bounce" | "pickup"): boolean {
    if (this.muted || this.hidden) {
      return false;
    }
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") {
      return false;
    }
    const now = ctx.currentTime;
    if (kind === "enemy-hit") {
      if (
        this.lastEnemyHitFallbackTime >= 0 &&
        now - this.lastEnemyHitFallbackTime < ENEMY_HIT_FALLBACK_COOLDOWN_SEC
      ) {
        return false;
      }
      this.lastEnemyHitFallbackTime = now;
      return true;
    }
    if (kind === "casing-bounce") {
      if (
        this.lastCasingFallbackTime >= 0 &&
        now - this.lastCasingFallbackTime < CASING_BOUNCE_FALLBACK_COOLDOWN_SEC
      ) {
        return false;
      }
      this.lastCasingFallbackTime = now;
      return true;
    }
    if (
      this.lastPickupFallbackTime >= 0 &&
      now - this.lastPickupFallbackTime < PICKUP_FALLBACK_COOLDOWN_SEC
    ) {
      return false;
    }
    this.lastPickupFallbackTime = now;
    return true;
  }

  private scheduleFallbackMusicStep(when: number, stepIndex: number): void {
    const ctx = this.ctx;
    const bus = this.musicBus;
    if (!ctx || !bus || ctx.state !== "running" || this.mood === "silent") {
      return;
    }
    const isBossMood = this.mood === "boss" || this.mood === "dragun";
    const bassSeq = isBossMood
      ? BOSS_BASS_HZ
      : this.mood === "shop"
        ? SHOP_BASS_HZ
        : DUNGEON_BASS_HZ;
    const leadSeq = isBossMood
      ? BOSS_LEAD_HZ
      : this.mood === "shop"
        ? SHOP_LEAD_HZ
        : DUNGEON_LEAD_HZ;

    const bassHz = bassSeq[stepIndex % bassSeq.length] ?? 73.42;
    const bassOsc = ctx.createOscillator();
    const bassGain = ctx.createGain();
    bassOsc.type = isBossMood ? "sawtooth" : "triangle";
    bassOsc.frequency.setValueAtTime(bassHz, when);
    bassGain.gain.setValueAtTime(this.mood === "shop" ? 0.16 : 0.24, when);
    bassGain.gain.exponentialRampToValueAtTime(0.001, when + 0.125);
    bassOsc.connect(bassGain);
    bassGain.connect(bus);
    disconnectOnEnded(bassOsc, [bassOsc, bassGain]);
    bassOsc.start(when);
    bassOsc.stop(when + 0.13);

    const leadHz = leadSeq[stepIndex % leadSeq.length] ?? null;
    if (leadHz !== null && (isBossMood || Math.floor(stepIndex / 16) % 2 === 0)) {
      const leadOsc = ctx.createOscillator();
      const leadGain = ctx.createGain();
      leadOsc.type = this.mood === "shop" ? "sine" : "square";
      leadOsc.frequency.setValueAtTime(leadHz, when);
      leadGain.gain.setValueAtTime(isBossMood ? 0.11 : 0.08, when);
      leadGain.gain.exponentialRampToValueAtTime(0.001, when + 0.12);
      leadOsc.connect(leadGain);
      leadGain.connect(bus);
      disconnectOnEnded(leadOsc, [leadOsc, leadGain]);
      leadOsc.start(when);
      leadOsc.stop(when + 0.125);
    }

    if (isBossMood && stepIndex % 2 === 0) {
      const percOsc = ctx.createOscillator();
      const percGain = ctx.createGain();
      percOsc.type = "triangle";
      percOsc.frequency.setValueAtTime(stepIndex % 4 === 0 ? 155 : 290, when);
      percOsc.frequency.exponentialRampToValueAtTime(42, when + 0.055);
      percGain.gain.setValueAtTime(0.18, when);
      percGain.gain.exponentialRampToValueAtTime(0.001, when + 0.06);
      percOsc.connect(percGain);
      percGain.connect(bus);
      disconnectOnEnded(percOsc, [percOsc, percGain]);
      percOsc.start(when);
      percOsc.stop(when + 0.065);
    }
  }

  private playTone(
    type: OscillatorType,
    startHz: number,
    endHz: number,
    durationSec: number,
    gainLevel: number,
    delaySec = 0,
  ): void {
    if (this.muted || this.hidden) {
      return;
    }
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") {
      return;
    }
    const sfxBus = this.ensureFallbackSfxBus(ctx);
    if (!sfxBus) {
      return;
    }
    const safeDuration = Math.max(0.015, durationSec);
    const safeStart = Math.max(20, startHz);
    const safeEnd = Math.max(20, endHz);
    const safeGain = Math.max(0.001, gainLevel);
    const startAt = ctx.currentTime + Math.max(0, delaySec);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(safeStart, startAt);
    if (safeEnd !== safeStart) {
      osc.frequency.exponentialRampToValueAtTime(safeEnd, startAt + safeDuration);
    }
    gain.gain.setValueAtTime(safeGain, startAt);
    gain.gain.exponentialRampToValueAtTime(0.001, startAt + safeDuration);
    osc.connect(gain);
    gain.connect(sfxBus);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(startAt);
    osc.stop(startAt + safeDuration + 0.01);
  }
}
