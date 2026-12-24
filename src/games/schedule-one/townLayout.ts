import { WORLD_PLAYABLE_LIMIT } from "./constants.ts";
import type { ColliderBox, SpotDef, Waypoint2D, ZoneBounds } from "./types.ts";

export interface StationPlacement {
  readonly id: string;
  readonly location: "motel" | "sweatshop";
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

export const PLAYER_START_POSE = {
  x: -34.5,
  y: 0,
  z: -4.0,
  yaw: -2.54, // facing toward Motel Room #1 grow pots (-37.4, -8.2)
  pitch: -0.06,
} as const;

export const GROW_POT_PLACEMENTS: readonly StationPlacement[] = [
  { id: "motel-pot-1", location: "motel", x: -38.6, y: 0.12, z: -8.2, yaw: 0 },
  { id: "motel-pot-2", location: "motel", x: -36.2, y: 0.12, z: -8.2, yaw: 0 },
  { id: "sweatshop-pot-1", location: "sweatshop", x: 28.0, y: 0.12, z: 27.6, yaw: Math.PI },
  { id: "sweatshop-pot-2", location: "sweatshop", x: 31.5, y: 0.12, z: 27.6, yaw: Math.PI },
  { id: "sweatshop-pot-3", location: "sweatshop", x: 35.0, y: 0.12, z: 27.6, yaw: Math.PI },
  { id: "sweatshop-pot-4", location: "sweatshop", x: 38.5, y: 0.12, z: 27.6, yaw: Math.PI },
];

export const PACKAGING_STATIONS: readonly StationPlacement[] = [
  { id: "motel-packaging", location: "motel", x: -32.2, y: 0.12, z: -8.2, yaw: 0 },
  { id: "sweatshop-packaging", location: "sweatshop", x: 36.0, y: 0.12, z: 14.8, yaw: 0 },
];

export const MIXING_STATIONS: readonly StationPlacement[] = [
  { id: "motel-mixing", location: "motel", x: -38.8, y: 0.12, z: -1.2, yaw: Math.PI / 2 },
  { id: "sweatshop-mixing", location: "sweatshop", x: 30.0, y: 0.12, z: 14.8, yaw: 0 },
];

export const MOTEL_BED_SPOT: SpotDef = {
  id: "motel-bed",
  name: "Motel Bed",
  x: -31.8,
  y: 0.12,
  z: 0.4,
};

export const SHOP_COUNTER_SPOT: SpotDef = {
  id: "gas-mart-shop",
  name: "Gas-Mart & Hardware",
  x: 21.0,
  y: 0.08,
  z: -22.0,
};

export const ATM_KIOSK_SPOT: SpotDef = {
  id: "taco-atm",
  name: "Taco Ticklers ATM",
  x: 13.2,
  y: 0.08,
  z: 21.6,
};

export const SWEATSHOP_DOOR_SPOT: SpotDef = {
  id: "sweatshop-door",
  name: "Sweatshop Entrance",
  x: 24.0,
  y: 0.12,
  z: 20.0,
};

export const DEAD_DROP_SPOTS: readonly SpotDef[] = [
  {
    id: "drop-motel",
    name: "Motel Alley Stash",
    x: -42.4,
    y: 0,
    z: -14.5,
  },
  {
    id: "drop-taco",
    name: "Taco Ticklers Alley Stash",
    x: 14.5,
    y: 0,
    z: 34.5,
  },
];

export const CUSTOMER_SPOTS: readonly SpotDef[] = [
  {
    id: "spot-motel-courtyard",
    name: "Motel Courtyard",
    x: -23.5,
    y: 0,
    z: -3.5,
    yaw: Math.PI / 2,
  },
  { id: "spot-skate-west", name: "Skate Park West", x: -10.5, y: 0, z: 4.5, yaw: 0.5 },
  { id: "spot-skate-east", name: "Skate Park East", x: 1.5, y: 0, z: 7.5, yaw: -1.1 },
  { id: "spot-taco-front", name: "Taco Ticklers", x: 0.0, y: 0, z: 20.2, yaw: Math.PI },
  { id: "spot-atm-plaza", name: "ATM Plaza", x: 10.5, y: 0, z: 19.5, yaw: -2.5 },
  { id: "spot-gas-mart", name: "Gas-Mart Forecourt", x: 16.5, y: 0, z: -21.0, yaw: -1.4 },
  { id: "spot-south-corner", name: "South Boulevard", x: -8.0, y: 0, z: -16.5, yaw: 0.2 },
  { id: "spot-motel-south", name: "Motel Office Side", x: -24.0, y: 0, z: -18.5, yaw: 1.2 },
  { id: "spot-canal-north", name: "North Overpass Walk", x: -14.0, y: 0, z: 32.0, yaw: 2.8 },
  { id: "spot-sweatshop-lane", name: "Sweatshop Lane", x: 20.5, y: 0, z: 14.5, yaw: -1.6 },
];

export const POLICE_FOOT_PATROL_WEST: readonly Waypoint2D[] = [
  { x: -20, z: -12 },
  { x: -20, z: 18 },
  { x: -4, z: 18 },
  { x: -4, z: -12 },
];

export const POLICE_FOOT_PATROL_EAST: readonly Waypoint2D[] = [
  { x: 16, z: -12 },
  { x: 16, z: 18 },
  { x: 6, z: 18 },
  { x: 6, z: -12 },
];

export const POLICE_CRUISER_WAYPOINTS: readonly Waypoint2D[] = [
  { x: -18, z: -12 },
  { x: -18, z: 18 },
  { x: 16, z: 18 },
  { x: 16, z: -12 },
];

const ZONE_BOUNDS: readonly ZoneBounds[] = [
  {
    id: "motel-room-1",
    name: "MOTEL ROOM #1",
    minX: -41.0,
    maxX: -28.0,
    minZ: -10.0,
    maxZ: 2.0,
    indoors: true,
  },
  {
    id: "sweatshop-interior",
    name: "THE SWEATSHOP",
    minX: 24.5,
    maxX: 43.5,
    minZ: 12.5,
    maxZ: 29.5,
    indoors: true,
  },
  {
    id: "motel-courtyard",
    name: "THE MOTEL",
    minX: -46.0,
    maxX: -21.0,
    minZ: -26.0,
    maxZ: 6.0,
    indoors: false,
  },
  {
    id: "skate-park",
    name: "SKATE PARK PLAZA",
    minX: -15.0,
    maxX: 7.0,
    minZ: -5.0,
    maxZ: 15.0,
    indoors: false,
  },
  {
    id: "taco-ticklers",
    name: "TACO TICKLERS PLAZA",
    minX: -14.0,
    maxX: 16.0,
    minZ: 15.0,
    maxZ: 38.0,
    indoors: false,
  },
  {
    id: "gas-mart",
    name: "GAS-MART & HARDWARE",
    minX: 15.0,
    maxX: 47.0,
    minZ: -36.0,
    maxZ: -11.0,
    indoors: false,
  },
  {
    id: "overpass",
    name: "NORTH OVERPASS",
    minX: -58.0,
    maxX: 58.0,
    minZ: 42.0,
    maxZ: 58.0,
    indoors: false,
  },
];

const STATIC_COLLIDERS: readonly ColliderBox[] = [
  // Motel Room #1 perimeter walls (East doorway open at z in [-5.2, -2.8])
  {
    id: "motel-wall-west",
    minX: -41.5,
    maxX: -41.0,
    minZ: -10.5,
    maxZ: 2.5,
    blocksSight: true,
    category: "wall",
  },
  {
    id: "motel-wall-north",
    minX: -41.5,
    maxX: -27.5,
    minZ: 2.0,
    maxZ: 2.5,
    blocksSight: true,
    category: "wall",
  },
  {
    id: "motel-wall-south",
    minX: -41.5,
    maxX: -27.5,
    minZ: -10.5,
    maxZ: -10.0,
    blocksSight: true,
    category: "wall",
  },
  {
    id: "motel-wall-east-south",
    minX: -28.0,
    maxX: -27.5,
    minZ: -10.5,
    maxZ: -5.2,
    blocksSight: true,
    category: "wall",
  },
  {
    id: "motel-wall-east-north",
    minX: -28.0,
    maxX: -27.5,
    minZ: -2.8,
    maxZ: 2.5,
    blocksSight: true,
    category: "wall",
  },
  // Motel Office & south rooms wing (solid exterior)
  {
    id: "motel-office-wing",
    minX: -41.5,
    maxX: -27.5,
    minZ: -24.0,
    maxZ: -10.5,
    blocksSight: true,
    category: "building",
  },

  // Taco Ticklers building
  {
    id: "taco-ticklers-building",
    minX: -10.0,
    maxX: 12.0,
    minZ: 22.0,
    maxZ: 36.0,
    blocksSight: true,
    category: "building",
  },
  // ATM pedestal (player approaches from z < 21.4)
  {
    id: "atm-kiosk-box",
    minX: 12.8,
    maxX: 13.6,
    minZ: 21.4,
    maxZ: 22.1,
    blocksSight: false,
    category: "prop",
  },

  // Gas-Mart & Dan's Hardware store building (counter apron at x = 21.0 is outside)
  {
    id: "gas-mart-building",
    minX: 22.0,
    maxX: 44.0,
    minZ: -34.0,
    maxZ: -14.0,
    blocksSight: true,
    category: "building",
  },
  // Fuel pump island south of counter
  {
    id: "gas-mart-pumps",
    minX: 18.0,
    maxX: 19.2,
    minZ: -29.0,
    maxZ: -25.0,
    blocksSight: false,
    category: "prop",
  },

  // The Sweatshop walls (West doorway at z in [18.6, 21.4])
  {
    id: "sweatshop-wall-east",
    minX: 43.5,
    maxX: 44.0,
    minZ: 12.0,
    maxZ: 30.0,
    blocksSight: true,
    category: "wall",
  },
  {
    id: "sweatshop-wall-north",
    minX: 24.0,
    maxX: 44.0,
    minZ: 29.5,
    maxZ: 30.0,
    blocksSight: true,
    category: "wall",
  },
  {
    id: "sweatshop-wall-south",
    minX: 24.0,
    maxX: 44.0,
    minZ: 12.0,
    maxZ: 12.5,
    blocksSight: true,
    category: "wall",
  },
  {
    id: "sweatshop-wall-west-south",
    minX: 24.0,
    maxX: 24.5,
    minZ: 12.0,
    maxZ: 18.6,
    blocksSight: true,
    category: "wall",
  },
  {
    id: "sweatshop-wall-west-north",
    minX: 24.0,
    maxX: 24.5,
    minZ: 21.4,
    maxZ: 30.0,
    blocksSight: true,
    category: "wall",
  },

  // Stealth-cover Dumpsters
  {
    id: "dumpster-motel",
    minX: -27.3,
    maxX: -25.7,
    minZ: -17.0,
    maxZ: -15.0,
    blocksSight: true,
    category: "prop",
  },
  {
    id: "dumpster-plaza",
    minX: -16.3,
    maxX: -14.7,
    minZ: 23.0,
    maxZ: 25.0,
    blocksSight: true,
    category: "prop",
  },
  {
    id: "dumpster-gasmart",
    minX: 44.4,
    maxX: 46.0,
    minZ: -23.0,
    maxZ: -21.0,
    blocksSight: true,
    category: "prop",
  },

  // Northern Highway Overpass support pillars
  {
    id: "overpass-pillar-1",
    minX: -37.0,
    maxX: -35.0,
    minZ: 50.0,
    maxZ: 52.0,
    blocksSight: true,
    category: "pillar",
  },
  {
    id: "overpass-pillar-2",
    minX: -13.0,
    maxX: -11.0,
    minZ: 50.0,
    maxZ: 52.0,
    blocksSight: true,
    category: "pillar",
  },
  {
    id: "overpass-pillar-3",
    minX: 11.0,
    maxX: 13.0,
    minZ: 50.0,
    maxZ: 52.0,
    blocksSight: true,
    category: "pillar",
  },
  {
    id: "overpass-pillar-4",
    minX: 35.0,
    maxX: 37.0,
    minZ: 50.0,
    maxZ: 52.0,
    blocksSight: true,
    category: "pillar",
  },
];

const SWEATSHOP_LOCKED_DOOR: ColliderBox = {
  id: "sweatshop-door-locked",
  minX: 24.0,
  maxX: 24.5,
  minZ: 18.6,
  maxZ: 21.4,
  blocksSight: true,
  category: "door",
};

const COLLIDERS_LOCKED: readonly ColliderBox[] = [...STATIC_COLLIDERS, SWEATSHOP_LOCKED_DOOR];

export function getAllColliders(sweatshopUnlocked: boolean): readonly ColliderBox[] {
  return sweatshopUnlocked ? STATIC_COLLIDERS : COLLIDERS_LOCKED;
}

export function getCustomerSpotById(spotId: string): SpotDef {
  const found = CUSTOMER_SPOTS.find((s) => s.id === spotId);
  if (found) {
    return found;
  }
  const fallback = CUSTOMER_SPOTS[0];
  if (!fallback) {
    throw new Error("CUSTOMER_SPOTS must not be empty");
  }
  return fallback;
}

function getZoneAt(x: number, z: number): ZoneBounds | null {
  for (const zone of ZONE_BOUNDS) {
    if (x >= zone.minX && x <= zone.maxX && z >= zone.minZ && z <= zone.maxZ) {
      return zone;
    }
  }
  return null;
}

export function getZoneNameAt(x: number, z: number): string {
  const zone = getZoneAt(x, z);
  return zone ? zone.name : "NORTHTOWN STREETS";
}

export function isIndoorsAt(x: number, z: number): boolean {
  const zone = getZoneAt(x, z);
  return zone ? zone.indoors : false;
}

export function resolvePlayerCollision(
  x: number,
  z: number,
  radius: number,
  sweatshopUnlocked: boolean,
): { readonly x: number; readonly z: number } {
  let rx = Math.max(-WORLD_PLAYABLE_LIMIT, Math.min(WORLD_PLAYABLE_LIMIT, x));
  let rz = Math.max(-WORLD_PLAYABLE_LIMIT, Math.min(WORLD_PLAYABLE_LIMIT, z));

  const colliders = getAllColliders(sweatshopUnlocked);

  // Two relaxation passes keep corner intersections clean
  for (let pass = 0; pass < 2; pass += 1) {
    for (const box of colliders) {
      const closestX = Math.max(box.minX, Math.min(rx, box.maxX));
      const closestZ = Math.max(box.minZ, Math.min(rz, box.maxZ));
      const dx = rx - closestX;
      const dz = rz - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          rx += (dx / dist) * push;
          rz += (dz / dist) * push;
        } else {
          // Point is strictly inside box: push out along nearest edge
          const penLeft = Math.abs(rx - box.minX);
          const penRight = Math.abs(box.maxX - rx);
          const penBottom = Math.abs(rz - box.minZ);
          const penTop = Math.abs(box.maxZ - rz);
          const minPen = Math.min(penLeft, penRight, penBottom, penTop);
          if (minPen === penLeft) {
            rx = box.minX - radius;
          } else if (minPen === penRight) {
            rx = box.maxX + radius;
          } else if (minPen === penBottom) {
            rz = box.minZ - radius;
          } else {
            rz = box.maxZ + radius;
          }
        }
      }
    }
  }

  rx = Math.max(-WORLD_PLAYABLE_LIMIT, Math.min(WORLD_PLAYABLE_LIMIT, rx));
  rz = Math.max(-WORLD_PLAYABLE_LIMIT, Math.min(WORLD_PLAYABLE_LIMIT, rz));
  return { x: rx, z: rz };
}

function segmentIntersectsBox(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  box: ColliderBox,
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-8) {
    if (ax < box.minX || ax > box.maxX) {
      return false;
    }
  } else {
    const invD = 1 / dx;
    let t1 = (box.minX - ax) * invD;
    let t2 = (box.maxX - ax) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) {
      return false;
    }
  }

  if (Math.abs(dz) < 1e-8) {
    if (az < box.minZ || az > box.maxZ) {
      return false;
    }
  } else {
    const invD = 1 / dz;
    let t1 = (box.minZ - az) * invD;
    let t2 = (box.maxZ - az) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) {
      return false;
    }
  }

  return tMax >= 0 && tMin <= 1;
}

export function hasLineOfSight(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  sweatshopUnlocked: boolean,
): boolean {
  const colliders = getAllColliders(sweatshopUnlocked);
  for (const box of colliders) {
    if (!box.blocksSight) {
      continue;
    }
    if (segmentIntersectsBox(ax, az, bx, bz, box)) {
      return false;
    }
  }
  return true;
}
