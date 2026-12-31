import { afterEach, describe, expect, it, vi } from "vitest";
import { SoundBank } from "../../shared/soundAssets.ts";
import {
  computeDistanceMix,
  computeStereoPan,
  computeVehicleTransmission,
  HUB_BOOT_AUDIO_IDS,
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
  const shapers: Array<{
    curve: Float32Array | null;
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
    createWaveShaper: () => {
      const node = {
        curve: null as Float32Array | null,
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      shapers.push(node);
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
    shapers,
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
  for (let i = 0; i < 600; i += 1) {
    await Promise.resolve();
  }
}

function clipOf(src: MockBufferSource | undefined): string {
  const url = (src?.buffer as MockAudioBuffer | null | undefined)?.__url ?? "";
  return /([a-z0-9-]+)\.mp3/.exec(url)?.[1] ?? "";
}

/** A running, fully loaded audio system plus a helper that returns the clips one batch started. */
async function createLoadedAudio() {
  const fake = createFakeAudioContext("running");
  const clock = fake.ctx as unknown as { currentTime: number };
  const audio = new SludgeSquadAudio(() => fake.ctx, { loader: createImmediateMockLoader() });
  audio.unlock();
  await flushMicrotasks();
  const play = (...events: SimEvent[]): string[] => {
    const before = fake.bufferSources.length;
    audio.handleEvents(events);
    return fake.bufferSources.slice(before).map(clipOf);
  };
  /** Ends every running one-shot and moves past all cooldowns. */
  const settle = (): void => {
    for (const src of fake.bufferSources) {
      if (!src.loop) {
        src.onended?.({} as Event);
      }
    }
    clock.currentTime += 12;
  };
  return { fake, clock, audio, play, settle };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("SludgeSquadAudio", () => {
  it("ends in a ceiling limiter, never closes a shared context and releases its nodes on dispose", async () => {
    const { fake, audio } = await createLoadedAudio();

    const limiter = fake.compressors[0];
    expect(fake.compressors).toHaveLength(1);
    expect(limiter?.attack.value).toBe(0);
    expect(limiter?.ratio.value).toBe(20);
    const curve = fake.shapers[0]?.curve;
    expect(Math.max(...(curve ?? [9]))).toBeLessThan(10 ** (-1.4 / 20));
    // The soft clipper is the last node, so nothing can be added after the ceiling.
    expect(fake.shapers[0]?.connect).toHaveBeenCalledWith(fake.ctx.destination);
    for (const gain of fake.gains) {
      expect(gain.connect).not.toHaveBeenCalledWith(fake.ctx.destination);
    }

    audio.dispose();
    audio.dispose();
    expect(fake.close).not.toHaveBeenCalled();
    expect(fake.gains[0]?.disconnect).toHaveBeenCalledTimes(1);
    expect(fake.shapers[0]?.disconnect).toHaveBeenCalledTimes(1);
  });

  it("resumes each adaptive track where it left off instead of restarting it", async () => {
    vi.useFakeTimers();
    const { fake, clock, audio } = await createLoadedAudio();
    const started = (): MockBufferSource | undefined =>
      fake.bufferSources.filter((src) => clipOf(src).startsWith("music-")).at(-1);

    audio.setMusicIntensity("explore");
    expect(clipOf(started())).toBe("music-explore");
    clock.currentTime += 0.4;
    audio.setMusicIntensity("horde");
    expect(clipOf(started())).toBe("music-horde");
    vi.advanceTimersByTime(5000);
    clock.currentTime += 5;
    audio.setMusicIntensity("explore");
    expect(clipOf(started())).toBe("music-explore");
    expect(started()?.start.mock.calls[0]?.[1]).toBeCloseTo(0.4, 5);

    const beforeSilent = fake.bufferSources.length;
    audio.setMusicIntensity("silent");
    expect(fake.bufferSources).toHaveLength(beforeSilent);
    audio.dispose();
  });

  it("plays the right recording for every event", async () => {
    const { audio, play, settle } = await createLoadedAudio();
    const cases: readonly (readonly [SimEvent, readonly RegExp[]])[] = [
      [{ type: "weapon-fire", weapon: "assault-rifle" }, [/^ar-shot-\d$/]],
      [{ type: "weapon-fire", weapon: "keris-smg" }, [/^smg-shot-\d$/]],
      [{ type: "weapon-fire", weapon: "holo-shotgun" }, [/^shotgun-shot-\d$/]],
      [{ type: "weapon-fire", weapon: "casull-revolver" }, [/^revolver-shot-\d$/]],
      [{ type: "weapon-fire", weapon: "mk110-sniper" }, [/^sniper-shot-\d$/]],
      [{ type: "weapon-fire", weapon: "thumper-gl" }, [/^gl-thump-\d$/]],
      [{ type: "weapon-cycle", weapon: "holo-shotgun" }, [/^shotgun-pump-\d$/]],
      [{ type: "weapon-cycle", weapon: "mk110-sniper" }, [/^sniper-bolt-\d$/]],
      [{ type: "turret-fire", x: 4, z: 0 }, [/^turret-hmg-shot-\d$/]],
      [{ type: "drone-fire" }, [/^drone-shot-\d$/]],
      [{ type: "squad-fire", x: 4, z: 0, classId: "strike" }, [/^squad-rifle-\d$/]],
      [{ type: "squad-fire", x: 4, z: 0, classId: "medic" }, [/^squad-smg-\d$/]],
      [{ type: "squad-fire", x: 4, z: 0, classId: "defender" }, [/^squad-shotgun-\d$/]],
      [{ type: "reload-shell" }, [/^reload-shell-insert-\d$/]],
      [{ type: "reload-stage", weapon: "assault-rifle", stage: "mag-out" }, [/^reload-mag-out$/]],
      [{ type: "reload-stage", weapon: "keris-smg", stage: "mag-in" }, [/^smg-mag-in$/]],
      [{ type: "reload-stage", weapon: "mk110-sniper", stage: "bolt-rack" }, [/^sniper-bolt-\d$/]],
      [{ type: "reload-stage", weapon: "casull-revolver", stage: "mag-out" }, [/^revolver-open$/]],
      [{ type: "reload-stage", weapon: "casull-revolver", stage: "mag-in" }, [/^revolver-load$/]],
      [{ type: "reload-stage", weapon: "thumper-gl", stage: "bolt-rack" }, [/^thumper-close$/]],
      [{ type: "reload-stage", weapon: "holo-shotgun", stage: "pump-rack" }, [/^shotgun-pump-\d$/]],
      [
        { type: "reload-stage", weapon: "flamethrower", stage: "tank-hiss" },
        [/^reload-tank-hiss$/],
      ],
      [{ type: "dry-fire" }, [/^weapon-dry-fire$/]],
      [{ type: "weapon-swap", weapon: "holo-shotgun" }, [/^weapon-swap$/]],
      [{ type: "footstep", surface: "concrete" }, [/^footstep-concrete-\d$/]],
      [{ type: "footstep", surface: "dirt" }, [/^footstep-dirt-\d$/]],
      [{ type: "footstep", surface: "wood" }, [/^footstep-wood-\d$/]],
      [{ type: "footstep", surface: "metal" }, [/^footstep-metal-\d$/]],
      [{ type: "footstep", surface: "mud" }, [/^footstep-mud-\d$/]],
      [{ type: "player-jump" }, [/^player-jump$/]],
      [
        { type: "player-land", impact: 0.5, surface: "grass" },
        [/^player-land-\d$/, /^footstep-grass-\d$/],
      ],
      [{ type: "player-dodge" }, [/^player-dodge$/]],
      [{ type: "grenade-throw", kind: "frag" }, [/^grenade-throw$/]],
      [{ type: "grenade-bounce", x: 2, z: 0 }, [/^grenade-pin-bounce$/]],
      [{ type: "enemy-hit", crit: false }, [/^hit-body-\d$/]],
      [{ type: "enemy-hit", crit: true }, [/^hit-crit-\d$/]],
      [{ type: "enemy-killed", kind: "roamer", roadkill: false }, [/^zombie-death-\d$/]],
      [{ type: "enemy-killed", kind: "roamer", roadkill: true }, [/^roadkill-crunch$/]],
      [{ type: "explosion", x: 3, y: 1, z: 0, kind: "grenade" }, [/^grenade-explosion-\d$/]],
      [{ type: "explosion", x: 3, y: 1, z: 0, kind: "fireball" }, [/^grenade-explosion-\d$/]],
      [{ type: "explosion", x: 3, y: 1, z: 0, kind: "barrel" }, [/^explosion-heavy-\d$/]],
      [{ type: "explosion", x: 3, y: 1, z: 0, kind: "gate" }, [/^explosion-heavy-\d$/]],
      [
        { type: "gallagher-shockwave", x: 3, z: 0 },
        [/^explosion-heavy-\d$/, /^stinger-horror-alert$/],
      ],
      [{ type: "molotov-shatter", x: 3, z: 0 }, [/^molotov-shatter$/]],
      [{ type: "emp-blast" }, [/^emp-blast$/]],
      [{ type: "shock-zap", x: 3, z: 0 }, [/^shock-coil-zap$/]],
      [{ type: "zombie-vocal", kind: "roamer", x: 3, z: 0 }, [/^zombie-growl-\d$/]],
      [{ type: "zombie-vocal", kind: "sprinter", x: 3, z: 0 }, [/^sprinter-shriek-\d$/]],
      [{ type: "zombie-vocal", kind: "spitter", x: 3, z: 0 }, [/^spitter-gurgle$/]],
      [{ type: "zombie-vocal", kind: "goon", x: 3, z: 0 }, [/^goon-roar$/]],
      [{ type: "zombie-vocal", kind: "slob-boss", x: 3, z: 0 }, [/^boss-roar$/]],
      [{ type: "nuker-tell", x: 3, z: 0 }, [/^nuker-fuse-shriek$/]],
      [{ type: "skunk-tank-pop", x: 3, z: 0 }, [/^grenade-explosion-\d$/, /^skunk-hiss$/]],
      [{ type: "snare-vine-snap", x: 3, z: 0 }, [/^snare-vine-snap$/]],
      [{ type: "stalker-screech", x: 3, z: 0 }, [/^stalker-screech$/]],
      [{ type: "horde-roar", x: 3, z: 0 }, [/^horde-swarm-roar-\d$/]],
      [{ type: "sludge-emerge", x: 3, z: 0 }, [/^sludge-emerge$/]],
      [{ type: "boss-attack", kind: "slam-impact", x: 3, z: 0 }, [/^boss-slam$/]],
      [{ type: "boss-attack", kind: "artillery-launch", x: 3, z: 0 }, [/^artillery-launch$/]],
      [{ type: "boss-spawned" }, [/^boss-roar$/, /^thunder-clap-\d$/]],
      [{ type: "vehicle-toggle", entered: true }, [/^vehicle-ignition$/]],
      [{ type: "vehicle-toggle", entered: false }, [/^vehicle-shutoff$/]],
      [{ type: "vehicle-horn" }, [/^vehicle-horn$/]],
      [{ type: "vehicle-hull-hit", x: 2, z: 0 }, [/^vehicle-hull-hit$/]],
      [{ type: "vehicle-refuel" }, [/^reload-tank-hiss$/]],
      [{ type: "mud-splash", x: 2, z: 0 }, [/^mud-splash$/]],
      [{ type: "winch-tick", pullingGate: true }, [/^winch-ratchet$/]],
      [{ type: "winch-cable-snap" }, [/^winch-cable-snap$/]],
      [{ type: "ambulance-heal-pulse", x: 2, z: 0 }, [/^ambulance-heal-pulse$/]],
      [{ type: "extraction-started" }, [/^extraction-chopper$/]],
      [
        { type: "mission-end", victory: true, rank: "S", score: 1 },
        [/^extraction-chopper$/, /^stinger-victory$/],
      ],
      [
        { type: "mission-end", victory: false, rank: "C", score: 1 },
        [/^thunder-clap-\d$/, /^stinger-defeat$/],
      ],
      [{ type: "skill-used", classId: "strike" }, [/^skill-fireball$/]],
      [{ type: "skill-used", classId: "defender" }, [/^skill-barricade$/]],
      [{ type: "fortification-built", kind: "mortar" }, [/^fortification-build$/]],
      [{ type: "pickup-crate" }, [/^pickup-crate$/]],
      [{ type: "hub-interact", station: "barracks" }, [/^ui-terminal-open$/]],
      [{ type: "player-hurt", amount: 5 }, [/^player-hurt$/]],
      [{ type: "player-downed" }, [/^stinger-horror-alert$/]],
      [{ type: "player-revived", selfRevive: false }, [/^player-revive$/]],
      [{ type: "medkit-used" }, [/^medkit-use$/]],
      [{ type: "squad-ping", kind: "move", x: 0, z: 0 }, [/^ping-chime$/]],
      [
        { type: "radio-transmission", speaker: "CO", urgent: true },
        [/^radio-squelch-in$/, /^radio-callout-alert$/],
      ],
      [{ type: "perimeter-alarm" }, [/^perimeter-alarm$/]],
      [{ type: "church-bell" }, [/^church-bell$/]],
    ];
    audio.setListenerPosition(0, 0, 0);
    audio.handleEvents([{ type: "footstep", surface: "dirt" }]);
    for (const [event, expected] of cases) {
      settle();
      const clips = play(event);
      expect(clips, JSON.stringify(event)).toHaveLength(expected.length);
      clips.forEach((clip, i) => {
        expect(clip, JSON.stringify(event)).toMatch(expected[i] ?? /$^/);
      });
      if (event.type === "footstep") {
        audio.handleEvents([{ type: "footstep", surface: "dirt" }]);
        settle();
        audio.handleEvents([{ type: "footstep", surface: "dirt" }]);
      }
    }
    audio.playUiMove();
    audio.playUiConfirm();
    audio.playUiBack();
    audio.dispose();
  });

  it("uses at least 6 takes per automatic gun and footstep surface and never repeats one back to back", async () => {
    const { audio, play, settle } = await createLoadedAudio();
    const sequences: readonly SimEvent[] = [
      { type: "weapon-fire", weapon: "assault-rifle" },
      { type: "weapon-fire", weapon: "keris-smg" },
      { type: "turret-fire" },
      { type: "footstep", surface: "mud" },
      { type: "footstep", surface: "grass" },
    ];
    for (const event of sequences) {
      const clips: string[] = [];
      for (let i = 0; i < 24; i += 1) {
        settle();
        clips.push(play(event)[0] ?? "");
      }
      expect(new Set(clips).size).toBeGreaterThanOrEqual(6);
      expect(clips.some((clip, i) => clip === clips[i - 1])).toBe(false);
      expect(clips.slice(0, 6)).not.toEqual(clips.slice(12, 18));
    }
    audio.dispose();
  });

  it("sustains HMG fire at 660 rpm without dropping a shot", async () => {
    const { clock, fake, audio } = await createLoadedAudio();
    const before = fake.bufferSources.length;
    const ends: { at: number; src: MockBufferSource }[] = [];
    for (let i = 0; i < 15; i += 1) {
      clock.currentTime += 60 / 660;
      for (const entry of ends) {
        if (entry.at <= clock.currentTime) {
          entry.src.onended?.({} as Event);
          entry.at = Number.POSITIVE_INFINITY;
        }
      }
      audio.handleEvents([{ type: "turret-fire" }]);
      const src = fake.bufferSources.at(-1);
      if (src) {
        ends.push({ at: clock.currentTime + 0.5, src });
      }
    }
    expect(fake.bufferSources).toHaveLength(before + 15);
    audio.dispose();
  });

  it("lands melee hits after the swing has started", async () => {
    const { fake, clock, audio, play } = await createLoadedAudio();
    const before = fake.bufferSources.length;
    const clips = play(
      { type: "enemy-hit", crit: false },
      { type: "melee-swing", hitCount: 1, meleeWeapon: "wonderboy-bat" },
    );
    const delayOf = (pattern: RegExp): number => {
      const index = clips.findIndex((clip) => pattern.test(clip));
      return (
        Number(fake.bufferSources[before + index]?.start.mock.calls[0]?.[0]) - clock.currentTime
      );
    };
    expect(delayOf(/^melee-swing/)).toBe(0);
    expect(delayOf(/^melee-hit/)).toBeGreaterThan(0.05);
    expect(delayOf(/^hit-body/)).toBeGreaterThan(0.05);
    audio.dispose();
  });

  it("makes distant sources quieter, duller and finally silent", () => {
    const near = computeDistanceMix(5, 6, 45);
    const mid = computeDistanceMix(20, 6, 45);
    const far = computeDistanceMix(40, 6, 45);
    expect(near.gain).toBe(1);
    expect(mid.gain).toBeLessThan(0.5);
    expect(far.gain).toBeLessThan(mid.gain / 2);
    expect(far.lowpassHz).toBeLessThan(mid.lowpassHz);
    expect(mid.lowpassHz).toBeLessThan(near.lowpassHz);
    expect(far.reverb).toBeGreaterThan(mid.reverb);
    expect(computeDistanceMix(45, 6, 45).gain).toBe(0);
    expect(computeDistanceMix(44.99, 6, 45).gain).toBeLessThan(0.001);
  });

  it("attenuates, filters and culls enemy, squad and nest sounds by position", async () => {
    const { fake, audio, play, settle } = await createLoadedAudio();
    audio.setListenerPosition(0, 0, 0);
    const levelAt = (event: SimEvent): number => {
      settle();
      const gains = fake.gains.length;
      play(event);
      return fake.gains[gains]?.gain.value ?? 0;
    };
    const death = (x: number): SimEvent => ({
      type: "enemy-killed",
      kind: "roamer",
      roadkill: false,
      x,
      z: 0,
    });
    const nearDeath = levelAt(death(3));
    const filtersBefore = fake.filters.length;
    const farDeath = levelAt(death(30));
    expect(fake.filters.length).toBe(filtersBefore + 1);
    expect(farDeath).toBeLessThan(nearDeath * 0.45);
    expect(levelAt(death(60))).toBe(0);
    expect(fake.panners.at(-1)?.pan.value).toBeCloseTo(0.85, 2);
    expect(levelAt({ type: "horde-roar", x: 0, z: 80 })).toBe(0);
    expect(levelAt({ type: "squad-fire", x: 40, z: 0, classId: "strike" })).toBeLessThan(0.4);
    // A squadmate at arm's length must stay clearly under the player's own weapon.
    expect(levelAt({ type: "squad-fire", x: 1, z: 0, classId: "strike" })).toBeLessThan(0.8);
    // Explosions are heard from much further away than growls.
    expect(levelAt({ type: "explosion", kind: "grenade", x: 60, y: 0, z: 0 })).toBeGreaterThan(0.1);
    audio.dispose();
  });

  it("does not let an inaudible far growl use up the vocal cooldown, and never delays lethal tells", async () => {
    const { clock, audio, play, settle } = await createLoadedAudio();
    audio.setListenerPosition(0, 0, 0);
    settle();
    expect(play({ type: "zombie-vocal", kind: "roamer", x: 0, z: 90 })).toEqual([]);
    expect(play({ type: "zombie-vocal", kind: "roamer", x: 0, z: 4 })).toHaveLength(1);
    clock.currentTime += 0.3;
    expect(play({ type: "zombie-vocal", kind: "sprinter", x: 0, z: 4 })).toEqual([]);
    expect(play({ type: "zombie-vocal", kind: "nuker", x: 0, z: 4 })).toEqual([
      "nuker-fuse-shriek",
    ]);
    audio.dispose();
  });

  it("keeps squad fire behind the player's gun: darker at any distance, and never the same few takes", async () => {
    const { fake, clock, audio, play, settle } = await createLoadedAudio();
    audio.setListenerPosition(0, 0, 0);
    for (const classId of ["strike", "operator", "defender"] as const) {
      settle();
      const heard = new Set<string>();
      for (let i = 0; i < 24; i += 1) {
        clock.currentTime += 2;
        settle();
        for (const id of play({ type: "squad-fire", x: 1, z: 0, classId })) heard.add(id);
      }
      expect(heard.size, classId).toBeGreaterThanOrEqual(6);
      expect(fake.filters.at(-1)?.frequency.value, classId).toBeLessThan(6000);
    }
    settle();
    const gains = fake.gains.length;
    play({ type: "squad-fire", x: 8, z: 0, classId: "defender" });
    expect(fake.gains[gains]?.gain.value).toBeLessThan(0.35);
    const filters = fake.filters.length;
    settle();
    play({ type: "weapon-fire", weapon: "holo-shotgun" });
    expect(fake.filters.length).toBe(filters);
    audio.dispose();
  });

  it("caps squad fire and drops repeated horde roars", async () => {
    const { clock, audio, play, settle } = await createLoadedAudio();
    audio.setListenerPosition(0, 0, 0);
    settle();
    let heard = 0;
    for (let i = 0; i < 12; i += 1) {
      clock.currentTime += 0.08;
      heard += play({ type: "squad-fire", x: 5, z: 0, classId: "strike" }).length;
    }
    expect(heard).toBe(2);

    expect(play({ type: "horde-roar", x: 5, z: 0 })).toHaveLength(1);
    settle();
    clock.currentTime -= 5;
    expect(play({ type: "horde-roar", x: 5, z: 0 })).toHaveLength(0);
    audio.dispose();
  });

  it("scales footsteps by gait and rings spent brass only on hard ground", async () => {
    const { fake, audio, play, settle } = await createLoadedAudio();
    const stepLevel = (gait: "walk" | "sprint" | "crouch"): number => {
      let sum = 0;
      for (let i = 0; i < 30; i += 1) {
        settle();
        const gains = fake.gains.length;
        play({ type: "footstep", surface: "dirt", gait });
        sum += fake.gains[gains]?.gain.value ?? 0;
      }
      return sum;
    };
    const walk = stepLevel("walk");
    expect(stepLevel("sprint")).toBeGreaterThan(walk * 1.1);
    expect(stepLevel("crouch")).toBeLessThan(walk * 0.8);

    settle();
    expect(play({ type: "weapon-fire", weapon: "assault-rifle" })).toHaveLength(1);
    play({ type: "footstep", surface: "concrete" });
    settle();
    expect(play({ type: "weapon-fire", weapon: "assault-rifle" })[1]).toMatch(/^casing-drop-\d$/);
    audio.dispose();
  });

  it("deduplicates stacked hits, kills and explosions in one tick", async () => {
    const { audio, play, settle } = await createLoadedAudio();
    settle();
    expect(
      play(
        { type: "enemy-hit", crit: false },
        { type: "enemy-hit", crit: false },
        { type: "enemy-hit", crit: true },
        { type: "enemy-hit", crit: true },
        { type: "enemy-killed", kind: "roamer", roadkill: false },
        { type: "enemy-killed", kind: "roamer", roadkill: false },
      ),
    ).toHaveLength(3);
    settle();
    const blast: SimEvent = { type: "explosion", x: 0, y: 0, z: 0, kind: "grenade" };
    expect(play(blast, blast, blast)).toHaveLength(2);
    audio.dispose();
  });

  it("raises the firing range ring with the headshot streak", async () => {
    const { fake, audio, play } = await createLoadedAudio();
    play({ type: "range-target-hit", headshot: true, streak: 1 });
    const first = fake.bufferSources.at(-1)?.playbackRate.value ?? 0;
    play({ type: "range-target-hit", headshot: true, streak: 6 });
    expect(fake.bufferSources.at(-1)?.playbackRate.value ?? 0).toBeGreaterThan(first);
    audio.dispose();
  });

  it("stays silent instead of beeping while clips are still loading, and reports when combat is ready", async () => {
    const fake = createFakeAudioContext("running");
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const decode = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, {
      loader: async (url) => {
        await gate;
        return decode(url);
      },
    });
    audio.unlock();
    audio.handleEvents([
      { type: "weapon-fire", weapon: "assault-rifle" },
      { type: "weapon-fire", weapon: "flamethrower" },
      { type: "explosion", x: 0, y: 0, z: 0, kind: "barrel" },
      { type: "mission-end", victory: true, rank: "A", score: 1 },
    ]);
    audio.playUiConfirm();
    expect(fake.oscillators).toHaveLength(0);
    expect(fake.bufferSources).toHaveLength(0);
    expect(audio.isCombatAudioReady()).toBe(false);
    expect(audio.isCombatAudioPending()).toBe(true);

    release();
    await flushMicrotasks();
    expect(audio.isCombatAudioReady()).toBe(true);
    expect(audio.isCombatAudioPending()).toBe(false);
    audio.dispose();
  });

  it("stops waiting for combat audio that cannot be had", async () => {
    const silent = new SludgeSquadAudio(() => null);
    silent.beginPreload();
    expect(silent.isCombatAudioPending()).toBe(false);

    const fake = createFakeAudioContext("running");
    const failing = new SludgeSquadAudio(() => fake.ctx, {
      loader: () => Promise.reject(new Error("offline")),
    });
    failing.beginPreload();
    expect(failing.isCombatAudioPending()).toBe(true);
    for (let i = 0; i < 40; i += 1) await flushMicrotasks();
    expect(failing.isCombatAudioReady()).toBe(false);
    expect(failing.isCombatAudioPending()).toBe(false);
    silent.dispose();
    failing.dispose();
  });

  it("decodes clips while the context is still suspended, guns and footsteps before scenery", async () => {
    const fake = createFakeAudioContext("suspended");
    const loader = createImmediateMockLoader();
    const audio = new SludgeSquadAudio(() => fake.ctx, { loader });
    audio.unlock();
    await flushMicrotasks();
    const order = loader.mock.calls.map(([url]) => /([a-z0-9-]+)\.mp3/.exec(url)?.[1] ?? "");
    expect(order.length).toBe(AUDIO_ASSET_LIST.length);
    expect(order.indexOf("ar-shot-1")).toBeLessThan(order.indexOf("vehicle-horn"));
    expect(order.indexOf("footstep-dirt-1")).toBeLessThan(order.indexOf("church-bell"));
    expect(new Set(PRIORITY_AUDIO_IDS).size).toBe(PRIORITY_AUDIO_IDS.length);
    audio.dispose();
  });

  it("crossfades the idle and load engine recordings with throttle and plays one rev on a winch pull", async () => {
    const { fake, audio, settle } = await createLoadedAudio();
    const layer = (clip: string) => {
      const index = fake.bufferSources.findIndex((src) => src.loop && clipOf(src) === clip);
      return fake.bufferSources[index];
    };
    const gainNodeOf = (gainIndex: number): number => fake.gains[gainIndex]?.gain.value ?? 0;
    const gains = fake.gains.length;
    audio.setEngineLoop(true, 0, false);
    const idleAtRest = gainNodeOf(gains);
    const loadAtRest = gainNodeOf(gains + 1);
    const idleRate = layer("v8-idle-loop")?.playbackRate.value ?? 0;
    audio.setEngineLoop(true, 1, false);
    expect(gainNodeOf(gains)).toBeLessThan(idleAtRest * 0.6);
    expect(gainNodeOf(gains + 1)).toBeGreaterThan(loadAtRest * 5);
    expect(layer("v8-idle-loop")?.playbackRate.value ?? 0).toBeGreaterThan(idleRate);
    expect(layer("v8-load-loop")).toBeDefined();

    settle();
    const before = fake.bufferSources.length;
    audio.setEngineLoop(true, 0, true, 0.9);
    audio.setEngineLoop(true, 0, true, 1);
    expect(fake.bufferSources.slice(before).map(clipOf)).toEqual(["maverick-rev"]);
    audio.dispose();
  });

  it("varies thunder timing and takes and stops it with the rain", async () => {
    vi.useFakeTimers();
    const { fake, audio } = await createLoadedAudio();
    audio.setRainAmbience(true, false, "sludge-valley");
    const thunder: { clip: string; at: number }[] = [];
    let seen = fake.bufferSources.length;
    for (let sec = 0; sec < 600; sec += 1) {
      vi.advanceTimersByTime(1000);
      for (const src of fake.bufferSources.slice(seen)) {
        thunder.push({ clip: clipOf(src), at: sec });
        src.onended?.({} as Event);
      }
      seen = fake.bufferSources.length;
    }
    const gaps = thunder.slice(1).map((entry, i) => entry.at - (thunder[i]?.at ?? 0));
    expect(thunder.length).toBeGreaterThan(12);
    expect(new Set(thunder.map((entry) => entry.clip)).size).toBeGreaterThan(1);
    expect(new Set(gaps).size).toBeGreaterThan(3);
    audio.setRainAmbience(false);
    vi.advanceTimersByTime(120000);
    expect(fake.bufferSources).toHaveLength(seen);
    audio.dispose();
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

    // Once buffers decode, music, rain, both engine layers and mud start automatically
    releasePreload();
    await flushMicrotasks();

    const loopingSources = fake.bufferSources.filter((src) => src.loop);
    expect(loopingSources.length).toBeGreaterThanOrEqual(5);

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

    // Attach suspended AudioContext while still unmuted
    audio.unlock();
    audio.setMusicIntensity("horde");

    const bankMaster = fake.gains[0];
    expect(bankMaster?.gain.value).toBeGreaterThan(0.5);

    // Mute while ctx.state === "suspended": no AudioParam ramps yet, SoundBank state updates immediately
    audio.setMuted(true);
    expect(audio.isMuted()).toBe(true);
    expect(bankMaster?.gain.linearRampToValueAtTime).not.toHaveBeenCalled();

    // Resolving ctx.resume() must immediately sync the master gain to 0 and keep SoundBank muted/suspended
    resolveResume();
    await flushMicrotasks();

    expect(bankMaster?.gain.value).toBe(0);
    expect(fake.bufferSources.length).toBe(0);

    // Triggering UI/gameplay cues while still muted spawns no audible voices or fallback oscillators
    audio.playUiMove();
    audio.handleEvents([{ type: "weapon-fire", weapon: "assault-rifle" }]);
    expect(fake.bufferSources.length).toBe(0);

    // Unmuting restores the master gain and starts the queued adaptive music layer
    audio.setMuted(false);
    expect(bankMaster?.gain.value).toBeGreaterThan(0.5);
    expect(fake.bufferSources.some((src) => src.loop)).toBe(true);

    audio.dispose();
    expect(fake.close).not.toHaveBeenCalled();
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
    expect(startedUrls.some((u) => /v8-idle-loop\.mp3/.test(u))).toBe(true);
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
    expect(syncLoopSpy).toHaveBeenCalledTimes(4); // dampened rain, two engine layers, mud

    syncLoopSpy.mockClear();
    for (let i = 0; i < 30; i += 1) {
      audio.syncContinuous(drivingState);
    }
    expect(syncLoopSpy).not.toHaveBeenCalled();
    expect(setMusicSpy).not.toHaveBeenCalled();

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
    audio.handleEvents([{ type: "radio-transmission", speaker: "CO", urgent: true }]);
    expect(fake.bufferSources.length).toBe(beforeSilentRadio);

    // Restoring voice volume re-enables radio cues
    audio.setChannelVolumes({ voice: 0.8 });
    const beforeActiveRadio = fake.bufferSources.length;
    audio.handleEvents([{ type: "radio-transmission", speaker: "CO" }]);
    expect(fake.bufferSources.length).toBeGreaterThan(beforeActiveRadio);

    // 4. Outpost Jukebox track override previews tracks while in Hub & reverts on null
    audio.setMusicIntensity("hub");
    const beforeJukebox = fake.bufferSources.length;
    audio.setJukeboxOverride("boss");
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
    vi.advanceTimersByTime(3000);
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

  it("clears the Outpost Hub boot gate as soon as HUB_BOOT_AUDIO_IDS decode while remaining combat clips finish in background", async () => {
    expect(HUB_BOOT_AUDIO_IDS.length).toBeGreaterThanOrEqual(15);
    expect(HUB_BOOT_AUDIO_IDS.length).toBeLessThanOrEqual(25);
    expect(new Set(HUB_BOOT_AUDIO_IDS).size).toBe(HUB_BOOT_AUDIO_IDS.length);
    expect(PRIORITY_AUDIO_IDS.slice(0, HUB_BOOT_AUDIO_IDS.length)).toEqual(HUB_BOOT_AUDIO_IDS);

    const hubSet = new Set(HUB_BOOT_AUDIO_IDS);
    const fake = createFakeAudioContext("running");
    const decode = createImmediateMockLoader();
    let releaseRest: () => void = () => {};
    const restGate = new Promise<void>((resolve) => {
      releaseRest = resolve;
    });

    const audio = new SludgeSquadAudio(() => fake.ctx, {
      loader: async (url) => {
        const clipId = /([a-z0-9-]+)\.mp3/.exec(url)?.[1] ?? "";
        if (!hubSet.has(clipId)) {
          await restGate;
        }
        return decode(url);
      },
    });

    audio.beginPreload();
    await flushMicrotasks();
    await flushMicrotasks();

    // Compact Outpost Hub boot clips are decoded -> loading gate clears immediately
    expect(audio.isHubBootAudioReady()).toBe(true);
    expect(audio.isCombatAudioPending()).toBe(false);
    // Full combat audio bank is still streaming in the background
    expect(audio.isCombatAudioReady()).toBe(false);

    releaseRest();
    await flushMicrotasks();
    await flushMicrotasks();
    expect(audio.isCombatAudioReady()).toBe(true);

    audio.dispose();
  });
});
