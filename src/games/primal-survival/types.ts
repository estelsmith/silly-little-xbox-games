export type PrimalModelId =
  | "dodo"
  | "dilophosaur"
  | "parasaur"
  | "trike"
  | "raptor"
  | "trex"
  | "pteranodon"
  | "stego"
  | "anky"
  | "carno"
  | "megalodon"
  | "alien-obelisk"
  | "supply-beacon"
  | "campfire"
  | "thatch-hut"
  | "wood-shelter"
  | "storage-box"
  | "mortar-pestle"
  | "refining-forge"
  | "smithy"
  | "field-journal"
  | "palm-tree"
  | "jungle-tree"
  | "island-boulder"
  | "berry-bush"
  | "stone-pick"
  | "stone-hatchet"
  | "metal-pick"
  | "metal-hatchet"
  | "wooden-spear"
  | "wooden-club"
  | "slingshot"
  | "tranq-bow"
  | "torch-item"
  | "bola-item"
  | "metal-pike"
  | "crossbow"
  | "cooked-meat"
  | "berry-handful"
  | "survivor-hands"
  | "survivor";

export type FootstepSurface = "sand" | "dirt" | "rock" | "wood" | "water" | "swim";
export type FootstepGait = "crouch" | "walk" | "sprint" | "swim";
export type MountFootstepWeight = "light" | "heavy";

export type WeatherKind = "clear" | "rain" | "fog";
export type PlayerStatKey = "health" | "stamina" | "oxygen" | "weight" | "melee";
export type DinoStatKey = "health" | "stamina" | "weight" | "melee";
export type DinoStance = "passive" | "neutral" | "aggressive";
export type StegoPlateMode = "hardened" | "heavy" | "sharpened";
export type CameraViewMode = "first-person" | "third-person";

export type GameMode = "title" | "playing" | "paused" | "dead" | "ascended";
export type ActiveOverlay = "none" | "codex" | "whistle-wheel";
export type CodexTab = "craft" | "blueprints" | "dinos" | "island" | "container";
export type InputMode = "keyboard-mouse" | "xbox";
export type DayPhase = "dawn" | "day" | "dusk" | "night";
export type BiomeId = "south-beach" | "emerald-jungle" | "highland-ridge" | "obelisk-plateau";

export type ResourceId =
  | "thatch"
  | "wood"
  | "stone"
  | "flint"
  | "fiber"
  | "sweetberry"
  | "drowsyberry"
  | "rawMeat"
  | "cookedMeat"
  | "spoiledMeat"
  | "hide"
  | "sedative"
  | "charcoal"
  | "flintpowder"
  | "gunpowder"
  | "metalOre"
  | "metalIngot"
  | "silicaPearl"
  | "artifact";

export type ToolTierId =
  | "fists"
  | "stone-pick"
  | "metal-pick"
  | "stone-hatchet"
  | "metal-hatchet"
  | "wooden-spear"
  | "pike"
  | "wooden-club"
  | "slingshot"
  | "tranq-bow"
  | "crossbow"
  | "torch"
  | "food"
  | "bola";

type HotbarSlotRole = "pick" | "hatchet" | "spear" | "knockout" | "torch" | "food" | "bola";

export type BlueprintId =
  | "stone-pick"
  | "torch"
  | "campfire"
  | "stone-hatchet"
  | "waterskin"
  | "wooden-spear"
  | "wooden-club"
  | "bola"
  | "thatch-hut"
  | "foundation"
  | "wall"
  | "doorframe"
  | "roof"
  | "storage-box"
  | "mortar-pestle"
  | "hide-armor"
  | "slingshot"
  | "parasaur-saddle"
  | "wood-shelter"
  | "refining-forge"
  | "smithy"
  | "tranq-bow"
  | "metal-pick"
  | "metal-hatchet"
  | "pike"
  | "crossbow"
  | "flak-armor"
  | "apex-saddle";

export type CraftRecipeId =
  | BlueprintId
  | "sedative"
  | "flintpowder"
  | "gunpowder"
  | "tranq-arrows"
  | "cook-meat"
  | "smelt-ingot"
  | "dino-saddle";

export type DinoSpeciesId =
  | "dodo"
  | "parasaur"
  | "dilophosaur"
  | "trike"
  | "raptor"
  | "trex"
  | "pteranodon"
  | "stego"
  | "anky"
  | "carno"
  | "megalodon";

type DinoDiet = "herbivore" | "carnivore";
export type DinoAiState =
  | "idle"
  | "wander"
  | "flee"
  | "chase"
  | "attack"
  | "unconscious"
  | "follow"
  | "stay"
  | "mounted"
  | "dead";

export type WhistleOrder = "follow" | "stay" | "attack-target" | "move-to";
export type WhistleWheelOption =
  | "follow"
  | "stay"
  | "attack-target"
  | "move-to"
  | "stance-passive"
  | "stance-neutral"
  | "stance-aggressive";

export type ResourceNodeKind =
  "palm-tree" | "boulder" | "berry-bush" | "beach-stone" | "metal-node" | "silica-pearl";

export type StructureTier = "thatch" | "wood" | "stone";
export type StructureKind =
  | "campfire"
  | "thatch-hut"
  | "storage-box"
  | "wood-shelter"
  | "mortar-pestle"
  | "refining-forge"
  | "smithy"
  | "foundation"
  | "wall"
  | "doorframe"
  | "roof";

export type BeaconTier = "white" | "green" | "blue" | "gold";
export type ProjectileKind = "spear" | "stone" | "tranq-arrow" | "venom" | "bola";

export interface Vec3State {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface HotbarSlotSnapshot {
  readonly index: number;
  readonly role: HotbarSlotRole;
  readonly itemId: ToolTierId;
  readonly label: string;
  readonly unlocked: boolean;
  readonly count: number | null;
  readonly durability: number | null;
}

interface PlayerSnapshot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly onGround: boolean;
  readonly inWater: boolean;
  readonly sheltered: boolean;
  readonly nearFire: boolean;
  readonly sprinting: boolean;
  readonly hp: number;
  readonly maxHp: number;
  readonly stamina: number;
  readonly maxStamina: number;
  readonly food: number;
  readonly maxFood: number;
  readonly water: number;
  readonly maxWater: number;
  readonly oxygen: number;
  readonly maxOxygen: number;
  readonly underwater: boolean;
  readonly torpor: number;
  readonly maxTorpor: number;
  readonly isUnconscious: boolean;
  readonly crouching: boolean;
  readonly isOverweight: boolean;
  readonly hasHomeShelter: boolean;
  readonly temperatureC: number;
  readonly isCold: boolean;
  readonly venomTimer: number;
  readonly level: number;
  readonly xp: number;
  readonly xpToNext: number;
  readonly blueprintPoints: number;
  readonly hasHideArmor: boolean;
  readonly hasFlakArmor: boolean;
  readonly hasParasaurSaddle: boolean;
  readonly hasApexSaddle: boolean;
  readonly hasPick: boolean;
  readonly hasMetalPick: boolean;
  readonly hasHatchet: boolean;
  readonly hasMetalHatchet: boolean;
  readonly hasPike: boolean;
  readonly hasTorch: boolean;
  readonly hasClub: boolean;
  readonly hasSlingshot: boolean;
  readonly hasTranqBow: boolean;
  readonly hasCrossbow: boolean;
  readonly selectedSlot: number;
  readonly mountedDinoId: string | null;
  readonly swingProgress: number;
  readonly awakeningProgress: number;
  readonly hurtFlash: number;
  readonly placementKind: StructureKind | null;
  readonly placementPos: Vec3State | null;
  readonly placementValid: boolean;
  readonly placementSnapped: boolean;
  readonly placementTier: StructureTier;
  readonly statPoints: number;
  readonly statLevels: Readonly<Record<PlayerStatKey, number>>;
  readonly weight: number;
  readonly maxWeight: number;
  readonly isEncumbered: boolean;
  readonly isHot: boolean;
  readonly isInjured: boolean;
  readonly hasWaterskin: boolean;
  readonly waterskinCharges: number;
  readonly hasBola: boolean;
  readonly bolaCount: number;
  readonly placementYawOffset: number;
  readonly cameraView: CameraViewMode;
  readonly xpBoostTimer: number;
  readonly rawMeatSpoilTimer: number;
  readonly cookedMeatSpoilTimer: number;
}

export interface DinoSnapshot {
  readonly id: string;
  readonly species: DinoSpeciesId;
  readonly name: string;
  readonly level: number;
  readonly diet: DinoDiet;
  readonly colorVariant: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly speed: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly torpor: number;
  readonly maxTorpor: number;
  readonly stamina: number;
  readonly maxStamina: number;
  readonly tameProgress: number;
  readonly tamed: boolean;
  readonly saddled: boolean;
  readonly rideable: boolean;
  readonly aiState: DinoAiState;
  readonly whistleOrder: WhistleOrder;
  readonly attackTimer: number;
  readonly roarPulse: number;
  readonly feedCooldown: number;
  readonly stance: DinoStance;
  readonly tameEffectiveness: number;
  readonly hungerProgress: number;
  readonly bolaTimer: number;
  readonly carcassRemaining: number;
  readonly isBoss: boolean;
  readonly xp: number;
  readonly xpToNext: number;
  readonly statPoints: number;
  readonly statLevels: Readonly<Record<DinoStatKey, number>>;
  readonly weight: number;
  readonly maxWeight: number;
  readonly saddleArmor: number;
  readonly passiveTameable: boolean;
  readonly flying: boolean;
  readonly aquatic: boolean;
  readonly plateMode: StegoPlateMode;
  readonly bleedTimer: number;
  readonly inventory: Readonly<Partial<Record<ResourceId, number>>>;
}

export interface ResourceNodeSnapshot {
  readonly id: string;
  readonly kind: ResourceNodeKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly depleted: boolean;
  readonly hitShake: number;
}

export interface StructureSnapshot {
  readonly id: string;
  readonly kind: StructureKind;
  readonly tier: StructureTier;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly lit: boolean;
  readonly doorOpen: boolean;
  readonly fuelSeconds: number;
  readonly maxFuelSeconds: number;
  readonly hasContainer: boolean;
  readonly inventory: Readonly<Partial<Record<ResourceId, number>>>;
  readonly processProgress: number;
}

export interface SupplyBeaconSnapshot {
  readonly id: string;
  readonly tier: BeaconTier;
  readonly x: number;
  readonly z: number;
  readonly groundY: number;
  readonly currentY: number;
  readonly landed: boolean;
  readonly looted: boolean;
}

export interface ProjectileSnapshot {
  readonly id: string;
  readonly kind: ProjectileKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
}

export interface DroppedSpearSnapshot {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
}

export interface FieldJournalSnapshot {
  readonly id: string;
  readonly title: string;
  readonly author: string;
  readonly excerpt: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly discovered: boolean;
}

export interface ActiveJournalBannerSnapshot {
  readonly id: string;
  readonly title: string;
  readonly author: string;
  readonly excerpt: string;
  readonly remaining: number;
}

export interface ActiveContainerSnapshot {
  readonly id: string;
  readonly kind: "structure" | "dino";
  readonly title: string;
  readonly subtitle: string;
  readonly structureKind: StructureKind | null;
  readonly dinoId: string | null;
  readonly lit: boolean;
  readonly canToggleLit: boolean;
  readonly fuelSeconds: number;
  readonly maxFuelSeconds: number;
  readonly processProgress: number;
  readonly weight: number;
  readonly maxWeight: number;
  readonly inventory: Readonly<Partial<Record<ResourceId, number>>>;
}

export interface ArtifactCaveSnapshot {
  readonly entranceX: number;
  readonly entranceZ: number;
  readonly pedestalX: number;
  readonly pedestalY: number;
  readonly pedestalZ: number;
  readonly artifactReady: boolean;
  readonly respawnRemaining: number;
}

interface DeathBeaconSnapshot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly active: boolean;
  readonly remainingSeconds: number;
}

/** Device-neutral action named by a prompt hint; the HUD maps it to the active device's glyph. */
export type PromptAction =
  "place" | "rotate" | "cycle-tier" | "cancel" | "interact" | "mount-or-sedative" | "demolish-hold";

export interface PromptHint {
  readonly action: PromptAction;
  readonly label: string;
}

export interface ContextPromptSnapshot {
  readonly kind:
    | "none"
    | "forage-bush"
    | "pickup-stone"
    | "pickup-spear"
    | "drink-water"
    | "campfire"
    | "tame-dino"
    | "passive-tame"
    | "mount-dino"
    | "supply-beacon"
    | "obelisk"
    | "death-beacon"
    | "placement"
    | "harvest-carcass"
    | "storage-box"
    | "station"
    | "door"
    | "field-journal"
    | "artifact-pedestal"
    | "demolish-structure"
    | "summon-guardian"
    | "drink-waterskin";
  readonly title: string;
  readonly primaryLabel: string;
  readonly secondaryLabel: string | null;
  readonly targetId: string | null;
  /** When present, the HUD renders these (one glyph per action) instead of the two labels. */
  readonly hints?: readonly PromptHint[];
  /** `0..1` progress of a hold action such as demolishing; absent when nothing is held. */
  readonly holdProgress?: number;
}

interface MilestoneSnapshot {
  readonly survivedBuilt: boolean;
  readonly masteredBeasts: boolean;
  readonly artifactsCollected: number;
  readonly artifactsRequired: number;
}

export interface ToastSnapshot {
  readonly text: string;
  readonly tone: "info" | "gain" | "warn" | "tame" | "level";
  readonly remaining: number;
}

export interface HarvestFeedItem {
  readonly id: number;
  readonly text: string;
  readonly color: string;
  readonly remaining: number;
}

interface BossEncounterSnapshot {
  readonly active: boolean;
  readonly guardianDinoId: string | null;
  readonly name: string;
  readonly hp: number;
  readonly maxHp: number;
  readonly defeated: boolean;
}

export interface PrimalSnapshot {
  readonly worldRevision: number;
  readonly mode: GameMode;
  readonly activeOverlay: ActiveOverlay;
  readonly codexTab: CodexTab;
  readonly codexSelection: number;
  readonly day: number;
  readonly timeMinutes: number;
  readonly dayPhase: DayPhase;
  readonly biome: BiomeId;
  readonly player: PlayerSnapshot;
  readonly resources: Readonly<Record<ResourceId, number>>;
  readonly hotbar: readonly HotbarSlotSnapshot[];
  readonly unlockedBlueprints: readonly BlueprintId[];
  readonly dinos: readonly DinoSnapshot[];
  readonly focusedDinoId: string | null;
  readonly nodes: readonly ResourceNodeSnapshot[];
  readonly structures: readonly StructureSnapshot[];
  readonly beacons: readonly SupplyBeaconSnapshot[];
  readonly projectiles: readonly ProjectileSnapshot[];
  readonly droppedSpears: readonly DroppedSpearSnapshot[];
  readonly deathBeacon: DeathBeaconSnapshot;
  readonly prompt: ContextPromptSnapshot;
  readonly milestones: MilestoneSnapshot;
  readonly whistleMode: WhistleOrder;
  readonly whistleWheelSelection: WhistleWheelOption;
  readonly whistleMoveTarget: Vec3State | null;
  readonly activeContainer: ActiveContainerSnapshot | null;
  readonly fieldJournals: readonly FieldJournalSnapshot[];
  readonly activeJournalBanner: ActiveJournalBannerSnapshot | null;
  readonly artifactCave: ArtifactCaveSnapshot;
  readonly toast: ToastSnapshot | null;
  readonly stats: {
    readonly dinosTamed: number;
    readonly dinosDefeated: number;
    readonly structuresBuilt: number;
    readonly beaconsLooted: number;
    readonly deaths: number;
    readonly totalScore: number;
    readonly rank: "S" | "A" | "B" | "C";
  };
  readonly sandboxContinued: boolean;
  readonly inCombat: boolean;
  readonly nearObelisk: boolean;
  readonly hasSavedRun: boolean;
  readonly weather: WeatherKind;
  readonly harvestFeed: readonly HarvestFeedItem[];
  readonly boss: BossEncounterSnapshot;
}

/**
 * Per-frame input handed to `PrimalSimulation.step(dt, input)`.
 * - `moveX`: `-1` left / `A`, `+1` right / `D`
 * - `moveY`: `-1` forward / `W` / stick-up, `+1` backward / `S` / stick-down (matches `SharedInput`)
 * - `lookYawDelta`: positive turns right (increases yaw; `yaw = 0` faces `+Z`)
 * - `lookPitchDelta`: positive looks upward (`pitch ∈ [-1.18, 1.22]`)
 */
export interface SimInputFrame {
  readonly moveX: number;
  readonly moveY: number;
  readonly lookYawDelta: number;
  readonly lookPitchDelta: number;
  readonly sprint: boolean;
  readonly jumpPressed: boolean;
  readonly primaryHeld: boolean;
  readonly primaryPressed: boolean;
  readonly secondaryHeld: boolean;
  readonly secondaryPressed: boolean;
  readonly interactPressed: boolean;
  readonly mountOrSedativePressed: boolean;
  readonly hotbarDelta: number;
  readonly whistlePressed: boolean;
  readonly rotatePlacementDelta?: number;
  /** Legacy edge press; kept for callers, never demolishes on its own. */
  readonly demolishPressed?: boolean;
  /** Y / Q held down: demolishing needs a continuous 0.8 s hold on the same structure. */
  readonly demolishHeld?: boolean;
  readonly toggleCameraPressed?: boolean;
  readonly crouchPressed?: boolean;
  readonly jumpHeld?: boolean;
  readonly diveHeld?: boolean;
  readonly specialPressed?: boolean;
  readonly openContainerPressed?: boolean;
  readonly cyclePlacementTierPressed?: boolean;
  readonly aimDrawProgress?: number;
}

/** World position of the exact entity that raised an event (never "nearest of that species"). */
interface EventOrigin {
  readonly dinoId?: string;
  readonly worldX?: number;
  readonly worldY?: number;
  readonly worldZ?: number;
}

export type DinoVocalCue = "idle" | "aggro" | "attack" | "hurt";

export type SimEvent =
  | { readonly type: "harvest-hit"; readonly kind: ResourceNodeKind; readonly depleted: boolean }
  | { readonly type: "punch-bruise" }
  | { readonly type: "weapon-swing"; readonly tool: ToolTierId }
  | { readonly type: "projectile-fire"; readonly kind: ProjectileKind }
  | {
      readonly type: "dino-hit";
      readonly species: DinoSpeciesId;
      readonly torporHit: boolean;
      readonly amount?: number;
      readonly torporAmount?: number;
      readonly worldX?: number;
      readonly worldY?: number;
      readonly worldZ?: number;
    }
  | ({ readonly type: "dino-ko"; readonly species: DinoSpeciesId } & EventOrigin)
  | { readonly type: "dino-feed"; readonly sedative: boolean }
  | { readonly type: "dino-tamed"; readonly species: DinoSpeciesId }
  | { readonly type: "dino-unclaimed"; readonly species: DinoSpeciesId }
  | ({
      readonly type: "dino-roar";
      readonly species: DinoSpeciesId;
      readonly intense: boolean;
    } & EventOrigin)
  /** Wild/tamed creature call. The simulation rate-limits it per dinosaur and globally. */
  | ({
      readonly type: "dino-vocal";
      readonly species: DinoSpeciesId;
      readonly cue: DinoVocalCue;
    } & EventOrigin)
  /** Footfall of a non-mounted dinosaur near the player. */
  | ({
      readonly type: "dino-footstep";
      readonly species: DinoSpeciesId;
      readonly weight: MountFootstepWeight;
    } & EventOrigin)
  /** The player's mount attacked (hit or miss). Replaces `dino-roar { intense: false }` for this. */
  | {
      readonly type: "mount-attack";
      readonly species: DinoSpeciesId;
      readonly hit: boolean;
    }
  | { readonly type: "structure-demolish"; readonly kind: StructureKind }
  | { readonly type: "player-land"; readonly hard: boolean }
  | { readonly type: "dino-mount"; readonly mounted: boolean; readonly species: DinoSpeciesId }
  | { readonly type: "player-hurt"; readonly venom: boolean }
  | { readonly type: "player-death" }
  | { readonly type: "drink-water" }
  | { readonly type: "eat-food" }
  | { readonly type: "craft-item"; readonly recipe: CraftRecipeId }
  | { readonly type: "place-structure"; readonly kind: StructureKind }
  | { readonly type: "level-up"; readonly level: number }
  | { readonly type: "whistle"; readonly order: WhistleOrder }
  | { readonly type: "beacon-descend"; readonly tier: BeaconTier }
  | ({
      readonly type: "beacon-loot";
      readonly source?: "beacon" | "death-cache" | "cave";
    } & EventOrigin)
  | { readonly type: "ascension" }
  | ({
      readonly type: "carcass-harvest";
      readonly species: DinoSpeciesId;
      readonly depleted: boolean;
    } & EventOrigin)
  | ({ readonly type: "bola-trap"; readonly species: DinoSpeciesId } & EventOrigin)
  | ({
      readonly type: "dino-died";
      readonly species: DinoSpeciesId;
      readonly tamed: boolean;
      readonly name: string;
    } & EventOrigin)
  | { readonly type: "boss-summon"; readonly name: string }
  | { readonly type: "boss-defeated"; readonly name: string }
  | { readonly type: "fall-damage"; readonly amount: number }
  | {
      readonly type: "footstep";
      readonly surface: FootstepSurface;
      readonly mounted: boolean;
      readonly gait?: FootstepGait;
      readonly mountWeight?: MountFootstepWeight;
    }
  | { readonly type: "bow-draw" }
  | { readonly type: "spear-break" }
  | { readonly type: "torch-ignite" }
  | { readonly type: "water-submerge"; readonly submerged: boolean }
  | { readonly type: "field-journal"; readonly journalId: string; readonly title: string }
  | { readonly type: "day-phase-change"; readonly phase: DayPhase }
  | { readonly type: "status-shiver" }
  | { readonly type: "dino-passive-feed"; readonly species: DinoSpeciesId }
  | { readonly type: "stego-plate-swap"; readonly mode: StegoPlateMode }
  | { readonly type: "door-toggle"; readonly open: boolean };

export interface HudActions {
  readonly onStartNew: () => void;
  readonly onContinueSave: () => void;
  readonly onResume: () => void;
  readonly onResetRun: () => void;
  readonly onReturnToLauncher: () => void;
  readonly onSelectCodexTab: (tab: CodexTab) => void;
  readonly onSelectCodexItem: (index: number) => void;
  readonly onUnlockBlueprint: (blueprint: BlueprintId) => void;
  readonly onCraftRecipe: (recipe: CraftRecipeId) => void;
  readonly onCommandDino: (dinoId: string, order: WhistleOrder) => void;
  readonly onCloseCodex: () => void;
  readonly onRespawn: () => void;
  readonly onContinueSandbox: () => void;
  readonly onSelectHotbarSlot: (index: number) => void;
  readonly onAllocateStat: (stat: PlayerStatKey) => void;
  readonly onSetDinoStance: (dinoId: string, stance: DinoStance) => void;
  readonly onToggleAudioMute: () => void;
  readonly onTransferItem: (containerId: string, resource: ResourceId, delta: number) => void;
  readonly onToggleContainerPower: (containerId: string) => void;
  readonly onAllocateDinoStat: (dinoId: string, stat: DinoStatKey) => void;
  readonly onSelectWhistleOption: (option: WhistleWheelOption) => void;
  readonly onCloseWhistleWheel: () => void;
  readonly onRepairActiveTool: () => void;
  readonly onDropResource: (resource: ResourceId, qty: number) => void;
  readonly onOpenDinoInventory: (dinoId: string) => void;
  readonly onUnclaimDino: (dinoId: string) => void;
}

export interface BlueprintSpec {
  readonly id: BlueprintId;
  readonly label: string;
  readonly description: string;
  readonly minLevel: number;
  readonly bpCost: number;
}

export interface CraftRecipeSpec {
  readonly id: CraftRecipeId;
  readonly label: string;
  readonly description: string;
  readonly requiresBlueprint: BlueprintId | null;
  readonly requiresCampfire?: boolean;
  readonly requiresStation?: "campfire" | "mortar-pestle" | "refining-forge" | "smithy";
  readonly costs: Readonly<Partial<Record<ResourceId, number>>>;
  readonly category: "tool" | "structure" | "gear" | "consumable";
}

export interface DinoSpeciesSpec {
  readonly id: DinoSpeciesId;
  readonly label: string;
  readonly diet: DinoDiet;
  readonly rideable: boolean;
  readonly saddleType: "none" | "parasaur" | "apex";
  readonly temperament: "docile" | "skittish" | "defensive" | "aggressive";
  readonly baseHp: number;
  readonly baseTorpor: number;
  readonly baseStamina: number;
  readonly walkSpeed: number;
  readonly runSpeed: number;
  readonly attackDamage: number;
  readonly attackRange: number;
  readonly attackCooldown: number;
  readonly aggroRange: number;
  readonly radius: number;
  readonly height: number;
  readonly cameraDistance: number;
  readonly torporDecayPerSec: number;
  readonly tamePerFeed: number;
  readonly xpOnKill: number;
  readonly xpOnTame: number;
  readonly specialLabel: string | null;
  readonly rangedSpit?: boolean;
  readonly flying?: boolean;
  readonly aquatic?: boolean;
  readonly passiveTameable?: boolean;
  readonly metalWeightMult?: number;
}

export interface ResourceNodeSpec {
  readonly id: string;
  readonly kind: ResourceNodeKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  readonly maxHp: number;
}

export interface DinoSpawnSpec {
  readonly id: string;
  readonly species: DinoSpeciesId;
  readonly name: string;
  readonly level: number;
  readonly colorVariant: number;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
}

export interface SupplyBeaconPadSpec {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly tier: BeaconTier;
}
