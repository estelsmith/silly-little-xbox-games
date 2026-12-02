import { MetalSampleBank, type MetalSampleId } from "./sampleBank.ts";

// Drop-D / D-Phrygian heavy metal frequencies (Hz)
const D2 = 73.42;
const EB2 = 77.78;
const F2 = 87.31;
const G2 = 98.0;
const AB2 = 103.83;
const A2 = 110.0;
const BB2 = 116.54;

// Recorded sample root frequencies (Hz) for accurate multi-sample pitch-shifting
const E1_SAMPLE_HZ = 41.2;
const F1_SAMPLE_HZ = 43.65;
const A1_SAMPLE_HZ = 55.0;
const E4_SAMPLE_HZ = 329.63;
const D5_SAMPLE_HZ = 587.33;

// Lead shred notes (Hz)
const D4 = 293.66;
const EB4 = 311.13;
const F4 = 349.23;
const G4 = 392.0;
const AB4 = 415.3;
const A4 = 440.0;
const BB4 = 466.16;
const C5 = 523.25;
const D5 = 587.33;

export type GuitarArticulation = "chug" | "open" | "pinch";

interface RiffNote {
  readonly freq: number;
  readonly articulation: GuitarArticulation;
  readonly steps: number;
  readonly accent?: boolean;
}

type RiffStep = RiffNote | null;

const chug = (freq: number, accent = false): RiffNote => ({
  freq,
  articulation: "chug",
  steps: 1,
  accent,
});

const open = (freq: number, steps: number, accent = true): RiffNote => ({
  freq,
  articulation: "open",
  steps,
  accent,
});

const pinch = (freq: number, steps = 2): RiffNote => ({
  freq,
  articulation: "pinch",
  steps,
  accent: true,
});

// 4-bar (64 x 16th-note) Drop-D heavy groove/thrash riff
// Mixes tight palm-muted gallops with ringing open power chords and a bar-4 turnaround
const MAIN_RIFF: readonly RiffStep[] = [
  // Bar 1: Heavy Drop-D gallop -> Open F -> Chugs -> Open Eb
  open(D2, 2),
  null,
  chug(D2),
  chug(D2),
  open(F2, 2),
  null,
  chug(D2),
  chug(D2),
  chug(D2, true),
  chug(D2),
  open(EB2, 2),
  null,
  chug(D2),
  chug(D2),
  chug(D2, true),
  chug(D2),
  // Bar 2: Syncopated groove -> Open G -> Open F -> Open Eb slam
  open(D2, 2),
  null,
  chug(D2),
  chug(D2),
  open(G2, 2),
  null,
  open(F2, 2),
  null,
  chug(D2, true),
  chug(D2),
  open(EB2, 3),
  null,
  null,
  chug(D2),
  chug(D2),
  chug(D2),
  // Bar 3: Thrash pedal-point climbing A -> Bb -> A -> G
  open(D2, 2),
  null,
  chug(D2),
  open(A2, 2),
  null,
  chug(D2),
  open(BB2, 2),
  null,
  chug(D2),
  chug(D2),
  open(A2, 2),
  null,
  chug(D2),
  chug(D2),
  open(G2, 2),
  null,
  // Bar 4: Heavy chromatic descent + turnaround
  open(BB2, 2),
  null,
  open(A2, 2),
  null,
  open(AB2, 2),
  null,
  open(G2, 2),
  null,
  open(F2, 2),
  null,
  open(EB2, 2),
  null,
  chug(D2, true),
  chug(D2),
  pinch(F2, 2),
  null,
];

// 4-bar crushing half-time breakdown riff for Boss Waves
const BOSS_RIFF: readonly RiffStep[] = [
  // Bar 1
  open(D2, 3),
  null,
  null,
  chug(D2),
  chug(D2, true),
  null,
  open(AB2, 2),
  null,
  chug(D2),
  chug(D2),
  open(D2, 2),
  null,
  chug(D2, true),
  chug(D2),
  open(EB2, 2),
  null,
  // Bar 2
  open(D2, 3),
  null,
  null,
  chug(D2),
  open(F2, 2),
  null,
  open(EB2, 2),
  null,
  chug(D2, true),
  chug(D2),
  chug(D2),
  chug(D2),
  open(AB2, 4),
  null,
  null,
  null,
  // Bar 3
  open(D2, 2),
  null,
  chug(D2),
  chug(D2),
  open(D2, 2),
  null,
  open(BB2, 2),
  null,
  open(A2, 2),
  null,
  chug(D2),
  chug(D2),
  open(AB2, 2),
  null,
  open(G2, 2),
  null,
  // Bar 4
  open(F2, 2),
  null,
  open(EB2, 2),
  null,
  chug(D2, true),
  chug(D2),
  open(AB2, 2),
  null,
  chug(D2, true),
  chug(D2),
  open(EB2, 2),
  null,
  open(D2, 2),
  null,
  pinch(AB2, 2),
  null,
];

// 4-bar D-Phrygian / harmonic-minor lead shred (active at high intensity or overdrive)
const LEAD_RIFF: readonly number[] = [
  // Bar 1
  D4,
  0,
  F4,
  0,
  A4,
  0,
  BB4,
  A4,
  G4,
  0,
  F4,
  EB4,
  D4,
  0,
  F4,
  A4,
  // Bar 2
  G4,
  0,
  A4,
  BB4,
  C5,
  0,
  BB4,
  A4,
  G4,
  F4,
  EB4,
  0,
  D4,
  0,
  0,
  0,
  // Bar 3
  A4,
  0,
  BB4,
  A4,
  D5,
  0,
  C5,
  BB4,
  A4,
  0,
  G4,
  F4,
  G4,
  A4,
  BB4,
  0,
  // Bar 4
  D5,
  0,
  C5,
  BB4,
  A4,
  0,
  AB4,
  G4,
  F4,
  0,
  EB4,
  D4,
  F4,
  A4,
  D5,
  0,
];

function disconnectOnEnded(source: AudioScheduledSourceNode, nodes: readonly AudioNode[]): void {
  source.onended = (): void => {
    source.onended = null;
    for (const node of nodes) {
      node.disconnect();
    }
  };
}

function selectOpenChordSample(targetFreq: number): {
  readonly id: MetalSampleId;
  readonly rate: number;
} {
  if (targetFreq < 82) {
    return { id: "gtr_open_d2", rate: targetFreq / D2 };
  }
  if (targetFreq < 98) {
    return { id: "gtr_open_f2", rate: targetFreq / F2 };
  }
  return { id: "gtr_open_a2", rate: targetFreq / A2 };
}

function selectBassSample(targetGuitarFreq: number): {
  readonly id: MetalSampleId;
  readonly rate: number;
} {
  // Bass plays one octave below the guitar root (Drop D1 = 36.71 Hz up to Bb1 = 58.27 Hz)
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

export const METAL_BPM = 148;
export const STEP_DURATION_SEC = 60 / METAL_BPM / 4; // ~0.10135s per 16th note
export const BEAT_DURATION_SEC = STEP_DURATION_SEC * 4;
const SCHEDULER_INTERVAL_MS = 25;
const SCHEDULE_AHEAD_SEC = 0.14;

export class MetalAudioEngine {
  private ctx: AudioContext | null = null;
  private masterBus: GainNode | null = null;
  private guitarBus: GainNode | null = null;
  private bassBus: GainNode | null = null;
  private drumBus: GainNode | null = null;
  private musicDuckBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private readonly sampleBank: MetalSampleBank;
  private stepTimerId: ReturnType<typeof setInterval> | null = null;
  private nextStepTime = 0;
  private beatAnchorTime = 0;
  private stepIndex = 0;
  private intensity = 0;
  private bossMode = false;
  private overdriveMode = false;
  private running = false;

  constructor(
    private readonly createContext?: () => AudioContext | null,
    preloadedSamples?: ReadonlyMap<MetalSampleId, AudioBuffer>,
  ) {
    this.sampleBank = new MetalSampleBank(preloadedSamples);
  }

  setIntensity(value: number): void {
    this.intensity = Math.max(0, Math.min(1, value));
  }

  setBossMode(active: boolean): void {
    this.bossMode = active;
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
    if (elapsed <= 0) {
      return 0;
    }
    return (elapsed % BEAT_DURATION_SEC) / BEAT_DURATION_SEC;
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

  private ensureContext(): AudioContext | null {
    if (this.ctx) {
      if (this.ctx.state === "suspended") {
        void this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    let ctx: AudioContext | null = null;
    if (this.createContext) {
      ctx = this.createContext();
    } else if (typeof window !== "undefined" && typeof window.AudioContext === "function") {
      ctx = new window.AudioContext();
    }
    if (!ctx) {
      return null;
    }
    this.ctx = ctx;
    const now = ctx.currentTime;

    // Kick off async decoding of all CC0 FLAC guitar/bass/drum samples immediately
    void this.sampleBank.load(ctx);

    // 1. Warm Master Bus + Studio Glue Compressor
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.9, now);

    const masterWarmth = ctx.createBiquadFilter();
    masterWarmth.type = "lowshelf";
    masterWarmth.frequency.setValueAtTime(110, now);
    this.setFilterGain(masterWarmth, now, 3.0);

    const compressor = ctx.createDynamicsCompressor();
    const compParams = compressor as unknown as {
      threshold?: AudioParam;
      knee?: AudioParam;
      ratio?: AudioParam;
      attack?: AudioParam;
      release?: AudioParam;
    };
    compParams.threshold?.setValueAtTime(-12, now);
    compParams.knee?.setValueAtTime(14, now);
    compParams.ratio?.setValueAtTime(4, now);
    compParams.attack?.setValueAtTime(0.008, now);
    compParams.release?.setValueAtTime(0.16, now);

    masterGain.connect(masterWarmth);
    masterWarmth.connect(compressor);
    compressor.connect(ctx.destination);
    this.masterBus = masterGain;

    // 2. Kick-Sidechained Music Bus
    const musicDuck = ctx.createGain();
    musicDuck.gain.setValueAtTime(1, now);
    musicDuck.connect(masterGain);
    this.musicDuckBus = musicDuck;

    // 3. Real Recorded Guitar Bus (clean HPF + smooth top-end warmth — no harsh synth waveshaper!)
    const guitarInput = ctx.createGain();
    guitarInput.gain.setValueAtTime(0.72, now);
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
    guitarLp.frequency.setValueAtTime(6200, now);

    guitarInput.connect(guitarHp);
    guitarHp.connect(guitarBody);
    guitarBody.connect(guitarLp);
    guitarLp.connect(musicDuck);
    this.guitarBus = guitarInput;

    // 4. Real Picked Electric Bass Bus (deep sub shelf + controlled upper lows)
    const bassInput = ctx.createGain();
    bassInput.gain.setValueAtTime(0.92, now);
    const bassShelf = ctx.createBiquadFilter();
    bassShelf.type = "lowshelf";
    bassShelf.frequency.setValueAtTime(95, now);
    this.setFilterGain(bassShelf, now, 4.0);
    const bassLp = ctx.createBiquadFilter();
    bassLp.type = "lowpass";
    bassLp.frequency.setValueAtTime(1600, now);

    bassInput.connect(bassShelf);
    bassShelf.connect(bassLp);
    bassLp.connect(musicDuck);
    this.bassBus = bassInput;

    // 5. Real Acoustic Rock/Metal Drum Bus
    const drumInput = ctx.createGain();
    drumInput.gain.setValueAtTime(1.05, now);
    drumInput.connect(masterGain);
    this.drumBus = drumInput;

    // 6. White noise buffer for non-musical combat SFX (gunshots, explosions)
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

  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    this.stepIndex = 0;
    const ctx = this.ensureContext();
    this.nextStepTime = ctx ? ctx.currentTime : 0;
    this.beatAnchorTime = this.nextStepTime;

    if (typeof globalThis.setInterval === "function") {
      this.stepTimerId = globalThis.setInterval(() => {
        this.schedulePendingSteps();
      }, SCHEDULER_INTERVAL_MS);
    }
  }

  stop(): void {
    this.running = false;
    if (this.stepTimerId !== null && typeof globalThis.clearInterval === "function") {
      globalThis.clearInterval(this.stepTimerId);
      this.stepTimerId = null;
    }
  }

  dispose(): void {
    this.stop();
    this.sampleBank.clear();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterBus = null;
      this.guitarBus = null;
      this.bassBus = null;
      this.drumBus = null;
      this.musicDuckBus = null;
      this.noiseBuffer = null;
    }
  }

  schedulePendingSteps(): void {
    if (!this.running) {
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== "running") {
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

    src.connect(gain);
    gain.connect(destination);
    disconnectOnEnded(src, [src, gain]);

    src.start(now);
    if (maxDurationSec !== undefined) {
      const fadeStart = Math.max(now + 0.015, now + maxDurationSec - 0.035);
      gain.gain.setValueAtTime(volume, fadeStart);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + maxDurationSec);
      src.stop(now + maxDurationSec + 0.01);
    }
    return true;
  }

  private playSequencerStep(ctx: AudioContext, now: number): void {
    const step = this.stepIndex % 64;
    const barStep = step % 16;
    const bar = Math.floor(step / 16);
    if (barStep % 4 === 0) {
      this.beatAnchorTime = now;
    }
    this.stepIndex += 1;

    const level = this.overdriveMode ? Math.max(0.9, this.intensity) : this.intensity;
    const riff = this.bossMode ? BOSS_RIFF : MAIN_RIFF;
    const note = riff[step] ?? null;

    // 1. Real CC0 Picked Electric Bass + Double-Tracked Distorted Guitar Power Chords
    if (note) {
      const durSec =
        note.articulation === "chug"
          ? STEP_DURATION_SEC * 1.45
          : note.steps * STEP_DURATION_SEC * 1.15;

      // Bass hit (one octave below guitar, real picked Yamaha RBX bass)
      const bass = selectBassSample(note.freq);
      const bassVol = (note.accent ? 0.85 : 0.65) + level * 0.2;
      this.playSample(ctx, bass.id, this.bassBus, now, bassVol, bass.rate, durSec + 0.04);

      // Rhythm guitar power chord (always chugs warmly at low intensity, full roar at medium+)
      const guitarVol =
        level >= 0.22 ? (note.accent ? 0.72 : 0.56) + level * 0.22 : note.accent ? 0.44 : 0.32;

      if (note.articulation === "chug") {
        this.playSample(ctx, "gtr_chug_d2", this.guitarBus, now, guitarVol, note.freq / D2, durSec);
      } else if (note.articulation === "pinch") {
        const chord = selectOpenChordSample(note.freq);
        this.playSample(ctx, chord.id, this.guitarBus, now, guitarVol * 0.85, chord.rate, durSec);
        const lead = selectLeadSample(note.freq * 6);
        this.playSample(
          ctx,
          lead.id,
          this.guitarBus,
          now,
          guitarVol * 0.62,
          lead.rate,
          durSec * 1.1,
        );
      } else {
        const chord = selectOpenChordSample(note.freq);
        this.playSample(ctx, chord.id, this.guitarBus, now, guitarVol, chord.rate, durSec);
      }
    }

    // 2. Real CC0 1980s Rock/Metal Acoustic Drums (Big Rusty Drums)
    const isBar4Fill = bar === 3 && barStep >= 12 && level >= 0.28;
    const isDoubleKick =
      this.overdriveMode ||
      (this.bossMode && barStep % 2 === 0) ||
      (level >= 0.6 && (barStep % 2 === 0 || barStep === 15));
    const isGrooveKick = this.bossMode
      ? barStep === 0 || barStep === 3 || barStep === 6 || barStep === 10 || barStep === 12
      : barStep === 0 || barStep === 2 || barStep === 6 || barStep === 8 || barStep === 10;

    if (!isBar4Fill && (isGrooveKick || isDoubleKick)) {
      this.triggerDrumKick(ctx, now, 0.82 + level * 0.24);
    }

    // Snare rimshot on backbeats (half-time on beat 3 during Boss Breakdown, 2 & 4 otherwise)
    const isSnareStep = this.bossMode ? barStep === 8 : barStep === 4 || barStep === 12;
    if (!isBar4Fill && level >= 0.18 && isSnareStep) {
      this.playSample(ctx, "drum_snare", this.drumBus, now, 0.88 + level * 0.22);
    }

    // Bar-4 turnaround snare + tom fill
    if (isBar4Fill) {
      if (barStep === 12) this.playSample(ctx, "drum_snare", this.drumBus, now, 0.95);
      if (barStep === 13) this.playSample(ctx, "drum_tom_hi", this.drumBus, now, 0.82, 1.12);
      if (barStep === 14) this.playSample(ctx, "drum_tom_hi", this.drumBus, now, 0.85, 0.95);
      if (barStep === 15) this.playSample(ctx, "drum_tom_lo", this.drumBus, now, 0.92, 0.96);
    }

    // Tight closed hi-hat on 8ths
    if (barStep % 2 === 0) {
      const hatAccent = barStep % 4 === 0 ? 1.15 : 0.82;
      this.playSample(ctx, "drum_hihat", this.drumBus, now, (0.34 + level * 0.16) * hatAccent);
    }

    // Crash / China cymbal accents
    if (barStep === 0 && (bar === 0 || (bar === 2 && level >= 0.42))) {
      const cymbalId: MetalSampleId = this.bossMode ? "drum_china" : "drum_crash";
      this.playSample(ctx, cymbalId, this.drumBus, now, 0.56 + level * 0.18);
    }

    // 3. Real Recorded Lead Shred Guitar (High intensity >= 0.62 or Overdrive)
    if (level >= 0.62 || this.overdriveMode) {
      const leadFreq = LEAD_RIFF[step] ?? 0;
      if (leadFreq > 0) {
        const freq = this.overdriveMode && bar >= 2 ? leadFreq * 1.5 : leadFreq;
        const lead = selectLeadSample(freq);
        this.playSample(
          ctx,
          lead.id,
          this.guitarBus,
          now,
          this.overdriveMode ? 0.52 : 0.38,
          lead.rate,
          STEP_DURATION_SEC * 1.9,
        );
      }
    }
  }

  private duckForKick(now: number): void {
    if (this.musicDuckBus) {
      this.musicDuckBus.gain.setValueAtTime(0.84, now);
      this.musicDuckBus.gain.linearRampToValueAtTime(1.0, now + 0.055);
    }
  }

  private triggerDrumKick(ctx: AudioContext, now: number, volume: number): void {
    this.duckForKick(now);
    // Tiny ±1.5% pitch variation prevents machine-gun robotic sound during double-kick bursts
    const humanize = 0.985 + Math.random() * 0.03;
    this.playSample(ctx, "drum_kick", this.drumBus, now, volume, humanize);
  }

  private triggerNoise(
    ctx: AudioContext,
    now: number,
    duration: number,
    filterFreq: number,
    volume: number,
    filterType: BiquadFilterType,
  ): void {
    if (!this.noiseBuffer || !this.masterBus) {
      return;
    }
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterBus);
    disconnectOnEnded(source, [source, filter, gain]);

    source.start(now);
    source.stop(now + duration + 0.01);
  }

  private triggerSubThump(
    ctx: AudioContext,
    now: number,
    startHz: number,
    endHz: number,
    dur: number,
    vol: number,
  ): void {
    if (!this.masterBus) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(endHz, now + dur);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur + 0.015);
    osc.connect(gain);
    gain.connect(this.masterBus);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  // --- Combat & Gameplay SFX ---

  playPistolShot(amped = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerNoise(ctx, now, 0.065, amped ? 2200 : 1750, amped ? 0.24 : 0.19, "bandpass");
    this.triggerSubThump(ctx, now, 150, 42, 0.09, amped ? 0.24 : 0.18);
    if (amped) {
      this.playSample(ctx, "gtr_chug_d2", this.guitarBus, now, 0.45, 2.0, 0.12);
    }
  }

  playShotgunBlast(amped = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerNoise(ctx, now, 0.19, 860, 0.36, "lowpass");
    this.triggerNoise(ctx, now, 0.09, 2200, 0.24, "bandpass");
    this.triggerSubThump(ctx, now, 130, 32, 0.16, 0.34);
    if (amped) {
      this.playSample(ctx, "gtr_open_d2", this.guitarBus, now, 0.55, 1.0, 0.22);
    }
  }

  playSmgShot(amped = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerNoise(ctx, now, 0.04, amped ? 2600 : 2100, 0.14, "bandpass");
    this.triggerSubThump(ctx, now, 165, 55, 0.055, 0.12);
  }

  playRailgunBlast(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerNoise(ctx, now, 0.22, 2800, 0.24, "bandpass");
    this.triggerSubThump(ctx, now, 180, 38, 0.22, 0.28);
    this.playSample(ctx, "gtr_lead_d5", this.guitarBus, now, 0.65, 1.0, 0.28);
  }

  playDash(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerNoise(ctx, now, 0.14, 1400, 0.18, "bandpass");
    this.triggerSubThump(ctx, now, 210, 72, 0.12, 0.16);
  }

  playReloadStart(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerNoise(ctx, now, 0.045, 3400, 0.14, "bandpass");
  }

  playReloadComplete(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerNoise(ctx, now, 0.055, 2800, 0.18, "bandpass");
    this.triggerSubThump(ctx, now, 240, 120, 0.07, 0.12);
  }

  playReloadPerfect(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Real recorded power chord + high lead harmonic + crash!
    this.playSample(ctx, "gtr_open_d2", this.guitarBus, now, 0.78, 1.0, 0.42);
    this.playSample(ctx, "gtr_lead_d5", this.guitarBus, now, 0.58, 1.0, 0.38);
    this.playSample(ctx, "drum_crash", this.drumBus, now, 0.52);
  }

  playReloadJam(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterBus) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(85, now + 0.08);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.masterBus);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  playAmpShockwave(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Crushing real Drop-D power chord + low D1 bass slam + 18" china cymbal + sub boom
    this.playSample(ctx, "gtr_open_d2", this.guitarBus, now, 0.92, 1.0, 0.58);
    this.playSample(ctx, "bass_e1", this.bassBus, now, 0.95, (D2 * 0.5) / E1_SAMPLE_HZ, 0.42);
    this.playSample(ctx, "drum_china", this.drumBus, now, 0.72);
    this.triggerNoise(ctx, now, 0.34, 620, 0.26, "lowpass");
    this.triggerSubThump(ctx, now, 110, 28, 0.36, 0.34);
  }

  playShieldBlock(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterBus) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(1120, now);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.06);
    gain.gain.setValueAtTime(0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    osc.connect(gain);
    gain.connect(this.masterBus);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  playWaveClear(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Real recorded 3-chord victory riff (D2 -> F2 -> A2) + crash!
    this.playSample(ctx, "gtr_open_d2", this.guitarBus, now, 0.72, 1.0, 0.2);
    this.playSample(ctx, "gtr_open_f2", this.guitarBus, now + 0.14, 0.76, 1.0, 0.2);
    this.playSample(ctx, "gtr_open_a2", this.guitarBus, now + 0.28, 0.84, 1.0, 0.48);
    this.playSample(ctx, "drum_crash", this.drumBus, now + 0.28, 0.62);
  }

  playBossIntro(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Menacing real Drop-D -> Ab tritone slam + low bass + 18" china!
    this.playSample(ctx, "gtr_open_d2", this.guitarBus, now, 0.85, 1.0, 0.32);
    this.playSample(ctx, "gtr_open_a2", this.guitarBus, now + 0.25, 0.9, AB2 / A2, 0.55);
    this.playSample(ctx, "bass_e1", this.bassBus, now, 0.95, (D2 * 0.5) / E1_SAMPLE_HZ, 0.42);
    this.playSample(ctx, "drum_china", this.drumBus, now, 0.7);
  }

  playEnemyHit(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterBus) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.055);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
    osc.connect(gain);
    gain.connect(this.masterBus);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  playEnemyDeath(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerNoise(ctx, now, 0.14, 700, 0.16, "lowpass");
  }

  playGrenadeThrow(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterBus) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.09);
    gain.gain.setValueAtTime(0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
    osc.connect(gain);
    gain.connect(this.masterBus);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playGrenadeExplosion(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerNoise(ctx, now, 0.38, 560, 0.34, "lowpass");
    this.triggerSubThump(ctx, now, 125, 28, 0.34, 0.36);
  }

  playPlayerHit(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterBus) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.18);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);
    osc.connect(gain);
    gain.connect(this.masterBus);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  playPickup(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterBus) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    for (let idx = 0; idx < notes.length; idx += 1) {
      const freq = notes[idx];
      if (freq === undefined) continue;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = now + idx * 0.045;
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.12, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      osc.connect(gain);
      gain.connect(this.masterBus);
      disconnectOnEnded(osc, [osc, gain]);
      osc.start(t);
      osc.stop(t + 0.1);
    }
  }
}
