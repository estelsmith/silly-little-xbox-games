import { describe, expect, it, vi } from "vitest";
import { BOSS_ARRANGEMENT, STANDARD_ARRANGEMENT } from "./arrangements.ts";
import { BEAT_DURATION_SEC, MetalAudioEngine, STEP_DURATION_SEC } from "./metalAudio.ts";
import { ALL_METAL_SAMPLE_IDS, MetalSampleBank, type MetalSampleId } from "./sampleBank.ts";
import type { LookaheadScheduler } from "./workerScheduler.ts";

interface MockAudioEnv {
  context: AudioContext;
  advanceTime: (sec: number) => void;
  triggerAllEnded: () => void;
  getStartedSources: () => number;
  getDisconnectCount: () => number;
  closeSpy: ReturnType<typeof vi.fn>;
  sampleBuffers: Map<MetalSampleId, AudioBuffer>;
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

  const dummyBuffer = {
    length: 4410,
    sampleRate: 44100,
    duration: 0.1,
    numberOfChannels: 2,
    getChannelData: () => new Float32Array(4410),
  } as unknown as AudioBuffer;

  const sampleBuffers = new Map<MetalSampleId, AudioBuffer>(
    ALL_METAL_SAMPLE_IDS.map((id) => [id, dummyBuffer]),
  );

  const context = {
    state: "running",
    sampleRate: 44100,
    get currentTime() {
      return currentTime;
    },
    destination: makeNode(),
    resume: vi.fn(() => Promise.resolve()),
    close: closeSpy,
    decodeAudioData: vi.fn(() => Promise.resolve(dummyBuffer)),
    createGain: vi.fn(() => ({ ...makeNode(), gain: makeParam() })),
    createDynamicsCompressor: vi.fn(() => ({
      ...makeNode(),
      threshold: makeParam(),
      knee: makeParam(),
      ratio: makeParam(),
      attack: makeParam(),
      release: makeParam(),
    })),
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
        playbackRate: makeParam(),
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
    sampleBuffers,
  };
}

describe("MetalAudioEngine (CC0 Sample-Backed)", () => {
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

  it("schedules 4-bar CC0 sample-backed riffs, boss/overdrive modes, beat phase, SFX, and node cleanup", () => {
    const env = createMockWebAudio();
    const metal = new MetalAudioEngine(() => env.context, env.sampleBuffers);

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

    // Advance across multiple 4-bar sections to verify song arrangement progression & boss switch
    const beforeAdvance = env.getStartedSources();
    const seenSections = new Set<string>([metal.currentSectionId]);
    for (let i = 0; i < 192; i += 1) {
      env.advanceTime(STEP_DURATION_SEC);
      metal.schedulePendingSteps();
      seenSections.add(metal.currentSectionId);
    }
    expect(seenSections.size).toBeGreaterThanOrEqual(3);

    metal.setBossMode(true);
    expect(metal.currentSectionId).toBe("breakdown-heavy");
    for (let i = 0; i < 64; i += 1) {
      env.advanceTime(STEP_DURATION_SEC);
      metal.schedulePendingSteps();
    }
    expect(env.getStartedSources()).toBeGreaterThan(beforeAdvance + 40);

    // Trigger all heavy sample-backed stingers & SFX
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

  it("loads and caches all CC0 sample buffers cleanly via MetalSampleBank", async () => {
    const env = createMockWebAudio();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(() =>
      Promise.resolve({
        ok: true,
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(16)),
      } as Response),
    );
    try {
      const bank = new MetalSampleBank();
      expect(bank.loadedCount).toBe(0);
      await bank.load(env.context);
      expect(bank.loadedCount).toBe(ALL_METAL_SAMPLE_IDS.length);
      expect(bank.getBuffer("gtr_open_d2")).not.toBeNull();
      expect(bank.getBuffer("drum_kick")).not.toBeNull();
      expect(bank.getBuffer("bass_e1")).not.toBeNull();
      bank.clear();
      expect(bank.loadedCount).toBe(0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("drives lookahead scheduling cleanly via the Web Worker scheduler interface", () => {
    const env = createMockWebAudio();
    let tickCb: (() => void) | null = null;
    const startSpy = vi.fn((onTick: () => void) => {
      tickCb = onTick;
    });
    const stopSpy = vi.fn(() => {
      tickCb = null;
    });
    const disposeSpy = vi.fn(() => {
      tickCb = null;
    });
    const scheduler: LookaheadScheduler = {
      start: startSpy,
      stop: stopSpy,
      dispose: disposeSpy,
    };

    const metal = new MetalAudioEngine(() => env.context, env.sampleBuffers, scheduler);
    metal.start();
    expect(startSpy).toHaveBeenCalledOnce();
    expect(tickCb).not.toBeNull();

    (tickCb as (() => void) | null)?.();
    expect(env.getStartedSources()).toBeGreaterThan(0);

    metal.stop();
    expect(stopSpy).toHaveBeenCalledOnce();

    metal.dispose();
    expect(disposeSpy).toHaveBeenCalledOnce();
  });

  it("ensures every song arrangement section has exact 64-step (4-bar) riff and lead grids", () => {
    for (const section of [...STANDARD_ARRANGEMENT, ...BOSS_ARRANGEMENT]) {
      expect(section.riff.length).toBe(64);
      expect(section.lead.length).toBe(64);
    }
  });
});
