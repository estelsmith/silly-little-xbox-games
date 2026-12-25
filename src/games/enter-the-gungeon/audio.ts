import {
  WebAudioLookaheadScheduler,
  acquireAudioContext,
  disconnectOnEnded,
  subscribeVisibilityChange,
} from "../../shared/audio.ts";
import type { GunId, SimEvent } from "./types.ts";

export type GungeonMusicMood = "dungeon" | "boss" | "shop";

// Dark Gungeon D-minor / Phrygian synth grooves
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
const ENEMY_HIT_SFX_COOLDOWN_SEC = 0.035;
const CASING_BOUNCE_SFX_COOLDOWN_SEC = 0.055;
const PICKUP_SFX_COOLDOWN_SEC = 0.035;

export class GungeonAudio {
  private ctx: AudioContext | null = null;
  private ownsContext = false;
  private masterBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private sfxBus: GainNode | null = null;
  private readonly scheduler: WebAudioLookaheadScheduler;
  private musicActive = false;
  private muted = false;
  private mood: GungeonMusicMood = "dungeon";
  private unsubscribeVisibility: (() => void) | null = null;
  private lastEnemyHitSfxTime = -1;
  private lastCasingSfxTime = -1;
  private lastPickupSfxTime = -1;
  private resumePending = false;

  constructor(private readonly getSharedAudioContext?: () => AudioContext | null) {
    this.scheduler = new WebAudioLookaheadScheduler({
      tickMs: SCHEDULER_TICK_MS,
      lookaheadSec: LOOKAHEAD_SEC,
      stepDurationSec: STEP_INTERVAL_SEC,
      loopSteps: 64,
      canSchedule: () => this.musicActive && !this.muted && this.musicBus !== null,
      onStep: (_ctx, when, stepIndex) => {
        this.scheduleMusicStep(when, stepIndex);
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

  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    if (ctx.state === "suspended") {
      this.requestResume(ctx);
    } else if (ctx.state === "running") {
      this.syncMasterGain();
      this.applyFilterForMood();
      if (
        this.musicActive &&
        (typeof document === "undefined" || document.visibilityState !== "hidden")
      ) {
        this.scheduler.start(ctx);
      }
    }
  }

  setMood(mood: GungeonMusicMood): void {
    if (this.mood === mood) {
      return;
    }
    this.mood = mood;
    this.applyFilterForMood();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.syncMasterGain();
  }

  startMusic(): void {
    if (this.musicActive) {
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    this.musicActive = true;
    this.attachVisibilityListener();
    this.syncMasterGain();
    this.applyFilterForMood();
    if (typeof document === "undefined" || document.visibilityState !== "hidden") {
      this.resumeScheduler();
    }
  }

  stopMusic(): void {
    this.musicActive = false;
    this.detachVisibilityListener();
    this.scheduler.stop();
  }

  dispose(): void {
    this.stopMusic();
    this.scheduler.reset();
    this.musicFilter?.disconnect();
    this.musicBus?.disconnect();
    this.sfxBus?.disconnect();
    this.masterBus?.disconnect();
    this.musicFilter = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.masterBus = null;
    if (this.ctx && this.ownsContext) {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.ownsContext = false;
    this.resumePending = false;
    this.lastEnemyHitSfxTime = -1;
    this.lastCasingSfxTime = -1;
    this.lastPickupSfxTime = -1;
  }

  private allowRateLimitedSfx(kind: "enemy-hit" | "casing-bounce" | "pickup"): boolean {
    if (this.muted) {
      return false;
    }
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== "running") {
      if (ctx && ctx.state === "suspended") {
        this.requestResume(ctx);
      }
      return false;
    }
    const now = ctx.currentTime;
    if (kind === "enemy-hit") {
      if (
        this.lastEnemyHitSfxTime >= 0 &&
        now - this.lastEnemyHitSfxTime < ENEMY_HIT_SFX_COOLDOWN_SEC
      ) {
        return false;
      }
      this.lastEnemyHitSfxTime = now;
      return true;
    }
    if (kind === "casing-bounce") {
      if (
        this.lastCasingSfxTime >= 0 &&
        now - this.lastCasingSfxTime < CASING_BOUNCE_SFX_COOLDOWN_SEC
      ) {
        return false;
      }
      this.lastCasingSfxTime = now;
      return true;
    }
    if (this.lastPickupSfxTime >= 0 && now - this.lastPickupSfxTime < PICKUP_SFX_COOLDOWN_SEC) {
      return false;
    }
    this.lastPickupSfxTime = now;
    return true;
  }

  playEvents(events: readonly SimEvent[]): void {
    for (const ev of events) {
      this.playEvent(ev);
    }
  }

  playEvent(ev: SimEvent): void {
    switch (ev.type) {
      case "gun-fire":
        this.playGunshot(ev.gunId);
        break;
      case "reload-start":
        this.playTone("triangle", 320, 210, 0.06, 0.14);
        break;
      case "reload-complete":
        this.playTone("square", 460, 680, 0.06, 0.15);
        this.playTone("triangle", 760, 920, 0.08, 0.16, 0.055);
        break;
      case "dodge-start":
        this.playTone("sine", 240, 480, 0.09, 0.16);
        break;
      case "dodge-land":
        this.playTone("triangle", 150, 75, 0.06, 0.12);
        break;
      case "blank-blast":
        this.playTone("sine", 620, 70, 0.34, 0.3);
        this.playTone("sawtooth", 280, 52, 0.28, 0.22, 0.02);
        break;
      case "table-flip":
        this.playTone("sawtooth", 190, 95, 0.12, 0.22);
        this.playTone("triangle", 320, 140, 0.08, 0.14, 0.05);
        break;
      case "table-break":
        this.playTone("sawtooth", 240, 62, 0.16, 0.24);
        break;
      case "enemy-hit":
        if (this.allowRateLimitedSfx("enemy-hit")) {
          this.playTone("square", 320, 180, 0.045, 0.12);
        }
        break;
      case "enemy-kill":
        this.playTone("sawtooth", ev.isBoss ? 220 : 280, 64, ev.isBoss ? 0.35 : 0.14, 0.24);
        if (ev.isBoss) {
          this.playTone("square", 523.25, 783.99, 0.18, 0.22, 0.12);
        }
        break;
      case "player-hit":
        this.playTone("sawtooth", 170, 58, 0.22, 0.28);
        this.playTone("square", 110, 48, 0.18, 0.2, 0.03);
        break;
      case "pickup":
        if (this.allowRateLimitedSfx("pickup")) {
          this.playTone("sine", 587.33, 880, 0.08, 0.15);
        }
        break;
      case "chest-open":
        this.playTone("triangle", 392, 523.25, 0.11, 0.2);
        this.playTone("triangle", 523.25, 783.99, 0.18, 0.22, 0.09);
        break;
      case "shop-buy":
        this.playTone("sine", 659.25, 987.77, 0.09, 0.18);
        this.playTone("sine", 987.77, 1318.51, 0.13, 0.18, 0.075);
        break;
      case "room-lock":
        this.playTone("sawtooth", 140, 68, 0.14, 0.2);
        break;
      case "room-clear":
        this.playTone("triangle", 440, 554.37, 0.1, 0.18);
        this.playTone("triangle", 554.37, 659.25, 0.12, 0.18, 0.09);
        this.playTone("triangle", 659.25, 880, 0.2, 0.2, 0.18);
        break;
      case "boss-intro":
        this.playTone("sawtooth", 110, 82.41, 0.28, 0.26);
        this.playTone("square", 220, 146.83, 0.34, 0.22, 0.12);
        break;
      case "boss-defeated":
        this.playTone("square", 523.25, 659.25, 0.12, 0.2);
        this.playTone("square", 659.25, 783.99, 0.12, 0.2, 0.11);
        this.playTone("triangle", 783.99, 1046.5, 0.3, 0.24, 0.22);
        break;
      case "explosion":
        this.playTone("sawtooth", 150, 38, 0.28, 0.3);
        this.playTone("triangle", 95, 32, 0.32, 0.24, 0.03);
        break;
      case "casing-bounce":
        if (this.allowRateLimitedSfx("casing-bounce")) {
          this.playTone("sine", 1600, 1280, 0.025, 0.05);
        }
        break;
      case "chamber-enter":
        this.playTone("triangle", 196, 293.66, 0.18, 0.2);
        this.playTone("triangle", 293.66, 392, 0.25, 0.2, 0.15);
        break;
    }
  }

  private playGunshot(gunId: GunId): void {
    switch (gunId) {
      case "sawed-off":
      case "shotgun-full":
        this.playTone("sawtooth", 170, 52, 0.14, 0.26);
        this.playTone("square", 110, 42, 0.11, 0.18, 0.015);
        break;
      case "rpg-launcher":
        this.playTone("sawtooth", 130, 44, 0.22, 0.28);
        break;
      case "laser-rifle":
      case "rogue-special":
        this.playTone("sine", 860, 260, 0.09, 0.18);
        break;
      case "hexagun":
      case "scrambler":
        this.playTone("triangle", 640, 210, 0.11, 0.2);
        break;
      case "crossbow":
        this.playTone("triangle", 420, 190, 0.075, 0.18);
        break;
      default:
        this.playTone("square", 340, 110, 0.075, 0.19);
        break;
    }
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

    this.masterBus = resolved.createGain();
    this.masterBus.gain.value = this.muted ? 0.0001 : 1.0;
    this.masterBus.connect(resolved.destination);

    this.musicBus = resolved.createGain();
    this.musicBus.gain.value = 0.14;

    if (typeof resolved.createBiquadFilter === "function") {
      this.musicFilter = resolved.createBiquadFilter();
      this.musicFilter.type = "lowpass";
      this.musicFilter.frequency.value = this.mood === "shop" ? 720 : 3600;
      this.musicBus.connect(this.musicFilter);
      this.musicFilter.connect(this.masterBus);
    } else {
      this.musicBus.connect(this.masterBus);
    }

    this.sfxBus = resolved.createGain();
    this.sfxBus.gain.value = 0.68;
    this.sfxBus.connect(this.masterBus);
    return resolved;
  }

  private syncMasterGain(): void {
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
        this.syncMasterGain();
        this.applyFilterForMood();
        if (
          this.musicActive &&
          (typeof document === "undefined" || document.visibilityState !== "hidden")
        ) {
          this.scheduler.start(ctx);
        }
      })
      .catch(() => {})
      .finally(() => {
        this.resumePending = false;
      });
  }

  private applyFilterForMood(): void {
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
      if (!this.musicActive) {
        return;
      }
      if (hidden) {
        this.scheduler.stop();
      } else {
        this.resumeScheduler();
      }
    });
  }

  private detachVisibilityListener(): void {
    this.unsubscribeVisibility?.();
    this.unsubscribeVisibility = null;
  }

  private resumeScheduler(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state === "closed") {
      return;
    }
    if (ctx.state === "running") {
      this.syncMasterGain();
      this.applyFilterForMood();
      this.scheduler.start(ctx);
    } else if (ctx.state === "suspended") {
      this.requestResume(ctx);
    }
  }

  private scheduleMusicStep(when: number, stepIndex: number): void {
    const ctx = this.ctx;
    const bus = this.musicBus;
    if (!ctx || !bus || ctx.state !== "running") {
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

    // Crisp percussive pulse on boss beat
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
    if (this.muted) {
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus || ctx.state === "closed") {
      return;
    }
    if (ctx.state === "suspended") {
      this.requestResume(ctx);
      return;
    }
    if (ctx.state !== "running") {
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
    gain.connect(this.sfxBus);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(startAt);
    osc.stop(startAt + safeDuration + 0.01);
  }
}
