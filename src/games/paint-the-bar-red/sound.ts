import {
  acquireAudioContext,
  disconnectOnEnded,
  subscribeVisibilityChange,
} from "../../shared/audio.ts";
import {
  SoundBank,
  type AudioBufferDecoder,
  type CompiledAudioAsset,
} from "../../shared/soundAssets.ts";
import { AUDIO_ASSET_LIST } from "./assets/audio.generated.ts";
import type { BreakMaterial, LevelId, LevelMusicTheme, WeaponId } from "./config.ts";
import type { SimEvent } from "./simulation.ts";

export type BarMusicMode = "off" | "calm" | "brawl";
export type BarUiSoundKind = "focus" | "confirm" | "cancel";

export interface BarSoundEngineOptions {
  readonly getSharedContext?: () => AudioContext | null;
  readonly loader?: AudioBufferDecoder;
}

export interface HitSoundOptions {
  readonly weaponId: WeaponId;
  readonly sharp: boolean;
  readonly heavy: boolean;
  readonly ko: boolean;
  readonly headshot?: boolean;
  readonly byPlayer: boolean;
  readonly x?: number;
  readonly y?: number;
  readonly z?: number;
}

interface SpatialMix {
  readonly pan: number;
  readonly gain: number;
}

const SHARED_PRIORITY_CLIP_IDS: readonly string[] = [
  "ui-focus",
  "ui-confirm",
  "ui-cancel",
  "punch-flesh-1",
  "punch-flesh-2",
  "punch-heavy-1",
  "punch-heavy-2",
  "swing-light-1",
  "glass-shatter-1",
  "wood-crack-1",
  "blade-slice-1",
  "parry-clang-1",
  "brawl-ignite-bar",
  "grunt-hit-1",
  "ko-groan-1",
  "body-fall-1",
];

function getScenarioThemeForAsset(asset: CompiledAudioAsset): LevelMusicTheme | null {
  if (asset.kind !== "music" && asset.kind !== "ambience") {
    return null;
  }
  if (asset.id.includes("-disco-")) {
    return "disco";
  }
  if (asset.id.includes("-prison-")) {
    return "prison";
  }
  return "roadhouse";
}

const SHARED_AUDIO_ASSETS: readonly CompiledAudioAsset[] = AUDIO_ASSET_LIST.filter(
  (asset) => getScenarioThemeForAsset(asset) === null,
);

const SCENARIO_AUDIO_ASSETS: Readonly<Record<LevelMusicTheme, readonly CompiledAudioAsset[]>> = {
  roadhouse: AUDIO_ASSET_LIST.filter((asset) => getScenarioThemeForAsset(asset) === "roadhouse"),
  disco: AUDIO_ASSET_LIST.filter((asset) => getScenarioThemeForAsset(asset) === "disco"),
  prison: AUDIO_ASSET_LIST.filter((asset) => getScenarioThemeForAsset(asset) === "prison"),
};

const MASTER_GAIN_DEFAULT = 0.94;
const MUSIC_GAIN_BRAWL = 0.72;
const MUSIC_GAIN_CALM = 0.56;
const AMBIENCE_GAIN_DEFAULT = 0.62;
const SFX_GAIN_DEFAULT = 1.0;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.max(min, Math.min(max, value));
}

function levelIdToMusicTheme(levelId: LevelId): LevelMusicTheme {
  if (levelId === "disco") {
    return "disco";
  }
  if (levelId === "prison") {
    return "prison";
  }
  return "roadhouse";
}

function isWoodWeapon(weaponId: WeaponId): boolean {
  return (
    weaponId === "pool-cue" ||
    weaponId === "bar-stool" ||
    weaponId === "wooden-chair" ||
    weaponId === "wood-leg" ||
    weaponId === "baseball-bat" ||
    weaponId === "pimp-cane" ||
    weaponId === "nunchucks"
  );
}

function isMetalWeapon(weaponId: WeaponId): boolean {
  return weaponId === "cafeteria-tray" || weaponId === "police-baton";
}

function isIronWeapon(weaponId: WeaponId): boolean {
  return weaponId === "dumbbell";
}

function isGlassWeapon(weaponId: WeaponId): boolean {
  return weaponId === "beer-bottle" || weaponId === "broken-bottle";
}

function isSharpWeapon(weaponId: WeaponId): boolean {
  return (
    weaponId === "broken-bottle" ||
    weaponId === "broken-cue" ||
    weaponId === "kitchen-cleaver" ||
    weaponId === "machete" ||
    weaponId === "katana"
  );
}

function isHeavyWeapon(weaponId: WeaponId): boolean {
  return (
    weaponId === "bar-stool" ||
    weaponId === "wooden-chair" ||
    weaponId === "baseball-bat" ||
    weaponId === "pimp-cane" ||
    weaponId === "dumbbell" ||
    weaponId === "shotgun"
  );
}

function getMusicTrackId(theme: LevelMusicTheme, brawlActive: boolean): string {
  if (theme === "disco") {
    return brawlActive ? "music-disco-brawl" : "music-disco-calm";
  }
  if (theme === "prison") {
    return brawlActive ? "music-prison-brawl" : "music-prison-calm";
  }
  return brawlActive ? "music-bar-brawl" : "music-bar-calm";
}

function getAmbienceClipId(theme: LevelMusicTheme, brawlActive: boolean): string {
  if (theme === "disco") {
    return "ambience-disco-brawl";
  }
  if (theme === "prison") {
    return "ambience-prison-brawl";
  }
  return brawlActive ? "ambience-bar-brawl" : "ambience-bar-calm";
}

function getBrawlIgniteClipId(theme: LevelMusicTheme): string {
  if (theme === "disco") {
    return "brawl-ignite-disco";
  }
  if (theme === "prison") {
    return "brawl-ignite-prison";
  }
  return "brawl-ignite-bar";
}

/**
 * Spatial `SoundBank`-driven audio engine for Paint the Bar Red.
 *
 * Uses the compiled 85-clip `.mp3` bank (`AUDIO_ASSET_LIST`) partitioned into
 * a resident shared SFX/loop bank (75 clips) and a scenario-scoped music &
 * ambience bank (3–4 clips) that swaps and disposes inactive scenario PCM
 * buffers on level change, paired with smooth diffuse room reverb send, bus
 * `DynamicsCompressorNode`, and per-event 3D stereo panning & distance
 * attenuation relative to the player's listener pose.
 *
 * Strictly reuses any shared `AudioContext` (never closing it on `dispose()`),
 * gates all scheduling on `ctx.state === "running"`, and never uses raw
 * unfiltered `sawtooth` or `square` oscillators.
 */
export class BarSoundEngine {
  private readonly sfxBank: SoundBank;
  private scenarioBank: SoundBank;
  private readonly loader: AudioBufferDecoder | undefined;
  private readonly getSharedContext: (() => AudioContext | null) | undefined;
  private readonly unsubscribeVisibility: () => void;
  private readonly spatialScratch: { pan: number; gain: number } = { pan: 0, gain: 1.0 };

  private ctx: AudioContext | null = null;
  private ownedContext = false;
  private fallbackMaster: GainNode | null = null;
  private fallbackGainDirty = false;
  private sfxPreloadPromise: Promise<number> | null = null;
  private sfxPreloadStarted = false;
  private scenarioPreloadPromise: Promise<number> | null = null;
  private scenarioPreloadStarted = false;
  private scenarioTheme: LevelMusicTheme = "roadhouse";
  private musicDuckTimer: ReturnType<typeof setTimeout> | null = null;

  private listenerX = 0;
  private listenerY = 1.6;
  private listenerZ = 0;
  private listenerYaw = 0;

  private musicActive = false;
  private brawlActive = false;
  private berserkActive = false;
  private paused = false;
  private musicTheme: LevelMusicTheme = "roadhouse";
  private muted = false;
  private pageHidden = typeof document !== "undefined" ? document.hidden : false;
  private disposed = false;

  private activeAmbienceClipId: string | null = null;
  private ambientSynced = false;
  private lastMusicBusGain: number | null = null;

  constructor(getSharedContextOrOptions?: (() => AudioContext | null) | BarSoundEngineOptions) {
    const options: BarSoundEngineOptions =
      typeof getSharedContextOrOptions === "function"
        ? { getSharedContext: getSharedContextOrOptions }
        : (getSharedContextOrOptions ?? {});

    this.getSharedContext = options.getSharedContext;
    this.loader = options.loader;
    this.sfxBank = new SoundBank(SHARED_AUDIO_ASSETS, {
      loader: this.loader,
      masterGain: MASTER_GAIN_DEFAULT,
      sfxGain: SFX_GAIN_DEFAULT,
      ambienceGain: 0,
      musicGain: 0,
      reverbWet: 0.18,
      enableCompressor: true,
      priorityIds: SHARED_PRIORITY_CLIP_IDS,
    });
    this.scenarioBank = this.createScenarioBank(this.scenarioTheme);

    this.unsubscribeVisibility = subscribeVisibilityChange((hidden) => {
      this.pageHidden = hidden;
      this.ambientSynced = false;
      const suspended = hidden || this.muted;
      this.sfxBank.setSuspended(suspended);
      this.scenarioBank.setSuspended(suspended);
      this.syncFallbackMasterGain();
      if (!hidden && !this.muted && !this.disposed) {
        this.syncAmbient();
      }
    });
  }

  getMusicMode(): BarMusicMode {
    if (!this.musicActive || this.paused || this.disposed) {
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
    this.ambientSynced = false;
    const suspended = this.muted || this.pageHidden;
    this.sfxBank.setSuspended(suspended);
    this.scenarioBank.setSuspended(suspended);
    this.syncFallbackMasterGain();
    if (!muted && !this.pageHidden && !this.disposed) {
      this.syncAmbient();
    }
  }

  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    if (ctx.state === "suspended") {
      this.ambientSynced = false;
      void ctx.resume().catch(() => {});
    }
    void this.kickPreload(ctx);
  }

  async preload(): Promise<number> {
    if (this.disposed) {
      return 0;
    }
    const ctx = this.ensureContext();
    if (!ctx) {
      return 0;
    }
    return this.kickPreload(ctx);
  }

  setListenerPose(x: number, y: number, z: number, yaw: number): void {
    if (Number.isFinite(x)) {
      this.listenerX = x;
    }
    if (Number.isFinite(y)) {
      this.listenerY = y;
    }
    if (Number.isFinite(z)) {
      this.listenerZ = z;
    }
    if (Number.isFinite(yaw)) {
      this.listenerYaw = yaw;
    }
  }

  setLevel(levelId: LevelId): void {
    this.setMusicState(
      this.musicActive,
      this.brawlActive,
      this.berserkActive,
      levelIdToMusicTheme(levelId),
    );
  }

  setPhase(brawlActive: boolean): void {
    this.setMusicState(this.musicActive, brawlActive, this.berserkActive, this.musicTheme);
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) {
      return;
    }
    this.paused = paused;
    this.ambientSynced = false;
    this.applyPausedLowpass(paused);
    this.syncAmbient();
  }

  setMusicState(
    active: boolean,
    brawlActive: boolean,
    berserkActive = this.berserkActive,
    theme: LevelMusicTheme = this.musicTheme,
    paused = this.paused,
  ): void {
    const pausedChanged = this.paused !== paused;
    const stateUnchanged =
      this.musicActive === active &&
      this.brawlActive === brawlActive &&
      this.berserkActive === berserkActive &&
      this.musicTheme === theme &&
      !pausedChanged;
    if (stateUnchanged && this.ambientSynced) {
      return;
    }
    this.musicActive = active;
    this.brawlActive = brawlActive;
    this.berserkActive = berserkActive;
    this.musicTheme = theme;
    if (pausedChanged) {
      this.paused = paused;
      this.applyPausedLowpass(paused);
    }
    this.swapScenarioTheme(theme);
    this.ambientSynced = false;
    this.syncAmbient();
  }

  syncAmbient(): void {
    if (this.disposed) {
      return;
    }

    const shouldPlay = this.musicActive && !this.paused && !this.muted && !this.pageHidden;
    if (!shouldPlay) {
      this.clearMusicDuckTimer();
      this.scenarioBank.setMusicTrack(null, 0.35);
      if (this.activeAmbienceClipId) {
        this.scenarioBank.syncLoop(this.activeAmbienceClipId, {
          active: false,
          gain: 0,
          fadeSec: 0.25,
          bus: "ambience",
        });
        this.activeAmbienceClipId = null;
      }
      this.sfxBank.syncLoop("loop-berserk-rumble", {
        active: false,
        gain: 0,
        fadeSec: 0.18,
        bus: "sfx",
      });
      this.ambientSynced = true;
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) {
      this.ambientSynced = false;
      return;
    }
    void this.kickPreload(ctx);
    if (ctx.state !== "running") {
      this.ambientSynced = false;
      return;
    }

    const musicTrackId = getMusicTrackId(this.musicTheme, this.brawlActive);
    const targetMusicGain = this.brawlActive ? MUSIC_GAIN_BRAWL : MUSIC_GAIN_CALM;
    if (this.lastMusicBusGain !== targetMusicGain) {
      this.clearMusicDuckTimer();
      this.lastMusicBusGain = targetMusicGain;
      this.scenarioBank.setBusVolumes({ music: targetMusicGain });
    }
    const musicStarted = this.scenarioBank.setMusicTrack(
      musicTrackId,
      this.brawlActive ? 0.55 : 0.9,
    );

    const ambienceId = getAmbienceClipId(this.musicTheme, this.brawlActive);
    if (this.activeAmbienceClipId && this.activeAmbienceClipId !== ambienceId) {
      this.scenarioBank.syncLoop(this.activeAmbienceClipId, {
        active: false,
        gain: 0,
        fadeSec: 0.45,
        bus: "ambience",
      });
    }
    const ambGain = this.brawlActive ? 0.52 : 0.42;
    const ambienceStarted = this.scenarioBank.syncLoop(ambienceId, {
      active: true,
      gain: ambGain,
      fadeSec: 0.5,
      bus: "ambience",
    });
    if (ambienceStarted) {
      this.activeAmbienceClipId = ambienceId;
    }

    const berserkSynced = this.sfxBank.syncLoop("loop-berserk-rumble", {
      active: this.berserkActive,
      gain: this.berserkActive ? 0.62 : 0,
      fadeSec: 0.18,
      bus: "sfx",
    });

    this.ambientSynced = musicStarted && ambienceStarted && (!this.berserkActive || berserkSynced);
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
        this.playBossEntered(event.x, event.y, event.z);
        break;
      case "bossPhaseChange":
        this.playBossEntered(event.x, event.y, event.z);
        break;
      case "swing":
        this.playSwing(event.weaponId, event.heavy, event.comboStep);
        break;
      case "kick":
        this.playKick(event.x, event.y, event.z, event.isKoKick);
        break;
      case "hit":
        this.playHit({
          weaponId: event.weaponId,
          sharp: event.sharp,
          heavy: event.heavy,
          ko: event.ko,
          headshot: event.headshot,
          byPlayer: event.byPlayer,
          x: event.x,
          y: event.y,
          z: event.z,
        });
        break;
      case "dismember":
        this.playDismember(event.x, event.y, event.z);
        break;
      case "gunshot":
        this.playGunshot(event.weaponId, event.x, event.y, event.z, event.byPlayer);
        break;
      case "gunEmptyClick":
        this.playGunEmptyClick();
        break;
      case "worldImpact":
        this.playWorldImpact(event.material, event.x, event.y, event.z);
        break;
      case "propBreak":
        this.playPropBreak(event.material, event.x, event.y, event.z);
        break;
      case "parry":
        this.playParry(event.x, event.y, event.z);
        break;
      case "guardBreak":
        this.playGuardBreak(event.x, event.y, event.z);
        break;
      case "playerHurt":
        this.playPlayerHurt(event.blocked, event.fromX, event.fromZ);
        break;
      case "weaponPickup":
        this.playWeaponPickup(event.fromMooseHead);
        break;
      case "weaponThrow":
        this.playWeaponThrow(event.weaponId, event.x, event.y, event.z);
        break;
      case "weaponBreak":
        this.playWeaponBreak(event.material, event.x, event.y, event.z);
        break;
      case "enemyKo":
        this.playEnemyKo(
          event.archetype === "boss",
          event.x,
          event.y,
          event.z,
          event.decapitated === true,
        );
        break;
      case "shockwave":
        this.playShockwave(event.x, event.y, event.z);
        break;
      case "berserkStart":
        this.playBerserkStart();
        break;
      case "berserkEnd":
        this.playBerserkEnd();
        break;
      case "smiteAimStart":
        this.playSmiteAimStart();
        break;
      case "smiteStrike":
        this.playSmite(event.x, event.y, event.z);
        break;
      case "footstep":
        this.playFootstep(event.landing);
        break;
      case "victory":
        this.playVictory();
        break;
      case "defeat":
        this.playDefeat();
        break;
      case "uiMove":
        this.playUi("focus");
        break;
      case "uiConfirm":
        this.playUi("confirm");
        break;
      case "uiBack":
        this.playUi("cancel");
        break;
      case "bloodBurst":
      case "bloodSplatter":
        break;
    }
  }

  // ==========================================================================
  // Spatial Combat, Firearm, Material, Vocal, Power & UI Playback
  // ==========================================================================

  playUi(kind: BarUiSoundKind): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const clipId = kind === "focus" ? "ui-focus" : kind === "confirm" ? "ui-confirm" : "ui-cancel";
    const played = this.sfxBank.playClip(clipId, {
      gain: kind === "focus" ? 0.72 : 0.85,
      cooldownSec: kind === "focus" ? 0.04 : 0.02,
      rateJitter: 0.03,
    });
    if (!played) {
      this.playFallbackPulse(
        ctx,
        kind === "confirm" ? 420 : kind === "cancel" ? 260 : 340,
        0.055,
        0.08,
      );
    }
  }

  playUiMove(): void {
    this.playUi("focus");
  }

  playUiConfirm(): void {
    this.playUi("confirm");
  }

  playUiBack(): void {
    this.playUi("cancel");
  }

  playSwing(weaponId: WeaponId, heavy: boolean, comboStep = 0): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const group = isSharpWeapon(weaponId)
      ? "swing-sharp"
      : heavy || isHeavyWeapon(weaponId)
        ? "swing-heavy"
        : "swing-light";
    const rate = 1 + (comboStep % 3) * 0.04;
    const played = this.sfxBank.playGroup(group, {
      gain: heavy ? 0.88 : 0.72,
      rate,
      rateJitter: 0.07,
      sendToReverb: 0.06,
      cooldownSec: 0.05,
    });
    if (!played) {
      this.playFallbackPulse(ctx, heavy ? 190 : 310, 0.08, 0.07);
    }
  }

  playHit(opts: HitSoundOptions): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const spatial = this.computeSpatial(opts.x, opts.y, opts.z, opts.byPlayer);
    const scale = opts.byPlayer ? spatial.gain : spatial.gain * 0.72;
    const heavyMult = opts.heavy || opts.ko || opts.headshot ? 1.12 : 0.96;
    const pan = spatial.pan;

    let played: boolean;
    if (isGlassWeapon(opts.weaponId)) {
      played = this.sfxBank.playGroup("glass-shatter", {
        gain: 0.78 * scale,
        pan,
        rateJitter: 0.08,
        sendToReverb: 0.16,
        cooldownSec: 0.06,
      });
      if (opts.weaponId === "broken-bottle") {
        this.sfxBank.playGroup("blade-slice", {
          gain: 0.72 * scale,
          pan,
          rateJitter: 0.07,
          sendToReverb: 0.12,
        });
      }
    } else if (opts.sharp || isSharpWeapon(opts.weaponId)) {
      played = this.sfxBank.playGroup("blade-slice", {
        gain: 0.95 * scale * heavyMult,
        pan,
        rateJitter: 0.07,
        sendToReverb: 0.13,
        cooldownSec: 0.05,
      });
    } else if (isIronWeapon(opts.weaponId)) {
      played = this.sfxBank.playGroup("iron-crunch", {
        gain: 0.98 * scale * heavyMult,
        pan,
        rateJitter: 0.06,
        sendToReverb: 0.16,
        cooldownSec: 0.06,
      });
    } else if (isMetalWeapon(opts.weaponId)) {
      played = this.sfxBank.playGroup("metal-clang", {
        gain: 0.92 * scale * heavyMult,
        pan,
        rateJitter: 0.06,
        sendToReverb: 0.18,
        cooldownSec: 0.06,
      });
    } else if (isWoodWeapon(opts.weaponId)) {
      played = this.sfxBank.playGroup("wood-crack", {
        gain: 0.92 * scale * heavyMult,
        pan,
        rateJitter: 0.07,
        sendToReverb: 0.14,
        cooldownSec: 0.05,
      });
      if (opts.heavy || opts.ko) {
        this.sfxBank.playGroup("punch-heavy", {
          gain: 0.65 * scale,
          pan,
          rateJitter: 0.06,
          sendToReverb: 0.12,
        });
      }
    } else {
      const group = opts.heavy || opts.ko || opts.headshot ? "punch-heavy" : "punch-flesh";
      played = this.sfxBank.playGroup(group, {
        gain: 0.96 * scale * heavyMult,
        pan,
        rateJitter: 0.07,
        sendToReverb: 0.14,
        cooldownSec: 0.05,
      });
    }

    if (opts.headshot || opts.ko || (opts.sharp && opts.heavy)) {
      this.sfxBank.playGroup("gore-splat", {
        gain: 0.78 * scale,
        pan,
        rateJitter: 0.09,
        sendToReverb: 0.12,
        cooldownSec: 0.08,
      });
    }

    if (!opts.ko) {
      this.sfxBank.playGroup("grunt-hit", {
        gain: 0.74 * scale,
        pan,
        rateJitter: 0.1,
        sendToReverb: 0.12,
        cooldownSec: 0.26,
        maxConcurrent: 2,
      });
    }

    if (!played) {
      this.playFallbackPulse(ctx, opts.heavy ? 115 : 165, 0.11, 0.16 * scale);
    }
  }

  playKick(x?: number, y?: number, z?: number, isKoKick = false): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const spatial = this.computeSpatial(x, y, z, true);
    const played = this.sfxBank.playGroup("front-kick", {
      gain: (isKoKick ? 1.08 : 0.92) * spatial.gain,
      pan: spatial.pan,
      rateJitter: 0.06,
      sendToReverb: 0.14,
      cooldownSec: 0.08,
    });
    if (!played) {
      this.playFallbackPulse(ctx, 110, 0.14, 0.18);
    }
  }

  playParry(x?: number, y?: number, z?: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const spatial = this.computeSpatial(x, y, z, true);
    const played = this.sfxBank.playGroup("parry-clang", {
      gain: 1.0 * spatial.gain,
      pan: spatial.pan,
      rateJitter: 0.05,
      sendToReverb: 0.22,
      cooldownSec: 0.08,
    });
    if (!played) {
      this.playFallbackPulse(ctx, 1180, 0.14, 0.12);
    }
  }

  playGuardBreak(x?: number, y?: number, z?: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const spatial = this.computeSpatial(x, y, z, false);
    const played = this.sfxBank.playGroup("iron-crunch", {
      gain: 0.95 * spatial.gain,
      pan: spatial.pan,
      rateJitter: 0.06,
      sendToReverb: 0.18,
    });
    this.sfxBank.playGroup("block-thud", {
      gain: 0.8 * spatial.gain,
      pan: spatial.pan,
      rateJitter: 0.06,
    });
    if (!played) {
      this.playFallbackPulse(ctx, 130, 0.16, 0.16 * spatial.gain);
    }
  }

  playPlayerHurt(blocked: boolean, fromX?: number, fromZ?: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const spatial = this.computeSpatial(fromX, this.listenerY, fromZ, false);
    const played = blocked
      ? this.sfxBank.playGroup("block-thud", {
          gain: 0.9,
          pan: spatial.pan * 0.5,
          rateJitter: 0.07,
          sendToReverb: 0.1,
          cooldownSec: 0.06,
        })
      : this.sfxBank.playGroup("punch-heavy", {
          gain: 0.92,
          pan: spatial.pan * 0.5,
          rateJitter: 0.07,
          sendToReverb: 0.12,
          cooldownSec: 0.08,
        });
    if (!played) {
      this.playFallbackPulse(ctx, blocked ? 210 : 98, 0.12, 0.16);
    }
  }

  playGunshot(
    weaponId: "shotgun" | "pistol",
    x?: number,
    y?: number,
    z?: number,
    byPlayer = true,
  ): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const spatial = this.computeSpatial(x, y, z, byPlayer);
    const group = weaponId === "shotgun" ? "shotgun-blast" : "pistol-shot";
    const played = this.sfxBank.playGroup(group, {
      gain: (weaponId === "shotgun" ? 1.05 : 0.94) * spatial.gain,
      pan: spatial.pan,
      rateJitter: 0.04,
      sendToReverb: 0.08,
      cooldownSec: 0.05,
    });
    this.sfxBank.playGroup("shell-clatter", {
      gain: 0.52 * spatial.gain,
      pan: clamp(spatial.pan + 0.2, -0.85, 0.85),
      rateJitter: 0.09,
      cooldownSec: 0.12,
    });
    if (!played) {
      this.playFallbackPulse(ctx, weaponId === "shotgun" ? 85 : 145, 0.15, 0.2 * spatial.gain);
    }
  }

  playGunEmptyClick(): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const played = this.sfxBank.playClip("gun-empty-click", {
      gain: 0.88,
      rateJitter: 0.04,
      cooldownSec: 0.06,
    });
    if (!played) {
      this.playFallbackPulse(ctx, 640, 0.05, 0.08);
    }
  }

  playWorldImpact(material: BreakMaterial, x?: number, y?: number, z?: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const spatial = this.computeSpatial(x, y, z, false);
    const group =
      material === "glass"
        ? "glass-shatter"
        : material === "metal"
          ? "metal-clang"
          : material === "wood"
            ? "wood-crack"
            : "block-thud";
    const played = this.sfxBank.playGroup(group, {
      gain: 0.82 * spatial.gain,
      pan: spatial.pan,
      rateJitter: 0.08,
      sendToReverb: 0.16,
      cooldownSec: 0.06,
    });
    if (!played) {
      this.playFallbackPulse(ctx, 180, 0.1, 0.1 * spatial.gain);
    }
  }

  playPropBreak(
    material: Exclude<BreakMaterial, "none">,
    x?: number,
    y?: number,
    z?: number,
  ): void {
    this.playWeaponBreak(material, x, y, z);
  }

  playWeaponPickup(fromMooseHead: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const played = fromMooseHead
      ? this.sfxBank.playClip("machete-draw", {
          gain: 0.96,
          sendToReverb: 0.18,
        })
      : this.sfxBank.playClip("weapon-pickup", {
          gain: 0.84,
          rateJitter: 0.07,
        });
    if (!played) {
      this.playFallbackPulse(ctx, fromMooseHead ? 540 : 320, 0.08, 0.1);
    }
  }

  playWeaponThrow(_weaponId: WeaponId, x?: number, y?: number, z?: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const spatial = this.computeSpatial(x, y, z, true);
    const played = this.sfxBank.playClip("weapon-throw", {
      gain: 0.86 * spatial.gain,
      pan: spatial.pan,
      rateJitter: 0.08,
      sendToReverb: 0.06,
    });
    if (!played) {
      this.playFallbackPulse(ctx, 260, 0.1, 0.1);
    }
  }

  playWeaponBreak(material: BreakMaterial, x?: number, y?: number, z?: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const spatial = this.computeSpatial(x, y, z, false);
    const group =
      material === "glass"
        ? "glass-shatter"
        : material === "metal"
          ? "metal-clang"
          : "wood-splinter";
    const played = this.sfxBank.playGroup(group, {
      gain: 0.96 * spatial.gain,
      pan: spatial.pan,
      rateJitter: 0.08,
      sendToReverb: 0.18,
      cooldownSec: 0.06,
    });
    if (!played) {
      this.playFallbackPulse(ctx, material === "glass" ? 720 : 190, 0.14, 0.14 * spatial.gain);
    }
  }

  playDismember(x?: number, y?: number, z?: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const spatial = this.computeSpatial(x, y, z, false);
    const played = this.sfxBank.playGroup("dismember-rip", {
      gain: 1.0 * spatial.gain,
      pan: spatial.pan,
      rateJitter: 0.07,
      sendToReverb: 0.15,
      cooldownSec: 0.08,
    });
    this.sfxBank.playGroup("gore-splat", {
      gain: 0.82 * spatial.gain,
      pan: spatial.pan,
      rateJitter: 0.09,
      sendToReverb: 0.12,
      cooldownSec: 0.08,
    });
    if (!played) {
      this.playFallbackPulse(ctx, 135, 0.15, 0.16 * spatial.gain);
    }
  }

  playEnemyKo(isBoss: boolean, x?: number, y?: number, z?: number, decapitated = false): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const spatial = this.computeSpatial(x, y, z, false);
    const played = this.sfxBank.playGroup("ko-groan", {
      gain: (isBoss ? 1.0 : 0.84) * spatial.gain,
      pan: spatial.pan,
      rateJitter: 0.08,
      sendToReverb: 0.14,
      cooldownSec: 0.35,
      maxConcurrent: 2,
    });
    this.sfxBank.playGroup("body-fall", {
      gain: 0.88 * spatial.gain,
      pan: spatial.pan,
      rateJitter: 0.08,
      sendToReverb: 0.14,
      cooldownSec: 0.2,
    });
    if (decapitated) {
      this.sfxBank.playGroup("dismember-rip", {
        gain: 0.92 * spatial.gain,
        pan: spatial.pan,
        rateJitter: 0.07,
        sendToReverb: 0.15,
      });
    }
    if (isBoss) {
      const bossPlayed = this.sfxBank.playClip("boss-roar", {
        gain: 0.9 * spatial.gain,
        pan: spatial.pan,
        sendToReverb: 0.2,
      });
      if (bossPlayed) {
        this.duckScenarioMusic(0.3, 0.55);
      }
    }
    if (!played) {
      this.playFallbackPulse(ctx, isBoss ? 82 : 120, 0.18, 0.16 * spatial.gain);
    }
  }

  playShockwave(x?: number, y?: number, z?: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const spatial = this.computeSpatial(x, y, z, true);
    const played = this.sfxBank.playClip("power-shockwave", {
      gain: 1.05 * spatial.gain,
      pan: spatial.pan,
      sendToReverb: 0.22,
    });
    if (played) {
      this.duckScenarioMusic(0.4, 0.5);
    } else {
      this.playFallbackPulse(ctx, 72, 0.24, 0.22);
    }
  }

  playBerserkStart(): void {
    this.berserkActive = true;
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const played = this.sfxBank.playClip("power-berserk-start", {
      gain: 1.02,
      sendToReverb: 0.18,
    });
    this.syncAmbient();
    if (played) {
      this.duckScenarioMusic(0.35, 0.5);
    } else {
      this.playFallbackPulse(ctx, 90, 0.22, 0.18);
    }
  }

  playBerserkEnd(): void {
    this.berserkActive = false;
    this.syncAmbient();
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const played = this.sfxBank.playClip("power-berserk-end", {
      gain: 0.88,
      sendToReverb: 0.14,
    });
    if (!played) {
      this.playFallbackPulse(ctx, 160, 0.16, 0.1);
    }
  }

  playSmiteAimStart(): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const played = this.sfxBank.playClip("power-smite-aim", {
      gain: 0.86,
      rateJitter: 0.04,
      sendToReverb: 0.18,
      cooldownSec: 0.18,
    });
    if (!played) {
      this.playFallbackPulse(ctx, 480, 0.12, 0.08);
    }
  }

  playSmite(x?: number, y?: number, z?: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const spatial = this.computeSpatial(x, y, z, true);
    const played = this.sfxBank.playClip("power-smite", {
      gain: 1.08 * spatial.gain,
      pan: spatial.pan,
      sendToReverb: 0.25,
    });
    if (played) {
      this.duckScenarioMusic(0.45, 0.6);
    } else {
      this.playFallbackPulse(ctx, 95, 0.28, 0.22);
    }
  }

  playFootstep(landing: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    if (landing) {
      const played = this.sfxBank.playClip("footstep-land", {
        gain: 0.72,
        rateJitter: 0.06,
        sendToReverb: 0.12,
        cooldownSec: 0.12,
      });
      if (!played) {
        this.playFallbackPulse(ctx, 115, 0.07, 0.08);
      }
      return;
    }
    this.sfxBank.playGroup("footstep-boot", {
      gain: 0.44,
      rateJitter: 0.09,
      sendToReverb: 0.08,
      cooldownSec: 0.22,
    });
  }

  playBrawlStarted(theme: LevelMusicTheme = this.musicTheme): void {
    this.swapScenarioTheme(theme);
    this.musicTheme = theme;
    this.brawlActive = true;
    const ctx = this.getRunningContext();
    let ignitePlayed = false;
    if (ctx) {
      const igniteId = getBrawlIgniteClipId(theme);
      ignitePlayed = this.sfxBank.playClip(igniteId, {
        gain: 1.0,
        sendToReverb: 0.18,
      });
      this.sfxBank.playGroup("brawler-shout", {
        gain: 0.8,
        rateJitter: 0.08,
        sendToReverb: 0.15,
        cooldownSec: 0.85,
        maxConcurrent: 1,
      });
      if (!ignitePlayed) {
        this.playFallbackPulse(ctx, 150, 0.2, 0.18);
      }
    }
    if (this.musicActive) {
      this.syncAmbient();
      if (ignitePlayed) {
        this.duckScenarioMusic(0.4, 0.55);
      }
    }
  }

  playBossEntered(x?: number, y?: number, z?: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const spatial = this.computeSpatial(x, y, z, false);
    const played = this.sfxBank.playClip("boss-roar", {
      gain: 1.02 * Math.max(0.55, spatial.gain),
      pan: spatial.pan,
      sendToReverb: 0.2,
    });
    if (played) {
      this.duckScenarioMusic(0.35, 0.55);
    } else {
      this.playFallbackPulse(ctx, 88, 0.26, 0.18);
    }
  }

  playVictory(): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const played = this.sfxBank.playClip("victory-stinger", {
      gain: 0.96,
      sendToReverb: 0.2,
    });
    if (played) {
      this.duckScenarioMusic(0.45, 0.65);
    } else {
      this.playFallbackPulse(ctx, 330, 0.22, 0.14);
    }
  }

  playDefeat(): void {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    const played = this.sfxBank.playClip("defeat-stinger", {
      gain: 0.96,
      sendToReverb: 0.22,
    });
    if (played) {
      this.duckScenarioMusic(0.5, 0.65);
    } else {
      this.playFallbackPulse(ctx, 96, 0.26, 0.16);
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.musicActive = false;
    this.berserkActive = false;
    this.activeAmbienceClipId = null;
    this.ambientSynced = false;
    this.lastMusicBusGain = null;
    this.fallbackGainDirty = false;
    this.clearMusicDuckTimer();
    this.unsubscribeVisibility();

    this.sfxBank.detachContext();
    this.sfxBank.dispose();
    this.scenarioBank.detachContext();
    this.scenarioBank.dispose();

    if (this.fallbackMaster) {
      try {
        this.fallbackMaster.disconnect();
      } catch {
        // Ignore already disconnected node
      }
      this.fallbackMaster = null;
    }

    if (this.ownedContext && this.ctx) {
      const ctxToClose = this.ctx;
      this.ctx = null;
      this.ownedContext = false;
      if (typeof ctxToClose.close === "function") {
        void ctxToClose.close().catch(() => {});
      }
    } else {
      this.ctx = null;
    }
  }

  // ==========================================================================
  // Internal Spatial Math, Scenario-Scoped Preload & Clean Fallback Helpers
  // ==========================================================================

  private createScenarioBank(theme: LevelMusicTheme): SoundBank {
    return new SoundBank(SCENARIO_AUDIO_ASSETS[theme], {
      loader: this.loader,
      masterGain: MASTER_GAIN_DEFAULT,
      sfxGain: 0,
      ambienceGain: AMBIENCE_GAIN_DEFAULT,
      musicGain: MUSIC_GAIN_CALM,
      reverbWet: 0,
      enableCompressor: true,
    });
  }

  private applyPausedLowpass(paused: boolean): void {
    const hz = paused ? 1600 : 20000;
    this.sfxBank.setMasterLowpassHz(hz, 0.14);
    this.scenarioBank.setMasterLowpassHz(hz, 0.14);
  }

  private swapScenarioTheme(nextTheme: LevelMusicTheme): void {
    if (this.scenarioTheme === nextTheme) {
      return;
    }
    this.scenarioTheme = nextTheme;
    this.activeAmbienceClipId = null;
    this.lastMusicBusGain = null;
    this.clearMusicDuckTimer();

    this.scenarioBank.detachContext();
    this.scenarioBank.dispose();

    const nextBank = this.createScenarioBank(nextTheme);
    this.scenarioBank = nextBank;
    this.scenarioPreloadStarted = false;
    this.scenarioPreloadPromise = null;

    if (this.ctx && !this.disposed) {
      nextBank.attachContext(this.ctx);
      nextBank.setSuspended(this.muted || this.pageHidden);
      nextBank.setMasterLowpassHz(this.paused ? 1600 : 20000, 0.01);
      if (this.sfxPreloadStarted) {
        void this.kickScenarioPreload(this.ctx);
      }
    }
  }

  private clearMusicDuckTimer(): void {
    if (this.musicDuckTimer !== null) {
      clearTimeout(this.musicDuckTimer);
      this.musicDuckTimer = null;
    }
  }

  private duckScenarioMusic(duckAmount: number, releaseSec = 0.45): void {
    if (
      this.disposed ||
      this.muted ||
      this.pageHidden ||
      this.paused ||
      !this.musicActive ||
      !this.ctx ||
      this.ctx.state !== "running"
    ) {
      return;
    }
    const baseGain = this.brawlActive ? MUSIC_GAIN_BRAWL : MUSIC_GAIN_CALM;
    const duckLevel = baseGain * Math.max(0.15, 1 - clamp(duckAmount, 0, 0.85));
    this.lastMusicBusGain = duckLevel;
    this.scenarioBank.setBusVolumes({ music: duckLevel });
    this.clearMusicDuckTimer();
    const delayMs = Math.round(clamp(releaseSec, 0.18, 0.65) * 1000);
    this.musicDuckTimer = setTimeout(() => {
      this.musicDuckTimer = null;
      if (this.disposed || !this.ctx || this.ctx.state !== "running") {
        return;
      }
      const restoreGain = this.brawlActive ? MUSIC_GAIN_BRAWL : MUSIC_GAIN_CALM;
      this.lastMusicBusGain = restoreGain;
      this.scenarioBank.setBusVolumes({ music: restoreGain });
    }, delayMs);
  }

  private computeSpatial(
    x: number | undefined,
    y: number | undefined,
    z: number | undefined,
    centeredBias: boolean,
  ): SpatialMix {
    if (x === undefined || z === undefined || !Number.isFinite(x) || !Number.isFinite(z)) {
      this.spatialScratch.pan = 0;
      this.spatialScratch.gain = 1.0;
      return this.spatialScratch;
    }
    const dx = x - this.listenerX;
    const dy = (y !== undefined && Number.isFinite(y) ? y : this.listenerY) - this.listenerY;
    const dz = z - this.listenerZ;
    const dist = Math.hypot(dx, dy, dz);

    // Babylon +Z forward, +X right at yaw = 0 -> right = (cos(yaw), -sin(yaw))
    const rightX = Math.cos(this.listenerYaw);
    const rightZ = -Math.sin(this.listenerYaw);
    const rawPan = (dx * rightX + dz * rightZ) / Math.max(1.2, dist);
    const pan = clamp(rawPan, -0.85, 0.85);
    const distanceGain = centeredBias ? 1.0 : clamp(1 / (1 + dist * 0.12), 0.22, 1.0);
    this.spatialScratch.pan = centeredBias && dist < 1.2 ? pan * 0.35 : pan;
    this.spatialScratch.gain = distanceGain;
    return this.spatialScratch;
  }

  private ensureContext(): AudioContext | null {
    if (this.disposed) {
      return null;
    }
    if (!this.ctx) {
      const acquired = acquireAudioContext(this.getSharedContext);
      if (!acquired) {
        return null;
      }
      this.ctx = acquired.context;
      this.ownedContext = acquired.owned;
      this.lastMusicBusGain = null;
      const suspended = this.muted || this.pageHidden;
      const lowpassHz = this.paused ? 1600 : 20000;
      this.sfxBank.attachContext(this.ctx);
      this.sfxBank.setSuspended(suspended);
      this.sfxBank.setMasterLowpassHz(lowpassHz, 0.01);
      this.scenarioBank.attachContext(this.ctx);
      this.scenarioBank.setSuspended(suspended);
      this.scenarioBank.setMasterLowpassHz(lowpassHz, 0.01);
    }
    return this.ctx;
  }

  private kickSfxPreload(ctx: AudioContext): Promise<number> {
    if (this.sfxPreloadStarted && this.sfxPreloadPromise) {
      return this.sfxPreloadPromise;
    }
    this.sfxPreloadStarted = true;
    const promise = this.sfxBank.preload(ctx, {
      priorityIds: SHARED_PRIORITY_CLIP_IDS,
      onClipLoaded: (_loaded, _total, clipId) => {
        if (this.disposed || !this.musicActive || this.paused || this.muted || this.pageHidden) {
          return;
        }
        if (this.berserkActive && clipId === "loop-berserk-rumble") {
          this.syncAmbient();
        }
      },
    });
    this.sfxPreloadPromise = promise;
    void promise.catch(() => {});
    return promise;
  }

  private kickScenarioPreload(ctx: AudioContext): Promise<number> {
    if (this.scenarioPreloadStarted && this.scenarioPreloadPromise) {
      return this.scenarioPreloadPromise;
    }
    this.scenarioPreloadStarted = true;
    const activeBank = this.scenarioBank;
    const priorityIds = [
      getMusicTrackId(this.scenarioTheme, this.brawlActive),
      getAmbienceClipId(this.scenarioTheme, this.brawlActive),
    ];
    const promise = activeBank.preload(ctx, {
      priorityIds,
      onClipLoaded: (_loaded, _total, clipId) => {
        if (
          this.disposed ||
          activeBank !== this.scenarioBank ||
          !this.musicActive ||
          this.paused ||
          this.muted ||
          this.pageHidden
        ) {
          return;
        }
        const desiredMusic = getMusicTrackId(this.musicTheme, this.brawlActive);
        const desiredAmbience = getAmbienceClipId(this.musicTheme, this.brawlActive);
        if (clipId === desiredMusic || clipId === desiredAmbience) {
          this.syncAmbient();
        }
      },
    });
    this.scenarioPreloadPromise = promise;
    void promise.catch(() => {});
    return promise;
  }

  private kickPreload(ctx: AudioContext): Promise<number> {
    const sfxPromise = this.kickSfxPreload(ctx);
    const scenarioPromise = this.kickScenarioPreload(ctx);
    return Promise.all([sfxPromise, scenarioPromise]).then(([sfxCount, scenarioCount]) =>
      this.disposed ? 0 : sfxCount + scenarioCount,
    );
  }

  private getRunningContext(): AudioContext | null {
    if (this.muted || this.pageHidden || this.disposed) {
      return null;
    }
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== "running") {
      return null;
    }
    if (this.fallbackGainDirty) {
      this.syncFallbackMasterGain();
    }
    void this.kickPreload(ctx);
    return ctx;
  }

  private ensureFallbackMaster(ctx: AudioContext): GainNode | null {
    if (this.fallbackMaster) {
      return this.fallbackMaster;
    }
    if (typeof ctx.createGain !== "function") {
      return null;
    }
    const gain = ctx.createGain();
    const level = this.muted || this.pageHidden ? 0 : 0.45;
    if (typeof gain.gain.setValueAtTime === "function") {
      gain.gain.setValueAtTime(level, ctx.currentTime);
    } else {
      gain.gain.value = level;
    }
    gain.connect(ctx.destination);
    this.fallbackMaster = gain;
    this.fallbackGainDirty = false;
    return gain;
  }

  private syncFallbackMasterGain(): void {
    const ctx = this.ctx;
    const gain = this.fallbackMaster;
    if (!ctx || !gain) {
      return;
    }
    if (ctx.state !== "running") {
      this.fallbackGainDirty = true;
      return;
    }
    this.fallbackGainDirty = false;
    const now = ctx.currentTime;
    const target = this.muted || this.pageHidden ? 0 : 0.45;
    if (typeof gain.gain.cancelScheduledValues === "function") {
      gain.gain.cancelScheduledValues(now);
    }
    const current = Number.isFinite(gain.gain.value) ? gain.gain.value : target;
    if (typeof gain.gain.setValueAtTime === "function") {
      gain.gain.setValueAtTime(current, now);
    }
    if (typeof gain.gain.linearRampToValueAtTime === "function") {
      gain.gain.linearRampToValueAtTime(target, now + 0.04);
    } else {
      gain.gain.value = target;
    }
  }

  /**
   * Minimal clean sine/triangle fallback strictly for headless Vitest or the
   * brief sub-second window before priority MP3 clips finish decoding.
   * Never uses harsh `sawtooth` or `square` waveforms.
   */
  private playFallbackPulse(
    ctx: AudioContext,
    startHz: number,
    durationSec: number,
    peakGain: number,
  ): void {
    const master = this.ensureFallbackMaster(ctx);
    if (!master || typeof ctx.createOscillator !== "function") {
      return;
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = startHz >= 380 ? "triangle" : "sine";
    osc.frequency.setValueAtTime(Math.max(40, startHz), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(36, startHz * 0.45), now + durationSec);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(clamp(peakGain, 0.001, 0.35), now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(master);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + durationSec + 0.015);
  }
}
