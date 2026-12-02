import { describe, expect, it, vi } from "vitest";
import { BEAT_DURATION_SEC, MetalAudioEngine, STEP_DURATION_SEC } from "./metalAudio.ts";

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
    createDynamicsCompressor: vi.fn(() => ({
      ...makeNode(),
      threshold: makeParam(),
      knee: makeParam(),
      ratio: makeParam(),
      attack: makeParam(),
      release: makeParam(),
    })),
    createWaveShaper: vi.fn(() => ({ ...makeNode(), curve: null, oversample: "none" })),
    createBiquadFilter: vi.fn(() => ({
      ...makeNode(),
      type: "lowpass",
      frequency: makeParam(),
      Q: makeParam(),
      gain: makeParam(),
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
      metal.setBossMode(true);
      metal.setOverdrive(true);
      metal.start();
      metal.schedulePendingSteps();
      expect(metal.getBeatPhase()).toBe(0);
      expect(metal.isOnBeat()).toBe(false);
      metal.playPistolShot(true);
      metal.playShotgunBlast(true);
      metal.playSmgShot();
      metal.playRailgunBlast();
      metal.playDash();
      metal.playReloadStart();
      metal.playReloadComplete();
      metal.playReloadPerfect();
      metal.playReloadJam();
      metal.playAmpShockwave();
      metal.playShieldBlock();
      metal.playWaveClear();
      metal.playBossIntro();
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

  it("schedules 4-bar power-chord riffs, boss/overdrive modes, beat phase, SFX, and node cleanup", () => {
    const env = createMockWebAudio();
    const metal = new MetalAudioEngine(() => env.context);

    metal.setIntensity(0.85);
    metal.setOverdrive(true);
    metal.start();
    metal.schedulePendingSteps();
    expect(env.getStartedSources()).toBeGreaterThan(0);

    // Beat phase tracking
    expect(metal.isOnBeat(0.2)).toBe(true);
    env.advanceTime(BEAT_DURATION_SEC * 0.5);
    expect(metal.isOnBeat(0.15)).toBe(false);
    expect(metal.getBeatPhase()).toBeCloseTo(0.5, 1);

    // Advance across multiple bars (including bar-4 tom fill) and switch to boss mode
    const beforeAdvance = env.getStartedSources();
    for (let i = 0; i < 48; i += 1) {
      env.advanceTime(STEP_DURATION_SEC);
      metal.schedulePendingSteps();
    }
    metal.setBossMode(true);
    for (let i = 0; i < 16; i += 1) {
      env.advanceTime(STEP_DURATION_SEC);
      metal.schedulePendingSteps();
    }
    expect(env.getStartedSources()).toBeGreaterThan(beforeAdvance + 20);

    // Trigger all new heavy SFX
    const beforeSfx = env.getStartedSources();
    metal.playPistolShot(true);
    metal.playShotgunBlast(true);
    metal.playSmgShot();
    metal.playRailgunBlast();
    metal.playDash();
    metal.playReloadPerfect();
    metal.playReloadJam();
    metal.playAmpShockwave();
    metal.playShieldBlock();
    metal.playWaveClear();
    metal.playBossIntro();
    metal.playEnemyHit();
    metal.playGrenadeExplosion();
    metal.playPickup();
    expect(env.getStartedSources()).toBeGreaterThan(beforeSfx + 10);

    env.triggerAllEnded();
    expect(env.getDisconnectCount()).toBeGreaterThan(0);

    metal.dispose();
    expect(env.closeSpy).toHaveBeenCalledOnce();
  });
});
