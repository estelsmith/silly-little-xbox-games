import { afterEach, describe, expect, it, vi } from "vitest";
import { type MusicIntensityState, ToxicCommandoAudio } from "./audio.ts";
import type { SimEvent } from "./types.ts";

interface MockAudioParam {
  value: number;
  cancelScheduledValues: ReturnType<typeof vi.fn>;
  setValueAtTime: ReturnType<typeof vi.fn>;
  linearRampToValueAtTime: ReturnType<typeof vi.fn>;
  exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
}

interface MockOscillator {
  type: OscillatorType;
  frequency: MockAudioParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  onended: (() => void) | null;
}

interface MockGain {
  gain: MockAudioParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface MockFilter {
  type: BiquadFilterType;
  Q: MockAudioParam;
  frequency: MockAudioParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface MockDelay {
  delayTime: MockAudioParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface MockBufferSource {
  buffer: AudioBuffer | null;
  loop: boolean;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  onended: (() => void) | null;
}

function createMockAudioParam(initialValue: number): MockAudioParam {
  return {
    value: initialValue,
    cancelScheduledValues: vi.fn(),
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  };
}

function createFakeAudioContext(state: AudioContextState = "running") {
  const oscillators: MockOscillator[] = [];
  const gains: MockGain[] = [];
  const filters: MockFilter[] = [];
  const delays: MockDelay[] = [];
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
        gain: createMockAudioParam(0.56),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      gains.push(node);
      return node;
    },
    createBiquadFilter: () => {
      const node: MockFilter = {
        type: "lowpass",
        Q: createMockAudioParam(1),
        frequency: createMockAudioParam(220),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      filters.push(node);
      return node;
    },
    createDelay: () => {
      const node: MockDelay = {
        delayTime: createMockAudioParam(0),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      delays.push(node);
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
        loop: false,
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
        frequency: createMockAudioParam(50),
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

  return { ctx, oscillators, gains, filters, delays, bufferSources, close, resume };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("ToxicCommandoAudio", () => {
  it("never closes a shared AudioContext and disconnects master + studio FX buses on dispose", () => {
    const fake = createFakeAudioContext("running");
    const audio = new ToxicCommandoAudio(() => fake.ctx);

    audio.unlock();
    audio.playUiMove();
    audio.playUiConfirm();
    audio.playUiBack();
    expect(fake.oscillators.length).toBeGreaterThanOrEqual(4);
    expect(fake.delays.length).toBe(1);
    expect(fake.delays[0]?.delayTime.setValueAtTime).toHaveBeenCalledWith(0.388, 1.5);

    // Firing onended disconnects transient nodes
    const firstOsc = fake.oscillators[0];
    firstOsc?.onended?.();
    expect(firstOsc?.disconnect).toHaveBeenCalledTimes(1);

    audio.dispose();
    expect(fake.close).not.toHaveBeenCalled();
    expect(fake.gains[0]?.disconnect).toHaveBeenCalledTimes(1);
    expect(fake.delays[0]?.disconnect).toHaveBeenCalledTimes(1);
  });

  it("gates all SFX, continuous loops, rain, and music scheduling when AudioContext is suspended", () => {
    vi.useFakeTimers();
    const fake = createFakeAudioContext("suspended");
    const audio = new ToxicCommandoAudio(() => fake.ctx);

    audio.setMusicIntensity("horde");
    audio.setRainAmbience(true, false);
    audio.setEngineLoop(true, 0.7, true, 0.5);
    audio.handleEvents([
      { type: "weapon-fire", weapon: "assault-rifle" },
      { type: "reload-stage", weapon: "assault-rifle", stage: "bolt-rack" },
      { type: "range-target-hit", headshot: true, streak: 3 },
      { type: "hub-interact", station: "barracks" },
      { type: "fortification-built", kind: "shock-coil" },
      { type: "boss-attack", kind: "slam-impact" },
      { type: "zombie-vocal", kind: "slob-boss" },
      { type: "emp-blast" },
    ]);
    vi.advanceTimersByTime(25000);

    expect(fake.oscillators.length).toBe(0);
    expect(fake.bufferSources.length).toBe(0);
    expect(fake.delays.length).toBe(0);
    expect(fake.resume).toHaveBeenCalled();

    audio.dispose();
  });

  it("pumps all 4 John Carpenter 116 BPM adaptive states (hub, explore, horde, boss) across full bars and tears down cleanly", () => {
    vi.useFakeTimers();
    const fake = createFakeAudioContext("running");
    const mutableCtx = fake.ctx as unknown as { currentTime: number };
    const audio = new ToxicCommandoAudio(() => fake.ctx);

    const states: readonly MusicIntensityState[] = ["hub", "explore", "horde", "boss"];
    const stepCounts: Record<MusicIntensityState, number> = {
      silent: 0,
      hub: 0,
      explore: 0,
      horde: 0,
      boss: 0,
    };

    for (const state of states) {
      const beforeOsc = fake.oscillators.length;
      audio.setMusicIntensity(state);
      // Step through > 4 full bars (~8.4s at 116 BPM) so all 64 steps including bar-4 fills fire
      for (let tick = 0; tick < 68; tick += 1) {
        mutableCtx.currentTime += 0.13;
        vi.advanceTimersByTime(130);
      }
      stepCounts[state] = fake.oscillators.length - beforeOsc;
    }

    expect(stepCounts.hub).toBeGreaterThan(10);
    expect(stepCounts.explore).toBeGreaterThan(stepCounts.hub);
    expect(stepCounts.horde).toBeGreaterThan(stepCounts.explore);
    expect(stepCounts.boss).toBeGreaterThan(60);

    // Tape echo delay send + gated-reverb drum bus active
    expect(fake.delays.length).toBe(1);
    expect(fake.bufferSources.length).toBeGreaterThan(30);

    // Switching to silent stops sequencer, drone pad, and rain bed
    const oscBeforeSilent = fake.oscillators.length;
    audio.setMusicIntensity("silent");
    mutableCtx.currentTime += 2.0;
    vi.advanceTimersByTime(2000);
    expect(fake.oscillators.length).toBe(oscBeforeSilent);

    // Legacy setPlayingMusic("calm") shim maps cleanly to "explore"
    audio.setPlayingMusic(true, "calm");
    mutableCtx.currentTime += 0.5;
    vi.advanceTimersByTime(200);
    expect(fake.oscillators.length).toBeGreaterThan(oscBeforeSilent);
    audio.setPlayingMusic(false, "calm");

    audio.dispose();
  });

  it("handles every legacy and PS3 SimEvent type including all reload stages, range hits, hub stations, fortifications, boss attacks, and zombie vocals", () => {
    const fake = createFakeAudioContext("running");
    const mutableCtx = fake.ctx as unknown as { currentTime: number };
    const audio = new ToxicCommandoAudio(() => fake.ctx);

    const events: readonly SimEvent[] = [
      { type: "weapon-fire", weapon: "assault-rifle" },
      { type: "weapon-fire", weapon: "holo-shotgun" },
      { type: "weapon-fire", weapon: "flamethrower" },
      { type: "turret-fire" },
      { type: "reload-start" },
      { type: "reload-shell" },
      { type: "reload-stage", weapon: "assault-rifle", stage: "mag-out" },
      { type: "reload-stage", weapon: "assault-rifle", stage: "mag-in" },
      { type: "reload-stage", weapon: "flamethrower", stage: "mag-in" },
      { type: "reload-stage", weapon: "assault-rifle", stage: "bolt-rack" },
      { type: "reload-stage", weapon: "holo-shotgun", stage: "pump-rack" },
      { type: "reload-stage", weapon: "flamethrower", stage: "tank-hiss" },
      { type: "range-target-hit", headshot: false, streak: 1 },
      { type: "range-target-hit", headshot: true, streak: 4 },
      { type: "hub-interact", station: "barracks" },
      { type: "hub-interact", station: "locker" },
      { type: "hub-interact", station: "ammo" },
      { type: "hub-interact", station: "maverick" },
      { type: "fortification-built", kind: "barbed-wire" },
      { type: "fortification-built", kind: "shock-coil" },
      { type: "fortification-built", kind: "auto-turret" },
      { type: "boss-attack", kind: "slam-windup" },
      { type: "boss-attack", kind: "slam-impact" },
      { type: "boss-attack", kind: "charge-roar" },
      { type: "boss-attack", kind: "charge-crash" },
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
    expect(fake.oscillators.length).toBeGreaterThan(60);
    expect(fake.bufferSources.length).toBeGreaterThan(20);

    // Rate-limited zombie vocals across all 5 EnemyKinds
    const beforeVocals = fake.oscillators.length;
    audio.handleEvents([
      { type: "zombie-vocal", kind: "roamer" },
      { type: "zombie-vocal", kind: "sprinter" }, // Suppressed by cooldown at same timestamp
    ]);
    expect(fake.oscillators.length).toBe(beforeVocals + 1);

    // Advancing past cooldown plays each remaining archetype cleanly
    mutableCtx.currentTime += 1.2;
    audio.handleEvents([{ type: "zombie-vocal", kind: "sprinter" }]);
    mutableCtx.currentTime += 1.2;
    audio.handleEvents([{ type: "zombie-vocal", kind: "nuker" }]);
    mutableCtx.currentTime += 1.2;
    audio.handleEvents([{ type: "zombie-vocal", kind: "spitter" }]);
    // Slob boss vocal bypasses horde cooldown
    audio.handleEvents([{ type: "zombie-vocal", kind: "slob-boss" }]);
    expect(fake.oscillators.length).toBeGreaterThanOrEqual(beforeVocals + 6);

    audio.dispose();
  });

  it("scales Firing Range headshot TING! pitch upward with streak", () => {
    const fake = createFakeAudioContext("running");
    const audio = new ToxicCommandoAudio(() => fake.ctx);

    audio.handleEvents([{ type: "range-target-hit", headshot: true, streak: 1 }]);
    const streak1Freq = fake.oscillators[0]?.frequency.setValueAtTime.mock.calls[0]?.[0] as number;

    audio.handleEvents([{ type: "range-target-hit", headshot: true, streak: 6 }]);
    const streak6Freq = fake.oscillators[3]?.frequency.setValueAtTime.mock.calls[0]?.[0] as number;

    expect(streak1Freq).toBeCloseTo(1650, 1);
    expect(streak6Freq).toBeGreaterThan(streak1Freq);

    audio.dispose();
  });

  it("modulates multi-harmonic Maverick V8 engine, revBoost, and mud-churn squelch with anchored ramps", () => {
    const fake = createFakeAudioContext("running");
    const audio = new ToxicCommandoAudio(() => fake.ctx);

    audio.setEngineLoop(true, 0.8, false, 0);
    const engineOsc1 = fake.oscillators[0];
    const engineOsc2 = fake.oscillators[1];
    const engineFilter = fake.filters[fake.filters.length - 1];
    const engineGain = fake.gains[fake.gains.length - 1];
    expect(engineOsc1).toBeDefined();
    expect(engineOsc2).toBeDefined();
    expect(engineFilter).toBeDefined();
    expect(engineOsc1?.frequency.cancelScheduledValues).toHaveBeenCalled();
    expect(engineOsc1?.frequency.setValueAtTime).toHaveBeenCalled();
    expect(engineOsc1?.frequency.linearRampToValueAtTime).toHaveBeenCalledTimes(1);
    expect(engineOsc2?.frequency.linearRampToValueAtTime).toHaveBeenCalledTimes(1);
    expect(fake.bufferSources.length).toBe(0); // Firm ground -> no mud squelch loop

    // Steady-state calls skip redundant ramps
    for (let i = 0; i < 6; i += 1) {
      audio.setEngineLoop(true, 0.8, false, 0);
    }
    expect(engineOsc1?.frequency.linearRampToValueAtTime).toHaveBeenCalledTimes(1);
    expect(engineGain?.gain.linearRampToValueAtTime).toHaveBeenCalledTimes(1);

    // Hub revBoost raises RPM smoothly
    audio.setEngineLoop(true, 0, false, 0.9);
    expect(engineOsc1?.frequency.linearRampToValueAtTime).toHaveBeenCalledTimes(2);

    // Mud bogging while moving spawns looping wet mud-churn squelch layer + LFO
    audio.setEngineLoop(true, 0.45, true, 0);
    expect(engineFilter?.frequency.linearRampToValueAtTime).toHaveBeenCalledTimes(3);
    expect(fake.bufferSources.length).toBe(1);
    expect(fake.bufferSources[0]?.loop).toBe(true);

    // Exiting mud stops and disconnects mud squelch nodes
    audio.setEngineLoop(true, 0.6, false, 0);
    expect(fake.bufferSources[0]?.stop).toHaveBeenCalledTimes(1);
    expect(fake.bufferSources[0]?.disconnect).toHaveBeenCalledTimes(1);

    // Disabling engine loop stops and disconnects both V8 oscillators
    audio.setEngineLoop(false, 0, false);
    expect(engineOsc1?.stop).toHaveBeenCalledTimes(1);
    expect(engineOsc1?.disconnect).toHaveBeenCalledTimes(1);
    expect(engineOsc2?.stop).toHaveBeenCalledTimes(1);
    expect(engineOsc2?.disconnect).toHaveBeenCalledTimes(1);

    audio.dispose();
  });

  it("runs continuous pink-noise storm rain + occasional distant rolling thunder via syncContinuous and pauses cleanly on visibility hide", () => {
    vi.useFakeTimers();
    const listeners = new Map<string, () => void>();
    const fakeDoc = {
      hidden: false,
      visibilityState: "visible",
      addEventListener: vi.fn((event: string, fn: () => void) => {
        listeners.set(event, fn);
      }),
      removeEventListener: vi.fn((event: string) => {
        listeners.delete(event);
      }),
    };
    const originalDoc = globalThis.document;
    Object.defineProperty(globalThis, "document", {
      value: fakeDoc,
      configurable: true,
    });

    try {
      const fake = createFakeAudioContext("running");
      const mutableCtx = fake.ctx as unknown as { currentTime: number };
      const audio = new ToxicCommandoAudio(() => fake.ctx);

      audio.syncContinuous({
        music: "explore",
        engineActive: true,
        engineSpeedNorm: 0.4,
        engineInMud: false,
        rainActive: true,
        rainDampened: false,
      });

      const rainSource = fake.bufferSources.find((s) => s.loop);
      expect(rainSource).toBeDefined();

      // Advance past thunder interval -> distant rolling thunder schedules cleanly
      const beforeThunder = fake.bufferSources.length;
      mutableCtx.currentTime += 22;
      vi.advanceTimersByTime(22000);
      expect(fake.bufferSources.length).toBeGreaterThan(beforeThunder);

      // Simulate tab hidden -> all continuous loops, FX buses, and rain tear down
      fakeDoc.hidden = true;
      fakeDoc.visibilityState = "hidden";
      listeners.get("visibilitychange")?.();
      expect(rainSource?.stop).toHaveBeenCalledTimes(1);
      expect(fake.delays[0]?.disconnect).toHaveBeenCalledTimes(1);

      const sourcesWhileHidden = fake.bufferSources.length;
      mutableCtx.currentTime += 25;
      vi.advanceTimersByTime(25000);
      expect(fake.bufferSources.length).toBe(sourcesWhileHidden);

      // Simulate tab visible again -> music, rain, and engine resume cleanly
      fakeDoc.hidden = false;
      fakeDoc.visibilityState = "visible";
      listeners.get("visibilitychange")?.();
      mutableCtx.currentTime += 0.4;
      vi.advanceTimersByTime(200);
      expect(fake.bufferSources.length).toBeGreaterThan(sourcesWhileHidden);
      expect(fake.delays.length).toBe(2);

      audio.dispose();
    } finally {
      Object.defineProperty(globalThis, "document", {
        value: originalDoc,
        configurable: true,
      });
    }
  });

  it("deduplicates stacked simultaneous enemy-hit and explosion events in a single batch", () => {
    const fake = createFakeAudioContext("running");
    const audio = new ToxicCommandoAudio(() => fake.ctx);

    // 6-pellet shotgun hit in one tick should only schedule 1 hit tone + 1 thwack noise
    audio.handleEvents([
      { type: "enemy-hit", crit: false },
      { type: "enemy-hit", crit: false },
      { type: "enemy-hit", crit: false },
      { type: "enemy-hit", crit: false },
      { type: "enemy-hit", crit: false },
      { type: "enemy-hit", crit: false },
    ]);
    expect(fake.oscillators.length).toBe(1);
    expect(fake.bufferSources.length).toBe(1);

    // 4 stacked explosions in one tick cap at 2
    const oscBeforeExp = fake.oscillators.length;
    audio.handleEvents([
      { type: "explosion", x: 0, y: 1, z: 0, kind: "barrel" },
      { type: "explosion", x: 1, y: 1, z: 0, kind: "barrel" },
      { type: "explosion", x: 2, y: 1, z: 0, kind: "barrel" },
      { type: "explosion", x: 3, y: 1, z: 0, kind: "barrel" },
    ]);
    expect(fake.oscillators.length - oscBeforeExp).toBe(2);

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
      audio.setMusicIntensity("horde");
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

  it("covers heavy explosion noise duration and plays crisp reload-shell clicks", () => {
    const running = createFakeAudioContext("running");
    const runningAudio = new ToxicCommandoAudio(() => running.ctx);

    // Heavy explosion (gate: dur = 0.55s, stop = start + 0.57s) must fit inside noiseBuffer duration
    runningAudio.handleEvents([{ type: "explosion", x: 0, y: 1.8, z: 12, kind: "gate" }]);
    const explosionSource = running.bufferSources[0];
    expect(explosionSource?.buffer).not.toBeNull();
    const startArg = explosionSource?.start.mock.calls[0]?.[0] as number;
    const stopArg = explosionSource?.stop.mock.calls[0]?.[0] as number;
    expect(explosionSource?.buffer?.duration).toBeGreaterThanOrEqual(stopArg - startArg);

    const oscBefore = running.oscillators.length;
    const srcBefore = running.bufferSources.length;
    runningAudio.handleEvents([{ type: "reload-shell" }]);
    expect(running.oscillators.length - oscBefore).toBe(2);
    expect(running.bufferSources.length - srcBefore).toBe(1);

    // Triggering onended disconnects scheduled click nodes cleanly
    for (let i = oscBefore; i < running.oscillators.length; i += 1) {
      const osc = running.oscillators[i];
      osc?.onended?.();
      expect(osc?.disconnect).toHaveBeenCalledTimes(1);
    }
    const clickNoise = running.bufferSources[srcBefore];
    clickNoise?.onended?.();
    expect(clickNoise?.disconnect).toHaveBeenCalledTimes(1);

    runningAudio.playReloadShell();
    expect(running.oscillators.length - oscBefore).toBe(4);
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
