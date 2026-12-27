import { describe, expect, it, vi } from "vitest";
import {
  SoundBank,
  type AudioBufferDecoder,
  type AudioClipKind,
  type CompiledAudioAsset,
  type PlaySfxOptions,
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
    base["createDynamicsCompressor"] = vi.fn(() => ({
      threshold: makeParam(-12),
      knee: makeParam(18),
      ratio: makeParam(4),
      attack: makeParam(0.003),
      release: makeParam(0.18),
      connect: vi.fn(),
      disconnect: vi.fn(),
    }));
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
    expect(bank.isReady()).toBe(false);
    expect(loadedEvents).toHaveLength(3);
    expect(harness.convolvers[0]?.buffer).not.toBeNull();

    // Calling preload again does not re-fetch already cached buffers
    loaderSpy.mockClear();
    await bank.preload(harness.ctx);
    expect(loaderSpy).toHaveBeenCalledTimes(1);
    expect(loaderSpy).toHaveBeenCalledWith("/audio/bad-clip.mp3", harness.ctx);

    bank.dispose();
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
      expect(harness.filters).toHaveLength(1);
      expect(harness.sources[0]?.playbackRate.linearRampToValueAtTime).toHaveBeenCalled();
      expect(harness.filters[0]?.frequency.linearRampToValueAtTime).toHaveBeenCalled();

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
    const filter = harness.filters[0];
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
});
