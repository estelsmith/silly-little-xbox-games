import type { BodyZoneId, BrushSizeId, ChameleonPoseId, PatternStampId, StageId } from "./types.ts";

export const GAME_ID = "meccha-chameleon";
export const GAME_TITLE = "Meccha Chameleon";
export const STORAGE_KEY = "slxg:meccha-chameleon:v1";

export const FIXED_STEP_SECONDS = 1 / 60;

export const STAGE_ORDER: readonly StageId[] = ["party-mansion", "barn-studio", "backrooms-lounge"];

export const POSE_ORDER: readonly ChameleonPoseId[] = [
  "stand",
  "balloon-ball",
  "flat-plank",
  "prone-sphinx",
  "wall-hug",
  "box-crouch",
  "starfish",
  "statue",
];

export interface PoseMetaEntry {
  readonly label: string;
  readonly shortLabel: string;
  readonly height: number;
  readonly radius: number;
  readonly compactness: number;
}

export const POSE_META: Record<ChameleonPoseId, PoseMetaEntry> = {
  stand: {
    label: "Mannequin Stand",
    shortLabel: "Stand",
    height: 1.55,
    radius: 0.34,
    compactness: 0.28,
  },
  "balloon-ball": {
    label: "Curled Balloon Ball",
    shortLabel: "Balloon",
    height: 0.68,
    radius: 0.36,
    compactness: 0.94,
  },
  "flat-plank": {
    label: "Horizontal Flat Plank",
    shortLabel: "Plank",
    height: 0.34,
    radius: 0.42,
    compactness: 0.95,
  },
  "prone-sphinx": {
    label: "Belly-Down Sphinx",
    shortLabel: "Sphinx",
    height: 0.56,
    radius: 0.4,
    compactness: 0.85,
  },
  "wall-hug": {
    label: "Flat Wall-Hug Spread",
    shortLabel: "Wall Hug",
    height: 1.48,
    radius: 0.22,
    compactness: 0.9,
  },
  "box-crouch": {
    label: "Compact Box Crouch",
    shortLabel: "Crouch",
    height: 0.82,
    radius: 0.36,
    compactness: 0.87,
  },
  starfish: {
    label: "Wide Starfish X-Spread",
    shortLabel: "Starfish",
    height: 1.38,
    radius: 0.44,
    compactness: 0.72,
  },
  statue: {
    label: "Classical Statue",
    shortLabel: "Statue",
    height: 1.62,
    radius: 0.34,
    compactness: 0.76,
  },
};

export const PATTERN_ORDER: readonly PatternStampId[] = [
  "solid",
  "stripes",
  "checker",
  "brick",
  "spots",
  "wood",
  "gradient",
  "smiley",
];

export const BODY_ZONE_ORDER: readonly BodyZoneId[] = [
  "head",
  "torso",
  "leftArm",
  "rightArm",
  "leftLeg",
  "rightLeg",
];

export const BRUSH_SIZE_RADIUS_UV: Record<BrushSizeId, number> = {
  small: 0.032,
  medium: 0.062,
  large: 0.105,
};

export const DEFAULT_CHAMELEON_HEX = "#EDEFF2";
export const DEFAULT_CHAMELEON_ROUGHNESS = 0.75;

/** 24 curated room-matched high-contrast colors spanning all 3 stages (3×8 grid). */
export const SWATCH_PALETTE: readonly string[] = [
  "#EDEFF2", // 0: Porcelain White
  "#141416", // 1: Matte Black
  "#3EFFD3", // 2: Balloon Mint
  "#E821A5", // 3: Balloon Magenta
  "#E6EC1C", // 4: Neon Yellow
  "#D92B2B", // 5: Primary Red
  "#2B4FD9", // 6: Royal Blue
  "#4A2616", // 7: Walnut Brown
  "#4F6E1E", // 8: Green Damask
  "#2A3B10", // 9: Dark Olive
  "#5C281E", // 10: Brick Red
  "#8A7D72", // 11: Mortar Grey
  "#D8CBB0", // 12: Cream Marble
  "#572121", // 13: Burgundy Velvet
  "#C99A2E", // 14: Gold Frame
  "#1FC2A8", // 15: Barn Sky
  "#6EA53A", // 16: Turf Green
  "#8EC24F", // 17: Bright Lawn
  "#C2A656", // 18: Hay Gold
  "#7A2422", // 19: Barn Red
  "#2B3263", // 20: Hot-Air Navy
  "#9F9C4C", // 21: Backrooms Mustard
  "#DBD3A7", // 22: Carpet Cream
  "#967346", // 23: Dresser Oak
];

export const RAINBOW_TRACER_PALETTE: readonly string[] = [
  "#3AF2FF",
  "#FFE63B",
  "#FF4D8D",
  "#3EFFD3",
  "#A855F7",
];

export const HIDER_PREP_SECONDS = 40;
export const HIDER_HUNT_SECONDS = 75;
export const SEEKER_PREP_SECONDS = 3;
export const SEEKER_HUNT_SECONDS = 90;

export const SEEKER_MAX_HEARTS = 6;
export const SEEKER_SONAR_COOLDOWN = 8;
export const SEEKER_SONAR_ACTIVE_SECONDS = 2.6;
export const SEEKER_SHOT_COOLDOWN = 0.52;
export const SEEKER_RECOIL_SECONDS = 0.24;

export const TAUNT_SURVIVE_SECONDS = 8;
export const TAUNT_BONUS_POINTS = 150;
export const TAUNT_WAVE_SECONDS = 1.6;
export const CLOSE_CALL_DISTANCE = 3.2;
export const CLOSE_CALL_BONUS_POINTS = 120;
export const BURIED_WARNING_THRESHOLD = 0.35;

export const MAX_PAINT_OPS = 64;
export const MAX_UNDO_SNAPSHOTS = 16;
export const MAX_WALL_SPLATS = 24;
export const MAX_ACTIVE_TRACERS = 8;
export const TRACER_LIFETIME_SECONDS = 1.25;

export const DEFAULT_CAMERA_FOV = 1.134464; // ~65 deg
export const ZOOM_CAMERA_FOV = 0.628318; // ~36 deg

export const HIDER_MODE_AI_DECOY_COUNT = 3;
export const SEEKER_MODE_AI_HIDER_COUNT = 5;
