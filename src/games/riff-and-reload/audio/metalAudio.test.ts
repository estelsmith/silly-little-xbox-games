import { describe, expect, it, vi } from "vitest";
import { MetalAudioEngine } from "./metalAudio.ts";

interface MockAudioEnv {
  context: AudioContext;
  advanceTime: (sec: number) => void;
  triggerAllEnded: () => void;
  getStartedSources: () => number;
  getDisconnectCount: () => number;
  closeSpy: ReturnType<typeof vi.fn>;
}

function createMockWebAudio(): MockAudioEnv {
  let currentTime = 0;
  let startedSources = 0;
  let disconnectCount = 0;
  const closeSpy = vi.fn(() => Promise.resolve());
  const endedHandlers: (() => void)[] = [];

  const makeNode = () => ({
    connect: vi.fn(),
    disconnect: vi.fn(() => {
      disconnectCount += 1;
    }),
  });

  const makeParam = () => ({
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  });

  const context = {
    state: "running",
    sampleRate: 44100,
    get currentTime() {
      return currentTime;
    },
    destination: makeNode(),
    resume: vi.fn(() => Promise.resolve()),
    close: closeSpy,
    createGain: vi.fn(() => ({ ...makeNode(), gain: makeParam() })),
    createDynamicsCompressor: vi.fn(() => makeNode()),
    createWaveShaper: vi.fn(() => ({ ...makeNode(), curve: null, oversample: "none" })),
    createBiquadFilter: vi.fn(() => ({
      ...makeNode(),
      type: "lowpass",
      frequency: makeParam(),
      Q: makeParam(),
    })),
    createBuffer: vi.fn((_channels: number, length: number) => ({
      getChannelData: () => new Float32Array(length),
    })),
    createOscillator: vi.fn(() => {
      const osc = {
        ...makeNode(),
        type: "sine",
        frequency: makeParam(),
        onended: null as (() => void) | null,
        start: vi.fn(() => {
          startedSources += 1;
        }),
        stop: vi.fn(),
      };
      endedHandlers.push(() => {
        osc.onended?.();
      });
      return osc;
    }),
    createBufferSource: vi.fn(() => {
      const src = {
        ...makeNode(),
        buffer: null,
        onended: null as (() => void) | null,
        start: vi.fn(() => {
          startedSources += 1;
        }),
        stop: vi.fn(),
      };
      endedHandlers.push(() => {
        src.onended?.();
      });
      return src;
    }),
  } as unknown as AudioContext;

  return {
    context,
    advanceTime: (sec: number) => {
      currentTime += sec;
    },
    triggerAllEnded: () => {
      for (const handler of endedHandlers) {
        handler();
      }
    },
    getStartedSources: () => startedSources,
    getDisconnectCount: () => disconnectCount,
    closeSpy,
  };
}

describe("MetalAudioEngine", () => {
  it("handles lifecycle cleanly when AudioContext is unavailable", () => {
    const metal = new MetalAudioEngine(() => null);
    expect(() => {
      metal.setIntensity(0.8);
      metal.start();
      metal.schedulePendingSteps();
      metal.playPistolShot();
      metal.playEnemyHit();
      metal.playEnemyDeath();
      metal.playGrenadeThrow();
      metal.playGrenadeExplosion();
      metal.playPlayerHit();
      metal.playPickup();
      metal.stop();
      metal.dispose();
    }).not.toThrow();
  });

  it("schedules lookahead sequencer layers by intensity, triggers SFX, and disconnects nodes on end", () => {
    const env = createMockWebAudio();
    const metal = new MetalAudioEngine(() => env.context);

    metal.setIntensity(0.85);
    metal.start();
    metal.schedulePendingSteps();
    expect(env.getStartedSources()).toBeGreaterThan(0);

    const beforeAdvance = env.getStartedSources();
    env.advanceTime(0.15);
    metal.schedulePendingSteps();
    expect(env.getStartedSources()).toBeGreaterThan(beforeAdvance);

    const beforeSfx = env.getStartedSources();
    metal.playPistolShot();
    metal.playEnemyHit();
    metal.playGrenadeExplosion();
    metal.playPickup();
    expect(env.getStartedSources()).toBeGreaterThan(beforeSfx);

    env.triggerAllEnded();
    expect(env.getDisconnectCount()).toBeGreaterThan(0);

    metal.dispose();
    expect(env.closeSpy).toHaveBeenCalledOnce();
  });
});
