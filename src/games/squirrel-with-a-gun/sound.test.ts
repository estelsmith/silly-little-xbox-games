import { describe, expect, it, vi } from "vitest";
import { SquirrelSoundPlayer } from "./sound.ts";

interface MockOscillator {
  type: OscillatorType;
  frequency: {
    setValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  onended: (() => void) | null;
}

function createFakeAudioContext(state: AudioContextState = "running") {
  const oscillators: MockOscillator[] = [];
  const masterGains: { disconnect: ReturnType<typeof vi.fn> }[] = [];
  const close = vi.fn().mockResolvedValue(undefined);
  const resume = vi.fn().mockResolvedValue(undefined);
  const destination = {} as AudioDestinationNode;

  const ctx = {
    state,
    currentTime: 2.0,
    sampleRate: 44100,
    destination,
    close,
    resume,
    createGain: () => {
      const node = {
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      masterGains.push(node);
      return node;
    },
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

  return { ctx, oscillators, masterGains, close, resume };
}

describe("SquirrelSoundPlayer", () => {
  it("plays all weapon, combat, pickup, and outcome SFX when running and never closes shared context", () => {
    const fake = createFakeAudioContext("running");
    const player = new SquirrelSoundPlayer(() => fake.ctx);

    player.playWeaponFire("pistol");
    player.playWeaponFire("smg");
    player.playWeaponFire("shotgun");
    player.playWeaponFire("rocket");
    player.playExplosion();
    player.playBite();
    player.playReloadStart();
    player.playReloadComplete();
    player.playAcornPickup(false);
    player.playAcornPickup(true);
    player.playUmbrellaBounce();
    player.playTakedownStart();
    player.playTakedownImpact();
    player.playAgentAlert();
    player.playAgentHit(false);
    player.playAgentHit(true);
    player.playPlayerDamaged();
    player.playJump();
    player.playDash();
    player.playTargetHit(false);
    player.playTargetHit(true);
    player.playSlideWhoosh(false);
    player.playSlideWhoosh(true);
    player.playLavaSizzle();
    player.playWaterSplash();
    player.playTankCannon();
    player.playTankStun();
    player.playTankHatchHit(false);
    player.playTankHatchHit(true);
    player.playTankDefeated();
    player.playVictory();
    player.playDefeat();

    expect(fake.oscillators.length).toBeGreaterThanOrEqual(45);

    const firstOsc = fake.oscillators[0];
    firstOsc?.onended?.();
    expect(firstOsc?.disconnect).toHaveBeenCalled();

    player.dispose();
    // Idempotent second dispose
    player.dispose();
    expect(fake.masterGains[0]?.disconnect).toHaveBeenCalledTimes(1);
    expect(fake.close).not.toHaveBeenCalled();

    // No new SFX scheduled after dispose
    const countAfterDispose = fake.oscillators.length;
    player.playWeaponFire("pistol");
    expect(fake.oscillators.length).toBe(countAfterDispose);
  });

  it("gates SFX when AudioContext is suspended and calls resume safely", () => {
    const fake = createFakeAudioContext("suspended");
    const player = new SquirrelSoundPlayer(() => fake.ctx);

    player.playWeaponFire("shotgun");
    player.playExplosion();
    player.playAcornPickup(true);

    expect(fake.resume).toHaveBeenCalled();
    expect(fake.oscillators).toHaveLength(0);
    player.dispose();
  });

  it("handles unavailable AudioContext gracefully and closes owned fallback context", () => {
    const player = new SquirrelSoundPlayer(() => null);
    expect(() => {
      player.playWeaponFire("pistol");
      player.playTakedownImpact();
      player.dispose();
    }).not.toThrow();

    // Owned fallback context created via window.AudioContext must be closed on dispose
    const fake = createFakeAudioContext("running");
    const prevWindow = globalThis.window;
    Object.defineProperty(globalThis, "window", {
      value: {
        AudioContext: vi.fn(function MockAudioContext() {
          return fake.ctx;
        }),
      },
      configurable: true,
    });
    try {
      const ownedPlayer = new SquirrelSoundPlayer();
      ownedPlayer.playJump();
      expect(fake.oscillators.length).toBeGreaterThan(0);
      ownedPlayer.dispose();
      expect(fake.close).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(globalThis, "window", {
        value: prevWindow,
        configurable: true,
      });
    }
  });
});
