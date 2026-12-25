import { afterEach, describe, expect, it, vi } from "vitest";
import { TeardownAudio } from "./audio.ts";
import { VoxelMaterial, type SimEvent } from "./types.ts";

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

interface MockBufferSource {
  buffer: AudioBuffer | null;
  loop: boolean;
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
    currentTime: 2.0,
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
    createBiquadFilter: () => ({
      type: "lowpass",
      Q: { setValueAtTime: vi.fn() },
      frequency: {
        value: 2000,
        cancelScheduledValues: vi.fn(),
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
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
        frequency: {
          value: 200,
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

  return { ctx, oscillators, gains, bufferSources, close, resume };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("TeardownAudio", () => {
  it("never closes a shared AudioContext and disconnects master gain and transient nodes cleanly", () => {
    const fake = createFakeAudioContext("running");
    const audio = new TeardownAudio(() => fake.ctx);

    audio.unlock();
    audio.playSledgeSwing();
    expect(fake.oscillators.length).toBeGreaterThan(0);

    const firstOsc = fake.oscillators[0];
    firstOsc?.onended?.();
    expect(firstOsc?.disconnect).toHaveBeenCalledTimes(1);

    audio.dispose();
    expect(fake.close).not.toHaveBeenCalled();
    expect(fake.gains[0]?.disconnect).toHaveBeenCalledTimes(1);
  });

  it("gates all SFX, continuous updates, and music scheduling when AudioContext is suspended", () => {
    const fake = createFakeAudioContext("suspended");
    const audio = new TeardownAudio(() => fake.ctx);

    audio.playExplosion(5);
    audio.updateMusic("playing", "alarm", 45, false);
    audio.updateContinuous({
      blowtorch: true,
      extinguisher: false,
      inVehicle: true,
      vehicleSpeedRatio: 0.7,
      paused: false,
    });

    expect(fake.oscillators.length).toBe(0);
    expect(fake.bufferSources.length).toBe(0);
    expect(fake.resume).toHaveBeenCalled();

    audio.dispose();
  });

  it("anchors linearRampToValueAtTime on mute toggle and continuous engine/hiss loops", () => {
    const fake = createFakeAudioContext("running");
    const audio = new TeardownAudio(() => fake.ctx);

    audio.unlock();
    // Activate continuous engine + blowtorch hiss
    audio.updateContinuous({
      blowtorch: true,
      extinguisher: false,
      inVehicle: true,
      vehicleSpeedRatio: 0.6,
      paused: false,
    });
    expect(fake.oscillators.length).toBe(1);
    expect(fake.bufferSources.length).toBe(1);

    // Switch to extinguisher foam hiss then pause
    audio.updateContinuous({
      blowtorch: false,
      extinguisher: true,
      inVehicle: false,
      vehicleSpeedRatio: 0,
      paused: false,
    });
    audio.updateContinuous({
      blowtorch: false,
      extinguisher: false,
      inVehicle: false,
      vehicleSpeedRatio: 0,
      paused: true,
    });

    // Mute anchors linearRampToValueAtTime with cancelScheduledValues + setValueAtTime
    audio.setMuted(true);
    expect(audio.isMuted()).toBe(true);
    const masterGain = fake.gains[0];
    expect(masterGain?.gain.cancelScheduledValues).toHaveBeenCalled();
    expect(masterGain?.gain.setValueAtTime).toHaveBeenCalled();
    expect(masterGain?.gain.linearRampToValueAtTime).toHaveBeenCalled();

    const oscBefore = fake.oscillators.length;
    audio.playShotgun();
    expect(fake.oscillators.length).toBe(oscBefore);

    audio.setMuted(false);
    audio.playShotgun();
    expect(fake.oscillators.length).toBeGreaterThan(oscBefore);

    audio.dispose();
  });

  it("dispatches every SimEvent material/action and pumps planning & 132 BPM alarm music", () => {
    vi.useFakeTimers();
    const fake = createFakeAudioContext("running");
    const audio = new TeardownAudio(() => fake.ctx);

    const events: readonly SimEvent[] = [
      {
        type: "voxel-break",
        pos: { x: 1, y: 1, z: 1 },
        material: VoxelMaterial.Glass,
        count: 4,
        rgb: [0.6, 0.8, 0.86],
      },
      {
        type: "voxel-break",
        pos: { x: 1, y: 1, z: 1 },
        material: VoxelMaterial.Steel,
        count: 2,
        rgb: [0.3, 0.3, 0.35],
      },
      {
        type: "voxel-break",
        pos: { x: 1, y: 1, z: 1 },
        material: VoxelMaterial.Wood,
        count: 3,
        rgb: [0.6, 0.4, 0.2],
      },
      {
        type: "voxel-break",
        pos: { x: 1, y: 1, z: 1 },
        material: VoxelMaterial.Brick,
        count: 6,
        rgb: [0.6, 0.25, 0.13],
      },
      { type: "explosion", pos: { x: 2, y: 1, z: 2 }, radius: 2.75, strength: 5 },
      { type: "tool-use", tool: "sledgehammer", pos: { x: 1, y: 1, z: 1 } },
      { type: "tool-use", tool: "shotgun", pos: { x: 1, y: 1, z: 1 } },
      { type: "tool-use", tool: "spray-can", pos: { x: 1, y: 1, z: 1 } },
      { type: "tool-use", tool: "pipe-bomb", pos: { x: 1, y: 1, z: 1 } },
      {
        type: "plank-placed",
        plank: {
          id: 1,
          start: { x: 0, y: 1, z: 0 },
          end: { x: 2, y: 1, z: 0 },
          width: 0.95,
          thickness: 0.16,
          length: 2,
        },
      },
      {
        type: "spray-painted",
        mark: {
          id: 2,
          pos: { x: 1, y: 1, z: 1 },
          normal: { x: 0, y: 1, z: 0 },
          yaw: 0,
          isArrow: true,
        },
      },
      {
        type: "target-collected",
        targetId: "lc-req-1",
        label: "Main Bay Server",
        required: true,
        remainingRequired: 2,
      },
      { type: "alarm-triggered", reason: "Alarm tripped" },
      { type: "vehicle-ram", pos: { x: 3, y: 1, z: 3 }, intensity: 0.85 },
      { type: "vehicle-enter", vehicleId: "lc-dump-truck" },
      { type: "vehicle-exit", vehicleId: "lc-dump-truck" },
      { type: "fire-extinguished", pos: { x: 1, y: 1, z: 1 } },
      { type: "mission-victory", stars: 3, score: 4500, timeRemaining: 22 },
      { type: "mission-failed", reason: "Time expired" },
    ];

    audio.handleEvents(events);
    audio.playUiMove();
    expect(fake.oscillators.length).toBeGreaterThan(25);
    expect(fake.bufferSources.length).toBeGreaterThan(5);

    // Pump planning chords
    audio.updateMusic("playing", "planning", 60, false);
    expect(audio.getMusicMode()).toBe("planning");
    vi.advanceTimersByTime(100);

    // Switch to alarm + final-15s helicopter rotor thump
    audio.updateMusic("playing", "alarm", 12, false);
    expect(audio.getMusicMode()).toBe("alarm");
    (fake.ctx as unknown as { currentTime: number }).currentTime += 1.2;
    vi.advanceTimersByTime(120);

    // Pause stops music cleanly
    audio.updateMusic("playing", "alarm", 12, true);
    expect(audio.getMusicMode()).toBe("off");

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
      const audio = new TeardownAudio();
      audio.updateMusic("playing", "planning", 60, false);
      audio.unlock();
      await Promise.resolve();
      await Promise.resolve();

      audio.playTargetGrab();
      expect(fake.oscillators.length).toBeGreaterThan(0);

      audio.dispose();
      audio.dispose(); // idempotent
      expect(fake.close).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(globalThis, "window", {
        value: originalWindow,
        configurable: true,
      });
    }
  });

  it("defers masterGain AudioParam mutations until running, lazily creates individual continuous nodes, and avoids redundant ramps", () => {
    const fake = createFakeAudioContext("suspended");
    const audio = new TeardownAudio(() => fake.ctx);

    // While suspended, ensureContext/unlock/updateContinuous must not mutate AudioParams
    audio.unlock();
    audio.playExplosion(5);
    audio.updateContinuous({
      blowtorch: true,
      extinguisher: false,
      inVehicle: true,
      vehicleSpeedRatio: 0.5,
      paused: false,
    });
    const masterGain = fake.gains[0];
    expect(masterGain?.gain.setValueAtTime).not.toHaveBeenCalled();
    expect(masterGain?.gain.linearRampToValueAtTime).not.toHaveBeenCalled();
    expect(fake.oscillators.length).toBe(0);
    expect(fake.bufferSources.length).toBe(0);

    // Transition to running: engine-only creates ONLY engineOsc (not hissSource)
    (fake.ctx as unknown as { state: AudioContextState }).state = "running";
    audio.updateContinuous({
      blowtorch: false,
      extinguisher: false,
      inVehicle: true,
      vehicleSpeedRatio: 0.5,
      paused: false,
    });
    expect(masterGain?.gain.linearRampToValueAtTime).toHaveBeenCalledTimes(1);
    expect(fake.oscillators.length).toBe(1);
    expect(fake.bufferSources.length).toBe(0);

    const engineOsc = fake.oscillators[0];
    const engineGain = fake.gains[1];
    const freqRampsAfterStart = engineOsc?.frequency.linearRampToValueAtTime.mock.calls.length ?? 0;
    const gainRampsAfterStart = engineGain?.gain.linearRampToValueAtTime.mock.calls.length ?? 0;
    expect(freqRampsAfterStart).toBe(1);
    expect(gainRampsAfterStart).toBe(1);

    // Repeated frames with identical steady-state targets schedule zero extra ramps
    for (let i = 0; i < 10; i += 1) {
      audio.updateContinuous({
        blowtorch: false,
        extinguisher: false,
        inVehicle: true,
        vehicleSpeedRatio: 0.5,
        paused: false,
      });
    }
    expect(engineOsc?.frequency.linearRampToValueAtTime).toHaveBeenCalledTimes(freqRampsAfterStart);
    expect(engineGain?.gain.linearRampToValueAtTime).toHaveBeenCalledTimes(gainRampsAfterStart);

    // Pausing silences once, then repeated paused frames schedule zero extra ramps
    for (let i = 0; i < 10; i += 1) {
      audio.updateContinuous({
        blowtorch: false,
        extinguisher: false,
        inVehicle: true,
        vehicleSpeedRatio: 0.5,
        paused: true,
      });
    }
    expect(engineGain?.gain.linearRampToValueAtTime).toHaveBeenCalledTimes(gainRampsAfterStart + 1);

    // NaN vehicleSpeedRatio is sanitized to finite targets (L4)
    audio.updateContinuous({
      blowtorch: false,
      extinguisher: false,
      inVehicle: true,
      vehicleSpeedRatio: Number.NaN,
      paused: false,
    });
    const lastGainArg = engineGain?.gain.linearRampToValueAtTime.mock.calls.at(-1)?.[0] as number;
    expect(Number.isFinite(lastGainArg)).toBe(true);

    // Exiting vehicle and sitting idle on foot schedules silence once, then zero extra ramps
    audio.updateContinuous({
      blowtorch: false,
      extinguisher: false,
      inVehicle: false,
      vehicleSpeedRatio: 0,
      paused: false,
    });
    const idleGainRamps = engineGain?.gain.linearRampToValueAtTime.mock.calls.length ?? 0;
    for (let i = 0; i < 10; i += 1) {
      audio.updateContinuous({
        blowtorch: false,
        extinguisher: false,
        inVehicle: false,
        vehicleSpeedRatio: 0,
        paused: false,
      });
    }
    expect(engineGain?.gain.linearRampToValueAtTime).toHaveBeenCalledTimes(idleGainRamps);

    // Activating blowtorch lazily creates hissSource
    audio.updateContinuous({
      blowtorch: true,
      extinguisher: false,
      inVehicle: false,
      vehicleSpeedRatio: 0,
      paused: false,
    });
    expect(fake.bufferSources.length).toBe(1);

    audio.dispose();
  });
});
