import {
  BAR_BACKROOM_CEILING_Y,
  BAR_BACKROOM_DOOR_HALF_WIDTH,
  BAR_BACKROOM_DOOR_HEIGHT,
  BAR_BACKROOM_MAX_X,
  BAR_BACKROOM_MAX_Z,
  BAR_BACKROOM_MIN_X,
  BAR_BACKROOM_MIN_Z,
  BAR_COUNTER_HEIGHT,
  BAR_MAIN_CEILING_Y,
  BAR_MAIN_MAX_X,
  BAR_MAIN_MAX_Z,
  BAR_MAIN_MIN_X,
  BAR_MAIN_MIN_Z,
  BAR_MEZZANINE_NORTH_MIN_Z,
  BAR_MEZZANINE_RAILING_H,
  BAR_MEZZANINE_WEST_MAX_X,
  BAR_MEZZANINE_WEST_MIN_Z,
  BAR_MEZZANINE_Y,
  BAR_POOL_TABLE_HEIGHT,
  BAR_STAGE_HEIGHT,
  BAR_STAGE_MAX_X,
  BAR_STAGE_MAX_Z,
  BAR_STAGE_MIN_X,
  BAR_STAGE_MIN_Z,
  BAR_STAIRS_END_X,
  BAR_STAIRS_LANDING_MIN_X,
  BAR_STAIRS_MAX_Z,
  BAR_STAIRS_MIN_Z,
  BAR_STAIRS_START_X,
  BAR_TABLE_HEIGHT,
  type BreakMaterial,
  type PickupWeaponId,
} from "./config.ts";

export type BarZone = "main-hall" | "stage" | "mezzanine" | "backroom";

export type DestructiblePropKind = "table" | "bar-stool" | "wooden-chair" | "glass-partition";

export interface DestructiblePropSpec {
  readonly id: string;
  readonly kind: DestructiblePropKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotY: number;
  readonly radius: number;
  readonly maxHp: number;
  readonly breakMaterial: Exclude<BreakMaterial, "none">;
  readonly dropWeaponId?: PickupWeaponId;
}

export interface DestructiblePropColliderLike {
  readonly id: string;
  readonly kind: DestructiblePropKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly broken: boolean;
}

type ColliderKind =
  | "wall"
  | "counter"
  | "table"
  | "pool-table"
  | "pillar"
  | "railing"
  | "kitchen"
  | "couch"
  | "stage-prop"
  | "stairs-base";

export interface BoxCollider {
  readonly id: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly minY: number;
  readonly maxY: number;
  readonly blocksMovement: boolean;
  readonly blocksSight: boolean;
  readonly climbableTop: boolean;
  readonly kind: ColliderKind;
}

export interface SurfaceRect {
  readonly id: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly heightY: number;
  readonly minApproachY: number;
  readonly kind: "mezzanine" | "stage" | "counter" | "table" | "pool-table" | "kitchen" | "couch";
}

export interface StairRampSpec {
  readonly id: string;
  readonly axis: "x" | "z";
  /** World coordinate along `axis` where elevation equals `startY`. */
  readonly startCoord: number;
  /** World coordinate along `axis` where elevation equals `endY`. */
  readonly endCoord: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly startY: number;
  readonly endY: number;
}

interface LevelBounds {
  readonly mainMinX: number;
  readonly mainMaxX: number;
  readonly mainMinZ: number;
  readonly mainMaxZ: number;
  readonly backroomMinX: number;
  readonly backroomMaxX: number;
  readonly backroomMinZ: number;
  readonly backroomMaxZ: number;
}

interface StageRect {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

interface OverheadRect {
  readonly id: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly bottomY: number;
}

export interface LevelLayoutSpec {
  readonly bounds: LevelBounds;
  readonly mezzanineY: number;
  readonly mezzanineSupportY: number;
  readonly railingVaultY: number;
  readonly mainCeilingY?: number;
  readonly backroomCeilingY?: number;
  readonly overheads?: readonly OverheadRect[];
  readonly stageRect: StageRect;
  readonly surfaces: readonly SurfaceRect[];
  readonly colliders: readonly BoxCollider[];
  readonly stairs: readonly StairRampSpec[];
}

export interface MoveResult {
  readonly x: number;
  readonly z: number;
  readonly hitWall: boolean;
  readonly hitNormalX: number;
  readonly hitNormalZ: number;
}

export interface MutableMoveResult {
  x: number;
  z: number;
  hitWall: boolean;
  hitNormalX: number;
  hitNormalZ: number;
}

export interface WallRayHit {
  readonly hit: boolean;
  readonly distance: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly normalX: number;
  readonly normalY: number;
  readonly normalZ: number;
  readonly colliderId: string;
}

const ACTOR_HEIGHT = 1.75;
const CLIMB_STEP_TOLERANCE = 0.35;
const RAILING_VAULT_Y = BAR_MEZZANINE_Y + 0.48; // 3.68 m (blocks walking at 3.2m, clearable by jump or kick launch)
const STAIR_STEP_TOLERANCE = 0.72;
const MEZZANINE_SUPPORT_Y = 2.1;

const MEZZANINE_PILLARS: readonly {
  readonly id: string;
  readonly x: number;
  readonly z: number;
}[] = [
  { id: "pillar-nw", x: -8.8, z: 5.2 },
  { id: "pillar-n1", x: -4.0, z: 5.2 },
  { id: "pillar-n2", x: 0.5, z: 5.2 },
  { id: "pillar-n3", x: 4.7, z: 5.2 },
  { id: "pillar-ne", x: 10.7, z: 5.2 },
  { id: "pillar-w1", x: -8.8, z: 0.5 },
  { id: "pillar-w2", x: -8.8, z: -4.0 },
  { id: "pillar-sw", x: -8.8, z: -7.4 },
];

function buildBarSurfaces(): readonly SurfaceRect[] {
  const mezzTableY = BAR_MEZZANINE_Y + BAR_TABLE_HEIGHT;
  return [
    // L-shaped Mezzanine Balcony decks
    {
      id: "mezzanine-north",
      minX: BAR_MAIN_MIN_X,
      maxX: BAR_MAIN_MAX_X,
      minZ: BAR_MEZZANINE_NORTH_MIN_Z,
      maxZ: BAR_MAIN_MAX_Z,
      heightY: BAR_MEZZANINE_Y,
      minApproachY: MEZZANINE_SUPPORT_Y,
      kind: "mezzanine",
    },
    {
      id: "mezzanine-west",
      minX: BAR_MAIN_MIN_X,
      maxX: BAR_MEZZANINE_WEST_MAX_X,
      minZ: BAR_MEZZANINE_WEST_MIN_Z,
      maxZ: BAR_MEZZANINE_NORTH_MIN_Z,
      heightY: BAR_MEZZANINE_Y,
      minApproachY: MEZZANINE_SUPPORT_Y,
      kind: "mezzanine",
    },
    // Flat landing at top of stairs
    {
      id: "stairs-top-landing",
      minX: BAR_STAIRS_LANDING_MIN_X,
      maxX: BAR_STAIRS_END_X,
      minZ: BAR_STAIRS_MIN_Z,
      maxZ: BAR_STAIRS_MAX_Z,
      heightY: BAR_MEZZANINE_Y,
      minApproachY: MEZZANINE_SUPPORT_Y,
      kind: "mezzanine",
    },
    // Raised Band Stage (walk-up platform)
    {
      id: "band-stage",
      minX: BAR_STAGE_MIN_X,
      maxX: BAR_STAGE_MAX_X,
      minZ: BAR_STAGE_MIN_Z,
      maxZ: BAR_STAGE_MAX_Z,
      heightY: BAR_STAGE_HEIGHT,
      minApproachY: -0.5,
      kind: "stage",
    },
    // Island Bar Counter (hollow U-shape with North-West service gap X: -7.2..-6.0)
    {
      id: "bar-counter-east",
      minX: -4.0,
      maxX: -3.2,
      minZ: -3.2,
      maxZ: 2.2,
      heightY: BAR_COUNTER_HEIGHT,
      minApproachY: BAR_COUNTER_HEIGHT - CLIMB_STEP_TOLERANCE,
      kind: "counter",
    },
    {
      id: "bar-counter-west",
      minX: -8.0,
      maxX: -7.2,
      minZ: -3.2,
      maxZ: 2.2,
      heightY: BAR_COUNTER_HEIGHT,
      minApproachY: BAR_COUNTER_HEIGHT - CLIMB_STEP_TOLERANCE,
      kind: "counter",
    },
    {
      id: "bar-counter-south",
      minX: -7.2,
      maxX: -4.0,
      minZ: -3.2,
      maxZ: -2.4,
      heightY: BAR_COUNTER_HEIGHT,
      minApproachY: BAR_COUNTER_HEIGHT - CLIMB_STEP_TOLERANCE,
      kind: "counter",
    },
    {
      id: "bar-counter-north",
      minX: -6.0,
      maxX: -4.0,
      minZ: 1.4,
      maxZ: 2.2,
      heightY: BAR_COUNTER_HEIGHT,
      minApproachY: BAR_COUNTER_HEIGHT - CLIMB_STEP_TOLERANCE,
      kind: "counter",
    },
    // Pool Tables A & B
    {
      id: "pool-table-a",
      minX: -2.9,
      maxX: -0.3,
      minZ: 1.875,
      maxZ: 3.325,
      heightY: BAR_POOL_TABLE_HEIGHT,
      minApproachY: BAR_POOL_TABLE_HEIGHT - CLIMB_STEP_TOLERANCE,
      kind: "pool-table",
    },
    {
      id: "pool-table-b",
      minX: 0.9,
      maxX: 3.5,
      minZ: 1.875,
      maxZ: 3.325,
      heightY: BAR_POOL_TABLE_HEIGHT,
      minApproachY: BAR_POOL_TABLE_HEIGHT - CLIMB_STEP_TOLERANCE,
      kind: "pool-table",
    },
    // Main Floor Long Wooden Tables
    {
      id: "table-main-1",
      minX: -5.1,
      maxX: -2.1,
      minZ: -5.525,
      maxZ: -4.475,
      heightY: BAR_TABLE_HEIGHT,
      minApproachY: BAR_TABLE_HEIGHT - CLIMB_STEP_TOLERANCE,
      kind: "table",
    },
    {
      id: "table-main-2",
      minX: 0.1,
      maxX: 3.1,
      minZ: -4.925,
      maxZ: -3.875,
      heightY: BAR_TABLE_HEIGHT,
      minApproachY: BAR_TABLE_HEIGHT - CLIMB_STEP_TOLERANCE,
      kind: "table",
    },
    {
      id: "table-main-3",
      minX: 4.3,
      maxX: 6.9,
      minZ: -1.125,
      maxZ: -0.075,
      heightY: BAR_TABLE_HEIGHT,
      minApproachY: BAR_TABLE_HEIGHT - CLIMB_STEP_TOLERANCE,
      kind: "table",
    },
    // Upstairs Mezzanine Tables
    {
      id: "table-mezz-north",
      minX: -2.0,
      maxX: 1.0,
      minZ: 6.7,
      maxZ: 7.75,
      heightY: mezzTableY,
      minApproachY: mezzTableY - CLIMB_STEP_TOLERANCE,
      kind: "table",
    },
    {
      id: "table-mezz-west",
      minX: -11.2,
      maxX: -10.15,
      minZ: -4.2,
      maxZ: -1.6,
      heightY: mezzTableY,
      minApproachY: mezzTableY - CLIMB_STEP_TOLERANCE,
      kind: "table",
    },
    // Backroom Kitchen Prep Counter & Lounge Couch
    {
      id: "kitchen-prep-counter",
      minX: -5.5,
      maxX: -4.1,
      minZ: 10.2,
      maxZ: 13.2,
      heightY: 0.96,
      minApproachY: 0.96 - CLIMB_STEP_TOLERANCE,
      kind: "kitchen",
    },
    {
      id: "backroom-couch",
      minX: 3.8,
      maxX: 5.3,
      minZ: 10.4,
      maxZ: 13.4,
      heightY: 0.78,
      minApproachY: 0.78 - CLIMB_STEP_TOLERANCE,
      kind: "couch",
    },
  ];
}

function buildBarColliders(): readonly BoxCollider[] {
  const railMinY = BAR_MEZZANINE_Y;
  const railMaxY = BAR_MEZZANINE_Y + BAR_MEZZANINE_RAILING_H;
  const mezzTableMaxY = BAR_MEZZANINE_Y + BAR_TABLE_HEIGHT;

  const colliders: BoxCollider[] = [
    // ---- Outer Perimeter Walls (Main Hall) ----
    {
      id: "wall-south",
      minX: BAR_MAIN_MIN_X - 0.6,
      maxX: BAR_MAIN_MAX_X + 0.6,
      minZ: BAR_MAIN_MIN_Z - 0.6,
      maxZ: BAR_MAIN_MIN_Z,
      minY: 0,
      maxY: 8.2,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    {
      id: "wall-west",
      minX: BAR_MAIN_MIN_X - 0.6,
      maxX: BAR_MAIN_MIN_X,
      minZ: BAR_MAIN_MIN_Z - 0.6,
      maxZ: BAR_MAIN_MAX_Z + 0.6,
      minY: 0,
      maxY: 8.2,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    {
      id: "wall-east",
      minX: BAR_MAIN_MAX_X,
      maxX: BAR_MAIN_MAX_X + 0.6,
      minZ: BAR_MAIN_MIN_Z - 0.6,
      maxZ: BAR_MAIN_MAX_Z + 0.6,
      minY: 0,
      maxY: 8.2,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    // North Main Hall Partition split around Backroom Double Doorway (X: -1.6 .. +1.6)
    {
      id: "wall-north-west",
      minX: BAR_MAIN_MIN_X - 0.6,
      maxX: -BAR_BACKROOM_DOOR_HALF_WIDTH,
      minZ: BAR_MAIN_MAX_Z,
      maxZ: BAR_MAIN_MAX_Z + 0.35,
      minY: 0,
      maxY: 8.2,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    {
      id: "wall-north-east",
      minX: BAR_BACKROOM_DOOR_HALF_WIDTH,
      maxX: BAR_MAIN_MAX_X + 0.6,
      minZ: BAR_MAIN_MAX_Z,
      maxZ: BAR_MAIN_MAX_Z + 0.35,
      minY: 0,
      maxY: 8.2,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    {
      id: "wall-north-door-lintel",
      minX: -BAR_BACKROOM_DOOR_HALF_WIDTH,
      maxX: BAR_BACKROOM_DOOR_HALF_WIDTH,
      minZ: BAR_MAIN_MAX_Z,
      maxZ: BAR_MAIN_MAX_Z + 0.35,
      minY: BAR_BACKROOM_DOOR_HEIGHT,
      maxY: 8.2,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    // ---- Backroom / Kitchen Outer Walls ----
    {
      id: "wall-backroom-north",
      minX: BAR_BACKROOM_MIN_X - 0.5,
      maxX: BAR_BACKROOM_MAX_X + 0.5,
      minZ: BAR_BACKROOM_MAX_Z,
      maxZ: BAR_BACKROOM_MAX_Z + 0.5,
      minY: 0,
      maxY: 3.6,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    {
      id: "wall-backroom-west",
      minX: BAR_BACKROOM_MIN_X - 0.5,
      maxX: BAR_BACKROOM_MIN_X,
      minZ: BAR_BACKROOM_MIN_Z,
      maxZ: BAR_BACKROOM_MAX_Z + 0.5,
      minY: 0,
      maxY: 3.6,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },
    {
      id: "wall-backroom-east",
      minX: BAR_BACKROOM_MAX_X,
      maxX: BAR_BACKROOM_MAX_X + 0.5,
      minZ: BAR_BACKROOM_MIN_Z,
      maxZ: BAR_BACKROOM_MAX_Z + 0.5,
      minY: 0,
      maxY: 3.6,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "wall",
    },

    // ---- Island Bar Counter (Hollow U-shape with North-West service opening) ----
    {
      id: "bar-counter-east",
      minX: -4.0,
      maxX: -3.2,
      minZ: -3.2,
      maxZ: 2.2,
      minY: 0,
      maxY: BAR_COUNTER_HEIGHT,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "counter",
    },
    {
      id: "bar-counter-west",
      minX: -8.0,
      maxX: -7.2,
      minZ: -3.2,
      maxZ: 2.2,
      minY: 0,
      maxY: BAR_COUNTER_HEIGHT,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "counter",
    },
    {
      id: "bar-counter-south",
      minX: -7.2,
      maxX: -4.0,
      minZ: -3.2,
      maxZ: -2.4,
      minY: 0,
      maxY: BAR_COUNTER_HEIGHT,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "counter",
    },
    {
      id: "bar-counter-north",
      minX: -6.0,
      maxX: -4.0,
      minZ: 1.4,
      maxZ: 2.2,
      minY: 0,
      maxY: BAR_COUNTER_HEIGHT,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "counter",
    },

    // ---- Pool Tables A & B ----
    {
      id: "pool-table-a",
      minX: -2.9,
      maxX: -0.3,
      minZ: 1.875,
      maxZ: 3.325,
      minY: 0,
      maxY: BAR_POOL_TABLE_HEIGHT,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "pool-table",
    },
    {
      id: "pool-table-b",
      minX: 0.9,
      maxX: 3.5,
      minZ: 1.875,
      maxZ: 3.325,
      minY: 0,
      maxY: BAR_POOL_TABLE_HEIGHT,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "pool-table",
    },

    // ---- Main Floor Long Wooden Tables ----
    {
      id: "table-main-1",
      minX: -5.1,
      maxX: -2.1,
      minZ: -5.525,
      maxZ: -4.475,
      minY: 0,
      maxY: BAR_TABLE_HEIGHT,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "table",
    },
    {
      id: "table-main-2",
      minX: 0.1,
      maxX: 3.1,
      minZ: -4.925,
      maxZ: -3.875,
      minY: 0,
      maxY: BAR_TABLE_HEIGHT,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "table",
    },
    {
      id: "table-main-3",
      minX: 4.3,
      maxX: 6.9,
      minZ: -1.125,
      maxZ: -0.075,
      minY: 0,
      maxY: BAR_TABLE_HEIGHT,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "table",
    },

    // ---- Stage Amp Stack (Back-right corner of Band Stage) ----
    {
      id: "stage-amp-stack",
      minX: 10.4,
      maxX: 11.55,
      minZ: -7.6,
      maxZ: -6.3,
      minY: BAR_STAGE_HEIGHT,
      maxY: BAR_STAGE_HEIGHT + 1.4,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "stage-prop",
    },

    // ---- Under-Stair Enclosure (blocks floor actors from clipping under upper steps) ----
    {
      id: "stairs-under-base",
      minX: BAR_STAIRS_LANDING_MIN_X,
      maxX: 7.7,
      minZ: BAR_STAIRS_MIN_Z,
      maxZ: BAR_STAIRS_MAX_Z,
      minY: 0,
      maxY: 1.25,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "stairs-base",
    },

    // ---- Upstairs Mezzanine Tables ----
    {
      id: "table-mezz-north",
      minX: -2.0,
      maxX: 1.0,
      minZ: 6.7,
      maxZ: 7.75,
      minY: BAR_MEZZANINE_Y,
      maxY: mezzTableMaxY,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "table",
    },
    {
      id: "table-mezz-west",
      minX: -11.2,
      maxX: -10.15,
      minZ: -4.2,
      maxZ: -1.6,
      minY: BAR_MEZZANINE_Y,
      maxY: mezzTableMaxY,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "table",
    },

    // ---- Mezzanine Balcony Railings (open at stair landing X: 4.8 .. 6.2) ----
    {
      id: "railing-north-west",
      minX: BAR_MEZZANINE_WEST_MAX_X,
      maxX: BAR_STAIRS_LANDING_MIN_X,
      minZ: BAR_MEZZANINE_NORTH_MIN_Z - 0.1,
      maxZ: BAR_MEZZANINE_NORTH_MIN_Z + 0.1,
      minY: railMinY,
      maxY: railMaxY,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: false,
      kind: "railing",
    },
    {
      id: "railing-north-east",
      minX: 6.2,
      maxX: BAR_MAIN_MAX_X,
      minZ: BAR_MEZZANINE_NORTH_MIN_Z - 0.1,
      maxZ: BAR_MEZZANINE_NORTH_MIN_Z + 0.1,
      minY: railMinY,
      maxY: railMaxY,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: false,
      kind: "railing",
    },
    {
      id: "railing-stair-landing-west",
      minX: BAR_STAIRS_LANDING_MIN_X - 0.1,
      maxX: BAR_STAIRS_LANDING_MIN_X + 0.1,
      minZ: BAR_STAIRS_MIN_Z,
      maxZ: BAR_STAIRS_MAX_Z,
      minY: railMinY,
      maxY: railMaxY,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: false,
      kind: "railing",
    },
    {
      id: "railing-west-edge",
      minX: BAR_MEZZANINE_WEST_MAX_X - 0.1,
      maxX: BAR_MEZZANINE_WEST_MAX_X + 0.1,
      minZ: BAR_MEZZANINE_WEST_MIN_Z,
      maxZ: BAR_MEZZANINE_NORTH_MIN_Z,
      minY: railMinY,
      maxY: railMaxY,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: false,
      kind: "railing",
    },
    {
      id: "railing-west-south",
      minX: BAR_MAIN_MIN_X,
      maxX: BAR_MEZZANINE_WEST_MAX_X,
      minZ: BAR_MEZZANINE_WEST_MIN_Z - 0.1,
      maxZ: BAR_MEZZANINE_WEST_MIN_Z + 0.1,
      minY: railMinY,
      maxY: railMaxY,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: false,
      kind: "railing",
    },

    // ---- Backroom / Kitchen Furniture ----
    {
      id: "kitchen-prep-counter",
      minX: -5.5,
      maxX: -4.1,
      minZ: 10.2,
      maxZ: 13.2,
      minY: 0,
      maxY: 0.96,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "kitchen",
    },
    {
      id: "kitchen-fridge",
      minX: -5.5,
      maxX: -4.1,
      minZ: 13.2,
      maxZ: 14.6,
      minY: 0,
      maxY: 2.2,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "kitchen",
    },
    {
      id: "kitchen-north-shelves",
      minX: -3.2,
      maxX: 2.2,
      minZ: 14.1,
      maxZ: 15.0,
      minY: 0,
      maxY: 2.1,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "kitchen",
    },
    {
      id: "backroom-couch",
      minX: 3.8,
      maxX: 5.3,
      minZ: 10.4,
      maxZ: 13.4,
      minY: 0,
      maxY: 0.78,
      blocksMovement: true,
      blocksSight: false,
      climbableTop: true,
      kind: "couch",
    },
  ];

  // Mezzanine timber support pillars (0.28 x 0.28 m)
  const halfPillar = 0.14;
  for (const pillar of MEZZANINE_PILLARS) {
    colliders.push({
      id: pillar.id,
      minX: pillar.x - halfPillar,
      maxX: pillar.x + halfPillar,
      minZ: pillar.z - halfPillar,
      maxZ: pillar.z + halfPillar,
      minY: 0,
      maxY: BAR_MEZZANINE_Y,
      blocksMovement: true,
      blocksSight: true,
      climbableTop: false,
      kind: "pillar",
    });
  }

  return colliders;
}

export const BAR_SURFACES: readonly SurfaceRect[] = buildBarSurfaces();
export const BAR_COLLIDERS: readonly BoxCollider[] = buildBarColliders();

const BAR_STAIRS: readonly StairRampSpec[] = [
  {
    id: "biker-bar-mezzanine-stairs",
    axis: "x",
    startCoord: BAR_STAIRS_START_X,
    endCoord: BAR_STAIRS_END_X,
    minX: BAR_STAIRS_END_X,
    maxX: BAR_STAIRS_START_X,
    minZ: BAR_STAIRS_MIN_Z,
    maxZ: BAR_STAIRS_MAX_Z,
    startY: 0,
    endY: BAR_MEZZANINE_Y,
  },
];

export const BIKER_BAR_LAYOUT: LevelLayoutSpec = {
  bounds: {
    mainMinX: BAR_MAIN_MIN_X,
    mainMaxX: BAR_MAIN_MAX_X,
    mainMinZ: BAR_MAIN_MIN_Z,
    mainMaxZ: BAR_MAIN_MAX_Z,
    backroomMinX: BAR_BACKROOM_MIN_X,
    backroomMaxX: BAR_BACKROOM_MAX_X,
    backroomMinZ: BAR_BACKROOM_MIN_Z,
    backroomMaxZ: BAR_BACKROOM_MAX_Z,
  },
  mezzanineY: BAR_MEZZANINE_Y,
  mezzanineSupportY: MEZZANINE_SUPPORT_Y,
  railingVaultY: RAILING_VAULT_Y,
  mainCeilingY: BAR_MAIN_CEILING_Y,
  backroomCeilingY: BAR_BACKROOM_CEILING_Y,
  overheads: [
    // Hanging island bar canopy trim (X: -8.38..-2.82, Z: -3.58..2.58, bottom at Y = 3.07)
    {
      id: "bar-canopy",
      minX: -8.38,
      maxX: -2.82,
      minZ: -3.58,
      maxZ: 2.58,
      bottomY: 3.07,
    },
  ],
  stageRect: {
    minX: BAR_STAGE_MIN_X,
    maxX: BAR_STAGE_MAX_X,
    minZ: BAR_STAGE_MIN_Z,
    maxZ: BAR_STAGE_MAX_Z,
  },
  surfaces: BAR_SURFACES,
  colliders: BAR_COLLIDERS,
  stairs: BAR_STAIRS,
};

function sampleStairRampHeight(ramp: StairRampSpec, x: number, z: number): number {
  const coord = ramp.axis === "x" ? x : z;
  const run = ramp.endCoord - ramp.startCoord;
  const t = Math.abs(run) < 1e-6 ? 0 : Math.max(0, Math.min(1, (coord - ramp.startCoord) / run));
  return ramp.startY + t * (ramp.endY - ramp.startY);
}

export function isOnStairs(
  x: number,
  z: number,
  layout: LevelLayoutSpec = BIKER_BAR_LAYOUT,
): boolean {
  for (const ramp of layout.stairs) {
    if (x >= ramp.minX && x <= ramp.maxX && z >= ramp.minZ && z <= ramp.maxZ) {
      return true;
    }
  }
  return false;
}

export function getStairHeightAt(
  x: number,
  z?: number,
  layout: LevelLayoutSpec = BIKER_BAR_LAYOUT,
): number {
  if (z !== undefined) {
    for (const ramp of layout.stairs) {
      if (x >= ramp.minX && x <= ramp.maxX && z >= ramp.minZ && z <= ramp.maxZ) {
        return sampleStairRampHeight(ramp, x, z);
      }
    }
  }
  const firstRamp = layout.stairs[0];
  if (!firstRamp) {
    return 0;
  }
  return sampleStairRampHeight(firstRamp, x, z ?? firstRamp.startCoord);
}

export function isInBackroom(
  x: number,
  z: number,
  layout: LevelLayoutSpec = BIKER_BAR_LAYOUT,
): boolean {
  const b = layout.bounds;
  return z >= b.backroomMinZ && z <= b.backroomMaxZ && x >= b.backroomMinX && x <= b.backroomMaxX;
}

export function getZoneAt(
  x: number,
  y: number,
  z: number,
  layout: LevelLayoutSpec = BIKER_BAR_LAYOUT,
): BarZone {
  if (z >= layout.bounds.backroomMinZ) {
    return "backroom";
  }
  if (y >= layout.mezzanineSupportY) {
    return "mezzanine";
  }
  const stage = layout.stageRect;
  if (x >= stage.minX && x <= stage.maxX && z >= stage.minZ && z <= stage.maxZ) {
    return "stage";
  }
  return "main-hall";
}

/**
 * Returns the highest valid walkable/climbable surface height at (x, z)
 * reachable from the actor's current Y elevation.
 */
export function getFloorHeightAt(
  x: number,
  z: number,
  currentY: number,
  layout: LevelLayoutSpec = BIKER_BAR_LAYOUT,
): number {
  let bestY = 0;

  // Check staircase ramps
  for (const ramp of layout.stairs) {
    if (x >= ramp.minX && x <= ramp.maxX && z >= ramp.minZ && z <= ramp.maxZ) {
      const stairY = sampleStairRampHeight(ramp, x, z);
      if (currentY >= stairY - STAIR_STEP_TOLERANCE && stairY > bestY) {
        bestY = stairY;
      }
    }
  }

  // Check elevated platforms, mezzanine decks, stage, tables, and bar counter
  for (const surf of layout.surfaces) {
    if (x >= surf.minX && x <= surf.maxX && z >= surf.minZ && z <= surf.maxZ) {
      if (currentY >= surf.minApproachY && surf.heightY > bestY) {
        bestY = surf.heightY;
      }
    }
  }

  return bestY;
}

/**
 * Returns the lowest overhead ceiling or deck underside above an actor at (x, z, currentY).
 * Prevents jumping off counters/tables from clipping the camera through ceilings, canopies,
 * or mezzanine/catwalk undersides.
 */
export function getCeilingHeightAt(
  x: number,
  z: number,
  currentY: number,
  layout: LevelLayoutSpec = BIKER_BAR_LAYOUT,
): number {
  let ceilingY = isInBackroom(x, z, layout)
    ? (layout.backroomCeilingY ?? BAR_BACKROOM_CEILING_Y)
    : (layout.mainCeilingY ?? BAR_MAIN_CEILING_Y);

  // Mezzanine / catwalk underside when standing below the upper deck
  if (currentY < layout.mezzanineSupportY) {
    for (const surf of layout.surfaces) {
      if (surf.kind !== "mezzanine") continue;
      if (x >= surf.minX && x <= surf.maxX && z >= surf.minZ && z <= surf.maxZ) {
        const deckUndersideY = surf.heightY - 0.15;
        if (deckUndersideY < ceilingY) {
          ceilingY = deckUndersideY;
        }
      }
    }
  }

  // Hanging canopies and other overhead structures
  if (layout.overheads) {
    for (const oh of layout.overheads) {
      if (
        x >= oh.minX &&
        x <= oh.maxX &&
        z >= oh.minZ &&
        z <= oh.maxZ &&
        currentY < oh.bottomY &&
        oh.bottomY < ceilingY
      ) {
        ceilingY = oh.bottomY;
      }
    }
  }

  return ceilingY;
}

function colliderBlocksActorAtY(
  collider: BoxCollider,
  actorY: number,
  ignoreRailings: boolean,
  layout: LevelLayoutSpec,
): boolean {
  if (!collider.blocksMovement) {
    return false;
  }
  if (collider.kind === "railing") {
    if (ignoreRailings) {
      return false;
    }
    // Only blocks actors up on the mezzanine/catwalk below vault height
    return actorY >= layout.mezzanineSupportY && actorY < layout.railingVaultY;
  }
  if (collider.climbableTop && actorY >= collider.maxY - CLIMB_STEP_TOLERANCE) {
    return false;
  }
  // Vertical overlap between [actorY, actorY + ACTOR_HEIGHT] and [collider.minY, collider.maxY]
  return actorY < collider.maxY - 0.05 && actorY + ACTOR_HEIGHT > collider.minY + 0.05;
}

/**
 * Resolves smooth 2D horizontal circle/cylinder sliding against 3D level colliders
 * active at the actor's current elevation `y`.
 */
export function resolveMovement(
  x: number,
  y: number,
  z: number,
  radius: number,
  nextX: number,
  nextZ: number,
  colliders?: readonly BoxCollider[],
  ignoreRailings = false,
  layout: LevelLayoutSpec = BIKER_BAR_LAYOUT,
  out?: MutableMoveResult,
): MoveResult {
  const activeColliders = colliders ?? layout.colliders;
  const totalDx = nextX - x;
  const totalDz = nextZ - z;
  const totalDist = Math.hypot(totalDx, totalDz);
  const maxStep = Math.max(0.12, radius * 0.45);
  const steps = Math.max(1, Math.ceil(totalDist / maxStep));
  const stepDx = totalDx / steps;
  const stepDz = totalDz / steps;

  let px = x;
  let pz = z;
  let hitWall = false;
  let hitNormalX = 0;
  let hitNormalZ = 0;

  for (let s = 0; s < steps; s += 1) {
    px += stepDx;
    pz += stepDz;

    // Two relaxation passes per sub-step keep corners smooth and prevent thin-wall tunneling
    for (let pass = 0; pass < 2; pass += 1) {
      for (const col of activeColliders) {
        if (!colliderBlocksActorAtY(col, y, ignoreRailings, layout)) {
          continue;
        }
        const closestX = Math.max(col.minX, Math.min(px, col.maxX));
        const closestZ = Math.max(col.minZ, Math.min(pz, col.maxZ));
        const dx = px - closestX;
        const dz = pz - closestZ;
        const distSq = dx * dx + dz * dz;

        if (distSq >= radius * radius) {
          continue;
        }

        hitWall = true;
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const nz = dz / dist;
          const push = radius - dist;
          px += nx * push;
          pz += nz * push;
          hitNormalX = nx;
          hitNormalZ = nz;
        } else {
          // Center is inside the box: push out along minimum penetration axis
          const penLeft = px - col.minX;
          const penRight = col.maxX - px;
          const penBack = pz - col.minZ;
          const penFront = col.maxZ - pz;
          const minPen = Math.min(penLeft, penRight, penBack, penFront);
          if (minPen === penLeft) {
            px = col.minX - radius;
            hitNormalX = -1;
            hitNormalZ = 0;
          } else if (minPen === penRight) {
            px = col.maxX + radius;
            hitNormalX = 1;
            hitNormalZ = 0;
          } else if (minPen === penBack) {
            pz = col.minZ - radius;
            hitNormalX = 0;
            hitNormalZ = -1;
          } else {
            pz = col.maxZ + radius;
            hitNormalX = 0;
            hitNormalZ = 1;
          }
        }
      }
    }
  }

  // Final safety clamp within absolute interior envelope
  const b = layout.bounds;
  const inBackroomZ = pz > b.mainMaxZ - 0.1 && y < layout.mezzanineSupportY;
  const minBoundX = inBackroomZ ? b.backroomMinX + radius : b.mainMinX + radius;
  const maxBoundX = inBackroomZ ? b.backroomMaxX - radius : b.mainMaxX - radius;
  const minBoundZ = b.mainMinZ + radius;
  const maxBoundZ = b.backroomMaxZ - radius;

  if (px < minBoundX) {
    px = minBoundX;
    hitWall = true;
    hitNormalX = 1;
    hitNormalZ = 0;
  } else if (px > maxBoundX) {
    px = maxBoundX;
    hitWall = true;
    hitNormalX = -1;
    hitNormalZ = 0;
  }
  if (pz < minBoundZ) {
    pz = minBoundZ;
    hitWall = true;
    hitNormalX = 0;
    hitNormalZ = 1;
  } else if (pz > maxBoundZ) {
    pz = maxBoundZ;
    hitWall = true;
    hitNormalX = 0;
    hitNormalZ = -1;
  }

  if (out) {
    out.x = px;
    out.z = pz;
    out.hitWall = hitWall;
    out.hitNormalX = hitNormalX;
    out.hitNormalZ = hitNormalZ;
    return out;
  }
  return { x: px, z: pz, hitWall, hitNormalX, hitNormalZ };
}

interface MutableAabbRayResult {
  t: number;
  normalX: number;
  normalY: number;
  normalZ: number;
}

const rayAabbScratch: MutableAabbRayResult = {
  t: 0,
  normalX: 0,
  normalY: 0,
  normalZ: 0,
};

function intersectRayAabb(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  box: BoxCollider,
  out: MutableAabbRayResult,
): boolean {
  let tMin = 0;
  let tMax = maxDist;
  let hitNx = 0;
  let hitNy = 0;
  let hitNz = 0;

  // X slab
  if (Math.abs(dx) < 1e-8) {
    if (ox < box.minX || ox > box.maxX) return false;
  } else {
    const invD = 1 / dx;
    let t1 = (box.minX - ox) * invD;
    let t2 = (box.maxX - ox) * invD;
    let nx = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      nx = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitNx = nx;
      hitNy = 0;
      hitNz = 0;
    }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  // Y slab
  if (Math.abs(dy) < 1e-8) {
    if (oy < box.minY || oy > box.maxY) return false;
  } else {
    const invD = 1 / dy;
    let t1 = (box.minY - oy) * invD;
    let t2 = (box.maxY - oy) * invD;
    let ny = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      ny = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitNx = 0;
      hitNy = ny;
      hitNz = 0;
    }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  // Z slab
  if (Math.abs(dz) < 1e-8) {
    if (oz < box.minZ || oz > box.maxZ) return false;
  } else {
    const invD = 1 / dz;
    let t1 = (box.minZ - oz) * invD;
    let t2 = (box.maxZ - oz) * invD;
    let nz = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      nz = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitNx = 0;
      hitNy = 0;
      hitNz = nz;
    }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  if (tMin <= 0 || tMin > maxDist) {
    return false;
  }
  out.t = tMin;
  out.normalX = hitNx;
  out.normalY = hitNy;
  out.normalZ = hitNz;
  return true;
}

const NO_RAY_HIT: WallRayHit = {
  hit: false,
  distance: 0,
  x: 0,
  y: 0,
  z: 0,
  normalX: 0,
  normalY: 1,
  normalZ: 0,
  colliderId: "",
};

/**
 * Casts a 3D ray against solid bar walls & obstacles.
 * Used for wall blood splatters and thrown-weapon impacts.
 */
export function raycastWallHit(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  colliders: readonly BoxCollider[] = BAR_COLLIDERS,
  ignoreOpenRailings = false,
): WallRayHit {
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-8 || maxDist <= 0) {
    return NO_RAY_HIT;
  }
  const ndx = dx / len;
  const ndy = dy / len;
  const ndz = dz / len;

  let bestT = maxDist + 1;
  let hasHit = false;
  let bestNormalX = 0;
  let bestNormalY = 1;
  let bestNormalZ = 0;
  let bestId = "";

  for (const col of colliders) {
    if (!col.blocksMovement) continue;
    if (ignoreOpenRailings && col.kind === "railing" && !col.blocksSight) continue;
    if (intersectRayAabb(ox, oy, oz, ndx, ndy, ndz, maxDist, col, rayAabbScratch)) {
      if (rayAabbScratch.t < bestT) {
        bestT = rayAabbScratch.t;
        hasHit = true;
        bestNormalX = rayAabbScratch.normalX;
        bestNormalY = rayAabbScratch.normalY;
        bestNormalZ = rayAabbScratch.normalZ;
        bestId = col.id;
      }
    }
  }

  if (!hasHit) {
    return NO_RAY_HIT;
  }

  return {
    hit: true,
    distance: bestT,
    x: ox + ndx * bestT,
    y: oy + ndy * bestT,
    z: oz + ndz * bestT,
    normalX: bestNormalX,
    normalY: bestNormalY,
    normalZ: bestNormalZ,
    colliderId: bestId,
  };
}

/**
 * Checks whether an unobstructed sightline exists between two 3D points
 * against sight-blocking walls and structures.
 */
export function hasLineOfSight(
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  colliders: readonly BoxCollider[] = BAR_COLLIDERS,
  includeAllWalls = false,
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dz = z2 - z1;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 1e-5) {
    return true;
  }
  const ndx = dx / dist;
  const ndy = dy / dist;
  const ndz = dz / dist;

  for (const col of colliders) {
    if (!col.blocksSight && !(includeAllWalls && col.kind === "wall")) continue;
    if (intersectRayAabb(x1, y1, z1, ndx, ndy, ndz, dist - 0.05, col, rayAabbScratch)) {
      return false;
    }
  }
  return true;
}

/**
 * Returns the vertical collision height of a destructible prop kind in meters.
 */
export function getDestructiblePropHeight(kind: DestructiblePropKind): number {
  switch (kind) {
    case "table":
      return 0.82;
    case "bar-stool":
      return 0.78;
    case "wooden-chair":
      return 0.92;
    case "glass-partition":
      return 1.65;
  }
}

/**
 * Checks whether a 2D point lies cleanly within either the main hall or backroom bounds
 * with the specified wall clearance margin.
 */
export function isPointInLayoutBounds(
  x: number,
  z: number,
  margin: number,
  layout: LevelLayoutSpec = BIKER_BAR_LAYOUT,
): boolean {
  const b = layout.bounds;
  const inMain =
    x >= b.mainMinX + margin &&
    x <= b.mainMaxX - margin &&
    z >= b.mainMinZ + margin &&
    z <= b.mainMaxZ - margin;
  const inBackroom =
    x >= b.backroomMinX + margin &&
    x <= b.backroomMaxX - margin &&
    z >= b.backroomMinZ + margin &&
    z <= b.backroomMaxZ - margin;
  return inMain || inBackroom;
}

/**
 * Filters static level colliders to exclude any shattered destructible collider IDs.
 * Returns the original array reference untouched when `brokenIds` is empty (zero allocation).
 */
export function filterCollidersExcludingBroken(
  colliders: readonly BoxCollider[],
  brokenIds: ReadonlySet<string>,
): readonly BoxCollider[] {
  if (brokenIds.size === 0) {
    return colliders;
  }
  return colliders.filter((col) => !brokenIds.has(col.id));
}

/**
 * Resolves horizontal circle-vs-circle separation between an actor and all intact
 * destructible props active at the actor's elevation `y`. Shattered props are ignored.
 */
export function resolveDestructiblePropSeparation(
  x: number,
  y: number,
  z: number,
  actorRadius: number,
  props: readonly DestructiblePropColliderLike[],
  out?: MutableMoveResult,
): MoveResult {
  let px = x;
  let pz = z;
  let hitWall = false;
  let hitNormalX = 0;
  let hitNormalZ = 0;

  for (const prop of props) {
    if (prop.broken) {
      continue;
    }
    const propTopY = prop.y + getDestructiblePropHeight(prop.kind);
    if (y >= propTopY - 0.15 || y + ACTOR_HEIGHT <= prop.y + 0.05) {
      continue;
    }
    const minDist = actorRadius + prop.radius;
    const dx = px - prop.x;
    const dz = pz - prop.z;
    const distSq = dx * dx + dz * dz;
    if (distSq >= minDist * minDist) {
      continue;
    }
    hitWall = true;
    if (distSq > 1e-8) {
      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const nz = dz / dist;
      const push = minDist - dist;
      px += nx * push;
      pz += nz * push;
      hitNormalX = nx;
      hitNormalZ = nz;
    } else {
      px += minDist;
      hitNormalX = 1;
      hitNormalZ = 0;
    }
  }

  if (out) {
    out.x = px;
    out.z = pz;
    out.hitWall = hitWall;
    out.hitNormalX = hitNormalX;
    out.hitNormalZ = hitNormalZ;
    return out;
  }
  return { x: px, z: pz, hitWall, hitNormalX, hitNormalZ };
}
