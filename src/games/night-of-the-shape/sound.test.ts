import { describe, expect, it } from "vitest";
import { createFakeAudioContext } from "../../../tests/helpers/fakeAudioContext.ts";
import { StalkerSoundPlayer } from "./sound.ts";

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
