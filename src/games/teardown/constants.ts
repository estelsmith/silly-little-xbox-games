import type { ToolDef, ToolId } from "./types.ts";

export const GAME_ID = "teardown";
export const GAME_TITLE = "Teardown";
export const STORAGE_KEY = "silly-little-xbox-games:teardown:v1";

export const VOXEL_SIZE = 0.75;
export const GRID_X = 72;
export const GRID_Y = 20;
export const GRID_Z = 72;
export const CHUNK_SIZE_X = 12;
export const CHUNK_SIZE_Y = 20;
export const CHUNK_SIZE_Z = 12;
export const CHUNKS_X = GRID_X / CHUNK_SIZE_X; // 6
export const CHUNKS_Z = GRID_Z / CHUNK_SIZE_Z; // 6
export const CHUNK_COUNT = CHUNKS_X * CHUNKS_Z; // 36
export const WORLD_SIZE_X = GRID_X * VOXEL_SIZE; // 54
export const WORLD_SIZE_Z = GRID_Z * VOXEL_SIZE; // 54
export const WORLD_SIZE_Y = GRID_Y * VOXEL_SIZE; // 15

export const PLAYER_RADIUS = 0.34;
export const PLAYER_STAND_HEIGHT = 1.75;
export const PLAYER_CROUCH_HEIGHT = 1.05;
export const PLAYER_EYE_STAND = 1.55;
export const PLAYER_EYE_CROUCH = 0.92;
export const PLAYER_STEP_HEIGHT = 0.82;

export const ALARM_DURATION_STANDARD = 60;
export const ALARM_DURATION_RELAXED = 90;
export const MAX_PLACED_PLANKS = 24;
export const MAX_SPRAY_MARKS = 160;
export const MAX_DEBRIS_PARTICLES = 180;
export const MAX_FX_PARTICLES = 160;

export const TOOL_BY_ID: Readonly<Record<ToolId, ToolDef>> = {
  sledgehammer: {
    id: "sledgehammer",
    slot: 0,
    label: "Sledgehammer",
    shortLabel: "SLEDGE",
    maxAmmo: null,
    accentHex: "#E09F3E",
  },
  "spray-can": {
    id: "spray-can",
    slot: 1,
    label: "Spray Can",
    shortLabel: "SPRAY",
    maxAmmo: null,
    accentHex: "#F5D21B",
  },
  shotgun: {
    id: "shotgun",
    slot: 2,
    label: "Shotgun",
    shortLabel: "SHOTGUN",
    maxAmmo: 24,
    accentHex: "#E76F51",
  },
  blowtorch: {
    id: "blowtorch",
    slot: 3,
    label: "Blowtorch",
    shortLabel: "TORCH",
    maxAmmo: 100,
    accentHex: "#38BDF8",
  },
  "plank-gun": {
    id: "plank-gun",
    slot: 4,
    label: "Plank Gun",
    shortLabel: "PLANKS",
    maxAmmo: 24,
    accentHex: "#D4A373",
  },
  "pipe-bomb": {
    id: "pipe-bomb",
    slot: 5,
    label: "Pipe Bomb",
    shortLabel: "BOMBS",
    maxAmmo: 12,
    accentHex: "#EF4444",
  },
  extinguisher: {
    id: "extinguisher",
    slot: 6,
    label: "Extinguisher",
    shortLabel: "FOAM",
    maxAmmo: 100,
    accentHex: "#A8DADC",
  },
};

export const TOOLS: readonly ToolDef[] = [
  TOOL_BY_ID.sledgehammer,
  TOOL_BY_ID["spray-can"],
  TOOL_BY_ID.shotgun,
  TOOL_BY_ID.blowtorch,
  TOOL_BY_ID["plank-gun"],
  TOOL_BY_ID["pipe-bomb"],
  TOOL_BY_ID.extinguisher,
];

/** Quick-equip slot mapping for D-Pad / keys 1-4 (Sledgehammer, Shotgun, Plank Gun, Pipe Bomb). */
export const QUICK_EQUIP_TOOLS: readonly ToolId[] = [
  "sledgehammer",
  "shotgun",
  "plank-gun",
  "pipe-bomb",
];
