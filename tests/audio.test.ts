import { describe, expect, it, vi } from "vitest";
import { UiSoundPlayer, type AudioContextLike } from "../src/shared/audio.ts";

function createMockAudioContext(): {
  context: AudioContextLike;
  oscillatorsStarted: number;
  closeSpy: ReturnType<typeof vi.fn>;
} {
  const tracker = { oscillatorsStarted: 0 };
  const closeSpy = vi.fn(() => Promise.resolve());

  const context: AudioContextLike = {
    state: "running",
    currentTime: 0,
    destination: {} as AudioDestinationNode,
    resume: vi.fn(() => Promise.resolve()),
    close: closeSpy,
    createOscillator: vi.fn(() => {
      return {
        type: "sine",
        frequency: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        start: vi.fn(() => {
          tracker.oscillatorsStarted += 1;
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

  return {
    context,
    closeSpy,
    get oscillatorsStarted() {
      return tracker.oscillatorsStarted;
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

    player.dispose();
    expect(mock.closeSpy).toHaveBeenCalledOnce();
  });
});
