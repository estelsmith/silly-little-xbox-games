// Drop-D / D-Phrygian heavy metal riff frequencies (Hz)
const BASS_RIFF: readonly number[] = [
  73.42, 73.42, 73.42, 87.31, 73.42, 73.42, 82.41, 73.42, 73.42, 73.42, 110.0, 103.83, 87.31, 82.41,
  77.78, 73.42,
];

const LEAD_RIFF: readonly number[] = [
  293.66, 0, 311.13, 349.23, 440.0, 0, 466.16, 440.0, 349.23, 311.13, 293.66, 349.23, 440.0, 523.25,
  466.16, 440.0,
];

function createDistortionCurve(amount: number): Float32Array<ArrayBuffer> {
  const samples = 256;
  const buffer = new ArrayBuffer(samples * Float32Array.BYTES_PER_ELEMENT);
  const curve = new Float32Array(buffer);
  for (let i = 0; i < samples; i += 1) {
    const x = (i * 2) / samples - 1;
    curve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x));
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

const STEP_DURATION_SEC = 0.1; // 150 BPM -> 16th note = 100ms
const SCHEDULER_INTERVAL_MS = 25;
const SCHEDULE_AHEAD_SEC = 0.12;

export class MetalAudioEngine {
  private ctx: AudioContext | null = null;
  private masterBus: GainNode | null = null;
  private guitarBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private stepTimerId: ReturnType<typeof setInterval> | null = null;
  private nextStepTime = 0;
  private stepIndex = 0;
  private intensity = 0;
  private running = false;

  constructor(private readonly createContext?: () => AudioContext | null) {}

  setIntensity(value: number): void {
    this.intensity = Math.max(0, Math.min(1, value));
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

    // Single persistent master bus with limiter/compressor
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.85, ctx.currentTime);
    const compressor = ctx.createDynamicsCompressor();
    masterGain.connect(compressor);
    compressor.connect(ctx.destination);
    this.masterBus = masterGain;

    // Single persistent distorted guitar chain (never re-connected per note!)
    // Pre-drive boosts note envelopes back into full saturation before the waveshaper,
    // and post-gain brings the distorted signal back to mix level.
    const guitarInput = ctx.createGain();
    const preDrive = ctx.createGain();
    preDrive.gain.setValueAtTime(18, ctx.currentTime);
    const shaper = ctx.createWaveShaper();
    shaper.curve = createDistortionCurve(55);
    shaper.oversample = "2x";
    const cabinetFilter = ctx.createBiquadFilter();
    cabinetFilter.type = "bandpass";
    cabinetFilter.frequency.setValueAtTime(1100, ctx.currentTime);
    cabinetFilter.Q.setValueAtTime(1.2, ctx.currentTime);
    const postGain = ctx.createGain();
    postGain.gain.setValueAtTime(0.085, ctx.currentTime);

    guitarInput.connect(preDrive);
    preDrive.connect(shaper);
    shaper.connect(cabinetFilter);
    cabinetFilter.connect(postGain);
    postGain.connect(masterGain);
    this.guitarBus = guitarInput;

    // Pre-generate 0.5s white noise buffer for snare, hi-hat, and explosions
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

    // Resync if the tab was backgrounded and nextStepTime fell far behind
    if (this.nextStepTime < ctx.currentTime - STEP_DURATION_SEC) {
      this.nextStepTime = ctx.currentTime;
    }

    while (this.nextStepTime < ctx.currentTime + SCHEDULE_AHEAD_SEC) {
      this.playSequencerStep(ctx, this.nextStepTime);
      this.nextStepTime += STEP_DURATION_SEC;
    }
  }

  private playSequencerStep(ctx: AudioContext, now: number): void {
    const step = this.stepIndex % 16;
    this.stepIndex += 1;
    const level = this.intensity;

    // Layer 1 (Always): Chugging palm-muted bass + steady kick/hat
    const bassFreq = BASS_RIFF[step] ?? 73.42;
    this.triggerBass(ctx, now, bassFreq, 0.085, 0.075 + level * 0.05);

    const isDownbeat = step % 4 === 0;
    const isDoubleKick = level >= 0.65 && (step % 2 === 0 || step === 15);
    if (isDownbeat || isDoubleKick) {
      this.triggerKick(ctx, now, 0.14 + level * 0.08);
    }

    if (step % 2 === 0) {
      this.triggerNoise(ctx, now, 0.025, 7000, 0.025 + level * 0.02, "highpass");
    }

    // Layer 2 (Medium >= 0.28): Distorted rhythm power chords + snare
    if (level >= 0.28) {
      if (step === 4 || step === 12) {
        this.triggerSnare(ctx, now, 0.12 + level * 0.06);
      }
      if (step % 2 === 0) {
        this.triggerDistortedGuitar(ctx, now, bassFreq * 2, 0.09, 0.045 + level * 0.035);
      }
    }

    // Layer 3 (High >= 0.65): Heavy lead shred + crash accents
    if (level >= 0.65) {
      const leadFreq = LEAD_RIFF[step] ?? 0;
      if (leadFreq > 0) {
        this.triggerDistortedGuitar(ctx, now, leadFreq, 0.085, 0.055);
      }
      if (step === 0 || step === 8) {
        this.triggerNoise(ctx, now, 0.18, 4200, 0.05, "highpass");
      }
    }
  }

  private triggerBass(
    ctx: AudioContext,
    now: number,
    freq: number,
    duration: number,
    volume: number,
  ): void {
    if (!this.masterBus) return;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(freq, now);
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(320 + this.intensity * 480, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterBus);
    disconnectOnEnded(osc, [osc, filter, gain]);

    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  private triggerDistortedGuitar(
    ctx: AudioContext,
    now: number,
    freq: number,
    duration: number,
    volume: number,
  ): void {
    if (!this.guitarBus) {
      return;
    }

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.guitarBus);
    disconnectOnEnded(osc, [osc, gain]);

    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  private triggerKick(ctx: AudioContext, now: number, volume: number): void {
    if (!this.masterBus) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.09);

    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);

    osc.connect(gain);
    gain.connect(this.masterBus);
    disconnectOnEnded(osc, [osc, gain]);

    osc.start(now);
    osc.stop(now + 0.11);
  }

  private triggerSnare(ctx: AudioContext, now: number, volume: number): void {
    if (!this.masterBus) return;
    this.triggerNoise(ctx, now, 0.11, 1400, volume, "bandpass");
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.06);
    gain.gain.setValueAtTime(volume * 0.6, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    osc.connect(gain);
    gain.connect(this.masterBus);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + 0.08);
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

  playPistolShot(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.triggerNoise(ctx, now, 0.06, 1800, 0.18, "bandpass");
    this.triggerKick(ctx, now, 0.14);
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
    this.triggerNoise(ctx, now, 0.14, 700, 0.15, "lowpass");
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
    this.triggerNoise(ctx, now, 0.36, 520, 0.32, "lowpass");
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(120, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.32);
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
    osc.connect(gain);
    gain.connect(this.masterBus);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + 0.36);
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
    gain.gain.setValueAtTime(0.2, now);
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
