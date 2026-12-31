import { describe, expect, it, vi } from "vitest";
import {
  computeCompressorMakeupDb,
  softClipSample,
  SoundBank,
  type AudioBufferDecoder,
  type AudioClipKind,
  type BusVolumeOptions,
  type CompiledAudioAsset,
  type LoopBusKind,
  type PlaySfxOptions,
  type PreloadOptions,
  type SoundBankOptions,
  type SyncLoopOptions,
} from "../src/shared/soundAssets.ts";

interface MockAudioParam {
  value: number;
  setValueAtTime: ReturnType<typeof vi.fn>;
  linearRampToValueAtTime: ReturnType<typeof vi.fn>;
  cancelScheduledValues: ReturnType<typeof vi.fn>;
}

interface MockBufferSource {
  buffer: AudioBuffer | null;
  loop: boolean;
  playbackRate: MockAudioParam;
  detune: MockAudioParam;
  onended: ((ev: Event) => void) | null;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

interface MockGainNode {
  gain: MockAudioParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface MockBiquadFilterNode {
  type: BiquadFilterType;
  frequency: MockAudioParam;
  Q: MockAudioParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface MockConvolverNode {
  buffer: AudioBuffer | null;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

function makeParam(initial = 1): MockAudioParam {
  const param: MockAudioParam = {
    value: initial,
    setValueAtTime: vi.fn((val: number) => {
      param.value = val;
    }),
    linearRampToValueAtTime: vi.fn((val: number) => {
      param.value = val;
    }),
    cancelScheduledValues: vi.fn(),
  };
  return param;
}

function makeFakeBuffer(duration = 0.5): AudioBuffer {
  return {
    duration,
    length: Math.round(duration * 44100),
    sampleRate: 44100,
    numberOfChannels: 2,
    getChannelData: () => new Float32Array(Math.max(1, Math.round(duration * 44100))),
    copyFromChannel: vi.fn(),
    copyToChannel: vi.fn(),
  };
}

interface MockWebAudioHarness {
  readonly ctx: AudioContext;
  readonly sources: MockBufferSource[];
  readonly gains: MockGainNode[];
  readonly filters: MockBiquadFilterNode[];
  readonly panners: {
    pan: MockAudioParam;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }[];
  readonly convolvers: MockConvolverNode[];
  readonly compressors: {
    threshold: MockAudioParam;
    knee: MockAudioParam;
    ratio: MockAudioParam;
    attack: MockAudioParam;
    release: MockAudioParam;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }[];
  readonly shapers: { curve: Float32Array | null; connect: ReturnType<typeof vi.fn> }[];
  readonly closeSpy: ReturnType<typeof vi.fn>;
  setState(next: AudioContextState): void;
  setTime(sec: number): void;
}

function createMockWebAudioContext(options?: {
  readonly minimalHeadless?: boolean;
  readonly initialState?: AudioContextState;
}): MockWebAudioHarness {
  let state: AudioContextState = options?.initialState ?? "running";
  let currentTime = 1.0;

  const sources: MockBufferSource[] = [];
  const gains: MockGainNode[] = [];
  const filters: MockBiquadFilterNode[] = [];
  const panners: {
    pan: MockAudioParam;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }[] = [];
  const convolvers: MockConvolverNode[] = [];
  const compressors: MockWebAudioHarness["compressors"] = [];
  const shapers: MockWebAudioHarness["shapers"] = [];
  const closeSpy = vi.fn(() => Promise.resolve());

  const base: Record<string, unknown> = {
    get state() {
      return state;
    },
    get currentTime() {
      return currentTime;
    },
    sampleRate: 44100,
    destination: { connect: vi.fn(), disconnect: vi.fn() },
    close: closeSpy,
    decodeAudioData: vi.fn(() => Promise.resolve(makeFakeBuffer(0.4))),
    createGain: vi.fn(() => {
      const node: MockGainNode = {
        gain: makeParam(1),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      gains.push(node);
      return node as unknown as GainNode;
    }),
    createBufferSource: vi.fn(() => {
      const src: MockBufferSource = {
        buffer: null,
        loop: false,
        playbackRate: makeParam(1),
        detune: makeParam(0),
        onended: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      sources.push(src);
      return src as unknown as AudioBufferSourceNode;
    }),
  };

  if (!options?.minimalHeadless) {
    base["createDynamicsCompressor"] = vi.fn(() => {
      const comp = {
        threshold: makeParam(-24),
        knee: makeParam(30),
        ratio: makeParam(12),
        attack: makeParam(0.003),
        release: makeParam(0.25),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      compressors.push(comp);
      return comp;
    });
    base["createWaveShaper"] = vi.fn(() => {
      const shaper = { curve: null, connect: vi.fn(), disconnect: vi.fn() };
      shapers.push(shaper);
      return shaper;
    });
    base["createConvolver"] = vi.fn(() => {
      const conv: MockConvolverNode = {
        buffer: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      convolvers.push(conv);
      return conv as unknown as ConvolverNode;
    });
    base["createStereoPanner"] = vi.fn(() => {
      const panner = {
        pan: makeParam(0),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      panners.push(panner);
      return panner as unknown as StereoPannerNode;
    });
    base["createBiquadFilter"] = vi.fn(() => {
      const filter: MockBiquadFilterNode = {
        type: "lowpass",
        frequency: makeParam(20000),
        Q: makeParam(1),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      filters.push(filter);
      return filter as unknown as BiquadFilterNode;
    });
    base["createBuffer"] = vi.fn((channels: number, length: number, sampleRate: number) => {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData: (ch: number) => data[ch] ?? new Float32Array(length),
      } as unknown as AudioBuffer;
    });
  }

  return {
    ctx: base as unknown as AudioContext,
    sources,
    gains,
    filters,
    panners,
    convolvers,
    compressors,
    shapers,
    closeSpy,
    setState(next: AudioContextState) {
      state = next;
    },
    setTime(sec: number) {
      currentTime = sec;
    },
  };
}

function makeAsset(
  id: string,
  kind: AudioClipKind,
  extra?: Partial<CompiledAudioAsset>,
): CompiledAudioAsset {
  return {
    id,
    url: `/audio/${id}.mp3`,
    kind,
    durationSec: 0.6,
    sampleRate: 44100,
    channels: kind === "sfx" ? 1 : 2,
    bytes: 12000,
    loop: kind === "loop" || kind === "music" || kind === "ambience",
    gain: 1,
    ...extra,
  };
}

describe("SoundBank", () => {
  it("preloads clips in parallel batches idempotently and ignores failed fetches", async () => {
    const assets: readonly CompiledAudioAsset[] = [
      makeAsset("shot-1", "sfx", { group: "shot" }),
      makeAsset("shot-2", "sfx", { group: "shot" }),
      makeAsset("bad-clip", "sfx"),
      makeAsset("room-ir", "ir"),
    ];

    const loaderSpy = vi.fn<AudioBufferDecoder>((url) => {
      if (url.includes("bad-clip")) {
        return Promise.resolve(null);
      }
      return Promise.resolve(makeFakeBuffer(0.5));
    });

    const loadedEvents: string[] = [];
    const options: SoundBankOptions = {
      loader: loaderSpy,
      reverbIrClipId: "room-ir",
    };
    const bank = new SoundBank(assets, options);
    const harness = createMockWebAudioContext();

    expect(bank.getTotalCount()).toBe(4);
    expect(bank.getLoadedCount()).toBe(0);
    expect(bank.isReady()).toBe(false);

    const count = await bank.preload(harness.ctx, {
      concurrency: 2,
      onClipLoaded: (loaded, total, id) => {
        loadedEvents.push(`${String(loaded)}/${String(total)}:${id}`);
      },
    });

    expect(count).toBe(3);
    expect(bank.getLoadedCount()).toBe(3);
    expect(bank.hasBuffer("shot-1")).toBe(true);
    expect(bank.hasBuffer("bad-clip")).toBe(false);
    // All 4 clips settled (3 decoded + 1 failed decode), so readiness never hangs below 100%
    expect(bank.isReady()).toBe(true);
    expect(bank.getPreloadProgress()).toBe(1);
    expect(loadedEvents).toHaveLength(4);
    expect(loadedEvents.some((e) => e.endsWith(":bad-clip"))).toBe(true);
    expect(harness.convolvers[0]?.buffer).not.toBeNull();

    // Calling preload again does not re-fetch already cached buffers (retries unbuffered failed clip)
    loaderSpy.mockClear();
    await bank.preload(harness.ctx);
    expect(loaderSpy).toHaveBeenCalledTimes(1);
    expect(loaderSpy).toHaveBeenCalledWith("/audio/bad-clip.mp3", harness.ctx);

    bank.dispose();
    expect(bank.isReady()).toBe(false);
    expect(bank.getPreloadProgress()).toBe(0);
    expect(harness.closeSpy).not.toHaveBeenCalled();
  });

  it("discards in-flight decodes when disposed mid-preload", async () => {
    const holder: { resolve: ((buf: AudioBuffer | null) => void) | null } = { resolve: null };
    const bank = new SoundBank([makeAsset("slow", "sfx")], {
      loader: () =>
        new Promise<AudioBuffer | null>((resolve) => {
          holder.resolve = resolve;
        }),
    });
    const harness = createMockWebAudioContext();
    const preloadPromise = bank.preload(harness.ctx);
    bank.dispose();
    holder.resolve?.(makeFakeBuffer(0.3));
    const loaded = await preloadPromise;
    expect(loaded).toBe(0);
    expect(bank.hasBuffer("slow")).toBe(false);
  });

  it("plays SFX with cooldowns, voice limits, pitch jitter, pan, reverb send, and music ducking", async () => {
    const assets: readonly CompiledAudioAsset[] = [
      makeAsset("bang", "sfx", { gain: 0.9 }),
      makeAsset("step-1", "sfx", { group: "steps" }),
      makeAsset("step-2", "sfx", { group: "steps" }),
    ];

    const bank = new SoundBank(assets, {
      variation: "cycle",
      loader: () => Promise.resolve(makeFakeBuffer(0.6)),
    });
    const harness = createMockWebAudioContext();
    await bank.preload(harness.ctx);

    // Synthesized default impulse response was assigned to the convolver
    expect(harness.convolvers[0]?.buffer).not.toBeNull();

    const sfxOpts: PlaySfxOptions = {
      gain: 0.8,
      rate: 1.0,
      rateJitter: 0.1,
      detuneCents: 15,
      pan: -0.6,
      sendToReverb: 0.35,
      duckMusic: 0.4,
      cooldownSec: 0.1,
      maxConcurrent: 2,
    };

    expect(bank.playClip("bang", sfxOpts)).toBe(true);
    expect(harness.sources).toHaveLength(1);
    expect(harness.panners).toHaveLength(1);
    expect(harness.panners[0]?.pan.value).toBeCloseTo(-0.6);

    // Cooldown blocks immediate replay
    harness.setTime(1.05);
    expect(bank.playClip("bang", sfxOpts)).toBe(false);

    // After cooldown expires, second voice plays with shifted deterministic rateJitter
    harness.setTime(1.15);
    expect(bank.playClip("bang", sfxOpts)).toBe(true);
    expect(harness.sources[1]?.playbackRate.value).toBeCloseTo(1.055, 3);

    // Third concurrent voice is blocked by maxConcurrent: 2
    harness.setTime(1.3);
    expect(bank.playClip("bang", sfxOpts)).toBe(false);

    // Ending first voice releases voice slot & disconnects transient nodes
    const firstSource = harness.sources[0];
    firstSource?.onended?.(new Event("ended"));
    expect(firstSource?.disconnect).toHaveBeenCalled();

    // Now a new voice is allowed again
    expect(bank.playClip("bang", sfxOpts)).toBe(true);

    // Round-robin group playback cycles deterministically across step-1 and step-2
    expect(bank.playGroup("steps")).toBe(true);
    expect(bank.playGroup("steps")).toBe(true);
    expect(bank.playGroup("nonexistent")).toBe(false);

    // Suspended AudioContext gates playback cleanly
    harness.setState("suspended");
    expect(bank.playClip("bang")).toBe(false);

    bank.dispose();
    expect(harness.closeSpy).not.toHaveBeenCalled();
  });

  it("crossfades looping music tracks, respects visibility suspend, and cleans up timers on dispose", async () => {
    vi.useFakeTimers();
    try {
      const bank = new SoundBank(
        [
          makeAsset("theme-a", "music", { gain: 0.8 }),
          makeAsset("theme-b", "music", { gain: 0.7 }),
        ],
        { loader: () => Promise.resolve(makeFakeBuffer(2.0)) },
      );
      const harness = createMockWebAudioContext();
      await bank.preload(harness.ctx);

      expect(bank.setMusicTrack("theme-a", 0.5)).toBe(true);
      expect(harness.sources).toHaveLength(1);
      expect(harness.sources[0]?.loop).toBe(true);

      // Idempotent when requesting the same track again
      expect(bank.setMusicTrack("theme-a", 0.5)).toBe(true);
      expect(harness.sources).toHaveLength(1);

      // Crossfade to theme-b
      expect(bank.setMusicTrack("theme-b", 0.4)).toBe(true);
      expect(harness.sources).toHaveLength(2);
      const outgoing = harness.sources[0];
      expect(outgoing?.stop).not.toHaveBeenCalled();

      // Outgoing track stops & disconnects after fade completion
      vi.advanceTimersByTime(500);
      expect(outgoing?.stop).toHaveBeenCalledOnce();
      expect(outgoing?.disconnect).toHaveBeenCalledOnce();

      // Visibility suspend mutes master bus and blocks starting new clips
      bank.setSuspended(true);
      expect(bank.playClip("theme-a")).toBe(false);
      bank.setSuspended(false);

      // Smooth bus volume adjustments
      bank.setBusVolumes({ master: 0.9, sfx: 0.85, music: 0.6, reverbWet: 0.25 });

      // Fade out to null
      expect(bank.setMusicTrack(null, 0.2)).toBe(true);
      const incoming = harness.sources[1];
      vi.advanceTimersByTime(300);
      expect(incoming?.stop).toHaveBeenCalledOnce();

      bank.dispose();
      bank.dispose(); // idempotent
      expect(harness.closeSpy).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("syncs continuous pitch/filter loops and falls back cleanly on minimal headless contexts", async () => {
    vi.useFakeTimers();
    try {
      const bank = new SoundBank([makeAsset("engine", "loop", { gain: 0.8 })], {
        loader: () => Promise.resolve(makeFakeBuffer(1.5)),
      });
      const harness = createMockWebAudioContext();
      await bank.preload(harness.ctx);

      const startOpts: SyncLoopOptions = {
        active: true,
        gain: 0.5,
        playbackRate: 1.3,
        lowpassHz: 2400,
        fadeSec: 0.06,
      };
      expect(bank.syncLoop("engine", startOpts)).toBe(true);
      expect(harness.sources).toHaveLength(1);
      // filters[0] is masterLowpass, filters[1] is the per-loop lowpass filter
      expect(harness.filters).toHaveLength(2);
      expect(harness.sources[0]?.playbackRate.linearRampToValueAtTime).toHaveBeenCalled();
      expect(harness.filters[1]?.frequency.linearRampToValueAtTime).toHaveBeenCalled();

      // Deactivating fades out and stops after timer
      expect(bank.syncLoop("engine", { active: false, gain: 0, fadeSec: 0.05 })).toBe(true);
      vi.advanceTimersByTime(120);
      expect(harness.sources[0]?.stop).toHaveBeenCalledOnce();

      // Minimal headless AudioContext (no convolver/compressor/panner/biquad/createBuffer)
      const minimal = createMockWebAudioContext({ minimalHeadless: true });
      bank.attachContext(minimal.ctx);
      expect(bank.syncLoop("engine", { active: true, gain: 0.7, playbackRate: 1.1 })).toBe(true);
      expect(minimal.sources).toHaveLength(1);
      expect(minimal.filters).toHaveLength(0);

      bank.detachContext();
      expect(minimal.sources[0]?.stop).toHaveBeenCalledOnce();
      expect(minimal.closeSpy).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("uses default fetch + decodeAudioData loader when no custom loader is provided", async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve({
        ok: true,
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(16)),
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const bank = new SoundBank([makeAsset("ui-pop", "sfx")]);
      const harness = createMockWebAudioContext();
      const loaded = await bank.preload(harness.ctx);
      expect(loaded).toBe(1);
      expect(fetchMock).toHaveBeenCalledWith("/audio/ui-pop.mp3");
      expect(bank.isReady()).toBe(true);
      bank.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("stops and cleans up a fading loop even when syncLoop(active: false) is called every frame (no livelock)", async () => {
    vi.useFakeTimers();
    try {
      const bank = new SoundBank([makeAsset("engine", "loop", { gain: 0.8 })], {
        loader: () => Promise.resolve(makeFakeBuffer(1.5)),
      });
      const harness = createMockWebAudioContext();
      await bank.preload(harness.ctx);

      expect(
        bank.syncLoop("engine", { active: true, gain: 0.6, playbackRate: 1.0, fadeSec: 0.1 }),
      ).toBe(true);
      expect(harness.sources).toHaveLength(1);
      const firstSource = harness.sources[0];
      const loopGain = harness.gains[harness.gains.length - 1];
      loopGain?.gain.linearRampToValueAtTime.mockClear();

      // Call syncLoop(active: false) every 16ms across 20 ticks (320ms total > 140ms stop delay)
      for (let tick = 0; tick < 20; tick += 1) {
        expect(bank.syncLoop("engine", { active: false, gain: 0, fadeSec: 0.1 })).toBe(true);
        vi.advanceTimersByTime(16);
      }

      // Fade-out ramp was scheduled exactly once and the source actually stopped & disconnected
      expect(loopGain?.gain.linearRampToValueAtTime).toHaveBeenCalledTimes(1);
      expect(firstSource?.stop).toHaveBeenCalledTimes(1);
      expect(firstSource?.disconnect).toHaveBeenCalledTimes(1);

      // Re-activating after stop creates a fresh source cleanly
      expect(
        bank.syncLoop("engine", { active: true, gain: 0.5, playbackRate: 1.0, fadeSec: 0.08 }),
      ).toBe(true);
      expect(harness.sources).toHaveLength(2);

      // Reviving a loop mid-fade cancels its stop timer and re-ramps gain back up
      const secondSource = harness.sources[1];
      const secondGain = harness.gains[harness.gains.length - 1];
      expect(bank.syncLoop("engine", { active: false, gain: 0, fadeSec: 0.1 })).toBe(true);
      vi.advanceTimersByTime(40);
      secondGain?.gain.linearRampToValueAtTime.mockClear();
      expect(
        bank.syncLoop("engine", { active: true, gain: 0.5, playbackRate: 1.0, fadeSec: 0.08 }),
      ).toBe(true);
      expect(secondGain?.gain.linearRampToValueAtTime).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(300);
      expect(secondSource?.stop).not.toHaveBeenCalled();

      // Stopping while context is suspended cleans up immediately even if a fade timer was pending
      expect(bank.syncLoop("engine", { active: false, gain: 0, fadeSec: 0.1 })).toBe(true);
      harness.setState("suspended");
      expect(bank.syncLoop("engine", { active: false, gain: 0, fadeSec: 0.1 })).toBe(true);
      expect(secondSource?.stop).toHaveBeenCalledTimes(1);

      bank.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("skips redundant AudioParam ramps in syncLoop() for sub-epsilon steady-state updates", async () => {
    const bank = new SoundBank([makeAsset("engine", "loop", { gain: 1.0 })], {
      loader: () => Promise.resolve(makeFakeBuffer(1.5)),
    });
    const harness = createMockWebAudioContext();
    await bank.preload(harness.ctx);

    expect(
      bank.syncLoop("engine", {
        active: true,
        gain: 0.5,
        playbackRate: 1.0,
        lowpassHz: 1200,
        fadeSec: 0.08,
      }),
    ).toBe(true);

    const source = harness.sources[0];
    // filters[0] is masterLowpass; filters[1] is the per-loop filter
    const filter = harness.filters[1];
    const loopGain = harness.gains[harness.gains.length - 1];
    expect(loopGain?.gain.linearRampToValueAtTime).toHaveBeenCalledTimes(1);
    expect(source?.playbackRate.linearRampToValueAtTime).toHaveBeenCalledTimes(1);
    expect(filter?.frequency.linearRampToValueAtTime).toHaveBeenCalledTimes(1);

    loopGain?.gain.linearRampToValueAtTime.mockClear();
    source?.playbackRate.linearRampToValueAtTime.mockClear();
    filter?.frequency.linearRampToValueAtTime.mockClear();

    // Sub-epsilon deltas emit ZERO redundant automation ramps
    for (let i = 0; i < 10; i += 1) {
      expect(
        bank.syncLoop("engine", {
          active: true,
          gain: 0.5 + (i % 2 === 0 ? 0.001 : -0.001),
          playbackRate: 1.0 + (i % 2 === 0 ? 0.001 : -0.001),
          lowpassHz: 1200 + (i % 2 === 0 ? 1 : -1),
          fadeSec: 0.08,
        }),
      ).toBe(true);
    }
    expect(loopGain?.gain.linearRampToValueAtTime).not.toHaveBeenCalled();
    expect(source?.playbackRate.linearRampToValueAtTime).not.toHaveBeenCalled();
    expect(filter?.frequency.linearRampToValueAtTime).not.toHaveBeenCalled();

    // Real deltas beyond epsilon trigger ramps cleanly
    expect(
      bank.syncLoop("engine", {
        active: true,
        gain: 0.55,
        playbackRate: 1.08,
        lowpassHz: 1260,
        fadeSec: 0.08,
      }),
    ).toBe(true);
    expect(loopGain?.gain.linearRampToValueAtTime).toHaveBeenCalledTimes(1);
    expect(source?.playbackRate.linearRampToValueAtTime).toHaveBeenCalledTimes(1);
    expect(filter?.frequency.linearRampToValueAtTime).toHaveBeenCalledTimes(1);

    bank.dispose();
  });

  it("round-robins playGroup() across loaded clips while skipping unloaded entries with zero errors", async () => {
    const buffers = new Map<string, AudioBuffer>([
      ["/audio/step-1.mp3", makeFakeBuffer(0.3)],
      ["/audio/step-3.mp3", makeFakeBuffer(0.5)],
    ]);
    const assets: readonly CompiledAudioAsset[] = [
      makeAsset("step-1", "sfx", { group: "steps" }),
      makeAsset("step-2", "sfx", { group: "steps" }),
      makeAsset("step-3", "sfx", { group: "steps" }),
      makeAsset("empty-1", "sfx", { group: "unloaded-group" }),
    ];

    const bank = new SoundBank(assets, {
      variation: "cycle",
      loader: (url) => Promise.resolve(buffers.get(url) ?? null),
    });
    const harness = createMockWebAudioContext();
    await bank.preload(harness.ctx);

    expect(bank.playGroup("unloaded-group")).toBe(false);
    expect(bank.playGroup("steps")).toBe(true);
    expect(bank.playGroup("steps")).toBe(true);
    expect(bank.playGroup("steps")).toBe(true);

    expect(harness.sources).toHaveLength(3);
    expect(harness.sources[0]?.buffer).toBe(buffers.get("/audio/step-1.mp3"));
    expect(harness.sources[1]?.buffer).toBe(buffers.get("/audio/step-3.mp3"));
    expect(harness.sources[2]?.buffer).toBe(buffers.get("/audio/step-1.mp3"));

    bank.dispose();
  });

  it("synthesizes a smooth spike-free velvet-noise reverb IR without metallic Dirac impulses", async () => {
    const bank = new SoundBank([makeAsset("hit", "sfx")], {
      loader: () => Promise.resolve(makeFakeBuffer(0.3)),
    });
    const harness = createMockWebAudioContext();
    await bank.preload(harness.ctx);

    const irBuffer = harness.convolvers[0]?.buffer;
    expect(irBuffer).not.toBeNull();
    if (!irBuffer) return;

    expect(irBuffer.numberOfChannels).toBe(2);
    expect(irBuffer.duration).toBeCloseTo(0.55, 2);

    const ch0 = irBuffer.getChannelData(0);
    const ch1 = irBuffer.getChannelData(1);

    let maxAbs0 = 0;
    let maxAbs1 = 0;
    let sumSq0 = 0;
    let diffSum = 0;
    for (let i = 0; i < ch0.length; i += 1) {
      const s0 = ch0[i] ?? 0;
      const s1 = ch1[i] ?? 0;
      maxAbs0 = Math.max(maxAbs0, Math.abs(s0));
      maxAbs1 = Math.max(maxAbs1, Math.abs(s1));
      sumSq0 += s0 * s0;
      diffSum += Math.abs(s0 - s1);
    }

    // Zero metallic 0.35 Dirac spike anywhere; smooth velvet-noise peak strictly < 0.25
    expect(maxAbs0).toBeLessThan(0.25);
    expect(maxAbs1).toBeLessThan(0.25);
    // Non-zero diffuse stereo tail with soft onset
    expect(Math.sqrt(sumSq0 / ch0.length)).toBeGreaterThan(0.001);
    expect(diffSum).toBeGreaterThan(0);
    expect(Math.abs(ch0[0] ?? 0)).toBeLessThan(0.01);

    // Explicitly verify the old 14ms / 19ms Dirac spike samples are smooth
    const oldSpikeL = Math.floor(irBuffer.sampleRate * 0.014);
    const oldSpikeR = Math.floor(irBuffer.sampleRate * 0.019);
    expect(Math.abs(ch0[oldSpikeL] ?? 0)).toBeLessThan(0.15);
    expect(Math.abs(ch1[oldSpikeR] ?? 0)).toBeLessThan(0.15);

    bank.dispose();
  });

  it("routes ambience loops to dedicated ambienceBus, controls setAmbienceVolume(), and filters all buses via setMasterLowpassHz()", async () => {
    const assets: readonly CompiledAudioAsset[] = [
      makeAsset("waves", "ambience", { gain: 1.0 }),
      makeAsset("torch", "loop", { gain: 0.9 }),
    ];
    const bank = new SoundBank(assets, {
      loader: () => Promise.resolve(makeFakeBuffer(1.5)),
      ambienceGain: 0.42,
    });
    const harness = createMockWebAudioContext();

    // Calling setMasterLowpassHz() before attachContext stores target for initial setup
    bank.setMasterLowpassHz(800, 0.2);

    await bank.preload(harness.ctx);

    // gains order in attachContext: [0]=masterBus, [1]=sfxBus, [2]=ambienceBus, [3]=musicDuckGain, [4]=musicBus, [5]=reverbSend, [6]=reverbWetGain, [7]=ceiling trim
    const sfxBus = harness.gains[1];
    const ambienceBus = harness.gains[2];
    const masterFilter = harness.filters[0];
    expect(ambienceBus?.gain.value).toBeCloseTo(0.42, 4);
    expect(masterFilter?.type).toBe("lowpass");
    expect(masterFilter?.frequency.value).toBe(800);
    expect(masterFilter?.Q.value).toBeCloseTo(0.707, 3);

    // Master lowpass ramp clamps bounds [120, 20000] and anchors linear ramp
    masterFilter?.frequency.linearRampToValueAtTime.mockClear();
    bank.setMasterLowpassHz(550, 0.18);
    expect(masterFilter?.frequency.cancelScheduledValues).toHaveBeenCalled();
    expect(masterFilter?.frequency.linearRampToValueAtTime).toHaveBeenCalledWith(550, 1.18);

    bank.setMasterLowpassHz(50, 0.1);
    expect(masterFilter?.frequency.linearRampToValueAtTime).toHaveBeenLastCalledWith(120, 1.1);

    bank.setMasterLowpassHz(30000, 0.1);
    expect(masterFilter?.frequency.linearRampToValueAtTime).toHaveBeenLastCalledWith(20000, 1.1);

    // Route ambience loop to ambienceBus and default loop to sfxBus
    const ambienceBusKind: LoopBusKind = "ambience";
    expect(bank.syncLoop("waves", { active: true, gain: 0.8, bus: ambienceBusKind })).toBe(true);
    const wavesGain = harness.gains[harness.gains.length - 1];
    expect(wavesGain?.connect).toHaveBeenCalledWith(ambienceBus);

    expect(bank.syncLoop("torch", { active: true, gain: 0.5 })).toBe(true);
    const torchGain = harness.gains[harness.gains.length - 1];
    expect(torchGain?.connect).toHaveBeenCalledWith(sfxBus);

    // Re-routing an active loop dynamically moves its gainNode to the new bus
    expect(bank.syncLoop("torch", { active: true, gain: 0.5, bus: "ambience" })).toBe(true);
    expect(torchGain?.disconnect).toHaveBeenCalled();
    expect(torchGain?.connect).toHaveBeenLastCalledWith(ambienceBus);

    // setAmbienceVolume() and setBusVolumes({ ambience }) ramp ambienceBus.gain smoothly
    ambienceBus?.gain.linearRampToValueAtTime.mockClear();
    bank.setAmbienceVolume(0.65);
    expect(ambienceBus?.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.65, 1.03);

    const busVolumes: BusVolumeOptions = { ambience: 0.35 };
    bank.setBusVolumes(busVolumes);
    expect(ambienceBus?.gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0.35, 1.03);

    // Suspended context skips ramping masterLowpass & ambienceBus cleanly
    harness.setState("suspended");
    masterFilter?.frequency.linearRampToValueAtTime.mockClear();
    ambienceBus?.gain.linearRampToValueAtTime.mockClear();
    bank.setMasterLowpassHz(550, 0.18);
    bank.setAmbienceVolume(0.9);
    expect(masterFilter?.frequency.linearRampToValueAtTime).not.toHaveBeenCalled();
    expect(ambienceBus?.gain.linearRampToValueAtTime).not.toHaveBeenCalled();

    // detachContext disconnects ambienceBus and masterLowpass without closing shared ctx
    bank.detachContext();
    expect(ambienceBus?.disconnect).toHaveBeenCalled();
    expect(masterFilter?.disconnect).toHaveBeenCalled();
    expect(harness.closeSpy).not.toHaveBeenCalled();

    bank.dispose();
  });

  it("decodes priorityIds first in preload() and supports constructor default priorityIds", async () => {
    const assets: readonly CompiledAudioAsset[] = [
      makeAsset("a", "sfx"),
      makeAsset("b", "sfx"),
      makeAsset("c", "sfx"),
      makeAsset("d", "sfx"),
    ];

    const decodeOrder: string[] = [];
    const bank = new SoundBank(assets, {
      loader: (url) => {
        decodeOrder.push(url);
        return Promise.resolve(makeFakeBuffer(0.25));
      },
    });
    const harness = createMockWebAudioContext();
    const preloadOpts: PreloadOptions = {
      concurrency: 1,
      priorityIds: ["c", "a", "nonexistent", "c"],
    };
    await bank.preload(harness.ctx, preloadOpts);

    expect(decodeOrder).toEqual(["/audio/c.mp3", "/audio/a.mp3", "/audio/b.mp3", "/audio/d.mp3"]);
    bank.dispose();

    // Constructor priorityIds used when preload() omits priorityIds
    const ctorOrder: string[] = [];
    const bank2 = new SoundBank(assets, {
      priorityIds: ["d", "b"],
      loader: (url) => {
        ctorOrder.push(url);
        return Promise.resolve(makeFakeBuffer(0.25));
      },
    });
    await bank2.preload(harness.ctx, { concurrency: 1 });
    expect(ctorOrder).toEqual(["/audio/d.mp3", "/audio/b.mp3", "/audio/a.mp3", "/audio/c.mp3"]);
    bank2.dispose();
  });

  it("defaults to a hard ceiling limiter and supports limiter: false opt-out to the legacy compressor", () => {
    const defaultHarness = createMockWebAudioContext();
    const defaultBank = new SoundBank([makeAsset("shot", "sfx")]);
    defaultBank.attachContext(defaultHarness.ctx);

    const defaultComp = defaultHarness.compressors[0];
    expect(defaultComp).toBeDefined();
    expect(defaultComp?.threshold.value).toBe(-3.5);
    expect(defaultComp?.knee.value).toBe(0);
    expect(defaultComp?.ratio.value).toBe(20);
    expect(defaultComp?.attack.value).toBe(0);
    expect(defaultComp?.release.value).toBeCloseTo(0.15, 4);
    defaultBank.dispose();

    const legacyHarness = createMockWebAudioContext();
    const legacyBank = new SoundBank([makeAsset("shot", "sfx")], { limiter: false });
    legacyBank.attachContext(legacyHarness.ctx);

    const legacyComp = legacyHarness.compressors[0];
    expect(legacyComp).toBeDefined();
    expect(legacyComp?.threshold.value).toBe(-6);
    expect(legacyComp?.knee.value).toBe(12);
    expect(legacyComp?.ratio.value).toBe(6);
    expect(legacyComp?.attack.value).toBeCloseTo(0.01, 4);
    expect(legacyComp?.release.value).toBeCloseTo(0.15, 4);
    legacyBank.dispose();
  });

  it("ends every bank in a unity-gain ceiling across default limiter, custom limiter, and limiter: false", () => {
    const cases: ReadonlyArray<{
      readonly limiter: SoundBankOptions["limiter"];
      readonly expectedMakeupDb: number;
      readonly isHardLimiter: boolean;
    }> = [
      { limiter: false, expectedMakeupDb: 0, isHardLimiter: false },
      {
        limiter: undefined,
        expectedMakeupDb: computeCompressorMakeupDb(-3.5, 20),
        isHardLimiter: true,
      },
      {
        limiter: { ceilingDb: -1.5, thresholdDb: -3.5 },
        expectedMakeupDb: computeCompressorMakeupDb(-3.5, 20),
        isHardLimiter: true,
      },
    ];

    for (const testCase of cases) {
      const harness = createMockWebAudioContext();
      const bank = new SoundBank(
        [makeAsset("shot", "sfx")],
        testCase.limiter === undefined ? {} : { limiter: testCase.limiter },
      );
      bank.attachContext(harness.ctx);
      const comp = harness.compressors[0];
      expect(comp?.attack.value).toBe(testCase.isHardLimiter ? 0 : 0.01);
      expect(comp?.ratio.value).toBe(testCase.isHardLimiter ? 20 : 6);

      // Quiet material must leave at the level it came in: make-up x trim x curve slope = 1.
      const shaper = harness.shapers[0];
      const trim = harness.gains.find((node) => node.connect.mock.calls[0]?.[0] === shaper);
      const curve = shaper?.curve ?? new Float32Array(3);
      const middle = (curve.length - 1) / 2;
      const slope = ((curve[middle + 1] ?? 0) - (curve[middle] ?? 0)) * middle;
      const makeup = 10 ** (testCase.expectedMakeupDb / 20);
      expect(makeup * (trim?.gain.value ?? 0) * slope).toBeCloseTo(1, 3);
      expect(Math.max(...curve)).toBeLessThan(0.9);
      expect(shaper?.connect).toHaveBeenCalledWith(harness.ctx.destination);
      bank.dispose();
    }
  });

  it("soft-clips without ever passing the ceiling and leaves normal levels untouched", () => {
    const ceiling = 0.84;
    expect(softClipSample(0.5, ceiling)).toBe(0.5);
    let previous = 0;
    for (let x = 0; x <= 8; x += 0.05) {
      const y = softClipSample(x, ceiling);
      expect(y).toBeGreaterThanOrEqual(previous);
      expect(y).toBeLessThanOrEqual(ceiling);
      expect(softClipSample(-x, ceiling)).toBeCloseTo(-y, 10);
      previous = y;
    }
  });

  it("shuffles takes without back-to-back repeats and varies pitch and level", async () => {
    const takes = [1, 2, 3, 4].map((n) => makeAsset(`shot-${String(n)}`, "sfx", { group: "shot" }));
    const buffers = new Map<AudioBuffer, string>();
    const harness = createMockWebAudioContext();
    const bank = new SoundBank(takes, {
      variation: "shuffle",
      loader: (url) => {
        const buffer = makeFakeBuffer(0.2);
        buffers.set(buffer, url);
        return Promise.resolve(buffer);
      },
    });
    await bank.preload(harness.ctx);
    const order: (string | undefined)[] = [];
    const rates = new Set<number | undefined>();
    for (let i = 0; i < 40; i += 1) {
      expect(bank.playGroup("shot", { rateJitter: 0.05, gainJitterDb: 2 })).toBe(true);
      const source = harness.sources.at(-1);
      order.push(source?.buffer ? buffers.get(source.buffer) : undefined);
      rates.add(source?.playbackRate.value);
    }
    for (let i = 1; i < order.length; i += 1) {
      expect(order[i]).not.toBe(order[i - 1]);
    }
    for (let bag = 0; bag < 10; bag += 1) {
      expect(new Set(order.slice(bag * 4, bag * 4 + 4)).size).toBe(4);
    }
    expect(order.slice(0, 12)).not.toEqual(order.slice(12, 24));
    expect(rates.size).toBeGreaterThan(30);
    bank.dispose();
  });

  it("keeps the next take queued when a play is refused", async () => {
    const urls: string[] = [];
    const buffers = new Map<AudioBuffer, string>();
    const harness = createMockWebAudioContext();
    const bank = new SoundBank(
      [
        makeAsset("step-1", "sfx", { group: "step" }),
        makeAsset("step-2", "sfx", { group: "step" }),
      ],
      {
        variation: "cycle",
        loader: (url) => {
          const buffer = makeFakeBuffer(0.2);
          buffers.set(buffer, url);
          return Promise.resolve(buffer);
        },
      },
    );
    await bank.preload(harness.ctx);
    const play = (options: PlaySfxOptions): boolean => {
      const played = bank.playGroup("step", options);
      const buffer = harness.sources.at(-1)?.buffer;
      if (played && buffer) {
        urls.push(buffers.get(buffer) ?? "");
      }
      return played;
    };
    expect(play({ maxConcurrent: 1 })).toBe(true);
    expect(play({ maxConcurrent: 1 })).toBe(true);
    expect(play({ maxConcurrent: 1 })).toBe(false);
    harness.sources[0]?.onended?.({} as Event);
    expect(play({ maxConcurrent: 1 })).toBe(true);
    expect(urls).toEqual(["/audio/step-1.mp3", "/audio/step-2.mp3", "/audio/step-1.mp3"]);
    bank.dispose();
  });

  it.each(["cycle", "shuffle"] as const)(
    "lets a free take answer when the next one in line refuses (%s)",
    async (variation) => {
      const harness = createMockWebAudioContext();
      const bank = new SoundBank(
        [1, 2, 3].map((n) => makeAsset(`hit-${String(n)}`, "sfx", { group: "hit" })),
        { variation, loader: () => Promise.resolve(makeFakeBuffer(0.2)) },
      );
      await bank.preload(harness.ctx);
      const play = (): boolean => bank.playGroup("hit", { maxConcurrent: 1, cooldownSec: 0.1 });
      expect([play(), play(), play(), play()]).toEqual([true, true, true, false]);
      harness.setTime(5);
      // Only the take played last has finished; the two before it still sound.
      harness.sources[2]?.onended?.({} as Event);
      expect(play()).toBe(true);
      expect(harness.sources[3]?.buffer).toBe(harness.sources[2]?.buffer);
      expect(play()).toBe(false);
      bank.dispose();
    },
  );

  it("applies group voice caps, group cooldowns, delayed starts and per-voice low-pass", async () => {
    const harness = createMockWebAudioContext();
    const bank = new SoundBank(
      [1, 2, 3].map((n) => makeAsset(`far-${String(n)}`, "sfx", { group: "far" })),
      { variation: "shuffle", loader: () => Promise.resolve(makeFakeBuffer(0.2)) },
    );
    await bank.preload(harness.ctx);
    const filters = harness.filters.length;
    expect(bank.playGroup("far", { delaySec: 0.25, lowpassHz: 1500 })).toBe(true);
    expect(harness.sources[0]?.start).toHaveBeenCalledWith(1.25);
    expect(harness.filters[filters]?.frequency.value).toBe(1500);
    // The next take has its own clip id, so only a group rule can stop it.
    expect(bank.playGroup("far", { groupCooldownSec: 0.5 })).toBe(false);
    harness.setTime(1.6);
    expect(bank.playGroup("far", { groupCooldownSec: 0.5, maxGroupConcurrent: 2 })).toBe(true);
    harness.setTime(3);
    expect(bank.playGroup("far", { maxGroupConcurrent: 2 })).toBe(false);
    harness.sources[0]?.onended?.({} as Event);
    expect(bank.playGroup("far", { maxGroupConcurrent: 2 })).toBe(true);
    bank.dispose();
  });

  it("resumes music where it stopped only with resumeMusic, and revives a track that is still fading", async () => {
    vi.useFakeTimers();
    for (const resumeMusic of [false, true]) {
      const harness = createMockWebAudioContext();
      const bank = new SoundBank([makeAsset("calm", "music"), makeAsset("fight", "music")], {
        resumeMusic,
        loader: () => Promise.resolve(makeFakeBuffer(10)),
      });
      await bank.preload(harness.ctx);
      bank.setMusicTrack("calm", 1);
      harness.setTime(5);
      bank.setMusicTrack("fight", 1);
      harness.setTime(5.5);
      bank.setMusicTrack("calm", 1);
      expect(harness.sources).toHaveLength(resumeMusic ? 2 : 3);
      harness.setTime(14);
      bank.setMusicTrack("fight", 1);
      vi.advanceTimersByTime(2000);
      harness.setTime(20);
      bank.setMusicTrack("calm", 1);
      // 13 s into a 10 s loop when it was left.
      expect(harness.sources.at(-1)?.start.mock.calls[0]).toEqual(resumeMusic ? [20, 3] : [20]);
      bank.dispose();
    }
    vi.useRealTimers();
  });

  it("deduplicates concurrent preload() calls so each clip URL is fetched and decoded only once", async () => {
    const resolvers = new Map<string, (buf: AudioBuffer | null) => void>();
    const loaderSpy = vi.fn<AudioBufferDecoder>(
      (url) =>
        new Promise<AudioBuffer | null>((resolve) => {
          resolvers.set(url, resolve);
        }),
    );

    const assets: readonly CompiledAudioAsset[] = [
      makeAsset("clip-a", "sfx"),
      makeAsset("clip-b", "sfx"),
    ];
    const bank = new SoundBank(assets, { loader: loaderSpy });
    const harness = createMockWebAudioContext();

    const caller1Events: string[] = [];
    const caller2Events: string[] = [];
    const p1 = bank.preload(harness.ctx, (loaded, total, id) => {
      caller1Events.push(`${String(loaded)}/${String(total)}:${id}`);
    });
    const p2 = bank.preload(harness.ctx, {
      onClipLoaded: (loaded, total, id) => {
        caller2Events.push(`${String(loaded)}/${String(total)}:${id}`);
      },
    });

    // Both concurrent preload() calls share the exact same in-flight promises
    expect(loaderSpy).toHaveBeenCalledTimes(2);

    resolvers.get("/audio/clip-a.mp3")?.(makeFakeBuffer(0.3));
    resolvers.get("/audio/clip-b.mp3")?.(makeFakeBuffer(0.4));

    const [count1, count2] = await Promise.all([p1, p2]);
    expect(count1).toBe(2);
    expect(count2).toBe(2);
    expect(loaderSpy).toHaveBeenCalledTimes(2);
    expect(caller1Events).toHaveLength(2);
    expect(caller2Events).toHaveLength(2);
    expect(bank.isReady()).toBe(true);
    expect(bank.getPreloadProgress()).toBe(1);

    bank.dispose();
  });

  it("settles onClipLoaded, isReady(), and getPreloadProgress() on decode failure and resets failed IDs on detachContext()", async () => {
    const loaderSpy = vi.fn<AudioBufferDecoder>((url) => {
      if (url.includes("throws")) {
        return Promise.reject(new Error("decode error"));
      }
      if (url.includes("null")) {
        return Promise.resolve(null);
      }
      return Promise.resolve(makeFakeBuffer(0.4));
    });

    const bank = new SoundBank(
      [makeAsset("ok", "sfx"), makeAsset("throws", "sfx"), makeAsset("null", "sfx")],
      { loader: loaderSpy },
    );
    const harness = createMockWebAudioContext();

    expect(bank.getPreloadProgress()).toBe(0);
    expect(bank.isReady()).toBe(false);

    const events: string[] = [];
    const loadedCount = await bank.preload(harness.ctx, (loaded, total, id) => {
      events.push(`${String(loaded)}/${String(total)}:${id}`);
    });

    expect(loadedCount).toBe(1);
    expect(bank.getLoadedCount()).toBe(1);
    expect(bank.isReady()).toBe(true);
    expect(bank.getPreloadProgress()).toBe(1);
    expect(events).toHaveLength(3);
    expect(events[2]).toMatch(/^3\/3:/);

    // detachContext keeps decoded buffers but clears failed-only settled IDs for clean context retry
    bank.detachContext();
    expect(bank.hasBuffer("ok")).toBe(true);
    expect(bank.isReady()).toBe(false);
    expect(bank.getPreloadProgress()).toBeCloseTo(1 / 3, 4);

    // Empty SoundBank reports progress 1 and ready true
    const emptyBank = new SoundBank([]);
    expect(emptyBank.getPreloadProgress()).toBe(1);
    expect(emptyBank.isReady()).toBe(true);

    bank.dispose();
  });

  it("supports selective preload via onlyIds and frees buffers + stops active audio on evict()", async () => {
    vi.useFakeTimers();
    try {
      const loaderSpy = vi.fn<AudioBufferDecoder>(() => Promise.resolve(makeFakeBuffer(1.0)));
      const assets: readonly CompiledAudioAsset[] = [
        makeAsset("lvl1-music", "music"),
        makeAsset("lvl1-loop", "loop"),
        makeAsset("lvl1-sfx-1", "sfx", { group: "hit" }),
        makeAsset("lvl1-sfx-2", "sfx", { group: "hit" }),
        makeAsset("lvl1-ir", "ir"),
        makeAsset("lvl2-music", "music"),
      ];

      const bank = new SoundBank(assets, {
        loader: loaderSpy,
        reverbIrClipId: "lvl1-ir",
      });
      const harness = createMockWebAudioContext();

      // Selective preload loads only requested IDs and reports scoped totals
      const progressEvents: string[] = [];
      const loaded = await bank.preload(harness.ctx, {
        onlyIds: ["lvl1-music", "lvl1-loop", "lvl1-sfx-1", "lvl1-ir"],
        onClipLoaded: (settled, total, id) => {
          progressEvents.push(`${String(settled)}/${String(total)}:${id}`);
        },
      });

      expect(loaded).toBe(4);
      expect(loaderSpy).toHaveBeenCalledTimes(4);
      expect(progressEvents).toHaveLength(4);
      expect(progressEvents.every((entry) => entry.includes("/4:"))).toBe(true);
      expect(bank.hasBuffer("lvl1-music")).toBe(true);
      expect(bank.hasBuffer("lvl2-music")).toBe(false);
      expect(bank.isReady()).toBe(false);
      expect(bank.getPreloadProgress()).toBeCloseTo(4 / 6, 4);
      expect(harness.convolvers[0]?.buffer).not.toBeNull();

      // Start music, continuous loop, and an active SFX voice on level 1 clips
      expect(bank.setMusicTrack("lvl1-music", 0.4)).toBe(true);
      const musicSrc = harness.sources[0];
      expect(bank.syncLoop("lvl1-loop", { active: true, gain: 0.6 })).toBe(true);
      const loopSrc = harness.sources[1];
      expect(bank.playGroup("hit", { maxGroupConcurrent: 1 })).toBe(true);
      const sfxSrc = harness.sources[2];

      // Start fading lvl1-music by loading and switching to lvl2-music
      expect(await bank.preload(harness.ctx, { onlyIds: ["lvl2-music"] })).toBe(1);
      expect(bank.setMusicTrack("lvl2-music", 0.5)).toBe(true);
      const lvl2MusicSrc = harness.sources[3];

      // Evicting level 1 clips stops fading music, active loop, active SFX voice, clears IR & drops buffers
      bank.evict(["lvl1-music", "lvl1-loop", "lvl1-sfx-1", "lvl1-ir"]);
      expect(musicSrc?.stop).toHaveBeenCalledOnce();
      expect(loopSrc?.stop).toHaveBeenCalledOnce();
      expect(sfxSrc?.stop).toHaveBeenCalledOnce();
      expect(lvl2MusicSrc?.stop).not.toHaveBeenCalled();
      expect(harness.convolvers[0]?.buffer).toBeNull();
      expect(bank.hasBuffer("lvl1-music")).toBe(false);
      expect(bank.hasBuffer("lvl1-loop")).toBe(false);
      expect(bank.hasBuffer("lvl1-sfx-1")).toBe(false);
      expect(bank.hasBuffer("lvl1-ir")).toBe(false);
      expect(bank.hasBuffer("lvl2-music")).toBe(true);
      expect(bank.getLoadedCount()).toBe(1);

      // Evicting currently playing music stops it cleanly
      bank.evict(["lvl2-music"]);
      expect(lvl2MusicSrc?.stop).toHaveBeenCalledOnce();
      expect(bank.getLoadedCount()).toBe(0);

      // Preloading a previously evicted clip fetches it cleanly again, and group voice count did not leak
      loaderSpy.mockClear();
      expect(await bank.preload(harness.ctx, { onlyIds: ["lvl1-sfx-1", "lvl1-sfx-2"] })).toBe(2);
      expect(loaderSpy).toHaveBeenCalledTimes(2);
      expect(bank.playGroup("hit", { maxGroupConcurrent: 1 })).toBe(true);

      // Empty evict is a safe no-op
      bank.evict([]);

      // Evicting while a clip decode is still in flight prevents stale buffer resurrection
      const deferred: { resolve?: (buf: AudioBuffer | null) => void } = {};
      const slowBank = new SoundBank([makeAsset("slow-level", "sfx")], {
        loader: () =>
          new Promise<AudioBuffer | null>((resolve) => {
            deferred.resolve = resolve;
          }),
      });
      const pendingPreload = slowBank.preload(harness.ctx);
      slowBank.evict(["slow-level"]);
      deferred.resolve?.(makeFakeBuffer(0.5));
      expect(await pendingPreload).toBe(0);
      expect(slowBank.hasBuffer("slow-level")).toBe(false);
      expect(slowBank.isReady()).toBe(false);

      slowBank.dispose();
      bank.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});
