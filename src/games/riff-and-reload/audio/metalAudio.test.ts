import { describe, expect, it, vi } from "vitest";
import { BOSS_ARRANGEMENT, STANDARD_ARRANGEMENT } from "./arrangements.ts";
import { BEAT_DURATION_SEC, MetalAudioEngine, STEP_DURATION_SEC } from "./metalAudio.ts";
import { ALL_METAL_SAMPLE_IDS, MetalSampleBank, type MetalSampleId } from "./sampleBank.ts";
import { WorkerLookaheadScheduler, type LookaheadScheduler } from "./workerScheduler.ts";

interface MockAudioEnv {
  context: AudioContext;
  advanceTime: (sec: number) => void;
  triggerAllEnded: () => void;
  getStartedSources: () => number;
  getDisconnectCount: () => number;
  closeSpy: ReturnType<typeof vi.fn>;
  createGainSpy: ReturnType<typeof vi.fn>;
  createBufferSourceSpy: ReturnType<typeof vi.fn>;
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
    value: 1,
    setValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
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

  const createGainSpy = vi.fn(() => ({ ...makeNode(), gain: makeParam() }));
  const createBufferSourceSpy = vi.fn(() => {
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
    decodeAudioData: vi.fn(() => Promise.resolve(dummyBuffer)),
    createGain: createGainSpy,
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
    createBufferSource: createBufferSourceSpy,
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
    createGainSpy,
    createBufferSourceSpy,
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
      metal.playAssaultRifleShot(true);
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
      metal.playBeatHit(4);
      metal.playAmpArc();
      metal.playFlameVent();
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
    metal.playAssaultRifleShot(true);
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
    metal.playBeatHit(1);
    metal.playBeatHit(4);
    metal.playAmpArc();
    metal.playFlameVent();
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

  it("ensures every song arrangement section has exact 64-step (4-bar) riff, lead, and harmony grids", () => {
    expect(STANDARD_ARRANGEMENT.length).toBeGreaterThanOrEqual(12);
    expect(BOSS_ARRANGEMENT.length).toBeGreaterThanOrEqual(6);
    for (const section of [...STANDARD_ARRANGEMENT, ...BOSS_ARRANGEMENT]) {
      expect(section.riff.length).toBe(64);
      expect(section.lead.length).toBe(64);
      if (section.leadHarmony) {
        expect(section.leadHarmony.length).toBe(64);
      }
    }
  });

  it("cycles through the full multi-movement suite, preserves position across pause/boss transitions, and resets cleanly", () => {
    const env = createMockWebAudio();
    const metal = new MetalAudioEngine(() => env.context, env.sampleBuffers);

    metal.setIntensity(0.8);
    metal.start();

    // Advance across all 14 sections of STANDARD_ARRANGEMENT plus wrap into Pass 2
    const seenStandard = new Set<string>([metal.currentSectionId]);
    const totalStandardSteps = STANDARD_ARRANGEMENT.length * 64 + 64;
    for (let i = 0; i < totalStandardSteps; i += 1) {
      env.advanceTime(STEP_DURATION_SEC);
      metal.schedulePendingSteps();
      seenStandard.add(metal.currentSectionId);
    }
    expect(seenStandard.has("tribal-interlude")).toBe(true);
    expect(seenStandard.has("modulated-riff-e")).toBe(true);
    expect(seenStandard.has("harmony-duel-solo")).toBe(true);
    expect(seenStandard.has("chug-stomp-bridge")).toBe(true);
    expect(seenStandard.has("climax-chorus")).toBe(true);
    expect(seenStandard.has("outro-thrash-drive")).toBe(true);

    // Pause and resume preserves current section instead of rewinding to verse-thrash
    const sectionBeforePause = metal.currentSectionId;
    expect(sectionBeforePause).not.toBe("verse-thrash");
    metal.stop();
    metal.start();
    expect(metal.currentSectionId).toBe(sectionBeforePause);

    // Boss wave starts at breakdown-heavy, plays through boss sections, and advances standard suite on exit
    metal.setBossMode(true);
    expect(metal.currentSectionId).toBe("breakdown-heavy");
    for (let i = 0; i < 64; i += 1) {
      env.advanceTime(STEP_DURATION_SEC);
      metal.schedulePendingSteps();
    }
    expect(metal.currentSectionId).toBe("boss-blitz-riff");

    metal.setBossMode(false);
    expect(metal.currentSectionId).not.toBe(sectionBeforePause);

    // Explicit resetArrangement returns cleanly to the opening verse
    metal.resetArrangement();
    expect(metal.currentSectionId).toBe("verse-thrash");

    metal.dispose();
  });

  it("does not close a borrowed shared AudioContext on dispose", () => {
    const env = createMockWebAudio();
    const metal = new MetalAudioEngine(() => env.context, env.sampleBuffers, undefined, false);
    metal.start();
    metal.setIntensity(0.5);
    // Repeated identical setIntensity calls are skipped without error
    metal.setIntensity(0.5);
    metal.dispose();
    expect(env.closeSpy).not.toHaveBeenCalled();
  });

  it("drives ticks via Web Worker when available, terminates on stop, and falls back cleanly on error or CSP block", () => {
    const originalWorker = globalThis.Worker;
    const postMessageSpy = vi.fn();
    const terminateSpy = vi.fn();
    let onMessageHandler: (() => void) | null = null;
    let onErrorHandler: (() => void) | null = null;
    let constructedCount = 0;

    class MockWorker {
      constructor() {
        constructedCount += 1;
      }
      set onmessage(cb: (() => void) | null) {
        onMessageHandler = cb;
      }
      get onmessage(): (() => void) | null {
        return onMessageHandler;
      }
      set onerror(cb: (() => void) | null) {
        onErrorHandler = cb;
      }
      get onerror(): (() => void) | null {
        return onErrorHandler;
      }
      postMessage = postMessageSpy;
      terminate = terminateSpy;
    }

    Object.defineProperty(globalThis, "Worker", { configurable: true, value: MockWorker });
    vi.useFakeTimers();
    try {
      const scheduler = new WorkerLookaheadScheduler(25);
      const tickSpy = vi.fn();
      scheduler.start(tickSpy);
      expect(constructedCount).toBe(1);
      expect(postMessageSpy).toHaveBeenCalledWith({ type: "start", intervalMs: 25 });

      (onMessageHandler as (() => void) | null)?.();
      expect(tickSpy).toHaveBeenCalledOnce();

      // stop() posts stop while keeping the idle worker alive; dispose() clears handlers and terminates
      scheduler.stop();
      expect(postMessageSpy).toHaveBeenCalledWith({ type: "stop" });
      expect(terminateSpy).toHaveBeenCalledTimes(0);

      // Restarting reuses the existing worker; worker.onerror falls back to setInterval
      scheduler.start(tickSpy);
      expect(constructedCount).toBe(1);
      (onErrorHandler as (() => void) | null)?.();
      expect(terminateSpy).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(60);
      expect(tickSpy.mock.calls.length).toBeGreaterThanOrEqual(3);

      scheduler.dispose();
    } finally {
      vi.useRealTimers();
      Object.defineProperty(globalThis, "Worker", { configurable: true, value: originalWorker });
    }

    // Fallback path when Worker constructor throws
    Object.defineProperty(globalThis, "Worker", {
      configurable: true,
      value: vi.fn(() => {
        throw new Error("Blocked by CSP");
      }),
    });
    vi.useFakeTimers();
    try {
      const fallback = new WorkerLookaheadScheduler(25);
      const tickSpy = vi.fn();
      fallback.start(tickSpy);
      vi.advanceTimersByTime(60);
      expect(tickSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
      fallback.dispose();
    } finally {
      vi.useRealTimers();
      Object.defineProperty(globalThis, "Worker", { configurable: true, value: originalWorker });
    }
  });

  it("throttles high-frequency combat SFX bursts within their cooldown window", () => {
    const env = createMockWebAudio();
    const metal = new MetalAudioEngine(() => env.context, env.sampleBuffers);

    // Rapid enemy hit burst at the exact same timestamp only fires once
    const beforeHits = env.getStartedSources();
    for (let i = 0; i < 6; i += 1) {
      metal.playEnemyHit();
    }
    const afterBurstHits = env.getStartedSources();
    expect(afterBurstHits - beforeHits).toBe(2); // 1 tone + 1 noise

    // Advancing past 35ms allows the next hit SFX
    env.advanceTime(0.04);
    metal.playEnemyHit();
    expect(env.getStartedSources() - afterBurstHits).toBe(2);

    // Same throttling for playEnemyDeath and playShieldBlock
    const beforeDeaths = env.getStartedSources();
    metal.playEnemyDeath();
    metal.playEnemyDeath();
    metal.playEnemyDeath();
    expect(env.getStartedSources() - beforeDeaths).toBe(2);

    const beforeBlocks = env.getStartedSources();
    metal.playShieldBlock();
    metal.playShieldBlock();
    expect(env.getStartedSources() - beforeBlocks).toBe(2);

    env.advanceTime(0.05);
    const afterCooldown = env.getStartedSources();
    metal.playEnemyDeath();
    metal.playShieldBlock();
    expect(env.getStartedSources() - afterCooldown).toBe(4);
  });

  it("wraps getBeatPhase positively during lookahead when currentTime < beatAnchorTime", () => {
    const env = createMockWebAudio();
    const metal = new MetalAudioEngine(() => env.context, env.sampleBuffers);
    metal.start();

    // Tick the scheduler at 25ms cadence until ~0.10s before beat 1 (BEAT_DURATION_SEC ~ 0.405s)
    // so lookahead schedules step 4 (setting beatAnchorTime = BEAT_DURATION_SEC > currentTime).
    metal.schedulePendingSteps();
    while (env.context.currentTime < BEAT_DURATION_SEC - 0.1) {
      env.advanceTime(0.025);
      metal.schedulePendingSteps();
    }

    const phaseBeforeBeat = metal.getBeatPhase();
    expect(phaseBeforeBeat).toBeGreaterThan(0.65);
    expect(phaseBeforeBeat).toBeLessThan(0.85);
    expect(metal.isOnBeat(0.15)).toBe(false);

    // Advancing closer to the upcoming beat (~0.025s before downbeat) enters the beat window
    env.advanceTime(0.075);
    const phaseNearBeat = metal.getBeatPhase();
    expect(phaseNearBeat).toBeGreaterThan(0.88);
    expect(metal.isOnBeat(0.15)).toBe(true);

    metal.dispose();
  });

  it("smoothly fades musicDuckBus to 0 on stop() and restores to 1 on start(), and drops lead guitar in guitarDropBars", () => {
    const env = createMockWebAudio();
    const uniqueLeadBuf = {
      length: 4410,
      sampleRate: 44100,
      duration: 0.1,
      numberOfChannels: 2,
      getChannelData: () => new Float32Array(4410),
    } as unknown as AudioBuffer;
    const buffers = new Map<MetalSampleId, AudioBuffer>(env.sampleBuffers);
    buffers.set("gtr_lead_e4", uniqueLeadBuf);
    buffers.set("gtr_lead_d5", uniqueLeadBuf);
    const metal = new MetalAudioEngine(() => env.context, buffers);

    metal.start();
    // createGain calls in ensureContext(): [0]=sfx, [1]=musicMaster, [2]=musicDuck
    const musicDuckNode = env.createGainSpy.mock.results[2]?.value as {
      gain: {
        cancelScheduledValues: ReturnType<typeof vi.fn>;
        setValueAtTime: ReturnType<typeof vi.fn>;
        linearRampToValueAtTime: ReturnType<typeof vi.fn>;
      };
    };
    expect(musicDuckNode).toBeDefined();

    musicDuckNode.gain.linearRampToValueAtTime.mockClear();
    musicDuckNode.gain.setValueAtTime.mockClear();
    metal.stop();
    expect(musicDuckNode.gain.cancelScheduledValues).toHaveBeenCalled();
    expect(musicDuckNode.gain.linearRampToValueAtTime).toHaveBeenCalledWith(
      0,
      env.context.currentTime + 0.02,
    );

    musicDuckNode.gain.setValueAtTime.mockClear();
    metal.start();
    expect(musicDuckNode.gain.setValueAtTime).toHaveBeenCalledWith(1, env.context.currentTime);

    // Advance to tribal-interlude (which has guitarDropBars: [0, 1]) with overdrive enabled
    metal.setOverdrive(true);
    metal.setIntensity(1);
    while (metal.currentSectionId !== "tribal-interlude") {
      env.advanceTime(STEP_DURATION_SEC);
      metal.schedulePendingSteps();
    }
    // Verify no lead guitar samples are triggered during bar 0 (steps 0..15) of tribal-interlude
    const startIdx = env.createBufferSourceSpy.mock.results.length;
    for (let i = 0; i < 16; i += 1) {
      env.advanceTime(STEP_DURATION_SEC);
      metal.schedulePendingSteps();
    }
    const bar0Sources = env.createBufferSourceSpy.mock.results
      .slice(startIdx)
      .map((r) => (r.value as { buffer: AudioBuffer | null }).buffer);
    expect(bar0Sources.includes(uniqueLeadBuf)).toBe(false);

    metal.dispose();
  });

  it("retries partial MetalSampleBank decode failures on subsequent load() calls", async () => {
    const env = createMockWebAudio();
    const originalFetch = globalThis.fetch;
    let failFirstWave = true;
    globalThis.fetch = vi.fn(() => {
      if (failFirstWave) {
        return Promise.resolve({ ok: false } as Response);
      }
      return Promise.resolve({
        ok: true,
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(16)),
      } as Response);
    });
    try {
      const bank = new MetalSampleBank();
      await bank.load(env.context);
      expect(bank.loadedCount).toBe(0);

      // Because loadingPromise cleared on partial failure, a retry succeeds
      failFirstWave = false;
      await bank.load(env.context);
      expect(bank.loadedCount).toBe(ALL_METAL_SAMPLE_IDS.length);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("suppresses all SFX when AudioContext is suspended and resets the graph when closed", () => {
    let state: AudioContextState = "suspended";
    const env = createMockWebAudio();
    Object.defineProperty(env.context, "state", {
      configurable: true,
      get: () => state,
    });

    const metal = new MetalAudioEngine(() => env.context, env.sampleBuffers);

    // Suspended context must NOT allocate or start any SFX sources
    metal.playPistolShot(true);
    metal.playShotgunBlast(true);
    metal.playSmgShot();
    metal.playAssaultRifleShot(true);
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
    metal.playBeatHit(3);
    metal.playAmpArc();
    metal.playFlameVent();
    expect(env.getStartedSources()).toBe(0);

    // Once running, SFX play normally
    state = "running";
    metal.playPistolShot(false);
    expect(env.getStartedSources()).toBeGreaterThan(0);

    // Transitioning to closed resets the graph cleanly and suppresses subsequent calls
    const countBeforeClose = env.getStartedSources();
    state = "closed";
    metal.playPistolShot(false);
    expect(env.getStartedSources()).toBe(countBeforeClose);

    metal.dispose();
  });

  it("disconnects finalLimiter on suspendOutput() while preserving sample cache and reconnects on start()", () => {
    const env = createMockWebAudio();
    const metal = new MetalAudioEngine(() => env.context, env.sampleBuffers, undefined, false);

    metal.start();
    const limiterCalls = (
      env.context.createDynamicsCompressor as unknown as ReturnType<typeof vi.fn>
    ).mock.results;
    const finalLimiter = limiterCalls[0]?.value as {
      connect: ReturnType<typeof vi.fn>;
      disconnect: ReturnType<typeof vi.fn>;
    };
    expect(finalLimiter.connect).toHaveBeenCalledTimes(1);

    metal.suspendOutput();
    expect(finalLimiter.disconnect).toHaveBeenCalledTimes(1);
    expect(env.closeSpy).not.toHaveBeenCalled();

    // Restarting reconnects finalLimiter and still plays cached samples
    metal.start();
    expect(finalLimiter.connect).toHaveBeenCalledTimes(2);
    const beforeSteps = env.getStartedSources();
    metal.schedulePendingSteps();
    expect(env.getStartedSources()).toBeGreaterThan(beforeSteps);

    metal.dispose();
  });

  it("clears worker handlers before terminate() and avoids recreating failed workers", () => {
    const originalWorker = globalThis.Worker;
    let constructedCount = 0;
    const workers: {
      onmessage: (() => void) | null;
      onerror: (() => void) | null;
      terminate: ReturnType<typeof vi.fn>;
      postMessage: ReturnType<typeof vi.fn>;
      handlersClearedOnTerminate: boolean;
    }[] = [];

    class TrackingWorker {
      onmessage: (() => void) | null = null;
      onerror: (() => void) | null = null;
      postMessage = vi.fn();
      handlersClearedOnTerminate = false;
      terminate = vi.fn(() => {
        this.handlersClearedOnTerminate = this.onmessage === null && this.onerror === null;
      });
      constructor() {
        constructedCount += 1;
        workers.push(this);
      }
    }

    Object.defineProperty(globalThis, "Worker", { configurable: true, value: TrackingWorker });
    vi.useFakeTimers();
    try {
      const scheduler = new WorkerLookaheadScheduler(25);
      const tickSpy = vi.fn();
      scheduler.start(tickSpy);
      expect(constructedCount).toBe(1);

      // stop() keeps idle worker alive; dispose() clears handlers before terminate()
      scheduler.stop();
      expect(workers[0]?.handlersClearedOnTerminate).toBe(false);
      scheduler.dispose();
      expect(workers[0]?.handlersClearedOnTerminate).toBe(true);

      // Restarting creates worker #2, which errors -> clears handlers, sets workerFailed, falls back
      scheduler.start(tickSpy);
      expect(constructedCount).toBe(2);
      workers[1]?.onerror?.();
      expect(workers[1]?.handlersClearedOnTerminate).toBe(true);

      // After failure, stop() + start() must NOT construct another broken worker
      scheduler.stop();
      scheduler.start(tickSpy);
      expect(constructedCount).toBe(2);
      vi.advanceTimersByTime(60);
      expect(tickSpy.mock.calls.length).toBeGreaterThanOrEqual(2);

      scheduler.dispose();
    } finally {
      vi.useRealTimers();
      Object.defineProperty(globalThis, "Worker", { configurable: true, value: originalWorker });
    }
  });

  it("gates stop() ramp on running state, guards explosion/flameVent throttles across context resets, and reconnects finalLimiter in getRunningContext()", () => {
    let state: AudioContextState = "running";
    let env = createMockWebAudio();
    const bindState = (target: AudioContext): void => {
      Object.defineProperty(target, "state", {
        configurable: true,
        get: () => state,
      });
    };
    bindState(env.context);

    const metal = new MetalAudioEngine(() => env.context, env.sampleBuffers, undefined, false);
    metal.start();

    // 1. stop() must NOT schedule gain ramps while AudioContext is suspended
    const musicDuckNode = env.createGainSpy.mock.results[2]?.value as {
      gain: {
        linearRampToValueAtTime: ReturnType<typeof vi.fn>;
        setValueAtTime: ReturnType<typeof vi.fn>;
      };
    };
    musicDuckNode.gain.linearRampToValueAtTime.mockClear();
    state = "suspended";
    metal.stop();
    expect(musicDuckNode.gain.linearRampToValueAtTime).not.toHaveBeenCalled();

    // 2. suspendOutput() disconnects finalLimiter; getRunningContext() reconnects it for SFX
    state = "running";
    const limiterCalls = (
      env.context.createDynamicsCompressor as unknown as ReturnType<typeof vi.fn>
    ).mock.results;
    const finalLimiter = limiterCalls[0]?.value as {
      connect: ReturnType<typeof vi.fn>;
      disconnect: ReturnType<typeof vi.fn>;
    };
    metal.suspendOutput();
    expect(finalLimiter.disconnect).toHaveBeenCalledTimes(1);
    const connectCountBeforeSfx = finalLimiter.connect.mock.calls.length;
    metal.playPistolShot(false);
    expect(finalLimiter.connect).toHaveBeenCalledTimes(connectCountBeforeSfx + 1);

    // 3. playGrenadeExplosion() and playFlameVent() work at t=0, throttle within 40ms, and recover after closed context reset
    const beforeBoom = env.getStartedSources();
    metal.playGrenadeExplosion();
    metal.playGrenadeExplosion(); // throttled at same t=0
    expect(env.getStartedSources() - beforeBoom).toBe(3);

    const beforeVent = env.getStartedSources();
    metal.playFlameVent();
    metal.playFlameVent(); // throttled at same t=0
    expect(env.getStartedSources() - beforeVent).toBe(2);

    // Advance time, then simulate closed context + brand-new context starting back at t=0
    env.advanceTime(5.0);
    metal.playGrenadeExplosion();
    metal.playFlameVent();
    state = "closed";
    metal.playPistolShot(false); // triggers resetAudioGraph()

    env = createMockWebAudio();
    state = "running";
    bindState(env.context);
    metal.playGrenadeExplosion();
    metal.playFlameVent();
    expect(env.getStartedSources()).toBe(5);

    metal.dispose();
  });
});
