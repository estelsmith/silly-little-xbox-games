import { describe, expect, it, vi } from "vitest";
import { MetalAudioEngine } from "../src/games/riff-and-reload/audio/metalAudio.ts";
import { UiSoundPlayer, type AudioContextLike } from "../src/shared/audio.ts";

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

  it("handles MetalAudioEngine lifecycle cleanly without AudioContext", () => {
    const metal = new MetalAudioEngine();
    expect(() => {
      metal.setIntensity(0.8);
      metal.start();
      metal.playPistolShot();
      metal.playEnemyHit();
      metal.playGrenadeExplosion();
      metal.stop();
      metal.dispose();
    }).not.toThrow();
  });

  it("waits for resume before playing when AudioContext is suspended", async () => {
    const resumeHolder: { resolve: (() => void) | null } = { resolve: null };
    let started = 0;

    const suspendedContext: AudioContextLike = {
      state: "suspended",
      currentTime: 0,
      destination: {} as AudioDestinationNode,
      resume: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            resumeHolder.resolve = resolve;
          }),
      ),
      close: vi.fn(() => Promise.resolve()),
      createOscillator: vi.fn(() => {
        return {
          type: "triangle",
          frequency: {
            setValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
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
        } as unknown as GainNode;
      }),
    };

    const player = new UiSoundPlayer(() => suspendedContext);
    player.playMove();
    expect(started).toBe(0);

    resumeHolder.resolve?.();
    await Promise.resolve();
    expect(started).toBe(1);
  });
});
