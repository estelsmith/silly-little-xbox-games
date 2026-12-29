import { describe, expect, it } from "vitest";
import { SNAP_GRID_SIZE, WATER_Y } from "./constants.ts";
import {
  CAMPFIRE_COOK_SECONDS,
  CONTAINER_BERRY_SPOIL_SECONDS,
  CONTAINER_COOKED_MEAT_SPOIL_SECONDS,
  CONTAINER_RAW_MEAT_SPOIL_SECONDS,
  FORGE_SMELT_SECONDS,
  FOUNDATION_SLAB_HEIGHT,
  HOME_HYPER_INSULATION,
  HOME_HYPO_INSULATION,
  MODULAR_WALL_HEIGHT,
  OXYGEN_DRAIN_PER_SEC,
  OXYGEN_RECOVER_PER_SEC,
  PLAYER_BERRY_SPOIL_SECONDS,
  PLAYER_COOKED_MEAT_SPOIL_SECONDS,
  PLAYER_RAW_MEAT_SPOIL_SECONDS,
  SUFFOCATION_DAMAGE_PER_SEC,
  THATCH_HUT_FOOTPRINT_RADIUS,
  WOOD_SHELTER_FOOTPRINT_RADIUS,
  computeDinoMaxStats,
  computeInventoryWeight,
  computeModularBuildCosts,
  computeModularSnapPose,
  computeSaddleDamageMultiplier,
  computeUnderwaterVerticalStep,
  consumeNextFuelItem,
  createSpoilageState,
  evaluateShelterStatus,
  formatDinoStatGainLabel,
  getDinoXpToNextLevel,
  getFuelSpec,
  getStructureMaxWeight,
  isBurnableStationKind,
  isContainerStructureKind,
  isModularStructureKind,
  isSegmentBlockedByStructures,
  pushOutFromOrientedWall,
  sampleStructureFloorHeight,
  stepFoodSpoilage,
  stepOxygenVital,
  stepStationProcessing,
  transferInventoryItem,
  type StationProcessTarget,
  type StructureBlocker,
  type StructureSpatialNode,
} from "./survivalSystems.ts";
import type { ResourceId, StructureKind } from "./types.ts";

function makePlayerResources(
  overrides: Partial<Record<ResourceId, number>> = {},
): Record<ResourceId, number> {
  return {
    thatch: 0,
    wood: 0,
    stone: 0,
    flint: 0,
    fiber: 0,
    sweetberry: 0,
    drowsyberry: 0,
    rawMeat: 0,
    cookedMeat: 0,
    spoiledMeat: 0,
    hide: 0,
    sedative: 0,
    charcoal: 0,
    flintpowder: 0,
    gunpowder: 0,
    metalOre: 0,
    metalIngot: 0,
    silicaPearl: 0,
    artifact: 0,
    ...overrides,
  };
}

describe("survivalSystems pure helpers", () => {
  it("classifies container, burnable, and modular structure kinds and weights", () => {
    expect(isContainerStructureKind("storage-box")).toBe(true);
    expect(isContainerStructureKind("campfire")).toBe(true);
    expect(isContainerStructureKind("mortar-pestle")).toBe(true);
    expect(isContainerStructureKind("refining-forge")).toBe(true);
    expect(isContainerStructureKind("smithy")).toBe(true);
    expect(isContainerStructureKind("foundation")).toBe(false);

    expect(isBurnableStationKind("campfire")).toBe(true);
    expect(isBurnableStationKind("refining-forge")).toBe(true);
    expect(isBurnableStationKind("smithy")).toBe(false);

    expect(isModularStructureKind("foundation")).toBe(true);
    expect(isModularStructureKind("wall")).toBe(true);
    expect(isModularStructureKind("doorframe")).toBe(true);
    expect(isModularStructureKind("roof")).toBe(true);
    expect(isModularStructureKind("thatch-hut")).toBe(false);

    expect(getStructureMaxWeight("storage-box")).toBe(300);
    expect(getStructureMaxWeight("smithy")).toBe(400);
    expect(getStructureMaxWeight("refining-forge")).toBe(300);
    expect(getStructureMaxWeight("mortar-pestle")).toBe(180);
    expect(getStructureMaxWeight("campfire")).toBe(120);
    expect(getStructureMaxWeight("thatch-hut")).toBe(0);
  });

  it("spoils raw meat into spoiled meat and spoils berries at player vs 4x container rates", () => {
    const playerInv: Partial<Record<ResourceId, number>> = {
      rawMeat: 2,
      sweetberry: 1,
      drowsyberry: 1,
    };
    const playerState = createSpoilageState();

    // Non-positive dt is a no-op
    expect(stepFoodSpoilage(playerInv, playerState, 0, false)).toEqual({
      meatSpoiled: 0,
      cookedMeatSpoiled: 0,
      berriesSpoiled: 0,
    });

    // After 90s on player: 1 rawMeat -> 1 spoiledMeat
    const r1 = stepFoodSpoilage(playerInv, playerState, PLAYER_RAW_MEAT_SPOIL_SECONDS, false);
    expect(r1.meatSpoiled).toBe(1);
    expect(playerInv.rawMeat).toBe(1);
    expect(playerInv.spoiledMeat).toBe(1);

    // After another 150s (total 240s): remaining rawMeat spoils & 1 sweetberry spoils
    const r2 = stepFoodSpoilage(playerInv, playerState, PLAYER_BERRY_SPOIL_SECONDS - 90, false);
    expect(r2.meatSpoiled).toBe(1);
    expect(r2.berriesSpoiled).toBe(1);
    expect(playerInv.rawMeat).toBe(0);
    expect(playerInv.spoiledMeat).toBe(2);
    expect(playerInv.sweetberry).toBe(0);
    expect(playerInv.drowsyberry).toBe(1);

    // Drowsyberry spoils after another 240s
    const r3 = stepFoodSpoilage(playerInv, playerState, PLAYER_BERRY_SPOIL_SECONDS, false);
    expect(r3.berriesSpoiled).toBe(1);
    expect(playerInv.drowsyberry).toBe(0);
    expect(playerState.berryTimer).toBe(0);

    // Container spoilage takes 360s for raw meat and 960s for berries
    const boxInv: Partial<Record<ResourceId, number>> = { rawMeat: 1, drowsyberry: 1 };
    const boxState = createSpoilageState();
    expect(stepFoodSpoilage(boxInv, boxState, 180, true).meatSpoiled).toBe(0);
    expect(stepFoodSpoilage(boxInv, boxState, 180, true).meatSpoiled).toBe(1);
    expect(CONTAINER_RAW_MEAT_SPOIL_SECONDS).toBe(360);
    expect(
      stepFoodSpoilage(boxInv, boxState, CONTAINER_BERRY_SPOIL_SECONDS - 360, true).berriesSpoiled,
    ).toBe(1);

    // Cooked meat spoils 4x slower than raw meat (360s on player, 1440s in container)
    expect(PLAYER_COOKED_MEAT_SPOIL_SECONDS).toBe(360);
    expect(CONTAINER_COOKED_MEAT_SPOIL_SECONDS).toBe(1440);
    const cookedPlayerInv: Partial<Record<ResourceId, number>> = { cookedMeat: 2 };
    const cookedPlayerState = createSpoilageState();
    expect(stepFoodSpoilage(cookedPlayerInv, cookedPlayerState, 180, false).cookedMeatSpoiled).toBe(
      0,
    );
    expect(cookedPlayerState.cookedMeatTimer).toBe(180);
    expect(stepFoodSpoilage(cookedPlayerInv, cookedPlayerState, 180, false).cookedMeatSpoiled).toBe(
      1,
    );
    expect(cookedPlayerInv.cookedMeat).toBe(1);
    expect(cookedPlayerInv.spoiledMeat).toBe(1);
    expect(
      stepFoodSpoilage(cookedPlayerInv, cookedPlayerState, PLAYER_COOKED_MEAT_SPOIL_SECONDS, false)
        .cookedMeatSpoiled,
    ).toBe(1);
    expect(cookedPlayerInv.cookedMeat).toBe(0);
    expect(cookedPlayerInv.spoiledMeat).toBe(2);
    expect(cookedPlayerState.cookedMeatTimer).toBe(0);

    const cookedBoxInv: Partial<Record<ResourceId, number>> = { cookedMeat: 1 };
    const cookedBoxState = createSpoilageState();
    expect(stepFoodSpoilage(cookedBoxInv, cookedBoxState, 720, true).cookedMeatSpoiled).toBe(0);
    expect(stepFoodSpoilage(cookedBoxInv, cookedBoxState, 720, true).cookedMeatSpoiled).toBe(1);
    expect(cookedBoxInv.cookedMeat).toBeUndefined();
    expect(cookedBoxInv.spoiledMeat).toBe(1);
  });

  it("burns fuel (thatch 12s, wood 36s -> charcoal, flintpowder 72s) and processes Campfire & Forge", () => {
    expect(getFuelSpec("thatch")).toEqual({ seconds: 12, yieldsCharcoal: false });
    expect(getFuelSpec("wood")).toEqual({ seconds: 36, yieldsCharcoal: true });
    expect(getFuelSpec("flintpowder")).toEqual({ seconds: 72, yieldsCharcoal: false });
    expect(getFuelSpec("stone")).toBeNull();

    const fuelInv: Partial<Record<ResourceId, number>> = { thatch: 1, wood: 1, flintpowder: 1 };
    expect(consumeNextFuelItem(fuelInv)?.resource).toBe("thatch");
    expect(consumeNextFuelItem(fuelInv)?.yieldsCharcoal).toBe(true);
    expect(consumeNextFuelItem(fuelInv)?.seconds).toBe(72);
    expect(consumeNextFuelItem(fuelInv)).toBeNull();

    // Campfire cooks rawMeat -> cookedMeat in 8s and produces charcoal from wood
    const fire: StationProcessTarget = {
      kind: "campfire",
      lit: true,
      fuelSeconds: 0,
      maxFuelSeconds: 180,
      pendingCharcoalFromFuel: false,
      processProgress: 0,
      inventory: { wood: 1, rawMeat: 2 },
    };
    const tick1 = stepStationProcessing(fire, CAMPFIRE_COOK_SECONDS);
    expect(tick1.cookedMeat).toBe(1);
    expect(fire.inventory.cookedMeat).toBe(1);
    expect(fire.inventory.rawMeat).toBe(1);
    expect(fire.lit).toBe(true);

    // Finish wood burn (36s total -> 28s remaining) -> produces 1 charcoal & extinguishes
    const tick2 = stepStationProcessing(fire, 28);
    expect(tick2.cookedMeat).toBe(1);
    expect(tick2.producedCharcoal).toBe(1);
    expect(tick2.extinguished).toBe(true);
    expect(fire.inventory.charcoal).toBe(1);
    expect(fire.lit).toBe(false);

    // Unlit station resets residual progress
    fire.processProgress = 0.5;
    expect(stepStationProcessing(fire, 1).stateChanged).toBe(true);
    expect(fire.processProgress).toBe(0);

    // Refining Forge smelts 2 metalOre -> 1 metalIngot in 10s
    const forge: StationProcessTarget = {
      kind: "refining-forge",
      lit: true,
      fuelSeconds: 25,
      maxFuelSeconds: 360,
      pendingCharcoalFromFuel: false,
      processProgress: 0,
      inventory: { metalOre: 4, thatch: 1 },
    };
    const f1 = stepStationProcessing(forge, FORGE_SMELT_SECONDS);
    expect(f1.smeltedIngots).toBe(1);
    expect(forge.inventory.metalOre).toBe(2);
    expect(forge.inventory.metalIngot).toBe(1);

    const f2 = stepStationProcessing(forge, FORGE_SMELT_SECONDS);
    expect(f2.smeltedIngots).toBe(1);
    expect(forge.inventory.metalOre).toBeUndefined();
    expect(forge.inventory.metalIngot).toBe(2);

    // Auto-refills from thatch when fuelSeconds runs out (5s remaining + 1s spillover into 12s thatch = 11s)
    stepStationProcessing(forge, 6);
    expect(forge.lit).toBe(true);
    expect(forge.fuelSeconds).toBe(11);
    expect(forge.inventory.thatch).toBeUndefined();
  });

  it("transfers items bidirectionally with weight limits and Anky -75% metal weight perk", () => {
    const player = makePlayerResources({ metalOre: 20, stone: 5 });
    const ankyInv: Partial<Record<ResourceId, number>> = {};

    // Normal weight: 10 metalOre = 20.0; Anky (0.25x) = 5.0
    expect(computeInventoryWeight({ metalOre: 10 }, 1)).toBe(20);
    expect(computeInventoryWeight({ metalOre: 10 }, 0.25)).toBe(5);

    // Transfer 20 metalOre into Anky with maxWeight 12 (20 * 0.5 = 10 <= 12)
    expect(transferInventoryItem(player, ankyInv, "metalOre", 20, 12, 0.25)).toBe(20);
    expect(player.metalOre).toBe(0);
    expect(ankyInv.metalOre).toBe(20);

    // Stone weighs 1.5 each; only 2.0 weight left -> fits 1 stone
    expect(transferInventoryItem(player, ankyInv, "stone", 5, 12, 0.25)).toBe(1);
    expect(ankyInv.stone).toBe(1);
    expect(player.stone).toBe(4);

    // Transfer back to player
    expect(transferInventoryItem(player, ankyInv, "metalOre", -5, 12, 0.25)).toBe(-5);
    expect(player.metalOre).toBe(5);
    expect(ankyInv.metalOre).toBe(15);

    // Invalid/zero deltas return 0
    expect(transferInventoryItem(player, ankyInv, "metalOre", 0, 12, 0.25)).toBe(0);
    expect(transferInventoryItem(player, ankyInv, "metalOre", Number.NaN, 12, 0.25)).toBe(0);
    expect(transferInventoryItem(player, ankyInv, "artifact", 5, 12, 0.25)).toBe(0);
  });

  it("snaps modular foundations, walls, doorframes, and roofs on 3.2m grid and evaluates Home shelter", () => {
    const flatHeight = (): number => 2.0;
    expect(computeModularBuildCosts("foundation", "thatch").thatch).toBeGreaterThan(0);
    expect(computeModularBuildCosts("foundation", "wood").wood).toBeGreaterThan(
      computeModularBuildCosts("foundation", "thatch").wood ?? 0,
    );
    expect(computeModularBuildCosts("foundation", "stone").stone).toBeGreaterThan(0);

    // First foundation snaps yaw to 90-degree increments
    const f1 = computeModularSnapPose("foundation", 0, 0, 0.1, [], flatHeight);
    expect(f1.snapped).toBe(false);
    expect(f1.valid).toBe(true);
    expect(f1.yaw).toBeCloseTo(0, 4);

    const placed: StructureSpatialNode[] = [
      { kind: "foundation", x: f1.x, y: f1.y, z: f1.z, yaw: f1.yaw, doorOpen: false },
    ];

    // Adjacent foundation snaps cleanly at +SNAP_GRID_SIZE
    const f2 = computeModularSnapPose("foundation", 3.0, 0.2, 0, placed, flatHeight);
    expect(f2.snapped).toBe(true);
    expect(f2.valid).toBe(true);
    expect(f2.x).toBeCloseTo(SNAP_GRID_SIZE, 3);
    expect(f2.z).toBeCloseTo(0, 3);

    // Wall & doorframe snap to foundation edges
    const w1 = computeModularSnapPose("wall", 1.4, 0.1, 0, placed, flatHeight);
    expect(w1.snapped).toBe(true);
    expect(w1.valid).toBe(true);
    expect(w1.x).toBeCloseTo(SNAP_GRID_SIZE / 2, 3);
    placed.push({ kind: "wall", x: w1.x, y: w1.y, z: w1.z, yaw: w1.yaw, doorOpen: false });

    const d1 = computeModularSnapPose("doorframe", 0.1, 1.4, 0, placed, flatHeight);
    expect(d1.snapped).toBe(true);
    expect(d1.valid).toBe(true);
    expect(d1.z).toBeCloseTo(SNAP_GRID_SIZE / 2, 3);
    placed.push({ kind: "doorframe", x: d1.x, y: d1.y, z: d1.z, yaw: d1.yaw, doorOpen: false });

    // Roof snaps directly atop foundation at +MODULAR_WALL_HEIGHT
    const roof = computeModularSnapPose("roof", 0.3, -0.2, 0, placed, flatHeight);
    expect(roof.snapped).toBe(true);
    expect(roof.valid).toBe(true);
    expect(roof.y).toBeCloseTo(2.0 + MODULAR_WALL_HEIGHT, 3);
    placed.push({
      kind: "roof",
      x: roof.x,
      y: roof.y,
      z: roof.z,
      yaw: roof.yaw,
      doorOpen: false,
    });

    // Duplicate roof at same foundation is rejected
    expect(computeModularSnapPose("roof", 0.1, 0.1, 0, placed, flatHeight).valid).toBe(false);
    // Unsupported roof far from foundations is invalid
    expect(computeModularSnapPose("roof", 50, 50, 0, placed, flatHeight).valid).toBe(false);

    // Standing inside the enclosed room grants true Home Shelter (+112 hypo / +56 hyper)
    const home = evaluateShelterStatus(0, 2.0, 0, placed);
    expect(home.sheltered).toBe(true);
    expect(home.hasHomeShelter).toBe(true);
    expect(home.hypoInsulation).toBe(HOME_HYPO_INSULATION);
    expect(home.hyperInsulation).toBe(HOME_HYPER_INSULATION);

    // Standing far outside has no shelter
    const outside = evaluateShelterStatus(30, 2.0, 30, placed);
    expect(outside.sheltered).toBe(false);
    expect(outside.hasHomeShelter).toBe(false);

    // Oriented wall collision pushes player outside wall thickness
    const pos = { x: 0, z: 0.1 };
    pushOutFromOrientedWall(pos, 0, 0, 0, SNAP_GRID_SIZE / 2, 0.22, 0.45);
    expect(Math.abs(pos.z)).toBeGreaterThanOrEqual(0.66);
  });

  it("computes underwater swimming, oxygen drain/suffocation, dino stats, and saddle armor DR", () => {
    const submerged = stepOxygenVital(10, 100, true, 2);
    expect(submerged.oxygen).toBe(0);
    expect(submerged.suffocationDamage).toBe(SUFFOCATION_DAMAGE_PER_SEC * 2);

    const partialDrain = stepOxygenVital(100, 100, true, 2);
    expect(partialDrain.oxygen).toBeCloseTo(100 - OXYGEN_DRAIN_PER_SEC * 2, 3);
    expect(partialDrain.suffocationDamage).toBe(0);

    const surfaced = stepOxygenVital(50, 100, false, 1);
    expect(surfaced.oxygen).toBeCloseTo(50 + OXYGEN_RECOVER_PER_SEC, 3);
    expect(surfaced.suffocationDamage).toBe(0);

    // Seabed floor clamp prevents clipping below groundY + 0.35
    const dive = computeUnderwaterVerticalStep(-3.5, -4.0, -0.8, 1, 4, false, true, 2);
    expect(dive.y).toBeCloseTo(-3.65, 3);
    expect(dive.underwater).toBe(true);

    // Ascend to surface ceiling WATER_Y - 0.72
    const ascend = computeUnderwaterVerticalStep(-2.0, -4.0, 0.5, 1, 4, true, false, 2);
    expect(ascend.y).toBeCloseTo(WATER_Y - 0.72, 3);
    expect(ascend.underwater).toBe(false);

    // Dino XP curve, stat scaling & saddle armor DR (+25 armor -> 0.65x)
    expect(getDinoXpToNextLevel(1)).toBe(40);
    expect(getDinoXpToNextLevel(3)).toBe(60);
    const baseAnky = computeDinoMaxStats("anky", 20, {
      health: 0,
      stamina: 0,
      weight: 0,
      melee: 0,
    });
    const leveledAnky = computeDinoMaxStats("anky", 20, {
      health: 2,
      stamina: 1,
      weight: 3,
      melee: 2,
    });
    expect(leveledAnky.maxHp).toBeGreaterThan(baseAnky.maxHp);
    expect(leveledAnky.maxStamina).toBeGreaterThan(baseAnky.maxStamina);
    expect(leveledAnky.maxWeight).toBe(baseAnky.maxWeight + 120);
    expect(leveledAnky.meleeMult).toBeCloseTo(1.2, 3);

    expect(computeSaddleDamageMultiplier(0)).toBe(1);
    expect(computeSaddleDamageMultiplier(25)).toBe(0.65);
    expect(computeSaddleDamageMultiplier(50)).toBeLessThan(0.65);

    // formatDinoStatGainLabel matches exact computeDinoMaxStats per-point gains
    expect(formatDinoStatGainLabel("dodo", "health")).toBe("+15");
    expect(formatDinoStatGainLabel("dodo", "stamina")).toBe("+12");
    expect(formatDinoStatGainLabel("dodo", "weight")).toBe("+40");
    expect(formatDinoStatGainLabel("dodo", "melee")).toBe("+10%");
    const trikeBase = computeDinoMaxStats("trike", 10, {
      health: 0,
      stamina: 0,
      weight: 0,
      melee: 0,
    });
    const trikePlusHp = computeDinoMaxStats("trike", 10, {
      health: 1,
      stamina: 0,
      weight: 0,
      melee: 0,
    });
    const trikePlusStam = computeDinoMaxStats("trike", 10, {
      health: 0,
      stamina: 1,
      weight: 0,
      melee: 0,
    });
    expect(formatDinoStatGainLabel("trike", "health")).toBe(
      `+${String(trikePlusHp.maxHp - trikeBase.maxHp)}`,
    );
    expect(formatDinoStatGainLabel("trike", "stamina")).toBe(
      `+${String(trikePlusStam.maxStamina - trikeBase.maxStamina)}`,
    );
    expect(formatDinoStatGainLabel("trex", "health")).toBe("+102");
  });
});

describe("food spoilage keeps the player's inventory finite (S1)", () => {
  const foods = [
    ["rawMeat", PLAYER_RAW_MEAT_SPOIL_SECONDS],
    ["cookedMeat", PLAYER_COOKED_MEAT_SPOIL_SECONDS],
    ["sweetberry", PLAYER_BERRY_SPOIL_SECONDS],
    ["drowsyberry", PLAYER_BERRY_SPOIL_SECONDS],
  ] as const;

  it.each(foods)("leaves %s at 0 so the next one gathered counts as 1", (food, seconds) => {
    const player = makePlayerResources({ [food]: 1 });
    stepFoodSpoilage(player, createSpoilageState(), seconds, false);
    expect(Object.hasOwn(player, food)).toBe(true);
    expect(player[food]).toBe(0);

    player[food] += 1;
    expect(player[food]).toBe(1);
    for (const qty of Object.values(player)) {
      expect(Number.isFinite(qty)).toBe(true);
    }
    expect(computeInventoryWeight(player)).toBeGreaterThan(0);
  });

  it("still drops empty stacks from containers", () => {
    const box: Partial<Record<ResourceId, number>> = { rawMeat: 1, cookedMeat: 1, sweetberry: 1 };
    stepFoodSpoilage(box, createSpoilageState(), CONTAINER_COOKED_MEAT_SPOIL_SECONDS, true);
    expect(box).toEqual({ spoiledMeat: 2 });
    expect(Object.keys(box)).toEqual(["spoiledMeat"]);
  });

  it("spoils both berry kinds in one long step, sweetberries first", () => {
    const player = makePlayerResources({ sweetberry: 1, drowsyberry: 2 });
    const result = stepFoodSpoilage(
      player,
      createSpoilageState(),
      PLAYER_BERRY_SPOIL_SECONDS * 2,
      false,
    );
    expect(result.berriesSpoiled).toBe(2);
    expect(player.sweetberry).toBe(0);
    expect(player.drowsyberry).toBe(1);
  });

  it("treats missing and corrupted counts as zero in weight, transfer, and processing", () => {
    expect(computeInventoryWeight({ stone: 10, sweetberry: Number.NaN, wood: -4 })).toBe(
      computeInventoryWeight({ stone: 10 }),
    );

    const player = makePlayerResources({ sweetberry: Number.NaN });
    Reflect.deleteProperty(player, "rawMeat");
    const box: Partial<Record<ResourceId, number>> = { sweetberry: 3, rawMeat: 2 };
    expect(transferInventoryItem(player, box, "sweetberry", 1, 300)).toBe(0);
    expect(transferInventoryItem(player, box, "rawMeat", 1, 300)).toBe(0);
    expect(transferInventoryItem(player, box, "sweetberry", -2, 300)).toBe(-2);
    expect(transferInventoryItem(player, box, "rawMeat", -2, 300)).toBe(-2);
    expect(player.sweetberry).toBe(2);
    expect(player.rawMeat).toBe(2);
    expect(box).toEqual({ sweetberry: 1 });

    const corruptedBox: Partial<Record<ResourceId, number>> = { stone: Number.NaN };
    const donor = makePlayerResources({ stone: 4 });
    expect(transferInventoryItem(donor, corruptedBox, "stone", 4, 300)).toBe(4);
    expect(corruptedBox.stone).toBe(4);

    const fire: StationProcessTarget = {
      kind: "campfire",
      lit: true,
      fuelSeconds: 60,
      maxFuelSeconds: 180,
      pendingCharcoalFromFuel: false,
      processProgress: 0,
      inventory: { rawMeat: 1, cookedMeat: Number.NaN },
    };
    expect(stepStationProcessing(fire, CAMPFIRE_COOK_SECONDS).cookedMeat).toBe(1);
    expect(fire.inventory).toEqual({ cookedMeat: 1 });
    fire.inventory = { rawMeat: Number.NaN };
    expect(stepStationProcessing(fire, CAMPFIRE_COOK_SECONDS).cookedMeat).toBe(0);
  });
});

describe("moving food out and back (T5)", () => {
  it.each([
    ["rawMeat", "rawMeatTimer", PLAYER_RAW_MEAT_SPOIL_SECONDS],
    ["cookedMeat", "cookedMeatTimer", PLAYER_COOKED_MEAT_SPOIL_SECONDS],
    ["sweetberry", "berryTimer", PLAYER_BERRY_SPOIL_SECONDS],
  ] as const)("does not refresh the %s timer", (food, timer, seconds) => {
    const player = makePlayerResources({ [food]: 5 });
    const box: Partial<Record<ResourceId, number>> = {};
    const state = createSpoilageState();
    stepFoodSpoilage(player, state, seconds - 10, false);
    expect(state[timer]).toBeCloseTo(10, 6);

    expect(transferInventoryItem(player, box, food, 5, 300)).toBe(5);
    stepFoodSpoilage(player, state, 1, false);
    expect(transferInventoryItem(player, box, food, -5, 300)).toBe(-5);
    stepFoodSpoilage(player, state, 5, false);
    expect(state[timer]).toBeLessThan(10);
    stepFoodSpoilage(player, state, 6, false);
    expect(player[food]).toBe(4);
  });

  it("cannot keep meat fresh forever by cycling it through a box", () => {
    const player = makePlayerResources({ rawMeat: 5 });
    const box: Partial<Record<ResourceId, number>> = {};
    const playerState = createSpoilageState();
    const boxState = createSpoilageState();
    let spoiled = 0;
    for (let second = 0; second < 1800; second += 1) {
      if (second % 80 === 79) {
        const boxed = box.rawMeat ?? 0;
        transferInventoryItem(player, box, "rawMeat", boxed > 0 ? -boxed : player.rawMeat, 300);
      }
      spoiled += stepFoodSpoilage(player, playerState, 1, false).meatSpoiled;
      spoiled += stepFoodSpoilage(box, boxState, 1, true).meatSpoiled;
    }
    expect(spoiled).toBe(5);
  });

  it("gives food gathered long after the stack emptied a full timer", () => {
    const player = makePlayerResources({ rawMeat: 1 });
    const state = createSpoilageState();
    stepFoodSpoilage(player, state, PLAYER_RAW_MEAT_SPOIL_SECONDS - 10, false);
    player.rawMeat = 0;
    stepFoodSpoilage(player, state, PLAYER_RAW_MEAT_SPOIL_SECONDS * 4, false);
    expect(state.rawMeatTimer).toBe(0);
    player.rawMeat = 1;
    expect(
      stepFoodSpoilage(player, state, PLAYER_RAW_MEAT_SPOIL_SECONDS - 1, false).meatSpoiled,
    ).toBe(0);
  });
});

function makeBlocker(
  kind: StructureKind,
  overrides: Partial<Omit<StructureBlocker, "kind">> = {},
): StructureBlocker {
  return { kind, x: 0, y: 2, z: 0, yaw: 0, doorOpen: false, ...overrides };
}

/** Maps a structure-local point to world space with the renderer's yaw convention. */
function toWorld(st: StructureBlocker, localX: number, localZ: number): readonly [number, number] {
  const cos = Math.cos(st.yaw);
  const sin = Math.sin(st.yaw);
  return [st.x + localX * cos + localZ * sin, st.z - localX * sin + localZ * cos];
}

describe("isSegmentBlockedByStructures", () => {
  const YAWS = [0, Math.PI / 2, Math.PI, -Math.PI / 2, 0.6] as const;

  it.each(YAWS)("blocks through a wall at yaw %f, not past its end or alongside it", (yaw) => {
    const wall = makeBlocker("wall", { x: 7, z: -3, yaw });
    const crosses = (lax: number, laz: number, lbx: number, lbz: number): boolean =>
      isSegmentBlockedByStructures(...toWorld(wall, lax, laz), ...toWorld(wall, lbx, lbz), [wall]);

    expect(crosses(0, 3, 0, -3)).toBe(true);
    expect(crosses(0, -3, 0, 3)).toBe(true);
    expect(crosses(1.5, 2, 1.5, -2)).toBe(true);
    expect(crosses(-3, 1, 3, -1)).toBe(true);
    // Past the end, short of the wall, and running along its face
    expect(crosses(1.8, 2, 1.8, -2)).toBe(false);
    expect(crosses(0, 3, 0, 0.5)).toBe(false);
    expect(crosses(-3, 0.67, 3, 0.67)).toBe(false);
    // Straight down its length
    expect(crosses(-3, 0, 3, 0)).toBe(true);
  });

  it.each(YAWS)("lets an open doorway through but not its piers at yaw %f", (yaw) => {
    const closed = makeBlocker("doorframe", { x: -4, z: 9, yaw });
    const open = { ...closed, doorOpen: true };
    const at = (door: StructureBlocker, localX: number): boolean =>
      isSegmentBlockedByStructures(...toWorld(door, localX, 2), ...toWorld(door, localX, -2), [
        door,
      ]);

    expect(at(closed, 0)).toBe(true);
    expect(at(closed, 1.1)).toBe(true);
    expect(at(open, 0)).toBe(false);
    expect(at(open, 0.5)).toBe(false);
    expect(at(open, -0.5)).toBe(false);
    expect(at(open, 1.1)).toBe(true);
    expect(at(open, -1.1)).toBe(true);
  });

  it.each([
    ["thatch-hut", THATCH_HUT_FOOTPRINT_RADIUS],
    ["wood-shelter", WOOD_SHELTER_FOOTPRINT_RADIUS],
  ] as const)("treats a %s as a solid shell", (kind, radius) => {
    const hut = [makeBlocker(kind, { x: 5, z: 5, yaw: 0.4 })];
    // Through, and one point inside
    expect(isSegmentBlockedByStructures(0, 5, 10, 5, hut)).toBe(true);
    expect(isSegmentBlockedByStructures(5, 5, 5, 10, hut)).toBe(true);
    expect(isSegmentBlockedByStructures(5, 10, 5, 5, hut)).toBe(true);
    // Both inside
    expect(isSegmentBlockedByStructures(4.5, 5, 5.5, 5, hut)).toBe(false);
    // Both outside on one side, and passing beside it
    expect(isSegmentBlockedByStructures(0, 5, 5 - radius - 0.1, 5, hut)).toBe(false);
    expect(isSegmentBlockedByStructures(0, 5 + radius + 0.1, 10, 5 + radius + 0.1, hut)).toBe(
      false,
    );
    // Same point twice
    expect(isSegmentBlockedByStructures(0, 0, 0, 0, hut)).toBe(false);
  });

  it("seals a snapped 1x1 base from every bearing until its door opens", () => {
    const flat = (): number => 2;
    for (const yaw of [0, 0.7]) {
      const base = makeBlocker("foundation", { yaw });
      const placed: StructureBlocker[] = [base];
      const addAt = (kind: StructureKind, localX: number, localZ: number): void => {
        const pose = computeModularSnapPose(
          kind,
          ...toWorld(base, localX, localZ),
          0,
          placed,
          flat,
        );
        expect(pose.snapped).toBe(true);
        placed.push(makeBlocker(kind, pose));
      };
      addAt("wall", 1.4, 0);
      addAt("wall", -1.4, 0);
      addAt("wall", 0, 1.4);
      addAt("doorframe", 0, -1.4);
      addAt("roof", 0, 0);

      for (let deg = 0; deg < 360; deg += 1) {
        const angle = (deg * Math.PI) / 180;
        expect(
          isSegmentBlockedByStructures(0, 0, Math.cos(angle) * 5, Math.sin(angle) * 5, placed),
        ).toBe(true);
      }
      // Inside the room nothing is in the way
      expect(isSegmentBlockedByStructures(-0.8, -0.8, 0.8, 0.8, placed)).toBe(false);

      const opened = placed.map((st) => ({ ...st, doorOpen: st.kind === "doorframe" }));
      const outside = toWorld(base, 0, -5);
      expect(isSegmentBlockedByStructures(0, 0, ...outside, placed)).toBe(true);
      expect(isSegmentBlockedByStructures(0, 0, ...outside, opened)).toBe(false);
      expect(isSegmentBlockedByStructures(0, 0, ...toWorld(base, 0, 5), opened)).toBe(true);
    }
  });

  it("ignores floors, roofs, stations, and an empty list", () => {
    const passable: readonly StructureKind[] = [
      "foundation",
      "roof",
      "campfire",
      "storage-box",
      "smithy",
    ];
    expect(
      isSegmentBlockedByStructures(
        -5,
        0,
        5,
        0,
        passable.map((kind) => makeBlocker(kind)),
      ),
    ).toBe(false);
    expect(isSegmentBlockedByStructures(-5, 0, 5, 0, [])).toBe(false);
  });
});

describe("sampleStructureFloorHeight", () => {
  it("returns the slab top at the centre and edge, and null off the slab", () => {
    for (const yaw of [0, Math.PI / 4]) {
      const slab = makeBlocker("foundation", { x: 10, z: -20, y: 2, yaw });
      const sample = (localX: number, localZ: number): number | null =>
        sampleStructureFloorHeight(...toWorld(slab, localX, localZ), 10, [slab]);
      const top = 2 + FOUNDATION_SLAB_HEIGHT;
      expect(sample(0, 0)).toBe(top);
      expect(sample(SNAP_GRID_SIZE / 2, 0)).toBe(top);
      expect(sample(-1.59, 1.59)).toBe(top);
      expect(sample(1.7, 0)).toBeNull();
      expect(sample(0, -1.7)).toBeNull();
    }
  });

  it("picks the highest slab not above maxY", () => {
    const slabs = [
      makeBlocker("foundation", { y: 4 }),
      makeBlocker("foundation", { y: 2 }),
      makeBlocker("roof", { y: 3 }),
    ];
    expect(sampleStructureFloorHeight(0, 0, 10, slabs)).toBe(4 + FOUNDATION_SLAB_HEIGHT);
    expect(sampleStructureFloorHeight(0, 0, 4 + FOUNDATION_SLAB_HEIGHT, slabs)).toBe(
      4 + FOUNDATION_SLAB_HEIGHT,
    );
    expect(sampleStructureFloorHeight(0, 0, 3.5, slabs)).toBe(2 + FOUNDATION_SLAB_HEIGHT);
    expect(sampleStructureFloorHeight(0, 0, 2.3, slabs)).toBeNull();
    expect(sampleStructureFloorHeight(0, 0, 10, [])).toBeNull();
  });
});
