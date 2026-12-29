import {
  BIKER_BAR_LAYOUT,
  isOnStairs,
  type BarZone,
  type BoxCollider,
  type DestructiblePropSpec,
  type LevelLayoutSpec,
  type StairRampSpec,
  type SurfaceRect,
} from "./barLayout.ts";
import {
  BACKROOM_BOSS_ENTER_Z,
  BACKROOM_TRIGGER_Z,
  BAR_MEZZANINE_WEST_MAX_X,
  BAR_MEZZANINE_Y,
  BAR_PALETTE,
  BAR_STAIRS_END_X,
  BAR_STAIRS_LANDING_MIN_X,
  BAR_STAIRS_MAX_Z,
  BAR_STAIRS_MIN_Z,
  BAR_STAIRS_START_X,
  BOSS_PROFILES,
  BOSS_TRIGGER_REMAINING,
  PATRON_SPAWNS,
  PLAYER_SPAWN,
  WORLD_WEAPON_SPAWNS,
  type BossProfileSpec,
  type LevelId,
  type LevelMusicTheme,
  type PatronSpawnSpec,
  type WorldWeaponSpawn,
} from "./config.ts";

interface ZoneLightSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly colorHex: string;
  readonly intensity: number;
  readonly range: number;
}

interface LevelLightingSpec {
  readonly clearHex: string;
  readonly ambientHex: string;
  readonly hemiDiffuseHex: string;
  readonly hemiGroundHex: string;
  readonly hemiIntensity: number;
  readonly keyDiffuseHex: string;
  readonly keyIntensity: number;
  readonly keyDir: readonly [number, number, number];
  readonly primaryLight: ZoneLightSpec;
  readonly zoneLights: Readonly<Record<BarZone, ZoneLightSpec>>;
}

interface RestrictedZoneRect {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly minY?: number;
}

interface RestrictedZoneTrigger {
  readonly rects: readonly RestrictedZoneRect[];
  readonly toast: string;
}

interface LevelNavGoal {
  readonly x: number;
  readonly z: number;
}

export interface MutableLevelNavGoal {
  x: number;
  z: number;
}

function writeNavGoal(x: number, z: number, out?: MutableLevelNavGoal): LevelNavGoal {
  if (out) {
    out.x = x;
    out.z = z;
    return out;
  }
  return { x, z };
}

export interface LevelDefinition extends LevelLayoutSpec {
  readonly id: LevelId;
  readonly title: string;
  readonly shortName: string;
  readonly bannerTitle: string;
  readonly eraSubtitle: string;
  readonly tagline: string;
  readonly accentHex: string;
  readonly bossName: string;
  readonly bossWeaponLabel: string;
  readonly calmBadgeLabel: string;
  readonly brawlBadgeLabel: string;
  readonly calmToast: string;
  readonly brawlToast: string;
  readonly victoryTitle: string;
  readonly victoryToast: string;
  readonly musicTheme: LevelMusicTheme;
  readonly playerSpawn: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly yaw: number;
    readonly pitch: number;
  };
  readonly menuCamera: {
    readonly posX: number;
    readonly posY: number;
    readonly posZ: number;
    readonly orbitAmplitudeX: number;
    readonly lookX: number;
    readonly lookY: number;
    readonly lookZ: number;
  };
  readonly bossTriggerRemaining: number;
  readonly backroomTriggerZ: number;
  readonly backroomBossEnterZ: number;
  readonly bossProfile: BossProfileSpec;
  readonly destructibleProps: readonly DestructiblePropSpec[];
  /** Optional backroom/boss-wing guard IDs that hold until breached or remaining <= holdReleaseCount */
  readonly backroomGuardIds?: readonly string[];
  /** Optional unique calm-phase trophy/provocation pickup IDs (e.g. Disco VIP trophy machete) */
  readonly provocationPickupIds?: readonly string[];
  readonly restrictedTrigger?: RestrictedZoneTrigger;
  readonly lighting: LevelLightingSpec;
  readonly patrons: readonly PatronSpawnSpec[];
  readonly weapons: readonly WorldWeaponSpawn[];
  readonly resolveNavGoal: (
    px: number,
    py: number,
    pz: number,
    tx: number,
    ty: number,
    tz: number,
    out?: MutableLevelNavGoal,
  ) => LevelNavGoal | null;
}

const CLIMB_TOL = 0.35;
const MEZZ_Y = 3.2;
const MEZZ_SUPPORT_Y = 2.1;
const RAILING_H = 0.98;
const RAILING_VAULT_Y = MEZZ_Y + 0.48;

// ============================================================================
// LEVEL 1 — BIKER BAR (Roadhouse Classic, 100% Parity)
// ============================================================================

const BIKER_STAIR_ENTRY_X = BAR_STAIRS_START_X + 0.35;
const BIKER_STAIR_TOP_X = BAR_STAIRS_END_X - 0.35;
const BIKER_STAIR_MID_Z = (BAR_STAIRS_MIN_Z + BAR_STAIRS_MAX_Z) * 0.5;

function resolveBikerBarNavGoal(
  px: number,
  py: number,
  pz: number,
  tx: number,
  ty: number,
  tz: number,
  out?: MutableLevelNavGoal,
): LevelNavGoal | null {
  if (py < 1.5 && ty >= 1.5) {
    // Exit Backroom first if patron is in Backroom while target is up on Mezzanine
    if (pz >= 8.9) {
      if (Math.abs(px) > 1.15 && pz > 9.6) {
        return writeNavGoal(0, 9.7, out);
      }
      return writeNavGoal(0, 8.1, out);
    }
    if (py < 0.4 && !isOnStairs(px, pz, BIKER_BAR_LAYOUT)) {
      if (px < 8.4 && pz > BAR_STAIRS_MAX_Z) {
        return writeNavGoal(9.5, 5.8, out);
      }
      if (px >= 8.4 && pz > BAR_STAIRS_MAX_Z) {
        return writeNavGoal(9.8, BIKER_STAIR_MID_Z, out);
      }
      if (px < 8.4 && pz >= BAR_STAIRS_MIN_Z - 0.85) {
        return writeNavGoal(8.6, BAR_STAIRS_MIN_Z - 1.1, out);
      }
      return writeNavGoal(BIKER_STAIR_ENTRY_X, BIKER_STAIR_MID_Z, out);
    }
    if (px > BAR_STAIRS_END_X) {
      return writeNavGoal(BIKER_STAIR_TOP_X, BIKER_STAIR_MID_Z, out);
    }
    return writeNavGoal(BIKER_STAIR_TOP_X, 5.8, out);
  }

  if (py >= 1.5 && ty < 1.5) {
    if (px < BAR_MEZZANINE_WEST_MAX_X + 0.3 && pz < BAR_STAIRS_MAX_Z + 0.3) {
      return writeNavGoal(-10.4, 6.2, out);
    }
    if (pz > BAR_STAIRS_MAX_Z) {
      if (Math.abs(px - BIKER_STAIR_TOP_X) > 0.42) {
        return writeNavGoal(BIKER_STAIR_TOP_X, 5.9, out);
      }
      return writeNavGoal(BIKER_STAIR_TOP_X, BIKER_STAIR_MID_Z, out);
    }
    return writeNavGoal(BIKER_STAIR_ENTRY_X, BIKER_STAIR_MID_Z, out);
  }

  // Same-level Mezzanine routing (stair landing + L-shaped NW corner turn)
  if (py >= 1.5 && ty >= 1.5) {
    if (
      pz <= BAR_STAIRS_MAX_Z + 0.15 &&
      px >= BAR_STAIRS_LANDING_MIN_X - 0.2 &&
      px <= BAR_STAIRS_END_X + 0.4 &&
      tz > BAR_STAIRS_MAX_Z
    ) {
      return writeNavGoal(BIKER_STAIR_TOP_X, 5.8, out);
    }
    if (px < BAR_MEZZANINE_WEST_MAX_X + 0.2 && pz < 5.2 && tx > BAR_MEZZANINE_WEST_MAX_X + 0.4) {
      return writeNavGoal(-10.4, 6.4, out);
    }
    if (
      px > BAR_MEZZANINE_WEST_MAX_X + 0.4 &&
      pz >= 5.2 &&
      tx < BAR_MEZZANINE_WEST_MAX_X &&
      tz < 5.0
    ) {
      return writeNavGoal(-10.4, 6.4, out);
    }
    return null;
  }

  // Ground-floor routing: exiting/entering hollow Island Bar via NW service opening (X: -7.2..-6.0, Z: 1.4..2.2)
  const inIslandBar = px >= -7.35 && px <= -3.85 && pz >= -2.55 && pz <= 2.65;
  const targetInIslandBar = tx >= -7.35 && tx <= -3.85 && tz >= -2.55 && tz <= 2.1;
  if (inIslandBar && !targetInIslandBar) {
    if (pz < 1.15) {
      return writeNavGoal(-6.6, 1.45, out);
    }
    return writeNavGoal(-6.6, 3.1, out);
  }
  if (!inIslandBar && targetInIslandBar && pz <= 8.9) {
    if (pz < 2.6) {
      if (px < -8.0) {
        return writeNavGoal(-10.0, 3.1, out);
      }
      return writeNavGoal(-6.6, 3.1, out);
    }
    if (Math.abs(px - -6.6) > 0.6) {
      return writeNavGoal(-6.6, 3.0, out);
    }
    return writeNavGoal(-6.6, 1.2, out);
  }
  // Once just North of the Island Bar, steer West past the mezzanine pillars (X = -8.8) into the
  // wide 3m West corridor (X = -10.0) to clear both bar-counter-west and the pool-table-a pinch
  if (!targetInIslandBar && px >= -9.6 && px <= -3.1 && pz > 2.4 && pz <= 3.6 && tz < 1.6) {
    return writeNavGoal(-10.0, 3.1, out);
  }
  if (!targetInIslandBar && px < -8.8 && pz > -4.6 && pz <= 3.6 && tx > -3.2 && tz < -2.6) {
    return writeNavGoal(-10.0, -5.2, out);
  }

  // Ground-floor routing: Backroom double doorway (X: -1.6..1.6, Z = 9.0..9.35)
  if (pz >= 8.9 && tz < 8.7) {
    if (Math.abs(px) > 1.15 && pz > 9.6) {
      return writeNavGoal(0, 9.7, out);
    }
    return writeNavGoal(0, 8.1, out);
  }
  if (pz <= 9.2 && tz > 9.35) {
    if (Math.abs(px) > 1.15 && pz < 8.4) {
      return writeNavGoal(0, 8.1, out);
    }
    return writeNavGoal(0, 9.9, out);
  }

  return null;
}

const BIKER_BAR_DESTRUCTIBLE_PROPS: readonly DestructiblePropSpec[] = [
  {
    id: "prop-bar-table-se",
    kind: "table",
    x: 4.6,
    y: 0,
    z: -5.6,
    rotY: 0.15,
    radius: 0.55,
    maxHp: 45,
    breakMaterial: "wood",
    dropWeaponId: "wood-leg",
  },
  {
    id: "prop-bar-table-sw",
    kind: "table",
    x: -8.0,
    y: 0,
    z: -6.4,
    rotY: -0.2,
    radius: 0.55,
    maxHp: 45,
    breakMaterial: "wood",
    dropWeaponId: "wood-leg",
  },
  {
    id: "prop-bar-stool-1",
    kind: "bar-stool",
    x: -2.5,
    y: 0,
    z: -2.9,
    rotY: 0.35,
    radius: 0.34,
    maxHp: 25,
    breakMaterial: "wood",
    dropWeaponId: "wood-leg",
  },
  {
    id: "prop-bar-stool-2",
    kind: "bar-stool",
    x: -8.6,
    y: 0,
    z: -0.6,
    rotY: 1.1,
    radius: 0.34,
    maxHp: 25,
    breakMaterial: "wood",
    dropWeaponId: "wood-leg",
  },
  {
    id: "prop-bar-chair-1",
    kind: "wooden-chair",
    x: 4.6,
    y: 0,
    z: -6.6,
    rotY: 0.0,
    radius: 0.36,
    maxHp: 28,
    breakMaterial: "wood",
    dropWeaponId: "wood-leg",
  },
  {
    id: "prop-bar-chair-mezz",
    kind: "wooden-chair",
    x: 5.0,
    y: BAR_MEZZANINE_Y,
    z: 7.6,
    rotY: Math.PI,
    radius: 0.36,
    maxHp: 28,
    breakMaterial: "wood",
    dropWeaponId: "wood-leg",
  },
  {
    id: "prop-bar-glass-1",
    kind: "glass-partition",
    x: 6.5,
    y: 0,
    z: -3.5,
    rotY: Math.PI / 2,
    radius: 0.45,
    maxHp: 20,
    breakMaterial: "glass",
  },
  {
    id: "prop-bar-glass-2",
    kind: "glass-partition",
    x: -3.2,
    y: 0,
    z: 5.8,
    rotY: 0.0,
    radius: 0.45,
    maxHp: 20,
    breakMaterial: "glass",
  },
];

const BIKER_BAR_LEVEL: LevelDefinition = {
  ...BIKER_BAR_LAYOUT,
  id: "biker-bar",
  title: "Biker Bar",
  shortName: "BIKER BAR",
  bannerTitle: "RED DEVIL BIKER BAR",
  eraSubtitle: "Roadhouse Classic",
  tagline: "Punch first. Ask questions never.",
  accentHex: "#D92329",
  bossName: "Big Red",
  bossWeaponLabel: "KATANA",
  calmBadgeLabel: "CALM BAR",
  brawlBadgeLabel: "BAR BRAWL",
  calmToast: "CALM BEFORE THE STORM — THROW THE FIRST PUNCH",
  brawlToast: "BAR BRAWL! PAINT THE BAR RED",
  victoryTitle: "TOWN PAINTED RED!",
  victoryToast: "BAR PAINTED RED!",
  musicTheme: "roadhouse",
  playerSpawn: { ...PLAYER_SPAWN },
  menuCamera: {
    posX: 5.4,
    posY: 3.65,
    posZ: -7.85,
    orbitAmplitudeX: 1.4,
    lookX: -1.4,
    lookY: 1.45,
    lookZ: 1.2,
  },
  bossTriggerRemaining: BOSS_TRIGGER_REMAINING,
  backroomTriggerZ: BACKROOM_TRIGGER_Z,
  backroomBossEnterZ: BACKROOM_BOSS_ENTER_Z,
  bossProfile: BOSS_PROFILES["biker-bar"],
  destructibleProps: BIKER_BAR_DESTRUCTIBLE_PROPS,
  backroomGuardIds: ["kitchen-bruiser"],
  provocationPickupIds: ["wp-moose-machete"],
  lighting: {
    clearHex: "#140F0F",
    ambientHex: "#241F1A",
    hemiDiffuseHex: "#F2E6CC",
    hemiGroundHex: "#424852",
    hemiIntensity: 0.68,
    keyDiffuseHex: "#FFF2D9",
    keyIntensity: 0.55,
    keyDir: [-0.22, -1.0, 0.25],
    primaryLight: {
      x: -5.6,
      y: 2.8,
      z: -0.5,
      colorHex: "#FFB454",
      intensity: 0.95,
      range: 15,
    },
    zoneLights: {
      "main-hall": {
        x: 0.3,
        y: 2.5,
        z: 2.6,
        colorHex: "#52E082",
        intensity: 0.78,
        range: 14,
      },
      stage: {
        x: 9.2,
        y: 4.2,
        z: -5.2,
        colorHex: BAR_PALETTE.stageSpotCyan,
        intensity: 1.05,
        range: 14,
      },
      mezzanine: {
        x: 0.0,
        y: 5.2,
        z: 6.8,
        colorHex: "#FFD28A",
        intensity: 0.82,
        range: 14,
      },
      backroom: {
        x: 0.0,
        y: 2.7,
        z: 12.0,
        colorHex: "#EBF2F8",
        intensity: 1.0,
        range: 14,
      },
    },
  },
  patrons: PATRON_SPAWNS,
  weapons: WORLD_WEAPON_SPAWNS,
  resolveNavGoal: resolveBikerBarNavGoal,
};

// ============================================================================
// LEVEL 2 — THE DISCO (June 1978, Studio '78 Club)
// ============================================================================

const DISCO_STAIRS: readonly StairRampSpec[] = [
  {
    id: "disco-vip-stairs",
    axis: "z",
    startCoord: -7.2,
    endCoord: -2.8,
    minX: 10.4,
    maxX: 11.9,
    minZ: -7.2,
    maxZ: -2.8,
    startY: 0,
    endY: MEZZ_Y,
  },
];

const DISCO_SURFACES: readonly SurfaceRect[] = [
  // East VIP Balcony deck & stair top landing
  {
    id: "disco-vip-balcony",
    minX: 8.4,
    maxX: 12.0,
    minZ: -2.0,
    maxZ: 5.0,
    heightY: MEZZ_Y,
    minApproachY: MEZZ_SUPPORT_Y,
    kind: "mezzanine",
  },
  {
    id: "disco-stairs-top-landing",
    minX: 8.4,
    maxX: 11.9,
    minZ: -2.8,
    maxZ: -1.8,
    heightY: MEZZ_Y,
    minApproachY: MEZZ_SUPPORT_Y,
    kind: "mezzanine",
  },
  // Elevated NE DJ Booth platform (walk-up)
  {
    id: "disco-dj-booth-stage",
    minX: 3.0,
    maxX: 7.8,
    minZ: 5.6,
    maxZ: 8.8,
    heightY: 0.72,
    minApproachY: -0.5,
    kind: "stage",
  },
  // West Neon Cocktail Bar counter (leaves 1.24m walkable service aisles before pillars at Z = ±4.5)
  {
    id: "disco-bar-counter",
    minX: -9.0,
    maxX: -8.2,
    minZ: -3.1,
    maxZ: 3.1,
    heightY: 1.12,
    minApproachY: 1.12 - CLIMB_TOL,
    kind: "counter",
  },
  // VIP Balcony Lounge Table
  {
    id: "disco-vip-table",
    minX: 10.4,
    maxX: 11.4,
    minZ: 1.0,
    maxZ: 3.4,
    heightY: MEZZ_Y + 0.8,
    minApproachY: MEZZ_Y + 0.8 - CLIMB_TOL,
    kind: "table",
  },
  // SW, SE, NW Lounge Sofas & Cocktail Tables
  {
    id: "disco-sofa-sw",
    minX: -11.0,
    maxX: -8.6,
    minZ: -8.2,
    maxZ: -6.8,
    heightY: 0.74,
    minApproachY: 0.74 - CLIMB_TOL,
    kind: "couch",
  },
  {
    id: "disco-table-sw",
    minX: -10.4,
    maxX: -8.8,
    minZ: -6.1,
    maxZ: -5.2,
    heightY: 0.68,
    minApproachY: 0.68 - CLIMB_TOL,
    kind: "table",
  },
  {
    id: "disco-sofa-se",
    minX: 5.8,
    maxX: 8.6,
    minZ: -8.3,
    maxZ: -7.1,
    heightY: 0.74,
    minApproachY: 0.74 - CLIMB_TOL,
    kind: "couch",
  },
  {
    id: "disco-table-se",
    minX: 6.2,
    maxX: 7.8,
    minZ: -6.5,
    maxZ: -5.6,
    heightY: 0.68,
    minApproachY: 0.68 - CLIMB_TOL,
    kind: "table",
  },
  {
    id: "disco-sofa-nw",
    minX: -11.0,
    maxX: -8.6,
    minZ: 6.6,
    maxZ: 8.0,
    heightY: 0.74,
    minApproachY: 0.74 - CLIMB_TOL,
    kind: "couch",
  },
  {
    id: "disco-table-nw",
    minX: -10.4,
    maxX: -8.8,
    minZ: 5.2,
    maxZ: 6.1,
    heightY: 0.68,
    minApproachY: 0.68 - CLIMB_TOL,
    kind: "table",
  },
  // North VIP Office executive desk
  {
    id: "disco-vip-desk",
    minX: -2.4,
    maxX: 1.2,
    minZ: 12.8,
    maxZ: 13.8,
    heightY: 0.82,
    minApproachY: 0.82 - CLIMB_TOL,
    kind: "table",
  },
];

function buildDiscoColliders(): readonly BoxCollider[] {
  const railMaxY = MEZZ_Y + RAILING_H;
  const cols: BoxCollider[] = [
    // Outer main club walls (X: -12..12, Z: -9..9)
    {
      id: "disco-wall-south",
      minX: -12.6,
      maxX: 12.6,
      minZ: -9.6,
      maxZ: -9.0,
      minY: 0,
      maxY: 6.6,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    {
      id: "disco-wall-west",
      minX: -12.6,
      maxX: -12.0,
      minZ: -9.6,
      maxZ: 9.6,
      minY: 0,
      maxY: 6.6,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    {
      id: "disco-wall-east",
      minX: 12.0,
      maxX: 12.6,
      minZ: -9.6,
      maxZ: 9.6,
      minY: 0,
      maxY: 6.6,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    // North partition around VIP Office double doorway (X: -1.6 .. +1.6)
    {
      id: "disco-wall-north-west",
      minX: -12.6,
      maxX: -1.6,
      minZ: 9.0,
      maxZ: 9.35,
      minY: 0,
      maxY: 6.6,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    {
      id: "disco-wall-north-east",
      minX: 1.6,
      maxX: 12.6,
      minZ: 9.0,
      maxZ: 9.35,
      minY: 0,
      maxY: 6.6,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    {
      id: "disco-wall-north-lintel",
      minX: -1.6,
      maxX: 1.6,
      minZ: 9.0,
      maxZ: 9.35,
      minY: 2.7,
      maxY: 6.6,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    // North VIP Office outer walls (X: -4.5..4.5, Z: 9.0..14.5)
    {
      id: "disco-office-north",
      minX: -5.0,
      maxX: 5.0,
      minZ: 14.5,
      maxZ: 15.0,
      minY: 0,
      maxY: 3.6,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    {
      id: "disco-office-west",
      minX: -5.0,
      maxX: -4.5,
      minZ: 9.0,
      maxZ: 15.0,
      minY: 0,
      maxY: 3.6,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    {
      id: "disco-office-east",
      minX: 4.5,
      maxX: 5.0,
      minZ: 9.0,
      maxZ: 15.0,
      minY: 0,
      maxY: 3.6,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },

    // West Neon Cocktail Bar & Back-Bar Shelf
    {
      id: "disco-bar-counter",
      minX: -9.0,
      maxX: -8.2,
      minZ: -3.1,
      maxZ: 3.1,
      minY: 0,
      maxY: 1.12,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "counter",
    },
    {
      id: "disco-bar-back-shelf",
      minX: -12.0,
      maxX: -11.3,
      minZ: -3.6,
      maxZ: 3.2,
      minY: 0,
      maxY: 2.2,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "counter",
    },

    // DJ Booth Console & Twin Speaker Stacks (sitting on Y = 0.72 platform)
    {
      id: "disco-dj-console",
      minX: 4.1,
      maxX: 6.7,
      minZ: 6.2,
      maxZ: 7.0,
      minY: 0.72,
      maxY: 1.82,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: false,
      kind: "stage-prop",
    },
    {
      id: "disco-speaker-left",
      minX: 3.1,
      maxX: 3.9,
      minZ: 6.5,
      maxZ: 7.5,
      minY: 0.72,
      maxY: 2.6,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "stage-prop",
    },
    {
      id: "disco-speaker-right",
      minX: 6.9,
      maxX: 7.7,
      minZ: 6.5,
      maxZ: 7.5,
      minY: 0.72,
      maxY: 2.6,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "stage-prop",
    },

    // Lounge Sofas & Cocktail Tables
    {
      id: "disco-sofa-sw",
      minX: -11.0,
      maxX: -8.6,
      minZ: -8.2,
      maxZ: -6.8,
      minY: 0,
      maxY: 0.74,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "couch",
    },
    {
      id: "disco-table-sw",
      minX: -10.4,
      maxX: -8.8,
      minZ: -6.1,
      maxZ: -5.2,
      minY: 0,
      maxY: 0.68,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "table",
    },
    {
      id: "disco-sofa-se",
      minX: 5.8,
      maxX: 8.6,
      minZ: -8.3,
      maxZ: -7.1,
      minY: 0,
      maxY: 0.74,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "couch",
    },
    {
      id: "disco-table-se",
      minX: 6.2,
      maxX: 7.8,
      minZ: -6.5,
      maxZ: -5.6,
      minY: 0,
      maxY: 0.68,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "table",
    },
    {
      id: "disco-sofa-nw",
      minX: -11.0,
      maxX: -8.6,
      minZ: 6.6,
      maxZ: 8.0,
      minY: 0,
      maxY: 0.74,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "couch",
    },
    {
      id: "disco-table-nw",
      minX: -10.4,
      maxX: -8.8,
      minZ: 5.2,
      maxZ: 6.1,
      minY: 0,
      maxY: 0.68,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "table",
    },

    // VIP Office Executive Desk
    {
      id: "disco-vip-desk",
      minX: -2.4,
      maxX: 1.2,
      minZ: 12.8,
      maxZ: 13.8,
      minY: 0,
      maxY: 0.82,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "table",
    },

    // Under-stair enclosure (starts at Z = -4.6 where stairY = 1.89m, maxY = 1.25m -> 0.64m climb margin)
    {
      id: "disco-stairs-under-base",
      minX: 10.4,
      maxX: 11.9,
      minZ: -4.6,
      maxZ: -2.0,
      minY: 0,
      maxY: 1.25,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "stairs-base",
    },

    // VIP Balcony Lounge Table
    {
      id: "disco-vip-table",
      minX: 10.4,
      maxX: 11.4,
      minZ: 1.0,
      maxZ: 3.4,
      minY: MEZZ_Y,
      maxY: MEZZ_Y + 0.8,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "table",
    },

    // VIP Balcony Railings (open at SE stair entry X: 10.35 .. 12.0, Z = -2.8)
    {
      id: "disco-railing-west",
      minX: 8.3,
      maxX: 8.5,
      minZ: -2.8,
      maxZ: 5.0,
      minY: MEZZ_Y,
      maxY: railMaxY,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: false,
      kind: "railing",
    },
    {
      id: "disco-railing-north",
      minX: 8.4,
      maxX: 12.0,
      minZ: 4.9,
      maxZ: 5.1,
      minY: MEZZ_Y,
      maxY: railMaxY,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: false,
      kind: "railing",
    },
    {
      id: "disco-railing-south-landing",
      minX: 8.4,
      maxX: 10.35,
      minZ: -2.9,
      maxZ: -2.7,
      minY: MEZZ_Y,
      maxY: railMaxY,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: false,
      kind: "railing",
    },
  ];

  // Vertical Cyan Neon Columns / Balcony Support Pillars
  const pillars: readonly {
    readonly id: string;
    readonly x: number;
    readonly z: number;
    readonly maxY: number;
  }[] = [
    { id: "disco-pillar-sw", x: -8.8, z: -4.5, maxY: 6.2 },
    { id: "disco-pillar-nw", x: -8.8, z: 4.5, maxY: 6.2 },
    { id: "disco-pillar-se-balc", x: 8.4, z: -2.0, maxY: MEZZ_Y },
    { id: "disco-pillar-ne-balc", x: 8.4, z: 5.0, maxY: MEZZ_Y },
  ];
  const halfPillar = 0.16;
  for (const p of pillars) {
    cols.push({
      id: p.id,
      minX: p.x - halfPillar,
      maxX: p.x + halfPillar,
      minZ: p.z - halfPillar,
      maxZ: p.z + halfPillar,
      minY: 0,
      maxY: p.maxY,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "pillar",
    });
  }

  return cols;
}

const DISCO_COLLIDERS: readonly BoxCollider[] = buildDiscoColliders();

const DISCO_LAYOUT_SPEC: LevelLayoutSpec = {
  bounds: {
    mainMinX: -12.0,
    mainMaxX: 12.0,
    mainMinZ: -9.0,
    mainMaxZ: 9.0,
    backroomMinX: -4.5,
    backroomMaxX: 4.5,
    backroomMinZ: 9.0,
    backroomMaxZ: 14.5,
  },
  mezzanineY: MEZZ_Y,
  mezzanineSupportY: MEZZ_SUPPORT_Y,
  railingVaultY: RAILING_VAULT_Y,
  mainCeilingY: 6.2,
  backroomCeilingY: 3.15,
  stageRect: {
    minX: 3.0,
    maxX: 7.8,
    minZ: 5.6,
    maxZ: 8.8,
  },
  surfaces: DISCO_SURFACES,
  colliders: DISCO_COLLIDERS,
  stairs: DISCO_STAIRS,
};

const DISCO_STAIR_MID_X = 11.15;
const DISCO_STAIR_ENTRY_Z = -7.65;
const DISCO_STAIR_TOP_Z = -2.3;

function resolveDiscoNavGoal(
  px: number,
  py: number,
  pz: number,
  tx: number,
  ty: number,
  tz: number,
  out?: MutableLevelNavGoal,
): LevelNavGoal | null {
  const onStairs = isOnStairs(px, pz, DISCO_LAYOUT_SPEC);

  if (py < 2.8 && ty >= 2.1) {
    // Exit North VIP Office first if patron is inside backroom while target is on VIP Balcony
    if (pz >= 8.9) {
      if (Math.abs(px) > 1.15 && pz > 9.6) {
        return writeNavGoal(0, 9.7, out);
      }
      return writeNavGoal(0, 8.1, out);
    }
    // Exit concave DJ console pocket first before heading to SE stairs
    if (px >= 3.2 && px <= 7.6 && pz >= 6.9 && pz <= 8.9) {
      if (pz < 7.95) {
        return writeNavGoal(5.4, 8.2, out);
      }
      return writeNavGoal(2.35, 8.1, out);
    }
    // Exit behind West Cocktail Bar cleanly via open North/South service aisles
    if (px <= -8.85 && pz >= -3.4 && pz <= 3.4) {
      return writeNavGoal(-10.0, pz >= 0 ? 3.8 : -3.8, out);
    }
    if (py < 0.4 && !onStairs) {
      if (px < 9.2 && pz < -6.6) {
        // Clear North of the SE lounge sofa so patrons never wedge behind it
        return writeNavGoal(9.4, -6.1, out);
      }
      if (px > 9.4 && pz > -6.0) {
        return writeNavGoal(9.4, DISCO_STAIR_ENTRY_Z, out);
      }
      return writeNavGoal(DISCO_STAIR_MID_X, DISCO_STAIR_ENTRY_Z, out);
    }
    if (pz < -2.4) {
      return writeNavGoal(DISCO_STAIR_MID_X, DISCO_STAIR_TOP_Z, out);
    }
    return writeNavGoal(9.6, -1.0, out);
  }

  if ((py >= 2.1 || onStairs) && ty < 1.5) {
    if (pz > 0.4 && px > 9.9) {
      // Clear West of the VIP Balcony table (X: 10.4..11.4, Z: 1.0..3.4)
      return writeNavGoal(9.4, -0.8, out);
    }
    if (pz > -1.8) {
      return writeNavGoal(DISCO_STAIR_MID_X, DISCO_STAIR_TOP_Z, out);
    }
    if (Math.abs(px - DISCO_STAIR_MID_X) > 0.45 && pz > -2.75) {
      return writeNavGoal(DISCO_STAIR_MID_X, DISCO_STAIR_TOP_Z, out);
    }
    return writeNavGoal(DISCO_STAIR_MID_X, DISCO_STAIR_ENTRY_Z, out);
  }

  if (py >= 2.8 && ty >= 2.1 && pz < -2.0 && tz > -1.8) {
    return writeNavGoal(9.6, -1.0, out);
  }

  // Ground/stage-level routing: DJ Disco Stu exiting concave DJ console + twin speaker pocket
  const behindDjBooth = px >= 3.2 && px <= 7.6 && pz >= 6.9 && pz <= 8.9;
  const targetBehindDjBooth = tx >= 3.2 && tx <= 7.6 && tz >= 6.9 && tz <= 8.9;
  if (behindDjBooth && !targetBehindDjBooth) {
    if (pz < 7.95) {
      return writeNavGoal(5.4, 8.2, out);
    }
    return writeNavGoal(tx >= 5.4 ? 8.35 : 2.35, 8.1, out);
  }

  // Ground-level routing: Rico / patrons exiting behind West Cocktail Bar via North/South ends
  if (px <= -8.85 && pz >= -3.4 && pz <= 3.4 && tx > -8.35) {
    const exitZ = tz >= 0 ? 3.8 : -3.8;
    return writeNavGoal(-10.0, exitZ, out);
  }

  // Ground-level routing: North VIP Office double doorway (X: -1.6..1.6, Z = 9.0..9.35)
  if (pz >= 8.9 && tz < 8.7) {
    if (Math.abs(px) > 1.15 && pz > 9.6) {
      return writeNavGoal(0, 9.7, out);
    }
    return writeNavGoal(0, 8.1, out);
  }
  if (pz <= 9.2 && tz > 9.35) {
    if (Math.abs(px) > 1.15 && pz < 8.4) {
      return writeNavGoal(0, 8.1, out);
    }
    return writeNavGoal(0, 9.9, out);
  }

  return null;
}

const DISCO_PATRONS: readonly PatronSpawnSpec[] = [
  // ---- 10 Groovy 70s Dancers on the LED Dance Floor ----
  {
    id: "disco-dancer-1",
    name: "Boogie Bob",
    archetype: "patron",
    station: "dance",
    x: -3.2,
    y: 0,
    z: -3.2,
    yaw: 0.6,
    initialWeapon: "fists",
    palette: {
      skinHex: "#D99F76",
      hairHex: "#1E1612",
      shirtHex: "#E83698",
      pantsHex: "#241E2B",
      accentHex: "#00E5FF",
      hairStyle: "afro",
      hasBeard: false,
      hasShades: true,
      patternHex: "#FFD84D",
      pattern: "checker",
    },
  },
  {
    id: "disco-dancer-2",
    name: "Groovy Greg",
    archetype: "band",
    station: "dance",
    x: -1.0,
    y: 0,
    z: -2.6,
    yaw: -0.4,
    initialWeapon: "fists",
    palette: {
      skinHex: "#8D5A3C",
      hairHex: "#141110",
      shirtHex: "#18B8B0",
      pantsHex: "#EAE4D6",
      accentHex: "#FF42A8",
      hairStyle: "afro",
      hasBeard: true,
      hasShades: true,
      patternHex: "#FFE600",
      pattern: "stripe",
    },
  },
  {
    id: "disco-dancer-3",
    name: "Velvet Vic",
    archetype: "patron",
    station: "dance",
    x: 1.6,
    y: 0,
    z: -3.0,
    yaw: 2.3,
    initialWeapon: "fists",
    palette: {
      skinHex: "#E6B792",
      hairHex: "#5A3820",
      shirtHex: "#E8B828",
      pantsHex: "#38241C",
      accentHex: "#E84828",
      hairStyle: "afro",
      hasBeard: false,
      hasShades: false,
      patternHex: "#7A4620",
      pattern: "checker",
    },
  },
  {
    id: "disco-dancer-4",
    name: "Slick Eddie",
    archetype: "band",
    station: "dance",
    x: 3.4,
    y: 0,
    z: -1.6,
    yaw: -1.2,
    initialWeapon: "fists",
    palette: {
      skinHex: "#C68B64",
      hairHex: "#1A1513",
      shirtHex: "#44C858",
      pantsHex: "#1E262E",
      accentHex: "#FFE600",
      hairStyle: "ponytail",
      hasBeard: false,
      hasShades: true,
      patternHex: "#197A34",
      pattern: "stripe",
    },
  },
  {
    id: "disco-dancer-5",
    name: "Funky Phil",
    archetype: "patron",
    station: "dance",
    x: -3.5,
    y: 0,
    z: 0.2,
    yaw: 1.5,
    initialWeapon: "fists",
    palette: {
      skinHex: "#9C6442",
      hairHex: "#151211",
      shirtHex: "#8E52D8",
      pantsHex: "#201B29",
      accentHex: "#00D8FF",
      hairStyle: "afro",
      hasBeard: true,
      hasShades: true,
      patternHex: "#E870E0",
      pattern: "checker",
    },
  },
  {
    id: "disco-dancer-6",
    name: "Platform Pete",
    archetype: "band",
    station: "dance",
    x: -0.6,
    y: 0,
    z: 0.4,
    yaw: 0.2,
    initialWeapon: "fists",
    palette: {
      skinHex: "#EBBF9C",
      hairHex: "#6E4826",
      shirtHex: "#7A4620",
      pantsHex: "#3A281A",
      accentHex: "#F0C848",
      hairStyle: "afro",
      hasBeard: false,
      hasShades: false,
      patternHex: "#D6A844",
      pattern: "checker",
    },
  },
  {
    id: "disco-dancer-7",
    name: "Disco Danny",
    archetype: "patron",
    station: "dance",
    x: 2.2,
    y: 0,
    z: 0.8,
    yaw: -2.1,
    initialWeapon: "fists",
    palette: {
      skinHex: "#DC9E74",
      hairHex: "#231A15",
      shirtHex: "#F06030",
      pantsHex: "#F2EEE6",
      accentHex: "#FFE600",
      hairStyle: "afro",
      hasBeard: false,
      hasShades: true,
      patternHex: "#B53216",
      pattern: "stripe",
    },
  },
  {
    id: "disco-dancer-8",
    name: "Hustle Hal",
    archetype: "patron",
    station: "dance",
    x: -2.8,
    y: 0,
    z: 3.0,
    yaw: 2.6,
    initialWeapon: "fists",
    palette: {
      skinHex: "#A86E4A",
      hairHex: "#181413",
      shirtHex: "#2898E8",
      pantsHex: "#1D2634",
      accentHex: "#FF52B8",
      hairStyle: "afro",
      hasBeard: true,
      hasShades: false,
      patternHex: "#82D8FF",
      pattern: "checker",
    },
  },
  {
    id: "disco-dancer-9",
    name: "Jive Jerry",
    archetype: "band",
    station: "dance",
    x: 0.4,
    y: 0,
    z: 3.4,
    yaw: Math.PI,
    initialWeapon: "fists",
    palette: {
      skinHex: "#E3B28E",
      hairHex: "#8C5E32",
      shirtHex: "#F2EFE8",
      vestHex: "#D62872",
      pantsHex: "#F2EFE8",
      accentHex: "#00E5FF",
      hairStyle: "short",
      hasBeard: false,
      hasShades: true,
      patternHex: "#FF92C8",
      pattern: "stripe",
    },
  },
  {
    id: "disco-dancer-10",
    name: "Flash Frankie",
    archetype: "patron",
    station: "dance",
    x: 3.4,
    y: 0,
    z: 2.8,
    yaw: -2.4,
    initialWeapon: "fists",
    palette: {
      skinHex: "#C98F6A",
      hairHex: "#1E1917",
      shirtHex: "#D83862",
      pantsHex: "#24222B",
      accentHex: "#00FF88",
      hairStyle: "afro",
      hasBeard: false,
      hasShades: true,
      patternHex: "#FFBA38",
      pattern: "checker",
    },
  },

  // ---- Elevated NE DJ Booth (1) ----
  {
    id: "disco-dj",
    name: "DJ Disco Stu",
    archetype: "band",
    station: "stage",
    x: 5.4,
    y: 0.72,
    z: 7.85,
    yaw: Math.PI,
    initialWeapon: "fists",
    palette: {
      skinHex: "#E4B590",
      hairHex: "#54321C",
      shirtHex: "#00C8E8",
      vestHex: "#1C1E28",
      pantsHex: "#1D1F28",
      accentHex: "#FFE600",
      hairStyle: "afro",
      hasBeard: false,
      hasShades: true,
      patternHex: "#00FF88",
      pattern: "stripe",
    },
  },

  // ---- West Cocktail Bar & Lounge (4) ----
  {
    id: "disco-bartender",
    name: "Rico",
    archetype: "bartender",
    station: "bar",
    x: -10.1,
    y: 0,
    z: -0.4,
    yaw: Math.PI / 2,
    initialWeapon: "baseball-bat",
    palette: {
      skinHex: "#D49B74",
      hairHex: "#1B1716",
      shirtHex: "#F0ECE2",
      vestHex: "#241A2E",
      pantsHex: "#1C1E24",
      accentHex: "#FF38B8",
      hairStyle: "short",
      hasBeard: true,
      hasShades: false,
      hasApron: true,
    },
  },
  {
    id: "disco-bar-1",
    name: "Tony",
    archetype: "patron",
    station: "bar",
    x: -7.2,
    y: 0,
    z: -1.6,
    yaw: -Math.PI / 2,
    initialWeapon: "fists",
    palette: {
      skinHex: "#E2B28D",
      hairHex: "#2A1F1A",
      shirtHex: "#2A6A8C",
      pantsHex: "#23262E",
      accentHex: "#F2C448",
      hairStyle: "short",
      hasBeard: false,
      hasShades: true,
    },
  },
  {
    id: "disco-bar-2",
    name: "Salvo",
    archetype: "patron",
    station: "bar",
    x: -7.2,
    y: 0,
    z: 1.4,
    yaw: -Math.PI / 2,
    initialWeapon: "fists",
    palette: {
      skinHex: "#C78E68",
      hairHex: "#1C1715",
      shirtHex: "#9C3458",
      pantsHex: "#26232E",
      accentHex: "#00D8FF",
      hairStyle: "ponytail",
      hasBeard: true,
      hasShades: false,
    },
  },
  {
    id: "disco-lounge-1",
    name: "Manny",
    archetype: "patron",
    station: "lounge",
    x: -7.2,
    y: 0,
    z: 6.6,
    yaw: 0.7,
    initialWeapon: "fists",
    palette: {
      skinHex: "#E8BA94",
      hairHex: "#4D3422",
      shirtHex: "#4A8854",
      pantsHex: "#2D2A26",
      accentHex: "#E8C840",
      hairStyle: "afro",
      hasBeard: false,
      hasShades: false,
      patternHex: "#8ED67E",
      pattern: "checker",
    },
  },

  // ---- Mini-Boss: The Pimp (wields Gold Pimp Cane!) ----
  {
    id: "disco-pimp",
    name: "The Pimp",
    archetype: "bruiser",
    station: "lounge",
    x: -6.0,
    y: 0,
    z: -4.8,
    yaw: 0.4,
    initialWeapon: "pimp-cane",
    palette: {
      skinHex: "#9A6240",
      hairHex: "#181412",
      shirtHex: "#6A1B7A",
      vestHex: "#4A1058",
      pantsHex: "#5C166B",
      accentHex: "#F5C438",
      hairStyle: "afro",
      hasBeard: true,
      hasShades: true,
      patternHex: "#F5C438",
      pattern: "stripe",
    },
  },

  // ---- East VIP Balcony Bouncers & VIPs (3, Y = 3.2) ----
  {
    id: "disco-vip-1",
    name: "Club Bouncer",
    archetype: "bruiser",
    station: "mezzanine",
    x: 9.5,
    y: MEZZ_Y,
    z: -0.4,
    yaw: -Math.PI / 2,
    initialWeapon: "fists",
    palette: {
      skinHex: "#C9916B",
      hairHex: "#1A1818",
      shirtHex: "#1D1F26",
      vestHex: "#121318",
      pantsHex: "#181A20",
      accentHex: "#FF38B8",
      hairStyle: "bald",
      hasBeard: false,
      hasShades: true,
    },
  },
  {
    id: "disco-vip-2",
    name: "Vinnie VIP",
    archetype: "patron",
    station: "mezzanine",
    x: 9.5,
    y: MEZZ_Y,
    z: 1.8,
    yaw: -Math.PI / 2,
    initialWeapon: "fists",
    palette: {
      skinHex: "#E4B490",
      hairHex: "#36251A",
      shirtHex: "#E8E2D4",
      vestHex: "#9E2852",
      pantsHex: "#242228",
      accentHex: "#F5C438",
      hairStyle: "short",
      hasBeard: false,
      hasShades: true,
    },
  },
  {
    id: "disco-vip-3",
    name: "Gino VIP",
    archetype: "patron",
    station: "mezzanine",
    x: 10.2,
    y: MEZZ_Y,
    z: 4.1,
    yaw: -Math.PI * 0.75,
    initialWeapon: "fists",
    palette: {
      skinHex: "#D8A27C",
      hairHex: "#221A16",
      shirtHex: "#2858A8",
      pantsHex: "#1E222B",
      accentHex: "#00D8FF",
      hairStyle: "afro",
      hasBeard: true,
      hasShades: true,
    },
  },

  // ---- North VIP Office Bodyguards (2) + Boss "The Black Dragon" ----
  {
    id: "disco-guard-1",
    name: "Shades",
    archetype: "bruiser",
    station: "backroom",
    x: -2.4,
    y: 0,
    z: 10.6,
    yaw: Math.PI,
    initialWeapon: "nunchucks",
    palette: {
      skinHex: "#DFAD88",
      hairHex: "#1A1818",
      shirtHex: "#1E2026",
      vestHex: "#14151A",
      pantsHex: "#181A20",
      accentHex: "#D92828",
      hairStyle: "short",
      hasBeard: false,
      hasShades: true,
    },
  },
  {
    id: "disco-guard-2",
    name: "Knucklehead",
    archetype: "bruiser",
    station: "backroom",
    x: 2.4,
    y: 0,
    z: 10.6,
    yaw: Math.PI,
    initialWeapon: "fists",
    palette: {
      skinHex: "#B57B56",
      hairHex: "#181514",
      shirtHex: "#1E2026",
      vestHex: "#14151A",
      pantsHex: "#181A20",
      accentHex: "#F5C438",
      hairStyle: "bald",
      hasBeard: true,
      hasShades: true,
    },
  },
  {
    id: "boss-black-dragon",
    name: "The Black Dragon",
    archetype: "boss",
    station: "backroom",
    x: 0.4,
    y: 0,
    z: 11.8,
    yaw: Math.PI,
    initialWeapon: "katana",
    palette: {
      skinHex: "#DFB08A",
      hairHex: "#141212",
      shirtHex: "#141418",
      vestHex: "#241E14",
      pantsHex: "#141418",
      accentHex: "#F5C438",
      hairStyle: "bandana",
      hasBeard: false,
      hasShades: true,
      patternHex: "#D92329",
      pattern: "stripe",
    },
  },
];

const DISCO_WEAPONS: readonly WorldWeaponSpawn[] = [
  // Gold Pimp Cane spare on VIP Balcony Table (1)
  { id: "wp-disco-cane", weaponId: "pimp-cane", x: 10.9, y: MEZZ_Y + 0.8, z: 2.2, yaw: 0.4 },
  // Nunchucks (3)
  { id: "wp-disco-nunchucks-se", weaponId: "nunchucks", x: 7.0, y: 0.68, z: -6.05, yaw: 0.6 },
  { id: "wp-disco-nunchucks-dj", weaponId: "nunchucks", x: 4.3, y: 0.72, z: 5.95, yaw: 1.2 },
  { id: "wp-disco-nunchucks-vip", weaponId: "nunchucks", x: -0.6, y: 0.82, z: 13.2, yaw: 0.2 },
  // Cocktail/Beer Bottles (6)
  { id: "wp-disco-bottle-1", weaponId: "beer-bottle", x: -8.6, y: 1.12, z: -2.5, yaw: 0.3 },
  { id: "wp-disco-bottle-2", weaponId: "beer-bottle", x: -8.6, y: 1.12, z: -0.8, yaw: 1.1 },
  { id: "wp-disco-bottle-3", weaponId: "beer-bottle", x: -8.6, y: 1.12, z: 0.9, yaw: 2.0 },
  { id: "wp-disco-bottle-4", weaponId: "beer-bottle", x: -8.6, y: 1.12, z: 2.5, yaw: 0.7 },
  { id: "wp-disco-bottle-sw", weaponId: "beer-bottle", x: -9.6, y: 0.68, z: -5.65, yaw: 1.5 },
  { id: "wp-disco-bottle-nw", weaponId: "beer-bottle", x: -9.6, y: 0.68, z: 5.65, yaw: 2.4 },
  // Bar Stools (3)
  { id: "wp-disco-stool-1", weaponId: "bar-stool", x: -7.4, y: 0.0, z: -2.4, yaw: 0.4 },
  { id: "wp-disco-stool-2", weaponId: "bar-stool", x: -7.4, y: 0.0, z: 0.0, yaw: 1.1 },
  { id: "wp-disco-stool-3", weaponId: "bar-stool", x: -7.4, y: 0.0, z: 2.4, yaw: 2.2 },
  // Wooden Chairs (3)
  { id: "wp-disco-chair-sw", weaponId: "wooden-chair", x: -7.4, y: 0.0, z: -6.6, yaw: 0.5 },
  { id: "wp-disco-chair-se", weaponId: "wooden-chair", x: 5.2, y: 0.0, z: -6.4, yaw: -0.4 },
  { id: "wp-disco-chair-vip", weaponId: "wooden-chair", x: 9.4, y: MEZZ_Y, z: 3.9, yaw: Math.PI },
  // Cleaver, Bat, Cue, Trophy Machete (mounted flush on East VIP Office plaque at X = 4.44)
  { id: "wp-disco-cleaver", weaponId: "kitchen-cleaver", x: -10.4, y: 0.0, z: 2.2, yaw: 0.5 },
  { id: "wp-disco-bat", weaponId: "baseball-bat", x: 7.2, y: 0.72, z: 5.95, yaw: -0.3 },
  { id: "wp-disco-cue", weaponId: "pool-cue", x: 9.3, y: MEZZ_Y, z: 0.6, yaw: 0.2 },
  { id: "wp-disco-machete", weaponId: "machete", x: 4.28, y: 1.15, z: 11.4, yaw: -Math.PI / 2 },
];

const DISCO_DESTRUCTIBLE_PROPS: readonly DestructiblePropSpec[] = [
  {
    id: "prop-disco-table-e1",
    kind: "table",
    x: 6.8,
    y: 0,
    z: -1.8,
    rotY: 0.25,
    radius: 0.52,
    maxHp: 40,
    breakMaterial: "wood",
    dropWeaponId: "wood-leg",
  },
  {
    id: "prop-disco-table-e2",
    kind: "table",
    x: 6.8,
    y: 0,
    z: 2.4,
    rotY: -0.25,
    radius: 0.52,
    maxHp: 40,
    breakMaterial: "wood",
    dropWeaponId: "wood-leg",
  },
  {
    id: "prop-disco-stool-1",
    kind: "bar-stool",
    x: -6.4,
    y: 0,
    z: -2.8,
    rotY: 0.4,
    radius: 0.34,
    maxHp: 24,
    breakMaterial: "wood",
    dropWeaponId: "wood-leg",
  },
  {
    id: "prop-disco-stool-2",
    kind: "bar-stool",
    x: -6.4,
    y: 0,
    z: 2.6,
    rotY: 1.3,
    radius: 0.34,
    maxHp: 24,
    breakMaterial: "wood",
    dropWeaponId: "wood-leg",
  },
  {
    id: "prop-disco-chair-1",
    kind: "wooden-chair",
    x: -5.6,
    y: 0,
    z: 6.2,
    rotY: 0.6,
    radius: 0.36,
    maxHp: 26,
    breakMaterial: "wood",
    dropWeaponId: "wood-leg",
  },
  {
    id: "prop-disco-chair-office",
    kind: "wooden-chair",
    x: -3.2,
    y: 0,
    z: 12.6,
    rotY: Math.PI / 2,
    radius: 0.36,
    maxHp: 26,
    breakMaterial: "wood",
    dropWeaponId: "wood-leg",
  },
  {
    id: "prop-disco-glass-vip-w",
    kind: "glass-partition",
    x: -2.6,
    y: 0,
    z: 7.6,
    rotY: 0.0,
    radius: 0.45,
    maxHp: 18,
    breakMaterial: "glass",
  },
  {
    id: "prop-disco-glass-vip-e",
    kind: "glass-partition",
    x: 2.2,
    y: 0,
    z: 7.6,
    rotY: 0.0,
    radius: 0.45,
    maxHp: 18,
    breakMaterial: "glass",
  },
];

export const DISCO_LEVEL: LevelDefinition = {
  ...DISCO_LAYOUT_SPEC,
  id: "disco",
  title: "The Disco",
  shortName: "THE DISCO",
  bannerTitle: "STUDIO '78 DISCO",
  eraSubtitle: "June 1978",
  tagline: "Burn down the boogie. Own the VIP.",
  accentHex: "#00D8FF",
  bossName: "The Black Dragon",
  bossWeaponLabel: "KATANA",
  calmBadgeLabel: "GROOVY NIGHT",
  brawlBadgeLabel: "DISCO BRAWL",
  calmToast: "GROOVY NIGHT — CRASH THE VIP OR THROW A PUNCH",
  brawlToast: "DISCO BRAWL! PAINT THE DANCE FLOOR RED",
  victoryTitle: "DISCO PAINTED RED!",
  victoryToast: "DISCO PAINTED RED!",
  musicTheme: "disco",
  playerSpawn: {
    x: 0.0,
    y: 0.0,
    z: -7.6,
    yaw: 0.0,
    pitch: -0.02,
  },
  menuCamera: {
    posX: 5.8,
    posY: 3.1,
    posZ: -7.4,
    orbitAmplitudeX: 1.2,
    lookX: -0.6,
    lookY: 1.4,
    lookZ: 0.8,
  },
  bossTriggerRemaining: 8,
  backroomTriggerZ: 9.4,
  backroomBossEnterZ: 9.2,
  bossProfile: BOSS_PROFILES.disco,
  destructibleProps: DISCO_DESTRUCTIBLE_PROPS,
  backroomGuardIds: ["disco-guard-1", "disco-guard-2"],
  provocationPickupIds: ["wp-disco-machete"],
  restrictedTrigger: {
    rects: [
      { minX: -4.5, maxX: 4.5, minZ: 8.6, maxZ: 14.5 },
      { minX: 3.0, maxX: 7.8, minZ: 5.6, maxZ: 8.8 },
    ],
    toast: "DISCO BRAWL! VIP ACCESS DENIED!",
  },
  lighting: {
    clearHex: "#08070D",
    ambientHex: "#161422",
    hemiDiffuseHex: "#C8D8FF",
    hemiGroundHex: "#2E2038",
    hemiIntensity: 0.58,
    keyDiffuseHex: "#E4F6FF",
    keyIntensity: 0.42,
    keyDir: [-0.18, -1.0, 0.22],
    primaryLight: {
      x: 0.0,
      y: 4.4,
      z: 0.0,
      colorHex: "#2AE8FF",
      intensity: 1.05,
      range: 16,
    },
    zoneLights: {
      "main-hall": {
        x: 0.0,
        y: 3.6,
        z: -2.2,
        colorHex: "#FFE040",
        intensity: 0.85,
        range: 14,
      },
      stage: {
        x: 5.4,
        y: 3.2,
        z: 7.0,
        colorHex: "#00FF96",
        intensity: 1.05,
        range: 12,
      },
      mezzanine: {
        x: 10.0,
        y: 5.2,
        z: 1.5,
        colorHex: "#FF38B8",
        intensity: 0.95,
        range: 12,
      },
      backroom: {
        x: 0.0,
        y: 2.8,
        z: 11.8,
        colorHex: "#FFAA44",
        intensity: 0.95,
        range: 11,
      },
    },
  },
  patrons: DISCO_PATRONS,
  weapons: DISCO_WEAPONS,
  resolveNavGoal: resolveDiscoNavGoal,
};

// ============================================================================
// LEVEL 3 — THE PRISON (October 1994, Cellblock 94 Cafeteria)
// ============================================================================

const PRISON_STAIRS: readonly StairRampSpec[] = [
  {
    id: "prison-catwalk-stairs",
    axis: "z",
    startCoord: 1.4,
    endCoord: 6.2,
    minX: -10.2,
    maxX: -8.6,
    minZ: 1.4,
    maxZ: 6.2,
    startY: 0,
    endY: MEZZ_Y,
  },
];

const PRISON_TABLE_CENTERS: readonly {
  readonly id: string;
  readonly x: number;
  readonly z: number;
}[] = [
  { id: "prison-table-1", x: -6.0, z: -5.4 },
  { id: "prison-table-2", x: -1.6, z: -5.4 },
  { id: "prison-table-3", x: -6.0, z: -0.8 },
  { id: "prison-table-4", x: -1.6, z: -0.8 },
  { id: "prison-table-5", x: -6.0, z: 3.8 },
  { id: "prison-table-6", x: -1.6, z: 3.8 },
];
const PRISON_TABLE_HALF = 0.95;
const PRISON_TABLE_H = 0.8;

function buildPrisonSurfaces(): readonly SurfaceRect[] {
  const surfaces: SurfaceRect[] = [
    // Elevated U-shaped Guard Catwalk (West, North, East) + Stair Top Landing
    {
      id: "prison-catwalk-west",
      minX: -13.0,
      maxX: -10.2,
      minZ: -8.6,
      maxZ: 10.0,
      heightY: MEZZ_Y,
      minApproachY: MEZZ_SUPPORT_Y,
      kind: "mezzanine",
    },
    {
      id: "prison-catwalk-north",
      minX: -10.2,
      maxX: 10.2,
      minZ: 7.4,
      maxZ: 10.0,
      heightY: MEZZ_Y,
      minApproachY: MEZZ_SUPPORT_Y,
      kind: "mezzanine",
    },
    {
      id: "prison-catwalk-east",
      minX: 10.2,
      maxX: 13.0,
      minZ: -8.6,
      maxZ: 10.0,
      heightY: MEZZ_Y,
      minApproachY: MEZZ_SUPPORT_Y,
      kind: "mezzanine",
    },
    {
      id: "prison-stairs-top-landing",
      minX: -10.2,
      maxX: -8.6,
      minZ: 6.2,
      maxZ: 7.4,
      heightY: MEZZ_Y,
      minApproachY: MEZZ_SUPPORT_Y,
      kind: "mezzanine",
    },
    // Weight Benches (climbable)
    {
      id: "prison-bench-1",
      minX: 5.4,
      maxX: 7.2,
      minZ: -7.4,
      maxZ: -6.5,
      heightY: 0.52,
      minApproachY: 0.52 - CLIMB_TOL,
      kind: "table",
    },
    {
      id: "prison-bench-2",
      minX: 5.4,
      maxX: 7.2,
      minZ: -4.2,
      maxZ: -3.3,
      heightY: 0.52,
      minApproachY: 0.52 - CLIMB_TOL,
      kind: "table",
    },
    // North Cafeteria Serving Counter
    {
      id: "prison-serving-counter",
      minX: -5.2,
      maxX: 0.6,
      minZ: 7.8,
      maxZ: 8.7,
      heightY: 1.05,
      minApproachY: 1.05 - CLIMB_TOL,
      kind: "counter",
    },
    // North Kitchen Prep Counter
    {
      id: "prison-kitchen-counter",
      minX: -5.5,
      maxX: -4.2,
      minZ: 10.6,
      maxZ: 14.4,
      heightY: 0.96,
      minApproachY: 0.96 - CLIMB_TOL,
      kind: "kitchen",
    },
    // Solitary Holding Cell Concrete Bench (climbable)
    {
      id: "prison-solitary-bench",
      minX: 4.595,
      maxX: 5.445,
      minZ: 12.5,
      maxZ: 14.7,
      heightY: 0.48,
      minApproachY: 0.48 - CLIMB_TOL,
      kind: "table",
    },
  ];

  for (const t of PRISON_TABLE_CENTERS) {
    surfaces.push({
      id: t.id,
      minX: t.x - PRISON_TABLE_HALF,
      maxX: t.x + PRISON_TABLE_HALF,
      minZ: t.z - PRISON_TABLE_HALF,
      maxZ: t.z + PRISON_TABLE_HALF,
      heightY: PRISON_TABLE_H,
      minApproachY: PRISON_TABLE_H - CLIMB_TOL,
      kind: "table",
    });
  }

  return surfaces;
}

function buildPrisonColliders(): readonly BoxCollider[] {
  const railMaxY = MEZZ_Y + RAILING_H;
  const cols: BoxCollider[] = [
    // Outer Cafeteria Walls (X: -13..13, Z: -10..10)
    {
      id: "prison-wall-south",
      minX: -13.6,
      maxX: 13.6,
      minZ: -10.6,
      maxZ: -10.0,
      minY: 0,
      maxY: 7.4,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    {
      id: "prison-wall-west",
      minX: -13.6,
      maxX: -13.0,
      minZ: -10.6,
      maxZ: 10.6,
      minY: 0,
      maxY: 7.4,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    {
      id: "prison-wall-east",
      minX: 13.0,
      maxX: 13.6,
      minZ: -10.6,
      maxZ: 10.6,
      minY: 0,
      maxY: 7.4,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    // North Partition split around Kitchen/Solitary Doorway (X: 0.8 .. 3.4)
    {
      id: "prison-wall-north-west",
      minX: -13.6,
      maxX: 0.8,
      minZ: 10.0,
      maxZ: 10.35,
      minY: 0,
      maxY: 7.4,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    {
      id: "prison-wall-north-east",
      minX: 3.4,
      maxX: 13.6,
      minZ: 10.0,
      maxZ: 10.35,
      minY: 0,
      maxY: 7.4,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    {
      id: "prison-wall-north-lintel",
      minX: 0.8,
      maxX: 3.4,
      minZ: 10.0,
      maxZ: 10.35,
      minY: 2.7,
      maxY: 7.4,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    // North Kitchen & Solitary Wing outer walls (X: -5.5..5.5, Z: 10.0..15.5)
    {
      id: "prison-backroom-north",
      minX: -6.0,
      maxX: 6.0,
      minZ: 15.5,
      maxZ: 16.0,
      minY: 0,
      maxY: 3.6,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    {
      id: "prison-backroom-west",
      minX: -6.0,
      maxX: -5.5,
      minZ: 10.0,
      maxZ: 16.0,
      minY: 0,
      maxY: 3.6,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    {
      id: "prison-backroom-east",
      minX: 5.5,
      maxX: 6.0,
      minZ: 10.0,
      maxZ: 16.0,
      minY: 0,
      maxY: 3.6,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    // Solitary Holding Cell West Bar Divider (leaves south face open for Boss Iron Jaw)
    {
      id: "prison-solitary-divider",
      minX: 1.85,
      maxX: 2.05,
      minZ: 11.6,
      maxZ: 15.5,
      minY: 0,
      maxY: 3.25,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: false,
      kind: "wall",
    },

    // West Cellblock Bars (ground floor only: Y = 0..3.15; Catwalk passes overhead at Y = 3.2)
    {
      id: "prison-cellblock-bars-west",
      minX: -13.0,
      maxX: -11.2,
      minZ: -8.6,
      maxZ: 6.4,
      minY: 0,
      maxY: 3.15,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: false,
      kind: "wall",
    },

    // Weight Room Benches & Squat Rack
    {
      id: "prison-bench-1",
      minX: 5.4,
      maxX: 7.2,
      minZ: -7.4,
      maxZ: -6.5,
      minY: 0,
      maxY: 0.52,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "table",
    },
    {
      id: "prison-bench-2",
      minX: 5.4,
      maxX: 7.2,
      minZ: -4.2,
      maxZ: -3.3,
      minY: 0,
      maxY: 0.52,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "table",
    },
    {
      id: "prison-squat-rack",
      minX: 8.1,
      maxX: 9.1,
      minZ: -6.4,
      maxZ: -4.4,
      minY: 0,
      maxY: 2.2,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: false,
      kind: "stage-prop",
    },

    // North Serving Counter & Kitchen Prep Counter
    {
      id: "prison-serving-counter",
      minX: -5.2,
      maxX: 0.6,
      minZ: 7.8,
      maxZ: 8.7,
      minY: 0,
      maxY: 1.05,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "counter",
    },
    {
      id: "prison-kitchen-counter",
      minX: -5.5,
      maxX: -4.2,
      minZ: 10.6,
      maxZ: 14.4,
      minY: 0,
      maxY: 0.96,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "kitchen",
    },
    // Solitary Holding Cell Concrete Bench (matches levelEnvironments.ts prison-solitary-bench)
    {
      id: "prison-solitary-bench",
      minX: 4.595,
      maxX: 5.445,
      minZ: 12.5,
      maxZ: 14.7,
      minY: 0,
      maxY: 0.48,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "table",
    },

    // Under-stair enclosure (starts at Z = 4.2 where stairY = 1.87m, maxY = 1.25m -> 0.62m margin)
    {
      id: "prison-stairs-under-base",
      minX: -10.2,
      maxX: -8.6,
      minZ: 4.2,
      maxZ: 7.4,
      minY: 0,
      maxY: 1.25,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "stairs-base",
    },

    // Guard Catwalk Railings (open at West stair landing X: -10.2..-8.6, Z = 6.2..7.4)
    {
      id: "prison-railing-west-inner",
      minX: -10.3,
      maxX: -10.1,
      minZ: -8.6,
      maxZ: 6.2,
      minY: MEZZ_Y,
      maxY: railMaxY,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: false,
      kind: "railing",
    },
    {
      id: "prison-railing-west-south",
      minX: -13.0,
      maxX: -10.2,
      minZ: -8.7,
      maxZ: -8.5,
      minY: MEZZ_Y,
      maxY: railMaxY,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: false,
      kind: "railing",
    },
    {
      id: "prison-railing-landing-east",
      minX: -8.7,
      maxX: -8.5,
      minZ: 6.2,
      maxZ: 7.4,
      minY: MEZZ_Y,
      maxY: railMaxY,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: false,
      kind: "railing",
    },
    {
      id: "prison-railing-north-south",
      minX: -8.6,
      maxX: 10.2,
      minZ: 7.3,
      maxZ: 7.5,
      minY: MEZZ_Y,
      maxY: railMaxY,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: false,
      kind: "railing",
    },
    {
      id: "prison-railing-east-inner",
      minX: 10.1,
      maxX: 10.3,
      minZ: -8.6,
      maxZ: 7.4,
      minY: MEZZ_Y,
      maxY: railMaxY,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: false,
      kind: "railing",
    },
    {
      id: "prison-railing-east-south",
      minX: 10.2,
      maxX: 13.0,
      minZ: -8.7,
      maxZ: -8.5,
      minY: MEZZ_Y,
      maxY: railMaxY,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: false,
      kind: "railing",
    },
  ];

  // 6 Bolted Steel Cafeteria Tables
  for (const t of PRISON_TABLE_CENTERS) {
    cols.push({
      id: t.id,
      minX: t.x - PRISON_TABLE_HALF,
      maxX: t.x + PRISON_TABLE_HALF,
      minZ: t.z - PRISON_TABLE_HALF,
      maxZ: t.z + PRISON_TABLE_HALF,
      minY: 0,
      maxY: PRISON_TABLE_H,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "table",
    });
  }

  // Catwalk Dark-Teal Steel I-Beam Support Pillars
  const pillars: readonly { readonly id: string; readonly x: number; readonly z: number }[] = [
    { id: "prison-pillar-e1", x: 10.3, z: -8.4 },
    { id: "prison-pillar-e2", x: 10.3, z: -3.5 },
    { id: "prison-pillar-e3", x: 10.3, z: 2.0 },
    { id: "prison-pillar-e4", x: 10.3, z: 7.4 },
    { id: "prison-pillar-n1", x: 5.0, z: 7.4 },
    { id: "prison-pillar-n2", x: -1.0, z: 7.4 },
    { id: "prison-pillar-n3", x: -6.5, z: 7.4 },
    { id: "prison-pillar-w1", x: -10.3, z: -8.4 },
    { id: "prison-pillar-w2", x: -10.3, z: -3.5 },
    { id: "prison-pillar-w3", x: -10.3, z: -0.4 },
  ];
  const halfPillar = 0.14;
  for (const p of pillars) {
    cols.push({
      id: p.id,
      minX: p.x - halfPillar,
      maxX: p.x + halfPillar,
      minZ: p.z - halfPillar,
      maxZ: p.z + halfPillar,
      minY: 0,
      maxY: MEZZ_Y,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "pillar",
    });
  }

  return cols;
}

const PRISON_SURFACES: readonly SurfaceRect[] = buildPrisonSurfaces();
const PRISON_COLLIDERS: readonly BoxCollider[] = buildPrisonColliders();

const PRISON_LAYOUT_SPEC: LevelLayoutSpec = {
  bounds: {
    mainMinX: -13.0,
    mainMaxX: 13.0,
    mainMinZ: -10.0,
    mainMaxZ: 10.0,
    backroomMinX: -5.5,
    backroomMaxX: 5.5,
    backroomMinZ: 10.0,
    backroomMaxZ: 15.5,
  },
  mezzanineY: MEZZ_Y,
  mezzanineSupportY: MEZZ_SUPPORT_Y,
  railingVaultY: RAILING_VAULT_Y,
  mainCeilingY: 7.0,
  backroomCeilingY: 3.25,
  stageRect: {
    minX: 3.8,
    maxX: 9.6,
    minZ: -9.0,
    maxZ: -1.6,
  },
  surfaces: PRISON_SURFACES,
  colliders: PRISON_COLLIDERS,
  stairs: PRISON_STAIRS,
};

const PRISON_STAIR_MID_X = -9.4;
const PRISON_STAIR_ENTRY_Z = 0.8;
const PRISON_STAIR_TOP_Z = 6.8;

const PRISON_DOOR_CENTER_X = 2.1;

function resolvePrisonNavGoal(
  px: number,
  py: number,
  pz: number,
  tx: number,
  ty: number,
  tz: number,
  out?: MutableLevelNavGoal,
): LevelNavGoal | null {
  const onStairs = isOnStairs(px, pz, PRISON_LAYOUT_SPEC);

  if (py < 2.8 && ty >= 2.1) {
    // Exit North Kitchen/Solitary Wing first if patron is inside backroom while target is on Catwalk
    if (pz >= 9.9) {
      if (px > 1.95 && pz > 11.35) {
        return writeNavGoal(2.65, 10.9, out);
      }
      if (px <= 1.95 && pz > 11.35) {
        return writeNavGoal(1.4, 10.9, out);
      }
      return writeNavGoal(PRISON_DOOR_CENTER_X, 9.1, out);
    }
    if (py < 0.4 && !onStairs) {
      if (px < -8.0 && pz > 3.2) {
        return writeNavGoal(-7.8, PRISON_STAIR_ENTRY_Z, out);
      }
      return writeNavGoal(PRISON_STAIR_MID_X, PRISON_STAIR_ENTRY_Z, out);
    }
    if (pz < 6.4) {
      return writeNavGoal(PRISON_STAIR_MID_X, PRISON_STAIR_TOP_Z, out);
    }
    return writeNavGoal(PRISON_STAIR_MID_X, 8.7, out);
  }

  if ((py >= 2.1 || onStairs) && ty < 1.5) {
    if (px > 10.0 && pz < 7.5) {
      return writeNavGoal(11.5, 8.7, out);
    }
    if (px < -10.1 && pz < 7.5) {
      return writeNavGoal(-11.5, 8.7, out);
    }
    if (pz >= 7.5) {
      if (Math.abs(px - PRISON_STAIR_MID_X) > 0.45) {
        return writeNavGoal(PRISON_STAIR_MID_X, 8.7, out);
      }
      return writeNavGoal(PRISON_STAIR_MID_X, PRISON_STAIR_TOP_Z, out);
    }
    if (Math.abs(px - PRISON_STAIR_MID_X) > 0.45 && pz > 6.1) {
      return writeNavGoal(PRISON_STAIR_MID_X, PRISON_STAIR_TOP_Z, out);
    }
    return writeNavGoal(PRISON_STAIR_MID_X, PRISON_STAIR_ENTRY_Z, out);
  }

  // Same-level U-shaped Guard Catwalk corner & stair top landing routing
  if (py >= 2.1 && ty >= 2.1) {
    // Stepping off West stair top landing onto North catwalk first
    if (pz < 7.4 && px >= -10.2 && px <= -8.6 && (tz >= 7.4 || tx > -8.6 || tx < -10.2)) {
      return writeNavGoal(PRISON_STAIR_MID_X, 8.7, out);
    }
    // East arm -> North/West
    if (px > 10.0 && pz < 7.5 && tx < 9.5) {
      return writeNavGoal(11.5, 8.7, out);
    }
    // West arm -> North/East
    if (px < -10.1 && pz < 7.5 && tx > -9.5) {
      return writeNavGoal(-11.5, 8.7, out);
    }
    // North catwalk -> East arm
    if (pz >= 7.4 && tx > 10.0 && tz < 7.3 && px < 10.4) {
      return writeNavGoal(11.5, 8.7, out);
    }
    // North catwalk -> West arm
    if (pz >= 7.4 && tx < -10.1 && tz < 7.3 && px > -10.4) {
      return writeNavGoal(-11.5, 8.7, out);
    }
    return null;
  }

  // Ground-floor routing: North Kitchen & Solitary Wing (off-center doorway X: 0.8..3.4, divider X = 1.95, Z = 11.6..15.5)
  if (pz >= 9.9 && tz < 9.7) {
    if (px > 1.95 && pz > 11.35) {
      return writeNavGoal(2.65, 10.9, out);
    }
    if (px <= 1.95 && pz > 11.35) {
      return writeNavGoal(1.4, 10.9, out);
    }
    if (Math.abs(px - PRISON_DOOR_CENTER_X) > 0.9 && pz > 10.45) {
      return writeNavGoal(PRISON_DOOR_CENTER_X, 10.65, out);
    }
    return writeNavGoal(PRISON_DOOR_CENTER_X, 9.1, out);
  }

  if (pz <= 10.2 && tz > 10.35) {
    // Clear East of North serving counter (X: -5.2..0.6, Z: 7.8..8.7) if approaching from behind/front
    if (px < 0.9 && pz > 6.8 && pz < 9.4) {
      return writeNavGoal(PRISON_DOOR_CENTER_X, 7.1, out);
    }
    if (Math.abs(px - PRISON_DOOR_CENTER_X) > 0.9 && pz < 9.5) {
      return writeNavGoal(PRISON_DOOR_CENTER_X, 9.1, out);
    }
    return writeNavGoal(PRISON_DOOR_CENTER_X, 10.95, out);
  }

  // Inside Backroom: route around South tip of Solitary bar divider (Z = 11.6) when crossing between Kitchen and Solitary
  if (pz >= 10.1 && tz >= 10.1) {
    if ((px < 1.95 && tx > 2.05) || (px > 2.05 && tx < 1.95)) {
      if (pz > 11.3 || tz > 11.3) {
        return writeNavGoal(PRISON_DOOR_CENTER_X, 10.9, out);
      }
    }
  }

  return null;
}

const PRISON_PATRONS: readonly PatronSpawnSpec[] = [
  // ---- 14 Orange-Jumpsuit Inmates (free-for-all) ----
  {
    id: "inmate-1",
    name: "Shank",
    archetype: "biker",
    station: "table",
    faction: "free-for-all",
    x: -6.0,
    y: 0,
    z: -7.2,
    yaw: 0.0,
    initialWeapon: "fists",
    palette: {
      skinHex: "#DCA680",
      hairHex: "#1E1918",
      shirtHex: "#D85A20",
      pantsHex: "#D85A20",
      accentHex: "#F2E8D4",
      hairStyle: "bald",
      hasBeard: true,
      hasShades: false,
    },
  },
  {
    id: "inmate-2",
    name: "Rocco",
    archetype: "patron",
    station: "table",
    faction: "free-for-all",
    x: -6.0,
    y: 0,
    z: -3.5,
    yaw: Math.PI,
    initialWeapon: "fists",
    palette: {
      skinHex: "#E6B894",
      hairHex: "#3C2A1E",
      shirtHex: "#D85A20",
      pantsHex: "#D85A20",
      accentHex: "#242424",
      hairStyle: "short",
      hasBeard: false,
      hasShades: false,
    },
  },
  {
    id: "inmate-3",
    name: "Tito",
    archetype: "patron",
    station: "table",
    faction: "free-for-all",
    x: -3.8,
    y: 0,
    z: -5.4,
    yaw: -Math.PI / 2,
    initialWeapon: "fists",
    palette: {
      skinHex: "#B87E58",
      hairHex: "#181412",
      shirtHex: "#D85A20",
      pantsHex: "#D85A20",
      accentHex: "#EAE2D0",
      hairStyle: "bandana",
      hasBeard: true,
      hasShades: false,
    },
  },
  {
    id: "inmate-4",
    name: "Chico",
    archetype: "biker",
    station: "table",
    faction: "free-for-all",
    x: -1.6,
    y: 0,
    z: -7.2,
    yaw: 0.15,
    initialWeapon: "fists",
    palette: {
      skinHex: "#C98F68",
      hairHex: "#201A17",
      shirtHex: "#D85A20",
      pantsHex: "#D85A20",
      accentHex: "#222428",
      hairStyle: "beanie",
      hasBeard: false,
      hasShades: false,
    },
  },
  {
    id: "inmate-5",
    name: "Mugsy",
    archetype: "patron",
    station: "table",
    faction: "free-for-all",
    x: -1.6,
    y: 0,
    z: -3.2,
    yaw: Math.PI,
    initialWeapon: "fists",
    palette: {
      skinHex: "#E8BC98",
      hairHex: "#6B4528",
      shirtHex: "#D85A20",
      pantsHex: "#D85A20",
      accentHex: "#F0EAE0",
      hairStyle: "short",
      hasBeard: true,
      hasShades: false,
    },
  },
  {
    id: "inmate-6",
    name: "Scrappy",
    archetype: "biker",
    station: "table",
    faction: "free-for-all",
    x: -6.0,
    y: 0,
    z: 1.3,
    yaw: Math.PI,
    initialWeapon: "fists",
    palette: {
      skinHex: "#965E3E",
      hairHex: "#161312",
      shirtHex: "#D85A20",
      pantsHex: "#D85A20",
      accentHex: "#EAE2D0",
      hairStyle: "bald",
      hasBeard: false,
      hasShades: false,
    },
  },
  {
    id: "inmate-7",
    name: "Vinnie",
    archetype: "patron",
    station: "table",
    faction: "free-for-all",
    x: -3.8,
    y: 0,
    z: -0.8,
    yaw: Math.PI / 2,
    initialWeapon: "fists",
    palette: {
      skinHex: "#E0AE88",
      hairHex: "#2D211B",
      shirtHex: "#D85A20",
      pantsHex: "#D85A20",
      accentHex: "#2A2C32",
      hairStyle: "short",
      hasBeard: false,
      hasShades: false,
    },
  },
  {
    id: "inmate-8",
    name: "Louie",
    archetype: "patron",
    station: "table",
    faction: "free-for-all",
    x: -1.6,
    y: 0,
    z: 1.4,
    yaw: 0.0,
    initialWeapon: "fists",
    palette: {
      skinHex: "#D49B74",
      hairHex: "#1E1917",
      shirtHex: "#D85A20",
      pantsHex: "#D85A20",
      accentHex: "#F2ECE0",
      hairStyle: "bandana",
      hasBeard: true,
      hasShades: false,
    },
  },
  {
    id: "inmate-9",
    name: "Spud",
    archetype: "biker",
    station: "table",
    faction: "free-for-all",
    x: -6.0,
    y: 0,
    z: 5.7,
    yaw: Math.PI,
    initialWeapon: "fists",
    palette: {
      skinHex: "#EBC09D",
      hairHex: "#7A5230",
      shirtHex: "#D85A20",
      pantsHex: "#D85A20",
      accentHex: "#2B2D33",
      hairStyle: "beanie",
      hasBeard: true,
      hasShades: false,
    },
  },
  {
    id: "inmate-10",
    name: "Lefty",
    archetype: "patron",
    station: "table",
    faction: "free-for-all",
    x: -3.8,
    y: 0,
    z: 3.8,
    yaw: -Math.PI / 2,
    initialWeapon: "fists",
    palette: {
      skinHex: "#A86E4A",
      hairHex: "#151211",
      shirtHex: "#D85A20",
      pantsHex: "#D85A20",
      accentHex: "#EAE2D4",
      hairStyle: "short",
      hasBeard: false,
      hasShades: false,
    },
  },
  {
    id: "inmate-11",
    name: "Twitch",
    archetype: "patron",
    station: "table",
    faction: "free-for-all",
    x: -1.6,
    y: 0,
    z: 5.8,
    yaw: Math.PI,
    initialWeapon: "fists",
    palette: {
      skinHex: "#DFAD88",
      hairHex: "#422E20",
      shirtHex: "#D85A20",
      pantsHex: "#D85A20",
      accentHex: "#24262C",
      hairStyle: "mohawk",
      hasBeard: false,
      hasShades: false,
    },
  },
  {
    id: "inmate-12",
    name: "Brutus",
    archetype: "biker",
    station: "table",
    faction: "free-for-all",
    x: -8.0,
    y: 0,
    z: -2.8,
    yaw: Math.PI / 2,
    initialWeapon: "fists",
    palette: {
      skinHex: "#C78D66",
      hairHex: "#1B1715",
      shirtHex: "#D85A20",
      pantsHex: "#D85A20",
      accentHex: "#F0EAE0",
      hairStyle: "bald",
      hasBeard: true,
      hasShades: false,
    },
  },
  {
    id: "inmate-13",
    name: "Slick",
    archetype: "patron",
    station: "table",
    faction: "free-for-all",
    x: 1.4,
    y: 0,
    z: -3.6,
    yaw: -0.6,
    initialWeapon: "fists",
    palette: {
      skinHex: "#E3B28C",
      hairHex: "#241C18",
      shirtHex: "#D85A20",
      pantsHex: "#D85A20",
      accentHex: "#22242A",
      hairStyle: "ponytail",
      hasBeard: false,
      hasShades: false,
    },
  },
  {
    id: "inmate-14",
    name: "Gator",
    archetype: "biker",
    station: "table",
    faction: "free-for-all",
    x: 2.0,
    y: 0,
    z: 3.2,
    yaw: -1.4,
    initialWeapon: "fists",
    palette: {
      skinHex: "#9E6644",
      hairHex: "#161312",
      shirtHex: "#D85A20",
      pantsHex: "#D85A20",
      accentHex: "#EAE4D8",
      hairStyle: "bandana",
      hasBeard: true,
      hasShades: false,
    },
  },

  // ---- 3 Muscle Inmates (white sleeveless tanks + orange pants) ----
  {
    id: "muscle-inmate-1",
    name: "Big Bubba",
    archetype: "bruiser",
    station: "weight-room",
    faction: "free-for-all",
    x: 4.6,
    y: 0,
    z: -5.6,
    yaw: Math.PI / 2,
    initialWeapon: "fists",
    palette: {
      skinHex: "#C68B64",
      hairHex: "#1A1614",
      shirtHex: "#EAE6DD",
      pantsHex: "#D85A20",
      accentHex: "#2B2D33",
      hairStyle: "bald",
      hasBeard: true,
      hasShades: false,
      sleeveless: true,
    },
  },
  {
    id: "muscle-inmate-2",
    name: "Flex",
    archetype: "bruiser",
    station: "weight-room",
    faction: "free-for-all",
    x: 7.2,
    y: 0,
    z: -5.4,
    yaw: -Math.PI / 2,
    initialWeapon: "fists",
    palette: {
      skinHex: "#945C3C",
      hairHex: "#141110",
      shirtHex: "#EAE6DD",
      pantsHex: "#D85A20",
      accentHex: "#D85A20",
      hairStyle: "short",
      hasBeard: false,
      hasShades: false,
      sleeveless: true,
    },
  },
  {
    id: "muscle-inmate-3",
    name: "Crusher Joe",
    archetype: "bruiser",
    station: "table",
    faction: "free-for-all",
    x: 1.8,
    y: 0,
    z: -0.2,
    yaw: -Math.PI * 0.4,
    initialWeapon: "fists",
    palette: {
      skinHex: "#DFA984",
      hairHex: "#2C201A",
      shirtHex: "#EAE6DD",
      pantsHex: "#D85A20",
      accentHex: "#24262C",
      hairStyle: "bandana",
      hasBeard: true,
      hasShades: false,
      sleeveless: true,
    },
  },

  // ---- 5 Blue-Uniform Prison Guards (faction: "guard", wielding police-baton) ----
  {
    id: "guard-floor-1",
    name: "Officer Vance",
    archetype: "guard",
    station: "table",
    faction: "guard",
    x: 8.6,
    y: 0,
    z: -2.0,
    yaw: -Math.PI / 2,
    initialWeapon: "police-baton",
    palette: {
      skinHex: "#E2B28D",
      hairHex: "#2A2018",
      shirtHex: "#5A6E92",
      pantsHex: "#1F2838",
      accentHex: "#F0C848",
      hairStyle: "guard-cap",
      hasBeard: false,
      hasShades: true,
      hasBadge: true,
    },
  },
  {
    id: "guard-floor-2",
    name: "Officer Cole",
    archetype: "guard",
    station: "table",
    faction: "guard",
    x: 8.2,
    y: 0,
    z: 4.8,
    yaw: -Math.PI * 0.7,
    initialWeapon: "police-baton",
    palette: {
      skinHex: "#A46B48",
      hairHex: "#181412",
      shirtHex: "#5A6E92",
      pantsHex: "#1F2838",
      accentHex: "#F0C848",
      hairStyle: "guard-cap",
      hasBeard: true,
      hasShades: false,
      hasBadge: true,
    },
  },
  {
    id: "guard-kitchen",
    name: "Officer Morales",
    archetype: "guard",
    station: "table",
    faction: "guard",
    x: 2.8,
    y: 0,
    z: 6.6,
    yaw: Math.PI,
    initialWeapon: "police-baton",
    palette: {
      skinHex: "#D49B74",
      hairHex: "#1E1917",
      shirtHex: "#5A6E92",
      pantsHex: "#1F2838",
      accentHex: "#F0C848",
      hairStyle: "guard-cap",
      hasBeard: false,
      hasShades: true,
      hasBadge: true,
    },
  },
  {
    id: "guard-catwalk-east",
    name: "Sgt. Briggs",
    archetype: "guard",
    station: "catwalk",
    faction: "guard",
    x: 11.5,
    y: MEZZ_Y,
    z: -1.2,
    yaw: -Math.PI / 2,
    initialWeapon: "pistol",
    palette: {
      skinHex: "#E6B894",
      hairHex: "#52463E",
      shirtHex: "#5A6E92",
      pantsHex: "#1F2838",
      accentHex: "#F0C848",
      hairStyle: "guard-cap",
      hasBeard: true,
      hasShades: true,
      hasBadge: true,
    },
  },
  {
    id: "guard-catwalk-north",
    name: "Officer Kowalski",
    archetype: "guard",
    station: "catwalk",
    faction: "guard",
    x: -2.5,
    y: MEZZ_Y,
    z: 8.7,
    yaw: Math.PI,
    initialWeapon: "pistol",
    palette: {
      skinHex: "#DFAD88",
      hairHex: "#3E2C20",
      shirtHex: "#5A6E92",
      pantsHex: "#1F2838",
      accentHex: "#F0C848",
      hairStyle: "guard-cap",
      hasBeard: false,
      hasShades: false,
      hasBadge: true,
    },
  },

  // ---- Prison Cook (1) & Solitary Boss "Iron Jaw" (1) ----
  {
    id: "prison-cook",
    name: "Cookie",
    archetype: "bartender",
    station: "backroom",
    faction: "free-for-all",
    x: -2.4,
    y: 0,
    z: 12.2,
    yaw: Math.PI / 2,
    initialWeapon: "kitchen-cleaver",
    palette: {
      skinHex: "#E2B18C",
      hairHex: "#4A3C34",
      shirtHex: "#EFEBE0",
      pantsHex: "#D85A20",
      accentHex: "#9E2A20",
      hairStyle: "cap",
      hasBeard: true,
      hasShades: false,
      hasApron: true,
    },
  },
  {
    id: "boss-iron-jaw",
    name: "Iron Jaw",
    archetype: "boss",
    station: "backroom",
    faction: "free-for-all",
    x: 3.6,
    y: 0,
    z: 13.0,
    yaw: Math.PI,
    initialWeapon: "machete",
    palette: {
      skinHex: "#C98F6A",
      hairHex: "#7A848E",
      shirtHex: "#EAE6DD",
      pantsHex: "#D85A20",
      accentHex: "#B8C4CE",
      hairStyle: "bald",
      hasBeard: true,
      hasShades: false,
      sleeveless: true,
    },
  },
];

const PRISON_WEAPONS: readonly WorldWeaponSpawn[] = [
  // Cafeteria Trays (6)
  {
    id: "wp-prison-tray-1",
    weaponId: "cafeteria-tray",
    x: -6.0,
    y: PRISON_TABLE_H,
    z: -5.4,
    yaw: 0.2,
  },
  {
    id: "wp-prison-tray-2",
    weaponId: "cafeteria-tray",
    x: -1.6,
    y: PRISON_TABLE_H,
    z: -5.4,
    yaw: 1.1,
  },
  {
    id: "wp-prison-tray-3",
    weaponId: "cafeteria-tray",
    x: -6.0,
    y: PRISON_TABLE_H,
    z: -0.8,
    yaw: -0.4,
  },
  {
    id: "wp-prison-tray-4",
    weaponId: "cafeteria-tray",
    x: -1.6,
    y: PRISON_TABLE_H,
    z: -0.8,
    yaw: 0.8,
  },
  {
    id: "wp-prison-tray-5",
    weaponId: "cafeteria-tray",
    x: -6.0,
    y: PRISON_TABLE_H,
    z: 3.8,
    yaw: 1.9,
  },
  { id: "wp-prison-tray-6", weaponId: "cafeteria-tray", x: -2.4, y: 1.05, z: 8.25, yaw: 0.0 },
  // Iron Dumbbells (4) on Weight Room benches & rubber mat
  { id: "wp-prison-dumbbell-1", weaponId: "dumbbell", x: 5.9, y: 0.52, z: -6.95, yaw: 0.3 },
  { id: "wp-prison-dumbbell-2", weaponId: "dumbbell", x: 6.5, y: 0.52, z: -3.75, yaw: 1.2 },
  { id: "wp-prison-dumbbell-3", weaponId: "dumbbell", x: 4.6, y: 0.0, z: -3.0, yaw: 0.7 },
  { id: "wp-prison-dumbbell-4", weaponId: "dumbbell", x: 7.8, y: 0.0, z: -7.8, yaw: -0.5 },
  // Spare Nightsticks on Guard Catwalk (2)
  { id: "wp-prison-baton-east", weaponId: "police-baton", x: 11.5, y: MEZZ_Y, z: 4.4, yaw: 0.4 },
  { id: "wp-prison-baton-west", weaponId: "police-baton", x: -11.5, y: MEZZ_Y, z: -2.5, yaw: 1.4 },
  // Kitchen Cleavers (2)
  { id: "wp-prison-cleaver-1", weaponId: "kitchen-cleaver", x: -4.6, y: 0.96, z: 11.4, yaw: 0.3 },
  { id: "wp-prison-cleaver-2", weaponId: "kitchen-cleaver", x: -4.6, y: 0.96, z: 13.2, yaw: 1.1 },
  // Contraband Bottles (3)
  {
    id: "wp-prison-bottle-1",
    weaponId: "beer-bottle",
    x: -1.6,
    y: PRISON_TABLE_H,
    z: 3.8,
    yaw: 0.5,
  },
  { id: "wp-prison-bottle-2", weaponId: "beer-bottle", x: -0.4, y: 1.05, z: 8.25, yaw: 1.8 },
  { id: "wp-prison-bottle-3", weaponId: "beer-bottle", x: -1.4, y: 0.0, z: 11.0, yaw: 0.9 },
  // Lead Pipe / Bat behind squat rack (1) + Cafeteria Tray & Yard Dumbbell (2)
  { id: "wp-prison-bat", weaponId: "baseball-bat", x: 8.6, y: 0.0, z: -7.4, yaw: 0.2 },
  { id: "wp-prison-chair", weaponId: "cafeteria-tray", x: 4.2, y: 0.0, z: 8.6, yaw: Math.PI },
  { id: "wp-prison-stool", weaponId: "dumbbell", x: -4.2, y: 0.0, z: 9.2, yaw: 0.6 },
  // Guard Armory Firearms: NE Guard Room Shotgun (1) + Catwalk & Security Corridor Pistols (2)
  { id: "wp-prison-shotgun", weaponId: "shotgun", x: 8.6, y: 0.0, z: 8.8, yaw: -0.4 },
  { id: "wp-prison-pistol-catwalk", weaponId: "pistol", x: 4.5, y: MEZZ_Y, z: 8.7, yaw: 0.3 },
  {
    id: "wp-prison-pistol-armory",
    weaponId: "pistol",
    x: 11.4,
    y: 0.0,
    z: 1.8,
    yaw: -Math.PI / 2,
  },
];

const PRISON_DESTRUCTIBLE_PROPS: readonly DestructiblePropSpec[] = [
  {
    id: "prop-prison-table-1",
    kind: "table",
    x: 4.6,
    y: 0,
    z: 3.6,
    rotY: 0.0,
    radius: 0.54,
    maxHp: 45,
    breakMaterial: "wood",
    dropWeaponId: "wood-leg",
  },
  {
    id: "prop-prison-table-2",
    kind: "table",
    x: -0.4,
    y: 0,
    z: 13.6,
    rotY: 0.0,
    radius: 0.54,
    maxHp: 45,
    breakMaterial: "wood",
    dropWeaponId: "wood-leg",
  },
  {
    id: "prop-prison-glass-3",
    kind: "glass-partition",
    x: 4.6,
    y: 0,
    z: 2.5,
    rotY: 0.5,
    radius: 0.45,
    maxHp: 22,
    breakMaterial: "glass",
  },
  {
    id: "prop-prison-table-3",
    kind: "table",
    x: -8.4,
    y: 0,
    z: -6.2,
    rotY: 0.0,
    radius: 0.48,
    maxHp: 42,
    breakMaterial: "wood",
    dropWeaponId: "wood-leg",
  },
  {
    id: "prop-prison-glass-4",
    kind: "glass-partition",
    x: 5.8,
    y: 0,
    z: 6.2,
    rotY: 0.0,
    radius: 0.45,
    maxHp: 22,
    breakMaterial: "glass",
  },
  {
    id: "prop-prison-table-4",
    kind: "table",
    x: -8.4,
    y: 0,
    z: -0.4,
    rotY: Math.PI / 2,
    radius: 0.48,
    maxHp: 42,
    breakMaterial: "wood",
    dropWeaponId: "wood-leg",
  },
  {
    id: "prop-prison-glass-1",
    kind: "glass-partition",
    x: -2.3,
    y: 0,
    z: 7.3,
    rotY: 0.0,
    radius: 0.45,
    maxHp: 22,
    breakMaterial: "glass",
  },
  {
    id: "prop-prison-glass-2",
    kind: "glass-partition",
    x: 5.4,
    y: 0,
    z: -0.6,
    rotY: 0.0,
    radius: 0.45,
    maxHp: 22,
    breakMaterial: "glass",
  },
];

export const PRISON_LEVEL: LevelDefinition = {
  ...PRISON_LAYOUT_SPEC,
  id: "prison",
  title: "The Prison",
  shortName: "THE PRISON",
  bannerTitle: "CELLBLOCK 94 PRISON",
  eraSubtitle: "October 1994",
  tagline: "Cross the yellow line. Start a riot.",
  accentHex: "#E8A020",
  bossName: "Iron Jaw",
  bossWeaponLabel: "MACHETE",
  calmBadgeLabel: "CHOW TIME",
  brawlBadgeLabel: "PRISON RIOT",
  calmToast: "CHOW TIME — STAY BEHIND THE YELLOW LINE",
  brawlToast: "PRISON RIOT! CELLBLOCK LOCKDOWN!",
  victoryTitle: "PRISON PAINTED RED!",
  victoryToast: "PRISON PAINTED RED!",
  musicTheme: "prison",
  playerSpawn: {
    x: 1.8,
    y: 0.0,
    z: -7.8,
    yaw: -0.18,
    pitch: -0.02,
  },
  menuCamera: {
    posX: 8.6,
    posY: 4.35,
    posZ: -8.2,
    orbitAmplitudeX: 1.2,
    lookX: -2.4,
    lookY: 1.25,
    lookZ: 1.4,
  },
  bossTriggerRemaining: 8,
  backroomTriggerZ: 10.4,
  backroomBossEnterZ: 10.2,
  bossProfile: BOSS_PROFILES.prison,
  destructibleProps: PRISON_DESTRUCTIBLE_PROPS,
  backroomGuardIds: ["prison-cook"],
  restrictedTrigger: {
    rects: [
      { minX: 9.65, maxX: 13.0, minZ: -10.0, maxZ: 10.0 },
      { minX: 4.0, maxX: 13.0, minZ: 7.65, maxZ: 10.0 },
      { minX: -13.0, maxX: 13.0, minZ: -10.0, maxZ: 10.0, minY: 2.0 },
    ],
    toast: "PRISON RIOT! YOU CROSSED THE YELLOW LINE!",
  },
  lighting: {
    clearHex: "#2C3034",
    ambientHex: "#545856",
    hemiDiffuseHex: "#FAF4E4",
    hemiGroundHex: "#A8B2AE",
    hemiIntensity: 0.88,
    keyDiffuseHex: "#FFF8EC",
    keyIntensity: 0.58,
    keyDir: [-0.25, -1.0, 0.22],
    primaryLight: {
      x: -3.5,
      y: 5.4,
      z: -1.0,
      colorHex: "#FFF6DC",
      intensity: 0.85,
      range: 24,
    },
    zoneLights: {
      "main-hall": {
        x: -2.0,
        y: 5.0,
        z: 1.0,
        colorHex: "#EDF6EE",
        intensity: 0.68,
        range: 22,
      },
      stage: {
        x: 6.8,
        y: 4.4,
        z: -5.4,
        colorHex: "#DCEAF8",
        intensity: 0.65,
        range: 16,
      },
      mezzanine: {
        x: 11.0,
        y: 5.8,
        z: 0.0,
        colorHex: "#FFECB8",
        intensity: 0.72,
        range: 18,
      },
      backroom: {
        x: 0.0,
        y: 2.9,
        z: 12.6,
        colorHex: "#E6F0FA",
        intensity: 0.85,
        range: 15,
      },
    },
  },
  patrons: PRISON_PATRONS,
  weapons: PRISON_WEAPONS,
  resolveNavGoal: resolvePrisonNavGoal,
};

const LEVEL_DEFINITIONS: Readonly<Record<LevelId, LevelDefinition>> = {
  "biker-bar": BIKER_BAR_LEVEL,
  disco: DISCO_LEVEL,
  prison: PRISON_LEVEL,
};

export function getLevelDefinition(id: LevelId): LevelDefinition {
  return LEVEL_DEFINITIONS[id];
}
