import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ArkAudioEngine } from "./audio.ts";
import type { DinoSpeciesId, SimEvent } from "./types.ts";

interface MockAudioNode {
  disconnect: ReturnType<typeof vi.fn>;
  connect: ReturnType<typeof vi.fn>;
}

interface MockAudioParam {
  value: number;
  setValueAtTime: ReturnType<typeof vi.fn>;
  linearRampToValueAtTime: ReturnType<typeof vi.fn>;
  exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  cancelScheduledValues: ReturnType<typeof vi.fn>;
}

interface MockBufferSource {
  buffer: AudioBuffer | null;
  loop: boolean;
  playbackRate: MockAudioParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  onended: ((ev: Event) => void) | null;
}

interface MockAudioContext {
  state: AudioContextState;
  currentTime: number;
  sampleRate: number;
  destination: MockAudioNode;
  resume: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
  createOscillator: ReturnType<typeof vi.fn>;
  createGain: ReturnType<typeof vi.fn>;
  createBuffer: ReturnType<typeof vi.fn>;
  createBufferSource: ReturnType<typeof vi.fn>;
  createBiquadFilter: ReturnType<typeof vi.fn>;
  createStereoPanner: ReturnType<typeof vi.fn>;
  createDynamicsCompressor: ReturnType<typeof vi.fn>;
  createConvolver: ReturnType<typeof vi.fn>;
  oscillators: { onended: (() => void) | null; stop: ReturnType<typeof vi.fn> }[];
  bufferSources: MockBufferSource[];
  panners: { pan: MockAudioParam }[];
}

function makeParam(initial = 0): MockAudioParam {
  const param: MockAudioParam = {
    value: initial,
    setValueAtTime: vi.fn((val: number) => {
      param.value = val;
    }),
    linearRampToValueAtTime: vi.fn((val: number) => {
      param.value = val;
    }),
    exponentialRampToValueAtTime: vi.fn((val: number) => {
      param.value = val;
    }),
    cancelScheduledValues: vi.fn(),
  };
  return param;
}

function createFakeAudioBuffer(duration = 0.5): AudioBuffer {
  const length = Math.floor(44100 * duration);
  return {
    duration,
    length,
    sampleRate: 44100,
    numberOfChannels: 2,
    getChannelData: () => new Float32Array(length),
    copyFromChannel: vi.fn(),
    copyToChannel: vi.fn(),
  };
}

function createMockAudioContext(initialState: AudioContextState = "running"): MockAudioContext {
  const oscillators: { onended: (() => void) | null; stop: ReturnType<typeof vi.fn> }[] = [];
  const bufferSources: MockBufferSource[] = [];
  const panners: { pan: MockAudioParam }[] = [];

  const ctx: MockAudioContext = {
    state: initialState,
    currentTime: 1.0,
    sampleRate: 44100,
    destination: { connect: vi.fn(), disconnect: vi.fn() },
    resume: vi.fn(() => {
      ctx.state = "running";
      return Promise.resolve();
    }),
    close: vi.fn(() => {
      ctx.state = "closed";
      return Promise.resolve();
    }),
    createOscillator: vi.fn(() => {
      const osc = {
        type: "sine" as OscillatorType,
        frequency: makeParam(440),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null as (() => void) | null,
      };
      oscillators.push(osc);
      return osc;
    }),
    createGain: vi.fn(() => ({
      gain: makeParam(0.5),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createBuffer: vi.fn((_ch: number, length: number) => ({
      duration: length / 44100,
      length,
      sampleRate: 44100,
      numberOfChannels: 1,
      getChannelData: () => new Float32Array(length),
    })),
    createBufferSource: vi.fn(() => {
      const src: MockBufferSource = {
        buffer: null,
        loop: false,
        playbackRate: makeParam(1),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      };
      bufferSources.push(src);
      return src;
    }),
    createBiquadFilter: vi.fn(() => ({
      type: "lowpass",
      frequency: makeParam(1000),
      Q: makeParam(1),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createStereoPanner: vi.fn(() => {
      const panner = {
        pan: makeParam(0),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      panners.push(panner);
      return panner;
    }),
    createDynamicsCompressor: vi.fn(() => ({
      threshold: makeParam(-12),
      knee: makeParam(18),
      ratio: makeParam(4),
      attack: makeParam(0.003),
      release: makeParam(0.18),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createConvolver: vi.fn(() => ({
      buffer: null as AudioBuffer | null,
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    oscillators,
    bufferSources,
    panners,
  };
  return ctx;
}

async function flushMicrotasks(rounds = 8): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
  }
}

describe("ArkAudioEngine", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("reports compiled clip inventory and plays decoded SoundBank SFX, groups, stereo pan, music, and spatial loops", async () => {
    const mockCtx = createMockAudioContext("running");
    const decodedByUrl = new Map<string, AudioBuffer>();
    const loader = vi.fn((url: string) => {
      let buf = decodedByUrl.get(url);
      if (!buf) {
        buf = createFakeAudioBuffer(0.6);
        decodedByUrl.set(url, buf);
      }
      return Promise.resolve(buf);
    });

    const audio = new ArkAudioEngine(() => mockCtx as unknown as AudioContext, { loader });
    expect(audio.getTotalClipCount()).toBe(49);
    expect(audio.getLoadedClipCount()).toBe(0);

    audio.unlock();
    await flushMicrotasks(24);
    expect(audio.getLoadedClipCount()).toBe(49);

    // Adaptive music across all 5 states + off uses SoundBank (no oscillator fallback!)
    const oscBeforeMusic = mockCtx.createOscillator.mock.calls.length;
    audio.setMusicState(true, "day", false, false, true);
    expect(audio.getMusicMode()).toBe("title");
    audio.setMusicState(true, "day", false, false, false);
    expect(audio.getMusicMode()).toBe("explore");
    audio.setMusicState(true, "night", false, false);
    expect(audio.getMusicMode()).toBe("night");
    audio.setMusicState(true, "day", false, true);
    expect(audio.getMusicMode()).toBe("obelisk");
    audio.setMusicState(true, "day", true, true);
    expect(audio.getMusicMode()).toBe("combat");
    mockCtx.currentTime += 0.5;
    vi.advanceTimersByTime(300);
    expect(mockCtx.createOscillator.mock.calls.length).toBe(oscBeforeMusic);
    expect(mockCtx.bufferSources.some((src) => src.loop)).toBe(true);

    // Spatial environment loops (beach day + campfire + obelisk -> jungle night -> inactive)
    const loopCountBefore = mockCtx.bufferSources.length;
    audio.syncEnvironmentLoops({
      beachWeight: 0.9,
      jungleWeight: 0.2,
      isNight: false,
      campfireDistance: 4.5,
      obeliskDistance: 12,
      active: true,
    });
    expect(mockCtx.bufferSources.length).toBeGreaterThan(loopCountBefore);

    audio.syncEnvironmentLoops({
      beachWeight: 0.1,
      jungleWeight: 0.95,
      isNight: true,
      campfireDistance: Number.POSITIVE_INFINITY,
      obeliskDistance: 90,
      active: true,
    });

    audio.syncEnvironmentLoops({
      beachWeight: 0,
      jungleWeight: 0,
      isNight: false,
      campfireDistance: Number.POSITIVE_INFINITY,
      obeliskDistance: 90,
      active: false,
    });

    // Round-robin harvest & cooldown checks
    const srcsBeforeHarvest = mockCtx.bufferSources.length;
    audio.playHarvest("wood");
    // Within 0.07s cooldown: second wood hit switches to harvest-wood-2 via group cursor
    audio.playHarvest("wood");
    expect(mockCtx.bufferSources.length).toBe(srcsBeforeHarvest + 2);
    // Third immediate hit on harvest-wood-1 is blocked by cooldown
    audio.playHarvest("wood");
    expect(mockCtx.bufferSources.length).toBe(srcsBeforeHarvest + 2);

    mockCtx.currentTime += 0.25;
    audio.playHarvest("stone");
    audio.playHarvest("bush");
    audio.playHarvest("carcass");

    // Direct helper methods + stereo panning clamping
    audio.playFootstep("sand", false);
    mockCtx.currentTime += 0.25;
    audio.playFootstep("dirt", false);
    mockCtx.currentTime += 0.25;
    audio.playFootstep("water", false);
    mockCtx.currentTime += 0.25;
    audio.playFootstep("dirt", true);
    audio.playDiloSpit(1.4); // clamped to 0.8
    audio.playBolaThrow();
    audio.playWhistle("follow");
    mockCtx.currentTime += 0.25;
    audio.playWhistle("stay");
    audio.playTameComplete();
    audio.playUiMove();
    audio.playUiConfirm();
    audio.playUiBack();

    expect(mockCtx.panners.some((p) => Math.abs(p.pan.value - 0.8) < 1e-4)).toBe(true);

    // Every single SimEvent (including all 7 new Wave 3A events) through SoundBank
    const speciesList: readonly DinoSpeciesId[] = [
      "dodo",
      "parasaur",
      "dilophosaur",
      "trike",
      "raptor",
      "trex",
    ];
    const events: SimEvent[] = [
      { type: "harvest-hit", kind: "palm-tree", depleted: true },
      { type: "harvest-hit", kind: "boulder", depleted: false },
      { type: "harvest-hit", kind: "berry-bush", depleted: false },
      { type: "carcass-harvest", species: "parasaur", depleted: true },
      { type: "punch-bruise" },
      { type: "weapon-swing", tool: "wooden-spear" },
      { type: "weapon-swing", tool: "stone-pick" },
      { type: "weapon-swing", tool: "bola" },
      { type: "projectile-fire", kind: "spear" },
      { type: "projectile-fire", kind: "stone" },
      { type: "projectile-fire", kind: "tranq-arrow" },
      { type: "projectile-fire", kind: "venom" },
      { type: "projectile-fire", kind: "bola" },
      { type: "dino-hit", species: "trex", torporHit: false },
      { type: "dino-hit", species: "parasaur", torporHit: true },
      { type: "dino-ko", species: "trex" },
      { type: "dino-feed", narcotic: false },
      { type: "dino-feed", narcotic: true },
      { type: "dino-tamed", species: "trex" },
      { type: "dino-mount", mounted: true, species: "parasaur" },
      { type: "dino-mount", mounted: false, species: "parasaur" },
      { type: "dino-died", species: "raptor", tamed: true, name: "Swift" },
      { type: "dino-died", species: "dodo", tamed: false, name: "Dodo" },
      { type: "bola-trap", species: "raptor" },
      { type: "boss-summon", name: "Alpha Rex" },
      { type: "boss-defeated", name: "Alpha Rex" },
      { type: "player-hurt", venom: true },
      { type: "player-hurt", venom: false },
      { type: "fall-damage", amount: 18 },
      { type: "player-death" },
      { type: "drink-water" },
      { type: "eat-food" },
      { type: "craft-item", recipe: "stone-pick" },
      { type: "place-structure", kind: "campfire" },
      { type: "place-structure", kind: "thatch-hut" },
      { type: "level-up", level: 2 },
      { type: "whistle", order: "follow" },
      { type: "whistle", order: "stay" },
      { type: "beacon-descend", tier: "gold" },
      { type: "beacon-loot" },
      { type: "ascension" },
      { type: "footstep", surface: "sand", mounted: false },
      { type: "footstep", surface: "water", mounted: false },
      { type: "footstep", surface: "dirt", mounted: true },
      ...speciesList.map((species): SimEvent => ({ type: "dino-roar", species, intense: true })),
    ];

    mockCtx.currentTime += 1.0;
    audio.handleEvents(events, -0.5);
    expect(mockCtx.createOscillator.mock.calls.length).toBe(0);

    // Mute and unmute cleans loops and restores cleanly
    audio.setMuted(true);
    expect(audio.isMuted()).toBe(true);
    const srcsWhileMuted = mockCtx.bufferSources.length;
    audio.playUiConfirm();
    expect(mockCtx.bufferSources.length).toBe(srcsWhileMuted);
    audio.setMuted(false);
    expect(audio.isMuted()).toBe(false);

    audio.setMusicState(false, "day", false, false);
    expect(audio.getMusicMode()).toBe("off");

    audio.dispose();
    expect(mockCtx.close).not.toHaveBeenCalled();
  });

  it("gracefully falls back to procedural Web Audio when SoundBank buffers are not loaded yet", () => {
    const mockCtx = createMockAudioContext("running");
    const audio = new ArkAudioEngine(() => mockCtx as unknown as AudioContext, {
      loader: () => Promise.resolve(null),
    });
    audio.unlock();

    const speciesList: readonly DinoSpeciesId[] = [
      "dodo",
      "parasaur",
      "dilophosaur",
      "trike",
      "raptor",
      "trex",
    ];
    const events: SimEvent[] = [
      { type: "harvest-hit", kind: "palm-tree", depleted: true },
      { type: "harvest-hit", kind: "boulder", depleted: false },
      { type: "harvest-hit", kind: "berry-bush", depleted: false },
      { type: "carcass-harvest", species: "dodo", depleted: false },
      { type: "punch-bruise" },
      { type: "weapon-swing", tool: "wooden-spear" },
      { type: "weapon-swing", tool: "bola" },
      { type: "projectile-fire", kind: "spear" },
      { type: "projectile-fire", kind: "stone" },
      { type: "projectile-fire", kind: "tranq-arrow" },
      { type: "projectile-fire", kind: "venom" },
      { type: "projectile-fire", kind: "bola" },
      { type: "dino-hit", species: "trex", torporHit: false },
      { type: "dino-hit", species: "parasaur", torporHit: true },
      { type: "dino-ko", species: "trex" },
      { type: "dino-feed", narcotic: false },
      { type: "dino-feed", narcotic: true },
      { type: "dino-tamed", species: "trex" },
      { type: "dino-mount", mounted: true, species: "parasaur" },
      { type: "dino-mount", mounted: false, species: "parasaur" },
      { type: "dino-died", species: "raptor", tamed: true, name: "Swift" },
      { type: "dino-died", species: "dodo", tamed: false, name: "Dodo" },
      { type: "bola-trap", species: "raptor" },
      { type: "boss-summon", name: "Alpha Rex" },
      { type: "boss-defeated", name: "Alpha Rex" },
      { type: "player-hurt", venom: true },
      { type: "player-hurt", venom: false },
      { type: "fall-damage", amount: 12 },
      { type: "player-death" },
      { type: "drink-water" },
      { type: "eat-food" },
      { type: "craft-item", recipe: "stone-pick" },
      { type: "place-structure", kind: "campfire" },
      { type: "place-structure", kind: "thatch-hut" },
      { type: "level-up", level: 2 },
      { type: "whistle", order: "follow" },
      { type: "whistle", order: "stay" },
      { type: "beacon-descend", tier: "gold" },
      { type: "beacon-loot" },
      { type: "ascension" },
      { type: "footstep", surface: "sand", mounted: false },
      { type: "footstep", surface: "dirt", mounted: false },
      { type: "footstep", surface: "water", mounted: false },
      { type: "footstep", surface: "dirt", mounted: true },
      ...speciesList.map((species): SimEvent => ({ type: "dino-roar", species, intense: true })),
    ];

    audio.handleEvents(events);
    audio.playUiMove();
    audio.playUiConfirm();
    audio.playUiBack();

    expect(mockCtx.createOscillator).toHaveBeenCalled();
    expect(mockCtx.createBufferSource).toHaveBeenCalled();

    // Trigger onended on an oscillator to verify disconnectOnEnded fires
    const firstOsc = mockCtx.oscillators[0];
    expect(firstOsc?.onended).toBeTypeOf("function");
    firstOsc?.onended?.();
    expect(firstOsc?.onended).toBeNull();

    // Shared AudioContext MUST NOT be closed on dispose
    audio.dispose();
    expect(mockCtx.close).not.toHaveBeenCalled();
  });

  it("transitions across all adaptive music modes and pumps procedural fallback lookahead steps", () => {
    const mockCtx = createMockAudioContext("running");
    const audio = new ArkAudioEngine(() => mockCtx as unknown as AudioContext, {
      loader: () => Promise.resolve(null),
    });

    const pumpTime = (steps: number): void => {
      for (let i = 0; i < steps; i += 1) {
        mockCtx.currentTime += 0.1;
        vi.advanceTimersByTime(60);
      }
    };

    expect(audio.getMusicMode()).toBe("off");

    audio.setMusicState(true, "day", false, false, true);
    expect(audio.getMusicMode()).toBe("title");
    pumpTime(8);

    audio.setMusicState(true, "day", false, false);
    expect(audio.getMusicMode()).toBe("explore");
    pumpTime(12);

    audio.setMusicState(true, "night", false, false);
    expect(audio.getMusicMode()).toBe("night");
    pumpTime(16);

    audio.setMusicState(true, "day", false, true);
    expect(audio.getMusicMode()).toBe("obelisk");
    pumpTime(16);

    audio.setMusicState(true, "day", true, true);
    expect(audio.getMusicMode()).toBe("combat");
    pumpTime(12);

    expect(mockCtx.createOscillator.mock.calls.length).toBeGreaterThan(8);

    audio.setMuted(true);
    expect(audio.isMuted()).toBe(true);
    audio.setMuted(false);
    expect(audio.isMuted()).toBe(false);

    audio.setMusicState(false, "day", false, false);
    expect(audio.getMusicMode()).toBe("off");
    audio.dispose();
  });

  it("gates playback when AudioContext is suspended and handles null context cleanly", async () => {
    const suspendedCtx = createMockAudioContext("suspended");
    const audio = new ArkAudioEngine(() => suspendedCtx as unknown as AudioContext, {
      loader: () => Promise.resolve(null),
    });

    audio.handleEvent({ type: "eat-food" });
    expect(suspendedCtx.createOscillator).not.toHaveBeenCalled();
    expect(suspendedCtx.resume).toHaveBeenCalled();

    await flushMicrotasks(4);
    audio.handleEvent({ type: "eat-food" });
    expect(suspendedCtx.createOscillator).toHaveBeenCalled();
    audio.dispose();

    const silentAudio = new ArkAudioEngine(() => null);
    silentAudio.unlock();
    silentAudio.setMusicState(true, "day", false, false);
    silentAudio.syncEnvironmentLoops({
      beachWeight: 1,
      jungleWeight: 0,
      isNight: false,
      campfireDistance: Number.POSITIVE_INFINITY,
      obeliskDistance: 100,
      active: true,
    });
    silentAudio.handleEvent({ type: "ascension" });
    silentAudio.dispose();
  });

  it("assigns masterGain.gain.value without scheduling setValueAtTime while suspended and deduplicates in-flight resume()", async () => {
    const resumeDeferred: { resolve: (() => void) | null } = { resolve: null };
    const suspendedCtx = createMockAudioContext("suspended");
    suspendedCtx.resume = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resumeDeferred.resolve = () => {
            suspendedCtx.state = "running";
            resolve();
          };
        }),
    );

    const audio = new ArkAudioEngine(() => suspendedCtx as unknown as AudioContext, {
      loader: () => Promise.resolve(null),
    });
    audio.unlock();

    // Master gain must NOT schedule setValueAtTime on a suspended AudioContext
    const masterGainResult = suspendedCtx.createGain.mock.results[0]?.value as
      { gain: MockAudioParam } | undefined;
    expect(masterGainResult).toBeDefined();
    expect(masterGainResult?.gain.setValueAtTime).not.toHaveBeenCalled();
    expect(masterGainResult?.gain.value).toBeCloseTo(0.56, 4);

    // Rapid unlock() and SFX calls while resume() is in flight must not spawn overlapping resumes
    audio.unlock();
    audio.handleEvent({ type: "eat-food" });
    audio.playUiConfirm();
    expect(suspendedCtx.resume).toHaveBeenCalledTimes(1);

    resumeDeferred.resolve?.();
    await flushMicrotasks(6);
    audio.handleEvent({ type: "eat-food" });
    expect(suspendedCtx.createOscillator).toHaveBeenCalled();
    audio.dispose();
  });

  it("clears resumePending in finally() so a rejected resume() can be retried on a later gesture", async () => {
    const suspendedCtx = createMockAudioContext("suspended");
    let attempt = 0;
    suspendedCtx.resume = vi.fn(() => {
      attempt += 1;
      if (attempt === 1) {
        return Promise.reject(new Error("Autoplay blocked"));
      }
      suspendedCtx.state = "running";
      return Promise.resolve();
    });

    const audio = new ArkAudioEngine(() => suspendedCtx as unknown as AudioContext, {
      loader: () => Promise.resolve(null),
    });
    audio.unlock();
    expect(suspendedCtx.resume).toHaveBeenCalledTimes(1);

    await flushMicrotasks(6);

    audio.unlock();
    expect(suspendedCtx.resume).toHaveBeenCalledTimes(2);
    await flushMicrotasks(4);
    expect(suspendedCtx.state).toBe("running");
    audio.dispose();
    audio.dispose(); // idempotent dispose
  });

  it("epsilon-gates syncEnvironmentLoops() on steady ticks and force-applies on >= 0.008 delta, exact 0 silence, mute toggle, and context resume", async () => {
    const mockCtx = createMockAudioContext("running");
    const decodedByUrl = new Map<string, AudioBuffer>();
    const loader = vi.fn((url: string) => {
      let buf = decodedByUrl.get(url);
      if (!buf) {
        buf = createFakeAudioBuffer(0.8);
        decodedByUrl.set(url, buf);
      }
      return Promise.resolve(buf);
    });

    const audio = new ArkAudioEngine(() => mockCtx as unknown as AudioContext, { loader });
    audio.unlock();
    await flushMicrotasks(24);
    expect(audio.getLoadedClipCount()).toBe(49);

    const soundBank = (
      audio as unknown as { soundBank: { syncLoop: (...args: unknown[]) => boolean } }
    ).soundBank;
    const syncLoopSpy = vi.spyOn(soundBank, "syncLoop");

    const countTotalRamps = (): number => {
      let total = 0;
      for (const res of mockCtx.createGain.mock.results) {
        const node = res.value as { gain: MockAudioParam } | undefined;
        if (node) {
          total += node.gain.linearRampToValueAtTime.mock.calls.length;
        }
      }
      return total;
    };

    // Initial environment sync starts active loops (beach, jungleDay, campfire, obelisk) and records inactive jungleNight
    const baseEnv = {
      beachWeight: 0.6,
      jungleWeight: 0.4,
      isNight: false,
      campfireDistance: 6,
      obeliskDistance: 16,
      active: true,
    };
    audio.syncEnvironmentLoops(baseEnv);
    expect(syncLoopSpy).toHaveBeenCalledTimes(5);
    const rampsAfterInit = countTotalRamps();
    expect(rampsAfterInit).toBeGreaterThan(0);

    // 1. Repeated identical calls (e.g. 60 frames stationary) MUST NOT call syncLoop() or schedule ramps
    syncLoopSpy.mockClear();
    for (let i = 0; i < 60; i += 1) {
      audio.syncEnvironmentLoops(baseEnv);
    }
    expect(syncLoopSpy).not.toHaveBeenCalled();
    expect(countTotalRamps()).toBe(rampsAfterInit);

    // 2. Sub-epsilon gain drift (< 0.008) on beach (+0.0047) and jungle (+0.003) MUST skip syncLoop()
    audio.syncEnvironmentLoops({
      ...baseEnv,
      beachWeight: 0.61,
      jungleWeight: 0.41,
    });
    expect(syncLoopSpy).not.toHaveBeenCalled();
    expect(countTotalRamps()).toBe(rampsAfterInit);

    // 3. Meaningful gain delta (>= 0.008) on beach (+0.0235) triggers ONLY amb-beach-waves immediately
    audio.syncEnvironmentLoops({
      ...baseEnv,
      beachWeight: 0.65,
    });
    expect(syncLoopSpy).toHaveBeenCalledTimes(1);
    expect(syncLoopSpy).toHaveBeenCalledWith(
      "amb-beach-waves",
      expect.objectContaining({ active: true }),
    );
    expect(countTotalRamps()).toBeGreaterThan(rampsAfterInit);

    // 4. Exact 0 silence transition MUST force-apply even when previous gain was < 0.008!
    // Campfire at dist=13.3m -> prox=0.05 -> gain = 0.001625 (< 0.008), then dist=Infinity -> gain = 0
    audio.syncEnvironmentLoops({
      ...baseEnv,
      beachWeight: 0.65,
      campfireDistance: 13.3,
    });
    syncLoopSpy.mockClear();
    audio.syncEnvironmentLoops({
      ...baseEnv,
      beachWeight: 0.65,
      campfireDistance: Number.POSITIVE_INFINITY,
    });
    expect(syncLoopSpy).toHaveBeenCalledTimes(1);
    expect(syncLoopSpy).toHaveBeenCalledWith(
      "loop-campfire",
      expect.objectContaining({ active: false, gain: 0 }),
    );

    // Repeated inactive calls for campfire stay silent with zero syncLoop calls
    syncLoopSpy.mockClear();
    audio.syncEnvironmentLoops({
      ...baseEnv,
      beachWeight: 0.65,
      campfireDistance: Number.POSITIVE_INFINITY,
    });
    expect(syncLoopSpy).not.toHaveBeenCalled();

    // 5. Mute toggle resets cache -> stops all loops on mute, restores active loops on unmute
    syncLoopSpy.mockClear();
    audio.setMuted(true);
    expect(syncLoopSpy).toHaveBeenCalledTimes(5);
    syncLoopSpy.mockClear();
    audio.setMuted(false);
    expect(syncLoopSpy).toHaveBeenCalledTimes(5);

    // 6. Context suspended -> resume resets cache and re-applies loops immediately on running
    syncLoopSpy.mockClear();
    mockCtx.state = "suspended";
    audio.syncEnvironmentLoops({
      ...baseEnv,
      beachWeight: 0.65,
      campfireDistance: Number.POSITIVE_INFINITY,
    });
    expect(syncLoopSpy).not.toHaveBeenCalled();
    audio.unlock();
    await flushMicrotasks(8);
    expect(mockCtx.state).toBe("running");
    expect(syncLoopSpy).toHaveBeenCalledTimes(5);

    // Steady after resume skips again
    syncLoopSpy.mockClear();
    audio.syncEnvironmentLoops({
      ...baseEnv,
      beachWeight: 0.65,
      campfireDistance: Number.POSITIVE_INFINITY,
    });
    expect(syncLoopSpy).not.toHaveBeenCalled();

    audio.dispose();
  });
});
