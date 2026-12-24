import { disconnectOnEnded } from "../../../shared/audio.ts";
import {
  BOSS_ARRANGEMENT,
  NOTE_A2,
  NOTE_D2,
  NOTE_F2,
  STANDARD_ARRANGEMENT,
  type DrumStyle,
  type SongSection,
} from "./arrangements.ts";
import { MetalSampleBank, type MetalSampleId } from "./sampleBank.ts";
import { WorkerLookaheadScheduler, type LookaheadScheduler } from "./workerScheduler.ts";

// Recorded sample root frequencies (Hz) for accurate multi-sample pitch-shifting
const E1_SAMPLE_HZ = 41.2;
const F1_SAMPLE_HZ = 43.65;
const A1_SAMPLE_HZ = 55.0;
const E4_SAMPLE_HZ = 329.63;
const D5_SAMPLE_HZ = 587.33;

function selectOpenChordSample(targetFreq: number): {
  readonly id: MetalSampleId;
  readonly rate: number;
} {
  if (targetFreq < 82) {
    return { id: "gtr_open_d2", rate: targetFreq / NOTE_D2 };
  }
  if (targetFreq < 98) {
    return { id: "gtr_open_f2", rate: targetFreq / NOTE_F2 };
  }
  return { id: "gtr_open_a2", rate: targetFreq / NOTE_A2 };
}

function selectBassSample(targetGuitarFreq: number): {
  readonly id: MetalSampleId;
  readonly rate: number;
} {
  // Bass plays one octave below the guitar root (Drop D1 = 36.71 Hz up to C2 = 65.41 Hz)
  const bassFreq = targetGuitarFreq * 0.5;
  if (bassFreq < 42.4) {
    return { id: "bass_e1", rate: bassFreq / E1_SAMPLE_HZ };
  }
  if (bassFreq < 49.0) {
    return { id: "bass_f1", rate: bassFreq / F1_SAMPLE_HZ };
  }
  return { id: "bass_a1", rate: bassFreq / A1_SAMPLE_HZ };
}

function selectLeadSample(targetFreq: number): {
  readonly id: MetalSampleId;
  readonly rate: number;
} {
  if (targetFreq >= 450) {
    return { id: "gtr_lead_d5", rate: targetFreq / D5_SAMPLE_HZ };
  }
  return { id: "gtr_lead_e4", rate: targetFreq / E4_SAMPLE_HZ };
}

function isKickStep(
  style: DrumStyle,
  barStep: number,
  doubleKick: boolean,
  hasNote: boolean,
): boolean {
  if (doubleKick) {
    return barStep % 2 === 0 || barStep === 15;
  }
  switch (style) {
    case "thrash":
      return barStep === 0 || barStep === 2 || barStep === 6 || barStep === 8 || barStep === 10;
    case "driving":
      return barStep === 0 || barStep === 3 || barStep === 8 || barStep === 10 || barStep === 14;
    case "groove":
      return barStep === 0 || barStep === 3 || barStep === 6 || barStep === 10 || barStep === 12;
    case "halftime":
      return barStep === 0 || barStep === 3 || barStep === 4 || barStep === 10 || barStep === 12;
    case "solo":
      return barStep % 2 === 0;
    case "dbeat":
      return (
        barStep === 0 ||
        barStep === 3 ||
        barStep === 6 ||
        barStep === 8 ||
        barStep === 10 ||
        barStep === 14
      );
    case "tribal":
      return barStep === 0 || barStep === 4 || barStep === 8 || barStep === 10;
    case "stomp":
      if (!hasNote && barStep !== 0 && barStep !== 8) {
        return false;
      }
      return (
        barStep === 0 ||
        barStep === 2 ||
        barStep === 4 ||
        barStep === 8 ||
        barStep === 10 ||
        barStep === 12
      );
  }
}

function isSnareStep(style: DrumStyle, barStep: number, bar: number): boolean {
  if (style === "halftime") {
    return barStep === 8;
  }
  if (style === "tribal") {
    return bar >= 2 && barStep === 8;
  }
  return barStep === 4 || barStep === 12;
}

const METAL_BPM = 148;
export const STEP_DURATION_SEC = 60 / METAL_BPM / 4; // ~0.10135s per 16th note
export const BEAT_DURATION_SEC = STEP_DURATION_SEC * 4;
const SCHEDULER_INTERVAL_MS = 25;
const SCHEDULE_AHEAD_SEC = 0.14;

// Dedicated mix levels: keep music cleanly tucked beneath punchy game SFX
const MUSIC_BASE_GAIN = 0.3;
const MUSIC_MAX_GAIN = 0.4;
const SFX_MASTER_GAIN = 1.05;

export class MetalAudioEngine {
  private ctx: AudioContext | null = null;
  private finalLimiter: DynamicsCompressorNode | null = null;
  private outputConnected = false;
  private sfxBus: GainNode | null = null;
  private musicMasterBus: GainNode | null = null;
  private musicDuckBus: GainNode | null = null;
  private guitarBus: GainNode | null = null;
  private bassBus: GainNode | null = null;
  private drumBus: GainNode | null = null;
  private kickDuckBus: GainNode | null = null;
  private readonly dspNodes: AudioNode[] = [];
  private readonly activeMusicSources = new Set<{
    readonly src: AudioBufferSourceNode;
    readonly gain: GainNode;
  }>();
  private noiseBuffer: AudioBuffer | null = null;
  private readonly sampleBank: MetalSampleBank;
  private readonly scheduler: LookaheadScheduler;
  private nextStepTime = 0;
  private beatAnchorTime = 0;
  private stepIndex = 0;
  private standardSectionIndex = 0;
  private bossSectionIndex = 0;
  private standardLoopCount = 0;
  private bossLoopCount = 0;
  private bossStepsPlayed = 0;
  private intensity = 0;
  private lastAppliedMusicGain = -1;
  private bossMode = false;
  private overdriveMode = false;
  private running = false;
  private lastEnemyHitTimeSec = -1;
  private lastEnemyDeathTimeSec = -1;
  private lastShieldBlockTimeSec = -1;
  private lastExplosionTimeSec = -1;
  private lastFlameVentTimeSec = -1;

  constructor(
    private readonly createContext?: () => AudioContext | null,
    preloadedSamples?: ReadonlyMap<MetalSampleId, AudioBuffer>,
    scheduler?: LookaheadScheduler,
    private readonly ownsContext = true,
  ) {
    this.sampleBank = new MetalSampleBank(preloadedSamples);
    this.scheduler = scheduler ?? new WorkerLookaheadScheduler(SCHEDULER_INTERVAL_MS);
  }

  get ownsAudioContext(): boolean {
    return this.ownsContext;
  }

  get currentSectionId(): string {
    const arrangement = this.bossMode ? BOSS_ARRANGEMENT : STANDARD_ARRANGEMENT;
    const activeSectionIndex = this.bossMode ? this.bossSectionIndex : this.standardSectionIndex;
    const section = arrangement[activeSectionIndex % arrangement.length];
    return section?.id ?? "verse-thrash";
  }

  resetArrangement(): void {
    this.stepIndex = 0;
    this.standardSectionIndex = 0;
    this.bossSectionIndex = 0;
    this.standardLoopCount = 0;
    this.bossLoopCount = 0;
    this.bossStepsPlayed = 0;
    this.bossMode = false;
    this.overdriveMode = false;
    this.lastEnemyHitTimeSec = -1;
    this.lastEnemyDeathTimeSec = -1;
    this.lastShieldBlockTimeSec = -1;
    this.lastExplosionTimeSec = -1;
    this.lastFlameVentTimeSec = -1;
  }

  setIntensity(value: number): void {
    this.intensity = Math.max(0, Math.min(1, value));
    if (this.ctx && this.ctx.state === "running" && this.musicMasterBus) {
      const target = MUSIC_BASE_GAIN + this.intensity * (MUSIC_MAX_GAIN - MUSIC_BASE_GAIN);
      if (Math.abs(target - this.lastAppliedMusicGain) < 0.002) {
        return;
      }
      this.lastAppliedMusicGain = target;
      const now = this.ctx.currentTime;
      const param = this.musicMasterBus.gain as AudioParam & {
        cancelScheduledValues?: (startTime: number) => AudioParam;
        setTargetAtTime?: (target: number, startTime: number, timeConstant: number) => AudioParam;
      };
      if (typeof param.cancelScheduledValues === "function") {
        param.cancelScheduledValues(now);
      }
      param.setValueAtTime(typeof param.value === "number" ? param.value : target, now);
      if (typeof param.setTargetAtTime === "function") {
        param.setTargetAtTime(target, now, 0.03);
      } else {
        param.setValueAtTime(target, now);
      }
    }
  }

  setBossMode(active: boolean): void {
    if (this.bossMode !== active) {
      if (active) {
        this.bossMode = true;
        this.stepIndex = 0;
        this.bossStepsPlayed = 0;
      } else {
        this.bossMode = false;
        this.stepIndex = 0;
        if (this.bossStepsPlayed > 0) {
          this.bossStepsPlayed = 0;
          this.advanceSectionIndex(false);
          this.advanceSectionIndex(true);
        }
      }
    }
  }

  private advanceSectionIndex(forBoss: boolean): void {
    if (forBoss) {
      this.bossSectionIndex += 1;
      if (this.bossSectionIndex >= BOSS_ARRANGEMENT.length) {
        this.bossSectionIndex = 0;
        this.bossLoopCount += 1;
      }
    } else {
      this.standardSectionIndex += 1;
      if (this.standardSectionIndex >= STANDARD_ARRANGEMENT.length) {
        this.standardSectionIndex = 0;
        this.standardLoopCount += 1;
      }
    }
  }

  setOverdrive(active: boolean): void {
    this.overdriveMode = active;
  }

  /**
   * Returns 0..1 position within the current quarter-note beat (0 and 1 are on the beat).
   */
  getBeatPhase(): number {
    if (!this.running || !this.ctx || this.ctx.state !== "running") {
      return 0;
    }
    const elapsed = this.ctx.currentTime - this.beatAnchorTime;
    const mod = ((elapsed % BEAT_DURATION_SEC) + BEAT_DURATION_SEC) % BEAT_DURATION_SEC;
    return mod / BEAT_DURATION_SEC;
  }

  /**
   * Returns true if the current time is within `tolerance` (0..0.5) of a quarter-note beat.
   */
  isOnBeat(tolerance = 0.18): boolean {
    if (!this.running || !this.ctx || this.ctx.state !== "running") {
      return false;
    }
    const phase = this.getBeatPhase();
    return phase <= tolerance || phase >= 1 - tolerance;
  }

  private setFilterGain(filter: BiquadFilterNode, now: number, gainDb: number): void {
    const maybeGain = (filter as { gain?: AudioParam }).gain;
    maybeGain?.setValueAtTime(gainDb, now);
  }

  private stopActiveMusicSources(): void {
    for (const entry of this.activeMusicSources) {
      entry.src.onended = null;
      try {
        entry.src.stop();
      } catch {
        // Already stopped
      }
      try {
        entry.src.disconnect();
        entry.gain.disconnect();
      } catch {
        // Already disconnected
      }
    }
    this.activeMusicSources.clear();
  }

  private resetAudioGraph(): void {
    this.stopActiveMusicSources();
    for (const node of this.dspNodes) {
      try {
        node.disconnect();
      } catch {
        // Already disconnected
      }
    }
    this.dspNodes.length = 0;
    this.finalLimiter = null;
    this.outputConnected = false;
    this.ctx = null;
    this.sfxBus = null;
    this.musicMasterBus = null;
    this.musicDuckBus = null;
    this.guitarBus = null;
    this.bassBus = null;
    this.drumBus = null;
    this.kickDuckBus = null;
    this.noiseBuffer = null;
    this.lastAppliedMusicGain = -1;
    this.lastEnemyHitTimeSec = -1;
    this.lastEnemyDeathTimeSec = -1;
    this.lastShieldBlockTimeSec = -1;
    this.lastExplosionTimeSec = -1;
    this.lastFlameVentTimeSec = -1;
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) {
      if (this.ctx.state === "closed") {
        this.resetAudioGraph();
      } else {
        if (this.ctx.state === "suspended") {
          void this.ctx.resume().catch(() => {});
        }
        return this.ctx;
      }
    }

    let ctx: AudioContext | null = null;
    if (this.createContext) {
      ctx = this.createContext();
    } else if (typeof window !== "undefined" && typeof window.AudioContext === "function") {
      ctx = new window.AudioContext();
    }
    if (!ctx || ctx.state === "closed") {
      return null;
    }
    this.ctx = ctx;
    const now = ctx.currentTime;

    // Kick off async decoding of all CC0 FLAC guitar/bass/drum samples immediately
    void this.sampleBank.load(ctx);

    // 1. Final gentle output limiter (prevents clipping while keeping SFX loud & crisp)
    const finalLimiter = ctx.createDynamicsCompressor();
    const limParams = finalLimiter as unknown as {
      threshold?: AudioParam;
      knee?: AudioParam;
      ratio?: AudioParam;
      attack?: AudioParam;
      release?: AudioParam;
    };
    limParams.threshold?.setValueAtTime(-3, now);
    limParams.knee?.setValueAtTime(6, now);
    limParams.ratio?.setValueAtTime(10, now);
    limParams.attack?.setValueAtTime(0.002, now);
    limParams.release?.setValueAtTime(0.08, now);
    finalLimiter.connect(ctx.destination);
    this.finalLimiter = finalLimiter;
    this.outputConnected = true;

    // 2. Dedicated SFX Bus (bypasses music compressor so gunshots & hits always punch on top!)
    const sfxGain = ctx.createGain();
    sfxGain.gain.setValueAtTime(SFX_MASTER_GAIN, now);
    sfxGain.connect(finalLimiter);
    this.sfxBus = sfxGain;

    // 3. Dedicated Music Master Bus (tucked cleanly beneath SFX, with its own warmth & glue)
    const musicMaster = ctx.createGain();
    const initialMusicGain = MUSIC_BASE_GAIN + this.intensity * (MUSIC_MAX_GAIN - MUSIC_BASE_GAIN);
    musicMaster.gain.setValueAtTime(initialMusicGain, now);
    this.lastAppliedMusicGain = initialMusicGain;
    const musicDuck = ctx.createGain();
    musicDuck.gain.setValueAtTime(1, now);

    const musicWarmth = ctx.createBiquadFilter();
    musicWarmth.type = "lowshelf";
    musicWarmth.frequency.setValueAtTime(110, now);
    this.setFilterGain(musicWarmth, now, 2.5);

    const musicComp = ctx.createDynamicsCompressor();
    const compParams = musicComp as unknown as {
      threshold?: AudioParam;
      knee?: AudioParam;
      ratio?: AudioParam;
      attack?: AudioParam;
      release?: AudioParam;
    };
    compParams.threshold?.setValueAtTime(-14, now);
    compParams.knee?.setValueAtTime(12, now);
    compParams.ratio?.setValueAtTime(4, now);
    compParams.attack?.setValueAtTime(0.008, now);
    compParams.release?.setValueAtTime(0.15, now);

    musicMaster.connect(musicDuck);
    musicDuck.connect(musicWarmth);
    musicWarmth.connect(musicComp);
    musicComp.connect(finalLimiter);

    this.musicMasterBus = musicMaster;
    this.musicDuckBus = musicDuck;

    // 4. Kick-Sidechained Guitar & Bass Sub-Bus
    const kickDuck = ctx.createGain();
    kickDuck.gain.setValueAtTime(1, now);
    kickDuck.connect(musicMaster);
    this.kickDuckBus = kickDuck;

    // 5. Real Recorded Guitar Bus (warm low-mid body, smooth top end)
    const guitarInput = ctx.createGain();
    guitarInput.gain.setValueAtTime(0.68, now);
    const guitarHp = ctx.createBiquadFilter();
    guitarHp.type = "highpass";
    guitarHp.frequency.setValueAtTime(75, now);
    const guitarBody = ctx.createBiquadFilter();
    guitarBody.type = "peaking";
    guitarBody.frequency.setValueAtTime(175, now);
    guitarBody.Q.setValueAtTime(0.9, now);
    this.setFilterGain(guitarBody, now, 2.5);
    const guitarLp = ctx.createBiquadFilter();
    guitarLp.type = "lowpass";
    guitarLp.frequency.setValueAtTime(5800, now);

    guitarInput.connect(guitarHp);
    guitarHp.connect(guitarBody);
    guitarBody.connect(guitarLp);
    guitarLp.connect(kickDuck);
    this.guitarBus = guitarInput;

    // 6. Real Picked Electric Bass Bus
    const bassInput = ctx.createGain();
    bassInput.gain.setValueAtTime(0.9, now);
    const bassShelf = ctx.createBiquadFilter();
    bassShelf.type = "lowshelf";
    bassShelf.frequency.setValueAtTime(95, now);
    this.setFilterGain(bassShelf, now, 3.8);
    const bassLp = ctx.createBiquadFilter();
    bassLp.type = "lowpass";
    bassLp.frequency.setValueAtTime(1500, now);

    bassInput.connect(bassShelf);
    bassShelf.connect(bassLp);
    bassLp.connect(kickDuck);
    this.bassBus = bassInput;

    // 7. Real Acoustic Rock/Metal Drum Bus
    const drumInput = ctx.createGain();
    drumInput.gain.setValueAtTime(0.95, now);
    drumInput.connect(musicMaster);
    this.drumBus = drumInput;
    this.dspNodes.push(
      finalLimiter,
      sfxGain,
      musicMaster,
      musicDuck,
      musicWarmth,
      musicComp,
      kickDuck,
      guitarInput,
      guitarHp,
      guitarBody,
      guitarLp,
      bassInput,
      bassShelf,
      bassLp,
      drumInput,
    );

    // 8. White noise buffer for punchy combat SFX (gunshots, explosions, dashes)
    const length = Math.floor(ctx.sampleRate * 0.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;

    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }

    return ctx;
  }

  private getRunningContext(): AudioContext | null {
    const ctx = this.ensureContext();
    if (!ctx) {
      return null;
    }
    if (ctx.state === "closed") {
      this.resetAudioGraph();
      return null;
    }
    if (ctx.state !== "running") {
      return null;
    }
    if (this.finalLimiter && !this.outputConnected) {
      this.finalLimiter.connect(ctx.destination);
      this.outputConnected = true;
    }
    return ctx;
  }

  prewarmSamples(): void {
    const ctx = this.ctx ?? this.createContext?.() ?? null;
    if (ctx && ctx.state === "running") {
      void this.sampleBank.load(ctx);
    }
  }

  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    const ctx = this.ensureContext();
    if (ctx && this.finalLimiter && !this.outputConnected) {
      this.finalLimiter.connect(ctx.destination);
      this.outputConnected = true;
    }
    if (ctx && this.musicDuckBus) {
      const now = ctx.currentTime;
      const gain = this.musicDuckBus.gain;
      const cancel = (gain as { cancelScheduledValues?: (t: number) => AudioParam })
        .cancelScheduledValues;
      if (typeof cancel === "function") {
        cancel.call(gain, now);
      }
      gain.setValueAtTime(1, now);
    }
    this.nextStepTime = ctx ? ctx.currentTime : 0;
    this.beatAnchorTime = this.nextStepTime - (this.stepIndex % 4) * STEP_DURATION_SEC;

    this.scheduler.start(() => {
      this.schedulePendingSteps();
    });
  }

  stop(): void {
    this.running = false;
    this.scheduler.stop();
    this.stopActiveMusicSources();
    if (this.ctx && this.ctx.state === "running" && this.musicDuckBus) {
      const now = this.ctx.currentTime;
      const gain = this.musicDuckBus.gain;
      const cancel = (gain as { cancelScheduledValues?: (t: number) => AudioParam })
        .cancelScheduledValues;
      if (typeof cancel === "function") {
        cancel.call(gain, now);
      }
      const currentVal = typeof gain.value === "number" ? gain.value : 1;
      gain.setValueAtTime(currentVal, now);
      gain.linearRampToValueAtTime(0, now + 0.02);
    }
  }

  /**
   * Stops playback and disconnects the persistent limiter/filter DSP chain from the
   * shared AudioContext destination while preserving the decoded FLAC sample cache.
   * Reconnected automatically on the next `start()`.
   */
  suspendOutput(): void {
    this.stop();
    if (this.finalLimiter && this.outputConnected) {
      try {
        this.finalLimiter.disconnect();
      } catch {
        // Already disconnected
      }
      this.outputConnected = false;
    }
  }

  dispose(): void {
    this.running = false;
    this.scheduler.dispose();
    this.sampleBank.clear();
    this.resetArrangement();
    const ctxToClose = this.ownsContext ? this.ctx : null;
    this.resetAudioGraph();
    if (ctxToClose) {
      void ctxToClose.close().catch(() => {});
    }
  }

  schedulePendingSteps(): void {
    if (!this.running) {
      return;
    }
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }

    if (this.nextStepTime < ctx.currentTime - STEP_DURATION_SEC) {
      this.nextStepTime = ctx.currentTime;
      this.beatAnchorTime = ctx.currentTime - (this.stepIndex % 4) * STEP_DURATION_SEC;
    }

    while (this.nextStepTime < ctx.currentTime + SCHEDULE_AHEAD_SEC) {
      this.playSequencerStep(ctx, this.nextStepTime);
      this.nextStepTime += STEP_DURATION_SEC;
    }
  }

  private playSample(
    ctx: AudioContext,
    sampleId: MetalSampleId,
    destination: AudioNode | null,
    now: number,
    volume: number,
    playbackRate = 1,
    maxDurationSec?: number,
  ): boolean {
    if (!destination) {
      return false;
    }
    const buffer = this.sampleBank.getBuffer(sampleId);
    if (!buffer) {
      return false;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const rateParam = (src as { playbackRate?: AudioParam }).playbackRate;
    rateParam?.setValueAtTime(Math.max(0.25, Math.min(4, playbackRate)), now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, now);

    const entry = { src, gain };
    this.activeMusicSources.add(entry);
    src.connect(gain);
    gain.connect(destination);
    src.onended = (): void => {
      src.onended = null;
      this.activeMusicSources.delete(entry);
      try {
        src.disconnect();
        gain.disconnect();
      } catch {
        // Ignore already disconnected audio nodes
      }
    };

    src.start(now);
    if (maxDurationSec !== undefined) {
      const fadeStart = Math.max(now + 0.015, now + maxDurationSec - 0.035);
      gain.gain.setValueAtTime(volume, fadeStart);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + maxDurationSec);
      src.stop(now + maxDurationSec + 0.01);
    }
    return true;
  }

  private duckMusicForBigSfx(now: number, dipLevel = 0.62, recoverSec = 0.28): void {
    if (!this.running || !this.musicDuckBus) return;
    const gain = this.musicDuckBus.gain;
    const cancel = (gain as { cancelScheduledValues?: (t: number) => AudioParam })
      .cancelScheduledValues;
    if (typeof cancel === "function") {
      cancel.call(gain, now);
    }
    const currentVal = typeof gain.value === "number" ? gain.value : 1;
    const targetDip = Math.min(currentVal, dipLevel);
    gain.setValueAtTime(currentVal, now);
    gain.linearRampToValueAtTime(targetDip, now + 0.005);
    gain.linearRampToValueAtTime(1.0, now + 0.005 + recoverSec);
  }

  private playSequencerStep(ctx: AudioContext, now: number): void {
    const step = this.stepIndex % 64;
    const barStep = step % 16;
    const bar = Math.floor(step / 16);
    if (barStep % 4 === 0) {
      this.beatAnchorTime = now;
    }

    const arrangement = this.bossMode ? BOSS_ARRANGEMENT : STANDARD_ARRANGEMENT;
    const activeSectionIndex = this.bossMode ? this.bossSectionIndex : this.standardSectionIndex;
    const loopCount = this.bossMode ? this.bossLoopCount : this.standardLoopCount;
    const section: SongSection | undefined = arrangement[activeSectionIndex % arrangement.length];

    if (this.bossMode) {
      this.bossStepsPlayed += 1;
    }

    this.stepIndex += 1;
    if (this.stepIndex % 64 === 0) {
      this.advanceSectionIndex(this.bossMode);
    }
    if (!section) {
      return;
    }

    const level = this.overdriveMode ? Math.max(0.9, this.intensity) : this.intensity;
    const note = section.riff[step] ?? null;
    const guitarDropped = section.guitarDropBars?.includes(bar) ?? false;

    // 1. Real CC0 Picked Electric Bass + Distorted Guitar Power Chords
    if (note) {
      const durSec =
        note.articulation === "chug"
          ? STEP_DURATION_SEC * 1.4
          : note.steps * STEP_DURATION_SEC * 1.15;

      const bass = selectBassSample(note.freq);
      const baseBassVol = (note.accent ? 0.85 : 0.64) + level * 0.16;
      const bassVol = guitarDropped ? baseBassVol * 1.16 : baseBassVol;
      this.playSample(ctx, bass.id, this.bassBus, now, bassVol, bass.rate, durSec + 0.04);

      if (!guitarDropped) {
        const guitarVol =
          level >= 0.22 ? (note.accent ? 0.72 : 0.54) + level * 0.18 : note.accent ? 0.48 : 0.34;

        if (note.articulation === "chug") {
          this.playSample(
            ctx,
            "gtr_chug_d2",
            this.guitarBus,
            now,
            guitarVol,
            note.freq / NOTE_D2,
            durSec,
          );
        } else if (note.articulation === "pinch") {
          const chord = selectOpenChordSample(note.freq);
          this.playSample(ctx, chord.id, this.guitarBus, now, guitarVol * 0.82, chord.rate, durSec);
          const lead = selectLeadSample(note.freq * 6);
          this.playSample(
            ctx,
            lead.id,
            this.guitarBus,
            now,
            guitarVol * 0.56,
            lead.rate,
            durSec * 1.1,
          );
        } else {
          const chord = selectOpenChordSample(note.freq);
          this.playSample(ctx, chord.id, this.guitarBus, now, guitarVol, chord.rate, durSec);
        }
      }
    }

    // 2. Real CC0 Acoustic Drums with Per-Section Grooves & Rotating Bar-4 Fills
    const isBar4Fill = bar === 3 && barStep >= 12 && level >= 0.25;
    const allowDoubleKick = section.drumStyle !== "stomp" && section.drumStyle !== "tribal";
    const isDoubleKick =
      allowDoubleKick &&
      (this.overdriveMode ||
        (this.bossMode && section.drumStyle === "halftime" && bar >= 2 && barStep % 2 === 0) ||
        (level >= 0.68 && bar >= 2 && (barStep % 2 === 0 || barStep === 15)));

    if (!isBar4Fill && isKickStep(section.drumStyle, barStep, isDoubleKick, note !== null)) {
      this.triggerDrumKick(ctx, now, 0.8 + level * 0.2);
    }

    if (!isBar4Fill && level >= 0.14 && isSnareStep(section.drumStyle, barStep, bar)) {
      this.playSample(ctx, "drum_snare", this.drumBus, now, 0.84 + level * 0.18);
    }

    if (isBar4Fill) {
      this.triggerBar4Fill(ctx, now, barStep, (activeSectionIndex + loopCount * 3) % 6);
    }

    // Per-style cymbal & war-tom riding patterns
    if (section.drumStyle === "tribal") {
      if (!isBar4Fill) {
        if (barStep === 2 || barStep === 6 || barStep === 14) {
          this.playSample(ctx, "drum_tom_lo", this.drumBus, now, 0.62 + level * 0.14, 0.95);
        } else if (barStep === 3 || barStep === 11) {
          this.playSample(ctx, "drum_tom_hi", this.drumBus, now, 0.54 + level * 0.12, 1.06);
        } else if (bar < 2 && barStep === 12) {
          this.playSample(ctx, "drum_tom_lo", this.drumBus, now, 0.72, 0.92);
        }
        if (bar >= 2 && barStep % 4 === 0) {
          this.playSample(ctx, "drum_china", this.drumBus, now, 0.34 + level * 0.14);
        }
      }
    } else if (section.drumStyle === "stomp") {
      // Respect full-band silence gaps on rest steps so stop-start slams hit hard
      if (note !== null) {
        if (note.articulation === "open") {
          this.playSample(ctx, "drum_china", this.drumBus, now, 0.36 + level * 0.14);
        } else if (barStep % 2 === 0) {
          this.playSample(ctx, "drum_hihat", this.drumBus, now, 0.34 + level * 0.12);
        }
      }
    } else if (section.drumStyle === "halftime") {
      if (barStep % 4 === 0) {
        this.playSample(ctx, "drum_china", this.drumBus, now, 0.36 + level * 0.14);
      }
    } else if (section.drumStyle === "dbeat") {
      if (barStep % 2 === 0) {
        const hatAccent = barStep % 4 === 0 ? 1.24 : 0.84;
        this.playSample(ctx, "drum_hihat", this.drumBus, now, (0.34 + level * 0.14) * hatAccent);
      }
      if (level >= 0.65 && bar >= 2 && barStep % 4 === 0) {
        this.playSample(ctx, "drum_china", this.drumBus, now, 0.32 + level * 0.12);
      }
    } else if (barStep % 2 === 0) {
      const hatAccent = barStep % 4 === 0 ? 1.15 : 0.78;
      this.playSample(ctx, "drum_hihat", this.drumBus, now, (0.32 + level * 0.14) * hatAccent);
      if (loopCount > 0 && level >= 0.7 && bar === 3 && barStep % 4 === 0 && !isBar4Fill) {
        this.playSample(ctx, "drum_china", this.drumBus, now, 0.32);
      }
    }

    // Section-start Crash / China accents (with subtle pass-over-pass variation on bar 2)
    if (barStep === 0 && (bar === 0 || bar === 2)) {
      const preferChina = (section.useChinaAccent ?? false) || this.bossMode;
      const useChina = bar === 2 && loopCount % 2 === 1 ? !preferChina : preferChina;
      const cymbalId: MetalSampleId = useChina ? "drum_china" : "drum_crash";
      this.playSample(ctx, cymbalId, this.drumBus, now, bar === 0 ? 0.62 : 0.44 + level * 0.14);
    }

    // 3. Melodic Chorus Hook / Twin-Guitar Harmony / Shred Solo Lead Guitar
    const playLead =
      !guitarDropped && (section.leadAlwaysOn === true || level >= 0.52 || this.overdriveMode);
    if (playLead) {
      const leadFreq = section.lead[step] ?? 0;
      if (leadFreq > 0) {
        const harmonyFreq = section.leadHarmony?.[step] ?? 0;
        const playHarmony =
          harmonyFreq > 0 && (!section.harmonyOnRepeatOnly || loopCount > 0 || this.overdriveMode);

        const lead = selectLeadSample(leadFreq);
        const baseLeadVol = section.drumStyle === "solo" ? 0.58 : this.overdriveMode ? 0.5 : 0.42;
        const leadVol = playHarmony ? baseLeadVol * 0.9 : baseLeadVol;
        this.playSample(
          ctx,
          lead.id,
          this.guitarBus,
          now,
          leadVol,
          lead.rate,
          STEP_DURATION_SEC * 2.1,
        );

        if (playHarmony) {
          const harmony = selectLeadSample(harmonyFreq);
          this.playSample(
            ctx,
            harmony.id,
            this.guitarBus,
            now,
            baseLeadVol * 0.68,
            harmony.rate,
            STEP_DURATION_SEC * 2.1,
          );
        }
      }
    }
  }

  private triggerBar4Fill(ctx: AudioContext, now: number, barStep: number, variant: number): void {
    if (variant === 0) {
      // Classic descending snare -> high tom -> mid tom -> floor tom roll
      if (barStep === 12) this.playSample(ctx, "drum_snare", this.drumBus, now, 0.92);
      if (barStep === 13) this.playSample(ctx, "drum_tom_hi", this.drumBus, now, 0.84, 1.12);
      if (barStep === 14) this.playSample(ctx, "drum_tom_hi", this.drumBus, now, 0.86, 0.94);
      if (barStep === 15) this.playSample(ctx, "drum_tom_lo", this.drumBus, now, 0.92, 0.96);
    } else if (variant === 1) {
      // Double-kick + double snare crack burst
      if (barStep === 12 || barStep === 13) this.triggerDrumKick(ctx, now, 0.9);
      if (barStep === 14 || barStep === 15) {
        this.playSample(ctx, "drum_snare", this.drumBus, now, 0.95);
      }
    } else if (variant === 2) {
      // Syncopated tom + kick metal gallops
      if (barStep === 12) this.playSample(ctx, "drum_tom_hi", this.drumBus, now, 0.88, 1.05);
      if (barStep === 13) this.triggerDrumKick(ctx, now, 0.88);
      if (barStep === 14) this.playSample(ctx, "drum_tom_lo", this.drumBus, now, 0.92, 1.0);
      if (barStep === 15) this.playSample(ctx, "drum_snare", this.drumBus, now, 0.95);
    } else if (variant === 3) {
      // Heavy snare flam + china stab turnaround
      if (barStep === 12) this.playSample(ctx, "drum_snare", this.drumBus, now, 0.92);
      if (barStep === 14) this.playSample(ctx, "drum_snare", this.drumBus, now, 0.98);
      if (barStep === 15) {
        this.triggerDrumKick(ctx, now, 0.95);
        this.playSample(ctx, "drum_china", this.drumBus, now, 0.56);
      }
    } else if (variant === 4) {
      // Fast 16th-note kick-tom-kick-snare+china metal cascade
      if (barStep === 12) this.triggerDrumKick(ctx, now, 0.9);
      if (barStep === 13) this.playSample(ctx, "drum_tom_hi", this.drumBus, now, 0.88, 1.08);
      if (barStep === 14) this.triggerDrumKick(ctx, now, 0.92);
      if (barStep === 15) {
        this.playSample(ctx, "drum_snare", this.drumBus, now, 0.98);
        this.playSample(ctx, "drum_china", this.drumBus, now, 0.52);
      }
    } else {
      // Dramatic stop-pause + heavy double floor-tom & crash slam
      if (barStep === 12) this.playSample(ctx, "drum_snare", this.drumBus, now, 0.95);
      if (barStep === 14) {
        this.triggerDrumKick(ctx, now, 0.92);
        this.playSample(ctx, "drum_tom_lo", this.drumBus, now, 0.94, 0.92);
      }
      if (barStep === 15) {
        this.playSample(ctx, "drum_snare", this.drumBus, now, 0.98);
        this.playSample(ctx, "drum_crash", this.drumBus, now, 0.56);
      }
    }
  }

  private duckForKick(now: number): void {
    if (this.kickDuckBus) {
      const gain = this.kickDuckBus.gain;
      const cancel = (gain as { cancelScheduledValues?: (t: number) => AudioParam })
        .cancelScheduledValues;
      if (typeof cancel === "function") {
        cancel.call(gain, now);
      }
      const currentVal = typeof gain.value === "number" ? gain.value : 1;
      const targetDip = Math.min(currentVal, 0.84);
      gain.setValueAtTime(currentVal, now);
      gain.linearRampToValueAtTime(targetDip, now + 0.004);
      gain.linearRampToValueAtTime(1.0, now + 0.055);
    }
  }

  private triggerDrumKick(ctx: AudioContext, now: number, volume: number): void {
    this.duckForKick(now);
    const humanize = 0.985 + Math.random() * 0.03;
    this.playSample(ctx, "drum_kick", this.drumBus, now, volume, humanize);
  }

  private triggerSfxNoise(
    ctx: AudioContext,
    now: number,
    duration: number,
    filterFreq: number,
    volume: number,
    filterType: BiquadFilterType,
    q = 1,
  ): void {
    if (!this.noiseBuffer || !this.sfxBus) {
      return;
    }
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, now);
    filter.Q.setValueAtTime(q, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxBus);
    disconnectOnEnded(source, [source, filter, gain]);

    source.start(now);
    source.stop(now + duration + 0.01);
  }

  private triggerSfxTone(
    ctx: AudioContext,
    now: number,
    type: OscillatorType,
    startHz: number,
    endHz: number,
    dur: number,
    vol: number,
  ): void {
    if (!this.sfxBus) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endHz), now + dur);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur + 0.015);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  // --- Punchy Combat & Gameplay SFX (routed directly to sfxBus, always loud & clear over music) ---

  playPistolShot(amped = false): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Crisp gunshot crack + mechanical snap + punchy mid-low body
    this.triggerSfxNoise(
      ctx,
      now,
      0.075,
      amped ? 2500 : 1950,
      amped ? 0.58 : 0.52,
      "bandpass",
      0.9,
    );
    this.triggerSfxNoise(ctx, now, 0.032, 4200, 0.3, "highpass");
    this.triggerSfxTone(ctx, now, "sine", 190, 48, 0.095, amped ? 0.5 : 0.45);
    if (amped) {
      // Subtle crisp harmonic ping for Power-Chord rounds (never fights the guitar track)
      this.triggerSfxTone(ctx, now, "triangle", 1180, 620, 0.07, 0.18);
    }
  }

  playShotgunBlast(amped = false): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.duckMusicForBigSfx(now, 0.88, 0.14);
    this.triggerSfxNoise(ctx, now, 0.22, 950, 0.72, "lowpass");
    this.triggerSfxNoise(ctx, now, 0.11, 2400, 0.52, "bandpass", 0.8);
    this.triggerSfxTone(ctx, now, "sine", 145, 32, 0.17, 0.62);
    if (amped) {
      this.triggerSfxTone(ctx, now, "triangle", 980, 420, 0.11, 0.2);
    }
  }

  playSmgShot(amped = false): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerSfxNoise(ctx, now, 0.045, amped ? 2700 : 2250, 0.4, "bandpass", 1.1);
    this.triggerSfxTone(ctx, now, "triangle", 210, 62, 0.055, 0.34);
  }

  playAssaultRifleShot(amped = false): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Controlled tactical rifle bark: crisp upper snap + deeper punch than SMG
    this.triggerSfxNoise(ctx, now, 0.068, amped ? 2350 : 1750, amped ? 0.56 : 0.5, "bandpass", 1.0);
    this.triggerSfxNoise(ctx, now, 0.03, 3900, 0.28, "highpass");
    this.triggerSfxTone(ctx, now, "sine", 165, 44, 0.088, amped ? 0.48 : 0.44);
    if (amped) {
      this.triggerSfxTone(ctx, now, "triangle", 1100, 560, 0.065, 0.17);
    }
  }

  playRailgunBlast(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.duckMusicForBigSfx(now, 0.86, 0.16);
    this.triggerSfxNoise(ctx, now, 0.2, 3100, 0.52, "bandpass", 1.0);
    this.triggerSfxTone(ctx, now, "sawtooth", 840, 120, 0.18, 0.28);
    this.triggerSfxTone(ctx, now, "sine", 180, 40, 0.2, 0.48);
  }

  playDash(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerSfxNoise(ctx, now, 0.16, 1500, 0.46, "bandpass", 0.8);
    this.triggerSfxTone(ctx, now, "sine", 240, 75, 0.13, 0.36);
  }

  playReloadStart(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerSfxNoise(ctx, now, 0.05, 3600, 0.42, "bandpass", 1.4);
    this.triggerSfxTone(ctx, now, "triangle", 520, 260, 0.045, 0.26);
  }

  playReloadComplete(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerSfxNoise(ctx, now, 0.06, 3000, 0.48, "bandpass", 1.2);
    this.triggerSfxTone(ctx, now, "triangle", 320, 620, 0.075, 0.34);
  }

  playReloadPerfect(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Crisp lock-in bolt click + clean ascending fifth shimmer (no jarring chord slam)
    this.triggerSfxNoise(ctx, now, 0.055, 3400, 0.38, "bandpass", 1.5);
    this.triggerSfxTone(ctx, now, "triangle", 587.33, 587.33, 0.11, 0.26);
    this.triggerSfxTone(ctx, now + 0.055, "triangle", 880, 880, 0.18, 0.28);
  }

  playReloadJam(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerSfxTone(ctx, now, "square", 155, 82, 0.1, 0.34);
    this.triggerSfxNoise(ctx, now, 0.05, 1100, 0.28, "bandpass");
  }

  playAmpShockwave(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Subtle, deep shockwave pulse + airy energy sweep that blends smoothly with the soundtrack
    this.duckMusicForBigSfx(now, 0.8, 0.24);
    this.triggerSfxTone(ctx, now, "sine", 140, 36, 0.32, 0.48);
    this.triggerSfxTone(ctx, now, "triangle", 420, 95, 0.22, 0.24);
    this.triggerSfxNoise(ctx, now, 0.26, 950, 0.36, "bandpass", 0.7);
  }

  playShieldBlock(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (
      this.lastShieldBlockTimeSec >= 0 &&
      now >= this.lastShieldBlockTimeSec &&
      now - this.lastShieldBlockTimeSec < 0.04
    ) {
      return;
    }
    this.lastShieldBlockTimeSec = now;
    this.triggerSfxTone(ctx, now, "triangle", 1320, 680, 0.08, 0.44);
    this.triggerSfxNoise(ctx, now, 0.04, 4200, 0.3, "bandpass", 2.0);
  }

  playWaveClear(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Clean, subtle ascending triad chime that sits lightly above the groove
    this.duckMusicForBigSfx(now, 0.86, 0.3);
    this.triggerSfxTone(ctx, now, "triangle", 587.33, 587.33, 0.12, 0.24);
    this.triggerSfxTone(ctx, now + 0.09, "triangle", 698.46, 698.46, 0.12, 0.25);
    this.triggerSfxTone(ctx, now + 0.18, "triangle", 880.0, 880.0, 0.26, 0.28);
  }

  playBossIntro(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Low tense sub-rumble + metallic warning sweep while the soundtrack enters the Boss Breakdown
    this.duckMusicForBigSfx(now, 0.82, 0.35);
    this.triggerSfxTone(ctx, now, "sine", 92, 42, 0.42, 0.42);
    this.triggerSfxTone(ctx, now, "triangle", 220, 110, 0.36, 0.2);
    this.triggerSfxNoise(ctx, now, 0.3, 620, 0.26, "bandpass", 1.2);
  }

  playEnemyHit(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (
      this.lastEnemyHitTimeSec >= 0 &&
      now >= this.lastEnemyHitTimeSec &&
      now - this.lastEnemyHitTimeSec < 0.035
    ) {
      return;
    }
    this.lastEnemyHitTimeSec = now;
    // Tactile meaty impact thump + crisp hit tick
    this.triggerSfxTone(ctx, now, "triangle", 340, 105, 0.065, 0.38);
    this.triggerSfxNoise(ctx, now, 0.03, 2900, 0.26, "bandpass", 1.2);
  }

  playEnemyDeath(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (
      this.lastEnemyDeathTimeSec >= 0 &&
      now >= this.lastEnemyDeathTimeSec &&
      now - this.lastEnemyDeathTimeSec < 0.045
    ) {
      return;
    }
    this.lastEnemyDeathTimeSec = now;
    this.triggerSfxNoise(ctx, now, 0.16, 780, 0.44, "lowpass");
    this.triggerSfxTone(ctx, now, "sawtooth", 150, 44, 0.13, 0.34);
  }

  playGrenadeThrow(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerSfxTone(ctx, now, "sine", 280, 560, 0.1, 0.34);
    this.triggerSfxNoise(ctx, now, 0.08, 1900, 0.22, "bandpass");
  }

  playGrenadeExplosion(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (
      this.lastExplosionTimeSec >= 0 &&
      now >= this.lastExplosionTimeSec &&
      now - this.lastExplosionTimeSec < 0.04
    ) {
      return;
    }
    this.lastExplosionTimeSec = now;
    this.duckMusicForBigSfx(now, 0.78, 0.28);
    this.triggerSfxNoise(ctx, now, 0.42, 620, 0.78, "lowpass");
    this.triggerSfxNoise(ctx, now, 0.16, 1800, 0.42, "bandpass");
    this.triggerSfxTone(ctx, now, "sine", 132, 26, 0.36, 0.72);
  }

  playPlayerHit(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.duckMusicForBigSfx(now, 0.78, 0.22);
    this.triggerSfxTone(ctx, now, "sawtooth", 175, 48, 0.2, 0.56);
    this.triggerSfxNoise(ctx, now, 0.14, 900, 0.42, "lowpass");
  }

  playPickup(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    for (let idx = 0; idx < notes.length; idx += 1) {
      const freq = notes[idx];
      if (freq === undefined) continue;
      this.triggerSfxTone(ctx, now + idx * 0.045, "triangle", freq, freq * 1.02, 0.11, 0.38);
    }
  }

  playBeatHit(streak = 1): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const step = Math.min(7, Math.max(0, streak - 1));
    const baseFreq = 587.33 * Math.pow(1.06, step);
    this.triggerSfxTone(ctx, now, "triangle", baseFreq, baseFreq * 1.25, 0.085, 0.22);
  }

  playAmpArc(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerSfxNoise(ctx, now, 0.12, 3800, 0.42, "bandpass", 2.0);
    this.triggerSfxTone(ctx, now, "sawtooth", 980, 320, 0.14, 0.26);
    this.triggerSfxTone(ctx, now + 0.04, "triangle", 1320, 660, 0.12, 0.22);
  }

  playFlameVent(): void {
    const ctx = this.getRunningContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (
      this.lastFlameVentTimeSec >= 0 &&
      now >= this.lastFlameVentTimeSec &&
      now - this.lastFlameVentTimeSec < 0.04
    ) {
      return;
    }
    this.lastFlameVentTimeSec = now;
    this.triggerSfxNoise(ctx, now, 0.34, 950, 0.48, "bandpass", 0.65);
    this.triggerSfxTone(ctx, now, "sawtooth", 120, 52, 0.28, 0.3);
  }
}
