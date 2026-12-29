import { afterEach, describe, expect, it, vi } from "vitest";
import { SoundBank } from "../../shared/soundAssets.ts";
import {
  computeStereoPan,
  computeVehicleTransmission,
  type MusicIntensityState,
  PRIORITY_AUDIO_IDS,
  SludgeSquadAudio,
} from "./audio.ts";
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

interface MockPanner {
  pan: MockAudioParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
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
  const panners: MockPanner[] = [];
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
    createStereoPanner: () => {
      const node: MockPanner = {
        pan: createMockAudioParam(0),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      panners.push(node);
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
    panners,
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
    expect(AUDIO_ASSET_LIST.length).toBe(106);
    expect(fake.convolvers.length).toBe(1);
    expect(fake.compressors.length).toBe(1);

    // Compiled UI clips play via SoundBank when loaded (zero oscillator fallback)
    const beforeUi = fake.bufferSources.length;
    audio.playUiMove();
    audio.playUiConfirm();
    audio.playUiBack();
    expect(fake.oscillators.length).toBe(0);
    const uiUrls = fake.bufferSources
      .slice(beforeUi)
      .map((s) => (s.buffer as MockAudioBuffer | null)?.__url ?? "");
    expect(uiUrls[0]).toMatch(/ui-focus\.mp3/);
    expect(uiUrls[1]).toMatch(/ui-confirm\.mp3/);
    expect(uiUrls[2]).toMatch(/ui-back\.mp3/);

    // Firing onended disconnects transient buffer source voice nodes
    const firstSrc = fake.bufferSources[beforeUi];
    firstSrc?.onended?.({} as Event);
    expect(firstSrc?.disconnect).toHaveBeenCalledTimes(1);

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
      { type: "fortification-built", kind: "barbed-wire" },
      { type: "fortification-built", kind: "shock-coil" },
      { type: "fortification-built", kind: "auto-turret" },
      { type: "fortification-built", kind: "floodlight-generator" },
      { type: "boss-attack", kind: "slam-windup", x: 10, z: 0 },
      { type: "boss-attack", kind: "slam-impact", x: 10, z: 0 },
      { type: "boss-attack", kind: "charge-roar", x: -10, z: 0 },
      { type: "boss-attack", kind: "charge-crash", x: -10, z: 0 },
      { type: "boss-attack", kind: "artillery-launch", x: 8, z: 5 },
      { type: "boss-attack", kind: "goon-slam", x: -6, z: 4 },
      { type: "weapon-swap", weapon: "holo-shotgun" },
      { type: "footstep", surface: "mud" },
      { type: "footstep", surface: "concrete" },
      { type: "sludge-emerge", x: 6, z: 8 },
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

  it("plays dedicated .50-cal turret-hmg-shot group for truck and auto-turret machine gun fire with stereo pan", async () => {
    const fake = createFakeAudioContext("running");
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    audio.unlock();
    await flushMicrotasks();

    audio.setListenerPosition(0, 0, 0);
    const before = fake.bufferSources.length;
    const pannersBefore = fake.panners.length;
    audio.handleEvents([{ type: "turret-fire", x: 10, z: 0 }]);
    const turretSrc = fake.bufferSources[before];
    const turretUrl = (turretSrc?.buffer as MockAudioBuffer | null)?.__url ?? "";

    expect(turretUrl).toMatch(/turret-hmg-shot-[123]\.mp3/);
    expect(fake.panners.length).toBe(pannersBefore + 1);
    expect(fake.panners[pannersBefore]?.pan.value).toBeCloseTo(0.85, 2);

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
      { type: "hub-interact", station: "barracks" },
      { type: "hub-interact", station: "locker" },
      { type: "hub-interact", station: "ammo" },
      { type: "fortification-built", kind: "auto-turret" },
      { type: "explosion", x: 0, y: 0, z: 0, kind: "barrel" },
      { type: "emp-blast" },
      { type: "vehicle-toggle", entered: true },
      { type: "vehicle-toggle", entered: false },
      { type: "mission-end", victory: true, rank: "A", score: 3100 },
      { type: "mission-end", victory: false, rank: "C", score: 500 },
    ]);
    audio.playUiMove();
    audio.playUiConfirm();
    audio.playUiBack();

    expect(fake.oscillators.length).toBeGreaterThanOrEqual(23);
    const firstOsc = fake.oscillators[0];
    firstOsc?.onended?.();
    expect(firstOsc?.disconnect).toHaveBeenCalledTimes(1);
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

  it("computes clamped 3D stereo pan accurately for left, right, front, behind, close, rotated yaw & non-finite inputs", () => {
    // Facing +Z (yaw = 0): +X is right (+0.85), -X is left (-0.85), +Z/-Z are centered (0)
    expect(computeStereoPan(0, 0, 0, 10, 0)).toBeCloseTo(0.85, 5);
    expect(computeStereoPan(0, 0, 0, -10, 0)).toBeCloseTo(-0.85, 5);
    expect(computeStereoPan(0, 0, 0, 0, 12)).toBeCloseTo(0, 5);
    expect(computeStereoPan(0, 0, 0, 0, -12)).toBeCloseTo(0, 5);

    // 45-degree front-right -> sin(45) * 0.85
    expect(computeStereoPan(0, 0, 0, 10, 10)).toBeCloseTo(Math.SQRT1_2 * 0.85, 4);

    // Within 0.5m deadzone -> 0
    expect(computeStereoPan(5, 5, 0, 5.2, 5.1)).toBe(0);

    // Facing +X (yaw = +PI/2): right is -Z, left is +Z
    expect(computeStereoPan(0, 0, Math.PI / 2, 0, -10)).toBeCloseTo(0.85, 5);
    expect(computeStereoPan(0, 0, Math.PI / 2, 0, 10)).toBeCloseTo(-0.85, 5);

    // Facing -Z (yaw = PI): right is -X, left is +X
    expect(computeStereoPan(0, 0, Math.PI, -10, 0)).toBeCloseTo(0.85, 5);
    expect(computeStereoPan(0, 0, Math.PI, 10, 0)).toBeCloseTo(-0.85, 5);

    // Non-finite inputs return 0 safely
    expect(computeStereoPan(Number.NaN, 0, 0, 10, 0)).toBe(0);
    expect(computeStereoPan(0, 0, Number.POSITIVE_INFINITY, 10, 0)).toBe(0);
    expect(computeStereoPan(0, 0, 0, Number.NaN, 10)).toBe(0);
  });

  it("supports setMuted()/isMuted() smoothly across SoundBank master bus and uiMasterGain without closing shared context", async () => {
    const fake = createFakeAudioContext("running");
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    expect(audio.isMuted()).toBe(false);
    // Pre-unlock mute initializes buses at 0
    audio.setMuted(true);
    expect(audio.isMuted()).toBe(true);

    audio.unlock();
    await flushMicrotasks();

    // gains[0] is uiMasterGain, gains[1] is SoundBank masterBus
    const uiMaster = fake.gains[0];
    const bankMaster = fake.gains[1];
    expect(uiMaster?.gain.value).toBe(0);
    expect(bankMaster?.gain.value).toBe(0);

    // Unmuting ramps master buses back to active gain levels with anchored ramps
    audio.setMuted(false);
    expect(audio.isMuted()).toBe(false);
    expect(uiMaster?.gain.cancelScheduledValues).toHaveBeenCalled();
    expect(uiMaster?.gain.linearRampToValueAtTime).toHaveBeenCalledWith(
      0.45,
      fake.ctx.currentTime + 0.03,
    );
    expect(bankMaster?.gain.linearRampToValueAtTime).toHaveBeenCalledWith(
      0.94,
      fake.ctx.currentTime + 0.03,
    );

    // Re-muting ramps back down to 0
    audio.setMuted(true);
    expect(uiMaster?.gain.value).toBe(0);
    expect(bankMaster?.gain.value).toBe(0);

    audio.dispose();
    expect(fake.close).not.toHaveBeenCalled();
  });

  it("re-syncs muted gains and keeps SoundBank suspended when setMuted(true) is called while AudioContext is suspended and later resumes", async () => {
    const fake = createFakeAudioContext("suspended");
    const mutableCtx = fake.ctx as unknown as { state: AudioContextState };
    let resolveResume: () => void = () => {};
    fake.resume.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveResume = () => {
            mutableCtx.state = "running";
            resolve();
          };
        }),
    );

    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    // Attach suspended AudioContext while still unmuted (gains start at 0.45 / 0.94)
    audio.unlock();
    audio.setMusicIntensity("horde");

    const uiMaster = fake.gains[0];
    const bankMaster = fake.gains[1];
    expect(uiMaster?.gain.value).toBeCloseTo(0.45, 5);
    expect(bankMaster?.gain.value).toBeCloseTo(0.94, 5);

    // Mute while ctx.state === "suspended": no AudioParam ramps yet, SoundBank state updates immediately
    audio.setMuted(true);
    expect(audio.isMuted()).toBe(true);
    expect(uiMaster?.gain.linearRampToValueAtTime).not.toHaveBeenCalled();
    expect(bankMaster?.gain.linearRampToValueAtTime).not.toHaveBeenCalled();

    // Resolving ctx.resume() must immediately sync both master gains to 0 and keep SoundBank muted/suspended
    resolveResume();
    await flushMicrotasks();

    expect(uiMaster?.gain.value).toBe(0);
    expect(bankMaster?.gain.value).toBe(0);
    expect(uiMaster?.gain.linearRampToValueAtTime).toHaveBeenCalledWith(
      0,
      fake.ctx.currentTime + 0.03,
    );
    expect(fake.bufferSources.length).toBe(0);
    expect(fake.oscillators.length).toBe(0);

    // Triggering UI/gameplay cues while still muted spawns no audible voices or fallback oscillators
    audio.playUiMove();
    audio.handleEvents([{ type: "weapon-fire", weapon: "assault-rifle" }]);
    expect(fake.bufferSources.length).toBe(0);
    expect(fake.oscillators.length).toBe(0);

    // Unmuting restores both master gains and starts the queued adaptive music layer
    audio.setMuted(false);
    expect(uiMaster?.gain.value).toBeCloseTo(0.45, 5);
    expect(bankMaster?.gain.value).toBeCloseTo(0.94, 5);
    expect(fake.bufferSources.some((src) => src.loop)).toBe(true);

    audio.dispose();
    expect(fake.close).not.toHaveBeenCalled();
  });

  it("routes all 20 new compiled clips (UI, stingers, per-class skills, footsteps, swap, emerge, Goon roar, artillery) with spatial pan", async () => {
    const fake = createFakeAudioContext("running");
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    const expectedNewIds = [
      "ui-focus",
      "ui-confirm",
      "ui-back",
      "ui-terminal-open",
      "stinger-victory",
      "stinger-defeat",
      "turret-hmg-shot-1",
      "turret-hmg-shot-2",
      "footstep-mud-1",
      "footstep-mud-2",
      "footstep-concrete-1",
      "footstep-concrete-2",
      "weapon-swap",
      "sludge-emerge",
      "skill-fireball",
      "skill-drone",
      "skill-heal-dome",
      "skill-barricade",
      "goon-roar",
      "artillery-launch",
    ];
    const assetIds = AUDIO_ASSET_LIST.map((a) => a.id);
    for (const id of expectedNewIds) {
      expect(assetIds).toContain(id);
    }

    audio.unlock();
    await flushMicrotasks();
    audio.setListenerPosition(0, 0, 0);

    const recordUrl = (fn: () => void): { url: string; pan: number | undefined } => {
      const beforeSrc = fake.bufferSources.length;
      const beforePan = fake.panners.length;
      fn();
      const src = fake.bufferSources[beforeSrc];
      const url = (src?.buffer as MockAudioBuffer | null)?.__url ?? "";
      const pan = fake.panners.length > beforePan ? fake.panners[beforePan]?.pan.value : undefined;
      return { url, pan };
    };

    expect(
      recordUrl(() => {
        audio.handleEvents([{ type: "hub-interact", station: "barracks" }]);
      }).url,
    ).toMatch(/ui-terminal-open\.mp3/);
    expect(
      recordUrl(() => {
        audio.handleEvents([{ type: "skill-used", classId: "strike" }]);
      }).url,
    ).toMatch(/skill-fireball\.mp3/);
    expect(
      recordUrl(() => {
        audio.handleEvents([{ type: "skill-used", classId: "operator" }]);
      }).url,
    ).toMatch(/skill-drone\.mp3/);
    expect(
      recordUrl(() => {
        audio.handleEvents([{ type: "skill-used", classId: "medic" }]);
      }).url,
    ).toMatch(/skill-heal-dome\.mp3/);
    expect(
      recordUrl(() => {
        audio.handleEvents([{ type: "skill-used", classId: "defender" }]);
      }).url,
    ).toMatch(/skill-barricade\.mp3/);
    expect(
      recordUrl(() => {
        audio.playFootstep("mud");
      }).url,
    ).toMatch(/footstep-mud-[12]\.mp3/);
    expect(
      recordUrl(() => {
        audio.playFootstep("concrete");
      }).url,
    ).toMatch(/footstep-concrete-[12]\.mp3/);
    expect(
      recordUrl(() => {
        audio.playWeaponSwap();
      }).url,
    ).toMatch(/weapon-swap\.mp3/);

    const emergeLeft = recordUrl(() => {
      audio.handleEvents([{ type: "sludge-emerge", x: -12, z: 0 }]);
    });
    expect(emergeLeft.url).toMatch(/sludge-emerge\.mp3/);
    expect(emergeLeft.pan).toBeCloseTo(-0.85, 2);

    const goonRight = recordUrl(() => {
      audio.handleEvents([{ type: "zombie-vocal", kind: "goon", x: 14, z: 0 }]);
    });
    expect(goonRight.url).toMatch(/goon-roar\.mp3/);
    expect(goonRight.pan).toBeCloseTo(0.85, 2);

    const artLeft = recordUrl(() => {
      audio.handleEvents([{ type: "boss-attack", kind: "artillery-launch", x: -15, z: 0 }]);
    });
    expect(artLeft.url).toMatch(/artillery-launch\.mp3/);
    expect(artLeft.pan).toBeCloseTo(-0.85, 2);

    const blastRight = recordUrl(() => {
      audio.handleEvents([{ type: "explosion", x: 10, y: 1, z: 0, kind: "grenade" }]);
    });
    expect(blastRight.url).toMatch(/grenade-explosion-[12]\.mp3/);
    expect(blastRight.pan).toBeCloseTo(0.85, 2);

    // Compiled victory & defeat stingers play without oscillator fallback
    const oscBeforeStingers = fake.oscillators.length;
    const srcBeforeVictory = fake.bufferSources.length;
    audio.handleEvents([{ type: "mission-end", victory: true, rank: "S", score: 5000 }]);
    const victoryUrls = fake.bufferSources
      .slice(srcBeforeVictory)
      .map((s) => (s.buffer as MockAudioBuffer | null)?.__url ?? "");
    expect(victoryUrls.some((u) => /stinger-victory\.mp3/.test(u))).toBe(true);

    const srcBeforeDefeat = fake.bufferSources.length;
    audio.handleEvents([{ type: "mission-end", victory: false, rank: "C", score: 400 }]);
    const defeatUrls = fake.bufferSources
      .slice(srcBeforeDefeat)
      .map((s) => (s.buffer as MockAudioBuffer | null)?.__url ?? "");
    expect(defeatUrls.some((u) => /stinger-defeat\.mp3/.test(u))).toBe(true);
    expect(fake.oscillators.length).toBe(oscBeforeStingers);

    audio.dispose();
  });

  it("blocks flamethrower timers and late clip loads while muted, then restores queued layers on unmute", async () => {
    vi.useFakeTimers();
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

    const syncLoopSpy = vi.spyOn(SoundBank.prototype, "syncLoop");
    const setMusicSpy = vi.spyOn(SoundBank.prototype, "setMusicTrack");

    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });
    audio.setMuted(true);
    audio.unlock();

    // Queue continuous layers and fire flamethrower while muted before clips finish loading
    audio.syncContinuous({
      music: "horde",
      engineActive: true,
      engineSpeedNorm: 0.65,
      engineInMud: true,
      engineRevBoost: 0.2,
      rainActive: true,
      rainDampened: false,
    });
    audio.handleEvents([{ type: "weapon-fire", weapon: "flamethrower" }]);

    // Zero flamer hold timers or thunder timers scheduled while muted
    expect(vi.getTimerCount()).toBe(0);
    expect(syncLoopSpy).not.toHaveBeenCalled();
    expect(setMusicSpy).not.toHaveBeenCalled();
    expect(fake.bufferSources.length).toBe(0);
    expect(fake.oscillators.length).toBe(0);

    // Late clip loads finishing while still muted must NOT leak loops, music, or timers
    releasePreload();
    await flushMicrotasks();

    expect(vi.getTimerCount()).toBe(0);
    expect(syncLoopSpy).not.toHaveBeenCalled();
    expect(setMusicSpy).not.toHaveBeenCalled();
    expect(fake.bufferSources.length).toBe(0);

    // Firing flamethrower again while muted after clips are loaded still schedules zero timers/voices
    audio.handleEvents([{ type: "weapon-fire", weapon: "flamethrower" }]);
    vi.advanceTimersByTime(30000);
    expect(vi.getTimerCount()).toBe(0);
    expect(fake.bufferSources.length).toBe(0);

    // Unmuting restores the queued music, rain, V8, and mud layers cleanly (without resurrecting flamer)
    audio.setMuted(false);
    const startedUrls = fake.bufferSources.map(
      (src) => (src.buffer as MockAudioBuffer | null)?.__url ?? "",
    );
    expect(startedUrls.some((u) => /music-horde\.mp3/.test(u))).toBe(true);
    expect(startedUrls.some((u) => /rain-ambience\.mp3/.test(u))).toBe(true);
    expect(startedUrls.some((u) => /v8-engine-loop\.mp3/.test(u))).toBe(true);
    expect(startedUrls.some((u) => /mud-churn-loop\.mp3/.test(u))).toBe(true);
    expect(startedUrls.some((u) => /flamethrower-loop\.mp3/.test(u))).toBe(false);

    audio.dispose();
  });

  it("skips redundant syncLoop and setMusicTrack calls on steady 60 FPS syncContinuous frames", async () => {
    vi.useFakeTimers();
    const fake = createFakeAudioContext("running");
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    audio.unlock();
    await flushMicrotasks();

    const syncLoopSpy = vi.spyOn(SoundBank.prototype, "syncLoop");
    const setMusicSpy = vi.spyOn(SoundBank.prototype, "setMusicTrack");

    const onFootState = {
      music: "explore" as const,
      engineActive: false,
      engineSpeedNorm: 0,
      engineInMud: false,
      rainActive: true,
      rainDampened: false,
    };

    // First frame establishes music & rain; on-foot never invokes engine/mud syncLoop
    audio.syncContinuous(onFootState);
    expect(setMusicSpy).toHaveBeenCalledTimes(1);
    expect(syncLoopSpy).toHaveBeenCalledTimes(1);

    syncLoopSpy.mockClear();
    setMusicSpy.mockClear();

    // 60 steady on-foot frames must perform zero redundant SoundBank syncLoop / setMusicTrack calls
    for (let i = 0; i < 60; i += 1) {
      audio.syncContinuous(onFootState);
    }
    expect(syncLoopSpy).not.toHaveBeenCalled();
    expect(setMusicSpy).not.toHaveBeenCalled();

    // Driving at steady speed: first frame starts V8 + mud, steady frames skip redundant syncLoop calls
    const drivingState = {
      music: "explore" as const,
      engineActive: true,
      engineSpeedNorm: 0.6,
      engineInMud: true,
      engineRevBoost: 0.1,
      rainActive: true,
      rainDampened: true,
    };
    audio.syncContinuous(drivingState);
    expect(syncLoopSpy).toHaveBeenCalledTimes(3); // rain dampened + v8 + mud

    syncLoopSpy.mockClear();
    for (let i = 0; i < 30; i += 1) {
      audio.syncContinuous(drivingState);
    }
    expect(syncLoopSpy).not.toHaveBeenCalled();
    expect(setMusicSpy).not.toHaveBeenCalled();

    audio.dispose();
  });

  it("wires all 15 new clips (radio squelches, horror stinger, Nuker cooldown bypass, horde roar, heartbeat loop, revive, medkit, ping, horn, hull hit, dry-fire, bounce, shock-zap)", async () => {
    vi.useFakeTimers();
    const fake = createFakeAudioContext("running");
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    const expected15Ids = [
      "radio-squelch-in",
      "radio-squelch-out",
      "radio-callout-alert",
      "stinger-horror-alert",
      "nuker-fuse-shriek",
      "horde-swarm-roar",
      "heartbeat-low-hp",
      "player-revive",
      "medkit-use",
      "ping-chime",
      "vehicle-horn",
      "vehicle-hull-hit",
      "weapon-dry-fire",
      "grenade-pin-bounce",
      "shock-coil-zap",
    ];
    const assetIds = AUDIO_ASSET_LIST.map((a) => a.id);
    for (const id of expected15Ids) {
      expect(assetIds).toContain(id);
    }

    audio.unlock();
    await flushMicrotasks();
    audio.setListenerPosition(0, 0, 0);

    const recordUrls = (fn: () => void): string[] => {
      const before = fake.bufferSources.length;
      fn();
      return fake.bufferSources
        .slice(before)
        .map((s) => (s.buffer as MockAudioBuffer | null)?.__url ?? "");
    };

    // 1. Radio transmission: squelch-in + urgent callout alert + scheduled squelch-out tail
    const urgentRadioUrls = recordUrls(() => {
      audio.handleEvents([{ type: "radio-transmission", speaker: "WALTER", urgent: true }]);
    });
    expect(urgentRadioUrls.some((u) => /radio-squelch-in\.mp3/.test(u))).toBe(true);
    expect(urgentRadioUrls.some((u) => /radio-callout-alert\.mp3/.test(u))).toBe(true);
    const tailUrls = recordUrls(() => {
      vi.advanceTimersByTime(1900);
    });
    expect(tailUrls.some((u) => /radio-squelch-out\.mp3/.test(u))).toBe(true);

    // Release completed mock voices before testing next radio transmission
    for (const src of fake.bufferSources) {
      src.onended?.({} as Event);
    }

    // Non-urgent radio does not play callout alert; setMuted(true) cancels pending squelch-out timer cleanly
    const normalRadioUrls = recordUrls(() => {
      audio.playRadioTransmission(false);
    });
    expect(normalRadioUrls.some((u) => /radio-squelch-in\.mp3/.test(u))).toBe(true);
    expect(normalRadioUrls.some((u) => /radio-callout-alert\.mp3/.test(u))).toBe(false);
    audio.setMuted(true);
    const mutedTail = recordUrls(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(mutedTail).toHaveLength(0);
    audio.setMuted(false);

    // 2. Nuker fuse-shriek MUST bypass ZOMBIE_VOCAL_COOLDOWN_SEC (0.9s) immediately after a Roamer growl!
    const vocalBurst = recordUrls(() => {
      audio.handleEvents([
        { type: "zombie-vocal", kind: "roamer", x: -8, z: 0 },
        { type: "zombie-vocal", kind: "nuker", x: 10, z: 0 },
      ]);
    });
    expect(vocalBurst.some((u) => /zombie-growl-[123]\.mp3/.test(u))).toBe(true);
    expect(vocalBurst.some((u) => /nuker-fuse-shriek\.mp3/.test(u))).toBe(true);

    // Direct nuker-tell event also routes to nuker-fuse-shriek with stereo pan
    const mutableCtx = fake.ctx as unknown as { currentTime: number };
    mutableCtx.currentTime += 1.0;
    const pannersBeforeNuker = fake.panners.length;
    const nukerTellUrls = recordUrls(() => {
      audio.handleEvents([{ type: "nuker-tell", x: -12, z: 0 }]);
    });
    expect(nukerTellUrls.some((u) => /nuker-fuse-shriek\.mp3/.test(u))).toBe(true);
    expect(fake.panners[pannersBeforeNuker]?.pan.value).toBeCloseTo(-0.85, 2);

    // 3. Remaining 11 new SFX events
    expect(
      recordUrls(() => {
        audio.handleEvents([{ type: "horror-stinger" }]);
      }).some((u) => /stinger-horror-alert\.mp3/.test(u)),
    ).toBe(true);
    for (const src of fake.bufferSources) {
      src.onended?.({} as Event);
    }
    expect(
      recordUrls(() => {
        audio.handleEvents([{ type: "player-downed" }]);
      }).some((u) => /stinger-horror-alert\.mp3/.test(u)),
    ).toBe(true);
    expect(
      recordUrls(() => {
        audio.handleEvents([{ type: "horde-roar", x: 12, z: 4 }]);
      }).some((u) => /horde-swarm-roar\.mp3/.test(u)),
    ).toBe(true);
    expect(
      recordUrls(() => {
        audio.handleEvents([{ type: "player-revived", selfRevive: false }]);
      }).some((u) => /player-revive\.mp3/.test(u)),
    ).toBe(true);
    expect(
      recordUrls(() => {
        audio.handleEvents([{ type: "medkit-used" }]);
      }).some((u) => /medkit-use\.mp3/.test(u)),
    ).toBe(true);
    expect(
      recordUrls(() => {
        audio.handleEvents([{ type: "squad-ping", kind: "fortification", x: 4, z: 6 }]);
      }).some((u) => /ping-chime\.mp3/.test(u)),
    ).toBe(true);
    expect(
      recordUrls(() => {
        audio.handleEvents([{ type: "vehicle-horn" }]);
      }).some((u) => /vehicle-horn\.mp3/.test(u)),
    ).toBe(true);
    expect(
      recordUrls(() => {
        audio.handleEvents([{ type: "vehicle-hull-hit", x: 5, z: 0 }]);
      }).some((u) => /vehicle-hull-hit\.mp3/.test(u)),
    ).toBe(true);
    expect(
      recordUrls(() => {
        audio.handleEvents([{ type: "dry-fire" }]);
      }).some((u) => /weapon-dry-fire\.mp3/.test(u)),
    ).toBe(true);
    expect(
      recordUrls(() => {
        audio.handleEvents([{ type: "grenade-bounce", x: 6, z: 2 }]);
      }).some((u) => /grenade-pin-bounce\.mp3/.test(u)),
    ).toBe(true);
    expect(
      recordUrls(() => {
        audio.handleEvents([{ type: "shock-zap", x: -6, z: 2 }]);
      }).some((u) => /shock-coil-zap\.mp3/.test(u)),
    ).toBe(true);

    // 4. Seamless heartbeat-low-hp loop: starts cleanly, zero steady-state churn, stops cleanly on off/dispose
    const hbBefore = fake.bufferSources.length;
    audio.setLowHpHeartbeat(true, 0.85);
    const hbLoopSrc = fake.bufferSources
      .slice(hbBefore)
      .find((s) => /heartbeat-low-hp\.mp3/.test((s.buffer as MockAudioBuffer | null)?.__url ?? ""));
    expect(hbLoopSrc).toBeDefined();
    expect(hbLoopSrc?.loop).toBe(true);

    const syncSpy = vi.spyOn(SoundBank.prototype, "syncLoop");
    for (let i = 0; i < 15; i += 1) {
      audio.setLowHpHeartbeat(true, 0.85);
    }
    expect(syncSpy).not.toHaveBeenCalled();

    audio.setLowHpHeartbeat(false);
    expect(syncSpy).toHaveBeenCalledWith(
      "heartbeat-low-hp",
      expect.objectContaining({ active: false }),
    );

    // Pending radio squelch-out timer is cancelled on setMusicIntensity("silent") (Pause / leaving gameplay)
    audio.setMusicIntensity("horde");
    audio.playRadioTransmission(false);
    audio.setMusicIntensity("silent");
    const afterSilentUrls = recordUrls(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(afterSilentUrls.some((u) => /radio-squelch-out\.mp3/.test(u))).toBe(false);

    // Pending radio squelch-out timer is cancelled on dispose()
    audio.setMusicIntensity("horde");
    audio.playRadioTransmission(false);
    audio.dispose();
    const afterDisposeUrls = recordUrls(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(afterDisposeUrls).toHaveLength(0);
  });

  it("routes all 18 Wave 2/3 compiled clips (104 total), new firearms, bladed melee, special cooldown bypass, setpieces & loops", async () => {
    vi.useFakeTimers();
    const fake = createFakeAudioContext("running");
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    const expected18Ids = [
      "stalker-screech",
      "skunk-hiss",
      "snare-vine-snap",
      "smg-shot-1",
      "smg-shot-2",
      "sniper-shot",
      "gl-thump",
      "melee-blade-slice",
      "molotov-shatter",
      "fire-pool-loop",
      "mud-splash",
      "winch-cable-snap",
      "ambulance-heal-pulse",
      "perimeter-alarm",
      "generator-loop",
      "church-bell",
      "ambience-daylight-wind",
      "ambience-church-dusk",
    ];
    const assetIds = AUDIO_ASSET_LIST.map((a) => a.id);
    expect(AUDIO_ASSET_LIST).toHaveLength(106);
    for (const id of expected18Ids) {
      expect(assetIds).toContain(id);
    }

    audio.unlock();
    await flushMicrotasks();
    audio.setListenerPosition(0, 0, 0);

    const recordUrls = (fn: () => void): string[] => {
      const before = fake.bufferSources.length;
      fn();
      return fake.bufferSources
        .slice(before)
        .map((s) => (s.buffer as MockAudioBuffer | null)?.__url ?? "");
    };

    // 1. Expanded firearms: keris-smg, mk110-sniper, casull-revolver, thumper-gl
    expect(
      recordUrls(() => {
        audio.handleEvents([{ type: "weapon-fire", weapon: "keris-smg" }]);
      }).some((u) => /smg-shot-[12]\.mp3/.test(u)),
    ).toBe(true);

    expect(
      recordUrls(() => {
        audio.handleEvents([{ type: "weapon-fire", weapon: "mk110-sniper" }]);
      }).some((u) => /sniper-shot\.mp3/.test(u)),
    ).toBe(true);

    const beforeRev = fake.bufferSources.length;
    audio.handleEvents([{ type: "weapon-fire", weapon: "casull-revolver" }]);
    const revSrc = fake.bufferSources[beforeRev];
    expect((revSrc?.buffer as MockAudioBuffer | null)?.__url ?? "").toMatch(/revolver-shot\.mp3/);
    expect(revSrc?.playbackRate.value ?? 0).toBeGreaterThan(0.9);

    expect(
      recordUrls(() => {
        audio.handleEvents([{ type: "weapon-fire", weapon: "thumper-gl" }]);
      }).some((u) => /gl-thump\.mp3/.test(u)),
    ).toBe(true);

    // 2. Bladed melee (katana / fire-axe -> melee-blade-slice) vs blunt bat (-> melee-swing)
    expect(
      recordUrls(() => {
        audio.handleEvents([{ type: "melee-swing", hitCount: 0, meleeWeapon: "katana" }]);
      }).some((u) => /melee-blade-slice\.mp3/.test(u)),
    ).toBe(true);
    expect(
      recordUrls(() => {
        audio.handleEvents([{ type: "melee-swing", hitCount: 1, meleeWeapon: "fire-axe" }]);
      }).some((u) => /melee-blade-slice\.mp3/.test(u)),
    ).toBe(true);
    expect(
      recordUrls(() => {
        audio.handleEvents([{ type: "melee-swing", hitCount: 0, meleeWeapon: "wonderboy-bat" }]);
      }).some((u) => /melee-swing\.mp3/.test(u)),
    ).toBe(true);

    // 3. All special telegraphs bypass ZOMBIE_VOCAL_COOLDOWN_SEC immediately after a Roamer growl
    for (const src of fake.bufferSources) {
      src.onended?.({} as Event);
    }
    const specialBurst = recordUrls(() => {
      audio.handleEvents([
        { type: "zombie-vocal", kind: "roamer", x: -5, z: 0 },
        { type: "zombie-vocal", kind: "stalker", x: 12, z: 0 },
        { type: "zombie-vocal", kind: "skunk", x: -12, z: 0 },
        { type: "zombie-vocal", kind: "snare", x: 8, z: 4 },
      ]);
    });
    expect(specialBurst.some((u) => /zombie-growl-[123]\.mp3/.test(u))).toBe(true);
    expect(specialBurst.some((u) => /stalker-screech\.mp3/.test(u))).toBe(true);
    expect(specialBurst.some((u) => /skunk-hiss\.mp3/.test(u))).toBe(true);
    expect(specialBurst.some((u) => /snare-vine-snap\.mp3/.test(u))).toBe(true);

    // 4. Molotov shatter, vehicle/fort/setpiece cues & new SimEvents
    const mutableCtx = fake.ctx as unknown as { currentTime: number };
    mutableCtx.currentTime += 2.0;
    for (const src of fake.bufferSources) {
      src.onended?.({} as Event);
    }
    const setpieceUrls = recordUrls(() => {
      audio.handleEvents([
        { type: "molotov-shatter", x: 6, z: 0 },
        { type: "mud-splash", x: -4, z: 2 },
        { type: "winch-cable-snap" },
        { type: "ambulance-heal-pulse", x: 0, z: 4 },
        { type: "perimeter-alarm" },
        { type: "church-bell" },
        { type: "fortification-built", kind: "saw-trap" },
        { type: "fortification-built", kind: "mortar" },
        { type: "fortification-cycle", slotId: "f1", kind: "mortar" },
        { type: "skill-check-result", success: true },
        { type: "skill-check-result", success: false },
        { type: "vehicle-refuel" },
        { type: "vehicle-clinger-latch" },
        { type: "gallagher-shockwave", x: 10, z: 10 },
        { type: "skunk-tank-pop", x: -8, z: 6 },
      ]);
      audio.playVehicleRev();
    });
    expect(setpieceUrls.some((u) => /molotov-shatter\.mp3/.test(u))).toBe(true);
    expect(setpieceUrls.some((u) => /mud-splash\.mp3/.test(u))).toBe(true);
    expect(setpieceUrls.some((u) => /winch-cable-snap\.mp3/.test(u))).toBe(true);
    expect(setpieceUrls.some((u) => /ambulance-heal-pulse\.mp3/.test(u))).toBe(true);
    expect(setpieceUrls.some((u) => /perimeter-alarm\.mp3/.test(u))).toBe(true);
    expect(setpieceUrls.some((u) => /church-bell\.mp3/.test(u))).toBe(true);
    expect(setpieceUrls.some((u) => /maverick-rev\.mp3/.test(u))).toBe(true);

    // 5. Continuous fire-pool-loop & generator-loop start and stop cleanly
    const loopUrls = recordUrls(() => {
      audio.syncContinuous({
        music: "horde",
        engineActive: false,
        engineSpeedNorm: 0,
        engineInMud: false,
        firePoolActive: true,
        generatorActive: true,
      });
    });
    expect(loopUrls.some((u) => /fire-pool-loop\.mp3/.test(u))).toBe(true);
    expect(loopUrls.some((u) => /generator-loop\.mp3/.test(u))).toBe(true);

    const syncSpy = vi.spyOn(SoundBank.prototype, "syncLoop");
    audio.syncContinuous({
      music: "horde",
      engineActive: false,
      engineSpeedNorm: 0,
      engineInMud: false,
      firePoolActive: false,
      generatorActive: false,
    });
    expect(syncSpy).toHaveBeenCalledWith(
      "fire-pool-loop",
      expect.objectContaining({ active: false }),
    );
    expect(syncSpy).toHaveBeenCalledWith(
      "generator-loop",
      expect.objectContaining({ active: false }),
    );

    audio.dispose();
  });

  it("models 3-gear V8 transmission pitch dips, multi-biome ambient crossfades, channel volumes & Outpost Jukebox override", async () => {
    vi.useFakeTimers();
    const fake = createFakeAudioContext("running");
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    // 1. Pure 3-gear V8 transmission pitch-dip math
    const g1Low = computeVehicleTransmission(0.1, false, 0, "maverick");
    const g1High = computeVehicleTransmission(0.35, false, 0, "maverick");
    const g2Start = computeVehicleTransmission(0.37, false, 0, "maverick");
    const g2High = computeVehicleTransmission(0.71, false, 0, "maverick");
    const g3Start = computeVehicleTransmission(0.73, false, 0, "maverick");
    const g3Top = computeVehicleTransmission(1.0, false, 0, "maverick");
    expect(g1Low.gear).toBe(1);
    expect(g1High.gear).toBe(1);
    expect(g2Start.gear).toBe(2);
    expect(g2High.gear).toBe(2);
    expect(g3Start.gear).toBe(3);
    expect(g3Top.gear).toBe(3);
    // Upshift dips: Gear 1->2 and Gear 2->3 visibly dip RPM before climbing again
    expect(g1High.playbackRate).toBeGreaterThan(g1Low.playbackRate);
    expect(g2Start.playbackRate).toBeLessThan(g1High.playbackRate);
    expect(g2High.playbackRate).toBeGreaterThan(g2Start.playbackRate);
    expect(g3Start.playbackRate).toBeLessThan(g2High.playbackRate);
    expect(g3Top.playbackRate).toBeGreaterThan(g3Start.playbackRate);
    // Thunder deeper than Maverick, Ambulance higher than Maverick
    expect(computeVehicleTransmission(0.5, false, 0, "thunder").playbackRate).toBeLessThan(
      computeVehicleTransmission(0.5, false, 0, "maverick").playbackRate,
    );
    expect(computeVehicleTransmission(0.5, false, 0, "ambulance").playbackRate).toBeGreaterThan(
      computeVehicleTransmission(0.5, false, 0, "maverick").playbackRate,
    );

    audio.unlock();
    await flushMicrotasks();

    // 2. Multi-biome ambient beds crossfade cleanly (rain -> daylight-wind -> church-dusk)
    const beforeValley = fake.bufferSources.length;
    audio.syncContinuous({
      music: "explore",
      biomeId: "sludge-valley",
      engineActive: false,
      engineSpeedNorm: 0,
      engineInMud: false,
      rainActive: true,
      rainDampened: false,
    });
    expect(
      fake.bufferSources
        .slice(beforeValley)
        .some((s) => /rain-ambience\.mp3/.test((s.buffer as MockAudioBuffer | null)?.__url ?? "")),
    ).toBe(true);

    const beforeDaylight = fake.bufferSources.length;
    audio.syncContinuous({
      music: "explore",
      biomeId: "church-damned",
      engineActive: false,
      engineSpeedNorm: 0,
      engineInMud: false,
      rainActive: true,
      rainDampened: false,
    });
    expect(
      fake.bufferSources
        .slice(beforeDaylight)
        .some((s) =>
          /ambience-daylight-wind\.mp3/.test((s.buffer as MockAudioBuffer | null)?.__url ?? ""),
        ),
    ).toBe(true);

    // No random thunder claps in bright daylight biome
    const afterDaylight = fake.bufferSources.length;
    vi.advanceTimersByTime(30000);
    expect(fake.bufferSources.length).toBe(afterDaylight);

    const beforeMotel = fake.bufferSources.length;
    audio.syncContinuous({
      music: "explore",
      biomeId: "neon-motel",
      engineActive: false,
      engineSpeedNorm: 0,
      engineInMud: false,
      rainActive: true,
      rainDampened: false,
    });
    expect(
      fake.bufferSources
        .slice(beforeMotel)
        .some((s) =>
          /ambience-church-dusk\.mp3/.test((s.buffer as MockAudioBuffer | null)?.__url ?? ""),
        ),
    ).toBe(true);

    // 3. Independent channel volumes (sfx, music, voice)
    expect(audio.getChannelVolumes()).toEqual({ sfx: 1, music: 1, voice: 1 });
    audio.setChannelVolumes({ sfx: 0.7, music: 0.5, voice: 0 });
    expect(audio.getChannelVolumes()).toEqual({ sfx: 0.7, music: 0.5, voice: 0 });

    // Voice volume 0 silences radio transmission cues cleanly
    const beforeSilentRadio = fake.bufferSources.length;
    audio.playRadioTransmission(true);
    expect(fake.bufferSources.length).toBe(beforeSilentRadio);

    // Restoring voice volume re-enables radio cues
    audio.setChannelVolumes({ voice: 0.8 });
    const beforeActiveRadio = fake.bufferSources.length;
    audio.playRadioTransmission(false);
    expect(fake.bufferSources.length).toBeGreaterThan(beforeActiveRadio);

    // 4. Outpost Jukebox track override previews tracks while in Hub & reverts on null
    audio.setMusicIntensity("hub");
    const beforeJukebox = fake.bufferSources.length;
    audio.setJukeboxTrack("boss");
    expect(
      fake.bufferSources
        .slice(beforeJukebox)
        .some((s) => /music-boss\.mp3/.test((s.buffer as MockAudioBuffer | null)?.__url ?? "")),
    ).toBe(true);

    // syncContinuous with music: "hub" keeps Jukebox override playing
    const beforeSteadyJuke = fake.bufferSources.length;
    audio.syncContinuous({
      music: "hub",
      biomeId: "sludge-valley",
      engineActive: false,
      engineSpeedNorm: 0,
      engineInMud: false,
    });
    expect(
      fake.bufferSources
        .slice(beforeSteadyJuke)
        .some((s) => /music-hub\.mp3/.test((s.buffer as MockAudioBuffer | null)?.__url ?? "")),
    ).toBe(false);

    // Clearing Jukebox override returns to Hub music
    const beforeRevert = fake.bufferSources.length;
    audio.setJukeboxOverride(null);
    expect(
      fake.bufferSources
        .slice(beforeRevert)
        .some((s) => /music-hub\.mp3/.test((s.buffer as MockAudioBuffer | null)?.__url ?? "")),
    ).toBe(true);

    // Engine gear tracking updates live across speeds
    audio.setEngineLoop(true, 0.82, false, 0, "thunder");
    expect(audio.getCurrentVehicleGear()).toBe(3);

    audio.dispose();
  });

  it("deduplicates same-tick molotov-shatter and explosion(kind: molotov) events and enforces 0.12s cooldown", async () => {
    const fake = createFakeAudioContext("running");
    const mutableCtx = fake.ctx as unknown as { currentTime: number };
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    audio.unlock();
    await flushMicrotasks();
    audio.setListenerPosition(0, 0, 0);

    // Same-tick molotov-shatter + explosion(kind: "molotov") triggers molotov-shatter.mp3 exactly once
    const beforeSameTick = fake.bufferSources.length;
    audio.handleEvents([
      { type: "molotov-shatter", x: 6, z: 2 },
      { type: "explosion", x: 6, y: 0, z: 2, kind: "molotov" },
    ]);
    const sameTickUrls = fake.bufferSources
      .slice(beforeSameTick)
      .map((s) => (s.buffer as MockAudioBuffer | null)?.__url ?? "");
    expect(sameTickUrls.filter((u) => /molotov-shatter\.mp3/.test(u))).toHaveLength(1);

    // Reverse order within the 0.12s cooldown window is also suppressed
    const beforeCooldown = fake.bufferSources.length;
    mutableCtx.currentTime += 0.05;
    audio.handleEvents([
      { type: "explosion", x: -4, y: 0, z: 3, kind: "molotov" },
      { type: "molotov-shatter", x: -4, z: 3 },
    ]);
    expect(fake.bufferSources.length).toBe(beforeCooldown);

    // After the 0.12s cooldown expires, reverse-order pair triggers exactly once
    mutableCtx.currentTime += 0.15;
    const beforeAfterCooldown = fake.bufferSources.length;
    audio.handleEvents([
      { type: "explosion", x: -4, y: 0, z: 3, kind: "molotov" },
      { type: "molotov-shatter", x: -4, z: 3 },
    ]);
    const afterCooldownUrls = fake.bufferSources
      .slice(beforeAfterCooldown)
      .map((s) => (s.buffer as MockAudioBuffer | null)?.__url ?? "");
    expect(afterCooldownUrls.filter((u) => /molotov-shatter\.mp3/.test(u))).toHaveLength(1);

    audio.dispose();
  });

  it("prioritizes core UI, primary weapons, hit feedback, radio, and active music in SoundBank preload order", async () => {
    const fake = createFakeAudioContext("running");
    const requestedUrls: string[] = [];
    const loader = vi.fn(async (url: string) => {
      requestedUrls.push(url);
      return Promise.resolve({
        duration: 0.25,
        length: 11025,
        numberOfChannels: 1,
        sampleRate: 44100,
        __url: url,
      } as unknown as AudioBuffer);
    });
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    audio.unlock();
    await flushMicrotasks();

    // Every priority ID must correspond to a valid compiled asset
    const assetIds = new Set(AUDIO_ASSET_LIST.map((a) => a.id));
    for (const id of PRIORITY_AUDIO_IDS) {
      expect(assetIds.has(id)).toBe(true);
    }

    // The first N decode requests must be exactly the priority IDs in order
    const firstPriorityBatch = requestedUrls.slice(0, PRIORITY_AUDIO_IDS.length);
    for (let i = 0; i < PRIORITY_AUDIO_IDS.length; i += 1) {
      const id = PRIORITY_AUDIO_IDS[i] ?? "";
      expect(firstPriorityBatch[i]).toMatch(new RegExp(`${id}\\.mp3`));
    }

    audio.dispose();
  });

  it("sustains 15 continuous 660 RPM Maverick HMG shots across turret-hmg-shot-1..3 with zero dropped shots and zero oscillator fallbacks", async () => {
    const fake = createFakeAudioContext("running");
    const mutableCtx = fake.ctx as unknown as { currentTime: number };
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    audio.unlock();
    await flushMicrotasks();

    const assetIds = AUDIO_ASSET_LIST.map((a) => a.id);
    expect(assetIds).toContain("turret-hmg-shot-1");
    expect(assetIds).toContain("turret-hmg-shot-2");
    expect(assetIds).toContain("turret-hmg-shot-3");

    const intervalSec = 1 / 11; // 90.9ms (660 RPM Maverick HMG)
    const clipDurationSec = 0.3;
    const activeEnds: Array<{ endAt: number; src: MockBufferSource }> = [];
    const beforeCount = fake.bufferSources.length;

    for (let i = 0; i < 15; i += 1) {
      const now = mutableCtx.currentTime;
      for (let j = activeEnds.length - 1; j >= 0; j -= 1) {
        const entry = activeEnds[j];
        if (entry && entry.endAt <= now) {
          entry.src.onended?.({} as Event);
          activeEnds.splice(j, 1);
        }
      }

      const prevLen = fake.bufferSources.length;
      audio.handleEvents([{ type: "turret-fire", x: 0, z: 4 }]);
      expect(fake.bufferSources.length).toBe(prevLen + 1);
      const started = fake.bufferSources[prevLen];
      if (started) {
        activeEnds.push({ endAt: now + clipDurationSec, src: started });
      }
      mutableCtx.currentTime += intervalSec;
    }

    const playedUrls = fake.bufferSources
      .slice(beforeCount)
      .map((src) => (src.buffer as MockAudioBuffer | null)?.__url ?? "");
    expect(playedUrls).toHaveLength(15);
    expect(playedUrls.some((u) => /turret-hmg-shot-1\.mp3/.test(u))).toBe(true);
    expect(playedUrls.some((u) => /turret-hmg-shot-2\.mp3/.test(u))).toBe(true);
    expect(playedUrls.some((u) => /turret-hmg-shot-3\.mp3/.test(u))).toBe(true);
    expect(fake.oscillators.length).toBe(0);

    audio.dispose();
  });

  it("never falls back to raw oscillator beeps when loaded firearms or turret hit cooldown or voice caps", async () => {
    const fake = createFakeAudioContext("running");
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    audio.unlock();
    await flushMicrotasks();

    // Spam every rapid-fire and single-shot weapon at the exact same timestamp without releasing voices
    for (let i = 0; i < 20; i += 1) {
      audio.handleEvents([
        { type: "weapon-fire", weapon: "assault-rifle" },
        { type: "weapon-fire", weapon: "keris-smg" },
        { type: "weapon-fire", weapon: "holo-shotgun" },
        { type: "weapon-fire", weapon: "mk110-sniper" },
        { type: "weapon-fire", weapon: "casull-revolver" },
        { type: "weapon-fire", weapon: "thumper-gl" },
        { type: "turret-fire", x: 2, z: 2 },
        { type: "drone-fire" },
      ]);
    }

    expect(fake.bufferSources.length).toBeGreaterThan(0);
    expect(fake.oscillators.length).toBe(0);

    audio.dispose();
  });

  it("routes casull-revolver to dedicated revolver-shot and plays balanced footsteps with updated gain, cooldown, and concurrency", async () => {
    const fake = createFakeAudioContext("running");
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    expect(PRIORITY_AUDIO_IDS).toContain("revolver-shot");
    const footstepAssets = AUDIO_ASSET_LIST.filter((a) => a.id.startsWith("footstep-"));
    expect(footstepAssets).toHaveLength(4);
    for (const asset of footstepAssets) {
      expect(asset.gain).toBeCloseTo(0.72, 2);
    }

    audio.unlock();
    await flushMicrotasks();

    const playGroupSpy = vi.spyOn(SoundBank.prototype, "playGroup");
    audio.playFootstep("concrete");
    audio.playFootstep("mud");

    expect(playGroupSpy).toHaveBeenCalledWith(
      "footstep-concrete",
      expect.objectContaining({ gain: 0.42, cooldownSec: 0.2, maxConcurrent: 3 }),
    );
    expect(playGroupSpy).toHaveBeenCalledWith(
      "footstep-mud",
      expect.objectContaining({ gain: 0.42, cooldownSec: 0.2, maxConcurrent: 3 }),
    );

    const beforeRev = fake.bufferSources.length;
    audio.handleEvents([{ type: "weapon-fire", weapon: "casull-revolver" }]);
    const revUrl = (fake.bufferSources[beforeRev]?.buffer as MockAudioBuffer | null)?.__url ?? "";
    expect(revUrl).toMatch(/revolver-shot\.mp3/);
    expect(fake.oscillators.length).toBe(0);

    audio.dispose();
  });

  it("never falls back to oscillator beeps when loaded UI or reload-shell clips hit maxConcurrent", async () => {
    const fake = createFakeAudioContext("running");
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    audio.unlock();
    await flushMicrotasks();

    // Spam UI & reload-shell playback past maxConcurrent: 2 without releasing voices
    for (let i = 0; i < 8; i += 1) {
      audio.playReloadShell();
      audio.playUiMove();
      audio.playUiConfirm();
      audio.playUiBack();
    }

    expect(fake.bufferSources.length).toBeGreaterThan(0);
    expect(fake.oscillators.length).toBe(0);

    audio.dispose();
  });

  it("never falls back to oscillator tones when loaded explosions, range hits, hub, fortification, EMP, vehicle, mission end, or flamer hit voice caps", async () => {
    const fake = createFakeAudioContext("running");
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });

    audio.unlock();
    await flushMicrotasks();

    // Spam every guarded event past its maxConcurrent limit without releasing voices
    for (let i = 0; i < 8; i += 1) {
      audio.handleEvents([
        { type: "explosion", kind: "barrel", x: 1, y: 0, z: 2 },
        { type: "explosion", kind: "grenade", x: 2, y: 0, z: 3 },
        { type: "range-target-hit", headshot: i % 2 === 0, streak: i + 1 },
        { type: "hub-interact", station: "barracks" },
        { type: "hub-interact", station: "locker" },
        { type: "hub-interact", station: "ammo" },
        { type: "fortification-built", kind: "shock-coil" },
        { type: "emp-blast" },
        { type: "vehicle-toggle", entered: true },
        { type: "vehicle-toggle", entered: false },
        { type: "mission-end", victory: i % 2 === 0, rank: "A", score: 1000 },
        { type: "weapon-fire", weapon: "flamethrower" },
      ]);
    }

    expect(fake.bufferSources.length).toBeGreaterThan(0);
    expect(fake.oscillators.length).toBe(0);

    audio.dispose();
  });
});
