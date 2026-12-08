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
  INITIAL_DYNAMITE,
  INITIAL_LAMPS,
  JETPACK_TIERS,
  LAMP_COST,
  LAMP_MAX,
  LOOK_SENSITIVITY_MOUSE,
  LOOK_SENSITIVITY_STICK,
  LOOT_CATALOG,
  MAX_FALL_SPEED,
  MAX_FLIGHT_HEIGHT,
  MAX_PITCH,
  MIN_PITCH,
  PLAYER_AIR_CONTROL,
  PLAYER_EYE_HEIGHT,
  PLAYER_GRAVITY,
  PLAYER_HEIGHT,
  PLAYER_JUMP_SPEED,
  PLAYER_RADIUS,
  PLAYER_SPAWN_PITCH,
  PLAYER_SPAWN_X,
  PLAYER_SPAWN_Y,
  PLAYER_SPAWN_YAW,
  PLAYER_SPAWN_Z,
  PLAYER_WALK_SPEED,
  RESCUE_CASH_PENALTY_RATIO,
  SHED_TERMINAL_POS,
  SHOP_INTERACT_RADIUS,
  SHOVEL_TIERS,
  UTILITY_PIPE_SPECS,
  VICTORY_VAULT_DEPTH,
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
import { VoxelWorld, type TerrainRaycastHit, type Vec3 } from "./voxelWorld.ts";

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

export type ShopItemId =
  "sell" | "shovel" | "battery" | "backpack" | "jetpack" | "dynamite" | "lamp";

export interface ShopItemView {
  readonly id: ShopItemId;
  readonly title: string;
  readonly subtitle: string;
  readonly priceLabel: string;
  readonly canAfford: boolean;
  readonly maxed: boolean;
}

export interface MainMenuOptionView {
  readonly id: "load" | "new" | "launcher";
  readonly label: string;
  readonly subtitle: string;
}

export interface PauseOptionView {
  readonly id: "resume" | "save" | "rescue" | "menu";
  readonly label: string;
  readonly subtitle: string;
}

export interface VictoryOptionView {
  readonly id: "continue" | "restart" | "menu";
  readonly label: string;
}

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

export class DigSimulation {
  readonly world = new VoxelWorld();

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
  headlampEnabled = true;

  // Economy & upgrades (0-based tier indices)
  cash = 0;
  shovelTierIdx = 0;
  batteryTierIdx = 0;
  backpackTierIdx = 0;
  jetpackTierIdx = 0;
  battery = BATTERY_TIERS[0]?.capacity ?? 100;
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
  private actionGuardFrames = 0;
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
    this.seed = seed;
    this.world.reset();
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
    this.headlampEnabled = true;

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
    this.refreshSaveSummary();
    this.updateProximityAndTarget();
    if (targetMode === "playing") {
      this.pushToast(
        "Welcome to your backyard! Dig straight down inside the chalk zone.",
        "info",
        5.0,
      );
    } else {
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
    const tier = SHOVEL_TIERS[clamp(this.shovelTierIdx, 0, SHOVEL_TIERS.length - 1)];
    if (tier) {
      return tier;
    }
    return {
      tier: 1,
      name: "Rusty Shovel",
      cost: 0,
      digRadius: 1.12,
      digReach: 3.7,
      cooldownSec: 0.34,
      maxHardness: 1,
      energyCost: 4.5,
      description: "Breaks Topsoil & Clay",
    };
  }

  getBatteryTier(): BatteryTier {
    const tier = BATTERY_TIERS[clamp(this.batteryTierIdx, 0, BATTERY_TIERS.length - 1)];
    if (tier) {
      return tier;
    }
    return { tier: 1, name: "Lawnmower Cell", cost: 0, capacity: 100, description: "100 Energy" };
  }

  getBackpackTier(): BackpackTier {
    const tier = BACKPACK_TIERS[clamp(this.backpackTierIdx, 0, BACKPACK_TIERS.length - 1)];
    if (tier) {
      return tier;
    }
    return { tier: 1, name: "Canvas Tote", cost: 0, capacity: 6, description: "Holds 6 items" };
  }

  getJetpackTier(): JetpackTier {
    const tier = JETPACK_TIERS[clamp(this.jetpackTierIdx, 0, JETPACK_TIERS.length - 1)];
    if (tier) {
      return tier;
    }
    return {
      tier: 1,
      name: "Leaf-Blower Pack",
      cost: 0,
      thrustAccel: 24.5,
      maxAscentSpeed: 5.2,
      energyPerSec: 16,
      description: "Basic shaft lift",
    };
  }

  getPlayerDepth(): number {
    return Math.max(0, -this.playerY);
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

  consumeEvents(): SimEvent[] {
    if (this.events.length === 0) {
      return [];
    }
    const copy = this.events.slice();
    this.events.length = 0;
    return copy;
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
    const backpackVal = this.getBackpackValue();
    const nextShovel = SHOVEL_TIERS[this.shovelTierIdx + 1];
    const nextBattery = BATTERY_TIERS[this.batteryTierIdx + 1];
    const nextBackpack = BACKPACK_TIERS[this.backpackTierIdx + 1];
    const nextJetpack = JETPACK_TIERS[this.jetpackTierIdx + 1];

    return [
      {
        id: "sell",
        title: "Sell Backpack Loot",
        subtitle:
          this.backpack.length > 0
            ? `${String(this.backpack.length)} item${this.backpack.length === 1 ? "" : "s"} ready to cash out`
            : "Dig up buried treasure first",
        priceLabel: backpackVal > 0 ? `+$${String(backpackVal)}` : "EMPTY",
        canAfford: this.backpack.length > 0,
        maxed: false,
      },
      {
        id: "shovel",
        title: nextShovel ? `Upgrade: ${nextShovel.name}` : `Tool: ${this.getShovelTier().name}`,
        subtitle: nextShovel ? nextShovel.description : "Maximum dig tier unlocked",
        priceLabel: nextShovel ? `$${String(nextShovel.cost)}` : "MAX",
        canAfford: nextShovel ? this.cash >= nextShovel.cost : false,
        maxed: !nextShovel,
      },
      {
        id: "battery",
        title: nextBattery
          ? `Upgrade: ${nextBattery.name}`
          : `Battery: ${this.getBatteryTier().name}`,
        subtitle: nextBattery ? nextBattery.description : "Maximum battery unlocked",
        priceLabel: nextBattery ? `$${String(nextBattery.cost)}` : "MAX",
        canAfford: nextBattery ? this.cash >= nextBattery.cost : false,
        maxed: !nextBattery,
      },
      {
        id: "backpack",
        title: nextBackpack
          ? `Upgrade: ${nextBackpack.name}`
          : `Pack: ${this.getBackpackTier().name}`,
        subtitle: nextBackpack ? nextBackpack.description : "Maximum backpack unlocked",
        priceLabel: nextBackpack ? `$${String(nextBackpack.cost)}` : "MAX",
        canAfford: nextBackpack ? this.cash >= nextBackpack.cost : false,
        maxed: !nextBackpack,
      },
      {
        id: "jetpack",
        title: nextJetpack
          ? `Upgrade: ${nextJetpack.name}`
          : `Jetpack: ${this.getJetpackTier().name}`,
        subtitle: nextJetpack ? nextJetpack.description : "Maximum jetpack unlocked",
        priceLabel: nextJetpack ? `$${String(nextJetpack.cost)}` : "MAX",
        canAfford: nextJetpack ? this.cash >= nextJetpack.cost : false,
        maxed: !nextJetpack,
      },
      {
        id: "dynamite",
        title: `Buy Dynamite (${String(this.dynamite)}/${String(DYNAMITE_MAX)})`,
        subtitle: "Blasts through any hardness",
        priceLabel: this.dynamite >= DYNAMITE_MAX ? "FULL" : `$${String(DYNAMITE_COST)}`,
        canAfford: this.dynamite < DYNAMITE_MAX && this.cash >= DYNAMITE_COST,
        maxed: this.dynamite >= DYNAMITE_MAX,
      },
      {
        id: "lamp",
        title: `Buy Glow Lamp (${String(this.lamps)}/${String(LAMP_MAX)})`,
        subtitle: "Lights up dark underground shafts",
        priceLabel: this.lamps >= LAMP_MAX ? "FULL" : `$${String(LAMP_COST)}`,
        canAfford: this.lamps < LAMP_MAX && this.cash >= LAMP_COST,
        maxed: this.lamps >= LAMP_MAX,
      },
    ];
  }

  getMainMenuOptions(): readonly MainMenuOptionView[] {
    const options: MainMenuOptionView[] = [];
    if (this.saveSummary) {
      const s = this.saveSummary;
      options.push({
        id: "load",
        label: "Load Saved Game",
        subtitle: `Depth ${s.depth.toFixed(1)}m · $${String(s.cash)} · ${s.shovelName}`,
      });
    }
    options.push({
      id: "new",
      label: "Start New Game",
      subtitle: this.saveSummary
        ? "Fresh backyard excavation (keeps save until you save over it)"
        : "Grab your shovel and carve into the backyard",
    });
    options.push({
      id: "launcher",
      label: "Return to Launcher",
      subtitle: "Back to Xbox Games selection",
    });
    return options;
  }

  getPauseOptions(): readonly PauseOptionView[] {
    return [
      { id: "resume", label: "Resume Digging", subtitle: "" },
      {
        id: "save",
        label: "Save Game",
        subtitle: this.saveJustConfirmed
          ? "Saved! Progress stored locally."
          : "Save your carved hole, gear & cash",
      },
      { id: "rescue", label: "Surface Winch Rescue", subtitle: "Tow back to Solar Charger Pad" },
      { id: "menu", label: "Main Menu", subtitle: "Return to the game title screen" },
    ];
  }

  getVictoryOptions(): readonly VictoryOptionView[] {
    return [
      { id: "continue", label: "Keep Digging" },
      { id: "restart", label: "Start Fresh Yard" },
      { id: "menu", label: "Main Menu" },
    ];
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
    return this.applySaveData(data);
  }

  applySaveData(data: DigSaveData): boolean {
    const expectedVoxels = this.world.gridX * this.world.gridY * this.world.gridZ;
    const densityBytes = decodeRleBytes(data.densityRleBase64, expectedVoxels);
    if (!densityBytes) {
      return false;
    }

    this.reset(data.seed, "playing");
    if (!this.world.importDensityBytes(densityBytes)) {
      return false;
    }

    this.playerX = data.player.x;
    this.playerY = data.player.y;
    this.playerZ = data.player.z;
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
    this.headlampEnabled = data.economy.headlampEnabled;
    this.vaultUnlocked = data.economy.vaultUnlocked;

    const lootById = new Map<string, LootDef>();
    for (const def of LOOT_CATALOG) {
      lootById.set(def.id, def);
    }
    this.backpack = [];
    for (const id of data.backpackIds) {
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
    this.nextEntityUid = this.placedLamps.length + 1;

    this.stats.maxDepth = data.stats.maxDepth;
    this.stats.totalCashEarned = data.stats.totalCashEarned;
    this.stats.totalDirtDug = data.stats.totalDirtDug;
    this.stats.treasuresCollected = data.stats.treasuresCollected;
    this.stats.pipesNicked = data.stats.pipesNicked;
    this.stats.elapsedSec = Math.max(0.01, data.stats.elapsedSec);

    this.saveSummary = summarizeSaveData(data);
    this.mode = "playing";
    this.actionGuardFrames = 2;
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
    this.events.push({ type: "uiConfirm" });
  }

  closeShop(): void {
    this.mode = "playing";
    this.actionGuardFrames = 2;
    this.events.push({ type: "uiBack" });
  }

  openPause(): void {
    this.mode = "paused";
    this.pauseSelectedIndex = 0;
    this.saveJustConfirmed = false;
    this.jetpackActive = false;
    this.events.push({ type: "uiBack" });
  }

  closePause(): void {
    this.mode = "playing";
    this.actionGuardFrames = 2;
    this.events.push({ type: "uiConfirm" });
  }

  activatePauseOption(id: PauseOptionView["id"]): void {
    switch (id) {
      case "resume":
        this.closePause();
        break;
      case "save":
        this.saveGame();
        break;
      case "rescue":
        this.triggerEmergencyRescue();
        this.mode = "playing";
        this.actionGuardFrames = 2;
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
    const penalty = Math.floor(this.cash * RESCUE_CASH_PENALTY_RATIO);
    this.cash = Math.max(0, this.cash - penalty);
    this.playerX = CHARGER_PAD_POS.x;
    this.playerY = 0;
    this.playerZ = CHARGER_PAD_POS.z;
    this.velX = 0;
    this.velY = 0;
    this.velZ = 0;
    this.grounded = true;
    this.jetpackActive = false;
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
    this.updatePlayerMovement(dt, input, guarded);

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

    // 5. Interact with Shed Shop
    if (
      !guarded &&
      this.nearShop &&
      (input.justPressed.actionSecondary || input.justPressed.triggerLeft)
    ) {
      this.openShop();
      return;
    }

    // 6. Headlamp Toggle or Emergency Winch Rescue when out of battery underground
    if (!guarded && input.justPressed.actionTertiary) {
      if (this.battery <= 0.01 && this.getPlayerDepth() > 2.0) {
        this.triggerEmergencyRescue();
      } else {
        this.headlampEnabled = !this.headlampEnabled;
        this.pushToast(this.headlampEnabled ? "Headlamp ON" : "Headlamp OFF", "info", 1.5);
      }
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
    if (!guarded && input.held.triggerRight && this.digCooldown <= 0) {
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
    const options = this.getPauseOptions();
    if (input.justPressed.cancel || input.justPressed.pause) {
      this.closePause();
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
      if (input.held.up && input.moveY < -0.5) {
        this.menuRepeatCooldown = 0.16;
        return -1;
      }
      if (input.held.down && input.moveY > 0.5) {
        this.menuRepeatCooldown = 0.16;
        return 1;
      }
    }
    return 0;
  }

  private updatePlayerMovement(dt: number, input: InputSnapshot, guarded: boolean): void {
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);

    // Forward is -moveY (W / Stick Up is -1), Right is +moveX (D / Stick Right is +1)
    const forwardInput = -input.moveY;
    const strafeInput = input.moveX;
    let moveX = sinY * forwardInput + cosY * strafeInput;
    let moveZ = cosY * forwardInput - sinY * strafeInput;
    const moveMag = Math.hypot(moveX, moveZ);
    if (moveMag > 1) {
      moveX /= moveMag;
      moveZ /= moveMag;
    }

    const control = this.grounded ? 1 : PLAYER_AIR_CONTROL;
    const targetVx = moveX * PLAYER_WALK_SPEED;
    const targetVz = moveZ * PLAYER_WALK_SPEED;
    const blend = Math.min(1, dt * (this.grounded ? 14 : 6) * control);
    this.velX += (targetVx - this.velX) * blend;
    this.velZ += (targetVz - this.velZ) * blend;

    if (this.grounded && moveMag > 0.1) {
      this.walkPhase += dt * 9.5 * Math.min(1, moveMag);
    }

    // Jump & Jetpack
    this.jetpackActive = false;
    if (!guarded && input.justPressed.actionPrimary && this.grounded) {
      this.velY = PLAYER_JUMP_SPEED;
      this.grounded = false;
      this.airborneTime = 0;
    }

    if (!this.grounded) {
      this.airborneTime += dt;
    } else {
      this.airborneTime = 0;
    }

    const wantsJetpack =
      !guarded && input.held.actionPrimary && (!this.grounded || this.getPlayerDepth() > 0.45);
    if (wantsJetpack && this.battery > 0 && (this.airborneTime > 0.14 || !this.grounded)) {
      const jet = this.getJetpackTier();
      const drain = jet.energyPerSec * dt;
      this.battery = Math.max(0, this.battery - drain);
      this.velY = Math.min(jet.maxAscentSpeed, this.velY + jet.thrustAccel * dt);
      this.grounded = false;
      this.jetpackActive = true;
    } else {
      this.velY = Math.max(-MAX_FALL_SPEED, this.velY - PLAYER_GRAVITY * dt);
    }

    // Integrate with substeps so fast jetpack/falls never tunnel through thin ledges
    const substeps = 2;
    const subDt = dt / substeps;
    for (let s = 0; s < substeps; s += 1) {
      const wasUnderground = this.playerY < -0.35;
      this.playerX += this.velX * subDt;
      this.playerY += this.velY * subDt;
      this.playerZ += this.velZ * subDt;
      this.resolvePlayerCollision(wasUnderground);
    }
  }

  private resolvePlayerCollision(wasUnderground: boolean): void {
    // Keep player inside the backyard fence perimeter
    this.playerX = clamp(this.playerX, YARD_MIN_X + PLAYER_RADIUS, YARD_MAX_X - PLAYER_RADIUS);
    this.playerZ = clamp(this.playerZ, YARD_MIN_Z + PLAYER_RADIUS, YARD_MAX_Z - PLAYER_RADIUS);

    // While underground below the surface lip, keep player horizontally bounded by the solid pit walls
    const pitWallLimit = DIG_HALF_EXTENT + 0.1 - PLAYER_RADIUS;
    if (wasUnderground) {
      if (this.playerX < -pitWallLimit) {
        this.playerX = -pitWallLimit;
        if (this.velX < 0) this.velX = 0;
      } else if (this.playerX > pitWallLimit) {
        this.playerX = pitWallLimit;
        if (this.velX > 0) this.velX = 0;
      }
      if (this.playerZ < -pitWallLimit) {
        this.playerZ = -pitWallLimit;
        if (this.velZ < 0) this.velZ = 0;
      } else if (this.playerZ > pitWallLimit) {
        this.playerZ = pitWallLimit;
        if (this.velZ > 0) this.velZ = 0;
      }
    }

    // Solid shed footprint on the West edge above ground
    const shedFrontX = SHED_TERMINAL_POS.x - 0.55;
    if (
      this.playerY > -1.0 &&
      this.playerZ > SHED_TERMINAL_POS.z - 2.2 &&
      this.playerZ < SHED_TERMINAL_POS.z + 2.2 &&
      this.playerX < shedFrontX
    ) {
      this.playerX = shedFrontX;
      if (this.velX < 0) this.velX = 0;
    }

    // Keep player above absolute bedrock floor and below the cloud ceiling
    if (this.playerY < -BEDROCK_DEPTH + 0.15) {
      this.playerY = -BEDROCK_DEPTH + 0.15;
      if (this.velY < 0) this.velY = 0;
    } else if (this.playerY > MAX_FLIGHT_HEIGHT) {
      this.playerY = MAX_FLIGHT_HEIGHT;
      if (this.velY > 0) this.velY = 0;
    }

    let landed = false;

    // Resolve capsule against smooth trilinear scalar terrain density field
    for (let iter = 0; iter < 3; iter += 1) {
      // Foot probe
      const footD = this.world.sampleDensity(this.playerX, this.playerY, this.playerZ);
      if (footD > 0) {
        const g = this.world.sampleGradient(this.playerX, this.playerY, this.playerZ);
        const push = footD * this.world.voxelSize * 0.72;
        this.playerX -= g.x * push;
        this.playerY -= g.y * push;
        this.playerZ -= g.z * push;
        if (-g.y > 0.42) {
          landed = true;
          if (this.velY < 0) this.velY = 0;
        }
      }

      // Waist & shoulder ring probes (6 directions around player cylinder)
      const ringHeights = [0.42, 1.05, PLAYER_HEIGHT - 0.12];
      for (const h of ringHeights) {
        const py = this.playerY + h;
        for (let a = 0; a < 6; a += 1) {
          const angle = (a * Math.PI) / 3;
          const ox = Math.cos(angle) * PLAYER_RADIUS;
          const oz = Math.sin(angle) * PLAYER_RADIUS;
          const d = this.world.sampleDensity(this.playerX + ox, py, this.playerZ + oz);
          if (d > 0) {
            const g = this.world.sampleGradient(this.playerX + ox, py, this.playerZ + oz);
            const push = Math.min(0.28, d * this.world.voxelSize * 0.55);
            this.playerX -= g.x * push;
            this.playerY -= g.y * push;
            this.playerZ -= g.z * push;
            if (h > 1.2 && -g.y < -0.5 && this.velY > 0) {
              this.velY = 0;
            }
          }
        }
      }
    }

    // Flat surrounding yard ground outside the dig pit (only when starting on/above surface — never teleport from underground!)
    if (
      !wasUnderground &&
      !this.world.isInsideDigZone(this.playerX, this.playerZ) &&
      this.playerY <= 0
    ) {
      this.playerY = 0;
      if (this.velY < 0) this.velY = 0;
      landed = true;
    }

    // Grounded check slightly beneath feet
    if (!landed && this.velY <= 0.1) {
      const belowD = this.world.sampleDensity(this.playerX, this.playerY - 0.1, this.playerZ);
      if (belowD > -0.04) {
        landed = true;
      }
    }

    this.grounded = landed;
  }

  private tryDig(): void {
    const target = this.currentTarget;
    if (!target) {
      return;
    }

    const shovel = this.getShovelTier();
    this.digCooldown = shovel.cooldownSec;
    this.swingAnim = 1.0;

    if (!target.insideDigZone) {
      if (this.warnToastCooldown <= 0) {
        this.pushToast(
          "Dig inside the white chalk square! HOA forbids lawn trenches.",
          "warn",
          2.4,
        );
        this.warnToastCooldown = 1.8;
      }
      this.events.push({ type: "hardBlock", pos: target.point, requiredHardness: 1 });
      return;
    }

    if (target.isBedrock) {
      if (this.warnToastCooldown <= 0) {
        this.pushToast("Solid bedrock! You've reached the absolute bottom.", "info", 2.4);
        this.warnToastCooldown = 1.8;
      }
      this.events.push({ type: "hardBlock", pos: target.point, requiredHardness: 99 });
      return;
    }

    if (this.battery <= 0.01) {
      if (this.warnToastCooldown <= 0) {
        this.pushToast(
          "Battery empty! Recharge at the Shed or press Y / Q for Winch.",
          "warn",
          3.2,
        );
        this.warnToastCooldown = 2.0;
      }
      return;
    }

    const result = this.world.carveSphere(
      target.point.x,
      target.point.y,
      target.point.z,
      shovel.digRadius,
      shovel.maxHardness,
    );

    if (result.blockedByHardness) {
      const neededTier = SHOVEL_TIERS.find((t) => t.maxHardness >= result.requiredHardness);
      const neededName = neededTier ? neededTier.name : "Dynamite";
      if (this.warnToastCooldown <= 0) {
        this.pushToast(`Too hard! Upgrade to ${neededName} or use Dynamite!`, "warn", 2.6);
        this.warnToastCooldown = 1.5;
      }
      this.events.push({
        type: "hardBlock",
        pos: target.point,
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
        pos: target.point,
        color: result.stratum.color,
        hard: false,
      });
      this.revealLootAndPipesNear(
        target.point.x,
        target.point.y,
        target.point.z,
        shovel.digRadius + 0.9,
      );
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
      const nextX = stick.x + stick.vx * dt;
      const nextY = stick.y + stick.vy * dt;
      const nextZ = stick.z + stick.vz * dt;

      if (this.world.sampleDensity(nextX, nextY, nextZ) > 0) {
        stick.vx *= 0.25;
        stick.vy = Math.abs(stick.vy) * 0.2;
        stick.vz *= 0.25;
      } else {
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
      const dist = Math.hypot(pipe.pos.x - cx, pipe.pos.y - cy, pipe.pos.z - cz);
      if (dist <= checkRadius + 0.9) {
        pipe.revealed = true;
        if (!pipe.triggered) {
          pipe.triggered = true;
          this.stats.pipesNicked += 1;
          this.events.push({
            type: "pipeHit",
            pos: pipe.pos,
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

    for (const item of this.lootItems) {
      if (item.collected) continue;
      const dist = Math.hypot(item.pos.x - px, item.pos.y - py, item.pos.z - pz);

      // Reveal if carved open even outside immediate carve call
      if (!item.revealed && dist <= 3.8) {
        const d = this.world.sampleDensity(item.pos.x, item.pos.y, item.pos.z);
        if (d <= 0.22) {
          item.revealed = true;
        }
      }

      if (!item.revealed || dist > 1.85) {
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
    const shopDist = Math.hypot(
      this.playerX - SHED_TERMINAL_POS.x,
      this.playerZ - SHED_TERMINAL_POS.z,
    );
    this.nearShop = this.getPlayerDepth() < 0.9 && shopDist <= SHOP_INTERACT_RADIUS;

    const chargerDist = Math.hypot(
      this.playerX - CHARGER_PAD_POS.x,
      this.playerZ - CHARGER_PAD_POS.z,
    );
    this.onChargerPad = this.getPlayerDepth() < 0.6 && chargerDist <= CHARGER_PAD_RADIUS;

    const eye = this.getEyePosition();
    const dir = this.getLookDirection();
    this.currentTarget = this.world.raycastTerrain(eye, dir, this.getShovelTier().digReach);

    // Metal detector distance to nearest uncollected loot within 6.5m
    let closest = Infinity;
    for (const item of this.lootItems) {
      if (item.collected) continue;
      const d = Math.hypot(
        item.pos.x - this.playerX,
        item.pos.y - (this.playerY + 0.5),
        item.pos.z - this.playerZ,
      );
      if (d < closest) {
        closest = d;
      }
    }
    this.nearestHiddenLootDist = closest <= 6.5 ? closest : null;
  }
}
