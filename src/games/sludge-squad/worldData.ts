import {
  FORTIFICATION_COSTS,
  HUB_BARREL_RESPAWN_SEC,
  OPERATION_SPECS,
  WINCH_MAX_RANGE,
} from "./constants.ts";
import type {
  BiomeId,
  BoulderPlacementDef,
  BoxColliderDef,
  CircleColliderDef,
  FootstepSurface,
  FortificationSlotDef,
  HubStationDef,
  MudZoneDef,
  OperationId,
  PropPlacementDef,
  RangeTargetDef,
  SandbagPlacementDef,
  VehicleKind,
  WinchAnchorDef,
  WorldLayout,
  WreckPlacementDef,
} from "./types.ts";
import { churchHighwayCenterX, getWorldPines, getWorldRocks } from "./scenery.ts";

const ARENA_HALF_EXTENT = 92;
const HUB_TERRACE_Y = 2.4;
export const MARSH_WATER_LEVEL_Y = -0.46;
const WALKABLE_STEP_UP_HEIGHT = 0.55;
export const WALKABLE_PASS_MARGIN = 0.42;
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
  maverick: { x: 7.4, z: -61.2, yaw: -0.16 },
  leonPos: { x: 11.4, z: -72.0, yaw: -0.95 },
};

const HUB_RANGE_TARGETS: readonly RangeTargetDef[] = [
  { id: "range-target-1", x: -9.5, z: -64, yaw: Math.PI },
  { id: "range-target-2", x: -7.0, z: -64, yaw: Math.PI },
  { id: "range-target-3", x: -10.5, z: -59, yaw: Math.PI },
  { id: "range-target-4", x: -6.5, z: -59, yaw: Math.PI },
  { id: "range-target-5", x: -9.0, z: -54, yaw: Math.PI },
  { id: "range-target-6", x: -5.5, z: -54, yaw: Math.PI },
];

const SHARED_HUB_COLLIDERS: readonly BoxColliderDef[] = [
  // Zone 1 Outpost bunker, Hub structures & north exit barriers
  {
    id: "outpost-bunker-w",
    minX: -24,
    maxX: -14,
    minZ: -74,
    maxZ: -64,
    height: 4.4,
    kind: "building",
  },
  // Open-Bay Barracks // OPS War Room walls, corner columns & Mission Terminal
  // (West bay x=10.5 z in [-75.56, -67.44] & SW front bay z=-76 x in [10.94, 16.29] stay open)
  {
    id: "hub-barracks-wall-e",
    minX: 19.14,
    maxX: 19.5,
    minZ: -76.0,
    maxZ: -67.0,
    height: 4.0,
    kind: "structure",
  },
  {
    id: "hub-barracks-wall-n",
    minX: 10.5,
    maxX: 19.5,
    minZ: -67.36,
    maxZ: -67.0,
    height: 4.0,
    kind: "structure",
  },
  {
    id: "hub-barracks-wall-s",
    minX: 16.29,
    maxX: 19.5,
    minZ: -76.0,
    maxZ: -75.56,
    height: 4.0,
    kind: "structure",
  },
  {
    id: "hub-barracks-col-sw",
    minX: 10.5,
    maxX: 10.94,
    minZ: -76.0,
    maxZ: -75.56,
    height: 4.2,
    kind: "structure",
  },
  {
    id: "hub-barracks-col-nw",
    minX: 10.5,
    maxX: 10.94,
    minZ: -67.44,
    maxZ: -67.0,
    height: 4.2,
    kind: "structure",
  },
  {
    id: "hub-barracks-terminal",
    minX: 13.3,
    maxX: 14.3,
    minZ: -72.58,
    maxZ: -70.42,
    height: 1.55,
    kind: "structure",
  },
  // Class Locker cabinets & adjacent Range Ammo Bench (table next to Class Locker)
  {
    id: "hub-class-locker",
    minX: -14.05,
    maxX: -13.05,
    minZ: -75.85,
    maxZ: -72.15,
    height: 2.75,
    kind: "structure",
  },
  {
    id: "hub-ammo-bench",
    minX: -10.75,
    maxX: -8.25,
    minZ: -71.96,
    maxZ: -71.04,
    height: 0.99,
    topY: HUB_TERRACE_Y + 0.99,
    walkable: true,
    kind: "structure",
  },
  // 360° Fortified Outpost Hub Perimeter Walls (x in [-25.4, 21.6], z in [-86.0, -47.6]; front gate spans x in [-5.0, +11.0])
  {
    id: "outpost-wall-w",
    minX: -25.4,
    maxX: -24.2,
    minZ: -85.6,
    maxZ: -47.6,
    height: 3.6,
    kind: "structure",
  },
  {
    id: "outpost-wall-e",
    minX: 20.4,
    maxX: 21.6,
    minZ: -85.6,
    maxZ: -47.6,
    height: 3.6,
    kind: "structure",
  },
  {
    id: "outpost-wall-s",
    minX: -25.4,
    maxX: 21.6,
    minZ: -86.0,
    maxZ: -84.8,
    height: 3.6,
    kind: "structure",
  },
  {
    id: "outpost-wall-nw",
    minX: -25.4,
    maxX: -5.0,
    minZ: -49.0,
    maxZ: -47.6,
    height: 3.6,
    kind: "structure",
  },
  {
    id: "outpost-wall-ne",
    minX: 11.0,
    maxX: 21.6,
    minZ: -49.0,
    maxZ: -47.6,
    height: 3.6,
    kind: "structure",
  },
];

const SHARED_HUB_SANDBAGS: readonly SandbagPlacementDef[] = [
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
];

const SHARED_HUB_PROPS: readonly PropPlacementDef[] = [
  { id: "outpost-tower-1", x: -19, z: -69, yaw: 0.2, scale: 1, kind: "outpost-tower" },
  { id: "floodlight-outpost", x: 11.8, z: -54.6, yaw: -2.15, scale: 1, kind: "floodlight" },
  { id: "floodlight-exit", x: -13, z: -46, yaw: 0.4, scale: 1, kind: "floodlight" },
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
    label: "East Ramp Floodlight",
    kind: "floodlight-generator",
    x: 10.5,
    z: 65,
    yaw: 0.45,
    cost: FORTIFICATION_COSTS["floodlight-generator"],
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
  ...SHARED_HUB_SANDBAGS,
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
  { id: "drill-pit", x: 0, z: 30, radiusX: 18, radiusZ: 10, drag: 0.74, floodsRoad: true },
  { id: "sludge-crater", x: 0, z: 56, radiusX: 14, radiusZ: 8, drag: 0.72, floodsRoad: true },
];

const WINCH_ANCHORS: readonly WinchAnchorDef[] = [
  // 6 Black Sludge Marsh pylons ensuring every bog tile is <= 34m from an anchor
  { id: "pylon-marsh-sw", x: -34, y: 1.8, z: -36 },
  { id: "pylon-marsh-nw", x: -34, y: 1.8, z: -2 },
  // Centre pylons stand on the verge so the road out of the Outpost stays clear
  { id: "pylon-marsh-cs", x: 7.4, y: 1.8, z: -31 },
  { id: "pylon-marsh-cn", x: 8, y: 1.8, z: 2 },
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
  ...SHARED_HUB_COLLIDERS,
  // Zone 3 Drill Site low concrete pump foundation pads (1.15m tall so drill-rig-w/e derricks & motors sit cleanly atop!)
  {
    id: "drill-pad-w",
    minX: -36,
    maxX: -28,
    minZ: 28,
    maxZ: 36,
    height: 1.15,
    kind: "building",
  },
  {
    id: "drill-pad-e",
    minX: 28,
    maxX: 36,
    minZ: 22,
    maxZ: 30,
    height: 1.15,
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
    walkable: true,
    kind: "barrier",
  },
  {
    id: "extract-barrier-e",
    minX: 12,
    maxX: 18,
    minZ: 72,
    maxZ: 73.5,
    height: 1.3,
    walkable: true,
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

const VALLEY_FUEL_CAN_SPAWNS = [
  { id: "fuel-valley-ramp", x: -4.2, z: -38.5 },
  { id: "fuel-valley-marsh", x: 3.5, z: -4.0 },
  { id: "fuel-valley-depot", x: -4.8, z: 44.0 },
] as const;

const PROPS: readonly PropPlacementDef[] = [
  ...SHARED_HUB_PROPS,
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

function extractTendrilArchFootings(
  props: readonly PropPlacementDef[],
): readonly CircleColliderDef[] {
  return props
    .filter((prop) => prop.kind === "tendril-arch")
    .flatMap((prop) => [...getTendrilArchFootings(prop)]);
}

interface BoulderGenerationInput {
  readonly seed: number;
  readonly extractionCenter: { readonly x: number; readonly z: number; readonly radius: number };
  readonly blastGateCenter: { readonly x: number; readonly z: number; readonly width: number };
  readonly mudZones: readonly MudZoneDef[];
  readonly colliders: readonly BoxColliderDef[];
  readonly nestSpawns: readonly { readonly x: number; readonly z: number }[];
  readonly barrelSpawns: readonly { readonly x: number; readonly z: number }[];
  readonly crateSpawns: readonly { readonly x: number; readonly z: number }[];
  readonly winchAnchors: readonly WinchAnchorDef[];
  readonly props: readonly PropPlacementDef[];
  readonly tendrilArchFootings: readonly CircleColliderDef[];
  readonly wreckedCars: readonly WreckPlacementDef[];
  readonly sandbagBunkers: readonly SandbagPlacementDef[];
  readonly fortificationSlots: readonly FortificationSlotDef[];
  readonly fuelCanSpawns?: readonly { readonly x: number; readonly z: number }[];
  readonly sludgeSeedPos?: { readonly x: number; readonly z: number };
  readonly roadCenterX?: (z: number) => number;
}

function generateDeterministicBoulders(
  input: BoulderGenerationInput,
): readonly BoulderPlacementDef[] {
  const rng = createWorldRng(input.seed);
  const placed: BoulderPlacementDef[] = [];

  const isClearForBoulder = (x: number, z: number, r: number): boolean => {
    // Keep clear of arena perimeter
    if (Math.abs(x) > ARENA_HALF_EXTENT - 4.5 - r || Math.abs(z) > ARENA_HALF_EXTENT - 4.5 - r) {
      return false;
    }
    // Keep central driving road clear (|x - roadCenterX(z)| < 6.4)
    const roadX = input.roadCenterX ? input.roadCenterX(z) : 0;
    if (Math.abs(x - roadX) < 6.4 + r || Math.abs(x) < 6.4 + r) {
      return false;
    }
    // Keep Outpost pad clear (z < -47 && x > -27 && x < 23)
    if (z < -47 + r && x > -27 - r && x < 23 + r) {
      return false;
    }
    // Keep Extraction pad clear (dist < 13.5)
    if (Math.hypot(x - input.extractionCenter.x, z - input.extractionCenter.z) < 13.5 + r) {
      return false;
    }
    // Keep Blast Gate corridor clear (|z - blastGateCenter.z| < 5.5)
    if (Math.abs(z - input.blastGateCenter.z) < 5.5 + r) {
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
    for (const box of input.colliders) {
      if (
        x > box.minX - (2.2 + r) &&
        x < box.maxX + (2.2 + r) &&
        z > box.minZ - (2.2 + r) &&
        z < box.maxZ + (2.2 + r)
      ) {
        return false;
      }
    }
    // Keep Nests, Barrels, Crates, Winch Anchors, Fuel Cans clear
    for (const n of input.nestSpawns) {
      if (Math.hypot(x - n.x, z - n.z) < 4.8 + r) return false;
    }
    for (const b of input.barrelSpawns) {
      if (Math.hypot(x - b.x, z - b.z) < 2.8 + r) return false;
    }
    for (const c of input.crateSpawns) {
      if (Math.hypot(x - c.x, z - c.z) < 3.2 + r) return false;
    }
    for (const a of input.winchAnchors) {
      if (Math.hypot(x - a.x, z - a.z) < 3.2 + r) return false;
    }
    if (input.fuelCanSpawns) {
      for (const f of input.fuelCanSpawns) {
        if (Math.hypot(x - f.x, z - f.z) < 2.6 + r) return false;
      }
    }
    if (input.sludgeSeedPos) {
      if (Math.hypot(x - input.sludgeSeedPos.x, z - input.sludgeSeedPos.z) < 3.0 + r) return false;
    }
    // Keep static props clear (dead pines, floodlights, structures, tendril-arch center openings)
    for (const prop of input.props) {
      if (prop.kind === "tendril-arch") {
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
    for (const footing of input.tendrilArchFootings) {
      if (Math.hypot(x - footing.x, z - footing.z) < footing.radius + 1.8 + r) {
        return false;
      }
    }
    // Keep wrecked cars, sandbag bunkers, and fortification slots clear
    for (const wreck of input.wreckedCars) {
      const wreckRadius = Math.hypot(wreck.halfWidth, wreck.halfLength) * wreck.scale;
      if (Math.hypot(x - wreck.x, z - wreck.z) < wreckRadius + 2.0 + r) {
        return false;
      }
    }
    for (const bunker of input.sandbagBunkers) {
      const bunkerRadius = Math.hypot(bunker.halfWidth, bunker.halfDepth) * bunker.scale;
      if (Math.hypot(x - bunker.x, z - bunker.z) < bunkerRadius + 1.8 + r) {
        return false;
      }
    }
    for (const slot of input.fortificationSlots) {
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
  for (const zone of input.mudZones) {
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

const TENDRIL_ARCH_FOOTINGS: readonly CircleColliderDef[] = extractTendrilArchFootings(PROPS);

const BOULDERS: readonly BoulderPlacementDef[] = generateDeterministicBoulders({
  seed: 40779,
  extractionCenter: EXTRACTION_CENTER,
  blastGateCenter: BLAST_GATE_CENTER,
  mudZones: MUD_ZONES,
  colliders: COLLIDERS,
  nestSpawns: NEST_SPAWNS,
  barrelSpawns: BARREL_SPAWNS,
  crateSpawns: CRATE_SPAWNS,
  winchAnchors: WINCH_ANCHORS,
  props: PROPS,
  tendrilArchFootings: TENDRIL_ARCH_FOOTINGS,
  wreckedCars: WRECKED_CARS,
  sandbagBunkers: SANDBAG_BUNKERS,
  fortificationSlots: FORTIFICATION_SLOTS,
});

// ---------------------------------------------------------------------------
// OP 02: CHURCH OF THE DAMNED ("church-damned") — Daylight PNW Mountain Highway,
// Containment Dam A-11, and St. Godard's Gothic Church Courtyard
// ---------------------------------------------------------------------------

const CHURCH_EXTRACTION_CENTER = { x: 0, z: 48, radius: 14 } as const;
const CHURCH_BLAST_GATE_CENTER = { x: 0, z: 16, width: 18 } as const;

const CHURCH_FORTIFICATION_SLOTS: readonly FortificationSlotDef[] = [
  {
    id: "fort-church-sw",
    label: "South-West Auto-Turret",
    kind: "auto-turret",
    x: -11,
    z: 38,
    yaw: -0.35,
    cost: FORTIFICATION_COSTS["auto-turret"],
  },
  {
    id: "fort-church-se",
    label: "South-East Shock Coil",
    kind: "shock-coil",
    x: 11,
    z: 38,
    yaw: 0.35,
    cost: FORTIFICATION_COSTS["shock-coil"],
  },
  {
    id: "fort-church-gate",
    label: "Courtyard Saw Trap",
    kind: "saw-trap",
    x: 0,
    z: 36,
    yaw: 0,
    cost: FORTIFICATION_COSTS["saw-trap"],
  },
  {
    id: "fort-church-west",
    label: "West Cloister Floodlight",
    kind: "floodlight-generator",
    x: -17,
    z: 51,
    yaw: -1.2,
    cost: FORTIFICATION_COSTS["floodlight-generator"],
  },
  {
    id: "fort-church-east",
    label: "East Cloister Barbed Wire",
    kind: "barbed-wire",
    x: 17,
    z: 51,
    yaw: 1.2,
    cost: FORTIFICATION_COSTS["barbed-wire"],
  },
  {
    id: "fort-church-sanctuary",
    label: "Sanctuary Mortar",
    kind: "mortar",
    x: 0,
    z: 58,
    yaw: 0,
    cost: FORTIFICATION_COSTS.mortar,
  },
];

const CHURCH_WRECKED_CARS: readonly WreckPlacementDef[] = [
  {
    id: "church-wreck-1",
    x: 13.5,
    z: -36.0,
    yaw: -0.5,
    scale: 1.0,
    halfWidth: 1.15,
    halfLength: 2.45,
  },
  {
    id: "church-wreck-2",
    x: -14.0,
    z: -28.0,
    yaw: 0.65,
    scale: 1.0,
    halfWidth: 1.15,
    halfLength: 2.45,
  },
  {
    id: "church-wreck-3",
    x: 20.0,
    z: -14.0,
    yaw: 1.95,
    scale: 1.0,
    halfWidth: 1.15,
    halfLength: 2.45,
  },
  {
    id: "church-wreck-4",
    x: -18.5,
    z: 4.0,
    yaw: -0.85,
    scale: 1.0,
    halfWidth: 1.15,
    halfLength: 2.45,
  },
  {
    id: "church-wreck-5",
    x: 16.5,
    z: 24.5,
    yaw: 0.9,
    scale: 1.0,
    halfWidth: 1.15,
    halfLength: 2.45,
  },
  {
    id: "church-wreck-6",
    x: -30.5,
    z: 46.0,
    yaw: -1.1,
    scale: 1.0,
    halfWidth: 1.15,
    halfLength: 2.45,
  },
];

const CHURCH_SANDBAG_BUNKERS: readonly SandbagPlacementDef[] = [
  ...SHARED_HUB_SANDBAGS,
  {
    id: "sandbag-church-sw",
    x: -7.5,
    z: 42.5,
    yaw: 0.4,
    scale: 1.0,
    halfWidth: 1.95,
    halfDepth: 0.6,
  },
  {
    id: "sandbag-church-se",
    x: 7.5,
    z: 42.5,
    yaw: -0.4,
    scale: 1.0,
    halfWidth: 1.95,
    halfDepth: 0.6,
  },
  {
    id: "sandbag-church-nw",
    x: -10.5,
    z: 56.0,
    yaw: 2.55,
    scale: 1.0,
    halfWidth: 1.95,
    halfDepth: 0.6,
  },
  {
    id: "sandbag-church-ne",
    x: 10.5,
    z: 56.0,
    yaw: -2.55,
    scale: 1.0,
    halfWidth: 1.95,
    halfDepth: 0.6,
  },
];

const CHURCH_MUD_ZONES: readonly MudZoneDef[] = [
  { id: "highway-mud-w", x: -18, z: -16, radiusX: 16, radiusZ: 12, drag: 0.76 },
  { id: "highway-mud-e", x: 22, z: -4, radiusX: 16, radiusZ: 12, drag: 0.78 },
  { id: "church-creek-mud", x: -14, z: 26, radiusX: 14, radiusZ: 7, drag: 0.72 },
];

const CHURCH_WINCH_ANCHORS: readonly WinchAnchorDef[] = [
  { id: "pylon-hwy-sw", x: -30, y: 1.8, z: -26 },
  { id: "pylon-hwy-nw", x: -30, y: 1.8, z: -4 },
  { id: "pylon-hwy-cs", x: 6.4, y: 1.8, z: -26 },
  { id: "pylon-hwy-cm", x: -2.5, y: 1.8, z: -6 },
  { id: "pylon-hwy-se", x: 34, y: 1.8, z: -16 },
  { id: "pylon-hwy-ne", x: 34, y: 1.8, z: 8 },
  { id: "pylon-creek-w", x: -26, y: 1.8, z: 28 },
  { id: "pylon-creek-e", x: 8, y: 1.8, z: 28 },
  { id: "pylon-church-w", x: -19, y: 1.8, z: 42 },
  { id: "pylon-church-e", x: 19, y: 1.8, z: 42 },
  { id: "blast-gate-anchor", x: 0, y: 1.6, z: 16, isBlastGate: true },
];

const CHURCH_COLLIDERS: readonly BoxColliderDef[] = [
  // Highway barricade wall + central steel gate
  {
    id: "church-barricade-west",
    minX: -92,
    maxX: -9,
    minZ: 14.6,
    maxZ: 17.4,
    height: 4.4,
    kind: "wall",
  },
  {
    id: "church-barricade-east",
    minX: 9,
    maxX: 92,
    minZ: 14.6,
    maxZ: 17.4,
    height: 4.4,
    kind: "wall",
  },
  {
    id: "blast-gate",
    minX: -9,
    maxX: 9,
    minZ: 14.9,
    maxZ: 17.1,
    height: 4.0,
    kind: "blast-gate",
  },
  ...SHARED_HUB_COLLIDERS,
  // St. Godard's Gothic Church Sanctuary & Cloister courtyard walls
  {
    id: "church-nave-main",
    minX: -10,
    maxX: 10,
    minZ: 64,
    maxZ: 75,
    height: 14.5,
    kind: "building",
  },
  {
    id: "church-cloister-w",
    minX: -24,
    maxX: -22.2,
    minZ: 38,
    maxZ: 62,
    height: 3.2,
    kind: "wall",
  },
  {
    id: "church-cloister-e",
    minX: 22.2,
    maxX: 24,
    minZ: 38,
    maxZ: 62,
    height: 3.2,
    kind: "wall",
  },
  {
    id: "church-cover-w",
    minX: -14,
    maxX: -9,
    minZ: 48,
    maxZ: 49.4,
    height: 1.25,
    walkable: true,
    kind: "barrier",
  },
  {
    id: "church-cover-e",
    minX: 9,
    maxX: 14,
    minZ: 48,
    maxZ: 49.4,
    height: 1.25,
    walkable: true,
    kind: "barrier",
  },
  // Containment Dam A-11 massive north valley retaining wall
  {
    id: "dam-a11-wall",
    minX: -82,
    maxX: 82,
    minZ: 80,
    maxZ: 88,
    height: 10.5,
    kind: "structure",
  },
];

const CHURCH_NEST_SPAWNS = [
  { id: "church-nest-1", label: "Highway South Blockade", x: -14, z: -14 },
  { id: "church-nest-2", label: "Dam Overpass Blockade", x: 16, z: 2 },
] as const;

const CHURCH_BARREL_SPAWNS: readonly {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly hubRespawnSec?: number;
}[] = [
  { id: "barrel-hub-range", x: -8.0, z: -57.5, hubRespawnSec: HUB_BARREL_RESPAWN_SEC },
  { id: "church-barrel-1", x: -5.0, z: -42 },
  { id: "church-barrel-2", x: 8.5, z: -30 },
  { id: "church-barrel-3", x: -10.5, z: -18 },
  { id: "church-barrel-4", x: 12.0, z: -6 },
  { id: "church-barrel-5", x: -5.0, z: 12 },
  { id: "church-barrel-6", x: 5.0, z: 12 },
  { id: "church-barrel-7", x: -8.5, z: 32 },
  { id: "church-barrel-8", x: 8.5, z: 32 },
  { id: "church-barrel-9", x: -14.0, z: 44 },
  { id: "church-barrel-10", x: 14.0, z: 44 },
];

const CHURCH_CRATE_SPAWNS = [
  { id: "church-crate-1", x: -7, z: -62 },
  { id: "church-crate-2", x: 24, z: -24 },
  { id: "church-crate-3", x: -20, z: 22 },
  { id: "church-crate-4", x: 15, z: 58 },
] as const;

const CHURCH_FUEL_CAN_SPAWNS = [
  { id: "fuel-church-ramp", x: -4.5, z: -36.5 },
  { id: "fuel-church-hwy", x: 8.0, z: -14.0 },
  { id: "fuel-church-yard", x: -15.5, z: 56.0 },
] as const;

const CHURCH_PROPS: readonly PropPlacementDef[] = [
  ...SHARED_HUB_PROPS,
  { id: "church-floodlight-gate", x: -12, z: 12, yaw: 0.5, scale: 1, kind: "floodlight" },
  { id: "church-floodlight-sw", x: -19, z: 36, yaw: 0.7, scale: 1, kind: "floodlight" },
  { id: "church-floodlight-se", x: 19, z: 36, yaw: -0.7, scale: 1, kind: "floodlight" },
  { id: "church-floodlight-n", x: 15, z: 61, yaw: -2.2, scale: 1, kind: "floodlight" },
  { id: "church-arch-w", x: -34, z: 66, yaw: 0.35, scale: 1.15, kind: "tendril-arch" },
  { id: "church-arch-e", x: 34, z: 66, yaw: -0.35, scale: 1.15, kind: "tendril-arch" },
  // Alpine PNW pines lining the mountain highway & dam canyon
  { id: "church-pine-1", x: -44, z: -72, yaw: 0.5, scale: 1.1, kind: "dead-pine" },
  { id: "church-pine-2", x: 36, z: -64, yaw: 1.8, scale: 1.05, kind: "dead-pine" },
  { id: "church-pine-3", x: -46, z: -34, yaw: 2.3, scale: 1.15, kind: "dead-pine" },
  { id: "church-pine-4", x: 46, z: -32, yaw: 0.7, scale: 1.12, kind: "dead-pine" },
  { id: "church-pine-5", x: -48, z: -8, yaw: 1.2, scale: 1.08, kind: "dead-pine" },
  { id: "church-pine-6", x: 48, z: -4, yaw: 2.6, scale: 1.14, kind: "dead-pine" },
  { id: "church-pine-7", x: -48, z: 26, yaw: 0.4, scale: 1.18, kind: "dead-pine" },
  { id: "church-pine-8", x: 48, z: 26, yaw: 1.9, scale: 1.1, kind: "dead-pine" },
  { id: "church-pine-9", x: -44, z: 52, yaw: 2.7, scale: 1.15, kind: "dead-pine" },
  { id: "church-pine-10", x: 44, z: 52, yaw: 0.9, scale: 1.12, kind: "dead-pine" },
  { id: "church-pine-11", x: -56, z: 72, yaw: 1.5, scale: 1.2, kind: "dead-pine" },
  { id: "church-pine-12", x: 56, z: 72, yaw: 2.1, scale: 1.2, kind: "dead-pine" },
];

const CHURCH_TENDRIL_FOOTINGS: readonly CircleColliderDef[] =
  extractTendrilArchFootings(CHURCH_PROPS);

const CHURCH_BOULDERS: readonly BoulderPlacementDef[] = generateDeterministicBoulders({
  seed: 51823,
  extractionCenter: CHURCH_EXTRACTION_CENTER,
  blastGateCenter: CHURCH_BLAST_GATE_CENTER,
  mudZones: CHURCH_MUD_ZONES,
  colliders: CHURCH_COLLIDERS,
  nestSpawns: CHURCH_NEST_SPAWNS,
  barrelSpawns: CHURCH_BARREL_SPAWNS,
  crateSpawns: CHURCH_CRATE_SPAWNS,
  winchAnchors: CHURCH_WINCH_ANCHORS,
  props: CHURCH_PROPS,
  tendrilArchFootings: CHURCH_TENDRIL_FOOTINGS,
  wreckedCars: CHURCH_WRECKED_CARS,
  sandbagBunkers: CHURCH_SANDBAG_BUNKERS,
  fortificationSlots: CHURCH_FORTIFICATION_SLOTS,
  fuelCanSpawns: CHURCH_FUEL_CAN_SPAWNS,
  sludgeSeedPos: { x: 13.5, z: 31.5 },
  roadCenterX: churchHighwayCenterX,
});

// ---------------------------------------------------------------------------
// OP 03: NEON MOTEL CATACLYSM ("neon-motel") — Bioluminescent Sunrise Valley,
// U-Shaped Roadside Neon MOTEL Courtyard & North Retrieval Lot
// ---------------------------------------------------------------------------

const MOTEL_EXTRACTION_CENTER = { x: 0, z: 74, radius: 16 } as const;
const MOTEL_BLAST_GATE_CENTER = { x: 0, z: 12, width: 18 } as const;

const MOTEL_FORTIFICATION_SLOTS: readonly FortificationSlotDef[] = [
  {
    id: "fort-motel-sw",
    label: "Motel Entrance Auto-Turret",
    kind: "auto-turret",
    x: -11,
    z: 24,
    yaw: -0.3,
    cost: FORTIFICATION_COSTS["auto-turret"],
  },
  {
    id: "fort-motel-se",
    label: "Motel Entrance Saw Trap",
    kind: "saw-trap",
    x: 11,
    z: 24,
    yaw: 0.3,
    cost: FORTIFICATION_COSTS["saw-trap"],
  },
  {
    id: "fort-lot-sw",
    label: "Retrieval West Shock Coil",
    kind: "shock-coil",
    x: -11,
    z: 65,
    yaw: -0.45,
    cost: FORTIFICATION_COSTS["shock-coil"],
  },
  {
    id: "fort-lot-se",
    label: "Retrieval East Floodlight",
    kind: "floodlight-generator",
    x: 11,
    z: 65,
    yaw: 0.45,
    cost: FORTIFICATION_COSTS["floodlight-generator"],
  },
  {
    id: "fort-lot-center",
    label: "Retrieval Barbed Wire",
    kind: "barbed-wire",
    x: 0,
    z: 62.5,
    yaw: 0,
    cost: FORTIFICATION_COSTS["barbed-wire"],
  },
  {
    id: "fort-lot-north",
    label: "North Overwatch Mortar",
    kind: "mortar",
    x: -10,
    z: 79,
    yaw: 0.65,
    cost: FORTIFICATION_COSTS.mortar,
  },
];

const MOTEL_WRECKED_CARS: readonly WreckPlacementDef[] = [
  {
    id: "motel-wreck-1",
    x: 14.0,
    z: -36.5,
    yaw: -0.7,
    scale: 1.0,
    halfWidth: 1.15,
    halfLength: 2.45,
  },
  {
    id: "motel-wreck-2",
    x: -14.5,
    z: -24.0,
    yaw: 0.55,
    scale: 1.0,
    halfWidth: 1.15,
    halfLength: 2.45,
  },
  {
    id: "motel-wreck-3",
    x: 15.0,
    z: -2.0,
    yaw: 2.2,
    scale: 1.0,
    halfWidth: 1.15,
    halfLength: 2.45,
  },
  {
    id: "motel-wreck-4",
    x: -11.5,
    z: 45.0,
    yaw: 0.15,
    scale: 1.0,
    halfWidth: 1.15,
    halfLength: 2.45,
  },
  {
    id: "motel-wreck-5",
    x: 31.0,
    z: 36.0,
    yaw: -1.35,
    scale: 1.0,
    halfWidth: 1.15,
    halfLength: 2.45,
  },
  {
    id: "motel-wreck-6",
    x: -31.0,
    z: 36.0,
    yaw: 1.35,
    scale: 1.0,
    halfWidth: 1.15,
    halfLength: 2.45,
  },
];

const MOTEL_SANDBAG_BUNKERS: readonly SandbagPlacementDef[] = [
  ...SHARED_HUB_SANDBAGS,
  {
    id: "sandbag-motel-court-w",
    x: -7.5,
    z: 28.5,
    yaw: 0.35,
    scale: 1.0,
    halfWidth: 1.95,
    halfDepth: 0.6,
  },
  {
    id: "sandbag-motel-court-e",
    x: 7.5,
    z: 28.5,
    yaw: -0.35,
    scale: 1.0,
    halfWidth: 1.95,
    halfDepth: 0.6,
  },
  {
    id: "sandbag-lot-sw",
    x: -7.0,
    z: 69.0,
    yaw: 0.55,
    scale: 1.0,
    halfWidth: 1.95,
    halfDepth: 0.6,
  },
  {
    id: "sandbag-lot-se",
    x: 7.0,
    z: 69.0,
    yaw: -0.55,
    scale: 1.0,
    halfWidth: 1.95,
    halfDepth: 0.6,
  },
];

const MOTEL_MUD_ZONES: readonly MudZoneDef[] = [
  { id: "motel-ditch-w", x: -20, z: -16, radiusX: 16, radiusZ: 13, drag: 0.74 },
  { id: "motel-ditch-e", x: 20, z: -12, radiusX: 16, radiusZ: 13, drag: 0.74 },
  {
    id: "motel-parking-basin",
    x: 0,
    z: 44,
    radiusX: 11,
    radiusZ: 6,
    drag: 0.7,
    floodsRoad: true,
  },
];

const MOTEL_WINCH_ANCHORS: readonly WinchAnchorDef[] = [
  { id: "pylon-motel-sw", x: -34, y: 1.8, z: -26 },
  { id: "pylon-motel-nw", x: -34, y: 1.8, z: -4 },
  { id: "pylon-motel-cs", x: 7.6, y: 1.8, z: -28 },
  { id: "pylon-motel-cn", x: 7.6, y: 1.8, z: -2 },
  { id: "pylon-motel-se", x: 34, y: 1.8, z: -22 },
  { id: "pylon-motel-ne", x: 34, y: 1.8, z: 2 },
  { id: "pylon-court-w", x: -13, y: 1.8, z: 36 },
  { id: "pylon-court-e", x: 13, y: 1.8, z: 36 },
  { id: "pylon-lot-w", x: -22, y: 1.8, z: 64 },
  { id: "pylon-lot-e", x: 22, y: 1.8, z: 64 },
  { id: "blast-gate-anchor", x: 0, y: 1.6, z: 12, isBlastGate: true },
];

const MOTEL_COLLIDERS: readonly BoxColliderDef[] = [
  // Highway perimeter wall + central Blast Gate (pre-opened in OP 03 blitz)
  {
    id: "motel-perimeter-west",
    minX: -92,
    maxX: -9,
    minZ: 10.6,
    maxZ: 13.4,
    height: 4.2,
    kind: "wall",
  },
  {
    id: "motel-perimeter-east",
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
  ...SHARED_HUB_COLLIDERS,
  // U-shaped roadside Neon MOTEL wings with central 16m drive-through portico
  {
    id: "motel-wing-w",
    minX: -24,
    maxX: -17,
    minZ: 20,
    maxZ: 52,
    height: 6.2,
    kind: "building",
  },
  {
    id: "motel-wing-e",
    minX: 17,
    maxX: 24,
    minZ: 20,
    maxZ: 52,
    height: 6.2,
    kind: "building",
  },
  {
    id: "motel-lobby-nw",
    minX: -24,
    maxX: -8,
    minZ: 52,
    maxZ: 58,
    height: 6.8,
    kind: "building",
  },
  {
    id: "motel-lobby-ne",
    minX: 8,
    maxX: 24,
    minZ: 52,
    maxZ: 58,
    height: 6.8,
    kind: "building",
  },
  // Iconic glowing roadside MOTEL neon sign pylon
  {
    id: "motel-sign-pylon",
    minX: -15.0,
    maxX: -12.2,
    minZ: 15.2,
    maxZ: 17.6,
    height: 9.0,
    kind: "structure",
  },
  // North Retrieval Lot low cover barriers
  {
    id: "motel-extract-barrier-w",
    minX: -18,
    maxX: -12,
    minZ: 72,
    maxZ: 73.5,
    height: 1.3,
    walkable: true,
    kind: "barrier",
  },
  {
    id: "motel-extract-barrier-e",
    minX: 12,
    maxX: 18,
    minZ: 72,
    maxZ: 73.5,
    height: 1.3,
    walkable: true,
    kind: "barrier",
  },
];

const MOTEL_NEST_SPAWNS = [
  { id: "motel-nest-1", label: "Drainage Ditch Nest", x: -20, z: -16 },
  { id: "motel-nest-2", label: "Motel Pool Nest", x: 10, z: 40 },
  { id: "motel-nest-3", label: "Retrieval Source Node", x: 0, z: 60 },
] as const;

const MOTEL_BARREL_SPAWNS: readonly {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly hubRespawnSec?: number;
}[] = [
  { id: "barrel-hub-range", x: -8.0, z: -57.5, hubRespawnSec: HUB_BARREL_RESPAWN_SEC },
  { id: "motel-barrel-1", x: -5.5, z: -44 },
  { id: "motel-barrel-2", x: 9.0, z: -42 },
  { id: "motel-barrel-3", x: -16.0, z: -18 },
  { id: "motel-barrel-4", x: 15.0, z: -14 },
  { id: "motel-barrel-5", x: -5.0, z: 8.5 },
  { id: "motel-barrel-6", x: 5.0, z: 8.5 },
  { id: "motel-barrel-7", x: -9.5, z: 32.0 },
  { id: "motel-barrel-8", x: 9.5, z: 32.0 },
  { id: "motel-barrel-9", x: -5.5, z: 66.0 },
  { id: "motel-barrel-10", x: 8.5, z: 66.0 },
];

const MOTEL_CRATE_SPAWNS = [
  { id: "motel-crate-1", x: -7, z: -62 },
  { id: "motel-crate-2", x: 26, z: -20 },
  { id: "motel-crate-3", x: -13, z: 49 },
  { id: "motel-crate-4", x: 22, z: 70 },
] as const;

const MOTEL_FUEL_CAN_SPAWNS = [
  { id: "fuel-motel-ramp", x: 4.5, z: -38.0 },
  { id: "fuel-motel-court", x: -11.5, z: 30.0 },
  { id: "fuel-motel-lot", x: 13.5, z: 68.0 },
] as const;

const MOTEL_PROPS: readonly PropPlacementDef[] = [
  ...SHARED_HUB_PROPS,
  { id: "motel-floodlight-gate", x: 12, z: 8, yaw: -0.5, scale: 1, kind: "floodlight" },
  { id: "motel-floodlight-court", x: 14, z: 22, yaw: -2.1, scale: 1, kind: "floodlight" },
  { id: "motel-floodlight-lot-w", x: -16, z: 76, yaw: 2.3, scale: 1, kind: "floodlight" },
  { id: "motel-floodlight-lot-e", x: 16, z: 76, yaw: -2.3, scale: 1, kind: "floodlight" },
  { id: "motel-arch-w", x: -24, z: 68, yaw: 0.9, scale: 1.2, kind: "tendril-arch" },
  { id: "motel-arch-e", x: 24, z: 68, yaw: -0.9, scale: 1.2, kind: "tendril-arch" },
  { id: "motel-arch-n", x: 0, z: 85, yaw: 0, scale: 1.35, kind: "tendril-arch" },
  { id: "motel-pine-1", x: -42, z: -74, yaw: 0.4, scale: 1.05, kind: "dead-pine" },
  { id: "motel-pine-2", x: 34, z: -68, yaw: 1.6, scale: 1.08, kind: "dead-pine" },
  { id: "motel-pine-3", x: -48, z: -36, yaw: 2.2, scale: 1.12, kind: "dead-pine" },
  { id: "motel-pine-4", x: 48, z: -34, yaw: 0.8, scale: 1.06, kind: "dead-pine" },
  { id: "motel-pine-5", x: -48, z: -4, yaw: 1.4, scale: 1.02, kind: "dead-pine" },
  { id: "motel-pine-6", x: 48, z: -2, yaw: 2.7, scale: 1.1, kind: "dead-pine" },
  { id: "motel-pine-7", x: -46, z: 32, yaw: 0.5, scale: 1.16, kind: "dead-pine" },
  { id: "motel-pine-8", x: 46, z: 32, yaw: 1.9, scale: 1.14, kind: "dead-pine" },
  { id: "motel-pine-9", x: -44, z: 64, yaw: 2.5, scale: 1.12, kind: "dead-pine" },
  { id: "motel-pine-10", x: 44, z: 64, yaw: 0.9, scale: 1.1, kind: "dead-pine" },
];

const MOTEL_TENDRIL_FOOTINGS: readonly CircleColliderDef[] =
  extractTendrilArchFootings(MOTEL_PROPS);

const MOTEL_BOULDERS: readonly BoulderPlacementDef[] = generateDeterministicBoulders({
  seed: 62941,
  extractionCenter: MOTEL_EXTRACTION_CENTER,
  blastGateCenter: MOTEL_BLAST_GATE_CENTER,
  mudZones: MOTEL_MUD_ZONES,
  colliders: MOTEL_COLLIDERS,
  nestSpawns: MOTEL_NEST_SPAWNS,
  barrelSpawns: MOTEL_BARREL_SPAWNS,
  crateSpawns: MOTEL_CRATE_SPAWNS,
  winchAnchors: MOTEL_WINCH_ANCHORS,
  props: MOTEL_PROPS,
  tendrilArchFootings: MOTEL_TENDRIL_FOOTINGS,
  wreckedCars: MOTEL_WRECKED_CARS,
  sandbagBunkers: MOTEL_SANDBAG_BUNKERS,
  fortificationSlots: MOTEL_FORTIFICATION_SLOTS,
  fuelCanSpawns: MOTEL_FUEL_CAN_SPAWNS,
  sludgeSeedPos: { x: 11.5, z: 46.0 },
});

// ---------------------------------------------------------------------------
// Active Biome State & Per-Biome WorldLayout Registry
// ---------------------------------------------------------------------------

let activeBiomeId: BiomeId = "sludge-valley";

export function setActiveBiome(biomeId: BiomeId): void {
  activeBiomeId = biomeId;
}

export function getActiveBiome(): BiomeId {
  return activeBiomeId;
}

const TOXIC_WORLD_LAYOUT: WorldLayout = {
  biomeId: "sludge-valley",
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
  fuelCanSpawns: VALLEY_FUEL_CAN_SPAWNS,
  props: PROPS,
  boulders: BOULDERS,
  tendrilArchFootings: TENDRIL_ARCH_FOOTINGS,
  sludgeSeedSpawn: {
    x: -12.5,
    y: sampleTerrainHeightAnalytical(-12.5, -2.0, "sludge-valley"),
    z: -2.0,
  },
};

const CHURCH_WORLD_LAYOUT: WorldLayout = {
  biomeId: "church-damned",
  arenaHalfExtent: ARENA_HALF_EXTENT,
  playerSpawn: PLAYER_SPAWN,
  maverickSpawn: MAVERICK_SPAWN,
  hubSpawn: HUB_SPAWN,
  hubBarrierZ: HUB_BARRIER_Z,
  hubRangeTargets: HUB_RANGE_TARGETS,
  hubStations: HUB_STATIONS,
  fortificationSlots: CHURCH_FORTIFICATION_SLOTS,
  wreckedCars: CHURCH_WRECKED_CARS,
  sandbagBunkers: CHURCH_SANDBAG_BUNKERS,
  extractionCenter: CHURCH_EXTRACTION_CENTER,
  blastGateCenter: CHURCH_BLAST_GATE_CENTER,
  mudZones: CHURCH_MUD_ZONES,
  winchAnchors: CHURCH_WINCH_ANCHORS,
  colliders: CHURCH_COLLIDERS,
  nestSpawns: CHURCH_NEST_SPAWNS,
  barrelSpawns: CHURCH_BARREL_SPAWNS,
  crateSpawns: CHURCH_CRATE_SPAWNS,
  fuelCanSpawns: CHURCH_FUEL_CAN_SPAWNS,
  props: CHURCH_PROPS,
  boulders: CHURCH_BOULDERS,
  tendrilArchFootings: CHURCH_TENDRIL_FOOTINGS,
  sludgeSeedSpawn: {
    x: 13.5,
    y: sampleTerrainHeightAnalytical(13.5, 31.5, "church-damned"),
    z: 31.5,
  },
};

const MOTEL_WORLD_LAYOUT: WorldLayout = {
  biomeId: "neon-motel",
  arenaHalfExtent: ARENA_HALF_EXTENT,
  playerSpawn: PLAYER_SPAWN,
  maverickSpawn: MAVERICK_SPAWN,
  hubSpawn: HUB_SPAWN,
  hubBarrierZ: HUB_BARRIER_Z,
  hubRangeTargets: HUB_RANGE_TARGETS,
  hubStations: HUB_STATIONS,
  fortificationSlots: MOTEL_FORTIFICATION_SLOTS,
  wreckedCars: MOTEL_WRECKED_CARS,
  sandbagBunkers: MOTEL_SANDBAG_BUNKERS,
  extractionCenter: MOTEL_EXTRACTION_CENTER,
  blastGateCenter: MOTEL_BLAST_GATE_CENTER,
  mudZones: MOTEL_MUD_ZONES,
  winchAnchors: MOTEL_WINCH_ANCHORS,
  colliders: MOTEL_COLLIDERS,
  nestSpawns: MOTEL_NEST_SPAWNS,
  barrelSpawns: MOTEL_BARREL_SPAWNS,
  crateSpawns: MOTEL_CRATE_SPAWNS,
  fuelCanSpawns: MOTEL_FUEL_CAN_SPAWNS,
  props: MOTEL_PROPS,
  boulders: MOTEL_BOULDERS,
  tendrilArchFootings: MOTEL_TENDRIL_FOOTINGS,
  sludgeSeedSpawn: {
    x: 11.5,
    y: sampleTerrainHeightAnalytical(11.5, 46.0, "neon-motel"),
    z: 46.0,
  },
};

const WORLD_LAYOUT_BY_BIOME: Readonly<Record<BiomeId, WorldLayout>> = {
  "sludge-valley": TOXIC_WORLD_LAYOUT,
  "church-damned": CHURCH_WORLD_LAYOUT,
  "neon-motel": MOTEL_WORLD_LAYOUT,
};

export function createToxicWorldLayout(): WorldLayout {
  return TOXIC_WORLD_LAYOUT;
}

export function createWorldLayoutForOperation(operationId: OperationId): WorldLayout {
  const biomeId = OPERATION_SPECS[operationId].biomeId;
  return WORLD_LAYOUT_BY_BIOME[biomeId];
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

function applySharedHubTerrace(x: number, z: number, h: number): number {
  // Zone 1 Elevated Outpost Hub Terrace (+2.40m for z in [-86, -47], x in [-26, 22])
  // and smooth C¹ Outpost Access Ramp descending over z in [-47, -32]
  const rampZ = 1 - smoothstep(-47, -32, z);
  const terraceX = smoothstep(-38, -26, x) * (1 - smoothstep(22, 34, x));
  const terraceMask = rampZ * terraceX;
  let result = lerp(h, HUB_TERRACE_Y, terraceMask);

  // Gentle back-ridge rise behind the south Outpost terrace edge (z < -86)
  if (z < -86) {
    result += smoothstep(-86, -92, z) * 1.1;
  }
  return result;
}

function sampleSludgeValleyAnalytical(x: number, z: number): number {
  // Rolling Pacific Northwest valley rim flanks (|x| > 26 or far north/south perimeter)
  const westFlank = smoothstep(26, 60, -x);
  const eastFlank = smoothstep(26, 60, x);
  const northRim = smoothstep(85, 92, z);
  const southRim = smoothstep(86, 92, -z);
  const rimFactor = 1 - (1 - westFlank) * (1 - eastFlank) * (1 - northRim) * (1 - southRim);

  const rimNoise = 0.5 + 0.5 * Math.sin(x * 0.085 + 0.7) * Math.cos(z * 0.075 - 0.4);
  const outerLift = smoothstep(54, 88, Math.sqrt(x * x + z * z));
  const flankHill = rimFactor * (1.75 + 0.9 * rimNoise + 0.85 * outerLift);

  // Subtle natural valley floor undulation (suppressed along the central causeway & flat pads)
  const roadMask = 1 - smoothstep(4.5, 9.5, Math.abs(x));
  const undulation =
    0.14 * Math.sin(x * 0.11 + 0.5) * Math.cos(z * 0.095 - 0.3) + 0.07 * Math.sin((x + z) * 0.07);
  let h = -0.1 + undulation * (1 - 0.75 * roadMask) + flankHill;

  // Zone 2 Black Sludge Marsh depressed bowls (-0.85m) with crowned central road causeway
  const mwx = (x + 12) / 24;
  const mwz = (z + 20) / 16;
  const marshWest = 1 - smoothstep(0.28, 1.0, Math.sqrt(mwx * mwx + mwz * mwz));
  const mex = (x - 18) / 22;
  const mez = (z + 14) / 15;
  const marshEast = 1 - smoothstep(0.28, 1.0, Math.sqrt(mex * mex + mez * mez));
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

  const dpx = x / 18;
  const dpz = (z - 30) / 10;
  const drillPitMask = 1 - smoothstep(0.25, 1.0, Math.sqrt(dpx * dpx + dpz * dpz));
  h = lerp(h, -0.45, drillPitMask);

  // Zone 4 Sludge Crater bowl (-1.10m)
  const crx = x / 16;
  const crz = (z - 56) / 8.5;
  const craterMask = 1 - smoothstep(0.25, 1.0, Math.sqrt(crx * crx + crz * crz));
  h = lerp(h, -1.1, craterMask);

  // Zone 3 Perimeter Wall & Blast Gate flat sill (+0.55m for z in [9, 15])
  const gateSillZ = smoothstep(4.0, 9.0, z) * (1 - smoothstep(15.0, 20.0, z));
  const gateSillX = 1 - smoothstep(20.0, 32.0, Math.abs(x));
  h = lerp(h, 0.55, gateSillZ * gateSillX);

  // Zone 4 Extraction Helipad elevated flat concrete deck (+0.85m within radius 12.5m)
  const hdx = x - EXTRACTION_CENTER.x;
  const hdz = z - EXTRACTION_CENTER.z;
  const helipadDist = Math.sqrt(hdx * hdx + hdz * hdz);
  const helipadMask = 1 - smoothstep(12.5, 17.5, helipadDist);
  h = lerp(h, 0.85, helipadMask);

  return applySharedHubTerrace(x, z, h);
}

function sampleChurchDamnedAnalytical(x: number, z: number): number {
  // Alpine mountain valley flanks rising gently toward Containment Dam A-11
  const westWall = smoothstep(28, 66, -x);
  const eastWall = smoothstep(28, 66, x);
  const damRise = smoothstep(74, 88, z);
  const southRim = smoothstep(86, 92, -z);
  const rimFactor = 1 - (1 - westWall) * (1 - eastWall) * (1 - southRim);

  const alpineNoise = 0.5 + 0.5 * Math.cos(x * 0.075 - 0.5) * Math.sin(z * 0.08 + 0.3);
  const outerLift = smoothstep(56, 88, Math.sqrt(x * x + z * z));
  const flankMountain = rimFactor * (2.05 + 0.85 * alpineNoise + 0.75 * outerLift);

  // Curved asphalt PNW mountain highway
  const roadCenter = churchHighwayCenterX(z);
  const roadMask = 1 - smoothstep(4.8, 10.0, Math.abs(x - roadCenter));
  const undulation =
    0.16 * Math.cos(x * 0.095 - 0.3) * Math.sin(z * 0.085 + 0.6) + 0.06 * Math.sin((x - z) * 0.06);
  let h = 0.15 + undulation * (1 - 0.8 * roadMask) + flankMountain;

  // Depressed highway mud bowls & creek basin
  const mwx = (x + 18) / 16;
  const mwz = (z + 16) / 12;
  const mudW = 1 - smoothstep(0.25, 1.0, Math.sqrt(mwx * mwx + mwz * mwz));
  const mex = (x - 22) / 16;
  const mez = (z + 4) / 12;
  const mudE = 1 - smoothstep(0.25, 1.0, Math.sqrt(mex * mex + mez * mez));
  const ckx = (x + 14) / 15;
  const ckz = (z - 26) / 9.5;
  const creek = 1 - smoothstep(0.25, 1.0, Math.sqrt(ckx * ckx + ckz * ckz));
  const mudMask = (1 - (1 - mudW) * (1 - mudE) * (1 - creek)) * (1 - roadMask);
  h = lerp(h, -0.68, mudMask);

  // Crowned asphalt highway corridor (z in [-33, 13])
  const highwayZ = smoothstep(-35, -29, z) * (1 - smoothstep(9, 15, z));
  h = lerp(h, 0.35, roadMask * highwayZ * 0.9);

  // Highway Barricade Gate flat sill (+0.65m around z in [13, 19])
  const gateSillZ = smoothstep(7.0, 13.0, z) * (1 - smoothstep(19.0, 25.0, z));
  const gateSillX = 1 - smoothstep(18.0, 30.0, Math.abs(x));
  h = lerp(h, 0.65, gateSillZ * gateSillX);

  // Elevated flat St. Godard's Church Sanctuary Terrace (+1.15m over x in [-24, 24], z in [35, 72])
  const churchTerraceMask = smoothRectMask(x, z, -24, 24, 35, 72, 9.0);
  h = lerp(h, 1.15, churchTerraceMask);

  // Containment Dam A-11 north embankment rise (+2.35m for z > 78)
  h = lerp(h, 2.35, damRise);

  return applySharedHubTerrace(x, z, h);
}

function sampleNeonMotelAnalytical(x: number, z: number): number {
  // Broad sunrise valley basin with rolling western/eastern ridges
  const westRidge = smoothstep(30, 66, -x);
  const eastRidge = smoothstep(30, 66, x);
  const northRim = smoothstep(85, 92, z);
  const southRim = smoothstep(86, 92, -z);
  const rimFactor = 1 - (1 - westRidge) * (1 - eastRidge) * (1 - northRim) * (1 - southRim);

  const ridgeNoise = 0.5 + 0.5 * Math.sin(x * 0.08 - 0.2) * Math.sin(z * 0.07 + 0.5);
  const outerLift = smoothstep(55, 88, Math.sqrt(x * x + z * z));
  const flankRidge = rimFactor * (1.85 + 0.8 * ridgeNoise + 0.7 * outerLift);

  const roadMask = 1 - smoothstep(4.8, 9.8, Math.abs(x));
  const undulation =
    0.13 * Math.sin(x * 0.1 - 0.4) * Math.cos(z * 0.09 + 0.2) + 0.06 * Math.cos((x + z) * 0.065);
  let h = 0.05 + undulation * (1 - 0.8 * roadMask) + flankRidge;

  // Roadside drainage ditch mud zones (-0.70m)
  const dwx = (x + 20) / 16;
  const dwz = (z + 16) / 13;
  const ditchW = 1 - smoothstep(0.28, 1.0, Math.sqrt(dwx * dwx + dwz * dwz));
  const dex = (x - 20) / 16;
  const dez = (z + 12) / 13;
  const ditchE = 1 - smoothstep(0.28, 1.0, Math.sqrt(dex * dex + dez * dez));
  const ditchMask = (1 - (1 - ditchW) * (1 - ditchE)) * (1 - roadMask);
  h = lerp(h, -0.7, ditchMask);

  // Blast Gate road sill (+0.50m for z in [9, 15])
  const gateSillZ = smoothstep(4.0, 9.0, z) * (1 - smoothstep(15.0, 20.0, z));
  const gateSillX = 1 - smoothstep(20.0, 32.0, Math.abs(x));
  h = lerp(h, 0.5, gateSillZ * gateSillX);

  // Flat Neon Motel asphalt lot & courtyard (+0.35m over x in [-24, 24], z in [20, 58])
  const motelLotMask = smoothRectMask(x, z, -24, 24, 20, 58, 9.0);
  h = lerp(h, 0.35, motelLotMask);

  // Shallow flooded Motel parking basin (-0.38m centered at (0, 44))
  const pbx = x / 11;
  const pbz = (z - 44) / 6;
  const basinMask = 1 - smoothstep(0.15, 1.0, Math.sqrt(pbx * pbx + pbz * pbz));
  h = lerp(h, -0.38, basinMask);

  // North Retrieval Extraction Lot flat concrete pad (+0.75m within radius 13.5m of (0, 74))
  const rdx = x - MOTEL_EXTRACTION_CENTER.x;
  const rdz = z - MOTEL_EXTRACTION_CENTER.z;
  const lotDist = Math.sqrt(rdx * rdx + rdz * rdz);
  const lotMask = 1 - smoothstep(13.5, 18.5, lotDist);
  h = lerp(h, 0.75, lotMask);

  return applySharedHubTerrace(x, z, h);
}

/**
 * Analytical C¹-smooth 3D heightfield for the selected biome (defaults to active biome)
 * and the shared Outpost Hub Terrace.
 * Used directly outside the LUT bounds and to bake each biome's O(1) bilinear heightfield LUT.
 */
export function sampleTerrainHeightAnalytical(
  x: number,
  z: number,
  biomeId: BiomeId = activeBiomeId,
): number {
  if (!Number.isFinite(x) || !Number.isFinite(z)) {
    return 0;
  }
  if (biomeId === "church-damned") {
    return sampleChurchDamnedAnalytical(x, z);
  }
  if (biomeId === "neon-motel") {
    return sampleNeonMotelAnalytical(x, z);
  }
  return sampleSludgeValleyAnalytical(x, z);
}

const HEIGHT_LUT_MIN = -96;
const HEIGHT_LUT_MAX = 96;
const HEIGHT_LUT_STEP = 0.5;
const HEIGHT_LUT_INV_STEP = 2;
const HEIGHT_LUT_DIM = 385;
const terrainHeightLuts = new Map<BiomeId, Float32Array>();

function getTerrainHeightLut(biomeId: BiomeId): Float32Array {
  const cached = terrainHeightLuts.get(biomeId);
  if (cached !== undefined) {
    return cached;
  }
  const lut = new Float32Array(HEIGHT_LUT_DIM * HEIGHT_LUT_DIM);
  for (let iz = 0; iz < HEIGHT_LUT_DIM; iz += 1) {
    const z = HEIGHT_LUT_MIN + iz * HEIGHT_LUT_STEP;
    const rowOffset = iz * HEIGHT_LUT_DIM;
    for (let ix = 0; ix < HEIGHT_LUT_DIM; ix += 1) {
      const x = HEIGHT_LUT_MIN + ix * HEIGHT_LUT_STEP;
      lut[rowOffset + ix] = sampleTerrainHeightAnalytical(x, z, biomeId);
    }
  }
  terrainHeightLuts.set(biomeId, lut);
  return lut;
}

function sampleTerrainHeightForBiome(x: number, z: number, biomeId: BiomeId): number {
  if (!Number.isFinite(x) || !Number.isFinite(z)) {
    return 0;
  }
  if (x < HEIGHT_LUT_MIN || x > HEIGHT_LUT_MAX || z < HEIGHT_LUT_MIN || z > HEIGHT_LUT_MAX) {
    return sampleTerrainHeightAnalytical(x, z, biomeId);
  }
  const lut = getTerrainHeightLut(biomeId);
  const gx = (x - HEIGHT_LUT_MIN) * HEIGHT_LUT_INV_STEP;
  const gz = (z - HEIGHT_LUT_MIN) * HEIGHT_LUT_INV_STEP;
  let ix = gx | 0;
  let iz = gz | 0;
  if (ix >= HEIGHT_LUT_DIM - 1) {
    ix = HEIGHT_LUT_DIM - 2;
  }
  if (iz >= HEIGHT_LUT_DIM - 1) {
    iz = HEIGHT_LUT_DIM - 2;
  }
  const fx = gx - ix;
  const fz = gz - iz;
  const row0 = iz * HEIGHT_LUT_DIM + ix;
  const row1 = row0 + HEIGHT_LUT_DIM;
  const h00 = lut[row0] ?? 0;
  const h10 = lut[row0 + 1] ?? 0;
  const h01 = lut[row1] ?? 0;
  const h11 = lut[row1 + 1] ?? 0;
  const h0 = h00 + (h10 - h00) * fx;
  const h1 = h01 + (h11 - h01) * fx;
  return h0 + (h1 - h0) * fz;
}

/**
 * O(1) bilinear-interpolated 3D heightfield for the active biome and Outpost Hub Terrace.
 * Pure, deterministic, zero-allocation: exact on all flat pads & 0.5m nodes and < 5mm error on slopes.
 */
export function sampleTerrainHeight(x: number, z: number): number {
  return sampleTerrainHeightForBiome(x, z, activeBiomeId);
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
  const invLen = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
  out.x = nx * invLen;
  out.y = ny * invLen;
  out.z = nz * invLen;
  return out;
}

const TERRAIN_RAYCAST_STEP = 2.0;
const TERRAIN_RAYCAST_REFINE_STEPS = 9;
const TERRAIN_RAYCAST_MAX_CEILING = 5.5;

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

  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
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
      for (let i = 0; i < TERRAIN_RAYCAST_REFINE_STEPS; i += 1) {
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

/** Driver eye in vehicle space, just ahead of each model's opaque windscreen. */
export const VEHICLE_CAB_EYE_OFFSETS: Readonly<
  Record<VehicleKind, { readonly x: number; readonly y: number; readonly z: number }>
> = {
  maverick: { x: -0.46, y: 1.82, z: 0.94 },
  thunder: { x: -0.46, y: 1.86, z: 1.02 },
  ambulance: { x: -0.48, y: 2.05, z: 1.66 },
};
/**
 * Gun mount per vehicle, in body space: `y`/`z` place the pitch axis, `muzzle` is the barrel length
 * ahead of it and `barrelSide` the half spacing of twin barrels. Measured from the models.
 */
export const VEHICLE_GUN_MOUNTS: Readonly<
  Record<
    VehicleKind,
    {
      readonly y: number;
      readonly z: number;
      readonly muzzle: number;
      readonly barrelSide: number;
    }
  >
> = {
  maverick: { y: 2.33, z: -0.1, muzzle: 1.47, barrelSide: 0.085 },
  thunder: { y: 2.54, z: -1.42, muzzle: 1.18, barrelSide: 0 },
  ambulance: { y: 2.725, z: -0.05, muzzle: 0.74, barrelSide: 0 },
};

/** World position of a vehicle's gun pivot. `y` is the rendered body height, as for the cab camera. */
export function computeVehicleGunPivot(
  kind: VehicleKind,
  x: number,
  y: number,
  z: number,
  yaw: number,
  pitchTilt: number,
  rollTilt: number,
  out: { x: number; y: number; z: number },
): { x: number; y: number; z: number } {
  const mount = VEHICLE_GUN_MOUNTS[kind];
  const right = -mount.y * Math.sin(rollTilt);
  const up = mount.y * Math.cos(rollTilt);
  const fwd = up * Math.sin(pitchTilt) + mount.z * Math.cos(pitchTilt);
  out.x = x + right * Math.cos(yaw) + fwd * Math.sin(yaw);
  out.y = y + up * Math.cos(pitchTilt) - mount.z * Math.sin(pitchTilt);
  out.z = z - right * Math.sin(yaw) + fwd * Math.cos(yaw);
  return out;
}

/** How far the rendered body sinks per unit of `mudDepth`. */
export const VEHICLE_MUD_SINK_M = 0.14;
/** The driver can lean this far either side of the vehicle heading. */
export const CAB_MAX_LEAN_YAW_RAD = (75 * Math.PI) / 180;

/**
 * First-person cab camera pose, shared by the renderer, turret aim and pings so shots go where the
 * crosshair points. `y` is the rendered body height, so callers subtract the mud sink
 * (`mudDepth * VEHICLE_MUD_SINK_M`) from `vehicle.y` first.
 */
export function computeVehicleCabCameraPose(
  kind: VehicleKind,
  x: number,
  y: number,
  z: number,
  yaw: number,
  turretYaw: number,
  turretPitch: number,
  pitchTilt: number,
  rollTilt: number,
  out: VehicleChaseCameraPose,
): VehicleChaseCameraPose {
  const offset = VEHICLE_CAB_EYE_OFFSETS[kind];
  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);
  out.x = x + offset.x * cosY + offset.z * sinY;
  out.y = y + offset.y - offset.z * Math.sin(pitchTilt) + offset.x * Math.sin(rollTilt);
  out.z = z - offset.x * sinY + offset.z * cosY;

  let relYaw = turretYaw - yaw;
  while (relYaw > Math.PI) relYaw -= Math.PI * 2;
  while (relYaw < -Math.PI) relYaw += Math.PI * 2;
  out.yaw = yaw + Math.max(-CAB_MAX_LEAN_YAW_RAD, Math.min(CAB_MAX_LEAN_YAW_RAD, relYaw));
  out.pitch = Math.max(-0.55, Math.min(0.45, turretPitch + pitchTilt * 0.65));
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

/** 1 on the raised road crown, 0 on the verge. Crowned road stays dry where a bog crosses it. */
function sampleDryRoadMask(biomeId: BiomeId, x: number, z: number): number {
  if (biomeId === "church-damned") {
    return 1 - smoothstep(5.2, 8.5, Math.abs(x - churchHighwayCenterX(z)));
  }
  return 1 - smoothstep(4.5, 8, Math.abs(x));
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
    let drag = zone.drag * edgeFactor;
    if (drag > maxDrag && !zone.floodsRoad) {
      drag *= 1 - sampleDryRoadMask(layout.biomeId, x, z);
    }
    if (drag > maxDrag) {
      maxDrag = drag;
    }
  }
  return maxDrag;
}

const COLLISION_GRID_DIM = 16;
const COLLISION_GRID_PADDING = 0.1;

interface IndexedBoxObstacle {
  readonly kind: 0;
  readonly isBlastGate: boolean;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly topY: number;
  readonly walkable: boolean;
  readonly surface: FootstepSurface;
  stamp: number;
}

interface IndexedCircleObstacle {
  readonly kind: 1;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly topY: number;
  readonly walkable: boolean;
  readonly surface: FootstepSurface;
  stamp: number;
}

interface IndexedObbObstacle {
  readonly kind: 2;
  readonly x: number;
  readonly z: number;
  readonly halfW: number;
  readonly halfL: number;
  readonly cosY: number;
  readonly sinY: number;
  readonly boundRadius: number;
  readonly topY: number;
  readonly walkable: boolean;
  readonly surface: FootstepSurface;
  stamp: number;
}

type IndexedStaticObstacle = IndexedBoxObstacle | IndexedCircleObstacle | IndexedObbObstacle;

interface WorldCollisionIndex {
  readonly minCoord: number;
  readonly invCellSize: number;
  readonly cells: readonly (readonly IndexedStaticObstacle[])[];
  readonly obstacles: readonly IndexedStaticObstacle[];
  queryStamp: number;
}

const worldCollisionIndexCache = new WeakMap<WorldLayout, WorldCollisionIndex>();

function buildWorldCollisionIndex(layout: WorldLayout): WorldCollisionIndex {
  const biomeId = layout.biomeId;
  const halfExtent = Math.max(1, layout.arenaHalfExtent);
  const minCoord = -halfExtent;
  const invCellSize = COLLISION_GRID_DIM / (halfExtent * 2);
  const cells: IndexedStaticObstacle[][] = Array.from(
    { length: COLLISION_GRID_DIM * COLLISION_GRID_DIM },
    () => [],
  );
  const obstacles: IndexedStaticObstacle[] = [];

  const insert = (
    obs: IndexedStaticObstacle,
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
  ): void => {
    obstacles.push(obs);
    const cMinX = Math.max(
      0,
      Math.min(
        COLLISION_GRID_DIM - 1,
        Math.floor((minX - COLLISION_GRID_PADDING - minCoord) * invCellSize),
      ),
    );
    const cMaxX = Math.max(
      0,
      Math.min(
        COLLISION_GRID_DIM - 1,
        Math.floor((maxX + COLLISION_GRID_PADDING - minCoord) * invCellSize),
      ),
    );
    const cMinZ = Math.max(
      0,
      Math.min(
        COLLISION_GRID_DIM - 1,
        Math.floor((minZ - COLLISION_GRID_PADDING - minCoord) * invCellSize),
      ),
    );
    const cMaxZ = Math.max(
      0,
      Math.min(
        COLLISION_GRID_DIM - 1,
        Math.floor((maxZ + COLLISION_GRID_PADDING - minCoord) * invCellSize),
      ),
    );
    for (let cz = cMinZ; cz <= cMaxZ; cz += 1) {
      const rowOffset = cz * COLLISION_GRID_DIM;
      for (let cx = cMinX; cx <= cMaxX; cx += 1) {
        cells[rowOffset + cx]?.push(obs);
      }
    }
  };

  for (const box of layout.colliders) {
    const cx = (box.minX + box.maxX) * 0.5;
    const cz = (box.minZ + box.maxZ) * 0.5;
    const topY = box.topY ?? sampleTerrainHeightForBiome(cx, cz, biomeId) + box.height;
    insert(
      {
        kind: 0,
        isBlastGate: box.kind === "blast-gate",
        minX: box.minX,
        maxX: box.maxX,
        minZ: box.minZ,
        maxZ: box.maxZ,
        topY,
        walkable: box.walkable === true,
        surface: box.kind === "structure" ? "metal" : "concrete",
        stamp: 0,
      },
      box.minX,
      box.maxX,
      box.minZ,
      box.maxZ,
    );
  }

  for (const anchor of layout.winchAnchors) {
    if (anchor.isBlastGate) {
      continue;
    }
    const r = 0.62;
    insert(
      {
        kind: 1,
        x: anchor.x,
        z: anchor.z,
        radius: r,
        topY: sampleTerrainHeightForBiome(anchor.x, anchor.z, biomeId) + 2.6,
        walkable: false,
        surface: "concrete",
        stamp: 0,
      },
      anchor.x - r,
      anchor.x + r,
      anchor.z - r,
      anchor.z + r,
    );
  }

  for (const prop of layout.props) {
    if (prop.kind === "pier") {
      // Solid wooden dock deck + pilings: blocks walking/driving through sides from deeper water,
      // while its flat top plank deck (pierY + 0.62) is walkable from shore or by jumping up!
      const halfW = 1.72 * prop.scale;
      const halfL = 5.75 * prop.scale;
      const cosY = Math.cos(prop.yaw);
      const sinY = Math.sin(prop.yaw);
      const boundRadius = Math.sqrt(halfW * halfW + halfL * halfL);
      const ex = Math.abs(cosY) * halfW + Math.abs(sinY) * halfL;
      const ez = Math.abs(sinY) * halfW + Math.abs(cosY) * halfL;
      const pierY = Math.max(
        sampleTerrainHeightForBiome(prop.x, prop.z, biomeId),
        MARSH_WATER_LEVEL_Y + 0.04,
      );
      insert(
        {
          kind: 2,
          x: prop.x,
          z: prop.z,
          halfW,
          halfL,
          cosY,
          sinY,
          boundRadius,
          topY: pierY + 0.62,
          walkable: true,
          surface: "wood",
          stamp: 0,
        },
        prop.x - ex,
        prop.x + ex,
        prop.z - ez,
        prop.z + ez,
      );
      continue;
    }

    if (prop.kind !== "floodlight") {
      continue;
    }
    const r = 0.42 * prop.scale;
    insert(
      {
        kind: 1,
        x: prop.x,
        z: prop.z,
        radius: r,
        topY: sampleTerrainHeightForBiome(prop.x, prop.z, biomeId) + 6 * prop.scale,
        walkable: false,
        surface: "concrete",
        stamp: 0,
      },
      prop.x - r,
      prop.x + r,
      prop.z - r,
      prop.z + r,
    );
  }

  const reach = layout.arenaHalfExtent + 1;
  for (const pine of getWorldPines(layout)) {
    const r = pine.trunkRadius;
    if (Math.max(Math.abs(pine.x), Math.abs(pine.z)) - r > reach) {
      continue;
    }
    insert(
      {
        kind: 1,
        x: pine.x,
        z: pine.z,
        radius: r,
        topY: sampleTerrainHeightForBiome(pine.x, pine.z, biomeId) + 8 * pine.height,
        walkable: false,
        surface: "wood",
        stamp: 0,
      },
      pine.x - r,
      pine.x + r,
      pine.z - r,
      pine.z + r,
    );
  }

  for (const rock of getWorldRocks(layout)) {
    const topY = sampleTerrainHeightForBiome(rock.x, rock.z, biomeId) + rock.solidHeight;
    const cosY = Math.cos(rock.yaw);
    const sinY = Math.sin(rock.yaw);
    const round = rock.shape === "cliff";
    const ex = round ? rock.solidX : Math.abs(cosY) * rock.solidX + Math.abs(sinY) * rock.solidZ;
    const ez = round ? rock.solidZ : Math.abs(sinY) * rock.solidX + Math.abs(cosY) * rock.solidZ;
    const shared = {
      x: rock.x,
      z: rock.z,
      topY,
      walkable: false,
      surface: "concrete",
      stamp: 0,
    } as const;
    insert(
      round
        ? { ...shared, kind: 1, radius: rock.solidX }
        : {
            ...shared,
            kind: 2,
            halfW: rock.solidX,
            halfL: rock.solidZ,
            cosY,
            sinY,
            boundRadius: Math.hypot(rock.solidX, rock.solidZ),
          },
      rock.x - ex,
      rock.x + ex,
      rock.z - ez,
      rock.z + ez,
    );
  }

  for (const footing of layout.tendrilArchFootings) {
    const r = footing.radius;
    insert(
      {
        kind: 1,
        x: footing.x,
        z: footing.z,
        radius: r,
        topY: sampleTerrainHeightForBiome(footing.x, footing.z, biomeId) + 5.0,
        walkable: false,
        surface: "concrete",
        stamp: 0,
      },
      footing.x - r,
      footing.x + r,
      footing.z - r,
      footing.z + r,
    );
  }

  for (const boulder of layout.boulders) {
    const r = boulder.colliderRadius;
    const by = sampleTerrainHeightForBiome(boulder.x, boulder.z, biomeId);
    const topY = by + boulder.scaleY * (boulder.variant === 0 ? 0.9 : 0.85);
    insert(
      {
        kind: 1,
        x: boulder.x,
        z: boulder.z,
        radius: r,
        topY,
        walkable: true,
        surface: "concrete",
        stamp: 0,
      },
      boulder.x - r,
      boulder.x + r,
      boulder.z - r,
      boulder.z + r,
    );
  }

  for (const wreck of layout.wreckedCars) {
    const halfW = wreck.halfWidth * wreck.scale;
    const halfL = wreck.halfLength * wreck.scale;
    const cosY = Math.cos(wreck.yaw);
    const sinY = Math.sin(wreck.yaw);
    const boundRadius = Math.sqrt(halfW * halfW + halfL * halfL);
    const ex = Math.abs(cosY) * halfW + Math.abs(sinY) * halfL;
    const ez = Math.abs(sinY) * halfW + Math.abs(cosY) * halfL;
    const wy = sampleTerrainHeightForBiome(wreck.x, wreck.z, biomeId);
    insert(
      {
        kind: 2,
        x: wreck.x,
        z: wreck.z,
        halfW,
        halfL,
        cosY,
        sinY,
        boundRadius,
        topY: wy + 1.25 * wreck.scale,
        walkable: true,
        surface: "metal",
        stamp: 0,
      },
      wreck.x - ex,
      wreck.x + ex,
      wreck.z - ez,
      wreck.z + ez,
    );
  }

  for (const bunker of layout.sandbagBunkers) {
    const halfW = bunker.halfWidth * bunker.scale;
    const halfL = bunker.halfDepth * bunker.scale;
    const cosY = Math.cos(bunker.yaw);
    const sinY = Math.sin(bunker.yaw);
    const boundRadius = Math.sqrt(halfW * halfW + halfL * halfL);
    const ex = Math.abs(cosY) * halfW + Math.abs(sinY) * halfL;
    const ez = Math.abs(sinY) * halfW + Math.abs(cosY) * halfL;
    const by = sampleTerrainHeightForBiome(bunker.x, bunker.z, biomeId);
    insert(
      {
        kind: 2,
        x: bunker.x,
        z: bunker.z,
        halfW,
        halfL,
        cosY,
        sinY,
        boundRadius,
        topY: by + 1.12 * bunker.scale,
        walkable: true,
        surface: "dirt",
        stamp: 0,
      },
      bunker.x - ex,
      bunker.x + ex,
      bunker.z - ez,
      bunker.z + ez,
    );
  }

  return {
    minCoord,
    invCellSize,
    cells,
    obstacles,
    queryStamp: 0,
  };
}

/** Material of the collider that supplied the last `sampleSupportHeight` result, or null on terrain. */
let lastSupportSurface: FootstepSurface | null = null;

function getWorldCollisionIndex(layout: WorldLayout): WorldCollisionIndex {
  let index = worldCollisionIndexCache.get(layout);
  if (!index) {
    index = buildWorldCollisionIndex(layout);
    worldCollisionIndexCache.set(layout, index);
  }
  return index;
}

/**
 * Zero-allocation 3D walkable support surface height at `(x, z)` for an entity of `radius`
 * at current vertical elevation `currentY`.
 * Returns `Math.max(sampleTerrainHeightForBiome(x, z, layout.biomeId), highestWalkableColliderTopY)` among overlapping
 * walkable colliders (boulders, piers/docks, low tables/benches, sandbags, wrecked cars, barriers)
 * whose `topY <= currentY + stepUpHeight`.
 */
export function sampleSupportHeight(
  layout: WorldLayout,
  blastGateOpen: boolean,
  x: number,
  z: number,
  currentY: number,
  radius = 0.55,
  stepUpHeight = WALKABLE_STEP_UP_HEIGHT,
): number {
  let supportY = sampleTerrainHeightForBiome(x, z, layout.biomeId);
  lastSupportSurface = null;
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(currentY)) {
    return supportY;
  }

  const safeRadius = Math.max(0.05, Number.isFinite(radius) ? radius : 0.55);
  const supportRadius = safeRadius * 0.75;
  const supportRadiusSq = supportRadius * supportRadius;
  const safeStepUp = Number.isFinite(stepUpHeight)
    ? Math.max(0, stepUpHeight)
    : WALKABLE_STEP_UP_HEIGHT;
  const maxReachableY = currentY + safeStepUp;

  const index = getWorldCollisionIndex(layout);
  index.queryStamp += 1;
  if (index.queryStamp >= 0x7fffffff) {
    for (let k = 0; k < index.obstacles.length; k += 1) {
      const obs = index.obstacles[k];
      if (obs) obs.stamp = 0;
    }
    index.queryStamp = 1;
  }
  const stamp = index.queryStamp;

  const minCoord = index.minCoord;
  const invCellSize = index.invCellSize;
  const cells = index.cells;
  const queryMargin = supportRadius + COLLISION_GRID_PADDING;

  const cMinX = Math.max(
    0,
    Math.min(COLLISION_GRID_DIM - 1, Math.floor((x - queryMargin - minCoord) * invCellSize)),
  );
  const cMaxX = Math.max(
    0,
    Math.min(COLLISION_GRID_DIM - 1, Math.floor((x + queryMargin - minCoord) * invCellSize)),
  );
  const cMinZ = Math.max(
    0,
    Math.min(COLLISION_GRID_DIM - 1, Math.floor((z - queryMargin - minCoord) * invCellSize)),
  );
  const cMaxZ = Math.max(
    0,
    Math.min(COLLISION_GRID_DIM - 1, Math.floor((z + queryMargin - minCoord) * invCellSize)),
  );

  for (let cellZ = cMinZ; cellZ <= cMaxZ; cellZ += 1) {
    const rowOffset = cellZ * COLLISION_GRID_DIM;
    for (let cellX = cMinX; cellX <= cMaxX; cellX += 1) {
      const bucket = cells[rowOffset + cellX];
      if (!bucket || bucket.length === 0) {
        continue;
      }
      for (let i = 0; i < bucket.length; i += 1) {
        const obs = bucket[i];
        if (!obs || obs.stamp === stamp) {
          continue;
        }
        obs.stamp = stamp;

        if (!obs.walkable || obs.topY <= supportY || obs.topY > maxReachableY) {
          continue;
        }

        if (obs.kind === 0) {
          if (blastGateOpen && obs.isBlastGate) {
            continue;
          }
          const closestX = Math.max(obs.minX, Math.min(x, obs.maxX));
          const closestZ = Math.max(obs.minZ, Math.min(z, obs.maxZ));
          const dx = x - closestX;
          const dz = z - closestZ;
          if (dx * dx + dz * dz <= supportRadiusSq) {
            supportY = obs.topY;
            lastSupportSurface = obs.surface;
          }
        } else if (obs.kind === 1) {
          const dx = x - obs.x;
          const dz = z - obs.z;
          const hitR = obs.radius + supportRadius;
          if (dx * dx + dz * dz <= hitR * hitR) {
            supportY = obs.topY;
            lastSupportSurface = obs.surface;
          }
        } else {
          const relX = x - obs.x;
          const relZ = z - obs.z;
          const maxR = obs.boundRadius + supportRadius;
          if (relX * relX + relZ * relZ > maxR * maxR) {
            continue;
          }
          const localX = relX * obs.cosY - relZ * obs.sinY;
          const localZ = relX * obs.sinY + relZ * obs.cosY;
          const clampedX = Math.max(-obs.halfW, Math.min(obs.halfW, localX));
          const clampedZ = Math.max(-obs.halfL, Math.min(obs.halfL, localZ));
          const dx = localX - clampedX;
          const dz = localZ - clampedZ;
          if (dx * dx + dz * dz <= supportRadiusSq) {
            supportY = obs.topY;
            lastSupportSurface = obs.surface;
          }
        }
      }
    }
  }

  return supportY;
}

const FOOTSTEP_MUD_FACTOR = 0.15;
const FOOTSTEP_GRASS_MIN_Y = 0.9;

/**
 * Material underfoot, following the ground the renderer builds: outpost pad, helipad decks, road
 * strips, church highway and forecourt are paved; bogs are mud; the valley flanks are grass. Standing
 * on a dock, wreck, boulder or sandbag uses that prop's material. Call per step, not per frame.
 */
export function sampleFootstepSurface(
  layout: WorldLayout,
  x: number,
  z: number,
  footY: number,
): FootstepSurface {
  const terrainY = sampleTerrainHeightForBiome(x, z, layout.biomeId);
  if (footY > terrainY + 0.2) {
    sampleSupportHeight(layout, true, x, z, footY, undefined, 0.1);
    if (lastSupportSurface !== null) {
      return lastSupportSurface;
    }
  }
  if (sampleMudFactor(layout, x, z) > FOOTSTEP_MUD_FACTOR) {
    return "mud";
  }
  if (x >= -25 && x <= 21 && z >= -85 && z <= -47) {
    return "concrete";
  }
  const absX = Math.abs(x);
  if (layout.biomeId === "church-damned") {
    const roadHalfW = 5.3 * (1 + 1.05 * smoothstep(34, 54, z));
    const onHighway = z >= -48 && z <= 56 && Math.abs(x - churchHighwayCenterX(z)) <= roadHalfW;
    if (onHighway || (absX <= 13 && z >= 44 && z <= 72)) {
      return "concrete";
    }
  } else {
    const padX = x - layout.extractionCenter.x;
    const padZ = z - layout.extractionCenter.z;
    if (padX * padX + padZ * padZ <= 12 * 12) {
      return "concrete";
    }
    if (layout.biomeId === "sludge-valley") {
      const roadHalfW = z < -47 || z > 64 ? 0 : z < -5 ? 4.75 : z < 29 ? 8 : 6;
      if (absX <= roadHalfW) {
        return "concrete";
      }
    }
  }
  return terrainY > FOOTSTEP_GRASS_MIN_Y ? "grass" : "dirt";
}

/**
 * Resolves a 2D circle against arena bounds, solid world box colliders, Hub structures,
 * docks/piers, pylons, props, tendril footings, boulders, wrecked vehicles, and sandbag bunkers
 * using a 16×16 spatial grid.
 * When `blastGateOpen` is `true`, the Reinforced Steel Blast Gate collider is ignored.
 * When `hubContained` is `true`, clamps `z` to stay inside the Outpost Hub terrace (`z <= hubBarrierZ - radius`).
 * When `entityFootY` is provided, walkable colliders with `entityFootY >= obs.topY - WALKABLE_PASS_MARGIN`
 * skip horizontal push-out so entities can jump onto and traverse rocks, docks, tables, and low cover.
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
  entityFootY?: number,
): CircleCollisionResult {
  const safeRadius = Math.max(0.1, Number.isFinite(radius) ? radius : 0.1);
  const safeRadiusSq = safeRadius * safeRadius;
  const limit = Math.max(1, layout.arenaHalfExtent - safeRadius);
  const maxZ = hubContained ? Math.min(limit, layout.hubBarrierZ - safeRadius) : limit;
  const hasFootY = entityFootY !== undefined && Number.isFinite(entityFootY);
  const footY = hasFootY ? entityFootY : 0;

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

  const index = getWorldCollisionIndex(layout);
  const minCoord = index.minCoord;
  const invCellSize = index.invCellSize;
  const cells = index.cells;
  const queryMargin = safeRadius + COLLISION_GRID_PADDING;

  for (let pass = 0; pass < 2; pass += 1) {
    index.queryStamp += 1;
    if (index.queryStamp >= 0x7fffffff) {
      for (let k = 0; k < index.obstacles.length; k += 1) {
        const obs = index.obstacles[k];
        if (obs) obs.stamp = 0;
      }
      index.queryStamp = 1;
    }
    const stamp = index.queryStamp;

    const cMinX = Math.max(
      0,
      Math.min(COLLISION_GRID_DIM - 1, Math.floor((cx - queryMargin - minCoord) * invCellSize)),
    );
    const cMaxX = Math.max(
      0,
      Math.min(COLLISION_GRID_DIM - 1, Math.floor((cx + queryMargin - minCoord) * invCellSize)),
    );
    const cMinZ = Math.max(
      0,
      Math.min(COLLISION_GRID_DIM - 1, Math.floor((cz - queryMargin - minCoord) * invCellSize)),
    );
    const cMaxZ = Math.max(
      0,
      Math.min(COLLISION_GRID_DIM - 1, Math.floor((cz + queryMargin - minCoord) * invCellSize)),
    );

    for (let cellZ = cMinZ; cellZ <= cMaxZ; cellZ += 1) {
      const rowOffset = cellZ * COLLISION_GRID_DIM;
      for (let cellX = cMinX; cellX <= cMaxX; cellX += 1) {
        const bucket = cells[rowOffset + cellX];
        if (!bucket || bucket.length === 0) {
          continue;
        }
        for (let i = 0; i < bucket.length; i += 1) {
          const obs = bucket[i];
          if (!obs || obs.stamp === stamp) {
            continue;
          }
          obs.stamp = stamp;

          if (hasFootY && obs.walkable && footY >= obs.topY - WALKABLE_PASS_MARGIN) {
            continue;
          }

          if (obs.kind === 0) {
            if (blastGateOpen && obs.isBlastGate) {
              continue;
            }
            const closestX = Math.max(obs.minX, Math.min(cx, obs.maxX));
            const closestZ = Math.max(obs.minZ, Math.min(cz, obs.maxZ));
            const dx = cx - closestX;
            const dz = cz - closestZ;
            const distSq = dx * dx + dz * dz;

            if (distSq >= safeRadiusSq) {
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
              const penLeft = cx - obs.minX;
              const penRight = obs.maxX - cx;
              const penBottom = cz - obs.minZ;
              const penTop = obs.maxZ - cz;
              const minPen = Math.min(penLeft, penRight, penBottom, penTop);
              if (minPen === penLeft) {
                cx = obs.minX - safeRadius;
              } else if (minPen === penRight) {
                cx = obs.maxX + safeRadius;
              } else if (minPen === penBottom) {
                cz = obs.minZ - safeRadius;
              } else {
                cz = obs.maxZ + safeRadius;
              }
            }
          } else if (obs.kind === 1) {
            const minDist = safeRadius + obs.radius;
            const dx = cx - obs.x;
            const dz = cz - obs.z;
            const distSq = dx * dx + dz * dz;
            if (distSq < minDist * minDist) {
              collided = true;
              if (distSq > 1e-8) {
                const dist = Math.sqrt(distSq);
                const push = minDist - dist;
                cx += (dx / dist) * push;
                cz += (dz / dist) * push;
              } else {
                cx = obs.x + minDist;
              }
            }
          } else {
            const relX = cx - obs.x;
            const relZ = cz - obs.z;
            const maxR = obs.boundRadius + safeRadius;
            if (relX * relX + relZ * relZ >= maxR * maxR) {
              continue;
            }
            const cosY = obs.cosY;
            const sinY = obs.sinY;
            let localX = relX * cosY - relZ * sinY;
            let localZ = relX * sinY + relZ * cosY;
            const halfW = obs.halfW;
            const halfL = obs.halfL;
            const clampedX = Math.max(-halfW, Math.min(halfW, localX));
            const clampedZ = Math.max(-halfL, Math.min(halfL, localZ));
            const dx = localX - clampedX;
            const dz = localZ - clampedZ;
            const distSq = dx * dx + dz * dz;
            if (distSq >= safeRadiusSq) {
              continue;
            }
            if (distSq > 1e-8) {
              const dist = Math.sqrt(distSq);
              const push = safeRadius - dist;
              localX += (dx / dist) * push;
              localZ += (dz / dist) * push;
            } else {
              const penLeft = localX + halfW;
              const penRight = halfW - localX;
              const penBack = localZ + halfL;
              const penFront = halfL - localZ;
              const minPen = Math.min(penLeft, penRight, penBack, penFront);
              if (minPen === penLeft) {
                localX = -halfW - safeRadius;
              } else if (minPen === penRight) {
                localX = halfW + safeRadius;
              } else if (minPen === penBack) {
                localZ = -halfL - safeRadius;
              } else {
                localZ = halfL + safeRadius;
              }
            }
            cx = obs.x + localX * cosY + localZ * sinY;
            cz = obs.z - localX * sinY + localZ * cosY;
            collided = true;
          }
        }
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
    const distSq = dx * dx + dz * dz;
    if (distSq > WINCH_MAX_RANGE * WINCH_MAX_RANGE || distSq < 1.5 * 1.5) {
      continue;
    }
    const dist = Math.sqrt(distSq);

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

// ============================================================================
// Walking routes around walls
// ============================================================================

const NAV_CELL_M = 1.5;
const NAV_WALKER_RADIUS = 0.6;
const NAV_UNREACHED = 0xffff;
/** Walls are widened by this when testing the straight line, so walkers clear the corners. */
const NAV_LINE_MARGIN_M = 0.45;
const NAV_LOOKAHEAD_STEPS = 2;

/**
 * Walking distance from everywhere in the arena to one target, as a breadth-first field over a
 * 1.5 m grid. Buffers are allocated once; `updateNavField` refills them only when the target changes
 * cell or the Blast Gate opens.
 */
export interface NavField {
  layout: WorldLayout | null;
  gateOpen: boolean;
  dim: number;
  min: number;
  targetX: number;
  targetZ: number;
  targetCell: number;
  steps: Uint16Array;
  queue: Uint16Array;
  walkable: Uint8Array;
}

const navWalkableCache = new WeakMap<WorldLayout, [Uint8Array | null, Uint8Array | null]>();

function navDim(layout: WorldLayout): number {
  return Math.max(4, Math.ceil((layout.arenaHalfExtent * 2) / NAV_CELL_M));
}

function getNavWalkable(layout: WorldLayout, gateOpen: boolean): Uint8Array {
  let pair = navWalkableCache.get(layout);
  if (!pair) {
    pair = [null, null];
    navWalkableCache.set(layout, pair);
  }
  const slot = gateOpen ? 1 : 0;
  const cached = pair[slot];
  if (cached) {
    return cached;
  }
  const dim = navDim(layout);
  const min = -layout.arenaHalfExtent;
  const grid = new Uint8Array(dim * dim);
  const probe: CircleCollisionResult = { x: 0, z: 0, collided: false };
  for (let iz = 0; iz < dim; iz += 1) {
    for (let ix = 0; ix < dim; ix += 1) {
      const x = min + (ix + 0.5) * NAV_CELL_M;
      const z = min + (iz + 0.5) * NAV_CELL_M;
      resolveCircleWorldCollisions(layout, gateOpen, x, z, NAV_WALKER_RADIUS, probe);
      grid[iz * dim + ix] = probe.collided ? 0 : 1;
    }
  }
  pair[slot] = grid;
  return grid;
}

export function createNavField(): NavField {
  return {
    layout: null,
    gateOpen: false,
    dim: 0,
    min: 0,
    targetX: 0,
    targetZ: 0,
    targetCell: -1,
    steps: new Uint16Array(0),
    queue: new Uint16Array(0),
    walkable: new Uint8Array(0),
  };
}

function navCellAt(field: NavField, x: number, z: number): number {
  const last = field.dim - 1;
  const ix = Math.max(0, Math.min(last, Math.floor((x - field.min) / NAV_CELL_M)));
  const iz = Math.max(0, Math.min(last, Math.floor((z - field.min) / NAV_CELL_M)));
  return iz * field.dim + ix;
}

export function updateNavField(
  field: NavField,
  layout: WorldLayout,
  gateOpen: boolean,
  targetX: number,
  targetZ: number,
): void {
  if (!Number.isFinite(targetX) || !Number.isFinite(targetZ)) {
    return;
  }
  const dim = navDim(layout);
  if (field.dim !== dim) {
    field.dim = dim;
    field.steps = new Uint16Array(dim * dim);
    field.queue = new Uint16Array(dim * dim);
  }
  field.min = -layout.arenaHalfExtent;
  field.targetX = targetX;
  field.targetZ = targetZ;
  const cell = navCellAt(field, targetX, targetZ);
  if (field.layout === layout && field.gateOpen === gateOpen && field.targetCell === cell) {
    return;
  }
  field.layout = layout;
  field.gateOpen = gateOpen;
  field.targetCell = cell;
  field.walkable = getNavWalkable(layout, gateOpen);

  const { steps, queue, walkable } = field;
  steps.fill(NAV_UNREACHED);
  let tail = 0;
  // A target pressed against a wall or standing on cover sits in a blocked cell: start beside it
  const cx = cell % dim;
  const cz = (cell - cx) / dim;
  for (let ring = 0; ring <= 2 && tail === 0; ring += 1) {
    for (let iz = Math.max(0, cz - ring); iz <= Math.min(dim - 1, cz + ring); iz += 1) {
      for (let ix = Math.max(0, cx - ring); ix <= Math.min(dim - 1, cx + ring); ix += 1) {
        const c = iz * dim + ix;
        const x = field.min + (ix + 0.5) * NAV_CELL_M;
        const z = field.min + (iz + 0.5) * NAV_CELL_M;
        if (
          walkable[c] === 1 &&
          steps[c] === NAV_UNREACHED &&
          (ring === 0 || !isWalkBlocked(layout, gateOpen, x, z, targetX, targetZ))
        ) {
          steps[c] = ring;
          queue[tail++] = c;
        }
      }
    }
  }
  for (let head = 0; head < tail; head += 1) {
    const c = queue[head] ?? 0;
    const next = (steps[c] ?? 0) + 1;
    const ix = c % dim;
    if (ix > 0 && walkable[c - 1] === 1 && steps[c - 1] === NAV_UNREACHED) {
      steps[c - 1] = next;
      queue[tail++] = c - 1;
    }
    if (ix < dim - 1 && walkable[c + 1] === 1 && steps[c + 1] === NAV_UNREACHED) {
      steps[c + 1] = next;
      queue[tail++] = c + 1;
    }
    if (c >= dim && walkable[c - dim] === 1 && steps[c - dim] === NAV_UNREACHED) {
      steps[c - dim] = next;
      queue[tail++] = c - dim;
    }
    if (c < dim * (dim - 1) && walkable[c + dim] === 1 && steps[c + dim] === NAV_UNREACHED) {
      steps[c + dim] = next;
      queue[tail++] = c + dim;
    }
  }
}

/** True when a wall, building or barrier crosses the segment on the ground plane. */
function isWalkBlocked(
  layout: WorldLayout,
  gateOpen: boolean,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  margin = 0,
): boolean {
  for (const box of layout.colliders) {
    if (gateOpen && box.kind === "blast-gate") {
      continue;
    }
    let t0 = 0;
    let t1 = 1;
    let hit = true;
    for (let axis = 0; axis < 2 && hit; axis += 1) {
      const from = axis === 0 ? ax : az;
      const delta = axis === 0 ? bx - ax : bz - az;
      const lo = (axis === 0 ? box.minX : box.minZ) - margin;
      const hi = (axis === 0 ? box.maxX : box.maxZ) + margin;
      if (Math.abs(delta) < 1e-6) {
        hit = from > lo && from < hi;
        continue;
      }
      const ta = (lo - from) / delta;
      const tb = (hi - from) / delta;
      t0 = Math.max(t0, Math.min(ta, tb));
      t1 = Math.min(t1, Math.max(ta, tb));
      hit = t0 < t1;
    }
    if (hit) {
      return true;
    }
  }
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  for (const rock of getWorldRocks(layout)) {
    const relX = rock.x - ax;
    const relZ = rock.z - az;
    const t = lenSq > 1e-9 ? Math.max(0, Math.min(1, (relX * dx + relZ * dz) / lenSq)) : 0;
    const offX = relX - dx * t;
    const offZ = relZ - dz * t;
    const r = (rock.solidX + rock.solidZ) * 0.5 + margin;
    if (offX * offX + offZ * offZ < r * r) {
      return true;
    }
  }
  return false;
}

/** Lowest-step walkable cell among `cell` and its neighbours, or -1. Diagonals never cut a corner. */
function bestNavNeighbour(field: NavField, cell: number): number {
  const { dim, steps, walkable } = field;
  const ix = cell % dim;
  const iz = (cell - ix) / dim;
  const cornerRule = walkable[cell] === 1;
  let best = -1;
  let bestSteps = cornerRule ? (steps[cell] ?? NAV_UNREACHED) : NAV_UNREACHED;
  for (let oz = -1; oz <= 1; oz += 1) {
    for (let ox = -1; ox <= 1; ox += 1) {
      const nx = ix + ox;
      const nz = iz + oz;
      if (nx < 0 || nz < 0 || nx >= dim || nz >= dim) continue;
      if (
        cornerRule &&
        ox !== 0 &&
        oz !== 0 &&
        (walkable[iz * dim + nx] !== 1 || walkable[nz * dim + ix] !== 1)
      ) {
        continue;
      }
      const c = nz * dim + nx;
      const s = steps[c] ?? NAV_UNREACHED;
      if (s < bestSteps) {
        bestSteps = s;
        best = c;
      }
    }
  }
  return best;
}

/** Walking distance in metres from `(x, z)` to the field's target, or `Infinity` with no route. */
export function sampleNavDistance(field: NavField, x: number, z: number): number {
  if (field.layout === null) {
    return Infinity;
  }
  const cell = navCellAt(field, x, z);
  let steps = field.steps[cell] ?? NAV_UNREACHED;
  if (steps === NAV_UNREACHED) {
    const near = bestNavNeighbour(field, cell);
    steps = near >= 0 ? (field.steps[near] ?? NAV_UNREACHED) : NAV_UNREACHED;
  }
  return steps === NAV_UNREACHED ? Infinity : steps * NAV_CELL_M;
}

/** Whether a walker standing exactly at `(x, z)` is on open ground with a route to the target. */
export function isNavReachable(field: NavField, x: number, z: number): boolean {
  return field.layout !== null && field.steps[navCellAt(field, x, z)] !== NAV_UNREACHED;
}

/**
 * When a wall stands between `(x, z)` and the field's target, writes the unit direction of the way
 * around it and returns true. Returns false when the straight line is clear or no route exists.
 */
export function sampleNavDetour(
  field: NavField,
  x: number,
  z: number,
  out: { x: number; z: number },
): boolean {
  if (field.layout === null || !Number.isFinite(x) || !Number.isFinite(z)) {
    return false;
  }
  const { dim, layout, gateOpen, targetX, targetZ } = field;
  const cell = navCellAt(field, x, z);
  if (!isWalkBlocked(layout, gateOpen, x, z, targetX, targetZ, NAV_LINE_MARGIN_M)) {
    return false;
  }
  let next = cell;
  for (let i = 0; i < NAV_LOOKAHEAD_STEPS; i += 1) {
    const step = bestNavNeighbour(field, next);
    if (step < 0) break;
    next = step;
  }
  if (next === cell) {
    return false;
  }
  const dx = field.min + ((next % dim) + 0.5) * NAV_CELL_M - x;
  const dz = field.min + (Math.floor(next / dim) + 0.5) * NAV_CELL_M - z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) {
    return false;
  }
  out.x = dx / len;
  out.z = dz / len;
  return true;
}

// ============================================================================
// Bullets against low cover
// ============================================================================

/** Must match the prototype spheres and vertical offset the renderer uses for boulders. */
const BOULDER_PROTO_RADIUS = [0.75, 0.7] as const;
const BOULDER_CENTER_LIFT = 0.2;

/** Nearest boulder on the ray within `maxDist`, as the squashed sphere the renderer draws, or null. */
export function raycastBoulders(
  layout: WorldLayout,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
): number | null {
  let best = maxDist;
  let hit = false;
  const flatSq = dx * dx + dz * dz;
  for (const b of layout.boulders) {
    const relX = ox - b.x;
    const relZ = oz - b.z;
    const protoR = BOULDER_PROTO_RADIUS[b.variant];
    const reach = protoR * Math.max(b.scaleX, b.scaleZ);
    // Cheap flat reject before touching the terrain height
    const along = -(relX * dx + relZ * dz);
    const cross = relX * dz - relZ * dx;
    if (cross * cross > reach * reach * flatSq || along < -reach || along > best * flatSq + reach) {
      continue;
    }
    const centerY =
      sampleTerrainHeightForBiome(b.x, b.z, layout.biomeId) + b.scaleY * BOULDER_CENTER_LIFT;
    const cosY = Math.cos(b.yaw);
    const sinY = Math.sin(b.yaw);
    const invX = 1 / (protoR * b.scaleX);
    const invY = 1 / (protoR * b.scaleY);
    const invZ = 1 / (protoR * b.scaleZ);
    const px = (relX * cosY - relZ * sinY) * invX;
    const py = (oy - centerY) * invY;
    const pz = (relX * sinY + relZ * cosY) * invZ;
    const vx = (dx * cosY - dz * sinY) * invX;
    const vy = dy * invY;
    const vz = (dx * sinY + dz * cosY) * invZ;
    const a = vx * vx + vy * vy + vz * vz;
    const halfB = px * vx + py * vy + pz * vz;
    const c = px * px + py * py + pz * pz - 1;
    const disc = halfB * halfB - a * c;
    // Standing on or in the rock (c <= 0) must not swallow the shot
    if (disc < 0 || c <= 0 || a < 1e-9) {
      continue;
    }
    const t = (-halfB - Math.sqrt(disc)) / a;
    if (t >= 0 && t < best) {
      best = t;
      hit = true;
    }
  }
  return hit ? best : null;
}

/** Nearest roadside rock on the ray within `maxDist`, as an upright round column, or null. */
export function raycastRocks(
  layout: WorldLayout,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
): number | null {
  const a = dx * dx + dz * dz;
  if (a < 1e-9) {
    return null;
  }
  let best = maxDist;
  let hit = false;
  for (const rock of getWorldRocks(layout)) {
    const r = Math.min(rock.solidX, rock.solidZ);
    const relX = ox - rock.x;
    const relZ = oz - rock.z;
    const half = relX * dx + relZ * dz;
    const c = relX * relX + relZ * relZ - r * r;
    const disc = half * half - a * c;
    if (disc <= 0 || c <= 0) {
      continue;
    }
    const t = (-half - Math.sqrt(disc)) / a;
    if (t < 0 || t >= best) {
      continue;
    }
    const top = sampleTerrainHeightForBiome(rock.x, rock.z, layout.biomeId) + rock.solidHeight;
    if (oy + dy * t < top) {
      best = t;
      hit = true;
    }
  }
  return hit ? best : null;
}

/** Solid part of each prop, measured from its model: half width, half length and height in metres. */
const WRECK_BODY = { halfW: 0.95, halfL: 2.2, height: 0.86 } as const;
const SANDBAG_BODY = { halfW: 1.9, halfL: 0.42, height: 0.86 } as const;

/**
 * Nearest burnt-out car body or sandbag wall on the ray within `maxDist`, or null. The cars have no
 * glass, so only the body below the window line stops a bullet; both can be fired over.
 */
export function raycastLowCover(
  layout: WorldLayout,
  kind: "wreck" | "sandbag",
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
): number | null {
  const body = kind === "wreck" ? WRECK_BODY : SANDBAG_BODY;
  const props = kind === "wreck" ? layout.wreckedCars : layout.sandbagBunkers;
  const flatSq = dx * dx + dz * dz;
  let best = maxDist;
  let hit = false;
  for (const p of props) {
    const halfW = body.halfW * p.scale;
    const halfL = body.halfL * p.scale;
    const reach = halfW + halfL;
    const relX = ox - p.x;
    const relZ = oz - p.z;
    const along = -(relX * dx + relZ * dz);
    const cross = relX * dz - relZ * dx;
    if (cross * cross > reach * reach * flatSq || along < -reach || along > best * flatSq + reach) {
      continue;
    }
    const baseY = sampleTerrainHeightForBiome(p.x, p.z, layout.biomeId);
    const cosY = Math.cos(p.yaw);
    const sinY = Math.sin(p.yaw);
    let tNear = -Infinity;
    let tFar = best;
    for (let axis = 0; axis < 3; axis += 1) {
      const from =
        axis === 0 ? relX * cosY - relZ * sinY : axis === 1 ? oy : relX * sinY + relZ * cosY;
      const step = axis === 0 ? dx * cosY - dz * sinY : axis === 1 ? dy : dx * sinY + dz * cosY;
      const lo = axis === 0 ? -halfW : axis === 1 ? baseY - 1 : -halfL;
      const hi = axis === 0 ? halfW : axis === 1 ? baseY + body.height * p.scale : halfL;
      if (Math.abs(step) < 1e-9) {
        if (from < lo || from > hi) tFar = -Infinity;
        continue;
      }
      const ta = (lo - from) / step;
      const tb = (hi - from) / step;
      tNear = Math.max(tNear, Math.min(ta, tb));
      tFar = Math.min(tFar, Math.max(ta, tb));
    }
    // A shot that starts inside (standing on the cover) must not be swallowed
    if (tNear > 0 && tNear <= tFar && tNear < best) {
      best = tNear;
      hit = true;
    }
  }
  return hit ? best : null;
}
