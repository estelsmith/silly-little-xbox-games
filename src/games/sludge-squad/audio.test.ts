import { afterEach, describe, expect, it, vi } from "vitest";
import { type MusicIntensityState, SludgeSquadAudio } from "./audio.ts";
import { AUDIO_ASSET_LIST } from "./assets/audio.generated.ts";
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

interface MockBufferSource {
  buffer: AudioBuffer | null;
  loop: boolean;
  playbackRate: MockAudioParam;
  detune: MockAudioParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  onended: ((ev: Event) => void) | null;
}

interface MockAudioBuffer extends AudioBuffer {
  readonly __url: string;
}

function createMockAudioParam(initialValue: number): MockAudioParam {
  const param: MockAudioParam = {
    value: initialValue,
    cancelScheduledValues: vi.fn(),
    setValueAtTime: vi.fn((val: number) => {
      param.value = val;
    }),
    linearRampToValueAtTime: vi.fn((val: number) => {
      param.value = val;
    }),
    exponentialRampToValueAtTime: vi.fn((val: number) => {
      param.value = val;
    }),
  };
  return param;
}

function createFakeAudioContext(state: AudioContextState = "running") {
  const oscillators: MockOscillator[] = [];
  const gains: MockGain[] = [];
  const filters: MockFilter[] = [];
  const bufferSources: MockBufferSource[] = [];
  const convolvers: Array<{
    buffer: AudioBuffer | null;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }> = [];
  const compressors: Array<{
    threshold: MockAudioParam;
    knee: MockAudioParam;
    ratio: MockAudioParam;
    attack: MockAudioParam;
    release: MockAudioParam;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }> = [];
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
        gain: createMockAudioParam(1),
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
        frequency: createMockAudioParam(1200),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      filters.push(node);
      return node;
    },
    createConvolver: () => {
      const node = {
        buffer: null as AudioBuffer | null,
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      convolvers.push(node);
      return node;
    },
    createDynamicsCompressor: () => {
      const node = {
        threshold: createMockAudioParam(-12),
        knee: createMockAudioParam(18),
        ratio: createMockAudioParam(4),
        attack: createMockAudioParam(0.003),
        release: createMockAudioParam(0.18),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      compressors.push(node);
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
        playbackRate: createMockAudioParam(1),
        detune: createMockAudioParam(0),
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
        frequency: createMockAudioParam(440),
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

  return {
    ctx,
    oscillators,
    gains,
    filters,
    bufferSources,
    convolvers,
    compressors,
    close,
    resume,
  };
}

function createImmediateMockLoader() {
  return vi.fn((url: string): Promise<AudioBuffer> => {
    return Promise.resolve({
      __url: url,
      length: 44100,
      sampleRate: 44100,
      duration: 1.0,
      numberOfChannels: 2,
      getChannelData: () => new Float32Array(44100),
      copyFromChannel: vi.fn(),
      copyToChannel: vi.fn(),
    } as unknown as MockAudioBuffer);
  });
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 40; i += 1) {
    await Promise.resolve();
  }
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("SludgeSquadAudio", () => {
  it("never closes a shared AudioContext and disconnects SoundBank + UI buses on dispose", async () => {
    const fake = createFakeAudioContext("running");
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    audio.unlock();
    await flushMicrotasks();

    expect(loader).toHaveBeenCalledTimes(AUDIO_ASSET_LIST.length);
    expect(fake.convolvers.length).toBe(1);
    expect(fake.compressors.length).toBe(1);

    audio.playUiMove();
    audio.playUiConfirm();
    audio.playUiBack();
    expect(fake.oscillators.length).toBeGreaterThanOrEqual(4);

    // Firing onended disconnects transient UI oscillators
    const firstOsc = fake.oscillators[0];
    firstOsc?.onended?.();
    expect(firstOsc?.disconnect).toHaveBeenCalledTimes(1);

    audio.dispose();
    expect(fake.close).not.toHaveBeenCalled();
    expect(fake.gains[0]?.disconnect).toHaveBeenCalledTimes(1);
    expect(fake.convolvers[0]?.disconnect).toHaveBeenCalledTimes(1);
    expect(fake.compressors[0]?.disconnect).toHaveBeenCalledTimes(1);

    // Idempotent second dispose
    audio.dispose();
    expect(fake.close).not.toHaveBeenCalled();
  });

  it("gates all SFX, continuous loops, rain, and music scheduling when AudioContext is suspended", () => {
    vi.useFakeTimers();
    const fake = createFakeAudioContext("suspended");
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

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
    vi.advanceTimersByTime(30000);

    expect(fake.oscillators.length).toBe(0);
    expect(fake.bufferSources.length).toBe(0);
    expect(fake.resume).toHaveBeenCalled();

    audio.dispose();
  });

  it("crossfades all 4 80s horror darksynth tracks (hub, explore, horde, boss) and stops cleanly on silent", async () => {
    const fake = createFakeAudioContext("running");
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    audio.unlock();
    await flushMicrotasks();

    const states: readonly Exclude<MusicIntensityState, "silent">[] = [
      "hub",
      "explore",
      "horde",
      "boss",
    ];
    for (const state of states) {
      const before = fake.bufferSources.length;
      audio.setMusicIntensity(state);
      expect(fake.bufferSources.length).toBeGreaterThan(before);
    }

    const loopingMusic = fake.bufferSources.filter((src) => src.loop);
    expect(loopingMusic.length).toBeGreaterThanOrEqual(4);

    // Switching to silent fades out active music without spawning new sources
    const countBeforeSilent = fake.bufferSources.length;
    audio.setMusicIntensity("silent");
    expect(fake.bufferSources.length).toBe(countBeforeSilent);

    // Legacy setPlayingMusic("calm") shim maps cleanly to "explore"
    audio.setPlayingMusic(true, "calm");
    expect(fake.bufferSources.length).toBeGreaterThan(countBeforeSilent);
    audio.setPlayingMusic(false, "calm");

    audio.dispose();
  });

  it("auto-starts desired music and rain loops once async SoundBank preload resolves", async () => {
    const fake = createFakeAudioContext("running");
    let releasePreload: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      releasePreload = resolve;
    });
    const loader = vi.fn(async (url: string): Promise<AudioBuffer> => {
      await gate;
      return {
        __url: url,
        length: 44100,
        sampleRate: 44100,
        duration: 1.0,
        numberOfChannels: 2,
        getChannelData: () => new Float32Array(44100),
      } as unknown as AudioBuffer;
    });

    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });
    audio.syncContinuous({
      music: "hub",
      engineActive: true,
      engineSpeedNorm: 0.4,
      engineInMud: true,
      engineRevBoost: 0.2,
    });

    // Before preload finishes, no buffer sources have started yet
    expect(fake.bufferSources.length).toBe(0);

    // Once buffers decode, music + rain + V8 + mud loops start automatically
    releasePreload();
    await flushMicrotasks();

    const loopingSources = fake.bufferSources.filter((src) => src.loop);
    expect(loopingSources.length).toBeGreaterThanOrEqual(4);

    audio.dispose();
  });

  it("plays studio audio samples for every SimEvent type, deduplicates stacked hits, and rate-limits zombie vocals", async () => {
    const fake = createFakeAudioContext("running");
    const mutableCtx = fake.ctx as unknown as { currentTime: number };
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    audio.unlock();
    await flushMicrotasks();

    const events: readonly SimEvent[] = [
      { type: "weapon-fire", weapon: "assault-rifle" },
      { type: "weapon-fire", weapon: "holo-shotgun" },
      { type: "weapon-fire", weapon: "flamethrower" },
      { type: "turret-fire" },
      { type: "drone-fire" },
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
      { type: "explosion", x: 0, y: 1, z: 0, kind: "gate" }, // Capped at 2 per tick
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
    expect(fake.bufferSources.length).toBeGreaterThanOrEqual(35);

    // Finish active mock voices before verifying cooldown & deduplication behavior
    for (const src of fake.bufferSources) {
      src.onended?.({} as Event);
    }

    // Rate-limited zombie vocals across all 5 EnemyKinds
    const beforeVocals = fake.bufferSources.length;
    audio.handleEvents([
      { type: "zombie-vocal", kind: "roamer" },
      { type: "zombie-vocal", kind: "sprinter" }, // Suppressed by 0.9s cooldown
    ]);
    expect(fake.bufferSources.length).toBe(beforeVocals + 1);

    mutableCtx.currentTime += 1.2;
    audio.handleEvents([{ type: "zombie-vocal", kind: "sprinter" }]);
    mutableCtx.currentTime += 1.2;
    audio.handleEvents([{ type: "zombie-vocal", kind: "nuker" }]);
    mutableCtx.currentTime += 1.2;
    audio.handleEvents([{ type: "zombie-vocal", kind: "spitter" }]);
    // Slob boss vocal bypasses horde cooldown
    audio.handleEvents([{ type: "zombie-vocal", kind: "slob-boss" }]);
    expect(fake.bufferSources.length).toBe(beforeVocals + 5);

    // Single-tick deduplication caps stacked hits & kills
    mutableCtx.currentTime += 1.0;
    const beforeDedup = fake.bufferSources.length;
    audio.handleEvents([
      { type: "enemy-hit", crit: false },
      { type: "enemy-hit", crit: false },
      { type: "enemy-hit", crit: true },
      { type: "enemy-hit", crit: true },
      { type: "enemy-killed", kind: "roamer", roadkill: false },
      { type: "enemy-killed", kind: "roamer", roadkill: false },
      { type: "enemy-killed", kind: "sprinter", roadkill: true },
      { type: "enemy-killed", kind: "sprinter", roadkill: true },
    ]);
    expect(fake.bufferSources.length).toBe(beforeDedup + 4);

    audio.dispose();
  });

  it("routes grenade and fireball explosions to grenade-explosion group, barrel and gate to explosion-heavy, and attenuates by distance", async () => {
    const fake = createFakeAudioContext("running");
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    audio.unlock();
    await flushMicrotasks();

    audio.setListenerPosition(0, 0);

    const beforeGrenade = fake.bufferSources.length;
    audio.handleEvents([{ type: "explosion", x: 3, y: 1, z: 0, kind: "grenade" }]);
    const grenadeSrc = fake.bufferSources[beforeGrenade];
    const grenadeUrl = (grenadeSrc?.buffer as MockAudioBuffer | null)?.__url ?? "";
    expect(grenadeUrl).toMatch(/grenade-explosion-[12]\.mp3/);

    const beforeFireball = fake.bufferSources.length;
    audio.handleEvents([{ type: "explosion", x: 3, y: 1, z: 0, kind: "fireball" }]);
    const fireballSrc = fake.bufferSources[beforeFireball];
    const fireballUrl = (fireballSrc?.buffer as MockAudioBuffer | null)?.__url ?? "";
    expect(fireballUrl).toMatch(/grenade-explosion-[12]\.mp3/);
    expect(fireballSrc?.playbackRate.value ?? 0).toBeGreaterThan(1.0);

    const beforeBarrel = fake.bufferSources.length;
    audio.handleEvents([{ type: "explosion", x: 3, y: 1, z: 0, kind: "barrel" }]);
    const barrelSrc = fake.bufferSources[beforeBarrel];
    const barrelUrl = (barrelSrc?.buffer as MockAudioBuffer | null)?.__url ?? "";
    expect(barrelUrl).toMatch(/explosion-heavy-[12]\.mp3/);

    const beforeGate = fake.bufferSources.length;
    audio.handleEvents([{ type: "explosion", x: 3, y: 1, z: 0, kind: "gate" }]);
    const gateSrc = fake.bufferSources[beforeGate];
    const gateUrl = (gateSrc?.buffer as MockAudioBuffer | null)?.__url ?? "";
    expect(gateUrl).toMatch(/explosion-heavy-[12]\.mp3/);

    // Release active voices and compare close vs distant explosion voice gains
    for (const src of fake.bufferSources) {
      src.onended?.({} as Event);
    }

    const gainsBeforeClose = fake.gains.length;
    audio.handleEvents([{ type: "explosion", x: 2, y: 1, z: 0, kind: "grenade" }], { x: 0, z: 0 });
    const closeGainNode = fake.gains[gainsBeforeClose];
    const closeGain = closeGainNode?.gain.value ?? 0;

    const gainsBeforeFar = fake.gains.length;
    audio.handleEvents([{ type: "explosion", x: 48, y: 1, z: 0, kind: "grenade" }], { x: 0, z: 0 });
    const farGainNode = fake.gains[gainsBeforeFar];
    const farGain = farGainNode?.gain.value ?? 0;

    expect(closeGain).toBeGreaterThan(farGain);
    expect(farGain).toBeGreaterThan(0);

    audio.dispose();
  });

  it("plays vehicle-ignition on enter, vehicle-shutoff on exit, blends v8-engine-loop smoothly, and contains no vehicle-door asset", async () => {
    const assetIds = AUDIO_ASSET_LIST.map((asset) => asset.id);
    expect(assetIds).toContain("vehicle-ignition");
    expect(assetIds).toContain("vehicle-shutoff");
    expect(assetIds).not.toContain("vehicle-door");

    const fake = createFakeAudioContext("running");
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    audio.unlock();
    await flushMicrotasks();

    const beforeEnter = fake.bufferSources.length;
    audio.handleEvents([{ type: "vehicle-toggle", entered: true }]);
    const enterSrc = fake.bufferSources[beforeEnter];
    const enterUrl = (enterSrc?.buffer as MockAudioBuffer | null)?.__url ?? "";
    expect(enterUrl).toMatch(/vehicle-ignition\.mp3/);

    // Rising edge of v8-engine-loop fades in over ~0.35s to blend cleanly under ignition roar
    const gainsBeforeEngine = fake.gains.length;
    audio.setEngineLoop(true, 0.0, false, 0);
    const engineGainNode = fake.gains[gainsBeforeEngine];
    const fadeInRamp = engineGainNode?.gain.linearRampToValueAtTime.mock.calls.at(-1);
    expect(fadeInRamp?.[1]).toBeCloseTo(fake.ctx.currentTime + 0.35, 2);

    const beforeExit = fake.bufferSources.length;
    audio.handleEvents([{ type: "vehicle-toggle", entered: false }]);
    const exitSrc = fake.bufferSources[beforeExit];
    const exitUrl = (exitSrc?.buffer as MockAudioBuffer | null)?.__url ?? "";
    expect(exitUrl).toMatch(/vehicle-shutoff\.mp3/);

    audio.dispose();
  });

  it("plays the M4 ar-shot group pitched down for truck and auto-turret machine gun fire", async () => {
    const fake = createFakeAudioContext("running");
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    audio.unlock();
    await flushMicrotasks();

    const before = fake.bufferSources.length;
    audio.handleEvents([{ type: "turret-fire" }]);
    const turretSrc = fake.bufferSources[before];
    const turretUrl = (turretSrc?.buffer as MockAudioBuffer | null)?.__url ?? "";
    const turretRate = turretSrc?.playbackRate.value ?? 0;

    expect(turretUrl).toMatch(/ar-shot-[123]\.mp3/);
    expect(turretRate).toBeGreaterThan(0.65);
    expect(turretRate).toBeLessThan(0.85);

    audio.dispose();
  });

  it("scales Firing Range headshot steel TING! playbackRate upward with streak", async () => {
    const fake = createFakeAudioContext("running");
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    audio.unlock();
    await flushMicrotasks();

    audio.handleEvents([{ type: "range-target-hit", headshot: true, streak: 1 }]);
    const streak1Rate = fake.bufferSources[0]?.playbackRate.value ?? 0;

    audio.handleEvents([{ type: "range-target-hit", headshot: true, streak: 6 }]);
    const streak6Rate = fake.bufferSources[1]?.playbackRate.value ?? 0;

    expect(streak1Rate).toBeCloseTo(1.1, 2);
    expect(streak6Rate).toBeGreaterThan(streak1Rate);

    audio.dispose();
  });

  it("falls back to lightweight procedural cue if fired before SoundBank buffers finish loading", () => {
    const fake = createFakeAudioContext("running");
    const neverResolvingLoader = vi.fn(() => new Promise<AudioBuffer | null>(() => {}));
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader: neverResolvingLoader });

    audio.handleEvents([
      { type: "weapon-fire", weapon: "assault-rifle" },
      { type: "weapon-fire", weapon: "holo-shotgun" },
      { type: "weapon-fire", weapon: "flamethrower" },
      { type: "turret-fire" },
      { type: "drone-fire" },
      { type: "reload-shell" },
      { type: "range-target-hit", headshot: true, streak: 2 },
      { type: "hub-interact", station: "locker" },
      { type: "hub-interact", station: "ammo" },
      { type: "hub-interact", station: "maverick" },
      { type: "fortification-built", kind: "auto-turret" },
      { type: "explosion", x: 0, y: 0, z: 0, kind: "barrel" },
      { type: "emp-blast" },
      { type: "vehicle-toggle", entered: true },
      { type: "vehicle-toggle", entered: false },
    ]);

    expect(fake.oscillators.length).toBeGreaterThanOrEqual(14);
    audio.dispose();
  });

  it("modulates V8 engine loop + mud churn loop and triggers periodic storm thunder", async () => {
    vi.useFakeTimers();
    const fake = createFakeAudioContext("running");
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    audio.unlock();
    await flushMicrotasks();

    audio.syncContinuous({
      music: "explore",
      engineActive: true,
      engineSpeedNorm: 0.7,
      engineInMud: true,
      engineRevBoost: 0.25,
      rainActive: true,
      rainDampened: false,
    });

    const beforeThunder = fake.bufferSources.length;
    vi.advanceTimersByTime(22500);
    expect(fake.bufferSources.length).toBeGreaterThan(beforeThunder);

    // Stopping engine and rain fades loops cleanly and stops thunder timer
    audio.syncContinuous({
      music: "silent",
      engineActive: false,
      engineSpeedNorm: 0,
      engineInMud: false,
      rainActive: false,
      rainDampened: true,
    });
    const afterStop = fake.bufferSources.length;
    vi.advanceTimersByTime(45000);
    expect(fake.bufferSources.length).toBe(afterStop);

    audio.dispose();
  });

  it("drives the flamethrower as a seamless continuous loop while firing and fades cleanly on release", async () => {
    vi.useFakeTimers();
    const fake = createFakeAudioContext("running");
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    audio.unlock();
    await flushMicrotasks();

    const before = fake.bufferSources.length;
    audio.handleEvents([{ type: "weapon-fire", weapon: "flamethrower" }]);
    // Second rapid tick while trigger is held reuses the active loop without spawning a second voice
    vi.advanceTimersByTime(70);
    audio.handleEvents([{ type: "weapon-fire", weapon: "flamethrower" }]);

    const flamerLoops = fake.bufferSources.slice(before).filter((src) => src.loop);
    expect(flamerLoops.length).toBe(1);

    // Releasing trigger fades out and stops the flamethrower loop after the hold window
    vi.advanceTimersByTime(400);
    expect(flamerLoops[0]?.stop).toHaveBeenCalled();

    audio.dispose();
  });

  it("suspends SoundBank on document visibilitychange hide and resumes cleanly on show", async () => {
    let visibilityListener: () => void = () => {};
    const fakeDocument = {
      hidden: false,
      visibilityState: "visible",
      addEventListener: vi.fn((event: string, listener: () => void) => {
        if (event === "visibilitychange") {
          visibilityListener = listener;
        }
      }),
      removeEventListener: vi.fn(),
    };
    vi.stubGlobal("document", fakeDocument);

    const fake = createFakeAudioContext("running");
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    audio.unlock();
    await flushMicrotasks();
    audio.setMusicIntensity("horde");

    fakeDocument.hidden = true;
    fakeDocument.visibilityState = "hidden";
    visibilityListener();

    const countWhileHidden = fake.bufferSources.length;
    audio.handleEvents([{ type: "weapon-fire", weapon: "assault-rifle" }]);
    expect(fake.bufferSources.length).toBe(countWhileHidden);

    fakeDocument.hidden = false;
    fakeDocument.visibilityState = "visible";
    visibilityListener();

    audio.handleEvents([{ type: "weapon-fire", weapon: "assault-rifle" }]);
    expect(fake.bufferSources.length).toBeGreaterThan(countWhileHidden);

    audio.dispose();
    vi.unstubAllGlobals();
  });

  it("closes an owned fallback AudioContext on dispose when no shared context is provided", () => {
    const fake = createFakeAudioContext("running");
    vi.stubGlobal("window", {
      AudioContext: vi.fn(() => fake.ctx),
    });
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(undefined, { loader });

    audio.unlock();
    audio.dispose();
    expect(fake.close).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
