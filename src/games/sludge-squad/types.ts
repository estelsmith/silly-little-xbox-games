export type ToxicModelId =
  | "maverick-truck"
  | "assault-rifle"
  | "holo-shotgun"
  | "flamethrower"
  | "wonderboy-bat"
  | "tactical-hands"
  | "operator-drone"
  | "slob-boss"
  | "zombie-roamer"
  | "zombie-sprinter"
  | "zombie-nuker"
  | "zombie-spitter"
  | "zombie-goon"
  | "commando-walter"
  | "commando-ruby"
  | "commando-cato"
  | "commando-astrid"
  | "npc-leon"
  | "sludge-nest"
  | "winch-pylon"
  | "dead-pine"
  | "explosive-barrel"
  | "supply-crate"
  | "tendril-arch"
  | "wrecked-car"
  | "sandbag-bunker"
  | "barracks-terminal"
  | "range-target"
  | "helipad-flare"
  | "fort-shock-coil"
  | "fort-auto-turret"
  | "fort-barbed-wire"
  | "fort-floodlight"
  | "maverick-hmg-turret"
  | "class-locker"
  | "jersey-barrier"
  | "extraction-chopper"
  | "sludge-nest-crater"
  | "mossy-boulder"
  | "fallen-log"
  | "vehicle-thunder"
  | "vehicle-ambulance"
  | "vm-smg"
  | "vm-sniper"
  | "vm-sidearm"
  | "vm-katana"
  | "vm-fire-axe"
  | "zombie-skunk"
  | "zombie-snare"
  | "zombie-stalker"
  | "landmark-church"
  | "vm-thumper"
  | "squad-rifle"
  | "squad-shotgun"
  | "squad-smg"
  | "vehicle-cab-interior"
  | "throwable-molotov"
  | "throwable-bait"
  | "jerry-can";

export type GameMode = "hub" | "playing" | "victory" | "defeat";
export type HubModalKind = "none" | "barracks" | "locker";
export type OperationId = "sludge-valley" | "red-tide" | "slob-blitz";
export type BiomeId = "sludge-valley" | "church-damned" | "neon-motel";
type MissionTemplateKind = "valley-nests" | "church-siege" | "motel-retrieval";
export type SkyDomeBiomeId =
  "hub-sunset" | "sludge-valley" | "church-daylight" | "motel-sunrise" | "cataclysm-crimson";
export type FortificationKind =
  "barbed-wire" | "shock-coil" | "auto-turret" | "floodlight-generator" | "saw-trap" | "mortar";
export type VehicleKind = "maverick" | "thunder" | "ambulance";
export type VehicleCameraMode = "chase" | "cab";
export type MissionStage = "nests" | "boss" | "extraction";
export type CommandoClassId = "strike" | "operator" | "medic" | "defender";
export type PrimaryWeaponId = "assault-rifle" | "holo-shotgun" | "keris-smg" | "mk110-sniper";
export type SecondaryWeaponId = "holo-shotgun" | "casull-revolver";
export type HeavyWeaponId = "flamethrower" | "thumper-gl";
export type WeaponId =
  | "assault-rifle"
  | "holo-shotgun"
  | "keris-smg"
  | "mk110-sniper"
  | "casull-revolver"
  | "flamethrower"
  | "thumper-gl";
export type MeleeWeaponId = "wonderboy-bat" | "katana" | "fire-axe";
export type ThrowableKind = "frag" | "molotov" | "bait-grenade";
export type WeaponRarityTier = 0 | 1 | 2 | 3 | 4;
export type BarracksTabId = "play" | "class" | "loadout" | "armory" | "personalization";
export type VisorAccentId = "sludge-cyan" | "crimson-ops" | "hazard-amber" | "toxic-lime";
export type SquadPatchId = "skull-ops" | "hazard-core" | "v8-turbo" | "omega-shield";
export type VehicleLiveryId = "olive-drab" | "midnight-ops" | "bio-hazard" | "crimson-raider";

export interface PersonalizationSelection {
  readonly visorAccent: VisorAccentId;
  readonly squadPatch: SquadPatchId;
  readonly vehicleLivery: VehicleLiveryId;
}
export type SludgeEyePhase = "dormant" | "watching" | "surge" | "cataclysm";
export type SkillMorphId =
  | "base"
  | "strike-shatterblast"
  | "strike-sentinel"
  | "operator-emp-drone"
  | "operator-overclock"
  | "medic-emergency-aid"
  | "medic-overcharge-dome"
  | "defender-aegis"
  | "defender-triad";
type ShotgunReloadPhase = "none" | "enter" | "shell" | "pump";
export type EnemyKind =
  | "roamer"
  | "sprinter"
  | "nuker"
  | "spitter"
  | "goon"
  | "skunk"
  | "snare"
  | "stalker"
  | "slob-boss";
type BossAttackKind =
  | "none"
  | "slam-windup"
  | "slam-recover"
  | "charge-windup"
  | "charge-rush"
  | "charge-stun"
  | "artillery-windup"
  | "artillery-recover"
  | "goon-slam-windup"
  | "goon-slam-recover";
export type LookSensitivityPreset = "low" | "medium" | "high";
export type BossTelegraphKind = "none" | "slam" | "charge" | "artillery";
export type FootstepSurface = "mud" | "concrete" | "dirt" | "grass" | "wood" | "metal";
export type FootstepGait = "walk" | "sprint" | "crouch";
export type MissionRank = "S" | "A" | "B" | "C";
export type InputDisplayMode = "keyboard-mouse" | "xbox";

export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface LoadoutSelection {
  readonly primary: PrimaryWeaponId;
  readonly secondary: SecondaryWeaponId;
  readonly heavy: HeavyWeaponId;
  readonly melee: MeleeWeaponId;
  readonly throwable: ThrowableKind;
}

export interface VehicleSpec {
  readonly id: VehicleKind;
  readonly name: string;
  readonly shortName: string;
  readonly baseArmor: number;
  readonly topSpeed: number;
  readonly weaponLabel: string;
  readonly specialLabel: string;
  readonly specialCooldownSec: number;
  readonly tailgateKind: "ammo" | "medkit";
}

export interface MeleeWeaponSpec {
  readonly id: MeleeWeaponId;
  readonly name: string;
  readonly shortName: string;
  readonly damage: number;
  readonly range: number;
  readonly arcCos: number;
  readonly cooldownFreshSec: number;
  readonly cooldownExhaustedSec: number;
  readonly staminaCost: number;
  readonly knockback: number;
  readonly armorMult: number;
  readonly dismemberBonus: number;
  readonly isBladed: boolean;
}

export interface SkillMorphSpec {
  readonly id: SkillMorphId;
  readonly classId: CommandoClassId;
  readonly unlockLevel: 1 | 5 | 10;
  readonly name: string;
  readonly summary: string;
}

export interface OperationSpec {
  readonly id: OperationId;
  readonly code: string;
  readonly name: string;
  readonly tagline: string;
  readonly difficultyTag: string;
  readonly accentHex: string;
  readonly swarmMult: number;
  readonly enemyHpMult: number;
  readonly enemySpeedMult: number;
  readonly scoreMult: number;
  readonly startingSpareParts: number;
  readonly skipToBossBlitz: boolean;
  readonly extractionDurationSec: number;
  readonly biomeId: BiomeId;
  readonly missionTemplate: MissionTemplateKind;
  readonly defaultVehicle: VehicleKind;
}

export interface FortificationSlotDef {
  readonly id: string;
  readonly label: string;
  readonly kind: FortificationKind;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly cost: number;
}

export interface FortificationSlotState {
  readonly id: string;
  label: string;
  kind: FortificationKind;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  cost: number;
  built: boolean;
  hp: number;
  maxHp: number;
  activeSec: number;
  fireCooldownSec: number;
  turretYaw: number;
  flashSec: number;
  ammo: number;
  maxAmmo: number;
  heat: number;
  overheatedSec: number;
}

export interface RangeTargetDef {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
}

export interface RangeTargetState {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  knockedDown: boolean;
  popUpTimerSec: number;
  hitFlashSec: number;
  tiltRad: number;
  lastHitHeadshot: boolean;
}

export type BulletImpactSurface = "mud" | "metal" | "flesh" | "sludge";
export type HitMarkerKind = "hit" | "crit" | "kill";

export interface SludgeEruptionVfxState {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  ttlSec: number;
  readonly maxTtlSec: number;
}

export interface GroundFirePatch {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  ttlSec: number;
  readonly maxTtlSec: number;
}

export interface BulletImpactVfx {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly surface: BulletImpactSurface;
  ttlSec: number;
  readonly maxTtlSec: number;
}

export interface DroneRepairBeamState {
  active: boolean;
  fromX: number;
  fromY: number;
  fromZ: number;
  toX: number;
  toY: number;
  toZ: number;
}

export interface MedicHealDomeState {
  active: boolean;
  x: number;
  z: number;
  radius: number;
  remainingSec: number;
  maxDurationSec: number;
}

export interface BossChargeLane {
  active: boolean;
  originX: number;
  originZ: number;
  dirX: number;
  dirZ: number;
  length: number;
  width: number;
  progress: number;
}

export interface KillFeedEntry {
  readonly id: number;
  readonly label: string;
  readonly points: number;
  readonly isHeadshot: boolean;
  ttlSec: number;
}

export interface AcidPuddleVfxState {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  ttlSec: number;
  readonly maxTtlSec: number;
}

export interface HubStationDef {
  readonly barracks: Vec3Like;
  readonly locker: Vec3Like;
  readonly ammo: Vec3Like;
  readonly maverick: { readonly x: number; readonly z: number; readonly yaw: number };
  readonly leonPos: { readonly x: number; readonly z: number; readonly yaw: number };
}

type SquadmateOrderKind =
  "follow" | "engage" | "revive-player" | "revive-mate" | "build-fort" | "focus-ping" | "vehicle";

export interface SquadmateSimState {
  readonly index: 0 | 1 | 2;
  readonly classId: CommandoClassId;
  readonly mercName: string;
  readonly modelId: "commando-walter" | "commando-ruby" | "commando-cato" | "commando-astrid";
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  downed: boolean;
  bleedoutSec: number;
  cocooned?: boolean;
  cocoonRespawnSec?: number;
  reviveProgress: number;
  revivingTarget: "none" | "player" | number;
  spareParts: number;
  medkits: number;
  skillCooldownSec: number;
  skillReady: boolean;
  fireCooldownSec: number;
  fireFlashSec: number;
  hitFlashSec: number;
  walkPhase: number;
  inVehicle: boolean;
  order: SquadmateOrderKind;
  targetEnemyId: number | null;
  targetFortId: string | null;
}

export type PingTargetKind = "enemy" | "fortification" | "supply" | "move";

export interface PingSimState {
  readonly id: number;
  readonly kind: PingTargetKind;
  readonly label: string;
  x: number;
  y: number;
  z: number;
  ttlSec: number;
  readonly maxTtlSec: number;
  readonly targetEnemyId: number | null;
  readonly targetFortId: string | null;
}

export interface SludgeSeedState {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  collected: boolean;
  consumedForRevive: boolean;
}

interface HitIndicatorState {
  bearingDeg: number;
  ttlSec: number;
  intensity: number;
}

export interface ProjectedScreenMarker {
  readonly visible: boolean;
  readonly screenX: number;
  readonly screenY: number;
  readonly distanceM: number;
  readonly bearingDeg: number;
  readonly label: string;
  readonly kind: "ping" | "revive";
  readonly squadIndex?: number;
}

export interface SquadmateHudEntry {
  readonly index: 0 | 1 | 2;
  readonly classId: CommandoClassId;
  readonly mercName: string;
  readonly hp: number;
  readonly maxHp: number;
  readonly downed: boolean;
  readonly bleedoutSec: number;
  readonly cocooned?: boolean;
  readonly cocoonRespawnSec?: number;
  readonly reviveProgress: number;
  readonly spareParts: number;
  readonly medkits: number;
  readonly skillReady: boolean;
  readonly distanceM: number;
  readonly bearingDeg: number;
}

export interface PhaseBannerState {
  readonly title: string;
  readonly subtitle: string;
  remainingSec: number;
}

export interface WreckPlacementDef {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  readonly halfWidth: number;
  readonly halfLength: number;
}

export interface SandbagPlacementDef {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  readonly halfWidth: number;
  readonly halfDepth: number;
}

export interface ClassSpec {
  readonly id: CommandoClassId;
  readonly name: string;
  readonly mercName: string;
  readonly roleTag: string;
  readonly accentHex: string;
  readonly skillName: string;
  readonly skillSummary: string;
  readonly skillCooldownSec: number;
  readonly maxHp: number;
  readonly damageMult: number;
  readonly reloadSpeedMult: number;
  readonly meleeMult: number;
  readonly vehicleArmorMult: number;
  readonly winchPullMult: number;
}

export interface WeaponSpec {
  readonly id: WeaponId;
  readonly name: string;
  readonly shortName: string;
  readonly magSize: number;
  readonly maxReserve: number;
  readonly fireIntervalSec: number;
  readonly reloadSec: number;
  readonly damage: number;
  readonly pellets: number;
  readonly range: number;
  readonly spreadRad: number;
  readonly adsSpreadRad: number;
  readonly knockback: number;
  readonly automatic: boolean;
}

export interface MudZoneDef {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly radiusX: number;
  readonly radiusZ: number;
  readonly drag: number;
  /** The bog swallows the road too. By default the raised road crown stays dry. */
  readonly floodsRoad?: boolean;
}

export interface WinchAnchorDef {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly isBlastGate?: boolean;
}

export interface BoxColliderDef {
  readonly id: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly height: number;
  readonly kind: "wall" | "building" | "barrier" | "blast-gate" | "structure";
  readonly walkable?: boolean;
  readonly topY?: number;
}

export interface PropPlacementDef {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  readonly kind:
    "dead-pine" | "floodlight" | "outpost-tower" | "pier" | "drill-rig" | "tendril-arch";
}

export interface CircleColliderDef {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly kind: "tendril-arch-footing" | "boulder";
}

export interface BoulderPlacementDef {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly scaleZ: number;
  readonly variant: 0 | 1;
  readonly colliderRadius: number;
}

export interface WorldLayout {
  readonly biomeId: BiomeId;
  readonly arenaHalfExtent: number;
  readonly playerSpawn: Vec3Like;
  readonly maverickSpawn: { readonly x: number; readonly z: number; readonly yaw: number };
  readonly hubSpawn: { readonly x: number; readonly z: number; readonly yaw: number };
  readonly hubBarrierZ: number;
  readonly hubRangeTargets: readonly RangeTargetDef[];
  readonly hubStations: HubStationDef;
  readonly fortificationSlots: readonly FortificationSlotDef[];
  readonly wreckedCars: readonly WreckPlacementDef[];
  readonly sandbagBunkers: readonly SandbagPlacementDef[];
  readonly extractionCenter: { readonly x: number; readonly z: number; readonly radius: number };
  readonly blastGateCenter: { readonly x: number; readonly z: number; readonly width: number };
  readonly mudZones: readonly MudZoneDef[];
  readonly winchAnchors: readonly WinchAnchorDef[];
  readonly colliders: readonly BoxColliderDef[];
  readonly nestSpawns: readonly {
    readonly id: string;
    readonly label: string;
    readonly x: number;
    readonly z: number;
  }[];
  readonly barrelSpawns: readonly {
    readonly id: string;
    readonly x: number;
    readonly z: number;
    readonly hubRespawnSec?: number;
  }[];
  readonly crateSpawns: readonly { readonly id: string; readonly x: number; readonly z: number }[];
  readonly fuelCanSpawns: readonly {
    readonly id: string;
    readonly x: number;
    readonly z: number;
  }[];
  readonly props: readonly PropPlacementDef[];
  readonly boulders: readonly BoulderPlacementDef[];
  readonly tendrilArchFootings: readonly CircleColliderDef[];
  readonly sludgeSeedSpawn: Vec3Like;
}

export interface FuelCanSimState {
  readonly id: string;
  x: number;
  y: number;
  z: number;
  carried: boolean;
  consumed: boolean;
}

export interface BaitLureState {
  active: boolean;
  x: number;
  y: number;
  z: number;
  ttlSec: number;
  maxTtlSec: number;
}

export interface RepairSkillCheckState {
  active: boolean;
  cursor: number;
  zoneStart: number;
  zoneEnd: number;
  speed: number;
  hits: number;
  failedFlashSec: number;
  successFlashSec: number;
}

export interface CompassPoiMarker {
  readonly kind: "vehicle" | "crate" | "fuel" | "medkit" | "purple-drop";
  readonly bearingDeg: number;
  readonly distanceM: number;
}

export interface SquadDebriefEntry {
  readonly name: string;
  readonly classId: CommandoClassId;
  readonly isPlayer: boolean;
  readonly kills: number;
  readonly revives: number;
}

export interface WeaponAmmoState {
  mag: number;
  reserve: number;
}

export interface PlayerSimState {
  x: number;
  y: number;
  z: number;
  vy: number;
  yaw: number;
  pitch: number;
  hp: number;
  maxHp: number;
  sludgeContamination: number;
  inMud: boolean;
  inVehicle: boolean;
  activeWeapon: WeaponId;
  weaponSwapTimerSec: number;
  weaponSwapDurationSec: number;
  weaponSwapFrom: WeaponId;
  ammo: Record<WeaponId, WeaponAmmoState>;
  reloadingSec: number;
  reloadDurationSec: number;
  shotgunReloadPhase: ShotgunReloadPhase;
  shotgunPhaseElapsedSec: number;
  shotgunPhaseDurationSec: number;
  shotgunShellsLoaded: number;
  shotgunShellsTarget: number;
  fireCooldownSec: number;
  /** 0 when idle; runs 0 -> 1 while the shotgun pump or sniper bolt is being worked. */
  weaponCycleRatio?: number;
  meleeSwingSec: number;
  meleeCooldownSec: number;
  meleeSwingIndex?: number;
  meleeHitstopSec?: number;
  meleeStamina: number;
  maxMeleeStamina: number;
  meleeStaminaRegenDelaySec: number;
  grenades: number;
  maxGrenades: number;
  grenadeCooldownSec: number;
  grenadeThrowTimerSec: number;
  skillCooldownSec: number;
  skillActiveSec: number;
  skillCastTimerSec?: number;
  skillCastDurationSec?: number;
  adsBlend: number;
  sprinting: boolean;
  recoilKick: number;
  damageFlashSec: number;
  hitMarkerSec: number;
  hitMarkerCrit: boolean;
  hitMarkerKind?: HitMarkerKind;
  walkPhase: number;
  screenBloodSec: number;
  screenBloodIntensity: number;
  screenBloodSeed: number;
  hearts: number;
  maxHearts: number;
  downed: boolean;
  bleedoutSec: number;
  cocooned?: boolean;
  cocoonSec?: number;
  reviveProgress: number;
  medkits: number;
  maxMedkits: number;
  hasSludgeSeed: boolean;
  hitIndicator: HitIndicatorState;
  /** Brief damage immunity after getting back up; attacking ends it early. */
  reviveGraceSec?: number;
  loadout: LoadoutSelection;
  equippedMelee: MeleeWeaponId;
  equippedThrowable: ThrowableKind;
  crouching: boolean;
  dodgeSec: number;
  dodgeCooldownSec: number;
  dodgeDirX: number;
  dodgeDirZ: number;
  carryingFuelCanId: string | null;
  snaredByEnemyId: number | null;
  snareBreakHp: number;
  aimTargetDistanceM: number;
}

export interface VehicleSimState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  turretYaw: number;
  turretPitch: number;
  turretAimYaw: number;
  turretAimPitch: number;
  speed: number;
  steerAngle: number;
  wheelSpin: number;
  armor: number;
  maxArmor: number;
  fuel: number;
  maxFuel: number;
  inMud: boolean;
  mudDepth: number;
  disabledSec: number;
  empCooldownSec: number;
  empFlashSec: number;
  turretCooldownSec: number;
  winchActive: boolean;
  winchAnchorId: string | null;
  winchTargetX: number;
  winchTargetY: number;
  winchTargetZ: number;
  winchPullingGate: boolean;
  pitchTilt: number;
  rollTilt: number;
  ammoBoxCooldownSec: number;
  hoodGoreLevel: number;
  wheelSlip: number;
  hornCooldownSec: number;
  turretRecoilLeft: number;
  turretRecoilRight: number;
  braking: boolean;
  kind: VehicleKind;
  clingerCount: number;
  healAuraSec: number;
  boostSec: number;
  wrecked: boolean;
}

export interface EnemySimState {
  readonly id: number;
  readonly kind: EnemyKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  hp: number;
  maxHp: number;
  radius: number;
  height: number;
  attackCooldownSec: number;
  burnSec: number;
  hitFlashSec: number;
  walkPhase: number;
  ragdollSec: number;
  deathElapsedSec: number;
  deathDurationSec: number;
  deathStyle: "collapse" | "launch";
  deathFallDir: number;
  staggerSec: number;
  staggerPitch: number;
  staggerYaw: number;
  headPopped: boolean;
  emergeSec: number;
  emergeDurationSec: number;
  attackAnimSec: number;
  dismemberMask: number;
  bossAttackKind: BossAttackKind;
  bossAttackTimerSec: number;
  bossChargeDirX: number;
  bossChargeDirZ: number;
  alive: boolean;
  tankIntact: boolean;
  skunkBuffedSec: number;
  snareTargetPlayer: boolean;
  stalkerTelegraphSec: number;
  stalkerTargetX: number;
  stalkerTargetY: number;
  stalkerTargetZ: number;
  clingingSlot: -1 | 0 | 1 | 2 | 3;
  climbingProgress: number;
  /** Side taken around an obstacle; ±2 backs out of a corner that blocks both sides. */
  steerBiasDir: -2 | -1 | 0 | 1 | 2;
  stuckSec: number;
  charred: boolean;
}

export interface NestSimState {
  readonly id: string;
  readonly label: string;
  readonly x: number;
  readonly z: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  hitFlashSec: number;
  spawnTimerSec: number;
  surgeSec: number;
  collapseSec: number;
}

export interface BarrelSimState {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  exploded: boolean;
  respawnTimerSec: number;
  readonly hubRespawnSec?: number;
}

export interface SupplyCrateSimState {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  available: boolean;
  respawnTimerSec: number;
}

export interface ProjectileSimState {
  readonly id: number;
  readonly kind:
    | "grenade"
    | "molotov"
    | "bait-grenade"
    | "thumper"
    | "mortar"
    | "fireball"
    | "acid-spit"
    | "sludge-artillery";
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ttlSec: number;
  readonly fromPlayer: boolean;
}

export interface DroneSimState {
  active: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  remainingSec: number;
  fireCooldownSec: number;
  beamTargetX: number;
  beamTargetY: number;
  beamTargetZ: number;
  beamFlashSec: number;
}

export interface BarricadeSimState {
  active: boolean;
  x: number;
  z: number;
  yaw: number;
  remainingSec: number;
}

export interface TracerVfxState {
  readonly id: number;
  readonly x0: number;
  readonly y0: number;
  readonly z0: number;
  readonly x1: number;
  readonly y1: number;
  readonly z1: number;
  readonly colorHex: string;
  ttlSec: number;
  readonly maxTtlSec: number;
}

export interface ExplosionVfxState {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  /** "ground-slam" is dust, debris and a ground crack with no fireball. Default: "fireball". */
  readonly style?: "fireball" | "ground-slam";
  readonly colorHex: string;
  ttlSec: number;
  readonly maxTtlSec: number;
}

export type BloodKind = "crimson" | "toxic" | "molten";

export interface BloodBurstVfxState {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly dirX: number;
  readonly dirY: number;
  readonly dirZ: number;
  readonly intensity: number;
  readonly kind: BloodKind;
  ttlSec: number;
  readonly maxTtlSec: number;
}

export interface BloodDecalVfxState {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly radius: number;
  readonly kind: BloodKind;
  ageSec: number;
  readonly maxAgeSec: number;
}

export interface RunStats {
  kills: number;
  crits: number;
  roadkills: number;
  meleeKills: number;
  damageTaken: number;
  elapsedSec: number;
}

export interface PersistentProgress {
  readonly bestScore: number;
  readonly bestRank: MissionRank | null;
  readonly totalKills: number;
  readonly missionsCompleted: number;
  readonly selectedClass: CommandoClassId;
  readonly selectedOperation?: OperationId;
  readonly audioMuted?: boolean;
  readonly lookSensitivity?: LookSensitivityPreset;
  readonly invertY?: boolean;
  readonly sludgite?: number;
  readonly classXp?: Readonly<Record<CommandoClassId, number>>;
  readonly selectedMorphs?: Readonly<Record<CommandoClassId, SkillMorphId>>;
  readonly weaponTiers?: Readonly<Partial<Record<WeaponId, WeaponRarityTier>>>;
  readonly selectedLoadout?: LoadoutSelection;
  readonly selectedVehicle?: VehicleKind | "auto";
  readonly sfxVolume?: number;
  readonly musicVolume?: number;
  readonly voiceVolume?: number;
  readonly subtitlesEnabled?: boolean;
}

export interface RadioBannerState {
  readonly speaker: string;
  readonly text: string;
  remainingSec: number;
}

export interface SimInputFrame {
  readonly moveX: number;
  readonly moveY: number;
  readonly aimDeltaYaw: number;
  readonly aimDeltaPitch: number;
  readonly fireHeld: boolean;
  readonly adsHeld: boolean;
  readonly sprintHeld: boolean;
  readonly winchHeld: boolean;
  readonly jumpPressed: boolean;
  readonly meleePressed: boolean;
  readonly interactOrReloadPressed: boolean;
  readonly interactOrReloadHeld?: boolean;
  readonly cycleWeaponPressed: boolean;
  readonly selectWeapon: WeaponId | null;
  readonly grenadePressed: boolean;
  readonly skillPressed: boolean;
  readonly empPressed: boolean;
  readonly pingPressed?: boolean;
  readonly medkitPressed?: boolean;
  readonly hornPressed?: boolean;
  readonly dodgePressed?: boolean;
  readonly crouchTogglePressed?: boolean;
  readonly cycleFortificationPressed?: boolean;
  readonly skillCheckTapPressed?: boolean;
}

export type SimEvent =
  | { readonly type: "weapon-fire"; readonly weapon: WeaponId }
  | { readonly type: "turret-fire"; readonly x?: number; readonly z?: number }
  | { readonly type: "drone-fire" }
  | { readonly type: "reload-start" }
  | { readonly type: "reload-shell" }
  | {
      readonly type: "reload-stage";
      readonly weapon: WeaponId;
      readonly stage: "mag-out" | "mag-in" | "bolt-rack" | "pump-rack" | "tank-hiss";
    }
  | { readonly type: "range-target-hit"; readonly headshot: boolean; readonly streak: number }
  | {
      readonly type: "hub-interact";
      readonly station: "barracks" | "locker" | "ammo";
    }
  | { readonly type: "fortification-built"; readonly kind: FortificationKind }
  | {
      readonly type: "boss-attack";
      readonly kind:
        | "slam-windup"
        | "slam-impact"
        | "charge-roar"
        | "charge-crash"
        | "artillery-launch"
        | "goon-slam";
      readonly x?: number;
      readonly z?: number;
    }
  | {
      readonly type: "zombie-vocal";
      readonly kind: EnemyKind;
      readonly x?: number;
      readonly z?: number;
    }
  | { readonly type: "weapon-swap"; readonly weapon: WeaponId }
  | {
      readonly type: "footstep";
      readonly surface: FootstepSurface;
      readonly gait?: FootstepGait;
    }
  /** Action cycled after a shot (shotgun pump, sniper bolt), once the shot itself has cleared. */
  | { readonly type: "weapon-cycle"; readonly weapon: "holo-shotgun" | "mk110-sniper" }
  | {
      readonly type: "squad-fire";
      readonly x: number;
      readonly z: number;
      readonly classId: CommandoClassId;
    }
  | { readonly type: "player-jump" }
  /** `impact` is 0..1: about 0.5 for a jump on level ground, 1 for a long fall. */
  | { readonly type: "player-land"; readonly impact: number; readonly surface: FootstepSurface }
  | { readonly type: "player-dodge" }
  | { readonly type: "grenade-throw"; readonly kind: ThrowableKind }
  | { readonly type: "sludge-emerge"; readonly x: number; readonly z: number }
  | {
      readonly type: "melee-swing";
      readonly hitCount: number;
      readonly meleeWeapon?: MeleeWeaponId;
    }
  | { readonly type: "enemy-hit"; readonly crit: boolean }
  | {
      readonly type: "enemy-killed";
      readonly kind: EnemyKind;
      readonly roadkill: boolean;
      readonly x?: number;
      readonly z?: number;
    }
  | {
      readonly type: "explosion";
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly kind:
        | "barrel"
        | "grenade"
        | "molotov"
        | "thumper"
        | "mortar"
        | "fireball"
        | "nuker"
        | "nest"
        | "gate"
        | "gallagher";
    }
  | { readonly type: "emp-blast" }
  | { readonly type: "winch-tick"; readonly pullingGate: boolean }
  | { readonly type: "vehicle-toggle"; readonly entered: boolean }
  | { readonly type: "pickup-crate" }
  | { readonly type: "skill-used"; readonly classId: CommandoClassId }
  | {
      readonly type: "player-hurt";
      readonly amount: number;
      readonly attackerX?: number;
      readonly attackerZ?: number;
    }
  | { readonly type: "boss-spawned" }
  | { readonly type: "extraction-started" }
  | {
      readonly type: "mission-end";
      readonly victory: boolean;
      readonly rank: MissionRank;
      readonly score: number;
    }
  | { readonly type: "radio-transmission"; readonly speaker: string; readonly urgent?: boolean }
  | {
      readonly type: "squad-ping";
      readonly kind: PingTargetKind;
      readonly x: number;
      readonly z: number;
    }
  | { readonly type: "player-downed" }
  | { readonly type: "player-revived"; readonly selfRevive: boolean }
  | { readonly type: "medkit-used" }
  | { readonly type: "vehicle-horn" }
  | { readonly type: "vehicle-hull-hit"; readonly x?: number; readonly z?: number }
  | { readonly type: "dry-fire" }
  | { readonly type: "grenade-bounce"; readonly x: number; readonly z: number }
  | { readonly type: "nuker-tell"; readonly x: number; readonly z: number }
  | { readonly type: "horde-roar"; readonly x: number; readonly z: number }
  | { readonly type: "horror-stinger" }
  | { readonly type: "shock-zap"; readonly x: number; readonly z: number }
  | {
      readonly type: "fortification-cycle";
      readonly slotId: string;
      readonly kind: FortificationKind;
    }
  | { readonly type: "gallagher-shockwave"; readonly x: number; readonly z: number }
  | { readonly type: "skill-check-result"; readonly success: boolean }
  | { readonly type: "vehicle-refuel" }
  | { readonly type: "vehicle-clinger-latch" }
  | { readonly type: "mud-splash"; readonly x: number; readonly z: number }
  | { readonly type: "winch-cable-snap" }
  | { readonly type: "ambulance-heal-pulse"; readonly x: number; readonly z: number }
  | { readonly type: "molotov-shatter"; readonly x: number; readonly z: number }
  | { readonly type: "skunk-hiss"; readonly x: number; readonly z: number }
  | { readonly type: "skunk-tank-pop"; readonly x: number; readonly z: number }
  | { readonly type: "snare-vine-snap"; readonly x: number; readonly z: number }
  | { readonly type: "stalker-screech"; readonly x: number; readonly z: number }
  | { readonly type: "perimeter-alarm" }
  | { readonly type: "church-bell" };

export type ContextPromptKind =
  | "enter-vehicle"
  | "repair-vehicle"
  | "vehicle-ammo-box"
  | "winch-gate"
  | "winch-mud"
  | "supply-crate"
  | "exit-vehicle"
  | "hub-barracks"
  | "hub-locker"
  | "hub-ammo"
  | "build-fortification"
  | "revive-squadmate"
  | "pickup-sludge-seed"
  | "repair-fortification"
  | "pickup-fuel-can"
  | "refuel-vehicle";

export interface ContextPrompt {
  readonly kind: ContextPromptKind;
  readonly label: string;
}

export interface GrenadeHazardIndicator {
  readonly distanceM: number;
  readonly bearingDeg: number;
  readonly fuseRatio: number;
}

export interface ToxicLoadingState {
  readonly active: boolean;
  readonly progress: number;
  readonly stageLabel: string;
  readonly detailLabel: string;
}

export interface ToxicHudSnapshot {
  readonly mode: GameMode;
  readonly isPaused: boolean;
  readonly inputMode: InputDisplayMode;
  readonly classId: CommandoClassId;
  readonly stage: MissionStage;
  readonly objectiveTitle: string;
  readonly objectiveDetail: string;
  readonly objectiveDistanceM: number;
  readonly objectiveBearingDeg: number;
  readonly nestsDestroyed: number;
  readonly nestsTotal: number;
  readonly blastGateOpen: boolean;
  readonly blastGatePullRatio: number;
  readonly bossVisible: boolean;
  readonly bossHp: number;
  readonly bossMaxHp: number;
  readonly extractionRemainingSec: number;
  readonly extractionTotalSec: number;
  readonly extractionInside: boolean;
  readonly extractionReadyToBoard?: boolean;
  readonly hp: number;
  readonly maxHp: number;
  readonly sludgeContamination: number;
  readonly inVehicle: boolean;
  readonly activeWeapon: WeaponId;
  readonly mag: number;
  readonly magSize: number;
  readonly reserve: number;
  readonly reloadingRatio: number;
  readonly grenades: number;
  readonly skillCooldownSec: number;
  readonly skillDurationSec: number;
  readonly skillActiveSec: number;
  readonly vehicleArmor: number;
  readonly vehicleMaxArmor: number;
  readonly vehicleFuel: number;
  readonly vehicleMaxFuel: number;
  readonly vehicleSpeedKph: number;
  readonly vehicleInMud: boolean;
  readonly vehicleWinchActive: boolean;
  readonly vehicleWinchAvailable: boolean;
  readonly vehicleEmpCooldownSec: number;
  readonly vehicleDisabledSec: number;
  readonly adsBlend: number;
  readonly hitMarkerSec: number;
  readonly hitMarkerCrit: boolean;
  readonly hitMarkerKind?: HitMarkerKind;
  readonly isHealingVignette?: boolean;
  readonly sludgeCoating?: number;
  readonly killFeed?: readonly KillFeedEntry[];
  readonly damageFlashSec: number;
  readonly screenBloodIntensity?: number;
  readonly screenBloodSeed?: number;
  readonly prompt: ContextPrompt | null;
  readonly interactHoldProgress?: number;
  readonly interactHoldKind?: ContextPromptKind | null;
  readonly interactHoldDurationSec?: number;
  readonly grenadeHazard?: GrenadeHazardIndicator | null;
  readonly radio: RadioBannerState | null;
  readonly stats: RunStats;
  readonly score: number;
  readonly rank: MissionRank;
  readonly progress: PersistentProgress;
  readonly activeHordeCount: number;
  readonly focusIndex: number;
  readonly hubModal: HubModalKind;
  readonly operationId: OperationId;
  readonly spareParts: number;
  readonly rangeHits: number;
  readonly rangeHeadshots: number;
  readonly meleeStamina?: number;
  readonly maxMeleeStamina?: number;
  readonly bossTelegraph: BossTelegraphKind;
  readonly audioMuted?: boolean;
  readonly lookSensitivity?: LookSensitivityPreset;
  readonly invertY?: boolean;
  readonly barracksFocusSection: "operation" | "class" | "deploy" | "jukebox";
  readonly loading?: ToxicLoadingState | null;
  readonly hearts?: number;
  readonly maxHearts?: number;
  readonly downed?: boolean;
  readonly bleedoutSec?: number;
  readonly cocooned?: boolean;
  readonly cocoonSec?: number;
  readonly reviveProgress?: number;
  readonly medkits?: number;
  readonly maxMedkits?: number;
  readonly hasSludgeSeed?: boolean;
  readonly meleeSwingActive?: boolean;
  readonly squadmates?: readonly SquadmateHudEntry[];
  readonly activePing?: {
    readonly kind: PingTargetKind;
    readonly label: string;
    readonly distanceM: number;
    readonly bearingDeg: number;
  } | null;
  readonly screenPingMarker?: ProjectedScreenMarker | null;
  readonly screenReviveMarkers?: readonly ProjectedScreenMarker[];
  readonly hitIndicator?: { readonly bearingDeg: number; readonly intensity: number } | null;
  readonly phaseBanner?: PhaseBannerState | null;
  readonly biomeId?: BiomeId;
  readonly vehicleKind?: VehicleKind;
  readonly vehicleCameraMode?: VehicleCameraMode;
  readonly vehicleClingerCount?: number;
  readonly carryingFuelCan?: boolean;
  readonly equippedSlots?: readonly WeaponId[];
  readonly equippedMelee?: MeleeWeaponId;
  readonly equippedThrowable?: ThrowableKind;
  readonly weaponTiers?: Readonly<Partial<Record<WeaponId, WeaponRarityTier>>>;
  readonly sniperRangeM?: number;
  readonly crouching?: boolean;
  readonly snared?: boolean;
  readonly nearbyUnbuiltFortKind?: FortificationKind | null;
  readonly nearbyUnbuiltFortCost?: number;
  readonly repairSkillCheck?: {
    readonly active: boolean;
    readonly cursor: number;
    readonly zoneStart: number;
    readonly zoneEnd: number;
    readonly failedFlashSec: number;
    readonly successFlashSec: number;
  } | null;
  readonly churchWave?: 0 | 1 | 2 | 3;
  readonly sludgeEyePhase?: SludgeEyePhase;
  readonly sludgeEyeTimerSec?: number;
  readonly cataclysmStormActive?: boolean;
  readonly compassPois?: readonly CompassPoiMarker[];
  readonly barracksTab?: BarracksTabId;
  readonly selectedVehicle?: VehicleKind | "auto";
  readonly jukeboxTrack?: "hub" | "explore" | "horde" | "boss";
  readonly personalization?: PersonalizationSelection;
  readonly sfxVolume?: number;
  readonly musicVolume?: number;
  readonly voiceVolume?: number;
  readonly subtitlesEnabled?: boolean;
  readonly lastEarnedXp?: number;
  readonly lastEarnedSludgite?: number;
  readonly squadDebrief?: readonly SquadDebriefEntry[];
}

export interface ToxicHudActions {
  readonly onSelectClass: (classId: CommandoClassId) => void;
  readonly onSelectOperation: (operationId: OperationId) => void;
  readonly onDeployMission: () => void;
  readonly onCloseHubModal: () => void;
  readonly onResume: () => void;
  readonly onRestart: () => void;
  readonly onReturnToHub: () => void;
  readonly onReturnToLauncher: () => void;
  readonly onToggleAudioMute?: () => void;
  readonly onCycleLookSensitivity?: (dir?: -1 | 1) => void;
  readonly onToggleInvertY?: () => void;
  readonly onSelectBarracksTab?: (tab: BarracksTabId) => void;
  readonly onSelectVehicle?: (vehicle: VehicleKind | "auto") => void;
  readonly onSelectJukeboxTrack?: (track: "hub" | "explore" | "horde" | "boss") => void;
  readonly onSelectSkillMorph?: (classId: CommandoClassId, morphId: SkillMorphId) => void;
  readonly onSelectLoadout?: (partial: Partial<LoadoutSelection>) => void;
  readonly onUpgradeWeapon?: (weaponId: WeaponId) => void;
  readonly onAdjustVolume?: (channel: "sfx" | "music" | "voice", delta: number) => void;
  readonly onToggleSubtitles?: () => void;
  readonly onSelectPersonalization?: (partial: Partial<PersonalizationSelection>) => void;
}
