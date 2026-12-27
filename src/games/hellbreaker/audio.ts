import {
  acquireAudioContext,
  disconnectOnEnded,
  subscribeVisibilityChange,
} from "../../shared/audio.ts";
import type { EnemyKind, PickupKind, SimEvent, SimSnapshot } from "./types.ts";

const MASTER_GAIN = 0.48;
const DRONE_ACTIVE_GAIN = 0.095;
const DRONE_IDLE_GAIN = 0.0001;

function rampParam(param: AudioParam, target: number, now: number, durationSec: number): void {
  param.cancelScheduledValues(now);
  param.setValueAtTime(param.value, now);
  param.linearRampToValueAtTime(target, now + Math.max(0.004, durationSec));
}

export class HellbreakerAudio {
  private readonly getSharedAudioContext?: () => AudioContext | null;
  private ctx: AudioContext | null = null;
  private ownedContext = false;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Continuous F# minor dark-medieval battle drone nodes
  private droneSubOsc: OscillatorNode | null = null;
  private droneSawOsc: OscillatorNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private droneGain: GainNode | null = null;
  private droneTargetGain = DRONE_IDLE_GAIN;
  private droneTargetCutoff = 180;
  private dronePhaseSec = 0;

  private muted = false;
  private suspended = false;
  private hiddenByVisibility = false;
  private combatActive = false;
  private disposed = false;
  private masterTargetGain = MASTER_GAIN;
  private lastAppliedMasterGain = -1;

  private readonly lastCueTimeSec = new Map<string, number>();
  private unsubscribeVisibility: (() => void) | null = null;

  constructor(getSharedAudioContext?: () => AudioContext | null) {
    this.getSharedAudioContext = getSharedAudioContext;
    this.unsubscribeVisibility = subscribeVisibilityChange((hidden) => {
      this.hiddenByVisibility = hidden;
      this.syncMasterAndDrone();
    });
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

    const initialMaster = this.isOutputSilenced() ? 0 : MASTER_GAIN;
    this.masterTargetGain = initialMaster;
    const master = acquired.context.createGain();
    master.gain.value = initialMaster;
    master.connect(acquired.context.destination);
    this.masterGain = master;
    this.lastAppliedMasterGain = initialMaster;
    return this.ctx;
  }

  private isOutputSilenced(): boolean {
    return this.disposed || this.muted || this.suspended || this.hiddenByVisibility;
  }

  private reconcileMasterGain(ctx: AudioContext): void {
    this.masterTargetGain = this.isOutputSilenced() ? 0 : MASTER_GAIN;
    if (!this.masterGain || ctx.state !== "running") {
      return;
    }
    if (Math.abs(this.masterTargetGain - this.lastAppliedMasterGain) > 0.0001) {
      rampParam(this.masterGain.gain, this.masterTargetGain, ctx.currentTime, 0.04);
      this.lastAppliedMasterGain = this.masterTargetGain;
    }
  }

  private getRunningContext(): AudioContext | null {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || ctx.state !== "running") {
      return null;
    }
    this.reconcileMasterGain(ctx);
    if (this.isOutputSilenced()) {
      return null;
    }
    return ctx;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
    if (this.noiseBuffer) {
      return this.noiseBuffer;
    }
    if (typeof ctx.createBuffer !== "function") {
      return null;
    }
    const sampleRate = Math.max(8000, ctx.sampleRate || 44100);
    const length = Math.min(sampleRate, 44100);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const channel = buffer.getChannelData(0);
    // Deterministic pseudo-noise (LCG) so tests and audio stay repeatable
    let seed = 0x51a7e29d;
    for (let i = 0; i < channel.length; i += 1) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      channel[i] = (seed / 0xffffffff) * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private checkCooldown(ctx: AudioContext, cueKey: string, minIntervalSec: number): boolean {
    const now = ctx.currentTime;
    const prev = this.lastCueTimeSec.get(cueKey);
    if (prev !== undefined && now - prev < minIntervalSec) {
      return false;
    }
    this.lastCueTimeSec.set(cueKey, now);
    return true;
  }

  private ensureDroneStarted(ctx: AudioContext): void {
    if (this.droneSubOsc || !this.masterGain || ctx.state !== "running") {
      return;
    }
    const subOsc = ctx.createOscillator();
    const sawOsc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    subOsc.type = "sine";
    subOsc.frequency.value = 46.25; // F#1
    sawOsc.type = "sawtooth";
    sawOsc.frequency.value = 92.5; // F#2

    filter.type = "lowpass";
    filter.frequency.value = 180;
    filter.Q.value = 2.4;

    gain.gain.value = DRONE_IDLE_GAIN;

    subOsc.connect(filter);
    sawOsc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    const now = ctx.currentTime;
    subOsc.start(now);
    sawOsc.start(now);

    this.droneSubOsc = subOsc;
    this.droneSawOsc = sawOsc;
    this.droneFilter = filter;
    this.droneGain = gain;
  }

  private syncMasterAndDrone(): void {
    this.masterTargetGain = this.isOutputSilenced() ? 0 : MASTER_GAIN;
    const ctx = this.ctx;
    if (!ctx || !this.masterGain || ctx.state !== "running") {
      return;
    }
    this.reconcileMasterGain(ctx);

    if (this.droneGain) {
      const now = ctx.currentTime;
      const targetDrone =
        !this.isOutputSilenced() && this.combatActive ? DRONE_ACTIVE_GAIN : DRONE_IDLE_GAIN;
      if (Math.abs(targetDrone - this.droneTargetGain) > 0.001) {
        this.droneTargetGain = targetDrone;
        rampParam(this.droneGain.gain, targetDrone, now, 0.14);
      }
    }
  }

  private connectWithOptionalPan(ctx: AudioContext, node: AudioNode, pan?: number): AudioNode[] {
    if (!this.masterGain) {
      return [];
    }
    if (pan !== undefined && Math.abs(pan) > 0.02 && typeof ctx.createStereoPanner === "function") {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(panner);
      panner.connect(this.masterGain);
      return [panner];
    }
    node.connect(this.masterGain);
    return [];
  }

  private playTone(
    ctx: AudioContext,
    startFreq: number,
    endFreq: number,
    durationSec: number,
    volume: number,
    type: OscillatorType,
    delaySec = 0,
    pan?: number,
  ): void {
    const now = ctx.currentTime + Math.max(0, delaySec);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(18, startFreq), now);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(18, endFreq), now + durationSec);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.012, durationSec * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    const extraNodes = this.connectWithOptionalPan(ctx, gain, pan);
    disconnectOnEnded(osc, [osc, gain, ...extraNodes]);

    osc.start(now);
    osc.stop(now + durationSec + 0.015);
  }

  private playFilteredNoise(
    ctx: AudioContext,
    durationSec: number,
    volume: number,
    filterType: BiquadFilterType,
    startFreq: number,
    endFreq: number,
    q = 1.1,
    delaySec = 0,
    pan?: number,
  ): void {
    const buffer = this.getNoiseBuffer(ctx);
    if (!buffer || typeof ctx.createBufferSource !== "function") {
      return;
    }
    const now = ctx.currentTime + Math.max(0, delaySec);
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.setValueAtTime(q, now);
    filter.frequency.setValueAtTime(Math.max(40, startFreq), now);
    if (endFreq !== startFreq) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + durationSec);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.008, durationSec * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    src.connect(filter);
    filter.connect(gain);
    const extraNodes = this.connectWithOptionalPan(ctx, gain, pan);
    disconnectOnEnded(src, [src, filter, gain, ...extraNodes]);

    src.start(now);
    src.stop(now + durationSec + 0.015);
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
            this.syncMasterAndDrone();
          }
        })
        .catch(() => {});
    } else if (ctx.state === "running") {
      this.syncMasterAndDrone();
    }
  }

  setMuted(muted: boolean): void {
    if (this.muted === muted) return;
    this.muted = muted;
    this.syncMasterAndDrone();
  }

  isMuted(): boolean {
    return this.muted;
  }

  setSuspended(suspended: boolean): void {
    if (this.suspended === suspended) return;
    this.suspended = suspended;
    this.syncMasterAndDrone();
  }

  setCombatActive(active: boolean): void {
    this.combatActive = active;
    const ctx = this.ctx;
    if (active && ctx && ctx.state === "running" && !this.isOutputSilenced()) {
      this.ensureDroneStarted(ctx);
    }
    this.syncMasterAndDrone();
  }

  playUiMove(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.checkCooldown(ctx, "ui-move", 0.03)) return;
    this.playTone(ctx, 510, 620, 0.045, 0.14, "triangle");
  }

  playUiConfirm(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.checkCooldown(ctx, "ui-confirm", 0.05)) return;
    this.playTone(ctx, 370, 370, 0.12, 0.16, "triangle", 0);
    this.playTone(ctx, 554.37, 740, 0.15, 0.18, "sawtooth", 0.03);
    this.playFilteredNoise(ctx, 0.08, 0.09, "bandpass", 1800, 900, 3.0, 0);
  }

  playUiCancel(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.checkCooldown(ctx, "ui-cancel", 0.05)) return;
    this.playTone(ctx, 415, 245, 0.1, 0.15, "triangle", 0);
    this.playFilteredNoise(ctx, 0.07, 0.06, "highpass", 1200, 600, 1.4, 0);
  }

  handleEvents(events: readonly SimEvent[]): void {
    if (events.length === 0) return;
    const ctx = this.getRunningContext();
    if (!ctx) return;

    for (const event of events) {
      this.dispatchEvent(ctx, event);
    }
  }

  private dispatchEvent(ctx: AudioContext, event: SimEvent): void {
    switch (event.kind) {
      case "shotgun-fire":
        if (!this.checkCooldown(ctx, "shotgun-fire", 0.07)) return;
        this.playTone(ctx, 72, 26, 0.22, 0.44, "sine");
        this.playTone(ctx, 130, 44, 0.14, 0.24, "triangle");
        this.playFilteredNoise(ctx, 0.2, 0.4, "bandpass", 1100, 220, 0.85);
        this.playTone(ctx, 1520, 760, 0.045, 0.12, "square", 0.05);
        return;

      case "shotgun-dry":
        if (!this.checkCooldown(ctx, "shotgun-dry", 0.08)) return;
        this.playTone(ctx, 1780, 680, 0.038, 0.15, "square");
        return;

      case "shield-raise":
        if (!this.checkCooldown(ctx, "shield-raise", 0.08)) return;
        this.playTone(ctx, 210, 410, 0.08, 0.14, "triangle");
        this.playFilteredNoise(ctx, 0.09, 0.12, "highpass", 1400, 2600, 2.2);
        return;

      case "shield-block":
        if (!this.checkCooldown(ctx, "shield-block", 0.05)) return;
        this.playTone(ctx, 155, 62, 0.13, 0.3, "triangle");
        this.playFilteredNoise(ctx, 0.11, 0.22, "bandpass", 750, 300, 1.8);
        if (event.guardBroken) {
          this.playTone(ctx, 320, 92, 0.36, 0.32, "sawtooth");
          this.playTone(ctx, 247, 74, 0.34, 0.26, "square", 0.02);
          this.playFilteredNoise(ctx, 0.32, 0.32, "bandpass", 1400, 240, 1.5, 0.01);
        }
        return;

      case "shield-parry":
        if (!this.checkCooldown(ctx, "shield-parry", 0.08)) return;
        // Signature bright metallic anvil harmonics + heavy sub-bass slow-mo drop
        this.playTone(ctx, 880, 920, 0.26, 0.22, "triangle", 0);
        this.playTone(ctx, 1318.5, 1360, 0.3, 0.19, "sine", 0.01);
        this.playTone(ctx, 2110, 1980, 0.22, 0.14, "sine", 0.015);
        this.playTone(ctx, 52, 30, 0.34, 0.45, "sine", 0);
        this.playFilteredNoise(ctx, 0.18, 0.24, "bandpass", 2400, 1100, 3.2, 0);
        return;

      case "shield-throw":
        if (!this.checkCooldown(ctx, "shield-throw", 0.08)) return;
        this.playTone(ctx, 290, 560, 0.18, 0.18, "sawtooth");
        this.playFilteredNoise(ctx, 0.2, 0.2, "bandpass", 1600, 720, 2.4);
        return;

      case "shield-embed":
        if (!this.checkCooldown(ctx, "shield-embed", 0.09)) return;
        this.playTone(ctx, 185, 145, 0.22, 0.24, "sawtooth");
        this.playTone(ctx, 277.2, 235, 0.2, 0.18, "square", 0.02);
        this.playFilteredNoise(ctx, 0.22, 0.24, "bandpass", 2200, 1200, 2.8);
        return;

      case "shield-catch":
        if (!this.checkCooldown(ctx, "shield-catch", 0.08)) return;
        this.playTone(ctx, 540, 250, 0.075, 0.18, "triangle");
        this.playTone(ctx, 1180, 820, 0.05, 0.12, "sine", 0.02);
        return;

      case "melee-swing": {
        if (!this.checkCooldown(ctx, "melee-swing", 0.06)) return;
        const step = event.comboStep;
        const basePitch = step === 3 ? 95 : step === 2 ? 125 : 145;
        this.playFilteredNoise(ctx, 0.12, 0.18 + step * 0.03, "bandpass", 650, 220, 1.1);
        if (event.hit) {
          this.playTone(ctx, basePitch, 34, 0.18 + step * 0.03, 0.34 + step * 0.04, "sine");
          this.playFilteredNoise(ctx, 0.14, 0.28, "lowpass", 1400, 260, 1.2, 0.01);
        } else {
          this.playTone(ctx, basePitch + 60, 75, 0.1, 0.14, "triangle");
        }
        return;
      }

      case "player-jump":
        if (!this.checkCooldown(ctx, "player-jump", 0.1)) return;
        this.playTone(ctx, 105, 165, 0.09, 0.16, "triangle");
        return;

      case "player-land":
        if (!this.checkCooldown(ctx, "player-land", 0.08)) return;
        if (event.heavy) {
          this.playTone(ctx, 72, 24, 0.28, 0.42, "sine");
          this.playFilteredNoise(ctx, 0.24, 0.3, "lowpass", 520, 110, 1.0);
        } else {
          this.playTone(ctx, 92, 42, 0.11, 0.18, "sine");
        }
        return;

      case "player-footstep":
        if (!this.checkCooldown(ctx, "player-footstep", 0.14)) return;
        this.playTone(
          ctx,
          event.sprinting ? 90 : 76,
          42,
          0.065,
          event.sprinting ? 0.12 : 0.08,
          "sine",
        );
        this.playFilteredNoise(ctx, 0.045, 0.05, "lowpass", 420, 160, 0.9);
        return;

      case "player-damage":
        if (!this.checkCooldown(ctx, "player-damage", 0.07)) return;
        this.playTone(ctx, 125, 44, 0.18, 0.34, "sawtooth");
        this.playFilteredNoise(ctx, 0.15, 0.26, "lowpass", 920, 200, 1.1);
        return;

      case "enemy-telegraph-green":
        if (!this.checkCooldown(ctx, "telegraph-green", 0.09)) return;
        this.playTone(ctx, 440, 880, 0.19, 0.18, "sine", 0, event.pan);
        this.playTone(ctx, 660, 1120, 0.16, 0.12, "triangle", 0.03, event.pan);
        return;

      case "enemy-hit":
        this.playEnemyHit(ctx, event.enemyKind, event.killed, event.burningKill);
        return;

      case "pickup-collected":
        this.playPickup(ctx, event.pickupKind);
        return;

      case "wave-started":
        if (!this.checkCooldown(ctx, "wave-started", 0.2)) return;
        // Ominous F#2 + C#3 dark-medieval war horn
        this.playTone(ctx, 92.5, 90, 0.55, 0.24, "sawtooth", 0);
        this.playTone(ctx, 138.59, 136, 0.5, 0.18, "sawtooth", 0.05);
        return;

      case "run-victory":
        this.playTone(ctx, 185, 185, 0.22, 0.22, "triangle", 0);
        this.playTone(ctx, 220, 220, 0.22, 0.22, "triangle", 0.12);
        this.playTone(ctx, 277.18, 277.18, 0.26, 0.24, "sawtooth", 0.24);
        this.playTone(ctx, 369.99, 369.99, 0.52, 0.26, "triangle", 0.38);
        return;

      case "run-defeat":
        this.playTone(ctx, 138.59, 130, 0.26, 0.22, "sawtooth", 0);
        this.playTone(ctx, 110, 104, 0.28, 0.22, "sawtooth", 0.2);
        this.playTone(ctx, 92.5, 69.3, 0.55, 0.26, "triangle", 0.42);
        return;
    }
  }

  private playEnemyHit(
    ctx: AudioContext,
    enemyKind: EnemyKind,
    killed: boolean,
    burningKill: boolean,
  ): void {
    const cueKey = killed ? `enemy-kill-${enemyKind}` : `enemy-hit-${enemyKind}`;
    if (!this.checkCooldown(ctx, cueKey, 0.045)) return;

    if (killed) {
      const start = enemyKind === "hell-knight" ? 102 : 165;
      const end = enemyKind === "hell-knight" ? 32 : 54;
      this.playTone(ctx, start, end, 0.28, 0.28, "sawtooth");
      this.playFilteredNoise(ctx, 0.18, 0.2, "bandpass", 900, 280, 1.3);
      if (burningKill) {
        this.playFilteredNoise(ctx, 0.2, 0.14, "highpass", 2600, 1400, 2.0, 0.03);
      }
      return;
    }

    this.playTone(ctx, enemyKind === "hell-knight" ? 150 : 230, 95, 0.08, 0.16, "triangle");
    this.playFilteredNoise(ctx, 0.06, 0.12, "bandpass", 1200, 500, 1.5);
  }

  private playPickup(ctx: AudioContext, kind: PickupKind): void {
    if (!this.checkCooldown(ctx, `pickup-${kind}`, 0.05)) return;
    switch (kind) {
      case "health":
        this.playTone(ctx, 523.25, 659.25, 0.12, 0.16, "sine", 0);
        this.playTone(ctx, 783.99, 783.99, 0.14, 0.14, "sine", 0.06);
        return;
      case "armor":
        this.playTone(ctx, 392, 587.33, 0.11, 0.17, "triangle", 0);
        this.playTone(ctx, 784, 784, 0.12, 0.13, "triangle", 0.05);
        return;
      case "shells":
        this.playTone(ctx, 329.63, 493.88, 0.09, 0.16, "triangle", 0);
        this.playFilteredNoise(ctx, 0.05, 0.08, "bandpass", 1800, 1100, 2.5, 0.02);
        return;
    }
  }

  update(dtSec: number, snapshot: SimSnapshot): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;

    const shouldDrone = this.combatActive && snapshot.mode === "playing";
    if (shouldDrone && !this.droneSubOsc) {
      this.ensureDroneStarted(ctx);
    }
    if (!this.droneGain || !this.droneFilter) {
      return;
    }

    const now = ctx.currentTime;
    const clampedDt = Math.max(0, Math.min(0.1, Number.isFinite(dtSec) ? dtSec : 0));
    this.dronePhaseSec += clampedDt;

    const targetGain = shouldDrone ? DRONE_ACTIVE_GAIN : DRONE_IDLE_GAIN;
    if (Math.abs(targetGain - this.droneTargetGain) > 0.002) {
      this.droneTargetGain = targetGain;
      rampParam(this.droneGain.gain, targetGain, now, 0.15);
    }

    if (shouldDrone) {
      const baseCutoff =
        snapshot.slowMoTimer > 0
          ? 110
          : snapshot.player.hp <= 25
            ? 250 + Math.sin(this.dronePhaseSec * 6.5) * 45
            : 175 + Math.min(60, snapshot.enemiesRemaining * 9);
      if (Math.abs(baseCutoff - this.droneTargetCutoff) > 6) {
        this.droneTargetCutoff = baseCutoff;
        rampParam(this.droneFilter.frequency, baseCutoff, now, 0.12);
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.unsubscribeVisibility?.();
    this.unsubscribeVisibility = null;

    const stopAndDisconnect = (osc: OscillatorNode | null): void => {
      if (!osc) return;
      try {
        osc.stop();
      } catch {
        // Ignore if already stopped
      }
      osc.disconnect();
    };

    stopAndDisconnect(this.droneSubOsc);
    stopAndDisconnect(this.droneSawOsc);
    this.droneFilter?.disconnect();
    this.droneGain?.disconnect();
    this.masterGain?.disconnect();

    this.droneSubOsc = null;
    this.droneSawOsc = null;
    this.droneFilter = null;
    this.droneGain = null;
    this.masterGain = null;
    this.masterTargetGain = 0;
    this.lastAppliedMasterGain = -1;
    this.noiseBuffer = null;
    this.lastCueTimeSec.clear();

    // NEVER close a shared AudioContext — only close a game-owned fallback!
    if (this.ownedContext && this.ctx) {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.ownedContext = false;
  }
}
