import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { AUDIO_ASSET_LIST } from "./assets/audio.generated.ts";
import { AMBIENCE_LOOP_LOUDNESS, PrimalAudioEngine } from "./audio.ts";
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

interface MockBiquadFilter {
  type: BiquadFilterType;
  frequency: MockAudioParam;
  Q: MockAudioParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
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
  filters: MockBiquadFilter[];
}

const CLIP_COUNT = AUDIO_ASSET_LIST.length;
const LOOP_IDS = Object.keys(AMBIENCE_LOOP_LOUDNESS);

const ALL_ELEVEN_SPECIES: readonly DinoSpeciesId[] = [
  "dodo",
  "parasaur",
  "dilophosaur",
  "trike",
  "raptor",
  "trex",
  "pteranodon",
  "stego",
  "anky",
  "carno",
  "megalodon",
];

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
  const filters: MockBiquadFilter[] = [];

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
    createBiquadFilter: vi.fn(() => {
      const filter: MockBiquadFilter = {
        type: "lowpass",
        frequency: makeParam(1000),
        Q: makeParam(1),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      filters.push(filter);
      return filter;
    }),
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
    filters,
  };
  return ctx;
}

async function flushMicrotasks(rounds = 8): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
  }
}

function createAllEvents(): SimEvent[] {
  return [
    { type: "harvest-hit", kind: "palm-tree", depleted: true },
    { type: "harvest-hit", kind: "boulder", depleted: true },
    { type: "harvest-hit", kind: "beach-stone", depleted: false },
    { type: "harvest-hit", kind: "metal-node", depleted: false },
    { type: "harvest-hit", kind: "silica-pearl", depleted: false },
    { type: "harvest-hit", kind: "berry-bush", depleted: false },
    { type: "carcass-harvest", species: "parasaur", depleted: true },
    { type: "punch-bruise" },
    { type: "weapon-swing", tool: "wooden-spear" },
    { type: "weapon-swing", tool: "pike" },
    { type: "weapon-swing", tool: "metal-pick" },
    { type: "weapon-swing", tool: "stone-pick" },
    { type: "weapon-swing", tool: "bola" },
    { type: "projectile-fire", kind: "spear" },
    { type: "projectile-fire", kind: "stone" },
    { type: "projectile-fire", kind: "tranq-arrow" },
    { type: "projectile-fire", kind: "venom" },
    { type: "projectile-fire", kind: "bola" },
    { type: "dino-hit", species: "trex", torporHit: false },
    { type: "dino-hit", species: "stego", torporHit: false },
    { type: "dino-hit", species: "parasaur", torporHit: true },
    { type: "dino-ko", species: "trex" },
    { type: "dino-ko", species: "dodo" },
    { type: "dino-feed", sedative: false },
    { type: "dino-feed", sedative: true },
    { type: "dino-passive-feed", species: "dodo" },
    { type: "dino-tamed", species: "trex" },
    { type: "dino-unclaimed", species: "raptor" },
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
    { type: "place-structure", kind: "refining-forge" },
    { type: "place-structure", kind: "thatch-hut" },
    { type: "level-up", level: 2 },
    { type: "whistle", order: "follow" },
    { type: "whistle", order: "stay" },
    { type: "whistle", order: "attack-target" },
    { type: "whistle", order: "move-to" },
    { type: "beacon-descend", tier: "gold" },
    { type: "beacon-loot" },
    { type: "ascension" },
    { type: "footstep", surface: "sand", mounted: false, gait: "walk" },
    { type: "footstep", surface: "dirt", mounted: false, gait: "sprint" },
    { type: "footstep", surface: "rock", mounted: false, gait: "walk" },
    { type: "footstep", surface: "wood", mounted: false, gait: "crouch" },
    { type: "footstep", surface: "water", mounted: false, gait: "walk" },
    { type: "footstep", surface: "swim", mounted: false, gait: "swim" },
    { type: "footstep", surface: "dirt", mounted: true, gait: "walk", mountWeight: "heavy" },
    { type: "footstep", surface: "rock", mounted: true, gait: "sprint", mountWeight: "light" },
    { type: "footstep", surface: "water", mounted: true, gait: "walk", mountWeight: "heavy" },
    { type: "footstep", surface: "swim", mounted: true, gait: "swim", mountWeight: "heavy" },
    { type: "bow-draw" },
    { type: "spear-break" },
    { type: "torch-ignite" },
    { type: "water-submerge", submerged: true },
    { type: "water-submerge", submerged: false },
    { type: "field-journal", journalId: "note-1", title: "Clara #1" },
    { type: "day-phase-change", phase: "dawn" },
    { type: "day-phase-change", phase: "day" },
    { type: "day-phase-change", phase: "dusk" },
    { type: "day-phase-change", phase: "night" },
    { type: "status-shiver" },
    { type: "stego-plate-swap", mode: "hardened" },
    { type: "stego-plate-swap", mode: "heavy" },
    { type: "stego-plate-swap", mode: "sharpened" },
    { type: "door-toggle", open: true },
    { type: "door-toggle", open: false },
    { type: "dino-vocal", species: "dodo", cue: "idle" },
    { type: "dino-vocal", species: "raptor", cue: "aggro" },
    { type: "dino-vocal", species: "megalodon", cue: "attack" },
    { type: "dino-vocal", species: "anky", cue: "hurt" },
    { type: "dino-footstep", species: "trex", weight: "heavy" },
    { type: "dino-footstep", species: "dodo", weight: "light" },
    { type: "mount-attack", species: "trex", hit: true },
    { type: "mount-attack", species: "raptor", hit: false },
    { type: "structure-demolish", kind: "wall" },
    { type: "player-land", hard: false },
    { type: "player-land", hard: true },
    ...ALL_ELEVEN_SPECIES.map((species): SimEvent => ({
      type: "dino-roar",
      species,
      intense: true,
    })),
    ...ALL_ELEVEN_SPECIES.map((species): SimEvent => ({
      type: "dino-roar",
      species,
      intense: false,
    })),
  ];
}

/** One direct-form biquad pass; `b` and `a` are normalised so that a0 is 1. */
function filterBiquad(
  samples: Float64Array,
  [b0, b1, b2]: readonly [number, number, number],
  [a1, a2]: readonly [number, number],
): Float64Array {
  const out = new Float64Array(samples.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const x = samples[i] ?? 0;
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    out[i] = y;
  }
  return out;
}

/** K-weighted gated loudness (BS.1770) of a 44.1 kHz 16-bit PCM wav. */
function measureWavLufs(wav: Buffer): number {
  expect([wav.readUInt16LE(20), wav.readUInt32LE(24), wav.readUInt16LE(34)]).toEqual([
    1, 44_100, 16,
  ]);
  const channels = wav.readUInt16LE(22);
  const dataStart = wav.indexOf("data", 12, "latin1") + 8;
  const frames = Math.floor((wav.length - dataStart) / (2 * channels));
  const hop = 4410;
  const hopPower = new Float64Array(Math.floor(frames / hop));
  for (let channel = 0; channel < channels; channel += 1) {
    const samples = new Float64Array(frames);
    for (let i = 0; i < frames; i += 1) {
      samples[i] = wav.readInt16LE(dataStart + (i * channels + channel) * 2) / 32_768;
    }
    const shelved = filterBiquad(
      samples,
      [1.5308412300498355, -2.6509799951536985, 1.1690790799210682],
      [-1.6636551132560204, 0.7125954280732254],
    );
    const weighted = filterBiquad(shelved, [1, -2, 1], [-1.9891696736297957, 0.9891990357870394]);
    for (let i = 0; i < hopPower.length * hop; i += 1) {
      const block = Math.floor(i / hop);
      hopPower[block] = (hopPower[block] ?? 0) + (weighted[i] ?? 0) ** 2 / hop;
    }
  }
  const blocks: number[] = [];
  for (let i = 0; i + 4 <= hopPower.length; i += 1) {
    blocks.push(hopPower.subarray(i, i + 4).reduce((sum, power) => sum + power, 0) / 4);
  }
  const mean = (values: readonly number[]) =>
    values.reduce((sum, value) => sum + value, 0) / values.length;
  const audible = blocks.filter((power) => power > 10 ** ((-70 + 0.691) / 10));
  const gated = audible.filter((power) => power > mean(audible) / 10);
  return -0.691 + 10 * Math.log10(mean(gated));
}

describe("PrimalAudioEngine", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("reports all compiled clips and plays decoded SoundBank SFX, groups, stereo pan, boss music, and all SimEvents", async () => {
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

    const audio = new PrimalAudioEngine(() => mockCtx as unknown as AudioContext, { loader });
    expect(audio.getTotalClipCount()).toBe(CLIP_COUNT);
    expect(audio.getLoadedClipCount()).toBe(0);

    audio.unlock();
    await flushMicrotasks(96);
    expect(audio.getLoadedClipCount()).toBe(CLIP_COUNT);

    // Adaptive music: title, obelisk, combat, boss play music; calm day/night exploration stays silent ("off")
    const oscBeforeMusic = mockCtx.createOscillator.mock.calls.length;
    audio.setMusicState(true, "day", false, false, true, false);
    expect(audio.getMusicMode()).toBe("title");
    audio.setMusicState(true, "day", false, false, false, false);
    expect(audio.getMusicMode()).toBe("off");
    audio.setMusicState(true, "night", false, false, false, false);
    expect(audio.getMusicMode()).toBe("off");
    audio.setMusicState(true, "day", false, true, false, false);
    expect(audio.getMusicMode()).toBe("obelisk");
    audio.setMusicState(true, "day", true, true, false, false);
    expect(audio.getMusicMode()).toBe("combat");
    audio.setMusicState(true, "day", true, true, false, true);
    expect(audio.getMusicMode()).toBe("boss");
    mockCtx.currentTime += 0.5;
    vi.advanceTimersByTime(300);
    expect(mockCtx.createOscillator.mock.calls.length).toBe(oscBeforeMusic);
    expect(mockCtx.bufferSources.some((src) => src.loop)).toBe(true);

    // Round-robin harvest & dirt footsteps + cooldown checks
    const srcsBeforeHarvest = mockCtx.bufferSources.length;
    audio.playHarvest("wood");
    audio.playHarvest("wood");
    expect(mockCtx.bufferSources.length).toBe(srcsBeforeHarvest + 2);
    audio.playHarvest("wood");
    expect(mockCtx.bufferSources.length).toBe(srcsBeforeHarvest + 2);

    mockCtx.currentTime += 0.25;
    audio.playHarvest("stone");
    audio.playHarvest("bush");
    audio.playHarvest("carcass");

    // Direct helper methods + stereo panning clamping + new public helpers
    audio.playFootstep("sand", false);
    mockCtx.currentTime += 0.25;
    audio.playFootstep("dirt", false);
    mockCtx.currentTime += 0.25;
    audio.playFootstep("dirt", false);
    mockCtx.currentTime += 0.25;
    audio.playFootstep("water", false);
    mockCtx.currentTime += 0.25;
    audio.playFootstep("swim", false);
    mockCtx.currentTime += 0.25;
    audio.playFootstep("dirt", true);
    audio.playDiloSpit(1.4); // clamped to 0.8
    audio.playBolaThrow();
    audio.playBowDraw();
    audio.playFieldJournal();
    audio.playWhistle("follow");
    mockCtx.currentTime += 0.25;
    audio.playWhistle("stay");
    mockCtx.currentTime += 0.25;
    audio.playWhistle("attack-target");
    mockCtx.currentTime += 0.25;
    audio.playWhistle("move-to");
    audio.playTameComplete();
    audio.playUiMove();
    audio.playUiConfirm();
    audio.playUiBack();

    expect(mockCtx.panners.some((p) => Math.abs(p.pan.value - 0.8) < 1e-4)).toBe(true);

    // Every single SimEvent (including all 10 new expansion events & all 11 species) through SoundBank
    const playClipSpy = vi.spyOn(
      (audio as unknown as { soundBank: { playClip: (...args: unknown[]) => boolean } }).soundBank,
      "playClip",
    );
    mockCtx.currentTime += 15.0;
    for (const event of createAllEvents()) {
      mockCtx.currentTime += 15.0;
      audio.handleEvent(event, -0.5);
    }
    expect(mockCtx.createOscillator.mock.calls.length).toBe(0);

    // Verify dedicated new clips were actually dispatched (replacing placeholders!)
    const playedIds = new Set(playClipSpy.mock.calls.map((call) => String(call[0])));
    expect(playedIds.has("harvest-carcass")).toBe(true);
    expect(playedIds.has("harvest-tree-fall")).toBe(true);
    expect(playedIds.has("bow-draw")).toBe(true);
    expect(playedIds.has("spear-break")).toBe(true);
    expect(playedIds.has("torch-ignite")).toBe(true);
    expect(playedIds.has("water-submerge")).toBe(true);
    expect(playedIds.has("stinger-field-journal")).toBe(true);
    expect(playedIds.has("stinger-dawn")).toBe(true);
    expect(playedIds.has("stinger-dusk")).toBe(true);
    expect(playedIds.has("status-shiver")).toBe(true);
    expect(playedIds.has("whistle-attack")).toBe(true);
    expect(playedIds.has("dino-ptera")).toBe(true);
    expect(playedIds.has("dino-stego")).toBe(true);
    expect(playedIds.has("dino-carno")).toBe(true);
    expect(playedIds.has("dino-saddle-mount")).toBe(true);
    expect(playedIds.has("dino-megalodon")).toBe(true);
    expect(playedIds.has("dino-anky")).toBe(true);
    expect(playedIds.has("structure-demolish")).toBe(true);
    expect(playedIds.has("player-land")).toBe(true);
    expect(
      playedIds.has("step-dirt-1") ||
        playedIds.has("step-dirt-2") ||
        playedIds.has("step-dirt-3") ||
        playedIds.has("step-dirt-4"),
    ).toBe(true);
    expect(
      playedIds.has("step-rock-1") || playedIds.has("step-rock-2") || playedIds.has("step-rock-3"),
    ).toBe(true);
    expect(
      playedIds.has("step-wood-1") || playedIds.has("step-wood-2") || playedIds.has("step-wood-3"),
    ).toBe(true);
    expect(playedIds.has("step-water-1") || playedIds.has("step-water-2")).toBe(true);
    expect(playedIds.has("step-swim-1") || playedIds.has("step-swim-2")).toBe(true);
    expect(playedIds.has("dino-stomp-heavy")).toBe(true);
    expect(playedIds.has("dino-stomp-light")).toBe(true);
    expect(playedIds.has("ui-back")).toBe(true);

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

  it("drives rain storm + thunder rolls, underwater LPF muffle + submerge splash, torch flame + ignite, and low-HP heartbeat", async () => {
    const mockCtx = createMockAudioContext("running");
    const loader = vi.fn(() => Promise.resolve(createFakeAudioBuffer(0.8)));

    const audio = new PrimalAudioEngine(() => mockCtx as unknown as AudioContext, { loader });
    audio.unlock();
    await flushMicrotasks(96);
    expect(audio.getLoadedClipCount()).toBe(CLIP_COUNT);

    const soundBank = (
      audio as unknown as {
        soundBank: {
          syncLoop: (...args: unknown[]) => boolean;
          playClip: (...args: unknown[]) => boolean;
          setBusVolumes: (...args: unknown[]) => void;
          setMasterLowpassHz: (...args: unknown[]) => void;
        };
      }
    ).soundBank;
    const syncLoopSpy = vi.spyOn(soundBank, "syncLoop");
    const playClipSpy = vi.spyOn(soundBank, "playClip");
    const setBusVolumesSpy = vi.spyOn(soundBank, "setBusVolumes");
    const setMasterLowpassSpy = vi.spyOn(soundBank, "setMasterLowpassHz");

    // 1. Enter clear surfaced weather with torch off and healthy HP
    audio.syncEnvironmentLoops({
      beachWeight: 0.7,
      jungleWeight: 0.3,
      isNight: false,
      campfireDistance: Number.POSITIVE_INFINITY,
      obeliskDistance: 100,
      active: true,
      weather: "clear",
      underwater: false,
      torchHeld: false,
      hpRatio: 1.0,
      dt: 0.1,
    });
    expect(syncLoopSpy).toHaveBeenCalledWith(
      "amb-rain-storm",
      expect.objectContaining({ active: false, gain: 0 }),
    );
    expect(syncLoopSpy).toHaveBeenCalledWith(
      "amb-underwater",
      expect.objectContaining({ active: false, gain: 0 }),
    );
    expect(playClipSpy).not.toHaveBeenCalledWith("water-submerge", expect.anything());

    // 2. Rainstorm activates amb-rain-storm and schedules sparse sfx-thunder-roll as dt accumulates
    syncLoopSpy.mockClear();
    playClipSpy.mockClear();
    audio.syncEnvironmentLoops({
      beachWeight: 0.7,
      jungleWeight: 0.3,
      isNight: false,
      campfireDistance: Number.POSITIVE_INFINITY,
      obeliskDistance: 100,
      active: true,
      weather: "rain",
      underwater: false,
      torchHeld: true,
      hpRatio: 0.2,
      dt: 7.0,
    });

    expect(syncLoopSpy).toHaveBeenCalledWith(
      "amb-rain-storm",
      expect.objectContaining({ active: true, lowpassHz: 20000, bus: "ambience" }),
    );
    expect(syncLoopSpy).toHaveBeenCalledWith(
      "loop-torch-flame",
      expect.objectContaining({ active: true, bus: "ambience", lowpassHz: 4200 }),
    );
    expect(syncLoopSpy).toHaveBeenCalledWith(
      "loop-heartbeat",
      expect.objectContaining({ active: true, bus: "ambience" }),
    );
    // Torch equip transition played torch-ignite, and 7s > 6s initial thunder delay played sfx-thunder-roll
    expect(playClipSpy).toHaveBeenCalledWith("torch-ignite", expect.anything());
    expect(playClipSpy).toHaveBeenCalledWith("sfx-thunder-roll", expect.anything());

    // 3. Lower HP further (0.05) scales heartbeat gain and playbackRate up
    const firstHeartbeat = syncLoopSpy.mock.calls.find((call) => call[0] === "loop-heartbeat")?.[1];
    const firstHeartbeatGain = (firstHeartbeat as { gain: number }).gain;
    syncLoopSpy.mockClear();
    audio.syncEnvironmentLoops({
      beachWeight: 0.7,
      jungleWeight: 0.3,
      isNight: false,
      campfireDistance: Number.POSITIVE_INFINITY,
      obeliskDistance: 100,
      active: true,
      weather: "rain",
      underwater: false,
      torchHeld: true,
      hpRatio: 0.05,
      dt: 0.1,
    });
    const heartbeatCall = syncLoopSpy.mock.calls.find((call) => call[0] === "loop-heartbeat");
    expect(heartbeatCall).toBeDefined();
    const hbOpts = heartbeatCall?.[1] as { gain: number; playbackRate: number };
    expect(hbOpts.gain).toBeGreaterThan(firstHeartbeatGain * 1.2);
    expect(hbOpts.playbackRate).toBeGreaterThan(1.18);

    // 4. Dive underwater -> plays water-submerge, activates amb-underwater, muffles surface loops to 550 Hz,
    // ducks music bus, ramps SoundBank + fallback master LPF to 550 Hz, and extinguishes torch loop
    syncLoopSpy.mockClear();
    playClipSpy.mockClear();
    setBusVolumesSpy.mockClear();
    setMasterLowpassSpy.mockClear();
    mockCtx.currentTime += 1.0;
    audio.syncEnvironmentLoops({
      beachWeight: 0.7,
      jungleWeight: 0.3,
      isNight: false,
      campfireDistance: 4,
      obeliskDistance: 12,
      active: true,
      weather: "rain",
      underwater: true,
      torchHeld: true,
      hpRatio: 0.8,
      dt: 0.1,
    });
    expect(playClipSpy).toHaveBeenCalledWith(
      "water-submerge",
      expect.objectContaining({ rate: 1, sendToReverb: 0 }),
    );
    expect(syncLoopSpy).toHaveBeenCalledWith(
      "amb-underwater",
      expect.objectContaining({ active: true, lowpassHz: 800, bus: "ambience" }),
    );
    expect(syncLoopSpy).toHaveBeenCalledWith(
      "amb-beach-waves",
      expect.objectContaining({ active: true, lowpassHz: 550, bus: "ambience" }),
    );
    expect(syncLoopSpy).toHaveBeenCalledWith(
      "amb-rain-storm",
      expect.objectContaining({ active: true, lowpassHz: 550, bus: "ambience" }),
    );
    expect(syncLoopSpy).toHaveBeenCalledWith(
      "loop-torch-flame",
      expect.objectContaining({ active: false, gain: 0, bus: "ambience" }),
    );
    expect(syncLoopSpy).toHaveBeenCalledWith(
      "loop-heartbeat",
      expect.objectContaining({ active: false, gain: 0, bus: "ambience" }),
    );
    expect(setBusVolumesSpy).toHaveBeenCalledWith(expect.objectContaining({ music: 0.2 }));
    expect(setMasterLowpassSpy).toHaveBeenCalledWith(550, 0.25);
    // Fallback master underwater filter also ramped to 550 Hz
    const masterFilter = mockCtx.filters[0];
    expect(masterFilter?.frequency.linearRampToValueAtTime).toHaveBeenCalledWith(
      550,
      expect.any(Number),
    );

    // 5. Resurface -> plays water-submerge (rate 1.14), restores 20000 Hz master LPF and music volume
    playClipSpy.mockClear();
    setBusVolumesSpy.mockClear();
    setMasterLowpassSpy.mockClear();
    mockCtx.currentTime += 1.0;
    audio.syncEnvironmentLoops({
      beachWeight: 0.7,
      jungleWeight: 0.3,
      isNight: false,
      campfireDistance: 4,
      obeliskDistance: 12,
      active: true,
      weather: "clear",
      underwater: false,
      torchHeld: false,
      hpRatio: 0.8,
      dt: 0.1,
    });
    expect(playClipSpy).toHaveBeenCalledWith(
      "water-submerge",
      expect.objectContaining({ rate: 1.14, sendToReverb: 0 }),
    );
    expect(setBusVolumesSpy).toHaveBeenCalledWith(expect.objectContaining({ music: 0.36 }));
    expect(setMasterLowpassSpy).toHaveBeenCalledWith(20000, 0.25);
    expect(masterFilter?.frequency.linearRampToValueAtTime).toHaveBeenCalledWith(
      20000,
      expect.any(Number),
    );

    audio.dispose();
    expect(masterFilter?.disconnect).toHaveBeenCalled();
    expect(mockCtx.close).not.toHaveBeenCalled();
  });

  it("gracefully falls back to procedural Web Audio when SoundBank buffers are not loaded yet", () => {
    const mockCtx = createMockAudioContext("running");
    const audio = new PrimalAudioEngine(() => mockCtx as unknown as AudioContext, {
      loader: () => Promise.resolve(null),
    });
    audio.unlock();

    audio.handleEvents(createAllEvents());
    audio.playUiMove();
    audio.playUiConfirm();
    audio.playUiBack();

    // Procedural thunder fallback during rain
    audio.syncEnvironmentLoops({
      beachWeight: 0.5,
      jungleWeight: 0.5,
      isNight: false,
      campfireDistance: Number.POSITIVE_INFINITY,
      obeliskDistance: 100,
      active: true,
      weather: "rain",
      underwater: false,
      torchHeld: true,
      dt: 7.0,
    });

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

  it("transitions across all adaptive music modes including boss and pumps procedural fallback lookahead steps", () => {
    const mockCtx = createMockAudioContext("running");
    const audio = new PrimalAudioEngine(() => mockCtx as unknown as AudioContext, {
      loader: () => Promise.resolve(null),
    });

    const pumpTime = (steps: number): void => {
      for (let i = 0; i < steps; i += 1) {
        mockCtx.currentTime += 0.1;
        vi.advanceTimersByTime(60);
      }
    };

    expect(audio.getMusicMode()).toBe("off");

    audio.setMusicState(true, "day", false, false, true, false);
    expect(audio.getMusicMode()).toBe("title");
    pumpTime(8);

    // Calm exploration day/night defaults to musical silence ("off")
    audio.setMusicState(true, "day", false, false, false, false);
    expect(audio.getMusicMode()).toBe("off");
    pumpTime(4);

    audio.setMusicState(true, "night", false, false, false, false);
    expect(audio.getMusicMode()).toBe("off");
    pumpTime(4);

    audio.setMusicState(true, "day", false, true, false, false);
    expect(audio.getMusicMode()).toBe("obelisk");
    pumpTime(16);

    audio.setMusicState(true, "day", true, true, false, false);
    expect(audio.getMusicMode()).toBe("combat");
    pumpTime(12);

    audio.setMusicState(true, "day", true, true, false, true);
    expect(audio.getMusicMode()).toBe("boss");
    pumpTime(12);

    expect(mockCtx.createOscillator.mock.calls.length).toBeGreaterThan(12);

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
    const audio = new PrimalAudioEngine(() => suspendedCtx as unknown as AudioContext, {
      loader: () => Promise.resolve(null),
    });

    audio.handleEvent({ type: "eat-food" });
    expect(suspendedCtx.createOscillator).not.toHaveBeenCalled();
    expect(suspendedCtx.resume).toHaveBeenCalled();

    await flushMicrotasks(4);
    audio.handleEvent({ type: "eat-food" });
    expect(suspendedCtx.createOscillator).toHaveBeenCalled();
    audio.dispose();

    const silentAudio = new PrimalAudioEngine(() => null);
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

    const audio = new PrimalAudioEngine(() => suspendedCtx as unknown as AudioContext, {
      loader: () => Promise.resolve(null),
    });
    audio.unlock();

    // Master gain must NOT schedule setValueAtTime on a suspended AudioContext
    const masterGainResult = suspendedCtx.createGain.mock.results[0]?.value as
      { gain: MockAudioParam } | undefined;
    expect(masterGainResult).toBeDefined();
    expect(masterGainResult?.gain.setValueAtTime).not.toHaveBeenCalled();
    expect(masterGainResult?.gain.value).toBeCloseTo(0.3, 4);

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

    const audio = new PrimalAudioEngine(() => suspendedCtx as unknown as AudioContext, {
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

  it("epsilon-gates syncEnvironmentLoops() across all loops on steady ticks and force-applies on >= 0.008 delta, exact 0 silence, mute toggle, and context resume", async () => {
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

    const audio = new PrimalAudioEngine(() => mockCtx as unknown as AudioContext, { loader });
    audio.unlock();
    await flushMicrotasks(96);
    expect(audio.getLoadedClipCount()).toBe(CLIP_COUNT);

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

    // Initial environment sync initializes all loops
    const baseEnv = {
      beachWeight: 0.6,
      jungleWeight: 0.4,
      isNight: false,
      campfireDistance: 6,
      obeliskDistance: 16,
      active: true,
    };
    audio.syncEnvironmentLoops(baseEnv);
    expect(syncLoopSpy).toHaveBeenCalledTimes(LOOP_IDS.length);
    const rampsAfterInit = countTotalRamps();
    expect(rampsAfterInit).toBeGreaterThan(0);

    // 1. Repeated identical calls (e.g. 60 frames stationary) MUST NOT call syncLoop() or schedule ramps
    syncLoopSpy.mockClear();
    for (let i = 0; i < 60; i += 1) {
      audio.syncEnvironmentLoops(baseEnv);
    }
    expect(syncLoopSpy).not.toHaveBeenCalled();
    expect(countTotalRamps()).toBe(rampsAfterInit);

    // 2. Sub-epsilon gain drift (< 0.008) on beach (+0.0062) and jungle (+0.0046) MUST skip syncLoop()
    audio.syncEnvironmentLoops({
      ...baseEnv,
      beachWeight: 0.61,
      jungleWeight: 0.39,
    });
    expect(syncLoopSpy).not.toHaveBeenCalled();
    expect(countTotalRamps()).toBe(rampsAfterInit);

    // 3. Meaningful gain delta (>= 0.008) on beach (+0.031) triggers ONLY amb-beach-waves immediately
    audio.syncEnvironmentLoops({
      ...baseEnv,
      beachWeight: 0.65,
      jungleWeight: 0.35,
    });
    expect(syncLoopSpy).toHaveBeenCalledWith(
      "amb-beach-waves",
      expect.objectContaining({ active: true, bus: "ambience" }),
    );
    expect(countTotalRamps()).toBeGreaterThan(rampsAfterInit);

    // 4. Exact 0 silence transition MUST force-apply even when previous gain was < 0.008!
    audio.syncEnvironmentLoops({
      ...baseEnv,
      beachWeight: 0.65,
      jungleWeight: 0.35,
      campfireDistance: 13.3,
    });
    syncLoopSpy.mockClear();
    audio.syncEnvironmentLoops({
      ...baseEnv,
      beachWeight: 0.65,
      jungleWeight: 0.35,
      campfireDistance: Number.POSITIVE_INFINITY,
    });
    expect(syncLoopSpy).toHaveBeenCalledTimes(1);
    expect(syncLoopSpy).toHaveBeenCalledWith(
      "loop-campfire",
      expect.objectContaining({ active: false, gain: 0, bus: "ambience" }),
    );

    // Repeated inactive calls for campfire stay silent with zero syncLoop calls
    syncLoopSpy.mockClear();
    audio.syncEnvironmentLoops({
      ...baseEnv,
      beachWeight: 0.65,
      jungleWeight: 0.35,
      campfireDistance: Number.POSITIVE_INFINITY,
    });
    expect(syncLoopSpy).not.toHaveBeenCalled();

    // 5. Mute toggle resets cache -> stops all loops on mute, restores active loops on unmute
    syncLoopSpy.mockClear();
    audio.setMuted(true);
    expect(syncLoopSpy).toHaveBeenCalledTimes(LOOP_IDS.length);
    syncLoopSpy.mockClear();
    audio.setMuted(false);
    expect(syncLoopSpy).toHaveBeenCalledTimes(LOOP_IDS.length);

    // 6. Context suspended -> resume resets cache and re-applies loops immediately on running
    syncLoopSpy.mockClear();
    mockCtx.state = "suspended";
    audio.syncEnvironmentLoops({
      ...baseEnv,
      beachWeight: 0.65,
      jungleWeight: 0.35,
      campfireDistance: Number.POSITIVE_INFINITY,
    });
    expect(syncLoopSpy).not.toHaveBeenCalled();
    audio.unlock();
    await flushMicrotasks(8);
    expect(mockCtx.state).toBe("running");
    expect(syncLoopSpy).toHaveBeenCalledTimes(LOOP_IDS.length);

    // Steady after resume skips again
    syncLoopSpy.mockClear();
    audio.syncEnvironmentLoops({
      ...baseEnv,
      beachWeight: 0.65,
      jungleWeight: 0.35,
      campfireDistance: Number.POSITIVE_INFINITY,
    });
    expect(syncLoopSpy).not.toHaveBeenCalled();

    audio.dispose();
  });

  it("enforces studio mix hygiene: dry foley reverb=0, outdoor reverb=0.2, zero beach jungle floor, rain jungle ducking, melee-swing suppression on impacts, ambient dino cooldowns, and zero frame-0 oscillator fallback while preloading", async () => {
    // 1. Verify zero frame-0 oscillator bleeps while SoundBank preload is in flight!
    const preloadCtx = createMockAudioContext("running");
    const pendingResolvers: Array<(buf: AudioBuffer | null) => void> = [];
    const deferredLoader = vi.fn(
      () =>
        new Promise<AudioBuffer | null>((resolve) => {
          pendingResolvers.push(resolve);
        }),
    );
    const preloadingAudio = new PrimalAudioEngine(() => preloadCtx as unknown as AudioContext, {
      loader: deferredLoader,
      suppressProceduralDuringPreload: true,
    });
    preloadingAudio.setMusicState(true, "day", false, false, true, false);
    preloadingAudio.playUiConfirm();
    preloadingAudio.playFootstep("sand", false);
    preloadingAudio.handleEvent({ type: "dino-roar", species: "trex", intense: true });
    preloadCtx.currentTime += 0.3;
    vi.advanceTimersByTime(250);
    // ZERO cheap oscillator beeps or noise bursts while MP3s are loading!
    expect(preloadCtx.createOscillator).not.toHaveBeenCalled();
    expect(preloadCtx.bufferSources).toHaveLength(0);

    // Resolve priority clip(s) -> SoundBank starts music-title smoothly without oscillators
    for (const resolve of pendingResolvers) {
      resolve(createFakeAudioBuffer(0.8));
    }
    await flushMicrotasks(96);
    expect(preloadCtx.createOscillator).not.toHaveBeenCalled();
    expect(preloadCtx.bufferSources.some((src) => src.loop)).toBe(true);
    preloadingAudio.dispose();

    // 2. Verify studio SoundBank bus routing, zero beach cicada floor, rain 60% jungle duck,
    // dry foley sendToReverb=0, outdoor sendToReverb=0.2, swing suppression, and dino cooldowns
    const bankCtx = createMockAudioContext("running");
    const loader = vi.fn(() => Promise.resolve(createFakeAudioBuffer(0.6)));
    const bankAudio = new PrimalAudioEngine(() => bankCtx as unknown as AudioContext, { loader });
    bankAudio.unlock();
    await flushMicrotasks(96);

    const soundBank = (
      bankAudio as unknown as {
        soundBank: {
          playClip: (...args: unknown[]) => boolean;
          syncLoop: (...args: unknown[]) => boolean;
        };
      }
    ).soundBank;
    const playClipSpy = vi.spyOn(soundBank, "playClip");
    const syncLoopSpy = vi.spyOn(soundBank, "syncLoop");

    // South Beach (beachWeight=1, jungleWeight=0): amb-jungle-day MUST be completely off (gain 0)!
    bankAudio.syncEnvironmentLoops({
      beachWeight: 1,
      jungleWeight: 0,
      isNight: false,
      campfireDistance: Number.POSITIVE_INFINITY,
      obeliskDistance: 100,
      active: true,
      weather: "clear",
    });
    expect(syncLoopSpy).toHaveBeenCalledWith(
      "amb-beach-waves",
      expect.objectContaining({ active: true, bus: "ambience" }),
    );
    expect(syncLoopSpy).toHaveBeenCalledWith(
      "amb-jungle-day",
      expect.objectContaining({ active: false, gain: 0, bus: "ambience" }),
    );

    // Jungle clear vs rainstorm: rain ducks dry jungle bed by 60% (0.4x)
    syncLoopSpy.mockClear();
    bankAudio.syncEnvironmentLoops({
      beachWeight: 0,
      jungleWeight: 1,
      isNight: false,
      campfireDistance: Number.POSITIVE_INFINITY,
      obeliskDistance: 100,
      active: true,
      weather: "clear",
    });
    const clearJungleCall = syncLoopSpy.mock.calls.find((c) => c[0] === "amb-jungle-day");
    const clearJungleGain = (clearJungleCall?.[1] as { gain: number }).gain;
    expect(clearJungleGain).toBeGreaterThan(0);

    syncLoopSpy.mockClear();
    bankAudio.syncEnvironmentLoops({
      beachWeight: 0,
      jungleWeight: 1,
      isNight: false,
      campfireDistance: Number.POSITIVE_INFINITY,
      obeliskDistance: 100,
      active: true,
      weather: "rain",
    });
    const rainJungleCall = syncLoopSpy.mock.calls.find((c) => c[0] === "amb-jungle-day");
    const rainJungleGain = (rainJungleCall?.[1] as { gain: number }).gain;
    expect(rainJungleGain).toBeCloseTo(clearJungleGain * 0.4, 3);

    // Reverb hygiene: UI, footsteps, harvesting, weapons are 100% dry (sendToReverb: 0);
    // whistles, dino roars, beacons, and thunder keep subtle 0.2 outdoor reverb
    playClipSpy.mockClear();
    bankAudio.playUiConfirm();
    bankAudio.playFootstep("sand", false);
    bankAudio.playHarvest("wood");
    bankAudio.playWhistle("attack-target");
    expect(playClipSpy).toHaveBeenCalledWith(
      "ui-confirm",
      expect.objectContaining({ sendToReverb: 0 }),
    );
    expect(playClipSpy).toHaveBeenCalledWith(
      expect.stringMatching(/^step-sand-[1-4]$/),
      expect.objectContaining({ sendToReverb: 0 }),
    );
    expect(playClipSpy).toHaveBeenCalledWith(
      expect.stringMatching(/^harvest-wood-[1-2]$/),
      expect.objectContaining({ sendToReverb: 0 }),
    );
    expect(playClipSpy).toHaveBeenCalledWith(
      "whistle-attack",
      expect.objectContaining({ gain: 0.85, sendToReverb: 0.2 }),
    );

    // Suppress melee-swing when harvest-hit fires on the same strike batch
    playClipSpy.mockClear();
    bankCtx.currentTime += 1.0;
    bankAudio.handleEvents([
      { type: "weapon-swing", tool: "stone-hatchet" },
      { type: "harvest-hit", kind: "palm-tree", depleted: false },
    ]);
    expect(playClipSpy).not.toHaveBeenCalledWith("melee-swing", expect.anything());
    expect(playClipSpy).toHaveBeenCalledWith(
      expect.stringMatching(/^harvest-wood-[1-2]$/),
      expect.anything(),
    );

    // Air swing (no impact in batch) still plays melee-swing cleanly
    playClipSpy.mockClear();
    bankCtx.currentTime += 1.0;
    bankAudio.handleEvents([{ type: "weapon-swing", tool: "stone-hatchet" }]);
    expect(playClipSpy).toHaveBeenCalledWith(
      "melee-swing",
      expect.objectContaining({ sendToReverb: 0 }),
    );

    // Ambient wild-dino vocal cooldowns: >= 5s global, >= 12s per species; intense roars bypass!
    playClipSpy.mockClear();
    bankCtx.currentTime += 20.0;
    bankAudio.handleEvent({ type: "dino-roar", species: "dodo", intense: false });
    expect(playClipSpy).toHaveBeenCalledTimes(1);

    // +2s later: another species blocked by >= 5s global cooldown
    bankCtx.currentTime += 2.0;
    bankAudio.handleEvent({ type: "dino-roar", species: "parasaur", intense: false });
    expect(playClipSpy).toHaveBeenCalledTimes(1);

    // +4s later (total +6s): parasaur allowed, but dodo still blocked by >= 12s per-species cooldown
    bankCtx.currentTime += 4.0;
    bankAudio.handleEvent({ type: "dino-roar", species: "parasaur", intense: false });
    expect(playClipSpy).toHaveBeenCalledTimes(2);
    bankCtx.currentTime += 5.0; // +11s since dodo
    bankAudio.handleEvent({ type: "dino-roar", species: "dodo", intense: false });
    expect(playClipSpy).toHaveBeenCalledTimes(2);

    // +2s later (+13s since dodo, +7s since parasaur): dodo plays again!
    bankCtx.currentTime += 2.0;
    bankAudio.handleEvent({ type: "dino-roar", species: "dodo", intense: false });
    expect(playClipSpy).toHaveBeenCalledTimes(3);

    // Intense combat/boss roar ALWAYS bypasses ambient throttle immediately!
    bankCtx.currentTime += 0.5;
    bankAudio.handleEvent({ type: "dino-roar", species: "trex", intense: true });
    expect(playClipSpy).toHaveBeenCalledWith(
      "dino-trex-roar",
      expect.objectContaining({ sendToReverb: 0.2 }),
    );

    bankCtx.currentTime += 0.5;
    bankAudio.playHarvest("carcass");
    expect(playClipSpy).toHaveBeenCalledWith(
      "harvest-carcass",
      expect.objectContaining({ gain: 1.0, sendToReverb: 0 }),
    );

    bankCtx.currentTime += 0.5;
    bankAudio.handleEvent({ type: "spear-break" });
    expect(playClipSpy).toHaveBeenCalledWith(
      "spear-break",
      expect.objectContaining({ gain: 1.0, sendToReverb: 0 }),
    );
    bankAudio.dispose();

    // 2. Verify procedural fallback deduplicates same-tick event + env edge triggers
    const fbCtx = createMockAudioContext("running");
    const fbAudio = new PrimalAudioEngine(() => fbCtx as unknown as AudioContext, {
      loader: () => Promise.resolve(null),
    });
    fbAudio.unlock();

    // Prime initial environment state (surfaced, torch off)
    fbAudio.syncEnvironmentLoops({
      beachWeight: 1,
      jungleWeight: 0,
      isNight: false,
      campfireDistance: Number.POSITIVE_INFINITY,
      obeliskDistance: 100,
      active: true,
      underwater: false,
      torchHeld: false,
      dt: 0.016,
    });

    // Same-tick torch-ignite event + env torchHeld edge -> only 1 procedural burst!
    const burstsBeforeTorch = fbCtx.bufferSources.length;
    fbAudio.handleEvent({ type: "torch-ignite" });
    fbAudio.syncEnvironmentLoops({
      beachWeight: 1,
      jungleWeight: 0,
      isNight: false,
      campfireDistance: Number.POSITIVE_INFINITY,
      obeliskDistance: 100,
      active: true,
      underwater: false,
      torchHeld: true,
      dt: 0.016,
    });
    expect(fbCtx.bufferSources.length).toBe(burstsBeforeTorch + 1);

    // Same-tick water-submerge event + env underwater edge -> only 1 procedural burst!
    fbCtx.currentTime += 0.5;
    const burstsBeforeDive = fbCtx.bufferSources.length;
    fbAudio.handleEvent({ type: "water-submerge", submerged: true });
    fbAudio.syncEnvironmentLoops({
      beachWeight: 1,
      jungleWeight: 0,
      isNight: false,
      campfireDistance: Number.POSITIVE_INFINITY,
      obeliskDistance: 100,
      active: true,
      underwater: true,
      torchHeld: true,
      dt: 0.016,
    });
    expect(fbCtx.bufferSources.length).toBe(burstsBeforeDive + 1);

    // Later resurface after >= 0.25s still triggers cleanly
    fbCtx.currentTime += 0.5;
    const burstsBeforeSurface = fbCtx.bufferSources.length;
    fbAudio.syncEnvironmentLoops({
      beachWeight: 1,
      jungleWeight: 0,
      isNight: false,
      campfireDistance: Number.POSITIVE_INFINITY,
      obeliskDistance: 100,
      active: true,
      underwater: false,
      torchHeld: false,
      dt: 0.016,
    });
    expect(fbCtx.bufferSources.length).toBe(burstsBeforeSurface + 1);

    fbAudio.dispose();
  });

  it("supports per-event spatial resolver in handleEvents with swing-impact suppression and clamped inverse-distance gainScale", async () => {
    const mockCtx = createMockAudioContext("running");
    const loader = vi.fn(() => Promise.resolve(createFakeAudioBuffer(0.6)));
    const audio = new PrimalAudioEngine(() => mockCtx as unknown as AudioContext, { loader });
    audio.unlock();
    await flushMicrotasks(96);

    const soundBank = (
      audio as unknown as {
        soundBank: {
          playClip: (...args: unknown[]) => boolean;
        };
      }
    ).soundBank;
    const playClipSpy = vi.spyOn(soundBank, "playClip");

    // 1. Batch with weapon-swing + dino-hit suppresses melee-swing while resolving per-event pan & gainScale
    playClipSpy.mockClear();
    mockCtx.currentTime += 5.0;
    const scratch = { pan: 0, gainScale: 1 };
    audio.handleEvents(
      [
        { type: "weapon-swing", tool: "wooden-spear" },
        { type: "dino-hit", species: "raptor", torporHit: false },
      ],
      (ev) => {
        if (ev.type === "dino-hit") {
          scratch.pan = 0.6;
          scratch.gainScale = 0.5;
          return scratch;
        }
        return undefined;
      },
    );
    expect(playClipSpy).not.toHaveBeenCalledWith("spear-thrust", expect.anything());
    expect(playClipSpy).toHaveBeenCalledWith(
      "hit-flesh",
      expect.objectContaining({ pan: 0.6, gain: 0.5 }),
    );

    // 2. Batch with weapon-swing + carcass-harvest also suppresses melee-swing and scales carcass gain
    playClipSpy.mockClear();
    mockCtx.currentTime += 5.0;
    audio.handleEvents(
      [
        { type: "weapon-swing", tool: "stone-hatchet" },
        { type: "carcass-harvest", species: "dodo", depleted: false },
      ],
      () => ({ pan: -0.4, gainScale: 0.75 }),
    );
    expect(playClipSpy).not.toHaveBeenCalledWith("melee-swing", expect.anything());
    expect(playClipSpy).toHaveBeenCalledWith(
      "harvest-carcass",
      expect.objectContaining({ pan: -0.4, gain: 0.75 }),
    );

    // 3. Distant dino vocals (~35m -> ~0.30, ~45m -> ~0.24) attenuate cleanly while close (<= 8m) stays 1.0
    playClipSpy.mockClear();
    mockCtx.currentTime += 20.0;
    audio.handleEvent({ type: "dino-roar", species: "trex", intense: true }, 0.7, 1.0);
    const closeRoarOpts = playClipSpy.mock.calls[0]?.[1] as { gain?: number; pan?: number };
    expect(closeRoarOpts.pan).toBeCloseTo(0.7, 4);
    expect(closeRoarOpts.gain).toBeCloseTo(0.98, 4);

    playClipSpy.mockClear();
    mockCtx.currentTime += 2.0;
    audio.handleEvent({ type: "dino-roar", species: "trex", intense: true }, -0.65, 0.3);
    const midFarRoarOpts = playClipSpy.mock.calls[0]?.[1] as { gain?: number; pan?: number };
    expect(midFarRoarOpts.pan).toBeCloseTo(-0.65, 4);
    expect(midFarRoarOpts.gain).toBeCloseTo(0.98 * 0.3, 4);

    playClipSpy.mockClear();
    mockCtx.currentTime += 2.0;
    audio.handleEvent({ type: "dino-roar", species: "carno", intense: true }, 0.8, 0.24);
    const farRoarOpts = playClipSpy.mock.calls[0]?.[1] as { gain?: number; pan?: number };
    expect(farRoarOpts.gain).toBeCloseTo(0.98 * 0.24, 4);

    // 4. No floor: far sounds fade out and stop costing a voice; > 1.0 clamps to 1.0
    playClipSpy.mockClear();
    mockCtx.currentTime += 2.0;
    audio.handleEvent({ type: "dino-ko", species: "trike" }, -0.5, 0.05);
    expect(playClipSpy).toHaveBeenCalledWith(
      "dino-ko-thud",
      expect.objectContaining({ pan: -0.5, gain: 0.05 }),
    );
    playClipSpy.mockClear();
    mockCtx.currentTime += 2.0;
    audio.handleEvent({ type: "dino-ko", species: "trike" }, -0.5, 0);
    expect(playClipSpy).not.toHaveBeenCalled();

    playClipSpy.mockClear();
    mockCtx.currentTime += 2.0;
    audio.handleEvent({ type: "dino-ko", species: "trike" }, 0.25, 2.4);
    expect(playClipSpy).toHaveBeenCalledWith(
      "dino-ko-thud",
      expect.objectContaining({ pan: 0.25, gain: 1.0 }),
    );

    playClipSpy.mockClear();
    mockCtx.currentTime += 2.0;
    audio.handleEvents(
      [{ type: "dino-died", species: "dodo", tamed: false, name: "Dodo" }],
      () => -0.35,
    );
    expect(playClipSpy).toHaveBeenCalledWith(
      "dino-ko-thud",
      expect.objectContaining({ pan: -0.35, gain: 1.0 }),
    );

    audio.dispose();
  });

  it("preloads all required priority clips and routes all 6 footstep surfaces, 4 gaits, mounted light/heavy/water/swim steps, and dino-unclaimed", async () => {
    const mockCtx = createMockAudioContext("running");
    const loader = vi.fn(() => Promise.resolve(createFakeAudioBuffer(0.4)));
    const audio = new PrimalAudioEngine(() => mockCtx as unknown as AudioContext, { loader });

    const soundBank = (
      audio as unknown as {
        soundBank: {
          preload: (
            ctx: AudioContext,
            opts?: { priorityIds?: readonly string[] },
          ) => Promise<number>;
          playClip: (...args: unknown[]) => boolean;
          playGroup: (...args: unknown[]) => boolean;
        };
      }
    ).soundBank;
    const preloadSpy = vi.spyOn(soundBank, "preload");
    const playClipSpy = vi.spyOn(soundBank, "playClip");
    const playGroupSpy = vi.spyOn(soundBank, "playGroup");

    audio.unlock();
    await flushMicrotasks(96);
    expect(audio.getLoadedClipCount()).toBe(CLIP_COUNT);

    // 1. Verify PRIORITY_CLIP_IDS includes every required title/ambience/UI/footstep/harvest/combat clip
    expect(preloadSpy).toHaveBeenCalledTimes(1);
    const priorityIds = preloadSpy.mock.calls[0]?.[1]?.priorityIds ?? [];
    const expectedPriorityIds = [
      "music-title",
      "amb-beach-waves",
      "amb-jungle-day",
      "ui-click",
      "ui-confirm",
      "ui-back",
      "step-sand-1",
      "step-sand-2",
      "step-sand-3",
      "step-sand-4",
      "step-dirt-1",
      "step-dirt-2",
      "step-dirt-3",
      "step-dirt-4",
      "step-rock-1",
      "step-wood-1",
      "step-water-1",
      "dino-stomp-heavy",
      "dino-stomp-light",
      "harvest-wood-1",
      "harvest-wood-2",
      "harvest-stone-1",
      "harvest-stone-2",
      "harvest-bush",
      "melee-swing",
      "hit-flesh",
    ];
    for (const id of expectedPriorityIds) {
      expect(priorityIds).toContain(id);
    }

    // 2. Round-robin cycling across all 6 footstep surface groups
    const surfaceGroups = [
      {
        surface: "sand" as const,
        group: "step-sand",
        clips: ["step-sand-1", "step-sand-2", "step-sand-3", "step-sand-4"],
        cooldownSec: 0.11,
      },
      {
        surface: "dirt" as const,
        group: "step-dirt",
        clips: ["step-dirt-1", "step-dirt-2", "step-dirt-3", "step-dirt-4"],
        cooldownSec: 0.11,
      },
      {
        surface: "rock" as const,
        group: "step-rock",
        clips: ["step-rock-1", "step-rock-2", "step-rock-3"],
        cooldownSec: 0.11,
      },
      {
        surface: "wood" as const,
        group: "step-wood",
        clips: ["step-wood-1", "step-wood-2", "step-wood-3"],
        cooldownSec: 0.11,
      },
      {
        surface: "water" as const,
        group: "step-water",
        clips: ["step-water-1", "step-water-2"],
        cooldownSec: 0.11,
      },
      {
        surface: "swim" as const,
        group: "step-swim",
        clips: ["step-swim-1", "step-swim-2"],
        cooldownSec: 0.22,
      },
    ];

    for (const entry of surfaceGroups) {
      playClipSpy.mockClear();
      playGroupSpy.mockClear();
      const playedClips: string[] = [];
      for (let i = 0; i < entry.clips.length; i += 1) {
        mockCtx.currentTime += 0.3;
        audio.playFootstep(entry.surface, false);
        expect(playGroupSpy).toHaveBeenLastCalledWith(
          entry.group,
          expect.objectContaining({
            rateJitter: 0.04,
            cooldownSec: entry.cooldownSec,
            sendToReverb: 0,
          }),
        );
        const lastClipCall = playClipSpy.mock.calls.at(-1);
        expect(lastClipCall).toBeDefined();
        expect(entry.clips).toContain(lastClipCall?.[0]);
        expect(lastClipCall?.[1]).toEqual(
          expect.objectContaining({
            rateJitter: 0.04,
            cooldownSec: entry.cooldownSec,
            sendToReverb: 0,
          }),
        );
        if (typeof lastClipCall?.[0] === "string") {
          playedClips.push(lastClipCall[0]);
        }
      }
      expect(new Set(playedClips)).toEqual(new Set(entry.clips));
    }

    // 3. All 4 on-foot gaits via handleEvent() forwarding gait + gainScale
    const gaitExpectations = [
      { surface: "dirt" as const, gait: "crouch" as const, gain: 0.52, rate: 0.92 },
      { surface: "rock" as const, gait: "walk" as const, gain: 0.78, rate: 1.0 },
      { surface: "wood" as const, gait: "sprint" as const, gain: 1.0, rate: 1.07 },
      { surface: "swim" as const, gait: "swim" as const, gain: 0.72, rate: 0.96 },
    ];
    for (const entry of gaitExpectations) {
      playGroupSpy.mockClear();
      mockCtx.currentTime += 0.3;
      audio.handleEvent(
        { type: "footstep", surface: entry.surface, mounted: false, gait: entry.gait },
        undefined,
        0.5,
      );
      const opts = playGroupSpy.mock.calls[0]?.[1] as {
        gain: number;
        rate: number;
        rateJitter: number;
        sendToReverb: number;
      };
      expect(opts.gain).toBeCloseTo(entry.gain * 0.5, 4);
      expect(opts.rate).toBeCloseTo(entry.rate, 4);
      expect(opts.rateJitter).toBe(0.04);
      expect(opts.sendToReverb).toBe(0);
    }

    // 4. Mounted dry-ground light vs heavy stomps, walk vs sprint
    playClipSpy.mockClear();
    mockCtx.currentTime += 0.3;
    audio.handleEvent({
      type: "footstep",
      surface: "dirt",
      mounted: true,
      gait: "walk",
      mountWeight: "light",
    });
    expect(playClipSpy).toHaveBeenCalledWith(
      "dino-stomp-light",
      expect.objectContaining({
        gain: 0.82,
        rate: 1.0,
        rateJitter: 0.04,
        cooldownSec: 0.14,
        sendToReverb: 0,
      }),
    );

    playClipSpy.mockClear();
    mockCtx.currentTime += 0.3;
    audio.handleEvent({
      type: "footstep",
      surface: "rock",
      mounted: true,
      gait: "sprint",
      mountWeight: "heavy",
    });
    expect(playClipSpy).toHaveBeenCalledWith(
      "dino-stomp-heavy",
      expect.objectContaining({
        gain: 1.0,
        rate: 1.06,
        rateJitter: 0.04,
        cooldownSec: 0.14,
        sendToReverb: 0,
      }),
    );

    // 5. Mounted water wading plays BOTH step-water splash AND low stomp thud (light & heavy)
    playClipSpy.mockClear();
    playGroupSpy.mockClear();
    mockCtx.currentTime += 0.3;
    audio.handleEvent(
      {
        type: "footstep",
        surface: "water",
        mounted: true,
        gait: "walk",
        mountWeight: "heavy",
      },
      undefined,
      0.8,
    );
    expect(playGroupSpy).toHaveBeenCalledWith(
      "step-water",
      expect.objectContaining({
        rate: 0.84,
        rateJitter: 0.04,
        cooldownSec: 0.14,
        sendToReverb: 0,
      }),
    );
    const heavySplashOpts = playGroupSpy.mock.calls[0]?.[1] as { gain: number };
    expect(heavySplashOpts.gain).toBeCloseTo(0.95 * 0.8, 4);
    const heavyThudCall = playClipSpy.mock.calls.find((c) => c[0] === "dino-stomp-heavy");
    expect(heavyThudCall).toBeDefined();
    const heavyThudOpts = heavyThudCall?.[1] as { gain: number; rate: number };
    expect(heavyThudOpts.gain).toBeCloseTo(0.38 * 0.8, 4);
    expect(heavyThudOpts.rate).toBeCloseTo(0.94, 4);

    playClipSpy.mockClear();
    playGroupSpy.mockClear();
    mockCtx.currentTime += 0.3;
    audio.playFootstep("water", true, 1, "sprint", "light");
    expect(playGroupSpy).toHaveBeenCalledWith(
      "step-water",
      expect.objectContaining({ gain: 0.95, rate: 0.96, sendToReverb: 0 }),
    );
    expect(playClipSpy).toHaveBeenCalledWith(
      "dino-stomp-light",
      expect.objectContaining({ gain: 0.38, rate: 1.0, sendToReverb: 0 }),
    );

    // 6. Mounted swim routes to step-swim (not dino-stomp)
    playClipSpy.mockClear();
    playGroupSpy.mockClear();
    mockCtx.currentTime += 0.3;
    audio.handleEvent({
      type: "footstep",
      surface: "swim",
      mounted: true,
      gait: "swim",
      mountWeight: "heavy",
    });
    expect(playGroupSpy).toHaveBeenCalledWith(
      "step-swim",
      expect.objectContaining({
        gain: 0.9,
        rate: 0.85,
        rateJitter: 0.04,
        cooldownSec: 0.22,
        sendToReverb: 0,
      }),
    );
    expect(playClipSpy).not.toHaveBeenCalledWith("dino-stomp-heavy", expect.anything());
    expect(playClipSpy).not.toHaveBeenCalledWith("dino-stomp-light", expect.anything());

    // 7. dino-unclaimed plays ui-back cleanly via both handleEvent and direct helper
    playClipSpy.mockClear();
    mockCtx.currentTime += 0.3;
    audio.handleEvent({ type: "dino-unclaimed", species: "trike" });
    expect(playClipSpy).toHaveBeenCalledWith(
      "ui-back",
      expect.objectContaining({ rate: 0.92, gain: 0.9, sendToReverb: 0, cooldownSec: 0.08 }),
    );

    playClipSpy.mockClear();
    mockCtx.currentTime += 0.3;
    audio.playDinoUnclaimed();
    expect(playClipSpy).toHaveBeenCalledWith(
      "ui-back",
      expect.objectContaining({ sendToReverb: 0 }),
    );

    audio.dispose();

    // 8. Procedural fallback coverage for all footstep branches + playDinoUnclaimed + suspended gating
    const fbCtx = createMockAudioContext("running");
    const fbAudio = new PrimalAudioEngine(() => fbCtx as unknown as AudioContext, {
      loader: () => Promise.resolve(null),
    });
    fbAudio.unlock();

    const oscBefore = fbCtx.oscillators.length;
    const srcBefore = fbCtx.bufferSources.length;
    fbAudio.playFootstep("sand", false, 1, "walk");
    fbAudio.playFootstep("dirt", false, 1, "sprint");
    fbAudio.playFootstep("rock", false, 1, "walk");
    fbAudio.playFootstep("wood", false, 1, "crouch");
    fbAudio.playFootstep("water", false, 1, "walk");
    fbAudio.playFootstep("swim", false, 1, "swim");
    fbAudio.playFootstep("swim", true, 1, "swim", "heavy");
    fbAudio.playFootstep("water", true, 1, "walk", "heavy");
    fbAudio.playFootstep("water", true, 1, "walk", "light");
    fbAudio.playFootstep("dirt", true, 1, "walk", "heavy");
    fbAudio.playFootstep("dirt", true, 1, "sprint", "light");
    fbAudio.playDinoUnclaimed();

    // 9 noise bursts (6 on-foot + mounted swim + 2 mounted water) & 6 tones (2 mounted water + 2 mounted dry + 2 unclaim)
    expect(fbCtx.bufferSources.length).toBe(srcBefore + 9);
    expect(fbCtx.oscillators.length).toBe(oscBefore + 6);
    for (const osc of fbCtx.oscillators.slice(oscBefore)) {
      expect(osc.onended).toBeTypeOf("function");
    }

    // Suspended context (pending resume) strictly blocks footstep and dino-unclaimed playback
    fbCtx.state = "suspended";
    fbCtx.resume = vi.fn(() => new Promise<void>(() => {}));
    const oscSuspended = fbCtx.oscillators.length;
    const srcSuspended = fbCtx.bufferSources.length;
    fbAudio.playFootstep("rock", false, 1, "walk");
    fbAudio.playDinoUnclaimed();
    expect(fbCtx.oscillators.length).toBe(oscSuspended);
    expect(fbCtx.bufferSources.length).toBe(srcSuspended);

    fbAudio.dispose();
    expect(fbCtx.close).not.toHaveBeenCalled();
  });

  interface BankSpies {
    readonly playClip: ReturnType<typeof vi.spyOn>;
    readonly syncLoop: ReturnType<typeof vi.spyOn>;
    readonly setMusicTrack: ReturnType<typeof vi.spyOn>;
    readonly setBusVolumes: ReturnType<typeof vi.spyOn>;
    readonly setMasterLowpassHz: ReturnType<typeof vi.spyOn>;
  }

  interface BankLike {
    playClip: (...args: unknown[]) => boolean;
    syncLoop: (...args: unknown[]) => boolean;
    setMusicTrack: (...args: unknown[]) => boolean;
    setBusVolumes: (...args: unknown[]) => void;
    setMasterLowpassHz: (...args: unknown[]) => void;
  }

  async function createLoadedAudio(
    missingClipIds: readonly string[] = [],
  ): Promise<{ audio: PrimalAudioEngine; ctx: MockAudioContext; bank: BankSpies }> {
    const missingUrls = new Set(
      AUDIO_ASSET_LIST.filter((asset) => missingClipIds.includes(asset.id)).map(
        (asset) => asset.url,
      ),
    );
    const ctx = createMockAudioContext("running");
    const audio = new PrimalAudioEngine(() => ctx as unknown as AudioContext, {
      loader: (url) => Promise.resolve(missingUrls.has(url) ? null : createFakeAudioBuffer(0.6)),
    });
    audio.unlock();
    await flushMicrotasks(120);
    const soundBank = (audio as unknown as { soundBank: BankLike }).soundBank;
    return {
      audio,
      ctx,
      bank: {
        playClip: vi.spyOn(soundBank, "playClip"),
        syncLoop: vi.spyOn(soundBank, "syncLoop"),
        setMusicTrack: vi.spyOn(soundBank, "setMusicTrack"),
        setBusVolumes: vi.spyOn(soundBank, "setBusVolumes"),
        setMasterLowpassHz: vi.spyOn(soundBank, "setMasterLowpassHz"),
      },
    };
  }

  const CALM_ENV = {
    beachWeight: 0,
    jungleWeight: 0,
    highlandWeight: 0,
    isNight: false,
    campfireDistance: Number.POSITIVE_INFINITY,
    obeliskDistance: 100,
    active: true,
    weather: "clear" as const,
    underwater: false,
    torchHeld: false,
    hpRatio: 1,
    dt: 0.016,
  };

  /** Planned master-output loudness of the loops that the last environment sync left running. */
  function readLoopOutput(bank: BankSpies): Map<string, number> {
    const levels = new Map<string, number>();
    for (const call of bank.syncLoop.mock.calls) {
      const id = String(call[0]);
      const opts = call[1] as { active: boolean; gain: number };
      const asset = AUDIO_ASSET_LIST.find((entry) => entry.id === id);
      const plan = AMBIENCE_LOOP_LOUDNESS[id as keyof typeof AMBIENCE_LOOP_LOUDNESS];
      if (!opts.active || !asset) {
        levels.delete(id);
        continue;
      }
      // master bus 0.85, compressor make-up 1.5 dB
      levels.set(id, plan.clipLufs + 20 * Math.log10(opts.gain * asset.gain * 0.85) + 1.5);
    }
    return levels;
  }

  function sumLufs(levels: Iterable<number>): number {
    let power = 0;
    for (const level of levels) power += Math.pow(10, level / 10);
    return 10 * Math.log10(power);
  }

  it("plans its gains from the loudness the ambience loops are really mastered to", () => {
    for (const [id, plan] of Object.entries(AMBIENCE_LOOP_LOUDNESS)) {
      const wav = readFileSync(
        new URL(`../../../assets-src/primal-survival/raw/${id}.wav`, import.meta.url),
      );
      const measured = measureWavLufs(wav);
      expect(Math.abs(measured - plan.clipLufs), `${id} is ${measured.toFixed(2)}`).toBeLessThan(1);
    }
  });

  it("keeps each biome bed and every stacked combination between -32 and -26 LUFS at the output", async () => {
    const scenarios = {
      beach: { beachWeight: 1 },
      jungle: { jungleWeight: 1 },
      jungleNight: { jungleWeight: 1, isNight: true },
      highlands: { highlandWeight: 1 },
      beachJungleBlend: { beachWeight: 0.5, jungleWeight: 0.5 },
      highlandBlend: { jungleWeight: 0.5, highlandWeight: 0.5 },
      rain: { jungleWeight: 1, weather: "rain" as const },
      nightCamp: { jungleWeight: 1, isNight: true, campfireDistance: 1.5, torchHeld: true },
      underwater: { beachWeight: 1, underwater: true },
      everything: {
        beachWeight: 0.5,
        jungleWeight: 0.5,
        weather: "rain" as const,
        campfireDistance: 0,
        obeliskDistance: 0,
        torchHeld: true,
      },
    };
    for (const [name, overrides] of Object.entries(scenarios)) {
      const { audio, bank } = await createLoadedAudio();
      audio.syncEnvironmentLoops({ ...CALM_ENV, ...overrides });
      const total = sumLufs(readLoopOutput(bank).values());
      expect([name, total >= -32 && total <= -26]).toEqual([name, true]);
      audio.dispose();
    }
  });

  it("fades the highland wind in north of the jungle and never throws while clips are missing", async () => {
    const { audio, bank } = await createLoadedAudio();
    audio.syncEnvironmentLoops({ ...CALM_ENV, jungleWeight: 0.3, highlandWeight: 0.7 });
    const levels = readLoopOutput(bank);
    expect(levels.has("amb-highland-wind")).toBe(true);
    expect(levels.has("amb-jungle-day")).toBe(true);
    audio.dispose();

    const partial = await createLoadedAudio([
      "amb-highland-wind",
      "dino-megalodon",
      "dino-anky",
      "structure-demolish",
      "player-land",
    ]);
    partial.audio.syncEnvironmentLoops({ ...CALM_ENV, highlandWeight: 1 });
    const played = (): unknown[] => partial.bank.playClip.mock.calls.map((call) => call[0]);
    partial.audio.handleEvent({ type: "dino-roar", species: "megalodon", intense: true });
    partial.ctx.currentTime += 5;
    partial.audio.handleEvent({ type: "dino-roar", species: "anky", intense: true });
    partial.audio.handleEvent({ type: "structure-demolish", kind: "wall" });
    partial.audio.handleEvent({ type: "player-land", hard: true });
    expect(played()).toEqual(["water-submerge", "dino-stego", "build-snap", "dino-stomp-light"]);
    partial.audio.dispose();
  });

  it("plays creature calls with position and thins out a herd per cue, per species and globally", async () => {
    const { audio, ctx, bank } = await createLoadedAudio();
    audio.handleEvent({ type: "dino-vocal", species: "raptor", cue: "aggro" }, -0.6, 0.5);
    expect(bank.playClip).toHaveBeenLastCalledWith(
      "dino-raptor",
      expect.objectContaining({ pan: -0.6, gain: 0.98 * 0.5, maxConcurrent: 2 }),
    );

    // A herd of 11 species all calling every frame for 10 s
    bank.playClip.mockClear();
    ctx.currentTime += 20;
    const herd = ALL_ELEVEN_SPECIES.flatMap((species): SimEvent[] => [
      { type: "dino-vocal", species, cue: "attack" },
      { type: "dino-vocal", species, cue: "hurt" },
      { type: "dino-vocal", species, cue: "idle" },
      { type: "dino-vocal", species, cue: "aggro" },
    ]);
    for (let frame = 0; frame < 600; frame += 1) {
      ctx.currentTime += 1 / 60;
      audio.handleEvents(herd);
    }
    const perSecond = bank.playClip.mock.calls.length / 10;
    expect(perSecond).toBeGreaterThan(1);
    expect(perSecond).toBeLessThanOrEqual(5);

    // Out of earshot: silent, and it must not use up the cue for a creature that can be heard
    bank.playClip.mockClear();
    ctx.currentTime += 20;
    audio.handleEvent({ type: "dino-vocal", species: "trike", cue: "idle" }, 0, 0);
    audio.handleEvent({ type: "dino-vocal", species: "dodo", cue: "idle" }, 0.2, 0.8);
    expect(bank.playClip.mock.calls.map((call) => call[0])).toEqual(["dino-dodo"]);

    // A roar already announces the attack, so the matching aggro call is held back
    bank.playClip.mockClear();
    ctx.currentTime += 20;
    audio.handleEvent({ type: "dino-roar", species: "trex", intense: true }, 0.1, 1);
    audio.handleEvent({ type: "dino-vocal", species: "trex", cue: "aggro" }, 0.1, 1);
    expect(bank.playClip).toHaveBeenCalledTimes(1);
    audio.dispose();
  });

  it("limits wild footfalls and never lets them mute the player's own mount", async () => {
    const { audio, ctx, bank } = await createLoadedAudio();
    ctx.currentTime += 5;
    for (let frame = 0; frame < 60; frame += 1) {
      ctx.currentTime += 1 / 60;
      audio.handleEvent({ type: "dino-footstep", species: "trex", weight: "heavy" }, 0.4, 0.5);
      audio.handleEvent({ type: "dino-footstep", species: "trike", weight: "heavy" }, -0.4, 0.5);
    }
    expect(bank.playClip.mock.calls.length).toBeGreaterThan(3);
    expect(bank.playClip.mock.calls.length).toBeLessThanOrEqual(7);
    expect(bank.playClip).toHaveBeenLastCalledWith(
      "dino-stomp-heavy",
      expect.objectContaining({ pan: 0.4, gain: 0.6 * 0.5, maxConcurrent: 3 }),
    );

    ctx.currentTime += 1;
    audio.handleEvent({ type: "dino-footstep", species: "trex", weight: "heavy" }, 0.4, 0.5);
    ctx.currentTime += 0.05;
    const sourcesBefore = ctx.bufferSources.length;
    audio.handleEvent({ type: "footstep", surface: "dirt", mounted: true, mountWeight: "heavy" });
    expect(ctx.bufferSources.length).toBe(sourcesBefore + 1);
    audio.dispose();
  });

  it("plays the mount's own attack once per bite and a whoosh when it misses", async () => {
    const { audio, ctx, bank } = await createLoadedAudio();
    audio.handleEvent({ type: "mount-attack", species: "trex", hit: true });
    expect(bank.playClip.mock.calls.map((call) => call[0])).toEqual(["dino-trex-roar"]);
    ctx.currentTime += 0.2;
    audio.handleEvent({ type: "mount-attack", species: "trex", hit: true });
    expect(bank.playClip).toHaveBeenCalledTimes(1);
    ctx.currentTime += 1;
    bank.playClip.mockClear();
    audio.handleEvent({ type: "mount-attack", species: "raptor", hit: false });
    expect(bank.playClip.mock.calls.map((call) => call[0])).toEqual(["melee-swing", "dino-raptor"]);
    audio.dispose();
  });

  it("reserves club-bonk for club and fist hits; arrows and stones land as body hits", async () => {
    const { audio, ctx, bank } = await createLoadedAudio();
    const torporHit: SimEvent = { type: "dino-hit", species: "raptor", torporHit: true };
    audio.handleEvents([{ type: "projectile-fire", kind: "tranq-arrow" }]);
    ctx.currentTime += 0.5;
    bank.playClip.mockClear();
    audio.handleEvents([torporHit]);
    expect(bank.playClip.mock.calls.map((call) => call[0])).toEqual(["hit-flesh"]);

    ctx.currentTime += 1;
    bank.playClip.mockClear();
    audio.handleEvents([{ type: "weapon-swing", tool: "wooden-club" }, torporHit]);
    expect(bank.playClip.mock.calls.map((call) => call[0])).toEqual(["club-bonk"]);

    ctx.currentTime += 1;
    bank.playClip.mockClear();
    audio.handleEvents([torporHit]);
    expect(bank.playClip.mock.calls.map((call) => call[0])).toEqual(["hit-flesh"]);
    audio.dispose();
  });

  it("holds combat music through range-edge flicker and fades it once the fight is really over", async () => {
    const { audio, ctx, bank } = await createLoadedAudio();
    audio.setMusicState(true, "day", true, false);
    expect(audio.getMusicMode()).toBe("combat");
    bank.setMusicTrack.mockClear();
    for (let i = 0; i < 12; i += 1) {
      ctx.currentTime += 1;
      audio.setMusicState(true, "day", i % 2 === 0, false);
      expect(audio.getMusicMode()).toBe("combat");
    }
    expect(bank.setMusicTrack.mock.calls.every((call) => call[0] === "music-combat")).toBe(true);

    ctx.currentTime += 9;
    bank.setMusicTrack.mockClear();
    audio.setMusicState(true, "day", false, false);
    expect(audio.getMusicMode()).toBe("off");
    expect(bank.setMusicTrack).toHaveBeenCalledWith(null, 3.5);

    // Leaving the run drops the hold at once
    audio.setMusicState(true, "day", true, false);
    audio.setMusicState(false, "day", false, false);
    audio.setMusicState(true, "day", false, false);
    expect(audio.getMusicMode()).toBe("off");
    audio.dispose();
  });

  it("holds the music bus down for the whole length of a stinger", async () => {
    const { audio, ctx, bank } = await createLoadedAudio();
    const durationSec =
      AUDIO_ASSET_LIST.find((asset) => asset.id === "stinger-level-up")?.durationSec ?? 0;
    audio.handleEvent({ type: "level-up", level: 3 });
    const lastMusicGain = (): number =>
      (bank.setBusVolumes.mock.calls.at(-1)?.[0] as { music: number }).music;
    expect(lastMusicGain()).toBeCloseTo(0.36 * 0.6, 4);
    bank.setBusVolumes.mockClear();
    ctx.currentTime += Math.max(0, durationSec - 1);
    audio.syncEnvironmentLoops(CALM_ENV);
    expect(bank.setBusVolumes).not.toHaveBeenCalled();
    ctx.currentTime += 1.1;
    audio.syncEnvironmentLoops(CALM_ENV);
    expect(lastMusicGain()).toBeCloseTo(0.36, 4);
    audio.dispose();
  });

  it("drops the underwater low-pass on pause and death screens without a false splash on return", async () => {
    const { audio, ctx, bank } = await createLoadedAudio();
    const diving = { ...CALM_ENV, beachWeight: 1, underwater: true };
    audio.syncEnvironmentLoops(diving);
    expect(bank.setMasterLowpassHz).toHaveBeenLastCalledWith(550, 0.25);
    ctx.currentTime += 2;
    audio.syncEnvironmentLoops({ ...diving, active: false });
    expect(bank.setMasterLowpassHz).toHaveBeenLastCalledWith(20000, 0.25);
    ctx.currentTime += 2;
    bank.playClip.mockClear();
    audio.syncEnvironmentLoops(diving);
    expect(bank.setMasterLowpassHz).toHaveBeenLastCalledWith(550, 0.25);
    expect(bank.playClip).not.toHaveBeenCalled();
    audio.dispose();
  });

  it("preloads on an existing suspended context without resuming it, and never creates one", async () => {
    const ctx = createMockAudioContext("suspended");
    const audio = new PrimalAudioEngine(() => ctx as unknown as AudioContext, {
      loader: () => Promise.resolve(createFakeAudioBuffer(0.4)),
    });
    audio.preload();
    audio.preload();
    await flushMicrotasks(120);
    expect(audio.getLoadedClipCount()).toBe(CLIP_COUNT);
    expect(ctx.resume).not.toHaveBeenCalled();
    expect(ctx.bufferSources).toHaveLength(0);

    // The very first sound after the gesture is already decoded
    audio.unlock();
    await flushMicrotasks(6);
    audio.playUiConfirm();
    expect(ctx.bufferSources).toHaveLength(1);
    expect(ctx.oscillators).toHaveLength(0);
    audio.dispose();

    const loader = vi.fn(() => Promise.resolve(null));
    const withoutContext = new PrimalAudioEngine(() => null, { loader });
    withoutContext.preload();
    expect(loader).not.toHaveBeenCalled();
    withoutContext.dispose();
  });
});
