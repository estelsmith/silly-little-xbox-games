export type GameMode = "title" | "playing" | "paused" | "day-summary";

export type ActiveOverlay = "none" | "phone" | "shop" | "mixing" | "packaging" | "dialogue" | "atm";

export type PhoneTab = "messages" | "products" | "map" | "empire";

export type DayPhase = "morning" | "afternoon" | "dusk" | "night";

export type TimeWindowId = "morning" | "afternoon" | "evening" | "late-night";

export type BaseStrainId = "og-kush" | "sour-diesel" | "green-crack" | "granddaddy-purple";

export type IngredientId =
  "cuke" | "donut" | "banana" | "energy-drink" | "mouth-wash" | "chili" | "battery" | "turbo-pill";

export type EffectId =
  | "calming"
  | "refreshing"
  | "energizing"
  | "sedating"
  | "calorie-dense"
  | "gingeritis"
  | "anti-gravity"
  | "balding"
  | "spicy"
  | "bright-eyed"
  | "glowing"
  | "cyclopean"
  | "explosive";

export type RankId =
  "street-rat-1" | "street-rat-2" | "street-rat-3" | "hoodlum" | "peddler" | "hustler" | "kingpin";

export type ItemCategory =
  "tool" | "soil" | "seed" | "ingredient" | "packaging" | "bud" | "packaged" | "skateboard";

export interface InventoryItem {
  readonly id: string;
  readonly category: ItemCategory;
  readonly name: string;
  readonly shortLabel: string;
  readonly quantity: number;
  readonly colorHex: string;
  readonly strainId?: string;
  readonly baseStrainId?: BaseStrainId;
  readonly ingredientId?: IngredientId;
  readonly packageType?: "baggie" | "jar";
  readonly unitsPerPack?: number;
}

export interface StrainDefinition {
  readonly id: string;
  readonly name: string;
  readonly baseStrainId: BaseStrainId;
  readonly effects: readonly EffectId[];
  readonly ingredientsUsed: readonly IngredientId[];
  readonly fairPrice: number;
  readonly askingPrice: number;
  readonly listed: boolean;
  readonly colorHex: string;
  readonly discoveredDay: number;
}

export type GrowStage = "empty" | "soiled" | "seedling" | "sprout" | "vegetative" | "mature";

export interface GrowPotState {
  readonly id: string;
  readonly location: "motel" | "sweatshop";
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly unlocked: boolean;
  readonly stage: GrowStage;
  readonly baseStrainId: BaseStrainId | null;
  readonly growthProgress: number;
  readonly waterLevel: number;
  readonly soilUsesLeft: number;
}

type MessageThreadKind = "customer" | "supplier" | "uncle";

export interface DealOffer {
  readonly id: string;
  readonly customerId: string;
  readonly strainId: string;
  readonly strainName: string;
  readonly quantity: number;
  readonly offeredPrice: number;
  readonly counterPrice: number;
  readonly counterQuantity: number;
  readonly windowId: TimeWindowId;
  readonly status: "pending" | "accepted" | "completed" | "declined" | "expired";
  readonly meetupSpotId: string;
  readonly meetupX: number;
  readonly meetupZ: number;
  readonly createdMinute: number;
}

export interface PhoneMessage {
  readonly id: string;
  readonly threadId: string;
  readonly senderName: string;
  readonly threadKind: MessageThreadKind;
  readonly text: string;
  readonly highlightAmount?: number;
  readonly offerId?: string;
  readonly unread: boolean;
  readonly timestampLabel: string;
}

export interface DeadDropState {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly pendingSeeds: Readonly<Partial<Record<BaseStrainId, number>>>;
  readonly readyInSec: number;
  readonly hasLoot: boolean;
}

export interface CustomerAppearance {
  readonly skinHex: string;
  readonly shirtHex: string;
  readonly pantsHex: string;
  readonly hairHex: string;
  readonly hairStyle: "short" | "spiky" | "bob" | "cap" | "beanie" | "bald";
  readonly heightScale: number;
}

export interface CustomerState {
  readonly id: string;
  readonly name: string;
  readonly favoriteEffect: EffectId;
  readonly unlockRank: RankId;
  readonly unlocked: boolean;
  readonly relationship: number;
  readonly addiction: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly homeSpotId: string;
  readonly activeDealId: string | null;
  readonly waitingForDeal: boolean;
  readonly activeEffects: readonly EffectId[];
  readonly effectTimerSec: number;
  readonly walkPhase: number;
  readonly appearance: CustomerAppearance;
}

export type PoliceAlertState = "patrol" | "suspicious" | "searching" | "pursuit";

export interface PoliceOfficerState {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly waypointIndex: number;
  readonly alertState: PoliceAlertState;
  readonly awareness: number;
  readonly walkPhase: number;
  readonly flashlightOn: boolean;
}

interface PoliceCruiserState {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly waypointIndex: number;
  readonly sirenActive: boolean;
  readonly lightPhase: number;
}

type InteractTargetKind =
  | "none"
  | "grow-pot"
  | "mixing-station"
  | "packaging-station"
  | "bed"
  | "shop"
  | "atm"
  | "dead-drop"
  | "customer"
  | "sweatshop-door";

export interface InteractPrompt {
  readonly kind: InteractTargetKind;
  readonly targetId: string;
  readonly title: string;
  readonly actionLabel: string;
  readonly subLabel: string;
  readonly progress: number;
  readonly requiresHold: boolean;
  readonly canAct: boolean;
}

export interface DaySummaryReport {
  readonly dayNumber: number;
  readonly dealsCompleted: number;
  readonly cashEarned: number;
  readonly curfewBonusEarned: number;
  readonly budsHarvested: number;
  readonly strainsDiscovered: number;
  readonly xpEarned: number;
  readonly rankTitle: string;
  readonly bustedCount: number;
  readonly headline: string;
}

export interface ShopItemDef {
  readonly id: string;
  readonly name: string;
  readonly category: "hardware" | "gas-mart" | "upgrade";
  readonly price: number;
  readonly description: string;
  readonly unlockRank: RankId;
  readonly itemKey: string;
  readonly bundleQty: number;
  readonly oneTimeUpgrade?: "skateboard" | "sweatshop";
}

export interface RankDef {
  readonly id: RankId;
  readonly title: string;
  readonly minXp: number;
  readonly unlockSummary: string;
}

export interface BaseStrainDef {
  readonly id: BaseStrainId;
  readonly name: string;
  readonly shortLabel: string;
  readonly seedPrice: number;
  readonly fairPrice: number;
  readonly baseEffect: EffectId;
  readonly unlockRank: RankId;
  readonly colorHex: string;
  readonly nouns: readonly string[];
}

export interface IngredientDef {
  readonly id: IngredientId;
  readonly name: string;
  readonly shortLabel: string;
  readonly price: number;
  readonly effect: EffectId;
  readonly valueMultiplier: number;
  readonly unlockRank: RankId;
  readonly colorHex: string;
  readonly description: string;
  readonly adjectives: readonly string[];
}

export interface CustomerDef {
  readonly id: string;
  readonly name: string;
  readonly favoriteEffect: EffectId;
  readonly unlockRank: RankId;
  readonly homeSpotId: string;
  readonly appearance: CustomerAppearance;
}

export interface EffectBadge {
  readonly label: string;
  readonly colorHex: string;
  readonly icon: string;
}

export interface ColliderBox {
  readonly id: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly blocksSight: boolean;
  readonly category: "building" | "wall" | "door" | "prop" | "pillar";
}

export interface Waypoint2D {
  readonly x: number;
  readonly z: number;
}

export interface SpotDef {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw?: number;
}

export interface ZoneBounds {
  readonly id: string;
  readonly name: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly indoors: boolean;
}

export interface ScheduleOneSnapshot {
  readonly mode: GameMode;
  readonly activeOverlay: ActiveOverlay;
  readonly worldRevision: number;
  readonly day: number;
  readonly timeMinutes: number;
  readonly clockText: string;
  readonly dayPhase: DayPhase;
  readonly isCurfew: boolean;
  readonly isLateNightFreeze: boolean;
  readonly cash: number;
  readonly bank: number;
  readonly xp: number;
  readonly rankId: RankId;
  readonly rankTitle: string;
  readonly nextRankXp: number | null;
  readonly ownsSkateboard: boolean;
  readonly ridingSkateboard: boolean;
  readonly sweatshopUnlocked: boolean;
  readonly playerX: number;
  readonly playerY: number;
  readonly playerZ: number;
  readonly playerYaw: number;
  readonly playerPitch: number;
  readonly playerSpeed: number;
  readonly isCrouching: boolean;
  readonly isGrounded: boolean;
  readonly viewBobPhase: number;
  readonly viewActionTimer: number;
  readonly viewActionKind: "none" | "water" | "soil" | "trim" | "handoff";
  readonly hotbar: readonly (InventoryItem | null)[];
  readonly backpack: readonly InventoryItem[];
  readonly selectedSlot: number;
  readonly prompt: InteractPrompt | null;
  readonly pots: readonly GrowPotState[];
  readonly deadDrops: readonly DeadDropState[];
  readonly customers: readonly CustomerState[];
  readonly policeOfficers: readonly PoliceOfficerState[];
  readonly policeCruiser: PoliceCruiserState;
  readonly policeWantedLevel: number;
  readonly policeHeatTimer: number;
  readonly bodySearchProgress: number;
  readonly strains: readonly StrainDefinition[];
  readonly messages: readonly PhoneMessage[];
  readonly deals: readonly DealOffer[];
  readonly unreadMessages: number;
  readonly activeObjective: string;
  readonly toastText: string | null;
  readonly phoneTab: PhoneTab;
  readonly phoneSelectedThreadIndex: number;
  readonly phoneSelectedActionIndex: number;
  readonly phoneSelectedProductIndex: number;
  readonly phoneSupplierSeedIndex: number;
  readonly shopSelectedIndex: number;
  readonly mixingSelectedBudIndex: number;
  readonly mixingSelectedIngredientIndex: number;
  readonly mixingColumn: 0 | 1;
  readonly packagingSelectedBudIndex: number;
  readonly packagingMode: "baggie" | "jar";
  readonly dialogueCustomerId: string | null;
  readonly dialogueSelectedOption: number;
  readonly atmSelectedIndex: number;
  readonly pauseSelectedIndex: number;
  readonly titleSelectedIndex: number;
  readonly hasSaveGame: boolean;
  readonly daySummary: DaySummaryReport | null;
  readonly frozen: boolean;
  readonly debugPanelPaused: boolean;
}

export type SimEvent =
  | { readonly type: "ui-move" }
  | { readonly type: "ui-confirm" }
  | { readonly type: "ui-back" }
  | { readonly type: "phone-ping"; readonly sender: string }
  | { readonly type: "soil-pour"; readonly x: number; readonly y: number; readonly z: number }
  | { readonly type: "water-splash"; readonly x: number; readonly y: number; readonly z: number }
  | {
      readonly type: "plant-harvest";
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly count: number;
    }
  | { readonly type: "strain-mixed"; readonly strainName: string; readonly isNew: boolean }
  | { readonly type: "packaged"; readonly packageType: "baggie" | "jar"; readonly count: number }
  | {
      readonly type: "deal-completed";
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly cash: number;
      readonly curfewBonus: number;
      readonly effects: readonly EffectId[];
    }
  | {
      readonly type: "sample-accepted";
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly customerName: string;
      readonly effects: readonly EffectId[];
    }
  | { readonly type: "sample-rejected"; readonly customerName: string }
  | { readonly type: "dead-drop-ready"; readonly dropName: string }
  | { readonly type: "dead-drop-looted"; readonly totalSeeds: number }
  | { readonly type: "atm-deposit"; readonly amount: number }
  | { readonly type: "shop-buy"; readonly itemName: string; readonly cost: number }
  | { readonly type: "skateboard-toggle"; readonly riding: boolean }
  | { readonly type: "jump"; readonly onSkateboard: boolean }
  | { readonly type: "rank-up"; readonly rankTitle: string }
  | { readonly type: "police-alert"; readonly level: number }
  | { readonly type: "busted"; readonly fine: number }
  | { readonly type: "sleep-advance"; readonly nextDay: number };
