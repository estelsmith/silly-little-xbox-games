import { chopperSolidity, resolveCircleVsChopper } from "./chopperApproach.ts";
import {
  ACID_PUDDLE_DURATION_SEC,
  ALL_WEAPON_IDS,
  BLAST_GATE_HP,
  BOSS_BODY_RADIUS_M,
  BOSS_DEATH_ANIM_SEC,
  BOT_COCOON_RESPAWN_SEC,
  BOT_DAMAGE,
  BOT_FIRE_INTERVAL_SEC,
  BOT_FIRE_RANGE,
  BOT_FOLLOW_SPEED,
  BOT_MAX_HP,
  BOT_MAX_SPARE_PARTS,
  BOT_REVIVE_TIME_SEC,
  BOT_TELEPORT_DIST,
  CLASS_ORDER,
  CLASS_SPECS,
  COMMANDO_MODEL_BY_CLASS,
  CORPSE_LIFETIME_SEC,
  CRATE_RESPAWN_SEC,
  DEFAULT_LOADOUT,
  DEFAULT_PERSONALIZATION,
  EXTRACTION_BOARDING_HOLD_SEC,
  EXTRACTION_BOARDING_RADIUS,
  EXTRACTION_LANDED_BEAT_SEC,
  FLOODLIGHT_CRIT_AMP_MULT,
  FLOODLIGHT_DAMAGE_MULT,
  FLOODLIGHT_RADIUS,
  FORTIFICATION_COSTS,
  FORTIFICATION_CYCLE_ORDER,
  FORTIFICATION_MAX_AMMO,
  FORTIFICATION_MAX_HP,
  GOON_BODY_ARMOR_MULT,
  GOON_CROWN_CRIT_MULT,
  GOON_MAX_HP,
  GOON_SLAM_RADIUS,
  GOON_SLAM_RECOVER_SEC,
  GOON_SLAM_WINDUP_SEC,
  HIT_INDICATOR_DURATION_SEC,
  MAX_ACID_PUDDLES,
  MAX_ACTIVE_GOONS,
  MAX_ACTIVE_ZOMBIES,
  MAX_ZOMBIE_CORPSES,
  MEDKIT_HEAL_AMOUNT,
  MEDKIT_MAX_CARRY,
  MEDKIT_STARTING_COUNT,
  MELEE_MAX_STAMINA,
  MELEE_STAMINA_REGEN_DELAY_SEC,
  MELEE_STAMINA_REGEN_PER_SEC,
  MELEE_WEAPON_SPECS,
  NEST_MAX_HP,
  OPERATION_SPECS,
  PING_MAX_RANGE,
  PING_TTL_SEC,
  PLAYER_COCOON_RESPAWN_SEC,
  PLAYER_DOWNED_BLEEDOUT_SEC,
  PLAYER_DOWNED_CRAWL_SPEED,
  PLAYER_DOWNED_EYE_HEIGHT,
  PLAYER_EYE_HEIGHT,
  PLAYER_MAX_HEARTS,
  PLAYER_OVERHEAL_CAP,
  PLAYER_OVERHEAL_DECAY_PER_SEC,
  PLAYER_REVIVE_HOLD_SEC,
  PLAYER_REVIVE_RADIUS,
  RANGE_TARGET_POPUP_SEC,
  SHOTGUN_RELOAD_ENTER_SEC,
  SHOTGUN_RELOAD_PUMP_SEC,
  SHOTGUN_RELOAD_SHELL_SEC,
  SKILL_MORPH_SPECS,
  SLOB_BOSS_MAX_HP,
  SLUDGE_SEED_BONUS_SCORE,
  SLUDGE_SEED_BONUS_XP,
  SLUDGE_SEED_INTERACT_RADIUS,
  GRENADE_RELEASE_SEC,
  GRENADE_THROW_ANIM_SEC,
  THUNDER_FLAME_RANGE_M,
  VEHICLE_AMMO_BOX_COOLDOWN_SEC,
  VEHICLE_AMMO_BOX_INTERACT_RADIUS,
  VEHICLE_HORN_COOLDOWN_SEC,
  VEHICLE_INTERACT_RADIUS,
  VEHICLE_SPECS,
  WEAPON_RARITY_DAMAGE_MULT,
  WEAPON_RARITY_RELOAD_MULT,
  WEAPON_SPECS,
  WINCH_GATE_PULL_SEC,
  WINCH_MAX_RANGE,
} from "./constants.ts";
import { getWeaponUpgradeCost } from "./storage.ts";
import type {
  AcidPuddleVfxState,
  BaitLureState,
  BarracksTabId,
  BarrelSimState,
  BarricadeSimState,
  BloodBurstVfxState,
  BloodDecalVfxState,
  BloodKind,
  BossChargeLane,
  BossTelegraphKind,
  BulletImpactSurface,
  BulletImpactVfx,
  CommandoClassId,
  CompassPoiMarker,
  ContextPrompt,
  ContextPromptKind,
  DroneRepairBeamState,
  DroneSimState,
  EnemyKind,
  EnemySimState,
  ExplosionVfxState,
  FootstepGait,
  FootstepSurface,
  FortificationKind,
  FortificationSlotState,
  FuelCanSimState,
  GameMode,
  GrenadeHazardIndicator,
  GroundFirePatch,
  HitMarkerKind,
  HubModalKind,
  InputDisplayMode,
  KillFeedEntry,
  LoadoutSelection,
  MedicHealDomeState,
  MissionRank,
  MissionStage,
  NestSimState,
  OperationId,
  PersistentProgress,
  PersonalizationSelection,
  PhaseBannerState,
  PingSimState,
  PingTargetKind,
  PlayerSimState,
  ProjectedScreenMarker,
  ProjectileSimState,
  RadioBannerState,
  RangeTargetState,
  RepairSkillCheckState,
  RunStats,
  SimEvent,
  SimInputFrame,
  SkillMorphId,
  SludgeEruptionVfxState,
  SludgeEyePhase,
  SludgeSeedState,
  SquadDebriefEntry,
  SquadmateHudEntry,
  SquadmateSimState,
  SupplyCrateSimState,
  ToxicHudSnapshot,
  TracerVfxState,
  VehicleCameraMode,
  VehicleKind,
  VehicleSimState,
  WeaponAmmoState,
  WeaponId,
  WeaponRarityTier,
  WinchAnchorDef,
  WorldLayout,
  Vec3Like,
} from "./types.ts";
import {
  type CircleCollisionResult,
  CAB_MAX_LEAN_YAW_RAD,
  computeVehicleCabCameraPose,
  computeVehicleGunPivot,
  VEHICLE_GUN_MOUNTS,
  computeVehicleChaseCameraPose,
  createNavField,
  createWorldLayoutForOperation,
  findBestWinchAnchor,
  type NavField,
  raycastBoulders,
  raycastRocks,
  raycastLowCover,
  raycastTerrain,
  resolveCircleVsCircle,
  resolveCircleVsObb,
  resolveCircleWorldCollisions,
  sampleFootstepSurface,
  sampleMudFactor,
  isNavReachable,
  sampleNavDetour,
  sampleNavDistance,
  sampleSupportHeight,
  sampleTerrainHeight,
  sampleTerrainNormal,
  setActiveBiome,
  updateNavField,
  VEHICLE_MUD_SINK_M,
  type VehicleChaseCameraPose,
} from "./worldData.ts";

const VEHICLE_RADIO_NAMES: Readonly<Record<VehicleKind, string>> = {
  maverick: "Maverick",
  thunder: "Thunder",
  ambulance: "Ambulance",
};
const PLAYER_RADIUS = 0.55;
const VEHICLE_RADIUS = 2.0;
const VEHICLE_OBB_HALF_W = 1.28;
const VEHICLE_OBB_HALF_L = 2.55;
/** Bullets barely mark the gate; the winch or explosives are the quick ways through. */
const GATE_SMALL_ARMS_MULT = 0.3;
const GATE_TURRET_MULT = 0.4;
const REVIVE_GRACE_SEC = 2.25;
/** Attacking ends the revive protection, but never within this long of standing up. */
const REVIVE_GRACE_MIN_SEC = 1;
const REVIVE_KNOCKBACK_RADIUS = 4.5;
const REVIVE_KNOCKBACK_SPEED = 9;
const BARREL_COLLIDER_RADIUS = 0.65;
const NEST_COLLIDER_RADIUS = 2.05;
const CRATE_HALF_W = 0.84;
const CRATE_HALF_D = 0.54;
const CRATE_INTERACT_RADIUS = 3.0;
const HOLD_DURATION_SUPPLY_CRATE_SEC = 0.8;
const HOLD_DURATION_VEHICLE_AMMO_SEC = 0.65;
const HOLD_DURATION_ENTER_VEHICLE_SEC = 0.55;
const HOLD_DURATION_EXIT_VEHICLE_SEC = 0.4;
const HOLD_DURATION_REPAIR_VEHICLE_SEC = 1.8;
const HOLD_DURATION_REPAIR_VEHICLE_OPERATOR_SEC = 1.35;
const MAX_PROGRESSION_VALUE = 9_999_999;
const HOLD_DURATION_BUILD_FORT_SEC = 0.7;
const HOLD_DURATION_REPAIR_FORT_SEC = 0.7;
const HOLD_DURATION_SLUDGE_SEED_SEC = 0.55;
const HOLD_DURATION_HUB_AMMO_SEC = 0.55;
const HOLD_DURATION_FUEL_CAN_PICKUP_SEC = 0.45;
const HOLD_DURATION_FUEL_CAN_POUR_SEC = 0.65;
const FUEL_CAN_INTERACT_RADIUS = 2.8;
const FUEL_CAN_REFUEL_AMOUNT = 65;
const SAW_TRAP_RADIUS = 3.4;
const SAW_TRAP_DPS = 58;
const MORTAR_MIN_RANGE = 5.0;
const MORTAR_MAX_RANGE = 38.0;
const MORTAR_FIRE_INTERVAL_SEC = 3.4;
const MORTAR_GRAVITY = 14.0;
const THUMPER_GRAVITY = 15.0;
const MOLOTOV_GRAVITY = 16.0;
const BAIT_LURE_DURATION_SEC = 6.0;
const BAIT_LURE_RADIUS = 24.0;
const SKUNK_AURA_RADIUS = 7.5;
const SKUNK_SPEED_MULT = 1.28;
const SKUNK_INCOMING_DMG_MULT = 0.8;
const SNARE_RANGE = 7.5;
const SNARE_BREAK_HP = 65;
const SNARE_DPS = 6.0;
const STALKER_TELEGRAPH_SEC = 1.45;
const STALKER_DAMAGE_PLAYER = 24;
const STALKER_DAMAGE_VEHICLE = 16;
const SPAWN_INWARD_STEPS = [1, 0.7, 0.4, 0] as const;
const CHURCH_WAVE_DURATION_SEC = 22.0;
/** Gaps between pushes in the siege and the extraction, before the operation's swarm multiplier. */
const CHURCH_REINFORCE_SEC = 7;
const EXTRACTION_WAVE_SEC = 5.75;
const DODGE_DURATION_SEC = 0.26;
const DODGE_COOLDOWN_SEC = 1.35;
const DODGE_SPEED = 13.5;
const DODGE_STAMINA_COST = 0.8;
const CLINGER_MAX_COUNT = 4;
/** Fighting time a fresh Slob Boss waits before its first slam, charge or volley. */
const BOSS_FIRST_SPECIAL_DELAY_SEC = 3.5;
/** Four clingers hold the vehicle to about 8 m/s, so shaking them must work below that. */
const CLINGER_SHAKE_MIN_SPEED = 5.5;
const CLINGER_SHAKE_SEC = 0.6;
const CLINGER_OFFSETS: readonly (readonly [number, number])[] = [
  [0, 1.9],
  [-1.35, 0.2],
  [1.35, 0.2],
  [0, -2.0],
];
const DRY_FIRE_COOLDOWN_SEC = 0.28;
const BOT_SKILL_COOLDOWN_SEC = 16.0;
const FORTIFICATION_MELEE_RADIUS = 3.2;
const FORTIFICATION_MELEE_DPS = 14;
const PHASE_BANNER_DURATION_SEC = 3.5;
const NUKER_TELL_RANGE = 18;
const VEHICLE_HORN_ALERT_RADIUS = 30;
const EMPTY_SQUADMATES_HUD: readonly SquadmateHudEntry[] = [];
const EMPTY_SCREEN_MARKERS: readonly ProjectedScreenMarker[] = [];
const BOT_VEHICLE_SEAT_OFFSETS: readonly (readonly [number, number])[] = [
  [0.55, 0.3],
  [-0.55, -0.75],
  [0.55, -0.75],
];
const BOT_VEHICLE_SEAT_FALLBACK: readonly [number, number] = [0, -0.7];
const BOT_FOLLOW_OFFSETS: readonly (readonly [number, number])[] = [
  [-3.8, -3.2],
  [3.8, -3.2],
  [-5.2, 1.4],
];
/** Stuck time before a squadmate is moved to its target; shorter when someone is bleeding out. */
const MATE_STALL_LIMIT_SEC = 3;
const MATE_STALL_LIMIT_REVIVE_SEC = 1.5;
/** A spot within a few steps of the target on foot, so never through a wall from it. */
const MATE_SPOT_MAX_WALK_M = 7.5;
const MATE_ANCHOR_MAX_WALK_M = 12;
const BOT_FOLLOW_FALLBACK: readonly [number, number] = [0, -3.5];

/** Who dealt the damage: the player, a squadmate (by index), or an automated defence. */
type HitSource = "player" | "defense" | 0 | 1 | 2;

type SteerBias = EnemySimState["steerBiasDir"];

type MutableSquadmateHudEntry = {
  -readonly [K in keyof SquadmateHudEntry]: SquadmateHudEntry[K];
};

function createSquadmateHudScratch(index: 0 | 1 | 2): MutableSquadmateHudEntry {
  return {
    index,
    classId: "strike",
    mercName: "",
    hp: 0,
    maxHp: BOT_MAX_HP,
    downed: false,
    bleedoutSec: 0,
    reviveProgress: 0,
    spareParts: 0,
    medkits: 0,
    skillReady: true,
    distanceM: 0,
    bearingDeg: 0,
  };
}
const INTERACT_TAP_RELOAD_MAX_SEC = 0.22;
const FOOTSTEP_STRIDE_WALK_M = 2.4;
const FOOTSTEP_STRIDE_SPRINT_M = 2.7;
const FOOTSTEP_STRIDE_CROUCH_M = 1.7;
/** Touchdowns slower than this (kerbs, slopes) are not reported as landings. */
const LANDING_MIN_FALL_SPEED = 3;
const LANDING_FULL_FALL_SPEED = 16;
/** The pump or bolt starts moving once the shot itself has cleared. */
const WEAPON_CYCLE_DELAY_SEC = 0.26;
const WEAPON_CYCLE_DURATION_SEC = 0.3;
const GRENADE_FUSE_SEC = 1.7;
const GRENADE_GRAVITY = 17.0;
const GRENADE_HAZARD_RADIUS_M = 14.0;
const LOW_COVER_KINDS = ["wreck", "sandbag"] as const;
const GRAVITY = 23;
const JUMP_IMPULSE = 8.1;
const WALK_SPEED = 7.2;
const SPRINT_SPEED = 10.4;
const ADS_SPEED = 4.6;
const WEAPON_SWAP_DURATION_SEC = 0.46;
const FLAMETHROWER_SWAP_DURATION_SEC = 0.52;
const WEAPON_SWAP_FIRE_BLOCK_RATIO = 0.45;
const MELEE_DURATION_SEC = 0.32;
const MAX_GRENADES = 4;
const GRENADE_COOLDOWN_SEC = 0.9;
/** Release point seen from the eye. It lies on the same line of sight as the viewmodel's open hand. */
const THROW_FWD_M = 0.9;
const THROW_LEFT_M = 0.34;
const THROW_DOWN_M = 0.23;
const EXPLOSION_VFX_DURATION_SEC = 1.55;
const EXPLOSION_SHAKE_RANGE = 24;
const EXPLOSION_SHAKE_HEAVY = 0.28;
const EXPLOSION_SHAKE_MEDIUM = 0.22;
const VEHICLE_MAX_FUEL = 100;
const VEHICLE_REVERSE_SPEED = 7.5;
const VEHICLE_ROADKILL_SPEED = 6.5;
/** Sine of the impact angle above which a hit counts as head-on and stops the vehicle. */
const VEHICLE_HEAD_ON_INTO = 0.97;
const VEHICLE_SCRAPE_FRICTION = 6;
const VEHICLE_SCRAPE_ALIGN_RATE = 3;
const VEHICLE_CONTACT_MEMORY_SEC = 0.15;
const VEHICLE_SAME_SURFACE_DOT = 0.8;
const VEHICLE_WINCH_PULL_SPEED = 5.0;
const VEHICLE_DISABLED_RECOVER_SEC = 6;
const VEHICLE_EMP_RADIUS = 13;
const VEHICLE_TURRET_INTERVAL_SEC = 1 / 11;
const VEHICLE_TURRET_DAMAGE = 29;
const THUNDER_FLAME_DAMAGE = 18;
/** Mounted guns never reload or overheat; at full damage they ended the boss fight in five seconds. */
const BOSS_VEHICLE_GUN_MULT = 0.4;
const AMBULANCE_SMG_DAMAGE = 21;
const VEHICLE_TURRET_RANGE = 95;
const DRONE_DURATION_SEC = 12;
const DRONE_RANGE = 22;
const DRONE_FIRE_INTERVAL_SEC = 0.45;
const DRONE_DAMAGE = 34;
const DRONE_REPAIR_PER_SEC = 12;
const BARRICADE_DURATION_SEC = 10;
const BARRICADE_RADIUS = 5.5;
const BARRICADE_DPS = 45;
const MAX_PROJECTILES = 16;
const MAX_TRACERS = 24;
const MAX_EXPLOSIONS = 12;
const MAX_BLOOD_BURSTS = 48;
const MAX_BLOOD_DECALS = 72;
const BLOOD_DECAL_MAX_AGE_SEC = 45;
const HOOD_GORE_ROADKILL_GAIN = 0.18;
const HOOD_GORE_MUD_WASH_PER_SEC = 0.025;
const VEHICLE_WHEEL_HALF_W = 1.05;
const VEHICLE_WHEEL_HALF_L = 1.65;
const HUB_BARRACKS_RADIUS = 3.8;
const HUB_LOCKER_RADIUS = 3.4;
const HUB_AMMO_RADIUS = 3.2;
const FORTIFICATION_BUILD_RADIUS = 3.6;
const BARBED_WIRE_RADIUS = 3.6;
const BARBED_WIRE_DPS = 12;
const SHOCK_COIL_RADIUS = 5.2;
const SHOCK_COIL_DPS = 32;
const AUTO_TURRET_RANGE = 22;
const AUTO_TURRET_INTERVAL_SEC = 0.15;
const AUTO_TURRET_DAMAGE = 26;
const ACID_PUDDLE_DPS = 11;
const ACID_PUDDLE_SLUDGE_PER_SEC = 12;
const BOSS_SLAM_WINDUP_SEC = 0.95;
const BOSS_SLAM_RECOVER_SEC = 0.8;
const BOSS_SLAM_RADIUS = 7.5;
const BOSS_CHARGE_WINDUP_SEC = 0.85;
const BOSS_CHARGE_RUSH_SEC = 1.35;
const BOSS_CHARGE_STUN_SEC = 1.6;
const ROCK_RAYCASTS = [raycastBoulders, raycastRocks] as const;
const BOSS_CHARGE_SPEED = 15.5;
const BOSS_BACK_OFF_SPEED = 2.5;
const BOSS_PERSONAL_SPACE_M = 0.25;
/** Measured to the hull's middle: just outside his personal space at the bumper, inside his reach. */
const BOSS_STOP_DIST_VEHICLE_M = 4.75;
const BOSS_ARTILLERY_WINDUP_SEC = 0.95;
const BOSS_ARTILLERY_RECOVER_SEC = 0.75;
const BOSS_ARTILLERY_GRAVITY = 12.5;
const BOSS_ARTILLERY_TTL_SEC = 3.2;
const BOSS_ARTILLERY_IMPACT_RADIUS = 3.2;
const BOSS_ARTILLERY_PUDDLE_RADIUS = 3.1;
const BOSS_ARTILLERY_FAN_RAD = 0.24;
const GOON_SLAM_TRIGGER_RANGE = 4.6;
const SLOB_BLITZ_WAVE_SEC = 15.0;
const MAX_SLUDGE_ERUPTIONS = 20;
const SLUDGE_ERUPTION_TTL_SEC = 3.5;
const REGULAR_EMERGE_DURATION_SEC = 1.25;
const BOSS_EMERGE_DURATION_SEC = 1.35;
const MAX_GROUND_FIRE_PATCHES = 10;
const GROUND_FIRE_DPS = 16;
const FLAMETHROWER_FIRE_PATCH_COOLDOWN_SEC = 0.26;
const MAX_BULLET_IMPACTS = 24;
const BULLET_IMPACT_TTL_SEC = 0.36;
const SKILL_CAST_ANIM_SEC = 0.42;
const MEDIC_HEAL_DOME_RADIUS = 7.5;
const MEDIC_HEAL_DOME_DURATION_SEC = 4.5;
const MEDIC_HEAL_DOME_HOT_DPS = 4;
const BARRICADE_HALF_W = 2.35;
const BARRICADE_HALF_D = 0.425;
const BARRICADE_ARC_INTERVAL_SEC = 0.45;
const DRONE_REPAIR_BEAM_RANGE = 34;
const BOSS_CHARGE_LANE_LENGTH = 18;
const BOSS_CHARGE_LANE_WIDTH = 3.8;
const MAX_KILLFEED_ENTRIES = 3;
const KILLFEED_TTL_SEC = 3.2;
const MELEE_HITSTOP_SEC = 0.038;
const TURRET_RECOIL_DECAY_SEC = 0.14;
const ATTACK_ANIM_SEC = 0.38;

interface VehicleSuspensionSample {
  avgY: number;
  terrainPitch: number;
  terrainRoll: number;
}

function sampleVehicleTerrainSuspension(
  x: number,
  z: number,
  yaw: number,
  out: VehicleSuspensionSample,
): VehicleSuspensionSample {
  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);
  const fx = sinY * VEHICLE_WHEEL_HALF_L;
  const fz = cosY * VEHICLE_WHEEL_HALF_L;
  const rx = cosY * VEHICLE_WHEEL_HALF_W;
  const rz = -sinY * VEHICLE_WHEEL_HALF_W;

  const hFL = sampleTerrainHeight(x + fx - rx, z + fz - rz);
  const hFR = sampleTerrainHeight(x + fx + rx, z + fz + rz);
  const hRL = sampleTerrainHeight(x - fx - rx, z - fz - rz);
  const hRR = sampleTerrainHeight(x - fx + rx, z - fz + rz);

  const frontAvg = 0.5 * (hFL + hFR);
  const rearAvg = 0.5 * (hRL + hRR);
  const leftAvg = 0.5 * (hFL + hRL);
  const rightAvg = 0.5 * (hFR + hRR);

  const rawPitch = -Math.atan2(frontAvg - rearAvg, VEHICLE_WHEEL_HALF_L * 2);
  const rawRoll = Math.atan2(rightAvg - leftAvg, VEHICLE_WHEEL_HALF_W * 2);
  out.avgY = 0.25 * (hFL + hFR + hRL + hRR);
  out.terrainPitch = Math.abs(rawPitch) < 1e-6 ? 0 : clamp(rawPitch, -0.38, 0.38);
  out.terrainRoll = Math.abs(rawRoll) < 1e-6 ? 0 : clamp(rawRoll, -0.32, 0.32);
  return out;
}

function getEnemyBloodKind(kind: EnemyKind): BloodKind {
  if (kind === "spitter" || kind === "skunk" || kind === "snare") {
    return "toxic";
  }
  if (kind === "nuker" || kind === "goon" || kind === "stalker") {
    return "molten";
  }
  return "crimson";
}

interface EnemyArchetypeSpec {
  readonly hp: number;
  readonly speed: number;
  readonly radius: number;
  readonly height: number;
  readonly damage: number;
  readonly attackRange: number;
  readonly attackCooldownSec: number;
}

const ENEMY_SPECS: Readonly<Record<EnemyKind, EnemyArchetypeSpec>> = {
  roamer: {
    hp: 75,
    speed: 3.4,
    radius: 0.55,
    height: 1.8,
    damage: 11,
    attackRange: 1.75,
    attackCooldownSec: 1.15,
  },
  sprinter: {
    hp: 55,
    speed: 6.4,
    radius: 0.5,
    height: 1.72,
    damage: 13,
    attackRange: 1.65,
    attackCooldownSec: 0.85,
  },
  nuker: {
    hp: 95,
    speed: 4.1,
    radius: 0.65,
    height: 1.85,
    damage: 24,
    attackRange: 2.3,
    attackCooldownSec: 1.2,
  },
  spitter: {
    hp: 65,
    speed: 3.6,
    radius: 0.55,
    height: 1.78,
    damage: 12,
    attackRange: 18,
    attackCooldownSec: 2.2,
  },
  goon: {
    hp: GOON_MAX_HP,
    speed: 3.1,
    radius: 0.92,
    height: 2.35,
    damage: 24,
    attackRange: 2.6,
    attackCooldownSec: 1.55,
  },
  skunk: {
    hp: 110,
    speed: 4.3,
    radius: 0.65,
    height: 1.82,
    damage: 14,
    attackRange: 2.0,
    attackCooldownSec: 1.25,
  },
  snare: {
    hp: 95,
    speed: 3.8,
    radius: 0.58,
    height: 1.92,
    damage: 10,
    attackRange: SNARE_RANGE,
    attackCooldownSec: 4.0,
  },
  stalker: {
    hp: 80,
    speed: 3.5,
    radius: 0.52,
    height: 1.62,
    damage: STALKER_DAMAGE_PLAYER,
    attackRange: 44,
    attackCooldownSec: 3.6,
  },
  "slob-boss": {
    hp: SLOB_BOSS_MAX_HP,
    speed: 4.5,
    radius: 1.55,
    height: 4.1,
    damage: 26,
    attackRange: 3.6,
    attackCooldownSec: 1.45,
  },
};

function clamp(value: number, min: number, max: number, fallback = min): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, value));
}

function wrapAngleRad(angle: number): number {
  if (!Number.isFinite(angle)) {
    return 0;
  }
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function createInitialAmmo(): Record<WeaponId, WeaponAmmoState> {
  return {
    "assault-rifle": {
      mag: WEAPON_SPECS["assault-rifle"].magSize,
      reserve: WEAPON_SPECS["assault-rifle"].maxReserve,
    },
    "holo-shotgun": {
      mag: WEAPON_SPECS["holo-shotgun"].magSize,
      reserve: WEAPON_SPECS["holo-shotgun"].maxReserve,
    },
    "keris-smg": {
      mag: WEAPON_SPECS["keris-smg"].magSize,
      reserve: WEAPON_SPECS["keris-smg"].maxReserve,
    },
    "mk110-sniper": {
      mag: WEAPON_SPECS["mk110-sniper"].magSize,
      reserve: WEAPON_SPECS["mk110-sniper"].maxReserve,
    },
    "casull-revolver": {
      mag: WEAPON_SPECS["casull-revolver"].magSize,
      reserve: WEAPON_SPECS["casull-revolver"].maxReserve,
    },
    flamethrower: {
      mag: WEAPON_SPECS.flamethrower.magSize,
      reserve: WEAPON_SPECS.flamethrower.maxReserve,
    },
    "thumper-gl": {
      mag: WEAPON_SPECS["thumper-gl"].magSize,
      reserve: WEAPON_SPECS["thumper-gl"].maxReserve,
    },
  };
}

function rayVsAabbDist(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  maxDist: number,
): number | null {
  let tMin = 0;
  let tMax = maxDist;

  if (Math.abs(dx) < 1e-8) {
    if (ox < minX || ox > maxX) return null;
  } else {
    const invDx = 1 / dx;
    let t1 = (minX - ox) * invDx;
    let t2 = (maxX - ox) * invDx;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  if (Math.abs(dz) < 1e-8) {
    if (oz < minZ || oz > maxZ) return null;
  } else {
    const invDz = 1 / dz;
    let t1 = (minZ - oz) * invDz;
    let t2 = (maxZ - oz) * invDz;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  if (Math.abs(dy) < 1e-8) {
    if (oy < minY || oy > maxY) return null;
  } else {
    const invDy = 1 / dy;
    let t1 = (minY - oy) * invDy;
    let t2 = (maxY - oy) * invDy;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  return tMin >= 0 && tMin <= maxDist ? tMin : null;
}

/**
 * Blends the heading `(nx, nz)` with its tangent on the `bias` side; `bias` 0 leaves it unchanged and
 * ±2 heads backward along the tangent instead.
 */
function steerAroundX(nx: number, nz: number, bias: SteerBias): number {
  if (bias === 0) return nx;
  const along = Math.abs(bias) === 2 ? -0.35 : 0.35;
  return (nx * along - nz * Math.sign(bias) * 0.65) / STEER_BLEND_LEN;
}

function steerAroundZ(nx: number, nz: number, bias: SteerBias): number {
  if (bias === 0) return nz;
  const along = Math.abs(bias) === 2 ? -0.35 : 0.35;
  return (nz * along + nx * Math.sign(bias) * 0.65) / STEER_BLEND_LEN;
}

const STEER_BLEND_LEN = Math.hypot(0.35, 0.65);

const cylinderHitScratch = { dist: 0, hitY: 0, localY: 0 };

/**
 * Zero-allocation ray-vs-vertical-cylinder intersection.
 * Performs the 2D horizontal circle test FIRST and only reads `baseY` (or calls `sampleTerrainHeight`)
 * when the ray actually intersects the cylinder footprint within `[0, maxDist]`.
 */
function rayVsCylinderHit(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  baseY: number | null,
  cz: number,
  radius: number,
  height: number,
  maxDist: number,
): { readonly dist: number; readonly hitY: number; readonly localY: number } | null {
  const rx = ox - cx;
  const rz = oz - cz;
  const a = dx * dx + dz * dz;
  let t: number;
  let resolvedBaseY: number;

  if (a < 1e-8) {
    if (rx * rx + rz * rz > radius * radius) {
      return null;
    }
    resolvedBaseY = baseY ?? sampleTerrainHeight(cx, cz);
    // Looking nearly straight up/down inside cylinder
    if (dy < 0 && oy >= resolvedBaseY + height) {
      t = (resolvedBaseY + height - oy) / dy;
    } else if (dy > 0 && oy <= resolvedBaseY) {
      t = (resolvedBaseY - oy) / dy;
    } else {
      t = 0.01;
    }
    if (t < 0 || t > maxDist) {
      return null;
    }
  } else {
    const b = 2 * (rx * dx + rz * dz);
    const c = rx * rx + rz * rz - radius * radius;
    const disc = b * b - 4 * a * c;
    if (disc < 0) {
      return null;
    }
    const sqrtDisc = Math.sqrt(disc);
    const inv2a = 0.5 / a;
    const t0 = (-b - sqrtDisc) * inv2a;
    const t1 = (-b + sqrtDisc) * inv2a;
    if (t1 < 0) {
      return null;
    }
    t = t0 >= 0 ? t0 : t1;
    if (t < 0 || t > maxDist) {
      return null;
    }
    resolvedBaseY = baseY ?? sampleTerrainHeight(cx, cz);
  }

  const hitY = oy + dy * t;
  const localY = hitY - resolvedBaseY;
  if (localY < -0.25 || localY > height + 0.18) {
    return null;
  }

  cylinderHitScratch.dist = t;
  cylinderHitScratch.hitY = hitY;
  cylinderHitScratch.localY = localY;
  return cylinderHitScratch;
}

const VEHICLE_AMMO_PROMPT_LABELS: Readonly<Record<WeaponId, string>> = {
  "assault-rifle": `HOLD TO GRAB ${WEAPON_SPECS["assault-rifle"].shortName} AMMO (+${String(WEAPON_SPECS["assault-rifle"].magSize)})`,
  "holo-shotgun": `HOLD TO GRAB ${WEAPON_SPECS["holo-shotgun"].shortName} AMMO (+${String(WEAPON_SPECS["holo-shotgun"].magSize)})`,
  "keris-smg": `HOLD TO GRAB ${WEAPON_SPECS["keris-smg"].shortName} AMMO (+${String(WEAPON_SPECS["keris-smg"].magSize)})`,
  "mk110-sniper": `HOLD TO GRAB ${WEAPON_SPECS["mk110-sniper"].shortName} AMMO (+${String(WEAPON_SPECS["mk110-sniper"].magSize)})`,
  "casull-revolver": `HOLD TO GRAB ${WEAPON_SPECS["casull-revolver"].shortName} AMMO (+${String(WEAPON_SPECS["casull-revolver"].magSize)})`,
  flamethrower: `HOLD TO GRAB ${WEAPON_SPECS.flamethrower.shortName} AMMO (+${String(WEAPON_SPECS.flamethrower.magSize)})`,
  "thumper-gl": `HOLD TO GRAB ${WEAPON_SPECS["thumper-gl"].shortName} AMMO (+${String(WEAPON_SPECS["thumper-gl"].magSize)})`,
};

const FORTIFICATION_KIND_LABELS: Readonly<Record<FortificationKind, string>> = {
  "barbed-wire": "Barbed Wire",
  "shock-coil": "Shock Coil",
  "auto-turret": "Auto-Turret",
  "floodlight-generator": "Floodlight Generator",
  "saw-trap": "Saw Trap",
  mortar: "Heavy Mortar",
};

interface PierceHitCandidate {
  enemy: EnemySimState | null;
  dist: number;
  hitY: number;
  localY: number;
}

const PIERCE_HIT_SCRATCH: readonly PierceHitCandidate[] = Array.from({ length: 16 }, () => ({
  enemy: null,
  dist: 0,
  hitY: 0,
  localY: 0,
}));

type MutableCompassPoiMarker = {
  -readonly [K in keyof CompassPoiMarker]: CompassPoiMarker[K];
};

type MutableSquadDebriefEntry = {
  -readonly [K in keyof SquadDebriefEntry]: SquadDebriefEntry[K];
};

type MutableHudSnapshot = {
  -readonly [K in keyof ToxicHudSnapshot]: ToxicHudSnapshot[K];
};

export class SludgeSquadSimulation {
  world!: WorldLayout;
  worldRevision = 0;
  mode: GameMode = "hub";
  stage: MissionStage = "nests";
  classId: CommandoClassId;
  operationId: OperationId = "sludge-valley";
  hubModal: HubModalKind = "none";
  barracksFocusSection: "operation" | "class" | "deploy" | "jukebox" = "operation";

  player!: PlayerSimState;
  vehicle!: VehicleSimState;
  squadmates: SquadmateSimState[] = [];
  activePing: PingSimState | null = null;
  sludgeSeed!: SludgeSeedState;
  phaseBanner: PhaseBannerState | null = null;
  enemies: EnemySimState[] = [];
  nests: NestSimState[] = [];
  barrels: BarrelSimState[] = [];
  crates: SupplyCrateSimState[] = [];
  projectiles: ProjectileSimState[] = [];
  drone!: DroneSimState;
  barricade!: BarricadeSimState;
  tracers: TracerVfxState[] = [];
  explosions: ExplosionVfxState[] = [];
  bloodBursts: BloodBurstVfxState[] = [];
  bloodDecals: BloodDecalVfxState[] = [];
  rangeTargets: RangeTargetState[] = [];
  fortifications: FortificationSlotState[] = [];
  acidPuddles: AcidPuddleVfxState[] = [];
  sludgeEruptions: SludgeEruptionVfxState[] = [];
  groundFirePatches: GroundFirePatch[] = [];
  bulletImpacts: BulletImpactVfx[] = [];
  killFeed: KillFeedEntry[] = [];
  droneRepairBeam: DroneRepairBeamState = {
    active: false,
    fromX: 0,
    fromY: 0,
    fromZ: 0,
    toX: 0,
    toY: 0,
    toZ: 0,
  };
  medicHealDome: MedicHealDomeState = {
    active: false,
    x: 0,
    z: 0,
    radius: MEDIC_HEAL_DOME_RADIUS,
    remainingSec: 0,
    maxDurationSec: MEDIC_HEAL_DOME_DURATION_SEC,
  };
  bossChargeLane: BossChargeLane = {
    active: false,
    originX: 0,
    originZ: 0,
    dirX: 0,
    dirZ: 1,
    length: BOSS_CHARGE_LANE_LENGTH,
    width: BOSS_CHARGE_LANE_WIDTH,
    progress: 0,
  };

  spareParts = 0;
  rangeHits = 0;
  rangeHeadshots = 0;
  rangeStreak = 0;

  blastGateOpen = false;
  blastGateHp = BLAST_GATE_HP;
  blastGatePullSec = 0;
  extractionRemainingSec = OPERATION_SPECS["sludge-valley"].extractionDurationSec;
  extractionInside = false;
  extractionReadyToBoard = false;
  private extractionBoardElapsedSec = 0;
  private extractionLandedSec = 0;
  /** Set once per step: how much of the landing chopper is solid, 0 to 1. */
  private chopperSolidity = 0;
  private readonly bossGapDir = { x: 0, z: 1 };
  private playerDotRemainder = 0;
  stats!: RunStats;
  radio: RadioBannerState | null = null;
  godMode = false;
  visualTimeSec = 0;
  cameraShake = 0;

  // Wave 2+3 Frozen Public State
  churchWave: 0 | 1 | 2 | 3 = 0;
  churchWaveRemainingSec = 0;
  sludgeEyePhase: SludgeEyePhase = "dormant";
  sludgeEyeTimerSec = 0;
  cataclysmStormActive = false;
  selectedVehicle: VehicleKind | "auto" = "auto";
  vehicleCameraMode: VehicleCameraMode = "chase";
  fuelCans: FuelCanSimState[] = [];
  baitLure: BaitLureState = {
    active: false,
    x: 0,
    y: 0,
    z: 0,
    ttlSec: 0,
    maxTtlSec: BAIT_LURE_DURATION_SEC,
  };
  repairSkillCheck: RepairSkillCheckState = {
    active: false,
    cursor: 0,
    zoneStart: 0.42,
    zoneEnd: 0.62,
    speed: 1.15,
    hits: 0,
    failedFlashSec: 0,
    successFlashSec: 0,
  };
  barracksTab: BarracksTabId = "play";
  jukeboxTrack: "hub" | "explore" | "horde" | "boss" = "hub";
  personalization: PersonalizationSelection = { ...DEFAULT_PERSONALIZATION };
  lastEarnedXp = 0;
  lastEarnedSludgite = 0;
  sludgite = 0;
  classXp: Record<CommandoClassId, number> = {
    strike: 0,
    operator: 0,
    medic: 0,
    defender: 0,
  };
  selectedMorphs: Record<CommandoClassId, SkillMorphId> = {
    strike: "base",
    operator: "base",
    medic: "base",
    defender: "base",
  };
  weaponTiers: Partial<Record<WeaponId, WeaponRarityTier>> = {};
  private currentLoadout: LoadoutSelection = { ...DEFAULT_LOADOUT };
  private readonly equippedSlotsScratch: WeaponId[] = [
    DEFAULT_LOADOUT.primary,
    DEFAULT_LOADOUT.secondary,
    DEFAULT_LOADOUT.heavy,
  ];
  private runEarnedXp = 0;
  private runEarnedSludgite = 0;
  private playerRevives = 0;
  private readonly botKills: [number, number, number] = [0, 0, 0];
  private readonly botRevives: [number, number, number] = [0, 0, 0];
  private sentinelOrbActive = false;
  private droneEmpPulseTimerSec = 0;
  private vehicleClingerHullHitCooldownSec = 0;
  private vehicleMudSplashCooldownSec = 0;
  private vehicleWasInMud = false;
  private skunkHissCooldownSec = 0;
  private churchReinforceTimerSec = 5.5;
  private cachedChurchWaveNum = -1;
  private cachedChurchWaveSec = -1;
  private cachedChurchWaveTitle = "";
  private cachedChurchWaveDetail = "";
  private readonly hudRepairSkillCheckScratch = {
    active: false,
    cursor: 0,
    zoneStart: 0.42,
    zoneEnd: 0.62,
    failedFlashSec: 0,
    successFlashSec: 0,
  };
  private readonly hudCompassPoisPool: readonly MutableCompassPoiMarker[] = [
    { kind: "vehicle", bearingDeg: 0, distanceM: 0 },
    { kind: "crate", bearingDeg: 0, distanceM: 0 },
    { kind: "fuel", bearingDeg: 0, distanceM: 0 },
    { kind: "purple-drop", bearingDeg: 0, distanceM: 0 },
  ];
  private readonly hudCompassPoisOut: CompassPoiMarker[] = [];
  private readonly hudSquadDebriefScratch: readonly [
    MutableSquadDebriefEntry,
    MutableSquadDebriefEntry,
    MutableSquadDebriefEntry,
    MutableSquadDebriefEntry,
  ] = [
    { name: "", classId: "strike", isPlayer: true, kills: 0, revives: 0 },
    { name: "", classId: "operator", isPlayer: false, kills: 0, revives: 0 },
    { name: "", classId: "medic", isPlayer: false, kills: 0, revives: 0 },
    { name: "", classId: "defender", isPlayer: false, kills: 0, revives: 0 },
  ];

  private readonly baseSeed: number;
  private rngState: number;
  private nextEntityId = 1;
  private winchTickAccumSec = 0;
  private bossWaveTimerSec = 5.5;
  private extractionWaveTimerSec = 3.5;
  private bossAcidTimerSec = 4.2;
  private bossSpecialCooldownSec = BOSS_FIRST_SPECIAL_DELAY_SEC;
  private bossLastRangedWasArtillery = true;
  private goonKills = 0;
  private lastFootstepCycle = 0;
  /** Counts down from the shot to the pump/bolt; below 0 it is how long the action has been moving. */
  private weaponCycleTimerSec = 0;
  /** Source of the damage being applied right now; chained explosions inherit it. */
  private hitSource: HitSource = "player";
  private vehicleGunFiring = false;
  /** Time by which this step overshot the end of the shot cooldown; carried into the next shot. */
  private fireCarrySec = 0;
  private turretCarrySec = 0;
  /** A reload asked for with fire held is not interrupted until fire is released and pressed again. */
  private reloadIgnoresHeldFire = false;
  /** Set when the winch lets go by itself; the button must be released before it grabs again. */
  private winchAwaitingRelease = false;
  private vehicleContactSec = 0;
  private clingerShakeSec = 0;
  private vehicleContactNx = 0;
  private vehicleContactNz = 0;
  /** Walking routes to the player, and per squadmate to whatever else it was sent to. */
  private readonly playerNav: NavField = createNavField();
  private readonly mateNav: readonly [NavField, NavField, NavField] = [
    createNavField(),
    createNavField(),
    createNavField(),
  ];
  private readonly navDirScratch = { x: 0, z: 0 };
  private readonly mateSteerBias: [SteerBias, SteerBias, SteerBias] = [0, 0, 0];
  private readonly mateSteerSec: [number, number, number] = [0, 0, 0];
  private readonly mateStalledSec: [number, number, number] = [0, 0, 0];
  private weaponCycleWeapon: "holo-shotgun" | "mk110-sniper" | null = null;
  private blitzWaveTimerSec = 0;
  private blitzSpawnPulseSec = 2.0;
  private zombieVocalTimerSec = 2.6;
  private reloadStageFlags = 0;
  private flamethrowerFirePatchCooldownSec = 0;
  private barricadeArcCooldownSec = 0;
  private medicDomeCastTick = false;
  private bossChargeOriginX = 0;
  private bossChargeOriginZ = 0;
  private dryFireCooldownSec = 0;
  private readonly nukerTellEmittedIds = new Set<number>();
  private readonly grenadeBouncedIds = new Set<number>();
  private readonly terrainNormalScratch = { x: 0, y: 1, z: 0 };
  private readonly lootedCrateIds = new Set<string>();
  private readonly vehicleRamCooldownByEnemyId = new Map<number, number>();
  private readonly winchPullScratch = { dx: 0, dz: 0 };
  private readonly scoreRankScratch: { score: number; rank: MissionRank } = {
    score: 0,
    rank: "C",
  };
  private cachedExtractionCeilSec = -1;
  private cachedExtractionDetail = "";
  private cachedNestTitleDestroyed = -1;
  private cachedNestTitleTotal = -1;
  private cachedNestTitle = "";
  private cachedNestTargetLabel = "";
  private cachedNestTargetDetail = "";
  private cachedBlitzCeilSec = -1;
  private cachedBlitzDetail = "";
  private cachedFortPromptId = "";
  private cachedFortPromptCost = -1;
  private cachedFortPromptLabel = "";
  private cachedFortRepairPromptId = "";
  private cachedFortRepairPromptLabel = "";
  private cachedRevivePromptIdx = -1;
  private cachedRevivePromptName = "";
  private cachedRevivePromptLabel = "";
  private readonly hudSquadmatesScratch: readonly [
    MutableSquadmateHudEntry,
    MutableSquadmateHudEntry,
    MutableSquadmateHudEntry,
  ] = [createSquadmateHudScratch(0), createSquadmateHudScratch(1), createSquadmateHudScratch(2)];
  private readonly hudActivePingScratch: {
    kind: PingTargetKind;
    label: string;
    distanceM: number;
    bearingDeg: number;
  } = {
    kind: "move",
    label: "",
    distanceM: 0,
    bearingDeg: 0,
  };
  private readonly hudHitIndicatorScratch: {
    bearingDeg: number;
    intensity: number;
  } = {
    bearingDeg: 0,
    intensity: 0,
  };
  private readonly hudPhaseBannerScratch: {
    title: string;
    subtitle: string;
    remainingSec: number;
  } = {
    title: "",
    subtitle: "",
    remainingSec: 0,
  };
  private pendingEvents: SimEvent[] = [];
  private readonly collisionScratch: CircleCollisionResult = { x: 0, z: 0, collided: false };
  private readonly obstacleScratch: CircleCollisionResult = { x: 0, z: 0, collided: false };
  private readonly suspensionScratch: VehicleSuspensionSample = {
    avgY: 0,
    terrainPitch: 0,
    terrainRoll: 0,
  };
  private readonly chaseCamScratch: VehicleChaseCameraPose = {
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
  };
  /** The arm is winding up; the throwable leaves the hand at `GRENADE_RELEASE_SEC`. */
  private throwPending = false;
  private readonly turretAimScratch = { x: 0, y: 0, z: 0 };
  private readonly gunPivotScratch = { x: 0, y: 0, z: 0 };
  private readonly muzzlePosScratch = { x: 0, y: 0, z: 0 };
  private turretBarrelParity = 1;
  private readonly objectiveScratch = {
    title: "",
    detail: "",
    distanceM: 0,
    bearingDeg: 0,
  };
  private readonly vehicleLocalScratch = { x: 0, z: 0 };
  private readonly staticBaseY = new Map<string, number>();
  private readonly aliveEnemyIndices: number[] = [];
  private enemySepDirty = new Uint8Array(64);
  private vehicleGroundedSettled = false;
  private lastSettledVehX = Number.NaN;
  private lastSettledVehZ = Number.NaN;
  private lastSettledVehYaw = Number.NaN;
  private readonly hudStatsScratch: RunStats = {
    kills: 0,
    crits: 0,
    roadkills: 0,
    meleeKills: 0,
    damageTaken: 0,
    elapsedSec: 0,
  };
  private readonly hudRadioScratch: { speaker: string; text: string; remainingSec: number } = {
    speaker: "",
    text: "",
    remainingSec: 0,
  };
  private readonly hudPromptScratch: { kind: ContextPromptKind; label: string } = {
    kind: "exit-vehicle",
    label: "",
  };
  private readonly grenadeHazardScratch: {
    distanceM: number;
    bearingDeg: number;
    fuseRatio: number;
  } = {
    distanceM: 0,
    bearingDeg: 0,
    fuseRatio: 0,
  };
  private readonly holdTargetScratch: {
    kind: ContextPromptKind | null;
    targetId: string | null;
    durationSec: number;
    crate: SupplyCrateSimState | null;
    fort: FortificationSlotState | null;
    fuelCan: FuelCanSimState | null;
    squadmateIndex: number;
  } = {
    kind: null,
    targetId: null,
    durationSec: 0,
    crate: null,
    fort: null,
    fuelCan: null,
    squadmateIndex: -1,
  };
  private interactHoldElapsedSec = 0;
  private interactHoldKind: ContextPromptKind | null = null;
  private interactHoldTargetId: string | null = null;
  private interactHoldRequiredSec = 0;
  private interactHoldConsumed = false;
  private interactWasHeld = false;
  private debugHoldProgressOverride: number | null = null;
  private hudSnapshotScratch: MutableHudSnapshot | null = null;

  constructor(
    initialClass: CommandoClassId = "strike",
    seed = 0x544f5849,
    initialOperation: OperationId = "sludge-valley",
  ) {
    this.classId = initialClass;
    this.operationId = initialOperation;
    this.baseSeed = seed >>> 0 || 1;
    this.rngState = this.baseSeed;
    this.applyWorldForOperation(initialOperation);
    this.enterHub(initialClass);
  }

  private applyWorldForOperation(opId: OperationId): void {
    const op = OPERATION_SPECS[opId];
    setActiveBiome(op.biomeId);
    this.world = createWorldLayoutForOperation(opId);
    this.staticBaseY.clear();
    for (const b of this.world.barrelSpawns) {
      this.staticBaseY.set(b.id, sampleTerrainHeight(b.x, b.z));
    }
    for (const n of this.world.nestSpawns) {
      this.staticBaseY.set(n.id, sampleTerrainHeight(n.x, n.z));
    }
    for (const t of this.world.hubRangeTargets) {
      this.staticBaseY.set(t.id, sampleTerrainHeight(t.x, t.z));
    }
    for (const f of this.world.fortificationSlots) {
      this.staticBaseY.set(f.id, sampleTerrainHeight(f.x, f.z));
    }
    for (const fc of this.world.fuelCanSpawns) {
      this.staticBaseY.set(fc.id, sampleTerrainHeight(fc.x, fc.z));
    }
  }

  private getStaticBaseY(id: string, x: number, z: number): number {
    const cached = this.staticBaseY.get(id);
    if (cached !== undefined) {
      return cached;
    }
    return sampleTerrainHeight(x, z);
  }

  setClass(classId: CommandoClassId): void {
    this.classId = classId;
    if (this.mode === "hub") {
      this.switchClassInHub(classId);
    }
  }

  selectOperation(opId: OperationId): void {
    this.operationId = opId;
  }

  setHubModal(modal: HubModalKind): void {
    this.hubModal = modal;
    if (modal !== "none") {
      this.resetInteractHold(true);
    }
    if (modal === "barracks") {
      this.barracksFocusSection = "operation";
    }
  }

  switchClassInHub(classId: CommandoClassId): void {
    this.classId = classId;
    this.applyClassAttributes();
    this.player.skillCooldownSec = 0;
    this.player.skillActiveSec = 0;
    this.player.skillCastTimerSec = 0;
    this.player.skillCastDurationSec = 0;
    this.player.meleeHitstopSec = 0;
    this.player.meleeStamina = MELEE_MAX_STAMINA;
    this.player.maxMeleeStamina = MELEE_MAX_STAMINA;
    this.player.meleeStaminaRegenDelaySec = 0;
    this.player.weaponSwapTimerSec = 0;
    this.player.weaponSwapDurationSec = 0;
    this.player.weaponSwapFrom = this.player.activeWeapon;
    this.player.grenadeThrowTimerSec = 0;
    this.drone.active = false;
    this.drone.remainingSec = 0;
    this.droneRepairBeam.active = false;
    this.medicHealDome.active = false;
    this.medicHealDome.remainingSec = 0;
    this.barricade.active = false;
    this.barricade.remainingSec = 0;
  }

  enterHub(classId?: CommandoClassId): void {
    if (classId) {
      this.classId = classId;
    }
    this.applyWorldForOperation("sludge-valley");
    this.resetWorldState("hub");
    this.hubModal = "none";

    // Spawn player at Outpost Hub spawn pad facing North
    this.player.x = this.world.hubSpawn.x;
    this.player.z = this.world.hubSpawn.z;
    this.player.y = sampleTerrainHeight(this.player.x, this.player.z);
    this.player.vy = 0;
    this.player.yaw = this.world.hubSpawn.yaw;
    this.player.pitch = 0;

    // Park Maverick 4x4 in the Outpost Inspection Bay
    this.vehicle.x = this.world.hubStations.maverick.x;
    this.vehicle.z = this.world.hubStations.maverick.z;
    this.vehicle.yaw = this.world.hubStations.maverick.yaw;
    this.vehicle.turretYaw = this.vehicle.yaw;
    this.vehicle.turretAimYaw = this.vehicle.yaw;
    this.applyVehicleTerrainAlignment(this.vehicle);

    // Clear enemies and reset Firing Range targets & counters
    this.enemies = [];
    this.rangeHits = 0;
    this.rangeHeadshots = 0;
    this.rangeStreak = 0;
    this.rangeTargets = this.world.hubRangeTargets.map((target) => ({
      id: target.id,
      x: target.x,
      z: target.z,
      yaw: target.yaw,
      knockedDown: false,
      popUpTimerSec: 0,
      hitFlashSec: 0,
      tiltRad: 0,
      lastHitHeadshot: false,
    }));

    this.setRadio(
      "LEON DORSEY",
      "Welcome to Outpost Camp! Test your loadout on the Firing Range or hit the Barracks Mission Table.",
      6.0,
    );
  }

  returnToTitle(): void {
    this.enterHub();
  }

  resetToTitle(): void {
    this.enterHub();
  }

  startMission(classId?: CommandoClassId, operationId?: OperationId): void {
    if (classId) {
      this.classId = classId;
    }
    if (operationId) {
      this.operationId = operationId;
    }
    const op = OPERATION_SPECS[this.operationId];
    this.applyWorldForOperation(this.operationId);
    this.resetWorldState("playing");
    this.hubModal = "none";
    this.spareParts = op.startingSpareParts;
    this.extractionRemainingSec = op.extractionDurationSec;

    if (op.skipToBossBlitz) {
      // OP 03: NEON MOTEL CATACLYSM (SLOB BLITZ) — Deploy in Motel courtyard, Blast Gate breached, Nests cleared
      for (const nest of this.nests) {
        nest.destroyed = true;
        nest.hp = 0;
      }
      this.blastGateOpen = true;
      this.blastGateHp = 0;
      this.stage = "boss";
      this.blitzWaveTimerSec = SLOB_BLITZ_WAVE_SEC;
      this.blitzSpawnPulseSec = 2.5;
      this.sludgeEyePhase = "watching";
      this.sludgeEyeTimerSec = SLOB_BLITZ_WAVE_SEC;
      this.cataclysmStormActive = false;

      this.setPlayerPose(0, 36, 0, 0);
      this.setVehiclePose(6.2, 36, -0.18, 0);
      this.spawnSquadmates();
      this.spawnHordeAround(0, 50, Math.round(7 * op.swarmMult), true, REGULAR_EMERGE_DURATION_SEC);
      this.setRadio(
        "LEON DORSEY",
        "NEON MOTEL BLITZ! 4 Spare Parts loaded — fortify the retrieval lot before the Slob hits in 15s!",
        6.5,
      );
      return;
    }

    this.spawnSquadmates();
    this.spawnHordeAround(
      -6,
      -34,
      Math.max(1, Math.round(4 * op.swarmMult)),
      false,
      REGULAR_EMERGE_DURATION_SEC,
    );
    this.spawnHordeAround(
      12,
      -26,
      Math.max(1, Math.round(3 * op.swarmMult)),
      true,
      REGULAR_EMERGE_DURATION_SEC,
    );
    this.setRadio(
      "LEON DORSEY",
      op.missionTemplate === "church-siege"
        ? "OP 02 CHURCH OF THE DAMNED! Clear the highway blockades and hold St. Godard's Church for Gallagher!"
        : `Welcome to the Toxic Valley! Hop in the ${VEHICLE_RADIO_NAMES[this.vehicle.kind]} and purge all 3 Sludge Nests.`,
      6.5,
    );
  }

  step(dtSec: number, input: SimInputFrame): readonly SimEvent[] {
    const dt = Number.isFinite(dtSec) ? clamp(dtSec, 0, 0.1) : 0;
    this.pendingEvents.length = 0;

    if (dt <= 0) {
      return this.pendingEvents;
    }

    this.visualTimeSec += dt;

    if (this.mode === "victory" || this.mode === "defeat") {
      this.tickAmbientTitleOrEnd(dt);
      return this.pendingEvents;
    }

    if (this.mode === "hub") {
      this.tickTimersAndVfx(dt);
      this.stepRangeTargets(dt);
      this.stepHubBarrels(dt);
      if (this.hubModal === "none") {
        this.stepOnFootControl(dt, input);
      } else {
        this.player.adsBlend = Math.max(0, this.player.adsBlend - dt * 10);
        this.player.sprinting = false;
        this.stepUnmannedVehicle(dt);
      }
      this.hitSource = "defense";
      this.stepDrone(dt);
      this.hitSource = "player";
      this.stepBarricade(dt);
      this.stepMedicHealDome(dt);
      this.stepBaitLure(dt);
      this.stepProjectiles(dt);
      return this.pendingEvents;
    }

    this.stats.elapsedSec += dt;

    this.tickTimersAndVfx(dt);

    if (this.player.inVehicle || this.player.downed) {
      this.cancelPendingThrow();
    }
    if (this.player.inVehicle) {
      this.stepVehicleControl(dt, input);
    } else {
      this.stepOnFootControl(dt, input);
    }

    this.hitSource = "defense";
    this.stepDrone(dt);
    this.stepFortifications(dt);
    this.hitSource = "player";
    this.stepBarricade(dt);
    this.stepMedicHealDome(dt);
    this.stepAcidPuddles(dt);
    this.stepGroundFirePatches(dt);
    this.stepBaitLure(dt);
    this.stepProjectiles(dt);
    this.stepCrates(dt);
    this.stepSludgeEye(dt);
    this.stepNestsAndSpawners(dt);
    updateNavField(this.playerNav, this.world, this.blastGateOpen, this.player.x, this.player.z);
    this.stepEnemies(dt);
    this.stepSquadmates(dt);
    const boss = this.findLivingBoss();
    if (boss) {
      this.stepBossBody(boss, dt);
    }
    this.hitSource = "player";
    this.pruneExcessCorpses();

    if (this.player.hp <= 0 && !this.godMode) {
      if (!this.player.downed) {
        this.enterPlayerDowned();
      }
      if ((this.mode as GameMode) === "defeat") {
        return this.pendingEvents;
      }
    }

    if (this.player.downed) {
      let anyMateRevivingPlayer = false;
      let allMatesDowned = this.squadmates.length > 0;
      let nearestAliveMate: SquadmateSimState | null = null;
      let nearestAliveDistSq = Infinity;
      for (let i = 0; i < this.squadmates.length; i += 1) {
        const mate = this.squadmates[i];
        if (!mate) continue;
        if (mate.revivingTarget === "player") {
          anyMateRevivingPlayer = true;
        }
        if (!mate.downed) {
          allMatesDowned = false;
          const dx = mate.x - this.player.x;
          const dz = mate.z - this.player.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < nearestAliveDistSq) {
            nearestAliveDistSq = dSq;
            nearestAliveMate = mate;
          }
        }
      }

      if (this.player.cocooned) {
        if (allMatesDowned && !this.player.hasSludgeSeed && !this.godMode) {
          this.finishMission(false);
          return this.pendingEvents;
        }
        if (this.player.hasSludgeSeed) {
          this.triggerSludgeSeedSelfRevive();
        } else {
          const nextCocoonSec = Math.max(0, (this.player.cocoonSec ?? 0) - dt);
          this.player.cocoonSec = nextCocoonSec;
          if (nextCocoonSec <= 0) {
            if (nearestAliveMate) {
              const mateNav = this.mateNav[nearestAliveMate.index];
              updateNavField(
                mateNav,
                this.world,
                this.blastGateOpen,
                nearestAliveMate.x,
                nearestAliveMate.z,
              );
              const respawnPose = this.findClearSpotNear(
                nearestAliveMate.x,
                nearestAliveMate.z,
                mateNav,
              );
              this.player.x = respawnPose.x;
              this.player.z = respawnPose.z;
              this.player.y = sampleTerrainHeight(this.player.x, this.player.z);
            }
            this.revivePlayer(false, nearestAliveMate?.mercName ?? "SQUAD");
          }
        }
      } else {
        if (!anyMateRevivingPlayer) {
          this.player.bleedoutSec = Math.max(0, this.player.bleedoutSec - dt);
          this.player.reviveProgress = Math.max(0, this.player.reviveProgress - dt * 0.5);
        }
        if (this.player.hasSludgeSeed && this.player.bleedoutSec <= 0.1) {
          this.triggerSludgeSeedSelfRevive();
        } else if (this.player.bleedoutSec <= 0 && !this.godMode) {
          if (!allMatesDowned && this.player.hearts > 0) {
            this.player.cocooned = true;
            this.player.cocoonSec = PLAYER_COCOON_RESPAWN_SEC;
            this.player.reviveProgress = 0;
            this.setPhaseBanner(
              "SLUDGE COCOON",
              `Squad cutting you free — respawn in ${String(Math.ceil(PLAYER_COCOON_RESPAWN_SEC))}s`,
            );
            this.setRadio(
              "LEON DORSEY",
              "Encased in a Sludge Cocoon! Hold tight — your squad is cutting you free!",
              4.5,
              true,
            );
          } else {
            this.finishMission(false);
            return this.pendingEvents;
          }
        } else if (allMatesDowned && !this.player.hasSludgeSeed && !this.godMode) {
          this.finishMission(false);
          return this.pendingEvents;
        }
      }
    }

    this.stepMissionObjectives(dt);

    return this.pendingEvents;
  }

  private computeScoreAndRankInto(out: { score: number; rank: MissionRank }): {
    readonly score: number;
    readonly rank: MissionRank;
  } {
    const nestsDestroyed = this.countDestroyedNests();
    const bossBonus = this.stage === "extraction" || this.mode === "victory" ? 800 : 0;
    const victoryBonus = this.mode === "victory" ? 1500 : 0;
    const sludgeSeedBonus =
      this.mode === "victory" && this.player.hasSludgeSeed ? SLUDGE_SEED_BONUS_SCORE : 0;
    // Paid at the end of the run, so the live score never counts down
    const timeBonus =
      this.mode === "playing" ? 0 : Math.max(0, Math.round((300 - this.stats.elapsedSec) * 4));
    const rawScore =
      this.stats.kills * 40 +
      this.goonKills * 180 +
      this.stats.crits * 25 +
      this.stats.roadkills * 50 +
      this.stats.meleeKills * 30 +
      nestsDestroyed * 300 +
      bossBonus +
      victoryBonus +
      sludgeSeedBonus +
      timeBonus -
      Math.round(this.stats.damageTaken * 2);

    const scoreMult = OPERATION_SPECS[this.operationId].scoreMult;
    const score = Math.max(0, Math.round(rawScore * scoreMult));
    let rank: MissionRank = "C";
    if (this.mode === "victory" && score >= 4200) {
      rank = "S";
    } else if (score >= 3000) {
      rank = "A";
    } else if (score >= 1800) {
      rank = "B";
    }
    out.score = score;
    out.rank = rank;
    return out;
  }

  computeScoreAndRank(): { readonly score: number; readonly rank: MissionRank } {
    const res = this.computeScoreAndRankInto(this.scoreRankScratch);
    return { score: res.score, rank: res.rank };
  }

  getHudSnapshot(
    isPaused: boolean,
    inputMode: InputDisplayMode,
    progress: PersistentProgress,
    focusIndex: number,
    barracksFocusSection?: "operation" | "class" | "deploy" | "jukebox",
  ): ToxicHudSnapshot {
    const classSpec = CLASS_SPECS[this.classId];
    const opSpec = OPERATION_SPECS[this.operationId];
    const weaponSpec = WEAPON_SPECS[this.player.activeWeapon];
    const ammo = this.player.ammo[this.player.activeWeapon];
    const nestsDestroyed = this.countDestroyedNests();
    const boss = this.findActiveBoss();
    const objective = this.computeObjectiveInfo(nestsDestroyed);
    const { score, rank } = this.computeScoreAndRankInto(this.scoreRankScratch);

    const winchCandidate = this.player.inVehicle
      ? findBestWinchAnchor(
          this.world,
          this.blastGateOpen,
          this.vehicle.x,
          this.vehicle.z,
          this.vehicle.yaw,
        )
      : null;

    const reloadingRatio =
      this.player.reloadingSec > 0 && this.player.reloadDurationSec > 0
        ? clamp(1 - this.player.reloadingSec / this.player.reloadDurationSec, 0, 1)
        : 0;

    let bossTelegraph: BossTelegraphKind = "none";
    if (boss) {
      if (boss.bossAttackKind === "slam-windup") {
        bossTelegraph = "slam";
      } else if (boss.bossAttackKind === "charge-windup" || boss.bossAttackKind === "charge-rush") {
        bossTelegraph = "charge";
      } else if (boss.bossAttackKind === "artillery-windup") {
        bossTelegraph = "artillery";
      }
    }

    const statsOut = this.hudStatsScratch;
    statsOut.kills = this.stats.kills;
    statsOut.crits = this.stats.crits;
    statsOut.roadkills = this.stats.roadkills;
    statsOut.meleeKills = this.stats.meleeKills;
    statsOut.damageTaken = this.stats.damageTaken;
    statsOut.elapsedSec = this.stats.elapsedSec;

    let radioOut: RadioBannerState | null = null;
    if (this.radio) {
      this.hudRadioScratch.speaker = this.radio.speaker;
      this.hudRadioScratch.text = this.radio.text;
      this.hudRadioScratch.remainingSec = this.radio.remainingSec;
      radioOut = this.hudRadioScratch;
    }

    const promptOut = this.computeContextPrompt(winchCandidate);
    const activeHoldDurationSec = this.getPromptHoldDurationSec(promptOut);
    let interactHoldProgress = 0;
    let interactHoldKind: ContextPromptKind | null = null;
    if (
      this.debugHoldProgressOverride !== null &&
      promptOut !== null &&
      activeHoldDurationSec > 0
    ) {
      interactHoldProgress = this.debugHoldProgressOverride;
      interactHoldKind = this.debugHoldProgressOverride > 0 ? promptOut.kind : null;
    } else if (this.interactHoldKind !== null && this.interactHoldRequiredSec > 0) {
      interactHoldProgress = clamp(
        this.interactHoldElapsedSec / this.interactHoldRequiredSec,
        0,
        1,
      );
      interactHoldKind = this.interactHoldKind;
    }
    const grenadeHazardOut = this.computeGrenadeHazard();
    const activeHordeCount = this.countAliveEnemies();
    const resolvedBarracksSection = barracksFocusSection ?? this.barracksFocusSection;
    const hitMarkerKind: HitMarkerKind =
      this.player.hitMarkerKind ?? (this.player.hitMarkerCrit ? "crit" : "hit");
    const isHealingVignette = this.isPlayerInMedicHealDome();
    const sludgeCoating = clamp(this.player.sludgeContamination / 100, 0, 1);
    const lookYaw = this.player.inVehicle ? this.vehicle.turretYaw : this.player.yaw;

    let squadmatesOut: readonly SquadmateHudEntry[] = EMPTY_SQUADMATES_HUD;
    if (this.squadmates.length === 3) {
      for (let i = 0; i < 3; i += 1) {
        const mate = this.squadmates[i];
        const entry = this.hudSquadmatesScratch[i];
        if (!mate || !entry) continue;
        const mdx = mate.x - this.player.x;
        const mdz = mate.z - this.player.z;
        entry.classId = mate.classId;
        entry.mercName = mate.mercName;
        entry.hp = Math.max(0, Math.ceil(mate.hp));
        entry.maxHp = mate.maxHp;
        entry.downed = mate.downed;
        entry.bleedoutSec = Math.max(0, mate.bleedoutSec);
        entry.cocooned = mate.cocooned === true;
        entry.cocoonRespawnSec = Math.max(0, mate.cocoonRespawnSec ?? 0);
        entry.reviveProgress = clamp(mate.reviveProgress, 0, 1);
        entry.spareParts = mate.spareParts;
        entry.medkits = mate.medkits;
        entry.skillReady = mate.skillReady;
        entry.distanceM = Math.round(Math.hypot(mdx, mdz));
        entry.bearingDeg = Math.round(
          (wrapAngleRad(Math.atan2(mdx, mdz) - lookYaw) * 180) / Math.PI,
        );
      }
      squadmatesOut = this.hudSquadmatesScratch;
    }

    let activePingOut: ToxicHudSnapshot["activePing"] = null;
    if (this.activePing) {
      const pdx = this.activePing.x - this.player.x;
      const pdz = this.activePing.z - this.player.z;
      this.hudActivePingScratch.kind = this.activePing.kind;
      this.hudActivePingScratch.label = this.activePing.label;
      this.hudActivePingScratch.distanceM = Math.round(Math.hypot(pdx, pdz));
      this.hudActivePingScratch.bearingDeg = Math.round(
        (wrapAngleRad(Math.atan2(pdx, pdz) - lookYaw) * 180) / Math.PI,
      );
      activePingOut = this.hudActivePingScratch;
    }

    let hitIndicatorOut: ToxicHudSnapshot["hitIndicator"] = null;
    if (this.player.hitIndicator.ttlSec > 0 && this.player.hitIndicator.intensity > 0) {
      this.hudHitIndicatorScratch.bearingDeg = this.player.hitIndicator.bearingDeg;
      this.hudHitIndicatorScratch.intensity = this.player.hitIndicator.intensity;
      hitIndicatorOut = this.hudHitIndicatorScratch;
    }

    let phaseBannerOut: PhaseBannerState | null = null;
    if (this.phaseBanner && this.phaseBanner.remainingSec > 0) {
      this.hudPhaseBannerScratch.title = this.phaseBanner.title;
      this.hudPhaseBannerScratch.subtitle = this.phaseBanner.subtitle;
      this.hudPhaseBannerScratch.remainingSec = this.phaseBanner.remainingSec;
      phaseBannerOut = this.hudPhaseBannerScratch;
    }

    const nearbyUnbuiltFort =
      this.mode === "playing" && !this.player.inVehicle && !this.player.downed
        ? this.findNearbyUnbuiltFortification(
            this.player.x,
            this.player.z,
            FORTIFICATION_BUILD_RADIUS,
          )
        : null;
    const nearbyUnbuiltFortKind = nearbyUnbuiltFort ? nearbyUnbuiltFort.kind : null;
    const nearbyUnbuiltFortCost = nearbyUnbuiltFort ? nearbyUnbuiltFort.cost : 0;

    let repairSkillCheckOut: ToxicHudSnapshot["repairSkillCheck"] = null;
    if (
      this.repairSkillCheck.active ||
      this.repairSkillCheck.failedFlashSec > 0 ||
      this.repairSkillCheck.successFlashSec > 0
    ) {
      this.hudRepairSkillCheckScratch.active = this.repairSkillCheck.active;
      this.hudRepairSkillCheckScratch.cursor = this.repairSkillCheck.cursor;
      this.hudRepairSkillCheckScratch.zoneStart = this.repairSkillCheck.zoneStart;
      this.hudRepairSkillCheckScratch.zoneEnd = this.repairSkillCheck.zoneEnd;
      this.hudRepairSkillCheckScratch.failedFlashSec = this.repairSkillCheck.failedFlashSec;
      this.hudRepairSkillCheckScratch.successFlashSec = this.repairSkillCheck.successFlashSec;
      repairSkillCheckOut = this.hudRepairSkillCheckScratch;
    }

    const compassPoisOut = this.populateCompassPois(lookYaw);
    const squadDebriefOut = this.populateSquadDebrief();
    const equippedSlotsOut = this.getEquippedWeaponSlots();

    let snap = this.hudSnapshotScratch;
    if (!snap) {
      snap = {
        mode: this.mode,
        isPaused,
        inputMode,
        classId: this.classId,
        stage: this.stage,
        objectiveTitle: objective.title,
        objectiveDetail: objective.detail,
        objectiveDistanceM: objective.distanceM,
        objectiveBearingDeg: objective.bearingDeg,
        nestsDestroyed,
        nestsTotal: this.nests.length,
        blastGateOpen: this.blastGateOpen,
        blastGatePullRatio: clamp(this.blastGatePullSec / WINCH_GATE_PULL_SEC, 0, 1),
        bossVisible: boss !== null,
        bossHp: boss ? Math.max(0, Math.ceil(boss.hp)) : 0,
        bossMaxHp: boss ? boss.maxHp : SLOB_BOSS_MAX_HP,
        extractionRemainingSec: Math.max(0, this.extractionRemainingSec),
        extractionTotalSec: opSpec.extractionDurationSec,
        extractionInside: this.extractionInside,
        extractionReadyToBoard: this.extractionReadyToBoard,
        hp: Math.max(0, Math.ceil(this.player.hp)),
        maxHp: this.player.maxHp,
        sludgeContamination: Math.round(this.player.sludgeContamination),
        inVehicle: this.player.inVehicle,
        activeWeapon: this.player.activeWeapon,
        mag: ammo.mag,
        magSize: weaponSpec.magSize,
        reserve: ammo.reserve,
        reloadingRatio,
        grenades: this.player.grenades,
        skillCooldownSec: Math.max(0, this.player.skillCooldownSec),
        skillDurationSec: classSpec.skillCooldownSec,
        skillActiveSec: Math.max(0, this.player.skillActiveSec),
        vehicleArmor: Math.max(0, Math.ceil(this.vehicle.armor)),
        vehicleMaxArmor: this.vehicle.maxArmor,
        vehicleFuel: Math.max(0, Math.round(this.vehicle.fuel)),
        vehicleMaxFuel: this.vehicle.maxFuel,
        vehicleSpeedKph: Math.round(Math.abs(this.vehicle.speed) * 3.6),
        vehicleInMud: this.vehicle.inMud,
        vehicleWinchActive: this.vehicle.winchActive,
        vehicleWinchAvailable: winchCandidate !== null,
        vehicleEmpCooldownSec: Math.max(0, this.vehicle.empCooldownSec),
        vehicleDisabledSec: Math.max(0, this.vehicle.disabledSec),
        adsBlend: this.player.adsBlend,
        hitMarkerSec: this.player.hitMarkerSec,
        hitMarkerCrit: this.player.hitMarkerCrit,
        hitMarkerKind,
        isHealingVignette,
        sludgeCoating,
        killFeed: this.killFeed,
        damageFlashSec: this.player.damageFlashSec,
        screenBloodIntensity: this.player.screenBloodIntensity,
        screenBloodSeed: this.player.screenBloodSeed,
        prompt: promptOut,
        interactHoldProgress,
        interactHoldKind,
        interactHoldDurationSec: activeHoldDurationSec,
        grenadeHazard: grenadeHazardOut,
        radio: radioOut,
        stats: statsOut,
        score,
        rank,
        progress,
        activeHordeCount,
        focusIndex,
        hubModal: this.hubModal,
        operationId: this.operationId,
        spareParts: this.spareParts,
        rangeHits: this.rangeHits,
        rangeHeadshots: this.rangeHeadshots,
        meleeStamina: this.player.meleeStamina,
        maxMeleeStamina: this.player.maxMeleeStamina,
        bossTelegraph,
        barracksFocusSection: resolvedBarracksSection,
        hearts: this.player.hearts,
        maxHearts: this.player.maxHearts,
        downed: this.player.downed,
        bleedoutSec: Math.max(0, this.player.bleedoutSec),
        cocooned: this.player.cocooned === true,
        cocoonSec: Math.max(0, this.player.cocoonSec ?? 0),
        reviveProgress: clamp(this.player.reviveProgress, 0, 1),
        medkits: this.player.medkits,
        maxMedkits: this.player.maxMedkits,
        hasSludgeSeed: this.player.hasSludgeSeed,
        meleeSwingActive: this.player.meleeSwingSec > 0,
        squadmates: squadmatesOut,
        activePing: activePingOut,
        screenPingMarker: null,
        screenReviveMarkers: EMPTY_SCREEN_MARKERS,
        hitIndicator: hitIndicatorOut,
        phaseBanner: phaseBannerOut,
        biomeId: this.world.biomeId,
        vehicleKind: this.vehicle.kind,
        vehicleCameraMode: this.vehicleCameraMode,
        vehicleClingerCount: this.vehicle.clingerCount,
        carryingFuelCan: this.player.carryingFuelCanId !== null,
        equippedSlots: equippedSlotsOut,
        equippedMelee: this.player.equippedMelee,
        equippedThrowable: this.player.equippedThrowable,
        weaponTiers: this.weaponTiers,
        sniperRangeM: Math.round(this.player.aimTargetDistanceM),
        crouching: this.player.crouching,
        snared: this.player.snaredByEnemyId !== null,
        nearbyUnbuiltFortKind,
        nearbyUnbuiltFortCost,
        repairSkillCheck: repairSkillCheckOut,
        churchWave: this.churchWave,
        sludgeEyePhase: this.sludgeEyePhase,
        sludgeEyeTimerSec: Math.max(0, this.sludgeEyeTimerSec),
        cataclysmStormActive: this.cataclysmStormActive,
        compassPois: compassPoisOut,
        barracksTab: this.barracksTab,
        selectedVehicle: this.selectedVehicle,
        jukeboxTrack: this.jukeboxTrack,
        personalization: this.personalization,
        sfxVolume: progress.sfxVolume ?? 1,
        musicVolume: progress.musicVolume ?? 1,
        voiceVolume: progress.voiceVolume ?? 1,
        subtitlesEnabled: progress.subtitlesEnabled ?? true,
        lastEarnedXp: this.lastEarnedXp,
        lastEarnedSludgite: this.lastEarnedSludgite,
        squadDebrief: squadDebriefOut,
      };
      this.hudSnapshotScratch = snap;
      return snap;
    }

    snap.mode = this.mode;
    snap.isPaused = isPaused;
    snap.inputMode = inputMode;
    snap.classId = this.classId;
    snap.stage = this.stage;
    snap.objectiveTitle = objective.title;
    snap.objectiveDetail = objective.detail;
    snap.objectiveDistanceM = objective.distanceM;
    snap.objectiveBearingDeg = objective.bearingDeg;
    snap.nestsDestroyed = nestsDestroyed;
    snap.nestsTotal = this.nests.length;
    snap.blastGateOpen = this.blastGateOpen;
    snap.blastGatePullRatio = clamp(this.blastGatePullSec / WINCH_GATE_PULL_SEC, 0, 1);
    snap.bossVisible = boss !== null;
    snap.bossHp = boss ? Math.max(0, Math.ceil(boss.hp)) : 0;
    snap.bossMaxHp = boss ? boss.maxHp : SLOB_BOSS_MAX_HP;
    snap.extractionRemainingSec = Math.max(0, this.extractionRemainingSec);
    snap.extractionTotalSec = opSpec.extractionDurationSec;
    snap.extractionInside = this.extractionInside;
    snap.extractionReadyToBoard = this.extractionReadyToBoard;
    snap.hp = Math.max(0, Math.ceil(this.player.hp));
    snap.maxHp = this.player.maxHp;
    snap.sludgeContamination = Math.round(this.player.sludgeContamination);
    snap.inVehicle = this.player.inVehicle;
    snap.activeWeapon = this.player.activeWeapon;
    snap.mag = ammo.mag;
    snap.magSize = weaponSpec.magSize;
    snap.reserve = ammo.reserve;
    snap.reloadingRatio = reloadingRatio;
    snap.grenades = this.player.grenades;
    snap.skillCooldownSec = Math.max(0, this.player.skillCooldownSec);
    snap.skillDurationSec = classSpec.skillCooldownSec;
    snap.skillActiveSec = Math.max(0, this.player.skillActiveSec);
    snap.vehicleArmor = Math.max(0, Math.ceil(this.vehicle.armor));
    snap.vehicleMaxArmor = this.vehicle.maxArmor;
    snap.vehicleFuel = Math.max(0, Math.round(this.vehicle.fuel));
    snap.vehicleMaxFuel = this.vehicle.maxFuel;
    snap.vehicleSpeedKph = Math.round(Math.abs(this.vehicle.speed) * 3.6);
    snap.vehicleInMud = this.vehicle.inMud;
    snap.vehicleWinchActive = this.vehicle.winchActive;
    snap.vehicleWinchAvailable = winchCandidate !== null;
    snap.vehicleEmpCooldownSec = Math.max(0, this.vehicle.empCooldownSec);
    snap.vehicleDisabledSec = Math.max(0, this.vehicle.disabledSec);
    snap.adsBlend = this.player.adsBlend;
    snap.hitMarkerSec = this.player.hitMarkerSec;
    snap.hitMarkerCrit = this.player.hitMarkerCrit;
    snap.hitMarkerKind = hitMarkerKind;
    snap.isHealingVignette = isHealingVignette;
    snap.sludgeCoating = sludgeCoating;
    snap.killFeed = this.killFeed;
    snap.damageFlashSec = this.player.damageFlashSec;
    snap.screenBloodIntensity = this.player.screenBloodIntensity;
    snap.screenBloodSeed = this.player.screenBloodSeed;
    snap.prompt = promptOut;
    snap.interactHoldProgress = interactHoldProgress;
    snap.interactHoldKind = interactHoldKind;
    snap.interactHoldDurationSec = activeHoldDurationSec;
    snap.grenadeHazard = grenadeHazardOut;
    snap.radio = radioOut;
    snap.stats = statsOut;
    snap.score = score;
    snap.rank = rank;
    snap.progress = progress;
    snap.activeHordeCount = activeHordeCount;
    snap.focusIndex = focusIndex;
    snap.hubModal = this.hubModal;
    snap.operationId = this.operationId;
    snap.spareParts = this.spareParts;
    snap.rangeHits = this.rangeHits;
    snap.rangeHeadshots = this.rangeHeadshots;
    snap.meleeStamina = this.player.meleeStamina;
    snap.maxMeleeStamina = this.player.maxMeleeStamina;
    snap.bossTelegraph = bossTelegraph;
    snap.barracksFocusSection = resolvedBarracksSection;
    snap.hearts = this.player.hearts;
    snap.maxHearts = this.player.maxHearts;
    snap.downed = this.player.downed;
    snap.bleedoutSec = Math.max(0, this.player.bleedoutSec);
    snap.cocooned = this.player.cocooned === true;
    snap.cocoonSec = Math.max(0, this.player.cocoonSec ?? 0);
    snap.reviveProgress = clamp(this.player.reviveProgress, 0, 1);
    snap.medkits = this.player.medkits;
    snap.maxMedkits = this.player.maxMedkits;
    snap.hasSludgeSeed = this.player.hasSludgeSeed;
    snap.meleeSwingActive = this.player.meleeSwingSec > 0;
    snap.squadmates = squadmatesOut;
    snap.activePing = activePingOut;
    snap.screenPingMarker = null;
    snap.screenReviveMarkers = EMPTY_SCREEN_MARKERS;
    snap.hitIndicator = hitIndicatorOut;
    snap.phaseBanner = phaseBannerOut;
    snap.biomeId = this.world.biomeId;
    snap.vehicleKind = this.vehicle.kind;
    snap.vehicleCameraMode = this.vehicleCameraMode;
    snap.vehicleClingerCount = this.vehicle.clingerCount;
    snap.carryingFuelCan = this.player.carryingFuelCanId !== null;
    snap.equippedSlots = equippedSlotsOut;
    snap.equippedMelee = this.player.equippedMelee;
    snap.equippedThrowable = this.player.equippedThrowable;
    snap.weaponTiers = this.weaponTiers;
    snap.sniperRangeM = Math.round(this.player.aimTargetDistanceM);
    snap.crouching = this.player.crouching;
    snap.snared = this.player.snaredByEnemyId !== null;
    snap.nearbyUnbuiltFortKind = nearbyUnbuiltFortKind;
    snap.nearbyUnbuiltFortCost = nearbyUnbuiltFortCost;
    snap.repairSkillCheck = repairSkillCheckOut;
    snap.churchWave = this.churchWave;
    snap.sludgeEyePhase = this.sludgeEyePhase;
    snap.sludgeEyeTimerSec = Math.max(0, this.sludgeEyeTimerSec);
    snap.cataclysmStormActive = this.cataclysmStormActive;
    snap.compassPois = compassPoisOut;
    snap.barracksTab = this.barracksTab;
    snap.selectedVehicle = this.selectedVehicle;
    snap.jukeboxTrack = this.jukeboxTrack;
    snap.personalization = this.personalization;
    snap.sfxVolume = progress.sfxVolume ?? 1;
    snap.musicVolume = progress.musicVolume ?? 1;
    snap.voiceVolume = progress.voiceVolume ?? 1;
    snap.subtitlesEnabled = progress.subtitlesEnabled ?? true;
    snap.lastEarnedXp = this.lastEarnedXp;
    snap.lastEarnedSludgite = this.lastEarnedSludgite;
    snap.squadDebrief = squadDebriefOut;
    return snap;
  }

  private populateCompassPois(lookYaw: number): readonly CompassPoiMarker[] {
    const out = this.hudCompassPoisOut;
    out.length = 0;
    if (this.mode !== "playing") {
      return out;
    }
    let idx = 0;
    // 1. Active Vehicle POI (when on foot)
    if (!this.player.inVehicle) {
      const slot = this.hudCompassPoisPool[idx];
      if (slot) {
        const dx = this.vehicle.x - this.player.x;
        const dz = this.vehicle.z - this.player.z;
        slot.kind = "vehicle";
        slot.distanceM = Math.round(Math.hypot(dx, dz));
        slot.bearingDeg = Math.round((wrapAngleRad(Math.atan2(dx, dz) - lookYaw) * 180) / Math.PI);
        out.push(slot);
        idx += 1;
      }
    }
    // 2. Nearest Available Supply Crate
    let bestCrate: SupplyCrateSimState | null = null;
    let bestCrateDistSq = Infinity;
    for (let i = 0; i < this.crates.length; i += 1) {
      const c = this.crates[i];
      if (!c || !c.available) continue;
      const dx = c.x - this.player.x;
      const dz = c.z - this.player.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestCrateDistSq) {
        bestCrateDistSq = dSq;
        bestCrate = c;
      }
    }
    if (bestCrate) {
      const slot = this.hudCompassPoisPool[idx];
      if (slot) {
        const dx = bestCrate.x - this.player.x;
        const dz = bestCrate.z - this.player.z;
        slot.kind = "crate";
        slot.distanceM = Math.round(Math.sqrt(bestCrateDistSq));
        slot.bearingDeg = Math.round((wrapAngleRad(Math.atan2(dx, dz) - lookYaw) * 180) / Math.PI);
        out.push(slot);
        idx += 1;
      }
    }
    // 3. Nearest Unconsumed Fuel Jerrycan
    let bestFuel: FuelCanSimState | null = null;
    let bestFuelDistSq = Infinity;
    for (let i = 0; i < this.fuelCans.length; i += 1) {
      const fc = this.fuelCans[i];
      if (!fc || fc.consumed || fc.carried) continue;
      const dx = fc.x - this.player.x;
      const dz = fc.z - this.player.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestFuelDistSq) {
        bestFuelDistSq = dSq;
        bestFuel = fc;
      }
    }
    if (bestFuel) {
      const slot = this.hudCompassPoisPool[idx];
      if (slot) {
        const dx = bestFuel.x - this.player.x;
        const dz = bestFuel.z - this.player.z;
        slot.kind = "fuel";
        slot.distanceM = Math.round(Math.sqrt(bestFuelDistSq));
        slot.bearingDeg = Math.round((wrapAngleRad(Math.atan2(dx, dz) - lookYaw) * 180) / Math.PI);
        out.push(slot);
        idx += 1;
      }
    }
    // 4. Uncollected Sludge Seed ("purple-drop")
    if (!this.sludgeSeed.collected) {
      const slot = this.hudCompassPoisPool[idx];
      if (slot) {
        const dx = this.sludgeSeed.x - this.player.x;
        const dz = this.sludgeSeed.z - this.player.z;
        slot.kind = "purple-drop";
        slot.distanceM = Math.round(Math.hypot(dx, dz));
        slot.bearingDeg = Math.round((wrapAngleRad(Math.atan2(dx, dz) - lookYaw) * 180) / Math.PI);
        out.push(slot);
      }
    }
    return out;
  }

  private populateSquadDebrief(): readonly SquadDebriefEntry[] {
    const pSlot = this.hudSquadDebriefScratch[0];
    const pSpec = CLASS_SPECS[this.classId];
    pSlot.name = pSpec.mercName;
    pSlot.classId = this.classId;
    pSlot.isPlayer = true;
    pSlot.kills = Math.max(
      0,
      this.stats.kills - this.botKills[0] - this.botKills[1] - this.botKills[2],
    );
    pSlot.revives = this.playerRevives;
    for (let i = 0; i < 3; i += 1) {
      const mate = this.squadmates[i];
      const slot = this.hudSquadDebriefScratch[i + 1];
      if (!slot) continue;
      if (mate) {
        slot.name = mate.mercName;
        slot.classId = mate.classId;
        slot.isPlayer = false;
        slot.kills = this.botKills[i] ?? 0;
        slot.revives = this.botRevives[i] ?? 0;
      } else {
        slot.name = "";
        slot.classId = "strike";
        slot.isPlayer = false;
        slot.kills = 0;
        slot.revives = 0;
      }
    }
    return this.hudSquadDebriefScratch;
  }

  // ============================================================================
  // Wave 2+3 Public API: Fleet, Loadout, Progression, Fortifications & Setpieces
  // ============================================================================

  applyPersistentProgress(progress: PersistentProgress): void {
    const rawSludgite = progress.sludgite ?? 0;
    this.sludgite = Number.isFinite(rawSludgite)
      ? clamp(Math.floor(rawSludgite), 0, MAX_PROGRESSION_VALUE)
      : 0;
    if (progress.classXp) {
      for (const cid of CLASS_ORDER) {
        const rawXp = progress.classXp[cid];
        this.classXp[cid] = Number.isFinite(rawXp)
          ? clamp(Math.floor(rawXp), 0, MAX_PROGRESSION_VALUE)
          : 0;
      }
    }
    if (progress.selectedMorphs) {
      for (const cid of CLASS_ORDER) {
        const morphId = progress.selectedMorphs[cid];
        if (morphId === "base") {
          this.selectedMorphs[cid] = "base";
        } else {
          const morphSpec = SKILL_MORPH_SPECS.find(
            (spec) => spec.classId === cid && spec.id === morphId,
          );
          const classLvl = Math.min(40, 1 + Math.floor(this.classXp[cid] / 250));
          this.selectedMorphs[cid] =
            morphSpec && classLvl >= morphSpec.unlockLevel ? morphId : "base";
        }
      }
    }
    this.weaponTiers = {};
    if (progress.weaponTiers) {
      for (const wid of ALL_WEAPON_IDS) {
        const t = progress.weaponTiers[wid];
        if (t !== undefined) {
          this.weaponTiers[wid] = t;
        }
      }
    }
    if (progress.selectedLoadout) {
      this.setLoadout(progress.selectedLoadout);
    }
    if (progress.selectedVehicle) {
      this.setSelectedVehicle(progress.selectedVehicle);
    }
  }

  private resolveActiveVehicleKind(): VehicleKind {
    if (this.selectedVehicle !== "auto") {
      return this.selectedVehicle;
    }
    return OPERATION_SPECS[this.operationId].defaultVehicle;
  }

  private applyVehicleKind(kind: VehicleKind, resetArmor = false): void {
    const vSpec = VEHICLE_SPECS[kind];
    const classSpec = CLASS_SPECS[this.classId];
    const nextMaxArmor = Math.round(vSpec.baseArmor * classSpec.vehicleArmorMult);
    const prevMax = Math.max(1, this.vehicle.maxArmor);
    const ratio = clamp(this.vehicle.armor / prevMax, 0, 1);
    this.vehicle.kind = kind;
    this.vehicle.maxArmor = nextMaxArmor;
    this.vehicle.armor = resetArmor ? nextMaxArmor : Math.round(nextMaxArmor * ratio);
  }

  setSelectedVehicle(kind: VehicleKind | "auto"): void {
    this.selectedVehicle = kind;
    this.applyVehicleKind(this.resolveActiveVehicleKind(), this.mode === "hub");
  }

  selectVehicle(kind: VehicleKind | "auto"): void {
    this.setSelectedVehicle(kind);
  }

  setVehicleCameraMode(mode: VehicleCameraMode): void {
    this.vehicleCameraMode = mode;
  }

  private syncEquippedSlotsScratch(): void {
    const out = this.equippedSlotsScratch;
    out.length = 0;
    out.push(this.currentLoadout.primary);
    if (this.currentLoadout.secondary !== this.currentLoadout.primary) {
      out.push(this.currentLoadout.secondary);
    }
    if (!out.includes(this.currentLoadout.heavy)) {
      out.push(this.currentLoadout.heavy);
    }
  }

  getEquippedWeaponSlots(): readonly WeaponId[] {
    return this.equippedSlotsScratch;
  }

  setLoadout(partial: Partial<LoadoutSelection>): void {
    this.currentLoadout = {
      primary: partial.primary ?? this.currentLoadout.primary,
      secondary: partial.secondary ?? this.currentLoadout.secondary,
      heavy: partial.heavy ?? this.currentLoadout.heavy,
      melee: partial.melee ?? this.currentLoadout.melee,
      throwable: partial.throwable ?? this.currentLoadout.throwable,
    };
    this.syncEquippedSlotsScratch();
    this.player.loadout = { ...this.currentLoadout };
    this.player.equippedMelee = this.currentLoadout.melee;
    this.player.equippedThrowable = this.currentLoadout.throwable;
    if (
      partial.primary !== undefined ||
      !this.equippedSlotsScratch.includes(this.player.activeWeapon)
    ) {
      this.setActiveWeapon(this.currentLoadout.primary);
    }
  }

  setSkillMorph(classId: CommandoClassId, morphId: SkillMorphId): void {
    const valid =
      morphId === "base" ||
      SKILL_MORPH_SPECS.some((spec) => spec.classId === classId && spec.id === morphId);
    if (!valid) {
      return;
    }
    this.selectedMorphs[classId] = morphId;
  }

  upgradeWeaponRarity(weaponId: WeaponId): boolean {
    const currentTier: WeaponRarityTier = this.weaponTiers[weaponId] ?? 0;
    const cost = getWeaponUpgradeCost(currentTier);
    if (cost === null || this.sludgite < cost) {
      return false;
    }
    this.sludgite -= cost;
    this.weaponTiers[weaponId] = (currentTier + 1) as WeaponRarityTier;
    return true;
  }

  grantSludgite(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) {
      return;
    }
    this.sludgite = Math.min(MAX_PROGRESSION_VALUE, this.sludgite + Math.floor(amount));
  }

  grantClassXp(classId: CommandoClassId, xp: number): void {
    if (!Number.isFinite(xp) || xp <= 0) {
      return;
    }
    this.classXp[classId] = Math.min(MAX_PROGRESSION_VALUE, this.classXp[classId] + Math.floor(xp));
  }

  private getActiveClassLevel(classId = this.classId): number {
    const xp = this.classXp[classId];
    return Math.min(40, 1 + Math.floor(xp / 250));
  }

  private getWeaponRarityDamageMult(weaponId: WeaponId): number {
    const tier = this.weaponTiers[weaponId] ?? 0;
    return WEAPON_RARITY_DAMAGE_MULT[tier];
  }

  private getWeaponRarityReloadMult(weaponId: WeaponId): number {
    const tier = this.weaponTiers[weaponId] ?? 0;
    return WEAPON_RARITY_RELOAD_MULT[tier];
  }

  cycleNearbyFortificationKind(slotId?: string, explicitKind?: FortificationKind): boolean {
    const slot = slotId
      ? (this.fortifications.find((f) => f.id === slotId && !f.built) ?? null)
      : this.findNearbyUnbuiltFortification(
          this.player.x,
          this.player.z,
          FORTIFICATION_BUILD_RADIUS,
        );
    if (!slot || slot.built) {
      return false;
    }
    let nextKind: FortificationKind;
    if (explicitKind) {
      nextKind = explicitKind;
    } else {
      const idx = FORTIFICATION_CYCLE_ORDER.indexOf(slot.kind);
      nextKind =
        FORTIFICATION_CYCLE_ORDER[(idx + 1) % FORTIFICATION_CYCLE_ORDER.length] ?? "auto-turret";
    }
    slot.kind = nextKind;
    slot.cost = FORTIFICATION_COSTS[nextKind];
    slot.maxHp = FORTIFICATION_MAX_HP[nextKind];
    slot.hp = slot.maxHp;
    slot.maxAmmo = FORTIFICATION_MAX_AMMO[nextKind];
    slot.ammo = slot.maxAmmo;
    slot.heat = 0;
    slot.overheatedSec = 0;
    slot.label = FORTIFICATION_KIND_LABELS[nextKind];
    this.cachedFortPromptId = "";
    this.cachedFortPromptCost = -1;
    this.emit({ type: "fortification-cycle", slotId: slot.id, kind: nextKind });
    return true;
  }

  setFortificationAmmo(slotId: string, ammo: number): boolean {
    const slot = this.fortifications.find((f) => f.id === slotId);
    if (!slot || slot.maxAmmo <= 0 || !Number.isFinite(ammo)) {
      return false;
    }
    slot.ammo = clamp(Math.floor(ammo), 0, slot.maxAmmo);
    return true;
  }

  setChurchWave(wave: 1 | 2 | 3): void {
    for (const nest of this.nests) {
      nest.destroyed = true;
      nest.hp = 0;
      nest.surgeSec = 0;
    }
    this.blastGateOpen = true;
    this.blastGateHp = 0;
    this.stage = "boss";
    this.churchWave = wave;
    this.churchWaveRemainingSec = CHURCH_WAVE_DURATION_SEC;
    this.churchReinforceTimerSec = 5.0;
    this.emit({ type: "church-bell" });
    this.emit({ type: "horde-roar", x: 0, z: 48 });
    this.setPhaseBanner(
      `ST. GODARD'S SIEGE — WAVE ${String(wave)}/3`,
      wave === 3
        ? "Mutated Slob breached the courtyard — slay it to arm Gallagher's Shockwave!"
        : "Defend the church perimeter & fortify the doors!",
    );
    this.setRadio(
      "GALLAGHER",
      wave === 1
        ? "Bell's tolling! Wave 1 hitting St. Godard's courtyard — hold the gates!"
        : wave === 2
          ? "Wave 2 incoming from the flanks! Keep those fortifications fueled!"
          : "Final Wave! Mutated Slob at the nave — bring it down so I can fire the shockwave!",
      5.5,
      wave === 3,
    );
    const op = OPERATION_SPECS[this.operationId];
    this.spawnHordeAround(
      -14,
      44,
      Math.max(2, Math.round(3 * op.swarmMult)),
      true,
      REGULAR_EMERGE_DURATION_SEC,
    );
    this.spawnHordeAround(
      14,
      44,
      Math.max(2, Math.round(3 * op.swarmMult)),
      true,
      REGULAR_EMERGE_DURATION_SEC,
    );
    if (wave === 3 && !this.findActiveBoss()) {
      this.spawnSlobBossAt(0, 56, BOSS_EMERGE_DURATION_SEC);
    }
  }

  triggerGallagherShockwave(): void {
    const cx = this.world.extractionCenter.x;
    const cz = this.world.extractionCenter.z;
    const cy = sampleTerrainHeight(cx, cz) + 1.5;
    this.pushExplosionVfx(cx, cy, cz, 26, "#38BDF8");
    this.cameraShake = Math.max(this.cameraShake, 0.32);
    this.emit({ type: "gallagher-shockwave", x: cx, z: cz });
    this.emit({ type: "explosion", x: cx, y: cy, z: cz, kind: "gallagher" });

    for (const enemy of this.enemies) {
      if (!enemy.alive || enemy.kind === "slob-boss") continue;
      const dx = enemy.x - cx;
      const dz = enemy.z - cz;
      const dist = Math.hypot(dx, dz);
      if (dist <= 34) {
        const nx = dist > 0.01 ? dx / dist : 0;
        const nz = dist > 0.01 ? dz / dist : 1;
        this.damageEnemy(enemy, 999, false, false, false, nx, nz, 22, true);
      }
    }
    this.setPhaseBanner(
      "GALLAGHER SHOCKWAVE DEPLOYED",
      "Surrounding horde vaporized — hold the extraction zone!",
      4.0,
    );
    this.setRadio(
      "GALLAGHER",
      "Anti-Sludge Shockwave detonated! Courtyard is clear — get to the extraction zone!",
      5.5,
      true,
    );
  }

  setSludgeEyePhase(phase: SludgeEyePhase): void {
    this.sludgeEyePhase = phase;
    this.sludgeEyeTimerSec =
      phase === "dormant" ? 25 : phase === "watching" ? 15 : phase === "surge" ? 20 : 25;
    this.cataclysmStormActive = phase === "cataclysm";
    if (phase === "surge") {
      this.emit({ type: "perimeter-alarm" });
      this.emit({ type: "horde-roar", x: this.player.x, z: this.player.z + 18 });
      this.setPhaseBanner("SLUDGE GOD EYE // SURGE", "Crimson gaze locks on — horde frenzied!");
    } else if (phase === "cataclysm") {
      this.emit({ type: "perimeter-alarm" });
      this.emit({ type: "horror-stinger" });
      this.setPhaseBanner(
        "CRIMSON CATACLYSM STORM",
        "The Sludge God awakens — survive until extraction!",
        4.2,
      );
    }
  }

  spawnSpecialEnemy(
    kind: "skunk" | "snare" | "stalker" | "goon",
    x?: number,
    z?: number,
  ): EnemySimState | null {
    const defaultDist = kind === "stalker" ? 24 : 11;
    const defaultX = this.player.x + Math.sin(this.player.yaw) * defaultDist;
    const defaultZ = this.player.z + Math.cos(this.player.yaw) * defaultDist;
    const spawnX = typeof x === "number" && Number.isFinite(x) ? x : defaultX;
    const spawnZ = typeof z === "number" && Number.isFinite(z) ? z : defaultZ;
    const enemy = this.spawnEnemy(kind, spawnX, spawnZ, 0, 0);
    if (kind === "skunk") {
      this.emit({ type: "skunk-hiss", x: enemy.x, z: enemy.z });
    } else if (kind === "snare") {
      this.emit({ type: "snare-vine-snap", x: enemy.x, z: enemy.z });
    } else if (kind === "stalker") {
      this.emit({ type: "stalker-screech", x: enemy.x, z: enemy.z });
    }
    return enemy;
  }

  attachVehicleClinger(count = 1): number {
    const want = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 1;
    let attached = 0;
    for (let k = 0; k < want; k += 1) {
      const slot = this.findFreeClingerSlot();
      if (slot === -1) {
        break;
      }
      // Reuse a nearby regular zombie or spawn a roamer directly onto the chassis
      let candidate: EnemySimState | null = null;
      for (const e of this.enemies) {
        if (
          e.alive &&
          e.clingingSlot === -1 &&
          (e.kind === "roamer" || e.kind === "sprinter") &&
          Math.hypot(e.x - this.vehicle.x, e.z - this.vehicle.z) < 10
        ) {
          candidate = e;
          break;
        }
      }
      if (!candidate) {
        candidate = this.spawnEnemy("roamer", this.vehicle.x, this.vehicle.z, 0, 0);
      }
      candidate.clingingSlot = slot;
      candidate.climbingProgress = 1;
      candidate.emergeSec = 0;
      this.positionClingerOnVehicle(candidate);
      attached += 1;
    }
    if (attached > 0) {
      this.recountVehicleClingers();
      this.emit({ type: "vehicle-clinger-latch" });
    }
    return attached;
  }

  spawnFuelCan(x?: number, z?: number): FuelCanSimState {
    const defaultX = this.player.x + Math.sin(this.player.yaw) * 3.0;
    const defaultZ = this.player.z + Math.cos(this.player.yaw) * 3.0;
    const bound = this.world.arenaHalfExtent - 2.0;
    const cx = clamp(typeof x === "number" && Number.isFinite(x) ? x : defaultX, -bound, bound);
    const cz = clamp(typeof z === "number" && Number.isFinite(z) ? z : defaultZ, -bound, bound);
    const can: FuelCanSimState = {
      id: `fuel-can-${String(this.nextEntityId++)}`,
      x: cx,
      y: sampleTerrainHeight(cx, cz),
      z: cz,
      carried: false,
      consumed: false,
    };
    this.fuelCans.push(can);
    return can;
  }

  giveFuelCan(): boolean {
    if (this.player.carryingFuelCanId !== null) {
      return true;
    }
    let can = this.fuelCans.find((fc) => !fc.consumed && !fc.carried) ?? null;
    if (!can) {
      can = this.spawnFuelCan(this.player.x, this.player.z);
    }
    can.carried = true;
    can.x = this.player.x;
    can.y = this.player.y + 0.85;
    can.z = this.player.z;
    this.player.carryingFuelCanId = can.id;
    return true;
  }

  triggerRepairSkillCheck(hitZone?: boolean): boolean {
    const insideZone =
      this.repairSkillCheck.cursor >= this.repairSkillCheck.zoneStart &&
      this.repairSkillCheck.cursor <= this.repairSkillCheck.zoneEnd;
    const success = hitZone !== undefined ? hitZone : this.repairSkillCheck.active && insideZone;
    if (success) {
      this.repairSkillCheck.hits += 1;
      this.repairSkillCheck.successFlashSec = 0.55;
      this.repairSkillCheck.failedFlashSec = 0;
      if (this.interactHoldKind === "repair-vehicle" && this.interactHoldRequiredSec > 0) {
        this.interactHoldElapsedSec += Math.max(0.35, this.interactHoldRequiredSec * 0.45);
      }
      const bonusArmor = Math.round(this.vehicle.maxArmor * 0.15);
      this.vehicle.armor = Math.min(this.vehicle.maxArmor, this.vehicle.armor + bonusArmor);
      this.emit({ type: "skill-check-result", success: true });
      return true;
    }
    this.repairSkillCheck.failedFlashSec = 0.55;
    this.repairSkillCheck.successFlashSec = 0;
    if (this.interactHoldKind === "repair-vehicle" && this.interactHoldRequiredSec > 0) {
      this.interactHoldElapsedSec = Math.max(
        0,
        this.interactHoldElapsedSec - this.interactHoldRequiredSec * 0.12,
      );
    }
    this.emit({ type: "skill-check-result", success: false });
    return false;
  }

  triggerDodge(dirX?: number, dirZ?: number): boolean {
    if (
      (this.mode !== "playing" && this.mode !== "hub") ||
      this.player.inVehicle ||
      this.player.downed ||
      this.player.dodgeSec > 0 ||
      this.player.dodgeCooldownSec > 0 ||
      this.player.meleeStamina < DODGE_STAMINA_COST
    ) {
      return false;
    }
    let nx: number;
    let nz: number;
    if (
      typeof dirX === "number" &&
      typeof dirZ === "number" &&
      Number.isFinite(dirX) &&
      Number.isFinite(dirZ) &&
      Math.hypot(dirX, dirZ) > 0.05
    ) {
      const len = Math.hypot(dirX, dirZ);
      nx = dirX / len;
      nz = dirZ / len;
    } else {
      // Default combat sidestep/backstep away from facing direction
      nx = -Math.sin(this.player.yaw);
      nz = -Math.cos(this.player.yaw);
    }
    this.player.meleeStamina = Math.max(0, this.player.meleeStamina - DODGE_STAMINA_COST);
    this.player.meleeStaminaRegenDelaySec = MELEE_STAMINA_REGEN_DELAY_SEC;
    this.player.dodgeSec = DODGE_DURATION_SEC;
    this.player.dodgeCooldownSec = DODGE_COOLDOWN_SEC;
    this.player.dodgeDirX = nx;
    this.player.dodgeDirZ = nz;
    this.player.crouching = false;
    this.player.sprinting = false;
    this.emit({ type: "player-dodge" });
    return true;
  }

  setCrouching(enabled: boolean): void {
    this.player.crouching = enabled;
    if (this.player.crouching) {
      this.player.sprinting = false;
    }
  }

  setAimTargetDistance(distanceM: number): void {
    if (!Number.isFinite(distanceM)) {
      return;
    }
    this.player.aimTargetDistanceM = clamp(distanceM, 0, 200);
  }

  setBarracksTab(tab: BarracksTabId): void {
    this.barracksTab = tab;
  }

  setJukeboxTrack(track: "hub" | "explore" | "horde" | "boss"): void {
    this.jukeboxTrack = track;
  }

  setPersonalization(partial: Partial<PersonalizationSelection>): void {
    this.personalization = {
      visorAccent: partial.visorAccent ?? this.personalization.visorAccent,
      squadPatch: partial.squadPatch ?? this.personalization.squadPatch,
      vehicleLivery: partial.vehicleLivery ?? this.personalization.vehicleLivery,
    };
  }

  // ============================================================================
  // Deterministic Debug & E2E Helpers
  // ============================================================================

  setPlayerPose(x: number, z: number, yaw: number, pitch = 0): void {
    const resolved = resolveCircleWorldCollisions(
      this.world,
      this.blastGateOpen,
      x,
      z,
      PLAYER_RADIUS,
      this.collisionScratch,
      this.mode === "hub",
    );
    this.player.x = resolved.x;
    this.player.z = resolved.z;

    if (this.interactHoldKind !== null && !this.resolveActiveHoldTarget()) {
      this.resetInteractHold(false);
    }
    this.player.y = sampleTerrainHeight(this.player.x, this.player.z);
    this.player.vy = 0;
    this.player.yaw = wrapAngleRad(yaw);
    this.player.pitch = clamp(pitch, -1.25, 1.25, 0);
    this.player.inMud = sampleMudFactor(this.world, this.player.x, this.player.z) > 0.15;
    if (this.player.inVehicle) {
      this.setVehiclePose(this.player.x, this.player.z, yaw, this.vehicle.speed);
    }
  }

  setVehiclePose(x: number, z: number, yaw: number, speed = 0): void {
    const resolved = resolveCircleWorldCollisions(
      this.world,
      this.blastGateOpen,
      x,
      z,
      VEHICLE_RADIUS,
      this.collisionScratch,
    );
    this.vehicle.x = resolved.x;
    this.vehicle.z = resolved.z;
    this.vehicle.yaw = wrapAngleRad(yaw);
    this.vehicle.turretYaw = this.vehicle.yaw;
    this.vehicle.turretPitch = 0;
    this.vehicle.turretAimYaw = this.vehicle.yaw;
    this.vehicle.turretAimPitch = 0.08;
    this.vehicle.speed = clamp(
      speed,
      -VEHICLE_REVERSE_SPEED,
      VEHICLE_SPECS[this.vehicle.kind].topSpeed,
      0,
    );
    this.applyVehicleTerrainAlignment(this.vehicle);
    const mud = sampleMudFactor(this.world, this.vehicle.x, this.vehicle.z);
    this.vehicle.inMud = mud > 0.12;
    this.vehicle.mudDepth = mud;
    this.updateVehicleTurretAim();
    if (this.player.inVehicle) {
      this.player.x = this.vehicle.x;
      this.player.z = this.vehicle.z;
      this.player.y = this.vehicle.y;
      this.player.yaw = this.vehicle.turretYaw;
    }
  }

  /** World point under the vehicle crosshair as of the last step. */
  get vehicleAimPoint(): Readonly<Vec3Like> {
    return this.turretAimScratch;
  }

  setInVehicle(entered: boolean): void {
    this.resetInteractHold(false);
    if (entered) {
      if (this.vehicle.disabledSec > 0) {
        this.vehicle.disabledSec = 0;
        this.vehicle.wrecked = false;
        this.vehicle.armor = Math.max(this.vehicle.armor, Math.round(this.vehicle.maxArmor * 0.5));
      }
      this.player.inVehicle = true;
      this.cancelReload();
      this.player.weaponSwapTimerSec = 0;
      this.player.weaponSwapDurationSec = 0;
      this.player.weaponSwapFrom = this.player.activeWeapon;
      this.player.grenadeThrowTimerSec = 0;
      this.player.skillCastTimerSec = 0;
      this.player.meleeHitstopSec = 0;
      this.player.adsBlend = 0;
      this.player.x = this.vehicle.x;
      this.player.z = this.vehicle.z;
      this.player.y = this.vehicle.y;
      this.vehicle.turretYaw = this.vehicle.yaw;
      this.vehicle.turretPitch = 0;
      this.updateVehicleTurretAim();
      this.player.yaw = this.vehicle.turretYaw;
      this.player.pitch = this.vehicle.turretPitch;
      return;
    }

    if (!this.player.inVehicle) {
      return;
    }
    this.player.inVehicle = false;
    this.detachWinch();
    this.winchAwaitingRelease = false;
    const exitPos = this.findSafeVehicleExitPose();
    this.player.x = exitPos.x;
    this.player.z = exitPos.z;
    this.player.y = sampleTerrainHeight(this.player.x, this.player.z);
    this.player.vy = 0;
    this.player.yaw = this.vehicle.turretYaw;
  }

  forceWinchAttach(anchorId?: string): boolean {
    const anchor: WinchAnchorDef | null = anchorId
      ? (this.world.winchAnchors.find(
          (a) => a.id === anchorId && !(a.isBlastGate && this.blastGateOpen),
        ) ?? null)
      : findBestWinchAnchor(
          this.world,
          this.blastGateOpen,
          this.vehicle.x,
          this.vehicle.z,
          this.vehicle.yaw,
        );
    if (!anchor) {
      return false;
    }
    this.attachWinchTo(anchor);
    return true;
  }

  openBlastGate(): void {
    if (this.blastGateOpen) {
      return;
    }
    this.blastGateOpen = true;
    this.blastGateHp = 0;
    this.blastGatePullSec = WINCH_GATE_PULL_SEC;
    if (this.vehicle.winchPullingGate) {
      this.detachWinch();
    }
    const { x, z } = this.world.blastGateCenter;
    const gateY = sampleTerrainHeight(x, z) + 1.8;
    this.pushExplosionVfx(x, gateY, z, 7.5, "#FF7A14");
    this.applyExplosionCameraShake(x, z, "gate");
    this.emit({ type: "explosion", x, y: gateY, z, kind: "gate" });
    const toChurch = this.world.biomeId === "church-damned";
    this.setPhaseBanner(
      "BLAST GATE BREACHED",
      toChurch ? "Advance north to St. Godard's Church" : "Advance north to the Drill Site",
    );
    this.setRadio(
      "LEON DORSEY",
      toChurch
        ? "Blast Gate is ripped wide open! Push north to St. Godard's Church!"
        : "Blast Gate is ripped wide open! Push north to the Drill Site and Sludge Pit!",
      5.5,
    );
  }

  spawnHordeAround(
    cx: number,
    cz: number,
    count: number,
    includeSpecials = true,
    emergeDurationSec = 0,
  ): void {
    const safeCount = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
    const maxRegular = Math.round(MAX_ACTIVE_ZOMBIES * OPERATION_SPECS[this.operationId].swarmMult);
    for (let i = 0; i < safeCount; i += 1) {
      if (this.countAliveRegularZombies() >= maxRegular) {
        break;
      }
      const angle = (i / Math.max(1, safeCount)) * Math.PI * 2 + this.nextRandom() * 0.45;
      const dist = 3.2 + (i % 4) * 2.1 + this.nextRandom() * 2.4;
      const rawX = cx + Math.cos(angle) * dist;
      const rawZ = cz + Math.sin(angle) * dist;
      const kind = this.pickHordeKind(i, includeSpecials);
      const inward = this.pickReachableSpawn(cx, cz, rawX, rawZ);
      this.spawnEnemy(
        kind,
        cx + (rawX - cx) * inward,
        cz + (rawZ - cz) * inward,
        emergeDurationSec,
        0,
      );
    }
  }

  /**
   * How far out from the horde's centre (1 = where it was rolled) a zombie can rise and still walk to
   * the player. Behind an arena wall it would only stand there and use up a slot of the horde cap.
   */
  private pickReachableSpawn(cx: number, cz: number, x: number, z: number): number {
    for (const t of SPAWN_INWARD_STEPS) {
      if (isNavReachable(this.playerNav, cx + (x - cx) * t, cz + (z - cz) * t)) {
        return t;
      }
    }
    return 1;
  }

  spawnEmergingHordeAround(cx: number, cz: number, count: number, initialProgress = 0.45): void {
    const safeCount = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
    const safeProgress = Number.isFinite(initialProgress) ? clamp(initialProgress, 0, 0.99) : 0.45;
    const maxRegular = Math.round(MAX_ACTIVE_ZOMBIES * OPERATION_SPECS[this.operationId].swarmMult);
    for (let i = 0; i < safeCount; i += 1) {
      if (this.countAliveRegularZombies() >= maxRegular) {
        break;
      }
      const angle = (i / Math.max(1, safeCount)) * Math.PI * 2 + this.nextRandom() * 0.35;
      const dist = 2.4 + (i % 3) * 1.5 + this.nextRandom() * 1.1;
      const rawX = cx + Math.cos(angle) * dist;
      const rawZ = cz + Math.sin(angle) * dist;
      const kind = this.pickHordeKind(i, true);
      this.spawnEnemy(kind, rawX, rawZ, REGULAR_EMERGE_DURATION_SEC, safeProgress);
    }
  }

  spawnGroundFirePatch(x: number, z: number, radius = 2.4, ttlSec = 5.2): void {
    if (!Number.isFinite(x) || !Number.isFinite(z)) {
      return;
    }
    const bound = this.world.arenaHalfExtent - 1.0;
    const cx = clamp(x, -bound, bound);
    const cz = clamp(z, -bound, bound);
    const safeRadius = clamp(radius, 0.8, 5.0, 2.4);
    const safeTtl = clamp(ttlSec, 0.5, 10.0, 5.2);
    if (this.groundFirePatches.length >= MAX_GROUND_FIRE_PATCHES) {
      this.groundFirePatches.shift();
    }
    this.groundFirePatches.push({
      id: this.nextEntityId++,
      x: cx,
      y: sampleTerrainHeight(cx, cz),
      z: cz,
      radius: safeRadius,
      ttlSec: safeTtl,
      maxTtlSec: safeTtl,
    });
  }

  triggerBossCharge(): void {
    let boss = this.findActiveBoss();
    if (!boss) {
      this.spawnSlobBossAt(0, 66, 0);
      boss = this.findActiveBoss();
    }
    if (!boss) {
      return;
    }
    const dx = this.player.x - boss.x;
    const dz = this.player.z - boss.z;
    const dist = Math.hypot(dx, dz);
    const dirX = dist > 0.01 ? dx / dist : 0;
    const dirZ = dist > 0.01 ? dz / dist : -1;
    boss.emergeSec = 0;
    boss.bossAttackKind = "charge-windup";
    boss.bossAttackTimerSec = BOSS_CHARGE_WINDUP_SEC;
    boss.bossChargeDirX = dirX;
    boss.bossChargeDirZ = dirZ;
    boss.yaw = Math.atan2(dirX, dirZ);
    this.bossSpecialCooldownSec = 8.0;
    this.bossLastRangedWasArtillery = false;
    this.bossChargeOriginX = boss.x;
    this.bossChargeOriginZ = boss.z;
    this.bossChargeLane.active = true;
    this.bossChargeLane.originX = boss.x;
    this.bossChargeLane.originZ = boss.z;
    this.bossChargeLane.dirX = dirX;
    this.bossChargeLane.dirZ = dirZ;
    this.bossChargeLane.length = BOSS_CHARGE_LANE_LENGTH;
    this.bossChargeLane.width = BOSS_CHARGE_LANE_WIDTH;
    this.bossChargeLane.progress = 0.35;
    this.emit({ type: "boss-attack", kind: "charge-roar", x: boss.x, z: boss.z });
  }

  triggerBossArtillery(launchImmediately = false): void {
    let boss = this.findActiveBoss();
    if (!boss) {
      this.spawnSlobBossAt(0, 66, 0);
      boss = this.findActiveBoss();
    }
    if (!boss) {
      return;
    }
    const dx = this.player.x - boss.x;
    const dz = this.player.z - boss.z;
    boss.emergeSec = 0;
    boss.yaw = Math.atan2(dx, dz);
    this.bossSpecialCooldownSec = 7.5;
    this.bossLastRangedWasArtillery = true;
    this.bossChargeLane.active = false;
    this.bossChargeLane.progress = 0;
    this.emit({ type: "boss-attack", kind: "artillery-launch", x: boss.x, z: boss.z });
    if (launchImmediately) {
      this.launchBossArtilleryVolley(boss);
      boss.bossAttackKind = "artillery-recover";
      boss.bossAttackTimerSec = BOSS_ARTILLERY_RECOVER_SEC;
    } else {
      boss.bossAttackKind = "artillery-windup";
      boss.bossAttackTimerSec = BOSS_ARTILLERY_WINDUP_SEC;
    }
  }

  spawnGoonAt(x: number, z: number, emergeDurationSec = 0): EnemySimState {
    return this.spawnEnemy("goon", x, z, emergeDurationSec, 0);
  }

  spawnGoon(x?: number, z?: number, emergeDurationSec = 0): EnemySimState {
    const defaultX = this.player.x + Math.sin(this.player.yaw) * 10;
    const defaultZ = this.player.z + Math.cos(this.player.yaw) * 10;
    const spawnX = typeof x === "number" && Number.isFinite(x) ? x : defaultX;
    const spawnZ = typeof z === "number" && Number.isFinite(z) ? z : defaultZ;
    return this.spawnGoonAt(spawnX, spawnZ, emergeDurationSec);
  }

  spawnSlobBossAt(x: number, z: number, emergeDurationSec = 0): void {
    for (const nest of this.nests) {
      nest.destroyed = true;
      nest.hp = 0;
      nest.surgeSec = 0;
    }
    this.blastGateOpen = true;
    this.blastGateHp = 0;
    this.stage = "boss";
    this.blitzWaveTimerSec = 0;
    this.bossSpecialCooldownSec = BOSS_FIRST_SPECIAL_DELAY_SEC;
    this.bossLastRangedWasArtillery = true;

    const existing = this.findActiveBoss();
    if (existing) {
      const resolved = resolveCircleWorldCollisions(
        this.world,
        this.blastGateOpen,
        x,
        z,
        existing.radius,
        this.collisionScratch,
      );
      existing.x = resolved.x;
      existing.z = resolved.z;
      existing.y = sampleTerrainHeight(existing.x, existing.z);
      existing.hp = existing.maxHp;
      existing.emergeSec = 0;
      existing.emergeDurationSec = 0;
      existing.bossAttackKind = "none";
      existing.bossAttackTimerSec = 0;
      this.bossChargeLane.active = false;
      this.bossChargeLane.progress = 0;
      return;
    }

    for (let i = this.enemies.length - 1; i >= 0; i -= 1) {
      if (this.enemies[i]?.kind === "slob-boss") {
        this.enemies.splice(i, 1);
      }
    }
    this.spawnEnemy("slob-boss", x, z, emergeDurationSec, 0);
    this.emit({ type: "boss-spawned" });
    this.emit({ type: "horror-stinger" });
    this.setPhaseBanner("SLOB ABOMINATION", "Shoot the glowing crimson shoulder pustules");
    this.setRadio(
      "LEON DORSEY",
      "BIG UGLY INCOMING! Blast the glowing crimson pustules on the Slob's shoulders!",
      6.5,
      true,
    );
  }

  triggerExtractionPhase(): void {
    for (const nest of this.nests) {
      nest.destroyed = true;
      nest.hp = 0;
    }
    for (const enemy of this.enemies) {
      if (enemy.kind === "slob-boss" && enemy.alive) {
        enemy.alive = false;
        enemy.hp = 0;
        enemy.bossAttackKind = "none";
        enemy.bossAttackTimerSec = 0;
        enemy.deathStyle = "collapse";
        enemy.deathElapsedSec = 0;
        enemy.deathDurationSec = BOSS_DEATH_ANIM_SEC;
        enemy.ragdollSec = CORPSE_LIFETIME_SEC;
      }
    }
    this.blastGateOpen = true;
    this.blastGateHp = 0;
    this.blitzWaveTimerSec = 0;
    this.churchWave = 0;
    this.churchWaveRemainingSec = 0;
    this.bossChargeLane.active = false;
    this.bossChargeLane.progress = 0;
    this.stage = "extraction";
    if (OPERATION_SPECS[this.operationId].missionTemplate === "motel-retrieval") {
      this.setSludgeEyePhase("cataclysm");
    }
    const extractSec = OPERATION_SPECS[this.operationId].extractionDurationSec;
    this.extractionRemainingSec = extractSec;
    this.extractionReadyToBoard = false;
    this.extractionBoardElapsedSec = 0;
    this.extractionLandedSec = 0;
    this.chopperSolidity = 0;
    this.emit({ type: "extraction-started" });
    this.emit({ type: "horror-stinger" });
    this.setPhaseBanner(
      "EXTRACTION INBOUND",
      `Hold the Helipad perimeter for ${String(extractSec)}s`,
    );
    this.setRadio(
      "LEON DORSEY",
      `Chopper is inbound! Hold the Extraction Helipad for ${String(extractSec)} seconds!`,
      6.5,
      true,
    );
  }

  triggerVictory(): void {
    this.finishMission(true);
  }

  triggerDefeat(): void {
    this.player.hp = 0;
    this.finishMission(false);
  }

  clearRadio(): void {
    this.radio = null;
  }

  setActiveWeapon(weaponId: WeaponId): void {
    this.cancelWeaponCycle();
    this.player.activeWeapon = weaponId;
    this.player.weaponSwapFrom = weaponId;
    this.player.weaponSwapTimerSec = 0;
    this.player.weaponSwapDurationSec = 0;
    this.cancelReload();
  }

  triggerDebugReload(): void {
    const weapon = this.player.activeWeapon;
    const spec = WEAPON_SPECS[weapon];
    const ammo = this.player.ammo[weapon];
    ammo.mag = Math.max(0, spec.magSize - 5);
    ammo.reserve = Math.max(ammo.reserve, spec.magSize);
    this.player.adsBlend = 0;
    this.player.meleeSwingSec = 0;
    this.cancelReload();
    this.tryStartReload();
  }

  triggerClassSkill(): void {
    this.activateClassSkill();
  }

  triggerDebugShot(): void {
    if ((this.mode !== "playing" && this.mode !== "hub") || this.player.inVehicle) {
      return;
    }
    this.fireActiveWeapon();
  }

  debugSetInteractHoldProgress(progress: number): void {
    if (!Number.isFinite(progress) || progress <= 0) {
      this.debugHoldProgressOverride = null;
      this.resetInteractHold(false);
      return;
    }
    this.debugHoldProgressOverride = clamp(progress, 0, 1);
  }

  debugFireVehicleTurret(): void {
    if (this.mode !== "playing" && this.mode !== "hub") {
      return;
    }
    this.updateVehicleTurretAim();
    this.fireVehicleTurret();
  }

  debugHitRangeTarget(index = 0, headshot = true): boolean {
    const target = this.rangeTargets[index] ?? this.rangeTargets.find((t) => !t.knockedDown);
    if (!target || target.knockedDown) {
      return false;
    }
    this.hitRangeTarget(target, headshot);
    return true;
  }

  buildFortification(slotId?: string): boolean {
    const slot = slotId
      ? (this.fortifications.find((f) => f.id === slotId && !f.built) ?? null)
      : (this.fortifications.find((f) => !f.built) ?? null);
    if (!slot) {
      return false;
    }
    if (this.spareParts < slot.cost) {
      this.spareParts = slot.cost;
    }
    return this.tryBuildFortification(slot);
  }

  setSquadmateDowned(index: number, downed: boolean): boolean {
    const mate = this.squadmates[index];
    if (!mate) {
      return false;
    }
    if (downed) {
      mate.downed = true;
      mate.hp = 0;
      mate.bleedoutSec = PLAYER_DOWNED_BLEEDOUT_SEC;
      mate.reviveProgress = 0;
      mate.revivingTarget = "none";
      mate.inVehicle = false;
      mate.targetEnemyId = null;
      mate.targetFortId = null;
      this.setRadio(mate.mercName.toUpperCase(), "I'm down! Need a pickup!", 4.0, true);
    } else {
      mate.downed = false;
      mate.hp = Math.round(mate.maxHp * 0.8);
      mate.bleedoutSec = 0;
      mate.reviveProgress = 0;
      mate.revivingTarget = "none";
    }
    return true;
  }

  triggerPingAtAim(): boolean {
    if (this.mode !== "playing" && this.mode !== "hub") {
      return false;
    }

    let ox: number;
    let oy: number;
    let oz: number;
    let aimYaw: number;
    let aimPitch: number;
    if (this.player.inVehicle) {
      const cam = this.computeVehicleAimCamera();
      ox = cam.x;
      oy = cam.y;
      oz = cam.z;
      aimYaw = cam.yaw;
      aimPitch = cam.pitch;
    } else {
      ox = this.player.x;
      oy = this.player.y + (this.player.downed ? PLAYER_DOWNED_EYE_HEIGHT : PLAYER_EYE_HEIGHT);
      oz = this.player.z;
      aimYaw = this.player.yaw;
      aimPitch = this.player.pitch;
    }

    const cosP = Math.cos(aimPitch);
    const dx = Math.sin(aimYaw) * cosP;
    const dy = -Math.sin(aimPitch);
    const dz = Math.cos(aimYaw) * cosP;

    let bestKind: PingTargetKind = "move";
    let bestLabel = "MOVE HERE";
    let bestX = ox;
    let bestY = oy;
    let bestZ = oz;
    let bestEnemyId: number | null = null;
    let bestFortId: string | null = null;

    // 1. Prioritize alive enemies/bosses within aim cone
    let bestEnemy: EnemySimState | null = null;
    let bestEnemyScore = -Infinity;
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      const ex = enemy.x - ox;
      const ey = enemy.y + enemy.height * 0.6 - oy;
      const ez = enemy.z - oz;
      const dist = Math.hypot(ex, ey, ez);
      if (dist < 0.5 || dist > PING_MAX_RANGE) continue;
      const dot = (ex * dx + ey * dy + ez * dz) / dist;
      if (dot < 0.96) continue;
      const priorityBonus =
        enemy.kind === "slob-boss"
          ? 0.03
          : enemy.kind === "goon" ||
              enemy.kind === "nuker" ||
              enemy.kind === "spitter" ||
              enemy.kind === "skunk" ||
              enemy.kind === "snare" ||
              enemy.kind === "stalker"
            ? 0.015
            : 0;
      const score = dot + priorityBonus - dist * 0.0002;
      if (score > bestEnemyScore) {
        bestEnemyScore = score;
        bestEnemy = enemy;
      }
    }

    if (bestEnemy) {
      bestKind = "enemy";
      bestLabel = bestEnemy.kind === "slob-boss" ? "SLOB BOSS" : bestEnemy.kind.toUpperCase();
      bestX = bestEnemy.x;
      bestY = bestEnemy.y + bestEnemy.height + 0.4;
      bestZ = bestEnemy.z;
      bestEnemyId = bestEnemy.id;
    } else {
      // 2. Unbuilt or damaged Helipad fortification slot within aim cone
      let bestFort: FortificationSlotState | null = null;
      let bestFortScore = -Infinity;
      for (const fort of this.fortifications) {
        if (fort.built && fort.hp >= fort.maxHp && (fort.maxAmmo <= 0 || fort.ammo >= fort.maxAmmo))
          continue;
        const fx = fort.x - ox;
        const fBaseY = this.getStaticBaseY(fort.id, fort.x, fort.z);
        const fy = fBaseY + 1.1 - oy;
        const fz = fort.z - oz;
        const dist = Math.hypot(fx, fy, fz);
        if (dist < 0.5 || dist > PING_MAX_RANGE) continue;
        const dot = (fx * dx + fy * dy + fz * dz) / dist;
        if (dot < 0.94) continue;
        const score = dot - dist * 0.0002;
        if (score > bestFortScore) {
          bestFortScore = score;
          bestFort = fort;
        }
      }

      if (bestFort) {
        bestKind = "fortification";
        bestLabel = bestFort.label.toUpperCase();
        bestX = bestFort.x;
        bestY = this.getStaticBaseY(bestFort.id, bestFort.x, bestFort.z) + 1.2;
        bestZ = bestFort.z;
        bestFortId = bestFort.id;
      } else {
        // 3. Uncollected Sludge Seed or available Supply Crate within aim cone
        let foundSupply = false;
        if (!this.sludgeSeed.collected) {
          const sx = this.sludgeSeed.x - ox;
          const sy = this.sludgeSeed.y + 0.8 - oy;
          const sz = this.sludgeSeed.z - oz;
          const dist = Math.hypot(sx, sy, sz);
          if (dist >= 0.5 && dist <= PING_MAX_RANGE) {
            const dot = (sx * dx + sy * dy + sz * dz) / dist;
            if (dot >= 0.95) {
              bestKind = "supply";
              bestLabel = "SLUDGE SEED";
              bestX = this.sludgeSeed.x;
              bestY = this.sludgeSeed.y + 0.9;
              bestZ = this.sludgeSeed.z;
              foundSupply = true;
            }
          }
        }
        if (!foundSupply) {
          let bestCrate: SupplyCrateSimState | null = null;
          let bestCrateDot = 0.95;
          for (const crate of this.crates) {
            if (!crate.available) continue;
            const cx = crate.x - ox;
            const cy = sampleTerrainHeight(crate.x, crate.z) + 0.8 - oy;
            const cz = crate.z - oz;
            const dist = Math.hypot(cx, cy, cz);
            if (dist < 0.5 || dist > PING_MAX_RANGE) continue;
            const dot = (cx * dx + cy * dy + cz * dz) / dist;
            if (dot > bestCrateDot) {
              bestCrateDot = dot;
              bestCrate = crate;
            }
          }
          if (bestCrate) {
            bestKind = "supply";
            bestLabel = "SUPPLY CRATE";
            bestX = bestCrate.x;
            bestY = sampleTerrainHeight(bestCrate.x, bestCrate.z) + 0.85;
            bestZ = bestCrate.z;
            foundSupply = true;
          }
        }

        // 4. Terrain raycast fallback
        if (!foundSupply) {
          const bound = this.world.arenaHalfExtent - 1.5;
          const hitDist = raycastTerrain(ox, oy, oz, dx, dy, dz, PING_MAX_RANGE);
          const dist = hitDist ?? 24;
          bestX = clamp(ox + dx * dist, -bound, bound);
          bestZ = clamp(oz + dz * dist, -bound, bound);
          bestY = sampleTerrainHeight(bestX, bestZ) + 0.25;
        }
      }
    }

    this.activePing = {
      id: this.nextEntityId++,
      kind: bestKind,
      label: bestLabel,
      x: bestX,
      y: bestY,
      z: bestZ,
      ttlSec: PING_TTL_SEC,
      maxTtlSec: PING_TTL_SEC,
      targetEnemyId: bestEnemyId,
      targetFortId: bestFortId,
    };

    this.emit({ type: "squad-ping", kind: bestKind, x: bestX, z: bestZ });

    const speaker = CLASS_SPECS[this.classId].mercName.toUpperCase();
    if (bestKind === "fortification") {
      this.setRadio(speaker, this.describeFortificationPing(bestFortId, bestLabel), 3.4);
    } else if (bestKind === "enemy") {
      this.setRadio(speaker, `Target marked: ${bestLabel}! Focus fire!`, 3.0);
    } else if (bestKind === "supply") {
      this.setRadio(speaker, `Supplies spotted: ${bestLabel}!`, 3.0);
    } else {
      this.setRadio(speaker, "Rally on my ping!", 2.8);
    }

    return true;
  }

  private describeFortificationPing(fortId: string | null, label: string): string {
    const fort = this.fortifications.find((f) => f.id === fortId);
    if (fort?.built) {
      return `Patch up ${label}! Get it back in the fight!`;
    }
    const cost = fort?.cost ?? 0;
    if (this.squadmates.some((mate) => !mate.downed && mate.spareParts >= cost)) {
      return `Fortify ${label}! Squad, spend parts to build it!`;
    }
    return `${label} needs ${String(cost)} Spare Parts and the squad is short! Loot a crate or purge a nest!`;
  }

  triggerPing(): boolean {
    return this.triggerPingAtAim();
  }

  setPlayerDowned(downed: boolean): void {
    if (downed) {
      const wasStanding = !this.player.downed;
      if (this.player.inVehicle) {
        this.setInVehicle(false);
        this.emit({ type: "vehicle-toggle", entered: false });
      }
      this.cancelReload();
      this.resetInteractHold(true);
      this.setCrouching(false);
      this.player.adsBlend = 0;
      this.player.sprinting = false;
      if (wasStanding) {
        this.player.hearts = Math.max(1, this.player.hearts - 1);
      }
      this.player.downed = true;
      this.player.cocooned = false;
      this.player.cocoonSec = 0;
      this.player.hp = 0;
      this.player.bleedoutSec = PLAYER_DOWNED_BLEEDOUT_SEC;
      this.player.reviveProgress = 0;
      this.playerDotRemainder = 0;
      this.emit({ type: "player-downed" });
      this.setRadio(
        CLASS_SPECS[this.classId].mercName.toUpperCase(),
        "I'm down! Need backup!",
        4.5,
        true,
      );
      return;
    }
    this.revivePlayer(false);
  }

  setPlayerHp(hp: number): void {
    if (!Number.isFinite(hp)) {
      return;
    }
    this.player.hp = clamp(hp, 0, PLAYER_OVERHEAL_CAP);
    this.playerDotRemainder = 0;
    if (this.player.hp > 0 && this.player.downed) {
      this.player.downed = false;
      this.player.cocooned = false;
      this.player.cocoonSec = 0;
      this.player.bleedoutSec = 0;
      this.player.reviveProgress = 0;
    }
  }

  giveMedkit(count = 1): void {
    const safeCount = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 1;
    this.player.medkits = clamp(this.player.medkits + safeCount, 0, this.player.maxMedkits);
  }

  useMedkit(): boolean {
    if (
      (this.mode !== "playing" && this.mode !== "hub") ||
      this.player.downed ||
      this.player.medkits <= 0 ||
      this.player.hp >= PLAYER_OVERHEAL_CAP
    ) {
      return false;
    }
    this.player.medkits -= 1;
    this.player.hp = Math.min(PLAYER_OVERHEAL_CAP, this.player.hp + MEDKIT_HEAL_AMOUNT);
    this.player.sludgeContamination = 0;
    this.emit({ type: "medkit-used" });
    return true;
  }

  pickupSludgeSeed(): boolean {
    if (this.sludgeSeed.collected) {
      return false;
    }
    this.sludgeSeed.collected = true;
    this.player.hasSludgeSeed = true;
    this.emit({ type: "pickup-crate" });
    this.setRadio(
      "LEON DORSEY",
      "Blue Sludge Seed secured! Extract for +500 bonus or trigger emergency self-revive if downed!",
      5.0,
    );
    return true;
  }

  damageFortification(slotIdOrIndex: string | number, amount: number): boolean {
    if (!Number.isFinite(amount) || amount <= 0) {
      return false;
    }
    const slot =
      typeof slotIdOrIndex === "number"
        ? (this.fortifications[slotIdOrIndex] ?? null)
        : (this.fortifications.find((f) => f.id === slotIdOrIndex) ?? null);
    if (!slot || !slot.built) {
      return false;
    }
    slot.hp = Math.max(0, slot.hp - amount);
    slot.flashSec = 0.25;
    if (slot.hp <= 0) {
      slot.hp = 0;
      slot.built = false;
      slot.activeSec = 0;
      this.pushExplosionVfx(
        slot.x,
        this.getStaticBaseY(slot.id, slot.x, slot.z) + 1.0,
        slot.z,
        3.2,
        "#FF6B2B",
      );
      this.setRadio(
        "LEON DORSEY",
        `${slot.label} breached! Rebuild or ping squad to repair!`,
        4.2,
        true,
      );
    }
    return true;
  }

  /** Debug hit: always lands, so it also ends any revive protection. */
  triggerPlayerHurtFrom(attackerX: number, attackerZ: number, amount = 15): void {
    this.player.reviveGraceSec = 0;
    this.damagePlayer(amount, true, attackerX, attackerZ);
  }

  resetVisualPhase(): void {
    this.visualTimeSec = 0;
    this.cameraShake = 0;
    this.debugHoldProgressOverride = null;
    this.player.walkPhase = 0;
    this.lastFootstepCycle = 0;
    this.player.recoilKick = 0;
    this.player.weaponSwapTimerSec = 0;
    this.player.weaponSwapDurationSec = 0;
    this.player.weaponSwapFrom = this.player.activeWeapon;
    this.player.grenadeThrowTimerSec = 0;
    this.player.skillCastTimerSec = 0;
    this.player.meleeHitstopSec = 0;
    this.player.damageFlashSec = 0;
    this.player.hitMarkerSec = 0;
    this.player.screenBloodSec = 0;
    this.player.screenBloodIntensity = 0;
    this.player.hitIndicator.ttlSec = 0;
    this.player.hitIndicator.intensity = 0;
    this.vehicle.wheelSpin = 0;
    this.vehicle.wheelSlip = 0;
    this.vehicle.hornCooldownSec = 0;
    this.vehicle.turretRecoilLeft = 0;
    this.vehicle.turretRecoilRight = 0;
    this.vehicle.braking = false;
    this.applyVehicleTerrainAlignment(this.vehicle);
    this.vehicle.empFlashSec = 0;
    this.drone.beamFlashSec = 0;
    this.tracers = [];
    this.explosions = [];
    this.bloodBursts = [];
    this.bulletImpacts = [];
    for (const mate of this.squadmates) {
      mate.walkPhase = 0;
      mate.fireFlashSec = 0;
      mate.hitFlashSec = 0;
    }
    for (const enemy of this.enemies) {
      enemy.walkPhase = 0;
      enemy.hitFlashSec = 0;
      enemy.attackAnimSec = 0;
      enemy.staggerSec = 0;
      enemy.staggerPitch = 0;
      enemy.staggerYaw = 0;
    }
    for (const nest of this.nests) {
      nest.hitFlashSec = 0;
    }
    for (const target of this.rangeTargets) {
      target.hitFlashSec = 0;
    }
    for (const fort of this.fortifications) {
      fort.flashSec = 0;
    }
  }

  // ============================================================================
  // Internal State Setup & Helpers
  // ============================================================================

  private resetWorldState(nextMode: GameMode): void {
    this.worldRevision += 1;
    this.rngState = this.baseSeed;
    this.nextEntityId = 1;
    this.mode = nextMode;
    this.throwPending = false;
    this.stage = "nests";
    this.hubModal = "none";
    this.barracksFocusSection = "operation";
    this.blastGateOpen = false;
    this.blastGateHp = BLAST_GATE_HP;
    this.blastGatePullSec = 0;
    this.extractionRemainingSec = OPERATION_SPECS[this.operationId].extractionDurationSec;
    this.extractionInside = false;
    this.radio = null;
    this.visualTimeSec = 0;
    this.cameraShake = 0;
    this.winchTickAccumSec = 0;
    this.bossWaveTimerSec = 5.5;
    this.extractionWaveTimerSec = 3.5;
    this.bossAcidTimerSec = 4.2;
    this.bossSpecialCooldownSec = BOSS_FIRST_SPECIAL_DELAY_SEC;
    this.blitzWaveTimerSec = 0;
    this.blitzSpawnPulseSec = 2.0;
    this.bossLastRangedWasArtillery = true;
    this.goonKills = 0;
    this.hitSource = "player";
    this.fireCarrySec = 0;
    this.turretCarrySec = 0;
    this.reloadIgnoresHeldFire = false;
    this.winchAwaitingRelease = false;
    this.vehicleContactSec = 0;
    this.clingerShakeSec = 0;
    this.mateSteerSec.fill(0);
    this.mateSteerBias.fill(0);
    this.mateStalledSec.fill(0);
    this.lastFootstepCycle = 0;
    this.weaponCycleTimerSec = 0;
    this.weaponCycleWeapon = null;
    this.zombieVocalTimerSec = 2.6;
    this.reloadStageFlags = 0;
    this.flamethrowerFirePatchCooldownSec = 0;
    this.barricadeArcCooldownSec = 0;
    this.medicDomeCastTick = false;
    this.bossChargeOriginX = 0;
    this.bossChargeOriginZ = 0;
    this.dryFireCooldownSec = 0;
    this.churchWave = 0;
    this.churchWaveRemainingSec = 0;
    this.churchReinforceTimerSec = 5.5;
    this.sludgeEyePhase = "dormant";
    this.sludgeEyeTimerSec = 0;
    this.cataclysmStormActive = false;
    this.runEarnedXp = 0;
    this.runEarnedSludgite = 0;
    this.playerRevives = 0;
    this.botKills[0] = 0;
    this.botKills[1] = 0;
    this.botKills[2] = 0;
    this.botRevives[0] = 0;
    this.botRevives[1] = 0;
    this.botRevives[2] = 0;
    this.sentinelOrbActive = false;
    this.droneEmpPulseTimerSec = 0;
    this.vehicleClingerHullHitCooldownSec = 0;
    this.vehicleMudSplashCooldownSec = 0;
    this.vehicleWasInMud = false;
    this.skunkHissCooldownSec = 0;
    this.cachedChurchWaveNum = -1;
    this.cachedChurchWaveSec = -1;
    this.cachedFortPromptId = "";
    this.cachedFortPromptCost = -1;
    this.cachedFortRepairPromptId = "";
    this.baitLure.active = false;
    this.baitLure.ttlSec = 0;
    this.baitLure.maxTtlSec = BAIT_LURE_DURATION_SEC;
    this.repairSkillCheck.active = false;
    this.repairSkillCheck.cursor = 0;
    this.repairSkillCheck.hits = 0;
    this.repairSkillCheck.failedFlashSec = 0;
    this.repairSkillCheck.successFlashSec = 0;
    this.nukerTellEmittedIds.clear();
    this.grenadeBouncedIds.clear();
    this.squadmates = [];
    this.activePing = null;
    this.phaseBanner = null;
    this.sludgeSeed = {
      x: this.world.sludgeSeedSpawn.x,
      y: this.world.sludgeSeedSpawn.y,
      z: this.world.sludgeSeedSpawn.z,
      collected: false,
      consumedForRevive: false,
    };
    this.spareParts = 0;
    this.extractionReadyToBoard = false;
    this.extractionBoardElapsedSec = 0;
    this.playerDotRemainder = 0;
    this.lootedCrateIds.clear();
    this.vehicleRamCooldownByEnemyId.clear();
    this.pendingEvents.length = 0;
    this.resetInteractHold(true);
    this.debugHoldProgressOverride = null;

    const spec = CLASS_SPECS[this.classId];
    const spawnY = sampleTerrainHeight(this.world.playerSpawn.x, this.world.playerSpawn.z);
    this.syncEquippedSlotsScratch();
    const startWeapon = this.currentLoadout.primary;

    this.player = {
      x: this.world.playerSpawn.x,
      y: spawnY,
      z: this.world.playerSpawn.z,
      vy: 0,
      yaw: 0,
      pitch: 0,
      hp: spec.maxHp,
      maxHp: spec.maxHp,
      sludgeContamination: 0,
      inMud: false,
      inVehicle: false,
      activeWeapon: startWeapon,
      weaponSwapTimerSec: 0,
      weaponSwapDurationSec: 0,
      weaponSwapFrom: startWeapon,
      ammo: createInitialAmmo(),
      reloadingSec: 0,
      reloadDurationSec: 0,
      shotgunReloadPhase: "none",
      shotgunPhaseElapsedSec: 0,
      shotgunPhaseDurationSec: 0,
      shotgunShellsLoaded: 0,
      shotgunShellsTarget: 0,
      fireCooldownSec: 0,
      weaponCycleRatio: 0,
      meleeSwingSec: 0,
      meleeCooldownSec: 0,
      meleeSwingIndex: 0,
      meleeHitstopSec: 0,
      meleeStamina: MELEE_MAX_STAMINA,
      maxMeleeStamina: MELEE_MAX_STAMINA,
      meleeStaminaRegenDelaySec: 0,
      grenades: 3,
      maxGrenades: MAX_GRENADES,
      grenadeCooldownSec: 0,
      grenadeThrowTimerSec: 0,
      skillCooldownSec: 0,
      skillActiveSec: 0,
      skillCastTimerSec: 0,
      skillCastDurationSec: 0,
      adsBlend: 0,
      sprinting: false,
      recoilKick: 0,
      damageFlashSec: 0,
      hitMarkerSec: 0,
      hitMarkerCrit: false,
      hitMarkerKind: "hit",
      walkPhase: 0,
      screenBloodSec: 0,
      screenBloodIntensity: 0,
      screenBloodSeed: 0,
      hearts: PLAYER_MAX_HEARTS,
      maxHearts: PLAYER_MAX_HEARTS,
      downed: false,
      bleedoutSec: 0,
      cocooned: false,
      cocoonSec: 0,
      reviveProgress: 0,
      medkits: MEDKIT_STARTING_COUNT,
      maxMedkits: MEDKIT_MAX_CARRY,
      hasSludgeSeed: false,
      reviveGraceSec: 0,
      hitIndicator: {
        bearingDeg: 0,
        ttlSec: 0,
        intensity: 0,
      },
      loadout: { ...this.currentLoadout },
      equippedMelee: this.currentLoadout.melee,
      equippedThrowable: this.currentLoadout.throwable,
      crouching: false,
      dodgeSec: 0,
      dodgeCooldownSec: 0,
      dodgeDirX: 0,
      dodgeDirZ: 0,
      carryingFuelCanId: null,
      snaredByEnemyId: null,
      snareBreakHp: 0,
      aimTargetDistanceM: 0,
    };

    const vehicleKind = this.resolveActiveVehicleKind();
    const vSpec = VEHICLE_SPECS[vehicleKind];
    const maxArmor = Math.round(vSpec.baseArmor * spec.vehicleArmorMult);
    this.vehicle = {
      x: this.world.maverickSpawn.x,
      y: sampleTerrainHeight(this.world.maverickSpawn.x, this.world.maverickSpawn.z),
      z: this.world.maverickSpawn.z,
      yaw: this.world.maverickSpawn.yaw,
      turretYaw: this.world.maverickSpawn.yaw,
      turretPitch: 0,
      turretAimYaw: this.world.maverickSpawn.yaw,
      turretAimPitch: 0.08,
      speed: 0,
      steerAngle: 0,
      wheelSpin: 0,
      armor: maxArmor,
      maxArmor,
      fuel: VEHICLE_MAX_FUEL,
      maxFuel: VEHICLE_MAX_FUEL,
      inMud: false,
      mudDepth: 0,
      disabledSec: 0,
      empCooldownSec: 0,
      empFlashSec: 0,
      turretCooldownSec: 0,
      winchActive: false,
      winchAnchorId: null,
      winchTargetX: 0,
      winchTargetY: 0,
      winchTargetZ: 0,
      winchPullingGate: false,
      pitchTilt: 0,
      rollTilt: 0,
      ammoBoxCooldownSec: 0,
      hoodGoreLevel: 0,
      wheelSlip: 0,
      hornCooldownSec: 0,
      turretRecoilLeft: 0,
      turretRecoilRight: 0,
      braking: false,
      kind: vehicleKind,
      clingerCount: 0,
      healAuraSec: 0,
      boostSec: 0,
      wrecked: false,
    };
    this.applyVehicleTerrainAlignment(this.vehicle);

    this.fuelCans = this.world.fuelCanSpawns.map((fc) => ({
      id: fc.id,
      x: fc.x,
      y: this.getStaticBaseY(fc.id, fc.x, fc.z),
      z: fc.z,
      carried: false,
      consumed: false,
    }));

    this.enemies = [];
    this.nests = this.world.nestSpawns.map((n, index) => ({
      id: n.id,
      label: n.label,
      x: n.x,
      z: n.z,
      hp: NEST_MAX_HP,
      maxHp: NEST_MAX_HP,
      destroyed: false,
      hitFlashSec: 0,
      spawnTimerSec: 3.5 + index * 2.0,
      surgeSec: 0,
      collapseSec: 0,
    }));

    this.barrels = this.world.barrelSpawns.map((b) => ({
      id: b.id,
      x: b.x,
      z: b.z,
      exploded: false,
      respawnTimerSec: 0,
      ...(b.hubRespawnSec !== undefined ? { hubRespawnSec: b.hubRespawnSec } : {}),
    }));

    this.crates = this.world.crateSpawns.map((c) => ({
      id: c.id,
      x: c.x,
      z: c.z,
      available: true,
      respawnTimerSec: 0,
    }));

    this.fortifications = this.world.fortificationSlots.map((slot) => {
      const maxHp = FORTIFICATION_MAX_HP[slot.kind];
      const maxAmmo = FORTIFICATION_MAX_AMMO[slot.kind];
      return {
        id: slot.id,
        label: slot.label,
        kind: slot.kind,
        x: slot.x,
        z: slot.z,
        yaw: slot.yaw,
        cost: slot.cost,
        built: false,
        hp: maxHp,
        maxHp,
        activeSec: 0,
        fireCooldownSec: 0,
        turretYaw: slot.yaw,
        flashSec: 0,
        ammo: maxAmmo,
        maxAmmo,
        heat: 0,
        overheatedSec: 0,
      };
    });

    this.rangeTargets = this.world.hubRangeTargets.map((target) => ({
      id: target.id,
      x: target.x,
      z: target.z,
      yaw: target.yaw,
      knockedDown: false,
      popUpTimerSec: 0,
      hitFlashSec: 0,
      tiltRad: 0,
      lastHitHeadshot: false,
    }));

    this.projectiles = [];
    this.tracers = [];
    this.explosions = [];
    this.bloodBursts = [];
    this.bloodDecals = [];
    this.acidPuddles = [];
    this.sludgeEruptions = [];
    this.groundFirePatches = [];
    this.bulletImpacts = [];
    this.killFeed = [];
    this.droneRepairBeam.active = false;
    this.droneRepairBeam.fromX = 0;
    this.droneRepairBeam.fromY = 0;
    this.droneRepairBeam.fromZ = 0;
    this.droneRepairBeam.toX = 0;
    this.droneRepairBeam.toY = 0;
    this.droneRepairBeam.toZ = 0;
    this.medicHealDome.active = false;
    this.medicHealDome.x = 0;
    this.medicHealDome.z = 0;
    this.medicHealDome.radius = MEDIC_HEAL_DOME_RADIUS;
    this.medicHealDome.remainingSec = 0;
    this.medicHealDome.maxDurationSec = MEDIC_HEAL_DOME_DURATION_SEC;
    this.bossChargeLane.active = false;
    this.bossChargeLane.originX = 0;
    this.bossChargeLane.originZ = 0;
    this.bossChargeLane.dirX = 0;
    this.bossChargeLane.dirZ = 1;
    this.bossChargeLane.length = BOSS_CHARGE_LANE_LENGTH;
    this.bossChargeLane.width = BOSS_CHARGE_LANE_WIDTH;
    this.bossChargeLane.progress = 0;

    this.drone = {
      active: false,
      x: this.player.x,
      y: this.player.y + 2.8,
      z: this.player.z,
      yaw: 0,
      remainingSec: 0,
      fireCooldownSec: 0,
      beamTargetX: 0,
      beamTargetY: 0,
      beamTargetZ: 0,
      beamFlashSec: 0,
    };

    this.barricade = {
      active: false,
      x: 0,
      z: 0,
      yaw: 0,
      remainingSec: 0,
    };

    this.stats = {
      kills: 0,
      crits: 0,
      roadkills: 0,
      meleeKills: 0,
      damageTaken: 0,
      elapsedSec: 0,
    };
  }

  private applyVehicleTerrainAlignment(v: VehicleSimState): void {
    const susp = sampleVehicleTerrainSuspension(v.x, v.z, v.yaw, this.suspensionScratch);
    v.y = susp.avgY;
    v.pitchTilt = susp.terrainPitch;
    v.rollTilt = susp.terrainRoll;
    this.vehicleGroundedSettled = false;
  }

  private applyClassAttributes(): void {
    const spec = CLASS_SPECS[this.classId];
    this.player.maxHp = spec.maxHp;
    this.player.hp = spec.maxHp;
    const vSpec = VEHICLE_SPECS[this.vehicle.kind];
    const maxArmor = Math.round(vSpec.baseArmor * spec.vehicleArmorMult);
    this.vehicle.maxArmor = maxArmor;
    this.vehicle.armor = maxArmor;
  }

  private nextRandom(): number {
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) >>> 0;
    return this.rngState / 0x100000000;
  }

  private resolveDynamicCollisions(
    rawX: number,
    rawZ: number,
    radius: number,
    includeVehicle: boolean,
    includeBarrels: boolean,
    includeNests: boolean,
    hubContained = false,
    entityFootY?: number,
  ): CircleCollisionResult {
    const out = resolveCircleWorldCollisions(
      this.world,
      this.blastGateOpen,
      rawX,
      rawZ,
      radius,
      this.collisionScratch,
      hubContained,
      entityFootY,
    );
    let cx = out.x;
    let cz = out.z;
    let collided = out.collided;
    let dynamicPushed = false;

    if (includeBarrels) {
      for (const barrel of this.barrels) {
        if (barrel.exploded) continue;
        const res = resolveCircleVsCircle(
          cx,
          cz,
          radius,
          barrel.x,
          barrel.z,
          BARREL_COLLIDER_RADIUS,
          this.obstacleScratch,
        );
        if (res.collided) {
          cx = res.x;
          cz = res.z;
          collided = true;
          dynamicPushed = true;
        }
      }
    }

    if (includeNests) {
      for (const nest of this.nests) {
        if (nest.destroyed) continue;
        const res = resolveCircleVsCircle(
          cx,
          cz,
          radius,
          nest.x,
          nest.z,
          NEST_COLLIDER_RADIUS,
          this.obstacleScratch,
        );
        if (res.collided) {
          cx = res.x;
          cz = res.z;
          collided = true;
          dynamicPushed = true;
        }
      }
    }

    if (this.mode !== "hub") {
      for (const crate of this.crates) {
        if (!crate.available) continue;
        const res = resolveCircleVsObb(
          cx,
          cz,
          radius,
          crate.x,
          crate.z,
          0,
          CRATE_HALF_W,
          CRATE_HALF_D,
          this.obstacleScratch,
        );
        if (res.collided) {
          cx = res.x;
          cz = res.z;
          collided = true;
          dynamicPushed = true;
        }
      }
    }

    if (includeVehicle) {
      const res = resolveCircleVsObb(
        cx,
        cz,
        radius,
        this.vehicle.x,
        this.vehicle.z,
        this.vehicle.yaw,
        VEHICLE_OBB_HALF_W,
        VEHICLE_OBB_HALF_L,
        this.obstacleScratch,
      );
      if (res.collided) {
        cx = res.x;
        cz = res.z;
        collided = true;
        dynamicPushed = true;
      }
    }

    if (this.stage === "extraction" && this.mode === "playing") {
      const pad = this.world.extractionCenter;
      const spot = resolveCircleVsChopper(
        this.chopperSolidity,
        cx - pad.x,
        cz - pad.z,
        radius,
        this.obstacleScratch,
      );
      if (spot.collided) {
        cx = spot.x + pad.x;
        cz = spot.z + pad.z;
        collided = true;
        dynamicPushed = true;
      }
    }

    if (dynamicPushed) {
      const clamped = resolveCircleWorldCollisions(
        this.world,
        this.blastGateOpen,
        cx,
        cz,
        radius,
        this.collisionScratch,
        hubContained,
        entityFootY,
      );
      clamped.collided = true;
      return clamped;
    }

    out.x = cx;
    out.z = cz;
    out.collided = collided;
    return out;
  }

  private emit(event: SimEvent): void {
    this.pendingEvents.push(event);
  }

  private setRadio(speaker: string, text: string, durationSec: number, urgent = false): void {
    this.radio = { speaker, text, remainingSec: durationSec };
    this.emit(
      urgent
        ? { type: "radio-transmission", speaker, urgent: true }
        : { type: "radio-transmission", speaker },
    );
  }

  private setPhaseBanner(
    title: string,
    subtitle: string,
    durationSec = PHASE_BANNER_DURATION_SEC,
  ): void {
    this.phaseBanner = { title, subtitle, remainingSec: durationSec };
  }

  private tickAmbientTitleOrEnd(dt: number): void {
    for (const enemy of this.enemies) {
      if (enemy.alive) {
        enemy.walkPhase += dt * 2.2;
      }
    }
    this.tickVfxOnly(dt);
  }

  private tickTimersAndVfx(dt: number): void {
    this.cameraShake = Math.max(0, this.cameraShake - dt * 1.15);
    this.fireCarrySec =
      this.player.fireCooldownSec > 0 ? Math.max(0, dt - this.player.fireCooldownSec) : 0;
    this.player.fireCooldownSec = Math.max(0, this.player.fireCooldownSec - dt);
    this.player.reviveGraceSec = Math.max(0, (this.player.reviveGraceSec ?? 0) - dt);
    if (this.player.weaponSwapTimerSec > 0) {
      this.player.weaponSwapTimerSec = Math.max(0, this.player.weaponSwapTimerSec - dt);
      if (this.player.weaponSwapTimerSec === 0) {
        this.player.weaponSwapDurationSec = 0;
        this.player.weaponSwapFrom = this.player.activeWeapon;
      }
    }
    this.player.meleeSwingSec = Math.max(0, this.player.meleeSwingSec - dt);
    this.player.meleeCooldownSec = Math.max(0, this.player.meleeCooldownSec - dt);
    this.player.meleeHitstopSec = Math.max(0, (this.player.meleeHitstopSec ?? 0) - dt);
    if (this.player.meleeStaminaRegenDelaySec > 0) {
      this.player.meleeStaminaRegenDelaySec = Math.max(
        0,
        this.player.meleeStaminaRegenDelaySec - dt,
      );
    } else if (this.player.meleeStamina < this.player.maxMeleeStamina) {
      this.player.meleeStamina = Math.min(
        this.player.maxMeleeStamina,
        this.player.meleeStamina + MELEE_STAMINA_REGEN_PER_SEC * dt,
      );
    }
    this.player.grenadeCooldownSec = Math.max(0, this.player.grenadeCooldownSec - dt);
    this.player.grenadeThrowTimerSec = Math.max(0, this.player.grenadeThrowTimerSec - dt);
    this.player.dodgeSec = Math.max(0, this.player.dodgeSec - dt);
    this.player.dodgeCooldownSec = Math.max(0, this.player.dodgeCooldownSec - dt);
    this.player.skillCooldownSec = Math.max(0, this.player.skillCooldownSec - dt);
    this.player.skillActiveSec = Math.max(0, this.player.skillActiveSec - dt);
    this.player.skillCastTimerSec = Math.max(0, (this.player.skillCastTimerSec ?? 0) - dt);
    this.flamethrowerFirePatchCooldownSec = Math.max(0, this.flamethrowerFirePatchCooldownSec - dt);
    this.player.recoilKick = Math.max(0, this.player.recoilKick - dt * 5.2);
    this.player.damageFlashSec = Math.max(0, this.player.damageFlashSec - dt);
    this.player.hitMarkerSec = Math.max(0, this.player.hitMarkerSec - dt);
    this.repairSkillCheck.failedFlashSec = Math.max(0, this.repairSkillCheck.failedFlashSec - dt);
    this.repairSkillCheck.successFlashSec = Math.max(0, this.repairSkillCheck.successFlashSec - dt);
    this.vehicleClingerHullHitCooldownSec = Math.max(0, this.vehicleClingerHullHitCooldownSec - dt);
    this.vehicleMudSplashCooldownSec = Math.max(0, this.vehicleMudSplashCooldownSec - dt);
    this.skunkHissCooldownSec = Math.max(0, this.skunkHissCooldownSec - dt);
    this.vehicle.healAuraSec = Math.max(0, this.vehicle.healAuraSec - dt);
    this.vehicle.boostSec = Math.max(0, this.vehicle.boostSec - dt);
    if (this.player.screenBloodSec > 0) {
      const prevSec = this.player.screenBloodSec;
      this.player.screenBloodSec = Math.max(0, prevSec - dt);
      if (this.player.screenBloodSec <= 0) {
        this.player.screenBloodIntensity = 0;
      } else {
        this.player.screenBloodIntensity = clamp(
          this.player.screenBloodIntensity * (this.player.screenBloodSec / prevSec),
          0,
          1,
        );
      }
    } else if (this.player.screenBloodIntensity > 0) {
      this.player.screenBloodIntensity = Math.max(0, this.player.screenBloodIntensity - dt * 0.6);
    }

    if (this.vehicle.inMud && this.vehicle.mudDepth >= 0.25 && this.vehicle.hoodGoreLevel > 0) {
      this.vehicle.hoodGoreLevel = Math.max(
        0,
        this.vehicle.hoodGoreLevel - HOOD_GORE_MUD_WASH_PER_SEC * dt,
      );
    }

    this.vehicle.empCooldownSec = Math.max(0, this.vehicle.empCooldownSec - dt);
    this.vehicle.empFlashSec = Math.max(0, this.vehicle.empFlashSec - dt);
    this.turretCarrySec =
      this.vehicle.turretCooldownSec > 0 ? Math.max(0, dt - this.vehicle.turretCooldownSec) : 0;
    this.vehicle.turretCooldownSec = Math.max(0, this.vehicle.turretCooldownSec - dt);
    this.vehicle.turretRecoilLeft = Math.max(
      0,
      this.vehicle.turretRecoilLeft - dt / TURRET_RECOIL_DECAY_SEC,
    );
    this.vehicle.turretRecoilRight = Math.max(
      0,
      this.vehicle.turretRecoilRight - dt / TURRET_RECOIL_DECAY_SEC,
    );
    this.vehicle.ammoBoxCooldownSec = Math.max(0, this.vehicle.ammoBoxCooldownSec - dt);
    this.vehicle.hornCooldownSec = Math.max(0, this.vehicle.hornCooldownSec - dt);
    this.dryFireCooldownSec = Math.max(0, this.dryFireCooldownSec - dt);

    if (this.player.hitIndicator.ttlSec > 0) {
      this.player.hitIndicator.ttlSec = Math.max(0, this.player.hitIndicator.ttlSec - dt);
      this.player.hitIndicator.intensity =
        this.player.hitIndicator.ttlSec > 0
          ? clamp(this.player.hitIndicator.ttlSec / HIT_INDICATOR_DURATION_SEC, 0, 1)
          : 0;
    }

    // Gentle electric-cyan overheal decay above maxHp (zero passive regen below maxHp!)
    if (this.mode === "playing" && !this.player.downed && this.player.hp > this.player.maxHp) {
      this.player.hp = Math.max(
        this.player.maxHp,
        this.player.hp - PLAYER_OVERHEAL_DECAY_PER_SEC * dt,
      );
    }

    if (this.phaseBanner) {
      this.phaseBanner.remainingSec -= dt;
      if (this.phaseBanner.remainingSec <= 0) {
        this.phaseBanner = null;
      }
    }

    if (!this.blastGateOpen && !this.vehicle.winchPullingGate && this.blastGatePullSec > 0) {
      this.blastGatePullSec = Math.max(0, this.blastGatePullSec - dt * 0.35);
    }

    if (this.vehicle.disabledSec > 0) {
      this.vehicle.disabledSec = Math.max(0, this.vehicle.disabledSec - dt);
      if (this.vehicle.disabledSec === 0) {
        this.vehicle.wrecked = false;
        this.vehicle.armor = Math.round(this.vehicle.maxArmor * 0.45);
        const vName = VEHICLE_SPECS[this.vehicle.kind].shortName;
        this.setRadio(vName, `Emergency repair complete! ${vName} back online.`, 4.0);
      }
    }

    if (this.player.reloadingSec > 0 || this.player.shotgunReloadPhase !== "none") {
      this.stepReload(dt);
    }
    this.stepWeaponCycle(dt);

    if (this.radio) {
      this.radio.remainingSec -= dt;
      if (this.radio.remainingSec <= 0) {
        this.radio = null;
      }
    }

    for (const nest of this.nests) {
      nest.hitFlashSec = Math.max(0, nest.hitFlashSec - dt);
      if (nest.destroyed && nest.collapseSec > 0) {
        nest.collapseSec = Math.max(0, nest.collapseSec - dt);
      }
    }

    this.tickVfxOnly(dt);
  }

  private tickVfxOnly(dt: number): void {
    for (let i = this.tracers.length - 1; i >= 0; i -= 1) {
      const t = this.tracers[i];
      if (!t) continue;
      t.ttlSec -= dt;
      if (t.ttlSec <= 0) {
        this.tracers.splice(i, 1);
      }
    }
    for (let i = this.explosions.length - 1; i >= 0; i -= 1) {
      const e = this.explosions[i];
      if (!e) continue;
      e.ttlSec -= dt;
      if (e.ttlSec <= 0) {
        this.explosions.splice(i, 1);
      }
    }
    for (let i = this.bloodBursts.length - 1; i >= 0; i -= 1) {
      const b = this.bloodBursts[i];
      if (!b) continue;
      b.ttlSec -= dt;
      if (b.ttlSec <= 0) {
        this.bloodBursts.splice(i, 1);
      }
    }
    for (let i = this.bloodDecals.length - 1; i >= 0; i -= 1) {
      const d = this.bloodDecals[i];
      if (!d) continue;
      d.ageSec += dt;
      if (d.ageSec >= d.maxAgeSec) {
        this.bloodDecals.splice(i, 1);
      }
    }
    for (let i = this.acidPuddles.length - 1; i >= 0; i -= 1) {
      const puddle = this.acidPuddles[i];
      if (!puddle) continue;
      puddle.ttlSec -= dt;
      if (puddle.ttlSec <= 0) {
        this.acidPuddles.splice(i, 1);
      }
    }
    for (let i = this.sludgeEruptions.length - 1; i >= 0; i -= 1) {
      const er = this.sludgeEruptions[i];
      if (!er) continue;
      er.ttlSec -= dt;
      if (er.ttlSec <= 0) {
        this.sludgeEruptions.splice(i, 1);
      }
    }
    for (let i = this.groundFirePatches.length - 1; i >= 0; i -= 1) {
      const patch = this.groundFirePatches[i];
      if (!patch) continue;
      patch.ttlSec -= dt;
      if (patch.ttlSec <= 0) {
        this.groundFirePatches.splice(i, 1);
      }
    }
    for (let i = this.bulletImpacts.length - 1; i >= 0; i -= 1) {
      const imp = this.bulletImpacts[i];
      if (!imp) continue;
      imp.ttlSec -= dt;
      if (imp.ttlSec <= 0) {
        this.bulletImpacts.splice(i, 1);
      }
    }
    for (let i = this.killFeed.length - 1; i >= 0; i -= 1) {
      const entry = this.killFeed[i];
      if (!entry) continue;
      entry.ttlSec -= dt;
      if (entry.ttlSec <= 0) {
        this.killFeed.splice(i, 1);
      }
    }
  }

  private stepRangeTargets(dt: number): void {
    const knockedTilt = Math.PI * 0.48;
    for (const target of this.rangeTargets) {
      target.hitFlashSec = Math.max(0, target.hitFlashSec - dt);
      if (target.knockedDown) {
        target.popUpTimerSec -= dt;
        target.tiltRad += (knockedTilt - target.tiltRad) * Math.min(1, dt * 16);
        if (target.popUpTimerSec <= 0) {
          target.knockedDown = false;
          target.popUpTimerSec = 0;
          target.lastHitHeadshot = false;
        }
      } else if (target.tiltRad !== 0) {
        target.tiltRad += (0 - target.tiltRad) * Math.min(1, dt * 10);
        if (Math.abs(target.tiltRad) < 0.001) {
          target.tiltRad = 0;
        }
      }
    }
  }

  private stepHubBarrels(dt: number): void {
    for (const barrel of this.barrels) {
      if (barrel.exploded && barrel.respawnTimerSec > 0) {
        barrel.respawnTimerSec = Math.max(0, barrel.respawnTimerSec - dt);
        if (barrel.respawnTimerSec === 0) {
          barrel.exploded = false;
        }
      }
    }
  }

  private hitRangeTarget(target: RangeTargetState, headshot: boolean): void {
    if (target.knockedDown) {
      return;
    }
    target.knockedDown = true;
    target.popUpTimerSec = RANGE_TARGET_POPUP_SEC;
    target.hitFlashSec = 0.25;
    target.lastHitHeadshot = headshot;
    this.rangeHits += 1;
    if (headshot) {
      this.rangeHeadshots += 1;
    }
    this.rangeStreak += 1;
    this.player.hitMarkerSec = 0.16;
    this.player.hitMarkerCrit = headshot;
    this.player.hitMarkerKind = headshot ? "crit" : "hit";
    this.emit({ type: "range-target-hit", headshot, streak: this.rangeStreak });
  }

  private findActiveHubStation(): "barracks" | "locker" | "ammo" | null {
    if (this.mode !== "hub" || this.hubModal !== "none") {
      return null;
    }
    const px = this.player.x;
    const pz = this.player.z;
    const { barracks, locker, ammo } = this.world.hubStations;
    let dx = px - barracks.x;
    let dz = pz - barracks.z;
    if (dx * dx + dz * dz <= HUB_BARRACKS_RADIUS * HUB_BARRACKS_RADIUS) {
      return "barracks";
    }
    dx = px - locker.x;
    dz = pz - locker.z;
    if (dx * dx + dz * dz <= HUB_LOCKER_RADIUS * HUB_LOCKER_RADIUS) {
      return "locker";
    }
    dx = px - ammo.x;
    dz = pz - ammo.z;
    if (dx * dx + dz * dz <= HUB_AMMO_RADIUS * HUB_AMMO_RADIUS) {
      return "ammo";
    }
    return null;
  }

  private interactHubStation(station: "barracks" | "locker" | "ammo"): void {
    if (station === "barracks") {
      this.hubModal = "barracks";
      this.barracksFocusSection = "operation";
      this.emit({ type: "hub-interact", station: "barracks" });
      return;
    }
    if (station === "locker") {
      this.hubModal = "locker";
      this.emit({ type: "hub-interact", station: "locker" });
      return;
    }
    this.cancelReload();
    for (const weaponId of ALL_WEAPON_IDS) {
      const spec = WEAPON_SPECS[weaponId];
      const ammo = this.player.ammo[weaponId];
      ammo.mag = spec.magSize;
      ammo.reserve = spec.maxReserve;
    }
    this.player.grenades = this.player.maxGrenades;
    this.player.skillCooldownSec = 0;
    this.emit({ type: "hub-interact", station: "ammo" });
    this.setRadio("ARMORY", "All weapons, grenades, and tactical skill recharged!", 3.2);
  }

  private switchWeapon(nextWeapon: WeaponId): void {
    const prevWeapon = this.player.activeWeapon;
    if (nextWeapon === prevWeapon) {
      return;
    }
    const duration =
      nextWeapon === "flamethrower" ? FLAMETHROWER_SWAP_DURATION_SEC : WEAPON_SWAP_DURATION_SEC;
    this.player.weaponSwapFrom = prevWeapon;
    this.player.activeWeapon = nextWeapon;
    this.player.weaponSwapDurationSec = duration;
    this.player.weaponSwapTimerSec = duration;
    this.cancelReload();
    this.player.fireCooldownSec = Math.min(this.player.fireCooldownSec, 0.12);
    this.emit({ type: "weapon-swap", weapon: nextWeapon });
  }

  private isWeaponSwapBlockingFire(): boolean {
    return (
      this.player.weaponSwapTimerSec >
      this.player.weaponSwapDurationSec * WEAPON_SWAP_FIRE_BLOCK_RATIO
    );
  }

  // ============================================================================
  // On-Foot Controls, Firearms, Melee, Grenades & Skills
  // ============================================================================

  /**
   * Drops any hold-to-interact in progress, for example when the game is paused. The button has to
   * be pressed again to start a new one.
   */
  cancelInteract(): void {
    this.resetInteractHold(true);
    this.interactHoldConsumed = true;
  }

  private resetInteractHold(clearConsumed = false): void {
    this.interactHoldElapsedSec = 0;
    this.interactHoldKind = null;
    this.interactHoldTargetId = null;
    this.interactHoldRequiredSec = 0;
    this.repairSkillCheck.active = false;
    if (clearConsumed) {
      this.interactHoldConsumed = false;
      this.interactWasHeld = false;
    }
  }

  private getVehicleRepairHoldDurationSec(): number {
    return this.classId === "operator"
      ? HOLD_DURATION_REPAIR_VEHICLE_OPERATOR_SEC
      : HOLD_DURATION_REPAIR_VEHICLE_SEC;
  }

  private getPromptHoldDurationSec(prompt: ContextPrompt | null): number {
    if (!prompt) {
      return 0;
    }
    switch (prompt.kind) {
      case "supply-crate":
        return HOLD_DURATION_SUPPLY_CRATE_SEC;
      case "vehicle-ammo-box":
        return HOLD_DURATION_VEHICLE_AMMO_SEC;
      case "enter-vehicle":
        return HOLD_DURATION_ENTER_VEHICLE_SEC;
      case "exit-vehicle":
        return HOLD_DURATION_EXIT_VEHICLE_SEC;
      case "repair-vehicle":
        return this.getVehicleRepairHoldDurationSec();
      case "build-fortification":
        return HOLD_DURATION_BUILD_FORT_SEC;
      case "repair-fortification":
        return HOLD_DURATION_REPAIR_FORT_SEC;
      case "revive-squadmate":
        return PLAYER_REVIVE_HOLD_SEC;
      case "pickup-sludge-seed":
        return HOLD_DURATION_SLUDGE_SEED_SEC;
      case "pickup-fuel-can":
        return HOLD_DURATION_FUEL_CAN_PICKUP_SEC;
      case "refuel-vehicle":
        return HOLD_DURATION_FUEL_CAN_POUR_SEC;
      case "hub-ammo":
        return HOLD_DURATION_HUB_AMMO_SEC;
      default:
        return 0;
    }
  }

  private resolveActiveHoldTarget(): {
    readonly kind: ContextPromptKind;
    readonly targetId: string;
    readonly durationSec: number;
    readonly crate: SupplyCrateSimState | null;
    readonly fort: FortificationSlotState | null;
    readonly fuelCan: FuelCanSimState | null;
    readonly squadmateIndex: number;
  } | null {
    const out = this.holdTargetScratch;
    out.kind = null;
    out.targetId = null;
    out.durationSec = 0;
    out.crate = null;
    out.fort = null;
    out.fuelCan = null;
    out.squadmateIndex = -1;

    type ResolvedHoldTarget = {
      readonly kind: ContextPromptKind;
      readonly targetId: string;
      readonly durationSec: number;
      readonly crate: SupplyCrateSimState | null;
      readonly fort: FortificationSlotState | null;
      readonly fuelCan: FuelCanSimState | null;
      readonly squadmateIndex: number;
    };

    if (this.mode === "hub") {
      if (this.hubModal !== "none") {
        return null;
      }
      if (this.findActiveHubStation() === "ammo") {
        out.kind = "hub-ammo";
        out.targetId = "hub-ammo";
        out.durationSec = HOLD_DURATION_HUB_AMMO_SEC;
        return out as ResolvedHoldTarget;
      }
      return null;
    }

    if (this.mode !== "playing" || this.player.downed) {
      return null;
    }

    if (this.player.inVehicle) {
      out.kind = "exit-vehicle";
      out.targetId = "maverick-exit";
      out.durationSec = HOLD_DURATION_EXIT_VEHICLE_SEC;
      return out as ResolvedHoldTarget;
    }

    // Unified on-foot priority (matches computeContextPrompt 1:1):
    // revive > sludge-seed > fuel can pour > fuel can pickup > damaged/wrecked vehicle repair >
    // vehicle ammo box > enter vehicle > fortification repair/reload > fortification build > supply crate
    const downedMate = this.findNearbyDownedSquadmate(
      this.player.x,
      this.player.z,
      PLAYER_REVIVE_RADIUS,
    );
    if (downedMate) {
      out.kind = "revive-squadmate";
      out.targetId = `revive-mate-${String(downedMate.index)}`;
      out.durationSec = PLAYER_REVIVE_HOLD_SEC;
      out.squadmateIndex = downedMate.index;
      return out as ResolvedHoldTarget;
    }

    if (this.isNearSludgeSeed()) {
      out.kind = "pickup-sludge-seed";
      out.targetId = "sludge-seed";
      out.durationSec = HOLD_DURATION_SLUDGE_SEED_SEC;
      return out as ResolvedHoldTarget;
    }

    // Carrying Fuel Jerrycan near active vehicle -> refuel vehicle!
    if (this.canRefuelVehicle()) {
      out.kind = "refuel-vehicle";
      out.targetId = `refuel-${this.player.carryingFuelCanId ?? "can"}`;
      out.durationSec = HOLD_DURATION_FUEL_CAN_POUR_SEC;
      return out as ResolvedHoldTarget;
    }

    if (this.player.carryingFuelCanId === null) {
      const nearbyFuel = this.findNearbyFuelCan(
        this.player.x,
        this.player.z,
        FUEL_CAN_INTERACT_RADIUS,
      );
      if (nearbyFuel) {
        out.kind = "pickup-fuel-can";
        out.targetId = nearbyFuel.id;
        out.durationSec = HOLD_DURATION_FUEL_CAN_PICKUP_SEC;
        out.fuelCan = nearbyFuel;
        return out as ResolvedHoldTarget;
      }
    }

    if (this.canRepairVehicle()) {
      out.kind = "repair-vehicle";
      out.targetId = this.vehicle.disabledSec > 0 ? "maverick-repair" : "maverick-repair-damaged";
      out.durationSec = this.getVehicleRepairHoldDurationSec();
      return out as ResolvedHoldTarget;
    }

    if (this.vehicle.disabledSec <= 0) {
      if (this.canUseVehicleTailgateStation()) {
        out.kind = "vehicle-ammo-box";
        out.targetId = "maverick-ammo-box";
        out.durationSec = HOLD_DURATION_VEHICLE_AMMO_SEC;
        return out as ResolvedHoldTarget;
      }
      if (this.canBoardVehicle()) {
        out.kind = "enter-vehicle";
        out.targetId = "maverick-enter";
        out.durationSec = HOLD_DURATION_ENTER_VEHICLE_SEC;
        return out as ResolvedHoldTarget;
      }
    }

    const repairFort = this.findNearbyRepairableFortification(
      this.player.x,
      this.player.z,
      FORTIFICATION_BUILD_RADIUS,
    );
    if (repairFort) {
      out.kind = "repair-fortification";
      out.targetId = `repair-${repairFort.id}`;
      out.durationSec = HOLD_DURATION_REPAIR_FORT_SEC;
      out.fort = repairFort;
      return out as ResolvedHoldTarget;
    }

    const nearbyFort = this.findNearbyBuildableFortification(
      this.player.x,
      this.player.z,
      FORTIFICATION_BUILD_RADIUS,
    );
    if (nearbyFort) {
      out.kind = "build-fortification";
      out.targetId = nearbyFort.id;
      out.durationSec = HOLD_DURATION_BUILD_FORT_SEC;
      out.fort = nearbyFort;
      return out as ResolvedHoldTarget;
    }

    const nearbyCrate = this.findNearbyAvailableCrate(
      this.player.x,
      this.player.z,
      CRATE_INTERACT_RADIUS,
    );
    if (nearbyCrate) {
      out.kind = "supply-crate";
      out.targetId = nearbyCrate.id;
      out.durationSec = HOLD_DURATION_SUPPLY_CRATE_SEC;
      out.crate = nearbyCrate;
      return out as ResolvedHoldTarget;
    }

    return null;
  }

  /**
   * Unified Hold-to-Interact + Tap-to-Reload state machine.
   * Returns true if a mode-changing transition occurred (enter/exit vehicle or Hub modal open).
   */
  private stepInteractOrReload(
    dt: number,
    input: SimInputFrame,
    combatInterrupt: boolean,
  ): boolean {
    const held = Boolean(input.interactOrReloadHeld);

    if (combatInterrupt) {
      this.resetInteractHold(false);
      if (!held) {
        this.interactHoldConsumed = false;
      }
      this.interactWasHeld = held;
      return false;
    }

    const target = this.resolveActiveHoldTarget();
    if (target) {
      if (held && !this.interactHoldConsumed) {
        if (
          target.kind !== this.interactHoldKind ||
          target.targetId !== this.interactHoldTargetId
        ) {
          this.interactHoldElapsedSec = 0;
        }
        this.interactHoldKind = target.kind;
        this.interactHoldTargetId = target.targetId;
        this.interactHoldRequiredSec = target.durationSec;
        this.interactHoldElapsedSec += dt;

        if (target.kind === "revive-squadmate" && target.squadmateIndex >= 0) {
          const mate = this.squadmates[target.squadmateIndex];
          if (mate?.downed) {
            mate.reviveProgress = clamp(
              this.interactHoldElapsedSec / Math.max(0.01, target.durationSec),
              0,
              1,
            );
          }
        }

        if (target.kind === "repair-vehicle") {
          if (!this.repairSkillCheck.active) {
            this.repairSkillCheck.active = true;
            this.repairSkillCheck.cursor = 0;
            this.repairSkillCheck.hits = 0;
            const isOp = this.classId === "operator";
            this.repairSkillCheck.zoneStart = isOp ? 0.38 : 0.42;
            this.repairSkillCheck.zoneEnd = isOp ? 0.66 : 0.62;
          }
          this.repairSkillCheck.cursor =
            (this.repairSkillCheck.cursor + this.repairSkillCheck.speed * dt) % 1;
          if (input.skillCheckTapPressed) {
            this.triggerRepairSkillCheck();
          }
        } else if (this.repairSkillCheck.active) {
          this.repairSkillCheck.active = false;
        }

        if (this.interactHoldElapsedSec >= target.durationSec) {
          const completedKind = target.kind;
          const completedCrate = target.crate;
          const completedFort = target.fort;
          const completedFuelCan = target.fuelCan;
          const completedSquadIdx = target.squadmateIndex;
          const skillCheckHits = this.repairSkillCheck.hits;
          this.resetInteractHold(false);
          this.interactHoldConsumed = true;
          this.interactWasHeld = held;

          switch (completedKind) {
            case "hub-ammo":
              this.interactHubStation("ammo");
              return false;
            case "revive-squadmate": {
              const mate = this.squadmates[completedSquadIdx];
              if (mate?.downed) {
                mate.downed = false;
                mate.cocooned = false;
                mate.cocoonRespawnSec = 0;
                mate.bleedoutSec = 0;
                mate.reviveProgress = 0;
                mate.hp = Math.round(mate.maxHp * 0.8);
                this.playerRevives += 1;
                this.emit({ type: "player-revived", selfRevive: false });
                this.setRadio(
                  mate.mercName.toUpperCase(),
                  "Thanks for the pickup! Back in action!",
                  3.2,
                );
              }
              return false;
            }
            case "pickup-sludge-seed":
              this.pickupSludgeSeed();
              return false;
            case "pickup-fuel-can":
              if (completedFuelCan && !completedFuelCan.consumed && !completedFuelCan.carried) {
                completedFuelCan.carried = true;
                this.player.carryingFuelCanId = completedFuelCan.id;
                this.emit({ type: "pickup-crate" });
              }
              return false;
            case "refuel-vehicle":
              this.pourCarriedFuelCanIntoVehicle();
              return false;
            case "repair-vehicle": {
              const wasWrecked = this.vehicle.disabledSec > 0 || this.vehicle.wrecked;
              this.vehicle.disabledSec = 0;
              this.vehicle.wrecked = false;
              const vName = VEHICLE_SPECS[this.vehicle.kind].shortName;
              if (wasWrecked) {
                if (skillCheckHits > 0) {
                  // A good skill check does the work of a spare part without using it up
                  this.vehicle.armor =
                    this.spareParts >= 1
                      ? this.vehicle.maxArmor
                      : Math.max(this.vehicle.armor, Math.round(this.vehicle.maxArmor * 0.9));
                } else if (this.spareParts >= 1) {
                  this.spareParts -= 1;
                  this.vehicle.armor = this.vehicle.maxArmor;
                } else {
                  this.vehicle.armor = Math.max(
                    this.vehicle.armor,
                    Math.round(this.vehicle.maxArmor * 0.65),
                  );
                }
              } else {
                this.vehicle.armor = Math.min(
                  this.vehicle.maxArmor,
                  Math.max(
                    this.vehicle.armor + Math.round(this.vehicle.maxArmor * 0.35),
                    Math.round(this.vehicle.maxArmor * 0.85),
                  ),
                );
              }
              this.repairSkillCheck.hits = 0;
              this.emit({ type: "pickup-crate" });
              this.setRadio(vName, "Field wrench patch complete! Armor restored.", 3.5);
              return false;
            }
            case "vehicle-ammo-box":
              this.tryGrabVehicleAmmoBox();
              return false;
            case "enter-vehicle":
              this.dropCarriedFuelCan();
              this.setInVehicle(true);
              this.emit({ type: "vehicle-toggle", entered: true });
              return true;
            case "exit-vehicle":
              this.setInVehicle(false);
              this.emit({ type: "vehicle-toggle", entered: false });
              return true;
            case "build-fortification":
              if (completedFort) {
                this.tryBuildFortification(completedFort);
              }
              return false;
            case "repair-fortification":
              if (completedFort) {
                this.repairFortification(completedFort);
              }
              return false;
            case "supply-crate":
              if (completedCrate) {
                this.collectCrate(completedCrate);
              }
              return false;
            default:
              return false;
          }
        }

        this.interactWasHeld = held;
        return false;
      }

      if (!held) {
        if (
          (this.interactWasHeld || input.interactOrReloadPressed) &&
          !this.interactHoldConsumed &&
          this.interactHoldElapsedSec < INTERACT_TAP_RELOAD_MAX_SEC &&
          !this.player.inVehicle
        ) {
          this.tryStartReload();
        }
        this.resetInteractHold(true);
        return false;
      }

      // Held while already consumed: wait for release latch
      this.interactHoldElapsedSec = 0;
      this.interactHoldKind = null;
      this.interactHoldTargetId = null;
      this.interactHoldRequiredSec = 0;
      this.interactWasHeld = held;
      return false;
    }

    // No hold-eligible target active
    this.resetInteractHold(false);
    if (!held) {
      this.interactHoldConsumed = false;
    }
    if (input.interactOrReloadPressed && !this.player.inVehicle) {
      if (this.mode === "hub") {
        const hubStation = this.findActiveHubStation();
        if (hubStation === "barracks" || hubStation === "locker") {
          this.interactHubStation(hubStation);
          this.interactWasHeld = held;
          return true;
        }
      }
      this.tryStartReload();
    }
    this.interactWasHeld = held;
    return false;
  }

  private stepOnFootControl(dt: number, input: SimInputFrame): void {
    const aimDeltaYaw = Number.isFinite(input.aimDeltaYaw) ? input.aimDeltaYaw : 0;
    const aimDeltaPitch = Number.isFinite(input.aimDeltaPitch) ? input.aimDeltaPitch : 0;
    this.player.yaw = wrapAngleRad(this.player.yaw + aimDeltaYaw);
    this.player.pitch = clamp(this.player.pitch + aimDeltaPitch, -1.25, 1.25, 0);

    // Tactical Ping works even while downed or on-foot
    if (input.pingPressed) {
      this.triggerPingAtAim();
    }

    // Downed crawl & Sludge Seed self-revive state
    if (this.player.downed) {
      this.player.adsBlend = Math.max(0, this.player.adsBlend - dt * 10);
      this.player.sprinting = false;
      if (this.player.hasSludgeSeed && input.jumpPressed) {
        this.triggerSludgeSeedSelfRevive();
        this.stepUnmannedVehicle(dt);
        return;
      }

      if (this.player.cocooned) {
        this.player.vy = 0;
        this.stepUnmannedVehicle(dt);
        return;
      }

      const rawMoveY = Number.isFinite(input.moveY) ? input.moveY : 0;
      const rawMoveX = Number.isFinite(input.moveX) ? input.moveX : 0;
      const forwardInput = clamp(-rawMoveY, -1, 1, 0);
      const strafeInput = clamp(rawMoveX, -1, 1, 0);
      const moveLen = Math.hypot(forwardInput, strafeInput);
      const normForward = moveLen > 1 ? forwardInput / moveLen : forwardInput;
      const normStrafe = moveLen > 1 ? strafeInput / moveLen : strafeInput;
      const mud = sampleMudFactor(this.world, this.player.x, this.player.z);
      this.player.inMud = mud > 0.15;
      const crawlSpeed = PLAYER_DOWNED_CRAWL_SPEED * (1 - mud * 0.35);
      const sinY = Math.sin(this.player.yaw);
      const cosY = Math.cos(this.player.yaw);
      const vx = (sinY * normForward + cosY * normStrafe) * crawlSpeed;
      const vz = (cosY * normForward - sinY * normStrafe) * crawlSpeed;
      const resolved = this.resolveDynamicCollisions(
        this.player.x + vx * dt,
        this.player.z + vz * dt,
        PLAYER_RADIUS,
        true,
        true,
        true,
        false,
        this.player.y,
      );
      this.player.x = resolved.x;
      this.player.z = resolved.z;
      this.player.y = sampleTerrainHeight(this.player.x, this.player.z);
      this.player.vy = 0;
      this.stepUnmannedVehicle(dt);
      return;
    }

    // Carryable Medkit / Medpatch (overheal up to 150 HP!)
    if (input.medkitPressed) {
      this.useMedkit();
    }

    // Cycle unbuilt fortification kind at pad (Y / Q)
    if (input.cycleFortificationPressed && this.mode === "playing") {
      this.cycleNearbyFortificationKind();
    }

    // Crouch toggle
    if (input.crouchTogglePressed) {
      this.setCrouching(!this.player.crouching);
    }

    // Weapon switching (uses equipped 3-slot loadout!)
    let weaponSwapped = false;
    if (input.selectWeapon && input.selectWeapon !== this.player.activeWeapon) {
      this.dropCarriedFuelCan();
      this.switchWeapon(input.selectWeapon);
      weaponSwapped = true;
    } else if (input.cycleWeaponPressed) {
      this.dropCarriedFuelCan();
      const slots = this.getEquippedWeaponSlots();
      const currentIdx = slots.indexOf(this.player.activeWeapon);
      const nextWeapon = slots[(currentIdx + 1) % Math.max(1, slots.length)] ?? "assault-rifle";
      this.switchWeapon(nextWeapon);
      weaponSwapped = true;
    }

    if (!input.fireHeld) {
      this.reloadIgnoresHeldFire = false;
    } else if (input.interactOrReloadPressed && !weaponSwapped && this.tryStartReload()) {
      this.reloadIgnoresHeldFire = true;
    }

    // Unified Hold-to-Interact / Instant Hub Terminals / Tap-to-Reload
    const combatInterrupt =
      weaponSwapped ||
      input.fireHeld ||
      input.meleePressed ||
      input.grenadePressed ||
      input.skillPressed;
    if (this.stepInteractOrReload(dt, input, combatInterrupt)) {
      return;
    }

    // ADS & Sprint
    if (
      (input.fireHeld || input.meleePressed || input.grenadePressed) &&
      (this.player.reviveGraceSec ?? 0) < REVIVE_GRACE_SEC - REVIVE_GRACE_MIN_SEC
    ) {
      this.player.reviveGraceSec = 0;
    }
    const swapBlockingFire = this.isWeaponSwapBlockingFire();
    const targetAds =
      input.adsHeld &&
      this.player.reloadingSec <= 0 &&
      this.player.meleeSwingSec <= 0 &&
      // The gun is lowered while the left hand throws or casts, so the sights are not on the eye
      this.player.grenadeThrowTimerSec <= 0 &&
      (this.player.skillCastTimerSec ?? 0) <= 0 &&
      !swapBlockingFire
        ? 1
        : 0;
    this.player.adsBlend += (targetAds - this.player.adsBlend) * Math.min(1, dt * 10);
    if (Math.abs(targetAds - this.player.adsBlend) < 0.01) {
      this.player.adsBlend = targetAds;
    }

    const rawMoveY = Number.isFinite(input.moveY) ? input.moveY : 0;
    const rawMoveX = Number.isFinite(input.moveX) ? input.moveX : 0;
    const forwardInput = clamp(-rawMoveY, -1, 1, 0);
    const strafeInput = clamp(rawMoveX, -1, 1, 0);
    const moveMag = Math.hypot(forwardInput, strafeInput);
    const sinY = Math.sin(this.player.yaw);
    const cosY = Math.cos(this.player.yaw);

    // Combat Dodge (directional sidestep/backstep burst with brief i-frame)
    if (input.dodgePressed) {
      if (moveMag > 0.1) {
        const dodgeX = sinY * forwardInput + cosY * strafeInput;
        const dodgeZ = cosY * forwardInput - sinY * strafeInput;
        this.triggerDodge(dodgeX, dodgeZ);
      } else {
        this.triggerDodge();
      }
    }

    this.player.sprinting =
      input.sprintHeld &&
      !input.adsHeld &&
      !this.player.crouching &&
      this.player.dodgeSec <= 0 &&
      this.player.carryingFuelCanId === null &&
      this.player.reloadingSec <= 0 &&
      moveMag > 0.1 &&
      forwardInput > 0.1;

    // Movement & mud bogging (standing elevated on docks/boulders keeps boots out of the sludge)
    const preMoveTerrainY = sampleTerrainHeight(this.player.x, this.player.z);
    const elevatedAboveTerrain = this.player.y > preMoveTerrainY + 0.2;
    const mud = elevatedAboveTerrain
      ? 0
      : sampleMudFactor(this.world, this.player.x, this.player.z);
    this.player.inMud = mud > 0.15;
    if (this.player.inMud) {
      this.player.sludgeContamination = Math.min(100, this.player.sludgeContamination + dt * 8);
      if (this.player.sludgeContamination >= 75) {
        this.damagePlayer(dt * 3, false, undefined, undefined, true);
      }
    } else if (!this.isPlayerInAcidPuddle()) {
      this.player.sludgeContamination = Math.max(0, this.player.sludgeContamination - dt * 14);
    }

    let moveLen = Math.hypot(forwardInput, strafeInput);
    const normForward = moveLen > 1 ? forwardInput / moveLen : forwardInput;
    const normStrafe = moveLen > 1 ? strafeInput / moveLen : strafeInput;
    moveLen = Math.min(1, moveLen);

    // Snare vine root check (authoritative SNARE_DPS tick runs in stepEnemies)
    const isSnared = this.player.snaredByEnemyId !== null;
    if (isSnared) {
      const snareEnemy = this.enemies.find(
        (e) => e.id === this.player.snaredByEnemyId && e.alive && e.snareTargetPlayer,
      );
      if (!snareEnemy) {
        this.player.snaredByEnemyId = null;
        this.player.snareBreakHp = 0;
      }
    }

    let vx: number;
    let vz: number;
    if (this.player.snaredByEnemyId !== null) {
      vx = 0;
      vz = 0;
    } else if (this.player.dodgeSec > 0) {
      vx = this.player.dodgeDirX * DODGE_SPEED;
      vz = this.player.dodgeDirZ * DODGE_SPEED;
    } else {
      const baseSpeed =
        this.player.adsBlend > 0.4
          ? ADS_SPEED
          : this.player.crouching
            ? WALK_SPEED * 0.62
            : this.player.sprinting
              ? SPRINT_SPEED
              : WALK_SPEED;
      const carryMult = this.player.carryingFuelCanId !== null ? 0.85 : 1;
      const speed = baseSpeed * carryMult * (1 - mud * 0.45);
      vx = (sinY * normForward + cosY * normStrafe) * speed;
      vz = (cosY * normForward - sinY * normStrafe) * speed;
    }
    const prevX = this.player.x;
    const prevZ = this.player.z;
    const resolved = this.resolveDynamicCollisions(
      this.player.x + vx * dt,
      this.player.z + vz * dt,
      PLAYER_RADIUS,
      true,
      true,
      true,
      this.mode === "hub",
      this.player.y,
    );
    this.player.x = resolved.x;
    this.player.z = resolved.z;
    const boss = this.findLivingBoss();
    if (boss) {
      this.stopPlayerAtBoss(boss);
    }
    const movedM = Math.hypot(this.player.x - prevX, this.player.z - prevZ);
    this.syncCarriedFuelCanPose();

    if (this.player.activeWeapon === "mk110-sniper" && this.player.adsBlend > 0.35) {
      this.updateSniperRangefinder();
    }

    if (this.interactHoldKind !== null && !this.resolveActiveHoldTarget()) {
      this.resetInteractHold(false);
    }

    const terrainY = sampleTerrainHeight(this.player.x, this.player.z);
    const groundY = sampleSupportHeight(
      this.world,
      this.blastGateOpen,
      this.player.x,
      this.player.z,
      this.player.y,
      PLAYER_RADIUS,
    );
    const wasAirborne = this.player.vy !== 0;
    const onGround = !wasAirborne && this.player.y <= groundY + 0.05;

    if (moveLen > 0.08 && onGround && this.player.dodgeSec <= 0) {
      // Steps follow the ground actually covered, so mud, crouching and walls slow the cadence too
      const gait: FootstepGait = this.player.sprinting
        ? "sprint"
        : this.player.crouching
          ? "crouch"
          : "walk";
      const strideM =
        gait === "sprint"
          ? FOOTSTEP_STRIDE_SPRINT_M
          : gait === "crouch"
            ? FOOTSTEP_STRIDE_CROUCH_M
            : FOOTSTEP_STRIDE_WALK_M;
      this.player.walkPhase += (Math.min(movedM, SPRINT_SPEED * dt) / strideM) * Math.PI;
      const footstepCycle = Math.floor(this.player.walkPhase / Math.PI);
      if (footstepCycle > this.lastFootstepCycle) {
        this.lastFootstepCycle = footstepCycle;
        this.emit({ type: "footstep", surface: this.samplePlayerFootSurface(), gait });
      }
    }

    // Jump & 3D terrain / walkable-surface vertical physics
    if (input.jumpPressed && onGround) {
      this.player.vy = JUMP_IMPULSE;
      this.emit({ type: "player-jump" });
    }
    if (this.player.vy !== 0 || this.player.y > groundY + 0.35) {
      this.player.y += this.player.vy * dt;
      this.player.vy -= GRAVITY * dt;
      if (this.player.vy <= 0 && this.player.y <= groundY) {
        const fallSpeed = -this.player.vy;
        this.player.y = groundY;
        this.player.vy = 0;
        if (fallSpeed >= LANDING_MIN_FALL_SPEED) {
          this.emit({
            type: "player-land",
            impact: Math.min(1, fallSpeed / LANDING_FULL_FALL_SPEED),
            surface: this.samplePlayerFootSurface(),
          });
        }
      } else if (this.player.y < terrainY) {
        this.player.y = terrainY;
        if (this.player.vy < 0) {
          this.player.vy = 0;
        }
      }
    } else {
      this.player.y = groundY;
      this.player.vy = 0;
    }

    // Quick Melee (Wonderboy Bat / Tachibana Katana / Heavy Fire Axe)
    if (input.meleePressed && this.player.meleeCooldownSec <= 0) {
      this.dropCarriedFuelCan();
      this.performMeleeSwing();
    }

    // Throwable (Frag / Molotov / Bait Grenade)
    if (
      input.grenadePressed &&
      !this.throwPending &&
      this.player.grenades > 0 &&
      this.player.grenadeCooldownSec <= 0
    ) {
      this.dropCarriedFuelCan();
      this.throwPending = true;
      this.player.grenadeCooldownSec = GRENADE_COOLDOWN_SEC;
      this.player.grenadeThrowTimerSec = GRENADE_THROW_ANIM_SEC;
      this.emit({ type: "grenade-throw", kind: this.player.equippedThrowable });
    } else if (this.throwPending) {
      if (this.player.grenadeThrowTimerSec <= 0) {
        this.cancelPendingThrow();
      } else if (
        this.player.grenadeThrowTimerSec <=
        GRENADE_THROW_ANIM_SEC - GRENADE_RELEASE_SEC + 1e-6
      ) {
        this.throwPending = false;
        this.releaseThrowable();
      }
    }

    // Class Tactical Skill
    if (input.skillPressed && this.player.skillCooldownSec <= 0) {
      this.activateClassSkill();
    }

    // Fire-to-interrupt shotgun shell-by-shell reload once at least 1 shell is in the tube
    if (
      input.fireHeld &&
      !this.reloadIgnoresHeldFire &&
      this.player.activeWeapon === "holo-shotgun" &&
      this.player.shotgunReloadPhase !== "none" &&
      this.player.ammo["holo-shotgun"].mag > 0 &&
      this.player.fireCooldownSec <= 0 &&
      this.player.meleeSwingSec <= 0 &&
      !swapBlockingFire
    ) {
      this.cancelReload();
    }

    // Firing Active Weapon
    if (
      input.fireHeld &&
      this.player.fireCooldownSec <= 0 &&
      this.player.reloadingSec <= 0 &&
      this.player.meleeSwingSec <= 0 &&
      !swapBlockingFire
    ) {
      this.dropCarriedFuelCan();
      do {
        this.fireActiveWeapon();
        const carry = Math.min(this.fireCarrySec, this.player.fireCooldownSec);
        this.player.fireCooldownSec -= carry;
        this.fireCarrySec -= carry;
        if (carry <= 0) break;
      } while (this.player.fireCooldownSec <= 0 && this.player.reloadingSec <= 0);
    }

    // Idle unmanned vehicle coasting, leveling & steering recenter
    this.stepUnmannedVehicle(dt);
  }

  private samplePlayerFootSurface(): FootstepSurface {
    return sampleFootstepSurface(this.world, this.player.x, this.player.z, this.player.y);
  }

  private stepUnmannedVehicle(dt: number): void {
    const v = this.vehicle;
    v.braking = false;
    if (Math.abs(v.speed) > 0.05) {
      this.vehicleGroundedSettled = false;
      const nx = v.x + Math.sin(v.yaw) * v.speed * dt;
      const nz = v.z + Math.cos(v.yaw) * v.speed * dt;
      const safetyDist = VEHICLE_OBB_HALF_L + PLAYER_RADIUS + 0.35;
      const curDx = this.player.x - v.x;
      const curDz = this.player.z - v.z;
      const nextDx = this.player.x - nx;
      const nextDz = this.player.z - nz;
      const curDistSq = curDx * curDx + curDz * curDz;
      const nextDistSq = nextDx * nextDx + nextDz * nextDz;
      if (nextDistSq < safetyDist * safetyDist && nextDistSq < curDistSq) {
        v.speed = 0;
      } else {
        const resolved = resolveCircleWorldCollisions(
          this.world,
          this.blastGateOpen,
          nx,
          nz,
          VEHICLE_RADIUS,
          this.collisionScratch,
        );
        v.x = resolved.x;
        v.z = resolved.z;
        v.wheelSpin += v.speed * dt * 1.4;
        if (resolved.collided) {
          v.speed = 0;
        } else {
          v.speed *= Math.max(0, 1 - dt * 4.5);
          if (Math.abs(v.speed) < 0.05) {
            v.speed = 0;
          }
        }
        const mud = sampleMudFactor(this.world, v.x, v.z);
        v.inMud = mud > 0.12;
        v.mudDepth += (mud - v.mudDepth) * Math.min(1, dt * 6);
      }
    } else if (v.speed !== 0) {
      v.speed = 0;
      this.vehicleGroundedSettled = false;
    }

    if (
      this.vehicleGroundedSettled &&
      v.speed === 0 &&
      v.steerAngle === 0 &&
      v.wheelSlip === 0 &&
      v.x === this.lastSettledVehX &&
      v.z === this.lastSettledVehZ &&
      v.yaw === this.lastSettledVehYaw
    ) {
      return;
    }

    const susp = sampleVehicleTerrainSuspension(v.x, v.z, v.yaw, this.suspensionScratch);
    v.y = susp.avgY;

    const alpha = Math.min(1, dt * 8);
    if (v.pitchTilt !== susp.terrainPitch) {
      v.pitchTilt += (susp.terrainPitch - v.pitchTilt) * alpha;
      if (Math.abs(v.pitchTilt - susp.terrainPitch) < 0.0005) {
        v.pitchTilt = susp.terrainPitch;
      }
    }
    if (v.rollTilt !== susp.terrainRoll) {
      v.rollTilt += (susp.terrainRoll - v.rollTilt) * alpha;
      if (Math.abs(v.rollTilt - susp.terrainRoll) < 0.0005) {
        v.rollTilt = susp.terrainRoll;
      }
    }
    if (v.steerAngle !== 0) {
      v.steerAngle += (0 - v.steerAngle) * alpha;
      if (Math.abs(v.steerAngle) < 0.0005) {
        v.steerAngle = 0;
      }
    }
    if (v.wheelSlip > 0) {
      v.wheelSlip = Math.max(0, v.wheelSlip - dt * 4.5);
    }

    if (
      v.speed === 0 &&
      v.pitchTilt === susp.terrainPitch &&
      v.rollTilt === susp.terrainRoll &&
      v.steerAngle === 0 &&
      v.wheelSlip === 0
    ) {
      this.vehicleGroundedSettled = true;
      this.lastSettledVehX = v.x;
      this.lastSettledVehZ = v.z;
      this.lastSettledVehYaw = v.yaw;
    }
  }

  private toVehicleLocal(px: number, pz: number): { readonly x: number; readonly z: number } {
    const dx = px - this.vehicle.x;
    const dz = pz - this.vehicle.z;
    const cosY = Math.cos(this.vehicle.yaw);
    const sinY = Math.sin(this.vehicle.yaw);
    this.vehicleLocalScratch.x = dx * cosY - dz * sinY;
    this.vehicleLocalScratch.z = dx * sinY + dz * cosY;
    return this.vehicleLocalScratch;
  }

  private isAtVehicleAmmoBox(): boolean {
    const local = this.toVehicleLocal(this.player.x, this.player.z);
    return (
      local.z >= -4.4 &&
      local.z <= -1.6 &&
      Math.abs(local.x) <= 1.85 &&
      Math.hypot(local.x, local.z + 2.35) <= VEHICLE_AMMO_BOX_INTERACT_RADIUS
    );
  }

  private canBoardVehicle(): boolean {
    const local = this.toVehicleLocal(this.player.x, this.player.z);
    const absX = Math.abs(local.x);
    if (local.z < -1.1 || local.z > 1.15 || absX < 1.05 || absX > 3.2) {
      return false;
    }
    const doorLocalX = Math.sign(local.x) * VEHICLE_OBB_HALF_W;
    const doorLocalZ = clamp(local.z, -0.75, 0.75);
    const cosY = Math.cos(this.vehicle.yaw);
    const sinY = Math.sin(this.vehicle.yaw);
    const doorWorldX = this.vehicle.x + doorLocalX * cosY + doorLocalZ * sinY;
    const doorWorldZ = this.vehicle.z - doorLocalX * sinY + doorLocalZ * cosY;
    const toDoorX = doorWorldX - this.player.x;
    const toDoorZ = doorWorldZ - this.player.z;
    const dist = Math.hypot(toDoorX, toDoorZ);
    if (dist < 1e-4) {
      return true;
    }
    const lookX = Math.sin(this.player.yaw);
    const lookZ = Math.cos(this.player.yaw);
    const dot = (toDoorX * lookX + toDoorZ * lookZ) / dist;
    return dot >= 0.45;
  }

  private findNearbyFuelCan(x: number, z: number, radius: number): FuelCanSimState | null {
    const rSq = radius * radius;
    let best: FuelCanSimState | null = null;
    let bestDistSq = rSq;
    for (const fc of this.fuelCans) {
      if (fc.consumed || fc.carried) continue;
      const dx = fc.x - x;
      const dz = fc.z - z;
      const dSq = dx * dx + dz * dz;
      if (dSq <= bestDistSq) {
        bestDistSq = dSq;
        best = fc;
      }
    }
    return best;
  }

  private canRefuelVehicle(): boolean {
    if (this.player.carryingFuelCanId === null || this.vehicle.fuel >= this.vehicle.maxFuel - 0.5) {
      return false;
    }
    const dist = Math.hypot(this.player.x - this.vehicle.x, this.player.z - this.vehicle.z);
    return dist <= VEHICLE_INTERACT_RADIUS;
  }

  private syncCarriedFuelCanPose(): void {
    if (this.player.carryingFuelCanId === null) {
      return;
    }
    for (const fc of this.fuelCans) {
      if (fc.id === this.player.carryingFuelCanId && fc.carried && !fc.consumed) {
        fc.x = this.player.x + Math.sin(this.player.yaw) * 0.7;
        fc.z = this.player.z + Math.cos(this.player.yaw) * 0.7;
        fc.y = this.player.y + 0.85;
        return;
      }
    }
  }

  private dropCarriedFuelCan(): void {
    if (this.player.carryingFuelCanId === null) {
      return;
    }
    for (const fc of this.fuelCans) {
      if (fc.id === this.player.carryingFuelCanId) {
        fc.carried = false;
        fc.x = this.player.x + Math.sin(this.player.yaw) * 0.9;
        fc.z = this.player.z + Math.cos(this.player.yaw) * 0.9;
        fc.y = sampleTerrainHeight(fc.x, fc.z);
        break;
      }
    }
    this.player.carryingFuelCanId = null;
  }

  private pourCarriedFuelCanIntoVehicle(): boolean {
    if (this.player.carryingFuelCanId === null) {
      return false;
    }
    const can = this.fuelCans.find((fc) => fc.id === this.player.carryingFuelCanId);
    if (!can || can.consumed) {
      this.player.carryingFuelCanId = null;
      return false;
    }
    can.carried = false;
    can.consumed = true;
    this.player.carryingFuelCanId = null;
    this.vehicle.fuel = Math.min(this.vehicle.maxFuel, this.vehicle.fuel + FUEL_CAN_REFUEL_AMOUNT);
    this.emit({ type: "vehicle-refuel" });
    const vName = VEHICLE_SPECS[this.vehicle.kind].shortName;
    this.setRadio(vName, `Poured Jerrycan: +${String(FUEL_CAN_REFUEL_AMOUNT)} Fuel restored!`, 3.4);
    return true;
  }

  private detonateFuelCan(can: FuelCanSimState): void {
    if (can.consumed || can.carried) {
      return;
    }
    can.consumed = true;
    const canY = sampleTerrainHeight(can.x, can.z) + 0.5;
    this.spawnGroundFirePatch(can.x, can.z, 2.5, 5.0);
    this.triggerAreaExplosion(can.x, canY, can.z, 6.5, 180, "barrel", "#FF6B1F", true, 18);
  }

  private updateSniperRangefinder(): void {
    const ox = this.player.x;
    const oy =
      this.player.y + (this.player.crouching ? PLAYER_EYE_HEIGHT - 0.52 : PLAYER_EYE_HEIGHT);
    const oz = this.player.z;
    const cosP = Math.cos(this.player.pitch);
    const dx = Math.sin(this.player.yaw) * cosP;
    const dy = -Math.sin(this.player.pitch);
    const dz = Math.cos(this.player.yaw) * cosP;
    let bestDist = WEAPON_SPECS["mk110-sniper"].range;
    const tDist = raycastTerrain(ox, oy, oz, dx, dy, dz, bestDist);
    if (tDist !== null && tDist < bestDist) {
      bestDist = tDist;
    }
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      const hit = rayVsCylinderHit(
        ox,
        oy,
        oz,
        dx,
        dy,
        dz,
        enemy.x,
        null,
        enemy.z,
        enemy.radius + 0.25,
        enemy.height,
        bestDist,
      );
      if (hit && hit.dist < bestDist) {
        bestDist = hit.dist;
      }
    }
    this.player.aimTargetDistanceM = bestDist;
  }

  private canRepairVehicle(): boolean {
    const isWrecked = this.vehicle.disabledSec > 0;
    // A repair already under way stays valid while skill-check bonuses push armor past the limit
    const isRepairing =
      this.interactHoldKind === "repair-vehicle" && this.interactHoldElapsedSec > 0;
    const isDamaged =
      !isWrecked && (isRepairing || this.vehicle.armor < this.vehicle.maxArmor * 0.75);
    if (!isWrecked && !isDamaged) {
      return false;
    }
    const distToVehicle = Math.hypot(
      this.player.x - this.vehicle.x,
      this.player.z - this.vehicle.z,
    );
    if (distToVehicle > VEHICLE_INTERACT_RADIUS) {
      return false;
    }
    const local = this.toVehicleLocal(this.player.x, this.player.z);
    if (isWrecked) {
      if (local.z < -1.2 || local.z > 4.0 || Math.abs(local.x) > 3.4) {
        return false;
      }
    } else {
      // Non-wrecked field repair is strictly at the front hood so side-door boarding never collides
      if (local.z <= 1.15 || local.z > 4.0 || Math.abs(local.x) > 2.4) {
        return false;
      }
    }
    if (distToVehicle < 1e-4) {
      return true;
    }
    const toCenterX = this.vehicle.x - this.player.x;
    const toCenterZ = this.vehicle.z - this.player.z;
    const lookX = Math.sin(this.player.yaw);
    const lookZ = Math.cos(this.player.yaw);
    const dotToCenter = (toCenterX * lookX + toCenterZ * lookZ) / distToVehicle;
    return dotToCenter >= -0.25;
  }

  private canUseVehicleTailgateStation(): boolean {
    if (!this.isAtVehicleAmmoBox() || this.vehicle.ammoBoxCooldownSec > 0) {
      return false;
    }
    if (this.vehicle.kind === "ambulance") {
      if (this.player.medkits < this.player.maxMedkits || this.player.hp < this.player.maxHp) {
        return true;
      }
    }
    return this.equippedWeaponNeedsAmmo();
  }

  private equippedWeaponNeedsAmmo(): boolean {
    const spec = WEAPON_SPECS[this.player.activeWeapon];
    const ammo = this.player.ammo[this.player.activeWeapon];
    return ammo.reserve < spec.maxReserve || ammo.mag < spec.magSize;
  }

  private tryGrabVehicleAmmoBox(): boolean {
    if (this.vehicle.ammoBoxCooldownSec > 0 || !this.canUseVehicleTailgateStation()) {
      return false;
    }
    if (
      this.vehicle.kind === "ambulance" &&
      (this.player.medkits < this.player.maxMedkits || this.player.hp < this.player.maxHp)
    ) {
      this.player.medkits = Math.min(this.player.maxMedkits, this.player.medkits + 1);
      this.player.hp = Math.max(this.player.hp, Math.min(this.player.maxHp, this.player.hp + 45));
      this.player.sludgeContamination = 0;
      this.vehicle.ammoBoxCooldownSec = VEHICLE_AMMO_BOX_COOLDOWN_SEC;
      this.emit({ type: "ambulance-heal-pulse", x: this.vehicle.x, z: this.vehicle.z });
      this.emit({ type: "pickup-crate" });
      this.setRadio(
        "AMBULANCE",
        "Rear Med-Station resupply: +1 Medkit & +45 HP restored (30s cooldown).",
        3.5,
      );
      return true;
    }
    const weaponId = this.player.activeWeapon;
    const spec = WEAPON_SPECS[weaponId];
    const ammo = this.player.ammo[weaponId];

    // Grant exactly one clip's worth (magSize) strictly for the currently equipped weapon
    let remainingGrant = spec.magSize;
    const addReserve = Math.min(remainingGrant, Math.max(0, spec.maxReserve - ammo.reserve));
    ammo.reserve += addReserve;
    remainingGrant -= addReserve;

    const addMag = Math.min(remainingGrant, Math.max(0, spec.magSize - ammo.mag));
    ammo.mag += addMag;

    const totalAdded = addReserve + addMag;
    if (totalAdded <= 0) {
      return false;
    }

    this.vehicle.ammoBoxCooldownSec = VEHICLE_AMMO_BOX_COOLDOWN_SEC;
    this.emit({ type: "pickup-crate" });
    this.setRadio(
      VEHICLE_SPECS[this.vehicle.kind].shortName,
      `Grabbed +${String(totalAdded)} ${spec.shortName} rounds from tailgate ammo box (30s cooldown).`,
      3.5,
    );
    return true;
  }

  private cancelReload(): void {
    this.player.reloadingSec = 0;
    this.player.reloadDurationSec = 0;
    this.player.shotgunReloadPhase = "none";
    this.player.shotgunPhaseElapsedSec = 0;
    this.player.shotgunPhaseDurationSec = 0;
    this.player.shotgunShellsLoaded = 0;
    this.player.shotgunShellsTarget = 0;
    this.reloadStageFlags = 0;
    this.cancelWeaponCycle();
  }

  private stepWeaponCycle(dt: number): void {
    if (this.weaponCycleWeapon === null) {
      return;
    }
    const wasWaiting = this.weaponCycleTimerSec > 0;
    this.weaponCycleTimerSec -= dt;
    if (this.weaponCycleTimerSec > 0) {
      return;
    }
    if (wasWaiting) {
      this.emit({ type: "weapon-cycle", weapon: this.weaponCycleWeapon });
    }
    const ratio = -this.weaponCycleTimerSec / WEAPON_CYCLE_DURATION_SEC;
    if (ratio >= 1) {
      this.cancelWeaponCycle();
    } else {
      this.player.weaponCycleRatio = ratio;
    }
  }

  private cancelWeaponCycle(): void {
    this.weaponCycleTimerSec = 0;
    this.weaponCycleWeapon = null;
    this.player.weaponCycleRatio = 0;
  }

  private tryStartReload(): boolean {
    const weapon = this.player.activeWeapon;
    const spec = WEAPON_SPECS[weapon];
    const ammo = this.player.ammo[weapon];
    if (
      this.player.reloadingSec > 0 ||
      this.player.shotgunReloadPhase !== "none" ||
      ammo.mag >= spec.magSize ||
      ammo.reserve <= 0
    ) {
      return false;
    }
    this.reloadStageFlags = 0;
    this.cancelWeaponCycle();
    const invMult =
      this.getWeaponRarityReloadMult(weapon) / CLASS_SPECS[this.classId].reloadSpeedMult;

    if (weapon === "holo-shotgun") {
      const shellsNeeded = Math.min(spec.magSize - ammo.mag, ammo.reserve);
      if (shellsNeeded <= 0) {
        return false;
      }
      const enterDur = SHOTGUN_RELOAD_ENTER_SEC * invMult;
      const shellDur = SHOTGUN_RELOAD_SHELL_SEC * invMult;
      const pumpDur = SHOTGUN_RELOAD_PUMP_SEC * invMult;
      const totalDur = enterDur + shellsNeeded * shellDur + pumpDur;
      this.player.shotgunReloadPhase = "enter";
      this.player.shotgunPhaseElapsedSec = 0;
      this.player.shotgunPhaseDurationSec = enterDur;
      this.player.shotgunShellsLoaded = 0;
      this.player.shotgunShellsTarget = shellsNeeded;
      this.player.reloadDurationSec = totalDur;
      this.player.reloadingSec = totalDur;
      this.emit({ type: "reload-start" });
      return true;
    }

    const duration = spec.reloadSec * invMult;
    this.player.reloadingSec = duration;
    this.player.reloadDurationSec = duration;
    this.emit({ type: "reload-start" });
    return true;
  }

  private stepReload(dt: number): void {
    const p = this.player;
    if (p.shotgunReloadPhase !== "none") {
      const spec = WEAPON_SPECS["holo-shotgun"];
      const ammo = p.ammo["holo-shotgun"];
      const invMult =
        this.getWeaponRarityReloadMult("holo-shotgun") / CLASS_SPECS[this.classId].reloadSpeedMult;
      const shellDur = SHOTGUN_RELOAD_SHELL_SEC * invMult;
      const pumpDur = SHOTGUN_RELOAD_PUMP_SEC * invMult;

      p.shotgunPhaseElapsedSec += dt;
      while (
        p.shotgunPhaseDurationSec > 0 &&
        p.shotgunPhaseElapsedSec >= p.shotgunPhaseDurationSec
      ) {
        const overflow = p.shotgunPhaseElapsedSec - p.shotgunPhaseDurationSec;
        if (p.shotgunReloadPhase === "enter") {
          p.shotgunReloadPhase = "shell";
          p.shotgunPhaseElapsedSec = overflow;
          p.shotgunPhaseDurationSec = shellDur;
        } else if (p.shotgunReloadPhase === "shell") {
          if (ammo.mag < spec.magSize && ammo.reserve > 0) {
            ammo.mag += 1;
            ammo.reserve -= 1;
            p.shotgunShellsLoaded += 1;
            this.emit({ type: "reload-shell" });
          }
          if (
            p.shotgunShellsLoaded < p.shotgunShellsTarget &&
            ammo.mag < spec.magSize &&
            ammo.reserve > 0
          ) {
            p.shotgunPhaseElapsedSec = overflow;
            p.shotgunPhaseDurationSec = shellDur;
          } else {
            p.shotgunReloadPhase = "pump";
            p.shotgunPhaseElapsedSec = overflow;
            p.shotgunPhaseDurationSec = pumpDur;
            this.emit({ type: "reload-stage", weapon: "holo-shotgun", stage: "pump-rack" });
          }
        } else {
          this.cancelReload();
          return;
        }
      }

      if (p.shotgunReloadPhase === "enter") {
        const enterRem = Math.max(0, p.shotgunPhaseDurationSec - p.shotgunPhaseElapsedSec);
        p.reloadingSec = enterRem + p.shotgunShellsTarget * shellDur + pumpDur;
      } else if (p.shotgunReloadPhase === "shell") {
        const currentShellRem = Math.max(0, p.shotgunPhaseDurationSec - p.shotgunPhaseElapsedSec);
        const remainingFullShells = Math.max(0, p.shotgunShellsTarget - p.shotgunShellsLoaded - 1);
        p.reloadingSec = currentShellRem + remainingFullShells * shellDur + pumpDur;
      } else {
        p.reloadingSec = Math.max(0, p.shotgunPhaseDurationSec - p.shotgunPhaseElapsedSec);
      }
      return;
    }

    if (p.reloadingSec > 0) {
      p.reloadingSec = Math.max(0, p.reloadingSec - dt);
      const progress = p.reloadDurationSec > 0 ? 1 - p.reloadingSec / p.reloadDurationSec : 1;
      if (
        p.activeWeapon === "assault-rifle" ||
        p.activeWeapon === "keris-smg" ||
        p.activeWeapon === "mk110-sniper" ||
        p.activeWeapon === "casull-revolver" ||
        p.activeWeapon === "thumper-gl"
      ) {
        const magOutProgress = p.activeWeapon === "assault-rifle" ? 0.34 : 0.2;
        if (progress >= magOutProgress && (this.reloadStageFlags & 1) === 0) {
          this.reloadStageFlags |= 1;
          this.emit({ type: "reload-stage", weapon: p.activeWeapon, stage: "mag-out" });
        }
        if (progress >= 0.58 && (this.reloadStageFlags & 2) === 0) {
          this.reloadStageFlags |= 2;
          this.emit({ type: "reload-stage", weapon: p.activeWeapon, stage: "mag-in" });
        }
        if (progress >= 0.78 && (this.reloadStageFlags & 4) === 0) {
          this.reloadStageFlags |= 4;
          this.emit({ type: "reload-stage", weapon: p.activeWeapon, stage: "bolt-rack" });
        }
      } else if (p.activeWeapon === "flamethrower") {
        if (progress >= 0.22 && (this.reloadStageFlags & 1) === 0) {
          this.reloadStageFlags |= 1;
          this.emit({ type: "reload-stage", weapon: "flamethrower", stage: "tank-hiss" });
        }
        if (progress >= 0.68 && (this.reloadStageFlags & 2) === 0) {
          this.reloadStageFlags |= 2;
          this.emit({ type: "reload-stage", weapon: "flamethrower", stage: "tank-hiss" });
        }
      }
      if (p.reloadingSec === 0) {
        this.completeReload();
      }
    }
  }

  private completeReload(): void {
    const spec = WEAPON_SPECS[this.player.activeWeapon];
    const ammo = this.player.ammo[this.player.activeWeapon];
    const needed = Math.max(0, spec.magSize - ammo.mag);
    const loaded = Math.min(needed, ammo.reserve);
    ammo.mag += loaded;
    ammo.reserve -= loaded;
    this.cancelReload();
  }

  private fireActiveWeapon(): void {
    const weapon = this.player.activeWeapon;
    const spec = WEAPON_SPECS[weapon];
    const ammo = this.player.ammo[weapon];
    if (ammo.mag <= 0) {
      if (ammo.reserve > 0) {
        this.tryStartReload();
      } else if (this.dryFireCooldownSec <= 0) {
        this.dryFireCooldownSec = DRY_FIRE_COOLDOWN_SEC;
        this.emit({ type: "dry-fire" });
      }
      return;
    }

    ammo.mag -= 1;
    this.player.fireCooldownSec = spec.fireIntervalSec;
    const baseRecoil =
      weapon === "holo-shotgun"
        ? 0.85
        : weapon === "mk110-sniper" || weapon === "thumper-gl"
          ? 0.78
          : weapon === "casull-revolver"
            ? 0.62
            : weapon === "keris-smg"
              ? 0.16
              : weapon === "flamethrower"
                ? 0.14
                : 0.34;
    this.player.recoilKick = clamp(
      this.player.recoilKick + baseRecoil * (this.player.crouching ? 0.5 : 1),
      0,
      1,
    );
    this.emit({ type: "weapon-fire", weapon });
    if ((weapon === "holo-shotgun" || weapon === "mk110-sniper") && ammo.mag > 0) {
      this.weaponCycleTimerSec = WEAPON_CYCLE_DELAY_SEC;
      this.weaponCycleWeapon = weapon;
      this.player.weaponCycleRatio = 0;
    }

    const ox = this.player.x;
    const oy =
      this.player.y + (this.player.crouching ? PLAYER_EYE_HEIGHT - 0.52 : PLAYER_EYE_HEIGHT);
    const oz = this.player.z;
    const muzzle = this.computePlayerWeaponMuzzlePos();
    const classSpec = CLASS_SPECS[this.classId];
    const totalDmgMult = classSpec.damageMult * this.getWeaponRarityDamageMult(weapon);

    if (weapon === "flamethrower") {
      this.fireFlamethrowerCone(ox, oy, oz, spec.damage * totalDmgMult, spec.range);
    } else if (weapon === "thumper-gl") {
      const cosP = Math.cos(this.player.pitch);
      const fx = Math.sin(this.player.yaw) * cosP;
      const fy = -Math.sin(this.player.pitch);
      const fz = Math.cos(this.player.yaw) * cosP;
      this.spawnProjectile({
        kind: "thumper",
        x: muzzle.x,
        y: muzzle.y,
        z: muzzle.z,
        vx: fx * 28,
        vy: fy * 24 + 4.2,
        vz: fz * 28,
        ttlSec: 2.6,
        fromPlayer: true,
      });
    } else {
      const baseSpread = this.player.adsBlend > 0.5 ? spec.adsSpreadRad : spec.spreadRad;
      const spread =
        this.player.crouching && this.player.adsBlend <= 0.5 ? baseSpread * 0.72 : baseSpread;
      const pierceCount = weapon === "mk110-sniper" ? 2 : 0;
      const critMultOverride = weapon === "casull-revolver" ? 2.8 : undefined;
      const tracerColor =
        weapon === "holo-shotgun"
          ? "#FFD24D"
          : weapon === "mk110-sniper"
            ? "#D8F6FF"
            : weapon === "casull-revolver"
              ? "#FFD966"
              : "#FFE8A3";
      for (let p = 0; p < spec.pellets; p += 1) {
        const yawOffset = (this.nextRandom() - 0.5) * 2 * spread;
        const pitchOffset = (this.nextRandom() - 0.5) * 2 * spread;
        const yaw = this.player.yaw + yawOffset;
        const pitch = clamp(this.player.pitch + pitchOffset, -1.35, 1.35);
        const dirX = Math.sin(yaw) * Math.cos(pitch);
        const dirY = -Math.sin(pitch);
        const dirZ = Math.cos(yaw) * Math.cos(pitch);
        this.fireHitscanRay(
          ox,
          oy,
          oz,
          dirX,
          dirY,
          dirZ,
          spec.range,
          spec.damage * totalDmgMult,
          spec.knockback,
          tracerColor,
          muzzle.x,
          muzzle.y,
          muzzle.z,
          weapon === "holo-shotgun",
          pierceCount,
          critMultOverride,
        );
      }
    }

    if (ammo.mag === 0 && ammo.reserve > 0) {
      this.tryStartReload();
    }
  }

  private isOccludedByWorld(
    ox: number,
    oy: number,
    oz: number,
    tx: number,
    ty: number,
    tz: number,
    ignoreBlastGate = false,
  ): boolean {
    const dx = tx - ox;
    const dy = ty - oy;
    const dz = tz - oz;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 1e-4) {
      return false;
    }
    const inv = 1 / dist;
    const ndx = dx * inv;
    const ndy = dy * inv;
    const ndz = dz * inv;
    for (const box of this.world.colliders) {
      if ((this.blastGateOpen || ignoreBlastGate) && box.kind === "blast-gate") {
        continue;
      }
      const boxTopY =
        box.topY ??
        sampleTerrainHeight(clamp(ox, box.minX, box.maxX), clamp(oz, box.minZ, box.maxZ)) +
          box.height;
      const hitDist = rayVsAabbDist(
        ox,
        oy,
        oz,
        ndx,
        ndy,
        ndz,
        box.minX,
        box.maxX,
        -2.5,
        boxTopY,
        box.minZ,
        box.maxZ,
        dist,
      );
      if (hitDist !== null && hitDist < dist - 0.1) {
        return true;
      }
    }
    return raycastRocks(this.world, ox, oy, oz, ndx, ndy, ndz, dist - 0.1) !== null;
  }

  private computePlayerWeaponMuzzlePos(): { x: number; y: number; z: number } {
    const yaw = this.player.yaw;
    const pitch = this.player.pitch;
    const ads = this.player.adsBlend;
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);

    // Camera orthonormal basis in Babylon left-handed space (+Z forward at yaw=0, +X right, +Y up)
    const fwdX = sinY * cosP;
    const fwdY = -sinP;
    const fwdZ = cosY * cosP;
    const rightX = cosY;
    const rightZ = -sinY;
    const upX = sinY * sinP;
    const upY = cosP;
    const upZ = cosY * sinP;

    // Match 3D viewmodel muzzle position from hipfire (lower-right barrel) -> ADS (centered barrel)
    const localRight = 0.25 * (1 - ads);
    const localUp = -0.155 * (1 - ads) - 0.065 * ads;
    const localFwd = 0.92 * (1 - ads) + 0.76 * ads;

    const eyeY = this.player.y + PLAYER_EYE_HEIGHT;
    const mx = this.player.x + rightX * localRight + upX * localUp + fwdX * localFwd;
    const mz = this.player.z + rightZ * localRight + upZ * localUp + fwdZ * localFwd;
    this.muzzlePosScratch.x = mx;
    this.muzzlePosScratch.y = Math.max(
      sampleTerrainHeight(mx, mz) + 0.15,
      eyeY + upY * localUp + fwdY * localFwd,
    );
    this.muzzlePosScratch.z = mz;
    return this.muzzlePosScratch;
  }

  private fireFlamethrowerCone(
    ox: number,
    oy: number,
    oz: number,
    damage: number,
    range: number,
  ): void {
    // Prevent roasting ground targets while aiming straight up into the sky
    if (this.player.pitch < -0.78) {
      return;
    }

    const coneCos = 0.88;
    const flatFx = Math.sin(this.player.yaw);
    const flatFz = Math.cos(this.player.yaw);
    let flameGroundHitX: number | null = null;
    let flameGroundHitZ: number | null = null;

    const rangeSq = range * range;
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      const dx = enemy.x - ox;
      const dz = enemy.z - oz;
      const distSq = dx * dx + dz * dz;
      if (distSq > rangeSq) continue;
      const dist = Math.sqrt(distSq);
      const dot = dist > 0.01 ? (dx * flatFx + dz * flatFz) / dist : 1;
      if (dot < coneCos) continue;
      const enemyBaseY = sampleTerrainHeight(enemy.x, enemy.z);
      if (!this.isOccludedByWorld(ox, oy, oz, enemy.x, enemyBaseY + enemy.height * 0.55, enemy.z)) {
        const nx = dist > 0.01 ? dx / dist : flatFx;
        const nz = dist > 0.01 ? dz / dist : flatFz;
        enemy.burnSec = Math.max(enemy.burnSec, 4.0);
        if (flameGroundHitX === null) {
          flameGroundHitX = enemy.x;
          flameGroundHitZ = enemy.z;
        }
        const floodMult = this.getFloodlightDamageMult(enemy.x, enemy.z, false);
        this.damageEnemy(enemy, damage * floodMult, false, false, false, nx, nz, 1.4);
      }
    }

    if (this.flamethrowerFirePatchCooldownSec <= 0) {
      let patchX = flameGroundHitX;
      let patchZ = flameGroundHitZ;
      if (patchX === null || patchZ === null) {
        const cosP = Math.cos(this.player.pitch);
        const rayDx = flatFx * cosP;
        const rayDy = -Math.sin(this.player.pitch);
        const rayDz = flatFz * cosP;
        const terrainDist = raycastTerrain(ox, oy, oz, rayDx, rayDy, rayDz, range);
        if (terrainDist !== null && terrainDist >= 1.8) {
          patchX = ox + rayDx * terrainDist;
          patchZ = oz + rayDz * terrainDist;
        } else if (this.player.pitch >= -0.2) {
          const skimDist = Math.min(range * 0.65, 6.5);
          patchX = ox + flatFx * skimDist;
          patchZ = oz + flatFz * skimDist;
        }
      }
      if (
        patchX !== null &&
        patchZ !== null &&
        !this.isOccludedByWorld(
          ox,
          oy,
          oz,
          patchX,
          sampleTerrainHeight(patchX, patchZ) + 0.35,
          patchZ,
        )
      ) {
        this.spawnGroundFirePatch(patchX, patchZ, 1.9, 5.0);
        this.flamethrowerFirePatchCooldownSec = FLAMETHROWER_FIRE_PATCH_COOLDOWN_SEC;
      }
    }

    if (this.mode === "hub") {
      for (const target of this.rangeTargets) {
        if (target.knockedDown) continue;
        const dx = target.x - ox;
        const dz = target.z - oz;
        const distSq = dx * dx + dz * dz;
        if (distSq <= rangeSq) {
          const dist = Math.sqrt(distSq);
          const dot = dist > 0.01 ? (dx * flatFx + dz * flatFz) / dist : 1;
          if (dot < coneCos) continue;
          const targetBaseY = this.getStaticBaseY(target.id, target.x, target.z);
          if (!this.isOccludedByWorld(ox, oy, oz, target.x, targetBaseY + 1.1, target.z)) {
            this.hitRangeTarget(target, false);
          }
        }
      }
    }

    const nestRangeSq = (range + 2.2) * (range + 2.2);
    for (const nest of this.nests) {
      if (nest.destroyed) continue;
      const dx = nest.x - ox;
      const dz = nest.z - oz;
      const distSq = dx * dx + dz * dz;
      if (distSq <= nestRangeSq) {
        const dist = Math.sqrt(distSq);
        const dot = dist > 0.01 ? (dx * flatFx + dz * flatFz) / dist : 1;
        if (dot < coneCos) continue;
        const nestBaseY = this.getStaticBaseY(nest.id, nest.x, nest.z);
        if (!this.isOccludedByWorld(ox, oy, oz, nest.x, nestBaseY + 1.8, nest.z)) {
          this.damageNest(nest, damage);
        }
      }
    }

    for (const barrel of this.barrels) {
      if (barrel.exploded) continue;
      const dx = barrel.x - ox;
      const dz = barrel.z - oz;
      const distSq = dx * dx + dz * dz;
      if (distSq <= rangeSq) {
        const dist = Math.sqrt(distSq);
        const dot = dist > 0.01 ? (dx * flatFx + dz * flatFz) / dist : 1;
        if (dot < coneCos) continue;
        const barrelBaseY = this.getStaticBaseY(barrel.id, barrel.x, barrel.z);
        if (!this.isOccludedByWorld(ox, oy, oz, barrel.x, barrelBaseY + 0.75, barrel.z)) {
          this.detonateBarrel(barrel);
        }
      }
    }

    if (!this.blastGateOpen) {
      const closestGateX = clamp(ox, -9, 9);
      const gx = closestGateX - ox;
      const gz = this.world.blastGateCenter.z - oz;
      const dist = Math.hypot(gx, gz);
      if (dist <= range + 2.5) {
        const dot = dist > 0.01 ? (gx * flatFx + gz * flatFz) / dist : 1;
        const gateBaseY = sampleTerrainHeight(closestGateX, this.world.blastGateCenter.z);
        if (
          dot >= coneCos &&
          !this.isOccludedByWorld(
            ox,
            oy,
            oz,
            closestGateX,
            gateBaseY + 1.6,
            this.world.blastGateCenter.z,
            true,
          )
        ) {
          this.damageBlastGate(damage * GATE_SMALL_ARMS_MULT);
        }
      }
    }
  }

  private applyBulletDamageToEnemy(
    hitEnemy: EnemySimState,
    hitEnemyY: number,
    hitEnemyLocalY: number,
    dx: number,
    dz: number,
    damage: number,
    knockback: number,
    isShotgun: boolean,
    critMultOverride?: number,
  ): void {
    // Skunk dorsal tank pop check (upper back/shoulder >= 0.62 * height while tankIntact)
    if (
      hitEnemy.kind === "skunk" &&
      hitEnemy.tankIntact &&
      hitEnemyLocalY >= hitEnemy.height * 0.62
    ) {
      hitEnemy.tankIntact = false;
      hitEnemy.staggerSec = Math.max(hitEnemy.staggerSec, 1.2);
      hitEnemy.staggerPitch = -0.35;
      this.emit({ type: "skunk-tank-pop", x: hitEnemy.x, z: hitEnemy.z });
      this.emit({ type: "skunk-hiss", x: hitEnemy.x, z: hitEnemy.z });
      this.pushExplosionVfx(hitEnemy.x, hitEnemy.y + 1.4, hitEnemy.z, 4.2, "#A8FF3E");
      // Strip aura & stagger nearby zombies
      for (const other of this.enemies) {
        if (!other.alive || other.id === hitEnemy.id) continue;
        if (Math.hypot(other.x - hitEnemy.x, other.z - hitEnemy.z) <= SKUNK_AURA_RADIUS + 1.0) {
          other.skunkBuffedSec = 0;
          if (other.kind !== "slob-boss") {
            other.staggerSec = Math.max(other.staggerSec, 0.65);
          }
        }
      }
      const floodMult = this.getFloodlightDamageMult(hitEnemy.x, hitEnemy.z, true);
      const horizLen = Math.max(0.01, Math.hypot(dx, dz));
      this.damageEnemy(
        hitEnemy,
        damage * 2.2 * floodMult,
        true,
        false,
        false,
        dx / horizLen,
        dz / horizLen,
        knockback * 1.3,
        false,
        hitEnemyY,
        isShotgun,
      );
      return;
    }

    const bossCritMinY = hitEnemy.bossAttackKind === "charge-stun" ? 1.9 : 2.45;
    const crit =
      hitEnemy.kind === "slob-boss"
        ? hitEnemyLocalY >= bossCritMinY && hitEnemyLocalY <= hitEnemy.height + 0.2
        : hitEnemyLocalY >= hitEnemy.height * 0.72;
    const critMult =
      hitEnemy.kind === "stalker" ? 2.8 : critMultOverride !== undefined ? critMultOverride : 2.5;
    const baseMult =
      hitEnemy.kind === "goon"
        ? crit
          ? GOON_CROWN_CRIT_MULT
          : GOON_BODY_ARMOR_MULT
        : crit
          ? critMult
          : 1;
    const floodMult = this.getFloodlightDamageMult(hitEnemy.x, hitEnemy.z, crit);
    const finalDamage = damage * baseMult * floodMult;
    const horizLen = Math.max(0.01, Math.hypot(dx, dz));
    this.damageEnemy(
      hitEnemy,
      finalDamage,
      crit,
      false,
      false,
      dx / horizLen,
      dz / horizLen,
      knockback,
      false,
      hitEnemyY,
      isShotgun,
    );
  }

  private fireHitscanRay(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    range: number,
    damage: number,
    knockback: number,
    tracerColor: string,
    tracerOriginX?: number,
    tracerOriginY?: number,
    tracerOriginZ?: number,
    isShotgun = false,
    pierceCount = 0,
    critMultOverride?: number,
  ): void {
    let bestDist = range;
    let hitType:
      "none" | "world" | "gate" | "barrel" | "fuel-can" | "nest" | "enemy" | "range-target" =
      "none";
    let worldHitIsTerrain = false;
    let worldHitIsRock = false;
    let hitBarrel: BarrelSimState | null = null;
    let hitFuelCan: FuelCanSimState | null = null;
    let hitNest: NestSimState | null = null;
    let hitEnemy: EnemySimState | null = null;
    let hitRangeTarget: RangeTargetState | null = null;
    let hitRangeTargetHeadshot = false;
    let hitEnemyY = 1.0;
    let hitEnemyLocalY = 1.0;

    // 0. 3D terrain raymarch intersection so shots strike undulating hills accurately
    const terrainDist = raycastTerrain(ox, oy, oz, dx, dy, dz, bestDist);
    if (terrainDist !== null && terrainDist < bestDist) {
      bestDist = terrainDist;
      hitType = "world";
      worldHitIsTerrain = true;
    }

    // 1. World solid walls/buildings + Blast Gate
    for (const box of this.world.colliders) {
      if (this.blastGateOpen && box.kind === "blast-gate") {
        continue;
      }
      const boxTopY =
        box.topY ??
        sampleTerrainHeight(clamp(ox, box.minX, box.maxX), clamp(oz, box.minZ, box.maxZ)) +
          box.height;
      const dist = rayVsAabbDist(
        ox,
        oy,
        oz,
        dx,
        dy,
        dz,
        box.minX,
        box.maxX,
        -2.5,
        boxTopY,
        box.minZ,
        box.maxZ,
        bestDist,
      );
      if (dist !== null && dist < bestDist) {
        bestDist = dist;
        hitType = box.kind === "blast-gate" ? "gate" : "world";
        worldHitIsTerrain = false;
      }
    }

    for (const raycast of ROCK_RAYCASTS) {
      const rockDist = raycast(this.world, ox, oy, oz, dx, dy, dz, bestDist);
      if (rockDist !== null) {
        bestDist = rockDist;
        hitType = "world";
        worldHitIsTerrain = false;
        worldHitIsRock = true;
      }
    }
    for (const kind of LOW_COVER_KINDS) {
      const coverDist = raycastLowCover(this.world, kind, ox, oy, oz, dx, dy, dz, bestDist);
      if (coverDist !== null) {
        bestDist = coverDist;
        hitType = "world";
        worldHitIsTerrain = false;
        worldHitIsRock = kind === "sandbag";
      }
    }

    // 2. Explosive Red Barrels & Dropped Fuel Jerrycans
    for (const barrel of this.barrels) {
      if (barrel.exploded) continue;
      const hit = rayVsCylinderHit(
        ox,
        oy,
        oz,
        dx,
        dy,
        dz,
        barrel.x,
        this.getStaticBaseY(barrel.id, barrel.x, barrel.z),
        barrel.z,
        0.8,
        1.45,
        bestDist,
      );
      if (hit && hit.dist < bestDist) {
        bestDist = hit.dist;
        hitType = "barrel";
        hitBarrel = barrel;
      }
    }

    for (const can of this.fuelCans) {
      if (can.consumed || can.carried) continue;
      const hit = rayVsCylinderHit(
        ox,
        oy,
        oz,
        dx,
        dy,
        dz,
        can.x,
        can.y,
        can.z,
        0.55,
        0.95,
        bestDist,
      );
      if (hit && hit.dist < bestDist) {
        bestDist = hit.dist;
        hitType = "fuel-can";
        hitFuelCan = can;
      }
    }

    // 2.5. Outpost Hub Reactive Firing Range Targets
    if (this.mode === "hub") {
      for (const target of this.rangeTargets) {
        if (target.knockedDown) continue;
        const hit = rayVsCylinderHit(
          ox,
          oy,
          oz,
          dx,
          dy,
          dz,
          target.x,
          this.getStaticBaseY(target.id, target.x, target.z),
          target.z,
          0.48,
          1.85,
          bestDist,
        );
        if (hit && hit.dist < bestDist && hit.localY >= 0.35 && hit.localY <= 1.85) {
          bestDist = hit.dist;
          hitType = "range-target";
          hitRangeTarget = target;
          hitRangeTargetHeadshot = hit.localY >= 1.38;
        }
      }
    }

    // 3. Sludge Tendril Nests
    for (const nest of this.nests) {
      if (nest.destroyed) continue;
      const hit = rayVsCylinderHit(
        ox,
        oy,
        oz,
        dx,
        dy,
        dz,
        nest.x,
        this.getStaticBaseY(nest.id, nest.x, nest.z),
        nest.z,
        2.3,
        4.6,
        bestDist,
      );
      if (hit && hit.dist < bestDist) {
        bestDist = hit.dist;
        hitType = "nest";
        hitNest = nest;
      }
    }

    // 4. Alive Enemies & Slob Boss (supports zero-alloc multi-enemy penetration when pierceCount > 0!)
    const solidLimitDist = bestDist;
    let pierceFound = 0;
    if (pierceCount > 0) {
      for (const enemy of this.enemies) {
        if (!enemy.alive) continue;
        const hit = rayVsCylinderHit(
          ox,
          oy,
          oz,
          dx,
          dy,
          dz,
          enemy.x,
          null,
          enemy.z,
          enemy.radius + 0.14,
          enemy.height,
          solidLimitDist,
        );
        if (hit && hit.dist < solidLimitDist) {
          const slot = PIERCE_HIT_SCRATCH[pierceFound];
          if (slot) {
            slot.enemy = enemy;
            slot.dist = hit.dist;
            slot.hitY = hit.hitY;
            slot.localY = hit.localY;
            pierceFound += 1;
          }
          if (pierceFound >= PIERCE_HIT_SCRATCH.length) {
            break;
          }
        }
      }
      if (pierceFound > 0) {
        // Insertion sort small pierce hit list by ascending distance (zero alloc)
        for (let a = 1; a < pierceFound; a += 1) {
          const cur = PIERCE_HIT_SCRATCH[a];
          if (!cur) continue;
          const curEnemy = cur.enemy;
          const curDist = cur.dist;
          const curHitY = cur.hitY;
          const curLocalY = cur.localY;
          let b = a - 1;
          while (b >= 0) {
            const prev = PIERCE_HIT_SCRATCH[b];
            const next = PIERCE_HIT_SCRATCH[b + 1];
            if (!prev || !next || prev.dist <= curDist) break;
            next.enemy = prev.enemy;
            next.dist = prev.dist;
            next.hitY = prev.hitY;
            next.localY = prev.localY;
            b -= 1;
          }
          const dest = PIERCE_HIT_SCRATCH[b + 1];
          if (dest) {
            dest.enemy = curEnemy;
            dest.dist = curDist;
            dest.hitY = curHitY;
            dest.localY = curLocalY;
          }
        }
        const maxHits = Math.min(pierceFound, 1 + pierceCount);
        const lastHit = PIERCE_HIT_SCRATCH[maxHits - 1];
        if (lastHit) {
          bestDist = lastHit.dist;
          hitType = "enemy";
        }
      }
    } else {
      for (const enemy of this.enemies) {
        if (!enemy.alive) continue;
        const hit = rayVsCylinderHit(
          ox,
          oy,
          oz,
          dx,
          dy,
          dz,
          enemy.x,
          null,
          enemy.z,
          enemy.radius + 0.14,
          enemy.height,
          bestDist,
        );
        if (hit && hit.dist < bestDist) {
          bestDist = hit.dist;
          hitType = "enemy";
          hitEnemy = enemy;
          hitEnemyY = hit.hitY;
          hitEnemyLocalY = hit.localY;
        }
      }
    }

    const endX = ox + dx * bestDist;
    const endZ = oz + dz * bestDist;
    const endY = Math.max(sampleTerrainHeight(endX, endZ) + 0.04, oy + dy * bestDist);
    const startX = tracerOriginX ?? ox + dx * Math.min(0.45, bestDist * 0.5);
    const startY = tracerOriginY ?? oy + dy * Math.min(0.45, bestDist * 0.5) - 0.1;
    const startZ = tracerOriginZ ?? oz + dz * Math.min(0.45, bestDist * 0.5);
    this.pushTracerVfx(startX, startY, startZ, endX, endY, endZ, tracerColor, 0.08);

    if (hitType !== "none") {
      let impactSurface: BulletImpactSurface;
      let impNx = -dx;
      let impNy = -dy;
      let impNz = -dz;
      if (hitType === "enemy") {
        impactSurface = "flesh";
      } else if (hitType === "nest") {
        impactSurface = "sludge";
      } else if (
        hitType === "gate" ||
        hitType === "barrel" ||
        hitType === "fuel-can" ||
        hitType === "range-target"
      ) {
        impactSurface = "metal";
      } else if (worldHitIsTerrain) {
        impactSurface = sampleMudFactor(this.world, endX, endZ) > 0.25 ? "sludge" : "mud";
        const n = sampleTerrainNormal(endX, endZ, this.terrainNormalScratch);
        impNx = n.x;
        impNy = n.y;
        impNz = n.z;
      } else {
        impactSurface = worldHitIsRock ? "mud" : "metal";
      }
      this.pushBulletImpactVfx(endX, endY, endZ, impNx, impNy, impNz, impactSurface);
    }

    if (hitType === "range-target" && hitRangeTarget) {
      this.hitRangeTarget(hitRangeTarget, hitRangeTargetHeadshot);
    } else if (hitType === "enemy" && pierceCount > 0 && pierceFound > 0) {
      const maxHits = Math.min(pierceFound, 1 + pierceCount);
      for (let k = 0; k < maxHits; k += 1) {
        const cand = PIERCE_HIT_SCRATCH[k];
        if (!cand?.enemy || !cand.enemy.alive) continue;
        const falloff = Math.pow(0.8, k);
        this.applyBulletDamageToEnemy(
          cand.enemy,
          cand.hitY,
          cand.localY,
          dx,
          dz,
          damage * falloff,
          knockback,
          isShotgun,
          critMultOverride,
        );
      }
    } else if (hitType === "enemy" && hitEnemy) {
      this.applyBulletDamageToEnemy(
        hitEnemy,
        hitEnemyY,
        hitEnemyLocalY,
        dx,
        dz,
        damage,
        knockback,
        isShotgun,
        critMultOverride,
      );
    } else if (hitType === "nest" && hitNest) {
      this.damageNest(hitNest, damage);
    } else if (hitType === "barrel" && hitBarrel) {
      this.detonateBarrel(hitBarrel);
    } else if (hitType === "fuel-can" && hitFuelCan) {
      this.detonateFuelCan(hitFuelCan);
    } else if (hitType === "gate") {
      this.damageBlastGate(
        damage * (this.player.inVehicle ? GATE_TURRET_MULT : GATE_SMALL_ARMS_MULT),
      );
    }
  }

  private performMeleeSwing(): void {
    const meleeId = this.player.equippedMelee;
    const meleeSpec = MELEE_WEAPON_SPECS[meleeId];
    this.player.meleeSwingSec = MELEE_DURATION_SEC;
    if (this.player.meleeStamina >= meleeSpec.staminaCost) {
      this.player.meleeStamina = Math.max(0, this.player.meleeStamina - meleeSpec.staminaCost);
      this.player.meleeCooldownSec = meleeSpec.cooldownFreshSec;
    } else {
      this.player.meleeStamina = 0;
      this.player.meleeCooldownSec = meleeSpec.cooldownExhaustedSec;
    }
    this.player.meleeStaminaRegenDelaySec = MELEE_STAMINA_REGEN_DELAY_SEC;
    this.player.meleeSwingIndex = ((this.player.meleeSwingIndex ?? 0) + 1) % 2;
    this.cancelReload();

    // Meleeing while snared hacks directly at the vine root to break free!
    if (this.player.snaredByEnemyId !== null) {
      this.player.snareBreakHp = Math.max(0, this.player.snareBreakHp - 35);
      if (this.player.snareBreakHp <= 0) {
        for (const e of this.enemies) {
          if (e.id === this.player.snaredByEnemyId) {
            e.snareTargetPlayer = false;
          }
        }
        this.player.snaredByEnemyId = null;
      }
    }

    const ox = this.player.x;
    const oy = this.player.y + PLAYER_EYE_HEIGHT;
    const oz = this.player.z;
    const fx = Math.sin(this.player.yaw);
    const fz = Math.cos(this.player.yaw);
    const baseDamage = meleeSpec.damage * CLASS_SPECS[this.classId].meleeMult;
    const knockback = meleeSpec.knockback * CLASS_SPECS[this.classId].meleeMult;
    const range = meleeSpec.range;
    const arcCos = meleeSpec.arcCos;

    let hitCount = 0;
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      const dx = enemy.x - ox;
      const dz = enemy.z - oz;
      const dist = Math.hypot(dx, dz);
      if (dist > range + enemy.radius) continue;
      const dot = dist > 0.01 ? (dx * fx + dz * fz) / dist : 1;
      if (dot >= arcCos || dist < 1.1) {
        const enemyBaseY = sampleTerrainHeight(enemy.x, enemy.z);
        if (
          this.isOccludedByWorld(ox, oy, oz, enemy.x, enemyBaseY + enemy.height * 0.55, enemy.z)
        ) {
          continue;
        }
        hitCount += 1;
        const nx = dist > 0.01 ? dx / dist : fx;
        const nz = dist > 0.01 ? dz / dist : fz;
        const floodMult = this.getFloodlightDamageMult(enemy.x, enemy.z, false);
        const armorPen =
          enemy.kind === "goon" || enemy.kind === "slob-boss" ? meleeSpec.armorMult : 1.0;
        const stillAlive = this.damageEnemy(
          enemy,
          baseDamage * armorPen * floodMult,
          false,
          false,
          true,
          nx,
          nz,
          knockback,
        );
        if (!stillAlive && meleeSpec.dismemberBonus > 0 && enemy.kind !== "slob-boss") {
          enemy.dismemberMask |= 6;
        }
        if (stillAlive && meleeId === "fire-axe" && enemy.kind !== "slob-boss") {
          enemy.staggerSec = Math.max(enemy.staggerSec, 0.55);
        }
      }
    }

    for (const barrel of this.barrels) {
      if (barrel.exploded) continue;
      const dx = barrel.x - ox;
      const dz = barrel.z - oz;
      const dist = Math.hypot(dx, dz);
      if (dist <= range + 0.6) {
        const dot = dist > 0.01 ? (dx * fx + dz * fz) / dist : 1;
        if (dot >= arcCos || dist < 1.1) {
          const barrelBaseY = this.getStaticBaseY(barrel.id, barrel.x, barrel.z);
          if (this.isOccludedByWorld(ox, oy, oz, barrel.x, barrelBaseY + 0.75, barrel.z)) {
            continue;
          }
          hitCount += 1;
          this.detonateBarrel(barrel);
        }
      }
    }

    for (const can of this.fuelCans) {
      if (can.consumed || can.carried) continue;
      const dx = can.x - ox;
      const dz = can.z - oz;
      const dist = Math.hypot(dx, dz);
      if (dist <= range + 0.5) {
        const dot = dist > 0.01 ? (dx * fx + dz * fz) / dist : 1;
        if (dot >= arcCos || dist < 1.1) {
          hitCount += 1;
          this.detonateFuelCan(can);
        }
      }
    }

    if (this.mode === "hub") {
      for (const target of this.rangeTargets) {
        if (target.knockedDown) continue;
        const dx = target.x - ox;
        const dz = target.z - oz;
        const dist = Math.hypot(dx, dz);
        if (dist <= range + 0.6) {
          const dot = dist > 0.01 ? (dx * fx + dz * fz) / dist : 1;
          if (dot >= arcCos || dist < 1.1) {
            const targetBaseY = this.getStaticBaseY(target.id, target.x, target.z);
            if (this.isOccludedByWorld(ox, oy, oz, target.x, targetBaseY + 1.1, target.z)) {
              continue;
            }
            hitCount += 1;
            this.hitRangeTarget(target, false);
          }
        }
      }
    }

    for (const nest of this.nests) {
      if (nest.destroyed) continue;
      const dx = nest.x - ox;
      const dz = nest.z - oz;
      const dist = Math.hypot(dx, dz);
      if (dist <= range + 2.2) {
        const dot = dist > 0.01 ? (dx * fx + dz * fz) / dist : 1;
        if (dot >= arcCos || dist < 2.4) {
          const nestBaseY = this.getStaticBaseY(nest.id, nest.x, nest.z);
          if (this.isOccludedByWorld(ox, oy, oz, nest.x, nestBaseY + 1.8, nest.z)) {
            continue;
          }
          hitCount += 1;
          this.damageNest(nest, baseDamage);
        }
      }
    }

    if (!this.blastGateOpen) {
      const closestGateX = clamp(ox, -9, 9);
      const dx = closestGateX - ox;
      const dz = this.world.blastGateCenter.z - oz;
      const dist = Math.hypot(dx, dz);
      if (Math.abs(ox) <= 9.5 && Math.abs(dz) <= range + 1.5) {
        const dot = dist > 0.01 ? (dx * fx + dz * fz) / dist : 1;
        const gateBaseY = sampleTerrainHeight(closestGateX, this.world.blastGateCenter.z);
        if (
          (dot >= arcCos || dist < 1.8) &&
          !this.isOccludedByWorld(
            ox,
            oy,
            oz,
            closestGateX,
            gateBaseY + 1.6,
            this.world.blastGateCenter.z,
            true,
          )
        ) {
          hitCount += 1;
          this.damageBlastGate(baseDamage * GATE_SMALL_ARMS_MULT);
        }
      }
    }

    if (hitCount > 0) {
      this.player.meleeHitstopSec = MELEE_HITSTOP_SEC;
    }

    this.emit({ type: "melee-swing", hitCount, meleeWeapon: meleeId });
  }

  /** Going down or boarding during the wind-up keeps the throwable and makes it ready again. */
  private cancelPendingThrow(): void {
    if (!this.throwPending) {
      return;
    }
    this.throwPending = false;
    this.player.grenadeThrowTimerSec = 0;
    this.player.grenadeCooldownSec = 0;
  }

  private releaseThrowable(): void {
    this.player.grenades -= 1;

    const sinPitch = Math.sin(this.player.pitch);
    const cosPitch = Math.cos(this.player.pitch);
    const fx = Math.sin(this.player.yaw) * cosPitch;
    const fy = -Math.sin(this.player.pitch);
    const fz = Math.cos(this.player.yaw) * cosPitch;
    const rightX = Math.cos(this.player.yaw);
    const rightZ = -Math.sin(this.player.yaw);
    const upX = Math.sin(this.player.yaw) * sinPitch;
    const upZ = Math.cos(this.player.yaw) * sinPitch;
    const eyeY =
      this.player.y + (this.player.crouching ? PLAYER_EYE_HEIGHT - 0.52 : PLAYER_EYE_HEIGHT);
    const throwable = this.player.equippedThrowable;
    const projKind =
      throwable === "molotov"
        ? "molotov"
        : throwable === "bait-grenade"
          ? "bait-grenade"
          : "grenade";
    this.spawnProjectile({
      kind: projKind,
      x: this.player.x + fx * THROW_FWD_M - upX * THROW_DOWN_M - rightX * THROW_LEFT_M,
      y: eyeY + fy * THROW_FWD_M - cosPitch * THROW_DOWN_M,
      z: this.player.z + fz * THROW_FWD_M - upZ * THROW_DOWN_M - rightZ * THROW_LEFT_M,
      vx: fx * 17.5,
      vy: fy * 13.0 + 6.2,
      vz: fz * 17.5,
      ttlSec: projKind === "grenade" ? GRENADE_FUSE_SEC : 2.5,
      fromPlayer: true,
    });
  }

  private activateClassSkill(): void {
    const spec = CLASS_SPECS[this.classId];
    const morph = this.selectedMorphs[this.classId];
    const mastery = this.getActiveClassLevel(this.classId) >= 15;
    const cooldownMult = mastery ? 0.85 : 1.0;
    const durMult = mastery ? 1.2 : 1.0;

    this.player.skillCooldownSec = spec.skillCooldownSec * cooldownMult;
    this.player.skillCastDurationSec = SKILL_CAST_ANIM_SEC;
    this.player.skillCastTimerSec = SKILL_CAST_ANIM_SEC;
    this.emit({ type: "skill-used", classId: this.classId });

    if (this.classId === "strike") {
      // Walter: Kinetic Fireball / Shatterblast Cluster / Plasma Sentinel Orb
      if (morph === "strike-sentinel") {
        const fx = Math.sin(this.player.yaw);
        const fz = Math.cos(this.player.yaw);
        const dur = 10 * durMult;
        this.player.skillActiveSec = dur;
        this.sentinelOrbActive = true;
        this.drone.active = true;
        this.drone.remainingSec = dur;
        this.drone.fireCooldownSec = 0.12;
        const bound = this.world.arenaHalfExtent - 1.5;
        this.drone.x = clamp(this.player.x + fx * 3.5, -bound, bound);
        this.drone.z = clamp(this.player.z + fz * 3.5, -bound, bound);
        this.drone.y = sampleTerrainHeight(this.drone.x, this.drone.z) + 2.1;
        this.drone.yaw = this.player.yaw;
        return;
      }
      const fx = Math.sin(this.player.yaw) * Math.cos(this.player.pitch);
      const fy = -Math.sin(this.player.pitch);
      const fz = Math.cos(this.player.yaw) * Math.cos(this.player.pitch);
      this.player.skillActiveSec = 1.2 * durMult;
      this.spawnProjectile({
        kind: "fireball",
        x: this.player.x + fx * 0.9,
        y: this.player.y + PLAYER_EYE_HEIGHT - 0.12,
        z: this.player.z + fz * 0.9,
        vx: fx * 32,
        vy: fy * 32,
        vz: fz * 32,
        ttlSec: 2.4,
        fromPlayer: true,
      });
      return;
    }

    if (this.classId === "operator") {
      // Ruby: Combat/Repair Drone / EMP Arc Drone / Overclock Telemetry
      const fx = Math.sin(this.player.yaw);
      const fz = Math.cos(this.player.yaw);
      const rightX = Math.cos(this.player.yaw);
      const rightZ = -Math.sin(this.player.yaw);
      const dur = DRONE_DURATION_SEC * durMult;
      this.player.skillActiveSec = dur;
      this.sentinelOrbActive = false;
      this.droneEmpPulseTimerSec = 1.2;
      this.drone.active = true;
      this.drone.remainingSec = dur;
      this.drone.fireCooldownSec = 0.15;
      const droneBound = this.world.arenaHalfExtent - 1.5;
      this.drone.x = clamp(this.player.x + fx * 5.4 - rightX * 2.3, -droneBound, droneBound);
      this.drone.z = clamp(this.player.z + fz * 5.4 - rightZ * 2.3, -droneBound, droneBound);
      this.drone.y =
        Math.max(this.player.y, sampleTerrainHeight(this.drone.x, this.drone.z)) + 2.65;
      this.drone.yaw = this.player.yaw;
      return;
    }

    if (this.classId === "medic") {
      // Astrid: Field Heal Pulse / Emergency Aid Surge / Overcharge Dome
      const domeDur = MEDIC_HEAL_DOME_DURATION_SEC * durMult;
      const isEmergency = morph === "medic-emergency-aid";
      const isOvercharge = morph === "medic-overcharge-dome";
      const healBurst = isEmergency ? 60 : 55;
      this.player.skillActiveSec = domeDur;
      this.player.hp = Math.max(
        this.player.hp,
        Math.min(isOvercharge ? 140 : this.player.maxHp, this.player.hp + healBurst),
      );
      this.player.sludgeContamination = 0;

      if (isEmergency) {
        // Squad-wide +60 HP & instant revive of downed bots within 22m
        for (const mate of this.squadmates) {
          const d = Math.hypot(mate.x - this.player.x, mate.z - this.player.z);
          if (mate.downed && d <= 22) {
            mate.downed = false;
            mate.cocooned = false;
            mate.cocoonRespawnSec = 0;
            mate.bleedoutSec = 0;
            mate.reviveProgress = 0;
            mate.hp = Math.round(mate.maxHp * 0.85);
            this.playerRevives += 1;
            this.emit({ type: "player-revived", selfRevive: false });
          } else if (!mate.downed) {
            mate.hp = Math.min(mate.maxHp, mate.hp + 60);
          }
        }
      }

      this.medicHealDome.active = true;
      this.medicHealDome.x = this.player.x;
      this.medicHealDome.z = this.player.z;
      this.medicHealDome.radius = isOvercharge ? 9.5 : MEDIC_HEAL_DOME_RADIUS;
      this.medicHealDome.remainingSec = domeDur;
      this.medicHealDome.maxDurationSec = domeDur;
      this.medicDomeCastTick = true;
      this.pushExplosionVfx(
        this.player.x,
        this.player.y + 1.1,
        this.player.z,
        isOvercharge ? 10.5 : 9.0,
        "#32D94E",
      );
      for (const enemy of this.enemies) {
        if (!enemy.alive) continue;
        const dx = enemy.x - this.player.x;
        const dz = enemy.z - this.player.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= 9.0) {
          const nx = dist > 0.01 ? dx / dist : 0;
          const nz = dist > 0.01 ? dz / dist : 1;
          this.damageEnemy(enemy, 35, false, false, false, nx, nz, 14);
        }
      }
      return;
    }

    // Cato (defender): Shock Barricade / Mobile Aegis Dome / Triad Shock Wall
    const dur = BARRICADE_DURATION_SEC * durMult;
    this.player.skillActiveSec = dur;
    this.barricadeArcCooldownSec = 0;
    const isAegis = morph === "defender-aegis";
    if (isAegis) {
      this.barricade.active = true;
      this.barricade.x = this.player.x;
      this.barricade.z = this.player.z;
      this.barricade.yaw = this.player.yaw;
      this.barricade.remainingSec = dur;
      return;
    }
    const fx = Math.sin(this.player.yaw);
    const fz = Math.cos(this.player.yaw);
    const resolved = resolveCircleWorldCollisions(
      this.world,
      this.blastGateOpen,
      this.player.x + fx * 3.5,
      this.player.z + fz * 3.5,
      1.2,
      this.collisionScratch,
    );
    this.barricade.active = true;
    this.barricade.x = resolved.x;
    this.barricade.z = resolved.z;
    this.barricade.yaw = this.player.yaw;
    this.barricade.remainingSec = dur;
  }

  // ============================================================================
  // Maverick 4x4 Driving, Mud, Winch, Roof HMG Turret & EMP
  // ============================================================================

  private stepVehicleControl(dt: number, input: SimInputFrame): void {
    this.vehicleGroundedSettled = false;
    // Tactical Ping, Medkit & Dual-Tone Air Horn work while driving Maverick!
    if (input.pingPressed) {
      this.triggerPingAtAim();
    }
    if (input.medkitPressed) {
      this.useMedkit();
    }
    if (input.hornPressed && this.vehicle.hornCooldownSec <= 0) {
      this.triggerVehicleHorn();
    }
    if (input.crouchTogglePressed) {
      this.setVehicleCameraMode(this.vehicleCameraMode === "chase" ? "cab" : "chase");
    }
    // Hold-to-Exit Maverick (latched until release so boarding never immediately re-triggers exit)
    if (this.stepInteractOrReload(dt, input, false)) {
      return;
    }

    // Turret Aim
    const aimDeltaYaw = Number.isFinite(input.aimDeltaYaw) ? input.aimDeltaYaw : 0;
    const aimDeltaPitch = Number.isFinite(input.aimDeltaPitch) ? input.aimDeltaPitch : 0;
    this.vehicle.turretYaw = wrapAngleRad(this.vehicle.turretYaw + aimDeltaYaw);
    this.vehicle.turretPitch = clamp(this.vehicle.turretPitch + aimDeltaPitch, -0.52, 0.24, 0);

    const rawMoveY = Number.isFinite(input.moveY) ? input.moveY : 0;
    const rawMoveX = Number.isFinite(input.moveX) ? input.moveX : 0;
    const throttle = clamp(-rawMoveY, -1, 1, 0);
    const steer = clamp(rawMoveX, -1, 1, 0);
    this.vehicle.steerAngle += (steer * 0.55 - this.vehicle.steerAngle) * Math.min(1, dt * 10);

    // Fuel consumption & limp-home anti-softlock
    if (Math.abs(throttle) > 0.08 && this.vehicle.fuel > 0) {
      this.vehicle.fuel = Math.max(0, this.vehicle.fuel - dt * 1.2);
    }
    const fuelSpeedMult = this.vehicle.fuel > 0 ? 1 : 0.35;

    // Mud physics (deep marsh bogs vehicle down so winching matters!)
    const mud = sampleMudFactor(this.world, this.vehicle.x, this.vehicle.z);
    this.vehicle.inMud = mud > 0.12;
    this.vehicle.mudDepth += (mud - this.vehicle.mudDepth) * Math.min(1, dt * 6);
    if (
      this.vehicle.inMud &&
      this.vehicleMudSplashCooldownSec <= 0 &&
      ((!this.vehicleWasInMud && Math.abs(this.vehicle.speed) > 4.0) ||
        (Math.abs(throttle) > 0.5 && Math.abs(this.vehicle.speed) > 2.0))
    ) {
      this.vehicleMudSplashCooldownSec = 1.25;
      this.emit({ type: "mud-splash", x: this.vehicle.x, z: this.vehicle.z });
    }
    this.vehicleWasInMud = this.vehicle.inMud;
    const mudSpeedMult = Math.max(0.18, 1 - mud * 1.04);

    const vSpec = VEHICLE_SPECS[this.vehicle.kind];
    const clingerDrag = Math.max(0.44, 1 - this.vehicle.clingerCount * 0.14);
    const overclockBoost =
      this.drone.active &&
      !this.sentinelOrbActive &&
      this.classId === "operator" &&
      this.selectedMorphs.operator === "operator-overclock"
        ? 1.15
        : 1.0;
    const afterburnerBoost = this.vehicle.boostSec > 0 ? 1.35 : 1.0;
    const maxForward =
      vSpec.topSpeed *
      fuelSpeedMult *
      mudSpeedMult *
      clingerDrag *
      overclockBoost *
      afterburnerBoost;
    const maxReverse = VEHICLE_REVERSE_SPEED * fuelSpeedMult * mudSpeedMult * clingerDrag;

    const prevSpeed = this.vehicle.speed;
    if (throttle > 0.05) {
      const accel = 16.5 * fuelSpeedMult * Math.max(0.28, 1 - mud * 0.85);
      this.vehicle.speed = Math.min(maxForward, this.vehicle.speed + throttle * accel * dt);
    } else if (throttle < -0.05) {
      const brakeOrRev = this.vehicle.speed > 0.5 ? 24 : 11 * fuelSpeedMult;
      this.vehicle.speed = Math.max(-maxReverse, this.vehicle.speed + throttle * brakeOrRev * dt);
    } else {
      const drag = 5.5 + mud * 18;
      if (Math.abs(this.vehicle.speed) <= drag * dt) {
        this.vehicle.speed = 0;
      } else {
        this.vehicle.speed -= Math.sign(this.vehicle.speed) * drag * dt;
      }
    }

    // Clamp overspeed when entering deep mud without winch
    if (!this.vehicle.winchActive && this.vehicle.speed > maxForward) {
      this.vehicle.speed = Math.max(maxForward, this.vehicle.speed - dt * 18);
    }
    this.vehicle.braking = throttle < -0.05 || this.vehicle.speed < -0.25;

    // Steering turns vehicle proportional to speed (turret tracks chassis turn naturally)
    const speedNorm = Math.min(1, Math.abs(this.vehicle.speed) / 5.5);
    const turnDir = this.vehicle.speed >= -0.05 ? 1 : -1;
    const turnRate = 2.05 * (0.25 + 0.75 * speedNorm);
    if (
      Math.abs(steer) > 0.04 &&
      (Math.abs(this.vehicle.speed) > 0.25 || Math.abs(throttle) > 0.08)
    ) {
      const yawDelta = steer * turnDir * turnRate * dt;
      this.vehicle.yaw = wrapAngleRad(this.vehicle.yaw + yawDelta);
      this.vehicle.turretYaw = wrapAngleRad(this.vehicle.turretYaw + yawDelta);
    }

    // Steel Winch (methodical non-additive cable pull for mud extraction & Blast Gate ripping!)
    let dxMove = Math.sin(this.vehicle.yaw) * this.vehicle.speed * dt;
    let dzMove = Math.cos(this.vehicle.yaw) * this.vehicle.speed * dt;

    if (!input.winchHeld) {
      this.winchAwaitingRelease = false;
    }
    if (input.winchHeld && !this.winchAwaitingRelease) {
      if (this.stepVehicleWinch(dt, throttle)) {
        dxMove = this.winchPullScratch.dx;
        dzMove = this.winchPullScratch.dz;
      }
    } else if (this.vehicle.winchActive) {
      this.detachWinch();
    }

    const canRamBarrels =
      Math.abs(this.vehicle.speed) >= VEHICLE_ROADKILL_SPEED && this.vehicle.disabledSec <= 0;
    const intendedX = this.vehicle.x + dxMove;
    const intendedZ = this.vehicle.z + dzMove;
    const resolved = this.resolveDynamicCollisions(
      intendedX,
      intendedZ,
      VEHICLE_RADIUS,
      false,
      !canRamBarrels,
      true,
    );
    this.vehicle.x = resolved.x;
    this.vehicle.z = resolved.z;
    this.vehicleContactSec = Math.max(0, this.vehicleContactSec - dt);
    const boss = this.findLivingBoss();
    const hitBoss = boss !== null && this.stopPlayerAtBoss(boss);
    // A ram keeps its speed for `checkVehicleImpacts`, which deals the damage and bounces the hull off
    if (hitBoss ? !this.canRamBoss(boss) : resolved.collided && !this.vehicle.winchActive) {
      this.applyVehicleContact(dt, this.vehicle.x - intendedX, this.vehicle.z - intendedZ);
    }

    const slipDir = throttle > 0.05 ? 1 : throttle < -0.05 ? -1 : 0;
    this.vehicle.wheelSpin +=
      (this.vehicle.speed * 1.4 + this.vehicle.wheelSlip * slipDir * Math.abs(throttle) * 10.0) *
      dt;
    const susp = sampleVehicleTerrainSuspension(
      this.vehicle.x,
      this.vehicle.z,
      this.vehicle.yaw,
      this.suspensionScratch,
    );
    this.vehicle.y = susp.avgY;

    const accelVal = (this.vehicle.speed - prevSpeed) / Math.max(0.001, dt);
    const accelPitch = clamp(-accelVal * 0.008, -0.14, 0.14);
    const targetPitch = clamp(susp.terrainPitch + accelPitch, -0.45, 0.45);
    const cornerRoll = clamp(-steer * speedNorm * 0.12, -0.15, 0.15);
    const targetRoll = clamp(susp.terrainRoll + cornerRoll, -0.38, 0.38);
    this.vehicle.pitchTilt += (targetPitch - this.vehicle.pitchTilt) * Math.min(1, dt * 8);
    this.vehicle.rollTilt += (targetRoll - this.vehicle.rollTilt) * Math.min(1, dt * 8);

    const throttleEffort = Math.abs(throttle);
    const mudSlip = this.vehicle.inMud
      ? clamp(mud * (0.45 + throttleEffort * 0.85 + (this.vehicle.winchActive ? 0.45 : 0)), 0, 1)
      : 0;
    const accelSlip =
      throttleEffort > 0.35 && Math.abs(this.vehicle.speed) < vSpec.topSpeed * 0.65
        ? clamp((Math.abs(accelVal) / 18) * 0.65 + Math.abs(steer) * speedNorm * 0.25, 0, 0.85)
        : 0;
    const targetSlip = Math.max(mudSlip, accelSlip);
    this.vehicle.wheelSlip += (targetSlip - this.vehicle.wheelSlip) * Math.min(1, dt * 10);
    if (this.vehicle.wheelSlip < 0.005) {
      this.vehicle.wheelSlip = 0;
    }

    if (this.vehicleCameraMode === "cab") {
      const lean = wrapAngleRad(this.vehicle.turretYaw - this.vehicle.yaw);
      this.vehicle.turretYaw = wrapAngleRad(
        this.vehicle.yaw + clamp(lean, -CAB_MAX_LEAN_YAW_RAD, CAB_MAX_LEAN_YAW_RAD, 0),
      );
    }

    // Swerving shakes clingers off: at once at high speed, after a moment at the pace a loaded hull allows
    const swerving =
      this.vehicle.clingerCount > 0 &&
      Math.abs(steer) > 0.6 &&
      Math.abs(this.vehicle.speed) >= CLINGER_SHAKE_MIN_SPEED;
    this.clingerShakeSec = swerving ? this.clingerShakeSec + dt : 0;
    if (
      swerving &&
      (Math.abs(this.vehicle.speed) >= 13.0 || this.clingerShakeSec >= CLINGER_SHAKE_SEC)
    ) {
      this.clingerShakeSec = 0;
      this.peelAllVehicleClingers(45, 16);
    }

    // Sync player pose to vehicle
    this.player.x = this.vehicle.x;
    this.player.z = this.vehicle.z;
    this.player.y = this.vehicle.y;
    this.player.yaw = this.vehicle.turretYaw;
    this.player.pitch = this.vehicle.turretPitch;
    this.player.inMud = this.vehicle.inMud;
    this.player.sludgeContamination = Math.max(0, this.player.sludgeContamination - dt * 18);

    // Converge roof HMG turret directly onto the exact 3D point under the 3rd-person crosshair
    this.updateVehicleTurretAim();

    // Bullbar Roadkills & Barrel Ramming
    this.checkVehicleImpacts();
    if (!this.player.inVehicle || this.vehicle.disabledSec > 0) {
      return;
    }

    // Roof HMG Turret
    if (input.fireHeld && this.vehicle.turretCooldownSec <= 0) {
      do {
        this.fireVehicleTurret();
        const carry = Math.min(this.turretCarrySec, this.vehicle.turretCooldownSec);
        this.vehicle.turretCooldownSec -= carry;
        this.turretCarrySec -= carry;
        if (carry <= 0) break;
      } while (this.vehicle.turretCooldownSec <= 0);
    }

    // EMP Shockwave Blast
    if (input.empPressed && this.vehicle.empCooldownSec <= 0) {
      this.triggerVehicleEmp();
    }
  }

  /**
   * Contact response from the push-out vector. A new contact removes the part of the speed driving
   * into the surface, so glancing hits slide and head-on hits stop; staying on the surface then costs
   * mild friction while the nose is turned to run along it.
   */
  private applyVehicleContact(dt: number, pushX: number, pushZ: number): void {
    const v = this.vehicle;
    const pushLen = Math.hypot(pushX, pushZ);
    if (pushLen < 1e-6 || v.speed === 0) {
      return;
    }
    const nx = pushX / pushLen;
    const nz = pushZ / pushLen;
    const travel = Math.sign(v.speed);
    const dirX = Math.sin(v.yaw) * travel;
    const dirZ = Math.cos(v.yaw) * travel;
    const into = Math.min(1, -(dirX * nx + dirZ * nz));
    if (into <= 0) {
      return;
    }
    const isNewContact =
      this.vehicleContactSec <= 0 ||
      nx * this.vehicleContactNx + nz * this.vehicleContactNz < VEHICLE_SAME_SURFACE_DOT;
    this.vehicleContactSec = VEHICLE_CONTACT_MEMORY_SEC;
    this.vehicleContactNx = nx;
    this.vehicleContactNz = nz;

    if (into >= VEHICLE_HEAD_ON_INTO) {
      v.speed = 0;
      return;
    }
    v.speed *= isNewContact
      ? Math.sqrt(1 - into * into)
      : Math.exp(-VEHICLE_SCRAPE_FRICTION * into * dt);

    const alongX = dirX + nx * into;
    const alongZ = dirZ + nz * into;
    const turn = wrapAngleRad(Math.atan2(alongX, alongZ) - Math.atan2(dirX, dirZ));
    const grip = Math.min(1, Math.abs(v.speed) / 5.5);
    const yawDelta = turn * grip * (1 - Math.exp(-VEHICLE_SCRAPE_ALIGN_RATE * dt));
    v.yaw = wrapAngleRad(v.yaw + yawDelta);
    v.turretYaw = wrapAngleRad(v.turretYaw + yawDelta);
  }

  private stepVehicleWinch(dt: number, throttle: number): boolean {
    const classSpec = CLASS_SPECS[this.classId];

    if (!this.vehicle.winchActive || !this.vehicle.winchAnchorId) {
      const anchor = findBestWinchAnchor(
        this.world,
        this.blastGateOpen,
        this.vehicle.x,
        this.vehicle.z,
        this.vehicle.yaw,
      );
      if (!anchor) {
        return false;
      }
      this.attachWinchTo(anchor);
    }

    if (this.vehicle.winchPullingGate && this.blastGateOpen) {
      this.detachWinch();
      this.winchAwaitingRelease = true;
      return false;
    }

    const dx = this.vehicle.winchTargetX - this.vehicle.x;
    const dz = this.vehicle.winchTargetZ - this.vehicle.z;
    const dist = Math.hypot(dx, dz);

    if (dist > WINCH_MAX_RANGE + 5) {
      this.emit({ type: "winch-cable-snap" });
      this.detachWinch();
      this.winchAwaitingRelease = true;
      return false;
    }

    this.winchTickAccumSec += dt;
    if (this.winchTickAccumSec >= 0.18) {
      this.winchTickAccumSec = 0;
      this.emit({ type: "winch-tick", pullingGate: this.vehicle.winchPullingGate });
    }

    if (this.vehicle.winchPullingGate) {
      this.blastGatePullSec += dt * classSpec.winchPullMult;
      if (this.blastGatePullSec >= WINCH_GATE_PULL_SEC) {
        this.openBlastGate();
        this.winchAwaitingRelease = true;
      }
      return false;
    }

    // Pulling toward a sturdy winch pylon — steady, methodical taut-cable draw without catapulting
    if (dist <= 3.2) {
      this.detachWinch();
      this.winchAwaitingRelease = true;
      return false;
    }

    const basePullSpeed = VEHICLE_WINCH_PULL_SPEED * classSpec.winchPullMult;
    const throttleAssist = Math.max(0, throttle) * 0.5;
    const pullSpeed = Math.min(basePullSpeed + 0.5, basePullSpeed + throttleAssist);
    const nx = dx / dist;
    const nz = dz / dist;
    this.winchPullScratch.dx = nx * pullSpeed * dt;
    this.winchPullScratch.dz = nz * pullSpeed * dt;
    this.vehicle.speed += (pullSpeed - this.vehicle.speed) * Math.min(1, dt * 6);

    const targetYaw = Math.atan2(nx, nz);
    const deltaYaw = wrapAngleRad(targetYaw - this.vehicle.yaw);
    const appliedYaw = deltaYaw * Math.min(1, dt * 4.5);
    this.vehicle.yaw = wrapAngleRad(this.vehicle.yaw + appliedYaw);
    this.vehicle.turretYaw = wrapAngleRad(this.vehicle.turretYaw + appliedYaw);
    return true;
  }

  private attachWinchTo(anchor: WinchAnchorDef): void {
    this.vehicle.winchActive = true;
    this.vehicle.winchAnchorId = anchor.id;
    this.vehicle.winchTargetX = anchor.x;
    this.vehicle.winchTargetY = sampleTerrainHeight(anchor.x, anchor.z) + anchor.y;
    this.vehicle.winchTargetZ = anchor.z;
    this.vehicle.winchPullingGate = Boolean(anchor.isBlastGate && !this.blastGateOpen);
    this.winchTickAccumSec = 0;
    this.emit({ type: "winch-tick", pullingGate: this.vehicle.winchPullingGate });
  }

  private detachWinch(): void {
    this.vehicle.winchActive = false;
    this.vehicle.winchAnchorId = null;
    this.vehicle.winchPullingGate = false;
  }

  private canVehicleImpact(): boolean {
    return (
      Math.abs(this.vehicle.speed) >= VEHICLE_ROADKILL_SPEED &&
      this.vehicle.disabledSec <= 0 &&
      this.player.inVehicle
    );
  }

  private canRamBoss(boss: EnemySimState): boolean {
    const readyAt = this.vehicleRamCooldownByEnemyId.get(boss.id);
    return this.canVehicleImpact() && (readyAt === undefined || this.visualTimeSec >= readyAt);
  }

  private checkVehicleImpacts(): void {
    if (!this.canVehicleImpact()) {
      return;
    }

    const fx = Math.sin(this.vehicle.yaw) * Math.sign(this.vehicle.speed || 1);
    const fz = Math.cos(this.vehicle.yaw) * Math.sign(this.vehicle.speed || 1);

    for (const enemy of this.enemies) {
      // Zombies already hanging on the hull are shaken off, not run over
      if (!enemy.alive || enemy.clingingSlot >= 0) continue;
      const dx = enemy.x - this.vehicle.x;
      const dz = enemy.z - this.vehicle.z;
      const maxHitR =
        2.65 + (enemy.kind === "slob-boss" ? BOSS_BODY_RADIUS_M + 0.25 : enemy.radius);
      if (dx * dx + dz * dz > maxHitR * maxHitR) continue;

      if (enemy.kind === "slob-boss") {
        if (!this.canRamBoss(enemy)) {
          continue;
        }
        this.vehicleRamCooldownByEnemyId.set(enemy.id, this.visualTimeSec + 0.5);
        this.damageEnemy(enemy, 95, false, false, false, fx, fz, 5);
        this.vehicle.speed *= -0.35;
        this.damageVehicle(12);
      } else if (enemy.kind === "goon") {
        const ramCooldownUntil = this.vehicleRamCooldownByEnemyId.get(enemy.id);
        if (ramCooldownUntil !== undefined && this.visualTimeSec < ramCooldownUntil) {
          continue;
        }
        this.vehicleRamCooldownByEnemyId.set(enemy.id, this.visualTimeSec + 0.5);
        this.damageEnemy(enemy, 130, false, false, false, fx, fz, 10);
        this.vehicle.speed *= -0.25;
        this.damageVehicle(6);
      } else {
        this.damageEnemy(enemy, 180, false, true, false, fx, fz, 18);
        this.damageVehicle(1.5);
      }

      if (!this.canVehicleImpact()) {
        return;
      }
    }

    for (const barrel of this.barrels) {
      if (barrel.exploded) continue;
      const bdx = barrel.x - this.vehicle.x;
      const bdz = barrel.z - this.vehicle.z;
      if (bdx * bdx + bdz * bdz <= 2.4 * 2.4) {
        this.detonateBarrel(barrel);
        if (!this.canVehicleImpact()) {
          return;
        }
      }
    }
  }

  /** The camera the player is looking through, so shots and pings follow the crosshair. */
  private computeVehicleAimCamera(): VehicleChaseCameraPose {
    const v = this.vehicle;
    if (this.vehicleCameraMode === "cab") {
      return computeVehicleCabCameraPose(
        v.kind,
        v.x,
        v.y - v.mudDepth * VEHICLE_MUD_SINK_M,
        v.z,
        v.yaw,
        v.turretYaw,
        v.turretPitch,
        v.pitchTilt,
        v.rollTilt,
        this.chaseCamScratch,
      );
    }
    return computeVehicleChaseCameraPose(
      this.world.arenaHalfExtent,
      v.x,
      v.y,
      v.z,
      v.turretYaw,
      v.turretPitch,
      this.chaseCamScratch,
    );
  }

  private computeGunPivot(): { x: number; y: number; z: number } {
    const v = this.vehicle;
    return computeVehicleGunPivot(
      v.kind,
      v.x,
      v.y - v.mudDepth * VEHICLE_MUD_SINK_M,
      v.z,
      v.yaw,
      v.pitchTilt,
      v.rollTilt,
      this.gunPivotScratch,
    );
  }

  private updateVehicleTurretAim(): void {
    const cam = this.computeVehicleAimCamera();
    const cosPitch = Math.cos(cam.pitch);
    const dx = Math.sin(cam.yaw) * cosPitch;
    const dy = -Math.sin(cam.pitch);
    const dz = Math.cos(cam.yaw) * cosPitch;

    // Scenery beside the vehicle is ignored in chase view, but anything past the hull can be aimed at
    const minHitDist = this.vehicleCameraMode === "cab" ? 0.4 : 11.2;
    const hullDist =
      ((this.vehicle.x - cam.x) * dx + (this.vehicle.z - cam.z) * dz) /
      Math.max(0.01, dx * dx + dz * dz);
    const minTargetDist = Math.max(0.4, hullDist + 0.3);
    let bestDist = VEHICLE_TURRET_RANGE + 10;

    // 1. World solid walls/buildings + Blast Gate
    for (const box of this.world.colliders) {
      if (this.blastGateOpen && box.kind === "blast-gate") {
        continue;
      }
      const boxTopY =
        box.topY ??
        sampleTerrainHeight(clamp(cam.x, box.minX, box.maxX), clamp(cam.z, box.minZ, box.maxZ)) +
          box.height;
      const dist = rayVsAabbDist(
        cam.x,
        cam.y,
        cam.z,
        dx,
        dy,
        dz,
        box.minX,
        box.maxX,
        -2.5,
        boxTopY,
        box.minZ,
        box.maxZ,
        bestDist,
      );
      if (dist !== null && dist >= minHitDist && dist < bestDist) {
        bestDist = dist;
      }
    }

    // 2. Explosive Red Barrels
    for (const barrel of this.barrels) {
      if (barrel.exploded) continue;
      const hit = rayVsCylinderHit(
        cam.x,
        cam.y,
        cam.z,
        dx,
        dy,
        dz,
        barrel.x,
        this.getStaticBaseY(barrel.id, barrel.x, barrel.z),
        barrel.z,
        0.85,
        1.45,
        bestDist,
      );
      if (hit && hit.dist >= minTargetDist && hit.dist < bestDist) {
        bestDist = hit.dist;
      }
    }

    // 3. Sludge Tendril Nests
    for (const nest of this.nests) {
      if (nest.destroyed) continue;
      const hit = rayVsCylinderHit(
        cam.x,
        cam.y,
        cam.z,
        dx,
        dy,
        dz,
        nest.x,
        this.getStaticBaseY(nest.id, nest.x, nest.z),
        nest.z,
        2.3,
        4.6,
        bestDist,
      );
      if (hit && hit.dist >= minTargetDist && hit.dist < bestDist) {
        bestDist = hit.dist;
      }
    }

    // 4. Alive Enemies & Slob Boss
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      const hit = rayVsCylinderHit(
        cam.x,
        cam.y,
        cam.z,
        dx,
        dy,
        dz,
        enemy.x,
        null,
        enemy.z,
        enemy.radius + 0.2,
        enemy.height,
        bestDist,
      );
      if (hit && hit.dist >= minTargetDist && hit.dist < bestDist) {
        bestDist = hit.dist;
      }
    }

    // 5. 3D terrain raymarch fallback
    const terrainHit = raycastTerrain(cam.x, cam.y, cam.z, dx, dy, dz, bestDist);
    if (terrainHit !== null && terrainHit >= minHitDist && terrainHit < bestDist) {
      bestDist = terrainHit;
    }

    const { x: turretX, y: turretY, z: turretZ } = this.computeGunPivot();
    if (this.vehicle.kind === "thunder") {
      // The camera and the nozzle are metres apart, so a far aim point would leave the end of the
      // flame well off the crosshair. Meet the crosshair where the flame ends instead.
      const fx = cam.x - turretX;
      const fy = cam.y - turretY;
      const fz = cam.z - turretZ;
      const b = fx * dx + fy * dy + fz * dz;
      const c = fx * fx + fy * fy + fz * fz - THUNDER_FLAME_RANGE_M * THUNDER_FLAME_RANGE_M;
      if (c < 0) {
        bestDist = Math.min(bestDist, -b + Math.sqrt(b * b - c));
      }
    }

    const aimX = cam.x + dx * bestDist;
    const aimZ = cam.z + dz * bestDist;
    const aimY = Math.max(sampleTerrainHeight(aimX, aimZ) + 0.05, cam.y + dy * bestDist);
    this.turretAimScratch.x = aimX;
    this.turretAimScratch.y = aimY;
    this.turretAimScratch.z = aimZ;

    const tx = aimX - turretX;
    const ty = aimY - turretY;
    const tz = aimZ - turretZ;
    const horiz = Math.hypot(tx, tz);
    if (horiz > 0.2) {
      this.vehicle.turretAimYaw = Math.atan2(tx, tz);
      this.vehicle.turretAimPitch = clamp(Math.atan2(-ty, horiz), -0.65, 0.65, 0);
    } else {
      this.vehicle.turretAimYaw = this.vehicle.turretYaw;
      this.vehicle.turretAimPitch = clamp(cam.pitch, -0.65, 0.65, 0);
    }
  }

  private fireVehicleTurret(): void {
    this.vehicleGunFiring = true;
    this.fireVehicleGun();
    this.vehicleGunFiring = false;
  }

  private fireVehicleGun(): void {
    const vKind = this.vehicle.kind;
    this.vehicle.turretCooldownSec =
      vKind === "thunder" ? 1 / 12 : vKind === "ambulance" ? 1 / 9 : VEHICLE_TURRET_INTERVAL_SEC;
    if (vKind === "thunder") {
      this.emit({ type: "weapon-fire", weapon: "flamethrower" });
    } else {
      this.emit({ type: "turret-fire", x: this.vehicle.x, z: this.vehicle.z });
    }

    const { x: turretX, y: turretY, z: turretZ } = this.computeGunPivot();
    const classDmgMult = CLASS_SPECS[this.classId].damageMult;

    if (vKind === "thunder") {
      // Thunder Pyro Pickup: Rear-Bed Heavy Flamethrower Turret (cone, occluded by walls, ignites horde + objectives + ground fire!)
      this.vehicle.fuel = Math.max(0, this.vehicle.fuel - 0.04);
      const yaw = this.vehicle.turretAimYaw;
      const flatFx = Math.sin(yaw);
      const flatFz = Math.cos(yaw);
      const flameRange = THUNDER_FLAME_RANGE_M;
      const rangeSq = flameRange * flameRange;
      const coneCos = 0.86;
      const flameDmg = THUNDER_FLAME_DAMAGE * classDmgMult;
      let patchX: number | null = null;
      let patchZ: number | null = null;
      for (const enemy of this.enemies) {
        if (!enemy.alive) continue;
        const edx = enemy.x - turretX;
        const edz = enemy.z - turretZ;
        const dSq = edx * edx + edz * edz;
        if (dSq > rangeSq) continue;
        const dist = Math.sqrt(dSq);
        const dot = dist > 0.01 ? (edx * flatFx + edz * flatFz) / dist : 1;
        if (dot < coneCos) continue;
        if (
          this.isOccludedByWorld(
            turretX,
            turretY,
            turretZ,
            enemy.x,
            enemy.y + enemy.height * 0.55,
            enemy.z,
          )
        ) {
          continue;
        }
        enemy.burnSec = Math.max(enemy.burnSec, 5.0);
        if (patchX === null) {
          patchX = enemy.x;
          patchZ = enemy.z;
        }
        const nx = dist > 0.01 ? edx / dist : flatFx;
        const nz = dist > 0.01 ? edz / dist : flatFz;
        this.damageEnemy(enemy, flameDmg, false, false, false, nx, nz, 2.2);
      }

      // Damage Sludge Nests in cone (with world wall occlusion)
      const nestRangeSq = (flameRange + 2.2) * (flameRange + 2.2);
      for (const nest of this.nests) {
        if (nest.destroyed) continue;
        const ndx = nest.x - turretX;
        const ndz = nest.z - turretZ;
        const dSq = ndx * ndx + ndz * ndz;
        if (dSq > nestRangeSq) continue;
        const dist = Math.sqrt(dSq);
        const dot = dist > 0.01 ? (ndx * flatFx + ndz * flatFz) / dist : 1;
        if (dot < coneCos) continue;
        const nestBaseY = this.getStaticBaseY(nest.id, nest.x, nest.z);
        if (!this.isOccludedByWorld(turretX, turretY, turretZ, nest.x, nestBaseY + 1.8, nest.z)) {
          if (patchX === null) {
            patchX = nest.x;
            patchZ = nest.z;
          }
          this.damageNest(nest, flameDmg);
        }
      }

      // Detonate Explosive Barrels in cone (with world wall occlusion)
      for (const barrel of this.barrels) {
        if (barrel.exploded) continue;
        const bdx = barrel.x - turretX;
        const bdz = barrel.z - turretZ;
        const dSq = bdx * bdx + bdz * bdz;
        if (dSq > rangeSq) continue;
        const dist = Math.sqrt(dSq);
        const dot = dist > 0.01 ? (bdx * flatFx + bdz * flatFz) / dist : 1;
        if (dot < coneCos) continue;
        const barrelBaseY = this.getStaticBaseY(barrel.id, barrel.x, barrel.z);
        if (
          !this.isOccludedByWorld(turretX, turretY, turretZ, barrel.x, barrelBaseY + 0.75, barrel.z)
        ) {
          this.detonateBarrel(barrel);
        }
      }

      // Damage closed Blast Gate in cone (skipping blast-gate collider during LOS check)
      if (!this.blastGateOpen) {
        const closestGateX = clamp(turretX, -9, 9);
        const gx = closestGateX - turretX;
        const gz = this.world.blastGateCenter.z - turretZ;
        const dist = Math.hypot(gx, gz);
        if (dist <= flameRange + 2.5) {
          const dot = dist > 0.01 ? (gx * flatFx + gz * flatFz) / dist : 1;
          const gateBaseY = sampleTerrainHeight(closestGateX, this.world.blastGateCenter.z);
          if (
            dot >= coneCos &&
            !this.isOccludedByWorld(
              turretX,
              turretY,
              turretZ,
              closestGateX,
              gateBaseY + 1.6,
              this.world.blastGateCenter.z,
              true,
            )
          ) {
            this.damageBlastGate(flameDmg * GATE_TURRET_MULT);
          }
        }
      }

      const endX = turretX + flatFx * 16;
      const endZ = turretZ + flatFz * 16;
      this.pushTracerVfx(
        turretX,
        turretY,
        turretZ,
        endX,
        sampleTerrainHeight(endX, endZ) + 0.8,
        endZ,
        "#FF6A1A",
        0.1,
      );
      if (this.flamethrowerFirePatchCooldownSec <= 0) {
        // With nothing caught in the flame, light the ground it is pointed at
        const aimDist = Math.hypot(
          this.turretAimScratch.x - turretX,
          this.turretAimScratch.z - turretZ,
        );
        const groundDist = clamp(aimDist, 5, flameRange * 0.75, 11);
        const fx = patchX ?? turretX + flatFx * groundDist;
        const fz = patchZ ?? turretZ + flatFz * groundDist;
        if (
          patchX !== null ||
          !this.isOccludedByWorld(
            turretX,
            turretY,
            turretZ,
            fx,
            sampleTerrainHeight(fx, fz) + 0.6,
            fz,
          )
        ) {
          this.spawnGroundFirePatch(fx, fz, 2.5, 5.2);
          this.flamethrowerFirePatchCooldownSec = FLAMETHROWER_FIRE_PATCH_COOLDOWN_SEC;
        }
      }
      return;
    }

    const spread = vKind === "ambulance" ? 0.018 : 0.012;
    const yaw = this.vehicle.turretAimYaw + (this.nextRandom() - 0.5) * 2 * spread;
    const pitch = clamp(
      this.vehicle.turretAimPitch + (this.nextRandom() - 0.5) * 2 * spread,
      -0.65,
      0.65,
    );
    const dx = Math.sin(yaw) * Math.cos(pitch);
    const dy = -Math.sin(pitch);
    const dz = Math.cos(yaw) * Math.cos(pitch);
    const baseDmg = vKind === "ambulance" ? AMBULANCE_SMG_DAMAGE : VEHICLE_TURRET_DAMAGE;
    const damage = baseDmg * classDmgMult;

    // Alternate left & right twin barrel tips so tracers erupt visibly from the rotating barrels
    const mount = VEHICLE_GUN_MOUNTS[vKind];
    const barrelSide = this.turretBarrelParity * mount.barrelSide;
    if (this.turretBarrelParity < 0) {
      this.vehicle.turretRecoilLeft = 1;
    } else {
      this.vehicle.turretRecoilRight = 1;
    }
    this.turretBarrelParity = -this.turretBarrelParity;
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    const muzzleX = turretX + dx * mount.muzzle + rightX * barrelSide;
    const muzzleY = turretY + dy * mount.muzzle + 0.04;
    const muzzleZ = turretZ + dz * mount.muzzle + rightZ * barrelSide;

    this.fireHitscanRay(
      turretX,
      turretY,
      turretZ,
      dx,
      dy,
      dz,
      vKind === "ambulance" ? 75 : VEHICLE_TURRET_RANGE,
      damage,
      vKind === "ambulance" ? 2.5 : 4.5,
      vKind === "ambulance" ? "#7CF6FF" : "#FFCC55",
      muzzleX,
      muzzleY,
      muzzleZ,
    );
  }

  private findFreeClingerSlot(): -1 | 0 | 1 | 2 | 3 {
    let mask = 0;
    for (const e of this.enemies) {
      if (e.alive && e.clingingSlot >= 0) {
        mask |= 1 << e.clingingSlot;
      }
    }
    for (let s = 0; s < CLINGER_MAX_COUNT; s += 1) {
      if ((mask & (1 << s)) === 0) {
        return s as 0 | 1 | 2 | 3;
      }
    }
    return -1;
  }

  private recountVehicleClingers(): void {
    let count = 0;
    for (const e of this.enemies) {
      if (e.alive && e.clingingSlot >= 0) {
        count += 1;
      }
    }
    this.vehicle.clingerCount = count;
  }

  private positionClingerOnVehicle(enemy: EnemySimState): void {
    if (enemy.clingingSlot < 0) {
      return;
    }
    const offset = CLINGER_OFFSETS[enemy.clingingSlot] ?? [0, 1.9];
    const cosY = Math.cos(this.vehicle.yaw);
    const sinY = Math.sin(this.vehicle.yaw);
    enemy.x = this.vehicle.x + offset[0] * cosY + offset[1] * sinY;
    enemy.z = this.vehicle.z - offset[0] * sinY + offset[1] * cosY;
    enemy.y = this.vehicle.y + 0.55;
    enemy.yaw = Math.atan2(this.vehicle.x - enemy.x, this.vehicle.z - enemy.z);
  }

  private peelAllVehicleClingers(damage: number, knockback: number): void {
    for (const enemy of this.enemies) {
      if (!enemy.alive || enemy.clingingSlot < 0) continue;
      enemy.clingingSlot = -1;
      enemy.climbingProgress = 0;
      const dx = enemy.x - this.vehicle.x;
      const dz = enemy.z - this.vehicle.z;
      const dist = Math.max(0.01, Math.hypot(dx, dz));
      const nx = dx / dist;
      const nz = dz / dist;
      if (damage > 0) {
        this.damageEnemy(enemy, damage, false, false, false, nx, nz, knockback);
      } else {
        enemy.vx += nx * knockback;
        enemy.vz += nz * knockback;
      }
    }
    this.vehicle.clingerCount = 0;
  }

  triggerVehicleEmp(): boolean {
    if (
      (this.mode !== "playing" && this.mode !== "hub") ||
      this.vehicle.disabledSec > 0 ||
      this.vehicle.empCooldownSec > 0
    ) {
      return false;
    }
    const vSpec = VEHICLE_SPECS[this.vehicle.kind];
    this.vehicle.empCooldownSec = vSpec.specialCooldownSec;
    this.vehicle.empFlashSec = 0.65;
    this.emit({ type: "emp-blast" });

    if (this.vehicle.kind === "thunder") {
      // Thunder Afterburner Flame Ring + 2.5s speed boost + peels clingers
      this.vehicle.boostSec = 2.5;
      this.peelAllVehicleClingers(125, 18);
      this.pushExplosionVfx(this.vehicle.x, this.vehicle.y + 1.1, this.vehicle.z, 11, "#FF5A1F");
      for (let a = 0; a < 3; a += 1) {
        const ang = (a / 3) * Math.PI * 2 + this.vehicle.yaw;
        this.spawnGroundFirePatch(
          this.vehicle.x + Math.sin(ang) * 4.2,
          this.vehicle.z + Math.cos(ang) * 4.2,
          2.6,
          5.5,
        );
      }
      for (const enemy of this.enemies) {
        if (!enemy.alive) continue;
        const dx = enemy.x - this.vehicle.x;
        const dz = enemy.z - this.vehicle.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= 11) {
          enemy.burnSec = Math.max(enemy.burnSec, 5.0);
          const nx = dist > 0.01 ? dx / dist : 0;
          const nz = dist > 0.01 ? dz / dist : 1;
          this.damageEnemy(enemy, 125, false, false, false, nx, nz, 16);
        }
      }
      for (const barrel of this.barrels) {
        if (barrel.exploded) continue;
        if (Math.hypot(barrel.x - this.vehicle.x, barrel.z - this.vehicle.z) <= 11) {
          this.detonateBarrel(barrel);
        }
      }
      return true;
    }

    if (this.vehicle.kind === "ambulance") {
      // Ambulance #274 Pulsing Healing Aura (+38 HP & cyan overheal up to 130, peels clingers!)
      this.vehicle.healAuraSec = 4.0;
      this.peelAllVehicleClingers(55, 16);
      this.emit({ type: "ambulance-heal-pulse", x: this.vehicle.x, z: this.vehicle.z });
      this.pushExplosionVfx(this.vehicle.x, this.vehicle.y + 1.2, this.vehicle.z, 11, "#32D94E");
      if (!this.player.downed) {
        const healCap = Math.max(this.player.maxHp, this.player.hp, 130);
        this.player.hp = Math.min(healCap, this.player.hp + 38);
        this.player.sludgeContamination = 0;
      }
      for (const mate of this.squadmates) {
        if (!mate.downed) {
          mate.hp = Math.min(mate.maxHp, mate.hp + 38);
        }
      }
      for (const enemy of this.enemies) {
        if (!enemy.alive) continue;
        const dx = enemy.x - this.vehicle.x;
        const dz = enemy.z - this.vehicle.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= 11) {
          const nx = dist > 0.01 ? dx / dist : 0;
          const nz = dist > 0.01 ? dz / dist : 1;
          this.damageEnemy(enemy, 55, false, false, false, nx, nz, 16);
        }
      }
      return true;
    }

    // Maverick 4x4: EMP Shockwave Blast + peels all clingers!
    this.peelAllVehicleClingers(110, 18);
    this.pushExplosionVfx(
      this.vehicle.x,
      this.vehicle.y + 1.2,
      this.vehicle.z,
      VEHICLE_EMP_RADIUS,
      "#3DE8FF",
    );

    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      const dx = enemy.x - this.vehicle.x;
      const dz = enemy.z - this.vehicle.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= VEHICLE_EMP_RADIUS) {
        const nx = dist > 0.01 ? dx / dist : 0;
        const nz = dist > 0.01 ? dz / dist : 1;
        if (
          enemy.kind === "slob-boss" &&
          (enemy.bossAttackKind === "charge-windup" || enemy.bossAttackKind === "charge-rush")
        ) {
          enemy.bossAttackKind = "charge-stun";
          enemy.bossAttackTimerSec = BOSS_CHARGE_STUN_SEC;
          this.bossChargeLane.active = false;
          this.bossChargeLane.progress = 0;
          this.emit({ type: "boss-attack", kind: "charge-crash", x: enemy.x, z: enemy.z });
          this.setRadio(
            "LEON DORSEY",
            "EMP scrambled the Slob's Bull Rush! Light up its glowing pustules!",
            3.2,
          );
        }
        this.damageEnemy(enemy, 110, false, false, false, nx, nz, 16);
      }
    }

    for (const barrel of this.barrels) {
      if (barrel.exploded) continue;
      if (Math.hypot(barrel.x - this.vehicle.x, barrel.z - this.vehicle.z) <= VEHICLE_EMP_RADIUS) {
        this.detonateBarrel(barrel);
      }
    }
    return true;
  }

  private triggerVehicleHorn(): void {
    this.vehicle.hornCooldownSec = VEHICLE_HORN_COOLDOWN_SEC;
    this.emit({ type: "vehicle-horn" });
    const alertRadSq = VEHICLE_HORN_ALERT_RADIUS * VEHICLE_HORN_ALERT_RADIUS;
    let nearestAlerted: EnemySimState | null = null;
    let bestDistSq = alertRadSq;
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      const dx = enemy.x - this.vehicle.x;
      const dz = enemy.z - this.vehicle.z;
      const dSq = dx * dx + dz * dz;
      if (dSq <= alertRadSq) {
        enemy.yaw = Math.atan2(this.vehicle.x - enemy.x, this.vehicle.z - enemy.z);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          nearestAlerted = enemy;
        }
      }
    }
    if (nearestAlerted) {
      this.emit({
        type: "zombie-vocal",
        kind: nearestAlerted.kind,
        x: nearestAlerted.x,
        z: nearestAlerted.z,
      });
    }
  }

  private damageVehicle(amount: number, hitX?: number, hitZ?: number): void {
    if (this.godMode || this.vehicle.disabledSec > 0) {
      return;
    }
    if (amount > 0) {
      this.emit({
        type: "vehicle-hull-hit",
        x: hitX ?? this.vehicle.x,
        z: hitZ ?? this.vehicle.z,
      });
    }
    this.vehicle.armor = Math.max(0, this.vehicle.armor - amount);
    if (this.vehicle.armor <= 0) {
      this.vehicle.disabledSec = VEHICLE_DISABLED_RECOVER_SEC;
      this.vehicle.wrecked = true;
      this.vehicle.speed = 0;
      this.peelAllVehicleClingers(0, 6);
      this.detachWinch();
      this.resetInteractHold(false);
      this.pushExplosionVfx(this.vehicle.x, this.vehicle.y + 1.3, this.vehicle.z, 4.5, "#FF5A1F");
      if (this.player.inVehicle) {
        this.setInVehicle(false);
        this.emit({ type: "vehicle-toggle", entered: false });
      }
      const vName = VEHICLE_SPECS[this.vehicle.kind].shortName;
      this.setRadio(
        vName,
        `Armor breached! Ejecting — ${vName} auto-recovers in 6s (or repair at hood).`,
        5.5,
      );
    }
  }

  private findSafeVehicleExitPose(): { readonly x: number; readonly z: number } {
    const fwdX = Math.sin(this.vehicle.yaw);
    const fwdZ = Math.cos(this.vehicle.yaw);
    const rightX = Math.cos(this.vehicle.yaw);
    const rightZ = -Math.sin(this.vehicle.yaw);
    const diag = Math.SQRT1_2;
    const offsets: readonly (readonly [number, number])[] = [
      [-rightX * 3.1, -rightZ * 3.1],
      [rightX * 3.1, rightZ * 3.1],
      [-fwdX * 3.6, -fwdZ * 3.6],
      [fwdX * 3.6, fwdZ * 3.6],
      [(-rightX - fwdX) * diag * 3.3, (-rightZ - fwdZ) * diag * 3.3],
      [(rightX - fwdX) * diag * 3.3, (rightZ - fwdZ) * diag * 3.3],
      [(-rightX + fwdX) * diag * 3.3, (-rightZ + fwdZ) * diag * 3.3],
      [(rightX + fwdX) * diag * 3.3, (rightZ + fwdZ) * diag * 3.3],
    ];
    for (const [ox, oz] of offsets) {
      const targetX = this.vehicle.x + ox;
      const targetZ = this.vehicle.z + oz;
      const candidate = this.resolveDynamicCollisions(
        targetX,
        targetZ,
        PLAYER_RADIUS,
        true,
        true,
        true,
      );
      if (
        !candidate.collided &&
        !this.isOccludedByWorld(
          this.vehicle.x,
          this.vehicle.y + 1.0,
          this.vehicle.z,
          candidate.x,
          sampleTerrainHeight(candidate.x, candidate.z) + 1.0,
          candidate.z,
        )
      ) {
        return { x: candidate.x, z: candidate.z };
      }
    }
    // Safe fallback stays at vehicle center so exiting never teleports across a closed Blast Gate or wall
    const fallback = resolveCircleWorldCollisions(
      this.world,
      this.blastGateOpen,
      this.vehicle.x,
      this.vehicle.z,
      PLAYER_RADIUS,
      this.collisionScratch,
    );
    return { x: fallback.x, z: fallback.z };
  }

  // ============================================================================
  // Class Deployables (Operator Drone & Defender Barricade)
  // ============================================================================

  private stepDrone(dt: number): void {
    this.drone.beamFlashSec = Math.max(0, this.drone.beamFlashSec - dt);
    if (!this.drone.active) {
      this.droneRepairBeam.active = false;
      this.sentinelOrbActive = false;
      return;
    }

    this.drone.remainingSec -= dt;
    if (this.drone.remainingSec <= 0) {
      this.drone.active = false;
      this.drone.remainingSec = 0;
      this.droneRepairBeam.active = false;
      this.sentinelOrbActive = false;
      return;
    }

    const opMorph = this.selectedMorphs.operator;
    const isOverclock = !this.sentinelOrbActive && opMorph === "operator-overclock";
    const isEmpDrone = !this.sentinelOrbActive && opMorph === "operator-emp-drone";

    if (this.sentinelOrbActive) {
      // Strike Lv 10 Plasma Sentinel Orb stays stationary & rotates scanning for targets
      this.drone.y =
        sampleTerrainHeight(this.drone.x, this.drone.z) +
        2.1 +
        Math.sin(this.visualTimeSec * 4.5) * 0.16;
      this.drone.yaw = wrapAngleRad(this.drone.yaw + dt * 3.0);
      this.droneRepairBeam.active = false;
    } else {
      // Hover as a forward-left wingman beside player/vehicle so the drone stays cleanly framed
      const fx = Math.sin(this.player.yaw);
      const fz = Math.cos(this.player.yaw);
      const rightX = Math.cos(this.player.yaw);
      const rightZ = -Math.sin(this.player.yaw);
      const orbitAngle = this.visualTimeSec * 1.9;
      const anchorX = this.player.x + fx * 5.4 - rightX * 2.3;
      const anchorZ = this.player.z + fz * 5.4 - rightZ * 2.3;
      const targetX = anchorX + Math.cos(orbitAngle) * 1.1;
      const targetZ = anchorZ + Math.sin(orbitAngle) * 1.1;
      const droneBound = this.world.arenaHalfExtent - 1.5;
      this.drone.x = clamp(
        this.drone.x + (targetX - this.drone.x) * Math.min(1, dt * 5),
        -droneBound,
        droneBound,
      );
      this.drone.z = clamp(
        this.drone.z + (targetZ - this.drone.z) * Math.min(1, dt * 5),
        -droneBound,
        droneBound,
      );
      this.drone.y =
        Math.max(this.player.y, sampleTerrainHeight(this.drone.x, this.drone.z)) +
        2.65 +
        Math.sin(this.visualTimeSec * 3.2) * 0.22;
      this.drone.yaw = wrapAngleRad(this.drone.yaw + dt * 1.8);

      // Repair active vehicle passively while Operator Drone is active
      const repairRate = isOverclock ? 22 : DRONE_REPAIR_PER_SEC;
      if (this.vehicle.armor < this.vehicle.maxArmor) {
        this.vehicle.armor = Math.min(this.vehicle.maxArmor, this.vehicle.armor + repairRate * dt);
        if (this.vehicle.disabledSec > 0 && this.vehicle.armor >= this.vehicle.maxArmor * 0.35) {
          this.vehicle.disabledSec = 0;
          this.vehicle.wrecked = false;
        }
        const distToVehicle = Math.hypot(
          this.drone.x - this.vehicle.x,
          this.drone.z - this.vehicle.z,
        );
        if (distToVehicle <= DRONE_REPAIR_BEAM_RANGE) {
          this.droneRepairBeam.active = true;
          this.droneRepairBeam.fromX = this.drone.x;
          this.droneRepairBeam.fromY = this.drone.y - 0.15;
          this.droneRepairBeam.fromZ = this.drone.z;
          this.droneRepairBeam.toX = this.vehicle.x;
          this.droneRepairBeam.toY = this.vehicle.y + 1.4;
          this.droneRepairBeam.toZ = this.vehicle.z;
        } else {
          this.droneRepairBeam.active = false;
        }
      } else {
        this.droneRepairBeam.active = false;
      }

      // Operator Lv 5 EMP Arc Drone pulses radial EMP every 3.5s
      if (isEmpDrone) {
        this.droneEmpPulseTimerSec -= dt;
        if (this.droneEmpPulseTimerSec <= 0) {
          this.droneEmpPulseTimerSec = 3.5;
          this.emit({ type: "shock-zap", x: this.drone.x, z: this.drone.z });
          this.pushExplosionVfx(this.drone.x, this.drone.y - 0.5, this.drone.z, 8.0, "#3DE8FF");
          for (const e of this.enemies) {
            if (!e.alive) continue;
            const d = Math.hypot(e.x - this.drone.x, e.z - this.drone.z);
            if (d <= 8.0) {
              if (e.kind !== "slob-boss") {
                e.staggerSec = Math.max(e.staggerSec, 0.75);
              } else if (
                e.bossAttackKind === "charge-windup" ||
                e.bossAttackKind === "charge-rush"
              ) {
                e.bossAttackKind = "charge-stun";
                e.bossAttackTimerSec = BOSS_CHARGE_STUN_SEC;
                this.bossChargeLane.active = false;
                this.bossChargeLane.progress = 0;
                this.emit({ type: "boss-attack", kind: "charge-crash", x: e.x, z: e.z });
              }
              this.damageEnemy(e, 65, false, false, false, 0, 0, 4, true);
            }
          }
        }
      }
    }

    // Zap nearest alive zombie within 22m
    this.drone.fireCooldownSec = Math.max(0, this.drone.fireCooldownSec - dt);
    if (this.drone.fireCooldownSec > 0) {
      return;
    }

    let target: EnemySimState | null = null;
    let bestDistSq = DRONE_RANGE * DRONE_RANGE;
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      const edx = enemy.x - this.drone.x;
      const edz = enemy.z - this.drone.z;
      const distSq = edx * edx + edz * edz;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        target = enemy;
      }
    }

    if (target) {
      const targetY = target.y + target.height * 0.65;
      this.drone.fireCooldownSec = this.sentinelOrbActive
        ? 0.28
        : isOverclock
          ? DRONE_FIRE_INTERVAL_SEC / 1.5
          : DRONE_FIRE_INTERVAL_SEC;
      this.drone.beamTargetX = target.x;
      this.drone.beamTargetY = targetY;
      this.drone.beamTargetZ = target.z;
      this.drone.beamFlashSec = 0.14;
      this.drone.yaw = Math.atan2(target.x - this.drone.x, target.z - this.drone.z);
      this.emit({ type: "drone-fire" });
      this.pushTracerVfx(
        this.drone.x,
        this.drone.y,
        this.drone.z,
        target.x,
        targetY,
        target.z,
        this.sentinelOrbActive ? "#FF5A1F" : isEmpDrone ? "#3DE8FF" : "#F59E20",
        0.1,
      );
      const dx = target.x - this.drone.x;
      const dz = target.z - this.drone.z;
      const dist = Math.max(0.01, Math.sqrt(bestDistSq));
      const floodMult = this.getFloodlightDamageMult(target.x, target.z, false);
      const shotDmg = this.sentinelOrbActive ? 42 : DRONE_DAMAGE;
      this.damageEnemy(target, shotDmg * floodMult, false, false, false, dx / dist, dz / dist, 2.5);
      if (isEmpDrone && target.alive && target.kind !== "slob-boss") {
        target.staggerSec = Math.max(target.staggerSec, 0.75);
      }
    }
  }

  private stepBarricade(dt: number): void {
    if (!this.barricade.active) {
      return;
    }
    this.barricade.remainingSec -= dt;
    if (this.barricade.remainingSec <= 0) {
      this.barricade.active = false;
      this.barricade.remainingSec = 0;
      return;
    }

    const defMorph = this.selectedMorphs.defender;
    const isAegis = defMorph === "defender-aegis";
    const isTriad = defMorph === "defender-triad";
    if (isAegis) {
      // Mobile player-anchored shield dome moves with Cato
      this.barricade.x = this.player.x;
      this.barricade.z = this.player.z;
      this.barricade.yaw = this.player.yaw;
    }

    this.barricadeArcCooldownSec = Math.max(0, this.barricadeArcCooldownSec - dt);
    const effRadius = isTriad ? 8.5 : BARRICADE_RADIUS;
    const effDps = isTriad ? 68 : BARRICADE_DPS;
    const barricadeRadSq = effRadius * effRadius;
    let arcTarget: EnemySimState | null = null;
    let arcBestDistSq = barricadeRadSq;
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      const dx = enemy.x - this.barricade.x;
      const dz = enemy.z - this.barricade.z;
      const dSq = dx * dx + dz * dz;
      if (dSq <= barricadeRadSq) {
        if (dSq <= arcBestDistSq) {
          arcBestDistSq = dSq;
          arcTarget = enemy;
        }
        this.damageEnemy(enemy, effDps * dt, false, false, false, 0, 0, 0, true);
      }
    }

    if (arcTarget && arcTarget.alive && this.barricadeArcCooldownSec <= 0) {
      this.barricadeArcCooldownSec = isTriad ? 0.25 : BARRICADE_ARC_INTERVAL_SEC;
      const baseY = sampleTerrainHeight(this.barricade.x, this.barricade.z) + 1.45;
      this.emit({ type: "shock-zap", x: this.barricade.x, z: this.barricade.z });
      this.pushTracerVfx(
        this.barricade.x,
        baseY,
        this.barricade.z,
        arcTarget.x,
        arcTarget.y + arcTarget.height * 0.65,
        arcTarget.z,
        "#7CF6FF",
        0.11,
      );
      if (arcTarget.kind !== "slob-boss") {
        arcTarget.staggerSec = Math.max(arcTarget.staggerSec, 0.18);
        arcTarget.staggerPitch = -0.18;
      }
    }
  }

  private isPlayerInMedicHealDome(): boolean {
    if (!this.medicHealDome.active) {
      return false;
    }
    const dx = this.player.x - this.medicHealDome.x;
    const dz = this.player.z - this.medicHealDome.z;
    return dx * dx + dz * dz <= this.medicHealDome.radius * this.medicHealDome.radius;
  }

  private stepMedicHealDome(dt: number): void {
    const isCastTick = this.medicDomeCastTick;
    this.medicDomeCastTick = false;
    if (!this.medicHealDome.active) {
      return;
    }
    this.medicHealDome.remainingSec -= dt;
    if (this.medicHealDome.remainingSec <= 0) {
      this.medicHealDome.active = false;
      this.medicHealDome.remainingSec = 0;
      return;
    }
    const isOvercharge = this.selectedMorphs.medic === "medic-overcharge-dome";
    const hotRate = isOvercharge ? 8 : MEDIC_HEAL_DOME_HOT_DPS;
    const hpCap = isOvercharge ? Math.max(this.player.maxHp, 140) : this.player.maxHp;
    if (this.isPlayerInMedicHealDome()) {
      this.player.sludgeContamination = 0;
      if (!isCastTick && this.player.hp > 0 && this.player.hp < hpCap) {
        this.player.hp = Math.min(hpCap, this.player.hp + hotRate * dt);
      }
    }
    if (isOvercharge) {
      const rSq = this.medicHealDome.radius * this.medicHealDome.radius;
      for (const mate of this.squadmates) {
        if (mate.downed) continue;
        const dx = mate.x - this.medicHealDome.x;
        const dz = mate.z - this.medicHealDome.z;
        if (dx * dx + dz * dz <= rSq) {
          mate.hp = Math.min(mate.maxHp, mate.hp + hotRate * dt);
        }
      }
    }
  }

  private stepBaitLure(dt: number): void {
    if (!this.baitLure.active) {
      return;
    }
    this.baitLure.ttlSec -= dt;
    if (this.baitLure.ttlSec <= 0) {
      const lx = this.baitLure.x;
      const ly = this.baitLure.y + 0.5;
      const lz = this.baitLure.z;
      this.baitLure.active = false;
      this.baitLure.ttlSec = 0;
      this.triggerAreaExplosion(lx, ly, lz, 6.5, 160, "grenade", "#FF4E6B", false, 18);
    }
  }

  private stepSludgeEye(dt: number): void {
    if (OPERATION_SPECS[this.operationId].missionTemplate !== "motel-retrieval") {
      return;
    }
    if (this.sludgeEyeTimerSec > 0) {
      this.sludgeEyeTimerSec = Math.max(0, this.sludgeEyeTimerSec - dt);
      if (this.sludgeEyeTimerSec === 0) {
        if (this.sludgeEyePhase === "dormant") {
          this.setSludgeEyePhase("watching");
        } else if (this.sludgeEyePhase === "watching") {
          this.setSludgeEyePhase("surge");
        } else if (this.sludgeEyePhase === "surge") {
          this.setSludgeEyePhase(this.stage === "extraction" ? "cataclysm" : "watching");
        } else {
          // Cataclysm periodic surge pulse
          this.sludgeEyeTimerSec = 25;
          this.emit({ type: "perimeter-alarm" });
        }
      }
    }
  }

  private stepGroundFirePatches(dt: number): void {
    if (this.groundFirePatches.length === 0) {
      return;
    }
    for (const patch of this.groundFirePatches) {
      for (const enemy of this.enemies) {
        if (!enemy.alive) continue;
        const dx = enemy.x - patch.x;
        const dz = enemy.z - patch.z;
        const maxR = patch.radius + enemy.radius;
        if (
          dx * dx + dz * dz <= maxR * maxR &&
          !this.isOccludedByWorld(patch.x, patch.y + 0.45, patch.z, enemy.x, enemy.y + 0.7, enemy.z)
        ) {
          enemy.burnSec = Math.max(enemy.burnSec, 2.5);
          this.damageEnemy(enemy, GROUND_FIRE_DPS * dt, false, false, false, 0, 0, 0, true);
        }
      }
    }
  }

  // ============================================================================
  // Helipad Choke-Point Fortifications & Lingering Acid Puddles
  // ============================================================================

  private findNearbyUnbuiltFortification(
    x: number,
    z: number,
    radius: number,
  ): FortificationSlotState | null {
    let best: FortificationSlotState | null = null;
    let bestDistSq = radius * radius;
    for (const fort of this.fortifications) {
      if (fort.built) {
        continue;
      }
      const dx = fort.x - x;
      const dz = fort.z - z;
      const distSq = dx * dx + dz * dz;
      if (distSq <= bestDistSq) {
        bestDistSq = distSq;
        best = fort;
      }
    }
    return best;
  }

  private findNearbyBuildableFortification(
    x: number,
    z: number,
    radius: number,
  ): FortificationSlotState | null {
    let best: FortificationSlotState | null = null;
    let bestDistSq = radius * radius;
    for (const fort of this.fortifications) {
      if (fort.built || this.spareParts < fort.cost) {
        continue;
      }
      const dx = fort.x - x;
      const dz = fort.z - z;
      const distSq = dx * dx + dz * dz;
      if (distSq <= bestDistSq) {
        bestDistSq = distSq;
        best = fort;
      }
    }
    return best;
  }

  private findNearbyRepairableFortification(
    x: number,
    z: number,
    radius: number,
  ): FortificationSlotState | null {
    let best: FortificationSlotState | null = null;
    let bestDistSq = radius * radius;
    for (const fort of this.fortifications) {
      const needsAmmo = fort.maxAmmo > 0 && fort.ammo < fort.maxAmmo;
      if (!fort.built || (fort.hp >= fort.maxHp && !needsAmmo)) {
        continue;
      }
      const dx = fort.x - x;
      const dz = fort.z - z;
      const distSq = dx * dx + dz * dz;
      if (distSq <= bestDistSq) {
        bestDistSq = distSq;
        best = fort;
      }
    }
    return best;
  }

  private repairFortification(slot: FortificationSlotState): boolean {
    const needsHp = slot.hp < slot.maxHp;
    const isEmptyAmmo = slot.maxAmmo > 0 && slot.ammo === 0;
    const needsPartialAmmo = slot.maxAmmo > 0 && slot.ammo > 0 && slot.ammo < slot.maxAmmo;
    if (!slot.built || (!needsHp && !isEmptyAmmo && !needsPartialAmmo)) {
      return false;
    }
    if (isEmptyAmmo) {
      if (this.spareParts < 1) {
        if (!needsHp) {
          this.setRadio("LEON DORSEY", `Need 1 Spare Part to reload ${slot.label}!`, 2.8);
          return false;
        }
        slot.hp = slot.maxHp;
        slot.flashSec = 0.35;
        this.emit({ type: "fortification-built", kind: slot.kind });
        this.setRadio(
          "LEON DORSEY",
          `${slot.label} patched! Need 1 Spare Part to reload empty ammo.`,
          3.2,
        );
        return true;
      }
      this.spareParts -= 1;
    }
    slot.hp = slot.maxHp;
    if (slot.maxAmmo > 0) {
      slot.ammo = slot.maxAmmo;
      slot.heat = 0;
      slot.overheatedSec = 0;
    }
    slot.flashSec = 0.35;
    this.emit({ type: "fortification-built", kind: slot.kind });
    this.setRadio("LEON DORSEY", `${slot.label} repaired & reloaded to full strength!`, 3.2);
    return true;
  }

  private tryBuildFortification(slot: FortificationSlotState): boolean {
    if (slot.built || this.spareParts < slot.cost) {
      return false;
    }
    this.spareParts -= slot.cost;
    slot.built = true;
    slot.hp = slot.maxHp;
    slot.maxAmmo = FORTIFICATION_MAX_AMMO[slot.kind];
    slot.ammo = slot.maxAmmo;
    slot.heat = 0;
    slot.overheatedSec = 0;
    slot.activeSec = 0;
    slot.fireCooldownSec = 0;
    slot.flashSec = 0.35;
    this.emit({ type: "fortification-built", kind: slot.kind });
    this.setRadio("LEON DORSEY", `${slot.label} deployed! Hold that choke point!`, 3.6);
    return true;
  }

  isIlluminatedByFloodlight(x: number, z: number): boolean {
    const radSq = FLOODLIGHT_RADIUS * FLOODLIGHT_RADIUS;
    for (let i = 0; i < this.fortifications.length; i += 1) {
      const fort = this.fortifications[i];
      if (!fort || !fort.built || fort.kind !== "floodlight-generator") {
        continue;
      }
      const dx = x - fort.x;
      const dz = z - fort.z;
      if (dx * dx + dz * dz <= radSq) {
        return true;
      }
    }
    return false;
  }

  private getFloodlightDamageMult(x: number, z: number, crit: boolean): number {
    if (!this.isIlluminatedByFloodlight(x, z)) {
      return 1;
    }
    return crit ? FLOODLIGHT_DAMAGE_MULT * FLOODLIGHT_CRIT_AMP_MULT : FLOODLIGHT_DAMAGE_MULT;
  }

  private stepFortifications(dt: number): void {
    const wireRadSq = BARBED_WIRE_RADIUS * BARBED_WIRE_RADIUS;
    const coilRadSq = SHOCK_COIL_RADIUS * SHOCK_COIL_RADIUS;
    const turretRangeSq = AUTO_TURRET_RANGE * AUTO_TURRET_RANGE;
    const fortMeleeRadSq = FORTIFICATION_MELEE_RADIUS * FORTIFICATION_MELEE_RADIUS;

    for (const fort of this.fortifications) {
      fort.flashSec = Math.max(0, fort.flashSec - dt);
      if (!fort.built) {
        continue;
      }

      // Enemies adjacent to built fortifications chip away structural HP until breached
      let wearDps = 0;
      for (const enemy of this.enemies) {
        if (!enemy.alive || enemy.emergeSec > 0) continue;
        const edx = enemy.x - fort.x;
        const edz = enemy.z - fort.z;
        if (edx * edx + edz * edz <= fortMeleeRadSq) {
          wearDps +=
            enemy.kind === "goon" || enemy.kind === "slob-boss"
              ? FORTIFICATION_MELEE_DPS * 2
              : FORTIFICATION_MELEE_DPS;
        }
      }
      if (wearDps > 0) {
        fort.hp = Math.max(0, fort.hp - wearDps * dt);
        if (fort.hp <= 0) {
          fort.hp = 0;
          fort.built = false;
          fort.activeSec = 0;
          fort.flashSec = 0.4;
          this.pushExplosionVfx(
            fort.x,
            this.getStaticBaseY(fort.id, fort.x, fort.z) + 1.0,
            fort.z,
            3.2,
            "#FF6B2B",
          );
          this.setRadio(
            "LEON DORSEY",
            `${fort.label} breached! Rebuild or ping squad to repair!`,
            4.2,
            true,
          );
          continue;
        }
      }

      fort.activeSec += dt;
      fort.fireCooldownSec = Math.max(0, fort.fireCooldownSec - dt);

      if (fort.kind === "barbed-wire") {
        for (const enemy of this.enemies) {
          if (!enemy.alive) continue;
          const dx = enemy.x - fort.x;
          const dz = enemy.z - fort.z;
          if (dx * dx + dz * dz <= wireRadSq) {
            this.damageEnemy(enemy, BARBED_WIRE_DPS * dt, false, false, false, 0, 0, 0, true);
          }
        }
        continue;
      }

      if (fort.kind === "shock-coil") {
        let shockedAny: EnemySimState | null = null;
        const canStaggerPulse = fort.fireCooldownSec <= 0;
        for (const enemy of this.enemies) {
          if (!enemy.alive) continue;
          const dx = enemy.x - fort.x;
          const dz = enemy.z - fort.z;
          if (dx * dx + dz * dz <= coilRadSq) {
            if (!shockedAny) {
              shockedAny = enemy;
            }
            if (canStaggerPulse && enemy.kind !== "slob-boss") {
              enemy.staggerSec = Math.max(enemy.staggerSec, 0.24);
              enemy.staggerPitch = -0.22;
            }
            this.damageEnemy(enemy, SHOCK_COIL_DPS * dt, false, false, false, 0, 0, 0, true);
          }
        }
        if (canStaggerPulse && shockedAny) {
          fort.fireCooldownSec = 0.65;
          fort.flashSec = 0.22;
          this.emit({ type: "shock-zap", x: fort.x, z: fort.z });
          const coilY = this.getStaticBaseY(fort.id, fort.x, fort.z) + 1.55;
          const targetY = shockedAny.y + shockedAny.height * 0.65;
          this.pushTracerVfx(
            fort.x,
            coilY,
            fort.z,
            shockedAny.x,
            targetY,
            shockedAny.z,
            "#3DE8FF",
            0.1,
          );
        }
        continue;
      }

      if (fort.kind === "floodlight-generator") {
        fort.flashSec = 0;
        continue;
      }

      if (fort.kind === "saw-trap") {
        const sawRadSq = SAW_TRAP_RADIUS * SAW_TRAP_RADIUS;
        for (const enemy of this.enemies) {
          if (!enemy.alive) continue;
          const dx = enemy.x - fort.x;
          const dz = enemy.z - fort.z;
          if (dx * dx + dz * dz <= sawRadSq) {
            fort.flashSec = 0.14;
            const stillAlive = this.damageEnemy(
              enemy,
              SAW_TRAP_DPS * dt,
              false,
              false,
              false,
              0,
              0,
              0,
              true,
            );
            if (!stillAlive && enemy.kind !== "slob-boss") {
              enemy.dismemberMask |= 6;
            }
          }
        }
        continue;
      }

      if (fort.kind === "mortar") {
        if (fort.ammo <= 0 || fort.fireCooldownSec > 0) {
          continue;
        }
        const minRSq = MORTAR_MIN_RANGE * MORTAR_MIN_RANGE;
        const maxRSq = MORTAR_MAX_RANGE * MORTAR_MAX_RANGE;
        let mortarTarget: EnemySimState | null = null;
        let bestScore = -Infinity;
        for (const enemy of this.enemies) {
          if (!enemy.alive) continue;
          const dx = enemy.x - fort.x;
          const dz = enemy.z - fort.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < minRSq || dSq > maxRSq) continue;
          const prio =
            enemy.kind === "slob-boss"
              ? 50
              : enemy.kind === "goon" || enemy.kind === "skunk"
                ? 20
                : 0;
          const score = prio - Math.sqrt(dSq) * 0.25;
          if (score > bestScore) {
            bestScore = score;
            mortarTarget = enemy;
          }
        }
        if (mortarTarget) {
          fort.ammo = Math.max(0, fort.ammo - 1);
          fort.fireCooldownSec = MORTAR_FIRE_INTERVAL_SEC;
          fort.flashSec = 0.25;
          fort.turretYaw = Math.atan2(mortarTarget.x - fort.x, mortarTarget.z - fort.z);
          const launchY = this.getStaticBaseY(fort.id, fort.x, fort.z) + 1.4;
          const dx = mortarTarget.x - fort.x;
          const dz = mortarTarget.z - fort.z;
          const dist = Math.max(1, Math.hypot(dx, dz));
          const flightSec = clamp(0.95 + dist * 0.025, 1.1, 2.0);
          const targetY = sampleTerrainHeight(mortarTarget.x, mortarTarget.z);
          const vy = clamp(
            (targetY - launchY + 0.5 * MORTAR_GRAVITY * flightSec * flightSec) / flightSec,
            6.5,
            20,
          );
          this.spawnProjectile({
            kind: "mortar",
            x: fort.x,
            y: launchY,
            z: fort.z,
            vx: dx / flightSec,
            vy,
            vz: dz / flightSec,
            ttlSec: flightSec + 0.8,
            fromPlayer: true,
          });
          this.emit({ type: "turret-fire", x: fort.x, z: fort.z });
        }
        continue;
      }

      // "auto-turret": ammo-limited + overheat tension (180 rds, cools down on overheat)
      if (fort.overheatedSec > 0) {
        fort.overheatedSec = Math.max(0, fort.overheatedSec - dt);
        fort.heat = fort.overheatedSec / 2.8;
        continue;
      }
      fort.heat = Math.max(0, fort.heat - dt * 0.28);
      if (fort.fireCooldownSec > 0 || (fort.maxAmmo > 0 && fort.ammo <= 0)) {
        continue;
      }
      let target: EnemySimState | null = null;
      let bestDistSq = turretRangeSq;
      for (const enemy of this.enemies) {
        if (!enemy.alive) continue;
        const dx = enemy.x - fort.x;
        const dz = enemy.z - fort.z;
        const distSq = dx * dx + dz * dz;
        if (distSq < bestDistSq) {
          bestDistSq = distSq;
          target = enemy;
        }
      }
      if (target) {
        if (fort.maxAmmo > 0) {
          fort.ammo = Math.max(0, fort.ammo - 1);
        }
        fort.heat = Math.min(1, fort.heat + 0.045);
        if (fort.heat >= 1) {
          fort.overheatedSec = 2.8;
        }
        fort.fireCooldownSec = AUTO_TURRET_INTERVAL_SEC;
        fort.flashSec = 0.1;
        fort.turretYaw = Math.atan2(target.x - fort.x, target.z - fort.z);
        this.emit({ type: "turret-fire", x: fort.x, z: fort.z });
        const fortY = this.getStaticBaseY(fort.id, fort.x, fort.z) + 1.45;
        const targetY = target.y + target.height * 0.62;
        this.pushTracerVfx(fort.x, fortY, fort.z, target.x, targetY, target.z, "#FFBF47", 0.08);
        const dx = target.x - fort.x;
        const dz = target.z - fort.z;
        const dist = Math.max(0.01, Math.sqrt(bestDistSq));
        const floodMult = this.getFloodlightDamageMult(target.x, target.z, false);
        this.damageEnemy(
          target,
          AUTO_TURRET_DAMAGE * floodMult,
          false,
          false,
          false,
          dx / dist,
          dz / dist,
          2.2,
        );
      }
    }
  }

  private spawnAcidPuddle(x: number, z: number, radius = 2.6): void {
    if (this.acidPuddles.length >= MAX_ACID_PUDDLES) {
      this.acidPuddles.shift();
    }
    const bound = this.world.arenaHalfExtent - 1.0;
    this.acidPuddles.push({
      id: this.nextEntityId++,
      x: clamp(x, -bound, bound),
      z: clamp(z, -bound, bound),
      radius,
      ttlSec: ACID_PUDDLE_DURATION_SEC,
      maxTtlSec: ACID_PUDDLE_DURATION_SEC,
    });
  }

  private isPlayerInAcidPuddle(): boolean {
    if (this.player.inVehicle || this.acidPuddles.length === 0) {
      return false;
    }
    const playerGroundY = sampleTerrainHeight(this.player.x, this.player.z);
    if (this.player.y > playerGroundY + 0.65) {
      return false;
    }
    for (const puddle of this.acidPuddles) {
      const dx = this.player.x - puddle.x;
      const dz = this.player.z - puddle.z;
      const maxR = puddle.radius + PLAYER_RADIUS * 0.5;
      if (dx * dx + dz * dz <= maxR * maxR) {
        return true;
      }
    }
    return false;
  }

  private stepAcidPuddles(dt: number): void {
    if (!this.isPlayerInAcidPuddle()) {
      return;
    }
    this.player.sludgeContamination = Math.min(
      100,
      this.player.sludgeContamination + ACID_PUDDLE_SLUDGE_PER_SEC * dt,
    );
    this.damagePlayer(ACID_PUDDLE_DPS * dt, false, undefined, undefined, true);
  }

  // ============================================================================
  // Projectiles, Explosions, Barrels & Supply Crates
  // ============================================================================

  private spawnProjectile(spec: Omit<ProjectileSimState, "id">): void {
    if (this.projectiles.length >= MAX_PROJECTILES) {
      this.projectiles.shift();
    }
    this.projectiles.push({
      id: this.nextEntityId++,
      ...spec,
    });
  }

  private stepProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i -= 1) {
      const p = this.projectiles[i];
      if (!p) continue;

      p.ttlSec -= dt;
      if (p.kind === "grenade" || p.kind === "bait-grenade") {
        p.vy -= GRENADE_GRAVITY * dt;
      } else if (p.kind === "molotov") {
        p.vy -= MOLOTOV_GRAVITY * dt;
      } else if (p.kind === "thumper") {
        p.vy -= THUMPER_GRAVITY * dt;
      } else if (p.kind === "mortar") {
        p.vy -= MORTAR_GRAVITY * dt;
      } else if (p.kind === "acid-spit") {
        p.vy -= 4.5 * dt;
      } else if (p.kind === "sludge-artillery") {
        p.vy -= BOSS_ARTILLERY_GRAVITY * dt;
      }

      // Boulders are not box colliders, so test this step's path against the drawn rock
      const moveX = p.vx * dt;
      const moveY = p.vy * dt;
      const moveZ = p.vz * dt;
      const boulderStep =
        raycastBoulders(this.world, p.x, p.y, p.z, moveX, moveY, moveZ, 1) ??
        raycastRocks(this.world, p.x, p.y, p.z, moveX, moveY, moveZ, 1);
      const stepDt = boulderStep === null ? dt : dt * boulderStep;
      p.x += p.vx * stepDt;
      p.y += p.vy * stepDt;
      p.z += p.vz * stepDt;

      const groundY = sampleTerrainHeight(p.x, p.z);
      let impacted = p.ttlSec <= 0 || boulderStep !== null;

      if (!impacted && p.y <= groundY + 0.14) {
        if (p.kind === "grenade") {
          if (p.vy < -1.8 && p.ttlSec > 0.4) {
            // Single crisp damped ground bounce before fuse detonation
            p.y = groundY + 0.14;
            p.vy = -p.vy * 0.34;
            p.vx *= 0.55;
            p.vz *= 0.55;
            p.ttlSec = Math.min(p.ttlSec, 0.55);
            if (!this.grenadeBouncedIds.has(p.id)) {
              this.grenadeBouncedIds.add(p.id);
              this.emit({ type: "grenade-bounce", x: p.x, z: p.z });
            }
          } else {
            // Settle gently on ground with blinking LED & danger ring until fuse hits 0
            p.y = groundY + 0.12;
            p.vy = 0;
            const groundDamp = Math.max(0, 1 - dt * 10);
            p.vx *= groundDamp;
            p.vz *= groundDamp;
          }
        } else {
          impacted = true;
        }
      }

      if (!impacted) {
        const projLimit = this.world.arenaHalfExtent - 0.25;
        if (Math.abs(p.x) >= projLimit || Math.abs(p.z) >= projLimit) {
          impacted = true;
        } else {
          for (const box of this.world.colliders) {
            if (this.blastGateOpen && box.kind === "blast-gate") {
              continue;
            }
            const closestX = clamp(p.x, box.minX, box.maxX);
            const closestZ = clamp(p.z, box.minZ, box.maxZ);
            const ddx = p.x - closestX;
            const ddz = p.z - closestZ;
            if (ddx * ddx + ddz * ddz >= 0.25 * 0.25) {
              continue;
            }
            const boxTopY = box.topY ?? sampleTerrainHeight(closestX, closestZ) + box.height;
            if (p.y <= boxTopY + 0.25) {
              impacted = true;
              break;
            }
          }
        }
      }

      if (!impacted && p.fromPlayer) {
        for (const enemy of this.enemies) {
          if (!enemy.alive) continue;
          const edx = enemy.x - p.x;
          const edz = enemy.z - p.z;
          const hitR = enemy.radius + 0.55;
          if (edx * edx + edz * edz > hitR * hitR) {
            continue;
          }
          const enemyBaseY = sampleTerrainHeight(enemy.x, enemy.z);
          if (p.y >= enemyBaseY - 0.25 && p.y <= enemyBaseY + enemy.height + 0.5) {
            impacted = true;
            break;
          }
        }
        if (!impacted) {
          for (const nest of this.nests) {
            if (nest.destroyed) continue;
            const ndx = nest.x - p.x;
            const ndz = nest.z - p.z;
            if (ndx * ndx + ndz * ndz > 2.4 * 2.4) {
              continue;
            }
            const nestBaseY = this.getStaticBaseY(nest.id, nest.x, nest.z);
            if (p.y >= nestBaseY - 0.25 && p.y <= nestBaseY + 4.5) {
              impacted = true;
              break;
            }
          }
        }
      } else if (!impacted && !p.fromPlayer) {
        const targetRadius = this.player.inVehicle ? 2.2 : 0.8;
        const pdx = this.player.x - p.x;
        const pdz = this.player.z - p.z;
        if (
          pdx * pdx + pdz * pdz <= targetRadius * targetRadius &&
          p.y >= this.player.y - 0.25 &&
          p.y <= this.player.y + 2.4
        ) {
          impacted = true;
        }
      }

      if (!impacted) {
        continue;
      }

      this.projectiles.splice(i, 1);
      this.grenadeBouncedIds.delete(p.id);

      if (p.kind === "grenade") {
        this.spawnGroundFirePatch(p.x, p.z, 2.2, 4.5);
        this.triggerAreaExplosion(
          p.x,
          Math.max(groundY + 0.5, p.y),
          p.z,
          8.5,
          240,
          "grenade",
          "#FF8C24",
          false,
          22,
        );
      } else if (p.kind === "molotov") {
        this.emit({ type: "molotov-shatter", x: p.x, z: p.z });
        this.spawnGroundFirePatch(p.x, p.z, 3.6, 8.5);
        this.spawnGroundFirePatch(p.x + 1.8, p.z + 1.2, 3.0, 8.0);
        this.spawnGroundFirePatch(p.x - 1.8, p.z - 1.1, 3.0, 8.0);
        this.triggerAreaExplosion(
          p.x,
          Math.max(groundY + 0.4, p.y),
          p.z,
          4.5,
          45,
          "molotov",
          "#FF5A1F",
          true,
          6,
        );
      } else if (p.kind === "bait-grenade") {
        this.baitLure.active = true;
        this.baitLure.x = p.x;
        this.baitLure.y = groundY + 0.15;
        this.baitLure.z = p.z;
        this.baitLure.ttlSec = BAIT_LURE_DURATION_SEC;
        this.baitLure.maxTtlSec = BAIT_LURE_DURATION_SEC;
        this.emit({ type: "grenade-bounce", x: p.x, z: p.z });
      } else if (p.kind === "thumper") {
        const thumperDmg =
          220 * CLASS_SPECS[this.classId].damageMult * this.getWeaponRarityDamageMult("thumper-gl");
        this.spawnGroundFirePatch(p.x, p.z, 2.4, 4.2);
        this.triggerAreaExplosion(
          p.x,
          Math.max(groundY + 0.5, p.y),
          p.z,
          6.5,
          thumperDmg,
          "thumper",
          "#FF7722",
          true,
          20,
        );
      } else if (p.kind === "mortar") {
        this.spawnGroundFirePatch(p.x, p.z, 2.6, 4.0);
        this.hitSource = "defense";
        this.triggerAreaExplosion(
          p.x,
          Math.max(groundY + 0.5, p.y),
          p.z,
          6.5,
          210,
          "mortar",
          "#FF9A2E",
          true,
          22,
        );
        this.hitSource = "player";
      } else if (p.kind === "fireball") {
        const masteryMult = this.getActiveClassLevel("strike") >= 15 ? 1.2 : 1.0;
        this.spawnGroundFirePatch(p.x, p.z, 3.0, 5.5);
        this.triggerAreaExplosion(
          p.x,
          Math.max(groundY + 0.5, p.y),
          p.z,
          7.5,
          180 * masteryMult,
          "fireball",
          "#FF4A1C",
          true,
          18,
        );
        if (this.classId === "strike" && this.selectedMorphs.strike === "strike-shatterblast") {
          for (let k = 0; k < 3; k += 1) {
            const ang = (k * Math.PI * 2) / 3;
            const cx = p.x + Math.cos(ang) * 3.5;
            const cz = p.z + Math.sin(ang) * 3.5;
            const cy = sampleTerrainHeight(cx, cz) + 0.5;
            this.spawnGroundFirePatch(cx, cz, 2.2, 4.5);
            this.triggerAreaExplosion(
              cx,
              cy,
              cz,
              4.5,
              95 * masteryMult,
              "fireball",
              "#FF6B1A",
              true,
              12,
            );
          }
        }
      } else if (p.kind === "sludge-artillery") {
        // Heavy crimson-obsidian mortar impact + lingering sludge/acid puddle
        this.pushExplosionVfx(
          p.x,
          Math.max(groundY + 0.4, p.y),
          p.z,
          BOSS_ARTILLERY_IMPACT_RADIUS,
          "#C81428",
        );
        this.spawnAcidPuddle(p.x, p.z, BOSS_ARTILLERY_PUDDLE_RADIUS);
        const hitDist = Math.hypot(this.player.x - p.x, this.player.z - p.z);
        if (this.player.inVehicle && hitDist <= BOSS_ARTILLERY_IMPACT_RADIUS + 1.0) {
          this.damageVehicle(14, p.x, p.z);
        } else if (!this.player.inVehicle && hitDist <= BOSS_ARTILLERY_IMPACT_RADIUS) {
          this.player.sludgeContamination = Math.min(100, this.player.sludgeContamination + 26);
          this.damagePlayer(18, true, p.x, p.z);
        }
      } else {
        // Acid spit impact + lingering bubbling acid puddle
        this.pushExplosionVfx(p.x, Math.max(groundY + 0.3, p.y), p.z, 2.2, "#5CFF3B");
        this.spawnAcidPuddle(p.x, p.z, 2.6);
        const hitDist = Math.hypot(this.player.x - p.x, this.player.z - p.z);
        if (this.player.inVehicle && hitDist <= 3.0) {
          this.damageVehicle(10, p.x, p.z);
        } else if (!this.player.inVehicle && hitDist <= 2.2) {
          this.player.sludgeContamination = Math.min(100, this.player.sludgeContamination + 22);
          this.damagePlayer(12, false, p.x, p.z);
        }
      }
    }
  }

  private detonateBarrel(barrel: BarrelSimState): void {
    if (barrel.exploded) {
      return;
    }
    barrel.exploded = true;
    if (this.mode === "hub" && barrel.hubRespawnSec && barrel.hubRespawnSec > 0) {
      barrel.respawnTimerSec = barrel.hubRespawnSec;
    }
    const barrelY = sampleTerrainHeight(barrel.x, barrel.z) + 1.0;
    this.spawnGroundFirePatch(barrel.x, barrel.z, 2.8, 5.5);
    this.triggerAreaExplosion(barrel.x, barrelY, barrel.z, 9.5, 260, "barrel", "#FF5A1F", true, 24);
  }

  private applyExplosionCameraShake(
    x: number,
    z: number,
    kind:
      | "barrel"
      | "grenade"
      | "molotov"
      | "thumper"
      | "mortar"
      | "fireball"
      | "nuker"
      | "nest"
      | "gate"
      | "gallagher",
  ): void {
    const dist = Math.hypot(this.player.x - x, this.player.z - z);
    if (dist >= EXPLOSION_SHAKE_RANGE) {
      return;
    }
    const falloff = 1 - dist / EXPLOSION_SHAKE_RANGE;
    const base =
      kind === "barrel" ||
      kind === "grenade" ||
      kind === "thumper" ||
      kind === "mortar" ||
      kind === "gate" ||
      kind === "nest" ||
      kind === "gallagher"
        ? EXPLOSION_SHAKE_HEAVY
        : EXPLOSION_SHAKE_MEDIUM;
    this.cameraShake = Math.max(this.cameraShake, base * falloff);
  }

  private triggerAreaExplosion(
    x: number,
    y: number,
    z: number,
    radius: number,
    damage: number,
    kind:
      | "barrel"
      | "grenade"
      | "molotov"
      | "thumper"
      | "mortar"
      | "fireball"
      | "nuker"
      | "nest"
      | "gate"
      | "gallagher",
    colorHex: string,
    ignite: boolean,
    knockback = 16,
  ): void {
    this.pushExplosionVfx(x, y, z, radius, colorHex);
    this.applyExplosionCameraShake(x, z, kind);
    this.emit({ type: "explosion", x, y, z, kind });

    // Damage enemies with forceful radial launch & generous explosive gore bursts
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      const dx = enemy.x - x;
      const dz = enemy.z - z;
      const dist = Math.hypot(dx, dz);
      if (dist <= radius + enemy.radius) {
        const falloff = clamp(1 - (dist / (radius + enemy.radius)) * 0.55, 0.45, 1);
        const nx = dist > 0.01 ? dx / dist : 0;
        const nz = dist > 0.01 ? dz / dist : 1;
        if (ignite) {
          enemy.burnSec = Math.max(enemy.burnSec, 5.0);
        }
        const blastKnockback = knockback * (0.75 + 0.5 * falloff);
        const stillAlive = this.damageEnemy(
          enemy,
          damage * falloff,
          false,
          false,
          false,
          nx,
          nz,
          blastKnockback,
        );
        if (!stillAlive && (kind === "barrel" || kind === "grenade")) {
          const bloodKind = getEnemyBloodKind(enemy.kind);
          this.pushBloodBurstVfx(
            enemy.x,
            sampleTerrainHeight(enemy.x, enemy.z) + 1.15,
            enemy.z,
            nx,
            0.72,
            nz,
            1.75,
            bloodKind,
          );
          this.pushBloodDecalVfx(enemy.x + nx * 0.85, enemy.z + nz * 0.85, 1.45, bloodKind);
        }
      }
    }

    // Damage Nests
    for (const nest of this.nests) {
      if (nest.destroyed) continue;
      const dist = Math.hypot(nest.x - x, nest.z - z);
      if (dist <= radius + 2.4) {
        this.damageNest(nest, damage * 0.9);
      }
    }

    // Damage Blast Gate (anti-softlock breach via barrels/grenades!)
    if (!this.blastGateOpen) {
      const gx = clamp(x, -9, 9);
      const gz = this.world.blastGateCenter.z;
      if (Math.hypot(x - gx, z - gz) <= radius + 1.5) {
        this.damageBlastGate(damage * 0.85);
      }
    }

    // Knock down Hub Firing Range targets inside blast radius
    if (this.mode === "hub") {
      for (const target of this.rangeTargets) {
        if (target.knockedDown) continue;
        if (Math.hypot(target.x - x, target.z - z) <= radius + 0.6) {
          this.hitRangeTarget(target, false);
        }
      }
    }

    // Chain-detonate other red barrels within 8m
    for (const other of this.barrels) {
      if (other.exploded) continue;
      if (Math.hypot(other.x - x, other.z - z) <= 8.0) {
        this.detonateBarrel(other);
      }
    }

    // Chain-detonate dropped Fuel Jerrycans within blast radius
    for (const can of this.fuelCans) {
      if (can.consumed || can.carried) continue;
      if (Math.hypot(can.x - x, can.z - z) <= Math.min(7.5, radius + 0.5)) {
        this.detonateFuelCan(can);
      }
    }

    // Nuker explosions also hurt the player/vehicle if close
    if (kind === "nuker") {
      const pDist = Math.hypot(this.player.x - x, this.player.z - z);
      if (this.player.inVehicle && pDist <= radius + 1.5) {
        this.damageVehicle(20, x, z);
      } else if (!this.player.inVehicle && pDist <= radius) {
        this.damagePlayer(24, true, x, z);
      }
    } else if (
      (kind === "grenade" || kind === "barrel" || kind === "thumper") &&
      this.mode === "playing" &&
      !this.godMode &&
      !this.player.downed &&
      !this.player.inVehicle
    ) {
      // Attenuated explosive self-damage (skipped inside Outpost Hub Firing Range!)
      const selfRadius = radius * 0.72;
      const pDist = Math.hypot(this.player.x - x, this.player.z - z);
      if (pDist <= selfRadius) {
        const selfDmg = Math.round(clamp(28 * (1 - pDist / selfRadius), 4, 28));
        this.damagePlayer(selfDmg, false, x, z);
      }
    }
  }

  private stepCrates(dt: number): void {
    for (const crate of this.crates) {
      if (!crate.available) {
        crate.respawnTimerSec -= dt;
        if (crate.respawnTimerSec <= 0) {
          crate.available = true;
          crate.respawnTimerSec = 0;
        }
      }
    }
  }

  private findNearbyAvailableCrate(
    x: number,
    z: number,
    radius: number,
  ): SupplyCrateSimState | null {
    const radiusSq = radius * radius;
    for (const crate of this.crates) {
      if (!crate.available) continue;
      const dx = crate.x - x;
      const dz = crate.z - z;
      if (dx * dx + dz * dz <= radiusSq) {
        return crate;
      }
    }
    return null;
  }

  private collectCrate(crate: SupplyCrateSimState): void {
    if (!crate.available) {
      return;
    }
    crate.available = false;
    crate.respawnTimerSec = CRATE_RESPAWN_SEC;

    this.player.hp = Math.max(this.player.hp, Math.min(this.player.maxHp, this.player.hp + 40));
    this.player.medkits = Math.min(this.player.maxMedkits, this.player.medkits + 1);
    this.player.grenades = Math.min(this.player.maxGrenades, this.player.grenades + 2);
    for (const weaponId of ALL_WEAPON_IDS) {
      const spec = WEAPON_SPECS[weaponId];
      const ammo = this.player.ammo[weaponId];
      ammo.reserve = spec.maxReserve;
      if (ammo.mag === 0) {
        ammo.mag = spec.magSize;
      }
    }
    this.vehicle.fuel = Math.min(
      this.vehicle.maxFuel,
      this.vehicle.fuel + this.vehicle.maxFuel * 0.5,
    );
    this.vehicle.armor = Math.min(
      this.vehicle.maxArmor,
      this.vehicle.armor + Math.round(this.vehicle.maxArmor * 0.5),
    );
    this.vehicle.disabledSec = 0;
    this.vehicle.wrecked = false;

    if (!this.lootedCrateIds.has(crate.id)) {
      this.lootedCrateIds.add(crate.id);
      this.spareParts += 1;
      for (const mate of this.squadmates) {
        mate.spareParts = Math.min(BOT_MAX_SPARE_PARTS, mate.spareParts + 1);
        if (mate.medkits < 1) {
          mate.medkits = 1;
        }
      }
    }

    this.emit({ type: "pickup-crate" });
  }

  // ============================================================================
  // Enemies, Nests, Boss & Mission Progression
  // ============================================================================

  private damageBlastGate(amount: number): void {
    if (this.blastGateOpen || amount <= 0) {
      return;
    }
    this.blastGateHp = Math.max(0, this.blastGateHp - amount);
    if (this.hitSource === "player") {
      this.player.hitMarkerSec = 0.14;
      this.player.hitMarkerCrit = false;
      this.player.hitMarkerKind = "hit";
    }
    if (this.blastGateHp <= 0) {
      this.openBlastGate();
    }
  }

  private damageNest(nest: NestSimState, amount: number): void {
    if (nest.destroyed || amount <= 0) {
      return;
    }
    nest.hp = Math.max(0, nest.hp - amount);
    nest.hitFlashSec = 0.14;
    if (this.hitSource === "player") {
      this.player.hitMarkerSec = 0.14;
      this.player.hitMarkerCrit = false;
      this.player.hitMarkerKind = nest.hp <= 0 ? "kill" : "hit";
      this.emit({ type: "enemy-hit", crit: false });
    }

    if (nest.hp <= 0) {
      nest.destroyed = true;
      nest.surgeSec = 0;
      nest.collapseSec = 1.0;
      this.spareParts += 1;
      for (const mate of this.squadmates) {
        mate.spareParts = Math.min(BOT_MAX_SPARE_PARTS, mate.spareParts + 1);
      }
      this.runEarnedSludgite += 25;
      this.runEarnedXp += 60;
      this.pushKillFeed("NEST PURGED", 300, false);
      const nestY = sampleTerrainHeight(nest.x, nest.z) + 1.5;
      this.triggerAreaExplosion(nest.x, nestY, nest.z, 7.5, 110, "nest", "#5CFF3B", false);
      const remaining = this.nests.length - this.countDestroyedNests();
      if (remaining > 0) {
        this.setPhaseBanner(
          "NEST PURGED",
          `${nest.label} cleared — ${String(remaining)} remaining`,
        );
        this.setRadio(
          "LEON DORSEY",
          `${nest.label} vaporized! +1 Spare Part. ${String(remaining)} Sludge Nest${remaining === 1 ? "" : "s"} left.`,
          4.8,
        );
      } else if (this.stage === "nests") {
        if (OPERATION_SPECS[this.operationId].missionTemplate === "church-siege") {
          this.setChurchWave(1);
        } else {
          this.spawnSlobBossAt(0, 70, BOSS_EMERGE_DURATION_SEC);
        }
      }
    }
  }

  private damageEnemy(
    enemy: EnemySimState,
    amount: number,
    crit: boolean,
    roadkill: boolean,
    melee: boolean,
    knockX: number,
    knockZ: number,
    knockback: number,
    silentHit = false,
    hitY?: number,
    isShotgun = false,
  ): boolean {
    if (!enemy.alive || !Number.isFinite(amount) || amount <= 0) {
      return enemy.alive;
    }
    let effectiveAmount = enemy.skunkBuffedSec > 0 ? amount * SKUNK_INCOMING_DMG_MULT : amount;
    if (this.vehicleGunFiring && enemy.kind === "slob-boss") {
      effectiveAmount *= BOSS_VEHICLE_GUN_MULT;
    }
    enemy.hp -= effectiveAmount;
    if (enemy.id === this.player.snaredByEnemyId && this.player.snareBreakHp > 0) {
      this.player.snareBreakHp = Math.max(0, this.player.snareBreakHp - effectiveAmount);
      if (this.player.snareBreakHp <= 0) {
        this.player.snaredByEnemyId = null;
        enemy.snareTargetPlayer = false;
      }
    }
    if (!silentHit) {
      enemy.hitFlashSec = 0.14;
      if (this.hitSource === "player") {
        this.player.hitMarkerSec = enemy.hp <= 0 ? 0.22 : 0.16;
        this.player.hitMarkerCrit = crit;
        this.player.hitMarkerKind = enemy.hp <= 0 ? "kill" : crit ? "crit" : "hit";
        this.emit({ type: "enemy-hit", crit });
      }
    }
    if (crit) {
      this.stats.crits += 1;
    }

    const kbResist = enemy.kind === "slob-boss" ? 0.12 : enemy.kind === "goon" ? 0.35 : 1;
    enemy.vx += knockX * knockback * kbResist;
    enemy.vz += knockZ * knockback * kbResist;

    const bloodKind = getEnemyBloodKind(enemy.kind);
    const hasKnockDir = Math.hypot(knockX, knockZ) > 0.01;
    const srcX = this.player.inVehicle ? this.vehicle.x : this.player.x;
    const srcZ = this.player.inVehicle ? this.vehicle.z : this.player.z;
    const rawSprayX = hasKnockDir ? knockX : enemy.x - srcX;
    const rawSprayZ = hasKnockDir ? knockZ : enemy.z - srcZ;
    const sprayLen = Math.hypot(rawSprayX, rawSprayZ);
    const sprayX = sprayLen > 0.01 ? rawSprayX / sprayLen : 0;
    const sprayZ = sprayLen > 0.01 ? rawSprayZ / sprayLen : 1;
    const enemyBaseY = sampleTerrainHeight(enemy.x, enemy.z);
    const burstY =
      hitY !== undefined
        ? clamp(hitY, enemyBaseY + 0.35, enemyBaseY + enemy.height + 0.15)
        : enemyBaseY +
          (crit
            ? enemy.kind === "slob-boss"
              ? 3.05
              : enemy.height * 0.82
            : enemy.kind === "slob-boss"
              ? 2.1
              : 1.15);
    const distToPlayer = Math.hypot(enemy.x - this.player.x, enemy.z - this.player.z);

    if (enemy.hp <= 0) {
      this.vehicleRamCooldownByEnemyId.delete(enemy.id);
      this.nukerTellEmittedIds.delete(enemy.id);
      enemy.hp = 0;
      enemy.alive = false;
      enemy.hitFlashSec = 0;
      enemy.staggerSec = 0;
      enemy.staggerPitch = 0;
      enemy.staggerYaw = 0;
      enemy.bossAttackKind = "none";
      enemy.bossAttackTimerSec = 0;
      enemy.deathElapsedSec = 0;
      const isLaunch =
        enemy.kind !== "slob-boss" && enemy.kind !== "goon" && (roadkill || knockback >= 11);
      enemy.deathStyle = isLaunch ? "launch" : "collapse";
      enemy.deathDurationSec =
        enemy.kind === "slob-boss" ? BOSS_DEATH_ANIM_SEC : isLaunch ? 0.72 : 0.52;
      // Fall backward when struck from the front, or forward when struck from behind
      const facingDot = Math.sin(enemy.yaw) * knockX + Math.cos(enemy.yaw) * knockZ;
      if (Math.abs(facingDot) > 0.15) {
        enemy.deathFallDir = facingDot < 0 ? -1 : 1;
      } else {
        enemy.deathFallDir = enemy.id % 2 === 0 ? -1 : 1;
      }
      enemy.ragdollSec = CORPSE_LIFETIME_SEC;
      if (enemy.burnSec > 0) {
        enemy.charred = true;
      }
      if (enemy.clingingSlot >= 0) {
        enemy.clingingSlot = -1;
        this.recountVehicleClingers();
      }
      if (enemy.id === this.player.snaredByEnemyId) {
        this.player.snaredByEnemyId = null;
        this.player.snareBreakHp = 0;
        enemy.snareTargetPlayer = false;
      }
      enemy.stalkerTelegraphSec = 0;
      // Kills accelerate active class skill recharge (-0.75s regular, -2.5s goon/boss)
      const rechargeBoost = enemy.kind === "goon" || enemy.kind === "slob-boss" ? 2.5 : 0.75;
      this.player.skillCooldownSec = Math.max(0, this.player.skillCooldownSec - rechargeBoost);

      // Sludgite drops & Class XP accumulation
      if (enemy.kind === "slob-boss") {
        this.runEarnedSludgite += 60;
        this.runEarnedXp += 180;
      } else if (
        enemy.kind === "goon" ||
        enemy.kind === "nuker" ||
        enemy.kind === "spitter" ||
        enemy.kind === "skunk" ||
        enemy.kind === "snare" ||
        enemy.kind === "stalker"
      ) {
        this.runEarnedSludgite += 8;
        this.runEarnedXp += 25;
      } else {
        this.runEarnedXp += 8;
      }

      this.stats.kills += 1;
      if (typeof this.hitSource === "number") {
        this.botKills[this.hitSource] += 1;
      }
      if (enemy.kind === "goon") this.goonKills += 1;
      if (roadkill) this.stats.roadkills += 1;
      if (melee) this.stats.meleeKills += 1;
      this.emit({ type: "enemy-killed", kind: enemy.kind, roadkill, x: enemy.x, z: enemy.z });

      if (enemy.kind === "slob-boss") {
        this.pushKillFeed("SLOB SLAIN", 800, crit);
      } else if (enemy.kind === "goon") {
        this.pushKillFeed("GOON CRUSHED", 220, crit);
      } else if (roadkill) {
        this.pushKillFeed("ROADKILL", 90, false);
      } else if (melee) {
        const meleeLabel =
          this.player.equippedMelee === "katana"
            ? "KATANA CLEAVE"
            : this.player.equippedMelee === "fire-axe"
              ? "FIRE AXE"
              : "WONDERBOY";
        this.pushKillFeed(meleeLabel, 70, crit);
      } else if (crit) {
        this.pushKillFeed("HEADSHOT", 65, true);
      } else if (enemy.kind === "nuker") {
        this.pushKillFeed("NUKER DOWN", 40, false);
      } else if (enemy.kind === "spitter") {
        this.pushKillFeed("SPITTER DOWN", 40, false);
      } else if (enemy.kind === "skunk") {
        this.pushKillFeed("SKUNK DOWN", 55, false);
      } else if (enemy.kind === "snare") {
        this.pushKillFeed("SNARE DOWN", 55, false);
      } else if (enemy.kind === "stalker") {
        this.pushKillFeed("STALKER DOWN", 65, false);
      } else if (enemy.kind === "sprinter") {
        this.pushKillFeed("SPRINTER DOWN", 40, false);
      } else {
        this.pushKillFeed("INFECTED DOWN", 40, false);
      }

      // Head-pop crit on lethal headshot & arm dismemberment on brutal kills
      if (crit && enemy.kind !== "slob-boss") {
        enemy.headPopped = true;
        enemy.dismemberMask |= 1;
        this.pushBloodBurstVfx(
          enemy.x,
          enemyBaseY + enemy.height * 0.88,
          enemy.z,
          sprayX * 0.65,
          0.76,
          sprayZ * 0.65,
          1.6,
          "crimson",
        );
      }
      if (enemy.kind !== "slob-boss") {
        if (knockback >= 16) {
          enemy.dismemberMask |= 6;
        } else if (melee || isShotgun || knockback >= 11) {
          enemy.dismemberMask |= enemy.id % 2 === 0 ? 2 : 4;
        }
      }

      // Heavy kill blood burst & persistent ground gore pool
      const killIntensity =
        enemy.kind === "slob-boss" || roadkill || melee || isShotgun ? 1.5 : crit ? 1.35 : 1.18;
      this.pushBloodBurstVfx(
        enemy.x,
        burstY,
        enemy.z,
        sprayX,
        roadkill ? 0.55 : 0.38,
        sprayZ,
        killIntensity,
        bloodKind,
      );

      const decalJitter = ((enemy.id * 29) % 21) * 0.01;
      const killRadius =
        enemy.kind === "slob-boss"
          ? 1.65
          : roadkill || melee || isShotgun
            ? 1.35 + decalJitter
            : crit
              ? 1.15 + decalJitter
              : 0.95 + decalJitter;
      this.pushBloodDecalVfx(
        enemy.x + sprayX * 0.25,
        enemy.z + sprayZ * 0.25,
        killRadius,
        bloodKind,
      );

      if (roadkill) {
        this.vehicle.hoodGoreLevel = clamp(
          this.vehicle.hoodGoreLevel + HOOD_GORE_ROADKILL_GAIN,
          0,
          1,
        );
        this.splashScreenBlood(0.28, 2.2);
        // Two elongated roadkill smear decals trailing along the Maverick's path
        this.pushBloodDecalVfx(enemy.x + sprayX * 1.15, enemy.z + sprayZ * 1.15, 1.1, bloodKind);
        this.pushBloodDecalVfx(enemy.x + sprayX * 2.35, enemy.z + sprayZ * 2.35, 0.9, bloodKind);
      } else if (melee) {
        this.splashScreenBlood(0.55, 2.4);
      } else if (!silentHit && !this.player.inVehicle && distToPlayer < 6.5) {
        this.splashScreenBlood(isShotgun || crit ? 0.52 : 0.36, 2.2);
      }

      if (enemy.kind === "nuker") {
        this.triggerAreaExplosion(
          enemy.x,
          enemyBaseY + 1.1,
          enemy.z,
          5.5,
          95,
          "nuker",
          "#FF3B1F",
          true,
        );
      } else if (enemy.kind === "spitter") {
        this.spawnAcidPuddle(enemy.x, enemy.z, 2.4);
      } else if (enemy.kind === "slob-boss" && this.stage === "boss") {
        this.triggerAreaExplosion(
          enemy.x,
          enemyBaseY + 2.0,
          enemy.z,
          9.0,
          140,
          "nest",
          "#FF1E26",
          false,
        );
        if (OPERATION_SPECS[this.operationId].missionTemplate === "church-siege") {
          this.triggerGallagherShockwave();
        }
        this.triggerExtractionPhase();
      }
      return false;
    }

    if (!silentHit) {
      // Directional hit stagger for regular zombies so gunshots feel weighty
      if (enemy.kind !== "slob-boss") {
        const staggerDur = crit || melee || isShotgun ? 0.34 : 0.24;
        enemy.staggerSec = Math.max(enemy.staggerSec, staggerDur);
        const fwdDot = Math.sin(enemy.yaw) * sprayX + Math.cos(enemy.yaw) * sprayZ;
        const rightDot = Math.cos(enemy.yaw) * sprayX - Math.sin(enemy.yaw) * sprayZ;
        enemy.staggerPitch = clamp(fwdDot * 0.42, -0.45, 0.45);
        enemy.staggerYaw = clamp(rightDot * 0.38, -0.42, 0.42);
      }

      const hitIntensity =
        melee || roadkill || isShotgun || (crit && enemy.kind === "slob-boss")
          ? 1.45
          : crit
            ? 1.0
            : 0.6;
      this.pushBloodBurstVfx(
        enemy.x,
        burstY,
        enemy.z,
        sprayX,
        crit || melee ? 0.34 : 0.22,
        sprayZ,
        hitIntensity,
        bloodKind,
      );

      if (crit || amount >= 45) {
        const hitDecalRadius = 0.55 + ((enemy.id * 17 + Math.round(amount)) % 31) * 0.01;
        this.pushBloodDecalVfx(
          enemy.x + sprayX * 0.35,
          enemy.z + sprayZ * 0.35,
          hitDecalRadius,
          bloodKind,
        );
      }

      if (melee) {
        this.splashScreenBlood(0.55, 2.4);
      } else if (!this.player.inVehicle && distToPlayer < 6.5) {
        if (isShotgun || crit) {
          this.splashScreenBlood(crit ? 0.42 : 0.32, 2.2);
        } else if (amount >= 25) {
          this.splashScreenBlood(0.32, 2.2);
        }
      }
    }

    return true;
  }

  private damagePlayer(
    amount: number,
    isZombieMelee = false,
    attackerX?: number,
    attackerZ?: number,
    isDot = false,
  ): void {
    if (
      this.godMode ||
      amount <= 0 ||
      this.mode !== "playing" ||
      this.player.downed ||
      this.player.dodgeSec > 0.06 ||
      (this.player.reviveGraceSec ?? 0) > 0
    ) {
      return;
    }
    const aegisMult =
      this.barricade.active &&
      this.classId === "defender" &&
      this.selectedMorphs.defender === "defender-aegis"
        ? 0.65
        : 1.0;
    const scaledAmount = amount * aegisMult;
    let finalAmount: number;
    if (isDot || scaledAmount < 1) {
      this.playerDotRemainder += scaledAmount;
      finalAmount = Math.floor(this.playerDotRemainder);
      if (finalAmount < 1) {
        return;
      }
      this.playerDotRemainder -= finalAmount;
    } else {
      finalAmount = Math.max(1, Math.round(scaledAmount));
    }
    this.player.hp = Math.max(0, this.player.hp - finalAmount);
    this.player.damageFlashSec = 0.34;
    if (isZombieMelee) {
      this.splashScreenBlood(0.42, 2.2);
    }
    if (
      attackerX !== undefined &&
      attackerZ !== undefined &&
      Number.isFinite(attackerX) &&
      Number.isFinite(attackerZ)
    ) {
      const lookYaw = this.player.inVehicle ? this.vehicle.turretYaw : this.player.yaw;
      const worldYaw = Math.atan2(attackerX - this.player.x, attackerZ - this.player.z);
      this.player.hitIndicator.bearingDeg = Math.round(
        (wrapAngleRad(worldYaw - lookYaw) * 180) / Math.PI,
      );
      this.player.hitIndicator.ttlSec = HIT_INDICATOR_DURATION_SEC;
      this.player.hitIndicator.intensity = clamp(0.45 + finalAmount / 40, 0.5, 1.0);
    }
    this.stats.damageTaken += finalAmount;
    this.emit({
      type: "player-hurt",
      amount: finalAmount,
      ...(attackerX !== undefined ? { attackerX } : {}),
      ...(attackerZ !== undefined ? { attackerZ } : {}),
    });
  }

  private stepNestsAndSpawners(dt: number): void {
    const op = OPERATION_SPECS[this.operationId];

    if (this.stage === "nests") {
      for (const nest of this.nests) {
        if (nest.destroyed) {
          nest.surgeSec = 0;
          continue;
        }
        // Do not waste the horde cap spawning zombies behind the sealed Blast Gate
        if (
          !this.blastGateOpen &&
          nest.z > this.world.blastGateCenter.z &&
          this.player.z < this.world.blastGateCenter.z
        ) {
          nest.surgeSec = Math.max(0, nest.surgeSec - dt * 2);
          continue;
        }
        const dist = Math.hypot(nest.x - this.player.x, nest.z - this.player.z);
        if (dist > 58) {
          nest.surgeSec = Math.max(0, nest.surgeSec - dt * 2);
          continue;
        }
        nest.spawnTimerSec -= dt;
        if (nest.spawnTimerSec <= 0) {
          nest.spawnTimerSec = 7.5 / op.swarmMult;
          nest.surgeSec = 0;
          this.spawnHordeAround(
            nest.x,
            nest.z,
            Math.max(2, Math.round(3 * op.swarmMult)),
            true,
            REGULAR_EMERGE_DURATION_SEC,
          );
          this.emit({ type: "horde-roar", x: nest.x, z: nest.z });
        } else if (nest.spawnTimerSec <= 1.2) {
          nest.surgeSec = clamp(1.2 - nest.spawnTimerSec, 0, 1.2);
        } else {
          nest.surgeSec = 0;
        }
      }
      return;
    }

    if (this.stage === "boss") {
      if (this.churchWave > 0 && this.churchWaveRemainingSec > 0) {
        this.churchWaveRemainingSec = Math.max(0, this.churchWaveRemainingSec - dt);
        this.churchReinforceTimerSec -= dt;
        if (this.churchReinforceTimerSec <= 0) {
          this.churchReinforceTimerSec = CHURCH_REINFORCE_SEC / op.swarmMult;
          const side = this.nextRandom() > 0.5 ? 16 : -16;
          this.spawnHordeAround(
            side,
            56,
            Math.max(3, Math.round(4 * op.swarmMult)),
            true,
            REGULAR_EMERGE_DURATION_SEC,
          );
          this.emit({ type: "horde-roar", x: side, z: 56 });
        }
        if (this.churchWaveRemainingSec === 0 && this.churchWave < 3) {
          this.setChurchWave((this.churchWave + 1) as 1 | 2 | 3);
        }
        return;
      }

      if (this.blitzWaveTimerSec > 0) {
        this.blitzWaveTimerSec = Math.max(0, this.blitzWaveTimerSec - dt);
        this.blitzSpawnPulseSec -= dt;
        if (this.blitzSpawnPulseSec <= 0) {
          this.blitzSpawnPulseSec = 4.2;
          const side = this.nextRandom() > 0.5 ? 14 : -14;
          this.spawnHordeAround(
            side,
            56,
            Math.round(4 * op.swarmMult),
            true,
            REGULAR_EMERGE_DURATION_SEC,
          );
          this.emit({ type: "horde-roar", x: side, z: 56 });
        }
        if (this.blitzWaveTimerSec === 0) {
          this.spawnSlobBossAt(0, 62, BOSS_EMERGE_DURATION_SEC);
        }
        return;
      }

      this.bossWaveTimerSec -= dt;
      if (this.bossWaveTimerSec <= 0) {
        this.bossWaveTimerSec = 7.0 / op.swarmMult;
        const side = this.nextRandom() > 0.5 ? 16 : -16;
        this.spawnHordeAround(
          side,
          64,
          Math.max(2, Math.round(3 * op.swarmMult)),
          true,
          REGULAR_EMERGE_DURATION_SEC,
        );
        this.emit({ type: "horde-roar", x: side, z: 64 });
      }
      return;
    }

    // Extraction holdout wave pressure
    this.extractionWaveTimerSec -= dt;
    if (this.extractionWaveTimerSec <= 0) {
      this.extractionWaveTimerSec = EXTRACTION_WAVE_SEC / op.swarmMult;
      const angle = this.nextRandom() * Math.PI * 2;
      const sx = this.world.extractionCenter.x + Math.cos(angle) * 22;
      const sz = clamp(this.world.extractionCenter.z + Math.sin(angle) * 22, 46, 86);
      this.spawnHordeAround(
        sx,
        sz,
        Math.max(3, Math.round(4 * op.swarmMult)),
        true,
        REGULAR_EMERGE_DURATION_SEC,
      );
      this.emit({ type: "horde-roar", x: sx, z: sz });
    }
  }

  /** Probes 55 degrees to each side, 1.6 m ahead, and picks the open side to slip past a pillar. */
  private pickSteerBias(
    x: number,
    z: number,
    nx: number,
    nz: number,
    radius: number,
    current: SteerBias,
    id: number,
  ): SteerBias {
    const leftClear = this.isSteerProbeClear(x, z, nx, nz, 0.5735764, 0.819152, radius);
    const rightClear = this.isSteerProbeClear(x, z, nx, nz, 0.5735764, -0.819152, radius);
    if (leftClear !== rightClear) {
      return leftClear ? 1 : -1;
    }
    const side = current !== 0 ? Math.sign(current) : id % 2 === 0 ? 1 : -1;
    if (leftClear) {
      return side > 0 ? 1 : -1;
    }
    // Wedged between two obstacles: back out on whichever side is open behind
    const backClear = this.isSteerProbeClear(x, z, nx, nz, -0.4741, side * 0.8805, radius);
    return side > 0 === backClear ? 2 : -2;
  }

  private isSteerProbeClear(
    x: number,
    z: number,
    nx: number,
    nz: number,
    along: number,
    across: number,
    radius: number,
  ): boolean {
    return !resolveCircleWorldCollisions(
      this.world,
      this.blastGateOpen,
      x + (nx * along - nz * across) * 1.6,
      z + (nx * across + nz * along) * 1.6,
      radius,
      this.obstacleScratch,
    ).collided;
  }

  private isSlowedByBarbedWire(x: number, z: number): boolean {
    const wireRadSq = BARBED_WIRE_RADIUS * BARBED_WIRE_RADIUS;
    for (const fort of this.fortifications) {
      if (!fort.built || fort.kind !== "barbed-wire") continue;
      const dx = x - fort.x;
      const dz = z - fort.z;
      if (dx * dx + dz * dz <= wireRadSq) {
        return true;
      }
    }
    return false;
  }

  private stepEnemies(dt: number): void {
    const op = OPERATION_SPECS[this.operationId];
    this.skunkHissCooldownSec = Math.max(0, this.skunkHissCooldownSec - dt);
    this.vehicleClingerHullHitCooldownSec = Math.max(0, this.vehicleClingerHullHitCooldownSec - dt);

    // Pre-pass: decay Skunk buff timers & propagate intact Skunk 7.5m aura
    const skunkAuraRadSq = SKUNK_AURA_RADIUS * SKUNK_AURA_RADIUS;
    for (let i = 0; i < this.enemies.length; i += 1) {
      const e = this.enemies[i];
      if (!e || !e.alive) continue;
      e.skunkBuffedSec = Math.max(0, e.skunkBuffedSec - dt);
      e.stuckSec = Math.max(0, e.stuckSec - dt);
    }
    for (let i = 0; i < this.enemies.length; i += 1) {
      const skunk = this.enemies[i];
      if (!skunk || !skunk.alive || skunk.kind !== "skunk" || !skunk.tankIntact) {
        continue;
      }
      let buffedAny = false;
      for (let j = 0; j < this.enemies.length; j += 1) {
        if (i === j) continue;
        const ally = this.enemies[j];
        if (!ally || !ally.alive || ally.kind === "slob-boss") continue;
        const adx = ally.x - skunk.x;
        const adz = ally.z - skunk.z;
        if (adx * adx + adz * adz <= skunkAuraRadSq) {
          ally.skunkBuffedSec = Math.max(ally.skunkBuffedSec, 0.35);
          buffedAny = true;
        }
      }
      if (buffedAny && this.skunkHissCooldownSec <= 0) {
        this.skunkHissCooldownSec = 3.2;
        this.emit({ type: "skunk-hiss", x: skunk.x, z: skunk.z });
      }
    }

    // Periodic rate-limited zombie vocals (~every 2.2-3.8s when alive zombies are within 30m)
    this.zombieVocalTimerSec -= dt;
    if (this.zombieVocalTimerSec <= 0) {
      let nearestVocal: EnemySimState | null = null;
      let nearestDistSq = 30 * 30;
      for (const enemy of this.enemies) {
        if (!enemy.alive) continue;
        const edx = enemy.x - this.player.x;
        const edz = enemy.z - this.player.z;
        const dSq = edx * edx + edz * edz;
        if (dSq <= nearestDistSq) {
          nearestDistSq = dSq;
          nearestVocal = enemy;
        }
      }
      if (nearestVocal) {
        this.emit({
          type: "zombie-vocal",
          kind: nearestVocal.kind,
          x: nearestVocal.x,
          z: nearestVocal.z,
        });
        this.zombieVocalTimerSec = 2.2 + this.nextRandom() * 1.6;
      } else {
        this.zombieVocalTimerSec = 1.0;
      }
    }

    const barricadeRadSq = BARRICADE_RADIUS * BARRICADE_RADIUS;
    let sawActiveBossCharge = false;

    for (let i = this.enemies.length - 1; i >= 0; i -= 1) {
      const enemy = this.enemies[i];
      if (!enemy) continue;

      enemy.hitFlashSec = Math.max(0, enemy.hitFlashSec - dt);
      enemy.attackAnimSec = Math.max(0, enemy.attackAnimSec - dt);
      if (enemy.staggerSec > 0) {
        enemy.staggerSec = Math.max(0, enemy.staggerSec - dt);
        if (enemy.staggerSec === 0) {
          enemy.staggerPitch = 0;
          enemy.staggerYaw = 0;
        }
      }

      if (!enemy.alive) {
        enemy.deathElapsedSec += dt;
        // The boss body stays where it fell until the mission ends
        if (enemy.kind !== "slob-boss") {
          enemy.ragdollSec -= dt;
        }
        if (enemy.burnSec > 0) {
          enemy.burnSec = Math.max(0, enemy.burnSec - dt * 4);
        }
        const settleWindow = enemy.deathDurationSec + 0.35;
        if (
          enemy.deathElapsedSec < settleWindow &&
          (Math.abs(enemy.vx) > 0.02 || Math.abs(enemy.vz) > 0.02)
        ) {
          const resolved = resolveCircleWorldCollisions(
            this.world,
            this.blastGateOpen,
            enemy.x + enemy.vx * dt,
            enemy.z + enemy.vz * dt,
            enemy.radius,
            this.collisionScratch,
          );
          enemy.x = resolved.x;
          enemy.z = resolved.z;
          enemy.y = sampleTerrainHeight(enemy.x, enemy.z);
          const damp = Math.max(0, 1 - dt * (enemy.deathStyle === "launch" ? 3.5 : 7.5));
          enemy.vx *= damp;
          enemy.vz *= damp;
        } else if (enemy.vx !== 0 || enemy.vz !== 0) {
          enemy.vx = 0;
          enemy.vz = 0;
          enemy.y = sampleTerrainHeight(enemy.x, enemy.z);
        }
        if (enemy.ragdollSec <= 0) {
          this.enemies.splice(i, 1);
        }
        continue;
      }

      // Burn DoT
      if (enemy.burnSec > 0) {
        enemy.burnSec = Math.max(0, enemy.burnSec - dt);
        if (!this.damageEnemy(enemy, 18 * dt, false, false, false, 0, 0, 0, true)) {
          continue;
        }
      }

      const spec = ENEMY_SPECS[enemy.kind];
      const dx = this.player.x - enemy.x;
      const dz = this.player.z - enemy.z;
      const dist = Math.sqrt(dx * dx + dz * dz);

      // Clawing up out of bubbling sludge: stationary & non-attacking while still 100% shootable
      if (enemy.emergeSec > 0) {
        enemy.emergeSec = Math.max(0, enemy.emergeSec - dt);
        enemy.vx = 0;
        enemy.vz = 0;
        enemy.yaw = Math.atan2(dx, dz);
        enemy.y = sampleTerrainHeight(enemy.x, enemy.z);
        continue;
      }

      // Vehicle hull Clinger behavior: rides on vehicle hull and chips armor until peeled off
      if (enemy.clingingSlot >= 0) {
        if (!this.player.inVehicle || this.vehicle.disabledSec > 0) {
          enemy.clingingSlot = -1;
          this.recountVehicleClingers();
        } else {
          this.positionClingerOnVehicle(enemy);
          enemy.attackAnimSec = ATTACK_ANIM_SEC;
          if (!this.godMode) {
            this.vehicle.armor = Math.max(0, this.vehicle.armor - 4.5 * dt);
            if (this.vehicleClingerHullHitCooldownSec <= 0) {
              this.vehicleClingerHullHitCooldownSec = 0.9;
              this.emit({ type: "vehicle-hull-hit", x: enemy.x, z: enemy.z });
            }
            if (this.vehicle.armor <= 0) {
              this.damageVehicle(1, enemy.x, enemy.z);
            }
          }
          continue;
        }
      }

      // Natural clinger latch onto slow-moving vehicle hull (or after striking a stopped hull)
      if (
        !this.godMode &&
        this.player.inVehicle &&
        this.vehicle.disabledSec <= 0 &&
        Math.abs(this.vehicle.speed) < 8.5 &&
        (Math.abs(this.vehicle.speed) >= 0.35 || enemy.attackCooldownSec > 0) &&
        this.vehicle.clingerCount < CLINGER_MAX_COUNT &&
        (enemy.kind === "roamer" || enemy.kind === "sprinter") &&
        dist < 3.4
      ) {
        const freeSlot = this.findFreeClingerSlot();
        if (freeSlot >= 0) {
          enemy.clingingSlot = freeSlot;
          enemy.climbingProgress = 1;
          this.positionClingerOnVehicle(enemy);
          this.recountVehicleClingers();
          this.emit({ type: "vehicle-clinger-latch" });
          continue;
        }
      }

      // Snare vine-rooting tether maintenance
      if (enemy.snareTargetPlayer) {
        if (
          this.player.snaredByEnemyId !== enemy.id ||
          this.player.downed ||
          this.player.inVehicle
        ) {
          enemy.snareTargetPlayer = false;
        } else {
          enemy.yaw = Math.atan2(dx, dz);
          this.damagePlayer(SNARE_DPS * dt, false, enemy.x, enemy.z, true);
          continue;
        }
      }

      // Stalker long-range red-laser sniper telegraph & lethal spike shot
      if (enemy.kind === "stalker" && enemy.stalkerTelegraphSec > 0) {
        enemy.stalkerTelegraphSec = Math.max(0, enemy.stalkerTelegraphSec - dt);
        enemy.yaw = Math.atan2(dx, dz);
        enemy.stalkerTargetX += (this.player.x - enemy.stalkerTargetX) * Math.min(1, dt * 4.5);
        enemy.stalkerTargetY = this.player.y + (this.player.inVehicle ? 1.4 : 1.3);
        enemy.stalkerTargetZ += (this.player.z - enemy.stalkerTargetZ) * Math.min(1, dt * 4.5);
        if (enemy.stalkerTelegraphSec === 0) {
          enemy.attackCooldownSec = spec.attackCooldownSec;
          enemy.attackAnimSec = ATTACK_ANIM_SEC;
          const startY = enemy.y + 1.55;
          const occludedWorld = this.isOccludedByWorld(
            enemy.x,
            startY,
            enemy.z,
            this.player.x,
            this.player.y + 1.25,
            this.player.z,
          );
          const blockedByBarricade =
            this.barricade.active &&
            Math.hypot(this.player.x - this.barricade.x, this.player.z - this.barricade.z) <=
              BARRICADE_RADIUS * 0.75;
          this.pushTracerVfx(
            enemy.x,
            startY,
            enemy.z,
            enemy.stalkerTargetX,
            enemy.stalkerTargetY,
            enemy.stalkerTargetZ,
            "#FF1E3C",
            0.22,
          );
          if (!occludedWorld && !blockedByBarricade) {
            const aimErr = Math.hypot(
              this.player.x - enemy.stalkerTargetX,
              this.player.z - enemy.stalkerTargetZ,
            );
            if (aimErr <= (this.player.inVehicle ? 3.2 : 2.1)) {
              if (this.player.inVehicle) {
                this.damageVehicle(STALKER_DAMAGE_VEHICLE, enemy.x, enemy.z);
              } else {
                this.damagePlayer(STALKER_DAMAGE_PLAYER, false, enemy.x, enemy.z);
              }
            }
          }
        }
        continue;
      }

      // Goon (Crystal Brute) telegraphed ground-pound slam state machine
      if (enemy.kind === "goon") {
        if (enemy.bossAttackKind !== "none") {
          this.stepGoonSpecialAttack(enemy, dt, dx, dz, dist);
          continue;
        }
        if (dist <= GOON_SLAM_TRIGGER_RANGE && enemy.attackCooldownSec <= 0) {
          enemy.bossAttackKind = "goon-slam-windup";
          enemy.bossAttackTimerSec = GOON_SLAM_WINDUP_SEC;
          enemy.yaw = Math.atan2(dx, dz);
          this.emit({ type: "zombie-vocal", kind: "goon", x: enemy.x, z: enemy.z });
          continue;
        }
      }

      // Slob Boss telegraphed special attack state machine (Ground Slam, Bull Rush Charge & Sludge Artillery)
      if (enemy.kind === "slob-boss") {
        if (enemy.bossAttackKind !== "none") {
          this.stepSlobBossSpecialAttack(enemy, dt, dx, dz, dist, op.enemySpeedMult);
          if (enemy.bossAttackKind === "charge-windup" || enemy.bossAttackKind === "charge-rush") {
            sawActiveBossCharge = true;
          }
          continue;
        }
        this.bossSpecialCooldownSec -= dt;
        if (this.bossSpecialCooldownSec <= 0) {
          if (dist <= 8.5 || (!this.player.inVehicle && dist <= 9.0)) {
            enemy.bossAttackKind = "slam-windup";
            enemy.bossAttackTimerSec = BOSS_SLAM_WINDUP_SEC;
            this.bossSpecialCooldownSec = 7.5;
            enemy.yaw = Math.atan2(dx, dz);
            this.emit({ type: "boss-attack", kind: "slam-windup", x: enemy.x, z: enemy.z });
            continue;
          }
          if (dist <= 38.0) {
            const canArtillery = (this.player.inVehicle && dist > 8.5) || dist > 11.0;
            const canCharge = dist <= 28.0;
            if (
              canArtillery &&
              (!canCharge || this.player.inVehicle || !this.bossLastRangedWasArtillery)
            ) {
              enemy.bossAttackKind = "artillery-windup";
              enemy.bossAttackTimerSec = BOSS_ARTILLERY_WINDUP_SEC;
              this.bossSpecialCooldownSec = 7.5;
              this.bossLastRangedWasArtillery = true;
              enemy.yaw = Math.atan2(dx, dz);
              this.emit({ type: "boss-attack", kind: "artillery-launch", x: enemy.x, z: enemy.z });
              continue;
            }
            if (canCharge) {
              const invD = 1 / Math.max(0.01, dist);
              enemy.bossAttackKind = "charge-windup";
              enemy.bossAttackTimerSec = BOSS_CHARGE_WINDUP_SEC;
              enemy.bossChargeDirX = dx * invD;
              enemy.bossChargeDirZ = dz * invD;
              enemy.yaw = Math.atan2(enemy.bossChargeDirX, enemy.bossChargeDirZ);
              this.bossSpecialCooldownSec = 8.0;
              this.bossLastRangedWasArtillery = false;
              this.bossChargeOriginX = enemy.x;
              this.bossChargeOriginZ = enemy.z;
              this.syncBossChargeLane(enemy);
              sawActiveBossCharge = true;
              this.emit({ type: "boss-attack", kind: "charge-roar", x: enemy.x, z: enemy.z });
              continue;
            }
          }
        }
      }

      // Bait Grenade lure override (pulls non-boss zombies within 24m)
      let steerTargetX = this.player.x;
      let steerTargetZ = this.player.z;
      let luredByBait = false;
      if (this.baitLure.active && enemy.kind !== "slob-boss") {
        const bLureDx = this.baitLure.x - enemy.x;
        const bLureDz = this.baitLure.z - enemy.z;
        if (bLureDx * bLureDx + bLureDz * bLureDz <= BAIT_LURE_RADIUS * BAIT_LURE_RADIUS) {
          steerTargetX = this.baitLure.x;
          steerTargetZ = this.baitLure.z;
          luredByBait = true;
        }
      }
      const sdx = steerTargetX - enemy.x;
      const sdz = steerTargetZ - enemy.z;
      const steerDist = Math.sqrt(sdx * sdx + sdz * sdz);

      // Walk around long walls instead of pressing against them
      const detouring =
        !luredByBait && sampleNavDetour(this.playerNav, enemy.x, enemy.z, this.navDirScratch);
      const detourX = this.navDirScratch.x;
      const detourZ = this.navDirScratch.z;
      enemy.yaw = detouring ? Math.atan2(detourX, detourZ) : Math.atan2(sdx, sdz);

      const bdx = enemy.x - this.barricade.x;
      const bdz = enemy.z - this.barricade.z;
      const slowedByBarricade = this.barricade.active && bdx * bdx + bdz * bdz <= barricadeRadSq;
      const slowedByWire = this.isSlowedByBarbedWire(enemy.x, enemy.z);
      const slowMult =
        (slowedByBarricade ? 0.35 : 1) *
        (slowedByWire ? 0.45 : 1) *
        (enemy.staggerSec > 0 ? 0.35 : 1) *
        (enemy.skunkBuffedSec > 0 ? SKUNK_SPEED_MULT : 1);
      const moveSpeed = spec.speed * op.enemySpeedMult * slowMult;

      const stopDist = luredByBait
        ? 1.4
        : enemy.kind === "spitter"
          ? 13
          : enemy.kind === "stalker"
            ? 24
            : enemy.kind === "snare"
              ? SNARE_RANGE * 0.88
              : enemy.kind === "slob-boss" && this.player.inVehicle
                ? BOSS_STOP_DIST_VEHICLE_M
                : spec.attackRange * 0.85;
      if ((detouring || steerDist > stopDist) && steerDist > 0.01) {
        const baseNx = detouring ? detourX : sdx / steerDist;
        const baseNz = detouring ? detourZ : sdz / steerDist;
        const bias = enemy.stuckSec > 0 ? enemy.steerBiasDir : 0;
        const dirX = steerAroundX(baseNx, baseNz, bias);
        const dirZ = steerAroundZ(baseNx, baseNz, bias);
        const prevX = enemy.x;
        const prevZ = enemy.z;
        const resolved = this.resolveDynamicCollisions(
          enemy.x + (dirX * moveSpeed + enemy.vx) * dt,
          enemy.z + (dirZ * moveSpeed + enemy.vz) * dt,
          enemy.radius,
          true,
          true,
          true,
        );
        enemy.x = resolved.x;
        enemy.z = resolved.z;
        const movedDist = Math.hypot(enemy.x - prevX, enemy.z - prevZ);
        if ((resolved.collided || movedDist < moveSpeed * dt * 0.35) && moveSpeed > 0.5) {
          enemy.steerBiasDir = this.pickSteerBias(
            prevX,
            prevZ,
            baseNx,
            baseNz,
            enemy.radius,
            enemy.steerBiasDir,
            enemy.id,
          );
          enemy.stuckSec = 0.65;
        }
        enemy.walkPhase += dt * moveSpeed * 1.65;
      } else if (
        !luredByBait &&
        this.player.y - enemy.y > 1.75 &&
        dist < 4.0 &&
        enemy.kind !== "spitter" &&
        enemy.kind !== "stalker"
      ) {
        // Walkable-boulder anti-cheese: circle gently rather than stacking inertly underneath
        const invD = 1 / Math.max(0.01, dist);
        const orbitDir = enemy.id % 2 === 0 ? 1 : -1;
        const ox = (-dz * invD * orbitDir - dx * invD * 0.35) * moveSpeed * 0.55;
        const oz = (dx * invD * orbitDir - dz * invD * 0.35) * moveSpeed * 0.55;
        const resolved = this.resolveDynamicCollisions(
          enemy.x + ox * dt,
          enemy.z + oz * dt,
          enemy.radius,
          true,
          true,
          true,
        );
        enemy.x = resolved.x;
        enemy.z = resolved.z;
        enemy.walkPhase += dt * moveSpeed * 1.1;
      } else if (Math.abs(enemy.vx) > 0.05 || Math.abs(enemy.vz) > 0.05) {
        const resolved = this.resolveDynamicCollisions(
          enemy.x + enemy.vx * dt,
          enemy.z + enemy.vz * dt,
          enemy.radius,
          true,
          true,
          true,
        );
        enemy.x = resolved.x;
        enemy.z = resolved.z;
      }
      if (this.barricade.active && enemy.kind !== "slob-boss") {
        const barRes = resolveCircleVsObb(
          enemy.x,
          enemy.z,
          enemy.radius,
          this.barricade.x,
          this.barricade.z,
          this.barricade.yaw,
          BARRICADE_HALF_W,
          BARRICADE_HALF_D,
          this.obstacleScratch,
        );
        if (barRes.collided) {
          const clamped = resolveCircleWorldCollisions(
            this.world,
            this.blastGateOpen,
            barRes.x,
            barRes.z,
            enemy.radius,
            this.collisionScratch,
          );
          enemy.x = clamped.x;
          enemy.z = clamped.z;
        }
      }
      enemy.y = sampleTerrainHeight(enemy.x, enemy.z);

      enemy.vx *= Math.max(0, 1 - dt * 6);
      enemy.vz *= Math.max(0, 1 - dt * 6);

      enemy.attackCooldownSec = Math.max(0, enemy.attackCooldownSec - dt);

      // Snare vine tether attack (roots player until shot/meleed free or bot rescues)
      if (enemy.kind === "snare") {
        if (
          !luredByBait &&
          !this.player.inVehicle &&
          !this.player.downed &&
          this.player.snaredByEnemyId === null &&
          dist <= SNARE_RANGE &&
          enemy.attackCooldownSec <= 0 &&
          !this.isOccludedByWorld(
            enemy.x,
            enemy.y + 1.35,
            enemy.z,
            this.player.x,
            this.player.y + 1.2,
            this.player.z,
          )
        ) {
          this.player.snaredByEnemyId = enemy.id;
          this.player.snareBreakHp = SNARE_BREAK_HP;
          enemy.snareTargetPlayer = true;
          enemy.attackCooldownSec = spec.attackCooldownSec;
          enemy.attackAnimSec = ATTACK_ANIM_SEC;
          this.emit({ type: "snare-vine-snap", x: enemy.x, z: enemy.z });
        }
        continue;
      }

      // Stalker long-range targeting laser acquisition
      if (enemy.kind === "stalker") {
        if (
          !luredByBait &&
          dist <= spec.attackRange &&
          enemy.attackCooldownSec <= 0 &&
          !this.isAnyStalkerAiming() &&
          !this.isOccludedByWorld(
            enemy.x,
            enemy.y + 1.55,
            enemy.z,
            this.player.x,
            this.player.y + 1.25,
            this.player.z,
          )
        ) {
          enemy.stalkerTelegraphSec = STALKER_TELEGRAPH_SEC;
          enemy.stalkerTargetX = this.player.x;
          enemy.stalkerTargetY = this.player.y + (this.player.inVehicle ? 1.4 : 1.3);
          enemy.stalkerTargetZ = this.player.z;
          this.emit({ type: "stalker-screech", x: enemy.x, z: enemy.z });
        }
        continue;
      }

      // Spitter ranged acid attack (compensates arc when player is perched on rocks/docks)
      if (enemy.kind === "spitter") {
        if (dist <= spec.attackRange && enemy.attackCooldownSec <= 0) {
          enemy.attackCooldownSec = spec.attackCooldownSec;
          enemy.attackAnimSec = ATTACK_ANIM_SEC;
          const invDist = 1 / Math.max(0.01, dist);
          const elevComp = clamp((this.player.y - enemy.y) * 0.85, -1.5, 3.5);
          this.spawnProjectile({
            kind: "acid-spit",
            x: enemy.x + dx * invDist * 0.7,
            y: enemy.y + 1.45,
            z: enemy.z + dz * invDist * 0.7,
            vx: dx * invDist * 19,
            vy: 1.8 + elevComp,
            vz: dz * invDist * 19,
            ttlSec: 1.8,
            fromPlayer: false,
          });
        }
        continue;
      }

      // Slob Boss periodic ranged acid lob with ballistic arc aimed at player torso height
      if (enemy.kind === "slob-boss") {
        this.bossAcidTimerSec -= dt;
        if (dist > 6 && dist <= 26 && this.bossAcidTimerSec <= 0) {
          this.bossAcidTimerSec = 4.2;
          const invDist = 1 / Math.max(0.01, dist);
          const speed = 21;
          const flightSec = Math.max(0.2, (dist - 1.4) / speed);
          const targetY = this.player.y + 1.2;
          const launchY = enemy.y + 2.8;
          const ballisticVy = clamp(
            (targetY - launchY + 0.5 * 4.5 * flightSec * flightSec) / flightSec,
            -8,
            6,
          );
          this.spawnProjectile({
            kind: "acid-spit",
            x: enemy.x + dx * invDist * 1.4,
            y: launchY,
            z: enemy.z + dz * invDist * 1.4,
            vx: dx * invDist * speed,
            vy: ballisticVy,
            vz: dz * invDist * speed,
            ttlSec: 2.2,
            fromPlayer: false,
          });
        }
      }

      // Nuker distinct audible fuse shriek tell when closing within 18m
      if (
        enemy.kind === "nuker" &&
        dist <= NUKER_TELL_RANGE &&
        !this.nukerTellEmittedIds.has(enemy.id)
      ) {
        this.nukerTellEmittedIds.add(enemy.id);
        this.emit({ type: "nuker-tell", x: enemy.x, z: enemy.z });
      }

      // Close-range melee / Nuker self-detonation
      const reach = spec.attackRange + (this.player.inVehicle ? 1.5 : 0);
      const maxVerticalReach = enemy.kind === "slob-boss" ? 3.2 : 1.75;
      if (
        dist <= reach &&
        Math.abs(this.player.y - enemy.y) <= maxVerticalReach &&
        enemy.attackCooldownSec <= 0
      ) {
        if (enemy.kind === "nuker") {
          this.nukerTellEmittedIds.delete(enemy.id);
          enemy.alive = false;
          enemy.hp = 0;
          enemy.hitFlashSec = 0;
          enemy.deathElapsedSec = 0;
          enemy.deathStyle = "collapse";
          enemy.deathDurationSec = 0.52;
          enemy.deathFallDir = enemy.id % 2 === 0 ? -1 : 1;
          enemy.ragdollSec = CORPSE_LIFETIME_SEC;
          this.pushBloodBurstVfx(enemy.x, enemy.y + 1.1, enemy.z, 0, 0.7, 0.7, 1.5, "molten");
          this.pushBloodDecalVfx(enemy.x, enemy.z, 1.4, "molten");
          this.triggerAreaExplosion(
            enemy.x,
            enemy.y + 1.1,
            enemy.z,
            5.5,
            95,
            "nuker",
            "#FF3B1F",
            true,
          );
          continue;
        }
        enemy.attackCooldownSec = spec.attackCooldownSec;
        enemy.attackAnimSec = ATTACK_ANIM_SEC;
        if (this.player.inVehicle) {
          this.damageVehicle(spec.damage * 0.75, enemy.x, enemy.z);
        } else {
          this.damagePlayer(spec.damage, true, enemy.x, enemy.z);
        }
      }

      // Balanced enemy chip damage on adjacent AI squadmates
      if (!this.godMode && this.squadmates.length > 0) {
        const mateChipDps = enemy.kind === "goon" || enemy.kind === "slob-boss" ? 26 : 12;
        const mateHitRadSq = (enemy.radius + 1.4) * (enemy.radius + 1.4);
        for (const mate of this.squadmates) {
          if (mate.downed || mate.inVehicle) continue;
          const mdx = mate.x - enemy.x;
          const mdz = mate.z - enemy.z;
          if (mdx * mdx + mdz * mdz <= mateHitRadSq) {
            mate.hp = Math.max(0, mate.hp - mateChipDps * dt);
            mate.hitFlashSec = 0.14;
            if (mate.hp <= 0) {
              mate.hp = 0;
              mate.downed = true;
              mate.bleedoutSec = PLAYER_DOWNED_BLEEDOUT_SEC;
              mate.reviveProgress = 0;
              mate.revivingTarget = "none";
              mate.targetEnemyId = null;
              mate.targetFortId = null;
              this.setRadio(mate.mercName.toUpperCase(), "I'm down! Need a pickup!", 4.0, true);
            }
          }
        }
      }
    }

    // Soft enemy-enemy separation over alive enemies only; hoist collision & terrain updates outside O(N²) loop
    const aliveIndices = this.aliveEnemyIndices;
    aliveIndices.length = 0;
    const enemyCount = this.enemies.length;
    if (this.enemySepDirty.length < enemyCount) {
      this.enemySepDirty = new Uint8Array(Math.max(enemyCount, this.enemySepDirty.length * 2));
    }
    const sepDirty = this.enemySepDirty;
    for (let i = 0; i < enemyCount; i += 1) {
      const e = this.enemies[i];
      if (e?.alive) {
        aliveIndices.push(i);
        sepDirty[i] = 0;
      }
    }

    const aliveCount = aliveIndices.length;
    const pushFactor = Math.min(0.5, dt * 6);
    for (let ii = 0; ii < aliveCount; ii += 1) {
      const idxA = aliveIndices[ii];
      if (idxA === undefined) continue;
      const a = this.enemies[idxA];
      if (!a) continue;
      for (let jj = ii + 1; jj < aliveCount; jj += 1) {
        const idxB = aliveIndices[jj];
        if (idxB === undefined) continue;
        const b = this.enemies[idxB];
        if (!b) continue;
        const minDist = a.radius + b.radius + 0.15;
        const sdx = b.x - a.x;
        const sdz = b.z - a.z;
        const dSq = sdx * sdx + sdz * sdz;
        if (dSq >= minDist * minDist) continue;
        const d = Math.sqrt(dSq);
        const nx = d > 1e-4 ? sdx / d : 1;
        const nz = d > 1e-4 ? sdz / d : 0;
        const push = (minDist - d) * pushFactor;
        a.x -= nx * push;
        a.z -= nz * push;
        b.x += nx * push;
        b.z += nz * push;
        sepDirty[idxA] = 1;
        sepDirty[idxB] = 1;
      }
    }

    for (let ii = 0; ii < aliveCount; ii += 1) {
      const idx = aliveIndices[ii];
      if (idx === undefined || sepDirty[idx] === 0) continue;
      const e = this.enemies[idx];
      if (!e) continue;
      const res = resolveCircleWorldCollisions(
        this.world,
        this.blastGateOpen,
        e.x,
        e.z,
        e.radius,
        this.collisionScratch,
      );
      e.x = res.x;
      e.z = res.z;
      if (this.barricade.active && e.kind !== "slob-boss") {
        const barRes = resolveCircleVsObb(
          e.x,
          e.z,
          e.radius,
          this.barricade.x,
          this.barricade.z,
          this.barricade.yaw,
          BARRICADE_HALF_W,
          BARRICADE_HALF_D,
          this.obstacleScratch,
        );
        if (barRes.collided) {
          const clamped = resolveCircleWorldCollisions(
            this.world,
            this.blastGateOpen,
            barRes.x,
            barRes.z,
            e.radius,
            this.collisionScratch,
          );
          e.x = clamped.x;
          e.z = clamped.z;
        }
      }
      e.y = sampleTerrainHeight(e.x, e.z);
    }

    if (!sawActiveBossCharge) {
      this.bossChargeLane.active = false;
      this.bossChargeLane.progress = 0;
    }
  }

  private syncBossChargeLane(enemy: EnemySimState): void {
    if (enemy.bossAttackKind === "charge-windup") {
      this.bossChargeOriginX = enemy.x;
      this.bossChargeOriginZ = enemy.z;
      const windupRatio = clamp(1 - enemy.bossAttackTimerSec / BOSS_CHARGE_WINDUP_SEC, 0, 1);
      this.bossChargeLane.active = true;
      this.bossChargeLane.originX = this.bossChargeOriginX;
      this.bossChargeLane.originZ = this.bossChargeOriginZ;
      this.bossChargeLane.dirX = enemy.bossChargeDirX;
      this.bossChargeLane.dirZ = enemy.bossChargeDirZ;
      this.bossChargeLane.length = BOSS_CHARGE_LANE_LENGTH;
      this.bossChargeLane.width = BOSS_CHARGE_LANE_WIDTH;
      this.bossChargeLane.progress = windupRatio * 0.55;
      return;
    }
    if (enemy.bossAttackKind === "charge-rush") {
      const rushRatio = clamp(1 - enemy.bossAttackTimerSec / BOSS_CHARGE_RUSH_SEC, 0, 1);
      this.bossChargeLane.active = true;
      this.bossChargeLane.originX = this.bossChargeOriginX;
      this.bossChargeLane.originZ = this.bossChargeOriginZ;
      this.bossChargeLane.dirX = enemy.bossChargeDirX;
      this.bossChargeLane.dirZ = enemy.bossChargeDirZ;
      this.bossChargeLane.length = BOSS_CHARGE_LANE_LENGTH;
      this.bossChargeLane.width = BOSS_CHARGE_LANE_WIDTH;
      this.bossChargeLane.progress = 0.55 + rushRatio * 0.45;
      return;
    }
    this.bossChargeLane.active = false;
    this.bossChargeLane.progress = 0;
  }

  private stepGoonSpecialAttack(
    enemy: EnemySimState,
    dt: number,
    dx: number,
    dz: number,
    dist: number,
  ): void {
    enemy.vx *= Math.max(0, 1 - dt * 8);
    enemy.vz *= Math.max(0, 1 - dt * 8);

    if (enemy.bossAttackKind === "goon-slam-windup") {
      enemy.yaw = Math.atan2(dx, dz);
      enemy.bossAttackTimerSec -= dt;
      if (enemy.bossAttackTimerSec <= 0) {
        this.pushExplosionVfx(
          enemy.x,
          enemy.y + 0.5,
          enemy.z,
          GOON_SLAM_RADIUS,
          "#FF5418",
          "ground-slam",
        );
        this.emit({ type: "boss-attack", kind: "goon-slam", x: enemy.x, z: enemy.z });
        const reach = GOON_SLAM_RADIUS + (this.player.inVehicle ? 1.4 : 0);
        if (dist <= reach && Math.abs(this.player.y - enemy.y) <= 2.6) {
          if (this.player.inVehicle) {
            this.damageVehicle(18, enemy.x, enemy.z);
          } else {
            this.damagePlayer(28, true, enemy.x, enemy.z);
          }
        }
        if (dist < 14) {
          this.cameraShake = Math.max(this.cameraShake, 0.16 * (1 - dist / 14));
        }
        for (const barrel of this.barrels) {
          if (barrel.exploded) continue;
          if (Math.hypot(barrel.x - enemy.x, barrel.z - enemy.z) <= GOON_SLAM_RADIUS) {
            this.detonateBarrel(barrel);
          }
        }
        if (!enemy.alive) {
          return;
        }
        enemy.bossAttackKind = "goon-slam-recover";
        enemy.bossAttackTimerSec = GOON_SLAM_RECOVER_SEC;
        enemy.attackCooldownSec = ENEMY_SPECS.goon.attackCooldownSec;
      }
      return;
    }

    if (enemy.bossAttackKind === "goon-slam-recover") {
      enemy.bossAttackTimerSec -= dt;
      if (enemy.bossAttackTimerSec <= 0) {
        enemy.bossAttackKind = "none";
        enemy.bossAttackTimerSec = 0;
      }
      return;
    }

    enemy.bossAttackKind = "none";
    enemy.bossAttackTimerSec = 0;
  }

  private launchBossArtilleryVolley(enemy: EnemySimState): void {
    const launchY = enemy.y + 3.1;
    const leadX = this.player.inVehicle
      ? this.player.x + Math.sin(this.vehicle.yaw) * this.vehicle.speed * 0.45
      : this.player.x;
    const leadZ = this.player.inVehicle
      ? this.player.z + Math.cos(this.vehicle.yaw) * this.vehicle.speed * 0.45
      : this.player.z;
    const tdx = leadX - enemy.x;
    const tdz = leadZ - enemy.z;
    const targetDist = clamp(Math.hypot(tdx, tdz), 7.5, 38.0);
    const baseYaw = targetDist > 0.01 ? Math.atan2(tdx, tdz) : enemy.yaw;
    const flightSec = clamp(1.22 + targetDist * 0.026, 1.55, 2.15);
    const bound = this.world.arenaHalfExtent - 1.5;

    for (let k = -1; k <= 1; k += 1) {
      const shotYaw = baseYaw + k * BOSS_ARTILLERY_FAN_RAD;
      const dirX = Math.sin(shotYaw);
      const dirZ = Math.cos(shotYaw);
      const launchX = enemy.x + dirX * 1.3;
      const launchZ = enemy.z + dirZ * 1.3;
      const aimDist = targetDist * (k === 0 ? 1.0 : 0.96);
      const aimX = clamp(enemy.x + dirX * aimDist, -bound, bound);
      const aimZ = clamp(enemy.z + dirZ * aimDist, -bound, bound);
      const aimY = sampleTerrainHeight(aimX, aimZ);
      const deltaX = aimX - launchX;
      const deltaZ = aimZ - launchZ;
      const clampedHorizDist = Math.hypot(deltaX, deltaZ);
      const horizSpeed = clampedHorizDist / flightSec;
      const vx = clampedHorizDist > 1e-4 ? (deltaX / clampedHorizDist) * horizSpeed : 0;
      const vz = clampedHorizDist > 1e-4 ? (deltaZ / clampedHorizDist) * horizSpeed : 0;
      const vy = clamp(
        (aimY - launchY + 0.5 * BOSS_ARTILLERY_GRAVITY * flightSec * flightSec) / flightSec,
        4.5,
        16.0,
      );
      this.spawnProjectile({
        kind: "sludge-artillery",
        x: launchX,
        y: launchY,
        z: launchZ,
        vx,
        vy,
        vz,
        ttlSec: BOSS_ARTILLERY_TTL_SEC,
        fromPlayer: false,
      });
    }
  }

  private stepSlobBossSpecialAttack(
    enemy: EnemySimState,
    dt: number,
    dx: number,
    dz: number,
    dist: number,
    speedMult: number,
  ): void {
    enemy.vx *= Math.max(0, 1 - dt * 8);
    enemy.vz *= Math.max(0, 1 - dt * 8);

    if (enemy.bossAttackKind === "slam-windup") {
      enemy.yaw = Math.atan2(dx, dz);
      enemy.bossAttackTimerSec -= dt;
      if (enemy.bossAttackTimerSec <= 0) {
        this.pushExplosionVfx(
          enemy.x,
          enemy.y + 0.6,
          enemy.z,
          BOSS_SLAM_RADIUS,
          "#FF2B3A",
          "ground-slam",
        );
        this.emit({ type: "boss-attack", kind: "slam-impact", x: enemy.x, z: enemy.z });
        const reach = BOSS_SLAM_RADIUS + (this.player.inVehicle ? 1.5 : 0);
        if (dist <= reach) {
          if (this.player.inVehicle) {
            this.damageVehicle(22, enemy.x, enemy.z);
          } else {
            this.damagePlayer(32, true, enemy.x, enemy.z);
          }
        }
        for (const barrel of this.barrels) {
          if (barrel.exploded) continue;
          if (Math.hypot(barrel.x - enemy.x, barrel.z - enemy.z) <= BOSS_SLAM_RADIUS) {
            this.detonateBarrel(barrel);
          }
        }
        if (!enemy.alive) {
          return;
        }
        enemy.bossAttackKind = "slam-recover";
        enemy.bossAttackTimerSec = BOSS_SLAM_RECOVER_SEC;
      }
      return;
    }

    if (enemy.bossAttackKind === "artillery-windup") {
      enemy.yaw = Math.atan2(dx, dz);
      enemy.bossAttackTimerSec -= dt;
      if (enemy.bossAttackTimerSec <= 0) {
        this.launchBossArtilleryVolley(enemy);
        enemy.bossAttackKind = "artillery-recover";
        enemy.bossAttackTimerSec = BOSS_ARTILLERY_RECOVER_SEC;
      }
      return;
    }

    if (
      enemy.bossAttackKind === "slam-recover" ||
      enemy.bossAttackKind === "charge-stun" ||
      enemy.bossAttackKind === "artillery-recover"
    ) {
      enemy.bossAttackTimerSec -= dt;
      if (enemy.bossAttackTimerSec <= 0) {
        enemy.bossAttackKind = "none";
        enemy.bossAttackTimerSec = 0;
      }
      return;
    }

    if (enemy.bossAttackKind === "charge-windup") {
      if (dist > 0.01) {
        const invD = 1 / dist;
        enemy.bossChargeDirX = dx * invD;
        enemy.bossChargeDirZ = dz * invD;
        enemy.yaw = Math.atan2(enemy.bossChargeDirX, enemy.bossChargeDirZ);
      }
      enemy.bossAttackTimerSec -= dt;
      if (enemy.bossAttackTimerSec <= 0) {
        enemy.bossAttackKind = "charge-rush";
        enemy.bossAttackTimerSec = BOSS_CHARGE_RUSH_SEC;
        this.bossChargeOriginX = enemy.x;
        this.bossChargeOriginZ = enemy.z;
      }
      this.syncBossChargeLane(enemy);
      return;
    }

    // "charge-rush": high-speed dash along (bossChargeDirX, bossChargeDirZ)
    const chargeSpeed = BOSS_CHARGE_SPEED * speedMult;
    enemy.yaw = Math.atan2(enemy.bossChargeDirX, enemy.bossChargeDirZ);
    const nextX = enemy.x + enemy.bossChargeDirX * chargeSpeed * dt;
    const nextZ = enemy.z + enemy.bossChargeDirZ * chargeSpeed * dt;
    const resolved = resolveCircleWorldCollisions(
      this.world,
      this.blastGateOpen,
      nextX,
      nextZ,
      enemy.radius,
      this.collisionScratch,
    );
    enemy.x = resolved.x;
    enemy.z = resolved.z;
    enemy.y = sampleTerrainHeight(enemy.x, enemy.z);
    enemy.walkPhase += dt * chargeSpeed * 1.4;

    const hitBarricade =
      this.barricade.active &&
      Math.hypot(enemy.x - this.barricade.x, enemy.z - this.barricade.z) <= enemy.radius + 1.1;

    if (resolved.collided || hitBarricade) {
      enemy.bossAttackKind = "charge-stun";
      enemy.bossAttackTimerSec = BOSS_CHARGE_STUN_SEC;
      this.pushExplosionVfx(enemy.x, enemy.y + 1.4, enemy.z, 4.5, "#FFB84D");
      this.emit({ type: "boss-attack", kind: "charge-crash", x: enemy.x, z: enemy.z });
      return;
    }

    if (this.measureBossGap(enemy) <= 0.3) {
      if (this.player.inVehicle) {
        this.damageVehicle(28, enemy.x, enemy.z);
      } else {
        this.damagePlayer(34, true, enemy.x, enemy.z);
      }
      enemy.bossAttackKind = "slam-recover";
      enemy.bossAttackTimerSec = 0.7;
      return;
    }

    enemy.bossAttackTimerSec -= dt;
    if (enemy.bossAttackTimerSec <= 0) {
      enemy.bossAttackKind = "slam-recover";
      enemy.bossAttackTimerSec = 0.6;
    }
    this.syncBossChargeLane(enemy);
  }

  /**
   * The living boss is solid, and whoever moved gives way: he stops at the player, a squadmate or the
   * hull, and they stop at him. He also keeps an arm's length away unless he is charging, so a player
   * he has backed into a corner can always slip out.
   */
  private stepBossBody(boss: EnemySimState, dt: number): void {
    for (const mate of this.squadmates) {
      if (!mate.inVehicle && !mate.downed && this.stopAtBoss(boss, mate)) {
        mate.y = sampleTerrainHeight(mate.x, mate.z);
      }
    }
    const gap = this.measureBossGap(boss);
    const give = boss.bossAttackKind === "charge-rush" ? -gap : BOSS_PERSONAL_SPACE_M - gap;
    if (give <= 1e-4) {
      return;
    }
    const step = Math.max(-gap, Math.min(give, BOSS_BACK_OFF_SPEED * dt));
    const spot = resolveCircleWorldCollisions(
      this.world,
      this.blastGateOpen,
      boss.x - this.bossGapDir.x * step,
      boss.z - this.bossGapDir.z * step,
      boss.radius,
      this.collisionScratch,
    );
    boss.x = spot.x;
    boss.z = spot.z;
    boss.y = sampleTerrainHeight(boss.x, boss.z);
    if (this.measureBossGap(boss) < -1e-3) {
      this.stopPlayerAtBoss(boss);
    }
  }

  /** Free distance between the boss and the player or hull; `bossGapDir` points from him to them. */
  private measureBossGap(boss: EnemySimState): number {
    const dir = this.bossGapDir;
    if (!this.player.inVehicle) {
      const dx = this.player.x - boss.x;
      const dz = this.player.z - boss.z;
      const dist = Math.hypot(dx, dz);
      dir.x = dist > 0.01 ? dx / dist : Math.sin(boss.yaw);
      dir.z = dist > 0.01 ? dz / dist : Math.cos(boss.yaw);
      return dist - BOSS_BODY_RADIUS_M - PLAYER_RADIUS;
    }
    const v = this.vehicle;
    const sin = Math.sin(v.yaw);
    const cos = Math.cos(v.yaw);
    const relX = boss.x - v.x;
    const relZ = boss.z - v.z;
    const localX = relX * cos - relZ * sin;
    const localZ = relX * sin + relZ * cos;
    const outX = localX - clamp(localX, -VEHICLE_OBB_HALF_W, VEHICLE_OBB_HALF_W);
    const outZ = localZ - clamp(localZ, -VEHICLE_OBB_HALF_L, VEHICLE_OBB_HALF_L);
    const dist = Math.hypot(outX, outZ);
    if (dist > 0.01) {
      dir.x = -(outX * cos + outZ * sin) / dist;
      dir.z = -(outZ * cos - outX * sin) / dist;
      return dist - BOSS_BODY_RADIUS_M;
    }
    // His middle is inside the hull: the short way out is through the nearer side
    const side = localX >= 0 ? 1 : -1;
    dir.x = -side * cos;
    dir.z = side * sin;
    return Math.abs(localX) - VEHICLE_OBB_HALF_W - BOSS_BODY_RADIUS_M;
  }

  /** Puts the player, or the vehicle they drive, back at the boss's skin. True when they had overlapped. */
  private stopPlayerAtBoss(boss: EnemySimState): boolean {
    const gap = this.measureBossGap(boss);
    if (gap >= 0) {
      return false;
    }
    const mover = this.player.inVehicle ? this.vehicle : this.player;
    const spot = resolveCircleWorldCollisions(
      this.world,
      this.blastGateOpen,
      mover.x - this.bossGapDir.x * gap,
      mover.z - this.bossGapDir.z * gap,
      this.player.inVehicle ? VEHICLE_RADIUS : PLAYER_RADIUS,
      this.collisionScratch,
    );
    mover.x = spot.x;
    mover.z = spot.z;
    return true;
  }

  private stopAtBoss(boss: EnemySimState, mate: SquadmateSimState): boolean {
    const res = resolveCircleVsCircle(
      mate.x,
      mate.z,
      PLAYER_RADIUS,
      boss.x,
      boss.z,
      BOSS_BODY_RADIUS_M,
      this.obstacleScratch,
    );
    if (res.collided) {
      const spot = resolveCircleWorldCollisions(
        this.world,
        this.blastGateOpen,
        res.x,
        res.z,
        PLAYER_RADIUS,
        this.collisionScratch,
      );
      mate.x = spot.x;
      mate.z = spot.z;
    }
    return res.collided;
  }

  private findLivingBoss(): EnemySimState | null {
    for (const enemy of this.enemies) {
      if (enemy.alive && enemy.kind === "slob-boss") {
        return enemy;
      }
    }
    return null;
  }

  private stepMissionObjectives(dt: number): void {
    if (this.stage !== "extraction") {
      this.extractionInside = false;
      this.extractionReadyToBoard = false;
      this.extractionBoardElapsedSec = 0;
      this.extractionLandedSec = 0;
      this.chopperSolidity = 0;
      return;
    }
    this.chopperSolidity = chopperSolidity(
      1 - this.extractionRemainingSec / OPERATION_SPECS[this.operationId].extractionDurationSec,
    );
    const dist = Math.hypot(
      this.player.x - this.world.extractionCenter.x,
      this.player.z - this.world.extractionCenter.z,
    );
    this.extractionInside = !this.player.downed && dist <= this.world.extractionCenter.radius;
    if (this.extractionRemainingSec > 0) {
      if (this.extractionInside) {
        this.extractionRemainingSec = Math.max(0, this.extractionRemainingSec - dt);
      }
      if (this.extractionRemainingSec <= 0 && !this.extractionReadyToBoard) {
        this.extractionReadyToBoard = true;
        this.extractionBoardElapsedSec = 0;
        this.extractionLandedSec = 0;
        this.setPhaseBanner("CHOPPER LANDED", "Move onto the center boarding pad to extract!");
        this.setRadio(
          "LEON DORSEY",
          "Chopper is on the deck! Get into the center boarding zone now!",
          4.5,
          true,
        );
      }
      return;
    }

    // Chopper is on the deck: require physical arrival inside the center boarding zone!
    this.extractionReadyToBoard = true;
    this.extractionLandedSec += dt;
    const insideBoardingPad =
      !this.player.downed &&
      dist <= EXTRACTION_BOARDING_RADIUS &&
      this.extractionLandedSec > EXTRACTION_LANDED_BEAT_SEC;
    if (insideBoardingPad) {
      this.extractionBoardElapsedSec += dt;
      if (this.extractionBoardElapsedSec >= EXTRACTION_BOARDING_HOLD_SEC) {
        this.finishMission(true);
      }
    } else {
      this.extractionBoardElapsedSec = Math.max(0, this.extractionBoardElapsedSec - dt * 1.5);
    }
  }

  private finishMission(victory: boolean): void {
    if (this.mode === "victory" || this.mode === "defeat") {
      return;
    }
    this.mode = victory ? "victory" : "defeat";
    this.detachWinch();
    this.resetInteractHold(true);
    const op = OPERATION_SPECS[this.operationId];
    const completionSludgite = victory ? Math.round(100 * op.scoreMult) : 20;
    const completionXp = victory ? Math.round(220 * op.scoreMult) : 60;
    const sludgeSeedBonusXp = victory && this.player.hasSludgeSeed ? SLUDGE_SEED_BONUS_XP : 0;
    this.runEarnedSludgite += completionSludgite;
    this.runEarnedXp += completionXp + sludgeSeedBonusXp;
    this.sludgite = Math.min(MAX_PROGRESSION_VALUE, this.sludgite + this.runEarnedSludgite);
    this.classXp[this.classId] = Math.min(
      MAX_PROGRESSION_VALUE,
      this.classXp[this.classId] + this.runEarnedXp,
    );
    this.lastEarnedSludgite = this.runEarnedSludgite;
    this.lastEarnedXp = this.runEarnedXp;
    const { score, rank } = this.computeScoreAndRankInto(this.scoreRankScratch);
    this.emit({ type: "mission-end", victory, rank, score });
  }

  private spawnEnemy(
    kind: EnemyKind,
    rawX: number,
    rawZ: number,
    emergeDurationSec = 0,
    initialProgress = 0,
  ): EnemySimState {
    const spec = ENEMY_SPECS[kind];
    // The boss total is the same everywhere: the hard operation already adds escorts around it
    const hpMult = kind === "slob-boss" ? 1 : OPERATION_SPECS[this.operationId].enemyHpMult;
    const scaledHp = Math.round(spec.hp * hpMult);
    const resolved = this.resolveDynamicCollisions(rawX, rawZ, spec.radius, true, true, true);
    const safeDur = Number.isFinite(emergeDurationSec) ? Math.max(0, emergeDurationSec) : 0;
    const safeProgress = Number.isFinite(initialProgress) ? clamp(initialProgress, 0, 1) : 0;
    const emergeSec = safeDur > 0 ? safeDur * (1 - safeProgress) : 0;
    const id = this.nextEntityId++;
    const enemy: EnemySimState = {
      id,
      kind,
      x: resolved.x,
      y: sampleTerrainHeight(resolved.x, resolved.z),
      z: resolved.z,
      vx: 0,
      vz: 0,
      yaw: Math.atan2(this.player.x - resolved.x, this.player.z - resolved.z),
      hp: scaledHp,
      maxHp: scaledHp,
      radius: spec.radius,
      height: spec.height,
      attackCooldownSec: 0.4,
      burnSec: 0,
      hitFlashSec: 0,
      walkPhase: this.nextRandom() * Math.PI * 2,
      ragdollSec: 0,
      deathElapsedSec: 0,
      deathDurationSec: 0.52,
      deathStyle: "collapse",
      deathFallDir: 1,
      staggerSec: 0,
      staggerPitch: 0,
      staggerYaw: 0,
      headPopped: false,
      emergeSec,
      emergeDurationSec: safeDur,
      attackAnimSec: 0,
      dismemberMask: 0,
      bossAttackKind: "none",
      bossAttackTimerSec: 0,
      bossChargeDirX: 0,
      bossChargeDirZ: 1,
      tankIntact: kind === "skunk",
      skunkBuffedSec: 0,
      snareTargetPlayer: false,
      stalkerTelegraphSec: 0,
      stalkerTargetX: 0,
      stalkerTargetY: 0,
      stalkerTargetZ: 0,
      clingingSlot: -1,
      climbingProgress: 0,
      steerBiasDir: 0,
      stuckSec: 0,
      charred: false,
      alive: true,
    };
    this.enemies.push(enemy);
    if (kind === "goon") {
      this.emit({ type: "horror-stinger" });
    }
    if (safeDur > 0) {
      const eruptionRadius =
        kind === "slob-boss" ? 3.2 : kind === "goon" ? 2.05 : 1.35 + (id % 4) * 0.14;
      const ttl = SLUDGE_ERUPTION_TTL_SEC * (1 - safeProgress * 0.35);
      this.pushSludgeEruptionVfx(resolved.x, resolved.z, eruptionRadius, ttl);
      this.emit({ type: "sludge-emerge", x: resolved.x, z: resolved.z });
    }
    return enemy;
  }

  /** Runs once per step: removing corpses mid-damage-loop would skip the next living enemy. */
  private pruneExcessCorpses(): void {
    let corpseCount = 0;
    for (const enemy of this.enemies) {
      if (!enemy.alive && enemy.kind !== "slob-boss") {
        corpseCount += 1;
      }
    }
    for (; corpseCount > MAX_ZOMBIE_CORPSES; corpseCount -= 1) {
      let oldestIdx = -1;
      let oldestElapsed = -1;
      for (let i = 0; i < this.enemies.length; i += 1) {
        const enemy = this.enemies[i];
        if (!enemy || enemy.alive || enemy.kind === "slob-boss") {
          continue;
        }
        if (enemy.deathElapsedSec > oldestElapsed) {
          oldestElapsed = enemy.deathElapsedSec;
          oldestIdx = i;
        }
      }
      if (oldestIdx < 0) {
        break;
      }
      this.enemies.splice(oldestIdx, 1);
    }
  }

  private pickHordeKind(index: number, includeSpecials: boolean): EnemyKind {
    if (!includeSpecials) {
      return index % 3 === 0 ? "sprinter" : "roamer";
    }
    const roll = this.nextRandom();
    const goonEligible =
      this.countAliveGoons() < MAX_ACTIVE_GOONS &&
      (this.stage === "extraction" ||
        this.operationId === "red-tide" ||
        this.countDestroyedNests() >= 1);
    const extendedSpecials =
      this.stage !== "nests" ||
      this.countDestroyedNests() >= 1 ||
      this.operationId !== "sludge-valley";
    if (goonEligible) {
      if (roll < 0.1) return "goon";
      if (roll < 0.2) return "nuker";
      if (roll < 0.3) return "spitter";
      if (extendedSpecials) {
        if (roll < 0.37) return "skunk";
        if (roll < 0.43) return "snare";
        if (roll < 0.49) return "stalker";
      }
      if (roll < 0.68) return "sprinter";
      return "roamer";
    }
    if (extendedSpecials) {
      if (roll < 0.12) return "nuker";
      if (roll < 0.24) return "spitter";
      if (roll < 0.32) return "skunk";
      if (roll < 0.39) return "snare";
      if (roll < 0.45) return "stalker";
      if (roll < 0.66) return "sprinter";
      return "roamer";
    }
    if (roll < 0.14) return "nuker";
    if (roll < 0.28) return "spitter";
    if (roll < 0.56) return "sprinter";
    return "roamer";
  }

  /** Stalkers take turns: a laser can be dodged or broken, three at once cannot. */
  private isAnyStalkerAiming(): boolean {
    for (const enemy of this.enemies) {
      if (enemy.alive && enemy.kind === "stalker" && enemy.stalkerTelegraphSec > 0) return true;
    }
    return false;
  }

  private countAliveGoons(): number {
    let count = 0;
    for (const enemy of this.enemies) {
      if (enemy.alive && enemy.kind === "goon") count += 1;
    }
    return count;
  }

  private findActiveBoss(): EnemySimState | null {
    for (let i = 0; i < this.enemies.length; i += 1) {
      const e = this.enemies[i];
      if (e && e.kind === "slob-boss" && e.alive) {
        return e;
      }
    }
    return null;
  }

  private countDestroyedNests(): number {
    let count = 0;
    for (const nest of this.nests) {
      if (nest.destroyed) count += 1;
    }
    return count;
  }

  private countAliveEnemies(): number {
    let count = 0;
    for (const enemy of this.enemies) {
      if (enemy.alive) count += 1;
    }
    return count;
  }

  private countAliveRegularZombies(): number {
    let count = 0;
    for (const enemy of this.enemies) {
      if (enemy.alive && enemy.kind !== "slob-boss") count += 1;
    }
    return count;
  }

  private pushTracerVfx(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    colorHex: string,
    maxTtlSec: number,
  ): void {
    if (this.tracers.length >= MAX_TRACERS) {
      this.tracers.shift();
    }
    this.tracers.push({
      id: this.nextEntityId++,
      x0,
      y0,
      z0,
      x1,
      y1,
      z1,
      colorHex,
      ttlSec: maxTtlSec,
      maxTtlSec,
    });
  }

  private pushExplosionVfx(
    x: number,
    y: number,
    z: number,
    radius: number,
    colorHex: string,
    style: "fireball" | "ground-slam" = "fireball",
  ): void {
    if (this.explosions.length >= MAX_EXPLOSIONS) {
      this.explosions.shift();
    }
    this.explosions.push({
      id: this.nextEntityId++,
      x,
      y,
      z,
      radius,
      style,
      colorHex,
      ttlSec: EXPLOSION_VFX_DURATION_SEC,
      maxTtlSec: EXPLOSION_VFX_DURATION_SEC,
    });
  }

  private pushBloodBurstVfx(
    x: number,
    y: number,
    z: number,
    rawDirX: number,
    rawDirY: number,
    rawDirZ: number,
    intensity: number,
    kind: BloodKind,
  ): void {
    if (this.bloodBursts.length >= MAX_BLOOD_BURSTS) {
      this.bloodBursts.shift();
    }
    const id = this.nextEntityId++;
    const len = Math.hypot(rawDirX, rawDirY, rawDirZ);
    const inv = len > 1e-4 ? 1 / len : 0;
    const dirX = inv > 0 ? rawDirX * inv : 0;
    const dirY = inv > 0 ? rawDirY * inv : 0.41;
    const dirZ = inv > 0 ? rawDirZ * inv : 0.912;
    const maxTtlSec = 0.42 + ((id * 37) % 17) * 0.01;
    this.bloodBursts.push({
      id,
      x,
      y,
      z,
      dirX,
      dirY,
      dirZ,
      intensity: clamp(intensity, 0.25, 2),
      kind,
      ttlSec: maxTtlSec,
      maxTtlSec,
    });
  }

  private pushBloodDecalVfx(x: number, z: number, radius: number, kind: BloodKind): void {
    if (this.bloodDecals.length >= MAX_BLOOD_DECALS) {
      this.bloodDecals.shift();
    }
    const id = this.nextEntityId++;
    const bound = this.world.arenaHalfExtent - 0.8;
    const yaw = (id * 2.399963229728653) % (Math.PI * 2);
    this.bloodDecals.push({
      id,
      x: clamp(x, -bound, bound),
      z: clamp(z, -bound, bound),
      yaw,
      radius: clamp(radius, 0.45, 1.85),
      kind,
      ageSec: 0,
      maxAgeSec: BLOOD_DECAL_MAX_AGE_SEC,
    });
  }

  private pushSludgeEruptionVfx(
    x: number,
    z: number,
    radius: number,
    ttlSec = SLUDGE_ERUPTION_TTL_SEC,
  ): void {
    if (this.sludgeEruptions.length >= MAX_SLUDGE_ERUPTIONS) {
      this.sludgeEruptions.shift();
    }
    const bound = this.world.arenaHalfExtent - 1.0;
    this.sludgeEruptions.push({
      id: this.nextEntityId++,
      x: clamp(x, -bound, bound),
      z: clamp(z, -bound, bound),
      radius: clamp(radius, 0.9, 4.0, 1.5),
      ttlSec: clamp(ttlSec, 0.4, SLUDGE_ERUPTION_TTL_SEC, SLUDGE_ERUPTION_TTL_SEC),
      maxTtlSec: SLUDGE_ERUPTION_TTL_SEC,
    });
  }

  private pushBulletImpactVfx(
    x: number,
    y: number,
    z: number,
    rawNx: number,
    rawNy: number,
    rawNz: number,
    surface: BulletImpactSurface,
  ): void {
    if (this.bulletImpacts.length >= MAX_BULLET_IMPACTS) {
      this.bulletImpacts.shift();
    }
    const len = Math.hypot(rawNx, rawNy, rawNz);
    const inv = len > 1e-4 ? 1 / len : 0;
    this.bulletImpacts.push({
      id: this.nextEntityId++,
      x,
      y,
      z,
      nx: inv > 0 ? rawNx * inv : 0,
      ny: inv > 0 ? rawNy * inv : 1,
      nz: inv > 0 ? rawNz * inv : 0,
      surface,
      ttlSec: BULLET_IMPACT_TTL_SEC,
      maxTtlSec: BULLET_IMPACT_TTL_SEC,
    });
  }

  private pushKillFeed(label: string, points: number, isHeadshot: boolean): void {
    if (this.mode !== "playing") {
      return;
    }
    if (this.killFeed.length >= MAX_KILLFEED_ENTRIES) {
      this.killFeed.shift();
    }
    this.killFeed.push({
      id: this.nextEntityId++,
      label,
      points,
      isHeadshot,
      ttlSec: KILLFEED_TTL_SEC,
    });
  }

  private splashScreenBlood(intensityBoost: number, durationSec: number): void {
    if (this.mode !== "playing" || intensityBoost <= 0) {
      return;
    }
    this.player.screenBloodIntensity = clamp(
      this.player.screenBloodIntensity + intensityBoost,
      0,
      1,
    );
    this.player.screenBloodSec = Math.max(this.player.screenBloodSec, durationSec);
    this.player.screenBloodSeed += 1;
  }

  private computeObjectiveInfo(destroyedNests: number): {
    readonly title: string;
    readonly detail: string;
    readonly distanceM: number;
    readonly bearingDeg: number;
  } {
    let targetX = this.world.extractionCenter.x;
    let targetZ = this.world.extractionCenter.z;
    let title = "HOLD EXTRACTION HELIPAD";
    let detail = "Get inside the Extraction Helipad ring!";
    if (this.extractionReadyToBoard || this.extractionRemainingSec <= 0) {
      title = "BOARD EXTRACTION CHOPPER";
      detail = "Move onto the landed chopper boarding pad!";
    } else if (this.extractionInside) {
      const extractSec = Math.ceil(this.extractionRemainingSec);
      if (extractSec !== this.cachedExtractionCeilSec) {
        this.cachedExtractionCeilSec = extractSec;
        this.cachedExtractionDetail = `Chopper inbound — ${String(extractSec)}s remaining`;
      }
      detail = this.cachedExtractionDetail;
    }

    if (this.mode === "hub") {
      targetX = this.world.hubStations.barracks.x;
      targetZ = this.world.hubStations.barracks.z;
      title = "OUTPOST CAMP // HUB";
      detail = "Test weapons on the Firing Range or open Barracks Mission Terminal";
    } else if (this.stage === "nests") {
      let nearestNest: NestSimState | null = null;
      let bestDist = Infinity;
      for (const nest of this.nests) {
        if (nest.destroyed) continue;
        const d = Math.hypot(nest.x - this.player.x, nest.z - this.player.z);
        if (d < bestDist) {
          bestDist = d;
          nearestNest = nest;
        }
      }
      if (nearestNest) {
        if (
          !this.blastGateOpen &&
          nearestNest.z > this.world.blastGateCenter.z &&
          this.player.z < this.world.blastGateCenter.z
        ) {
          targetX = this.world.blastGateCenter.x;
          targetZ = this.world.blastGateCenter.z;
          title = "BREACH BLAST GATE";
          detail = "Rip open with Maverick Winch or blast through with firepower";
        } else {
          targetX = nearestNest.x;
          targetZ = nearestNest.z;
          if (
            destroyedNests !== this.cachedNestTitleDestroyed ||
            this.nests.length !== this.cachedNestTitleTotal
          ) {
            this.cachedNestTitleDestroyed = destroyedNests;
            this.cachedNestTitleTotal = this.nests.length;
            this.cachedNestTitle = `DESTROY SLUDGE NESTS: ${String(destroyedNests)}/${String(this.nests.length)}`;
          }
          if (nearestNest.label !== this.cachedNestTargetLabel) {
            this.cachedNestTargetLabel = nearestNest.label;
            this.cachedNestTargetDetail = `Target: ${nearestNest.label}`;
          }
          title = this.cachedNestTitle;
          detail = this.cachedNestTargetDetail;
        }
      }
    } else if (this.stage === "boss") {
      if (this.churchWave > 0 && this.churchWaveRemainingSec > 0) {
        targetX = this.world.extractionCenter.x;
        targetZ = this.world.extractionCenter.z;
        const waveSec = Math.ceil(this.churchWaveRemainingSec);
        if (this.churchWave !== this.cachedChurchWaveNum) {
          this.cachedChurchWaveNum = this.churchWave;
          this.cachedChurchWaveTitle = `ST. GODARD'S SIEGE — WAVE ${String(this.churchWave)}/3`;
        }
        if (waveSec !== this.cachedChurchWaveSec) {
          this.cachedChurchWaveSec = waveSec;
          this.cachedChurchWaveDetail =
            this.churchWave < 3
              ? `Hold the Gothic Church courtyard — ${String(waveSec)}s until next bell`
              : `Defeat the Slob Boss to trigger the Gallagher Shockwave!`;
        }
        title = this.cachedChurchWaveTitle;
        detail = this.cachedChurchWaveDetail;
      } else if (this.blitzWaveTimerSec > 0) {
        targetX = 0;
        targetZ = 62;
        title = "SLOB BLITZ // MEGA-WAVE";
        const blitzSec = Math.ceil(this.blitzWaveTimerSec);
        if (blitzSec !== this.cachedBlitzCeilSec) {
          this.cachedBlitzCeilSec = blitzSec;
          this.cachedBlitzDetail = `Mutated Slob incoming in ${String(blitzSec)}s — fortify Helipad!`;
        }
        detail = this.cachedBlitzDetail;
      } else {
        const boss = this.findActiveBoss();
        targetX = boss ? boss.x : 0;
        targetZ = boss ? boss.z : 70;
        title = "SLAY THE SLOB ABOMINATION";
        detail = "Shoot the glowing crimson shoulder pustules for 2.5× CRIT";
      }
    }

    const dx = targetX - this.player.x;
    const dz = targetZ - this.player.z;
    const distanceM = Math.round(Math.hypot(dx, dz));
    const lookYaw = this.player.inVehicle ? this.vehicle.turretYaw : this.player.yaw;
    const targetYaw = Math.atan2(dx, dz);
    const bearingDeg = Math.round((wrapAngleRad(targetYaw - lookYaw) * 180) / Math.PI);

    this.objectiveScratch.title = title;
    this.objectiveScratch.detail = detail;
    this.objectiveScratch.distanceM = distanceM;
    this.objectiveScratch.bearingDeg = bearingDeg;
    return this.objectiveScratch;
  }

  private computeGrenadeHazard(): GrenadeHazardIndicator | null {
    if (this.mode !== "playing" && this.mode !== "hub") {
      return null;
    }
    let nearest: ProjectileSimState | null = null;
    let bestDistSq = GRENADE_HAZARD_RADIUS_M * GRENADE_HAZARD_RADIUS_M;
    for (let i = 0; i < this.projectiles.length; i += 1) {
      const p = this.projectiles[i];
      if (!p || p.kind !== "grenade") continue;
      const dx = p.x - this.player.x;
      const dz = p.z - this.player.z;
      const distSq = dx * dx + dz * dz;
      if (distSq <= bestDistSq) {
        bestDistSq = distSq;
        nearest = p;
      }
    }
    if (!nearest) {
      return null;
    }
    const dx = nearest.x - this.player.x;
    const dz = nearest.z - this.player.z;
    const dist = Math.sqrt(bestDistSq);
    const lookYaw = this.player.inVehicle ? this.vehicle.turretYaw : this.player.yaw;
    const targetYaw = Math.atan2(dx, dz);
    this.grenadeHazardScratch.distanceM = Math.max(0, Math.round(dist * 10) / 10);
    this.grenadeHazardScratch.bearingDeg = Math.round(
      (wrapAngleRad(targetYaw - lookYaw) * 180) / Math.PI,
    );
    this.grenadeHazardScratch.fuseRatio = clamp(1 - nearest.ttlSec / GRENADE_FUSE_SEC, 0, 1);
    return this.grenadeHazardScratch;
  }

  private setPromptScratch(kind: ContextPromptKind, label: string): ContextPrompt {
    this.hudPromptScratch.kind = kind;
    this.hudPromptScratch.label = label;
    return this.hudPromptScratch;
  }

  private computeContextPrompt(winchCandidate: WinchAnchorDef | null): ContextPrompt | null {
    if (this.mode === "hub") {
      const station = this.findActiveHubStation();
      if (station === "barracks") {
        return this.setPromptScratch("hub-barracks", "Open Barracks Mission Terminal");
      }
      if (station === "locker") {
        return this.setPromptScratch("hub-locker", "Open Class Locker");
      }
      if (station === "ammo") {
        return this.setPromptScratch("hub-ammo", "HOLD TO REFILL RANGE AMMO");
      }
      return null;
    }

    if (this.mode !== "playing" || this.player.downed) {
      return null;
    }

    const vehicleShort = VEHICLE_SPECS[this.vehicle.kind].shortName;
    const vehicleFull =
      this.vehicle.kind === "maverick"
        ? "MAVERICK 4x4"
        : VEHICLE_SPECS[this.vehicle.kind].name.toUpperCase();
    if (this.player.inVehicle) {
      if (this.interactHoldKind === "exit-vehicle") {
        return this.setPromptScratch("exit-vehicle", `HOLD TO EXIT ${vehicleShort}`);
      }
      if (this.vehicle.winchActive) {
        return null;
      }
      if (winchCandidate?.isBlastGate && !this.blastGateOpen) {
        return this.setPromptScratch("winch-gate", "HOLD WINCH TO RIP BLAST GATE");
      }
      if (this.vehicle.inMud && winchCandidate) {
        return this.setPromptScratch("winch-mud", "HOLD WINCH TO PULL FREE");
      }
      return this.setPromptScratch("exit-vehicle", `HOLD TO EXIT ${vehicleShort}`);
    }

    const downedMate = this.findNearbyDownedSquadmate(
      this.player.x,
      this.player.z,
      PLAYER_REVIVE_RADIUS,
    );
    if (downedMate) {
      if (
        downedMate.index !== this.cachedRevivePromptIdx ||
        downedMate.mercName !== this.cachedRevivePromptName
      ) {
        this.cachedRevivePromptIdx = downedMate.index;
        this.cachedRevivePromptName = downedMate.mercName;
        this.cachedRevivePromptLabel = `HOLD TO REVIVE ${downedMate.mercName.toUpperCase()}`;
      }
      return this.setPromptScratch("revive-squadmate", this.cachedRevivePromptLabel);
    }

    if (this.isNearSludgeSeed()) {
      return this.setPromptScratch("pickup-sludge-seed", "HOLD TO COLLECT SLUDGE SEED");
    }

    if (this.canRefuelVehicle()) {
      return this.setPromptScratch("refuel-vehicle", "HOLD TO POUR FUEL CAN (+65 FUEL)");
    }

    if (
      this.player.carryingFuelCanId === null &&
      this.findNearbyFuelCan(this.player.x, this.player.z, FUEL_CAN_INTERACT_RADIUS)
    ) {
      return this.setPromptScratch("pickup-fuel-can", "HOLD TO PICK UP FUEL CAN");
    }

    if (this.canRepairVehicle()) {
      return this.setPromptScratch("repair-vehicle", `HOLD TO REPAIR ${vehicleShort}`);
    }

    if (this.vehicle.disabledSec <= 0) {
      if (this.canUseVehicleTailgateStation()) {
        if (this.vehicle.kind === "ambulance") {
          return this.setPromptScratch("vehicle-ammo-box", "HOLD TO USE MED-STATION");
        }
        return this.setPromptScratch(
          "vehicle-ammo-box",
          VEHICLE_AMMO_PROMPT_LABELS[this.player.activeWeapon],
        );
      }
      if (this.canBoardVehicle()) {
        return this.setPromptScratch("enter-vehicle", `HOLD TO ENTER ${vehicleFull}`);
      }
    }

    const repairFort = this.findNearbyRepairableFortification(
      this.player.x,
      this.player.z,
      FORTIFICATION_BUILD_RADIUS,
    );
    if (repairFort) {
      const needsReload = repairFort.maxAmmo > 0 && repairFort.ammo < repairFort.maxAmmo;
      const verb = needsReload && repairFort.hp >= repairFort.maxHp ? "RELOAD" : "REPAIR";
      const promptKey = `${repairFort.id}:${verb}`;
      if (promptKey !== this.cachedFortRepairPromptId) {
        this.cachedFortRepairPromptId = promptKey;
        this.cachedFortRepairPromptLabel = `HOLD TO ${verb} ${repairFort.label.toUpperCase()}`;
      }
      return this.setPromptScratch("repair-fortification", this.cachedFortRepairPromptLabel);
    }

    const nearbyFort = this.findNearbyBuildableFortification(
      this.player.x,
      this.player.z,
      FORTIFICATION_BUILD_RADIUS,
    );
    if (nearbyFort) {
      const fortKey = `${nearbyFort.id}:${nearbyFort.kind}`;
      if (fortKey !== this.cachedFortPromptId || nearbyFort.cost !== this.cachedFortPromptCost) {
        this.cachedFortPromptId = fortKey;
        this.cachedFortPromptCost = nearbyFort.cost;
        this.cachedFortPromptLabel = `HOLD TO BUILD ${nearbyFort.label.toUpperCase()} (${String(nearbyFort.cost)} PARTS)`;
      }
      return this.setPromptScratch("build-fortification", this.cachedFortPromptLabel);
    }

    if (this.findNearbyAvailableCrate(this.player.x, this.player.z, CRATE_INTERACT_RADIUS)) {
      return this.setPromptScratch("supply-crate", "HOLD TO RESUPPLY");
    }

    return null;
  }

  // ============================================================================
  // AI Bot Squadmates, Downed / Revive / 4-Heart & Sludge Seed Mechanics
  // ============================================================================

  private spawnSquadmates(): void {
    const unpicked: CommandoClassId[] = [];
    for (const cid of CLASS_ORDER) {
      if (cid !== this.classId) {
        unpicked.push(cid);
      }
    }
    const offsets: readonly (readonly [number, number])[] = [
      [-2.8, -2.4],
      [2.8, -2.4],
      [-4.2, 0.8],
    ];
    const sinY = Math.sin(this.player.yaw);
    const cosY = Math.cos(this.player.yaw);
    this.squadmates = [];
    for (let i = 0; i < 3; i += 1) {
      const cid = unpicked[i] ?? "strike";
      const spec = CLASS_SPECS[cid];
      const off = offsets[i] ?? [0, -3];
      const wx = this.player.x + cosY * off[0] + sinY * off[1];
      const wz = this.player.z - sinY * off[0] + cosY * off[1];
      const resolved = this.resolveDynamicCollisions(wx, wz, PLAYER_RADIUS, true, true, true);
      this.squadmates.push({
        index: i as 0 | 1 | 2,
        classId: cid,
        mercName: spec.mercName,
        modelId: COMMANDO_MODEL_BY_CLASS[cid],
        x: resolved.x,
        y: sampleTerrainHeight(resolved.x, resolved.z),
        z: resolved.z,
        yaw: this.player.yaw,
        hp: BOT_MAX_HP,
        maxHp: BOT_MAX_HP,
        downed: false,
        bleedoutSec: 0,
        cocooned: false,
        cocoonRespawnSec: 0,
        reviveProgress: 0,
        revivingTarget: "none",
        spareParts: 1,
        medkits: 1,
        skillCooldownSec: 0,
        skillReady: true,
        fireCooldownSec: 0.45 + i * 0.16,
        fireFlashSec: 0,
        hitFlashSec: 0,
        walkPhase: i * 1.1,
        inVehicle: false,
        order: "follow",
        targetEnemyId: null,
        targetFortId: null,
      });
    }
  }

  private findNearbyDownedSquadmate(
    x: number,
    z: number,
    radius: number,
  ): SquadmateSimState | null {
    let best: SquadmateSimState | null = null;
    let bestDistSq = radius * radius;
    for (const mate of this.squadmates) {
      if (!mate.downed) continue;
      const dx = mate.x - x;
      const dz = mate.z - z;
      const dSq = dx * dx + dz * dz;
      if (dSq <= bestDistSq) {
        bestDistSq = dSq;
        best = mate;
      }
    }
    return best;
  }

  private isNearSludgeSeed(): boolean {
    if (this.sludgeSeed.collected) {
      return false;
    }
    const dx = this.player.x - this.sludgeSeed.x;
    const dz = this.player.z - this.sludgeSeed.z;
    return dx * dx + dz * dz <= SLUDGE_SEED_INTERACT_RADIUS * SLUDGE_SEED_INTERACT_RADIUS;
  }

  private enterPlayerDowned(): void {
    if (this.player.inVehicle) {
      this.setInVehicle(false);
      this.emit({ type: "vehicle-toggle", entered: false });
    }
    this.cancelReload();
    this.resetInteractHold(true);
    this.setCrouching(false);
    this.player.adsBlend = 0;
    this.player.sprinting = false;
    this.playerDotRemainder = 0;
    const hadHeart = this.player.hearts > 0;
    if (hadHeart) {
      this.player.hearts -= 1;
    }

    let anyAliveSquadmate = false;
    for (let i = 0; i < this.squadmates.length; i += 1) {
      const mate = this.squadmates[i];
      if (mate && !mate.downed) {
        anyAliveSquadmate = true;
        break;
      }
    }
    if (
      (!hadHeart && !this.player.hasSludgeSeed) ||
      (!anyAliveSquadmate && !this.player.hasSludgeSeed)
    ) {
      this.finishMission(false);
      return;
    }

    this.player.downed = true;
    this.player.cocooned = false;
    this.player.cocoonSec = 0;
    this.player.hp = 0;
    this.player.bleedoutSec = PLAYER_DOWNED_BLEEDOUT_SEC;
    this.player.reviveProgress = 0;
    this.emit({ type: "player-downed" });
    this.setRadio(
      CLASS_SPECS[this.classId].mercName.toUpperCase(),
      "I'm down! Need backup!",
      4.5,
      true,
    );
  }

  private revivePlayer(selfRevive: boolean, rescuerName?: string): void {
    this.player.downed = false;
    this.player.cocooned = false;
    this.player.cocoonSec = 0;
    this.player.bleedoutSec = 0;
    this.player.reviveProgress = 0;
    this.playerDotRemainder = 0;
    this.player.reviveGraceSec = REVIVE_GRACE_SEC;
    this.shoveEnemiesFromPlayer();
    this.player.hp = Math.round(this.player.maxHp * (selfRevive ? 0.75 : 0.55));
    this.player.sludgeContamination = 0;
    for (let i = 0; i < this.squadmates.length; i += 1) {
      const mate = this.squadmates[i];
      if (mate && mate.revivingTarget === "player") {
        mate.revivingTarget = "none";
      }
    }
    this.emit({ type: "player-revived", selfRevive });
    if (selfRevive) {
      this.setRadio("BIO-SEED", "Sludge Seed surge! Back on your feet!", 4.0);
    } else {
      this.setRadio((rescuerName ?? "SQUAD").toUpperCase(), "You're up! Stay in the fight!", 3.5);
    }
  }

  /** Pushes the crowd back a step so a revived player is not standing inside it. */
  private shoveEnemiesFromPlayer(): void {
    for (const enemy of this.enemies) {
      if (!enemy.alive || enemy.emergeSec > 0 || enemy.kind === "slob-boss") continue;
      const dx = enemy.x - this.player.x;
      const dz = enemy.z - this.player.z;
      const dist = Math.hypot(dx, dz);
      if (dist > REVIVE_KNOCKBACK_RADIUS) continue;
      const push = REVIVE_KNOCKBACK_SPEED * (enemy.kind === "goon" ? 0.35 : 1);
      enemy.vx += (dist > 0.01 ? dx / dist : 0) * push;
      enemy.vz += (dist > 0.01 ? dz / dist : 1) * push;
      enemy.staggerSec = Math.max(enemy.staggerSec, 0.5);
    }
  }

  private triggerSludgeSeedSelfRevive(): void {
    if (!this.player.hasSludgeSeed || !this.player.downed) {
      return;
    }
    this.player.hasSludgeSeed = false;
    this.sludgeSeed.consumedForRevive = true;
    this.revivePlayer(true);
    this.pushExplosionVfx(this.player.x, this.player.y + 1.0, this.player.z, 6.0, "#38BDF8");
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      const dx = enemy.x - this.player.x;
      const dz = enemy.z - this.player.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= 6.0) {
        const nx = dist > 0.01 ? dx / dist : 0;
        const nz = dist > 0.01 ? dz / dist : 1;
        this.damageEnemy(enemy, 45, false, false, false, nx, nz, 16, true);
      }
    }
  }

  private moveSquadmateToward(
    mate: SquadmateSimState,
    targetX: number,
    targetZ: number,
    speed: number,
    dt: number,
    nav: NavField,
    stallLimitSec: number,
  ): number {
    const i = mate.index;
    const dx = targetX - mate.x;
    const dz = targetZ - mate.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= 0.15) {
      return dist;
    }
    const detouring = sampleNavDetour(nav, mate.x, mate.z, this.navDirScratch);
    const nx = detouring ? this.navDirScratch.x : dx / dist;
    const nz = detouring ? this.navDirScratch.z : dz / dist;
    this.mateSteerSec[i] = Math.max(0, this.mateSteerSec[i] - dt);
    const bias = this.mateSteerSec[i] > 0 ? this.mateSteerBias[i] : 0;
    const dirX = steerAroundX(nx, nz, bias);
    const dirZ = steerAroundZ(nx, nz, bias);
    const stepDist = detouring ? speed * dt : Math.min(dist, speed * dt);
    const prevX = mate.x;
    const prevZ = mate.z;
    const resolved = this.resolveDynamicCollisions(
      prevX + dirX * stepDist,
      prevZ + dirZ * stepDist,
      PLAYER_RADIUS,
      true,
      true,
      true,
    );
    mate.x = resolved.x;
    mate.z = resolved.z;
    mate.y = sampleTerrainHeight(mate.x, mate.z);
    mate.yaw = Math.atan2(dirX, dirZ);
    const moved = Math.hypot(mate.x - prevX, mate.z - prevZ);
    mate.walkPhase += moved * 1.45;

    if (resolved.collided && moved < stepDist * 0.6) {
      this.mateSteerBias[i] = this.pickSteerBias(
        prevX,
        prevZ,
        nx,
        nz,
        PLAYER_RADIUS,
        this.mateSteerBias[i],
        i,
      );
      this.mateSteerSec[i] = 0.65;
      this.mateStalledSec[i] += dt;
      if (this.mateStalledSec[i] >= stallLimitSec) {
        this.teleportSquadmateNear(mate, targetX, targetZ, nav);
      }
    } else {
      this.mateStalledSec[i] = Math.max(0, this.mateStalledSec[i] - dt * 0.5);
    }
    return Math.hypot(targetX - mate.x, targetZ - mate.z);
  }

  /** Last resort for a squadmate that cannot walk there: a clear spot on the target's side of any wall. */
  private teleportSquadmateNear(
    mate: SquadmateSimState,
    targetX: number,
    targetZ: number,
    nav: NavField,
  ): void {
    const spot = this.findClearSpotNear(targetX, targetZ, nav);
    mate.x = spot.x;
    mate.z = spot.z;
    mate.y = sampleTerrainHeight(mate.x, mate.z);
    this.mateStalledSec[mate.index] = 0;
    this.mateSteerSec[mate.index] = 0;
  }

  private findClearSpotNear(
    targetX: number,
    targetZ: number,
    nav: NavField,
  ): CircleCollisionResult {
    for (let k = 0; k < 8; k += 1) {
      const ang = -2.35 + (k % 2 === 0 ? k : -(k + 1)) * (Math.PI / 8);
      const spot = this.resolveDynamicCollisions(
        targetX + Math.sin(ang) * 2.2,
        targetZ + Math.cos(ang) * 2.2,
        PLAYER_RADIUS,
        true,
        true,
        true,
      );
      if (
        sampleNavDistance(nav, spot.x, spot.z) <= MATE_SPOT_MAX_WALK_M &&
        Math.hypot(spot.x - targetX, spot.z - targetZ) <= 4
      ) {
        return spot;
      }
    }
    return this.resolveDynamicCollisions(targetX, targetZ, PLAYER_RADIUS, true, true, true);
  }

  private castSquadmateSkill(mate: SquadmateSimState, targetEnemy: EnemySimState | null): void {
    if (mate.skillCooldownSec > 0) {
      return;
    }

    const aliveEnemies = this.countAliveEnemies();
    if (mate.classId === "medic") {
      // Astrid heals injured player or squadmates (< 65% HP) during active combat
      if (aliveEnemies === 0) {
        return;
      }
      let injured = false;
      if (!this.player.downed && this.player.hp > 0 && this.player.hp < this.player.maxHp * 0.65) {
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + 15);
        injured = true;
      }
      for (const other of this.squadmates) {
        if (!other.downed && other.hp < other.maxHp * 0.65) {
          other.hp = Math.min(other.maxHp, other.hp + 15);
          injured = true;
        }
      }
      if (injured) {
        mate.skillCooldownSec = BOT_SKILL_COOLDOWN_SEC;
        mate.skillReady = false;
        this.pushExplosionVfx(mate.x, mate.y + 1.1, mate.z, 5.5, "#32D94E");
      }
      return;
    }

    if (!targetEnemy || !targetEnemy.alive) {
      return;
    }

    // Save 16s offensive skills for multi-enemy engagements or already-damaged threats
    if (aliveEnemies < 2 && targetEnemy.hp >= targetEnemy.maxHp * 0.85) {
      return;
    }

    const dx = targetEnemy.x - mate.x;
    const dz = targetEnemy.z - mate.z;
    const dist = Math.hypot(dx, dz);

    if (mate.classId === "strike" && dist <= 20) {
      // Walter incendiary fireball burst
      mate.skillCooldownSec = BOT_SKILL_COOLDOWN_SEC;
      mate.skillReady = false;
      this.pushExplosionVfx(targetEnemy.x, targetEnemy.y + 1.0, targetEnemy.z, 4.5, "#FF4A1C");
      for (const enemy of this.enemies) {
        if (!enemy.alive) continue;
        const edx = enemy.x - targetEnemy.x;
        const edz = enemy.z - targetEnemy.z;
        const ed = Math.hypot(edx, edz);
        if (ed <= 4.5 + enemy.radius) {
          enemy.burnSec = Math.max(enemy.burnSec, 3.5);
          const nx = ed > 0.01 ? edx / ed : 0;
          const nz = ed > 0.01 ? edz / ed : 1;
          this.damageEnemy(enemy, 55, false, false, false, nx, nz, 8, true);
        }
      }
      return;
    }

    if (mate.classId === "operator" && dist <= 22) {
      // Ruby rapid zap burst + Maverick field patch
      mate.skillCooldownSec = BOT_SKILL_COOLDOWN_SEC;
      mate.skillReady = false;
      const nx = dist > 0.01 ? dx / dist : 0;
      const nz = dist > 0.01 ? dz / dist : 1;
      this.pushTracerVfx(
        mate.x,
        mate.y + 1.4,
        mate.z,
        targetEnemy.x,
        targetEnemy.y + targetEnemy.height * 0.65,
        targetEnemy.z,
        "#F59E20",
        0.14,
      );
      this.damageEnemy(targetEnemy, 36, false, false, false, nx, nz, 4, true);
      if (this.vehicle.armor < this.vehicle.maxArmor && this.vehicle.disabledSec <= 0) {
        this.vehicle.armor = Math.min(this.vehicle.maxArmor, this.vehicle.armor + 10);
      }
      return;
    }

    if (mate.classId === "defender" && dist <= 7.0) {
      // Cato shock pulse stagger
      mate.skillCooldownSec = BOT_SKILL_COOLDOWN_SEC;
      mate.skillReady = false;
      this.emit({ type: "shock-zap", x: mate.x, z: mate.z });
      this.pushExplosionVfx(mate.x, mate.y + 1.0, mate.z, 6.5, "#3DE8FF");
      for (const enemy of this.enemies) {
        if (!enemy.alive) continue;
        const edx = enemy.x - mate.x;
        const edz = enemy.z - mate.z;
        const ed = Math.hypot(edx, edz);
        if (ed <= 6.5) {
          if (enemy.kind !== "slob-boss") {
            enemy.staggerSec = Math.max(enemy.staggerSec, 0.55);
            enemy.staggerPitch = -0.25;
          }
          const nx = ed > 0.01 ? edx / ed : 0;
          const nz = ed > 0.01 ? edz / ed : 1;
          this.damageEnemy(enemy, 30, false, false, false, nx, nz, 10, true);
        }
      }
    }
  }

  /** Nearest enemy in plain view. Checks at most three candidates, nearest first. */
  private findNearestVisibleEnemy(
    mate: SquadmateSimState,
    eyeY: number,
    rangeSq: number,
  ): EnemySimState | null {
    let skippedDistSq = -1;
    let skippedId = -1;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      let best: EnemySimState | null = null;
      let bestDistSq = rangeSq;
      for (const enemy of this.enemies) {
        if (!enemy.alive) continue;
        const dx = enemy.x - mate.x;
        const dz = enemy.z - mate.z;
        const dSq = dx * dx + dz * dz;
        if (dSq >= bestDistSq || dSq < skippedDistSq) continue;
        if (dSq === skippedDistSq && enemy.id <= skippedId) continue;
        bestDistSq = dSq;
        best = enemy;
      }
      if (!best) {
        return null;
      }
      if (
        !this.isOccludedByWorld(mate.x, eyeY, mate.z, best.x, best.y + best.height * 0.6, best.z)
      ) {
        return best;
      }
      skippedDistSq = bestDistSq;
      skippedId = best.id;
    }
    return null;
  }

  private stepSquadmates(dt: number): void {
    // 1. Tick active Tactical Ping (12s TTL; track moving pinged enemy)
    if (this.activePing) {
      this.activePing.ttlSec -= dt;
      if (this.activePing.kind === "enemy" && this.activePing.targetEnemyId !== null) {
        let tracked: EnemySimState | null = null;
        for (const e of this.enemies) {
          if (e.id === this.activePing.targetEnemyId && e.alive) {
            tracked = e;
            break;
          }
        }
        if (tracked) {
          this.activePing.x = tracked.x;
          this.activePing.y = tracked.y + tracked.height + 0.4;
          this.activePing.z = tracked.z;
        } else {
          this.activePing = null;
        }
      }
      if (this.activePing && this.activePing.ttlSec <= 0) {
        this.activePing = null;
      }
    }

    if (this.squadmates.length === 0) {
      return;
    }

    // 2. Pick closest alive bot to rescue downed player (if downed)
    let playerRescuerIdx = -1;
    if (this.player.downed) {
      let bestDistSq = Infinity;
      for (const mate of this.squadmates) {
        if (mate.downed) continue;
        const dx = mate.x - this.player.x;
        const dz = mate.z - this.player.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          playerRescuerIdx = mate.index;
        }
      }
    }

    // 3. Pick closest alive bot to build/repair a pinged fortification
    let fortBuilderIdx = -1;
    let pingedFort: FortificationSlotState | null = null;
    if (
      !this.player.inVehicle &&
      this.activePing?.kind === "fortification" &&
      this.activePing.targetFortId !== null
    ) {
      for (const f of this.fortifications) {
        const needsReload = f.built && f.maxAmmo > 0 && f.ammo < f.maxAmmo;
        if (f.id === this.activePing.targetFortId && (!f.built || f.hp < f.maxHp || needsReload)) {
          pingedFort = f;
          break;
        }
      }
      if (pingedFort) {
        let bestFullDistSq = Infinity;
        let bestFullIdx = -1;
        for (const mate of this.squadmates) {
          if (mate.downed || mate.index === playerRescuerIdx) continue;
          const dx = mate.x - pingedFort.x;
          const dz = mate.z - pingedFort.z;
          const dSq = dx * dx + dz * dz;
          if (pingedFort.built || mate.spareParts >= pingedFort.cost) {
            if (dSq < bestFullDistSq) {
              bestFullDistSq = dSq;
              bestFullIdx = mate.index;
            }
          }
        }
        fortBuilderIdx = bestFullIdx;
      }
    }

    // Resolve pinged focus enemy once per tick
    let pingedEnemy: EnemySimState | null = null;
    if (this.activePing?.kind === "enemy" && this.activePing.targetEnemyId !== null) {
      for (const e of this.enemies) {
        if (e.id === this.activePing.targetEnemyId && e.alive) {
          pingedEnemy = e;
          break;
        }
      }
    }

    const vehCos = Math.cos(this.vehicle.yaw);
    const vehSin = Math.sin(this.vehicle.yaw);
    const playerCos = Math.cos(this.player.yaw);
    const playerSin = Math.sin(this.player.yaw);
    const fireRangeSq = BOT_FIRE_RANGE * BOT_FIRE_RANGE;
    const vehFireRangeSq = 22 * 22;

    for (const mate of this.squadmates) {
      this.hitSource = mate.index;
      mate.fireCooldownSec = Math.max(0, mate.fireCooldownSec - dt);
      mate.fireFlashSec = Math.max(0, mate.fireFlashSec - dt);
      mate.hitFlashSec = Math.max(0, mate.hitFlashSec - dt);
      mate.skillCooldownSec = Math.max(0, mate.skillCooldownSec - dt);
      mate.skillReady = mate.skillCooldownSec <= 0;

      // Priority 1: Downed bot bleeds down to 0 -> enters Sludge Cocoon rescue/respawn cycle
      if (mate.downed) {
        mate.inVehicle = false;
        mate.revivingTarget = "none";
        mate.targetEnemyId = null;
        mate.targetFortId = null;
        mate.order = "follow";
        if (mate.cocooned) {
          const anySquadStanding =
            !this.player.downed || this.squadmates.some((other) => !other.downed);
          if (anySquadStanding) {
            const rem = Math.max(0, (mate.cocoonRespawnSec ?? 0) - dt);
            mate.cocoonRespawnSec = rem;
            if (rem <= 0) {
              mate.downed = false;
              mate.cocooned = false;
              mate.cocoonRespawnSec = 0;
              mate.bleedoutSec = 0;
              mate.reviveProgress = 0;
              mate.hp = Math.round(mate.maxHp * 0.65);
              this.teleportSquadmateNear(mate, this.player.x, this.player.z, this.playerNav);
              this.emit({ type: "player-revived", selfRevive: false });
              this.setRadio(
                mate.mercName.toUpperCase(),
                "Broke out of the Sludge Cocoon! Back on line!",
                3.2,
              );
            }
          }
        } else {
          mate.bleedoutSec = Math.max(0, mate.bleedoutSec - dt);
          if (mate.bleedoutSec <= 0) {
            mate.cocooned = true;
            mate.cocoonRespawnSec = BOT_COCOON_RESPAWN_SEC;
            mate.reviveProgress = 0;
            this.setRadio(
              "LEON DORSEY",
              `${mate.mercName} encased in a Sludge Cocoon! Cut them free or hold out ${String(BOT_COCOON_RESPAWN_SEC)}s!`,
              3.8,
            );
          }
        }
        continue;
      }

      // Priority 1.5: Standing bots actively consume their carried Medkit for self-triage or critical squadmates
      if (mate.medkits > 0) {
        if (mate.hp > 0 && mate.hp <= mate.maxHp * 0.35) {
          mate.medkits -= 1;
          mate.hp = Math.min(mate.maxHp, mate.hp + MEDKIT_HEAL_AMOUNT);
          this.pushExplosionVfx(mate.x, mate.y + 1.0, mate.z, 2.2, "#38BDF8");
          this.emit({ type: "medkit-used" });
          this.setRadio(mate.mercName.toUpperCase(), "Popping a Medkit — back in shape!", 2.6);
        } else if (mate.hp > mate.maxHp * 0.5) {
          for (const other of this.squadmates) {
            if (other.index === mate.index || other.downed || other.medkits > 0) continue;
            if (
              other.hp > 0 &&
              other.hp <= other.maxHp * 0.3 &&
              Math.hypot(other.x - mate.x, other.z - mate.z) <= 5.0
            ) {
              mate.medkits -= 1;
              other.hp = Math.min(other.maxHp, other.hp + MEDKIT_HEAL_AMOUNT);
              this.pushExplosionVfx(other.x, other.y + 1.0, other.z, 2.2, "#38BDF8");
              this.emit({ type: "medkit-used" });
              this.setRadio(mate.mercName.toUpperCase(), `Patched up ${other.mercName}!`, 2.6);
              break;
            }
          }
        }
      }

      // Priority 2: Board Maverick automatically when player drives
      if (this.player.inVehicle && !this.player.downed) {
        mate.inVehicle = true;
        mate.order = "vehicle";
        mate.revivingTarget = "none";
        mate.targetFortId = null;
        const seat = BOT_VEHICLE_SEAT_OFFSETS[mate.index] ?? BOT_VEHICLE_SEAT_FALLBACK;
        mate.x = this.vehicle.x + seat[0] * vehCos + seat[1] * vehSin;
        mate.z = this.vehicle.z - seat[0] * vehSin + seat[1] * vehCos;
        mate.y = this.vehicle.y + 0.65;
        mate.yaw = this.vehicle.yaw;

        // Covering tracers from vehicle windows/bed: prioritize Clingers first, then nearest enemy within 22m
        if (mate.fireCooldownSec <= 0) {
          let target: EnemySimState | null = null;
          for (const enemy of this.enemies) {
            if (!enemy.alive || enemy.clingingSlot < 0) continue;
            target = enemy;
            break;
          }
          target ??= this.findNearestVisibleEnemy(mate, mate.y + 0.9, vehFireRangeSq);
          if (target) {
            mate.fireCooldownSec = BOT_FIRE_INTERVAL_SEC * 1.15;
            mate.fireFlashSec = 0.1;
            this.emit({ type: "squad-fire", x: mate.x, z: mate.z, classId: mate.classId });
            mate.targetEnemyId = target.id;
            const dx = target.x - mate.x;
            const dz = target.z - mate.z;
            const dist = Math.max(0.5, Math.hypot(dx, dz));
            mate.yaw = Math.atan2(dx, dz);
            this.pushTracerVfx(
              mate.x,
              mate.y + 0.95,
              mate.z,
              target.x,
              target.y + target.height * 0.62,
              target.z,
              "#FFE8A3",
              0.08,
            );
            this.damageEnemy(
              target,
              BOT_DAMAGE * 0.85,
              false,
              false,
              false,
              dx / dist,
              dz / dist,
              1.6,
              true,
            );
          } else {
            mate.targetEnemyId = null;
          }
        }
        continue;
      }

      mate.inVehicle = false;

      // Priority 3: Rush to revive downed player
      if (this.player.downed && mate.index === playerRescuerIdx) {
        mate.order = "revive-player";
        mate.targetFortId = null;
        const distToPlayer = Math.hypot(this.player.x - mate.x, this.player.z - mate.z);
        if (distToPlayer > BOT_TELEPORT_DIST) {
          this.teleportSquadmateNear(mate, this.player.x, this.player.z, this.playerNav);
        }
        const remDist =
          distToPlayer > 2.2
            ? this.moveSquadmateToward(
                mate,
                this.player.x,
                this.player.z,
                BOT_FOLLOW_SPEED * 1.2,
                dt,
                this.playerNav,
                MATE_STALL_LIMIT_REVIVE_SEC,
              )
            : distToPlayer;
        if (remDist <= 2.4) {
          mate.revivingTarget = "player";
          mate.yaw = Math.atan2(this.player.x - mate.x, this.player.z - mate.z);
          this.player.reviveProgress = clamp(
            this.player.reviveProgress + dt / BOT_REVIVE_TIME_SEC,
            0,
            1,
          );
          if (this.player.reviveProgress >= 1) {
            this.revivePlayer(false, mate.mercName);
            this.botRevives[mate.index] += 1;
            mate.revivingTarget = "none";
          }
        } else {
          mate.revivingTarget = "none";
        }
        continue;
      }

      // Priority 4: Rush to revive a downed fellow bot
      let downedPeer: SquadmateSimState | null = null;
      let bestPeerDistSq = Infinity;
      for (const other of this.squadmates) {
        if (!other.downed || other.index === mate.index) continue;
        // Skip if player is already holding revive on this peer
        if (
          this.interactHoldKind === "revive-squadmate" &&
          this.interactHoldTargetId === `revive-mate-${String(other.index)}`
        ) {
          continue;
        }
        const pdx = other.x - mate.x;
        const pdz = other.z - mate.z;
        const dSq = pdx * pdx + pdz * pdz;
        if (dSq < bestPeerDistSq) {
          bestPeerDistSq = dSq;
          downedPeer = other;
        }
      }
      if (downedPeer && mate.index !== fortBuilderIdx) {
        mate.order = "revive-mate";
        mate.targetFortId = null;
        const distPeer = Math.sqrt(bestPeerDistSq);
        const peerNav = this.mateNav[mate.index];
        updateNavField(peerNav, this.world, this.blastGateOpen, downedPeer.x, downedPeer.z);
        const remDist =
          distPeer > 2.2
            ? this.moveSquadmateToward(
                mate,
                downedPeer.x,
                downedPeer.z,
                BOT_FOLLOW_SPEED * 1.12,
                dt,
                peerNav,
                MATE_STALL_LIMIT_REVIVE_SEC,
              )
            : distPeer;
        if (remDist <= 2.4) {
          mate.revivingTarget = downedPeer.index;
          mate.yaw = Math.atan2(downedPeer.x - mate.x, downedPeer.z - mate.z);
          downedPeer.reviveProgress = clamp(
            downedPeer.reviveProgress + dt / BOT_REVIVE_TIME_SEC,
            0,
            1,
          );
          if (downedPeer.reviveProgress >= 1) {
            downedPeer.downed = false;
            downedPeer.cocooned = false;
            downedPeer.cocoonRespawnSec = 0;
            downedPeer.bleedoutSec = 0;
            downedPeer.reviveProgress = 0;
            downedPeer.hp = Math.round(downedPeer.maxHp * 0.75);
            this.botRevives[mate.index] += 1;
            mate.revivingTarget = "none";
            this.emit({ type: "player-revived", selfRevive: false });
            this.setRadio(
              mate.mercName.toUpperCase(),
              `Got ${downedPeer.mercName} back in the fight!`,
              3.0,
            );
          }
        } else {
          mate.revivingTarget = "none";
        }
        continue;
      }

      // Priority 5: Build or repair a pinged Helipad fortification pad using bot's own Spare Parts
      if (mate.index === fortBuilderIdx && pingedFort) {
        mate.order = "build-fort";
        mate.targetFortId = pingedFort.id;
        mate.revivingTarget = "none";
        const fortNav = this.mateNav[mate.index];
        updateNavField(fortNav, this.world, this.blastGateOpen, pingedFort.x, pingedFort.z);
        const remDist = this.moveSquadmateToward(
          mate,
          pingedFort.x,
          pingedFort.z,
          BOT_FOLLOW_SPEED * 1.1,
          dt,
          fortNav,
          MATE_STALL_LIMIT_SEC,
        );
        if (remDist <= 3.2) {
          if (!pingedFort.built) {
            if (mate.spareParts < pingedFort.cost) {
              this.activePing = null;
              mate.targetFortId = null;
              continue;
            }
            mate.spareParts -= pingedFort.cost;
            pingedFort.built = true;
            pingedFort.hp = pingedFort.maxHp;
            pingedFort.ammo = pingedFort.maxAmmo;
            pingedFort.heat = 0;
            pingedFort.overheatedSec = 0;
            pingedFort.activeSec = 0;
            pingedFort.fireCooldownSec = 0;
            pingedFort.flashSec = 0.4;
            this.emit({ type: "fortification-built", kind: pingedFort.kind });
            this.setRadio(
              mate.mercName.toUpperCase(),
              `${pingedFort.label} deployed on your mark!`,
              3.5,
            );
          } else {
            pingedFort.hp = pingedFort.maxHp;
            pingedFort.ammo = pingedFort.maxAmmo;
            pingedFort.heat = 0;
            pingedFort.overheatedSec = 0;
            pingedFort.flashSec = 0.35;
            this.emit({ type: "fortification-built", kind: pingedFort.kind });
            this.setRadio(
              mate.mercName.toUpperCase(),
              `${pingedFort.label} repaired & reloaded!`,
              3.2,
            );
          }
          this.activePing = null;
          mate.targetFortId = null;
        }
        continue;
      }

      // Priority 6 & 7: Follow/flank formation + focus-fire pinged enemy or engage nearby enemies
      mate.revivingTarget = "none";
      mate.targetFortId = null;

      const fOff = BOT_FOLLOW_OFFSETS[mate.index] ?? BOT_FOLLOW_FALLBACK;
      let anchorX = this.player.x + playerCos * fOff[0] + playerSin * fOff[1];
      let anchorZ = this.player.z - playerSin * fOff[0] + playerCos * fOff[1];
      // A formation slot inside or beyond a wall is no use: close up on the player instead
      if (sampleNavDistance(this.playerNav, anchorX, anchorZ) > MATE_ANCHOR_MAX_WALK_M) {
        anchorX = this.player.x;
        anchorZ = this.player.z;
      }
      const distToPlayer = Math.hypot(this.player.x - mate.x, this.player.z - mate.z);
      if (distToPlayer > BOT_TELEPORT_DIST) {
        this.teleportSquadmateNear(mate, anchorX, anchorZ, this.playerNav);
      } else {
        const distToAnchor = Math.hypot(anchorX - mate.x, anchorZ - mate.z);
        const arriveDist = anchorX === this.player.x && anchorZ === this.player.z ? 2.6 : 1.6;
        if (distToAnchor > arriveDist) {
          const speed = distToPlayer > 12 ? BOT_FOLLOW_SPEED * 1.2 : BOT_FOLLOW_SPEED;
          this.moveSquadmateToward(
            mate,
            anchorX,
            anchorZ,
            speed,
            dt,
            this.playerNav,
            MATE_STALL_LIMIT_SEC,
          );
        }
      }

      // Choose combat target (Snare holding player > focus-ping > nearest enemy)
      let combatTarget: EnemySimState | null = null;
      let isFocusPing = false;
      if (this.player.snaredByEnemyId !== null) {
        for (const e of this.enemies) {
          if (e.alive && e.id === this.player.snaredByEnemyId) {
            combatTarget = e;
            isFocusPing = true;
            break;
          }
        }
      }
      if (!combatTarget && pingedEnemy) {
        const pdx = pingedEnemy.x - mate.x;
        const pdz = pingedEnemy.z - mate.z;
        const pDistSq = pdx * pdx + pdz * pdz;
        const focusRangeSq = BOT_FIRE_RANGE * 1.35 * (BOT_FIRE_RANGE * 1.35);
        if (
          pDistSq <= focusRangeSq &&
          !this.isOccludedByWorld(
            mate.x,
            mate.y + 1.45,
            mate.z,
            pingedEnemy.x,
            pingedEnemy.y + pingedEnemy.height * 0.6,
            pingedEnemy.z,
          )
        ) {
          combatTarget = pingedEnemy;
          isFocusPing = true;
        }
      }

      combatTarget ??= this.findNearestVisibleEnemy(mate, mate.y + 1.45, fireRangeSq);

      if (combatTarget) {
        mate.order = isFocusPing ? "focus-ping" : "engage";
        mate.targetEnemyId = combatTarget.id;
        const edx = combatTarget.x - mate.x;
        const edz = combatTarget.z - mate.z;
        const dist = Math.max(0.01, Math.hypot(edx, edz));
        mate.yaw = Math.atan2(edx, edz);

        if (mate.fireCooldownSec <= 0) {
          mate.fireCooldownSec = BOT_FIRE_INTERVAL_SEC;
          mate.fireFlashSec = 0.11;
          this.emit({ type: "squad-fire", x: mate.x, z: mate.z, classId: mate.classId });
          this.pushTracerVfx(
            mate.x,
            mate.y + 1.38,
            mate.z,
            combatTarget.x,
            combatTarget.y + combatTarget.height * 0.62,
            combatTarget.z,
            "#FFE8A3",
            0.08,
          );
          const floodMult = this.getFloodlightDamageMult(combatTarget.x, combatTarget.z, false);
          this.damageEnemy(
            combatTarget,
            BOT_DAMAGE * floodMult,
            false,
            false,
            false,
            edx / dist,
            edz / dist,
            2.0,
            true,
          );
        }
        if (combatTarget.alive) {
          this.castSquadmateSkill(mate, combatTarget);
        }
      } else {
        mate.order = "follow";
        mate.targetEnemyId = null;
        if (mate.classId === "medic") {
          this.castSquadmateSkill(mate, null);
        }
      }
    }
  }
}
