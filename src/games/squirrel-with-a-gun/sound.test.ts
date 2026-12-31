import { describe, expect, it, vi } from "vitest";
import { createFakeAudioContext } from "../../../tests/helpers/fakeAudioContext.ts";
import { SquirrelSoundPlayer } from "./sound.ts";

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
    expect(fake.gains[0]?.disconnect).toHaveBeenCalledTimes(1);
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
