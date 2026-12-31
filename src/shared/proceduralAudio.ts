import {
  WebAudioLookaheadScheduler,
  acquireAudioContext,
  disconnectOnEnded,
  subscribeVisibilityChange,
} from "./audio.ts";

/** Web Audio exponential ramps cannot reach zero, so this stands in for silence. */
const SILENT_GAIN = 0.0001;
const MIN_PEAK_GAIN = 0.0002;
const MASTER_RAMP_SEC = 0.03;

/** Attack lasts `min(maxAttackSec, durationSec * attackRatio)`. Small changes here are audible. */
export interface EnvelopeShape {
  readonly maxAttackSec: number;
  /** Use `Infinity` for a fixed-length attack. */
  readonly attackRatio: number;
  /** Extra time after the fade before the source stops. */
  readonly stopTailSec: number;
}

const DEFAULT_TONE_ENVELOPE: EnvelopeShape = {
  maxAttackSec: 0.015,
  attackRatio: 0.25,
  stopTailSec: 0.015,
};

const DEFAULT_NOISE_ENVELOPE: EnvelopeShape = {
  maxAttackSec: 0.012,
  attackRatio: 0.25,
  stopTailSec: 0.02,
};

const DEFAULT_NOTE_ENVELOPE: EnvelopeShape = {
  maxAttackSec: 0.016,
  attackRatio: Number.POSITIVE_INFINITY,
  stopTailSec: 0.02,
};

export interface ToneOptions {
  readonly startTime: number;
  readonly startFreq: number;
  readonly endFreq: number;
  readonly durationSec: number;
  readonly volume: number;
  readonly type: OscillatorType;
}

export interface NoiseBurstOptions {
  readonly filterType: BiquadFilterType;
  readonly freqStart: number;
  readonly freqEnd: number;
  readonly q: number;
  readonly peak: number;
  readonly dur: number;
}

/** Ramps from the param's current value, cancelling anything already scheduled, without a click. */
export function rampParamSmooth(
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
  param.linearRampToValueAtTime(Number.isFinite(target) ? target : SILENT_GAIN, now + durationSec);
}

/** Deterministic white noise, so a game's bursts sound the same on every run. */
export function createSeededNoiseBuffer(
  ctx: AudioContext,
  durationSec: number,
  seed: number,
): AudioBuffer | null {
  if (typeof ctx.createBuffer !== "function") {
    return null;
  }
  const sampleRate = ctx.sampleRate || 44100;
  const length = Math.floor(sampleRate * durationSec);
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  let state = seed;
  for (let i = 0; i < length; i += 1) {
    state = (state * 1664525 + 1013904223) | 0;
    data[i] = (state >>> 16) / 32768 - 1;
  }
  return buffer;
}

function applyEnvelope(
  param: AudioParam,
  startTime: number,
  durationSec: number,
  peak: number,
  shape: EnvelopeShape,
): void {
  const safePeak = Number.isFinite(peak) ? Math.max(MIN_PEAK_GAIN, peak) : MIN_PEAK_GAIN;
  const attackSec = Math.min(shape.maxAttackSec, durationSec * shape.attackRatio);
  param.setValueAtTime(SILENT_GAIN, startTime);
  param.linearRampToValueAtTime(safePeak, startTime + attackSec);
  param.exponentialRampToValueAtTime(SILENT_GAIN, startTime + durationSec);
}

/** Schedules one enveloped oscillator sweep and disconnects it when it ends. */
export function scheduleTone(
  ctx: AudioContext,
  destination: AudioNode,
  options: ToneOptions,
  envelope: EnvelopeShape = DEFAULT_TONE_ENVELOPE,
): void {
  const { startTime, startFreq, endFreq, durationSec } = options;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = options.type;
  osc.frequency.setValueAtTime(startFreq, startTime);
  if (endFreq !== startFreq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), startTime + durationSec);
  }
  applyEnvelope(gain.gain, startTime, durationSec, options.volume, envelope);
  osc.connect(gain);
  gain.connect(destination);
  disconnectOnEnded(osc, [osc, gain]);
  osc.start(startTime);
  osc.stop(startTime + durationSec + envelope.stopTailSec);
}

/** Schedules one filtered noise burst and disconnects it when it ends. */
export function scheduleNoiseBurst(
  ctx: AudioContext,
  destination: AudioNode,
  buffer: AudioBuffer,
  startTime: number,
  options: NoiseBurstOptions,
  envelope: EnvelopeShape = DEFAULT_NOISE_ENVELOPE,
): void {
  const { freqStart, freqEnd, dur } = options;
  const noise = ctx.createBufferSource();
  noise.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = options.filterType;
  filter.Q.setValueAtTime(options.q, startTime);
  filter.frequency.setValueAtTime(freqStart, startTime);
  if (freqEnd !== freqStart) {
    filter.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), startTime + dur);
  }
  const gain = ctx.createGain();
  applyEnvelope(gain.gain, startTime, dur, options.peak, envelope);
  noise.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  disconnectOnEnded(noise, [noise, filter, gain]);
  noise.start(startTime);
  noise.stop(startTime + dur + envelope.stopTailSec);
}

interface ProceduralMusicOptions {
  readonly tickMs: number;
  readonly lookaheadSec: number;
  readonly stepDurationSec: number;
  readonly loopSteps: number;
  /** Whether the game currently wants music. Mute and tab visibility are handled by the bus. */
  readonly isActive: () => boolean;
  readonly onStep: (ctx: AudioContext, stepTimeSec: number, stepIndex: number) => void;
}

export interface ProceduralAudioBusOptions {
  /** The launcher's unlocked context. The bus never closes a context it did not create. */
  readonly getSharedContext?: (() => AudioContext | null) | undefined;
  readonly masterGain: number;
  readonly noise: { readonly durationSec: number; readonly seed: number };
  readonly music?: ProceduralMusicOptions;
  readonly toneEnvelope?: EnvelopeShape;
  readonly noiseEnvelope?: EnvelopeShape;
  readonly noteEnvelope?: EnvelopeShape;
  /** Fires when mute or tab visibility changes. Stop the game's own continuous nodes here. */
  readonly onSilencedChange?: (silenced: boolean) => void;
}

/**
 * Output stage for games that synthesize their sound: shared context, master gain, mute, hidden-tab
 * silence, a step sequencer, and tone/noise voices. Nothing is scheduled unless the context runs.
 */
export class ProceduralAudioBus {
  private readonly options: ProceduralAudioBusOptions;
  private readonly scheduler: WebAudioLookaheadScheduler | null;
  private readonly unsubscribeVisibility: () => void;
  private ctx: AudioContext | null = null;
  private ownsContext = false;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private hidden = typeof document !== "undefined" ? document.hidden : false;
  /** What the master gain was last set for. Null until the context first runs. */
  private syncedSilenced: boolean | null = null;
  private disposed = false;

  constructor(options: ProceduralAudioBusOptions) {
    this.options = options;
    const { music } = options;
    this.scheduler = music
      ? new WebAudioLookaheadScheduler({
          tickMs: music.tickMs,
          lookaheadSec: music.lookaheadSec,
          stepDurationSec: music.stepDurationSec,
          loopSteps: music.loopSteps,
          canSchedule: () => music.isActive() && !this.isSilenced(),
          onStep: music.onStep,
        })
      : null;
    this.unsubscribeVisibility = subscribeVisibilityChange((hidden) => {
      this.hidden = hidden;
      this.handleSilenceChange();
    });
  }

  /** The current context, or null before the first `ensureContext()`. */
  get context(): AudioContext | null {
    return this.ctx;
  }

  /** Master gain input for a game's own continuous nodes. */
  get output(): GainNode | null {
    return this.master;
  }

  isMuted(): boolean {
    return this.muted;
  }

  /** True while muted, hidden, or disposed. */
  isSilenced(): boolean {
    return this.muted || this.hidden || this.disposed;
  }

  setMuted(muted: boolean): void {
    if (this.muted === muted) {
      return;
    }
    this.muted = muted;
    this.handleSilenceChange();
  }

  /** Call from a user gesture: resumes the context and any music that is waiting. */
  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    if (ctx.state === "suspended") {
      void ctx
        .resume()
        .then(() => {
          if (!this.disposed && this.ctx === ctx) {
            this.syncRunningOutput();
          }
        })
        .catch(() => {});
      return;
    }
    this.syncRunningOutput();
  }

  /** Starts or stops the sequencer to match `music.isActive()`. Safe to call every frame. */
  syncMusic(): void {
    if (this.options.music?.isActive() === true && !this.isSilenced()) {
      this.ensureContext();
    }
    this.syncRunningOutput();
  }

  ensureContext(): AudioContext | null {
    if (this.disposed) {
      return null;
    }
    if (this.ctx) {
      return this.ctx;
    }
    const acquired = acquireAudioContext(this.options.getSharedContext);
    if (!acquired) {
      return null;
    }
    const ctx = acquired.context;
    this.ctx = ctx;
    this.ownsContext = acquired.owned;
    this.master = ctx.createGain();
    this.syncMasterGain();
    this.master.connect(ctx.destination);
    return ctx;
  }

  /** The context if a sound may play right now, otherwise null. */
  getRunningContext(): AudioContext | null {
    if (this.isSilenced()) {
      return null;
    }
    const ctx = this.ensureContext();
    if (!ctx) {
      return null;
    }
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
      return null;
    }
    if (ctx.state !== "running") {
      return null;
    }
    this.syncMasterGain();
    return ctx;
  }

  getNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
    this.noiseBuffer ??= createSeededNoiseBuffer(
      ctx,
      this.options.noise.durationSec,
      this.options.noise.seed,
    );
    return this.noiseBuffer;
  }

  scheduleTone(
    ctx: AudioContext,
    startFreq: number,
    endFreq: number,
    durationSec: number,
    volume: number,
    type: OscillatorType,
    delaySec = 0,
  ): void {
    if (this.master) {
      scheduleTone(
        ctx,
        this.master,
        {
          startTime: ctx.currentTime + delaySec,
          startFreq,
          endFreq,
          durationSec,
          volume,
          type,
        },
        this.options.toneEnvelope,
      );
    }
  }

  scheduleMusicNote(
    ctx: AudioContext,
    freq: number,
    startTime: number,
    durationSec: number,
    volume: number,
    type: OscillatorType,
  ): void {
    if (this.master) {
      scheduleTone(
        ctx,
        this.master,
        { startTime, startFreq: freq, endFreq: freq, durationSec, volume, type },
        this.options.noteEnvelope ?? DEFAULT_NOTE_ENVELOPE,
      );
    }
  }

  scheduleNoiseBurst(ctx: AudioContext, startTime: number, options: NoiseBurstOptions): void {
    const buffer = this.getNoiseBuffer(ctx);
    if (this.master && buffer) {
      scheduleNoiseBurst(ctx, this.master, buffer, startTime, options, this.options.noiseEnvelope);
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.scheduler?.stop();
    this.scheduler?.reset();
    this.unsubscribeVisibility();
    this.master?.disconnect();
    this.master = null;
    this.noiseBuffer = null;
    if (this.ctx && this.ownsContext) {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.ownsContext = false;
  }

  private handleSilenceChange(): void {
    this.syncRunningOutput();
    this.options.onSilencedChange?.(this.isSilenced());
  }

  /** Applies mute state and starts or stops the sequencer on the existing context. */
  private syncRunningOutput(): void {
    this.syncMasterGain();
    const { ctx, scheduler } = this;
    if (!scheduler) {
      return;
    }
    const shouldPlay =
      ctx?.state === "running" && !this.isSilenced() && this.options.music?.isActive() === true;
    if (!shouldPlay) {
      scheduler.stop();
    } else if (!scheduler.isRunning) {
      scheduler.start(ctx, false);
    }
  }

  private syncMasterGain(): void {
    const silenced = this.isSilenced();
    if (
      !this.ctx ||
      !this.master ||
      this.ctx.state !== "running" ||
      this.syncedSilenced === silenced
    ) {
      return;
    }
    const target = silenced ? SILENT_GAIN : this.options.masterGain;
    const now = this.ctx.currentTime;
    if (this.syncedSilenced === null) {
      this.master.gain.setValueAtTime(target, now);
    } else {
      rampParamSmooth(this.master.gain, target, now, MASTER_RAMP_SEC);
    }
    this.syncedSilenced = silenced;
  }
}
