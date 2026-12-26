import {
  acquireAudioContext,
  disconnectOnEnded,
  subscribeVisibilityChange,
  WebAudioLookaheadScheduler,
} from "../../shared/audio.ts";
import type { CommandoClassId, EnemyKind, FortificationKind, SimEvent, WeaponId } from "./types.ts";

export type MusicIntensityState = "silent" | "hub" | "explore" | "horde" | "boss";

export interface ContinuousAudioState {
  readonly music: MusicIntensityState;
  readonly engineActive: boolean;
  readonly engineSpeedNorm: number;
  readonly engineInMud: boolean;
  readonly engineRevBoost?: number;
  readonly rainActive?: boolean;
  readonly rainDampened?: boolean;
}

const MASTER_GAIN_LEVEL = 0.56;
// Balanced cleanly beneath loud gunplay SFX so the 80s darksynth pumps without drowning gunfire
const MUSIC_BUS_GAIN_LEVEL = 0.21;
const SFX_BUS_GAIN_LEVEL = 1.0;

// John Carpenter 116 BPM 16th-note grid (60 / 116 / 4 ≈ 0.12931s)
const BPM = 116;
const STEP_DURATION_SEC = 60 / BPM / 4;
// Dotted-eighth Analog Tape Echo delay at 116 BPM (60 / 116 * 0.75 ≈ 0.388s)
const TAPE_ECHO_DELAY_SEC = 0.388;
const TAPE_ECHO_CUTOFF_HZ = 2200;
const TAPE_ECHO_FEEDBACK = 0.32;
const TAPE_ECHO_RETURN_GAIN = 0.44;

const THUNDER_INTERVAL_MS = 21000;
const ZOMBIE_VOCAL_COOLDOWN_SEC = 0.9;

// Deterministic pitch jitter cycle (±3.5%) so rapid fire sounds organic & remains test-deterministic
const SHOT_JITTER_CYCLE: readonly number[] = [1.0, 0.972, 1.028, 0.986, 1.034, 0.968, 1.015];

// Hub: sparse eerie D-minor pentatonic synth bell arpeggio (D4, F4, G4, A4, C5)
const HUB_BELL_ARP: readonly (number | null)[] = [
  587.33,
  null,
  null,
  null,
  null,
  null,
  440.0,
  null,
  null,
  null,
  null,
  null,
  349.23,
  null,
  null,
  null,
  523.25,
  null,
  null,
  null,
  null,
  null,
  440.0,
  null,
  null,
  null,
  null,
  null,
  392.0,
  null,
  null,
  null,
  587.33,
  null,
  null,
  null,
  null,
  null,
  698.46,
  null,
  null,
  null,
  null,
  null,
  440.0,
  null,
  null,
  null,
  349.23,
  null,
  null,
  null,
  null,
  null,
  392.0,
  null,
  null,
  null,
  null,
  null,
  293.66,
  null,
  null,
  null,
];

// Explore / Horde: iconic pulsing Prophet-5 bassline (D2-D2-F2-G2-A2-G2-F2-E2 & Bb1/C2/A1 turnaround)
const CARPENTER_BASS_EXPLORE: readonly (number | null)[] = [
  73.42,
  null,
  73.42,
  null,
  87.31,
  null,
  98.0,
  null,
  110.0,
  null,
  98.0,
  null,
  87.31,
  null,
  82.41,
  null,
  73.42,
  null,
  73.42,
  null,
  87.31,
  null,
  98.0,
  null,
  58.27,
  null,
  65.41,
  null,
  55.0,
  null,
  65.41,
  null,
];

// Driving 16th-note Prophet-5 bassline with syncopated octave pops for Horde combat
const CARPENTER_BASS_HORDE: readonly number[] = [
  73.42, 73.42, 146.83, 73.42, 87.31, 73.42, 98.0, 73.42, 110.0, 73.42, 98.0, 73.42, 87.31, 73.42,
  82.41, 73.42, 58.27, 58.27, 116.54, 58.27, 65.41, 65.41, 130.81, 65.41, 55.0, 55.0, 110.0, 55.0,
  65.41, 73.42, 82.41, 87.31,
];

// Relentless D-Phrygian bassline (D2, Eb2, F2, C2, Bb1, A1) for Boss fight
const CARPENTER_BASS_BOSS: readonly number[] = [
  73.42, 73.42, 77.78, 73.42, 73.42, 87.31, 77.78, 73.42, 73.42, 73.42, 146.83, 77.78, 65.41, 65.41,
  58.27, 55.0, 73.42, 73.42, 77.78, 73.42, 98.0, 87.31, 77.78, 73.42, 58.27, 58.27, 65.41, 65.41,
  55.0, 58.27, 65.41, 77.78,
];

// Haunting Carpenter 16th-note arpeggio sent into Tape Echo (D minor)
const CARPENTER_ARP_TENSION: readonly (number | null)[] = [
  293.66, 220.0, 349.23, 220.0, 392.0, 220.0, 349.23, 220.0, 440.0, 220.0, 392.0, 220.0, 349.23,
  220.0, 329.63, 220.0, 293.66, 220.0, 466.16, 220.0, 440.0, 220.0, 349.23, 220.0, 329.63, 220.0,
  293.66, 261.63, 293.66, 329.63, 349.23, 440.0,
];

// Horde octave synth stabs (D3, Bb2, C3, A2)
const HORDE_OCTAVE_STABS: readonly (number | null)[] = [
  146.83,
  null,
  null,
  null,
  null,
  null,
  146.83,
  null,
  null,
  null,
  174.61,
  null,
  null,
  null,
  null,
  null,
  116.54,
  null,
  null,
  null,
  null,
  null,
  130.81,
  null,
  null,
  null,
  110.0,
  null,
  null,
  null,
  130.81,
  null,
];

// Relentless D-Phrygian (D-Eb-F-G-A-Bb-C) chainsaw saw-lead riff for Boss
const BOSS_PHRYGIAN_LEAD: readonly (number | null)[] = [
  293.66,
  null,
  311.13,
  null,
  349.23,
  null,
  311.13,
  null,
  293.66,
  null,
  null,
  261.63,
  233.08,
  null,
  220.0,
  null,
  293.66,
  null,
  311.13,
  null,
  392.0,
  null,
  349.23,
  null,
  311.13,
  null,
  293.66,
  null,
  466.16,
  null,
  440.0,
  null,
];

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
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

function safeStopNode(node: AudioScheduledSourceNode | null): void {
  if (!node) {
    return;
  }
  try {
    node.stop();
  } catch {
    // Ignore already-stopped source nodes
  }
}

/**
 * John Carpenter 80s Adaptive Darksynth & Layered Procedural Foley Engine for Toxic Commando.
 *
 * Lifecycle guardrails:
 * - Reuses a shared unlocked AudioContext when provided (NEVER closes a shared context).
 * - Gates every one-shot SFX, continuous AudioParam update, and sequencer/ambience timer tick on
 *   `ctx.state === "running"`.
 * - Anchors every `linearRampToValueAtTime()` with `cancelScheduledValues(now)` + `setValueAtTime(...)`.
 * - Disconnects all transient nodes via `disconnectOnEnded()`.
 * - Tears down all loops, FX buses, and master bus cleanly on visibility hide and `dispose()`.
 */
export class ToxicCommandoAudio {
  private ctx: AudioContext | null = null;
  private ownedContext = false;
  private masterGain: GainNode | null = null;

  // Lazy studio buses (only created while ctx.state === "running", torn down on hide/dispose)
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private tapeEchoInput: GainNode | null = null;
  private tapeEchoDelay: DelayNode | null = null;
  private tapeEchoFilter: BiquadFilterNode | null = null;
  private tapeEchoFeedback: GainNode | null = null;
  private tapeEchoReturn: GainNode | null = null;
  private gatedReverbFilter: BiquadFilterNode | null = null;
  private gatedReverbGain: GainNode | null = null;

  // Deterministic audio noise buffers
  private whiteNoiseBuffer: AudioBuffer | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;

  // Brooding continuous 80s darksynth drone pad (D1 / A1 detuned saws + slow LPF LFO)
  private droneOsc1: OscillatorNode | null = null;
  private droneOsc2: OscillatorNode | null = null;
  private droneLfo: OscillatorNode | null = null;
  private droneLfoGain: GainNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private droneGain: GainNode | null = null;
  private lastDroneState: MusicIntensityState | null = null;

  // Multi-harmonic Maverick V8 engine loop + wet mud-churn squelch layer
  private engineOsc: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private mudNoiseSource: AudioBufferSourceNode | null = null;
  private mudFilter: BiquadFilterNode | null = null;
  private mudGain: GainNode | null = null;
  private mudLfo: OscillatorNode | null = null;
  private mudLfoGain: GainNode | null = null;
  private engineWanted = false;
  private engineSpeedNorm = 0;
  private engineInMud = false;
  private engineRevBoost = 0;
  private lastEngineFreq: number | null = null;
  private lastEngineCutoff: number | null = null;
  private lastEngineGain: number | null = null;
  private lastMudCutoff: number | null = null;
  private lastMudGain: number | null = null;
  private lastMudLfoRate: number | null = null;

  // Continuous Pacific Northwest rain bed + occasional distant rolling thunder
  private rainSource: AudioBufferSourceNode | null = null;
  private rainPatterFilter: BiquadFilterNode | null = null;
  private rainWindFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private rainWanted = false;
  private rainDampened = false;
  private rainExplicitlyControlled = false;
  private lastRainGain: number | null = null;
  private thunderTimer: ReturnType<typeof setInterval> | null = null;

  private readonly getSharedContext: (() => AudioContext | null) | undefined;
  private readonly unsubscribeVisibility: () => void;
  private readonly scheduler: WebAudioLookaheadScheduler;

  private targetMusicState: MusicIntensityState = "silent";
  private activeMusicState: MusicIntensityState = "silent";
  private pageHidden = typeof document !== "undefined" ? document.hidden : false;
  private disposed = false;
  private lastSyncedHidden: boolean | null = null;
  private resumePending = false;
  private shotJitterIndex = 0;
  private lastZombieVocalTimeSec = -999;

  constructor(getSharedContext?: () => AudioContext | null) {
    this.getSharedContext = getSharedContext;
    this.scheduler = new WebAudioLookaheadScheduler({
      tickMs: 35,
      lookaheadSec: 0.16,
      stepDurationSec: STEP_DURATION_SEC,
      loopSteps: 64,
      canSchedule: () => this.targetMusicState !== "silent" && !this.pageHidden && !this.disposed,
      onStep: (ctx, stepTime, stepIndex) => {
        this.scheduleMusicStep(ctx, stepTime, stepIndex);
      },
    });

    this.unsubscribeVisibility = subscribeVisibilityChange((hidden) => {
      this.pageHidden = hidden;
      if (hidden) {
        this.suspendActiveLoopsForHide();
      } else {
        this.resumeActiveLoopsAfterShow();
      }
    });
  }

  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    if (ctx.state === "suspended") {
      this.requestContextResume(ctx);
    } else if (ctx.state === "running") {
      this.syncMasterGainIfNeeded();
      this.ensureBuses(ctx);
      if (this.targetMusicState !== "silent" && !this.pageHidden) {
        this.syncDronePad(ctx, this.activeMusicState);
        if (!this.scheduler.isRunning) {
          this.scheduler.start(ctx, false);
        }
      }
      if (this.rainWanted && !this.pageHidden) {
        this.syncRainNodes(ctx);
      }
      if (this.engineWanted && !this.pageHidden) {
        this.setEngineLoop(true, this.engineSpeedNorm, this.engineInMud, this.engineRevBoost);
      }
    }
  }

  /**
   * Sets the 4-state bar-synced John Carpenter adaptive darksynth score intensity.
   * Transitions between active states quantize cleanly on the beat boundary while preserving
   * master 116 BPM clock phase; entering/leaving `"silent"` applies immediately.
   */
  setMusicIntensity(state: MusicIntensityState): void {
    const wasSilent = this.targetMusicState === "silent";
    this.targetMusicState = state;

    if (!this.rainExplicitlyControlled) {
      this.rainWanted = state !== "silent";
      this.rainDampened = state === "hub";
    }

    if (state === "silent" || this.pageHidden || this.disposed) {
      if (state === "silent") {
        this.activeMusicState = "silent";
      }
      this.scheduler.stop();
      this.stopDronePadNodes();
      if (!this.rainWanted || this.pageHidden || this.disposed) {
        this.stopRainNodes();
      }
      return;
    }

    if (wasSilent || this.activeMusicState === "silent") {
      this.activeMusicState = state;
    }

    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== "running") {
      this.scheduler.stop();
      return;
    }

    this.syncMasterGainIfNeeded();
    this.ensureBuses(ctx);
    this.syncDronePad(ctx, state);
    if (this.rainWanted) {
      this.syncRainNodes(ctx);
    }
    if (!this.scheduler.isRunning) {
      this.scheduler.start(ctx, false);
    }
  }

  /**
   * Backwards-compatible wrapper mapping legacy `"calm"` intensity to `"explore"` and
   * delegating directly to `setMusicIntensity()`.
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
   * Controls continuous Pacific Northwest storm rain bed & occasional distant rolling thunder.
   */
  setRainAmbience(active: boolean, dampened = false): void {
    this.rainExplicitlyControlled = true;
    this.rainWanted = active;
    this.rainDampened = dampened;

    if (!active || this.pageHidden || this.disposed) {
      this.stopRainNodes();
      return;
    }

    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    this.ensureBuses(ctx);
    this.syncRainNodes(ctx);
  }

  /**
   * Convenience per-frame sync for continuous audio layers (adaptive score, Maverick V8 + mud,
   * and storm rain ambience) from the scene controller.
   */
  syncContinuous(state: ContinuousAudioState): void {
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
  }

  setEngineLoop(active: boolean, speedNorm: number, inMud: boolean, revBoost = 0): void {
    this.engineWanted = active;
    this.engineSpeedNorm = clamp(Number.isFinite(speedNorm) ? speedNorm : 0, 0, 1);
    this.engineInMud = inMud;
    this.engineRevBoost = clamp(Number.isFinite(revBoost) ? revBoost : 0, 0, 1);

    if (!active || this.pageHidden || this.disposed) {
      this.stopEngineLoopNodes();
      return;
    }

    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const bus = this.ensureBuses(ctx).sfx;

    if (!this.engineOsc || !this.engineOsc2 || !this.engineFilter || !this.engineGain) {
      const osc = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = "sawtooth";
      osc2.type = "triangle";
      filter.type = "lowpass";
      osc.frequency.setValueAtTime(46, ctx.currentTime);
      osc2.frequency.setValueAtTime(69, ctx.currentTime);
      filter.frequency.setValueAtTime(220, ctx.currentTime);
      filter.Q.setValueAtTime(2.6, ctx.currentTime);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);

      osc.connect(filter);
      osc2.connect(filter);
      filter.connect(gain);
      gain.connect(bus);
      osc.start(ctx.currentTime);
      osc2.start(ctx.currentTime);

      this.engineOsc = osc;
      this.engineOsc2 = osc2;
      this.engineFilter = filter;
      this.engineGain = gain;
    }

    const now = ctx.currentTime;
    const effectiveThrottle = Math.max(this.engineSpeedNorm, this.engineRevBoost);
    const baseFreq = this.engineInMud ? 42 + effectiveThrottle * 48 : 48 + effectiveThrottle * 87;
    const cutoff = this.engineInMud ? 145 + effectiveThrottle * 115 : 210 + effectiveThrottle * 410;
    const targetGain = this.engineInMud
      ? 0.13 + effectiveThrottle * 0.04
      : 0.08 + effectiveThrottle * 0.075;

    if (this.lastEngineFreq === null || Math.abs(baseFreq - this.lastEngineFreq) >= 0.002) {
      rampParamSmooth(this.engineOsc.frequency, baseFreq, now, 0.08);
      rampParamSmooth(this.engineOsc2.frequency, baseFreq * 1.495, now, 0.08);
      this.lastEngineFreq = baseFreq;
    }
    if (this.lastEngineCutoff === null || Math.abs(cutoff - this.lastEngineCutoff) >= 0.002) {
      rampParamSmooth(this.engineFilter.frequency, cutoff, now, 0.08);
      this.lastEngineCutoff = cutoff;
    }
    if (this.lastEngineGain === null || Math.abs(targetGain - this.lastEngineGain) >= 0.002) {
      rampParamSmooth(this.engineGain.gain, targetGain, now, 0.08);
      this.lastEngineGain = targetGain;
    }

    // Wet mud-churn squelch noise layer when vehicle is churning through mud
    const mudActive = this.engineInMud && this.engineSpeedNorm > 0.05;
    if (mudActive) {
      this.syncMudSquelchNodes(ctx, bus, now);
    } else {
      this.stopMudLoopNodes();
    }
  }

  handleEvents(events: readonly SimEvent[]): void {
    // Deduplicate stacked simultaneous hits/kills/explosions in a single tick (e.g. 6-pellet shotgun / AoE)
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

  playUiMove(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 320, 440, 0.045, 0.08, "triangle", 0);
  }

  playUiConfirm(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 293.66, 440, 0.08, 0.12, "sawtooth", 0);
    this.scheduleTone(ctx, 587.33, 587.33, 0.13, 0.1, "triangle", 0.055);
  }

  playUiBack(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 349.23, 220, 0.09, 0.11, "triangle", 0);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.resumePending = false;
    this.targetMusicState = "silent";
    this.activeMusicState = "silent";
    this.engineWanted = false;
    this.rainWanted = false;
    this.scheduler.stop();
    this.scheduler.reset();
    this.stopDronePadNodes();
    this.stopEngineLoopNodes();
    this.stopRainNodes();
    this.disposeBuses();
    this.unsubscribeVisibility();

    if (this.masterGain) {
      this.masterGain.disconnect();
      this.masterGain = null;
    }
    this.whiteNoiseBuffer = null;
    this.pinkNoiseBuffer = null;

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
        this.playTurretFire();
        break;
      case "reload-start":
        this.playReload();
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
        this.playBossAttack(event.kind);
        break;
      case "zombie-vocal":
        this.playZombieVocal(event.kind);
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
        this.playExplosion(event.kind);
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
    }
  }

  private nextShotJitter(): number {
    const factor = SHOT_JITTER_CYCLE[this.shotJitterIndex % SHOT_JITTER_CYCLE.length] ?? 1.0;
    this.shotJitterIndex += 1;
    return factor;
  }

  private playWeaponFire(weapon: WeaponId): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const jitter = this.nextShotJitter();
    const noise = this.getWhiteNoiseBuffer(ctx);

    if (weapon === "assault-rifle") {
      // 1. Sub-bass chest punch (120 -> 42 Hz)
      this.scheduleTone(ctx, 120 * jitter, 42, 0.08, 0.26, "triangle", 0);
      // 2. Crisp mechanical bolt transient click
      this.scheduleTone(ctx, 3200 * jitter, 1380, 0.02, 0.09, "square", 0.012);
      // 3. Bandpass gunpowder crack (1400 Hz)
      this.scheduleNoiseBurst(ctx, noise, now, {
        filterType: "bandpass",
        freqStart: 1400 * jitter,
        freqEnd: 520,
        q: 1.3,
        peak: 0.28,
        dur: 0.075,
      });
      // 4. Outdoor Pacific Northwest slapback tail
      this.scheduleNoiseBurst(ctx, noise, now + 0.055, {
        filterType: "lowpass",
        freqStart: 940,
        freqEnd: 240,
        q: 0.9,
        peak: 0.09,
        dur: 0.14,
      });
      return;
    }

    if (weapon === "holo-shotgun") {
      // 1. Massive 12ga low-end boom (95 -> 30 Hz)
      this.scheduleTone(ctx, 95 * jitter, 30, 0.23, 0.36, "sine", 0);
      this.scheduleTone(ctx, 138 * jitter, 38, 0.19, 0.22, "sawtooth", 0);
      // 2. Wide broadband blast burst
      this.scheduleNoiseBurst(ctx, noise, now, {
        filterType: "lowpass",
        freqStart: 3200 * jitter,
        freqEnd: 190,
        q: 0.9,
        peak: 0.4,
        dur: 0.26,
      });
      // 3. Metallic chamber rattle
      this.scheduleNoiseBurst(ctx, noise, now + 0.055, {
        filterType: "bandpass",
        freqStart: 2600,
        freqEnd: 1400,
        q: 3.2,
        peak: 0.13,
        dur: 0.065,
      });
      this.scheduleTone(ctx, 480, 310, 0.05, 0.08, "square", 0.22);
      return;
    }

    // Flamethrower: pressurized roaring combustion + low thermal rumble + bright pilot hiss
    this.scheduleNoiseBurst(ctx, noise, now, {
      filterType: "bandpass",
      freqStart: 1250 * jitter,
      freqEnd: 380,
      q: 1.5,
      peak: 0.23,
      dur: 0.17,
    });
    this.scheduleNoiseBurst(ctx, this.getPinkNoiseBuffer(ctx), now, {
      filterType: "lowpass",
      freqStart: 270,
      freqEnd: 120,
      q: 1.0,
      peak: 0.17,
      dur: 0.16,
    });
    this.scheduleTone(ctx, 68 * jitter, 52, 0.14, 0.11, "sawtooth", 0);
    this.scheduleNoiseBurst(ctx, noise, now + 0.03, {
      filterType: "highpass",
      freqStart: 4800,
      freqEnd: 3600,
      q: 1.2,
      peak: 0.065,
      dur: 0.11,
    });
  }

  private playTurretFire(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const jitter = this.nextShotJitter();
    const noise = this.getWhiteNoiseBuffer(ctx);

    // Heavy staggered .50-cal industrial thump + brass feed-chute clatter
    this.scheduleTone(ctx, 118 * jitter, 36, 0.11, 0.28, "sawtooth", 0);
    this.scheduleTone(ctx, 108 * jitter, 40, 0.095, 0.22, "square", 0.032);
    this.scheduleNoiseBurst(ctx, noise, now, {
      filterType: "lowpass",
      freqStart: 2100 * jitter,
      freqEnd: 260,
      q: 1.1,
      peak: 0.29,
      dur: 0.115,
    });
    this.scheduleNoiseBurst(ctx, noise, now + 0.025, {
      filterType: "bandpass",
      freqStart: 3400,
      freqEnd: 2100,
      q: 4.0,
      peak: 0.12,
      dur: 0.045,
    });
  }

  private playReload(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 640, 340, 0.05, 0.095, "square", 0);
    this.scheduleTone(ctx, 380, 720, 0.06, 0.1, "triangle", 0.12);
  }

  playReloadShell(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    // Crisp metallic 12ga brass shell insertion & magazine tube latch click
    this.scheduleTone(ctx, 980, 1420, 0.032, 0.095, "triangle", 0);
    this.scheduleTone(ctx, 1850, 760, 0.04, 0.085, "square", 0.028);
    this.scheduleNoiseBurst(ctx, this.getWhiteNoiseBuffer(ctx), ctx.currentTime + 0.022, {
      filterType: "bandpass",
      freqStart: 3200,
      freqEnd: 1600,
      q: 3.5,
      peak: 0.09,
      dur: 0.032,
    });
  }

  private playReloadStage(
    weapon: WeaponId,
    stage: "mag-out" | "mag-in" | "bolt-rack" | "pump-rack" | "tank-hiss",
  ): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const noise = this.getWhiteNoiseBuffer(ctx);

    switch (stage) {
      case "mag-out": {
        // Metallic latch click + hollow downward polymer slide
        this.scheduleTone(ctx, 1220, 680, 0.032, 0.1, "square", 0);
        this.scheduleNoiseBurst(ctx, noise, now + 0.02, {
          filterType: "bandpass",
          freqStart: 1680,
          freqEnd: 760,
          q: 2.6,
          peak: 0.11,
          dur: 0.085,
        });
        this.scheduleTone(ctx, 360, 190, 0.075, 0.075, "triangle", 0.03);
        break;
      }
      case "mag-in": {
        // Solid polymer slap + crisp upward mag-catch lock click
        const pitch = weapon === "flamethrower" ? 0.85 : 1.0;
        this.scheduleTone(ctx, 235 * pitch, 95 * pitch, 0.065, 0.14, "triangle", 0);
        this.scheduleNoiseBurst(ctx, noise, now, {
          filterType: "lowpass",
          freqStart: 1100,
          freqEnd: 280,
          q: 1.4,
          peak: 0.12,
          dur: 0.045,
        });
        this.scheduleTone(ctx, 920 * pitch, 1580 * pitch, 0.038, 0.11, "square", 0.045);
        break;
      }
      case "bolt-rack": {
        // Metallic spring slide-back + sharp bolt-release clack
        this.scheduleNoiseBurst(ctx, noise, now, {
          filterType: "bandpass",
          freqStart: 3250,
          freqEnd: 1950,
          q: 3.4,
          peak: 0.12,
          dur: 0.075,
        });
        this.scheduleTone(ctx, 680, 1120, 0.055, 0.08, "sawtooth", 0.01);
        this.scheduleTone(ctx, 1880, 740, 0.042, 0.13, "square", 0.085);
        this.scheduleTone(ctx, 420, 190, 0.05, 0.11, "triangle", 0.088);
        break;
      }
      case "pump-rack": {
        // Iconic dual-beat shotgun CHK-CHK! forend rack
        this.scheduleNoiseBurst(ctx, noise, now, {
          filterType: "bandpass",
          freqStart: 2550,
          freqEnd: 1450,
          q: 3.0,
          peak: 0.14,
          dur: 0.06,
        });
        this.scheduleTone(ctx, 520, 310, 0.05, 0.11, "square", 0.006);
        this.scheduleNoiseBurst(ctx, noise, now + 0.115, {
          filterType: "bandpass",
          freqStart: 3200,
          freqEnd: 1850,
          q: 3.2,
          peak: 0.15,
          dur: 0.058,
        });
        this.scheduleTone(ctx, 640, 980, 0.048, 0.12, "square", 0.12);
        break;
      }
      case "tank-hiss": {
        // Pressurized pneumatic gas hiss + heavy steel latch clunk
        this.scheduleNoiseBurst(ctx, noise, now, {
          filterType: "highpass",
          freqStart: 4200,
          freqEnd: 2400,
          q: 1.5,
          peak: 0.15,
          dur: 0.28,
        });
        this.scheduleTone(ctx, 215, 78, 0.09, 0.15, "sawtooth", 0.17);
        this.scheduleTone(ctx, 940, 420, 0.045, 0.1, "square", 0.185);
        break;
      }
    }
  }

  private playRangeTargetHit(headshot: boolean, streak: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const noise = this.getWhiteNoiseBuffer(ctx);

    // Sharp lead-on-steel bullet ping transient
    this.scheduleNoiseBurst(ctx, noise, now, {
      filterType: "bandpass",
      freqStart: headshot ? 4600 : 3800,
      freqEnd: 1800,
      q: 4.0,
      peak: 0.13,
      dur: 0.025,
    });

    if (headshot) {
      // Bright ascending pitch-scaled resonant steel TING! scaling gently with streak
      const streakMult = 1 + clamp(streak - 1, 0, 10) * 0.045;
      this.scheduleTone(ctx, 1650 * streakMult, 1635 * streakMult, 0.46, 0.16, "sine", 0);
      this.scheduleTone(ctx, 3420 * streakMult, 3390 * streakMult, 0.34, 0.11, "triangle", 0.004);
      this.scheduleTone(ctx, 5180 * streakMult, 5120 * streakMult, 0.22, 0.055, "sine", 0.008);
    } else {
      // Resonant inharmonic steel body ring (1150 Hz + 2380 Hz)
      this.scheduleTone(ctx, 1150, 1138, 0.36, 0.14, "sine", 0);
      this.scheduleTone(ctx, 2380, 2350, 0.25, 0.09, "triangle", 0.004);
    }
  }

  private playHubInteract(station: "barracks" | "locker" | "ammo" | "maverick"): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const noise = this.getWhiteNoiseBuffer(ctx);

    switch (station) {
      case "barracks":
        // Crisp 80s tactical CRT terminal beep sequence
        this.scheduleTone(ctx, 880, 880, 0.06, 0.11, "square", 0);
        this.scheduleTone(ctx, 1318.5, 1318.5, 0.1, 0.1, "triangle", 0.065);
        break;
      case "locker":
        // Heavy armory steel locker latch clack + tactical chime
        this.scheduleNoiseBurst(ctx, noise, now, {
          filterType: "bandpass",
          freqStart: 2200,
          freqEnd: 980,
          q: 3.0,
          peak: 0.14,
          dur: 0.065,
        });
        this.scheduleTone(ctx, 320, 180, 0.06, 0.12, "square", 0);
        this.scheduleTone(ctx, 440, 660, 0.09, 0.1, "triangle", 0.055);
        break;
      case "ammo":
        // Ammo crate steel clasp + fresh brass top-off chime
        this.scheduleTone(ctx, 1480, 880, 0.04, 0.11, "square", 0);
        this.scheduleNoiseBurst(ctx, noise, now + 0.02, {
          filterType: "bandpass",
          freqStart: 3600,
          freqEnd: 1900,
          q: 3.8,
          peak: 0.1,
          dur: 0.05,
        });
        this.scheduleTone(ctx, 660, 990, 0.11, 0.11, "triangle", 0.05);
        break;
      case "maverick":
        // Throaty V8 Maverick inspection rev burst
        this.scheduleFilteredSfxTone(ctx, 54, 132, 0.24, 0.2, "sawtooth", 240, 680, 0);
        this.scheduleFilteredSfxTone(ctx, 81, 198, 0.24, 0.14, "triangle", 320, 760, 0);
        this.scheduleFilteredSfxTone(ctx, 132, 58, 0.34, 0.18, "sawtooth", 640, 200, 0.22);
        this.scheduleNoiseBurst(ctx, this.getPinkNoiseBuffer(ctx), now + 0.05, {
          filterType: "lowpass",
          freqStart: 420,
          freqEnd: 150,
          q: 1.4,
          peak: 0.14,
          dur: 0.42,
        });
        break;
    }
  }

  private playFortificationBuilt(kind: FortificationKind): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const noise = this.getWhiteNoiseBuffer(ctx);

    if (kind === "barbed-wire") {
      // Steel stake slam + razor-wire metallic spring stretch
      this.scheduleTone(ctx, 165, 58, 0.14, 0.2, "sawtooth", 0);
      this.scheduleNoiseBurst(ctx, noise, now + 0.04, {
        filterType: "bandpass",
        freqStart: 3600,
        freqEnd: 1600,
        q: 4.2,
        peak: 0.14,
        dur: 0.18,
      });
      this.scheduleTone(ctx, 980, 620, 0.12, 0.09, "triangle", 0.08);
      return;
    }

    if (kind === "shock-coil") {
      // Heavy hydraulic power-up + Tesla coil high-voltage hum
      this.scheduleTone(ctx, 120, 480, 0.28, 0.17, "sawtooth", 0);
      this.scheduleTone(ctx, 240, 720, 0.26, 0.11, "triangle", 0.04);
      this.scheduleNoiseBurst(ctx, noise, now + 0.14, {
        filterType: "highpass",
        freqStart: 3400,
        freqEnd: 1800,
        q: 2.2,
        peak: 0.16,
        dur: 0.18,
      });
      return;
    }

    // auto-turret: hydraulic servo lock + twin targeting chime
    this.scheduleTone(ctx, 185, 420, 0.18, 0.17, "sawtooth", 0);
    this.scheduleNoiseBurst(ctx, noise, now + 0.12, {
      filterType: "bandpass",
      freqStart: 2400,
      freqEnd: 1100,
      q: 3.0,
      peak: 0.13,
      dur: 0.06,
    });
    this.scheduleTone(ctx, 1046.5, 1046.5, 0.07, 0.1, "square", 0.16);
    this.scheduleTone(ctx, 1396.9, 1396.9, 0.1, 0.1, "triangle", 0.24);
  }

  private playBossAttack(
    kind: "slam-windup" | "slam-impact" | "charge-roar" | "charge-crash",
  ): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const noise = this.getWhiteNoiseBuffer(ctx);
    const pink = this.getPinkNoiseBuffer(ctx);

    switch (kind) {
      case "slam-windup":
        this.scheduleFormantVoice(ctx, {
          startFreq: 72,
          endFreq: 126,
          dur: 0.42,
          volume: 0.22,
          f1Start: 320,
          f1End: 640,
          f2Start: 680,
          f2End: 1120,
        });
        this.scheduleTone(ctx, 54, 88, 0.4, 0.18, "triangle", 0);
        break;
      case "slam-impact":
        // Earthquake ground-slam boom
        this.scheduleTone(ctx, 98, 24, 0.62, 0.4, "sine", 0);
        this.scheduleTone(ctx, 128, 30, 0.52, 0.28, "sawtooth", 0);
        this.scheduleNoiseBurst(ctx, pink, now, {
          filterType: "lowpass",
          freqStart: 980,
          freqEnd: 72,
          q: 1.0,
          peak: 0.42,
          dur: 0.64,
        });
        this.scheduleNoiseBurst(ctx, noise, now, {
          filterType: "bandpass",
          freqStart: 1900,
          freqEnd: 420,
          q: 1.6,
          peak: 0.22,
          dur: 0.14,
        });
        break;
      case "charge-roar":
        // Ferocious Slob bull-rush bellow
        this.scheduleFormantVoice(ctx, {
          startFreq: 86,
          endFreq: 48,
          dur: 0.58,
          volume: 0.28,
          f1Start: 420,
          f1End: 240,
          f2Start: 920,
          f2End: 460,
        });
        this.scheduleTone(ctx, 64, 42, 0.56, 0.24, "sawtooth", 0.02);
        this.scheduleNoiseBurst(ctx, pink, now, {
          filterType: "bandpass",
          freqStart: 620,
          freqEnd: 240,
          q: 2.0,
          peak: 0.18,
          dur: 0.46,
        });
        break;
      case "charge-crash":
        // Heavy concrete/steel bull-rush crash
        this.scheduleTone(ctx, 124, 32, 0.42, 0.34, "sawtooth", 0);
        this.scheduleNoiseBurst(ctx, noise, now, {
          filterType: "bandpass",
          freqStart: 1650,
          freqEnd: 260,
          q: 1.2,
          peak: 0.36,
          dur: 0.36,
        });
        this.scheduleTone(ctx, 520, 210, 0.12, 0.14, "square", 0.02);
        break;
    }
  }

  private playZombieVocal(kind: EnemyKind): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Rate-limit horde vocalizations so swarms sound terrifying without audio-graph spam
    if (kind !== "slob-boss" && now - this.lastZombieVocalTimeSec < ZOMBIE_VOCAL_COOLDOWN_SEC) {
      return;
    }
    this.lastZombieVocalTimeSec = now;

    const jitter = this.nextShotJitter();

    if (kind === "sprinter") {
      // Screechy feral Sprinter hiss/shriek
      this.scheduleFormantVoice(ctx, {
        startFreq: 255 * jitter,
        endFreq: 195 * jitter,
        dur: 0.26,
        volume: 0.17,
        f1Start: 680,
        f1End: 940,
        f2Start: 1580,
        f2End: 1180,
      });
      this.scheduleNoiseBurst(ctx, this.getWhiteNoiseBuffer(ctx), now, {
        filterType: "highpass",
        freqStart: 2900,
        freqEnd: 1700,
        q: 1.6,
        peak: 0.1,
        dur: 0.18,
      });
      return;
    }

    if (kind === "spitter") {
      // Bubbling toxic Spitter gurgle
      this.scheduleFormantVoice(ctx, {
        startFreq: 158 * jitter,
        endFreq: 114 * jitter,
        dur: 0.36,
        volume: 0.18,
        f1Start: 420,
        f1End: 780,
        f2Start: 940,
        f2End: 540,
      });
      this.scheduleNoiseBurst(ctx, this.getWhiteNoiseBuffer(ctx), now + 0.02, {
        filterType: "bandpass",
        freqStart: 860,
        freqEnd: 340,
        q: 4.5,
        peak: 0.12,
        dur: 0.24,
      });
      return;
    }

    if (kind === "slob-boss") {
      // Deep terrifying Slob Boss roar
      this.scheduleFormantVoice(ctx, {
        startFreq: 62 * jitter,
        endFreq: 38 * jitter,
        dur: 0.72,
        volume: 0.3,
        f1Start: 350,
        f1End: 185,
        f2Start: 740,
        f2End: 410,
      });
      this.scheduleTone(ctx, 92 * jitter, 56 * jitter, 0.68, 0.18, "sawtooth", 0.02);
      return;
    }

    // Roamer / Nuker: guttural undead groan/snarl sweeping 320–950 Hz
    const isNuker = kind === "nuker";
    this.scheduleFormantVoice(ctx, {
      startFreq: (isNuker ? 76 : 94) * jitter,
      endFreq: (isNuker ? 52 : 64) * jitter,
      dur: isNuker ? 0.44 : 0.36,
      volume: isNuker ? 0.2 : 0.16,
      f1Start: isNuker ? 340 : 410,
      f1End: 320,
      f2Start: 920,
      f2End: 610,
    });
  }

  private playMeleeSwing(hitCount: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const noise = this.getWhiteNoiseBuffer(ctx);

    // Heavy Wonderboy wooden air whoosh
    this.scheduleNoiseBurst(ctx, noise, now, {
      filterType: "bandpass",
      freqStart: 620,
      freqEnd: 175,
      q: 2.2,
      peak: 0.2,
      dur: 0.155,
    });
    if (hitCount > 0) {
      // Blunt body impact + wet bone/gore crunch
      this.scheduleTone(ctx, 195, 48, 0.13, 0.26, "sawtooth", 0.018);
      this.scheduleNoiseBurst(ctx, noise, now + 0.018, {
        filterType: "bandpass",
        freqStart: 940,
        freqEnd: 360,
        q: 2.4,
        peak: 0.24,
        dur: 0.095,
      });
      this.scheduleNoiseBurst(ctx, noise, now + 0.022, {
        filterType: "highpass",
        freqStart: 2500,
        freqEnd: 1600,
        q: 1.5,
        peak: 0.16,
        dur: 0.036,
      });
      this.scheduleTone(ctx, 1360, 560, 0.055, 0.12, "triangle", 0.024);
    }
  }

  private playEnemyHit(crit: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const noise = this.getWhiteNoiseBuffer(ctx);

    if (crit) {
      // Wet headshot crit pop + juicy skull crunch + crisp crit chime
      this.scheduleNoiseBurst(ctx, noise, now, {
        filterType: "bandpass",
        freqStart: 1180,
        freqEnd: 360,
        q: 2.2,
        peak: 0.2,
        dur: 0.075,
      });
      this.scheduleNoiseBurst(ctx, noise, now + 0.008, {
        filterType: "highpass",
        freqStart: 3100,
        freqEnd: 1900,
        q: 1.6,
        peak: 0.14,
        dur: 0.028,
      });
      this.scheduleTone(ctx, 1320, 1860, 0.07, 0.14, "triangle", 0.006);
    } else {
      // Meaty muted body thwack
      this.scheduleNoiseBurst(ctx, noise, now, {
        filterType: "lowpass",
        freqStart: 760,
        freqEnd: 260,
        q: 1.2,
        peak: 0.12,
        dur: 0.045,
      });
      this.scheduleTone(ctx, 215, 92, 0.045, 0.09, "triangle", 0);
    }
  }

  private playEnemyKilled(roadkill: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (roadkill) {
      this.scheduleTone(ctx, 190, 52, 0.16, 0.24, "sawtooth", 0);
      this.scheduleNoiseBurst(ctx, this.getWhiteNoiseBuffer(ctx), ctx.currentTime, {
        filterType: "lowpass",
        freqStart: 1300,
        freqEnd: 260,
        q: 1.5,
        peak: 0.22,
        dur: 0.14,
      });
    } else {
      this.scheduleTone(ctx, 220, 95, 0.11, 0.12, "sawtooth", 0);
    }
  }

  private playExplosion(kind: "barrel" | "grenade" | "fireball" | "nuker" | "nest" | "gate"): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const heavy = kind === "gate" || kind === "nest" || kind === "barrel";
    this.scheduleNoiseBurst(ctx, this.getWhiteNoiseBuffer(ctx), now, {
      filterType: "lowpass",
      freqStart: heavy ? 1600 : 1200,
      freqEnd: 110,
      q: 0.9,
      peak: heavy ? 0.42 : 0.34,
      dur: heavy ? 0.55 : 0.38,
    });
    this.scheduleTone(ctx, heavy ? 115 : 135, 32, heavy ? 0.48 : 0.32, 0.32, "sawtooth", 0);
  }

  private playEmpBlast(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 1240, 88, 0.36, 0.24, "sawtooth", 0);
    this.scheduleTone(ctx, 640, 1480, 0.14, 0.14, "sine", 0.03);
    this.scheduleNoiseBurst(ctx, this.getWhiteNoiseBuffer(ctx), ctx.currentTime, {
      filterType: "highpass",
      freqStart: 2200,
      freqEnd: 700,
      q: 2.2,
      peak: 0.2,
      dur: 0.26,
    });
  }

  private playWinchTick(pullingGate: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(
      ctx,
      pullingGate ? 185 : 320,
      pullingGate ? 130 : 250,
      0.07,
      0.12,
      "square",
      0,
    );
    if (pullingGate) {
      this.scheduleTone(ctx, 95, 72, 0.12, 0.14, "sawtooth", 0.02);
    }
  }

  private playVehicleToggle(entered: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, entered ? 130 : 180, entered ? 210 : 85, 0.12, 0.16, "triangle", 0);
  }

  private playPickupCrate(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 440, 587.33, 0.08, 0.13, "triangle", 0);
    this.scheduleTone(ctx, 587.33, 880, 0.12, 0.13, "sine", 0.075);
  }

  private playSkillUsed(classId: CommandoClassId): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (classId === "strike") {
      this.scheduleTone(ctx, 320, 740, 0.16, 0.18, "sawtooth", 0);
    } else if (classId === "operator") {
      this.scheduleTone(ctx, 520, 1040, 0.12, 0.14, "triangle", 0);
      this.scheduleTone(ctx, 780, 1280, 0.14, 0.12, "sine", 0.08);
    } else if (classId === "medic") {
      this.scheduleTone(ctx, 392, 587.33, 0.16, 0.16, "sine", 0);
      this.scheduleTone(ctx, 587.33, 783.99, 0.22, 0.15, "sine", 0.1);
    } else {
      this.scheduleTone(ctx, 260, 920, 0.18, 0.16, "square", 0);
    }
  }

  private playPlayerHurt(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 150, 58, 0.14, 0.22, "sawtooth", 0);
  }

  private playBossSpawned(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    // Ominous John Carpenter brass horror swell + sub-octave monster growl + distant thunder
    this.scheduleTone(ctx, 110, 103.83, 0.68, 0.26, "sawtooth", 0);
    this.scheduleTone(ctx, 146.83, 138.59, 0.68, 0.2, "sawtooth", 0.04);
    this.scheduleTone(ctx, 73.42, 55, 0.74, 0.24, "triangle", 0);
    this.scheduleFormantVoice(ctx, {
      startFreq: 56,
      endFreq: 38,
      dur: 0.78,
      volume: 0.24,
      f1Start: 380,
      f1End: 190,
      f2Start: 760,
      f2End: 420,
    });
    this.triggerDistantThunder(ctx, 0.18);
  }

  private playExtractionStarted(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 587.33, 880, 0.15, 0.16, "triangle", 0);
    this.scheduleTone(ctx, 587.33, 880, 0.15, 0.16, "triangle", 0.2);
  }

  private playMissionEnd(victory: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (victory) {
      this.scheduleTone(ctx, 293.66, 293.66, 0.14, 0.16, "sawtooth", 0);
      this.scheduleTone(ctx, 440, 440, 0.14, 0.16, "sawtooth", 0.12);
      this.scheduleTone(ctx, 587.33, 587.33, 0.16, 0.16, "triangle", 0.24);
      this.scheduleTone(ctx, 880, 880, 0.42, 0.18, "triangle", 0.36);
    } else {
      this.scheduleTone(ctx, 293.66, 261.63, 0.22, 0.18, "sawtooth", 0);
      this.scheduleTone(ctx, 233.08, 196, 0.25, 0.17, "sawtooth", 0.2);
      this.scheduleTone(ctx, 146.83, 98, 0.45, 0.18, "triangle", 0.42);
    }
  }

  // ============================================================================
  // John Carpenter 116 BPM 4-State Adaptive Darksynth Sequencer
  // ============================================================================

  private scheduleMusicStep(ctx: AudioContext, stepTime: number, stepIndex: number): void {
    if (!this.masterGain || ctx.state !== "running" || this.targetMusicState === "silent") {
      return;
    }
    this.syncMasterGainIfNeeded();
    this.ensureBuses(ctx);

    // Quantize adaptive state transitions cleanly onto the quarter-note beat boundary
    if (this.activeMusicState !== this.targetMusicState && stepIndex % 4 === 0) {
      this.activeMusicState = this.targetMusicState;
      this.syncDronePad(ctx, this.activeMusicState);
    }

    const state = this.activeMusicState;
    if (state === "silent") {
      return;
    }

    const barStep = stepIndex % 16;

    if (state === "hub") {
      // Sparse eerie D-minor pentatonic bell arpeggio into Analog Tape Echo
      const bellFreq = HUB_BELL_ARP[stepIndex % HUB_BELL_ARP.length];
      if (bellFreq) {
        this.scheduleHorrorBellArp(ctx, bellFreq, stepTime, 0.36, 0.24, 1750, 0.65);
      }
      // Deep atmospheric heartbeat pulse on bar downbeats
      if (barStep === 0) {
        this.scheduleProphetBass(ctx, 36.71, stepTime, 0.52, 0.32, 220, 95);
      }
      return;
    }

    if (state === "explore") {
      // Pulsing 8th-note Prophet-5 dual-detuned bassline (D2-D2-F2-G2-A2-G2-F2-E2)
      const bassFreq = CARPENTER_BASS_EXPLORE[stepIndex % CARPENTER_BASS_EXPLORE.length];
      if (bassFreq) {
        this.scheduleProphetBass(ctx, bassFreq, stepTime, 0.21, 0.38, 620, 145);
      }
      // Eerie tape-echo synth arpeggio on alternating 16ths
      if (stepIndex % 2 === 0) {
        const arpFreq = CARPENTER_ARP_TENSION[stepIndex % CARPENTER_ARP_TENSION.length];
        if (arpFreq) {
          this.scheduleHorrorBellArp(ctx, arpFreq, stepTime, 0.22, 0.22, 1650, 0.55);
        }
      }
      // Subtle tense pulse kick on 1 & 3 + soft 8th hat tick
      if (barStep === 0 || barStep === 8) {
        this.scheduleLinnKick(ctx, stepTime, 0.34);
      }
      if (stepIndex % 2 === 0) {
        this.scheduleHiHat(ctx, stepTime, false, 0.08);
      }
      return;
    }

    if (state === "horde") {
      // Full driving 16th-note Prophet-5 bassline
      const bassFreq = CARPENTER_BASS_HORDE[stepIndex % CARPENTER_BASS_HORDE.length];
      if (bassFreq) {
        this.scheduleProphetBass(ctx, bassFreq, stepTime, 0.125, 0.44, 1180, 165);
      }
      // Driving 16th Carpenter arpeggio w/ Tape Echo
      const arpFreq = CARPENTER_ARP_TENSION[stepIndex % CARPENTER_ARP_TENSION.length];
      if (arpFreq) {
        this.scheduleHorrorBellArp(ctx, arpFreq, stepTime, 0.12, 0.21, 2100, 0.42);
      }
      // Octave synth stabs
      const stabFreq = HORDE_OCTAVE_STABS[stepIndex % HORDE_OCTAVE_STABS.length];
      if (stabFreq) {
        this.scheduleOctaveStab(ctx, stabFreq, stepTime, 0.24, 0.22, 1750);
      }
      // Punching 80s LinnDrum/DMX kick (beats 1 & 3 + pickup on 10)
      if (barStep === 0 || barStep === 8 || barStep === 10) {
        this.scheduleLinnKick(ctx, stepTime, 0.58);
      }
      // Explosive gated-reverb snare on beats 2 & 4
      if (barStep === 4 || barStep === 12) {
        this.scheduleGatedSnare(ctx, stepTime, 0.52);
      }
      // Crisp 16th closed hi-hats (with accented off-beat open hat)
      this.scheduleHiHat(ctx, stepTime, barStep % 4 === 2, barStep % 2 === 0 ? 0.15 : 0.095);
      // 80s descending gated tom fill on last 4 steps of bar 4
      if (stepIndex >= 60) {
        const tomFreq =
          stepIndex === 60 ? 220 : stepIndex === 61 ? 175 : stepIndex === 62 ? 140 : 108;
        this.scheduleGatedTom(ctx, stepTime, tomFreq, 0.44);
      }
      return;
    }

    // "boss": relentless heavy D-Phrygian chainsaw saw-lead + double-time industrial drums + sub-bass
    const bossBass = CARPENTER_BASS_BOSS[stepIndex % CARPENTER_BASS_BOSS.length];
    if (bossBass) {
      this.scheduleProphetBass(ctx, bossBass, stepTime, 0.125, 0.48, 1550, 190);
    }
    // Intense sub-bass pressure on downbeats
    if (barStep === 0 || barStep === 8) {
      const subFreq = stepIndex % 32 >= 16 ? 38.89 : 36.71; // D1 / Eb1 Phrygian tension
      this.scheduleProphetBass(ctx, subFreq, stepTime, 0.36, 0.36, 180, 80);
    }
    // Relentless D-Phrygian chainsaw saw-lead riff
    const leadFreq = BOSS_PHRYGIAN_LEAD[stepIndex % BOSS_PHRYGIAN_LEAD.length];
    if (leadFreq) {
      this.scheduleBossChainsawLead(ctx, leadFreq, stepTime, 0.22, 0.3);
    }
    // Double-time industrial kick
    if (barStep % 2 === 0) {
      const accent = barStep % 4 === 0 ? 0.64 : 0.4;
      this.scheduleLinnKick(ctx, stepTime, accent);
    }
    // Thunderous gated-reverb snare on 2 & 4
    if (barStep === 4 || barStep === 12) {
      this.scheduleGatedSnare(ctx, stepTime, 0.6);
    }
    // Ferocious 16th hi-hats + bar-1 crash burst
    this.scheduleHiHat(ctx, stepTime, barStep === 2 || barStep === 10, 0.16);
    if (stepIndex === 0) {
      this.scheduleMusicNoise(ctx, stepTime, {
        filterType: "highpass",
        freqStart: 4200,
        freqEnd: 2400,
        q: 0.9,
        peak: 0.24,
        dur: 0.42,
      });
    }
    // Heavy industrial gated tom fills every 2 bars
    if ((stepIndex >= 28 && stepIndex <= 31) || stepIndex >= 60) {
      const offset = stepIndex % 4;
      const tomFreq = offset === 0 ? 235 : offset === 1 ? 185 : offset === 2 ? 142 : 102;
      this.scheduleGatedTom(ctx, stepTime, tomFreq, 0.5);
    }
  }

  private scheduleProphetBass(
    ctx: AudioContext,
    freq: number,
    startTime: number,
    durationSec: number,
    volume: number,
    cutoffPeakHz: number,
    cutoffFloorHz: number,
  ): void {
    const musicBus = this.musicBus;
    if (!musicBus) return;
    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    // Dual detuned Prophet-5 sawtooth bass
    oscA.type = "sawtooth";
    oscB.type = "sawtooth";
    oscA.frequency.setValueAtTime(freq, startTime);
    oscB.frequency.setValueAtTime(freq * 0.9945, startTime);

    filter.type = "lowpass";
    filter.Q.setValueAtTime(4.0, startTime);
    filter.frequency.setValueAtTime(cutoffPeakHz, startTime);
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(40, cutoffFloorHz),
      startTime + Math.min(0.11, durationSec),
    );

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    oscA.connect(filter);
    oscB.connect(filter);
    filter.connect(gain);
    gain.connect(musicBus);

    disconnectOnEnded(oscA, [oscA, oscB, filter, gain]);
    oscA.start(startTime);
    oscB.start(startTime);
    oscA.stop(startTime + durationSec + 0.02);
    oscB.stop(startTime + durationSec + 0.02);
  }

  private scheduleHorrorBellArp(
    ctx: AudioContext,
    freq: number,
    startTime: number,
    durationSec: number,
    volume: number,
    cutoffHz: number,
    echoSendGain: number,
  ): void {
    const musicBus = this.musicBus;
    if (!musicBus) return;

    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    oscA.type = "triangle";
    oscB.type = "sawtooth";
    oscA.frequency.setValueAtTime(freq, startTime);
    oscB.frequency.setValueAtTime(freq * 1.004, startTime);

    filter.type = "lowpass";
    filter.Q.setValueAtTime(2.6, startTime);
    filter.frequency.setValueAtTime(cutoffHz, startTime);
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(240, cutoffHz * 0.45),
      startTime + durationSec,
    );

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    oscA.connect(filter);
    oscB.connect(filter);
    filter.connect(gain);
    gain.connect(musicBus);

    const connected: AudioNode[] = [oscA, oscB, filter, gain];
    if (this.tapeEchoInput && echoSendGain > 0) {
      const send = ctx.createGain();
      send.gain.setValueAtTime(echoSendGain, startTime);
      gain.connect(send);
      send.connect(this.tapeEchoInput);
      connected.push(send);
    }

    disconnectOnEnded(oscA, connected);
    oscA.start(startTime);
    oscB.start(startTime);
    oscA.stop(startTime + durationSec + 0.02);
    oscB.stop(startTime + durationSec + 0.02);
  }

  private scheduleOctaveStab(
    ctx: AudioContext,
    rootFreq: number,
    startTime: number,
    durationSec: number,
    volume: number,
    cutoffHz: number,
  ): void {
    const musicBus = this.musicBus;
    if (!musicBus) return;
    const oscLow = ctx.createOscillator();
    const oscHigh = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    oscLow.type = "sawtooth";
    oscHigh.type = "sawtooth";
    oscLow.frequency.setValueAtTime(rootFreq, startTime);
    oscHigh.frequency.setValueAtTime(rootFreq * 2.004, startTime);

    filter.type = "lowpass";
    filter.Q.setValueAtTime(3.2, startTime);
    filter.frequency.setValueAtTime(cutoffHz, startTime);
    filter.frequency.exponentialRampToValueAtTime(340, startTime + durationSec);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    oscLow.connect(filter);
    oscHigh.connect(filter);
    filter.connect(gain);
    gain.connect(musicBus);

    const connected: AudioNode[] = [oscLow, oscHigh, filter, gain];
    if (this.tapeEchoInput) {
      const send = ctx.createGain();
      send.gain.setValueAtTime(0.35, startTime);
      gain.connect(send);
      send.connect(this.tapeEchoInput);
      connected.push(send);
    }

    disconnectOnEnded(oscLow, connected);
    oscLow.start(startTime);
    oscHigh.start(startTime);
    oscLow.stop(startTime + durationSec + 0.02);
    oscHigh.stop(startTime + durationSec + 0.02);
  }

  private scheduleBossChainsawLead(
    ctx: AudioContext,
    freq: number,
    startTime: number,
    durationSec: number,
    volume: number,
  ): void {
    const musicBus = this.musicBus;
    if (!musicBus) return;
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    // Unison detuned chainsaw sawtooth (±12 cents)
    osc1.type = "sawtooth";
    osc2.type = "sawtooth";
    osc1.frequency.setValueAtTime(freq * 1.007, startTime);
    osc2.frequency.setValueAtTime(freq * 0.993, startTime);

    filter.type = "lowpass";
    filter.Q.setValueAtTime(3.8, startTime);
    filter.frequency.setValueAtTime(2400, startTime);
    filter.frequency.exponentialRampToValueAtTime(520, startTime + durationSec);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(musicBus);

    const connected: AudioNode[] = [osc1, osc2, filter, gain];
    if (this.tapeEchoInput) {
      const send = ctx.createGain();
      send.gain.setValueAtTime(0.32, startTime);
      gain.connect(send);
      send.connect(this.tapeEchoInput);
      connected.push(send);
    }

    disconnectOnEnded(osc1, connected);
    osc1.start(startTime);
    osc2.start(startTime);
    osc1.stop(startTime + durationSec + 0.02);
    osc2.stop(startTime + durationSec + 0.02);
  }

  private scheduleLinnKick(ctx: AudioContext, startTime: number, volume: number): void {
    const musicBus = this.musicBus;
    if (!musicBus) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(145, startTime);
    osc.frequency.exponentialRampToValueAtTime(40, startTime + 0.12);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.14);
    osc.connect(gain);
    gain.connect(musicBus);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(startTime);
    osc.stop(startTime + 0.16);

    // LinnDrum / DMX beater click transient
    this.scheduleMusicNoise(ctx, startTime, {
      filterType: "bandpass",
      freqStart: 2400,
      freqEnd: 1200,
      q: 2.0,
      peak: volume * 0.22,
      dur: 0.018,
    });
  }

  private scheduleGatedSnare(ctx: AudioContext, startTime: number, volume: number): void {
    const musicBus = this.musicBus;
    if (!musicBus) return;

    // 1. Snare shell body tone
    const body = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    body.type = "triangle";
    body.frequency.setValueAtTime(215, startTime);
    body.frequency.exponentialRampToValueAtTime(128, startTime + 0.085);
    bodyGain.gain.setValueAtTime(0.0001, startTime);
    bodyGain.gain.linearRampToValueAtTime(volume * 0.58, startTime + 0.004);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.1);
    body.connect(bodyGain);
    bodyGain.connect(musicBus);
    disconnectOnEnded(body, [body, bodyGain]);
    body.start(startTime);
    body.stop(startTime + 0.12);

    // 2. Explosive 80s Gated-Reverb snare burst (flat plateau -> sharp brick-wall gate cutoff!)
    const buffer = this.getWhiteNoiseBuffer(ctx);
    const dest = this.gatedReverbFilter ?? musicBus;
    if (!buffer) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const gateGain = ctx.createGain();
    gateGain.gain.setValueAtTime(0.0001, startTime);
    gateGain.gain.linearRampToValueAtTime(volume * 0.72, startTime + 0.005);
    gateGain.gain.setValueAtTime(volume * 0.62, startTime + 0.125);
    gateGain.gain.linearRampToValueAtTime(0.0001, startTime + 0.15);

    src.connect(gateGain);
    gateGain.connect(dest);
    disconnectOnEnded(src, [src, gateGain]);
    src.start(startTime);
    src.stop(startTime + 0.17);
  }

  private scheduleGatedTom(
    ctx: AudioContext,
    startTime: number,
    startFreq: number,
    volume: number,
  ): void {
    const musicBus = this.musicBus;
    if (!musicBus) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(startFreq, startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(45, startFreq * 0.5), startTime + 0.14);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.16);
    osc.connect(gain);
    gain.connect(musicBus);
    if (this.gatedReverbFilter) {
      gain.connect(this.gatedReverbFilter);
    }
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(startTime);
    osc.stop(startTime + 0.18);
  }

  private scheduleHiHat(ctx: AudioContext, startTime: number, open: boolean, volume: number): void {
    this.scheduleMusicNoise(ctx, startTime, {
      filterType: "highpass",
      freqStart: open ? 6800 : 7800,
      freqEnd: open ? 5200 : 7200,
      q: 1.1,
      peak: volume,
      dur: open ? 0.11 : 0.032,
    });
  }

  private scheduleMusicNoise(
    ctx: AudioContext,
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
    const buffer = this.getWhiteNoiseBuffer(ctx);
    const musicBus = this.musicBus;
    if (!buffer || !musicBus) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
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
    gain.gain.linearRampToValueAtTime(opts.peak, startTime + Math.min(0.006, opts.dur * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + opts.dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(musicBus);
    disconnectOnEnded(src, [src, filter, gain]);
    src.start(startTime);
    src.stop(startTime + opts.dur + 0.02);
  }

  // ============================================================================
  // Continuous Loops: Brooding Drone Pad, Mud Squelch, Rain & Rolling Thunder
  // ============================================================================

  private syncDronePad(ctx: AudioContext, state: MusicIntensityState): void {
    if (state === "silent" || this.pageHidden || this.disposed || ctx.state !== "running") {
      this.stopDronePadNodes();
      return;
    }
    const musicBus = this.ensureBuses(ctx).music;
    const now = ctx.currentTime;

    if (
      !this.droneOsc1 ||
      !this.droneOsc2 ||
      !this.droneLfo ||
      !this.droneLfoGain ||
      !this.droneFilter ||
      !this.droneGain
    ) {
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      // Brooding D1 (36.71 Hz) + detuned A1 (54.78 Hz) darksynth pad drone
      osc1.type = "sawtooth";
      osc2.type = "sawtooth";
      osc1.frequency.setValueAtTime(36.71, now);
      osc2.frequency.setValueAtTime(54.78, now);

      lfo.type = "sine";
      lfo.frequency.setValueAtTime(0.16, now);
      lfoGain.gain.setValueAtTime(55, now);

      filter.type = "lowpass";
      filter.frequency.setValueAtTime(210, now);
      filter.Q.setValueAtTime(2.4, now);

      gain.gain.setValueAtTime(0.0001, now);

      osc1.connect(filter);
      osc2.connect(filter);
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      filter.connect(gain);
      gain.connect(musicBus);

      osc1.start(now);
      osc2.start(now);
      lfo.start(now);

      this.droneOsc1 = osc1;
      this.droneOsc2 = osc2;
      this.droneLfo = lfo;
      this.droneLfoGain = lfoGain;
      this.droneFilter = filter;
      this.droneGain = gain;
      this.lastDroneState = null;
    }

    if (this.lastDroneState === state) {
      return;
    }
    this.lastDroneState = state;

    const cutoff =
      state === "boss" ? 420 : state === "horde" ? 320 : state === "explore" ? 260 : 210;
    const targetGain =
      state === "boss" ? 0.28 : state === "horde" ? 0.19 : state === "explore" ? 0.22 : 0.27;
    const lfoDepth = state === "boss" ? 95 : state === "hub" ? 55 : 75;

    rampParamSmooth(this.droneFilter.frequency, cutoff, now, 0.45);
    rampParamSmooth(this.droneGain.gain, targetGain, now, 0.45);
    rampParamSmooth(this.droneLfoGain.gain, lfoDepth, now, 0.45);
  }

  private stopDronePadNodes(): void {
    safeStopNode(this.droneOsc1);
    safeStopNode(this.droneOsc2);
    safeStopNode(this.droneLfo);
    this.droneOsc1?.disconnect();
    this.droneOsc2?.disconnect();
    this.droneLfo?.disconnect();
    this.droneLfoGain?.disconnect();
    this.droneFilter?.disconnect();
    this.droneGain?.disconnect();
    this.droneOsc1 = null;
    this.droneOsc2 = null;
    this.droneLfo = null;
    this.droneLfoGain = null;
    this.droneFilter = null;
    this.droneGain = null;
    this.lastDroneState = null;
  }

  private syncMudSquelchNodes(ctx: AudioContext, bus: GainNode, now: number): void {
    const buffer = this.getPinkNoiseBuffer(ctx);
    if (!buffer) {
      return;
    }

    if (
      !this.mudNoiseSource ||
      !this.mudFilter ||
      !this.mudGain ||
      !this.mudLfo ||
      !this.mudLfoGain
    ) {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.Q.setValueAtTime(3.2, now);
      filter.frequency.setValueAtTime(420, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);

      const lfo = ctx.createOscillator();
      lfo.type = "sine";
      lfo.frequency.setValueAtTime(5.5, now);
      const lfoGain = ctx.createGain();
      lfoGain.gain.setValueAtTime(0.035, now);

      src.connect(filter);
      filter.connect(gain);
      lfo.connect(lfoGain);
      lfoGain.connect(gain.gain);
      gain.connect(bus);

      src.start(now);
      lfo.start(now);

      this.mudNoiseSource = src;
      this.mudFilter = filter;
      this.mudGain = gain;
      this.mudLfo = lfo;
      this.mudLfoGain = lfoGain;
    }

    const cutoff = 320 + this.engineSpeedNorm * 360;
    const gainLevel = 0.055 + this.engineSpeedNorm * 0.08;
    const lfoRate = 4.2 + this.engineSpeedNorm * 6.8;

    if (this.lastMudCutoff === null || Math.abs(cutoff - this.lastMudCutoff) >= 0.002) {
      rampParamSmooth(this.mudFilter.frequency, cutoff, now, 0.08);
      this.lastMudCutoff = cutoff;
    }
    if (this.lastMudGain === null || Math.abs(gainLevel - this.lastMudGain) >= 0.002) {
      rampParamSmooth(this.mudGain.gain, gainLevel, now, 0.08);
      this.lastMudGain = gainLevel;
    }
    if (this.lastMudLfoRate === null || Math.abs(lfoRate - this.lastMudLfoRate) >= 0.002) {
      rampParamSmooth(this.mudLfo.frequency, lfoRate, now, 0.08);
      this.lastMudLfoRate = lfoRate;
    }
  }

  private stopMudLoopNodes(): void {
    safeStopNode(this.mudNoiseSource);
    safeStopNode(this.mudLfo);
    this.mudNoiseSource?.disconnect();
    this.mudFilter?.disconnect();
    this.mudGain?.disconnect();
    this.mudLfo?.disconnect();
    this.mudLfoGain?.disconnect();
    this.mudNoiseSource = null;
    this.mudFilter = null;
    this.mudGain = null;
    this.mudLfo = null;
    this.mudLfoGain = null;
    this.lastMudCutoff = null;
    this.lastMudGain = null;
    this.lastMudLfoRate = null;
  }

  private syncRainNodes(ctx: AudioContext): void {
    if (
      !this.rainWanted ||
      this.pageHidden ||
      this.disposed ||
      ctx.state !== "running" ||
      !this.masterGain
    ) {
      this.stopRainNodes();
      return;
    }
    const buffer = this.getPinkNoiseBuffer(ctx);
    if (!buffer) {
      return;
    }
    const now = ctx.currentTime;

    if (!this.rainSource || !this.rainPatterFilter || !this.rainWindFilter || !this.rainGain) {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;

      const patter = ctx.createBiquadFilter();
      patter.type = "bandpass";
      patter.frequency.setValueAtTime(2200, now);
      patter.Q.setValueAtTime(0.7, now);

      const wind = ctx.createBiquadFilter();
      wind.type = "lowpass";
      wind.frequency.setValueAtTime(380, now);
      wind.Q.setValueAtTime(0.8, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);

      src.connect(patter);
      src.connect(wind);
      patter.connect(gain);
      wind.connect(gain);
      gain.connect(this.masterGain);

      src.start(now);

      this.rainSource = src;
      this.rainPatterFilter = patter;
      this.rainWindFilter = wind;
      this.rainGain = gain;
      this.lastRainGain = null;
    }

    const targetGain = this.rainDampened ? 0.026 : 0.048;
    if (this.lastRainGain === null || Math.abs(targetGain - this.lastRainGain) >= 0.001) {
      rampParamSmooth(this.rainGain.gain, targetGain, now, 0.25);
      this.lastRainGain = targetGain;
    }

    if (this.thunderTimer === null && typeof globalThis.setInterval === "function") {
      this.thunderTimer = globalThis.setInterval(() => {
        if (this.disposed || this.pageHidden || !this.rainWanted) {
          return;
        }
        const runningCtx = this.ctx && this.ctx.state === "running" ? this.ctx : null;
        if (!runningCtx) {
          return;
        }
        this.triggerDistantThunder(runningCtx, 0);
      }, THUNDER_INTERVAL_MS);
    }
  }

  private stopRainNodes(): void {
    if (this.thunderTimer !== null && typeof globalThis.clearInterval === "function") {
      globalThis.clearInterval(this.thunderTimer);
      this.thunderTimer = null;
    }
    safeStopNode(this.rainSource);
    this.rainSource?.disconnect();
    this.rainPatterFilter?.disconnect();
    this.rainWindFilter?.disconnect();
    this.rainGain?.disconnect();
    this.rainSource = null;
    this.rainPatterFilter = null;
    this.rainWindFilter = null;
    this.rainGain = null;
    this.lastRainGain = null;
  }

  private triggerDistantThunder(ctx: AudioContext, delaySec: number): void {
    if (ctx.state !== "running" || !this.masterGain) {
      return;
    }
    const buffer = this.getPinkNoiseBuffer(ctx);
    if (!buffer) {
      return;
    }
    const start = ctx.currentTime + delaySec;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.setValueAtTime(1.1, start);
    filter.frequency.setValueAtTime(175, start);
    filter.frequency.exponentialRampToValueAtTime(56, start + 2.1);

    const gain = ctx.createGain();
    const peak = this.rainDampened ? 0.1 : 0.16;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peak, start + 0.35);
    gain.gain.linearRampToValueAtTime(peak * 0.55, start + 0.85);
    gain.gain.linearRampToValueAtTime(peak * 0.82, start + 1.25);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 2.15);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    disconnectOnEnded(src, [src, filter, gain]);
    src.start(start);
    src.stop(start + 2.2);
  }

  // ============================================================================
  // Shared 80s Studio FX Buses (Analog Tape Echo & Gated-Reverb Drum Bus)
  // ============================================================================

  private ensureBuses(ctx: AudioContext): { readonly sfx: GainNode; readonly music: GainNode } {
    if (this.sfxBus && this.musicBus) {
      return { sfx: this.sfxBus, music: this.musicBus };
    }
    const master = this.masterGain;
    const now = ctx.currentTime;

    const sfx = ctx.createGain();
    sfx.gain.setValueAtTime(SFX_BUS_GAIN_LEVEL, now);
    if (master) {
      sfx.connect(master);
    }

    const music = ctx.createGain();
    music.gain.setValueAtTime(MUSIC_BUS_GAIN_LEVEL, now);
    if (master) {
      music.connect(master);
    }

    this.sfxBus = sfx;
    this.musicBus = music;

    // 1. Shared 80s Analog Tape Echo Send (0.388s dotted-eighth @ 116 BPM -> 2200 Hz LPF -> 0.32 fb)
    if (typeof ctx.createDelay === "function") {
      const echoIn = ctx.createGain();
      echoIn.gain.setValueAtTime(1.0, now);
      const delay = ctx.createDelay(1.0);
      delay.delayTime.setValueAtTime(TAPE_ECHO_DELAY_SEC, now);
      const echoFilter = ctx.createBiquadFilter();
      echoFilter.type = "lowpass";
      echoFilter.frequency.setValueAtTime(TAPE_ECHO_CUTOFF_HZ, now);
      echoFilter.Q.setValueAtTime(0.8, now);
      const feedback = ctx.createGain();
      feedback.gain.setValueAtTime(TAPE_ECHO_FEEDBACK, now);
      const echoReturn = ctx.createGain();
      echoReturn.gain.setValueAtTime(TAPE_ECHO_RETURN_GAIN, now);

      echoIn.connect(delay);
      delay.connect(echoFilter);
      echoFilter.connect(feedback);
      feedback.connect(delay);
      echoFilter.connect(echoReturn);
      echoReturn.connect(music);

      this.tapeEchoInput = echoIn;
      this.tapeEchoDelay = delay;
      this.tapeEchoFilter = echoFilter;
      this.tapeEchoFeedback = feedback;
      this.tapeEchoReturn = echoReturn;
    }

    // 2. Shared 80s Gated-Reverb Drum Bus
    const reverbFilter = ctx.createBiquadFilter();
    reverbFilter.type = "bandpass";
    reverbFilter.frequency.setValueAtTime(1450, now);
    reverbFilter.Q.setValueAtTime(0.85, now);
    const reverbGain = ctx.createGain();
    reverbGain.gain.setValueAtTime(0.9, now);

    reverbFilter.connect(reverbGain);
    reverbGain.connect(music);

    this.gatedReverbFilter = reverbFilter;
    this.gatedReverbGain = reverbGain;

    return { sfx, music };
  }

  private disposeBuses(): void {
    this.tapeEchoInput?.disconnect();
    this.tapeEchoDelay?.disconnect();
    this.tapeEchoFilter?.disconnect();
    this.tapeEchoFeedback?.disconnect();
    this.tapeEchoReturn?.disconnect();
    this.gatedReverbFilter?.disconnect();
    this.gatedReverbGain?.disconnect();
    this.musicBus?.disconnect();
    this.sfxBus?.disconnect();

    this.tapeEchoInput = null;
    this.tapeEchoDelay = null;
    this.tapeEchoFilter = null;
    this.tapeEchoFeedback = null;
    this.tapeEchoReturn = null;
    this.gatedReverbFilter = null;
    this.gatedReverbGain = null;
    this.musicBus = null;
    this.sfxBus = null;
  }

  // ============================================================================
  // Context, Visibility & Low-Level Node Helpers
  // ============================================================================

  private suspendActiveLoopsForHide(): void {
    this.scheduler.stop();
    this.stopDronePadNodes();
    this.stopEngineLoopNodes();
    this.stopRainNodes();
    this.disposeBuses();
    this.syncMasterGain();
  }

  private resumeActiveLoopsAfterShow(): void {
    this.syncMasterGain();
    if (!this.ctx || this.ctx.state !== "running" || this.disposed) {
      return;
    }
    this.ensureBuses(this.ctx);
    if (this.targetMusicState !== "silent") {
      this.syncDronePad(this.ctx, this.activeMusicState);
      if (!this.scheduler.isRunning) {
        this.scheduler.start(this.ctx, false);
      }
    }
    if (this.rainWanted) {
      this.syncRainNodes(this.ctx);
    }
    if (this.engineWanted) {
      this.setEngineLoop(true, this.engineSpeedNorm, this.engineInMud, this.engineRevBoost);
    }
  }

  private stopEngineLoopNodes(): void {
    safeStopNode(this.engineOsc);
    safeStopNode(this.engineOsc2);
    this.engineOsc?.disconnect();
    this.engineOsc2?.disconnect();
    this.engineFilter?.disconnect();
    this.engineGain?.disconnect();
    this.engineOsc = null;
    this.engineOsc2 = null;
    this.engineFilter = null;
    this.engineGain = null;
    this.lastEngineFreq = null;
    this.lastEngineCutoff = null;
    this.lastEngineGain = null;
    this.stopMudLoopNodes();
  }

  private syncMasterGain(): void {
    if (!this.ctx || !this.masterGain || this.ctx.state !== "running") {
      return;
    }
    const target = this.pageHidden ? 0.0001 : MASTER_GAIN_LEVEL;
    rampParamSmooth(this.masterGain.gain, target, this.ctx.currentTime, 0.03);
    this.lastSyncedHidden = this.pageHidden;
  }

  private syncMasterGainIfNeeded(): void {
    if (this.pageHidden !== this.lastSyncedHidden) {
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
    if (this.ctx.state === "running") {
      this.masterGain.gain.setValueAtTime(
        this.pageHidden ? 0.0001 : MASTER_GAIN_LEVEL,
        this.ctx.currentTime,
      );
      this.lastSyncedHidden = this.pageHidden;
    } else {
      this.lastSyncedHidden = null;
    }
    this.masterGain.connect(this.ctx.destination);
    return this.ctx;
  }

  private requestContextResume(ctx: AudioContext): void {
    if (this.resumePending) {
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
        this.ensureBuses(ctx);
        if (this.targetMusicState !== "silent" && !this.pageHidden) {
          this.syncDronePad(ctx, this.activeMusicState);
          if (!this.scheduler.isRunning) {
            this.scheduler.start(ctx, false);
          }
        }
        if (this.rainWanted && !this.pageHidden) {
          this.syncRainNodes(ctx);
        }
        if (this.engineWanted && !this.pageHidden) {
          this.setEngineLoop(true, this.engineSpeedNorm, this.engineInMud, this.engineRevBoost);
        }
      })
      .catch(() => {})
      .finally(() => {
        this.resumePending = false;
      });
  }

  private getRunningContext(): AudioContext | null {
    if (this.pageHidden || this.disposed) {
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
    this.syncMasterGainIfNeeded();
    return ctx;
  }

  private getWhiteNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
    if (this.whiteNoiseBuffer) {
      return this.whiteNoiseBuffer;
    }
    if (typeof ctx.createBuffer !== "function") {
      return null;
    }
    const sampleRate = ctx.sampleRate || 44100;
    const length = Math.floor(sampleRate * 1.0);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 0x51a7c93d;
    for (let i = 0; i < length; i += 1) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      data[i] = (seed >>> 16) / 32768 - 1;
    }
    this.whiteNoiseBuffer = buffer;
    return buffer;
  }

  private getPinkNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
    if (this.pinkNoiseBuffer) {
      return this.pinkNoiseBuffer;
    }
    if (typeof ctx.createBuffer !== "function") {
      return null;
    }
    const sampleRate = ctx.sampleRate || 44100;
    // 2.5s buffer cleanly covers both seamless looping rain and 2.2s rolling distant thunder
    const length = Math.floor(sampleRate * 2.5);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 0x1981beef;
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i += 1) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      const white = (seed >>> 16) / 32768 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
      data[i] = clamp(pink, -1, 1);
    }
    this.pinkNoiseBuffer = buffer;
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
    const dest = this.ensureBuses(ctx).sfx;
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
    gain.connect(dest);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(t);
    osc.stop(t + durationSec + 0.015);
  }

  private scheduleFilteredSfxTone(
    ctx: AudioContext,
    startFreq: number,
    endFreq: number,
    durationSec: number,
    volume: number,
    type: OscillatorType,
    cutoffStart: number,
    cutoffEnd: number,
    delaySec: number,
  ): void {
    if (!this.masterGain) {
      return;
    }
    const dest = this.ensureBuses(ctx).sfx;
    const t = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(1, startFreq), t);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), t + durationSec);
    }
    filter.type = "lowpass";
    filter.Q.setValueAtTime(2.6, t);
    filter.frequency.setValueAtTime(cutoffStart, t);
    if (cutoffEnd !== cutoffStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, cutoffEnd), t + durationSec);
    }
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(
      Math.max(0.0002, volume),
      t + Math.min(0.02, durationSec * 0.2),
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, t + durationSec);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    disconnectOnEnded(osc, [osc, filter, gain]);
    osc.start(t);
    osc.stop(t + durationSec + 0.02);
  }

  private scheduleFormantVoice(
    ctx: AudioContext,
    opts: {
      readonly startFreq: number;
      readonly endFreq: number;
      readonly dur: number;
      readonly volume: number;
      readonly f1Start: number;
      readonly f1End: number;
      readonly f2Start: number;
      readonly f2End: number;
    },
  ): void {
    if (!this.masterGain) {
      return;
    }
    const dest = this.ensureBuses(ctx).sfx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const formant1 = ctx.createBiquadFilter();
    const formant2 = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(Math.max(20, opts.startFreq), t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.endFreq), t + opts.dur);

    formant1.type = "bandpass";
    formant1.Q.setValueAtTime(5.0, t);
    formant1.frequency.setValueAtTime(opts.f1Start, t);
    formant1.frequency.exponentialRampToValueAtTime(Math.max(60, opts.f1End), t + opts.dur);

    formant2.type = "bandpass";
    formant2.Q.setValueAtTime(5.5, t);
    formant2.frequency.setValueAtTime(opts.f2Start, t);
    formant2.frequency.exponentialRampToValueAtTime(Math.max(80, opts.f2End), t + opts.dur);

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(opts.volume, t + Math.min(0.04, opts.dur * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, t + opts.dur);

    osc.connect(formant1);
    osc.connect(formant2);
    formant1.connect(gain);
    formant2.connect(gain);
    gain.connect(dest);

    disconnectOnEnded(osc, [osc, formant1, formant2, gain]);
    osc.start(t);
    osc.stop(t + opts.dur + 0.02);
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
    const dest = this.ensureBuses(ctx).sfx;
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
    gain.gain.linearRampToValueAtTime(opts.peak, startTime + Math.min(0.012, opts.dur * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + opts.dur);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    disconnectOnEnded(noise, [noise, filter, gain]);
    noise.start(startTime);
    noise.stop(startTime + opts.dur + 0.02);
  }
}
