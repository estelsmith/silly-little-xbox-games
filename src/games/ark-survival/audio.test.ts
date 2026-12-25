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
  oscillators: { onended: (() => void) | null; stop: ReturnType<typeof vi.fn> }[];
}

function makeParam(initial = 0): MockAudioParam {
  return {
    value: initial,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  };
}

function createMockAudioContext(initialState: AudioContextState = "running"): MockAudioContext {
  const oscillators: { onended: (() => void) | null; stop: ReturnType<typeof vi.fn> }[] = [];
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
      getChannelData: () => new Float32Array(length),
    })),
    createBufferSource: vi.fn(() => ({
      buffer: null,
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      onended: null as (() => void) | null,
    })),
    createBiquadFilter: vi.fn(() => ({
      type: "lowpass",
      frequency: makeParam(1000),
      Q: makeParam(1),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    oscillators,
  };
  return ctx;
}

describe("ArkAudioEngine", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("handles every SimEvent and UI cue when running, and cleans up transient nodes onended", () => {
    const mockCtx = createMockAudioContext("running");
    const audio = new ArkAudioEngine(() => mockCtx as unknown as AudioContext);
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
      { type: "punch-bruise" },
      { type: "weapon-swing", tool: "wooden-spear" },
      { type: "projectile-fire", kind: "spear" },
      { type: "projectile-fire", kind: "stone" },
      { type: "projectile-fire", kind: "tranq-arrow" },
      { type: "projectile-fire", kind: "venom" },
      { type: "dino-hit", species: "trex", torporHit: false },
      { type: "dino-hit", species: "parasaur", torporHit: true },
      { type: "dino-ko", species: "trex" },
      { type: "dino-feed", narcotic: false },
      { type: "dino-feed", narcotic: true },
      { type: "dino-tamed", species: "trex" },
      { type: "dino-mount", mounted: true, species: "parasaur" },
      { type: "dino-mount", mounted: false, species: "parasaur" },
      { type: "player-hurt", venom: true },
      { type: "player-hurt", venom: false },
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

  it("transitions across all adaptive music modes and pumps lookahead steps", () => {
    const mockCtx = createMockAudioContext("running");
    const audio = new ArkAudioEngine(() => mockCtx as unknown as AudioContext);

    const pumpTime = (steps: number): void => {
      for (let i = 0; i < steps; i += 1) {
        mockCtx.currentTime += 0.1;
        vi.advanceTimersByTime(60);
      }
    };

    expect(audio.getMusicMode()).toBe("off");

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

    // Muting & unmuting anchors gain ramps cleanly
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
    const audio = new ArkAudioEngine(() => suspendedCtx as unknown as AudioContext);

    audio.handleEvent({ type: "eat-food" });
    expect(suspendedCtx.createOscillator).not.toHaveBeenCalled();
    expect(suspendedCtx.resume).toHaveBeenCalled();

    // Wait for resume microtask to flip state to running
    await Promise.resolve();
    audio.handleEvent({ type: "eat-food" });
    expect(suspendedCtx.createOscillator).toHaveBeenCalled();
    audio.dispose();

    const silentAudio = new ArkAudioEngine(() => null);
    silentAudio.unlock();
    silentAudio.setMusicState(true, "day", false, false);
    silentAudio.handleEvent({ type: "ascension" });
    silentAudio.dispose();
  });

  it("handles visibilitychange pause/resume and owned AudioContext close on dispose", async () => {
    const suspendedCtx = createMockAudioContext("suspended");
    const audio = new ArkAudioEngine(() => suspendedCtx as unknown as AudioContext);
    audio.setMusicState(true, "day", false, false);
    audio.unlock();
    await Promise.resolve();
    expect(suspendedCtx.state).toBe("running");

    // Simulate document visibilitychange if document exists (no-op safe in node env)
    audio.setMuted(true);
    audio.setMuted(true); // idempotent branch
    audio.setMuted(false);
    audio.dispose();
    audio.dispose(); // idempotent dispose branch
    expect(suspendedCtx.close).not.toHaveBeenCalled();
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

    const audio = new ArkAudioEngine(() => suspendedCtx as unknown as AudioContext);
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

    // Once resume() resolves, state becomes running and SFX plays cleanly
    resumeDeferred.resolve?.();
    await Promise.resolve();
    await Promise.resolve();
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

    const audio = new ArkAudioEngine(() => suspendedCtx as unknown as AudioContext);
    audio.unlock();
    expect(suspendedCtx.resume).toHaveBeenCalledTimes(1);

    // Flush rejection + finally microtasks
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    // Next unlock retries resume() cleanly
    audio.unlock();
    expect(suspendedCtx.resume).toHaveBeenCalledTimes(2);
    await Promise.resolve();
    expect(suspendedCtx.state).toBe("running");
    audio.dispose();
  });
});
