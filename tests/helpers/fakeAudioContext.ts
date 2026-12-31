import { vi } from "vitest";

/** Records every call. Scheduling a value applies it to `value` immediately. */
interface FakeAudioParam {
  value: number;
  readonly setValueAtTime: ReturnType<typeof vi.fn>;
  readonly linearRampToValueAtTime: ReturnType<typeof vi.fn>;
  readonly exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  readonly setTargetAtTime: ReturnType<typeof vi.fn>;
  readonly cancelScheduledValues: ReturnType<typeof vi.fn>;
}

interface FakeAudioNode {
  readonly connect: ReturnType<typeof vi.fn>;
  readonly disconnect: ReturnType<typeof vi.fn>;
}

interface FakeSourceNode extends FakeAudioNode {
  readonly start: ReturnType<typeof vi.fn>;
  readonly stop: ReturnType<typeof vi.fn>;
  onended: (() => void) | null;
}

interface FakeGain extends FakeAudioNode {
  readonly gain: FakeAudioParam;
}

interface FakeOscillator extends FakeSourceNode {
  type: OscillatorType;
  readonly frequency: FakeAudioParam;
  readonly detune: FakeAudioParam;
}

interface FakeBufferSource extends FakeSourceNode {
  buffer: AudioBuffer | null;
  loop: boolean;
  loopStart: number;
  loopEnd: number;
  readonly playbackRate: FakeAudioParam;
  readonly detune: FakeAudioParam;
}

interface FakeBiquadFilter extends FakeAudioNode {
  type: BiquadFilterType;
  readonly frequency: FakeAudioParam;
  readonly Q: FakeAudioParam;
  readonly gain: FakeAudioParam;
}

interface FakePanner extends FakeAudioNode {
  readonly pan: FakeAudioParam;
}

interface FakeCompressor extends FakeAudioNode {
  readonly threshold: FakeAudioParam;
  readonly knee: FakeAudioParam;
  readonly ratio: FakeAudioParam;
  readonly attack: FakeAudioParam;
  readonly release: FakeAudioParam;
}

interface FakeConvolver extends FakeAudioNode {
  buffer: AudioBuffer | null;
}

interface FakeWaveShaper extends FakeAudioNode {
  curve: Float32Array | null;
  oversample: OverSampleType;
}

interface FakeAudioContextOptions {
  readonly currentTime?: number;
  readonly sampleRate?: number;
  /** Leave false to test how a game copes with a context that stays suspended. */
  readonly resumeStarts?: boolean;
}

function createParam(initial: number): FakeAudioParam {
  const apply = (value: number): void => {
    param.value = value;
  };
  const param: FakeAudioParam = {
    value: initial,
    setValueAtTime: vi.fn(apply),
    linearRampToValueAtTime: vi.fn(apply),
    exponentialRampToValueAtTime: vi.fn(apply),
    setTargetAtTime: vi.fn(apply),
    cancelScheduledValues: vi.fn(),
  };
  return param;
}

function createNode(): FakeAudioNode {
  return { connect: vi.fn(), disconnect: vi.fn() };
}

function createSource(): FakeSourceNode {
  return { ...createNode(), start: vi.fn(), stop: vi.fn(), onended: null };
}

function recordInto<T>(list: T[], node: T): T {
  list.push(node);
  return node;
}

/** Web Audio stand-in that records every node a game creates. */
export function createFakeAudioContext(
  state: AudioContextState = "running",
  options: FakeAudioContextOptions = {},
) {
  const sampleRate = options.sampleRate ?? 44100;
  const oscillators: FakeOscillator[] = [];
  const gains: FakeGain[] = [];
  const bufferSources: FakeBufferSource[] = [];
  const filters: FakeBiquadFilter[] = [];
  const panners: FakePanner[] = [];
  const compressors: FakeCompressor[] = [];
  const convolvers: FakeConvolver[] = [];
  const shapers: FakeWaveShaper[] = [];
  const close = vi.fn(() => Promise.resolve());
  const resume = vi.fn(() => {
    if (options.resumeStarts === true) {
      raw.state = "running";
    }
    return Promise.resolve();
  });

  const createBuffer = (channels: number, length: number, rate = sampleRate) => {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return {
      numberOfChannels: channels,
      length,
      sampleRate: rate,
      duration: length / rate,
      getChannelData: (channel: number) => data[channel] ?? new Float32Array(length),
    };
  };

  const raw = {
    state,
    currentTime: options.currentTime ?? 2,
    sampleRate,
    destination: createNode(),
    close,
    resume,
    createBuffer,
    createGain: () => recordInto(gains, { ...createNode(), gain: createParam(1) }),
    createOscillator: () =>
      recordInto<FakeOscillator>(oscillators, {
        ...createSource(),
        type: "sine",
        frequency: createParam(440),
        detune: createParam(0),
      }),
    createBufferSource: () =>
      recordInto<FakeBufferSource>(bufferSources, {
        ...createSource(),
        buffer: null,
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        playbackRate: createParam(1),
        detune: createParam(0),
      }),
    createBiquadFilter: () =>
      recordInto<FakeBiquadFilter>(filters, {
        ...createNode(),
        type: "lowpass",
        frequency: createParam(350),
        Q: createParam(1),
        gain: createParam(0),
      }),
    createStereoPanner: () => recordInto(panners, { ...createNode(), pan: createParam(0) }),
    createDynamicsCompressor: () =>
      recordInto(compressors, {
        ...createNode(),
        threshold: createParam(-24),
        knee: createParam(30),
        ratio: createParam(12),
        attack: createParam(0.003),
        release: createParam(0.25),
      }),
    createConvolver: () => recordInto<FakeConvolver>(convolvers, { ...createNode(), buffer: null }),
    createWaveShaper: () =>
      recordInto<FakeWaveShaper>(shapers, { ...createNode(), curve: null, oversample: "none" }),
  };

  return {
    ctx: raw as unknown as AudioContext,
    oscillators,
    gains,
    bufferSources,
    filters,
    panners,
    compressors,
    convolvers,
    shapers,
    close,
    resume,
    setState(next: AudioContextState): void {
      raw.state = next;
    },
    setTime(seconds: number): void {
      raw.currentTime = seconds;
    },
  };
}
