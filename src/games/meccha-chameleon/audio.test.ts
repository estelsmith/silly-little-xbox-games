import { afterEach, describe, expect, it, vi } from "vitest";
import { MecchaAudio } from "./audio.ts";
import type { SimEvent } from "./types.ts";

interface MockOscillator {
  type: OscillatorType;
  frequency: {
    setValueAtTime: ReturnType<typeof vi.fn>;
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

describe("MecchaAudio", () => {
  it("never closes a shared AudioContext and disconnects master gain on dispose", () => {
    const fake = createFakeAudioContext("running");
    const audio = new MecchaAudio(() => fake.ctx);

    audio.unlock();
    audio.playEyedropper();
    expect(fake.oscillators.length).toBeGreaterThan(0);

    // Firing onended disconnects transient nodes cleanly
    const firstOsc = fake.oscillators[0];
    firstOsc?.onended?.();
    expect(firstOsc?.disconnect).toHaveBeenCalledTimes(1);

    audio.dispose();
    expect(fake.close).not.toHaveBeenCalled();
    expect(fake.gains[0]?.disconnect).toHaveBeenCalledTimes(1);
  });

  it("gates all SFX and music scheduling when AudioContext is suspended", () => {
    const fake = createFakeAudioContext("suspended");
    const audio = new MecchaAudio(() => fake.ctx);

    audio.playShotgunFire();
    audio.updateMusic("hunt", 30, 0.8);

    expect(fake.oscillators.length).toBe(0);
    expect(fake.bufferSources.length).toBe(0);
    expect(fake.resume).toHaveBeenCalled();

    audio.dispose();
  });

  it("anchors linearRampToValueAtTime with cancelScheduledValues + setValueAtTime on mute toggle", () => {
    const fake = createFakeAudioContext("running");
    const audio = new MecchaAudio(() => fake.ctx);

    audio.unlock();
    audio.setMuted(true);
    expect(audio.isMuted()).toBe(true);

    const masterGain = fake.gains[0];
    expect(masterGain?.gain.cancelScheduledValues).toHaveBeenCalled();
    expect(masterGain?.gain.setValueAtTime).toHaveBeenCalled();
    expect(masterGain?.gain.linearRampToValueAtTime).toHaveBeenCalled();

    // Muted blocks SFX
    const oscBefore = fake.oscillators.length;
    audio.playWhistleTaunt();
    expect(fake.oscillators.length).toBe(oscBefore);

    audio.setMuted(false);
    audio.playWhistleTaunt();
    expect(fake.oscillators.length).toBeGreaterThan(oscBefore);

    audio.dispose();
  });

  it("dispatches every SimEvent type and pumps adaptive music across prep, hunt, and reveal", () => {
    vi.useFakeTimers();
    const fake = createFakeAudioContext("running");
    const audio = new MecchaAudio(() => fake.ctx);

    const events: readonly SimEvent[] = [
      { type: "ui-move" },
      { type: "ui-confirm" },
      { type: "ui-back" },
      { type: "phase-changed", mode: "prep" },
      { type: "eyedropper-sample", colorHex: "#3EFFD3", roughness: 0.05, label: "Mint" },
      { type: "paint-stroke", zone: "torso", colorHex: "#3EFFD3" },
      { type: "paint-fill", zone: "all", pattern: "stripes", colorHex: "#4F6E1E" },
      { type: "pose-changed", pose: "balloon-ball" },
      { type: "wall-stick", stuck: true },
      { type: "wall-stick", stuck: false },
      { type: "whistle-taunt", x: 0, y: 1, z: 0, fromPlayer: true },
      { type: "taunt-survived", bonus: 150 },
      { type: "close-call", bonus: 120 },
      {
        type: "shotgun-fired",
        tracer: {
          id: 1,
          start: { x: 0, y: 1, z: 0 },
          end: { x: 0, y: 1, z: 4 },
          hitChameleon: true,
          age: 0,
          maxAge: 1,
        },
      },
      {
        type: "shot-miss",
        splat: {
          id: 1,
          pos: { x: 0, y: 1, z: 4 },
          normal: { x: 0, y: 0, z: -1 },
          colorHex: "#3AF2FF",
          radius: 0.4,
        },
        remainingHearts: 5,
      },
      { type: "chameleon-spotted", chameleonId: "ai-hider-1", x: 1, y: 0, z: 2 },
      { type: "sonar-ping", hasTarget: true },
      { type: "buried-warning" },
      {
        type: "round-reveal",
        breakdown: {
          role: "hider",
          stageId: "party-mansion",
          won: true,
          baseScore: 900,
          camoScore: 650,
          nerveOrAccuracyScore: 120,
          tauntOrSpeedScore: 150,
          totalScore: 1820,
          rank: "S",
          isNewBest: true,
          headline: "UNDETECTED MASTERPIECE!",
          detailLine: "93% Camo Blend",
        },
      },
    ];

    audio.handleEvents(events);
    audio.playRevealFanfare(false);
    expect(fake.oscillators.length).toBeGreaterThan(20);
    expect(fake.bufferSources.length).toBeGreaterThan(2);

    // Adaptive lookahead music across prep -> hunt (with heartbeat & urgency) -> reveal -> off
    audio.updateMusic("prep", 8, 0);
    expect(audio.getMusicMode()).toBe("prep");
    vi.advanceTimersByTime(100);

    audio.updateMusic("hunt", 6, 0.85);
    expect(audio.getMusicMode()).toBe("hunt");
    (fake.ctx as unknown as { currentTime: number }).currentTime += 0.5;
    vi.advanceTimersByTime(100);

    audio.updateMusic("reveal", 0, 0);
    expect(audio.getMusicMode()).toBe("reveal");
    (fake.ctx as unknown as { currentTime: number }).currentTime += 0.5;
    vi.advanceTimersByTime(100);

    audio.updateMusic("paused", 20, 0);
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
      const audio = new MecchaAudio();
      audio.updateMusic("prep", 30, 0);
      audio.unlock();
      await Promise.resolve();
      await Promise.resolve();

      audio.playPaintFill();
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
});
