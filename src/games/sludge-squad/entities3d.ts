import "@babylonjs/core/Meshes/instancedMesh";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import type { Material } from "@babylonjs/core/Materials/material";
import { FresnelParameters } from "@babylonjs/core/Materials/fresnelParameters";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Observer } from "@babylonjs/core/Misc/observable";
import type { Scene } from "@babylonjs/core/scene";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import {
  FLOODLIGHT_RADIUS,
  FORTIFICATION_COSTS,
  FORTIFICATION_CYCLE_ORDER,
  GOON_SLAM_RADIUS,
  GOON_SLAM_RECOVER_SEC,
  GOON_SLAM_WINDUP_SEC,
  MAX_ACID_PUDDLES,
  MAX_ACTIVE_GOONS,
  MAX_ACTIVE_ZOMBIES,
  MAX_ZOMBIE_CORPSES,
  THUNDER_FLAME_RANGE_M,
} from "./constants.ts";
import { includeMeshInGlow, type ShadowCasterRegistrar } from "./environmentIbl.ts";
import {
  buildLumpVertexData,
  DecalBatch,
  nearCameraFade,
  pinSortCenterToEye,
  SpriteBatch,
  type LumpOptions,
  type SpriteLighting,
} from "./entitiesVfx.ts";
import {
  createMortarBase,
  createMortarTube,
  createSawBlade,
  createSawTrapHousing,
  MORTAR_TUBE_REST_Y,
  MORTAR_TUBE_TILT_RAD,
  MORTAR_TUBE_Z,
} from "./entitiesForts.ts";
import {
  clipDurationSec,
  JointRestPose,
  ShotOriginCache,
  smoothGroundSpeed,
  walkPlaybackRatio,
} from "./entitiesRigs.ts";
import { IndexLodSwitch } from "./meshSimplify.ts";
import {
  createGoreTexturePack,
  GORE_FRAME_PUFF,
  GORE_FRAME_SPLASH,
  GORE_FRAME_STREAK,
  GORE_PUFF_FRAMES,
  GORE_SPLASH_FRAMES,
  GORE_STREAK_FRAMES,
  type GoreTexturePack,
} from "./goreTextures.ts";
import { MODEL_WALK_STRIDE_MPS, type ToxicModelCatalog } from "./modelCatalog.ts";
import { createMuzzleFlashRig, type MuzzleFlashRig } from "./muzzleFlash.ts";
import type { SludgeSquadSimulation } from "./simulation.ts";
import type {
  BaitLureState,
  BloodBurstVfxState,
  BulletImpactVfx,
  BloodKind,
  EnemyKind,
  EnemySimState,
  FortificationKind,
  FortificationSlotDef,
  FuelCanSimState,
  SquadmateSimState,
  ToxicModelId,
  VehicleCameraMode,
  VehicleKind,
  TracerVfxState,
  VehicleSimState,
} from "./types.ts";
import { VehicleLiveryPainter } from "./vehicleLivery.ts";
import {
  computeVehicleCabCameraPose,
  createToxicWorldLayout,
  MARSH_WATER_LEVEL_Y,
  sampleTerrainHeight,
  sampleTerrainNormal,
  VEHICLE_CAB_EYE_OFFSETS,
  VEHICLE_MUD_SINK_M,
} from "./worldData.ts";
import {
  canCreateProceduralTexture,
  generateFireFlipbook4x4Texture,
  generateSmokeFlipbook4x4Texture,
} from "./worldTextures.ts";

export { VEHICLE_CAB_EYE_OFFSETS } from "./worldData.ts";

const MAX_POOLED_ZOMBIES = MAX_ACTIVE_ZOMBIES + MAX_ZOMBIE_CORPSES;
const MAX_CONTACT_SHADOWS = MAX_POOLED_ZOMBIES + 8;
const MAX_TRACER_SPARKS = 48;
const MAX_GOON_HAZE_INSTANCES = MAX_ACTIVE_GOONS * 2;
const SQUADMATE_COUNT = 3;
const SLUDGE_SEED_MOTE_COUNT = 3;
const FORT_DAMAGE_SPARK_COUNT = 2;
/** Standing on a slot puts the camera inside its hologram and badge: hide them this close. */
const FORT_HOLO_INSIDE_DIST_SQ = 1.7 * 1.7;
/** Nearer than this the cost badge shrinks, so it keeps its size on screen instead of filling it. */
const FORT_BADGE_FULL_SIZE_DIST_M = 4.5;
const FORT_HOLO_CULL_DIST_SQ = 30 * 30;
const FORT_BUILT_CULL_DIST_SQ = 76 * 76;
const ZOMBIE_FAR_CULL_DIST_SQ = 66 * 66;
const ZOMBIE_FAR_CULL_CATACLYSM_DIST_SQ = 52 * 52;
const ZOMBIE_LOD_DIST_SQ = 36 * 36;
const ZOMBIE_LOD_CATACLYSM_DIST_SQ = 28 * 28;
const ZOMBIE_SNIPER_LOD_MULT_SQ = 2.6 * 2.6;
const ZOMBIE_EYE_CULL_DIST_SQ = 24 * 24;
/** From here out a zombie is drawn with a third of its triangles; the gap stops it flickering. */
const ZOMBIE_FAR_MESH_OUT_SQ = 14 * 14;
const ZOMBIE_FAR_MESH_IN_SQ = 12.5 * 12.5;
const ZOMBIE_FAR_MESH_RATIO = 0.34;
const CORPSE_FULL_CAP = 16;
const CORPSE_FULL_DIST_SQ = 38 * 38;
const CORPSE_FULL_CATACLYSM_DIST_SQ = 32 * 32;
const CORPSE_BEHIND_CAM_DOT = -0.25;
const SLUDGE_SEED_CULL_DIST_SQ = 38 * 38;
const COMMANDO_MODEL_IDS: readonly CommandoModelId[] = [
  "commando-walter",
  "commando-ruby",
  "commando-cato",
  "commando-astrid",
];
const THROWN_MODEL_POOLS = [
  { kind: "molotov", modelId: "throwable-molotov", count: 3 },
  { kind: "bait-grenade", modelId: "throwable-bait", count: 2 },
] as const;
const SQUAD_WEAPON_BY_COMMANDO: Readonly<
  Record<CommandoModelId, "squad-rifle" | "squad-shotgun" | "squad-smg">
> = {
  "commando-walter": "squad-rifle",
  "commando-ruby": "squad-rifle",
  "commando-cato": "squad-shotgun",
  "commando-astrid": "squad-smg",
};
/** The Thunder's gunner stands this far behind the turret pivot, on the bed floor. */
const THUNDER_GUNNER_INDEX = 1;
const THUNDER_TURRET_PIVOT_Z = -1.42;
const THUNDER_GUNNER_STANDOFF_M = 0.62;
const SQUADMATE_SEATS_BY_VEHICLE: Readonly<
  Record<
    VehicleKind,
    readonly {
      readonly x: number;
      readonly y: number;
      readonly z: number;
    }[]
  >
> = {
  maverick: [
    { x: 0.62, y: 0.74, z: 0.28 },
    { x: -0.64, y: 0.94, z: -1.36 },
    { x: 0.64, y: 0.94, z: -1.36 },
  ],
  thunder: [
    { x: 0.56, y: 0.88, z: 0.42 },
    { x: 0.0, y: 1.38, z: -1.42 },
    { x: -0.58, y: 0.96, z: -1.18 },
  ],
  ambulance: [
    { x: 0.62, y: 0.96, z: 0.88 },
    { x: -0.56, y: 1.04, z: -1.52 },
    { x: 0.56, y: 1.04, z: -1.52 },
  ],
};

const VEHICLE_CLINGER_SOCKETS: readonly {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly localYaw: number;
}[] = [
  { x: -1.12, y: 0.52, z: 1.35, localYaw: Math.PI * 0.5 },
  { x: 1.12, y: 0.52, z: 1.35, localYaw: -Math.PI * 0.5 },
  { x: -1.14, y: 0.64, z: -0.15, localYaw: Math.PI * 0.5 },
  { x: 1.14, y: 0.64, z: -0.15, localYaw: -Math.PI * 0.5 },
];

const MAX_FLYING_LIMB_GIBS = 48;
const MAX_THUNDER_FLAME_PUFFS = 160;
const AMBULANCE_TRACER_HEX = "#7CF6FF";
/** Steering-wheel turn per radian of front-wheel steer. */
const CAB_WHEEL_TURNS_PER_STEER = 3.4;
const BOSS_DEATH_BURSTS = 5;
/** Share of the boss death clip at which the body hits the ground. */
const BOSS_DEATH_IMPACT_FRACTION = 0.62;
const THUNDER_FIRE_HOLD_SEC = 0.1;
/** Drag per second and upward pull of the truck's flame jet, its smoke and its embers. */
const THUNDER_PUFF_MOTION: Readonly<
  Record<ThunderFlamePuffKind, { readonly drag: number; readonly rise: number }>
> = {
  fire: { drag: 1.5, rise: 1.5 },
  smoke: { drag: 1.6, rise: 4.2 },
  ember: { drag: 1.4, rise: 4.2 },
};
const THUNDER_FIRE_LIFE_SEC = 0.6;
/** Launch speed that carries a tongue of flame exactly as far as the flame does damage. */
const THUNDER_FIRE_SPEED =
  (THUNDER_FLAME_RANGE_M * THUNDER_PUFF_MOTION.fire.drag) /
  (1 - Math.exp(-THUNDER_PUFF_MOTION.fire.drag * THUNDER_FIRE_LIFE_SEC));
const THUNDER_FLAME_TRACER_HEX = "#FF6A1A";
const THUNDER_TONGUE_INTERVAL_SEC = 1 / 130;
const MAX_SKUNK_AURAS = 4;
const MAX_SNARE_TETHERS = 2;
const MAX_STALKER_LASERS = 4;
const MAX_FUEL_CANS = 4;
const GALLAGHER_WAVE_DURATION_SEC = 1.4;
const EMP_CYAN_COLOR = Color3.FromHexString("#38E8FF");
const THUNDER_FLAME_RING_COLOR = Color3.FromHexString("#FF6A14");
const MOLOTOV_BEACON_COLOR = Color3.FromHexString("#FF7816");
const BAIT_BEACON_CYAN_COLOR = Color3.FromHexString("#19D8FF");
const BAIT_BEACON_AMBER_COLOR = Color3.FromHexString("#FFB833");
const ORDNANCE_BEACON_COLOR = Color3.FromHexString("#FFD040");
const MEDIC_GOLD_RIM_COLOR = Color3.FromHexString("#FFD03B");
const MEDIC_OVERCHARGE_CYAN_COLOR = Color3.FromHexString("#38F5FF");
const ROAMER_CLOTH_CLONE_VARIANTS: readonly {
  readonly key: "crimson" | "denim";
  readonly solidHex: string;
  readonly emissiveHex: string;
}[] = [
  { key: "crimson", solidHex: "#5E2826", emissiveHex: "#160909" },
  { key: "denim", solidHex: "#3A434D", emissiveHex: "#0B0E11" },
];
const CORPSE_SINK_SEC = 1.8;
const MAX_POOLED_TRACERS = 24;
const MAX_POOLED_EXPLOSIONS = 12;
const EXPLOSION_FIRE_PUFF_COUNT = 9;
const EXPLOSION_SMOKE_PUFF_COUNT = 7;
const MAX_EXPLOSION_FIRE_INSTANCES = MAX_POOLED_EXPLOSIONS * EXPLOSION_FIRE_PUFF_COUNT;
const MAX_EXPLOSION_SMOKE_INSTANCES = MAX_POOLED_EXPLOSIONS * EXPLOSION_SMOKE_PUFF_COUNT;
const EXPLOSION_SPARK_COUNT = 12;
const MAX_POOLED_BLAST_SCORCHES = 12;
const BLAST_SCORCH_LIFETIME_SEC = 14;
const BLAST_SCORCH_FADE_SEC = 2.5;
const EXPLOSION_CAMERA_CLAMP_DIST = 2.5;
const HEADLIGHT_BASE_ALPHA = 0.1;
const EXPLOSION_CORE_COLOR = Color3.FromHexString("#FFF8D6");
const EXPLOSION_HOT_GOLD_COLOR = Color3.FromHexString("#FFE47A");
const EXPLOSION_ROAR_ORANGE_COLOR = Color3.FromHexString("#FF7A14");
const EXPLOSION_EMBER_COLOR = Color3.FromHexString("#A82208");
const EXPLOSION_SMOKE_WARM_COLOR = Color3.FromHexString("#B84A14");
const EXPLOSION_SMOKE_CHARCOAL_COLOR = Color3.FromHexString("#424A58");
const EXPLOSION_RING_COLOR = Color3.FromHexString("#FFAC48");
const GRENADE_BEACON_DIM_COLOR = Color3.FromHexString("#FF2B1F");
const GRENADE_BEACON_HOT_COLOR = Color3.FromHexString("#FFE08A");
const GRENADE_MODEL_SCALE = 2.05;
const HAND_RELEASE_BLEND_SEC = 0.2;
const MAX_GRENADE_SLOTS = 10;
const GRENADE_TRAIL_WISPS = 12;
const GRENADE_TRAIL_LIFE_SEC = 0.36;
const GRENADE_TRAIL_EMIT_INTERVAL_SEC = 0.022;
const GOLDEN_ANGLE_RAD = 2.399963229728653;
const MAX_ACID_SPIT_SLOTS = 12;
const ACID_SPRAY_COUNT = 3;
const ACID_TRAIL_FLECKS = 6;
const ACID_TRAIL_LIFE_SEC = 0.36;
const MAX_SLUDGE_ARTILLERY_SLOTS = 6;
const ARTILLERY_TRAIL_FLECKS = 18;
const ARTILLERY_TRAIL_LIFE_SEC = 0.78;
const ARTILLERY_TRAIL_EMIT_SEC = 0.045;
const MAX_FIREBALL_SLOTS = 10;
const FIREBALL_TRAIL_WISPS = 4;
const FIREBALL_TRAIL_LIFE_SEC = 0.26;
const MAX_POOLED_BLOOD_BURSTS = 24;
const DROPLETS_PER_BLOOD_BURST = 7;
const MAX_BLOOD_FLECK_GIBS = 32;
const GIBS_PER_HEAVY_BURST = 4;
const MAX_GOO_SPRITES = 512;
const MAX_SPARK_SPRITES = 320;
const MAX_SLAM_CRACKS = 8;
const SLAM_CRACK_LIFE_SEC = 9;
const SLAM_DUST_PUFFS = 22;
const SLAM_DEBRIS_STREAKS = 12;
const MAX_POOLED_BLOOD_DECALS = 48;
const BLOOD_DECAL_FADE_SEC = 2.5;
const MAX_MUD_SPRAY = 28;
const TYRE_DUST_PUFFS = 8;
const WHEEL_SPRAY_MIN_MUD = 0.06;
const MAX_POOLED_BOSS_DUST = 8;
const MAX_POOLED_ACID_PUDDLES = MAX_ACID_PUDDLES;
const MAX_RANGE_TARGETS = 6;
const BOSS_SLAM_WINDUP_SEC = 0.95;
const BOSS_SLAM_RECOVER_SEC = 0.8;
const BOSS_SLAM_RADIUS = 7.5;
const BOSS_ARTILLERY_WINDUP_SEC = 0.95;
const BOSS_ARTILLERY_RECOVER_SEC = 0.75;
const MAX_GOON_SLAM_RINGS = MAX_ACTIVE_GOONS;
const MAX_POOLED_SLUDGE_ERUPTIONS = 20;
const SLUDGE_TAR_SPLASHES_PER_ERUPTION = 4;
const MAX_POOLED_GROUND_FIRE_PATCHES = 10;
const FLAMES_PER_FIRE_PATCH = 3;
const EMBERS_PER_FIRE_PATCH = 2;
const MAX_POOLED_BULLET_IMPACTS = 24;
const METAL_IMPACT_SPARKS = 4;
const MAX_TIRE_TRACKS = 36;
const WINCH_CATENARY_SEGMENTS = 6;
const WINCH_HOOK_SPARK_COUNT = 3;
const EMP_LIGHTNING_BOLT_COUNT = 8;
const FIREBALL_PLASMA_ARC_COUNT = 3;
const EXPLOSION_LIGHTNING_BOLT_COUNT = 6;
const MEDIC_DOME_MOTE_COUNT = 12;
const BARRICADE_ARC_COUNT = 4;
const DRONE_REPAIR_SPARK_COUNT = 4;
const MAVERICK_SMOKE_PLUME_COUNT = 6;
const MAVERICK_HOOD_FLAME_COUNT = 2;
const BOSS_STUN_ARC_COUNT = 2;
const FORT_SHOCK_ARC_COUNT = 3;
const BOSS_CHARGE_LANE_SEGMENTS = 10;
const ATTACK_ANIM_DURATION_SEC = 0.38;
const NUKER_PROXIMITY_RADIUS = 6.5;
const MAVERICK_BARREL_BASE_Z = 0.94;

const UP_AXIS = new Vector3(0, 1, 0);
const RIGHT_FALLBACK_AXIS = new Vector3(1, 0, 0);
const FORWARD_AXIS = new Vector3(0, 0, 1);
const IDENTITY_QUAT = Quaternion.Identity();
const ZOMBIE_LIMB_CULL_DIST_SQ = 42 * 42;

const HERO_SHADOW_EXCLUDE_RE =
  /(eye|headlight|lamp|strobe|glow|pustule|glass|windshield|window|trim|bolt|rivet|handle|mirror|antenna|decal|plate|badge|gauge|dash|exhaust|rack|rim|hub|spoke|caliper|lug|brake|strut|coil|chain|wire|cable|tooth|teeth|claw|nail|tongue|saliva|gore|splatter|sack|sac)/i;
const HERO_SHADOW_MIN_INDICES = 360; // >= 120 triangles: skip tiny decorative detail parts from shadow pass
/** Any offset but zero makes Babylon compile the texture-matrix variant used in play. */
const WARMUP_TEXTURE_SCROLL = 0.25;
const WARMUP_EXTRA_NODE_NAMES: readonly string[] = [
  "toxic-vm-root",
  "toxic-vm-gun-pivot",
  "toxic-vm-bat-pivot",
  "vm-slot-assault-rifle",
  "vm-slot-holo-shotgun",
  "vm-slot-keris-smg",
  "vm-slot-mk110-sniper",
  "vm-slot-casull-revolver",
  "vm-slot-flamethrower",
  "vm-slot-thumper-gl",
  "vm-slot-wonderboy-bat",
  "vm-slot-katana",
  "vm-slot-fire-axe",
  "vm-muzzle-node",
  "vm-muzzle-star",
  "vm-muzzle-plume-h",
  "vm-muzzle-plume-v",
  "vm-muzzle-vent",
  "vm-muzzle-core-glow",
  "vm-muzzle-spark",
  "toxic-vm-flame-stream-root",
  "vm-flame-nozzle-flare",
  "vm-flame-nozzle-jet",
  "vm-flame-puff-proto",
  "vm-flame-spark-proto",
  "vm-flame-smoke-proto",
  "vm-shell-ar-0",
  "vm-shell-sg-0",
  "vm-dropped-mag-0",
  "vm-dropped-mag-0-alt",
  "blast-gate-sparks",
  "nest-crater-nest-1",
  "nest-crater-root-nest-1",
  "extraction-root",
  "extraction-chopper-root",
];
/** Shoulder pustules in boss-pivot space, used until the rig's joints are bound. */
const PUSTULE_GLOW_OFFSETS: readonly Vector3[] = [
  new Vector3(0.98, 3.63, 0.26),
  new Vector3(-0.9, 3.6, 0.3),
];
const PUSTULE_GLOW_JOINTS: readonly string[] = ["UpperArm_L", "UpperArm_R"];
const BOSS_GLOW_INCLUDE_RE = /(pustule|eye|glow|core|sac)/i;
const DRONE_GLOW_INCLUDE_RE = /(optic|eye|lens|glow|sensor)/i;

/** Turns a unit quad square to the camera, given the camera-to-quad offset, then rolls it. */
function faceCameraToRef(dx: number, dy: number, dz: number, roll: number, out: Quaternion): void {
  Quaternion.RotationYawPitchRollToRef(
    Math.atan2(dx, dz),
    -Math.atan2(dy, Math.hypot(dx, dz)),
    roll,
    out,
  );
}

function bakeVertexColor(mesh: Mesh, hex: string): void {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
  if (!positions) {
    return;
  }
  const color = Color3.FromHexString(hex);
  const count = positions.length / 3;
  const colors = new Float32Array(count * 4);
  for (let i = 0; i < count; i += 1) {
    const ci = i * 4;
    colors[ci] = color.r;
    colors[ci + 1] = color.g;
    colors[ci + 2] = color.b;
    colors[ci + 3] = 1;
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, colors, false);
}

const REGULAR_ZOMBIE_KINDS: readonly RegularZombieKind[] = [
  "roamer",
  "sprinter",
  "nuker",
  "spitter",
  "goon",
  "skunk",
  "snare",
  "stalker",
];

// Retained at 76 pooled slots (22/16/10/12/4/4/4/4) to cover peak Red Tide (1.4x swarmMult)
// close-range density + CORPSE_FULL_CAP without fallback flicker (also asserted by modelCatalog.test.ts);
// idle stopped AnimationGroups incur zero per-frame CPU work and active ticks are capped by MAX_ACTIVE_SKINNED_ZOMBIES.
const ZOMBIE_MODEL_CAPACITIES: Readonly<Record<RegularZombieKind, number>> = {
  roamer: 22,
  sprinter: 16,
  nuker: 10,
  spitter: 12,
  goon: 4,
  skunk: 4,
  snare: 4,
  stalker: 4,
};
const MAX_ACTIVE_SKINNED_ZOMBIES = 28;
const WALK_HOLD_HYSTERESIS_SEC = 0.25;

const ZOMBIE_MODEL_IDS: Readonly<Record<RegularZombieKind, ToxicModelId>> = {
  roamer: "zombie-roamer",
  sprinter: "zombie-sprinter",
  nuker: "zombie-nuker",
  spitter: "zombie-spitter",
  goon: "zombie-goon",
  skunk: "zombie-skunk",
  snare: "zombie-snare",
  stalker: "zombie-stalker",
};

const ZOMBIE_LOD_COLORS: Readonly<Record<RegularZombieKind, readonly [number, number, number]>> = {
  roamer: [0.22, 0.2, 0.17],
  sprinter: [0.26, 0.19, 0.17],
  nuker: [0.29, 0.2, 0.15],
  spitter: [0.19, 0.25, 0.18],
  goon: [0.21, 0.17, 0.18],
  skunk: [0.3, 0.28, 0.18],
  snare: [0.2, 0.17, 0.22],
  stalker: [0.16, 0.18, 0.2],
};

const ZOMBIE_LOD_SCALES: Readonly<Record<RegularZombieKind, number>> = {
  roamer: 1.0,
  sprinter: 0.96,
  nuker: 1.12,
  spitter: 1.0,
  goon: 1.34,
  skunk: 1.04,
  snare: 1.02,
  stalker: 0.96,
};

const FORT_MODEL_IDS: Readonly<Partial<Record<FortificationKind, ToxicModelId>>> = {
  "barbed-wire": "fort-barbed-wire",
  "shock-coil": "fort-shock-coil",
  "auto-turret": "fort-auto-turret",
  "floodlight-generator": "fort-floodlight",
};

/**
 * Operation 1 has 4 defence slots, the others have 6. The two extra rigs also give a second turret
 * and a second coil their own muzzle flash and arcs.
 */
const FORT_SPARE_RIG_DEFS: readonly FortificationSlotDef[] = (
  ["auto-turret", "shock-coil"] as const
).map((kind) => ({
  id: `fort-spare-${kind}`,
  label: "",
  kind,
  x: 0,
  z: 0,
  yaw: 0,
  cost: FORTIFICATION_COSTS[kind],
}));

interface GooTint {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  /** Self-lit share: 0 for blood, higher for glowing bile and molten sludge. */
  readonly emissive: number;
}

/** Albedo of the lit goo sprites and ground splats. Kept dark: the moonlight does the rest. */
const BLOOD_TINT: Readonly<Record<BloodKind, GooTint>> = {
  crimson: { r: 0.115, g: 0.005, b: 0.006, emissive: 0 },
  toxic: { r: 0.12, g: 0.17, b: 0.02, emissive: 0.5 },
  molten: { r: 0.2, g: 0.028, b: 0.012, emissive: 0.9 },
};
/** Clears the road surfaces, which are modelled up to 6 cm above the sampled terrain. */
const GROUND_SPLAT_LIFT_M = 0.072;
/** Wet ground splats lie on near-black asphalt, so they need more colour than airborne drops. */
const GROUND_SPLAT_GAIN = 0.65;
/** Meat chunks reach full size this far out (times the shared 1.15 m lens fade). */
const GIB_FULL_SIZE_M = 2.4;
const MUD_TINT: GooTint = { r: 0.052, g: 0.038, b: 0.026, emissive: 0 };
const TAR_TINT: GooTint = { r: 0.03, g: 0.022, b: 0.026, emissive: 0 };
const DUST_TINT: GooTint = { r: 0.17, g: 0.155, b: 0.135, emissive: 0 };
const SLAM_DUST_TINT: GooTint = { r: 0.3, g: 0.26, b: 0.21, emissive: 0 };
const SLAM_FRONT_COLOR = new Color3(0.34, 0.3, 0.24);
const SMOKE_TINT: GooTint = { r: 0.06, g: 0.058, b: 0.06, emissive: 0 };

const VEHICLE_STEER_PIVOT_NAMES: readonly string[] = ["WheelFLPivot", "WheelFRPivot"];
const VEHICLE_SPIN_WHEEL_NAMES: readonly string[] = ["WheelFL", "WheelFR", "WheelRL", "WheelRR"];

export interface ToxicRigDiagnostics {
  readonly vehicleKind: VehicleKind;
  readonly boundSteerPivots: number;
  readonly boundSpinWheels: number;
  readonly wheelSpinRad: number;
  readonly wheelSteerRad: number;
  readonly activeSkinnedZombies: number;
  readonly playingZombieClips: readonly string[];
  readonly activeSkinnedBots: number;
  readonly playingBotClips: readonly string[];
  readonly bossHasRig: boolean;
  readonly bossClip: string;
}

interface VehicleWheelRig {
  readonly steerPivots: TransformNode[];
  readonly spinNodes: TransformNode[];
}

type SkeletalClipName = "Idle" | "Walk" | "Attack" | "Death" | "Death_B";
type LoopingSkeletalClip = "idle" | "walk" | "attack" | "walk-attack";
type ActiveSkeletalClip = "none" | LoopingSkeletalClip | "death";

interface SkeletalAnimState {
  readonly hasSkeletalRig: boolean;
  readonly animIdle: AnimationGroup | null;
  readonly animWalk: AnimationGroup | null;
  readonly animAttack: AnimationGroup | null;
  /** The walk's hips and legs plus the attack's upper body, for squadmates who shoot on the move. */
  readonly walkAttack: { readonly legs: AnimationGroup; readonly arms: AnimationGroup } | null;
  /** Non-looping deaths that end lying on the ground; empty for models without them. */
  readonly deathClips: readonly AnimationGroup[];
  readonly restPose: JointRestPose | null;
  activeDeath: AnimationGroup | null;
  activeAnim: ActiveSkeletalClip;
  animPhaseSeeded: boolean;
}

function findAnimationGroup(
  groups: readonly AnimationGroup[],
  clipName: SkeletalClipName,
): AnimationGroup | null {
  const suffix = `_${clipName}`;
  return (
    groups.find(
      (g) => g.name === clipName || g.name.endsWith(suffix) || g.name.endsWith(` ${clipName}`),
    ) ?? null
  );
}

function createEmptySkeletalAnimState(): SkeletalAnimState {
  return {
    hasSkeletalRig: false,
    animIdle: null,
    animWalk: null,
    animAttack: null,
    walkAttack: null,
    deathClips: [],
    restPose: null,
    activeDeath: null,
    activeAnim: "none",
    animPhaseSeeded: false,
  };
}

const SKELETAL_CLIP_BLENDING_SPEED = 0.14;
const DEATH_CLIP_BLENDING_SPEED = 0.2;
const SQUAD_ATTACK_CLIP_RATIO = 1.15;

const LOWER_BODY_JOINT = /_(?:Pelvis|Thigh_[LR]|Shin_[LR]|Foot_[LR])$/;

/** A clip that drives only some of the joints of `source`, sharing its key frames. */
function pickJoints(source: AnimationGroup, suffix: string, lowerBody: boolean): AnimationGroup {
  const part = new AnimationGroup(`${source.name}${suffix}`, source.getScene());
  for (const { animation, target } of source.targetedAnimations) {
    if (target instanceof TransformNode && LOWER_BODY_JOINT.test(target.name) === lowerBody) {
      part.addTargetedAnimation(animation, target);
    }
  }
  part.normalize(source.from, source.to);
  return part;
}

function initSkeletalAnimState(inst: ModelInstance, shootsOnTheMove = false): SkeletalAnimState {
  // Immediately stop any auto-started glTF AnimationGroups so pooled/hidden slots burn 0 CPU
  for (let i = 0; i < inst.animationGroups.length; i += 1) {
    inst.animationGroups[i]?.stop();
  }
  if (inst.skeletons.length === 0 || inst.animationGroups.length === 0) {
    return createEmptySkeletalAnimState();
  }
  for (let i = 0; i < inst.skeletons.length; i += 1) {
    const skel = inst.skeletons[i];
    if (skel) {
      skel.needInitialSkinMatrix = false;
    }
  }
  const childMeshes = inst.root.getChildMeshes(false);
  for (let i = 0; i < childMeshes.length; i += 1) {
    const child = childMeshes[i];
    if (child) {
      child.computeBonesUsingShaders = true;
      // Keep world-matrix bounding box syncing enabled (O(1) rigid transform update, zero CPU vertex skinning!)
      // so moving skinned heroes (Slob Boss, Zombies, Commandos) are never frustum-culled at the origin!
      child.doNotSyncBoundingInfo = false;
    }
  }
  const animIdle = findAnimationGroup(inst.animationGroups, "Idle");
  const animWalk = findAnimationGroup(inst.animationGroups, "Walk");
  const animAttack = findAnimationGroup(inst.animationGroups, "Attack");
  if (animIdle) {
    animIdle.enableBlending = false;
    animIdle.blendingSpeed = SKELETAL_CLIP_BLENDING_SPEED;
  }
  if (animWalk) {
    animWalk.enableBlending = false;
    animWalk.blendingSpeed = SKELETAL_CLIP_BLENDING_SPEED;
  }
  if (animAttack) {
    animAttack.enableBlending = false;
    animAttack.blendingSpeed = SKELETAL_CLIP_BLENDING_SPEED;
  }
  const deathClips: AnimationGroup[] = [];
  for (const name of ["Death", "Death_B"] as const) {
    const clip = findAnimationGroup(inst.animationGroups, name);
    if (clip) {
      deathClips.push(clip);
    }
  }
  return {
    hasSkeletalRig: animIdle !== null || animWalk !== null || animAttack !== null,
    animIdle,
    animWalk,
    animAttack,
    walkAttack:
      shootsOnTheMove && animWalk && animAttack
        ? {
            legs: pickJoints(animWalk, "_Legs", true),
            arms: pickJoints(animAttack, "_Arms", false),
          }
        : null,
    deathClips,
    restPose: deathClips.length > 0 ? new JointRestPose(deathClips) : null,
    activeDeath: null,
    activeAnim: "none",
    animPhaseSeeded: false,
  };
}

function stopWalkAttack(rig: SkeletalAnimState): void {
  rig.walkAttack?.legs.stop();
  rig.walkAttack?.arms.stop();
}

function stopSkeletalAnim(rig: SkeletalAnimState): void {
  if (!rig.hasSkeletalRig) {
    return;
  }
  if (rig.activeAnim !== "none") {
    rig.animIdle?.stop();
    rig.animWalk?.stop();
    rig.animAttack?.stop();
    stopWalkAttack(rig);
    endDeathPose(rig);
    rig.activeAnim = "none";
  }
  rig.animPhaseSeeded = false;
}

function endDeathPose(rig: SkeletalAnimState): void {
  if (rig.activeDeath) {
    rig.activeDeath.stop();
    rig.activeDeath = null;
    rig.restPose?.restore();
  }
}

/** Plays a death once and leaves the rig in its last pose. Late starts join the clip part-way. */
function applyDeathClip(rig: SkeletalAnimState, clip: AnimationGroup, elapsedSec: number): void {
  if (rig.activeDeath === clip) {
    return;
  }
  const hadPose = rig.activeAnim !== "none";
  rig.animIdle?.stop();
  rig.animWalk?.stop();
  rig.animAttack?.stop();
  endDeathPose(rig);
  const joinPartWay = elapsedSec > 0.12;
  clip.enableBlending = hadPose && !joinPartWay;
  clip.blendingSpeed = DEATH_CLIP_BLENDING_SPEED;
  clip.start(false, 1);
  if (joinPartWay) {
    const span = clip.to - clip.from;
    const played = Math.min(1, elapsedSec / Math.max(0.01, clipDurationSec(clip)));
    clip.goToFrame(clip.from + span * Math.min(0.999, played));
  }
  rig.activeDeath = clip;
  rig.activeAnim = "death";
}

function forceStopAllInstanceAnims(inst: ModelInstance | null): void {
  if (!inst) {
    return;
  }
  for (let i = 0; i < inst.animationGroups.length; i += 1) {
    inst.animationGroups[i]?.stop();
  }
}

function applySkeletalClip(
  rig: SkeletalAnimState,
  desired: LoopingSkeletalClip,
  speedRatio: number,
  phaseSeedId: number,
): void {
  if (!rig.hasSkeletalRig) {
    return;
  }
  if (desired === "walk-attack" && !rig.walkAttack) {
    desired = "attack";
  }
  let chosenKey: LoopingSkeletalClip = desired;
  let chosenClip: AnimationGroup | null =
    desired === "walk-attack"
      ? (rig.walkAttack?.legs ?? null)
      : desired === "attack"
        ? rig.animAttack
        : desired === "walk"
          ? rig.animWalk
          : rig.animIdle;
  if (!chosenClip) {
    if (desired === "attack" && rig.animWalk) {
      chosenKey = "walk";
      chosenClip = rig.animWalk;
    } else if (rig.animIdle) {
      chosenKey = "idle";
      chosenClip = rig.animIdle;
    } else if (rig.animWalk) {
      chosenKey = "walk";
      chosenClip = rig.animWalk;
    } else if (rig.animAttack) {
      chosenKey = "attack";
      chosenClip = rig.animAttack;
    }
  }
  if (!chosenClip) {
    stopSkeletalAnim(rig);
    return;
  }
  if (rig.activeAnim !== chosenKey) {
    // Never blend out of a corpse pose: a pooled rig snaps straight onto its next clip.
    const isInitialSnap = rig.activeAnim === "none" || rig.activeAnim === "death";
    endDeathPose(rig);
    // Keep the stride where it was when a walking squadmate starts or stops shooting
    const stride =
      chosenKey === "walk-attack" && rig.activeAnim === "walk"
        ? rig.animWalk
        : chosenKey === "walk" && rig.activeAnim === "walk-attack"
          ? rig.walkAttack?.legs
          : null;
    const strideFrame = stride?.animatables[0]?.masterFrame;
    stopWalkAttack(rig);
    if (rig.animIdle && rig.animIdle !== chosenClip) {
      rig.animIdle.stop();
    }
    if (rig.animWalk && rig.animWalk !== chosenClip) {
      rig.animWalk.stop();
    }
    if (rig.animAttack && rig.animAttack !== chosenClip) {
      rig.animAttack.stop();
    }
    // Snap cleanly onto the posed clip frame on first activation (spawn / pool acquire / resume)
    // so Babylon never blends out of the static rest A-pose; use smooth crossfade on live clip switches.
    chosenClip.enableBlending = !isInitialSnap;
    chosenClip.blendingSpeed = SKELETAL_CLIP_BLENDING_SPEED;
    chosenClip.start(true, speedRatio);
    if (!rig.animPhaseSeeded && (chosenKey === "idle" || chosenKey === "walk")) {
      const span = chosenClip.to - chosenClip.from;
      const startFrame =
        Number.isFinite(span) && span > 0
          ? chosenClip.from + span * ((((phaseSeedId * 0.37) % 1) + 1) % 1)
          : chosenClip.from;
      chosenClip.goToFrame(startFrame);
      rig.animPhaseSeeded = true;
    } else if (isInitialSnap) {
      chosenClip.goToFrame(chosenClip.from);
    }
    if (strideFrame !== undefined) {
      chosenClip.goToFrame(strideFrame);
    }
    if (chosenKey === "walk-attack" && rig.walkAttack) {
      const { arms } = rig.walkAttack;
      arms.enableBlending = !isInitialSnap;
      arms.blendingSpeed = SKELETAL_CLIP_BLENDING_SPEED;
      arms.start(true, SQUAD_ATTACK_CLIP_RATIO);
    }
    rig.activeAnim = chosenKey;
  } else if (Math.abs(chosenClip.speedRatio - speedRatio) > 0.04) {
    chosenClip.speedRatio = speedRatio;
  }
}

function skeletalClipLabel(activeAnim: ActiveSkeletalClip): string {
  switch (activeAnim) {
    case "idle":
      return "Idle";
    case "walk":
      return "Walk";
    case "attack":
      return "Attack";
    case "walk-attack":
      return "WalkAttack";
    case "death":
      return "Death";
    default:
      return "none";
  }
}

export interface ToxicEntitiesRendererOptions {
  readonly deferBuild?: boolean;
  readonly shadowCasterRegistrar?: ShadowCasterRegistrar;
}

export interface VehicleCabCameraPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

type EntitiesSimState = Omit<SludgeSquadSimulation, "fuelCans" | "baitLure"> & {
  readonly fuelCans?: readonly FuelCanSimState[];
  readonly baitLure?: BaitLureState;
};

interface FlyingLimbGibSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  avx: number;
  avy: number;
  avz: number;
  sx: number;
  sy: number;
  sz: number;
  ageSec: number;
  maxAgeSec: number;
  r: number;
  g: number;
  b: number;
}

type ThunderFlamePuffKind = "fire" | "smoke" | "ember";

interface ThunderFlamePuffSlot {
  active: boolean;
  kind: ThunderFlamePuffKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  dirX: number;
  dirY: number;
  dirZ: number;
  turbPhase: number;
  turbAxisX: number;
  turbAxisZ: number;
  ageSec: number;
  maxAgeSec: number;
  sizeScale: number;
  scale: number;
  roll: number;
  spin: number;
}

interface FuelCanRigSlot {
  readonly root: TransformNode;
  readonly canMesh: InstancedMesh;
  model: ModelInstance | null;
  readonly ringMesh: InstancedMesh;
  active: boolean;
}

interface FortHoloVariantPair {
  readonly body: InstancedMesh;
  readonly wire: InstancedMesh;
}

function detachQuaternion(node: TransformNode | null): TransformNode | null {
  if (!node) {
    return null;
  }
  if (node.rotationQuaternion) {
    node.rotationQuaternion.toEulerAnglesToRef(node.rotation);
    node.rotationQuaternion = null;
  }
  return node;
}

function findModelNode(
  root: TransformNode,
  prefix: string,
  partName: string,
): TransformNode | null {
  const exactName = `${prefix}_${partName}`;
  const suffix = `_${partName}`;
  const dotSuffix = `.${partName}`;
  const childNodes = root.getChildTransformNodes(false);
  for (let i = 0; i < childNodes.length; i += 1) {
    const node = childNodes[i];
    if (
      node &&
      (node.name === exactName ||
        node.name === partName ||
        node.name.endsWith(suffix) ||
        node.name.endsWith(dotSuffix))
    ) {
      return node;
    }
  }
  const childMeshes = root.getChildMeshes(false);
  for (let i = 0; i < childMeshes.length; i += 1) {
    const mesh = childMeshes[i];
    if (
      mesh &&
      (mesh.name === exactName ||
        mesh.name === partName ||
        mesh.name.endsWith(suffix) ||
        mesh.name.endsWith(dotSuffix))
    ) {
      return mesh;
    }
  }
  return null;
}

/** The outpost's concrete pad: throws pale dust, never mud. */
function isPavedGround(x: number, z: number): boolean {
  return Math.abs(x + 2) < 23 && Math.abs(z + 66) < 19;
}

function setColor3FromHex(hex: string, target: Color3): void {
  const start = hex.startsWith("#") ? 1 : 0;
  if (hex.length - start < 6) {
    return;
  }
  const value = Number.parseInt(hex.slice(start, start + 6), 16);
  if (!Number.isFinite(value)) {
    return;
  }
  const r = ((value >> 16) & 0xff) / 255;
  const g = ((value >> 8) & 0xff) / 255;
  const b = (value & 0xff) / 255;
  target.set(r, g, b);
}

type RegularZombieKind = Exclude<EnemyKind, "slob-boss">;
type CommandoModelId = "commando-walter" | "commando-ruby" | "commando-cato" | "commando-astrid";

interface SquadmateModelBinding {
  weapon: ModelInstance | null;
  weaponMuzzle: TransformNode | null;
  readonly modelId: CommandoModelId;
  readonly instance: ModelInstance;
  readonly root: TransformNode;
  readonly bodyPivot: TransformNode | null;
  readonly head: TransformNode | null;
  readonly armLeft: TransformNode | null;
  readonly armRight: TransformNode | null;
  readonly legLeft: TransformNode | null;
  readonly legRight: TransformNode | null;
  readonly baseBodyPivotY: number;
  readonly skeletal: SkeletalAnimState;
  enabled: boolean;
}

interface SquadmateRig {
  readonly index: 0 | 1 | 2;
  readonly root: TransformNode;
  readonly fallbackRoot: TransformNode;
  readonly fallbackBodyPivot: TransformNode;
  readonly fallbackTorso: Mesh;
  readonly fallbackMedallion: Mesh;
  readonly fallbackHead: Mesh;
  readonly fallbackArmL: TransformNode;
  readonly fallbackArmR: TransformNode;
  readonly fallbackLegL: TransformNode;
  readonly fallbackLegR: TransformNode;
  readonly muzzleFlashRig: MuzzleFlashRig;
  readonly downedRing: Mesh;
  readonly reviveBeam: Mesh;
  active: boolean;
  fallbackVisible: boolean;
  downedRingVisible: boolean;
  reviveBeamVisible: boolean;
  muzzleFlashVisible: boolean;
  /** True while `muzzleFlashRig.root` sits on the held weapon\'s muzzle. */
  muzzleValid: boolean;
  muzzleRoll: number;
  lastFireFlashSec: number;
  prevWalkPhase: number;
  attackAnimHoldSec: number;
  walkHoldSec: number;
  groundSpeed: number;
  lastPosX: number;
  lastPosZ: number;
  posInitialized: boolean;
}

interface SludgeSeedRig {
  readonly root: TransformNode;
  readonly coreMesh: Mesh;
  readonly haloRing: Mesh;
  readonly haloMat: StandardMaterial;
  readonly motes: readonly InstancedMesh[];
  visibleCached: boolean | null;
}

interface TacticalPingRig {
  readonly root: TransformNode;
  readonly spireMesh: Mesh;
  readonly spireMat: StandardMaterial;
  readonly coreMesh: Mesh;
  readonly coreMat: StandardMaterial;
  readonly ringMesh: Mesh;
  readonly ringMat: StandardMaterial;
  readonly crownMesh: Mesh;
  visibleCached: boolean | null;
}

interface ZombiePoolSlot {
  readonly root: TransformNode;
  readonly bodyPivot: TransformNode;
  readonly torso: Mesh;
  readonly head: InstancedMesh;
  readonly eyeLeft: InstancedMesh;
  readonly eyeRight: InstancedMesh;
  readonly armLeft: TransformNode;
  readonly armRight: TransformNode;
  readonly legLeft: TransformNode;
  readonly legRight: TransformNode;
  readonly nukerSac: InstancedMesh;
  readonly spitterJaw: InstancedMesh;
  readonly goonCrown: InstancedMesh;
  readonly skunkTank: InstancedMesh;
  readonly burnHalo: InstancedMesh;
  active: boolean;
  lastKind: RegularZombieKind | null;
  lastRoamerVariant: number;
  headPoppedApplied: boolean;
  armLeftSevered: boolean;
  armRightSevered: boolean;
  eyeFlareApplied: boolean;
}

function attachFarMesh(inst: ModelInstance): IndexLodSwitch | null {
  const skinned = inst.root.getChildMeshes(false).find((mesh) => mesh.skeleton !== null);
  return skinned instanceof Mesh ? IndexLodSwitch.attach(skinned, ZOMBIE_FAR_MESH_RATIO) : null;
}

function updateZombieDetail(
  detail: IndexLodSwitch | null,
  distSq: number,
  scopeMultSq: number,
): void {
  detail?.setFar(
    distSq > (detail.isFar ? ZOMBIE_FAR_MESH_IN_SQ : ZOMBIE_FAR_MESH_OUT_SQ) * scopeMultSq,
  );
}

interface ModelZombieSlot {
  readonly instance: ModelInstance;
  readonly root: TransformNode;
  readonly bodyPivot: TransformNode | null;
  readonly head: TransformNode | null;
  readonly crystalCrown: TransformNode | null;
  readonly eyeLeft: TransformNode | null;
  readonly eyeRight: TransformNode | null;
  readonly eyeGlowExtra: TransformNode | null;
  readonly armLeft: TransformNode | null;
  readonly armRight: TransformNode | null;
  readonly legLeft: TransformNode | null;
  readonly legRight: TransformNode | null;
  readonly nukerSac: TransformNode | null;
  readonly spitterSac: TransformNode | null;
  readonly skunkTank: TransformNode | null;
  readonly snareVines: TransformNode | null;
  readonly stalkerEye: TransformNode | null;
  readonly burnHalo: InstancedMesh;
  readonly roamerVariant: 0 | 1 | 2;
  readonly skeletal: SkeletalAnimState;
  /** Null for models without a single skinned mesh. */
  readonly detail: IndexLodSwitch | null;
  prevWalkPhase: number;
  walkHoldSec: number;
  groundSpeed: number;
  lastPosX: number;
  lastPosZ: number;
  posInitialized: boolean;
  active: boolean;
  assignedEnemyId: number | null;
  eyesEnabled: boolean;
  eyeFlareApplied: boolean;
  nukerSacEnabled: boolean;
  spitterSacEnabled: boolean;
  skunkTankEnabled: boolean;
  burnEnabled: boolean;
  headPoppedApplied: boolean;
  armLeftSevered: boolean;
  armRightSevered: boolean;
  settledEnemyId: number | null;
  settledX: number;
  settledY: number;
  settledZ: number;
  settledHeadPopped: boolean;
  settledDismemberMask: number;
}

type ThrownOrdnanceKind = "grenade" | "molotov" | "bait-grenade" | "thumper" | "mortar";

interface GrenadeProjectileSlot {
  kind: ThrownOrdnanceKind;
  readonly root: TransformNode;
  readonly spinPivot: TransformNode;
  fallbackMesh: InstancedMesh | null;
  modelInstance: ModelInstance | null;
  readonly beaconMesh: Mesh;
  readonly beaconMat: StandardMaterial;
  readonly groundRingMesh: Mesh;
  readonly groundRingMat: StandardMaterial;
  readonly trailX: Float32Array;
  readonly trailY: Float32Array;
  readonly trailZ: Float32Array;
  readonly trailAge: Float32Array;
  /** Seconds since launch when each wisp was laid down. */
  readonly trailLaunchAge: Float32Array;
  trailCursor: number;
  trailEmitAccum: number;
  trailHasActive: boolean;
  active: boolean;
  assignedProjId: number;
  rotX: number;
  rotZ: number;
  readonly shellMesh: InstancedMesh;
  launchAgeSec: number;
  /** Thrown by the local player, so it is drawn leaving the hand rather than the camera. */
  fromHand: boolean;
}

interface ProjectileTrail {
  readonly trailX: Float32Array;
  readonly trailY: Float32Array;
  readonly trailZ: Float32Array;
  readonly trailVx: Float32Array;
  readonly trailVz: Float32Array;
}

interface AcidSpitProjectileSlot {
  readonly root: TransformNode;
  readonly coreMesh: InstancedMesh;
  readonly trailX: Float32Array;
  readonly trailY: Float32Array;
  readonly trailZ: Float32Array;
  readonly trailVx: Float32Array;
  readonly trailVz: Float32Array;
  readonly trailAge: Float32Array;
  trailCursor: number;
  trailEmitAccum: number;
  trailHasActive: boolean;
  active: boolean;
  assignedProjId: number;
}

interface SludgeArtilleryProjectileSlot {
  readonly root: TransformNode;
  readonly coreMesh: InstancedMesh;
  readonly trailX: Float32Array;
  readonly trailY: Float32Array;
  readonly trailZ: Float32Array;
  readonly trailVx: Float32Array;
  readonly trailVz: Float32Array;
  readonly trailAge: Float32Array;
  trailCursor: number;
  trailEmitAccum: number;
  trailHasActive: boolean;
  active: boolean;
  assignedProjId: number;
}

interface GoonSlamRingSlot {
  readonly mesh: Mesh;
  readonly mat: StandardMaterial;
  active: boolean;
}

interface FireballProjectileSlot {
  readonly root: TransformNode;
  readonly coreMesh: InstancedMesh;
  readonly billboardAnchor: TransformNode;
  readonly shellInner: InstancedMesh;
  readonly shellOuter: InstancedMesh;
  readonly kineticRing: InstancedMesh;
  readonly plasmaArcs: readonly InstancedMesh[];
  readonly trailX: Float32Array;
  readonly trailY: Float32Array;
  readonly trailZ: Float32Array;
  readonly trailAge: Float32Array;
  trailCursor: number;
  trailEmitAccum: number;
  trailHasActive: boolean;
  active: boolean;
  assignedProjId: number;
}

interface ExplosionSlot {
  readonly root: TransformNode;
  readonly coreMesh: Mesh;
  readonly coreMat: StandardMaterial;
  readonly lightningBolts: readonly InstancedMesh[];
  readonly ringMesh: Mesh;
  readonly ringMat: StandardMaterial;
  readonly baseFireColor: Color3;
  active: boolean;
  coreVisible: boolean;
  lightningVisible: boolean;
  ringVisible: boolean;
  isFiery: boolean;
  isFireballDetonation: boolean;
  isMedicPulse: boolean;
  isClearingBlast: boolean;
  lastColorHex: string;
}

interface SludgeEruptionSlot {
  readonly boilMesh: InstancedMesh;
  readonly splashes: readonly InstancedMesh[];
  active: boolean;
}

interface BlastScorchSlot {
  readonly groundAnchor: TransformNode;
  readonly mesh: InstancedMesh;
  readonly baseY: number;
  active: boolean;
  ageSec: number;
  baseDiameter: number;
}

interface SlamCrack {
  active: boolean;
  expId: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  ageSec: number;
  readonly rotation: Quaternion;
}

interface CachedDecalPlacement {
  readonly groundY: number;
  readonly rotation: Quaternion;
}

interface CachedContactShadow {
  readonly x: number;
  readonly z: number;
  readonly groundY: number;
  readonly qx: number;
  readonly qy: number;
  readonly qz: number;
  readonly qw: number;
}

interface AcidPuddleSlot {
  readonly mesh: InstancedMesh;
  readonly bubbleRing: InstancedMesh;
  active: boolean;
}

interface RangeTargetRig {
  readonly index: number;
  readonly root: TransformNode;
  readonly modelAnchor: TransformNode;
  fallbackHinge: TransformNode | null;
  readonly fallbacks: AbstractMesh[];
  modelPlate: TransformNode | null;
  instance: ModelInstance | null;
  usingModel: boolean;
  readonly sparkHalo: Mesh;
  readonly sparkMat: StandardMaterial;
  active: boolean;
  lastSparkVisible: boolean;
  lastHeadshot: boolean;
  cachedX: number;
  cachedY: number;
  cachedZ: number;
  cachedYaw: number;
}

/** Real models for a defence that is not this rig's own kind, which the player can cycle to. */
interface FortAltModel {
  readonly instance: ModelInstance;
  readonly turretHead: TransformNode | null;
}

interface FortificationRig {
  readonly def: FortificationSlotDef;
  readonly kind: FortificationKind;
  activeKind: FortificationKind;
  readonly root: TransformNode;
  readonly holoRoot: TransformNode;
  readonly holoReadyMesh: InstancedMesh;
  readonly holoLockedMesh: InstancedMesh;
  readonly holo3dMesh: InstancedMesh;
  readonly holoWireMesh: InstancedMesh;
  readonly holoByKind: ReadonlyMap<FortificationKind, FortHoloVariantPair>;
  readonly holoCostBadge: InstancedMesh;
  readonly holoCostBadges: ReadonlyMap<number, InstancedMesh>;
  activeCostBadge: number;
  viewerInside: boolean;
  readonly builtRoot: TransformNode;
  readonly defaultBuiltSubRoot: TransformNode;
  readonly altBuiltSubRoots: ReadonlyMap<FortificationKind, TransformNode>;
  readonly altModels: Map<FortificationKind, FortAltModel>;
  readonly sawBlades: readonly InstancedMesh[];
  readonly mortarTube: InstancedMesh | null;
  readonly wreckageRoot: TransformNode;
  wreckageEnabled: boolean;
  readonly damageSparks: readonly InstancedMesh[];
  readonly damageSmokeMesh: Mesh;
  readonly damageSmokeMat: StandardMaterial;
  readonly fallbacks: AbstractMesh[];
  readonly shadowMeshes: AbstractMesh[];
  modelInstance: ModelInstance | null;
  usingModel: boolean;
  modelTurretHead: TransformNode | null;
  shockRing: Mesh | null;
  shockRingMat: StandardMaterial | null;
  readonly shockArcs: InstancedMesh[];
  readonly floodlightCones: readonly Mesh[];
  readonly floodlightGroundRing: Mesh | null;
  readonly floodlightConeMat: StandardMaterial | null;
  readonly floodlightConeInnerMat: StandardMaterial | null;
  readonly floodlightGroundMat: StandardMaterial | null;
  readonly turretHead: TransformNode | null;
  readonly turretFlashRig: MuzzleFlashRig | null;
  turretBarrelSide: number;
  turretFlashRoll: number;
  lastFlashSec: number;
  rootEnabled: boolean;
  holoEnabled: boolean;
  builtEnabled: boolean;
  floodlightGroundEnabled: boolean;
  lastAffordable: boolean | null;
  lastTurretFlash: boolean;
  damageWearVisible: boolean;
  cachedX: number;
  cachedY: number;
  cachedZ: number;
  cachedYaw: number;
}

interface MaverickGoreDecal {
  readonly mesh: Mesh;
  readonly baseScaleX: number;
  readonly baseScaleY: number;
  readonly baseScaleZ: number;
  readonly threshold: number;
}

const FLIPBOOK_VERTEX_SHADER = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
attribute vec4 world0;
attribute vec4 world1;
attribute vec4 world2;
attribute vec4 world3;
attribute vec4 instanceColor;
attribute float aFlipFrame;
uniform mat4 viewProjection;
varying vec2 vCellUv;
varying vec4 vColor;
void main(void) {
  mat4 finalWorld = mat4(world0, world1, world2, world3);
  gl_Position = viewProjection * finalWorld * vec4(position, 1.0);
  float frameIdx = mod(floor(max(0.0, aFlipFrame)), 16.0);
  float col = mod(frameIdx, 4.0);
  float row = floor(frameIdx * 0.25);
  vCellUv = vec2((col + uv.x) * 0.25, (3.0 - row + uv.y) * 0.25);
  vColor = instanceColor;
}
`;

const FLIPBOOK_FRAGMENT_SHADER = `
precision highp float;
uniform sampler2D flipbookSampler;
varying vec2 vCellUv;
varying vec4 vColor;
void main(void) {
  vec4 tex = texture2D(flipbookSampler, vCellUv);
  float alpha = tex.a * vColor.a;
  if (alpha < 0.02) {
    discard;
  }
  gl_FragColor = vec4(tex.rgb * vColor.rgb, alpha);
}
`;

let flipbookShaderRegistered = false;

function ensureFlipbookShaderRegistered(): void {
  if (flipbookShaderRegistered) {
    return;
  }
  Effect.ShadersStore["toxicFlipbookVertexShader"] = FLIPBOOK_VERTEX_SHADER;
  Effect.ShadersStore["toxicFlipbookFragmentShader"] = FLIPBOOK_FRAGMENT_SHADER;
  flipbookShaderRegistered = true;
}

export class ToxicEntitiesRenderer {
  private readonly scene: Scene;
  private readonly catalog: ToxicModelCatalog;

  private readonly entitiesRoot: TransformNode;
  private readonly ownedNodes: TransformNode[] = [];
  private readonly ownedMeshes: AbstractMesh[] = [];
  private readonly ownedMaterials: Material[] = [];
  private shadowCasterRegistrar: ShadowCasterRegistrar | null = null;
  private contactShadowTex: DynamicTexture | null = null;
  private tracerStreakTex: DynamicTexture | null = null;
  private headlightBeamTex: DynamicTexture | null = null;
  private floodlightBeamTex: DynamicTexture | null = null;
  private floodlightGroundTex: DynamicTexture | null = null;
  private explosionCoreTex: DynamicTexture | null = null;
  private explosionRingTex: DynamicTexture | null = null;
  private sludgeBoilTex: DynamicTexture | null = null;
  private barricadeHexTex: DynamicTexture | null = null;
  private tireTrackTex: DynamicTexture | null = null;
  private chargeLaneTex: DynamicTexture | null = null;
  private medicDomeTex: DynamicTexture | null = null;
  private groundFireFlameTex: DynamicTexture | null = null;
  private fireFlipbookTex: DynamicTexture | null = null;
  private smokeFlipbookTex: DynamicTexture | null = null;
  private lastFireFlipbookCell = -1;
  private fortHoloReadyTex: DynamicTexture | null = null;
  private fortHoloLockedTex: DynamicTexture | null = null;
  private acidBoilTex: DynamicTexture | null = null;
  private rangeSparkTex: DynamicTexture | null = null;
  private lightningTendrilProto!: Mesh;
  private expSparkProto!: Mesh;

  // Maverick 4x4 Hero Rig
  private maverickRoot!: TransformNode;
  private maverickChassis!: TransformNode;
  private maverickModelAnchor!: TransformNode;
  private readonly maverickFallbacks: AbstractMesh[] = [];
  private maverickFallbackCabMesh: Mesh | null = null;
  private readonly maverickFallbackNodes: TransformNode[] = [];
  private readonly maverickFallbackMaterials: StandardMaterial[] = [];
  private readonly vehicleWheelRigs: Record<VehicleKind, VehicleWheelRig> = {
    maverick: { steerPivots: [], spinNodes: [] },
    thunder: { steerPivots: [], spinNodes: [] },
    ambulance: { steerPivots: [], spinNodes: [] },
  };
  private readonly vehicleFallbackWheelRigs: Record<VehicleKind, VehicleWheelRig> = {
    maverick: { steerPivots: [], spinNodes: [] },
    thunder: { steerPivots: [], spinNodes: [] },
    ambulance: { steerPivots: [], spinNodes: [] },
  };
  private lastVehicleWheelSpinRad = 0;
  private lastVehicleWheelSteerRad = 0;
  private maverickInstance: ModelInstance | null = null;
  private maverickUsingModel = false;
  private thunderModelAnchor!: TransformNode;
  private readonly thunderFallbacks: AbstractMesh[] = [];
  private readonly thunderFallbackNodes: TransformNode[] = [];
  private thunderFallbackCabMesh: Mesh | null = null;
  private readonly thunderFallbackMaterials: StandardMaterial[] = [];
  private thunderFallbackTurretYaw: TransformNode | null = null;
  private thunderFallbackTurretPitch: TransformNode | null = null;
  private thunderInstance: ModelInstance | null = null;
  private thunderUsingModel = false;
  private thunderModelTurretYaw: TransformNode | null = null;
  private thunderModelTurretPitch: TransformNode | null = null;
  private thunderModelNozzle: TransformNode | null = null;
  private ambulanceModelTurretYaw: TransformNode | null = null;
  private ambulanceModelTurretPitch: TransformNode | null = null;
  private ambulanceModelMuzzle: TransformNode | null = null;
  private maverickTurretMuzzle!: TransformNode;
  private readonly turretMuzzlePos = new Vector3();
  /** Where each live tracer left its gun, for guns whose rendered muzzle differs from the sim's. */
  private readonly shotOrigins = new ShotOriginCache(MAX_POOLED_TRACERS * 2);
  private thunderFlameBatchMesh!: Mesh;
  private thunderSmokeBatchMesh!: Mesh;
  private thunderEmberBatchMesh!: Mesh;
  private readonly thunderFlameMatrices = new Float32Array(MAX_THUNDER_FLAME_PUFFS * 16);
  private readonly thunderFlameColors = new Float32Array(MAX_THUNDER_FLAME_PUFFS * 4);
  private readonly thunderFlameFrames = new Float32Array(MAX_THUNDER_FLAME_PUFFS);
  private readonly thunderSmokeMatrices = new Float32Array(MAX_THUNDER_FLAME_PUFFS * 16);
  private readonly thunderSmokeColors = new Float32Array(MAX_THUNDER_FLAME_PUFFS * 4);
  private readonly thunderSmokeFrames = new Float32Array(MAX_THUNDER_FLAME_PUFFS);
  private readonly thunderEmberMatrices = new Float32Array(MAX_THUNDER_FLAME_PUFFS * 16);
  private readonly thunderEmberColors = new Float32Array(MAX_THUNDER_FLAME_PUFFS * 4);
  private readonly thunderFlamePool: ThunderFlamePuffSlot[] = [];
  private thunderFlameCursor = 0;
  private thunderFlameActiveCount = 0;
  private thunderSmokeActiveCount = 0;
  private thunderEmberActiveCount = 0;
  private thunderFlameEmitAccum = 0;
  private thunderTongueSerial = 0;
  private thunderFireHoldSec = 0;
  private ambulanceModelAnchor!: TransformNode;
  private readonly ambulanceFallbacks: AbstractMesh[] = [];
  private readonly ambulanceFallbackNodes: TransformNode[] = [];
  private ambulanceFallbackCabMesh: Mesh | null = null;
  private readonly ambulanceFallbackMaterials: StandardMaterial[] = [];
  private ambulanceInstance: ModelInstance | null = null;
  private ambulanceUsingModel = false;
  private ambulanceStrobeLeftMesh!: Mesh;
  private ambulanceStrobeRightMesh!: Mesh;
  private ambulanceStrobeRedMat!: StandardMaterial;
  private ambulanceStrobeBlueMat!: StandardMaterial;
  private ambulanceStrobeEnabledCached = true;
  private ambulanceHealRingMesh!: Mesh;
  private ambulanceHealRingMat!: StandardMaterial;
  private ambulanceHealRingActive = false;
  private cabFrameRoot!: TransformNode;
  private vehicleCameraMode: VehicleCameraMode = "chase";
  private cabFrameMesh: Mesh | null = null;
  private cabInteriorInstance: ModelInstance | null = null;
  private cabSteeringWheel: TransformNode | null = null;
  private readonly cabWheelRest = new Quaternion();
  private readonly cabWheelTurn = new Quaternion();
  private cabFrameVisibleCached: boolean | null = null;
  private cabFrameVehicleKindCached: VehicleKind | null = null;
  private activeVehicleKindCached: VehicleKind | null = null;
  private readonly vehicleLivery = new VehicleLiveryPainter();
  private readonly vehicleShellMeshes: Readonly<Record<VehicleKind, AbstractMesh[]>> = {
    maverick: [],
    thunder: [],
    ambulance: [],
  };
  private readonly nozzlePosScratch = new Vector3();
  private turretYawNode!: TransformNode;
  private turretPitchNode!: TransformNode;
  private readonly turretFallbacks: AbstractMesh[] = [];
  private readonly turretFallbackMaterials: StandardMaterial[] = [];
  private turretInstance: ModelInstance | null = null;
  private turretUsingModel = false;
  private turretModelPitch: TransformNode | null = null;
  private turretModelBarrelL: TransformNode | null = null;
  private turretModelBarrelR: TransformNode | null = null;
  private turretModelBarrelLBaseZ = 0;
  private turretModelBarrelRBaseZ = 0;
  private turretBarrelLeft: InstancedMesh | null = null;
  private turretBarrelRight: InstancedMesh | null = null;
  private turretFlashRig: MuzzleFlashRig | null = null;
  private lastTurretCooldownSec = 0;
  private turretBarrelSide = 1;
  private turretFlashRoll = 0;
  private brakeLightRoot!: TransformNode;
  private brakeBloomMat!: StandardMaterial;
  private readonly brakeBloomMeshes: Mesh[] = [];
  private brakeLightEnabledCached = true;
  private lastBrakeVisualState: -1 | 0 | 1 | 2 = -1;
  private ammoBoxRoot!: TransformNode;
  private readonly ammoBoxFallbacks: AbstractMesh[] = [];
  private readonly ammoBoxFallbackMaterials: StandardMaterial[] = [];
  private ammoBoxInstance: ModelInstance | null = null;
  private ammoBoxUsingModel = false;
  private ammoBoxBeaconMesh!: Mesh;
  private ammoBoxBeaconMat!: StandardMaterial;
  private readonly ammoBoxReadyColor = Color3.FromHexString("#2EE66B");
  private readonly ammoBoxCooldownColor = Color3.FromHexString("#C48A2C");
  private ammoBoxReadyCached: boolean | null = null;
  private headlightConesNode!: TransformNode;
  private headlightConeMat!: StandardMaterial;
  private lastRevActive = false;
  private disabledSmokeNode!: TransformNode;
  private readonly smokePuffs: InstancedMesh[] = [];
  private readonly hoodFlames: InstancedMesh[] = [];
  private hoodFireActive = false;
  private winchCableMesh!: InstancedMesh;
  private readonly winchCableSegments: InstancedMesh[] = [];
  private winchSparkMesh!: Mesh;
  private winchLockRingMesh!: Mesh;
  private readonly winchHookSparks: InstancedMesh[] = [];
  private empRingMesh!: Mesh;
  private empRingMat!: StandardMaterial;
  private empDomeMesh!: Mesh;
  private empDomeMat!: StandardMaterial;
  private readonly empLightningBolts: InstancedMesh[] = [];
  private tireTrackMesh!: Mesh;
  private readonly tireTrackMatrices = new Float32Array(MAX_TIRE_TRACKS * 16);
  private tireTrackCursor = 0;
  private tireTrackCount = 0;
  private lastTireTrackX = Number.NaN;
  private lastTireTrackZ = Number.NaN;
  private maverickGoreRoot!: TransformNode;
  private maverickGoreMat!: StandardMaterial;
  private readonly maverickGoreDecals: MaverickGoreDecal[] = [];
  private maverickGoreVisible = false;
  private readonly thinScaleScratch = new Vector3(1, 1, 1);
  private readonly thinRotScratch = Quaternion.Identity();
  private readonly thinPosScratch = new Vector3(0, 0, 0);
  private readonly thinMatScratch = Matrix.Identity();

  // Procedural gore splatter textures (headless-safe NullEngine fallback)
  private goreTextures: GoreTexturePack | null = null;

  // Pooled Zombie Horde (fallback boxes disposed once articulated .glb pools load)
  private readonly zombieSlots: ZombiePoolSlot[] = [];
  private readonly zombieFallbackMeshes: AbstractMesh[] = [];
  private readonly zombieFallbackNodes: TransformNode[] = [];
  private readonly zombieFallbackMaterials: StandardMaterial[] = [];
  private zombieTorsoMats!: Readonly<Record<RegularZombieKind, StandardMaterial>>;
  private zombieBurnProto!: Mesh;
  private readonly zombieModelPools: Record<RegularZombieKind, ModelZombieSlot[]> = {
    roamer: [],
    sprinter: [],
    nuker: [],
    spitter: [],
    goon: [],
    skunk: [],
    snare: [],
    stalker: [],
  };
  private readonly goonSlamRingSlots: GoonSlamRingSlot[] = [];
  private readonly skunkAuraSlots: { readonly mesh: InstancedMesh; active: boolean }[] = [];
  private readonly snareTetherSlots: { readonly mesh: InstancedMesh; active: boolean }[] = [];
  private readonly stalkerLaserSlots: { readonly mesh: InstancedMesh; active: boolean }[] = [];
  private limbGibBatchMesh!: Mesh;
  private readonly limbGibMatrices = new Float32Array(
    (MAX_FLYING_LIMB_GIBS + MAX_BLOOD_FLECK_GIBS) * 16,
  );
  private readonly limbGibColors = new Float32Array(
    (MAX_FLYING_LIMB_GIBS + MAX_BLOOD_FLECK_GIBS) * 4,
  );
  private readonly limbGibPool: FlyingLimbGibSlot[] = [];
  private limbGibCursor = 0;
  private limbGibActiveCount = 0;
  private gibWriteCount = 0;
  private readonly gibSpawnedBurstIds = new Set<number>();
  private gallagherRingMesh!: Mesh;
  private gallagherRingMat!: StandardMaterial;
  private gallagherCoreMesh!: Mesh;
  private gallagherCoreMat!: StandardMaterial;
  private gallagherWaveActive = false;
  private gallagherWaveElapsedSec = 0;
  private gallagherWaveX = 0;
  private gallagherWaveZ = 0;
  private readonly triggeredGallagherExpIds = new Set<number>();
  private aegisDomeMesh!: Mesh;
  private aegisDomeMat!: StandardMaterial;
  private aegisDomeVisibleCached = false;
  private droneEmpRingMesh!: Mesh;
  private droneEmpRingMat!: StandardMaterial;
  private droneEmpRingVisibleCached = false;
  private readonly fuelCanSlots: FuelCanRigSlot[] = [];
  private readonly thrownModels: {
    readonly kind: ThrownOrdnanceKind;
    readonly instance: ModelInstance;
    readonly node: TransformNode;
    slot: number;
  }[] = [];
  private baitLureHull!: Mesh;
  private baitLureModel: ModelInstance | null = null;
  private baitLureRoot!: TransformNode;
  private baitLureBeaconMesh!: Mesh;
  private baitLureBeaconMat!: StandardMaterial;
  private baitLureRingMesh!: Mesh;
  private baitLureRingMat!: StandardMaterial;
  private baitLureVisibleCached = false;
  private readonly enemyIdToModelSlot = new Map<
    number,
    { readonly kind: RegularZombieKind; readonly slot: ModelZombieSlot }
  >();
  private readonly seenEnemyIdsScratch = new Set<number>();
  private readonly seenEnemyKindScratch = new Map<number, RegularZombieKind>();
  private readonly fullCorpseEnemyIdsScratch = new Set<number>();
  private readonly corpseCandidateIndices = new Int32Array(128);
  private readonly corpseCandidateDistSq = new Float32Array(128);
  private zombieLodBatchMesh!: Mesh;
  private readonly zombieLodMatrices = new Float32Array(MAX_POOLED_ZOMBIES * 16);
  private readonly zombieLodColors = new Float32Array(MAX_POOLED_ZOMBIES * 4);
  private corpseLodBatchMesh!: Mesh;
  private readonly corpseLodMatrices = new Float32Array(MAX_POOLED_ZOMBIES * 16);
  private readonly corpseLodColors = new Float32Array(MAX_POOLED_ZOMBIES * 4);
  private readonly corpseShadowCache = new Map<number, CachedContactShadow>();
  private readonly decalPlacementCache = new Map<number, CachedDecalPlacement>();
  private zombiesUsingModels = false;

  // Slob Abomination Boss Rig
  private bossRoot!: TransformNode;
  private bossBodyPivot!: TransformNode;
  private readonly bossFallbacks: AbstractMesh[] = [];
  private readonly bossFallbackMaterials: StandardMaterial[] = [];
  private readonly bossPustuleNodes: TransformNode[] = [];
  private bossSlamRingMesh!: Mesh;
  private bossSlamRingMat!: StandardMaterial;
  private bossSlamDiscMesh!: Mesh;
  private bossSlamDiscMat!: StandardMaterial;
  private readonly bossSlamWarnColor = Color3.FromHexString("#FF2E1E");
  private readonly bossSlamImpactColor = Color3.FromHexString("#FF8824");
  private bossChargeLaneMesh!: Mesh;
  private bossChargeLaneMat!: StandardMaterial;
  private readonly bossChargeLanePositions = new Float32Array(
    (BOSS_CHARGE_LANE_SEGMENTS + 1) * 3 * 3,
  );
  private bossChargeLaneCacheOriginX = Number.NaN;
  private bossChargeLaneCacheOriginZ = Number.NaN;
  private bossChargeLaneCacheDirX = Number.NaN;
  private bossChargeLaneCacheDirZ = Number.NaN;
  private bossChargeLaneCacheLen = Number.NaN;
  private bossChargeLaneCacheWidth = Number.NaN;
  private readonly bossStunArcs: InstancedMesh[] = [];
  private bossStunArcsVisible = false;
  private bossInstance: ModelInstance | null = null;
  private bossUsingModel = false;
  private bossSkeletal: SkeletalAnimState = createEmptySkeletalAnimState();
  private bossPrevWalkPhase = 0;
  private bossWalkHoldSec = 0;
  private bossGroundSpeed = 0;
  private bossLastPosX = 0;
  private bossLastPosZ = 0;
  private bossPosInitialized = false;
  private bossVisibleCached: boolean | null = null;

  // Operator Combat/Repair Drone Rig
  private droneRoot!: TransformNode;
  private droneModelAnchor!: TransformNode;
  private readonly droneFallbacks: AbstractMesh[] = [];
  private readonly droneFallbackMaterials: StandardMaterial[] = [];
  private droneBeamMesh!: Mesh;
  private droneThrusterRing!: Mesh;
  private droneThrusterMat!: StandardMaterial;
  private droneRepairBeamMesh!: Mesh;
  private droneRepairBeamMat!: StandardMaterial;
  private readonly droneRepairSparks: InstancedMesh[] = [];
  private droneRepairBeamVisible = false;
  private droneInstance: ModelInstance | null = null;
  private droneUsingModel = false;
  private droneVisibleCached: boolean | null = null;

  // Defender Shock Barricade Rig
  private barricadeRoot!: TransformNode;
  private barricadeFieldMesh!: Mesh;
  private barricadeFieldMat!: StandardMaterial;
  private barricadeBaseRing!: Mesh;
  private readonly barricadeArcs: InstancedMesh[] = [];
  private barricadeVisibleCached: boolean | null = null;

  // Medic Golden-Amber Bio-Dome Rig
  private medicDomeRoot!: TransformNode;
  private medicDomeShell!: Mesh;
  private medicDomeShellMat!: StandardMaterial;
  private medicDomeRing!: Mesh;
  private medicDomeRingMat!: StandardMaterial;
  private readonly medicDomeMotes: InstancedMesh[] = [];
  private medicDomeVisibleCached: boolean | null = null;

  // Sludge Emergence Boils, Ground Fire Patches (ThinInstance) & Surface Bullet Impacts
  private readonly sludgeEruptionSlots: SludgeEruptionSlot[] = [];
  private groundFireBaseMesh!: Mesh;
  private readonly groundFireBaseMatrices = new Float32Array(MAX_POOLED_GROUND_FIRE_PATCHES * 16);
  private groundFireFlameMesh!: Mesh;
  private readonly groundFireFlameMatrices = new Float32Array(
    MAX_POOLED_GROUND_FIRE_PATCHES * FLAMES_PER_FIRE_PATCH * 16,
  );
  private groundFireEmberMesh!: Mesh;
  private readonly groundFireEmberMatrices = new Float32Array(
    MAX_POOLED_GROUND_FIRE_PATCHES * EMBERS_PER_FIRE_PATCH * 16,
  );
  private groundFireActiveCount = 0;

  // Fixed-capacity VFX & Projectile Pools
  private readonly grenadeSlots: GrenadeProjectileSlot[] = [];
  private grenadeFallbackProto: Mesh | null = null;
  private readonly grenadeFallbackMaterials: StandardMaterial[] = [];
  private grenadesUsingModels = false;
  private readonly acidSpitSlots: AcidSpitProjectileSlot[] = [];
  private readonly sludgeArtillerySlots: SludgeArtilleryProjectileSlot[] = [];
  private readonly fireballSlots: FireballProjectileSlot[] = [];
  private readonly seenProjIdsScratch = new Set<number>();
  private tracerBatchMesh!: Mesh;
  private readonly tracerMatrices = new Float32Array(MAX_POOLED_TRACERS * 16);
  private readonly tracerColors = new Float32Array(MAX_POOLED_TRACERS * 4);
  private tracerActiveCount = 0;
  private readonly tracerColorCache = new Map<string, Color3>();
  private tracerSparkBatchMesh!: Mesh;
  private readonly tracerSparkMatrices = new Float32Array(MAX_TRACER_SPARKS * 16);
  private readonly tracerSparkColors = new Float32Array(MAX_TRACER_SPARKS * 4);
  private tracerSparkActiveCount = 0;
  private goonRimHazeBatchMesh!: Mesh;
  private readonly goonRimHazeMatrices = new Float32Array(MAX_GOON_HAZE_INSTANCES * 16);
  private readonly goonRimHazeColors = new Float32Array(MAX_GOON_HAZE_INSTANCES * 4);
  private goonRimHazeActiveCount = 0;
  private readonly explosionSlots: ExplosionSlot[] = [];
  private explosionFireBatchMesh!: Mesh;
  private explosionSmokeBatchMesh!: Mesh;
  private readonly explosionFireMatrices = new Float32Array(MAX_EXPLOSION_FIRE_INSTANCES * 16);
  private readonly explosionFireColors = new Float32Array(MAX_EXPLOSION_FIRE_INSTANCES * 4);
  private readonly explosionFireFrames = new Float32Array(MAX_EXPLOSION_FIRE_INSTANCES);
  private readonly explosionSmokeMatrices = new Float32Array(MAX_EXPLOSION_SMOKE_INSTANCES * 16);
  private readonly explosionSmokeColors = new Float32Array(MAX_EXPLOSION_SMOKE_INSTANCES * 4);
  private readonly explosionSmokeFrames = new Float32Array(MAX_EXPLOSION_SMOKE_INSTANCES);
  private explosionFireActiveCount = 0;
  private explosionSmokeActiveCount = 0;
  private readonly explosionColorScratch = new Color3();
  private readonly blastScorchSlots: BlastScorchSlot[] = [];
  private blastScorchCursor = 0;
  private readonly stampedScorchExplosionIds = new Set<number>();
  private gooSprites!: SpriteBatch;
  private sparkSprites!: SpriteBatch;
  private groundSplats!: DecalBatch;
  private readonly slamCracks: SlamCrack[] = [];
  private slamCrackCursor = 0;
  private readonly spriteLighting: SpriteLighting = {
    directionToGround: new Vector3(-0.42, -0.78, 0.46),
    lightColor: new Color3(1.6, 1.8, 1.9),
    skyColor: new Color3(0.3, 0.4, 0.42),
    groundColor: new Color3(0.1, 0.12, 0.14),
  };
  private contactShadowBatchMesh!: Mesh;
  private readonly contactShadowMatrices = new Float32Array(MAX_CONTACT_SHADOWS * 16);
  private contactShadowCursor = 0;
  private contactShadowActiveCount = 0;
  private readonly contactShadowQuatScratch = new Quaternion();
  private readonly acidPuddleSlots: AcidPuddleSlot[] = [];
  private readonly rangeTargetRigs: RangeTargetRig[] = [];
  private readonly rangeTargetFallbackMaterials: StandardMaterial[] = [];
  private rangeTargetsVisible: boolean | null = null;
  private readonly rangeSparkHitColor = Color3.FromHexString("#FFB833");
  private readonly rangeSparkHeadColor = Color3.FromHexString("#FFF6CC");
  private readonly fortificationRigs: FortificationRig[] = [];
  /** Which rig draws each slot, and the slot kinds that choice was made for. */
  private readonly fortRigBySlot: (FortificationRig | undefined)[] = [];
  private readonly fortSlotKinds: (FortificationKind | undefined)[] = [];
  private readonly fortBarbedWireFallbackMaterials: StandardMaterial[] = [];
  private readonly fortShockCoilFallbackMaterials: StandardMaterial[] = [];
  private readonly fortAutoTurretFallbackMaterials: StandardMaterial[] = [];
  private readonly fortFloodlightFallbackMaterials: StandardMaterial[] = [];
  private fortHoloReadyMat: StandardMaterial | null = null;
  private fortHoloLockedMat: StandardMaterial | null = null;
  private fortHoloCyanBodyMat: StandardMaterial | null = null;
  private fortHoloCyanWireMat: StandardMaterial | null = null;
  private readonly fortCostBadgeTextures = new Map<number, DynamicTexture>();
  private readonly fortCostBadgeMaterials = new Map<number, StandardMaterial>();
  private readonly squadmateRigs: SquadmateRig[] = [];
  private readonly commandoModelBindings = new Map<CommandoModelId, SquadmateModelBinding>();
  private readonly squadmateFallbackMaterials: StandardMaterial[] = [];
  private squadmateDownedRingMat: StandardMaterial | null = null;
  private squadmateReviveBeamMat: StandardMaterial | null = null;
  private sludgeSeedRig: SludgeSeedRig | null = null;
  private tacticalPingRig: TacticalPingRig | null = null;
  private readonly roamerClothVariantMats: StandardMaterial[] = [];
  private readonly roamerClothVariantTextures: DynamicTexture[] = [];
  private readonly roamerVariantTemplates: Mesh[] = [];
  private readonly roamerVariantInstances: InstancedMesh[] = [];
  private readonly zombieRoamerFallbackMats: StandardMaterial[] = [];
  private readonly usedCommandoScratch = new Set<CommandoModelId>();

  // Zero-allocation scratch math objects
  private readonly scratchDir = new Vector3();
  private readonly scratchRight = new Vector3();
  private readonly scratchUp = new Vector3();
  private readonly scratchVel = new Vector3();
  private readonly scratchCamForward = new Vector3(0, 0, 1);
  private readonly scratchQuat = new Quaternion();
  private readonly scratchNormal = { x: 0, y: 1, z: 0 };
  private readonly scratchNormalVec = new Vector3(0, 1, 0);
  private readonly scratchTiltQuat = new Quaternion();
  private readonly scratchYawQuat = new Quaternion();

  private shaderWarmupActive = false;
  private warmupBeforeRenderObs: Observer<Scene> | null = null;
  private readonly warmupAlwaysActiveMeshes: Array<{
    readonly mesh: AbstractMesh;
    readonly prev: boolean;
  }> = [];
  private readonly warmupVmNodeStates: Array<{
    readonly node: TransformNode | AbstractMesh;
    readonly prevEnabled: boolean;
  }> = [];
  private lastWorldRevision = -1;
  private initialized = false;
  private disposed = false;

  constructor(
    scene: Scene,
    catalog: ToxicModelCatalog,
    options: ToxicEntitiesRendererOptions = {},
  ) {
    this.scene = scene;
    this.catalog = catalog;
    this.shadowCasterRegistrar = options.shadowCasterRegistrar ?? null;

    this.entitiesRoot = new TransformNode("toxic-entities-root", scene);
    this.ownedNodes.push(this.entitiesRoot);

    if (options.deferBuild) {
      return;
    }

    this.initializeBaseRigs();
    this.rebuildFromModels();
  }

  public setShadowCasterRegistrar(registrar: ShadowCasterRegistrar | null): void {
    if (this.disposed || this.shadowCasterRegistrar === registrar) {
      return;
    }
    if (this.initialized && this.shadowCasterRegistrar) {
      this.unregisterAllShadowCasters();
    }
    this.shadowCasterRegistrar = registrar;
    if (this.initialized && registrar) {
      this.registerAllShadowCasters();
    }
  }

  private excludeFromGlowLayers(mesh: Mesh): void {
    const layers = this.scene.effectLayers;
    for (let i = 0; i < layers.length; i += 1) {
      const layer = layers[i];
      if (
        layer &&
        "addExcludedMesh" in layer &&
        typeof (layer as { addExcludedMesh?: unknown }).addExcludedMesh === "function"
      ) {
        (layer as { addExcludedMesh: (target: Mesh) => void }).addExcludedMesh(mesh);
      }
    }
  }

  private createHeadlightBeamTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const width = 64;
    const height = 128;
    const tex = new DynamicTexture("toxic-tex-headlight-beam", { width, height }, this.scene, true);
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, width, height);
    const data = img.data;
    let offset = 0;
    for (let y = 0; y < height; y += 1) {
      // DynamicTexture update(true) flips canvas Y: y=0 -> uv.v=1 (far wide cone end, MUST be 0!),
      // y=height-1 -> uv.v=0 (near lens end). Smooth feathered falloff prevents hard rectangular ground pools!
      const v = 1 - (y + 0.5) / height;
      const nearRamp = v < 0.1 ? (v / 0.1) * (v / 0.1) * (3 - 2 * (v / 0.1)) : 1;
      const farT = Math.max(0, Math.min(1, (0.94 - v) / 0.84));
      const distFade = farT * farT * farT;
      const baseAlpha = nearRamp * distFade;
      for (let x = 0; x < width; x += 1) {
        const u = (x + 0.5) / width;
        // Soft circumferential beam modulation so silhouette edges dissolve organically
        const softBeam = 0.78 + 0.22 * Math.sin(u * Math.PI * 2);
        const alphaByte = Math.max(0, Math.min(255, Math.round(baseAlpha * softBeam * 255)));
        data[offset] = 255;
        data[offset + 1] = 255;
        data[offset + 2] = 255;
        data[offset + 3] = alphaByte;
        offset += 4;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.update(true);
    tex.hasAlpha = true;
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    return tex;
  }

  private createFloodlightBeamTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const width = 64;
    const height = 128;
    const tex = new DynamicTexture(
      "toxic-tex-fort-floodlight-beam",
      { width, height },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, width, height);
    const data = img.data;
    let offset = 0;
    for (let y = 0; y < height; y += 1) {
      // DynamicTexture update(true) flips canvas Y: y=0 -> uv.v=1 (narrow diameterTop lamp end),
      // y=height-1 -> uv.v=0 (wide diameterBottom ground end).
      const t = y / (height - 1);
      const nearRamp = t < 0.06 ? t / 0.06 : 1;
      const farFade = Math.pow(Math.max(0, 1 - t), 1.9);
      for (let x = 0; x < width; x += 1) {
        const u = x / width;
        const shaft =
          0.8 +
          0.12 * Math.sin(u * Math.PI * 6 + t * 1.4) +
          0.08 * Math.cos(u * Math.PI * 10 - t * 2.0);
        const alphaByte = Math.max(0, Math.min(255, Math.round(nearRamp * farFade * shaft * 255)));
        data[offset] = 255;
        data[offset + 1] = 255;
        data[offset + 2] = 255;
        data[offset + 3] = alphaByte;
        offset += 4;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.hasAlpha = true;
    tex.getAlphaFromRGB = false;
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.update(true);
    return tex;
  }

  private createFloodlightGroundTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 128;
    const invHalf = 1 / (size * 0.5);
    const tex = new DynamicTexture(
      "toxic-tex-fort-floodlight-ground",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;
    let offset = 0;
    for (let y = 0; y < size; y += 1) {
      const ny = (y + 0.5) * invHalf - 1;
      for (let x = 0; x < size; x += 1) {
        const nx = (x + 0.5) * invHalf - 1;
        const r = Math.hypot(nx, ny);
        if (r >= 0.99) {
          data[offset] = 0;
          data[offset + 1] = 0;
          data[offset + 2] = 0;
          data[offset + 3] = 0;
          offset += 4;
          continue;
        }
        const innerGlow = Math.exp(-r * r * 3.0) * 0.62;
        const midPool = Math.pow(Math.max(0, 1 - r / 0.96), 1.35) * 0.44;
        const outerRing = Math.exp(-Math.pow((r - 0.935) / 0.026, 2)) * 0.95;
        const softRimGlow = Math.exp(-Math.pow((r - 0.925) / 0.065, 2)) * 0.24;
        const alpha = Math.max(0, Math.min(1, innerGlow + midPool + outerRing + softRimGlow));
        data[offset] = 255;
        data[offset + 1] = 255;
        data[offset + 2] = 255;
        data[offset + 3] = Math.round(alpha * 255);
        offset += 4;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.hasAlpha = true;
    tex.getAlphaFromRGB = false;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.update(true);
    return tex;
  }

  private createExplosionCoreTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 96;
    const half = size * 0.5;
    const tex = new DynamicTexture(
      "toxic-tex-explosion-core",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    ctx.clearRect(0, 0, size, size);
    const grad = ctx.createRadialGradient(half, half, 2, half, half, half);
    grad.addColorStop(0, "rgba(255, 255, 255, 1)");
    grad.addColorStop(0.28, "rgba(255, 255, 255, 0.85)");
    grad.addColorStop(0.62, "rgba(255, 255, 255, 0.25)");
    grad.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    tex.update(true);
    tex.hasAlpha = true;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    return tex;
  }

  private createExplosionRingTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 128;
    const invHalf = 1 / (size * 0.5);
    const tex = new DynamicTexture(
      "toxic-tex-explosion-ring",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;
    let offset = 0;
    for (let y = 0; y < size; y += 1) {
      const ny = (y + 0.5) * invHalf - 1;
      for (let x = 0; x < size; x += 1) {
        const nx = (x + 0.5) * invHalf - 1;
        const r = Math.hypot(nx, ny);
        if (r >= 0.98) {
          data[offset] = 0;
          data[offset + 1] = 0;
          data[offset + 2] = 0;
          data[offset + 3] = 0;
          offset += 4;
          continue;
        }
        // Thin feathered ground shockwave shimmer ring + very soft scorch center
        const ringBand = Math.exp(-Math.pow((r - 0.78) / 0.085, 2));
        const innerScorch = Math.max(0, 1 - r / 0.65) * 0.22;
        const alpha = Math.max(
          0,
          Math.min(1, (ringBand * 0.88 + innerScorch) * (1 - Math.max(0, (r - 0.88) / 0.1))),
        );
        data[offset] = 255;
        data[offset + 1] = 255;
        data[offset + 2] = 255;
        data[offset + 3] = Math.round(alpha * 255);
        offset += 4;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.update(true);
    tex.hasAlpha = true;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    return tex;
  }

  private createSludgeBoilTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 128;
    const invHalf = 1 / (size * 0.5);
    const tex = new DynamicTexture(
      "toxic-tex-sludge-boil",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;
    let offset = 0;
    for (let y = 0; y < size; y += 1) {
      const ny = (y + 0.5) * invHalf - 1;
      for (let x = 0; x < size; x += 1) {
        const nx = (x + 0.5) * invHalf - 1;
        const r = Math.hypot(nx, ny);
        if (r >= 0.96) {
          data[offset] = 0;
          data[offset + 1] = 0;
          data[offset + 2] = 0;
          data[offset + 3] = 0;
          offset += 4;
          continue;
        }
        const ang = Math.atan2(ny, nx);
        const ripple = Math.sin(ang * 5 + r * 9) * 0.06 + Math.cos(ang * 3 - r * 6) * 0.04;
        const effR = Math.max(0, r + ripple);
        const puddleMask = Math.max(0, Math.min(1, (0.94 - effR) / 0.22));
        // Glossy obsidian tar core + glowing arterial crimson fissure ring + outer cool ripple
        const crimsonRing = Math.exp(-Math.pow((effR - 0.56) / 0.11, 2));
        const innerFissure =
          Math.exp(-Math.pow((effR - 0.28) / 0.075, 2)) * (0.55 + 0.45 * Math.sin(ang * 6 + 0.8));
        const crimsonGlow = Math.min(1, crimsonRing * 0.95 + innerFissure * 0.65);
        const outerSheen = Math.exp(-Math.pow((effR - 0.78) / 0.07, 2)) * 0.45;
        const red = Math.round(16 + crimsonGlow * 224 + outerSheen * 46);
        const green = Math.round(14 + crimsonGlow * 22 + outerSheen * 68);
        const blue = Math.round(18 + crimsonGlow * 28 + outerSheen * 82);
        const alpha = Math.max(0, Math.min(1, puddleMask * 0.95));
        data[offset] = Math.min(255, red);
        data[offset + 1] = Math.min(255, green);
        data[offset + 2] = Math.min(255, blue);
        data[offset + 3] = Math.round(alpha * 255);
        offset += 4;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.update(true);
    tex.hasAlpha = true;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    return tex;
  }

  private createBarricadeHexTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 128;
    const tex = new DynamicTexture(
      "toxic-tex-barricade-hex",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;
    const s3 = Math.sqrt(3);
    let offset = 0;
    for (let y = 0; y < size; y += 1) {
      const v = (y + 0.5) / size;
      // Soft vertical fade at bottom & crown of shield dome
      const vertFade = Math.min(1, v / 0.14) * Math.min(1, (1 - v) / 0.18);
      for (let x = 0; x < size; x += 1) {
        const u = (x + 0.5) / size;
        // Periodic hexagonal grid distance
        const px = u * 8;
        const py = v * 6;
        const q = (2 / 3) * px;
        const r = (-1 / 3) * px + (s3 / 3) * py;
        const rq = Math.round(q);
        const rr = Math.round(r);
        const rs = Math.round(-q - r);
        const dq = Math.abs(rq - q);
        const dr = Math.abs(rr - r);
        const ds = Math.abs(rs - (-q - r));
        let fq = rq;
        let fr = rr;
        if (dq > dr && dq > ds) {
          fq = -rr - rs;
        } else if (dr > ds) {
          fr = -rq - rs;
        }
        const cx = 1.5 * fq;
        const cy = s3 * (fr + fq * 0.5);
        const dx = Math.abs(px - cx);
        const dy = Math.abs(py - cy);
        const hexDist = Math.max(dx * 0.866025 + dy * 0.5, dy);
        const edge = Math.max(0, Math.min(1, (hexDist - 0.66) / 0.17));
        const scan = 0.78 + 0.22 * Math.sin(v * Math.PI * 10);
        const fill = 0.18 + edge * 0.82;
        const alpha = Math.max(0, Math.min(1, fill * vertFade * scan));
        // Saturated electric cobalt interior transitioning to vivid cyan hex lattice walls
        const rCol = Math.round(14 + edge * 54);
        const gCol = Math.round(88 + edge * 144);
        const bCol = Math.round(212 + edge * 43);
        data[offset] = Math.min(255, rCol);
        data[offset + 1] = Math.min(255, gCol);
        data[offset + 2] = Math.min(255, bCol);
        data[offset + 3] = Math.round(alpha * 255);
        offset += 4;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.update(true);
    tex.hasAlpha = true;
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    return tex;
  }

  private createTireTrackTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 128;
    const tex = new DynamicTexture(
      "toxic-tex-tire-tracks",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;
    let offset = 0;
    for (let y = 0; y < size; y += 1) {
      const v = (y + 0.5) / size;
      const endFade = Math.min(1, v / 0.18) * Math.min(1, (1 - v) / 0.18);
      for (let x = 0; x < size; x += 1) {
        const u = (x + 0.5) / size;
        // Dual left/right off-road tire ruts at u in [0.04..0.28] and [0.72..0.96]
        const leftDist = Math.abs(u - 0.16) / 0.12;
        const rightDist = Math.abs(u - 0.84) / 0.12;
        const laneDist = Math.min(leftDist, rightDist);
        if (laneDist >= 1) {
          data[offset] = 0;
          data[offset + 1] = 0;
          data[offset + 2] = 0;
          data[offset + 3] = 0;
          offset += 4;
          continue;
        }
        const laneEdge = Math.max(0, Math.min(1, (1 - laneDist) / 0.26));
        const chevron = Math.sin((v * 8 + laneDist * 0.75) * Math.PI * 2);
        const lug = chevron > -0.1 ? 1 : 0.22;
        const wetRim = laneDist > 0.68 ? 1 : 0;
        // High-contrast recessed dark mud grooves framed by glistening wet silt lug rims
        const baseR = Math.round(12 + lug * 44 + wetRim * 46);
        const baseG = Math.round(10 + lug * 36 + wetRim * 40);
        const baseB = Math.round(8 + lug * 28 + wetRim * 34);
        const alpha = Math.max(0, Math.min(1, laneEdge * endFade * (0.72 + lug * 0.26)));
        data[offset] = Math.min(255, baseR);
        data[offset + 1] = Math.min(255, baseG);
        data[offset + 2] = Math.min(255, baseB);
        data[offset + 3] = Math.round(alpha * 255);
        offset += 4;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.update(true);
    tex.hasAlpha = true;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    return tex;
  }

  private createChargeLaneTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const width = 64;
    const height = 128;
    const tex = new DynamicTexture(
      "toxic-tex-boss-charge-lane",
      { width, height },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, width, height);
    const data = img.data;
    let offset = 0;
    for (let y = 0; y < height; y += 1) {
      const v = 1 - (y + 0.5) / height;
      for (let x = 0; x < width; x += 1) {
        const nx = ((x + 0.5) / width) * 2 - 1;
        const absX = Math.abs(nx);
        if (absX >= 0.98) {
          data[offset] = 0;
          data[offset + 1] = 0;
          data[offset + 2] = 0;
          data[offset + 3] = 0;
          offset += 4;
          continue;
        }
        const rail = Math.exp(-Math.pow((absX - 0.87) / 0.06, 2));
        // Forward-pointing directional crimson-amber chevrons sweeping along +v (boss -> target)
        const chevPhase = (v * 5 + absX * 0.65 + 4) % 1;
        const chevron =
          absX < 0.78 && chevPhase > 0.22 && chevPhase < 0.54
            ? Math.sin(((chevPhase - 0.22) / 0.32) * Math.PI)
            : 0;
        const baseFill = absX < 0.84 ? 0.08 : 0;
        const intensity = Math.min(1, rail * 0.98 + chevron * 0.92 + baseFill);
        const alpha = Math.max(0, Math.min(1, intensity));
        const hot = Math.min(1, rail * 0.45 + chevron * 0.85);
        data[offset] = 255;
        data[offset + 1] = Math.round(28 + hot * 158);
        data[offset + 2] = Math.round(18 + hot * 40);
        data[offset + 3] = Math.round(alpha * 255);
        offset += 4;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.update(true);
    tex.hasAlpha = true;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    return tex;
  }

  private createMedicDomeTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 128;
    const tex = new DynamicTexture(
      "toxic-tex-medic-dome",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;
    let offset = 0;
    for (let y = 0; y < size; y += 1) {
      const v = (y + 0.5) / size;
      // Brighter rim near base & shimmering translucent crown
      const rimBand = Math.exp(-Math.pow((v - 0.84) / 0.14, 2));
      const domeBody = 0.26 + 0.42 * Math.sin(v * Math.PI);
      for (let x = 0; x < size; x += 1) {
        const u = (x + 0.5) / size;
        const wave = 0.5 + 0.5 * Math.sin(u * Math.PI * 12 + v * 10);
        const hexSpark = Math.pow(0.5 + 0.5 * Math.cos(u * Math.PI * 20 - v * 14), 4) * 0.45;
        const alpha = Math.max(
          0,
          Math.min(1, (domeBody + rimBand * 0.58 + hexSpark) * (0.68 + wave * 0.32)),
        );
        // Iridescent golden-amber core with subtle emerald rim shimmer
        const emeraldHint = wave * 0.28;
        data[offset] = Math.round(255 * (1 - emeraldHint * 0.35));
        data[offset + 1] = Math.round(206 + emeraldHint * 44);
        data[offset + 2] = Math.round(62 + emeraldHint * 82);
        data[offset + 3] = Math.round(alpha * 255);
        offset += 4;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.update(true);
    tex.hasAlpha = true;
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    return tex;
  }

  /**
   * 128×128 pre-colored roaring orange-amber-crimson vertical flame-tongue texture
   * (rendered with emissiveColor = Color3.Black() so tongues never clip to white!).
   */
  private createGroundFireFlameTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 128;
    const tex = new DynamicTexture(
      "toxic-tex-ground-fire-flame",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;
    let offset = 0;
    for (let y = 0; y < size; y += 1) {
      // h = 0 at base of flame quad, h = 1 at top tip
      const h = 1 - (y + 0.5) / size;
      const baseFade = Math.min(1, h / 0.12);
      const topFade = Math.max(0, Math.min(1, (0.98 - h) / 0.22));
      for (let x = 0; x < size; x += 1) {
        const nx = ((x + 0.5) / size) * 2 - 1;
        // 3 sinuous overlapping upward-licking flame tongues
        const sway1 = Math.sin(h * 7.5 + 0.4) * 0.14 * h;
        const sway2 = Math.cos(h * 9.2 - 1.1) * 0.12 * h;
        const sway3 = Math.sin(h * 11.0 + 2.2) * 0.1 * h;
        const wCenter = Math.max(0.06, (1 - h * 0.88) * 0.48);
        const wLeft = Math.max(0.05, (1 - h * 1.05) * 0.36);
        const wRight = Math.max(0.05, (1 - h * 1.02) * 0.34);
        const dCenter = Math.abs(nx - sway1) / wCenter;
        const dLeft = Math.abs(nx + 0.32 - sway2) / wLeft;
        const dRight = Math.abs(nx - 0.3 - sway3) / wRight;

        const tCenter = Math.max(0, 1 - dCenter * dCenter) * Math.max(0, 1 - h * 0.96);
        const tLeft = Math.max(0, 1 - dLeft * dLeft) * Math.max(0, 1 - h * 1.18);
        const tRight = Math.max(0, 1 - dRight * dRight) * Math.max(0, 1 - h * 1.14);
        const flickNoise =
          0.82 +
          0.18 * Math.sin((nx * 10 + h * 14) * Math.PI) * Math.cos((nx * 6 - h * 9) * Math.PI);
        const body = Math.min(1, Math.max(tCenter, Math.max(tLeft, tRight)) * flickNoise * 1.32);
        const edgeMask = Math.max(0, Math.min(1, (0.96 - Math.abs(nx)) / 0.12));
        const flameAlpha = Math.max(0, Math.min(1, body * baseFade * topFade * edgeMask));

        // Dark rolling charcoal soot-smoke envelope billowing behind & above the roaring orange flame core
        const smokeSwirl = Math.sin(h * 6.0 - nx * 4.5) * 0.16 * h;
        const smokeW = 0.56 + h * 0.36;
        const smokeDist = Math.abs(nx - smokeSwirl) / smokeW;
        const smokeRise = Math.max(0, Math.min(1, (h - 0.14) / 0.34));
        const smokeBillow =
          0.74 +
          0.26 *
            Math.sin((nx * 6.5 - h * 9.5) * Math.PI) *
            Math.cos((nx * 4.2 + h * 7.0) * Math.PI);
        const smokeBody =
          Math.max(0, 1 - smokeDist * smokeDist) * smokeRise * topFade * smokeBillow * edgeMask;
        const smokeAlpha = Math.max(0, Math.min(0.72, smokeBody * 0.78));

        const alpha = Math.max(flameAlpha, smokeAlpha);

        if (alpha <= 0.01) {
          data[offset] = 0;
          data[offset + 1] = 0;
          data[offset + 2] = 0;
          data[offset + 3] = 0;
          offset += 4;
          continue;
        }

        // Hot golden-yellow base core -> vibrant roaring orange mid -> deep crimson tips, framed by dark soot smoke
        const coreHeat = Math.max(0, Math.min(1, (body - 0.32) / 0.68)) * Math.max(0, 1 - h * 1.25);
        const midOrange = Math.max(0, Math.min(1, 1 - h * 0.85));
        const fr = 188 + midOrange * 67;
        const fg = 28 + midOrange * 98 + coreHeat * 102;
        const fb = 6 + coreHeat * 58;
        const sr = 26 + midOrange * 24;
        const sg = 22 + midOrange * 10;
        const sb = 24 + midOrange * 4;
        const fireWeight = Math.min(1, flameAlpha / Math.max(0.05, alpha));
        const fw = fireWeight * fireWeight;
        const r = Math.round(sr + (fr - sr) * fw);
        const g = Math.round(sg + (fg - sg) * fw);
        const b = Math.round(sb + (fb - sb) * fw);
        data[offset] = Math.min(255, r);
        data[offset + 1] = Math.min(255, g);
        data[offset + 2] = Math.min(255, b);
        data[offset + 3] = Math.round(alpha * 255);
        offset += 4;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.update(true);
    tex.hasAlpha = true;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    return tex;
  }

  /**
   * 128×128 stenciled ground-flush tactical blueprint decal for unbuilt Helipad Fortification pads:
   * chamfered corner brackets, dashed inner border, and subtle central reticle (zero solid box posts!).
   */
  private createFortHoloPadTexture(
    name: string,
    accentRgb: readonly [number, number, number],
  ): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 128;
    const tex = new DynamicTexture(name, { width: size, height: size }, this.scene, true);
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;
    const [ar, ag, ab] = accentRgb;
    let offset = 0;
    for (let y = 0; y < size; y += 1) {
      const ny = ((y + 0.5) / size) * 2 - 1;
      const ay = Math.abs(ny);
      for (let x = 0; x < size; x += 1) {
        const nx = ((x + 0.5) / size) * 2 - 1;
        const ax = Math.abs(nx);
        const boxD = Math.max(ax, ay);
        const chamferD = ax + ay;
        const r = Math.hypot(nx, ny);

        // Hard outer chamfered octagon clip (no harsh square edges)
        if (boxD > 0.94 || chamferD > 1.56) {
          data[offset] = 0;
          data[offset + 1] = 0;
          data[offset + 2] = 0;
          data[offset + 3] = 0;
          offset += 4;
          continue;
        }

        // Bold chamfered outer corner brackets (L-shaped corners + 45° beveled miter)
        const inCornerZone = ax > 0.52 && ay > 0.52;
        const onOuterEdge =
          (boxD >= 0.84 && boxD <= 0.93 && chamferD <= 1.55) ||
          (chamferD >= 1.44 && chamferD <= 1.55 && boxD <= 0.93);
        const cornerBracket = inCornerZone && onOuterEdge ? 0.94 : 0;

        // Crisp dashed inner blueprint perimeter frame
        const onInnerFrame = boxD >= 0.67 && boxD <= 0.72 && chamferD <= 1.32;
        const dashCoord = ax > ay ? (ny + 1) * 9 : (nx + 1) * 9;
        const innerDash = onInnerFrame && dashCoord % 1 < 0.58 ? 0.72 : 0;

        // Subtle inner dashed reticle circle + center tactical crosshair ticks
        const ang = Math.atan2(ny, nx);
        const circDash = ((ang + Math.PI) / (Math.PI * 2)) * 16;
        const onCircle = Math.abs(r - 0.38) < 0.025 && circDash % 1 < 0.55 ? 0.58 : 0;
        const onCross =
          (ay < 0.022 && ax > 0.14 && ax < 0.3) || (ax < 0.022 && ay > 0.14 && ay < 0.3) ? 0.62 : 0;
        const centerDot = r < 0.055 ? 0.7 : 0;

        // Faint blueprint tint inside inner frame
        const innerFill = boxD < 0.67 && chamferD < 1.24 ? 0.085 : 0;

        const alpha = Math.max(
          innerFill,
          Math.max(
            cornerBracket,
            Math.max(innerDash, Math.max(onCircle, Math.max(onCross, centerDot))),
          ),
        );
        if (alpha <= 0.005) {
          data[offset] = 0;
          data[offset + 1] = 0;
          data[offset + 2] = 0;
          data[offset + 3] = 0;
        } else {
          const boost = cornerBracket > 0 ? 1.12 : 1.0;
          data[offset] = Math.min(255, Math.round(ar * boost));
          data[offset + 1] = Math.min(255, Math.round(ag * boost));
          data[offset + 2] = Math.min(255, Math.round(ab * boost));
          data[offset + 3] = Math.min(255, Math.round(alpha * 255));
        }
        offset += 4;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.update(true);
    tex.hasAlpha = true;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    return tex;
  }

  /**
   * 96×96 bubbling lime-chartreuse acid-boil & caustic fume sprite (replaces bare 14-seg torus).
   */
  private createAcidBoilTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 96;
    const invHalf = 1 / (size * 0.5);
    const tex = new DynamicTexture(
      "toxic-tex-acid-boil",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;
    const bubbles: readonly [number, number, number][] = [
      [0.0, 0.06, 0.24],
      [-0.36, -0.18, 0.17],
      [0.34, -0.14, 0.16],
      [-0.18, 0.36, 0.14],
      [0.24, 0.32, 0.15],
    ];
    let offset = 0;
    for (let y = 0; y < size; y += 1) {
      const ny = (y + 0.5) * invHalf - 1;
      for (let x = 0; x < size; x += 1) {
        const nx = (x + 0.5) * invHalf - 1;
        const r = Math.hypot(nx, ny);
        if (r >= 0.96) {
          data[offset] = 0;
          data[offset + 1] = 0;
          data[offset + 2] = 0;
          data[offset + 3] = 0;
          offset += 4;
          continue;
        }
        const edgeFade = Math.max(0, Math.min(1, (0.94 - r) / 0.24));
        const vapor = Math.exp(-r * r * 2.4) * 0.34;
        const outerRing = Math.exp(-Math.pow((r - 0.64) / 0.11, 2)) * 0.55;
        let bubbleRim = 0;
        let bubbleFill = 0;
        for (let b = 0; b < bubbles.length; b += 1) {
          const bub = bubbles[b];
          if (!bub) continue;
          const d = Math.hypot(nx - bub[0], ny - bub[1]);
          const rim = Math.exp(-Math.pow((d - bub[2]) / 0.042, 2));
          const fill = d < bub[2] ? (1 - d / bub[2]) * 0.38 : 0;
          if (rim > bubbleRim) bubbleRim = rim;
          if (fill > bubbleFill) bubbleFill = fill;
        }
        const alpha = Math.max(
          0,
          Math.min(1, (vapor + outerRing + bubbleRim * 0.88 + bubbleFill) * edgeFade),
        );
        const hot = Math.min(1, bubbleRim * 0.9 + outerRing * 0.35);
        data[offset] = Math.min(255, Math.round(92 + hot * 124));
        data[offset + 1] = Math.min(255, Math.round(218 + hot * 37));
        data[offset + 2] = Math.min(255, Math.round(32 + hot * 96));
        data[offset + 3] = Math.round(alpha * 255);
        offset += 4;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.update(true);
    tex.hasAlpha = true;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    return tex;
  }

  /**
   * 96×96 white-on-alpha 8-ray metallic ricochet spark starburst for Firing Range target hits.
   */
  private createRangeSparkTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 96;
    const invHalf = 1 / (size * 0.5);
    const tex = new DynamicTexture(
      "toxic-tex-range-spark",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;
    let offset = 0;
    for (let y = 0; y < size; y += 1) {
      const ny = (y + 0.5) * invHalf - 1;
      for (let x = 0; x < size; x += 1) {
        const nx = (x + 0.5) * invHalf - 1;
        const r = Math.hypot(nx, ny);
        if (r >= 0.96) {
          data[offset] = 0;
          data[offset + 1] = 0;
          data[offset + 2] = 0;
          data[offset + 3] = 0;
          offset += 4;
          continue;
        }
        const ang = Math.atan2(ny, nx);
        const majorRays = Math.pow(Math.abs(Math.cos(ang * 2)), 14) * Math.max(0, 1 - r * 1.05);
        const minorRays =
          Math.pow(Math.abs(Math.cos(ang * 2 + Math.PI * 0.5)), 18) *
          0.75 *
          Math.max(0, 1 - r * 1.25);
        const core = Math.exp(-r * r * 18) * 1.0;
        const halo = Math.exp(-r * r * 5.2) * 0.35;
        const alpha = Math.max(0, Math.min(1, core + halo + majorRays * 0.95 + minorRays));
        data[offset] = 255;
        data[offset + 1] = 255;
        data[offset + 2] = 255;
        data[offset + 3] = Math.round(alpha * 255);
        offset += 4;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.update(true);
    tex.hasAlpha = true;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    return tex;
  }

  private createLightningTendrilProto(): Mesh {
    const mat = this.makeEmissiveMat("lightning-tendril-mat", "#3EE6FF", {
      alpha: 0.94,
      backFaceCulling: false,
      freeze: false,
    });
    mat.alphaMode = Constants.ALPHA_ADD;
    mat.disableDepthWrite = true;
    mat.maxSimultaneousLights = 0;
    mat.freeze();

    // 5-segment jagged bolt spanning y in [-0.5, +0.5] centered at origin (1 instanced draw call for ALL lightning!)
    const segs: Mesh[] = [];
    const pts: readonly [number, number, number][] = [
      [0, -0.5, 0],
      [0.085, -0.28, 0.04],
      [-0.075, -0.05, -0.045],
      [0.095, 0.18, 0.035],
      [-0.06, 0.36, -0.03],
      [0, 0.5, 0],
    ];
    for (let i = 0; i < pts.length - 1; i += 1) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      if (!p0 || !p1) continue;
      const dx = p1[0] - p0[0];
      const dy = p1[1] - p0[1];
      const dz = p1[2] - p0[2];
      const len = Math.hypot(dx, dy, dz);
      const seg = CreateBox(
        `lightning-seg-${String(i)}`,
        { width: 0.032, height: len + 0.015, depth: 0.032 },
        this.scene,
      );
      seg.position.set((p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5, (p0[2] + p1[2]) * 0.5);
      const dir = new Vector3(dx / len, dy / len, dz / len);
      seg.rotationQuaternion = Quaternion.FromUnitVectorsToRef(UP_AXIS, dir, new Quaternion());
      seg.computeWorldMatrix(true);
      segs.push(seg);
    }
    // Small side fork branch midway up the bolt
    const fork = CreateBox(
      "lightning-fork",
      { width: 0.022, height: 0.24, depth: 0.022 },
      this.scene,
    );
    fork.position.set(0.12, 0.14, -0.04);
    fork.rotation.set(-0.28, 0, -0.62);
    fork.computeWorldMatrix(true);
    segs.push(fork);

    const fallbackSeg = segs[0] ?? fork;
    const merged = Mesh.MergeMeshes(segs, true, true, undefined, false, false) ?? fallbackSeg;
    merged.name = "lightning-tendril-proto";
    merged.material = mat;
    merged.isVisible = false;
    merged.isPickable = false;
    includeMeshInGlow(this.scene, merged);
    this.ownedMeshes.push(merged);
    return merged;
  }

  private registerMeshListShadowCasters(meshes: readonly AbstractMesh[]): void {
    const reg = this.shadowCasterRegistrar;
    if (!reg) {
      return;
    }
    for (let i = 0; i < meshes.length; i += 1) {
      const m = meshes[i];
      if (m) {
        reg.registerShadowCaster(m, false);
      }
    }
  }

  private unregisterMeshListShadowCasters(meshes: readonly AbstractMesh[]): void {
    const reg = this.shadowCasterRegistrar;
    if (!reg) {
      return;
    }
    for (let i = 0; i < meshes.length; i += 1) {
      const m = meshes[i];
      if (m) {
        reg.unregisterShadowCaster(m, false);
      }
    }
  }

  private registerHeroShadowCasters(root: TransformNode, mainHullOnly = false): void {
    const reg = this.shadowCasterRegistrar;
    if (!reg) {
      return;
    }
    const meshes = root.getChildMeshes(false);
    let registeredAny = false;
    let largestChild: AbstractMesh | null = null;
    let largestIndices = -1;

    for (let i = 0; i < meshes.length; i += 1) {
      const child = meshes[i];
      if (!child) continue;
      if (HERO_SHADOW_EXCLUDE_RE.test(child.name)) {
        continue;
      }
      const idxCount = child.getTotalIndices();
      if (idxCount > largestIndices) {
        largestIndices = idxCount;
        largestChild = child;
      }
      if (mainHullOnly) {
        continue;
      }
      if (idxCount > 0 && idxCount < HERO_SHADOW_MIN_INDICES) {
        continue;
      }
      reg.registerShadowCaster(child, false);
      registeredAny = true;
    }
    if ((!registeredAny || mainHullOnly) && largestChild) {
      reg.registerShadowCaster(largestChild, false);
    }
  }

  private unregisterHeroShadowCasters(root: TransformNode): void {
    const reg = this.shadowCasterRegistrar;
    if (!reg) {
      return;
    }
    const meshes = root.getChildMeshes(false);
    for (let i = 0; i < meshes.length; i += 1) {
      const child = meshes[i];
      if (child) {
        reg.unregisterShadowCaster(child, false);
      }
    }
  }

  private registerAllShadowCasters(): void {
    const reg = this.shadowCasterRegistrar;
    if (!reg || !this.initialized) {
      return;
    }
    // Hero-only shadow casters: Main vehicle hull silhouette ONLY (no StrobeBar/wheels/trim/turret parts),
    // Slob Boss body, and built fortifications (skip zombies, drone, range targets, ammo box, small parts!)
    if (this.maverickInstance) {
      this.registerHeroShadowCasters(this.maverickInstance.root, true);
    } else {
      for (const fb of this.maverickFallbacks) {
        if (fb.name.includes("hull") || fb.name.includes("body")) {
          reg.registerShadowCaster(fb, false);
          break;
        }
      }
    }
    if (this.thunderInstance) {
      this.registerHeroShadowCasters(this.thunderInstance.root, true);
    } else {
      for (const fb of this.thunderFallbacks) {
        if (fb.name.includes("hull")) {
          reg.registerShadowCaster(fb, false);
          break;
        }
      }
    }
    if (this.ambulanceInstance) {
      this.registerHeroShadowCasters(this.ambulanceInstance.root, true);
    } else {
      for (const fb of this.ambulanceFallbacks) {
        if (fb.name.includes("box")) {
          reg.registerShadowCaster(fb, false);
          break;
        }
      }
    }

    // Slob Boss main body
    if (this.bossInstance) {
      this.registerHeroShadowCasters(this.bossInstance.root);
    } else {
      for (const fb of this.bossFallbacks) {
        if (!HERO_SHADOW_EXCLUDE_RE.test(fb.name)) {
          reg.registerShadowCaster(fb, false);
        }
      }
    }

    // Fortification built structures
    for (let i = 0; i < this.fortificationRigs.length; i += 1) {
      const fort = this.fortificationRigs[i];
      if (!fort) continue;
      if (fort.usingModel && fort.modelInstance && fort.kind !== "barbed-wire") {
        this.registerHeroShadowCasters(fort.modelInstance.root, true);
      } else {
        this.registerMeshListShadowCasters(fort.shadowMeshes);
      }
      for (const [kind, alt] of fort.altModels) {
        if (kind !== "barbed-wire") this.registerHeroShadowCasters(alt.instance.root, true);
      }
    }

    // AI Commando squadmates
    for (const binding of this.commandoModelBindings.values()) {
      this.registerHeroShadowCasters(binding.root, true);
    }
  }

  private unregisterAllShadowCasters(): void {
    const reg = this.shadowCasterRegistrar;
    if (!reg || !this.initialized) {
      return;
    }
    if (this.maverickInstance) {
      this.unregisterHeroShadowCasters(this.maverickInstance.root);
    }
    this.unregisterMeshListShadowCasters(this.maverickFallbacks);
    if (this.thunderInstance) {
      this.unregisterHeroShadowCasters(this.thunderInstance.root);
    }
    this.unregisterMeshListShadowCasters(this.thunderFallbacks);
    if (this.ambulanceInstance) {
      this.unregisterHeroShadowCasters(this.ambulanceInstance.root);
    }
    this.unregisterMeshListShadowCasters(this.ambulanceFallbacks);
    if (this.turretInstance) {
      this.unregisterHeroShadowCasters(this.turretInstance.root);
    }
    this.unregisterMeshListShadowCasters(this.turretFallbacks);

    if (this.bossInstance) {
      this.unregisterHeroShadowCasters(this.bossInstance.root);
    }
    this.unregisterMeshListShadowCasters(this.bossFallbacks);

    for (let i = 0; i < this.fortificationRigs.length; i += 1) {
      const fort = this.fortificationRigs[i];
      if (!fort) continue;
      if (fort.modelInstance) {
        this.unregisterHeroShadowCasters(fort.modelInstance.root);
      }
      for (const alt of fort.altModels.values()) {
        this.unregisterHeroShadowCasters(alt.instance.root);
      }
      this.unregisterMeshListShadowCasters(fort.shadowMeshes);
    }

    for (const binding of this.commandoModelBindings.values()) {
      this.unregisterHeroShadowCasters(binding.root);
    }
  }

  initializeBaseRigs(goreTextures?: GoreTexturePack): void {
    if (this.disposed || this.initialized) {
      return;
    }
    this.initialized = true;
    const scene = this.scene;

    this.goreTextures = goreTextures ?? createGoreTexturePack(scene);
    this.headlightBeamTex = this.createHeadlightBeamTexture();
    this.floodlightBeamTex = this.createFloodlightBeamTexture();
    this.floodlightGroundTex = this.createFloodlightGroundTexture();
    this.explosionCoreTex = this.createExplosionCoreTexture();
    this.explosionRingTex = this.createExplosionRingTexture();
    this.sludgeBoilTex = this.createSludgeBoilTexture();
    this.barricadeHexTex = this.createBarricadeHexTexture();
    this.tireTrackTex = this.createTireTrackTexture();
    this.chargeLaneTex = this.createChargeLaneTexture();
    this.medicDomeTex = this.createMedicDomeTexture();
    this.groundFireFlameTex = this.createGroundFireFlameTexture();
    if (canCreateProceduralTexture(this.scene)) {
      this.fireFlipbookTex = generateFireFlipbook4x4Texture(this.scene);
      this.smokeFlipbookTex = generateSmokeFlipbook4x4Texture(this.scene);
    }
    this.fortHoloReadyTex = this.createFortHoloPadTexture(
      "toxic-tex-fort-holo-ready",
      [36, 184, 255],
    );
    this.fortHoloLockedTex = this.createFortHoloPadTexture(
      "toxic-tex-fort-holo-locked",
      [255, 210, 63],
    );
    this.acidBoilTex = this.createAcidBoilTexture();
    this.rangeSparkTex = this.createRangeSparkTexture();
    this.lightningTendrilProto = this.createLightningTendrilProto();

    const sharedSparkTex = this.goreTextures.sparkStreak ?? null;
    const expSparkMat = this.makeEmissiveMat("explosion-spark-mat", "#FFE68A", {
      alpha: 0.92,
      backFaceCulling: false,
      freeze: false,
    });
    expSparkMat.disableDepthWrite = true;
    expSparkMat.alphaMode = Constants.ALPHA_ADD;
    expSparkMat.maxSimultaneousLights = 0;
    if (sharedSparkTex) {
      expSparkMat.opacityTexture = sharedSparkTex;
    }
    expSparkMat.freeze();
    this.expSparkProto = this.createCrossedSparkProto("explosion-spark-proto", expSparkMat);

    // 1. Maverick 4x4 + Roof HMG + Headlights + Brake Blooms + Winch + EMP + Tire Tracks
    this.maverickRoot = new TransformNode("maverick-root", scene);
    this.maverickRoot.parent = this.entitiesRoot;
    this.ownedNodes.push(this.maverickRoot);

    this.maverickChassis = new TransformNode("maverick-chassis", scene);
    this.maverickChassis.parent = this.maverickRoot;
    this.ownedNodes.push(this.maverickChassis);

    this.maverickModelAnchor = new TransformNode("maverick-model-anchor", scene);
    this.maverickModelAnchor.parent = this.maverickChassis;
    this.ownedNodes.push(this.maverickModelAnchor);

    this.thunderModelAnchor = new TransformNode("vehicle-thunder-anchor", scene);
    this.thunderModelAnchor.parent = this.maverickChassis;
    this.thunderModelAnchor.setEnabled(false);
    this.ownedNodes.push(this.thunderModelAnchor);

    this.ambulanceModelAnchor = new TransformNode("vehicle-ambulance-anchor", scene);
    this.ambulanceModelAnchor.parent = this.maverickChassis;
    this.ambulanceModelAnchor.setEnabled(false);
    this.ownedNodes.push(this.ambulanceModelAnchor);

    this.cabFrameRoot = new TransformNode("vehicle-cab-frame-root", scene);
    this.cabFrameRoot.parent = this.maverickChassis;
    this.cabFrameRoot.setEnabled(false);
    this.ownedNodes.push(this.cabFrameRoot);

    this.buildMaverickFallbacks();
    this.buildFleetFallbacksAndVfx();

    // Rotating roof HMG turret assembly mounted cleanly on Maverick's cupola swivel ring
    // Procedural fallback disposed once UV-PBR maverick-hmg-turret.glb loads!
    const turretMergedMat = this.makeLitMat("maverick-turret-merged", "#FFFFFF", {
      specular: 0.42,
      maxLights: 4,
      bucket: this.turretFallbackMaterials,
    });

    this.turretYawNode = new TransformNode("maverick-turret-yaw", scene);
    this.turretYawNode.parent = this.maverickChassis;
    this.turretYawNode.position.set(0, 2.15, -0.1);
    this.ownedNodes.push(this.turretYawNode);

    const yawParts: Mesh[] = [];
    const turretRing = CreateCylinder(
      "maverick-turret-ring",
      { height: 0.14, diameter: 0.92, tessellation: 14 },
      scene,
    );
    bakeVertexColor(turretRing, "#262C33");
    turretRing.computeWorldMatrix(true);
    yawParts.push(turretRing);

    const turretShieldLower = CreateBox(
      "maverick-turret-shield-lower",
      { width: 0.78, height: 0.24, depth: 0.08 },
      scene,
    );
    turretShieldLower.position.set(0, 0.18, 0.37);
    turretShieldLower.rotation.x = -0.18;
    bakeVertexColor(turretShieldLower, "#3E482A");
    turretShieldLower.computeWorldMatrix(true);
    yawParts.push(turretShieldLower);

    const turretShieldBrow = CreateBox(
      "maverick-turret-shield-brow",
      { width: 0.76, height: 0.11, depth: 0.08 },
      scene,
    );
    turretShieldBrow.position.set(0, 0.43, 0.33);
    turretShieldBrow.rotation.x = -0.16;
    bakeVertexColor(turretShieldBrow, "#3E482A");
    turretShieldBrow.computeWorldMatrix(true);
    yawParts.push(turretShieldBrow);

    for (const sx of [-1, 1]) {
      const cheek = CreateBox(
        `maverick-turret-cheek-${String(sx)}`,
        { width: 0.28, height: 0.36, depth: 0.075 },
        scene,
      );
      cheek.position.set(sx * 0.46, 0.28, 0.25);
      cheek.rotation.set(-0.14, sx * 0.52, 0);
      bakeVertexColor(cheek, "#333D22");
      cheek.computeWorldMatrix(true);
      yawParts.push(cheek);
    }

    const mergedYaw = Mesh.MergeMeshes(yawParts, true, true, undefined, false, false);
    if (mergedYaw) {
      mergedYaw.name = "maverick-turret-yaw-mesh";
      mergedYaw.parent = this.turretYawNode;
      mergedYaw.material = turretMergedMat;
      mergedYaw.isPickable = false;
      this.turretFallbacks.push(mergedYaw);
    }

    this.turretPitchNode = new TransformNode("maverick-turret-pitch", scene);
    this.turretPitchNode.parent = this.turretYawNode;
    this.turretPitchNode.position.set(0, 0.18, 0);
    this.ownedNodes.push(this.turretPitchNode);

    const pitchParts: Mesh[] = [];
    const turretBreech = CreateBox(
      "maverick-turret-breech",
      { width: 0.34, height: 0.24, depth: 0.62 },
      scene,
    );
    turretBreech.position.set(0, 0.02, 0.14);
    bakeVertexColor(turretBreech, "#262C33");
    turretBreech.computeWorldMatrix(true);
    pitchParts.push(turretBreech);

    const turretAmmoDrum = CreateBox(
      "maverick-turret-ammo-drum",
      { width: 0.24, height: 0.26, depth: 0.34 },
      scene,
    );
    turretAmmoDrum.position.set(0.28, 0.0, 0.14);
    bakeVertexColor(turretAmmoDrum, "#3E482A");
    turretAmmoDrum.computeWorldMatrix(true);
    pitchParts.push(turretAmmoDrum);

    const ammoBeltChute = CreateBox(
      "maverick-turret-ammo-chute",
      { width: 0.14, height: 0.08, depth: 0.2 },
      scene,
    );
    ammoBeltChute.position.set(0.18, 0.05, 0.14);
    ammoBeltChute.rotation.z = 0.22;
    bakeVertexColor(ammoBeltChute, "#B89336");
    ammoBeltChute.computeWorldMatrix(true);
    pitchParts.push(ammoBeltChute);

    for (const bx of [-0.08, 0.08]) {
      const jacket = CreateCylinder(
        `maverick-hmg-jacket-${String(bx)}`,
        { height: 0.58, diameterTop: 0.104, diameterBottom: 0.114, tessellation: 8 },
        scene,
      );
      jacket.rotation.x = Math.PI * 0.5;
      jacket.position.set(bx, 0.04, 0.64);
      bakeVertexColor(jacket, "#262C33");
      jacket.computeWorldMatrix(true);
      pitchParts.push(jacket);
    }

    const mergedPitch = Mesh.MergeMeshes(pitchParts, true, true, undefined, false, false);
    if (mergedPitch) {
      mergedPitch.name = "maverick-turret-pitch-mesh";
      mergedPitch.parent = this.turretPitchNode;
      mergedPitch.material = turretMergedMat;
      mergedPitch.isPickable = false;
      this.turretFallbacks.push(mergedPitch);
    }

    // Twin independently recoiling HMG barrels (fallback disposed when maverick-hmg-turret.glb loads)
    const barrelShaft = CreateCylinder(
      "maverick-hmg-barrel-shaft",
      { height: 1.24, diameterTop: 0.06, diameterBottom: 0.076, tessellation: 8 },
      scene,
    );
    barrelShaft.rotation.x = Math.PI * 0.5;
    bakeVertexColor(barrelShaft, "#788594");
    barrelShaft.computeWorldMatrix(true);
    const flashHider = CreateCylinder(
      "maverick-hmg-flash-hider",
      { height: 0.18, diameterTop: 0.086, diameterBottom: 0.07, tessellation: 8 },
      scene,
    );
    flashHider.rotation.x = Math.PI * 0.5;
    flashHider.position.z = 0.62;
    bakeVertexColor(flashHider, "#2B323A");
    flashHider.computeWorldMatrix(true);
    const barrelProto =
      Mesh.MergeMeshes([barrelShaft, flashHider], true, true, undefined, false, false) ??
      barrelShaft;
    barrelProto.name = "maverick-hmg-barrel-proto";
    barrelProto.material = turretMergedMat;
    barrelProto.isVisible = false;
    barrelProto.isPickable = false;
    this.turretFallbacks.push(barrelProto);

    this.turretBarrelLeft = barrelProto.createInstance("maverick-hmg-barrel-l");
    this.turretBarrelLeft.parent = this.turretPitchNode;
    this.turretBarrelLeft.position.set(-0.08, 0.04, MAVERICK_BARREL_BASE_Z);
    this.turretBarrelLeft.isPickable = false;
    this.turretFallbacks.push(this.turretBarrelLeft);

    this.turretBarrelRight = barrelProto.createInstance("maverick-hmg-barrel-r");
    this.turretBarrelRight.parent = this.turretPitchNode;
    this.turretBarrelRight.position.set(0.08, 0.04, MAVERICK_BARREL_BASE_Z);
    this.turretBarrelRight.isPickable = false;
    this.turretFallbacks.push(this.turretBarrelRight);

    this.maverickTurretMuzzle = new TransformNode("maverick-turret-muzzle", scene);
    this.maverickTurretMuzzle.parent = this.turretPitchNode;
    this.maverickTurretMuzzle.position.set(0.08, 0.04, 1.58);
    this.ownedNodes.push(this.maverickTurretMuzzle);

    this.turretFlashRig = createMuzzleFlashRig(scene, {
      namePrefix: "maverick-turret-flash",
      rootNodeName: "maverick-turret-flash",
      parent: this.entitiesRoot,
      renderingGroupId: 0,
      starSize: 0.3,
      plumeLength: 0.46,
      plumeWidth: 0.17,
      sideVentWidth: 0.28,
      sideVentHeight: 0.11,
      coreSize: 0.18,
      sparkSize: 0.36,
      excludeFromGlow: true,
    });
    this.turretFlashRig.root.position.set(0.08, 0.04, 1.58);
    this.turretFlashRig.setEnabled(false);

    // Rear crimson taillight / brake-light fog bloom halos
    this.brakeLightRoot = new TransformNode("maverick-brake-lights", scene);
    this.brakeLightRoot.parent = this.maverickChassis;
    this.ownedNodes.push(this.brakeLightRoot);

    this.brakeBloomMat = this.makeEmissiveMat("maverick-brake-bloom-mat", "#FF1E28", {
      alpha: 0.24,
      backFaceCulling: false,
      freeze: false,
    });
    this.brakeBloomMat.alphaMode = Constants.ALPHA_ADD;
    this.brakeBloomMat.disableDepthWrite = true;
    this.brakeBloomMat.maxSimultaneousLights = 0;
    if (this.explosionCoreTex) {
      this.brakeBloomMat.opacityTexture = this.explosionCoreTex;
    }
    for (const [sideName, sx] of [
      ["l", -0.9],
      ["r", 0.9],
    ] as const) {
      // Non-billboarded anchor inherits full chassis yaw/pitch/roll so the local-(0,0,0)
      // billboard bloom stays locked onto the recessed bumper taillight lens (±0.90, 0.80, -2.51).
      const anchor = new TransformNode(`maverick-brake-anchor-${sideName}`, scene);
      anchor.parent = this.brakeLightRoot;
      anchor.position.set(sx, 0.8, -2.56);
      this.ownedNodes.push(anchor);

      const bloom = CreatePlane(`maverick-brake-bloom-${sideName}`, { size: 1.0 }, scene);
      bloom.parent = anchor;
      bloom.position.set(0, 0, 0);
      bloom.billboardMode = AbstractMesh.BILLBOARDMODE_ALL;
      bloom.material = this.brakeBloomMat;
      bloom.scaling.set(0.55, 0.55, 0.55);
      bloom.isPickable = false;
      includeMeshInGlow(scene, bloom);
      this.ownedMeshes.push(bloom);
      this.brakeBloomMeshes.push(bloom);
    }

    // Rear tailgate mounted tactical supply crate (fallback disposed once supply-crate.glb loads) + recessed status LED
    const ammoBoxFallbackMat = this.makeLitMat("maverick-ammo-fb-mat", "#FFFFFF", {
      specular: 0.36,
      maxLights: 4,
      bucket: this.ammoBoxFallbackMaterials,
    });
    this.ammoBoxBeaconMat = this.makeEmissiveMat("maverick-ammo-beacon-mat", "#2EE66B", {
      alpha: 0.85,
      freeze: false,
    });

    this.ammoBoxRoot = new TransformNode("maverick-ammo-box-root", scene);
    this.ammoBoxRoot.parent = this.maverickChassis;
    this.ammoBoxRoot.position.set(0, 1.18, -2.56);
    this.ownedNodes.push(this.ammoBoxRoot);

    const ammoParts: Mesh[] = [];
    const ammoBody = CreateBox(
      "maverick-ammo-box-body",
      { width: 0.62, height: 0.42, depth: 0.36 },
      scene,
    );
    bakeVertexColor(ammoBody, "#3A4A28");
    ammoBody.computeWorldMatrix(true);
    ammoParts.push(ammoBody);

    const ammoLid = CreateBox(
      "maverick-ammo-box-lid",
      { width: 0.66, height: 0.09, depth: 0.4 },
      scene,
    );
    ammoLid.position.y = 0.24;
    bakeVertexColor(ammoLid, "#2B381E");
    ammoLid.computeWorldMatrix(true);
    ammoParts.push(ammoLid);

    const ammoStripe = CreateBox(
      "maverick-ammo-box-stripe",
      { width: 0.48, height: 0.11, depth: 0.025 },
      scene,
    );
    ammoStripe.position.set(0, 0.01, -0.185);
    bakeVertexColor(ammoStripe, "#F5A623");
    ammoStripe.computeWorldMatrix(true);
    ammoParts.push(ammoStripe);

    for (const lx of [-0.19, 0.19]) {
      const latch = CreateBox(
        `maverick-ammo-latch-${String(lx)}`,
        { width: 0.065, height: 0.14, depth: 0.035 },
        scene,
      );
      latch.position.set(lx, 0.16, -0.19);
      bakeVertexColor(latch, "#788594");
      latch.computeWorldMatrix(true);
      ammoParts.push(latch);
    }

    const mergedAmmoBox = Mesh.MergeMeshes(ammoParts, true, true, undefined, false, false);
    if (mergedAmmoBox) {
      mergedAmmoBox.name = "maverick-ammo-box-mesh";
      mergedAmmoBox.parent = this.ammoBoxRoot;
      mergedAmmoBox.material = ammoBoxFallbackMat;
      mergedAmmoBox.isPickable = false;
      this.ammoBoxFallbacks.push(mergedAmmoBox);
    }

    this.ammoBoxBeaconMesh = CreateBox(
      "maverick-ammo-box-beacon",
      { width: 0.16, height: 0.022, depth: 0.028 },
      scene,
    );
    this.ammoBoxBeaconMesh.parent = this.ammoBoxRoot;
    this.ammoBoxBeaconMesh.position.set(0, 0.14, -0.205);
    this.ammoBoxBeaconMesh.material = this.ammoBoxBeaconMat;
    this.ammoBoxBeaconMesh.isPickable = false;
    this.ownedMeshes.push(this.ammoBoxBeaconMesh);

    // Soft open-ended volumetric headlight cones slicing through twilight fog (zero end-caps, excluded from GlowLayer)
    this.headlightConesNode = new TransformNode("maverick-headlight-cones", scene);
    this.headlightConesNode.parent = this.maverickChassis;
    this.ownedNodes.push(this.headlightConesNode);

    this.headlightConeMat = this.makeEmissiveMat("maverick-headlight-cone-mat", "#C8D8CC", {
      alpha: HEADLIGHT_BASE_ALPHA,
      backFaceCulling: false,
      freeze: false,
    });
    this.headlightConeMat.disableDepthWrite = true;
    if (this.headlightBeamTex) {
      this.headlightConeMat.opacityTexture = this.headlightBeamTex;
    }
    // Fades the silhouette of the shaft, so no polygon edge shows against the nose or the road.
    // Additive, because Babylon adds an opacity fresnel on top of the opacity texture
    this.headlightConeMat.alphaMode = Constants.ALPHA_ADD;
    const beamEdge = new FresnelParameters();
    beamEdge.leftColor = Color3.Black();
    beamEdge.rightColor = Color3.White();
    beamEdge.power = 2.6;
    this.headlightConeMat.emissiveFresnelParameters = beamEdge;
    const hlCones: Mesh[] = [];
    for (const sx of [-0.74, 0.74]) {
      const cone = CreateCylinder(
        `maverick-hl-cone-${String(sx)}`,
        {
          height: 9.2,
          diameterTop: 2.5,
          diameterBottom: 0.2,
          tessellation: 28,
          cap: Mesh.NO_CAP,
        },
        scene,
      );
      cone.rotation.x = Math.PI * 0.5 + 0.025;
      cone.position.set(sx, 0.86, 7.35);
      cone.computeWorldMatrix(true);
      hlCones.push(cone);
    }
    const mergedHeadlightCones = Mesh.MergeMeshes(hlCones, true, true, undefined, false, false);
    if (mergedHeadlightCones) {
      mergedHeadlightCones.name = "maverick-hl-cones";
      mergedHeadlightCones.parent = this.headlightConesNode;
      mergedHeadlightCones.material = this.headlightConeMat;
      mergedHeadlightCones.isPickable = false;
      mergedHeadlightCones.applyFog = false;
      this.excludeFromGlowLayers(mergedHeadlightCones);
      this.ownedMeshes.push(mergedHeadlightCones);
    }

    // Progressive textured vehicle damage smoke plumes & hood flame tongues (replaces untextured grey spheres)
    this.disabledSmokeNode = new TransformNode("maverick-smoke-node", scene);
    this.disabledSmokeNode.parent = this.maverickRoot;
    this.disabledSmokeNode.setEnabled(false);
    this.ownedNodes.push(this.disabledSmokeNode);

    const smokePlumeTex = this.goreTextures.smokePlume ?? null;
    const smokeMat = this.makeEmissiveMat("maverick-smoke-mat", "#282E36", {
      alpha: 0.72,
      backFaceCulling: false,
      freeze: false,
    });
    smokeMat.alphaMode = Constants.ALPHA_COMBINE;
    smokeMat.disableDepthWrite = true;
    smokeMat.maxSimultaneousLights = 0;
    if (smokePlumeTex) {
      smokeMat.opacityTexture = smokePlumeTex;
    }
    smokeMat.freeze();
    const smokeProto = this.createCrossedQuadProto("maverick-smoke-proto", 1.0, smokeMat, {
      addHorizontalPlane: true,
    });
    for (let i = 0; i < MAVERICK_SMOKE_PLUME_COUNT; i += 1) {
      const puff = smokeProto.createInstance(`maverick-smoke-${String(i)}`);
      puff.parent = this.disabledSmokeNode;
      puff.isPickable = false;
      this.ownedMeshes.push(puff);
      this.smokePuffs.push(puff);
    }

    const hoodFlameTex = this.groundFireFlameTex;
    const hoodFlameMat = this.makeEmissiveMat("maverick-hood-flame-mat", "#FF6E12", {
      alpha: 0.88,
      backFaceCulling: false,
      freeze: false,
    });
    hoodFlameMat.alphaMode = Constants.ALPHA_ADD;
    hoodFlameMat.disableDepthWrite = true;
    hoodFlameMat.maxSimultaneousLights = 0;
    if (hoodFlameTex) {
      hoodFlameMat.emissiveTexture = hoodFlameTex;
      hoodFlameMat.opacityTexture = hoodFlameTex;
      hoodFlameMat.emissiveColor = Color3.Black();
    } else if (this.goreTextures.fireballCloud) {
      hoodFlameMat.opacityTexture = this.goreTextures.fireballCloud;
    }
    hoodFlameMat.freeze();
    const hoodFlameProto = this.createCrossedQuadProto(
      "maverick-hood-flame-proto",
      1.0,
      hoodFlameMat,
    );
    for (let i = 0; i < MAVERICK_HOOD_FLAME_COUNT; i += 1) {
      const flame = hoodFlameProto.createInstance(`maverick-hood-flame-${String(i)}`);
      flame.parent = this.disabledSmokeNode;
      flame.isPickable = false;
      flame.setEnabled(false);
      this.ownedMeshes.push(flame);
      this.hoodFlames.push(flame);
    }

    // Multi-segment catenary dark braided steel winch cable + amber-yellow anchor lock ring + tension sparks
    const winchCableMat = new StandardMaterial("winch-cable-mat", scene);
    winchCableMat.diffuseColor = Color3.FromHexString("#5C6A78");
    winchCableMat.emissiveColor = Color3.FromHexString("#3D4D5C");
    winchCableMat.specularColor = Color3.FromHexString("#D8E4EE");
    winchCableMat.specularPower = 68;
    winchCableMat.maxSimultaneousLights = 2;
    winchCableMat.freeze();
    this.ownedMaterials.push(winchCableMat);

    const winchCableProto = CreateCylinder(
      "maverick-winch-cable-proto",
      { height: 1, diameter: 1, tessellation: 6 },
      scene,
    );
    winchCableProto.material = winchCableMat;
    winchCableProto.isVisible = false;
    winchCableProto.isPickable = false;
    this.ownedMeshes.push(winchCableProto);

    for (let s = 0; s < WINCH_CATENARY_SEGMENTS; s += 1) {
      const seg = winchCableProto.createInstance(
        s === 0 ? "maverick-winch-cable" : `maverick-winch-cable-${String(s)}`,
      );
      seg.parent = this.entitiesRoot;
      seg.rotationQuaternion = new Quaternion();
      seg.isPickable = false;
      seg.setEnabled(false);
      this.ownedMeshes.push(seg);
      this.winchCableSegments.push(seg);
      if (s === 0) {
        this.winchCableMesh = seg;
      }
    }

    const winchSparkMat = this.makeEmissiveMat("winch-spark-mat", "#FFE888");
    this.winchSparkMesh = CreateSphere(
      "maverick-winch-spark",
      { diameter: 0.24, segments: 6 },
      scene,
    );
    this.winchSparkMesh.parent = this.entitiesRoot;
    this.winchSparkMesh.material = winchSparkMat;
    this.winchSparkMesh.isPickable = false;
    this.winchSparkMesh.setEnabled(false);
    this.ownedMeshes.push(this.winchSparkMesh);

    const winchLockRingMat = this.makeEmissiveMat("winch-lock-ring-mat", "#FFD23F", {
      alpha: 0.92,
      backFaceCulling: false,
      freeze: false,
    });
    winchLockRingMat.alphaMode = Constants.ALPHA_ADD;
    winchLockRingMat.disableDepthWrite = true;
    winchLockRingMat.freeze();
    this.winchLockRingMesh = CreateTorus(
      "maverick-winch-lock-ring",
      { diameter: 1.05, thickness: 0.08, tessellation: 20 },
      scene,
    );
    this.winchLockRingMesh.parent = this.entitiesRoot;
    this.winchLockRingMesh.material = winchLockRingMat;
    this.winchLockRingMesh.billboardMode = AbstractMesh.BILLBOARDMODE_ALL;
    this.winchLockRingMesh.isPickable = false;
    this.winchLockRingMesh.setEnabled(false);
    includeMeshInGlow(scene, this.winchLockRingMesh);
    this.ownedMeshes.push(this.winchLockRingMesh);

    for (let s = 0; s < WINCH_HOOK_SPARK_COUNT; s += 1) {
      const spark = this.expSparkProto.createInstance(`maverick-winch-hook-spark-${String(s)}`);
      spark.parent = this.entitiesRoot;
      spark.rotationQuaternion = new Quaternion();
      spark.isPickable = false;
      spark.setEnabled(false);
      this.ownedMeshes.push(spark);
      this.winchHookSparks.push(spark);
    }

    // Expanding cyan EMP shockwave ring + translucent plasma dome + 8 branching cyan-white lightning tendrils
    this.empRingMat = this.makeEmissiveMat("maverick-emp-mat", "#3DE8FF", {
      alpha: 0.85,
      freeze: false,
    });
    this.empRingMesh = CreateTorus(
      "maverick-emp-ring",
      { diameter: 2, thickness: 0.14, tessellation: 28 },
      scene,
    );
    this.empRingMesh.parent = this.entitiesRoot;
    this.empRingMesh.material = this.empRingMat;
    this.empRingMesh.isPickable = false;
    this.empRingMesh.setEnabled(false);
    includeMeshInGlow(scene, this.empRingMesh);
    this.ownedMeshes.push(this.empRingMesh);

    this.empDomeMat = this.makeEmissiveMat("maverick-emp-dome-mat", "#28D6FF", {
      alpha: 0.26,
      backFaceCulling: false,
      freeze: false,
    });
    this.empDomeMat.alphaMode = Constants.ALPHA_ADD;
    this.empDomeMat.disableDepthWrite = true;
    this.empDomeMesh = CreateSphere(
      "maverick-emp-dome",
      { diameter: 2, segments: 14, slice: 0.52 },
      scene,
    );
    this.empDomeMesh.parent = this.entitiesRoot;
    this.empDomeMesh.material = this.empDomeMat;
    this.empDomeMesh.isPickable = false;
    this.empDomeMesh.setEnabled(false);
    this.ownedMeshes.push(this.empDomeMesh);

    for (let b = 0; b < EMP_LIGHTNING_BOLT_COUNT; b += 1) {
      const bolt = this.lightningTendrilProto.createInstance(`maverick-emp-bolt-${String(b)}`);
      bolt.parent = this.entitiesRoot;
      bolt.rotationQuaternion = new Quaternion();
      bolt.isPickable = false;
      bolt.setEnabled(false);
      this.ownedMeshes.push(bolt);
      this.empLightningBolts.push(bolt);
    }

    // Persistent dual-rut tire track pool (1 instanced draw call, max 36 terrain-aligned stamps)
    this.buildTireTrackPool();

    // Progressive Maverick front bullbar & hood gore spatter decals (driven by sim.vehicle.hoodGoreLevel)
    this.maverickGoreRoot = new TransformNode("maverick-gore-root", scene);
    this.maverickGoreRoot.parent = this.maverickChassis;
    this.maverickGoreRoot.setEnabled(false);
    this.ownedNodes.push(this.maverickGoreRoot);

    this.maverickGoreMat = this.makeVehicleGoreMat();
    this.buildMaverickGoreDecals();

    // 2. Pooled Articulated Zombie Horde (fallback boxes disposed once .glb zombie pools load)
    this.zombieTorsoMats = {
      roamer: this.makeLitMat("zombie-torso-roamer", "#5F3E33", {
        maxLights: 2,
        bucket: this.zombieFallbackMaterials,
      }),
      sprinter: this.makeLitMat("zombie-torso-sprinter", "#8C2A2A", {
        maxLights: 2,
        bucket: this.zombieFallbackMaterials,
      }),
      nuker: this.makeLitMat("zombie-torso-nuker", "#362522", {
        emissiveHex: "#5E140A",
        maxLights: 2,
        bucket: this.zombieFallbackMaterials,
      }),
      spitter: this.makeLitMat("zombie-torso-spitter", "#334A32", {
        emissiveHex: "#103A14",
        maxLights: 2,
        bucket: this.zombieFallbackMaterials,
      }),
      goon: this.makeLitMat("zombie-torso-goon", "#252228", {
        emissiveHex: "#5C1410",
        maxLights: 2,
        bucket: this.zombieFallbackMaterials,
      }),
      skunk: this.makeLitMat("zombie-torso-skunk", "#C4A62C", {
        emissiveHex: "#2A320C",
        maxLights: 2,
        bucket: this.zombieFallbackMaterials,
      }),
      snare: this.makeLitMat("zombie-torso-snare", "#221828", {
        emissiveHex: "#4A0E24",
        maxLights: 2,
        bucket: this.zombieFallbackMaterials,
      }),
      stalker: this.makeLitMat("zombie-torso-stalker", "#1C2128", {
        emissiveHex: "#3C0A10",
        maxLights: 2,
        bucket: this.zombieFallbackMaterials,
      }),
    };
    this.buildZombiePool();
    this.buildZombieLodBatch();

    // 3. Slob Abomination Boss Rig
    this.bossRoot = new TransformNode("slob-boss-root", scene);
    this.bossRoot.parent = this.entitiesRoot;
    this.bossRoot.setEnabled(false);
    this.ownedNodes.push(this.bossRoot);

    this.bossBodyPivot = new TransformNode("slob-boss-pivot", scene);
    this.bossBodyPivot.parent = this.bossRoot;
    this.ownedNodes.push(this.bossBodyPivot);

    this.buildBossFallbacksAndAuras();

    // 4. Operator Combat/Repair Drone Rig (neon cyan-teal thruster glow + active repair cone beam & welding sparks)
    this.droneRoot = new TransformNode("operator-drone-root", scene);
    this.droneRoot.parent = this.entitiesRoot;
    this.droneRoot.setEnabled(false);
    this.ownedNodes.push(this.droneRoot);

    this.droneModelAnchor = new TransformNode("operator-drone-anchor", scene);
    this.droneModelAnchor.parent = this.droneRoot;
    this.ownedNodes.push(this.droneModelAnchor);
    this.buildDroneFallbacks();

    this.droneThrusterMat = this.makeEmissiveMat("operator-drone-thruster-mat", "#32F5C8", {
      alpha: 0.72,
      backFaceCulling: false,
      freeze: false,
    });
    this.droneThrusterMat.alphaMode = Constants.ALPHA_ADD;
    this.droneThrusterMat.disableDepthWrite = true;
    this.droneThrusterRing = CreateTorus(
      "operator-drone-thruster-ring",
      { diameter: 0.72, thickness: 0.055, tessellation: 16 },
      scene,
    );
    this.droneThrusterRing.parent = this.droneRoot;
    this.droneThrusterRing.position.set(0, -0.14, 0);
    this.droneThrusterRing.material = this.droneThrusterMat;
    this.droneThrusterRing.isPickable = false;
    includeMeshInGlow(scene, this.droneThrusterRing);
    this.ownedMeshes.push(this.droneThrusterRing);

    const droneBeamMat = this.makeEmissiveMat("drone-beam-mat", "#FFB830", { alpha: 0.92 });
    this.droneBeamMesh = CreateCylinder(
      "operator-drone-beam",
      { height: 1, diameter: 1, tessellation: 6 },
      scene,
    );
    this.droneBeamMesh.parent = this.entitiesRoot;
    this.droneBeamMesh.material = droneBeamMat;
    this.droneBeamMesh.rotationQuaternion = new Quaternion();
    this.droneBeamMesh.isPickable = false;
    this.droneBeamMesh.setEnabled(false);
    includeMeshInGlow(scene, this.droneBeamMesh);
    this.ownedMeshes.push(this.droneBeamMesh);

    this.droneRepairBeamMat = this.makeEmissiveMat("operator-drone-repair-beam-mat", "#32F598", {
      alpha: 0.42,
      backFaceCulling: false,
      freeze: false,
    });
    this.droneRepairBeamMat.alphaMode = Constants.ALPHA_ADD;
    this.droneRepairBeamMat.disableDepthWrite = true;
    if (this.headlightBeamTex) {
      this.droneRepairBeamMat.opacityTexture = this.headlightBeamTex;
    }
    this.droneRepairBeamMesh = CreateCylinder(
      "operator-drone-repair-beam",
      { height: 1, diameterTop: 1.38, diameterBottom: 0.22, tessellation: 12, cap: Mesh.NO_CAP },
      scene,
    );
    this.droneRepairBeamMesh.parent = this.entitiesRoot;
    this.droneRepairBeamMesh.material = this.droneRepairBeamMat;
    this.droneRepairBeamMesh.rotationQuaternion = new Quaternion();
    this.droneRepairBeamMesh.isPickable = false;
    this.droneRepairBeamMesh.setEnabled(false);
    includeMeshInGlow(scene, this.droneRepairBeamMesh);
    this.ownedMeshes.push(this.droneRepairBeamMesh);

    for (let s = 0; s < DRONE_REPAIR_SPARK_COUNT; s += 1) {
      const spark = this.expSparkProto.createInstance(`operator-drone-repair-spark-${String(s)}`);
      spark.parent = this.entitiesRoot;
      spark.rotationQuaternion = new Quaternion();
      spark.isPickable = false;
      spark.setEnabled(false);
      this.ownedMeshes.push(spark);
      this.droneRepairSparks.push(spark);
    }

    // 5. Defender Curved Cyan-Cobalt Hexagonal Shock Shield Barricade Rig
    this.barricadeRoot = new TransformNode("defender-barricade-root", scene);
    this.barricadeRoot.parent = this.entitiesRoot;
    this.barricadeRoot.setEnabled(false);
    this.ownedNodes.push(this.barricadeRoot);

    const postMat = this.makeLitMat("barricade-post-mat", "#FFFFFF", {
      specular: 0.46,
      maxLights: 3,
    });
    const railMat = this.makeEmissiveMat("barricade-rail-mat", "#5CF2FF");
    this.barricadeFieldMat = this.makeEmissiveMat("barricade-field-mat", "#24B8FF", {
      alpha: 0.66,
      backFaceCulling: false,
      freeze: false,
    });
    this.barricadeFieldMat.alphaMode = Constants.ALPHA_ADD;
    this.barricadeFieldMat.disableDepthWrite = true;
    if (this.barricadeHexTex) {
      this.barricadeFieldMat.emissiveTexture = this.barricadeHexTex;
      this.barricadeFieldMat.opacityTexture = this.barricadeHexTex;
      this.barricadeFieldMat.emissiveColor = Color3.Black();
    }

    for (const sx of [-2.35, 2.35]) {
      // Industrial collared tripod pylon (1 merged draw call per post, grounded cleanly!)
      const pylonParts: Mesh[] = [];

      const shaft = CreateCylinder(
        `barricade-shaft-${String(sx)}`,
        { height: 1.84, diameterTop: 0.21, diameterBottom: 0.26, tessellation: 10 },
        scene,
      );
      shaft.position.set(0, 0.96, 0);
      bakeVertexColor(shaft, "#2B343E");
      shaft.computeWorldMatrix(true);
      pylonParts.push(shaft);

      const basePlate = CreateCylinder(
        `barricade-baseplate-${String(sx)}`,
        { height: 0.08, diameterTop: 0.52, diameterBottom: 0.64, tessellation: 8 },
        scene,
      );
      basePlate.position.set(0, 0.04, 0);
      bakeVertexColor(basePlate, "#1D242C");
      basePlate.computeWorldMatrix(true);
      pylonParts.push(basePlate);

      for (const [cy, dia, h] of [
        [0.24, 0.34, 0.1],
        [0.54, 0.32, 0.12],
        [1.72, 0.3, 0.1],
        [1.86, 0.34, 0.08],
      ] as const) {
        const collar = CreateCylinder(
          `barricade-collar-${String(sx)}-${String(cy)}`,
          { height: h, diameter: dia, tessellation: 10 },
          scene,
        );
        collar.position.set(0, cy, 0);
        bakeVertexColor(collar, "#43505E");
        collar.computeWorldMatrix(true);
        pylonParts.push(collar);
      }

      for (let legIdx = 0; legIdx < 3; legIdx += 1) {
        const ang = (legIdx / 3) * Math.PI * 2 + (sx < 0 ? 0.35 : Math.PI - 0.35);
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const strut = CreateBox(
          `barricade-leg-${String(sx)}-${String(legIdx)}`,
          { width: 0.075, height: 0.58, depth: 0.095 },
          scene,
        );
        strut.position.set(ca * 0.26, 0.27, sa * 0.26);
        strut.rotation.set(sa * 0.56, 0, -ca * 0.56);
        bakeVertexColor(strut, "#252E38");
        strut.computeWorldMatrix(true);
        pylonParts.push(strut);

        const foot = CreateBox(
          `barricade-foot-${String(sx)}-${String(legIdx)}`,
          { width: 0.15, height: 0.06, depth: 0.15 },
          scene,
        );
        foot.position.set(ca * 0.4, 0.03, sa * 0.4);
        foot.rotation.y = ang;
        bakeVertexColor(foot, "#1B2129");
        foot.computeWorldMatrix(true);
        pylonParts.push(foot);
      }

      const post = Mesh.MergeMeshes(pylonParts, true, true, undefined, false, false) ?? shaft;
      post.name = `barricade-post-${String(sx)}`;
      post.parent = this.barricadeRoot;
      post.position.set(sx, 0, 0);
      post.material = postMat;
      post.isPickable = false;
      this.ownedMeshes.push(post);

      const emitterOrb = CreateSphere(
        `barricade-emitter-${String(sx)}`,
        { diameter: 0.26, segments: 8 },
        scene,
      );
      emitterOrb.parent = this.barricadeRoot;
      emitterOrb.position.set(sx, 2.0, 0);
      emitterOrb.material = railMat;
      emitterOrb.isPickable = false;
      includeMeshInGlow(scene, emitterOrb);
      this.ownedMeshes.push(emitterOrb);
    }

    // Curved translucent cyan-cobalt hexagonal energy shield arc flush post-to-post (±2.35, z=0) bowing outward (+Z = +0.9m)
    const postHalfSpan = 2.35;
    const shieldBowZ = 0.9;
    const shieldRadius = (postHalfSpan * postHalfSpan + shieldBowZ * shieldBowZ) / (2 * shieldBowZ);
    const shieldHalfAngle = Math.asin(postHalfSpan / shieldRadius);
    const shieldArc = shieldHalfAngle / Math.PI;
    this.barricadeFieldMesh = CreateCylinder(
      "barricade-shock-field",
      {
        height: 2.05,
        diameter: shieldRadius * 2,
        tessellation: 20,
        arc: shieldArc,
        cap: Mesh.NO_CAP,
      },
      scene,
    );
    this.barricadeFieldMesh.parent = this.barricadeRoot;
    this.barricadeFieldMesh.position.set(0, 1.05, shieldBowZ - shieldRadius);
    this.barricadeFieldMesh.rotation.y = -(Math.PI * 0.5 + shieldHalfAngle);
    this.barricadeFieldMesh.material = this.barricadeFieldMat;
    this.barricadeFieldMesh.isPickable = false;
    this.ownedMeshes.push(this.barricadeFieldMesh);

    const baseRingMat = this.makeEmissiveMat("barricade-base-ring-mat", "#24B8FF", {
      alpha: 0.68,
      backFaceCulling: false,
      freeze: false,
    });
    baseRingMat.alphaMode = Constants.ALPHA_ADD;
    baseRingMat.disableDepthWrite = true;
    baseRingMat.freeze();
    this.barricadeBaseRing = CreateTorus(
      "barricade-base-ring",
      { diameter: 4.95, thickness: 0.075, tessellation: 28 },
      scene,
    );
    this.barricadeBaseRing.parent = this.barricadeRoot;
    this.barricadeBaseRing.position.set(0, 0.08, 0.32);
    this.barricadeBaseRing.scaling.set(1, 1, 0.36);
    this.barricadeBaseRing.material = baseRingMat;
    this.barricadeBaseRing.isPickable = false;
    includeMeshInGlow(scene, this.barricadeBaseRing);
    this.ownedMeshes.push(this.barricadeBaseRing);

    for (let a = 0; a < BARRICADE_ARC_COUNT; a += 1) {
      const arc = this.lightningTendrilProto.createInstance(`barricade-arc-${String(a)}`);
      arc.parent = this.barricadeRoot;
      arc.rotationQuaternion = new Quaternion();
      arc.isPickable = false;
      this.ownedMeshes.push(arc);
      this.barricadeArcs.push(arc);
    }

    // 5b. Medic Persistent Golden-Amber Iridescent Bio-Dome Rig
    this.buildMedicHealDome();

    // 6. Fixed-capacity Projectile, Tracer, Explosion, Sludge-Boil, Ground-Fire, Bullet-Impact & 3D Blood Gore Pools
    this.buildSpriteBatches();
    this.buildVfxPools();
    this.buildSludgeEruptionPool();
    this.buildGroundFirePool();
    this.buildContactShadowPool();
    this.buildAcidPuddlePool();
    this.buildRangeTargets();
    this.buildFortifications();
    this.buildSquadmateRigs();
    this.buildSludgeSeedRig();
    this.buildTacticalPingRig();
    this.buildSpecialInfectedVfx();
    this.buildGoreAndMorphVfx();
    this.buildFuelCanPool();
    this.buildBaitLureRig();
    this.listAirborneBatches();
    this.registerAllShadowCasters();
  }

  private makeVehicleGoreMat(): StandardMaterial {
    const mat = new StandardMaterial("maverick-hood-gore-mat", this.scene);
    const tex = this.goreTextures?.crimson ?? null;
    if (tex) {
      mat.diffuseTexture = tex;
      mat.useAlphaFromDiffuseTexture = true;
      mat.diffuseColor = Color3.White();
      mat.alpha = 0.95;
    } else {
      mat.diffuseColor = Color3.FromHexString("#4A060A");
      mat.alpha = 0.78;
    }
    mat.specularColor = new Color3(0.5, 0.4, 0.42);
    mat.specularPower = 84;
    mat.maxSimultaneousLights = 2;
    mat.backFaceCulling = false;
    mat.zOffset = -2;
    mat.disableDepthWrite = true;
    this.ownedMaterials.push(mat);
    return mat;
  }

  private buildMaverickGoreDecals(): void {
    // 1. Front bullbar bash-plate impact splatter (flush against twin angled bash plates at z ≈ 2.52)
    const bullbarSplatter = CreatePlane(
      "maverick-gore-bullbar",
      { width: 1.08, height: 0.44 },
      this.scene,
    );
    bullbarSplatter.parent = this.maverickGoreRoot;
    bullbarSplatter.position.set(0, 1.08, 2.525);
    bullbarSplatter.rotation.set(0.16, Math.PI, 0);
    bullbarSplatter.material = this.maverickGoreMat;
    bullbarSplatter.isPickable = false;
    this.ownedMeshes.push(bullbarSplatter);
    this.maverickGoreDecals.push({
      mesh: bullbarSplatter,
      baseScaleX: 1,
      baseScaleY: 1,
      baseScaleZ: 1,
      threshold: 0.05,
    });

    // 2. Center hood power-dome gore streak (visible from chase cam & front 3/4 view)
    const hoodCenter = CreateGround(
      "maverick-gore-hood-center",
      { width: 1.15, height: 0.96, subdivisions: 1 },
      this.scene,
    );
    hoodCenter.parent = this.maverickGoreRoot;
    hoodCenter.position.set(0.06, 1.405, 1.42);
    hoodCenter.rotation.set(0.075, 0.24, 0);
    hoodCenter.material = this.maverickGoreMat;
    hoodCenter.isPickable = false;
    this.ownedMeshes.push(hoodCenter);
    this.maverickGoreDecals.push({
      mesh: hoodCenter,
      baseScaleX: 1,
      baseScaleY: 1,
      baseScaleZ: 1,
      threshold: 0.18,
    });

    // 3. Right front fender & hood-corner roadkill splash
    const hoodFender = CreateGround(
      "maverick-gore-hood-fender",
      { width: 0.68, height: 0.78, subdivisions: 1 },
      this.scene,
    );
    hoodFender.parent = this.maverickGoreRoot;
    hoodFender.position.set(0.76, 1.32, 1.72);
    hoodFender.rotation.set(0.08, -0.45, 0);
    hoodFender.material = this.maverickGoreMat;
    hoodFender.isPickable = false;
    this.ownedMeshes.push(hoodFender);
    this.maverickGoreDecals.push({
      mesh: hoodFender,
      baseScaleX: 1,
      baseScaleY: 1,
      baseScaleZ: 1,
      threshold: 0.36,
    });
  }

  private makeLitMat(
    name: string,
    diffuseHex: string,
    options: {
      readonly specular?: number;
      readonly specularPower?: number;
      readonly emissiveHex?: string;
      readonly alpha?: number;
      readonly maxLights?: number;
      readonly freeze?: boolean;
      readonly bucket?: StandardMaterial[];
    } = {},
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = Color3.FromHexString(diffuseHex);
    const spec = options.specular ?? 0.16;
    mat.specularColor = new Color3(spec, spec, spec);
    mat.specularPower = options.specularPower ?? 24;
    if (options.emissiveHex) {
      mat.emissiveColor = Color3.FromHexString(options.emissiveHex);
    }
    if (options.alpha !== undefined) {
      mat.alpha = options.alpha;
    }
    mat.maxSimultaneousLights = options.maxLights ?? 3;
    if (options.freeze !== false) {
      mat.freeze();
    }
    (options.bucket ?? this.ownedMaterials).push(mat);
    return mat;
  }

  private createFlipbookMaterial(
    name: string,
    tex: DynamicTexture | null,
    alphaMode: number,
  ): Material {
    if (!tex) {
      const fallback = this.makeEmissiveMat(name, "#FFFFFF", {
        alpha: 0.9,
        backFaceCulling: false,
        freeze: false,
      });
      fallback.disableLighting = true;
      fallback.disableDepthWrite = true;
      fallback.alphaMode = alphaMode;
      fallback.maxSimultaneousLights = 0;
      fallback.freeze();
      return fallback;
    }
    ensureFlipbookShaderRegistered();
    const shaderMat = new ShaderMaterial(
      name,
      this.scene,
      { vertex: "toxicFlipbook", fragment: "toxicFlipbook" },
      {
        attributes: [
          "position",
          "uv",
          "world0",
          "world1",
          "world2",
          "world3",
          "instanceColor",
          "aFlipFrame",
        ],
        uniforms: ["viewProjection"],
        samplers: ["flipbookSampler"],
        needAlphaBlending: true,
      },
    );
    shaderMat.setTexture("flipbookSampler", tex);
    shaderMat.backFaceCulling = false;
    shaderMat.disableDepthWrite = true;
    shaderMat.alphaMode = alphaMode;
    this.ownedMaterials.push(shaderMat);
    return shaderMat;
  }

  private makeEmissiveMat(
    name: string,
    emissiveHex: string,
    options: {
      readonly alpha?: number;
      readonly backFaceCulling?: boolean;
      readonly freeze?: boolean;
      readonly bucket?: StandardMaterial[];
    } = {},
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.disableLighting = true;
    mat.maxSimultaneousLights = 0;
    mat.emissiveColor = Color3.FromHexString(emissiveHex);
    if (options.alpha !== undefined) {
      mat.alpha = options.alpha;
    }
    if (options.backFaceCulling !== undefined) {
      mat.backFaceCulling = options.backFaceCulling;
    }
    if (options.freeze !== false) {
      mat.freeze();
    }
    (options.bucket ?? this.ownedMaterials).push(mat);
    return mat;
  }

  private buildMaverickFallbacks(): void {
    const oliveMat = this.makeLitMat("fb-mav-olive", "#444D2D", {
      maxLights: 4,
      bucket: this.maverickFallbackMaterials,
    });
    const steelMat = this.makeLitMat("fb-mav-steel", "#22262B", {
      specular: 0.4,
      maxLights: 4,
      bucket: this.maverickFallbackMaterials,
    });
    const redMat = this.makeLitMat("fb-mav-red", "#C92424", {
      emissiveHex: "#4D0C0C",
      maxLights: 4,
      bucket: this.maverickFallbackMaterials,
    });
    const lightMat = this.makeEmissiveMat("fb-mav-light", "#F0F8FF", {
      bucket: this.maverickFallbackMaterials,
    });

    const hull = CreateBox("fb-mav-hull", { width: 2.1, height: 0.72, depth: 4.5 }, this.scene);
    hull.parent = this.maverickModelAnchor;
    hull.position.set(0, 0.92, 0);
    hull.material = oliveMat;
    hull.isPickable = false;

    const cab = CreateBox("fb-mav-cab", { width: 1.95, height: 0.85, depth: 2.3 }, this.scene);
    cab.parent = this.maverickModelAnchor;
    cab.position.set(0, 1.68, -0.2);
    cab.material = oliveMat;
    cab.isPickable = false;
    this.maverickFallbackCabMesh = cab;

    const bullbar = CreateBox(
      "fb-mav-bullbar",
      { width: 2.35, height: 0.65, depth: 0.42 },
      this.scene,
    );
    bullbar.parent = this.maverickModelAnchor;
    bullbar.position.set(0, 0.88, 2.38);
    bullbar.material = steelMat;
    bullbar.isPickable = false;

    const jerrycan = CreateBox("fb-mav-fuel", { width: 0.55, height: 0.6, depth: 0.3 }, this.scene);
    jerrycan.parent = this.maverickModelAnchor;
    jerrycan.position.set(-0.55, 1.18, -2.25);
    jerrycan.material = redMat;
    jerrycan.isPickable = false;

    this.maverickFallbacks.push(hull, cab, bullbar, jerrycan);

    for (const sx of [-0.74, 0.74]) {
      const hl = CreateBox(
        `fb-mav-hl-${String(sx)}`,
        { width: 0.28, height: 0.22, depth: 0.14 },
        this.scene,
      );
      hl.parent = this.maverickModelAnchor;
      hl.position.set(sx, 0.98, 2.24);
      hl.material = lightMat;
      hl.isPickable = false;
      this.maverickFallbacks.push(hl);
    }

    const wheelSpecs: ReadonlyArray<{
      readonly key: string;
      readonly sx: number;
      readonly sz: number;
      readonly front: boolean;
    }> = [
      { key: "fl", sx: -1.06, sz: 1.52, front: true },
      { key: "fr", sx: 1.06, sz: 1.52, front: true },
      { key: "rl", sx: -1.06, sz: -1.48, front: false },
      { key: "rr", sx: 1.06, sz: -1.48, front: false },
    ];

    for (const spec of wheelSpecs) {
      let wheelParent: TransformNode = this.maverickModelAnchor;
      const spinNode = new TransformNode(`fb-mav-wheel-spin-${spec.key}`, this.scene);
      if (spec.front) {
        const steerPivot = new TransformNode(`fb-mav-wheel-${spec.key}-pivot`, this.scene);
        steerPivot.parent = this.maverickModelAnchor;
        steerPivot.position.set(spec.sx, 0.52, spec.sz);
        this.maverickFallbackNodes.push(steerPivot);
        this.vehicleFallbackWheelRigs.maverick.steerPivots.push(steerPivot);
        wheelParent = steerPivot;
        spinNode.position.set(0, 0, 0);
      } else {
        spinNode.position.set(spec.sx, 0.52, spec.sz);
      }
      spinNode.parent = wheelParent;
      this.maverickFallbackNodes.push(spinNode);
      this.vehicleFallbackWheelRigs.maverick.spinNodes.push(spinNode);

      const wheel = CreateCylinder(
        `fb-mav-wheel-${spec.key}`,
        { height: 0.42, diameter: 1.04, tessellation: 10 },
        this.scene,
      );
      wheel.parent = spinNode;
      wheel.rotation.z = Math.PI * 0.5;
      wheel.position.set(0, 0, 0);
      wheel.material = steelMat;
      wheel.isPickable = false;
      this.maverickFallbacks.push(wheel);
    }
  }

  private buildFleetFallbacksAndVfx(): void {
    const scene = this.scene;

    // 1. Thunder Lime Pickup (#58B838) procedural fallback (disposed once vehicle-thunder.glb loads)
    const thunderLimeMat = this.makeLitMat("fb-thunder-lime", "#58B838", {
      specular: 0.34,
      maxLights: 4,
      bucket: this.thunderFallbackMaterials,
    });
    const thunderSteelMat = this.makeLitMat("fb-thunder-steel", "#23282E", {
      specular: 0.45,
      maxLights: 4,
      bucket: this.thunderFallbackMaterials,
    });
    const thunderNozzleMat = this.makeEmissiveMat("fb-thunder-nozzle", "#FF7816", {
      bucket: this.thunderFallbackMaterials,
    });

    const thHull = CreateBox("fb-thunder-hull", { width: 2.18, height: 0.78, depth: 5.2 }, scene);
    thHull.parent = this.thunderModelAnchor;
    thHull.position.set(0, 0.94, 0);
    thHull.material = thunderLimeMat;
    thHull.isPickable = false;
    const thCab = CreateBox("fb-thunder-cab", { width: 2.02, height: 0.88, depth: 2.15 }, scene);
    thCab.parent = this.thunderModelAnchor;
    thCab.position.set(0, 1.72, 0.45);
    thCab.material = thunderLimeMat;
    thCab.isPickable = false;
    this.thunderFallbackCabMesh = thCab;
    this.thunderFallbacks.push(thHull, thCab);
    this.buildFallbackVehicleWheels(
      "thunder",
      "fb-thunder",
      this.thunderModelAnchor,
      thunderSteelMat,
      this.thunderFallbackNodes,
      this.thunderFallbacks,
      [
        { key: "fl", sx: -0.93, sy: 0.54, sz: 1.65, front: true, width: 0.34, diameter: 1.08 },
        { key: "fr", sx: 0.93, sy: 0.54, sz: 1.65, front: true, width: 0.34, diameter: 1.08 },
        { key: "rl", sx: -0.93, sy: 0.54, sz: -1.4, front: false, width: 0.34, diameter: 1.08 },
        { key: "rr", sx: 0.93, sy: 0.54, sz: -1.4, front: false, width: 0.34, diameter: 1.08 },
      ],
    );

    const thYaw = new TransformNode("fb-thunder-turret-yaw", scene);
    thYaw.parent = this.thunderModelAnchor;
    thYaw.position.set(0, 1.48, -1.42);
    this.ownedNodes.push(thYaw);
    this.thunderFallbackTurretYaw = thYaw;

    const thPitch = new TransformNode("fb-thunder-turret-pitch", scene);
    thPitch.parent = thYaw;
    thPitch.position.set(0, 0.56, 0);
    this.ownedNodes.push(thPitch);
    this.thunderFallbackTurretPitch = thPitch;

    const thFlamerTube = CreateCylinder(
      "fb-thunder-flamer-tube",
      { height: 1.4, diameter: 0.22, tessellation: 8 },
      scene,
    );
    thFlamerTube.parent = thPitch;
    thFlamerTube.rotation.x = Math.PI * 0.5;
    thFlamerTube.position.set(0, 0, 0.52);
    thFlamerTube.material = thunderSteelMat;
    thFlamerTube.isPickable = false;

    const thNozzle = CreateCylinder(
      "fb-thunder-flamer-tip",
      { height: 0.24, diameter: 0.18, tessellation: 8 },
      scene,
    );
    thNozzle.parent = thPitch;
    thNozzle.rotation.x = Math.PI * 0.5;
    thNozzle.position.set(0, 0, 1.24);
    thNozzle.material = thunderNozzleMat;
    thNozzle.isPickable = false;
    this.thunderFallbacks.push(thFlamerTube, thNozzle);

    // High-contrast 4×4 animated flipbook ThinInstance batches for Thunder Flamethrower:
    // 1) Fire tongues (incandescent yellow-white core + crisp charred edges, 4×4 flipbook)
    // 2) Dark billowing charcoal smoke (4×4 smoke flipbook)
    // 3) Crisp incandescent flying ember sparks (crossed spark streaks)
    const thunderFlameMat = this.createFlipbookMaterial(
      "thunder-flame-jet-mat",
      this.fireFlipbookTex,
      Constants.ALPHA_COMBINE,
    );
    const thunderSmokeMat = this.createFlipbookMaterial(
      "thunder-smoke-jet-mat",
      this.smokeFlipbookTex,
      Constants.ALPHA_COMBINE,
    );
    const thunderEmberMat = this.makeEmissiveMat("thunder-ember-jet-mat", "#FFFFFF", {
      alpha: 0.96,
      backFaceCulling: false,
      freeze: false,
    });
    thunderEmberMat.alphaMode = Constants.ALPHA_ADD;
    thunderEmberMat.disableDepthWrite = true;
    thunderEmberMat.maxSimultaneousLights = 0;
    if (this.goreTextures?.sparkStreak) {
      thunderEmberMat.opacityTexture = this.goreTextures.sparkStreak;
    } else if (this.explosionCoreTex) {
      thunderEmberMat.opacityTexture = this.explosionCoreTex;
    }
    thunderEmberMat.freeze();

    const buildCrispFlameQuadCluster = (meshName: string, mat: Material, size: number): Mesh => {
      const parts: Mesh[] = [];
      for (let p = 0; p < 3; p += 1) {
        const yaw = (p * Math.PI) / 3;
        const tilt = p === 0 ? 0.22 : p === 1 ? -0.24 : 0.16;
        const plane = CreatePlane(
          `${meshName}-lobe-${String(p)}`,
          { width: size, height: size },
          scene,
        );
        plane.rotation.set(tilt, yaw, (p - 1) * 0.18);
        plane.computeWorldMatrix(true);
        parts.push(plane);
      }
      const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false) ?? parts[0];
      if (!merged) {
        throw new Error(`Failed to build ${meshName}`);
      }
      merged.name = meshName;
      merged.material = mat;
      merged.parent = this.entitiesRoot;
      merged.isVisible = true;
      merged.isPickable = false;
      merged.useVertexColors = true;
      merged.thinInstanceEnablePicking = false;
      merged.alwaysSelectAsActiveMesh = false;
      merged.setEnabled(false);
      this.excludeFromGlowLayers(merged);
      this.ownedMeshes.push(merged);
      return merged;
    };

    const thunderFlameBatch = buildCrispFlameQuadCluster(
      "thunder-flame-jet-batch",
      thunderFlameMat,
      0.96,
    );
    thunderFlameBatch.thinInstanceSetBuffer("matrix", this.thunderFlameMatrices, 16, false);
    thunderFlameBatch.thinInstanceSetBuffer("color", this.thunderFlameColors, 4, false);
    thunderFlameBatch.thinInstanceSetBuffer("aFlipFrame", this.thunderFlameFrames, 1, false);
    thunderFlameBatch.thinInstanceCount = 0;
    this.thunderFlameBatchMesh = thunderFlameBatch;

    const thunderSmokeBatch = buildCrispFlameQuadCluster(
      "thunder-smoke-jet-batch",
      thunderSmokeMat,
      1.04,
    );
    thunderSmokeBatch.thinInstanceSetBuffer("matrix", this.thunderSmokeMatrices, 16, false);
    thunderSmokeBatch.thinInstanceSetBuffer("color", this.thunderSmokeColors, 4, false);
    thunderSmokeBatch.thinInstanceSetBuffer("aFlipFrame", this.thunderSmokeFrames, 1, false);
    thunderSmokeBatch.thinInstanceCount = 0;
    this.thunderSmokeBatchMesh = thunderSmokeBatch;

    const thunderEmberBatch = this.createCrossedQuadProto(
      "thunder-ember-jet-batch",
      0.42,
      thunderEmberMat,
    );
    thunderEmberBatch.parent = this.entitiesRoot;
    thunderEmberBatch.isVisible = true;
    thunderEmberBatch.isPickable = false;
    thunderEmberBatch.useVertexColors = true;
    thunderEmberBatch.thinInstanceEnablePicking = false;
    thunderEmberBatch.thinInstanceSetBuffer("matrix", this.thunderEmberMatrices, 16, false);
    thunderEmberBatch.thinInstanceSetBuffer("color", this.thunderEmberColors, 4, false);
    thunderEmberBatch.thinInstanceCount = 0;
    thunderEmberBatch.alwaysSelectAsActiveMesh = false;
    thunderEmberBatch.setEnabled(false);
    this.excludeFromGlowLayers(thunderEmberBatch);
    this.thunderEmberBatchMesh = thunderEmberBatch;

    for (let i = 0; i < MAX_THUNDER_FLAME_PUFFS; i += 1) {
      this.thunderFlamePool.push({
        active: false,
        kind: "fire",
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        dirX: 0,
        dirY: 0,
        dirZ: 1,
        turbPhase: 0,
        turbAxisX: 1,
        turbAxisZ: 0,
        ageSec: 0,
        maxAgeSec: 0.52,
        sizeScale: 1,
        scale: 0.35,
        roll: 0,
        spin: 2.8,
      });
    }

    // 2. Ambulance #274 Rescue Box Truck procedural fallback (disposed once vehicle-ambulance.glb loads)
    const ambWhiteMat = this.makeLitMat("fb-ambulance-white", "#DCE2E8", {
      specular: 0.36,
      maxLights: 4,
      bucket: this.ambulanceFallbackMaterials,
    });
    const ambNavyMat = this.makeLitMat("fb-ambulance-navy", "#1D3C78", {
      specular: 0.28,
      maxLights: 4,
      bucket: this.ambulanceFallbackMaterials,
    });
    const ambCrossMat = this.makeLitMat("fb-ambulance-red", "#D22626", {
      specular: 0.3,
      maxLights: 4,
      bucket: this.ambulanceFallbackMaterials,
    });

    const ambBox = CreateBox("fb-ambulance-box", { width: 2.3, height: 1.72, depth: 3.4 }, scene);
    ambBox.parent = this.ambulanceModelAnchor;
    ambBox.position.set(0, 1.68, -0.95);
    ambBox.material = ambWhiteMat;
    ambBox.isPickable = false;
    const ambCab = CreateBox("fb-ambulance-cab", { width: 2.08, height: 1.15, depth: 1.95 }, scene);
    ambCab.parent = this.ambulanceModelAnchor;
    ambCab.position.set(0, 1.38, 1.65);
    ambCab.material = ambNavyMat;
    ambCab.isPickable = false;
    this.ambulanceFallbackCabMesh = ambCab;
    const ambStripe = CreateBox(
      "fb-ambulance-stripe",
      { width: 2.34, height: 0.28, depth: 3.44 },
      scene,
    );
    ambStripe.parent = this.ambulanceModelAnchor;
    ambStripe.position.set(0, 1.32, -0.95);
    ambStripe.material = ambCrossMat;
    ambStripe.isPickable = false;
    this.ambulanceFallbacks.push(ambBox, ambCab, ambStripe);
    const ambWheelMat = this.makeLitMat("fb-ambulance-wheel", "#20242A", {
      specular: 0.3,
      maxLights: 4,
      bucket: this.ambulanceFallbackMaterials,
    });
    this.buildFallbackVehicleWheels(
      "ambulance",
      "fb-ambulance",
      this.ambulanceModelAnchor,
      ambWheelMat,
      this.ambulanceFallbackNodes,
      this.ambulanceFallbacks,
      [
        { key: "fl", sx: -0.86, sy: 0.56, sz: 2.14, front: true, width: 0.3, diameter: 1.12 },
        { key: "fr", sx: 0.86, sy: 0.56, sz: 2.14, front: true, width: 0.3, diameter: 1.12 },
        { key: "rl", sx: -0.88, sy: 0.56, sz: -1.37, front: false, width: 0.54, diameter: 1.12 },
        { key: "rr", sx: 0.88, sy: 0.56, sz: -1.37, front: false, width: 0.54, diameter: 1.12 },
      ],
    );

    // Pulsing Ambulance #274 roof strobe flashes (non-billboarded parent anchors + local (0,0,0) billboards, 0 lights!)
    this.ambulanceStrobeRedMat = this.makeEmissiveMat("ambulance-strobe-red-mat", "#FF2030", {
      alpha: 0.85,
      backFaceCulling: false,
      freeze: false,
    });
    this.ambulanceStrobeRedMat.alphaMode = Constants.ALPHA_ADD;
    this.ambulanceStrobeRedMat.disableDepthWrite = true;
    this.ambulanceStrobeRedMat.maxSimultaneousLights = 0;
    if (this.explosionCoreTex) {
      this.ambulanceStrobeRedMat.opacityTexture = this.explosionCoreTex;
    }

    this.ambulanceStrobeBlueMat = this.makeEmissiveMat("ambulance-strobe-blue-mat", "#2896FF", {
      alpha: 0.85,
      backFaceCulling: false,
      freeze: false,
    });
    this.ambulanceStrobeBlueMat.alphaMode = Constants.ALPHA_ADD;
    this.ambulanceStrobeBlueMat.disableDepthWrite = true;
    this.ambulanceStrobeBlueMat.maxSimultaneousLights = 0;
    if (this.explosionCoreTex) {
      this.ambulanceStrobeBlueMat.opacityTexture = this.explosionCoreTex;
    }

    const strobeAnchorL = new TransformNode("ambulance-strobe-anchor-l", scene);
    strobeAnchorL.parent = this.ambulanceModelAnchor;
    strobeAnchorL.position.set(-0.4, 2.1, 1.02);
    this.ownedNodes.push(strobeAnchorL);

    this.ambulanceStrobeLeftMesh = CreatePlane("ambulance-strobe-l", { size: 0.62 }, scene);
    this.ambulanceStrobeLeftMesh.parent = strobeAnchorL;
    this.ambulanceStrobeLeftMesh.position.set(0, 0, 0);
    this.ambulanceStrobeLeftMesh.billboardMode = AbstractMesh.BILLBOARDMODE_ALL;
    this.ambulanceStrobeLeftMesh.material = this.ambulanceStrobeRedMat;
    this.ambulanceStrobeLeftMesh.isPickable = false;
    includeMeshInGlow(scene, this.ambulanceStrobeLeftMesh);
    this.ownedMeshes.push(this.ambulanceStrobeLeftMesh);

    const strobeAnchorR = new TransformNode("ambulance-strobe-anchor-r", scene);
    strobeAnchorR.parent = this.ambulanceModelAnchor;
    strobeAnchorR.position.set(0.4, 2.1, 1.02);
    this.ownedNodes.push(strobeAnchorR);

    this.ambulanceStrobeRightMesh = CreatePlane("ambulance-strobe-r", { size: 0.62 }, scene);
    this.ambulanceStrobeRightMesh.parent = strobeAnchorR;
    this.ambulanceStrobeRightMesh.position.set(0, 0, 0);
    this.ambulanceStrobeRightMesh.billboardMode = AbstractMesh.BILLBOARDMODE_ALL;
    this.ambulanceStrobeRightMesh.material = this.ambulanceStrobeBlueMat;
    this.ambulanceStrobeRightMesh.isPickable = false;
    includeMeshInGlow(scene, this.ambulanceStrobeRightMesh);
    this.ownedMeshes.push(this.ambulanceStrobeRightMesh);

    // Expanding golden-emerald Ambulance #274 Healing Pulse ring (0 lights!)
    this.ambulanceHealRingMat = this.makeEmissiveMat("ambulance-heal-ring-mat", "#32E852", {
      alpha: 0.75,
      backFaceCulling: false,
      freeze: false,
    });
    this.ambulanceHealRingMat.alphaMode = Constants.ALPHA_ADD;
    this.ambulanceHealRingMat.disableDepthWrite = true;
    this.ambulanceHealRingMat.maxSimultaneousLights = 0;
    this.ambulanceHealRingMat.zOffset = -1.4;
    if (this.explosionRingTex) {
      this.ambulanceHealRingMat.opacityTexture = this.explosionRingTex;
    }
    this.ambulanceHealRingMesh = CreateGround(
      "ambulance-heal-pulse-ring",
      { width: 2, height: 2, subdivisions: 1 },
      scene,
    );
    this.ambulanceHealRingMesh.parent = this.entitiesRoot;
    this.ambulanceHealRingMesh.material = this.ambulanceHealRingMat;
    this.ambulanceHealRingMesh.rotationQuaternion = new Quaternion();
    this.ambulanceHealRingMesh.isPickable = false;
    this.ambulanceHealRingMesh.setEnabled(false);
    this.excludeFromGlowLayers(this.ambulanceHealRingMesh);
    this.ownedMeshes.push(this.ambulanceHealRingMesh);

    // 3. Lightweight 1P Cab Frame (eye-local A-pillars + top visor + lower dash brow, 0 lights, non-obstructive)
    // Positioned at VEHICLE_CAB_EYE_OFFSETS[vehKind] per vehicle so center sightline over hood/bullbar stays 100% open.
    const cabMat = this.makeEmissiveMat("vehicle-cab-frame-mat", "#141920", {
      freeze: true,
    });
    const cabParts: Mesh[] = [];
    const pillarL = CreateBox("cab-pillar-l", { width: 0.065, height: 0.72, depth: 0.065 }, scene);
    pillarL.position.set(-0.555, 0, 0.62);
    pillarL.rotation.set(0.24, 0, -0.1);
    pillarL.computeWorldMatrix(true);
    cabParts.push(pillarL);

    const pillarR = CreateBox("cab-pillar-r", { width: 0.065, height: 0.72, depth: 0.065 }, scene);
    pillarR.position.set(0.575, 0, 0.62);
    pillarR.rotation.set(0.24, 0, 0.1);
    pillarR.computeWorldMatrix(true);
    cabParts.push(pillarR);

    const visorBar = CreateBox("cab-visor-bar", { width: 1.24, height: 0.065, depth: 0.1 }, scene);
    visorBar.position.set(0.01, 0.315, 0.58);
    visorBar.computeWorldMatrix(true);
    cabParts.push(visorBar);

    const dashLip = CreateBox("cab-dash-lip", { width: 1.24, height: 0.06, depth: 0.12 }, scene);
    dashLip.position.set(0.01, -0.305, 0.56);
    dashLip.computeWorldMatrix(true);
    cabParts.push(dashLip);

    const mergedCab = Mesh.MergeMeshes(cabParts, true, true, undefined, false, false);
    if (mergedCab) {
      mergedCab.name = "vehicle-cab-frame-mesh";
      this.cabFrameMesh = mergedCab;
      mergedCab.parent = this.cabFrameRoot;
      mergedCab.material = cabMat;
      mergedCab.isPickable = false;
      this.excludeFromGlowLayers(mergedCab);
      this.ownedMeshes.push(mergedCab);
    }
  }

  private buildZombiePool(): void {
    const skinMat = this.makeLitMat("zombie-skin-mat", "#9BA69E", {
      maxLights: 2,
      bucket: this.zombieFallbackMaterials,
    });
    const denimMat = this.makeLitMat("zombie-denim-mat", "#2D3F52", {
      maxLights: 2,
      bucket: this.zombieFallbackMaterials,
    });
    const eyeMat = this.makeEmissiveMat("zombie-eye-glow-mat", "#FF7A14", {
      bucket: this.zombieFallbackMaterials,
    });
    const nukerSacMat = this.makeEmissiveMat("zombie-nuker-sac-mat", "#FF3B1F", {
      bucket: this.zombieFallbackMaterials,
    });
    const spitterJawMat = this.makeEmissiveMat("zombie-spitter-jaw-mat", "#5CFF3B", {
      bucket: this.zombieFallbackMaterials,
    });
    const goonCrownMat = this.makeEmissiveMat("zombie-goon-crown-mat", "#FF4A1C", {
      bucket: this.zombieFallbackMaterials,
    });
    const skunkTankMat = this.makeEmissiveMat("zombie-skunk-tank-mat", "#A4FF2E", {
      bucket: this.zombieFallbackMaterials,
    });
    this.zombieRoamerFallbackMats.push(
      this.makeLitMat("zombie-fb-roamer-olive", "#6B6D43", {
        maxLights: 2,
        bucket: this.zombieFallbackMaterials,
      }),
    );
    for (let v = 0; v < ROAMER_CLOTH_CLONE_VARIANTS.length; v += 1) {
      const spec = ROAMER_CLOTH_CLONE_VARIANTS[v];
      if (!spec) continue;
      this.zombieRoamerFallbackMats.push(
        this.makeLitMat(`zombie-fb-roamer-${spec.key}`, spec.solidHex, {
          maxLights: 2,
          bucket: this.zombieFallbackMaterials,
        }),
      );
    }
    const burnFlipTex =
      this.fireFlipbookTex ?? this.goreTextures?.fireballCloud ?? this.groundFireFlameTex;
    const burnMat = this.makeEmissiveMat("zombie-burn-mat", "#FFFFFF", {
      alpha: 0.94,
      backFaceCulling: false,
      freeze: false,
    });
    burnMat.alphaMode = Constants.ALPHA_COMBINE;
    burnMat.disableDepthWrite = true;
    burnMat.maxSimultaneousLights = 0;
    if (burnFlipTex) {
      if (burnFlipTex === this.fireFlipbookTex) {
        burnFlipTex.uScale = 0.25;
        burnFlipTex.vScale = 0.25;
        burnMat.emissiveTexture = burnFlipTex;
        burnMat.opacityTexture = burnFlipTex;
        burnMat.emissiveColor = Color3.Black();
      } else {
        burnMat.opacityTexture = burnFlipTex;
        burnMat.emissiveColor = Color3.FromHexString("#FF8C24");
      }
    }
    burnMat.freeze();

    // Shared prototype meshes for InstancedMesh limbs/heads/eyes (disposed once .glb pools load)
    const headProto = CreateBox(
      "z-head-proto",
      { width: 0.34, height: 0.36, depth: 0.34 },
      this.scene,
    );
    headProto.material = skinMat;
    headProto.isVisible = false;
    headProto.isPickable = false;

    const eyeProto = CreateSphere("z-eye-proto", { diameter: 0.095, segments: 5 }, this.scene);
    eyeProto.material = eyeMat;
    eyeProto.isVisible = false;
    eyeProto.isPickable = false;

    const armProto = CreateBox(
      "z-arm-proto",
      { width: 0.16, height: 0.66, depth: 0.16 },
      this.scene,
    );
    armProto.material = skinMat;
    armProto.isVisible = false;
    armProto.isPickable = false;

    const legProto = CreateBox("z-leg-proto", { width: 0.2, height: 0.78, depth: 0.2 }, this.scene);
    legProto.material = denimMat;
    legProto.isVisible = false;
    legProto.isPickable = false;

    const nukerSacProto = CreateSphere(
      "z-nuker-sac-proto",
      { diameter: 0.54, segments: 6 },
      this.scene,
    );
    nukerSacProto.material = nukerSacMat;
    nukerSacProto.isVisible = false;
    nukerSacProto.isPickable = false;

    const spitterJawProto = CreateBox(
      "z-spitter-jaw-proto",
      { width: 0.28, height: 0.18, depth: 0.26 },
      this.scene,
    );
    spitterJawProto.material = spitterJawMat;
    spitterJawProto.isVisible = false;
    spitterJawProto.isPickable = false;

    const goonCrownProto = CreateCylinder(
      "z-goon-crown-proto",
      { height: 0.34, diameterTop: 0.04, diameterBottom: 0.36, tessellation: 5 },
      this.scene,
    );
    goonCrownProto.material = goonCrownMat;
    goonCrownProto.isVisible = false;
    goonCrownProto.isPickable = false;

    const skunkTankProto = CreateCylinder(
      "z-skunk-tank-proto",
      { height: 0.52, diameter: 0.3, tessellation: 8 },
      this.scene,
    );
    skunkTankProto.material = skunkTankMat;
    skunkTankProto.isVisible = false;
    skunkTankProto.isPickable = false;

    // High-contrast multi-angle 4×4 animated flame-tongue cluster for burning zombies (zero soft orange spheres!)
    const burnLobeSpecs: readonly {
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly size: number;
      readonly rx: number;
      readonly ry: number;
      readonly rz: number;
      readonly hex: string;
    }[] = [
      { x: 0.0, y: 0.02, z: 0.0, size: 1.05, rx: 0.08, ry: 0.0, rz: 0.06, hex: "#FFFFFF" },
      { x: 0.14, y: 0.08, z: 0.12, size: 0.92, rx: -0.1, ry: 1.05, rz: -0.08, hex: "#FFE8C0" },
      { x: -0.14, y: 0.12, z: -0.1, size: 0.88, rx: 0.12, ry: 2.1, rz: 0.08, hex: "#FFD6A0" },
      { x: 0.05, y: 0.34, z: -0.08, size: 0.72, rx: -0.06, ry: 0.55, rz: 0.1, hex: "#FFBA80" },
    ];
    const burnLobes: Mesh[] = [];
    for (let i = 0; i < burnLobeSpecs.length; i += 1) {
      const sp = burnLobeSpecs[i];
      if (!sp) continue;
      const puff = CreatePlane(`z-burn-lobe-${String(i)}`, { size: sp.size }, this.scene);
      puff.position.set(sp.x, sp.y, sp.z);
      puff.rotation.set(sp.rx, sp.ry, sp.rz);
      bakeVertexColor(puff, sp.hex);
      puff.computeWorldMatrix(true);
      burnLobes.push(puff);
    }
    const burnProto =
      Mesh.MergeMeshes(burnLobes, true, true, undefined, false, false) ?? burnLobes[0];
    if (!burnProto) {
      throw new Error("Failed to build z-burn-proto mesh");
    }
    burnProto.name = "z-burn-proto";
    burnProto.material = burnMat;
    burnProto.useVertexColors = true;
    burnProto.isVisible = false;
    burnProto.isPickable = false;
    this.excludeFromGlowLayers(burnProto);
    this.zombieBurnProto = burnProto;
    this.ownedMeshes.push(burnProto);

    this.zombieFallbackMeshes.push(
      headProto,
      eyeProto,
      armProto,
      legProto,
      nukerSacProto,
      spitterJawProto,
      goonCrownProto,
      skunkTankProto,
    );

    for (let i = 0; i < MAX_POOLED_ZOMBIES; i += 1) {
      const root = new TransformNode(`zombie-slot-${String(i)}`, this.scene);
      root.parent = this.entitiesRoot;
      root.setEnabled(false);
      this.zombieFallbackNodes.push(root);

      const bodyPivot = new TransformNode(`zombie-body-${String(i)}`, this.scene);
      bodyPivot.parent = root;
      bodyPivot.position.y = 0.78;
      this.zombieFallbackNodes.push(bodyPivot);

      const torso = CreateBox(
        `zombie-torso-${String(i)}`,
        { width: 0.56, height: 0.7, depth: 0.34 },
        this.scene,
      );
      torso.parent = bodyPivot;
      torso.position.y = 0.35;
      torso.material = this.zombieTorsoMats.roamer;
      torso.isPickable = false;
      this.zombieFallbackMeshes.push(torso);

      const head = headProto.createInstance(`zombie-head-${String(i)}`);
      head.parent = bodyPivot;
      head.position.set(0, 0.88, 0.04);
      head.isPickable = false;
      this.zombieFallbackMeshes.push(head);

      const eyeLeft = eyeProto.createInstance(`zombie-eyel-${String(i)}`);
      eyeLeft.parent = head;
      eyeLeft.position.set(-0.085, 0.03, 0.17);
      eyeLeft.isPickable = false;
      this.zombieFallbackMeshes.push(eyeLeft);

      const eyeRight = eyeProto.createInstance(`zombie-eyer-${String(i)}`);
      eyeRight.parent = head;
      eyeRight.position.set(0.085, 0.03, 0.17);
      eyeRight.isPickable = false;
      this.zombieFallbackMeshes.push(eyeRight);

      const armLeft = new TransformNode(`zombie-arml-${String(i)}`, this.scene);
      armLeft.parent = bodyPivot;
      armLeft.position.set(-0.37, 0.62, 0.04);
      this.zombieFallbackNodes.push(armLeft);
      const armLeftMesh = armProto.createInstance(`zombie-arml-m-${String(i)}`);
      armLeftMesh.parent = armLeft;
      armLeftMesh.position.y = -0.28;
      armLeftMesh.isPickable = false;
      this.zombieFallbackMeshes.push(armLeftMesh);

      const armRight = new TransformNode(`zombie-armr-${String(i)}`, this.scene);
      armRight.parent = bodyPivot;
      armRight.position.set(0.37, 0.62, 0.04);
      this.zombieFallbackNodes.push(armRight);
      const armRightMesh = armProto.createInstance(`zombie-armr-m-${String(i)}`);
      armRightMesh.parent = armRight;
      armRightMesh.position.y = -0.28;
      armRightMesh.isPickable = false;
      this.zombieFallbackMeshes.push(armRightMesh);

      const legLeft = new TransformNode(`zombie-legl-${String(i)}`, this.scene);
      legLeft.parent = root;
      legLeft.position.set(-0.15, 0.78, 0);
      this.zombieFallbackNodes.push(legLeft);
      const legLeftMesh = legProto.createInstance(`zombie-legl-m-${String(i)}`);
      legLeftMesh.parent = legLeft;
      legLeftMesh.position.y = -0.39;
      legLeftMesh.isPickable = false;
      this.zombieFallbackMeshes.push(legLeftMesh);

      const legRight = new TransformNode(`zombie-legr-${String(i)}`, this.scene);
      legRight.parent = root;
      legRight.position.set(0.15, 0.78, 0);
      this.zombieFallbackNodes.push(legRight);
      const legRightMesh = legProto.createInstance(`zombie-legr-m-${String(i)}`);
      legRightMesh.parent = legRight;
      legRightMesh.position.y = -0.39;
      legRightMesh.isPickable = false;
      this.zombieFallbackMeshes.push(legRightMesh);

      const nukerSac = nukerSacProto.createInstance(`zombie-nuker-${String(i)}`);
      nukerSac.parent = bodyPivot;
      nukerSac.position.set(0, 0.36, 0.22);
      nukerSac.isPickable = false;
      nukerSac.setEnabled(false);
      this.zombieFallbackMeshes.push(nukerSac);

      const spitterJaw = spitterJawProto.createInstance(`zombie-spitter-${String(i)}`);
      spitterJaw.parent = head;
      spitterJaw.position.set(0, -0.11, 0.12);
      spitterJaw.isPickable = false;
      spitterJaw.setEnabled(false);
      this.zombieFallbackMeshes.push(spitterJaw);

      const goonCrown = goonCrownProto.createInstance(`zombie-goon-crown-${String(i)}`);
      goonCrown.parent = head;
      goonCrown.position.set(0, 0.26, 0);
      goonCrown.isPickable = false;
      goonCrown.setEnabled(false);
      this.zombieFallbackMeshes.push(goonCrown);

      const skunkTank = skunkTankProto.createInstance(`zombie-skunk-tank-${String(i)}`);
      skunkTank.parent = bodyPivot;
      skunkTank.position.set(0, 0.42, -0.26);
      skunkTank.isPickable = false;
      skunkTank.setEnabled(false);
      this.zombieFallbackMeshes.push(skunkTank);

      const burnHalo = burnProto.createInstance(`zombie-burn-${String(i)}`);
      burnHalo.parent = root;
      burnHalo.position.y = 1.24;
      burnHalo.isPickable = false;
      burnHalo.setEnabled(false);
      this.zombieFallbackMeshes.push(burnHalo);

      this.zombieSlots.push({
        root,
        bodyPivot,
        torso,
        head,
        eyeLeft,
        eyeRight,
        armLeft,
        armRight,
        legLeft,
        legRight,
        nukerSac,
        spitterJaw,
        goonCrown,
        skunkTank,
        burnHalo,
        active: false,
        lastKind: null,
        lastRoamerVariant: -1,
        headPoppedApplied: false,
        armLeftSevered: false,
        armRightSevered: false,
        eyeFlareApplied: false,
      });
    }

    // 2 pooled unlit ground shockwave rings for Goon telegraphed slam windup & impact burst (0 extra lights)
    for (let g = 0; g < MAX_GOON_SLAM_RINGS; g += 1) {
      const ringMat = this.makeEmissiveMat(`goon-slam-ring-mat-${String(g)}`, "#FF4A1C", {
        alpha: 0.68,
        backFaceCulling: false,
        freeze: false,
      });
      ringMat.disableDepthWrite = true;
      ringMat.alphaMode = Constants.ALPHA_ADD;
      ringMat.maxSimultaneousLights = 0;
      ringMat.zOffset = -1.45;
      if (this.explosionRingTex) {
        ringMat.opacityTexture = this.explosionRingTex;
      }
      const ringMesh = CreateGround(
        `goon-slam-ring-${String(g)}`,
        { width: 2, height: 2, subdivisions: 1 },
        this.scene,
      );
      ringMesh.parent = this.entitiesRoot;
      ringMesh.material = ringMat;
      ringMesh.rotationQuaternion = new Quaternion();
      ringMesh.isPickable = false;
      ringMesh.setEnabled(false);
      this.excludeFromGlowLayers(ringMesh);
      this.ownedMeshes.push(ringMesh);
      this.goonSlamRingSlots.push({ mesh: ringMesh, mat: ringMat, active: false });
    }
  }

  private buildZombieLodBatch(): void {
    const scene = this.scene;
    const lodMat = new StandardMaterial("zombie-lod-batch-mat", scene);
    lodMat.diffuseColor = Color3.White();
    lodMat.specularColor = new Color3(0.14, 0.14, 0.14);
    lodMat.specularPower = 24;
    lodMat.maxSimultaneousLights = 2;
    lodMat.freeze();
    this.ownedMaterials.push(lodMat);

    this.zombieLodBatchMesh = this.buildLodFigure(
      "zombie-lod-batch",
      lodMat,
      false,
      this.zombieLodMatrices,
      this.zombieLodColors,
    );
    this.corpseLodBatchMesh = this.buildLodFigure(
      "corpse-lod-batch",
      lodMat,
      true,
      this.corpseLodMatrices,
      this.corpseLodColors,
    );
  }

  private commitLodFigures(mesh: Mesh, count: number): void {
    if (count > 0) {
      mesh.thinInstanceCount = count;
      mesh.alwaysSelectAsActiveMesh = true;
      if (!mesh.isEnabled()) {
        mesh.setEnabled(true);
      }
      mesh.thinInstanceBufferUpdated("matrix");
      mesh.thinInstanceBufferUpdated("color");
    } else if (mesh.isEnabled()) {
      this.clearThinPool(mesh);
    }
  }

  /** `limp`: arms fallen to the sides and legs apart, for bodies on the ground. */
  private buildLodFigure(
    name: string,
    lodMat: StandardMaterial,
    limp: boolean,
    matrices: Float32Array,
    colors: Float32Array,
  ): Mesh {
    const scene = this.scene;
    // Sculpted ~192-tri hunched humanoid silhouette (1 single ThinInstance draw call for ALL mid/far zombies & settled distant corpses!)
    const parts: Mesh[] = [];
    const pelvis = CreateBox("z-lod-pelvis", { width: 0.42, height: 0.22, depth: 0.24 }, scene);
    pelvis.position.set(0, 0.82, 0);
    pelvis.computeWorldMatrix(true);
    parts.push(pelvis);

    const torso = CreateCylinder(
      "z-lod-torso",
      { height: 0.62, diameterTop: 0.48, diameterBottom: 0.34, tessellation: 6 },
      scene,
    );
    torso.position.set(0, 1.18, 0.08);
    torso.rotation.x = 0.28;
    torso.computeWorldMatrix(true);
    parts.push(torso);

    const shoulders = CreateBox("z-lod-shldr", { width: 0.62, height: 0.18, depth: 0.28 }, scene);
    shoulders.position.set(0, 1.44, 0.15);
    shoulders.rotation.x = 0.24;
    shoulders.computeWorldMatrix(true);
    parts.push(shoulders);

    const head = CreateSphere("z-lod-head", { diameter: 0.32, segments: 3 }, scene);
    head.position.set(0, 1.68, 0.22);
    head.computeWorldMatrix(true);
    parts.push(head);

    for (const sx of [-1, 1]) {
      const upperArm = CreateBox(
        `z-lod-uarm-${String(sx)}`,
        { width: 0.15, height: 0.38, depth: 0.15 },
        scene,
      );
      if (limp) {
        upperArm.position.set(sx * 0.4, 1.28, 0.08);
        upperArm.rotation.set(0, 0, sx * 0.5);
      } else {
        upperArm.position.set(sx * 0.36, 1.32, 0.26);
        upperArm.rotation.set(-0.68, 0, sx * 0.22);
      }
      upperArm.computeWorldMatrix(true);
      parts.push(upperArm);

      const forearm = CreateBox(
        `z-lod-farm-${String(sx)}`,
        { width: 0.12, height: 0.36, depth: 0.12 },
        scene,
      );
      if (limp) {
        forearm.position.set(sx * 0.56, 0.98, 0.06);
        forearm.rotation.set(0, 0, sx * (0.42 + sx * 0.2));
      } else {
        forearm.position.set(sx * 0.34, 1.16, 0.52);
        forearm.rotation.set(-1.18, 0, sx * 0.12);
      }
      forearm.computeWorldMatrix(true);
      parts.push(forearm);

      const thigh = CreateBox(
        `z-lod-thigh-${String(sx)}`,
        { width: 0.19, height: 0.44, depth: 0.2 },
        scene,
      );
      thigh.position.set(sx * 0.15, 0.6, sx * 0.05);
      thigh.rotation.x = sx * 0.16;
      thigh.computeWorldMatrix(true);
      parts.push(thigh);

      const shin = CreateBox(
        `z-lod-shin-${String(sx)}`,
        { width: 0.15, height: 0.42, depth: 0.16 },
        scene,
      );
      shin.position.set(sx * 0.15, 0.21, -sx * 0.04);
      shin.rotation.x = -sx * 0.12;
      shin.computeWorldMatrix(true);
      parts.push(shin);
    }

    const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false) ?? pelvis;
    merged.name = name;
    merged.parent = this.entitiesRoot;
    merged.material = lodMat;
    merged.isVisible = true;
    merged.isPickable = false;
    merged.useVertexColors = true;
    merged.thinInstanceEnablePicking = false;
    merged.thinInstanceSetBuffer("matrix", matrices, 16, false);
    merged.thinInstanceSetBuffer("color", colors, 4, false);
    merged.thinInstanceCount = 0;
    merged.alwaysSelectAsActiveMesh = false;
    merged.setEnabled(false);
    this.excludeFromGlowLayers(merged);
    this.ownedMeshes.push(merged);
    return merged;
  }

  private buildBossFallbacksAndAuras(): void {
    const obsidianMat = this.makeLitMat("fb-boss-obsidian", "#261E22", {
      specular: 0.28,
      maxLights: 4,
      bucket: this.bossFallbackMaterials,
    });
    const boneMat = this.makeLitMat("fb-boss-bone", "#E5DDD0", {
      specular: 0.16,
      maxLights: 4,
      bucket: this.bossFallbackMaterials,
    });
    const pustuleMat = this.makeEmissiveMat("fb-boss-pustule", "#FF1E26", {
      bucket: this.bossFallbackMaterials,
    });

    const torso = CreateBox("fb-boss-torso", { width: 2.3, height: 2.2, depth: 1.5 }, this.scene);
    torso.parent = this.bossBodyPivot;
    torso.position.set(0, 2.2, 0);
    torso.material = obsidianMat;
    torso.isPickable = false;

    const ribs = CreateBox("fb-boss-ribs", { width: 1.45, height: 1.35, depth: 0.35 }, this.scene);
    ribs.parent = this.bossBodyPivot;
    ribs.position.set(0, 2.05, 0.72);
    ribs.material = boneMat;
    ribs.isPickable = false;

    const head = CreateSphere("fb-boss-head", { diameter: 0.82, segments: 8 }, this.scene);
    head.parent = this.bossBodyPivot;
    head.position.set(0, 2.75, 0.82);
    head.material = boneMat;
    head.isPickable = false;

    const leftArm = CreateBox(
      "fb-boss-arml",
      { width: 0.65, height: 2.3, depth: 0.65 },
      this.scene,
    );
    leftArm.parent = this.bossBodyPivot;
    leftArm.position.set(-1.55, 1.85, 0.25);
    leftArm.rotation.z = 0.2;
    leftArm.material = obsidianMat;
    leftArm.isPickable = false;

    const rightArm = CreateBox(
      "fb-boss-armr",
      { width: 0.65, height: 2.3, depth: 0.65 },
      this.scene,
    );
    rightArm.parent = this.bossBodyPivot;
    rightArm.position.set(1.55, 1.85, 0.25);
    rightArm.rotation.z = -0.2;
    rightArm.material = obsidianMat;
    rightArm.isPickable = false;

    const leftLeg = CreateBox(
      "fb-boss-legl",
      { width: 0.68, height: 1.3, depth: 0.75 },
      this.scene,
    );
    leftLeg.parent = this.bossBodyPivot;
    leftLeg.position.set(-0.62, 0.65, 0);
    leftLeg.material = obsidianMat;
    leftLeg.isPickable = false;

    const rightLeg = CreateBox(
      "fb-boss-legr",
      { width: 0.68, height: 1.3, depth: 0.75 },
      this.scene,
    );
    rightLeg.parent = this.bossBodyPivot;
    rightLeg.position.set(0.62, 0.65, 0);
    rightLeg.material = obsidianMat;
    rightLeg.isPickable = false;

    const pustuleL = CreateSphere("fb-boss-pustule-l", { diameter: 1.05, segments: 8 }, this.scene);
    pustuleL.parent = this.bossBodyPivot;
    pustuleL.position.set(0.98, 3.63, 0.26);
    pustuleL.material = pustuleMat;
    pustuleL.isPickable = false;
    includeMeshInGlow(this.scene, pustuleL);

    const pustuleC = CreateSphere("fb-boss-pustule-c", { diameter: 1.15, segments: 8 }, this.scene);
    pustuleC.parent = this.bossBodyPivot;
    pustuleC.position.set(0.08, 3.61, 0.46);
    pustuleC.material = pustuleMat;
    pustuleC.isPickable = false;
    includeMeshInGlow(this.scene, pustuleC);

    this.bossFallbacks.push(
      torso,
      ribs,
      head,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      pustuleL,
      pustuleC,
    );

    // Slob Boss Ground Slam warning telegraph disc & exploding crimson-orange shockwave torus
    this.bossSlamRingMat = this.makeEmissiveMat("boss-slam-ring-mat", "#FF2E1E", {
      alpha: 0.78,
      freeze: false,
    });
    this.bossSlamRingMat.disableDepthWrite = true;
    this.bossSlamRingMesh = CreateTorus(
      "boss-slam-ring",
      { diameter: 2, thickness: 0.14, tessellation: 28 },
      this.scene,
    );
    this.bossSlamRingMesh.parent = this.entitiesRoot;
    this.bossSlamRingMesh.material = this.bossSlamRingMat;
    this.bossSlamRingMesh.rotationQuaternion = new Quaternion();
    this.bossSlamRingMesh.isPickable = false;
    this.bossSlamRingMesh.setEnabled(false);
    this.ownedMeshes.push(this.bossSlamRingMesh);

    this.bossSlamDiscMat = this.makeEmissiveMat("boss-slam-disc-mat", "#FF2B1A", {
      alpha: 0.2,
      backFaceCulling: false,
      freeze: false,
    });
    this.bossSlamDiscMat.disableDepthWrite = true;
    this.bossSlamDiscMat.zOffset = -1.2;
    this.bossSlamDiscMesh = CreateGround(
      "boss-slam-disc",
      { width: 2, height: 2, subdivisions: 1 },
      this.scene,
    );
    this.bossSlamDiscMesh.parent = this.entitiesRoot;
    this.bossSlamDiscMesh.material = this.bossSlamDiscMat;
    this.bossSlamDiscMesh.rotationQuaternion = new Quaternion();
    this.bossSlamDiscMesh.isPickable = false;
    this.bossSlamDiscMesh.setEnabled(false);
    this.ownedMeshes.push(this.bossSlamDiscMesh);

    // Slob Boss Bull Rush terrain-conforming multi-segment crimson-amber warning corridor
    this.bossChargeLaneMat = this.makeEmissiveMat("boss-charge-lane-mat", "#FF2848", {
      alpha: 0.78,
      backFaceCulling: false,
      freeze: false,
    });
    this.bossChargeLaneMat.alphaMode = Constants.ALPHA_ADD;
    this.bossChargeLaneMat.disableDepthWrite = true;
    this.bossChargeLaneMat.zOffset = -1.35;
    if (this.chargeLaneTex) {
      this.bossChargeLaneMat.emissiveTexture = this.chargeLaneTex;
      this.bossChargeLaneMat.opacityTexture = this.chargeLaneTex;
      this.bossChargeLaneMat.emissiveColor = Color3.Black();
    }
    this.bossChargeLaneMesh = this.buildBossChargeLaneRibbon();
    this.bossChargeLaneMesh.parent = this.entitiesRoot;
    this.bossChargeLaneMesh.material = this.bossChargeLaneMat;
    this.bossChargeLaneMesh.isPickable = false;
    this.bossChargeLaneMesh.setEnabled(false);
    includeMeshInGlow(this.scene, this.bossChargeLaneMesh);
    this.ownedMeshes.push(this.bossChargeLaneMesh);

    // Crackling overload arcs around Slob Boss during charge-stun
    for (let a = 0; a < BOSS_STUN_ARC_COUNT; a += 1) {
      const arc = this.lightningTendrilProto.createInstance(`boss-stun-arc-${String(a)}`);
      arc.parent = this.bossBodyPivot;
      arc.rotationQuaternion = new Quaternion();
      arc.isPickable = false;
      arc.setEnabled(false);
      this.ownedMeshes.push(arc);
      this.bossStunArcs.push(arc);
    }
  }

  private buildDroneFallbacks(): void {
    const bodyMat = this.makeLitMat("fb-drone-body", "#1E2226", {
      specular: 0.4,
      maxLights: 4,
      bucket: this.droneFallbackMaterials,
    });
    const amberMat = this.makeLitMat("fb-drone-amber", "#F59E20", {
      emissiveHex: "#5A3605",
      maxLights: 4,
      bucket: this.droneFallbackMaterials,
    });
    const eyeMat = this.makeEmissiveMat("fb-drone-eye", "#FFD866", {
      bucket: this.droneFallbackMaterials,
    });

    const core = CreateBox("fb-drone-core", { width: 0.42, height: 0.24, depth: 0.54 }, this.scene);
    core.parent = this.droneModelAnchor;
    core.material = bodyMat;
    core.isPickable = false;

    const booms = CreateBox(
      "fb-drone-booms",
      { width: 0.96, height: 0.08, depth: 0.12 },
      this.scene,
    );
    booms.parent = this.droneModelAnchor;
    booms.material = bodyMat;
    booms.isPickable = false;

    const finL = CreateBox("fb-drone-finl", { width: 0.06, height: 0.34, depth: 0.28 }, this.scene);
    finL.parent = this.droneModelAnchor;
    finL.position.set(-0.18, 0.18, -0.05);
    finL.rotation.z = 0.25;
    finL.material = amberMat;
    finL.isPickable = false;

    const finR = CreateBox("fb-drone-finr", { width: 0.06, height: 0.34, depth: 0.28 }, this.scene);
    finR.parent = this.droneModelAnchor;
    finR.position.set(0.18, 0.18, -0.05);
    finR.rotation.z = -0.25;
    finR.material = amberMat;
    finR.isPickable = false;

    const eye = CreateSphere("fb-drone-eye-m", { diameter: 0.14, segments: 6 }, this.scene);
    eye.parent = this.droneModelAnchor;
    eye.position.set(0, -0.02, 0.28);
    eye.material = eyeMat;
    eye.isPickable = false;
    includeMeshInGlow(this.scene, eye);

    this.droneFallbacks.push(core, booms, finL, finR, eye);
  }

  private buildBossChargeLaneRibbon(): Mesh {
    const rows = BOSS_CHARGE_LANE_SEGMENTS + 1;
    const cols = 3;
    const normals = new Float32Array(rows * cols * 3);
    const uvs = new Float32Array(rows * cols * 2);
    const indices: number[] = [];

    for (let r = 0; r < rows; r += 1) {
      const v = r / BOSS_CHARGE_LANE_SEGMENTS;
      for (let c = 0; c < cols; c += 1) {
        const idx = r * cols + c;
        const pOff = idx * 3;
        this.bossChargeLanePositions[pOff] = (c - 1) * 0.5;
        this.bossChargeLanePositions[pOff + 1] = 0.16;
        this.bossChargeLanePositions[pOff + 2] = v;
        normals[pOff] = 0;
        normals[pOff + 1] = 1;
        normals[pOff + 2] = 0;
        const uOff = idx * 2;
        uvs[uOff] = c * 0.5;
        uvs[uOff + 1] = v;
      }
      if (r < BOSS_CHARGE_LANE_SEGMENTS) {
        for (let c = 0; c < cols - 1; c += 1) {
          const i0 = r * cols + c;
          const i1 = i0 + 1;
          const i2 = i0 + cols;
          const i3 = i2 + 1;
          indices.push(i0, i2, i1, i1, i2, i3);
        }
      }
    }

    const mesh = new Mesh("boss-charge-lane", this.scene);
    const vd = new VertexData();
    vd.positions = this.bossChargeLanePositions;
    vd.normals = normals;
    vd.uvs = uvs;
    vd.indices = indices;
    vd.applyToMesh(mesh, true);
    return mesh;
  }

  private sampleSurfaceWaterY(x: number, z: number): number {
    // Matches worldBuilder basin water planes: drill-pit (-0.32), marsh basins (MARSH_WATER_LEVEL_Y = -0.46)
    const dxDrill = x / 18;
    const dzDrill = (z - 30) / 10;
    if (dxDrill * dxDrill + dzDrill * dzDrill <= 1.05) {
      return -0.32;
    }
    return MARSH_WATER_LEVEL_Y;
  }

  private sampleCraterAwareWaterY(x: number, z: number): number {
    const dxCrater = x / 14;
    const dzCrater = (z - 56) / 8;
    if (dxCrater * dxCrater + dzCrater * dzCrater <= 1.08) {
      return -0.78;
    }
    return this.sampleSurfaceWaterY(x, z);
  }

  private updateBossChargeLaneGeometry(
    originX: number,
    originZ: number,
    dirX: number,
    dirZ: number,
    length: number,
    width: number,
  ): void {
    if (
      Math.abs(originX - this.bossChargeLaneCacheOriginX) < 1e-3 &&
      Math.abs(originZ - this.bossChargeLaneCacheOriginZ) < 1e-3 &&
      Math.abs(dirX - this.bossChargeLaneCacheDirX) < 1e-4 &&
      Math.abs(dirZ - this.bossChargeLaneCacheDirZ) < 1e-4 &&
      Math.abs(length - this.bossChargeLaneCacheLen) < 1e-3 &&
      Math.abs(width - this.bossChargeLaneCacheWidth) < 1e-3
    ) {
      return;
    }
    this.bossChargeLaneCacheOriginX = originX;
    this.bossChargeLaneCacheOriginZ = originZ;
    this.bossChargeLaneCacheDirX = dirX;
    this.bossChargeLaneCacheDirZ = dirZ;
    this.bossChargeLaneCacheLen = length;
    this.bossChargeLaneCacheWidth = width;

    const halfW = width * 0.5;
    const rightX = dirZ;
    const rightZ = -dirX;
    const pos = this.bossChargeLanePositions;
    let pOff = 0;

    for (let r = 0; r <= BOSS_CHARGE_LANE_SEGMENTS; r += 1) {
      const dist = (r / BOSS_CHARGE_LANE_SEGMENTS) * length;
      const cx = originX + dirX * dist;
      const cz = originZ + dirZ * dist;
      for (let c = 0; c < 3; c += 1) {
        const lat = (c - 1) * halfW;
        const vx = cx + rightX * lat;
        const vz = cz + rightZ * lat;
        const groundY = sampleTerrainHeight(vx, vz);
        const waterY = this.sampleCraterAwareWaterY(vx, vz);
        pos[pOff] = vx;
        pos[pOff + 1] = Math.max(groundY, waterY) + 0.16;
        pos[pOff + 2] = vz;
        pOff += 3;
      }
    }

    this.bossChargeLaneMesh.updateVerticesData(VertexBuffer.PositionKind, pos);
    this.bossChargeLaneMesh.refreshBoundingInfo();
  }

  private createLumpProto(name: string, mat: StandardMaterial, options: LumpOptions): Mesh {
    const mesh = new Mesh(name, this.scene);
    buildLumpVertexData(options).applyToMesh(mesh);
    mesh.material = mat;
    mesh.useVertexColors = true;
    mesh.hasVertexAlpha = false;
    mesh.isVisible = false;
    mesh.isPickable = false;
    this.ownedMeshes.push(mesh);
    return mesh;
  }

  private createCrossedSparkProto(name: string, mat: StandardMaterial): Mesh {
    const planeA = CreatePlane(`${name}-a`, { width: 1, height: 1 }, this.scene);
    planeA.computeWorldMatrix(true);
    const planeB = CreatePlane(`${name}-b`, { width: 1, height: 1 }, this.scene);
    planeB.rotation.y = Math.PI * 0.5;
    planeB.computeWorldMatrix(true);
    const merged =
      Mesh.MergeMeshes([planeA, planeB], true, true, undefined, false, false) ?? planeA;
    merged.name = name;
    merged.material = mat;
    merged.isVisible = false;
    merged.isPickable = false;
    this.excludeFromGlowLayers(merged);
    this.ownedMeshes.push(merged);
    return merged;
  }

  private createCrossedQuadProto(
    name: string,
    size: number,
    mat: Material,
    options?: {
      readonly includeGlow?: boolean;
      readonly addHorizontalPlane?: boolean;
    },
  ): Mesh {
    const planeA = CreatePlane(`${name}-a`, { size }, this.scene);
    planeA.computeWorldMatrix(true);
    const planeB = CreatePlane(`${name}-b`, { size }, this.scene);
    planeB.rotation.y = Math.PI * 0.5;
    planeB.computeWorldMatrix(true);
    const parts: Mesh[] = [planeA, planeB];
    if (options?.addHorizontalPlane) {
      const planeC = CreatePlane(`${name}-c`, { size }, this.scene);
      planeC.rotation.x = Math.PI * 0.5;
      planeC.computeWorldMatrix(true);
      parts.push(planeC);
    }
    const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false) ?? planeA;
    merged.name = name;
    merged.material = mat;
    merged.billboardMode = AbstractMesh.BILLBOARDMODE_NONE;
    merged.isVisible = false;
    merged.isPickable = false;
    if (options?.includeGlow) {
      includeMeshInGlow(this.scene, merged);
    } else {
      this.excludeFromGlowLayers(merged);
    }
    this.ownedMeshes.push(merged);
    return merged;
  }

  /** Single quad for batches whose instances are turned towards the camera when written. */
  private createFacingQuadProto(name: string, mat: Material): Mesh {
    const quad = CreatePlane(name, { size: 1 }, this.scene);
    quad.material = mat;
    quad.isPickable = false;
    this.excludeFromGlowLayers(quad);
    this.ownedMeshes.push(quad);
    return quad;
  }

  private buildVfxPools(): void {
    const fireTex = this.goreTextures?.fireballCloud ?? null;
    const scorchTex = this.goreTextures?.blastScorch ?? null;

    // 1. Tumbling 3D Frag Grenade Pool (faceted olive+crimson fallback disposed when frag-grenade.glb loads)
    const grenadeFbMat = this.makeLitMat("proj-grenade-fb-mat", "#FFFFFF", {
      specular: 0.34,
      maxLights: 2,
      bucket: this.grenadeFallbackMaterials,
    });
    const fbBody = CreateCylinder(
      "proj-grenade-fb-body",
      { height: 0.17, diameterTop: 0.11, diameterBottom: 0.125, tessellation: 8 },
      this.scene,
    );
    bakeVertexColor(fbBody, "#3F4D34");
    fbBody.computeWorldMatrix(true);
    const fbNeck = CreateCylinder(
      "proj-grenade-fb-neck",
      { height: 0.055, diameterTop: 0.052, diameterBottom: 0.06, tessellation: 6 },
      this.scene,
    );
    fbNeck.position.y = 0.1;
    bakeVertexColor(fbNeck, "#6E7882");
    fbNeck.computeWorldMatrix(true);
    const fbSpoon = CreateBox(
      "proj-grenade-fb-spoon",
      { width: 0.024, height: 0.17, depth: 0.024 },
      this.scene,
    );
    fbSpoon.position.set(0.068, 0.02, 0);
    bakeVertexColor(fbSpoon, "#D92820");
    fbSpoon.computeWorldMatrix(true);
    const grenadeProto =
      Mesh.MergeMeshes([fbBody, fbNeck, fbSpoon], true, true, undefined, false, false) ?? fbBody;
    grenadeProto.name = "proj-grenade-proto";
    grenadeProto.material = grenadeFbMat;
    grenadeProto.isVisible = false;
    grenadeProto.isPickable = false;
    this.grenadeFallbackProto = grenadeProto;

    // 40 mm launcher round: brass case, olive body, dull ogive. Flies nose first along +Z.
    const shellMat = this.makeLitMat("proj-grenade-shell-mat", "#FFFFFF", {
      specular: 0.4,
      maxLights: 2,
    });
    const shellParts: Mesh[] = [];
    for (const part of [
      { name: "case", height: 0.034, bottom: 0.044, top: 0.044, z: -0.036, hex: "#8A6A2E" },
      { name: "body", height: 0.036, bottom: 0.041, top: 0.041, z: -0.001, hex: "#4A5535" },
      { name: "ogive", height: 0.034, bottom: 0.04, top: 0.014, z: 0.034, hex: "#A88B3C" },
    ]) {
      const mesh = CreateCylinder(
        `proj-grenade-shell-${part.name}`,
        {
          height: part.height,
          diameterBottom: part.bottom,
          diameterTop: part.top,
          tessellation: 12,
        },
        this.scene,
      );
      mesh.rotation.x = Math.PI * 0.5;
      mesh.position.z = part.z;
      bakeVertexColor(mesh, part.hex);
      mesh.computeWorldMatrix(true);
      shellParts.push(mesh);
    }
    const shellProto = Mesh.MergeMeshes(shellParts, true, true, undefined, false, false);
    if (!shellProto) {
      throw new Error("Failed to build the launcher round");
    }
    shellProto.name = "proj-grenade-shell-proto";
    shellProto.material = shellMat;
    shellProto.isVisible = false;
    shellProto.isPickable = false;
    this.ownedMeshes.push(shellProto);

    for (let i = 0; i < MAX_GRENADE_SLOTS; i += 1) {
      const root = new TransformNode(`proj-grenade-slot-${String(i)}`, this.scene);
      root.parent = this.entitiesRoot;
      root.setEnabled(false);
      this.ownedNodes.push(root);

      const spinPivot = new TransformNode(`proj-grenade-spin-${String(i)}`, this.scene);
      spinPivot.parent = root;
      spinPivot.scaling.set(GRENADE_MODEL_SCALE, GRENADE_MODEL_SCALE, GRENADE_MODEL_SCALE);
      this.ownedNodes.push(spinPivot);

      const fallbackMesh = grenadeProto.createInstance(`proj-grenade-${String(i)}`);
      fallbackMesh.parent = spinPivot;
      fallbackMesh.isPickable = false;

      const shellMesh = shellProto.createInstance(`proj-grenade-shell-${String(i)}`);
      shellMesh.parent = spinPivot;
      shellMesh.isPickable = false;
      shellMesh.setEnabled(false);
      this.ownedMeshes.push(shellMesh);

      const beaconMat = this.makeEmissiveMat(`proj-grenade-beacon-mat-${String(i)}`, "#FF2B1F", {
        alpha: 0.78,
        backFaceCulling: false,
        freeze: false,
      });
      beaconMat.disableDepthWrite = true;
      beaconMat.alphaMode = Constants.ALPHA_ADD;
      beaconMat.maxSimultaneousLights = 0;
      if (this.explosionCoreTex) {
        beaconMat.opacityTexture = this.explosionCoreTex;
      }
      const beaconMesh = CreatePlane(
        `proj-grenade-beacon-${String(i)}`,
        { size: 0.24 },
        this.scene,
      );
      beaconMesh.parent = root;
      beaconMesh.position.set(0, 0.05, 0);
      beaconMesh.billboardMode = AbstractMesh.BILLBOARDMODE_ALL;
      beaconMesh.material = beaconMat;
      beaconMesh.isPickable = false;
      this.ownedMeshes.push(beaconMesh);

      const groundRingMat = this.makeEmissiveMat(
        `proj-grenade-ground-ring-mat-${String(i)}`,
        "#FF341A",
        {
          alpha: 0.45,
          backFaceCulling: false,
          freeze: false,
        },
      );
      groundRingMat.disableDepthWrite = true;
      groundRingMat.alphaMode = Constants.ALPHA_ADD;
      groundRingMat.maxSimultaneousLights = 0;
      groundRingMat.zOffset = -1.4;
      if (this.explosionRingTex) {
        groundRingMat.opacityTexture = this.explosionRingTex;
      }
      const groundRingMesh = CreateGround(
        `proj-grenade-ground-ring-${String(i)}`,
        { width: 2, height: 2, subdivisions: 1 },
        this.scene,
      );
      groundRingMesh.parent = this.entitiesRoot;
      groundRingMesh.material = groundRingMat;
      groundRingMesh.rotationQuaternion = new Quaternion();
      groundRingMesh.isPickable = false;
      groundRingMesh.setEnabled(false);
      includeMeshInGlow(this.scene, groundRingMesh);
      this.ownedMeshes.push(groundRingMesh);

      const trailAge = new Float32Array(GRENADE_TRAIL_WISPS);
      trailAge.fill(GRENADE_TRAIL_LIFE_SEC + 1);
      this.grenadeSlots.push({
        kind: "grenade",
        root,
        spinPivot,
        fallbackMesh,
        shellMesh,
        launchAgeSec: 0,
        fromHand: false,
        modelInstance: null,
        beaconMesh,
        beaconMat,
        groundRingMesh,
        groundRingMat,
        trailX: new Float32Array(GRENADE_TRAIL_WISPS),
        trailY: new Float32Array(GRENADE_TRAIL_WISPS),
        trailZ: new Float32Array(GRENADE_TRAIL_WISPS),
        trailAge,
        trailLaunchAge: new Float32Array(GRENADE_TRAIL_WISPS),
        trailCursor: 0,
        trailEmitAccum: 0,
        trailHasActive: false,
        active: false,
        assignedProjId: -1,
        rotX: 0,
        rotZ: 0,
      });
    }

    // 2. Spitter bile: a wet, lumpy, dark olive wad. Drips, spray and glow come from the sprite batches.
    const acidCoreMat = new StandardMaterial("proj-acid-core-mat", this.scene);
    acidCoreMat.diffuseColor = Color3.White();
    acidCoreMat.emissiveColor = new Color3(0.3, 0.3, 0.3);
    acidCoreMat.specularColor = new Color3(0.55, 0.62, 0.4);
    acidCoreMat.specularPower = 72;
    acidCoreMat.maxSimultaneousLights = 2;
    acidCoreMat.freeze();
    this.ownedMaterials.push(acidCoreMat);
    const acidCoreProto = this.createLumpProto("proj-acid-spit-proto", acidCoreMat, {
      seed: 11,
      subdivisions: 3,
      roughness: 0.5,
      frequency: 1.7,
      creaseDepth: 0.08,
      colorAt: (crevice, noise, out) => {
        const wet = crevice * 0.6 + noise * 0.4;
        out.set(0.1 + wet * 0.2, 0.15 + wet * 0.3, 0.015 + wet * 0.03);
      },
    });

    for (let i = 0; i < MAX_ACID_SPIT_SLOTS; i += 1) {
      const root = new TransformNode(`proj-acid-spit-slot-${String(i)}`, this.scene);
      root.parent = this.entitiesRoot;
      root.rotationQuaternion = new Quaternion();
      root.setEnabled(false);
      this.ownedNodes.push(root);

      const coreMesh = acidCoreProto.createInstance(`proj-acid-spit-${String(i)}`);
      coreMesh.parent = root;
      coreMesh.scaling.set(0.28, 0.28, 0.92);
      coreMesh.isPickable = false;
      this.ownedMeshes.push(coreMesh);

      const trailAge = new Float32Array(ACID_TRAIL_FLECKS);
      trailAge.fill(ACID_TRAIL_LIFE_SEC + 1);
      this.acidSpitSlots.push({
        root,
        coreMesh,
        trailX: new Float32Array(ACID_TRAIL_FLECKS),
        trailY: new Float32Array(ACID_TRAIL_FLECKS),
        trailZ: new Float32Array(ACID_TRAIL_FLECKS),
        trailVx: new Float32Array(ACID_TRAIL_FLECKS),
        trailVz: new Float32Array(ACID_TRAIL_FLECKS),
        trailAge,
        trailCursor: 0,
        trailEmitAccum: 0,
        trailHasActive: false,
        active: false,
        assignedProjId: -1,
      });
    }

    // 2b. Slob artillery: a clotted tar boulder with molten light in its creases
    const artCoreMat = new StandardMaterial("proj-artillery-core-mat", this.scene);
    artCoreMat.diffuseColor = Color3.White();
    artCoreMat.emissiveColor = new Color3(0.6, 0.6, 0.6);
    artCoreMat.specularColor = new Color3(0.42, 0.4, 0.44);
    artCoreMat.specularPower = 54;
    artCoreMat.maxSimultaneousLights = 2;
    artCoreMat.freeze();
    this.ownedMaterials.push(artCoreMat);
    const artCoreProto = this.createLumpProto("proj-artillery-core-proto", artCoreMat, {
      seed: 29,
      subdivisions: 3,
      roughness: 0.58,
      frequency: 1.7,
      creaseDepth: 0.07,
      colorAt: (crevice, noise, out) => {
        const crack = Math.pow(Math.max(0, (crevice - 0.9) / 0.1), 1.6);
        out.set(
          0.07 + noise * 0.09 + crack * 0.6,
          0.012 + noise * 0.014 + crack * 0.07,
          0.012 + noise * 0.012 + crack * 0.02,
        );
      },
    });

    for (let i = 0; i < MAX_SLUDGE_ARTILLERY_SLOTS; i += 1) {
      const root = new TransformNode(`proj-artillery-slot-${String(i)}`, this.scene);
      root.parent = this.entitiesRoot;
      root.rotationQuaternion = new Quaternion();
      root.setEnabled(false);
      this.ownedNodes.push(root);

      const coreMesh = artCoreProto.createInstance(`proj-artillery-core-${String(i)}`);
      coreMesh.parent = root;
      coreMesh.scaling.set(0.56, 0.56, 1.16);
      coreMesh.isPickable = false;
      this.ownedMeshes.push(coreMesh);

      const trailAge = new Float32Array(ARTILLERY_TRAIL_FLECKS);
      trailAge.fill(ARTILLERY_TRAIL_LIFE_SEC + 1);
      this.sludgeArtillerySlots.push({
        root,
        coreMesh,
        trailX: new Float32Array(ARTILLERY_TRAIL_FLECKS),
        trailY: new Float32Array(ARTILLERY_TRAIL_FLECKS),
        trailZ: new Float32Array(ARTILLERY_TRAIL_FLECKS),
        trailVx: new Float32Array(ARTILLERY_TRAIL_FLECKS),
        trailVz: new Float32Array(ARTILLERY_TRAIL_FLECKS),
        trailAge,
        trailCursor: 0,
        trailEmitAccum: 0,
        trailHasActive: false,
        active: false,
        assignedProjId: -1,
      });
    }

    // 3. Roaring Strike Kinetic Fireball Pool (incandescent white-gold core + 2 counter-rotating jagged fire shells + crackling kinetic ring + 4 fire wisps)
    const fbCoreMat = this.makeEmissiveMat("proj-fireball-core-mat", "#FFF7CC");
    const fbCoreProto = CreateSphere(
      "proj-fireball-proto",
      { diameter: 0.34, segments: 5 },
      this.scene,
    );
    fbCoreProto.material = fbCoreMat;
    fbCoreProto.isVisible = false;
    fbCoreProto.isPickable = false;
    this.ownedMeshes.push(fbCoreProto);

    const fbShellInnerMat = this.makeEmissiveMat("proj-fireball-shell-inner-mat", "#FF921C", {
      alpha: 0.84,
      backFaceCulling: false,
      freeze: false,
    });
    fbShellInnerMat.disableDepthWrite = true;
    fbShellInnerMat.alphaMode = Constants.ALPHA_ADD;
    if (fireTex) {
      fbShellInnerMat.opacityTexture = fireTex;
    }
    fbShellInnerMat.freeze();
    const fbShellInnerProto = CreatePlane(
      "proj-fireball-shell-inner-proto",
      { size: 1 },
      this.scene,
    );
    fbShellInnerProto.material = fbShellInnerMat;
    fbShellInnerProto.isVisible = false;
    fbShellInnerProto.isPickable = false;
    this.excludeFromGlowLayers(fbShellInnerProto);
    this.ownedMeshes.push(fbShellInnerProto);

    const fbShellOuterMat = this.makeEmissiveMat("proj-fireball-shell-outer-mat", "#D92B04", {
      alpha: 0.72,
      backFaceCulling: false,
      freeze: false,
    });
    fbShellOuterMat.disableDepthWrite = true;
    fbShellOuterMat.alphaMode = Constants.ALPHA_ADD;
    if (fireTex) {
      fbShellOuterMat.opacityTexture = fireTex;
    }
    fbShellOuterMat.freeze();
    const fbShellOuterProto = CreatePlane(
      "proj-fireball-shell-outer-proto",
      { size: 1 },
      this.scene,
    );
    fbShellOuterProto.material = fbShellOuterMat;
    fbShellOuterProto.isVisible = false;
    fbShellOuterProto.isPickable = false;
    this.excludeFromGlowLayers(fbShellOuterProto);
    this.ownedMeshes.push(fbShellOuterProto);

    const fbKineticRingMat = this.makeEmissiveMat("proj-fireball-ring-mat", "#FFE27A", {
      alpha: 0.68,
      backFaceCulling: false,
      freeze: false,
    });
    fbKineticRingMat.disableDepthWrite = true;
    fbKineticRingMat.alphaMode = Constants.ALPHA_ADD;
    fbKineticRingMat.freeze();
    const fbKineticRingProto = CreateTorus(
      "proj-fireball-ring-proto",
      { diameter: 0.84, thickness: 0.045, tessellation: 16 },
      this.scene,
    );
    fbKineticRingProto.material = fbKineticRingMat;
    fbKineticRingProto.isVisible = false;
    fbKineticRingProto.isPickable = false;
    this.excludeFromGlowLayers(fbKineticRingProto);
    this.ownedMeshes.push(fbKineticRingProto);

    for (let i = 0; i < MAX_FIREBALL_SLOTS; i += 1) {
      const root = new TransformNode(`proj-fireball-slot-${String(i)}`, this.scene);
      root.parent = this.entitiesRoot;
      root.rotationQuaternion = new Quaternion();
      root.setEnabled(false);
      this.ownedNodes.push(root);

      const coreMesh = fbCoreProto.createInstance(`proj-fireball-${String(i)}`);
      coreMesh.parent = root;
      coreMesh.isPickable = false;
      this.ownedMeshes.push(coreMesh);

      const billboardAnchor = new TransformNode(`proj-fireball-bb-${String(i)}`, this.scene);
      billboardAnchor.parent = root;
      billboardAnchor.billboardMode = AbstractMesh.BILLBOARDMODE_ALL;
      this.ownedNodes.push(billboardAnchor);

      const shellInner = fbShellInnerProto.createInstance(`proj-fireball-shell-in-${String(i)}`);
      shellInner.parent = billboardAnchor;
      shellInner.isPickable = false;
      this.ownedMeshes.push(shellInner);

      const shellOuter = fbShellOuterProto.createInstance(`proj-fireball-shell-out-${String(i)}`);
      shellOuter.parent = billboardAnchor;
      shellOuter.position.z = -0.06;
      shellOuter.isPickable = false;
      this.ownedMeshes.push(shellOuter);

      const kineticRing = fbKineticRingProto.createInstance(`proj-fireball-ring-${String(i)}`);
      kineticRing.parent = root;
      kineticRing.isPickable = false;
      this.ownedMeshes.push(kineticRing);

      const plasmaArcs: InstancedMesh[] = [];
      for (let a = 0; a < FIREBALL_PLASMA_ARC_COUNT; a += 1) {
        const arc = this.lightningTendrilProto.createInstance(
          `proj-fireball-arc-${String(i)}-${String(a)}`,
        );
        arc.parent = root;
        arc.rotationQuaternion = new Quaternion();
        arc.isPickable = false;
        this.ownedMeshes.push(arc);
        plasmaArcs.push(arc);
      }

      const trailAge = new Float32Array(FIREBALL_TRAIL_WISPS);
      trailAge.fill(FIREBALL_TRAIL_LIFE_SEC + 1);
      this.fireballSlots.push({
        root,
        coreMesh,
        billboardAnchor,
        shellInner,
        shellOuter,
        kineticRing,
        plasmaArcs,
        trailX: new Float32Array(FIREBALL_TRAIL_WISPS),
        trailY: new Float32Array(FIREBALL_TRAIL_WISPS),
        trailZ: new Float32Array(FIREBALL_TRAIL_WISPS),
        trailAge,
        trailCursor: 0,
        trailEmitAccum: 0,
        trailHasActive: false,
        active: false,
        assignedProjId: -1,
      });
    }

    // 4. 24-Capacity ThinInstance Feathered Tapered Bullet/Flame/Laser Tracer Batch + Hot Spark Trail (2 draw calls, 0 lights!)
    let tracerStreakTex: DynamicTexture | null = null;
    if (canCreateProceduralTexture(this.scene)) {
      const tw = 32;
      const th = 64;
      const tex = new DynamicTexture(
        "toxic-tex-tracer-streak",
        { width: tw, height: th },
        this.scene,
        true,
      );
      const ctx = tex.getContext();
      const img = ctx.getImageData(0, 0, tw, th);
      const data = img.data;
      for (let y = 0; y < th; y += 1) {
        // v = 0 (head/tip) -> v = 1 (feathered tail); Babylon Plane UVs map y=0 to top (+Y, tip)
        const v = y / (th - 1);
        const lengthProfile =
          v < 0.14 ? Math.pow(v / 0.14, 0.55) : Math.pow(Math.max(0, 1 - (v - 0.14) / 0.86), 1.65);
        // Taper width smoothly toward tail so streaks read as sleek aerodynamic needles
        const halfWidth = 0.18 + (1 - v) * 0.72;
        for (let x = 0; x < tw; x += 1) {
          const nx = Math.abs((x / (tw - 1)) * 2 - 1);
          const radial = nx >= halfWidth ? 0 : Math.pow(1 - nx / halfWidth, 1.85);
          const hotCore = nx < halfWidth * 0.34 ? 1.0 : 0.72;
          const alpha = Math.max(0, Math.min(1, lengthProfile * radial));
          const idx = (y * tw + x) * 4;
          data[idx] = 255;
          data[idx + 1] = Math.round(235 + 20 * hotCore);
          data[idx + 2] = Math.round(190 + 65 * hotCore);
          data[idx + 3] = Math.round(alpha * 255);
        }
      }
      ctx.putImageData(img, 0, 0);
      tex.hasAlpha = true;
      tex.getAlphaFromRGB = false;
      tex.wrapU = Texture.CLAMP_ADDRESSMODE;
      tex.wrapV = Texture.CLAMP_ADDRESSMODE;
      tex.update(true);
      this.tracerStreakTex = tex;
      tracerStreakTex = tex;
    }

    const tracerMat = this.makeEmissiveMat("tracer-mat-#FFD166", "#FFFFFF", {
      alpha: 0.96,
      backFaceCulling: false,
      freeze: false,
    });
    tracerMat.disableLighting = true;
    tracerMat.maxSimultaneousLights = 0;
    tracerMat.alphaMode = Constants.ALPHA_ADD;
    tracerMat.disableDepthWrite = true;
    if (tracerStreakTex) {
      tracerMat.opacityTexture = tracerStreakTex;
    }
    tracerMat.freeze();

    // Sleek 2-crossed feathered streak planes along local +Y (replaces blunt flat solid-line cylinders!)
    const tracerPlanes: Mesh[] = [];
    for (let p = 0; p < 2; p += 1) {
      const plane = CreatePlane(
        `tracer-streak-plane-${String(p)}`,
        { width: 1, height: 1 },
        this.scene,
      );
      plane.rotation.y = p * Math.PI * 0.5;
      plane.computeWorldMatrix(true);
      tracerPlanes.push(plane);
    }
    const tracerBatch =
      Mesh.MergeMeshes(tracerPlanes, true, true, undefined, false, false) ??
      CreateCylinder("tracer-slot-0", { height: 1, diameter: 1, tessellation: 5 }, this.scene);
    tracerBatch.name = "tracer-slot-0";
    tracerBatch.parent = this.entitiesRoot;
    tracerBatch.material = tracerMat;
    tracerBatch.isVisible = true;
    tracerBatch.isPickable = false;
    tracerBatch.useVertexColors = true;
    tracerBatch.thinInstanceEnablePicking = false;
    tracerBatch.thinInstanceSetBuffer("matrix", this.tracerMatrices, 16, false);
    tracerBatch.thinInstanceSetBuffer("color", this.tracerColors, 4, false);
    tracerBatch.thinInstanceCount = 0;
    tracerBatch.alwaysSelectAsActiveMesh = false;
    tracerBatch.setEnabled(false);
    this.excludeFromGlowLayers(tracerBatch);
    this.ownedMeshes.push(tracerBatch);
    this.tracerBatchMesh = tracerBatch;

    // Companion 1-draw ThinInstance hot spark trail motes drifting behind active bullet tracers
    const tracerSparkMat = this.makeEmissiveMat("tracer-spark-mat", "#FFFFFF", {
      alpha: 0.95,
      backFaceCulling: false,
      freeze: false,
    });
    tracerSparkMat.disableLighting = true;
    tracerSparkMat.maxSimultaneousLights = 0;
    tracerSparkMat.alphaMode = Constants.ALPHA_ADD;
    tracerSparkMat.disableDepthWrite = true;
    if (this.explosionCoreTex) {
      tracerSparkMat.opacityTexture = this.explosionCoreTex;
    }
    tracerSparkMat.freeze();

    const tracerSparkBatch = this.createCrossedQuadProto("tracer-spark-batch", 1, tracerSparkMat);
    tracerSparkBatch.parent = this.entitiesRoot;
    tracerSparkBatch.isVisible = true;
    tracerSparkBatch.isPickable = false;
    tracerSparkBatch.useVertexColors = true;
    tracerSparkBatch.thinInstanceEnablePicking = false;
    tracerSparkBatch.thinInstanceSetBuffer("matrix", this.tracerSparkMatrices, 16, false);
    tracerSparkBatch.thinInstanceSetBuffer("color", this.tracerSparkColors, 4, false);
    tracerSparkBatch.thinInstanceCount = 0;
    tracerSparkBatch.alwaysSelectAsActiveMesh = false;
    tracerSparkBatch.setEnabled(false);
    this.excludeFromGlowLayers(tracerSparkBatch);
    this.tracerSparkBatchMesh = tracerSparkBatch;

    // 1-draw ThinInstance warm amber atmospheric rim-glow / smoky haze halo around active Goon brutes (0 extra lights!)
    const goonHazeMat = this.makeEmissiveMat("goon-rim-haze-mat", "#FFFFFF", {
      alpha: 0.42,
      backFaceCulling: false,
      freeze: false,
    });
    goonHazeMat.disableLighting = true;
    goonHazeMat.maxSimultaneousLights = 0;
    goonHazeMat.alphaMode = Constants.ALPHA_ADD;
    goonHazeMat.disableDepthWrite = true;
    if (this.explosionCoreTex) {
      goonHazeMat.opacityTexture = this.explosionCoreTex;
    }
    goonHazeMat.freeze();

    const goonRimHazeBatch = this.createCrossedQuadProto("goon-rim-haze-batch", 1, goonHazeMat);
    goonRimHazeBatch.parent = this.entitiesRoot;
    goonRimHazeBatch.isVisible = true;
    goonRimHazeBatch.isPickable = false;
    goonRimHazeBatch.useVertexColors = true;
    goonRimHazeBatch.thinInstanceEnablePicking = false;
    goonRimHazeBatch.thinInstanceSetBuffer("matrix", this.goonRimHazeMatrices, 16, false);
    goonRimHazeBatch.thinInstanceSetBuffer("color", this.goonRimHazeColors, 4, false);
    goonRimHazeBatch.thinInstanceCount = 0;
    goonRimHazeBatch.alwaysSelectAsActiveMesh = false;
    goonRimHazeBatch.setEnabled(false);
    this.excludeFromGlowLayers(goonRimHazeBatch);
    this.goonRimHazeBatchMesh = goonRimHazeBatch;

    // 5. 12 Pooled Multi-Stage Explosions + 2 Global Zero-Alloc 4×4 Flipbook ThinInstance Fire & Smoke Batches
    const explosionFireBatchMat = this.createFlipbookMaterial(
      "explosion-fire-batch-mat",
      this.fireFlipbookTex,
      Constants.ALPHA_COMBINE,
    );

    const explosionFireProto = this.createFacingQuadProto(
      "explosion-fire-proto",
      explosionFireBatchMat,
    );
    explosionFireProto.parent = this.entitiesRoot;
    explosionFireProto.isVisible = true;
    explosionFireProto.useVertexColors = true;
    explosionFireProto.thinInstanceEnablePicking = false;
    explosionFireProto.thinInstanceSetBuffer("matrix", this.explosionFireMatrices, 16, false);
    explosionFireProto.thinInstanceSetBuffer("color", this.explosionFireColors, 4, false);
    explosionFireProto.thinInstanceSetBuffer("aFlipFrame", this.explosionFireFrames, 1, false);
    explosionFireProto.thinInstanceCount = 0;
    explosionFireProto.alwaysSelectAsActiveMesh = false;
    explosionFireProto.setEnabled(false);
    this.explosionFireBatchMesh = explosionFireProto;

    const explosionSmokeBatchMat = this.createFlipbookMaterial(
      "explosion-smoke-batch-mat",
      this.smokeFlipbookTex,
      Constants.ALPHA_COMBINE,
    );

    const explosionSmokeProto = this.createFacingQuadProto(
      "explosion-smoke-proto",
      explosionSmokeBatchMat,
    );
    explosionSmokeProto.parent = this.entitiesRoot;
    explosionSmokeProto.isVisible = true;
    explosionSmokeProto.useVertexColors = true;
    explosionSmokeProto.thinInstanceEnablePicking = false;
    explosionSmokeProto.thinInstanceSetBuffer("matrix", this.explosionSmokeMatrices, 16, false);
    explosionSmokeProto.thinInstanceSetBuffer("color", this.explosionSmokeColors, 4, false);
    explosionSmokeProto.thinInstanceSetBuffer("aFlipFrame", this.explosionSmokeFrames, 1, false);
    explosionSmokeProto.thinInstanceCount = 0;
    explosionSmokeProto.alwaysSelectAsActiveMesh = false;
    explosionSmokeProto.setEnabled(false);
    this.explosionSmokeBatchMesh = explosionSmokeProto;

    for (let i = 0; i < MAX_POOLED_EXPLOSIONS; i += 1) {
      const root = new TransformNode(`explosion-slot-${String(i)}`, this.scene);
      root.parent = this.entitiesRoot;
      root.setEnabled(false);
      this.ownedNodes.push(root);

      const coreMat = this.makeEmissiveMat(`explosion-core-mat-${String(i)}`, "#FFF8D6", {
        alpha: 0.88,
        backFaceCulling: false,
        freeze: false,
      });
      coreMat.disableDepthWrite = true;
      coreMat.alphaMode = Constants.ALPHA_ADD;
      coreMat.maxSimultaneousLights = 0;
      if (this.explosionCoreTex) {
        coreMat.opacityTexture = this.explosionCoreTex;
      }
      const coreMesh = CreatePlane(`explosion-core-${String(i)}`, { size: 1 }, this.scene);
      coreMesh.parent = root;
      coreMesh.billboardMode = AbstractMesh.BILLBOARDMODE_ALL;
      coreMesh.material = coreMat;
      coreMesh.isPickable = false;
      this.excludeFromGlowLayers(coreMesh);
      this.ownedMeshes.push(coreMesh);

      const lightningBolts: InstancedMesh[] = [];
      for (let l = 0; l < EXPLOSION_LIGHTNING_BOLT_COUNT; l += 1) {
        const bolt = this.lightningTendrilProto.createInstance(
          `explosion-lightning-${String(i)}-${String(l)}`,
        );
        bolt.parent = root;
        bolt.rotationQuaternion = new Quaternion();
        bolt.isPickable = false;
        bolt.setEnabled(false);
        this.ownedMeshes.push(bolt);
        lightningBolts.push(bolt);
      }

      const ringMat = this.makeEmissiveMat(`explosion-ring-mat-${String(i)}`, "#FFAC48", {
        alpha: 0.56,
        backFaceCulling: false,
        freeze: false,
      });
      ringMat.disableDepthWrite = true;
      ringMat.alphaMode = Constants.ALPHA_ADD;
      ringMat.maxSimultaneousLights = 0;
      ringMat.zOffset = -1.4;
      if (this.explosionRingTex) {
        ringMat.opacityTexture = this.explosionRingTex;
      }
      const ringMesh = CreateGround(
        `explosion-ring-${String(i)}`,
        { width: 1, height: 1, subdivisions: 1 },
        this.scene,
      );
      ringMesh.parent = root;
      ringMesh.material = ringMat;
      ringMesh.rotationQuaternion = new Quaternion();
      ringMesh.isPickable = false;
      this.excludeFromGlowLayers(ringMesh);
      this.ownedMeshes.push(ringMesh);

      this.explosionSlots.push({
        root,
        coreMesh,
        coreMat,
        lightningBolts,
        ringMesh,
        ringMat,
        baseFireColor: Color3.FromHexString("#FF7A14"),
        active: false,
        coreVisible: true,
        lightningVisible: false,
        ringVisible: true,
        isFiery: true,
        isFireballDetonation: false,
        isMedicPulse: false,
        isClearingBlast: false,
        lastColorHex: "#FF7A14",
      });
    }

    // 6. Persistent Ground Blast Scorch Crater Decal Ring Buffer (12 instanced decals, 14s lifetime)
    const scorchMat = new StandardMaterial("blast-scorch-decal-mat", this.scene);
    if (scorchTex) {
      scorchMat.diffuseTexture = scorchTex;
      scorchMat.useAlphaFromDiffuseTexture = true;
      scorchMat.diffuseColor = Color3.White();
      // Babylon adds emissiveColor + emissiveTexture; keep emissiveColor Black so charred craters stay dark
      scorchMat.emissiveTexture = scorchTex;
      scorchMat.emissiveColor = Color3.Black();
      scorchMat.alpha = 0.94;
    } else {
      scorchMat.diffuseColor = Color3.FromHexString("#3C4048");
      scorchMat.emissiveColor = Color3.FromHexString("#2C1C14");
      scorchMat.alpha = 0.78;
    }
    scorchMat.specularColor = Color3.Black();
    scorchMat.maxSimultaneousLights = 2;
    scorchMat.backFaceCulling = true;
    scorchMat.disableDepthWrite = true;
    scorchMat.zOffset = -1.55;
    scorchMat.freeze();
    this.ownedMaterials.push(scorchMat);

    const scorchProto = CreateGround(
      "blast-scorch-proto",
      { width: 1, height: 1, subdivisions: 1 },
      this.scene,
    );
    scorchProto.material = scorchMat;
    scorchProto.isVisible = false;
    scorchProto.isPickable = false;
    this.excludeFromGlowLayers(scorchProto);
    this.ownedMeshes.push(scorchProto);

    for (let i = 0; i < MAX_POOLED_BLAST_SCORCHES; i += 1) {
      const baseY = 0.052 + (i % 6) * 0.0011;
      const anchor = new TransformNode(`blast-scorch-anchor-${String(i)}`, this.scene);
      anchor.parent = this.entitiesRoot;
      this.ownedNodes.push(anchor);

      const decal = scorchProto.createInstance(`blast-scorch-${String(i)}`);
      decal.parent = anchor;
      decal.position.y = baseY;
      decal.rotationQuaternion = new Quaternion();
      decal.isPickable = false;
      decal.setEnabled(false);
      this.ownedMeshes.push(decal);

      this.blastScorchSlots.push({
        groundAnchor: anchor,
        mesh: decal,
        baseY,
        active: false,
        ageSec: 0,
        baseDiameter: 3.5,
      });
    }
  }

  /** The two particle batches and the ground-splat batch every blood, goo, dust and spark effect shares. */
  private buildSpriteBatches(): void {
    const atlas = this.goreTextures?.splashAtlas ?? null;
    this.gooSprites = new SpriteBatch(
      this.scene,
      "fx-goo",
      "goo",
      MAX_GOO_SPRITES,
      this.entitiesRoot,
      atlas,
    );
    this.sparkSprites = new SpriteBatch(
      this.scene,
      "fx-spark",
      "spark",
      MAX_SPARK_SPRITES,
      this.entitiesRoot,
      null,
    );
    this.groundSplats = new DecalBatch(
      this.scene,
      "fx-ground-splat",
      MAX_POOLED_BLOOD_DECALS + MAX_SLAM_CRACKS + 1,
      this.entitiesRoot,
      atlas,
    );
    this.excludeFromGlowLayers(this.gooSprites.mesh);
    this.excludeFromGlowLayers(this.sparkSprites.mesh);
    this.excludeFromGlowLayers(this.groundSplats.mesh);
    for (let i = 0; i < MAX_SLAM_CRACKS; i += 1) {
      this.slamCracks.push({
        active: false,
        expId: -1,
        x: 0,
        y: 0,
        z: 0,
        radius: 1,
        ageSec: 0,
        rotation: new Quaternion(),
      });
    }
  }

  private beginSprites(): void {
    const camera = this.scene.activeCamera;
    const eye = camera ? camera.position : null;
    this.gooSprites.begin(eye);
    this.sparkSprites.begin(eye);
    this.groundSplats.begin();
    this.gibWriteCount = 0;
  }

  private listAirborneBatches(): void {
    this.airborneBatches = [
      this.explosionSmokeBatchMesh,
      this.thunderSmokeBatchMesh,
      this.groundFireFlameMesh,
      this.explosionFireBatchMesh,
      this.thunderFlameBatchMesh,
      this.gooSprites.mesh,
    ];
    for (const batch of this.airborneBatches) {
      batch.doNotSyncBoundingInfo = true;
    }
  }

  /** Alpha-blended world batches in draw order: smoke first, then fire, then blood and dust. */
  private airborneBatches: readonly Mesh[] = [];

  private commitSprites(): void {
    const moon = this.scene.getLightByName("toxic-moon");
    const sky = this.scene.getLightByName("toxic-hemi");
    const lighting = this.spriteLighting;
    if (moon instanceof DirectionalLight) {
      moon.direction.normalizeToRef(lighting.directionToGround);
      moon.diffuse.scaleToRef(moon.intensity, lighting.lightColor);
    }
    if (sky instanceof HemisphericLight) {
      sky.diffuse.scaleToRef(sky.intensity, lighting.skyColor);
      sky.groundColor.scaleToRef(sky.intensity, lighting.groundColor);
    }
    if (this.gooSprites.activeCount > 0) {
      this.gooSprites.setLighting(lighting);
    }
    if (this.groundSplats.activeCount > 0) {
      this.groundSplats.setLighting(lighting);
    }
    this.gooSprites.commit();
    this.sparkSprites.commit();
    this.groundSplats.commit();
    const camera = this.scene.activeCamera;
    if (camera) {
      const eye = camera.position;
      for (let i = 0; i < this.airborneBatches.length; i += 1) {
        const batch = this.airborneBatches[i];
        if (batch?.isEnabled()) {
          pinSortCenterToEye(batch, eye, this.airborneBatches.length - i);
        }
      }
    }
  }

  /** Rear-wheel spray: mud only while the wheels are in mud; on dry ground just pale tyre dust. */
  private pushWheelSpray(v: VehicleSimState, t: number, mudSink: number, disabled: boolean): void {
    if (disabled) return;
    const inMud = v.mudDepth > WHEEL_SPRAY_MIN_MUD;
    const churn =
      v.mudDepth > 0.25 && (Math.abs(v.speed) > 1.5 || v.winchActive)
        ? v.mudDepth *
          (0.48 + Math.min(1, Math.abs(v.speed) / 6) * 0.42 + (v.winchActive ? 0.28 : 0))
        : 0;
    const slip = Math.min(1, Math.max(v.wheelSlip, churn));
    if (slip <= 0.12) return;

    const sinY = Math.sin(v.yaw);
    const cosY = Math.cos(v.yaw);
    const count = inMud ? Math.floor(10 + slip * (MAX_MUD_SPRAY - 10)) : TYRE_DUST_PUFFS;
    const rate = inMud ? 2.4 + slip * 2.4 : 1.5;
    const spinPhase = Math.abs(v.wheelSpin) * 0.14;
    const wheelY = v.y - mudSink + 0.42;
    for (let i = 0; i < count; i += 1) {
      const side = (i & 1) === 0 ? -1 : 1;
      const phase = (t * rate + spinPhase + (i >> 1) / 12 + (side > 0 ? 0.04 : 0)) % 1;
      const seed = i * 37 + 11;
      const lateral = (((seed * 29) % 100) * 0.01 - 0.34) * 0.78;
      const back = 0.28 + phase * (2.3 + slip * 2.7) * (0.85 + ((seed * 17) % 30) * 0.01);
      const localX = side * (0.95 + 0.16 * phase) + side * lateral * phase;
      const localZ = -1.52 - back;
      const x = v.x + localX * cosY + localZ * sinY;
      const z = v.z - localX * sinY + localZ * cosY;
      const ground = sampleTerrainHeight(x, z) + 0.05;
      if (!inMud) {
        this.pushGoo(
          x,
          ground + 0.12 + phase * 0.5,
          z,
          0.35 + phase * 0.9,
          0,
          0,
          0,
          0,
          seed,
          GORE_FRAME_PUFF + (i % GORE_PUFF_FRAMES),
          0.05 + phase * 0.4,
          DUST_TINT,
          0.3 * slip * Math.sin(phase * Math.PI),
        );
        continue;
      }
      const lift = 1.85 + slip * 1.95;
      const y = wheelY + lift * phase - 3.6 * phase * phase;
      if (y < ground) continue;
      this.setUnitVelocity(
        -sinY * (2.3 + slip * 2.7),
        lift - 7.2 * phase,
        -cosY * (2.3 + slip * 2.7),
      );
      const size = (0.1 + ((seed * 43) % 50) * 0.0036) * (0.7 + slip * 0.5);
      const clot = i % 3 !== 0;
      this.pushGoo(
        x,
        y,
        z,
        clot ? size * 2.2 : size * 1.5,
        this.scratchVel.x,
        this.scratchVel.y,
        this.scratchVel.z,
        clot ? 0 : size * 1.4,
        seed,
        clot
          ? GORE_FRAME_SPLASH + (i % GORE_SPLASH_FRAMES)
          : GORE_FRAME_STREAK + (i % GORE_STREAK_FRAMES),
        0.16 + phase * 0.5,
        MUD_TINT,
        1,
      );
    }
  }

  /** Deep red light welling out of the shoulder pustules; follows the rig's shoulder joints. */
  private pushPustuleGlow(strength: number): void {
    const camera = this.scene.activeCamera;
    for (let i = 0; i < PUSTULE_GLOW_OFFSETS.length; i += 1) {
      const node = this.bossPustuleNodes[i];
      const offset = PUSTULE_GLOW_OFFSETS[i];
      if (!offset) continue;
      if (node) {
        this.scratchDir.copyFrom(node.getAbsolutePosition());
        this.scratchDir.y += 0.42;
      } else {
        Vector3.TransformCoordinatesToRef(
          offset,
          this.bossBodyPivot.getWorldMatrix(),
          this.scratchDir,
        );
      }
      if (camera) {
        // Lift the glow off the skin towards the viewer so the body does not swallow it
        this.scratchRight.copyFrom(camera.position).subtractInPlace(this.scratchDir);
        const dist = Math.max(0.01, this.scratchRight.length());
        this.scratchDir.addInPlace(this.scratchRight.scaleInPlace(0.7 / dist));
      }
      this.pushGlow(
        this.scratchDir.x,
        this.scratchDir.y,
        this.scratchDir.z,
        1.5 + strength,
        1,
        0.07,
        0.05,
        strength,
      );
    }
  }

  private pushGoo(
    x: number,
    y: number,
    z: number,
    width: number,
    axisX: number,
    axisY: number,
    axisZ: number,
    length: number,
    roll: number,
    frame: number,
    erode: number,
    tint: GooTint,
    alpha: number,
  ): void {
    this.gooSprites.push(
      x,
      y,
      z,
      width,
      axisX,
      axisY,
      axisZ,
      length,
      roll,
      frame,
      erode,
      tint.emissive,
      tint.r,
      tint.g,
      tint.b,
      alpha,
    );
  }

  /** Soft additive glow; replaces the crossed-quad halos that read as cards up close. */
  private pushGlow(
    x: number,
    y: number,
    z: number,
    size: number,
    r: number,
    g: number,
    b: number,
    alpha: number,
  ): void {
    this.sparkSprites.push(x, y, z, size, 0, 0, 0, 0, 0, 0, 0, 0, r, g, b, alpha);
  }

  private writeThinInstanceMatrix(
    buf: Float32Array,
    index: number,
    sx: number,
    sy: number,
    sz: number,
    rot: Quaternion,
    px: number,
    py: number,
    pz: number,
  ): void {
    this.thinScaleScratch.set(sx, sy, sz);
    this.thinPosScratch.set(px, py, pz);
    Matrix.ComposeToRef(this.thinScaleScratch, rot, this.thinPosScratch, this.thinMatScratch);
    this.thinMatScratch.copyToArray(buf, index * 16);
  }

  private clearThinPool(mesh: Mesh): void {
    mesh.thinInstanceCount = 0;
    mesh.alwaysSelectAsActiveMesh = false;
    if (mesh.isEnabled()) {
      mesh.setEnabled(false);
    }
  }

  private stageWarmupThinInstance(
    mesh: Mesh,
    buf: Float32Array,
    px: number,
    py: number,
    pz: number,
  ): void {
    this.writeThinInstanceMatrix(buf, 0, 1, 1, 1, IDENTITY_QUAT, px, py, pz);
    mesh.thinInstanceCount = 1;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.setEnabled(true);
    mesh.thinInstanceBufferUpdated("matrix");
  }

  private buildTireTrackPool(): void {
    const trackMat = new StandardMaterial("maverick-tire-track-mat", this.scene);
    if (this.tireTrackTex) {
      trackMat.diffuseTexture = this.tireTrackTex;
      trackMat.useAlphaFromDiffuseTexture = true;
      trackMat.diffuseColor = Color3.White();
      trackMat.emissiveColor = new Color3(0.03, 0.025, 0.02);
      trackMat.alpha = 0.92;
    } else {
      trackMat.diffuseColor = Color3.FromHexString("#1A140F");
      trackMat.alpha = 0.68;
    }
    trackMat.specularColor = new Color3(0.55, 0.66, 0.74);
    trackMat.specularPower = 72;
    trackMat.maxSimultaneousLights = 2;
    trackMat.backFaceCulling = true;
    trackMat.disableDepthWrite = true;
    trackMat.zOffset = -1.42;
    trackMat.freeze();
    this.ownedMaterials.push(trackMat);

    // Zero-alloc ThinInstance pool: renders ALL active transparent mud tire tracks in 1 draw call!
    const proto = CreateGround(
      "maverick-tire-track-proto",
      { width: 2.35, height: 1.18, subdivisions: 1 },
      this.scene,
    );
    proto.parent = this.entitiesRoot;
    proto.material = trackMat;
    proto.isVisible = true;
    proto.isPickable = false;
    proto.thinInstanceSetBuffer("matrix", this.tireTrackMatrices, 16, false);
    proto.thinInstanceCount = 0;
    proto.alwaysSelectAsActiveMesh = false;
    proto.setEnabled(false);
    this.excludeFromGlowLayers(proto);
    this.ownedMeshes.push(proto);
    this.tireTrackMesh = proto;
  }

  private buildMedicHealDome(): void {
    const scene = this.scene;
    this.medicDomeRoot = new TransformNode("medic-heal-dome-root", scene);
    this.medicDomeRoot.parent = this.entitiesRoot;
    this.medicDomeRoot.setEnabled(false);
    this.ownedNodes.push(this.medicDomeRoot);

    this.medicDomeShellMat = this.makeEmissiveMat("medic-heal-dome-mat", "#FFCA4B", {
      alpha: 0.32,
      backFaceCulling: false,
      freeze: false,
    });
    this.medicDomeShellMat.alphaMode = Constants.ALPHA_ADD;
    this.medicDomeShellMat.disableDepthWrite = true;
    if (this.medicDomeTex) {
      this.medicDomeShellMat.emissiveTexture = this.medicDomeTex;
      this.medicDomeShellMat.opacityTexture = this.medicDomeTex;
      this.medicDomeShellMat.emissiveColor = Color3.Black();
    }
    this.medicDomeShell = CreateSphere(
      "medic-heal-dome-shell",
      { diameter: 2, segments: 18, slice: 0.52 },
      scene,
    );
    this.medicDomeShell.parent = this.medicDomeRoot;
    this.medicDomeShell.material = this.medicDomeShellMat;
    this.medicDomeShell.isPickable = false;
    this.ownedMeshes.push(this.medicDomeShell);

    this.medicDomeRingMat = this.makeEmissiveMat("medic-heal-ring-mat", "#FFD03B", {
      alpha: 0.88,
      backFaceCulling: false,
      freeze: false,
    });
    this.medicDomeRingMat.alphaMode = Constants.ALPHA_ADD;
    this.medicDomeRingMat.disableDepthWrite = true;
    this.medicDomeRing = CreateTorus(
      "medic-heal-dome-ring",
      { diameter: 2, thickness: 0.044, tessellation: 36 },
      scene,
    );
    this.medicDomeRing.parent = this.medicDomeRoot;
    this.medicDomeRing.position.y = 0.09;
    this.medicDomeRing.material = this.medicDomeRingMat;
    this.medicDomeRing.isPickable = false;
    includeMeshInGlow(scene, this.medicDomeRing);
    this.ownedMeshes.push(this.medicDomeRing);

    const moteMat = this.makeEmissiveMat("medic-heal-mote-mat", "#FFE680", {
      alpha: 0.85,
      backFaceCulling: false,
      freeze: false,
    });
    moteMat.alphaMode = Constants.ALPHA_ADD;
    moteMat.disableDepthWrite = true;
    moteMat.maxSimultaneousLights = 0;
    if (this.explosionCoreTex) {
      moteMat.opacityTexture = this.explosionCoreTex;
    }
    moteMat.freeze();

    const moteProto = this.createCrossedQuadProto("medic-heal-mote-proto", 0.24, moteMat, {
      addHorizontalPlane: true,
    });

    for (let m = 0; m < MEDIC_DOME_MOTE_COUNT; m += 1) {
      const mote = moteProto.createInstance(`medic-heal-mote-${String(m)}`);
      mote.parent = this.medicDomeRoot;
      mote.isPickable = false;
      this.ownedMeshes.push(mote);
      this.medicDomeMotes.push(mote);
    }
  }

  private buildSludgeEruptionPool(): void {
    const scene = this.scene;
    const boilMat = new StandardMaterial("sludge-boil-mat", scene);
    if (this.sludgeBoilTex) {
      boilMat.diffuseTexture = this.sludgeBoilTex;
      boilMat.useAlphaFromDiffuseTexture = true;
      boilMat.diffuseColor = Color3.White();
      boilMat.emissiveTexture = this.sludgeBoilTex;
      boilMat.emissiveColor = Color3.Black();
      boilMat.alpha = 0.96;
    } else {
      boilMat.diffuseColor = Color3.FromHexString("#141216");
      boilMat.emissiveColor = Color3.FromHexString("#8A121C");
      boilMat.alpha = 0.86;
    }
    boilMat.specularColor = new Color3(0.54, 0.7, 0.78);
    boilMat.specularPower = 84;
    boilMat.maxSimultaneousLights = 2;
    boilMat.backFaceCulling = false;
    boilMat.disableDepthWrite = true;
    boilMat.zOffset = -1.65;
    boilMat.freeze();
    this.ownedMaterials.push(boilMat);

    const boilProto = CreateGround(
      "sludge-boil-proto",
      { width: 2, height: 2, subdivisions: 1 },
      scene,
    );
    boilProto.material = boilMat;
    boilProto.isVisible = false;
    boilProto.isPickable = false;
    this.ownedMeshes.push(boilProto);

    const tarSplashMat = new StandardMaterial("sludge-tar-splash-mat", scene);
    tarSplashMat.diffuseColor = Color3.FromHexString("#0E1014");
    tarSplashMat.emissiveColor = Color3.FromHexString("#0E0406");
    tarSplashMat.specularColor = new Color3(0.58, 0.74, 0.84);
    tarSplashMat.specularPower = 88;
    tarSplashMat.maxSimultaneousLights = 2;
    tarSplashMat.freeze();
    this.ownedMaterials.push(tarSplashMat);

    const splashProto = CreateCylinder(
      "sludge-tar-splash-proto",
      { height: 0.36, diameterTop: 0.14, diameterBottom: 0.24, tessellation: 6 },
      scene,
    );
    splashProto.material = tarSplashMat;
    splashProto.isVisible = false;
    splashProto.isPickable = false;
    this.ownedMeshes.push(splashProto);

    for (let i = 0; i < MAX_POOLED_SLUDGE_ERUPTIONS; i += 1) {
      const boilMesh = boilProto.createInstance(`sludge-boil-${String(i)}`);
      boilMesh.parent = this.entitiesRoot;
      boilMesh.rotationQuaternion = new Quaternion();
      boilMesh.isPickable = false;
      boilMesh.setEnabled(false);
      this.ownedMeshes.push(boilMesh);

      const splashes: InstancedMesh[] = [];
      for (let s = 0; s < SLUDGE_TAR_SPLASHES_PER_ERUPTION; s += 1) {
        const drop = splashProto.createInstance(`sludge-tar-splash-${String(i)}-${String(s)}`);
        drop.parent = this.entitiesRoot;
        drop.rotationQuaternion = new Quaternion();
        drop.isPickable = false;
        drop.setEnabled(false);
        this.ownedMeshes.push(drop);
        splashes.push(drop);
      }

      this.sludgeEruptionSlots.push({ boilMesh, splashes, active: false });
    }
  }

  private buildGroundFirePool(): void {
    const scene = this.scene;
    const fireTex = this.groundFireFlameTex;

    const baseMat = this.makeEmissiveMat("ground-fire-base-mat", "#D04814", {
      alpha: 0.26,
      backFaceCulling: false,
      freeze: false,
    });
    baseMat.alphaMode = Constants.ALPHA_ADD;
    baseMat.disableDepthWrite = true;
    baseMat.maxSimultaneousLights = 0;
    baseMat.zOffset = -1.5;
    if (this.explosionCoreTex) {
      baseMat.opacityTexture = this.explosionCoreTex;
    }
    baseMat.freeze();
    // Zero-alloc ThinInstance pools: ALL ground fire patches render in 3 total draw calls (base + flames + embers)!
    const baseProto = CreateGround(
      "ground-fire-base-proto",
      { width: 2, height: 2, subdivisions: 1 },
      scene,
    );
    baseProto.parent = this.entitiesRoot;
    baseProto.material = baseMat;
    baseProto.isVisible = true;
    baseProto.isPickable = false;
    baseProto.thinInstanceSetBuffer("matrix", this.groundFireBaseMatrices, 16, false);
    baseProto.thinInstanceCount = 0;
    baseProto.alwaysSelectAsActiveMesh = false;
    baseProto.setEnabled(false);
    this.excludeFromGlowLayers(baseProto);
    this.ownedMeshes.push(baseProto);
    this.groundFireBaseMesh = baseProto;

    const flameMat = this.makeEmissiveMat("ground-fire-flame-mat", "#D86214", {
      alpha: 0.88,
      backFaceCulling: false,
      freeze: false,
    });
    flameMat.alphaMode = Constants.ALPHA_COMBINE;
    flameMat.disableDepthWrite = true;
    flameMat.maxSimultaneousLights = 0;
    if (this.fireFlipbookTex) {
      flameMat.emissiveTexture = this.fireFlipbookTex;
      flameMat.opacityTexture = this.fireFlipbookTex;
      flameMat.emissiveColor = Color3.Black();
    } else if (fireTex) {
      flameMat.emissiveTexture = fireTex;
      flameMat.opacityTexture = fireTex;
      flameMat.emissiveColor = Color3.Black();
    } else if (this.goreTextures?.fireballCloud) {
      flameMat.opacityTexture = this.goreTextures.fireballCloud;
    }
    flameMat.freeze();
    const flameParts: Mesh[] = [];
    const groundFlameSpecs: readonly {
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly w: number;
      readonly h: number;
      readonly rx: number;
      readonly ry: number;
    }[] = [
      { x: 0, y: 0, z: 0, w: 0.74, h: 0.68, rx: 0.14, ry: 0 },
      { x: 0.12, y: -0.05, z: 0.08, w: 0.66, h: 0.62, rx: -0.18, ry: 0.84 },
      { x: -0.12, y: -0.04, z: -0.08, w: 0.64, h: 0.64, rx: 0.2, ry: 1.68 },
      { x: 0.04, y: 0.05, z: -0.1, w: 0.58, h: 0.56, rx: -0.14, ry: 2.52 },
    ];
    for (let i = 0; i < groundFlameSpecs.length; i += 1) {
      const sp = groundFlameSpecs[i];
      if (!sp) continue;
      const p = CreatePlane(
        `ground-fire-flame-lobe-${String(i)}`,
        { width: sp.w, height: sp.h },
        this.scene,
      );
      p.position.set(sp.x, sp.y, sp.z);
      p.rotation.set(sp.rx, sp.ry, 0);
      p.computeWorldMatrix(true);
      flameParts.push(p);
    }
    const flameProto =
      Mesh.MergeMeshes(flameParts, true, true, undefined, false, false) ?? flameParts[0];
    if (!flameProto) {
      throw new Error("Failed to build ground-fire-flame-proto mesh");
    }
    flameProto.name = "ground-fire-flame-proto";
    flameProto.material = flameMat;
    this.excludeFromGlowLayers(flameProto);
    this.ownedMeshes.push(flameProto);
    flameProto.parent = this.entitiesRoot;
    flameProto.isVisible = true;
    flameProto.thinInstanceSetBuffer("matrix", this.groundFireFlameMatrices, 16, false);
    flameProto.thinInstanceCount = 0;
    flameProto.alwaysSelectAsActiveMesh = false;
    flameProto.setEnabled(false);
    this.groundFireFlameMesh = flameProto;

    const emberMat = this.makeEmissiveMat("ground-fire-ember-mat", "#FFB830", {
      alpha: 0.92,
      backFaceCulling: false,
      freeze: false,
    });
    emberMat.alphaMode = Constants.ALPHA_ADD;
    emberMat.disableDepthWrite = true;
    emberMat.maxSimultaneousLights = 0;
    if (this.explosionCoreTex) {
      emberMat.opacityTexture = this.explosionCoreTex;
    }
    emberMat.freeze();
    const emberProto = this.createCrossedQuadProto("ground-fire-ember-proto", 0.18, emberMat, {
      addHorizontalPlane: true,
    });
    emberProto.parent = this.entitiesRoot;
    emberProto.isVisible = true;
    emberProto.thinInstanceSetBuffer("matrix", this.groundFireEmberMatrices, 16, false);
    emberProto.thinInstanceCount = 0;
    emberProto.alwaysSelectAsActiveMesh = false;
    emberProto.setEnabled(false);
    this.groundFireEmberMesh = emberProto;
  }

  private buildContactShadowPool(): void {
    const mat = new StandardMaterial("contact-shadow-mat", this.scene);
    mat.disableLighting = true;
    mat.maxSimultaneousLights = 0;
    mat.diffuseColor = Color3.Black();
    mat.emissiveColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.disableDepthWrite = true;
    mat.zOffset = -0.8;

    if (canCreateProceduralTexture(this.scene)) {
      const size = 64;
      const tex = new DynamicTexture(
        "toxic-tex-contact-shadow",
        { width: size, height: size },
        this.scene,
        true,
      );
      const ctx = tex.getContext();
      const half = size * 0.5;
      ctx.clearRect(0, 0, size, size);
      const grad = ctx.createRadialGradient(half, half, 2, half, half, half);
      grad.addColorStop(0, "rgba(0, 0, 0, 0.88)");
      grad.addColorStop(0.42, "rgba(0, 0, 0, 0.62)");
      grad.addColorStop(0.74, "rgba(0, 0, 0, 0.24)");
      grad.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
      tex.update(true);
      tex.hasAlpha = true;
      tex.wrapU = Texture.CLAMP_ADDRESSMODE;
      tex.wrapV = Texture.CLAMP_ADDRESSMODE;
      this.contactShadowTex = tex;
      mat.opacityTexture = tex;
      mat.alpha = 0.92;
    } else {
      mat.alpha = 0.56;
    }
    mat.freeze();
    this.ownedMaterials.push(mat);

    // 1-draw ThinInstance soft radial contact-shadow decal batch covering vehicles, squadmates, zombies & boss!
    const proto = CreateGround(
      "contact-shadow-proto",
      { width: 1, height: 1, subdivisions: 1 },
      this.scene,
    );
    proto.parent = this.entitiesRoot;
    proto.material = mat;
    proto.isVisible = true;
    proto.isPickable = false;
    proto.thinInstanceEnablePicking = false;
    proto.thinInstanceSetBuffer("matrix", this.contactShadowMatrices, 16, false);
    proto.thinInstanceCount = 0;
    proto.alwaysSelectAsActiveMesh = false;
    proto.setEnabled(false);
    this.excludeFromGlowLayers(proto);
    this.ownedMeshes.push(proto);
    this.contactShadowBatchMesh = proto;
  }

  private buildAcidPuddlePool(): void {
    const acidTex = this.goreTextures?.acidPuddle ?? null;
    const bubbleMat = new StandardMaterial("acid-puddle-bubble-mat", this.scene);
    bubbleMat.disableLighting = true;
    bubbleMat.backFaceCulling = false;
    bubbleMat.disableDepthWrite = true;
    bubbleMat.alphaMode = Constants.ALPHA_ADD;
    bubbleMat.maxSimultaneousLights = 0;
    if (this.acidBoilTex) {
      bubbleMat.emissiveTexture = this.acidBoilTex;
      bubbleMat.opacityTexture = this.acidBoilTex;
      bubbleMat.emissiveColor = Color3.Black();
      bubbleMat.alpha = 0.78;
    } else {
      bubbleMat.emissiveColor = Color3.FromHexString("#A6FF52");
      bubbleMat.alpha = 0.68;
    }
    bubbleMat.freeze();
    this.ownedMaterials.push(bubbleMat);

    // Flat bubbling textured acid-boil crossed-quad + ground-ring sprite (replaces bare 14-seg torus)
    const bubbleProto = this.createCrossedQuadProto("acid-puddle-bubble-proto", 0.72, bubbleMat, {
      addHorizontalPlane: true,
    });

    // 1 shared frozen material + 1 instanced ground prototype for all 12 acid puddles!
    const puddleMat = new StandardMaterial("acid-puddle-mat", this.scene);
    puddleMat.disableLighting = true;
    puddleMat.maxSimultaneousLights = 0;
    puddleMat.backFaceCulling = false;
    puddleMat.disableDepthWrite = true;
    puddleMat.zOffset = -1.8;
    if (acidTex) {
      puddleMat.emissiveTexture = acidTex;
      puddleMat.opacityTexture = acidTex;
      puddleMat.emissiveColor = Color3.Black();
      puddleMat.alpha = 0.88;
    } else {
      puddleMat.emissiveColor = Color3.FromHexString("#5CFF3B");
      puddleMat.alpha = 0.72;
    }
    puddleMat.freeze();
    this.ownedMaterials.push(puddleMat);

    const puddleProto = CreateGround(
      "acid-puddle-proto",
      { width: 2, height: 2, subdivisions: 1 },
      this.scene,
    );
    puddleProto.material = puddleMat;
    puddleProto.isVisible = false;
    puddleProto.isPickable = false;
    this.ownedMeshes.push(puddleProto);

    for (let i = 0; i < MAX_POOLED_ACID_PUDDLES; i += 1) {
      const mesh = puddleProto.createInstance(`acid-puddle-slot-${String(i)}`);
      mesh.parent = this.entitiesRoot;
      mesh.rotationQuaternion = new Quaternion();
      mesh.isPickable = false;
      mesh.setEnabled(false);
      this.ownedMeshes.push(mesh);

      const bubbleRing = bubbleProto.createInstance(`acid-puddle-bubble-${String(i)}`);
      bubbleRing.parent = mesh;
      bubbleRing.position.set(0, 0.03, 0);
      bubbleRing.isPickable = false;
      this.ownedMeshes.push(bubbleRing);

      this.acidPuddleSlots.push({ mesh, bubbleRing, active: false });
    }
  }

  private buildRangeTargets(): void {
    const frameMat = this.makeLitMat("fb-range-frame-mat", "#2F353C", {
      specular: 0.45,
      maxLights: 3,
      bucket: this.rangeTargetFallbackMaterials,
    });
    const plateMat = this.makeLitMat("fb-range-plate-mat", "#1F242B", {
      specular: 0.36,
      maxLights: 3,
      bucket: this.rangeTargetFallbackMaterials,
    });
    const orangeMat = this.makeLitMat("fb-range-orange-mat", "#FF5A16", {
      emissiveHex: "#5E1E06",
      specular: 0.25,
      maxLights: 3,
      bucket: this.rangeTargetFallbackMaterials,
    });
    const whiteMat = this.makeLitMat("fb-range-white-mat", "#ECEAE0", {
      specular: 0.2,
      maxLights: 3,
      bucket: this.rangeTargetFallbackMaterials,
    });

    for (let i = 0; i < MAX_RANGE_TARGETS; i += 1) {
      const root = new TransformNode(`range-target-root-${String(i)}`, this.scene);
      root.parent = this.entitiesRoot;
      root.setEnabled(false);
      this.ownedNodes.push(root);

      const modelAnchor = new TransformNode(`range-target-anchor-${String(i)}`, this.scene);
      modelAnchor.parent = root;
      this.ownedNodes.push(modelAnchor);

      const base = CreateBox(
        `fb-range-base-${String(i)}`,
        { width: 0.84, height: 0.06, depth: 0.72 },
        this.scene,
      );
      base.parent = modelAnchor;
      base.position.set(0, 0.03, 0);
      base.material = frameMat;
      base.isPickable = false;

      const fallbackHinge = new TransformNode(`fb-range-hinge-${String(i)}`, this.scene);
      fallbackHinge.parent = modelAnchor;
      fallbackHinge.position.set(0, 0.25, 0);

      const torso = CreateBox(
        `fb-range-torso-${String(i)}`,
        { width: 0.62, height: 0.92, depth: 0.05 },
        this.scene,
      );
      torso.parent = fallbackHinge;
      torso.position.set(0, 0.78, 0);
      torso.material = plateMat;
      torso.isPickable = false;

      const head = CreateBox(
        `fb-range-head-${String(i)}`,
        { width: 0.26, height: 0.34, depth: 0.05 },
        this.scene,
      );
      head.parent = fallbackHinge;
      head.position.set(0, 1.42, 0);
      head.material = whiteMat;
      head.isPickable = false;

      const bullseye = CreateBox(
        `fb-range-bull-${String(i)}`,
        { width: 0.32, height: 0.32, depth: 0.065 },
        this.scene,
      );
      bullseye.parent = fallbackHinge;
      bullseye.position.set(0, 0.92, 0.01);
      bullseye.material = orangeMat;
      bullseye.isPickable = false;

      const sparkMat = this.makeEmissiveMat(`range-target-spark-mat-${String(i)}`, "#FFB833", {
        alpha: 0.92,
        backFaceCulling: false,
        freeze: false,
      });
      sparkMat.disableDepthWrite = true;
      sparkMat.alphaMode = Constants.ALPHA_ADD;
      sparkMat.maxSimultaneousLights = 0;
      if (this.rangeSparkTex) {
        sparkMat.opacityTexture = this.rangeSparkTex;
      }

      // Crisp 3-plane crossed-quad metallic ricochet spark burst (replaces 6-seg CreateSphere!)
      const sparkPlaneA = CreatePlane(`range-spark-a-${String(i)}`, { size: 0.76 }, this.scene);
      sparkPlaneA.computeWorldMatrix(true);
      const sparkPlaneB = CreatePlane(`range-spark-b-${String(i)}`, { size: 0.76 }, this.scene);
      sparkPlaneB.rotation.y = Math.PI * 0.5;
      sparkPlaneB.computeWorldMatrix(true);
      const sparkPlaneC = CreatePlane(`range-spark-c-${String(i)}`, { size: 0.68 }, this.scene);
      sparkPlaneC.rotation.set(Math.PI * 0.25, 0, Math.PI * 0.25);
      sparkPlaneC.computeWorldMatrix(true);
      const sparkHalo =
        Mesh.MergeMeshes(
          [sparkPlaneA, sparkPlaneB, sparkPlaneC],
          true,
          true,
          undefined,
          false,
          false,
        ) ?? sparkPlaneA;
      sparkHalo.name = `range-target-spark-${String(i)}`;
      sparkHalo.parent = root;
      sparkHalo.position.set(0, 1.18, 0.14);
      sparkHalo.material = sparkMat;
      sparkHalo.isPickable = false;
      sparkHalo.setEnabled(false);
      includeMeshInGlow(this.scene, sparkHalo);
      this.ownedMeshes.push(sparkHalo);

      this.rangeTargetRigs.push({
        index: i,
        root,
        modelAnchor,
        fallbackHinge,
        fallbacks: [base, torso, head, bullseye],
        modelPlate: null,
        instance: null,
        usingModel: false,
        sparkHalo,
        sparkMat,
        active: false,
        lastSparkVisible: false,
        lastHeadshot: false,
        cachedX: Number.NaN,
        cachedY: 0,
        cachedZ: Number.NaN,
        cachedYaw: Number.NaN,
      });
    }
  }

  private createHoloPadDecalProto(name: string, mat: StandardMaterial): Mesh {
    // Crisp ground-flush stenciled tactical blueprint decal (zero vertical box posts, zero torus!)
    const pad = CreateGround(name, { width: 2.75, height: 2.75, subdivisions: 1 }, this.scene);
    pad.material = mat;
    pad.isVisible = false;
    pad.isPickable = false;
    this.excludeFromGlowLayers(pad);
    this.ownedMeshes.push(pad);
    return pad;
  }

  private buildFortifications(): void {
    const slotDefs = [...createToxicWorldLayout().fortificationSlots, ...FORT_SPARE_RIG_DEFS];
    const wireSteelMat = this.makeLitMat("fort-fb-wire-steel-mat", "#283038", {
      specular: 0.48,
      maxLights: 3,
      bucket: this.fortBarbedWireFallbackMaterials,
    });
    const wireRazorMat = this.makeLitMat("fort-fb-wire-razor-mat", "#BAC6D2", {
      specular: 0.78,
      maxLights: 3,
      bucket: this.fortBarbedWireFallbackMaterials,
    });
    const coilSteelMat = this.makeLitMat("fort-fb-coil-steel-mat", "#283038", {
      specular: 0.48,
      maxLights: 3,
      bucket: this.fortShockCoilFallbackMaterials,
    });
    const coilRazorMat = this.makeLitMat("fort-fb-coil-razor-mat", "#BAC6D2", {
      specular: 0.78,
      maxLights: 3,
      bucket: this.fortShockCoilFallbackMaterials,
    });
    const coilCopperMat = this.makeLitMat("fort-fb-coil-copper-mat", "#B86B34", {
      specular: 0.62,
      maxLights: 3,
      bucket: this.fortShockCoilFallbackMaterials,
    });
    const coilRailMat = this.makeEmissiveMat("fort-fb-coil-rail-mat", "#32E4FF", {
      alpha: 0.88,
      bucket: this.fortShockCoilFallbackMaterials,
    });
    const turretMergedMat = this.makeLitMat("fort-fb-turret-merged-mat", "#FFFFFF", {
      specular: 0.4,
      maxLights: 3,
      bucket: this.fortAutoTurretFallbackMaterials,
    });
    const sensorMat = this.makeEmissiveMat("fort-fb-turret-sensor-mat", "#FFD23F", {
      bucket: this.fortAutoTurretFallbackMaterials,
    });
    const floodOliveMat = this.makeLitMat("fort-fb-floodlight-olive-mat", "#3E4B32", {
      specular: 0.36,
      maxLights: 2,
      bucket: this.fortFloodlightFallbackMaterials,
    });
    const floodSteelMat = this.makeLitMat("fort-fb-floodlight-steel-mat", "#6F7B86", {
      specular: 0.62,
      maxLights: 2,
      bucket: this.fortFloodlightFallbackMaterials,
    });
    const floodLensMat = this.makeEmissiveMat("fort-fb-floodlight-lens-mat", "#BDE5F5", {
      bucket: this.fortFloodlightFallbackMaterials,
    });

    // 2 shared instanced stenciled blueprint ground decal prototypes (1-2 draws for ALL unbuilt pads!)
    this.fortHoloReadyMat = new StandardMaterial("fort-holo-ready-mat", this.scene);
    this.fortHoloReadyMat.disableLighting = true;
    this.fortHoloReadyMat.backFaceCulling = false;
    this.fortHoloReadyMat.disableDepthWrite = true;
    this.fortHoloReadyMat.maxSimultaneousLights = 0;
    this.fortHoloReadyMat.zOffset = -1.6;
    if (this.fortHoloReadyTex) {
      this.fortHoloReadyMat.emissiveTexture = this.fortHoloReadyTex;
      this.fortHoloReadyMat.opacityTexture = this.fortHoloReadyTex;
      this.fortHoloReadyMat.emissiveColor = Color3.Black();
      this.fortHoloReadyMat.alpha = 0.72;
    } else {
      this.fortHoloReadyMat.emissiveColor = Color3.FromHexString("#24B8FF");
      this.fortHoloReadyMat.alpha = 0.22;
    }
    this.ownedMaterials.push(this.fortHoloReadyMat);

    this.fortHoloLockedMat = new StandardMaterial("fort-holo-locked-mat", this.scene);
    this.fortHoloLockedMat.disableLighting = true;
    this.fortHoloLockedMat.backFaceCulling = false;
    this.fortHoloLockedMat.disableDepthWrite = true;
    this.fortHoloLockedMat.maxSimultaneousLights = 0;
    this.fortHoloLockedMat.zOffset = -1.6;
    if (this.fortHoloLockedTex) {
      this.fortHoloLockedMat.emissiveTexture = this.fortHoloLockedTex;
      this.fortHoloLockedMat.opacityTexture = this.fortHoloLockedTex;
      this.fortHoloLockedMat.emissiveColor = Color3.Black();
      this.fortHoloLockedMat.alpha = 0.58;
    } else {
      this.fortHoloLockedMat.emissiveColor = Color3.FromHexString("#FFD23F");
      this.fortHoloLockedMat.alpha = 0.18;
    }
    this.ownedMaterials.push(this.fortHoloLockedMat);

    const holoReadyProto = this.createHoloPadDecalProto(
      "fort-holo-ready-proto",
      this.fortHoloReadyMat,
    );
    const holoLockedProto = this.createHoloPadDecalProto(
      "fort-holo-locked-proto",
      this.fortHoloLockedMat,
    );

    // Electric-cyan #19B8FF 3D silhouette & wireframe hologram materials (crisp ALPHA_COMBINE, excluded from GlowLayer, 0 lights!)
    const holoBodyMat = this.makeEmissiveMat("fort-holo-cyan-body-mat", "#19B8FF", {
      alpha: 0.18,
      backFaceCulling: false,
      freeze: false,
    });
    holoBodyMat.alphaMode = Constants.ALPHA_COMBINE;
    holoBodyMat.disableDepthWrite = true;
    holoBodyMat.maxSimultaneousLights = 0;
    this.fortHoloCyanBodyMat = holoBodyMat;

    const holoWireMat = this.makeEmissiveMat("fort-holo-cyan-wire-mat", "#19B8FF", {
      alpha: 0.5,
      backFaceCulling: false,
      freeze: false,
    });
    holoWireMat.wireframe = true;
    holoWireMat.alphaMode = Constants.ALPHA_COMBINE;
    holoWireMat.disableDepthWrite = true;
    holoWireMat.maxSimultaneousLights = 0;
    this.fortHoloCyanWireMat = holoWireMat;

    const holo3dProtos = new Map<FortificationKind, Mesh>();
    const holoWireProtos = new Map<FortificationKind, Mesh>();
    const holoCostBadgeProtos = new Map<number, Mesh>();

    // Pre-build electric-cyan #19B8FF 3D holo & wireframe prototypes for ALL 6 player-selectable fortification kinds
    for (let k = 0; k < FORTIFICATION_CYCLE_ORDER.length; k += 1) {
      const fKind = FORTIFICATION_CYCLE_ORDER[k];
      if (!fKind || holo3dProtos.has(fKind)) continue;
      const bodyProto = this.createFortHoloSilhouetteMesh(
        `fort-holo-3d-proto-${fKind}`,
        fKind,
        holoBodyMat,
      );
      bodyProto.isVisible = false;
      this.ownedMeshes.push(bodyProto);
      holo3dProtos.set(fKind, bodyProto);

      const wireProto = bodyProto.clone(`fort-holo-wire-proto-${fKind}`, null, true);
      wireProto.material = holoWireMat;
      wireProto.isVisible = false;
      wireProto.isPickable = false;
      this.excludeFromGlowLayers(wireProto);
      this.ownedMeshes.push(wireProto);
      holoWireProtos.set(fKind, wireProto);
    }

    for (const badgeCost of [1, 2] as const) {
      const costBadgeMat = this.getOrCreateFortCostBadgeMaterial(badgeCost);
      const costBadgeProto = CreatePlane(
        `fort-holo-cost-proto-${String(badgeCost)}`,
        { width: 1.18, height: 0.48 },
        this.scene,
      );
      costBadgeProto.material = costBadgeMat;
      costBadgeProto.isVisible = false;
      costBadgeProto.isPickable = false;
      this.excludeFromGlowLayers(costBadgeProto);
      this.ownedMeshes.push(costBadgeProto);
      holoCostBadgeProtos.set(badgeCost, costBadgeProto);
    }

    // Shared lean instanced prototypes for Saw-Trap, Mortar, Breached Wreckage, and player-cycled alternate pads
    const fortMetalMat = this.makeLitMat("fort-metal-mat", "#FFFFFF", {
      specular: 0.28,
      maxLights: 2,
    });
    const wreckageMat = this.makeLitMat("fort-wreckage-mat", "#221E1D", {
      specular: 0.16,
      emissiveHex: "#180B07",
      maxLights: 2,
    });

    const sawHousingProto = createSawTrapHousing("fort-saw-housing-proto", this.scene);
    const sawBladeProto = createSawBlade("fort-saw-blade-proto", this.scene);
    const mortarBaseProto = createMortarBase("fort-mortar-base-proto", this.scene);
    const mortarTubeProto = createMortarTube("fort-mortar-tube-proto", this.scene);
    for (const proto of [sawHousingProto, sawBladeProto, mortarBaseProto, mortarTubeProto]) {
      proto.material = fortMetalMat;
      proto.isVisible = false;
      proto.isPickable = false;
      this.ownedMeshes.push(proto);
    }

    const wreckParts: Mesh[] = [];
    const wSlab = CreateBox(
      "fort-wreck-slab",
      { width: 1.85, height: 0.24, depth: 1.15 },
      this.scene,
    );
    wSlab.position.set(0, 0.14, 0);
    wSlab.rotation.set(0.12, 0.18, 0.24);
    wSlab.computeWorldMatrix(true);
    wreckParts.push(wSlab);
    const wBeam = CreateBox(
      "fort-wreck-beam",
      { width: 1.45, height: 0.14, depth: 0.16 },
      this.scene,
    );
    wBeam.position.set(0.22, 0.28, -0.1);
    wBeam.rotation.set(0.22, -0.42, 0.58);
    wBeam.computeWorldMatrix(true);
    wreckParts.push(wBeam);
    const wreckageProto =
      Mesh.MergeMeshes(wreckParts, true, true, undefined, false, false) ?? wSlab;
    wreckageProto.name = "fort-wreckage-proto";
    wreckageProto.material = wreckageMat;
    wreckageProto.isVisible = false;
    wreckageProto.isPickable = false;
    this.ownedMeshes.push(wreckageProto);

    const altSolidProtos = new Map<FortificationKind, Mesh>();
    const altSolidMat = this.makeLitMat("fort-alt-built-mat", "#414D3B", {
      specular: 0.34,
      maxLights: 2,
    });
    for (const fKind of [
      "barbed-wire",
      "shock-coil",
      "auto-turret",
      "floodlight-generator",
    ] as const) {
      const solidProto = this.createFortHoloSilhouetteMesh(
        `fort-alt-solid-proto-${fKind}`,
        fKind,
        altSolidMat,
      );
      solidProto.isVisible = false;
      this.ownedMeshes.push(solidProto);
      altSolidProtos.set(fKind, solidProto);
    }

    for (let i = 0; i < slotDefs.length; i += 1) {
      const def = slotDefs[i];
      if (!def) continue;

      const groundY = sampleTerrainHeight(def.x, def.z);
      const root = new TransformNode(`fort-root-${def.id}`, this.scene);
      root.parent = this.entitiesRoot;
      root.position.set(def.x, groundY, def.z);
      root.rotation.y = def.yaw;
      root.setEnabled(false);
      this.ownedNodes.push(root);

      // 1. Ground-flush stenciled tactical blueprint decal + electric-cyan #19B8FF 3D hologram (all 6 kinds!) + gold cost badge
      const holoRoot = new TransformNode(`fort-holo-${def.id}`, this.scene);
      holoRoot.parent = root;
      holoRoot.setEnabled(false);
      this.ownedNodes.push(holoRoot);

      const holoReadyMesh = holoReadyProto.createInstance(`fort-holo-ready-${def.id}`);
      holoReadyMesh.parent = holoRoot;
      holoReadyMesh.position.y = 0.045;
      holoReadyMesh.isPickable = false;
      holoReadyMesh.setEnabled(false);
      this.ownedMeshes.push(holoReadyMesh);

      const holoLockedMesh = holoLockedProto.createInstance(`fort-holo-locked-${def.id}`);
      holoLockedMesh.parent = holoRoot;
      holoLockedMesh.position.y = 0.045;
      holoLockedMesh.isPickable = false;
      holoLockedMesh.setEnabled(true);
      this.ownedMeshes.push(holoLockedMesh);

      const holoByKind = new Map<FortificationKind, FortHoloVariantPair>();
      let holo3dMesh!: InstancedMesh;
      let holoWireMesh!: InstancedMesh;
      for (let k = 0; k < FORTIFICATION_CYCLE_ORDER.length; k += 1) {
        const fKind = FORTIFICATION_CYCLE_ORDER[k];
        if (!fKind) continue;
        const bodyProto = holo3dProtos.get(fKind);
        const wireProto = holoWireProtos.get(fKind);
        if (!bodyProto || !wireProto) continue;
        const isDefaultKind = fKind === def.kind;
        const bodyInst = bodyProto.createInstance(
          isDefaultKind ? `fort-holo-3d-${def.id}` : `fort-holo-3d-${def.id}-${fKind}`,
        );
        bodyInst.parent = holoRoot;
        bodyInst.isPickable = false;
        bodyInst.setEnabled(isDefaultKind);
        this.ownedMeshes.push(bodyInst);

        const wireInst = wireProto.createInstance(
          isDefaultKind ? `fort-holo-wire-${def.id}` : `fort-holo-wire-${def.id}-${fKind}`,
        );
        wireInst.parent = holoRoot;
        wireInst.isPickable = false;
        wireInst.scaling.set(1.015, 1.015, 1.015);
        wireInst.setEnabled(isDefaultKind);
        this.ownedMeshes.push(wireInst);

        holoByKind.set(fKind, { body: bodyInst, wire: wireInst });
        if (isDefaultKind) {
          holo3dMesh = bodyInst;
          holoWireMesh = wireInst;
        }
      }

      const holoCostBadges = new Map<number, InstancedMesh>();
      let holoCostBadge!: InstancedMesh;
      for (const badgeCost of [1, 2] as const) {
        const badgeProto = holoCostBadgeProtos.get(badgeCost);
        if (!badgeProto) continue;
        const isDefaultCost = badgeCost === def.cost;
        const badgeInst = badgeProto.createInstance(
          isDefaultCost
            ? `fort-holo-cost-${def.id}`
            : `fort-holo-cost-${def.id}-c${String(badgeCost)}`,
        );
        badgeInst.parent = holoRoot;
        badgeInst.position.set(
          0,
          def.kind === "barbed-wire" ? 1.65 : def.kind === "floodlight-generator" ? 3.25 : 2.55,
          0,
        );
        badgeInst.billboardMode = AbstractMesh.BILLBOARDMODE_Y;
        badgeInst.isPickable = false;
        badgeInst.setEnabled(isDefaultCost);
        this.ownedMeshes.push(badgeInst);
        holoCostBadges.set(badgeCost, badgeInst);
        if (isDefaultCost) {
          holoCostBadge = badgeInst;
        }
      }

      // 1b. Breached low wreckage silhouette shown when built fortification is destroyed (hp <= 0)
      const wreckageRoot = new TransformNode(`fort-wreckage-${def.id}`, this.scene);
      wreckageRoot.parent = root;
      wreckageRoot.setEnabled(false);
      this.ownedNodes.push(wreckageRoot);

      const wreckInst = wreckageProto.createInstance(`fort-wreckage-mesh-${def.id}`);
      wreckInst.parent = wreckageRoot;
      wreckInst.isPickable = false;
      this.ownedMeshes.push(wreckInst);

      // 2. Built active tactical structure per fortification kind (fallbacks disposed once .glb loads!)
      const builtRoot = new TransformNode(`fort-built-${def.id}`, this.scene);
      builtRoot.parent = root;
      builtRoot.setEnabled(false);
      this.ownedNodes.push(builtRoot);

      const defaultBuiltSubRoot = new TransformNode(`fort-built-default-${def.id}`, this.scene);
      defaultBuiltSubRoot.parent = builtRoot;
      this.ownedNodes.push(defaultBuiltSubRoot);

      const altBuiltSubRoots = new Map<FortificationKind, TransformNode>();
      const sawBlades: InstancedMesh[] = [];
      let mortarTube: InstancedMesh | null = null;
      for (let k = 0; k < FORTIFICATION_CYCLE_ORDER.length; k += 1) {
        const fKind = FORTIFICATION_CYCLE_ORDER[k];
        if (!fKind || fKind === def.kind) continue;
        const subRoot = new TransformNode(`fort-built-alt-${def.id}-${fKind}`, this.scene);
        subRoot.parent = builtRoot;
        subRoot.setEnabled(false);
        this.ownedNodes.push(subRoot);
        altBuiltSubRoots.set(fKind, subRoot);

        if (fKind === "saw-trap") {
          const housing = sawHousingProto.createInstance(`fort-saw-housing-${def.id}`);
          housing.parent = subRoot;
          housing.position.set(0, 0.24, 0);
          housing.isPickable = false;
          this.ownedMeshes.push(housing);
          for (const bx of [-0.62, 0.62]) {
            const blade = sawBladeProto.createInstance(
              `fort-saw-blade-${def.id}-${bx < 0 ? "l" : "r"}`,
            );
            blade.parent = subRoot;
            blade.position.set(bx, 0.44, 0.16);
            blade.isPickable = false;
            this.ownedMeshes.push(blade);
            sawBlades.push(blade);
          }
        } else if (fKind === "mortar") {
          const mBase = mortarBaseProto.createInstance(`fort-mortar-base-${def.id}`);
          mBase.parent = subRoot;
          mBase.position.set(0, 0.12, 0);
          mBase.isPickable = false;
          this.ownedMeshes.push(mBase);
          const mTube = mortarTubeProto.createInstance(`fort-mortar-tube-${def.id}`);
          mTube.parent = subRoot;
          mTube.position.set(0, MORTAR_TUBE_REST_Y, MORTAR_TUBE_Z);
          mTube.rotation.x = MORTAR_TUBE_TILT_RAD;
          mTube.isPickable = false;
          this.ownedMeshes.push(mTube);
          mortarTube = mTube;
        } else {
          const solidProto = altSolidProtos.get(fKind);
          if (solidProto) {
            const altInst = solidProto.createInstance(`fort-alt-mesh-${def.id}-${fKind}`);
            altInst.parent = subRoot;
            altInst.isPickable = false;
            this.ownedMeshes.push(altInst);
          }
        }
      }

      // Progressive damage wear sparks + dark smoke/ember haze (enabled below 65% HP, zero extra lights)
      const damageSparks: InstancedMesh[] = [];
      for (let ds = 0; ds < FORT_DAMAGE_SPARK_COUNT; ds += 1) {
        const spark = this.expSparkProto.createInstance(`fort-dmg-spark-${def.id}-${String(ds)}`);
        spark.parent = builtRoot;
        spark.rotationQuaternion = new Quaternion();
        spark.isPickable = false;
        spark.setEnabled(false);
        this.ownedMeshes.push(spark);
        damageSparks.push(spark);
      }

      const damageSmokeMat = this.makeEmissiveMat(`fort-dmg-smoke-mat-${def.id}`, "#2E2A2A", {
        alpha: 0.46,
        backFaceCulling: false,
        freeze: false,
      });
      damageSmokeMat.disableDepthWrite = true;
      damageSmokeMat.maxSimultaneousLights = 0;
      if (this.goreTextures?.fireballCloud) {
        damageSmokeMat.opacityTexture = this.goreTextures.fireballCloud;
      }
      const damageSmokeMesh = CreateSphere(
        `fort-dmg-smoke-${def.id}`,
        { diameter: 1.25, segments: 6 },
        this.scene,
      );
      damageSmokeMesh.parent = builtRoot;
      damageSmokeMesh.position.set(0, def.kind === "barbed-wire" ? 0.85 : 1.45, 0);
      damageSmokeMesh.material = damageSmokeMat;
      damageSmokeMesh.isPickable = false;
      damageSmokeMesh.setEnabled(false);
      this.excludeFromGlowLayers(damageSmokeMesh);
      this.ownedMeshes.push(damageSmokeMesh);

      const fallbacks: AbstractMesh[] = [];
      const shadowMeshes: AbstractMesh[] = [];
      let shockRing: Mesh | null = null;
      let shockRingMat: StandardMaterial | null = null;
      const shockArcs: InstancedMesh[] = [];
      const floodlightCones: Mesh[] = [];
      let floodlightGroundRing: Mesh | null = null;
      let floodlightConeMat: StandardMaterial | null = null;
      let floodlightConeInnerMat: StandardMaterial | null = null;
      let floodlightGroundMat: StandardMaterial | null = null;
      let turretHead: TransformNode | null = null;
      let turretFlashRig: MuzzleFlashRig | null = null;

      if (def.kind === "barbed-wire") {
        // Fallback Czech-hedgehog posts + razor coils (disposed once fort-barbed-wire.glb loads)
        const frameParts: Mesh[] = [];
        for (const px of [-1.65, 0, 1.65]) {
          for (const tilt of [-0.55, 0.55]) {
            const beam = CreateBox(
              `fort-wire-post-${def.id}-${String(px)}-${String(tilt)}`,
              { width: 0.11, height: 1.28, depth: 0.11 },
              this.scene,
            );
            beam.position.set(px, 0.5, 0);
            beam.rotation.x = tilt;
            beam.computeWorldMatrix(true);
            frameParts.push(beam);
          }
        }
        const crossbar = CreateBox(
          `fort-wire-bar-${def.id}`,
          { width: 3.7, height: 0.1, depth: 0.1 },
          this.scene,
        );
        crossbar.position.set(0, 0.56, 0);
        crossbar.computeWorldMatrix(true);
        frameParts.push(crossbar);

        const mergedFrame = Mesh.MergeMeshes(frameParts, true, true, undefined, false, false);
        if (mergedFrame) {
          mergedFrame.name = `fort-wire-frame-${def.id}`;
          mergedFrame.parent = defaultBuiltSubRoot;
          mergedFrame.material = wireSteelMat;
          mergedFrame.isPickable = false;
          fallbacks.push(mergedFrame);
        }

        const coilParts: Mesh[] = [];
        for (let c = 0; c < 5; c += 1) {
          const coil = CreateTorus(
            `fort-wire-coil-${def.id}-${String(c)}`,
            { diameter: 0.78, thickness: 0.045, tessellation: 12 },
            this.scene,
          );
          coil.position.set(-1.45 + c * 0.72, 0.56, (c % 2 === 0 ? 1 : -1) * 0.08);
          coil.rotation.set(0.32, Math.PI * 0.5 + (c % 2 === 0 ? 0.25 : -0.25), 0);
          coil.computeWorldMatrix(true);
          coilParts.push(coil);
        }
        const mergedCoils = Mesh.MergeMeshes(coilParts, true, true, undefined, false, false);
        if (mergedCoils) {
          mergedCoils.name = `fort-wire-coils-${def.id}`;
          mergedCoils.parent = defaultBuiltSubRoot;
          mergedCoils.material = wireRazorMat;
          mergedCoils.isPickable = false;
          fallbacks.push(mergedCoils);
        }
      } else if (def.kind === "shock-coil") {
        // Fallback Tesla pylon meshes (disposed once fort-shock-coil.glb loads) + 3 live crackling lightningTendrilProto arcs!
        const plinth = CreateCylinder(
          `fort-coil-plinth-${def.id}`,
          { height: 0.34, diameterTop: 0.96, diameterBottom: 1.24, tessellation: 8 },
          this.scene,
        );
        plinth.position.y = 0.17;
        plinth.computeWorldMatrix(true);

        const mast = CreateCylinder(
          `fort-coil-mast-${def.id}`,
          { height: 1.75, diameterTop: 0.22, diameterBottom: 0.36, tessellation: 10 },
          this.scene,
        );
        mast.position.y = 1.15;
        mast.computeWorldMatrix(true);

        const mergedMast = Mesh.MergeMeshes([plinth, mast], true, true, undefined, false, false);
        if (mergedMast) {
          mergedMast.name = `fort-coil-body-${def.id}`;
          mergedMast.parent = defaultBuiltSubRoot;
          mergedMast.material = coilSteelMat;
          mergedMast.isPickable = false;
          fallbacks.push(mergedMast);
          shadowMeshes.push(mergedMast);
        }

        const collarParts: Mesh[] = [];
        for (const cy of [0.78, 1.18, 1.56]) {
          const collar = CreateTorus(
            `fort-coil-collar-${def.id}-${String(cy)}`,
            { diameter: 0.56, thickness: 0.075, tessellation: 12 },
            this.scene,
          );
          collar.position.y = cy;
          collar.computeWorldMatrix(true);
          collarParts.push(collar);
        }
        const mergedCollars = Mesh.MergeMeshes(collarParts, true, true, undefined, false, false);
        if (mergedCollars) {
          mergedCollars.name = `fort-coil-collars-${def.id}`;
          mergedCollars.parent = defaultBuiltSubRoot;
          mergedCollars.material = coilCopperMat;
          mergedCollars.isPickable = false;
          fallbacks.push(mergedCollars);
        }

        const dome = CreateSphere(
          `fort-coil-dome-${def.id}`,
          { diameter: 0.46, segments: 10 },
          this.scene,
        );
        dome.parent = defaultBuiltSubRoot;
        dome.position.y = 2.08;
        dome.material = coilRazorMat;
        dome.isPickable = false;
        fallbacks.push(dome);
        shadowMeshes.push(dome);

        shockRingMat = this.makeEmissiveMat(`fort-coil-ring-mat-${def.id}`, "#3DE8FF", {
          alpha: 0.72,
          freeze: false,
          bucket: this.fortShockCoilFallbackMaterials,
        });
        shockRingMat.disableDepthWrite = true;
        shockRing = CreateTorus(
          `fort-coil-ring-${def.id}`,
          { diameter: 1.45, thickness: 0.08, tessellation: 18 },
          this.scene,
        );
        shockRing.parent = defaultBuiltSubRoot;
        shockRing.position.y = 1.65;
        shockRing.material = shockRingMat;
        shockRing.isPickable = false;
        fallbacks.push(shockRing);

        // Low fallback rails (disposed once fort-shock-coil.glb loads)
        const railParts: Mesh[] = [];
        for (const ry of [0.34, 0.72]) {
          const rail = CreateBox(
            `fort-coil-wire-${def.id}-${String(ry)}`,
            { width: 2.6, height: 0.045, depth: 0.045 },
            this.scene,
          );
          rail.position.set(0, ry, 0.32);
          rail.computeWorldMatrix(true);
          railParts.push(rail);
        }
        const mergedRails = Mesh.MergeMeshes(railParts, true, true, undefined, false, false);
        if (mergedRails) {
          mergedRails.name = `fort-coil-rails-${def.id}`;
          mergedRails.parent = defaultBuiltSubRoot;
          mergedRails.material = coilRailMat;
          mergedRails.isPickable = false;
          fallbacks.push(mergedRails);
        }

        // 3 live instanced crackling lightningTendrilProto arcs snapping around the Tesla crown & nearby targets (zero CreateBox sticks!)
        for (let a = 0; a < FORT_SHOCK_ARC_COUNT; a += 1) {
          const arc = this.lightningTendrilProto.createInstance(
            `fort-coil-arc-${def.id}-${String(a)}`,
          );
          arc.parent = defaultBuiltSubRoot;
          arc.rotationQuaternion = new Quaternion();
          arc.isPickable = false;
          this.ownedMeshes.push(arc);
          shockArcs.push(arc);
        }
      } else if (def.kind === "floodlight-generator") {
        // Fallback tactical diesel generator + mast + twin LED heads (disposed once fort-floodlight.glb loads)
        const genBody = CreateBox(
          `fort-floodlight-gen-${def.id}`,
          { width: 0.84, height: 0.64, depth: 1.08 },
          this.scene,
        );
        genBody.parent = defaultBuiltSubRoot;
        genBody.position.set(0, 0.47, 0);
        genBody.material = floodOliveMat;
        genBody.isPickable = false;
        fallbacks.push(genBody);
        shadowMeshes.push(genBody);

        const mastParts: Mesh[] = [];
        const mastCol = CreateCylinder(
          `fort-floodlight-mast-col-${def.id}`,
          { height: 2.0, diameterTop: 0.09, diameterBottom: 0.16, tessellation: 8 },
          this.scene,
        );
        mastCol.position.set(0, 1.78, 0.02);
        mastCol.computeWorldMatrix(true);
        mastParts.push(mastCol);

        const tbar = CreateBox(
          `fort-floodlight-tbar-${def.id}`,
          { width: 1.12, height: 0.085, depth: 0.085 },
          this.scene,
        );
        tbar.position.set(0, 2.74, 0.02);
        tbar.computeWorldMatrix(true);
        mastParts.push(tbar);

        const mergedMast = Mesh.MergeMeshes(mastParts, true, true, undefined, false, false);
        if (mergedMast) {
          mergedMast.name = `fort-floodlight-mast-${def.id}`;
          mergedMast.parent = defaultBuiltSubRoot;
          mergedMast.material = floodSteelMat;
          mergedMast.isPickable = false;
          fallbacks.push(mergedMast);
          shadowMeshes.push(mergedMast);
        }

        for (const sx of [-0.38, 0.38]) {
          const lens = CreateBox(
            `fort-floodlight-lens-${def.id}-${String(sx)}`,
            { width: 0.42, height: 0.26, depth: 0.12 },
            this.scene,
          );
          lens.parent = defaultBuiltSubRoot;
          lens.position.set(sx, 2.92, 0.06);
          lens.rotation.set(0.22, sx < 0 ? -0.18 : 0.18, 0);
          lens.material = floodLensMat;
          lens.isPickable = false;
          fallbacks.push(lens);
        }

        // Permanent 0-light layered unlit volumetric twin cold-white (#BDE5F5) floodlight cones + 12m illuminated ground pool!
        // Uses ZERO Babylon Light objects so activeLights <= 4 is strictly preserved on Xbox WebView2.
        floodlightConeMat = this.makeEmissiveMat(`fort-floodlight-cone-mat-${def.id}`, "#BDE5F5", {
          alpha: 0.24,
          backFaceCulling: false,
          freeze: false,
        });
        floodlightConeMat.disableLighting = true;
        floodlightConeMat.alphaMode = Constants.ALPHA_ADD;
        floodlightConeMat.disableDepthWrite = true;
        floodlightConeMat.maxSimultaneousLights = 0;
        if (this.floodlightBeamTex) {
          floodlightConeMat.opacityTexture = this.floodlightBeamTex;
        }

        floodlightConeInnerMat = this.makeEmissiveMat(
          `fort-floodlight-cone-inner-mat-${def.id}`,
          "#E0F6FF",
          {
            alpha: 0.26,
            backFaceCulling: false,
            freeze: false,
          },
        );
        floodlightConeInnerMat.disableLighting = true;
        floodlightConeInnerMat.alphaMode = Constants.ALPHA_ADD;
        floodlightConeInnerMat.disableDepthWrite = true;
        floodlightConeInnerMat.maxSimultaneousLights = 0;
        if (this.floodlightBeamTex) {
          floodlightConeInnerMat.opacityTexture = this.floodlightBeamTex;
        }

        const coneLen = 11.5;
        const halfLen = coneLen * 0.5;
        const innerLen = 10.6;
        const innerHalfLen = innerLen * 0.5;
        const pitchDown = 0.22;
        const cosPitch = Math.cos(pitchDown);
        const sinPitch = Math.sin(pitchDown);
        // CreateCylinder assigns uv.v=1 at +Y (diameterTop) and uv.v=0 at -Y (diameterBottom).
        // Rotating by -(PI/2 - pitchDown) aims -Y (wide end, uv.v=0) forward & down along the beam
        // while anchoring +Y (narrow emitter end, uv.v=1, max opacity) directly at the lamp housing.
        const conePitchX = -(Math.PI * 0.5 - pitchDown);
        const headSpecs = [
          { idx: 0, sx: -0.38, yaw: -0.18 },
          { idx: 1, sx: 0.38, yaw: 0.18 },
        ] as const;
        for (const hs of headSpecs) {
          const dirX = cosPitch * Math.sin(hs.yaw);
          const dirY = -sinPitch;
          const dirZ = cosPitch * Math.cos(hs.yaw);

          const cone = CreateCylinder(
            `fort-floodlight-cone-${def.id}-${String(hs.idx)}`,
            {
              height: coneLen,
              diameterTop: 0.44,
              diameterBottom: 5.2,
              tessellation: 14,
              cap: Mesh.NO_CAP,
            },
            this.scene,
          );
          cone.parent = defaultBuiltSubRoot;
          cone.position.set(hs.sx + dirX * halfLen, 2.92 + dirY * halfLen, 0.12 + dirZ * halfLen);
          cone.rotation.set(conePitchX, hs.yaw, 0);
          cone.material = floodlightConeMat;
          cone.isPickable = false;
          this.excludeFromGlowLayers(cone);
          this.ownedMeshes.push(cone);
          floodlightCones.push(cone);

          const innerCone = CreateCylinder(
            `fort-floodlight-cone-inner-${def.id}-${String(hs.idx)}`,
            {
              height: innerLen,
              diameterTop: 0.24,
              diameterBottom: 2.7,
              tessellation: 12,
              cap: Mesh.NO_CAP,
            },
            this.scene,
          );
          innerCone.parent = defaultBuiltSubRoot;
          innerCone.position.set(
            hs.sx + dirX * innerHalfLen,
            2.92 + dirY * innerHalfLen,
            0.12 + dirZ * innerHalfLen,
          );
          innerCone.rotation.set(conePitchX, hs.yaw, 0);
          innerCone.material = floodlightConeInnerMat;
          innerCone.isPickable = false;
          this.excludeFromGlowLayers(innerCone);
          this.ownedMeshes.push(innerCone);
          floodlightCones.push(innerCone);
        }

        floodlightGroundMat = this.makeEmissiveMat(
          `fort-floodlight-ground-mat-${def.id}`,
          "#BDE5F5",
          {
            alpha: 0.3,
            backFaceCulling: false,
            freeze: false,
          },
        );
        floodlightGroundMat.disableLighting = true;
        floodlightGroundMat.alphaMode = Constants.ALPHA_ADD;
        floodlightGroundMat.disableDepthWrite = true;
        floodlightGroundMat.maxSimultaneousLights = 0;
        floodlightGroundMat.zOffset = -1.35;
        if (this.floodlightGroundTex) {
          floodlightGroundMat.opacityTexture = this.floodlightGroundTex;
        }
        floodlightGroundRing = CreateGround(
          `fort-floodlight-ground-${def.id}`,
          { width: FLOODLIGHT_RADIUS * 2, height: FLOODLIGHT_RADIUS * 2, subdivisions: 1 },
          this.scene,
        );
        // Parent directly to unrotated entitiesRoot so world-space terrain-normal quaternion is never
        // double-rotated by builtRoot / root's slot.yaw on sloped Helipad ramp terrain.
        floodlightGroundRing.parent = this.entitiesRoot;
        floodlightGroundRing.position.set(def.x, groundY + 0.075, def.z);
        floodlightGroundRing.rotationQuaternion = new Quaternion();
        this.orientToTerrainNormal(def.x, def.z, 0, floodlightGroundRing.rotationQuaternion);
        floodlightGroundRing.material = floodlightGroundMat;
        floodlightGroundRing.isPickable = false;
        floodlightGroundRing.setEnabled(false);
        this.excludeFromGlowLayers(floodlightGroundRing);
        this.ownedMeshes.push(floodlightGroundRing);
      } else {
        // Compact tripod sentry auto-turret (fallback disposed once fort-auto-turret.glb loads)
        const baseParts: Mesh[] = [];
        for (let l = 0; l < 3; l += 1) {
          const ang = (l / 3) * Math.PI * 2;
          const leg = CreateCylinder(
            `fort-turret-leg-${def.id}-${String(l)}`,
            { height: 1.25, diameter: 0.1, tessellation: 6 },
            this.scene,
          );
          leg.position.set(Math.cos(ang) * 0.42, 0.56, Math.sin(ang) * 0.42);
          leg.rotation.set(Math.sin(ang) * 0.46, 0, -Math.cos(ang) * 0.46);
          bakeVertexColor(leg, "#283038");
          leg.computeWorldMatrix(true);
          baseParts.push(leg);
        }

        const hub = CreateCylinder(
          `fort-turret-hub-${def.id}`,
          { height: 0.34, diameter: 0.46, tessellation: 10 },
          this.scene,
        );
        hub.position.y = 1.12;
        bakeVertexColor(hub, "#3D492C");
        hub.computeWorldMatrix(true);
        baseParts.push(hub);

        const mergedBase = Mesh.MergeMeshes(baseParts, true, true, undefined, false, false);
        if (mergedBase) {
          mergedBase.name = `fort-turret-base-${def.id}`;
          mergedBase.parent = defaultBuiltSubRoot;
          mergedBase.material = turretMergedMat;
          mergedBase.isPickable = false;
          fallbacks.push(mergedBase);
          shadowMeshes.push(mergedBase);
        }

        turretHead = new TransformNode(`fort-turret-head-${def.id}`, this.scene);
        turretHead.parent = defaultBuiltSubRoot;
        turretHead.position.y = 1.42;
        this.ownedNodes.push(turretHead);

        const headParts: Mesh[] = [];
        const body = CreateBox(
          `fort-turret-body-${def.id}`,
          { width: 0.48, height: 0.34, depth: 0.72 },
          this.scene,
        );
        bakeVertexColor(body, "#3D492C");
        body.computeWorldMatrix(true);
        headParts.push(body);

        const stripe = CreateBox(
          `fort-turret-stripe-${def.id}`,
          { width: 0.5, height: 0.08, depth: 0.24 },
          this.scene,
        );
        stripe.position.set(0, 0.06, -0.08);
        bakeVertexColor(stripe, "#F5A623");
        stripe.computeWorldMatrix(true);
        headParts.push(stripe);

        for (const bx of [-0.1, 0.1]) {
          const barrel = CreateCylinder(
            `fort-turret-barrel-${def.id}-${String(bx)}`,
            { height: 0.88, diameter: 0.072, tessellation: 8 },
            this.scene,
          );
          barrel.rotation.x = Math.PI * 0.5;
          barrel.position.set(bx, -0.02, 0.74);
          bakeVertexColor(barrel, "#283038");
          barrel.computeWorldMatrix(true);
          headParts.push(barrel);
        }

        const mergedHead = Mesh.MergeMeshes(headParts, true, true, undefined, false, false);
        if (mergedHead) {
          mergedHead.name = `fort-turret-gun-${def.id}`;
          mergedHead.parent = turretHead;
          mergedHead.material = turretMergedMat;
          mergedHead.isPickable = false;
          fallbacks.push(mergedHead);
          shadowMeshes.push(mergedHead);
        }

        const sensor = CreateSphere(
          `fort-turret-sensor-${def.id}`,
          { diameter: 0.18, segments: 8 },
          this.scene,
        );
        sensor.parent = turretHead;
        sensor.position.set(0, 0.18, 0.32);
        sensor.material = sensorMat;
        sensor.isPickable = false;
        fallbacks.push(sensor);

        turretFlashRig = createMuzzleFlashRig(this.scene, {
          namePrefix: `fort-turret-flash-${def.id}`,
          rootNodeName: `fort-turret-flash-${def.id}`,
          parent: turretHead,
          renderingGroupId: 0,
          starSize: 0.18,
          plumeLength: 0.26,
          plumeWidth: 0.11,
          sideVentWidth: 0.16,
          sideVentHeight: 0.06,
          coreSize: 0.1,
          excludeFromGlow: true,
        });
        turretFlashRig.root.position.set(0.1, -0.02, 1.22);
        turretFlashRig.setEnabled(false);
      }

      this.fortificationRigs.push({
        def,
        kind: def.kind,
        activeKind: def.kind,
        root,
        holoRoot,
        holoReadyMesh,
        holoLockedMesh,
        holo3dMesh,
        holoWireMesh,
        holoByKind,
        holoCostBadge,
        holoCostBadges,
        activeCostBadge: def.cost,
        viewerInside: false,
        builtRoot,
        defaultBuiltSubRoot,
        altBuiltSubRoots,
        altModels: new Map(),
        sawBlades,
        mortarTube,
        wreckageRoot,
        wreckageEnabled: false,
        damageSparks,
        damageSmokeMesh,
        damageSmokeMat,
        fallbacks,
        shadowMeshes,
        modelInstance: null,
        usingModel: false,
        modelTurretHead: null,
        shockRing,
        shockRingMat,
        shockArcs,
        floodlightCones,
        floodlightGroundRing,
        floodlightConeMat,
        floodlightConeInnerMat,
        floodlightGroundMat,
        turretHead,
        turretFlashRig,
        turretBarrelSide: 1,
        turretFlashRoll: i * 1.1,
        lastFlashSec: 0,
        rootEnabled: false,
        holoEnabled: false,
        builtEnabled: false,
        floodlightGroundEnabled: false,
        lastAffordable: null,
        lastTurretFlash: false,
        damageWearVisible: false,
        cachedX: def.x,
        cachedY: groundY,
        cachedZ: def.z,
        cachedYaw: def.yaw,
      });
    }
  }

  /** Swaps the plain stand-ins of a rig's other kinds for the real models once they are loaded. */
  private bindFortAltModels(fort: FortificationRig): void {
    for (const [kind, subRoot] of fort.altBuiltSubRoots) {
      const modelId = FORT_MODEL_IDS[kind];
      if (!modelId || fort.altModels.has(kind) || !this.catalog.isLoaded(modelId)) continue;
      const prefix = `glb-fort-${fort.def.id}-${kind}`;
      const instance = this.catalog.instantiate(modelId, {
        namePrefix: prefix,
        freezeWorldMatrix: false,
      });
      if (!instance) continue;
      for (const standIn of subRoot.getChildMeshes(false)) standIn.dispose();
      instance.root.parent = subRoot;
      instance.root.position.set(0, 0, 0);
      instance.root.rotation.set(0, 0, 0);
      fort.altModels.set(kind, {
        instance,
        turretHead:
          kind === "auto-turret"
            ? detachQuaternion(findModelNode(instance.root, prefix, "TurretHead"))
            : null,
      });
      if (kind !== "barbed-wire") {
        this.registerHeroShadowCasters(instance.root, true);
      }
    }
  }

  /** Gives each slot a rig built for its kind while there is one, then any rig that is left. */
  private assignFortRigs(slots: EntitiesSimState["fortifications"]): void {
    let changed = this.fortRigBySlot.length !== slots.length;
    for (let i = 0; i < slots.length && !changed; i += 1) {
      changed = this.fortSlotKinds[i] !== slots[i]?.kind;
    }
    if (!changed) return;
    this.fortRigBySlot.length = slots.length;
    this.fortSlotKinds.length = slots.length;
    const free = new Set(this.fortificationRigs);
    for (const sameKindOnly of [true, false]) {
      for (let i = 0; i < slots.length; i += 1) {
        const kind = slots[i]?.kind;
        if (sameKindOnly) {
          this.fortSlotKinds[i] = kind;
          this.fortRigBySlot[i] = undefined;
        }
        if (this.fortRigBySlot[i]) continue;
        for (const rig of free) {
          if (sameKindOnly && rig.kind !== kind) continue;
          this.fortRigBySlot[i] = rig;
          free.delete(rig);
          break;
        }
      }
    }
    for (const rig of free) {
      if (rig.rootEnabled) {
        rig.rootEnabled = false;
        rig.root.setEnabled(false);
      }
      if (rig.floodlightGroundRing && rig.floodlightGroundEnabled) {
        rig.floodlightGroundEnabled = false;
        rig.floodlightGroundRing.setEnabled(false);
      }
    }
  }

  private createFortHoloSilhouetteMesh(
    name: string,
    kind: FortificationKind,
    mat: StandardMaterial,
  ): Mesh {
    const parts: Mesh[] = [];
    if (kind === "barbed-wire") {
      for (const px of [-1.55, 0, 1.55]) {
        for (const tilt of [-0.52, 0.52]) {
          const post = CreateBox(
            `${name}-p-${String(px)}-${String(tilt)}`,
            { width: 0.12, height: 1.12, depth: 0.12 },
            this.scene,
          );
          post.position.set(px, 0.48, 0);
          post.rotation.x = tilt;
          post.computeWorldMatrix(true);
          parts.push(post);
        }
      }
      const coilSpan = CreateCylinder(
        `${name}-span`,
        { height: 3.55, diameter: 0.62, tessellation: 8 },
        this.scene,
      );
      coilSpan.rotation.z = Math.PI * 0.5;
      coilSpan.position.set(0, 0.54, 0);
      coilSpan.computeWorldMatrix(true);
      parts.push(coilSpan);
    } else if (kind === "shock-coil") {
      const base = CreateCylinder(
        `${name}-base`,
        { height: 0.34, diameterTop: 0.96, diameterBottom: 1.24, tessellation: 6 },
        this.scene,
      );
      base.position.y = 0.17;
      base.computeWorldMatrix(true);
      parts.push(base);

      const mast = CreateCylinder(
        `${name}-mast`,
        { height: 1.68, diameterTop: 0.24, diameterBottom: 0.38, tessellation: 6 },
        this.scene,
      );
      mast.position.y = 1.12;
      mast.computeWorldMatrix(true);
      parts.push(mast);

      for (const cy of [0.82, 1.24, 1.62]) {
        const ring = CreateTorus(
          `${name}-ring-${String(cy)}`,
          { diameter: 0.66, thickness: 0.08, tessellation: 6 },
          this.scene,
        );
        ring.position.y = cy;
        ring.computeWorldMatrix(true);
        parts.push(ring);
      }

      const dome = CreateSphere(`${name}-dome`, { diameter: 0.48, segments: 4 }, this.scene);
      dome.position.y = 2.04;
      dome.computeWorldMatrix(true);
      parts.push(dome);
    } else if (kind === "floodlight-generator") {
      const gen = CreateBox(`${name}-gen`, { width: 0.86, height: 0.64, depth: 1.08 }, this.scene);
      gen.position.set(0, 0.36, 0);
      gen.computeWorldMatrix(true);
      parts.push(gen);

      const mast = CreateCylinder(
        `${name}-mast`,
        { height: 2.15, diameterTop: 0.11, diameterBottom: 0.18, tessellation: 6 },
        this.scene,
      );
      mast.position.set(0, 1.72, 0);
      mast.computeWorldMatrix(true);
      parts.push(mast);

      const tbar = CreateBox(
        `${name}-tbar`,
        { width: 1.18, height: 0.12, depth: 0.12 },
        this.scene,
      );
      tbar.position.set(0, 2.74, 0.02);
      tbar.computeWorldMatrix(true);
      parts.push(tbar);

      for (const sx of [-0.38, 0.38]) {
        const lamp = CreateBox(
          `${name}-lamp-${String(sx)}`,
          { width: 0.44, height: 0.28, depth: 0.22 },
          this.scene,
        );
        lamp.position.set(sx, 2.9, 0.08);
        lamp.computeWorldMatrix(true);
        parts.push(lamp);
      }
    } else if (kind === "saw-trap") {
      const housing = CreateBox(
        `${name}-housing`,
        { width: 2.2, height: 0.34, depth: 0.72 },
        this.scene,
      );
      housing.position.set(0, 0.24, 0);
      housing.computeWorldMatrix(true);
      parts.push(housing);
      for (const bx of [-0.62, 0.62]) {
        const blade = CreateCylinder(
          `${name}-blade-${String(bx)}`,
          { height: 0.06, diameter: 1.08, tessellation: 12 },
          this.scene,
        );
        blade.position.set(bx, 0.44, 0.16);
        blade.computeWorldMatrix(true);
        parts.push(blade);
      }
    } else if (kind === "mortar") {
      const base = CreateCylinder(
        `${name}-mbase`,
        { height: 0.24, diameterTop: 1.1, diameterBottom: 1.32, tessellation: 8 },
        this.scene,
      );
      base.position.set(0, 0.12, 0);
      base.computeWorldMatrix(true);
      parts.push(base);
      const tube = CreateCylinder(
        `${name}-mtube`,
        { height: 1.48, diameterTop: 0.28, diameterBottom: 0.34, tessellation: 8 },
        this.scene,
      );
      tube.position.set(0, 0.86, 0.12);
      tube.rotation.x = 0.48;
      tube.computeWorldMatrix(true);
      parts.push(tube);
    } else {
      // auto-turret
      for (let l = 0; l < 3; l += 1) {
        const ang = (l / 3) * Math.PI * 2;
        const leg = CreateCylinder(
          `${name}-leg-${String(l)}`,
          { height: 1.24, diameter: 0.11, tessellation: 6 },
          this.scene,
        );
        leg.position.set(Math.cos(ang) * 0.42, 0.56, Math.sin(ang) * 0.42);
        leg.rotation.set(Math.sin(ang) * 0.45, 0, -Math.cos(ang) * 0.45);
        leg.computeWorldMatrix(true);
        parts.push(leg);
      }
      const head = CreateBox(
        `${name}-head`,
        { width: 0.54, height: 0.38, depth: 0.78 },
        this.scene,
      );
      head.position.set(0, 1.4, 0);
      head.computeWorldMatrix(true);
      parts.push(head);

      const barrels = CreateCylinder(
        `${name}-barrels`,
        { height: 0.94, diameter: 0.18, tessellation: 6 },
        this.scene,
      );
      barrels.rotation.x = Math.PI * 0.5;
      barrels.position.set(0, 1.38, 0.72);
      barrels.computeWorldMatrix(true);
      parts.push(barrels);
    }

    const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
    const out = merged ?? CreateBox(name, { width: 1.0, height: 1.4, depth: 1.0 }, this.scene);
    out.name = name;
    out.material = mat;
    out.isPickable = false;
    this.excludeFromGlowLayers(out);
    return out;
  }

  private getOrCreateFortCostBadgeMaterial(cost: number): StandardMaterial {
    const existing = this.fortCostBadgeMaterials.get(cost);
    if (existing) {
      return existing;
    }

    let tex: DynamicTexture | null = null;
    if (canCreateProceduralTexture(this.scene)) {
      const width = 256;
      const height = 104;
      const dynTex = new DynamicTexture(
        `toxic-tex-fort-cost-${String(cost)}`,
        { width, height },
        this.scene,
        true,
      );
      const ctx = dynTex.getContext() as unknown as CanvasRenderingContext2D;
      ctx.clearRect(0, 0, width, height);

      // Crisp dark translucent tactical badge with #19B8FF outer edge & #E8C938 gold inner frame
      ctx.fillStyle = "rgba(8, 18, 28, 0.88)";
      ctx.fillRect(10, 10, width - 20, height - 20);
      ctx.strokeStyle = "#19B8FF";
      ctx.lineWidth = 4;
      ctx.strokeRect(10, 10, width - 20, height - 20);
      ctx.strokeStyle = "#E8C938";
      ctx.lineWidth = 2;
      ctx.strokeRect(16, 16, width - 32, height - 32);

      // Bold gold cost numeral
      ctx.fillStyle = "#E8C938";
      ctx.font = "900 58px sans-serif";
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(String(cost), width * 0.48, height * 0.52);

      // Crisp vector 8-tooth gold gear cog (zero emoji font dependence across OS/Xbox!)
      const gx = width * 0.66;
      const gy = height * 0.51;
      const outerR = 23;
      const innerR = 16;
      ctx.save();
      ctx.translate(gx, gy);
      ctx.fillStyle = "#E8C938";
      ctx.beginPath();
      for (let t = 0; t < 16; t += 1) {
        const ang = (t / 16) * Math.PI * 2;
        const r = t % 2 === 0 ? outerR : innerR;
        const px = Math.cos(ang) * r;
        const py = Math.sin(ang) * r;
        if (t === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#08121C";
      ctx.beginPath();
      ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      dynTex.update(true);
      dynTex.hasAlpha = true;
      dynTex.wrapU = Texture.CLAMP_ADDRESSMODE;
      dynTex.wrapV = Texture.CLAMP_ADDRESSMODE;
      this.fortCostBadgeTextures.set(cost, dynTex);
      tex = dynTex;
    }

    const mat = new StandardMaterial(`fort-holo-cost-mat-${String(cost)}`, this.scene);
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.maxSimultaneousLights = 0;
    if (tex) {
      mat.emissiveTexture = tex;
      mat.opacityTexture = tex;
      mat.emissiveColor = Color3.Black();
    } else {
      mat.emissiveColor = Color3.FromHexString("#E8C938");
      mat.alpha = 0.9;
    }
    mat.freeze();
    this.fortCostBadgeMaterials.set(cost, mat);
    this.ownedMaterials.push(mat);
    return mat;
  }

  private buildSquadmateRigs(): void {
    const fbSuitMat = this.makeLitMat("squad-fb-suit-mat", "#455342", {
      specular: 0.24,
      maxLights: 2,
      bucket: this.squadmateFallbackMaterials,
    });
    const fbDarkMat = this.makeLitMat("squad-fb-dark-mat", "#222930", {
      specular: 0.22,
      maxLights: 2,
      bucket: this.squadmateFallbackMaterials,
    });
    const fbSkinMat = this.makeLitMat("squad-fb-skin-mat", "#C89574", {
      specular: 0.16,
      maxLights: 2,
      bucket: this.squadmateFallbackMaterials,
    });
    const fbCoreMat = this.makeEmissiveMat("squad-fb-core-mat", "#32F5C8", {
      bucket: this.squadmateFallbackMaterials,
    });

    const downedRingMat = this.makeEmissiveMat("squad-downed-ring-mat", "#38BDF8", {
      alpha: 0.78,
      backFaceCulling: false,
      freeze: false,
    });
    downedRingMat.alphaMode = Constants.ALPHA_ADD;
    downedRingMat.disableDepthWrite = true;
    downedRingMat.maxSimultaneousLights = 0;
    this.squadmateDownedRingMat = downedRingMat;

    const reviveBeamMat = this.makeEmissiveMat("squad-revive-beam-mat", "#32F5C8", {
      alpha: 0.55,
      backFaceCulling: false,
      freeze: false,
    });
    reviveBeamMat.alphaMode = Constants.ALPHA_ADD;
    reviveBeamMat.disableDepthWrite = true;
    reviveBeamMat.maxSimultaneousLights = 0;
    this.squadmateReviveBeamMat = reviveBeamMat;

    for (let i = 0; i < SQUADMATE_COUNT; i += 1) {
      const idx = i as 0 | 1 | 2;
      const root = new TransformNode(`squadmate-root-${String(i)}`, this.scene);
      root.parent = this.entitiesRoot;
      root.setEnabled(false);
      this.ownedNodes.push(root);

      const fallbackRoot = new TransformNode(`squadmate-fb-root-${String(i)}`, this.scene);
      fallbackRoot.parent = root;
      this.ownedNodes.push(fallbackRoot);

      const fallbackBodyPivot = new TransformNode(`squadmate-fb-body-${String(i)}`, this.scene);
      fallbackBodyPivot.parent = fallbackRoot;
      fallbackBodyPivot.position.set(0, 0.88, 0);
      this.ownedNodes.push(fallbackBodyPivot);

      const fallbackTorso = CreateBox(
        `squadmate-fb-torso-${String(i)}`,
        { width: 0.48, height: 0.62, depth: 0.28 },
        this.scene,
      );
      fallbackTorso.parent = fallbackBodyPivot;
      fallbackTorso.position.set(0, 0.32, 0);
      fallbackTorso.material = fbSuitMat;
      fallbackTorso.isPickable = false;
      this.ownedMeshes.push(fallbackTorso);

      // Signature glowing cyan #32F5C8 Sludge-Core chest medallion on fallback rig too
      const fallbackMedallion = CreateCylinder(
        `squadmate-fb-medallion-${String(i)}`,
        { height: 0.04, diameter: 0.11, tessellation: 10 },
        this.scene,
      );
      fallbackMedallion.parent = fallbackBodyPivot;
      fallbackMedallion.position.set(0, 0.4, 0.155);
      fallbackMedallion.rotation.x = Math.PI * 0.5;
      fallbackMedallion.material = fbCoreMat;
      fallbackMedallion.isPickable = false;
      includeMeshInGlow(this.scene, fallbackMedallion);
      this.ownedMeshes.push(fallbackMedallion);

      const fallbackHead = CreateSphere(
        `squadmate-fb-head-${String(i)}`,
        { diameter: 0.28, segments: 8 },
        this.scene,
      );
      fallbackHead.parent = fallbackBodyPivot;
      fallbackHead.position.set(0, 0.78, 0);
      fallbackHead.material = fbSkinMat;
      fallbackHead.isPickable = false;
      this.ownedMeshes.push(fallbackHead);

      const fallbackArmL = new TransformNode(`squadmate-fb-arml-${String(i)}`, this.scene);
      fallbackArmL.parent = fallbackBodyPivot;
      fallbackArmL.position.set(-0.32, 0.56, 0);
      this.ownedNodes.push(fallbackArmL);
      const armLMesh = CreateBox(
        `squadmate-fb-arml-m-${String(i)}`,
        { width: 0.14, height: 0.56, depth: 0.14 },
        this.scene,
      );
      armLMesh.parent = fallbackArmL;
      armLMesh.position.y = -0.24;
      armLMesh.material = fbSuitMat;
      armLMesh.isPickable = false;
      this.ownedMeshes.push(armLMesh);

      const fallbackArmR = new TransformNode(`squadmate-fb-armr-${String(i)}`, this.scene);
      fallbackArmR.parent = fallbackBodyPivot;
      fallbackArmR.position.set(0.32, 0.56, 0);
      this.ownedNodes.push(fallbackArmR);
      const armRMesh = CreateBox(
        `squadmate-fb-armr-m-${String(i)}`,
        { width: 0.14, height: 0.56, depth: 0.14 },
        this.scene,
      );
      armRMesh.parent = fallbackArmR;
      armRMesh.position.y = -0.24;
      armRMesh.material = fbSuitMat;
      armRMesh.isPickable = false;
      this.ownedMeshes.push(armRMesh);

      const fallbackLegL = new TransformNode(`squadmate-fb-legl-${String(i)}`, this.scene);
      fallbackLegL.parent = fallbackRoot;
      fallbackLegL.position.set(-0.14, 0.88, 0);
      this.ownedNodes.push(fallbackLegL);
      const legLMesh = CreateBox(
        `squadmate-fb-legl-m-${String(i)}`,
        { width: 0.18, height: 0.86, depth: 0.18 },
        this.scene,
      );
      legLMesh.parent = fallbackLegL;
      legLMesh.position.y = -0.43;
      legLMesh.material = fbDarkMat;
      legLMesh.isPickable = false;
      this.ownedMeshes.push(legLMesh);

      const fallbackLegR = new TransformNode(`squadmate-fb-legr-${String(i)}`, this.scene);
      fallbackLegR.parent = fallbackRoot;
      fallbackLegR.position.set(0.14, 0.88, 0);
      this.ownedNodes.push(fallbackLegR);
      const legRMesh = CreateBox(
        `squadmate-fb-legr-m-${String(i)}`,
        { width: 0.18, height: 0.86, depth: 0.18 },
        this.scene,
      );
      legRMesh.parent = fallbackLegR;
      legRMesh.position.y = -0.43;
      legRMesh.material = fbDarkMat;
      legRMesh.isPickable = false;
      this.ownedMeshes.push(legRMesh);

      const muzzleFlashRig = createMuzzleFlashRig(this.scene, {
        namePrefix: `squadmate-flash-${String(i)}`,
        rootNodeName: `squadmate-flash-${String(i)}`,
        parent: this.entitiesRoot,
        renderingGroupId: 0,
        starSize: 0.15,
        plumeLength: 0.22,
        plumeWidth: 0.09,
        sideVentWidth: 0.13,
        sideVentHeight: 0.055,
        coreSize: 0.09,
        excludeFromGlow: true,
      });
      muzzleFlashRig.root.position.set(0.24, 1.24, 0.88);
      muzzleFlashRig.setEnabled(false);

      const downedRing = CreateTorus(
        `squadmate-downed-ring-${String(i)}`,
        { diameter: 1.55, thickness: 0.065, tessellation: 18 },
        this.scene,
      );
      downedRing.parent = root;
      downedRing.position.set(0, 0.08, 0);
      downedRing.material = downedRingMat;
      downedRing.isPickable = false;
      downedRing.setEnabled(false);
      includeMeshInGlow(this.scene, downedRing);
      this.ownedMeshes.push(downedRing);

      const reviveBeam = CreateCylinder(
        `squadmate-revive-beam-${String(i)}`,
        { height: 1, diameterTop: 0.8, diameterBottom: 1.0, tessellation: 12 },
        this.scene,
      );
      reviveBeam.parent = this.entitiesRoot;
      reviveBeam.rotationQuaternion = new Quaternion();
      reviveBeam.material = reviveBeamMat;
      reviveBeam.isPickable = false;
      reviveBeam.setEnabled(false);
      includeMeshInGlow(this.scene, reviveBeam);
      this.ownedMeshes.push(reviveBeam);

      this.squadmateRigs.push({
        index: idx,
        root,
        fallbackRoot,
        fallbackBodyPivot,
        fallbackTorso,
        fallbackMedallion,
        fallbackHead,
        fallbackArmL,
        fallbackArmR,
        fallbackLegL,
        fallbackLegR,
        muzzleFlashRig,
        downedRing,
        reviveBeam,
        active: false,
        fallbackVisible: true,
        downedRingVisible: false,
        reviveBeamVisible: false,
        muzzleFlashVisible: false,
        muzzleValid: false,
        muzzleRoll: i * 1.3,
        lastFireFlashSec: 0,
        prevWalkPhase: 0,
        attackAnimHoldSec: 0,
        walkHoldSec: 0,
        groundSpeed: 0,
        lastPosX: 0,
        lastPosZ: 0,
        posInitialized: false,
      });
    }
  }

  private buildSludgeSeedRig(): void {
    const root = new TransformNode("sludge-seed-root", this.scene);
    root.parent = this.entitiesRoot;
    root.setEnabled(false);
    this.ownedNodes.push(root);

    const rootMat = this.makeLitMat("sludge-seed-root-mat", "#161B22", {
      specular: 0.55,
      specularPower: 64,
      maxLights: 2,
    });
    const coreMat = this.makeEmissiveMat("sludge-seed-core-mat", "#38BDF8", {
      alpha: 0.96,
      freeze: true,
    });
    coreMat.maxSimultaneousLights = 0;

    const haloMat = this.makeEmissiveMat("sludge-seed-halo-mat", "#32F5C8", {
      alpha: 0.72,
      backFaceCulling: false,
      freeze: false,
    });
    haloMat.alphaMode = Constants.ALPHA_ADD;
    haloMat.disableDepthWrite = true;
    haloMat.maxSimultaneousLights = 0;

    const moteMat = this.makeEmissiveMat("sludge-seed-mote-mat", "#7CE4FF", {
      alpha: 0.84,
      freeze: true,
    });
    moteMat.alphaMode = Constants.ALPHA_ADD;
    moteMat.disableDepthWrite = true;
    moteMat.maxSimultaneousLights = 0;

    // Obsidian cradle prongs gripping the crystalline blue Sludge Seed
    const prongParts: Mesh[] = [];
    const basePad = CreateCylinder(
      "sludge-seed-base",
      { height: 0.24, diameterTop: 0.72, diameterBottom: 1.05, tessellation: 8 },
      this.scene,
    );
    basePad.position.y = 0.12;
    basePad.computeWorldMatrix(true);
    prongParts.push(basePad);

    for (let p = 0; p < 4; p += 1) {
      const ang = (p / 4) * Math.PI * 2 + 0.4;
      const prong = CreateCylinder(
        `sludge-seed-prong-${String(p)}`,
        { height: 0.74, diameterTop: 0.05, diameterBottom: 0.18, tessellation: 6 },
        this.scene,
      );
      prong.position.set(Math.cos(ang) * 0.34, 0.42, Math.sin(ang) * 0.34);
      prong.rotation.set(Math.sin(ang) * 0.34, 0, -Math.cos(ang) * 0.34);
      prong.computeWorldMatrix(true);
      prongParts.push(prong);
    }
    const cradle = Mesh.MergeMeshes(prongParts, true, true, undefined, false, false);
    if (cradle) {
      cradle.name = "sludge-seed-cradle";
      cradle.parent = root;
      cradle.material = rootMat;
      cradle.isPickable = false;
      this.ownedMeshes.push(cradle);
    }

    const coreMesh = CreateSphere(
      "sludge-seed-core",
      { diameterX: 0.46, diameterY: 0.78, diameterZ: 0.46, segments: 4 },
      this.scene,
    );
    coreMesh.parent = root;
    coreMesh.position.set(0, 0.86, 0);
    coreMesh.material = coreMat;
    coreMesh.isPickable = false;
    includeMeshInGlow(this.scene, coreMesh);
    this.ownedMeshes.push(coreMesh);

    const haloRing = CreateTorus(
      "sludge-seed-halo",
      { diameter: 1.35, thickness: 0.055, tessellation: 10 },
      this.scene,
    );
    haloRing.parent = root;
    haloRing.position.set(0, 0.1, 0);
    haloRing.material = haloMat;
    haloRing.isPickable = false;
    this.excludeFromGlowLayers(haloRing);
    this.ownedMeshes.push(haloRing);

    const moteProto = CreateSphere(
      "sludge-seed-mote-proto",
      { diameter: 0.12, segments: 2 },
      this.scene,
    );
    moteProto.material = moteMat;
    moteProto.isVisible = false;
    moteProto.isPickable = false;
    this.excludeFromGlowLayers(moteProto);
    this.ownedMeshes.push(moteProto);

    const motes: InstancedMesh[] = [];
    for (let m = 0; m < SLUDGE_SEED_MOTE_COUNT; m += 1) {
      const mote = moteProto.createInstance(`sludge-seed-mote-${String(m)}`);
      mote.parent = root;
      mote.isPickable = false;
      this.ownedMeshes.push(mote);
      motes.push(mote);
    }

    this.sludgeSeedRig = {
      root,
      coreMesh,
      haloRing,
      haloMat,
      motes,
      visibleCached: null,
    };
  }

  private buildTacticalPingRig(): void {
    const root = new TransformNode("tactical-ping-root", this.scene);
    root.parent = this.entitiesRoot;
    root.setEnabled(false);
    this.ownedNodes.push(root);

    const spireMat = this.makeEmissiveMat("ping-beam-spire-mat", "#19B8FF", {
      alpha: 0.34,
      backFaceCulling: false,
      freeze: false,
    });
    spireMat.alphaMode = Constants.ALPHA_ADD;
    spireMat.disableDepthWrite = true;
    spireMat.maxSimultaneousLights = 0;

    const coreMat = this.makeEmissiveMat("ping-beam-core-mat", "#A8ECFF", {
      alpha: 0.72,
      backFaceCulling: false,
      freeze: false,
    });
    coreMat.alphaMode = Constants.ALPHA_ADD;
    coreMat.disableDepthWrite = true;
    coreMat.maxSimultaneousLights = 0;

    const ringMat = this.makeEmissiveMat("ping-ground-ring-mat", "#19B8FF", {
      alpha: 0.85,
      backFaceCulling: false,
      freeze: false,
    });
    ringMat.alphaMode = Constants.ALPHA_ADD;
    ringMat.disableDepthWrite = true;
    ringMat.maxSimultaneousLights = 0;

    const crownMat = this.makeEmissiveMat("ping-diamond-crown-mat", "#4CE0FF", {
      alpha: 0.92,
      freeze: true,
    });
    crownMat.maxSimultaneousLights = 0;

    const spireMesh = CreateCylinder(
      "ping-beam-spire",
      { height: 16, diameterTop: 0.12, diameterBottom: 0.34, tessellation: 10, cap: Mesh.NO_CAP },
      this.scene,
    );
    spireMesh.parent = root;
    spireMesh.position.set(0, 8.0, 0);
    spireMesh.material = spireMat;
    spireMesh.isPickable = false;
    includeMeshInGlow(this.scene, spireMesh);
    this.ownedMeshes.push(spireMesh);

    const coreMesh = CreateCylinder(
      "ping-beam-core",
      { height: 16, diameterTop: 0.04, diameterBottom: 0.09, tessellation: 8, cap: Mesh.NO_CAP },
      this.scene,
    );
    coreMesh.parent = root;
    coreMesh.position.set(0, 8.0, 0);
    coreMesh.material = coreMat;
    coreMesh.isPickable = false;
    includeMeshInGlow(this.scene, coreMesh);
    this.ownedMeshes.push(coreMesh);

    const ringMesh = CreateTorus(
      "ping-ground-ring",
      { diameter: 1.55, thickness: 0.075, tessellation: 20 },
      this.scene,
    );
    ringMesh.parent = root;
    ringMesh.position.set(0, 0.09, 0);
    ringMesh.material = ringMat;
    ringMesh.isPickable = false;
    includeMeshInGlow(this.scene, ringMesh);
    this.ownedMeshes.push(ringMesh);

    const crownMesh = CreateBox(
      "ping-diamond-crown",
      { width: 0.38, height: 0.38, depth: 0.38 },
      this.scene,
    );
    crownMesh.parent = root;
    crownMesh.position.set(0, 2.55, 0);
    crownMesh.rotation.set(Math.PI * 0.25, 0, Math.PI * 0.25);
    crownMesh.material = crownMat;
    crownMesh.isPickable = false;
    includeMeshInGlow(this.scene, crownMesh);
    this.ownedMeshes.push(crownMesh);

    this.tacticalPingRig = {
      root,
      spireMesh,
      spireMat,
      coreMesh,
      coreMat,
      ringMesh,
      ringMat,
      crownMesh,
      visibleCached: null,
    };
  }

  private buildSpecialInfectedVfx(): void {
    const scene = this.scene;

    // 1. Skunk subtle low-opacity dusty olive-amber bio-mist ring (ZERO bright neon-green arcade circles on roads!)
    const skunkAuraMat = this.makeEmissiveMat("skunk-aura-mat", "#6A7442", {
      alpha: 0.22,
      backFaceCulling: false,
      freeze: false,
    });
    skunkAuraMat.alphaMode = Constants.ALPHA_COMBINE;
    skunkAuraMat.disableDepthWrite = true;
    skunkAuraMat.maxSimultaneousLights = 0;
    skunkAuraMat.zOffset = -1.42;
    if (this.explosionRingTex) {
      skunkAuraMat.opacityTexture = this.explosionRingTex;
    }
    skunkAuraMat.freeze();

    const skunkAuraProto = CreateGround(
      "skunk-aura-proto",
      { width: 2, height: 2, subdivisions: 1 },
      scene,
    );
    skunkAuraProto.material = skunkAuraMat;
    skunkAuraProto.isVisible = false;
    skunkAuraProto.isPickable = false;
    this.excludeFromGlowLayers(skunkAuraProto);
    this.ownedMeshes.push(skunkAuraProto);

    for (let i = 0; i < MAX_SKUNK_AURAS; i += 1) {
      const mesh = skunkAuraProto.createInstance(`skunk-aura-ring-${String(i)}`);
      mesh.parent = this.entitiesRoot;
      mesh.rotationQuaternion = new Quaternion();
      mesh.isPickable = false;
      mesh.setEnabled(false);
      this.ownedMeshes.push(mesh);
      this.skunkAuraSlots.push({ mesh, active: false });
    }

    // 2. Snare animated crimson-magenta #FF245A vine tether beams (1 shared additive mat + instanced prototype = 1 draw call!)
    const snareMat = this.makeEmissiveMat("snare-vine-tether-mat", "#FF245A", {
      alpha: 0.92,
      backFaceCulling: false,
      freeze: false,
    });
    snareMat.alphaMode = Constants.ALPHA_ADD;
    snareMat.disableDepthWrite = true;
    snareMat.maxSimultaneousLights = 0;
    snareMat.freeze();

    const snareProto = CreateCylinder(
      "snare-vine-tether-proto",
      { height: 1, diameter: 1, tessellation: 6 },
      scene,
    );
    snareProto.material = snareMat;
    snareProto.isVisible = false;
    snareProto.isPickable = false;
    this.excludeFromGlowLayers(snareProto);
    this.ownedMeshes.push(snareProto);

    for (let i = 0; i < MAX_SNARE_TETHERS; i += 1) {
      const mesh = snareProto.createInstance(`snare-vine-tether-${String(i)}`);
      mesh.parent = this.entitiesRoot;
      mesh.rotationQuaternion = new Quaternion();
      mesh.isPickable = false;
      mesh.setEnabled(false);
      this.ownedMeshes.push(mesh);
      this.snareTetherSlots.push({ mesh, active: false });
    }

    // 3. Stalker razor-thin additive crimson #FF242C targeting laser beams (1 shared mat + instanced prototype = 1 draw call!)
    const stalkerMat = this.makeEmissiveMat("stalker-laser-mat", "#FF242C", {
      alpha: 0.88,
      backFaceCulling: false,
      freeze: false,
    });
    stalkerMat.alphaMode = Constants.ALPHA_ADD;
    stalkerMat.disableDepthWrite = true;
    stalkerMat.maxSimultaneousLights = 0;
    stalkerMat.freeze();

    const stalkerProto = CreateCylinder(
      "stalker-targeting-laser-proto",
      { height: 1, diameter: 1, tessellation: 6 },
      scene,
    );
    stalkerProto.material = stalkerMat;
    stalkerProto.isVisible = false;
    stalkerProto.isPickable = false;
    this.excludeFromGlowLayers(stalkerProto);
    this.ownedMeshes.push(stalkerProto);

    for (let i = 0; i < MAX_STALKER_LASERS; i += 1) {
      const mesh = stalkerProto.createInstance(`stalker-targeting-laser-${String(i)}`);
      mesh.parent = this.entitiesRoot;
      mesh.rotationQuaternion = new Quaternion();
      mesh.isPickable = false;
      mesh.setEnabled(false);
      this.ownedMeshes.push(mesh);
      this.stalkerLaserSlots.push({ mesh, active: false });
    }
  }

  private buildGoreAndMorphVfx(): void {
    const scene = this.scene;

    // 1. Torn meat: one lumpy chunk mesh, thin-instanced for limb pieces and small flecks alike
    const limbGibMat = new StandardMaterial("flying-limb-gib-mat", scene);
    limbGibMat.diffuseColor = Color3.White();
    limbGibMat.specularColor = new Color3(0.3, 0.2, 0.2);
    limbGibMat.specularPower = 48;
    limbGibMat.maxSimultaneousLights = 3;
    limbGibMat.freeze();
    this.ownedMaterials.push(limbGibMat);

    this.limbGibBatchMesh = this.createLumpProto("flying-limb-gib-batch", limbGibMat, {
      seed: 47,
      subdivisions: 2,
      roughness: 0.74,
      frequency: 2.6,
      colorAt: (crevice, noise, out) => {
        // Mostly dark muscle, with a little pale fat and bone on the high spots
        const bone = Math.max(0, (noise - 0.66) / 0.34);
        out.set(0.42 + bone * 0.3 - crevice * 0.14, 0.055 + bone * 0.4, 0.05 + bone * 0.3);
      },
    });
    this.limbGibBatchMesh.isVisible = true;
    this.limbGibBatchMesh.parent = this.entitiesRoot;
    this.limbGibBatchMesh.material = limbGibMat;
    this.limbGibBatchMesh.isPickable = false;
    this.limbGibBatchMesh.useVertexColors = true;
    this.limbGibBatchMesh.thinInstanceEnablePicking = false;
    this.limbGibBatchMesh.thinInstanceSetBuffer("matrix", this.limbGibMatrices, 16, false);
    this.limbGibBatchMesh.thinInstanceSetBuffer("color", this.limbGibColors, 4, false);
    this.limbGibBatchMesh.thinInstanceCount = 0;
    this.limbGibBatchMesh.alwaysSelectAsActiveMesh = false;
    this.limbGibBatchMesh.setEnabled(false);
    this.excludeFromGlowLayers(this.limbGibBatchMesh);

    for (let i = 0; i < MAX_FLYING_LIMB_GIBS; i += 1) {
      this.limbGibPool.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        avx: 0,
        avy: 0,
        avz: 0,
        sx: 1,
        sy: 1,
        sz: 1,
        ageSec: 0,
        maxAgeSec: 4.0,
        r: 0.56,
        g: 0.08,
        b: 0.1,
      });
    }

    // 3. Gallagher Clearing Shockwave expanding golden-cyan ring VFX (0 lights!)
    this.gallagherRingMat = this.makeEmissiveMat("gallagher-shockwave-ring-mat", "#4CEEFF", {
      alpha: 0.85,
      backFaceCulling: false,
      freeze: false,
    });
    this.gallagherRingMat.alphaMode = Constants.ALPHA_ADD;
    this.gallagherRingMat.disableDepthWrite = true;
    this.gallagherRingMat.maxSimultaneousLights = 0;
    this.gallagherRingMat.zOffset = -1.45;
    if (this.explosionRingTex) {
      this.gallagherRingMat.opacityTexture = this.explosionRingTex;
    }
    this.gallagherRingMesh = CreateGround(
      "gallagher-shockwave-ring",
      { width: 2, height: 2, subdivisions: 1 },
      scene,
    );
    this.gallagherRingMesh.parent = this.entitiesRoot;
    this.gallagherRingMesh.material = this.gallagherRingMat;
    this.gallagherRingMesh.rotationQuaternion = new Quaternion();
    this.gallagherRingMesh.isPickable = false;
    this.gallagherRingMesh.setEnabled(false);
    includeMeshInGlow(scene, this.gallagherRingMesh);
    this.ownedMeshes.push(this.gallagherRingMesh);

    this.gallagherCoreMat = this.makeEmissiveMat("gallagher-shockwave-core-mat", "#FFD858", {
      alpha: 0.55,
      backFaceCulling: false,
      freeze: false,
    });
    this.gallagherCoreMat.alphaMode = Constants.ALPHA_ADD;
    this.gallagherCoreMat.disableDepthWrite = true;
    this.gallagherCoreMat.maxSimultaneousLights = 0;
    this.gallagherCoreMesh = CreateTorus(
      "gallagher-shockwave-core",
      { diameter: 2, thickness: 0.12, tessellation: 32 },
      scene,
    );
    this.gallagherCoreMesh.parent = this.entitiesRoot;
    this.gallagherCoreMesh.material = this.gallagherCoreMat;
    this.gallagherCoreMesh.isPickable = false;
    this.gallagherCoreMesh.setEnabled(false);
    includeMeshInGlow(scene, this.gallagherCoreMesh);
    this.ownedMeshes.push(this.gallagherCoreMesh);

    // 4. Defender Mobile Aegis Dome morph VFX (follows player, 0 lights!)
    this.aegisDomeMat = this.makeEmissiveMat("defender-aegis-dome-mat", "#28C8FF", {
      alpha: 0.24,
      backFaceCulling: false,
      freeze: false,
    });
    this.aegisDomeMat.alphaMode = Constants.ALPHA_ADD;
    this.aegisDomeMat.disableDepthWrite = true;
    this.aegisDomeMat.maxSimultaneousLights = 0;
    if (this.barricadeHexTex) {
      this.aegisDomeMat.emissiveTexture = this.barricadeHexTex;
      this.aegisDomeMat.opacityTexture = this.barricadeHexTex;
      this.aegisDomeMat.emissiveColor = Color3.Black();
    }
    this.aegisDomeMesh = CreateSphere(
      "defender-aegis-dome",
      { diameter: 4.4, segments: 14, slice: 0.58 },
      scene,
    );
    this.aegisDomeMesh.parent = this.entitiesRoot;
    this.aegisDomeMesh.material = this.aegisDomeMat;
    this.aegisDomeMesh.isPickable = false;
    this.aegisDomeMesh.setEnabled(false);
    this.excludeFromGlowLayers(this.aegisDomeMesh);
    this.ownedMeshes.push(this.aegisDomeMesh);

    // 5. Operator EMP Drone cyan arc pulse morph VFX (0 lights!)
    this.droneEmpRingMat = this.makeEmissiveMat("operator-emp-drone-ring-mat", "#32F5FF", {
      alpha: 0.65,
      backFaceCulling: false,
      freeze: false,
    });
    this.droneEmpRingMat.alphaMode = Constants.ALPHA_ADD;
    this.droneEmpRingMat.disableDepthWrite = true;
    this.droneEmpRingMat.maxSimultaneousLights = 0;
    this.droneEmpRingMesh = CreateTorus(
      "operator-emp-drone-ring",
      { diameter: 2, thickness: 0.08, tessellation: 24 },
      scene,
    );
    this.droneEmpRingMesh.parent = this.entitiesRoot;
    this.droneEmpRingMesh.material = this.droneEmpRingMat;
    this.droneEmpRingMesh.isPickable = false;
    this.droneEmpRingMesh.setEnabled(false);
    includeMeshInGlow(scene, this.droneEmpRingMesh);
    this.ownedMeshes.push(this.droneEmpRingMesh);
  }

  private buildFuelCanPool(): void {
    const scene = this.scene;
    const canMat = this.makeLitMat("fuel-jerrycan-mat", "#C92424", {
      specular: 0.34,
      emissiveHex: "#3C0808",
      maxLights: 2,
    });
    const ringMat = this.makeEmissiveMat("fuel-jerrycan-ring-mat", "#FFB833", {
      alpha: 0.68,
      backFaceCulling: false,
      freeze: true,
    });
    ringMat.alphaMode = Constants.ALPHA_ADD;
    ringMat.disableDepthWrite = true;

    const body = CreateBox("fuel-can-body-p", { width: 0.34, height: 0.44, depth: 0.18 }, scene);
    body.position.y = 0.22;
    body.computeWorldMatrix(true);
    const handle = CreateBox(
      "fuel-can-handle-p",
      { width: 0.22, height: 0.06, depth: 0.05 },
      scene,
    );
    handle.position.set(0, 0.48, 0);
    handle.computeWorldMatrix(true);
    const spout = CreateCylinder(
      "fuel-can-spout-p",
      { height: 0.1, diameter: 0.065, tessellation: 8 },
      scene,
    );
    spout.position.set(0.11, 0.48, 0);
    spout.rotation.z = -0.35;
    spout.computeWorldMatrix(true);
    const canProto =
      Mesh.MergeMeshes([body, handle, spout], true, true, undefined, false, false) ?? body;
    canProto.name = "fuel-jerrycan-proto";
    canProto.material = canMat;
    canProto.isVisible = false;
    canProto.isPickable = false;
    this.ownedMeshes.push(canProto);

    const ringProto = CreateTorus(
      "fuel-jerrycan-ring-proto",
      { diameter: 0.92, thickness: 0.014, tessellation: 32 },
      scene,
    );
    ringProto.material = ringMat;
    ringProto.isVisible = false;
    ringProto.isPickable = false;
    this.excludeFromGlowLayers(ringProto);
    this.ownedMeshes.push(ringProto);

    for (let i = 0; i < MAX_FUEL_CANS; i += 1) {
      const root = new TransformNode(`fuel-jerrycan-root-${String(i)}`, scene);
      root.parent = this.entitiesRoot;
      root.setEnabled(false);
      this.ownedNodes.push(root);

      const canMesh = canProto.createInstance(`fuel-jerrycan-${String(i)}`);
      canMesh.parent = root;
      canMesh.isPickable = false;
      this.ownedMeshes.push(canMesh);

      const ringMesh = ringProto.createInstance(`fuel-jerrycan-ring-${String(i)}`);
      ringMesh.parent = root;
      ringMesh.position.y = 0.06;
      ringMesh.isPickable = false;
      this.ownedMeshes.push(ringMesh);

      this.fuelCanSlots.push({ root, canMesh, model: null, ringMesh, active: false });
    }
  }

  private buildBaitLureRig(): void {
    const scene = this.scene;
    this.baitLureRoot = new TransformNode("bait-grenade-lure-root", scene);
    this.baitLureRoot.parent = this.entitiesRoot;
    this.baitLureRoot.setEnabled(false);
    this.ownedNodes.push(this.baitLureRoot);

    const hullMat = this.makeLitMat("bait-lure-hull-mat", "#222A34", {
      specular: 0.44,
      maxLights: 2,
    });
    const hull = CreateCylinder(
      "bait-lure-hull",
      { height: 0.24, diameter: 0.14, tessellation: 10 },
      scene,
    );
    this.baitLureHull = hull;
    hull.parent = this.baitLureRoot;
    hull.position.y = 0.12;
    hull.material = hullMat;
    hull.isPickable = false;
    this.ownedMeshes.push(hull);

    this.baitLureBeaconMat = this.makeEmissiveMat("bait-lure-beacon-mat", "#19D8FF", {
      alpha: 0.92,
      freeze: false,
    });
    this.baitLureBeaconMesh = CreateSphere(
      "bait-lure-beacon",
      { diameter: 0.22, segments: 8 },
      scene,
    );
    this.baitLureBeaconMesh.parent = this.baitLureRoot;
    this.baitLureBeaconMesh.position.y = 0.28;
    this.baitLureBeaconMesh.material = this.baitLureBeaconMat;
    this.baitLureBeaconMesh.isPickable = false;
    includeMeshInGlow(scene, this.baitLureBeaconMesh);
    this.ownedMeshes.push(this.baitLureBeaconMesh);

    this.baitLureRingMat = this.makeEmissiveMat("bait-lure-ring-mat", "#19D8FF", {
      alpha: 0.65,
      backFaceCulling: false,
      freeze: false,
    });
    this.baitLureRingMat.alphaMode = Constants.ALPHA_ADD;
    this.baitLureRingMat.disableDepthWrite = true;
    this.baitLureRingMat.maxSimultaneousLights = 0;
    this.baitLureRingMesh = CreateTorus(
      "bait-lure-ring",
      { diameter: 2, thickness: 0.055, tessellation: 24 },
      scene,
    );
    this.baitLureRingMesh.parent = this.baitLureRoot;
    this.baitLureRingMesh.position.y = 0.09;
    this.baitLureRingMesh.material = this.baitLureRingMat;
    this.baitLureRingMesh.isPickable = false;
    this.excludeFromGlowLayers(this.baitLureRingMesh);
    this.ownedMeshes.push(this.baitLureRingMesh);
  }

  public setVehicleCameraMode(mode: VehicleCameraMode): void {
    this.vehicleCameraMode = mode;
  }

  public getVehicleCameraMode(): VehicleCameraMode {
    return this.vehicleCameraMode;
  }

  public getVehicleCabCameraPose(
    v: VehicleSimState,
    out: VehicleCabCameraPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 },
  ): VehicleCabCameraPose {
    computeVehicleCabCameraPose(
      v.kind,
      v.x,
      v.y - v.mudDepth * VEHICLE_MUD_SINK_M,
      v.z,
      v.yaw,
      v.turretYaw,
      v.turretPitch,
      v.pitchTilt,
      v.rollTilt,
      out,
    );
    return out;
  }

  public triggerGallagherShockwave(x: number, z: number): void {
    if (this.disposed || !this.initialized) {
      return;
    }
    this.gallagherWaveActive = true;
    this.gallagherWaveElapsedSec = 0;
    this.gallagherWaveX = x;
    this.gallagherWaveZ = z;
  }

  private disposeFallbackMaterials(materials: StandardMaterial[]): void {
    for (const mat of materials) {
      mat.dispose();
    }
    materials.length = 0;
  }

  private buildFallbackVehicleWheels(
    kind: VehicleKind,
    namePrefix: string,
    anchor: TransformNode,
    wheelMat: StandardMaterial,
    fallbackNodes: TransformNode[],
    fallbackMeshes: AbstractMesh[],
    specs: ReadonlyArray<{
      readonly key: string;
      readonly sx: number;
      readonly sy: number;
      readonly sz: number;
      readonly front: boolean;
      readonly width: number;
      readonly diameter: number;
    }>,
  ): void {
    const wheelRig = this.vehicleFallbackWheelRigs[kind];
    for (const spec of specs) {
      let wheelParent: TransformNode = anchor;
      const spinNode = new TransformNode(`${namePrefix}-wheel-spin-${spec.key}`, this.scene);
      if (spec.front) {
        const steerPivot = new TransformNode(`${namePrefix}-wheel-${spec.key}-pivot`, this.scene);
        steerPivot.parent = anchor;
        steerPivot.position.set(spec.sx, spec.sy, spec.sz);
        fallbackNodes.push(steerPivot);
        wheelRig.steerPivots.push(steerPivot);
        wheelParent = steerPivot;
        spinNode.position.set(0, 0, 0);
      } else {
        spinNode.position.set(spec.sx, spec.sy, spec.sz);
      }
      spinNode.parent = wheelParent;
      fallbackNodes.push(spinNode);
      wheelRig.spinNodes.push(spinNode);

      const wheel = CreateCylinder(
        `${namePrefix}-wheel-${spec.key}`,
        { height: spec.width, diameter: spec.diameter, tessellation: 10 },
        this.scene,
      );
      wheel.parent = spinNode;
      wheel.rotation.z = Math.PI * 0.5;
      wheel.position.set(0, 0, 0);
      wheel.material = wheelMat;
      wheel.isPickable = false;
      fallbackMeshes.push(wheel);
    }
  }

  /** Body and roof gun: hidden for the driver's view, where the modelled cab replaces them. */
  private bindVehicleShell(kind: VehicleKind, root: TransformNode): void {
    const shell = this.vehicleShellMeshes[kind];
    for (const mesh of root.getChildMeshes(false)) {
      if (!mesh.name.includes("Wheel")) shell.push(mesh);
    }
    this.cabFrameVisibleCached = null;
  }

  private bindVehicleWheels(kind: VehicleKind, root: TransformNode, prefix: string): void {
    const rig = this.vehicleWheelRigs[kind];
    rig.steerPivots.length = 0;
    for (const pivotName of VEHICLE_STEER_PIVOT_NAMES) {
      const pivot = detachQuaternion(findModelNode(root, prefix, pivotName));
      if (pivot) {
        rig.steerPivots.push(pivot);
      }
    }
    rig.spinNodes.length = 0;
    for (const wheelName of VEHICLE_SPIN_WHEEL_NAMES) {
      const wheel = detachQuaternion(findModelNode(root, prefix, wheelName));
      if (wheel) {
        rig.spinNodes.push(wheel);
      }
    }
  }

  rebuildHeroModels(): void {
    if (this.disposed || !this.initialized) {
      return;
    }

    // 1. Maverick 4x4 Truck
    if (!this.maverickUsingModel && this.catalog.isLoaded("maverick-truck")) {
      const inst = this.catalog.instantiate("maverick-truck", {
        namePrefix: "glb-maverick",
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.parent = this.maverickModelAnchor;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        this.maverickInstance = inst;
        this.maverickUsingModel = true;

        this.bindVehicleWheels("maverick", inst.root, "glb-maverick");
        this.vehicleLivery.attach(inst.root, "maverick");
        this.bindVehicleShell("maverick", inst.root);

        this.unregisterMeshListShadowCasters(this.maverickFallbacks);
        for (const fb of this.maverickFallbacks) fb.dispose();
        this.maverickFallbacks.length = 0;
        this.maverickFallbackCabMesh = null;
        for (const node of this.maverickFallbackNodes) node.dispose();
        this.maverickFallbackNodes.length = 0;
        this.vehicleFallbackWheelRigs.maverick.steerPivots.length = 0;
        this.vehicleFallbackWheelRigs.maverick.spinNodes.length = 0;
        this.disposeFallbackMaterials(this.maverickFallbackMaterials);
        this.registerHeroShadowCasters(inst.root, true);
      }
    }

    // 1b. Thunder Lime Flamethrower Pickup (vehicle-thunder.glb; bind wheels + TurretYaw, TurretPitch, FlamerNozzle)
    if (!this.thunderUsingModel && this.catalog.isLoaded("vehicle-thunder")) {
      const prefix = "glb-vehicle-thunder";
      const inst = this.catalog.instantiate("vehicle-thunder", {
        namePrefix: prefix,
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.parent = this.thunderModelAnchor;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        this.thunderInstance = inst;
        this.thunderUsingModel = true;
        this.bindVehicleWheels("thunder", inst.root, prefix);
        this.vehicleLivery.attach(inst.root, "thunder");
        this.bindVehicleShell("thunder", inst.root);
        this.thunderModelTurretYaw = detachQuaternion(
          findModelNode(inst.root, prefix, "TurretYaw"),
        );
        this.thunderModelTurretPitch = detachQuaternion(
          findModelNode(inst.root, prefix, "TurretPitch"),
        );
        this.thunderModelNozzle =
          findModelNode(inst.root, prefix, "Muzzle") ??
          findModelNode(inst.root, prefix, "FlamerNozzle");

        this.unregisterMeshListShadowCasters(this.thunderFallbacks);
        for (const fb of this.thunderFallbacks) fb.dispose();
        this.thunderFallbacks.length = 0;
        this.thunderFallbackCabMesh = null;
        for (const node of this.thunderFallbackNodes) node.dispose();
        this.thunderFallbackNodes.length = 0;
        this.vehicleFallbackWheelRigs.thunder.steerPivots.length = 0;
        this.vehicleFallbackWheelRigs.thunder.spinNodes.length = 0;
        this.disposeFallbackMaterials(this.thunderFallbackMaterials);
        this.registerHeroShadowCasters(inst.root, true);
      }
    }

    // 1c. Ambulance #274 Rescue Box Truck (vehicle-ambulance.glb; bind wheels + StrobeBar)
    if (!this.ambulanceUsingModel && this.catalog.isLoaded("vehicle-ambulance")) {
      const prefix = "glb-vehicle-ambulance";
      const inst = this.catalog.instantiate("vehicle-ambulance", {
        namePrefix: prefix,
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.parent = this.ambulanceModelAnchor;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        this.ambulanceInstance = inst;
        this.ambulanceUsingModel = true;
        this.bindVehicleWheels("ambulance", inst.root, prefix);
        this.vehicleLivery.attach(inst.root, "ambulance");
        this.bindVehicleShell("ambulance", inst.root);
        this.ambulanceModelTurretYaw = detachQuaternion(
          findModelNode(inst.root, prefix, "TurretYaw"),
        );
        this.ambulanceModelTurretPitch = detachQuaternion(
          findModelNode(inst.root, prefix, "TurretPitch"),
        );
        this.ambulanceModelMuzzle = findModelNode(inst.root, prefix, "Muzzle");

        this.unregisterMeshListShadowCasters(this.ambulanceFallbacks);
        for (const fb of this.ambulanceFallbacks) fb.dispose();
        this.ambulanceFallbacks.length = 0;
        this.ambulanceFallbackCabMesh = null;
        for (const node of this.ambulanceFallbackNodes) node.dispose();
        this.ambulanceFallbackNodes.length = 0;
        this.vehicleFallbackWheelRigs.ambulance.steerPivots.length = 0;
        this.vehicleFallbackWheelRigs.ambulance.spinNodes.length = 0;
        this.disposeFallbackMaterials(this.ambulanceFallbackMaterials);
        this.registerHeroShadowCasters(inst.root, true);
      }
    }

    // 1d. Modelled dashboard, pillars and wheel for the first-person driver view
    if (!this.cabInteriorInstance && this.catalog.isLoaded("vehicle-cab-interior")) {
      const prefix = "glb-vehicle-cab-interior";
      const inst = this.catalog.instantiate("vehicle-cab-interior", {
        namePrefix: prefix,
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.parent = this.cabFrameRoot;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        this.cabInteriorInstance = inst;
        this.cabSteeringWheel = findModelNode(inst.root, prefix, "SteeringWheel");
        if (this.cabSteeringWheel) {
          this.cabSteeringWheel.rotationQuaternion ??= Quaternion.FromEulerVector(
            this.cabSteeringWheel.rotation,
          );
          this.cabWheelRest.copyFrom(this.cabSteeringWheel.rotationQuaternion);
        }
        this.cabFrameMesh?.setEnabled(false);
      }
    }

    // 2. Slob Abomination Boss
    if (!this.bossUsingModel && this.catalog.isLoaded("slob-boss")) {
      const inst = this.catalog.instantiate("slob-boss", {
        namePrefix: "glb-slob-boss",
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.parent = this.bossBodyPivot;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        for (const child of inst.root.getChildMeshes(false)) {
          child.doNotSyncBoundingInfo = false;
          child.refreshBoundingInfo(false, false);
        }
        this.bossInstance = inst;
        this.bossUsingModel = true;
        this.bossSkeletal = initSkeletalAnimState(inst);
        this.bossPustuleNodes.length = 0;
        for (const joint of PUSTULE_GLOW_JOINTS) {
          const node = findModelNode(inst.root, "glb-slob-boss", joint);
          if (node) {
            this.bossPustuleNodes.push(node);
          }
        }
        this.bossPrevWalkPhase = 0;
        this.bossWalkHoldSec = 0;
        this.bossLastPosX = 0;
        this.bossLastPosZ = 0;
        this.bossPosInitialized = false;
        this.unregisterMeshListShadowCasters(this.bossFallbacks);
        for (const fb of this.bossFallbacks) fb.dispose();
        this.bossFallbacks.length = 0;
        this.disposeFallbackMaterials(this.bossFallbackMaterials);
        this.registerHeroShadowCasters(inst.root);
        for (const child of inst.root.getChildMeshes(false)) {
          if (BOSS_GLOW_INCLUDE_RE.test(child.name)) {
            includeMeshInGlow(this.scene, child);
          }
        }
      }
    }

    // 3. Operator Drone (small flying drone does not cast shadows; glow emissive eye/thrusters)
    if (!this.droneUsingModel && this.catalog.isLoaded("operator-drone")) {
      const inst = this.catalog.instantiate("operator-drone", {
        namePrefix: "glb-operator-drone",
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.parent = this.droneModelAnchor;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        this.droneInstance = inst;
        this.droneUsingModel = true;
        for (const fb of this.droneFallbacks) fb.dispose();
        this.droneFallbacks.length = 0;
        this.disposeFallbackMaterials(this.droneFallbackMaterials);
        for (const child of inst.root.getChildMeshes(false)) {
          if (DRONE_GLOW_INCLUDE_RE.test(child.name)) {
            includeMeshInGlow(this.scene, child);
          }
        }
      }
    }

    // 4. 6 Reactive Hinged Firing Range Targets (range-target.glb; no shadow casting needed)
    if (this.catalog.isLoaded("range-target")) {
      let allLoaded = true;
      for (let i = 0; i < this.rangeTargetRigs.length; i += 1) {
        const rig = this.rangeTargetRigs[i];
        if (!rig || rig.usingModel) {
          continue;
        }
        const prefix = `glb-range-target-${String(i)}`;
        const inst = this.catalog.instantiate("range-target", {
          namePrefix: prefix,
          freezeWorldMatrix: false,
        });
        if (!inst) {
          allLoaded = false;
          continue;
        }
        inst.root.parent = rig.modelAnchor;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        rig.instance = inst;
        rig.usingModel = true;
        rig.modelPlate = detachQuaternion(findModelNode(inst.root, prefix, "TargetPlate"));

        for (const fb of rig.fallbacks) fb.dispose();
        rig.fallbacks.length = 0;
        rig.fallbackHinge?.dispose();
        rig.fallbackHinge = null;
      }
      if (allLoaded && this.rangeTargetRigs.every((r) => r.usingModel)) {
        this.disposeFallbackMaterials(this.rangeTargetFallbackMaterials);
      }
    }

    // 5. 10 Pooled 3D Frag Grenade Projectiles (frag-grenade.glb; dispose faceted fallback once loaded)
    if (!this.grenadesUsingModels && this.catalog.isLoaded("frag-grenade")) {
      let allLoaded = true;
      for (let i = 0; i < this.grenadeSlots.length; i += 1) {
        const slot = this.grenadeSlots[i];
        if (!slot || slot.modelInstance) {
          continue;
        }
        const inst = this.catalog.instantiate("frag-grenade", {
          namePrefix: `glb-frag-grenade-${String(i)}`,
          freezeWorldMatrix: false,
        });
        if (!inst) {
          allLoaded = false;
          continue;
        }
        inst.root.parent = slot.spinPivot;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        slot.modelInstance = inst;
        if (slot.fallbackMesh) {
          slot.fallbackMesh.dispose();
          slot.fallbackMesh = null;
        }
      }
      if (allLoaded && this.grenadeSlots.every((s) => s.modelInstance !== null)) {
        this.grenadesUsingModels = true;
        this.grenadeFallbackProto?.dispose();
        this.grenadeFallbackProto = null;
        this.disposeFallbackMaterials(this.grenadeFallbackMaterials);
      }
    }

    this.bindThrownModels();
    this.bindFieldPropModels();

    // 6. Maverick Roof Twin-.50 HMG Turret (maverick-hmg-turret.glb; bind TurretPitch, BarrelL, BarrelR)
    if (!this.turretUsingModel && this.catalog.isLoaded("maverick-hmg-turret")) {
      const prefix = "glb-maverick-hmg";
      const inst = this.catalog.instantiate("maverick-hmg-turret", {
        namePrefix: prefix,
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.parent = this.turretYawNode;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        inst.root.scaling.set(1.16, 1.16, 1.16);
        this.turretInstance = inst;
        this.turretUsingModel = true;
        this.bindVehicleShell("maverick", inst.root);

        this.turretModelPitch = detachQuaternion(findModelNode(inst.root, prefix, "TurretPitch"));
        this.turretModelBarrelL = findModelNode(inst.root, prefix, "BarrelL");
        this.turretModelBarrelR = findModelNode(inst.root, prefix, "BarrelR");
        this.turretModelBarrelLBaseZ = this.turretModelBarrelL?.position.z ?? 0;
        this.turretModelBarrelRBaseZ = this.turretModelBarrelR?.position.z ?? 0;

        this.unregisterMeshListShadowCasters(this.turretFallbacks);
        for (const fb of this.turretFallbacks) fb.dispose();
        this.turretFallbacks.length = 0;
        this.turretBarrelLeft = null;
        this.turretBarrelRight = null;
        this.disposeFallbackMaterials(this.turretFallbackMaterials);
      }
    }

    // 7. Maverick Tailgate Supply Crate (scaled supply-crate.glb replacing untextured tailgate box)
    if (!this.ammoBoxUsingModel && this.catalog.isLoaded("supply-crate")) {
      const inst = this.catalog.instantiate("supply-crate", {
        namePrefix: "glb-maverick-ammo",
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.parent = this.ammoBoxRoot;
        inst.root.position.set(0, -0.21, 0);
        inst.root.rotation.set(0, Math.PI, 0);
        inst.root.scaling.set(0.42, 0.48, 0.38);
        this.ammoBoxInstance = inst;
        this.ammoBoxUsingModel = true;

        for (const fb of this.ammoBoxFallbacks) fb.dispose();
        this.ammoBoxFallbacks.length = 0;
        this.disposeFallbackMaterials(this.ammoBoxFallbackMaterials);
      }
    }

    // 8. Helipad Fortifications (fort-barbed-wire.glb, fort-shock-coil.glb, fort-auto-turret.glb w/ TurretHead pivot, fort-floodlight.glb)
    let allBarbedWireReady = true;
    let allShockCoilReady = true;
    let allAutoTurretReady = true;
    let allFloodlightReady = true;
    for (let i = 0; i < this.fortificationRigs.length; i += 1) {
      const fort = this.fortificationRigs[i];
      if (!fort) continue;
      if (!fort.usingModel) {
        const modelId = FORT_MODEL_IDS[fort.kind];
        if (modelId && this.catalog.isLoaded(modelId)) {
          const prefix = `glb-fort-${fort.def.id}`;
          const inst = this.catalog.instantiate(modelId, {
            namePrefix: prefix,
            freezeWorldMatrix: false,
          });
          if (inst) {
            inst.root.parent = fort.builtRoot;
            inst.root.setEnabled(fort.activeKind === fort.kind);
            inst.root.position.set(0, 0, 0);
            inst.root.rotation.set(0, 0, 0);
            fort.modelInstance = inst;
            fort.usingModel = true;

            if (fort.kind === "auto-turret") {
              fort.modelTurretHead = detachQuaternion(
                findModelNode(inst.root, prefix, "TurretHead"),
              );
              if (fort.turretHead) {
                fort.turretHead.position.y = 1.38;
              }
              if (fort.turretFlashRig) {
                fort.turretFlashRig.root.position.set(0.1, 0, 1.08);
              }
            } else if (fort.kind === "shock-coil") {
              fort.shockRing = null;
              fort.shockRingMat = null;
            }

            this.unregisterMeshListShadowCasters(fort.shadowMeshes);
            for (const fb of fort.fallbacks) fb.dispose();
            fort.fallbacks.length = 0;
            fort.shadowMeshes.length = 0;
            if (fort.kind !== "barbed-wire") {
              this.registerHeroShadowCasters(inst.root, true);
            }
          }
        }
      }
      this.bindFortAltModels(fort);
      if (!fort.usingModel) {
        if (fort.kind === "barbed-wire") allBarbedWireReady = false;
        else if (fort.kind === "shock-coil") allShockCoilReady = false;
        else if (fort.kind === "floodlight-generator") allFloodlightReady = false;
        else allAutoTurretReady = false;
      }
    }
    if (allBarbedWireReady && this.fortBarbedWireFallbackMaterials.length > 0) {
      this.disposeFallbackMaterials(this.fortBarbedWireFallbackMaterials);
    }
    if (allShockCoilReady && this.fortShockCoilFallbackMaterials.length > 0) {
      this.disposeFallbackMaterials(this.fortShockCoilFallbackMaterials);
    }
    if (allAutoTurretReady && this.fortAutoTurretFallbackMaterials.length > 0) {
      this.disposeFallbackMaterials(this.fortAutoTurretFallbackMaterials);
    }
    if (allFloodlightReady && this.fortFloodlightFallbackMaterials.length > 0) {
      this.disposeFallbackMaterials(this.fortFloodlightFallbackMaterials);
    }

    // 9. Articulated AI Bot Squadmate Commandos (commando-walter, commando-ruby, commando-cato, commando-astrid)
    for (let c = 0; c < COMMANDO_MODEL_IDS.length; c += 1) {
      const modelId = COMMANDO_MODEL_IDS[c];
      if (!modelId || this.commandoModelBindings.has(modelId) || !this.catalog.isLoaded(modelId)) {
        continue;
      }
      const prefix = `glb-${modelId}`;
      const inst = this.catalog.instantiate(modelId, {
        namePrefix: prefix,
        freezeWorldMatrix: false,
      });
      if (!inst) {
        continue;
      }
      inst.root.parent = this.entitiesRoot;
      inst.root.position.set(0, 0, 0);
      inst.root.rotation.set(0, 0, 0);
      inst.root.setEnabled(false);

      const skeletal = initSkeletalAnimState(inst, true);
      // NEVER strip rotationQuaternion on skinned meshes, armature nodes, or bones!
      const bodyPivot = skeletal.hasSkeletalRig
        ? null
        : detachQuaternion(findModelNode(inst.root, prefix, "BodyPivot"));
      const head = skeletal.hasSkeletalRig
        ? null
        : detachQuaternion(findModelNode(inst.root, prefix, "Head"));
      const armLeft = skeletal.hasSkeletalRig
        ? null
        : detachQuaternion(findModelNode(inst.root, prefix, "ArmL"));
      const armRight = skeletal.hasSkeletalRig
        ? null
        : detachQuaternion(findModelNode(inst.root, prefix, "ArmR"));
      const legLeft = skeletal.hasSkeletalRig
        ? null
        : detachQuaternion(findModelNode(inst.root, prefix, "LegL"));
      const legRight = skeletal.hasSkeletalRig
        ? null
        : detachQuaternion(findModelNode(inst.root, prefix, "LegR"));

      for (const child of inst.root.getChildMeshes(false)) {
        const matName = child.material?.name ?? "";
        if (/SludgeCoreCyan|medallion|core/i.test(matName)) {
          includeMeshInGlow(this.scene, child);
        }
      }
      this.registerHeroShadowCasters(inst.root, true);

      this.commandoModelBindings.set(modelId, {
        modelId,
        instance: inst,
        root: inst.root,
        bodyPivot,
        head,
        armLeft,
        armRight,
        legLeft,
        legRight,
        baseBodyPivotY: bodyPivot ? bodyPivot.position.y : 0.88,
        skeletal,
        enabled: false,
        weapon: null,
        weaponMuzzle: null,
      });
    }
    this.bindSquadWeapons();

    if (
      this.commandoModelBindings.size === COMMANDO_MODEL_IDS.length &&
      this.squadmateFallbackMaterials.length > 0
    ) {
      for (const rig of this.squadmateRigs) {
        for (const child of rig.fallbackRoot.getChildMeshes(false)) {
          child.dispose();
        }
        rig.fallbackVisible = false;
        rig.fallbackRoot.setEnabled(false);
      }
      this.disposeFallbackMaterials(this.squadmateFallbackMaterials);
    }
  }

  /** Small shared pools of the thrown items that are not frag grenades. */
  private bindThrownModels(): void {
    for (const spec of THROWN_MODEL_POOLS) {
      if (
        this.thrownModels.some((m) => m.kind === spec.kind) ||
        !this.catalog.isLoaded(spec.modelId)
      ) {
        continue;
      }
      for (let i = 0; i < spec.count; i += 1) {
        const inst = this.catalog.instantiate(spec.modelId, {
          namePrefix: `glb-${spec.modelId}-${String(i)}`,
          freezeWorldMatrix: false,
        });
        if (!inst) break;
        inst.root.parent = this.entitiesRoot;
        inst.root.rotation.set(0, 0, 0);
        inst.root.setEnabled(false);
        this.thrownModels.push({ kind: spec.kind, instance: inst, node: inst.root, slot: -1 });
      }
    }
  }

  private bindFieldPropModels(): void {
    if (!this.baitLureModel && this.catalog.isLoaded("throwable-bait")) {
      const inst = this.catalog.instantiate("throwable-bait", {
        namePrefix: "glb-bait-lure",
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.parent = this.baitLureRoot;
        inst.root.position.set(0, 0.1, 0);
        inst.root.rotation.set(0, 0, 0);
        this.baitLureModel = inst;
        this.baitLureHull.setEnabled(false);
      }
    }
    if (this.catalog.isLoaded("jerry-can")) {
      for (let i = 0; i < this.fuelCanSlots.length; i += 1) {
        const slot = this.fuelCanSlots[i];
        if (!slot || slot.model) continue;
        const inst = this.catalog.instantiate("jerry-can", {
          namePrefix: `glb-jerry-can-${String(i)}`,
          freezeWorldMatrix: false,
        });
        if (!inst) continue;
        inst.root.parent = slot.root;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        slot.model = inst;
        slot.canMesh.setEnabled(false);
      }
    }
  }

  /** Swaps a grenade slot's visible body for the item actually in flight. */
  private showThrownBody(slot: GrenadeProjectileSlot, slotIdx: number): void {
    let special: TransformNode | null = null;
    for (const thrown of this.thrownModels) {
      const mine = thrown.kind === slot.kind && thrown.slot < 0 && special === null;
      if (mine) {
        thrown.slot = slotIdx;
        thrown.node.parent = slot.spinPivot;
        thrown.node.position.set(0, 0, 0);
        thrown.node.setEnabled(true);
        special = thrown.node;
      }
    }
    if (special === null && (slot.kind === "thumper" || slot.kind === "mortar")) {
      slot.shellMesh.setEnabled(true);
      special = slot.shellMesh;
    }
    slot.modelInstance?.root.setEnabled(special === null);
    slot.fallbackMesh?.setEnabled(special === null);
  }

  private releaseThrownBody(slot: GrenadeProjectileSlot, slotIdx: number): void {
    for (const thrown of this.thrownModels) {
      if (thrown.slot === slotIdx) {
        thrown.slot = -1;
        thrown.node.setEnabled(false);
        thrown.node.parent = this.entitiesRoot;
      }
    }
    if (slot.shellMesh.isEnabled(false)) {
      slot.shellMesh.setEnabled(false);
    }
  }

  /** Puts each commando's class weapon in its right hand once both models are loaded. */
  private bindSquadWeapons(): void {
    for (const binding of this.commandoModelBindings.values()) {
      if (binding.weapon) continue;
      const weaponId = SQUAD_WEAPON_BY_COMMANDO[binding.modelId];
      const socket = findModelNode(binding.root, `glb-${binding.modelId}`, "WeaponSocket_R");
      if (!socket || !this.catalog.isLoaded(weaponId)) continue;
      const prefix = `glb-${weaponId}-${binding.modelId}`;
      const inst = this.catalog.instantiate(weaponId, {
        namePrefix: prefix,
        freezeWorldMatrix: false,
      });
      if (!inst) continue;
      inst.root.parent = socket;
      inst.root.position.set(0, 0, 0);
      inst.root.rotation.set(0, 0, 0);
      binding.weapon = inst;
      binding.weaponMuzzle = findModelNode(inst.root, prefix, "Muzzle");
    }
  }

  buildZombieModelPoolForKind(kind: RegularZombieKind): void {
    if (this.disposed || !this.initialized || this.zombiesUsingModels) {
      return;
    }

    const pool = this.zombieModelPools[kind];
    if (pool.length > 0) {
      return;
    }

    const modelId = ZOMBIE_MODEL_IDS[kind];
    if (!this.catalog.isLoaded(modelId)) {
      return;
    }

    const capacity = ZOMBIE_MODEL_CAPACITIES[kind];
    const roamerTemplateBySource = kind === "roamer" ? new Map<Mesh, [Mesh, Mesh]>() : null;

    for (let i = 0; i < capacity; i += 1) {
      const prefix = `glb-zombie-${kind}-${String(i)}`;
      const inst = this.catalog.instantiate(modelId, {
        namePrefix: prefix,
        freezeWorldMatrix: false,
      });
      if (!inst) {
        continue;
      }
      inst.root.parent = this.entitiesRoot;
      inst.root.setEnabled(false);

      const skeletal = initSkeletalAnimState(inst);
      const roamerVariant = (i % 3) as 0 | 1 | 2;
      if (kind === "roamer" && roamerTemplateBySource && !skeletal.hasSkeletalRig) {
        this.applyRoamerClothVariant(inst.root, prefix, roamerVariant, roamerTemplateBySource);
      }

      // NEVER strip rotationQuaternion on skinned meshes, armature nodes, or bones!
      const bodyPivot = skeletal.hasSkeletalRig
        ? null
        : detachQuaternion(findModelNode(inst.root, prefix, "BodyPivot"));
      const head = skeletal.hasSkeletalRig
        ? null
        : detachQuaternion(findModelNode(inst.root, prefix, "Head"));
      const crystalCrown =
        kind === "goon" ? findModelNode(inst.root, prefix, "CrystalCrown") : null;
      const eyeLeft = findModelNode(inst.root, prefix, "EyeL");
      const eyeRight = findModelNode(inst.root, prefix, "EyeR");
      const eyeGlowExtra =
        kind === "skunk"
          ? findModelNode(inst.root, prefix, "Head_Glow")
          : kind === "snare"
            ? findModelNode(inst.root, prefix, "SnareEyes")
            : null;
      const armLeft = skeletal.hasSkeletalRig
        ? null
        : detachQuaternion(findModelNode(inst.root, prefix, "ArmL"));
      const armRight = skeletal.hasSkeletalRig
        ? null
        : detachQuaternion(findModelNode(inst.root, prefix, "ArmR"));
      const legLeft = skeletal.hasSkeletalRig
        ? null
        : detachQuaternion(findModelNode(inst.root, prefix, "LegL"));
      const legRight = skeletal.hasSkeletalRig
        ? null
        : detachQuaternion(findModelNode(inst.root, prefix, "LegR"));
      const nukerSac = kind === "nuker" ? findModelNode(inst.root, prefix, "NukerSac") : null;
      const spitterSac = kind === "spitter" ? findModelNode(inst.root, prefix, "SpitterSac") : null;
      const skunkTank = kind === "skunk" ? findModelNode(inst.root, prefix, "SkunkTank") : null;
      const snareVines = kind === "snare" ? findModelNode(inst.root, prefix, "SnareVines") : null;
      const stalkerEye = kind === "stalker" ? findModelNode(inst.root, prefix, "StalkerEye") : null;

      const burnHalo = this.zombieBurnProto.createInstance(`${prefix}_burn`);
      burnHalo.parent = inst.root;
      burnHalo.position.y = kind === "goon" ? 1.62 : 1.24;
      burnHalo.isPickable = false;
      burnHalo.setEnabled(false);

      const slot: ModelZombieSlot = {
        instance: inst,
        root: inst.root,
        bodyPivot,
        head,
        crystalCrown,
        eyeLeft,
        eyeRight,
        eyeGlowExtra,
        armLeft,
        armRight,
        legLeft,
        legRight,
        nukerSac,
        spitterSac,
        skunkTank,
        snareVines,
        stalkerEye,
        burnHalo,
        roamerVariant,
        skeletal,
        detail: attachFarMesh(inst),
        prevWalkPhase: 0,
        walkHoldSec: 0,
        groundSpeed: 0,
        lastPosX: 0,
        lastPosZ: 0,
        posInitialized: false,
        active: false,
        assignedEnemyId: null,
        eyesEnabled: true,
        eyeFlareApplied: false,
        nukerSacEnabled: nukerSac !== null,
        spitterSacEnabled: spitterSac !== null,
        skunkTankEnabled: skunkTank !== null,
        burnEnabled: false,
        headPoppedApplied: false,
        armLeftSevered: false,
        armRightSevered: false,
        settledEnemyId: null,
        settledX: 0,
        settledY: 0,
        settledZ: 0,
        settledHeadPopped: false,
        settledDismemberMask: 0,
      };
      pool.push(slot);
    }
  }

  private createRoamerClothVariantTexture(key: "crimson" | "denim"): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 128;
    const tex = new DynamicTexture(
      `toxic-tex-roamer-cloth-${key}`,
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();

    if (key === "crimson") {
      // Weathered dried-rust burgundy flannel plaid harmonizing with olive/mustard sleeves
      ctx.fillStyle = "#5E2826";
      ctx.fillRect(0, 0, size, size);

      // Deep charcoal-oxblood plaid bands (#3C1A19)
      ctx.fillStyle = "rgba(60, 26, 25, 0.82)";
      for (let i = 0; i < size; i += 32) {
        ctx.fillRect(i, 0, 10, size);
        ctx.fillRect(0, i, size, 10);
      }

      // Muted earthy ochre-rust woven accent threads
      ctx.fillStyle = "rgba(128, 78, 56, 0.36)";
      for (let i = 14; i < size; i += 32) {
        ctx.fillRect(i, 0, 3, size);
        ctx.fillRect(0, i, size, 3);
      }

      // Weathered mud & grime flecks
      ctx.fillStyle = "rgba(36, 32, 24, 0.36)";
      for (let i = 0; i < 48; i += 1) {
        const px = (i * 37) % size;
        const py = (i * 53) % size;
        ctx.fillRect(px, py, 3, 2);
      }
    } else {
      // Weathered muddy charcoal-slate denim workshirt with muted diagonal twill weave
      ctx.fillStyle = "#3A434D";
      ctx.fillRect(0, 0, size, size);

      ctx.strokeStyle = "rgba(78, 88, 96, 0.24)";
      ctx.lineWidth = 2;
      for (let i = -size; i < size * 2; i += 8) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + size, size);
        ctx.stroke();
      }

      ctx.strokeStyle = "rgba(42, 49, 57, 0.58)";
      ctx.lineWidth = 1;
      for (let i = -size; i < size * 2; i += 8) {
        ctx.beginPath();
        ctx.moveTo(i + 4, 0);
        ctx.lineTo(i + 4 + size, size);
        ctx.stroke();
      }

      // Subtle weathered-khaki double-stitched workshirt seams
      ctx.fillStyle = "rgba(122, 110, 82, 0.26)";
      ctx.fillRect(62, 0, 2, size);
      ctx.fillRect(0, 62, size, 2);

      // Mud & storm-grime weathering flecks
      ctx.fillStyle = "rgba(38, 36, 28, 0.34)";
      for (let i = 0; i < 44; i += 1) {
        const px = (i * 41) % size;
        const py = (i * 59) % size;
        ctx.fillRect(px, py, 3, 2);
      }
    }

    tex.update(true);
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    this.roamerClothVariantTextures.push(tex);
    return tex;
  }

  private ensureRoamerClothVariantMaterials(sourceMat: StandardMaterial | null): void {
    if (this.roamerClothVariantMats.length === ROAMER_CLOTH_CLONE_VARIANTS.length) {
      return;
    }
    for (let v = 0; v < ROAMER_CLOTH_CLONE_VARIANTS.length; v += 1) {
      const spec = ROAMER_CLOTH_CLONE_VARIANTS[v];
      if (!spec) continue;
      const mat = new StandardMaterial(`roamer-cloth-${spec.key}`, this.scene);
      const tex = this.createRoamerClothVariantTexture(spec.key);
      if (tex) {
        mat.diffuseTexture = tex;
        mat.diffuseColor = Color3.White();
      } else {
        mat.diffuseColor = Color3.FromHexString(spec.solidHex);
      }
      mat.specularColor = sourceMat ? sourceMat.specularColor.clone() : new Color3(0.09, 0.1, 0.11);
      mat.specularPower = sourceMat ? sourceMat.specularPower : 20;
      mat.ambientColor = new Color3(0.14, 0.16, 0.17);
      mat.emissiveColor = Color3.FromHexString(spec.emissiveHex);
      mat.maxSimultaneousLights = 2;
      mat.backFaceCulling = sourceMat ? sourceMat.backFaceCulling : true;
      mat.twoSidedLighting = !mat.backFaceCulling;
      mat.freeze();
      this.roamerClothVariantMats.push(mat);
    }
  }

  private applyRoamerClothVariant(
    root: TransformNode,
    prefix: string,
    variant: 0 | 1 | 2,
    templateBySource: Map<Mesh, [Mesh, Mesh]>,
  ): void {
    // Variant 0 keeps the original olive TatteredFlannel source mesh untouched (zero extra draw calls!)
    if (variant === 0) {
      return;
    }
    const cloneIdx = (variant - 1) as 0 | 1;
    const childMeshes = root.getChildMeshes(false);
    let matchedTorsoFlannel = false;

    for (let i = 0; i < childMeshes.length; i += 1) {
      const child = childMeshes[i];
      if (!child) continue;
      const isInstanced = child.getClassName() === "InstancedMesh";
      const sourceMesh = isInstanced ? (child as InstancedMesh).sourceMesh : null;
      const mat = sourceMesh ? sourceMesh.material : child.material;
      const matName = mat?.name ?? "";
      if (!/TatteredFlannel/i.test(matName)) {
        continue;
      }
      // Restrict cloth swap to Torso-only (ArmL/ArmR keep shared source meshes -> saves 4 draw calls!)
      const parentName = child.parent?.name ?? "";
      if (!/(?:^|_)Torso(?:_|$)/i.test(child.name) && !/(?:^|_)Torso(?:_|$)/i.test(parentName)) {
        continue;
      }
      matchedTorsoFlannel = true;
      const stdSource = mat instanceof StandardMaterial ? mat : null;
      this.ensureRoamerClothVariantMaterials(stdSource);
      const variantMat = this.roamerClothVariantMats[cloneIdx];
      if (!variantMat) continue;

      if (isInstanced && sourceMesh) {
        let pair = templateBySource.get(sourceMesh);
        if (!pair) {
          const built: Mesh[] = [];
          for (let v = 0; v < ROAMER_CLOTH_CLONE_VARIANTS.length; v += 1) {
            const vMat = this.roamerClothVariantMats[v] ?? variantMat;
            const tpl = sourceMesh.clone(
              `roamer-cloth-tpl-${String(this.roamerVariantTemplates.length)}-${String(v)}`,
              null,
              true,
            );
            tpl.material = vMat;
            tpl.isVisible = false;
            tpl.isPickable = false;
            this.roamerVariantTemplates.push(tpl);
            built.push(tpl);
          }
          const t0 = built[0];
          const t1 = built[1];
          if (t0 && t1) {
            pair = [t0, t1];
            templateBySource.set(sourceMesh, pair);
          }
        }
        const tplMesh = pair?.[cloneIdx];
        if (tplMesh) {
          const replacement = tplMesh.createInstance(`${prefix}_cloth_${String(i)}`);
          replacement.parent = child.parent;
          replacement.position.copyFrom(child.position);
          if (child.rotationQuaternion) {
            replacement.rotationQuaternion = child.rotationQuaternion.clone();
          } else {
            replacement.rotation.copyFrom(child.rotation);
          }
          replacement.scaling.copyFrom(child.scaling);
          replacement.isPickable = false;
          this.roamerVariantInstances.push(replacement);
          child.dispose();
        }
      } else if (child instanceof Mesh) {
        child.material = variantMat;
      }
    }

    // Headless mock-loader fallback: apply frozen variant material ONLY when no textured PBR material is present
    // (never overwrite Hunyuan3D organic PBR albedo/normal/metallicRoughness textures!)
    if (!matchedTorsoFlannel) {
      for (let i = 0; i < childMeshes.length; i += 1) {
        const child = childMeshes[i];
        if (child && child instanceof Mesh) {
          const currentMat = child.material;
          const hasNativePbrAlbedo =
            currentMat !== null &&
            currentMat.getClassName() === "PBRMaterial" &&
            Boolean(Reflect.get(currentMat, "albedoTexture"));
          if (hasNativePbrAlbedo) {
            break;
          }
          const stdSource = currentMat instanceof StandardMaterial ? currentMat : null;
          this.ensureRoamerClothVariantMaterials(stdSource);
          const variantMat = this.roamerClothVariantMats[cloneIdx];
          if (variantMat) {
            child.material = variantMat;
            break;
          }
        }
      }
    }
  }

  finalizeZombieModelPools(): void {
    if (this.disposed || !this.initialized || this.zombiesUsingModels) {
      return;
    }

    const allInitialized = REGULAR_ZOMBIE_KINDS.every(
      (kind) => this.zombieModelPools[kind].length > 0,
    );
    if (!allInitialized) {
      return;
    }

    this.zombiesUsingModels = true;
    this.disposeZombieFallbacks();
  }

  rebuildFromModels(): void {
    if (this.disposed || !this.initialized) {
      return;
    }

    this.rebuildHeroModels();

    if (!this.zombiesUsingModels) {
      for (const kind of REGULAR_ZOMBIE_KINDS) {
        this.buildZombieModelPoolForKind(kind);
      }
      this.finalizeZombieModelPools();
    }
  }

  /**
   * Temporarily stages 1 representative slot of every dynamic combat entity & VFX pool in front
   * of the active camera (behind the opaque loading overlay) so WebGL compiles all zombie, boss,
   * drone, projectile, tracer, explosion, gore, and acid-puddle shaders during startup rather than
   * stalling on Wave 1 first combat.
   */
  public setShaderWarmupActive(active: boolean): void {
    if (this.disposed || !this.initialized) {
      return;
    }
    this.shaderWarmupActive = active;

    if (active) {
      const cam = this.scene.activeCamera;
      let wx = 0;
      let wz = -50;
      if (cam) {
        cam.getDirectionToRef(FORWARD_AXIS, this.scratchCamForward);
        const fLen = Math.hypot(this.scratchCamForward.x, this.scratchCamForward.z);
        const fx = fLen > 1e-4 ? this.scratchCamForward.x / fLen : 0;
        const fz = fLen > 1e-4 ? this.scratchCamForward.z / fLen : 1;
        wx = cam.position.x + fx * 10;
        wz = cam.position.z + fz * 10;
      }
      const wy = sampleTerrainHeight(wx, wz);

      // 1 representative slot of each regular zombie archetype
      if (this.zombiesUsingModels) {
        for (let k = 0; k < REGULAR_ZOMBIE_KINDS.length; k += 1) {
          const kind = REGULAR_ZOMBIE_KINDS[k];
          if (!kind) continue;
          const slot = this.zombieModelPools[kind][0];
          if (slot) {
            slot.active = true;
            slot.root.position.set(wx + (k - 2) * 1.4, wy, wz);
            slot.root.rotation.set(0, 0, 0);
            slot.root.setEnabled(true);
            slot.burnEnabled = true;
            slot.burnHalo.setEnabled(true);
          }
        }
      } else {
        for (
          let k = 0;
          k < Math.min(REGULAR_ZOMBIE_KINDS.length, this.zombieSlots.length);
          k += 1
        ) {
          const slot = this.zombieSlots[k];
          const kind = REGULAR_ZOMBIE_KINDS[k];
          if (slot && kind) {
            slot.active = true;
            slot.lastKind = kind;
            slot.torso.material = this.zombieTorsoMats[kind];
            slot.root.position.set(wx + (k - 2) * 1.4, wy, wz);
            slot.root.rotation.set(0, 0, 0);
            slot.root.setEnabled(true);
            slot.burnHalo.setEnabled(true);
          }
        }
      }
      const goonRing0 = this.goonSlamRingSlots[0];
      if (goonRing0) {
        goonRing0.active = true;
        goonRing0.mesh.position.set(wx + 2.8, wy + 0.1, wz);
        goonRing0.mesh.scaling.set(GOON_SLAM_RADIUS, 1, GOON_SLAM_RADIUS);
        goonRing0.mesh.setEnabled(true);
      }
      this.stageWarmupThinInstance(
        this.zombieLodBatchMesh,
        this.zombieLodMatrices,
        wx + 3.4,
        wy,
        wz,
      );
      this.zombieLodColors[0] = 0.42;
      this.zombieLodColors[1] = 0.36;
      this.zombieLodColors[2] = 0.28;
      this.zombieLodColors[3] = 1;
      this.zombieLodBatchMesh.thinInstanceBufferUpdated("color");

      // Boss, Drone + beams, Barricade, Medic Dome, Maverick FX (including gore decals, smoke, flames, headlights, tire tracks, winch, EMP, charge lane)
      this.bossRoot.position.set(wx - 3.2, wy, wz + 1.5);
      this.bossRoot.setEnabled(true);
      this.bossSlamRingMesh.position.set(wx - 3.2, wy + 0.14, wz + 1.5);
      this.bossSlamRingMesh.setEnabled(true);
      this.bossSlamDiscMesh.position.set(wx - 3.2, wy + 0.08, wz + 1.5);
      this.bossSlamDiscMesh.setEnabled(true);
      this.updateBossChargeLaneGeometry(wx - 3.2, wz + 1.0, 0, 1, 8.0, 3.8);
      this.bossChargeLaneMesh.setEnabled(true);
      const bStun0 = this.bossStunArcs[0];
      if (bStun0) {
        this.bossStunArcsVisible = true;
        bStun0.position.set(0, 2.4, 0.5);
        bStun0.scaling.set(1.2, 1.8, 1.2);
        bStun0.setEnabled(true);
      }
      this.droneRoot.position.set(wx + 3.2, wy + 2.1, wz + 1.2);
      this.droneRoot.setEnabled(true);
      this.orientSegment(this.droneBeamMesh, wx + 3.2, wy + 2.0, wz + 1.2, wx, wy + 1.0, wz, 0.09);
      this.droneBeamMesh.setEnabled(true);
      this.orientSegment(
        this.droneRepairBeamMesh,
        wx + 3.2,
        wy + 1.95,
        wz + 1.2,
        wx + 2.2,
        wy + 0.9,
        wz + 0.8,
        1.0,
      );
      this.droneRepairBeamMesh.setEnabled(true);
      this.droneRepairBeamVisible = true;
      const dSpark0 = this.droneRepairSparks[0];
      if (dSpark0) {
        dSpark0.position.set(wx + 2.2, wy + 0.95, wz + 0.8);
        dSpark0.scaling.set(0.14, 0.45, 0.14);
        dSpark0.setEnabled(true);
      }

      // Scrolled textures compile a different program from unscrolled ones: warm the scrolled one
      if (this.barricadeHexTex) this.barricadeHexTex.uOffset = WARMUP_TEXTURE_SCROLL;
      if (this.medicDomeTex) this.medicDomeTex.uOffset = WARMUP_TEXTURE_SCROLL;
      if (this.chargeLaneTex) this.chargeLaneTex.vOffset = -WARMUP_TEXTURE_SCROLL;
      this.barricadeRoot.position.set(wx + 2.4, wy, wz - 0.8);
      this.barricadeRoot.setEnabled(true);
      this.medicDomeRoot.position.set(wx, wy, wz);
      this.medicDomeShell.scaling.set(4.5, 2.6, 4.5);
      this.medicDomeRing.scaling.set(4.5, 1, 4.5);
      this.medicDomeRoot.setEnabled(true);

      this.headlightConesNode.setEnabled(true);
      this.disabledSmokeNode.setEnabled(true);
      const hf0 = this.hoodFlames[0];
      if (hf0) {
        this.hoodFireActive = true;
        hf0.position.set(0, 1.65, 1.45);
        hf0.setEnabled(true);
      }
      this.maverickGoreVisible = true;
      this.maverickGoreRoot.setEnabled(true);
      for (const gd of this.maverickGoreDecals) {
        gd.mesh.setEnabled(true);
      }

      this.orientSegment(this.winchCableMesh, wx - 1, wy + 0.9, wz, wx + 1, wy + 0.9, wz, 0.032);
      this.winchCableMesh.setEnabled(true);
      this.winchSparkMesh.position.set(wx + 1, wy + 0.9, wz);
      this.winchSparkMesh.setEnabled(true);
      this.winchLockRingMesh.position.set(wx + 1, wy + 0.9, wz);
      this.winchLockRingMesh.setEnabled(true);
      const wSpark0 = this.winchHookSparks[0];
      if (wSpark0) {
        wSpark0.position.set(wx + 1, wy + 0.95, wz);
        wSpark0.scaling.set(0.12, 0.4, 0.12);
        wSpark0.setEnabled(true);
      }
      this.empRingMesh.position.set(wx, wy + 0.7, wz);
      this.empRingMesh.setEnabled(true);
      this.empDomeMesh.position.set(wx, wy + 0.1, wz);
      this.empDomeMesh.scaling.set(3.5, 2.8, 3.5);
      this.empDomeMesh.setEnabled(true);
      const empBolt0 = this.empLightningBolts[0];
      if (empBolt0) {
        this.orientSegment(empBolt0, wx, wy + 1.4, wz, wx + 2.5, wy + 1.8, wz + 1.5, 0.9);
        empBolt0.setEnabled(true);
      }
      this.stageWarmupThinInstance(
        this.tireTrackMesh,
        this.tireTrackMatrices,
        wx,
        wy + 0.05,
        wz - 2.0,
      );
      this.tireTrackCount = 1;
      if (this.turretFlashRig) {
        this.turretFlashRig.setEnabled(true);
        this.turretFlashRig.updatePulse(1.0, 0.35, 1.25, 1.35, 0.9);
      }

      // Range target spark + Fortifications (holo ready/locked + built variants + auto-turret flash)
      const rangeRig0 = this.rangeTargetRigs[0];
      if (rangeRig0) {
        rangeRig0.active = true;
        rangeRig0.lastSparkVisible = true;
        rangeRig0.root.setEnabled(true);
        rangeRig0.sparkHalo.setEnabled(true);
      }
      for (let f = 0; f < this.fortificationRigs.length; f += 1) {
        const fort = this.fortificationRigs[f];
        if (!fort) continue;
        fort.rootEnabled = true;
        fort.holoEnabled = true;
        fort.builtEnabled = true;
        fort.root.setEnabled(true);
        fort.holoRoot.setEnabled(true);
        fort.holoReadyMesh.setEnabled(true);
        fort.holoLockedMesh.setEnabled(true);
        fort.builtRoot.setEnabled(true);
        if (fort.floodlightGroundRing) {
          fort.floodlightGroundEnabled = true;
          fort.floodlightGroundRing.setEnabled(true);
        }
        if (fort.turretFlashRig) {
          fort.lastTurretFlash = true;
          fort.turretFlashRig.setEnabled(true);
          fort.turretFlashRig.updatePulse(1.0, 0.4, 1.15, 1.15, 0.85);
        }
        const arc0 = fort.shockArcs[0];
        if (arc0) {
          this.orientSegment(arc0, 0, 2.22, 0, 0.49, 2.02, 0, 0.9);
          arc0.setEnabled(true);
        }
        fort.damageWearVisible = true;
        fort.damageSmokeMesh.setEnabled(true);
        const dSpark0 = fort.damageSparks[0];
        if (dSpark0) {
          dSpark0.position.set(0.2, 1.1, 0.15);
          dSpark0.scaling.set(0.16, 0.45, 0.16);
          dSpark0.setEnabled(true);
        }
      }

      // Stage AI Squadmate rigs, Sludge Seed & 3D Cyan Tactical Ping Beam for pre-reveal shader warmup
      for (let s = 0; s < this.squadmateRigs.length; s += 1) {
        const rig = this.squadmateRigs[s];
        if (!rig) continue;
        rig.active = true;
        rig.root.position.set(wx + (s - 1) * 1.4, wy, wz - 1.2);
        rig.root.setEnabled(true);
        rig.downedRingVisible = true;
        rig.downedRing.setEnabled(true);
        rig.reviveBeamVisible = true;
        this.orientSegment(rig.reviveBeam, wx, wy + 1.0, wz - 1.2, wx, wy + 0.6, wz, 0.1);
        rig.reviveBeam.setEnabled(true);
        rig.muzzleFlashVisible = true;
        rig.muzzleFlashRig.setEnabled(true);
        rig.muzzleFlashRig.updatePulse(1.0, 0.4, 1.0, 1.0, 0.85);
      }
      for (const modelId of COMMANDO_MODEL_IDS) {
        const binding = this.commandoModelBindings.get(modelId);
        if (binding) {
          binding.root.parent = this.entitiesRoot;
          binding.root.position.set(wx, wy, wz - 1.6);
          binding.enabled = true;
          binding.root.setEnabled(true);
        }
      }
      if (this.sludgeSeedRig) {
        this.sludgeSeedRig.visibleCached = true;
        this.sludgeSeedRig.root.position.set(wx - 1.8, wy, wz - 0.6);
        this.sludgeSeedRig.root.setEnabled(true);
      }
      if (this.tacticalPingRig) {
        this.tacticalPingRig.visibleCached = true;
        this.tacticalPingRig.root.position.set(wx + 1.8, wy, wz - 0.6);
        this.tacticalPingRig.root.setEnabled(true);
      }

      // Stage Wave 2 fleet anchors, special infected VFX, gibs/embers/flamer batches, fuel cans, bait & morph VFX
      this.thunderModelAnchor.setEnabled(true);
      this.ambulanceModelAnchor.setEnabled(true);
      this.cabFrameRoot.position.set(
        VEHICLE_CAB_EYE_OFFSETS.maverick.x,
        VEHICLE_CAB_EYE_OFFSETS.maverick.y,
        VEHICLE_CAB_EYE_OFFSETS.maverick.z,
      );
      this.cabFrameRoot.setEnabled(true);
      this.ambulanceHealRingMesh.position.set(wx, wy + 0.1, wz);
      this.ambulanceHealRingMesh.scaling.set(5, 1, 5);
      this.ambulanceHealRingMesh.setEnabled(true);
      this.ambulanceHealRingActive = true;
      this.stageWarmupThinInstance(
        this.thunderFlameBatchMesh,
        this.thunderFlameMatrices,
        wx,
        wy + 1.4,
        wz,
      );
      this.thunderFlameColors[0] = 1;
      this.thunderFlameColors[1] = 0.96;
      this.thunderFlameColors[2] = 0.92;
      this.thunderFlameColors[3] = 0.92;
      this.thunderFlameFrames[0] = 4;
      this.thunderFlameBatchMesh.thinInstanceBufferUpdated("color");
      this.thunderFlameBatchMesh.thinInstanceBufferUpdated("aFlipFrame");
      this.thunderFlameActiveCount = 1;

      this.stageWarmupThinInstance(
        this.thunderSmokeBatchMesh,
        this.thunderSmokeMatrices,
        wx,
        wy + 1.9,
        wz,
      );
      this.thunderSmokeColors[0] = 0.25;
      this.thunderSmokeColors[1] = 0.22;
      this.thunderSmokeColors[2] = 0.22;
      this.thunderSmokeColors[3] = 0.72;
      this.thunderSmokeFrames[0] = 6;
      this.thunderSmokeBatchMesh.thinInstanceBufferUpdated("color");
      this.thunderSmokeBatchMesh.thinInstanceBufferUpdated("aFlipFrame");
      this.thunderSmokeActiveCount = 1;

      this.stageWarmupThinInstance(
        this.thunderEmberBatchMesh,
        this.thunderEmberMatrices,
        wx + 0.3,
        wy + 1.6,
        wz,
      );
      this.thunderEmberColors[0] = 1;
      this.thunderEmberColors[1] = 0.85;
      this.thunderEmberColors[2] = 0.32;
      this.thunderEmberColors[3] = 0.95;
      this.thunderEmberBatchMesh.thinInstanceBufferUpdated("color");
      this.thunderEmberActiveCount = 1;

      this.stageWarmupThinInstance(this.limbGibBatchMesh, this.limbGibMatrices, wx, wy + 0.6, wz);
      this.limbGibColors[0] = 0.56;
      this.limbGibColors[1] = 0.08;
      this.limbGibColors[2] = 0.1;
      this.limbGibColors[3] = 1;
      this.limbGibBatchMesh.thinInstanceBufferUpdated("color");
      this.limbGibActiveCount = 1;

      const sk0 = this.skunkAuraSlots[0];
      if (sk0) {
        sk0.active = true;
        sk0.mesh.position.set(wx, wy + 0.09, wz);
        sk0.mesh.scaling.set(6, 1, 6);
        sk0.mesh.setEnabled(true);
      }
      const sn0 = this.snareTetherSlots[0];
      if (sn0) {
        sn0.active = true;
        this.orientSegment(sn0.mesh, wx - 1, wy + 1.2, wz, wx + 1, wy + 1.0, wz, 0.08);
        sn0.mesh.setEnabled(true);
      }
      const st0 = this.stalkerLaserSlots[0];
      if (st0) {
        st0.active = true;
        this.orientSegment(st0.mesh, wx - 2, wy + 1.3, wz, wx + 2, wy + 1.2, wz, 0.03);
        st0.mesh.setEnabled(true);
      }
      this.gallagherRingMesh.position.set(wx, wy + 0.12, wz);
      this.gallagherRingMesh.scaling.set(6, 1, 6);
      this.gallagherRingMesh.setEnabled(true);
      this.gallagherCoreMesh.position.set(wx, wy + 0.4, wz);
      this.gallagherCoreMesh.scaling.set(4, 1, 4);
      this.gallagherCoreMesh.setEnabled(true);
      this.aegisDomeMesh.position.set(wx, wy, wz);
      this.aegisDomeMesh.setEnabled(true);
      this.aegisDomeVisibleCached = true;
      this.droneEmpRingMesh.position.set(wx, wy + 0.5, wz);
      this.droneEmpRingMesh.setEnabled(true);
      this.droneEmpRingVisibleCached = true;
      const fc0 = this.fuelCanSlots[0];
      if (fc0) {
        fc0.active = true;
        fc0.root.position.set(wx + 1.2, wy, wz - 0.8);
        fc0.root.setEnabled(true);
      }
      this.baitLureRoot.position.set(wx - 1.2, wy, wz - 0.8);
      this.baitLureRoot.setEnabled(true);
      this.baitLureVisibleCached = true;

      this.stageWarmupThinInstance(
        this.contactShadowBatchMesh,
        this.contactShadowMatrices,
        wx,
        wy + 0.04,
        wz,
      );
      this.contactShadowActiveCount = 1;

      // Projectiles (3D Frag Grenade + beacon + trail, Acid-Bile + satellites + halo + fleck, Kinetic Fireball + shells + ring + wisp), 1 tracer, 1 multi-stage explosion + blast scorch
      const g0 = this.grenadeSlots[0];
      if (g0) {
        g0.active = true;
        g0.root.position.set(wx - 0.8, wy + 1.4, wz);
        g0.root.setEnabled(true);
        g0.groundRingMesh.position.set(wx - 0.8, wy + 0.09, wz);
        g0.groundRingMesh.scaling.set(1.8, 1, 1.8);
        g0.groundRingMesh.setEnabled(true);
      }
      // One of each other thrown body: a first throw must not wait for its material
      const otherOrdnance = ["molotov", "bait-grenade", "thumper"] as const;
      for (let k = 0; k < otherOrdnance.length; k += 1) {
        const slot = this.grenadeSlots[k + 1];
        const kind = otherOrdnance[k];
        if (slot && kind) {
          slot.active = true;
          slot.kind = kind;
          slot.root.position.set(wx - 1.1 - k * 0.3, wy + 1.4, wz);
          slot.root.setEnabled(true);
          this.showThrownBody(slot, k + 1);
        }
      }
      const a0 = this.acidSpitSlots[0];
      if (a0) {
        a0.active = true;
        a0.root.position.set(wx, wy + 1.4, wz);
        a0.root.setEnabled(true);
      }
      const art0 = this.sludgeArtillerySlots[0];
      if (art0) {
        art0.active = true;
        art0.root.position.set(wx - 0.4, wy + 1.8, wz);
        art0.root.setEnabled(true);
      }
      const f0 = this.fireballSlots[0];
      if (f0) {
        f0.active = true;
        f0.root.position.set(wx + 0.8, wy + 1.4, wz);
        f0.root.setEnabled(true);
      }
      this.writeSegmentThinInstanceMatrix(
        this.tracerMatrices,
        0,
        wx - 1,
        wy + 1.2,
        wz,
        wx + 1,
        wy + 1.2,
        wz,
        0.05,
      );
      this.tracerColors[0] = 1;
      this.tracerColors[1] = 0.82;
      this.tracerColors[2] = 0.4;
      this.tracerColors[3] = 0.92;
      this.tracerBatchMesh.thinInstanceCount = 1;
      this.tracerBatchMesh.alwaysSelectAsActiveMesh = true;
      this.tracerBatchMesh.setEnabled(true);
      this.tracerBatchMesh.thinInstanceBufferUpdated("matrix");
      this.tracerBatchMesh.thinInstanceBufferUpdated("color");
      this.tracerActiveCount = 1;
      this.tracerSparkColors[0] = 1;
      this.tracerSparkColors[1] = 0.92;
      this.tracerSparkColors[2] = 0.65;
      this.tracerSparkColors[3] = 0.9;
      this.stageWarmupThinInstance(
        this.tracerSparkBatchMesh,
        this.tracerSparkMatrices,
        wx,
        wy + 1.2,
        wz,
      );
      this.tracerSparkBatchMesh.thinInstanceBufferUpdated("color");
      this.tracerSparkActiveCount = 1;
      this.goonRimHazeColors[0] = 1;
      this.goonRimHazeColors[1] = 0.68;
      this.goonRimHazeColors[2] = 0.28;
      this.goonRimHazeColors[3] = 0.4;
      this.stageWarmupThinInstance(
        this.goonRimHazeBatchMesh,
        this.goonRimHazeMatrices,
        wx + 1.6,
        wy + 1.5,
        wz,
      );
      this.goonRimHazeBatchMesh.thinInstanceBufferUpdated("color");
      this.goonRimHazeActiveCount = 1;
      const exp = this.explosionSlots[0];
      if (exp) {
        exp.active = true;
        exp.coreVisible = true;
        exp.lightningVisible = true;
        exp.ringVisible = true;
        exp.root.position.set(wx, wy + 1.0, wz + 0.8);
        exp.coreMesh.setEnabled(true);
        const l0 = exp.lightningBolts[0];
        if (l0) {
          l0.position.set(0.6, 0.8, 0);
          l0.scaling.set(0.9, 1.8, 0.9);
          l0.setEnabled(true);
        }
        exp.ringMesh.setEnabled(true);
        exp.root.setEnabled(true);
      }
      this.explosionFireColors[0] = 1;
      this.explosionFireColors[1] = 0.92;
      this.explosionFireColors[2] = 0.84;
      this.explosionFireColors[3] = 0.88;
      this.explosionFireFrames[0] = 5;
      this.stageWarmupThinInstance(
        this.explosionFireBatchMesh,
        this.explosionFireMatrices,
        wx,
        wy + 1.4,
        wz + 0.8,
      );
      this.explosionFireBatchMesh.thinInstanceBufferUpdated("color");
      this.explosionFireBatchMesh.thinInstanceBufferUpdated("aFlipFrame");
      this.explosionFireActiveCount = 1;

      this.explosionSmokeColors[0] = 0.34;
      this.explosionSmokeColors[1] = 0.32;
      this.explosionSmokeColors[2] = 0.34;
      this.explosionSmokeColors[3] = 0.72;
      this.explosionSmokeFrames[0] = 7;
      this.stageWarmupThinInstance(
        this.explosionSmokeBatchMesh,
        this.explosionSmokeMatrices,
        wx,
        wy + 2.1,
        wz + 0.8,
      );
      this.explosionSmokeBatchMesh.thinInstanceBufferUpdated("color");
      this.explosionSmokeBatchMesh.thinInstanceBufferUpdated("aFlipFrame");
      this.explosionSmokeActiveCount = 1;
      const scorch0 = this.blastScorchSlots[0];
      if (scorch0) {
        scorch0.active = true;
        scorch0.groundAnchor.position.set(0, wy, 0);
        scorch0.mesh.position.set(wx, scorch0.baseY, wz + 0.8);
        scorch0.mesh.scaling.set(3.5, 1, 3.5);
        scorch0.mesh.setEnabled(true);
      }

      // Blood, goo, sparks and ground splats
      this.beginSprites();
      this.pushGoo(wx, wy + 1.1, wz + 2, 0.5, 0, 0, 0, 0, 0, 0, 0.2, BLOOD_TINT.crimson, 1);
      this.pushGlow(wx, wy + 1.2, wz + 2, 0.4, 1, 0.6, 0.2, 0.8);
      this.groundSplats.push(
        wx,
        wy + 0.06,
        wz + 1,
        IDENTITY_QUAT,
        1,
        1,
        0,
        0.2,
        0,
        BLOOD_TINT.crimson.r,
        BLOOD_TINT.crimson.g,
        BLOOD_TINT.crimson.b,
        1,
      );
      this.commitSprites();
      const puddle = this.acidPuddleSlots[0];
      if (puddle) {
        puddle.active = true;
        puddle.mesh.position.set(wx, wy + 0.08, wz - 1.0);
        puddle.mesh.setEnabled(true);
      }
      const boil0 = this.sludgeEruptionSlots[0];
      if (boil0) {
        boil0.active = true;
        boil0.boilMesh.position.set(wx - 1.2, wy + 0.07, wz - 0.6);
        boil0.boilMesh.setEnabled(true);
        const sp0 = boil0.splashes[0];
        if (sp0) {
          sp0.position.set(wx - 1.2, wy + 0.6, wz - 0.6);
          sp0.setEnabled(true);
        }
      }
      this.stageWarmupThinInstance(
        this.groundFireBaseMesh,
        this.groundFireBaseMatrices,
        wx + 1.2,
        wy + 0.07,
        wz - 0.5,
      );
      this.stageWarmupThinInstance(
        this.groundFireFlameMesh,
        this.groundFireFlameMatrices,
        wx + 1.2,
        wy + 0.7,
        wz - 0.5,
      );
      this.stageWarmupThinInstance(
        this.groundFireEmberMesh,
        this.groundFireEmberMatrices,
        wx + 1.2,
        wy + 1.3,
        wz - 0.5,
      );
      this.groundFireActiveCount = 1;
      // Temporarily enable viewmodel weapon/muzzle-flash/flame/ballistic & gated world nodes for shader compilation
      if (this.warmupVmNodeStates.length === 0) {
        for (const nodeName of WARMUP_EXTRA_NODE_NAMES) {
          const target: TransformNode | AbstractMesh | null =
            this.scene.getMeshByName(nodeName) ?? this.scene.getTransformNodeByName(nodeName);
          if (target) {
            this.warmupVmNodeStates.push({ node: target, prevEnabled: target.isEnabled(false) });
            target.setEnabled(true);
          }
        }
      }

      // Bypass frustum culling for warmup passes so 360-degree Hub/Valley/VFX/Glow shaders compile pre-reveal
      const ensureAlwaysActive = (): void => {
        for (let i = 0; i < this.warmupVmNodeStates.length; i += 1) {
          const entry = this.warmupVmNodeStates[i];
          if (entry && !entry.node.isDisposed()) {
            entry.node.setEnabled(true);
          }
        }
        for (let i = 0; i < this.scene.meshes.length; i += 1) {
          const m = this.scene.meshes[i];
          if (m && m.isVisible && m.isEnabled() && !m.alwaysSelectAsActiveMesh) {
            this.warmupAlwaysActiveMeshes.push({ mesh: m, prev: false });
            m.alwaysSelectAsActiveMesh = true;
          }
        }
      };
      ensureAlwaysActive();

      // Re-assert warmup visibility right before scene.render() so per-frame viewmodel.sync() cannot hide
      // vm-muzzle-node / vm-flame-cone / shell casings before their shaders compile during Stage 5
      if (!this.warmupBeforeRenderObs) {
        this.warmupBeforeRenderObs = this.scene.onBeforeRenderObservable.add(() => {
          if (this.shaderWarmupActive && !this.disposed) {
            ensureAlwaysActive();
          }
        });
      }
      return;
    }

    // Remove temporary warmup render hook and restore alwaysSelectAsActiveMesh & extra node enabled flags first
    if (this.warmupBeforeRenderObs) {
      this.scene.onBeforeRenderObservable.remove(this.warmupBeforeRenderObs);
      this.warmupBeforeRenderObs = null;
    }
    for (let i = 0; i < this.warmupAlwaysActiveMeshes.length; i += 1) {
      const entry = this.warmupAlwaysActiveMeshes[i];
      if (entry && !entry.mesh.isDisposed()) {
        entry.mesh.alwaysSelectAsActiveMesh = entry.prev;
      }
    }
    this.warmupAlwaysActiveMeshes.length = 0;

    for (let i = this.warmupVmNodeStates.length - 1; i >= 0; i -= 1) {
      const entry = this.warmupVmNodeStates[i];
      if (entry && !entry.node.isDisposed()) {
        entry.node.setEnabled(entry.prevEnabled);
      }
    }
    this.warmupVmNodeStates.length = 0;

    // Teardown warmup: disable every warmup-staged rig and reset caches so next sync() is clean
    for (const kind of REGULAR_ZOMBIE_KINDS) {
      for (const slot of this.zombieModelPools[kind]) {
        slot.active = false;
        slot.assignedEnemyId = null;
        slot.settledEnemyId = null;
        slot.burnEnabled = false;
        slot.burnHalo.setEnabled(false);
        slot.root.setEnabled(false);
      }
    }
    for (const slot of this.zombieSlots) {
      slot.active = false;
      slot.burnHalo.setEnabled(false);
      slot.root.setEnabled(false);
    }
    for (const ring of this.goonSlamRingSlots) {
      ring.active = false;
      ring.mesh.setEnabled(false);
    }
    this.clearThinPool(this.zombieLodBatchMesh);
    this.enemyIdToModelSlot.clear();
    this.fullCorpseEnemyIdsScratch.clear();
    this.corpseShadowCache.clear();
    this.decalPlacementCache.clear();

    this.bossRoot.setEnabled(false);
    this.bossSlamRingMesh.setEnabled(false);
    this.bossSlamDiscMesh.setEnabled(false);
    this.bossChargeLaneMesh.setEnabled(false);
    this.bossChargeLaneCacheLen = Number.NaN;
    this.lastBrakeVisualState = -1;
    for (const arc of this.bossStunArcs) {
      arc.setEnabled(false);
    }
    this.bossStunArcsVisible = false;
    this.droneRoot.setEnabled(false);
    this.droneBeamMesh.setEnabled(false);
    this.droneRepairBeamMesh.setEnabled(false);
    for (const spark of this.droneRepairSparks) {
      spark.setEnabled(false);
    }
    this.droneRepairBeamVisible = false;
    this.barricadeRoot.setEnabled(false);
    this.medicDomeRoot.setEnabled(false);
    this.disabledSmokeNode.setEnabled(false);
    for (const flame of this.hoodFlames) {
      flame.setEnabled(false);
    }
    this.hoodFireActive = false;
    this.maverickGoreVisible = false;
    this.maverickGoreRoot.setEnabled(false);
    for (const gd of this.maverickGoreDecals) {
      gd.mesh.setEnabled(false);
    }
    for (const seg of this.winchCableSegments) {
      seg.setEnabled(false);
    }
    this.winchSparkMesh.setEnabled(false);
    this.winchLockRingMesh.setEnabled(false);
    for (const spark of this.winchHookSparks) {
      spark.setEnabled(false);
    }
    this.empRingMesh.setEnabled(false);
    this.empDomeMesh.setEnabled(false);
    for (const bolt of this.empLightningBolts) {
      bolt.setEnabled(false);
    }
    this.clearThinPool(this.tireTrackMesh);
    this.tireTrackCount = 0;
    this.tireTrackCursor = 0;
    this.lastTireTrackX = Number.NaN;
    this.lastTireTrackZ = Number.NaN;
    this.turretFlashRig?.setEnabled(false);

    for (const rig of this.rangeTargetRigs) {
      if (rig.lastSparkVisible) {
        rig.lastSparkVisible = false;
        rig.sparkHalo.setEnabled(false);
      }
      if (rig.active) {
        rig.active = false;
        rig.root.setEnabled(false);
      }
    }
    for (const fort of this.fortificationRigs) {
      fort.rootEnabled = false;
      fort.holoEnabled = false;
      fort.builtEnabled = false;
      fort.lastAffordable = null;
      fort.lastFlashSec = 0;
      fort.root.setEnabled(false);
      fort.holoRoot.setEnabled(false);
      fort.holoReadyMesh.setEnabled(false);
      fort.holoLockedMesh.setEnabled(false);
      fort.builtRoot.setEnabled(false);
      if (fort.floodlightGroundRing) {
        fort.floodlightGroundEnabled = false;
        fort.floodlightGroundRing.setEnabled(false);
      }
      if (fort.turretFlashRig) {
        fort.lastTurretFlash = false;
        fort.turretFlashRig.setEnabled(false);
      }
      if (fort.damageWearVisible) {
        fort.damageWearVisible = false;
        fort.damageSmokeMesh.setEnabled(false);
        for (const spark of fort.damageSparks) {
          spark.setEnabled(false);
        }
      }
    }
    for (const rig of this.squadmateRigs) {
      rig.active = false;
      rig.root.setEnabled(false);
      if (rig.downedRingVisible) {
        rig.downedRingVisible = false;
        rig.downedRing.setEnabled(false);
      }
      if (rig.reviveBeamVisible) {
        rig.reviveBeamVisible = false;
        rig.reviveBeam.setEnabled(false);
      }
      if (rig.muzzleFlashVisible) {
        rig.muzzleFlashVisible = false;
        rig.muzzleFlashRig.setEnabled(false);
      }
    }
    for (const modelId of COMMANDO_MODEL_IDS) {
      const binding = this.commandoModelBindings.get(modelId);
      if (binding) {
        binding.enabled = false;
        binding.root.setEnabled(false);
      }
    }
    if (this.sludgeSeedRig) {
      this.sludgeSeedRig.visibleCached = false;
      this.sludgeSeedRig.root.setEnabled(false);
    }
    if (this.tacticalPingRig) {
      this.tacticalPingRig.visibleCached = false;
      this.tacticalPingRig.root.setEnabled(false);
    }

    this.activeVehicleKindCached = null;
    this.thunderModelAnchor.setEnabled(false);
    this.ambulanceModelAnchor.setEnabled(false);
    this.cabFrameVisibleCached = null;
    this.cabFrameVehicleKindCached = null;
    this.cabFrameRoot.setEnabled(false);
    this.setFallbackCabsEnabled(true);
    this.brakeLightEnabledCached = true;
    this.brakeLightRoot.setEnabled(true);
    this.ambulanceStrobeEnabledCached = true;
    this.ambulanceStrobeLeftMesh.setEnabled(true);
    this.ambulanceStrobeRightMesh.setEnabled(true);
    this.ambulanceHealRingActive = false;
    this.ambulanceHealRingMesh.setEnabled(false);
    this.clearThinPool(this.thunderFlameBatchMesh);
    this.thunderFlameActiveCount = 0;
    this.clearThinPool(this.thunderSmokeBatchMesh);
    this.thunderSmokeActiveCount = 0;
    this.clearThinPool(this.thunderEmberBatchMesh);
    this.thunderEmberActiveCount = 0;
    this.clearThinPool(this.limbGibBatchMesh);
    this.limbGibActiveCount = 0;
    for (const sk of this.skunkAuraSlots) {
      sk.active = false;
      sk.mesh.setEnabled(false);
    }
    for (const sn of this.snareTetherSlots) {
      sn.active = false;
      sn.mesh.setEnabled(false);
    }
    for (const st of this.stalkerLaserSlots) {
      st.active = false;
      st.mesh.setEnabled(false);
    }
    this.gallagherWaveActive = false;
    this.gallagherRingMesh.setEnabled(false);
    this.gallagherCoreMesh.setEnabled(false);
    this.aegisDomeVisibleCached = false;
    this.aegisDomeMesh.setEnabled(false);
    this.droneEmpRingVisibleCached = false;
    this.droneEmpRingMesh.setEnabled(false);
    for (const fc of this.fuelCanSlots) {
      fc.active = false;
      fc.root.setEnabled(false);
    }
    this.baitLureVisibleCached = false;
    this.baitLureRoot.setEnabled(false);

    this.clearThinPool(this.contactShadowBatchMesh);
    this.contactShadowActiveCount = 0;
    this.contactShadowCursor = 0;
    this.resetAllProjectilePools();
    this.clearThinPool(this.tracerBatchMesh);
    this.tracerActiveCount = 0;
    this.clearThinPool(this.tracerSparkBatchMesh);
    this.tracerSparkActiveCount = 0;
    this.clearThinPool(this.goonRimHazeBatchMesh);
    this.goonRimHazeActiveCount = 0;
    for (const exp of this.explosionSlots) {
      if (exp.lightningVisible) {
        exp.lightningVisible = false;
        for (const bolt of exp.lightningBolts) {
          bolt.setEnabled(false);
        }
      }
      if (exp.active) {
        exp.active = false;
        exp.root.setEnabled(false);
      }
    }
    this.clearThinPool(this.explosionFireBatchMesh);
    this.clearThinPool(this.explosionSmokeBatchMesh);
    this.explosionFireActiveCount = 0;
    this.explosionSmokeActiveCount = 0;
    this.resetAllBlastScorches();
    this.clearSprites();
    for (const puddle of this.acidPuddleSlots) {
      if (puddle.active) {
        puddle.active = false;
        puddle.mesh.setEnabled(false);
      }
    }
    for (const er of this.sludgeEruptionSlots) {
      if (er.active) {
        er.active = false;
        er.boilMesh.setEnabled(false);
        for (const sp of er.splashes) sp.setEnabled(false);
      }
    }
    this.clearThinPool(this.groundFireBaseMesh);
    this.clearThinPool(this.groundFireFlameMesh);
    this.clearThinPool(this.groundFireEmberMesh);
    this.groundFireActiveCount = 0;

    this.bossVisibleCached = null;
    this.droneVisibleCached = null;
    this.barricadeVisibleCached = null;
    this.medicDomeVisibleCached = null;
    this.rangeTargetsVisible = null;
    this.lastWorldRevision = -1;
  }

  private disposeZombieFallbacks(): void {
    for (const mesh of this.zombieFallbackMeshes) {
      mesh.dispose();
    }
    this.zombieFallbackMeshes.length = 0;

    for (const node of this.zombieFallbackNodes) {
      node.dispose();
    }
    this.zombieFallbackNodes.length = 0;

    this.disposeFallbackMaterials(this.zombieFallbackMaterials);
    this.zombieRoamerFallbackMats.length = 0;
    this.zombieSlots.length = 0;
  }

  private orientSegment(
    mesh: AbstractMesh,
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    thickness: number,
  ): boolean {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-3) {
      return false;
    }
    mesh.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5);
    mesh.scaling.set(thickness, len, thickness);

    const invLen = 1 / len;
    this.scratchDir.set(dx * invLen, dy * invLen, dz * invLen);
    if (this.scratchDir.y > 0.9999) {
      this.scratchQuat.set(0, 0, 0, 1);
    } else if (this.scratchDir.y < -0.9999) {
      this.scratchQuat.set(1, 0, 0, 0);
    } else {
      Quaternion.FromUnitVectorsToRef(UP_AXIS, this.scratchDir, this.scratchQuat);
    }
    if (mesh.rotationQuaternion) {
      mesh.rotationQuaternion.copyFrom(this.scratchQuat);
    }
    return true;
  }

  private writeSegmentThinInstanceMatrix(
    buf: Float32Array,
    index: number,
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    thickness: number,
  ): boolean {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-3) {
      return false;
    }
    const invLen = 1 / len;
    this.scratchDir.set(dx * invLen, dy * invLen, dz * invLen);
    if (this.scratchDir.y > 0.9999) {
      this.scratchQuat.set(0, 0, 0, 1);
    } else if (this.scratchDir.y < -0.9999) {
      this.scratchQuat.set(1, 0, 0, 0);
    } else {
      Quaternion.FromUnitVectorsToRef(UP_AXIS, this.scratchDir, this.scratchQuat);
    }
    this.writeThinInstanceMatrix(
      buf,
      index,
      thickness,
      len,
      thickness,
      this.scratchQuat,
      (x0 + x1) * 0.5,
      (y0 + y1) * 0.5,
      (z0 + z1) * 0.5,
    );
    return true;
  }

  private orientToTerrainNormal(x: number, z: number, yaw: number, targetQuat: Quaternion): void {
    sampleTerrainNormal(x, z, this.scratchNormal);
    this.scratchNormalVec.set(this.scratchNormal.x, this.scratchNormal.y, this.scratchNormal.z);
    if (this.scratchNormalVec.y > 0.9999) {
      this.scratchTiltQuat.set(0, 0, 0, 1);
    } else {
      Quaternion.FromUnitVectorsToRef(UP_AXIS, this.scratchNormalVec, this.scratchTiltQuat);
    }
    Quaternion.RotationAxisToRef(UP_AXIS, yaw, this.scratchYawQuat);
    this.scratchTiltQuat.multiplyToRef(this.scratchYawQuat, targetQuat);
  }

  private placeContactShadow(
    x: number,
    z: number,
    widthX: number,
    yOffset = 0.032,
    settledEnemyId?: number,
    depthZ = widthX,
    yaw = 0,
  ): void {
    if (this.contactShadowCursor >= MAX_CONTACT_SHADOWS) {
      return;
    }
    const idx = this.contactShadowCursor;
    this.contactShadowCursor += 1;

    if (settledEnemyId !== undefined) {
      const cached = this.corpseShadowCache.get(settledEnemyId);
      if (cached && Math.abs(cached.x - x) < 1e-3 && Math.abs(cached.z - z) < 1e-3) {
        this.contactShadowQuatScratch.set(cached.qx, cached.qy, cached.qz, cached.qw);
        this.writeThinInstanceMatrix(
          this.contactShadowMatrices,
          idx,
          widthX,
          1,
          depthZ,
          this.contactShadowQuatScratch,
          x,
          cached.groundY + yOffset,
          z,
        );
        return;
      }
    }

    const groundY = sampleTerrainHeight(x, z);
    this.orientToTerrainNormal(x, z, yaw, this.contactShadowQuatScratch);
    if (settledEnemyId !== undefined) {
      const q = this.contactShadowQuatScratch;
      this.corpseShadowCache.set(settledEnemyId, {
        x,
        z,
        groundY,
        qx: q.x,
        qy: q.y,
        qz: q.z,
        qw: q.w,
      });
    }
    this.writeThinInstanceMatrix(
      this.contactShadowMatrices,
      idx,
      widthX,
      1,
      depthZ,
      this.contactShadowQuatScratch,
      x,
      groundY + yOffset,
      z,
    );
  }

  private flushContactShadows(): void {
    const count = this.contactShadowCursor;
    if (count > 0) {
      this.contactShadowBatchMesh.thinInstanceCount = count;
      this.contactShadowBatchMesh.alwaysSelectAsActiveMesh = true;
      if (!this.contactShadowBatchMesh.isEnabled()) {
        this.contactShadowBatchMesh.setEnabled(true);
      }
      this.contactShadowBatchMesh.thinInstanceBufferUpdated("matrix");
    } else if (this.contactShadowActiveCount > 0 || this.contactShadowBatchMesh.isEnabled()) {
      this.clearThinPool(this.contactShadowBatchMesh);
    }
    this.contactShadowActiveCount = count;
  }

  private orientToVelocity(vx: number, vy: number, vz: number, targetQuat: Quaternion): void {
    const len = Math.hypot(vx, vy, vz);
    if (len <= 1e-4) {
      targetQuat.set(0, 0, 0, 1);
      return;
    }
    const inv = 1 / len;
    this.scratchVel.set(vx * inv, vy * inv, vz * inv);
    if (this.scratchVel.z > 0.9999) {
      targetQuat.set(0, 0, 0, 1);
    } else if (this.scratchVel.z < -0.9999) {
      targetQuat.set(0, 1, 0, 0);
    } else {
      Quaternion.FromUnitVectorsToRef(FORWARD_AXIS, this.scratchVel, targetQuat);
    }
  }

  /**
   * What the last frame really drew, read back from the meshes instead of from the simulation: the
   * bearing of the mounted gun around its pivot and how many boss meshes were on screen.
   */
  getDrawnProbe(): { readonly gunYaw: number | null; readonly bossMeshes: number } {
    const drawn = this.scene.getActiveMeshes();
    const kind = this.activeVehicleKindCached;
    const turret =
      kind === "thunder"
        ? (this.thunderModelTurretYaw ?? this.thunderFallbackTurretYaw)
        : kind === "ambulance"
          ? this.ambulanceModelTurretYaw
          : this.turretYawNode;
    let bossMeshes = 0;
    let gunX = 0;
    let gunZ = 0;
    for (let i = 0; i < drawn.length; i += 1) {
      const mesh = drawn.data[i];
      if (!mesh || mesh.getTotalVertices() === 0) continue;
      if (mesh.isDescendantOf(this.bossRoot)) bossMeshes += 1;
      if (turret && mesh.isDescendantOf(turret)) {
        const centre = mesh.getBoundingInfo().boundingBox.centerWorld;
        const pivot = turret.getAbsolutePosition();
        gunX += centre.x - pivot.x;
        gunZ += centre.z - pivot.z;
      }
    }
    return { gunYaw: Math.hypot(gunX, gunZ) > 0.1 ? Math.atan2(gunX, gunZ) : null, bossMeshes };
  }

  getExplosionBatchCounts(): { fire: number; smoke: number } {
    return {
      fire: this.explosionFireActiveCount,
      smoke: this.explosionSmokeActiveCount,
    };
  }

  private clearSprites(): void {
    this.gooSprites.clear();
    this.sparkSprites.clear();
    this.groundSplats.clear();
    for (const crack of this.slamCracks) {
      crack.active = false;
      crack.expId = -1;
    }
  }

  private resetAllProjectilePools(): void {
    for (let i = 0; i < this.grenadeSlots.length; i += 1) {
      const slot = this.grenadeSlots[i];
      if (!slot) continue;
      slot.assignedProjId = -1;
      slot.trailCursor = 0;
      slot.trailEmitAccum = 0;
      slot.trailAge.fill(GRENADE_TRAIL_LIFE_SEC + 1);
      if (slot.active) {
        slot.active = false;
        slot.root.setEnabled(false);
        this.releaseThrownBody(slot, i);
      }
      if (slot.groundRingMesh.isEnabled()) {
        slot.groundRingMesh.setEnabled(false);
      }
      if (slot.trailHasActive) {
        slot.trailHasActive = false;
      }
    }
    for (const slot of this.acidSpitSlots) {
      slot.assignedProjId = -1;
      slot.trailCursor = 0;
      slot.trailEmitAccum = 0;
      slot.trailAge.fill(ACID_TRAIL_LIFE_SEC + 1);
      if (slot.active) {
        slot.active = false;
        slot.root.setEnabled(false);
      }
      if (slot.trailHasActive) {
        slot.trailHasActive = false;
      }
    }
    for (const slot of this.sludgeArtillerySlots) {
      slot.assignedProjId = -1;
      slot.trailCursor = 0;
      slot.trailEmitAccum = 0;
      slot.trailAge.fill(ARTILLERY_TRAIL_LIFE_SEC + 1);
      if (slot.active) {
        slot.active = false;
        slot.root.setEnabled(false);
      }
      if (slot.trailHasActive) {
        slot.trailHasActive = false;
      }
    }
    for (const slot of this.fireballSlots) {
      slot.assignedProjId = -1;
      slot.trailCursor = 0;
      slot.trailEmitAccum = 0;
      slot.trailAge.fill(FIREBALL_TRAIL_LIFE_SEC + 1);
      if (slot.active) {
        slot.active = false;
        slot.root.setEnabled(false);
      }
      if (slot.trailHasActive) {
        slot.trailHasActive = false;
      }
    }
  }

  private resetAllBlastScorches(): void {
    this.stampedScorchExplosionIds.clear();
    this.blastScorchCursor = 0;
    for (const scorch of this.blastScorchSlots) {
      scorch.ageSec = 0;
      if (scorch.active) {
        scorch.active = false;
        scorch.mesh.setEnabled(false);
      }
    }
  }

  sync(sim: EntitiesSimState, dtSec: number): void {
    if (this.disposed || !this.initialized || this.shaderWarmupActive) {
      return;
    }

    if (sim.worldRevision !== this.lastWorldRevision) {
      this.lastWorldRevision = sim.worldRevision;
      this.bossVisibleCached = null;
      this.droneVisibleCached = null;
      this.barricadeVisibleCached = null;
      this.medicDomeVisibleCached = null;
      this.ammoBoxReadyCached = null;
      this.rangeTargetsVisible = null;
      this.activeVehicleKindCached = null;
      this.cabFrameVisibleCached = null;
      this.cabFrameVehicleKindCached = null;
      this.cabFrameRoot.setEnabled(false);
      this.setFallbackCabsEnabled(true);
      this.brakeLightEnabledCached = true;
      this.brakeLightRoot.setEnabled(true);
      this.ambulanceStrobeEnabledCached = true;
      this.ambulanceStrobeLeftMesh.setEnabled(true);
      this.ambulanceStrobeRightMesh.setEnabled(true);
      this.ambulanceHealRingActive = false;
      this.ambulanceHealRingMesh.setEnabled(false);
      for (const puff of this.thunderFlamePool) {
        puff.active = false;
      }
      this.thunderFlameCursor = 0;
      this.thunderFlameEmitAccum = 0;
      this.thunderFlameActiveCount = 0;
      this.clearThinPool(this.thunderFlameBatchMesh);
      this.thunderSmokeActiveCount = 0;
      this.clearThinPool(this.thunderSmokeBatchMesh);
      this.thunderEmberActiveCount = 0;
      this.clearThinPool(this.thunderEmberBatchMesh);
      for (const gib of this.limbGibPool) {
        gib.active = false;
      }
      this.limbGibCursor = 0;
      this.limbGibActiveCount = 0;
      this.gibSpawnedBurstIds.clear();
      this.clearThinPool(this.limbGibBatchMesh);
      this.gallagherWaveActive = false;
      this.gallagherWaveElapsedSec = 0;
      this.triggeredGallagherExpIds.clear();
      this.gallagherRingMesh.setEnabled(false);
      this.gallagherCoreMesh.setEnabled(false);
      this.aegisDomeVisibleCached = false;
      this.aegisDomeMesh.setEnabled(false);
      this.droneEmpRingVisibleCached = false;
      this.droneEmpRingMesh.setEnabled(false);
      for (const sk of this.skunkAuraSlots) {
        if (sk.active) {
          sk.active = false;
          sk.mesh.setEnabled(false);
        }
      }
      for (const sn of this.snareTetherSlots) {
        if (sn.active) {
          sn.active = false;
          sn.mesh.setEnabled(false);
        }
      }
      for (const st of this.stalkerLaserSlots) {
        if (st.active) {
          st.active = false;
          st.mesh.setEnabled(false);
        }
      }
      for (const fc of this.fuelCanSlots) {
        if (fc.active) {
          fc.active = false;
          fc.root.setEnabled(false);
        }
      }
      this.baitLureVisibleCached = false;
      this.baitLureRoot.setEnabled(false);
      this.lastRevActive = false;
      this.lastBrakeVisualState = -1;
      this.bossChargeLaneCacheLen = Number.NaN;
      this.tireTrackCursor = 0;
      this.lastTireTrackX = Number.NaN;
      this.lastTireTrackZ = Number.NaN;
      this.enemyIdToModelSlot.clear();
      this.fullCorpseEnemyIdsScratch.clear();
      this.clearThinPool(this.zombieLodBatchMesh);
      this.clearThinPool(this.corpseLodBatchMesh);
      this.clearThinPool(this.tracerBatchMesh);
      this.tracerActiveCount = 0;
      this.corpseShadowCache.clear();
      this.decalPlacementCache.clear();
      this.headlightConeMat.alpha = HEADLIGHT_BASE_ALPHA;
      this.headlightConesNode.scaling.set(1, 1, 1);
      if (this.maverickGoreVisible) {
        this.maverickGoreVisible = false;
        this.maverickGoreRoot.setEnabled(false);
      }
      if (this.bossSlamRingMesh.isEnabled()) {
        this.bossSlamRingMesh.setEnabled(false);
      }
      if (this.bossSlamDiscMesh.isEnabled()) {
        this.bossSlamDiscMesh.setEnabled(false);
      }
      if (this.bossChargeLaneMesh.isEnabled()) {
        this.bossChargeLaneMesh.setEnabled(false);
      }
      if (this.bossStunArcsVisible) {
        this.bossStunArcsVisible = false;
        for (const arc of this.bossStunArcs) {
          arc.setEnabled(false);
        }
      }
      if (this.droneRepairBeamVisible) {
        this.droneRepairBeamVisible = false;
        this.droneRepairBeamMesh.setEnabled(false);
        for (const spark of this.droneRepairSparks) {
          spark.setEnabled(false);
        }
      }
      if (this.hoodFireActive) {
        this.hoodFireActive = false;
        for (const flame of this.hoodFlames) {
          flame.setEnabled(false);
        }
      }
      this.clearThinPool(this.tireTrackMesh);
      this.tireTrackCount = 0;
      for (const er of this.sludgeEruptionSlots) {
        if (er.active) {
          er.active = false;
          er.boilMesh.setEnabled(false);
          for (const sp of er.splashes) sp.setEnabled(false);
        }
      }
      this.clearThinPool(this.groundFireBaseMesh);
      this.clearThinPool(this.groundFireFlameMesh);
      this.clearThinPool(this.groundFireEmberMesh);
      this.groundFireActiveCount = 0;
      for (const slot of this.zombieSlots) {
        if (slot.active) {
          slot.active = false;
          slot.root.setEnabled(false);
        }
      }
      this.lastTurretCooldownSec = 0;
      this.turretBarrelSide = 1;
      this.turretFlashRig?.setEnabled(false);

      for (const kind of REGULAR_ZOMBIE_KINDS) {
        for (const slot of this.zombieModelPools[kind]) {
          slot.assignedEnemyId = null;
          slot.settledEnemyId = null;
          slot.prevWalkPhase = 0;
          slot.walkHoldSec = 0;
          slot.lastPosX = 0;
          slot.lastPosZ = 0;
          slot.posInitialized = false;
          slot.root.scaling.setAll(1);
          stopSkeletalAnim(slot.skeletal);
          if (slot.active) {
            slot.active = false;
            slot.root.setEnabled(false);
          }
        }
      }
      stopSkeletalAnim(this.bossSkeletal);
      this.bossPrevWalkPhase = 0;
      this.bossWalkHoldSec = 0;
      this.bossLastPosX = 0;
      this.bossLastPosZ = 0;
      this.bossPosInitialized = false;
      for (const rig of this.squadmateRigs) {
        rig.prevWalkPhase = 0;
        rig.attackAnimHoldSec = 0;
        rig.walkHoldSec = 0;
        rig.lastPosX = 0;
        rig.lastPosZ = 0;
        rig.posInitialized = false;
      }
      for (const binding of this.commandoModelBindings.values()) {
        stopSkeletalAnim(binding.skeletal);
      }
      this.clearThinPool(this.contactShadowBatchMesh);
      this.contactShadowActiveCount = 0;
      this.contactShadowCursor = 0;
      this.clearThinPool(this.tracerSparkBatchMesh);
      this.tracerSparkActiveCount = 0;
      this.clearThinPool(this.goonRimHazeBatchMesh);
      this.goonRimHazeActiveCount = 0;
      this.resetAllProjectilePools();
      this.clearSprites();
      for (const puddle of this.acidPuddleSlots) {
        if (puddle.active) {
          puddle.active = false;
          puddle.mesh.setEnabled(false);
        }
      }
      for (const expSlot of this.explosionSlots) {
        if (expSlot.active) {
          expSlot.active = false;
          expSlot.root.setEnabled(false);
        }
      }
      this.clearThinPool(this.explosionFireBatchMesh);
      this.clearThinPool(this.explosionSmokeBatchMesh);
      this.explosionFireActiveCount = 0;
      this.explosionSmokeActiveCount = 0;
      for (const ring of this.goonSlamRingSlots) {
        if (ring.active) {
          ring.active = false;
          ring.mesh.setEnabled(false);
        }
      }
      this.resetAllBlastScorches();
      for (const rig of this.rangeTargetRigs) {
        if (rig.lastSparkVisible) {
          rig.lastSparkVisible = false;
          rig.sparkHalo.setEnabled(false);
        }
      }
      for (const fort of this.fortificationRigs) {
        fort.lastAffordable = null;
        fort.lastFlashSec = 0;
        if (fort.lastTurretFlash && fort.turretFlashRig) {
          fort.lastTurretFlash = false;
          fort.turretFlashRig.setEnabled(false);
        }
        if (fort.damageWearVisible) {
          fort.damageWearVisible = false;
          fort.damageSmokeMesh.setEnabled(false);
          for (const spark of fort.damageSparks) {
            spark.setEnabled(false);
          }
        }
        fort.builtRoot.rotation.z = 0;
        if (fort.wreckageEnabled) {
          fort.wreckageEnabled = false;
          fort.wreckageRoot.setEnabled(false);
        }
      }
      if (this.sludgeSeedRig) {
        this.sludgeSeedRig.visibleCached = null;
      }
      if (this.tacticalPingRig) {
        this.tacticalPingRig.visibleCached = null;
      }
    }

    const t = sim.visualTimeSec;
    const safeDt = Number.isFinite(dtSec) ? Math.max(0, Math.min(0.1, dtSec)) : 0;

    // Advance 4×4 fire flipbook UV cell for burning zombies & ground fire patches at 16 fps (zero allocs!)
    if (this.fireFlipbookTex) {
      const cell = Math.floor(t * 16) & 15;
      if (cell !== this.lastFireFlipbookCell) {
        this.lastFireFlipbookCell = cell;
        const col = cell & 3;
        const row = cell >> 2;
        this.fireFlipbookTex.uOffset = col * 0.25;
        this.fireFlipbookTex.vOffset = (3 - row) * 0.25;
      }
    }

    this.contactShadowCursor = 0;
    this.beginSprites();
    this.syncMaverick(sim, safeDt, t);
    this.syncEnemiesAndBoss(sim, safeDt, t);
    this.syncSquadmates(sim, safeDt, t);
    this.flushContactShadows();
    this.syncSludgeSeed(sim, t);
    this.syncTacticalPing(sim, t);
    this.syncFuelCans(sim, t);
    this.syncBaitLure(sim, t);
    this.syncDrone(sim, t);
    this.syncBarricade(sim, t);
    this.syncMedicHealDome(sim, t);
    this.syncRangeTargets(sim, t);
    this.syncFortifications(sim, t);
    this.syncProjectiles(sim, safeDt, t);
    this.syncTracers(sim);
    this.syncExplosions(sim, safeDt);
    this.syncBloodBursts(sim);
    this.syncBloodDecals(sim);
    this.syncAcidPuddles(sim, t);
    this.syncSludgeEruptions(sim, t);
    this.syncGroundFirePatches(sim, t);
    this.syncBulletImpacts(sim);
    this.stepAndUploadFlyingGibs(safeDt);
    this.syncGallagherShockwave(safeDt, t);
    this.commitSprites();
  }

  private setFallbackCabsEnabled(enabled: boolean): void {
    if (this.maverickFallbackCabMesh) {
      this.maverickFallbackCabMesh.setEnabled(enabled);
    }
    if (this.thunderFallbackCabMesh) {
      this.thunderFallbackCabMesh.setEnabled(enabled);
    }
    if (this.ambulanceFallbackCabMesh) {
      this.ambulanceFallbackCabMesh.setEnabled(enabled);
    }
  }

  private syncMaverick(sim: EntitiesSimState, dtSec: number, t: number): void {
    const v = sim.vehicle;
    const vehKind: VehicleKind = v.kind;
    this.vehicleLivery.setLivery(sim.personalization.vehicleLivery);
    if (this.activeVehicleKindCached !== vehKind) {
      this.activeVehicleKindCached = vehKind;
      this.maverickModelAnchor.setEnabled(vehKind === "maverick");
      this.turretYawNode.setEnabled(vehKind === "maverick");
      this.thunderModelAnchor.setEnabled(vehKind === "thunder");
      this.ambulanceModelAnchor.setEnabled(vehKind === "ambulance");
    }

    const showCabFrame = this.vehicleCameraMode === "cab" && sim.player.inVehicle;
    if (this.cabFrameVisibleCached !== showCabFrame) {
      this.cabFrameVisibleCached = showCabFrame;
      this.cabFrameRoot.setEnabled(showCabFrame);
      this.setFallbackCabsEnabled(!showCabFrame);
      for (const shell of Object.values(this.vehicleShellMeshes)) {
        for (const mesh of shell) mesh.isVisible = !showCabFrame;
      }
    }
    if (showCabFrame && this.cabFrameVehicleKindCached !== vehKind) {
      this.cabFrameVehicleKindCached = vehKind;
      const eye = VEHICLE_CAB_EYE_OFFSETS[vehKind];
      this.cabFrameRoot.position.set(eye.x, eye.y, eye.z);
    }
    if (showCabFrame && this.cabSteeringWheel?.rotationQuaternion) {
      // Blender's column axis (Z) is the exported node's Y; mirrored like every yaw inside a GLB
      Quaternion.RotationAxisToRef(
        Vector3.UpReadOnly,
        -v.steerAngle * CAB_WHEEL_TURNS_PER_STEER,
        this.cabWheelTurn,
      );
      this.cabWheelRest.multiplyToRef(this.cabWheelTurn, this.cabSteeringWheel.rotationQuaternion);
    }

    const mudSink = v.mudDepth * 0.14;
    this.maverickRoot.position.set(v.x, v.y - mudSink, v.z);
    this.maverickRoot.rotation.y = v.yaw;

    // Grounded soft radial undercarriage contact shadow beneath active Maverick / Thunder / Ambulance
    const shadowW = vehKind === "thunder" ? 3.4 : vehKind === "ambulance" ? 3.3 : 3.15;
    const shadowL = vehKind === "ambulance" ? 6.4 : vehKind === "thunder" ? 6.0 : 5.5;
    this.placeContactShadow(v.x, v.z, shadowW, 0.032, undefined, shadowL, v.yaw);

    // Maverick horn air-blast chassis rumble & pulsing headlight cones
    const hornPulseSec = v.hornCooldownSec > 0.55 ? v.hornCooldownSec - 0.55 : 0;
    const revActive = hornPulseSec > 0;
    if (revActive) {
      const revEnv = Math.min(1, hornPulseSec / 0.45) * (0.65 + 0.35 * Math.sin(t * 36));
      const pitchShake = Math.cos(t * 34) * 0.008 * revEnv;
      const rollShake = Math.sin(t * 48) * 0.016 * revEnv;
      this.maverickChassis.rotation.set(v.pitchTilt + pitchShake, 0, v.rollTilt + rollShake);
      this.headlightConeMat.alpha = HEADLIGHT_BASE_ALPHA + revEnv * 0.055;
      const coneScale = 1 + revEnv * 0.12;
      this.headlightConesNode.scaling.set(coneScale, coneScale, 1 + revEnv * 0.18);
      this.lastRevActive = true;
    } else {
      this.maverickChassis.rotation.set(v.pitchTilt, 0, v.rollTilt);
      if (this.lastRevActive) {
        this.lastRevActive = false;
        this.headlightConeMat.alpha = HEADLIGHT_BASE_ALPHA;
        this.headlightConesNode.scaling.set(1, 1, 1);
      }
    }

    // 4x4 wheel roll & front axle steering across ALL 3 vehicles (Maverick, Thunder, Ambulance):
    // glTF __root__ X-reflection negates .glb steer yaw; R_x roll sign is unchanged (+spinRad rolls forward)
    const spinRad = v.wheelSpin * 1.32;
    const steerRad = v.steerAngle;
    this.lastVehicleWheelSpinRad = spinRad;
    this.lastVehicleWheelSteerRad = steerRad;
    const vehicleUsingModel =
      vehKind === "thunder"
        ? this.thunderUsingModel
        : vehKind === "ambulance"
          ? this.ambulanceUsingModel
          : this.maverickUsingModel;
    const activeWheelRig = vehicleUsingModel
      ? this.vehicleWheelRigs[vehKind]
      : this.vehicleFallbackWheelRigs[vehKind];
    const appliedSteerRad = vehicleUsingModel ? -steerRad : steerRad;
    for (let i = 0; i < activeWheelRig.steerPivots.length; i += 1) {
      const pivot = activeWheelRig.steerPivots[i];
      if (pivot) {
        pivot.rotation.y = appliedSteerRad;
      }
    }
    for (let i = 0; i < activeWheelRig.spinNodes.length; i += 1) {
      const wheel = activeWheelRig.spinNodes[i];
      if (wheel) {
        wheel.rotation.x = spinRad;
      }
    }

    // Roof HMG turret (Maverick) or rear-bed Flamethrower turret (Thunder) + Ambulance strobes & Heal Pulse
    const relTurretYaw = v.turretAimYaw - v.yaw;
    this.turretYawNode.rotation.y = relTurretYaw;
    this.turretPitchNode.rotation.x = v.turretAimPitch;
    if (vehKind === "thunder") {
      if (this.thunderUsingModel) {
        if (this.thunderModelTurretYaw) {
          this.thunderModelTurretYaw.rotation.y = -relTurretYaw;
        }
        if (this.thunderModelTurretPitch) {
          this.thunderModelTurretPitch.rotation.x = v.turretAimPitch;
        }
      } else {
        if (this.thunderFallbackTurretYaw) {
          this.thunderFallbackTurretYaw.rotation.y = relTurretYaw;
        }
        if (this.thunderFallbackTurretPitch) {
          this.thunderFallbackTurretPitch.rotation.x = v.turretAimPitch;
        }
      }
    } else if (vehKind === "ambulance") {
      if (this.ambulanceModelTurretYaw) {
        this.ambulanceModelTurretYaw.rotation.y = -relTurretYaw;
      }
      if (this.ambulanceModelTurretPitch) {
        this.ambulanceModelTurretPitch.rotation.x = v.turretAimPitch;
      }
      const showStrobes = v.disabledSec <= 0;
      if (this.ambulanceStrobeEnabledCached !== showStrobes) {
        this.ambulanceStrobeEnabledCached = showStrobes;
        this.ambulanceStrobeLeftMesh.setEnabled(showStrobes);
        this.ambulanceStrobeRightMesh.setEnabled(showStrobes);
      }
      if (showStrobes) {
        const strobePhase = Math.sin(t * 22);
        const redHot = strobePhase >= 0;
        this.ambulanceStrobeRedMat.alpha = redHot ? 0.92 : 0.22;
        this.ambulanceStrobeBlueMat.alpha = redHot ? 0.22 : 0.92;
        const rs = redHot ? 1.18 : 0.62;
        const bs = redHot ? 0.62 : 1.18;
        this.ambulanceStrobeLeftMesh.scaling.set(rs, rs, rs);
        this.ambulanceStrobeRightMesh.scaling.set(bs, bs, bs);
      }
    }

    // Thunder rear-bed ThinInstance flame jet emission & step
    this.syncThunderFlameJet(v, vehKind, dtSec, t);

    // Ambulance #274 expanding golden-emerald Healing Pulse ring
    const ambHealActive = vehKind === "ambulance" && (v.healAuraSec > 0 || v.empFlashSec > 0);
    if (this.ambulanceHealRingActive !== ambHealActive) {
      this.ambulanceHealRingActive = ambHealActive;
      this.ambulanceHealRingMesh.setEnabled(ambHealActive);
    }
    if (ambHealActive) {
      const auraP =
        v.empFlashSec > 0 ? Math.max(0, Math.min(1, 1 - v.empFlashSec / 0.65)) : (t * 0.85) % 1;
      const groundY = sampleTerrainHeight(v.x, v.z);
      const ringR = 2.4 + auraP * 9.8;
      this.ambulanceHealRingMesh.position.set(v.x, groundY + 0.14, v.z);
      this.ambulanceHealRingMesh.scaling.set(ringR, 1, ringR);
      if (this.ambulanceHealRingMesh.rotationQuaternion) {
        this.orientToTerrainNormal(
          v.x,
          v.z,
          t * 0.6,
          this.ambulanceHealRingMesh.rotationQuaternion,
        );
      }
      Color3.LerpToRef(
        this.ammoBoxReadyColor,
        MEDIC_GOLD_RIM_COLOR,
        0.35 + 0.35 * Math.sin(t * 8),
        this.ambulanceHealRingMat.emissiveColor,
      );
      this.ambulanceHealRingMat.alpha = Math.max(0.08, (1 - auraP * 0.72) * 0.78);
    }
    const recoilL = Math.max(0, Math.min(1, v.turretRecoilLeft));
    const recoilR = Math.max(0, Math.min(1, v.turretRecoilRight));
    if (this.turretUsingModel) {
      if (this.turretModelPitch) {
        this.turretModelPitch.rotation.x = v.turretAimPitch;
      }
      if (this.turretModelBarrelL) {
        this.turretModelBarrelL.position.z = this.turretModelBarrelLBaseZ - recoilL * 0.14;
      }
      if (this.turretModelBarrelR) {
        this.turretModelBarrelR.position.z = this.turretModelBarrelRBaseZ - recoilR * 0.14;
      }
    } else {
      if (this.turretBarrelLeft) {
        this.turretBarrelLeft.position.z = MAVERICK_BARREL_BASE_Z - recoilL * 0.14;
      }
      if (this.turretBarrelRight) {
        this.turretBarrelRight.position.z = MAVERICK_BARREL_BASE_Z - recoilR * 0.14;
      }
    }

    const turretFiring = vehKind !== "thunder" && v.turretCooldownSec > 0.045;
    const shotTriggered = v.turretCooldownSec > this.lastTurretCooldownSec + 0.01;
    this.lastTurretCooldownSec = v.turretCooldownSec;
    if (shotTriggered) {
      this.turretBarrelSide = -this.turretBarrelSide;
      this.turretFlashRoll = (this.turretFlashRoll + GOLDEN_ANGLE_RAD) % (Math.PI * 2);
    }
    if (this.turretFlashRig) {
      if (this.turretFlashRig.isEnabled() !== turretFiring) {
        this.turretFlashRig.setEnabled(turretFiring);
      }
      this.maverickTurretMuzzle.position.set(
        this.turretBarrelSide * 0.08,
        0.04,
        this.turretUsingModel ? 1.5 : 1.58,
      );
      if (turretFiring) {
        // The rig follows whichever roof gun this vehicle carries
        const muzzle =
          vehKind === "ambulance" && this.ambulanceModelMuzzle
            ? this.ambulanceModelMuzzle
            : this.maverickTurretMuzzle;
        const muzzleWorld = muzzle.computeWorldMatrix(true);
        const flashRoot = this.turretFlashRig.root;
        muzzleWorld.getTranslationToRef(flashRoot.position);
        flashRoot.rotation.set(v.turretAimPitch, v.turretAimYaw, 0);
        const pulse = 0.88 + Math.abs(Math.sin(t * 72 + this.turretFlashRoll)) * 0.28;
        const lengthScale = 1.15 + Math.abs(Math.cos(t * 58 + this.turretFlashRoll)) * 0.3;
        this.turretFlashRig.updatePulse(pulse, this.turretFlashRoll, lengthScale, 1.35, 0.9);
      }
    }

    // Tailgate supply crate recessed status LED (emerald ready vs muted amber recharging)
    const ammoReady = v.ammoBoxCooldownSec <= 0;
    if (this.ammoBoxReadyCached !== ammoReady) {
      this.ammoBoxReadyCached = ammoReady;
      this.ammoBoxBeaconMat.emissiveColor.copyFrom(
        ammoReady ? this.ammoBoxReadyColor : this.ammoBoxCooldownColor,
      );
      this.ammoBoxBeaconMat.alpha = ammoReady ? 0.85 : 0.38;
    }
    if (ammoReady) {
      const pulse = 0.94 + Math.sin(t * 4.5) * 0.08;
      this.ammoBoxBeaconMesh.scaling.set(pulse, 1, 1);
    } else {
      this.ammoBoxBeaconMesh.scaling.set(0.85, 0.7, 1);
    }

    // Headlight volumetric cones, crimson brake-light fog bloom & progressive engine smoke/hood flames
    const disabled = v.disabledSec > 0;
    if (this.headlightConesNode.isEnabled() === disabled) {
      this.headlightConesNode.setEnabled(!disabled);
    }

    const showBrakeLights = !disabled && vehKind === "maverick";
    if (this.brakeLightEnabledCached !== showBrakeLights) {
      this.brakeLightEnabledCached = showBrakeLights;
      this.brakeLightRoot.setEnabled(showBrakeLights);
    }

    const nextBrakeState: 0 | 1 | 2 = !showBrakeLights ? 2 : v.braking ? 1 : 0;
    if (nextBrakeState === 1) {
      this.lastBrakeVisualState = 1;
      this.brakeBloomMat.alpha = 0.78 + Math.sin(t * 18) * 0.06;
      const bs = 1.38 + Math.sin(t * 14) * 0.08;
      for (let i = 0; i < this.brakeBloomMeshes.length; i += 1) {
        this.brakeBloomMeshes[i]?.scaling.set(bs, bs, bs);
      }
    } else if (nextBrakeState !== this.lastBrakeVisualState) {
      this.lastBrakeVisualState = nextBrakeState;
      const isDisabled = nextBrakeState === 2;
      this.brakeBloomMat.alpha = isDisabled ? 0.06 : 0.22;
      const bs = isDisabled ? 0.3 : 0.55;
      for (let i = 0; i < this.brakeBloomMeshes.length; i += 1) {
        this.brakeBloomMeshes[i]?.scaling.set(bs, bs, bs);
      }
    }

    const hpRatio = v.maxArmor > 0 ? v.armor / v.maxArmor : 1;
    const showSmoke = disabled || hpRatio < 0.55;
    const showHoodFire = disabled || hpRatio < 0.25;
    if (this.disabledSmokeNode.isEnabled() !== showSmoke) {
      this.disabledSmokeNode.setEnabled(showSmoke);
    }
    if (showSmoke) {
      const activePuffs = showHoodFire ? this.smokePuffs.length : 3;
      const intensity = disabled ? 1.0 : Math.min(1, (0.55 - hpRatio) / 0.45);
      for (let i = 0; i < this.smokePuffs.length; i += 1) {
        const puff = this.smokePuffs[i];
        if (!puff) continue;
        const on = i < activePuffs;
        if (puff.isEnabled() !== on) {
          puff.setEnabled(on);
        }
        if (!on) continue;
        const phase = (t * (1.1 + intensity * 0.55) + i / activePuffs) % 1;
        const swayX = Math.sin(t * 2.8 + i * 1.9) * (0.18 + phase * 0.55);
        const driftZ = 1.48 - phase * (0.25 + Math.abs(v.speed) * 0.06);
        puff.position.set(swayX, 1.48 + phase * (2.2 + intensity * 1.2), driftZ);
        const s = (0.52 + phase * 1.45) * (0.7 + intensity * 0.45);
        puff.scaling.set(s, s, s);
      }
    }
    if (this.hoodFireActive !== showHoodFire) {
      this.hoodFireActive = showHoodFire;
      for (const flame of this.hoodFlames) {
        flame.setEnabled(showHoodFire);
      }
    }
    if (showHoodFire) {
      for (let i = 0; i < this.hoodFlames.length; i += 1) {
        const flame = this.hoodFlames[i];
        if (!flame) continue;
        const side = i === 0 ? -0.32 : 0.34;
        const flick = 0.85 + Math.sin(t * 24 + i * 2.7) * 0.24;
        flame.position.set(
          side + Math.sin(t * 14 + i) * 0.08,
          1.56 + Math.abs(Math.cos(t * 19 + i)) * 0.18,
          1.42 + (i === 0 ? 0.14 : -0.1),
        );
        flame.scaling.set(0.72 * flick, 1.05 * flick, 0.72 * flick);
      }
    }

    // Persistent terrain-aligned dual mud tire-rut tracks stamped behind rear axle (1 ThinInstance draw call!)
    if (!disabled && (v.mudDepth > 0.08 || Math.abs(v.speed) > 1.8)) {
      const rearX = v.x - Math.sin(v.yaw) * 1.48;
      const rearZ = v.z - Math.cos(v.yaw) * 1.48;
      if (Number.isNaN(this.lastTireTrackX)) {
        this.lastTireTrackX = rearX;
        this.lastTireTrackZ = rearZ;
      } else {
        const moveDist = Math.hypot(rearX - this.lastTireTrackX, rearZ - this.lastTireTrackZ);
        if (moveDist >= 0.85) {
          this.lastTireTrackX = rearX;
          this.lastTireTrackZ = rearZ;
          const idx = this.tireTrackCursor;
          this.tireTrackCursor = (idx + 1) % MAX_TIRE_TRACKS;
          if (this.tireTrackCount < MAX_TIRE_TRACKS) {
            this.tireTrackCount += 1;
          }
          const gY = sampleTerrainHeight(rearX, rearZ);
          const surfaceWaterY = this.sampleSurfaceWaterY(rearX, rearZ);
          const overWater = gY < surfaceWaterY;
          const trackY = Math.max(gY, surfaceWaterY) + 0.055 + (idx % 6) * 0.001;
          const depthBoost = 0.95 + v.mudDepth * 0.18;
          const lenScale = Math.max(0.9, Math.min(1.45, moveDist / 0.95));
          if (overWater) {
            Quaternion.RotationYawPitchRollToRef(v.yaw, 0, 0, this.thinRotScratch);
          } else {
            this.orientToTerrainNormal(rearX, rearZ, v.yaw, this.thinRotScratch);
          }
          this.writeThinInstanceMatrix(
            this.tireTrackMatrices,
            idx,
            depthBoost,
            1,
            lenScale,
            this.thinRotScratch,
            rearX,
            trackY,
            rearZ,
          );
          this.tireTrackMesh.thinInstanceCount = this.tireTrackCount;
          this.tireTrackMesh.alwaysSelectAsActiveMesh = true;
          if (!this.tireTrackMesh.isEnabled()) {
            this.tireTrackMesh.setEnabled(true);
          }
          this.tireTrackMesh.thinInstanceBufferUpdated("matrix");
        }
      }
    }

    this.pushWheelSpray(v, t, mudSink, disabled);

    // Multi-segment catenary dark braided steel winch cable (0.032m) + yellow anchor lock ring + tension sparks
    if (v.winchActive) {
      const bx = v.x + Math.sin(v.yaw) * 2.52;
      const by = v.y + 0.82 - mudSink;
      const bz = v.z + Math.cos(v.yaw) * 2.52;
      const tx = v.winchTargetX;
      const ty = v.winchTargetY;
      const tz = v.winchTargetZ;
      const totalLen = Math.hypot(tx - bx, ty - by, tz - bz);
      const tension = Math.min(1, Math.abs(v.speed) / 4.2 + (v.winchPullingGate ? 0.72 : 0.25));
      const sagAmp = Math.max(0.03, (0.34 - tension * 0.26) * Math.min(1.2, totalLen / 14));
      const segCount = this.winchCableSegments.length;
      for (let s = 0; s < segCount; s += 1) {
        const seg = this.winchCableSegments[s];
        if (!seg) continue;
        const u0 = s / segCount;
        const u1 = (s + 1) / segCount;
        const sag0 = 4 * u0 * (1 - u0) * sagAmp;
        const sag1 = 4 * u1 * (1 - u1) * sagAmp;
        const vib0 = s > 0 && s < segCount ? Math.sin(t * 46 + s * 1.7) * 0.012 * tension : 0;
        const vib1 =
          s + 1 > 0 && s + 1 < segCount ? Math.sin(t * 46 + (s + 1) * 1.7) * 0.012 * tension : 0;
        const x0 = bx + (tx - bx) * u0;
        const y0 = by + (ty - by) * u0 - sag0 + vib0;
        const z0 = bz + (tz - bz) * u0;
        const x1 = bx + (tx - bx) * u1;
        const y1 = by + (ty - by) * u1 - sag1 + vib1;
        const z1 = bz + (tz - bz) * u1;
        const ok = this.orientSegment(seg, x0, y0, z0, x1, y1, z1, 0.032);
        if (seg.isEnabled() !== ok) {
          seg.setEnabled(ok);
        }
      }

      if (!this.winchSparkMesh.isEnabled()) {
        this.winchSparkMesh.setEnabled(true);
      }
      this.winchSparkMesh.position.set(tx, ty, tz);
      const sp = 0.75 + Math.sin(t * 32) * 0.35;
      this.winchSparkMesh.scaling.set(sp, sp, sp);

      if (!this.winchLockRingMesh.isEnabled()) {
        this.winchLockRingMesh.setEnabled(true);
      }
      this.winchLockRingMesh.position.set(tx, ty, tz);
      const lockPulse = 0.9 + Math.sin(t * 10) * 0.16;
      this.winchLockRingMesh.scaling.set(lockPulse, lockPulse, lockPulse);

      for (let s = 0; s < this.winchHookSparks.length; s += 1) {
        const spark = this.winchHookSparks[s];
        if (!spark) continue;
        if (!spark.isEnabled()) {
          spark.setEnabled(true);
        }
        const atFairlead = s === 2;
        const ox = atFairlead ? bx : tx;
        const oy = atFairlead ? by : ty;
        const oz = atFairlead ? bz : tz;
        const phase = (t * 6.5 + s * 0.37) % 1;
        const ang = t * 14 + s * 2.2;
        const sx = ox + Math.cos(ang) * (0.12 + phase * 0.45);
        const sy = oy + 0.18 * phase - 0.35 * phase * phase;
        const sz = oz + Math.sin(ang) * (0.12 + phase * 0.45);
        this.orientSegment(spark, ox, oy, oz, sx, sy, sz, 0.065 * (1 - phase * 0.5));
      }
    } else {
      for (const seg of this.winchCableSegments) {
        if (seg.isEnabled()) seg.setEnabled(false);
      }
      if (this.winchSparkMesh.isEnabled()) this.winchSparkMesh.setEnabled(false);
      if (this.winchLockRingMesh.isEnabled()) this.winchLockRingMesh.setEnabled(false);
      for (const spark of this.winchHookSparks) {
        if (spark.isEnabled()) spark.setEnabled(false);
      }
    }

    // Expanding cyan EMP dome (Maverick) or fiery orange-gold Afterburner Flame Ring (Thunder)
    const thunderFlameRing = vehKind === "thunder" && (v.empFlashSec > 0 || v.boostSec > 0);
    const empActive = (vehKind === "maverick" && v.empFlashSec > 0) || thunderFlameRing;
    if (this.empRingMesh.isEnabled() !== empActive) {
      this.empRingMesh.setEnabled(empActive);
    }
    if (this.empDomeMesh.isEnabled() !== empActive) {
      this.empDomeMesh.setEnabled(empActive);
    }
    if (empActive) {
      const ringColor = thunderFlameRing ? THUNDER_FLAME_RING_COLOR : EMP_CYAN_COLOR;
      this.empRingMat.emissiveColor.copyFrom(ringColor);
      this.empDomeMat.emissiveColor.copyFrom(ringColor);
      const progress =
        v.empFlashSec > 0 ? Math.max(0, Math.min(1, 1 - v.empFlashSec / 0.65)) : (t * 1.8) % 1;
      const groundY = sampleTerrainHeight(v.x, v.z);
      const radius = 1.6 + progress * 12.2;
      this.empRingMesh.position.set(v.x, groundY + 0.85, v.z);
      this.empRingMesh.scaling.set(radius, 1.5, radius);
      this.empRingMat.alpha = Math.max(0.05, (1 - progress) * 0.9);

      const domeRadius = 1.8 + progress * 10.6;
      this.empDomeMesh.position.set(v.x, groundY + 0.15, v.z);
      this.empDomeMesh.scaling.set(domeRadius, domeRadius * 0.62, domeRadius);
      this.empDomeMat.alpha = Math.max(0.02, (1 - progress) * 0.3);

      const boltOriginY = v.y + 1.55 - mudSink;
      const reach = 2.6 + progress * 9.4;
      for (let b = 0; b < this.empLightningBolts.length; b += 1) {
        const bolt = this.empLightningBolts[b];
        if (!bolt) continue;
        if (!bolt.isEnabled()) {
          bolt.setEnabled(true);
        }
        const baseAng = (b / this.empLightningBolts.length) * Math.PI * 2;
        const jitterAng = Math.sin(t * 48 + b * 3.1) * 0.24;
        const ang = baseAng + jitterAng;
        const endR = reach * (0.78 + ((b * 37) % 30) * 0.01);
        const endX = v.x + Math.cos(ang) * endR;
        const endZ = v.z + Math.sin(ang) * endR;
        const endY =
          sampleTerrainHeight(endX, endZ) + 0.4 + Math.abs(Math.sin(t * 36 + b * 1.9)) * 2.2;
        this.orientSegment(
          bolt,
          v.x,
          boltOriginY,
          v.z,
          endX,
          endY,
          endZ,
          (1.25 - progress * 0.55) * 1.35,
        );
      }
    } else {
      for (const bolt of this.empLightningBolts) {
        if (bolt.isEnabled()) bolt.setEnabled(false);
      }
    }

    // Progressive bullbar & hood roadkill gore splatter buildup
    const goreLevel = Math.max(0, Math.min(1, v.hoodGoreLevel));
    const showGore = goreLevel > 0.05;
    if (this.maverickGoreVisible !== showGore) {
      this.maverickGoreVisible = showGore;
      this.maverickGoreRoot.setEnabled(showGore);
    }
    if (showGore) {
      const normalized = (goreLevel - 0.05) / 0.95;
      this.maverickGoreMat.alpha = 0.28 + normalized * 0.66;
      for (let i = 0; i < this.maverickGoreDecals.length; i += 1) {
        const decal = this.maverickGoreDecals[i];
        if (!decal) continue;
        const visible = goreLevel >= decal.threshold;
        if (decal.mesh.isEnabled() !== visible) {
          decal.mesh.setEnabled(visible);
        }
        if (visible) {
          const localT = Math.min(1, (goreLevel - decal.threshold) / (1 - decal.threshold + 0.01));
          const s = 0.58 + localT * 0.48;
          decal.mesh.scaling.set(decal.baseScaleX * s, decal.baseScaleY * s, decal.baseScaleZ * s);
        }
      }
    }
  }

  private emitThunderFlamePuff(
    nx: number,
    ny: number,
    nz: number,
    dirX: number,
    dirY: number,
    dirZ: number,
    rightX: number,
    rightZ: number,
    seed: number,
    initialAgeSec: number,
    kind: ThunderFlamePuffKind = "fire",
  ): void {
    const puff = this.thunderFlamePool[this.thunderFlameCursor];
    this.thunderFlameCursor = (this.thunderFlameCursor + 1) % this.thunderFlamePool.length;
    if (!puff) return;

    const isSmoke = kind === "smoke";
    const isEmber = kind === "ember";
    const jitterSide =
      (((seed * 17) % 100) * 0.01 - 0.5) * (isEmber ? 0.38 : isSmoke ? 0.26 : 0.12);
    const jitterUp = (((seed * 29) % 100) * 0.01 - 0.5) * (isEmber ? 0.34 : isSmoke ? 0.2 : 0.1);
    const speed = isEmber
      ? 20 + ((seed * 13) % 55) * 0.3
      : isSmoke
        ? 19 + ((seed * 13) % 45) * 0.22
        : THUNDER_FIRE_SPEED * (0.94 + ((seed * 13) % 45) * 0.0027);
    const vx0 = (dirX + rightX * jitterSide) * speed;
    const vy0 = (dirY + jitterUp) * speed + (isEmber ? 2.6 : isSmoke ? 1.4 : 0);
    const vz0 = (dirZ + rightZ * jitterSide) * speed;
    const maxAgeSec = isEmber
      ? 0.68 + ((seed * 19) % 24) * 0.012
      : isSmoke
        ? 0.66 + ((seed * 19) % 22) * 0.011
        : THUNDER_FIRE_LIFE_SEC * (0.92 + ((seed * 19) % 16) * 0.0105);
    const turbPhase = ((seed * 37) % 628) * 0.01;
    const turbSign = seed % 2 === 0 ? 1 : -1;

    puff.active = true;
    puff.kind = kind;
    puff.dirX = dirX;
    puff.dirY = dirY;
    puff.dirZ = dirZ;
    puff.turbPhase = turbPhase;
    puff.turbAxisX = rightX * turbSign;
    puff.turbAxisZ = rightZ * turbSign;
    puff.maxAgeSec = maxAgeSec;
    puff.sizeScale =
      (isEmber ? 0.14 : isSmoke ? 1.12 : 0.6) + ((seed * 23) % 24) * (isEmber ? 0.004 : 0.009);
    puff.roll = ((seed * 31) % 628) * 0.01;
    puff.spin = ((isEmber ? 4.2 : isSmoke ? 1.4 : 2.4) + ((seed * 11) % 24) * 0.1) * turbSign;

    // Offset billowing charcoal smoke slightly above/along stream & embers rising through the plume
    const spawnX = isSmoke ? nx + dirX * 0.65 : isEmber ? nx + dirX * 1.1 : nx;
    const spawnY = isSmoke ? ny + dirY * 0.65 + 0.28 : isEmber ? ny + dirY * 1.1 + 0.22 : ny;
    const spawnZ = isSmoke ? nz + dirZ * 0.65 : isEmber ? nz + dirZ * 1.1 : nz;

    if (initialAgeSec !== 0) {
      const { drag: dragK, rise } = THUNDER_PUFF_MOTION[kind];
      const decay = Math.exp(-dragK * initialAgeSec);
      const distScale = (1 - decay) / dragK;
      const lateralWobble =
        Math.sin(turbPhase + initialAgeSec * (isEmber ? 11.5 : 9.0)) *
        (isEmber ? 0.56 : 0.36) *
        initialAgeSec;
      puff.x = spawnX + vx0 * distScale + puff.turbAxisX * lateralWobble;
      puff.y = spawnY + vy0 * distScale + rise * 0.5 * initialAgeSec * initialAgeSec;
      puff.z = spawnZ + vz0 * distScale + puff.turbAxisZ * lateralWobble;
      puff.vx = vx0 * decay;
      puff.vy = vy0 * decay + rise * initialAgeSec;
      puff.vz = vz0 * decay;
      puff.ageSec = Math.min(maxAgeSec * 0.88, initialAgeSec);
      puff.roll += puff.spin * initialAgeSec;
    } else {
      puff.x = spawnX;
      puff.y = spawnY;
      puff.z = spawnZ;
      puff.vx = vx0;
      puff.vy = vy0;
      puff.vz = vz0;
      puff.ageSec = 0;
    }
    puff.scale = (isEmber ? 0.16 : isSmoke ? 0.54 : 0.32) * puff.sizeScale;
  }

  private syncThunderFlameJet(
    v: VehicleSimState,
    vehKind: VehicleKind,
    dtSec: number,
    t: number,
  ): void {
    // The cooldown dips to zero between bursts while the trigger is held; the stream must not
    if (vehKind === "thunder" && v.turretCooldownSec > 0.02) {
      this.thunderFireHoldSec = THUNDER_FIRE_HOLD_SEC;
    } else {
      this.thunderFireHoldSec = Math.max(0, this.thunderFireHoldSec - dtSec);
    }
    const firing = vehKind === "thunder" && this.thunderFireHoldSec > 0;
    if (firing) {
      let nx: number;
      let ny: number;
      let nz: number;
      if (this.thunderUsingModel && this.thunderModelNozzle) {
        this.thunderModelNozzle.computeWorldMatrix(true).getTranslationToRef(this.nozzlePosScratch);
        nx = this.nozzlePosScratch.x;
        ny = this.nozzlePosScratch.y;
        nz = this.nozzlePosScratch.z;
      } else {
        const sinV = Math.sin(v.yaw);
        const cosV = Math.cos(v.yaw);
        nx = v.x - sinV * 1.42 + Math.sin(v.turretAimYaw) * 1.1;
        ny = v.y - v.mudDepth * 0.14 + 2.04 - Math.sin(v.turretAimPitch) * 1.1;
        nz = v.z - cosV * 1.42 + Math.cos(v.turretAimYaw) * 1.1;
      }
      const cosP = Math.cos(v.turretAimPitch);
      const dirX = Math.sin(v.turretAimYaw) * cosP;
      const dirY = -Math.sin(v.turretAimPitch);
      const dirZ = Math.cos(v.turretAimYaw) * cosP;
      const horizLen = Math.hypot(dirX, dirZ) || 1;
      const rightX = dirZ / horizLen;
      const rightZ = -dirX / horizLen;

      // On ignition (or single-frame debug burst), pre-seed a rich multi-stage flame + charcoal smoke + rising ember burst
      if (this.thunderFlameActiveCount === 0) {
        const seedBase = Math.floor(t * 60) + 17;
        for (let k = 0; k < 12; k += 1) {
          this.emitThunderFlamePuff(
            nx,
            ny,
            nz,
            dirX,
            dirY,
            dirZ,
            rightX,
            rightZ,
            seedBase + k * 41,
            0.015 + k * 0.032,
            "fire",
          );
          if ((k & 1) === 1 || k >= 6) {
            this.emitThunderFlamePuff(
              nx,
              ny,
              nz,
              dirX,
              dirY,
              dirZ,
              rightX,
              rightZ,
              seedBase + k * 67 + 9,
              0.08 + k * 0.048,
              "smoke",
            );
          }
          if (k % 2 === 0) {
            this.emitThunderFlamePuff(
              nx,
              ny,
              nz,
              dirX,
              dirY,
              dirZ,
              rightX,
              rightZ,
              seedBase + k * 89 + 23,
              0.06 + k * 0.05,
              "ember",
            );
          }
        }
      }

      // Tongues leave at a fixed rate with sub-frame ages, so the stream has no gaps at any frame rate
      this.thunderFlameEmitAccum += Math.max(dtSec, 1 / 120);
      let emitted = 0;
      while (this.thunderFlameEmitAccum >= THUNDER_TONGUE_INTERVAL_SEC && emitted < 10) {
        this.thunderFlameEmitAccum -= THUNDER_TONGUE_INTERVAL_SEC;
        emitted += 1;
        // The step below moves every puff by dtSec, so start this one that much before the nozzle
        const age = this.thunderFlameEmitAccum - dtSec;
        const n = this.thunderTongueSerial;
        this.thunderTongueSerial = (n + 1) % 100000;
        const seed = n * 43 + 7;
        this.emitThunderFlamePuff(nx, ny, nz, dirX, dirY, dirZ, rightX, rightZ, seed, age, "fire");
        if (n % 4 === 0) {
          this.emitThunderFlamePuff(
            nx,
            ny,
            nz,
            dirX,
            dirY,
            dirZ,
            rightX,
            rightZ,
            seed + 29,
            0.04,
            "smoke",
          );
        }
        if (n % 7 === 0) {
          this.emitThunderFlamePuff(
            nx,
            ny,
            nz,
            dirX,
            dirY,
            dirZ,
            rightX,
            rightZ,
            seed + 53,
            0.03,
            "ember",
          );
        }
      }
      // Solid burning core between the nozzle and the first tongues
      for (let k = 0; k < 7; k += 1) {
        const along = 0.05 + k * 0.24;
        const flick = 0.9 + Math.sin(t * 61 + k * 2.3) * 0.14;
        this.pushGlow(
          nx + dirX * along,
          ny + dirY * along,
          nz + dirZ * along,
          (0.24 + k * 0.075) * flick,
          1,
          0.62 - k * 0.045,
          0.22 - k * 0.022,
          0.62 - k * 0.05,
        );
      }
    } else {
      this.thunderFlameEmitAccum = 0;
    }

    const fireDrag = Math.exp(-THUNDER_PUFF_MOTION.fire.drag * dtSec);
    const smokeDrag = Math.exp(-THUNDER_PUFF_MOTION.smoke.drag * dtSec);
    const emberDrag = Math.exp(-THUNDER_PUFF_MOTION.ember.drag * dtSec);
    // Step physics once for all active puffs
    for (let i = 0; i < this.thunderFlamePool.length; i += 1) {
      const puff = this.thunderFlamePool[i];
      if (!puff || !puff.active) continue;
      puff.ageSec += dtSec;
      if (puff.ageSec >= puff.maxAgeSec) {
        puff.active = false;
        continue;
      }
      const u = puff.ageSec / puff.maxAgeSec;
      const isSmoke = puff.kind === "smoke";
      const isEmber = puff.kind === "ember";
      const drag = isEmber ? emberDrag : isSmoke ? smokeDrag : fireDrag;
      const turbVel =
        Math.cos(puff.turbPhase + puff.ageSec * (isEmber ? 12.5 : isSmoke ? 7.2 : 10.5)) *
        (isEmber ? 1.4 + u * 2.8 : 0.7 + u * 2.2);
      puff.vx *= drag;
      puff.vy = puff.vy * drag + THUNDER_PUFF_MOTION[puff.kind].rise * dtSec;
      puff.vz *= drag;
      puff.x += (puff.vx + puff.turbAxisX * turbVel) * dtSec;
      puff.y += puff.vy * dtSec;
      puff.z += (puff.vz + puff.turbAxisZ * turbVel) * dtSec;
      const gY = sampleTerrainHeight(puff.x, puff.z) + (isSmoke ? 0.42 : 0.24);
      if (puff.y < gY) {
        puff.y = gY;
        if (puff.vy < 0) puff.vy = 0.6;
      }
      puff.roll += puff.spin * dtSec;
    }

    // 3 dedicated zero-alloc ThinInstance batches for crisp high-contrast fire, dark charcoal smoke & flying embers:
    let fireCount = 0;
    let smokeCount = 0;
    let emberCount = 0;
    for (let i = 0; i < this.thunderFlamePool.length; i += 1) {
      const puff = this.thunderFlamePool[i];
      if (!puff || !puff.active) continue;
      const u = Math.max(0, Math.min(1, puff.ageSec / puff.maxAgeSec));
      const frameIdx = Math.min(15, Math.floor((u * 15.99 + puff.turbPhase * 2.5) % 16));
      if (puff.kind === "smoke") {
        const baseScale = (0.52 + Math.pow(u, 0.72) * 1.95) * puff.sizeScale;
        puff.scale = baseScale;
        Quaternion.RotationYawPitchRollToRef(
          Math.atan2(puff.dirX, puff.dirZ) + puff.roll * 0.3,
          0.14 + Math.sin(puff.turbPhase + u * 3.8) * 0.22,
          puff.roll,
          this.thinRotScratch,
        );
        this.writeThinInstanceMatrix(
          this.thunderSmokeMatrices,
          smokeCount,
          baseScale,
          baseScale * (1 + u * 0.36),
          baseScale,
          this.thinRotScratch,
          puff.x,
          puff.y,
          puff.z,
        );
        const ci = smokeCount * 4;
        const cool = Math.min(1, u * 1.35);
        // Warm fire-lit soot near nozzle cooling rapidly into dense dark charcoal billows
        this.thunderSmokeColors[ci] = 0.52 - cool * 0.34;
        this.thunderSmokeColors[ci + 1] = 0.36 - cool * 0.2;
        this.thunderSmokeColors[ci + 2] = 0.28 - cool * 0.12;
        const fadeIn = u < 0.14 ? u / 0.14 : 1;
        const fadeOut = u > 0.56 ? Math.max(0.04, (1 - u) / 0.44) : 1;
        this.thunderSmokeColors[ci + 3] = 0.88 * fadeIn * fadeOut;
        this.thunderSmokeFrames[smokeCount] = frameIdx;
        smokeCount += 1;
      } else if (puff.kind === "ember") {
        const baseScale = (1.05 - u * 0.52) * puff.sizeScale;
        puff.scale = baseScale;
        Quaternion.RotationYawPitchRollToRef(
          Math.atan2(puff.dirX, puff.dirZ),
          0.25 + puff.roll * 0.4,
          puff.roll,
          this.thinRotScratch,
        );
        this.writeThinInstanceMatrix(
          this.thunderEmberMatrices,
          emberCount,
          baseScale * 0.45,
          baseScale * 2.15,
          baseScale * 0.45,
          this.thinRotScratch,
          puff.x,
          puff.y,
          puff.z,
        );
        const ci = emberCount * 4;
        const fadeOut = u > 0.62 ? Math.max(0.05, (1 - u) / 0.38) : 1;
        this.thunderEmberColors[ci] = 1.0;
        this.thunderEmberColors[ci + 1] = 0.9 - u * 0.46;
        this.thunderEmberColors[ci + 2] = 0.48 - u * 0.4;
        this.thunderEmberColors[ci + 3] = 0.96 * fadeOut;
        emberCount += 1;
      } else {
        // High-contrast 4×4 fire flipbook tongues: bright incandescent nozzle -> roaring orange tongues -> charred dying tips
        const baseScale = (0.3 + Math.pow(u, 0.74) * 1.75) * puff.sizeScale;
        puff.scale = baseScale;
        // Young tongues are long and point along the stream; they round off as they roll out
        const young = Math.max(0, 1 - u / 0.55);
        const nozzleStretch = 1 + young * 1.5;
        const loose = 1 - young;
        Quaternion.RotationYawPitchRollToRef(
          Math.atan2(puff.dirX, puff.dirZ) + puff.roll * 0.32 * loose,
          -Math.asin(Math.max(-1, Math.min(1, puff.dirY))) +
            Math.sin(puff.turbPhase + u * 4.2) * 0.24 * loose,
          puff.roll * (0.35 + loose * 0.65),
          this.thinRotScratch,
        );
        this.writeThinInstanceMatrix(
          this.thunderFlameMatrices,
          fireCount,
          baseScale,
          baseScale * (1.06 + u * 0.24),
          baseScale * nozzleStretch,
          this.thinRotScratch,
          puff.x,
          puff.y,
          puff.z,
        );
        const ci = fireCount * 4;
        const fadeOut = u > 0.68 ? Math.max(0.06, (1 - u) / 0.32) : 1;
        // Flipbook already carries incandescent yellow-white core + fiery orange + charred edges, so tint cleanly!
        this.thunderFlameColors[ci] = 1.0;
        this.thunderFlameColors[ci + 1] = u < 0.3 ? 1.0 : Math.max(0.58, 1.0 - (u - 0.3) * 0.62);
        this.thunderFlameColors[ci + 2] =
          u < 0.22 ? 0.96 : Math.max(0.35, 0.96 - (u - 0.22) * 0.85);
        this.thunderFlameColors[ci + 3] = 0.94 * fadeOut;
        this.thunderFlameFrames[fireCount] = frameIdx;
        fireCount += 1;
      }
    }

    if (fireCount > 0) {
      this.thunderFlameBatchMesh.thinInstanceCount = fireCount;
      this.thunderFlameBatchMesh.alwaysSelectAsActiveMesh = true;
      if (!this.thunderFlameBatchMesh.isEnabled()) {
        this.thunderFlameBatchMesh.setEnabled(true);
      }
      this.thunderFlameBatchMesh.thinInstanceBufferUpdated("matrix");
      this.thunderFlameBatchMesh.thinInstanceBufferUpdated("color");
      this.thunderFlameBatchMesh.thinInstanceBufferUpdated("aFlipFrame");
    } else if (this.thunderFlameActiveCount > 0 || this.thunderFlameBatchMesh.isEnabled()) {
      this.clearThinPool(this.thunderFlameBatchMesh);
    }
    this.thunderFlameActiveCount = fireCount;

    if (smokeCount > 0) {
      this.thunderSmokeBatchMesh.thinInstanceCount = smokeCount;
      this.thunderSmokeBatchMesh.alwaysSelectAsActiveMesh = true;
      if (!this.thunderSmokeBatchMesh.isEnabled()) {
        this.thunderSmokeBatchMesh.setEnabled(true);
      }
      this.thunderSmokeBatchMesh.thinInstanceBufferUpdated("matrix");
      this.thunderSmokeBatchMesh.thinInstanceBufferUpdated("color");
      this.thunderSmokeBatchMesh.thinInstanceBufferUpdated("aFlipFrame");
    } else if (this.thunderSmokeActiveCount > 0 || this.thunderSmokeBatchMesh.isEnabled()) {
      this.clearThinPool(this.thunderSmokeBatchMesh);
    }
    this.thunderSmokeActiveCount = smokeCount;

    if (emberCount > 0) {
      this.thunderEmberBatchMesh.thinInstanceCount = emberCount;
      this.thunderEmberBatchMesh.alwaysSelectAsActiveMesh = true;
      if (!this.thunderEmberBatchMesh.isEnabled()) {
        this.thunderEmberBatchMesh.setEnabled(true);
      }
      this.thunderEmberBatchMesh.thinInstanceBufferUpdated("matrix");
      this.thunderEmberBatchMesh.thinInstanceBufferUpdated("color");
    } else if (this.thunderEmberActiveCount > 0 || this.thunderEmberBatchMesh.isEnabled()) {
      this.clearThinPool(this.thunderEmberBatchMesh);
    }
    this.thunderEmberActiveCount = emberCount;
  }

  private syncRegularZombieSlot(
    slot: ZombiePoolSlot,
    enemy: EnemySimState,
    t: number,
    targetX: number,
    targetZ: number,
    veh: VehicleSimState,
  ): void {
    if (enemy.kind === "slob-boss") {
      return;
    }

    if (!slot.active) {
      slot.active = true;
      slot.root.setEnabled(true);
    }

    const kind: RegularZombieKind = enemy.kind;
    const roamerVariant = kind === "roamer" ? enemy.id % 3 : -1;
    if (slot.lastKind !== kind || slot.lastRoamerVariant !== roamerVariant) {
      slot.lastKind = kind;
      slot.lastRoamerVariant = roamerVariant;
      if (kind === "roamer") {
        slot.torso.material =
          this.zombieRoamerFallbackMats[roamerVariant] ?? this.zombieTorsoMats[kind];
      } else {
        slot.torso.material = this.zombieTorsoMats[kind];
      }
      slot.spitterJaw.setEnabled(kind === "spitter");
      const rootScale = kind === "goon" ? 1.34 : 1;
      slot.root.scaling.set(rootScale, rootScale, rootScale);
    }

    const showNukerSac = kind === "nuker" && enemy.alive;
    if (slot.nukerSac.isEnabled() !== showNukerSac) {
      slot.nukerSac.setEnabled(showNukerSac);
    }
    const showSkunkTank = kind === "skunk" && enemy.tankIntact;
    if (slot.skunkTank.isEnabled() !== showSkunkTank) {
      slot.skunkTank.setEnabled(showSkunkTank);
    }

    // Head-pop & severed arm dismemberment (reset cleanly whenever slot recycles!)
    const headPopped = enemy.headPopped || (enemy.dismemberMask & 1) !== 0;
    const showGoonCrown = kind === "goon" && !headPopped;
    if (slot.goonCrown.isEnabled() !== showGoonCrown) {
      slot.goonCrown.setEnabled(showGoonCrown);
    }
    if (slot.headPoppedApplied !== headPopped) {
      slot.headPoppedApplied = headPopped;
      if (headPopped) {
        slot.head.scaling.set(0.01, 0.01, 0.01);
        this.spawnFlyingLimbGibs(enemy.x, enemy.y + 1.55, enemy.z, 2, enemy.id * 17 + 1);
      } else {
        slot.head.scaling.set(1, 1, 1);
      }
    }
    const armLeftSevered = (enemy.dismemberMask & 2) !== 0;
    if (slot.armLeftSevered !== armLeftSevered) {
      slot.armLeftSevered = armLeftSevered;
      slot.armLeft.scaling.set(
        armLeftSevered ? 0.01 : 1,
        armLeftSevered ? 0.01 : 1,
        armLeftSevered ? 0.01 : 1,
      );
      if (armLeftSevered) {
        this.spawnFlyingLimbGibs(enemy.x, enemy.y + 1.25, enemy.z, 1, enemy.id * 31 + 2);
      }
    }
    const armRightSevered = (enemy.dismemberMask & 4) !== 0;
    if (slot.armRightSevered !== armRightSevered) {
      slot.armRightSevered = armRightSevered;
      slot.armRight.scaling.set(
        armRightSevered ? 0.01 : 1,
        armRightSevered ? 0.01 : 1,
        armRightSevered ? 0.01 : 1,
      );
      if (armRightSevered) {
        this.spawnFlyingLimbGibs(enemy.x, enemy.y + 1.25, enemy.z, 1, enemy.id * 47 + 3);
      }
    }

    if (!enemy.alive) {
      if (slot.eyeFlareApplied) {
        slot.eyeFlareApplied = false;
        slot.eyeLeft.scaling.set(1, 1, 1);
        slot.eyeRight.scaling.set(1, 1, 1);
      }
      const duration = enemy.deathDurationSec > 0.05 ? enemy.deathDurationSec : 0.52;
      const p = Math.max(0, Math.min(1, enemy.deathElapsedSec / duration));
      const fallDir = enemy.deathFallDir < 0 ? -1 : 1;
      const sideSkew = ((enemy.id % 3) - 1) * 0.22;

      // Smoothly sink into the toxic mud during the final 1.8s of the 30s corpse duration
      const sinkProgress =
        enemy.ragdollSec < CORPSE_SINK_SEC
          ? Math.max(0, Math.min(1, 1 - enemy.ragdollSec / CORPSE_SINK_SEC))
          : 0;
      const sinkY = sinkProgress * sinkProgress * 0.7;

      // Accelerating gravity collapse with subtle impact settle — strictly 0 at p=0 (zero snap!)
      const easeFall =
        p < 0.84 ? Math.pow(p / 0.84, 2.05) : 1 - Math.sin(((p - 0.84) / 0.16) * Math.PI) * 0.035;

      let posY: number;
      let rotX: number;
      let rotY: number;
      let rotZ: number;

      if (enemy.deathStyle === "launch") {
        // Ballistic hop from high-impact shotgun/melee/roadkill/explosion, landing flat on the mud
        const arcY = Math.sin(p * Math.PI) * 1.35;
        posY = enemy.y + arcY + 0.18 * p - sinkY;
        rotX = fallDir * (Math.PI * 0.48) * easeFall;
        rotY = enemy.yaw + fallDir * p * 1.15;
        rotZ = sideSkew * 1.6 * easeFall;
      } else {
        // Natural stagger & collapse onto the mud
        posY = enemy.y + 0.18 * easeFall - sinkY;
        rotX = fallDir * (Math.PI * 0.48) * easeFall;
        rotY = enemy.yaw + fallDir * 0.28 * easeFall;
        rotZ = sideSkew * easeFall;
      }

      slot.root.position.set(enemy.x, posY, enemy.z);
      slot.root.rotation.set(rotX, rotY, rotZ);

      // Extinguish glowing orange zombie eyes once collapsed or head-popped
      const eyesOn = !headPopped && p < 0.35;
      if (slot.eyeLeft.isEnabled() !== eyesOn) {
        slot.eyeLeft.setEnabled(eyesOn);
        slot.eyeRight.setEnabled(eyesOn);
      }

      // Relax limbs outward as body crumples onto the ground
      const crouchLean = kind === "sprinter" ? 0.3 : 0.1;
      slot.bodyPivot.rotation.set(crouchLean * (1 - easeFall), 0, sideSkew * 0.35 * easeFall);
      slot.bodyPivot.scaling.set(1, 1, 1);
      slot.armLeft.rotation.set(
        -1.32 * (1 - easeFall) - 0.25 * easeFall,
        0,
        -0.08 - 0.58 * easeFall,
      );
      slot.armRight.rotation.set(
        -1.32 * (1 - easeFall) - 0.18 * easeFall,
        0,
        0.08 + 0.52 * easeFall,
      );
      slot.legLeft.rotation.set(0.18 * easeFall, 0, -0.14 * easeFall);
      slot.legRight.rotation.set(-0.12 * easeFall, 0, 0.16 * easeFall);

      const burning = enemy.burnSec > 0 && p < 0.7;
      if (slot.burnHalo.isEnabled() !== burning) {
        slot.burnHalo.setEnabled(burning);
      }
      return;
    }

    const isEmerging = enemy.emergeSec > 0 && enemy.emergeDurationSec > 0.01;
    const emergeP = isEmerging
      ? Math.max(0, Math.min(1, 1 - enemy.emergeSec / enemy.emergeDurationSec))
      : 1;
    const emergeE = isEmerging ? 1 - Math.pow(1 - emergeP, 2.4) : 1;
    const emergeYOffset = isEmerging ? -1.65 * (1 - emergeE) : 0;

    const eyesOn = !headPopped && (!isEmerging || emergeP >= 0.38);
    if (slot.eyeLeft.isEnabled() !== eyesOn) {
      slot.eyeLeft.setEnabled(eyesOn);
      slot.eyeRight.setEnabled(eyesOn);
    }
    const eyeFlare = isEmerging && emergeP >= 0.38 && emergeP <= 0.68;
    if (eyeFlare) {
      const flareScale = 1 + Math.sin(((emergeP - 0.38) / 0.3) * Math.PI) * 0.35;
      slot.eyeLeft.scaling.set(flareScale, flareScale, flareScale);
      slot.eyeRight.scaling.set(flareScale, flareScale, flareScale);
      slot.eyeFlareApplied = true;
    } else if (slot.eyeFlareApplied) {
      slot.eyeFlareApplied = false;
      slot.eyeLeft.scaling.set(1, 1, 1);
      slot.eyeRight.scaling.set(1, 1, 1);
    }

    const gaitBobY = isEmerging
      ? 0
      : Math.abs(Math.sin(enemy.walkPhase)) *
        (kind === "sprinter" ? 0.07 : kind === "goon" ? 0.065 : 0.04);
    const goonSlamWindup = kind === "goon" && enemy.bossAttackKind === "goon-slam-windup";
    const goonSlamRecover = kind === "goon" && enemy.bossAttackKind === "goon-slam-recover";
    const goonWindP = goonSlamWindup
      ? Math.max(0, Math.min(1, 1 - enemy.bossAttackTimerSec / GOON_SLAM_WINDUP_SEC))
      : 0;
    const goonRecRemain = goonSlamRecover
      ? Math.max(0, Math.min(1, enemy.bossAttackTimerSec / GOON_SLAM_RECOVER_SEC))
      : 0;
    const goonLiftY = goonSlamWindup
      ? 0.12 * goonWindP
      : goonSlamRecover
        ? -0.1 * goonRecRemain
        : 0;
    const isClinging = enemy.clingingSlot >= 0;
    const climbP = enemy.climbingProgress > 0 ? Math.min(1, enemy.climbingProgress) : 0;
    const climbArcY = !isClinging && climbP > 0 ? Math.sin(climbP * Math.PI) * 1.15 : 0;
    if (isClinging) {
      const sock = VEHICLE_CLINGER_SOCKETS[enemy.clingingSlot] ?? VEHICLE_CLINGER_SOCKETS[0];
      if (sock) {
        const sinV = Math.sin(veh.yaw);
        const cosV = Math.cos(veh.yaw);
        const rattle = Math.sin(t * 28 + enemy.id) * 0.04;
        slot.root.position.set(
          veh.x + sock.x * cosV + sock.z * sinV,
          veh.y - veh.mudDepth * 0.14 + sock.y + rattle,
          veh.z - sock.x * sinV + sock.z * cosV,
        );
        slot.root.rotation.set(0.18, veh.yaw + sock.localYaw, 0);
      }
    } else {
      slot.root.position.set(
        enemy.x,
        enemy.y + emergeYOffset + gaitBobY + goonLiftY + climbArcY,
        enemy.z,
      );
      slot.root.rotation.set(0, enemy.yaw, 0);
    }

    const swing = Math.sin(enemy.walkPhase);
    const crouchLean = kind === "sprinter" ? 0.38 : kind === "goon" ? 0.22 : 0.24;
    const staggerW = enemy.staggerSec > 0 ? Math.min(1, enemy.staggerSec / 0.24) : 0;
    const hitKick = enemy.hitFlashSec > 0 && staggerW === 0 ? -0.15 : 0;
    const stagPitch = enemy.staggerPitch * staggerW + hitKick;
    const stagYaw = enemy.staggerYaw * staggerW;

    let atkPitch = 0;
    let atkYaw = 0;
    let atkArmL = 0;
    let atkArmR = 0;
    let spitterRecoil = 0;
    if (!isEmerging && goonSlamWindup) {
      atkPitch = -0.36 * goonWindP;
      atkArmL = -1.55 * goonWindP;
      atkArmR = -1.55 * goonWindP;
    } else if (!isEmerging && goonSlamRecover) {
      atkPitch = 0.56 * goonRecRemain;
      atkArmL = 0.85 * goonRecRemain;
      atkArmR = 0.85 * goonRecRemain;
    } else if (!isEmerging && enemy.attackAnimSec > 0) {
      const atkPhase = 1 - Math.max(0, Math.min(1, enemy.attackAnimSec / ATTACK_ANIM_DURATION_SEC));
      if (kind === "spitter") {
        spitterRecoil = atkPhase < 0.4 ? -(atkPhase / 0.4) * 0.36 : ((atkPhase - 0.4) / 0.6) * 0.32;
        atkPitch = spitterRecoil;
      } else if (atkPhase < 0.32) {
        const w = atkPhase / 0.32;
        atkPitch = -0.22 * w;
        atkYaw = 0.28 * w;
        atkArmL = 0.45 * w;
        atkArmR = 0.32 * w;
      } else {
        const s = Math.sin(((atkPhase - 0.32) / 0.68) * Math.PI);
        atkPitch = 0.4 * s;
        atkYaw = -0.34 * s;
        atkArmL = -0.82 * s;
        atkArmR = -0.68 * s;
      }
    }

    const emergePitch = isEmerging ? (1 - emergeE) * 0.42 : 0;
    const emergeRoll = isEmerging
      ? Math.sin(emergeP * Math.PI * 2 + enemy.id) * 0.2 * (1 - emergeP)
      : 0;
    const emergeClaw = isEmerging ? Math.sin(emergeP * Math.PI * 3) * 0.26 * (1 - emergeE) : 0;

    slot.bodyPivot.rotation.set(
      crouchLean + emergePitch + atkPitch + stagPitch,
      atkYaw + stagYaw * 0.65,
      swing * 0.09 + emergeRoll - stagYaw * 0.45,
    );
    slot.bodyPivot.scaling.set(1, 1, 1);
    slot.head.rotation.set(
      -crouchLean * 0.5 - emergePitch * 0.65 + spitterRecoil * 1.2 + stagPitch * 1.1,
      stagYaw * 0.85,
      0,
    );
    const emergeArmRelax = isEmerging ? Math.pow(emergeP, 1.6) : 1;
    const baseArmL = isEmerging
      ? -2.42 * (1 - emergeArmRelax) - 1.18 * emergeArmRelax + emergeClaw
      : -1.18 + swing * 0.24 + atkArmL;
    const baseArmR = isEmerging
      ? -2.35 * (1 - emergeArmRelax) - 1.05 * emergeArmRelax - emergeClaw
      : -1.05 - swing * 0.24 + atkArmR;
    slot.armLeft.rotation.set(baseArmL + stagPitch * 0.4, -0.18, -0.26);
    slot.armRight.rotation.set(baseArmR + stagPitch * 0.4, 0.18, 0.26);
    slot.legLeft.rotation.set(isEmerging ? 0.12 * (1 - emergeE) : swing * 0.65, 0, 0);
    slot.legRight.rotation.set(isEmerging ? -0.12 * (1 - emergeE) : -swing * 0.65, 0, 0);

    if (kind === "nuker") {
      const dist = Math.hypot(enemy.x - targetX, enemy.z - targetZ);
      const prox = dist < NUKER_PROXIMITY_RADIUS ? 1 - dist / NUKER_PROXIMITY_RADIUS : 0;
      const sacPulse =
        0.96 + prox * 0.34 + Math.sin(t * (11 + prox * 12) + enemy.id) * (0.16 + prox * 0.08);
      slot.nukerSac.scaling.set(sacPulse, sacPulse, sacPulse);
    } else if (kind === "goon" && !headPopped) {
      const crownPulse = 1 + Math.sin(t * 7.5 + enemy.id) * 0.08 + goonWindP * 0.32;
      slot.goonCrown.scaling.set(crownPulse, crownPulse, crownPulse);
    }

    const burning = enemy.burnSec > 0;
    if (slot.burnHalo.isEnabled() !== burning) {
      slot.burnHalo.setEnabled(burning);
    }
    if (burning) {
      const flickerW = 0.92 + Math.sin(t * 17 + enemy.id * 1.7) * 0.12;
      const flickerH = 0.96 + Math.cos(t * 21 + enemy.id * 2.3) * 0.16;
      slot.burnHalo.scaling.set(flickerW, flickerH, flickerW);
      slot.burnHalo.rotation.y = Math.sin(t * 9 + enemy.id) * 0.28;
    }
  }

  /** Plays the rig's own death, then leaves the body lying along the terrain until it sinks. */
  private syncDeadSkeletalZombie(
    slot: ModelZombieSlot,
    enemy: EnemySimState,
    headPopped: boolean,
    cullEyes: boolean,
    t: number,
  ): void {
    const clips = slot.skeletal.deathClips;
    const clip = clips[enemy.deathFallDir < 0 ? 0 : clips.length - 1];
    if (!clip) {
      return;
    }
    slot.walkHoldSec = 0;
    slot.posInitialized = false;
    slot.groundSpeed = 0;
    applyDeathClip(slot.skeletal, clip, enemy.deathElapsedSec);

    const sinking = enemy.ragdollSec < CORPSE_SINK_SEC;
    const canSettle =
      enemy.deathElapsedSec >= clipDurationSec(clip) + 0.1 && !sinking && enemy.burnSec <= 0;
    if (
      canSettle &&
      slot.settledEnemyId === enemy.id &&
      slot.settledX === enemy.x &&
      slot.settledY === enemy.y &&
      slot.settledZ === enemy.z &&
      slot.settledHeadPopped === headPopped &&
      slot.settledDismemberMask === enemy.dismemberMask
    ) {
      return;
    }

    const launchDur = enemy.deathDurationSec > 0.05 ? enemy.deathDurationSec : 0.72;
    const launchP = Math.min(1, enemy.deathElapsedSec / launchDur);
    const arcY = enemy.deathStyle === "launch" ? Math.sin(launchP * Math.PI) * 1.05 : 0;
    const sinkP = sinking ? Math.max(0, Math.min(1, 1 - enemy.ragdollSec / CORPSE_SINK_SEC)) : 0;
    slot.root.position.set(enemy.x, enemy.y + arcY - sinkP * sinkP * 0.7, enemy.z);

    // Ease from upright onto the slope of the ground the body ends up on
    const lie = Math.min(1, enemy.deathElapsedSec / 0.6);
    const n = sampleTerrainNormal(enemy.x, enemy.z, this.scratchNormal);
    const sinY = Math.sin(enemy.yaw);
    const cosY = Math.cos(enemy.yaw);
    slot.root.rotation.set(
      Math.atan2(n.x * sinY + n.z * cosY, n.y) * lie,
      enemy.yaw,
      -Math.atan2(n.x * cosY - n.z * sinY, n.y) * lie,
    );
    slot.root.scaling.setAll(1);

    const eyesOn = !cullEyes && !headPopped && enemy.deathElapsedSec < 0.25;
    if (slot.eyesEnabled !== eyesOn) {
      slot.eyesEnabled = eyesOn;
      slot.eyeLeft?.setEnabled(eyesOn);
      slot.eyeRight?.setEnabled(eyesOn);
      slot.eyeGlowExtra?.setEnabled(eyesOn);
      slot.stalkerEye?.setEnabled(eyesOn);
    }
    if (slot.eyeFlareApplied) {
      slot.eyeFlareApplied = false;
      slot.eyeLeft?.scaling.set(1, 1, 1);
      slot.eyeRight?.scaling.set(1, 1, 1);
    }
    const burning = enemy.burnSec > 0 && enemy.deathElapsedSec < 0.4;
    if (slot.burnEnabled !== burning) {
      slot.burnEnabled = burning;
      slot.burnHalo.setEnabled(burning);
    }
    if (burning) {
      slot.burnHalo.rotation.y = Math.sin(t * 9 + enemy.id) * 0.28;
    }

    if (canSettle) {
      slot.settledEnemyId = enemy.id;
      slot.settledX = enemy.x;
      slot.settledY = enemy.y;
      slot.settledZ = enemy.z;
      slot.settledHeadPopped = headPopped;
      slot.settledDismemberMask = enemy.dismemberMask;
    } else {
      slot.settledEnemyId = null;
    }
  }

  private syncModelZombieSlot(
    slot: ModelZombieSlot,
    enemy: EnemySimState,
    dtSec: number,
    t: number,
    skipLimbAnim = false,
    targetX = 0,
    targetZ = 0,
    veh?: VehicleSimState,
    cullEyes = false,
    isCombatMode = false,
  ): void {
    if (enemy.kind === "slob-boss") {
      return;
    }

    if (!slot.active) {
      slot.active = true;
      slot.root.setEnabled(true);
    }

    // Note: Babylon glTF __root__ applies diag(-1, 1, 1) (X-reflection only):
    // - R_x pitch sign is UNCHANGED (+crouchLean hunches torso forward +Z, -armReach reaches arms forward +Z)
    // - R_y yaw & R_z roll signs ARE negated (-yaw/+roll on ArmL and +yaw/-roll on ArmR splay claws outward!)
    const kind: RegularZombieKind = enemy.kind;
    const idSkew = ((enemy.id % 5) - 2) * 0.08;
    const handedness = (enemy.id & 1) === 0 ? 1 : -1;
    const crouchLean =
      (kind === "sprinter"
        ? 0.4
        : kind === "spitter"
          ? 0.3
          : kind === "nuker"
            ? 0.2
            : kind === "goon"
              ? 0.24
              : 0.28) +
      Math.abs(idSkew) * 0.25;
    const armReach =
      kind === "sprinter"
        ? -0.88
        : kind === "roamer"
          ? -0.76
          : kind === "spitter"
            ? -0.7
            : kind === "goon"
              ? -0.52
              : -0.6;
    const armSplayYaw =
      kind === "goon"
        ? 0.28
        : kind === "sprinter" || kind === "nuker"
          ? 0.26
          : kind === "spitter"
            ? 0.24
            : 0.22;
    const armSplayRoll =
      kind === "goon"
        ? 0.42
        : kind === "nuker"
          ? 0.38
          : kind === "sprinter"
            ? 0.36
            : kind === "spitter"
              ? 0.34
              : 0.32;
    const headPopped = enemy.headPopped || (enemy.dismemberMask & 1) !== 0;
    const armLeftSevered = (enemy.dismemberMask & 2) !== 0;
    const armRightSevered = (enemy.dismemberMask & 4) !== 0;

    if (slot.nukerSac) {
      const showNukerSac = enemy.alive;
      if (slot.nukerSacEnabled !== showNukerSac) {
        slot.nukerSacEnabled = showNukerSac;
        slot.nukerSac.setEnabled(showNukerSac);
      }
    }
    if (slot.skunkTank) {
      const showTank = enemy.tankIntact;
      if (slot.skunkTankEnabled !== showTank) {
        slot.skunkTankEnabled = showTank;
        slot.skunkTank.setEnabled(showTank);
      }
    }

    if (slot.head && slot.headPoppedApplied !== headPopped) {
      slot.headPoppedApplied = headPopped;
      if (headPopped) {
        slot.head.scaling.set(0.01, 0.01, 0.01);
        this.spawnFlyingLimbGibs(enemy.x, enemy.y + 1.55, enemy.z, 2, enemy.id * 17 + 1);
      } else {
        slot.head.scaling.set(1, 1, 1);
      }
    }
    if (slot.armLeft && slot.armLeftSevered !== armLeftSevered) {
      slot.armLeftSevered = armLeftSevered;
      slot.armLeft.scaling.set(
        armLeftSevered ? 0.01 : 1,
        armLeftSevered ? 0.01 : 1,
        armLeftSevered ? 0.01 : 1,
      );
      if (armLeftSevered) {
        this.spawnFlyingLimbGibs(enemy.x, enemy.y + 1.25, enemy.z, 1, enemy.id * 31 + 2);
      }
    }
    if (slot.armRight && slot.armRightSevered !== armRightSevered) {
      slot.armRightSevered = armRightSevered;
      slot.armRight.scaling.set(
        armRightSevered ? 0.01 : 1,
        armRightSevered ? 0.01 : 1,
        armRightSevered ? 0.01 : 1,
      );
      if (armRightSevered) {
        this.spawnFlyingLimbGibs(enemy.x, enemy.y + 1.25, enemy.z, 1, enemy.id * 47 + 3);
      }
    }

    if (!enemy.alive && slot.skeletal.deathClips.length > 0) {
      this.syncDeadSkeletalZombie(slot, enemy, headPopped, cullEyes, t);
      return;
    }
    if (!enemy.alive) {
      slot.walkHoldSec = 0;
      slot.posInitialized = false;
      stopSkeletalAnim(slot.skeletal);
      if (slot.eyeFlareApplied) {
        slot.eyeFlareApplied = false;
        slot.eyeLeft?.scaling.set(1, 1, 1);
        slot.eyeRight?.scaling.set(1, 1, 1);
      }
      const duration = enemy.deathDurationSec > 0.05 ? enemy.deathDurationSec : 0.52;
      const p = Math.max(0, Math.min(1, enemy.deathElapsedSec / duration));
      const canSettle = p >= 1 && enemy.ragdollSec >= CORPSE_SINK_SEC && enemy.burnSec <= 0;

      // Settled corpse bone-skip: once flat, motionless, unlit, and not sinking, skip redundant per-frame transform writes
      if (
        canSettle &&
        slot.settledEnemyId === enemy.id &&
        slot.settledX === enemy.x &&
        slot.settledY === enemy.y &&
        slot.settledZ === enemy.z &&
        slot.settledHeadPopped === headPopped &&
        slot.settledDismemberMask === enemy.dismemberMask
      ) {
        return;
      }

      const fallDir = enemy.deathFallDir < 0 ? -1 : 1;
      const sideSkew = ((enemy.id % 3) - 1) * 0.22;

      // Smoothly sink into the toxic mud during the final 1.8s of the corpse duration
      const sinkProgress =
        enemy.ragdollSec < CORPSE_SINK_SEC
          ? Math.max(0, Math.min(1, 1 - enemy.ragdollSec / CORPSE_SINK_SEC))
          : 0;
      const sinkY = sinkProgress * sinkProgress * 0.7;

      // Accelerating gravity collapse with subtle impact settle — strictly 0 at p=0 (zero snap!)
      const easeFall =
        p < 0.84 ? Math.pow(p / 0.84, 2.05) : 1 - Math.sin(((p - 0.84) / 0.16) * Math.PI) * 0.035;

      let posY: number;
      let rotX: number;
      let rotY: number;
      let rotZ: number;

      if (enemy.deathStyle === "launch") {
        const arcY = Math.sin(p * Math.PI) * 1.35;
        posY = enemy.y + arcY + 0.18 * p - sinkY;
        rotX = fallDir * (Math.PI * 0.48) * easeFall;
        rotY = enemy.yaw + fallDir * p * 1.15;
        rotZ = sideSkew * 1.6 * easeFall;
      } else {
        posY = enemy.y + 0.18 * easeFall - sinkY;
        rotX = fallDir * (Math.PI * 0.48) * easeFall;
        rotY = enemy.yaw + fallDir * 0.28 * easeFall;
        rotZ = sideSkew * easeFall;
      }

      slot.root.position.set(enemy.x, posY, enemy.z);
      slot.root.rotation.set(rotX, rotY, rotZ);

      // Extinguish glowing zombie eyes once collapsed, head-popped, or beyond 24m
      const eyesOn = !cullEyes && !headPopped && p < 0.35;
      if (slot.eyesEnabled !== eyesOn) {
        slot.eyesEnabled = eyesOn;
        slot.eyeLeft?.setEnabled(eyesOn);
        slot.eyeRight?.setEnabled(eyesOn);
        slot.eyeGlowExtra?.setEnabled(eyesOn);
        slot.stalkerEye?.setEnabled(eyesOn);
      }

      // Relax limbs outward as corpse settles flat on the mud
      if (slot.bodyPivot) {
        slot.bodyPivot.rotation.set(crouchLean * (1 - easeFall), 0, sideSkew * 0.32 * easeFall);
        const charSlump = enemy.charred ? 0.93 : 1;
        slot.bodyPivot.scaling.set(charSlump, charSlump, charSlump);
      } else {
        const charSlump = enemy.charred ? 0.94 : 1;
        slot.root.scaling.set(charSlump, charSlump, charSlump);
      }
      if (slot.head) {
        slot.head.rotation.set(
          0.16 * easeFall,
          sideSkew * 0.55 * easeFall,
          sideSkew * 0.42 * easeFall,
        );
      }
      if (slot.armLeft) {
        slot.armLeft.rotation.set(
          (armReach + handedness * 0.14 + idSkew) * (1 - easeFall) - 0.14 * easeFall,
          -(armSplayYaw + idSkew * 0.25) * (1 - easeFall),
          -armSplayRoll * (1 - easeFall) - 0.56 * easeFall,
        );
      }
      if (slot.armRight) {
        slot.armRight.rotation.set(
          (armReach - handedness * 0.14 - idSkew * 0.7) * (1 - easeFall) - 0.1 * easeFall,
          (armSplayYaw - idSkew * 0.25) * (1 - easeFall),
          armSplayRoll * (1 - easeFall) + 0.52 * easeFall,
        );
      }
      if (slot.legLeft) {
        slot.legLeft.rotation.set(0.18 * easeFall, 0, -0.14 * easeFall);
      }
      if (slot.legRight) {
        slot.legRight.rotation.set(-0.12 * easeFall, 0, 0.16 * easeFall);
      }
      if (slot.spitterSac) {
        slot.spitterSac.scaling.set(0.88, 0.88, 0.88);
      }
      if (slot.crystalCrown) {
        slot.crystalCrown.scaling.set(1, 1, 1);
      }

      const burning = enemy.burnSec > 0 && p < 0.7;
      if (slot.burnEnabled !== burning) {
        slot.burnEnabled = burning;
        slot.burnHalo.setEnabled(burning);
      }

      if (canSettle) {
        slot.settledEnemyId = enemy.id;
        slot.settledX = enemy.x;
        slot.settledY = enemy.y;
        slot.settledZ = enemy.z;
        slot.settledHeadPopped = headPopped;
        slot.settledDismemberMask = enemy.dismemberMask;
      } else {
        slot.settledEnemyId = null;
      }
      return;
    }

    slot.settledEnemyId = null;

    // 6-stage sludge emergence rise + skyward claw reach + eye ignition flare
    const isEmerging = enemy.emergeSec > 0 && enemy.emergeDurationSec > 0.01;
    const emergeP = isEmerging
      ? Math.max(0, Math.min(1, 1 - enemy.emergeSec / enemy.emergeDurationSec))
      : 1;
    const emergeE = isEmerging ? 1 - Math.pow(1 - emergeP, 2.4) : 1;
    const emergeYOffset = isEmerging ? -1.65 * (1 - emergeE) : 0;

    const eyesOn = !cullEyes && !headPopped && (!isEmerging || emergeP >= 0.38);
    if (slot.eyesEnabled !== eyesOn) {
      slot.eyesEnabled = eyesOn;
      slot.eyeLeft?.setEnabled(eyesOn);
      slot.eyeRight?.setEnabled(eyesOn);
      slot.eyeGlowExtra?.setEnabled(eyesOn);
      slot.stalkerEye?.setEnabled(eyesOn);
    }
    const eyeFlare = isEmerging && emergeP >= 0.38 && emergeP <= 0.68;
    if (eyeFlare) {
      const flareScale = 1 + Math.sin(((emergeP - 0.38) / 0.3) * Math.PI) * 0.35;
      slot.eyeLeft?.scaling.set(flareScale, flareScale, flareScale);
      slot.eyeRight?.scaling.set(flareScale, flareScale, flareScale);
      slot.eyeFlareApplied = true;
    } else if (slot.eyeFlareApplied) {
      slot.eyeFlareApplied = false;
      slot.eyeLeft?.scaling.set(1, 1, 1);
      slot.eyeRight?.scaling.set(1, 1, 1);
    }

    const goonSlamWindup = kind === "goon" && enemy.bossAttackKind === "goon-slam-windup";
    const goonSlamRecover = kind === "goon" && enemy.bossAttackKind === "goon-slam-recover";
    const goonWindP = goonSlamWindup
      ? Math.max(0, Math.min(1, 1 - enemy.bossAttackTimerSec / GOON_SLAM_WINDUP_SEC))
      : 0;
    const goonRecRemain = goonSlamRecover
      ? Math.max(0, Math.min(1, enemy.bossAttackTimerSec / GOON_SLAM_RECOVER_SEC))
      : 0;
    const goonLiftY = goonSlamWindup
      ? 0.14 * goonWindP
      : goonSlamRecover
        ? -0.1 * goonRecRemain
        : 0;

    const gaitBobY =
      isEmerging || slot.skeletal.hasSkeletalRig
        ? 0
        : Math.abs(Math.sin(enemy.walkPhase)) *
          (kind === "sprinter" ? 0.08 : kind === "goon" ? 0.068 : 0.045);
    const isClinging = enemy.clingingSlot >= 0 && veh !== undefined;
    const climbP = enemy.climbingProgress > 0 ? Math.min(1, enemy.climbingProgress) : 0;
    const climbArcY = !isClinging && climbP > 0 ? Math.sin(climbP * Math.PI) * 1.15 : 0;
    if (enemy.clingingSlot >= 0 && veh) {
      const sock = VEHICLE_CLINGER_SOCKETS[enemy.clingingSlot] ?? VEHICLE_CLINGER_SOCKETS[0];
      if (sock) {
        const sinV = Math.sin(veh.yaw);
        const cosV = Math.cos(veh.yaw);
        const rattle = Math.sin(t * 28 + enemy.id) * 0.04;
        slot.root.position.set(
          veh.x + sock.x * cosV + sock.z * sinV,
          veh.y - veh.mudDepth * 0.14 + sock.y + rattle,
          veh.z - sock.x * sinV + sock.z * cosV,
        );
        slot.root.rotation.set(0.18, veh.yaw + sock.localYaw, 0);
      }
    } else {
      slot.root.position.set(
        enemy.x,
        enemy.y + emergeYOffset + gaitBobY + goonLiftY + climbArcY,
        enemy.z,
      );
      slot.root.rotation.set(0, enemy.yaw, 0);
    }

    const animActive =
      !skipLimbAnim ||
      isEmerging ||
      isClinging ||
      climbP > 0 ||
      enemy.attackAnimSec > 0 ||
      goonSlamWindup ||
      goonSlamRecover;

    if (!animActive && !slot.bodyPivot) {
      slot.root.scaling.setAll(1);
    }

    if (slot.skeletal.hasSkeletalRig) {
      const isAttacking =
        enemy.attackAnimSec > 0 || goonSlamWindup || goonSlamRecover || isClinging;
      const moveSpeed = Math.hypot(enemy.vx, enemy.vz);
      const walkPhaseDelta = slot.posInitialized
        ? Math.abs(enemy.walkPhase - slot.prevWalkPhase)
        : 0;
      const movedDist = slot.posInitialized
        ? Math.hypot(enemy.x - slot.lastPosX, enemy.z - slot.lastPosZ)
        : 0;
      const firstActiveSync = !slot.posInitialized;
      slot.groundSpeed = firstActiveSync
        ? moveSpeed
        : smoothGroundSpeed(slot.groundSpeed, movedDist, dtSec);
      slot.posInitialized = true;
      slot.lastPosX = enemy.x;
      slot.lastPosZ = enemy.z;
      slot.prevWalkPhase = enemy.walkPhase;

      const hasMotion =
        !isEmerging &&
        (moveSpeed > 0.08 || walkPhaseDelta > 1e-4 || movedDist > 1e-4 || climbP > 0);
      if (isEmerging) {
        slot.walkHoldSec = 0;
      } else if (hasMotion) {
        slot.walkHoldSec = WALK_HOLD_HYSTERESIS_SEC;
      } else if (
        firstActiveSync &&
        dtSec === 0 &&
        !isAttacking &&
        enemy.walkPhase > 0 &&
        isCombatMode
      ) {
        slot.walkHoldSec = WALK_HOLD_HYSTERESIS_SEC;
      } else if (dtSec > 0 && slot.walkHoldSec > 0) {
        slot.walkHoldSec = Math.max(0, slot.walkHoldSec - dtSec);
      }

      if (!animActive) {
        stopSkeletalAnim(slot.skeletal);
      } else {
        const isMoving = !isEmerging && (hasMotion || slot.walkHoldSec > 0);
        const walkSpeedRatio = walkPlaybackRatio(
          slot.groundSpeed,
          MODEL_WALK_STRIDE_MPS[`zombie-${kind}`],
          1,
          kind === "sprinter"
            ? 1.55
            : kind === "stalker" || kind === "snare"
              ? 1.25
              : kind === "goon" || kind === "nuker"
                ? 0.9
                : 1.05,
        );
        if (isAttacking) {
          const atkSpeed = kind === "sprinter" ? 1.25 : kind === "goon" ? 0.95 : 1.1;
          applySkeletalClip(slot.skeletal, "attack", atkSpeed, enemy.id);
        } else if (isMoving) {
          applySkeletalClip(slot.skeletal, "walk", walkSpeedRatio, enemy.id);
        } else {
          applySkeletalClip(slot.skeletal, "idle", 1.0, enemy.id);
        }
      }
    }

    if (animActive) {
      const swing = Math.sin(enemy.walkPhase);
      const bob = Math.abs(Math.cos(enemy.walkPhase));
      const armSwingAmp =
        kind === "sprinter"
          ? 0.34
          : kind === "goon"
            ? 0.26
            : kind === "roamer"
              ? 0.24
              : kind === "spitter"
                ? 0.2
                : 0.18;
      const legStrideAmp =
        kind === "sprinter"
          ? 0.72
          : kind === "roamer"
            ? 0.54
            : kind === "spitter"
              ? 0.5
              : kind === "goon"
                ? 0.46
                : 0.44;
      const staggerW = enemy.staggerSec > 0 ? Math.min(1, enemy.staggerSec / 0.24) : 0;
      const hitKick = enemy.hitFlashSec > 0 && staggerW === 0 ? -0.16 : 0;
      const stagPitch = enemy.staggerPitch * staggerW + hitKick;
      const stagYaw = enemy.staggerYaw * staggerW;

      let atkPitch = 0;
      let atkYaw = 0;
      let atkArmL = 0;
      let atkArmR = 0;
      let goonSlamShudder = 0;
      let spitterRecoil = 0;
      let spitterSwell = 0;
      if (!isEmerging && goonSlamWindup) {
        atkPitch = -0.34 * goonWindP;
        atkArmL = -2.15 * goonWindP;
        atkArmR = -2.15 * goonWindP;
        goonSlamShudder = Math.sin(t * 42 + enemy.id) * 0.065 * goonWindP;
      } else if (!isEmerging && goonSlamRecover) {
        atkPitch = 0.58 * goonRecRemain;
        atkArmL = 0.38 * goonRecRemain;
        atkArmR = 0.38 * goonRecRemain;
      } else if (!isEmerging && enemy.attackAnimSec > 0) {
        const atkPhase =
          1 - Math.max(0, Math.min(1, enemy.attackAnimSec / ATTACK_ANIM_DURATION_SEC));
        if (kind === "spitter") {
          if (atkPhase < 0.42) {
            const w = atkPhase / 0.42;
            spitterRecoil = -0.38 * w;
            spitterSwell = 0.52 * w;
          } else {
            const s = (atkPhase - 0.42) / 0.58;
            spitterRecoil = -0.38 * (1 - s) + 0.34 * Math.sin(s * Math.PI);
            spitterSwell = 0.52 * (1 - s);
          }
          atkPitch = spitterRecoil;
        } else if (atkPhase < 0.32) {
          const w = atkPhase / 0.32;
          atkPitch = -0.22 * w;
          atkYaw = 0.3 * w * handedness;
          atkArmL = 0.5 * w;
          atkArmR = 0.36 * w;
        } else {
          const s = Math.sin(((atkPhase - 0.32) / 0.68) * Math.PI);
          atkPitch = 0.42 * s;
          atkYaw = -0.36 * s * handedness;
          atkArmL = -0.92 * s;
          atkArmR = -0.78 * s;
        }
      }

      const emergePitch = isEmerging ? (1 - emergeE) * 0.45 : 0;
      const emergeRoll = isEmerging
        ? Math.sin(emergeP * Math.PI * 2 + enemy.id) * 0.22 * (1 - emergeP)
        : 0;
      const emergeClaw = isEmerging ? Math.sin(emergeP * Math.PI * 3) * 0.28 * (1 - emergeE) : 0;

      // Nuker proximity frenzy quiver & bio-orb swell
      let nukerProx = 0;
      if (kind === "nuker") {
        const dist = Math.hypot(enemy.x - targetX, enemy.z - targetZ);
        if (dist < NUKER_PROXIMITY_RADIUS) {
          nukerProx = 1 - dist / NUKER_PROXIMITY_RADIUS;
        }
      }
      const proxQuiver = nukerProx > 0 ? Math.sin(t * 36 + enemy.id) * 0.06 * nukerProx : 0;

      const climbPitch = climbP > 0 ? Math.sin(climbP * Math.PI) * 0.46 : 0;
      const clingClawL = isClinging ? Math.sin(t * 18 + enemy.id) * 0.55 - 0.85 : 0;
      const clingClawR = isClinging ? Math.cos(t * 18 + enemy.id) * 0.55 - 0.85 : 0;
      if (slot.bodyPivot) {
        slot.bodyPivot.rotation.set(
          crouchLean + bob * 0.05 + emergePitch + climbPitch + atkPitch + stagPitch,
          -(swing * 0.08 + idSkew * 0.45 + atkYaw + stagYaw * 0.65),
          -(
            swing * 0.09 +
            idSkew * 0.5 +
            emergeRoll +
            proxQuiver +
            goonSlamShudder -
            stagYaw * 0.45
          ),
        );
        // Directional hit stagger replaces uniform 1.09 balloon scaling
        slot.bodyPivot.scaling.set(1, 1, 1);
      } else if (slot.skeletal.hasSkeletalRig) {
        // Skeletally animated zombie: bone animations drive stride/attack; keep only emerge, climb & hit stagger on root
        if (!isClinging) {
          slot.root.rotation.set(
            emergePitch * 0.5 + climbPitch * 0.6 + stagPitch * 0.7,
            enemy.yaw - stagYaw * 0.45,
            -(emergeRoll * 0.5 - stagYaw * 0.3),
          );
        }
        if (enemy.hitFlashSec > 0) {
          slot.root.scaling.set(1.025, 0.975, 1.025);
        } else {
          slot.root.scaling.set(1, 1, 1);
        }
      } else {
        // Single-mesh organic Hunyuan3D locomotion: smooth full-body gait lean, sway, attack lunge & hit stagger
        if (!isClinging) {
          slot.root.rotation.set(
            crouchLean * 0.45 +
              bob * 0.045 +
              emergePitch * 0.65 +
              climbPitch * 0.72 +
              atkPitch * 0.78 +
              stagPitch * 0.88,
            enemy.yaw - (swing * 0.075 + idSkew * 0.25 + atkYaw * 0.7 + stagYaw * 0.55),
            -(
              swing * 0.095 +
              idSkew * 0.25 +
              emergeRoll +
              proxQuiver +
              goonSlamShudder -
              stagYaw * 0.42
            ),
          );
        }
        if (enemy.hitFlashSec > 0) {
          slot.root.scaling.set(1.035, 0.965, 1.035);
        } else {
          slot.root.scaling.set(1, 1, 1);
        }
      }
      if (slot.head) {
        slot.head.rotation.set(
          -crouchLean * 0.56 -
            emergePitch * 0.6 +
            spitterRecoil * 1.15 +
            Math.sin(t * 4.8 + enemy.id) * 0.06 +
            stagPitch * 1.15,
          -(Math.sin(t * 2.5 + enemy.id * 1.7) * 0.14 + idSkew * 0.55 + stagYaw * 0.85),
          -(Math.cos(t * 3.1 + enemy.id * 1.3) * 0.09 + idSkew * 0.85 - stagYaw * 0.35),
        );
      }
      const emergeArmRelax = isEmerging ? Math.pow(emergeP, 1.6) : 1;
      if (slot.armLeft) {
        const pitchL = isClinging
          ? clingClawL
          : isEmerging
            ? -2.42 * (1 - emergeArmRelax) +
              (armReach + handedness * 0.14 + idSkew) * emergeArmRelax +
              emergeClaw
            : armReach + handedness * 0.14 + idSkew + swing * armSwingAmp + atkArmL;
        slot.armLeft.rotation.set(
          pitchL + stagPitch * 0.45,
          -(armSplayYaw + idSkew * 0.25),
          -(armSplayRoll + Math.abs(idSkew) * 0.2),
        );
      }
      if (slot.armRight) {
        const pitchR = isClinging
          ? clingClawR
          : isEmerging
            ? -2.36 * (1 - emergeArmRelax) +
              (armReach - handedness * 0.14 - idSkew * 0.7) * emergeArmRelax -
              emergeClaw
            : armReach - handedness * 0.14 - idSkew * 0.7 - swing * armSwingAmp + atkArmR;
        slot.armRight.rotation.set(
          pitchR + stagPitch * 0.45,
          armSplayYaw - idSkew * 0.25,
          armSplayRoll + Math.abs(idSkew) * 0.2,
        );
      }
      if (slot.legLeft) {
        slot.legLeft.rotation.set(isEmerging ? 0.14 * (1 - emergeE) : swing * legStrideAmp, 0, 0);
      }
      if (slot.legRight) {
        slot.legRight.rotation.set(
          isEmerging ? -0.14 * (1 - emergeE) : -swing * legStrideAmp,
          0,
          0,
        );
      }

      if (slot.nukerSac) {
        const sacFreq = 11 + nukerProx * 12;
        const sacAmp = 0.16 + nukerProx * 0.08;
        const sacPulse = 0.96 + nukerProx * 0.36 + Math.sin(t * sacFreq + enemy.id) * sacAmp;
        slot.nukerSac.scaling.set(sacPulse, sacPulse, sacPulse);
      }
      if (slot.spitterSac) {
        const spitPulse = 0.94 + spitterSwell + Math.sin(t * 8.5 + enemy.id) * 0.14;
        slot.spitterSac.scaling.set(spitPulse, spitPulse, spitPulse);
      }
      if (slot.crystalCrown) {
        const crownPulse = 1 + Math.sin(t * 7.5 + enemy.id) * 0.09 + goonWindP * 0.34;
        slot.crystalCrown.scaling.set(crownPulse, crownPulse, crownPulse);
      }
      if (slot.skunkTank && enemy.tankIntact) {
        const tankPulse = 0.96 + Math.sin(t * 6.5 + enemy.id) * 0.08;
        slot.skunkTank.scaling.set(tankPulse, tankPulse, tankPulse);
      }
      if (slot.snareVines) {
        const vinePulse = 0.96 + Math.sin(t * 9.0 + enemy.id) * 0.1;
        slot.snareVines.scaling.set(vinePulse, vinePulse, vinePulse);
      }
      if (slot.stalkerEye) {
        const eyeBoost = enemy.stalkerTelegraphSec > 0 ? 1.38 : 1.0;
        const eyePulse = eyeBoost + Math.sin(t * 14 + enemy.id) * 0.12;
        slot.stalkerEye.scaling.set(eyePulse, eyePulse, eyePulse);
      }
    }

    const burning = enemy.burnSec > 0;
    if (slot.burnEnabled !== burning) {
      slot.burnEnabled = burning;
      slot.burnHalo.setEnabled(burning);
    }
    if (burning) {
      const flickerW = 0.92 + Math.sin(t * 17 + enemy.id * 1.7) * 0.12;
      const flickerH = 0.96 + Math.cos(t * 21 + enemy.id * 2.3) * 0.16;
      slot.burnHalo.scaling.set(flickerW, flickerH, flickerW);
      slot.burnHalo.rotation.y = Math.sin(t * 9 + enemy.id) * 0.28;
    }
  }

  private acquireModelZombieSlot(
    enemy: EnemySimState,
    allowEvictCorpse: boolean,
  ): ModelZombieSlot | null {
    if (enemy.kind === "slob-boss") {
      return null;
    }
    const kind: RegularZombieKind = enemy.kind;
    const existing = this.enemyIdToModelSlot.get(enemy.id);
    if (existing && existing.kind === kind) {
      return existing.slot;
    }

    const pool = this.zombieModelPools[kind];
    for (let i = 0; i < pool.length; i += 1) {
      const slot = pool[i];
      if (slot && slot.assignedEnemyId === null) {
        slot.assignedEnemyId = enemy.id;
        slot.settledEnemyId = null;
        slot.prevWalkPhase = enemy.walkPhase;
        slot.walkHoldSec = 0;
        slot.lastPosX = enemy.x;
        slot.lastPosZ = enemy.z;
        slot.posInitialized = false;
        slot.root.scaling.setAll(1);
        stopSkeletalAnim(slot.skeletal);
        this.enemyIdToModelSlot.set(enemy.id, { kind, slot });
        return slot;
      }
    }

    if (allowEvictCorpse) {
      for (let i = 0; i < pool.length; i += 1) {
        const slot = pool[i];
        if (
          slot &&
          slot.assignedEnemyId !== null &&
          !this.seenEnemyIdsScratch.has(slot.assignedEnemyId)
        ) {
          const evictedId = slot.assignedEnemyId;
          this.enemyIdToModelSlot.delete(evictedId);
          this.corpseShadowCache.delete(evictedId);
          slot.assignedEnemyId = enemy.id;
          slot.settledEnemyId = null;
          slot.prevWalkPhase = enemy.walkPhase;
          slot.walkHoldSec = 0;
          slot.lastPosX = enemy.x;
          slot.lastPosZ = enemy.z;
          slot.posInitialized = false;
          slot.root.scaling.setAll(1);
          stopSkeletalAnim(slot.skeletal);
          this.enemyIdToModelSlot.set(enemy.id, { kind, slot });
          return slot;
        }
      }
    }

    return null;
  }

  /**
   * The boss's end: he buckles while his pustules burst one after another, goes down in a cloud of
   * dust, and the body stays where it fell until the mission is over.
   */
  private syncDyingBoss(enemy: EnemySimState, t: number): void {
    const age = enemy.deathElapsedSec;
    const total = enemy.deathDurationSec > 0.5 ? enemy.deathDurationSec : 3.5;
    const groundY = sampleTerrainHeight(enemy.x, enemy.z);
    this.bossPosInitialized = false;
    this.bossWalkHoldSec = 0;
    this.bossRoot.position.set(enemy.x, enemy.y, enemy.z);
    this.bossRoot.rotation.y = enemy.yaw;
    this.bossBodyPivot.scaling.setAll(1);

    const clip = this.bossSkeletal.deathClips[0];
    let impactSec: number;
    if (clip) {
      applyDeathClip(this.bossSkeletal, clip, age);
      this.bossBodyPivot.position.y = 0;
      this.bossBodyPivot.rotation.set(0, 0, 0);
      impactSec = clipDurationSec(clip) * BOSS_DEATH_IMPACT_FRACTION;
    } else {
      // No death clip in the model: stagger, then topple onto his back
      stopSkeletalAnim(this.bossSkeletal);
      impactSec = total * 0.7;
      const stagger = Math.sin(age * 9) * 0.07 * Math.max(0, 1 - age / (impactSec * 0.6));
      const fall = Math.max(0, Math.min(1, (age - impactSec * 0.45) / (impactSec * 0.55)));
      this.bossBodyPivot.position.y = 0.5 * fall * fall;
      this.bossBodyPivot.rotation.set(-1.45 * fall * fall, 0, stagger);
    }
    this.placeContactShadow(enemy.x, enemy.z, 3.6, 0.036);

    const alight = Math.max(0, 1 - age / total);
    if (alight > 0) {
      this.pushPustuleGlow(0.55 * alight * (0.7 + 0.3 * Math.sin(t * 21)));
    }

    // Pustules go off in sequence while he is still on his feet
    for (let k = 0; k < BOSS_DEATH_BURSTS; k += 1) {
      const u = (age - 0.12 - (k * impactSec) / BOSS_DEATH_BURSTS) / 0.75;
      if (u <= 0 || u >= 1) continue;
      const node = this.bossPustuleNodes[k % 2];
      const offset = PUSTULE_GLOW_OFFSETS[k % 2];
      if (node) {
        node.getWorldMatrix().getTranslationToRef(this.turretMuzzlePos);
      } else {
        const lx = offset?.x ?? 0;
        const lz = offset?.z ?? 0;
        const sinY = Math.sin(enemy.yaw);
        const cosY = Math.cos(enemy.yaw);
        this.turretMuzzlePos.set(
          enemy.x + lx * cosY + lz * sinY,
          enemy.y + (offset?.y ?? 2),
          enemy.z - lx * sinY + lz * cosY,
        );
      }
      this.turretMuzzlePos.y -= k * 0.22;
      const at = this.turretMuzzlePos;
      const open = 1 - Math.pow(1 - Math.min(1, u / 0.4), 3);
      const sag = 1.6 * u * u;
      for (let s = 0; s < 4; s += 1) {
        const ang = k * 2.4 + s * 1.57;
        this.pushGoo(
          at.x + Math.cos(ang) * open * 0.5,
          at.y + 0.3 * open - sag,
          at.z + Math.sin(ang) * open * 0.5,
          0.4 + open * 1.1,
          0,
          0,
          0,
          0,
          ang,
          GORE_FRAME_SPLASH + ((k + s) % GORE_SPLASH_FRAMES),
          0.1 + u * 0.8,
          s === 0 ? BLOOD_TINT.toxic : BLOOD_TINT.crimson,
          0.95 * Math.min(1, (1 - u) * 3),
        );
      }
      for (let d = 0; d < 9; d += 1) {
        const ang = k * 1.1 + d * GOLDEN_ANGLE_RAD;
        const out = (1.6 + (d % 3) * 1.1) * u * 0.75;
        const rise = 2.6 + (d % 4) * 0.7;
        const secs = u * 0.75;
        const vy = rise - 13 * secs;
        const speed = this.setUnitVelocity(Math.cos(ang) * 2.4, vy, Math.sin(ang) * 2.4);
        this.pushGoo(
          at.x + Math.cos(ang) * out,
          at.y + rise * secs - 6.5 * secs * secs,
          at.z + Math.sin(ang) * out,
          0.2,
          this.scratchVel.x,
          this.scratchVel.y,
          this.scratchVel.z,
          0.3 + speed * 0.05,
          0,
          GORE_FRAME_STREAK + (d % GORE_STREAK_FRAMES),
          0.14 + u * 0.4,
          d % 3 === 0 ? BLOOD_TINT.toxic : BLOOD_TINT.crimson,
          1,
        );
      }
    }

    // Dust thrown out sideways when the body lands
    const dust = (age - impactSec) / 1.5;
    if (dust > 0 && dust < 1) {
      for (let d = 0; d < 34; d += 1) {
        const ang = d * GOLDEN_ANGLE_RAD;
        const r = 0.8 + (d % 5) * 0.35 + (1 - Math.pow(1 - dust, 2.4)) * (2.2 + (d % 4) * 0.5);
        const x = enemy.x + Math.cos(ang) * r;
        const z = enemy.z + Math.sin(ang) * r;
        this.pushGoo(
          x,
          sampleTerrainHeight(x, z) + 0.3 + dust * 0.6,
          z,
          1.2 + dust * (2 + (d % 3) * 0.5),
          0,
          0,
          0,
          0,
          ang + dust,
          GORE_FRAME_PUFF + (d % GORE_PUFF_FRAMES),
          0.03 + dust * 0.45,
          d % 3 === 0 ? DUST_TINT : SLAM_DUST_TINT,
          0.7 * (1 - dust),
        );
      }
    }

    // What leaks out of him spreads under the body and stays
    const pool = Math.max(0, Math.min(1, (age - impactSec * 0.6) / 2.6));
    if (pool > 0) {
      this.orientToTerrainNormal(enemy.x, enemy.z, enemy.yaw + 0.7, this.thinRotScratch);
      const size = 6.4 * (0.45 + 0.55 * (1 - (1 - pool) * (1 - pool)));
      this.groundSplats.push(
        enemy.x,
        groundY + GROUND_SPLAT_LIFT_M,
        enemy.z,
        this.thinRotScratch,
        size,
        size,
        GORE_FRAME_SPLASH,
        0.5 - pool * 0.42,
        0,
        BLOOD_TINT.crimson.r * GROUND_SPLAT_GAIN,
        BLOOD_TINT.crimson.g * GROUND_SPLAT_GAIN,
        BLOOD_TINT.crimson.b * GROUND_SPLAT_GAIN,
        0.96,
      );
    }
  }

  private syncEnemiesAndBoss(sim: EntitiesSimState, dtSec: number, t: number): void {
    const isCombatMode = sim.mode === "playing";
    let zombieIdx = 0;
    let goonSlamRingIdx = 0;
    let goonHazeCount = 0;
    let skunkAuraIdx = 0;
    let snareTetherIdx = 0;
    let stalkerLaserIdx = 0;
    let zombieLodCount = 0;
    let corpseLodCount = 0;
    let bossVisible = false;
    let bossSlamRingOn = false;
    let bossSlamDiscOn = false;
    let bossStunArcsOn = false;

    const targetX = sim.player.inVehicle ? sim.vehicle.x : sim.player.x;
    const targetZ = sim.player.inVehicle ? sim.vehicle.z : sim.player.z;

    // Camera basis for distance, frustum-dot corpse culling, and mid-distance zombie LOD
    const cam = this.scene.activeCamera;
    const hasCam = Boolean(cam);
    let camX = targetX;
    let camZ = targetZ;
    let camFwdX = 0;
    let camFwdZ = 1;
    if (cam) {
      camX = cam.position.x;
      camZ = cam.position.z;
      cam.getDirectionToRef(FORWARD_AXIS, this.scratchCamForward);
      const fLen = Math.hypot(this.scratchCamForward.x, this.scratchCamForward.z);
      if (fLen > 1e-4) {
        camFwdX = this.scratchCamForward.x / fLen;
        camFwdZ = this.scratchCamForward.z / fLen;
      }
    }

    const isCataclysmFog = this.scene.fogMode !== 0 && this.scene.fogDensity >= 0.01;
    const zombieFarCullDistSq = isCataclysmFog
      ? ZOMBIE_FAR_CULL_CATACLYSM_DIST_SQ
      : ZOMBIE_FAR_CULL_DIST_SQ;

    let regularVisibleCount = 0;
    for (let i = 0; i < sim.enemies.length; i += 1) {
      const enemy = sim.enemies[i];
      if (!enemy || enemy.kind === "slob-boss" || (!enemy.alive && enemy.ragdollSec <= 0)) {
        continue;
      }
      regularVisibleCount += 1;
    }
    const sniperScopeActive =
      !sim.player.inVehicle &&
      sim.player.activeWeapon === "mk110-sniper" &&
      sim.player.adsBlend > 0.72;
    const enableMidDistLod = hasCam && (isCataclysmFog || regularVisibleCount > 4);
    const baseZombieLodDistSq = isCataclysmFog ? ZOMBIE_LOD_CATACLYSM_DIST_SQ : ZOMBIE_LOD_DIST_SQ;
    const zombieLodDistSq = enableMidDistLod
      ? sniperScopeActive
        ? baseZombieLodDistSq * ZOMBIE_SNIPER_LOD_MULT_SQ
        : baseZombieLodDistSq
      : zombieFarCullDistSq;
    const baseCorpseFullDistSq = isCataclysmFog
      ? CORPSE_FULL_CATACLYSM_DIST_SQ
      : CORPSE_FULL_DIST_SQ;
    const corpseFullDistSq = enableMidDistLod
      ? sniperScopeActive
        ? baseCorpseFullDistSq * ZOMBIE_SNIPER_LOD_MULT_SQ
        : baseCorpseFullDistSq
      : zombieFarCullDistSq;
    const scopeDetailMultSq = sniperScopeActive ? ZOMBIE_SNIPER_LOD_MULT_SQ : 1;
    const zombieEyeCullDistSq = sniperScopeActive
      ? ZOMBIE_EYE_CULL_DIST_SQ * ZOMBIE_SNIPER_LOD_MULT_SQ
      : ZOMBIE_EYE_CULL_DIST_SQ;

    const useModels = this.zombiesUsingModels;
    if (useModels) {
      // Pass 0a: Select the CORPSE_FULL_CAP nearest visible corpses for full .glb rendering;
      // hide corpses behind the camera frustum (dot < -0.25) and route distant/overflow corpses to the 1-mesh LOD batch!
      this.fullCorpseEnemyIdsScratch.clear();
      let candCount = 0;
      for (let i = 0; i < sim.enemies.length; i += 1) {
        const enemy = sim.enemies[i];
        if (!enemy || enemy.alive || enemy.ragdollSec <= 0 || enemy.kind === "slob-boss") {
          continue;
        }
        const edx = enemy.x - targetX;
        const edz = enemy.z - targetZ;
        if (edx * edx + edz * edz > zombieFarCullDistSq) {
          continue;
        }
        const cdx = enemy.x - camX;
        const cdz = enemy.z - camZ;
        const cDistSq = cdx * cdx + cdz * cdz;
        if (cDistSq > corpseFullDistSq) {
          continue;
        }
        if (hasCam && cDistSq > 2.25) {
          const dot = cdx * camFwdX + cdz * camFwdZ;
          if (dot < CORPSE_BEHIND_CAM_DOT * Math.sqrt(cDistSq)) {
            continue;
          }
        }
        if (candCount < this.corpseCandidateIndices.length) {
          this.corpseCandidateIndices[candCount] = i;
          this.corpseCandidateDistSq[candCount] = cDistSq;
          candCount += 1;
        }
      }
      const pickCount = Math.min(CORPSE_FULL_CAP, candCount);
      for (let k = 0; k < pickCount; k += 1) {
        let bestIdx = k;
        let bestDist = this.corpseCandidateDistSq[k] ?? Number.POSITIVE_INFINITY;
        for (let j = k + 1; j < candCount; j += 1) {
          const d = this.corpseCandidateDistSq[j] ?? Number.POSITIVE_INFINITY;
          if (d < bestDist) {
            bestDist = d;
            bestIdx = j;
          }
        }
        const chosenEnemyIdx = this.corpseCandidateIndices[bestIdx] ?? -1;
        if (bestIdx !== k) {
          this.corpseCandidateIndices[bestIdx] = this.corpseCandidateIndices[k] ?? -1;
          this.corpseCandidateDistSq[bestIdx] = this.corpseCandidateDistSq[k] ?? 0;
          this.corpseCandidateIndices[k] = chosenEnemyIdx;
          this.corpseCandidateDistSq[k] = bestDist;
        }
        const chosen = chosenEnemyIdx >= 0 ? sim.enemies[chosenEnemyIdx] : undefined;
        if (chosen) {
          this.fullCorpseEnemyIdsScratch.add(chosen.id);
        }
      }

      // Pass 0b: Track full-.glb alive IDs (<= 22m / <= 18m Cataclysm) + capped close corpses,
      // then release any pinned .glb slots whose enemy expired, left full-detail range, or exceeded the corpse cap!
      this.seenEnemyIdsScratch.clear();
      this.seenEnemyKindScratch.clear();
      for (let i = 0; i < sim.enemies.length; i += 1) {
        const enemy = sim.enemies[i];
        if (!enemy || enemy.kind === "slob-boss") {
          continue;
        }
        const edx = enemy.x - targetX;
        const edz = enemy.z - targetZ;
        if (edx * edx + edz * edz > zombieFarCullDistSq) {
          continue;
        }
        if (enemy.alive) {
          const cdx = enemy.x - camX;
          const cdz = enemy.z - camZ;
          const cDistSq = cdx * cdx + cdz * cdz;
          if (cDistSq <= zombieLodDistSq || enemy.clingingSlot >= 0) {
            this.seenEnemyIdsScratch.add(enemy.id);
            this.seenEnemyKindScratch.set(enemy.id, enemy.kind);
          }
        } else if (enemy.ragdollSec > 0 && this.fullCorpseEnemyIdsScratch.has(enemy.id)) {
          this.seenEnemyKindScratch.set(enemy.id, enemy.kind);
        }
      }

      for (const [enemyId, entry] of this.enemyIdToModelSlot) {
        if (this.seenEnemyKindScratch.get(enemyId) !== entry.kind) {
          const slot = entry.slot;
          slot.assignedEnemyId = null;
          slot.settledEnemyId = null;
          slot.prevWalkPhase = 0;
          slot.walkHoldSec = 0;
          slot.lastPosX = 0;
          slot.lastPosZ = 0;
          slot.posInitialized = false;
          slot.root.scaling.setAll(1);
          stopSkeletalAnim(slot.skeletal);
          if (slot.active) {
            slot.active = false;
            slot.root.setEnabled(false);
          }
          this.enemyIdToModelSlot.delete(enemyId);
          this.corpseShadowCache.delete(enemyId);
        }
      }
    }

    // Pass 1: Prioritize alive enemies & Slob Boss
    let activeSkinnedZombieTicks = 0;
    for (let i = 0; i < sim.enemies.length; i += 1) {
      const enemy = sim.enemies[i];
      if (enemy && !enemy.alive && enemy.kind === "slob-boss" && enemy.deathElapsedSec > 0) {
        bossVisible = true;
        this.syncDyingBoss(enemy, t);
        continue;
      }
      if (!enemy || !enemy.alive) {
        continue;
      }
      if (enemy.kind === "slob-boss") {
        bossVisible = true;
        const bossGroundY = sampleTerrainHeight(enemy.x, enemy.z);
        const bossEmerging = enemy.emergeSec > 0 && enemy.emergeDurationSec > 0.01;
        const bossEmergeP = bossEmerging
          ? Math.max(0, Math.min(1, 1 - enemy.emergeSec / enemy.emergeDurationSec))
          : 1;
        const bossEmergeE = bossEmerging ? 1 - Math.pow(1 - bossEmergeP, 2.4) : 1;
        const bossEmergeYOffset = bossEmerging ? -2.6 * (1 - bossEmergeE) : 0;
        this.bossRoot.position.set(enemy.x, enemy.y + bossEmergeYOffset, enemy.z);
        this.bossRoot.rotation.y = enemy.yaw;
        this.placeContactShadow(enemy.x, enemy.z, 3.25 * (0.4 + 0.6 * bossEmergeE), 0.036);

        // Slob Boss locomotion + telegraphed Ground Slam & Bull Rush animations
        let pivotY = Math.abs(Math.sin(enemy.walkPhase)) * 0.14;
        let pivotPitch = enemy.attackCooldownSec > 1.05 ? 0.24 : 0.06;
        let pivotRoll = Math.sin(enemy.walkPhase) * 0.07;
        const atkKind = enemy.bossAttackKind;

        if (atkKind === "slam-windup") {
          const windupP = Math.max(
            0,
            Math.min(1, 1 - enemy.bossAttackTimerSec / BOSS_SLAM_WINDUP_SEC),
          );
          pivotY = 0.22 * windupP;
          pivotPitch = -0.24 - 0.18 * windupP;
          pivotRoll = Math.sin(t * 38) * 0.045 * windupP;

          bossSlamRingOn = true;
          bossSlamDiscOn = true;
          const warnScale = Math.max(1.2, BOSS_SLAM_RADIUS * (0.45 + 0.55 * windupP));
          this.bossSlamRingMesh.position.set(enemy.x, bossGroundY + 0.12, enemy.z);
          this.bossSlamRingMesh.scaling.set(warnScale, 1.2, warnScale);
          if (this.bossSlamRingMesh.rotationQuaternion) {
            this.orientToTerrainNormal(
              enemy.x,
              enemy.z,
              t * 1.2,
              this.bossSlamRingMesh.rotationQuaternion,
            );
          }
          this.bossSlamRingMat.emissiveColor.copyFrom(this.bossSlamWarnColor);
          this.bossSlamRingMat.alpha = 0.45 + 0.4 * Math.abs(Math.sin(t * 14));

          this.bossSlamDiscMesh.position.set(enemy.x, bossGroundY + 0.075, enemy.z);
          this.bossSlamDiscMesh.scaling.set(BOSS_SLAM_RADIUS, 1, BOSS_SLAM_RADIUS);
          if (this.bossSlamDiscMesh.rotationQuaternion) {
            this.orientToTerrainNormal(
              enemy.x,
              enemy.z,
              0,
              this.bossSlamDiscMesh.rotationQuaternion,
            );
          }
          this.bossSlamDiscMat.alpha = 0.1 + 0.16 * windupP;
        } else if (atkKind === "slam-recover") {
          const remain = Math.max(0, Math.min(1, enemy.bossAttackTimerSec / BOSS_SLAM_RECOVER_SEC));
          const progress = 1 - remain;
          pivotY = -0.1 * remain;
          pivotPitch = 0.08 + 0.42 * remain;
          pivotRoll = 0;

          bossSlamRingOn = true;
          const shockScale = 1.8 + progress * (BOSS_SLAM_RADIUS + 2.2);
          this.bossSlamRingMesh.position.set(enemy.x, bossGroundY + 0.18, enemy.z);
          this.bossSlamRingMesh.scaling.set(shockScale, 1.8 + progress * 1.4, shockScale);
          if (this.bossSlamRingMesh.rotationQuaternion) {
            this.orientToTerrainNormal(
              enemy.x,
              enemy.z,
              0,
              this.bossSlamRingMesh.rotationQuaternion,
            );
          }
          this.bossSlamRingMat.emissiveColor.copyFrom(this.bossSlamImpactColor);
          this.bossSlamRingMat.alpha = Math.max(0.02, remain * remain * 0.92);
        } else if (atkKind === "charge-windup") {
          pivotY = -0.14;
          pivotPitch = 0.34;
          pivotRoll = Math.sin(t * 42) * 0.065;
        } else if (atkKind === "charge-rush") {
          pivotY = Math.abs(Math.sin(enemy.walkPhase)) * 0.24;
          pivotPitch = 0.48;
          pivotRoll = Math.sin(enemy.walkPhase) * 0.14;

          const dirX = enemy.bossChargeDirX;
          const dirZ = enemy.bossChargeDirZ;
          const rightX = dirZ;
          const rightZ = -dirX;
          for (let d = 0; d < MAX_POOLED_BOSS_DUST; d += 1) {
            const phase = (t * 3.1 + d / MAX_POOLED_BOSS_DUST) % 1;
            const side = (d & 1) === 0 ? -1 : 1;
            const back = 0.9 + phase * 3.8;
            const lat = side * (0.65 + phase * 1.15);
            const dx = enemy.x - dirX * back + rightX * lat;
            const dz = enemy.z - dirZ * back + rightZ * lat;
            this.pushGoo(
              dx,
              sampleTerrainHeight(dx, dz) + 0.25 + phase * 1.1 - 0.55 * phase * phase,
              dz,
              0.8 + phase * 1.5,
              0,
              0,
              0,
              0,
              d * 1.9 + phase,
              GORE_FRAME_PUFF + (d % GORE_PUFF_FRAMES),
              0.03 + phase * 0.4,
              d % 3 === 0 ? MUD_TINT : DUST_TINT,
              0.75 * Math.sin(phase * Math.PI),
            );
          }
        } else if (atkKind === "charge-stun") {
          pivotY = -0.22;
          pivotPitch = 0.36;
          pivotRoll = Math.sin(t * 4.6) * 0.15;
          bossStunArcsOn = true;
          for (let a = 0; a < this.bossStunArcs.length; a += 1) {
            const arc = this.bossStunArcs[a];
            if (!arc) continue;
            if (!arc.isEnabled()) arc.setEnabled(true);
            const side = a === 0 ? -1 : 1;
            const ang = t * 18 + a * 3.1;
            this.orientSegment(
              arc,
              side * 0.85,
              3.55,
              0.3,
              side * (1.2 + Math.cos(ang) * 0.45),
              1.6 + Math.sin(ang * 1.3) * 0.5,
              0.2 + Math.sin(ang) * 0.45,
              1.1,
            );
          }
        } else if (atkKind === "artillery-windup") {
          const windP = Math.max(
            0,
            Math.min(1, 1 - enemy.bossAttackTimerSec / BOSS_ARTILLERY_WINDUP_SEC),
          );
          pivotY = 0.28 * windP;
          pivotPitch = -0.14 - 0.38 * windP;
          pivotRoll = Math.sin(t * 28) * 0.08 * windP;
        } else if (atkKind === "artillery-recover") {
          const recRemain = Math.max(
            0,
            Math.min(1, enemy.bossAttackTimerSec / BOSS_ARTILLERY_RECOVER_SEC),
          );
          pivotY = -0.14 * recRemain;
          pivotPitch = 0.36 * recRemain;
          pivotRoll = Math.sin(t * 14) * 0.05 * recRemain;
        }

        const flinchScale = enemy.hitFlashSec > 0 ? 1.04 : 1.0;
        if (this.bossSkeletal.hasSkeletalRig) {
          // Skeletal boss animation drives leg stride & club smash; zero rigid vertical bobbing!
          const bossAttacking =
            atkKind === "slam-windup" ||
            atkKind === "slam-recover" ||
            atkKind === "artillery-windup" ||
            atkKind === "artillery-recover" ||
            enemy.attackAnimSec > 0 ||
            enemy.attackCooldownSec > 1.05;
          const bossSpeed = Math.hypot(enemy.vx, enemy.vz);
          const bossPhaseDelta = this.bossPosInitialized
            ? Math.abs(enemy.walkPhase - this.bossPrevWalkPhase)
            : 0;
          const bossMovedDist = this.bossPosInitialized
            ? Math.hypot(enemy.x - this.bossLastPosX, enemy.z - this.bossLastPosZ)
            : 0;
          const bossFirstSync = !this.bossPosInitialized;
          this.bossGroundSpeed = bossFirstSync
            ? bossSpeed
            : smoothGroundSpeed(this.bossGroundSpeed, bossMovedDist, dtSec);
          this.bossPosInitialized = true;
          this.bossPrevWalkPhase = enemy.walkPhase;
          this.bossLastPosX = enemy.x;
          this.bossLastPosZ = enemy.z;

          const bossCanWalk = atkKind === "charge-rush" || (atkKind === "none" && !bossEmerging);
          const bossHasMotion =
            atkKind === "charge-rush" ||
            (bossCanWalk && (bossSpeed > 0.08 || bossPhaseDelta > 1e-4 || bossMovedDist > 1e-4));
          if (!bossCanWalk) {
            this.bossWalkHoldSec = 0;
          } else if (bossHasMotion) {
            this.bossWalkHoldSec = WALK_HOLD_HYSTERESIS_SEC;
          } else if (
            bossFirstSync &&
            dtSec === 0 &&
            !bossAttacking &&
            enemy.walkPhase > 0 &&
            isCombatMode
          ) {
            this.bossWalkHoldSec = WALK_HOLD_HYSTERESIS_SEC;
          } else if (dtSec > 0 && this.bossWalkHoldSec > 0) {
            this.bossWalkHoldSec = Math.max(0, this.bossWalkHoldSec - dtSec);
          }

          const bossWalking = bossCanWalk && (bossHasMotion || this.bossWalkHoldSec > 0);
          if (bossAttacking) {
            const atkRatio = atkKind === "slam-recover" ? 1.2 : 1.0;
            applySkeletalClip(this.bossSkeletal, "attack", atkRatio, enemy.id);
          } else if (bossWalking) {
            const walkRatio = walkPlaybackRatio(
              this.bossGroundSpeed,
              MODEL_WALK_STRIDE_MPS["slob-boss"],
              1,
              atkKind === "charge-rush" ? 1.45 : 0.95,
            );
            applySkeletalClip(this.bossSkeletal, "walk", walkRatio, enemy.id);
          } else {
            applySkeletalClip(this.bossSkeletal, "idle", 1.0, enemy.id);
          }
          this.bossBodyPivot.position.y = 0;
          const skeletalPitch =
            atkKind === "charge-rush" ? 0.16 : atkKind === "charge-stun" ? 0.18 : 0;
          const skeletalRoll = atkKind === "charge-stun" ? Math.sin(t * 4.6) * 0.08 : 0;
          this.bossBodyPivot.rotation.set(skeletalPitch, 0, skeletalRoll);
          this.bossBodyPivot.scaling.set(flinchScale, flinchScale, flinchScale);
        } else {
          this.bossBodyPivot.position.y = pivotY;
          this.bossBodyPivot.rotation.set(pivotPitch, 0, pivotRoll);
          this.bossBodyPivot.scaling.set(flinchScale, flinchScale, flinchScale);
        }

        this.pushPustuleGlow(
          enemy.hitFlashSec > 0
            ? 0.5
            : atkKind === "artillery-windup"
              ? 0.4 + Math.sin(t * 13) * 0.12
              : atkKind === "charge-stun"
                ? 0.34 + Math.sin(t * 13) * 0.08
                : 0.2 + Math.sin(t * 5) * 0.05,
        );
        continue;
      }

      const edx = enemy.x - targetX;
      const edz = enemy.z - targetZ;
      if (edx * edx + edz * edz > zombieFarCullDistSq) {
        continue;
      }

      if (
        enemy.kind === "goon" &&
        (enemy.bossAttackKind === "goon-slam-windup" ||
          enemy.bossAttackKind === "goon-slam-recover") &&
        goonSlamRingIdx < this.goonSlamRingSlots.length
      ) {
        const ringSlot = this.goonSlamRingSlots[goonSlamRingIdx];
        goonSlamRingIdx += 1;
        if (ringSlot) {
          const groundY = sampleTerrainHeight(enemy.x, enemy.z);
          if (!ringSlot.active) {
            ringSlot.active = true;
            ringSlot.mesh.setEnabled(true);
          }
          ringSlot.mesh.position.set(enemy.x, groundY + 0.11, enemy.z);
          if (ringSlot.mesh.rotationQuaternion) {
            this.orientToTerrainNormal(enemy.x, enemy.z, t * 1.5, ringSlot.mesh.rotationQuaternion);
          }
          if (enemy.bossAttackKind === "goon-slam-windup") {
            const windP = Math.max(
              0,
              Math.min(1, 1 - enemy.bossAttackTimerSec / GOON_SLAM_WINDUP_SEC),
            );
            const rScale = GOON_SLAM_RADIUS * (0.42 + 0.58 * windP);
            ringSlot.mesh.scaling.set(rScale, 1, rScale);
            ringSlot.mat.emissiveColor.copyFrom(this.bossSlamWarnColor);
            ringSlot.mat.alpha = 0.42 + 0.42 * Math.abs(Math.sin(t * 16));
          } else {
            const recRemain = Math.max(
              0,
              Math.min(1, enemy.bossAttackTimerSec / GOON_SLAM_RECOVER_SEC),
            );
            const recProg = 1 - recRemain;
            const shockR = GOON_SLAM_RADIUS * (0.75 + recProg * 0.72);
            ringSlot.mesh.scaling.set(shockR, 1, shockR);
            // The warning ring is orange; the impact itself is a dust front, not a ring of fire
            ringSlot.mat.emissiveColor.copyFrom(SLAM_FRONT_COLOR);
            ringSlot.mat.alpha = Math.max(0.02, recRemain * recRemain * 0.6);
          }
        }
      }

      // Warm amber directional rim-haze & smoky silhouette separation behind towering Goon brutes (0 extra lights!)
      if (enemy.kind === "goon" && goonHazeCount + 2 <= MAX_GOON_HAZE_INSTANCES) {
        const toCamX = camX - enemy.x;
        const toCamZ = camZ - enemy.z;
        const toCamLen = Math.hypot(toCamX, toCamZ) || 1;
        const backX = -toCamX / toCamLen;
        const backZ = -toCamZ / toCamLen;
        const pulse = 0.92 + Math.sin(t * 2.6 + enemy.id) * 0.08;
        // Primary warm golden-amber backlit shoulder rim haze (lifts dark Goon silhouette dramatically in OP 03 sniper ADS!)
        Quaternion.RotationYawPitchRollToRef(t * 0.25 + enemy.id, 0, 0, this.thinRotScratch);
        this.writeThinInstanceMatrix(
          this.goonRimHazeMatrices,
          goonHazeCount,
          3.4 * pulse,
          3.1 * pulse,
          3.4 * pulse,
          this.thinRotScratch,
          enemy.x + backX * 0.65,
          enemy.y + 1.85,
          enemy.z + backZ * 0.65,
        );
        const ci0 = goonHazeCount * 4;
        this.goonRimHazeColors[ci0] = 1.0;
        this.goonRimHazeColors[ci0 + 1] = 0.64;
        this.goonRimHazeColors[ci0 + 2] = 0.24;
        this.goonRimHazeColors[ci0 + 3] = 0.44;
        goonHazeCount += 1;

        // Low drifting smoky ground mist wisp hugging Goon's legs
        this.writeThinInstanceMatrix(
          this.goonRimHazeMatrices,
          goonHazeCount,
          4.2 * pulse,
          1.75,
          4.2 * pulse,
          this.thinRotScratch,
          enemy.x + backX * 0.35 + Math.sin(t * 1.1 + enemy.id) * 0.25,
          enemy.y + 0.72,
          enemy.z + backZ * 0.35,
        );
        const ci1 = goonHazeCount * 4;
        this.goonRimHazeColors[ci1] = 0.92;
        this.goonRimHazeColors[ci1 + 1] = 0.52;
        this.goonRimHazeColors[ci1 + 2] = 0.26;
        this.goonRimHazeColors[ci1 + 3] = 0.28;
        goonHazeCount += 1;
      }

      // Special Infected visual tells: Skunk buff aura, Snare vine tether, Stalker red targeting laser
      if (enemy.kind === "skunk" && enemy.tankIntact && skunkAuraIdx < this.skunkAuraSlots.length) {
        const auraSlot = this.skunkAuraSlots[skunkAuraIdx];
        skunkAuraIdx += 1;
        if (auraSlot) {
          const groundY = sampleTerrainHeight(enemy.x, enemy.z);
          if (!auraSlot.active) {
            auraSlot.active = true;
            auraSlot.mesh.setEnabled(true);
          }
          const auraR = 7.5 * (0.94 + Math.sin(t * 4.8 + enemy.id) * 0.06);
          auraSlot.mesh.position.set(enemy.x, groundY + 0.1, enemy.z);
          auraSlot.mesh.scaling.set(auraR, 1, auraR);
          if (auraSlot.mesh.rotationQuaternion) {
            this.orientToTerrainNormal(enemy.x, enemy.z, t * 0.5, auraSlot.mesh.rotationQuaternion);
          }
        }
      } else if (
        enemy.kind === "snare" &&
        (enemy.snareTargetPlayer || sim.player.snaredByEnemyId === enemy.id) &&
        snareTetherIdx < this.snareTetherSlots.length
      ) {
        const tetherSlot = this.snareTetherSlots[snareTetherIdx];
        snareTetherIdx += 1;
        if (tetherSlot) {
          const ok = this.orientSegment(
            tetherSlot.mesh,
            enemy.x,
            enemy.y + 1.35,
            enemy.z,
            sim.player.x,
            sim.player.y + 0.95,
            sim.player.z,
            0.075 + Math.sin(t * 22 + enemy.id) * 0.02,
          );
          if (tetherSlot.active !== ok) {
            tetherSlot.active = ok;
            tetherSlot.mesh.setEnabled(ok);
          }
        }
      } else if (
        enemy.kind === "stalker" &&
        enemy.stalkerTelegraphSec > 0 &&
        stalkerLaserIdx < this.stalkerLaserSlots.length
      ) {
        const laserSlot = this.stalkerLaserSlots[stalkerLaserIdx];
        stalkerLaserIdx += 1;
        if (laserSlot) {
          const urgency = Math.max(0, Math.min(1, 1 - enemy.stalkerTelegraphSec / 1.45));
          const thick = 0.022 + urgency * 0.024 + Math.sin(t * 36) * 0.004;
          const ok = this.orientSegment(
            laserSlot.mesh,
            enemy.x,
            enemy.y + 1.38,
            enemy.z,
            enemy.stalkerTargetX,
            enemy.stalkerTargetY,
            enemy.stalkerTargetZ,
            thick,
          );
          if (laserSlot.active !== ok) {
            laserSlot.active = ok;
            laserSlot.mesh.setEnabled(ok);
          }
        }
      }

      if (useModels) {
        const cdx = enemy.x - camX;
        const cdz = enemy.z - camZ;
        const cDistSq = cdx * cdx + cdz * cdz;
        const useLod = cDistSq > zombieLodDistSq && enemy.clingingSlot < 0;
        if (useLod) {
          // Distant alive zombie (> 22m, > 18m Cataclysm): render 1-mesh ~192-tri ThinInstance silhouette LOD!
          const behindCam =
            hasCam && cDistSq > 9 && cdx * camFwdX + cdz * camFwdZ < -0.35 * Math.sqrt(cDistSq);
          if (!behindCam && zombieLodCount < MAX_POOLED_ZOMBIES) {
            const isEmerging = enemy.emergeSec > 0 && enemy.emergeDurationSec > 0.01;
            const emergeP = isEmerging
              ? Math.max(0, Math.min(1, 1 - enemy.emergeSec / enemy.emergeDurationSec))
              : 1;
            const emergeY = isEmerging ? -1.65 * (1 - (1 - Math.pow(1 - emergeP, 2.4))) : 0;
            const bobY = isEmerging ? 0 : Math.abs(Math.sin(enemy.walkPhase)) * 0.055;
            const swayRoll = isEmerging ? 0 : Math.sin(enemy.walkPhase) * 0.08;
            const scale = ZOMBIE_LOD_SCALES[enemy.kind];
            Quaternion.RotationYawPitchRollToRef(enemy.yaw, 0.06, swayRoll, this.thinRotScratch);
            this.writeThinInstanceMatrix(
              this.zombieLodMatrices,
              zombieLodCount,
              scale,
              scale,
              scale,
              this.thinRotScratch,
              enemy.x,
              enemy.y + emergeY + bobY,
              enemy.z,
            );
            const rgb = ZOMBIE_LOD_COLORS[enemy.kind];
            const ci = zombieLodCount * 4;
            if (enemy.burnSec > 0) {
              this.zombieLodColors[ci] = Math.min(1, rgb[0] + 0.45);
              this.zombieLodColors[ci + 1] = Math.min(1, rgb[1] + 0.16);
              this.zombieLodColors[ci + 2] = rgb[2] * 0.45;
            } else {
              const shade = enemy.kind === "roamer" ? 0.88 + (enemy.id % 3) * 0.1 : 1.0;
              this.zombieLodColors[ci] = rgb[0] * shade;
              this.zombieLodColors[ci + 1] = rgb[1] * shade;
              this.zombieLodColors[ci + 2] = rgb[2] * shade;
            }
            this.zombieLodColors[ci + 3] = 1;
            zombieLodCount += 1;
          }
        } else {
          const slot = this.acquireModelZombieSlot(enemy, true);
          if (slot) {
            updateZombieDetail(slot.detail, cDistSq, scopeDetailMultSq);
            let skipLimbAnim = false;
            if (
              hasCam &&
              enemy.emergeSec <= 0 &&
              enemy.attackAnimSec <= 0 &&
              enemy.bossAttackKind === "none" &&
              enemy.clingingSlot < 0 &&
              enemy.climbingProgress <= 0
            ) {
              if (cDistSq > ZOMBIE_LIMB_CULL_DIST_SQ) {
                skipLimbAnim = true;
              } else if (cDistSq > 4) {
                const dot = cdx * camFwdX + cdz * camFwdZ;
                if (dot < -0.25 * Math.sqrt(cDistSq)) {
                  skipLimbAnim = true;
                }
              }
            }
            if (slot.skeletal.hasSkeletalRig) {
              if (!skipLimbAnim) {
                if (activeSkinnedZombieTicks >= MAX_ACTIVE_SKINNED_ZOMBIES) {
                  skipLimbAnim = true;
                } else {
                  activeSkinnedZombieTicks += 1;
                }
              }
            }
            this.syncModelZombieSlot(
              slot,
              enemy,
              dtSec,
              t,
              skipLimbAnim,
              targetX,
              targetZ,
              sim.vehicle,
              cDistSq > zombieEyeCullDistSq,
              isCombatMode,
            );
            const emergeScale =
              enemy.emergeSec > 0 && enemy.emergeDurationSec > 0.01
                ? 0.35 +
                  0.65 * Math.max(0, Math.min(1, 1 - enemy.emergeSec / enemy.emergeDurationSec))
                : 1;
            if (enemy.clingingSlot < 0) {
              this.placeContactShadow(
                enemy.x,
                enemy.z,
                (enemy.kind === "goon" ? 1.82 : enemy.kind === "nuker" ? 1.38 : 1.18) * emergeScale,
              );
            }
          }
        }
      } else if (zombieIdx < this.zombieSlots.length) {
        const slot = this.zombieSlots[zombieIdx];
        zombieIdx += 1;
        if (slot) {
          this.syncRegularZombieSlot(slot, enemy, t, targetX, targetZ, sim.vehicle);
          const emergeScale =
            enemy.emergeSec > 0 && enemy.emergeDurationSec > 0.01
              ? 0.35 +
                0.65 * Math.max(0, Math.min(1, 1 - enemy.emergeSec / enemy.emergeDurationSec))
              : 1;
          if (enemy.clingingSlot < 0) {
            this.placeContactShadow(
              enemy.x,
              enemy.z,
              (enemy.kind === "goon" ? 1.82 : enemy.kind === "nuker" ? 1.38 : 1.18) * emergeScale,
            );
          }
        }
      }
    }

    for (let g = goonSlamRingIdx; g < this.goonSlamRingSlots.length; g += 1) {
      const ringSlot = this.goonSlamRingSlots[g];
      if (ringSlot && ringSlot.active) {
        ringSlot.active = false;
        ringSlot.mesh.setEnabled(false);
      }
    }
    for (let s = skunkAuraIdx; s < this.skunkAuraSlots.length; s += 1) {
      const auraSlot = this.skunkAuraSlots[s];
      if (auraSlot && auraSlot.active) {
        auraSlot.active = false;
        auraSlot.mesh.setEnabled(false);
      }
    }
    for (let s = snareTetherIdx; s < this.snareTetherSlots.length; s += 1) {
      const tetherSlot = this.snareTetherSlots[s];
      if (tetherSlot && tetherSlot.active) {
        tetherSlot.active = false;
        tetherSlot.mesh.setEnabled(false);
      }
    }
    for (let s = stalkerLaserIdx; s < this.stalkerLaserSlots.length; s += 1) {
      const laserSlot = this.stalkerLaserSlots[s];
      if (laserSlot && laserSlot.active) {
        laserSlot.active = false;
        laserSlot.mesh.setEnabled(false);
      }
    }

    // Pass 2: Render the nearest close full-.glb corpses, distant/overflow corpses in 1-mesh LOD,
    // hide behind-camera corpses (dot < -0.25), and keep charred burn ember chunks (ThinInstance batch)
    for (let i = 0; i < sim.enemies.length; i += 1) {
      const enemy = sim.enemies[i];
      if (!enemy || enemy.alive || enemy.ragdollSec <= 0 || enemy.kind === "slob-boss") {
        continue;
      }
      const edx = enemy.x - targetX;
      const edz = enemy.z - targetZ;
      if (edx * edx + edz * edz > zombieFarCullDistSq) {
        continue;
      }
      const cdx = enemy.x - camX;
      const cdz = enemy.z - camZ;
      const cDistSq = cdx * cdx + cdz * cdz;
      const corpseBehindCam =
        hasCam &&
        cDistSq > 2.25 &&
        cdx * camFwdX + cdz * camFwdZ < CORPSE_BEHIND_CAM_DOT * Math.sqrt(cDistSq);
      if (!corpseBehindCam) {
        const duration = enemy.deathDurationSec > 0.05 ? enemy.deathDurationSec : 0.52;
        const isSettled =
          enemy.deathElapsedSec >= duration &&
          enemy.ragdollSec >= CORPSE_SINK_SEC &&
          enemy.vx === 0 &&
          enemy.vz === 0;

        if (useModels) {
          if (this.fullCorpseEnemyIdsScratch.has(enemy.id)) {
            const slot = this.acquireModelZombieSlot(enemy, false);
            if (slot) {
              updateZombieDetail(slot.detail, cDistSq, scopeDetailMultSq);
              this.syncModelZombieSlot(
                slot,
                enemy,
                dtSec,
                t,
                false,
                targetX,
                targetZ,
                sim.vehicle,
                cDistSq > zombieEyeCullDistSq,
                isCombatMode,
              );
              if (enemy.ragdollSec >= CORPSE_SINK_SEC) {
                this.placeContactShadow(
                  enemy.x,
                  enemy.z,
                  1.24,
                  0.03,
                  isSettled ? enemy.id : undefined,
                );
              }
            }
          } else if (corpseLodCount < MAX_POOLED_ZOMBIES) {
            const p = Math.max(0, Math.min(1, enemy.deathElapsedSec / duration));
            const fallDir = enemy.deathFallDir < 0 ? -1 : 1;
            const sinkProgress =
              enemy.ragdollSec < CORPSE_SINK_SEC
                ? Math.max(0, Math.min(1, 1 - enemy.ragdollSec / CORPSE_SINK_SEC))
                : 0;
            const sinkY = sinkProgress * sinkProgress * 0.7;
            const easeFall = Math.min(1, p * p);
            const scale = ZOMBIE_LOD_SCALES[enemy.kind] * (enemy.charred ? 0.92 : 1.0);
            Quaternion.RotationYawPitchRollToRef(
              enemy.yaw + fallDir * 0.25 * easeFall,
              fallDir * Math.PI * 0.48 * easeFall,
              ((enemy.id % 3) - 1) * 0.2 * easeFall,
              this.thinRotScratch,
            );
            this.writeThinInstanceMatrix(
              this.corpseLodMatrices,
              corpseLodCount,
              scale,
              scale,
              scale,
              this.thinRotScratch,
              enemy.x,
              enemy.y + 0.16 * easeFall - sinkY,
              enemy.z,
            );
            const rgb = ZOMBIE_LOD_COLORS[enemy.kind];
            const corpseShade = enemy.charred ? 0.34 : 0.62;
            const ci = corpseLodCount * 4;
            this.corpseLodColors[ci] = rgb[0] * corpseShade;
            this.corpseLodColors[ci + 1] = rgb[1] * corpseShade;
            this.corpseLodColors[ci + 2] = rgb[2] * corpseShade;
            this.corpseLodColors[ci + 3] = 1;
            corpseLodCount += 1;
          }
        } else if (zombieIdx < this.zombieSlots.length) {
          const slot = this.zombieSlots[zombieIdx];
          zombieIdx += 1;
          if (slot) {
            this.syncRegularZombieSlot(slot, enemy, t, targetX, targetZ, sim.vehicle);
            if (enemy.ragdollSec >= CORPSE_SINK_SEC) {
              this.placeContactShadow(
                enemy.x,
                enemy.z,
                1.24,
                0.03,
                isSettled ? enemy.id : undefined,
              );
            }
          }
        }
      }

      if (enemy.charred || enemy.burnSec > 0) {
        for (let k = 0; k < 2; k += 1) {
          const phase = (t * 0.72 + enemy.id * 0.37 + k * 0.5) % 1;
          const ang = enemy.id * 2.1 + k * 3.1 + t * 1.4;
          const out = 0.28 + phase * 0.22;
          this.pushGlow(
            enemy.x + Math.cos(ang) * out,
            enemy.y + 0.14 + phase * 0.85,
            enemy.z + Math.sin(ang) * out,
            0.085 - phase * 0.045,
            1,
            0.28 + (1 - phase) * 0.42,
            0.05,
            (1 - phase) * 0.95,
          );
        }
      }
    }

    this.commitLodFigures(this.zombieLodBatchMesh, zombieLodCount);
    this.commitLodFigures(this.corpseLodBatchMesh, corpseLodCount);

    // Flush Goon warm-amber backlit rim haze ThinInstance batch
    if (goonHazeCount > 0) {
      this.goonRimHazeBatchMesh.thinInstanceCount = goonHazeCount;
      this.goonRimHazeBatchMesh.alwaysSelectAsActiveMesh = true;
      if (!this.goonRimHazeBatchMesh.isEnabled()) {
        this.goonRimHazeBatchMesh.setEnabled(true);
      }
      this.goonRimHazeBatchMesh.thinInstanceBufferUpdated("matrix");
      this.goonRimHazeBatchMesh.thinInstanceBufferUpdated("color");
    } else if (this.goonRimHazeActiveCount > 0 || this.goonRimHazeBatchMesh.isEnabled()) {
      this.clearThinPool(this.goonRimHazeBatchMesh);
    }
    this.goonRimHazeActiveCount = goonHazeCount;

    // Park unused fallback zombie pool slots hidden offscreen
    if (!useModels) {
      for (let i = zombieIdx; i < this.zombieSlots.length; i += 1) {
        const slot = this.zombieSlots[i];
        if (slot && slot.active) {
          slot.active = false;
          slot.root.setEnabled(false);
        }
      }
    }

    if (this.bossVisibleCached !== bossVisible) {
      this.bossVisibleCached = bossVisible;
      this.bossRoot.setEnabled(bossVisible);
    }
    if (!bossVisible) {
      stopSkeletalAnim(this.bossSkeletal);
      this.bossPrevWalkPhase = 0;
      this.bossWalkHoldSec = 0;
      this.bossLastPosX = 0;
      this.bossLastPosZ = 0;
      this.bossPosInitialized = false;
    }
    if (this.bossSlamRingMesh.isEnabled() !== bossSlamRingOn) {
      this.bossSlamRingMesh.setEnabled(bossSlamRingOn);
    }
    if (this.bossSlamDiscMesh.isEnabled() !== bossSlamDiscOn) {
      this.bossSlamDiscMesh.setEnabled(bossSlamDiscOn);
    }
    if (bossStunArcsOn) {
      this.bossStunArcsVisible = true;
    } else if (this.bossStunArcsVisible) {
      this.bossStunArcsVisible = false;
      for (const arc of this.bossStunArcs) {
        arc.setEnabled(false);
      }
    }

    // Slob Boss Bull Rush terrain-conforming segmented warning corridor telegraph
    const lane = sim.bossChargeLane;
    const laneOn = lane.active && lane.length > 0.5 && lane.width > 0.2;
    if (this.bossChargeLaneMesh.isEnabled() !== laneOn) {
      this.bossChargeLaneMesh.setEnabled(laneOn);
    }
    if (laneOn) {
      this.updateBossChargeLaneGeometry(
        lane.originX,
        lane.originZ,
        lane.dirX,
        lane.dirZ,
        lane.length,
        lane.width,
      );
      if (this.chargeLaneTex) {
        this.chargeLaneTex.vOffset = -(t * 2.4) % 1;
      }
      const lanePulse = 0.62 + 0.22 * Math.abs(Math.sin(t * 12)) + lane.progress * 0.16;
      this.bossChargeLaneMat.alpha = Math.min(0.95, lanePulse);
    }
  }

  private syncDrone(sim: EntitiesSimState, t: number): void {
    const d = sim.drone;
    const isEmpMorph = sim.selectedMorphs.operator === "operator-emp-drone";
    if (this.droneVisibleCached !== d.active) {
      this.droneVisibleCached = d.active;
      this.droneRoot.setEnabled(d.active);
    }
    if (!d.active) {
      if (this.droneBeamMesh.isEnabled()) {
        this.droneBeamMesh.setEnabled(false);
      }
      if (this.droneRepairBeamVisible) {
        this.droneRepairBeamVisible = false;
        this.droneRepairBeamMesh.setEnabled(false);
        for (const spark of this.droneRepairSparks) {
          spark.setEnabled(false);
        }
      }
      if (this.droneEmpRingVisibleCached) {
        this.droneEmpRingVisibleCached = false;
        this.droneEmpRingMesh.setEnabled(false);
      }
      return;
    }

    // Smooth 0.35s deploy unfurl scale/rise
    const deployElapsed = Math.max(0, 12 - d.remainingSec);
    const deployT = deployElapsed < 0.35 ? deployElapsed / 0.35 : 1;
    const deployScale = 0.25 + 0.75 * (1 - (1 - deployT) * (1 - deployT));
    const hoverY = d.y + Math.sin(t * 4.8) * 0.16 - (1 - deployT) * 0.65;
    this.droneRoot.position.set(d.x, hoverY, d.z);
    this.droneRoot.rotation.set(0.12 + Math.sin(t * 3.1) * 0.05, d.yaw, Math.cos(t * 2.7) * 0.1);
    this.droneRoot.scaling.set(deployScale, deployScale, deployScale);

    // Operator EMP Drone morph: expanding electric-cyan pulse ring radiating from drone
    if (this.droneEmpRingVisibleCached !== isEmpMorph) {
      this.droneEmpRingVisibleCached = isEmpMorph;
      this.droneEmpRingMesh.setEnabled(isEmpMorph);
    }
    if (isEmpMorph) {
      const empPhase = (t * 1.15) % 1;
      const empRad = 0.8 + empPhase * 4.6;
      this.droneEmpRingMesh.position.set(
        d.x,
        Math.max(sampleTerrainHeight(d.x, d.z) + 0.25, hoverY - 0.35),
        d.z,
      );
      this.droneEmpRingMesh.scaling.set(empRad, 1, empRad);
      this.droneEmpRingMesh.rotation.y = t * 2.2;
      this.droneEmpRingMat.alpha = Math.max(0.05, (1 - empPhase) * 0.72);
    }

    // Vibrant #32F5C8 cyan-teal thruster downwash glow ring pulse
    const thrusterPulse = 0.92 + Math.sin(t * 14) * 0.12;
    this.droneThrusterRing.scaling.set(thrusterPulse, 1, thrusterPulse);
    this.droneThrusterMat.alpha = 0.56 + Math.abs(Math.sin(t * 11)) * 0.26;

    const beamOn = d.beamFlashSec > 0;
    if (beamOn) {
      const ok = this.orientSegment(
        this.droneBeamMesh,
        d.x,
        hoverY - 0.1,
        d.z,
        d.beamTargetX,
        d.beamTargetY,
        d.beamTargetZ,
        0.09,
      );
      if (this.droneBeamMesh.isEnabled() !== ok) {
        this.droneBeamMesh.setEnabled(ok);
      }
    } else if (this.droneBeamMesh.isEnabled()) {
      this.droneBeamMesh.setEnabled(false);
    }

    // Active green-cyan volumetric repair cone beam & welding sparks from drone underside to Maverick hood
    const rb = sim.droneRepairBeam;
    if (rb.active) {
      const ok = this.orientSegment(
        this.droneRepairBeamMesh,
        rb.fromX,
        rb.fromY,
        rb.fromZ,
        rb.toX,
        rb.toY,
        rb.toZ,
        1.0,
      );
      if (this.droneRepairBeamMesh.isEnabled() !== ok) {
        this.droneRepairBeamMesh.setEnabled(ok);
      }
      this.droneRepairBeamVisible = ok;
      this.droneRepairBeamMat.alpha = 0.34 + Math.abs(Math.sin(t * 12)) * 0.18;
      for (let s = 0; s < this.droneRepairSparks.length; s += 1) {
        const spark = this.droneRepairSparks[s];
        if (!spark) continue;
        if (!spark.isEnabled()) spark.setEnabled(true);
        const phase = (t * 5.8 + s * 0.25) % 1;
        const ang = t * 11 + s * 1.57;
        const sx = rb.toX + Math.cos(ang) * (0.14 + phase * 0.65);
        const sy = rb.toY + 0.32 * phase - 0.45 * phase * phase;
        const sz = rb.toZ + Math.sin(ang) * (0.14 + phase * 0.65);
        this.orientSegment(spark, rb.toX, rb.toY, rb.toZ, sx, sy, sz, 0.085 * (1 - phase * 0.45));
      }
    } else if (this.droneRepairBeamVisible) {
      this.droneRepairBeamVisible = false;
      this.droneRepairBeamMesh.setEnabled(false);
      for (const spark of this.droneRepairSparks) {
        spark.setEnabled(false);
      }
    }
  }

  private syncBarricade(sim: EntitiesSimState, t: number): void {
    const b = sim.barricade;
    const isAegisMorph = sim.selectedMorphs.defender === "defender-aegis";
    if (this.barricadeVisibleCached !== b.active) {
      this.barricadeVisibleCached = b.active;
      this.barricadeRoot.setEnabled(b.active);
    }
    const showAegis = b.active && isAegisMorph;
    if (this.aegisDomeVisibleCached !== showAegis) {
      this.aegisDomeVisibleCached = showAegis;
      this.aegisDomeMesh.setEnabled(showAegis);
    }
    if (showAegis) {
      const ax = sim.player.inVehicle ? sim.vehicle.x : sim.player.x;
      const az = sim.player.inVehicle ? sim.vehicle.z : sim.player.z;
      const ay = sampleTerrainHeight(ax, az);
      this.aegisDomeMesh.position.set(ax, ay + 0.08, az);
      const pulse = 1 + Math.sin(t * 5.2) * 0.04;
      this.aegisDomeMesh.scaling.set(pulse, pulse * 0.92, pulse);
      this.aegisDomeMesh.rotation.y = t * 0.65;
      this.aegisDomeMat.alpha = 0.2 + Math.abs(Math.sin(t * 6.4)) * 0.1;
    }
    if (!b.active) {
      return;
    }
    this.barricadeRoot.position.set(b.x, sampleTerrainHeight(b.x, b.z), b.z);
    this.barricadeRoot.rotation.y = b.yaw;

    // 0.28s slam-deploy radial pulse + animated hexagonal shield energy & crackling contact arcs
    const deployElapsed = Math.max(0, 10 - b.remainingSec);
    const slamPulse =
      deployElapsed < 0.28 ? 1 + Math.sin((deployElapsed / 0.28) * Math.PI) * 0.22 : 1;
    this.barricadeBaseRing.scaling.set(slamPulse, 1, 0.36 * slamPulse);
    this.barricadeFieldMat.alpha = 0.56 + Math.abs(Math.sin(t * 14)) * 0.22;
    if (this.barricadeHexTex) {
      this.barricadeHexTex.uOffset = (t * 0.24) % 1;
    }

    for (let a = 0; a < this.barricadeArcs.length; a += 1) {
      const arc = this.barricadeArcs[a];
      if (!arc) continue;
      const side = (a & 1) === 0 ? -1 : 1;
      const bandY = 0.48 + (a >> 1) * 0.92 + Math.sin(t * 26 + a * 2.3) * 0.16;
      const jitterMidX = Math.sin(t * 38 + a * 1.9) * 0.35;
      const jitterMidZ = 0.9 + Math.cos(t * 32 + a * 2.1) * 0.08;
      this.orientSegment(
        arc,
        side * 2.28,
        bandY,
        0.04,
        jitterMidX,
        bandY + Math.cos(t * 28 + a) * 0.25,
        jitterMidZ,
        0.58 + Math.abs(Math.sin(t * 34 + a)) * 0.35,
      );
    }
  }

  private syncMedicHealDome(sim: EntitiesSimState, t: number): void {
    const dome = sim.medicHealDome;
    if (this.medicDomeVisibleCached !== dome.active) {
      this.medicDomeVisibleCached = dome.active;
      this.medicDomeRoot.setEnabled(dome.active);
    }
    if (!dome.active) {
      return;
    }
    const maxDur = dome.maxDurationSec > 0.05 ? dome.maxDurationSec : 4.5;
    const elapsed = Math.max(0, maxDur - dome.remainingSec);
    const fadeIn = Math.min(1, 0.55 + (elapsed / 0.25) * 0.45);
    const fadeOut = dome.remainingSec < 0.65 ? Math.max(0, dome.remainingSec / 0.65) : 1;
    const env = fadeIn * fadeOut;
    const r = Math.max(1.5, dome.radius) * (0.65 + 0.35 * fadeIn);
    const groundY = sampleTerrainHeight(dome.x, dome.z);

    this.medicDomeRoot.position.set(dome.x, groundY, dome.z);
    this.medicDomeShell.scaling.set(r, r * 0.58, r);
    this.medicDomeShell.rotation.y = t * 0.28;
    this.medicDomeShellMat.alpha = (0.28 + Math.abs(Math.sin(t * 3.8)) * 0.1) * env;
    if (this.medicDomeTex) {
      this.medicDomeTex.uOffset = (t * 0.12) % 1;
    }

    this.medicDomeRing.scaling.set(r, 1, r);
    this.medicDomeRingMat.alpha = (0.76 + Math.abs(Math.sin(t * 5.2)) * 0.2) * env;
    if (sim.selectedMorphs.medic === "medic-overcharge-dome") {
      const cyBlend = 0.5 + 0.5 * Math.sin(t * 7.5);
      Color3.LerpToRef(
        MEDIC_GOLD_RIM_COLOR,
        MEDIC_OVERCHARGE_CYAN_COLOR,
        cyBlend,
        this.medicDomeRingMat.emissiveColor,
      );
    } else {
      this.medicDomeRingMat.emissiveColor.copyFrom(MEDIC_GOLD_RIM_COLOR);
    }

    for (let m = 0; m < this.medicDomeMotes.length; m += 1) {
      const mote = this.medicDomeMotes[m];
      if (!mote) continue;
      const phase = (t * 0.45 + m / this.medicDomeMotes.length) % 1;
      const ang = (m * GOLDEN_ANGLE_RAD + t * 0.55) % (Math.PI * 2);
      const radDist = r * (0.22 + ((m * 37) % 68) * 0.01);
      const my = 0.25 + phase * (r * 0.52);
      const ms = (0.65 + Math.sin(phase * Math.PI) * 0.85) * env;
      mote.position.set(Math.cos(ang) * radDist, my, Math.sin(ang) * radDist);
      mote.scaling.set(ms, ms, ms);
    }
  }

  private syncRangeTargets(sim: EntitiesSimState, t: number): void {
    // Hub-only firing range targets: disable once when outside Hub and skip per-frame work
    if (sim.mode !== "hub") {
      if (this.rangeTargetsVisible !== false) {
        this.rangeTargetsVisible = false;
        for (let i = 0; i < this.rangeTargetRigs.length; i += 1) {
          const rig = this.rangeTargetRigs[i];
          if (rig && rig.active) {
            rig.active = false;
            rig.root.setEnabled(false);
          }
        }
      }
      return;
    }

    this.rangeTargetsVisible = true;
    const count = Math.min(sim.rangeTargets.length, this.rangeTargetRigs.length);
    for (let i = 0; i < count; i += 1) {
      const target = sim.rangeTargets[i];
      const rig = this.rangeTargetRigs[i];
      if (!target || !rig) continue;

      if (!rig.active) {
        rig.active = true;
        rig.root.setEnabled(true);
      }
      if (rig.cachedX !== target.x || rig.cachedZ !== target.z || rig.cachedYaw !== target.yaw) {
        rig.cachedX = target.x;
        rig.cachedZ = target.z;
        rig.cachedY = sampleTerrainHeight(target.x, target.z);
        rig.cachedYaw = target.yaw;
        rig.root.position.set(target.x, rig.cachedY, target.z);
        rig.root.rotation.y = target.yaw;
      }

      const hinge = rig.usingModel ? rig.modelPlate : rig.fallbackHinge;
      if (hinge) {
        // Negative X rotation knocks TargetPlate backward onto rear stop bumper away from shooter
        hinge.rotation.x = -target.tiltRad;
      }

      const sparkOn = target.hitFlashSec > 0;
      if (rig.lastSparkVisible !== sparkOn) {
        rig.lastSparkVisible = sparkOn;
        rig.sparkHalo.setEnabled(sparkOn);
      }
      if (sparkOn) {
        if (rig.lastHeadshot !== target.lastHitHeadshot) {
          rig.lastHeadshot = target.lastHitHeadshot;
          rig.sparkMat.emissiveColor.copyFrom(
            target.lastHitHeadshot ? this.rangeSparkHeadColor : this.rangeSparkHitColor,
          );
        }
        const env = Math.min(1, target.hitFlashSec / 0.18);
        const s =
          (target.lastHitHeadshot ? 1.2 : 0.9) * (0.65 + env * 0.65 + Math.sin(t * 48) * 0.12);
        rig.sparkHalo.position.set(0, target.lastHitHeadshot ? 1.72 : 1.18, 0.14);
        rig.sparkHalo.rotation.z = t * 6 + i * 1.7;
        rig.sparkHalo.scaling.set(s, s, s);
        rig.sparkMat.alpha = Math.max(0.08, env * 0.94);
      }
    }

    for (let i = count; i < this.rangeTargetRigs.length; i += 1) {
      const rig = this.rangeTargetRigs[i];
      if (rig && rig.active) {
        rig.active = false;
        rig.root.setEnabled(false);
      }
    }
  }

  private syncFortifications(sim: EntitiesSimState, t: number): void {
    const inHub = sim.mode === "hub";
    this.assignFortRigs(sim.fortifications);

    const viewerX = sim.player.inVehicle ? sim.vehicle.x : sim.player.x;
    const viewerZ = sim.player.inVehicle ? sim.vehicle.z : sim.player.z;

    // Pulse the 2 shared instanced stenciled holo decal materials once per frame instead of per slot
    if (!inHub) {
      if (this.fortHoloReadyMat) {
        this.fortHoloReadyMat.alpha = this.fortHoloReadyTex
          ? 0.56 + Math.abs(Math.sin(t * 3.4)) * 0.28
          : 0.16 + Math.abs(Math.sin(t * 3.4)) * 0.09;
      }
      if (this.fortHoloLockedMat) {
        this.fortHoloLockedMat.alpha = this.fortHoloLockedTex
          ? 0.46 + Math.abs(Math.sin(t * 3.4 + 1.1)) * 0.22
          : 0.16 + Math.abs(Math.sin(t * 3.4 + 1.1)) * 0.06;
      }
      if (this.fortHoloCyanBodyMat) {
        this.fortHoloCyanBodyMat.alpha = 0.14 + Math.abs(Math.sin(t * 2.8)) * 0.08;
      }
      if (this.fortHoloCyanWireMat) {
        this.fortHoloCyanWireMat.alpha = 0.44 + Math.abs(Math.sin(t * 4.2)) * 0.12;
      }
    }

    for (let i = 0; i < sim.fortifications.length; i += 1) {
      const slot = sim.fortifications[i];
      const rig = this.fortRigBySlot[i];
      if (!slot || !rig) continue;

      const showRoot = !inHub;
      if (rig.rootEnabled !== showRoot) {
        rig.rootEnabled = showRoot;
        rig.root.setEnabled(showRoot);
      }
      if (!showRoot) {
        if (rig.floodlightGroundRing && rig.floodlightGroundEnabled) {
          rig.floodlightGroundEnabled = false;
          rig.floodlightGroundRing.setEnabled(false);
        }
        continue;
      }

      if (rig.cachedX !== slot.x || rig.cachedZ !== slot.z || rig.cachedYaw !== slot.yaw) {
        rig.cachedX = slot.x;
        rig.cachedZ = slot.z;
        rig.cachedY = sampleTerrainHeight(slot.x, slot.z);
        rig.cachedYaw = slot.yaw;
        rig.root.position.set(slot.x, rig.cachedY, slot.z);
        rig.root.rotation.y = slot.yaw;
        if (rig.floodlightGroundRing) {
          rig.floodlightGroundRing.position.set(slot.x, rig.cachedY + 0.075, slot.z);
          if (rig.floodlightGroundRing.rotationQuaternion) {
            this.orientToTerrainNormal(
              slot.x,
              slot.z,
              0,
              rig.floodlightGroundRing.rotationQuaternion,
            );
          }
        }
      }

      const dx = slot.x - viewerX;
      const dz = slot.z - viewerZ;
      const distSq = dx * dx + dz * dz;
      const activeKind = slot.kind;
      if (rig.activeKind !== activeKind) {
        rig.activeKind = activeKind;
        for (const [k, pair] of rig.holoByKind) {
          const on = k === activeKind;
          pair.body.setEnabled(on);
          pair.wire.setEnabled(on);
        }
        rig.defaultBuiltSubRoot.setEnabled(activeKind === rig.kind);
        rig.modelInstance?.root.setEnabled(activeKind === rig.kind);
        for (const [k, sub] of rig.altBuiltSubRoots) {
          sub.setEnabled(k === activeKind);
        }
      }
      if (rig.activeCostBadge !== slot.cost && rig.holoCostBadges.has(slot.cost)) {
        rig.activeCostBadge = slot.cost;
        for (const [cVal, badge] of rig.holoCostBadges) {
          badge.setEnabled(cVal === slot.cost);
        }
      }

      const isOperational = slot.built && slot.hp > 0;
      const isBreachedWreckage = slot.built && slot.hp <= 0 && distSq <= FORT_BUILT_CULL_DIST_SQ;
      const showHolo = !isOperational && distSq <= FORT_HOLO_CULL_DIST_SQ;
      const showBuilt = isOperational && distSq <= FORT_BUILT_CULL_DIST_SQ;
      if (rig.holoEnabled !== showHolo) {
        rig.holoEnabled = showHolo;
        rig.holoRoot.setEnabled(showHolo);
      }
      if (rig.builtEnabled !== showBuilt) {
        rig.builtEnabled = showBuilt;
        rig.builtRoot.setEnabled(showBuilt);
      }
      if (rig.wreckageEnabled !== isBreachedWreckage) {
        rig.wreckageEnabled = isBreachedWreckage;
        rig.wreckageRoot.setEnabled(isBreachedWreckage);
      }
      const showFloodlightGround = showBuilt && activeKind === "floodlight-generator";
      if (rig.floodlightGroundRing && rig.floodlightGroundEnabled !== showFloodlightGround) {
        rig.floodlightGroundEnabled = showFloodlightGround;
        rig.floodlightGroundRing.setEnabled(showFloodlightGround);
      }

      if (showHolo) {
        const affordable = sim.spareParts >= slot.cost;
        if (rig.lastAffordable !== affordable) {
          rig.lastAffordable = affordable;
          rig.holoReadyMesh.setEnabled(affordable);
          rig.holoLockedMesh.setEnabled(!affordable);
        }
        rig.holoRoot.rotation.y = 0;
        const baseBadgeY =
          activeKind === "barbed-wire" || activeKind === "saw-trap"
            ? 1.65
            : activeKind === "floodlight-generator"
              ? 3.25
              : 2.55;
        const activeBadge = rig.holoCostBadges.get(rig.activeCostBadge) ?? rig.holoCostBadge;
        activeBadge.position.y = baseBadgeY + Math.sin(t * 2.6 + i * 1.1) * 0.08;
        activeBadge.scaling.setAll(Math.min(1, Math.sqrt(distSq) / FORT_BADGE_FULL_SIZE_DIST_M));
        const inside = distSq < FORT_HOLO_INSIDE_DIST_SQ;
        if (rig.viewerInside !== inside) {
          rig.viewerInside = inside;
          for (const badge of rig.holoCostBadges.values()) badge.isVisible = !inside;
          for (const hologram of rig.holoByKind.values()) {
            hologram.body.isVisible = !inside;
            hologram.wire.isVisible = !inside;
          }
        }
        if (rig.damageWearVisible) {
          rig.damageWearVisible = false;
          rig.damageSmokeMesh.setEnabled(false);
          for (const spark of rig.damageSparks) {
            spark.setEnabled(false);
          }
        }
        rig.builtRoot.rotation.z = 0;
      } else if (showBuilt) {
        const hpRatio = slot.maxHp > 0 ? Math.max(0, Math.min(1, slot.hp / slot.maxHp)) : 1;
        const isDamaged = hpRatio < 0.65;
        rig.builtRoot.rotation.z = isDamaged ? (1 - hpRatio) * 0.24 * ((i & 1) === 0 ? 1 : -1) : 0;
        if (rig.damageWearVisible !== isDamaged) {
          rig.damageWearVisible = isDamaged;
          rig.damageSmokeMesh.setEnabled(isDamaged);
          for (const spark of rig.damageSparks) {
            spark.setEnabled(isDamaged);
          }
        }
        if (isDamaged) {
          const severity = Math.max(0, Math.min(1, (0.65 - hpRatio) / 0.65));
          const critical = hpRatio < 0.35;
          const smokePulse = 0.85 + Math.sin(t * 4.5 + i * 1.7) * 0.18;
          const smokeScale = (0.78 + severity * 0.65) * smokePulse;
          const baseSmokeY =
            activeKind === "barbed-wire" || activeKind === "saw-trap" ? 0.82 : 1.42;
          rig.damageSmokeMesh.position.set(
            Math.sin(t * 2.1 + i) * 0.16,
            baseSmokeY + ((t * 0.45 + i * 0.25) % 0.55),
            Math.cos(t * 1.8 + i) * 0.16,
          );
          rig.damageSmokeMesh.scaling.set(smokeScale, smokeScale * 1.15, smokeScale);
          if (critical) {
            const ember = 0.5 + 0.5 * Math.sin(t * 14 + i);
            rig.damageSmokeMat.emissiveColor.set(0.55 + ember * 0.35, 0.14 + ember * 0.12, 0.08);
            rig.damageSmokeMat.alpha = 0.52 + severity * 0.26;
          } else {
            rig.damageSmokeMat.emissiveColor.set(0.22, 0.2, 0.2);
            rig.damageSmokeMat.alpha = 0.34 + severity * 0.22;
          }

          for (let ds = 0; ds < rig.damageSparks.length; ds += 1) {
            const spark = rig.damageSparks[ds];
            if (!spark) continue;
            const burstPhase = (t * (3.6 + severity * 3.0) + ds * 0.53 + i * 0.29) % 1;
            const sparkOn = burstPhase < 0.35 + severity * 0.35;
            if (spark.isEnabled() !== sparkOn) {
              spark.setEnabled(sparkOn);
            }
            if (sparkOn) {
              const ang = t * 18 + ds * 2.8 + i;
              const ox = Math.cos(ang) * 0.28;
              const oy =
                (activeKind === "barbed-wire" || activeKind === "saw-trap" ? 0.58 : 1.15) +
                ds * 0.24;
              const oz = Math.sin(ang) * 0.28;
              const len = 0.35 + severity * 0.45;
              this.orientSegment(
                spark,
                ox,
                oy,
                oz,
                ox + Math.cos(ang + 0.4) * len,
                oy + 0.25 - burstPhase * 0.5,
                oz + Math.sin(ang + 0.4) * len,
                0.1 + severity * 0.08,
              );
            }
          }
        }
        if (rig.lastTurretFlash && activeKind !== "auto-turret") {
          rig.lastTurretFlash = false;
          rig.turretFlashRig?.setEnabled(false);
        }
        if (activeKind === "saw-trap") {
          for (let b = 0; b < rig.sawBlades.length; b += 1) {
            const blade = rig.sawBlades[b];
            if (blade) {
              blade.rotation.y = t * (b % 2 === 0 ? 18 : -18);
            }
          }
        } else if (activeKind === "mortar") {
          if (rig.mortarTube) {
            const kick = slot.flashSec > 0 ? Math.min(1, slot.flashSec / 0.24) * 0.14 : 0;
            rig.mortarTube.position.y = MORTAR_TUBE_REST_Y - kick;
          }
        } else if (activeKind === "shock-coil" && rig.kind === "shock-coil") {
          const flashBoost = slot.flashSec > 0 ? Math.min(1, slot.flashSec / 0.22) : 0;
          if (rig.shockRing && rig.shockRingMat) {
            const ringScale = 0.92 + Math.sin(t * 7.2 + i) * 0.14 + flashBoost * 0.95;
            rig.shockRing.scaling.set(ringScale, 1 + flashBoost * 0.6, ringScale);
            rig.shockRing.rotation.y = t * 2.8;
            rig.shockRingMat.alpha =
              0.46 + Math.abs(Math.sin(t * 9 + i)) * 0.28 + flashBoost * 0.26;
          }

          // Drive 3 crackling lightningTendrilProto arcs from the Tesla crown to nearby enemies or coil electrodes!
          const maxShockRangeSq = flashBoost > 0 ? 9.5 * 9.5 : 6.5 * 6.5;
          const cosInv = Math.cos(-slot.yaw);
          const sinInv = Math.sin(-slot.yaw);
          let targetCursor = 0;
          const enemies = sim.enemies;
          const stepTick = Math.floor(t * 14 + i * 3);

          for (let a = 0; a < rig.shockArcs.length; a += 1) {
            const arc = rig.shockArcs[a];
            if (!arc) continue;

            // Find next alive nearby target for discharge arc (zero allocations)
            let foundEnemy: EnemySimState | null = null;
            while (targetCursor < enemies.length) {
              const cand = enemies[targetCursor];
              targetCursor += 1;
              if (!cand || !cand.alive) continue;
              const dx = cand.x - slot.x;
              const dz = cand.z - slot.z;
              if (dx * dx + dz * dz <= maxShockRangeSq) {
                foundEnemy = cand;
                break;
              }
            }

            const elecIdx = (stepTick + a * 2) & 3;
            const elecAng = elecIdx * (Math.PI * 0.5);
            const sx = a === 0 ? 0 : Math.cos(elecAng) * 0.49;
            const sy = a === 0 ? 2.22 : 2.02;
            const sz = a === 0 ? 0 : Math.sin(elecAng) * 0.49;

            let ex: number;
            let ey: number;
            let ez: number;
            if (foundEnemy) {
              const wx = foundEnemy.x - slot.x;
              const wz = foundEnemy.z - slot.z;
              ex = wx * cosInv - wz * sinInv;
              ez = wx * sinInv + wz * cosInv;
              ey = Math.max(0.65, foundEnemy.y - rig.cachedY + 1.05);
            } else if (flashBoost > 0.05) {
              const lashAng = elecAng + Math.sin(t * 34 + a * 2.4 + i) * 0.7;
              const lashR = 1.45 + flashBoost * 1.4;
              ex = Math.cos(lashAng) * lashR;
              ey = 1.15 + Math.sin(t * 28 + a * 1.9) * 0.65;
              ez = Math.sin(lashAng) * lashR;
            } else {
              // Idle crackling discharge between crown spire, radial electrodes & upper copper collector ring
              const nextAng = ((elecIdx + 1 + (a & 1)) & 3) * (Math.PI * 0.5);
              const toCollector = a === 2;
              const destR = toCollector ? 0.3 : 0.49;
              ex = Math.cos(nextAng) * destR + Math.sin(t * 32 + a) * 0.06;
              ey = toCollector ? 1.56 : 2.02 + Math.cos(t * 26 + a) * 0.08;
              ez = Math.sin(nextAng) * destR + Math.cos(t * 30 + a) * 0.06;
            }

            const thick = (foundEnemy ? 1.1 : 0.82) + flashBoost * 0.55;
            const ok = this.orientSegment(arc, sx, sy, sz, ex, ey, ez, thick);
            if (arc.isEnabled() !== ok) {
              arc.setEnabled(ok);
            }
          }
        } else if (activeKind === "auto-turret") {
          const localYaw =
            slot.turretYaw !== 0 ? slot.turretYaw - slot.yaw : Math.sin(t * 1.4 + i) * 0.75;
          if (rig.turretHead) {
            rig.turretHead.rotation.y = localYaw;
          }
          const modelHead = rig.modelTurretHead ?? rig.altModels.get("auto-turret")?.turretHead;
          if (modelHead) {
            // Babylon glTF __root__ applies M = diag(-1, 1, 1) X-reflection, negating child yaw
            modelHead.rotation.y = -localYaw;
          }
          if (rig.turretFlashRig) {
            const flashOn = slot.flashSec > 0;
            if (slot.flashSec > rig.lastFlashSec + 0.01) {
              rig.turretBarrelSide = -rig.turretBarrelSide;
              rig.turretFlashRoll = (rig.turretFlashRoll + GOLDEN_ANGLE_RAD) % (Math.PI * 2);
            }
            rig.lastFlashSec = slot.flashSec;
            if (rig.lastTurretFlash !== flashOn) {
              rig.lastTurretFlash = flashOn;
              rig.turretFlashRig.setEnabled(flashOn);
            }
            if (flashOn) {
              const flashY = rig.usingModel ? 0 : -0.02;
              const flashZ = rig.usingModel ? 1.08 : 1.22;
              rig.turretFlashRig.root.position.set(rig.turretBarrelSide * 0.1, flashY, flashZ);
              const s = 0.85 + Math.abs(Math.sin(t * 64 + rig.turretFlashRoll)) * 0.3;
              const lenScale = 1.05 + Math.abs(Math.cos(t * 52 + rig.turretFlashRoll)) * 0.3;
              rig.turretFlashRig.updatePulse(s, rig.turretFlashRoll, lenScale, 1.15, 0.85);
            }
          }
        } else if (activeKind === "floodlight-generator" && rig.kind === "floodlight-generator") {
          if (rig.floodlightConeMat) {
            rig.floodlightConeMat.alpha = 0.24 + Math.sin(t * 2.4 + i) * 0.018;
          }
          if (rig.floodlightConeInnerMat) {
            rig.floodlightConeInnerMat.alpha = 0.26 + Math.sin(t * 2.4 + i) * 0.02;
          }
          if (rig.floodlightGroundMat) {
            rig.floodlightGroundMat.alpha = 0.3 + Math.sin(t * 2.1 + i) * 0.022;
          }
        }
      } else {
        if (rig.damageWearVisible) {
          rig.damageWearVisible = false;
          rig.damageSmokeMesh.setEnabled(false);
          for (const spark of rig.damageSparks) {
            spark.setEnabled(false);
          }
        }
        if (rig.lastTurretFlash) {
          rig.lastTurretFlash = false;
          rig.turretFlashRig?.setEnabled(false);
        }
      }
    }
  }

  private syncSquadmates(sim: EntitiesSimState, dtSec: number, t: number): void {
    const showSquad = sim.mode === "playing" && sim.squadmates.length > 0;
    this.usedCommandoScratch.clear();

    if (this.squadmateDownedRingMat) {
      this.squadmateDownedRingMat.alpha = 0.52 + Math.abs(Math.sin(t * 5.2)) * 0.36;
    }
    if (this.squadmateReviveBeamMat) {
      this.squadmateReviveBeamMat.alpha = 0.46 + Math.abs(Math.sin(t * 10.5)) * 0.18;
    }

    const v = sim.vehicle;
    const vehSinY = Math.sin(v.yaw);
    const vehCosY = Math.cos(v.yaw);
    const vehMudSink = v.mudDepth * 0.14;

    const count = showSquad ? Math.min(sim.squadmates.length, this.squadmateRigs.length) : 0;
    for (let i = 0; i < count; i += 1) {
      const mate: SquadmateSimState | undefined = sim.squadmates[i];
      const rig = this.squadmateRigs[i];
      if (!mate || !rig) continue;

      if (!rig.active) {
        rig.active = true;
        rig.root.setEnabled(true);
      }

      const binding = this.commandoModelBindings.get(mate.modelId);
      const usingModel = binding !== undefined;
      const hasSkeletalRig = binding?.skeletal.hasSkeletalRig === true;

      const isReviving = !mate.downed && mate.revivingTarget !== "none";
      const canWalk = !mate.downed && !mate.inVehicle && !isReviving;
      const walkPhaseDelta = rig.posInitialized ? Math.abs(mate.walkPhase - rig.prevWalkPhase) : 0;
      const movedDist = rig.posInitialized
        ? Math.hypot(mate.x - rig.lastPosX, mate.z - rig.lastPosZ)
        : 0;
      rig.groundSpeed = smoothGroundSpeed(rig.groundSpeed, movedDist, dtSec);
      rig.posInitialized = true;
      rig.prevWalkPhase = mate.walkPhase;
      rig.lastPosX = mate.x;
      rig.lastPosZ = mate.z;

      const botHasMotion = canWalk && (walkPhaseDelta > 1e-4 || movedDist > 1e-4);
      if (!canWalk) {
        rig.walkHoldSec = 0;
      } else if (botHasMotion) {
        rig.walkHoldSec = WALK_HOLD_HYSTERESIS_SEC;
      } else if (dtSec > 0 && rig.walkHoldSec > 0) {
        rig.walkHoldSec = Math.max(0, rig.walkHoldSec - dtSec);
      }

      if (!mate.downed && mate.fireFlashSec > 0) {
        rig.attackAnimHoldSec = 0.35;
      } else if (dtSec > 0 && rig.attackAnimHoldSec > 0) {
        rig.attackAnimHoldSec = Math.max(0, rig.attackAnimHoldSec - dtSec);
      }

      // Position either seated/riding inside the vehicle or moving on foot across Sludge Valley
      let worldX = mate.x;
      let worldY = mate.y;
      let worldZ = mate.z;
      let worldYaw = mate.yaw;
      // Only the Thunder's bed gunner rides in the open; everyone else sits inside a closed cab
      const isBedGunner = v.kind === "thunder" && i === THUNDER_GUNNER_INDEX;
      const hiddenInCab = mate.inVehicle && !mate.downed && !isBedGunner;
      if (mate.inVehicle) {
        const seats = SQUADMATE_SEATS_BY_VEHICLE[v.kind];
        const seat = seats[i] ?? seats[0];
        if (seat) {
          // Apply chassis roll (Z) -> pitch (X) -> yaw (Y) so riders move rigidly with suspension tilt
          let seatX = seat.x;
          let seatZ = seat.z;
          if (isBedGunner) {
            // Walks round the pivot to stay behind the gun
            const rel = v.turretAimYaw - v.yaw;
            seatX = -Math.sin(rel) * THUNDER_GUNNER_STANDOFF_M;
            seatZ = THUNDER_TURRET_PIVOT_Z - Math.cos(rel) * THUNDER_GUNNER_STANDOFF_M;
            worldYaw = v.turretAimYaw;
          }
          const cosR = Math.cos(v.rollTilt);
          const sinR = Math.sin(v.rollTilt);
          const cosP = Math.cos(v.pitchTilt);
          const sinP = Math.sin(v.pitchTilt);
          const rx = seatX * cosR - seat.y * sinR;
          const ry0 = seatX * sinR + seat.y * cosR;
          const ry = ry0 * cosP - seatZ * sinP;
          const rz = ry0 * sinP + seatZ * cosP;
          worldX = v.x + rx * vehCosY + rz * vehSinY;
          worldZ = v.z - rx * vehSinY + rz * vehCosY;
          worldY = v.y - vehMudSink + ry;
        }
        if (i === 0) {
          worldYaw = v.yaw;
        }
      } else {
        const gaitBob =
          mate.downed || hasSkeletalRig ? 0 : Math.abs(Math.sin(mate.walkPhase)) * 0.045;
        worldY = mate.y + gaitBob;
        this.placeContactShadow(worldX, worldZ, mate.downed ? 1.48 : 1.28, 0.032);
      }

      rig.root.position.set(worldX, worldY, worldZ);
      rig.root.rotation.set(
        mate.inVehicle ? v.pitchTilt : 0,
        worldYaw,
        mate.inVehicle ? v.rollTilt : 0,
      );

      // Attach matching commando-*.glb binding (or fall back cleanly to procedural commando rig).
      // Inside enclosed armored vehicles (Maverick Humvee & Ambulance #274), keep crew meshes hidden
      // inside the opaque cabin so bots never clip or pop out through the solid rear armor hatch!
      const downedSinkY = mate.downed ? -0.64 : 0;
      if (binding) {
        this.usedCommandoScratch.add(mate.modelId);
        if (binding.root.parent !== rig.root) {
          binding.root.parent = rig.root;
          binding.root.position.set(0, downedSinkY, 0);
          binding.root.rotation.set(0, 0, 0);
        } else {
          binding.root.position.y = downedSinkY;
        }
        const shouldEnableModel = !hiddenInCab;
        if (binding.enabled !== shouldEnableModel) {
          binding.enabled = shouldEnableModel;
          binding.root.setEnabled(shouldEnableModel);
        }
      }
      rig.fallbackRoot.position.y = downedSinkY;
      const shouldShowFallback = !usingModel && !hiddenInCab;
      if (rig.fallbackVisible !== shouldShowFallback) {
        rig.fallbackVisible = shouldShowFallback;
        rig.fallbackRoot.setEnabled(shouldShowFallback);
      }

      // Articulated pose: downed collapse, seated vehicle ride, reviving kneel, or combat stride/aim
      const bodyPivot = binding ? binding.bodyPivot : rig.fallbackBodyPivot;
      const head = binding ? binding.head : rig.fallbackHead;
      const armL = binding ? binding.armLeft : rig.fallbackArmL;
      const armR = binding ? binding.armRight : rig.fallbackArmR;
      const legL = binding ? binding.legLeft : rig.fallbackLegL;
      const legR = binding ? binding.legRight : rig.fallbackLegR;
      const basePivotY = binding ? binding.baseBodyPivotY : 0.88;

      const isFiring = !mate.downed && mate.fireFlashSec > 0;
      const swing = Math.sin(mate.walkPhase);

      if (binding && hasSkeletalRig) {
        if (hiddenInCab) {
          stopSkeletalAnim(binding.skeletal);
          binding.root.position.y = 0;
          binding.root.rotation.set(0, 0, 0);
        } else {
          const botAttacking = !mate.downed && (isFiring || rig.attackAnimHoldSec > 0);
          const botWalking = canWalk && (botHasMotion || rig.walkHoldSec > 0);
          if (botWalking) {
            applySkeletalClip(
              binding.skeletal,
              botAttacking ? "walk-attack" : "walk",
              walkPlaybackRatio(rig.groundSpeed, MODEL_WALK_STRIDE_MPS[mate.modelId], 1, 1.1),
              mate.index + 1,
            );
          } else if (botAttacking) {
            applySkeletalClip(binding.skeletal, "attack", SQUAD_ATTACK_CLIP_RATIO, mate.index + 1);
          } else {
            applySkeletalClip(binding.skeletal, "idle", 1.0, mate.index + 1);
          }
          if (mate.downed) {
            binding.root.position.y = -0.42;
            binding.root.rotation.set(0.38, 0, 0.24);
          } else if (mate.inVehicle) {
            binding.root.position.y = 0;
            binding.root.rotation.set(0, 0, 0);
          } else if (isReviving) {
            binding.root.position.y = -0.22;
            binding.root.rotation.set(0.24, 0, 0);
          } else {
            const hitKick = mate.hitFlashSec > 0 ? -0.12 : 0;
            binding.root.position.y = 0;
            binding.root.rotation.set(hitKick, 0, 0);
          }
        }
      } else if (mate.downed) {
        // Seated wounded collapse grounded cleanly on terrainY (zero floating legs or torso-hip gap)
        if (bodyPivot) {
          bodyPivot.position.y = basePivotY;
          bodyPivot.rotation.set(0.18, 0, 0.16);
        } else if (binding) {
          binding.root.position.y = -0.42;
          binding.root.rotation.set(0.38, 0, 0.24);
        }
        if (head) {
          head.rotation.set(0.24 + Math.sin(t * 2.2 + i) * 0.06, 0, -0.14);
        }
        if (armL) armL.rotation.set(-0.48, 0, 0.28);
        if (armR) armR.rotation.set(-0.56, -0.16, -0.22);
        if (legL) legL.rotation.set(-1.32, 0, -0.18);
        if (legR) legR.rotation.set(-1.26, 0, 0.22);
      } else if (mate.inVehicle) {
        if (bodyPivot) {
          bodyPivot.position.y = basePivotY - 0.32;
          bodyPivot.rotation.set(0.14, 0, 0);
        } else if (binding) {
          binding.root.position.y = -0.16;
          binding.root.rotation.set(0.08 + (isFiring ? -0.05 : 0), 0, 0);
        }
        if (head) {
          head.rotation.set(-0.04, Math.sin(t * 1.4 + i) * 0.12, 0);
        }
        if (armL) armL.rotation.set(-0.68, 0.14, 0);
        if (armR) armR.rotation.set(-0.78 - (isFiring ? 0.16 : 0), -0.08, 0);
        if (legL) legL.rotation.set(-1.05, 0, 0);
        if (legR) legR.rotation.set(-1.05, 0, 0);
      } else if (isReviving) {
        if (bodyPivot) {
          bodyPivot.position.y = basePivotY - 0.28;
          bodyPivot.rotation.set(0.32, 0, 0);
        } else if (binding) {
          binding.root.position.y = -0.22;
          binding.root.rotation.set(0.28, 0, 0);
        }
        if (head) head.rotation.set(0.22, 0, 0);
        if (armL) armL.rotation.set(-0.92, 0.18, 0);
        if (armR) armR.rotation.set(-0.88, -0.18, 0);
        if (legL) legL.rotation.set(-0.65, 0, 0);
        if (legR) legR.rotation.set(0.35, 0, 0);
      } else {
        const hitKick = mate.hitFlashSec > 0 ? -0.18 : 0;
        if (bodyPivot) {
          bodyPivot.position.y = basePivotY;
          bodyPivot.rotation.set(0.08 + hitKick, -swing * 0.06, -swing * 0.05);
        } else if (binding) {
          binding.root.position.y = 0;
          binding.root.rotation.set(
            0.06 + hitKick + (isFiring ? -0.05 : 0),
            -swing * 0.055,
            -swing * 0.05,
          );
        }
        if (head) {
          head.rotation.set(-0.04, Math.sin(t * 1.1 + i * 2.1) * 0.08, 0);
        }
        if (armL) {
          armL.rotation.set(-0.42 - swing * 0.26, 0.12, 0);
        }
        if (armR) {
          armR.rotation.set(-0.62 + (isFiring ? -0.18 : swing * 0.14), -0.06, 0);
        }
        if (legL) legL.rotation.set(swing * 0.62, 0, 0);
        if (legR) legR.rotation.set(-swing * 0.62, 0, 0);
      }

      // Crisp muzzle flash burst on bot gunfire
      if (mate.fireFlashSec > rig.lastFireFlashSec + 0.01) {
        rig.muzzleRoll = (rig.muzzleRoll + GOLDEN_ANGLE_RAD) % (Math.PI * 2);
      }
      rig.lastFireFlashSec = mate.fireFlashSec;
      // A rider hidden inside a closed cab fires from the window, not through the roof
      const showFlash = isFiring && !hiddenInCab;
      if (rig.muzzleFlashVisible !== showFlash) {
        rig.muzzleFlashVisible = showFlash;
        rig.muzzleFlashRig.setEnabled(showFlash);
      }
      rig.muzzleValid = false;
      if (showFlash) {
        const flashRoot = rig.muzzleFlashRig.root;
        if (binding?.weaponMuzzle) {
          binding.weaponMuzzle.computeWorldMatrix(true).getTranslationToRef(flashRoot.position);
          rig.muzzleValid = true;
        } else {
          const side = 0.24;
          const ahead = 0.88;
          const sinM = Math.sin(worldYaw);
          const cosM = Math.cos(worldYaw);
          flashRoot.position.set(
            worldX + side * cosM + ahead * sinM,
            worldY + (mate.inVehicle ? 0.92 : 1.24),
            worldZ - side * sinM + ahead * cosM,
          );
        }
        flashRoot.rotation.set(0, worldYaw, 0);
        const s = 0.78 + Math.abs(Math.sin(t * 58 + rig.muzzleRoll)) * 0.34;
        rig.muzzleFlashRig.updatePulse(s, rig.muzzleRoll, 0.95, 1.0, 0.85);
      }

      // Pulsing cyan/blue ground revive ring when downed
      if (rig.downedRingVisible !== mate.downed) {
        rig.downedRingVisible = mate.downed;
        rig.downedRing.setEnabled(mate.downed);
      }
      if (mate.downed) {
        const ringPulse = 0.92 + Math.sin(t * 6.5 + i) * 0.14;
        rig.downedRing.scaling.set(ringPulse, 1, ringPulse);
      }

      // Glowing cyan revive tether when reviving player or another downed squadmate
      let beamOk = false;
      if (isReviving) {
        let tx = sim.player.x;
        let ty = sim.player.y + 0.14;
        let tz = sim.player.z;
        if (mate.revivingTarget === "player") {
          // Aim downward toward ground/chest pulled 0.55m toward reviving bot so beam never clips 0.55m downed camera lens
          const toBotX = worldX - tx;
          const toBotZ = worldZ - tz;
          const horizDist = Math.hypot(toBotX, toBotZ);
          if (horizDist > 1e-3) {
            const pull = Math.min(0.55, horizDist * 0.72) / horizDist;
            tx += toBotX * pull;
            tz += toBotZ * pull;
          }
        } else if (typeof mate.revivingTarget === "number") {
          const other = sim.squadmates[mate.revivingTarget];
          if (other) {
            tx = other.x;
            ty = other.y + 0.36;
            tz = other.z;
          }
        }
        beamOk = this.orientSegment(
          rig.reviveBeam,
          worldX,
          worldY + 0.88,
          worldZ,
          tx,
          ty,
          tz,
          0.045 + Math.sin(t * 16 + i) * 0.008,
        );
      }
      if (rig.reviveBeamVisible !== beamOk) {
        rig.reviveBeamVisible = beamOk;
        rig.reviveBeam.setEnabled(beamOk);
      }
    }

    for (let i = count; i < this.squadmateRigs.length; i += 1) {
      const rig = this.squadmateRigs[i];
      if (!rig) continue;
      rig.attackAnimHoldSec = 0;
      rig.walkHoldSec = 0;
      rig.prevWalkPhase = 0;
      rig.lastPosX = 0;
      rig.lastPosZ = 0;
      rig.posInitialized = false;
      if (rig.active) {
        rig.active = false;
        rig.root.setEnabled(false);
      }
      if (rig.downedRingVisible) {
        rig.downedRingVisible = false;
        rig.downedRing.setEnabled(false);
      }
      if (rig.reviveBeamVisible) {
        rig.reviveBeamVisible = false;
        rig.reviveBeam.setEnabled(false);
      }
      if (rig.muzzleFlashVisible) {
        rig.muzzleFlashVisible = false;
        rig.muzzleFlashRig.setEnabled(false);
      }
    }

    for (let c = 0; c < COMMANDO_MODEL_IDS.length; c += 1) {
      const modelId = COMMANDO_MODEL_IDS[c];
      if (!modelId) continue;
      const binding = this.commandoModelBindings.get(modelId);
      if (binding && !this.usedCommandoScratch.has(modelId)) {
        stopSkeletalAnim(binding.skeletal);
        if (binding.enabled) {
          binding.enabled = false;
          binding.root.setEnabled(false);
        }
      }
    }
  }

  getRigDiagnostics(): ToxicRigDiagnostics {
    const vehicleKind: VehicleKind = this.activeVehicleKindCached ?? "maverick";
    const usingModel =
      vehicleKind === "thunder"
        ? this.thunderUsingModel
        : vehicleKind === "ambulance"
          ? this.ambulanceUsingModel
          : this.maverickUsingModel;
    const wheelRig = usingModel
      ? this.vehicleWheelRigs[vehicleKind]
      : this.vehicleFallbackWheelRigs[vehicleKind];

    let activeSkinnedZombies = 0;
    const playingZombieClips: string[] = [];
    for (let k = 0; k < REGULAR_ZOMBIE_KINDS.length; k += 1) {
      const kind = REGULAR_ZOMBIE_KINDS[k];
      if (!kind) continue;
      const pool = this.zombieModelPools[kind];
      for (let i = 0; i < pool.length; i += 1) {
        const slot = pool[i];
        if (!slot || !slot.active || !slot.skeletal.hasSkeletalRig) {
          continue;
        }
        activeSkinnedZombies += 1;
        if (slot.skeletal.activeAnim !== "none") {
          playingZombieClips.push(skeletalClipLabel(slot.skeletal.activeAnim));
        }
      }
    }

    let activeSkinnedBots = 0;
    const playingBotClips: string[] = [];
    for (let c = 0; c < COMMANDO_MODEL_IDS.length; c += 1) {
      const modelId = COMMANDO_MODEL_IDS[c];
      if (!modelId) continue;
      const binding = this.commandoModelBindings.get(modelId);
      if (!binding || !binding.enabled || !binding.skeletal.hasSkeletalRig) {
        continue;
      }
      activeSkinnedBots += 1;
      if (binding.skeletal.activeAnim !== "none") {
        playingBotClips.push(skeletalClipLabel(binding.skeletal.activeAnim));
      }
    }

    return {
      vehicleKind,
      boundSteerPivots: wheelRig.steerPivots.length,
      boundSpinWheels: wheelRig.spinNodes.length,
      wheelSpinRad: this.lastVehicleWheelSpinRad,
      wheelSteerRad: this.lastVehicleWheelSteerRad,
      activeSkinnedZombies,
      playingZombieClips,
      activeSkinnedBots,
      playingBotClips,
      bossHasRig: this.bossSkeletal.hasSkeletalRig,
      bossClip:
        this.bossVisibleCached === true ? skeletalClipLabel(this.bossSkeletal.activeAnim) : "none",
    };
  }

  private syncSludgeSeed(sim: EntitiesSimState, t: number): void {
    const rig = this.sludgeSeedRig;
    if (!rig) return;
    const seed = sim.sludgeSeed;
    const viewerX = sim.player.inVehicle ? sim.vehicle.x : sim.player.x;
    const viewerZ = sim.player.inVehicle ? sim.vehicle.z : sim.player.z;
    const dx = seed.x - viewerX;
    const dz = seed.z - viewerZ;
    const show =
      sim.mode === "playing" && !seed.collected && dx * dx + dz * dz <= SLUDGE_SEED_CULL_DIST_SQ;
    if (rig.visibleCached !== show) {
      rig.visibleCached = show;
      rig.root.setEnabled(show);
    }
    if (!show) {
      return;
    }

    rig.root.position.set(seed.x, seed.y, seed.z);
    rig.coreMesh.position.y = 0.88 + Math.sin(t * 2.6) * 0.14;
    rig.coreMesh.rotation.y = t * 1.35;
    const corePulse = 0.96 + Math.sin(t * 4.2) * 0.08;
    rig.coreMesh.scaling.set(corePulse, corePulse, corePulse);

    const ringScale = 0.94 + Math.sin(t * 3.1) * 0.12;
    rig.haloRing.scaling.set(ringScale, 1, ringScale);
    rig.haloMat.alpha = 0.54 + Math.abs(Math.sin(t * 3.4)) * 0.32;

    for (let m = 0; m < rig.motes.length; m += 1) {
      const mote = rig.motes[m];
      if (!mote) continue;
      const phase = (t * 0.62 + m / SLUDGE_SEED_MOTE_COUNT) % 1;
      const ang = t * 1.8 + m * ((Math.PI * 2) / SLUDGE_SEED_MOTE_COUNT);
      const r = 0.34 + Math.sin(phase * Math.PI) * 0.18;
      mote.position.set(Math.cos(ang) * r, 0.38 + phase * 1.85, Math.sin(ang) * r);
      const ms = Math.sin(phase * Math.PI) * 1.1;
      mote.scaling.set(ms, ms, ms);
    }
  }

  private syncTacticalPing(sim: EntitiesSimState, t: number): void {
    const rig = this.tacticalPingRig;
    if (!rig) return;
    const ping = sim.activePing;
    const show = sim.mode === "playing" && ping !== null;
    if (rig.visibleCached !== show) {
      rig.visibleCached = show;
      rig.root.setEnabled(show);
    }
    if (sim.mode !== "playing" || !ping) {
      return;
    }

    const groundY = sampleTerrainHeight(ping.x, ping.z);
    rig.root.position.set(ping.x, groundY, ping.z);

    const fade = ping.ttlSec < 1.5 ? Math.max(0.12, ping.ttlSec / 1.5) : 1;
    const pulse = 0.88 + Math.abs(Math.sin(t * 4.8)) * 0.24;
    rig.spireMesh.scaling.set(pulse, 1, pulse);
    rig.spireMat.alpha = (0.28 + Math.abs(Math.sin(t * 4.8)) * 0.16) * fade;
    rig.coreMat.alpha = (0.62 + Math.abs(Math.sin(t * 6.2)) * 0.26) * fade;

    const ringScale = 0.92 + ((t * 1.15) % 0.45);
    rig.ringMesh.scaling.set(ringScale, 1, ringScale);
    rig.ringMat.alpha = 0.82 * fade;

    rig.crownMesh.position.y = 2.45 + Math.sin(t * 3.8) * 0.24;
    rig.crownMesh.rotation.y = t * 2.4;
  }

  private syncFuelCans(sim: EntitiesSimState, t: number): void {
    const cans = sim.fuelCans ?? [];
    const showMission = sim.mode === "playing";
    let used = 0;
    for (let i = 0; i < cans.length && used < this.fuelCanSlots.length; i += 1) {
      const can = cans[i];
      if (!can || can.consumed) continue;
      const slot = this.fuelCanSlots[used];
      used += 1;
      if (!slot) continue;
      const isCarried = can.carried || sim.player.carryingFuelCanId === can.id;
      const visible = showMission && !(isCarried && sim.player.inVehicle);
      if (slot.active !== visible) {
        slot.active = visible;
        slot.root.setEnabled(visible);
      }
      if (!visible) continue;
      if (isCarried) {
        const sinY = Math.sin(sim.player.yaw);
        const cosY = Math.cos(sim.player.yaw);
        const cx = sim.player.x + sinY * 0.62 + cosY * 0.34;
        const cz = sim.player.z + cosY * 0.62 - sinY * 0.34;
        const cy = sim.player.y + 0.84 + Math.sin(sim.player.walkPhase * 2) * 0.03;
        slot.root.position.set(cx, cy, cz);
        slot.root.rotation.set(0.12, sim.player.yaw, 0);
        if (slot.ringMesh.isEnabled()) {
          slot.ringMesh.setEnabled(false);
        }
      } else {
        const groundY = sampleTerrainHeight(can.x, can.z);
        slot.root.position.set(can.x, groundY + 0.04, can.z);
        slot.root.rotation.set(0, t * 0.8 + i * 1.4, 0);
        if (!slot.ringMesh.isEnabled()) {
          slot.ringMesh.setEnabled(true);
        }
        const ringPulse = 0.92 + Math.sin(t * 4.5 + i) * 0.14;
        slot.ringMesh.scaling.set(ringPulse, 1, ringPulse);
      }
    }
    for (let i = used; i < this.fuelCanSlots.length; i += 1) {
      const slot = this.fuelCanSlots[i];
      if (slot && slot.active) {
        slot.active = false;
        slot.root.setEnabled(false);
      }
    }
  }

  private syncBaitLure(sim: EntitiesSimState, t: number): void {
    const bait = sim.baitLure;
    const activeBait =
      sim.mode === "playing" && bait !== undefined && bait.active && bait.ttlSec > 0 ? bait : null;
    const show = activeBait !== null;
    if (this.baitLureVisibleCached !== show) {
      this.baitLureVisibleCached = show;
      this.baitLureRoot.setEnabled(show);
    }
    if (!activeBait) {
      return;
    }
    const groundY = sampleTerrainHeight(activeBait.x, activeBait.z);
    this.baitLureRoot.position.set(activeBait.x, groundY + 0.02, activeBait.z);
    const pulse = 0.5 + 0.5 * Math.sin(t * 12);
    Color3.LerpToRef(
      BAIT_BEACON_CYAN_COLOR,
      BAIT_BEACON_AMBER_COLOR,
      pulse,
      this.baitLureBeaconMat.emissiveColor,
    );
    Color3.LerpToRef(
      BAIT_BEACON_CYAN_COLOR,
      BAIT_BEACON_AMBER_COLOR,
      1 - pulse,
      this.baitLureRingMat.emissiveColor,
    );
    const bScale = 0.88 + pulse * 0.36;
    this.baitLureBeaconMesh.scaling.set(bScale, bScale, bScale);
    const wave = (t * 1.4) % 1;
    const ringR = 0.65 + wave * 3.8;
    this.baitLureRingMesh.scaling.set(ringR, 1, ringR);
    this.baitLureRingMat.alpha = Math.max(0.05, (1 - wave) * 0.78);
  }

  private spawnFlyingLimbGibs(
    x: number,
    y: number,
    z: number,
    count: number,
    seedBase: number,
  ): void {
    const n = Math.min(count, 6);
    for (let k = 0; k < n; k += 1) {
      const gib = this.limbGibPool[this.limbGibCursor];
      this.limbGibCursor = (this.limbGibCursor + 1) % this.limbGibPool.length;
      if (!gib) continue;
      const seed = seedBase + k * 73;
      const ang = (seed * GOLDEN_ANGLE_RAD) % (Math.PI * 2);
      const horiz = 2.6 + ((seed * 31) % 100) * 0.048;
      gib.active = true;
      gib.x = x;
      gib.y = y + 0.15;
      gib.z = z;
      gib.vx = Math.cos(ang) * horiz;
      gib.vy = 3.8 + ((seed * 47) % 100) * 0.044;
      gib.vz = Math.sin(ang) * horiz;
      gib.rx = (seed * 0.37) % (Math.PI * 2);
      gib.ry = (seed * 0.71) % (Math.PI * 2);
      gib.rz = (seed * 0.53) % (Math.PI * 2);
      gib.avx = 5.5 + ((seed * 19) % 40) * 0.16;
      gib.avy = 4.2 + ((seed * 29) % 40) * 0.14;
      gib.avz = 6.0 + ((seed * 41) % 40) * 0.15;
      const isLimb = (k & 1) === 0;
      gib.sx = isLimb ? 0.13 : 0.19;
      gib.sy = isLimb ? 0.44 : 0.22;
      gib.sz = isLimb ? 0.13 : 0.19;
      gib.ageSec = 0;
      gib.maxAgeSec = 1.65 + ((seed * 13) % 50) * 0.015;
    }
  }

  private stepAndUploadFlyingGibs(dtSec: number): void {
    for (let i = 0; i < this.limbGibPool.length; i += 1) {
      const gib = this.limbGibPool[i];
      if (!gib || !gib.active) continue;
      gib.ageSec += dtSec;
      if (gib.ageSec >= gib.maxAgeSec) {
        gib.active = false;
        continue;
      }
      gib.vy -= 14.5 * dtSec;
      gib.x += gib.vx * dtSec;
      gib.y += gib.vy * dtSec;
      gib.z += gib.vz * dtSec;
      const groundY = sampleTerrainHeight(gib.x, gib.z) + 0.07;
      if (gib.y < groundY) {
        gib.y = groundY;
        if (Math.abs(gib.vy) > 1.1) {
          gib.vy = Math.abs(gib.vy) * 0.38;
          gib.vx *= 0.62;
          gib.vz *= 0.62;
          gib.avx *= 0.65;
          gib.avy *= 0.65;
          gib.avz *= 0.65;
        } else {
          gib.vy = 0;
          gib.vx *= 0.82;
          gib.vz *= 0.82;
          gib.avx *= 0.8;
          gib.avy *= 0.8;
          gib.avz *= 0.8;
        }
      }
      gib.rx += gib.avx * dtSec;
      gib.ry += gib.avy * dtSec;
      gib.rz += gib.avz * dtSec;

      const remain = gib.maxAgeSec - gib.ageSec;
      const fade = remain < 0.35 ? Math.max(0.05, remain / 0.35) : 1;
      Quaternion.RotationYawPitchRollToRef(gib.ry, gib.rx, gib.rz, this.thinRotScratch);
      this.writeGib(
        gib.x,
        gib.y,
        gib.z,
        gib.sx * fade,
        gib.sy * fade,
        gib.sz * fade,
        this.thinRotScratch,
        0.85,
      );
    }

    const activeCount = this.gibWriteCount;
    if (activeCount > 0) {
      this.limbGibBatchMesh.thinInstanceCount = activeCount;
      this.limbGibBatchMesh.alwaysSelectAsActiveMesh = true;
      if (!this.limbGibBatchMesh.isEnabled()) {
        this.limbGibBatchMesh.setEnabled(true);
      }
      this.limbGibBatchMesh.thinInstanceBufferUpdated("matrix");
      this.limbGibBatchMesh.thinInstanceBufferUpdated("color");
    } else if (this.limbGibActiveCount > 0 || this.limbGibBatchMesh.isEnabled()) {
      this.clearThinPool(this.limbGibBatchMesh);
    }
    this.limbGibActiveCount = activeCount;
  }

  private syncGallagherShockwave(dtSec: number, t: number): void {
    if (!this.gallagherWaveActive) {
      return;
    }
    this.gallagherWaveElapsedSec += dtSec;
    if (this.gallagherWaveElapsedSec >= GALLAGHER_WAVE_DURATION_SEC) {
      this.gallagherWaveActive = false;
      this.gallagherRingMesh.setEnabled(false);
      this.gallagherCoreMesh.setEnabled(false);
      return;
    }
    const u = Math.max(0, Math.min(1, this.gallagherWaveElapsedSec / GALLAGHER_WAVE_DURATION_SEC));
    const ease = 1 - (1 - u) * (1 - u);
    const groundY = sampleTerrainHeight(this.gallagherWaveX, this.gallagherWaveZ);
    const ringRadius = 1.6 + ease * 22.5;
    if (!this.gallagherRingMesh.isEnabled()) {
      this.gallagherRingMesh.setEnabled(true);
    }
    this.gallagherRingMesh.position.set(this.gallagherWaveX, groundY + 0.14, this.gallagherWaveZ);
    this.gallagherRingMesh.scaling.set(ringRadius, 1, ringRadius);
    if (this.gallagherRingMesh.rotationQuaternion) {
      this.orientToTerrainNormal(
        this.gallagherWaveX,
        this.gallagherWaveZ,
        t * 1.4,
        this.gallagherRingMesh.rotationQuaternion,
      );
    }
    Color3.LerpToRef(
      MEDIC_GOLD_RIM_COLOR,
      MEDIC_OVERCHARGE_CYAN_COLOR,
      u,
      this.gallagherRingMat.emissiveColor,
    );
    this.gallagherRingMat.alpha = Math.max(0.02, (1 - u) * (1 - u) * 0.92);

    const showCore = u < 0.35;
    if (this.gallagherCoreMesh.isEnabled() !== showCore) {
      this.gallagherCoreMesh.setEnabled(showCore);
    }
    if (showCore) {
      const uc = u / 0.35;
      const coreScale = 2.4 + uc * 11.5;
      this.gallagherCoreMesh.position.set(this.gallagherWaveX, groundY + 1.2, this.gallagherWaveZ);
      this.gallagherCoreMesh.scaling.set(coreScale, coreScale * 0.72, coreScale);
      this.gallagherCoreMat.alpha = Math.max(0.02, (1 - uc) * (1 - uc) * 0.85);
    }
  }

  private syncProjectiles(sim: EntitiesSimState, dtSec: number, t: number): void {
    this.seenProjIdsScratch.clear();
    for (let i = 0; i < sim.projectiles.length; i += 1) {
      const p = sim.projectiles[i];
      if (p) {
        this.seenProjIdsScratch.add(p.id);
      }
    }

    this.syncGrenadeProjectiles(sim, dtSec, t);
    this.syncAcidSpitProjectiles(sim, dtSec, t);
    this.syncSludgeArtilleryProjectiles(sim, dtSec, t);
    this.syncFireballProjectiles(sim, dtSec, t);
  }

  private syncGrenadeProjectiles(sim: EntitiesSimState, dtSec: number, t: number): void {
    // Release slots whose grenade detonated/despawned
    for (let i = 0; i < this.grenadeSlots.length; i += 1) {
      const slot = this.grenadeSlots[i];
      if (!slot) continue;
      if (slot.active && !this.seenProjIdsScratch.has(slot.assignedProjId)) {
        slot.active = false;
        slot.assignedProjId = -1;
        slot.root.setEnabled(false);
        slot.groundRingMesh.setEnabled(false);
        this.releaseThrownBody(slot, i);
      }
    }

    // Update active grenades / molotovs / bait canisters / thumper & mortar shells
    for (let i = 0; i < sim.projectiles.length; i += 1) {
      const proj = sim.projectiles[i];
      if (
        !proj ||
        (proj.kind !== "grenade" &&
          proj.kind !== "molotov" &&
          proj.kind !== "bait-grenade" &&
          proj.kind !== "thumper" &&
          proj.kind !== "mortar")
      ) {
        continue;
      }

      let slot: GrenadeProjectileSlot | undefined;
      for (let s = 0; s < this.grenadeSlots.length; s += 1) {
        const cand = this.grenadeSlots[s];
        if (cand && cand.active && cand.assignedProjId === proj.id) {
          slot = cand;
          break;
        }
      }
      if (!slot) {
        for (let s = 0; s < this.grenadeSlots.length; s += 1) {
          const cand = this.grenadeSlots[s];
          if (cand && !cand.active) {
            slot = cand;
            slot.active = true;
            slot.assignedProjId = proj.id;
            slot.kind = proj.kind;
            slot.rotX = (proj.id * 1.37) % (Math.PI * 2);
            slot.rotZ = (proj.id * 0.91) % (Math.PI * 2);
            slot.trailEmitAccum = GRENADE_TRAIL_EMIT_INTERVAL_SEC; // emit an immediate trail pip on launch frame
            slot.root.setEnabled(true);
            slot.launchAgeSec = 0;
            slot.fromHand =
              proj.fromPlayer &&
              !sim.player.inVehicle &&
              Math.hypot(proj.x - sim.player.x, proj.z - sim.player.z) < 1.6;
            this.showThrownBody(slot, s);
            break;
          }
        }
      }
      if (!slot) continue;

      // Leaves the left hand, below and beside the view axis, and joins the sim's arc within 0.2 s
      const handP = slot.fromHand ? Math.max(0, 1 - slot.launchAgeSec / HAND_RELEASE_BLEND_SEC) : 0;
      slot.launchAgeSec += dtSec;
      const handW = handP * handP;
      const isShell = proj.kind === "thumper" || proj.kind === "mortar";
      const side = (isShell ? 0.26 : -0.16) * handW;
      const drawX = proj.x + Math.cos(sim.player.yaw) * side;
      const drawY = proj.y - 0.16 * handW;
      const drawZ = proj.z - Math.sin(sim.player.yaw) * side;
      slot.root.position.set(drawX, drawY, drawZ);
      // Life size at arm's length; enlarged in flight so it can still be followed on a TV
      const cam = this.scene.activeCamera;
      const camDist = cam
        ? Math.hypot(cam.position.x - drawX, cam.position.y - drawY, cam.position.z - drawZ)
        : 10;
      const grow = Math.max(0, Math.min(1, (camDist - 1.2) / 7));
      slot.spinPivot.scaling.setAll(1 + (GRENADE_MODEL_SCALE - 1) * grow);
      const speed = Math.hypot(proj.vx, proj.vy, proj.vz);
      const spinScale = speed > 1.2 ? 1.0 : 0.25;
      slot.rotX += dtSec * 11.0 * spinScale;
      slot.rotZ += dtSec * 7.0 * spinScale;
      const yaw = Math.hypot(proj.vx, proj.vz) > 0.1 ? Math.atan2(proj.vx, proj.vz) : 0;
      if (isShell) {
        slot.spinPivot.rotation.set(
          -Math.atan2(proj.vy, Math.max(0.01, Math.hypot(proj.vx, proj.vz))),
          yaw,
          slot.rotZ,
        );
      } else {
        slot.spinPivot.rotation.set(slot.rotX, yaw, slot.rotZ);
      }

      // Crisp blinking beacon LED & ground ring styled by ordnance kind
      const urgency = Math.max(0, Math.min(1, 1 - proj.ttlSec / 1.7));
      const blinkFreq = 5.5 + urgency * 14.5;
      const pulse = 0.5 + 0.5 * Math.sin(t * blinkFreq * Math.PI * 2 + proj.id);
      const sharpBlink = pulse * pulse;
      if (proj.kind === "molotov") {
        Color3.LerpToRef(
          MOLOTOV_BEACON_COLOR,
          GRENADE_BEACON_HOT_COLOR,
          sharpBlink * 0.72,
          slot.beaconMat.emissiveColor,
        );
        slot.groundRingMat.emissiveColor.copyFrom(MOLOTOV_BEACON_COLOR);
      } else if (proj.kind === "bait-grenade") {
        Color3.LerpToRef(
          BAIT_BEACON_CYAN_COLOR,
          BAIT_BEACON_AMBER_COLOR,
          pulse,
          slot.beaconMat.emissiveColor,
        );
        slot.groundRingMat.emissiveColor.copyFrom(BAIT_BEACON_CYAN_COLOR);
      } else if (proj.kind === "thumper" || proj.kind === "mortar") {
        Color3.LerpToRef(
          ORDNANCE_BEACON_COLOR,
          GRENADE_BEACON_HOT_COLOR,
          sharpBlink * 0.65,
          slot.beaconMat.emissiveColor,
        );
        slot.groundRingMat.emissiveColor.copyFrom(ORDNANCE_BEACON_COLOR);
      } else {
        Color3.LerpToRef(
          GRENADE_BEACON_DIM_COLOR,
          GRENADE_BEACON_HOT_COLOR,
          sharpBlink * 0.72,
          slot.beaconMat.emissiveColor,
        );
        slot.groundRingMat.emissiveColor.copyFrom(GRENADE_BEACON_DIM_COLOR);
      }
      slot.beaconMat.alpha = 0.72 + sharpBlink * 0.26;
      const beaconScale = (0.82 + sharpBlink * 0.34 + urgency * 0.14) * (0.12 + grow * 0.88);
      slot.beaconMesh.scaling.set(beaconScale, beaconScale, beaconScale);

      // Terrain-aligned pulsing crimson ground danger ring beneath flying & landed grenades
      const groundY = sampleTerrainHeight(proj.x, proj.z);
      const heightAboveGround = Math.max(0, proj.y - groundY);
      const altitudeFactor = Math.max(0.42, 1 - Math.min(1, heightAboveGround / 5.5) * 0.58);
      const ringRadius = 1.2 + urgency * 0.72 + sharpBlink * 0.38;
      slot.groundRingMat.alpha = (0.25 + sharpBlink * 0.32 + urgency * 0.15) * altitudeFactor;
      slot.groundRingMesh.position.set(proj.x, groundY + 0.09, proj.z);
      slot.groundRingMesh.scaling.set(ringRadius, 1, ringRadius);
      if (slot.groundRingMesh.rotationQuaternion) {
        this.orientToTerrainNormal(
          proj.x,
          proj.z,
          t * 0.8 + proj.id * 1.13,
          slot.groundRingMesh.rotationQuaternion,
        );
      }
      if (!slot.groundRingMesh.isEnabled()) {
        slot.groundRingMesh.setEnabled(true);
      }

      slot.trailEmitAccum += dtSec;
      if (
        slot.trailEmitAccum >= GRENADE_TRAIL_EMIT_INTERVAL_SEC &&
        (speed > 0.8 || !slot.trailHasActive)
      ) {
        slot.trailEmitAccum = 0;
        const wIdx = slot.trailCursor;
        slot.trailCursor = (wIdx + 1) % GRENADE_TRAIL_WISPS;
        slot.trailX[wIdx] = drawX;
        slot.trailY[wIdx] = drawY;
        slot.trailZ[wIdx] = drawZ;
        slot.trailAge[wIdx] = 0;
        slot.trailLaunchAge[wIdx] = slot.launchAgeSec;
        slot.trailHasActive = true;
      }
    }

    // A lit rag throws flame; everything else leaves a thin fuse-smoke thread
    for (let i = 0; i < this.grenadeSlots.length; i += 1) {
      const slot = this.grenadeSlots[i];
      if (!slot || !slot.trailHasActive) continue;
      let anyLive = false;
      for (let w = 0; w < GRENADE_TRAIL_WISPS; w += 1) {
        const age = (slot.trailAge[w] ?? GRENADE_TRAIL_LIFE_SEC + 1) + dtSec;
        slot.trailAge[w] = age;
        if (age >= GRENADE_TRAIL_LIFE_SEC) continue;
        anyLive = true;
        const u = age / GRENADE_TRAIL_LIFE_SEC;
        const x = slot.trailX[w] ?? 0;
        const y = (slot.trailY[w] ?? 0) + age * 0.35;
        const z = slot.trailZ[w] ?? 0;
        if (slot.kind === "molotov") {
          // Not from the first instants: a glow left hanging at the hand sits right on the lens
          if ((slot.trailLaunchAge[w] ?? 0) < HAND_RELEASE_BLEND_SEC) continue;
          this.pushGlow(x, y, z, 0.2 * (1 - u * 0.7), 1, 0.46 - u * 0.22, 0.1, 0.7 * (1 - u));
        } else {
          this.pushGoo(
            x,
            y,
            z,
            0.1 + u * 0.26,
            0,
            0,
            0,
            0,
            w * 1.7,
            GORE_FRAME_PUFF + (w % GORE_PUFF_FRAMES),
            0.05 + u * 0.3,
            SMOKE_TINT,
            0.34 * (1 - u),
          );
        }
      }
      slot.trailHasActive = anyLive;
    }
  }

  /** Shrinks solid projectiles and chunks at the lens; `fullSizeAtM` stretches the fade distance. */
  private lensFadeAt(x: number, y: number, z: number, fullSizeAtM = 1): number {
    const cam = this.scene.activeCamera;
    return cam
      ? Math.max(
          0.001,
          nearCameraFade(
            Math.hypot(cam.position.x - x, cam.position.y - y, cam.position.z - z) / fullSizeAtM,
          ),
        )
      : 1;
  }

  private setUnitVelocity(vx: number, vy: number, vz: number): number {
    const speed = Math.hypot(vx, vy, vz);
    if (speed > 1e-4) {
      this.scratchVel.set(vx / speed, vy / speed, vz / speed);
    } else {
      this.scratchVel.set(0, -1, 0);
    }
    return speed;
  }

  /** One falling drop from a projectile's wake, stretched along its own velocity. */
  private pushTrailDrop(
    slot: ProjectileTrail,
    index: number,
    age: number,
    u: number,
    halfGravity: number,
    width: number,
    tint: GooTint,
  ): void {
    const vx = slot.trailVx[index] ?? 0;
    const vz = slot.trailVz[index] ?? 0;
    const x = (slot.trailX[index] ?? 0) + vx * age;
    const z = (slot.trailZ[index] ?? 0) + vz * age;
    const y = (slot.trailY[index] ?? 0) - halfGravity * age * age;
    if (y < sampleTerrainHeight(x, z)) {
      return;
    }
    const speed = this.setUnitVelocity(vx, -2 * halfGravity * age, vz);
    this.pushGoo(
      x,
      y,
      z,
      width * (1.3 - u * 0.5),
      this.scratchVel.x,
      this.scratchVel.y,
      this.scratchVel.z,
      width * 1.6 + speed * 0.035,
      0,
      GORE_FRAME_STREAK + (index % GORE_STREAK_FRAMES),
      0.16 + u * 0.4,
      tint,
      1,
    );
  }

  private syncAcidSpitProjectiles(sim: EntitiesSimState, dtSec: number, t: number): void {
    for (let i = 0; i < this.acidSpitSlots.length; i += 1) {
      const slot = this.acidSpitSlots[i];
      if (!slot) continue;
      if (slot.active && !this.seenProjIdsScratch.has(slot.assignedProjId)) {
        slot.active = false;
        slot.assignedProjId = -1;
        slot.root.setEnabled(false);
      }
    }

    for (let i = 0; i < sim.projectiles.length; i += 1) {
      const proj = sim.projectiles[i];
      if (!proj || proj.kind !== "acid-spit") continue;

      let slot: AcidSpitProjectileSlot | undefined;
      for (let s = 0; s < this.acidSpitSlots.length; s += 1) {
        const cand = this.acidSpitSlots[s];
        if (cand && cand.active && cand.assignedProjId === proj.id) {
          slot = cand;
          break;
        }
      }
      if (!slot) {
        for (let s = 0; s < this.acidSpitSlots.length; s += 1) {
          const cand = this.acidSpitSlots[s];
          if (cand && !cand.active) {
            slot = cand;
            slot.active = true;
            slot.assignedProjId = proj.id;
            slot.trailEmitAccum = 0.03;
            slot.root.setEnabled(true);
            break;
          }
        }
      }
      if (!slot) continue;

      slot.root.position.set(proj.x, proj.y, proj.z);
      if (slot.root.rotationQuaternion) {
        this.orientToVelocity(proj.vx, proj.vy, proj.vz, slot.root.rotationQuaternion);
      }

      // Lumpy wad wobbling in flight, wrapped in spray torn off by the air
      const wobbleX = 1 + 0.16 * Math.sin(t * 25 + proj.id * 1.7);
      const wobbleY = 1 + 0.16 * Math.cos(t * 22 + proj.id * 2.3);
      const wobbleZ = 1 + 0.08 * Math.sin(t * 18 + proj.id * 0.9);
      const lensFade = this.lensFadeAt(proj.x, proj.y, proj.z);
      slot.coreMesh.scaling.set(
        0.27 * wobbleX * lensFade,
        0.27 * wobbleY * lensFade,
        0.46 * wobbleZ * lensFade,
      );
      slot.coreMesh.rotation.z = t * 5 + proj.id;
      this.setUnitVelocity(proj.vx, proj.vy, proj.vz);
      const bile = BLOOD_TINT.toxic;
      for (let d = 0; d < ACID_SPRAY_COUNT; d += 1) {
        const phase = t * (9 + d * 2) + proj.id * 1.9 + d * 2.1;
        const back = 0.16 + d * 0.2;
        this.pushGoo(
          proj.x - this.scratchVel.x * back + Math.cos(phase) * 0.05,
          proj.y - this.scratchVel.y * back + Math.sin(phase) * 0.05,
          proj.z - this.scratchVel.z * back,
          0.3 - d * 0.07,
          this.scratchVel.x,
          this.scratchVel.y,
          this.scratchVel.z,
          0.62 - d * 0.1,
          0,
          GORE_FRAME_STREAK + (d % GORE_STREAK_FRAMES),
          0.16 + d * 0.12,
          bile,
          0.95,
        );
      }
      this.pushGlow(proj.x, proj.y, proj.z, 0.8, 0.32, 0.5, 0.06, 0.22);

      // Gravity-dripping lime acid trail flecks falling away in wake
      slot.trailEmitAccum += dtSec;
      if (slot.trailEmitAccum >= 0.026) {
        slot.trailEmitAccum = 0;
        const fIdx = slot.trailCursor;
        slot.trailCursor = (fIdx + 1) % ACID_TRAIL_FLECKS;
        const jitterSeed = proj.id * 37 + fIdx * 71;
        const jAng = (jitterSeed * 2.399963) % (Math.PI * 2);
        slot.trailX[fIdx] = proj.x + Math.cos(jAng) * 0.12;
        slot.trailY[fIdx] = proj.y - 0.05;
        slot.trailZ[fIdx] = proj.z + Math.sin(jAng) * 0.12;
        slot.trailVx[fIdx] = Math.cos(jAng) * 0.95;
        slot.trailVz[fIdx] = Math.sin(jAng) * 0.95;
        slot.trailAge[fIdx] = 0;
        slot.trailHasActive = true;
      }
    }

    for (let i = 0; i < this.acidSpitSlots.length; i += 1) {
      const slot = this.acidSpitSlots[i];
      if (!slot || !slot.trailHasActive) continue;
      let anyLive = false;
      for (let f = 0; f < ACID_TRAIL_FLECKS; f += 1) {
        const age = (slot.trailAge[f] ?? ACID_TRAIL_LIFE_SEC + 1) + dtSec;
        slot.trailAge[f] = age;
        if (age < ACID_TRAIL_LIFE_SEC) {
          anyLive = true;
          this.pushTrailDrop(slot, f, age, age / ACID_TRAIL_LIFE_SEC, 4.9, 0.075, BLOOD_TINT.toxic);
        }
      }
      slot.trailHasActive = anyLive;
    }
  }

  private syncSludgeArtilleryProjectiles(sim: EntitiesSimState, dtSec: number, t: number): void {
    for (let i = 0; i < this.sludgeArtillerySlots.length; i += 1) {
      const slot = this.sludgeArtillerySlots[i];
      if (!slot) continue;
      if (slot.active && !this.seenProjIdsScratch.has(slot.assignedProjId)) {
        slot.active = false;
        slot.assignedProjId = -1;
        slot.root.setEnabled(false);
      }
    }

    for (let i = 0; i < sim.projectiles.length; i += 1) {
      const proj = sim.projectiles[i];
      if (!proj || proj.kind !== "sludge-artillery") continue;

      let slot: SludgeArtilleryProjectileSlot | undefined;
      for (let s = 0; s < this.sludgeArtillerySlots.length; s += 1) {
        const cand = this.sludgeArtillerySlots[s];
        if (cand && cand.active && cand.assignedProjId === proj.id) {
          slot = cand;
          break;
        }
      }
      if (!slot) {
        for (let s = 0; s < this.sludgeArtillerySlots.length; s += 1) {
          const cand = this.sludgeArtillerySlots[s];
          if (cand && !cand.active) {
            slot = cand;
            slot.active = true;
            slot.assignedProjId = proj.id;
            slot.trailEmitAccum = 0.03;
            slot.root.setEnabled(true);
            break;
          }
        }
      }
      if (!slot) continue;

      // Heavy tar boulder tumbling end over end, trailing smoke and dripping molten sludge
      slot.root.position.set(proj.x, proj.y, proj.z);
      const lensFade = this.lensFadeAt(proj.x, proj.y, proj.z);
      const throb = 1 + 0.05 * Math.sin(t * 13 + proj.id);
      slot.coreMesh.scaling.set(
        0.74 * throb * lensFade,
        0.66 * lensFade,
        (0.86 / throb) * lensFade,
      );
      slot.coreMesh.rotation.set(t * 3.1 + proj.id, proj.id * 1.7, t * 1.9);
      this.pushGlow(proj.x, proj.y, proj.z, 1.5, 1, 0.16, 0.05, 0.26 + 0.05 * Math.sin(t * 17));

      // Gravity-dripping crimson-ember drops falling away in parabolic wake
      slot.trailEmitAccum += dtSec;
      if (slot.trailEmitAccum >= ARTILLERY_TRAIL_EMIT_SEC) {
        slot.trailEmitAccum = 0;
        const fIdx = slot.trailCursor;
        slot.trailCursor = (fIdx + 1) % ARTILLERY_TRAIL_FLECKS;
        const jitterSeed = proj.id * 43 + fIdx * 79;
        const jAng = (jitterSeed * GOLDEN_ANGLE_RAD) % (Math.PI * 2);
        slot.trailX[fIdx] = proj.x + Math.cos(jAng) * 0.22;
        slot.trailY[fIdx] = proj.y - 0.08;
        slot.trailZ[fIdx] = proj.z + Math.sin(jAng) * 0.22;
        slot.trailVx[fIdx] = Math.cos(jAng) * 1.25;
        slot.trailVz[fIdx] = Math.sin(jAng) * 1.25;
        slot.trailAge[fIdx] = 0;
        slot.trailHasActive = true;
      }
    }

    for (let i = 0; i < this.sludgeArtillerySlots.length; i += 1) {
      const slot = this.sludgeArtillerySlots[i];
      if (!slot || !slot.trailHasActive) continue;
      let anyLive = false;
      for (let f = 0; f < ARTILLERY_TRAIL_FLECKS; f += 1) {
        const age = (slot.trailAge[f] ?? ARTILLERY_TRAIL_LIFE_SEC + 1) + dtSec;
        slot.trailAge[f] = age;
        if (age >= ARTILLERY_TRAIL_LIFE_SEC) continue;
        anyLive = true;
        const u = age / ARTILLERY_TRAIL_LIFE_SEC;
        if (f % 3 === 0) {
          this.pushTrailDrop(slot, f, age, u, 5.4, 0.12, BLOOD_TINT.molten);
        } else {
          this.pushGoo(
            (slot.trailX[f] ?? 0) + (slot.trailVx[f] ?? 0) * age * 0.3,
            (slot.trailY[f] ?? 0) + age * 0.5,
            (slot.trailZ[f] ?? 0) + (slot.trailVz[f] ?? 0) * age * 0.3,
            0.5 + u * 0.95,
            0,
            0,
            0,
            0,
            f * 2.1 + age,
            GORE_FRAME_PUFF + (f % GORE_PUFF_FRAMES),
            0.04 + u * 0.4,
            SMOKE_TINT,
            0.72 * (1 - u),
          );
        }
      }
      slot.trailHasActive = anyLive;
    }
  }

  private syncFireballProjectiles(sim: EntitiesSimState, dtSec: number, t: number): void {
    for (let i = 0; i < this.fireballSlots.length; i += 1) {
      const slot = this.fireballSlots[i];
      if (!slot) continue;
      if (slot.active && !this.seenProjIdsScratch.has(slot.assignedProjId)) {
        slot.active = false;
        slot.assignedProjId = -1;
        slot.root.setEnabled(false);
      }
    }

    for (let i = 0; i < sim.projectiles.length; i += 1) {
      const proj = sim.projectiles[i];
      if (!proj || proj.kind !== "fireball") continue;

      let slot: FireballProjectileSlot | undefined;
      for (let s = 0; s < this.fireballSlots.length; s += 1) {
        const cand = this.fireballSlots[s];
        if (cand && cand.active && cand.assignedProjId === proj.id) {
          slot = cand;
          break;
        }
      }
      if (!slot) {
        for (let s = 0; s < this.fireballSlots.length; s += 1) {
          const cand = this.fireballSlots[s];
          if (cand && !cand.active) {
            slot = cand;
            slot.active = true;
            slot.assignedProjId = proj.id;
            slot.trailEmitAccum = 0.03;
            slot.root.setEnabled(true);
            break;
          }
        }
      }
      if (!slot) continue;

      slot.root.position.set(proj.x, proj.y, proj.z);
      if (slot.root.rotationQuaternion) {
        this.orientToVelocity(proj.vx, proj.vy, proj.vz, slot.root.rotationQuaternion);
      }

      // Incandescent white-gold pulsing core
      const corePulse = 0.94 + 0.16 * Math.sin(t * 32 + proj.id);
      slot.coreMesh.scaling.set(corePulse, corePulse, corePulse * 1.22);

      // 2 counter-rotating jagged additive fire-shell billboards
      const innerScale = 0.96 + 0.12 * Math.sin(t * 24 + proj.id * 1.3);
      slot.shellInner.rotation.z = t * 7.5 + proj.id;
      slot.shellInner.scaling.set(innerScale, innerScale, innerScale);

      const outerScale = 1.24 + 0.14 * Math.cos(t * 19 + proj.id * 0.7);
      slot.shellOuter.rotation.z = -t * 5.2 - proj.id * 1.1;
      slot.shellOuter.scaling.set(outerScale, outerScale, outerScale);

      // Compact crackling kinetic gold-amber ring + 3 plasma-lightning tendrils
      const ringS = 0.9 + 0.15 * Math.sin(t * 28 + proj.id);
      slot.kineticRing.rotation.set(t * 9.5 + proj.id, t * 6.5, t * 11.2);
      slot.kineticRing.scaling.set(ringS, ringS, ringS);

      for (let a = 0; a < slot.plasmaArcs.length; a += 1) {
        const arc = slot.plasmaArcs[a];
        if (!arc) continue;
        const ang = t * (16 + a * 4) + proj.id * 1.7 + (a * Math.PI * 2) / slot.plasmaArcs.length;
        const endR = 0.56 + 0.16 * Math.sin(t * 32 + a * 2.1);
        this.orientSegment(
          arc,
          Math.cos(ang) * 0.12,
          Math.sin(ang) * 0.12,
          0,
          Math.cos(ang + 0.7) * endR,
          Math.sin(ang + 0.7) * endR,
          Math.cos(t * 22 + a) * 0.25,
          0.62,
        );
      }

      // Fiery trailing flame/ember wake (4 fading fire wisps)
      slot.trailEmitAccum += dtSec;
      if (slot.trailEmitAccum >= 0.025) {
        slot.trailEmitAccum = 0;
        const wIdx = slot.trailCursor;
        slot.trailCursor = (wIdx + 1) % FIREBALL_TRAIL_WISPS;
        slot.trailX[wIdx] = proj.x;
        slot.trailY[wIdx] = proj.y;
        slot.trailZ[wIdx] = proj.z;
        slot.trailAge[wIdx] = 0;
        slot.trailHasActive = true;
      }
    }

    for (let i = 0; i < this.fireballSlots.length; i += 1) {
      const slot = this.fireballSlots[i];
      if (!slot || !slot.trailHasActive) continue;
      let anyLive = false;
      for (let w = 0; w < FIREBALL_TRAIL_WISPS; w += 1) {
        const age = (slot.trailAge[w] ?? FIREBALL_TRAIL_LIFE_SEC + 1) + dtSec;
        slot.trailAge[w] = age;
        if (age >= FIREBALL_TRAIL_LIFE_SEC) continue;
        anyLive = true;
        const u = age / FIREBALL_TRAIL_LIFE_SEC;
        this.pushGlow(
          slot.trailX[w] ?? 0,
          (slot.trailY[w] ?? 0) + age * 0.95,
          slot.trailZ[w] ?? 0,
          (0.72 - u * 0.48) * (1 + u * 0.2),
          1,
          0.42 - u * 0.24,
          0.08,
          0.8 * (1 - u),
        );
      }
      slot.trailHasActive = anyLive;
    }
  }

  /** Parsed once per colour string: the sim only ever uses a handful. */
  private tracerColorFor(hex: string): Color3 {
    let color = this.tracerColorCache.get(hex);
    if (!color) {
      color = new Color3(1, 0.86, 0.48);
      setColor3FromHex(hex, color);
      this.tracerColorCache.set(hex, color);
    }
    return color;
  }

  /**
   * Slot in `shotOrigins` when this tracer left a gun whose rendered muzzle is known, else -1. The
   * sim fires from a mate's eye line and from a generic turret pivot; the model's gun is elsewhere.
   */
  private resolveShotOrigin(sim: EntitiesSimState, tr: TracerVfxState): number {
    const known = this.shotOrigins.find(tr.id);
    if (known >= 0 || tr.ttlSec < tr.maxTtlSec * 0.5) {
      return known;
    }
    const v = sim.vehicle;
    if (
      v.kind === "ambulance" &&
      this.ambulanceModelMuzzle &&
      tr.colorHex === AMBULANCE_TRACER_HEX &&
      Math.hypot(tr.x0 - v.x, tr.z0 - v.z) < 3.2
    ) {
      this.ambulanceModelMuzzle.computeWorldMatrix(true).getTranslationToRef(this.turretMuzzlePos);
      return this.shotOrigins.remember(
        tr.id,
        this.turretMuzzlePos.x,
        this.turretMuzzlePos.y,
        this.turretMuzzlePos.z,
      );
    }
    for (let i = 0; i < sim.squadmates.length && i < this.squadmateRigs.length; i += 1) {
      const mate = sim.squadmates[i];
      const rig = this.squadmateRigs[i];
      if (
        mate &&
        rig?.muzzleValid === true &&
        Math.abs(tr.x0 - mate.x) < 0.05 &&
        Math.abs(tr.z0 - mate.z) < 0.05
      ) {
        const p = rig.muzzleFlashRig.root.position;
        return this.shotOrigins.remember(tr.id, p.x, p.y, p.z);
      }
    }
    return -1;
  }

  private syncTracers(sim: EntitiesSimState): void {
    const maxCount = Math.min(sim.tracers.length, MAX_POOLED_TRACERS);
    const thunderFlameActive = sim.vehicle.kind === "thunder";
    let written = 0;
    let sparkWritten = 0;
    for (let i = 0; i < maxCount; i += 1) {
      const tr = sim.tracers[i];
      if (!tr) continue;
      // Suppress rigid straight beam cylinder for Thunder's flamethrower stream (rendered by billowing thunderFlameBatchMesh!)
      if (thunderFlameActive && tr.colorHex === THUNDER_FLAME_TRACER_HEX) {
        continue;
      }

      const ratio = tr.maxTtlSec > 0 ? Math.max(0, Math.min(1, tr.ttlSec / tr.maxTtlSec)) : 0;
      // Sleek feathered tapered ribbon streak (wider soft glow halo with hot inner core)
      const thickness = 0.042 + ratio * 0.056;
      const origin = this.resolveShotOrigin(sim, tr);
      const x0 = origin >= 0 ? this.shotOrigins.axis(origin, 0) : tr.x0;
      const y0 = origin >= 0 ? this.shotOrigins.axis(origin, 1) : tr.y0;
      const z0 = origin >= 0 ? this.shotOrigins.axis(origin, 2) : tr.z0;
      const ok = this.writeSegmentThinInstanceMatrix(
        this.tracerMatrices,
        written,
        x0,
        y0,
        z0,
        tr.x1,
        tr.y1,
        tr.z1,
        thickness,
      );
      if (!ok) continue;

      const color = this.tracerColorFor(tr.colorHex);
      const ci = written * 4;
      this.tracerColors[ci] = Math.min(1, color.r * 1.15);
      this.tracerColors[ci + 1] = Math.min(1, color.g * 1.12);
      this.tracerColors[ci + 2] = Math.min(1, color.b * 1.08);
      this.tracerColors[ci + 3] = 0.35 + ratio * 0.6;
      written += 1;

      // Two tiny hot white-gold trailing sparks along the tracer trajectory
      if (sparkWritten + 2 <= MAX_TRACER_SPARKS) {
        const dx = tr.x1 - x0;
        const dy = tr.y1 - y0;
        const dz = tr.z1 - z0;
        for (let s = 0; s < 2; s += 1) {
          const frac = s === 0 ? 0.34 + (1 - ratio) * 0.28 : 0.68 + (1 - ratio) * 0.22;
          const jitter = ((tr.id * 19 + s * 37) % 100) * 0.002 - 0.1;
          const sx = x0 + dx * frac + jitter;
          const sy = y0 + dy * frac + Math.abs(jitter) * 0.45;
          const sz = z0 + dz * frac - jitter * 0.7;
          const sparkSize = (0.055 + ratio * 0.045) * (s === 0 ? 1.1 : 0.78);
          this.writeThinInstanceMatrix(
            this.tracerSparkMatrices,
            sparkWritten,
            sparkSize,
            sparkSize,
            sparkSize,
            IDENTITY_QUAT,
            sx,
            sy,
            sz,
          );
          const si = sparkWritten * 4;
          this.tracerSparkColors[si] = 1.0;
          this.tracerSparkColors[si + 1] = 0.92;
          this.tracerSparkColors[si + 2] = 0.66;
          this.tracerSparkColors[si + 3] = 0.55 + ratio * 0.42;
          sparkWritten += 1;
        }
      }
    }

    if (written > 0) {
      this.tracerBatchMesh.thinInstanceCount = written;
      this.tracerBatchMesh.alwaysSelectAsActiveMesh = true;
      if (!this.tracerBatchMesh.isEnabled()) {
        this.tracerBatchMesh.setEnabled(true);
      }
      this.tracerBatchMesh.thinInstanceBufferUpdated("matrix");
      this.tracerBatchMesh.thinInstanceBufferUpdated("color");
    } else if (this.tracerActiveCount > 0 || this.tracerBatchMesh.isEnabled()) {
      this.clearThinPool(this.tracerBatchMesh);
    }
    this.tracerActiveCount = written;

    if (sparkWritten > 0) {
      this.tracerSparkBatchMesh.thinInstanceCount = sparkWritten;
      this.tracerSparkBatchMesh.alwaysSelectAsActiveMesh = true;
      if (!this.tracerSparkBatchMesh.isEnabled()) {
        this.tracerSparkBatchMesh.setEnabled(true);
      }
      this.tracerSparkBatchMesh.thinInstanceBufferUpdated("matrix");
      this.tracerSparkBatchMesh.thinInstanceBufferUpdated("color");
    } else if (this.tracerSparkActiveCount > 0 || this.tracerSparkBatchMesh.isEnabled()) {
      this.clearThinPool(this.tracerSparkBatchMesh);
    }
    this.tracerSparkActiveCount = sparkWritten;
  }

  private stampBlastScorch(expId: number, x: number, z: number, radius: number): void {
    if (this.stampedScorchExplosionIds.has(expId) || this.blastScorchSlots.length === 0) {
      return;
    }
    this.stampedScorchExplosionIds.add(expId);
    if (this.stampedScorchExplosionIds.size > 64) {
      const oldest = this.stampedScorchExplosionIds.values().next().value;
      if (oldest !== undefined) {
        this.stampedScorchExplosionIds.delete(oldest);
      }
    }

    const slot = this.blastScorchSlots[this.blastScorchCursor];
    this.blastScorchCursor = (this.blastScorchCursor + 1) % this.blastScorchSlots.length;
    if (!slot) {
      return;
    }

    const groundY = sampleTerrainHeight(x, z);
    const diameter = Math.max(1.8, radius * 0.55);
    slot.ageSec = 0;
    slot.baseDiameter = diameter;
    slot.groundAnchor.position.set(0, groundY, 0);
    slot.mesh.position.set(x, slot.baseY, z);
    slot.mesh.scaling.set(diameter, 1, diameter);
    if (slot.mesh.rotationQuaternion) {
      this.orientToTerrainNormal(x, z, expId * 1.73, slot.mesh.rotationQuaternion);
    }
    if (!slot.active) {
      slot.active = true;
      slot.mesh.setEnabled(true);
    }
  }

  private updateBlastScorches(dtSec: number): void {
    for (let i = 0; i < this.blastScorchSlots.length; i += 1) {
      const slot = this.blastScorchSlots[i];
      if (!slot || !slot.active) continue;
      slot.ageSec += dtSec;
      if (slot.ageSec >= BLAST_SCORCH_LIFETIME_SEC) {
        slot.active = false;
        slot.mesh.setEnabled(false);
        continue;
      }
      const remain = BLAST_SCORCH_LIFETIME_SEC - slot.ageSec;
      if (remain < BLAST_SCORCH_FADE_SEC) {
        const s = slot.baseDiameter * Math.max(0.05, remain / BLAST_SCORCH_FADE_SEC);
        slot.mesh.scaling.set(s, 1, s);
      }
    }
  }

  private syncExplosions(sim: EntitiesSimState, dtSec: number): void {
    const cam = this.scene.activeCamera;
    const hasCam = cam !== null;
    const camX = cam ? cam.position.x : 0;
    const camY = cam ? cam.position.y : 0;
    const camZ = cam ? cam.position.z : 0;
    const isShatterblast = sim.selectedMorphs.strike === "strike-shatterblast";

    const count = Math.min(sim.explosions.length, this.explosionSlots.length);
    let fireCount = 0;
    let smokeCount = 0;
    for (let i = 0; i < count; i += 1) {
      const exp = sim.explosions[i];
      const slot = this.explosionSlots[i];
      if (!exp || !slot) continue;

      if (!slot.active) {
        slot.active = true;
        slot.root.setEnabled(true);
      }
      if (slot.lastColorHex !== exp.colorHex) {
        slot.lastColorHex = exp.colorHex;
        const upperHex = exp.colorHex.toUpperCase();
        slot.isClearingBlast = upperHex === "#4CEEFF" || upperHex === "#FFD858";
        slot.isFireballDetonation = upperHex === "#FF4A1C";
        slot.isMedicPulse = upperHex === "#32D94E";
        setColor3FromHex(slot.isMedicPulse ? "#FFD03B" : exp.colorHex, slot.baseFireColor);
        slot.isFiery =
          !slot.isMedicPulse &&
          slot.baseFireColor.r >= slot.baseFireColor.g &&
          slot.baseFireColor.r >= slot.baseFireColor.b;
      }

      const maxTtl = exp.maxTtlSec > 0.01 ? exp.maxTtlSec : 1.55;
      const remain = Math.max(0, Math.min(1, exp.ttlSec / maxTtl));
      const progress = 1 - remain;
      const elapsedSec = Math.max(0, maxTtl - exp.ttlSec);
      const radius = Math.max(1.2, exp.radius);
      const groundY = sampleTerrainHeight(exp.x, exp.z);

      slot.root.position.set(exp.x, exp.y, exp.z);
      if (exp.style === "ground-slam") {
        this.hideFireballParts(slot);
        this.syncGroundSlam(exp.id, exp.x, groundY, exp.z, radius, progress, elapsedSec);
        continue;
      }
      // Blasts on or near the ground boil up from the ground, not from chest height
      const fireBaseY = exp.y - groundY < 2.4 ? groundY : exp.y - radius * 0.2;

      // Stage 5: Persistent charred blast crater decal stamped on mud for fiery detonations
      if (slot.isFiery && radius >= 3.0) {
        this.stampBlastScorch(exp.id, exp.x, exp.z, radius);
      }

      // Auto-trigger Gallagher golden-cyan clearing shockwave for massive clearing blasts
      if (!this.triggeredGallagherExpIds.has(exp.id) && (radius >= 16 || slot.isClearingBlast)) {
        this.triggeredGallagherExpIds.add(exp.id);
        if (this.triggeredGallagherExpIds.size > 32) {
          const oldest = this.triggeredGallagherExpIds.values().next().value;
          if (oldest !== undefined) {
            this.triggeredGallagherExpIds.delete(oldest);
          }
        }
        this.triggerGallagherShockwave(exp.x, exp.z);
      }

      // Stage 1 (t = 0.00-0.18): Blinding white-yellow core flash + expanding ground shockwave ring
      const showCore = progress < 0.18;
      if (slot.coreVisible !== showCore) {
        slot.coreVisible = showCore;
        slot.coreMesh.setEnabled(showCore);
      }
      if (showCore) {
        const uCore = progress / 0.18;
        const snapGrow = 1 - (1 - uCore) * (1 - uCore);
        const coreY = exp.y + 0.15 * snapGrow * radius;
        const camDist = hasCam ? Math.hypot(camX - exp.x, camY - coreY, camZ - exp.z) : 10;
        const nearClamp =
          camDist < EXPLOSION_CAMERA_CLAMP_DIST
            ? Math.max(0.24, camDist / EXPLOSION_CAMERA_CLAMP_DIST)
            : 1;
        const coreScale = radius * (0.22 + snapGrow * 0.43) * nearClamp;
        slot.coreMesh.position.set(0, coreY - exp.y, 0);
        slot.coreMesh.scaling.set(coreScale, coreScale, coreScale);
        if (slot.isFiery) {
          slot.coreMat.emissiveColor.copyFrom(EXPLOSION_CORE_COLOR);
        } else {
          Color3.LerpToRef(
            EXPLOSION_CORE_COLOR,
            slot.baseFireColor,
            0.55,
            slot.coreMat.emissiveColor,
          );
        }
        slot.coreMat.alpha = Math.min(0.88, (1 - uCore) * (1 - uCore) * 0.92 * nearClamp);
      }

      const showRing = progress < 0.44;
      if (slot.ringVisible !== showRing) {
        slot.ringVisible = showRing;
        slot.ringMesh.setEnabled(showRing);
      }
      if (showRing) {
        const uRing = progress / 0.44;
        const ringEase = 1 - (1 - uRing) * (1 - uRing);
        const ringDiameter = radius * (0.2 + ringEase * 0.85) * 2;
        slot.ringMesh.position.set(0, groundY + 0.09 - exp.y, 0);
        slot.ringMesh.scaling.set(ringDiameter, 1, ringDiameter);
        if (slot.ringMesh.rotationQuaternion) {
          this.orientToTerrainNormal(exp.x, exp.z, exp.id * 1.13, slot.ringMesh.rotationQuaternion);
        }
        Color3.LerpToRef(
          slot.isFiery ? EXPLOSION_RING_COLOR : slot.baseFireColor,
          EXPLOSION_SMOKE_CHARCOAL_COLOR,
          uRing * 0.72,
          slot.ringMat.emissiveColor,
        );
        slot.ringMat.alpha = Math.max(0.01, (1 - uRing) * (1 - uRing) * 0.56);
      }

      // Stage 2 (t = 0.02-0.56): 6 towering billowing fireball plumes batched into explosionFireBatchMesh (1 ThinInstance draw call!)
      const showFire = !slot.isMedicPulse && progress >= 0.02 && progress < 0.56;
      if (showFire) {
        const uFire = Math.max(0, Math.min(1, (progress - 0.02) / 0.54));
        const expandEase = 1 - (1 - uFire) * (1 - uFire);
        if (slot.isFiery) {
          if (uFire < 0.28) {
            Color3.LerpToRef(
              EXPLOSION_HOT_GOLD_COLOR,
              EXPLOSION_ROAR_ORANGE_COLOR,
              uFire / 0.28,
              this.explosionColorScratch,
            );
          } else {
            Color3.LerpToRef(
              EXPLOSION_ROAR_ORANGE_COLOR,
              EXPLOSION_EMBER_COLOR,
              (uFire - 0.28) / 0.72,
              this.explosionColorScratch,
            );
          }
        } else {
          Color3.LerpToRef(
            EXPLOSION_CORE_COLOR,
            slot.baseFireColor,
            Math.min(1, 0.35 + uFire * 0.65),
            this.explosionColorScratch,
          );
        }
        const fireEnv =
          uFire < 0.16 ? uFire / 0.16 : Math.pow(Math.max(0, (1 - uFire) / 0.84), 1.35);
        const fr = this.explosionColorScratch.r;
        const fg = this.explosionColorScratch.g;
        const fb = this.explosionColorScratch.b;

        for (let p = 0; p < EXPLOSION_FIRE_PUFF_COUNT; p += 1) {
          if (fireCount >= MAX_EXPLOSION_FIRE_INSTANCES) break;
          const seed = exp.id * 31 + p * 73;
          const ang = (exp.id + p) * GOLDEN_ANGLE_RAD;
          // Low puffs roll outward along the ground, high ones climb the middle
          const tier = p / (EXPLOSION_FIRE_PUFF_COUNT - 1);
          const spreadR = radius * (0.05 + expandEase * (0.34 - tier * 0.26));
          const peakScale = radius * (0.44 + (p % 3) * 0.06);
          const grownSize = radius * 0.2 + (peakScale - radius * 0.2) * expandEase;
          // Every low puff rests on the ground for its whole life; only the core climbs, and not far
          const riseY = grownSize * 0.35 + tier * radius * (0.04 + expandEase * 0.26);
          const wx = exp.x + Math.cos(ang) * spreadR;
          const wy = fireBaseY + riseY;
          const wz = exp.z + Math.sin(ang) * spreadR;
          const camDist = hasCam ? Math.hypot(camX - wx, camY - wy, camZ - wz) : 10;
          const nearClamp =
            camDist < EXPLOSION_CAMERA_CLAMP_DIST
              ? Math.max(0.28, camDist / EXPLOSION_CAMERA_CLAMP_DIST)
              : 1;
          const puffSize = grownSize * nearClamp;
          const roll = seed * 0.7 + elapsedSec * (p % 2 === 0 ? 1.15 : -0.95);
          faceCameraToRef(wx - camX, wy - camY, wz - camZ, roll, this.thinRotScratch);
          this.writeThinInstanceMatrix(
            this.explosionFireMatrices,
            fireCount,
            puffSize,
            puffSize * (0.94 + (p % 2) * 0.14),
            puffSize,
            this.thinRotScratch,
            wx,
            wy,
            wz,
          );
          const ci = fireCount * 4;
          this.explosionFireColors[ci] = slot.isFiery ? 1.0 : fr;
          this.explosionFireColors[ci + 1] = slot.isFiery ? Math.max(0.75, fg * 1.15) : fg;
          this.explosionFireColors[ci + 2] = slot.isFiery ? Math.max(0.65, fb * 1.3) : fb;
          this.explosionFireColors[ci + 3] = Math.min(
            0.92,
            Math.max(0.02, fireEnv * 0.9 * nearClamp),
          );
          this.explosionFireFrames[fireCount] = Math.min(
            15,
            Math.floor((progress * 15.99 + p * 3) % 16),
          );
          fireCount += 1;
        }
      }

      // Stage 3 (t = 0.14-1.00): 5 rising thick charcoal-black smoke plumes batched into explosionSmokeBatchMesh (1 ThinInstance draw call!)
      const showSmoke = !slot.isMedicPulse && progress >= 0.14;
      if (showSmoke) {
        const uSmoke = Math.max(0, Math.min(1, (progress - 0.14) / 0.86));
        if (slot.isFiery) {
          Color3.LerpToRef(
            EXPLOSION_SMOKE_WARM_COLOR,
            EXPLOSION_SMOKE_CHARCOAL_COLOR,
            Math.min(1, uSmoke / 0.72),
            this.explosionColorScratch,
          );
        } else {
          Color3.LerpToRef(
            slot.baseFireColor,
            EXPLOSION_SMOKE_CHARCOAL_COLOR,
            0.55 + uSmoke * 0.35,
            this.explosionColorScratch,
          );
        }
        const smokeIn = Math.min(1, uSmoke / 0.14);
        const smokeOut = uSmoke <= 0.48 ? 1 : Math.pow(Math.max(0, (1 - uSmoke) / 0.52), 1.35);
        const baseAlpha = slot.isFiery ? 0.64 : 0.34;
        const sr = this.explosionColorScratch.r;
        const sg = this.explosionColorScratch.g;
        const sb = this.explosionColorScratch.b;

        for (let p = 0; p < EXPLOSION_SMOKE_PUFF_COUNT; p += 1) {
          if (smokeCount >= MAX_EXPLOSION_SMOKE_INSTANCES) break;
          const seed = exp.id * 47 + (p + 3) * 89;
          const ang = (exp.id + p + 0.5) * GOLDEN_ANGLE_RAD;
          const spreadR = radius * (0.07 + uSmoke * (0.16 + (p % 3) * 0.055));
          const wx = exp.x + Math.cos(ang) * spreadR;
          const wz = exp.z + Math.sin(ang) * spreadR;
          const grownSize = radius * (0.32 + uSmoke * 0.38) * (0.86 + (p % 3) * 0.11);
          // The lowest puffs hang over the crater while the rest stretch into a column above it
          const tier = p / (EXPLOSION_SMOKE_PUFF_COUNT - 1);
          const riseY = grownSize * 0.36 + Math.pow(uSmoke, 0.85) * radius * (0.05 + tier * 0.55);
          const wy = fireBaseY + riseY;
          const camDist = hasCam ? Math.hypot(camX - wx, camY - wy, camZ - wz) : 10;
          const nearClamp =
            camDist < EXPLOSION_CAMERA_CLAMP_DIST
              ? Math.max(0.28, camDist / EXPLOSION_CAMERA_CLAMP_DIST)
              : 1;
          const puffSize = grownSize * nearClamp;
          const roll = seed * 0.5 + elapsedSec * (p % 2 === 0 ? 0.65 : -0.55);
          faceCameraToRef(wx - camX, wy - camY, wz - camZ, roll, this.thinRotScratch);
          this.writeThinInstanceMatrix(
            this.explosionSmokeMatrices,
            smokeCount,
            puffSize,
            puffSize * 1.04,
            puffSize,
            this.thinRotScratch,
            wx,
            wy,
            wz,
          );
          const ci = smokeCount * 4;
          this.explosionSmokeColors[ci] = sr;
          this.explosionSmokeColors[ci + 1] = sg;
          this.explosionSmokeColors[ci + 2] = sb;
          this.explosionSmokeColors[ci + 3] = Math.max(
            0.02,
            smokeIn * smokeOut * Math.min(0.88, baseAlpha * 1.25) * nearClamp,
          );
          this.explosionSmokeFrames[smokeCount] = Math.min(
            15,
            Math.floor((uSmoke * 15.99 + p * 3) % 16),
          );
          smokeCount += 1;
        }
      }

      // Stage 4 (t = 0.02-0.75): 12 ballistic flying fiery sparks / hot debris streaks with mud bounce
      const showSparks = !slot.isMedicPulse && progress >= 0.02 && progress < 0.76;
      if (showSparks) {
        const uSpark = Math.max(0, Math.min(1, (progress - 0.02) / 0.74));
        const dtSpark = Math.max(0.004, elapsedSec - maxTtl * 0.02);
        const gravity = 15.0;
        const radiusScale = Math.min(1.35, Math.max(0.6, radius / 7.5));

        for (let s = 0; s < EXPLOSION_SPARK_COUNT; s += 1) {
          const seed = exp.id * 59 + s * 97;
          const az = (seed * 2.3999632297) % (Math.PI * 2);
          const horizSpd = (4.8 + ((seed * 31) % 100) * 0.082) * radiusScale;
          const vy0 = (5.0 + ((seed * 53) % 100) * 0.08) * radiusScale;
          const vx = Math.cos(az) * horizSpd;
          const vz = Math.sin(az) * horizSpd;

          let px = vx * dtSpark;
          let pz = vz * dtSpark;
          const localFloor = groundY + 0.06 - exp.y;
          let py = vy0 * dtSpark - 0.5 * gravity * dtSpark * dtSpark;
          let cvy = vy0 - gravity * dtSpark;
          let cvx = vx;
          let cvz = vz;

          // Single crisp parabolic bounce off the dark mud
          if (py < localFloor) {
            const disc = vy0 * vy0 - 2 * gravity * localFloor;
            const tHit = disc > 0 ? (vy0 + Math.sqrt(disc)) / gravity : dtSpark;
            const dtBounce = Math.max(0, dtSpark - tHit);
            const bounceVy0 = Math.abs(vy0 - gravity * tHit) * 0.42;
            py = Math.max(
              localFloor,
              localFloor + bounceVy0 * dtBounce - 0.5 * gravity * dtBounce * dtBounce,
            );
            cvy = bounceVy0 - gravity * dtBounce;
            cvx = vx * 0.65;
            cvz = vz * 0.65;
            px = vx * tHit + cvx * dtBounce;
            pz = vz * tHit + cvz * dtBounce;
          }

          const curSpeed = this.setUnitVelocity(cvx, cvy, cvz);
          const fade = Math.max(0.05, 1 - uSpark);
          this.sparkSprites.push(
            exp.x + px,
            exp.y + py,
            exp.z + pz,
            (0.045 + (s % 3) * 0.014) * (0.4 + 0.6 * fade),
            this.scratchVel.x,
            this.scratchVel.y,
            this.scratchVel.z,
            Math.min(0.95, Math.max(0.16, curSpeed * 0.055)) * (0.4 + 0.6 * fade),
            0,
            0,
            0,
            0,
            1,
            0.5 + fade * 0.3,
            0.16 + fade * 0.2,
            Math.min(1, fade * 1.5),
          );
        }
      }

      // Stage 4b: Strike Kinetic Fireball (and Shatterblast triple-arc morph) plasma-lightning tendrils
      const showLightning = slot.isFireballDetonation && progress < (isShatterblast ? 0.56 : 0.44);
      if (slot.lightningVisible !== showLightning) {
        slot.lightningVisible = showLightning;
        for (let l = 0; l < slot.lightningBolts.length; l += 1) {
          slot.lightningBolts[l]?.setEnabled(showLightning);
        }
      }
      if (showLightning) {
        const boltWindow = isShatterblast ? 0.56 : 0.44;
        const uBolt = progress / boltWindow;
        const reach =
          radius * (0.35 + (1 - (1 - uBolt) * (1 - uBolt)) * 0.85) * (isShatterblast ? 1.48 : 1.0);
        const thickMult = isShatterblast ? 1.45 : 1.15;
        for (let l = 0; l < slot.lightningBolts.length; l += 1) {
          const bolt = slot.lightningBolts[l];
          if (!bolt) continue;
          const ang =
            (l / slot.lightningBolts.length) * Math.PI * 2 +
            exp.id * 0.9 +
            Math.sin(elapsedSec * 42 + l * 2.1) * 0.22;
          const endX = Math.cos(ang) * reach;
          const endZ = Math.sin(ang) * reach;
          const endY =
            0.4 +
            Math.abs(Math.sin(l * 1.7 + elapsedSec * 28)) *
              (radius * (isShatterblast ? 0.78 : 0.55));
          this.orientSegment(bolt, 0, 0.2, 0, endX, endY, endZ, (1.15 - uBolt * 0.65) * thickMult);
        }
      }
    }

    for (let i = count; i < this.explosionSlots.length; i += 1) {
      const slot = this.explosionSlots[i];
      if (slot && slot.active) {
        slot.active = false;
        if (slot.lightningVisible) {
          slot.lightningVisible = false;
          for (const bolt of slot.lightningBolts) {
            bolt.setEnabled(false);
          }
        }
        slot.root.setEnabled(false);
      }
    }

    if (fireCount > 0) {
      this.explosionFireBatchMesh.thinInstanceCount = fireCount;
      this.explosionFireBatchMesh.alwaysSelectAsActiveMesh = true;
      if (!this.explosionFireBatchMesh.isEnabled()) {
        this.explosionFireBatchMesh.setEnabled(true);
      }
      this.explosionFireBatchMesh.thinInstanceBufferUpdated("matrix");
      this.explosionFireBatchMesh.thinInstanceBufferUpdated("color");
      this.explosionFireBatchMesh.thinInstanceBufferUpdated("aFlipFrame");
    } else if (this.explosionFireActiveCount > 0 || this.explosionFireBatchMesh.isEnabled()) {
      this.clearThinPool(this.explosionFireBatchMesh);
    }
    this.explosionFireActiveCount = fireCount;

    if (smokeCount > 0) {
      this.explosionSmokeBatchMesh.thinInstanceCount = smokeCount;
      this.explosionSmokeBatchMesh.alwaysSelectAsActiveMesh = true;
      if (!this.explosionSmokeBatchMesh.isEnabled()) {
        this.explosionSmokeBatchMesh.setEnabled(true);
      }
      this.explosionSmokeBatchMesh.thinInstanceBufferUpdated("matrix");
      this.explosionSmokeBatchMesh.thinInstanceBufferUpdated("color");
      this.explosionSmokeBatchMesh.thinInstanceBufferUpdated("aFlipFrame");
    } else if (this.explosionSmokeActiveCount > 0 || this.explosionSmokeBatchMesh.isEnabled()) {
      this.clearThinPool(this.explosionSmokeBatchMesh);
    }
    this.explosionSmokeActiveCount = smokeCount;

    this.updateBlastScorches(dtSec);
    this.pushSlamCracks(dtSec);
  }

  private hideFireballParts(slot: ExplosionSlot): void {
    if (slot.coreVisible) {
      slot.coreVisible = false;
      slot.coreMesh.setEnabled(false);
    }
    if (slot.ringVisible) {
      slot.ringVisible = false;
      slot.ringMesh.setEnabled(false);
    }
    if (slot.lightningVisible) {
      slot.lightningVisible = false;
      for (let l = 0; l < slot.lightningBolts.length; l += 1) {
        slot.lightningBolts[l]?.setEnabled(false);
      }
    }
  }

  /** Goon slam: a low ring of dust, thrown dirt and a crack in the ground. No fire. */
  private syncGroundSlam(
    expId: number,
    x: number,
    groundY: number,
    z: number,
    radius: number,
    progress: number,
    elapsedSec: number,
  ): void {
    this.stampSlamCrack(expId, x, groundY, z, radius);
    const spread = 1 - Math.pow(1 - progress, 3);
    const tint = isPavedGround(x, z) ? SLAM_DUST_TINT : DUST_TINT;
    for (let p = 0; p < SLAM_DUST_PUFFS; p += 1) {
      const seed = expId * 31 + p * 73;
      const ang = (p / SLAM_DUST_PUFFS) * Math.PI * 2 + (seed % 10) * 0.04;
      const reach = radius * (0.18 + spread * (0.6 + (seed % 7) * 0.05));
      const px = x + Math.cos(ang) * reach;
      const pz = z + Math.sin(ang) * reach;
      this.pushGoo(
        px,
        sampleTerrainHeight(px, pz) + 0.18 + spread * (0.35 + (seed % 5) * 0.12),
        pz,
        0.8 + spread * (1.5 + (seed % 4) * 0.25),
        0,
        0,
        0,
        0,
        seed + elapsedSec * (p % 2 === 0 ? 0.6 : -0.5),
        GORE_FRAME_PUFF + (p % GORE_PUFF_FRAMES),
        0.03 + progress * 0.42,
        tint,
        0.92 * Math.min(1, progress / 0.04) * Math.pow(1 - progress, 1.1),
      );
    }
    for (let d = 0; d < SLAM_DEBRIS_STREAKS; d += 1) {
      const seed = expId * 59 + d * 97;
      const ang = (seed * GOLDEN_ANGLE_RAD) % (Math.PI * 2);
      const out = 2.2 + ((seed * 31) % 100) * 0.045;
      const up = 3.6 + ((seed * 53) % 100) * 0.04;
      const px = x + Math.cos(ang) * (0.5 + out * elapsedSec);
      const pz = z + Math.sin(ang) * (0.5 + out * elapsedSec);
      const py = groundY + 0.1 + up * elapsedSec - 6.5 * elapsedSec * elapsedSec;
      if (py < sampleTerrainHeight(px, pz)) continue;
      const speed = this.setUnitVelocity(
        Math.cos(ang) * out,
        up - 13 * elapsedSec,
        Math.sin(ang) * out,
      );
      this.pushGoo(
        px,
        py,
        pz,
        0.1 + (d % 3) * 0.05,
        this.scratchVel.x,
        this.scratchVel.y,
        this.scratchVel.z,
        0.14 + speed * 0.025,
        0,
        GORE_FRAME_STREAK + (d % GORE_STREAK_FRAMES),
        0.3,
        MUD_TINT,
        1,
      );
    }
  }

  private stampSlamCrack(expId: number, x: number, y: number, z: number, radius: number): void {
    for (let i = 0; i < this.slamCracks.length; i += 1) {
      if (this.slamCracks[i]?.expId === expId) {
        return;
      }
    }
    const crack = this.slamCracks[this.slamCrackCursor];
    this.slamCrackCursor = (this.slamCrackCursor + 1) % Math.max(1, this.slamCracks.length);
    if (!crack) return;
    crack.active = true;
    crack.expId = expId;
    crack.x = x;
    crack.y = y;
    crack.z = z;
    crack.radius = radius;
    crack.ageSec = 0;
    this.orientToTerrainNormal(x, z, expId * 1.7, crack.rotation);
  }

  private pushSlamCracks(dtSec: number): void {
    for (let i = 0; i < this.slamCracks.length; i += 1) {
      const crack = this.slamCracks[i];
      if (!crack || !crack.active) continue;
      crack.ageSec += dtSec;
      if (crack.ageSec >= SLAM_CRACK_LIFE_SEC) {
        crack.active = false;
        continue;
      }
      const grow = Math.min(1, crack.ageSec / 0.1);
      const fade = Math.min(1, (SLAM_CRACK_LIFE_SEC - crack.ageSec) / 2.5);
      const size = crack.radius * 1.15 * (0.5 + grow * 0.5);
      this.groundSplats.push(
        crack.x,
        crack.y + 0.05,
        crack.z,
        crack.rotation,
        size,
        size,
        GORE_FRAME_SPLASH + (crack.expId % GORE_SPLASH_FRAMES),
        0.62 - grow * 0.36 + (1 - fade) * 0.3,
        0,
        TAR_TINT.r,
        TAR_TINT.g,
        TAR_TINT.b,
        0.86 * fade,
      );
    }
  }

  /** Drops thrown along the spray direction; each lands as nothing (the ground splat takes over). */
  private pushBloodDroplets(burst: BloodBurstVfxState, u: number, ageSec: number): void {
    // Orthonormal basis around the spray direction
    const dirLen = Math.hypot(burst.dirX, burst.dirY, burst.dirZ);
    if (dirLen > 1e-4) {
      const inv = 1 / dirLen;
      this.scratchDir.set(burst.dirX * inv, burst.dirY * inv, burst.dirZ * inv);
    } else {
      this.scratchDir.set(0, 0.41, 0.912);
    }
    const refAxis = Math.abs(this.scratchDir.y) < 0.92 ? UP_AXIS : RIGHT_FALLBACK_AXIS;
    Vector3.CrossToRef(refAxis, this.scratchDir, this.scratchRight);
    this.scratchRight.normalize();
    Vector3.CrossToRef(this.scratchDir, this.scratchRight, this.scratchUp);
    this.scratchUp.normalize();

    const intensity = Math.max(0.25, Math.min(2, burst.intensity));
    const tint = BLOOD_TINT[burst.kind];
    const gravity = 13.5;
    for (let k = 0; k < DROPLETS_PER_BLOOD_BURST; k += 1) {
      const seed = burst.id * 17 + k * 53;
      const az = (seed * GOLDEN_ANGLE_RAD) % (Math.PI * 2);
      const spread = 0.16 + ((seed * 31) % 100) * 0.0062;
      const speed = (3.2 + intensity * 2.25) * (0.5 + ((seed * 73) % 100) * 0.008);
      const cosAz = Math.cos(az) * spread;
      const sinAz = Math.sin(az) * spread;
      let vx = this.scratchDir.x + this.scratchRight.x * cosAz + this.scratchUp.x * sinAz;
      let vy = this.scratchDir.y + this.scratchRight.y * cosAz + this.scratchUp.y * sinAz;
      let vz = this.scratchDir.z + this.scratchRight.z * cosAz + this.scratchUp.z * sinAz;
      const scale = speed / (Math.hypot(vx, vy, vz) || 1);
      vx *= scale;
      vy = vy * scale + 1.2 + (k % 3) * 0.48;
      vz *= scale;

      const px = burst.x + vx * ageSec;
      const pz = burst.z + vz * ageSec;
      const py = burst.y + vy * ageSec - gravity * ageSec * ageSec;
      if (py < sampleTerrainHeight(px, pz) + 0.02) continue;
      const curSpeed = this.setUnitVelocity(vx, vy - 2 * gravity * ageSec, vz);
      const width = (0.045 + ((seed * 13) % 10) * 0.006) * (0.8 + intensity * 0.3);
      this.pushGoo(
        px,
        py,
        pz,
        width * 1.7,
        this.scratchVel.x,
        this.scratchVel.y,
        this.scratchVel.z,
        Math.min(0.46, width * 1.8 + curSpeed * 0.032),
        0,
        GORE_FRAME_STREAK + (k % GORE_STREAK_FRAMES),
        0.18 + u * 0.4,
        tint,
        1,
      );
    }
  }

  /** Small meat flecks from heavy hits, drawn with the limb-chunk mesh. */
  private writeFleckGibs(burst: BloodBurstVfxState, u: number, ageSec: number): void {
    for (let g = 0; g < GIBS_PER_HEAVY_BURST; g += 1) {
      if (this.gibWriteCount >= MAX_BLOOD_FLECK_GIBS) return;
      const seed = burst.id * 41 + g * 89;
      const az = (seed * GOLDEN_ANGLE_RAD) % (Math.PI * 2);
      const spd = 2.0 + ((seed * 53) % 100) * 0.034;
      const vx = Math.cos(az) * spd + burst.dirX * 1.4;
      const vy = 2.4 + ((seed * 19) % 100) * 0.028;
      const vz = Math.sin(az) * spd + burst.dirZ * 1.4;
      const x = burst.x + vx * ageSec;
      const z = burst.z + vz * ageSec;
      const y = Math.max(
        sampleTerrainHeight(x, z) + 0.03,
        burst.y + vy * ageSec - 7.5 * ageSec * ageSec,
      );
      const size = (0.055 + ((seed * 23) % 45) * 0.0016) * (1 - u * 0.25);
      Quaternion.RotationYawPitchRollToRef(
        ageSec * 8 + g,
        ageSec * 6 + (seed % 7),
        ageSec * 5,
        this.thinRotScratch,
      );
      this.writeGib(x, y, z, size, size * 0.7, size * 1.5, this.thinRotScratch, 1);
    }
  }

  private writeGib(
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    rotation: Quaternion,
    shade: number,
  ): void {
    const lens = this.lensFadeAt(x, y, z, GIB_FULL_SIZE_M);
    if (lens < 0.02) return;
    const slot = this.gibWriteCount;
    this.writeThinInstanceMatrix(
      this.limbGibMatrices,
      slot,
      sx * lens,
      sy * lens,
      sz * lens,
      rotation,
      x,
      y,
      z,
    );
    const ci = slot * 4;
    this.limbGibColors[ci] = shade;
    this.limbGibColors[ci + 1] = shade;
    this.limbGibColors[ci + 2] = shade;
    this.limbGibColors[ci + 3] = 1;
    this.gibWriteCount = slot + 1;
  }

  private syncBloodBursts(sim: EntitiesSimState): void {
    const total = sim.bloodBursts.length;
    const count = Math.min(total, MAX_POOLED_BLOOD_BURSTS);
    const startIdx = total - count;

    for (let i = 0; i < count; i += 1) {
      const burst = sim.bloodBursts[startIdx + i];
      if (!burst) continue;

      const maxTtl = burst.maxTtlSec > 0.01 ? burst.maxTtlSec : 0.45;
      const remain = Math.max(0, Math.min(1, burst.ttlSec / maxTtl));
      const u = 1 - remain;
      const ageSec = Math.max(0, maxTtl - burst.ttlSec);
      const intensity = Math.max(0.25, Math.min(2, burst.intensity));
      const tint = BLOOD_TINT[burst.kind];

      this.pushBloodDroplets(burst, u, ageSec);
      if (burst.kind === "crimson" && burst.intensity >= 1.35) {
        this.writeFleckGibs(burst, u, ageSec);
      }
      if (
        burst.kind === "crimson" &&
        burst.intensity >= 1.55 &&
        !this.gibSpawnedBurstIds.has(burst.id)
      ) {
        this.gibSpawnedBurstIds.add(burst.id);
        if (this.gibSpawnedBurstIds.size > 64) {
          const oldest = this.gibSpawnedBurstIds.values().next().value;
          if (oldest !== undefined) {
            this.gibSpawnedBurstIds.delete(oldest);
          }
        }
        this.spawnFlyingLimbGibs(burst.x, burst.y, burst.z, 3, burst.id * 37);
      }

      // Splash sheets burst open fast, then tear apart as the erosion threshold climbs
      const open = 1 - Math.pow(1 - Math.min(1, u / 0.45), 3);
      const drop = 2.2 * ageSec * ageSec;
      const sheets = burst.intensity >= 1.35 ? 3 : 2;
      for (let s = 0; s < sheets; s += 1) {
        const seed = burst.id * 13 + s * 29;
        const travel = (0.06 + open * (0.2 + s * 0.12)) * (0.6 + intensity * 0.5);
        const size = (0.12 + open * (0.2 + intensity * 0.16)) * (1 - s * 0.16);
        this.pushGoo(
          burst.x + burst.dirX * travel + Math.cos(seed) * 0.07 * s,
          burst.y + burst.dirY * travel - drop + Math.sin(seed) * 0.07 * s,
          burst.z + burst.dirZ * travel + Math.sin(seed * 1.7) * 0.07 * s,
          size,
          0,
          0,
          0,
          0,
          seed * 1.3,
          GORE_FRAME_SPLASH + (seed % GORE_SPLASH_FRAMES),
          0.12 + u * 0.8,
          tint,
          0.94 * Math.min(1, remain * 3),
        );
      }

      // Fine spray hanging behind the sheets
      const mistTravel = 0.12 + open * 0.4 * intensity;
      this.pushGoo(
        burst.x + burst.dirX * mistTravel,
        burst.y + burst.dirY * mistTravel - drop * 0.4,
        burst.z + burst.dirZ * mistTravel,
        0.26 + open * (0.3 + intensity * 0.26),
        0,
        0,
        0,
        0,
        burst.id * 0.7 + ageSec,
        GORE_FRAME_PUFF + (burst.id % GORE_PUFF_FRAMES),
        0.08 + u * 0.3,
        tint,
        0.62 * remain,
      );
    }
  }

  private syncBloodDecals(sim: EntitiesSimState): void {
    const total = sim.bloodDecals.length;
    const count = Math.min(total, MAX_POOLED_BLOOD_DECALS);
    const startIdx = total - count;

    for (let i = 0; i < count; i += 1) {
      const decal = sim.bloodDecals[startIdx + i];
      if (!decal) continue;

      // Splats never move: terrain height and normal are sampled once per decal
      let placement = this.decalPlacementCache.get(decal.id);
      if (!placement) {
        const rotation = new Quaternion();
        this.orientToTerrainNormal(decal.x, decal.z, decal.yaw, rotation);
        placement = { groundY: sampleTerrainHeight(decal.x, decal.z), rotation };
        this.decalPlacementCache.set(decal.id, placement);
      }

      // Spreads in over a quarter second, dries darker, then breaks up over the last seconds
      const spread = 1 - Math.pow(1 - Math.min(1, decal.ageSec / 0.28), 2);
      const dried = 1 - 0.45 * Math.min(1, decal.ageSec / 9);
      const going =
        1 - Math.max(0, Math.min(1, (decal.maxAgeSec - decal.ageSec) / BLOOD_DECAL_FADE_SEC));
      const size = decal.radius * 2.3 * (0.7 + spread * 0.3);
      const tint = BLOOD_TINT[decal.kind];
      this.groundSplats.push(
        decal.x,
        placement.groundY + GROUND_SPLAT_LIFT_M + (decal.id % 8) * 0.0012,
        decal.z,
        placement.rotation,
        (decal.id & 4) !== 0 ? -size : size,
        size,
        GORE_FRAME_SPLASH + (decal.id % GORE_SPLASH_FRAMES),
        0.6 - spread * 0.5 + going * 0.7,
        tint.emissive * dried,
        tint.r * dried * GROUND_SPLAT_GAIN,
        tint.g * dried * GROUND_SPLAT_GAIN,
        tint.b * dried * GROUND_SPLAT_GAIN,
        0.95 * (1 - going * going),
      );
    }

    // Drop placements of decals that have gone once the cache reaches twice its capacity
    if (this.decalPlacementCache.size > MAX_POOLED_BLOOD_DECALS * 2) {
      const oldestActiveId = sim.bloodDecals[startIdx]?.id ?? Number.POSITIVE_INFINITY;
      for (const key of this.decalPlacementCache.keys()) {
        if (key < oldestActiveId) {
          this.decalPlacementCache.delete(key);
        }
      }
    }
  }

  private syncAcidPuddles(sim: EntitiesSimState, t: number): void {
    const count = Math.min(sim.acidPuddles.length, this.acidPuddleSlots.length);
    for (let i = 0; i < count; i += 1) {
      const puddle = sim.acidPuddles[i];
      const slot = this.acidPuddleSlots[i];
      if (!puddle || !slot) continue;

      if (!slot.active) {
        slot.active = true;
        slot.mesh.setEnabled(true);
      }

      const elapsed = Math.max(0, puddle.maxTtlSec - puddle.ttlSec);
      const growScale = elapsed < 0.25 ? 0.3 + 0.7 * (elapsed / 0.25) : 1;
      const fadeScale = puddle.ttlSec < 1.5 ? Math.max(0.05, puddle.ttlSec / 1.5) : 1;
      const pulse = 1 + Math.sin(t * 5.2 + puddle.id) * 0.04;
      const radiusScale = puddle.radius * growScale * fadeScale * pulse;

      const groundY = sampleTerrainHeight(puddle.x, puddle.z);
      slot.mesh.position.set(puddle.x, groundY + 0.065 + (i % 4) * 0.0015, puddle.z);
      slot.mesh.scaling.set(radiusScale, 1, radiusScale);
      if (slot.mesh.rotationQuaternion) {
        this.orientToTerrainNormal(
          puddle.x,
          puddle.z,
          puddle.id * 1.13,
          slot.mesh.rotationQuaternion,
        );
      }

      const bubblePhase = (t * 1.45 + puddle.id * 0.37) % 1;
      const bubbleScale = 0.35 + bubblePhase * 0.85;
      slot.bubbleRing.scaling.set(bubbleScale, 0.45 + (1 - bubblePhase) * 0.75, bubbleScale);
      slot.bubbleRing.rotation.y = t * 0.9 + puddle.id * 1.3;
      slot.bubbleRing.position.set(
        Math.cos(puddle.id * 2.1) * 0.22,
        0.18 + bubblePhase * 0.22,
        Math.sin(puddle.id * 1.7) * 0.22,
      );
    }

    for (let i = count; i < this.acidPuddleSlots.length; i += 1) {
      const slot = this.acidPuddleSlots[i];
      if (slot && slot.active) {
        slot.active = false;
        slot.mesh.setEnabled(false);
      }
    }
  }

  private syncSludgeEruptions(sim: EntitiesSimState, t: number): void {
    const count = Math.min(sim.sludgeEruptions.length, this.sludgeEruptionSlots.length);
    for (let i = 0; i < count; i += 1) {
      const er = sim.sludgeEruptions[i];
      const slot = this.sludgeEruptionSlots[i];
      if (!er || !slot) continue;

      if (!slot.active) {
        slot.active = true;
        slot.boilMesh.setEnabled(true);
      }

      const maxTtl = er.maxTtlSec > 0.05 ? er.maxTtlSec : 3.5;
      const elapsed = Math.max(0, maxTtl - er.ttlSec);
      const grow = elapsed < 0.28 ? 0.25 + 0.75 * (elapsed / 0.28) : 1;
      const fade = er.ttlSec < 0.7 ? Math.max(0.05, er.ttlSec / 0.7) : 1;
      const boilPulse = 1 + Math.sin(t * 9.5 + er.id * 1.3) * 0.06;
      const rad = Math.max(0.8, er.radius) * grow * fade * boilPulse;
      const groundY = sampleTerrainHeight(er.x, er.z);

      slot.boilMesh.position.set(er.x, groundY + 0.068 + (i % 5) * 0.0012, er.z);
      slot.boilMesh.scaling.set(rad, 1, rad);
      if (slot.boilMesh.rotationQuaternion) {
        this.orientToTerrainNormal(
          er.x,
          er.z,
          er.id * 1.37 + t * 0.35,
          slot.boilMesh.rotationQuaternion,
        );
      }

      // Upward-erupting glossy black tar splashes during active boil phase
      const showSplashes = elapsed < maxTtl * 0.72;
      for (let s = 0; s < slot.splashes.length; s += 1) {
        const splash = slot.splashes[s];
        if (!splash) continue;
        if (splash.isEnabled() !== showSplashes) {
          splash.setEnabled(showSplashes);
        }
        if (!showSplashes) continue;
        const phase = (t * 2.2 + er.id * 0.31 + s / slot.splashes.length) % 1;
        const ang = (er.id * 1.7 + s * GOLDEN_ANGLE_RAD) % (Math.PI * 2);
        const horiz = (0.18 + phase * er.radius * 0.65) * (0.8 + (s % 2) * 0.35);
        const arcY = 2.4 * phase - 3.6 * phase * phase;
        const sx = er.x + Math.cos(ang) * horiz;
        const sz = er.z + Math.sin(ang) * horiz;
        const sy = Math.max(groundY + 0.05, groundY + 0.1 + arcY);
        const env = Math.max(0.15, Math.sin(phase * Math.PI)) * fade;
        splash.position.set(sx, sy, sz);
        splash.scaling.set(
          0.75 * env,
          (0.28 + Math.abs(2.4 - 7.2 * phase) * 0.11) * env,
          0.75 * env,
        );
        if (splash.rotationQuaternion) {
          this.scratchVel.set(Math.cos(ang) * 0.4, 2.4 - 7.2 * phase, Math.sin(ang) * 0.4);
          this.scratchVel.normalize();
          if (this.scratchVel.y > 0.999) {
            splash.rotationQuaternion.set(0, 0, 0, 1);
          } else if (this.scratchVel.y < -0.999) {
            splash.rotationQuaternion.set(1, 0, 0, 0);
          } else {
            Quaternion.FromUnitVectorsToRef(UP_AXIS, this.scratchVel, splash.rotationQuaternion);
          }
        }
      }
    }

    for (let i = count; i < this.sludgeEruptionSlots.length; i += 1) {
      const slot = this.sludgeEruptionSlots[i];
      if (slot && slot.active) {
        slot.active = false;
        slot.boilMesh.setEnabled(false);
        for (const sp of slot.splashes) sp.setEnabled(false);
      }
    }
  }

  private syncGroundFirePatches(sim: EntitiesSimState, t: number): void {
    const count = Math.min(sim.groundFirePatches.length, MAX_POOLED_GROUND_FIRE_PATCHES);
    if (count === 0) {
      if (this.groundFireActiveCount > 0) {
        this.groundFireActiveCount = 0;
        this.clearThinPool(this.groundFireBaseMesh);
        this.clearThinPool(this.groundFireFlameMesh);
        this.clearThinPool(this.groundFireEmberMesh);
      }
      return;
    }

    let baseCount = 0;
    let flameCount = 0;
    let emberCount = 0;

    for (let i = 0; i < count; i += 1) {
      const patch = sim.groundFirePatches[i];
      if (!patch) continue;

      const maxTtl = patch.maxTtlSec > 0.05 ? patch.maxTtlSec : 5.0;
      const elapsed = Math.max(0, maxTtl - patch.ttlSec);
      const grow = elapsed < 0.22 ? 0.35 + 0.65 * (elapsed / 0.22) : 1;
      const fade = patch.ttlSec < 1.1 ? Math.max(0.05, patch.ttlSec / 1.1) : 1;
      const env = grow * fade;
      const r = Math.max(1.0, patch.radius) * env;
      const groundY = sampleTerrainHeight(patch.x, patch.z);

      this.orientToTerrainNormal(patch.x, patch.z, patch.id * 1.13, this.thinRotScratch);
      this.writeThinInstanceMatrix(
        this.groundFireBaseMatrices,
        baseCount,
        r,
        1,
        r,
        this.thinRotScratch,
        patch.x,
        groundY + 0.062 + (i % 5) * 0.0011,
        patch.z,
      );
      baseCount += 1;

      for (let f = 0; f < FLAMES_PER_FIRE_PATCH; f += 1) {
        const ang = (patch.id * 1.9 + (f * Math.PI * 2) / FLAMES_PER_FIRE_PATCH) % (Math.PI * 2);
        const offsetR = f === 0 ? 0.12 : r * 0.38;
        const fx = patch.x + Math.cos(ang) * offsetR;
        const fz = patch.z + Math.sin(ang) * offsetR;
        const fGround = sampleTerrainHeight(fx, fz);
        const flickW = (0.72 + Math.sin(t * 16 + patch.id + f * 2.3) * 0.14) * r * 0.52;
        const flickH = (0.94 + Math.cos(t * 21 + patch.id * 1.4 + f * 1.7) * 0.2) * r * 0.58;
        const flameYaw = ang + Math.sin(t * 2.2 + f) * 0.25;
        Quaternion.RotationYawPitchRollToRef(flameYaw, 0, 0, this.thinRotScratch);
        this.writeThinInstanceMatrix(
          this.groundFireFlameMatrices,
          flameCount,
          flickW,
          flickH,
          flickW,
          this.thinRotScratch,
          fx,
          fGround + flickH * 0.38,
          fz,
        );
        flameCount += 1;
      }

      for (let e = 0; e < EMBERS_PER_FIRE_PATCH; e += 1) {
        const phase = (t * 0.85 + patch.id * 0.29 + e * 0.5) % 1;
        const ang = (patch.id * 2.3 + e * 3.1 + t * 1.6) % (Math.PI * 2);
        const radDist = r * 0.34 * (0.4 + phase * 0.6);
        const ex = patch.x + Math.cos(ang) * radDist;
        const ez = patch.z + Math.sin(ang) * radDist;
        const ey = groundY + 0.25 + phase * 2.1;
        const es = (1.1 - phase * 0.75) * env;
        this.writeThinInstanceMatrix(
          this.groundFireEmberMatrices,
          emberCount,
          es,
          es,
          es,
          IDENTITY_QUAT,
          ex,
          ey,
          ez,
        );
        emberCount += 1;
      }
    }

    this.groundFireBaseMesh.thinInstanceCount = baseCount;
    this.groundFireBaseMesh.alwaysSelectAsActiveMesh = baseCount > 0;
    if (this.groundFireBaseMesh.isEnabled() !== baseCount > 0) {
      this.groundFireBaseMesh.setEnabled(baseCount > 0);
    }
    if (baseCount > 0) {
      this.groundFireBaseMesh.thinInstanceBufferUpdated("matrix");
    }

    this.groundFireFlameMesh.thinInstanceCount = flameCount;
    this.groundFireFlameMesh.alwaysSelectAsActiveMesh = flameCount > 0;
    if (this.groundFireFlameMesh.isEnabled() !== flameCount > 0) {
      this.groundFireFlameMesh.setEnabled(flameCount > 0);
    }
    if (flameCount > 0) {
      this.groundFireFlameMesh.thinInstanceBufferUpdated("matrix");
    }

    this.groundFireEmberMesh.thinInstanceCount = emberCount;
    this.groundFireEmberMesh.alwaysSelectAsActiveMesh = emberCount > 0;
    if (this.groundFireEmberMesh.isEnabled() !== emberCount > 0) {
      this.groundFireEmberMesh.setEnabled(emberCount > 0);
    }
    if (emberCount > 0) {
      this.groundFireEmberMesh.thinInstanceBufferUpdated("matrix");
    }

    this.groundFireActiveCount = baseCount;
  }

  private syncBulletImpacts(sim: EntitiesSimState): void {
    const total = sim.bulletImpacts.length;
    const count = Math.min(total, MAX_POOLED_BULLET_IMPACTS);
    const startIdx = total - count;
    for (let i = 0; i < count; i += 1) {
      const imp = sim.bulletImpacts[startIdx + i];
      if (!imp) continue;
      const maxTtl = imp.maxTtlSec > 0.01 ? imp.maxTtlSec : 0.26;
      const remain = Math.max(0, Math.min(1, imp.ttlSec / maxTtl));
      if (imp.surface === "metal") {
        this.pushMetalImpact(imp, 1 - remain, maxTtl);
      } else {
        this.pushSoftImpact(imp, 1 - remain);
      }
    }
  }

  private pushMetalImpact(imp: BulletImpactVfx, u: number, lifeSec: number): void {
    const age = u * lifeSec;
    this.pushGlow(imp.x, imp.y, imp.z, 0.2 * (1 - u), 1, 0.72, 0.35, 0.8 * (1 - u) * (1 - u));
    for (let s = 0; s < METAL_IMPACT_SPARKS; s += 1) {
      const seed = imp.id * 23 + s * 61;
      const az = (seed * GOLDEN_ANGLE_RAD) % (Math.PI * 2);
      const speed = 2.2 + ((seed * 37) % 100) * 0.03;
      const vx = imp.nx * speed + Math.cos(az) * 1.5;
      const vy = imp.ny * speed + 0.9 + ((seed * 7) % 10) * 0.12;
      const vz = imp.nz * speed + Math.sin(az) * 1.5;
      const curSpeed = this.setUnitVelocity(vx, vy - 9.8 * age, vz);
      this.sparkSprites.push(
        imp.x + vx * age,
        imp.y + vy * age - 4.9 * age * age,
        imp.z + vz * age,
        0.022,
        this.scratchVel.x,
        this.scratchVel.y,
        this.scratchVel.z,
        0.05 + curSpeed * 0.035,
        0,
        0,
        0,
        0,
        1,
        0.76,
        0.36,
        1 - u,
      );
    }
  }

  /** Flesh, mud and sludge hits: a small splash that opens along the surface normal and tears up. */
  private pushSoftImpact(imp: BulletImpactVfx, u: number): void {
    const flesh = imp.surface === "flesh";
    const tint = flesh ? BLOOD_TINT.crimson : imp.surface === "sludge" ? TAR_TINT : MUD_TINT;
    const open = 1 - (1 - u) * (1 - u);
    const travel = 0.04 + open * 0.2;
    const x = imp.x + imp.nx * travel;
    const z = imp.z + imp.nz * travel;
    const y = imp.y + imp.ny * travel + (flesh ? 0 : 0.5 * u - 0.45 * u * u);
    const size = (flesh ? 0.12 : 0.16) + open * (flesh ? 0.26 : 0.38);
    this.pushGoo(
      x,
      y,
      z,
      size,
      0,
      0,
      0,
      0,
      imp.id * 1.9,
      GORE_FRAME_SPLASH + (imp.id % GORE_SPLASH_FRAMES),
      0.12 + u * 0.7,
      tint,
      1 - u * u,
    );
    this.pushGoo(
      x,
      y,
      z,
      size * 1.5,
      0,
      0,
      0,
      0,
      imp.id,
      GORE_FRAME_PUFF + (imp.id % GORE_PUFF_FRAMES),
      0.1 + u * 0.4,
      tint,
      0.4 * (1 - u),
    );
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.unregisterAllShadowCasters();
    this.shadowCasterRegistrar = null;
    this.disposed = true;

    this.turretFlashRig?.dispose();
    this.turretFlashRig = null;
    this.cabInteriorInstance?.dispose();
    this.cabInteriorInstance = null;
    this.cabSteeringWheel = null;
    this.cabFrameMesh = null;
    for (const thrown of this.thrownModels) thrown.instance.dispose();
    this.thrownModels.length = 0;
    this.baitLureModel?.dispose();
    this.baitLureModel = null;
    for (const slot of this.fuelCanSlots) slot.model?.dispose();
    this.shotOrigins.clear();
    this.tracerColorCache.clear();
    for (const rig of this.squadmateRigs) {
      rig.muzzleFlashRig.dispose();
    }
    this.squadmateRigs.length = 0;
    for (const binding of this.commandoModelBindings.values()) {
      stopSkeletalAnim(binding.skeletal);
      forceStopAllInstanceAnims(binding.instance);
      binding.skeletal.walkAttack?.legs.dispose();
      binding.skeletal.walkAttack?.arms.dispose();
      binding.weapon?.dispose();
      binding.instance.dispose();
    }
    this.commandoModelBindings.clear();
    this.disposeFallbackMaterials(this.squadmateFallbackMaterials);
    this.squadmateDownedRingMat = null;
    this.squadmateReviveBeamMat = null;
    this.sludgeSeedRig = null;
    this.tacticalPingRig = null;
    this.usedCommandoScratch.clear();

    for (const inst of this.roamerVariantInstances) {
      inst.dispose();
    }
    this.roamerVariantInstances.length = 0;
    for (const tpl of this.roamerVariantTemplates) {
      tpl.dispose(false, false);
    }
    this.roamerVariantTemplates.length = 0;
    for (const mat of this.roamerClothVariantMats) {
      if (!this.scene.isDisposed) {
        mat.dispose(false, false);
      }
    }
    this.roamerClothVariantMats.length = 0;
    for (const tex of this.roamerClothVariantTextures) {
      tex.dispose();
    }
    this.roamerClothVariantTextures.length = 0;
    this.zombieRoamerFallbackMats.length = 0;

    for (const tex of this.fortCostBadgeTextures.values()) {
      tex.dispose();
    }
    this.fortCostBadgeTextures.clear();
    this.fortCostBadgeMaterials.clear();
    this.fortHoloCyanBodyMat = null;
    this.fortHoloCyanWireMat = null;

    for (const fort of this.fortificationRigs) {
      fort.turretFlashRig?.dispose();
      fort.modelInstance?.dispose();
      fort.modelInstance = null;
      fort.modelTurretHead = null;
      for (const alt of fort.altModels.values()) alt.instance.dispose();
      fort.altModels.clear();
      for (const fb of fort.fallbacks) fb.dispose();
      fort.fallbacks.length = 0;
      fort.shadowMeshes.length = 0;
    }
    this.disposeFallbackMaterials(this.fortBarbedWireFallbackMaterials);
    this.disposeFallbackMaterials(this.fortShockCoilFallbackMaterials);
    this.disposeFallbackMaterials(this.fortAutoTurretFallbackMaterials);
    this.disposeFallbackMaterials(this.fortFloodlightFallbackMaterials);

    this.turretInstance?.dispose();
    this.turretInstance = null;
    this.turretModelPitch = null;
    this.turretModelBarrelL = null;
    this.turretModelBarrelR = null;
    this.turretBarrelLeft = null;
    this.turretBarrelRight = null;
    for (const fb of this.turretFallbacks) fb.dispose();
    this.turretFallbacks.length = 0;
    this.disposeFallbackMaterials(this.turretFallbackMaterials);

    this.ammoBoxInstance?.dispose();
    this.ammoBoxInstance = null;
    for (const fb of this.ammoBoxFallbacks) fb.dispose();
    this.ammoBoxFallbacks.length = 0;
    this.disposeFallbackMaterials(this.ammoBoxFallbackMaterials);

    this.vehicleLivery.dispose();
    this.maverickInstance?.dispose();
    this.maverickInstance = null;
    this.vehicleWheelRigs.maverick.steerPivots.length = 0;
    this.vehicleWheelRigs.maverick.spinNodes.length = 0;
    for (const fb of this.maverickFallbacks) fb.dispose();
    this.maverickFallbacks.length = 0;
    this.maverickFallbackCabMesh = null;
    for (const node of this.maverickFallbackNodes) node.dispose();
    this.maverickFallbackNodes.length = 0;
    this.vehicleFallbackWheelRigs.maverick.steerPivots.length = 0;
    this.vehicleFallbackWheelRigs.maverick.spinNodes.length = 0;
    this.disposeFallbackMaterials(this.maverickFallbackMaterials);

    this.thunderInstance?.dispose();
    this.thunderInstance = null;
    this.vehicleWheelRigs.thunder.steerPivots.length = 0;
    this.vehicleWheelRigs.thunder.spinNodes.length = 0;
    this.thunderModelTurretYaw = null;
    this.thunderModelTurretPitch = null;
    this.thunderModelNozzle = null;
    this.thunderFallbackTurretYaw = null;
    this.thunderFallbackTurretPitch = null;
    for (const fb of this.thunderFallbacks) fb.dispose();
    this.thunderFallbacks.length = 0;
    this.thunderFallbackCabMesh = null;
    for (const node of this.thunderFallbackNodes) node.dispose();
    this.thunderFallbackNodes.length = 0;
    this.vehicleFallbackWheelRigs.thunder.steerPivots.length = 0;
    this.vehicleFallbackWheelRigs.thunder.spinNodes.length = 0;
    this.disposeFallbackMaterials(this.thunderFallbackMaterials);
    this.thunderFlamePool.length = 0;
    this.thunderFlameActiveCount = 0;

    this.ambulanceInstance?.dispose();
    this.ambulanceInstance = null;
    this.vehicleWheelRigs.ambulance.steerPivots.length = 0;
    this.vehicleWheelRigs.ambulance.spinNodes.length = 0;
    this.ambulanceModelTurretYaw = null;
    this.ambulanceModelTurretPitch = null;
    this.ambulanceModelMuzzle = null;
    for (const fb of this.ambulanceFallbacks) fb.dispose();
    this.ambulanceFallbacks.length = 0;
    this.ambulanceFallbackCabMesh = null;
    for (const node of this.ambulanceFallbackNodes) node.dispose();
    this.ambulanceFallbackNodes.length = 0;
    this.vehicleFallbackWheelRigs.ambulance.steerPivots.length = 0;
    this.vehicleFallbackWheelRigs.ambulance.spinNodes.length = 0;
    this.disposeFallbackMaterials(this.ambulanceFallbackMaterials);
    this.ambulanceHealRingActive = false;

    stopSkeletalAnim(this.bossSkeletal);
    forceStopAllInstanceAnims(this.bossInstance);
    this.bossInstance?.dispose();
    this.bossInstance = null;
    this.bossSkeletal = createEmptySkeletalAnimState();
    this.bossPrevWalkPhase = 0;
    this.bossWalkHoldSec = 0;
    this.bossLastPosX = 0;
    this.bossLastPosZ = 0;
    this.bossPosInitialized = false;
    this.bossPustuleNodes.length = 0;
    for (const fb of this.bossFallbacks) fb.dispose();
    this.bossFallbacks.length = 0;
    this.disposeFallbackMaterials(this.bossFallbackMaterials);

    this.droneInstance?.dispose();
    this.droneInstance = null;
    for (const fb of this.droneFallbacks) fb.dispose();
    this.droneFallbacks.length = 0;
    this.disposeFallbackMaterials(this.droneFallbackMaterials);

    for (const rig of this.rangeTargetRigs) {
      rig.instance?.dispose();
      rig.instance = null;
      rig.modelPlate = null;
      for (const fb of rig.fallbacks) fb.dispose();
      rig.fallbacks.length = 0;
      rig.fallbackHinge?.dispose();
      rig.fallbackHinge = null;
    }
    this.rangeTargetRigs.length = 0;
    this.disposeFallbackMaterials(this.rangeTargetFallbackMaterials);

    for (const slot of this.grenadeSlots) {
      slot.modelInstance?.dispose();
      slot.modelInstance = null;
      slot.fallbackMesh?.dispose();
      slot.fallbackMesh = null;
    }
    this.grenadeFallbackProto?.dispose();
    this.grenadeFallbackProto = null;
    this.disposeFallbackMaterials(this.grenadeFallbackMaterials);

    for (const kind of REGULAR_ZOMBIE_KINDS) {
      const pool = this.zombieModelPools[kind];
      for (const slot of pool) {
        stopSkeletalAnim(slot.skeletal);
        forceStopAllInstanceAnims(slot.instance);
        slot.burnHalo.dispose();
        slot.instance.dispose();
      }
      pool.length = 0;
    }
    this.disposeZombieFallbacks();

    this.contactShadowTex?.dispose();
    this.contactShadowTex = null;
    this.tracerStreakTex?.dispose();
    this.tracerStreakTex = null;

    this.headlightBeamTex?.dispose();
    this.headlightBeamTex = null;
    this.floodlightBeamTex?.dispose();
    this.floodlightBeamTex = null;
    this.floodlightGroundTex?.dispose();
    this.floodlightGroundTex = null;
    this.explosionCoreTex?.dispose();
    this.explosionCoreTex = null;
    this.explosionRingTex?.dispose();
    this.explosionRingTex = null;
    this.sludgeBoilTex?.dispose();
    this.sludgeBoilTex = null;
    this.barricadeHexTex?.dispose();
    this.barricadeHexTex = null;
    this.tireTrackTex?.dispose();
    this.tireTrackTex = null;
    this.chargeLaneTex?.dispose();
    this.chargeLaneTex = null;
    this.medicDomeTex?.dispose();
    this.medicDomeTex = null;
    this.groundFireFlameTex?.dispose();
    this.groundFireFlameTex = null;
    this.fireFlipbookTex?.dispose();
    this.fireFlipbookTex = null;
    this.smokeFlipbookTex?.dispose();
    this.smokeFlipbookTex = null;
    this.fortHoloReadyTex?.dispose();
    this.fortHoloReadyTex = null;
    this.fortHoloLockedTex?.dispose();
    this.fortHoloLockedTex = null;
    this.acidBoilTex?.dispose();
    this.acidBoilTex = null;
    this.rangeSparkTex?.dispose();
    this.rangeSparkTex = null;

    if (this.initialized) {
      this.gooSprites.dispose();
      this.sparkSprites.dispose();
      this.groundSplats.dispose();
    }
    this.goreTextures?.dispose();
    this.goreTextures = null;

    for (const mesh of this.ownedMeshes) {
      mesh.dispose();
    }
    this.ownedMeshes.length = 0;

    for (const node of this.ownedNodes) {
      node.dispose();
    }
    this.ownedNodes.length = 0;

    for (const mat of this.ownedMaterials) {
      mat.dispose();
    }
    this.ownedMaterials.length = 0;

    this.zombieSlots.length = 0;
    this.goonSlamRingSlots.length = 0;
    this.skunkAuraSlots.length = 0;
    this.snareTetherSlots.length = 0;
    this.stalkerLaserSlots.length = 0;
    this.limbGibPool.length = 0;
    this.limbGibActiveCount = 0;
    this.gibSpawnedBurstIds.clear();
    this.gallagherWaveActive = false;
    this.triggeredGallagherExpIds.clear();
    this.fuelCanSlots.length = 0;
    this.brakeBloomMeshes.length = 0;
    this.smokePuffs.length = 0;
    this.hoodFlames.length = 0;
    this.winchCableSegments.length = 0;
    this.winchHookSparks.length = 0;
    this.empLightningBolts.length = 0;
    this.tireTrackCount = 0;
    this.tireTrackCursor = 0;
    this.maverickGoreDecals.length = 0;
    this.bossStunArcs.length = 0;
    this.droneRepairSparks.length = 0;
    this.barricadeArcs.length = 0;
    this.medicDomeMotes.length = 0;
    this.sludgeEruptionSlots.length = 0;
    this.groundFireActiveCount = 0;
    this.contactShadowActiveCount = 0;
    this.contactShadowCursor = 0;
    this.tracerSparkActiveCount = 0;
    this.goonRimHazeActiveCount = 0;
    this.acidPuddleSlots.length = 0;
    this.fortificationRigs.length = 0;
    this.fortRigBySlot.length = 0;
    this.grenadeSlots.length = 0;
    this.acidSpitSlots.length = 0;
    this.sludgeArtillerySlots.length = 0;
    this.fireballSlots.length = 0;
    this.seenProjIdsScratch.clear();
    this.tracerActiveCount = 0;
    this.explosionSlots.length = 0;
    this.explosionFireActiveCount = 0;
    this.explosionSmokeActiveCount = 0;
    this.blastScorchSlots.length = 0;
    this.stampedScorchExplosionIds.clear();
    this.slamCracks.length = 0;
    this.enemyIdToModelSlot.clear();
    this.seenEnemyIdsScratch.clear();
    this.seenEnemyKindScratch.clear();
    this.fullCorpseEnemyIdsScratch.clear();
    this.corpseShadowCache.clear();
    this.decalPlacementCache.clear();
    this.fortHoloReadyMat = null;
    this.fortHoloLockedMat = null;
    if (this.warmupBeforeRenderObs) {
      this.scene.onBeforeRenderObservable.remove(this.warmupBeforeRenderObs);
      this.warmupBeforeRenderObs = null;
    }
    this.shaderWarmupActive = false;
    this.warmupAlwaysActiveMeshes.length = 0;
    this.warmupVmNodeStates.length = 0;
    this.rangeTargetsVisible = null;
  }
}
