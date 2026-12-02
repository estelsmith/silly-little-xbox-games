// Drop-D / D-Phrygian heavy metal frequencies (Hz)
const D1 = 36.71;
const D2 = 73.42;
const EB2 = 77.78;
const F2 = 87.31;
const G2 = 98.0;
const AB2 = 103.83;
const A2 = 110.0;
const BB2 = 116.54;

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
  // Bar 1: Gallop D -> Open F -> Chugs -> Open Eb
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
  // Bar 2: Syncopated chug -> Open G -> Open F -> Open Eb slam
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

function createMetalTubeCurve(drive: number): Float32Array<ArrayBuffer> {
  const samples = 512;
  const buffer = new ArrayBuffer(samples * Float32Array.BYTES_PER_ELEMENT);
  const curve = new Float32Array(buffer);
  for (let i = 0; i < samples; i += 1) {
    const x = (i * 2) / samples - 1;
    // Asymmetric tube-style saturation: harder positive clipping + warm even harmonics
    const biased = x + 0.08 * x * x;
    const k = drive;
    curve[i] = Math.tanh(biased * k) / Math.tanh(k);
  }
  return curve;
}

function disconnectOnEnded(source: AudioScheduledSourceNode, nodes: readonly AudioNode[]): void {
  source.onended = (): void => {
    source.onended = null;
    for (const node of nodes) {
      node.disconnect();
    }
  };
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
  private guitarDuckBus: GainNode | null = null;
  private bassSubBus: GainNode | null = null;
  private bassGritBus: GainNode | null = null;
  private bassDuckBus: GainNode | null = null;
  private leadBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private stepTimerId: ReturnType<typeof setInterval> | null = null;
  private nextStepTime = 0;
  private beatAnchorTime = 0;
  private stepIndex = 0;
  private intensity = 0;
  private bossMode = false;
  private overdriveMode = false;
  private running = false;

  constructor(private readonly createContext?: () => AudioContext | null) {}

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

  private configurePeakingFilter(
    filter: BiquadFilterNode,
    now: number,
    frequency: number,
    q: number,
    gainDb: number,
  ): void {
    filter.type = "peaking";
    filter.frequency.setValueAtTime(frequency, now);
    filter.Q.setValueAtTime(q, now);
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

    // 1. Master Bus with punchy metal bus compressor
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.88, now);
    const compressor = ctx.createDynamicsCompressor();
    const compParams = compressor as unknown as {
      threshold?: AudioParam;
      knee?: AudioParam;
      ratio?: AudioParam;
      attack?: AudioParam;
      release?: AudioParam;
    };
    compParams.threshold?.setValueAtTime(-14, now);
    compParams.knee?.setValueAtTime(12, now);
    compParams.ratio?.setValueAtTime(6, now);
    compParams.attack?.setValueAtTime(0.004, now);
    compParams.release?.setValueAtTime(0.14, now);

    masterGain.connect(compressor);
    compressor.connect(ctx.destination);
    this.masterBus = masterGain;

    // 2. High-Gain Rhythm Guitar Amp + 4x12 Cabinet Stack
    const guitarInput = ctx.createGain();
    const guitarPreHp = ctx.createBiquadFilter();
    guitarPreHp.type = "highpass";
    guitarPreHp.frequency.setValueAtTime(115, now);

    const guitarPreDrive = ctx.createGain();
    guitarPreDrive.gain.setValueAtTime(12, now);

    const guitarShaper = ctx.createWaveShaper();
    guitarShaper.curve = createMetalTubeCurve(18);
    guitarShaper.oversample = "4x";

    // 4x12 cabinet EQ: low-end chest thump + scooped mids + aggressive presence + smooth top roll-off
    const cabHp = ctx.createBiquadFilter();
    cabHp.type = "highpass";
    cabHp.frequency.setValueAtTime(85, now);
    cabHp.Q.setValueAtTime(0.8, now);

    const cabLowBody = ctx.createBiquadFilter();
    this.configurePeakingFilter(cabLowBody, now, 150, 1.1, 4.5);

    const cabMidScoop = ctx.createBiquadFilter();
    this.configurePeakingFilter(cabMidScoop, now, 470, 1.0, -5.5);

    const cabPresence = ctx.createBiquadFilter();
    this.configurePeakingFilter(cabPresence, now, 2350, 1.2, 4.0);

    const cabLp = ctx.createBiquadFilter();
    cabLp.type = "lowpass";
    cabLp.frequency.setValueAtTime(4600, now);
    cabLp.Q.setValueAtTime(0.9, now);

    const guitarPost = ctx.createGain();
    guitarPost.gain.setValueAtTime(0.16, now);

    const guitarDuck = ctx.createGain();
    guitarDuck.gain.setValueAtTime(1, now);

    guitarInput.connect(guitarPreHp);
    guitarPreHp.connect(guitarPreDrive);
    guitarPreDrive.connect(guitarShaper);
    guitarShaper.connect(cabHp);
    cabHp.connect(cabLowBody);
    cabLowBody.connect(cabMidScoop);
    cabMidScoop.connect(cabPresence);
    cabPresence.connect(cabLp);
    cabLp.connect(guitarPost);
    guitarPost.connect(guitarDuck);
    guitarDuck.connect(masterGain);

    this.guitarBus = guitarInput;
    this.guitarDuckBus = guitarDuck;

    // 3. Dedicated Lead Shred Amp (mid-forward so leads soar over rhythm chords)
    const leadInput = ctx.createGain();
    const leadDrive = ctx.createGain();
    leadDrive.gain.setValueAtTime(14, now);
    const leadShaper = ctx.createWaveShaper();
    leadShaper.curve = createMetalTubeCurve(22);
    leadShaper.oversample = "2x";
    const leadTone = ctx.createBiquadFilter();
    this.configurePeakingFilter(leadTone, now, 1650, 1.1, 5.5);
    const leadLp = ctx.createBiquadFilter();
    leadLp.type = "lowpass";
    leadLp.frequency.setValueAtTime(4200, now);
    const leadPost = ctx.createGain();
    leadPost.gain.setValueAtTime(0.12, now);

    leadInput.connect(leadDrive);
    leadDrive.connect(leadShaper);
    leadShaper.connect(leadTone);
    leadTone.connect(leadLp);
    leadLp.connect(leadPost);
    leadPost.connect(masterGain);
    this.leadBus = leadInput;

    // 4. Dual-Band Heavy Metal Bass Bus (Clean Sub-Low + Overdriven Mid Clank)
    const bassDuck = ctx.createGain();
    bassDuck.gain.setValueAtTime(1, now);
    bassDuck.connect(masterGain);
    this.bassDuckBus = bassDuck;

    const bassSub = ctx.createGain();
    const bassSubLp = ctx.createBiquadFilter();
    bassSubLp.type = "lowpass";
    bassSubLp.frequency.setValueAtTime(240, now);
    bassSub.connect(bassSubLp);
    bassSubLp.connect(bassDuck);
    this.bassSubBus = bassSub;

    const bassGrit = ctx.createGain();
    const bassGritBp = ctx.createBiquadFilter();
    bassGritBp.type = "bandpass";
    bassGritBp.frequency.setValueAtTime(920, now);
    bassGritBp.Q.setValueAtTime(0.9, now);
    const bassShaper = ctx.createWaveShaper();
    bassShaper.curve = createMetalTubeCurve(9);
    bassShaper.oversample = "2x";
    const bassGritPost = ctx.createGain();
    bassGritPost.gain.setValueAtTime(0.26, now);

    bassGrit.connect(bassGritBp);
    bassGritBp.connect(bassShaper);
    bassShaper.connect(bassGritPost);
    bassGritPost.connect(bassDuck);
    this.bassGritBus = bassGrit;

    // 5. Pre-generated 0.6s white noise buffer for pick transients, drums, and explosions
    const length = Math.floor(ctx.sampleRate * 0.6);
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
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterBus = null;
      this.guitarBus = null;
      this.guitarDuckBus = null;
      this.bassSubBus = null;
      this.bassGritBus = null;
      this.bassDuckBus = null;
      this.leadBus = null;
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

    // 1. Heavy Metal Bass + Rhythm Power Chords
    if (note) {
      const durSec = note.steps * STEP_DURATION_SEC * (note.articulation === "chug" ? 0.82 : 1.05);
      const bassGain = (note.accent ? 0.24 : 0.18) + level * 0.08;
      this.triggerMetalBass(ctx, now, note.freq, durSec, bassGain, note.articulation === "open");

      // Rhythm guitars always chug lightly at low intensity, roaring full power at medium+
      const guitarVol =
        level >= 0.22 ? (note.accent ? 0.24 : 0.17) + level * 0.1 : note.accent ? 0.14 : 0.09;
      this.triggerPowerChord(ctx, now, note.freq, durSec, guitarVol, note.articulation);
    }

    // 2. Drums (Kick, Snare, Hi-Hat, Crash, Bar-4 Tom Fills)
    const isBar4Fill = bar === 3 && barStep >= 12 && level >= 0.28;
    const isDoubleKick =
      this.overdriveMode ||
      (this.bossMode && barStep % 2 === 0) ||
      (level >= 0.6 && (barStep % 2 === 0 || barStep === 15));
    const isGrooveKick = this.bossMode
      ? barStep === 0 || barStep === 3 || barStep === 6 || barStep === 10 || barStep === 12
      : barStep === 0 || barStep === 2 || barStep === 6 || barStep === 8 || barStep === 10;

    if (!isBar4Fill && (isGrooveKick || isDoubleKick)) {
      this.triggerKick(ctx, now, 0.26 + level * 0.12);
    }

    // Snare on backbeats (half-time on beat 3 during boss breakdown, standard 2 & 4 otherwise)
    const isSnareStep = this.bossMode ? barStep === 8 : barStep === 4 || barStep === 12;
    if (!isBar4Fill && level >= 0.2 && isSnareStep) {
      this.triggerSnare(ctx, now, 0.2 + level * 0.09);
    }

    // Bar-4 turnaround tom/snare fill
    if (isBar4Fill) {
      if (barStep === 12) this.triggerSnare(ctx, now, 0.24);
      if (barStep === 13) this.triggerTom(ctx, now, 185, 92, 0.22);
      if (barStep === 14) this.triggerTom(ctx, now, 145, 72, 0.24);
      if (barStep === 15) this.triggerTom(ctx, now, 112, 54, 0.26);
    }

    // Tight hi-hat on 8ths
    if (barStep % 2 === 0) {
      this.triggerNoise(ctx, now, 0.032, 8200, 0.035 + level * 0.025, "highpass");
    }

    // Crash cymbal on bar 1 / bar 3 accents
    if (barStep === 0 && (bar === 0 || (bar === 2 && level >= 0.45))) {
      this.triggerCrash(ctx, now, 0.075 + level * 0.045);
    }

    // 3. Lead Shred Guitar (High intensity >= 0.62 or Overdrive)
    if (level >= 0.62 || this.overdriveMode) {
      const leadFreq = LEAD_RIFF[step] ?? 0;
      if (leadFreq > 0) {
        const freq = this.overdriveMode && bar >= 2 ? leadFreq * 2 : leadFreq;
        this.triggerLeadNote(
          ctx,
          now,
          freq,
          STEP_DURATION_SEC * 1.45,
          this.overdriveMode ? 0.18 : 0.13,
        );
      }
    }
  }

  private duckForKick(now: number): void {
    if (this.bassDuckBus) {
      this.bassDuckBus.gain.setValueAtTime(0.76, now);
      this.bassDuckBus.gain.linearRampToValueAtTime(1.0, now + 0.055);
    }
    if (this.guitarDuckBus) {
      this.guitarDuckBus.gain.setValueAtTime(0.86, now);
      this.guitarDuckBus.gain.linearRampToValueAtTime(1.0, now + 0.05);
    }
  }

  private triggerMetalBass(
    ctx: AudioContext,
    now: number,
    freq: number,
    duration: number,
    volume: number,
    isOpen: boolean,
  ): void {
    if (!this.bassSubBus || !this.bassGritBus) return;

    // Layer A: Deep sub-sine with pitch-drop punch (chest thump)
    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();
    subOsc.type = "sine";
    const subFreq = freq >= 95 ? freq * 0.5 : Math.max(D1, freq);
    subOsc.frequency.setValueAtTime(subFreq * 1.14, now);
    subOsc.frequency.exponentialRampToValueAtTime(subFreq, now + 0.018);

    subGain.gain.setValueAtTime(0.0001, now);
    subGain.gain.linearRampToValueAtTime(volume * 0.95, now + 0.005);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    subOsc.connect(subGain);
    subGain.connect(this.bassSubBus);
    disconnectOnEnded(subOsc, [subOsc, subGain]);
    subOsc.start(now);
    subOsc.stop(now + duration + 0.015);

    // Layer B: Metallic pick-clank sawtooth through overdrive grit bus
    const gritOsc = ctx.createOscillator();
    const gritGain = ctx.createGain();
    gritOsc.type = "sawtooth";
    gritOsc.frequency.setValueAtTime(freq, now);

    gritGain.gain.setValueAtTime(0.0001, now);
    gritGain.gain.linearRampToValueAtTime(volume * (isOpen ? 0.65 : 0.48), now + 0.004);
    gritGain.gain.exponentialRampToValueAtTime(
      0.0001,
      now + Math.min(duration, isOpen ? 0.24 : 0.1),
    );

    gritOsc.connect(gritGain);
    gritGain.connect(this.bassGritBus);
    disconnectOnEnded(gritOsc, [gritOsc, gritGain]);
    gritOsc.start(now);
    gritOsc.stop(now + duration + 0.015);
  }

  private triggerPowerChord(
    ctx: AudioContext,
    now: number,
    rootFreq: number,
    duration: number,
    volume: number,
    articulation: GuitarArticulation,
  ): void {
    if (!this.guitarBus) return;

    // Articulation filter: palm-muted chugs stay dark and tight, open chords roar wide
    const noteFilter = ctx.createBiquadFilter();
    noteFilter.type = "lowpass";
    const startCutoff = articulation === "chug" ? 1350 : articulation === "pinch" ? 4800 : 3800;
    const endCutoff = articulation === "chug" ? 520 : 2100;
    noteFilter.frequency.setValueAtTime(startCutoff, now);
    noteFilter.frequency.exponentialRampToValueAtTime(endCutoff, now + duration);

    const noteGain = ctx.createGain();
    noteGain.gain.setValueAtTime(0.0001, now);
    noteGain.gain.linearRampToValueAtTime(volume, now + 0.004);
    noteGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    noteFilter.connect(noteGain);
    noteGain.connect(this.guitarBus);

    // Build real power chord ratios: root + detuned double-track root + perfect 5th (+ octave on open)
    const freqs: number[] =
      articulation === "pinch"
        ? [rootFreq * 2, rootFreq * 3.01, rootFreq * 6.02]
        : articulation === "open"
          ? [rootFreq, rootFreq * 1.0045, rootFreq * 1.498, rootFreq * 2.0]
          : [rootFreq, rootFreq * 1.004, rootFreq * 1.498];

    const createdNodes: AudioNode[] = [noteFilter, noteGain];
    for (let i = 0; i < freqs.length; i += 1) {
      const f = freqs[i];
      if (f === undefined) continue;
      const osc = ctx.createOscillator();
      osc.type = i === freqs.length - 1 && articulation === "pinch" ? "square" : "sawtooth";
      if (articulation === "pinch" && i === freqs.length - 1) {
        osc.frequency.setValueAtTime(f * 0.94, now);
        osc.frequency.exponentialRampToValueAtTime(f * 1.05, now + duration * 0.65);
      } else {
        osc.frequency.setValueAtTime(f, now);
      }
      osc.connect(noteFilter);
      createdNodes.push(osc);
      if (i === 0) {
        disconnectOnEnded(osc, createdNodes);
      }
      osc.start(now);
      osc.stop(now + duration + 0.015);
    }

    // Crisp plectrum/pick scrape transient fed directly into the distortion amp
    if (this.noiseBuffer) {
      const pick = ctx.createBufferSource();
      pick.buffer = this.noiseBuffer;
      const pickBp = ctx.createBiquadFilter();
      pickBp.type = "bandpass";
      pickBp.frequency.setValueAtTime(2600, now);
      pickBp.Q.setValueAtTime(1.5, now);
      const pickGain = ctx.createGain();
      pickGain.gain.setValueAtTime(volume * 0.55, now);
      pickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.014);
      pick.connect(pickBp);
      pickBp.connect(pickGain);
      pickGain.connect(noteFilter);
      disconnectOnEnded(pick, [pick, pickBp, pickGain]);
      pick.start(now);
      pick.stop(now + 0.018);
    }
  }

  private triggerLeadNote(
    ctx: AudioContext,
    now: number,
    freq: number,
    duration: number,
    volume: number,
  ): void {
    if (!this.leadBus) return;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc1.type = "sawtooth";
    osc2.type = "sawtooth";
    osc1.frequency.setValueAtTime(freq, now);
    osc2.frequency.setValueAtTime(freq * 1.005, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(this.leadBus);
    disconnectOnEnded(osc1, [osc1, osc2, gain]);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + duration + 0.015);
    osc2.stop(now + duration + 0.015);
  }

  private triggerKick(ctx: AudioContext, now: number, volume: number): void {
    if (!this.masterBus) return;
    this.duckForKick(now);

    // Sub-thump body
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(155, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.095);

    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);

    osc.connect(gain);
    gain.connect(this.masterBus);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + 0.14);

    // Metal kick beater click (cuts cleanly through distorted guitars)
    const clickOsc = ctx.createOscillator();
    const clickGain = ctx.createGain();
    clickOsc.type = "triangle";
    clickOsc.frequency.setValueAtTime(1900, now);
    clickOsc.frequency.exponentialRampToValueAtTime(320, now + 0.016);
    clickGain.gain.setValueAtTime(volume * 0.42, now);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);
    clickOsc.connect(clickGain);
    clickGain.connect(this.masterBus);
    disconnectOnEnded(clickOsc, [clickOsc, clickGain]);
    clickOsc.start(now);
    clickOsc.stop(now + 0.022);
  }

  private triggerSnare(ctx: AudioContext, now: number, volume: number): void {
    if (!this.masterBus) return;
    // Snappy wire crack + short room tail
    this.triggerNoise(ctx, now, 0.13, 2100, volume * 0.9, "bandpass");
    this.triggerNoise(ctx, now, 0.18, 950, volume * 0.35, "bandpass");

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(215, now);
    osc.frequency.exponentialRampToValueAtTime(108, now + 0.065);
    gain.gain.setValueAtTime(volume * 0.72, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
    osc.connect(gain);
    gain.connect(this.masterBus);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  private triggerTom(
    ctx: AudioContext,
    now: number,
    startHz: number,
    endHz: number,
    volume: number,
  ): void {
    if (!this.masterBus) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(endHz, now + 0.14);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.masterBus);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  private triggerCrash(ctx: AudioContext, now: number, volume: number): void {
    this.triggerNoise(ctx, now, 0.42, 4600, volume, "highpass");
    this.triggerNoise(ctx, now, 0.28, 7600, volume * 0.65, "bandpass");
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

  // --- Combat & Gameplay SFX ---

  playPistolShot(amped = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerNoise(ctx, now, 0.065, amped ? 2400 : 1850, amped ? 0.24 : 0.19, "bandpass");
    this.triggerKick(ctx, now, amped ? 0.19 : 0.14);
    if (amped) {
      this.triggerPowerChord(ctx, now, D2 * 2, 0.075, 0.16, "pinch");
    }
  }

  playShotgunBlast(amped = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerNoise(ctx, now, 0.18, 900, 0.34, "lowpass");
    this.triggerNoise(ctx, now, 0.09, 2400, 0.24, "bandpass");
    this.triggerKick(ctx, now, 0.32);
    if (amped) {
      this.triggerPowerChord(ctx, now, D2, 0.14, 0.24, "open");
    }
  }

  playSmgShot(amped = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerNoise(ctx, now, 0.04, amped ? 2800 : 2200, 0.14, "bandpass");
    this.triggerKick(ctx, now, 0.09);
  }

  playRailgunBlast(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterBus) return;
    const now = ctx.currentTime;
    this.triggerNoise(ctx, now, 0.22, 3000, 0.26, "bandpass");
    this.triggerPowerChord(ctx, now, A2 * 2, 0.24, 0.28, "pinch");
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.22);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    osc.connect(gain);
    gain.connect(this.masterBus);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  playDash(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerNoise(ctx, now, 0.14, 1400, 0.18, "bandpass");
    this.triggerTom(ctx, now, 220, 75, 0.14);
  }

  playReloadStart(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerNoise(ctx, now, 0.045, 3600, 0.14, "bandpass");
  }

  playReloadComplete(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerNoise(ctx, now, 0.055, 2900, 0.18, "bandpass");
    this.triggerTom(ctx, now, 260, 140, 0.12);
  }

  playReloadPerfect(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Screaming guitar power-chord + pinch harmonic fanfare!
    this.triggerPowerChord(ctx, now, D2 * 2, 0.28, 0.34, "pinch");
    this.triggerCrash(ctx, now, 0.11);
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
    if (!ctx || !this.masterBus) return;
    const now = ctx.currentTime;
    // Massive Drop-D power chord slam + sub-bass drop + crash
    this.triggerPowerChord(ctx, now, D2, 0.45, 0.42, "open");
    this.triggerMetalBass(ctx, now, D1, 0.48, 0.4, true);
    this.triggerCrash(ctx, now, 0.18);
    this.triggerNoise(ctx, now, 0.34, 680, 0.28, "lowpass");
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
    this.triggerPowerChord(ctx, now, D2 * 2, 0.22, 0.28, "open");
    this.triggerPowerChord(ctx, now + 0.14, F2 * 2, 0.22, 0.3, "open");
    this.triggerPowerChord(ctx, now + 0.28, A2 * 2, 0.38, 0.34, "open");
    this.triggerCrash(ctx, now + 0.28, 0.14);
  }

  playBossIntro(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerPowerChord(ctx, now, D2, 0.42, 0.36, "open");
    this.triggerPowerChord(ctx, now + 0.25, AB2, 0.48, 0.38, "open");
    this.triggerMetalBass(ctx, now, D1, 0.5, 0.36, true);
    this.triggerCrash(ctx, now, 0.15);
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
    if (!ctx || !this.masterBus) return;
    const now = ctx.currentTime;
    this.triggerNoise(ctx, now, 0.38, 560, 0.34, "lowpass");
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.34);
    gain.gain.setValueAtTime(0.34, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);
    osc.connect(gain);
    gain.connect(this.masterBus);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + 0.38);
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
