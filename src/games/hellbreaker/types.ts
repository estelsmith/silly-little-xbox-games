export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type GameMode = "title" | "playing" | "paused" | "shrine" | "victory" | "defeat";

export type SimulationMode = "infantry" | "atlan";

export type InputMode = "keyboard-mouse" | "gamepad";

export type BiomeMood = "siege-rain" | "hell-citadel" | "boss-acid" | "atlan-warfront";

export type SiegeZoneId = "viaduct" | "courtyard" | "citadel" | "warfront";

export type WeaponId =
  | "combat-shotgun"
  | "super-shotgun"
  | "shredder"
  | "impaler"
  | "accelerator"
  | "cycler"
  | "chainshot"
  | "bfc";

export type WeaponClass = "shotgun" | "railspike" | "plasma" | "chainshot" | "ultimate";

export type ReticleStyle = "shotgun-arcs" | "plasma-ring" | "precision-chevron" | "bfc-halo";

export type MeleeWeaponId = "gauntlet" | "flail" | "dreadmace";

export type ShieldRuneId = "ground-fissure" | "holy-swarm" | "auto-turret" | "heaven-splitter";

export type EnemyKind =
  | "imp-stalker"
  | "shield-soldier-metal"
  | "shield-soldier-energy"
  | "hell-knight"
  | "mancubus"
  | "leader-demon"
  | "vagary-champion"
  | "hell-titan";

export type EnemyTier = "fodder" | "heavy" | "super-heavy" | "boss" | "titan";

export type EnemyAiState =
  | "idle"
  | "advance"
  | "windup-green"
  | "windup-red"
  | "attack"
  | "staggered"
  | "embedded"
  | "dazed"
  | "dead";

export type BossPhase = 1 | 2 | 3;

export type ProjectileKind =
  | "green-surge"
  | "red-fire"
  | "reflected-surge"
  | "acid-glob"
  | "plasma-enemy"
  | "chainshot-ball"
  | "bfc-bolt"
  | "holy-dagger"
  | "turret-bolt";

export type PickupKind =
  | "health"
  | "armor"
  | "shells"
  | "universal-ammo"
  | "gold"
  | "ruby"
  | "wraithstone"
  | "demonic-essence"
  | "life-sigil";

export type ShieldState =
  | "ready"
  | "raising"
  | "blocking"
  | "charging"
  | "thrown"
  | "embedded"
  | "recalling"
  | "guard-broken";

export type SlayerPortraitMood =
  "neutral" | "firing" | "parry" | "hurt" | "bruised" | "critical" | "victory";

export type ShrineCategory = "guns" | "shield" | "melee";

export type ShrineUpgradeId =
  | "shotgun-blast"
  | "shredder-pincushion"
  | "plasma-overload-amp"
  | "chainshot-eldritch"
  | "shield-retaliation"
  | "shield-steadfast"
  | "shield-power-toss"
  | "shield-rune-mastery"
  | "gauntlet-fourth-charge"
  | "unlock-flail"
  | "unlock-dreadmace"
  | "melee-capstone";

export type DifficultyPresetId =
  "aspiring-slayer" | "hurt-me-plenty" | "ultra-violence" | "nightmare" | "custom";

export type SliderTier = 1 | 2 | 3 | 4 | 5;

export interface DifficultySliders {
  readonly preset: DifficultyPresetId;
  readonly gameSpeed: number; // 0.5..1.5 (step 0.1)
  readonly parryWindowTier: SliderTier; // 1=0.14s .. 3=0.26s .. 5=0.40s
  readonly projectileSpeedTier: SliderTier; // 1=0.65x .. 3=1.00x .. 5=1.40x
  readonly dazeDurationScale: number; // 0.5..1.5 (step 0.1)
  readonly damageToPlayerScale: number; // 0.5..5.0 (step 0.25)
  readonly damageToDemonsScale: number; // 0.5..2.0 (step 0.1)
}

export type DifficultySliderKey = Exclude<keyof DifficultySliders, "preset">;

export type HellbreakerModelId =
  | "vm-shield-saw"
  | "vm-combat-shotgun"
  | "vm-super-shotgun"
  | "vm-accelerator"
  | "vm-chainshot"
  | "vm-shredder"
  | "vm-impaler"
  | "vm-bfc"
  | "vm-melee-flail"
  | "vm-melee-gauntlet"
  | "vm-atlan-gauntlet"
  | "enemy-imp-stalker"
  | "enemy-shield-soldier"
  | "enemy-hell-knight"
  | "enemy-mancubus"
  | "enemy-vagary-boss"
  | "enemy-atlan-titan"
  | "prop-sentinel-shrine"
  | "prop-gothic-arch"
  | "prop-brazier"
  | "prop-war-banner"
  | "slayer-diorama"
  | "pickup-health"
  | "pickup-armor"
  | "pickup-shells"
  | "pickup-ammo"
  | "pickup-gold"
  | "pickup-ruby"
  | "pickup-wraithstone"
  | "pickup-essence"
  | "pickup-sigil";

export type HellbreakerAudioClipId =
  // Adaptive Music (4)
  | "music-title"
  | "music-combat"
  | "music-boss"
  | "music-atlan"
  // Ambience / Loops / IR (4)
  | "ambience-battlements"
  | "loop-shield-saw-rev"
  | "loop-hellfire-embers"
  | "ir-gothic-hall"
  // Ranged Weapons (8)
  | "shotgun-1"
  | "shotgun-2"
  | "super-shotgun"
  | "shredder"
  | "accelerator"
  | "chainshot"
  | "impaler"
  | "bfc"
  // Shield Saw, Melee & Combat Hits (17)
  | "shield-parry-1"
  | "shield-parry-2"
  | "stinger-parry-slowmo"
  | "shield-throw-1"
  | "shield-throw-2"
  | "shield-embed"
  | "shield-charge"
  | "shield-block"
  | "melee-gauntlet-1"
  | "melee-gauntlet-2"
  | "melee-flail"
  | "melee-dreadmace"
  | "glory-strike"
  | "armor-shatter"
  | "plasma-overload"
  | "hit-confirm"
  | "player-hurt"
  // Movement, Telegraphs, Enemy Attacks & Demon Vocals (14)
  | "footstep-1"
  | "footstep-2"
  | "land-heavy"
  | "parry-telegraph"
  | "enemy-telegraph-red"
  | "demon-fodder"
  | "demon-heavy"
  | "demon-boss-roar"
  | "demon-death"
  | "demon-fireball"
  | "enemy-heavy-mortar"
  | "enemy-plasma-shot"
  | "enemy-melee-strike"
  | "enemy-projectile-impact"
  // Pickups, UI & Stingers (12)
  | "pickup-health"
  | "pickup-armor"
  | "pickup-relic"
  | "pickup-ammo"
  | "pickup-gold"
  | "ui-focus"
  | "ui-confirm"
  | "ui-cancel"
  | "stinger-encounter-clear"
  | "stinger-boss-intro"
  | "stinger-upgrade-forge"
  | "stinger-defeat";

export type HellbreakerAudioGroupId =
  "shotgun" | "shield-parry" | "shield-throw" | "melee-gauntlet" | "footstep";

export interface FrameInput {
  readonly moveX: number;
  readonly moveY: number;
  readonly yawDelta: number;
  readonly pitchDelta: number;
  readonly fireHeld: boolean;
  readonly fireJustPressed: boolean;
  readonly blockHeld: boolean;
  readonly blockJustPressed: boolean;
  readonly shieldThrowJustPressed: boolean;
  readonly shieldChargeJustPressed: boolean;
  readonly meleeJustPressed: boolean;
  readonly jumpJustPressed: boolean;
  readonly weaponSwapJustPressed: boolean; // tap Y/Q
  readonly weaponWheelHeld: boolean; // hold Y/Q >= 180ms
  readonly weaponWheelSelect: WeaponId | null;
  readonly variantSwitchJustPressed: boolean; // X/R
  readonly directWeaponSlot: 0 | 1 | 2 | 3 | 4; // 0=none, 1=shotgun, 2=railspike, 3=plasma/chainshot, 4=bfc
  readonly interactJustPressed: boolean; // B near Sentinel Shrine
}

export interface ArenaObstacle {
  readonly id: string;
  readonly kind: "pillar" | "barricade" | "ledge" | "battlement";
  readonly x: number;
  readonly z: number;
  readonly halfW: number;
  readonly halfD: number;
  readonly height: number;
  readonly baseY?: number;
  readonly destructible?: boolean;
  readonly mantleable?: boolean;
  readonly cacheReward?: "gold" | "ruby" | "life-sigil";
}

export interface BrazierPlacement {
  readonly x: number;
  readonly z: number;
  readonly height: number;
}

export interface WaveSpawnEntry {
  readonly kind: EnemyKind;
  readonly x: number;
  readonly z: number;
  readonly moraleLinkGroupId?: number;
}

export interface AmmoPools {
  readonly shells: number;
  readonly maxShells: number;
  readonly spikes: number;
  readonly maxSpikes: number;
  readonly cells: number;
  readonly maxCells: number;
  readonly cores: number;
  readonly maxCores: number;
  readonly bfcBolts: number;
  readonly maxBfcBolts: number;
}

export interface CurrencyState {
  readonly gold: number;
  readonly rubies: number;
  readonly wraithstones: number;
  readonly essenceCount: number;
  readonly lifeSigils: number;
  readonly maxLifeSigils: number;
}

export interface ShieldChargeState {
  readonly active: boolean;
  readonly timer: number;
  readonly maxDuration: number;
  readonly targetEnemyId: number | null;
  readonly dirX: number;
  readonly dirZ: number;
  readonly cooldown: number;
}

export interface PlayerState {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly grounded: boolean;
  readonly sprinting: boolean;
  readonly stridePhase: number;
  readonly moveSpeedNorm: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly armor: number;
  readonly maxArmor: number;
  readonly shells: number; // mirrored to ammo.shells for convenience
  readonly maxShells: number;
  readonly ammo: AmmoPools;
  readonly equippedWeapon: WeaponId;
  readonly previousWeapon: WeaponId;
  readonly weaponSwapTimer: number;
  readonly weaponSwapDuration: number;
  readonly weaponCooldown: number;
  readonly weaponRecoil: number;
  readonly acceleratorHeat: number; // 0..1
  readonly chainshotCharge: number; // 0..1
  readonly chainshotParryCharged: boolean;
  readonly impalerEmpowered: boolean;
  readonly equippedMelee: MeleeWeaponId;
  readonly unlockedMelees: readonly MeleeWeaponId[];
  readonly equippedRune: ShieldRuneId;
  readonly runeCooldownTimer: number;
  readonly autoTurretTimer: number;
  readonly shieldState: ShieldState;
  readonly shieldHp: number;
  readonly maxShieldHp: number;
  readonly shieldRaiseProgress: number;
  readonly guardBreakTimer: number;
  readonly parryWindowTimer: number;
  readonly parryFlashTimer: number;
  readonly shieldCharge: ShieldChargeState;
  readonly meleeCharges: number;
  readonly maxMeleeCharges: number;
  readonly meleeRechargeProgress: number;
  readonly meleeComboStep: 0 | 1 | 2 | 3 | 4;
  readonly meleeAnimTimer: number;
  readonly meleeAnimDuration: number;
  readonly gloryStrikeTimer: number;
  readonly gloryStrikeTargetId: number | null;
  readonly gloryLockTargetId: number | null;
  readonly invulnTimer: number;
  readonly shotgunCooldown: number; // mirrored to weaponCooldown
  readonly shotgunRecoil: number; // mirrored to weaponRecoil
  readonly muzzleFlashTimer: number;
  readonly hitMarkerTimer: number;
  readonly killMarkerTimer: number;
  readonly damageFlashTimer: number;
  readonly damageDirectionRad: number;
  readonly cameraFovRad: number;
  readonly screenShake: number;
  readonly portraitMood: SlayerPortraitMood;
}

export interface ThrownShieldState {
  readonly active: boolean;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly spinAngle: number;
  readonly embeddedEnemyId: number | null;
  readonly embedTimer: number;
  readonly recalling: boolean;
  readonly traveledDist: number;
}

export interface EnemyState {
  readonly id: number;
  readonly kind: EnemyKind;
  readonly tier: EnemyTier;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly radius: number;
  readonly height: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly metalArmor: number;
  readonly maxMetalArmor: number;
  readonly armorHeat: number; // 0..1
  readonly superheated: boolean;
  readonly energyShield: number;
  readonly maxEnergyShield: number;
  readonly plasmaOverload: number; // 0..1
  readonly moraleShieldActive: boolean;
  readonly moraleLinkGroupId: number | null;
  readonly stagger: number;
  readonly maxStagger: number;
  readonly bossPhase: BossPhase;
  readonly embeddedSpikes: number;
  readonly shockedTimer: number;
  readonly dazeTimer: number;
  readonly aiState: EnemyAiState;
  readonly stateTimer: number;
  readonly hitFlashTimer: number;
  readonly burningTimer: number;
  readonly staggerTimer: number;
  readonly walkPhase: number;
}

export interface ProjectileState {
  readonly id: number;
  readonly kind: ProjectileKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly radius: number;
  readonly damage: number;
  readonly life: number;
  readonly ownerEnemyId: number | null;
  readonly fromPlayer: boolean;
  readonly charged: boolean;
}

export interface PickupState {
  readonly id: number;
  readonly kind: PickupKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly amount: number;
  readonly life: number;
  readonly bobPhase: number;
  readonly floorY?: number;
  readonly spawnAge?: number;
  readonly vacuuming?: boolean;
}

export interface HazardZoneState {
  readonly id: number;
  readonly kind: "acid-pool" | "fissure-burn";
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly dps: number;
  readonly life: number;
  readonly maxLife: number;
}

export interface AtlanState {
  readonly active: boolean;
  readonly hullHp: number;
  readonly maxHullHp: number;
  readonly specialCharge: number;
  readonly maxSpecialCharge: number;
  readonly comboStep: 0 | 1 | 2 | 3;
  readonly punchAnimTimer: number;
  readonly dodgeWindowTimer: number;
  readonly dodgeCooldown: number;
  readonly stompCooldown: number;
  readonly finisherReady: boolean;
  readonly titanId: number | null;
}

export interface BossHudState {
  readonly active: boolean;
  readonly enemyId: number | null;
  readonly name: string;
  readonly hp: number;
  readonly maxHp: number;
  readonly stagger: number;
  readonly maxStagger: number;
  readonly phase: BossPhase;
  readonly isTitan: boolean;
}

export interface WaypointState {
  readonly id: string;
  readonly label: string;
  readonly kind: "shrine" | "leader" | "boss" | "titan";
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type SimEvent =
  | {
      readonly kind: "weapon-fire";
      readonly weaponId: WeaponId;
      readonly origin: Vec3;
      readonly target: Vec3;
      readonly hit: boolean;
      readonly headshot: boolean;
      readonly charged: boolean;
    }
  | { readonly kind: "weapon-dry"; readonly weaponId: WeaponId }
  | { readonly kind: "shield-raise" }
  | { readonly kind: "shield-block"; readonly absorbed: number; readonly guardBroken: boolean }
  | {
      readonly kind: "shield-parry";
      readonly position: Vec3;
      readonly reflected: boolean;
      readonly heavy: boolean;
    }
  | { readonly kind: "shield-throw"; readonly origin: Vec3 }
  | { readonly kind: "shield-embed"; readonly position: Vec3 }
  | { readonly kind: "shield-catch" }
  | { readonly kind: "shield-charge-start"; readonly origin: Vec3 }
  | {
      readonly kind: "shield-charge-impact";
      readonly position: Vec3;
      readonly brokeBarricade: boolean;
    }
  | { readonly kind: "barricade-shatter"; readonly obstacleId: string; readonly position: Vec3 }
  | { readonly kind: "gate-breached"; readonly gate: 1 | 2; readonly position: Vec3 }
  | {
      readonly kind: "melee-swing";
      readonly meleeId: MeleeWeaponId;
      readonly comboStep: 1 | 2 | 3 | 4;
      readonly hit: boolean;
      readonly position: Vec3;
    }
  | { readonly kind: "glory-strike"; readonly position: Vec3; readonly enemyKind: EnemyKind }
  | { readonly kind: "armor-superheated"; readonly position: Vec3 }
  | { readonly kind: "armor-shatter"; readonly position: Vec3; readonly pan: number }
  | { readonly kind: "plasma-overload"; readonly position: Vec3; readonly pan: number }
  | { readonly kind: "pincushion-detonate"; readonly position: Vec3; readonly spikes: number }
  | {
      readonly kind: "shield-rune-proc";
      readonly runeId: ShieldRuneId;
      readonly origin: Vec3;
      readonly target: Vec3;
    }
  | { readonly kind: "morale-shield-broken"; readonly position: Vec3 }
  | { readonly kind: "boss-phase-shift"; readonly phase: BossPhase; readonly position: Vec3 }
  | { readonly kind: "acid-pool-spawn"; readonly position: Vec3 }
  | { readonly kind: "life-sigil-revive"; readonly position: Vec3; readonly remaining: number }
  | { readonly kind: "shrine-upgrade"; readonly upgradeId: ShrineUpgradeId }
  | { readonly kind: "player-jump" }
  | { readonly kind: "player-mantle"; readonly position: Vec3 }
  | { readonly kind: "player-land"; readonly heavy: boolean; readonly position: Vec3 }
  | { readonly kind: "player-footstep"; readonly sprinting: boolean }
  | { readonly kind: "player-damage"; readonly amount: number; readonly angleRad: number }
  | { readonly kind: "enemy-telegraph-green"; readonly position: Vec3; readonly pan: number }
  | {
      readonly kind: "enemy-telegraph-red";
      readonly enemyKind: EnemyKind;
      readonly position: Vec3;
      readonly pan: number;
    }
  | {
      readonly kind: "enemy-roar";
      readonly enemyKind: EnemyKind;
      readonly position: Vec3;
      readonly pan: number;
    }
  | {
      readonly kind: "enemy-fireball";
      readonly position: Vec3;
      readonly pan: number;
      readonly isGreen?: boolean;
      readonly projectileKind?: ProjectileKind;
      readonly enemyKind?: EnemyKind;
    }
  | {
      readonly kind: "enemy-melee-attack";
      readonly enemyKind: EnemyKind;
      readonly position: Vec3;
      readonly isGreen: boolean;
      readonly hit: boolean;
      readonly pan: number;
    }
  | {
      readonly kind: "projectile-impact";
      readonly projectileKind: ProjectileKind;
      readonly position: Vec3;
      readonly hitType: "wall" | "floor" | "enemy" | "player" | "shield";
      readonly pan: number;
    }
  | {
      readonly kind: "enemy-hit";
      readonly position: Vec3;
      readonly enemyKind: EnemyKind;
      readonly killed: boolean;
      readonly burningKill: boolean;
      readonly pan: number;
    }
  | {
      readonly kind: "pickup-collected";
      readonly pickupKind: PickupKind;
      readonly amount: number;
      readonly position?: Vec3;
    }
  | {
      readonly kind: "atlan-punch";
      readonly comboStep: 1 | 2 | 3;
      readonly hit: boolean;
      readonly position: Vec3;
    }
  | { readonly kind: "atlan-perfect-dodge"; readonly position: Vec3 }
  | { readonly kind: "atlan-stomp"; readonly position: Vec3 }
  | { readonly kind: "atlan-finisher"; readonly position: Vec3 }
  | {
      readonly kind: "wave-started";
      readonly wave: number;
      readonly isBossWave: boolean;
      readonly isAtlanWave: boolean;
    }
  | { readonly kind: "run-victory" }
  | { readonly kind: "run-defeat" };

export interface HellbreakerRecords {
  readonly bestScore: number;
  readonly bestWave: number;
  readonly fastestClearSec: number;
  readonly totalParries: number;
}

export interface SimSnapshot {
  readonly worldRevision: number;
  readonly mode: GameMode;
  readonly simMode: SimulationMode;
  readonly biomeMood: BiomeMood;
  readonly activeZone: SiegeZoneId;
  readonly zoneGate1Open: boolean;
  readonly zoneGate2Open: boolean;
  readonly zoneGate1Breachable: boolean;
  readonly wave: number;
  readonly totalWaves: number;
  readonly enemiesRemaining: number;
  readonly enemiesKilled: number;
  readonly parriesCount: number;
  readonly gloryStrikesCount: number;
  readonly score: number;
  readonly elapsedSec: number;
  readonly hitstopTimer: number;
  readonly slowMoTimer: number;
  readonly timeScale: number;
  readonly visualClockSec: number;
  readonly weaponWheelOpen: boolean;
  readonly shrineAvailable: boolean;
  readonly shrineNearPlayer: boolean;
  readonly purchasedUpgrades: readonly ShrineUpgradeId[];
  readonly currencies: CurrencyState;
  readonly sliders: DifficultySliders;
  readonly boss: BossHudState;
  readonly atlan: AtlanState;
  readonly activeWaypoint: WaypointState | null;
  readonly brokenObstacleIds: readonly string[];
  readonly player: PlayerState;
  readonly thrownShield: ThrownShieldState;
  readonly enemies: readonly EnemyState[];
  readonly projectiles: readonly ProjectileState[];
  readonly pickups: readonly PickupState[];
  readonly hazards: readonly HazardZoneState[];
}

export interface HellbreakerHudActions {
  readonly onStartRun: () => void;
  readonly onResume: () => void;
  readonly onRestart: () => void;
  readonly onRetryWave: () => void;
  readonly onReturnToTitle: () => void;
  readonly onReturnToLauncher: () => void;
  readonly onToggleMute: () => void;
  readonly onCloseShrine: () => void;
  readonly onBuyShrineUpgrade: (id: ShrineUpgradeId) => void;
  readonly onEquipMelee: (id: MeleeWeaponId) => void;
  readonly onEquipRune: (id: ShieldRuneId) => void;
  readonly onSelectWeaponWheel: (id: WeaponId) => void;
  readonly onChangeSlider: (key: DifficultySliderKey, delta: number) => void;
  readonly onApplyDifficultyPreset: (preset: DifficultyPresetId) => void;
}

export interface HudMenuNavInput {
  readonly up: boolean;
  readonly down: boolean;
  readonly left: boolean;
  readonly right: boolean;
  readonly confirm: boolean;
  readonly cancel: boolean;
  readonly tabLeft?: boolean;
  readonly tabRight?: boolean;
}

export interface HellbreakerLoadingState {
  readonly active: boolean;
  /** Progress ratio in `[0, 1]`. */
  readonly progress: number;
  /** Uppercase stage headline (e.g. `"STREAMING 3D MODELS"`). */
  readonly stageLabel: string;
  /** Secondary detail text (e.g. `"Loading core siege models (8/15)..."`). */
  readonly detailLabel: string;
}

export interface HellbreakerHudRenderState {
  readonly snapshot: SimSnapshot;
  readonly inputMode: InputMode;
  readonly records: HellbreakerRecords;
  readonly pointerLocked: boolean;
  readonly muted: boolean;
  readonly waveBannerText: string | null;
  readonly waveBannerTimer: number;
  readonly toastText: string | null;
  readonly weaponWheelHovered: WeaponId | null;
  readonly recentEvents?: readonly SimEvent[];
  readonly loadingState?: HellbreakerLoadingState | null;
}

export interface HellbreakerDebugState extends Record<string, unknown> {
  readonly mode: GameMode;
  readonly simMode: SimulationMode;
  readonly biomeMood: BiomeMood;
  readonly activeZone: SiegeZoneId;
  readonly zoneGate1Open: boolean;
  readonly zoneGate2Open: boolean;
  readonly inputMode: InputMode;
  readonly frozen: boolean;
  readonly worldRevision: number;
  readonly wave: number;
  readonly totalWaves: number;
  readonly enemiesRemaining: number;
  readonly enemiesKilled: number;
  readonly parriesCount: number;
  readonly gloryStrikesCount: number;
  readonly score: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly armor: number;
  readonly maxArmor: number;
  readonly shells: number;
  readonly equippedWeapon: WeaponId;
  readonly equippedMelee: MeleeWeaponId;
  readonly equippedRune: ShieldRuneId;
  readonly shieldState: ShieldState;
  readonly shieldHp: number;
  readonly meleeCharges: number;
  readonly gold: number;
  readonly rubies: number;
  readonly wraithstones: number;
  readonly lifeSigils: number;
  readonly bossActive: boolean;
  readonly bossHp: number;
  readonly bossStagger: number;
  readonly weaponWheelOpen: boolean;
  readonly shrineAvailable: boolean;
  readonly atlanActive: boolean;
  readonly playerPos: Vec3;
  readonly playerYaw: number;
  readonly playerPitch: number;
  readonly activeLights: number;
  readonly modelsLoaded: number;
  readonly totalModels: number;
  readonly loading: boolean;
  readonly loadingProgress: number;
  readonly modelsReady: boolean;
  readonly coldLoadMs: number | null;
  readonly riggedEnemies: number;
  readonly dioramaAnimated: boolean;
  readonly drawCalls: number;
  readonly activeTriangles: number;
  readonly lastFrameMainThreadMs: number;
  readonly decodedTextureMB: number;
  readonly controlsGuideOpen: boolean;
  readonly slidersPanelOpen: boolean;
  readonly pointerLocked: boolean;
  readonly muted: boolean;
}
