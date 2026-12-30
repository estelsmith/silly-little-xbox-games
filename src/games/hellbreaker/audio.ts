import { acquireAudioContext, subscribeVisibilityChange } from "../../shared/audio.ts";
import { SoundBank, type SoundBankOptions } from "../../shared/soundAssets.ts";
import { AUDIO_ASSET_LIST } from "./assets/audio.generated.ts";
import { HellbreakerAudioFallback } from "./audioFallback.ts";
import { BRAZIER_PLACEMENTS } from "./constants.ts";
import type {
  EnemyKind,
  HellbreakerAudioClipId,
  HellbreakerAudioGroupId,
  PickupKind,
  ShieldState,
  SimEvent,
  SimSnapshot,
  Vec3,
  WeaponId,
} from "./types.ts";

export type MusicState = "title" | "combat" | "boss" | "atlan" | "none";

const MASTER_GAIN = 0.92;
const FALLBACK_GAIN = 0.46;
const BRAZIER_HEARING_RADIUS = 14;
const SPATIAL_ATTENUATION_MAX_DIST = 42;
const SPATIAL_ATTENUATION_MIN_GAIN = 0.35;

const PRIORITY_AUDIO_IDS: readonly HellbreakerAudioClipId[] = [
  "ir-gothic-hall",
  "music-title",
  "ui-focus",
  "ui-confirm",
  "ui-cancel",
  "ambience-battlements",
  "shotgun-1",
  "shotgun-2",
  "shield-parry-1",
  "shield-parry-2",
  "stinger-parry-slowmo",
  "shield-block",
  "shield-throw-1",
  "shield-charge",
  "melee-gauntlet-1",
  "hit-confirm",
  "player-hurt",
  "parry-telegraph",
  "enemy-telegraph-red",
  "demon-fireball",
  "enemy-heavy-mortar",
  "enemy-plasma-shot",
  "enemy-melee-strike",
  "enemy-projectile-impact",
  "demon-fodder",
  "demon-heavy",
  "demon-death",
  "armor-shatter",
  "pickup-health",
  "pickup-armor",
  "pickup-ammo",
  "pickup-gold",
  "pickup-relic",
  "loop-shield-saw-rev",
  "music-combat",
];

const MUSIC_CLIP_BY_STATE: Readonly<Record<MusicState, HellbreakerAudioClipId | null>> = {
  title: "music-title",
  combat: "music-combat",
  boss: "music-boss",
  atlan: "music-atlan",
  none: null,
};

const DEFAULT_MUSIC_FADE_BY_STATE: Readonly<Record<MusicState, number>> = {
  title: 1.2,
  combat: 0.6,
  boss: 0.5,
  atlan: 0.7,
  none: 0.8,
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.max(min, Math.min(max, value));
}

function clampPan(pan: number): number {
  return clamp(pan, -0.8, 0.8);
}

function computeDistanceGain(
  playerX: number,
  playerZ: number,
  pos: Vec3,
  minGain = SPATIAL_ATTENUATION_MIN_GAIN,
): number {
  const dx = pos.x - playerX;
  const dz = pos.z - playerZ;
  const dist = Math.hypot(dx, dz);
  return clamp(1 - dist / SPATIAL_ATTENUATION_MAX_DIST, minGain, 1);
}

function rampParam(param: AudioParam, target: number, now: number, durationSec: number): void {
  const safeDuration = Math.max(0.004, durationSec);
  if (typeof param.cancelScheduledValues === "function") {
    param.cancelScheduledValues(now);
  }
  const current = Number.isFinite(param.value) ? param.value : target;
  if (typeof param.setValueAtTime === "function") {
    param.setValueAtTime(current, now);
  } else {
    param.value = current;
  }
  if (typeof param.linearRampToValueAtTime === "function") {
    param.linearRampToValueAtTime(target, now + safeDuration);
  } else {
    param.value = target;
  }
}

function deriveMusicStateFromSnapshot(snapshot: SimSnapshot): MusicState {
  if (snapshot.mode === "victory" || snapshot.mode === "defeat") {
    return "none";
  }
  if (snapshot.mode !== "playing") {
    return "title";
  }
  if (snapshot.simMode === "atlan" || snapshot.atlan.active) {
    return "atlan";
  }
  if (snapshot.boss.active) {
    return "boss";
  }
  return "combat";
}

function isBossEnemy(kind: EnemyKind): boolean {
  return kind === "vagary-champion" || kind === "hell-titan";
}

function isHeavyEnemy(kind: EnemyKind): boolean {
  return kind === "hell-knight" || kind === "mancubus" || kind === "leader-demon";
}

export class HellbreakerAudio {
  private readonly getSharedAudioContext?: () => AudioContext | null;
  private readonly bank: SoundBank;
  private readonly fallback = new HellbreakerAudioFallback();

  private ctx: AudioContext | null = null;
  private ownedContext = false;
  private fallbackGain: GainNode | null = null;
  private preloadStarted = false;

  private muted = false;
  private suspended = false;
  private hiddenByVisibility = false;
  private combatActive = false;
  private disposed = false;

  private desiredMusicState: MusicState = "title";
  private desiredMusicFadeSec = DEFAULT_MUSIC_FADE_BY_STATE.title;
  private activeMusicState: MusicState | null = null;
  private lastMasterLowpassHz = 20000;
  private lastAppliedSilenced: boolean | null = null;
  private lastPlayerX = 0;
  private lastPlayerZ = 0;

  private readonly lastFallbackCueTimeSec = new Map<string, number>();
  private unsubscribeVisibility: (() => void) | null = null;

  constructor(getSharedAudioContext?: () => AudioContext | null, bankOptions?: SoundBankOptions) {
    this.getSharedAudioContext = getSharedAudioContext;
    this.bank = new SoundBank(AUDIO_ASSET_LIST, {
      masterGain: MASTER_GAIN,
      musicGain: 0.6,
      sfxGain: 1.08,
      ambienceGain: 0.72,
      reverbIrClipId: "ir-gothic-hall",
      reverbWet: 0.14,
      enableCompressor: true,
      priorityIds: PRIORITY_AUDIO_IDS,
      ...bankOptions,
    });
    this.unsubscribeVisibility = subscribeVisibilityChange((hidden) => {
      this.hiddenByVisibility = hidden;
      this.syncOutputState();
    });
  }

  private isOutputSilenced(): boolean {
    return this.disposed || this.muted || this.suspended || this.hiddenByVisibility;
  }

  private ensureContext(): AudioContext | null {
    if (this.disposed) {
      return null;
    }
    if (this.ctx) {
      return this.ctx;
    }
    const acquired = acquireAudioContext(this.getSharedAudioContext);
    if (!acquired) {
      return null;
    }
    this.ctx = acquired.context;
    this.ownedContext = acquired.owned;

    const silenced = this.isOutputSilenced();
    this.bank.attachContext(acquired.context);
    this.bank.setSuspended(silenced);

    const fbGain = acquired.context.createGain();
    fbGain.gain.value = silenced ? 0 : FALLBACK_GAIN;
    fbGain.connect(acquired.context.destination);
    this.fallbackGain = fbGain;
    this.lastAppliedSilenced = acquired.context.state === "running" ? silenced : null;

    if (!this.preloadStarted) {
      this.preloadStarted = true;
      void this.bank.preload(acquired.context).catch(() => {});
    }
    return this.ctx;
  }

  private syncOutputState(): void {
    const silenced = this.isOutputSilenced();
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") {
      this.bank.setSuspended(silenced);
      // Mark dirty so as soon as ctx transitions back to "running", gains reconcile smoothly.
      this.lastAppliedSilenced = null;
      return;
    }
    if (this.lastAppliedSilenced !== silenced) {
      this.bank.setSuspended(silenced);
      if (this.fallbackGain) {
        rampParam(this.fallbackGain.gain, silenced ? 0 : FALLBACK_GAIN, ctx.currentTime, 0.04);
      }
      this.lastAppliedSilenced = silenced;
    }
    if (!silenced) {
      this.syncMusicTrack(ctx);
    }
  }

  private getRunningContext(): AudioContext | null {
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== "running") {
      return null;
    }
    this.syncOutputState();
    if (this.isOutputSilenced()) {
      return null;
    }
    return ctx;
  }

  private checkFallbackCooldown(
    ctx: AudioContext,
    cueKey: string,
    minIntervalSec: number,
  ): boolean {
    const now = ctx.currentTime;
    const prev = this.lastFallbackCueTimeSec.get(cueKey);
    if (prev !== undefined && now - prev < minIntervalSec) {
      return false;
    }
    this.lastFallbackCueTimeSec.set(cueKey, now);
    return true;
  }

  private syncMusicTrack(ctx: AudioContext): void {
    if (ctx.state !== "running" || this.isOutputSilenced()) {
      return;
    }
    if (this.activeMusicState === this.desiredMusicState) {
      return;
    }
    const clipId = MUSIC_CLIP_BY_STATE[this.desiredMusicState];
    const started = this.bank.setMusicTrack(clipId, this.desiredMusicFadeSec);
    if (started) {
      this.activeMusicState = this.desiredMusicState;
    }
  }

  private getDistanceGain(pos: Vec3, minGain = SPATIAL_ATTENUATION_MIN_GAIN): number {
    return computeDistanceGain(this.lastPlayerX, this.lastPlayerZ, pos, minGain);
  }

  private playClip(
    id: HellbreakerAudioClipId,
    options: {
      readonly gain?: number;
      readonly rate?: number;
      readonly rateJitter?: number;
      readonly pan?: number;
      readonly sendToReverb?: number;
      readonly duckMusic?: number;
      readonly cooldownSec?: number;
      readonly maxConcurrent?: number;
    } = {},
  ): "played" | "throttled" | "missing" {
    if (!this.bank.hasBuffer(id)) {
      return "missing";
    }
    return this.bank.playClip(id, options) ? "played" : "throttled";
  }

  private playGroup(
    group: HellbreakerAudioGroupId,
    fallbackCheckId: HellbreakerAudioClipId,
    options: {
      readonly gain?: number;
      readonly rate?: number;
      readonly rateJitter?: number;
      readonly pan?: number;
      readonly sendToReverb?: number;
      readonly duckMusic?: number;
      readonly cooldownSec?: number;
      readonly maxConcurrent?: number;
    } = {},
  ): "played" | "throttled" | "missing" {
    if (!this.bank.hasBuffer(fallbackCheckId)) {
      return "missing";
    }
    return this.bank.playGroup(group, options) ? "played" : "throttled";
  }

  /**
   * Starts non-blocking SoundBank decoding early during the loading screen if the shared
   * launcher `AudioContext` is already unlocked and running, preventing MP3 decode spikes
   * when the player clicks Play.
   */
  preloadIfUnlocked(): void {
    if (this.disposed || this.preloadStarted) {
      return;
    }
    const shared = this.getSharedAudioContext?.() ?? null;
    if (!shared || shared.state !== "running") {
      return;
    }
    this.ensureContext();
  }

  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    if (ctx.state === "suspended") {
      void ctx
        .resume()
        .then(() => {
          if (!this.disposed) {
            this.syncOutputState();
          }
        })
        .catch(() => {});
    } else if (ctx.state === "running") {
      this.syncOutputState();
    }
  }

  setMuted(muted: boolean): void {
    if (this.muted === muted) {
      return;
    }
    this.muted = muted;
    this.syncOutputState();
  }

  isMuted(): boolean {
    return this.muted;
  }

  setSuspended(suspended: boolean): void {
    if (this.suspended === suspended) {
      return;
    }
    this.suspended = suspended;
    this.syncOutputState();
  }

  setMusicState(state: MusicState, fadeSec?: number): void {
    const resolvedFade = fadeSec ?? DEFAULT_MUSIC_FADE_BY_STATE[state];
    if (this.desiredMusicState === state && this.activeMusicState === state) {
      return;
    }
    this.desiredMusicState = state;
    this.desiredMusicFadeSec = Math.max(0, resolvedFade);
    const ctx = this.getRunningContext();
    if (ctx) {
      this.syncMusicTrack(ctx);
    }
  }

  setCombatActive(active: boolean): void {
    this.combatActive = active;
    if (active) {
      if (this.desiredMusicState === "title" || this.desiredMusicState === "none") {
        this.setMusicState("combat");
      }
    } else if (this.desiredMusicState !== "none") {
      this.setMusicState("title");
    }
  }

  syncShieldSawLoop(shieldState: ShieldState, active: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    if (!active || shieldState === "ready" || shieldState === "guard-broken") {
      this.bank.syncLoop("loop-shield-saw-rev", {
        active: false,
        gain: 0,
        fadeSec: 0.08,
        bus: "sfx",
      });
      return;
    }

    let gain = 0.5;
    let playbackRate = 0.98;
    let lowpassHz = 4200;

    switch (shieldState) {
      case "raising":
        gain = 0.42;
        playbackRate = 0.95;
        lowpassHz = 3200;
        break;
      case "blocking":
        gain = 0.52;
        playbackRate = 0.98;
        lowpassHz = 4400;
        break;
      case "charging":
        gain = 0.72;
        playbackRate = 1.24;
        lowpassHz = 7600;
        break;
      case "thrown":
      case "recalling":
        gain = 0.66;
        playbackRate = 1.28;
        lowpassHz = 8400;
        break;
      case "embedded":
        gain = 0.76;
        playbackRate = 1.32;
        lowpassHz = 9000;
        break;
    }

    this.bank.syncLoop("loop-shield-saw-rev", {
      active: true,
      gain,
      playbackRate,
      lowpassHz,
      fadeSec: 0.07,
      bus: "sfx",
    });
  }

  syncAmbience(playerX: number, playerZ: number, combatActive: boolean): void {
    this.lastPlayerX = playerX;
    this.lastPlayerZ = playerZ;
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }

    this.bank.syncLoop("ambience-battlements", {
      active: true,
      gain: combatActive ? 0.26 : 0.5,
      lowpassHz: combatActive ? 9200 : 16500,
      fadeSec: 0.24,
      bus: "ambience",
    });

    let nearestDistSq = Number.POSITIVE_INFINITY;
    for (const brazier of BRAZIER_PLACEMENTS) {
      const dx = brazier.x - playerX;
      const dz = brazier.z - playerZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < nearestDistSq) {
        nearestDistSq = distSq;
      }
    }
    const dist = Math.sqrt(nearestDistSq);
    const proximity = clamp(1 - dist / BRAZIER_HEARING_RADIUS, 0, 1);

    if (proximity > 0.04) {
      this.bank.syncLoop("loop-hellfire-embers", {
        active: true,
        gain: proximity * proximity * 0.42,
        lowpassHz: 1400 + proximity * 10600,
        fadeSec: 0.14,
        bus: "ambience",
      });
    } else {
      this.bank.syncLoop("loop-hellfire-embers", {
        active: false,
        gain: 0,
        fadeSec: 0.18,
        bus: "ambience",
      });
    }
  }

  playUiMove(): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const res = this.playClip("ui-focus", {
      cooldownSec: 0.035,
      maxConcurrent: 2,
      rateJitter: 0.02,
      sendToReverb: 0,
      duckMusic: 0,
    });
    if (
      res === "missing" &&
      this.fallbackGain &&
      this.checkFallbackCooldown(ctx, "ui-move", 0.035)
    ) {
      this.fallback.playUiMove(ctx, this.fallbackGain);
    }
  }

  playUiConfirm(): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const res = this.playClip("ui-confirm", {
      cooldownSec: 0.05,
      maxConcurrent: 2,
      rateJitter: 0.02,
      sendToReverb: 0.08,
      duckMusic: 0,
    });
    if (
      res === "missing" &&
      this.fallbackGain &&
      this.checkFallbackCooldown(ctx, "ui-confirm", 0.05)
    ) {
      this.fallback.playUiConfirm(ctx, this.fallbackGain);
    }
  }

  playUiCancel(): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const res = this.playClip("ui-cancel", {
      cooldownSec: 0.05,
      maxConcurrent: 2,
      rateJitter: 0.02,
      sendToReverb: 0.04,
      duckMusic: 0,
    });
    if (
      res === "missing" &&
      this.fallbackGain &&
      this.checkFallbackCooldown(ctx, "ui-cancel", 0.05)
    ) {
      this.fallback.playUiCancel(ctx, this.fallbackGain);
    }
  }

  handleEvents(events: readonly SimEvent[]): void {
    if (events.length === 0) {
      return;
    }
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    for (const event of events) {
      this.dispatchEvent(ctx, event);
    }
  }

  playSimEvent(event: SimEvent): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    this.dispatchEvent(ctx, event);
  }

  private playWeaponEvent(
    weaponId: WeaponId,
    charged: boolean,
  ): "played" | "throttled" | "missing" {
    switch (weaponId) {
      case "combat-shotgun":
        return this.playGroup("shotgun", "shotgun-1", {
          cooldownSec: 0.06,
          maxConcurrent: 3,
          rateJitter: 0.05,
          sendToReverb: 0.05,
          duckMusic: 0,
        });
      case "super-shotgun":
        return this.playClip("super-shotgun", {
          cooldownSec: 0.18,
          maxConcurrent: 2,
          rateJitter: 0.03,
          sendToReverb: 0.08,
          duckMusic: 0.12,
        });
      case "shredder":
        return this.playClip("shredder", {
          cooldownSec: 0.05,
          maxConcurrent: 4,
          rateJitter: 0.06,
          sendToReverb: 0.04,
          duckMusic: 0,
        });
      case "impaler":
        return this.playClip("impaler", {
          gain: charged ? 1.12 : 1.0,
          rate: charged ? 0.94 : 1.0,
          cooldownSec: 0.08,
          maxConcurrent: 3,
          rateJitter: 0.04,
          sendToReverb: 0.06,
          duckMusic: 0,
        });
      case "accelerator":
        return this.playClip("accelerator", {
          cooldownSec: 0.05,
          maxConcurrent: 4,
          rateJitter: 0.05,
          sendToReverb: 0.05,
          duckMusic: 0,
        });
      case "cycler":
        return this.playClip("accelerator", {
          rate: 1.16,
          cooldownSec: 0.05,
          maxConcurrent: 4,
          rateJitter: 0.05,
          sendToReverb: 0.06,
          duckMusic: 0,
        });
      case "chainshot":
        return this.playClip("chainshot", {
          gain: charged ? 1.15 : 0.98,
          rate: charged ? 0.88 : 1.02,
          cooldownSec: 0.08,
          maxConcurrent: 3,
          rateJitter: 0.04,
          sendToReverb: 0.06,
          duckMusic: 0,
        });
      case "bfc":
        return this.playClip("bfc", {
          cooldownSec: 0.4,
          maxConcurrent: 1,
          rateJitter: 0,
          sendToReverb: 0.26,
          duckMusic: 0.45,
        });
    }
  }

  private playPickupEvent(kind: PickupKind): "played" | "throttled" | "missing" {
    switch (kind) {
      case "health":
        return this.playClip("pickup-health", {
          gain: 1.05,
          rate: 1.0,
          cooldownSec: 0.05,
          maxConcurrent: 3,
          rateJitter: 0.04,
          sendToReverb: 0.06,
          duckMusic: 0,
        });
      case "armor":
        return this.playClip("pickup-armor", {
          gain: 1.08,
          rate: 1.0,
          cooldownSec: 0.05,
          maxConcurrent: 3,
          rateJitter: 0.04,
          sendToReverb: 0.06,
          duckMusic: 0,
        });
      case "shells":
      case "universal-ammo":
        return this.playClip("pickup-ammo", {
          gain: 1.04,
          rate: kind === "universal-ammo" ? 1.06 : 1.0,
          cooldownSec: 0.05,
          maxConcurrent: 3,
          rateJitter: 0.04,
          sendToReverb: 0.05,
          duckMusic: 0,
        });
      case "gold":
        return this.playClip("pickup-gold", {
          gain: 1.06,
          rate: 1.0,
          cooldownSec: 0.05,
          maxConcurrent: 3,
          rateJitter: 0.04,
          sendToReverb: 0.06,
          duckMusic: 0,
        });
      case "ruby":
      case "wraithstone":
      case "demonic-essence":
      case "life-sigil": {
        const rate =
          kind === "life-sigil"
            ? 1.14
            : kind === "demonic-essence"
              ? 1.08
              : kind === "wraithstone"
                ? 1.04
                : 1.0;
        return this.playClip("pickup-relic", {
          gain: 1.12,
          rate,
          cooldownSec: 0.08,
          maxConcurrent: 2,
          rateJitter: 0.02,
          sendToReverb: 0.16,
          duckMusic: 0,
        });
      }
    }
  }

  private dispatchEvent(ctx: AudioContext, event: SimEvent): void {
    let status: "played" | "throttled" | "missing" = "missing";
    let fallbackCooldownSec = 0.06;

    switch (event.kind) {
      case "weapon-fire":
        status = this.playWeaponEvent(event.weaponId, event.charged);
        fallbackCooldownSec = event.weaponId === "super-shotgun" ? 0.16 : 0.06;
        break;

      case "weapon-dry":
        status = this.playClip("ui-focus", {
          rate: 1.35,
          gain: 0.7,
          cooldownSec: 0.08,
          maxConcurrent: 2,
          rateJitter: 0.03,
          sendToReverb: 0,
          duckMusic: 0,
        });
        fallbackCooldownSec = 0.08;
        break;

      case "shield-raise":
        status = this.playClip("ui-focus", {
          rate: 0.85,
          gain: 0.72,
          cooldownSec: 0.08,
          maxConcurrent: 2,
          rateJitter: 0.03,
          sendToReverb: 0.06,
          duckMusic: 0,
        });
        fallbackCooldownSec = 0.08;
        break;

      case "shield-block":
        status = this.playClip("shield-block", {
          gain: 0.96,
          cooldownSec: 0.06,
          maxConcurrent: 2,
          rateJitter: 0.04,
          sendToReverb: 0.1,
          duckMusic: 0,
        });
        if (event.guardBroken) {
          this.playClip("armor-shatter", {
            gain: 1.05,
            cooldownSec: 0.09,
            maxConcurrent: 2,
            rateJitter: 0.04,
            sendToReverb: 0.16,
            duckMusic: 0.1,
          });
        }
        fallbackCooldownSec = 0.06;
        break;

      case "shield-parry": {
        const clangStatus = this.playGroup("shield-parry", "shield-parry-1", {
          gain: event.heavy ? 1.12 : 1.0,
          cooldownSec: 0.12,
          maxConcurrent: 2,
          rateJitter: 0.03,
          sendToReverb: 0.22,
          duckMusic: 0,
        });
        const subStatus = this.playClip("stinger-parry-slowmo", {
          gain: event.heavy ? 1.08 : 0.96,
          cooldownSec: 0.14,
          maxConcurrent: 1,
          rateJitter: 0,
          sendToReverb: 0.22,
          duckMusic: 0.55,
        });
        status =
          clangStatus === "missing" && subStatus === "missing"
            ? "missing"
            : clangStatus === "played" || subStatus === "played"
              ? "played"
              : "throttled";
        fallbackCooldownSec = 0.09;
        break;
      }

      case "shield-throw":
        status = this.playGroup("shield-throw", "shield-throw-1", {
          cooldownSec: 0.09,
          maxConcurrent: 2,
          rateJitter: 0.04,
          sendToReverb: 0.12,
          duckMusic: 0,
        });
        fallbackCooldownSec = 0.09;
        break;

      case "shield-embed":
        status = this.playClip("shield-embed", {
          cooldownSec: 0.1,
          maxConcurrent: 2,
          rateJitter: 0.04,
          sendToReverb: 0.12,
          duckMusic: 0,
        });
        fallbackCooldownSec = 0.09;
        break;

      case "shield-catch":
        status = this.playClip("ui-confirm", {
          rate: 1.28,
          gain: 0.65,
          cooldownSec: 0.08,
          maxConcurrent: 2,
          rateJitter: 0.03,
          sendToReverb: 0.06,
          duckMusic: 0,
        });
        fallbackCooldownSec = 0.08;
        break;

      case "shield-charge-start":
        status = this.playClip("shield-charge", {
          gain: 0.92,
          rate: 1.08,
          cooldownSec: 0.12,
          maxConcurrent: 2,
          rateJitter: 0.03,
          sendToReverb: 0.12,
          duckMusic: 0,
        });
        fallbackCooldownSec = 0.1;
        break;

      case "shield-charge-impact":
        status = this.playClip("shield-charge", {
          gain: event.brokeBarricade ? 1.15 : 1.04,
          rate: 0.9,
          cooldownSec: 0.12,
          maxConcurrent: 2,
          rateJitter: 0.04,
          sendToReverb: 0.18,
          duckMusic: 0,
        });
        if (event.brokeBarricade) {
          this.playClip("armor-shatter", {
            rate: 0.85,
            cooldownSec: 0.1,
            maxConcurrent: 2,
            sendToReverb: 0.16,
            duckMusic: 0,
          });
        }
        fallbackCooldownSec = 0.1;
        break;

      case "barricade-shatter":
        status = this.playClip("armor-shatter", {
          rate: 0.82,
          gain: 1.05 * this.getDistanceGain(event.position),
          cooldownSec: 0.1,
          maxConcurrent: 2,
          rateJitter: 0.04,
          sendToReverb: 0.18,
          duckMusic: 0,
        });
        fallbackCooldownSec = 0.1;
        break;

      case "gate-breached": {
        const distGain = this.getDistanceGain(event.position, 0.72);
        const chargeStatus = this.playClip("shield-charge", {
          gain: 1.15 * distGain,
          rate: event.gate === 2 ? 0.76 : 0.84,
          cooldownSec: 0.2,
          maxConcurrent: 2,
          rateJitter: 0.02,
          sendToReverb: 0.24,
          duckMusic: 0.28,
        });
        const shatterStatus = this.playClip("armor-shatter", {
          gain: 1.2 * distGain,
          rate: event.gate === 2 ? 0.68 : 0.78,
          cooldownSec: 0.2,
          maxConcurrent: 2,
          rateJitter: 0.03,
          sendToReverb: 0.26,
          duckMusic: 0,
        });
        const crashStatus = this.playClip("land-heavy", {
          gain: 1.12 * distGain,
          rate: 0.72,
          cooldownSec: 0.2,
          maxConcurrent: 2,
          rateJitter: 0.02,
          sendToReverb: 0.24,
          duckMusic: 0,
        });
        const stingerStatus = this.playClip("stinger-encounter-clear", {
          gain: 0.72,
          rate: event.gate === 2 ? 0.82 : 0.94,
          cooldownSec: 0.35,
          maxConcurrent: 1,
          rateJitter: 0,
          sendToReverb: 0.26,
          duckMusic: 0.35,
        });
        status =
          chargeStatus === "missing" &&
          shatterStatus === "missing" &&
          crashStatus === "missing" &&
          stingerStatus === "missing"
            ? "missing"
            : chargeStatus === "played" ||
                shatterStatus === "played" ||
                crashStatus === "played" ||
                stingerStatus === "played"
              ? "played"
              : "throttled";
        fallbackCooldownSec = 0.2;
        break;
      }

      case "melee-swing":
        if (event.meleeId === "flail") {
          status = this.playClip("melee-flail", {
            gain: event.hit ? 1.05 : 0.78,
            cooldownSec: 0.14,
            maxConcurrent: 2,
            rateJitter: 0.04,
            sendToReverb: 0.18,
            duckMusic: 0,
          });
        } else if (event.meleeId === "dreadmace") {
          status = this.playClip("melee-dreadmace", {
            gain: event.hit ? 1.12 : 0.84,
            cooldownSec: 0.16,
            maxConcurrent: 2,
            rateJitter: 0.03,
            sendToReverb: 0.2,
            duckMusic: event.hit ? 0.25 : 0,
          });
        } else {
          const step = event.comboStep;
          status = this.playGroup("melee-gauntlet", "melee-gauntlet-1", {
            rate: 1.05 - step * 0.06,
            gain: (event.hit ? 0.9 : 0.65) + step * 0.08,
            cooldownSec: 0.07,
            maxConcurrent: 2,
            rateJitter: 0.04,
            sendToReverb: 0.1,
            duckMusic: 0,
          });
        }
        fallbackCooldownSec = 0.07;
        break;

      case "glory-strike":
        status = this.playClip("glory-strike", {
          cooldownSec: 0.15,
          maxConcurrent: 2,
          rateJitter: 0.03,
          sendToReverb: 0.22,
          duckMusic: 0.4,
        });
        fallbackCooldownSec = 0.12;
        break;

      case "armor-superheated":
        status = this.playClip("parry-telegraph", {
          rate: 0.76,
          gain: 0.68 * this.getDistanceGain(event.position),
          cooldownSec: 0.12,
          maxConcurrent: 2,
          rateJitter: 0.04,
          sendToReverb: 0.12,
          duckMusic: 0,
        });
        fallbackCooldownSec = 0.1;
        break;

      case "armor-shatter":
        status = this.playClip("armor-shatter", {
          gain: this.getDistanceGain(event.position),
          pan: clampPan(event.pan),
          cooldownSec: 0.09,
          maxConcurrent: 3,
          rateJitter: 0.05,
          sendToReverb: 0.16,
          duckMusic: 0.1,
        });
        fallbackCooldownSec = 0.09;
        break;

      case "plasma-overload":
        status = this.playClip("plasma-overload", {
          gain: this.getDistanceGain(event.position),
          pan: clampPan(event.pan),
          cooldownSec: 0.09,
          maxConcurrent: 3,
          rateJitter: 0.05,
          sendToReverb: 0.16,
          duckMusic: 0.1,
        });
        fallbackCooldownSec = 0.09;
        break;

      case "pincushion-detonate":
        status = this.playClip("armor-shatter", {
          gain: clamp(0.85 + event.spikes * 0.05, 0.85, 1.2) * this.getDistanceGain(event.position),
          rate: 1.12,
          cooldownSec: 0.1,
          maxConcurrent: 2,
          rateJitter: 0.05,
          sendToReverb: 0.16,
          duckMusic: 0,
        });
        fallbackCooldownSec = 0.1;
        break;

      case "shield-rune-proc":
        status = this.playClip(
          event.runeId === "heaven-splitter" ? "plasma-overload" : "shield-charge",
          {
            gain: 0.95,
            rate: event.runeId === "holy-swarm" ? 1.24 : 1.0,
            cooldownSec: 0.12,
            maxConcurrent: 2,
            rateJitter: 0.04,
            sendToReverb: 0.2,
            duckMusic: 0,
          },
        );
        fallbackCooldownSec = 0.1;
        break;

      case "morale-shield-broken":
        status = this.playClip("plasma-overload", {
          gain: 1.12,
          rate: 0.88,
          cooldownSec: 0.2,
          maxConcurrent: 1,
          sendToReverb: 0.22,
          duckMusic: 0.2,
        });
        fallbackCooldownSec = 0.15;
        break;

      case "boss-phase-shift":
        status = this.playClip("demon-boss-roar", {
          gain: 1.15,
          cooldownSec: 0.4,
          maxConcurrent: 1,
          sendToReverb: 0.24,
          duckMusic: 0.3,
        });
        fallbackCooldownSec = 0.2;
        break;

      case "acid-pool-spawn":
        status = this.playClip("demon-fireball", {
          rate: 0.78,
          gain: 0.82 * this.getDistanceGain(event.position),
          cooldownSec: 0.14,
          maxConcurrent: 2,
          rateJitter: 0.05,
          sendToReverb: 0.14,
          duckMusic: 0,
        });
        fallbackCooldownSec = 0.12;
        break;

      case "life-sigil-revive":
        status = this.playClip("stinger-upgrade-forge", {
          gain: 1.12,
          cooldownSec: 0.4,
          maxConcurrent: 1,
          sendToReverb: 0.24,
          duckMusic: 0.4,
        });
        fallbackCooldownSec = 0.2;
        break;

      case "shrine-upgrade":
        status = this.playClip("stinger-upgrade-forge", {
          cooldownSec: 0.35,
          maxConcurrent: 1,
          sendToReverb: 0.25,
          duckMusic: 0.35,
        });
        fallbackCooldownSec = 0.2;
        break;

      case "player-jump":
      case "player-mantle":
        status = this.playGroup("footstep", "footstep-1", {
          gain: 0.78,
          rate: event.kind === "player-mantle" ? 1.15 : 1.05,
          cooldownSec: 0.12,
          maxConcurrent: 2,
          rateJitter: 0.05,
          sendToReverb: 0.08,
          duckMusic: 0,
        });
        fallbackCooldownSec = 0.1;
        break;

      case "player-land":
        if (event.heavy) {
          status = this.playClip("land-heavy", {
            cooldownSec: 0.12,
            maxConcurrent: 2,
            rateJitter: 0.03,
            sendToReverb: 0.18,
            duckMusic: 0.15,
          });
        } else {
          status = this.playGroup("footstep", "footstep-1", {
            gain: 0.85,
            rate: 0.88,
            cooldownSec: 0.1,
            maxConcurrent: 2,
            rateJitter: 0.05,
            sendToReverb: 0.1,
            duckMusic: 0,
          });
        }
        fallbackCooldownSec = 0.08;
        break;

      case "player-footstep":
        status = this.playGroup("footstep", "footstep-1", {
          gain: event.sprinting ? 0.85 : 0.62,
          cooldownSec: 0.18,
          maxConcurrent: 2,
          rateJitter: 0.06,
          sendToReverb: 0.08,
          duckMusic: 0,
        });
        fallbackCooldownSec = 0.14;
        break;

      case "player-damage":
        status = this.playClip("player-hurt", {
          gain: 1.05,
          cooldownSec: 0.09,
          maxConcurrent: 2,
          rateJitter: 0.05,
          sendToReverb: 0.08,
          duckMusic: 0,
        });
        fallbackCooldownSec = 0.08;
        break;

      case "enemy-telegraph-green":
        status = this.playClip("parry-telegraph", {
          gain: this.getDistanceGain(event.position, 0.65),
          pan: clampPan(event.pan),
          cooldownSec: 0.12,
          maxConcurrent: 2,
          rateJitter: 0.02,
          sendToReverb: 0.12,
          duckMusic: 0,
        });
        fallbackCooldownSec = 0.09;
        break;

      case "enemy-telegraph-red":
        status = this.playClip("enemy-telegraph-red", {
          gain: this.getDistanceGain(event.position, 0.55),
          rate: isBossEnemy(event.enemyKind) ? 0.88 : isHeavyEnemy(event.enemyKind) ? 0.95 : 1.0,
          pan: clampPan(event.pan),
          cooldownSec: 0.14,
          maxConcurrent: 2,
          rateJitter: 0.03,
          sendToReverb: 0.14,
          duckMusic: 0,
        });
        fallbackCooldownSec = 0.12;
        break;

      case "enemy-roar":
        if (isBossEnemy(event.enemyKind)) {
          status = this.playClip("demon-boss-roar", {
            gain: this.getDistanceGain(event.position, 0.6),
            pan: clampPan(event.pan),
            cooldownSec: 0.35,
            maxConcurrent: 1,
            rateJitter: 0.04,
            sendToReverb: 0.24,
            duckMusic: 0.25,
          });
        } else if (isHeavyEnemy(event.enemyKind)) {
          status = this.playClip("demon-heavy", {
            gain: this.getDistanceGain(event.position),
            pan: clampPan(event.pan),
            cooldownSec: 0.22,
            maxConcurrent: 2,
            rateJitter: 0.07,
            sendToReverb: 0.2,
            duckMusic: 0,
          });
        } else {
          status = this.playClip("demon-fodder", {
            gain: this.getDistanceGain(event.position),
            pan: clampPan(event.pan),
            cooldownSec: 0.22,
            maxConcurrent: 3,
            rateJitter: 0.07,
            sendToReverb: 0.18,
            duckMusic: 0,
          });
        }
        fallbackCooldownSec = 0.18;
        break;

      case "enemy-fireball": {
        const clipId: HellbreakerAudioClipId =
          event.projectileKind === "plasma-enemy"
            ? "enemy-plasma-shot"
            : event.enemyKind === "mancubus" || event.enemyKind === "hell-titan"
              ? "enemy-heavy-mortar"
              : "demon-fireball";
        status = this.playClip(clipId, {
          gain: 1.05 * this.getDistanceGain(event.position, 0.45),
          rate: event.enemyKind === "hell-titan" ? 0.84 : 1.0,
          pan: clampPan(event.pan),
          cooldownSec: 0.14,
          maxConcurrent: 3,
          rateJitter: 0.06,
          sendToReverb: 0.14,
          duckMusic: 0,
        });
        fallbackCooldownSec = 0.12;
        break;
      }

      case "enemy-melee-attack": {
        const isTitan = event.enemyKind === "hell-titan";
        const baseGain = (isTitan ? 1.2 : 1.05) * (event.hit ? 1.08 : 0.92);
        status = this.playClip("enemy-melee-strike", {
          gain: baseGain * this.getDistanceGain(event.position, 0.5),
          rate: isTitan ? 0.78 : 1.0,
          pan: clampPan(event.pan),
          cooldownSec: 0.12,
          maxConcurrent: 2,
          rateJitter: 0.04,
          sendToReverb: isTitan ? 0.24 : 0.16,
          duckMusic: 0,
        });
        fallbackCooldownSec = 0.1;
        break;
      }

      case "projectile-impact":
        if (event.hitType === "wall" || event.hitType === "floor" || event.hitType === "enemy") {
          status = this.playClip("enemy-projectile-impact", {
            gain:
              (event.projectileKind === "reflected-surge" ? 1.15 : 0.85) *
              this.getDistanceGain(event.position),
            rate: event.projectileKind === "reflected-surge" ? 1.12 : 1.0,
            pan: clampPan(event.pan),
            cooldownSec: 0.08,
            maxConcurrent: 3,
            rateJitter: 0.06,
            sendToReverb: 0.14,
            duckMusic: 0,
          });
          fallbackCooldownSec = 0.08;
        } else {
          // Shield-block and player-hurt already own shield/player impact cues; skip to prevent mud.
          status = "throttled";
        }
        break;

      case "enemy-hit": {
        const distGain = this.getDistanceGain(event.position);
        if (event.killed) {
          status = this.playClip("demon-death", {
            gain: distGain,
            pan: clampPan(event.pan),
            cooldownSec: 0.06,
            maxConcurrent: 3,
            rateJitter: 0.06,
            sendToReverb: 0.14,
            duckMusic: 0,
          });
          if (event.burningKill) {
            this.playClip("armor-shatter", {
              pan: clampPan(event.pan),
              gain: 0.72 * distGain,
              rate: 1.15,
              cooldownSec: 0.09,
              maxConcurrent: 2,
              sendToReverb: 0.14,
              duckMusic: 0,
            });
          }
        } else {
          status = this.playClip("hit-confirm", {
            pan: clampPan(event.pan),
            gain: 0.88 * distGain,
            cooldownSec: 0.05,
            maxConcurrent: 3,
            rateJitter: 0.05,
            sendToReverb: 0.06,
            duckMusic: 0,
          });
        }
        fallbackCooldownSec = 0.05;
        break;
      }

      case "pickup-collected":
        status = this.playPickupEvent(event.pickupKind);
        fallbackCooldownSec = 0.05;
        break;

      case "atlan-punch":
        status = this.playClip("melee-dreadmace", {
          gain: event.hit ? 1.18 : 0.88,
          rate: 0.76 - event.comboStep * 0.04,
          cooldownSec: 0.14,
          maxConcurrent: 2,
          rateJitter: 0.03,
          sendToReverb: 0.22,
          duckMusic: event.hit && event.comboStep === 3 ? 0.25 : 0,
        });
        fallbackCooldownSec = 0.12;
        break;

      case "atlan-perfect-dodge":
        status = this.playClip("stinger-parry-slowmo", {
          rate: 1.12,
          gain: 0.95,
          cooldownSec: 0.2,
          maxConcurrent: 1,
          sendToReverb: 0.2,
          duckMusic: 0.35,
        });
        fallbackCooldownSec = 0.15;
        break;

      case "atlan-stomp":
        status = this.playClip("land-heavy", {
          gain: 1.2,
          rate: 0.7,
          cooldownSec: 0.25,
          maxConcurrent: 1,
          sendToReverb: 0.24,
          duckMusic: 0.25,
        });
        fallbackCooldownSec = 0.2;
        break;

      case "atlan-finisher":
        status = this.playClip("bfc", {
          gain: 1.2,
          rate: 0.85,
          cooldownSec: 0.4,
          maxConcurrent: 1,
          sendToReverb: 0.28,
          duckMusic: 0.5,
        });
        fallbackCooldownSec = 0.3;
        break;

      case "wave-started":
        if (event.isBossWave || event.isAtlanWave) {
          status = this.playClip("stinger-boss-intro", {
            cooldownSec: 0.5,
            maxConcurrent: 1,
            sendToReverb: 0.26,
            duckMusic: 0.5,
          });
          this.setMusicState(event.isAtlanWave ? "atlan" : "boss");
        } else {
          status = this.playClip("stinger-encounter-clear", {
            gain: 0.78,
            rate: 0.92,
            cooldownSec: 0.5,
            maxConcurrent: 1,
            sendToReverb: 0.22,
            duckMusic: 0.3,
          });
          this.setMusicState("combat");
        }
        fallbackCooldownSec = 0.2;
        break;

      case "run-victory":
        status = this.playClip("stinger-encounter-clear", {
          cooldownSec: 0.5,
          maxConcurrent: 1,
          sendToReverb: 0.26,
          duckMusic: 0.45,
        });
        this.setMusicState("none", 0.8);
        fallbackCooldownSec = 0.2;
        break;

      case "run-defeat":
        status = this.playClip("stinger-defeat", {
          cooldownSec: 0.5,
          maxConcurrent: 1,
          sendToReverb: 0.26,
          duckMusic: 0.7,
        });
        this.setMusicState("none", 0.8);
        fallbackCooldownSec = 0.2;
        break;
    }

    if (
      status === "missing" &&
      this.fallbackGain &&
      this.checkFallbackCooldown(ctx, event.kind, fallbackCooldownSec)
    ) {
      if (event.kind === "gate-breached") {
        this.fallback.playEvent(ctx, this.fallbackGain, {
          kind: "barricade-shatter",
          obstacleId: `zone-gate-${String(event.gate)}`,
          position: event.position,
        });
        this.fallback.playEvent(ctx, this.fallbackGain, {
          kind: "player-land",
          heavy: true,
          position: event.position,
        });
      } else {
        this.fallback.playEvent(ctx, this.fallbackGain, event);
      }
    }
  }

  update(_dtSec: number, snapshot: SimSnapshot): void {
    this.lastPlayerX = snapshot.player.x;
    this.lastPlayerZ = snapshot.player.z;

    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }

    const nextMusicState = deriveMusicStateFromSnapshot(snapshot);
    if (this.desiredMusicState !== nextMusicState) {
      this.desiredMusicState = nextMusicState;
      this.desiredMusicFadeSec = DEFAULT_MUSIC_FADE_BY_STATE[nextMusicState];
    }
    this.syncMusicTrack(ctx);

    const targetLowpassHz = snapshot.weaponWheelOpen
      ? 2400
      : snapshot.slowMoTimer > 0
        ? 8500
        : 20000;
    if (Math.abs(targetLowpassHz - this.lastMasterLowpassHz) > 50) {
      this.lastMasterLowpassHz = targetLowpassHz;
      this.bank.setMasterLowpassHz(targetLowpassHz, 0.12);
    }

    const activeInfantry = snapshot.mode === "playing" && !snapshot.atlan.active;
    this.syncShieldSawLoop(snapshot.player.shieldState, activeInfantry);
    this.syncAmbience(
      snapshot.player.x,
      snapshot.player.z,
      this.combatActive || snapshot.mode === "playing",
    );
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    this.unsubscribeVisibility?.();
    this.unsubscribeVisibility = null;

    this.bank.detachContext();
    this.bank.dispose();

    try {
      this.fallbackGain?.disconnect();
    } catch {
      // Ignore already disconnected fallback bus
    }
    this.fallbackGain = null;
    this.fallback.reset();
    this.lastFallbackCueTimeSec.clear();
    this.activeMusicState = null;
    this.lastAppliedSilenced = null;
    this.lastPlayerX = 0;
    this.lastPlayerZ = 0;

    // NEVER close a shared AudioContext — only close a game-owned fallback!
    if (this.ownedContext && this.ctx) {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.ownedContext = false;
  }
}
