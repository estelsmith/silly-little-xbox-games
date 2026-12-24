import { describe, expect, it, vi } from "vitest";
import {
  acquireAudioContext,
  disconnectOnEnded,
  subscribeVisibilityChange,
  UiSoundPlayer,
  WebAudioLookaheadScheduler,
  type AudioContextLike,
} from "../src/shared/audio.ts";

function createMockAudioContext(): {
  context: AudioContextLike;
  oscillatorsStarted: number;
  disconnectCount: number;
  triggerAllEnded: () => void;
  closeSpy: ReturnType<typeof vi.fn>;
} {
  const tracker = { oscillatorsStarted: 0, disconnectCount: 0 };
  const closeSpy = vi.fn(() => Promise.resolve());
  const createdOscillators: { onended: (() => void) | null }[] = [];

  const context: AudioContextLike = {
    state: "running",
    currentTime: 0,
    destination: {} as AudioDestinationNode,
    resume: vi.fn(() => Promise.resolve()),
    close: closeSpy,
    createOscillator: vi.fn(() => {
      const osc = {
        type: "sine",
        onended: null as (() => void) | null,
        frequency: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(() => {
          tracker.disconnectCount += 1;
        }),
        start: vi.fn(() => {
          tracker.oscillatorsStarted += 1;
        }),
        stop: vi.fn(),
      };
      createdOscillators.push(osc);
      return osc as unknown as OscillatorNode;
    }),
    createGain: vi.fn(() => {
      return {
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(() => {
          tracker.disconnectCount += 1;
        }),
      } as unknown as GainNode;
    }),
  };

  return {
    context,
    closeSpy,
    triggerAllEnded: () => {
      for (const osc of createdOscillators) {
        osc.onended?.();
      }
    },
    get oscillatorsStarted() {
      return tracker.oscillatorsStarted;
    },
    get disconnectCount() {
      return tracker.disconnectCount;
    },
  };
}

describe("UiSoundPlayer", () => {
  it("no-ops safely when AudioContext is unavailable", () => {
    const player = new UiSoundPlayer(() => null);
    expect(() => {
      player.playMove();
      player.playConfirm();
      player.playBack();
      player.dispose();
    }).not.toThrow();
  });

  it("synthesizes move and confirm tones", () => {
    const mock = createMockAudioContext();
    const player = new UiSoundPlayer(() => mock.context);

    player.playMove();
    expect(mock.oscillatorsStarted).toBe(1);

    player.playConfirm();
    expect(mock.oscillatorsStarted).toBe(3);

    player.playBack();
    expect(mock.oscillatorsStarted).toBe(5);

    player.unlock();
    expect(mock.oscillatorsStarted).toBe(6);

    // Subsequent unlock calls once running should not allocate extra oscillators
    player.unlock();
    player.unlock();
    expect(mock.oscillatorsStarted).toBe(6);
    expect(player.isUnlocked).toBe(true);

    mock.triggerAllEnded();
    expect(mock.disconnectCount).toBe(12);

    player.dispose();
    expect(player.isUnlocked).toBe(false);
    expect(mock.closeSpy).toHaveBeenCalledOnce();
  });

  it("handles rejected AudioContext.resume() without throwing", async () => {
    const rejectedContext: AudioContextLike = {
      state: "suspended",
      currentTime: 0,
      destination: {} as AudioDestinationNode,
      resume: vi.fn(() => Promise.reject(new Error("Autoplay blocked"))),
      close: vi.fn(() => Promise.resolve()),
      createOscillator: vi.fn(() => ({
        type: "sine",
        onended: null,
        frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      })) as unknown as () => OscillatorNode,
      createGain: vi.fn(() => ({
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      })) as unknown as () => GainNode,
    };

    const player = new UiSoundPlayer(() => rejectedContext);
    expect(() => {
      player.playMove();
      player.unlock();
    }).not.toThrow();
    await Promise.resolve();
  });

  it("drops stale UI tones when AudioContext is suspended instead of queuing a burst on resume", async () => {
    const resumeHolder: { resolve: (() => void) | null } = { resolve: null };
    let started = 0;
    let state: string = "suspended";

    const resumeSpy = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resumeHolder.resolve = () => {
            state = "running";
            resolve();
          };
        }),
    );

    const suspendedContext: AudioContextLike = {
      get state() {
        return state;
      },
      currentTime: 0,
      destination: {} as AudioDestinationNode,
      resume: resumeSpy,
      close: vi.fn(() => Promise.resolve()),
      createOscillator: vi.fn(() => {
        return {
          type: "triangle",
          onended: null,
          frequency: {
            setValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(() => {
            started += 1;
          }),
          stop: vi.fn(),
        } as unknown as OscillatorNode;
      }),
      createGain: vi.fn(() => {
        return {
          gain: {
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
        } as unknown as GainNode;
      }),
    };

    const player = new UiSoundPlayer(() => suspendedContext);
    // Repeated tones while suspended trigger resume once and drop stale sounds
    player.playMove();
    player.playMove();
    player.playConfirm();
    expect(started).toBe(0);
    expect(resumeSpy).toHaveBeenCalledOnce();

    // Calling unlock() while resume is still pending does not allocate extra priming oscillators
    player.unlock();
    expect(started).toBe(0);

    resumeHolder.resolve?.();
    await Promise.resolve();
    await Promise.resolve();
    // Stale queued sounds were dropped rather than bursting after resume
    expect(started).toBe(0);

    // Once running, new sounds play immediately
    player.playMove();
    expect(started).toBe(1);
  });

  it("avoids allocating redundant priming oscillators when unlock() is called repeatedly while resume is pending", async () => {
    const resumeHolder: { resolve: (() => void) | null } = { resolve: null };
    let started = 0;
    let state: string = "suspended";

    const resumeSpy = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resumeHolder.resolve = () => {
            state = "running";
            resolve();
          };
        }),
    );

    const suspendedContext: AudioContextLike = {
      get state() {
        return state;
      },
      currentTime: 0,
      destination: {} as AudioDestinationNode,
      resume: resumeSpy,
      close: vi.fn(() => Promise.resolve()),
      createOscillator: vi.fn(() => {
        return {
          type: "sine",
          onended: null,
          frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(() => {
            started += 1;
          }),
          stop: vi.fn(),
        } as unknown as OscillatorNode;
      }),
      createGain: vi.fn(() => {
        return {
          gain: {
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
        } as unknown as GainNode;
      }),
    };

    const player = new UiSoundPlayer(() => suspendedContext);
    player.unlock();
    player.unlock();
    player.unlock();
    // Never allocates suspended oscillators while autoplay/resume is still pending
    expect(started).toBe(0);
    expect(resumeSpy).toHaveBeenCalledOnce();

    resumeHolder.resolve?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(player.isUnlocked).toBe(true);
  });

  it("replays first-gesture confirm chime when resume() resolves quickly after unlock()", async () => {
    const resumeHolder: { resolve: (() => void) | null } = { resolve: null };
    let started = 0;
    let state: string = "suspended";

    const resumeSpy = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resumeHolder.resolve = () => {
            state = "running";
            resolve();
          };
        }),
    );

    const suspendedContext: AudioContextLike = {
      get state() {
        return state;
      },
      currentTime: 0,
      destination: {} as AudioDestinationNode,
      resume: resumeSpy,
      close: vi.fn(() => Promise.resolve()),
      createOscillator: vi.fn(() => {
        return {
          type: "sine",
          onended: null,
          frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(() => {
            started += 1;
          }),
          stop: vi.fn(),
        } as unknown as OscillatorNode;
      }),
      createGain: vi.fn(() => {
        return {
          gain: {
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
        } as unknown as GainNode;
      }),
    };

    const player = new UiSoundPlayer(() => suspendedContext);
    player.unlock();
    player.playConfirm();
    expect(started).toBe(0);

    resumeHolder.resolve?.();
    await Promise.resolve();
    await Promise.resolve();
    // Both oscillators of the confirm chime played once resume resolved
    expect(started).toBe(2);
    player.dispose();
  });

  it("suspends and resumes shared AudioContext on document visibilitychange and unsubscribes on dispose", () => {
    let hidden = false;
    const listeners = new Set<() => void>();
    const fakeDocument = {
      get hidden() {
        return hidden;
      },
      get visibilityState() {
        return hidden ? "hidden" : "visible";
      },
      addEventListener: vi.fn((event: string, fn: () => void) => {
        if (event === "visibilitychange") {
          listeners.add(fn);
        }
      }),
      removeEventListener: vi.fn((event: string, fn: () => void) => {
        if (event === "visibilitychange") {
          listeners.delete(fn);
        }
      }),
    };
    vi.stubGlobal("document", fakeDocument);
    try {
      let state = "running";
      const suspendSpy = vi.fn(() => {
        state = "suspended";
        return Promise.resolve();
      });
      const resumeSpy = vi.fn(() => {
        state = "running";
        return Promise.resolve();
      });
      const ctx: AudioContextLike = {
        get state() {
          return state;
        },
        currentTime: 0,
        destination: {} as AudioDestinationNode,
        resume: resumeSpy,
        suspend: suspendSpy,
        close: vi.fn(() => Promise.resolve()),
        createOscillator: vi.fn(() => ({
          type: "sine",
          onended: null,
          frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        })) as unknown as () => OscillatorNode,
        createGain: vi.fn(() => ({
          gain: {
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
        })) as unknown as () => GainNode,
      };

      const player = new UiSoundPlayer(() => ctx);
      player.unlock();
      expect(fakeDocument.addEventListener).toHaveBeenCalledWith(
        "visibilitychange",
        expect.any(Function),
      );

      hidden = true;
      for (const fn of listeners) fn();
      expect(suspendSpy).toHaveBeenCalledOnce();

      hidden = false;
      for (const fn of listeners) fn();
      expect(resumeSpy).toHaveBeenCalledOnce();

      player.dispose();
      expect(fakeDocument.removeEventListener).toHaveBeenCalledWith(
        "visibilitychange",
        expect.any(Function),
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("shared Web Audio lifecycle helpers", () => {
  it("disconnects all transient audio nodes and clears onended", () => {
    const srcDisconnect = vi.fn();
    const gainDisconnect = vi.fn();
    const source = {
      onended: null as (() => void) | null,
      disconnect: srcDisconnect,
    } as unknown as AudioScheduledSourceNode;
    const gain = { disconnect: gainDisconnect } as unknown as AudioNode;

    disconnectOnEnded(source, [source, gain]);
    expect(typeof source.onended).toBe("function");

    (source.onended as () => void)();
    expect(source.onended).toBeNull();
    expect(srcDisconnect).toHaveBeenCalledOnce();
    expect(gainDisconnect).toHaveBeenCalledOnce();
  });

  it("acquires either shared unowned AudioContext or owned browser fallback", () => {
    const fakeShared = {} as AudioContext;
    expect(acquireAudioContext(() => fakeShared)).toEqual({ context: fakeShared, owned: false });
    expect(acquireAudioContext(() => null)).toBeNull();
    // Without window in Node environment, returns null safely
    expect(acquireAudioContext()).toBeNull();

    const created = { tag: "owned" } as unknown as AudioContext;
    const fakeCtor = vi.fn(function () {
      return created;
    });
    vi.stubGlobal("window", { AudioContext: fakeCtor });
    try {
      expect(acquireAudioContext()).toEqual({ context: created, owned: true });
      expect(fakeCtor).toHaveBeenCalledOnce();

      vi.stubGlobal("window", {
        AudioContext: vi.fn(() => {
          throw new Error("Audio unavailable");
        }),
      });
      expect(acquireAudioContext()).toBeNull();

      vi.stubGlobal("window", {});
      expect(acquireAudioContext()).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("subscribes and idempotently unsubscribes document visibilitychange", () => {
    // Without document in Node environment, returns a safe no-op unsubscribe
    const noopUnsub = subscribeVisibilityChange(vi.fn());
    expect(() => {
      noopUnsub();
    }).not.toThrow();

    let hidden = false;
    const listeners = new Set<() => void>();
    const fakeDocument = {
      get hidden() {
        return hidden;
      },
      get visibilityState() {
        return hidden ? "hidden" : "visible";
      },
      addEventListener: vi.fn((event: string, fn: () => void) => {
        if (event === "visibilitychange") {
          listeners.add(fn);
        }
      }),
      removeEventListener: vi.fn((event: string, fn: () => void) => {
        if (event === "visibilitychange") {
          listeners.delete(fn);
        }
      }),
    };
    vi.stubGlobal("document", fakeDocument);
    const onChange = vi.fn();
    const unsubscribe = subscribeVisibilityChange(onChange);
    try {
      hidden = true;
      for (const fn of listeners) fn();
      expect(onChange).toHaveBeenLastCalledWith(true);

      hidden = false;
      for (const fn of listeners) fn();
      expect(onChange).toHaveBeenLastCalledWith(false);

      unsubscribe();
      unsubscribe(); // idempotent
      expect(fakeDocument.removeEventListener).toHaveBeenCalledOnce();
      hidden = true;
      for (const fn of listeners) fn();
      expect(onChange).toHaveBeenCalledTimes(2);
    } finally {
      unsubscribe();
      vi.unstubAllGlobals();
    }
  });

  it("schedules Web Audio lookahead steps only while running and resets cleanly", () => {
    vi.useFakeTimers();
    try {
      let state: AudioContextState = "suspended";
      let now = 0;
      const fakeCtx = {
        get state() {
          return state;
        },
        get currentTime() {
          return now;
        },
      } as unknown as AudioContext;

      const steps: { time: number; index: number }[] = [];
      const scheduler = new WebAudioLookaheadScheduler({
        tickMs: 40,
        lookaheadSec: 0.1,
        stepDurationSec: 0.15,
        loopSteps: 4,
        onStep: (_ctx, time, index) => {
          steps.push({ time, index });
        },
      });

      scheduler.start(fakeCtx);
      expect(scheduler.isRunning).toBe(true);
      vi.advanceTimersByTime(80);
      expect(steps).toHaveLength(0);

      state = "running";
      now = 1.0;
      vi.advanceTimersByTime(40);
      expect(steps).toEqual([{ time: 1.01, index: 0 }]);

      now = 1.1;
      vi.advanceTimersByTime(40);
      expect(steps).toEqual([
        { time: 1.01, index: 0 },
        { time: 1.16, index: 1 },
      ]);

      scheduler.stop();
      expect(scheduler.isRunning).toBe(false);
      scheduler.reset();
      expect(scheduler.currentStepIndex).toBe(0);
      // Clearing ctx in reset() ensures manual pump() after reset does not schedule steps
      now = 2.0;
      scheduler.pump();
      expect(steps).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
