import { disconnectOnEnded } from "./audio.ts";

export type AudioClipKind = "sfx" | "loop" | "music" | "ambience" | "ir";

export interface CompiledAudioAsset {
  readonly id: string;
  readonly url: string;
  readonly kind: AudioClipKind;
  readonly durationSec: number;
  readonly sampleRate: number;
  readonly channels: 1 | 2;
  readonly bytes: number;
  readonly loop: boolean;
  readonly gain: number;
  readonly group?: string;
}

export type AudioBufferDecoder = (url: string, ctx: AudioContext) => Promise<AudioBuffer | null>;

export interface PlaySfxOptions {
  readonly gain?: number;
  readonly rate?: number;
  readonly rateJitter?: number;
  /** Random level change per play, in dB either way. Only used with `variation: "shuffle"`. */
  readonly gainJitterDb?: number;
  /** Per-voice low-pass, e.g. for distance. Omit (or >= 18000) to skip the filter node. */
  readonly lowpassHz?: number;
  /** Start this many seconds from now, sample-accurately. */
  readonly delaySec?: number;
  readonly detuneCents?: number;
  readonly pan?: number;
  readonly sendToReverb?: number;
  readonly duckMusic?: number;
  readonly cooldownSec?: number;
  readonly maxConcurrent?: number;
  /** `playGroup` only: voice cap across every take of the group. */
  readonly maxGroupConcurrent?: number;
  /** `playGroup` only: `cooldownSec` counts per take, this counts for the whole group. */
  readonly groupCooldownSec?: number;
}

/**
 * Hard output ceiling: a fast 20:1 compressor whose automatic make-up gain is cancelled, then a
 * soft-clip curve that cannot pass `ceilingDb`. Enabled by default (`{ ceilingDb: -1.5,
 * thresholdDb: -3.5 }`); pass `limiter: false` to restore the legacy gentle compressor and bend.
 */
export interface CeilingLimiterOptions {
  readonly ceilingDb: number;
  readonly thresholdDb?: number;
  readonly releaseSec?: number;
}

export type LoopBusKind = "sfx" | "ambience";

export interface SyncLoopOptions {
  readonly active: boolean;
  readonly gain: number;
  readonly playbackRate?: number;
  readonly lowpassHz?: number;
  readonly fadeSec?: number;
  readonly bus?: LoopBusKind;
}

export interface SoundBankOptions {
  readonly loader?: AudioBufferDecoder;
  readonly masterGain?: number;
  readonly musicGain?: number;
  readonly sfxGain?: number;
  readonly ambienceGain?: number;
  readonly reverbWet?: number;
  readonly reverbIrClipId?: string;
  readonly enableCompressor?: boolean;
  /**
   * Hard output ceiling limiter configuration. Defaults to `{ ceilingDb: -1.5, thresholdDb: -3.5 }`.
   * Pass `false` to opt out to the legacy gentle compressor + soft-clip bend.
   */
  readonly limiter?: CeilingLimiterOptions | false;
  /**
   * How repeated sounds vary. `"shuffle"` (default) plays every take once in random order, never
   * the same take twice in a row, with random pitch and level jitter; pass `"cycle"` to opt out to
   * fixed round-robin order with a fixed jitter table.
   */
  readonly variation?: "cycle" | "shuffle";
  /** Continue a music track from where it was left instead of from 0:00 when it returns. */
  readonly resumeMusic?: boolean;
  readonly priorityIds?: readonly string[];
}

export interface BusVolumeOptions {
  readonly master?: number;
  readonly sfx?: number;
  readonly ambience?: number;
  readonly music?: number;
  readonly reverbWet?: number;
}

export type PreloadProgressCallback = (loaded: number, total: number, id: string) => void;

export interface PreloadOptions {
  readonly concurrency?: number;
  readonly priorityIds?: readonly string[];
  /** Restrict preload to a subset of asset IDs (useful for per-level streaming). */
  readonly onlyIds?: readonly string[];
  readonly onClipLoaded?: PreloadProgressCallback;
}

interface ActiveMusicTrack {
  readonly clipId: string;
  readonly source: AudioBufferSourceNode;
  readonly gainNode: GainNode;
  readonly targetGain: number;
  readonly startedAt: number;
  readonly durationSec: number;
  stopTimer: ReturnType<typeof setTimeout> | null;
}

interface ActiveLoopTrack {
  readonly clipId: string;
  readonly source: AudioBufferSourceNode;
  readonly gainNode: GainNode;
  readonly filterNode: BiquadFilterNode | null;
  bus: LoopBusKind;
  stopTimer: ReturnType<typeof setTimeout> | null;
  lastTargetGain: number;
  lastPlaybackRate: number;
  lastLowpassHz: number;
}

interface ActiveSfxVoice {
  readonly clipId: string;
  readonly source: AudioBufferSourceNode;
  readonly nodes: readonly AudioNode[];
  cleaned: boolean;
}

const DETERMINISTIC_JITTER_STEPS: readonly number[] = [0, 0.55, -0.45, 0.9, -0.8, 0.3, -0.25];
const DEFAULT_CONCURRENCY = 4;
const MIN_RAMP_GAIN = 0.0001;
const LOOP_GAIN_EPSILON = 0.002;
const LOOP_RATE_EPSILON = 0.002;
const LOOP_LOWPASS_EPSILON = 2;
const DEFAULT_CEILING_DB = -1;
const DEFAULT_CEILING_LIMITER: CeilingLimiterOptions = {
  ceilingDb: -1.5,
  thresholdDb: -3.5,
};
const LIMITER_RATIO = 20;
const SOFT_CLIP_INPUT_RANGE = 4;
const SOFT_CLIP_KNEE = 0.75;
const OPEN_LOWPASS_HZ = 18000;

function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

/** Make-up gain (dB) the Web Audio compressor adds by itself for a hard-knee curve. */
export function computeCompressorMakeupDb(thresholdDb: number, ratio: number): number {
  return 0.6 * -thresholdDb * (1 - 1 / ratio);
}

/** Straight line up to 75% of the ceiling, then a smooth bend that never passes the ceiling. */
export function softClipSample(value: number, ceiling: number): number {
  const magnitude = Math.abs(value);
  const knee = ceiling * SOFT_CLIP_KNEE;
  if (magnitude <= knee) {
    return value;
  }
  const room = ceiling - knee;
  return Math.sign(value) * (knee + room * Math.tanh((magnitude - knee) / room));
}

function createSoftClipCurve(ceiling: number): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(4097 * Float32Array.BYTES_PER_ELEMENT));
  const half = (curve.length - 1) / 2;
  for (let i = 0; i < curve.length; i += 1) {
    curve[i] = softClipSample(((i - half) / half) * SOFT_CLIP_INPUT_RANGE, ceiling);
  }
  return curve;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.max(min, Math.min(max, value));
}

function setParamValue(param: AudioParam, value: number, now: number): void {
  if (typeof param.setValueAtTime === "function") {
    param.setValueAtTime(value, now);
  } else {
    param.value = value;
  }
}

function rampParamLinear(
  param: AudioParam,
  target: number,
  now: number,
  durationSec: number,
): void {
  const safeDuration = Math.max(0.001, durationSec);
  if (typeof param.cancelScheduledValues === "function") {
    param.cancelScheduledValues(now);
  }
  const currentValue = Number.isFinite(param.value) ? param.value : target;
  setParamValue(param, currentValue, now);
  if (typeof param.linearRampToValueAtTime === "function") {
    param.linearRampToValueAtTime(target, now + safeDuration);
  } else {
    param.value = target;
  }
}

function safeStopSource(source: AudioScheduledSourceNode): void {
  try {
    source.stop();
  } catch {
    // Source may already be stopped or never started
  }
}

function safeDisconnect(node: AudioNode | null): void {
  if (!node) {
    return;
  }
  try {
    node.disconnect();
  } catch {
    // Node may already be disconnected
  }
}

function synthesizeCompactImpulseResponse(ctx: AudioContext): AudioBuffer | null {
  if (typeof ctx.createBuffer !== "function") {
    return null;
  }
  const sampleRate =
    typeof ctx.sampleRate === "number" && Number.isFinite(ctx.sampleRate) && ctx.sampleRate > 0
      ? Math.round(ctx.sampleRate)
      : 44100;
  const durationSec = 0.55;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  let buffer: AudioBuffer;
  try {
    buffer = ctx.createBuffer(2, length, sampleRate);
  } catch {
    return null;
  }

  // Deterministic LCG PRNG for smooth, spike-free diffuse velvet-noise outdoor ambience tail.
  // Avoids isolated Dirac early-reflection spikes that cause metallic comb-filter slapback.
  let seed = 0x51a7c3d9;
  const nextUnit = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };

  const attackSamples = Math.max(1, Math.floor(sampleRate * 0.018));
  const gridSize = Math.max(1, Math.round(sampleRate * 0.00025));

  for (let ch = 0; ch < 2; ch += 1) {
    const channelData = buffer.getChannelData(ch);
    const cutoffHz = ch === 0 ? 1850 : 1750;
    const lpCoeff = 1 - Math.exp((-2 * Math.PI * cutoffHz) / sampleRate);
    let lp1 = 0;
    let lp2 = 0;

    let gridStart = 0;
    let nextPulse = Math.floor(nextUnit() * gridSize);
    let nextSign = nextUnit() < 0.5 ? 1 : -1;

    for (let i = 0; i < length; i += 1) {
      if (i >= gridStart + gridSize) {
        gridStart += gridSize;
        nextPulse = gridStart + Math.floor(nextUnit() * gridSize);
        nextSign = nextUnit() < 0.5 ? 1 : -1;
      }
      const impulse = i === nextPulse ? nextSign : 0;
      lp1 += (impulse - lp1) * lpCoeff;
      lp2 += (lp1 - lp2) * lpCoeff;

      const t = i / length;
      const attackEnv = i < attackSamples ? i / attackSamples : 1;
      const decay = Math.pow(1 - t, 3.0);
      channelData[i] = lp2 * attackEnv * decay * 0.28;
    }
  }
  return buffer;
}

const defaultBufferDecoder: AudioBufferDecoder = async (url, ctx) => {
  if (typeof globalThis.fetch !== "function") {
    return null;
  }
  try {
    const response = await globalThis.fetch(url);
    if (!response.ok) {
      return null;
    }
    const arrayBuffer = await response.arrayBuffer();
    if (typeof ctx.decodeAudioData !== "function") {
      return null;
    }
    return await ctx.decodeAudioData(arrayBuffer);
  } catch {
    return null;
  }
};

export class SoundBank {
  readonly assets: readonly CompiledAudioAsset[];

  private readonly assetById = new Map<string, CompiledAudioAsset>();
  private readonly assetsByGroup = new Map<string, CompiledAudioAsset[]>();
  private readonly loader: AudioBufferDecoder;
  private readonly reverbIrClipId: string | undefined;
  private readonly enableCompressor: boolean;
  private readonly limiter: CeilingLimiterOptions | undefined;
  private readonly shuffleVariation: boolean;
  private readonly resumeMusic: boolean;
  private readonly defaultPriorityIds: readonly string[] | undefined;

  private masterGainTarget: number;
  private sfxGainTarget: number;
  private ambienceGainTarget: number;
  private musicGainTarget: number;
  private reverbWetTarget: number;
  private masterLowpassTargetHz = 20000;

  private ctx: AudioContext | null = null;
  private masterBus: GainNode | null = null;
  private masterLowpass: BiquadFilterNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private limiterTrim: GainNode | null = null;
  private limiterClip: WaveShaperNode | null = null;
  private sfxBus: GainNode | null = null;
  private ambienceBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private musicDuckGain: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private reverbWetGain: GainNode | null = null;

  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly settledIds = new Set<string>();
  private readonly inFlightLoads = new Map<string, Promise<AudioBuffer | null>>();
  private readonly lastPlayedAt = new Map<string, number>();
  private readonly activeCountByClip = new Map<string, number>();
  private readonly activeSfxVoices = new Set<ActiveSfxVoice>();
  private readonly groupCursors = new Map<string, number>();
  private readonly jitterCursors = new Map<string, number>();
  private readonly shuffleBags = new Map<string, number[]>();
  private readonly lastTakeByGroup = new Map<string, number>();
  private readonly groupLastPlayedAt = new Map<string, number>();
  private readonly activeCountByGroup = new Map<string, number>();
  private readonly musicOffsets = new Map<string, number>();
  private randomState = 0x2f6e2b1;

  private currentMusic: ActiveMusicTrack | null = null;
  private readonly fadingMusic = new Set<ActiveMusicTrack>();
  private readonly activeLoops = new Map<string, ActiveLoopTrack>();

  private suspended = false;
  private disposalGeneration = 0;

  constructor(assets: readonly CompiledAudioAsset[], options: SoundBankOptions = {}) {
    this.assets = assets;
    this.loader = options.loader ?? defaultBufferDecoder;
    this.masterGainTarget = clamp(options.masterGain ?? 1, 0, 2);
    this.sfxGainTarget = clamp(options.sfxGain ?? 1, 0, 2);
    this.ambienceGainTarget = clamp(options.ambienceGain ?? 1, 0, 2);
    this.musicGainTarget = clamp(options.musicGain ?? 0.7, 0, 2);
    this.reverbWetTarget = clamp(options.reverbWet ?? 0.18, 0, 1);
    this.reverbIrClipId = options.reverbIrClipId;
    this.enableCompressor = options.enableCompressor ?? true;
    this.limiter =
      options.limiter === false ? undefined : (options.limiter ?? DEFAULT_CEILING_LIMITER);
    this.shuffleVariation = options.variation !== "cycle";
    this.resumeMusic = options.resumeMusic === true;
    this.defaultPriorityIds = options.priorityIds;

    for (const asset of assets) {
      this.assetById.set(asset.id, asset);
      if (asset.group) {
        let groupList = this.assetsByGroup.get(asset.group);
        if (!groupList) {
          groupList = [];
          this.assetsByGroup.set(asset.group, groupList);
        }
        groupList.push(asset);
      }
    }
  }

  attachContext(ctx: AudioContext): void {
    if (this.ctx === ctx && this.masterBus) {
      return;
    }
    if (this.ctx && this.ctx !== ctx) {
      this.detachContext();
    }

    this.ctx = ctx;
    const now = ctx.currentTime;

    const masterBus = ctx.createGain();
    setParamValue(masterBus.gain, this.suspended ? 0 : this.masterGainTarget, now);

    let masterLowpass: BiquadFilterNode | null = null;
    if (typeof ctx.createBiquadFilter === "function") {
      try {
        masterLowpass = ctx.createBiquadFilter();
        masterLowpass.type = "lowpass";
        setParamValue(masterLowpass.frequency, this.masterLowpassTargetHz, now);
        const qParam = (masterLowpass as { readonly Q?: AudioParam }).Q;
        if (qParam) {
          setParamValue(qParam, 0.707, now);
        }
        masterLowpass.connect(masterBus);
      } catch {
        safeDisconnect(masterLowpass);
        masterLowpass = null;
      }
    }

    const busDestination: AudioNode = masterLowpass ?? masterBus;

    const sfxBus = ctx.createGain();
    setParamValue(sfxBus.gain, this.sfxGainTarget, now);
    sfxBus.connect(busDestination);

    const ambienceBus = ctx.createGain();
    setParamValue(ambienceBus.gain, this.ambienceGainTarget, now);
    ambienceBus.connect(busDestination);

    const musicDuckGain = ctx.createGain();
    setParamValue(musicDuckGain.gain, 1, now);
    musicDuckGain.connect(busDestination);

    const musicBus = ctx.createGain();
    setParamValue(musicBus.gain, this.musicGainTarget, now);
    musicBus.connect(musicDuckGain);

    let reverbSend: GainNode | null = null;
    let convolver: ConvolverNode | null = null;
    let reverbWetGain: GainNode | null = null;
    if (typeof ctx.createConvolver === "function") {
      try {
        reverbSend = ctx.createGain();
        setParamValue(reverbSend.gain, 1, now);
        convolver = ctx.createConvolver();
        reverbWetGain = ctx.createGain();
        setParamValue(reverbWetGain.gain, this.reverbWetTarget, now);

        if (this.reverbIrClipId) {
          const irBuffer = this.buffers.get(this.reverbIrClipId);
          if (irBuffer) {
            convolver.buffer = irBuffer;
          }
        } else {
          const synthIr = synthesizeCompactImpulseResponse(ctx);
          if (synthIr) {
            convolver.buffer = synthIr;
          }
        }

        reverbSend.connect(convolver);
        convolver.connect(reverbWetGain);
        reverbWetGain.connect(busDestination);
      } catch {
        safeDisconnect(reverbSend);
        safeDisconnect(convolver);
        safeDisconnect(reverbWetGain);
        reverbSend = null;
        convolver = null;
        reverbWetGain = null;
      }
    }

    if (!this.connectLimiter(ctx, masterBus, now)) {
      masterBus.connect(ctx.destination);
    }

    this.masterBus = masterBus;
    this.masterLowpass = masterLowpass;
    this.sfxBus = sfxBus;
    this.ambienceBus = ambienceBus;
    this.musicBus = musicBus;
    this.musicDuckGain = musicDuckGain;
    this.reverbSend = reverbSend;
    this.convolver = convolver;
    this.reverbWetGain = reverbWetGain;
  }

  detachContext(): void {
    // Stop and disconnect all active SFX voices
    for (const voice of this.activeSfxVoices) {
      voice.cleaned = true;
      voice.source.onended = null;
      safeStopSource(voice.source);
      for (const node of voice.nodes) {
        safeDisconnect(node);
      }
    }
    this.activeSfxVoices.clear();
    this.activeCountByClip.clear();
    this.activeCountByGroup.clear();

    // Stop active & fading music tracks
    if (this.currentMusic) {
      this.cleanupMusicTrack(this.currentMusic);
      this.currentMusic = null;
    }
    for (const track of this.fadingMusic) {
      this.cleanupMusicTrack(track);
    }
    this.fadingMusic.clear();

    // Stop continuous loops
    for (const loop of this.activeLoops.values()) {
      this.cleanupLoopTrack(loop);
    }
    this.activeLoops.clear();

    // Disconnect all owned bus nodes WITHOUT closing the shared AudioContext
    safeDisconnect(this.reverbSend);
    safeDisconnect(this.convolver);
    safeDisconnect(this.reverbWetGain);
    safeDisconnect(this.sfxBus);
    safeDisconnect(this.ambienceBus);
    safeDisconnect(this.musicBus);
    safeDisconnect(this.musicDuckGain);
    safeDisconnect(this.masterLowpass);
    safeDisconnect(this.masterBus);
    safeDisconnect(this.compressor);
    safeDisconnect(this.limiterTrim);
    safeDisconnect(this.limiterClip);

    this.reverbSend = null;
    this.convolver = null;
    this.reverbWetGain = null;
    this.sfxBus = null;
    this.ambienceBus = null;
    this.musicBus = null;
    this.musicDuckGain = null;
    this.masterLowpass = null;
    this.masterBus = null;
    this.compressor = null;
    this.limiterTrim = null;
    this.limiterClip = null;
    this.ctx = null;

    this.inFlightLoads.clear();
    for (const id of this.settledIds) {
      if (!this.buffers.has(id)) {
        this.settledIds.delete(id);
      }
    }
  }

  /** Inserts the compressor or ceiling limiter before the output. False when none was connected. */
  private connectLimiter(ctx: AudioContext, input: GainNode, now: number): boolean {
    if (!this.enableCompressor || typeof ctx.createDynamicsCompressor !== "function") {
      return false;
    }
    const limiter = this.limiter;
    const thresholdDb = limiter ? (limiter.thresholdDb ?? limiter.ceilingDb - 4) : -6;
    let compressor: DynamicsCompressorNode | null = null;
    let trim: GainNode | null = null;
    let clip: WaveShaperNode | null = null;
    try {
      compressor = ctx.createDynamicsCompressor();
      // Default: a gentle compressor that leaves the first 10 ms of a transient alone.
      setParamValue(compressor.threshold, thresholdDb, now);
      setParamValue(compressor.knee, limiter ? 0 : 12, now);
      setParamValue(compressor.ratio, limiter ? LIMITER_RATIO : 6, now);
      setParamValue(compressor.attack, limiter ? 0 : 0.01, now);
      setParamValue(compressor.release, limiter?.releaseSec ?? 0.15, now);
      let output: AudioNode = compressor;
      clip = typeof ctx.createWaveShaper === "function" ? ctx.createWaveShaper() : null;
      if (clip) {
        trim = ctx.createGain();
        const makeupDb = limiter ? computeCompressorMakeupDb(thresholdDb, LIMITER_RATIO) : 0;
        setParamValue(trim.gain, dbToGain(-makeupDb) / SOFT_CLIP_INPUT_RANGE, now);
        compressor.connect(trim);
        clip.curve = createSoftClipCurve(dbToGain(limiter?.ceilingDb ?? DEFAULT_CEILING_DB));
        trim.connect(clip);
        output = clip;
      }
      output.connect(ctx.destination);
      input.connect(compressor);
    } catch {
      safeDisconnect(compressor);
      safeDisconnect(trim);
      safeDisconnect(clip);
      return false;
    }
    this.compressor = compressor;
    this.limiterTrim = trim;
    this.limiterClip = clip;
    return true;
  }

  async preload(
    ctx: AudioContext,
    optionsOrCallback: PreloadOptions | PreloadProgressCallback = {},
  ): Promise<number> {
    this.attachContext(ctx);
    const options: PreloadOptions =
      typeof optionsOrCallback === "function"
        ? { onClipLoaded: optionsOrCallback }
        : optionsOrCallback;

    const generation = this.disposalGeneration;
    const onlyIdSet = options.onlyIds !== undefined ? new Set(options.onlyIds) : null;
    const targetAssets =
      onlyIdSet !== null ? this.assets.filter((asset) => onlyIdSet.has(asset.id)) : this.assets;
    const total = targetAssets.length;
    if (total === 0) {
      return 0;
    }

    const countBufferedInScope = (): number => {
      if (onlyIdSet === null) {
        return this.buffers.size;
      }
      let buffered = 0;
      for (const asset of targetAssets) {
        if (this.buffers.has(asset.id)) {
          buffered += 1;
        }
      }
      return buffered;
    };

    const countSettledInScope = (): number => {
      if (onlyIdSet === null) {
        return this.settledIds.size;
      }
      let settled = 0;
      for (const asset of targetAssets) {
        if (this.settledIds.has(asset.id)) {
          settled += 1;
        }
      }
      return settled;
    };

    let pending = targetAssets.filter((asset) => !this.buffers.has(asset.id));
    if (pending.length === 0) {
      return countBufferedInScope();
    }

    const effectivePriorityIds = options.priorityIds ?? this.defaultPriorityIds;
    if (effectivePriorityIds && effectivePriorityIds.length > 0) {
      const priorityRank = new Map<string, number>();
      for (let i = 0; i < effectivePriorityIds.length; i += 1) {
        const id = effectivePriorityIds[i];
        if (id !== undefined && !priorityRank.has(id)) {
          priorityRank.set(id, i);
        }
      }
      pending = [...pending].sort((a, b) => {
        const rankA = priorityRank.get(a.id);
        const rankB = priorityRank.get(b.id);
        if (rankA !== undefined && rankB !== undefined) {
          return rankA - rankB;
        }
        if (rankA !== undefined) {
          return -1;
        }
        if (rankB !== undefined) {
          return 1;
        }
        return 0;
      });
    }

    const concurrency = Math.max(1, Math.floor(options.concurrency ?? DEFAULT_CONCURRENCY));
    let cursor = 0;

    const worker = async (): Promise<void> => {
      while (cursor < pending.length) {
        if (generation !== this.disposalGeneration) {
          return;
        }
        const index = cursor;
        cursor += 1;
        const asset = pending[index];
        if (!asset) {
          return;
        }

        let loadPromise = this.inFlightLoads.get(asset.id);
        const isOwner = loadPromise === undefined;
        if (!loadPromise) {
          try {
            loadPromise = Promise.resolve(this.loader(asset.url, ctx));
          } catch {
            loadPromise = Promise.resolve(null);
          }
          this.inFlightLoads.set(asset.id, loadPromise);
        }

        let decoded: AudioBuffer | null;
        try {
          decoded = await loadPromise;
        } catch {
          decoded = null;
        }

        if (isOwner && this.inFlightLoads.get(asset.id) === loadPromise) {
          this.inFlightLoads.delete(asset.id);
          if (generation === this.disposalGeneration) {
            this.settledIds.add(asset.id);
            if (decoded) {
              this.buffers.set(asset.id, decoded);
              if (this.reverbIrClipId === asset.id && this.convolver) {
                this.convolver.buffer = decoded;
              }
            }
          }
        }

        if (generation !== this.disposalGeneration) {
          return;
        }

        if (this.settledIds.has(asset.id)) {
          options.onClipLoaded?.(countSettledInScope(), total, asset.id);
        }
      }
    };

    const workerCount = Math.min(concurrency, pending.length);
    const workers: Promise<void>[] = [];
    for (let i = 0; i < workerCount; i += 1) {
      workers.push(worker());
    }
    await Promise.all(workers);

    return generation === this.disposalGeneration ? countBufferedInScope() : 0;
  }

  /**
   * Releases decoded PCM `AudioBuffer`s for the given clip IDs, stopping any active music, loop,
   * or one-shot voice referencing them so inactive level audio RAM can be reclaimed cleanly.
   */
  evict(ids: readonly string[]): void {
    if (ids.length === 0) {
      return;
    }
    const idSet = new Set(ids);
    const affectedGroups = new Set<string>();

    for (const id of idSet) {
      this.inFlightLoads.delete(id);
      this.buffers.delete(id);
      this.settledIds.delete(id);
      this.lastPlayedAt.delete(id);
      this.jitterCursors.delete(id);
      this.musicOffsets.delete(id);

      const asset = this.assetById.get(id);
      if (asset?.group) {
        affectedGroups.add(asset.group);
      }

      const activeLoop = this.activeLoops.get(id);
      if (activeLoop) {
        this.activeLoops.delete(id);
        this.cleanupLoopTrack(activeLoop);
      }

      if (this.currentMusic?.clipId === id) {
        this.cleanupMusicTrack(this.currentMusic);
        this.currentMusic = null;
      }
    }

    for (const track of this.fadingMusic) {
      if (idSet.has(track.clipId)) {
        this.fadingMusic.delete(track);
        this.cleanupMusicTrack(track);
      }
    }

    for (const voice of this.activeSfxVoices) {
      if (idSet.has(voice.clipId)) {
        voice.cleaned = true;
        this.activeSfxVoices.delete(voice);
        voice.source.onended = null;
        safeStopSource(voice.source);
        for (const node of voice.nodes) {
          safeDisconnect(node);
        }
        const remaining = (this.activeCountByClip.get(voice.clipId) ?? 1) - 1;
        if (remaining <= 0) {
          this.activeCountByClip.delete(voice.clipId);
        } else {
          this.activeCountByClip.set(voice.clipId, remaining);
        }
        const asset = this.assetById.get(voice.clipId);
        if (asset?.group !== undefined) {
          const left = (this.activeCountByGroup.get(asset.group) ?? 1) - 1;
          this.activeCountByGroup.set(asset.group, Math.max(0, left));
        }
      }
    }

    if (this.reverbIrClipId !== undefined && idSet.has(this.reverbIrClipId) && this.convolver) {
      this.convolver.buffer = null;
    }

    for (const group of affectedGroups) {
      this.shuffleBags.delete(group);
    }
  }

  hasBuffer(id: string): boolean {
    return this.buffers.has(id);
  }

  getLoadedCount(): number {
    return this.buffers.size;
  }

  getTotalCount(): number {
    return this.assets.length;
  }

  getPreloadProgress(): number {
    if (this.assets.length === 0) {
      return 1;
    }
    return Math.min(1, this.settledIds.size / this.assets.length);
  }

  isReady(): boolean {
    return this.settledIds.size >= this.assets.length;
  }

  playClip(id: string, options: PlaySfxOptions = {}): boolean {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running" || this.suspended || !this.sfxBus) {
      return false;
    }
    const asset = this.assetById.get(id);
    const buffer = this.buffers.get(id);
    if (!asset || !buffer) {
      return false;
    }

    const now = ctx.currentTime;
    if (options.cooldownSec !== undefined && options.cooldownSec > 0) {
      const lastAt = this.lastPlayedAt.get(id);
      if (lastAt !== undefined && now - lastAt < options.cooldownSec) {
        return false;
      }
    }

    const activeCount = this.activeCountByClip.get(id) ?? 0;
    if (options.maxConcurrent !== undefined && activeCount >= Math.max(1, options.maxConcurrent)) {
      return false;
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    let playbackRate = options.rate ?? 1;
    if (options.rateJitter !== undefined && options.rateJitter > 0 && this.shuffleVariation) {
      playbackRate += (this.nextRandom() * 2 - 1) * options.rateJitter;
    } else if (options.rateJitter !== undefined && options.rateJitter > 0) {
      const jitterIdx = this.jitterCursors.get(id) ?? 0;
      this.jitterCursors.set(id, (jitterIdx + 1) % DETERMINISTIC_JITTER_STEPS.length);
      const offset = DETERMINISTIC_JITTER_STEPS[jitterIdx] ?? 0;
      playbackRate += offset * options.rateJitter;
    }
    setParamValue(source.playbackRate, clamp(playbackRate, 0.25, 4), now);

    const detuneParam = (source as { readonly detune?: AudioParam }).detune;
    if (options.detuneCents !== undefined && detuneParam) {
      setParamValue(detuneParam, clamp(options.detuneCents, -2400, 2400), now);
    }

    const gainNode = ctx.createGain();
    const jitterDb = this.shuffleVariation ? (options.gainJitterDb ?? 0) : 0;
    const levelJitter = jitterDb > 0 ? dbToGain((this.nextRandom() * 2 - 1) * jitterDb) : 1;
    const targetGain = clamp(asset.gain * (options.gain ?? 1) * levelJitter, 0, 4);
    setParamValue(gainNode.gain, targetGain, now);

    const ownedNodes: AudioNode[] = [source, gainNode];
    if (
      options.lowpassHz !== undefined &&
      options.lowpassHz < OPEN_LOWPASS_HZ &&
      typeof ctx.createBiquadFilter === "function"
    ) {
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      setParamValue(filter.frequency, clamp(options.lowpassHz, 80, OPEN_LOWPASS_HZ), now);
      source.connect(filter);
      filter.connect(gainNode);
      ownedNodes.push(filter);
    } else {
      source.connect(gainNode);
    }

    let outputNode: AudioNode = gainNode;
    if (
      options.pan !== undefined &&
      options.pan !== 0 &&
      typeof ctx.createStereoPanner === "function"
    ) {
      const panner = ctx.createStereoPanner();
      setParamValue(panner.pan, clamp(options.pan, -1, 1), now);
      gainNode.connect(panner);
      outputNode = panner;
      ownedNodes.push(panner);
    }

    outputNode.connect(this.sfxBus);

    if (options.sendToReverb !== undefined && options.sendToReverb > 0 && this.reverbSend) {
      const sendGain = ctx.createGain();
      setParamValue(sendGain.gain, clamp(options.sendToReverb, 0, 1), now);
      outputNode.connect(sendGain);
      sendGain.connect(this.reverbSend);
      ownedNodes.push(sendGain);
    }

    if (options.duckMusic !== undefined && options.duckMusic > 0 && this.musicDuckGain) {
      const duckAmount = clamp(options.duckMusic, 0, 0.85);
      const duckLevel = Math.max(0.15, 1 - duckAmount);
      const duckParam = this.musicDuckGain.gain;
      const releaseSec = clamp(buffer.duration * 0.7, 0.18, 0.65);
      rampParamLinear(duckParam, duckLevel, now, 0.03);
      if (typeof duckParam.linearRampToValueAtTime === "function") {
        duckParam.linearRampToValueAtTime(1, now + 0.03 + releaseSec);
      }
    }

    const voice: ActiveSfxVoice = {
      clipId: id,
      source,
      nodes: ownedNodes,
      cleaned: false,
    };
    this.activeSfxVoices.add(voice);
    this.activeCountByClip.set(id, activeCount + 1);
    const group = asset.group;
    if (group !== undefined) {
      this.activeCountByGroup.set(group, (this.activeCountByGroup.get(group) ?? 0) + 1);
      this.groupLastPlayedAt.set(group, now);
    }
    this.lastPlayedAt.set(id, now);

    disconnectOnEnded(source, ownedNodes);
    const originalOnEnded = source.onended;
    source.onended = (ev: Event): void => {
      if (!voice.cleaned) {
        voice.cleaned = true;
        this.activeSfxVoices.delete(voice);
        const remaining = (this.activeCountByClip.get(id) ?? 1) - 1;
        if (remaining <= 0) {
          this.activeCountByClip.delete(id);
        } else {
          this.activeCountByClip.set(id, remaining);
        }
        if (group !== undefined) {
          const left = (this.activeCountByGroup.get(group) ?? 1) - 1;
          this.activeCountByGroup.set(group, Math.max(0, left));
        }
      }
      if (typeof originalOnEnded === "function") {
        originalOnEnded.call(source, ev);
      }
    };

    source.start(now + Math.max(0, options.delaySec ?? 0));
    return true;
  }

  private nextRandom(): number {
    this.randomState = (Math.imul(this.randomState, 1664525) + 1013904223) >>> 0;
    return this.randomState / 0x100000000;
  }

  /** Takes left to play, next one last: every take once per bag, never the same take twice in a row. */
  private fillShuffleBag(group: string, takes: readonly CompiledAudioAsset[]): number[] {
    let bag = this.shuffleBags.get(group);
    if (!bag) {
      bag = [];
      this.shuffleBags.set(group, bag);
    }
    if (bag.length === 0) {
      for (let i = 0; i < takes.length; i += 1) {
        const take = takes[i];
        if (take && this.buffers.has(take.id)) {
          bag.push(i);
        }
      }
      for (let i = bag.length - 1; i > 0; i -= 1) {
        const j = Math.floor(this.nextRandom() * (i + 1));
        const held = bag[i] ?? 0;
        bag[i] = bag[j] ?? 0;
        bag[j] = held;
      }
      // Takes are popped from the end, so the last entry must differ from the previous bag's final.
      const last = bag.length - 1;
      const next = bag[last];
      if (last > 0 && next !== undefined && next === this.lastTakeByGroup.get(group)) {
        bag[last] = bag[0] ?? next;
        bag[0] = next;
      }
    }
    return bag;
  }

  playGroup(group: string, options: PlaySfxOptions = {}): boolean {
    const groupAssets = this.assetsByGroup.get(group);
    if (!groupAssets || groupAssets.length === 0) {
      return false;
    }

    if (
      options.maxGroupConcurrent !== undefined &&
      (this.activeCountByGroup.get(group) ?? 0) >= options.maxGroupConcurrent
    ) {
      return false;
    }
    const lastGroupPlay = this.groupLastPlayedAt.get(group);
    if (
      options.groupCooldownSec !== undefined &&
      lastGroupPlay !== undefined &&
      this.ctx !== null &&
      this.ctx.currentTime - lastGroupPlay < options.groupCooldownSec
    ) {
      return false;
    }

    // Cooldowns and voice caps count per take. A take that refuses is passed over for the next one
    // that may play, so one long or recent take cannot silence its group, and the order only moves on
    // when something was heard.
    if (this.shuffleVariation) {
      const bag = this.fillShuffleBag(group, groupAssets);
      for (let i = bag.length - 1; i >= 0; i -= 1) {
        const take = bag[i] ?? 0;
        const asset = groupAssets[take];
        if (asset && this.playClip(asset.id, options)) {
          bag.splice(i, 1);
          this.lastTakeByGroup.set(group, take);
          return true;
        }
      }
      return false;
    }

    const len = groupAssets.length;
    const start = (this.groupCursors.get(group) ?? 0) % len;
    for (let offset = 0; offset < len; offset += 1) {
      const idx = (start + offset) % len;
      const asset = groupAssets[idx];
      if (asset && this.playClip(asset.id, options)) {
        this.groupCursors.set(group, (idx + 1) % len);
        return true;
      }
    }
    return false;
  }

  setMusicTrack(clipId: string | null, fadeSec = 1.2): boolean {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus) {
      return false;
    }

    const safeFade = Math.max(0, fadeSec);

    if (clipId === null) {
      if (this.currentMusic) {
        this.fadeOutMusicTrack(this.currentMusic, ctx, safeFade);
        this.currentMusic = null;
      }
      return true;
    }

    if (this.currentMusic?.clipId === clipId) {
      return true;
    }

    if (ctx.state !== "running" || this.suspended) {
      return false;
    }

    const asset = this.assetById.get(clipId);
    const buffer = this.buffers.get(clipId);
    if (!asset || !buffer) {
      return false;
    }

    if (this.currentMusic) {
      this.fadeOutMusicTrack(this.currentMusic, ctx, safeFade);
      this.currentMusic = null;
    }

    const now = ctx.currentTime;
    const targetGain = clamp(asset.gain, 0, 4);
    if (this.resumeMusic) {
      for (const fading of this.fadingMusic) {
        if (fading.clipId === clipId) {
          this.fadingMusic.delete(fading);
          if (fading.stopTimer !== null) {
            clearTimeout(fading.stopTimer);
            fading.stopTimer = null;
          }
          rampParamLinear(fading.gainNode.gain, targetGain, now, safeFade);
          this.currentMusic = fading;
          return true;
        }
      }
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const gainNode = ctx.createGain();

    if (safeFade > 0) {
      setParamValue(gainNode.gain, MIN_RAMP_GAIN, now);
      rampParamLinear(gainNode.gain, targetGain, now, safeFade);
    } else {
      setParamValue(gainNode.gain, targetGain, now);
    }

    source.connect(gainNode);
    gainNode.connect(this.musicBus);
    const offsetSec = this.resumeMusic ? (this.musicOffsets.get(clipId) ?? 0) : 0;
    if (offsetSec > 0) {
      source.start(now, offsetSec);
    } else {
      source.start(now);
    }

    this.currentMusic = {
      clipId,
      source,
      gainNode,
      targetGain,
      startedAt: now - offsetSec,
      durationSec: buffer.duration,
      stopTimer: null,
    };
    return true;
  }

  syncLoop(clipId: string, options: SyncLoopOptions): boolean {
    const ctx = this.ctx;
    const existing = this.activeLoops.get(clipId);
    const fadeSec = Math.max(0.01, options.fadeSec ?? 0.08);

    if (!options.active || this.suspended) {
      if (existing) {
        this.fadeOutLoopTrack(existing, ctx, fadeSec);
      }
      return this.buffers.has(clipId);
    }

    const busKind: LoopBusKind = options.bus ?? "sfx";
    const targetBus = busKind === "ambience" ? this.ambienceBus : this.sfxBus;

    if (!ctx || ctx.state !== "running" || !targetBus) {
      return false;
    }

    const asset = this.assetById.get(clipId);
    const buffer = this.buffers.get(clipId);
    if (!asset || !buffer) {
      return false;
    }

    const now = ctx.currentTime;
    let track = existing;

    if (!track) {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      const gainNode = ctx.createGain();
      setParamValue(gainNode.gain, MIN_RAMP_GAIN, now);

      let filterNode: BiquadFilterNode | null = null;
      if (typeof ctx.createBiquadFilter === "function") {
        filterNode = ctx.createBiquadFilter();
        filterNode.type = "lowpass";
        setParamValue(filterNode.frequency, clamp(options.lowpassHz ?? 20000, 80, 20000), now);
        source.connect(filterNode);
        filterNode.connect(gainNode);
      } else {
        source.connect(gainNode);
      }

      gainNode.connect(targetBus);
      source.start(now);

      track = {
        clipId,
        source,
        gainNode,
        filterNode,
        bus: busKind,
        stopTimer: null,
        lastTargetGain: Number.NaN,
        lastPlaybackRate: Number.NaN,
        lastLowpassHz: Number.NaN,
      };
      this.activeLoops.set(clipId, track);
    } else {
      if (track.bus !== busKind) {
        safeDisconnect(track.gainNode);
        track.gainNode.connect(targetBus);
        track.bus = busKind;
      }
      if (track.stopTimer !== null) {
        clearTimeout(track.stopTimer);
        track.stopTimer = null;
        track.lastTargetGain = Number.NaN;
        track.lastPlaybackRate = Number.NaN;
        track.lastLowpassHz = Number.NaN;
      }
    }

    const targetGain = clamp(asset.gain * options.gain, 0, 4);
    if (!(Math.abs(targetGain - track.lastTargetGain) < LOOP_GAIN_EPSILON)) {
      track.lastTargetGain = targetGain;
      rampParamLinear(track.gainNode.gain, targetGain, now, fadeSec);
    }

    if (options.playbackRate !== undefined) {
      const clampedRate = clamp(options.playbackRate, 0.25, 4);
      if (!(Math.abs(clampedRate - track.lastPlaybackRate) < LOOP_RATE_EPSILON)) {
        track.lastPlaybackRate = clampedRate;
        rampParamLinear(track.source.playbackRate, clampedRate, now, fadeSec);
      }
    }

    if (options.lowpassHz !== undefined && track.filterNode) {
      const clampedHz = clamp(options.lowpassHz, 80, 20000);
      if (!(Math.abs(clampedHz - track.lastLowpassHz) < LOOP_LOWPASS_EPSILON)) {
        track.lastLowpassHz = clampedHz;
        rampParamLinear(track.filterNode.frequency, clampedHz, now, fadeSec);
      }
    }

    return true;
  }

  setSuspended(hidden: boolean): void {
    this.suspended = hidden;
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running" || !this.masterBus) {
      return;
    }
    const target = hidden ? 0 : this.masterGainTarget;
    rampParamLinear(this.masterBus.gain, target, ctx.currentTime, 0.04);
  }

  setAmbienceVolume(gain: number): void {
    this.setBusVolumes({ ambience: gain });
  }

  setMasterLowpassHz(hz: number, rampSeconds = 0.16): void {
    const clampedHz = clamp(hz, 120, 20000);
    this.masterLowpassTargetHz = clampedHz;
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running" || !this.masterLowpass) {
      return;
    }
    rampParamLinear(
      this.masterLowpass.frequency,
      clampedHz,
      ctx.currentTime,
      Math.max(0.005, rampSeconds),
    );
  }

  setBusVolumes(volumes: BusVolumeOptions): void {
    if (volumes.master !== undefined) {
      this.masterGainTarget = clamp(volumes.master, 0, 2);
    }
    if (volumes.sfx !== undefined) {
      this.sfxGainTarget = clamp(volumes.sfx, 0, 2);
    }
    if (volumes.ambience !== undefined) {
      this.ambienceGainTarget = clamp(volumes.ambience, 0, 2);
    }
    if (volumes.music !== undefined) {
      this.musicGainTarget = clamp(volumes.music, 0, 2);
    }
    if (volumes.reverbWet !== undefined) {
      this.reverbWetTarget = clamp(volumes.reverbWet, 0, 1);
    }

    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") {
      return;
    }
    const now = ctx.currentTime;
    if (volumes.master !== undefined && this.masterBus && !this.suspended) {
      rampParamLinear(this.masterBus.gain, this.masterGainTarget, now, 0.03);
    }
    if (volumes.sfx !== undefined && this.sfxBus) {
      rampParamLinear(this.sfxBus.gain, this.sfxGainTarget, now, 0.03);
    }
    if (volumes.ambience !== undefined && this.ambienceBus) {
      rampParamLinear(this.ambienceBus.gain, this.ambienceGainTarget, now, 0.03);
    }
    if (volumes.music !== undefined && this.musicBus) {
      rampParamLinear(this.musicBus.gain, this.musicGainTarget, now, 0.03);
    }
    if (volumes.reverbWet !== undefined && this.reverbWetGain) {
      rampParamLinear(this.reverbWetGain.gain, this.reverbWetTarget, now, 0.03);
    }
  }

  dispose(): void {
    this.disposalGeneration += 1;
    this.detachContext();
    this.buffers.clear();
    this.settledIds.clear();
    this.inFlightLoads.clear();
    this.lastPlayedAt.clear();
    this.groupCursors.clear();
    this.jitterCursors.clear();
    this.shuffleBags.clear();
    this.lastTakeByGroup.clear();
    this.musicOffsets.clear();
    this.groupLastPlayedAt.clear();
    this.suspended = false;
    this.masterLowpassTargetHz = 20000;
  }

  private fadeOutMusicTrack(track: ActiveMusicTrack, ctx: AudioContext, fadeSec: number): void {
    if (track.stopTimer !== null) {
      clearTimeout(track.stopTimer);
      track.stopTimer = null;
    }
    if (this.resumeMusic && track.durationSec > 0) {
      const playedSec = Math.max(0, ctx.currentTime - track.startedAt);
      this.musicOffsets.set(track.clipId, playedSec % track.durationSec);
    }
    if (ctx.state !== "running" || fadeSec <= 0) {
      this.cleanupMusicTrack(track);
      return;
    }
    const now = ctx.currentTime;
    rampParamLinear(track.gainNode.gain, MIN_RAMP_GAIN, now, fadeSec);
    this.fadingMusic.add(track);
    track.stopTimer = setTimeout(
      () => {
        track.stopTimer = null;
        this.fadingMusic.delete(track);
        this.cleanupMusicTrack(track);
      },
      Math.ceil((fadeSec + 0.05) * 1000),
    );
  }

  private cleanupMusicTrack(track: ActiveMusicTrack): void {
    if (track.stopTimer !== null) {
      clearTimeout(track.stopTimer);
      track.stopTimer = null;
    }
    track.source.onended = null;
    safeStopSource(track.source);
    safeDisconnect(track.source);
    safeDisconnect(track.gainNode);
  }

  private fadeOutLoopTrack(
    track: ActiveLoopTrack,
    ctx: AudioContext | null,
    fadeSec: number,
  ): void {
    if (!ctx || ctx.state !== "running") {
      this.activeLoops.delete(track.clipId);
      this.cleanupLoopTrack(track);
      return;
    }
    if (track.stopTimer !== null) {
      return;
    }
    const now = ctx.currentTime;
    track.lastTargetGain = MIN_RAMP_GAIN;
    rampParamLinear(track.gainNode.gain, MIN_RAMP_GAIN, now, fadeSec);
    track.stopTimer = setTimeout(
      () => {
        track.stopTimer = null;
        if (this.activeLoops.get(track.clipId) === track) {
          this.activeLoops.delete(track.clipId);
        }
        this.cleanupLoopTrack(track);
      },
      Math.ceil((fadeSec + 0.04) * 1000),
    );
  }

  private cleanupLoopTrack(track: ActiveLoopTrack): void {
    if (track.stopTimer !== null) {
      clearTimeout(track.stopTimer);
      track.stopTimer = null;
    }
    track.source.onended = null;
    safeStopSource(track.source);
    safeDisconnect(track.source);
    safeDisconnect(track.filterNode);
    safeDisconnect(track.gainNode);
  }
}
