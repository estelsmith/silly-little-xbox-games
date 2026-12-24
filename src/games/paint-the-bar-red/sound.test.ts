import { afterEach, describe, expect, it, vi } from "vitest";
import type { SimEvent } from "./simulation.ts";
import { BarSoundEngine } from "./sound.ts";

interface MockOscillator {
  type: OscillatorType;
  frequency: {
    setValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
    linearRampToValueAtTime: ReturnType<typeof vi.fn>;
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
  const bufferSources: MockBufferSource[] = [];
  const close = vi.fn().mockResolvedValue(undefined);
  const resume = vi.fn().mockResolvedValue(undefined);
  const destination = {} as AudioDestinationNode;

  const ctx = {
    state,
    currentTime: 1.0,
    sampleRate: 44100,
    destination,
    close,
    resume,
    createGain: () => {
      const node: MockGain = {
        gain: {
          value: 0.64,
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
    createBiquadFilter: () => ({
      type: "lowpass",
      Q: { setValueAtTime: vi.fn() },
      frequency: {
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
      disconnect: vi.fn(),
    }),
    createBuffer: (_ch: number, len: number) => ({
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
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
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

  return { ctx, oscillators, gains, bufferSources, close, resume };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("BarSoundEngine", () => {
  it("dispatches all SimEvents and wires disconnectOnEnded without closing shared AudioContext", () => {
    const fake = createFakeAudioContext("running");
    const engine = new BarSoundEngine(() => fake.ctx);

    const events: SimEvent[] = [
      { type: "swing", weaponId: "fists", heavy: false, comboStep: 0 },
      { type: "swing", weaponId: "machete", heavy: true, comboStep: 1 },
      { type: "swing", weaponId: "wooden-chair", heavy: false, comboStep: 2 },
      {
        type: "hit",
        targetId: "p1",
        zone: "head",
        x: 0,
        y: 1,
        z: 0,
        dirX: 0,
        dirZ: 1,
        damage: 14,
        sharp: false,
        heavy: false,
        ko: false,
        byPlayer: true,
        weaponId: "fists",
      },
      {
        type: "hit",
        targetId: "p2",
        zone: "torso",
        x: 0,
        y: 1,
        z: 0,
        dirX: 0,
        dirZ: 1,
        damage: 42,
        sharp: true,
        heavy: true,
        ko: false,
        byPlayer: true,
        weaponId: "machete",
      },
      {
        type: "hit",
        targetId: "p3",
        zone: "head",
        x: 0,
        y: 1,
        z: 0,
        dirX: 0,
        dirZ: 1,
        damage: 24,
        sharp: false,
        heavy: false,
        ko: false,
        byPlayer: false,
        weaponId: "beer-bottle",
      },
      {
        type: "hit",
        targetId: "p4",
        zone: "torso",
        x: 0,
        y: 1,
        z: 0,
        dirX: 0,
        dirZ: 1,
        damage: 32,
        sharp: false,
        heavy: true,
        ko: true,
        byPlayer: true,
        weaponId: "wooden-chair",
      },
      { type: "kick", x: 0, y: 1, z: 0, dirX: 0, dirZ: 1 },
      { type: "parry", attackerId: "p1", x: 0, y: 1, z: 0 },
      { type: "playerHurt", damage: 5, blocked: true, fromX: 0, fromZ: 1 },
      { type: "playerHurt", damage: 12, blocked: false, fromX: 0, fromZ: 1 },
      { type: "weaponPickup", weaponId: "beer-bottle", fromMooseHead: false },
      { type: "weaponPickup", weaponId: "machete", fromMooseHead: true },
      { type: "weaponThrow", weaponId: "bar-stool", x: 0, y: 1, z: 0 },
      { type: "weaponThrow", weaponId: "beer-bottle", x: 0, y: 1, z: 0 },
      { type: "weaponBreak", weaponId: "beer-bottle", material: "glass", x: 0, y: 1, z: 0 },
      { type: "weaponBreak", weaponId: "wooden-chair", material: "wood", x: 0, y: 1, z: 0 },
      { type: "weaponBreak", weaponId: "machete", material: "none", x: 0, y: 1, z: 0 },
      { type: "enemyKo", targetId: "p1", archetype: "biker", x: 0, y: 0, z: 0, byPlayer: true },
      { type: "enemyKo", targetId: "boss", archetype: "boss", x: 0, y: 0, z: 0, byPlayer: true },
      { type: "shockwave", x: 0, y: 1, z: 0, radius: 4.8 },
      { type: "berserkStart" },
      { type: "berserkEnd" },
      { type: "brawlStarted" },
      { type: "bossEntered", bossId: "boss", x: 0, y: 0, z: 12 },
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

    expect(fake.oscillators.length).toBeGreaterThanOrEqual(30);
    expect(fake.bufferSources.length).toBeGreaterThanOrEqual(12);

    // Verify disconnectOnEnded disconnects transient nodes
    const firstOsc = fake.oscillators[0];
    firstOsc?.onended?.();
    expect(firstOsc?.disconnect).toHaveBeenCalled();

    const firstNoise = fake.bufferSources[0];
    firstNoise?.onended?.();
    expect(firstNoise?.disconnect).toHaveBeenCalled();

    engine.dispose();
    // Master gain must be disconnected, but shared AudioContext MUST NEVER be closed
    expect(fake.gains[0]?.disconnect).toHaveBeenCalled();
    expect(fake.close).not.toHaveBeenCalled();
  });

  it("transitions dynamic roadhouse music loop from calm to brawl and respects off state", () => {
    vi.useFakeTimers();
    const fake = createFakeAudioContext("running");
    const engine = new BarSoundEngine(() => fake.ctx);

    expect(engine.getMusicMode()).toBe("off");

    // Start in Calm mode
    engine.setMusicState(true, false);
    expect(engine.getMusicMode()).toBe("calm");

    const beforeCalm = fake.oscillators.length;
    vi.advanceTimersByTime(150);
    expect(fake.oscillators.length).toBeGreaterThan(beforeCalm);

    // Trigger brawlStarted event -> flips music mode into intense brawl rock
    engine.handleEvent({ type: "brawlStarted" });
    expect(engine.getMusicMode()).toBe("brawl");

    const beforeBrawlSteps = fake.oscillators.length;
    const beforeBrawlNoise = fake.bufferSources.length;
    // Advance clock to schedule multiple brawl percussion + bass riff steps
    (fake.ctx as { currentTime: number }).currentTime += 1.2;
    vi.advanceTimersByTime(200);
    expect(fake.oscillators.length).toBeGreaterThan(beforeBrawlSteps);
    expect(fake.bufferSources.length).toBeGreaterThan(beforeBrawlNoise);

    // Stop music cleanly
    engine.setMusicState(false, false);
    expect(engine.getMusicMode()).toBe("off");

    engine.dispose();
  });

  it("gates all SFX and music scheduling when AudioContext is suspended and calls resume safely", () => {
    vi.useFakeTimers();
    const fake = createFakeAudioContext("suspended");
    const engine = new BarSoundEngine(() => fake.ctx);

    engine.unlock();
    expect(fake.resume).toHaveBeenCalled();

    engine.playSwing("fists", false);
    engine.playKick();
    engine.playParry();
    engine.setMusicState(true, true);
    vi.advanceTimersByTime(150);

    expect(fake.oscillators).toHaveLength(0);
    expect(fake.bufferSources).toHaveLength(0);

    engine.dispose();
  });

  it("suppresses audio when muted and smoothly restores gain when unmuted", () => {
    const fake = createFakeAudioContext("running");
    const engine = new BarSoundEngine(() => fake.ctx);

    engine.playUiMove();
    const countAfterUnmuted = fake.oscillators.length;
    expect(countAfterUnmuted).toBeGreaterThan(0);

    engine.setMuted(true);
    expect(engine.isMuted()).toBe(true);
    // Verify ramp anchored with cancelScheduledValues + setValueAtTime
    expect(fake.gains[0]?.gain.cancelScheduledValues).toHaveBeenCalled();
    expect(fake.gains[0]?.gain.setValueAtTime).toHaveBeenCalled();
    expect(fake.gains[0]?.gain.linearRampToValueAtTime).toHaveBeenCalled();

    engine.playKick();
    engine.playShockwave();
    expect(fake.oscillators.length).toBe(countAfterUnmuted);

    engine.setMuted(false);
    expect(engine.isMuted()).toBe(false);
    engine.playKick();
    expect(fake.oscillators.length).toBeGreaterThan(countAfterUnmuted);

    engine.dispose();
  });

  it("closes an owned fallback AudioContext on dispose", () => {
    const fake = createFakeAudioContext("running");
    const originalWindow = globalThis.window;

    function FakeAudioContextCtor() {
      return fake.ctx;
    }

    vi.stubGlobal("window", {
      AudioContext: FakeAudioContextCtor,
    });

    try {
      const engine = new BarSoundEngine();
      engine.playUiConfirm();
      expect(fake.oscillators.length).toBeGreaterThan(0);

      engine.dispose();
      expect(fake.close).toHaveBeenCalledTimes(1);

      // Idempotent second dispose
      engine.dispose();
      expect(fake.close).toHaveBeenCalledTimes(1);
    } finally {
      vi.stubGlobal("window", originalWindow);
    }
  });

  it("supports live switching across roadhouse, disco, and prison music themes in calm and brawl modes", () => {
    vi.useFakeTimers();
    const fake = createFakeAudioContext("running");
    const engine = new BarSoundEngine(() => fake.ctx);

    expect(engine.getMusicTheme()).toBe("roadhouse");

    const advanceBeats = (steps: number): void => {
      for (let i = 0; i < steps; i += 1) {
        (fake.ctx as { currentTime: number }).currentTime += 0.145;
        vi.advanceTimersByTime(50);
      }
    };

    // 1. Disco Calm -> Disco Brawl (with Berserk)
    engine.setMusicState(true, false, false, "disco");
    expect(engine.getMusicTheme()).toBe("disco");
    expect(engine.getMusicMode()).toBe("calm");

    const beforeDiscoCalm = fake.oscillators.length;
    advanceBeats(16);
    expect(fake.oscillators.length).toBeGreaterThan(beforeDiscoCalm + 8);

    engine.setMusicState(true, true, true, "disco");
    const beforeDiscoBrawl = fake.oscillators.length;
    const beforeDiscoNoise = fake.bufferSources.length;
    advanceBeats(16);
    expect(fake.oscillators.length).toBeGreaterThan(beforeDiscoBrawl + 12);
    expect(fake.bufferSources.length).toBeGreaterThan(beforeDiscoNoise + 4);

    // 2. Prison Calm -> Prison Riot Brawl
    engine.setMusicState(true, false, false, "prison");
    expect(engine.getMusicTheme()).toBe("prison");
    const beforePrisonCalm = fake.oscillators.length;
    advanceBeats(16);
    expect(fake.oscillators.length).toBeGreaterThan(beforePrisonCalm + 4);

    engine.setMusicState(true, true, false, "prison");
    const beforePrisonBrawl = fake.oscillators.length;
    const beforePrisonNoise = fake.bufferSources.length;
    advanceBeats(16);
    expect(fake.oscillators.length).toBeGreaterThan(beforePrisonBrawl + 10);
    expect(fake.bufferSources.length).toBeGreaterThan(beforePrisonNoise + 4);

    // 3. Switch back to roadhouse cleanly
    engine.setMusicState(true, true, false, "roadhouse");
    expect(engine.getMusicTheme()).toBe("roadhouse");
    advanceBeats(8);

    engine.dispose();
  });

  it("synthesizes distinct metallic, wood-crack, nunchuck-flick, and theme-specific brawl-start SFX", () => {
    const fake = createFakeAudioContext("running");
    const engine = new BarSoundEngine(() => fake.ctx);

    // Nunchucks fast twin-whoosh swing + snappy wood crack hit
    const beforeNunchucks = fake.bufferSources.length;
    engine.playSwing("nunchucks", false, 1);
    expect(fake.bufferSources.length).toBeGreaterThanOrEqual(beforeNunchucks + 2);

    const beforeHits = fake.oscillators.length;
    engine.playHit({
      weaponId: "cafeteria-tray",
      sharp: false,
      heavy: false,
      ko: false,
      byPlayer: true,
    });
    engine.playHit({ weaponId: "dumbbell", sharp: false, heavy: true, ko: false, byPlayer: true });
    engine.playHit({
      weaponId: "police-baton",
      sharp: false,
      heavy: false,
      ko: false,
      byPlayer: true,
    });
    engine.playHit({
      weaponId: "nunchucks",
      sharp: false,
      heavy: false,
      ko: false,
      byPlayer: true,
    });
    engine.playHit({ weaponId: "pimp-cane", sharp: false, heavy: true, ko: true, byPlayer: true });
    expect(fake.oscillators.length).toBeGreaterThanOrEqual(beforeHits + 12);

    // Prison riot klaxon vs Disco vinyl funk vs Roadhouse rock brawl start
    const beforePrisonKlaxon = fake.oscillators.length;
    engine.playBrawlStarted("prison");
    expect(fake.oscillators.length).toBeGreaterThanOrEqual(beforePrisonKlaxon + 7);
    expect(engine.getMusicTheme()).toBe("prison");

    const beforeDiscoStart = fake.oscillators.length;
    engine.playBrawlStarted("disco");
    expect(fake.oscillators.length).toBeGreaterThanOrEqual(beforeDiscoStart + 6);
    expect(engine.getMusicTheme()).toBe("disco");

    // Regression: switching levels or resetting mid-Berserk while music stays active MUST stop the continuous Berserk hum
    engine.setMusicState(true, true, false, "disco");
    const beforeBerserkOsc = fake.oscillators.length;
    engine.playBerserkStart();
    const humOsc = fake.oscillators[fake.oscillators.length - 1];
    expect(fake.oscillators.length).toBeGreaterThan(beforeBerserkOsc);
    expect(humOsc?.stop).not.toHaveBeenCalled();

    engine.setMusicState(true, false, false, "prison");
    expect(humOsc?.stop).toHaveBeenCalledTimes(1);

    // Regression (Finding #19): pausing/unpausing and muting/unmuting mid-Berserk restarts the Berserk hum
    engine.setMusicState(true, true, false, "roadhouse");
    engine.playBerserkStart();
    const initialHum = fake.oscillators[fake.oscillators.length - 1];
    expect(initialHum?.stop).not.toHaveBeenCalled();

    // Pause -> stops hum; unpause -> restarts hum
    engine.setMusicState(false, true, true, "roadhouse");
    expect(initialHum?.stop).toHaveBeenCalledTimes(1);
    const beforeResumeOsc = fake.oscillators.length;
    engine.setMusicState(true, true, true, "roadhouse");
    expect(fake.oscillators.length).toBeGreaterThan(beforeResumeOsc);
    const resumedHum = fake.oscillators[fake.oscillators.length - 1];
    expect(resumedHum?.stop).not.toHaveBeenCalled();

    // Mute -> stops hum; unmute -> restarts hum
    engine.setMuted(true);
    expect(resumedHum?.stop).toHaveBeenCalledTimes(1);
    const beforeUnmuteOsc = fake.oscillators.length;
    engine.setMuted(false);
    expect(fake.oscillators.length).toBeGreaterThan(beforeUnmuteOsc);
    const unmutedHum = fake.oscillators[fake.oscillators.length - 1];
    expect(unmutedHum?.stop).not.toHaveBeenCalled();

    engine.dispose();
  });
});
