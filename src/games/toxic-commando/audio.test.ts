import { afterEach, describe, expect, it, vi } from "vitest";
import { ToxicCommandoAudio } from "./audio.ts";
import type { SimEvent } from "./types.ts";

interface MockOscillator {
  type: OscillatorType;
  frequency: {
    value: number;
    cancelScheduledValues: ReturnType<typeof vi.fn>;
    setValueAtTime: ReturnType<typeof vi.fn>;
    linearRampToValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  onended: (() => void) | null;
}

interface MockGain {
  gain: {
    value: number;
    cancelScheduledValues: ReturnType<typeof vi.fn>;
    setValueAtTime: ReturnType<typeof vi.fn>;
    linearRampToValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface MockFilter {
  type: BiquadFilterType;
  Q: { setValueAtTime: ReturnType<typeof vi.fn> };
  frequency: {
    value: number;
    cancelScheduledValues: ReturnType<typeof vi.fn>;
    setValueAtTime: ReturnType<typeof vi.fn>;
    linearRampToValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface MockBufferSource {
  buffer: AudioBuffer | null;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  onended: (() => void) | null;
}

function createFakeAudioContext(state: AudioContextState = "running") {
  const oscillators: MockOscillator[] = [];
  const gains: MockGain[] = [];
  const filters: MockFilter[] = [];
  const bufferSources: MockBufferSource[] = [];
  const close = vi.fn().mockResolvedValue(undefined);
  const resume = vi.fn().mockResolvedValue(undefined);
  const destination = {} as AudioDestinationNode;

  const ctx = {
    state,
    currentTime: 1.5,
    sampleRate: 44100,
    destination,
    close,
    resume,
    createGain: () => {
      const node: MockGain = {
        gain: {
          value: 0.56,
          cancelScheduledValues: vi.fn(),
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      gains.push(node);
      return node;
    },
    createBiquadFilter: () => {
      const node: MockFilter = {
        type: "lowpass",
        Q: { setValueAtTime: vi.fn() },
        frequency: {
          value: 220,
          cancelScheduledValues: vi.fn(),
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      filters.push(node);
      return node;
    },
    createBuffer: (_ch: number, len: number, sampleRate = 44100) => ({
      length: len,
      sampleRate,
      duration: len / sampleRate,
      getChannelData: () => new Float32Array(len),
    }),
    createBufferSource: () => {
      const src: MockBufferSource = {
        buffer: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      };
      bufferSources.push(src);
      return src;
    },
    createOscillator: () => {
      const osc: MockOscillator = {
        type: "sine",
        frequency: {
          value: 50,
          cancelScheduledValues: vi.fn(),
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      };
      oscillators.push(osc);
      return osc;
    },
  } as unknown as AudioContext;

  return { ctx, oscillators, gains, filters, bufferSources, close, resume };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("ToxicCommandoAudio", () => {
  it("never closes a shared AudioContext and disconnects master gain on dispose", () => {
    const fake = createFakeAudioContext("running");
    const audio = new ToxicCommandoAudio(() => fake.ctx);

    audio.unlock();
    audio.playUiMove();
    audio.playUiConfirm();
    audio.playUiBack();
    expect(fake.oscillators.length).toBeGreaterThanOrEqual(4);

    // Firing onended disconnects transient nodes
    const firstOsc = fake.oscillators[0];
    firstOsc?.onended?.();
    expect(firstOsc?.disconnect).toHaveBeenCalledTimes(1);

    audio.dispose();
    expect(fake.close).not.toHaveBeenCalled();
    expect(fake.gains[0]?.disconnect).toHaveBeenCalledTimes(1);
  });

  it("gates all SFX, engine loop, and music scheduling when AudioContext is suspended", () => {
    const fake = createFakeAudioContext("suspended");
    const audio = new ToxicCommandoAudio(() => fake.ctx);

    audio.setPlayingMusic(true, "horde");
    audio.setEngineLoop(true, 0.7, false);
    audio.handleEvents([{ type: "weapon-fire", weapon: "assault-rifle" }, { type: "emp-blast" }]);

    expect(fake.oscillators.length).toBe(0);
    expect(fake.bufferSources.length).toBe(0);
    expect(fake.resume).toHaveBeenCalled();

    audio.dispose();
  });

  it("handles every SimEvent type and pumps Carpenter darksynth music across calm, horde, and boss", () => {
    vi.useFakeTimers();
    const fake = createFakeAudioContext("running");
    const audio = new ToxicCommandoAudio(() => fake.ctx);

    const events: readonly SimEvent[] = [
      { type: "weapon-fire", weapon: "assault-rifle" },
      { type: "weapon-fire", weapon: "holo-shotgun" },
      { type: "weapon-fire", weapon: "flamethrower" },
      { type: "turret-fire" },
      { type: "reload-start" },
      { type: "reload-shell" },
      { type: "melee-swing", hitCount: 0 },
      { type: "melee-swing", hitCount: 2 },
      { type: "enemy-hit", crit: false },
      { type: "enemy-hit", crit: true },
      { type: "enemy-killed", kind: "roamer", roadkill: false },
      { type: "enemy-killed", kind: "sprinter", roadkill: true },
      { type: "explosion", x: 0, y: 1, z: 0, kind: "barrel" },
      { type: "explosion", x: 0, y: 1, z: 0, kind: "grenade" },
      { type: "explosion", x: 0, y: 1, z: 0, kind: "gate" },
      { type: "emp-blast" },
      { type: "winch-tick", pullingGate: false },
      { type: "winch-tick", pullingGate: true },
      { type: "vehicle-toggle", entered: true },
      { type: "vehicle-toggle", entered: false },
      { type: "pickup-crate" },
      { type: "skill-used", classId: "strike" },
      { type: "skill-used", classId: "operator" },
      { type: "skill-used", classId: "medic" },
      { type: "skill-used", classId: "defender" },
      { type: "player-hurt", amount: 15 },
      { type: "boss-spawned" },
      { type: "extraction-started" },
      { type: "mission-end", victory: true, rank: "S", score: 4500 },
      { type: "mission-end", victory: false, rank: "C", score: 800 },
    ];

    audio.handleEvents(events);
    expect(fake.oscillators.length).toBeGreaterThan(25);
    expect(fake.bufferSources.length).toBeGreaterThan(5);

    // Pump Carpenter darksynth across calm -> horde -> boss -> off
    audio.setPlayingMusic(true, "calm");
    vi.advanceTimersByTime(100);
    (fake.ctx as unknown as { currentTime: number }).currentTime += 0.6;
    audio.setPlayingMusic(true, "horde");
    vi.advanceTimersByTime(100);
    (fake.ctx as unknown as { currentTime: number }).currentTime += 0.6;
    audio.setPlayingMusic(true, "boss");
    vi.advanceTimersByTime(100);

    audio.setPlayingMusic(false, "calm");
    audio.dispose();
  });

  it("modulates Maverick engine loop across firm ground and mud with anchored linear ramps", () => {
    const fake = createFakeAudioContext("running");
    const audio = new ToxicCommandoAudio(() => fake.ctx);

    audio.setEngineLoop(true, 0.8, false);
    const engineOsc = fake.oscillators[0];
    const engineFilter = fake.filters[0];
    expect(engineOsc).toBeDefined();
    expect(engineFilter).toBeDefined();
    expect(engineOsc?.frequency.cancelScheduledValues).toHaveBeenCalled();
    expect(engineOsc?.frequency.setValueAtTime).toHaveBeenCalled();
    expect(engineOsc?.frequency.linearRampToValueAtTime).toHaveBeenCalled();

    // Mud bogging drops filter cutoff and engine pitch
    audio.setEngineLoop(true, 0.2, true);
    expect(engineFilter?.frequency.linearRampToValueAtTime).toHaveBeenCalledTimes(2);

    // Disabling engine loop stops and disconnects nodes
    audio.setEngineLoop(false, 0, false);
    expect(engineOsc?.stop).toHaveBeenCalledTimes(1);
    expect(engineOsc?.disconnect).toHaveBeenCalledTimes(1);

    audio.dispose();
  });

  it("deduplicates stacked simultaneous enemy-hit and explosion events in a single batch", () => {
    const fake = createFakeAudioContext("running");
    const audio = new ToxicCommandoAudio(() => fake.ctx);

    // 6-pellet shotgun hit in one tick should only schedule 1 hit oscillator, not 6 clipped duplicates
    audio.handleEvents([
      { type: "enemy-hit", crit: false },
      { type: "enemy-hit", crit: false },
      { type: "enemy-hit", crit: false },
      { type: "enemy-hit", crit: false },
      { type: "enemy-hit", crit: false },
      { type: "enemy-hit", crit: false },
    ]);
    expect(fake.oscillators.length).toBe(1);

    audio.dispose();
  });

  it("closes an owned fallback AudioContext on dispose and resumes suspended unlock", async () => {
    const fake = createFakeAudioContext("suspended");
    fake.resume.mockImplementation(() => {
      (fake.ctx as unknown as { state: AudioContextState }).state = "running";
      return Promise.resolve();
    });

    const originalWindow = globalThis.window;
    const MockCtor = vi.fn(() => fake.ctx);
    Object.defineProperty(globalThis, "window", {
      value: { AudioContext: MockCtor },
      configurable: true,
    });

    try {
      const audio = new ToxicCommandoAudio();
      audio.setPlayingMusic(true, "horde");
      audio.setEngineLoop(true, 0.5, false);
      audio.unlock();
      await Promise.resolve();
      await Promise.resolve();

      audio.playUiConfirm();
      expect(fake.oscillators.length).toBeGreaterThan(0);

      audio.dispose();
      // Idempotent second dispose
      audio.dispose();
      expect(fake.close).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(globalThis, "window", {
        value: originalWindow,
        configurable: true,
      });
    }
  });

  it("does not schedule masterGain AudioParam while AudioContext is suspended and deduplicates concurrent unlock() resumes", async () => {
    let resolveResume!: () => void;
    const fake = createFakeAudioContext("suspended");
    fake.resume.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveResume = () => {
            (fake.ctx as unknown as { state: AudioContextState }).state = "running";
            resolve();
          };
        }),
    );

    const audio = new ToxicCommandoAudio(() => fake.ctx);
    audio.unlock();
    audio.unlock();
    audio.unlock();

    // Suspended ensureContext must not touch masterGain.gain.setValueAtTime
    expect(fake.gains[0]?.gain.setValueAtTime).not.toHaveBeenCalled();
    // Concurrent unlock() calls must only invoke ctx.resume() once while pending
    expect(fake.resume).toHaveBeenCalledTimes(1);

    resolveResume();
    await Promise.resolve();
    await Promise.resolve();

    // Once resumed to running, masterGain syncs cleanly
    expect(fake.gains[0]?.gain.linearRampToValueAtTime).toHaveBeenCalledTimes(1);

    audio.dispose();
  });

  it("skips redundant steady-state engine loop AudioParam ramps and covers heavy explosion noise duration", () => {
    const fake = createFakeAudioContext("running");
    const audio = new ToxicCommandoAudio(() => fake.ctx);

    audio.setEngineLoop(true, 0.5, false);
    const engineOsc = fake.oscillators[0];
    const engineFilter = fake.filters[0];
    const engineGain = fake.gains[1];
    expect(engineOsc?.frequency.linearRampToValueAtTime).toHaveBeenCalledTimes(1);
    expect(engineFilter?.frequency.linearRampToValueAtTime).toHaveBeenCalledTimes(1);
    expect(engineGain?.gain.linearRampToValueAtTime).toHaveBeenCalledTimes(1);

    // Calling repeatedly at identical speed & mud state must not schedule redundant ramps
    for (let i = 0; i < 10; i += 1) {
      audio.setEngineLoop(true, 0.5, false);
    }
    expect(engineOsc?.frequency.linearRampToValueAtTime).toHaveBeenCalledTimes(1);
    expect(engineFilter?.frequency.linearRampToValueAtTime).toHaveBeenCalledTimes(1);
    expect(engineGain?.gain.linearRampToValueAtTime).toHaveBeenCalledTimes(1);

    // Stopping and restarting clears cached params so the new engine node ramps immediately
    audio.setEngineLoop(false, 0, false);
    audio.setEngineLoop(true, 0.5, false);
    const restartedOsc = fake.oscillators[1];
    expect(restartedOsc?.frequency.linearRampToValueAtTime).toHaveBeenCalledTimes(1);

    // Heavy explosion (gate: dur = 0.55s, stop = start + 0.57s) must fit inside noiseBuffer duration
    audio.handleEvents([{ type: "explosion", x: 0, y: 1.8, z: 12, kind: "gate" }]);
    const explosionSource = fake.bufferSources[0];
    expect(explosionSource?.buffer).not.toBeNull();
    const startArg = explosionSource?.start.mock.calls[0]?.[0] as number;
    const stopArg = explosionSource?.stop.mock.calls[0]?.[0] as number;
    expect(explosionSource?.buffer?.duration).toBeGreaterThanOrEqual(stopArg - startArg);

    audio.dispose();
  });

  it("plays crisp brass shell-click SFX for reload-shell when running and stays silent when suspended", () => {
    const running = createFakeAudioContext("running");
    const runningAudio = new ToxicCommandoAudio(() => running.ctx);

    runningAudio.handleEvents([{ type: "reload-shell" }]);
    expect(running.oscillators.length).toBe(2);
    expect(running.bufferSources.length).toBe(1);

    // Triggering onended disconnects scheduled click nodes cleanly
    for (const osc of running.oscillators) {
      osc.onended?.();
      expect(osc.disconnect).toHaveBeenCalledTimes(1);
    }
    const clickNoise = running.bufferSources[0];
    clickNoise?.onended?.();
    expect(clickNoise?.disconnect).toHaveBeenCalledTimes(1);

    // Direct playReloadShell() schedules another crisp brass click pair
    runningAudio.playReloadShell();
    expect(running.oscillators.length).toBe(4);
    expect(running.bufferSources.length).toBe(2);
    runningAudio.dispose();

    // Suspended context stays strictly silent for both event dispatch and direct calls
    const suspended = createFakeAudioContext("suspended");
    const suspendedAudio = new ToxicCommandoAudio(() => suspended.ctx);
    suspendedAudio.handleEvents([{ type: "reload-shell" }]);
    suspendedAudio.playReloadShell();
    expect(suspended.oscillators.length).toBe(0);
    expect(suspended.bufferSources.length).toBe(0);
    suspendedAudio.dispose();
  });
});
