import type {
  ClassSpec,
  CommandoClassId,
  FortificationKind,
  LookSensitivityPreset,
  OperationId,
  OperationSpec,
  WeaponId,
  WeaponSpec,
} from "./types.ts";

export const GAME_ID = "sludge-squad";
export const GAME_TITLE = "Sludge Squad";
export const STORAGE_KEY = "silly-little-xbox-games:sludge-squad:v1";

export const CLASS_ORDER: readonly CommandoClassId[] = ["strike", "operator", "medic", "defender"];

export const CLASS_SPECS: Readonly<Record<CommandoClassId, ClassSpec>> = {
  strike: {
    id: "strike",
    name: "Strike",
    mercName: "Walter",
    roleTag: "ASSAULT / PYRO",
    accentHex: "#D94A22",
    skillName: "Kinetic Fireball",
    skillSummary:
      "Launches an explosive incendiary orb (7.5m blast, 180 dmg). +15% firearm damage.",
    skillCooldownSec: 10,
    maxHp: 100,
    damageMult: 1.15,
    reloadSpeedMult: 1,
    meleeMult: 1,
    vehicleArmorMult: 1,
    winchPullMult: 1,
  },
  operator: {
    id: "operator",
    name: "Operator",
    mercName: "Ruby",
    roleTag: "DRONE / MECHANIC",
    accentHex: "#F59E20",
    skillName: "Combat/Repair Drone",
    skillSummary:
      "Deploys an armed drone for 12s that zaps zombies & repairs Maverick. +30% armor & winch speed.",
    skillCooldownSec: 14,
    maxHp: 100,
    damageMult: 1,
    reloadSpeedMult: 1,
    meleeMult: 1,
    vehicleArmorMult: 1.3,
    winchPullMult: 1.3,
  },
  medic: {
    id: "medic",
    name: "Medic",
    mercName: "Astrid",
    roleTag: "FIELD SUPPORT",
    accentHex: "#32D94E",
    skillName: "Field Heal Pulse",
    skillSummary:
      "Restores +55 HP, purges sludge, and knocks back nearby horde. +25 Max HP & +25% reload speed.",
    skillCooldownSec: 12,
    maxHp: 125,
    damageMult: 1,
    reloadSpeedMult: 1.25,
    meleeMult: 1,
    vehicleArmorMult: 1,
    winchPullMult: 1,
  },
  defender: {
    id: "defender",
    name: "Defender",
    mercName: "Cato",
    roleTag: "BREACHER / MELEE",
    accentHex: "#3DE8FF",
    skillName: "Shock Barricade",
    skillSummary:
      "Deploys an electrified barrier for 10s that slows & zaps horde. +35% Wonderboy melee power.",
    skillCooldownSec: 12,
    maxHp: 100,
    damageMult: 1,
    reloadSpeedMult: 1,
    meleeMult: 1.35,
    vehicleArmorMult: 1,
    winchPullMult: 1,
  },
};

export const WEAPON_ORDER: readonly WeaponId[] = ["assault-rifle", "holo-shotgun", "flamethrower"];

export const WEAPON_SPECS: Readonly<Record<WeaponId, WeaponSpec>> = {
  "assault-rifle": {
    id: "assault-rifle",
    name: "M4-Tactical AR",
    shortName: "M4-AR",
    magSize: 30,
    maxReserve: 180,
    fireIntervalSec: 1 / 9.5,
    reloadSec: 1.55,
    damage: 26,
    pellets: 1,
    range: 95,
    spreadRad: 0.022,
    adsSpreadRad: 0.005,
    knockback: 2.2,
    automatic: true,
  },
  "holo-shotgun": {
    id: "holo-shotgun",
    name: "Trench Holo Shotgun",
    shortName: "SHOTGUN",
    magSize: 8,
    maxReserve: 56,
    fireIntervalSec: 1 / 1.35,
    reloadSec: 1.85,
    damage: 18,
    pellets: 6,
    range: 32,
    spreadRad: 0.09,
    adsSpreadRad: 0.055,
    knockback: 9.5,
    automatic: false,
  },
  flamethrower: {
    id: "flamethrower",
    name: "Sludge-Melter",
    shortName: "FLAMER",
    magSize: 60,
    maxReserve: 180,
    fireIntervalSec: 1 / 14,
    reloadSec: 2.1,
    damage: 16,
    pellets: 1,
    range: 17,
    spreadRad: 0.14,
    adsSpreadRad: 0.1,
    knockback: 1.6,
    automatic: true,
  },
};

export const MAX_ACTIVE_ZOMBIES = 32;
export const MAX_ZOMBIE_CORPSES = 20;
export const CORPSE_LIFETIME_SEC = 30;
export const WINCH_MAX_RANGE = 38;
export const WINCH_GATE_PULL_SEC = 1.6;
export const BLAST_GATE_HP = 220;
export const EXTRACTION_DURATION_SEC = 35;
export const PLAYER_EYE_HEIGHT = 1.68;
export const CRATE_RESPAWN_SEC = 35;
export const VEHICLE_INTERACT_RADIUS = 5.4;
export const VEHICLE_AMMO_BOX_INTERACT_RADIUS = 2.9;
export const VEHICLE_AMMO_BOX_COOLDOWN_SEC = 30;
export const NEST_MAX_HP = 450;
export const SLOB_BOSS_MAX_HP = 1800;
export const FIXED_DT = 1 / 60;
export const SHOTGUN_RELOAD_ENTER_SEC = 0.22;
export const SHOTGUN_RELOAD_SHELL_SEC = 0.42;
export const SHOTGUN_RELOAD_PUMP_SEC = 0.38;

export const OPERATION_ORDER: readonly OperationId[] = ["sludge-valley", "red-tide", "slob-blitz"];

export const OPERATION_SPECS: Readonly<Record<OperationId, OperationSpec>> = {
  "sludge-valley": {
    id: "sludge-valley",
    code: "OP 01",
    name: "SLUDGE VALLEY",
    tagline:
      "Cold twilight mist over the full 4-zone campaign: purge 3 Nests, slay the Slob Boss, and hold the 35s Extraction.",
    difficultyTag: "STANDARD",
    accentHex: "#3DE8FF",
    swarmMult: 1.0,
    enemyHpMult: 1.0,
    enemySpeedMult: 1.0,
    scoreMult: 1.0,
    startingSpareParts: 1,
    skipToBossBlitz: false,
    extractionDurationSec: 35,
  },
  "red-tide": {
    id: "red-tide",
    code: "OP 02",
    name: "RED TIDE NIGHTMARE",
    tagline:
      "Rust-amber storm haze: +40% swarm cap & spawn rate, +20% enemy HP, +15% speed, and 1.5x score multiplier.",
    difficultyTag: "HARDCORE",
    accentHex: "#E85D2A",
    swarmMult: 1.4,
    enemyHpMult: 1.2,
    enemySpeedMult: 1.15,
    scoreMult: 1.5,
    startingSpareParts: 1,
    skipToBossBlitz: false,
    extractionDurationSec: 35,
  },
  "slob-blitz": {
    id: "slob-blitz",
    code: "OP 03",
    name: "SLOB BLITZ",
    tagline:
      "Stormy midnight boss rush at the Drill Site: 4 Spare Parts, 15s mega-wave, immediate Slob Boss, and 25s Extraction.",
    difficultyTag: "BOSS RUSH",
    accentHex: "#FF3B5C",
    swarmMult: 1.2,
    enemyHpMult: 1.0,
    enemySpeedMult: 1.05,
    scoreMult: 1.25,
    startingSpareParts: 4,
    skipToBossBlitz: true,
    extractionDurationSec: 25,
  },
};

export const GOON_MAX_HP = 420;
export const GOON_BODY_ARMOR_MULT = 0.78;
export const GOON_CROWN_CRIT_MULT = 2.4;
export const GOON_SLAM_RADIUS = 3.8;
export const GOON_SLAM_WINDUP_SEC = 0.72;
export const GOON_SLAM_RECOVER_SEC = 0.65;
export const MAX_ACTIVE_GOONS = 2;

export const FLOODLIGHT_RADIUS = 12.0;
export const FLOODLIGHT_DAMAGE_MULT = 1.15;
export const FLOODLIGHT_CRIT_AMP_MULT = 1.15;

export const MELEE_MAX_STAMINA = 3;
export const MELEE_STAMINA_REGEN_DELAY_SEC = 0.65;
export const MELEE_STAMINA_REGEN_PER_SEC = 1.15;
export const MELEE_COOLDOWN_FRESH_SEC = 0.48;
export const MELEE_COOLDOWN_EXHAUSTED_SEC = 0.82;

export const LOOK_SENSITIVITY_ORDER: readonly LookSensitivityPreset[] = ["low", "medium", "high"];
export const LOOK_SENSITIVITY_MULT: Readonly<Record<LookSensitivityPreset, number>> = {
  low: 0.65,
  medium: 1.0,
  high: 1.45,
};

export const FORTIFICATION_COSTS: Readonly<Record<FortificationKind, number>> = {
  "barbed-wire": 1,
  "shock-coil": 2,
  "auto-turret": 2,
  "floodlight-generator": 1,
};

export const RANGE_TARGET_POPUP_SEC = 3.0;
export const HUB_BARREL_RESPAWN_SEC = 5.0;
export const ACID_PUDDLE_DURATION_SEC = 7.0;
export const MAX_ACID_PUDDLES = 12;

export const COMMANDO_MODEL_BY_CLASS: Readonly<
  Record<CommandoClassId, "commando-walter" | "commando-ruby" | "commando-cato" | "commando-astrid">
> = {
  strike: "commando-walter",
  operator: "commando-ruby",
  medic: "commando-astrid",
  defender: "commando-cato",
};

export const PLAYER_MAX_HEARTS = 4;
export const PLAYER_DOWNED_BLEEDOUT_SEC = 20;
export const PLAYER_DOWNED_EYE_HEIGHT = 0.55;
export const PLAYER_DOWNED_CRAWL_SPEED = 1.65;
export const PLAYER_REVIVE_HOLD_SEC = 2.2;
export const PLAYER_REVIVE_RADIUS = 3.2;
export const PLAYER_OVERHEAL_CAP = 150;
export const PLAYER_OVERHEAL_DECAY_PER_SEC = 2.5;
export const MEDKIT_MAX_CARRY = 2;
export const MEDKIT_STARTING_COUNT = 1;
export const MEDKIT_HEAL_AMOUNT = 85;
export const SLUDGE_SEED_BONUS_SCORE = 500;
export const SLUDGE_SEED_INTERACT_RADIUS = 3.0;
export const PING_TTL_SEC = 12.0;
export const PING_MAX_RANGE = 90;
export const HIT_INDICATOR_DURATION_SEC = 1.15;
export const VEHICLE_HORN_COOLDOWN_SEC = 1.0;

export const BOT_MAX_HP = 120;
export const BOT_TELEPORT_DIST = 36;
export const BOT_FOLLOW_SPEED = 6.2;
export const BOT_FIRE_RANGE = 26;
export const BOT_FIRE_INTERVAL_SEC = 0.42;
export const BOT_DAMAGE = 14;
export const BOT_REVIVE_TIME_SEC = 2.2;

export const FORTIFICATION_MAX_HP: Readonly<Record<FortificationKind, number>> = {
  "barbed-wire": 260,
  "shock-coil": 320,
  "auto-turret": 300,
  "floodlight-generator": 280,
};
