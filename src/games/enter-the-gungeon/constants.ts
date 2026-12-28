import type { ChamberNumber } from "./types.ts";

export const TILE_SIZE = 40;
export const STANDARD_ROOM_COLS = 24;
export const STANDARD_ROOM_ROWS = 14;
export const BOSS_ROOM_COLS = 28;
export const BOSS_ROOM_ROWS = 16;

export const WALL_MARGIN_X = 40;
export const WALL_MARGIN_TOP = TILE_SIZE * 1.5;
export const WALL_MARGIN_BOTTOM = 40;

export const CAMERA_ZOOM_STANDARD = 1.55;
export const CAMERA_ZOOM_BOSS = 1.32;
export const CAMERA_AIM_LEAD_MAX = 52;

export const GUN_WHEEL_TIMESCALE = 0.18;
export const GUN_WHEEL_HOLD_SEC = 0.2;
export const DROP_HOLD_SEC = 0.55;
export const EMPTY_THROW_CHARGE_SEC = 0.45;

export const PLAYER_SPEED = 225;
export const PLAYER_RADIUS = 13;
export const ROLL_DURATION_SEC = 0.66;
export const ROLL_IFRAME_SEC = 0.34;
export const PIT_ROLL_GRACE_SEC = 0.04;
export const ROLL_SPEED = 350;
export const ROLL_CONTACT_DAMAGE = 4;
export const ROLL_BUFFER_SEC = 0.1;
export const FIRE_BUFFER_SEC = 0.1;
export const HOLSTER_RELOAD_SEC = 1.8;

export const PLAYER_HIT_INVULN_SEC = 1.0;
export const PIT_INVULN_SEC = 1.0;
export const PIT_FALL_DURATION_SEC = 0.42;
export const FIRE_IGNITE_DELAY_SEC = 0.45;
export const BURN_ROLL_EXTINGUISH = 0.55;
export const ENRAGING_PHOTO_DURATION_SEC = 4.0;
export const LEAD_SKIN_DURATION_SEC = 3.5;
export const DOUBLE_VISION_DURATION_SEC = 7.0;
export const TABLE_SIGHT_DURATION_SEC = 4.5;
export const TABLE_RAGE_DURATION_SEC = 5.0;

export const BLANK_RADIUS = 1350;
export const BLANK_DURATION_SEC = 0.42;
export const BLANK_STUN_SEC = 0.8;
export const TABLE_FLIP_IFRAME_SEC = 0.26;
export const TABLE_FLIP_CLEAR_RADIUS = 96;
export const TABLE_TECH_BLANK_RADIUS = 260;

export const TABLE_MAX_HP = 45;
export const TABLE_HALF_W_HORIZ = 34;
export const TABLE_HALF_H_HORIZ = 16;
export const TABLE_HALF_W_VERT = 18;
export const TABLE_HALF_H_VERT = 32;

export const CHEST_BREAK_HP = 60;
export const CHEST_RADIUS = 22;
export const CHEST_SOLID_RADIUS = 18;
export const CHEST_FUSE_DURATION_SEC = 6.5;
export const BREAKABLE_HP = 15;
export const BREAKABLE_RADIUS = 15;

export const INTERACT_RADIUS = 72;
export const PICKUP_COLLECT_RADIUS = 26;
export const CASING_MAGNET_RADIUS = 110;
export const DOOR_TRIGGER_HALF_WIDTH = 44;
export const DOOR_TRIGGER_DEPTH = 30;
export const DOOR_TRANSITION_COOLDOWN_SEC = 0.35;
export const MAX_FLOOR_CASINGS = 48;
export const MAX_ACTIVE_PROJECTILES = 192;
export const MAX_ACTIVE_ENEMIES = 28;
export const MAX_ACTIVE_HAZARDS = 28;
export const MAX_ROOM_PICKUPS = 32;
export const MAX_ROOM_DECALS = 96;
export const MAX_ROOM_CORPSES = 24;
export const MAX_SUMMON_SIGILS = 12;
export const SUMMON_SIGIL_DURATION_SEC = 0.75;

export const BOSS_INTRO_DURATION_SEC = 1.6;
export const BANNER_DURATION_SEC = 2.6;
export const PILOT_SHOP_DISCOUNT = 0.85;

export const MAX_CHAMBER: ChamberNumber = 5;

export const BOSS_DPS_CAP_BY_CHAMBER: Readonly<Record<ChamberNumber, number>> = {
  1: 25,
  2: 35,
  3: 48,
  4: 58,
  5: 68,
};

export const CHAMBER_NAMES: Readonly<Record<ChamberNumber, string>> = {
  1: "Keep of the Lead Lord",
  2: "Gungeon Proper",
  3: "Black Powder Mine",
  4: "The Hollow",
  5: "The Forge",
};
