export type ArkModelId =
  | "dodo"
  | "dilophosaur"
  | "parasaur"
  | "trike"
  | "raptor"
  | "trex"
  | "alien-obelisk"
  | "supply-beacon"
  | "campfire"
  | "thatch-hut"
  | "palm-tree"
  | "jungle-tree"
  | "island-boulder"
  | "berry-bush"
  | "storage-box"
  | "stone-pick"
  | "stone-hatchet"
  | "wooden-spear"
  | "wooden-club"
  | "slingshot"
  | "tranq-bow"
  | "torch-item"
  | "bola-item";

export type WeatherKind = "clear" | "rain" | "fog";
export type PlayerStatKey = "health" | "stamina" | "weight" | "melee";
export type DinoStance = "passive" | "neutral" | "aggressive";
export type CameraViewMode = "first-person" | "third-person";

export type GameMode = "title" | "playing" | "paused" | "dead" | "ascended";
export type ActiveOverlay = "none" | "implant";
export type ImplantTab = "craft" | "engrams" | "dinos" | "island";
export type InputMode = "keyboard-mouse" | "xbox";
export type DayPhase = "dawn" | "day" | "dusk" | "night";
export type BiomeId = "south-beach" | "emerald-jungle" | "highland-ridge" | "obelisk-plateau";

export type ResourceId =
  | "thatch"
  | "wood"
  | "stone"
  | "flint"
  | "fiber"
  | "mejoberry"
  | "narcoberry"
  | "rawMeat"
  | "cookedMeat"
  | "hide"
  | "narcotic"
  | "artifact";

export type ToolTierId =
  | "fists"
  | "stone-pick"
  | "stone-hatchet"
  | "wooden-spear"
  | "wooden-club"
  | "slingshot"
  | "tranq-bow"
  | "torch"
  | "food"
  | "bola";

type HotbarSlotRole = "pick" | "hatchet" | "spear" | "knockout" | "torch" | "food" | "bola";

export type EngramId =
  | "stone-pick"
  | "torch"
  | "campfire"
  | "stone-hatchet"
  | "waterskin"
  | "wooden-spear"
  | "wooden-club"
  | "bola"
  | "thatch-hut"
  | "storage-box"
  | "hide-armor"
  | "slingshot"
  | "parasaur-saddle"
  | "wood-shelter"
  | "tranq-bow"
  | "apex-saddle";

export type CraftRecipeId = EngramId | "narcotic" | "tranq-arrows" | "cook-meat";

export type DinoSpeciesId = "dodo" | "parasaur" | "dilophosaur" | "trike" | "raptor" | "trex";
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
export type WhistleOrder = "follow" | "stay";

export type ResourceNodeKind = "palm-tree" | "boulder" | "berry-bush" | "beach-stone";
export type StructureKind = "campfire" | "thatch-hut" | "storage-box" | "wood-shelter";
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
  readonly temperatureC: number;
  readonly isCold: boolean;
  readonly venomTimer: number;
  readonly level: number;
  readonly xp: number;
  readonly xpToNext: number;
  readonly engramPoints: number;
  readonly hasHideArmor: boolean;
  readonly hasParasaurSaddle: boolean;
  readonly hasApexSaddle: boolean;
  readonly hasPick: boolean;
  readonly hasHatchet: boolean;
  readonly hasTorch: boolean;
  readonly hasClub: boolean;
  readonly hasSlingshot: boolean;
  readonly hasTranqBow: boolean;
  readonly selectedSlot: number;
  readonly mountedDinoId: string | null;
  readonly swingProgress: number;
  readonly awakeningProgress: number;
  readonly hurtFlash: number;
  readonly placementKind: StructureKind | null;
  readonly placementPos: Vec3State | null;
  readonly placementValid: boolean;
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
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly lit: boolean;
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

interface DeathBeaconSnapshot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly active: boolean;
}

export interface ContextPromptSnapshot {
  readonly kind:
    | "none"
    | "forage-bush"
    | "pickup-stone"
    | "drink-water"
    | "campfire"
    | "tame-dino"
    | "mount-dino"
    | "supply-beacon"
    | "obelisk"
    | "death-beacon"
    | "placement"
    | "harvest-carcass"
    | "storage-box"
    | "demolish-structure"
    | "summon-guardian"
    | "drink-waterskin";
  readonly title: string;
  readonly primaryLabel: string;
  readonly secondaryLabel: string | null;
  readonly targetId: string | null;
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

export interface ArkSnapshot {
  readonly worldRevision: number;
  readonly mode: GameMode;
  readonly activeOverlay: ActiveOverlay;
  readonly implantTab: ImplantTab;
  readonly implantSelection: number;
  readonly day: number;
  readonly timeMinutes: number;
  readonly dayPhase: DayPhase;
  readonly biome: BiomeId;
  readonly player: PlayerSnapshot;
  readonly resources: Readonly<Record<ResourceId, number>>;
  readonly hotbar: readonly HotbarSlotSnapshot[];
  readonly unlockedEngrams: readonly EngramId[];
  readonly dinos: readonly DinoSnapshot[];
  readonly focusedDinoId: string | null;
  readonly nodes: readonly ResourceNodeSnapshot[];
  readonly structures: readonly StructureSnapshot[];
  readonly beacons: readonly SupplyBeaconSnapshot[];
  readonly projectiles: readonly ProjectileSnapshot[];
  readonly deathBeacon: DeathBeaconSnapshot;
  readonly prompt: ContextPromptSnapshot;
  readonly milestones: MilestoneSnapshot;
  readonly whistleMode: WhistleOrder;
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
 * Per-frame input handed to `ArkSimulation.step(dt, input)`.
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
  readonly mountOrNarcoticPressed: boolean;
  readonly hotbarDelta: number;
  readonly whistlePressed: boolean;
  readonly rotatePlacementDelta?: number;
  readonly demolishPressed?: boolean;
  readonly toggleCameraPressed?: boolean;
}

export type SimEvent =
  | { readonly type: "harvest-hit"; readonly kind: ResourceNodeKind; readonly depleted: boolean }
  | { readonly type: "punch-bruise" }
  | { readonly type: "weapon-swing"; readonly tool: ToolTierId }
  | { readonly type: "projectile-fire"; readonly kind: ProjectileKind }
  | { readonly type: "dino-hit"; readonly species: DinoSpeciesId; readonly torporHit: boolean }
  | { readonly type: "dino-ko"; readonly species: DinoSpeciesId }
  | { readonly type: "dino-feed"; readonly narcotic: boolean }
  | { readonly type: "dino-tamed"; readonly species: DinoSpeciesId }
  | { readonly type: "dino-roar"; readonly species: DinoSpeciesId; readonly intense: boolean }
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
  | { readonly type: "beacon-loot" }
  | { readonly type: "ascension" }
  | {
      readonly type: "carcass-harvest";
      readonly species: DinoSpeciesId;
      readonly depleted: boolean;
    }
  | { readonly type: "bola-trap"; readonly species: DinoSpeciesId }
  | {
      readonly type: "dino-died";
      readonly species: DinoSpeciesId;
      readonly tamed: boolean;
      readonly name: string;
    }
  | { readonly type: "boss-summon"; readonly name: string }
  | { readonly type: "boss-defeated"; readonly name: string }
  | { readonly type: "fall-damage"; readonly amount: number }
  | {
      readonly type: "footstep";
      readonly surface: "sand" | "dirt" | "water";
      readonly mounted: boolean;
    };

export interface HudActions {
  readonly onStartNew: () => void;
  readonly onContinueSave: () => void;
  readonly onResume: () => void;
  readonly onResetRun: () => void;
  readonly onReturnToLauncher: () => void;
  readonly onSelectImplantTab: (tab: ImplantTab) => void;
  readonly onSelectImplantItem: (index: number) => void;
  readonly onUnlockEngram: (engram: EngramId) => void;
  readonly onCraftRecipe: (recipe: CraftRecipeId) => void;
  readonly onCommandDino: (dinoId: string, order: WhistleOrder) => void;
  readonly onCloseImplant: () => void;
  readonly onRespawn: () => void;
  readonly onContinueSandbox: () => void;
  readonly onSelectHotbarSlot: (index: number) => void;
  readonly onAllocateStat: (stat: PlayerStatKey) => void;
  readonly onSetDinoStance: (dinoId: string, stance: DinoStance) => void;
  readonly onToggleAudioMute: () => void;
}

export interface EngramSpec {
  readonly id: EngramId;
  readonly label: string;
  readonly description: string;
  readonly minLevel: number;
  readonly epCost: number;
}

export interface CraftRecipeSpec {
  readonly id: CraftRecipeId;
  readonly label: string;
  readonly description: string;
  readonly requiresEngram: EngramId | null;
  readonly requiresCampfire?: boolean;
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
