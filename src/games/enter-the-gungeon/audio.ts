import {
  WebAudioLookaheadScheduler,
  acquireAudioContext,
  disconnectOnEnded,
  subscribeVisibilityChange,
} from "../../shared/audio.ts";
import { SoundBank, type PlaySfxOptions } from "../../shared/soundAssets.ts";
import { AUDIO_ASSET_LIST } from "./assets/audio.generated.ts";
import type { ActiveItemId, GunId, PickupState, SimEvent } from "./types.ts";

export type GungeonMusicMood = "title" | "breach" | "dungeon" | "shop" | "boss" | "silent";
export type GungeonStingerKind = "boss-intro" | "victory" | "death";

// Lightweight fallback synth patterns used ONLY while MP3 buffers are preloading or in headless Vitest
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

// Hoisted static SFX option presets (zero per-event object allocation on the hot path)
const SFX_STINGER_BOSS_INTRO: PlaySfxOptions = {
  gain: 1,
  duckMusic: 0.35,
  sendToReverb: 0.14,
  cooldownSec: 0.25,
  maxConcurrent: 1,
};
const SFX_STINGER_VICTORY: PlaySfxOptions = {
  gain: 1,
  duckMusic: 0.4,
  sendToReverb: 0.16,
  cooldownSec: 0.25,
  maxConcurrent: 1,
};
const SFX_STINGER_DEATH: PlaySfxOptions = {
  gain: 1,
  duckMusic: 0.5,
  sendToReverb: 0.18,
  cooldownSec: 0.25,
  maxConcurrent: 1,
};
const SFX_DRY_FIRE: PlaySfxOptions = { rateJitter: 0.05, cooldownSec: 0.12, maxConcurrent: 2 };
const SFX_WEAPON_SWAP: PlaySfxOptions = { rateJitter: 0.06, cooldownSec: 0.06, maxConcurrent: 2 };
const SFX_RELOAD_START: PlaySfxOptions = { rateJitter: 0.05, cooldownSec: 0.08, maxConcurrent: 2 };
const SFX_RELOAD_COMPLETE: PlaySfxOptions = {
  rateJitter: 0.04,
  cooldownSec: 0.08,
  maxConcurrent: 2,
};
const SFX_DODGE_START: PlaySfxOptions = { rateJitter: 0.07, cooldownSec: 0.12, maxConcurrent: 2 };
const SFX_DODGE_LAND: PlaySfxOptions = {
  rate: 0.72,
  gain: 1.45,
  rateJitter: 0.06,
  cooldownSec: 0.1,
  maxConcurrent: 2,
};
const SFX_FOOTSTEP: PlaySfxOptions = {
  rate: 1,
  gain: 1.35,
  rateJitter: 0.12,
  cooldownSec: 0.14,
  maxConcurrent: 2,
};
const SFX_BLANK_BLAST: PlaySfxOptions = {
  duckMusic: 0.45,
  sendToReverb: 0.22,
  cooldownSec: 0.12,
  maxConcurrent: 2,
};
const SFX_TABLE_FLIP: PlaySfxOptions = {
  rateJitter: 0.07,
  sendToReverb: 0.08,
  cooldownSec: 0.08,
  maxConcurrent: 2,
};
const SFX_TABLE_BREAK: PlaySfxOptions = {
  rateJitter: 0.08,
  sendToReverb: 0.1,
  cooldownSec: 0.06,
  maxConcurrent: 3,
};
const SFX_ENEMY_HIT: PlaySfxOptions = { rateJitter: 0.1, cooldownSec: 0.035, maxConcurrent: 4 };
const SFX_ENEMY_FIRE: PlaySfxOptions = {
  gain: 0.26,
  rate: 1.28,
  rateJitter: 0.12,
  cooldownSec: 0.07,
  maxConcurrent: 2,
};
const SFX_ENEMY_KILL_NORMAL: PlaySfxOptions = {
  rate: 1,
  gain: 1,
  rateJitter: 0.08,
  sendToReverb: 0.1,
  cooldownSec: 0.04,
  maxConcurrent: 4,
};
const SFX_ENEMY_KILL_BOSS: PlaySfxOptions = {
  rate: 0.78,
  gain: 1.15,
  rateJitter: 0.08,
  sendToReverb: 0.1,
  cooldownSec: 0.04,
  maxConcurrent: 4,
};
const SFX_PLAYER_HURT: PlaySfxOptions = { duckMusic: 0.25, cooldownSec: 0.08, maxConcurrent: 2 };
const SFX_ARMOR_BREAK: PlaySfxOptions = {
  gain: 1.45,
  sendToReverb: 0.12,
  cooldownSec: 0.1,
  maxConcurrent: 2,
};
const SFX_CHEST_OPEN: PlaySfxOptions = {
  duckMusic: 0.22,
  sendToReverb: 0.14,
  cooldownSec: 0.12,
  maxConcurrent: 2,
};
const SFX_SHOP_BUY: PlaySfxOptions = { sendToReverb: 0.08, cooldownSec: 0.08, maxConcurrent: 2 };
const SFX_SHOP_ERROR: PlaySfxOptions = { cooldownSec: 0.12, maxConcurrent: 2 };
const SFX_BELLO_ANGRY: PlaySfxOptions = {
  gain: 0.65,
  rate: 0.86,
  cooldownSec: 0.22,
  maxConcurrent: 1,
};
const SFX_BELLO_CALM: PlaySfxOptions = {
  gain: 0.45,
  rate: 1.18,
  cooldownSec: 0.22,
  maxConcurrent: 1,
};
const SFX_RICOCHET: PlaySfxOptions = { rateJitter: 0.14, cooldownSec: 0.045, maxConcurrent: 3 };
const SFX_ROOM_LOCK: PlaySfxOptions = { sendToReverb: 0.16, cooldownSec: 0.15, maxConcurrent: 1 };
const SFX_ROOM_CLEAR: PlaySfxOptions = { sendToReverb: 0.16, cooldownSec: 0.15, maxConcurrent: 1 };
const SFX_ROOM_CLEAR_CHIME: PlaySfxOptions = {
  gain: 0.5,
  rate: 1.15,
  sendToReverb: 0.14,
  cooldownSec: 0.2,
  maxConcurrent: 1,
};
const SFX_DOOR_OPEN: PlaySfxOptions = {
  rate: 1.08,
  gain: 0.85,
  sendToReverb: 0.12,
  cooldownSec: 0.15,
  maxConcurrent: 2,
};
const SFX_TELEPORTER_WARP: PlaySfxOptions = {
  duckMusic: 0.22,
  sendToReverb: 0.2,
  cooldownSec: 0.2,
  maxConcurrent: 1,
};
const SFX_SECRET_OPEN: PlaySfxOptions = {
  gain: 1.05,
  rate: 0.92,
  duckMusic: 0.28,
  sendToReverb: 0.2,
  cooldownSec: 0.2,
  maxConcurrent: 1,
};
const SFX_SYNERGY_UNLOCK: PlaySfxOptions = {
  gain: 0.72,
  rate: 1.14,
  duckMusic: 0.26,
  sendToReverb: 0.16,
  cooldownSec: 0.25,
  maxConcurrent: 1,
};
const SFX_EXPLOSION: PlaySfxOptions = {
  duckMusic: 0.35,
  sendToReverb: 0.18,
  cooldownSec: 0.07,
  maxConcurrent: 3,
};
const SFX_CASING_BOUNCE: PlaySfxOptions = {
  rate: 1.42,
  gain: 0.32,
  rateJitter: 0.16,
  cooldownSec: 0.06,
  maxConcurrent: 3,
};
const SFX_CHAMBER_ENTER: PlaySfxOptions = {
  duckMusic: 0.24,
  sendToReverb: 0.18,
  cooldownSec: 0.25,
  maxConcurrent: 1,
};
const SFX_GUN_MARINE: PlaySfxOptions = {
  rate: 1,
  rateJitter: 0.06,
  cooldownSec: 0.04,
  maxConcurrent: 4,
  sendToReverb: 0.06,
};
const SFX_GUN_RUSTY: PlaySfxOptions = {
  rate: 0.9,
  rateJitter: 0.06,
  cooldownSec: 0.04,
  maxConcurrent: 4,
  sendToReverb: 0.06,
};
const SFX_GUN_REVOLVER: PlaySfxOptions = {
  rate: 1,
  rateJitter: 0.05,
  cooldownSec: 0.05,
  maxConcurrent: 4,
  sendToReverb: 0.07,
};
const SFX_GUN_SAWED_OFF: PlaySfxOptions = {
  rate: 1.08,
  rateJitter: 0.05,
  cooldownSec: 0.08,
  maxConcurrent: 3,
  sendToReverb: 0.08,
};
const SFX_GUN_SHOTGUN: PlaySfxOptions = {
  rate: 0.95,
  rateJitter: 0.05,
  cooldownSec: 0.08,
  maxConcurrent: 3,
  sendToReverb: 0.08,
};
const SFX_GUN_AK47: PlaySfxOptions = {
  rate: 1,
  rateJitter: 0.06,
  cooldownSec: 0.045,
  maxConcurrent: 4,
  sendToReverb: 0.05,
};
const SFX_GUN_CROSSBOW: PlaySfxOptions = {
  rate: 1,
  rateJitter: 0.05,
  cooldownSec: 0.08,
  maxConcurrent: 3,
  sendToReverb: 0.06,
};
const SFX_GUN_LASER: PlaySfxOptions = {
  rate: 1,
  rateJitter: 0.05,
  cooldownSec: 0.045,
  maxConcurrent: 4,
  sendToReverb: 0.08,
};
const SFX_GUN_ROGUE: PlaySfxOptions = {
  rate: 1.18,
  gain: 0.85,
  rateJitter: 0.06,
  cooldownSec: 0.045,
  maxConcurrent: 4,
  sendToReverb: 0.07,
};
const SFX_GUN_HEXAGUN: PlaySfxOptions = {
  rate: 0.78,
  gain: 1.05,
  rateJitter: 0.04,
  cooldownSec: 0.08,
  maxConcurrent: 3,
  sendToReverb: 0.1,
};
const SFX_GUN_SCRAMBLER: PlaySfxOptions = {
  rate: 1.32,
  gain: 0.92,
  rateJitter: 0.07,
  cooldownSec: 0.07,
  maxConcurrent: 3,
  sendToReverb: 0.08,
};
const SFX_GUN_RPG: PlaySfxOptions = {
  rate: 1,
  rateJitter: 0.04,
  cooldownSec: 0.15,
  maxConcurrent: 2,
  sendToReverb: 0.1,
};
const SFX_ACTIVE_SUPPLY: PlaySfxOptions = {
  gain: 1.05,
  sendToReverb: 0.1,
  cooldownSec: 0.12,
  maxConcurrent: 2,
};
const SFX_ACTIVE_LOCKPICKS: PlaySfxOptions = {
  rate: 1.12,
  cooldownSec: 0.12,
  maxConcurrent: 2,
};
const SFX_ACTIVE_MOLOTOV: PlaySfxOptions = {
  rate: 0.85,
  cooldownSec: 0.12,
  maxConcurrent: 2,
};
const SFX_ACTIVE_MEDKIT: PlaySfxOptions = {
  gain: 1.08,
  sendToReverb: 0.12,
  cooldownSec: 0.12,
  maxConcurrent: 2,
};
const SFX_ACTIVE_LEAD_SKIN: PlaySfxOptions = {
  rate: 1.28,
  gain: 0.85,
  sendToReverb: 0.14,
  cooldownSec: 0.12,
  maxConcurrent: 2,
};
const SFX_ACTIVE_BOMB: PlaySfxOptions = {
  rate: 1.25,
  gain: 0.8,
  cooldownSec: 0.12,
  maxConcurrent: 2,
};
const SFX_PICKUP_CASING: PlaySfxOptions = {
  rateJitter: 0.12,
  cooldownSec: 0.035,
  maxConcurrent: 4,
};
const SFX_PICKUP_KEY: PlaySfxOptions = { rateJitter: 0.06, cooldownSec: 0.05, maxConcurrent: 3 };
const SFX_PICKUP_HEART_FULL: PlaySfxOptions = {
  rate: 1,
  rateJitter: 0.05,
  cooldownSec: 0.06,
  maxConcurrent: 3,
};
const SFX_PICKUP_HEART_HALF: PlaySfxOptions = {
  rate: 1.12,
  rateJitter: 0.05,
  cooldownSec: 0.06,
  maxConcurrent: 3,
};
const SFX_PICKUP_AMMO: PlaySfxOptions = { rate: 1, cooldownSec: 0.06, maxConcurrent: 2 };
const SFX_PICKUP_SPREAD_AMMO: PlaySfxOptions = { rate: 1.1, cooldownSec: 0.06, maxConcurrent: 2 };
const SFX_PICKUP_ARMOR: PlaySfxOptions = {
  rate: 0.84,
  gain: 1.05,
  cooldownSec: 0.06,
  maxConcurrent: 2,
};
const SFX_PICKUP_BLANK: PlaySfxOptions = {
  rate: 1.22,
  gain: 1.05,
  cooldownSec: 0.06,
  maxConcurrent: 2,
};
const SFX_PICKUP_MASTER_ROUND: PlaySfxOptions = {
  gain: 0.92,
  rate: 1.12,
  duckMusic: 0.18,
  sendToReverb: 0.12,
  cooldownSec: 0.1,
  maxConcurrent: 2,
};
const SFX_PICKUP_MAJOR_DROP: PlaySfxOptions = {
  gain: 0.92,
  rate: 1,
  duckMusic: 0.18,
  sendToReverb: 0.12,
  cooldownSec: 0.1,
  maxConcurrent: 2,
};
const SFX_PICKUP_JUNK: PlaySfxOptions = {
  rate: 0.82,
  gain: 0.9,
  cooldownSec: 0.08,
  maxConcurrent: 2,
};

interface MoodTrackConfig {
  readonly clipId: string | null;
  readonly musicGain: number;
  readonly fadeSec: number;
}

function getMoodTrackConfig(mood: GungeonMusicMood): MoodTrackConfig {
  switch (mood) {
    case "title":
      return { clipId: "music-title", musicGain: 0.56, fadeSec: 0.6 };
    case "breach":
      return { clipId: "music-title", musicGain: 0.44, fadeSec: 0.8 };
    case "dungeon":
      return { clipId: "music-dungeon", musicGain: 0.56, fadeSec: 0.9 };
    case "shop":
      return { clipId: "music-shop", musicGain: 0.54, fadeSec: 0.7 };
    case "boss":
      return { clipId: "music-boss", musicGain: 0.6, fadeSec: 0.45 };
    case "silent":
      return { clipId: null, musicGain: 0.56, fadeSec: 0.35 };
  }
}

export class GungeonAudio {
  private ctx: AudioContext | null = null;
  private ownsContext = false;
  private readonly bank: SoundBank;
  private masterBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private sfxBus: GainNode | null = null;
  private readonly scheduler: WebAudioLookaheadScheduler;
  private musicActive = false;
  private muted = false;
  private hidden = false;
  private mood: GungeonMusicMood = "dungeon";
  private listenerX = 0;
  private preloadStarted = false;
  private unsubscribeVisibility: (() => void) | null = null;
  private lastEnemyHitFallbackTime = -1;
  private lastCasingFallbackTime = -1;
  private lastPickupFallbackTime = -1;
  private resumePending = false;
  private unlocked = false;
  private readonly scratchSfxOptions: MutableSfxOptions = {};

  constructor(private readonly getSharedAudioContext?: () => AudioContext | null) {
    this.bank = new SoundBank(AUDIO_ASSET_LIST, {
      masterGain: 1,
      sfxGain: 0.96,
      musicGain: 0.56,
      reverbWet: 0.14,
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
    return this.bank.getLoadedCount();
  }

  get totalClipCount(): number {
    return this.bank.getTotalCount();
  }

  unlock(): void {
    if (this.unlocked && this.ctx?.state === "running") {
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    this.startPreloadIfNeeded(ctx);
    if (ctx.state === "suspended") {
      this.unlocked = false;
      this.requestResume(ctx);
    } else if (ctx.state === "running") {
      this.unlocked = true;
      this.syncMasterGain();
      this.applyFallbackFilterForMood();
      if (this.musicActive && !this.isDocumentHidden()) {
        this.syncMusicPlayback();
      }
    }
  }

  setMood(mood: GungeonMusicMood): void {
    if (this.mood === mood) {
      return;
    }
    this.mood = mood;
    this.applyFallbackFilterForMood();
    const config = getMoodTrackConfig(mood);
    this.bank.setBusVolumes({ music: config.musicGain });
    if (this.musicActive && !this.hidden) {
      this.syncMusicPlayback(config.fadeSec);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.syncMasterGain();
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
    this.startPreloadIfNeeded(ctx);
    this.musicActive = true;
    this.hidden = this.isDocumentHidden();
    this.bank.setSuspended(this.hidden);
    this.attachVisibilityListener();
    this.syncMasterGain();
    this.applyFallbackFilterForMood();
    if (!this.hidden) {
      this.resumeMusic();
    }
  }

  stopMusic(): void {
    if (!this.musicActive) {
      return;
    }
    this.musicActive = false;
    this.detachVisibilityListener();
    this.scheduler.stop();
    this.detachFallbackMusicBus();
    this.bank.setMusicTrack(null, 0.25);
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
        if (!this.tryPlaySample("reload-start", SFX_RELOAD_START)) {
          this.playTone("triangle", 320, 210, 0.06, 0.14);
        }
        break;
      case "reload-complete":
        if (!this.tryPlaySample("reload-complete", SFX_RELOAD_COMPLETE)) {
          this.playTone("square", 460, 680, 0.06, 0.15);
          this.playTone("triangle", 760, 920, 0.08, 0.16, 0.055);
        }
        break;
      case "dodge-start":
        if (!this.tryPlaySample("dodge-roll", SFX_DODGE_START, this.computePan(ev.x))) {
          this.playTone("sine", 240, 480, 0.09, 0.16);
        }
        break;
      case "dodge-land":
        if (!this.tryPlaySample("footstep", SFX_DODGE_LAND, this.computePan(ev.x))) {
          this.playTone("triangle", 150, 75, 0.06, 0.12);
        }
        break;
      case "footstep":
        if (!this.tryPlaySample("footstep", SFX_FOOTSTEP, this.computePan(ev.x))) {
          this.playTone("triangle", 180, 95, 0.03, 0.05);
        }
        break;
      case "blank-blast":
        if (!this.tryPlaySample("blank-blast", SFX_BLANK_BLAST, this.computePan(ev.x))) {
          this.playTone("sine", 620, 70, 0.34, 0.3);
          this.playTone("sawtooth", 280, 52, 0.28, 0.22, 0.02);
        }
        break;
      case "active-item-use":
        this.playActiveItemUse(ev.itemId, ev.x);
        break;
      case "table-flip":
        if (!this.tryPlaySample("table-flip", SFX_TABLE_FLIP, this.computePan(ev.x))) {
          this.playTone("sawtooth", 190, 95, 0.12, 0.22);
          this.playTone("triangle", 320, 140, 0.08, 0.14, 0.05);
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
        if (!this.tryPlaySample("gun-pistol", SFX_ENEMY_FIRE, this.computePan(ev.x))) {
          this.playTone("triangle", 460, 210, 0.045, 0.07);
        }
        break;
      case "enemy-kill":
        if (
          !this.tryPlaySample(
            "enemy-death",
            ev.isBoss ? SFX_ENEMY_KILL_BOSS : SFX_ENEMY_KILL_NORMAL,
            this.computePan(ev.x),
          )
        ) {
          this.playTone("sawtooth", ev.isBoss ? 220 : 280, 64, ev.isBoss ? 0.35 : 0.14, 0.24);
          if (ev.isBoss) {
            this.playTone("square", 523.25, 783.99, 0.18, 0.22, 0.12);
          }
        }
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
            ev.angry ? "shop-error" : "weapon-swap",
            ev.angry ? SFX_BELLO_ANGRY : SFX_BELLO_CALM,
          )
        ) {
          this.playTone("triangle", ev.angry ? 160 : 280, ev.angry ? 120 : 340, 0.07, 0.09);
        }
        break;
      case "bullet-ricochet":
        if (!this.tryPlaySample("bullet-ricochet", SFX_RICOCHET, this.computePan(ev.x))) {
          this.playTone("sine", 1450, 920, 0.04, 0.08);
        }
        break;
      case "room-lock":
        if (!this.tryPlaySample("door-lock", SFX_ROOM_LOCK)) {
          this.playTone("sawtooth", 140, 68, 0.14, 0.2);
        }
        break;
      case "room-clear":
        if (!this.tryPlaySample("door-open", SFX_ROOM_CLEAR)) {
          this.playTone("triangle", 440, 554.37, 0.1, 0.18);
          this.playTone("triangle", 554.37, 659.25, 0.12, 0.18, 0.09);
          this.playTone("triangle", 659.25, 880, 0.2, 0.2, 0.18);
        }
        if (!this.muted && !this.hidden && this.bank.hasBuffer("pickup-heart")) {
          this.bank.playClip("pickup-heart", SFX_ROOM_CLEAR_CHIME);
        }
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
        if (!this.tryPlaySample("chest-open", SFX_SECRET_OPEN, this.computePan(ev.x))) {
          this.playTone("triangle", 392, 587.33, 0.14, 0.2);
          this.playTone("triangle", 587.33, 880, 0.24, 0.22, 0.11);
        }
        break;
      case "synergy-unlock":
        if (!this.tryPlaySample("stinger-victory", SFX_SYNERGY_UNLOCK)) {
          this.playTone("triangle", 523.25, 783.99, 0.14, 0.18);
          this.playTone("triangle", 783.99, 1046.5, 0.24, 0.2, 0.1);
        }
        break;
      case "world-popup":
        // Pure visual telemetry event
        break;
      case "boss-intro":
        this.playStinger("boss-intro");
        break;
      case "boss-defeated":
        this.playStinger("victory");
        break;
      case "explosion":
        if (!this.tryPlaySample("explosion", SFX_EXPLOSION, this.computePan(ev.x))) {
          this.playTone("sawtooth", 150, 38, 0.28, 0.3);
          this.playTone("triangle", 95, 32, 0.32, 0.24, 0.03);
        }
        break;
      case "casing-bounce":
        if (
          !this.tryPlaySample("pickup-casing", SFX_CASING_BOUNCE) &&
          this.allowRateLimitedFallback("casing-bounce")
        ) {
          this.playTone("sine", 1600, 1280, 0.025, 0.05);
        }
        break;
      case "chamber-enter":
        if (!this.tryPlaySample("chamber-enter", SFX_CHAMBER_ENTER)) {
          this.playTone("triangle", 196, 293.66, 0.18, 0.2);
          this.playTone("triangle", 293.66, 392, 0.25, 0.2, 0.15);
        }
        break;
    }
  }

  dispose(): void {
    this.stopMusic();
    this.detachVisibilityListener();
    this.scheduler.reset();
    this.bank.detachContext();
    this.bank.dispose();
    this.disconnectFallbackBus();
    if (this.ctx && this.ownsContext) {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.ownsContext = false;
    this.preloadStarted = false;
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
        if (!this.tryPlaySample("gun-pistol", SFX_GUN_MARINE, pan)) {
          this.playTone("square", 340, 110, 0.075, 0.19);
        }
        break;
      case "rusty-sidearm":
        if (!this.tryPlaySample("gun-pistol", SFX_GUN_RUSTY, pan)) {
          this.playTone("square", 300, 96, 0.08, 0.19);
        }
        break;
      case "budget-revolver":
        if (!this.tryPlaySample("gun-revolver", SFX_GUN_REVOLVER, pan)) {
          this.playTone("sawtooth", 270, 84, 0.095, 0.21);
        }
        break;
      case "sawed-off":
        if (!this.tryPlaySample("gun-shotgun", SFX_GUN_SAWED_OFF, pan)) {
          this.playTone("sawtooth", 185, 58, 0.13, 0.25);
          this.playTone("square", 120, 48, 0.1, 0.18, 0.015);
        }
        break;
      case "shotgun-full":
        if (!this.tryPlaySample("gun-shotgun", SFX_GUN_SHOTGUN, pan)) {
          this.playTone("sawtooth", 170, 52, 0.14, 0.26);
          this.playTone("square", 110, 42, 0.11, 0.18, 0.015);
        }
        break;
      case "ak-47":
        if (!this.tryPlayGroup("gun-rifle", SFX_GUN_AK47, pan)) {
          this.playTone("square", 320, 102, 0.065, 0.2);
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
      case "hexagun":
        if (!this.tryPlaySample("gun-laser", SFX_GUN_HEXAGUN, pan)) {
          this.playTone("triangle", 640, 210, 0.11, 0.2);
        }
        break;
      case "scrambler":
        if (!this.tryPlaySample("gun-laser", SFX_GUN_SCRAMBLER, pan)) {
          this.playTone("triangle", 760, 260, 0.1, 0.19);
        }
        break;
      case "rpg-launcher":
        if (!this.tryPlaySample("gun-rpg-launch", SFX_GUN_RPG, pan)) {
          this.playTone("sawtooth", 130, 44, 0.22, 0.28);
        }
        break;
    }
  }

  private playActiveItemUse(itemId: ActiveItemId, worldX: number): void {
    const pan = this.computePan(worldX);
    switch (itemId) {
      case "supply-drop":
        if (!this.tryPlaySample("pickup-ammo", SFX_ACTIVE_SUPPLY, pan)) {
          this.playTone("triangle", 340, 520, 0.14, 0.18);
        }
        break;
      case "trusty-lockpicks":
        if (!this.tryPlaySample("pickup-key", SFX_ACTIVE_LOCKPICKS, pan)) {
          this.playTone("sine", 740, 980, 0.09, 0.16);
        }
        break;
      case "molotov":
        if (!this.tryPlaySample("dodge-roll", SFX_ACTIVE_MOLOTOV, pan)) {
          this.playTone("sawtooth", 300, 140, 0.14, 0.16);
        }
        break;
      case "medkit":
        if (!this.tryPlaySample("pickup-heart", SFX_ACTIVE_MEDKIT, pan)) {
          this.playTone("sine", 523.25, 1046.5, 0.18, 0.18);
        }
        break;
      case "potion-of-lead-skin":
        if (!this.tryPlaySample("armor-break", SFX_ACTIVE_LEAD_SKIN, pan)) {
          this.playTone("square", 320, 740, 0.18, 0.18);
        }
        break;
      case "bomb":
        if (!this.tryPlaySample("table-flip", SFX_ACTIVE_BOMB, pan)) {
          this.playTone("triangle", 210, 110, 0.1, 0.16);
        }
        break;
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
          !this.tryPlaySample("pickup-key", SFX_PICKUP_KEY, pan) &&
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
            kind === "heart-full" ? SFX_PICKUP_HEART_FULL : SFX_PICKUP_HEART_HALF,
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
            kind === "spread-ammo-box" ? SFX_PICKUP_SPREAD_AMMO : SFX_PICKUP_AMMO,
            pan,
          ) &&
          this.allowRateLimitedFallback("pickup")
        ) {
          this.playTone("square", 360, 540, 0.09, 0.15);
        }
        break;
      case "armor":
      case "blank":
        if (
          !this.tryPlaySample(
            "pickup-key",
            kind === "armor" ? SFX_PICKUP_ARMOR : SFX_PICKUP_BLANK,
            pan,
          ) &&
          this.allowRateLimitedFallback("pickup")
        ) {
          this.playTone("triangle", 520, 820, 0.1, 0.16);
        }
        break;
      case "master-round":
      case "gun-drop":
      case "passive-drop":
      case "active-drop":
        if (
          !this.tryPlaySample(
            "chest-open",
            kind === "master-round" ? SFX_PICKUP_MASTER_ROUND : SFX_PICKUP_MAJOR_DROP,
            pan,
          )
        ) {
          this.playTone("triangle", 440, 659.25, 0.1, 0.18);
          this.playTone("triangle", 659.25, 880, 0.16, 0.2, 0.08);
        }
        break;
      case "junk":
        if (
          !this.tryPlaySample("weapon-swap", SFX_PICKUP_JUNK, pan) &&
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
    this.startPreloadIfNeeded(ctx);
    if (ctx.state === "suspended") {
      this.unlocked = false;
      this.requestResume(ctx);
      return true;
    }
    if (ctx.state !== "running") {
      return true;
    }
    if (this.bank.hasBuffer(clipId)) {
      this.bank.playClip(clipId, this.resolveSfxOptions(baseOptions, pan));
      return true;
    }
    return false;
  }

  private tryPlayGroup(group: string, baseOptions: PlaySfxOptions, pan?: number): boolean {
    if (this.muted || this.hidden) {
      return true;
    }
    const ctx = this.ensureContext();
    if (!ctx || ctx.state === "closed") {
      return true;
    }
    this.startPreloadIfNeeded(ctx);
    if (ctx.state === "suspended") {
      this.unlocked = false;
      this.requestResume(ctx);
      return true;
    }
    if (ctx.state !== "running") {
      return true;
    }
    if (this.hasLoadedGroup(group)) {
      this.bank.playGroup(group, this.resolveSfxOptions(baseOptions, pan));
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
      if (this.bank.hasBuffer(id)) {
        return true;
      }
    }
    return false;
  }

  private isActiveMoodSampleLoaded(): boolean {
    const clipId = getMoodTrackConfig(this.mood).clipId;
    return clipId !== null && this.bank.hasBuffer(clipId);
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

    this.bank.attachContext(resolved);
    const config = getMoodTrackConfig(this.mood);
    this.bank.setBusVolumes({
      master: this.muted ? 0 : 1,
      music: config.musicGain,
    });
    this.bank.setSuspended(this.hidden);
    return resolved;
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
      this.musicFilter.frequency.value =
        this.mood === "shop" ? 720 : this.mood === "boss" ? 5200 : 3200;
      this.musicBus.connect(this.musicFilter);
      this.musicFilter.connect(master);
    } else {
      this.musicBus.connect(master);
    }
    return this.musicBus;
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

  private startPreloadIfNeeded(ctx: AudioContext): void {
    if (this.preloadStarted) {
      return;
    }
    this.preloadStarted = true;
    void this.bank
      .preload(ctx, {
        concurrency: 4,
        onClipLoaded: (_loaded, _total, id) => {
          this.handleClipLoaded(id);
        },
      })
      .catch(() => {});
  }

  private handleClipLoaded(clipId: string): void {
    if (this.bank.isReady()) {
      this.scheduler.stop();
      this.disconnectFallbackBus();
    }
    if (!this.musicActive || this.hidden) {
      return;
    }
    const config = getMoodTrackConfig(this.mood);
    if (config.clipId === clipId) {
      this.syncMusicPlayback(0.5);
    }
  }

  private syncMusicPlayback(fadeOverrideSec?: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running" || !this.musicActive || this.hidden) {
      return;
    }
    const config = getMoodTrackConfig(this.mood);
    const fadeSec = fadeOverrideSec ?? config.fadeSec;
    this.bank.setBusVolumes({ music: config.musicGain });

    if (config.clipId === null) {
      this.scheduler.stop();
      this.detachFallbackMusicBus();
      this.bank.setMusicTrack(null, fadeSec);
      return;
    }

    if (this.bank.hasBuffer(config.clipId)) {
      this.scheduler.stop();
      this.detachFallbackMusicBus();
      this.bank.setMusicTrack(config.clipId, fadeSec);
      return;
    }

    // Fallback synth groove runs only until the MP3 track finishes decoding
    if (this.ensureFallbackMusicBus(ctx)) {
      this.scheduler.start(ctx);
    }
  }

  private syncMasterGain(): void {
    this.bank.setBusVolumes({ master: this.muted ? 0 : 1 });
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
    this.resumePending = true;
    void ctx
      .resume()
      .then(() => {
        if (this.ctx !== ctx || ctx.state !== "running") {
          return;
        }
        this.unlocked = true;
        this.syncMasterGain();
        this.applyFallbackFilterForMood();
        if (this.musicActive && !this.isDocumentHidden()) {
          this.syncMusicPlayback();
        }
      })
      .catch(() => {})
      .finally(() => {
        if (this.ctx === ctx) {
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
    const targetHz = this.mood === "shop" ? 720 : this.mood === "boss" ? 5200 : 3200;
    filter.frequency.cancelScheduledValues(now);
    filter.frequency.setValueAtTime(filter.frequency.value, now);
    filter.frequency.linearRampToValueAtTime(targetHz, now + 0.18);
  }

  private attachVisibilityListener(): void {
    if (this.unsubscribeVisibility) {
      return;
    }
    this.unsubscribeVisibility = subscribeVisibilityChange((hidden) => {
      this.hidden = hidden;
      this.bank.setSuspended(hidden);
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
    const bassSeq =
      this.mood === "boss" ? BOSS_BASS_HZ : this.mood === "shop" ? SHOP_BASS_HZ : DUNGEON_BASS_HZ;
    const leadSeq =
      this.mood === "boss" ? BOSS_LEAD_HZ : this.mood === "shop" ? SHOP_LEAD_HZ : DUNGEON_LEAD_HZ;

    const bassHz = bassSeq[stepIndex % bassSeq.length] ?? 73.42;
    const bassOsc = ctx.createOscillator();
    const bassGain = ctx.createGain();
    bassOsc.type = this.mood === "boss" ? "sawtooth" : "triangle";
    bassOsc.frequency.setValueAtTime(bassHz, when);
    bassGain.gain.setValueAtTime(this.mood === "shop" ? 0.16 : 0.24, when);
    bassGain.gain.exponentialRampToValueAtTime(0.001, when + 0.125);
    bassOsc.connect(bassGain);
    bassGain.connect(bus);
    disconnectOnEnded(bassOsc, [bassOsc, bassGain]);
    bassOsc.start(when);
    bassOsc.stop(when + 0.13);

    const leadHz = leadSeq[stepIndex % leadSeq.length] ?? null;
    if (leadHz !== null && (this.mood === "boss" || Math.floor(stepIndex / 16) % 2 === 0)) {
      const leadOsc = ctx.createOscillator();
      const leadGain = ctx.createGain();
      leadOsc.type = this.mood === "shop" ? "sine" : "square";
      leadOsc.frequency.setValueAtTime(leadHz, when);
      leadGain.gain.setValueAtTime(this.mood === "boss" ? 0.11 : 0.08, when);
      leadGain.gain.exponentialRampToValueAtTime(0.001, when + 0.12);
      leadOsc.connect(leadGain);
      leadGain.connect(bus);
      disconnectOnEnded(leadOsc, [leadOsc, leadGain]);
      leadOsc.start(when);
      leadOsc.stop(when + 0.125);
    }

    if (this.mood === "boss" && stepIndex % 2 === 0) {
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
