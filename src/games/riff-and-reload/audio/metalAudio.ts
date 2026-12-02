import {
  computeTargetTier,
  evaluateRiffStep,
  type IntensityTier,
  type StepPlan,
} from "./riffEngine.ts";
import { WorkerLookaheadScheduler, type LookaheadScheduler } from "./workerScheduler.ts";

// 160 BPM Death Metal / DOOM Lookahead Timing
export const METAL_BPM = 160;
export const STEP_DURATION_SEC = 60 / METAL_BPM / 4; // 0.09375s per 16th note
export const BEAT_DURATION_SEC = STEP_DURATION_SEC * 4; // 0.375s per quarter note
const SCHEDULER_TICK_MS = 25;
const SCHEDULE_AHEAD_SEC = 0.1; // 100ms hardware-timestamped lookahead

// Dedicated mix balance: crushing DOOM metal soundtrack while keeping SFX loud & crisp on top
const MUSIC_BASE_GAIN = 0.34;
const MUSIC_MAX_GAIN = 0.44;
const SFX_MASTER_GAIN = 1.05;

// Perfect fifth frequency ratio (7 semitones: 2^(7/12) ≈ 1.4983)
const PERFECT_FIFTH_RATIO = Math.pow(2, 7 / 12);
// Dual sawtooth detune (±6 cents) for thick heavy-metal chorus without comb-filtering
const DETUNE_MINUS_6_CENTS = Math.pow(2, -6 / 1200);
const DETUNE_PLUS_6_CENTS = Math.pow(2, 6 / 1200);

/**
 * Generates an asymmetric tanh sigmoid clipping curve for high-gain tube amp emulation.
 * Centered cleanly at x = 0 so there is zero DC offset at rest.
 */
export function createAsymmetricAmpCurve(drive: number): Float32Array<ArrayBuffer> {
  const samples = 513; // Odd count guarantees exact x = 0 at midpoint
  const curve = new Float32Array(new ArrayBuffer(samples * Float32Array.BYTES_PER_ELEMENT));
  for (let i = 0; i < samples; i += 1) {
    const x = (i * 2) / (samples - 1) - 1;
    // Asymmetric tube clipping: slight positive bias in odd+even harmonics, exact 0 at x=0
    const shaped = x >= 0 ? Math.tanh(x * drive * 1.15) : Math.tanh(x * drive * 0.9);
    curve[i] = shaped;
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

export class MetalAudioEngine {
  private ctx: AudioContext | null = null;
  private sfxBus: GainNode | null = null;
  private musicMasterBus: GainNode | null = null;
  private musicDuckBus: GainNode | null = null;
  private kickDuckBus: GainNode | null = null;
  private guitarBus: GainNode | null = null;
  private bassBus: GainNode | null = null;
  private leadBus: GainNode | null = null;
  private drumBus: GainNode | null = null;
  private snareClipBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private readonly scheduler: LookaheadScheduler;

  private nextStepTime = 0;
  private beatAnchorTime = 0;
  private stepIndex = 0;
  private intensity = 0;
  private bossMode = false;
  private overdriveMode = false;
  private activeTier: IntensityTier = 0;
  private targetTier: IntensityTier = 0;
  private running = false;

  constructor(
    private readonly createContext?: () => AudioContext | null,
    scheduler?: LookaheadScheduler,
  ) {
    this.scheduler = scheduler ?? new WorkerLookaheadScheduler(SCHEDULER_TICK_MS);
  }

  get currentTier(): IntensityTier {
    return this.activeTier;
  }

  setIntensity(value: number): void {
    this.intensity = Math.max(0, Math.min(1, value));
    this.targetTier = computeTargetTier(this.intensity, this.bossMode, this.overdriveMode);
    if (this.ctx && this.musicMasterBus) {
      const targetGain = MUSIC_BASE_GAIN + this.intensity * (MUSIC_MAX_GAIN - MUSIC_BASE_GAIN);
      this.musicMasterBus.gain.setValueAtTime(targetGain, this.ctx.currentTime);
    }
  }

  setBossMode(active: boolean): void {
    if (this.bossMode !== active) {
      this.bossMode = active;
      this.targetTier = computeTargetTier(this.intensity, this.bossMode, this.overdriveMode);
      // Boss start immediately snaps into Tier 3 at next step if not yet playing
      if (!this.running) {
        this.activeTier = this.targetTier;
      }
    }
  }

  setOverdrive(active: boolean): void {
    if (this.overdriveMode !== active) {
      this.overdriveMode = active;
      this.targetTier = computeTargetTier(this.intensity, this.bossMode, this.overdriveMode);
    }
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

    // 1. Final gentle output limiter (prevents clipping while keeping combat SFX loud & crisp)
    const finalLimiter = ctx.createDynamicsCompressor();
    const limParams = finalLimiter as unknown as {
      threshold?: AudioParam;
      knee?: AudioParam;
      ratio?: AudioParam;
      attack?: AudioParam;
      release?: AudioParam;
    };
    limParams.threshold?.setValueAtTime(-2.5, now);
    limParams.knee?.setValueAtTime(6, now);
    limParams.ratio?.setValueAtTime(10, now);
    limParams.attack?.setValueAtTime(0.002, now);
    limParams.release?.setValueAtTime(0.08, now);
    finalLimiter.connect(ctx.destination);

    // 2. Dedicated SFX Bus (bypasses music compressor so gunshots & hits always punch on top!)
    const sfxGain = ctx.createGain();
    sfxGain.gain.setValueAtTime(SFX_MASTER_GAIN, now);
    sfxGain.connect(finalLimiter);
    this.sfxBus = sfxGain;

    // 3. Dedicated Music Master Bus (glue compression + warmth + big-SFX ducking)
    const musicMaster = ctx.createGain();
    musicMaster.gain.setValueAtTime(
      MUSIC_BASE_GAIN + this.intensity * (MUSIC_MAX_GAIN - MUSIC_BASE_GAIN),
      now,
    );
    const musicDuck = ctx.createGain();
    musicDuck.gain.setValueAtTime(1, now);

    const musicComp = ctx.createDynamicsCompressor();
    const compParams = musicComp as unknown as {
      threshold?: AudioParam;
      knee?: AudioParam;
      ratio?: AudioParam;
      attack?: AudioParam;
      release?: AudioParam;
    };
    compParams.threshold?.setValueAtTime(-12, now);
    compParams.knee?.setValueAtTime(10, now);
    compParams.ratio?.setValueAtTime(4.5, now);
    compParams.attack?.setValueAtTime(0.008, now);
    compParams.release?.setValueAtTime(0.12, now);

    musicMaster.connect(musicDuck);
    musicDuck.connect(musicComp);
    musicComp.connect(finalLimiter);

    this.musicMasterBus = musicMaster;
    this.musicDuckBus = musicDuck;

    // 4. Kick-Sidechain Sub-Bus (guitars & bass breathe around every kick hit)
    const kickDuck = ctx.createGain();
    kickDuck.gain.setValueAtTime(1, now);
    kickDuck.connect(musicMaster);
    this.kickDuckBus = kickDuck;

    // 5. Heavy Metal Guitar DSP Chain:
    //    110 Hz Pre-Distortion Highpass -> 4x Oversampled Asymmetric tanh WaveShaper
    //    -> 4x12 Cabinet Emulation (3800 Hz Q=1.2 Lowpass + 750 Hz -4 dB Scoop + 165 Hz Cab Punch)
    const guitarInput = ctx.createGain();
    guitarInput.gain.setValueAtTime(0.75, now);

    const preTightenHp = ctx.createBiquadFilter();
    preTightenHp.type = "highpass";
    preTightenHp.frequency.setValueAtTime(110, now);

    const cabLowpass = ctx.createBiquadFilter();
    cabLowpass.type = "lowpass";
    cabLowpass.frequency.setValueAtTime(3800, now);
    cabLowpass.Q.setValueAtTime(1.2, now);

    const cabMidScoop = ctx.createBiquadFilter();
    cabMidScoop.type = "peaking";
    cabMidScoop.frequency.setValueAtTime(750, now);
    cabMidScoop.Q.setValueAtTime(1.1, now);
    this.setFilterGain(cabMidScoop, now, -4.0);

    const cabBody = ctx.createBiquadFilter();
    cabBody.type = "peaking";
    cabBody.frequency.setValueAtTime(165, now);
    cabBody.Q.setValueAtTime(1.0, now);
    this.setFilterGain(cabBody, now, 3.2);

    const guitarOut = ctx.createGain();
    guitarOut.gain.setValueAtTime(0.56, now);

    guitarInput.connect(preTightenHp);
    if (typeof ctx.createWaveShaper === "function") {
      const ampDrive = ctx.createWaveShaper();
      ampDrive.curve = createAsymmetricAmpCurve(7.5);
      ampDrive.oversample = "4x";
      preTightenHp.connect(ampDrive);
      ampDrive.connect(cabLowpass);
    } else {
      preTightenHp.connect(cabLowpass);
    }
    cabLowpass.connect(cabMidScoop);
    cabMidScoop.connect(cabBody);
    cabBody.connect(guitarOut);
    guitarOut.connect(kickDuck);
    this.guitarBus = guitarInput;

    // 6. Screaming Phrygian Dominant Lead Guitar / Synth Bus (dedicated 4x amp + 3400 Hz cab)
    const leadInput = ctx.createGain();
    leadInput.gain.setValueAtTime(0.65, now);
    const leadHp = ctx.createBiquadFilter();
    leadHp.type = "highpass";
    leadHp.frequency.setValueAtTime(220, now);
    const leadCabLp = ctx.createBiquadFilter();
    leadCabLp.type = "lowpass";
    leadCabLp.frequency.setValueAtTime(3400, now);
    leadCabLp.Q.setValueAtTime(1.4, now);
    const leadOut = ctx.createGain();
    leadOut.gain.setValueAtTime(0.36, now);

    leadInput.connect(leadHp);
    if (typeof ctx.createWaveShaper === "function") {
      const leadDrive = ctx.createWaveShaper();
      leadDrive.curve = createAsymmetricAmpCurve(6.0);
      leadDrive.oversample = "4x";
      leadHp.connect(leadDrive);
      leadDrive.connect(leadCabLp);
    } else {
      leadHp.connect(leadCabLp);
    }
    leadCabLp.connect(leadOut);
    leadOut.connect(kickDuck);
    this.leadBus = leadInput;

    // 7. Heavy Metal Sub-Bass Bus (tight low-end punch + warm grit audible on TV speakers)
    const bassInput = ctx.createGain();
    bassInput.gain.setValueAtTime(0.85, now);
    const bassPunch = ctx.createBiquadFilter();
    bassPunch.type = "peaking";
    bassPunch.frequency.setValueAtTime(82, now);
    bassPunch.Q.setValueAtTime(0.9, now);
    this.setFilterGain(bassPunch, now, 4.5);
    const bassLp = ctx.createBiquadFilter();
    bassLp.type = "lowpass";
    bassLp.frequency.setValueAtTime(950, now);

    bassInput.connect(bassPunch);
    bassPunch.connect(bassLp);
    bassLp.connect(kickDuck);
    this.bassBus = bassInput;

    // 8. Punchy Metal Drum Bus + Soft-Clipped Snare Bus
    const drumInput = ctx.createGain();
    drumInput.gain.setValueAtTime(1.05, now);
    drumInput.connect(musicMaster);
    this.drumBus = drumInput;

    const snareIn = ctx.createGain();
    snareIn.gain.setValueAtTime(1.15, now);
    if (typeof ctx.createWaveShaper === "function") {
      const snareClip = ctx.createWaveShaper();
      snareClip.curve = createAsymmetricAmpCurve(2.8);
      snareClip.oversample = "2x";
      snareIn.connect(snareClip);
      snareClip.connect(drumInput);
    } else {
      snareIn.connect(drumInput);
    }
    this.snareClipBus = snareIn;

    // 9. Reusable 0.5s white noise buffer for kick click, snare crack, cymbals & combat SFX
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
    this.targetTier = computeTargetTier(this.intensity, this.bossMode, this.overdriveMode);
    this.activeTier = this.targetTier;

    const ctx = this.ensureContext();
    this.nextStepTime = ctx ? ctx.currentTime : 0;
    this.beatAnchorTime = this.nextStepTime;

    this.scheduler.start(() => {
      this.schedulePendingSteps();
    });
  }

  stop(): void {
    this.running = false;
    this.scheduler.stop();
  }

  dispose(): void {
    this.running = false;
    this.scheduler.dispose();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.sfxBus = null;
      this.musicMasterBus = null;
      this.musicDuckBus = null;
      this.kickDuckBus = null;
      this.guitarBus = null;
      this.bassBus = null;
      this.leadBus = null;
      this.drumBus = null;
      this.snareClipBus = null;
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
      this.scheduleStep(ctx, this.nextStepTime);
      this.nextStepTime += STEP_DURATION_SEC;
    }
  }

  private scheduleStep(ctx: AudioContext, now: number): void {
    // Quantize all intensity tier shifts strictly to 2-bar (32-step) boundaries
    if (this.stepIndex % 32 === 0) {
      this.activeTier = this.targetTier;
    }
    if (this.stepIndex % 4 === 0) {
      this.beatAnchorTime = now;
    }

    const plan: StepPlan = evaluateRiffStep(this.stepIndex, this.activeTier, this.bossMode);
    this.stepIndex += 1;

    // 1. Heavy Metal Guitar DSP Voice (dual detuned sawtooths + optional 5th + 60ms palm-mute sweep)
    if (plan.guitar) {
      this.triggerMetalGuitar(
        ctx,
        now,
        plan.guitar.freq,
        plan.guitar.durationSteps * STEP_DURATION_SEC,
        plan.guitar.includeFifth,
        plan.guitar.palmMute,
        plan.guitar.accent ? 0.52 : 0.38,
      );
    }

    // 2. Heavy Sub-Bass + Seismic 808 Sub-Drops on 2-bar transitions & Boss breakdowns
    if (plan.bassFreq !== null) {
      this.triggerMetalBass(
        ctx,
        now,
        plan.bassFreq,
        STEP_DURATION_SEC * (plan.guitar?.durationSteps ?? 1) * 1.1,
        plan.guitar?.accent ? 0.56 : 0.42,
      );
    }
    if (plan.subDrop) {
      this.triggerSubBassDrop(ctx, now, this.bossMode ? 0.65 : 0.5);
    }

    // 3. Synthesized Metal Drums (Click+Sub Kick, Soft-Clipped Snare, Cymbals & Bar-4 Toms)
    if (plan.drums.kick) {
      this.triggerMetalKick(ctx, now, plan.stepInBar % 4 === 0 ? 0.92 : 0.78);
    }
    if (plan.drums.snare) {
      this.triggerMetalSnare(ctx, now, 0.88);
    }
    if (plan.drums.hihat) {
      this.triggerHiHat(ctx, now, plan.drums.hihatAccent ? 0.24 : 0.14);
    }
    if (plan.drums.crash) {
      this.triggerCymbal(ctx, now, 5200, 0.42, 0.28);
    }
    if (plan.drums.china) {
      this.triggerCymbal(ctx, now, 3400, 0.34, 0.32);
    }
    if (plan.drums.tomHi) {
      this.triggerTom(ctx, now, 150, 74, 0.18, 0.62);
    }
    if (plan.drums.tomLo) {
      this.triggerTom(ctx, now, 102, 48, 0.22, 0.7);
    }

    // 4. Tier 3 (Boss / Overdrive) Harmonized Phrygian Dominant Lead Layer
    if (plan.lead) {
      this.triggerMetalLead(
        ctx,
        now,
        plan.lead.freq,
        plan.lead.harmonyFreq,
        plan.lead.durationSteps * STEP_DURATION_SEC,
        0.38,
      );
    }
  }

  private duckForKick(now: number): void {
    if (!this.kickDuckBus) return;
    this.kickDuckBus.gain.setValueAtTime(0.68, now);
    this.kickDuckBus.gain.linearRampToValueAtTime(1.0, now + 0.06);
  }

  private duckMusicForBigSfx(now: number, dipLevel = 0.72, recoverSec = 0.26): void {
    if (!this.musicDuckBus) return;
    this.musicDuckBus.gain.setValueAtTime(dipLevel, now);
    this.musicDuckBus.gain.linearRampToValueAtTime(1.0, now + recoverSec);
  }

  private triggerMetalGuitar(
    ctx: AudioContext,
    now: number,
    rootFreq: number,
    durSec: number,
    includeFifth: boolean,
    palmMute: boolean,
    volume: number,
  ): void {
    if (!this.guitarBus) return;

    // Dual detuned sawtooth pair (-6 cents / +6 cents)
    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    oscA.type = "sawtooth";
    oscB.type = "sawtooth";
    oscA.frequency.setValueAtTime(rootFreq * DETUNE_MINUS_6_CENTS, now);
    oscB.frequency.setValueAtTime(rootFreq * DETUNE_PLUS_6_CENTS, now);

    // Per-note palm-mute lowpass filter envelope (2800 Hz -> 450 Hz in 60ms for chugs)
    const palmFilter = ctx.createBiquadFilter();
    palmFilter.type = "lowpass";
    palmFilter.Q.setValueAtTime(palmMute ? 1.5 : 1.0, now);
    if (palmMute) {
      palmFilter.frequency.setValueAtTime(2800, now);
      palmFilter.frequency.exponentialRampToValueAtTime(450, now + 0.06);
    } else {
      palmFilter.frequency.setValueAtTime(3600, now);
      palmFilter.frequency.exponentialRampToValueAtTime(2400, now + durSec);
    }

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(volume, now + 0.004);
    const holdEnd = Math.max(now + 0.02, now + (palmMute ? Math.min(durSec, 0.085) : durSec));
    env.gain.setValueAtTime(volume * (palmMute ? 0.78 : 0.9), holdEnd);
    env.gain.exponentialRampToValueAtTime(0.0001, holdEnd + 0.028);

    const nodes: AudioNode[] = [oscA, oscB, palmFilter, env];
    oscA.connect(palmFilter);
    oscB.connect(palmFilter);

    // Unmute the perfect fifth (A2 on D2) to form roaring power chords at Tier 1+
    let oscFifth: OscillatorNode | null = null;
    if (includeFifth) {
      oscFifth = ctx.createOscillator();
      oscFifth.type = "sawtooth";
      oscFifth.frequency.setValueAtTime(rootFreq * PERFECT_FIFTH_RATIO, now);
      const fifthGain = ctx.createGain();
      fifthGain.gain.setValueAtTime(0.72, now);
      oscFifth.connect(fifthGain);
      fifthGain.connect(palmFilter);
      nodes.push(oscFifth, fifthGain);
    }

    palmFilter.connect(env);
    env.connect(this.guitarBus);
    disconnectOnEnded(oscA, nodes);

    const stopTime = holdEnd + 0.035;
    oscA.start(now);
    oscB.start(now);
    oscFifth?.start(now);
    oscA.stop(stopTime);
    oscB.stop(stopTime);
    oscFifth?.stop(stopTime);
  }

  private triggerMetalLead(
    ctx: AudioContext,
    now: number,
    freq: number,
    harmonyFreq: number,
    durSec: number,
    volume: number,
  ): void {
    if (!this.leadBus) return;
    const oscMain = ctx.createOscillator();
    const oscHarm = ctx.createOscillator();
    oscMain.type = "sawtooth";
    oscHarm.type = "sawtooth";
    // Subtle aggressive upward pitch attack into the target Phrygian note
    oscMain.frequency.setValueAtTime(freq * 0.97, now);
    oscMain.frequency.exponentialRampToValueAtTime(freq, now + 0.02);
    oscHarm.frequency.setValueAtTime(harmonyFreq, now);

    const harmGain = ctx.createGain();
    harmGain.gain.setValueAtTime(0.45, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(volume, now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, now + durSec + 0.02);

    oscMain.connect(env);
    oscHarm.connect(harmGain);
    harmGain.connect(env);
    env.connect(this.leadBus);
    disconnectOnEnded(oscMain, [oscMain, oscHarm, harmGain, env]);

    oscMain.start(now);
    oscHarm.start(now);
    oscMain.stop(now + durSec + 0.03);
    oscHarm.stop(now + durSec + 0.03);
  }

  private triggerMetalBass(
    ctx: AudioContext,
    now: number,
    guitarRootFreq: number,
    durSec: number,
    volume: number,
  ): void {
    if (!this.bassBus) return;
    // Sub-octave fundamental + warm triangle harmonic at rootFreq so TV speakers feel the growl
    const subOsc = ctx.createOscillator();
    const gritOsc = ctx.createOscillator();
    subOsc.type = "sine";
    gritOsc.type = "triangle";
    subOsc.frequency.setValueAtTime(Math.max(36, guitarRootFreq * 0.5), now);
    gritOsc.frequency.setValueAtTime(guitarRootFreq, now);

    const gritGain = ctx.createGain();
    gritGain.gain.setValueAtTime(0.55, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(volume, now + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0001, now + durSec + 0.025);

    subOsc.connect(env);
    gritOsc.connect(gritGain);
    gritGain.connect(env);
    env.connect(this.bassBus);
    disconnectOnEnded(subOsc, [subOsc, gritOsc, gritGain, env]);

    subOsc.start(now);
    gritOsc.start(now);
    subOsc.stop(now + durSec + 0.035);
    gritOsc.stop(now + durSec + 0.035);
  }

  private triggerSubBassDrop(ctx: AudioContext, now: number, volume: number): void {
    if (!this.bassBus) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(105, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.52);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.56);
    osc.connect(gain);
    gain.connect(this.bassBus);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + 0.58);
  }

  private triggerMetalKick(ctx: AudioContext, now: number, volume: number): void {
    if (!this.drumBus) return;
    this.duckForKick(now);

    // 1. Sub drop: 140 Hz -> 48 Hz in 45ms with punchy decay
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.045);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    osc.connect(gain);
    gain.connect(this.drumBus);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + 0.14);

    // 2. 12ms beater click burst at 3.5 kHz so 16th-note double-kick slices cleanly through guitars
    if (this.noiseBuffer) {
      const clickSrc = ctx.createBufferSource();
      clickSrc.buffer = this.noiseBuffer;
      const clickFilter = ctx.createBiquadFilter();
      clickFilter.type = "bandpass";
      clickFilter.frequency.setValueAtTime(3500, now);
      clickFilter.Q.setValueAtTime(1.8, now);
      const clickGain = ctx.createGain();
      clickGain.gain.setValueAtTime(volume * 0.55, now);
      clickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.012);
      clickSrc.connect(clickFilter);
      clickFilter.connect(clickGain);
      clickGain.connect(this.drumBus);
      disconnectOnEnded(clickSrc, [clickSrc, clickFilter, clickGain]);
      clickSrc.start(now);
      clickSrc.stop(now + 0.018);
    }
  }

  private triggerMetalSnare(ctx: AudioContext, now: number, volume: number): void {
    const dest = this.snareClipBus ?? this.drumBus;
    if (!dest) return;

    // 1. 180 Hz triangle shell body (80ms decay)
    const bodyOsc = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    bodyOsc.type = "triangle";
    bodyOsc.frequency.setValueAtTime(185, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(115, now + 0.08);
    bodyGain.gain.setValueAtTime(volume * 0.65, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
    bodyOsc.connect(bodyGain);
    bodyGain.connect(dest);
    disconnectOnEnded(bodyOsc, [bodyOsc, bodyGain]);
    bodyOsc.start(now);
    bodyOsc.stop(now + 0.095);

    // 2. 900 Hz highpass noise routed through soft-clipper bus to cut straight through guitars
    if (this.noiseBuffer) {
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.setValueAtTime(900, now);
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(volume * 0.62, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
      noiseSrc.connect(hp);
      hp.connect(noiseGain);
      noiseGain.connect(dest);
      disconnectOnEnded(noiseSrc, [noiseSrc, hp, noiseGain]);
      noiseSrc.start(now);
      noiseSrc.stop(now + 0.14);
    }
  }

  private triggerHiHat(ctx: AudioContext, now: number, volume: number): void {
    if (!this.noiseBuffer || !this.drumBus) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.setValueAtTime(7200, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.042);
    src.connect(hp);
    hp.connect(gain);
    gain.connect(this.drumBus);
    disconnectOnEnded(src, [src, hp, gain]);
    src.start(now);
    src.stop(now + 0.05);
  }

  private triggerCymbal(
    ctx: AudioContext,
    now: number,
    centerHz: number,
    durSec: number,
    volume: number,
  ): void {
    if (!this.noiseBuffer || !this.drumBus) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(centerHz, now);
    bp.Q.setValueAtTime(0.7, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durSec);
    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.drumBus);
    disconnectOnEnded(src, [src, bp, gain]);
    src.start(now);
    src.stop(now + durSec + 0.02);
  }

  private triggerTom(
    ctx: AudioContext,
    now: number,
    startHz: number,
    endHz: number,
    durSec: number,
    volume: number,
  ): void {
    if (!this.drumBus) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(endHz, now + durSec);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durSec + 0.02);
    osc.connect(gain);
    gain.connect(this.drumBus);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + durSec + 0.03);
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
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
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
      this.triggerSfxTone(ctx, now, "triangle", 1180, 620, 0.07, 0.18);
    }
  }

  playShotgunBlast(amped = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.duckMusicForBigSfx(now, 0.86, 0.14);
    this.triggerSfxNoise(ctx, now, 0.22, 950, 0.72, "lowpass");
    this.triggerSfxNoise(ctx, now, 0.11, 2400, 0.52, "bandpass", 0.8);
    this.triggerSfxTone(ctx, now, "sine", 145, 32, 0.17, 0.62);
    if (amped) {
      this.triggerSfxTone(ctx, now, "triangle", 980, 420, 0.11, 0.2);
    }
  }

  playSmgShot(amped = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerSfxNoise(ctx, now, 0.045, amped ? 2700 : 2250, 0.4, "bandpass", 1.1);
    this.triggerSfxTone(ctx, now, "triangle", 210, 62, 0.055, 0.34);
  }

  playRailgunBlast(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.duckMusicForBigSfx(now, 0.84, 0.16);
    this.triggerSfxNoise(ctx, now, 0.2, 3100, 0.52, "bandpass", 1.0);
    this.triggerSfxTone(ctx, now, "sawtooth", 840, 120, 0.18, 0.28);
    this.triggerSfxTone(ctx, now, "sine", 180, 40, 0.2, 0.48);
  }

  playDash(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerSfxNoise(ctx, now, 0.16, 1500, 0.46, "bandpass", 0.8);
    this.triggerSfxTone(ctx, now, "sine", 240, 75, 0.13, 0.36);
  }

  playReloadStart(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerSfxNoise(ctx, now, 0.05, 3600, 0.42, "bandpass", 1.4);
    this.triggerSfxTone(ctx, now, "triangle", 520, 260, 0.045, 0.26);
  }

  playReloadComplete(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerSfxNoise(ctx, now, 0.06, 3000, 0.48, "bandpass", 1.2);
    this.triggerSfxTone(ctx, now, "triangle", 320, 620, 0.075, 0.34);
  }

  playReloadPerfect(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerSfxNoise(ctx, now, 0.055, 3400, 0.38, "bandpass", 1.5);
    this.triggerSfxTone(ctx, now, "triangle", 587.33, 587.33, 0.11, 0.26);
    this.triggerSfxTone(ctx, now + 0.055, "triangle", 880, 880, 0.18, 0.28);
  }

  playReloadJam(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerSfxTone(ctx, now, "square", 155, 82, 0.1, 0.34);
    this.triggerSfxNoise(ctx, now, 0.05, 1100, 0.28, "bandpass");
  }

  playAmpShockwave(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.duckMusicForBigSfx(now, 0.78, 0.26);
    this.triggerSfxTone(ctx, now, "sine", 140, 36, 0.32, 0.48);
    this.triggerSfxTone(ctx, now, "triangle", 420, 95, 0.22, 0.24);
    this.triggerSfxNoise(ctx, now, 0.26, 950, 0.36, "bandpass", 0.7);
  }

  playShieldBlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerSfxTone(ctx, now, "triangle", 1320, 680, 0.08, 0.44);
    this.triggerSfxNoise(ctx, now, 0.04, 4200, 0.3, "bandpass", 2.0);
  }

  playWaveClear(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.duckMusicForBigSfx(now, 0.84, 0.3);
    this.triggerSfxTone(ctx, now, "triangle", 587.33, 587.33, 0.12, 0.24);
    this.triggerSfxTone(ctx, now + 0.09, "triangle", 698.46, 698.46, 0.12, 0.25);
    this.triggerSfxTone(ctx, now + 0.18, "triangle", 880, 880, 0.26, 0.28);
  }

  playBossIntro(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.duckMusicForBigSfx(now, 0.78, 0.36);
    this.triggerSfxTone(ctx, now, "sine", 92, 42, 0.42, 0.44);
    this.triggerSfxTone(ctx, now, "triangle", 220, 110, 0.36, 0.2);
    this.triggerSfxNoise(ctx, now, 0.3, 620, 0.26, "bandpass", 1.2);
  }

  playEnemyHit(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerSfxNoise(ctx, now, 0.04, 1850, 0.38, "bandpass", 1.2);
    this.triggerSfxTone(ctx, now, "triangle", 230, 95, 0.055, 0.32);
  }

  playEnemyDeath(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerSfxNoise(ctx, now, 0.12, 1150, 0.48, "bandpass", 0.85);
    this.triggerSfxTone(ctx, now, "sine", 155, 42, 0.13, 0.42);
  }

  playGrenadeThrow(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerSfxNoise(ctx, now, 0.085, 900, 0.38, "bandpass", 0.8);
    this.triggerSfxTone(ctx, now, "triangle", 320, 165, 0.09, 0.28);
  }

  playGrenadeExplosion(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.duckMusicForBigSfx(now, 0.7, 0.34);
    this.triggerSfxNoise(ctx, now, 0.44, 680, 0.85, "lowpass");
    this.triggerSfxNoise(ctx, now, 0.2, 1500, 0.56, "bandpass", 0.7);
    this.triggerSfxTone(ctx, now, "sine", 120, 28, 0.4, 0.72);
  }

  playPlayerHit(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerSfxNoise(ctx, now, 0.14, 900, 0.58, "lowpass");
    this.triggerSfxTone(ctx, now, "sawtooth", 165, 52, 0.16, 0.4);
  }

  playPickup(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerSfxTone(ctx, now, "triangle", 587.33, 587.33, 0.09, 0.34);
    this.triggerSfxTone(ctx, now + 0.075, "triangle", 880, 880, 0.14, 0.38);
  }
}
