import type {
  ClassSpec,
  CommandoClassId,
  FortificationKind,
  HeavyWeaponId,
  LoadoutSelection,
  LookSensitivityPreset,
  MeleeWeaponId,
  MeleeWeaponSpec,
  OperationId,
  OperationSpec,
  PersonalizationSelection,
  PrimaryWeaponId,
  SecondaryWeaponId,
  SkillMorphSpec,
  SquadPatchId,
  ThrowableKind,
  VehicleKind,
  VehicleLiveryId,
  VehicleSpec,
  VisorAccentId,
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

export const ALL_WEAPON_IDS: readonly WeaponId[] = [
  "assault-rifle",
  "holo-shotgun",
  "keris-smg",
  "mk110-sniper",
  "casull-revolver",
  "flamethrower",
  "thumper-gl",
];

export const PRIMARY_WEAPON_ORDER: readonly PrimaryWeaponId[] = [
  "assault-rifle",
  "holo-shotgun",
  "keris-smg",
  "mk110-sniper",
];

export const SECONDARY_WEAPON_ORDER: readonly SecondaryWeaponId[] = [
  "holo-shotgun",
  "casull-revolver",
];

export const HEAVY_WEAPON_ORDER: readonly HeavyWeaponId[] = ["flamethrower", "thumper-gl"];

export const WEAPON_SPECS: Readonly<Record<WeaponId, WeaponSpec>> = {
  "assault-rifle": {
    id: "assault-rifle",
    name: "M4-Tactical AR",
    shortName: "M4-AR",
    magSize: 30,
    maxReserve: 180,
    fireIntervalSec: 1 / 9.5,
    reloadSec: 1.55,
    damage: 25,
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
  "keris-smg": {
    id: "keris-smg",
    name: "Keris V10 SMG",
    shortName: "SMG",
    magSize: 40,
    maxReserve: 240,
    fireIntervalSec: 1 / 16.5,
    reloadSec: 1.45,
    damage: 15,
    pellets: 1,
    range: 58,
    spreadRad: 0.042,
    adsSpreadRad: 0.015,
    knockback: 1.4,
    automatic: true,
  },
  "mk110-sniper": {
    id: "mk110-sniper",
    name: "MK110 Scoped Sniper",
    shortName: "SNIPER",
    magSize: 8,
    maxReserve: 48,
    fireIntervalSec: 1 / 1.25,
    reloadSec: 2.05,
    damage: 115,
    pellets: 1,
    range: 145,
    spreadRad: 0.035,
    adsSpreadRad: 0.0012,
    knockback: 7.5,
    automatic: false,
  },
  "casull-revolver": {
    id: "casull-revolver",
    name: "Casull 6 Revolver",
    shortName: "REVOLVER",
    magSize: 6,
    maxReserve: 48,
    fireIntervalSec: 1 / 2.4,
    reloadSec: 1.75,
    damage: 72,
    pellets: 1,
    range: 75,
    spreadRad: 0.024,
    adsSpreadRad: 0.004,
    knockback: 5.5,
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
    damage: 14,
    pellets: 1,
    range: 15,
    spreadRad: 0.14,
    adsSpreadRad: 0.1,
    knockback: 1.6,
    automatic: true,
  },
  "thumper-gl": {
    id: "thumper-gl",
    name: "Thumper Break-Action GL",
    shortName: "THUMPER",
    magSize: 1,
    maxReserve: 14,
    fireIntervalSec: 1,
    reloadSec: 1.35,
    damage: 220,
    pellets: 1,
    range: 65,
    spreadRad: 0.018,
    adsSpreadRad: 0.006,
    knockback: 14.0,
    automatic: false,
  },
};

export const MELEE_WEAPON_ORDER: readonly MeleeWeaponId[] = ["wonderboy-bat", "katana", "fire-axe"];

export const MELEE_WEAPON_SPECS: Readonly<Record<MeleeWeaponId, MeleeWeaponSpec>> = {
  "wonderboy-bat": {
    id: "wonderboy-bat",
    name: "Wonderboy Bat",
    shortName: "BAT",
    damage: 65,
    range: 3.6,
    arcCos: Math.cos((55 * Math.PI) / 180),
    cooldownFreshSec: 0.48,
    cooldownExhaustedSec: 0.82,
    staminaCost: 1.0,
    knockback: 12,
    armorMult: 1.0,
    dismemberBonus: 0,
    isBladed: false,
  },
  katana: {
    id: "katana",
    name: "Tachibana Katana",
    shortName: "KATANA",
    damage: 54,
    range: 4.1,
    arcCos: Math.cos((67.5 * Math.PI) / 180),
    cooldownFreshSec: 0.32,
    cooldownExhaustedSec: 0.62,
    staminaCost: 0.7,
    knockback: 7.5,
    armorMult: 1.0,
    dismemberBonus: 0.5,
    isBladed: true,
  },
  "fire-axe": {
    id: "fire-axe",
    name: "Heavy Fire Axe",
    shortName: "FIRE AXE",
    damage: 115,
    range: 3.4,
    arcCos: Math.cos((42.5 * Math.PI) / 180),
    cooldownFreshSec: 0.68,
    cooldownExhaustedSec: 1.05,
    staminaCost: 1.35,
    knockback: 15,
    armorMult: 1.25,
    dismemberBonus: 0.35,
    isBladed: true,
  },
};

export const THROWABLE_ORDER: readonly ThrowableKind[] = ["frag", "molotov", "bait-grenade"];

export const DEFAULT_LOADOUT: LoadoutSelection = {
  primary: "assault-rifle",
  secondary: "holo-shotgun",
  heavy: "flamethrower",
  melee: "wonderboy-bat",
  throwable: "frag",
};

export const VEHICLE_ORDER: readonly VehicleKind[] = ["maverick", "thunder", "ambulance"];

export const VEHICLE_SPECS: Readonly<Record<VehicleKind, VehicleSpec>> = {
  maverick: {
    id: "maverick",
    name: "Maverick 4x4",
    shortName: "MAVERICK",
    baseArmor: 140,
    topSpeed: 18.5,
    weaponLabel: "TWIN .50 HMG",
    specialLabel: "EMP BLAST",
    specialCooldownSec: 10,
    tailgateKind: "ammo",
  },
  thunder: {
    id: "thunder",
    name: "Thunder Pyro Pickup",
    shortName: "THUNDER",
    baseArmor: 125,
    topSpeed: 19.6,
    weaponLabel: "BED FLAMETHROWER",
    specialLabel: "FLAME RING",
    specialCooldownSec: 11,
    tailgateKind: "ammo",
  },
  ambulance: {
    id: "ambulance",
    name: "Ambulance #274",
    shortName: "AMBULANCE",
    baseArmor: 165,
    topSpeed: 17.2,
    weaponLabel: "ROOF AUTO-SMG",
    specialLabel: "HEAL PULSE",
    specialCooldownSec: 12,
    tailgateKind: "medkit",
  },
};

export const SKILL_MORPH_SPECS: readonly SkillMorphSpec[] = [
  {
    id: "base",
    classId: "strike",
    unlockLevel: 1,
    name: "Kinetic Fireball",
    summary: "Explosive incendiary orb (7.5m blast, 180 dmg).",
  },
  {
    id: "strike-shatterblast",
    classId: "strike",
    unlockLevel: 5,
    name: "Shatterblast Cluster",
    summary: "Fireball splits on impact into 3 cluster micro-blasts.",
  },
  {
    id: "strike-sentinel",
    classId: "strike",
    unlockLevel: 10,
    name: "Plasma Sentinel Orb",
    summary: "Deploys a stationary 10s plasma cutter turret orb.",
  },
  {
    id: "base",
    classId: "operator",
    unlockLevel: 1,
    name: "Combat/Repair Drone",
    summary: "Armed 12s drone zaps horde & repairs active vehicle.",
  },
  {
    id: "operator-emp-drone",
    classId: "operator",
    unlockLevel: 5,
    name: "EMP Arc Drone",
    summary: "Drone zaps chain-stun specials and pulse EMP every 3.5s.",
  },
  {
    id: "operator-overclock",
    classId: "operator",
    unlockLevel: 10,
    name: "Overclock Telemetry",
    summary: "+50% drone RoF, +22 armor/s vehicle repair & +15% speed.",
  },
  {
    id: "base",
    classId: "medic",
    unlockLevel: 1,
    name: "Field Heal Pulse",
    summary: "Restores +55 HP, purges sludge, and deploys a healing dome.",
  },
  {
    id: "medic-emergency-aid",
    classId: "medic",
    unlockLevel: 5,
    name: "Emergency Aid Surge",
    summary: "Instant squad-wide +60 HP and revives downed bots within 22m.",
  },
  {
    id: "medic-overcharge-dome",
    classId: "medic",
    unlockLevel: 10,
    name: "Overcharge Dome",
    summary: "Expanded 9.5m dome granting +8 HP/s overheal up to 140 HP.",
  },
  {
    id: "base",
    classId: "defender",
    unlockLevel: 1,
    name: "Shock Barricade",
    summary: "Deploys a 10s electrified barrier that slows & zaps horde.",
  },
  {
    id: "defender-aegis",
    classId: "defender",
    unlockLevel: 5,
    name: "Mobile Aegis Dome",
    summary: "Player-anchored shield dome moving with Cato (-35% dmg taken).",
  },
  {
    id: "defender-triad",
    classId: "defender",
    unlockLevel: 10,
    name: "Triad Shock Wall",
    summary: "Deploys 3 flanking shock barriers with Lightning Round DPS.",
  },
];

export const WEAPON_RARITY_LABELS: readonly [string, string, string, string, string] = [
  "Common",
  "Uncommon",
  "Rare",
  "Epic",
  "Legendary",
];

export const WEAPON_RARITY_HEX: readonly [string, string, string, string, string] = [
  "#F4F7FA",
  "#2CE66D",
  "#38BDF8",
  "#A855F7",
  "#F59E0B",
];

export const WEAPON_RARITY_DAMAGE_MULT: readonly [number, number, number, number, number] = [
  1.0, 1.12, 1.24, 1.38, 1.52,
];

export const WEAPON_RARITY_RELOAD_MULT: readonly [number, number, number, number, number] = [
  1.0, 0.94, 0.88, 0.82, 0.76,
];

export const WEAPON_RARITY_UPGRADE_COSTS: readonly [number, number, number, number] = [
  40, 80, 140, 220,
];

export const MAX_ACTIVE_ZOMBIES = 32;
export const MAX_ZOMBIE_CORPSES = 20;
export const CORPSE_LIFETIME_SEC = 30;
export const WINCH_MAX_RANGE = 38;
export const WINCH_GATE_PULL_SEC = 1.6;
export const BLAST_GATE_HP = 900;
export const EXTRACTION_DURATION_SEC = 35;
export const PLAYER_EYE_HEIGHT = 1.68;
export const CRATE_RESPAWN_SEC = 35;
export const VEHICLE_INTERACT_RADIUS = 5.4;
export const VEHICLE_AMMO_BOX_INTERACT_RADIUS = 2.9;
export const VEHICLE_AMMO_BOX_COOLDOWN_SEC = 30;
export const NEST_MAX_HP = 450;
export const SLOB_BOSS_MAX_HP = 2700;
/** Length of the boss collapse; its body then stays in the world until the mission ends. */
export const BOSS_DEATH_ANIM_SEC = 3.5;
/** Solid body of the living boss: nobody walks, drives or looks from inside this circle. */
export const BOSS_BODY_RADIUS_M = 1.9;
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
    biomeId: "sludge-valley",
    missionTemplate: "valley-nests",
    defaultVehicle: "maverick",
  },
  "red-tide": {
    id: "red-tide",
    code: "OP 02",
    name: "CHURCH OF THE DAMNED",
    tagline:
      "Bright daylight PNW highway & Containment Dam A-11 leading to St. Godard's 3-wave Church Siege, Gallagher Shockwave, and Thunder flame truck (+40% swarm, 1.5x score).",
    difficultyTag: "HARDCORE",
    accentHex: "#E85D2A",
    swarmMult: 1.4,
    enemyHpMult: 1.2,
    enemySpeedMult: 1.15,
    scoreMult: 1.5,
    startingSpareParts: 1,
    skipToBossBlitz: false,
    extractionDurationSec: 35,
    biomeId: "church-damned",
    missionTemplate: "church-siege",
    defaultVehicle: "thunder",
  },
  "slob-blitz": {
    id: "slob-blitz",
    code: "OP 03",
    name: "NEON MOTEL CATACLYSM",
    tagline:
      "Bioluminescent sunrise motel retrieval under the Sludge God Eye: 4 Spare Parts, 15s mega-wave, immediate Slob Boss, Ambulance #274, and 25s Crimson Cataclysm Extraction.",
    difficultyTag: "BOSS RUSH",
    accentHex: "#FF3B5C",
    swarmMult: 1.2,
    enemyHpMult: 1.0,
    enemySpeedMult: 1.05,
    scoreMult: 1.25,
    startingSpareParts: 4,
    skipToBossBlitz: true,
    extractionDurationSec: 25,
    biomeId: "neon-motel",
    missionTemplate: "motel-retrieval",
    defaultVehicle: "ambulance",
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

export const FORTIFICATION_CYCLE_ORDER: readonly FortificationKind[] = [
  "auto-turret",
  "shock-coil",
  "floodlight-generator",
  "saw-trap",
  "mortar",
  "barbed-wire",
];

export const FORTIFICATION_COSTS: Readonly<Record<FortificationKind, number>> = {
  "barbed-wire": 1,
  "shock-coil": 2,
  "auto-turret": 2,
  "floodlight-generator": 1,
  "saw-trap": 2,
  mortar: 2,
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
export const PLAYER_COCOON_RESPAWN_SEC = 6.0;
export const BOT_COCOON_RESPAWN_SEC = 12.0;
export const BOT_MAX_SPARE_PARTS = 2;
export const EXTRACTION_BOARDING_RADIUS = 4.2;
export const EXTRACTION_BOARDING_HOLD_SEC = 0.6;
/** Everyone sees the chopper touch down before the mission can end. */
export const EXTRACTION_LANDED_BEAT_SEC = 1.8;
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
export const SLUDGE_SEED_BONUS_XP = 150;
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
  "saw-trap": 290,
  mortar: 340,
};

export const FORTIFICATION_MAX_AMMO: Readonly<Record<FortificationKind, number>> = {
  "barbed-wire": 0,
  "shock-coil": 0,
  "auto-turret": 180,
  "floodlight-generator": 0,
  "saw-trap": 0,
  mortar: 6,
};

export const VISOR_ACCENT_ORDER: readonly VisorAccentId[] = [
  "sludge-cyan",
  "crimson-ops",
  "hazard-amber",
  "toxic-lime",
];

export const SQUAD_PATCH_ORDER: readonly SquadPatchId[] = [
  "skull-ops",
  "hazard-core",
  "v8-turbo",
  "omega-shield",
];

export const VEHICLE_LIVERY_ORDER: readonly VehicleLiveryId[] = [
  "olive-drab",
  "midnight-ops",
  "bio-hazard",
  "crimson-raider",
];

/** Body paint per livery, or null for the paint the vehicle left the factory with. */
export const VEHICLE_LIVERY_PAINT: Readonly<Record<VehicleLiveryId, string | null>> = {
  "olive-drab": null,
  "midnight-ops": "#2A3B5C",
  "bio-hazard": "#C9D42A",
  "crimson-raider": "#A3202A",
};

/** Weapons whose model draws its own aiming mark down the sights, so the HUD crosshair steps aside. */
export const WEAPONS_WITH_SIGHT_RETICLE: ReadonlySet<WeaponId> = new Set<WeaponId>([
  "assault-rifle",
  "holo-shotgun",
  "keris-smg",
  "casull-revolver",
  "flamethrower",
  "thumper-gl",
]);

/** Length of the throw animation, and how long after the press the throwable leaves the hand. */
export const GRENADE_THROW_ANIM_SEC = 0.5;
export const GRENADE_RELEASE_SEC = 0.12;

/** How far the Thunder's bed flamethrower burns. The drawn jet reaches the same distance. */
export const THUNDER_FLAME_RANGE_M = 18;

export const DEFAULT_PERSONALIZATION: PersonalizationSelection = {
  visorAccent: "sludge-cyan",
  squadPatch: "skull-ops",
  vehicleLivery: "olive-drab",
};
