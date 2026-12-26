import {
  acquireAudioContext,
  disconnectOnEnded,
  subscribeVisibilityChange,
  WebAudioLookaheadScheduler,
} from "../../shared/audio.ts";
import type { CommandoClassId, SimEvent, WeaponId } from "./types.ts";

const MASTER_GAIN_LEVEL = 0.56;
// John Carpenter 118 BPM 16th-note pulse (60 / 118 / 4)
const STEP_DURATION_SEC = 60 / 118 / 4;

// Iconic D-minor pulsing horror darksynth ostinato (D3, F3, A3, Bb3, A3, F3, E3, D3...)
const CARPENTER_ARP: readonly number[] = [
  146.83, 220.0, 293.66, 220.0, 174.61, 220.0, 293.66, 220.0, 233.08, 220.0, 293.66, 220.0, 174.61,
  220.0, 164.81, 220.0, 146.83, 220.0, 349.23, 220.0, 293.66, 220.0, 233.08, 220.0, 220.0, 174.61,
  164.81, 146.83, 130.81, 146.83, 164.81, 220.0,
];

const CARPENTER_SUB_BASS: readonly (number | null)[] = [
  73.42,
  null,
  null,
  null,
  73.42,
  null,
  null,
  null,
  58.27,
  null,
  null,
  null,
  65.41,
  null,
  null,
  null,
  73.42,
  null,
  null,
  null,
  73.42,
  null,
  87.31,
  null,
  58.27,
  null,
  55.0,
  null,
  65.41,
  null,
  73.42,
  null,
];

const BOSS_LEAD_STAB: readonly (number | null)[] = [
  587.33,
  null,
  null,
  null,
  null,
  null,
  622.25,
  null,
  587.33,
  null,
  null,
  null,
  440.0,
  null,
  null,
  null,
  466.16,
  null,
  null,
  null,
  null,
  null,
  440.0,
  null,
  415.3,
  null,
  null,
  null,
  293.66,
  null,
  null,
  null,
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
 * Procedural Web Audio synthesizer & John Carpenter darksynth music engine for Toxic Commando.
 * Reuses a shared AudioContext when provided (never closes it), gates all audio scheduling
 * and AudioParam updates on `ctx.state === "running"`, and disconnects transient nodes on end.
 */
export class ToxicCommandoAudio {
  private ctx: AudioContext | null = null;
  private ownedContext = false;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private engineOsc: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private engineWanted = false;
  private engineSpeedNorm = 0;
  private engineInMud = false;
  private lastEngineFreq: number | null = null;
  private lastEngineCutoff: number | null = null;
  private lastEngineGain: number | null = null;

  private readonly getSharedContext: (() => AudioContext | null) | undefined;
  private readonly unsubscribeVisibility: () => void;
  private readonly scheduler: WebAudioLookaheadScheduler;

  private musicActive = false;
  private musicIntensity: "calm" | "horde" | "boss" = "calm";
  private pageHidden = typeof document !== "undefined" ? document.hidden : false;
  private disposed = false;
  private lastSyncedHidden: boolean | null = null;
  private resumePending = false;

  constructor(getSharedContext?: () => AudioContext | null) {
    this.getSharedContext = getSharedContext;
    this.scheduler = new WebAudioLookaheadScheduler({
      tickMs: 35,
      lookaheadSec: 0.16,
      stepDurationSec: STEP_DURATION_SEC,
      loopSteps: 32,
      canSchedule: () => this.musicActive && !this.pageHidden && !this.disposed,
      onStep: (ctx, stepTime, stepIndex) => {
        this.scheduleMusicStep(ctx, stepTime, stepIndex);
      },
    });

    this.unsubscribeVisibility = subscribeVisibilityChange((hidden) => {
      this.pageHidden = hidden;
      if (hidden) {
        this.scheduler.stop();
        this.stopEngineLoopNodes();
        this.syncMasterGain();
      } else {
        this.syncMasterGain();
        if (this.musicActive && this.ctx && this.ctx.state === "running" && !this.disposed) {
          this.scheduler.start(this.ctx, false);
        }
        if (this.engineWanted) {
          this.setEngineLoop(true, this.engineSpeedNorm, this.engineInMud);
        }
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
      if (this.musicActive && !this.pageHidden && !this.scheduler.isRunning) {
        this.scheduler.start(ctx, false);
      }
    }
  }

  setPlayingMusic(active: boolean, intensity: "calm" | "horde" | "boss"): void {
    this.musicActive = active;
    this.musicIntensity = intensity;

    if (!active || this.pageHidden || this.disposed) {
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

  setEngineLoop(active: boolean, speedNorm: number, inMud: boolean): void {
    this.engineWanted = active;
    this.engineSpeedNorm = Math.max(0, Math.min(1, Number.isFinite(speedNorm) ? speedNorm : 0));
    this.engineInMud = inMud;

    if (!active || this.pageHidden || this.disposed) {
      this.stopEngineLoopNodes();
      return;
    }

    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }

    if (!this.engineOsc || !this.engineFilter || !this.engineGain) {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = "sawtooth";
      filter.type = "lowpass";
      osc.frequency.setValueAtTime(48, ctx.currentTime);
      filter.frequency.setValueAtTime(220, ctx.currentTime);
      filter.Q.setValueAtTime(2.6, ctx.currentTime);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      osc.start(ctx.currentTime);

      this.engineOsc = osc;
      this.engineFilter = filter;
      this.engineGain = gain;
    }

    const now = ctx.currentTime;
    const baseFreq = this.engineInMud
      ? 42 + this.engineSpeedNorm * 32
      : 50 + this.engineSpeedNorm * 78;
    const cutoff = this.engineInMud
      ? 150 + this.engineSpeedNorm * 90
      : 220 + this.engineSpeedNorm * 380;
    const targetGain = this.engineInMud ? 0.13 : 0.08 + this.engineSpeedNorm * 0.06;

    if (this.lastEngineFreq === null || Math.abs(baseFreq - this.lastEngineFreq) >= 0.002) {
      rampParamSmooth(this.engineOsc.frequency, baseFreq, now, 0.08);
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
    this.musicActive = false;
    this.engineWanted = false;
    this.scheduler.stop();
    this.scheduler.reset();
    this.stopEngineLoopNodes();
    this.unsubscribeVisibility();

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

  private playWeaponFire(weapon: WeaponId): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (weapon === "assault-rifle") {
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
        filterType: "bandpass",
        freqStart: 2200,
        freqEnd: 460,
        q: 1.2,
        peak: 0.24,
        dur: 0.08,
      });
      this.scheduleTone(ctx, 210, 68, 0.07, 0.17, "sawtooth", 0);
      return;
    }

    if (weapon === "holo-shotgun") {
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
        filterType: "lowpass",
        freqStart: 2800,
        freqEnd: 220,
        q: 1.0,
        peak: 0.36,
        dur: 0.24,
      });
      this.scheduleTone(ctx, 165, 42, 0.21, 0.26, "sawtooth", 0);
      this.scheduleTone(ctx, 420, 290, 0.06, 0.08, "square", 0.22);
      return;
    }

    // Flamethrower burst
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
      filterType: "bandpass",
      freqStart: 950,
      freqEnd: 340,
      q: 1.4,
      peak: 0.2,
      dur: 0.13,
    });
  }

  private playTurretFire(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
      filterType: "lowpass",
      freqStart: 1900,
      freqEnd: 320,
      q: 1.1,
      peak: 0.26,
      dur: 0.095,
    });
    this.scheduleTone(ctx, 145, 52, 0.085, 0.2, "square", 0);
  }

  private playReload(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    this.scheduleTone(ctx, 560, 320, 0.055, 0.1, "square", 0);
    this.scheduleTone(ctx, 360, 680, 0.065, 0.11, "triangle", 0.14);
  }

  playReloadShell(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    // Crisp metallic brass shell slide & receiver tube latch click-clack
    this.scheduleTone(ctx, 980, 1420, 0.032, 0.095, "triangle", 0);
    this.scheduleTone(ctx, 1850, 760, 0.04, 0.085, "square", 0.028);
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime + 0.022, {
      filterType: "bandpass",
      freqStart: 3200,
      freqEnd: 1600,
      q: 3.5,
      peak: 0.09,
      dur: 0.032,
    });
  }

  private playMeleeSwing(hitCount: number): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
      filterType: "bandpass",
      freqStart: 700,
      freqEnd: 220,
      q: 2.0,
      peak: 0.18,
      dur: 0.14,
    });
    if (hitCount > 0) {
      this.scheduleTone(ctx, 240, 72, 0.12, 0.24, "sawtooth", 0.02);
      this.scheduleTone(ctx, 880, 420, 0.07, 0.12, "triangle", 0.025);
    }
  }

  private playEnemyHit(crit: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (crit) {
      this.scheduleTone(ctx, 1180, 1680, 0.065, 0.14, "triangle", 0);
    } else {
      this.scheduleTone(ctx, 520, 340, 0.04, 0.08, "triangle", 0);
    }
  }

  private playEnemyKilled(roadkill: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    if (roadkill) {
      this.scheduleTone(ctx, 190, 52, 0.16, 0.24, "sawtooth", 0);
      this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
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
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), now, {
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
    this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), ctx.currentTime, {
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
    // Ominous John Carpenter brass horror swell
    this.scheduleTone(ctx, 110, 103.83, 0.65, 0.26, "sawtooth", 0);
    this.scheduleTone(ctx, 146.83, 138.59, 0.65, 0.2, "sawtooth", 0.04);
    this.scheduleTone(ctx, 73.42, 55, 0.72, 0.24, "triangle", 0);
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
  // John Carpenter 118 BPM D-Minor Darksynth Scheduler
  // ============================================================================

  private scheduleMusicStep(ctx: AudioContext, stepTime: number, stepIndex: number): void {
    if (!this.masterGain || ctx.state !== "running" || !this.musicActive) {
      return;
    }
    this.syncMasterGainIfNeeded();

    const arpFreq = CARPENTER_ARP[stepIndex % CARPENTER_ARP.length];
    if (arpFreq) {
      const cutoff =
        this.musicIntensity === "boss" ? 1350 : this.musicIntensity === "horde" ? 950 : 620;
      const vol =
        this.musicIntensity === "boss" ? 0.068 : this.musicIntensity === "horde" ? 0.056 : 0.044;
      this.scheduleFilteredSynthNote(ctx, arpFreq, stepTime, 0.1, vol, "sawtooth", cutoff);
    }

    const bassFreq = CARPENTER_SUB_BASS[stepIndex % CARPENTER_SUB_BASS.length];
    if (bassFreq) {
      this.scheduleFilteredSynthNote(
        ctx,
        bassFreq,
        stepTime,
        0.38,
        this.musicIntensity === "calm" ? 0.085 : 0.115,
        "sawtooth",
        240,
      );
    }

    // Driving 80s drum machine kick/snare during horde & boss intensities
    if (this.musicIntensity !== "calm") {
      if (stepIndex % 4 === 0) {
        this.scheduleKick(ctx, stepTime, this.musicIntensity === "boss" ? 0.16 : 0.12);
      }
      if (stepIndex % 8 === 4) {
        this.scheduleNoiseBurst(ctx, this.getNoiseBuffer(ctx), stepTime, {
          filterType: "bandpass",
          freqStart: 1800,
          freqEnd: 700,
          q: 1.2,
          peak: 0.075,
          dur: 0.09,
        });
      }
    }

    if (this.musicIntensity === "boss") {
      const stab = BOSS_LEAD_STAB[stepIndex % BOSS_LEAD_STAB.length];
      if (stab) {
        this.scheduleFilteredSynthNote(ctx, stab, stepTime, 0.24, 0.06, "sawtooth", 1900);
      }
    }
  }

  private scheduleFilteredSynthNote(
    ctx: AudioContext,
    freq: number,
    startTime: number,
    durationSec: number,
    volume: number,
    type: OscillatorType,
    cutoffHz: number,
  ): void {
    if (!this.masterGain) return;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(cutoffHz, startTime);
    filter.Q.setValueAtTime(3.2, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    disconnectOnEnded(osc, [osc, filter, gain]);
    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.02);
  }

  private scheduleKick(ctx: AudioContext, startTime: number, volume: number): void {
    if (!this.masterGain) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(125, startTime);
    osc.frequency.exponentialRampToValueAtTime(38, startTime + 0.11);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.13);
    osc.connect(gain);
    gain.connect(this.masterGain);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(startTime);
    osc.stop(startTime + 0.15);
  }

  // ============================================================================
  // Context & Node Helpers
  // ============================================================================

  private stopEngineLoopNodes(): void {
    if (this.engineOsc) {
      try {
        this.engineOsc.stop();
      } catch {
        // Ignore already-stopped oscillator
      }
      this.engineOsc.disconnect();
      this.engineOsc = null;
    }
    if (this.engineFilter) {
      this.engineFilter.disconnect();
      this.engineFilter = null;
    }
    if (this.engineGain) {
      this.engineGain.disconnect();
      this.engineGain = null;
    }
    this.lastEngineFreq = null;
    this.lastEngineCutoff = null;
    this.lastEngineGain = null;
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
        if (this.musicActive && !this.pageHidden && !this.scheduler.isRunning) {
          this.scheduler.start(ctx, false);
        }
        if (this.engineWanted && !this.pageHidden) {
          this.setEngineLoop(true, this.engineSpeedNorm, this.engineInMud);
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

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
    if (this.noiseBuffer) {
      return this.noiseBuffer;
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
    gain.gain.linearRampToValueAtTime(opts.peak, startTime + Math.min(0.012, opts.dur * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + opts.dur);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    disconnectOnEnded(noise, [noise, filter, gain]);
    noise.start(startTime);
    noise.stop(startTime + opts.dur + 0.02);
  }
}
