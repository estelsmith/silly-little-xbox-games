import { afterEach, describe, expect, it, vi } from "vitest";
import { DigSoundPlayer } from "./sound.ts";

interface FakeAudioParam {
  value: number;
  setValueAtTime: ReturnType<typeof vi.fn>;
  cancelScheduledValues: ReturnType<typeof vi.fn>;
  exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  linearRampToValueAtTime: ReturnType<typeof vi.fn>;
}

function createFakeAudioContext(initialState: AudioContextState = "running"): {
  ctx: AudioContext;
  setState: (state: AudioContextState) => void;
  closeSpy: ReturnType<typeof vi.fn>;
  resumeSpy: ReturnType<typeof vi.fn>;
  oscillators: {
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    onended: (() => void) | null;
  }[];
  sources: {
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    onended: (() => void) | null;
  }[];
  filters: {
    frequency: FakeAudioParam;
    disconnect: ReturnType<typeof vi.fn>;
  }[];
  gains: {
    gain: FakeAudioParam;
    disconnect: ReturnType<typeof vi.fn>;
  }[];
} {
  const closeSpy = vi.fn().mockResolvedValue(undefined);
  const resumeSpy = vi.fn().mockResolvedValue(undefined);
  const oscillators: {
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    onended: (() => void) | null;
  }[] = [];
  const sources: {
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    onended: (() => void) | null;
  }[] = [];
  const filters: {
    frequency: FakeAudioParam;
    disconnect: ReturnType<typeof vi.fn>;
  }[] = [];
  const gains: {
    gain: FakeAudioParam;
    disconnect: ReturnType<typeof vi.fn>;
  }[] = [];

  const makeParam = (initialValue = 1): FakeAudioParam => ({
    value: initialValue,
    setValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
  });

  const baseMs = Date.now();
  const ctxObj = {
    state: initialState,
    get currentTime() {
      return 1.0 + (Date.now() - baseMs) / 1000;
    },
    sampleRate: 44100,
    destination: {},
    resume: resumeSpy,
    close: closeSpy,
    createBuffer: (_ch: number, len: number, sr: number) => ({
      sampleRate: sr,
      getChannelData: () => new Float32Array(len),
    }),
    createBufferSource: () => {
      const node = {
        buffer: null as unknown,
        loop: false,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null as (() => void) | null,
      };
      sources.push(node);
      return node;
    },
    createOscillator: () => {
      const node = {
        type: "sine",
        frequency: makeParam(440),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null as (() => void) | null,
      };
      oscillators.push(node);
      return node;
    },
    createGain: () => {
      const node = {
        gain: makeParam(0.55),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      gains.push(node);
      return node;
    },
    createBiquadFilter: () => {
      const node = {
        type: "lowpass",
        frequency: makeParam(1950),
        Q: makeParam(0.65),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      filters.push(node);
      return node;
    },
  };

  return {
    ctx: ctxObj as unknown as AudioContext,
    setState: (state: AudioContextState) => {
      ctxObj.state = state;
    },
    closeSpy,
    resumeSpy,
    oscillators,
    sources,
    filters,
    gains,
  };
}

describe("DigSoundPlayer", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("reuses a shared AudioContext, skips one-shots while suspended, plays when running, and never closes the shared context", async () => {
    const fake = createFakeAudioContext("suspended");
    const player = new DigSoundPlayer(() => fake.ctx);

    // While suspended, one-shot SFX trigger resume once (guarded by resumePending) and schedule zero nodes
    player.playDig(4);
    player.playHardClink();
    player.playLoot(200);
    player.playSellOrUpgrade();
    player.playExplosion();
    player.playPipeZap();
    player.playLampClick();
    player.playVictory();

    expect(fake.resumeSpy).toHaveBeenCalledTimes(1);
    expect(fake.oscillators.length).toBe(0);
    expect(fake.sources.length).toBe(0);

    // Let pending resume promise settle, then transition context to running
    await Promise.resolve();
    fake.setState("running");

    player.playDig(4);
    player.playHardClink();
    player.playLoot(200);
    player.playLoot(80);
    player.playLoot(20);
    player.playSellOrUpgrade();
    player.playExplosion();
    player.playPipeZap();
    player.playLampClick();
    player.playVictory();

    expect(fake.oscillators.length).toBeGreaterThan(10);
    expect(fake.sources.length).toBeGreaterThanOrEqual(2);

    // Trigger onended callbacks to verify clean disconnection
    for (const osc of fake.oscillators) {
      osc.onended?.();
      expect(osc.disconnect).toHaveBeenCalled();
    }
    for (const src of fake.sources) {
      src.onended?.();
      expect(src.disconnect).toHaveBeenCalled();
    }

    // Jetpack loop start + stop clears onended before stopping/disconnecting
    const filtersBeforeJet = fake.filters.length;
    player.setJetpackLoop(true);
    player.setJetpackLoop(true); // idempotent
    expect(fake.filters.length).toBe(filtersBeforeJet + 1);
    const jetSrc = fake.sources[fake.sources.length - 1];
    const jetFilter = fake.filters[fake.filters.length - 1];
    expect(jetSrc?.onended).not.toBeNull();
    player.setJetpackLoop(false);
    expect(jetSrc?.onended).toBeNull();
    expect(jetFilter?.disconnect).toHaveBeenCalledTimes(1);

    player.dispose();
    // Shared AudioContext MUST NOT be closed!
    expect(fake.closeSpy).not.toHaveBeenCalled();
  });

  it("never switches from ownedCtx to sharedCtx mid-session, ignores closed contexts, and throttles resume()", () => {
    const originalAudioCtx = globalThis.AudioContext;
    try {
      const ownedFake = createFakeAudioContext("running");
      const lateSharedFake = createFakeAudioContext("running");
      let shared: AudioContext | null = null;

      Object.defineProperty(globalThis, "AudioContext", {
        configurable: true,
        value: function OwnedCtx() {
          return ownedFake.ctx;
        },
      });

      const player = new DigSoundPlayer(() => shared);
      player.playLampClick();
      expect(ownedFake.oscillators.length).toBe(1);

      // Even if getSharedContext later returns a context, player sticks to ownedCtx (no InvalidAccessError)
      shared = lateSharedFake.ctx;
      player.playLampClick();
      expect(ownedFake.oscillators.length).toBe(2);
      expect(lateSharedFake.oscillators.length).toBe(0);

      // Closed context returns null safely
      ownedFake.setState("closed");
      player.playLampClick();
      expect(ownedFake.oscillators.length).toBe(2);

      player.dispose();
      expect(ownedFake.closeSpy).toHaveBeenCalledTimes(1);
      expect(lateSharedFake.closeSpy).not.toHaveBeenCalled();

      // Pending resume promise prevents resume() spam across repeated ticks
      const deferred: { resolve: (() => void) | null } = { resolve: null };
      const pendingFake = createFakeAudioContext("suspended");
      pendingFake.resumeSpy.mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            deferred.resolve = resolve;
          }),
      );
      const pendingPlayer = new DigSoundPlayer(() => pendingFake.ctx);
      pendingPlayer.playDig(1);
      pendingPlayer.playDig(2);
      pendingPlayer.playHardClink();
      expect(pendingFake.resumeSpy).toHaveBeenCalledTimes(1);
      deferred.resolve?.();
      pendingPlayer.dispose();
    } finally {
      Object.defineProperty(globalThis, "AudioContext", {
        configurable: true,
        value: originalAudioCtx,
      });
    }
  });

  it("plays soft relaxing gameplay music, adapts low-pass cutoff by depth, and cleans up on pause/dispose", () => {
    vi.useFakeTimers();
    const fake = createFakeAudioContext("running");
    const player = new DigSoundPlayer(() => fake.ctx);

    // Start music at surface depth -> schedules initial beat-1 chord + bass + melody immediately
    player.setMusicState(true, 0);
    const oscsAfterBarStart = fake.oscillators.length;
    expect(oscsAfterBarStart).toBeGreaterThanOrEqual(5);
    expect(fake.filters.length).toBe(1);

    // Advance across multiple eighth-note steps (including beatStep 6 pickup & next bar)
    vi.advanceTimersByTime(395 * 8);
    expect(fake.oscillators.length).toBeGreaterThan(oscsAfterBarStart + 4);

    // Trigger onended on all scheduled music oscillators -> every node disconnects cleanly
    for (const osc of fake.oscillators) {
      osc.onended?.();
      expect(osc.disconnect).toHaveBeenCalled();
    }

    // Descending deeper updates low-pass filter cutoff smoothly
    player.setMusicState(true, 22);

    // Pausing stops further scheduled steps
    const countBeforePause = fake.oscillators.length;
    player.setMusicState(false, 22);
    vi.advanceTimersByTime(395 * 4);
    expect(fake.oscillators.length).toBe(countBeforePause);

    // Disposing disconnects the music filter and never closes the shared context
    player.dispose();
    expect(fake.filters[0]?.disconnect).toHaveBeenCalled();
    expect(fake.closeSpy).not.toHaveBeenCalled();
  });

  it("skips music timer & ramps while AudioContext is suspended, restarts on resume, and skips ramps in dispose()", async () => {
    vi.useFakeTimers();
    const fake = createFakeAudioContext("suspended");
    let resolveResume: () => void = () => {};
    fake.resumeSpy.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveResume = () => {
            fake.setState("running");
            resolve();
          };
        }),
    );
    const player = new DigSoundPlayer(() => fake.ctx);

    // Initially suspended: calling setMusicState triggers resume() without creating bus/timer synchronously
    player.setMusicState(true, 0);
    vi.advanceTimersByTime(395 * 4);
    expect(fake.resumeSpy).toHaveBeenCalledTimes(1);
    expect(fake.gains.length).toBe(0);
    expect(fake.filters.length).toBe(0);
    expect(fake.oscillators.length).toBe(0);

    // Once ctx.resume() resolves (context is now "running"), scheduler restarts and anchors bus ramp
    const resumeTime = fake.ctx.currentTime;
    resolveResume();
    await Promise.resolve();
    await Promise.resolve();
    const musicBus = fake.gains[0];
    expect(musicBus).toBeDefined();
    expect(musicBus?.gain.cancelScheduledValues).toHaveBeenCalledWith(resumeTime);
    expect(musicBus?.gain.setValueAtTime).toHaveBeenCalledWith(0.55, resumeTime);
    expect(musicBus?.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.55, resumeTime + 0.25);
    expect(fake.oscillators.length).toBeGreaterThanOrEqual(5);

    // Depth change anchors filter frequency ramp before ramping
    const musicFilter = fake.filters[0];
    const cutoffCallTime = fake.ctx.currentTime;
    player.setMusicState(true, 28);
    expect(musicFilter?.frequency.cancelScheduledValues).toHaveBeenCalledWith(cutoffCallTime);
    expect(musicFilter?.frequency.setValueAtTime).toHaveBeenCalledWith(1950, cutoffCallTime);
    expect(musicFilter?.frequency.linearRampToValueAtTime).toHaveBeenCalledWith(
      820,
      cutoffCallTime + 0.25,
    );

    // Pausing anchors bus gain ramp before fading down
    const pauseCallTime = fake.ctx.currentTime;
    player.setMusicState(false, 28);
    expect(musicBus?.gain.linearRampToValueAtTime).toHaveBeenCalledWith(
      0.0001,
      pauseCallTime + 0.18,
    );

    // dispose() must NOT schedule another rampParam() call
    const rampCallsBeforeDispose = musicBus?.gain.linearRampToValueAtTime.mock.calls.length ?? 0;
    player.dispose();
    expect(musicBus?.gain.linearRampToValueAtTime.mock.calls.length).toBe(rampCallsBeforeDispose);
  });

  it("gates jetpack loop and music filter cutoff ramps on AudioContext running state", () => {
    const fake = createFakeAudioContext("suspended");
    const player = new DigSoundPlayer(() => fake.ctx);

    player.setJetpackLoop(true);
    expect(fake.sources.length).toBe(0);

    // While suspended, setMusicState creates zero nodes and schedules zero ramps
    player.setMusicState(true, 0);
    player.setMusicState(true, 28);
    expect(fake.filters.length).toBe(0);
    expect(fake.gains.length).toBe(0);

    fake.setState("running");
    player.setJetpackLoop(true);
    expect(fake.sources.length).toBe(1);

    // Transitioning to running starts music bus and updates filter cutoff cleanly
    player.setMusicState(true, 28);
    const musicFilter = fake.filters[fake.filters.length - 1];
    expect(musicFilter).toBeDefined();
    expect(musicFilter?.frequency.linearRampToValueAtTime).toHaveBeenCalledTimes(1);

    player.dispose();
  });

  it("safely no-ops when AudioContext is unavailable and closes an owned fallback context", () => {
    const originalAudioCtx = globalThis.AudioContext;
    try {
      Object.defineProperty(globalThis, "AudioContext", {
        configurable: true,
        value: undefined,
      });
      const silent = new DigSoundPlayer(() => null);
      silent.playDig(0);
      silent.setJetpackLoop(true);
      silent.dispose();

      const fake = createFakeAudioContext("running");
      Object.defineProperty(globalThis, "AudioContext", {
        configurable: true,
        value: function OwnedCtx() {
          return fake.ctx;
        },
      });
      const owned = new DigSoundPlayer(() => null);
      owned.playLampClick();
      owned.dispose();
      expect(fake.closeSpy).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(globalThis, "AudioContext", {
        configurable: true,
        value: originalAudioCtx,
      });
    }
  });
});
