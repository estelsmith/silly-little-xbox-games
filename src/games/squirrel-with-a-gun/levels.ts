import {
  readStorageJson,
  sanitizeMinInt,
  writeStorageJson,
  type StorageLike,
} from "../../shared/storage.ts";
import {
  AGENT_SPAWNS,
  ARENA_HALF_SIZE,
  ARENA_PLAY_LIMIT,
  BROWN_ACORN_SPAWNS,
  buildParabolicArc,
  GOLDEN_ACORN_SPAWNS,
  OAK_TREE_SPAWNS,
  PLAYER_SPAWN,
  PROPANE_TANK_SPAWNS,
  TRASH_BIN_SPAWNS,
  UMBRELLA_SPAWNS,
  VAULT_AUTO_UNLOCK_ACORNS,
  WEAPON_PICKUP_SPAWNS,
  WORLD_SOLIDS,
  type AgentSpawn,
  type GoldenAcornSpawn,
  type OakTreeSpawn,
  type PlayerSpawnConfig,
  type PropaneTankSpawn,
  type TrashBinSpawn,
  type UmbrellaSpawn,
  type Vec3Tuple,
  type WeaponId,
  type WeaponPickupSpawn,
  type WorldSolid,
} from "./config.ts";

export type LevelId =
  | "cookout-cul-de-sac"
  | "secret-bunker"
  | "splash-zone"
  | "platforms-in-the-sky"
  | "fathers-tank-hangar";

export const LEVEL_ORDER: readonly LevelId[] = [
  "cookout-cul-de-sac",
  "secret-bunker",
  "splash-zone",
  "platforms-in-the-sky",
  "fathers-tank-hangar",
];

type LevelBiomeKind = "suburb" | "bunker" | "waterpark" | "sky" | "hangar";
type FloorHazardKind = "solid" | "lava" | "water" | "void";

export interface LevelTheme {
  readonly biome: LevelBiomeKind;
  readonly skyHex: string;
  readonly fogHex: string;
  readonly fogStart: number;
  readonly fogEnd: number;
  readonly ambientHex: string;
  readonly hemiDiffuseHex: string;
  readonly hemiGroundHex: string;
  readonly hemiIntensity: number;
  readonly sunDir: readonly [number, number, number];
  readonly sunDiffuseHex: string;
  readonly sunIntensity: number;
  readonly accentHex: string;
}

export interface ShootTargetSpec {
  readonly id: number;
  readonly groupId: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly normalX: number;
  readonly normalZ: number;
  readonly radius: number;
}

export interface SlideChuteSpec {
  readonly id: number;
  readonly name: string;
  readonly startX: number;
  readonly startY: number;
  readonly startZ: number;
  readonly endX: number;
  readonly endY: number;
  readonly endZ: number;
  readonly width: number;
  readonly boostSpeed: number;
  readonly colorHex: string;
}

export interface MovingPlatformSpec {
  readonly id: string;
  readonly baseX: number;
  readonly baseY: number;
  readonly baseZ: number;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly ampX: number;
  readonly ampY: number;
  readonly ampZ: number;
  readonly speed: number;
  readonly phase: number;
  readonly colorHex: string;
  readonly accentHex: string;
}

interface BossTankSpec {
  readonly name: string;
  readonly centerX: number;
  readonly centerZ: number;
  readonly orbitRadius: number;
  readonly initialAngle: number;
  readonly hullLength: number;
  readonly hullWidth: number;
  readonly hullTopY: number;
  readonly turretTopY: number;
  readonly treadHpByPhase: readonly [number, number, number];
  readonly hatchHpByPhase: readonly [number, number, number];
  readonly stunDurationSec: number;
  readonly reinforcementSpawns: readonly AgentSpawn[];
}

interface LevelCameraPreset {
  readonly camOffsetX: number;
  readonly camOffsetY: number;
  readonly camOffsetZ: number;
  readonly lookOffsetX: number;
  readonly lookOffsetY: number;
  readonly lookOffsetZ: number;
  readonly fov: number;
}

export interface LevelDefinition {
  readonly id: LevelId;
  readonly stageNumber: 1 | 2 | 3 | 4 | 5;
  readonly title: string;
  readonly subtitle: string;
  readonly badge: string;
  readonly featureChips: readonly [string, string, string];
  readonly startToast: string;
  readonly clearEyebrow: string;
  readonly pauseTipTitle: string;
  readonly pauseTipColorHex: string;
  readonly pauseTipText: string;
  readonly arenaHalfSize: number;
  readonly arenaPlayLimit: number;
  readonly floorHazard: FloorHazardKind;
  readonly voidKillY: number;
  readonly startingWeapons: readonly WeaponId[];
  readonly vaultAutoUnlockAcorns: number;
  readonly respawnBrownAcornsThreshold: number;
  readonly theme: LevelTheme;
  readonly titleCamera: LevelCameraPreset;
  readonly playerSpawn: PlayerSpawnConfig;
  readonly solids: readonly WorldSolid[];
  readonly goldenAcorns: readonly GoldenAcornSpawn[];
  readonly brownAcorns: readonly Vec3Tuple[];
  readonly weaponPickups: readonly WeaponPickupSpawn[];
  readonly agents: readonly AgentSpawn[];
  readonly trashBins: readonly TrashBinSpawn[];
  readonly propaneTanks: readonly PropaneTankSpawn[];
  readonly umbrellas: readonly UmbrellaSpawn[];
  readonly oakTrees: readonly OakTreeSpawn[];
  readonly shootTargets: readonly ShootTargetSpec[];
  readonly slideChutes: readonly SlideChuteSpec[];
  readonly movingPlatforms: readonly MovingPlatformSpec[];
  readonly bossTank: BossTankSpec | null;
}

export type SavedRank = "S" | "A" | "B" | "C";

interface LevelProgressRecord {
  readonly bestGoldenAcorns: number;
  readonly cleared: boolean;
  readonly bestClearTimeSec: number | null;
  readonly bestRank: SavedRank | null;
}

export type SquirrelProgressMap = Record<LevelId, LevelProgressRecord>;

const PROGRESS_STORAGE_KEY = "slxg:squirrel-with-a-gun:progress:v1";

const RANK_PRIORITY: Readonly<Record<SavedRank, number>> = {
  C: 1,
  B: 2,
  A: 3,
  S: 4,
};

function isSavedRank(value: unknown): value is SavedRank {
  return value === "S" || value === "A" || value === "B" || value === "C";
}

function buildRingAcorns(
  centerX: number,
  centerZ: number,
  radius: number,
  y: number,
  count: number,
): readonly Vec3Tuple[] {
  const out: Vec3Tuple[] = [];
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2;
    out.push({
      x: Number((centerX + Math.cos(angle) * radius).toFixed(2)),
      y,
      z: Number((centerZ + Math.sin(angle) * radius).toFixed(2)),
    });
  }
  return out;
}

function buildSpiralAcorns(
  centerX: number,
  centerZ: number,
  radius: number,
  startY: number,
  endY: number,
  count: number,
): readonly Vec3Tuple[] {
  const out: Vec3Tuple[] = [];
  for (let i = 0; i < count; i += 1) {
    const t = count <= 1 ? 0 : i / (count - 1);
    const angle = t * Math.PI * 2.5;
    out.push({
      x: Number((centerX + Math.cos(angle) * radius).toFixed(2)),
      y: Number((startY + (endY - startY) * t).toFixed(2)),
      z: Number((centerZ + Math.sin(angle) * radius).toFixed(2)),
    });
  }
  return out;
}

// --- Stage 1: Cookout Cul-de-Sac (Exact Level 1 Compatibility) ---
const COOKOUT_CUL_DE_SAC: LevelDefinition = {
  id: "cookout-cul-de-sac",
  stageNumber: 1,
  title: "Cookout Cul-de-Sac",
  subtitle: "Suburban Sandbox",
  badge: "STAGE 1 • SUBURBAN SANDBOX",
  featureChips: ["Recoil Jetpack", "Bite & Takedown", "6 Golden Acorns"],
  startToast: "STEAL ALL 6 GOLDEN ACORNS!",
  clearEyebrow: "SUBURBAN CUL-DE-SAC CLEARED",
  pauseTipTitle: "THE AGENCY VAULT",
  pauseTipColorHex: "#fb7185",
  pauseTipText:
    "Defeat Boss Agent Vance at the central Gazebo (or snag 4 Golden Acorns) to drop the Vault shield and claim the final Golden Acorn!",
  arenaHalfSize: ARENA_HALF_SIZE,
  arenaPlayLimit: ARENA_PLAY_LIMIT,
  floorHazard: "solid",
  voidKillY: -99,
  startingWeapons: ["pistol"],
  vaultAutoUnlockAcorns: VAULT_AUTO_UNLOCK_ACORNS,
  respawnBrownAcornsThreshold: 0,
  theme: {
    biome: "suburb",
    skyHex: "#7ec8f8",
    fogHex: "#88ccf9",
    fogStart: 72,
    fogEnd: 160,
    ambientHex: "#203040",
    hemiDiffuseHex: "#ebf5ff",
    hemiGroundHex: "#475c3d",
    hemiIntensity: 0.54,
    sunDir: [-0.46, -0.82, 0.34],
    sunDiffuseHex: "#fff5e0",
    sunIntensity: 0.72,
    accentHex: "#fbbf24",
  },
  titleCamera: {
    camOffsetX: -1.35,
    camOffsetY: 0.78,
    camOffsetZ: -2.35,
    lookOffsetX: 1.2,
    lookOffsetY: 0.56,
    lookOffsetZ: 11.0,
    fov: 0.88,
  },
  playerSpawn: PLAYER_SPAWN,
  solids: WORLD_SOLIDS,
  goldenAcorns: GOLDEN_ACORN_SPAWNS,
  brownAcorns: BROWN_ACORN_SPAWNS,
  weaponPickups: WEAPON_PICKUP_SPAWNS,
  agents: AGENT_SPAWNS,
  trashBins: TRASH_BIN_SPAWNS,
  propaneTanks: PROPANE_TANK_SPAWNS,
  umbrellas: UMBRELLA_SPAWNS,
  oakTrees: OAK_TREE_SPAWNS,
  shootTargets: [],
  slideChutes: [],
  movingPlatforms: [],
  bossTank: null,
};

// --- Stage 2: Secret Bunker (Underground Lava & Target Facility) ---
const SECRET_BUNKER: LevelDefinition = {
  id: "secret-bunker",
  stageNumber: 2,
  title: "Secret Bunker",
  subtitle: "Molten Target Facility",
  badge: "STAGE 2 • MOLTEN TARGET FACILITY",
  featureChips: ["Molten Lava Floor", "Shoot Target Panels", "6 Golden Acorns"],
  startToast: "BLAST RED TARGET PANELS & CROSS THE MOLTEN BUNKER!",
  clearEyebrow: "SECRET BUNKER INFILTRATED",
  pauseTipTitle: "BUNKER TARGET PANELS & LAVA",
  pauseTipColorHex: "#fb923c",
  pauseTipText:
    "Shoot all 3 glowing red target panels in the West or East Wing to drop each wing's laser dome. Touching molten lava costs 1 heart and resets you to your last safe catwalk!",
  arenaHalfSize: 38,
  arenaPlayLimit: 36.5,
  floorHazard: "lava",
  voidKillY: -99,
  startingWeapons: ["pistol"],
  vaultAutoUnlockAcorns: VAULT_AUTO_UNLOCK_ACORNS,
  respawnBrownAcornsThreshold: 0,
  theme: {
    biome: "bunker",
    skyHex: "#202a38",
    fogHex: "#2b222b",
    fogStart: 56,
    fogEnd: 138,
    ambientHex: "#382422",
    hemiDiffuseHex: "#b7cbe6",
    hemiGroundHex: "#c24b1c",
    hemiIntensity: 0.72,
    sunDir: [-0.3, -0.88, 0.35],
    sunDiffuseHex: "#ffe0b8",
    sunIntensity: 0.78,
    accentHex: "#ff5a1f",
  },
  titleCamera: {
    camOffsetX: -2.0,
    camOffsetY: 1.5,
    camOffsetZ: -3.4,
    lookOffsetX: 1.5,
    lookOffsetY: 2.6,
    lookOffsetZ: 18.0,
    fov: 0.9,
  },
  playerSpawn: {
    x: 0,
    y: 2.0,
    z: -26.0,
    yaw: 0,
    pitch: -0.04,
  },
  solids: [
    {
      id: "bunker-entry-deck",
      kind: "catwalk",
      minX: -7,
      maxX: 7,
      minY: 0,
      maxY: 2.0,
      minZ: -30,
      maxZ: -21,
      colorHex: "#475569",
      accentHex: "#facc15",
    },
    {
      id: "bunker-south-bridge",
      kind: "catwalk",
      minX: -2.4,
      maxX: 2.4,
      minY: 1.6,
      maxY: 2.0,
      minZ: -21,
      maxZ: -13,
      colorHex: "#526278",
      accentHex: "#facc15",
    },
    {
      id: "bunker-center-deck",
      kind: "catwalk",
      minX: -7.5,
      maxX: 7.5,
      minY: 2.4,
      maxY: 3.0,
      minZ: -6.5,
      maxZ: 6.5,
      colorHex: "#475569",
      accentHex: "#facc15",
    },
    {
      id: "bunker-under-ledge",
      kind: "catwalk",
      minX: -4.2,
      maxX: 4.2,
      minY: 0.55,
      maxY: 1.0,
      minZ: -4.5,
      maxZ: 4.5,
      colorHex: "#3b4759",
    },
    {
      id: "bunker-west-bridge",
      kind: "catwalk",
      minX: -16,
      maxX: -9.5,
      minY: 2.4,
      maxY: 2.9,
      minZ: -2.2,
      maxZ: 2.2,
      colorHex: "#526278",
      accentHex: "#facc15",
    },
    {
      id: "bunker-west-deck",
      kind: "catwalk",
      minX: -29,
      maxX: -16,
      minY: 2.2,
      maxY: 3.0,
      minZ: -11,
      maxZ: 11,
      colorHex: "#475569",
      accentHex: "#facc15",
    },
    {
      id: "bunker-west-wall",
      kind: "bunker-wall",
      minX: -31.5,
      maxX: -29,
      minY: 0,
      maxY: 10.5,
      minZ: -12.5,
      maxZ: 12.5,
      colorHex: "#3d4d63",
    },
    {
      id: "bunker-west-alcove",
      kind: "catwalk",
      minX: -27.5,
      maxX: -20.5,
      minY: 5.4,
      maxY: 5.9,
      minZ: 6.5,
      maxZ: 11.0,
      colorHex: "#64748b",
      accentHex: "#facc15",
    },
    {
      id: "bunker-east-bridge",
      kind: "catwalk",
      minX: 9.5,
      maxX: 16,
      minY: 2.4,
      maxY: 2.9,
      minZ: -2.2,
      maxZ: 2.2,
      colorHex: "#526278",
      accentHex: "#facc15",
    },
    {
      id: "bunker-east-deck",
      kind: "catwalk",
      minX: 16,
      maxX: 29,
      minY: 2.2,
      maxY: 3.0,
      minZ: -11,
      maxZ: 11,
      colorHex: "#475569",
      accentHex: "#facc15",
    },
    {
      id: "bunker-east-wall",
      kind: "bunker-wall",
      minX: 29,
      maxX: 31.5,
      minY: 0,
      maxY: 10.5,
      minZ: -12.5,
      maxZ: 12.5,
      colorHex: "#3d4d63",
    },
    {
      id: "bunker-east-alcove",
      kind: "catwalk",
      minX: 20.5,
      maxX: 27.5,
      minY: 5.4,
      maxY: 5.9,
      minZ: 6.5,
      maxZ: 11.0,
      colorHex: "#64748b",
      accentHex: "#facc15",
    },
    {
      id: "bunker-north-step-w",
      kind: "catwalk",
      minX: -11.5,
      maxX: -5.5,
      minY: 4.1,
      maxY: 4.6,
      minZ: 10.5,
      maxZ: 14.5,
      colorHex: "#526278",
    },
    {
      id: "bunker-north-step-e",
      kind: "catwalk",
      minX: 5.5,
      maxX: 11.5,
      minY: 4.1,
      maxY: 4.6,
      minZ: 10.5,
      maxZ: 14.5,
      colorHex: "#526278",
    },
    {
      id: "bunker-north-deck",
      kind: "catwalk",
      minX: -10.5,
      maxX: 10.5,
      minY: 5.2,
      maxY: 6.0,
      minZ: 17.5,
      maxZ: 29.0,
      colorHex: "#475569",
      accentHex: "#facc15",
    },
    {
      id: "bunker-north-wall",
      kind: "bunker-wall",
      minX: -12.5,
      maxX: 12.5,
      minY: 0,
      maxY: 13.5,
      minZ: 29.0,
      maxZ: 31.5,
      colorHex: "#3d4d63",
    },
    {
      id: "bunker-high-gantry",
      kind: "catwalk",
      minX: -4.5,
      maxX: 4.5,
      minY: 8.8,
      maxY: 9.3,
      minZ: 21.5,
      maxZ: 28.0,
      colorHex: "#64748b",
      accentHex: "#facc15",
    },
  ],
  shootTargets: [
    {
      id: 0,
      groupId: "west-targets",
      x: -28.85,
      y: 5.2,
      z: -7.5,
      normalX: 1,
      normalZ: 0,
      radius: 0.95,
    },
    {
      id: 1,
      groupId: "west-targets",
      x: -28.85,
      y: 7.4,
      z: 0.0,
      normalX: 1,
      normalZ: 0,
      radius: 0.95,
    },
    {
      id: 2,
      groupId: "west-targets",
      x: -28.85,
      y: 5.2,
      z: 7.5,
      normalX: 1,
      normalZ: 0,
      radius: 0.95,
    },
    {
      id: 3,
      groupId: "east-targets",
      x: 28.85,
      y: 5.2,
      z: -7.5,
      normalX: -1,
      normalZ: 0,
      radius: 0.95,
    },
    {
      id: 4,
      groupId: "east-targets",
      x: 28.85,
      y: 7.4,
      z: 0.0,
      normalX: -1,
      normalZ: 0,
      radius: 0.95,
    },
    {
      id: 5,
      groupId: "east-targets",
      x: 28.85,
      y: 5.2,
      z: 7.5,
      normalX: -1,
      normalZ: 0,
      radius: 0.95,
    },
  ],
  goldenAcorns: [
    {
      id: 0,
      name: "Lava Chasm Leap",
      x: 0.0,
      y: 4.3,
      z: -9.8,
      vaultProtected: false,
      lockKind: "none",
    },
    {
      id: 1,
      name: "West Target Vault",
      x: -24.0,
      y: 7.1,
      z: 8.8,
      vaultProtected: false,
      lockKind: "target-group",
      lockGroupId: "west-targets",
    },
    {
      id: 2,
      name: "East Target Vault",
      x: 24.0,
      y: 7.1,
      z: 8.8,
      vaultProtected: false,
      lockKind: "target-group",
      lockGroupId: "east-targets",
    },
    {
      id: 3,
      name: "Under-Deck Secret",
      x: 0.0,
      y: 1.55,
      z: 0.0,
      vaultProtected: false,
      lockKind: "none",
    },
    {
      id: 4,
      name: "High Gantry Recoil",
      x: 0.0,
      y: 10.6,
      z: 24.8,
      vaultProtected: false,
      lockKind: "none",
    },
    {
      id: 5,
      name: "Reactor Core Vault",
      x: 0.0,
      y: 7.3,
      z: 25.5,
      vaultProtected: true,
      lockKind: "vault",
    },
  ],
  brownAcorns: [
    ...buildParabolicArc({ x: 0, y: 2.8, z: -13.5 }, { x: 0, y: 3.8, z: -6.0 }, 5.0, 8),
    ...buildParabolicArc({ x: -6.8, y: 3.8, z: 0 }, { x: -16.5, y: 3.8, z: 0 }, 5.2, 7),
    ...buildParabolicArc({ x: 6.8, y: 3.8, z: 0 }, { x: 16.5, y: 3.8, z: 0 }, 5.2, 7),
    ...buildParabolicArc({ x: -6.0, y: 4.0, z: 6.0 }, { x: -8.5, y: 7.0, z: 18.0 }, 7.8, 7),
    ...buildParabolicArc({ x: 6.0, y: 4.0, z: 6.0 }, { x: 8.5, y: 7.0, z: 18.0 }, 7.8, 7),
  ],
  weaponPickups: [
    { id: "bunker-smg", weaponId: "smg", x: 4.2, y: 2.0, z: -23.5 },
    { id: "bunker-shotgun", weaponId: "shotgun", x: 0.0, y: 3.0, z: 0.0 },
    { id: "bunker-rocket", weaponId: "rocket", x: -7.2, y: 6.0, z: 20.5 },
  ],
  agents: [
    {
      id: 0,
      archetype: "patrol",
      name: "Bunker Guard North",
      isBoss: false,
      hp: 100,
      weaponId: "pistol",
      x: -4.8,
      y: 3.0,
      z: -4.2,
      yaw: 1.57,
      patrolPoints: [
        { x: -4.8, z: -4.2 },
        { x: 4.8, z: -4.2 },
      ],
    },
    {
      id: 1,
      archetype: "patrol",
      name: "Bunker Guard South",
      isBoss: false,
      hp: 100,
      weaponId: "pistol",
      x: 4.8,
      y: 3.0,
      z: 4.2,
      yaw: -1.57,
      patrolPoints: [
        { x: 4.8, z: 4.2 },
        { x: -4.8, z: 4.2 },
      ],
    },
    {
      id: 2,
      archetype: "smg-operative",
      name: "West Wing Operative",
      isBoss: false,
      hp: 130,
      weaponId: "smg",
      x: -22.0,
      y: 3.0,
      z: -6.5,
      yaw: 0,
      patrolPoints: [
        { x: -22.0, z: -6.5 },
        { x: -22.0, z: 3.5 },
      ],
    },
    {
      id: 3,
      archetype: "smg-operative",
      name: "East Wing Operative",
      isBoss: false,
      hp: 130,
      weaponId: "smg",
      x: 22.0,
      y: 3.0,
      z: -6.5,
      yaw: 0,
      patrolPoints: [
        { x: 22.0, z: -6.5 },
        { x: 22.0, z: 3.5 },
      ],
    },
    {
      id: 4,
      archetype: "patrol",
      name: "Reactor Guard W",
      isBoss: false,
      hp: 100,
      weaponId: "pistol",
      x: -7.0,
      y: 6.0,
      z: 25.0,
      yaw: Math.PI,
      patrolPoints: [
        { x: -7.0, z: 25.0 },
        { x: -7.0, z: 22.5 },
      ],
    },
    {
      id: 5,
      archetype: "patrol",
      name: "Reactor Guard E",
      isBoss: false,
      hp: 100,
      weaponId: "pistol",
      x: 7.0,
      y: 6.0,
      z: 25.5,
      yaw: Math.PI,
      patrolPoints: [
        { x: 7.0, z: 25.5 },
        { x: 7.0, z: 27.0 },
      ],
    },
    {
      id: 6,
      archetype: "boss",
      name: "Agent Kestrel",
      isBoss: true,
      hp: 260,
      weaponId: "smg",
      x: 0.0,
      y: 6.0,
      z: 20.0,
      yaw: Math.PI,
      patrolPoints: [
        { x: -4.0, z: 20.0 },
        { x: 4.0, z: 20.0 },
      ],
    },
  ],
  trashBins: [
    { id: 0, x: -5.2, y: 2.0, z: -28.0 },
    { id: 1, x: 5.2, y: 2.0, z: -28.0 },
    { id: 2, x: -26.5, y: 3.0, z: -8.5 },
    { id: 3, x: 26.5, y: 3.0, z: -8.5 },
  ],
  propaneTanks: [
    { id: 0, x: -4.2, y: 2.0, z: -23.5 },
    { id: 1, x: -5.2, y: 3.0, z: 0.0 },
    { id: 2, x: 5.2, y: 3.0, z: 0.0 },
    { id: 3, x: -24.5, y: 3.0, z: -2.5 },
    { id: 4, x: 24.5, y: 3.0, z: -2.5 },
  ],
  umbrellas: [
    {
      id: 0,
      x: 0.0,
      y: 1.0,
      z: -3.2,
      canopyY: 1.32,
      radius: 1.25,
      bounceVy: 14.4,
      visualKind: "bounce-pad",
      colorHex: "#facc15",
    },
    {
      id: 1,
      x: -18.5,
      y: 3.0,
      z: 7.8,
      canopyY: 3.32,
      radius: 1.35,
      bounceVy: 14.4,
      visualKind: "bounce-pad",
      colorHex: "#facc15",
    },
    {
      id: 2,
      x: 18.5,
      y: 3.0,
      z: 7.8,
      canopyY: 3.32,
      radius: 1.35,
      bounceVy: 14.4,
      visualKind: "bounce-pad",
      colorHex: "#facc15",
    },
    {
      id: 3,
      x: 6.8,
      y: 6.0,
      z: 22.0,
      canopyY: 6.32,
      radius: 1.35,
      bounceVy: 14.4,
      visualKind: "bounce-pad",
      colorHex: "#facc15",
    },
  ],
  oakTrees: [],
  slideChutes: [],
  movingPlatforms: [],
  bossTank: null,
};

// --- Stage 3: Splash Zone (Turquoise Water Park Resort) ---
const SPLASH_ZONE: LevelDefinition = {
  id: "splash-zone",
  stageNumber: 3,
  title: "Splash Zone",
  subtitle: "Water Park Resort",
  badge: "STAGE 3 • WATER PARK RESORT",
  featureChips: ["3 Fast-Pass Slides", "Bouncy Pool Rings", "6 Golden Acorns"],
  startToast: "RIDE ALL 3 WATER SLIDES TO UNLOCK THE DIVING TOWER TROPHY!",
  clearEyebrow: "SPLASH ZONE CONQUERED",
  pauseTipTitle: "WATER SLIDE FAST PASS",
  pauseTipColorHex: "#38bdf8",
  pauseTipText:
    "Bounce off colorful floating pool rings (or skip playfully off the turquoise water!) to climb all 3 Slide Towers. Ride every slide until its rails turn gold to unlock the Central Diving Trophy!",
  arenaHalfSize: 42,
  arenaPlayLimit: 40.5,
  floorHazard: "water",
  voidKillY: -99,
  startingWeapons: ["pistol"],
  vaultAutoUnlockAcorns: 99,
  respawnBrownAcornsThreshold: 0,
  theme: {
    biome: "waterpark",
    skyHex: "#54c6ff",
    fogHex: "#78d8ff",
    fogStart: 76,
    fogEnd: 165,
    ambientHex: "#1e303d",
    hemiDiffuseHex: "#eef9ff",
    hemiGroundHex: "#2b7b92",
    hemiIntensity: 0.52,
    sunDir: [-0.4, -0.85, 0.35],
    sunDiffuseHex: "#fff9e8",
    sunIntensity: 0.66,
    accentHex: "#06b6d4",
  },
  titleCamera: {
    camOffsetX: -1.8,
    camOffsetY: 1.35,
    camOffsetZ: -3.2,
    lookOffsetX: 1.2,
    lookOffsetY: 2.8,
    lookOffsetZ: 18.0,
    fov: 0.9,
  },
  playerSpawn: {
    x: 0,
    y: 1.1,
    z: -29.5,
    yaw: 0,
    pitch: -0.04,
  },
  solids: [
    {
      id: "water-south-deck",
      kind: "pool-deck",
      minX: -14,
      maxX: 14,
      minY: 0,
      maxY: 1.1,
      minZ: -34,
      maxZ: -24,
      colorHex: "#cfdbe6",
    },
    {
      id: "water-center-island",
      kind: "pool-deck",
      minX: -7.2,
      maxX: 7.2,
      minY: 0,
      maxY: 1.2,
      minZ: -7.2,
      maxZ: 7.2,
      colorHex: "#cfdbe6",
    },
    {
      id: "water-center-tower",
      kind: "slide-tower",
      minX: -2.8,
      maxX: 2.8,
      minY: 1.2,
      maxY: 7.6,
      minZ: -2.8,
      maxZ: 2.8,
      colorHex: "#f8fafc",
      accentHex: "#06b6d4",
    },
    {
      id: "water-diving-board",
      kind: "diving-board",
      minX: -1.1,
      maxX: 1.1,
      minY: 7.6,
      maxY: 7.85,
      minZ: -6.8,
      maxZ: -2.8,
      colorHex: "#ffd166",
    },
    {
      id: "water-west-deck",
      kind: "pool-deck",
      minX: -32,
      maxX: -19,
      minY: 0,
      maxY: 1.1,
      minZ: -10.5,
      maxZ: 10.5,
      colorHex: "#cfdbe6",
    },
    {
      id: "water-west-step",
      kind: "pool-deck",
      minX: -23.0,
      maxX: -20.0,
      minY: 1.1,
      maxY: 3.4,
      minZ: -3.2,
      maxZ: 3.2,
      colorHex: "#fca5a5",
    },
    {
      id: "water-west-tower",
      kind: "slide-tower",
      minX: -30,
      maxX: -23,
      minY: 1.1,
      maxY: 6.2,
      minZ: -4.2,
      maxZ: 4.2,
      colorHex: "#ff6b6b",
    },
    {
      id: "water-east-deck",
      kind: "pool-deck",
      minX: 19,
      maxX: 32,
      minY: 0,
      maxY: 1.1,
      minZ: -10.5,
      maxZ: 10.5,
      colorHex: "#cfdbe6",
    },
    {
      id: "water-east-step",
      kind: "pool-deck",
      minX: 20.0,
      maxX: 23.0,
      minY: 1.1,
      maxY: 3.4,
      minZ: -3.2,
      maxZ: 3.2,
      colorHex: "#fde68a",
    },
    {
      id: "water-east-tower",
      kind: "slide-tower",
      minX: 23,
      maxX: 30,
      minY: 1.1,
      maxY: 6.2,
      minZ: -4.2,
      maxZ: 4.2,
      colorHex: "#ffd166",
    },
    {
      id: "water-north-deck",
      kind: "pool-deck",
      minX: -16,
      maxX: 16,
      minY: 0,
      maxY: 1.1,
      minZ: 22,
      maxZ: 34,
      colorHex: "#cfdbe6",
    },
    {
      id: "water-north-tower",
      kind: "slide-tower",
      minX: -4.5,
      maxX: 4.5,
      minY: 1.1,
      maxY: 7.4,
      minZ: 25,
      maxZ: 32,
      colorHex: "#06b6d4",
    },
    {
      id: "water-cabana-w",
      kind: "cabana",
      minX: -15,
      maxX: -9,
      minY: 1.1,
      maxY: 4.0,
      minZ: 24,
      maxZ: 30,
      colorHex: "#ff6b6b",
      accentHex: "#ffffff",
    },
    {
      id: "water-cabana-e",
      kind: "cabana",
      minX: 9,
      maxX: 15,
      minY: 1.1,
      maxY: 4.0,
      minZ: 24,
      maxZ: 30,
      colorHex: "#06b6d4",
      accentHex: "#ffffff",
    },
  ],
  slideChutes: [
    {
      id: 0,
      name: "Coral Flume",
      startX: -23.0,
      startY: 6.2,
      startZ: 0.0,
      endX: -9.5,
      endY: 1.3,
      endZ: 0.0,
      width: 2.6,
      boostSpeed: 15.0,
      colorHex: "#ff6b6b",
    },
    {
      id: 1,
      name: "Sunburst Chute",
      startX: 23.0,
      startY: 6.2,
      startZ: 0.0,
      endX: 9.5,
      endY: 1.3,
      endZ: 0.0,
      width: 2.6,
      boostSpeed: 15.0,
      colorHex: "#ffd166",
    },
    {
      id: 2,
      name: "Aqua Express",
      startX: 0.0,
      startY: 7.4,
      startZ: 25.0,
      endX: 0.0,
      endY: 1.3,
      endZ: 9.5,
      width: 2.6,
      boostSpeed: 15.0,
      colorHex: "#06b6d4",
    },
  ],
  goldenAcorns: [
    {
      id: 0,
      name: "Pool Ring Pop",
      x: 0.0,
      y: 5.2,
      z: -15.0,
      vaultProtected: false,
      lockKind: "none",
    },
    {
      id: 1,
      name: "Coral Tower Summit",
      x: -26.5,
      y: 7.5,
      z: 0.0,
      vaultProtected: false,
      lockKind: "none",
    },
    {
      id: 2,
      name: "Sunburst Tower Summit",
      x: 26.5,
      y: 7.5,
      z: 0.0,
      vaultProtected: false,
      lockKind: "none",
    },
    {
      id: 3,
      name: "Cabana Rooftop Dash",
      x: -12.0,
      y: 5.3,
      z: 27.0,
      vaultProtected: false,
      lockKind: "none",
    },
    {
      id: 4,
      name: "Aqua Express Apex",
      x: 0.0,
      y: 8.8,
      z: 28.5,
      vaultProtected: false,
      lockKind: "none",
    },
    {
      id: 5,
      name: "Fast Pass Diving Trophy",
      x: 0.0,
      y: 9.2,
      z: 0.0,
      vaultProtected: false,
      lockKind: "slides-all",
    },
  ],
  brownAcorns: [
    ...buildParabolicArc({ x: 0, y: 2.2, z: -23.0 }, { x: 0, y: 2.5, z: -7.5 }, 5.6, 8),
    ...buildParabolicArc({ x: -11.0, y: 2.2, z: -23.0 }, { x: -19.5, y: 2.5, z: -8.0 }, 5.4, 7),
    ...buildParabolicArc({ x: 11.0, y: 2.2, z: -23.0 }, { x: 19.5, y: 2.5, z: -8.0 }, 5.4, 7),
    ...buildParabolicArc({ x: -22.2, y: 6.7, z: 0.0 }, { x: -10.2, y: 2.1, z: 0.0 }, 5.4, 7),
    ...buildParabolicArc({ x: 22.2, y: 6.7, z: 0.0 }, { x: 10.2, y: 2.1, z: 0.0 }, 5.4, 7),
    ...buildParabolicArc({ x: 0.0, y: 7.9, z: 24.2 }, { x: 0.0, y: 2.1, z: 10.2 }, 5.8, 6),
  ],
  weaponPickups: [
    { id: "splash-smg", weaponId: "smg", x: 8.5, y: 1.1, z: -27.5 },
    { id: "splash-shotgun", weaponId: "shotgun", x: -21.0, y: 1.1, z: -7.8 },
    { id: "splash-rocket", weaponId: "rocket", x: 12.0, y: 4.0, z: 27.0 },
  ],
  agents: [
    {
      id: 0,
      archetype: "patrol",
      name: "Lifeguard Agent W",
      isBoss: false,
      hp: 100,
      weaponId: "pistol",
      x: -7.5,
      y: 1.1,
      z: -26.5,
      yaw: 1.57,
      patrolPoints: [
        { x: -7.5, z: -26.5 },
        { x: -3.0, z: -26.5 },
      ],
    },
    {
      id: 1,
      archetype: "patrol",
      name: "Lifeguard Agent E",
      isBoss: false,
      hp: 100,
      weaponId: "pistol",
      x: 7.5,
      y: 1.1,
      z: -25.5,
      yaw: -1.57,
      patrolPoints: [
        { x: 7.5, z: -25.5 },
        { x: 3.0, z: -25.5 },
      ],
    },
    {
      id: 2,
      archetype: "smg-operative",
      name: "Coral Deck Operative",
      isBoss: false,
      hp: 130,
      weaponId: "smg",
      x: -24.0,
      y: 1.1,
      z: 7.5,
      yaw: -1.57,
      patrolPoints: [
        { x: -24.0, z: 7.5 },
        { x: -29.5, z: 7.5 },
      ],
    },
    {
      id: 3,
      archetype: "smg-operative",
      name: "Sunburst Deck Operative",
      isBoss: false,
      hp: 130,
      weaponId: "smg",
      x: 24.0,
      y: 1.1,
      z: 7.5,
      yaw: 1.57,
      patrolPoints: [
        { x: 24.0, z: 7.5 },
        { x: 29.5, z: 7.5 },
      ],
    },
    {
      id: 4,
      archetype: "patrol",
      name: "Cabana Patrol W",
      isBoss: false,
      hp: 100,
      weaponId: "pistol",
      x: -6.8,
      y: 1.1,
      z: 23.2,
      yaw: 0,
      patrolPoints: [
        { x: -6.8, z: 23.2 },
        { x: -6.8, z: 31.5 },
      ],
    },
    {
      id: 5,
      archetype: "patrol",
      name: "Cabana Patrol E",
      isBoss: false,
      hp: 100,
      weaponId: "pistol",
      x: 6.8,
      y: 1.1,
      z: 23.2,
      yaw: 0,
      patrolPoints: [
        { x: 6.8, z: 23.2 },
        { x: 6.8, z: 31.5 },
      ],
    },
    {
      id: 6,
      archetype: "boss",
      name: "Resort Chief Vance",
      isBoss: true,
      hp: 240,
      weaponId: "smg",
      x: 0.0,
      y: 1.2,
      z: -5.2,
      yaw: Math.PI,
      patrolPoints: [
        { x: -5.0, z: -5.2 },
        { x: 5.0, z: -5.2 },
      ],
    },
  ],
  trashBins: [
    { id: 0, x: -12.5, y: 1.1, z: -32.2 },
    { id: 1, x: 12.5, y: 1.1, z: -32.2 },
    { id: 2, x: -30.5, y: 1.1, z: -8.5 },
    { id: 3, x: 30.5, y: 1.1, z: -8.5 },
    { id: 4, x: 0.0, y: 1.1, z: 33.0 },
  ],
  propaneTanks: [
    { id: 0, x: -11.5, y: 1.1, z: -25.5 },
    { id: 1, x: 11.5, y: 1.1, z: -25.5 },
    { id: 2, x: -21.0, y: 1.1, z: 8.2 },
    { id: 3, x: 21.0, y: 1.1, z: 8.2 },
    { id: 4, x: 5.2, y: 1.2, z: 5.2 },
  ],
  umbrellas: [
    {
      id: 0,
      x: -14.5,
      y: 0.0,
      z: -14.5,
      canopyY: 0.55,
      radius: 2.0,
      bounceVy: 15.2,
      visualKind: "pool-ring",
      colorHex: "#ff6b6b",
    },
    {
      id: 1,
      x: 14.5,
      y: 0.0,
      z: -14.5,
      canopyY: 0.55,
      radius: 2.0,
      bounceVy: 15.2,
      visualKind: "pool-ring",
      colorHex: "#ffd166",
    },
    {
      id: 2,
      x: -14.5,
      y: 0.0,
      z: 14.5,
      canopyY: 0.55,
      radius: 2.0,
      bounceVy: 15.4,
      visualKind: "pool-ring",
      colorHex: "#06b6d4",
    },
    {
      id: 3,
      x: 14.5,
      y: 0.0,
      z: 14.5,
      canopyY: 0.55,
      radius: 2.0,
      bounceVy: 15.4,
      visualKind: "pool-ring",
      colorHex: "#ec4899",
    },
    {
      id: 4,
      x: 0.0,
      y: 0.0,
      z: -15.0,
      canopyY: 0.55,
      radius: 2.1,
      bounceVy: 16.0,
      visualKind: "pool-ring",
      colorHex: "#22c55e",
    },
    {
      id: 5,
      x: 0.0,
      y: 7.85,
      z: -6.1,
      canopyY: 8.1,
      radius: 1.15,
      bounceVy: 15.8,
      visualKind: "bounce-pad",
      colorHex: "#fbbf24",
    },
  ],
  oakTrees: [
    { x: -36.0, z: -30.0, scale: 1.1, yaw: 0.4 },
    { x: 36.0, z: -30.0, scale: 1.1, yaw: 1.7 },
    { x: -36.0, z: 30.0, scale: 1.05, yaw: 2.9 },
    { x: 36.0, z: 30.0, scale: 1.05, yaw: 4.1 },
    { x: -36.5, z: 0.0, scale: 1.0, yaw: 0.9 },
    { x: 36.5, z: 0.0, scale: 1.0, yaw: 3.5 },
  ],
  shootTargets: [],
  movingPlatforms: [],
  bossTank: null,
};

// --- Stage 4: Platforms in the Sky (High-Altitude Recoil-Jetpack Playground) ---
const PLATFORMS_IN_THE_SKY: LevelDefinition = {
  id: "platforms-in-the-sky",
  stageNumber: 4,
  title: "Platforms in the Sky",
  subtitle: "Cloud-Top Recoil Course",
  badge: "STAGE 4 • CLOUD-TOP RECOIL COURSE",
  featureChips: ["Moving Sky Platforms", "Rocket Ragdolls", "Summit Flagpole"],
  startToast: "SOAR BETWEEN FLOATING ISLANDS & LAUNCH AGENTS INTO THE CLOUDS!",
  clearEyebrow: "SKY COURSE CONQUERED",
  pauseTipTitle: "ROCKET RAGDOLLS & MOVING PLATFORMS",
  pauseTipColorHex: "#f472b6",
  pauseTipText:
    "Grab the SMG & Shotgun on the Start Island! Blast Sky-Squad Agents off floating islands with Shotgun/Rocket knockback to unlock their Golden Acorns, and ride bobbing lifts to the Summit Flagpole!",
  arenaHalfSize: 44,
  arenaPlayLimit: 42.5,
  floorHazard: "void",
  voidKillY: -12.0,
  startingWeapons: ["pistol"],
  vaultAutoUnlockAcorns: 99,
  respawnBrownAcornsThreshold: 0,
  theme: {
    biome: "sky",
    skyHex: "#3da5f5",
    fogHex: "#7cc8ff",
    fogStart: 80,
    fogEnd: 185,
    ambientHex: "#22364d",
    hemiDiffuseHex: "#f2f8ff",
    hemiGroundHex: "#a8d5ff",
    hemiIntensity: 0.54,
    sunDir: [-0.35, -0.82, 0.42],
    sunDiffuseHex: "#fff6d6",
    sunIntensity: 0.68,
    accentHex: "#f472b6",
  },
  titleCamera: {
    camOffsetX: -2.0,
    camOffsetY: 1.4,
    camOffsetZ: -3.5,
    lookOffsetX: 1.5,
    lookOffsetY: 4.8,
    lookOffsetZ: 20.0,
    fov: 0.92,
  },
  playerSpawn: {
    x: 0,
    y: 2.0,
    z: -28.0,
    yaw: 0,
    pitch: 0.04,
  },
  solids: [
    {
      id: "sky-start-island",
      kind: "sky-island",
      minX: -7,
      maxX: 7,
      minY: 0.6,
      maxY: 2.0,
      minZ: -33,
      maxZ: -23,
      colorHex: "#dca52c",
      accentHex: "#fef08a",
    },
    {
      id: "sky-west-rockets",
      kind: "sky-island",
      minX: -25,
      maxX: -13,
      minY: 3.2,
      maxY: 4.6,
      minZ: -17,
      maxZ: -5,
      colorHex: "#dca52c",
      accentHex: "#fef08a",
    },
    {
      id: "sky-east-pastel",
      kind: "sky-island",
      minX: 13,
      maxX: 25,
      minY: 3.2,
      maxY: 4.6,
      minZ: -17,
      maxZ: -5,
      colorHex: "#dca52c",
      accentHex: "#fef08a",
    },
    {
      id: "sky-center-hub",
      kind: "sky-island",
      minX: -6.5,
      maxX: 6.5,
      minY: 5.6,
      maxY: 7.0,
      minZ: -4,
      maxZ: 8,
      colorHex: "#dca52c",
      accentHex: "#fef08a",
    },
    {
      id: "sky-nw-spire",
      kind: "sky-island",
      minX: -24,
      maxX: -14,
      minY: 8.4,
      maxY: 9.8,
      minZ: 12,
      maxZ: 22,
      colorHex: "#dca52c",
      accentHex: "#fef08a",
    },
    {
      id: "sky-ne-spire",
      kind: "sky-island",
      minX: 14,
      maxX: 24,
      minY: 8.4,
      maxY: 9.8,
      minZ: 12,
      maxZ: 22,
      colorHex: "#dca52c",
      accentHex: "#fef08a",
    },
    {
      id: "sky-summit-island",
      kind: "sky-island",
      minX: -7.5,
      maxX: 7.5,
      minY: 11.6,
      maxY: 13.0,
      minZ: 22,
      maxZ: 34,
      colorHex: "#dca52c",
      accentHex: "#fef08a",
    },
    {
      id: "sky-summit-flagpole",
      kind: "flagpole",
      minX: -0.25,
      maxX: 0.25,
      minY: 13.0,
      maxY: 19.2,
      minZ: 28.0,
      maxZ: 28.5,
      colorHex: "#f8fafc",
      accentHex: "#f472b6",
    },
  ],
  movingPlatforms: [
    {
      id: "mp-south-west",
      baseX: -9.0,
      baseY: 3.3,
      baseZ: -19.0,
      width: 4.8,
      height: 0.8,
      depth: 4.8,
      ampX: 0,
      ampY: 1.1,
      ampZ: 0,
      speed: 1.25,
      phase: 0.0,
      colorHex: "#fef08a",
      accentHex: "#f59e0b",
    },
    {
      id: "mp-south-east",
      baseX: 9.0,
      baseY: 3.3,
      baseZ: -19.0,
      width: 4.8,
      height: 0.8,
      depth: 4.8,
      ampX: 0,
      ampY: 1.1,
      ampZ: 0,
      speed: 1.25,
      phase: 1.6,
      colorHex: "#fef08a",
      accentHex: "#f59e0b",
    },
    {
      id: "mp-west-north",
      baseX: -11.5,
      baseY: 8.3,
      baseZ: 9.0,
      width: 4.6,
      height: 0.8,
      depth: 4.6,
      ampX: 2.2,
      ampY: 0.8,
      ampZ: 0,
      speed: 1.05,
      phase: 0.8,
      colorHex: "#f9a8d4",
      accentHex: "#ec4899",
    },
    {
      id: "mp-east-north",
      baseX: 11.5,
      baseY: 8.3,
      baseZ: 9.0,
      width: 4.6,
      height: 0.8,
      depth: 4.6,
      ampX: 2.2,
      ampY: 0.8,
      ampZ: 0,
      speed: 1.05,
      phase: 3.9,
      colorHex: "#6ee7b7",
      accentHex: "#10b981",
    },
    {
      id: "mp-summit-lift",
      baseX: 0.0,
      baseY: 10.4,
      baseZ: 15.5,
      width: 5.0,
      height: 0.8,
      depth: 5.0,
      ampX: 0,
      ampY: 2.2,
      ampZ: 0,
      speed: 1.1,
      phase: 0.4,
      colorHex: "#c4b5fd",
      accentHex: "#8b5cf6",
    },
  ],
  goldenAcorns: [
    {
      id: 0,
      name: "Cloud-Hopper Arc",
      x: 0.0,
      y: 6.8,
      z: -14.0,
      vaultProtected: false,
      lockKind: "none",
    },
    {
      id: 1,
      name: "Rocket Ragdolls West",
      x: -19.0,
      y: 6.0,
      z: -11.0,
      vaultProtected: false,
      lockKind: "agent-group",
      lockGroupId: "sky-west-squad",
    },
    {
      id: 2,
      name: "Pastel Bounce Apex",
      x: 19.0,
      y: 9.8,
      z: -11.0,
      vaultProtected: false,
      lockKind: "none",
    },
    {
      id: 3,
      name: "Central Cloud Crown",
      x: 0.0,
      y: 8.6,
      z: 2.0,
      vaultProtected: false,
      lockKind: "none",
    },
    {
      id: 4,
      name: "Sky-Squad Spire",
      x: -19.0,
      y: 11.4,
      z: 17.0,
      vaultProtected: false,
      lockKind: "agent-group",
      lockGroupId: "sky-nw-squad",
    },
    {
      id: 5,
      name: "Summit Flagpole Trophy",
      x: 0.0,
      y: 19.8,
      z: 28.25,
      vaultProtected: false,
      lockKind: "none",
    },
  ],
  brownAcorns: [
    ...buildParabolicArc({ x: 0, y: 3.5, z: -23.0 }, { x: 0, y: 8.2, z: -4.5 }, 7.5, 9),
    ...buildParabolicArc({ x: -5.5, y: 3.2, z: -24.0 }, { x: -15.0, y: 5.8, z: -15.5 }, 6.6, 7),
    ...buildParabolicArc({ x: 5.5, y: 3.2, z: -24.0 }, { x: 15.0, y: 5.8, z: -15.5 }, 6.6, 7),
    ...buildParabolicArc({ x: -13.5, y: 5.8, z: -6.0 }, { x: -5.5, y: 8.2, z: -1.0 }, 8.6, 7),
    ...buildParabolicArc({ x: 13.5, y: 5.8, z: -6.0 }, { x: 5.5, y: 8.2, z: -1.0 }, 8.6, 7),
    ...buildParabolicArc({ x: 0, y: 8.5, z: 7.0 }, { x: 0, y: 14.2, z: 22.5 }, 14.8, 9),
    ...buildSpiralAcorns(0, 28.25, 2.2, 14.2, 18.9, 8),
  ],
  weaponPickups: [
    { id: "sky-smg", weaponId: "smg", x: -3.8, y: 2.0, z: -25.2 },
    { id: "sky-shotgun", weaponId: "shotgun", x: 3.8, y: 2.0, z: -25.2 },
    { id: "sky-rocket", weaponId: "rocket", x: -15.5, y: 4.6, z: -14.5 },
  ],
  agents: [
    {
      id: 0,
      archetype: "patrol",
      name: "Sky Guard West A",
      isBoss: false,
      hp: 100,
      weaponId: "pistol",
      x: -21.5,
      y: 4.6,
      z: -9.0,
      yaw: Math.PI,
      groupId: "sky-west-squad",
      patrolPoints: [
        { x: -21.5, z: -9.0 },
        { x: -21.5, z: -13.0 },
      ],
    },
    {
      id: 1,
      archetype: "patrol",
      name: "Sky Guard West B",
      isBoss: false,
      hp: 100,
      weaponId: "pistol",
      x: -16.5,
      y: 4.6,
      z: -9.0,
      yaw: Math.PI,
      groupId: "sky-west-squad",
      patrolPoints: [
        { x: -16.5, z: -9.0 },
        { x: -16.5, z: -12.5 },
      ],
    },
    {
      id: 2,
      archetype: "patrol",
      name: "Cloud Hub Guard W",
      isBoss: false,
      hp: 100,
      weaponId: "pistol",
      x: -3.8,
      y: 7.0,
      z: 1.5,
      yaw: Math.PI,
      patrolPoints: [
        { x: -3.8, z: 1.5 },
        { x: -3.8, z: -1.5 },
      ],
    },
    {
      id: 3,
      archetype: "patrol",
      name: "Cloud Hub Guard E",
      isBoss: false,
      hp: 100,
      weaponId: "pistol",
      x: 3.8,
      y: 7.0,
      z: 1.5,
      yaw: Math.PI,
      patrolPoints: [
        { x: 3.8, z: 1.5 },
        { x: 3.8, z: -1.5 },
      ],
    },
    {
      id: 4,
      archetype: "smg-operative",
      name: "Spire Operative A",
      isBoss: false,
      hp: 130,
      weaponId: "smg",
      x: -21.5,
      y: 9.8,
      z: 15.5,
      yaw: Math.PI,
      groupId: "sky-nw-squad",
      patrolPoints: [
        { x: -21.5, z: 15.5 },
        { x: -21.5, z: 13.5 },
      ],
    },
    {
      id: 5,
      archetype: "smg-operative",
      name: "Spire Operative B",
      isBoss: false,
      hp: 130,
      weaponId: "smg",
      x: -16.5,
      y: 9.8,
      z: 15.5,
      yaw: Math.PI,
      groupId: "sky-nw-squad",
      patrolPoints: [
        { x: -16.5, z: 15.5 },
        { x: -16.5, z: 13.5 },
      ],
    },
  ],
  trashBins: [
    { id: 0, x: -5.2, y: 2.0, z: -30.5 },
    { id: 1, x: 15.5, y: 4.6, z: -14.5 },
    { id: 2, x: -4.8, y: 13.0, z: 25.0 },
  ],
  propaneTanks: [
    { id: 0, x: -19.0, y: 4.6, z: -7.2 },
    { id: 1, x: 0.0, y: 7.0, z: -2.0 },
    { id: 2, x: -19.0, y: 9.8, z: 14.0 },
    { id: 3, x: 4.2, y: 13.0, z: 26.0 },
  ],
  umbrellas: [
    {
      id: 0,
      x: 0.0,
      y: 2.0,
      z: -24.5,
      canopyY: 2.35,
      radius: 1.55,
      bounceVy: 15.8,
      visualKind: "cloud-pad",
      colorHex: "#f472b6",
    },
    {
      id: 1,
      x: 19.0,
      y: 4.6,
      z: -11.0,
      canopyY: 4.95,
      radius: 1.65,
      bounceVy: 15.8,
      visualKind: "cloud-pad",
      colorHex: "#34d399",
    },
    {
      id: 2,
      x: 0.0,
      y: 7.0,
      z: 5.5,
      canopyY: 7.35,
      radius: 1.55,
      bounceVy: 15.8,
      visualKind: "cloud-pad",
      colorHex: "#a78bfa",
    },
    {
      id: 3,
      x: -19.0,
      y: 9.8,
      z: 19.5,
      canopyY: 10.15,
      radius: 1.55,
      bounceVy: 15.8,
      visualKind: "cloud-pad",
      colorHex: "#f472b6",
    },
    {
      id: 4,
      x: 19.0,
      y: 9.8,
      z: 19.5,
      canopyY: 10.15,
      radius: 1.55,
      bounceVy: 15.8,
      visualKind: "cloud-pad",
      colorHex: "#34d399",
    },
  ],
  oakTrees: [],
  shootTargets: [],
  slideChutes: [],
  bossTank: null,
};

// --- Stage 5: Father's Tank Hangar (Armored Tank Boss Showdown) ---
const FATHERS_TANK_HANGAR: LevelDefinition = {
  id: "fathers-tank-hangar",
  stageNumber: 5,
  title: "Father's Tank Hangar",
  subtitle: "Armored Boss Showdown",
  badge: "STAGE 5 • ARMORED BOSS SHOWDOWN",
  featureChips: ["All 4 Weapons Ready", "3-Phase Boss Tank", "Open Hatch Weak Point"],
  startToast: "DESTROY ALL 4 GREEN TREADS TO POP FATHER'S TANK HATCH!",
  clearEyebrow: "FATHER'S ARMORED TANK DEFEATED",
  pauseTipTitle: "FATHER'S ARMORED TANK BOSS",
  pauseTipColorHex: "#ef4444",
  pauseTipText:
    "All 4 weapons are unlocked! Shoot the 4 glowing green tread pods to stun the tank and pop its top cupola hatch, then recoil-jump onto the hull to blast Father's open hatch through 3 phases!",
  arenaHalfSize: 32,
  arenaPlayLimit: 30.0,
  floorHazard: "solid",
  voidKillY: -99,
  startingWeapons: ["pistol", "smg", "shotgun", "rocket"],
  vaultAutoUnlockAcorns: 99,
  respawnBrownAcornsThreshold: 8,
  theme: {
    biome: "hangar",
    skyHex: "#242c38",
    fogHex: "#2e3542",
    fogStart: 54,
    fogEnd: 128,
    ambientHex: "#323130",
    hemiDiffuseHex: "#e4dccb",
    hemiGroundHex: "#4d4c4a",
    hemiIntensity: 0.74,
    sunDir: [-0.25, -0.92, 0.28],
    sunDiffuseHex: "#ffe6b0",
    sunIntensity: 0.86,
    accentHex: "#ef4444",
  },
  titleCamera: {
    camOffsetX: -2.2,
    camOffsetY: 1.55,
    camOffsetZ: -3.6,
    lookOffsetX: 0.8,
    lookOffsetY: 2.0,
    lookOffsetZ: 24.0,
    fov: 0.88,
  },
  playerSpawn: {
    x: 0,
    y: 0,
    z: -22.0,
    yaw: 0,
    pitch: 0.04,
  },
  solids: [
    {
      id: "hangar-wall-n",
      kind: "hangar-wall",
      minX: -32.5,
      maxX: 32.5,
      minY: 0,
      maxY: 14.0,
      minZ: 30.8,
      maxZ: 32.5,
      colorHex: "#3c4654",
    },
    {
      id: "hangar-wall-s",
      kind: "hangar-wall",
      minX: -32.5,
      maxX: 32.5,
      minY: 0,
      maxY: 14.0,
      minZ: -32.5,
      maxZ: -30.8,
      colorHex: "#3c4654",
    },
    {
      id: "hangar-wall-w",
      kind: "hangar-wall",
      minX: -32.5,
      maxX: -30.8,
      minY: 0,
      maxY: 14.0,
      minZ: -32.5,
      maxZ: 32.5,
      colorHex: "#3c4654",
    },
    {
      id: "hangar-wall-e",
      kind: "hangar-wall",
      minX: 30.8,
      maxX: 32.5,
      minY: 0,
      maxY: 14.0,
      minZ: -32.5,
      maxZ: 32.5,
      colorHex: "#3c4654",
    },
    {
      id: "cover-sw",
      kind: "cover-block",
      minX: -16.5,
      maxX: -12.5,
      minY: 0,
      maxY: 2.2,
      minZ: -16.5,
      maxZ: -13.0,
      colorHex: "#4b5563",
      accentHex: "#facc15",
    },
    {
      id: "cover-se",
      kind: "cover-block",
      minX: 12.5,
      maxX: 16.5,
      minY: 0,
      maxY: 2.2,
      minZ: -16.5,
      maxZ: -13.0,
      colorHex: "#4b5563",
      accentHex: "#facc15",
    },
    {
      id: "cover-nw",
      kind: "cover-block",
      minX: -16.5,
      maxX: -12.5,
      minY: 0,
      maxY: 2.2,
      minZ: 13.0,
      maxZ: 16.5,
      colorHex: "#4b5563",
      accentHex: "#facc15",
    },
    {
      id: "cover-ne",
      kind: "cover-block",
      minX: 12.5,
      maxX: 16.5,
      minY: 0,
      maxY: 2.2,
      minZ: 13.0,
      maxZ: 16.5,
      colorHex: "#4b5563",
      accentHex: "#facc15",
    },
    {
      id: "hangar-mezz-w",
      kind: "catwalk",
      minX: -30.8,
      maxX: -24.5,
      minY: 4.2,
      maxY: 4.7,
      minZ: -8.0,
      maxZ: 8.0,
      colorHex: "#3f4957",
      accentHex: "#facc15",
    },
    {
      id: "hangar-mezz-e",
      kind: "catwalk",
      minX: 24.5,
      maxX: 30.8,
      minY: 4.2,
      maxY: 4.7,
      minZ: -8.0,
      maxZ: 8.0,
      colorHex: "#3f4957",
      accentHex: "#facc15",
    },
    {
      id: "hangar-mezz-n",
      kind: "catwalk",
      minX: -8.0,
      maxX: 8.0,
      minY: 4.2,
      maxY: 4.7,
      minZ: 24.5,
      maxZ: 30.8,
      colorHex: "#3f4957",
      accentHex: "#facc15",
    },
  ],
  goldenAcorns: [
    {
      id: 0,
      name: "West Mezzanine Stash",
      x: -27.5,
      y: 5.9,
      z: 0.0,
      vaultProtected: false,
      lockKind: "none",
    },
    {
      id: 1,
      name: "East Mezzanine Stash",
      x: 27.5,
      y: 5.9,
      z: 0.0,
      vaultProtected: false,
      lockKind: "none",
    },
    {
      id: 2,
      name: "North Catwalk Trophy",
      x: 0.0,
      y: 5.9,
      z: 27.5,
      vaultProtected: false,
      lockKind: "none",
    },
    {
      id: 3,
      name: "Tank Phase 1 Core",
      x: -4.5,
      y: 2.0,
      z: 0.0,
      vaultProtected: false,
      lockKind: "boss-phase",
      lockPhase: 1,
    },
    {
      id: 4,
      name: "Tank Phase 2 Core",
      x: 4.5,
      y: 2.0,
      z: 0.0,
      vaultProtected: false,
      lockKind: "boss-phase",
      lockPhase: 2,
    },
    {
      id: 5,
      name: "Father's Golden Crown",
      x: 0.0,
      y: 2.6,
      z: 0.0,
      vaultProtected: false,
      lockKind: "boss-phase",
      lockPhase: 3,
    },
  ],
  brownAcorns: buildRingAcorns(0, 0, 24.5, 0.85, 24),
  weaponPickups: [],
  agents: [
    {
      id: 0,
      archetype: "patrol",
      name: "Hangar Guard W",
      isBoss: false,
      hp: 100,
      weaponId: "pistol",
      x: -20.0,
      y: 0,
      z: -18.0,
      yaw: 0,
      patrolPoints: [
        { x: -20.0, z: -18.0 },
        { x: -20.0, z: -11.0 },
      ],
    },
    {
      id: 1,
      archetype: "patrol",
      name: "Hangar Guard E",
      isBoss: false,
      hp: 100,
      weaponId: "pistol",
      x: 20.0,
      y: 0,
      z: -18.0,
      yaw: 0,
      patrolPoints: [
        { x: 20.0, z: -18.0 },
        { x: 20.0, z: -11.0 },
      ],
    },
  ],
  trashBins: [
    { id: 0, x: -24.0, y: 0, z: -24.0 },
    { id: 1, x: 24.0, y: 0, z: -24.0 },
    { id: 2, x: -24.0, y: 0, z: 24.0 },
    { id: 3, x: 24.0, y: 0, z: 24.0 },
  ],
  propaneTanks: [
    { id: 0, x: -11.5, y: 0, z: -6.5 },
    { id: 1, x: 11.5, y: 0, z: -6.5 },
    { id: 2, x: -11.5, y: 0, z: 6.5 },
    { id: 3, x: 11.5, y: 0, z: 6.5 },
    { id: 4, x: 0.0, y: 0, z: -14.5 },
    { id: 5, x: 0.0, y: 0, z: 14.5 },
  ],
  umbrellas: [
    {
      id: 0,
      x: -21.0,
      y: 0,
      z: 0.0,
      canopyY: 0.35,
      radius: 1.45,
      bounceVy: 15.2,
      visualKind: "bounce-pad",
      colorHex: "#facc15",
    },
    {
      id: 1,
      x: 21.0,
      y: 0,
      z: 0.0,
      canopyY: 0.35,
      radius: 1.45,
      bounceVy: 15.2,
      visualKind: "bounce-pad",
      colorHex: "#facc15",
    },
    {
      id: 2,
      x: 0.0,
      y: 0,
      z: -18.5,
      canopyY: 0.35,
      radius: 1.45,
      bounceVy: 15.2,
      visualKind: "bounce-pad",
      colorHex: "#facc15",
    },
    {
      id: 3,
      x: 0.0,
      y: 0,
      z: 21.0,
      canopyY: 0.35,
      radius: 1.45,
      bounceVy: 15.2,
      visualKind: "bounce-pad",
      colorHex: "#facc15",
    },
  ],
  oakTrees: [],
  shootTargets: [],
  slideChutes: [],
  movingPlatforms: [],
  bossTank: {
    name: "FATHER'S ARMORED TANK",
    centerX: 0,
    centerZ: 0,
    orbitRadius: 9.5,
    initialAngle: Math.PI * 0.5,
    hullLength: 4.4,
    hullWidth: 2.8,
    hullTopY: 1.65,
    turretTopY: 2.25,
    treadHpByPhase: [25, 30, 35],
    hatchHpByPhase: [100, 115, 130],
    stunDurationSec: 8.5,
    reinforcementSpawns: [
      {
        id: 2,
        archetype: "smg-operative",
        name: "Tank Escort NW",
        isBoss: false,
        hp: 115,
        weaponId: "smg",
        x: -22.0,
        y: 0,
        z: 14.0,
        yaw: Math.PI,
        patrolPoints: [
          { x: -22.0, z: 14.0 },
          { x: -18.5, z: 14.0 },
        ],
      },
      {
        id: 3,
        archetype: "smg-operative",
        name: "Tank Escort NE",
        isBoss: false,
        hp: 115,
        weaponId: "smg",
        x: 22.0,
        y: 0,
        z: 14.0,
        yaw: Math.PI,
        patrolPoints: [
          { x: 22.0, z: 14.0 },
          { x: 18.5, z: 14.0 },
        ],
      },
      {
        id: 4,
        archetype: "smg-operative",
        name: "Tank Escort SW",
        isBoss: false,
        hp: 115,
        weaponId: "smg",
        x: -22.0,
        y: 0,
        z: -10.0,
        yaw: 0,
        patrolPoints: [
          { x: -22.0, z: -10.0 },
          { x: -18.5, z: -10.0 },
        ],
      },
      {
        id: 5,
        archetype: "smg-operative",
        name: "Tank Escort SE",
        isBoss: false,
        hp: 115,
        weaponId: "smg",
        x: 22.0,
        y: 0,
        z: -10.0,
        yaw: 0,
        patrolPoints: [
          { x: 22.0, z: -10.0 },
          { x: 18.5, z: -10.0 },
        ],
      },
    ],
  },
};

export const LEVEL_DEFINITIONS: Readonly<Record<LevelId, LevelDefinition>> = {
  "cookout-cul-de-sac": COOKOUT_CUL_DE_SAC,
  "secret-bunker": SECRET_BUNKER,
  "splash-zone": SPLASH_ZONE,
  "platforms-in-the-sky": PLATFORMS_IN_THE_SKY,
  "fathers-tank-hangar": FATHERS_TANK_HANGAR,
};

export function isLevelId(value: unknown): value is LevelId {
  return typeof value === "string" && (LEVEL_ORDER as readonly string[]).includes(value);
}

export function getLevelDefinition(levelId: LevelId): LevelDefinition {
  return LEVEL_DEFINITIONS[levelId];
}

export function getNextLevelId(levelId: LevelId): LevelId | null {
  const idx = LEVEL_ORDER.indexOf(levelId);
  if (idx < 0 || idx >= LEVEL_ORDER.length - 1) {
    return null;
  }
  return LEVEL_ORDER[idx + 1] ?? null;
}

export function createEmptyProgressMap(): SquirrelProgressMap {
  return {
    "cookout-cul-de-sac": {
      bestGoldenAcorns: 0,
      cleared: false,
      bestClearTimeSec: null,
      bestRank: null,
    },
    "secret-bunker": {
      bestGoldenAcorns: 0,
      cleared: false,
      bestClearTimeSec: null,
      bestRank: null,
    },
    "splash-zone": {
      bestGoldenAcorns: 0,
      cleared: false,
      bestClearTimeSec: null,
      bestRank: null,
    },
    "platforms-in-the-sky": {
      bestGoldenAcorns: 0,
      cleared: false,
      bestClearTimeSec: null,
      bestRank: null,
    },
    "fathers-tank-hangar": {
      bestGoldenAcorns: 0,
      cleared: false,
      bestClearTimeSec: null,
      bestRank: null,
    },
  };
}

export function loadLevelProgress(storage?: StorageLike | null): SquirrelProgressMap {
  const result = createEmptyProgressMap();
  const parsed = readStorageJson(PROGRESS_STORAGE_KEY, storage);
  if (!parsed || typeof parsed !== "object") {
    return result;
  }
  const rawMap = parsed as Partial<Record<LevelId, unknown>>;
  for (const id of LEVEL_ORDER) {
    const entry = rawMap[id];
    if (!entry || typeof entry !== "object") {
      continue;
    }
    const obj = entry as Partial<Record<keyof LevelProgressRecord, unknown>>;
    const maxAcorns = LEVEL_DEFINITIONS[id].goldenAcorns.length;
    const bestGoldenAcorns = Math.min(maxAcorns, sanitizeMinInt(obj.bestGoldenAcorns, 0));
    const cleared = obj.cleared === true;
    const rawTime = obj.bestClearTimeSec;
    const bestClearTimeSec =
      typeof rawTime === "number" && Number.isFinite(rawTime) && rawTime > 0
        ? Math.round(rawTime * 10) / 10
        : null;
    const bestRank = isSavedRank(obj.bestRank) ? obj.bestRank : null;
    result[id] = {
      bestGoldenAcorns,
      cleared,
      bestClearTimeSec: cleared ? bestClearTimeSec : null,
      bestRank: cleared ? bestRank : null,
    };
  }
  return result;
}

export function recordLevelProgress(
  levelId: LevelId,
  goldenAcorns: number,
  cleared: boolean,
  elapsedSec: number,
  rank: SavedRank | null,
  storage?: StorageLike | null,
): SquirrelProgressMap {
  const existing = loadLevelProgress(storage);
  const prev = existing[levelId];
  const maxAcorns = LEVEL_DEFINITIONS[levelId].goldenAcorns.length;
  const clampedAcorns = Math.min(maxAcorns, sanitizeMinInt(goldenAcorns, 0));
  const nextBestAcorns = Math.max(prev.bestGoldenAcorns, clampedAcorns);
  const nextCleared = prev.cleared || cleared;

  let nextBestTime = prev.bestClearTimeSec;
  if (cleared && Number.isFinite(elapsedSec) && elapsedSec > 0) {
    const rounded = Math.max(0.1, Math.round(elapsedSec * 10) / 10);
    nextBestTime = nextBestTime === null ? rounded : Math.min(nextBestTime, rounded);
  }

  let nextBestRank = prev.bestRank;
  if (cleared && rank !== null) {
    if (nextBestRank === null || RANK_PRIORITY[rank] > RANK_PRIORITY[nextBestRank]) {
      nextBestRank = rank;
    }
  }

  const changed =
    nextBestAcorns !== prev.bestGoldenAcorns ||
    nextCleared !== prev.cleared ||
    nextBestTime !== prev.bestClearTimeSec ||
    nextBestRank !== prev.bestRank;

  if (!changed) {
    return existing;
  }

  const nextMap: SquirrelProgressMap = {
    ...existing,
    [levelId]: {
      bestGoldenAcorns: nextBestAcorns,
      cleared: nextCleared,
      bestClearTimeSec: nextBestTime,
      bestRank: nextBestRank,
    },
  };
  writeStorageJson(PROGRESS_STORAGE_KEY, nextMap, storage);
  return nextMap;
}
