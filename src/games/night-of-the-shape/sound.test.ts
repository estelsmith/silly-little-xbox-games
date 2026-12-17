import { describe, expect, it, vi } from "vitest";
import { StalkerSoundPlayer } from "./sound.ts";

interface MockOscillator {
  type: OscillatorType;
  frequency: {
    setValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
    linearRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  onended: (() => void) | null;
}

function createFakeAudioContext(state: AudioContextState = "running") {
  const oscillators: MockOscillator[] = [];
  const close = vi.fn().mockResolvedValue(undefined);
  const resume = vi.fn().mockResolvedValue(undefined);
  const destination = {} as AudioDestinationNode;

  const ctx = {
    state,
    currentTime: 1.0,
    sampleRate: 44100,
    destination,
    close,
    resume,
    createGain: () => ({
      gain: {
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
      disconnect: vi.fn(),
    }),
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
    createBufferSource: () => ({
      buffer: null,
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      onended: null,
    }),
    createOscillator: () => {
      const osc: MockOscillator = {
        type: "sine",
        frequency: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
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

  return { ctx, oscillators, close, resume };
}

describe("StalkerSoundPlayer", () => {
  it("plays slash, hit, kill, spotted, footsteps, and victory SFX when running without closing shared context", () => {
    const fake = createFakeAudioContext("running");
    const player = new StalkerSoundPlayer(() => fake.ctx);

    player.playSlash();
    player.playHit(false, false);
    player.playHit(true, true);
    player.playSpotted();
    player.playFootstep(false);
    player.playFootstep(true);
    player.playEvilTierUp(2);
    player.playEvilTierUp(3);
    player.playEvilTierDown();
    player.playFuseSabotage();
    player.playVictory();
    player.setAtmosphere(true, 0.8, true);

    expect(fake.oscillators.length).toBeGreaterThanOrEqual(8);

    // Trigger onended cleanup on one oscillator to verify disconnect wiring
    const firstOsc = fake.oscillators[0];
    firstOsc?.onended?.();
    expect(firstOsc?.disconnect).toHaveBeenCalled();

    player.setAtmosphere(false, 0, false);
    player.dispose();
    // Shared context must NEVER be closed by the game
    expect(fake.close).not.toHaveBeenCalled();
  });

  it("gates SFX when AudioContext is suspended and triggers resume safely", () => {
    const fake = createFakeAudioContext("suspended");
    const player = new StalkerSoundPlayer(() => fake.ctx);

    player.playSlash();
    player.playHit(true, false);
    expect(fake.resume).toHaveBeenCalled();
    expect(fake.oscillators).toHaveLength(0);

    player.dispose();
  });
});
