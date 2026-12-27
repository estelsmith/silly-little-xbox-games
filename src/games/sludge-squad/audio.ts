import {
  acquireAudioContext,
  disconnectOnEnded,
  subscribeVisibilityChange,
} from "../../shared/audio.ts";
import {
  type AudioBufferDecoder,
  SoundBank,
  type SyncLoopOptions,
} from "../../shared/soundAssets.ts";
import { AUDIO_ASSET_LIST } from "./assets/audio.generated.ts";
import type {
  CommandoClassId,
  EnemyKind,
  FootstepSurface,
  FortificationKind,
  SimEvent,
  WeaponId,
} from "./types.ts";

export type MusicIntensityState = "silent" | "hub" | "explore" | "horde" | "boss";

export interface ContinuousAudioState {
  readonly music: MusicIntensityState;
  readonly engineActive: boolean;
  readonly engineSpeedNorm: number;
  readonly engineInMud: boolean;
  readonly engineRevBoost?: number;
  readonly rainActive?: boolean;
  readonly rainDampened?: boolean;
  readonly lowHpActive?: boolean;
  readonly lowHpIntensity?: number;
  readonly listenerX?: number;
  readonly listenerZ?: number;
  readonly listenerYaw?: number;
}

export interface AudioListenerPosition {
  readonly x: number;
  readonly z: number;
  readonly yaw?: number;
}

export interface SludgeSquadAudioOptions {
  readonly loader?: AudioBufferDecoder;
}

const MASTER_GAIN_LEVEL = 0.94;
const UI_MASTER_GAIN_LEVEL = 0.45;
const THUNDER_INTERVAL_MS = 22000;
const FLAMER_HOLD_MS = 190;
const RADIO_SQUELCH_OUT_DELAY_MS = 1800;
const ZOMBIE_VOCAL_COOLDOWN_SEC = 0.9;
const EXPLOSION_NEAR_DIST_M = 8;
const EXPLOSION_FAR_DIST_M = 58;
const EXPLOSION_MIN_ATTENUATION = 0.28;
const ENGINE_GAIN_EPSILON = 0.002;
const ENGINE_RATE_EPSILON = 0.002;
const ENGINE_LOWPASS_EPSILON = 2;

const V8_OFF_OPTS: SyncLoopOptions = { active: false, gain: 0, fadeSec: 0.12 };
const MUD_OFF_OPTS: SyncLoopOptions = { active: false, gain: 0, fadeSec: 0.14 };
const RAIN_OFF_OPTS: SyncLoopOptions = { active: false, gain: 0, fadeSec: 0.25 };
const HEARTBEAT_OFF_OPTS: SyncLoopOptions = { active: false, gain: 0, fadeSec: 0.2 };
const RAIN_ON_OPEN_OPTS: SyncLoopOptions = {
  active: true,
  gain: 0.46,
  lowpassHz: 9500,
  fadeSec: 0.3,
};
const RAIN_ON_DAMPENED_OPTS: SyncLoopOptions = {
  active: true,
  gain: 0.24,
  lowpassHz: 1450,
  fadeSec: 0.3,
};
const FLAMER_ON_OPTS: SyncLoopOptions = {
  active: true,
  gain: 0.85,
  playbackRate: 1.0,
  lowpassHz: 6200,
  fadeSec: 0.05,
};
const FLAMER_OFF_RELEASE_OPTS: SyncLoopOptions = { active: false, gain: 0, fadeSec: 0.14 };

const MUSIC_CLIP_BY_STATE: Readonly<Record<Exclude<MusicIntensityState, "silent">, string>> = {
  hub: "music-hub",
  explore: "music-explore",
  horde: "music-horde",
  boss: "music-boss",
};

const SKILL_CLIP_BY_CLASS: Readonly<Record<CommandoClassId, string>> = {
  strike: "skill-fireball",
  operator: "skill-drone",
  medic: "skill-heal-dome",
  defender: "skill-barricade",
};

const SKILL_RATE_BY_CLASS: Readonly<Record<CommandoClassId, number>> = {
  strike: 1.0,
  operator: 1.12,
  medic: 1.18,
  defender: 0.9,
};

const FORTIFICATION_RATE_BY_KIND: Readonly<Record<FortificationKind, number>> = {
  "barbed-wire": 1.08,
  "shock-coil": 1.0,
  "auto-turret": 0.92,
  "floodlight-generator": 1.14,
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.max(min, Math.min(max, value));
}

/**
 * Pure 3D stereo panning helper.
 * Forward = (sin(yaw), cos(yaw)); Right (+strafe) = (cos(yaw), -sin(yaw)).
 * Returns clamped stereo pan in [-0.85, +0.85] (0 when source is within 0.5m or non-finite).
 */
export function computeStereoPan(
  listenerX: number,
  listenerZ: number,
  listenerYaw: number,
  srcX: number,
  srcZ: number,
): number {
  if (
    !Number.isFinite(listenerX) ||
    !Number.isFinite(listenerZ) ||
    !Number.isFinite(listenerYaw) ||
    !Number.isFinite(srcX) ||
    !Number.isFinite(srcZ)
  ) {
    return 0;
  }
  const dx = srcX - listenerX;
  const dz = srcZ - listenerZ;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.5) {
    return 0;
  }
  const rightX = Math.cos(listenerYaw);
  const rightZ = -Math.sin(listenerYaw);
  const dot = (dx * rightX + dz * rightZ) / dist;
  return clamp(dot * 0.85, -0.85, 0.85);
}

/**
 * Sample-based Web Audio Engine for Sludge Squad.
 *
 * Uses the shared `SoundBank` runtime (`src/shared/soundAssets.ts`) to play 86 mastered MP3 clips
 * compiled from `assets-src/sludge-squad/audio.json`:
 * - Round-robin TangoFlux firearms, dedicated .50-cal HMG turret, metallic reload stages, foley
 *   (mud/concrete footsteps, weapon swap, sludge emergence), per-class skills, gore/impacts,
 *   crisp concussive frag grenade & heavy fuel-barrel explosions, V8 ignition/shutoff, vehicle horn
 *   & hull impacts, radio PTT squelches & callout alerts, Nuker fuse-shriek tells, horde roars,
 *   Carpenter horror stingers, medkit/revive/ping/shock-coil cues, undead & Goon vocals, boss
 *   artillery/slam/charge cues, and compiled UI & victory/defeat stingers
 * - Seamless stereo V8 engine, mud-churn, low-HP heartbeat, and Pacific Northwest rain loops + thunder claps
 * - 4-state ACE-Step 1.5 MLX 80s horror D-minor adaptive soundtrack with crossfading
 * - Built-in subtle convolution reverb, master dynamics compressor, 3D stereo panning, and music ducking
 *
 * Lifecycle guardrails:
 * - Reuses a shared unlocked AudioContext when provided (NEVER closes a shared context).
 * - Gates every one-shot SFX, loop update, music crossfade, and thunder timer tick on
 *   `ctx.state === "running"` and `!pageHidden && !disposed`.
 * - Detaches all SoundBank buses and UI gain nodes cleanly on `dispose()`.
 */
export class SludgeSquadAudio {
  private ctx: AudioContext | null = null;
  private ownedContext = false;
  private uiMasterGain: GainNode | null = null;

  private readonly soundBank: SoundBank;
  private readonly getSharedContext: (() => AudioContext | null) | undefined;
  private readonly unsubscribeVisibility: () => void;

  private preloadStarted = false;
  private resumePending = false;
  private pageHidden = typeof document !== "undefined" ? document.hidden : false;
  private muted = false;
  private disposed = false;

  private targetMusicState: MusicIntensityState = "silent";
  private appliedMusicState: MusicIntensityState = "silent";
  private rainWanted = false;
  private rainDampened = false;
  private rainExplicitlyControlled = false;
  private rainLoopAppliedActive = false;
  private rainLoopAppliedDampened = false;
  private thunderTimer: ReturnType<typeof setInterval> | null = null;

  private engineWanted = false;
  private engineLoopWasActive = false;
  private mudLoopWasActive = false;
  private engineSpeedNorm = 0;
  private engineInMud = false;
  private engineRevBoost = 0;
  private lastAppliedEngineGain = Number.NaN;
  private lastAppliedEngineRate = Number.NaN;
  private lastAppliedEngineCutoff = Number.NaN;
  private lastAppliedMudGain = Number.NaN;
  private lastAppliedMudRate = Number.NaN;
  private lastAppliedMudCutoff = Number.NaN;

  private readonly v8LoopScratch = {
    active: true,
    gain: 0,
    playbackRate: 1,
    lowpassHz: 1450,
    fadeSec: 0.1,
  };
  private readonly mudLoopScratch = {
    active: false,
    gain: 0,
    playbackRate: 0.85,
    lowpassHz: 1500,
    fadeSec: 0.12,
  };
  private readonly flamerOffScratch = {
    active: false,
    gain: 0,
    fadeSec: 0.05,
  };
  private readonly heartbeatLoopScratch = {
    active: true,
    gain: 0.72,
    playbackRate: 1,
    fadeSec: 0.18,
  };

  private flamerActive = false;
  private flamerStopTimer: ReturnType<typeof setTimeout> | null = null;
  private radioSquelchOutTimer: ReturnType<typeof setTimeout> | null = null;

  private heartbeatWanted = false;
  private heartbeatLoopWasActive = false;
  private heartbeatIntensity = 1;
  private lastAppliedHeartbeatGain = Number.NaN;
  private lastAppliedHeartbeatRate = Number.NaN;

  private lastZombieVocalTimeSec = -999;
  private hasListenerPos = false;
  private listenerX = 0;
  private listenerZ = 0;
  private listenerYaw = 0;

  constructor(getSharedContext?: () => AudioContext | null, options: SludgeSquadAudioOptions = {}) {
    this.getSharedContext = getSharedContext;
    this.soundBank = new SoundBank(AUDIO_ASSET_LIST, {
      loader: options.loader,
      masterGain: MASTER_GAIN_LEVEL,
      sfxGain: 1.0,
      musicGain: 0.4,
      reverbWet: 0.16,
      enableCompressor: true,
    });

    this.unsubscribeVisibility = subscribeVisibilityChange((hidden) => {
      this.pageHidden = hidden;
      this.applyMuteState();
      if (hidden) {
        this.stopThunderTimer();
        this.stopRadioSquelchTimer();
        this.stopFlamerLoop(0.05);
        this.stopHeartbeatLoopIfActive();
      } else {
        this.syncActiveContinuousLayers();
      }
    });
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyMuteState();
    if (muted) {
      this.stopThunderTimer();
      this.stopRadioSquelchTimer();
      this.stopFlamerLoop(0.05);
      this.stopHeartbeatLoopIfActive();
    } else if (!this.pageHidden) {
      this.syncActiveContinuousLayers();
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    if (ctx.state === "suspended") {
      this.requestContextResume(ctx);
      return;
    }
    if (ctx.state === "running") {
      this.ensureAudioGraphReady(ctx);
      this.applyMuteState();
      this.syncActiveContinuousLayers();
    }
  }

  /**
   * Crossfades between the 4 studio-mixed D-minor 80s horror darksynth tracks
   * (`hub` 94 BPM, `explore` 102 BPM, `horde` 111 BPM, `boss` 100 BPM) or fades to `"silent"`.
   */
  setMusicIntensity(state: MusicIntensityState): void {
    this.targetMusicState = state;

    if (!this.rainExplicitlyControlled) {
      this.rainWanted = state !== "silent";
      this.rainDampened = state === "hub";
    }

    if (state === "silent" || this.pageHidden || this.muted || this.disposed) {
      if (this.appliedMusicState !== "silent") {
        this.appliedMusicState = "silent";
        this.soundBank.setMusicTrack(null, 0.55);
      }
      this.stopFlamerLoop(0.08);
      this.stopRadioSquelchTimer();
      if (!this.rainWanted || this.pageHidden || this.muted || this.disposed) {
        this.syncRainLayer();
      }
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== "running") {
      return;
    }

    this.ensureAudioGraphReady(ctx);
    if (this.appliedMusicState !== state) {
      const clipId = MUSIC_CLIP_BY_STATE[state];
      const fadeSec = state === "horde" || state === "boss" ? 0.95 : 1.35;
      if (this.soundBank.setMusicTrack(clipId, fadeSec)) {
        this.appliedMusicState = state;
      }
    }
    this.syncRainLayer();
  }

  /**
   * Backwards-compatible wrapper mapping legacy `"calm"` intensity to `"explore"`.
   */
  setPlayingMusic(active: boolean, intensity: "calm" | MusicIntensityState): void {
    if (!active || intensity === "silent") {
      this.setMusicIntensity("silent");
      return;
    }
    const mapped: MusicIntensityState = intensity === "calm" ? "explore" : intensity;
    this.setMusicIntensity(mapped);
  }

  /**
   * Controls the continuous Pacific Northwest rain loop and periodic rolling thunder.
   */
  setRainAmbience(active: boolean, dampened = false): void {
    this.rainExplicitlyControlled = true;
    this.rainWanted = active;
    this.rainDampened = dampened;

    if (!active || this.pageHidden || this.muted || this.disposed) {
      this.syncRainLayer();
      return;
    }

    if (
      this.rainLoopAppliedActive &&
      this.rainLoopAppliedDampened === dampened &&
      this.thunderTimer !== null &&
      this.ctx !== null &&
      this.ctx.state === "running"
    ) {
      return;
    }

    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    this.ensureAudioGraphReady(ctx);
    this.syncRainLayer();
  }

  /**
   * Convenience per-frame sync for continuous audio layers (adaptive score, Maverick V8 + mud,
   * and storm rain ambience) from the scene controller.
   */
  syncContinuous(state: ContinuousAudioState): void {
    if (
      state.listenerX !== undefined &&
      state.listenerZ !== undefined &&
      Number.isFinite(state.listenerX) &&
      Number.isFinite(state.listenerZ)
    ) {
      this.setListenerPosition(state.listenerX, state.listenerZ, state.listenerYaw);
    }
    const rainActive = state.rainActive ?? state.music !== "silent";
    const rainDampened = state.rainDampened ?? (state.music === "hub" || state.engineActive);
    this.setRainAmbience(rainActive, rainDampened);
    this.setMusicIntensity(state.music);
    this.setEngineLoop(
      state.engineActive,
      state.engineSpeedNorm,
      state.engineInMud,
      state.engineRevBoost ?? 0,
    );
    this.setLowHpHeartbeat(state.lowHpActive === true, state.lowHpIntensity ?? 1);
  }

  /**
   * Controls the seamless low-HP / downed cardiac heartbeat loop (`heartbeat-low-hp`).
   */
  setLowHpHeartbeat(active: boolean, intensity = 1): void {
    this.heartbeatWanted = active;
    this.heartbeatIntensity = clamp(intensity, 0, 1);

    if (!active || this.pageHidden || this.muted || this.disposed) {
      this.stopHeartbeatLoopIfActive();
      return;
    }

    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    this.ensureAudioGraphReady(ctx);
    this.syncHeartbeatLayer();
  }

  /**
   * Modulates the continuous Maverick V8 engine loop and wet mud-churning tire loop.
   */
  setEngineLoop(active: boolean, speedNorm: number, inMud: boolean, revBoost = 0): void {
    this.engineWanted = active;
    this.engineSpeedNorm = clamp(speedNorm, 0, 1);
    this.engineInMud = inMud;
    this.engineRevBoost = clamp(revBoost, 0, 1);

    if (!active || this.pageHidden || this.muted || this.disposed) {
      this.stopEngineLoopsIfActive();
      return;
    }

    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    this.ensureAudioGraphReady(ctx);
    this.syncEngineLayers();
  }

  setListenerPosition(x: number, z: number, yaw?: number): void {
    if (Number.isFinite(x) && Number.isFinite(z)) {
      this.hasListenerPos = true;
      this.listenerX = x;
      this.listenerZ = z;
      if (yaw !== undefined && Number.isFinite(yaw)) {
        this.listenerYaw = yaw;
      }
    }
  }

  handleEvents(events: readonly SimEvent[], listenerPos?: AudioListenerPosition): void {
    if (listenerPos && Number.isFinite(listenerPos.x) && Number.isFinite(listenerPos.z)) {
      this.setListenerPosition(listenerPos.x, listenerPos.z, listenerPos.yaw);
    }
    // Deduplicate simultaneous stacked hits/kills/explosions in a single tick (e.g. 6-pellet shotgun / AoE)
    let hitNormalPlayed = false;
    let hitCritPlayed = false;
    let killNormalPlayed = false;
    let killRoadPlayed = false;
    let explosionsPlayed = 0;

    for (const event of events) {
      if (event.type === "enemy-hit") {
        if (event.crit) {
          if (hitCritPlayed) continue;
          hitCritPlayed = true;
        } else {
          if (hitNormalPlayed) continue;
          hitNormalPlayed = true;
        }
      } else if (event.type === "enemy-killed") {
        if (event.roadkill) {
          if (killRoadPlayed) continue;
          killRoadPlayed = true;
        } else {
          if (killNormalPlayed) continue;
          killNormalPlayed = true;
        }
      } else if (event.type === "explosion") {
        if (explosionsPlayed >= 2) continue;
        explosionsPlayed += 1;
      }
      this.handleEvent(event);
    }
  }

  playReloadShell(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    if (
      !this.soundBank.playClip("reload-shell-insert", {
        rateJitter: 0.05,
        maxConcurrent: 2,
      })
    ) {
      this.scheduleUiTone(ctx, 1180, 1520, 0.035, 0.11, "triangle", 0);
    }
  }

  playUiMove(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    if (
      !this.soundBank.playClip("ui-focus", {
        rateJitter: 0.03,
        maxConcurrent: 2,
      })
    ) {
      this.scheduleUiTone(ctx, 320, 440, 0.045, 0.12, "triangle", 0);
    }
  }

  playUiConfirm(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    if (
      !this.soundBank.playClip("ui-confirm", {
        rateJitter: 0.02,
        maxConcurrent: 2,
      })
    ) {
      this.scheduleUiTone(ctx, 293.66, 440, 0.075, 0.16, "sawtooth", 0);
      this.scheduleUiTone(ctx, 587.33, 587.33, 0.12, 0.14, "triangle", 0.055);
    }
  }

  playUiBack(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    if (
      !this.soundBank.playClip("ui-back", {
        rateJitter: 0.02,
        maxConcurrent: 2,
      })
    ) {
      this.scheduleUiTone(ctx, 349.23, 220, 0.085, 0.14, "triangle", 0);
    }
  }

  playFootstep(surface: FootstepSurface): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    this.soundBank.playGroup(surface === "mud" ? "footstep-mud" : "footstep-concrete", {
      gain: 0.56,
      rateJitter: 0.08,
      cooldownSec: 0.22,
      maxConcurrent: 2,
    });
  }

  playWeaponSwap(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    this.soundBank.playClip("weapon-swap", {
      rateJitter: 0.05,
      maxConcurrent: 1,
    });
  }

  playSludgeEmerge(pan = 0): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    this.soundBank.playClip("sludge-emerge", {
      pan: clamp(pan, -0.85, 0.85),
      gain: 0.72,
      rateJitter: 0.08,
      cooldownSec: 0.35,
      maxConcurrent: 2,
    });
  }

  playGoonRoar(pan = 0): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    this.soundBank.playClip("goon-roar", {
      pan: clamp(pan, -0.85, 0.85),
      rateJitter: 0.05,
      sendToReverb: 0.24,
      duckMusic: 0.22,
      maxConcurrent: 2,
    });
  }

  playArtilleryLaunch(pan = 0): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    this.soundBank.playClip("artillery-launch", {
      pan: clamp(pan, -0.85, 0.85),
      rateJitter: 0.04,
      sendToReverb: 0.24,
      duckMusic: 0.24,
      maxConcurrent: 2,
    });
  }

  playRadioTransmission(urgent = false): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    this.stopRadioSquelchTimer();
    this.soundBank.playClip("radio-squelch-in", {
      rateJitter: 0.03,
      maxConcurrent: 2,
    });
    if (urgent) {
      this.soundBank.playClip("radio-callout-alert", {
        rateJitter: 0.02,
        maxConcurrent: 2,
      });
    }
    this.radioSquelchOutTimer = setTimeout(() => {
      this.radioSquelchOutTimer = null;
      if (
        this.disposed ||
        this.pageHidden ||
        this.muted ||
        !this.ctx ||
        this.ctx.state !== "running"
      ) {
        return;
      }
      this.soundBank.playClip("radio-squelch-out", {
        rateJitter: 0.03,
        maxConcurrent: 2,
      });
    }, RADIO_SQUELCH_OUT_DELAY_MS);
  }

  playHorrorStinger(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    this.soundBank.playClip("stinger-horror-alert", {
      sendToReverb: 0.24,
      duckMusic: 0.3,
      maxConcurrent: 1,
    });
  }

  playNukerTell(pan = 0): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    this.soundBank.playClip("nuker-fuse-shriek", {
      pan: clamp(pan, -0.85, 0.85),
      rateJitter: 0.04,
      sendToReverb: 0.18,
      duckMusic: 0.14,
      cooldownSec: 0.35,
      maxConcurrent: 2,
    });
  }

  playHordeRoar(pan = 0): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    this.soundBank.playClip("horde-swarm-roar", {
      pan: clamp(pan, -0.85, 0.85),
      rateJitter: 0.04,
      sendToReverb: 0.28,
      duckMusic: 0.24,
      maxConcurrent: 1,
    });
  }

  playPlayerRevive(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    this.soundBank.playClip("player-revive", {
      rateJitter: 0.02,
      sendToReverb: 0.18,
      duckMusic: 0.16,
      maxConcurrent: 1,
    });
  }

  playMedkitUse(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    this.soundBank.playClip("medkit-use", {
      rateJitter: 0.03,
      sendToReverb: 0.12,
      maxConcurrent: 1,
    });
  }

  playPingChime(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    this.soundBank.playClip("ping-chime", {
      rateJitter: 0.02,
      maxConcurrent: 2,
    });
  }

  playVehicleHorn(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    this.soundBank.playClip("vehicle-horn", {
      rateJitter: 0.02,
      sendToReverb: 0.18,
      maxConcurrent: 1,
    });
  }

  playVehicleHullHit(pan = 0): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    this.soundBank.playClip("vehicle-hull-hit", {
      pan: clamp(pan, -0.85, 0.85),
      rateJitter: 0.06,
      sendToReverb: 0.12,
      cooldownSec: 0.14,
      maxConcurrent: 2,
    });
  }

  playDryFire(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    this.soundBank.playClip("weapon-dry-fire", {
      rateJitter: 0.04,
      cooldownSec: 0.12,
      maxConcurrent: 2,
    });
  }

  playGrenadeBounce(pan = 0): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    this.soundBank.playClip("grenade-pin-bounce", {
      pan: clamp(pan, -0.85, 0.85),
      rateJitter: 0.05,
      sendToReverb: 0.14,
      maxConcurrent: 2,
    });
  }

  playShockCoilZap(pan = 0): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    this.soundBank.playClip("shock-coil-zap", {
      pan: clamp(pan, -0.85, 0.85),
      rateJitter: 0.06,
      sendToReverb: 0.14,
      cooldownSec: 0.12,
      maxConcurrent: 2,
    });
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.resumePending = false;
    this.preloadStarted = false;
    this.targetMusicState = "silent";
    this.appliedMusicState = "silent";
    this.engineWanted = false;
    this.engineLoopWasActive = false;
    this.mudLoopWasActive = false;
    this.lastAppliedEngineGain = Number.NaN;
    this.lastAppliedEngineRate = Number.NaN;
    this.lastAppliedEngineCutoff = Number.NaN;
    this.lastAppliedMudGain = Number.NaN;
    this.lastAppliedMudRate = Number.NaN;
    this.lastAppliedMudCutoff = Number.NaN;
    this.heartbeatWanted = false;
    this.heartbeatLoopWasActive = false;
    this.lastAppliedHeartbeatGain = Number.NaN;
    this.lastAppliedHeartbeatRate = Number.NaN;
    this.rainWanted = false;
    this.rainLoopAppliedActive = false;
    this.rainLoopAppliedDampened = false;
    this.stopThunderTimer();
    this.stopRadioSquelchTimer();
    this.stopFlamerLoop(0.02);
    this.unsubscribeVisibility();

    this.soundBank.dispose();

    if (this.uiMasterGain) {
      try {
        this.uiMasterGain.disconnect();
      } catch {
        // Ignore already disconnected node
      }
      this.uiMasterGain = null;
    }

    if (this.ctx) {
      if (this.ownedContext) {
        void this.ctx.close().catch(() => {});
      }
      this.ctx = null;
      this.ownedContext = false;
    }
  }

  // ============================================================================
  // SimEvent SFX Dispatcher
  // ============================================================================

  private handleEvent(event: SimEvent): void {
    switch (event.type) {
      case "weapon-fire":
        this.playWeaponFire(event.weapon);
        break;
      case "turret-fire":
        this.playTurretFire(event.x, event.z);
        break;
      case "drone-fire":
        this.playDroneFire();
        break;
      case "reload-start":
        this.playReloadStart();
        break;
      case "reload-shell":
        this.playReloadShell();
        break;
      case "reload-stage":
        this.playReloadStage(event.weapon, event.stage);
        break;
      case "range-target-hit":
        this.playRangeTargetHit(event.headshot, event.streak);
        break;
      case "hub-interact":
        this.playHubInteract(event.station);
        break;
      case "fortification-built":
        this.playFortificationBuilt(event.kind);
        break;
      case "boss-attack":
        this.playBossAttack(event.kind, event.x, event.z);
        break;
      case "zombie-vocal":
        this.playZombieVocal(event.kind, event.x, event.z);
        break;
      case "weapon-swap":
        this.playWeaponSwap();
        break;
      case "footstep":
        this.playFootstep(event.surface);
        break;
      case "sludge-emerge":
        this.playSludgeEmerge(this.computePan(event.x, event.z));
        break;
      case "melee-swing":
        this.playMeleeSwing(event.hitCount);
        break;
      case "enemy-hit":
        this.playEnemyHit(event.crit);
        break;
      case "enemy-killed":
        this.playEnemyKilled(event.roadkill);
        break;
      case "explosion":
        this.playExplosion(event.kind, event.x, event.z);
        break;
      case "emp-blast":
        this.playEmpBlast();
        break;
      case "winch-tick":
        this.playWinchTick(event.pullingGate);
        break;
      case "vehicle-toggle":
        this.playVehicleToggle(event.entered);
        break;
      case "pickup-crate":
        this.playPickupCrate();
        break;
      case "skill-used":
        this.playSkillUsed(event.classId);
        break;
      case "player-hurt":
        this.playPlayerHurt();
        break;
      case "boss-spawned":
        this.playBossSpawned();
        break;
      case "extraction-started":
        this.playExtractionStarted();
        break;
      case "mission-end":
        this.playMissionEnd(event.victory);
        break;
      case "radio-transmission":
        this.playRadioTransmission(event.urgent === true);
        break;
      case "squad-ping":
        this.playPingChime();
        break;
      case "player-downed":
        this.playHorrorStinger();
        break;
      case "player-revived":
        this.playPlayerRevive();
        break;
      case "medkit-used":
        this.playMedkitUse();
        break;
      case "vehicle-horn":
        this.playVehicleHorn();
        break;
      case "vehicle-hull-hit":
        this.playVehicleHullHit(this.computePan(event.x, event.z));
        break;
      case "dry-fire":
        this.playDryFire();
        break;
      case "grenade-bounce":
        this.playGrenadeBounce(this.computePan(event.x, event.z));
        break;
      case "nuker-tell":
        this.playNukerTell(this.computePan(event.x, event.z));
        break;
      case "horde-roar":
        this.playHordeRoar(this.computePan(event.x, event.z));
        break;
      case "horror-stinger":
        this.playHorrorStinger();
        break;
      case "shock-zap":
        this.playShockCoilZap(this.computePan(event.x, event.z));
        break;
    }
  }

  private playWeaponFire(weapon: WeaponId): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);

    if (weapon === "assault-rifle") {
      if (
        !this.soundBank.playGroup("ar-shot", {
          rateJitter: 0.024,
          sendToReverb: 0.08,
          maxConcurrent: 2,
        })
      ) {
        this.scheduleUiTone(ctx, 130, 44, 0.075, 0.22, "triangle", 0);
      }
      return;
    }

    if (weapon === "holo-shotgun") {
      if (
        !this.soundBank.playGroup("shotgun-shot", {
          rateJitter: 0.03,
          sendToReverb: 0.14,
          duckMusic: 0.22,
          maxConcurrent: 2,
        })
      ) {
        this.scheduleUiTone(ctx, 96, 32, 0.18, 0.3, "sawtooth", 0);
      }
      return;
    }

    this.pulseFlamerLoop(ctx);
  }

  private computePan(srcX?: number, srcZ?: number): number {
    if (!this.hasListenerPos || srcX === undefined || srcZ === undefined) {
      return 0;
    }
    return computeStereoPan(this.listenerX, this.listenerZ, this.listenerYaw, srcX, srcZ);
  }

  private playTurretFire(x?: number, z?: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    const pan = this.computePan(x, z);
    if (
      !this.soundBank.playGroup("turret-hmg-shot", {
        gain: 0.96,
        rateJitter: 0.025,
        pan,
        sendToReverb: 0.1,
        cooldownSec: 0.06,
        maxConcurrent: 2,
      })
    ) {
      this.scheduleUiTone(ctx, 118, 38, 0.09, 0.2, "sawtooth", 0);
    }
  }

  private playDroneFire(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    if (
      !this.soundBank.playClip("drone-shot", {
        rateJitter: 0.035,
        sendToReverb: 0.08,
        cooldownSec: 0.08,
        maxConcurrent: 2,
      })
    ) {
      this.scheduleUiTone(ctx, 185, 64, 0.06, 0.16, "triangle", 0);
    }
  }

  private playReloadStart(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    // Individual reload foley stages emit explicit reload-stage / reload-shell events.
  }

  private playReloadStage(
    weapon: WeaponId,
    stage: "mag-out" | "mag-in" | "bolt-rack" | "pump-rack" | "tank-hiss",
  ): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);

    switch (stage) {
      case "mag-out":
        this.soundBank.playClip("reload-mag-out", { rateJitter: 0.03, maxConcurrent: 2 });
        break;
      case "mag-in":
        this.soundBank.playClip("ar-reload-mag-in", {
          rate: weapon === "flamethrower" ? 0.86 : 1.0,
          rateJitter: 0.03,
          maxConcurrent: 2,
        });
        break;
      case "bolt-rack":
        this.soundBank.playClip("reload-bolt-rack", { rateJitter: 0.03, maxConcurrent: 2 });
        break;
      case "pump-rack":
        this.soundBank.playClip("reload-pump-rack", { rateJitter: 0.03, maxConcurrent: 2 });
        break;
      case "tank-hiss":
        this.soundBank.playClip("reload-tank-hiss", { rateJitter: 0.03, maxConcurrent: 2 });
        break;
    }
  }

  private playRangeTargetHit(headshot: boolean, streak: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    const streakMult = 1 + clamp(streak - 1, 0, 10) * 0.045;
    const rate = headshot ? 1.1 * streakMult : 0.94;
    if (
      !this.soundBank.playClip("range-target-steel", {
        rate,
        gain: headshot ? 1.05 : 0.86,
        sendToReverb: 0.22,
        maxConcurrent: 4,
      })
    ) {
      this.scheduleUiTone(
        ctx,
        headshot ? 1650 * streakMult : 1150,
        headshot ? 1630 * streakMult : 1135,
        0.35,
        0.16,
        "sine",
        0,
      );
    }
  }

  private playHubInteract(station: "barracks" | "locker" | "ammo"): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);

    switch (station) {
      case "barracks":
        if (
          !this.soundBank.playClip("ui-terminal-open", {
            sendToReverb: 0.1,
            maxConcurrent: 1,
          })
        ) {
          // Crisp 80s tactical CRT terminal activation chirp fallback
          this.scheduleUiTone(ctx, 880, 880, 0.055, 0.14, "square", 0);
          this.scheduleUiTone(ctx, 1318.5, 1318.5, 0.095, 0.13, "triangle", 0.06);
        }
        break;
      case "locker":
        if (!this.soundBank.playClip("pickup-crate", { rate: 0.88, maxConcurrent: 2 })) {
          this.scheduleUiTone(ctx, 320, 180, 0.06, 0.14, "square", 0);
        }
        break;
      case "ammo":
        if (!this.soundBank.playClip("pickup-crate", { rate: 1.05, maxConcurrent: 2 })) {
          this.scheduleUiTone(ctx, 660, 990, 0.09, 0.14, "triangle", 0);
        }
        break;
    }
  }

  private playFortificationBuilt(kind: FortificationKind): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    if (
      !this.soundBank.playClip("fortification-build", {
        rate: FORTIFICATION_RATE_BY_KIND[kind],
        sendToReverb: 0.16,
        maxConcurrent: 2,
      })
    ) {
      this.scheduleUiTone(ctx, 185, 420, 0.16, 0.18, "sawtooth", 0);
    }
  }

  private playBossAttack(
    kind:
      | "slam-windup"
      | "slam-impact"
      | "charge-roar"
      | "charge-crash"
      | "artillery-launch"
      | "goon-slam",
    x?: number,
    z?: number,
  ): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    const pan = this.computePan(x, z);

    switch (kind) {
      case "slam-windup":
        this.soundBank.playClip("boss-roar", {
          rate: 1.14,
          gain: 0.84,
          pan,
          sendToReverb: 0.22,
          maxConcurrent: 2,
        });
        break;
      case "slam-impact":
        this.soundBank.playClip("boss-slam", {
          rate: 0.96,
          pan,
          sendToReverb: 0.3,
          duckMusic: 0.35,
          maxConcurrent: 2,
        });
        break;
      case "charge-roar":
        this.soundBank.playClip("boss-roar", {
          rate: 0.95,
          pan,
          sendToReverb: 0.28,
          duckMusic: 0.26,
          maxConcurrent: 2,
        });
        break;
      case "charge-crash":
        this.soundBank.playClip("boss-slam", {
          rate: 1.08,
          gain: 0.92,
          pan,
          sendToReverb: 0.26,
          duckMusic: 0.25,
          maxConcurrent: 2,
        });
        break;
      case "artillery-launch":
        this.playArtilleryLaunch(pan);
        break;
      case "goon-slam":
        this.soundBank.playClip("boss-slam", {
          rate: 1.18,
          gain: 0.82,
          pan,
          sendToReverb: 0.24,
          duckMusic: 0.22,
          maxConcurrent: 2,
        });
        break;
    }
  }

  private playZombieVocal(kind: EnemyKind, x?: number, z?: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    const now = ctx.currentTime;
    const pan = this.computePan(x, z);

    // Nuker fuse-shriek tells MUST bypass ZOMBIE_VOCAL_COOLDOWN_SEC so suicidal threats are always heard
    if (kind === "nuker") {
      this.playNukerTell(pan);
      return;
    }

    // Rate-limit horde vocalizations so swarms sound terrifying without voice spam
    if (
      kind !== "slob-boss" &&
      kind !== "goon" &&
      now - this.lastZombieVocalTimeSec < ZOMBIE_VOCAL_COOLDOWN_SEC
    ) {
      return;
    }
    this.lastZombieVocalTimeSec = now;

    if (kind === "goon") {
      this.playGoonRoar(pan);
      return;
    }

    if (kind === "sprinter") {
      this.soundBank.playGroup("sprinter-shriek", {
        pan,
        rateJitter: 0.07,
        sendToReverb: 0.16,
        maxConcurrent: 2,
      });
      return;
    }

    if (kind === "spitter") {
      this.soundBank.playClip("spitter-gurgle", {
        pan,
        rateJitter: 0.07,
        sendToReverb: 0.16,
        maxConcurrent: 2,
      });
      return;
    }

    if (kind === "slob-boss") {
      this.soundBank.playClip("boss-roar", {
        pan,
        rateJitter: 0.04,
        sendToReverb: 0.28,
        duckMusic: 0.28,
        maxConcurrent: 2,
      });
      return;
    }

    this.soundBank.playGroup("zombie-growl", {
      pan,
      rate: 1.0,
      rateJitter: 0.07,
      sendToReverb: 0.16,
      maxConcurrent: 2,
    });
  }

  private playMeleeSwing(hitCount: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    this.soundBank.playClip("melee-swing", {
      rateJitter: 0.06,
      maxConcurrent: 2,
    });
    if (hitCount > 0) {
      this.soundBank.playClip("melee-hit", {
        rateJitter: 0.06,
        sendToReverb: 0.12,
        maxConcurrent: 2,
      });
    }
  }

  private playEnemyHit(crit: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);

    if (crit) {
      this.soundBank.playClip("hit-crit", {
        rateJitter: 0.05,
        sendToReverb: 0.1,
        maxConcurrent: 3,
      });
    } else {
      this.soundBank.playGroup("hit-body", {
        rateJitter: 0.08,
        cooldownSec: 0.04,
        maxConcurrent: 4,
      });
    }
  }

  private playEnemyKilled(roadkill: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);

    if (roadkill) {
      this.soundBank.playClip("roadkill-crunch", {
        rateJitter: 0.06,
        sendToReverb: 0.12,
        duckMusic: 0.12,
        maxConcurrent: 2,
      });
    } else {
      this.soundBank.playClip("zombie-death", {
        gain: 0.72,
        rateJitter: 0.09,
        cooldownSec: 0.18,
        maxConcurrent: 2,
      });
    }
  }

  private computeExplosionAttenuation(x: number, z: number): number {
    if (!this.hasListenerPos || !Number.isFinite(x) || !Number.isFinite(z)) {
      return 1;
    }
    const dist = Math.hypot(x - this.listenerX, z - this.listenerZ);
    if (dist <= EXPLOSION_NEAR_DIST_M) {
      return 1;
    }
    const t = clamp(
      (dist - EXPLOSION_NEAR_DIST_M) / (EXPLOSION_FAR_DIST_M - EXPLOSION_NEAR_DIST_M),
      0,
      1,
    );
    // Smooth cosine roll-off so distant blasts sit warmly in the valley without disappearing abruptly.
    const smooth = 0.5 * (1 + Math.cos(Math.PI * t));
    return EXPLOSION_MIN_ATTENUATION + (1 - EXPLOSION_MIN_ATTENUATION) * smooth;
  }

  private playExplosion(
    kind: "barrel" | "grenade" | "fireball" | "nuker" | "nest" | "gate",
    x: number,
    z: number,
  ): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);

    const attenuation = this.computeExplosionAttenuation(x, z);
    const pan = this.computePan(x, z);
    const useHeavyGroup = kind === "barrel" || kind === "gate" || kind === "nest";

    if (useHeavyGroup) {
      if (
        !this.soundBank.playGroup("explosion-heavy", {
          gain: 0.92 * attenuation,
          rate: kind === "gate" ? 0.92 : 0.96,
          rateJitter: 0.05,
          pan,
          sendToReverb: 0.26,
          duckMusic: 0.24 * attenuation,
          maxConcurrent: 3,
        })
      ) {
        this.scheduleUiTone(ctx, 112, 30, 0.42, 0.24 * attenuation, "sawtooth", 0);
      }
      return;
    }

    const isFireball = kind === "fireball";
    const baseGain = isFireball ? 0.78 : kind === "nuker" ? 0.86 : 0.98;
    const baseRate = isFireball ? 1.08 : kind === "nuker" ? 0.92 : 1.0;
    const baseDuck = isFireball ? 0.14 : kind === "nuker" ? 0.18 : 0.26;

    if (
      !this.soundBank.playGroup("grenade-explosion", {
        gain: baseGain * attenuation,
        rate: baseRate,
        rateJitter: 0.05,
        pan,
        sendToReverb: isFireball ? 0.2 : 0.22,
        duckMusic: baseDuck * attenuation,
        maxConcurrent: 3,
      })
    ) {
      this.scheduleUiTone(ctx, 135, 30, 0.28, 0.22 * attenuation, "sawtooth", 0);
    }
  }

  private playEmpBlast(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    if (
      !this.soundBank.playClip("emp-blast", {
        sendToReverb: 0.25,
        duckMusic: 0.28,
        maxConcurrent: 2,
      })
    ) {
      this.scheduleUiTone(ctx, 1180, 88, 0.34, 0.22, "sawtooth", 0);
    }
  }

  private playWinchTick(pullingGate: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    this.soundBank.playClip("winch-ratchet", {
      rate: pullingGate ? 0.86 : 1.04,
      cooldownSec: 0.14,
      maxConcurrent: 2,
    });
  }

  private playVehicleToggle(entered: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    if (entered) {
      if (
        !this.soundBank.playClip("vehicle-ignition", {
          rateJitter: 0.03,
          sendToReverb: 0.12,
          maxConcurrent: 1,
        })
      ) {
        this.scheduleUiTone(ctx, 52, 128, 0.28, 0.18, "sawtooth", 0);
      }
      return;
    }

    this.stopEngineLoopsIfActive();
    if (
      !this.soundBank.playClip("vehicle-shutoff", {
        rateJitter: 0.03,
        sendToReverb: 0.1,
        maxConcurrent: 1,
      })
    ) {
      this.scheduleUiTone(ctx, 118, 42, 0.26, 0.16, "sawtooth", 0);
    }
  }

  private playPickupCrate(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    this.soundBank.playClip("pickup-crate", {
      rateJitter: 0.05,
      maxConcurrent: 2,
    });
  }

  private playSkillUsed(classId: CommandoClassId): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    const clipId = SKILL_CLIP_BY_CLASS[classId];
    if (
      !this.soundBank.playClip(clipId, {
        rateJitter: 0.03,
        sendToReverb: 0.16,
        maxConcurrent: 2,
      })
    ) {
      this.soundBank.playClip("skill-activate", {
        rate: SKILL_RATE_BY_CLASS[classId],
        sendToReverb: 0.16,
        maxConcurrent: 2,
      });
    }
  }

  private playPlayerHurt(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    this.soundBank.playClip("player-hurt", {
      rateJitter: 0.06,
      cooldownSec: 0.12,
      duckMusic: 0.16,
      maxConcurrent: 2,
    });
  }

  private playBossSpawned(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    this.soundBank.playClip("boss-roar", {
      rate: 0.88,
      gain: 1.15,
      sendToReverb: 0.32,
      duckMusic: 0.4,
      maxConcurrent: 1,
    });
    this.soundBank.playClip("thunder-clap", {
      gain: 0.85,
      sendToReverb: 0.22,
      maxConcurrent: 1,
    });
  }

  private playExtractionStarted(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    this.soundBank.playClip("extraction-chopper", {
      gain: 0.95,
      sendToReverb: 0.22,
      duckMusic: 0.18,
      maxConcurrent: 1,
    });
  }

  private playMissionEnd(victory: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.ensureAudioGraphReady(ctx);
    if (victory) {
      this.soundBank.playClip("extraction-chopper", {
        gain: 0.78,
        sendToReverb: 0.2,
        maxConcurrent: 1,
      });
      if (
        !this.soundBank.playClip("stinger-victory", {
          sendToReverb: 0.18,
          maxConcurrent: 1,
        })
      ) {
        this.scheduleUiTone(ctx, 293.66, 293.66, 0.14, 0.16, "sawtooth", 0);
        this.scheduleUiTone(ctx, 440, 440, 0.14, 0.16, "sawtooth", 0.12);
        this.scheduleUiTone(ctx, 587.33, 587.33, 0.16, 0.16, "triangle", 0.24);
        this.scheduleUiTone(ctx, 880, 880, 0.42, 0.18, "triangle", 0.36);
      }
    } else {
      this.soundBank.playClip("thunder-clap", {
        gain: 0.9,
        sendToReverb: 0.2,
        maxConcurrent: 1,
      });
      if (
        !this.soundBank.playClip("stinger-defeat", {
          sendToReverb: 0.22,
          maxConcurrent: 1,
        })
      ) {
        this.scheduleUiTone(ctx, 293.66, 261.63, 0.22, 0.18, "sawtooth", 0);
        this.scheduleUiTone(ctx, 233.08, 196, 0.25, 0.17, "sawtooth", 0.2);
        this.scheduleUiTone(ctx, 146.83, 98, 0.45, 0.18, "triangle", 0.42);
      }
    }
  }

  // ============================================================================
  // Continuous Loop & Context Lifecycle Helpers
  // ============================================================================

  private applyMuteState(): void {
    this.soundBank.setSuspended(this.pageHidden || this.muted);
    this.soundBank.setBusVolumes({ master: this.muted ? 0 : MASTER_GAIN_LEVEL });
    this.rampUiMasterGain();
  }

  private rampUiMasterGain(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running" || !this.uiMasterGain) {
      return;
    }
    const now = ctx.currentTime;
    const param = this.uiMasterGain.gain;
    const target = this.pageHidden || this.muted ? 0 : UI_MASTER_GAIN_LEVEL;
    if (typeof param.cancelScheduledValues === "function") {
      param.cancelScheduledValues(now);
    }
    const currentValue = Number.isFinite(param.value) ? param.value : target;
    param.setValueAtTime(currentValue, now);
    param.linearRampToValueAtTime(target, now + 0.03);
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

    const uiMaster = acquired.context.createGain();
    uiMaster.gain.setValueAtTime(
      this.pageHidden || this.muted ? 0 : UI_MASTER_GAIN_LEVEL,
      acquired.context.currentTime,
    );
    uiMaster.connect(acquired.context.destination);
    this.uiMasterGain = uiMaster;

    this.soundBank.setSuspended(this.pageHidden || this.muted);
    this.soundBank.setBusVolumes({ master: this.muted ? 0 : MASTER_GAIN_LEVEL });
    this.soundBank.attachContext(acquired.context);
    return acquired.context;
  }

  private getRunningContext(): AudioContext | null {
    if (this.disposed || this.pageHidden || this.muted) {
      return null;
    }
    const ctx = this.ensureContext();
    if (!ctx) {
      return null;
    }
    if (ctx.state === "suspended") {
      this.requestContextResume(ctx);
      return null;
    }
    if (ctx.state !== "running") {
      return null;
    }
    return ctx;
  }

  private requestContextResume(ctx: AudioContext): void {
    if (this.resumePending || this.disposed) {
      return;
    }
    this.resumePending = true;
    void ctx
      .resume()
      .then(() => {
        this.resumePending = false;
        if (this.disposed || this.ctx !== ctx || ctx.state !== "running") {
          return;
        }
        this.ensureAudioGraphReady(ctx);
        this.applyMuteState();
        this.syncActiveContinuousLayers();
      })
      .catch(() => {
        this.resumePending = false;
      });
  }

  private ensureAudioGraphReady(ctx: AudioContext): void {
    this.soundBank.attachContext(ctx);
    if (!this.preloadStarted) {
      this.preloadStarted = true;
      void this.soundBank.preload(ctx, {
        concurrency: 6,
        onClipLoaded: (_loaded, _total, id) => {
          this.handleClipLoaded(id);
        },
      });
    }
  }

  private handleClipLoaded(clipId: string): void {
    if (
      this.disposed ||
      this.pageHidden ||
      this.muted ||
      !this.ctx ||
      this.ctx.state !== "running"
    ) {
      return;
    }
    if (
      this.targetMusicState !== "silent" &&
      MUSIC_CLIP_BY_STATE[this.targetMusicState] === clipId
    ) {
      const fadeSec =
        this.targetMusicState === "horde" || this.targetMusicState === "boss" ? 0.95 : 1.35;
      if (this.soundBank.setMusicTrack(clipId, fadeSec)) {
        this.appliedMusicState = this.targetMusicState;
      }
    }
    if (clipId === "rain-ambience" && this.rainWanted) {
      this.syncRainLayer();
    }
    if ((clipId === "v8-engine-loop" || clipId === "mud-churn-loop") && this.engineWanted) {
      this.syncEngineLayers();
    }
    if (clipId === "heartbeat-low-hp" && this.heartbeatWanted) {
      this.syncHeartbeatLayer();
    }
    if (clipId === "flamethrower-loop" && this.flamerActive) {
      this.soundBank.syncLoop("flamethrower-loop", FLAMER_ON_OPTS);
    }
  }

  private syncActiveContinuousLayers(): void {
    if (
      this.disposed ||
      this.pageHidden ||
      this.muted ||
      !this.ctx ||
      this.ctx.state !== "running"
    ) {
      return;
    }
    if (this.targetMusicState !== "silent") {
      const clipId = MUSIC_CLIP_BY_STATE[this.targetMusicState];
      const fadeSec =
        this.targetMusicState === "horde" || this.targetMusicState === "boss" ? 0.95 : 1.35;
      if (this.soundBank.setMusicTrack(clipId, fadeSec)) {
        this.appliedMusicState = this.targetMusicState;
      }
    } else if (this.appliedMusicState !== "silent") {
      this.appliedMusicState = "silent";
      this.soundBank.setMusicTrack(null, 0.55);
    }
    this.syncRainLayer();
    if (this.engineWanted) {
      this.syncEngineLayers();
    }
    if (this.heartbeatWanted) {
      this.syncHeartbeatLayer();
    }
  }

  private syncRainLayer(): void {
    const shouldPlay =
      this.rainWanted &&
      !this.pageHidden &&
      !this.muted &&
      !this.disposed &&
      this.ctx !== null &&
      this.ctx.state === "running";

    if (!shouldPlay) {
      if (this.rainLoopAppliedActive) {
        this.rainLoopAppliedActive = false;
        this.soundBank.syncLoop("rain-ambience", RAIN_OFF_OPTS);
      }
      this.stopThunderTimer();
      return;
    }

    if (!this.rainLoopAppliedActive || this.rainLoopAppliedDampened !== this.rainDampened) {
      const started = this.soundBank.syncLoop(
        "rain-ambience",
        this.rainDampened ? RAIN_ON_DAMPENED_OPTS : RAIN_ON_OPEN_OPTS,
      );
      if (started) {
        this.rainLoopAppliedActive = true;
        this.rainLoopAppliedDampened = this.rainDampened;
      }
    }

    if (this.thunderTimer === null) {
      this.thunderTimer = setInterval(() => {
        if (
          this.disposed ||
          this.pageHidden ||
          this.muted ||
          !this.rainWanted ||
          !this.ctx ||
          this.ctx.state !== "running"
        ) {
          return;
        }
        this.soundBank.playClip("thunder-clap", {
          gain: this.rainDampened ? 0.38 : 0.68,
          rateJitter: 0.08,
          sendToReverb: 0.2,
          maxConcurrent: 1,
        });
      }, THUNDER_INTERVAL_MS);
    }
  }

  private stopThunderTimer(): void {
    if (this.thunderTimer !== null) {
      clearInterval(this.thunderTimer);
      this.thunderTimer = null;
    }
  }

  private stopRadioSquelchTimer(): void {
    if (this.radioSquelchOutTimer !== null) {
      clearTimeout(this.radioSquelchOutTimer);
      this.radioSquelchOutTimer = null;
    }
  }

  private stopHeartbeatLoopIfActive(): void {
    if (this.heartbeatLoopWasActive) {
      this.heartbeatLoopWasActive = false;
      this.lastAppliedHeartbeatGain = Number.NaN;
      this.lastAppliedHeartbeatRate = Number.NaN;
      this.soundBank.syncLoop("heartbeat-low-hp", HEARTBEAT_OFF_OPTS);
    }
  }

  private syncHeartbeatLayer(): void {
    if (
      this.disposed ||
      this.pageHidden ||
      this.muted ||
      !this.ctx ||
      this.ctx.state !== "running"
    ) {
      return;
    }
    const gain = 0.52 + this.heartbeatIntensity * 0.36;
    const rate = 0.92 + this.heartbeatIntensity * 0.24;
    if (
      !this.heartbeatLoopWasActive ||
      !(Math.abs(gain - this.lastAppliedHeartbeatGain) < ENGINE_GAIN_EPSILON) ||
      !(Math.abs(rate - this.lastAppliedHeartbeatRate) < ENGINE_RATE_EPSILON)
    ) {
      const opts = this.heartbeatLoopScratch;
      opts.active = true;
      opts.gain = gain;
      opts.playbackRate = rate;
      opts.fadeSec = this.heartbeatLoopWasActive ? 0.14 : 0.22;
      const started = this.soundBank.syncLoop("heartbeat-low-hp", opts);
      if (started) {
        this.heartbeatLoopWasActive = true;
        this.lastAppliedHeartbeatGain = gain;
        this.lastAppliedHeartbeatRate = rate;
      }
    }
  }

  private pulseFlamerLoop(ctx: AudioContext): void {
    if (this.disposed || this.pageHidden || this.muted) {
      return;
    }
    this.flamerActive = true;
    const playing = this.soundBank.syncLoop("flamethrower-loop", FLAMER_ON_OPTS);
    if (!playing) {
      this.scheduleUiTone(ctx, 84, 58, 0.12, 0.14, "sawtooth", 0);
    }
    if (this.flamerStopTimer !== null) {
      clearTimeout(this.flamerStopTimer);
    }
    this.flamerStopTimer = setTimeout(() => {
      this.flamerStopTimer = null;
      this.flamerActive = false;
      if (!this.disposed) {
        this.soundBank.syncLoop("flamethrower-loop", FLAMER_OFF_RELEASE_OPTS);
      }
    }, FLAMER_HOLD_MS);
  }

  private stopFlamerLoop(fadeSec: number): void {
    if (this.flamerStopTimer !== null) {
      clearTimeout(this.flamerStopTimer);
      this.flamerStopTimer = null;
    }
    if (!this.flamerActive) {
      return;
    }
    this.flamerActive = false;
    this.flamerOffScratch.fadeSec = fadeSec;
    this.soundBank.syncLoop("flamethrower-loop", this.flamerOffScratch);
  }

  private stopEngineLoopsIfActive(): void {
    if (this.engineLoopWasActive) {
      this.engineLoopWasActive = false;
      this.lastAppliedEngineGain = Number.NaN;
      this.lastAppliedEngineRate = Number.NaN;
      this.lastAppliedEngineCutoff = Number.NaN;
      this.soundBank.syncLoop("v8-engine-loop", V8_OFF_OPTS);
    }
    if (this.mudLoopWasActive) {
      this.mudLoopWasActive = false;
      this.lastAppliedMudGain = Number.NaN;
      this.lastAppliedMudRate = Number.NaN;
      this.lastAppliedMudCutoff = Number.NaN;
      this.soundBank.syncLoop("mud-churn-loop", MUD_OFF_OPTS);
    }
  }

  private syncEngineLayers(): void {
    if (
      this.disposed ||
      this.pageHidden ||
      this.muted ||
      !this.ctx ||
      this.ctx.state !== "running"
    ) {
      return;
    }
    const effectiveThrottle = Math.max(this.engineSpeedNorm, this.engineRevBoost);
    const engineRate = this.engineInMud
      ? 0.72 + effectiveThrottle * 0.48
      : 0.8 + effectiveThrottle * 0.68;
    const engineCutoff = this.engineInMud
      ? 620 + effectiveThrottle * 620
      : 1450 + effectiveThrottle * 3600;
    const engineGain = this.engineInMud
      ? 0.48 + effectiveThrottle * 0.26
      : 0.38 + effectiveThrottle * 0.34;

    const risingFromOff = !this.engineLoopWasActive;
    if (
      risingFromOff ||
      !(Math.abs(engineGain - this.lastAppliedEngineGain) < ENGINE_GAIN_EPSILON) ||
      !(Math.abs(engineRate - this.lastAppliedEngineRate) < ENGINE_RATE_EPSILON) ||
      !(Math.abs(engineCutoff - this.lastAppliedEngineCutoff) < ENGINE_LOWPASS_EPSILON)
    ) {
      const opts = this.v8LoopScratch;
      opts.active = true;
      opts.gain = engineGain;
      opts.playbackRate = engineRate;
      opts.lowpassHz = engineCutoff;
      opts.fadeSec = risingFromOff ? 0.35 : 0.1;
      const v8Started = this.soundBank.syncLoop("v8-engine-loop", opts);
      if (v8Started) {
        this.engineLoopWasActive = true;
        this.lastAppliedEngineGain = engineGain;
        this.lastAppliedEngineRate = engineRate;
        this.lastAppliedEngineCutoff = engineCutoff;
      }
    }

    const mudActive = this.engineInMud && this.engineSpeedNorm > 0.05;
    if (!mudActive) {
      if (this.mudLoopWasActive) {
        this.mudLoopWasActive = false;
        this.lastAppliedMudGain = Number.NaN;
        this.lastAppliedMudRate = Number.NaN;
        this.lastAppliedMudCutoff = Number.NaN;
        this.soundBank.syncLoop("mud-churn-loop", MUD_OFF_OPTS);
      }
      return;
    }

    const mudGain = 0.32 + this.engineSpeedNorm * 0.36;
    const mudRate = 0.85 + this.engineSpeedNorm * 0.45;
    const mudCutoff = 1500 + this.engineSpeedNorm * 1800;
    if (
      !this.mudLoopWasActive ||
      !(Math.abs(mudGain - this.lastAppliedMudGain) < ENGINE_GAIN_EPSILON) ||
      !(Math.abs(mudRate - this.lastAppliedMudRate) < ENGINE_RATE_EPSILON) ||
      !(Math.abs(mudCutoff - this.lastAppliedMudCutoff) < ENGINE_LOWPASS_EPSILON)
    ) {
      const opts = this.mudLoopScratch;
      opts.active = true;
      opts.gain = mudGain;
      opts.playbackRate = mudRate;
      opts.lowpassHz = mudCutoff;
      opts.fadeSec = 0.12;
      const mudStarted = this.soundBank.syncLoop("mud-churn-loop", opts);
      if (mudStarted) {
        this.mudLoopWasActive = true;
        this.lastAppliedMudGain = mudGain;
        this.lastAppliedMudRate = mudRate;
        this.lastAppliedMudCutoff = mudCutoff;
      }
    }
  }

  private scheduleUiTone(
    ctx: AudioContext,
    startFreq: number,
    endFreq: number,
    durationSec: number,
    volume: number,
    type: OscillatorType,
    delaySec: number,
  ): void {
    if (!this.uiMasterGain || this.muted || this.pageHidden) {
      return;
    }
    const t = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(1, startFreq), t);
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
    gain.connect(this.uiMasterGain);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(t);
    osc.stop(t + durationSec + 0.015);
  }
}
