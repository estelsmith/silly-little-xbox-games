import type { InputSnapshot } from "../../shared/input.ts";
import {
  BACKPACK_TIERS,
  BATTERY_TIERS,
  BEDROCK_DEPTH,
  CHARGER_PAD_POS,
  CHARGER_PAD_RADIUS,
  CHARGER_RECHARGE_RATE,
  DIG_HALF_EXTENT,
  DYNAMITE_BLAST_RADIUS,
  DYNAMITE_COST,
  DYNAMITE_FUSE_SECONDS,
  DYNAMITE_MAX,
  DYNAMITE_THROW_SPEED,
  getStratumAtDepth,
  HEADLAMP_COST,
  INITIAL_DYNAMITE,
  INITIAL_LAMPS,
  JETPACK_TIERS,
  LAMP_COST,
  LAMP_MAX,
  LOOK_SENSITIVITY_MOUSE,
  LOOK_SENSITIVITY_STICK,
  LOOT_CATALOG,
  MAX_FLIGHT_HEIGHT,
  MAX_PITCH,
  MAX_PLACED_LAMPS,
  MIN_PITCH,
  PLAYER_EYE_HEIGHT,
  PLAYER_GRAVITY,
  PLAYER_RADIUS,
  PLAYER_SPAWN_PITCH,
  PLAYER_SPAWN_X,
  PLAYER_SPAWN_Y,
  PLAYER_SPAWN_YAW,
  PLAYER_SPAWN_Z,
  RESCUE_CASH_PENALTY_RATIO,
  SHED_TERMINAL_POS,
  SHOP_INTERACT_RADIUS,
  SHOVEL_TIERS,
  UTILITY_PIPE_SPECS,
  VICTORY_VAULT_DEPTH,
  WINCH_HOLD_SECONDS,
  YARD_MAX_X,
  YARD_MAX_Z,
  YARD_MIN_X,
  YARD_MIN_Z,
  type BackpackTier,
  type BatteryTier,
  type JetpackTier,
  type LootDef,
  type RgbTuple,
  type ShovelTier,
  type StratumDef,
  type UtilityPipeDef,
} from "./config.ts";
import {
  buildMainMenuOptions,
  buildPauseOptions,
  buildShopItems,
  buildVictoryOptions,
  type MainMenuOptionView,
  type PauseOptionView,
  type ShopItemId,
  type ShopItemView,
  type VictoryOptionView,
} from "./menus.ts";
import { stepPlayerPhysics } from "./playerPhysics.ts";
import {
  clearDigSaveData,
  decodeRleBytes,
  encodeRleBytes,
  getBrowserStorage,
  readDigSaveData,
  summarizeSaveData,
  writeDigSaveData,
  type DigSaveData,
  type SaveStorage,
  type SaveSummary,
} from "./saveData.ts";
import {
  VoxelWorld,
  type MutableTerrainRaycastHit,
  type TerrainRaycastHit,
  type Vec3,
} from "./voxelWorld.ts";

export type GameMode = "menu" | "playing" | "shop" | "paused" | "victory";

export interface BuriedLootItem {
  readonly uid: string;
  readonly def: LootDef;
  readonly pos: Vec3;
  revealed: boolean;
  collected: boolean;
}

export interface UtilityPipeState {
  readonly spec: UtilityPipeDef;
  readonly pos: Vec3;
  revealed: boolean;
  triggered: boolean;
}

export interface PlacedLamp {
  readonly id: string;
  readonly pos: Vec3;
  readonly normal: Vec3;
}

export interface ActiveDynamite {
  readonly id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fuseRemaining: number;
}

export interface SimToast {
  readonly text: string;
  readonly tone: "info" | "success" | "warn" | "comic";
  remainingSec: number;
}

export type SimEvent =
  | { readonly type: "dig"; readonly pos: Vec3; readonly color: RgbTuple; readonly hard: false }
  | { readonly type: "hardBlock"; readonly pos: Vec3; readonly requiredHardness: number }
  | { readonly type: "loot"; readonly name: string; readonly value: number; readonly pos: Vec3 }
  | { readonly type: "sell"; readonly count: number; readonly totalValue: number }
  | { readonly type: "upgrade"; readonly label: string }
  | { readonly type: "lampPlaced"; readonly pos: Vec3 }
  | { readonly type: "dynamiteThrown" }
  | { readonly type: "explosion"; readonly pos: Vec3; readonly color: RgbTuple }
  | {
      readonly type: "pipeHit";
      readonly pos: Vec3;
      readonly color: RgbTuple;
      readonly label: string;
    }
  | { readonly type: "rescue"; readonly penalty: number }
  | { readonly type: "victory" }
  | { readonly type: "uiMove" }
  | { readonly type: "uiConfirm" }
  | { readonly type: "uiBack" };

export interface RunStats {
  maxDepth: number;
  totalCashEarned: number;
  totalDirtDug: number;
  treasuresCollected: number;
  pipesNicked: number;
  elapsedSec: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

const PIPE_HALF_LENGTH = 4.25;

const VAULT_LOOT_DEF: LootDef = {
  id: "vault-811",
  name: "Ancient 811 Utility Vault",
  value: 1000,
  minDepth: VICTORY_VAULT_DEPTH,
  maxDepth: VICTORY_VAULT_DEPTH,
  color: { r: 1.0, g: 0.85, b: 0.18 },
  shape: "vault",
  weight: 1,
};

const EMPTY_EVENTS: readonly SimEvent[] = Object.freeze([]);

interface ResetOptions {
  readonly skipWorldReset?: boolean;
  readonly skipSaveSummaryRefresh?: boolean;
  readonly skipWorldRevision?: boolean;
  readonly skipUpdateProximity?: boolean;
  readonly skipWelcomeToast?: boolean;
}

export class DigSimulation {
  readonly world = new VoxelWorld();

  worldRevision = 0;
  mode: GameMode = "playing";
  frozen = false;

  // Player transform & motion
  playerX = PLAYER_SPAWN_X;
  playerY = PLAYER_SPAWN_Y;
  playerZ = PLAYER_SPAWN_Z;
  velX = 0;
  velY = 0;
  velZ = 0;
  yaw = PLAYER_SPAWN_YAW;
  pitch = PLAYER_SPAWN_PITCH;
  grounded = true;
  jetpackActive = false;
  airborneTime = 0;
  walkPhase = 0;

  // Tool & headlamp animation state
  digCooldown = 0;
  swingAnim = 0;
  digLockUntilRelease = false;
  headlampOwned = false;
  headlampEnabled = false;
  winchHoldSec = 0;

  // Economy & upgrades (0-based tier indices)
  cash = 0;
  shovelTierIdx = 0;
  batteryTierIdx = 0;
  backpackTierIdx = 0;
  jetpackTierIdx = 0;
  battery = BATTERY_TIERS[0].capacity;
  backpack: LootDef[] = [];
  lamps = INITIAL_LAMPS;
  dynamite = INITIAL_DYNAMITE;

  // World interactive entities
  lootItems: BuriedLootItem[] = [];
  utilityPipes: UtilityPipeState[] = [];
  placedLamps: PlacedLamp[] = [];
  activeDynamite: ActiveDynamite[] = [];
  vaultUnlocked = false;

  // Raycast & proximity state
  currentTarget: TerrainRaycastHit | null = null;
  nearShop = false;
  onChargerPad = false;
  nearestHiddenLootDist: number | null = null;

  // Menu & persistence state
  menuSelectedIndex = 0;
  shopSelectedIndex = 0;
  pauseSelectedIndex = 0;
  victorySelectedIndex = 0;
  saveJustConfirmed = false;
  saveSummary: SaveSummary | null = null;
  returnToLauncherRequested = false;

  // Notifications & stats
  toast: SimToast | null = null;
  readonly stats: RunStats = {
    maxDepth: 0,
    totalCashEarned: 0,
    totalDirtDug: 0,
    treasuresCollected: 0,
    pipesNicked: 0,
    elapsedSec: 0,
  };

  private readonly events: SimEvent[] = [];
  private readonly storage: SaveStorage | null;
  private readonly targetHitScratch: MutableTerrainRaycastHit = {
    point: { x: 0, y: 0, z: 0 },
    normal: { x: 0, y: 1, z: 0 },
    distance: 0,
    depth: 0,
    stratum: getStratumAtDepth(0),
    insideDigZone: false,
    isBedrock: false,
  };
  private actionGuardFrames = 0;
  private winchLockUntilRelease = false;
  private menuRepeatCooldown = 0;
  private fullBackpackToastCooldown = 0;
  private warnToastCooldown = 0;
  private nextEntityUid = 1;
  private seed: number;

  constructor(
    seed = 8112026,
    storage: SaveStorage | null = getBrowserStorage(),
    startInMenu = true,
  ) {
    this.seed = seed;
    this.storage = storage;
    this.reset(seed, startInMenu ? "menu" : "playing");
  }

  refreshSaveSummary(): void {
    const saved = readDigSaveData(this.storage);
    this.saveSummary = saved ? summarizeSaveData(saved) : null;
  }

  hasSavedGame(): boolean {
    return this.saveSummary !== null;
  }

  reset(seed = this.seed, targetMode: GameMode = "playing"): void {
    this.resetInternal(seed, targetMode);
  }

  private resetInternal(
    seed = this.seed,
    targetMode: GameMode = "playing",
    options: ResetOptions = {},
  ): void {
    if (!options.skipWorldRevision) {
      this.worldRevision += 1;
    }
    this.seed = seed;
    if (!options.skipWorldReset) {
      this.world.reset();
    }
    this.mode = targetMode;
    this.returnToLauncherRequested = false;

    this.playerX = PLAYER_SPAWN_X;
    this.playerY = PLAYER_SPAWN_Y;
    this.playerZ = PLAYER_SPAWN_Z;
    this.velX = 0;
    this.velY = 0;
    this.velZ = 0;
    this.yaw = PLAYER_SPAWN_YAW;
    this.pitch = PLAYER_SPAWN_PITCH;
    this.grounded = true;
    this.jetpackActive = false;
    this.airborneTime = 0;
    this.walkPhase = 0;

    this.digCooldown = 0;
    this.swingAnim = 0;
    this.digLockUntilRelease = false;
    this.headlampOwned = false;
    this.headlampEnabled = false;
    this.winchHoldSec = 0;
    this.winchLockUntilRelease = true;

    this.cash = 0;
    this.shovelTierIdx = 0;
    this.batteryTierIdx = 0;
    this.backpackTierIdx = 0;
    this.jetpackTierIdx = 0;
    this.battery = this.getBatteryTier().capacity;
    this.backpack = [];
    this.lamps = INITIAL_LAMPS;
    this.dynamite = INITIAL_DYNAMITE;

    this.placedLamps = [];
    this.activeDynamite = [];
    this.vaultUnlocked = false;
    this.menuSelectedIndex = 0;
    this.shopSelectedIndex = 0;
    this.pauseSelectedIndex = 0;
    this.victorySelectedIndex = 0;
    this.saveJustConfirmed = false;
    this.actionGuardFrames = 2;
    this.menuRepeatCooldown = 0;
    this.fullBackpackToastCooldown = 0;
    this.warnToastCooldown = 0;
    this.nextEntityUid = 1;
    this.events.length = 0;

    this.stats.maxDepth = 0;
    this.stats.totalCashEarned = 0;
    this.stats.totalDirtDug = 0;
    this.stats.treasuresCollected = 0;
    this.stats.pipesNicked = 0;
    this.stats.elapsedSec = 0;

    this.generateWorldContents(seed);
    if (!options.skipSaveSummaryRefresh) {
      this.refreshSaveSummary();
    }
    if (!options.skipUpdateProximity) {
      this.updateProximityAndTarget();
    }
    if (targetMode === "playing" && !options.skipWelcomeToast) {
      this.pushToast(
        "Welcome to your backyard! Dig straight down inside the chalk zone.",
        "info",
        5.0,
      );
    } else if (targetMode !== "playing") {
      this.toast = null;
    }
  }

  private generateWorldContents(seed: number): void {
    const rng = mulberry32(seed);
    this.lootItems = [];

    // Guaranteed beginner finds near the center so early scoops feel immediately rewarding
    const starterDefs = LOOT_CATALOG.filter((d) => d.maxDepth <= 6.5);
    const starterPositions: readonly Vec3[] = [
      { x: 0.4, y: -1.45, z: 0.2 },
      { x: -1.1, y: -2.1, z: -0.9 },
      { x: 1.5, y: -2.8, z: 1.2 },
      { x: -0.6, y: -3.6, z: 0.7 },
    ];
    for (let i = 0; i < starterPositions.length; i += 1) {
      const pos = starterPositions[i];
      const def = starterDefs[i % starterDefs.length];
      if (!pos || !def) continue;
      this.lootItems.push({
        uid: `loot-starter-${String(i)}`,
        def,
        pos,
        revealed: false,
        collected: false,
      });
    }

    // Seeded buried loot across all depth bands scaled for the expanded 4x backyard (184 items total)
    const targetCount = 180;
    for (let i = 0; i < targetCount; i += 1) {
      const t = (i + rng()) / targetCount;
      const depth = 1.4 + t * (VICTORY_VAULT_DEPTH - 2.4);
      const candidates = LOOT_CATALOG.filter((d) => depth >= d.minDepth && depth <= d.maxDepth);
      if (candidates.length === 0) continue;

      let totalWeight = 0;
      for (const c of candidates) totalWeight += c.weight;
      let roll = rng() * totalWeight;
      let chosen = candidates[0];
      for (const c of candidates) {
        roll -= c.weight;
        if (roll <= 0) {
          chosen = c;
          break;
        }
      }
      if (!chosen) continue;

      const spread = DIG_HALF_EXTENT - 0.9;
      const x = (rng() * 2 - 1) * spread;
      const z = (rng() * 2 - 1) * spread;

      this.lootItems.push({
        uid: `loot-${String(i)}`,
        def: chosen,
        pos: { x, y: -depth, z },
        revealed: false,
        collected: false,
      });
    }

    // Grand finale 811 Vault at the bottom center of the backyard
    this.lootItems.push({
      uid: "loot-vault-811",
      def: VAULT_LOOT_DEF,
      pos: { x: 0, y: -VICTORY_VAULT_DEPTH, z: 0 },
      revealed: false,
      collected: false,
    });

    // Buried municipal utility pipes
    this.utilityPipes = UTILITY_PIPE_SPECS.map((spec) => ({
      spec,
      pos: { x: spec.offsetX, y: -spec.depth, z: spec.offsetZ },
      revealed: false,
      triggered: false,
    }));
  }

  getShovelTier(): ShovelTier {
    return SHOVEL_TIERS[clamp(this.shovelTierIdx, 0, SHOVEL_TIERS.length - 1)] ?? SHOVEL_TIERS[0];
  }

  getBatteryTier(): BatteryTier {
    return (
      BATTERY_TIERS[clamp(this.batteryTierIdx, 0, BATTERY_TIERS.length - 1)] ?? BATTERY_TIERS[0]
    );
  }

  getBackpackTier(): BackpackTier {
    return (
      BACKPACK_TIERS[clamp(this.backpackTierIdx, 0, BACKPACK_TIERS.length - 1)] ?? BACKPACK_TIERS[0]
    );
  }

  getJetpackTier(): JetpackTier {
    return (
      JETPACK_TIERS[clamp(this.jetpackTierIdx, 0, JETPACK_TIERS.length - 1)] ?? JETPACK_TIERS[0]
    );
  }

  getPlayerDepth(): number {
    return Math.max(0, -this.playerY);
  }

  getWinchHoldProgress(): number {
    return clamp(this.winchHoldSec / WINCH_HOLD_SECONDS, 0, 1);
  }

  getWinchFee(): number {
    return Math.floor(this.cash * RESCUE_CASH_PENALTY_RATIO);
  }

  getCurrentStratum(): StratumDef {
    return getStratumAtDepth(this.getPlayerDepth());
  }

  getEyePosition(): Vec3 {
    return {
      x: this.playerX,
      y: this.playerY + PLAYER_EYE_HEIGHT,
      z: this.playerZ,
    };
  }

  getLookDirection(): Vec3 {
    const cosPitch = Math.cos(this.pitch);
    return {
      x: Math.sin(this.yaw) * cosPitch,
      y: Math.sin(this.pitch),
      z: Math.cos(this.yaw) * cosPitch,
    };
  }

  getBackpackValue(): number {
    let total = 0;
    for (const item of this.backpack) {
      total += item.value;
    }
    return total;
  }

  consumeEvents(): readonly SimEvent[] {
    if (this.events.length === 0) {
      return EMPTY_EVENTS;
    }
    const copy = this.events.slice();
    this.events.length = 0;
    return copy;
  }

  addDebugLamp(pos: Vec3, normal: Vec3 = { x: 0, y: 1, z: 0 }): PlacedLamp {
    if (this.placedLamps.length >= MAX_PLACED_LAMPS) {
      this.placedLamps.shift();
    }
    const lamp: PlacedLamp = {
      id: `debug-lamp-${String(this.nextEntityUid++)}`,
      pos: { x: pos.x, y: pos.y, z: pos.z },
      normal: { x: normal.x, y: normal.y, z: normal.z },
    };
    this.placedLamps.push(lamp);
    return lamp;
  }

  pushToast(text: string, tone: SimToast["tone"], durationSec = 3.2): void {
    this.toast = { text, tone, remainingSec: durationSec };
  }

  applyMouseLook(deltaX: number, deltaY: number): void {
    if (this.mode !== "playing" || this.frozen) {
      return;
    }
    this.yaw += deltaX * LOOK_SENSITIVITY_MOUSE;
    this.pitch = clamp(this.pitch - deltaY * LOOK_SENSITIVITY_MOUSE, MIN_PITCH, MAX_PITCH);
  }

  getShopItems(): readonly ShopItemView[] {
    return buildShopItems({
      cash: this.cash,
      backpackCount: this.backpack.length,
      backpackValue: this.getBackpackValue(),
      shovelTierIdx: this.shovelTierIdx,
      batteryTierIdx: this.batteryTierIdx,
      backpackTierIdx: this.backpackTierIdx,
      jetpackTierIdx: this.jetpackTierIdx,
      currentShovel: this.getShovelTier(),
      currentBattery: this.getBatteryTier(),
      currentBackpack: this.getBackpackTier(),
      currentJetpack: this.getJetpackTier(),
      headlampOwned: this.headlampOwned,
      dynamite: this.dynamite,
      lamps: this.lamps,
    });
  }

  getMainMenuOptions(): readonly MainMenuOptionView[] {
    return buildMainMenuOptions(this.saveSummary);
  }

  getPauseOptions(): readonly PauseOptionView[] {
    return buildPauseOptions();
  }

  getVictoryOptions(): readonly VictoryOptionView[] {
    return buildVictoryOptions();
  }

  exportSaveData(): DigSaveData {
    return {
      version: 1,
      savedAtIso: new Date().toISOString(),
      seed: this.seed,
      densityRleBase64: encodeRleBytes(this.world.exportDensityBytes()),
      player: {
        x: this.playerX,
        y: this.playerY,
        z: this.playerZ,
        yaw: this.yaw,
        pitch: this.pitch,
      },
      economy: {
        cash: this.cash,
        battery: this.battery,
        shovelTierIdx: this.shovelTierIdx,
        batteryTierIdx: this.batteryTierIdx,
        backpackTierIdx: this.backpackTierIdx,
        jetpackTierIdx: this.jetpackTierIdx,
        lamps: this.lamps,
        dynamite: this.dynamite,
        headlampOwned: this.headlampOwned,
        headlampEnabled: this.headlampEnabled,
        vaultUnlocked: this.vaultUnlocked,
      },
      backpackIds: this.backpack.map((item) => item.id),
      lootState: this.lootItems
        .filter((item) => item.revealed || item.collected)
        .map((item) => ({
          uid: item.uid,
          revealed: item.revealed,
          collected: item.collected,
        })),
      pipeState: this.utilityPipes
        .filter((p) => p.revealed || p.triggered)
        .map((p) => ({
          id: p.spec.id,
          revealed: p.revealed,
          triggered: p.triggered,
        })),
      placedLamps: this.placedLamps.map((l) => ({
        id: l.id,
        pos: { ...l.pos },
        normal: { ...l.normal },
      })),
      stats: { ...this.stats },
    };
  }

  saveGame(): boolean {
    const data = this.exportSaveData();
    const ok = writeDigSaveData(data, this.storage);
    if (ok) {
      this.saveSummary = summarizeSaveData(data);
      this.saveJustConfirmed = true;
      this.events.push({ type: "uiConfirm" });
      this.pushToast("Game Saved!", "success", 2.8);
    } else {
      this.pushToast("Could not save to local storage.", "warn", 3.0);
    }
    return ok;
  }

  loadSavedGame(): boolean {
    const data = readDigSaveData(this.storage);
    if (!data) {
      this.saveSummary = null;
      return false;
    }
    const ok = this.applySaveData(data);
    if (!ok) {
      this.saveSummary = null;
    }
    return ok;
  }

  applySaveData(data: DigSaveData): boolean {
    const expectedVoxels = this.world.gridX * this.world.gridY * this.world.gridZ;
    const densityBytes = decodeRleBytes(data.densityRleBase64, expectedVoxels);
    if (!densityBytes) {
      return false;
    }

    this.resetInternal(data.seed, "playing", {
      skipWorldReset: true,
      skipSaveSummaryRefresh: true,
      skipWorldRevision: true,
      skipUpdateProximity: true,
      skipWelcomeToast: true,
    });
    if (!this.world.importDensityBytes(densityBytes)) {
      this.reset(data.seed, "playing");
      return false;
    }

    this.playerX = clamp(data.player.x, YARD_MIN_X + PLAYER_RADIUS, YARD_MAX_X - PLAYER_RADIUS);
    this.playerY = clamp(data.player.y, -BEDROCK_DEPTH + 0.15, MAX_FLIGHT_HEIGHT);
    this.playerZ = clamp(data.player.z, YARD_MIN_Z + PLAYER_RADIUS, YARD_MAX_Z - PLAYER_RADIUS);
    this.yaw = data.player.yaw;
    this.pitch = clamp(data.player.pitch, MIN_PITCH, MAX_PITCH);
    this.velX = 0;
    this.velY = 0;
    this.velZ = 0;

    this.cash = Math.max(0, Math.floor(data.economy.cash));
    this.shovelTierIdx = clamp(Math.floor(data.economy.shovelTierIdx), 0, SHOVEL_TIERS.length - 1);
    this.batteryTierIdx = clamp(
      Math.floor(data.economy.batteryTierIdx),
      0,
      BATTERY_TIERS.length - 1,
    );
    this.backpackTierIdx = clamp(
      Math.floor(data.economy.backpackTierIdx),
      0,
      BACKPACK_TIERS.length - 1,
    );
    this.jetpackTierIdx = clamp(
      Math.floor(data.economy.jetpackTierIdx),
      0,
      JETPACK_TIERS.length - 1,
    );
    this.battery = clamp(data.economy.battery, 0, this.getBatteryTier().capacity);
    this.lamps = clamp(Math.floor(data.economy.lamps), 0, LAMP_MAX);
    this.dynamite = clamp(Math.floor(data.economy.dynamite), 0, DYNAMITE_MAX);
    this.headlampOwned = data.economy.headlampOwned;
    this.headlampEnabled = this.headlampOwned && data.economy.headlampEnabled;
    this.vaultUnlocked = data.economy.vaultUnlocked;

    const lootById = new Map<string, LootDef>();
    for (const def of LOOT_CATALOG) {
      lootById.set(def.id, def);
    }
    const maxBackpackCap = this.getBackpackTier().capacity;
    this.backpack = [];
    for (const id of data.backpackIds) {
      if (this.backpack.length >= maxBackpackCap) {
        break;
      }
      const def = lootById.get(id);
      if (def) {
        this.backpack.push(def);
      }
    }

    const savedLootByUid = new Map(data.lootState.map((entry) => [entry.uid, entry]));
    for (const item of this.lootItems) {
      const saved = savedLootByUid.get(item.uid);
      if (saved) {
        item.revealed = saved.revealed;
        item.collected = saved.collected;
      }
    }

    const savedPipeById = new Map(data.pipeState.map((entry) => [entry.id, entry]));
    for (const pipe of this.utilityPipes) {
      const saved = savedPipeById.get(pipe.spec.id);
      if (saved) {
        pipe.revealed = saved.revealed;
        pipe.triggered = saved.triggered;
      }
    }

    this.placedLamps = data.placedLamps.map((l) => ({
      id: l.id,
      pos: { x: l.pos.x, y: l.pos.y, z: l.pos.z },
      normal: { x: l.normal.x, y: l.normal.y, z: l.normal.z },
    }));
    let maxNumericId = 0;
    for (const l of this.placedLamps) {
      const match = /(\d+)$/.exec(l.id);
      if (match?.[1]) {
        const parsed = Number.parseInt(match[1], 10);
        if (Number.isFinite(parsed) && parsed > maxNumericId) {
          maxNumericId = parsed;
        }
      }
    }
    this.nextEntityUid = Math.max(this.placedLamps.length, maxNumericId) + 1;

    this.stats.maxDepth = Math.max(0, data.stats.maxDepth);
    this.stats.totalCashEarned = Math.max(0, data.stats.totalCashEarned);
    this.stats.totalDirtDug = Math.max(0, data.stats.totalDirtDug);
    this.stats.treasuresCollected = Math.max(0, Math.floor(data.stats.treasuresCollected));
    this.stats.pipesNicked = Math.max(0, Math.floor(data.stats.pipesNicked));
    this.stats.elapsedSec = Math.max(0, data.stats.elapsedSec);

    this.worldRevision += 1;
    this.saveSummary = summarizeSaveData(data);
    this.mode = "playing";
    this.actionGuardFrames = 2;
    this.winchHoldSec = 0;
    this.winchLockUntilRelease = true;
    this.updateProximityAndTarget();
    this.events.push({ type: "uiConfirm" });
    this.pushToast("Loaded saved backyard!", "success", 3.0);
    return true;
  }

  clearSavedGame(): void {
    clearDigSaveData(this.storage);
    this.saveSummary = null;
    this.menuSelectedIndex = 0;
  }

  startNewGame(): void {
    this.reset(this.seed, "playing");
    this.events.push({ type: "uiConfirm" });
  }

  openMainMenu(): void {
    this.refreshSaveSummary();
    this.mode = "menu";
    this.menuSelectedIndex = 0;
    this.jetpackActive = false;
    this.winchHoldSec = 0;
    this.toast = null;
    this.actionGuardFrames = 2;
    this.events.push({ type: "uiBack" });
  }

  activateMainMenuOption(id: MainMenuOptionView["id"]): void {
    switch (id) {
      case "load":
        if (!this.loadSavedGame()) {
          this.pushToast("Saved game could not be loaded.", "warn", 2.8);
        }
        break;
      case "new":
        this.startNewGame();
        break;
      case "launcher":
        this.returnToLauncherRequested = true;
        break;
    }
  }

  sellAllLoot(): number {
    if (this.backpack.length === 0) {
      return 0;
    }
    const count = this.backpack.length;
    const value = this.getBackpackValue();
    this.backpack = [];
    this.cash += value;
    this.stats.totalCashEarned += value;
    this.events.push({ type: "sell", count, totalValue: value });
    this.pushToast(`Sold ${String(count)} items for +$${String(value)}!`, "success", 3.0);
    return value;
  }

  activateShopItem(id: ShopItemId): boolean {
    switch (id) {
      case "sell":
        return this.sellAllLoot() > 0;
      case "shovel": {
        const next = SHOVEL_TIERS[this.shovelTierIdx + 1];
        if (!next || this.cash < next.cost) return false;
        this.cash -= next.cost;
        this.shovelTierIdx += 1;
        this.events.push({ type: "upgrade", label: next.name });
        this.pushToast(`Equipped ${next.name}!`, "success", 3.2);
        return true;
      }
      case "battery": {
        const next = BATTERY_TIERS[this.batteryTierIdx + 1];
        if (!next || this.cash < next.cost) return false;
        this.cash -= next.cost;
        this.batteryTierIdx += 1;
        this.battery = next.capacity;
        this.events.push({ type: "upgrade", label: next.name });
        this.pushToast(`Installed ${next.name} (${String(next.capacity)} Energy)!`, "success", 3.2);
        return true;
      }
      case "backpack": {
        const next = BACKPACK_TIERS[this.backpackTierIdx + 1];
        if (!next || this.cash < next.cost) return false;
        this.cash -= next.cost;
        this.backpackTierIdx += 1;
        this.events.push({ type: "upgrade", label: next.name });
        this.pushToast(
          `Upgraded to ${next.name} (${String(next.capacity)} slots)!`,
          "success",
          3.2,
        );
        return true;
      }
      case "jetpack": {
        const next = JETPACK_TIERS[this.jetpackTierIdx + 1];
        if (!next || this.cash < next.cost) return false;
        this.cash -= next.cost;
        this.jetpackTierIdx += 1;
        this.events.push({ type: "upgrade", label: next.name });
        this.pushToast(`Equipped ${next.name}!`, "success", 3.2);
        return true;
      }
      case "headlamp": {
        if (this.headlampOwned || this.cash < HEADLAMP_COST) return false;
        this.cash -= HEADLAMP_COST;
        this.headlampOwned = true;
        this.headlampEnabled = true;
        this.events.push({ type: "upgrade", label: "LED Headlamp" });
        this.pushToast("Equipped LED Headlamp!", "success", 3.2);
        return true;
      }
      case "dynamite": {
        if (this.dynamite >= DYNAMITE_MAX || this.cash < DYNAMITE_COST) return false;
        this.cash -= DYNAMITE_COST;
        this.dynamite += 1;
        this.events.push({ type: "upgrade", label: "Dynamite" });
        this.pushToast(
          `Bought Dynamite (${String(this.dynamite)}/${String(DYNAMITE_MAX)})`,
          "info",
          2.2,
        );
        return true;
      }
      case "lamp": {
        if (this.lamps >= LAMP_MAX || this.cash < LAMP_COST) return false;
        this.cash -= LAMP_COST;
        this.lamps += 1;
        this.events.push({ type: "upgrade", label: "Glow Lamp" });
        this.pushToast(`Bought Glow Lamp (${String(this.lamps)}/${String(LAMP_MAX)})`, "info", 2.2);
        return true;
      }
    }
  }

  openShop(): void {
    this.mode = "shop";
    this.shopSelectedIndex = this.backpack.length > 0 ? 0 : 1;
    this.jetpackActive = false;
    this.winchHoldSec = 0;
    this.actionGuardFrames = 2;
    this.events.push({ type: "uiConfirm" });
  }

  closeShop(): void {
    this.mode = "playing";
    this.actionGuardFrames = 2;
    this.winchHoldSec = 0;
    this.winchLockUntilRelease = true;
    this.events.push({ type: "uiBack" });
  }

  openPause(): void {
    this.mode = "paused";
    this.pauseSelectedIndex = 0;
    this.saveJustConfirmed = false;
    this.jetpackActive = false;
    this.winchHoldSec = 0;
    this.actionGuardFrames = 2;
    this.events.push({ type: "uiBack" });
  }

  closePause(fromBack = false): void {
    this.mode = "playing";
    this.actionGuardFrames = 2;
    this.winchHoldSec = 0;
    this.winchLockUntilRelease = true;
    this.events.push({ type: fromBack ? "uiBack" : "uiConfirm" });
  }

  setPaused(paused: boolean): void {
    if (paused && this.mode === "playing") {
      this.openPause();
    } else if (!paused && this.mode === "paused") {
      this.closePause();
    }
  }

  setMenuSelectedIndex(index: number): void {
    if (this.menuSelectedIndex !== index) {
      this.menuSelectedIndex = index;
      this.events.push({ type: "uiMove" });
    }
  }

  setShopSelectedIndex(index: number): void {
    if (this.shopSelectedIndex !== index) {
      this.shopSelectedIndex = index;
      this.events.push({ type: "uiMove" });
    }
  }

  setPauseSelectedIndex(index: number): void {
    if (this.pauseSelectedIndex !== index) {
      this.pauseSelectedIndex = index;
      this.events.push({ type: "uiMove" });
    }
  }

  setVictorySelectedIndex(index: number): void {
    if (this.victorySelectedIndex !== index) {
      this.victorySelectedIndex = index;
      this.events.push({ type: "uiMove" });
    }
  }

  activatePauseOption(id: PauseOptionView["id"]): void {
    switch (id) {
      case "resume":
        this.closePause();
        break;
      case "save":
        this.saveGame();
        break;
      case "menu":
        this.openMainMenu();
        break;
    }
  }

  activateVictoryOption(id: VictoryOptionView["id"]): void {
    switch (id) {
      case "continue":
        this.mode = "playing";
        this.actionGuardFrames = 2;
        this.winchHoldSec = 0;
        this.winchLockUntilRelease = true;
        this.events.push({ type: "uiConfirm" });
        break;
      case "restart":
        this.startNewGame();
        break;
      case "menu":
        this.openMainMenu();
        break;
    }
  }

  triggerEmergencyRescue(): void {
    const penalty = this.getWinchFee();
    this.cash = Math.max(0, this.cash - penalty);
    this.playerX = CHARGER_PAD_POS.x;
    this.playerY = 0;
    this.playerZ = CHARGER_PAD_POS.z;
    this.velX = 0;
    this.velY = 0;
    this.velZ = 0;
    this.grounded = true;
    this.jetpackActive = false;
    this.winchHoldSec = 0;
    this.winchLockUntilRelease = true;
    this.battery = Math.max(this.battery, this.getBatteryTier().capacity * 0.4);
    this.events.push({ type: "rescue", penalty });
    this.pushToast(
      penalty > 0
        ? `Winched back to the Solar Pad! Tow fee: -$${String(penalty)}`
        : "Winched back to the Solar Pad! (Free tow — you're broke.)",
      "warn",
      3.8,
    );
    this.updateProximityAndTarget();
  }

  /**
   * Debug/test helper: carves a clean vertical shaft from surface down to `targetDepth` at (x, z).
   */
  carveDebugShaft(x: number, z: number, targetDepth: number, radius = 1.65): void {
    const maxD = clamp(targetDepth, 1, BEDROCK_DEPTH - 0.5);
    for (let d = 0; d <= maxD; d += 0.65) {
      this.world.carveSphere(x, -d, z, radius, 99, true);
    }
    this.revealLootAndPipesNear(x, -maxD * 0.5, z, maxD + radius);
    this.updateProximityAndTarget();
  }

  update(dt: number, input: InputSnapshot): void {
    if (this.toast) {
      this.toast.remainingSec -= dt;
      if (this.toast.remainingSec <= 0) {
        this.toast = null;
      }
    }
    if (this.fullBackpackToastCooldown > 0) {
      this.fullBackpackToastCooldown = Math.max(0, this.fullBackpackToastCooldown - dt);
    }
    if (this.warnToastCooldown > 0) {
      this.warnToastCooldown = Math.max(0, this.warnToastCooldown - dt);
    }
    if (this.menuRepeatCooldown > 0) {
      this.menuRepeatCooldown = Math.max(0, this.menuRepeatCooldown - dt);
    }

    if (this.mode === "menu") {
      this.updateMainMenuInput(input);
      return;
    }
    if (this.mode === "shop") {
      this.updateShopInput(input);
      return;
    }
    if (this.mode === "paused") {
      this.updatePauseInput(input);
      return;
    }
    if (this.mode === "victory") {
      this.updateVictoryInput(input);
      return;
    }

    // Playing mode
    if (input.justPressed.pause) {
      this.openPause();
      return;
    }

    if (this.frozen) {
      this.updateProximityAndTarget();
      return;
    }

    this.stats.elapsedSec += dt;

    if (this.digCooldown > 0) {
      this.digCooldown = Math.max(0, this.digCooldown - dt);
    }
    if (this.swingAnim > 0) {
      this.swingAnim = Math.max(0, this.swingAnim - dt * 3.8);
    }

    const guarded = this.actionGuardFrames > 0;
    if (this.actionGuardFrames > 0) {
      this.actionGuardFrames -= 1;
    }

    // 1. Gamepad Right-Stick Camera Look
    if (Math.abs(input.aimX) > 0 || Math.abs(input.aimY) > 0) {
      this.yaw += input.aimX * LOOK_SENSITIVITY_STICK * dt;
      this.pitch = clamp(
        this.pitch - input.aimY * LOOK_SENSITIVITY_STICK * dt,
        MIN_PITCH,
        MAX_PITCH,
      );
    }

    // 2. Player Movement, Jump & Jetpack
    stepPlayerPhysics(this, this.world, dt, input, guarded, this.getJetpackTier());

    // 3. Active Dynamite Projectiles & Fuses
    this.updateDynamite(dt);

    // 4. Proximity Checks, Solar Charging, & Terrain Target Raycast
    this.updateProximityAndTarget();

    if (this.onChargerPad && this.battery < this.getBatteryTier().capacity) {
      this.battery = Math.min(
        this.getBatteryTier().capacity,
        this.battery + CHARGER_RECHARGE_RATE * dt,
      );
    }

    // 5. Interact with Shed Shop (X / R)
    if (!guarded && this.nearShop && input.justPressed.actionSecondary) {
      this.openShop();
      return;
    }

    // 6. Headlamp Toggle (Y / Q — requires purchasing LED Headlamp at the Shed Shop)
    if (!guarded && input.justPressed.actionTertiary) {
      if (!this.headlampOwned) {
        if (this.warnToastCooldown <= 0) {
          this.pushToast(
            `No Headlamp yet! Buy one at the Shed Shop ($${String(HEADLAMP_COST)}).`,
            "info",
            2.4,
          );
          this.warnToastCooldown = 1.6;
        }
      } else {
        this.headlampEnabled = !this.headlampEnabled;
        this.pushToast(this.headlampEnabled ? "Headlamp ON" : "Headlamp OFF", "info", 1.5);
      }
    }

    // 6b. Surface Winch Rescue (Hold B / Backspace for 1s to prevent accidental spend)
    if (!input.held.cancel) {
      this.winchLockUntilRelease = false;
      this.winchHoldSec = 0;
    } else if (!guarded && !this.winchLockUntilRelease && !input.held.pause && !this.onChargerPad) {
      this.winchHoldSec += dt;
      if (this.winchHoldSec >= WINCH_HOLD_SECONDS) {
        this.triggerEmergencyRescue();
      }
    } else {
      this.winchHoldSec = 0;
    }

    // 7. Place Glow Lamp (LB / Shift)
    if (!guarded && input.justPressed.bumperLeft) {
      this.tryPlaceLamp();
    }

    // 8. Throw Dynamite (RB / F)
    if (!guarded && input.justPressed.bumperRight) {
      this.tryThrowDynamite();
    }

    // 9. Digging (RT / Left Click)
    if (!input.held.triggerRight) {
      this.digLockUntilRelease = false;
    } else if (!guarded && !this.digLockUntilRelease && this.digCooldown <= 0) {
      this.tryDig();
    }

    // 10. Collect Revealed Nearby Loot & Track Max Depth
    this.collectNearbyLoot();
    const depth = this.getPlayerDepth();
    if (depth > this.stats.maxDepth) {
      this.stats.maxDepth = depth;
    }
  }

  private updateMainMenuInput(input: InputSnapshot): void {
    if (this.actionGuardFrames > 0) {
      this.actionGuardFrames -= 1;
      return;
    }
    const options = this.getMainMenuOptions();
    if (input.justPressed.cancel || input.justPressed.pause) {
      this.returnToLauncherRequested = true;
      return;
    }
    const moveDir = this.readMenuVerticalStep(input);
    if (moveDir !== 0) {
      this.menuSelectedIndex = (this.menuSelectedIndex + moveDir + options.length) % options.length;
      this.events.push({ type: "uiMove" });
    }
    if (input.justPressed.confirm) {
      const selected = options[this.menuSelectedIndex];
      if (selected) {
        this.activateMainMenuOption(selected.id);
      }
    }
  }

  private updateShopInput(input: InputSnapshot): void {
    if (this.actionGuardFrames > 0) {
      this.actionGuardFrames -= 1;
      return;
    }
    const items = this.getShopItems();
    if (input.justPressed.cancel || input.justPressed.pause) {
      this.closeShop();
      return;
    }
    const moveDir = this.readMenuVerticalStep(input);
    if (moveDir !== 0) {
      this.shopSelectedIndex = (this.shopSelectedIndex + moveDir + items.length) % items.length;
      this.events.push({ type: "uiMove" });
    }
    if (input.justPressed.confirm) {
      const selected = items[this.shopSelectedIndex];
      if (selected) {
        this.activateShopItem(selected.id);
      }
    }
  }

  private updatePauseInput(input: InputSnapshot): void {
    if (this.actionGuardFrames > 0) {
      this.actionGuardFrames -= 1;
      return;
    }
    const options = this.getPauseOptions();
    if (input.justPressed.cancel || input.justPressed.pause) {
      this.closePause(true);
      return;
    }
    const moveDir = this.readMenuVerticalStep(input);
    if (moveDir !== 0) {
      this.pauseSelectedIndex =
        (this.pauseSelectedIndex + moveDir + options.length) % options.length;
      this.events.push({ type: "uiMove" });
    }
    if (input.justPressed.confirm) {
      const selected = options[this.pauseSelectedIndex];
      if (selected) {
        this.activatePauseOption(selected.id);
      }
    }
  }

  private updateVictoryInput(input: InputSnapshot): void {
    if (this.actionGuardFrames > 0) {
      this.actionGuardFrames -= 1;
      return;
    }
    const options = this.getVictoryOptions();
    if (input.justPressed.cancel) {
      this.activateVictoryOption("continue");
      return;
    }
    const moveDir = this.readMenuVerticalStep(input);
    if (moveDir !== 0) {
      this.victorySelectedIndex =
        (this.victorySelectedIndex + moveDir + options.length) % options.length;
      this.events.push({ type: "uiMove" });
    }
    if (input.justPressed.confirm) {
      const selected = options[this.victorySelectedIndex];
      if (selected) {
        this.activateVictoryOption(selected.id);
      }
    }
  }

  private readMenuVerticalStep(input: InputSnapshot): number {
    if (input.justPressed.up || input.justPressed.dpadUp) {
      this.menuRepeatCooldown = 0.2;
      return -1;
    }
    if (input.justPressed.down || input.justPressed.dpadDown) {
      this.menuRepeatCooldown = 0.2;
      return 1;
    }
    if (this.menuRepeatCooldown <= 0) {
      if (input.held.dpadUp || (input.held.up && input.moveY < -0.5)) {
        this.menuRepeatCooldown = 0.16;
        return -1;
      }
      if (input.held.dpadDown || (input.held.down && input.moveY > 0.5)) {
        this.menuRepeatCooldown = 0.16;
        return 1;
      }
    }
    return 0;
  }

  private tryDig(): void {
    const target = this.currentTarget;
    if (!target) {
      return;
    }

    const shovel = this.getShovelTier();
    this.digCooldown = shovel.cooldownSec;
    this.swingAnim = 1.0;

    const hitPos: Vec3 = { x: target.point.x, y: target.point.y, z: target.point.z };

    if (!target.insideDigZone) {
      if (this.warnToastCooldown <= 0) {
        this.pushToast(
          "Dig inside the white chalk square! HOA forbids lawn trenches.",
          "warn",
          2.4,
        );
        this.warnToastCooldown = 1.8;
      }
      this.events.push({ type: "hardBlock", pos: hitPos, requiredHardness: 1 });
      return;
    }

    if (target.isBedrock) {
      if (this.warnToastCooldown <= 0) {
        this.pushToast("Solid bedrock! You've reached the absolute bottom.", "info", 2.4);
        this.warnToastCooldown = 1.8;
      }
      this.events.push({ type: "hardBlock", pos: hitPos, requiredHardness: 99 });
      return;
    }

    if (this.battery <= 0.01) {
      if (this.warnToastCooldown <= 0) {
        this.pushToast("Battery empty!", "warn", 2.4);
        this.warnToastCooldown = 2.0;
      }
      return;
    }

    const result = this.world.carveSphere(
      hitPos.x,
      hitPos.y,
      hitPos.z,
      shovel.digRadius,
      shovel.maxHardness,
    );

    if (result.hitBedrock) {
      if (this.warnToastCooldown <= 0) {
        this.pushToast("Solid bedrock! You've reached the absolute bottom.", "info", 2.4);
        this.warnToastCooldown = 1.8;
      }
      this.events.push({
        type: "hardBlock",
        pos: hitPos,
        requiredHardness: 99,
      });
      return;
    }

    if (result.blockedByHardness) {
      const neededTier = SHOVEL_TIERS.find((t) => t.maxHardness >= result.requiredHardness);
      const neededName = neededTier ? neededTier.name : "Dynamite";
      if (this.warnToastCooldown <= 0) {
        this.pushToast(`Too hard! Upgrade to ${neededName} or use Dynamite!`, "warn", 2.6);
        this.warnToastCooldown = 1.5;
      }
      this.events.push({
        type: "hardBlock",
        pos: hitPos,
        requiredHardness: result.requiredHardness,
      });
      return;
    }

    if (result.dugVolume > 0) {
      const energyUsed = shovel.energyCost * result.stratum.energyMultiplier;
      this.battery = Math.max(0, this.battery - energyUsed);
      this.stats.totalDirtDug += result.dugVolume;
      this.events.push({
        type: "dig",
        pos: hitPos,
        color: result.stratum.color,
        hard: false,
      });
      this.revealLootAndPipesNear(hitPos.x, hitPos.y, hitPos.z, shovel.digRadius + 0.9);
      this.updateProximityAndTarget();
    }
  }

  private tryPlaceLamp(): void {
    if (this.lamps <= 0) {
      this.pushToast("Out of Glow Lamps! Buy more at the Shed Shop.", "warn", 2.2);
      return;
    }
    const eye = this.getEyePosition();
    const dir = this.getLookDirection();
    const hit = this.world.raycastTerrain(eye, dir, 5.4);
    if (!hit) {
      this.pushToast("Aim at a tunnel wall or floor to stick a Glow Lamp.", "info", 2.0);
      return;
    }
    this.lamps -= 1;
    const pos: Vec3 = {
      x: hit.point.x + hit.normal.x * 0.16,
      y: hit.point.y + hit.normal.y * 0.16,
      z: hit.point.z + hit.normal.z * 0.16,
    };
    if (this.placedLamps.length >= MAX_PLACED_LAMPS) {
      this.placedLamps.shift();
    }
    this.placedLamps.push({
      id: `lamp-${String(this.nextEntityUid++)}`,
      pos,
      normal: hit.normal,
    });
    this.events.push({ type: "lampPlaced", pos });
    this.pushToast(`Glow Lamp placed (${String(this.lamps)} left)`, "info", 1.8);
  }

  private tryThrowDynamite(): void {
    if (this.dynamite <= 0) {
      this.pushToast("Out of Dynamite! Buy more at the Shed Shop.", "warn", 2.2);
      return;
    }
    this.dynamite -= 1;
    const eye = this.getEyePosition();
    const dir = this.getLookDirection();
    this.activeDynamite.push({
      id: `dyn-${String(this.nextEntityUid++)}`,
      x: eye.x + dir.x * 0.6,
      y: eye.y + dir.y * 0.6 - 0.12,
      z: eye.z + dir.z * 0.6,
      vx: dir.x * DYNAMITE_THROW_SPEED + this.velX * 0.35,
      vy: dir.y * DYNAMITE_THROW_SPEED + 1.8,
      vz: dir.z * DYNAMITE_THROW_SPEED + this.velZ * 0.35,
      fuseRemaining: DYNAMITE_FUSE_SECONDS,
    });
    this.events.push({ type: "dynamiteThrown" });
    this.pushToast("Fire in the hole!", "warn", 1.4);
  }

  private updateDynamite(dt: number): void {
    for (let i = this.activeDynamite.length - 1; i >= 0; i -= 1) {
      const stick = this.activeDynamite[i];
      if (!stick) continue;
      stick.vy -= PLAYER_GRAVITY * 0.8 * dt;
      const travel = Math.hypot(stick.vx, stick.vy, stick.vz) * dt;
      const substeps = travel > 0.35 ? Math.min(8, Math.ceil(travel / 0.35)) : 1;
      const subDt = dt / substeps;
      for (let s = 0; s < substeps; s += 1) {
        const nextX = stick.x + stick.vx * subDt;
        const nextY = stick.y + stick.vy * subDt;
        const nextZ = stick.z + stick.vz * subDt;

        if (this.world.sampleDensity(nextX, nextY, nextZ) > 0) {
          stick.vx *= 0.25;
          stick.vy = -stick.vy * 0.2;
          stick.vz *= 0.25;
          break;
        }
        stick.x = nextX;
        stick.y = nextY;
        stick.z = nextZ;
      }

      stick.fuseRemaining -= dt;
      if (stick.fuseRemaining <= 0) {
        this.activeDynamite.splice(i, 1);
        const pos: Vec3 = { x: stick.x, y: stick.y, z: stick.z };
        const result = this.world.carveSphere(pos.x, pos.y, pos.z, DYNAMITE_BLAST_RADIUS, 99, true);
        this.stats.totalDirtDug += result.dugVolume;
        this.revealLootAndPipesNear(pos.x, pos.y, pos.z, DYNAMITE_BLAST_RADIUS + 1.1);
        this.events.push({ type: "explosion", pos, color: result.stratum.color });
      }
    }
  }

  private revealLootAndPipesNear(cx: number, cy: number, cz: number, checkRadius: number): void {
    for (const item of this.lootItems) {
      if (item.collected || item.revealed) continue;
      const dist = Math.hypot(item.pos.x - cx, item.pos.y - cy, item.pos.z - cz);
      if (dist <= checkRadius + 0.8) {
        const d = this.world.sampleDensity(item.pos.x, item.pos.y, item.pos.z);
        if (d <= 0.22) {
          item.revealed = true;
        }
      }
    }

    for (const pipe of this.utilityPipes) {
      const closestX =
        pipe.spec.axis === "x"
          ? clamp(cx, pipe.pos.x - PIPE_HALF_LENGTH, pipe.pos.x + PIPE_HALF_LENGTH)
          : pipe.pos.x;
      const closestZ =
        pipe.spec.axis === "z"
          ? clamp(cz, pipe.pos.z - PIPE_HALF_LENGTH, pipe.pos.z + PIPE_HALF_LENGTH)
          : pipe.pos.z;
      const dist = Math.hypot(closestX - cx, pipe.pos.y - cy, closestZ - cz);
      if (dist <= checkRadius + 0.9) {
        pipe.revealed = true;
        if (!pipe.triggered) {
          pipe.triggered = true;
          this.stats.pipesNicked += 1;
          this.events.push({
            type: "pipeHit",
            pos: { x: closestX, y: pipe.pos.y, z: closestZ },
            color: pipe.spec.color,
            label: pipe.spec.label,
          });
          this.pushToast(pipe.spec.toastMessage, "comic", 4.5);
        }
      }
    }
  }

  private collectNearbyLoot(): void {
    const cap = this.getBackpackTier().capacity;
    const px = this.playerX;
    const py = this.playerY + 0.8;
    const pz = this.playerZ;
    const revealDistSq = 3.8 * 3.8;
    const collectDistSq = 1.85 * 1.85;

    for (const item of this.lootItems) {
      if (item.collected) continue;
      const dx = item.pos.x - px;
      const dy = item.pos.y - py;
      const dz = item.pos.z - pz;
      const distSq = dx * dx + dy * dy + dz * dz;

      // Reveal if carved open even outside immediate carve call
      if (!item.revealed && distSq <= revealDistSq) {
        const d = this.world.sampleDensity(item.pos.x, item.pos.y, item.pos.z);
        if (d <= 0.22) {
          item.revealed = true;
        }
      }

      if (!item.revealed || distSq > collectDistSq) {
        continue;
      }

      // Grand Finale Vault triggers victory immediately regardless of backpack space
      if (item.def.shape === "vault") {
        item.collected = true;
        this.vaultUnlocked = true;
        this.cash += item.def.value;
        this.stats.totalCashEarned += item.def.value;
        this.stats.treasuresCollected += 1;
        this.mode = "victory";
        this.victorySelectedIndex = 0;
        this.jetpackActive = false;
        this.winchHoldSec = 0;
        this.actionGuardFrames = 2;
        this.events.push({ type: "victory" });
        this.pushToast("YOU HIT ROCK BOTTOM! Ancient 811 Vault unlocked (+$1000)!", "success", 5.5);
        return;
      }

      if (this.backpack.length >= cap) {
        if (this.fullBackpackToastCooldown <= 0) {
          this.pushToast("Backpack full! Surface and sell at the Shed Shop.", "warn", 2.8);
          this.fullBackpackToastCooldown = 2.6;
        }
        continue;
      }

      item.collected = true;
      this.backpack.push(item.def);
      this.stats.treasuresCollected += 1;
      this.events.push({
        type: "loot",
        name: item.def.name,
        value: item.def.value,
        pos: item.pos,
      });
      this.pushToast(`Found ${item.def.name} ($${String(item.def.value)})`, "success", 2.4);
    }
  }

  private updateProximityAndTarget(): void {
    const shopDx = this.playerX - SHED_TERMINAL_POS.x;
    const shopDz = this.playerZ - SHED_TERMINAL_POS.z;
    this.nearShop =
      Math.abs(this.playerY) < 0.9 &&
      shopDx * shopDx + shopDz * shopDz <= SHOP_INTERACT_RADIUS * SHOP_INTERACT_RADIUS;

    const chargerDx = this.playerX - CHARGER_PAD_POS.x;
    const chargerDz = this.playerZ - CHARGER_PAD_POS.z;
    this.onChargerPad =
      Math.abs(this.playerY) < 0.6 &&
      chargerDx * chargerDx + chargerDz * chargerDz <= CHARGER_PAD_RADIUS * CHARGER_PAD_RADIUS;

    const cosPitch = Math.cos(this.pitch);
    const hit = this.world.raycastTerrainInto(
      this.playerX,
      this.playerY + PLAYER_EYE_HEIGHT,
      this.playerZ,
      Math.sin(this.yaw) * cosPitch,
      Math.sin(this.pitch),
      Math.cos(this.yaw) * cosPitch,
      this.getShovelTier().digReach,
      this.targetHitScratch,
    );
    this.currentTarget = hit ? this.targetHitScratch : null;

    // Metal detector distance to nearest uncollected loot within 6.5m (squared distance in hot loop)
    const detectorY = this.playerY + 0.5;
    let closestSq = Infinity;
    for (const item of this.lootItems) {
      if (item.collected) continue;
      const dx = item.pos.x - this.playerX;
      const dy = item.pos.y - detectorY;
      const dz = item.pos.z - this.playerZ;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < closestSq) {
        closestSq = dSq;
      }
    }
    this.nearestHiddenLootDist = closestSq <= 6.5 * 6.5 ? Math.sqrt(closestSq) : null;
  }
}
