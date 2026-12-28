import {
  ISLAND_BOUNDARY_RADIUS,
  OBELISK_PLATEAU_Y,
  OBELISK_POS,
  PLAYER_SPAWN,
  REX_CLEARING_POS,
  WATER_Y,
} from "./constants.ts";
import type {
  BiomeId,
  DinoSpawnSpec,
  ResourceNodeKind,
  ResourceNodeSpec,
  SupplyBeaconPadSpec,
} from "./types.ts";

export interface FieldJournalSpec {
  readonly id: string;
  readonly title: string;
  readonly author: string;
  readonly excerpt: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
}

export const FIELD_JOURNALS: readonly FieldJournalSpec[] = [
  {
    id: "note-clara-beach",
    title: "Clara's Beach Journal",
    author: "Dr. Clara Vance",
    excerpt:
      "I woke beneath a glowing wrist codex on golden sand. Gentle Dodos will eat Sweetberries straight from your hand—start small before challenging the jungle.",
    x: 24,
    z: -60,
    yaw: -0.6,
  },
  {
    id: "note-finch-sedative",
    title: "Finch's Sedative Formula",
    author: "Prof. Alistair Finch",
    excerpt:
      "Crush three Drowsyberries with Spoiled Meat inside a Mortar & Pestle. The resulting Sedative keeps even fierce beasts asleep long enough to earn their loyalty.",
    x: -26,
    z: -22,
    yaw: 0.8,
  },
  {
    id: "note-kira-raptors",
    title: "Kira's Raptor Pack",
    author: "Kira Sato",
    excerpt:
      "A single survivor is prey, yet a disciplined pack turns the tide. Hold the Whistle Wheel to send your beasts onto a target or guard a ridge.",
    x: 30,
    z: 14,
    yaw: -1.2,
  },
  {
    id: "note-clara-flyers",
    title: "Clara's Sky Flyers",
    author: "Dr. Clara Vance",
    excerpt:
      "Pteranodons ride the coastal thermals while Ankylosaurs shatter highland gold-veined metal ore. Mind the cavern northwest of the ridge—something glows inside.",
    x: -18,
    z: 42,
    yaw: 0.4,
  },
  {
    id: "note-finch-obelisk",
    title: "Finch's Obelisk Warning",
    author: "Prof. Alistair Finch",
    excerpt:
      "Three Artifacts awaken the Green Obelisk's guardian. Bring forged Flak, a Pike, and your strongest companions before invoking the Ascension trial.",
    x: 16,
    z: 58,
    yaw: -2.1,
  },
];

export const ARTIFACT_CAVE_SPEC = {
  entranceX: -44,
  entranceZ: 42,
  pedestalX: -52,
  pedestalZ: 50,
  interiorRadius: 9.5,
  artifactRespawnSeconds: 90,
} as const;

export const SUPPLY_BEACON_PADS: readonly SupplyBeaconPadSpec[] = [
  { id: "beacon-pad-1", x: 34, z: -16, tier: "green" },
  { id: "beacon-pad-2", x: -36, z: 22, tier: "blue" },
  { id: "beacon-pad-3", x: 38, z: 36, tier: "gold" },
];

export const DISTANT_OBELISKS: readonly {
  readonly id: "red" | "blue";
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly colorHex: string;
}[] = [
  { id: "red", x: -148, y: 8, z: -112, colorHex: "#FF4A42" },
  { id: "blue", x: -136, y: 12, z: 126, colorHex: "#4FE8FF" },
];

export const ISLAND_MAP_BOUNDS = { min: -110, max: 110 } as const;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Centerline Z coordinate of the Emerald Jungle turquoise river at a given X.
 */
export function sampleRiverCenterZ(x: number): number {
  return -8 + 8 * Math.sin(x * 0.045);
}

/**
 * Organic island coastline radius (meters from origin) for a given polar angle.
 */
export function sampleCoastRadius(x: number, z: number): number {
  const angle = Math.atan2(z, x);
  return 92 + 4.8 * Math.sin(angle * 3 + 0.4) + 3.2 * Math.cos(angle * 5 - 0.7);
}

/**
 * Deterministic continuous island heightfield (`x, z ∈ [-110, 110]`, `WATER_Y = 0`).
 * - South Beach cove around `(0, -66)` sits at gentle golden sand (`y ≈ 1.8m`), sloping into wadeable shallows.
 * - Outer coastal shelf deepens smoothly to `-5.5m` for underwater diving, Silica Pearls & Megalodons.
 * - Emerald Jungle hosts a shallow turquoise river (`y ≈ -0.32m`).
 * - Highland Ridge climbs smoothly to `y ∈ [5.5, 13.5]`, with a scenic Rex clearing at `(0, 30)`.
 * - Obelisk Plateau forms a flat ancient terrace at `(0, 68)` (`y = 14.5m`).
 */
export function sampleTerrainHeight(x: number, z: number): number {
  const distFromCenter = Math.hypot(x, z);
  const coastRadius = sampleCoastRadius(x, z);

  // Smooth coastal falloff into deep ocean seabed (-5.5m beyond outer coastal shelf)
  const coastFactor = 1 - smoothstep(coastRadius - 14, coastRadius + 2, distFromCenter);
  const shelfDepth = smoothstep(coastRadius - 8, coastRadius + 6, distFromCenter);
  const seabed = -2.6 - 2.9 * shelfDepth;

  // Base south-to-north elevation ramp: gentle coastal & river lowlands, climbing north to highlands
  const northProgress = smoothstep(-16, 60, z);
  const midSlope = smoothstep(-66, -12, z);
  let inlandHeight = 1.6 + midSlope * 1.6 + northProgress * 9.8;

  // Gentle organic meadow undulation (kept smooth so every hill is climbable)
  const hills =
    1.15 * Math.sin(x * 0.055 + 0.5) * Math.cos(z * 0.05 - 0.3) +
    0.55 * Math.sin((x + z) * 0.085) +
    0.35 * Math.cos(x * 0.11 - z * 0.09);
  inlandHeight += hills * (0.35 + 0.65 * northProgress);

  // Flatten South Beach starter cove around (0, -66) so campfires & huts place smoothly
  const spawnDist = Math.hypot(x - PLAYER_SPAWN.x, z - PLAYER_SPAWN.z);
  const spawnFlat = 1 - smoothstep(10, 22, spawnDist);
  inlandHeight = inlandHeight * (1 - spawnFlat) + 1.85 * spawnFlat;

  // Gently carve the winding Emerald Jungle turquoise river (wadeable at y ≈ -0.32m)
  const riverZ = sampleRiverCenterZ(x);
  const riverDist = Math.abs(z - riverZ);
  const riverChannel = 1 - smoothstep(3.2, 12.0, riverDist);
  const riverLandMask = 1 - smoothstep(72, 88, Math.abs(x));
  const riverStrength = riverChannel * riverLandMask;
  inlandHeight = inlandHeight * (1 - riverStrength) + -0.32 * riverStrength;

  // Flatten T-Rex central highland clearing around (0, 30)
  const rexDist = Math.hypot(x - REX_CLEARING_POS.x, z - REX_CLEARING_POS.z);
  const rexFlat = 1 - smoothstep(9, 20, rexDist);
  inlandHeight = inlandHeight * (1 - rexFlat) + 9.2 * rexFlat;

  // Flatten each Supply Beacon pad slightly so beacons land cleanly
  for (const pad of SUPPLY_BEACON_PADS) {
    const padDist = Math.hypot(x - pad.x, z - pad.z);
    if (padDist < 12) {
      const padFlat = 1 - smoothstep(5, 12, padDist);
      const padTarget = pad.z < 0 ? 3.2 : pad.z < 30 ? 8.2 : 10.4;
      inlandHeight = inlandHeight * (1 - padFlat) + padTarget * padFlat;
    }
  }

  // Blend inland island with surrounding ocean
  let height = seabed + (inlandHeight - seabed) * coastFactor;

  // Raise flat Obelisk Plateau terrace at (0, 68) to exact OBELISK_PLATEAU_Y = 14.5m
  const obeliskDist = Math.hypot(x - OBELISK_POS.x, z - OBELISK_POS.z);
  const obeliskFlat = 1 - smoothstep(13, 30, obeliskDist);
  height = height * (1 - obeliskFlat) + OBELISK_PLATEAU_Y * obeliskFlat;

  return height;
}

/**
 * Estimates local terrain slope magnitude (|dy/dx| + |dy/dz| / sqrt(2)) via finite differences.
 */
export function sampleTerrainSlope(x: number, z: number): number {
  const eps = 1.0;
  const hx = (sampleTerrainHeight(x + eps, z) - sampleTerrainHeight(x - eps, z)) / (2 * eps);
  const hz = (sampleTerrainHeight(x, z + eps) - sampleTerrainHeight(x, z - eps)) / (2 * eps);
  return Math.hypot(hx, hz);
}

/**
 * Classifies world `(x, z)` into one of the 4 island biomes.
 */
export function sampleBiome(x: number, z: number): BiomeId {
  if (z >= 52 && Math.abs(x) <= 24) {
    return "obelisk-plateau";
  }
  if (z < -30) {
    return "south-beach";
  }
  if (z < 16) {
    return "emerald-jungle";
  }
  return "highland-ridge";
}

/**
 * Returns true when terrain lies beneath the wadeable water line (`WATER_Y - 0.05`).
 */
export function isWaterAt(x: number, z: number): boolean {
  return sampleTerrainHeight(x, z) < WATER_Y - 0.05;
}

/**
 * Soft swim-back boundary keeping players and dinos within `ISLAND_BOUNDARY_RADIUS` (96m).
 */
export function computeIslandBoundaryPush(
  x: number,
  z: number,
): { readonly x: number; readonly z: number; readonly hitBoundary: boolean } {
  if (!Number.isFinite(x) || !Number.isFinite(z)) {
    return { x: 0, z: 0, hitBoundary: true };
  }
  const dist = Math.hypot(x, z);
  if (!Number.isFinite(dist)) {
    return { x: 0, z: 0, hitBoundary: true };
  }
  if (dist <= ISLAND_BOUNDARY_RADIUS || dist === 0) {
    return { x, z, hitBoundary: false };
  }
  const scale = ISLAND_BOUNDARY_RADIUS / dist;
  return {
    x: x * scale,
    z: z * scale,
    hitBoundary: true,
  };
}

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TITLE_CAMERA_A = { x: 3.8, z: -69.5 } as const;
const TITLE_CAMERA_B = { x: -14, z: -74 } as const;
const FOREGROUND_SCAN_CAMERAS: readonly (readonly [number, number])[] = [
  [-15.5, -71],
  [0, -64],
];

const CAVE_CORRIDOR_DX = ARTIFACT_CAVE_SPEC.pedestalX - ARTIFACT_CAVE_SPEC.entranceX;
const CAVE_CORRIDOR_DZ = ARTIFACT_CAVE_SPEC.pedestalZ - ARTIFACT_CAVE_SPEC.entranceZ;
const CAVE_CORRIDOR_LEN_SQ =
  CAVE_CORRIDOR_DX * CAVE_CORRIDOR_DX + CAVE_CORRIDOR_DZ * CAVE_CORRIDOR_DZ || 1;

function isInsideArtifactCaveCorridor(x: number, z: number, radius: number): boolean {
  const tSeg = clamp01(
    ((x - ARTIFACT_CAVE_SPEC.entranceX) * CAVE_CORRIDOR_DX +
      (z - ARTIFACT_CAVE_SPEC.entranceZ) * CAVE_CORRIDOR_DZ) /
      CAVE_CORRIDOR_LEN_SQ,
  );
  const dx = x - (ARTIFACT_CAVE_SPEC.entranceX + CAVE_CORRIDOR_DX * tSeg);
  const dz = z - (ARTIFACT_CAVE_SPEC.entranceZ + CAVE_CORRIDOR_DZ * tSeg);
  return dx * dx + dz * dz < radius * radius;
}

/**
 * Returns the horizontal solid collision radius (in meters) for a harvestable resource node.
 * Differentiates coastal South Beach palms from thicker inland jungle hardwood trunks.
 */
export function getResourceColliderRadius(
  kind: ResourceNodeKind,
  x: number,
  z: number,
  scale: number,
): number {
  switch (kind) {
    case "boulder":
    case "metal-node":
      return 0.95 * scale;
    case "palm-tree":
      return (sampleBiome(x, z) === "south-beach" ? 0.46 : 0.76) * scale;
    case "berry-bush":
    case "beach-stone":
    case "silica-pearl":
      return 0;
  }
}

/**
 * Returns true if (x, z) falls inside the Title camera -> Green Obelisk sightline corridors
 * (Ray A from (3.8, -69.5) or Ray B from (-14, -74) toward OBELISK_POS (0, 68)).
 */
export function isBlockingTitleSightline(
  x: number,
  z: number,
  halfWidthA = 3.8,
  halfWidthB = 2.8,
): boolean {
  if (z < -70 || z > 22) {
    return false;
  }
  const rayAX = TITLE_CAMERA_A.x * ((OBELISK_POS.z - z) / (OBELISK_POS.z - TITLE_CAMERA_A.z));
  if (Math.abs(x - rayAX) < halfWidthA) {
    return true;
  }
  if (z < -34) {
    const rayBX = TITLE_CAMERA_B.x * ((OBELISK_POS.z - z) / (OBELISK_POS.z - TITLE_CAMERA_B.z));
    if (Math.abs(x - rayBX) < halfWidthB) {
      return true;
    }
  }
  return false;
}

function isInReservedClearing(x: number, z: number, kind: ResourceNodeKind): boolean {
  const spawnDist = Math.hypot(x - PLAYER_SPAWN.x, z - PLAYER_SPAWN.z);
  const spawnRadius = kind === "boulder" ? 14 : kind === "palm-tree" ? 10.5 : 8.5;
  if (spawnDist < spawnRadius) {
    return true;
  }
  const obeliskDist = Math.hypot(x - OBELISK_POS.x, z - OBELISK_POS.z);
  if (obeliskDist < 17) {
    return true;
  }
  const rexDist = Math.hypot(x - REX_CLEARING_POS.x, z - REX_CLEARING_POS.z);
  if (rexDist < 12.5) {
    return true;
  }
  for (const pad of SUPPLY_BEACON_PADS) {
    if (Math.hypot(x - pad.x, z - pad.z) < 7.5) {
      return true;
    }
  }
  for (const journal of FIELD_JOURNALS) {
    if (Math.hypot(x - journal.x, z - journal.z) < 4.5) {
      return true;
    }
  }
  if (Math.hypot(x - ARTIFACT_CAVE_SPEC.entranceX, z - ARTIFACT_CAVE_SPEC.entranceZ) < 7.5) {
    return true;
  }
  if (
    Math.hypot(x - ARTIFACT_CAVE_SPEC.pedestalX, z - ARTIFACT_CAVE_SPEC.pedestalZ) <
    ARTIFACT_CAVE_SPEC.interiorRadius
  ) {
    return true;
  }
  if ((kind === "palm-tree" || kind === "boulder") && isInsideArtifactCaveCorridor(x, z, 9.0)) {
    return true;
  }
  if (kind === "palm-tree") {
    // Preserve clear Title camera -> Green Obelisk sightline rays and spawn-north corridor
    if (
      isBlockingTitleSightline(x, z, 4.0, 3.0) ||
      (Math.abs(x) < 4.5 && z > PLAYER_SPAWN.z && z < -34)
    ) {
      return true;
    }
    for (const [camX, camZ] of FOREGROUND_SCAN_CAMERAS) {
      if (Math.hypot(x - camX, z - camZ) < 6.0) {
        return true;
      }
    }
  } else if (kind === "boulder") {
    for (const [camX, camZ] of FOREGROUND_SCAN_CAMERAS) {
      if (Math.hypot(x - camX, z - camZ) < 8.0) {
        return true;
      }
    }
  }
  return false;
}

function getNodeMaxHp(kind: ResourceNodeKind): number {
  switch (kind) {
    case "palm-tree":
      return 70;
    case "boulder":
      return 85;
    case "berry-bush":
      return 25;
    case "beach-stone":
      return 15;
    case "metal-node":
      return 115;
    case "silica-pearl":
      return 20;
  }
}

/**
 * Generates deterministic resource nodes across all 4 biomes & coastal seabed:
 * ~140 harvestable trees (~50 coastal South Beach palms + ~90 inland jungle hardwoods),
 * ~48 boulders, ~34 berry bushes, ~18 beach stones, ~12 Highland metal nodes,
 * and ~10 underwater seabed silica-pearl clams, plus curated starter nodes around South Beach.
 */
export function generateInitialResourceNodes(): readonly ResourceNodeSpec[] {
  const rng = createSeededRng(0x41524b31);
  const nodes: ResourceNodeSpec[] = [];
  let nextIdx = 1;

  const tryAddNode = (
    kind: ResourceNodeKind,
    rawX: number,
    rawZ: number,
    scale: number,
    yaw: number,
    minSpacing: number,
    ignoreClearings = false,
  ): boolean => {
    const x = Math.round(rawX * 100) / 100;
    const z = Math.round(rawZ * 100) / 100;
    const y = sampleTerrainHeight(x, z);
    if (kind === "silica-pearl") {
      if (y > -0.9 || Math.hypot(x, z) > ISLAND_BOUNDARY_RADIUS - 2) {
        return false;
      }
    } else if (kind === "metal-node") {
      if (y < 5.0) {
        return false;
      }
    } else {
      const minY = kind === "beach-stone" ? 0.05 : 0.35;
      if (y < minY) {
        return false;
      }
    }
    if (!ignoreClearings && isInReservedClearing(x, z, kind)) {
      return false;
    }
    for (const existing of nodes) {
      if (Math.hypot(existing.x - x, existing.z - z) < minSpacing) {
        return false;
      }
    }
    nodes.push({
      id: `${kind}-${String(nextIdx)}`,
      kind,
      x,
      y: Math.round(y * 100) / 100,
      z,
      yaw: Math.round(yaw * 1000) / 1000,
      scale: Math.round(scale * 100) / 100,
      maxHp: getNodeMaxHp(kind),
    });
    nextIdx += 1;
    return true;
  };

  // Curated starter South Beach cluster framing the opening vista without blocking sightlines
  const starterNodes: readonly { kind: ResourceNodeKind; x: number; z: number; scale: number }[] = [
    { kind: "beach-stone", x: -5.5, z: -58.5, scale: 1.0 },
    { kind: "beach-stone", x: 6.2, z: -60.0, scale: 1.05 },
    { kind: "beach-stone", x: 9.5, z: -67.0, scale: 0.95 },
    { kind: "berry-bush", x: -7.8, z: -61.5, scale: 1.05 },
    { kind: "berry-bush", x: 8.5, z: -57.0, scale: 1.0 },
    { kind: "palm-tree", x: -16.6, z: -56.0, scale: 1.05 },
    { kind: "palm-tree", x: 13.0, z: -55.0, scale: 1.0 },
    { kind: "palm-tree", x: -19.5, z: -65.5, scale: 0.95 },
    { kind: "boulder", x: -14.0, z: -48.0, scale: 1.1 },
    { kind: "boulder", x: 16.5, z: -47.0, scale: 1.05 },
  ];

  for (const starter of starterNodes) {
    tryAddNode(starter.kind, starter.x, starter.z, starter.scale, rng() * Math.PI * 2, 2.2, true);
  }

  const scatter = (
    kind: ResourceNodeKind,
    targetCount: number,
    zMin: number,
    zMax: number,
    minSpacing: number,
    scaleMin: number,
    scaleMax: number,
  ): void => {
    let added = 0;
    let attempts = 0;
    while (added < targetCount && attempts < targetCount * 35) {
      attempts += 1;
      const x = (rng() * 2 - 1) * 84;
      const z = zMin + rng() * (zMax - zMin);
      if (Math.hypot(x, z) > 84) {
        continue;
      }
      const scale = scaleMin + rng() * (scaleMax - scaleMin);
      if (tryAddNode(kind, x, z, scale, rng() * Math.PI * 2, minSpacing)) {
        added += 1;
      }
    }
  };

  // Palm trees: South Beach + Emerald Jungle + Highland fringes (total ~55)
  scatter("palm-tree", 18, -74, -30, 5.2, 0.88, 1.18);
  scatter("palm-tree", 24, -30, 18, 5.2, 0.9, 1.22);
  scatter("palm-tree", 10, 18, 48, 6.0, 0.85, 1.12);

  // Flint-rich boulders: Jungle + Highlands + Beach outcrops (total ~28)
  scatter("boulder", 6, -68, -28, 5.5, 0.85, 1.25);
  scatter("boulder", 10, -28, 18, 5.5, 0.9, 1.3);
  scatter("boulder", 10, 18, 56, 5.5, 0.95, 1.35);

  // Berry bushes: Lush across beach & jungle + highland meadows (total ~34)
  scatter("berry-bush", 12, -72, -30, 4.0, 0.85, 1.15);
  scatter("berry-bush", 14, -30, 18, 4.0, 0.9, 1.2);
  scatter("berry-bush", 6, 18, 46, 4.5, 0.85, 1.15);

  // Beach stones along south shore & riverbanks (total ~18)
  scatter("beach-stone", 10, -80, -34, 3.6, 0.85, 1.2);
  scatter("beach-stone", 5, -24, 10, 4.0, 0.85, 1.2);

  // Highland Ridge gold-veined metal nodes (curated outcrops + scattered clusters, total ~12)
  const curatedMetalNodes: readonly { x: number; z: number; scale: number }[] = [
    { x: 20, z: 34, scale: 1.15 },
    { x: -24, z: 34, scale: 1.2 },
    { x: 26, z: 46, scale: 1.1 },
    { x: -30, z: 48, scale: 1.25 },
  ];
  for (const metal of curatedMetalNodes) {
    tryAddNode("metal-node", metal.x, metal.z, metal.scale, rng() * Math.PI * 2, 4.5);
  }
  scatter("metal-node", 8, 18, 56, 5.0, 0.95, 1.3);

  // Coastal underwater seabed silica-pearl clams (10 seabed nodes, sampleTerrainHeight <= -0.9)
  const pearlAngles: readonly number[] = [
    -1.68, -1.46, -1.18, -0.82, -0.45, -2.02, -2.38, -2.72, 0.28, 2.75,
  ];
  for (const angle of pearlAngles) {
    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);
    const coastR = sampleCoastRadius(dirX * 50, dirZ * 50);
    for (let offset = -2; offset <= 8; offset += 1) {
      const radius = Math.min(ISLAND_BOUNDARY_RADIUS - 2.5, coastR + offset);
      const px = dirX * radius;
      const pz = dirZ * radius;
      if (tryAddNode("silica-pearl", px, pz, 0.9 + rng() * 0.25, rng() * Math.PI * 2, 3.0, true)) {
        break;
      }
    }
  }

  // Unified harvestable groves (promoted from decorative groves into solid, collidable ResourceNodes)
  const groveRng = createSeededRng(0x47524f56);

  // 1. Coastal South Beach palm groves (+32 target harvestable palms strictly inside z ∈ [-68, -31])
  const coastalPalmClusters: readonly (readonly [number, number, number])[] = [
    [-48, -52, 8],
    [-34, -56, 7.5],
    [-24, -48, 7],
    [18, -56, 7.5],
    [32, -52, 8],
    [48, -48, 8],
    [-60, -45, 7],
    [58, -46, 7],
    [-14, -46, 6.5],
    [12, -46, 6.5],
    [-38, -38, 7.5],
    [38, -38, 7.5],
  ];
  const targetCoastalPalms = 32;
  let addedCoastalPalms = 0;
  let groveAttempts = 0;
  while (addedCoastalPalms < targetCoastalPalms && groveAttempts < targetCoastalPalms * 48) {
    groveAttempts += 1;
    const cluster = coastalPalmClusters[Math.floor(groveRng() * coastalPalmClusters.length)];
    const cx = cluster?.[0] ?? 24;
    const cz = cluster?.[1] ?? -52;
    const rad = cluster?.[2] ?? 7.5;
    const angle = groveRng() * Math.PI * 2;
    const dist = Math.sqrt(groveRng()) * rad;
    const x = cx + Math.cos(angle) * dist;
    const z = cz + Math.sin(angle) * dist;
    if (z < -68 || z > -31 || Math.hypot(x, z) > 84) {
      continue;
    }
    if (sampleTerrainHeight(x, z) <= 0.6) {
      continue;
    }
    const scale = 0.85 + groveRng() * 0.5;
    if (tryAddNode("palm-tree", x, z, scale, groveRng() * Math.PI * 2, 3.8, false)) {
      addedCoastalPalms += 1;
    }
  }

  // 2. Inland rainforest jungle hardwood groves (+58 target harvestable trees strictly inside z ∈ [-29.5, 62])
  const inlandJungleClusters: readonly (readonly [number, number, number])[] = [
    [-32, -22, 13],
    [30, -22, 14],
    [-52, -16, 12],
    [48, -14, 13],
    [-20, -20, 10],
    [18, -18, 10],
    [-46, 8, 14],
    [46, 10, 14],
    [-24, 10, 12],
    [24, 12, 12],
    [-34, 34, 13],
    [36, 30, 14],
    [-22, 54, 11],
    [22, 56, 12],
    [-56, 26, 11],
    [54, 28, 12],
  ];
  const targetInlandJungle = 58;
  let addedInlandJungle = 0;
  groveAttempts = 0;
  while (addedInlandJungle < targetInlandJungle && groveAttempts < targetInlandJungle * 36) {
    groveAttempts += 1;
    let x: number;
    let z: number;
    if (groveRng() < 0.78) {
      const cluster = inlandJungleClusters[Math.floor(groveRng() * inlandJungleClusters.length)];
      const cx = cluster?.[0] ?? 0;
      const cz = cluster?.[1] ?? 0;
      const rad = cluster?.[2] ?? 12;
      const angle = groveRng() * Math.PI * 2;
      const dist = Math.sqrt(groveRng()) * rad;
      x = cx + Math.cos(angle) * dist;
      z = cz + Math.sin(angle) * dist;
    } else {
      x = (groveRng() * 2 - 1) * 80;
      z = -29.5 + groveRng() * 91.5;
    }
    if (z < -29.5 || z > 62 || Math.hypot(x, z) > 84) {
      continue;
    }
    if (sampleTerrainHeight(x, z) < 1.2) {
      continue;
    }
    const scale = 0.85 + groveRng() * 0.6;
    if (tryAddNode("palm-tree", x, z, scale, groveRng() * Math.PI * 2, 4.8, false)) {
      addedInlandJungle += 1;
    }
  }

  // 3. Riverbank & highland cliff outcrop boulders (+20 target harvestable boulders)
  const boulderOutcropRegions: readonly (readonly [number, number, number])[] = [
    [-42, -12, 10],
    [-18, -16, 9],
    [20, -14, 9],
    [44, -8, 10],
    [-32, 4, 10],
    [30, 6, 10],
    [-26, 26, 11],
    [28, 28, 11],
    [-52, -38, 9],
    [52, -36, 9],
    [-18, 48, 10],
    [20, 48, 10],
  ];
  const targetOutcropBoulders = 20;
  let addedOutcropBoulders = 0;
  groveAttempts = 0;
  while (
    addedOutcropBoulders < targetOutcropBoulders &&
    groveAttempts < targetOutcropBoulders * 80
  ) {
    groveAttempts += 1;
    let x: number;
    let z: number;
    if (groveRng() < 0.8) {
      const reg = boulderOutcropRegions[Math.floor(groveRng() * boulderOutcropRegions.length)];
      const cx = reg?.[0] ?? 0;
      const cz = reg?.[1] ?? 0;
      const rad = reg?.[2] ?? 10;
      const angle = groveRng() * Math.PI * 2;
      const dist = Math.sqrt(groveRng()) * rad;
      x = cx + Math.cos(angle) * dist;
      z = cz + Math.sin(angle) * dist;
    } else {
      x = (groveRng() * 2 - 1) * 78;
      z = -46 + groveRng() * 106;
    }
    if (Math.hypot(x, z) > 84) {
      continue;
    }
    if (sampleTerrainHeight(x, z) < 0.35) {
      continue;
    }
    const riverDist = Math.abs(z - sampleRiverCenterZ(x));
    const slope = sampleTerrainSlope(x, z);
    const isRiverBank = riverDist >= 6.5 && riverDist <= 19.5;
    const isSteepOrHighland = slope > 0.12 || z > 10 || Math.hypot(x, z) > 58;
    if (!isRiverBank && !isSteepOrHighland) {
      continue;
    }
    const scale = 1.15 + groveRng() * 0.7;
    if (tryAddNode("boulder", x, z, scale, groveRng() * Math.PI * 2, 5.8, false)) {
      addedOutcropBoulders += 1;
    }
  }

  return nodes;
}

/**
 * Deterministic initial dinosaur ecosystem (25 dinos across all 11 species, 4 biomes & deep ocean).
 */
export function generateInitialDinos(): readonly DinoSpawnSpec[] {
  return [
    // South Beach: 4 docile Dodos (immediately visible in opening vista, passive-tameable)
    {
      id: "dino-dodo-1",
      species: "dodo",
      name: "Dodo",
      level: 4,
      colorVariant: 0,
      x: -4.5,
      z: -52,
      yaw: 0.5,
    },
    {
      id: "dino-dodo-2",
      species: "dodo",
      name: "Dodo",
      level: 6,
      colorVariant: 1,
      x: 5.5,
      z: -50,
      yaw: -0.7,
    },
    {
      id: "dino-dodo-3",
      species: "dodo",
      name: "Dodo",
      level: 5,
      colorVariant: 2,
      x: -18,
      z: -58,
      yaw: 1.2,
    },
    {
      id: "dino-dodo-4",
      species: "dodo",
      name: "Dodo",
      level: 8,
      colorVariant: 3,
      x: 17,
      z: -56,
      yaw: -1.4,
    },
    // Beach / River border: 3 skittish Parasaurs
    {
      id: "dino-parasaur-1",
      species: "parasaur",
      name: "Parasaur",
      level: 10,
      colorVariant: 0,
      x: 12,
      z: -36,
      yaw: -0.9,
    },
    {
      id: "dino-parasaur-2",
      species: "parasaur",
      name: "Parasaur",
      level: 14,
      colorVariant: 1,
      x: -20,
      z: -34,
      yaw: 0.8,
    },
    {
      id: "dino-parasaur-3",
      species: "parasaur",
      name: "Parasaur",
      level: 12,
      colorVariant: 2,
      x: 26,
      z: -24,
      yaw: -1.8,
    },
    // Emerald Jungle: 3 ambush Dilophosaurs
    {
      id: "dino-dilo-1",
      species: "dilophosaur",
      name: "Dilophosaur",
      level: 12,
      colorVariant: 0,
      x: -16,
      z: -14,
      yaw: 1.1,
    },
    {
      id: "dino-dilo-2",
      species: "dilophosaur",
      name: "Dilophosaur",
      level: 15,
      colorVariant: 1,
      x: 20,
      z: -2,
      yaw: -1.3,
    },
    {
      id: "dino-dilo-3",
      species: "dilophosaur",
      name: "Dilophosaur",
      level: 18,
      colorVariant: 2,
      x: -26,
      z: 6,
      yaw: 0.4,
    },
    // River Meadow: 3 defensive Triceratops
    {
      id: "dino-trike-1",
      species: "trike",
      name: "Triceratops",
      level: 18,
      colorVariant: 0,
      x: -8,
      z: 6,
      yaw: 0.3,
    },
    {
      id: "dino-trike-2",
      species: "trike",
      name: "Triceratops",
      level: 22,
      colorVariant: 1,
      x: 16,
      z: 10,
      yaw: -0.6,
    },
    {
      id: "dino-trike-3",
      species: "trike",
      name: "Triceratops",
      level: 20,
      colorVariant: 2,
      x: -28,
      z: -2,
      yaw: 1.5,
    },
    // Highland Flanks: 2 agile Raptors
    {
      id: "dino-raptor-1",
      species: "raptor",
      name: "Raptor",
      level: 24,
      colorVariant: 0,
      x: -28,
      z: 28,
      yaw: 0.9,
    },
    {
      id: "dino-raptor-2",
      species: "raptor",
      name: "Raptor",
      level: 26,
      colorVariant: 1,
      x: 28,
      z: 26,
      yaw: -1.1,
    },
    // Central Highland Clearing: 1 Apex T-Rex
    {
      id: "dino-trex-1",
      species: "trex",
      name: "T-Rex",
      level: 36,
      colorVariant: 0,
      x: REX_CLEARING_POS.x,
      z: REX_CLEARING_POS.z,
      yaw: Math.PI,
    },
    // Coastal & Highland Overlooks: 2 flyable Pteranodons
    {
      id: "dino-ptera-1",
      species: "pteranodon",
      name: "Pteranodon",
      level: 14,
      colorVariant: 0,
      x: 28,
      z: -54,
      yaw: -0.9,
    },
    {
      id: "dino-ptera-2",
      species: "pteranodon",
      name: "Pteranodon",
      level: 18,
      colorVariant: 1,
      x: -36,
      z: 12,
      yaw: 0.7,
    },
    // Jungle & Ridge Meadows: 2 defensive Stegosauruses
    {
      id: "dino-stego-1",
      species: "stego",
      name: "Stegosaurus",
      level: 18,
      colorVariant: 0,
      x: 34,
      z: 8,
      yaw: -1.2,
    },
    {
      id: "dino-stego-2",
      species: "stego",
      name: "Stegosaurus",
      level: 22,
      colorVariant: 1,
      x: -18,
      z: 26,
      yaw: 0.5,
    },
    // Highland Metal Ridges: 2 armored Ankylosauruses
    {
      id: "dino-anky-1",
      species: "anky",
      name: "Ankylosaurus",
      level: 20,
      colorVariant: 0,
      x: 24,
      z: 40,
      yaw: -0.8,
    },
    {
      id: "dino-anky-2",
      species: "anky",
      name: "Ankylosaurus",
      level: 24,
      colorVariant: 2,
      x: -32,
      z: 36,
      yaw: 1.1,
    },
    // Highland Hunter: 1 horned Carnotaurus
    {
      id: "dino-carno-1",
      species: "carno",
      name: "Carnotaurus",
      level: 28,
      colorVariant: 0,
      x: 36,
      z: 22,
      yaw: -1.6,
    },
    // Deep Ocean Coastal Patrols: 2 Megalodons
    {
      id: "dino-megalodon-1",
      species: "megalodon",
      name: "Megalodon",
      level: 24,
      colorVariant: 0,
      x: 60,
      z: -70,
      yaw: -0.6,
    },
    {
      id: "dino-megalodon-2",
      species: "megalodon",
      name: "Megalodon",
      level: 28,
      colorVariant: 1,
      x: -60,
      z: -70,
      yaw: 0.6,
    },
  ];
}
