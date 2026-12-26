import { FORTIFICATION_COSTS, HUB_BARREL_RESPAWN_SEC, WINCH_MAX_RANGE } from "./constants.ts";
import type {
  BoulderPlacementDef,
  BoxColliderDef,
  CircleColliderDef,
  FortificationSlotDef,
  HubStationDef,
  MudZoneDef,
  PropPlacementDef,
  RangeTargetDef,
  SandbagPlacementDef,
  WinchAnchorDef,
  WorldLayout,
  WreckPlacementDef,
} from "./types.ts";

const ARENA_HALF_EXTENT = 92;
const HUB_TERRACE_Y = 2.4;
const PLAYER_SPAWN = { x: 0, y: HUB_TERRACE_Y, z: -68 } as const;
const MAVERICK_SPAWN = { x: 5.5, z: -56, yaw: -0.22 } as const;
const HUB_SPAWN = { x: 0, z: -78, yaw: 0 } as const;
const HUB_BARRIER_Z = -48.5;
const EXTRACTION_CENTER = { x: 0, z: 74, radius: 16 } as const;
const BLAST_GATE_CENTER = { x: 0, z: 12, width: 18 } as const;
const TENDRIL_ARCH_HALF_SPAN = 5.65;
const TENDRIL_ARCH_FOOTING_RADIUS = 1.45;

const HUB_STATIONS: HubStationDef = {
  barracks: { x: 13.8, y: HUB_TERRACE_Y, z: -71.5 },
  locker: { x: -13.2, y: HUB_TERRACE_Y, z: -74.0 },
  ammo: { x: -9.5, y: HUB_TERRACE_Y, z: -71.5 },
  maverick: { x: 7.5, z: -60.5, yaw: -0.42 },
};

const HUB_RANGE_TARGETS: readonly RangeTargetDef[] = [
  { id: "range-target-1", x: -9.5, z: -64, yaw: Math.PI },
  { id: "range-target-2", x: -7.0, z: -64, yaw: Math.PI },
  { id: "range-target-3", x: -10.5, z: -59, yaw: Math.PI },
  { id: "range-target-4", x: -6.5, z: -59, yaw: Math.PI },
  { id: "range-target-5", x: -9.0, z: -54, yaw: Math.PI },
  { id: "range-target-6", x: -5.5, z: -54, yaw: Math.PI },
];

const FORTIFICATION_SLOTS: readonly FortificationSlotDef[] = [
  {
    id: "fort-west-ramp",
    label: "West Ramp Shock Coil",
    kind: "shock-coil",
    x: -10.5,
    z: 65,
    yaw: -0.45,
    cost: FORTIFICATION_COSTS["shock-coil"],
  },
  {
    id: "fort-east-ramp",
    label: "East Ramp Shock Coil",
    kind: "shock-coil",
    x: 10.5,
    z: 65,
    yaw: 0.45,
    cost: FORTIFICATION_COSTS["shock-coil"],
  },
  {
    id: "fort-center-wire",
    label: "Center Barbed Wire",
    kind: "barbed-wire",
    x: 0,
    z: 62.5,
    yaw: 0,
    cost: FORTIFICATION_COSTS["barbed-wire"],
  },
  {
    id: "fort-north-turret",
    label: "North Auto-Turret",
    kind: "auto-turret",
    x: -10,
    z: 79,
    yaw: 0.65,
    cost: FORTIFICATION_COSTS["auto-turret"],
  },
];

const WRECKED_CARS: readonly WreckPlacementDef[] = [
  {
    id: "wreck-ramp-east",
    x: 13.5,
    z: -38.5,
    yaw: -0.62,
    scale: 1.0,
    halfWidth: 1.15,
    halfLength: 2.45,
  },
  {
    id: "wreck-marsh-west-road",
    x: -11.5,
    z: -31.0,
    yaw: 0.48,
    scale: 1.0,
    halfWidth: 1.15,
    halfLength: 2.45,
  },
  {
    id: "wreck-marsh-east",
    x: 15.5,
    z: -4.5,
    yaw: 2.15,
    scale: 1.0,
    halfWidth: 1.15,
    halfLength: 2.45,
  },
  {
    id: "wreck-gate-approach-w",
    x: -16.0,
    z: 2.5,
    yaw: -0.95,
    scale: 1.0,
    halfWidth: 1.15,
    halfLength: 2.45,
  },
  {
    id: "wreck-drill-west",
    x: -15.5,
    z: 24.0,
    yaw: 0.78,
    scale: 1.0,
    halfWidth: 1.15,
    halfLength: 2.45,
  },
  {
    id: "wreck-drill-east",
    x: 14.5,
    z: 39.5,
    yaw: -1.15,
    scale: 1.0,
    halfWidth: 1.15,
    halfLength: 2.45,
  },
];

const SANDBAG_BUNKERS: readonly SandbagPlacementDef[] = [
  // Outpost Hub Firing Range backstop berms & side cover
  {
    id: "sandbag-hub-range-w",
    x: -10.2,
    z: -51.5,
    yaw: 0.08,
    scale: 1.0,
    halfWidth: 1.95,
    halfDepth: 0.6,
  },
  {
    id: "sandbag-hub-range-e",
    x: -6.0,
    z: -51.5,
    yaw: -0.06,
    scale: 1.0,
    halfWidth: 1.95,
    halfDepth: 0.6,
  },
  {
    id: "sandbag-hub-bench",
    x: -11.8,
    z: -68.0,
    yaw: 1.48,
    scale: 0.9,
    halfWidth: 1.75,
    halfDepth: 0.55,
  },
  // Extraction Helipad perimeter defensive sandbags
  {
    id: "sandbag-helipad-sw",
    x: -6.8,
    z: 68.5,
    yaw: 0.55,
    scale: 1.0,
    halfWidth: 1.95,
    halfDepth: 0.6,
  },
  {
    id: "sandbag-helipad-se",
    x: 6.8,
    z: 68.5,
    yaw: -0.55,
    scale: 1.0,
    halfWidth: 1.95,
    halfDepth: 0.6,
  },
  {
    id: "sandbag-helipad-ne",
    x: 7.5,
    z: 76.0,
    yaw: 2.35,
    scale: 1.0,
    halfWidth: 1.95,
    halfDepth: 0.6,
  },
];

const MUD_ZONES: readonly MudZoneDef[] = [
  { id: "marsh-west", x: -12, z: -20, radiusX: 24, radiusZ: 16, drag: 0.78 },
  { id: "marsh-east", x: 18, z: -14, radiusX: 22, radiusZ: 15, drag: 0.78 },
  { id: "drill-pit", x: 0, z: 30, radiusX: 18, radiusZ: 10, drag: 0.74 },
];

const WINCH_ANCHORS: readonly WinchAnchorDef[] = [
  // 6 Black Sludge Marsh pylons ensuring every bog tile is <= 34m from an anchor
  { id: "pylon-marsh-sw", x: -34, y: 1.8, z: -36 },
  { id: "pylon-marsh-nw", x: -34, y: 1.8, z: -2 },
  { id: "pylon-marsh-cs", x: 0, y: 1.8, z: -38 },
  { id: "pylon-marsh-cn", x: 0, y: 1.8, z: 2 },
  { id: "pylon-marsh-se", x: 38, y: 1.8, z: -30 },
  { id: "pylon-marsh-ne", x: 38, y: 1.8, z: 2 },
  // 2 Ruined Drill Site pylons
  { id: "pylon-drill-w", x: -20, y: 1.8, z: 40 },
  { id: "pylon-drill-e", x: 20, y: 1.8, z: 40 },
  // 2 Sludge Pit pylons
  { id: "pylon-pit-w", x: -22, y: 1.8, z: 64 },
  { id: "pylon-pit-e", x: 22, y: 1.8, z: 64 },
  // Virtual Blast Gate tow anchor (active only while Blast Gate is closed)
  { id: "blast-gate-anchor", x: 0, y: 1.6, z: 12, isBlastGate: true },
];

const COLLIDERS: readonly BoxColliderDef[] = [
  // Zone 3 perimeter wall + central Reinforced Steel Blast Gate
  {
    id: "perimeter-wall-west",
    minX: -92,
    maxX: -9,
    minZ: 10.6,
    maxZ: 13.4,
    height: 4.2,
    kind: "wall",
  },
  {
    id: "perimeter-wall-east",
    minX: 9,
    maxX: 92,
    minZ: 10.6,
    maxZ: 13.4,
    height: 4.2,
    kind: "wall",
  },
  {
    id: "blast-gate",
    minX: -9,
    maxX: 9,
    minZ: 10.9,
    maxZ: 13.1,
    height: 4.0,
    kind: "blast-gate",
  },
  // Zone 1 Outpost bunker & north exit barriers
  {
    id: "outpost-bunker-w",
    minX: -24,
    maxX: -14,
    minZ: -74,
    maxZ: -64,
    height: 4.4,
    kind: "building",
  },
  {
    id: "outpost-barrier-w",
    minX: -11,
    maxX: -5,
    minZ: -49,
    maxZ: -47.4,
    height: 1.3,
    kind: "barrier",
  },
  {
    id: "outpost-barrier-e",
    minX: 11,
    maxX: 17,
    minZ: -49,
    maxZ: -47.4,
    height: 1.3,
    kind: "barrier",
  },
  // Zone 3 Drill Site industrial foundations
  {
    id: "drill-pad-w",
    minX: -36,
    maxX: -28,
    minZ: 28,
    maxZ: 36,
    height: 5.5,
    kind: "building",
  },
  {
    id: "drill-pad-e",
    minX: 28,
    maxX: 36,
    minZ: 22,
    maxZ: 30,
    height: 5.5,
    kind: "building",
  },
  // Zone 4 Extraction helipad low cover
  {
    id: "extract-barrier-w",
    minX: -18,
    maxX: -12,
    minZ: 72,
    maxZ: 73.5,
    height: 1.3,
    kind: "barrier",
  },
  {
    id: "extract-barrier-e",
    minX: 12,
    maxX: 18,
    minZ: 72,
    maxZ: 73.5,
    height: 1.3,
    kind: "barrier",
  },
];

const NEST_SPAWNS = [
  { id: "nest-1", label: "Marsh Nest", x: -20, z: -18 },
  { id: "nest-2", label: "Drill Site Nest", x: 22, z: 28 },
  { id: "nest-3", label: "Sludge Pit Nest", x: 0, z: 56 },
] as const;

const BARREL_SPAWNS: readonly {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly hubRespawnSec?: number;
}[] = [
  { id: "barrel-hub-range", x: -8.0, z: -57.5, hubRespawnSec: HUB_BARREL_RESPAWN_SEC },
  { id: "barrel-1", x: -5.5, z: -45 },
  { id: "barrel-2", x: 9.5, z: -45 },
  { id: "barrel-3", x: -16, z: -22 },
  { id: "barrel-4", x: -13, z: -16 },
  { id: "barrel-5", x: 8, z: -12 },
  { id: "barrel-6", x: -4.5, z: 8.5 },
  { id: "barrel-7", x: 4.5, z: 8.5 },
  { id: "barrel-8", x: 18, z: 26 },
  { id: "barrel-9", x: -5, z: 54 },
  { id: "barrel-10", x: 8, z: 66 },
];

const CRATE_SPAWNS = [
  { id: "crate-1", x: -7, z: -62 },
  { id: "crate-2", x: 28, z: -24 },
  { id: "crate-3", x: -24, z: 26 },
  { id: "crate-4", x: 24, z: 68 },
] as const;

const PROPS: readonly PropPlacementDef[] = [
  // Outpost & landmarks
  { id: "outpost-tower-1", x: -19, z: -69, yaw: 0.2, scale: 1, kind: "outpost-tower" },
  { id: "floodlight-outpost", x: 8, z: -58, yaw: -0.6, scale: 1, kind: "floodlight" },
  { id: "floodlight-exit", x: -13, z: -46, yaw: 0.4, scale: 1, kind: "floodlight" },
  { id: "floodlight-gate", x: -12, z: 8, yaw: 0.5, scale: 1, kind: "floodlight" },
  { id: "floodlight-drill", x: 18, z: 36, yaw: -0.9, scale: 1, kind: "floodlight" },
  { id: "floodlight-extract-w", x: -15, z: 76, yaw: 2.3, scale: 1, kind: "floodlight" },
  { id: "floodlight-extract-e", x: 15, z: 76, yaw: -2.3, scale: 1, kind: "floodlight" },
  { id: "marsh-pier-1", x: -30, z: -18, yaw: 1.57, scale: 1, kind: "pier" },
  { id: "drill-rig-w", x: -32, z: 32, yaw: 0.35, scale: 1.1, kind: "drill-rig" },
  { id: "drill-rig-e", x: 32, z: 26, yaw: -0.4, scale: 1.1, kind: "drill-rig" },
  // Colossal Sludge Tendril Arches around Zone 4 crater
  { id: "tendril-arch-1", x: -15, z: 52, yaw: 0.45, scale: 1.15, kind: "tendril-arch" },
  { id: "tendril-arch-2", x: 15, z: 52, yaw: -0.45, scale: 1.15, kind: "tendril-arch" },
  { id: "tendril-arch-3", x: -20, z: 66, yaw: 1.1, scale: 1.25, kind: "tendril-arch" },
  { id: "tendril-arch-4", x: 20, z: 66, yaw: -1.1, scale: 1.25, kind: "tendril-arch" },
  { id: "tendril-arch-5", x: 0, z: 84, yaw: 0, scale: 1.35, kind: "tendril-arch" },
  // Twilight dead pines framing the valley perimeter and marsh flanks
  { id: "pine-1", x: -42, z: -76, yaw: 0.3, scale: 1.05, kind: "dead-pine" },
  { id: "pine-2", x: -32, z: -60, yaw: 1.4, scale: 0.95, kind: "dead-pine" },
  { id: "pine-3", x: 26, z: -72, yaw: 2.1, scale: 1.1, kind: "dead-pine" },
  { id: "pine-4", x: 38, z: -54, yaw: 0.9, scale: 1.0, kind: "dead-pine" },
  { id: "pine-5", x: -48, z: -40, yaw: 1.8, scale: 1.15, kind: "dead-pine" },
  { id: "pine-6", x: -46, z: -18, yaw: 2.7, scale: 1.0, kind: "dead-pine" },
  { id: "pine-7", x: -44, z: 0, yaw: 0.5, scale: 0.92, kind: "dead-pine" },
  { id: "pine-8", x: 46, z: -38, yaw: 2.4, scale: 1.08, kind: "dead-pine" },
  { id: "pine-9", x: 48, z: -14, yaw: 0.1, scale: 1.12, kind: "dead-pine" },
  { id: "pine-10", x: 46, z: 4, yaw: 1.9, scale: 0.95, kind: "dead-pine" },
  { id: "pine-11", x: -50, z: 24, yaw: 0.8, scale: 1.18, kind: "dead-pine" },
  { id: "pine-12", x: -46, z: 44, yaw: 2.2, scale: 1.04, kind: "dead-pine" },
  { id: "pine-13", x: 50, z: 24, yaw: 1.2, scale: 1.1, kind: "dead-pine" },
  { id: "pine-14", x: 46, z: 44, yaw: 2.9, scale: 1.02, kind: "dead-pine" },
  { id: "pine-15", x: -42, z: 66, yaw: 0.6, scale: 1.16, kind: "dead-pine" },
  { id: "pine-16", x: 42, z: 66, yaw: 1.7, scale: 1.14, kind: "dead-pine" },
  { id: "pine-17", x: -28, z: 82, yaw: 2.5, scale: 1.08, kind: "dead-pine" },
  { id: "pine-18", x: 28, z: 82, yaw: 0.4, scale: 1.06, kind: "dead-pine" },
];

function createWorldRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Computes the two world-space circular root pillar footings for a `tendril-arch` prop.
 * Under Babylon left-handed `rotation.y = prop.yaw`, local `(-halfSpan, 0)` and `(+halfSpan, 0)`
 * map to `prop.x ∓ halfSpan * cos(yaw)`, `prop.z ± halfSpan * sin(yaw)`.
 */
export function getTendrilArchFootings(
  prop: PropPlacementDef,
): readonly [CircleColliderDef, CircleColliderDef] {
  const halfSpan = TENDRIL_ARCH_HALF_SPAN * prop.scale;
  const radius = TENDRIL_ARCH_FOOTING_RADIUS * prop.scale;
  const cosY = Math.cos(prop.yaw);
  const sinY = Math.sin(prop.yaw);
  return [
    {
      id: `${prop.id}-footing-l`,
      x: prop.x - halfSpan * cosY,
      z: prop.z + halfSpan * sinY,
      radius,
      kind: "tendril-arch-footing",
    },
    {
      id: `${prop.id}-footing-r`,
      x: prop.x + halfSpan * cosY,
      z: prop.z - halfSpan * sinY,
      radius,
      kind: "tendril-arch-footing",
    },
  ];
}

const TENDRIL_ARCH_PROPS: readonly PropPlacementDef[] = PROPS.filter(
  (prop) => prop.kind === "tendril-arch",
);

const TENDRIL_ARCH_FOOTINGS: readonly CircleColliderDef[] = TENDRIL_ARCH_PROPS.flatMap((prop) => [
  ...getTendrilArchFootings(prop),
]);

function generateDeterministicBoulders(): readonly BoulderPlacementDef[] {
  const rng = createWorldRng(40779);
  const placed: BoulderPlacementDef[] = [];

  const isClearForBoulder = (x: number, z: number, r: number): boolean => {
    // Keep clear of arena perimeter
    if (Math.abs(x) > ARENA_HALF_EXTENT - 4.5 - r || Math.abs(z) > ARENA_HALF_EXTENT - 4.5 - r) {
      return false;
    }
    // Keep central driving road clear (|x| < 6.4)
    if (Math.abs(x) < 6.4 + r) {
      return false;
    }
    // Keep Outpost pad clear (z < -47 && x > -27 && x < 23)
    if (z < -47 + r && x > -27 - r && x < 23 + r) {
      return false;
    }
    // Keep Extraction Helipad clear (dist < 13.5)
    if (Math.hypot(x - EXTRACTION_CENTER.x, z - EXTRACTION_CENTER.z) < 13.5 + r) {
      return false;
    }
    // Keep Blast Gate corridor clear (|z - blastGateCenter.z| < 5.5)
    if (Math.abs(z - BLAST_GATE_CENTER.z) < 5.5 + r) {
      return false;
    }
    // Keep player & Maverick spawns clear
    if (Math.hypot(x - PLAYER_SPAWN.x, z - PLAYER_SPAWN.z) < 6.0 + r) {
      return false;
    }
    if (Math.hypot(x - MAVERICK_SPAWN.x, z - MAVERICK_SPAWN.z) < 6.5 + r) {
      return false;
    }
    // Keep all box colliders clear
    for (const box of COLLIDERS) {
      if (
        x > box.minX - (2.2 + r) &&
        x < box.maxX + (2.2 + r) &&
        z > box.minZ - (2.2 + r) &&
        z < box.maxZ + (2.2 + r)
      ) {
        return false;
      }
    }
    // Keep Nests, Barrels, Crates, Winch Anchors clear
    for (const n of NEST_SPAWNS) {
      if (Math.hypot(x - n.x, z - n.z) < 4.8 + r) return false;
    }
    for (const b of BARREL_SPAWNS) {
      if (Math.hypot(x - b.x, z - b.z) < 2.8 + r) return false;
    }
    for (const c of CRATE_SPAWNS) {
      if (Math.hypot(x - c.x, z - c.z) < 3.2 + r) return false;
    }
    for (const a of WINCH_ANCHORS) {
      if (Math.hypot(x - a.x, z - a.z) < 3.2 + r) return false;
    }
    // Keep static props clear (dead pines, floodlights, structures, tendril-arch center openings)
    for (const prop of PROPS) {
      if (prop.kind === "tendril-arch") {
        // Keep the entire archway center span & approach drivable
        const dx = x - prop.x;
        const dz = z - prop.z;
        const cosY = Math.cos(prop.yaw);
        const sinY = Math.sin(prop.yaw);
        const localX = dx * cosY - dz * sinY;
        const localZ = dx * sinY + dz * cosY;
        if (
          Math.abs(localX) < TENDRIL_ARCH_HALF_SPAN * prop.scale + r + 1.5 &&
          Math.abs(localZ) < 4.4 * prop.scale + r
        ) {
          return false;
        }
        continue;
      }
      const propClearance =
        prop.kind === "dead-pine"
          ? 2.2
          : prop.kind === "floodlight"
            ? 2.2
            : prop.kind === "pier"
              ? 6.5
              : 4.8;
      if (Math.hypot(x - prop.x, z - prop.z) < propClearance + r) {
        return false;
      }
    }
    // Keep tendril-arch footings clear
    for (const footing of TENDRIL_ARCH_FOOTINGS) {
      if (Math.hypot(x - footing.x, z - footing.z) < footing.radius + 1.8 + r) {
        return false;
      }
    }
    // Keep wrecked cars, sandbag bunkers, and fortification slots clear
    for (const wreck of WRECKED_CARS) {
      const wreckRadius = Math.hypot(wreck.halfWidth, wreck.halfLength) * wreck.scale;
      if (Math.hypot(x - wreck.x, z - wreck.z) < wreckRadius + 2.0 + r) {
        return false;
      }
    }
    for (const bunker of SANDBAG_BUNKERS) {
      const bunkerRadius = Math.hypot(bunker.halfWidth, bunker.halfDepth) * bunker.scale;
      if (Math.hypot(x - bunker.x, z - bunker.z) < bunkerRadius + 1.8 + r) {
        return false;
      }
    }
    for (const slot of FORTIFICATION_SLOTS) {
      if (Math.hypot(x - slot.x, z - slot.z) < 3.2 + r) {
        return false;
      }
    }
    // Keep previously placed boulders separated
    for (const prev of placed) {
      if (Math.hypot(x - prev.x, z - prev.z) < prev.colliderRadius + r + 1.8) {
        return false;
      }
    }
    return true;
  };

  const tryPlaceBoulder = (x: number, z: number, minScale: number, maxScale: number): void => {
    const variant: 0 | 1 = placed.length % 2 === 0 ? 0 : 1;
    const scaleX = minScale + rng() * (maxScale - minScale);
    const scaleY = scaleX * (0.48 + rng() * 0.34);
    const scaleZ = scaleX * (0.78 + rng() * 0.42);
    const yaw = rng() * Math.PI * 2;
    const colliderRadius = (variant === 0 ? 0.75 : 0.7) * ((scaleX + scaleZ) * 0.5) * 0.92;
    if (!isClearForBoulder(x, z, colliderRadius)) {
      return;
    }
    placed.push({
      id: `boulder-${String(placed.length)}`,
      x,
      z,
      yaw,
      scaleX,
      scaleY,
      scaleZ,
      variant,
      colliderRadius,
    });
  };

  // Boulders framing mud zone shores
  for (const zone of MUD_ZONES) {
    for (let i = 0; i < 8; i += 1) {
      const ang = (i / 8) * Math.PI * 2 + rng() * 0.4;
      const bx = zone.x + Math.cos(ang) * zone.radiusX * (1.06 + rng() * 0.18);
      const bz = zone.z + Math.sin(ang) * zone.radiusZ * (1.06 + rng() * 0.18);
      tryPlaceBoulder(bx, bz, 0.75, 1.45);
    }
  }
  // Outer valley & roadside flank rockfalls
  for (let i = 0; i < 26; i += 1) {
    const side = i % 2 === 0 ? -1 : 1;
    const bx = side * (32 + rng() * 46);
    const bz = -76 + rng() * 156;
    tryPlaceBoulder(bx, bz, 0.9, 2.15);
  }

  return placed;
}

const BOULDERS: readonly BoulderPlacementDef[] = generateDeterministicBoulders();

const TOXIC_WORLD_LAYOUT: WorldLayout = {
  arenaHalfExtent: ARENA_HALF_EXTENT,
  playerSpawn: PLAYER_SPAWN,
  maverickSpawn: MAVERICK_SPAWN,
  hubSpawn: HUB_SPAWN,
  hubBarrierZ: HUB_BARRIER_Z,
  hubRangeTargets: HUB_RANGE_TARGETS,
  hubStations: HUB_STATIONS,
  fortificationSlots: FORTIFICATION_SLOTS,
  wreckedCars: WRECKED_CARS,
  sandbagBunkers: SANDBAG_BUNKERS,
  extractionCenter: EXTRACTION_CENTER,
  blastGateCenter: BLAST_GATE_CENTER,
  mudZones: MUD_ZONES,
  winchAnchors: WINCH_ANCHORS,
  colliders: COLLIDERS,
  nestSpawns: NEST_SPAWNS,
  barrelSpawns: BARREL_SPAWNS,
  crateSpawns: CRATE_SPAWNS,
  props: PROPS,
  boulders: BOULDERS,
  tendrilArchFootings: TENDRIL_ARCH_FOOTINGS,
};

export function createToxicWorldLayout(): WorldLayout {
  return TOXIC_WORLD_LAYOUT;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const denom = edge1 - edge0;
  if (Math.abs(denom) < 1e-9) {
    return x >= edge1 ? 1 : 0;
  }
  const t = Math.max(0, Math.min(1, (x - edge0) / denom));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothRectMask(
  x: number,
  z: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  feather: number,
): number {
  const mx = smoothstep(minX - feather, minX, x) * (1 - smoothstep(maxX, maxX + feather, x));
  const mz = smoothstep(minZ - feather, minZ, z) * (1 - smoothstep(maxZ, maxZ + feather, z));
  return mx * mz;
}

/**
 * C¹-smooth analytical 3D heightfield for Sludge Valley and the Outpost Hub Terrace.
 * Pure, deterministic, zero-allocation: shared by terrain generation, entity/vehicle
 * grounding, chase camera clearance, decals, and projectile raymarching.
 */
export function sampleTerrainHeight(x: number, z: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(z)) {
    return 0;
  }

  // Rolling Pacific Northwest valley rim flanks (|x| > 26 or far north/south perimeter)
  const westFlank = smoothstep(26, 60, -x);
  const eastFlank = smoothstep(26, 60, x);
  const northRim = smoothstep(85, 92, z);
  const southRim = smoothstep(86, 92, -z);
  const rimFactor = 1 - (1 - westFlank) * (1 - eastFlank) * (1 - northRim) * (1 - southRim);

  const rimNoise = 0.5 + 0.5 * Math.sin(x * 0.085 + 0.7) * Math.cos(z * 0.075 - 0.4);
  const outerLift = smoothstep(54, 88, Math.hypot(x, z));
  const flankHill = rimFactor * (1.75 + 0.9 * rimNoise + 0.85 * outerLift);

  // Subtle natural valley floor undulation (suppressed along the central causeway & flat pads)
  const roadMask = 1 - smoothstep(4.5, 9.5, Math.abs(x));
  const undulation =
    0.14 * Math.sin(x * 0.11 + 0.5) * Math.cos(z * 0.095 - 0.3) + 0.07 * Math.sin((x + z) * 0.07);
  let h = -0.1 + undulation * (1 - 0.75 * roadMask) + flankHill;

  // Zone 2 Black Sludge Marsh depressed bowls (-0.85m) with crowned central road causeway
  const marshWest = 1 - smoothstep(0.28, 1.0, Math.hypot((x + 12) / 24, (z + 20) / 16));
  const marshEast = 1 - smoothstep(0.28, 1.0, Math.hypot((x - 18) / 22, (z + 14) / 15));
  const marshBowl = 1 - (1 - marshWest) * (1 - marshEast);
  const marshEffective = marshBowl * (1 - roadMask);
  h = lerp(h, -0.85, marshEffective);

  const causewayZ = smoothstep(-35, -30, z) * (1 - smoothstep(5, 10, z));
  const causewayMask = roadMask * causewayZ;
  const causewayTarget = 0.06 + 0.12 * Math.cos(x * 0.28);
  h = lerp(h, causewayTarget, causewayMask * 0.85);

  // Zone 3 Ruined Drill Site flanking rises (+1.85m) and central drill pit (-0.45m)
  const drillWestMask = smoothRectMask(x, z, -36, -20, 22, 39, 9.0);
  const drillEastMask = smoothRectMask(x, z, 20, 36, 21, 38, 9.0);
  const drillFlanksMask = 1 - (1 - drillWestMask) * (1 - drillEastMask);
  h = lerp(h, 1.85, drillFlanksMask);

  const drillPitMask = 1 - smoothstep(0.25, 1.0, Math.hypot(x / 18, (z - 30) / 10));
  h = lerp(h, -0.45, drillPitMask);

  // Zone 4 Sludge Crater bowl (-1.10m)
  const craterMask = 1 - smoothstep(0.25, 1.0, Math.hypot(x / 16, (z - 56) / 8.5));
  h = lerp(h, -1.1, craterMask);

  // Zone 3 Perimeter Wall & Blast Gate flat sill (+0.55m for z in [9, 15])
  const gateSillZ = smoothstep(4.0, 9.0, z) * (1 - smoothstep(15.0, 20.0, z));
  const gateSillX = 1 - smoothstep(20.0, 32.0, Math.abs(x));
  h = lerp(h, 0.55, gateSillZ * gateSillX);

  // Zone 4 Extraction Helipad elevated flat concrete deck (+0.85m within radius 12.5m)
  const helipadDist = Math.hypot(x - EXTRACTION_CENTER.x, z - EXTRACTION_CENTER.z);
  const helipadMask = 1 - smoothstep(12.5, 17.5, helipadDist);
  h = lerp(h, 0.85, helipadMask);

  // Zone 1 Elevated Outpost Hub Terrace (+2.40m for z in [-86, -47], x in [-26, 22])
  // and smooth C¹ Outpost Access Ramp descending over z in [-47, -32]
  const rampZ = 1 - smoothstep(-47, -32, z);
  const terraceX = smoothstep(-38, -26, x) * (1 - smoothstep(22, 34, x));
  const terraceMask = rampZ * terraceX;
  h = lerp(h, HUB_TERRACE_Y, terraceMask);

  // Gentle back-ridge rise behind the south Outpost terrace edge (z < -86)
  if (z < -86) {
    h += smoothstep(-86, -92, z) * 1.1;
  }

  return h;
}

/**
 * Zero-allocation central-difference unit surface normal of `sampleTerrainHeight(x, z)`.
 */
export function sampleTerrainNormal(
  x: number,
  z: number,
  out: { x: number; y: number; z: number },
): { x: number; y: number; z: number } {
  if (!Number.isFinite(x) || !Number.isFinite(z)) {
    out.x = 0;
    out.y = 1;
    out.z = 0;
    return out;
  }
  const eps = 0.35;
  const hL = sampleTerrainHeight(x - eps, z);
  const hR = sampleTerrainHeight(x + eps, z);
  const hD = sampleTerrainHeight(x, z - eps);
  const hU = sampleTerrainHeight(x, z + eps);
  const nx = hL - hR;
  const ny = 2 * eps;
  const nz = hD - hU;
  const invLen = 1 / Math.hypot(nx, ny, nz);
  out.x = nx * invLen;
  out.y = ny * invLen;
  out.z = nz * invLen;
  return out;
}

const TERRAIN_RAYCAST_STEP = 0.75;
const TERRAIN_RAYCAST_MAX_CEILING = 4.6;

/**
 * Zero-allocation fixed-step + binary-refinement raymarch against `sampleTerrainHeight(x, z)`.
 * Returns hit distance along the normalized ray in `[0, maxDist]`, or `null` if no hit.
 */
export function raycastTerrain(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
): number | null {
  if (
    !Number.isFinite(ox) ||
    !Number.isFinite(oy) ||
    !Number.isFinite(oz) ||
    !Number.isFinite(dx) ||
    !Number.isFinite(dy) ||
    !Number.isFinite(dz) ||
    !Number.isFinite(maxDist) ||
    maxDist <= 0
  ) {
    return null;
  }

  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-8) {
    return null;
  }
  const ndx = dx / len;
  const ndy = dy / len;
  const ndz = dz / len;

  if (oy <= sampleTerrainHeight(ox, oz)) {
    return 0;
  }

  let prevT = 0;
  let t = 0;
  while (t < maxDist) {
    t = Math.min(maxDist, t + TERRAIN_RAYCAST_STEP);
    const px = ox + ndx * t;
    const py = oy + ndy * t;
    const pz = oz + ndz * t;

    if (py > TERRAIN_RAYCAST_MAX_CEILING && ndy >= 0) {
      return null;
    }

    if (py <= sampleTerrainHeight(px, pz)) {
      let lo = prevT;
      let hi = t;
      for (let i = 0; i < 8; i += 1) {
        const mid = 0.5 * (lo + hi);
        const mx = ox + ndx * mid;
        const my = oy + ndy * mid;
        const mz = oz + ndz * mid;
        if (my <= sampleTerrainHeight(mx, mz)) {
          hi = mid;
        } else {
          lo = mid;
        }
      }
      return 0.5 * (lo + hi);
    }

    prevT = t;
  }

  return null;
}

export interface CircleCollisionResult {
  x: number;
  z: number;
  collided: boolean;
}

export interface VehicleChaseCameraPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

const CHASE_CAMERA_DISTANCE = 9.0;
const CHASE_CAMERA_HEIGHT = 3.95;
const CHASE_CAMERA_BASE_PITCH = 0.095;

/**
 * Shared deterministic 3rd-person Maverick chase camera pose used identically by both
 * `sceneController.ts` (rendering) and `simulation.ts` (crosshair-to-turret ray convergence).
 */
export function computeVehicleChaseCameraPose(
  arenaHalfExtent: number,
  vehX: number,
  vehY: number,
  vehZ: number,
  turretYaw: number,
  turretPitch: number,
  out: VehicleChaseCameraPose,
): VehicleChaseCameraPose {
  const halfBound = Math.max(2, arenaHalfExtent - 1.5);
  const safeVehX = Number.isFinite(vehX) ? vehX : 0;
  const safeVehY = Number.isFinite(vehY) ? vehY : 0;
  const safeVehZ = Number.isFinite(vehZ) ? vehZ : 0;
  const safeYaw = Number.isFinite(turretYaw) ? turretYaw : 0;
  const safePitch = Number.isFinite(turretPitch) ? turretPitch : 0;
  out.x = Math.max(
    -halfBound,
    Math.min(halfBound, safeVehX - Math.sin(safeYaw) * CHASE_CAMERA_DISTANCE),
  );
  out.z = Math.max(
    -halfBound,
    Math.min(halfBound, safeVehZ - Math.cos(safeYaw) * CHASE_CAMERA_DISTANCE),
  );
  out.y = Math.max(safeVehY + CHASE_CAMERA_HEIGHT, sampleTerrainHeight(out.x, out.z) + 1.35);
  out.yaw = safeYaw;
  out.pitch = Math.max(-0.45, Math.min(0.34, safePitch + CHASE_CAMERA_BASE_PITCH));
  return out;
}

/**
 * Resolves a moving circle `(cx, cz, radius)` against a solid circular obstacle `(ox, oz, obsRadius)`.
 */
export function resolveCircleVsCircle(
  cx: number,
  cz: number,
  radius: number,
  ox: number,
  oz: number,
  obsRadius: number,
  out: CircleCollisionResult,
): CircleCollisionResult {
  const minDist = radius + obsRadius;
  const dx = cx - ox;
  const dz = cz - oz;
  const distSq = dx * dx + dz * dz;
  if (distSq >= minDist * minDist) {
    out.x = cx;
    out.z = cz;
    out.collided = false;
    return out;
  }
  out.collided = true;
  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    const push = minDist - dist;
    out.x = cx + (dx / dist) * push;
    out.z = cz + (dz / dist) * push;
  } else {
    out.x = ox + minDist;
    out.z = oz;
  }
  return out;
}

/**
 * Resolves a moving circle `(cx, cz, radius)` against an oriented bounding box centered at `(bx, bz)`
 * with forward axis along `(sin(yaw), cos(yaw))` and half-extents `(halfW, halfL)`.
 */
export function resolveCircleVsObb(
  cx: number,
  cz: number,
  radius: number,
  bx: number,
  bz: number,
  yaw: number,
  halfW: number,
  halfL: number,
  out: CircleCollisionResult,
): CircleCollisionResult {
  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);
  // Transform circle center into box local space: localX = right, localZ = forward
  const relX = cx - bx;
  const relZ = cz - bz;
  let localX = relX * cosY - relZ * sinY;
  let localZ = relX * sinY + relZ * cosY;

  const clampedX = Math.max(-halfW, Math.min(halfW, localX));
  const clampedZ = Math.max(-halfL, Math.min(halfL, localZ));
  const dx = localX - clampedX;
  const dz = localZ - clampedZ;
  const distSq = dx * dx + dz * dz;

  if (distSq >= radius * radius) {
    out.x = cx;
    out.z = cz;
    out.collided = false;
    return out;
  }

  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    const push = radius - dist;
    localX += (dx / dist) * push;
    localZ += (dz / dist) * push;
  } else {
    const penLeft = localX + halfW;
    const penRight = halfW - localX;
    const penBack = localZ + halfL;
    const penFront = halfL - localZ;
    const minPen = Math.min(penLeft, penRight, penBack, penFront);
    if (minPen === penLeft) {
      localX = -halfW - radius;
    } else if (minPen === penRight) {
      localX = halfW + radius;
    } else if (minPen === penBack) {
      localZ = -halfL - radius;
    } else {
      localZ = halfL + radius;
    }
  }

  out.x = bx + localX * cosY + localZ * sinY;
  out.z = bz - localX * sinY + localZ * cosY;
  out.collided = true;
  return out;
}

/**
 * Samples mud bog depth/drag factor in `[0, 1]` at world coordinate `(x, z)`.
 */
export function sampleMudFactor(layout: WorldLayout, x: number, z: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(z)) {
    return 0;
  }
  let maxDrag = 0;
  for (const zone of layout.mudZones) {
    const nx = (x - zone.x) / zone.radiusX;
    const nz = (z - zone.z) / zone.radiusZ;
    const distSq = nx * nx + nz * nz;
    if (distSq >= 1) {
      continue;
    }
    const dist = Math.sqrt(distSq);
    const edgeFactor = Math.min(1, (1 - dist) / 0.25);
    const drag = zone.drag * edgeFactor;
    if (drag > maxDrag) {
      maxDrag = drag;
    }
  }
  return maxDrag;
}

const obbCollisionScratch: CircleCollisionResult = { x: 0, z: 0, collided: false };

/**
 * Resolves a 2D circle against arena bounds, solid world box colliders, pylons, props,
 * tendril footings, boulders, wrecked vehicles, and sandbag bunkers.
 * When `blastGateOpen` is `true`, the Reinforced Steel Blast Gate collider is ignored.
 * When `hubContained` is `true`, clamps `z` to stay inside the Outpost Hub terrace (`z <= hubBarrierZ - radius`).
 * Pass a reusable `out` object on hot loops to avoid per-call allocations.
 */
export function resolveCircleWorldCollisions(
  layout: WorldLayout,
  blastGateOpen: boolean,
  x: number,
  z: number,
  radius: number,
  out?: CircleCollisionResult,
  hubContained = false,
): CircleCollisionResult {
  const safeRadius = Math.max(0.1, Number.isFinite(radius) ? radius : 0.1);
  const limit = Math.max(1, layout.arenaHalfExtent - safeRadius);
  const maxZ = hubContained ? Math.min(limit, layout.hubBarrierZ - safeRadius) : limit;

  let cx = Number.isFinite(x) ? x : 0;
  let cz = Number.isFinite(z) ? z : 0;
  let collided = false;

  if (cx < -limit) {
    cx = -limit;
    collided = true;
  } else if (cx > limit) {
    cx = limit;
    collided = true;
  }
  if (cz < -limit) {
    cz = -limit;
    collided = true;
  } else if (cz > maxZ) {
    cz = maxZ;
    collided = true;
  }

  for (let pass = 0; pass < 2; pass += 1) {
    for (const box of layout.colliders) {
      if (blastGateOpen && box.kind === "blast-gate") {
        continue;
      }
      const closestX = Math.max(box.minX, Math.min(cx, box.maxX));
      const closestZ = Math.max(box.minZ, Math.min(cz, box.maxZ));
      const dx = cx - closestX;
      const dz = cz - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq >= safeRadius * safeRadius) {
        continue;
      }

      collided = true;
      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        const push = safeRadius - dist;
        cx += (dx / dist) * push;
        cz += (dz / dist) * push;
      } else {
        // Circle center is inside AABB; push out along the nearest face
        const penLeft = cx - box.minX;
        const penRight = box.maxX - cx;
        const penBottom = cz - box.minZ;
        const penTop = box.maxZ - cz;
        const minPen = Math.min(penLeft, penRight, penBottom, penTop);
        if (minPen === penLeft) {
          cx = box.minX - safeRadius;
        } else if (minPen === penRight) {
          cx = box.maxX + safeRadius;
        } else if (minPen === penBottom) {
          cz = box.minZ - safeRadius;
        } else {
          cz = box.maxZ + safeRadius;
        }
      }
    }

    // Solid cylindrical winch pylons
    for (const anchor of layout.winchAnchors) {
      if (anchor.isBlastGate) {
        continue;
      }
      const minDist = safeRadius + 0.62;
      const dx = cx - anchor.x;
      const dz = cz - anchor.z;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist) {
        collided = true;
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const push = minDist - dist;
          cx += (dx / dist) * push;
          cz += (dz / dist) * push;
        } else {
          cx = anchor.x + minDist;
        }
      }
    }

    // Solid vertical static props (dead pines & floodlight towers)
    for (const prop of layout.props) {
      const propRadius =
        prop.kind === "dead-pine"
          ? 0.48 * prop.scale
          : prop.kind === "floodlight"
            ? 0.38 * prop.scale
            : 0;
      if (propRadius <= 0) {
        continue;
      }
      const minDist = safeRadius + propRadius;
      const dx = cx - prop.x;
      const dz = cz - prop.z;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist) {
        collided = true;
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const push = minDist - dist;
          cx += (dx / dist) * push;
          cz += (dz / dist) * push;
        } else {
          cx = prop.x + minDist;
        }
      }
    }

    // Solid tendril-arch root pillar footings
    for (const footing of layout.tendrilArchFootings) {
      const minDist = safeRadius + footing.radius;
      const dx = cx - footing.x;
      const dz = cz - footing.z;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist) {
        collided = true;
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const push = minDist - dist;
          cx += (dx / dist) * push;
          cz += (dz / dist) * push;
        } else {
          cx = footing.x + minDist;
        }
      }
    }

    // Solid marsh-edge & valley boulders
    for (const boulder of layout.boulders) {
      const minDist = safeRadius + boulder.colliderRadius;
      const dx = cx - boulder.x;
      const dz = cz - boulder.z;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist) {
        collided = true;
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const push = minDist - dist;
          cx += (dx / dist) * push;
          cz += (dz / dist) * push;
        } else {
          cx = boulder.x + minDist;
        }
      }
    }

    // Solid burned-out wrecked vehicles (oriented bounding boxes)
    for (const wreck of layout.wreckedCars) {
      resolveCircleVsObb(
        cx,
        cz,
        safeRadius,
        wreck.x,
        wreck.z,
        wreck.yaw,
        wreck.halfWidth * wreck.scale,
        wreck.halfLength * wreck.scale,
        obbCollisionScratch,
      );
      if (obbCollisionScratch.collided) {
        cx = obbCollisionScratch.x;
        cz = obbCollisionScratch.z;
        collided = true;
      }
    }

    // Solid tactical sandbag bunkers (oriented bounding boxes)
    for (const bunker of layout.sandbagBunkers) {
      resolveCircleVsObb(
        cx,
        cz,
        safeRadius,
        bunker.x,
        bunker.z,
        bunker.yaw,
        bunker.halfWidth * bunker.scale,
        bunker.halfDepth * bunker.scale,
        obbCollisionScratch,
      );
      if (obbCollisionScratch.collided) {
        cx = obbCollisionScratch.x;
        cz = obbCollisionScratch.z;
        collided = true;
      }
    }
  }

  cx = Math.max(-limit, Math.min(limit, cx));
  if (cz > maxZ) {
    cz = maxZ;
    collided = true;
  }
  cz = Math.max(-limit, Math.min(maxZ, cz));

  if (out) {
    out.x = cx;
    out.z = cz;
    out.collided = collided;
    return out;
  }
  return { x: cx, z: cz, collided };
}

/**
 * Selects the best reachable Winch Anchor within `WINCH_MAX_RANGE`.
 * Prioritizes the closed Blast Gate when nearby, then forward-aligned pylons.
 */
export function findBestWinchAnchor(
  layout: WorldLayout,
  blastGateOpen: boolean,
  vx: number,
  vz: number,
  yaw: number,
): WinchAnchorDef | null {
  if (!Number.isFinite(vx) || !Number.isFinite(vz)) {
    return null;
  }
  const safeYaw = Number.isFinite(yaw) ? yaw : 0;
  const fx = Math.sin(safeYaw);
  const fz = Math.cos(safeYaw);
  const inMud = sampleMudFactor(layout, vx, vz) > 0.12;

  let best: WinchAnchorDef | null = null;
  let bestScore = -Infinity;

  for (const anchor of layout.winchAnchors) {
    if (anchor.isBlastGate && blastGateOpen) {
      continue;
    }
    const dx = anchor.x - vx;
    const dz = anchor.z - vz;
    const dist = Math.hypot(dx, dz);
    if (dist > WINCH_MAX_RANGE || dist < 1.5) {
      continue;
    }

    const forwardDot = (dx * fx + dz * fz) / dist;

    if (anchor.isBlastGate) {
      // Only lock onto the closed Blast Gate when reasonably close (never steal winch from deep marsh mud!)
      if (dist > 18 || vz > anchor.z + 2 || forwardDot < -0.35) {
        continue;
      }
      if (inMud && dist > 12) {
        continue;
      }
    }

    let score = forwardDot * 30 - dist * 0.45;

    if (anchor.isBlastGate && !blastGateOpen) {
      score += 45;
    }

    if (score > bestScore) {
      bestScore = score;
      best = anchor;
    }
  }

  return best;
}
