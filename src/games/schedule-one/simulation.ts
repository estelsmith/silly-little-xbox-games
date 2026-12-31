import { nextLcgState, randomFromLcg } from "../../shared/gameMath.ts";
import type { InputSnapshot } from "../../shared/input.ts";
import type { StorageLike } from "../../shared/storage.ts";
import {
  AFTERNOON_START_MINUTE,
  BASE_STRAINS,
  BODY_SEARCH_DURATION_SEC,
  CROUCH_SPEED,
  CURFEW_BONUS_MULTIPLIER,
  CURFEW_START_MINUTE,
  CUSTOMER_MUTATION_DURATION_SEC,
  CUSTOMER_ROSTER,
  DAY_START_MINUTE,
  DEAD_DROP_DELIVERY_SEC,
  DUSK_START_MINUTE,
  FREEZE_MINUTE,
  GAME_MINUTES_PER_REAL_SECOND,
  GAMEPAD_LOOK_SENSITIVITY,
  GRAVITY,
  GROW_DURATION_SEC,
  HARVEST_YIELD_BUDS,
  HOLD_INTERACT_DURATION_SEC,
  HOTBAR_SIZE,
  INTERACT_RANGE,
  JUMP_IMPULSE,
  MAX_PITCH_RAD,
  MAX_POLICE_FINE,
  MOUSE_LOOK_SENSITIVITY,
  OLLIE_IMPULSE,
  PLAYER_RADIUS,
  POLICE_HEAT_DURATION_SEC,
  SHOP_ITEMS,
  SKATEBOARD_CRUISE_SPEED,
  SKATEBOARD_PUSH_SPEED,
  SPRINT_SPEED,
  STARTING_BANK,
  STARTING_CASH,
  WALK_SPEED,
  formatClockMinutes,
  getBaseStrainDef,
  getIngredientDef,
  getNextRankXp,
  getRankDefByXp,
  isRankUnlocked,
} from "./constants.ts";
import {
  clearEmpireState,
  hasSavedEmpire,
  loadEmpireState,
  saveEmpireState,
  type SaveEmpirePayload,
} from "./storage.ts";
import { computeAcceptanceChance, createStarterStrains, mixStrain } from "./strains.ts";
import {
  ATM_KIOSK_SPOT,
  DEAD_DROP_SPOTS,
  GROW_POT_PLACEMENTS,
  MIXING_STATIONS,
  MOTEL_BED_SPOT,
  PACKAGING_STATIONS,
  PLAYER_START_POSE,
  POLICE_CRUISER_WAYPOINTS,
  POLICE_FOOT_PATROL_EAST,
  POLICE_FOOT_PATROL_WEST,
  SHOP_COUNTER_SPOT,
  SWEATSHOP_DOOR_SPOT,
  getCustomerSpotById,
  getZoneNameAt,
  hasLineOfSight,
  isIndoorsAt,
  resolvePlayerCollision,
} from "./townLayout.ts";
import type {
  ActiveOverlay,
  BaseStrainId,
  CustomerState,
  DayPhase,
  DaySummaryReport,
  DealOffer,
  EffectId,
  GameMode,
  GrowStage,
  IngredientId,
  InteractPrompt,
  InventoryItem,
  PhoneMessage,
  PhoneTab,
  PoliceAlertState,
  RankId,
  ScheduleOneSnapshot,
  ShopItemDef,
  SimEvent,
  StrainDefinition,
  TimeWindowId,
  Waypoint2D,
} from "./types.ts";

const PHONE_TABS: readonly PhoneTab[] = ["messages", "products", "map", "empire"];
const ATM_ACTION_COUNT = 5;
const PAUSE_OPTION_COUNT = 3;
const PHASE_WRAP = Math.PI * 200;
const MAX_HISTORICAL_DEALS = 16;

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

function wrapAngleRad(angle: number): number {
  if (!Number.isFinite(angle)) {
    return 0;
  }
  if (angle > Math.PI || angle < -Math.PI) {
    return Math.atan2(Math.sin(angle), Math.cos(angle));
  }
  return angle;
}

function wrapPhase(phase: number): number {
  if (!Number.isFinite(phase)) {
    return 0;
  }
  return phase % PHASE_WRAP;
}

interface DailyStats {
  dealsCompleted: number;
  cashEarned: number;
  curfewBonusEarned: number;
  budsHarvested: number;
  strainsDiscovered: number;
  xpEarned: number;
  bustedCount: number;
}

interface MutableGrowPot {
  readonly id: string;
  readonly location: "motel" | "sweatshop";
  readonly x: number;
  readonly y: number;
  readonly z: number;
  unlocked: boolean;
  stage: GrowStage;
  baseStrainId: BaseStrainId | null;
  growthProgress: number;
  waterLevel: number;
  soilUsesLeft: number;
}

interface MutableDeadDrop {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  pendingSeeds: Partial<Record<BaseStrainId, number>>;
  readyInSec: number;
  hasLoot: boolean;
}

interface MutableCustomer {
  readonly id: string;
  readonly name: string;
  readonly favoriteEffect: EffectId;
  readonly unlockRank: RankId;
  unlocked: boolean;
  relationship: number;
  addiction: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  readonly homeSpotId: string;
  activeDealId: string | null;
  waitingForDeal: boolean;
  activeEffects: EffectId[];
  effectTimerSec: number;
  walkPhase: number;
  readonly appearance: CustomerState["appearance"];
}

interface MutablePoliceOfficer {
  readonly id: string;
  readonly patrol: readonly Waypoint2D[];
  x: number;
  y: number;
  z: number;
  yaw: number;
  waypointIndex: number;
  alertState: PoliceAlertState;
  awareness: number;
  walkPhase: number;
  flashlightOn: boolean;
}

interface MutablePoliceCruiser {
  x: number;
  z: number;
  yaw: number;
  waypointIndex: number;
  sirenActive: boolean;
  lightPhase: number;
}

interface MutableDealOffer {
  readonly id: string;
  readonly customerId: string;
  readonly strainId: string;
  readonly strainName: string;
  quantity: number;
  offeredPrice: number;
  counterPrice: number;
  counterQuantity: number;
  readonly windowId: TimeWindowId;
  status: DealOffer["status"];
  readonly meetupSpotId: string;
  readonly meetupX: number;
  readonly meetupZ: number;
  readonly createdMinute: number;
}

interface MutablePhoneMessage {
  readonly id: string;
  readonly threadId: string;
  readonly senderName: string;
  readonly threadKind: PhoneMessage["threadKind"];
  readonly text: string;
  readonly highlightAmount?: number;
  readonly offerId?: string;
  unread: boolean;
  readonly timestampLabel: string;
}

interface MutableInventoryItem {
  readonly id: string;
  readonly category: InventoryItem["category"];
  readonly name: string;
  readonly shortLabel: string;
  quantity: number;
  readonly colorHex: string;
  readonly strainId?: string;
  readonly baseStrainId?: BaseStrainId;
  readonly ingredientId?: IngredientId;
  readonly packageType?: "baggie" | "jar";
  readonly unitsPerPack?: number;
}

export function getBudInventorySlots(
  hotbar: readonly (InventoryItem | null)[],
  backpack: readonly InventoryItem[] = [],
): readonly { readonly slotIndex: number; readonly item: InventoryItem }[] {
  const result: { readonly slotIndex: number; readonly item: InventoryItem }[] = [];
  for (let i = 0; i < hotbar.length; i += 1) {
    const item = hotbar[i];
    if (item && item.category === "bud" && item.quantity > 0) {
      result.push({ slotIndex: i, item });
    }
  }
  for (let j = 0; j < backpack.length; j += 1) {
    const item = backpack[j];
    if (item && item.category === "bud" && item.quantity > 0) {
      result.push({ slotIndex: -1 - j, item });
    }
  }
  return result;
}

export function getIngredientInventorySlots(
  hotbar: readonly (InventoryItem | null)[],
  backpack: readonly InventoryItem[] = [],
): readonly { readonly slotIndex: number; readonly item: InventoryItem }[] {
  const result: { readonly slotIndex: number; readonly item: InventoryItem }[] = [];
  for (let i = 0; i < hotbar.length; i += 1) {
    const item = hotbar[i];
    if (item && item.category === "ingredient" && item.quantity > 0) {
      result.push({ slotIndex: i, item });
    }
  }
  for (let j = 0; j < backpack.length; j += 1) {
    const item = backpack[j];
    if (item && item.category === "ingredient" && item.quantity > 0) {
      result.push({ slotIndex: -1 - j, item });
    }
  }
  return result;
}

export function getOrderedPhoneThreadIds(
  messages: readonly PhoneMessage[],
  deals: readonly DealOffer[],
): readonly string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];

  // Pending / accepted deal customers first for quick couch access
  for (const deal of deals) {
    if ((deal.status === "pending" || deal.status === "accepted") && !seen.has(deal.customerId)) {
      seen.add(deal.customerId);
      ordered.push(deal.customerId);
    }
  }

  // Remaining customer threads in reverse chronological order
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg && msg.threadKind === "customer" && !seen.has(msg.threadId)) {
      seen.add(msg.threadId);
      ordered.push(msg.threadId);
    }
  }

  // Supplier & Uncle Nelson always present at bottom
  if (!seen.has("albert")) {
    seen.add("albert");
    ordered.push("albert");
  }
  if (!seen.has("uncle-nelson")) {
    seen.add("uncle-nelson");
    ordered.push("uncle-nelson");
  }

  return ordered;
}

function getTimeWindowForMinute(minutes: number): TimeWindowId {
  if (minutes < AFTERNOON_START_MINUTE) {
    return "morning";
  }
  if (minutes < DUSK_START_MINUTE) {
    return "afternoon";
  }
  if (minutes < CURFEW_START_MINUTE) {
    return "evening";
  }
  return "late-night";
}

function getDayPhaseForMinute(minutes: number): DayPhase {
  if (minutes < AFTERNOON_START_MINUTE) {
    return "morning";
  }
  if (minutes < DUSK_START_MINUTE) {
    return "afternoon";
  }
  if (minutes < CURFEW_START_MINUTE) {
    return "dusk";
  }
  return "night";
}

function createItemFromKey(
  itemKey: string,
  quantity: number,
  strains: readonly StrainDefinition[],
): MutableInventoryItem | null {
  if (quantity <= 0) {
    return null;
  }
  if (itemKey === "tool:watering-can") {
    return {
      id: itemKey,
      category: "tool",
      name: "Watering Can",
      shortLabel: "Water",
      quantity: 1,
      colorHex: "#38bdf8",
    };
  }
  if (itemKey === "tool:trim-shears") {
    return {
      id: itemKey,
      category: "tool",
      name: "Trim Shears",
      shortLabel: "Shears",
      quantity: 1,
      colorHex: "#ef4444",
    };
  }
  if (itemKey === "soil:lennys") {
    return {
      id: itemKey,
      category: "soil",
      name: "Lenny's Soil",
      shortLabel: "Soil",
      quantity,
      colorHex: "#a16207",
    };
  }
  if (itemKey === "soil:long-life") {
    return {
      id: itemKey,
      category: "soil",
      name: "Long-Life Soil",
      shortLabel: "Soil+",
      quantity,
      colorHex: "#ca8a04",
    };
  }
  if (itemKey === "pkg:baggie") {
    return {
      id: itemKey,
      category: "packaging",
      name: "Baggies",
      shortLabel: "Baggie",
      quantity,
      colorHex: "#cbd5e1",
      packageType: "baggie",
      unitsPerPack: 1,
    };
  }
  if (itemKey === "pkg:jar") {
    return {
      id: itemKey,
      category: "packaging",
      name: "Glass Jars",
      shortLabel: "Jar",
      quantity,
      colorHex: "#f87171",
      packageType: "jar",
      unitsPerPack: 5,
    };
  }
  if (itemKey === "gear:skateboard") {
    return {
      id: itemKey,
      category: "skateboard",
      name: "Street Skateboard",
      shortLabel: "Board",
      quantity: 1,
      colorHex: "#f97316",
    };
  }
  if (itemKey.startsWith("seed:")) {
    const baseId = itemKey.slice(5) as BaseStrainId;
    const def = getBaseStrainDef(baseId);
    return {
      id: itemKey,
      category: "seed",
      name: `${def.name} Seeds`,
      shortLabel: `${def.shortLabel} Sd`,
      quantity,
      colorHex: def.colorHex,
      baseStrainId: def.id,
    };
  }
  if (itemKey.startsWith("ing:")) {
    const ingId = itemKey.slice(4) as IngredientId;
    const def = getIngredientDef(ingId);
    return {
      id: itemKey,
      category: "ingredient",
      name: def.name,
      shortLabel: def.shortLabel,
      quantity,
      colorHex: def.colorHex,
      ingredientId: def.id,
    };
  }
  if (itemKey.startsWith("bud:")) {
    const strainId = itemKey.slice(4);
    const strain = strains.find((s) => s.id === strainId) ?? strains[0];
    if (!strain) {
      return null;
    }
    return {
      id: `bud:${strain.id}`,
      category: "bud",
      name: `${strain.name} Buds`,
      shortLabel: strain.name.slice(0, 9),
      quantity,
      colorHex: strain.colorHex,
      strainId: strain.id,
      baseStrainId: strain.baseStrainId,
    };
  }
  if (itemKey.startsWith("pack:baggie:") || itemKey.startsWith("pack:jar:")) {
    const isJar = itemKey.startsWith("pack:jar:");
    const strainId = itemKey.slice(isJar ? 9 : 12);
    const strain = strains.find((s) => s.id === strainId) ?? strains[0];
    if (!strain) {
      return null;
    }
    return {
      id: `pack:${isJar ? "jar" : "baggie"}:${strain.id}`,
      category: "packaged",
      name: `${strain.name} (${isJar ? "Jar ×5" : "Baggie"})`,
      shortLabel: `${strain.name.slice(0, 7)}${isJar ? " J" : ""}`,
      quantity,
      colorHex: strain.colorHex,
      strainId: strain.id,
      baseStrainId: strain.baseStrainId,
      packageType: isJar ? "jar" : "baggie",
      unitsPerPack: isJar ? 5 : 1,
    };
  }
  return null;
}

export class ScheduleOneSimulation {
  public frozen = false;
  public debugPanelPaused = false;
  public worldRevision = 1;
  public returnToLauncherRequested = false;
  public interactLockUntilRelease = false;

  private readonly storage: StorageLike | null | undefined;
  private rngState = 0x5c4ed101;
  private nextIdSeq = 1;

  private mode: GameMode;
  private activeOverlay: ActiveOverlay = "none";
  private suppressNextPauseToggle = false;

  private day = 1;
  private timeMinutes = DAY_START_MINUTE;
  private cash = STARTING_CASH;
  private bank = STARTING_BANK;
  private xp = 0;
  private ownsSkateboard = false;
  private ridingSkateboard = false;
  private sweatshopUnlocked = false;

  private playerX: number = PLAYER_START_POSE.x;
  private playerY: number = PLAYER_START_POSE.y;
  private playerZ: number = PLAYER_START_POSE.z;
  private playerVy = 0;
  private playerYaw: number = PLAYER_START_POSE.yaw;
  private playerPitch: number = PLAYER_START_POSE.pitch;
  private playerSpeed = 0;
  private isCrouching = false;
  private isGrounded = true;
  private viewBobPhase = 0;
  private viewActionTimer = 0;
  private viewActionKind: ScheduleOneSnapshot["viewActionKind"] = "none";

  private hotbar: (MutableInventoryItem | null)[] = Array.from({ length: HOTBAR_SIZE }, () => null);
  private overflowItems: MutableInventoryItem[] = [];
  private selectedSlot = 0;

  private pots: MutableGrowPot[] = [];
  private deadDrops: MutableDeadDrop[] = [];
  private customers: MutableCustomer[] = [];
  private policeOfficers: MutablePoliceOfficer[] = [];
  private policeCruiser: MutablePoliceCruiser = {
    x: -18,
    z: -12,
    yaw: 0,
    waypointIndex: 1,
    sirenActive: false,
    lightPhase: 0,
  };
  private policeWantedLevel = 0;
  private policeHeatTimer = 0;
  private bodySearchProgress = 0;

  private strains: StrainDefinition[] = [];
  private messages: MutablePhoneMessage[] = [];
  private deals: MutableDealOffer[] = [];
  private dealSpawnCooldownSec = 24;
  private unreadMessagesCount = 0;

  private cachedClockMinute = -1;
  private cachedClockText = "7:00 AM";
  private cachedRankXp = -1;
  private cachedRankDef = getRankDefByXp(0);
  private cachedNextRankXp: number | null = getNextRankXp(this.cachedRankDef.id);
  private cachedObjKind: "none" | "drop" | "accepted" | "pending" = "none";
  private cachedObjTargetId = "";
  private cachedObjQty = 0;
  private cachedObjStrainName = "";
  private cachedObjActorName = "";
  private cachedObjSpotName = "";
  private cachedObjText = "";
  private readonly playerPoseView = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  private readonly interactBest: {
    score: number;
    kind: InteractPrompt["kind"];
    index: number;
  } = {
    score: Number.POSITIVE_INFINITY,
    kind: "none",
    index: -1,
  };
  private renderView: Mutable<ScheduleOneSnapshot> | null = null;

  private prompt: InteractPrompt | null = null;
  private holdInteractProgress = 0;
  private holdInteractTargetId: string | null = null;

  private toastText: string | null = null;
  private toastTimerSec = 0;

  // Overlay UI indices
  private phoneTab: PhoneTab = "messages";
  private phoneSelectedThreadIndex = 0;
  private phoneSelectedActionIndex = 0;
  private phoneSelectedProductIndex = 0;
  private phoneSupplierSeedIndex = 0;
  private shopSelectedIndex = 0;
  private mixingSelectedBudIndex = 0;
  private mixingSelectedIngredientIndex = 0;
  private mixingColumn: 0 | 1 = 0;
  private packagingSelectedBudIndex = 0;
  private packagingMode: "baggie" | "jar" = "baggie";
  private dialogueCustomerId: string | null = null;
  private dialogueSelectedOption = 0;
  private atmSelectedIndex = 0;
  private pauseSelectedIndex = 0;
  private titleSelectedIndex = 0;
  private hasSaveGame = false;
  private daySummary: DaySummaryReport | null = null;

  private dailyStats: DailyStats = this.createEmptyDailyStats();
  private readonly pendingEvents: SimEvent[] = [];

  constructor(startInMenu = true, storage?: StorageLike | null) {
    this.storage = storage;
    this.mode = startInMenu ? "title" : "playing";
    this.initFreshEmpire();
    this.hasSaveGame = hasSavedEmpire(this.storage);
  }

  private nextRandom(): number {
    this.rngState = nextLcgState(this.rngState);
    return randomFromLcg(this.rngState);
  }

  private allocId(prefix: string): string {
    const id = `${prefix}-${String(this.nextIdSeq)}`;
    this.nextIdSeq += 1;
    return id;
  }

  private createEmptyDailyStats(): DailyStats {
    return {
      dealsCompleted: 0,
      cashEarned: 0,
      curfewBonusEarned: 0,
      budsHarvested: 0,
      strainsDiscovered: 0,
      xpEarned: 0,
      bustedCount: 0,
    };
  }

  private emit(event: SimEvent): void {
    this.pendingEvents.push(event);
  }

  private showToast(text: string, durationSec = 4.2): void {
    this.toastText = text;
    this.toastTimerSec = durationSec;
  }

  private initFreshEmpire(): void {
    this.rngState = 0x5c4ed101;
    this.nextIdSeq = 1;
    this.day = 1;
    this.timeMinutes = DAY_START_MINUTE;
    this.cash = STARTING_CASH;
    this.bank = STARTING_BANK;
    this.xp = 0;
    this.ownsSkateboard = false;
    this.ridingSkateboard = false;
    this.sweatshopUnlocked = false;
    this.resetPlayerToMotel();
    this.activeOverlay = "none";
    this.daySummary = null;
    this.dailyStats = this.createEmptyDailyStats();
    this.policeWantedLevel = 0;
    this.policeHeatTimer = 0;
    this.bodySearchProgress = 0;
    this.toastText = null;
    this.toastTimerSec = 0;
    this.dealSpawnCooldownSec = 24;

    this.strains = createStarterStrains();

    // Starter 8-slot hotbar: immediately playable loop (grow, water, trim, mix, package, deal!)
    this.hotbar = Array.from({ length: HOTBAR_SIZE }, () => null);
    this.overflowItems = [];
    this.selectedSlot = 0;
    this.addItemByKey("tool:watering-can", 1);
    this.addItemByKey("tool:trim-shears", 1);
    this.addItemByKey("soil:lennys", 3);
    this.addItemByKey("seed:og-kush", 4);
    this.addItemByKey("pkg:baggie", 10);
    this.addItemByKey("ing:chili", 2);
    this.addItemByKey("pack:baggie:og-kush", 2);

    this.pots = GROW_POT_PLACEMENTS.map((p) => ({
      id: p.id,
      location: p.location,
      x: p.x,
      y: p.y,
      z: p.z,
      unlocked: p.location === "motel",
      stage: "empty",
      baseStrainId: null,
      growthProgress: 0,
      waterLevel: 0,
      soilUsesLeft: 0,
    }));

    this.deadDrops = DEAD_DROP_SPOTS.map((d) => ({
      id: d.id,
      name: d.name,
      x: d.x,
      y: d.y,
      z: d.z,
      pendingSeeds: {},
      readyInSec: 0,
      hasLoot: false,
    }));

    const rankId = getRankDefByXp(this.xp).id;
    this.customers = CUSTOMER_ROSTER.map((c) => {
      const spot = getCustomerSpotById(c.homeSpotId);
      return {
        id: c.id,
        name: c.name,
        favoriteEffect: c.favoriteEffect,
        unlockRank: c.unlockRank,
        unlocked: isRankUnlocked(rankId, c.unlockRank),
        relationship: c.id === "trent-sherman" ? 25 : 10,
        addiction: 10,
        x: spot.x,
        y: spot.y,
        z: spot.z,
        yaw: spot.yaw ?? 0,
        homeSpotId: c.homeSpotId,
        activeDealId: null,
        waitingForDeal: false,
        activeEffects: [],
        effectTimerSec: 0,
        walkPhase: 0,
        appearance: c.appearance,
      };
    });

    this.initPoliceUnits();

    this.deals = [];
    this.unreadMessagesCount = 0;
    this.cachedClockMinute = -1;
    this.cachedObjKind = "none";
    this.messages = [
      {
        id: this.allocId("msg"),
        threadId: "uncle-nelson",
        senderName: "Uncle Nelson",
        threadKind: "uncle",
        text: "Welcome to Motel Room #1! Pour soil, plant OG Kush seeds, water 'em, then check Trent's text.",
        unread: false,
        timestampLabel: "7:00 AM",
      },
      {
        id: this.allocId("msg"),
        threadId: "albert",
        senderName: "Albert Hoover",
        threadKind: "supplier",
        text: "Need seeds? Pick a strain below and I'll drop 'em in the alley stash behind the Motel.",
        unread: false,
        timestampLabel: "7:00 AM",
      },
    ];

    // Seed Trent Sherman's immediate Day 1 smartphone offer
    this.createCustomerDealOffer("trent-sherman", "og-kush", 1, 40, false);

    this.phoneTab = "messages";
    this.phoneSelectedThreadIndex = 0;
    this.phoneSelectedActionIndex = 0;
    this.phoneSelectedProductIndex = 0;
    this.phoneSupplierSeedIndex = 0;
    this.shopSelectedIndex = 0;
    this.mixingSelectedBudIndex = 0;
    this.mixingSelectedIngredientIndex = 0;
    this.mixingColumn = 0;
    this.packagingSelectedBudIndex = 0;
    this.packagingMode = "baggie";
    this.dialogueCustomerId = null;
    this.dialogueSelectedOption = 0;
    this.atmSelectedIndex = 0;
    this.pauseSelectedIndex = 0;
    this.titleSelectedIndex = 0;

    this.refreshInteractPrompt();
  }

  private initPoliceUnits(): void {
    const westStart = POLICE_FOOT_PATROL_WEST[0] ?? { x: -20, z: -12 };
    const eastStart = POLICE_FOOT_PATROL_EAST[0] ?? { x: 16, z: -12 };
    const cruiserStart = POLICE_CRUISER_WAYPOINTS[0] ?? { x: -18, z: -12 };

    this.policeOfficers = [
      {
        id: "officer-west",
        patrol: POLICE_FOOT_PATROL_WEST,
        x: westStart.x,
        y: 0,
        z: westStart.z,
        yaw: 0,
        waypointIndex: 1,
        alertState: "patrol",
        awareness: 0,
        walkPhase: 0,
        flashlightOn: false,
      },
      {
        id: "officer-east",
        patrol: POLICE_FOOT_PATROL_EAST,
        x: eastStart.x,
        y: 0,
        z: eastStart.z,
        yaw: 0,
        waypointIndex: 1,
        alertState: "patrol",
        awareness: 0,
        walkPhase: 0,
        flashlightOn: false,
      },
    ];

    this.policeCruiser = {
      x: cruiserStart.x,
      z: cruiserStart.z,
      yaw: 0,
      waypointIndex: 1,
      sirenActive: false,
      lightPhase: 0,
    };
  }

  private resetPlayerToMotel(): void {
    this.playerX = PLAYER_START_POSE.x;
    this.playerY = PLAYER_START_POSE.y;
    this.playerZ = PLAYER_START_POSE.z;
    this.playerVy = 0;
    this.playerYaw = PLAYER_START_POSE.yaw;
    this.playerPitch = PLAYER_START_POSE.pitch;
    this.playerSpeed = 0;
    this.viewActionTimer = 0;
    this.viewActionKind = "none";
    this.isGrounded = true;
    this.isCrouching = false;
    this.ridingSkateboard = false;
    this.holdInteractProgress = 0;
    this.holdInteractTargetId = null;
  }

  // ============================================================================
  // Inventory Helpers
  // ============================================================================

  private pushToOverflow(item: MutableInventoryItem): void {
    const existing = this.overflowItems.find((entry) => entry.id === item.id);
    if (existing) {
      if (existing.category !== "tool" && existing.category !== "skateboard") {
        existing.quantity += item.quantity;
      }
      return;
    }
    this.overflowItems.push(item);
  }

  private addItemByKey(itemKey: string, quantity: number, prioritizeHotbar = false): boolean {
    const created = createItemFromKey(itemKey, quantity, this.strains);
    if (!created) {
      return false;
    }
    for (const slot of this.hotbar) {
      if (slot && slot.id === created.id) {
        if (slot.category === "tool" || slot.category === "skateboard") {
          return true;
        }
        slot.quantity += created.quantity;
        return true;
      }
    }
    const existingOverflowIdx = this.overflowItems.findIndex((item) => item.id === created.id);
    if (existingOverflowIdx >= 0) {
      const existingOverflow = this.overflowItems[existingOverflowIdx];
      if (existingOverflow) {
        if (existingOverflow.category !== "tool" && existingOverflow.category !== "skateboard") {
          existingOverflow.quantity += created.quantity;
        }
        if (prioritizeHotbar) {
          const emptyIdx = this.hotbar.findIndex((s) => s === null);
          if (emptyIdx >= 0) {
            this.overflowItems.splice(existingOverflowIdx, 1);
            this.hotbar[emptyIdx] = existingOverflow;
            return true;
          }
          const swapIdx = this.hotbar.findIndex(
            (s) =>
              s !== null &&
              s.category !== "tool" &&
              s.category !== "skateboard" &&
              s.category !== "bud" &&
              s.category !== "packaged",
          );
          if (swapIdx >= 0) {
            const displaced = this.hotbar[swapIdx];
            this.overflowItems.splice(existingOverflowIdx, 1);
            this.hotbar[swapIdx] = existingOverflow;
            if (displaced) {
              this.pushToOverflow(displaced);
            }
          }
        }
        return true;
      }
    }
    const emptyIdx = this.hotbar.findIndex((s) => s === null);
    if (emptyIdx >= 0) {
      this.hotbar[emptyIdx] = created;
      return true;
    }
    if (prioritizeHotbar) {
      // Swap out a non-tool, non-bud, non-packaged consumable into backpack so newly crafted product stays visible
      const swapIdx = this.hotbar.findIndex(
        (s) =>
          s !== null &&
          s.category !== "tool" &&
          s.category !== "skateboard" &&
          s.category !== "bud" &&
          s.category !== "packaged",
      );
      if (swapIdx >= 0) {
        const displaced = this.hotbar[swapIdx];
        this.hotbar[swapIdx] = created;
        if (displaced) {
          this.pushToOverflow(displaced);
        }
        return true;
      }
    }
    this.pushToOverflow(created);
    return true;
  }

  private consumeSlotQuantity(slotIndex: number, amount: number): boolean {
    if (slotIndex < 0) {
      const overflowIdx = -1 - slotIndex;
      const item = this.overflowItems[overflowIdx];
      if (!item || item.quantity < amount) {
        return false;
      }
      if (item.category === "tool" || item.category === "skateboard") {
        return true;
      }
      item.quantity -= amount;
      if (item.quantity <= 0) {
        this.overflowItems.splice(overflowIdx, 1);
      }
      return true;
    }
    const slot = this.hotbar[slotIndex];
    if (!slot || slot.quantity < amount) {
      return false;
    }
    if (slot.category === "tool" || slot.category === "skateboard") {
      return true;
    }
    slot.quantity -= amount;
    if (slot.quantity <= 0) {
      this.hotbar[slotIndex] = this.overflowItems.shift() ?? null;
    }
    return true;
  }

  private getItemAtSlot(slotIndex: number): MutableInventoryItem | null {
    if (slotIndex < 0) {
      return this.overflowItems[-1 - slotIndex] ?? null;
    }
    return this.hotbar[slotIndex] ?? null;
  }

  private findItemSlotIndex(predicate: (item: MutableInventoryItem) => boolean): number {
    const selected = this.hotbar[this.selectedSlot];
    if (selected && predicate(selected)) {
      return this.selectedSlot;
    }
    for (let i = 0; i < this.hotbar.length; i += 1) {
      const slot = this.hotbar[i];
      if (slot && predicate(slot)) {
        return i;
      }
    }
    for (let j = 0; j < this.overflowItems.length; j += 1) {
      const item = this.overflowItems[j];
      if (item && predicate(item)) {
        return -1 - j;
      }
    }
    return Number.NaN;
  }

  private isValidItemSlot(slotIndex: number): boolean {
    return Number.isInteger(slotIndex);
  }

  private countPackagedUnits(strainId: string): number {
    let total = 0;
    for (const slot of this.hotbar) {
      if (slot && slot.category === "packaged" && slot.strainId === strainId) {
        total += slot.quantity * (slot.unitsPerPack ?? 1);
      }
    }
    for (const slot of this.overflowItems) {
      if (slot.category === "packaged" && slot.strainId === strainId) {
        total += slot.quantity * (slot.unitsPerPack ?? 1);
      }
    }
    return total;
  }

  private consumePackagedUnits(strainId: string, neededUnits: number): boolean {
    if (!Number.isFinite(neededUnits) || neededUnits <= 0) {
      return false;
    }
    const safeNeeded = Math.floor(neededUnits);
    if (safeNeeded <= 0 || this.countPackagedUnits(strainId) < safeNeeded) {
      return false;
    }
    let remaining = safeNeeded;
    // Prefer baggies first (both hotbar & backpack), then jars (any excess buds returned as baggies so player never loses value)
    const consumePass = (packType: "baggie" | "jar"): void => {
      for (let i = 0; i < this.hotbar.length && remaining > 0; i += 1) {
        const slot = this.hotbar[i];
        if (
          slot &&
          slot.category === "packaged" &&
          slot.strainId === strainId &&
          slot.packageType === packType
        ) {
          const perPack = slot.unitsPerPack ?? 1;
          while (slot.quantity > 0 && remaining > 0) {
            slot.quantity -= 1;
            remaining -= perPack;
          }
          if (slot.quantity <= 0) {
            this.hotbar[i] = null;
          }
        }
      }
      for (let i = this.overflowItems.length - 1; i >= 0 && remaining > 0; i -= 1) {
        const slot = this.overflowItems[i];
        if (
          slot &&
          slot.category === "packaged" &&
          slot.strainId === strainId &&
          slot.packageType === packType
        ) {
          const perPack = slot.unitsPerPack ?? 1;
          while (slot.quantity > 0 && remaining > 0) {
            slot.quantity -= 1;
            remaining -= perPack;
          }
          if (slot.quantity <= 0) {
            this.overflowItems.splice(i, 1);
          }
        }
      }
    };
    consumePass("baggie");
    consumePass("jar");

    // Backfill empty hotbar slots from overflow in a single pass after both passes finish
    for (let i = 0; i < this.hotbar.length && this.overflowItems.length > 0; i += 1) {
      if (this.hotbar[i] === null) {
        this.hotbar[i] = this.overflowItems.shift() ?? null;
      }
    }

    if (remaining < 0) {
      // Return leftover units from breaking open a jar as baggies
      this.addItemByKey(`pack:baggie:${strainId}`, Math.abs(remaining));
    }
    return true;
  }

  private hasAnyInventoryMatching(predicate: (item: MutableInventoryItem) => boolean): boolean {
    return (
      this.hotbar.some((s) => s !== null && predicate(s)) || this.overflowItems.some(predicate)
    );
  }

  private ensureAntiSoftlockSafetyNet(): void {
    const totalFunds = this.cash + this.bank;
    const hasSeed = this.hasAnyInventoryMatching((i) => i.category === "seed");
    const hasSoil = this.hasAnyInventoryMatching((i) => i.category === "soil");
    const hasPackaging = this.hasAnyInventoryMatching((i) => i.category === "packaging");
    const hasBud = this.hasAnyInventoryMatching((i) => i.category === "bud");
    const hasPackaged = this.hasAnyInventoryMatching((i) => i.category === "packaged");
    const hasBudOrPack = hasBud || hasPackaged;
    const hasActivePot = this.pots.some(
      (p) => p.unlocked && p.stage !== "empty" && p.stage !== "soiled",
    );
    const hasSoiledPot = this.pots.some((p) => p.unlocked && p.stage === "soiled");
    const hasPendingDrop = this.deadDrops.some(
      (d) => d.hasLoot || Object.keys(d.pendingSeeds).length > 0,
    );

    if (totalFunds < 30 && !hasSeed && !hasBudOrPack && !hasActivePot && !hasPendingDrop) {
      this.cash += 60;
      this.addItemByKey("soil:lennys", 2);
      this.addItemByKey("seed:og-kush", 2);
      this.addItemByKey("pkg:baggie", 5);
      this.pushMessage({
        threadId: "uncle-nelson",
        senderName: "Uncle Nelson",
        threadKind: "uncle",
        text: "Heard you hit a rough patch! Slid $60, 2 OG Kush seeds, soil, and baggies under your motel door.",
        highlightAmount: 60,
        unread: true,
      });
      this.showToast("Uncle Nelson dropped an Emergency Starter Stash (+$60 & Seeds)!");
      return;
    }

    // Softlock guard: broke with seeds but no soil & no soiled/planted pots
    if (
      totalFunds < 10 &&
      hasSeed &&
      !hasSoil &&
      !hasSoiledPot &&
      !hasActivePot &&
      !hasBudOrPack &&
      !hasPendingDrop
    ) {
      this.cash += 25;
      this.addItemByKey("soil:lennys", 2);
      this.pushMessage({
        threadId: "uncle-nelson",
        senderName: "Uncle Nelson",
        threadKind: "uncle",
        text: "Can't plant seeds without dirt! Left 2 bags of Lenny's Soil and $25 by your motel door.",
        highlightAmount: 25,
        unread: true,
      });
      this.showToast("Uncle Nelson dropped Emergency Soil (+2 Soil & $25)!");
      return;
    }

    // Softlock guard: broke with unpackaged buds but zero baggies/jars/packaged product
    if (
      totalFunds < 5 &&
      hasBud &&
      !hasPackaging &&
      !hasPackaged &&
      !hasSeed &&
      !hasActivePot &&
      !hasPendingDrop
    ) {
      this.cash += 25;
      this.addItemByKey("pkg:baggie", 5);
      this.pushMessage({
        threadId: "uncle-nelson",
        senderName: "Uncle Nelson",
        threadKind: "uncle",
        text: "Customers only buy bagged product! Left 5 Baggies and $25 on your motel counter.",
        highlightAmount: 25,
        unread: true,
      });
      this.showToast("Uncle Nelson dropped Emergency Baggies (+5 Baggies & $25)!");
    }
  }

  // ============================================================================
  // Progression & Persistence
  // ============================================================================

  private awardXp(amount: number): void {
    if (amount <= 0) {
      return;
    }
    const prevRank = getRankDefByXp(this.xp);
    this.xp += Math.floor(amount);
    this.dailyStats.xpEarned += Math.floor(amount);
    const nextRank = getRankDefByXp(this.xp);

    if (nextRank.id !== prevRank.id) {
      for (const customer of this.customers) {
        if (!customer.unlocked && isRankUnlocked(nextRank.id, customer.unlockRank)) {
          customer.unlocked = true;
        }
      }
      this.emit({ type: "rank-up", rankTitle: nextRank.title });
      this.showToast(`RANK UP: ${nextRank.title}! ${nextRank.unlockSummary}`, 5.5);
    }
  }

  private persistSave(): void {
    const activeDeals = this.deals
      .filter((d) => d.status === "pending" || d.status === "accepted")
      .map((d) => ({ ...d }));
    const payload: SaveEmpirePayload = {
      version: 1,
      day: this.day,
      timeMinutes: this.timeMinutes,
      cash: this.cash,
      bank: this.bank,
      xp: this.xp,
      ownsSkateboard: this.ownsSkateboard,
      sweatshopUnlocked: this.sweatshopUnlocked,
      selectedSlot: this.selectedSlot,
      hotbar: this.hotbar.map((item) => (item ? { ...item } : null)),
      overflowItems: this.overflowItems.map((item) => ({ ...item })),
      pots: this.pots.map((pot) => ({ ...pot })),
      deadDrops: this.deadDrops.map((drop) => ({
        ...drop,
        pendingSeeds: { ...drop.pendingSeeds },
      })),
      strains: this.strains.map((s) => ({
        ...s,
        effects: [...s.effects],
        ingredientsUsed: [...s.ingredientsUsed],
      })),
      customers: this.customers.map((c) => ({
        id: c.id,
        relationship: c.relationship,
        addiction: c.addiction,
        unlocked: c.unlocked,
      })),
      deals: activeDeals,
    };
    const saved = saveEmpireState(this.storage, payload);
    if (saved) {
      this.hasSaveGame = true;
    }
  }

  private hydrateFromSave(save: SaveEmpirePayload): void {
    this.initFreshEmpire();
    this.day = save.day;
    this.timeMinutes = save.timeMinutes;
    this.cash = save.cash;
    this.bank = save.bank;
    this.xp = save.xp;
    this.ownsSkateboard = save.ownsSkateboard;
    this.sweatshopUnlocked = save.sweatshopUnlocked;
    this.selectedSlot = save.selectedSlot;

    // Restore strains (preserving any starter strains missing from save)
    const starter = createStarterStrains();
    const byId = new Map<string, StrainDefinition>();
    for (const s of starter) {
      byId.set(s.id, s);
    }
    for (const s of save.strains) {
      byId.set(s.id, s);
    }
    this.strains = Array.from(byId.values());

    // Restore hotbar + backpack overflow & guarantee permanent tools remain present
    this.hotbar = save.hotbar.map((item) => (item ? { ...item } : null));
    this.overflowItems = [];
    if (save.overflowItems) {
      for (const item of save.overflowItems) {
        const hotbarMatch = this.hotbar.find((s) => s?.id === item.id);
        if (hotbarMatch) {
          if (hotbarMatch.category !== "tool" && hotbarMatch.category !== "skateboard") {
            hotbarMatch.quantity += item.quantity;
          }
        } else {
          this.pushToOverflow({ ...item });
        }
      }
    }
    if (!this.hasAnyInventoryMatching((i) => i.id === "tool:watering-can")) {
      this.addItemByKey("tool:watering-can", 1, true);
    }
    if (!this.hasAnyInventoryMatching((i) => i.id === "tool:trim-shears")) {
      this.addItemByKey("tool:trim-shears", 1, true);
    }

    // Restore grow pots by ID
    for (const savedPot of save.pots) {
      const pot = this.pots.find((p) => p.id === savedPot.id);
      if (pot) {
        pot.unlocked =
          savedPot.unlocked || (pot.location === "sweatshop" && this.sweatshopUnlocked);
        pot.stage = savedPot.stage;
        pot.baseStrainId = savedPot.baseStrainId;
        pot.growthProgress = savedPot.growthProgress;
        pot.waterLevel = savedPot.waterLevel;
        pot.soilUsesLeft = savedPot.soilUsesLeft;
      }
    }

    // Restore dead drops
    for (const savedDrop of save.deadDrops) {
      const drop = this.deadDrops.find((d) => d.id === savedDrop.id);
      if (drop) {
        drop.pendingSeeds = { ...savedDrop.pendingSeeds };
        drop.readyInSec = savedDrop.readyInSec;
        drop.hasLoot = savedDrop.hasLoot;
      }
    }

    // Restore customer relationships & unlock status
    const currentRank = getRankDefByXp(this.xp).id;
    for (const savedCust of save.customers) {
      const cust = this.customers.find((c) => c.id === savedCust.id);
      if (cust) {
        cust.relationship = savedCust.relationship;
        cust.addiction = savedCust.addiction;
        cust.unlocked = savedCust.unlocked || isRankUnlocked(currentRank, cust.unlockRank);
      }
    }

    // Restore saved active deals (or suppress duplicate Day 1 starter offer on later-day legacy saves)
    if (save.deals !== undefined) {
      this.deals = [];
      this.messages = this.messages.filter((m) => m.threadKind !== "customer");
      this.recomputeUnreadMessagesCount();

      let maxRestoredId = 0;
      const seenActiveCustomers = new Set<string>();
      const seenDealIds = new Set<string>();
      const validStrainIds = new Set(this.strains.map((s) => s.id));

      for (const savedDeal of save.deals) {
        const suffixMatch = /-(\d+)$/.exec(savedDeal.id);
        if (suffixMatch?.[1]) {
          const parsedSeq = Number.parseInt(suffixMatch[1], 10);
          if (Number.isFinite(parsedSeq) && parsedSeq > maxRestoredId) {
            maxRestoredId = parsedSeq;
          }
        }
        if (savedDeal.status !== "pending" && savedDeal.status !== "accepted") {
          continue;
        }
        if (seenDealIds.has(savedDeal.id) || seenActiveCustomers.has(savedDeal.customerId)) {
          continue;
        }
        if (!validStrainIds.has(savedDeal.strainId)) {
          continue;
        }
        const cust = this.customers.find((c) => c.id === savedDeal.customerId);
        if (!cust) {
          continue;
        }
        seenDealIds.add(savedDeal.id);
        seenActiveCustomers.add(savedDeal.customerId);

        const restored: MutableDealOffer = { ...savedDeal };
        this.deals.push(restored);
        const spot = getCustomerSpotById(restored.meetupSpotId);
        if (restored.status === "accepted") {
          cust.activeDealId = restored.id;
          cust.waitingForDeal = true;
          this.pushMessage({
            threadId: cust.id,
            senderName: cust.name,
            threadKind: "customer",
            text: `Waiting on ${String(restored.quantity)}x ${restored.strainName} for $${String(restored.offeredPrice)} at ${spot.name}.`,
            highlightAmount: restored.offeredPrice,
            offerId: restored.id,
            unread: false,
          });
        } else {
          this.pushMessage({
            threadId: cust.id,
            senderName: cust.name,
            threadKind: "customer",
            text: `Hey boss, can I grab ${String(restored.quantity)}x ${restored.strainName} for $${String(restored.offeredPrice)}? Meet me at ${spot.name}.`,
            highlightAmount: restored.offeredPrice,
            offerId: restored.id,
            unread: true,
          });
        }
      }
      this.nextIdSeq = Math.max(this.nextIdSeq, maxRestoredId + 1);
    } else if (save.day > 1 || save.xp > 0) {
      this.deals = [];
      this.messages = this.messages.filter((m) => m.threadKind !== "customer");
      this.recomputeUnreadMessagesCount();
      this.dealSpawnCooldownSec = 8;
    }

    this.ensureAntiSoftlockSafetyNet();
    this.worldRevision += 1;
    this.refreshInteractPrompt();
  }

  // ============================================================================
  // Messages & Deals
  // ============================================================================

  private recomputeUnreadMessagesCount(): void {
    let unread = 0;
    for (let i = 0; i < this.messages.length; i += 1) {
      if (this.messages[i]?.unread) {
        unread += 1;
      }
    }
    this.unreadMessagesCount = unread;
  }

  private pruneOldDeals(): void {
    let historicalCount = 0;
    for (let i = 0; i < this.deals.length; i += 1) {
      const d = this.deals[i];
      if (d && d.status !== "pending" && d.status !== "accepted") {
        historicalCount += 1;
      }
    }
    if (historicalCount <= MAX_HISTORICAL_DEALS) {
      return;
    }
    let toDrop = historicalCount - MAX_HISTORICAL_DEALS;
    const kept: MutableDealOffer[] = [];
    for (let i = 0; i < this.deals.length; i += 1) {
      const d = this.deals[i];
      if (!d) {
        continue;
      }
      if (d.status !== "pending" && d.status !== "accepted" && toDrop > 0) {
        toDrop -= 1;
        continue;
      }
      kept.push(d);
    }
    this.deals = kept;
  }

  private pushMessage(opts: {
    readonly threadId: string;
    readonly senderName: string;
    readonly threadKind: PhoneMessage["threadKind"];
    readonly text: string;
    readonly highlightAmount?: number;
    readonly offerId?: string;
    readonly unread: boolean;
  }): void {
    const msg: MutablePhoneMessage = {
      id: this.allocId("msg"),
      threadId: opts.threadId,
      senderName: opts.senderName,
      threadKind: opts.threadKind,
      text: opts.text,
      ...(opts.highlightAmount !== undefined ? { highlightAmount: opts.highlightAmount } : {}),
      ...(opts.offerId !== undefined ? { offerId: opts.offerId } : {}),
      unread: opts.unread,
      timestampLabel: this.getClockText(),
    };
    this.messages.push(msg);
    if (msg.unread) {
      this.unreadMessagesCount += 1;
    }
    while (this.messages.length > 48) {
      let evictIdx = -1;
      for (let i = 0; i < this.messages.length; i += 1) {
        const candidate = this.messages[i];
        if (!candidate) {
          continue;
        }
        let hasAnotherInThread = false;
        for (let j = i + 1; j < this.messages.length; j += 1) {
          if (this.messages[j]?.threadId === candidate.threadId) {
            hasAnotherInThread = true;
            break;
          }
        }
        if (hasAnotherInThread) {
          evictIdx = i;
          break;
        }
      }
      if (evictIdx < 0) {
        for (let i = 0; i < this.messages.length; i += 1) {
          if (this.messages[i]?.threadKind === "customer") {
            evictIdx = i;
            break;
          }
        }
      }
      if (evictIdx < 0) {
        evictIdx = 0;
      }
      const evicted = this.messages.splice(evictIdx, 1)[0];
      if (evicted?.unread) {
        this.unreadMessagesCount = Math.max(0, this.unreadMessagesCount - 1);
      }
    }
  }

  private createCustomerDealOffer(
    customerId: string,
    strainId: string,
    quantity: number,
    offeredPrice: number,
    emitPing = true,
  ): DealOffer | null {
    const customer = this.customers.find((c) => c.id === customerId);
    const strain = this.strains.find((s) => s.id === strainId);
    if (!customer || !strain) {
      return null;
    }
    const spot = getCustomerSpotById(customer.homeSpotId);
    const offer: MutableDealOffer = {
      id: this.allocId("deal"),
      customerId: customer.id,
      strainId: strain.id,
      strainName: strain.name,
      quantity,
      offeredPrice,
      counterPrice: offeredPrice + 10,
      counterQuantity: quantity,
      windowId: getTimeWindowForMinute(this.timeMinutes),
      status: "pending",
      meetupSpotId: spot.id,
      meetupX: spot.x,
      meetupZ: spot.z,
      createdMinute: this.timeMinutes,
    };
    this.deals.push(offer);
    this.pruneOldDeals();

    this.pushMessage({
      threadId: customer.id,
      senderName: customer.name,
      threadKind: "customer",
      text: `Hey boss, can I grab ${String(quantity)}x ${strain.name} for $${String(offeredPrice)}? Meet me at ${spot.name}.`,
      highlightAmount: offeredPrice,
      offerId: offer.id,
      unread: true,
    });

    if (emitPing) {
      this.emit({ type: "phone-ping", sender: customer.name });
      this.showToast(
        `New text from ${customer.name}: ${String(quantity)}x ${strain.name} ($${String(offeredPrice)})`,
      );
    }
    return offer;
  }

  private maybeSpawnIncomingDeal(dt: number): void {
    this.dealSpawnCooldownSec -= dt;
    if (this.dealSpawnCooldownSec > 0) {
      return;
    }
    this.dealSpawnCooldownSec = 26;

    const activeCount = this.deals.filter(
      (d) => d.status === "pending" || d.status === "accepted",
    ).length;
    if (activeCount >= 3) {
      return;
    }

    const listedStrains = this.strains.filter((s) => s.listed);
    if (listedStrains.length === 0) {
      return;
    }

    const availableCustomers = this.customers.filter(
      (c) =>
        c.unlocked &&
        !this.deals.some(
          (d) => d.customerId === c.id && (d.status === "pending" || d.status === "accepted"),
        ),
    );
    if (availableCustomers.length === 0) {
      return;
    }

    const customer = availableCustomers[Math.floor(this.nextRandom() * availableCustomers.length)];
    if (!customer) {
      return;
    }

    // Prefer a strain matching the customer's favorite effect if listed
    const preferred = listedStrains.find((s) => s.effects.includes(customer.favoriteEffect));
    const strain = preferred ?? listedStrains[Math.floor(this.nextRandom() * listedStrains.length)];
    if (!strain) {
      return;
    }

    const rankIdx = getRankDefByXp(this.xp).minXp >= 500 ? 2 : 1;
    const quantity = 1 + Math.floor(this.nextRandom() * rankIdx);
    const acceptProb = computeAcceptanceChance(strain, customer, strain.askingPrice, false);
    if (this.nextRandom() > Math.min(0.95, acceptProb + 0.15)) {
      return;
    }
    const maxReasonableAsk = Math.max(20, Math.round((strain.fairPrice * 1.6) / 5) * 5);
    const effectiveAsk = Math.min(strain.askingPrice, maxReasonableAsk);
    const offerPerUnit = Math.max(
      15,
      Math.round((effectiveAsk * (0.95 + this.nextRandom() * 0.15)) / 5) * 5,
    );
    this.createCustomerDealOffer(customer.id, strain.id, quantity, offerPerUnit * quantity, true);
  }

  // ============================================================================
  // Public Core Loop & Input Methods
  // ============================================================================

  public applyMouseLook(dx: number, dy: number): void {
    if (
      this.mode !== "playing" ||
      this.activeOverlay !== "none" ||
      this.frozen ||
      this.debugPanelPaused
    ) {
      return;
    }
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
      return;
    }
    const clampedDx = Math.max(-300, Math.min(300, dx));
    const clampedDy = Math.max(-300, Math.min(300, dy));
    this.playerYaw = wrapAngleRad(this.playerYaw + clampedDx * MOUSE_LOOK_SENSITIVITY);
    this.playerPitch = Math.max(
      -MAX_PITCH_RAD,
      Math.min(MAX_PITCH_RAD, this.playerPitch - clampedDy * MOUSE_LOOK_SENSITIVITY),
    );
  }

  public cycleHotbar(delta: number): void {
    if (this.mode !== "playing" || this.activeOverlay !== "none" || !Number.isFinite(delta)) {
      return;
    }
    const step = delta >= 0 ? 1 : -1;
    this.selectedSlot = (this.selectedSlot + step + HOTBAR_SIZE) % HOTBAR_SIZE;
    this.emit({ type: "ui-move" });
    this.refreshInteractPrompt();
  }

  public selectHotbarSlot(index: number): void {
    if (!Number.isInteger(index) || index < 0 || index >= HOTBAR_SIZE) {
      return;
    }
    if (this.selectedSlot !== index) {
      this.selectedSlot = index;
      this.emit({ type: "ui-move" });
      this.refreshInteractPrompt();
    }
  }

  public consumeEvents(): SimEvent[] {
    if (this.pendingEvents.length === 0) {
      return [];
    }
    const copy = [...this.pendingEvents];
    this.pendingEvents.length = 0;
    return copy;
  }

  public update(dtSeconds: number, input: InputSnapshot): void {
    const dt = Number.isFinite(dtSeconds) ? Math.min(Math.max(dtSeconds, 0), 0.1) : 0;
    if (this.debugPanelPaused) {
      return;
    }

    if (this.interactLockUntilRelease) {
      if (!input.held.triggerRight && !input.held.actionPrimary && !input.held.actionSecondary) {
        this.interactLockUntilRelease = false;
      }
    }

    if (this.toastTimerSec > 0 && !this.frozen) {
      this.toastTimerSec = Math.max(0, this.toastTimerSec - dt);
      if (this.toastTimerSec === 0) {
        this.toastText = null;
      }
    }

    if (this.mode === "title") {
      this.updateTitleInput(input);
      return;
    }

    if (this.mode === "paused") {
      this.updatePauseInput(input);
      return;
    }

    if (this.mode === "day-summary") {
      if (input.justPressed.confirm || input.justPressed.cancel) {
        this.dismissDaySummary();
      }
      return;
    }

    // Playing mode with an active overlay
    if (this.activeOverlay !== "none") {
      this.updateOverlayInput(input);
      return;
    }

    // Pause toggle
    if (input.justPressed.pause) {
      if (this.suppressNextPauseToggle) {
        this.suppressNextPauseToggle = false;
        return;
      }
      this.mode = "paused";
      this.pauseSelectedIndex = 0;
      this.emit({ type: "ui-back" });
      return;
    } else {
      this.suppressNextPauseToggle = false;
    }

    // Open Smartphone
    if (input.justPressed.actionTertiary || input.justPressed.dpadUp) {
      this.openOverlay("phone");
      return;
    }

    // Toggle Skateboard
    if (input.justPressed.dpadDown) {
      if (this.ownsSkateboard) {
        this.ridingSkateboard = !this.ridingSkateboard;
        if (this.ridingSkateboard) {
          this.isCrouching = false;
        }
        this.emit({ type: "skateboard-toggle", riding: this.ridingSkateboard });
        this.showToast(
          this.ridingSkateboard
            ? "Riding Skateboard! Hold Sprint to push."
            : "Dismounted Skateboard.",
        );
      } else {
        this.showToast("Buy the Street Skateboard ($150) at Gas-Mart & Hardware!");
      }
    }

    // Hotbar cycling
    if (input.justPressed.bumperLeft) {
      this.cycleHotbar(-1);
    } else if (input.justPressed.bumperRight) {
      this.cycleHotbar(1);
    }

    // Crouch toggle (pause/Escape already returned above)
    if (input.justPressed.cancel) {
      this.isCrouching = !this.isCrouching;
      if (this.isCrouching && this.ridingSkateboard) {
        this.ridingSkateboard = false;
        this.emit({ type: "skateboard-toggle", riding: false });
      }
    }

    if (this.frozen) {
      this.refreshInteractPrompt();
      return;
    }

    this.updatePlayerMovement(dt, input);
    this.updateClock(dt);
    this.updateGrowPots(dt);
    this.updateDeadDrops(dt);
    this.updateCustomers(dt);
    this.maybeSpawnIncomingDeal(dt);
    this.updatePolice(dt);
    this.refreshInteractPrompt();
    this.updateInteraction(dt, input);
  }

  private updateTitleInput(input: InputSnapshot): void {
    const optionCount = this.hasSaveGame ? 3 : 2;
    if (input.justPressed.up) {
      this.titleSelectedIndex = (this.titleSelectedIndex - 1 + optionCount) % optionCount;
      this.emit({ type: "ui-move" });
    } else if (input.justPressed.down) {
      this.titleSelectedIndex = (this.titleSelectedIndex + 1) % optionCount;
      this.emit({ type: "ui-move" });
    } else if (input.justPressed.confirm) {
      this.activateTitleOption(this.titleSelectedIndex);
    }
  }

  private updatePauseInput(input: InputSnapshot): void {
    if (input.justPressed.pause || input.justPressed.cancel) {
      if (this.suppressNextPauseToggle && input.justPressed.pause) {
        this.suppressNextPauseToggle = false;
        return;
      }
      this.mode = "playing";
      this.interactLockUntilRelease = true;
      this.emit({ type: "ui-confirm" });
      return;
    }
    this.suppressNextPauseToggle = false;

    if (input.justPressed.up) {
      this.pauseSelectedIndex =
        (this.pauseSelectedIndex - 1 + PAUSE_OPTION_COUNT) % PAUSE_OPTION_COUNT;
      this.emit({ type: "ui-move" });
    } else if (input.justPressed.down) {
      this.pauseSelectedIndex = (this.pauseSelectedIndex + 1) % PAUSE_OPTION_COUNT;
      this.emit({ type: "ui-move" });
    } else if (input.justPressed.confirm) {
      this.activatePauseOption(this.pauseSelectedIndex);
    }
  }

  private updateOverlayInput(input: InputSnapshot): void {
    if (input.justPressed.pause) {
      this.closeOverlay();
      return;
    }

    switch (this.activeOverlay) {
      case "phone":
        this.updatePhoneOverlayInput(input);
        break;
      case "shop":
        this.updateShopOverlayInput(input);
        break;
      case "mixing":
        this.updateMixingOverlayInput(input);
        break;
      case "packaging":
        this.updatePackagingOverlayInput(input);
        break;
      case "dialogue":
        this.updateDialogueOverlayInput(input);
        break;
      case "atm":
        this.updateAtmOverlayInput(input);
        break;
      case "none":
        break;
    }
  }

  private updatePhoneOverlayInput(input: InputSnapshot): void {
    if (input.justPressed.actionTertiary || input.justPressed.dpadUp || input.justPressed.cancel) {
      this.closeOverlay();
      return;
    }
    if (input.justPressed.bumperLeft || input.justPressed.bumperRight) {
      const idx = PHONE_TABS.indexOf(this.phoneTab);
      const nextIdx =
        (idx + (input.justPressed.bumperRight ? 1 : -1) + PHONE_TABS.length) % PHONE_TABS.length;
      const nextTab = PHONE_TABS[nextIdx] ?? "messages";
      this.selectPhoneTab(nextTab);
      return;
    }

    if (this.phoneTab === "messages") {
      const threads = getOrderedPhoneThreadIds(this.messages, this.deals);
      const count = Math.max(1, threads.length);
      const clampedIdx = Math.min(this.phoneSelectedThreadIndex, count - 1);
      const activeThread = threads[clampedIdx] ?? "albert";
      if (input.justPressed.up) {
        this.selectPhoneThread((clampedIdx - 1 + count) % count);
      } else if (input.justPressed.down) {
        this.selectPhoneThread((clampedIdx + 1) % count);
      } else if (input.justPressed.left || input.justPressed.right) {
        if (activeThread === "albert") {
          this.phoneSupplierSeedIndex =
            (this.phoneSupplierSeedIndex +
              (input.justPressed.right ? 1 : -1) +
              BASE_STRAINS.length) %
            BASE_STRAINS.length;
          this.emit({ type: "ui-move" });
        } else {
          this.phoneSelectedActionIndex =
            (this.phoneSelectedActionIndex + (input.justPressed.right ? 1 : -1) + 3) % 3;
          this.emit({ type: "ui-move" });
        }
      } else if (
        activeThread !== "albert" &&
        activeThread !== "uncle-nelson" &&
        (input.justPressed.triggerLeft || input.justPressed.actionSecondary)
      ) {
        this.adjustCounterOffer(input.justPressed.actionSecondary ? 5 : -5, 0);
      } else if (input.justPressed.confirm) {
        this.executePhoneAction(this.phoneSelectedActionIndex);
      }
      return;
    }

    if (this.phoneTab === "products") {
      const count = Math.max(1, this.strains.length);
      if (input.justPressed.up) {
        this.phoneSelectedProductIndex = (this.phoneSelectedProductIndex - 1 + count) % count;
        this.emit({ type: "ui-move" });
      } else if (input.justPressed.down) {
        this.phoneSelectedProductIndex = (this.phoneSelectedProductIndex + 1) % count;
        this.emit({ type: "ui-move" });
      } else if (input.justPressed.left) {
        this.adjustProductPrice(-5, this.phoneSelectedProductIndex);
      } else if (input.justPressed.right) {
        this.adjustProductPrice(5, this.phoneSelectedProductIndex);
      } else if (input.justPressed.confirm) {
        this.toggleProductListed(this.phoneSelectedProductIndex);
      }
    }
  }

  private updateShopOverlayInput(input: InputSnapshot): void {
    if (input.justPressed.cancel) {
      this.closeOverlay();
      return;
    }
    const count = SHOP_ITEMS.length;
    if (input.justPressed.up) {
      this.shopSelectedIndex = (this.shopSelectedIndex - 1 + count) % count;
      this.emit({ type: "ui-move" });
    } else if (input.justPressed.down) {
      this.shopSelectedIndex = (this.shopSelectedIndex + 1) % count;
      this.emit({ type: "ui-move" });
    } else if (input.justPressed.confirm) {
      this.buyShopItem(this.shopSelectedIndex);
    }
  }

  private updateMixingOverlayInput(input: InputSnapshot): void {
    if (input.justPressed.cancel) {
      this.closeOverlay();
      return;
    }
    const buds = getBudInventorySlots(this.hotbar, this.overflowItems);
    const ings = getIngredientInventorySlots(this.hotbar, this.overflowItems);

    if (input.justPressed.left || input.justPressed.right) {
      this.mixingColumn = this.mixingColumn === 0 ? 1 : 0;
      this.emit({ type: "ui-move" });
    } else if (input.justPressed.up || input.justPressed.down) {
      const dir = input.justPressed.down ? 1 : -1;
      if (this.mixingColumn === 0 && buds.length > 0) {
        this.mixingSelectedBudIndex =
          (this.mixingSelectedBudIndex + dir + buds.length) % buds.length;
        this.emit({ type: "ui-move" });
      } else if (this.mixingColumn === 1 && ings.length > 0) {
        this.mixingSelectedIngredientIndex =
          (this.mixingSelectedIngredientIndex + dir + ings.length) % ings.length;
        this.emit({ type: "ui-move" });
      }
    } else if (input.justPressed.confirm) {
      this.executeMix(this.mixingSelectedBudIndex, this.mixingSelectedIngredientIndex);
    }
  }

  private updatePackagingOverlayInput(input: InputSnapshot): void {
    if (input.justPressed.cancel) {
      this.closeOverlay();
      return;
    }
    const buds = getBudInventorySlots(this.hotbar, this.overflowItems);
    if (input.justPressed.left || input.justPressed.right) {
      this.packagingMode = this.packagingMode === "baggie" ? "jar" : "baggie";
      this.emit({ type: "ui-move" });
    } else if (input.justPressed.up || input.justPressed.down) {
      if (buds.length > 0) {
        const dir = input.justPressed.down ? 1 : -1;
        this.packagingSelectedBudIndex =
          (this.packagingSelectedBudIndex + dir + buds.length) % buds.length;
        this.emit({ type: "ui-move" });
      }
    } else if (input.justPressed.confirm) {
      this.executePackage(this.packagingSelectedBudIndex, this.packagingMode);
    }
  }

  private updateDialogueOverlayInput(input: InputSnapshot): void {
    if (input.justPressed.cancel) {
      this.closeOverlay();
      return;
    }
    const customer = this.customers.find((c) => c.id === this.dialogueCustomerId);
    const hasDeal = Boolean(customer?.activeDealId);
    const optionCount = hasDeal ? 2 : 3;

    // Keyboard [1]/[2]/[3] quick-select (distinct from Gamepad D-Pad which also sets up/right/down)
    if (input.justPressed.dpadUp && !input.justPressed.up) {
      this.executeDialogueOption(0);
      return;
    }
    if (input.justPressed.dpadRight && !input.justPressed.right) {
      this.executeDialogueOption(1);
      return;
    }
    if (input.justPressed.dpadDown && !input.justPressed.down && optionCount >= 3) {
      this.executeDialogueOption(2);
      return;
    }

    if (input.justPressed.up) {
      this.dialogueSelectedOption = (this.dialogueSelectedOption - 1 + optionCount) % optionCount;
      this.emit({ type: "ui-move" });
    } else if (input.justPressed.down) {
      this.dialogueSelectedOption = (this.dialogueSelectedOption + 1) % optionCount;
      this.emit({ type: "ui-move" });
    } else if (input.justPressed.confirm) {
      this.executeDialogueOption(this.dialogueSelectedOption);
    }
  }

  private updateAtmOverlayInput(input: InputSnapshot): void {
    if (input.justPressed.cancel) {
      this.closeOverlay();
      return;
    }
    if (input.justPressed.up) {
      this.atmSelectedIndex = (this.atmSelectedIndex - 1 + ATM_ACTION_COUNT) % ATM_ACTION_COUNT;
      this.emit({ type: "ui-move" });
    } else if (input.justPressed.down) {
      this.atmSelectedIndex = (this.atmSelectedIndex + 1) % ATM_ACTION_COUNT;
      this.emit({ type: "ui-move" });
    } else if (input.justPressed.confirm) {
      this.executeAtmAction(this.atmSelectedIndex);
    }
  }

  // ============================================================================
  // World Simulation Subsystems
  // ============================================================================

  private updatePlayerMovement(dt: number, input: InputSnapshot): void {
    // Gamepad right-stick look
    const aimX = Number.isFinite(input.aimX) ? input.aimX : 0;
    const aimY = Number.isFinite(input.aimY) ? input.aimY : 0;
    if (Math.abs(aimX) > 0.001 || Math.abs(aimY) > 0.001) {
      this.playerYaw = wrapAngleRad(this.playerYaw + aimX * GAMEPAD_LOOK_SENSITIVITY * dt);
      this.playerPitch = Math.max(
        -MAX_PITCH_RAD,
        Math.min(MAX_PITCH_RAD, this.playerPitch - aimY * GAMEPAD_LOOK_SENSITIVITY * dt),
      );
    }

    const forwardInput = Number.isFinite(input.moveY) ? -input.moveY : 0; // moveY < 0 is forward (W / LS Up)
    const strafeInput = Number.isFinite(input.moveX) ? input.moveX : 0;
    const inputMag = Math.hypot(forwardInput, strafeInput);

    let maxSpeed = WALK_SPEED;
    if (this.ridingSkateboard) {
      maxSpeed = input.held.triggerLeft ? SKATEBOARD_PUSH_SPEED : SKATEBOARD_CRUISE_SPEED;
    } else if (this.isCrouching) {
      maxSpeed = CROUCH_SPEED;
    } else if (input.held.triggerLeft) {
      maxSpeed = SPRINT_SPEED;
    }

    if (inputMag > 0.01) {
      const normFwd = forwardInput / Math.max(1, inputMag);
      const normStrafe = strafeInput / Math.max(1, inputMag);
      const sinYaw = Math.sin(this.playerYaw);
      const cosYaw = Math.cos(this.playerYaw);

      const moveWorldX = sinYaw * normFwd + cosYaw * normStrafe;
      const moveWorldZ = cosYaw * normFwd - sinYaw * normStrafe;

      const nextX = this.playerX + moveWorldX * maxSpeed * dt;
      const nextZ = this.playerZ + moveWorldZ * maxSpeed * dt;
      const resolved = resolvePlayerCollision(nextX, nextZ, PLAYER_RADIUS, this.sweatshopUnlocked);

      const dx = resolved.x - this.playerX;
      const dz = resolved.z - this.playerZ;
      this.playerX = resolved.x;
      this.playerZ = resolved.z;
      this.playerSpeed = dt > 0 ? Math.hypot(dx, dz) / dt : 0;

      if (this.isGrounded) {
        this.viewBobPhase = wrapPhase(
          this.viewBobPhase + dt * (this.ridingSkateboard ? 5.5 : this.playerSpeed * 2.1),
        );
      }
    } else {
      this.playerSpeed = 0;
    }

    // Jump / Ollie
    if (input.justPressed.actionPrimary && this.isGrounded && !this.interactLockUntilRelease) {
      this.playerVy = this.ridingSkateboard ? OLLIE_IMPULSE : JUMP_IMPULSE;
      this.isGrounded = false;
      this.emit({ type: "jump", onSkateboard: this.ridingSkateboard });
    }

    if (!this.isGrounded || this.playerY > 0) {
      this.playerVy -= GRAVITY * dt;
      this.playerY += this.playerVy * dt;
      if (this.playerY <= 0) {
        this.playerY = 0;
        this.playerVy = 0;
        this.isGrounded = true;
      }
    }

    if (this.viewActionTimer > 0) {
      this.viewActionTimer = Math.max(0, this.viewActionTimer - dt);
      if (this.viewActionTimer === 0) {
        this.viewActionKind = "none";
      }
    }
  }

  private updateClock(dt: number): void {
    if (this.timeMinutes >= FREEZE_MINUTE) {
      this.timeMinutes = FREEZE_MINUTE;
      return;
    }
    const wasCurfew = this.timeMinutes >= CURFEW_START_MINUTE;
    this.timeMinutes = Math.min(
      FREEZE_MINUTE,
      this.timeMinutes + dt * GAME_MINUTES_PER_REAL_SECOND,
    );
    const isNowCurfew = this.timeMinutes >= CURFEW_START_MINUTE;

    if (!wasCurfew && isNowCurfew) {
      this.showToast("9:00 PM CURFEW! Watch for police — deals pay +20% bonus!", 5.0);
    } else if (this.timeMinutes >= FREEZE_MINUTE) {
      this.showToast("4:00 AM Late Night Freeze — sleep in the Motel Bed to advance the day.", 5.0);
    }
  }

  private updateGrowPots(dt: number): void {
    for (const pot of this.pots) {
      if (
        !pot.unlocked ||
        pot.stage === "empty" ||
        pot.stage === "soiled" ||
        pot.stage === "mature"
      ) {
        continue;
      }
      pot.waterLevel = Math.max(0, pot.waterLevel - dt * 0.008);
      const speedFactor = pot.waterLevel > 0.05 ? 1.0 : 0.2;
      pot.growthProgress = Math.min(1, pot.growthProgress + (dt / GROW_DURATION_SEC) * speedFactor);

      if (pot.growthProgress >= 1) {
        pot.stage = "mature";
      } else if (pot.growthProgress >= 0.55) {
        pot.stage = "vegetative";
      } else if (pot.growthProgress >= 0.25) {
        pot.stage = "sprout";
      } else {
        pot.stage = "seedling";
      }
    }
  }

  private updateDeadDrops(dt: number): void {
    for (const drop of this.deadDrops) {
      if (drop.readyInSec > 0) {
        drop.readyInSec = Math.max(0, drop.readyInSec - dt);
        if (drop.readyInSec === 0 && Object.keys(drop.pendingSeeds).length > 0) {
          drop.hasLoot = true;
          this.emit({ type: "dead-drop-ready", dropName: drop.name });
          this.pushMessage({
            threadId: "albert",
            senderName: "Albert Hoover",
            threadKind: "supplier",
            text: `Your seeds are stashed at ${drop.name}. Go grab 'em!`,
            unread: true,
          });
          this.showToast(`Dead Drop Ready: ${drop.name}!`);
        }
      }
    }
  }

  private updateCustomers(dt: number): void {
    for (const customer of this.customers) {
      if (customer.effectTimerSec > 0) {
        customer.effectTimerSec = Math.max(0, customer.effectTimerSec - dt);
        if (customer.effectTimerSec === 0) {
          customer.activeEffects = [];
        }
      }
      if (customer.activeEffects.includes("energizing")) {
        customer.walkPhase = wrapPhase(customer.walkPhase + dt * 11);
      } else {
        customer.walkPhase = wrapPhase(customer.walkPhase + dt * 1.4);
      }
    }
  }

  private updatePolice(dt: number): void {
    const isCurfew = this.timeMinutes >= CURFEW_START_MINUTE;
    const dayPhase = getDayPhaseForMinute(this.timeMinutes);
    const playerIndoors = isIndoorsAt(this.playerX, this.playerZ);

    // Move Police Cruiser along outer ring
    const cruiserTarget =
      POLICE_CRUISER_WAYPOINTS[this.policeCruiser.waypointIndex % POLICE_CRUISER_WAYPOINTS.length];
    if (cruiserTarget) {
      const cdx = cruiserTarget.x - this.policeCruiser.x;
      const cdz = cruiserTarget.z - this.policeCruiser.z;
      const cdist = Math.hypot(cdx, cdz);
      const cruiserSpeed = this.policeWantedLevel >= 2 ? 7.8 : 5.2;
      if (cdist < 0.7) {
        this.policeCruiser.waypointIndex =
          (this.policeCruiser.waypointIndex + 1) % POLICE_CRUISER_WAYPOINTS.length;
      } else {
        this.policeCruiser.x += (cdx / cdist) * cruiserSpeed * dt;
        this.policeCruiser.z += (cdz / cdist) * cruiserSpeed * dt;
        this.policeCruiser.yaw = Math.atan2(cdx, cdz);
      }
    }
    this.policeCruiser.sirenActive = isCurfew || this.policeWantedLevel >= 1;
    this.policeCruiser.lightPhase = wrapPhase(
      this.policeCruiser.lightPhase + dt * (this.policeWantedLevel >= 2 ? 12 : 5),
    );

    let anyOfficerSpottedPlayer = false;
    let anyOfficerSearchingPlayer = false;
    const prevWanted = this.policeWantedLevel;

    for (const officer of this.policeOfficers) {
      officer.flashlightOn = isCurfew || dayPhase === "dusk";

      const dxToPlayer = this.playerX - officer.x;
      const dzToPlayer = this.playerZ - officer.z;
      const distToPlayer = Math.hypot(dxToPlayer, dzToPlayer);
      const sightRange = this.isCrouching ? 8.5 : 14.5;

      let canSeePlayer = false;
      if (
        (isCurfew || this.policeWantedLevel >= 1) &&
        !playerIndoors &&
        distToPlayer < sightRange
      ) {
        const angleToPlayer = Math.atan2(dxToPlayer, dzToPlayer);
        const angleDiff = Math.abs(
          Math.atan2(Math.sin(angleToPlayer - officer.yaw), Math.cos(angleToPlayer - officer.yaw)),
        );
        const fovHalfAngle = officer.alertState === "pursuit" ? Math.PI : 1.05;
        if (angleDiff <= fovHalfAngle || distToPlayer < 3.5) {
          canSeePlayer = hasLineOfSight(
            officer.x,
            officer.z,
            this.playerX,
            this.playerZ,
            this.sweatshopUnlocked,
          );
        }
      }

      if (canSeePlayer) {
        anyOfficerSpottedPlayer = true;
        const gainRate = distToPlayer < 5 ? 1.35 : 0.72;
        officer.awareness = Math.min(1, officer.awareness + dt * gainRate);
        if (officer.awareness >= 0.85 || this.policeWantedLevel >= 2) {
          officer.alertState = "pursuit";
          this.policeWantedLevel = 2;
          this.policeHeatTimer = POLICE_HEAT_DURATION_SEC;
        } else if (officer.awareness >= 0.35) {
          officer.alertState = "suspicious";
          this.policeWantedLevel = Math.max(this.policeWantedLevel, 1);
          this.policeHeatTimer = Math.max(this.policeHeatTimer, 10);
        }
      } else {
        officer.awareness = Math.max(0, officer.awareness - dt * 0.22);
        if (this.policeWantedLevel === 0) {
          officer.alertState = "patrol";
        } else if (officer.alertState === "pursuit" && officer.awareness <= 0.05) {
          officer.alertState = "searching";
        }
      }

      // Movement: pursue player if wanted & outdoor, else walk patrol route
      if (
        (officer.alertState === "pursuit" || officer.alertState === "searching") &&
        !playerIndoors &&
        canSeePlayer
      ) {
        if (distToPlayer > 1.8) {
          const pursueSpeed = 4.9;
          const nx = officer.x + (dxToPlayer / distToPlayer) * pursueSpeed * dt;
          const nz = officer.z + (dzToPlayer / distToPlayer) * pursueSpeed * dt;
          const resolved = resolvePlayerCollision(nx, nz, 0.38, this.sweatshopUnlocked);
          officer.x = resolved.x;
          officer.z = resolved.z;
          officer.yaw = Math.atan2(dxToPlayer, dzToPlayer);
          officer.walkPhase = wrapPhase(officer.walkPhase + dt * 9);
        } else {
          officer.yaw = Math.atan2(dxToPlayer, dzToPlayer);
        }
        if (distToPlayer <= 2.65) {
          anyOfficerSearchingPlayer = true;
        }
      } else {
        const wp = officer.patrol[officer.waypointIndex % officer.patrol.length];
        if (wp) {
          const wdx = wp.x - officer.x;
          const wdz = wp.z - officer.z;
          const wdist = Math.hypot(wdx, wdz);
          const patrolSpeed = 2.35;
          if (wdist < 0.5) {
            officer.waypointIndex = (officer.waypointIndex + 1) % officer.patrol.length;
          } else {
            const nx = officer.x + (wdx / wdist) * patrolSpeed * dt;
            const nz = officer.z + (wdz / wdist) * patrolSpeed * dt;
            const resolved = resolvePlayerCollision(nx, nz, 0.38, this.sweatshopUnlocked);
            officer.x = resolved.x;
            officer.z = resolved.z;
            officer.yaw = Math.atan2(wdx, wdz);
            officer.walkPhase = wrapPhase(officer.walkPhase + dt * 4.8);
          }
        }
      }
    }

    if (this.policeWantedLevel > prevWanted) {
      this.emit({ type: "police-alert", level: this.policeWantedLevel });
      this.showToast(
        this.policeWantedLevel >= 2
          ? "WANTED! Break line of sight behind a building or dumpster!"
          : "Police spotted you during curfew — stay out of sight!",
        4.0,
      );
    }

    if (anyOfficerSearchingPlayer) {
      this.bodySearchProgress = Math.min(
        1,
        this.bodySearchProgress + dt / BODY_SEARCH_DURATION_SEC,
      );
      if (this.bodySearchProgress >= 1) {
        this.handlePlayerBusted();
        return;
      }
    } else {
      this.bodySearchProgress = Math.max(0, this.bodySearchProgress - dt * 1.4);
    }

    if (!anyOfficerSpottedPlayer && this.policeWantedLevel > 0) {
      const decayMultiplier = playerIndoors ? 2.2 : 1.0;
      this.policeHeatTimer = Math.max(0, this.policeHeatTimer - dt * decayMultiplier);
      if (this.policeHeatTimer === 0) {
        this.policeWantedLevel = 0;
        for (const officer of this.policeOfficers) {
          officer.alertState = "patrol";
          officer.awareness = 0;
        }
        this.showToast("Lost the cops! Heat cleared.");
      }
    }
  }

  private handlePlayerBusted(): void {
    const fine = Math.min(MAX_POLICE_FINE, Math.floor(this.cash * 0.5));
    this.cash = Math.max(0, this.cash - fine);
    this.dailyStats.bustedCount += 1;

    // Confiscate illicit buds/packaged on person (never tools, soil, seeds, ingredients, or upgrades)
    for (let i = 0; i < this.hotbar.length; i += 1) {
      const slot = this.hotbar[i];
      if (slot && (slot.category === "bud" || slot.category === "packaged")) {
        this.hotbar[i] = null;
      }
    }
    this.overflowItems = this.overflowItems.filter(
      (item) => item.category !== "bud" && item.category !== "packaged",
    );
    // Refill freed slots from safe overflow items
    for (let i = 0; i < this.hotbar.length; i += 1) {
      if (this.hotbar[i] === null && this.overflowItems.length > 0) {
        this.hotbar[i] = this.overflowItems.shift() ?? null;
      }
    }

    this.policeWantedLevel = 0;
    this.policeHeatTimer = 0;
    this.bodySearchProgress = 0;
    for (const officer of this.policeOfficers) {
      officer.alertState = "patrol";
      officer.awareness = 0;
    }

    this.resetPlayerToMotel();
    this.emit({ type: "busted", fine });
    this.showToast(
      `BUSTED! Fined $${String(fine)} and returned to Motel Room #1. Bank funds safe.`,
      5.5,
    );
    this.ensureAntiSoftlockSafetyNet();
    this.persistSave();
  }

  // ============================================================================
  // Contextual Interactions
  // ============================================================================

  private considerInteractCandidate(
    px: number,
    pz: number,
    fwdX: number,
    fwdZ: number,
    tx: number,
    tz: number,
    maxRange: number,
    kind: InteractPrompt["kind"],
    index: number,
  ): void {
    const dx = tx - px;
    const dz = tz - pz;
    const distSq = dx * dx + dz * dz;
    if (distSq > maxRange * maxRange) {
      return;
    }
    const dist = Math.sqrt(distSq);
    const dirDot = dist > 0.05 ? (dx * fwdX + dz * fwdZ) / dist : 1;
    if (dirDot < 0.15 && dist > 1.35) {
      return;
    }
    const score = dist - dirDot * 1.1;
    if (score < this.interactBest.score) {
      this.interactBest.score = score;
      this.interactBest.kind = kind;
      this.interactBest.index = index;
    }
  }

  private resetInteractBest(): void {
    this.interactBest.score = Number.POSITIVE_INFINITY;
    this.interactBest.kind = "none";
    this.interactBest.index = -1;
  }

  private refreshInteractPrompt(): void {
    const px = this.playerX;
    const pz = this.playerZ;
    const fwdX = Math.sin(this.playerYaw);
    const fwdZ = Math.cos(this.playerYaw);

    this.resetInteractBest();

    // 1. Grow Pots
    for (let i = 0; i < this.pots.length; i += 1) {
      const pot = this.pots[i];
      if (pot?.unlocked) {
        this.considerInteractCandidate(
          px,
          pz,
          fwdX,
          fwdZ,
          pot.x,
          pot.z,
          INTERACT_RANGE,
          "grow-pot",
          i,
        );
      }
    }

    // 2. Mixing Stations
    for (let i = 0; i < MIXING_STATIONS.length; i += 1) {
      const station = MIXING_STATIONS[i];
      if (!station || (station.location === "sweatshop" && !this.sweatshopUnlocked)) {
        continue;
      }
      this.considerInteractCandidate(
        px,
        pz,
        fwdX,
        fwdZ,
        station.x,
        station.z,
        INTERACT_RANGE,
        "mixing-station",
        i,
      );
    }

    // 3. Packaging Stations
    for (let i = 0; i < PACKAGING_STATIONS.length; i += 1) {
      const station = PACKAGING_STATIONS[i];
      if (!station || (station.location === "sweatshop" && !this.sweatshopUnlocked)) {
        continue;
      }
      this.considerInteractCandidate(
        px,
        pz,
        fwdX,
        fwdZ,
        station.x,
        station.z,
        INTERACT_RANGE,
        "packaging-station",
        i,
      );
    }

    // 4. Motel Bed
    this.considerInteractCandidate(
      px,
      pz,
      fwdX,
      fwdZ,
      MOTEL_BED_SPOT.x,
      MOTEL_BED_SPOT.z,
      INTERACT_RANGE,
      "bed",
      0,
    );

    // 5. Gas-Mart & Hardware Counter
    this.considerInteractCandidate(
      px,
      pz,
      fwdX,
      fwdZ,
      SHOP_COUNTER_SPOT.x,
      SHOP_COUNTER_SPOT.z,
      INTERACT_RANGE + 0.6,
      "shop",
      0,
    );

    // 6. ATM Kiosk
    this.considerInteractCandidate(
      px,
      pz,
      fwdX,
      fwdZ,
      ATM_KIOSK_SPOT.x,
      ATM_KIOSK_SPOT.z,
      INTERACT_RANGE + 0.4,
      "atm",
      0,
    );

    // 7. Dead Drops
    for (let i = 0; i < this.deadDrops.length; i += 1) {
      const drop = this.deadDrops[i];
      if (drop) {
        this.considerInteractCandidate(
          px,
          pz,
          fwdX,
          fwdZ,
          drop.x,
          drop.z,
          INTERACT_RANGE + 0.4,
          "dead-drop",
          i,
        );
      }
    }

    // 8. Sweatshop Locked Door
    if (!this.sweatshopUnlocked) {
      this.considerInteractCandidate(
        px,
        pz,
        fwdX,
        fwdZ,
        SWEATSHOP_DOOR_SPOT.x,
        SWEATSHOP_DOOR_SPOT.z,
        INTERACT_RANGE + 0.5,
        "sweatshop-door",
        0,
      );
    }

    // 9. Customers
    for (let i = 0; i < this.customers.length; i += 1) {
      const customer = this.customers[i];
      if (customer?.unlocked) {
        this.considerInteractCandidate(
          px,
          pz,
          fwdX,
          fwdZ,
          customer.x,
          customer.z,
          INTERACT_RANGE + 0.4,
          "customer",
          i,
        );
      }
    }

    const bestKind = this.interactBest.kind;
    const bestIndex = this.interactBest.index;
    if (bestKind === "none") {
      this.prompt = null;
      return;
    }

    switch (bestKind) {
      case "grow-pot": {
        const pot = this.pots[bestIndex];
        if (!pot) {
          this.prompt = null;
          return;
        }
        let actionLabel: string;
        let subLabel: string;
        let requiresHold = true;
        let canAct: boolean;

        if (pot.stage === "empty") {
          const soilIdx = this.findItemSlotIndex((i) => i.category === "soil");
          canAct = this.isValidItemSlot(soilIdx);
          actionLabel = canAct ? "Hold to Pour Soil" : "Need Soil (Buy at Gas-Mart)";
          subLabel = "Empty Grow Pot";
        } else if (pot.stage === "soiled") {
          const seedIdx = this.findItemSlotIndex((i) => i.category === "seed");
          canAct = this.isValidItemSlot(seedIdx);
          const seedItem = canAct ? this.getItemAtSlot(seedIdx) : null;
          actionLabel = canAct
            ? `Hold to Plant ${seedItem?.shortLabel ?? "Seed"}`
            : "Need Seeds (Order on Phone)";
          subLabel = `Soil Ready (${String(pot.soilUsesLeft)} uses)`;
        } else if (pot.stage === "mature") {
          canAct = true;
          const def = pot.baseStrainId ? getBaseStrainDef(pot.baseStrainId) : null;
          actionLabel = `Hold to Harvest (+${String(HARVEST_YIELD_BUDS)} Buds)`;
          subLabel = `${def?.name ?? "Plant"} — 100% Mature!`;
        } else {
          const needsWater = pot.waterLevel < 0.92;
          canAct = needsWater;
          const pct = Math.round(pot.growthProgress * 100);
          const waterPct = Math.round(pot.waterLevel * 100);
          actionLabel = needsWater ? "Hold to Water Plant" : "Well Watered — Growing";
          subLabel = `${pot.stage.toUpperCase()} ${String(pct)}% • Water ${String(waterPct)}%`;
          requiresHold = needsWater;
        }

        this.prompt = {
          kind: "grow-pot",
          targetId: pot.id,
          title: pot.location === "motel" ? "Motel Grow Pot" : "Sweatshop Grow Pot",
          actionLabel,
          subLabel,
          progress: this.holdInteractTargetId === pot.id ? this.holdInteractProgress : 0,
          requiresHold,
          canAct,
        };
        return;
      }
      case "mixing-station": {
        const station = MIXING_STATIONS[bestIndex];
        if (!station) {
          this.prompt = null;
          return;
        }
        this.prompt = {
          kind: "mixing-station",
          targetId: station.id,
          title: "Mixing Station",
          actionLabel: "Open Strain Mixer",
          subLabel: "Combine Buds + Grocery Additives",
          progress: 0,
          requiresHold: false,
          canAct: true,
        };
        return;
      }
      case "packaging-station": {
        const station = PACKAGING_STATIONS[bestIndex];
        if (!station) {
          this.prompt = null;
          return;
        }
        this.prompt = {
          kind: "packaging-station",
          targetId: station.id,
          title: "Packaging Station",
          actionLabel: "Open Packager",
          subLabel: "Bag (1×) or Jar (5×) Buds for Deals",
          progress: 0,
          requiresHold: false,
          canAct: true,
        };
        return;
      }
      case "bed": {
        this.prompt = {
          kind: "bed",
          targetId: MOTEL_BED_SPOT.id,
          title: "Motel Bed",
          actionLabel: "Sleep & End Day",
          subLabel: `Advance to Day ${String(this.day + 1)} (7:00 AM) & Save`,
          progress: 0,
          requiresHold: false,
          canAct: true,
        };
        return;
      }
      case "shop": {
        this.prompt = {
          kind: "shop",
          targetId: SHOP_COUNTER_SPOT.id,
          title: "Gas-Mart & Hardware",
          actionLabel: "Browse Supplies & Mixers",
          subLabel: `Cash: $${String(this.cash)}`,
          progress: 0,
          requiresHold: false,
          canAct: true,
        };
        return;
      }
      case "atm": {
        this.prompt = {
          kind: "atm",
          targetId: ATM_KIOSK_SPOT.id,
          title: "Hyland Point ATM",
          actionLabel: "Use ATM (Deposit / Withdraw)",
          subLabel: `Cash $${String(this.cash)} • Bank $${String(this.bank)}`,
          progress: 0,
          requiresHold: false,
          canAct: true,
        };
        return;
      }
      case "dead-drop": {
        const drop = this.deadDrops[bestIndex];
        if (!drop) {
          this.prompt = null;
          return;
        }
        this.prompt = {
          kind: "dead-drop",
          targetId: drop.id,
          title: drop.name,
          actionLabel: drop.hasLoot
            ? "Collect Seed Delivery"
            : drop.readyInSec > 0
              ? `Delivery Arriving (${String(Math.ceil(drop.readyInSec))}s)`
              : "Empty Wall Stash",
          subLabel: drop.hasLoot ? "Albert Hoover's Drop Ready!" : "Order seeds via Smartphone",
          progress: 0,
          requiresHold: false,
          canAct: drop.hasLoot,
        };
        return;
      }
      case "sweatshop-door": {
        const rankOk = isRankUnlocked(this.getCachedRankDef().id, "street-rat-3");
        const canBuyHere = rankOk && this.cash >= 500;
        this.prompt = {
          kind: "sweatshop-door",
          targetId: SWEATSHOP_DOOR_SPOT.id,
          title: "The Sweatshop (Locked)",
          actionLabel: canBuyHere
            ? "Unlock Sweatshop ($500)"
            : "Requires Street Rat III & $500 Key",
          subLabel: "+4 Grow Pots & Extra Stations",
          progress: 0,
          requiresHold: false,
          canAct: canBuyHere,
        };
        return;
      }
      case "customer": {
        const customer = this.customers[bestIndex];
        if (!customer) {
          this.prompt = null;
          return;
        }
        let deal: MutableDealOffer | null = null;
        if (customer.activeDealId) {
          for (let i = 0; i < this.deals.length; i += 1) {
            const d = this.deals[i];
            if (d && d.id === customer.activeDealId && d.status === "accepted") {
              deal = d;
              break;
            }
          }
        }
        this.prompt = {
          kind: "customer",
          targetId: customer.id,
          title: customer.name,
          actionLabel: deal
            ? `Complete Deal (${String(deal.quantity)}x ${deal.strainName})`
            : "Talk / Offer Sample",
          subLabel: deal
            ? `Payout: $${String(deal.offeredPrice)}${this.timeMinutes >= CURFEW_START_MINUTE ? " (+20% Curfew!)" : ""}`
            : `Likes ${customer.favoriteEffect} • Trust ${String(customer.relationship)}%`,
          progress: 0,
          requiresHold: false,
          canAct: true,
        };
        return;
      }
    }
  }

  private updateInteraction(dt: number, input: InputSnapshot): void {
    const prompt = this.prompt;
    if (!prompt || !prompt.canAct || this.interactLockUntilRelease) {
      this.holdInteractProgress = 0;
      this.holdInteractTargetId = null;
      return;
    }

    const interactHeld = input.held.triggerRight || input.held.actionSecondary;
    const interactPressed = input.justPressed.triggerRight || input.justPressed.actionSecondary;

    if (prompt.requiresHold) {
      if (interactHeld) {
        if (this.holdInteractTargetId !== prompt.targetId) {
          this.holdInteractTargetId = prompt.targetId;
          this.holdInteractProgress = 0;
        }
        this.holdInteractProgress = Math.min(
          1,
          this.holdInteractProgress + dt / HOLD_INTERACT_DURATION_SEC,
        );
        if (this.holdInteractProgress >= 1) {
          this.executeGrowPotAction(prompt.targetId);
          this.holdInteractProgress = 0;
          this.holdInteractTargetId = null;
          this.interactLockUntilRelease = true;
        }
      } else {
        this.holdInteractProgress = 0;
        this.holdInteractTargetId = null;
      }
      return;
    }

    this.holdInteractProgress = 0;
    this.holdInteractTargetId = null;

    if (!interactPressed) {
      return;
    }

    switch (prompt.kind) {
      case "mixing-station":
        this.openOverlay("mixing");
        break;
      case "packaging-station":
        this.openOverlay("packaging");
        break;
      case "bed":
        this.sleepAndAdvanceDay();
        break;
      case "shop":
        this.openOverlay("shop");
        break;
      case "atm":
        this.openOverlay("atm");
        break;
      case "dead-drop":
        this.lootDeadDrop(prompt.targetId);
        break;
      case "sweatshop-door":
        this.unlockSweatshopDirect();
        break;
      case "customer": {
        const cust = this.customers.find((c) => c.id === prompt.targetId);
        if (cust) {
          cust.yaw = Math.atan2(this.playerX - cust.x, this.playerZ - cust.z);
        }
        this.dialogueCustomerId = prompt.targetId;
        this.dialogueSelectedOption = 0;
        this.openOverlay("dialogue");
        break;
      }
      case "grow-pot":
      case "none":
        break;
    }
  }

  private executeGrowPotAction(potId: string): void {
    const pot = this.pots.find((p) => p.id === potId);
    if (!pot || !pot.unlocked) {
      return;
    }

    if (pot.stage === "empty") {
      const soilIdx = this.findItemSlotIndex((i) => i.category === "soil");
      const soilItem = this.isValidItemSlot(soilIdx) ? this.getItemAtSlot(soilIdx) : null;
      if (!soilItem || !this.consumeSlotQuantity(soilIdx, 1)) {
        this.showToast("Out of soil! Buy Lenny's Soil at Gas-Mart.");
        return;
      }
      const uses = soilItem.id === "soil:long-life" ? 3 : 1;
      pot.stage = "soiled";
      pot.soilUsesLeft = uses;
      pot.waterLevel = 0.2;
      this.viewActionKind = "soil";
      this.viewActionTimer = 0.45;
      this.emit({ type: "soil-pour", x: pot.x, y: pot.y, z: pot.z });
      this.showToast(`Poured ${soilItem.name} (${String(uses)} grow uses).`);
      return;
    }

    if (pot.stage === "soiled") {
      const seedIdx = this.findItemSlotIndex((i) => i.category === "seed");
      const seedItem = this.isValidItemSlot(seedIdx) ? this.getItemAtSlot(seedIdx) : null;
      if (!seedItem?.baseStrainId || !this.consumeSlotQuantity(seedIdx, 1)) {
        this.showToast("No seeds! Order more from Albert Hoover on your Smartphone.");
        return;
      }
      const baseId = seedItem.baseStrainId;
      pot.stage = "seedling";
      pot.baseStrainId = baseId;
      pot.growthProgress = 0.04;
      pot.waterLevel = Math.max(pot.waterLevel, 0.45);
      this.viewActionKind = "soil";
      this.viewActionTimer = 0.45;
      this.emit({ type: "soil-pour", x: pot.x, y: pot.y, z: pot.z });
      this.showToast(`Planted ${getBaseStrainDef(baseId).name}! Hold to water.`);
      return;
    }

    if (pot.stage === "mature") {
      const baseId = pot.baseStrainId ?? "og-kush";
      this.addItemByKey(`bud:${baseId}`, HARVEST_YIELD_BUDS, true);
      this.dailyStats.budsHarvested += HARVEST_YIELD_BUDS;
      pot.soilUsesLeft = Math.max(0, pot.soilUsesLeft - 1);
      pot.stage = pot.soilUsesLeft > 0 ? "soiled" : "empty";
      pot.baseStrainId = null;
      pot.growthProgress = 0;
      pot.waterLevel = 0;
      this.viewActionKind = "trim";
      this.viewActionTimer = 0.5;
      this.emit({
        type: "plant-harvest",
        x: pot.x,
        y: pot.y,
        z: pot.z,
        count: HARVEST_YIELD_BUDS,
      });
      this.awardXp(15);
      this.showToast(
        `Harvested +${String(HARVEST_YIELD_BUDS)} ${getBaseStrainDef(baseId).name} Buds!`,
      );
      return;
    }

    // Watering growing plant
    pot.waterLevel = 1.0;
    this.viewActionKind = "water";
    this.viewActionTimer = 0.5;
    this.emit({ type: "water-splash", x: pot.x, y: pot.y, z: pot.z });
    this.showToast("Watered plant to 100%! Growing at full speed.");
  }

  private lootDeadDrop(dropId: string): void {
    const drop = this.deadDrops.find((d) => d.id === dropId);
    if (!drop || !drop.hasLoot) {
      return;
    }
    let total = 0;
    for (const [baseId, qty] of Object.entries(drop.pendingSeeds)) {
      if (qty && qty > 0) {
        this.addItemByKey(`seed:${baseId}`, qty);
        total += qty;
      }
    }
    drop.pendingSeeds = {};
    drop.hasLoot = false;
    drop.readyInSec = 0;
    this.emit({ type: "dead-drop-looted", totalSeeds: total });
    this.showToast(`Collected ${String(total)} seeds from ${drop.name}!`);
    this.persistSave();
  }

  private unlockSweatshopDirect(): void {
    const currentRank = getRankDefByXp(this.xp).id;
    if (!isRankUnlocked(currentRank, "street-rat-3")) {
      this.showToast("Reach Street Rat III rank first to unlock The Sweatshop!");
      return;
    }
    if (this.cash < 500) {
      this.showToast("Need $500 cash to unlock The Sweatshop.");
      return;
    }
    this.cash -= 500;
    this.grantSweatshopUnlock();
    this.emit({ type: "shop-buy", itemName: "Sweatshop Key", cost: 500 });
  }

  private grantSweatshopUnlock(): void {
    this.sweatshopUnlocked = true;
    for (const pot of this.pots) {
      if (pot.location === "sweatshop") {
        pot.unlocked = true;
      }
    }
    this.awardXp(60);
    this.showToast("The Sweatshop is OPEN! +4 Grow Pots & extra stations unlocked!", 5.5);
    this.persistSave();
  }

  private sleepAndAdvanceDay(): void {
    const nextDay = this.day + 1;
    const rank = getRankDefByXp(this.xp);
    let headline = "Steady Hustle in Northtown";
    if (this.dailyStats.bustedCount > 0) {
      headline = "Close Brushes with Hyland Point PD";
    } else if (this.dailyStats.strainsDiscovered > 0) {
      headline = "Mad Botanist Breakthrough!";
    } else if (this.dailyStats.cashEarned >= 200) {
      headline = "Big Cash Day on the Block!";
    }

    this.daySummary = {
      dayNumber: this.day,
      dealsCompleted: this.dailyStats.dealsCompleted,
      cashEarned: this.dailyStats.cashEarned,
      curfewBonusEarned: this.dailyStats.curfewBonusEarned,
      budsHarvested: this.dailyStats.budsHarvested,
      strainsDiscovered: this.dailyStats.strainsDiscovered,
      xpEarned: this.dailyStats.xpEarned,
      rankTitle: rank.title,
      bustedCount: this.dailyStats.bustedCount,
      headline,
    };

    // Grow overnight bump on planted pots so sleeping feels rewarding
    for (const pot of this.pots) {
      if (
        pot.unlocked &&
        pot.stage !== "empty" &&
        pot.stage !== "soiled" &&
        pot.stage !== "mature"
      ) {
        pot.growthProgress = Math.min(1, pot.growthProgress + 0.35);
        pot.stage =
          pot.growthProgress >= 1 ? "mature" : pot.growthProgress >= 0.55 ? "vegetative" : "sprout";
      }
    }

    this.mode = "day-summary";
    this.activeOverlay = "none";
    this.emit({ type: "sleep-advance", nextDay });
  }

  // ============================================================================
  // Overlay & Click Callbacks (Used by Controller Input, HUD Clicks & Tests)
  // ============================================================================

  public activateTitleOption(index = this.titleSelectedIndex): void {
    if (this.hasSaveGame) {
      if (index === 0) {
        this.continueSave();
      } else if (index === 1) {
        this.startGame(true);
      } else {
        this.returnToLauncherRequested = true;
      }
      return;
    }
    if (index === 0) {
      this.startGame(true);
    } else {
      this.returnToLauncherRequested = true;
    }
  }

  public activatePauseOption(index = this.pauseSelectedIndex): void {
    if (index === 0) {
      this.mode = "playing";
      this.interactLockUntilRelease = true;
      this.emit({ type: "ui-confirm" });
    } else if (index === 1) {
      this.resetEmpire();
    } else {
      this.persistSave();
      this.returnToLauncherRequested = true;
    }
  }

  public openOverlay(overlay: ActiveOverlay): void {
    this.activeOverlay = overlay;
    this.holdInteractProgress = 0;
    this.holdInteractTargetId = null;
    if (overlay === "phone") {
      this.markActiveThreadRead();
    } else if (overlay === "mixing") {
      this.mixingColumn = 0;
      this.mixingSelectedBudIndex = 0;
      this.mixingSelectedIngredientIndex = 0;
    } else if (overlay === "packaging") {
      this.packagingSelectedBudIndex = 0;
    } else if (overlay === "atm") {
      this.atmSelectedIndex = 0;
    }
    this.emit({ type: "ui-confirm" });
  }

  public closeOverlay(): void {
    if (this.activeOverlay === "none") {
      return;
    }
    this.activeOverlay = "none";
    this.dialogueCustomerId = null;
    this.interactLockUntilRelease = true;
    this.emit({ type: "ui-back" });
    this.refreshInteractPrompt();
  }

  public selectPhoneTab(tab: PhoneTab): void {
    if (this.phoneTab !== tab) {
      this.phoneTab = tab;
      this.emit({ type: "ui-move" });
    }
    if (tab === "messages") {
      this.markActiveThreadRead();
    }
  }

  public selectPhoneThread(index: number): void {
    const threads = getOrderedPhoneThreadIds(this.messages, this.deals);
    if (threads.length === 0) {
      return;
    }
    const clamped = Math.max(0, Math.min(threads.length - 1, index));
    this.phoneSelectedThreadIndex = clamped;
    this.phoneSelectedActionIndex = 0;
    this.markActiveThreadRead();
    this.emit({ type: "ui-move" });
  }

  private markActiveThreadRead(): void {
    const threads = getOrderedPhoneThreadIds(this.messages, this.deals);
    const activeThread = threads[this.phoneSelectedThreadIndex];
    if (!activeThread) {
      return;
    }
    for (let i = 0; i < this.messages.length; i += 1) {
      const msg = this.messages[i];
      if (msg && msg.threadId === activeThread && msg.unread) {
        msg.unread = false;
        this.unreadMessagesCount = Math.max(0, this.unreadMessagesCount - 1);
      }
    }
  }

  public adjustCounterOffer(priceDelta: number, qtyDelta = 0): void {
    if (!Number.isFinite(priceDelta) || !Number.isFinite(qtyDelta)) {
      return;
    }
    const threads = getOrderedPhoneThreadIds(this.messages, this.deals);
    const threadId = threads[this.phoneSelectedThreadIndex];
    if (!threadId) {
      return;
    }
    const deal = this.deals.find((d) => d.customerId === threadId && d.status === "pending");
    if (!deal) {
      return;
    }
    deal.counterQuantity = Math.max(1, Math.min(5, deal.counterQuantity + Math.trunc(qtyDelta)));
    deal.counterPrice = Math.max(10, Math.min(2500, deal.counterPrice + Math.trunc(priceDelta)));
    this.emit({ type: "ui-move" });
  }

  public executePhoneAction(actionIndex = this.phoneSelectedActionIndex): void {
    const threads = getOrderedPhoneThreadIds(this.messages, this.deals);
    const threadId = threads[this.phoneSelectedThreadIndex];
    if (!threadId) {
      return;
    }

    if (threadId === "albert") {
      const strainDef = BASE_STRAINS[this.phoneSupplierSeedIndex] ?? BASE_STRAINS[0];
      if (strainDef) {
        this.orderSupplierSeed(strainDef.id, 2);
      }
      return;
    }

    if (threadId === "uncle-nelson") {
      this.markActiveThreadRead();
      this.emit({ type: "ui-confirm" });
      this.showToast("Uncle Nelson: Mix buds with Chili or Battery to double your profits!");
      return;
    }

    const deal = this.deals.find((d) => d.customerId === threadId && d.status === "pending");
    const customer = this.customers.find((c) => c.id === threadId);
    if (!deal || !customer) {
      this.emit({ type: "ui-back" });
      return;
    }

    if (actionIndex === 0) {
      // "You got it" — accept at offered price
      deal.status = "accepted";
      customer.activeDealId = deal.id;
      customer.waitingForDeal = true;
      this.pushMessage({
        threadId: customer.id,
        senderName: "You",
        threadKind: "customer",
        text: `You got it! On my way with ${String(deal.quantity)}x ${deal.strainName}.`,
        unread: false,
      });
      this.emit({ type: "ui-confirm" });
      this.showToast(
        `Deal scheduled! Meet ${customer.name} at ${getCustomerSpotById(deal.meetupSpotId).name}.`,
      );
      return;
    }

    if (actionIndex === 1) {
      // Counter-Offer evaluation
      const strain = this.strains.find((s) => s.id === deal.strainId);
      const pricePerUnit = deal.counterPrice / Math.max(1, deal.counterQuantity);
      const chance = strain ? computeAcceptanceChance(strain, customer, pricePerUnit, false) : 0.5;
      const accepted = this.nextRandom() <= chance;

      if (accepted) {
        deal.quantity = deal.counterQuantity;
        deal.offeredPrice = deal.counterPrice;
        deal.status = "accepted";
        customer.activeDealId = deal.id;
        customer.waitingForDeal = true;
        this.pushMessage({
          threadId: customer.id,
          senderName: customer.name,
          threadKind: "customer",
          text: `Deal! ${String(deal.quantity)}x for $${String(deal.counterPrice)} works for me. See you soon!`,
          highlightAmount: deal.counterPrice,
          unread: false,
        });
        this.emit({ type: "ui-confirm" });
        this.showToast(
          `${customer.name} accepted ${String(deal.quantity)}x for $${String(deal.counterPrice)}!`,
        );
      } else {
        deal.status = "declined";
        this.pruneOldDeals();
        this.pushMessage({
          threadId: customer.id,
          senderName: customer.name,
          threadKind: "customer",
          text: `$${String(deal.counterPrice)} is too steep for me, maybe next time.`,
          unread: false,
        });
        this.emit({ type: "sample-rejected", customerName: customer.name });
        this.showToast(`${customer.name} declined the counter-offer.`);
      }
      return;
    }

    // Action 2: "Not right now"
    deal.status = "declined";
    this.pruneOldDeals();
    this.pushMessage({
      threadId: customer.id,
      senderName: "You",
      threadKind: "customer",
      text: "Not right now — I'll hit you up later.",
      unread: false,
    });
    this.emit({ type: "ui-back" });
  }

  public toggleProductListed(strainIndex = this.phoneSelectedProductIndex): void {
    const strain = this.strains[strainIndex];
    if (!strain) {
      return;
    }
    this.phoneSelectedProductIndex = strainIndex;
    const nextListed = !strain.listed;
    this.strains[strainIndex] = { ...strain, listed: nextListed };
    this.emit({ type: "ui-confirm" });
    this.showToast(
      nextListed
        ? `Listed ${strain.name} for sale ($${String(strain.askingPrice)}).`
        : `Delisted ${strain.name}.`,
    );
  }

  public adjustProductPrice(delta: number, strainIndex = this.phoneSelectedProductIndex): void {
    if (!Number.isFinite(delta)) {
      return;
    }
    const strain = this.strains[strainIndex];
    if (!strain) {
      return;
    }
    this.phoneSelectedProductIndex = strainIndex;
    const nextPrice = Math.max(10, Math.min(500, strain.askingPrice + Math.trunc(delta)));
    this.strains[strainIndex] = { ...strain, askingPrice: nextPrice };
    this.emit({ type: "ui-move" });
  }

  public selectMixingBud(index: number): void {
    const buds = getBudInventorySlots(this.hotbar, this.overflowItems);
    if (buds.length === 0) {
      this.mixingSelectedBudIndex = 0;
      return;
    }
    const clamped = Math.max(0, Math.min(buds.length - 1, index));
    this.mixingColumn = 0;
    if (this.mixingSelectedBudIndex !== clamped) {
      this.mixingSelectedBudIndex = clamped;
      this.emit({ type: "ui-move" });
    }
  }

  public selectMixingIngredient(index: number): void {
    const ings = getIngredientInventorySlots(this.hotbar, this.overflowItems);
    if (ings.length === 0) {
      this.mixingSelectedIngredientIndex = 0;
      return;
    }
    const clamped = Math.max(0, Math.min(ings.length - 1, index));
    this.mixingColumn = 1;
    if (this.mixingSelectedIngredientIndex !== clamped) {
      this.mixingSelectedIngredientIndex = clamped;
      this.emit({ type: "ui-move" });
    }
  }

  public selectPackagingBud(index: number): void {
    const buds = getBudInventorySlots(this.hotbar, this.overflowItems);
    if (buds.length === 0) {
      this.packagingSelectedBudIndex = 0;
      return;
    }
    const clamped = Math.max(0, Math.min(buds.length - 1, index));
    if (this.packagingSelectedBudIndex !== clamped) {
      this.packagingSelectedBudIndex = clamped;
      this.emit({ type: "ui-move" });
    }
  }

  public selectPackagingMode(mode: "baggie" | "jar"): void {
    if (this.packagingMode !== mode) {
      this.packagingMode = mode;
      this.emit({ type: "ui-move" });
    }
  }

  public orderSupplierSeed(baseStrainId?: BaseStrainId, quantity = 2): boolean {
    const strainDef = baseStrainId
      ? getBaseStrainDef(baseStrainId)
      : (BASE_STRAINS[this.phoneSupplierSeedIndex] ?? BASE_STRAINS[0]);
    if (!strainDef) {
      return false;
    }

    const currentRank = getRankDefByXp(this.xp).id;
    if (!isRankUnlocked(currentRank, strainDef.unlockRank)) {
      this.showToast(`${strainDef.name} seeds unlock at higher rank!`);
      this.emit({ type: "ui-back" });
      return false;
    }

    const safeQty = Number.isFinite(quantity) ? Math.max(1, Math.min(20, Math.floor(quantity))) : 2;

    // Pick an idle dead drop first (Motel Alley Stash, then Taco Alley Stash) before deducting funds
    const drop =
      this.deadDrops.find((d) => !d.hasLoot && d.readyInSec <= 0) ??
      this.deadDrops[0] ??
      this.deadDrops[1];
    if (!drop) {
      return false;
    }

    const totalCost = strainDef.seedPrice * safeQty;
    // Pay from Bank first (electronic order), falling back to Cash if Bank insufficient
    if (this.bank >= totalCost) {
      this.bank -= totalCost;
    } else if (this.cash >= totalCost) {
      this.cash -= totalCost;
    } else if (this.bank + this.cash >= totalCost) {
      const fromBank = this.bank;
      this.bank = 0;
      this.cash -= totalCost - fromBank;
    } else {
      this.showToast(`Need $${String(totalCost)} (Bank or Cash) to order ${strainDef.name} seeds.`);
      this.emit({ type: "ui-back" });
      return false;
    }

    drop.pendingSeeds[strainDef.id] = (drop.pendingSeeds[strainDef.id] ?? 0) + safeQty;
    drop.hasLoot = false;
    drop.readyInSec = DEAD_DROP_DELIVERY_SEC;

    this.pushMessage({
      threadId: "albert",
      senderName: "Albert Hoover",
      threadKind: "supplier",
      text: `Got your order for ${String(safeQty)}x ${strainDef.name} seeds ($${String(totalCost)}). Dropping at ${drop.name} in ${String(DEAD_DROP_DELIVERY_SEC)}s!`,
      highlightAmount: totalCost,
      unread: false,
    });
    this.emit({ type: "shop-buy", itemName: `${strainDef.name} Seeds`, cost: totalCost });
    this.showToast(`Ordered ${String(safeQty)}x ${strainDef.name} seeds — check ${drop.name}!`);
    this.persistSave();
    return true;
  }

  public buyShopItem(index = this.shopSelectedIndex): boolean {
    const item: ShopItemDef | undefined = SHOP_ITEMS[index];
    if (!item) {
      return false;
    }
    this.shopSelectedIndex = index;
    const currentRank = getRankDefByXp(this.xp).id;
    if (!isRankUnlocked(currentRank, item.unlockRank)) {
      this.showToast(`${item.name} requires a higher rank!`);
      this.emit({ type: "ui-back" });
      return false;
    }
    if (item.oneTimeUpgrade === "skateboard" && this.ownsSkateboard) {
      this.showToast("You already own the Street Skateboard!");
      return false;
    }
    if (item.oneTimeUpgrade === "sweatshop" && this.sweatshopUnlocked) {
      this.showToast("The Sweatshop is already unlocked!");
      return false;
    }
    if (this.cash < item.price) {
      this.showToast(`Need $${String(item.price)} cash! Withdraw at the ATM if funds are in Bank.`);
      this.emit({ type: "ui-back" });
      return false;
    }

    this.cash -= item.price;
    if (item.oneTimeUpgrade === "skateboard") {
      this.ownsSkateboard = true;
      this.showToast("Bought Street Skateboard! Press D-Pad Down / 3 to ride!");
    } else if (item.oneTimeUpgrade === "sweatshop") {
      this.grantSweatshopUnlock();
    } else {
      this.addItemByKey(item.itemKey, item.bundleQty);
      this.showToast(`Bought ${item.name} for $${String(item.price)}.`);
    }

    this.emit({ type: "shop-buy", itemName: item.name, cost: item.price });
    this.persistSave();
    return true;
  }

  public executeMix(
    budListIndex = this.mixingSelectedBudIndex,
    ingredientListIndex = this.mixingSelectedIngredientIndex,
  ): StrainDefinition | null {
    const buds = getBudInventorySlots(this.hotbar, this.overflowItems);
    const ings = getIngredientInventorySlots(this.hotbar, this.overflowItems);
    const budEntry = buds[budListIndex];
    const ingEntry = ings[ingredientListIndex];
    if (!budEntry?.item.strainId || !ingEntry?.item.ingredientId) {
      this.showToast("Select both a Bud and a Grocery Ingredient to mix!");
      this.emit({ type: "ui-back" });
      return null;
    }

    const baseStrain = this.strains.find((s) => s.id === budEntry.item.strainId);
    if (!baseStrain) {
      return null;
    }

    const ingId = ingEntry.item.id;
    const ingKey = ingEntry.item.ingredientId;
    if (!this.consumeSlotQuantity(budEntry.slotIndex, 1)) {
      return null;
    }
    // Re-locate ingredient after consuming bud (overflow indices may shift if hotbar pulled from backpack)
    const ingSlotNow = this.findItemSlotIndex((s) => s.id === ingId);
    if (!this.isValidItemSlot(ingSlotNow) || !this.consumeSlotQuantity(ingSlotNow, 1)) {
      // Restore bud if ingredient somehow missing
      this.addItemByKey(budEntry.item.id, 1, true);
      return null;
    }

    const mixed = mixStrain(baseStrain, ingKey, this.day);
    const existing = this.strains.find((s) => s.id === mixed.id);
    const isNew = !existing;
    const resolvedStrain = existing ?? mixed;
    if (isNew) {
      this.strains.push(mixed);
      this.dailyStats.strainsDiscovered += 1;
    }

    this.addItemByKey(`bud:${resolvedStrain.id}`, 1, true);
    this.awardXp(isNew ? 35 : 15);
    this.emit({ type: "strain-mixed", strainName: resolvedStrain.name, isNew });
    this.showToast(
      isNew
        ? `NEW STRAIN DISCOVERED: "${resolvedStrain.name}" ($${String(resolvedStrain.fairPrice)} fair value)!`
        : `Mixed "${resolvedStrain.name}"!`,
      4.8,
    );

    // Clamp indices after consumption
    const nextBuds = getBudInventorySlots(this.hotbar, this.overflowItems);
    const nextIngs = getIngredientInventorySlots(this.hotbar, this.overflowItems);
    this.mixingSelectedBudIndex = Math.min(budListIndex, Math.max(0, nextBuds.length - 1));
    this.mixingSelectedIngredientIndex = Math.min(
      ingredientListIndex,
      Math.max(0, nextIngs.length - 1),
    );
    return resolvedStrain;
  }

  public executePackage(
    budListIndex = this.packagingSelectedBudIndex,
    mode = this.packagingMode,
  ): boolean {
    const buds = getBudInventorySlots(this.hotbar, this.overflowItems);
    const budEntry = buds[budListIndex];
    if (!budEntry?.item.strainId) {
      this.showToast("No unpackaged buds in inventory!");
      this.emit({ type: "ui-back" });
      return false;
    }

    const neededBuds = mode === "jar" ? 5 : 1;
    const pkgKey = mode === "jar" ? "pkg:jar" : "pkg:baggie";
    const pkgSlotIdx = this.findItemSlotIndex((i) => i.id === pkgKey);

    if (budEntry.item.quantity < neededBuds) {
      this.showToast(`Need ${String(neededBuds)} buds to pack a ${mode}!`);
      this.emit({ type: "ui-back" });
      return false;
    }
    if (!this.isValidItemSlot(pkgSlotIdx)) {
      this.showToast(`Out of ${mode === "jar" ? "Glass Jars" : "Baggies"}! Buy more at Gas-Mart.`);
      this.emit({ type: "ui-back" });
      return false;
    }

    const strainId = budEntry.item.strainId;
    if (!this.consumeSlotQuantity(budEntry.slotIndex, neededBuds)) {
      return false;
    }
    const pkgIdxAfter = this.findItemSlotIndex((s) => s.id === pkgKey);
    if (!this.isValidItemSlot(pkgIdxAfter) || !this.consumeSlotQuantity(pkgIdxAfter, 1)) {
      this.addItemByKey(budEntry.item.id, neededBuds, true);
      return false;
    }

    this.addItemByKey(`pack:${mode}:${strainId}`, 1, true);
    this.awardXp(10);
    this.emit({ type: "packaged", packageType: mode, count: 1 });
    this.showToast(`Packaged 1× ${mode === "jar" ? "Jar (5 units)" : "Baggie (1 unit)"}!`);

    const nextBuds = getBudInventorySlots(this.hotbar, this.overflowItems);
    this.packagingSelectedBudIndex = Math.min(budListIndex, Math.max(0, nextBuds.length - 1));
    return true;
  }

  public executeDialogueOption(optionIndex = this.dialogueSelectedOption): void {
    const customer = this.customers.find((c) => c.id === this.dialogueCustomerId);
    if (!customer) {
      this.closeOverlay();
      return;
    }

    const activeDeal = customer.activeDealId
      ? this.deals.find((d) => d.id === customer.activeDealId && d.status === "accepted")
      : null;

    if (activeDeal) {
      if (optionIndex === 0) {
        if (!this.consumePackagedUnits(activeDeal.strainId, activeDeal.quantity)) {
          this.showToast(
            `Need ${String(activeDeal.quantity)}× packaged ${activeDeal.strainName}! Package buds at your station.`,
          );
          this.emit({ type: "ui-back" });
          return;
        }
        const strain = this.strains.find((s) => s.id === activeDeal.strainId);
        const effects = strain ? [...strain.effects] : [];
        const isCurfew = this.timeMinutes >= CURFEW_START_MINUTE;
        const curfewBonus = isCurfew
          ? Math.round(activeDeal.offeredPrice * CURFEW_BONUS_MULTIPLIER)
          : 0;
        const payout = activeDeal.offeredPrice + curfewBonus;

        this.cash += payout;
        this.dailyStats.dealsCompleted += 1;
        this.dailyStats.cashEarned += payout;
        this.dailyStats.curfewBonusEarned += curfewBonus;

        activeDeal.status = "completed";
        this.pruneOldDeals();
        customer.activeDealId = null;
        customer.waitingForDeal = false;
        customer.relationship = Math.min(100, customer.relationship + 16);
        customer.addiction = Math.min(100, customer.addiction + 12);
        customer.activeEffects = effects;
        customer.effectTimerSec = CUSTOMER_MUTATION_DURATION_SEC;

        this.viewActionKind = "handoff";
        this.viewActionTimer = 0.5;
        this.awardXp(35 + (curfewBonus > 0 ? 15 : 0));
        this.emit({
          type: "deal-completed",
          x: customer.x,
          y: customer.y,
          z: customer.z,
          cash: payout,
          curfewBonus,
          effects,
        });
        this.showToast(
          curfewBonus > 0
            ? `Deal Complete! +$${String(payout)} (includes +$${String(curfewBonus)} Curfew Bonus!)`
            : `Deal Complete! +$${String(payout)} cash!`,
          4.5,
        );
        this.persistSave();
        this.closeOverlay();
      } else {
        this.closeOverlay();
      }
      return;
    }

    // Free street interaction (no active deal)
    if (optionIndex === 2) {
      this.closeOverlay();
      return;
    }

    const packIdx = this.findItemSlotIndex((i) => i.category === "packaged");
    const packItem = this.isValidItemSlot(packIdx) ? this.getItemAtSlot(packIdx) : null;
    if (!packItem?.strainId) {
      this.showToast("Hold or carry a packaged Baggie/Jar to pitch customers!");
      this.emit({ type: "ui-back" });
      return;
    }
    const strain = this.strains.find((s) => s.id === packItem.strainId);
    if (!strain) {
      this.closeOverlay();
      return;
    }

    if (optionIndex === 0) {
      // Offer Free Sample
      if (!this.consumePackagedUnits(strain.id, 1)) {
        this.showToast("No packaged product available to sample.");
        this.emit({ type: "ui-back" });
        return;
      }
      const chance = computeAcceptanceChance(strain, customer, 0, true);
      if (this.nextRandom() <= chance) {
        customer.relationship = Math.min(100, customer.relationship + 22);
        customer.addiction = Math.min(100, customer.addiction + 15);
        customer.activeEffects = [...strain.effects];
        customer.effectTimerSec = CUSTOMER_MUTATION_DURATION_SEC;
        this.viewActionKind = "handoff";
        this.viewActionTimer = 0.45;
        this.awardXp(20);
        this.emit({
          type: "sample-accepted",
          x: customer.x,
          y: customer.y,
          z: customer.z,
          customerName: customer.name,
          effects: [...strain.effects],
        });
        this.showToast(`${customer.name} LOVED the ${strain.name} sample!`);
      } else {
        this.emit({ type: "sample-rejected", customerName: customer.name });
        this.showToast(
          `${customer.name} wasn't into that strain — try matching ${customer.favoriteEffect}!`,
        );
      }
      this.ensureAntiSoftlockSafetyNet();
      this.closeOverlay();
      return;
    }

    if (optionIndex === 1) {
      // Quick Street Pitch (Sell 1x at askingPrice)
      const chance = computeAcceptanceChance(strain, customer, strain.askingPrice, false);
      if (this.nextRandom() <= chance) {
        if (!this.consumePackagedUnits(strain.id, 1)) {
          this.showToast("No packaged product available to sell.");
          this.emit({ type: "ui-back" });
          return;
        }
        const isCurfew = this.timeMinutes >= CURFEW_START_MINUTE;
        const curfewBonus = isCurfew ? Math.round(strain.askingPrice * CURFEW_BONUS_MULTIPLIER) : 0;
        const payout = strain.askingPrice + curfewBonus;
        this.cash += payout;
        this.dailyStats.dealsCompleted += 1;
        this.dailyStats.cashEarned += payout;
        this.dailyStats.curfewBonusEarned += curfewBonus;
        customer.relationship = Math.min(100, customer.relationship + 10);
        customer.addiction = Math.min(100, customer.addiction + 10);
        customer.activeEffects = [...strain.effects];
        customer.effectTimerSec = CUSTOMER_MUTATION_DURATION_SEC;
        this.viewActionKind = "handoff";
        this.viewActionTimer = 0.45;
        this.awardXp(25);
        this.emit({
          type: "deal-completed",
          x: customer.x,
          y: customer.y,
          z: customer.z,
          cash: payout,
          curfewBonus,
          effects: [...strain.effects],
        });
        this.showToast(`Sold 1× ${strain.name} to ${customer.name} for $${String(payout)}!`);
        this.persistSave();
      } else {
        this.emit({ type: "sample-rejected", customerName: customer.name });
        this.showToast(
          `${customer.name} passed on $${String(strain.askingPrice)}. Try lowering price or offering a sample!`,
        );
      }
      this.closeOverlay();
    }
  }

  public executeAtmAction(actionIndex = this.atmSelectedIndex): boolean {
    if (actionIndex >= 0 && actionIndex < ATM_ACTION_COUNT) {
      this.atmSelectedIndex = actionIndex;
    }
    if (actionIndex === 0 || actionIndex === 1 || actionIndex === 2) {
      const requested = actionIndex === 0 ? 50 : actionIndex === 1 ? 200 : this.cash;
      const amount = Math.min(this.cash, requested);
      if (amount <= 0) {
        this.showToast("No cash on hand to deposit.");
        this.emit({ type: "ui-back" });
        return false;
      }
      this.cash -= amount;
      this.bank += amount;
      this.emit({ type: "atm-deposit", amount });
      this.showToast(`Deposited $${String(amount)} into Bank ($${String(this.bank)}).`);
      this.persistSave();
      return true;
    }

    // Withdrawals (action 3 = $50, action 4 = $200) prevent trapped funds
    const requestedWithdraw = actionIndex === 3 ? 50 : 200;
    const amount = Math.min(this.bank, requestedWithdraw);
    if (amount <= 0) {
      this.showToast("No funds in Bank to withdraw.");
      this.emit({ type: "ui-back" });
      return false;
    }
    this.bank -= amount;
    this.cash += amount;
    this.emit({ type: "atm-deposit", amount });
    this.showToast(`Withdrew $${String(amount)} cash ($${String(this.cash)} on hand).`);
    this.persistSave();
    return true;
  }

  public dismissDaySummary(): void {
    if (this.mode !== "day-summary") {
      return;
    }
    this.day += 1;
    this.timeMinutes = DAY_START_MINUTE;
    this.daySummary = null;
    this.dailyStats = this.createEmptyDailyStats();
    this.policeWantedLevel = 0;
    this.policeHeatTimer = 0;
    this.bodySearchProgress = 0;
    for (const officer of this.policeOfficers) {
      officer.alertState = "patrol";
      officer.awareness = 0;
    }
    this.resetPlayerToMotel();
    this.mode = "playing";
    this.interactLockUntilRelease = true;
    this.ensureAntiSoftlockSafetyNet();
    this.persistSave();
    this.emit({ type: "ui-confirm" });
    this.showToast(`Day ${String(this.day)} — 7:00 AM. Rise and grind!`);
  }

  public resetEmpire(): void {
    clearEmpireState(this.storage);
    this.hasSaveGame = false;
    this.initFreshEmpire();
    this.mode = "playing";
    this.interactLockUntilRelease = true;
    this.worldRevision += 1;
    this.emit({ type: "ui-confirm" });
  }

  public continueSave(): void {
    const saved = loadEmpireState(this.storage);
    if (saved) {
      this.hydrateFromSave(saved);
    } else {
      this.initFreshEmpire();
    }
    this.mode = "playing";
    this.interactLockUntilRelease = true;
    this.emit({ type: "ui-confirm" });
  }

  // ============================================================================
  // Deterministic Debug Helpers (for DebugPanel, Unit Tests & Playwright E2E)
  // ============================================================================

  public startGame(newEmpire = false): void {
    if (newEmpire) {
      this.initFreshEmpire();
      this.worldRevision += 1;
    }
    this.mode = "playing";
    this.activeOverlay = "none";
    this.interactLockUntilRelease = true;
    this.refreshInteractPrompt();
  }

  public setPlayerPose(x: number, y: number, z: number, yaw?: number, pitch?: number): void {
    if (Number.isFinite(x)) {
      this.playerX = x;
    }
    if (Number.isFinite(y)) {
      this.playerY = Math.max(0, y);
    }
    if (Number.isFinite(z)) {
      this.playerZ = z;
    }
    this.playerVy = 0;
    this.isGrounded = this.playerY <= 0.001;
    if (yaw !== undefined && Number.isFinite(yaw)) {
      this.playerYaw = wrapAngleRad(yaw);
    }
    if (pitch !== undefined && Number.isFinite(pitch)) {
      this.playerPitch = Math.max(-MAX_PITCH_RAD, Math.min(MAX_PITCH_RAD, pitch));
    }
    this.refreshInteractPrompt();
  }

  public setTimeMinutes(minutes: number): void {
    if (!Number.isFinite(minutes)) {
      return;
    }
    this.timeMinutes = Math.max(DAY_START_MINUTE, Math.min(FREEZE_MINUTE, minutes));
    const isCurfew = this.timeMinutes >= CURFEW_START_MINUTE;
    const dayPhase = getDayPhaseForMinute(this.timeMinutes);
    for (const officer of this.policeOfficers) {
      officer.flashlightOn = isCurfew || dayPhase === "dusk";
    }
    this.policeCruiser.sirenActive = isCurfew || this.policeWantedLevel >= 1;
  }

  public grantCash(cashDelta: number, bankDelta = 0): void {
    if (Number.isFinite(cashDelta)) {
      this.cash = Math.max(0, this.cash + Math.floor(cashDelta));
    }
    if (Number.isFinite(bankDelta)) {
      this.bank = Math.max(0, this.bank + Math.floor(bankDelta));
    }
  }

  public advanceGrowth(amount = 1.0): void {
    const safeAmount = Number.isFinite(amount) ? Math.max(0, amount) : 0;
    const unlockedPots = this.pots.filter((p) => p.unlocked);
    const hasPlanted = unlockedPots.some((p) => p.stage !== "empty" && p.stage !== "soiled");
    if (!hasPlanted) {
      const pot1 = unlockedPots[0];
      const pot2 = unlockedPots[1];
      if (pot1) {
        pot1.stage = "seedling";
        pot1.baseStrainId = "og-kush";
        pot1.soilUsesLeft = 2;
        pot1.waterLevel = 1;
        pot1.growthProgress = 0.05;
      }
      if (pot2) {
        pot2.stage = "seedling";
        pot2.baseStrainId = "granddaddy-purple";
        pot2.soilUsesLeft = 2;
        pot2.waterLevel = 1;
        pot2.growthProgress = 0.05;
      }
    }

    for (const pot of unlockedPots) {
      if (pot.stage === "empty" || pot.stage === "soiled") {
        continue;
      }
      pot.growthProgress = Math.min(1, pot.growthProgress + safeAmount);
      pot.waterLevel = Math.max(0.65, pot.waterLevel);
      if (pot.growthProgress >= 1) {
        pot.stage = "mature";
      } else if (pot.growthProgress >= 0.55) {
        pot.stage = "vegetative";
      } else if (pot.growthProgress >= 0.25) {
        pot.stage = "sprout";
      }
    }
    this.refreshInteractPrompt();
  }

  public spawnDemoDeal(customerId = "trent-sherman"): DealOffer | null {
    const existing = this.deals.find(
      (d) => d.customerId === customerId && (d.status === "pending" || d.status === "accepted"),
    );
    const deal = existing ?? this.createCustomerDealOffer(customerId, "og-kush", 2, 120, true);
    const threads = getOrderedPhoneThreadIds(this.messages, this.deals);
    const idx = threads.indexOf(customerId);
    if (idx >= 0) {
      this.phoneSelectedThreadIndex = idx;
      this.phoneSelectedActionIndex = 0;
    }
    return deal;
  }

  public triggerNpcMutation(customerId: string, effects: readonly EffectId[]): void {
    const customer = this.customers.find((c) => c.id === customerId);
    if (!customer) {
      return;
    }
    customer.unlocked = true;
    customer.activeEffects = [...effects];
    customer.effectTimerSec = CUSTOMER_MUTATION_DURATION_SEC;
  }

  public triggerPoliceEncounter(state: PoliceAlertState): void {
    if (state === "patrol") {
      this.policeWantedLevel = 0;
      this.policeHeatTimer = 0;
      this.bodySearchProgress = 0;
    } else if (state === "suspicious") {
      this.policeWantedLevel = 1;
      this.policeHeatTimer = 12;
    } else {
      this.policeWantedLevel = 2;
      this.policeHeatTimer = POLICE_HEAT_DURATION_SEC;
      this.bodySearchProgress = state === "searching" ? 0.55 : 0;
    }
    for (const officer of this.policeOfficers) {
      officer.alertState = state;
      officer.awareness = state === "patrol" ? 0 : state === "suspicious" ? 0.5 : 1;
      officer.flashlightOn = true;
    }
    this.policeCruiser.sirenActive = state !== "patrol";
  }

  public triggerDaySummary(): void {
    this.sleepAndAdvanceDay();
  }

  public equipSkateboard(riding = true): void {
    this.ownsSkateboard = true;
    this.ridingSkateboard = riding;
    if (riding) {
      this.isCrouching = false;
    }
    this.emit({ type: "skateboard-toggle", riding });
    this.showToast(riding ? "Riding Skateboard! Hold Sprint to push." : "Dismounted Skateboard.");
  }

  public setPaused(paused: boolean, suppressNextToggle = false): void {
    if (this.mode === "title" || this.mode === "day-summary") {
      return;
    }
    this.mode = paused ? "paused" : "playing";
    this.pauseSelectedIndex = 0;
    this.suppressNextPauseToggle = suppressNextToggle;
    if (!paused) {
      this.interactLockUntilRelease = true;
    }
  }

  public clearToast(): void {
    this.toastText = null;
    this.toastTimerSec = 0;
  }

  // ============================================================================
  // Objective, Lightweight Getters & Snapshot Builders
  // ============================================================================

  private getClockText(): string {
    const minute = Math.floor(this.timeMinutes);
    if (minute !== this.cachedClockMinute) {
      this.cachedClockMinute = minute;
      this.cachedClockText = formatClockMinutes(minute);
    }
    return this.cachedClockText;
  }

  private getCachedRankDef() {
    if (this.xp !== this.cachedRankXp) {
      this.cachedRankXp = this.xp;
      this.cachedRankDef = getRankDefByXp(this.xp);
      this.cachedNextRankXp = getNextRankXp(this.cachedRankDef.id);
    }
    return this.cachedRankDef;
  }

  private findCustomerNameById(customerId: string): string {
    for (let i = 0; i < this.customers.length; i += 1) {
      const c = this.customers[i];
      if (c?.id === customerId) {
        return c.name;
      }
    }
    return "Customer";
  }

  private computeActiveObjective(): string {
    if (this.policeWantedLevel >= 2) {
      return "Evade Police! Hide indoors or behind cover.";
    }
    for (let i = 0; i < this.deadDrops.length; i += 1) {
      const drop = this.deadDrops[i];
      if (drop?.hasLoot) {
        if (this.cachedObjKind !== "drop" || this.cachedObjTargetId !== drop.id) {
          this.cachedObjKind = "drop";
          this.cachedObjTargetId = drop.id;
          this.cachedObjText = `Collect Seed Delivery at ${drop.name}`;
        }
        return this.cachedObjText;
      }
    }
    let pendingDeal: MutableDealOffer | null = null;
    for (let i = 0; i < this.deals.length; i += 1) {
      const deal = this.deals[i];
      if (!deal) {
        continue;
      }
      if (deal.status === "accepted") {
        const custName = this.findCustomerNameById(deal.customerId);
        const spot = getCustomerSpotById(deal.meetupSpotId);
        if (
          this.cachedObjKind !== "accepted" ||
          this.cachedObjTargetId !== deal.id ||
          this.cachedObjQty !== deal.quantity ||
          this.cachedObjStrainName !== deal.strainName ||
          this.cachedObjActorName !== custName ||
          this.cachedObjSpotName !== spot.name
        ) {
          this.cachedObjKind = "accepted";
          this.cachedObjTargetId = deal.id;
          this.cachedObjQty = deal.quantity;
          this.cachedObjStrainName = deal.strainName;
          this.cachedObjActorName = custName;
          this.cachedObjSpotName = spot.name;
          this.cachedObjText = `Deliver ${String(deal.quantity)}× ${deal.strainName} to ${custName} (${spot.name})`;
        }
        return this.cachedObjText;
      }
      if (!pendingDeal && deal.status === "pending") {
        pendingDeal = deal;
      }
    }
    if (pendingDeal) {
      const custName = this.findCustomerNameById(pendingDeal.customerId);
      if (
        this.cachedObjKind !== "pending" ||
        this.cachedObjTargetId !== pendingDeal.id ||
        this.cachedObjActorName !== custName
      ) {
        this.cachedObjKind = "pending";
        this.cachedObjTargetId = pendingDeal.id;
        this.cachedObjActorName = custName;
        this.cachedObjText = `Check Smartphone — ${custName} sent a deal offer!`;
      }
      return this.cachedObjText;
    }
    let hasPlantedPot = false;
    for (let i = 0; i < this.pots.length; i += 1) {
      const pot = this.pots[i];
      if (!pot?.unlocked) {
        continue;
      }
      if (pot.stage === "mature") {
        return "Harvest mature plants in your grow room!";
      }
      if (pot.stage !== "empty" && pot.stage !== "soiled") {
        hasPlantedPot = true;
      }
    }
    if (!hasPlantedPot) {
      return "Pour soil & plant seeds in Motel Room #1 grow pots.";
    }
    if (this.timeMinutes >= FREEZE_MINUTE) {
      return "4:00 AM — Sleep in the Motel Bed to advance the day.";
    }
    return "Mix new strains, package buds, or pitch locals in Hyland Point!";
  }

  public getMode(): GameMode {
    return this.mode;
  }

  public getActiveOverlay(): ActiveOverlay {
    return this.activeOverlay;
  }

  public getPlayerPose(): {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly yaw: number;
    readonly pitch: number;
  } {
    this.playerPoseView.x = this.playerX;
    this.playerPoseView.y = this.playerY;
    this.playerPoseView.z = this.playerZ;
    this.playerPoseView.yaw = this.playerYaw;
    this.playerPoseView.pitch = this.playerPitch;
    return this.playerPoseView;
  }

  public getRenderView(): ScheduleOneSnapshot {
    const rank = this.getCachedRankDef();
    const clockText = this.getClockText();
    const dayPhase = getDayPhaseForMinute(this.timeMinutes);
    const isCurfew = this.timeMinutes >= CURFEW_START_MINUTE;
    const isLateNightFreeze = this.timeMinutes >= FREEZE_MINUTE;
    const activeObjective = this.computeActiveObjective();

    if (!this.renderView) {
      this.renderView = {
        mode: this.mode,
        activeOverlay: this.activeOverlay,
        worldRevision: this.worldRevision,
        day: this.day,
        timeMinutes: this.timeMinutes,
        clockText,
        dayPhase,
        isCurfew,
        isLateNightFreeze,
        cash: this.cash,
        bank: this.bank,
        xp: this.xp,
        rankId: rank.id,
        rankTitle: rank.title,
        nextRankXp: this.cachedNextRankXp,
        ownsSkateboard: this.ownsSkateboard,
        ridingSkateboard: this.ridingSkateboard,
        sweatshopUnlocked: this.sweatshopUnlocked,
        playerX: this.playerX,
        playerY: this.playerY,
        playerZ: this.playerZ,
        playerYaw: this.playerYaw,
        playerPitch: this.playerPitch,
        playerSpeed: this.playerSpeed,
        isCrouching: this.isCrouching,
        isGrounded: this.isGrounded,
        viewBobPhase: this.viewBobPhase,
        viewActionTimer: this.viewActionTimer,
        viewActionKind: this.viewActionKind,
        hotbar: this.hotbar,
        backpack: this.overflowItems,
        selectedSlot: this.selectedSlot,
        prompt: this.prompt,
        pots: this.pots,
        deadDrops: this.deadDrops,
        customers: this.customers,
        policeOfficers: this.policeOfficers,
        policeCruiser: this.policeCruiser,
        policeWantedLevel: this.policeWantedLevel,
        policeHeatTimer: this.policeHeatTimer,
        bodySearchProgress: this.bodySearchProgress,
        strains: this.strains,
        messages: this.messages,
        deals: this.deals,
        unreadMessages: this.unreadMessagesCount,
        activeObjective,
        toastText: this.toastText,
        phoneTab: this.phoneTab,
        phoneSelectedThreadIndex: this.phoneSelectedThreadIndex,
        phoneSelectedActionIndex: this.phoneSelectedActionIndex,
        phoneSelectedProductIndex: this.phoneSelectedProductIndex,
        phoneSupplierSeedIndex: this.phoneSupplierSeedIndex,
        shopSelectedIndex: this.shopSelectedIndex,
        mixingSelectedBudIndex: this.mixingSelectedBudIndex,
        mixingSelectedIngredientIndex: this.mixingSelectedIngredientIndex,
        mixingColumn: this.mixingColumn,
        packagingSelectedBudIndex: this.packagingSelectedBudIndex,
        packagingMode: this.packagingMode,
        dialogueCustomerId: this.dialogueCustomerId,
        dialogueSelectedOption: this.dialogueSelectedOption,
        atmSelectedIndex: this.atmSelectedIndex,
        pauseSelectedIndex: this.pauseSelectedIndex,
        titleSelectedIndex: this.titleSelectedIndex,
        hasSaveGame: this.hasSaveGame,
        daySummary: this.daySummary,
        frozen: this.frozen,
        debugPanelPaused: this.debugPanelPaused,
      };
      return this.renderView;
    }

    const v = this.renderView;
    v.mode = this.mode;
    v.activeOverlay = this.activeOverlay;
    v.worldRevision = this.worldRevision;
    v.day = this.day;
    v.timeMinutes = this.timeMinutes;
    v.clockText = clockText;
    v.dayPhase = dayPhase;
    v.isCurfew = isCurfew;
    v.isLateNightFreeze = isLateNightFreeze;
    v.cash = this.cash;
    v.bank = this.bank;
    v.xp = this.xp;
    v.rankId = rank.id;
    v.rankTitle = rank.title;
    v.nextRankXp = this.cachedNextRankXp;
    v.ownsSkateboard = this.ownsSkateboard;
    v.ridingSkateboard = this.ridingSkateboard;
    v.sweatshopUnlocked = this.sweatshopUnlocked;
    v.playerX = this.playerX;
    v.playerY = this.playerY;
    v.playerZ = this.playerZ;
    v.playerYaw = this.playerYaw;
    v.playerPitch = this.playerPitch;
    v.playerSpeed = this.playerSpeed;
    v.isCrouching = this.isCrouching;
    v.isGrounded = this.isGrounded;
    v.viewBobPhase = this.viewBobPhase;
    v.viewActionTimer = this.viewActionTimer;
    v.viewActionKind = this.viewActionKind;
    v.hotbar = this.hotbar;
    v.backpack = this.overflowItems;
    v.selectedSlot = this.selectedSlot;
    v.prompt = this.prompt;
    v.pots = this.pots;
    v.deadDrops = this.deadDrops;
    v.customers = this.customers;
    v.policeOfficers = this.policeOfficers;
    v.policeCruiser = this.policeCruiser;
    v.policeWantedLevel = this.policeWantedLevel;
    v.policeHeatTimer = this.policeHeatTimer;
    v.bodySearchProgress = this.bodySearchProgress;
    v.strains = this.strains;
    v.messages = this.messages;
    v.deals = this.deals;
    v.unreadMessages = this.unreadMessagesCount;
    v.activeObjective = activeObjective;
    v.toastText = this.toastText;
    v.phoneTab = this.phoneTab;
    v.phoneSelectedThreadIndex = this.phoneSelectedThreadIndex;
    v.phoneSelectedActionIndex = this.phoneSelectedActionIndex;
    v.phoneSelectedProductIndex = this.phoneSelectedProductIndex;
    v.phoneSupplierSeedIndex = this.phoneSupplierSeedIndex;
    v.shopSelectedIndex = this.shopSelectedIndex;
    v.mixingSelectedBudIndex = this.mixingSelectedBudIndex;
    v.mixingSelectedIngredientIndex = this.mixingSelectedIngredientIndex;
    v.mixingColumn = this.mixingColumn;
    v.packagingSelectedBudIndex = this.packagingSelectedBudIndex;
    v.packagingMode = this.packagingMode;
    v.dialogueCustomerId = this.dialogueCustomerId;
    v.dialogueSelectedOption = this.dialogueSelectedOption;
    v.atmSelectedIndex = this.atmSelectedIndex;
    v.pauseSelectedIndex = this.pauseSelectedIndex;
    v.titleSelectedIndex = this.titleSelectedIndex;
    v.hasSaveGame = this.hasSaveGame;
    v.daySummary = this.daySummary;
    v.frozen = this.frozen;
    v.debugPanelPaused = this.debugPanelPaused;
    return v;
  }

  public getStateSnapshot(): ScheduleOneSnapshot {
    const rank = this.getCachedRankDef();

    return {
      mode: this.mode,
      activeOverlay: this.activeOverlay,
      worldRevision: this.worldRevision,
      day: this.day,
      timeMinutes: this.timeMinutes,
      clockText: this.getClockText(),
      dayPhase: getDayPhaseForMinute(this.timeMinutes),
      isCurfew: this.timeMinutes >= CURFEW_START_MINUTE,
      isLateNightFreeze: this.timeMinutes >= FREEZE_MINUTE,
      cash: this.cash,
      bank: this.bank,
      xp: this.xp,
      rankId: rank.id,
      rankTitle: rank.title,
      nextRankXp: this.cachedNextRankXp,
      ownsSkateboard: this.ownsSkateboard,
      ridingSkateboard: this.ridingSkateboard,
      sweatshopUnlocked: this.sweatshopUnlocked,
      playerX: this.playerX,
      playerY: this.playerY,
      playerZ: this.playerZ,
      playerYaw: this.playerYaw,
      playerPitch: this.playerPitch,
      playerSpeed: this.playerSpeed,
      isCrouching: this.isCrouching,
      isGrounded: this.isGrounded,
      viewBobPhase: this.viewBobPhase,
      viewActionTimer: this.viewActionTimer,
      viewActionKind: this.viewActionKind,
      hotbar: this.hotbar.map((item) => (item ? { ...item } : null)),
      backpack: this.overflowItems.map((item) => ({ ...item })),
      selectedSlot: this.selectedSlot,
      prompt: this.prompt ? { ...this.prompt } : null,
      pots: this.pots.map((pot) => ({ ...pot })),
      deadDrops: this.deadDrops.map((drop) => ({
        ...drop,
        pendingSeeds: { ...drop.pendingSeeds },
      })),
      customers: this.customers.map((c) => ({
        ...c,
        activeEffects: [...c.activeEffects],
      })),
      policeOfficers: this.policeOfficers.map((o) => ({
        id: o.id,
        x: o.x,
        y: o.y,
        z: o.z,
        yaw: o.yaw,
        waypointIndex: o.waypointIndex,
        alertState: o.alertState,
        awareness: o.awareness,
        walkPhase: o.walkPhase,
        flashlightOn: o.flashlightOn,
      })),
      policeCruiser: { ...this.policeCruiser },
      policeWantedLevel: this.policeWantedLevel,
      policeHeatTimer: this.policeHeatTimer,
      bodySearchProgress: this.bodySearchProgress,
      strains: this.strains.map((s) => ({
        ...s,
        effects: [...s.effects],
        ingredientsUsed: [...s.ingredientsUsed],
      })),
      messages: this.messages.map((m) => ({ ...m })),
      deals: this.deals.map((d) => ({ ...d })),
      unreadMessages: this.unreadMessagesCount,
      activeObjective: this.computeActiveObjective(),
      toastText: this.toastText,
      phoneTab: this.phoneTab,
      phoneSelectedThreadIndex: this.phoneSelectedThreadIndex,
      phoneSelectedActionIndex: this.phoneSelectedActionIndex,
      phoneSelectedProductIndex: this.phoneSelectedProductIndex,
      phoneSupplierSeedIndex: this.phoneSupplierSeedIndex,
      shopSelectedIndex: this.shopSelectedIndex,
      mixingSelectedBudIndex: this.mixingSelectedBudIndex,
      mixingSelectedIngredientIndex: this.mixingSelectedIngredientIndex,
      mixingColumn: this.mixingColumn,
      packagingSelectedBudIndex: this.packagingSelectedBudIndex,
      packagingMode: this.packagingMode,
      dialogueCustomerId: this.dialogueCustomerId,
      dialogueSelectedOption: this.dialogueSelectedOption,
      atmSelectedIndex: this.atmSelectedIndex,
      pauseSelectedIndex: this.pauseSelectedIndex,
      titleSelectedIndex: this.titleSelectedIndex,
      hasSaveGame: this.hasSaveGame,
      daySummary: this.daySummary ? { ...this.daySummary } : null,
      frozen: this.frozen,
      debugPanelPaused: this.debugPanelPaused,
    };
  }

  public getDebugState(): Record<string, unknown> {
    const rank = this.getCachedRankDef();
    return {
      mode: this.mode,
      activeOverlay: this.activeOverlay,
      isPaused: this.mode === "paused",
      frozen: this.frozen,
      debugPanelPaused: this.debugPanelPaused,
      worldRevision: this.worldRevision,
      day: this.day,
      timeMinutes: Math.round(this.timeMinutes),
      clockText: this.getClockText(),
      dayPhase: getDayPhaseForMinute(this.timeMinutes),
      isCurfew: this.timeMinutes >= CURFEW_START_MINUTE,
      zone: getZoneNameAt(this.playerX, this.playerZ),
      cash: this.cash,
      bank: this.bank,
      xp: this.xp,
      rankId: rank.id,
      rankTitle: rank.title,
      ownsSkateboard: this.ownsSkateboard,
      ridingSkateboard: this.ridingSkateboard,
      sweatshopUnlocked: this.sweatshopUnlocked,
      playerX: Number(this.playerX.toFixed(2)),
      playerY: Number(this.playerY.toFixed(2)),
      playerZ: Number(this.playerZ.toFixed(2)),
      playerYaw: Number(this.playerYaw.toFixed(2)),
      playerPitch: Number(this.playerPitch.toFixed(2)),
      selectedSlot: this.selectedSlot,
      policeWantedLevel: this.policeWantedLevel,
      strainsCount: this.strains.length,
      dealsCount: this.deals.length,
      unreadMessages: this.unreadMessagesCount,
    };
  }
}
