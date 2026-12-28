import {
  ALL_RESOURCE_IDS,
  CRAFT_RECIPES,
  DINO_SPECIES_SPECS,
  RESOURCE_WEIGHTS,
  SNAP_GRID_SIZE,
  WATER_Y,
} from "./constants.ts";
import type {
  DinoSpeciesId,
  DinoStatKey,
  ResourceId,
  StructureKind,
  StructureTier,
} from "./types.ts";

export const PLAYER_RAW_MEAT_SPOIL_SECONDS = 90;
export const CONTAINER_RAW_MEAT_SPOIL_SECONDS = 360;
export const PLAYER_COOKED_MEAT_SPOIL_SECONDS = 360;
export const CONTAINER_COOKED_MEAT_SPOIL_SECONDS = 1440;
export const PLAYER_BERRY_SPOIL_SECONDS = 240;
export const CONTAINER_BERRY_SPOIL_SECONDS = 960;

export const CAMPFIRE_COOK_SECONDS = 8;
export const FORGE_SMELT_SECONDS = 10;
export const MODULAR_WALL_HEIGHT = 2.8;
export const HOME_HYPO_INSULATION = 112;
export const HOME_HYPER_INSULATION = 56;
export const OXYGEN_DRAIN_PER_SEC = 7.5;
export const OXYGEN_RECOVER_PER_SEC = 28;
export const SUFFOCATION_DAMAGE_PER_SEC = 6;

export interface SpoilageState {
  rawMeatTimer: number;
  cookedMeatTimer: number;
  berryTimer: number;
}

export interface SpoilageResult {
  readonly meatSpoiled: number;
  readonly cookedMeatSpoiled: number;
  readonly berriesSpoiled: number;
}

export interface StationProcessTarget {
  readonly kind: StructureKind;
  lit: boolean;
  fuelSeconds: number;
  maxFuelSeconds: number;
  pendingCharcoalFromFuel: boolean;
  processProgress: number;
  inventory: Partial<Record<ResourceId, number>>;
}

export interface StationProcessResult {
  readonly stateChanged: boolean;
  readonly inventoryChanged: boolean;
  readonly cookedMeat: number;
  readonly smeltedIngots: number;
  readonly producedCharcoal: number;
  readonly extinguished: boolean;
}

export interface StructureSpatialNode {
  readonly kind: StructureKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly doorOpen: boolean;
}

export interface ModularSnapResult {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly snapped: boolean;
  readonly valid: boolean;
}

export interface ShelterEvaluation {
  readonly sheltered: boolean;
  readonly hasHomeShelter: boolean;
  readonly warmthBonusC: number;
  readonly hypoInsulation: number;
  readonly hyperInsulation: number;
}

const FUEL_ORDER: readonly ResourceId[] = ["thatch", "wood", "flintpowder"];

export function createSpoilageState(): SpoilageState {
  return { rawMeatTimer: 0, cookedMeatTimer: 0, berryTimer: 0 };
}

export function isContainerStructureKind(kind: StructureKind): boolean {
  return (
    kind === "storage-box" ||
    kind === "campfire" ||
    kind === "mortar-pestle" ||
    kind === "refining-forge" ||
    kind === "smithy"
  );
}

export function isBurnableStationKind(kind: StructureKind): boolean {
  return kind === "campfire" || kind === "refining-forge";
}

export function isModularStructureKind(kind: StructureKind): boolean {
  return kind === "foundation" || kind === "wall" || kind === "doorframe" || kind === "roof";
}

export function getStructureMaxWeight(kind: StructureKind): number {
  switch (kind) {
    case "storage-box":
      return 300;
    case "smithy":
      return 400;
    case "refining-forge":
      return 300;
    case "mortar-pestle":
      return 180;
    case "campfire":
      return 120;
    default:
      return 0;
  }
}

export function getFuelSpec(
  resource: ResourceId,
): { readonly seconds: number; readonly yieldsCharcoal: boolean } | null {
  switch (resource) {
    case "thatch":
      return { seconds: 12, yieldsCharcoal: false };
    case "wood":
      return { seconds: 36, yieldsCharcoal: true };
    case "flintpowder":
      return { seconds: 72, yieldsCharcoal: false };
    default:
      return null;
  }
}

export function consumeNextFuelItem(inventory: Partial<Record<ResourceId, number>>): {
  readonly resource: ResourceId;
  readonly seconds: number;
  readonly yieldsCharcoal: boolean;
} | null {
  for (const res of FUEL_ORDER) {
    const qty = inventory[res] ?? 0;
    if (qty > 0) {
      const spec = getFuelSpec(res);
      if (!spec) {
        continue;
      }
      const remaining = qty - 1;
      if (remaining > 0) {
        inventory[res] = remaining;
      } else {
        Reflect.deleteProperty(inventory, res);
      }
      return {
        resource: res,
        seconds: spec.seconds,
        yieldsCharcoal: spec.yieldsCharcoal,
      };
    }
  }
  return null;
}

export function stepFoodSpoilage(
  inventory: Partial<Record<ResourceId, number>>,
  state: SpoilageState,
  dt: number,
  isContainer: boolean,
): SpoilageResult {
  if (dt <= 0) {
    return { meatSpoiled: 0, cookedMeatSpoiled: 0, berriesSpoiled: 0 };
  }
  const meatDuration = isContainer
    ? CONTAINER_RAW_MEAT_SPOIL_SECONDS
    : PLAYER_RAW_MEAT_SPOIL_SECONDS;
  const cookedDuration = isContainer
    ? CONTAINER_COOKED_MEAT_SPOIL_SECONDS
    : PLAYER_COOKED_MEAT_SPOIL_SECONDS;
  const berryDuration = isContainer ? CONTAINER_BERRY_SPOIL_SECONDS : PLAYER_BERRY_SPOIL_SECONDS;

  let meatSpoiled = 0;
  const rawMeat = inventory.rawMeat ?? 0;
  if (rawMeat <= 0) {
    state.rawMeatTimer = 0;
  } else {
    if (state.rawMeatTimer <= 0) {
      state.rawMeatTimer = meatDuration;
    }
    state.rawMeatTimer -= dt;
    while (state.rawMeatTimer <= 0 && (inventory.rawMeat ?? 0) > 0) {
      const nextRaw = (inventory.rawMeat ?? 0) - 1;
      if (nextRaw > 0) {
        inventory.rawMeat = nextRaw;
      } else {
        delete inventory.rawMeat;
      }
      inventory.spoiledMeat = (inventory.spoiledMeat ?? 0) + 1;
      meatSpoiled += 1;
      if (nextRaw > 0) {
        state.rawMeatTimer += meatDuration;
      } else {
        state.rawMeatTimer = 0;
      }
    }
  }

  let cookedMeatSpoiled = 0;
  const cookedMeat = inventory.cookedMeat ?? 0;
  if (cookedMeat <= 0) {
    state.cookedMeatTimer = 0;
  } else {
    if (state.cookedMeatTimer <= 0) {
      state.cookedMeatTimer = cookedDuration;
    }
    state.cookedMeatTimer -= dt;
    while (state.cookedMeatTimer <= 0 && (inventory.cookedMeat ?? 0) > 0) {
      const nextCooked = (inventory.cookedMeat ?? 0) - 1;
      if (nextCooked > 0) {
        inventory.cookedMeat = nextCooked;
      } else {
        delete inventory.cookedMeat;
      }
      inventory.spoiledMeat = (inventory.spoiledMeat ?? 0) + 1;
      cookedMeatSpoiled += 1;
      if (nextCooked > 0) {
        state.cookedMeatTimer += cookedDuration;
      } else {
        state.cookedMeatTimer = 0;
      }
    }
  }

  let berriesSpoiled = 0;
  const totalBerries = (inventory.sweetberry ?? 0) + (inventory.drowsyberry ?? 0);
  if (totalBerries <= 0) {
    state.berryTimer = 0;
  } else {
    if (state.berryTimer <= 0) {
      state.berryTimer = berryDuration;
    }
    state.berryTimer -= dt;
    while (
      state.berryTimer <= 0 &&
      (inventory.sweetberry ?? 0) + (inventory.drowsyberry ?? 0) > 0
    ) {
      if ((inventory.sweetberry ?? 0) > 0) {
        const nextSweet = (inventory.sweetberry ?? 0) - 1;
        if (nextSweet > 0) {
          inventory.sweetberry = nextSweet;
        } else {
          delete inventory.sweetberry;
        }
      } else if ((inventory.drowsyberry ?? 0) > 0) {
        const nextDrowsy = (inventory.drowsyberry ?? 0) - 1;
        if (nextDrowsy > 0) {
          inventory.drowsyberry = nextDrowsy;
        } else {
          delete inventory.drowsyberry;
        }
      }
      berriesSpoiled += 1;
      if ((inventory.sweetberry ?? 0) + (inventory.drowsyberry ?? 0) > 0) {
        state.berryTimer += berryDuration;
      } else {
        state.berryTimer = 0;
      }
    }
  }

  return { meatSpoiled, cookedMeatSpoiled, berriesSpoiled };
}

export function stepStationProcessing(
  station: StationProcessTarget,
  dt: number,
): StationProcessResult {
  if (!isBurnableStationKind(station.kind) || dt <= 0) {
    return {
      stateChanged: false,
      inventoryChanged: false,
      cookedMeat: 0,
      smeltedIngots: 0,
      producedCharcoal: 0,
      extinguished: false,
    };
  }

  if (!station.lit) {
    const hadProgress = station.processProgress > 0;
    if (hadProgress) {
      station.processProgress = 0;
    }
    return {
      stateChanged: hadProgress,
      inventoryChanged: false,
      cookedMeat: 0,
      smeltedIngots: 0,
      producedCharcoal: 0,
      extinguished: false,
    };
  }

  const prevCeilFuel = Math.ceil(station.fuelSeconds);
  const prevProgressBucket = Math.floor(station.processProgress * 20);
  let inventoryChanged = false;
  let stateChanged = false;
  let cookedMeat = 0;
  let smeltedIngots = 0;
  let producedCharcoal = 0;
  let extinguished = false;

  if (station.fuelSeconds <= 0) {
    const nextFuel = consumeNextFuelItem(station.inventory);
    if (!nextFuel) {
      station.lit = false;
      station.processProgress = 0;
      return {
        stateChanged: true,
        inventoryChanged: false,
        cookedMeat: 0,
        smeltedIngots: 0,
        producedCharcoal: 0,
        extinguished: true,
      };
    }
    station.fuelSeconds = nextFuel.seconds;
    station.maxFuelSeconds = Math.max(station.maxFuelSeconds, nextFuel.seconds);
    station.pendingCharcoalFromFuel = nextFuel.yieldsCharcoal;
    inventoryChanged = true;
    stateChanged = true;
  }

  const fuelBefore = station.fuelSeconds;
  const activeDt = Math.min(dt, fuelBefore);
  station.fuelSeconds = Math.max(0, station.fuelSeconds - dt);

  let willExtinguish = false;
  if (station.fuelSeconds <= 0) {
    if (station.pendingCharcoalFromFuel) {
      station.inventory.charcoal = (station.inventory.charcoal ?? 0) + 1;
      producedCharcoal += 1;
      station.pendingCharcoalFromFuel = false;
      inventoryChanged = true;
    }
    const refill = consumeNextFuelItem(station.inventory);
    if (refill) {
      const leftoverDt = Math.max(0, dt - fuelBefore);
      station.fuelSeconds = Math.max(0, refill.seconds - leftoverDt);
      station.maxFuelSeconds = Math.max(station.maxFuelSeconds, refill.seconds);
      station.pendingCharcoalFromFuel = refill.yieldsCharcoal;
      inventoryChanged = true;
      stateChanged = true;
    } else {
      willExtinguish = true;
    }
  }

  const processDt = willExtinguish ? activeDt : dt;
  if (processDt > 0) {
    if (station.kind === "campfire") {
      if ((station.inventory.rawMeat ?? 0) > 0) {
        station.processProgress += processDt / CAMPFIRE_COOK_SECONDS;
        while (station.processProgress >= 1 && (station.inventory.rawMeat ?? 0) > 0) {
          const nextRaw = (station.inventory.rawMeat ?? 0) - 1;
          if (nextRaw > 0) {
            station.inventory.rawMeat = nextRaw;
          } else {
            delete station.inventory.rawMeat;
          }
          station.inventory.cookedMeat = (station.inventory.cookedMeat ?? 0) + 1;
          cookedMeat += 1;
          station.processProgress -= 1;
          inventoryChanged = true;
          stateChanged = true;
        }
        if ((station.inventory.rawMeat ?? 0) <= 0) {
          station.processProgress = 0;
        }
      } else if (station.processProgress !== 0) {
        station.processProgress = 0;
        stateChanged = true;
      }
    } else if (station.kind === "refining-forge") {
      if ((station.inventory.metalOre ?? 0) >= 2) {
        station.processProgress += processDt / FORGE_SMELT_SECONDS;
        while (station.processProgress >= 1 && (station.inventory.metalOre ?? 0) >= 2) {
          const nextOre = (station.inventory.metalOre ?? 0) - 2;
          if (nextOre > 0) {
            station.inventory.metalOre = nextOre;
          } else {
            delete station.inventory.metalOre;
          }
          station.inventory.metalIngot = (station.inventory.metalIngot ?? 0) + 1;
          smeltedIngots += 1;
          station.processProgress -= 1;
          inventoryChanged = true;
          stateChanged = true;
        }
        if ((station.inventory.metalOre ?? 0) < 2) {
          station.processProgress = 0;
        }
      } else if (station.processProgress !== 0) {
        station.processProgress = 0;
        stateChanged = true;
      }
    }
  }

  if (willExtinguish) {
    station.lit = false;
    station.processProgress = 0;
    extinguished = true;
    stateChanged = true;
  }

  if (
    Math.ceil(station.fuelSeconds) !== prevCeilFuel ||
    Math.floor(station.processProgress * 20) !== prevProgressBucket
  ) {
    stateChanged = true;
  }

  return {
    stateChanged,
    inventoryChanged,
    cookedMeat,
    smeltedIngots,
    producedCharcoal,
    extinguished,
  };
}

export function computeInventoryWeight(
  inventory: Readonly<Partial<Record<ResourceId, number>>>,
  metalWeightMult = 1,
): number {
  let total = 0;
  for (const key of ALL_RESOURCE_IDS) {
    const qty = inventory[key] ?? 0;
    if (qty <= 0) {
      continue;
    }
    const mult = key === "metalOre" || key === "metalIngot" ? metalWeightMult : 1;
    total += qty * RESOURCE_WEIGHTS[key] * mult;
  }
  return Math.round(total * 10) / 10;
}

export function transferInventoryItem(
  playerResources: Record<ResourceId, number>,
  containerInventory: Partial<Record<ResourceId, number>>,
  resource: ResourceId,
  delta: number,
  containerMaxWeight: number,
  containerMetalWeightMult = 1,
): number {
  if (!Number.isFinite(delta) || delta === 0) {
    return 0;
  }
  const requested = Math.trunc(delta);
  if (requested === 0) {
    return 0;
  }

  if (requested > 0) {
    const available = playerResources[resource];
    if (available <= 0) {
      return 0;
    }
    const unitWeight =
      RESOURCE_WEIGHTS[resource] *
      (resource === "metalOre" || resource === "metalIngot" ? containerMetalWeightMult : 1);
    const currentWeight = computeInventoryWeight(containerInventory, containerMetalWeightMult);
    const remainingCapacity = Math.max(0, containerMaxWeight - currentWeight);
    const fitCount =
      unitWeight > 0 ? Math.floor((remainingCapacity + 1e-6) / unitWeight) : requested;
    const moved = Math.min(requested, available, fitCount);
    if (moved <= 0) {
      return 0;
    }
    playerResources[resource] -= moved;
    containerInventory[resource] = (containerInventory[resource] ?? 0) + moved;
    return moved;
  }

  const takeRequested = -requested;
  const inContainer = containerInventory[resource] ?? 0;
  const moved = Math.min(takeRequested, inContainer);
  if (moved <= 0) {
    return 0;
  }
  const remaining = inContainer - moved;
  if (remaining > 0) {
    containerInventory[resource] = remaining;
  } else {
    Reflect.deleteProperty(containerInventory, resource);
  }
  playerResources[resource] += moved;
  return -moved;
}

export function computeModularBuildCosts(
  kind: StructureKind,
  tier: StructureTier,
): Readonly<Partial<Record<ResourceId, number>>> {
  const recipe = CRAFT_RECIPES.find((r) => r.id === kind);
  const base = recipe?.costs ?? {};
  if (!isModularStructureKind(kind) || tier === "thatch") {
    return base;
  }
  if (tier === "wood") {
    return {
      wood: (base.wood ?? 3) * 2,
      thatch: base.thatch ?? 4,
      fiber: base.fiber ?? 2,
    };
  }
  return {
    stone: (base.thatch ?? 5) * 2,
    wood: base.wood ?? 4,
    thatch: Math.max(2, Math.floor((base.thatch ?? 4) / 2)),
  };
}

function wrapAngleRad(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

export function computeModularSnapPose(
  kind: StructureKind,
  rawX: number,
  rawZ: number,
  baseYaw: number,
  existingStructures: readonly StructureSpatialNode[],
  sampleHeight: (x: number, z: number) => number,
): ModularSnapResult {
  const groundY = sampleHeight(rawX, rawZ);
  if (!isModularStructureKind(kind)) {
    return {
      x: rawX,
      y: groundY,
      z: rawZ,
      yaw: wrapAngleRad(baseYaw),
      snapped: false,
      valid: groundY >= 0.15,
    };
  }

  // Find nearest existing foundation for snap alignment
  let nearestFoundation: StructureSpatialNode | null = null;
  let nearestFoundationDist = SNAP_GRID_SIZE * 1.85;
  for (const st of existingStructures) {
    if (st.kind !== "foundation") {
      continue;
    }
    const dist = Math.hypot(rawX - st.x, rawZ - st.z);
    if (dist < nearestFoundationDist) {
      nearestFoundationDist = dist;
      nearestFoundation = st;
    }
  }

  if (kind === "foundation") {
    if (nearestFoundation) {
      const cos = Math.cos(nearestFoundation.yaw);
      const sin = Math.sin(nearestFoundation.yaw);
      const dx = rawX - nearestFoundation.x;
      const dz = rawZ - nearestFoundation.z;
      const localX = dx * cos - dz * sin;
      const localZ = dx * sin + dz * cos;
      let cellX = 0;
      let cellZ = 0;
      if (Math.abs(localX) >= Math.abs(localZ)) {
        cellX = localX >= 0 ? 1 : -1;
      } else {
        cellZ = localZ >= 0 ? 1 : -1;
      }
      const wx = nearestFoundation.x + (cellX * cos + cellZ * sin) * SNAP_GRID_SIZE;
      const wz = nearestFoundation.z + (-cellX * sin + cellZ * cos) * SNAP_GRID_SIZE;
      const wy = Math.max(nearestFoundation.y, sampleHeight(wx, wz));
      const occupied = existingStructures.some(
        (st) => st.kind === "foundation" && Math.hypot(st.x - wx, st.z - wz) < 1.2,
      );
      return {
        x: wx,
        y: wy,
        z: wz,
        yaw: nearestFoundation.yaw,
        snapped: true,
        valid: !occupied && sampleHeight(wx, wz) >= -0.2,
      };
    }
    const quantizedYaw = wrapAngleRad(Math.round(baseYaw / (Math.PI / 2)) * (Math.PI / 2));
    return {
      x: rawX,
      y: groundY,
      z: rawZ,
      yaw: quantizedYaw,
      snapped: false,
      valid: groundY >= 0.15,
    };
  }

  if (kind === "wall" || kind === "doorframe") {
    if (nearestFoundation && nearestFoundationDist <= SNAP_GRID_SIZE * 1.4) {
      const cos = Math.cos(nearestFoundation.yaw);
      const sin = Math.sin(nearestFoundation.yaw);
      const dx = rawX - nearestFoundation.x;
      const dz = rawZ - nearestFoundation.z;
      const localX = dx * cos - dz * sin;
      const localZ = dx * sin + dz * cos;
      const half = SNAP_GRID_SIZE * 0.5;
      let edgeLocalX = 0;
      let edgeLocalZ = 0;
      let edgeYaw: number;
      if (Math.abs(localX) >= Math.abs(localZ)) {
        edgeLocalX = localX >= 0 ? half : -half;
        edgeYaw = wrapAngleRad(nearestFoundation.yaw + Math.PI / 2);
      } else {
        edgeLocalZ = localZ >= 0 ? half : -half;
        edgeYaw = nearestFoundation.yaw;
      }
      const wx = nearestFoundation.x + edgeLocalX * cos + edgeLocalZ * sin;
      const wz = nearestFoundation.z - edgeLocalX * sin + edgeLocalZ * cos;
      const occupied = existingStructures.some(
        (st) =>
          (st.kind === "wall" || st.kind === "doorframe") && Math.hypot(st.x - wx, st.z - wz) < 0.8,
      );
      return {
        x: wx,
        y: nearestFoundation.y,
        z: wz,
        yaw: edgeYaw,
        snapped: true,
        valid: !occupied,
      };
    }
    return {
      x: rawX,
      y: groundY,
      z: rawZ,
      yaw: wrapAngleRad(baseYaw),
      snapped: false,
      valid: groundY >= 0.15,
    };
  }

  // Roof snaps directly atop nearest foundation
  if (nearestFoundation && nearestFoundationDist <= SNAP_GRID_SIZE * 1.4) {
    const occupied = existingStructures.some(
      (st) =>
        st.kind === "roof" &&
        Math.hypot(st.x - nearestFoundation.x, st.z - nearestFoundation.z) < 1.2,
    );
    return {
      x: nearestFoundation.x,
      y: nearestFoundation.y + MODULAR_WALL_HEIGHT,
      z: nearestFoundation.z,
      yaw: nearestFoundation.yaw,
      snapped: true,
      valid: !occupied,
    };
  }

  return {
    x: rawX,
    y: groundY + MODULAR_WALL_HEIGHT,
    z: rawZ,
    yaw: wrapAngleRad(baseYaw),
    snapped: false,
    valid: false,
  };
}

export function evaluateShelterStatus(
  playerX: number,
  playerY: number,
  playerZ: number,
  structures: readonly StructureSpatialNode[],
): ShelterEvaluation {
  let sheltered = false;
  let hasHomeShelter = false;
  let warmthBonusC = 0;

  for (const st of structures) {
    const dist = Math.hypot(st.x - playerX, st.z - playerZ);
    if (st.kind === "wood-shelter" && dist <= 6.5) {
      sheltered = true;
      warmthBonusC = Math.max(warmthBonusC, 11);
      if (dist <= 3.8) {
        hasHomeShelter = true;
      }
    } else if (st.kind === "thatch-hut" && dist <= 5.5) {
      sheltered = true;
      warmthBonusC = Math.max(warmthBonusC, 8);
      if (dist <= 3.4) {
        hasHomeShelter = true;
      }
    }
  }

  // Check modular snap-grid enclosure (foundation + overhead roof + walls/doorframes)
  let onFoundation: StructureSpatialNode | null = null;
  for (const st of structures) {
    if (
      st.kind === "foundation" &&
      Math.hypot(st.x - playerX, st.z - playerZ) <= SNAP_GRID_SIZE * 0.65
    ) {
      onFoundation = st;
      break;
    }
  }

  let hasOverheadRoof = false;
  for (const st of structures) {
    if (
      st.kind === "roof" &&
      Math.hypot(st.x - playerX, st.z - playerZ) <= SNAP_GRID_SIZE * 0.72 &&
      st.y >= playerY + 1.0
    ) {
      hasOverheadRoof = true;
      break;
    }
  }

  if (hasOverheadRoof) {
    sheltered = true;
    warmthBonusC = Math.max(warmthBonusC, 6);
    if (onFoundation) {
      let surroundingWalls = 0;
      for (const st of structures) {
        if (
          (st.kind === "wall" || st.kind === "doorframe") &&
          Math.hypot(st.x - onFoundation.x, st.z - onFoundation.z) <= SNAP_GRID_SIZE * 0.95
        ) {
          surroundingWalls += 1;
        }
      }
      if (surroundingWalls >= 2) {
        hasHomeShelter = true;
        warmthBonusC = Math.max(warmthBonusC, 10);
      }
    }
  }

  return {
    sheltered,
    hasHomeShelter,
    warmthBonusC,
    hypoInsulation: hasHomeShelter ? HOME_HYPO_INSULATION : 0,
    hyperInsulation: hasHomeShelter ? HOME_HYPER_INSULATION : 0,
  };
}

export function pushOutFromOrientedWall(
  pos: { x: number; z: number },
  wx: number,
  wz: number,
  yaw: number,
  halfLength: number,
  halfThickness: number,
  entityRadius: number,
): void {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const dx = pos.x - wx;
  const dz = pos.z - wz;
  const localX = dx * cos - dz * sin;
  const localZ = dx * sin + dz * cos;

  const clampedX = Math.max(-halfLength, Math.min(halfLength, localX));
  const clampedZ = Math.max(-halfThickness, Math.min(halfThickness, localZ));
  const diffX = localX - clampedX;
  const diffZ = localZ - clampedZ;
  const distSq = diffX * diffX + diffZ * diffZ;
  if (distSq >= entityRadius * entityRadius) {
    return;
  }

  let nextLocalX = localX;
  let nextLocalZ: number;
  if (distSq < 1e-6) {
    const pushSign = localZ >= 0 ? 1 : -1;
    nextLocalZ = pushSign * (halfThickness + entityRadius);
  } else {
    const dist = Math.sqrt(distSq);
    const scale = entityRadius / dist;
    nextLocalX = clampedX + diffX * scale;
    nextLocalZ = clampedZ + diffZ * scale;
  }

  pos.x = wx + nextLocalX * cos + nextLocalZ * sin;
  pos.z = wz - nextLocalX * sin + nextLocalZ * cos;
}

export function stepOxygenVital(
  oxygen: number,
  maxOxygen: number,
  underwater: boolean,
  dt: number,
): { readonly oxygen: number; readonly suffocationDamage: number } {
  if (dt <= 0) {
    return { oxygen, suffocationDamage: 0 };
  }
  if (underwater) {
    const nextOxygen = Math.max(0, oxygen - OXYGEN_DRAIN_PER_SEC * dt);
    const suffocationDamage = nextOxygen <= 0 ? SUFFOCATION_DAMAGE_PER_SEC * dt : 0;
    return { oxygen: nextOxygen, suffocationDamage };
  }
  return {
    oxygen: Math.min(maxOxygen, oxygen + OXYGEN_RECOVER_PER_SEC * dt),
    suffocationDamage: 0,
  };
}

export function computeUnderwaterVerticalStep(
  currentY: number,
  groundY: number,
  pitch: number,
  forwardInput: number,
  swimSpeed: number,
  jumpHeld: boolean,
  diveHeld: boolean,
  dt: number,
): { readonly y: number; readonly underwater: boolean } {
  let vy = Math.sin(pitch) * forwardInput * swimSpeed;
  if (jumpHeld) {
    vy += swimSpeed * 0.9;
  }
  if (diveHeld) {
    vy -= swimSpeed * 0.9;
  }
  const seabedFloor = groundY + 0.35;
  const surfaceCeiling = Math.max(seabedFloor, WATER_Y - 0.72);
  const nextY = Math.max(seabedFloor, Math.min(surfaceCeiling, currentY + vy * dt));
  const underwater = groundY <= WATER_Y - 0.85 && nextY <= WATER_Y - 1.2;
  return { y: nextY, underwater };
}

export function getDinoXpToNextLevel(level: number): number {
  return 40 + Math.max(0, level - 1) * 10;
}

export function computeDinoMaxStats(
  species: DinoSpeciesId,
  level: number,
  statLevels: Readonly<Record<DinoStatKey, number>>,
): {
  readonly maxHp: number;
  readonly maxStamina: number;
  readonly maxWeight: number;
  readonly meleeMult: number;
} {
  const spec = DINO_SPECIES_SPECS[species];
  const baseLevelHp = Math.round(spec.baseHp * (1 + (level - 1) * 0.04));
  const maxHp = baseLevelHp + statLevels.health * Math.max(15, Math.round(spec.baseHp * 0.15));
  const maxStamina =
    spec.baseStamina + statLevels.stamina * Math.max(12, Math.round(spec.baseStamina * 0.12));
  const maxWeight = Math.round(140 + spec.baseHp * 0.45) + statLevels.weight * 40;
  const meleeMult = 1 + statLevels.melee * 0.1;
  return { maxHp, maxStamina, maxWeight, meleeMult };
}

export function formatDinoStatGainLabel(species: DinoSpeciesId, stat: DinoStatKey): string {
  const spec = DINO_SPECIES_SPECS[species];
  switch (stat) {
    case "health":
      return `+${String(Math.max(15, Math.round(spec.baseHp * 0.15)))}`;
    case "stamina":
      return `+${String(Math.max(12, Math.round(spec.baseStamina * 0.12)))}`;
    case "weight":
      return "+40";
    case "melee":
      return "+10%";
  }
}

export function computeSaddleDamageMultiplier(saddleArmor: number): number {
  if (!Number.isFinite(saddleArmor) || saddleArmor <= 0) {
    return 1;
  }
  if (saddleArmor <= 25) {
    return Math.round((1 - (saddleArmor / 25) * 0.35) * 1000) / 1000;
  }
  return Math.max(0.35, Math.round((0.65 - (saddleArmor - 25) * 0.004) * 1000) / 1000);
}
