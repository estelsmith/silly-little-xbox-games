import { describe, expect, it } from "vitest";
import { createEmptyActionMap, type InputAction, type InputSnapshot } from "../../shared/input.ts";
import {
  BACKPACK_TIERS,
  BATTERY_TIERS,
  BEDROCK_DEPTH,
  CHARGER_PAD_POS,
  DIG_HALF_EXTENT,
  DYNAMITE_COST,
  DYNAMITE_FUSE_SECONDS,
  HEADLAMP_COST,
  JETPACK_TIERS,
  LAMP_COST,
  MAX_FALL_SPEED,
  MAX_FLIGHT_HEIGHT,
  MAX_PLACED_LAMPS,
  PLAYER_JUMP_SPEED,
  SHED_TERMINAL_POS,
  SHOVEL_TIERS,
  UTILITY_PIPE_SPECS,
  VICTORY_VAULT_DEPTH,
} from "./config.ts";
import { DigSimulation } from "./simulation.ts";

function makeInput(
  overrides: Partial<{
    held: Partial<Record<InputAction, boolean>>;
    justPressed: Partial<Record<InputAction, boolean>>;
    moveX: number;
    moveY: number;
    aimX: number;
    aimY: number;
    gamepadConnected: boolean;
  }> = {},
): InputSnapshot {
  return {
    held: { ...createEmptyActionMap(), ...overrides.held },
    justPressed: { ...createEmptyActionMap(), ...overrides.justPressed },
    moveX: overrides.moveX ?? 0,
    moveY: overrides.moveY ?? 0,
    aimX: overrides.aimX ?? 0,
    aimY: overrides.aimY ?? 0,
    gamepadConnected: overrides.gamepadConnected ?? false,
  };
}

describe("DigSimulation", () => {
  it("supports first-person movement, gamepad look, mouse look, jumping and jetpack flight", () => {
    const sim = new DigSimulation(12345, null, false);
    // Clear startup action guard
    sim.update(1 / 60, makeInput());
    sim.update(1 / 60, makeInput());

    const startZ = sim.playerZ;
    // Move forward (W => moveY = -1)
    for (let i = 0; i < 20; i += 1) {
      sim.update(1 / 60, makeInput({ moveY: -1 }));
    }
    expect(sim.playerZ).toBeGreaterThan(startZ + 0.5);

    // Gamepad right stick look & mouse look
    const startYaw = sim.yaw;
    sim.update(0.1, makeInput({ aimX: 1, aimY: -0.5 }));
    expect(sim.yaw).toBeGreaterThan(startYaw);
    const afterStickPitch = sim.pitch;
    sim.applyMouseLook(100, -50);
    expect(sim.pitch).toBeGreaterThan(afterStickPitch);

    // Jump (A) lifts player off ground; holding Jetpack (LT / triggerLeft) drains battery & climbs
    const batBefore = sim.battery;
    sim.update(1 / 60, makeInput({ justPressed: { actionPrimary: true } }));
    expect(sim.grounded).toBe(false);
    for (let i = 0; i < 30; i += 1) {
      sim.update(1 / 60, makeInput({ held: { triggerLeft: true } }));
    }
    expect(sim.playerY).toBeGreaterThan(0.5);
    expect(sim.battery).toBeLessThan(batBefore);
    expect(sim.jetpackActive).toBe(true);

    // Sustained top-tier jetpack flight caps cleanly below the cloud layer
    sim.jetpackTierIdx = JETPACK_TIERS.length - 1;
    sim.battery = 1000;
    for (let i = 0; i < 240; i += 1) {
      sim.update(1 / 60, makeInput({ held: { triggerLeft: true } }));
    }
    expect(sim.playerY).toBeLessThanOrEqual(MAX_FLIGHT_HEIGHT);
    expect(sim.playerY).toBeGreaterThan(MAX_FLIGHT_HEIGHT - 0.5);
  });

  it("digs earth, drains battery, uncovers and auto-collects buried loot, and respects backpack cap", () => {
    const sim = new DigSimulation(8112026, null, false);
    sim.update(1 / 60, makeInput());
    sim.update(1 / 60, makeInput());

    // Position over the dig zone looking straight down
    sim.playerX = 0.4;
    sim.playerY = 0;
    sim.playerZ = 0.2;
    sim.pitch = -1.35;
    sim.update(1 / 60, makeInput());

    const batStart = sim.battery;
    // Dig multiple scoops straight down
    for (let i = 0; i < 40; i += 1) {
      sim.update(0.05, makeInput({ held: { triggerRight: true } }));
    }

    expect(sim.stats.totalDirtDug).toBeGreaterThan(0);
    expect(sim.battery).toBeLessThan(batStart);
    expect(sim.getPlayerDepth()).toBeGreaterThan(0.3);
    expect(sim.backpack.length).toBeGreaterThan(0);

    // Fill backpack to cap and verify extra revealed item isn't collected
    const cap = sim.getBackpackTier().capacity;
    while (sim.backpack.length < cap) {
      const sample = sim.lootItems[0];
      if (sample) sim.backpack.push(sample.def);
    }
    const extra = sim.lootItems.find((item) => !item.collected && item.def.shape !== "vault");
    expect(extra).toBeDefined();
    if (extra) {
      extra.revealed = true;
      sim.playerX = extra.pos.x;
      sim.playerY = extra.pos.y;
      sim.playerZ = extra.pos.z;
      sim.update(1 / 60, makeInput());
      expect(extra.collected).toBe(false);
    }
  });

  it("opens the Shed Shop, sells loot, buys upgrades & consumables, and recharges on the Solar Pad", () => {
    const sim = new DigSimulation(8112026, null, false);
    sim.update(1 / 60, makeInput());
    sim.update(1 / 60, makeInput());

    // Add loot to backpack and drain some battery
    const firstLoot = sim.lootItems[0];
    expect(firstLoot).toBeDefined();
    if (firstLoot) {
      sim.backpack.push(firstLoot.def);
    }
    sim.battery = 30;

    // Stand on Solar Charger Pad -> recharges battery
    sim.playerX = CHARGER_PAD_POS.x;
    sim.playerY = 0;
    sim.playerZ = CHARGER_PAD_POS.z;
    sim.update(0.5, makeInput());
    expect(sim.onChargerPad).toBe(true);
    expect(sim.battery).toBeGreaterThan(50);

    // Move to Shed Shop terminal: LT (Jetpack) does NOT open shop, only X (actionSecondary) does
    sim.playerX = SHED_TERMINAL_POS.x + 0.5;
    sim.playerY = 0;
    sim.playerZ = SHED_TERMINAL_POS.z;
    sim.update(1 / 60, makeInput());
    expect(sim.nearShop).toBe(true);

    sim.update(1 / 60, makeInput({ justPressed: { triggerLeft: true } }));
    expect(sim.mode).toBe("playing");

    sim.update(1 / 60, makeInput({ justPressed: { actionSecondary: true } }));
    expect(sim.mode).toBe("shop");

    // Clear 2-frame shop action guard before confirming sell
    sim.update(1 / 60, makeInput());
    sim.update(1 / 60, makeInput());
    // Confirm selected item (index 0 = Sell Backpack Loot)
    sim.update(1 / 60, makeInput({ justPressed: { confirm: true } }));
    expect(sim.backpack.length).toBe(0);
    expect(sim.cash).toBeGreaterThan(0);

    // Give enough cash to test all upgrades & consumables
    sim.cash = 5000;
    expect(sim.activateShopItem("shovel")).toBe(true);
    expect(sim.shovelTierIdx).toBe(1);
    expect(sim.getShovelTier().name).toBe(SHOVEL_TIERS[1]?.name);

    expect(sim.activateShopItem("battery")).toBe(true);
    expect(sim.getBatteryTier().capacity).toBe(BATTERY_TIERS[1]?.capacity);

    expect(sim.activateShopItem("backpack")).toBe(true);
    expect(sim.getBackpackTier().capacity).toBe(BACKPACK_TIERS[1]?.capacity);

    expect(sim.activateShopItem("jetpack")).toBe(true);
    expect(sim.getJetpackTier().name).toBe(JETPACK_TIERS[1]?.name);

    // Headlamp starts unowned/off; buying it costs $200, enables it, and prevents re-buying
    expect(sim.headlampOwned).toBe(false);
    expect(sim.headlampEnabled).toBe(false);
    const cashBeforeHeadlamp = sim.cash;
    expect(sim.activateShopItem("headlamp")).toBe(true);
    expect(sim.headlampOwned).toBe(true);
    expect(sim.headlampEnabled).toBe(true);
    expect(sim.cash).toBe(cashBeforeHeadlamp - HEADLAMP_COST);
    expect(sim.activateShopItem("headlamp")).toBe(false);

    const dynBefore = sim.dynamite;
    const cashBeforeDyn = sim.cash;
    expect(sim.activateShopItem("dynamite")).toBe(true);
    expect(sim.dynamite).toBe(dynBefore + 1);
    expect(sim.cash).toBe(cashBeforeDyn - DYNAMITE_COST);

    const lampBefore = sim.lamps;
    const cashBeforeLamp = sim.cash;
    expect(sim.activateShopItem("lamp")).toBe(true);
    expect(sim.lamps).toBe(lampBefore + 1);
    expect(sim.cash).toBe(cashBeforeLamp - LAMP_COST);

    // Navigate menu with down/up and close with cancel
    const prevIdx = sim.shopSelectedIndex;
    sim.update(1 / 60, makeInput({ justPressed: { down: true } }));
    expect(sim.shopSelectedIndex).toBe((prevIdx + 1) % sim.getShopItems().length);
    sim.update(1 / 60, makeInput({ justPressed: { cancel: true } }));
    expect(sim.mode).toBe("playing");
  });

  it("places Glow Lamps, throws & detonates Dynamite, and triggers Utility Pipe gags", () => {
    const sim = new DigSimulation(8112026, null, false);
    sim.update(1 / 60, makeInput());
    sim.update(1 / 60, makeInput());

    // Aim at ground inside dig zone and place a Glow Lamp (LB / Shift)
    sim.playerX = 0;
    sim.playerY = 0;
    sim.playerZ = 0;
    sim.pitch = -1.2;
    sim.update(1 / 60, makeInput());
    const lampsBefore = sim.lamps;
    sim.update(1 / 60, makeInput({ justPressed: { bumperLeft: true } }));
    expect(sim.lamps).toBe(lampsBefore - 1);
    expect(sim.placedLamps.length).toBe(1);

    // Placing more than MAX_PLACED_LAMPS recycles the oldest lamp so memory stays bounded
    sim.lamps = MAX_PLACED_LAMPS + 3;
    const firstLampId = sim.placedLamps[0]?.id;
    for (let i = 0; i < MAX_PLACED_LAMPS + 2; i += 1) {
      sim.update(1 / 60, makeInput({ justPressed: { bumperLeft: true } }));
    }
    expect(sim.placedLamps.length).toBe(MAX_PLACED_LAMPS);
    expect(sim.placedLamps.some((l) => l.id === firstLampId)).toBe(false);

    // Throw Dynamite (RB / F) and step past fuse duration to detonate
    const dynBefore = sim.dynamite;
    sim.update(1 / 60, makeInput({ justPressed: { bumperRight: true } }));
    expect(sim.dynamite).toBe(dynBefore - 1);
    expect(sim.activeDynamite.length).toBe(1);

    for (let i = 0; i < 30; i += 1) {
      sim.update(DYNAMITE_FUSE_SECONDS / 20, makeInput());
    }
    expect(sim.activeDynamite.length).toBe(0);
    const events = sim.consumeEvents();
    expect(events.some((e) => e.type === "explosion")).toBe(true);

    // Carve right through the first utility pipe and verify comic toast & stat increment
    const firstPipe = UTILITY_PIPE_SPECS[0];
    expect(firstPipe).toBeDefined();
    if (firstPipe) {
      sim.carveDebugShaft(firstPipe.offsetX, firstPipe.offsetZ, firstPipe.depth + 0.5, 1.8);
      expect(sim.stats.pipesNicked).toBeGreaterThanOrEqual(1);
    }
  });

  it("handles Emergency Surface Rescue, Pause Save & Main Menu, and Deep 811 Vault Victory flow", () => {
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
      removeItem: (k: string) => {
        mem.delete(k);
      },
    };
    const sim = new DigSimulation(8112026, storage, true);
    expect(sim.mode).toBe("menu");
    expect(sim.hasSavedGame()).toBe(false);
    // Clear menu guard and start new game via confirm
    sim.update(1 / 60, makeInput());
    sim.update(1 / 60, makeInput());
    sim.update(1 / 60, makeInput({ justPressed: { confirm: true } }));
    expect(sim.mode).toBe("playing");
    sim.update(1 / 60, makeInput());
    sim.update(1 / 60, makeInput());

    // Surface Winch Rescue: brief B tap (< 1s) builds progress & cancels cleanly without charging cash
    sim.carveDebugShaft(0, 0, 10, 1.8);
    sim.playerX = 0;
    sim.playerY = -8;
    sim.playerZ = 0;
    sim.battery = 0;
    sim.cash = 100;
    // Release guard first, then hold B for 0.4s -> progress ~40%, no rescue yet
    sim.update(1 / 60, makeInput());
    sim.update(0.4, makeInput({ held: { cancel: true } }));
    expect(sim.getWinchHoldProgress()).toBeCloseTo(0.4, 1);
    expect(sim.cash).toBe(100);
    expect(sim.getPlayerDepth()).toBeGreaterThan(5);
    // Releasing B resets hold progress cleanly
    sim.update(1 / 60, makeInput());
    expect(sim.getWinchHoldProgress()).toBe(0);

    // Headlamp toggle (Y / Q) stays locked until purchased, then toggles normally once owned
    expect(sim.headlampOwned).toBe(false);
    expect(sim.headlampEnabled).toBe(false);
    sim.update(1 / 60, makeInput({ justPressed: { actionTertiary: true } }));
    expect(sim.headlampEnabled).toBe(false);
    sim.headlampOwned = true;
    sim.update(1 / 60, makeInput({ justPressed: { actionTertiary: true } }));
    expect(sim.headlampEnabled).toBe(true);
    sim.update(1 / 60, makeInput({ justPressed: { actionTertiary: true } }));
    expect(sim.headlampEnabled).toBe(false);

    // Holding B for a full 1.0s activates Surface Winch Rescue & locks until release
    sim.update(0.5, makeInput({ held: { cancel: true } }));
    sim.update(0.55, makeInput({ held: { cancel: true } }));
    expect(sim.getPlayerDepth()).toBeLessThan(0.5);
    expect(sim.cash).toBe(85);
    expect(sim.battery).toBeGreaterThan(0);
    expect(sim.getWinchHoldProgress()).toBe(0);
    // Continuing to hold B does not immediately start another rescue
    sim.update(0.5, makeInput({ held: { cancel: true } }));
    expect(sim.getWinchHoldProgress()).toBe(0);

    // Pause menu -> Save Game -> Return to Main Menu -> Load Saved Game
    sim.update(1 / 60, makeInput({ justPressed: { pause: true } }));
    expect(sim.mode).toBe("paused");
    expect(sim.getPauseOptions().map((o) => o.label)).toEqual(["Resume", "Save Game", "Main Menu"]);
    sim.activatePauseOption("save");
    expect(sim.saveJustConfirmed).toBe(true);
    expect(sim.hasSavedGame()).toBe(true);
    sim.activatePauseOption("menu");
    expect(sim.mode).toBe("menu");
    expect(sim.getMainMenuOptions().map((o) => o.label)).toEqual([
      "Load Game",
      "New Game",
      "Return to Launcher",
    ]);
    expect(sim.getMainMenuOptions()[0]?.saveMeta).toContain("$85");

    // Load saved game from main menu
    sim.activateMainMenuOption("load");
    expect(sim.mode).toBe("playing");
    expect(sim.cash).toBe(85);

    // Deep Vault discovery triggers Victory, clears winchHoldSec, and guards immediate confirm input
    sim.carveDebugShaft(0, 0, VICTORY_VAULT_DEPTH + 0.5, 2.0);
    sim.playerX = 0;
    sim.playerY = -VICTORY_VAULT_DEPTH;
    sim.playerZ = 0;
    sim.winchHoldSec = 0.5;
    sim.update(1 / 60, makeInput());
    expect(sim.mode).toBe("victory");
    expect(sim.vaultUnlocked).toBe(true);
    expect(sim.winchHoldSec).toBe(0);

    // Immediate confirm during actionGuardFrames does not accidentally dismiss Victory
    sim.update(1 / 60, makeInput({ justPressed: { confirm: true } }));
    expect(sim.mode).toBe("victory");
    sim.update(1 / 60, makeInput({ justPressed: { confirm: true } }));
    expect(sim.mode).toBe("victory");

    // Once guard frames clear, Keep Digging transitions back to playing
    sim.update(1 / 60, makeInput({ justPressed: { confirm: true } }));
    expect(sim.mode).toBe("playing");

    // Main Menu -> Return to Launcher
    sim.openMainMenu();
    sim.activateMainMenuOption("launcher");
    expect(sim.returnToLauncherRequested).toBe(true);
  });

  it("never teleports the player to the surface when walking underground toward the recharge pad or pit walls", () => {
    const sim = new DigSimulation(8112026, null, false);
    sim.update(1 / 60, makeInput());
    sim.update(1 / 60, makeInput());

    // Carve a shaft right along the West dig edge aligned with the recharge pad
    sim.carveDebugShaft(-DIG_HALF_EXTENT, CHARGER_PAD_POS.z, 9, 2.2);
    sim.playerX = -DIG_HALF_EXTENT + 0.5;
    sim.playerY = -5.5;
    sim.playerZ = CHARGER_PAD_POS.z;
    sim.yaw = 0; // Facing +Z, so moveX = -1 walks straight West toward the recharge pad

    for (let i = 0; i < 60; i += 1) {
      sim.update(1 / 60, makeInput({ moveX: -1 }));
    }

    // Must remain underground (never snapped to y = 0) and must not activate the surface charger pad
    expect(sim.playerY).toBeLessThan(-3.5);
    expect(sim.onChargerPad).toBe(false);
    expect(sim.playerX).toBeGreaterThanOrEqual(-DIG_HALF_EXTENT - 0.5);
  });

  it("resolves bounded 3D Shed AABB from North, South, East, and above roof without horizontal teleport", () => {
    const sim = new DigSimulation(8112026, null, false);
    sim.update(1 / 60, makeInput());
    sim.update(1 / 60, makeInput());

    const shedFrontX = SHED_TERMINAL_POS.x - 0.55;
    const shedNorthZ = SHED_TERMINAL_POS.z + 2.2;
    const shedSouthZ = SHED_TERMINAL_POS.z - 2.2;

    // 1. Approaching from North (+Z) pushes out along +Z, NOT +X
    sim.playerX = shedFrontX - 1.2;
    sim.playerY = 0;
    sim.playerZ = shedNorthZ - 0.08;
    sim.velZ = -3;
    sim.update(1 / 60, makeInput());
    expect(sim.playerZ).toBeCloseTo(shedNorthZ, 2);
    expect(sim.playerX).toBeLessThan(shedFrontX - 0.5);

    // 2. Approaching from South (-Z) pushes out along -Z, NOT +X
    sim.playerX = shedFrontX - 1.2;
    sim.playerY = 0;
    sim.playerZ = shedSouthZ + 0.08;
    sim.velZ = 3;
    sim.update(1 / 60, makeInput());
    expect(sim.playerZ).toBeCloseTo(shedSouthZ, 2);
    expect(sim.playerX).toBeLessThan(shedFrontX - 0.5);

    // 3. Flying above the shed roof (y = 5.0) passes freely over the shed footprint
    sim.playerX = shedFrontX - 1.5;
    sim.playerY = 5.0;
    sim.playerZ = SHED_TERMINAL_POS.z;
    sim.velY = 0;
    sim.update(1 / 60, makeInput({ held: { triggerLeft: true } }));
    expect(sim.playerX).toBeLessThan(shedFrontX - 1.0);
    expect(sim.playerY).toBeGreaterThan(4.5);

    // 4. Landing on top of the shed roof (y dips into 3.55) pushes onto roof y = 3.6 and grounds player
    sim.playerX = shedFrontX - 1.5;
    sim.playerY = 3.58;
    sim.playerZ = SHED_TERMINAL_POS.z;
    sim.velY = -1.2;
    sim.update(1 / 60, makeInput());
    expect(sim.playerY).toBeCloseTo(3.6, 2);
    expect(sim.grounded).toBe(true);
  });

  it("prevents high-dt falling tunneling via dynamic substeps and preserves Tier 1 jump speed on jetpack", () => {
    const sim = new DigSimulation(8112026, null, false);
    sim.update(1 / 60, makeInput());
    sim.update(1 / 60, makeInput());

    // Tier 1 jetpack maxAscentSpeed (5.2) must NOT clamp higher PLAYER_JUMP_SPEED (6.2) down on jump+jetpack
    expect(sim.getJetpackTier().maxAscentSpeed).toBeLessThan(PLAYER_JUMP_SPEED);
    sim.update(
      1 / 60,
      makeInput({ justPressed: { actionPrimary: true }, held: { triggerLeft: true } }),
    );
    expect(sim.jetpackActive).toBe(true);
    expect(sim.velY).toBeGreaterThanOrEqual(PLAYER_JUMP_SPEED - 0.01);

    // High-speed fall with a large dt spike must not tunnel through solid ground or below bedrock
    sim.playerX = 0;
    sim.playerY = 1.2;
    sim.playerZ = 0;
    sim.velY = -MAX_FALL_SPEED;
    sim.grounded = false;
    sim.update(0.25, makeInput());
    expect(sim.playerY).toBeGreaterThanOrEqual(-0.3);
    expect(sim.grounded).toBe(true);

    // Even when falling at bedrock inside a deep shaft, hard floor clamp holds
    sim.carveDebugShaft(0, 0, BEDROCK_DEPTH - 0.5, 2.0);
    sim.playerX = 0;
    sim.playerY = -BEDROCK_DEPTH + 1.0;
    sim.playerZ = 0;
    sim.velY = -MAX_FALL_SPEED;
    sim.update(0.25, makeInput());
    expect(sim.playerY).toBeGreaterThanOrEqual(-BEDROCK_DEPTH + 0.15 - 1e-4);
  });

  it("supports D-pad hold auto-repeat, pipe segment collision, dynamite ceiling bounce & bedrock dig feedback", () => {
    const sim = new DigSimulation(8112026, null, false);
    sim.update(1 / 60, makeInput());
    sim.update(1 / 60, makeInput());

    // 1. D-pad hold auto-repeat in Shop menu (after 2-frame action guard clears)
    sim.openShop();
    sim.update(1 / 60, makeInput());
    sim.update(1 / 60, makeInput());
    const startIdx = sim.shopSelectedIndex;
    sim.update(0.05, makeInput({ justPressed: { dpadDown: true }, held: { dpadDown: true } }));
    expect(sim.shopSelectedIndex).toBe(startIdx + 1);
    // Holding dpadDown past the 0.2s initial repeat delay advances again
    sim.update(0.22, makeInput({ held: { dpadDown: true } }));
    expect(sim.shopSelectedIndex).toBe(startIdx + 2);
    sim.closeShop();
    sim.update(1 / 60, makeInput());
    sim.update(1 / 60, makeInput());

    // 2. Utility pipe collision triggers along the pipe segment (3.5m away from center along pipe axis)
    const pipe = UTILITY_PIPE_SPECS[0];
    expect(pipe).toBeDefined();
    if (pipe) {
      const hitX = pipe.axis === "x" ? pipe.offsetX + 3.5 : pipe.offsetX;
      const hitZ = pipe.axis === "z" ? pipe.offsetZ + 3.5 : pipe.offsetZ;
      sim.carveDebugShaft(hitX, hitZ, pipe.depth + 0.3, 1.5);
      expect(sim.stats.pipesNicked).toBeGreaterThanOrEqual(1);
    }

    // 3. Dynamite moving upward into a solid ceiling bounces downward (vy < 0)
    sim.world.carveSphere(8.0, -4.0, 8.0, 1.0, 4, true);
    const stick = {
      id: "dyn-ceil-test",
      x: 8.0,
      y: -3.2,
      z: 8.0,
      vx: 0,
      vy: 10.0,
      vz: 0,
      fuseRemaining: 2.0,
    };
    sim.activeDynamite.push(stick);
    sim.update(0.1, makeInput());
    expect(stick.vy).toBeLessThan(0);

    // 4. Digging at the bedrock floor (away from the center 811 Vault) emits hardBlock feedback
    sim.shovelTierIdx = SHOVEL_TIERS.length - 1;
    sim.carveDebugShaft(5, 5, BEDROCK_DEPTH - 0.5, 2.2);
    sim.playerX = 5;
    sim.playerY = -(BEDROCK_DEPTH - 2.0);
    sim.playerZ = 5;
    sim.pitch = -1.46;
    sim.consumeEvents();
    // Carve until only impenetrable bedrock remains at the shaft bottom, then verify hardBlock triggers
    let sawHardBlock = false;
    for (let i = 0; i < 6; i += 1) {
      sim.digCooldown = 0;
      sim.update(1 / 60, makeInput({ held: { triggerRight: true } }));
      if (sim.consumeEvents().some((e) => e.type === "hardBlock")) {
        sawHardBlock = true;
        break;
      }
    }
    expect(sawHardBlock).toBe(true);
  });

  it("latches digLockUntilRelease across sustained holds and substeps high-speed dynamite against thin ledges", () => {
    const sim = new DigSimulation(8112026, null, false);
    sim.update(1 / 60, makeInput());
    sim.update(1 / 60, makeInput());

    // Position over the dig zone looking straight down
    sim.playerX = 0;
    sim.playerY = 0;
    sim.playerZ = 0;
    sim.pitch = -1.35;
    sim.update(1 / 60, makeInput());

    // Set digLockUntilRelease (as on pointer-lock acquisition) and hold triggerRight for 6 frames
    sim.digLockUntilRelease = true;
    for (let i = 0; i < 6; i += 1) {
      sim.update(1 / 60, makeInput({ held: { triggerRight: true } }));
    }
    expect(sim.stats.totalDirtDug).toBe(0);
    expect(sim.digLockUntilRelease).toBe(true);

    // Releasing triggerRight clears the latch, and the next press digs normally
    sim.update(1 / 60, makeInput());
    expect(sim.digLockUntilRelease).toBe(false);
    sim.update(1 / 60, makeInput({ held: { triggerRight: true } }));
    expect(sim.stats.totalDirtDug).toBeGreaterThan(0);

    // High-speed dynamite at dt = 0.1s must substep so it bounces off a thin solid floor rather than tunneling through
    sim.reset(8112026, "playing");
    sim.update(1 / 60, makeInput());
    sim.update(1 / 60, makeInput());
    // Carve an upper pocket and lower pocket separated by a thin solid ledge near y = -4.1
    sim.world.carveSphere(4, -2.2, 4, 1.35, 4, true);
    sim.world.carveSphere(4, -6.0, 4, 1.35, 4, true);
    expect(sim.world.sampleDensity(4, -4.1, 4)).toBeGreaterThan(0);
    expect(sim.world.sampleDensity(4, -6.0, 4)).toBeLessThan(0);

    const fastStick = {
      id: "dyn-thin-ledge",
      x: 4,
      y: -3.2,
      z: 4,
      vx: 0,
      vy: -26.0,
      vz: 0,
      fuseRemaining: 2.0,
    };
    sim.activeDynamite.push(fastStick);
    sim.update(0.1, makeInput());
    // Without substepping, y = -3.2 - 2.74 = -5.94 would tunnel straight into the lower pocket!
    expect(fastStick.y).toBeGreaterThan(-4.5);
    expect(fastStick.vy).toBeGreaterThan(0);
  });

  it("reuses frozen empty events array and enforces MAX_PLACED_LAMPS in addDebugLamp", () => {
    const sim = new DigSimulation(8112026, null, false);
    sim.consumeEvents();
    const emptyA = sim.consumeEvents();
    const emptyB = sim.consumeEvents();
    expect(emptyA).toBe(emptyB);
    expect(emptyA.length).toBe(0);

    for (let i = 0; i < MAX_PLACED_LAMPS + 5; i += 1) {
      sim.addDebugLamp({ x: i * 0.1, y: -2, z: 0 });
    }
    expect(sim.placedLamps.length).toBe(MAX_PLACED_LAMPS);
    expect(sim.placedLamps[0]?.pos.x).toBeCloseTo(0.5, 4);
  });

  it("guards Pause and Shop menus for 2 frames on open and blocks mid-air hovering over Charger Pad & Shed Shop", () => {
    const sim = new DigSimulation(8112026, null, false);
    sim.update(1 / 60, makeInput());
    sim.update(1 / 60, makeInput());

    // Opening Pause guards immediate Escape/pause/cancel inputs for 2 frames (prevents Esc pointer-lock exit unpause)
    sim.openPause();
    expect(sim.mode).toBe("paused");
    sim.update(1 / 60, makeInput({ justPressed: { pause: true, cancel: true } }));
    expect(sim.mode).toBe("paused");
    sim.update(1 / 60, makeInput({ justPressed: { pause: true, cancel: true } }));
    expect(sim.mode).toBe("paused");
    // On the 3rd frame, cancel closes Pause cleanly
    sim.update(1 / 60, makeInput({ justPressed: { cancel: true } }));
    expect(sim.mode).toBe("playing");

    // Opening Shop also guards immediate cancel/confirm for 2 frames
    sim.openShop();
    expect(sim.mode).toBe("shop");
    sim.update(1 / 60, makeInput({ justPressed: { cancel: true } }));
    expect(sim.mode).toBe("shop");
    sim.update(1 / 60, makeInput({ justPressed: { cancel: true } }));
    expect(sim.mode).toBe("shop");
    sim.update(1 / 60, makeInput({ justPressed: { cancel: true } }));
    expect(sim.mode).toBe("playing");

    // Hovering mid-air above Solar Charger Pad must NOT recharge battery or activate onChargerPad
    sim.battery = 25;
    sim.playerX = CHARGER_PAD_POS.x;
    sim.playerY = 2.0;
    sim.playerZ = CHARGER_PAD_POS.z;
    sim.velY = 0;
    sim.update(1 / 60, makeInput());
    expect(sim.onChargerPad).toBe(false);
    expect(sim.battery).toBe(25);

    // Hovering mid-air above Shed Shop terminal must NOT enable nearShop
    sim.playerX = SHED_TERMINAL_POS.x;
    sim.playerY = 2.0;
    sim.playerZ = SHED_TERMINAL_POS.z;
    sim.velY = 0;
    sim.update(1 / 60, makeInput());
    expect(sim.nearShop).toBe(false);
  });
});
