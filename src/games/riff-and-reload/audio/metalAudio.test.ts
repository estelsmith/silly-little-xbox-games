import { describe, expect, it, vi } from "vitest";
import {
  BEAT_DURATION_SEC,
  createAsymmetricAmpCurve,
  MetalAudioEngine,
  STEP_DURATION_SEC,
} from "./metalAudio.ts";
import {
  computeTargetTier,
  CORE_RIFF_MASK,
  DROP_D_ROOT_HZ,
  evaluateRiffStep,
} from "./riffEngine.ts";
import type { LookaheadScheduler } from "./workerScheduler.ts";

interface MockAudioEnv {
  context: AudioContext;
  advanceTime: (sec: number) => void;
  triggerAllEnded: () => void;
  getStartedSources: () => number;
  getDisconnectCount: () => number;
  waveShapers: { curve: Float32Array | null; oversample: OverSampleType }[];
  closeSpy: ReturnType<typeof vi.fn>;
}

function createMockWebAudio(): MockAudioEnv {
  let currentTime = 0;
  let startedSources = 0;
  let disconnectCount = 0;
  const closeSpy = vi.fn(() => Promise.resolve());
  const endedHandlers: (() => void)[] = [];
  const waveShapers: { curve: Float32Array | null; oversample: OverSampleType }[] = [];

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
    createBiquadFilter: vi.fn(() => ({
      ...makeNode(),
      type: "lowpass",
      frequency: makeParam(),
      Q: makeParam(),
      gain: makeParam(),
    })),
    createWaveShaper: vi.fn(() => {
      const shaper = {
        ...makeNode(),
        curve: null as Float32Array | null,
        oversample: "none" as OverSampleType,
      };
      waveShapers.push(shaper);
      return shaper;
    }),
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
    waveShapers,
    closeSpy,
  };
}

function createManualScheduler(): {
  scheduler: LookaheadScheduler;
  tick: () => void;
  startSpy: ReturnType<typeof vi.fn>;
  stopSpy: ReturnType<typeof vi.fn>;
  disposeSpy: ReturnType<typeof vi.fn>;
} {
  let cb: (() => void) | null = null;
  const startSpy = vi.fn((onTick: () => void) => {
    cb = onTick;
  });
  const stopSpy = vi.fn(() => {
    cb = null;
  });
  const disposeSpy = vi.fn(() => {
    cb = null;
  });
  return {
    scheduler: { start: startSpy, stop: stopSpy, dispose: disposeSpy },
    tick: () => {
      cb?.();
    },
    startSpy,
    stopSpy,
    disposeSpy,
  };
}

describe("DOOM / Death Metal DSP Synth Engine", () => {
  it("handles full lifecycle cleanly when AudioContext is unavailable", () => {
    const manual = createManualScheduler();
    const metal = new MetalAudioEngine(() => null, manual.scheduler);
    expect(() => {
      metal.setIntensity(0.8);
      metal.setBossMode(true);
      metal.setOverdrive(true);
      metal.start();
      manual.tick();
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
    expect(manual.disposeSpy).toHaveBeenCalledOnce();
  });

  it("generates an asymmetric tanh amp curve centered cleanly at 0 without DC offset", () => {
    const curve = createAsymmetricAmpCurve(7.5);
    expect(curve.length % 2).toBe(1);
    const mid = Math.floor(curve.length / 2);
    expect(curve[mid]).toBe(0);
    // Asymmetric clipping: positive side drives slightly harder than negative side
    expect(Math.abs(curve[mid + 20] ?? 0)).toBeGreaterThan(Math.abs(curve[mid - 20] ?? 0));
    expect(curve[curve.length - 1]).toBeLessThanOrEqual(1);
    expect(curve[0]).toBeGreaterThanOrEqual(-1);
  });

  it("escalates deterministically across the 4 intensity tiers via the 16-step riff mask", () => {
    expect(computeTargetTier(0.1, false, false)).toBe(0);
    expect(computeTargetTier(0.45, false, false)).toBe(1);
    expect(computeTargetTier(0.75, false, false)).toBe(2);
    expect(computeTargetTier(0.9, false, false)).toBe(3);
    expect(computeTargetTier(0.0, true, false)).toBe(3);
    expect(computeTargetTier(0.0, false, true)).toBe(3);

    // Tier 0: sparse syncopated mask, palm-muted root only (no fifth), half-time snare on step 8
    const t0Active = evaluateRiffStep(0, 0, false);
    const t0Rest = evaluateRiffStep(1, 0, false);
    const t0Snare = evaluateRiffStep(8, 0, false);
    expect(CORE_RIFF_MASK[0]).toBe(1);
    expect(CORE_RIFF_MASK[1]).toBe(0);
    expect(t0Active.guitar?.includeFifth).toBe(false);
    expect(t0Active.guitar?.palmMute).toBe(true);
    expect(t0Active.guitar?.freq).toBeCloseTo(DROP_D_ROOT_HZ, 2);
    expect(t0Rest.guitar).toBeNull();
    expect(t0Snare.drums.snare).toBe(true);
    expect(evaluateRiffStep(4, 0, false).drums.snare).toBe(false);

    // Tier 1: unmutes fifth for power chords, opens filter on accents, snare on beats 2 & 4
    const t1Open = evaluateRiffStep(0, 1, false);
    expect(t1Open.guitar?.includeFifth).toBe(true);
    expect(t1Open.guitar?.palmMute).toBe(false);
    expect(evaluateRiffStep(4, 1, false).drums.snare).toBe(true);
    expect(evaluateRiffStep(12, 1, false).drums.snare).toBe(true);

    // Tier 2: fills mask 0s with continuous 16th-note palm-muted chugs + 16th-note double kicks
    const t2Fill = evaluateRiffStep(1, 2, false);
    expect(t2Fill.guitar).not.toBeNull();
    expect(t2Fill.guitar?.palmMute).toBe(true);
    expect(t2Fill.drums.kick).toBe(true);
    expect(t2Fill.lead).toBeNull();

    // Tier 3: activates octave-higher harmonized Phrygian Dominant lead layer
    const t3Lead = evaluateRiffStep(0, 3, false);
    expect(t3Lead.lead).not.toBeNull();
    expect(t3Lead.lead?.freq).toBeGreaterThanOrEqual(DROP_D_ROOT_HZ * 4 - 0.1);
    expect(t3Lead.lead?.harmonyFreq).toBeGreaterThan(t3Lead.lead?.freq ?? 0);

    // Boss Mode alternates crushing half-time breakdown (bars 0-1) with double-kick chaos (bars 2-3)
    const bossBreakdownSnare = evaluateRiffStep(8, 3, true);
    const bossChaosKick = evaluateRiffStep(33, 3, true);
    expect(bossBreakdownSnare.drums.snare).toBe(true);
    expect(bossChaosKick.drums.kick).toBe(true);
  });

  it("quantizes intensity tier shifts to 2-bar (32-step) boundaries, configures 4x oversampled DSP, and cleans up nodes", () => {
    const env = createMockWebAudio();
    const manual = createManualScheduler();
    const metal = new MetalAudioEngine(() => env.context, manual.scheduler);

    metal.setIntensity(0.1);
    metal.start();
    expect(manual.startSpy).toHaveBeenCalledOnce();
    expect(metal.currentTier).toBe(0);

    // Verify 4x oversampled WaveShapers are created for guitar & lead DSP chains
    expect(env.waveShapers.some((s) => s.oversample === "4x")).toBe(true);

    // Schedule first step (step 0) at Tier 0
    manual.tick();
    expect(env.getStartedSources()).toBeGreaterThan(0);

    // Beat phase tracking at 160 BPM
    expect(metal.isOnBeat(0.2)).toBe(true);
    env.advanceTime(BEAT_DURATION_SEC * 0.5);
    expect(metal.isOnBeat(0.15)).toBe(false);
    expect(metal.getBeatPhase()).toBeCloseTo(0.5, 1);

    // Escalate to Tier 3 mid-phrase: active tier must stay quantized until the 2-bar (32-step) boundary!
    metal.setIntensity(0.95);
    metal.setOverdrive(true);
    env.advanceTime(STEP_DURATION_SEC * 2);
    manual.tick();
    expect(metal.currentTier).toBe(0);

    // Advance past step 32 (2-bar boundary) -> active tier shifts cleanly to Tier 3
    for (let i = 0; i < 36; i += 1) {
      env.advanceTime(STEP_DURATION_SEC);
      manual.tick();
    }
    expect(metal.currentTier).toBe(3);

    // Trigger combat SFX
    const beforeSfx = env.getStartedSources();
    metal.playPistolShot(true);
    metal.playShotgunBlast(true);
    metal.playSmgShot();
    metal.playRailgunBlast();
    metal.playDash();
    metal.playReloadPerfect();
    metal.playAmpShockwave();
    metal.playGrenadeExplosion();
    metal.playBossIntro();
    expect(env.getStartedSources()).toBeGreaterThan(beforeSfx + 10);

    env.triggerAllEnded();
    expect(env.getDisconnectCount()).toBeGreaterThan(0);

    metal.dispose();
    expect(manual.disposeSpy).toHaveBeenCalledOnce();
    expect(env.closeSpy).toHaveBeenCalledOnce();
  });
});
