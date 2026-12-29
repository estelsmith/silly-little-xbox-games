import { afterEach, describe, expect, it, vi } from "vitest";
import type { AudioBufferDecoder } from "../../shared/soundAssets.ts";
import { AUDIO_ASSET_LIST } from "./assets/audio.generated.ts";
import type { SimEvent } from "./simulation.ts";
import { BarSoundEngine } from "./sound.ts";

interface MockParam {
  value: number;
  cancelScheduledValues: ReturnType<typeof vi.fn>;
  setValueAtTime: ReturnType<typeof vi.fn>;
  linearRampToValueAtTime: ReturnType<typeof vi.fn>;
  exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
}

interface MockOscillator {
  type: OscillatorType;
  frequency: MockParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  onended: ((ev: Event) => void) | null;
}

interface MockGain {
  gain: MockParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface MockPanner {
  pan: MockParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface MockBufferSource {
  buffer: AudioBuffer | null;
  loop: boolean;
  playbackRate: MockParam;
  detune: MockParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  onended: ((ev: Event) => void) | null;
}

function makeParam(initial = 0): MockParam {
  const param: MockParam = {
    value: initial,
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
  const panners: MockPanner[] = [];
  const bufferSources: MockBufferSource[] = [];
  const biquadFilters: {
    type: string;
    Q: MockParam;
    frequency: MockParam;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }[] = [];
  const close = vi.fn().mockResolvedValue(undefined);
  const resume = vi.fn().mockResolvedValue(undefined);
  const destination = {} as AudioDestinationNode;

  const ctx = {
    state,
    currentTime: 2.0,
    sampleRate: 44100,
    destination,
    close,
    resume,
    createGain: () => {
      const node: MockGain = {
        gain: makeParam(1),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      gains.push(node);
      return node;
    },
    createStereoPanner: () => {
      const node: MockPanner = {
        pan: makeParam(0),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      panners.push(node);
      return node;
    },
    createDynamicsCompressor: () => ({
      threshold: makeParam(-6),
      knee: makeParam(12),
      ratio: makeParam(6),
      attack: makeParam(0.01),
      release: makeParam(0.15),
      connect: vi.fn(),
      disconnect: vi.fn(),
    }),
    createConvolver: () => ({
      buffer: null as AudioBuffer | null,
      connect: vi.fn(),
      disconnect: vi.fn(),
    }),
    createBiquadFilter: () => {
      const filter = {
        type: "lowpass",
        Q: makeParam(0.707),
        frequency: makeParam(20000),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      biquadFilters.push(filter);
      return filter;
    },
    createBuffer: (ch: number, len: number, sr = 44100) =>
      ({
        numberOfChannels: ch,
        length: len,
        sampleRate: sr,
        duration: len / sr,
        getChannelData: () => new Float32Array(len),
      }) as unknown as AudioBuffer,
    createBufferSource: () => {
      const src: MockBufferSource = {
        buffer: null,
        loop: false,
        playbackRate: makeParam(1),
        detune: makeParam(0),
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
        frequency: makeParam(440),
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

  return { ctx, oscillators, gains, panners, bufferSources, biquadFilters, close, resume };
}

function createFakeBuffer(tag: string): AudioBuffer {
  return {
    duration: 0.45,
    length: 19845,
    sampleRate: 44100,
    numberOfChannels: 1,
    getChannelData: () => new Float32Array(16),
    __tag: tag,
  } as unknown as AudioBuffer;
}

function createTrackingLoader(): {
  readonly loader: AudioBufferDecoder;
  readonly requestedUrls: string[];
} {
  const requestedUrls: string[] = [];
  const loader: AudioBufferDecoder = (url) => {
    requestedUrls.push(url);
    return Promise.resolve(createFakeBuffer(url));
  };
  return { loader, requestedUrls };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("BarSoundEngine", () => {
  it("preloads priority clips first via SoundBank and dispatches every SimEvent without sawtooth/square oscillators", async () => {
    const fake = createFakeAudioContext("running");
    const { loader, requestedUrls } = createTrackingLoader();
    const engine = new BarSoundEngine({
      getSharedContext: () => fake.ctx,
      loader,
    });

    const loaded = await engine.preload();
    // 75 shared SFX/loop clips + 4 active Roadhouse scenario music/ambience clips (never all 85)
    expect(loaded).toBe(79);
    expect(loaded).toBeLessThan(AUDIO_ASSET_LIST.length);
    expect(
      requestedUrls.some((url) => url.includes("music-disco") || url.includes("music-prison")),
    ).toBe(false);

    // First decoded clip must come from priorityIds (e.g., ui-focus)
    const firstUrl = requestedUrls[0] ?? "";
    expect(firstUrl).toContain("ui-focus");

    const events: SimEvent[] = [
      { type: "swing", weaponId: "fists", heavy: false, comboStep: 0 },
      { type: "swing", weaponId: "machete", heavy: true, comboStep: 1 },
      { type: "swing", weaponId: "wooden-chair", heavy: false, comboStep: 2 },
      {
        type: "hit",
        targetId: "p1",
        zone: "head",
        x: 1,
        y: 1.5,
        z: 2,
        dirX: 0,
        dirZ: 1,
        damage: 14,
        sharp: false,
        heavy: false,
        ko: false,
        headshot: true,
        byPlayer: true,
        weaponId: "fists",
      },
      {
        type: "hit",
        targetId: "p2",
        zone: "torso",
        x: -1,
        y: 1.2,
        z: 2,
        dirX: 0,
        dirZ: 1,
        damage: 42,
        sharp: true,
        heavy: true,
        ko: false,
        headshot: false,
        byPlayer: true,
        weaponId: "machete",
      },
      {
        type: "hit",
        targetId: "p3",
        zone: "head",
        x: 2,
        y: 1.4,
        z: 3,
        dirX: 0,
        dirZ: 1,
        damage: 24,
        sharp: false,
        heavy: false,
        ko: false,
        headshot: false,
        byPlayer: false,
        weaponId: "beer-bottle",
      },
      {
        type: "hit",
        targetId: "p4",
        zone: "torso",
        x: 0,
        y: 1,
        z: 2,
        dirX: 0,
        dirZ: 1,
        damage: 32,
        sharp: false,
        heavy: true,
        ko: true,
        headshot: false,
        byPlayer: true,
        weaponId: "wooden-chair",
      },
      {
        type: "hit",
        targetId: "p5",
        zone: "torso",
        x: 0,
        y: 1,
        z: 2,
        dirX: 0,
        dirZ: 1,
        damage: 28,
        sharp: false,
        heavy: false,
        ko: false,
        headshot: false,
        byPlayer: true,
        weaponId: "cafeteria-tray",
      },
      {
        type: "hit",
        targetId: "p6",
        zone: "torso",
        x: 0,
        y: 1,
        z: 2,
        dirX: 0,
        dirZ: 1,
        damage: 38,
        sharp: false,
        heavy: true,
        ko: false,
        headshot: false,
        byPlayer: true,
        weaponId: "dumbbell",
      },
      {
        type: "dismember",
        targetId: "p2",
        limb: "head",
        x: 2,
        y: 1.5,
        z: 3,
        dirX: 0,
        dirZ: 1,
        skinHex: "#e0b090",
        shirtHex: "#333333",
        hairHex: "#222222",
      },
      {
        type: "gunshot",
        weaponId: "shotgun",
        x: 0,
        y: 1.4,
        z: 1,
        dirX: 0,
        dirY: 0,
        dirZ: 1,
        byPlayer: true,
      },
      {
        type: "gunshot",
        weaponId: "pistol",
        x: 5,
        y: 2.0,
        z: 6,
        dirX: -1,
        dirY: 0,
        dirZ: 0,
        byPlayer: false,
      },
      { type: "gunEmptyClick", weaponId: "shotgun" },
      {
        type: "worldImpact",
        x: 1,
        y: 1,
        z: 2,
        material: "glass",
        weaponId: "baseball-bat",
      },
      {
        type: "propBreak",
        propId: "chair-1",
        kind: "wooden-chair",
        material: "wood",
        x: -2,
        y: 0.8,
        z: 3,
      },
      { type: "kick", x: 0, y: 1, z: 1.5, dirX: 0, dirZ: 1, isKoKick: true },
      { type: "parry", attackerId: "p1", x: 0, y: 1.2, z: 1.5 },
      { type: "guardBreak", x: 1, y: 1.2, z: 2 },
      { type: "playerHurt", damage: 5, blocked: true, fromX: -2, fromZ: 1 },
      { type: "playerHurt", damage: 12, blocked: false, fromX: 2, fromZ: 1 },
      { type: "weaponPickup", weaponId: "beer-bottle", fromMooseHead: false },
      { type: "weaponPickup", weaponId: "machete", fromMooseHead: true },
      { type: "weaponThrow", weaponId: "bar-stool", x: 0, y: 1.4, z: 1 },
      { type: "weaponBreak", weaponId: "beer-bottle", material: "glass", x: 0, y: 1, z: 2 },
      { type: "weaponBreak", weaponId: "wooden-chair", material: "wood", x: 0, y: 1, z: 2 },
      { type: "weaponBreak", weaponId: "katana", material: "metal", x: 0, y: 1, z: 2 },
      {
        type: "enemyKo",
        targetId: "p1",
        archetype: "biker",
        x: 1,
        y: 0,
        z: 2,
        byPlayer: true,
        decapitated: true,
      },
      { type: "enemyKo", targetId: "boss", archetype: "boss", x: 0, y: 0, z: 4, byPlayer: true },
      { type: "shockwave", x: 0, y: 1, z: 0, radius: 4.8 },
      { type: "berserkStart" },
      { type: "berserkEnd" },
      { type: "smiteAimStart" },
      { type: "smiteStrike", x: 0, y: 1, z: 5, radius: 2.6 },
      { type: "footstep", landing: false },
      { type: "footstep", landing: true },
      { type: "brawlStarted" },
      { type: "bossEntered", bossId: "boss", x: 0, y: 0, z: 12 },
      { type: "bossPhaseChange", bossId: "boss", phase: 2, x: 0, y: 0, z: 10 },
      { type: "victory", score: 4500, rank: "S" },
      { type: "defeat" },
      { type: "uiMove" },
      { type: "uiConfirm" },
      { type: "uiBack" },
      {
        type: "bloodBurst",
        x: 0,
        y: 1,
        z: 0,
        dirX: 0,
        dirZ: 1,
        count: 10,
        heavy: false,
        sharp: false,
      },
      {
        type: "bloodSplatter",
        x: 0,
        y: 0,
        z: 0,
        normalX: 0,
        normalY: 1,
        normalZ: 0,
        scale: 0.3,
        count: 1,
      },
    ];

    engine.handleEvents(events);

    // Every single sound played from decoded SoundBank buffers — ZERO oscillators created!
    expect(fake.bufferSources.length).toBeGreaterThanOrEqual(35);
    expect(fake.oscillators).toHaveLength(0);

    // Verify disconnectOnEnded disconnects transient SoundBank buffer sources
    const firstSrc = fake.bufferSources[0];
    firstSrc?.onended?.(new Event("ended"));
    expect(firstSrc?.disconnect).toHaveBeenCalled();

    engine.dispose();
    // Shared AudioContext MUST NEVER be closed on dispose
    expect(fake.close).not.toHaveBeenCalled();
  });

  it("applies 3D spatial stereo panning and distance attenuation relative to listener pose", async () => {
    const fake = createFakeAudioContext("running");
    const { loader } = createTrackingLoader();
    const engine = new BarSoundEngine({
      getSharedContext: () => fake.ctx,
      loader,
    });
    await engine.preload();

    // Listener at origin facing +Z (yaw = 0 -> +X is right, -X is left)
    engine.setListenerPose(0, 1.6, 0, 0);

    // Event far to the right (+X = 8)
    engine.handleEvent({
      type: "propBreak",
      propId: "p-right",
      kind: "wooden-chair",
      material: "wood",
      x: 8,
      y: 1.0,
      z: 0,
    });
    const rightPan = fake.panners[fake.panners.length - 1]?.pan.value ?? 0;
    expect(rightPan).toBeGreaterThan(0.7);

    // Event far to the left (-X = -8)
    (fake.ctx as { currentTime: number }).currentTime += 0.5;
    engine.handleEvent({
      type: "propBreak",
      propId: "p-left",
      kind: "wooden-chair",
      material: "wood",
      x: -8,
      y: 1.0,
      z: 0,
    });
    const leftPan = fake.panners[fake.panners.length - 1]?.pan.value ?? 0;
    expect(leftPan).toBeLessThan(-0.7);

    // Rotate listener 180 deg (yaw = PI -> -X is now to the right!)
    engine.setListenerPose(0, 1.6, 0, Math.PI);
    (fake.ctx as { currentTime: number }).currentTime += 0.5;
    engine.handleEvent({
      type: "propBreak",
      propId: "p-flipped",
      kind: "wooden-chair",
      material: "wood",
      x: -8,
      y: 1.0,
      z: 0,
    });
    const flippedPan = fake.panners[fake.panners.length - 1]?.pan.value ?? 0;
    expect(flippedPan).toBeGreaterThan(0.7);

    engine.dispose();
  });

  it("switches scenario music, ambience, pause lowpass, and Berserk rumble loop cleanly", async () => {
    const fake = createFakeAudioContext("running");
    const { loader } = createTrackingLoader();
    const engine = new BarSoundEngine({
      getSharedContext: () => fake.ctx,
      loader,
    });
    await engine.preload();

    expect(engine.getMusicMode()).toBe("off");
    expect(engine.getMusicTheme()).toBe("roadhouse");

    // Start Biker Bar calm
    engine.setMusicState(true, false, false, "roadhouse");
    expect(engine.getMusicMode()).toBe("calm");
    const startedLoopCount = fake.bufferSources.filter((s) => s.loop).length;
    expect(startedLoopCount).toBeGreaterThanOrEqual(2); // music + ambience

    // Ignite brawl -> switches to brawl mode and plays ignite stinger
    engine.handleEvent({ type: "brawlStarted" });
    expect(engine.getMusicMode()).toBe("brawl");

    // Switch levels via setLevel & setPhase
    engine.setLevel("disco");
    expect(engine.getMusicTheme()).toBe("disco");
    engine.setPhase(false);
    expect(engine.getMusicMode()).toBe("calm");

    engine.setLevel("prison");
    expect(engine.getMusicTheme()).toBe("prison");
    engine.setPhase(true);
    expect(engine.getMusicMode()).toBe("brawl");

    // Activate Berserk -> starts loop-berserk-rumble (zero oscillators!)
    const loopsBeforeBerserk = fake.bufferSources.filter((s) => s.loop).length;
    engine.playBerserkStart();
    expect(fake.bufferSources.filter((s) => s.loop).length).toBeGreaterThan(loopsBeforeBerserk);
    expect(fake.oscillators).toHaveLength(0);

    // Pause -> music mode reports off; unpause -> resumes brawl
    engine.setPaused(true);
    expect(engine.getMusicMode()).toBe("off");
    engine.setPaused(false);
    expect(engine.getMusicMode()).toBe("brawl");

    // Stop music
    engine.setMusicState(false, false, false, "roadhouse");
    expect(engine.getMusicMode()).toBe("off");

    engine.dispose();
  });

  it("gates all audio when suspended, calls resume on unlock, and suppresses audio when muted", async () => {
    const fake = createFakeAudioContext("suspended");
    const { loader } = createTrackingLoader();
    const engine = new BarSoundEngine({
      getSharedContext: () => fake.ctx,
      loader,
    });
    await engine.preload();

    engine.unlock();
    expect(fake.resume).toHaveBeenCalled();

    engine.playSwing("fists", false);
    engine.playKick();
    engine.playParry();
    engine.setMusicState(true, true);
    expect(fake.bufferSources).toHaveLength(0);
    expect(fake.oscillators).toHaveLength(0);

    // Now transition context to running and test mute/unmute
    (fake.ctx as { state: AudioContextState }).state = "running";
    engine.playUi("confirm");
    const countAfterUnmuted = fake.bufferSources.length;
    expect(countAfterUnmuted).toBeGreaterThan(0);

    engine.setMuted(true);
    expect(engine.isMuted()).toBe(true);
    engine.playKick();
    engine.playShockwave();
    expect(fake.bufferSources.length).toBe(countAfterUnmuted);

    engine.setMuted(false);
    expect(engine.isMuted()).toBe(false);
    engine.playKick();
    expect(fake.bufferSources.length).toBeGreaterThan(countAfterUnmuted);

    engine.dispose();
  });

  it("uses clean sine/triangle fallback before preload completes (zero sawtooth/square) and closes owned context on dispose", () => {
    const fake = createFakeAudioContext("running");
    const originalWindow = globalThis.window;

    function FakeAudioContextCtor() {
      return fake.ctx;
    }

    vi.stubGlobal("window", {
      AudioContext: FakeAudioContextCtor,
    });

    try {
      // Loader that returns null simulates pre-decode / headless fallback window
      const engine = new BarSoundEngine({ loader: () => Promise.resolve(null) });
      engine.playUiConfirm();
      engine.playHit({
        weaponId: "machete",
        sharp: true,
        heavy: true,
        ko: true,
        byPlayer: true,
      });
      engine.playParry();
      engine.playBerserkStart();

      expect(fake.oscillators.length).toBeGreaterThan(0);
      for (const osc of fake.oscillators) {
        expect(osc.type === "sine" || osc.type === "triangle").toBe(true);
      }

      engine.dispose();
      expect(fake.close).toHaveBeenCalledTimes(1);

      // Idempotent second dispose
      engine.dispose();
      expect(fake.close).toHaveBeenCalledTimes(1);
    } finally {
      vi.stubGlobal("window", originalWindow);
    }
  });

  it("dirty-checks setMusicState and caches music bus gain so per-frame calls do not spam AudioParam ramps", async () => {
    const fake = createFakeAudioContext("running");
    const { loader } = createTrackingLoader();
    const engine = new BarSoundEngine({
      getSharedContext: () => fake.ctx,
      loader,
    });
    await engine.preload();

    engine.setMusicState(true, false, false, "roadhouse");
    const totalRampsAfterFirst = fake.gains.reduce(
      (sum, g) => sum + g.gain.linearRampToValueAtTime.mock.calls.length,
      0,
    );
    const totalSourcesAfterFirst = fake.bufferSources.length;

    // Repeated per-frame calls with identical state must be complete no-ops
    for (let i = 0; i < 120; i += 1) {
      engine.setMusicState(true, false, false, "roadhouse");
    }
    const totalRampsAfterSpam = fake.gains.reduce(
      (sum, g) => sum + g.gain.linearRampToValueAtTime.mock.calls.length,
      0,
    );
    expect(totalRampsAfterSpam).toBe(totalRampsAfterFirst);
    expect(fake.bufferSources.length).toBe(totalSourcesAfterFirst);

    // Changing brawl state should update the music bus gain once, not again on repeat
    engine.setMusicState(true, true, false, "roadhouse");
    const totalRampsAfterBrawl = fake.gains.reduce(
      (sum, g) => sum + g.gain.linearRampToValueAtTime.mock.calls.length,
      0,
    );
    expect(totalRampsAfterBrawl).toBeGreaterThan(totalRampsAfterSpam);

    for (let i = 0; i < 30; i += 1) {
      engine.setMusicState(true, true, false, "roadhouse");
    }
    const totalRampsAfterBrawlSpam = fake.gains.reduce(
      (sum, g) => sum + g.gain.linearRampToValueAtTime.mock.calls.length,
      0,
    );
    expect(totalRampsAfterBrawlSpam).toBe(totalRampsAfterBrawl);

    engine.dispose();
  });

  it("retries ambient sync after context transitions from suspended to running and uses dedicated power-smite-aim cue", async () => {
    const fake = createFakeAudioContext("suspended");
    const { loader } = createTrackingLoader();
    const engine = new BarSoundEngine({
      getSharedContext: () => fake.ctx,
      loader,
    });
    await engine.preload();

    // Called while suspended -> cannot start loops yet
    engine.setMusicState(true, false, false, "roadhouse");
    expect(fake.bufferSources).toHaveLength(0);

    // Transition to running -> identical setMusicState call must now start music & ambience
    (fake.ctx as { state: AudioContextState }).state = "running";
    engine.setMusicState(true, false, false, "roadhouse");
    expect(fake.bufferSources.filter((s) => s.loop).length).toBeGreaterThanOrEqual(2);

    // Verify playSmiteAimStart uses its own dedicated cue, not machete-draw
    const beforeSmite = fake.bufferSources.length;
    engine.playSmiteAimStart();
    expect(fake.bufferSources.length).toBe(beforeSmite + 1);
    const smiteSrc = fake.bufferSources[fake.bufferSources.length - 1];
    const tag = (smiteSrc?.buffer as unknown as { __tag?: string } | null)?.__tag ?? "";
    expect(tag).toContain("power-smite-aim");
    expect(tag).not.toContain("machete-draw");

    engine.dispose();
  });

  it("lazily preloads only active scenario music/ambience at startup and evicts inactive scenario buffers on setLevel", async () => {
    const fake = createFakeAudioContext("running");
    const { loader, requestedUrls } = createTrackingLoader();
    const engine = new BarSoundEngine({
      getSharedContext: () => fake.ctx,
      loader,
    });

    // Startup preload decodes 75 shared SFX/loop + 4 Roadhouse music/ambience = 79 clips
    const startupLoaded = await engine.preload();
    expect(startupLoaded).toBe(79);
    expect(requestedUrls).toHaveLength(79);
    expect(
      requestedUrls.some(
        (u) =>
          u.includes("music-disco") ||
          u.includes("ambience-disco") ||
          u.includes("music-prison") ||
          u.includes("ambience-prison"),
      ),
    ).toBe(false);

    // Start Roadhouse calm music + ambience
    engine.setMusicState(true, false, false, "roadhouse");
    const roadhouseLoopSources = fake.bufferSources.filter((s) => s.loop);
    expect(roadhouseLoopSources).toHaveLength(2);

    // Switch to Disco -> evicts/stops Roadhouse bank & decodes ONLY 3 Disco clips (zero shared SFX re-decoded!)
    engine.setLevel("disco");
    for (const src of roadhouseLoopSources) {
      expect(src.stop).toHaveBeenCalled();
      expect(src.disconnect).toHaveBeenCalled();
    }
    const discoLoaded = await engine.preload();
    expect(discoLoaded).toBe(78); // 75 shared + 3 disco
    expect(requestedUrls).toHaveLength(82); // 79 + 3 disco only
    const discoUrls = requestedUrls.slice(79);
    expect(discoUrls.every((u) => u.includes("-disco-"))).toBe(true);
    expect(requestedUrls.some((u) => u.includes("-prison-"))).toBe(false);

    const discoLoopSources = fake.bufferSources
      .slice(roadhouseLoopSources.length)
      .filter((s) => s.loop);
    expect(discoLoopSources.length).toBeGreaterThanOrEqual(2);
    expect(
      discoLoopSources.some((s) =>
        ((s.buffer as unknown as { __tag?: string } | null)?.__tag ?? "").includes("music-disco"),
      ),
    ).toBe(true);

    // Switch to Prison -> evicts Disco bank & decodes ONLY 3 Prison clips
    engine.setLevel("prison");
    for (const src of discoLoopSources) {
      expect(src.stop).toHaveBeenCalled();
      expect(src.disconnect).toHaveBeenCalled();
    }
    const prisonLoaded = await engine.preload();
    expect(prisonLoaded).toBe(78); // 75 shared + 3 prison
    expect(requestedUrls).toHaveLength(85); // 82 + 3 prison only
    const prisonUrls = requestedUrls.slice(82);
    expect(prisonUrls.every((u) => u.includes("-prison-"))).toBe(true);

    engine.dispose();
  });

  it("gates fallback master gain ramps on ctx.state === 'running', syncs fallback gain on visibilitychange, and applies pause lowpass & music ducking", async () => {
    vi.useFakeTimers();
    const docListeners = new Map<string, (() => void)[]>();
    let docHidden = false;
    const origDoc = Reflect.get(globalThis, "document") as Document | undefined;
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      writable: true,
      value: {
        get hidden() {
          return docHidden;
        },
        addEventListener: (type: string, fn: () => void) => {
          const list = docListeners.get(type) ?? [];
          list.push(fn);
          docListeners.set(type, list);
        },
        removeEventListener: (type: string, fn: () => void) => {
          const list = docListeners.get(type);
          if (!list) return;
          const idx = list.indexOf(fn);
          if (idx >= 0) list.splice(idx, 1);
        },
      },
    });

    try {
      const fake = createFakeAudioContext("running");
      const engine = new BarSoundEngine({
        getSharedContext: () => fake.ctx,
        loader: () => Promise.resolve(null),
      });

      // Trigger fallback pulse to allocate fallbackMaster
      engine.playUiConfirm();
      const fallbackGain = fake.gains.find((g) =>
        g.connect.mock.calls.some((call) => call[0] === fake.ctx.destination),
      );
      expect(fallbackGain).toBeDefined();
      fallbackGain?.gain.linearRampToValueAtTime.mockClear();

      // Suspended context must NOT schedule linearRampToValueAtTime
      (fake.ctx as { state: AudioContextState }).state = "suspended";
      engine.setMuted(true);
      expect(fallbackGain?.gain.linearRampToValueAtTime).not.toHaveBeenCalled();

      // Resuming context and unmuting schedules anchored ramp cleanly
      (fake.ctx as { state: AudioContextState }).state = "running";
      engine.setMuted(false);
      expect(fallbackGain?.gain.cancelScheduledValues).toHaveBeenCalled();
      expect(fallbackGain?.gain.linearRampToValueAtTime).toHaveBeenCalledWith(
        0.45,
        expect.any(Number),
      );

      // Visibility hidden ramps fallbackMaster to 0; visible restores 0.45
      fallbackGain?.gain.linearRampToValueAtTime.mockClear();
      docHidden = true;
      for (const fn of docListeners.get("visibilitychange") ?? []) fn();
      expect(fallbackGain?.gain.linearRampToValueAtTime).toHaveBeenCalledWith(
        0,
        expect.any(Number),
      );

      docHidden = false;
      for (const fn of docListeners.get("visibilitychange") ?? []) fn();
      expect(fallbackGain?.gain.linearRampToValueAtTime).toHaveBeenCalledWith(
        0.45,
        expect.any(Number),
      );

      // setMusicState with paused=true applies 1600 Hz pause lowpass, paused=false restores 20000 Hz
      engine.setMusicState(false, false, false, "roadhouse", true);
      expect(
        fake.biquadFilters.some((f) =>
          f.frequency.linearRampToValueAtTime.mock.calls.some((call) => call[0] === 1600),
        ),
      ).toBe(true);
      engine.setMusicState(true, false, false, "roadhouse", false);
      expect(
        fake.biquadFilters.some((f) =>
          f.frequency.linearRampToValueAtTime.mock.calls.some((call) => call[0] === 20000),
        ),
      ).toBe(true);

      engine.dispose();

      // Also verify music ducking timer ducks & restores scenario music bus cleanly
      const fakeDuck = createFakeAudioContext("running");
      const { loader } = createTrackingLoader();
      const duckEngine = new BarSoundEngine({
        getSharedContext: () => fakeDuck.ctx,
        loader,
      });
      await duckEngine.preload();
      duckEngine.setMusicState(true, true, false, "roadhouse");
      const rampsBeforeDuck = fakeDuck.gains.reduce(
        (sum, g) => sum + g.gain.linearRampToValueAtTime.mock.calls.length,
        0,
      );
      duckEngine.playShockwave(0, 1, 0);
      const rampsDuringDuck = fakeDuck.gains.reduce(
        (sum, g) => sum + g.gain.linearRampToValueAtTime.mock.calls.length,
        0,
      );
      expect(rampsDuringDuck).toBeGreaterThan(rampsBeforeDuck);
      vi.advanceTimersByTime(700);
      const rampsAfterRestore = fakeDuck.gains.reduce(
        (sum, g) => sum + g.gain.linearRampToValueAtTime.mock.calls.length,
        0,
      );
      expect(rampsAfterRestore).toBeGreaterThan(rampsDuringDuck);
      duckEngine.dispose();
    } finally {
      if (origDoc === undefined) {
        Reflect.deleteProperty(globalThis, "document");
      } else {
        Object.defineProperty(globalThis, "document", {
          configurable: true,
          writable: true,
          value: origDoc,
        });
      }
    }
  });
});
