import { describe, expect, it } from "vitest";
import { SNAP_GRID_SIZE, WATER_Y } from "./constants.ts";
import {
  CAMPFIRE_COOK_SECONDS,
  CONTAINER_BERRY_SPOIL_SECONDS,
  CONTAINER_COOKED_MEAT_SPOIL_SECONDS,
  CONTAINER_RAW_MEAT_SPOIL_SECONDS,
  FORGE_SMELT_SECONDS,
  HOME_HYPER_INSULATION,
  HOME_HYPO_INSULATION,
  MODULAR_WALL_HEIGHT,
  OXYGEN_DRAIN_PER_SEC,
  OXYGEN_RECOVER_PER_SEC,
  PLAYER_BERRY_SPOIL_SECONDS,
  PLAYER_COOKED_MEAT_SPOIL_SECONDS,
  PLAYER_RAW_MEAT_SPOIL_SECONDS,
  SUFFOCATION_DAMAGE_PER_SEC,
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
  pushOutFromOrientedWall,
  stepFoodSpoilage,
  stepOxygenVital,
  stepStationProcessing,
  transferInventoryItem,
  type StationProcessTarget,
  type StructureSpatialNode,
} from "./survivalSystems.ts";
import type { ResourceId } from "./types.ts";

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
    expect(playerInv.rawMeat).toBeUndefined();
    expect(playerInv.spoiledMeat).toBe(2);
    expect(playerInv.sweetberry).toBeUndefined();
    expect(playerInv.drowsyberry).toBe(1);

    // Drowsyberry spoils after another 240s
    const r3 = stepFoodSpoilage(playerInv, playerState, PLAYER_BERRY_SPOIL_SECONDS, false);
    expect(r3.berriesSpoiled).toBe(1);
    expect(playerInv.drowsyberry).toBeUndefined();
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
    expect(cookedPlayerInv.cookedMeat).toBeUndefined();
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
