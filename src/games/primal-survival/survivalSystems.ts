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
/** Height of a foundation's walkable top above its `y` (worldBuilder slab: 0.36 m box based at `y`). */
export const FOUNDATION_SLAB_HEIGHT = 0.36;
/** Huts are solid round obstacles; these match the player and dinosaur collision radii. */
export const THATCH_HUT_FOOTPRINT_RADIUS = 1.85;
export const WOOD_SHELTER_FOOTPRINT_RADIUS = 2.15;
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

/** Minimal placed-structure view shared by snapping, line-of-attack, and floor queries. */
export interface StructureBlocker {
  readonly kind: StructureKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly doorOpen: boolean;
}

export type StructureSpatialNode = StructureBlocker;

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

const HALF_CELL = SNAP_GRID_SIZE * 0.5;
/** Overlap at panel ends and slab edges so neighbouring pieces never leave a rounding-error gap. */
const PIECE_SEAM_OVERLAP = 0.02;
/** Half thickness of the rendered wall panel, door leaf, and doorframe piers. */
const WALL_HALF_THICKNESS = 0.11;
/** Half width of the opening between a doorframe's two 1 m piers. */
const DOORWAY_HALF_WIDTH = 0.6;

/**
 * How fast an emptied stack's spoil timer eases back to fresh, relative to real time. Well below 1,
 * so rotating the same food between the player and a few boxes still ages it.
 */
const EMPTY_STACK_TIMER_RECOVERY_RATE = 0.25;

const NOTHING_SPOILED: SpoilageResult = Object.freeze({
  meatSpoiled: 0,
  cookedMeatSpoiled: 0,
  berriesSpoiled: 0,
});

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
    const qty = readCount(inventory, res);
    if (qty > 0) {
      const spec = getFuelSpec(res);
      if (!spec) {
        continue;
      }
      writeCount(inventory, res, qty - 1, true);
      return {
        resource: res,
        seconds: spec.seconds,
        yieldsCharcoal: spec.yieldsCharcoal,
      };
    }
  }
  return null;
}

/** Reads a stack size, treating missing, NaN, infinite, and negative counts as empty. */
function readCount(
  inventory: Readonly<Partial<Record<ResourceId, number>>>,
  resource: ResourceId,
): number {
  const qty = inventory[resource];
  return qty !== undefined && Number.isFinite(qty) && qty > 0 ? qty : 0;
}

/**
 * Writes a stack size. Containers drop empty stacks, but the player's inventory is a full record
 * that callers add to with `+=`, so it must keep a finite `0`.
 */
function writeCount(
  inventory: Partial<Record<ResourceId, number>>,
  resource: ResourceId,
  qty: number,
  isContainer: boolean,
): void {
  if (qty > 0) {
    inventory[resource] = qty;
  } else if (isContainer) {
    Reflect.deleteProperty(inventory, resource);
  } else {
    inventory[resource] = 0;
  }
}

/**
 * Advances one spoil timer and returns how many units spoiled. An emptied stack keeps its timer, so
 * moving food out and back cannot refresh it; the timer only eases back to fresh over time.
 */
function stepSpoilTimer(
  state: SpoilageState,
  timerKey: keyof SpoilageState,
  stock: number,
  duration: number,
  dt: number,
): number {
  const timer = state[timerKey];
  if (stock <= 0) {
    const recovered = timer > 0 ? timer + dt * EMPTY_STACK_TIMER_RECOVERY_RATE : 0;
    state[timerKey] = recovered < duration ? recovered : 0;
    return 0;
  }
  let remaining = (timer > 0 ? timer : duration) - dt;
  let spoiled = 0;
  while (remaining <= 0 && spoiled < stock) {
    spoiled += 1;
    remaining = spoiled < stock ? remaining + duration : 0;
  }
  state[timerKey] = remaining;
  return spoiled;
}

export function stepFoodSpoilage(
  inventory: Partial<Record<ResourceId, number>>,
  state: SpoilageState,
  dt: number,
  isContainer: boolean,
): SpoilageResult {
  if (dt <= 0) {
    return NOTHING_SPOILED;
  }

  const rawMeat = readCount(inventory, "rawMeat");
  const meatSpoiled = stepSpoilTimer(
    state,
    "rawMeatTimer",
    rawMeat,
    isContainer ? CONTAINER_RAW_MEAT_SPOIL_SECONDS : PLAYER_RAW_MEAT_SPOIL_SECONDS,
    dt,
  );
  const cookedMeat = readCount(inventory, "cookedMeat");
  const cookedMeatSpoiled = stepSpoilTimer(
    state,
    "cookedMeatTimer",
    cookedMeat,
    isContainer ? CONTAINER_COOKED_MEAT_SPOIL_SECONDS : PLAYER_COOKED_MEAT_SPOIL_SECONDS,
    dt,
  );
  const sweetberry = readCount(inventory, "sweetberry");
  const drowsyberry = readCount(inventory, "drowsyberry");
  const berriesSpoiled = stepSpoilTimer(
    state,
    "berryTimer",
    sweetberry + drowsyberry,
    isContainer ? CONTAINER_BERRY_SPOIL_SECONDS : PLAYER_BERRY_SPOIL_SECONDS,
    dt,
  );

  if (meatSpoiled === 0 && cookedMeatSpoiled === 0 && berriesSpoiled === 0) {
    return NOTHING_SPOILED;
  }
  if (meatSpoiled > 0) {
    writeCount(inventory, "rawMeat", rawMeat - meatSpoiled, isContainer);
  }
  if (cookedMeatSpoiled > 0) {
    writeCount(inventory, "cookedMeat", cookedMeat - cookedMeatSpoiled, isContainer);
  }
  if (meatSpoiled + cookedMeatSpoiled > 0) {
    inventory.spoiledMeat = readCount(inventory, "spoiledMeat") + meatSpoiled + cookedMeatSpoiled;
  }
  if (berriesSpoiled > 0) {
    // Sweetberries spoil before drowsyberries
    const sweetSpoiled = Math.min(sweetberry, berriesSpoiled);
    if (sweetSpoiled > 0) {
      writeCount(inventory, "sweetberry", sweetberry - sweetSpoiled, isContainer);
    }
    if (berriesSpoiled > sweetSpoiled) {
      writeCount(
        inventory,
        "drowsyberry",
        drowsyberry - (berriesSpoiled - sweetSpoiled),
        isContainer,
      );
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
      station.inventory.charcoal = readCount(station.inventory, "charcoal") + 1;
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
      if (readCount(station.inventory, "rawMeat") > 0) {
        station.processProgress += processDt / CAMPFIRE_COOK_SECONDS;
        while (station.processProgress >= 1 && readCount(station.inventory, "rawMeat") > 0) {
          const rawMeat = readCount(station.inventory, "rawMeat");
          writeCount(station.inventory, "rawMeat", rawMeat - 1, true);
          station.inventory.cookedMeat = readCount(station.inventory, "cookedMeat") + 1;
          cookedMeat += 1;
          station.processProgress -= 1;
          inventoryChanged = true;
          stateChanged = true;
        }
        if (readCount(station.inventory, "rawMeat") <= 0) {
          station.processProgress = 0;
        }
      } else if (station.processProgress !== 0) {
        station.processProgress = 0;
        stateChanged = true;
      }
    } else if (station.kind === "refining-forge") {
      if (readCount(station.inventory, "metalOre") >= 2) {
        station.processProgress += processDt / FORGE_SMELT_SECONDS;
        while (station.processProgress >= 1 && readCount(station.inventory, "metalOre") >= 2) {
          const metalOre = readCount(station.inventory, "metalOre");
          writeCount(station.inventory, "metalOre", metalOre - 2, true);
          station.inventory.metalIngot = readCount(station.inventory, "metalIngot") + 1;
          smeltedIngots += 1;
          station.processProgress -= 1;
          inventoryChanged = true;
          stateChanged = true;
        }
        if (readCount(station.inventory, "metalOre") < 2) {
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
    const qty = readCount(inventory, key);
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
    const available = readCount(playerResources, resource);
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
    playerResources[resource] = available - moved;
    containerInventory[resource] = readCount(containerInventory, resource) + moved;
    return moved;
  }

  const takeRequested = -requested;
  const inContainer = readCount(containerInventory, resource);
  const moved = Math.min(takeRequested, inContainer);
  if (moved <= 0) {
    return 0;
  }
  writeCount(containerInventory, resource, inContainer - moved, true);
  playerResources[resource] = readCount(playerResources, resource) + moved;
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

/** Slab test of a wall-local segment against `minX..maxX` by the wall thickness. */
function isLocalSegmentInPanel(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  minX: number,
  maxX: number,
): boolean {
  let tMin = 0;
  let tMax = 1;

  const dx = bx - ax;
  if (Math.abs(dx) < 1e-9) {
    if (ax < minX || ax > maxX) {
      return false;
    }
  } else {
    const t1 = (minX - ax) / dx;
    const t2 = (maxX - ax) / dx;
    tMin = Math.max(tMin, Math.min(t1, t2));
    tMax = Math.min(tMax, Math.max(t1, t2));
  }

  const dz = bz - az;
  if (Math.abs(dz) < 1e-9) {
    if (Math.abs(az) > WALL_HALF_THICKNESS) {
      return false;
    }
  } else {
    const t1 = (-WALL_HALF_THICKNESS - az) / dz;
    const t2 = (WALL_HALF_THICKNESS - az) / dz;
    tMin = Math.max(tMin, Math.min(t1, t2));
    tMax = Math.min(tMax, Math.max(t1, t2));
  }

  return tMin <= tMax;
}

function doesSegmentCrossDiscEdge(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  radius: number,
): boolean {
  const radiusSq = radius * radius;
  const aInside = ax * ax + az * az < radiusSq;
  const bInside = bx * bx + bz * bz < radiusSq;
  if (aInside || bInside) {
    return aInside !== bInside;
  }
  const dx = bx - ax;
  const dz = bz - az;
  const lengthSq = dx * dx + dz * dz;
  if (lengthSq < 1e-12) {
    return false;
  }
  const t = Math.max(0, Math.min(1, -(ax * dx + az * dz) / lengthSq));
  const nearX = ax + dx * t;
  const nearZ = az + dz * t;
  return nearX * nearX + nearZ * nearZ < radiusSq;
}

/**
 * True when a wall, a closed door, a doorframe pier, or a hut / shelter wall lies between two
 * points. Open doorways are passable. Two points inside the same hut have nothing between them.
 */
export function isSegmentBlockedByStructures(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  structures: readonly StructureBlocker[],
): boolean {
  for (let i = 0; i < structures.length; i += 1) {
    const st = structures[i];
    if (!st) {
      continue;
    }
    const relAx = ax - st.x;
    const relAz = az - st.z;
    const relBx = bx - st.x;
    const relBz = bz - st.z;

    if (st.kind === "thatch-hut" || st.kind === "wood-shelter") {
      const radius =
        st.kind === "thatch-hut" ? THATCH_HUT_FOOTPRINT_RADIUS : WOOD_SHELTER_FOOTPRINT_RADIUS;
      if (doesSegmentCrossDiscEdge(relAx, relAz, relBx, relBz, radius)) {
        return true;
      }
      continue;
    }
    if (st.kind !== "wall" && st.kind !== "doorframe") {
      continue;
    }

    // Skip the trigonometry for pieces nowhere near the segment.
    if (
      Math.min(relAx, relBx) > SNAP_GRID_SIZE ||
      Math.max(relAx, relBx) < -SNAP_GRID_SIZE ||
      Math.min(relAz, relBz) > SNAP_GRID_SIZE ||
      Math.max(relAz, relBz) < -SNAP_GRID_SIZE
    ) {
      continue;
    }

    const cos = Math.cos(st.yaw);
    const sin = Math.sin(st.yaw);
    const localAx = relAx * cos - relAz * sin;
    const localAz = relAx * sin + relAz * cos;
    const localBx = relBx * cos - relBz * sin;
    const localBz = relBx * sin + relBz * cos;
    const end = HALF_CELL + PIECE_SEAM_OVERLAP;
    if (st.kind === "doorframe" && st.doorOpen) {
      if (
        isLocalSegmentInPanel(localAx, localAz, localBx, localBz, -end, -DOORWAY_HALF_WIDTH) ||
        isLocalSegmentInPanel(localAx, localAz, localBx, localBz, DOORWAY_HALF_WIDTH, end)
      ) {
        return true;
      }
    } else if (isLocalSegmentInPanel(localAx, localAz, localBx, localBz, -end, end)) {
      return true;
    }
  }
  return false;
}

/** Highest foundation top under a point that is not above `maxY`, or `null` when there is none. */
export function sampleStructureFloorHeight(
  x: number,
  z: number,
  maxY: number,
  structures: readonly StructureBlocker[],
): number | null {
  const half = HALF_CELL + PIECE_SEAM_OVERLAP;
  let best: number | null = null;
  for (let i = 0; i < structures.length; i += 1) {
    const st = structures[i];
    if (st?.kind !== "foundation") {
      continue;
    }
    const top = st.y + FOUNDATION_SLAB_HEIGHT;
    if (top > maxY || (best !== null && top <= best)) {
      continue;
    }
    const dx = x - st.x;
    const dz = z - st.z;
    const cos = Math.cos(st.yaw);
    const sin = Math.sin(st.yaw);
    if (Math.abs(dx * cos - dz * sin) <= half && Math.abs(dx * sin + dz * cos) <= half) {
      best = top;
    }
  }
  return best;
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
