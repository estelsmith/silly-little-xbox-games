import {
  ACTIVE_ITEMS,
  BOSSES,
  CHEST_RARITY_COLORS,
  ENEMIES,
  GUNGEONEERS,
  GUNS,
  PASSIVES,
  SYNERGIES,
  pickChestRarity,
  pickLootActive,
  pickLootGun,
  pickLootPassive,
} from "./catalog.ts";
import {
  BANNER_DURATION_SEC,
  BLANK_DURATION_SEC,
  BLANK_RADIUS,
  BLANK_STUN_SEC,
  BOSS_DPS_CAP_BY_CHAMBER,
  BOSS_INTRO_DURATION_SEC,
  BREAKABLE_HP,
  BREAKABLE_RADIUS,
  CASING_MAGNET_RADIUS,
  CHAMBER_NAMES,
  CHEST_RADIUS,
  CHEST_SOLID_RADIUS,
  DOOR_TRANSITION_COOLDOWN_SEC,
  DOOR_TRIGGER_DEPTH,
  DOOR_TRIGGER_HALF_WIDTH,
  ENRAGING_PHOTO_DURATION_SEC,
  FIRE_BUFFER_SEC,
  FIRE_IGNITE_DELAY_SEC,
  HOLSTER_RELOAD_SEC,
  INTERACT_RADIUS,
  LEAD_SKIN_DURATION_SEC,
  MAX_ACTIVE_ENEMIES,
  MAX_ACTIVE_HAZARDS,
  MAX_ACTIVE_PROJECTILES,
  MAX_FLOOR_CASINGS,
  MAX_ROOM_DECALS,
  MAX_ROOM_PICKUPS,
  MAX_SUMMON_SIGILS,
  PICKUP_COLLECT_RADIUS,
  PILOT_SHOP_DISCOUNT,
  PIT_INVULN_SEC,
  PIT_ROLL_GRACE_SEC,
  PLAYER_HIT_INVULN_SEC,
  PLAYER_RADIUS,
  PLAYER_SPEED,
  ROLL_BUFFER_SEC,
  ROLL_CONTACT_DAMAGE,
  ROLL_DURATION_SEC,
  ROLL_IFRAME_SEC,
  ROLL_SPEED,
  SUMMON_SIGIL_DURATION_SEC,
  TABLE_FLIP_CLEAR_RADIUS,
  TABLE_FLIP_IFRAME_SEC,
  TABLE_HALF_H_HORIZ,
  TABLE_HALF_H_VERT,
  TABLE_HALF_W_HORIZ,
  TABLE_HALF_W_VERT,
  TABLE_TECH_BLANK_RADIUS,
  TILE_SIZE,
  WALL_MARGIN_BOTTOM,
  WALL_MARGIN_TOP,
  WALL_MARGIN_X,
} from "./constants.ts";
import {
  circleIntersectsBox,
  clampToRoomInterior,
  createRng,
  generateChamberFloor,
  getRoomSpawnAfterDoor,
  isCircleClearOfRoomObstacles,
  isPointInBox,
  oppositeDirection,
} from "./dungeonGen.ts";
import type {
  ActiveItemId,
  ActiveItemSlotState,
  BannerState,
  BlankWaveState,
  BossKind,
  BreakableKind,
  BreakableState,
  ChamberFloor,
  ChestState,
  CompanionState,
  Direction,
  EnemyKind,
  EnemyState,
  FloorDecalKind,
  GamePhase,
  GunId,
  GungeoneerId,
  HazardState,
  InteractPrompt,
  PassiveId,
  PickupState,
  PlayerState,
  ProjectileState,
  RectBox,
  RoomData,
  RoomKind,
  ShellCasingState,
  ShopItemState,
  SimEvent,
  SimInput,
  SummonSigilState,
  SynergyId,
  TableState,
  WeaponSlotState,
} from "./types.ts";

const CHAMBER_ROMAN: Readonly<Record<1 | 2 | 3, string>> = {
  1: "CHAMBER I",
  2: "CHAMBER II",
  3: "CHAMBER III",
};

const CHAMBER_ENEMY_POOLS: Readonly<Record<1 | 2 | 3, readonly EnemyKind[]>> = {
  1: ["bullet-kin", "red-shotgun", "bullet-bat", "blobulon", "bookllet"],
  2: [
    "bullet-kin",
    "red-shotgun",
    "blue-shotgun",
    "bullet-bat",
    "bookllet",
    "blobulon",
    "gun-cultist",
  ],
  3: [
    "red-shotgun",
    "blue-shotgun",
    "bookllet",
    "blobulon",
    "gun-nut",
    "gun-cultist",
    "bullet-bat",
  ],
};

const BURST_INTERVAL_SEC = 0.055;
const FOOTSTEP_INTERVAL_SEC = 0.28;
const TABLE_BULLET_DAMAGE = 9;
const TABLE_PUSH_SPEED_MULT = 0.42;
const BELLO_STRIKE_COOLDOWN_SEC = 0.6;
const ENEMY_BURN_DPS = 6;
const ENEMY_POISON_DPS = 5;
const JUNK_DAMAGE_BONUS_PER_STACK = 0.05;

const EMPTY_EVENTS: readonly SimEvent[] = [];

const DIR_NORMALS: Readonly<Record<Direction, { readonly nx: number; readonly ny: number }>> = {
  north: { nx: 0, ny: -1 },
  south: { nx: 0, ny: 1 },
  east: { nx: 1, ny: 0 },
  west: { nx: -1, ny: 0 },
};

const BOOKLLET_OFFSETS: readonly (readonly [number, number])[] = [
  [0, 0],
  [14, 0],
  [-14, 0],
  [0, 14],
  [0, -14],
];

const BLOBULON_SPLIT_OFFSETS: readonly (readonly [number, number])[] = [
  [0, -22],
  [0, 22],
];

const SHOP_USABLE: { readonly usable: true } = { usable: true };
const SHOP_UNUSABLE_CLOSED: { readonly usable: false; readonly reason: string } = {
  usable: false,
  reason: "SHOP CLOSED",
};
const SHOP_UNUSABLE_FULL_HEALTH: { readonly usable: false; readonly reason: string } = {
  usable: false,
  reason: "FULL HEALTH",
};
const SHOP_UNUSABLE_AMMO_FULL: { readonly usable: false; readonly reason: string } = {
  usable: false,
  reason: "AMMO FULL",
};
const SHOP_UNUSABLE_OWNED: { readonly usable: false; readonly reason: string } = {
  usable: false,
  reason: "OWNED",
};

export function getHeartDispenserPosition(room: Pick<RoomData, "kind" | "width" | "height">): {
  readonly x: number;
  readonly y: number;
} {
  if (room.kind === "boss") {
    return {
      x: WALL_MARGIN_X + 88,
      y: WALL_MARGIN_TOP + 76,
    };
  }
  return {
    x: WALL_MARGIN_X + 88,
    y: WALL_MARGIN_TOP + 84,
  };
}

function clampScalar(val: number, min: number, max: number): number {
  return val < min ? min : val > max ? max : val;
}

function clampPosToRoomInPlace(
  entity: { x: number; y: number },
  room: Pick<RoomData, "width" | "height">,
  radius: number,
): void {
  entity.x = clampScalar(entity.x, WALL_MARGIN_X + radius, room.width - WALL_MARGIN_X - radius);
  entity.y = clampScalar(
    entity.y,
    WALL_MARGIN_TOP + radius,
    room.height - WALL_MARGIN_BOTTOM - radius,
  );
}

function resolveCircleVsRectInPlace(
  entity: { x: number; y: number },
  radius: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
): void {
  const x = entity.x;
  const y = entity.y;
  const closestX = clampScalar(x, bx, bx + bw);
  const closestY = clampScalar(y, by, by + bh);
  const dx = x - closestX;
  const dy = y - closestY;
  const distSq = dx * dx + dy * dy;
  if (distSq >= radius * radius) {
    return;
  }
  if (distSq > 0.0001) {
    const dist = Math.sqrt(distSq);
    const push = radius - dist;
    entity.x = x + (dx / dist) * push;
    entity.y = y + (dy / dist) * push;
    return;
  }
  // Center is inside box; push out along shortest axis
  const leftDist = x - bx;
  const rightDist = bx + bw - x;
  const topDist = y - by;
  const bottomDist = by + bh - y;
  const minPen = Math.min(leftDist, rightDist, topDist, bottomDist);
  if (minPen === leftDist) {
    entity.x = bx - radius;
  } else if (minPen === rightDist) {
    entity.x = bx + bw + radius;
  } else if (minPen === topDist) {
    entity.y = by - radius;
  } else {
    entity.y = by + bh + radius;
  }
}

function isPedestalPickup(pickup: PickupState): boolean {
  return (
    pickup.kind === "gun-drop" ||
    pickup.kind === "passive-drop" ||
    pickup.kind === "active-drop" ||
    pickup.kind === "master-round"
  );
}

function isInteractPickup(pickup: PickupState): boolean {
  return (
    pickup.kind === "gun-drop" || pickup.kind === "passive-drop" || pickup.kind === "active-drop"
  );
}

function computeDirectionFromVector(dx: number, dy: number): Direction {
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? "east" : "west";
  }
  return dy >= 0 ? "south" : "north";
}

function getDirectionNormal(dir: Direction): { readonly nx: number; readonly ny: number } {
  return DIR_NORMALS[dir];
}

function getTelegraphDuration(kind: EnemyKind | BossKind, isBoss: boolean): number {
  if (isBoss) {
    return 0.35;
  }
  switch (kind as EnemyKind) {
    case "gun-nut":
      return 0.62;
    case "bullet-bat":
      return 0.5;
    case "red-shotgun":
    case "blue-shotgun":
    case "bookllet":
      return 0.48;
    case "gun-cultist":
      return 0.42;
    case "blobulon":
      return 0.44;
    case "chancellor":
    case "mini-blobulon":
    case "bullet-kin":
      return 0.36;
  }
}

function boxOverlapsRect(ax: number, ay: number, aw: number, ah: number, b: RectBox): boolean {
  return ax < b.x + b.w && ax + aw > b.x && ay < b.y + b.h && ay + ah > b.y;
}

export class GungeonSimulation {
  phase: GamePhase = "select";
  selectedGungeoneer: GungeoneerId = "marine";
  floor: ChamberFloor;
  currentRoomId = 0;
  player: PlayerState;
  enemies: EnemyState[] = [];
  projectiles: ProjectileState[] = [];
  hazards: HazardState[] = [];
  summonSigils: SummonSigilState[] = [];
  companion: CompanionState | null = null;
  casings: ShellCasingState[] = [];
  blankWaves: BlankWaveState[] = [];
  banner: BannerState | null = null;
  bossIntroTitle = "";
  bossIntroSubtitle = "";
  bossIntroKind: BossKind | null = null;
  bossIntroTimerSec = 0;
  savedHalfHearts = 0;
  belloStrikes = 0;
  belloShopClosed = false;
  belloSpeechText = "";
  belloSpeechTimerSec = 0;
  lastWeaponSwapSec = 0;
  lastWeaponSwapName = "";
  hitstopSec = 0;
  screenShake = 0;
  roomRevision = 1;
  score = 0;
  kills = 0;
  bossesSlain = 0;
  masterRounds = 0;
  runTimeSec = 0;
  killedBy = "";
  bossTookHit = false;
  godMode = false;

  private seed: number;
  private rng: () => number;
  private nextEntityId = 1;
  private readonly piercedTargetIds = new Map<number, Set<number>>();
  private readonly hazardSources = new Map<number, string>();
  private readonly rollHitEnemyIds = new Set<number>();
  private readonly rollSlidTableIds = new Set<number>();
  private readonly pendingEvents: SimEvent[] = [];
  private readonly stepScratchEvents: SimEvent[] = [];
  private cachedTeleportFloor: ChamberFloor | null = null;
  private readonly cachedTeleportableRooms: RoomData[] = [];
  private cachedInteractPrompt: InteractPrompt | null = null;
  private cachedPromptSubKey = "";
  private cachedPromptValue = -1;
  private steppingProjectiles = false;
  private steppingHazards = false;
  private burstRemaining = 0;
  private burstTimerSec = 0;
  private burstGunId: GunId | null = null;
  private doorCooldownSec = 0;
  private belloStrikeCooldownSec = 0;
  private bossDpsWindowDamage = 0;
  private gotGunThisFloor = false;

  constructor(seed = 1337) {
    this.seed = seed >>> 0 || 1337;
    this.rng = createRng(this.seed);
    this.player = this.createInitialPlayer("marine");
    this.floor = generateChamberFloor(
      1,
      this.seed,
      false,
      this.player.weapons.map((w) => w.gunId),
      this.player.passives,
      this.getOwnedActiveItemIds(),
    );
    this.placePlayerAtRoomCenter(this.getCurrentRoom());
  }

  startRun(gungeoneerId: GungeoneerId, seed?: number): void {
    if (seed !== undefined) {
      this.seed = seed >>> 0 || 1337;
    } else {
      this.seed = (this.seed * 1664525 + 1013904223) >>> 0 || 1337;
    }
    this.rng = createRng(this.seed);
    this.selectedGungeoneer = gungeoneerId;
    this.player = this.createInitialPlayer(gungeoneerId);
    this.floor = generateChamberFloor(
      1,
      this.seed,
      this.hasPassive("disarming-personality"),
      this.player.weapons.map((w) => w.gunId),
      this.player.passives,
      this.getOwnedActiveItemIds(),
    );
    this.currentRoomId = this.floor.entryRoomId;
    this.clearRoomTransients();
    this.placePlayerAtRoomCenter(this.getCurrentRoom());
    this.companion = this.createCompanionIfEligible();
    this.phase = "playing";
    this.bossIntroTitle = "";
    this.bossIntroSubtitle = "";
    this.bossIntroKind = null;
    this.bossIntroTimerSec = 0;
    this.savedHalfHearts = 0;
    this.belloStrikes = 0;
    this.belloShopClosed = false;
    this.belloSpeechText = "";
    this.belloSpeechTimerSec = 0;
    this.lastWeaponSwapSec = 0;
    this.lastWeaponSwapName = "";
    this.doorCooldownSec = 0;
    this.belloStrikeCooldownSec = 0;
    this.bossDpsWindowDamage = 0;
    this.gotGunThisFloor = false;
    this.pendingEvents.length = 0;
    this.stepScratchEvents.length = 0;
    this.cachedTeleportFloor = null;
    this.cachedTeleportableRooms.length = 0;
    this.cachedInteractPrompt = null;
    this.hitstopSec = 0;
    this.screenShake = 0;
    this.score = 0;
    this.kills = 0;
    this.bossesSlain = 0;
    this.masterRounds = 0;
    this.runTimeSec = 0;
    this.killedBy = "";
    this.bossTookHit = false;
    this.roomRevision += 1;
    this.showBanner(CHAMBER_ROMAN[1], CHAMBER_NAMES[1], "#F59E0B");
  }

  resetToBreach(): void {
    this.godMode = false;
    this.selectedGungeoneer = "marine";
    this.player = this.createInitialPlayer("marine");
    this.floor = generateChamberFloor(
      1,
      this.seed,
      false,
      this.player.weapons.map((w) => w.gunId),
      this.player.passives,
      this.getOwnedActiveItemIds(),
    );
    this.currentRoomId = this.floor.entryRoomId;
    this.clearRoomTransients();
    this.placePlayerAtRoomCenter(this.getCurrentRoom());
    this.companion = null;
    this.phase = "select";
    this.banner = null;
    this.bossIntroTitle = "";
    this.bossIntroSubtitle = "";
    this.bossIntroKind = null;
    this.bossIntroTimerSec = 0;
    this.savedHalfHearts = 0;
    this.belloStrikes = 0;
    this.belloShopClosed = false;
    this.belloSpeechText = "";
    this.belloSpeechTimerSec = 0;
    this.lastWeaponSwapSec = 0;
    this.lastWeaponSwapName = "";
    this.doorCooldownSec = 0;
    this.belloStrikeCooldownSec = 0;
    this.bossDpsWindowDamage = 0;
    this.gotGunThisFloor = false;
    this.pendingEvents.length = 0;
    this.stepScratchEvents.length = 0;
    this.cachedTeleportFloor = null;
    this.cachedTeleportableRooms.length = 0;
    this.cachedInteractPrompt = null;
    this.hitstopSec = 0;
    this.screenShake = 0;
    this.roomRevision += 1;
  }

  getCurrentRoom(): RoomData {
    const room = this.floor.rooms[this.currentRoomId] ?? this.floor.rooms[0];
    if (!room) {
      throw new Error("ChamberFloor has no rooms");
    }
    return room;
  }

  getActiveWeaponSlot(): WeaponSlotState {
    const slot = this.player.weapons[this.player.activeWeaponIndex] ?? this.player.weapons[0];
    if (!slot) {
      return this.createWeaponSlot("marine-sidearm", false);
    }
    return slot;
  }

  getActiveItemSlot(): ActiveItemSlotState | null {
    const list = this.player.activeItems;
    if (list.length === 0) {
      return null;
    }
    const current = list[this.player.activeItemIndex];
    if (current && !current.consumed) {
      return current;
    }
    for (let i = 0; i < list.length; i += 1) {
      const slot = list[i];
      if (slot && !slot.consumed) {
        this.player.activeItemIndex = i;
        return slot;
      }
    }
    return null;
  }

  cycleActiveItem(): boolean {
    const list = this.player.activeItems;
    if (list.length <= 1) {
      return false;
    }
    for (let offset = 1; offset <= list.length; offset += 1) {
      const idx = (this.player.activeItemIndex + offset) % list.length;
      const slot = list[idx];
      if (slot && !slot.consumed) {
        this.player.activeItemIndex = idx;
        return true;
      }
    }
    return false;
  }

  getTeleportableRooms(): readonly RoomData[] {
    const rooms = this.floor.rooms;
    const cached = this.cachedTeleportableRooms;
    if (this.cachedTeleportFloor === this.floor) {
      let matchIdx = 0;
      let same = true;
      for (let i = 0; i < rooms.length; i += 1) {
        const room = rooms[i];
        if (room && room.visited && room.hasTeleporter && room.cleared) {
          if (cached[matchIdx] !== room) {
            same = false;
            break;
          }
          matchIdx += 1;
        }
      }
      if (same && matchIdx === cached.length) {
        return cached;
      }
    }
    this.cachedTeleportFloor = this.floor;
    cached.length = 0;
    for (let i = 0; i < rooms.length; i += 1) {
      const room = rooms[i];
      if (room && room.visited && room.hasTeleporter && room.cleared) {
        cached.push(room);
      }
    }
    return cached;
  }

  teleportToRoom(roomId: number): boolean {
    const current = this.getCurrentRoom();
    if (current.locked) {
      return false;
    }
    const target = this.floor.rooms.find((r) => r.id === roomId);
    if (!target || !target.visited || !target.hasTeleporter || !target.cleared) {
      return false;
    }
    this.currentRoomId = target.id;
    this.clearRoomTransients();
    this.placePlayerAtRoomCenter(target);
    this.repositionCompanionNearPlayer(target);
    this.doorCooldownSec = DOOR_TRANSITION_COOLDOWN_SEC;
    this.pendingEvents.push({ type: "teleporter-warp", x: this.player.x, y: this.player.y });
    this.onEnterNonCombatRoomHooks(target, this.pendingEvents);
    this.roomRevision += 1;
    return true;
  }

  advanceToNextChamber(): void {
    if (this.floor.chamber >= 3) {
      this.phase = "victory";
      this.showBanner("GUNGEON CONQUERED!", "The Past Has Been Shot", "#FACC15");
      return;
    }
    const nextChamber: 2 | 3 = this.floor.chamber === 1 ? 2 : 3;
    this.player.blanks = Math.max(this.player.blanks, 2);
    this.savedHalfHearts = 0;
    if (!this.belloShopClosed) {
      this.belloStrikes = 0;
    }
    this.belloSpeechText = "";
    this.belloSpeechTimerSec = 0;
    this.gotGunThisFloor = false;
    this.bossDpsWindowDamage = 0;
    this.floor = generateChamberFloor(
      nextChamber,
      this.seed,
      this.hasPassive("disarming-personality"),
      this.player.weapons.map((w) => w.gunId),
      this.player.passives,
      this.getOwnedActiveItemIds(),
    );
    this.currentRoomId = this.floor.entryRoomId;
    this.clearRoomTransients();
    this.placePlayerAtRoomCenter(this.getCurrentRoom());
    this.repositionCompanionNearPlayer(this.getCurrentRoom());
    this.phase = "playing";
    this.roomRevision += 1;
    this.showBanner(CHAMBER_ROMAN[nextChamber], CHAMBER_NAMES[nextChamber], "#38BDF8");
  }

  getNearestInteractPrompt(): InteractPrompt | null {
    const room = this.getCurrentRoom();
    const px = this.player.x;
    const py = this.player.y;
    let bestDistSq = INTERACT_RADIUS * INTERACT_RADIUS;
    let bestKind: InteractPrompt["kind"] | null = null;
    let bestTable: TableState | null = null;
    let bestChest: ChestState | null = null;
    let bestShop: ShopItemState | null = null;
    let bestPickup: PickupState | null = null;
    let bestElevX = 0;
    let bestElevY = 0;
    let bestDispX = 0;
    let bestDispY = 0;

    for (const table of room.tables) {
      if (!table.flipped && !table.broken) {
        const dx = table.x - px;
        const dy = table.y - py;
        const d2 = dx * dx + dy * dy;
        if (d2 <= bestDistSq) {
          bestDistSq = d2;
          bestKind = "table";
          bestTable = table;
        }
      }
    }

    for (const chest of room.chests) {
      if (!chest.opened && !chest.broken) {
        const dx = chest.x - px;
        const dy = chest.y - py;
        const d2 = dx * dx + dy * dy;
        if (d2 <= bestDistSq) {
          bestDistSq = d2;
          bestKind = "chest";
          bestChest = chest;
        }
      }
    }

    if (!this.belloShopClosed) {
      for (const item of room.shopItems) {
        if (!item.purchased) {
          const dx = item.x - px;
          const dy = item.y - py;
          const d2 = dx * dx + dy * dy;
          if (d2 <= bestDistSq) {
            bestDistSq = d2;
            bestKind = "shop";
            bestShop = item;
          }
        }
      }
    }

    for (const pickup of room.pickups) {
      if (!pickup.collected && isInteractPickup(pickup)) {
        const dx = pickup.x - px;
        const dy = pickup.y - py;
        const d2 = dx * dx + dy * dy;
        if (d2 <= bestDistSq) {
          bestDistSq = d2;
          bestKind = "pickup";
          bestPickup = pickup;
        }
      }
    }

    if (room.hasHeartDispenser) {
      const dispX = WALL_MARGIN_X + 88;
      const dispY = room.kind === "boss" ? WALL_MARGIN_TOP + 76 : WALL_MARGIN_TOP + 84;
      const dx = dispX - px;
      const dy = dispY - py;
      const d2 = dx * dx + dy * dy;
      if (d2 <= bestDistSq) {
        bestDistSq = d2;
        bestKind = "heart-dispenser";
        bestDispX = dispX;
        bestDispY = dispY;
      }
    }

    if (room.kind === "boss" && room.elevatorOpen) {
      const elevX = room.width * 0.5;
      const elevY = WALL_MARGIN_TOP + 68;
      const dx = elevX - px;
      const dy = elevY - py;
      const d2 = dx * dx + dy * dy;
      if (d2 <= bestDistSq) {
        bestKind = "elevator";
        bestElevX = elevX;
        bestElevY = elevY;
      }
    }

    if (bestKind === null) {
      this.cachedInteractPrompt = null;
      return null;
    }
    if (bestKind === "table" && bestTable) {
      return this.resolveCachedInteractPrompt(
        bestTable.x,
        bestTable.y - 24,
        "table",
        bestTable.id,
        true,
        "FLIP TABLE",
        0,
        "FLIP TABLE",
      );
    }
    if (bestKind === "chest" && bestChest) {
      if (bestChest.jammed) {
        return this.resolveCachedInteractPrompt(
          bestChest.x,
          bestChest.y - 32,
          "chest",
          bestChest.id,
          false,
          "LOCK JAMMED",
          0,
          "LOCK JAMMED",
        );
      }
      const canAfford = this.player.keys >= 1;
      const label = canAfford ? "OPEN (1 KEY)" : "NEED 1 KEY";
      return this.resolveCachedInteractPrompt(
        bestChest.x,
        bestChest.y - 32,
        "chest",
        bestChest.id,
        canAfford,
        label,
        0,
        label,
      );
    }
    if (bestKind === "shop" && bestShop) {
      const price = this.getEffectiveShopPrice(bestShop);
      const availability = this.checkShopItemUsable(bestShop);
      const canAfford = availability.usable && this.player.casings >= price;
      const subKey = availability.usable ? bestShop.label : availability.reason;
      const value = availability.usable ? price : -1;
      const cached = this.cachedInteractPrompt;
      if (
        cached &&
        cached.kind === "shop" &&
        cached.targetId === bestShop.id &&
        cached.x === bestShop.x &&
        cached.y === bestShop.y - 32 &&
        cached.affordable === canAfford &&
        this.cachedPromptSubKey === subKey &&
        this.cachedPromptValue === value
      ) {
        return cached;
      }
      const label = availability.usable
        ? `BUY ${bestShop.label.toUpperCase()} (${String(price)})`
        : availability.reason;
      return this.storeCachedInteractPrompt(
        bestShop.x,
        bestShop.y - 32,
        "shop",
        bestShop.id,
        canAfford,
        subKey,
        value,
        label,
      );
    }
    if (bestKind === "pickup" && bestPickup) {
      const rawLabel = bestPickup.label ?? "LOOT";
      const cached = this.cachedInteractPrompt;
      if (
        cached &&
        cached.kind === "pickup" &&
        cached.targetId === bestPickup.id &&
        cached.x === bestPickup.x &&
        cached.y === bestPickup.y - 28 &&
        cached.affordable &&
        this.cachedPromptSubKey === rawLabel &&
        this.cachedPromptValue === 0
      ) {
        return cached;
      }
      return this.storeCachedInteractPrompt(
        bestPickup.x,
        bestPickup.y - 28,
        "pickup",
        bestPickup.id,
        true,
        rawLabel,
        0,
        `TAKE ${rawLabel.toUpperCase()}`,
      );
    }
    if (bestKind === "heart-dispenser") {
      const needsHeal = this.player.halfHearts < this.player.maxHalfHearts;
      const canDispense = this.savedHalfHearts > 0 && needsHeal;
      const subKey = this.savedHalfHearts <= 0 ? "E" : needsHeal ? "D" : "S";
      const value = this.savedHalfHearts;
      const cached = this.cachedInteractPrompt;
      if (
        cached &&
        cached.kind === "heart-dispenser" &&
        cached.targetId === -2 &&
        cached.x === bestDispX &&
        cached.y === bestDispY - 32 &&
        cached.affordable === canDispense &&
        this.cachedPromptSubKey === subKey &&
        this.cachedPromptValue === value
      ) {
        return cached;
      }
      const label =
        value <= 0
          ? "DISPENSER EMPTY"
          : !needsHeal
            ? `SAVED HEARTS (${String(value)})`
            : `DISPENSE HEART (${String(value)})`;
      return this.storeCachedInteractPrompt(
        bestDispX,
        bestDispY - 32,
        "heart-dispenser",
        -2,
        canDispense,
        subKey,
        value,
        label,
      );
    }
    const elevLabel = this.floor.chamber < 3 ? "DESCEND ELEVATOR" : "CLAIM VICTORY";
    return this.resolveCachedInteractPrompt(
      bestElevX,
      bestElevY - 36,
      "elevator",
      -1,
      true,
      elevLabel,
      0,
      elevLabel,
    );
  }

  private resolveCachedInteractPrompt(
    x: number,
    y: number,
    kind: InteractPrompt["kind"],
    targetId: number,
    affordable: boolean,
    subKey: string,
    value: number,
    label: string,
  ): InteractPrompt {
    const cached = this.cachedInteractPrompt;
    if (
      cached &&
      cached.kind === kind &&
      cached.targetId === targetId &&
      cached.x === x &&
      cached.y === y &&
      cached.affordable === affordable &&
      this.cachedPromptSubKey === subKey &&
      this.cachedPromptValue === value
    ) {
      return cached;
    }
    return this.storeCachedInteractPrompt(x, y, kind, targetId, affordable, subKey, value, label);
  }

  private storeCachedInteractPrompt(
    x: number,
    y: number,
    kind: InteractPrompt["kind"],
    targetId: number,
    affordable: boolean,
    subKey: string,
    value: number,
    label: string,
  ): InteractPrompt {
    const prompt: InteractPrompt = { x, y, label, kind, targetId, affordable };
    this.cachedInteractPrompt = prompt;
    this.cachedPromptSubKey = subKey;
    this.cachedPromptValue = value;
    return prompt;
  }

  step(dtSec: number, input: SimInput): readonly SimEvent[] {
    return this.stepInto(dtSec, input);
  }

  stepInto(dtSec: number, input: SimInput, out?: SimEvent[]): readonly SimEvent[] {
    if (out) {
      out.length = 0;
    }
    const dt = Number.isFinite(dtSec) ? Math.min(Math.max(dtSec, 0), 0.05) : 0;
    this.screenShake = Math.max(0, this.screenShake - dt * 28);
    this.lastWeaponSwapSec = Math.max(0, this.lastWeaponSwapSec - dt);
    this.doorCooldownSec = Math.max(0, this.doorCooldownSec - dt);
    this.belloStrikeCooldownSec = Math.max(0, this.belloStrikeCooldownSec - dt);

    if (this.belloSpeechTimerSec > 0) {
      this.belloSpeechTimerSec = Math.max(0, this.belloSpeechTimerSec - dt);
      if (this.belloSpeechTimerSec <= 0) {
        this.belloSpeechText = "";
      }
    }

    if (this.banner) {
      this.banner.remainingSec -= dt;
      if (this.banner.remainingSec <= 0) {
        this.banner = null;
      }
    }

    if (this.phase === "boss-intro") {
      this.bossIntroTimerSec -= dt;
      if (this.bossIntroTimerSec <= 0 || input.interactJustPressed) {
        this.bossIntroTimerSec = 0;
        this.phase = "playing";
      }
      return out ?? EMPTY_EVENTS;
    }

    if (this.phase !== "playing") {
      return out ?? EMPTY_EVENTS;
    }

    if (this.hitstopSec > 0) {
      this.hitstopSec = Math.max(0, this.hitstopSec - dt);
      return out ?? EMPTY_EVENTS;
    }

    const events = out ?? this.stepScratchEvents;
    events.length = 0;
    if (this.pendingEvents.length > 0) {
      for (const queued of this.pendingEvents) {
        events.push(queued);
      }
      this.pendingEvents.length = 0;
    }

    this.runTimeSec += dt;
    const bossCap = BOSS_DPS_CAP_BY_CHAMBER[this.floor.chamber];
    this.bossDpsWindowDamage = Math.max(0, this.bossDpsWindowDamage - bossCap * dt);

    this.stepPlayer(dt, input, events);
    if (!this.isPlaying()) {
      return events;
    }

    this.stepDoorTransitions(events);
    if (!this.isPlaying()) {
      return events;
    }

    this.stepSummonSigils(dt);
    this.stepEnemies(dt, events);
    if (this.isPlaying()) {
      this.stepProjectiles(dt, events);
    }
    if (this.isPlaying()) {
      this.stepHazards(dt, events);
    }
    this.compactEnemies();
    if (!this.isPlaying()) {
      return events;
    }

    this.stepCombatWaves();
    this.stepCompanion(dt);
    this.stepPickups(dt, events);
    this.stepCasings(dt, events);
    this.stepBlankWaves(dt);
    this.checkRoomClear(events);

    return events;
  }

  // ---- Deterministic Debug & E2E Helpers ----

  debugTeleportToKind(kind: RoomKind): boolean {
    const target = this.floor.rooms.find((r) => r.kind === kind);
    if (!target) {
      return false;
    }
    this.currentRoomId = target.id;
    target.visited = true;
    this.clearRoomTransients();
    this.placePlayerAtRoomCenter(target);
    this.repositionCompanionNearPlayer(target);
    this.phase = "playing";
    this.bossIntroTimerSec = 0;
    this.doorCooldownSec = 0;
    if (kind === "combat" && !target.cleared) {
      this.spawnCombatEnemies(target);
    } else if (kind === "boss" && !target.cleared) {
      this.bossTookHit = false;
      this.bossDpsWindowDamage = 0;
      this.bossIntroKind = this.getChamberBossIntro().kind;
      this.placePlayerNearBossEntry(target);
      this.repositionCompanionNearPlayer(target);
      this.spawnChamberBoss(target);
    } else {
      this.onEnterNonCombatRoomHooks(target, this.pendingEvents);
    }
    this.roomRevision += 1;
    return true;
  }

  debugSetChamber(chamber: 1 | 2 | 3): void {
    this.savedHalfHearts = 0;
    this.belloStrikes = 0;
    this.belloShopClosed = false;
    this.belloSpeechText = "";
    this.belloSpeechTimerSec = 0;
    this.gotGunThisFloor = false;
    this.bossDpsWindowDamage = 0;
    this.floor = generateChamberFloor(
      chamber,
      this.seed,
      this.hasPassive("disarming-personality"),
      this.player.weapons.map((w) => w.gunId),
      this.player.passives,
      this.getOwnedActiveItemIds(),
    );
    this.currentRoomId = this.floor.entryRoomId;
    this.clearRoomTransients();
    this.placePlayerAtRoomCenter(this.getCurrentRoom());
    this.repositionCompanionNearPlayer(this.getCurrentRoom());
    this.phase = "playing";
    this.roomRevision += 1;
    this.showBanner(CHAMBER_ROMAN[chamber], CHAMBER_NAMES[chamber], "#38BDF8");
  }

  debugSetPlayerPos(x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const clamped = clampToRoomInterior(this.getCurrentRoom(), x, y, PLAYER_RADIUS);
    this.player.x = clamped.x;
    this.player.y = clamped.y;
    this.player.safeX = clamped.x;
    this.player.safeY = clamped.y;
    this.doorCooldownSec = 0;
  }

  debugGiveWeapon(gunId: GunId): void {
    this.grantWeapon(gunId, true, this.pendingEvents);
  }

  debugGivePassive(passiveId: PassiveId): void {
    this.grantPassive(passiveId, this.pendingEvents);
  }

  debugGiveActiveItem(itemId: ActiveItemId): void {
    this.grantActiveItem(itemId);
  }

  debugUseActiveItem(): SimEvent[] {
    const events: SimEvent[] = [];
    this.useActiveItem(events);
    return events;
  }

  debugTriggerBossIntro(bossKind?: BossKind): SimEvent[] {
    const intro = this.getChamberBossIntro(bossKind);
    this.bossIntroKind = intro.kind;
    this.bossIntroTitle = intro.title;
    this.bossIntroSubtitle = intro.subtitle;
    this.bossIntroTimerSec = BOSS_INTRO_DURATION_SEC;
    this.phase = "boss-intro";
    const ev: SimEvent = { type: "boss-intro", title: intro.title, subtitle: intro.subtitle };
    return [ev];
  }

  debugSpawnEnemy(kind: EnemyKind, x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const room = this.getCurrentRoom();
    const def = ENEMIES[kind];
    const clamped = clampToRoomInterior(room, x, y, def.radius);
    if (this.pushEnemy(this.createEnemyEntity(kind, false, clamped.x, clamped.y))) {
      room.enemiesSpawned = true;
      room.cleared = false;
      this.roomRevision += 1;
    }
  }

  debugSpawnBoss(): void {
    const room = this.getCurrentRoom();
    const hasBoss = this.enemies.some((e) => e.alive && e.isBoss);
    if (!hasBoss) {
      this.bossTookHit = false;
      this.bossDpsWindowDamage = 0;
      this.bossIntroKind = this.getChamberBossIntro().kind;
      this.spawnChamberBoss(room);
      this.roomRevision += 1;
    }
  }

  debugSpawnBreakable(kind: BreakableKind, x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const room = this.getCurrentRoom();
    const clamped = clampToRoomInterior(room, x, y, BREAKABLE_RADIUS);
    room.breakables.push({
      id: this.allocId(),
      kind,
      x: clamped.x,
      y: clamped.y,
      hp: kind === "pot" ? 8 : BREAKABLE_HP,
      broken: false,
    });
    this.roomRevision += 1;
  }

  debugSpawnHazard(kind: HazardState["kind"], x: number, y: number, radius?: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const room = this.getCurrentRoom();
    const safeRadius =
      radius !== undefined && Number.isFinite(radius) && radius > 0
        ? radius
        : kind === "missile-target"
          ? 38
          : 56;
    const clamped = clampToRoomInterior(room, x, y, Math.min(40, safeRadius));
    this.pushHazard({
      id: this.allocId(),
      kind,
      x: clamped.x,
      y: clamped.y,
      radius: safeRadius,
      timerSec: 0,
      durationSec: kind === "missile-target" ? 1.05 : 7.0,
      alive: true,
    });
  }

  debugTriggerBelloStrike(): SimEvent[] {
    const events: SimEvent[] = [];
    this.belloStrikeCooldownSec = 0;
    this.triggerBelloStrike(events);
    return events;
  }

  debugSetSavedHearts(halfHearts: number): void {
    if (!Number.isFinite(halfHearts)) {
      return;
    }
    this.savedHalfHearts = Math.max(0, Math.round(halfHearts));
  }

  debugOpenSecretWall(): SimEvent[] {
    const events: SimEvent[] = [];
    const room = this.getCurrentRoom();
    if (!room.secretWall) {
      // Create a deterministic secret wall on a free wall so debug inspection always works
      const doorDirs = new Set<Direction>(room.doors.map((d) => d.dir));
      const candidateDirs: readonly Direction[] = ["east", "west", "south", "north"];
      const chosenDir = candidateDirs.find((d) => !doorDirs.has(d)) ?? "east";
      const cx = room.width * 0.5;
      const cy = (WALL_MARGIN_TOP + (room.height - WALL_MARGIN_BOTTOM)) * 0.5;
      const wx =
        chosenDir === "west"
          ? WALL_MARGIN_X
          : chosenDir === "east"
            ? room.width - WALL_MARGIN_X
            : cx;
      const wy =
        chosenDir === "north"
          ? WALL_MARGIN_TOP
          : chosenDir === "south"
            ? room.height - WALL_MARGIN_BOTTOM
            : cy;
      room.secretWall = {
        dir: chosenDir,
        x: wx,
        y: wy,
        hp: 30,
        revealed: false,
        opened: false,
      };
    }
    this.openSecretWall(room, events);
    return events;
  }

  debugTriggerBlank(): readonly SimEvent[] {
    const events: SimEvent[] = [];
    if (this.player.blanks > 0) {
      this.player.blanks -= 1;
    }
    this.triggerBlankPulse(this.player.x, this.player.y, BLANK_RADIUS, true, events);
    return events;
  }

  debugFlipNearestTable(): readonly SimEvent[] {
    const events: SimEvent[] = [];
    const room = this.getCurrentRoom();
    let nearest: TableState | null = null;
    let bestDistSq = Number.POSITIVE_INFINITY;
    for (const table of room.tables) {
      if (table.flipped || table.broken) {
        continue;
      }
      const dx = table.x - this.player.x;
      const dy = table.y - this.player.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        nearest = table;
      }
    }
    if (nearest) {
      this.flipTable(nearest, events);
    }
    return events;
  }

  debugClearRoom(): void {
    const room = this.getCurrentRoom();
    for (const enemy of this.enemies) {
      enemy.alive = false;
      enemy.hp = 0;
    }
    this.enemies = [];
    this.summonSigils = [];
    this.debugClearBullets();
    room.locked = false;
    room.cleared = true;
    room.waveIndex = room.waveCount;
    if (room.kind === "boss") {
      room.elevatorOpen = true;
    }
    this.roomRevision += 1;
  }

  debugClearBullets(): void {
    this.projectiles = [];
    this.hazards = [];
    this.piercedTargetIds.clear();
    this.hazardSources.clear();
  }

  debugTriggerGameOver(killedBy = "Bullet Kin"): void {
    this.player.halfHearts = 0;
    this.killedBy = killedBy;
    this.phase = "gameover";
  }

  debugTriggerVictory(): void {
    this.phase = "victory";
    this.showBanner("GUNGEON CONQUERED!", "The Past Has Been Shot", "#FACC15");
  }

  // ---- Internal Helpers ----

  private isPlaying(): boolean {
    return this.phase === "playing";
  }

  private allocId(): number {
    const id = this.nextEntityId;
    this.nextEntityId += 1;
    return id;
  }

  private hasPassive(passiveId: PassiveId): boolean {
    return this.player.passives.includes(passiveId);
  }

  private hasSynergy(synergyId: SynergyId): boolean {
    return this.player.activeSynergies.includes(synergyId);
  }

  private getOwnedActiveItemIds(): ActiveItemId[] {
    const ids: ActiveItemId[] = [];
    for (const slot of this.player.activeItems) {
      if (!slot.consumed) {
        ids.push(slot.itemId);
      }
    }
    return ids;
  }

  getEffectiveShopPrice(item: ShopItemState): number {
    // Prices generated at floor start reflect shopDiscountApplied; only apply dynamic discount
    // when the passive was acquired on a floor generated without the discount.
    let price = item.price;
    if (!this.floor.shopDiscountApplied && this.hasPassive("disarming-personality")) {
      price = Math.max(1, Math.round(price * PILOT_SHOP_DISCOUNT));
    }
    if (this.belloStrikes >= 2) {
      price *= 2;
    }
    return price;
  }

  private pushRoomDecal(
    room: RoomData,
    kind: FloorDecalKind,
    x: number,
    y: number,
    scale = 1,
  ): void {
    if (room.decals.length >= MAX_ROOM_DECALS) {
      room.decals.shift();
    }
    const clamped = clampToRoomInterior(room, x, y, 8);
    room.decals.push({
      id: this.allocId(),
      kind,
      x: clamped.x,
      y: clamped.y,
      rotation: this.rng() * Math.PI * 2,
      scale,
    });
  }

  private pushSummonSigil(kind: EnemyKind, x: number, y: number): boolean {
    if (this.summonSigils.length >= MAX_SUMMON_SIGILS) {
      return false;
    }
    this.summonSigils.push({
      id: this.allocId(),
      kind,
      x,
      y,
      timerSec: 0,
      durationSec: SUMMON_SIGIL_DURATION_SEC,
      alive: true,
    });
    return true;
  }

  private pushProjectile(proj: ProjectileState): void {
    const list = this.projectiles;
    if (this.steppingProjectiles) {
      let aliveCount = 0;
      let oldestSameIdx = -1;
      let oldestAnyIdx = -1;
      for (let i = 0; i < list.length; i += 1) {
        const cur = list[i];
        if (!cur || !cur.alive) {
          continue;
        }
        aliveCount += 1;
        if (oldestAnyIdx < 0) {
          oldestAnyIdx = i;
        }
        if (oldestSameIdx < 0 && cur.owner === proj.owner) {
          oldestSameIdx = i;
        }
      }
      if (aliveCount >= MAX_ACTIVE_PROJECTILES) {
        const evictIdx = oldestSameIdx >= 0 ? oldestSameIdx : oldestAnyIdx;
        const evicted = evictIdx >= 0 ? list[evictIdx] : undefined;
        if (evicted) {
          evicted.alive = false;
          this.piercedTargetIds.delete(evicted.id);
        }
      }
      list.push(proj);
      return;
    }

    if (list.length >= MAX_ACTIVE_PROJECTILES) {
      this.compactProjectiles();
    }
    if (list.length >= MAX_ACTIVE_PROJECTILES) {
      let evictIdx = 0;
      for (let i = 0; i < list.length; i += 1) {
        const cur = list[i];
        if (cur && cur.owner === proj.owner) {
          evictIdx = i;
          break;
        }
      }
      const evicted = list[evictIdx];
      if (evicted) {
        this.piercedTargetIds.delete(evicted.id);
      }
      list.splice(evictIdx, 1);
    }
    list.push(proj);
  }

  private pushEnemy(enemy: EnemyState): boolean {
    let aliveCount = 0;
    let oldestRegularIdx = -1;
    for (let i = 0; i < this.enemies.length; i += 1) {
      const cur = this.enemies[i];
      if (!cur || !cur.alive) {
        continue;
      }
      aliveCount += 1;
      if (!cur.isBoss && oldestRegularIdx < 0) {
        oldestRegularIdx = i;
      }
    }
    if (aliveCount >= MAX_ACTIVE_ENEMIES) {
      if (enemy.isBoss && oldestRegularIdx >= 0) {
        const evicted = this.enemies[oldestRegularIdx];
        if (evicted) {
          evicted.alive = false;
        }
      } else {
        return false;
      }
    }
    this.enemies.push(enemy);
    return true;
  }

  private pushHazard(hazard: HazardState, sourceLabel?: string): void {
    if (this.steppingHazards) {
      let aliveCount = 0;
      let oldestSameIdx = -1;
      let oldestAnyIdx = -1;
      for (let i = 0; i < this.hazards.length; i += 1) {
        const cur = this.hazards[i];
        if (!cur || !cur.alive) {
          continue;
        }
        aliveCount += 1;
        if (oldestAnyIdx < 0) {
          oldestAnyIdx = i;
        }
        if (oldestSameIdx < 0 && cur.kind === hazard.kind) {
          oldestSameIdx = i;
        }
      }
      if (aliveCount >= MAX_ACTIVE_HAZARDS) {
        const evictIdx = oldestSameIdx >= 0 ? oldestSameIdx : oldestAnyIdx;
        const evicted = evictIdx >= 0 ? this.hazards[evictIdx] : undefined;
        if (evicted) {
          evicted.alive = false;
          this.hazardSources.delete(evicted.id);
        }
      }
      if (sourceLabel !== undefined) {
        this.hazardSources.set(hazard.id, sourceLabel);
      }
      this.hazards.push(hazard);
      return;
    }

    if (this.hazards.length >= MAX_ACTIVE_HAZARDS) {
      this.compactHazards();
    }
    if (this.hazards.length >= MAX_ACTIVE_HAZARDS) {
      let evictIdx = 0;
      for (let i = 0; i < this.hazards.length; i += 1) {
        const cur = this.hazards[i];
        if (cur && cur.kind === hazard.kind) {
          evictIdx = i;
          break;
        }
      }
      const evicted = this.hazards[evictIdx];
      if (evicted) {
        this.hazardSources.delete(evicted.id);
      }
      this.hazards.splice(evictIdx, 1);
    }
    if (sourceLabel !== undefined) {
      this.hazardSources.set(hazard.id, sourceLabel);
    }
    this.hazards.push(hazard);
  }

  private pushRoomPickup(room: RoomData, pickup: PickupState): void {
    const list = room.pickups;
    if (list.length >= MAX_ROOM_PICKUPS) {
      this.compactPickups(room);
    }
    if (list.length >= MAX_ROOM_PICKUPS) {
      if (pickup.kind === "casing") {
        for (const existing of list) {
          if (!existing.collected && existing.kind === "casing") {
            existing.value += pickup.value;
            return;
          }
        }
      }
      // Prefer merging two floor casings so currency is never lost; otherwise evict oldest non-pedestal pickup
      let firstCasingIdx = -1;
      let secondCasingIdx = -1;
      let oldestNonPedestalIdx = -1;
      for (let i = 0; i < list.length; i += 1) {
        const cur = list[i];
        if (!cur) {
          continue;
        }
        if (cur.kind === "casing") {
          if (firstCasingIdx < 0) {
            firstCasingIdx = i;
          } else if (secondCasingIdx < 0) {
            secondCasingIdx = i;
          }
        }
        if (oldestNonPedestalIdx < 0 && !isPedestalPickup(cur)) {
          oldestNonPedestalIdx = i;
        }
      }
      if (firstCasingIdx >= 0 && secondCasingIdx >= 0) {
        const first = list[firstCasingIdx];
        const second = list[secondCasingIdx];
        if (first && second) {
          second.value += first.value;
        }
        list.splice(firstCasingIdx, 1);
      } else if (firstCasingIdx >= 0) {
        list.splice(firstCasingIdx, 1);
      } else if (oldestNonPedestalIdx >= 0) {
        list.splice(oldestNonPedestalIdx, 1);
      } else if (isPedestalPickup(pickup)) {
        list.shift();
      } else {
        return;
      }
    }
    list.push(pickup);
  }

  private compactProjectiles(): void {
    const list = this.projectiles;
    let write = 0;
    for (let read = 0; read < list.length; read += 1) {
      const proj = list[read];
      if (!proj) {
        continue;
      }
      if (proj.alive) {
        if (write !== read) {
          list[write] = proj;
        }
        write += 1;
      } else {
        this.piercedTargetIds.delete(proj.id);
      }
    }
    if (write < list.length) {
      list.length = write;
    }
  }

  private compactEnemies(): void {
    const list = this.enemies;
    let write = 0;
    for (let read = 0; read < list.length; read += 1) {
      const enemy = list[read];
      if (enemy && enemy.alive) {
        if (write !== read) {
          list[write] = enemy;
        }
        write += 1;
      }
    }
    if (write < list.length) {
      list.length = write;
    }
  }

  private compactHazards(): void {
    const list = this.hazards;
    let write = 0;
    for (let read = 0; read < list.length; read += 1) {
      const hazard = list[read];
      if (!hazard) {
        continue;
      }
      if (hazard.alive) {
        if (write !== read) {
          list[write] = hazard;
        }
        write += 1;
      } else {
        this.hazardSources.delete(hazard.id);
      }
    }
    if (write < list.length) {
      list.length = write;
    }
  }

  private compactSummonSigils(): void {
    const list = this.summonSigils;
    let write = 0;
    for (let read = 0; read < list.length; read += 1) {
      const sigil = list[read];
      if (sigil && sigil.alive) {
        if (write !== read) {
          list[write] = sigil;
        }
        write += 1;
      }
    }
    if (write < list.length) {
      list.length = write;
    }
  }

  private compactPickups(room: RoomData): void {
    const list = room.pickups;
    let write = 0;
    for (let read = 0; read < list.length; read += 1) {
      const pk = list[read];
      if (pk && !pk.collected) {
        if (write !== read) {
          list[write] = pk;
        }
        write += 1;
      }
    }
    if (write < list.length) {
      list.length = write;
    }
  }

  private createWeaponSlot(gunId: GunId, ammoBonus: boolean): WeaponSlotState {
    const def = GUNS[gunId];
    const reserve = def.infiniteReserve
      ? Number.POSITIVE_INFINITY
      : ammoBonus
        ? Math.round(def.maxReserve * 1.1)
        : def.maxReserve;
    return {
      gunId,
      clip: def.clipSize,
      reserve,
      holsterTimerSec: 0,
    };
  }

  private createActiveItemSlot(itemId: ActiveItemId): ActiveItemSlotState {
    const def = ACTIVE_ITEMS[itemId];
    return {
      itemId,
      chargeCurrent: def.chargeMax,
      chargeMax: def.chargeMax,
      singleUse: def.singleUse,
      consumed: false,
    };
  }

  private createInitialPlayer(gungeoneerId: GungeoneerId): PlayerState {
    const def = GUNGEONEERS[gungeoneerId];
    const hasAmmoBonus = def.startingPassive === "disarming-personality";
    const weapons = def.startingGuns.map((id) => this.createWeaponSlot(id, hasAmmoBonus));
    const activeItems: ActiveItemSlotState[] =
      def.startingActive !== null ? [this.createActiveItemSlot(def.startingActive)] : [];
    return {
      gungeoneerId,
      x: 480,
      y: 280,
      vx: 0,
      vy: 0,
      safeX: 480,
      safeY: 280,
      aimAngle: 0,
      facingX: 1,
      halfHearts: def.maxHalfHearts,
      maxHalfHearts: def.maxHalfHearts,
      armor: def.startingArmor,
      blanks: 2,
      keys: def.startingKeys,
      casings: 0,
      weapons,
      activeWeaponIndex: 0,
      passives: [def.startingPassive],
      activeItems,
      activeItemIndex: 0,
      activeSynergies: [],
      junkCount: 0,
      fireCooldownSec: 0,
      isReloading: false,
      reloadElapsedSec: 0,
      reloadDurationSec: 1.0,
      isRolling: false,
      rollElapsedSec: 0,
      rollDirX: 1,
      rollDirY: 0,
      rollBufferSec: 0,
      fireBufferSec: 0,
      invulnSec: 0,
      rageSec: 0,
      leadSkinSec: 0,
      tableSliding: false,
      hitFlashSec: 0,
      animTime: 0,
      footstepTimerSec: 0,
    };
  }

  private createCompanionIfEligible(): CompanionState | null {
    if (this.player.gungeoneerId !== "hunter" && !this.hasPassive("dog-sense")) {
      return null;
    }
    const room = this.getCurrentRoom();
    const pos = clampToRoomInterior(room, this.player.x - 28, this.player.y + 12, 10);
    return {
      kind: "dog",
      x: pos.x,
      y: pos.y,
      facingX: 1,
      animTime: 0,
      barkTimerSec: 0,
      digging: false,
    };
  }

  private repositionCompanionNearPlayer(room: RoomData): void {
    if (!this.companion) {
      return;
    }
    const pos = clampToRoomInterior(room, this.player.x - 26, this.player.y + 12, 10);
    this.companion.x = pos.x;
    this.companion.y = pos.y;
    this.companion.digging = false;
  }

  private placePlayerAtRoomCenter(room: RoomData): void {
    const cx = room.width * 0.5;
    let cy = (WALL_MARGIN_TOP + (room.height - WALL_MARGIN_BOTTOM)) * 0.5;
    if (room.kind === "chest") {
      cy = room.height - WALL_MARGIN_BOTTOM - 76;
    } else if (room.kind === "shop") {
      cy = room.height - WALL_MARGIN_BOTTOM - 64;
    }
    const clamped = clampToRoomInterior(room, cx, cy, PLAYER_RADIUS);
    this.player.x = clamped.x;
    this.player.y = clamped.y;
    this.moveEntityWithObstacles(this.player, PLAYER_RADIUS, 0, 0, room, true);
    this.player.safeX = this.player.x;
    this.player.safeY = this.player.y;
    this.player.vx = 0;
    this.player.vy = 0;
  }

  private findClearPickupPosition(
    room: RoomData,
    x: number,
    y: number,
  ): { readonly x: number; readonly y: number } {
    const pos = { x, y };
    this.moveEntityWithObstacles(pos, 18, 0, 0, room, true);
    return pos;
  }

  private enemyFlies(enemy: Pick<EnemyState, "kind">): boolean {
    return enemy.kind === "bullet-bat" || enemy.kind === "bookllet";
  }

  private canUseAmmoRefill(): boolean {
    const ammoMult = this.hasPassive("disarming-personality") ? 1.1 : 1.0;
    for (const slot of this.player.weapons) {
      const def = GUNS[slot.gunId];
      if (!def.infiniteReserve) {
        const cap = Math.round(def.maxReserve * ammoMult);
        if (slot.reserve < cap) {
          return true;
        }
      }
    }
    return false;
  }

  private checkShopItemUsable(
    item: ShopItemState,
  ): { readonly usable: true } | { readonly usable: false; readonly reason: string } {
    if (this.belloShopClosed) {
      return SHOP_UNUSABLE_CLOSED;
    }
    if (
      (item.kind === "heart" || item.kind === "heart-half") &&
      this.player.halfHearts >= this.player.maxHalfHearts
    ) {
      return SHOP_UNUSABLE_FULL_HEALTH;
    }
    if (item.kind === "ammo" && !this.canUseAmmoRefill()) {
      return SHOP_UNUSABLE_AMMO_FULL;
    }
    if (
      item.kind === "passive" &&
      item.passiveId !== undefined &&
      item.passiveId !== "master-round" &&
      this.hasPassive(item.passiveId)
    ) {
      return SHOP_UNUSABLE_OWNED;
    }
    if (item.kind === "gun" && item.gunId !== undefined) {
      for (let i = 0; i < this.player.weapons.length; i += 1) {
        if (this.player.weapons[i]?.gunId === item.gunId) {
          return SHOP_UNUSABLE_OWNED;
        }
      }
    }
    if (item.kind === "active" && item.activeItemId !== undefined) {
      for (let i = 0; i < this.player.activeItems.length; i += 1) {
        const slot = this.player.activeItems[i];
        if (slot && !slot.consumed && slot.itemId === item.activeItemId) {
          return SHOP_UNUSABLE_OWNED;
        }
      }
    }
    return SHOP_USABLE;
  }

  private placePlayerNearBossEntry(room: RoomData): void {
    const entryDoor = room.doors[0];
    if (entryDoor) {
      const pos = getRoomSpawnAfterDoor(room, entryDoor.dir);
      this.player.x = pos.x;
      this.player.y = pos.y;
      this.player.safeX = pos.x;
      this.player.safeY = pos.y;
    } else {
      this.placePlayerAtRoomCenter(room);
    }
  }

  clearRoomTransients(): void {
    this.enemies = [];
    this.projectiles = [];
    this.hazards = [];
    this.summonSigils = [];
    this.casings = [];
    this.blankWaves = [];
    this.piercedTargetIds.clear();
    this.hazardSources.clear();
    this.rollHitEnemyIds.clear();
    this.rollSlidTableIds.clear();
    this.cachedInteractPrompt = null;
    this.burstRemaining = 0;
    this.burstTimerSec = 0;
    this.burstGunId = null;
  }

  private isPlayerAirborne(): boolean {
    const p = this.player;
    return p.isRolling && p.rollElapsedSec <= ROLL_IFRAME_SEC && !p.tableSliding;
  }

  private countAliveNonBossEnemies(): number {
    let count = 0;
    for (let i = 0; i < this.enemies.length; i += 1) {
      const e = this.enemies[i];
      if (e && e.alive && !e.isBoss) {
        count += 1;
      }
    }
    return count;
  }

  private showBanner(title: string, subtitle: string, accentHex: string): void {
    this.banner = {
      title,
      subtitle,
      accentHex,
      remainingSec: BANNER_DURATION_SEC,
      durationSec: BANNER_DURATION_SEC,
    };
  }

  private stepPlayer(dt: number, input: SimInput, events: SimEvent[]): void {
    const p = this.player;
    const room = this.getCurrentRoom();

    const aimAngle = Number.isFinite(input.aimAngle) ? input.aimAngle : p.aimAngle;
    const rawMoveX = Number.isFinite(input.moveX) ? input.moveX : 0;
    const rawMoveY = Number.isFinite(input.moveY) ? input.moveY : 0;

    p.aimAngle = aimAngle;
    p.facingX = Math.cos(aimAngle) < 0 ? -1 : 1;
    p.fireCooldownSec = Math.max(0, p.fireCooldownSec - dt);
    p.rollBufferSec = Math.max(0, p.rollBufferSec - dt);
    p.fireBufferSec = Math.max(0, p.fireBufferSec - dt);
    p.invulnSec = Math.max(0, p.invulnSec - dt);
    p.rageSec = Math.max(0, p.rageSec - dt);
    p.leadSkinSec = Math.max(0, p.leadSkinSec - dt);
    p.hitFlashSec = Math.max(0, p.hitFlashSec - dt);

    if (input.dodgeJustPressed) {
      p.rollBufferSec = ROLL_BUFFER_SEC;
    }
    // Only refresh fire buffer on fresh press, NOT held — eliminates phantom extra shot on release
    if (input.fireJustPressed) {
      p.fireBufferSec = FIRE_BUFFER_SEC;
    }

    // Weapon cycling
    if (input.swapWeaponDelta !== 0 && p.weapons.length > 1) {
      const len = p.weapons.length;
      p.activeWeaponIndex = (p.activeWeaponIndex + input.swapWeaponDelta + len) % len;
      p.isReloading = false;
      p.reloadElapsedSec = 0;
      p.fireCooldownSec = Math.min(p.fireCooldownSec, 0.08);
      this.burstRemaining = 0;
      this.burstGunId = null;
      const newSlot = this.getActiveWeaponSlot();
      this.lastWeaponSwapSec = 1.8;
      this.lastWeaponSwapName = GUNS[newSlot.gunId].name;
      events.push({ type: "weapon-swap", gunId: newSlot.gunId });
    }

    // Passive holster reload for non-active weapons
    for (let i = 0; i < p.weapons.length; i += 1) {
      if (i === p.activeWeaponIndex) {
        continue;
      }
      const slot = p.weapons[i];
      if (!slot) {
        continue;
      }
      const def = GUNS[slot.gunId];
      if (slot.clip < def.clipSize && (def.infiniteReserve || slot.reserve > 0)) {
        slot.holsterTimerSec += dt;
        if (slot.holsterTimerSec >= HOLSTER_RELOAD_SEC) {
          this.refillWeaponSlot(slot);
          slot.holsterTimerSec = 0;
        }
      } else {
        slot.holsterTimerSec = 0;
      }
    }

    // Trigger Dodge Roll (PRESERVES active reload — authentic EtG!)
    if (!p.isRolling && p.rollBufferSec > 0) {
      let dirX = rawMoveX;
      let dirY = rawMoveY;
      const mag = Math.hypot(dirX, dirY);
      if (mag > 0.05) {
        dirX /= mag;
        dirY /= mag;
      } else {
        dirX = Math.cos(p.aimAngle);
        dirY = Math.sin(p.aimAngle);
      }
      p.isRolling = true;
      p.rollElapsedSec = 0;
      p.rollDirX = dirX;
      p.rollDirY = dirY;
      p.rollBufferSec = 0;
      p.tableSliding = false;
      this.rollHitEnemyIds.clear();
      this.rollSlidTableIds.clear();
      this.burstRemaining = 0;
      events.push({ type: "dodge-start", x: p.x, y: p.y });
    }

    // Movement
    const speedMult = this.hasPassive("shotgun-coffee") ? 1.18 : 1.0;
    if (p.isRolling) {
      const rollRate = this.hasPassive("shotgun-coffee") ? 1.12 : 1.0;
      p.rollElapsedSec += dt * rollRate;
      const inAir = p.rollElapsedSec <= ROLL_IFRAME_SEC;
      const rollSpeed = inAir ? ROLL_SPEED * speedMult : PLAYER_SPEED * 0.72 * speedMult;
      p.vx = p.rollDirX * rollSpeed;
      p.vy = p.rollDirY * rollSpeed;
      // Ignore unflipped tables during roll so player cleanly slides across them
      this.moveEntityWithObstacles(p, PLAYER_RADIUS, p.vx * dt, p.vy * dt, room, false, true);
      p.animTime += dt * 2;

      // Table slide detection & wear
      let slidingNow = false;
      for (const table of room.tables) {
        if (!table.flipped && !table.broken) {
          if (circleIntersectsBox(p.x, p.y, PLAYER_RADIUS + 2, table.box)) {
            slidingNow = true;
            if (!this.rollSlidTableIds.has(table.id)) {
              this.rollSlidTableIds.add(table.id);
              table.slideWear += 1;
              if (table.slideWear >= 3) {
                this.breakTable(table, room, events);
              }
            }
          }
        }
      }
      p.tableSliding = slidingNow;

      // Roll-smash breakables (crates, pots, barrels)
      for (const brk of room.breakables) {
        if (brk.broken) {
          continue;
        }
        const r = PLAYER_RADIUS + BREAKABLE_RADIUS + 4;
        const dx = p.x - brk.x;
        const dy = p.y - brk.y;
        if (dx * dx + dy * dy <= r * r) {
          this.breakBreakable(brk, room, events);
        }
      }

      // Roll contact damage (4 dmg + knockback once per enemy per roll; stomps mini-blobulons)
      // Snapshot count so freshly split mini-blobulons aren't insta-stomped on their birth frame
      const rollEnemyCount = this.enemies.length;
      for (let i = 0; i < rollEnemyCount; i += 1) {
        const enemy = this.enemies[i];
        if (!enemy || !enemy.alive || this.rollHitEnemyIds.has(enemy.id)) {
          continue;
        }
        const r = PLAYER_RADIUS + enemy.radius + 4;
        const dx = enemy.x - p.x;
        const dy = enemy.y - p.y;
        if (dx * dx + dy * dy <= r * r) {
          this.rollHitEnemyIds.add(enemy.id);
          const dmg =
            enemy.kind === "mini-blobulon"
              ? Math.max(ROLL_CONTACT_DAMAGE, enemy.hp)
              : ROLL_CONTACT_DAMAGE;
          this.damageEnemy(enemy, dmg, p.rollDirX, p.rollDirY, events, 140);
        }
      }

      if (p.rollElapsedSec >= ROLL_DURATION_SEC) {
        p.isRolling = false;
        p.rollElapsedSec = 0;
        p.tableSliding = false;
        // Cleanly settle outside any unflipped table if roll ended on top
        this.moveEntityWithObstacles(p, PLAYER_RADIUS, 0, 0, room, false, false);
        events.push({ type: "dodge-land", x: p.x, y: p.y });
      }
    } else {
      p.tableSliding = false;
      let mx = rawMoveX;
      let my = rawMoveY;
      const mag = Math.hypot(mx, my);
      if (mag > 1) {
        mx /= mag;
        my /= mag;
      }
      p.vx = mx * PLAYER_SPEED * speedMult;
      p.vy = my * PLAYER_SPEED * speedMult;

      // Pushable flipped tables when walking directly into them
      if (mag > 0.1) {
        this.tryPushFlippedTables(room, p.vx * dt, p.vy * dt);
      }

      this.moveEntityWithObstacles(p, PLAYER_RADIUS, p.vx * dt, p.vy * dt, room);
      if (mag > 0.1) {
        p.animTime += dt;
        p.footstepTimerSec += dt;
        if (p.footstepTimerSec >= FOOTSTEP_INTERVAL_SEC) {
          p.footstepTimerSec -= FOOTSTEP_INTERVAL_SEC;
          events.push({ type: "footstep", x: p.x, y: p.y });
        }
      } else {
        p.footstepTimerSec = 0;
      }
    }

    // Pitfall check (skipped during airborne i-frames of dodge roll + brief landing grace)
    const airborneOverPit = p.isRolling && p.rollElapsedSec <= ROLL_IFRAME_SEC + PIT_ROLL_GRACE_SEC;
    if (!airborneOverPit) {
      let inPit = false;
      for (const pit of room.pitBoxes) {
        if (isPointInBox(p.x, p.y, pit, -4)) {
          inPit = true;
          break;
        }
      }
      if (inPit) {
        p.x = p.safeX;
        p.y = p.safeY;
        p.vx = 0;
        p.vy = 0;
        p.isRolling = false;
        p.rollElapsedSec = 0;
        p.tableSliding = false;
        this.damagePlayer("The Abyss", events, PIT_INVULN_SEC);
        if (this.phase !== "playing") {
          return;
        }
      } else {
        // Record safe floor tile whenever comfortably clear of pits
        let nearPit = false;
        for (const pit of room.pitBoxes) {
          if (isPointInBox(p.x, p.y, pit, PLAYER_RADIUS + 4)) {
            nearPit = true;
            break;
          }
        }
        if (!nearPit) {
          p.safeX = p.x;
          p.safeY = p.y;
        }
      }
    }

    // Trigger Blank
    if (input.blankJustPressed && p.blanks > 0) {
      p.blanks -= 1;
      this.triggerBlankPulse(p.x, p.y, BLANK_RADIUS, true, events);
    }

    // Trigger Active Item
    if (input.activeItemJustPressed && !p.isRolling) {
      this.useActiveItem(events);
    }

    // Context-sensitive Interact
    if (input.interactJustPressed && !p.isRolling) {
      this.performInteract(events);
      if (this.phase !== "playing") {
        return;
      }
    }

    // Reloading (can be initiated and continues ticking smoothly during dodge rolls!)
    const slot = this.getActiveWeaponSlot();
    const gunDef = GUNS[slot.gunId];
    if (
      input.reloadJustPressed &&
      !p.isReloading &&
      slot.clip < gunDef.clipSize &&
      (gunDef.infiniteReserve || slot.reserve > 0)
    ) {
      this.startReload(events);
    }

    if (p.isReloading) {
      p.reloadElapsedSec += dt;
      if (p.reloadElapsedSec >= p.reloadDurationSec) {
        this.refillWeaponSlot(slot);
        p.isReloading = false;
        p.reloadElapsedSec = 0;
        events.push({ type: "reload-complete" });
      }
    }

    // Queued burst rounds (Laser Rifle 3-round pulse cadence)
    if (this.burstRemaining > 0) {
      if (p.isRolling || p.isReloading || this.burstGunId !== slot.gunId || slot.clip <= 0) {
        this.burstRemaining = 0;
        this.burstGunId = null;
      } else {
        this.burstTimerSec -= dt;
        if (this.burstTimerSec <= 0) {
          this.burstRemaining -= 1;
          this.burstTimerSec = BURST_INTERVAL_SEC;
          this.fireActiveWeapon(events, true);
        }
      }
    }

    // Firing
    if ((input.fireHeld || p.fireBufferSec > 0) && !p.isRolling && !p.isReloading) {
      if (slot.clip <= 0) {
        if (gunDef.infiniteReserve || slot.reserve > 0) {
          this.startReload(events);
        } else {
          events.push({ type: "dry-fire", x: p.x, y: p.y });
          p.fireBufferSec = 0;
          if (p.activeWeaponIndex !== 0) {
            // Auto-fallback to infinite-ammo starter sidearm so player never softlocks
            p.activeWeaponIndex = 0;
            const starter = this.player.weapons[0];
            if (starter) {
              this.lastWeaponSwapSec = 1.8;
              this.lastWeaponSwapName = GUNS[starter.gunId].name;
              events.push({ type: "weapon-swap", gunId: starter.gunId });
              this.showBanner("OUT OF AMMO", `Switched to ${GUNS[starter.gunId].name}`, "#F87171");
            }
          }
        }
      } else if (p.fireCooldownSec <= 0) {
        this.fireActiveWeapon(events, false);
        p.fireBufferSec = 0;
      }
    }
  }

  private tryPushFlippedTables(room: RoomData, dx: number, dy: number): void {
    const p = this.player;
    const nextPx = p.x + dx;
    const nextPy = p.y + dy;
    for (const table of room.tables) {
      if (!table.flipped || table.broken) {
        continue;
      }
      if (!circleIntersectsBox(nextPx, nextPy, PLAYER_RADIUS + 2, table.box)) {
        continue;
      }
      const pushX = dx * TABLE_PUSH_SPEED_MULT;
      const pushY = dy * TABLE_PUSH_SPEED_MULT;
      const hw = table.orientation === "horizontal" ? TABLE_HALF_W_HORIZ : TABLE_HALF_W_VERT;
      const hh = table.orientation === "horizontal" ? TABLE_HALF_H_HORIZ : TABLE_HALF_H_VERT;
      const candX = clampScalar(
        table.x + pushX,
        WALL_MARGIN_X + hw + 2,
        room.width - WALL_MARGIN_X - hw - 2,
      );
      const candY = clampScalar(
        table.y + pushY,
        WALL_MARGIN_TOP + hh + 2,
        room.height - WALL_MARGIN_BOTTOM - hh - 2,
      );
      const bx = candX - hw;
      const by = candY - hh;
      const bw = hw * 2;
      const bh = hh * 2;
      if (this.canPlaceTableBox(room, table.id, bx, by, bw, bh)) {
        table.x = candX;
        table.y = candY;
        table.box = { x: bx, y: by, w: bw, h: bh };
      }
    }
  }

  private canPlaceTableBox(
    room: RoomData,
    ignoreTableId: number,
    bx: number,
    by: number,
    bw: number,
    bh: number,
  ): boolean {
    for (const pillar of room.pillarBoxes) {
      if (boxOverlapsRect(bx, by, bw, bh, pillar)) {
        return false;
      }
    }
    for (const pit of room.pitBoxes) {
      if (boxOverlapsRect(bx, by, bw, bh, pit)) {
        return false;
      }
    }
    if (room.shopCounterBox && boxOverlapsRect(bx, by, bw, bh, room.shopCounterBox)) {
      return false;
    }
    for (const other of room.tables) {
      if (
        other.id !== ignoreTableId &&
        !other.broken &&
        boxOverlapsRect(bx, by, bw, bh, other.box)
      ) {
        return false;
      }
    }
    const chestSize = CHEST_SOLID_RADIUS * 2;
    for (const chest of room.chests) {
      if (!chest.broken) {
        const cx = chest.x - CHEST_SOLID_RADIUS;
        const cy = chest.y - CHEST_SOLID_RADIUS;
        if (bx < cx + chestSize && bx + bw > cx && by < cy + chestSize && by + bh > cy) {
          return false;
        }
      }
    }
    return true;
  }

  private startReload(events: SimEvent[]): void {
    const slot = this.getActiveWeaponSlot();
    const gunDef = GUNS[slot.gunId];
    const reloadMult = this.hasPassive("military-training") ? 0.72 : 1.0;
    this.player.isReloading = true;
    this.player.reloadElapsedSec = 0;
    this.player.reloadDurationSec = Math.max(0.2, gunDef.reloadSec * reloadMult);
    this.burstRemaining = 0;
    this.burstGunId = null;
    events.push({ type: "reload-start" });
  }

  private refillWeaponSlot(slot: WeaponSlotState): void {
    const def = GUNS[slot.gunId];
    const needed = def.clipSize - slot.clip;
    if (needed <= 0) {
      return;
    }
    if (def.infiniteReserve) {
      slot.clip = def.clipSize;
    } else {
      const taken = Math.min(needed, slot.reserve);
      slot.clip += taken;
      slot.reserve -= taken;
    }
  }

  private fireActiveWeapon(events: SimEvent[], isBurstFollowup: boolean): void {
    const p = this.player;
    const slot = this.getActiveWeaponSlot();
    const def = GUNS[slot.gunId];

    slot.clip -= 1;

    const isShotgun = def.id === "shotgun-full" || def.id === "sawed-off";
    const leadStormActive = this.hasSynergy("lead-storm") && isShotgun;

    if (!isBurstFollowup) {
      const burstCount = def.burstCount ?? 1;
      const baseCooldown = def.fireCooldownSec * (leadStormActive ? 0.8 : 1.0);
      if (burstCount > 1 && slot.clip > 0) {
        this.burstRemaining = Math.min(burstCount - 1, slot.clip);
        this.burstTimerSec = BURST_INTERVAL_SEC;
        this.burstGunId = def.id;
        p.fireCooldownSec = baseCooldown * 2.4;
      } else {
        p.fireCooldownSec = baseCooldown;
      }
    }

    let dmg = def.damage;
    let radius = def.bulletRadius;
    if (this.hasPassive("fat-bullets")) {
      dmg *= 1.3;
      radius *= 1.3;
    }
    if (this.hasSynergy("kalibers-grip")) {
      dmg *= 1.2;
    }
    if (p.junkCount > 0) {
      dmg *= 1 + p.junkCount * JUNK_DAMAGE_BONUS_PER_STACK;
    }
    if (this.hasPassive("omega-bullets") && slot.clip === 0) {
      dmg *= 2.0;
    }
    if (p.rageSec > 0) {
      dmg *= 2.0;
    }

    let spread = def.spreadRad;
    if (this.hasPassive("military-training")) {
      spread *= 0.75;
    }
    if (this.hasPassive("scope")) {
      spread *= 0.6;
    }
    if (this.hasSynergy("kalibers-grip")) {
      spread *= 0.75;
    }
    let speed = def.bulletSpeed * (this.hasPassive("scope") ? 1.15 : 1.0);
    if (leadStormActive) {
      speed *= 1.25;
    }
    const bounces = def.bounceCount + (this.hasPassive("bouncy-bullets") ? 2 : 0);
    const explosiveRadius =
      def.explosiveRadius > 0 && this.hasSynergy("heavy-artillery")
        ? Math.round(def.explosiveRadius * 1.35)
        : def.explosiveRadius;

    const room = this.getCurrentRoom();
    const rawMuzzleX = p.x + Math.cos(p.aimAngle) * 14;
    const rawMuzzleY = p.y + Math.sin(p.aimAngle) * 14;
    const muzzlePad = radius + 1;
    let muzzleX = clampScalar(
      rawMuzzleX,
      WALL_MARGIN_X + muzzlePad,
      room.width - WALL_MARGIN_X - muzzlePad,
    );
    let muzzleY = clampScalar(
      rawMuzzleY,
      WALL_MARGIN_TOP + muzzlePad,
      room.height - WALL_MARGIN_BOTTOM - muzzlePad,
    );
    for (const pillar of room.pillarBoxes) {
      if (circleIntersectsBox(muzzleX, muzzleY, radius, pillar)) {
        muzzleX = p.x;
        muzzleY = p.y;
        break;
      }
    }

    for (let i = 0; i < def.pelletCount; i += 1) {
      const spreadOffset =
        def.pelletCount > 1
          ? (i / (def.pelletCount - 1) - 0.5) * spread + (this.rng() - 0.5) * (spread * 0.25)
          : (this.rng() - 0.5) * spread;
      const angle = p.aimAngle + spreadOffset;
      this.pushProjectile({
        id: this.allocId(),
        owner: "player",
        x: muzzleX,
        y: muzzleY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius,
        damage: dmg,
        knockback: def.knockback,
        visual: def.bulletVisual,
        pierceLeft: def.pierceCount,
        bouncesLeft: bounces,
        homingStrength: def.homingStrength,
        explosiveRadius,
        splitOnImpact: def.splitOnImpact,
        canHex: def.id === "hexagun",
        ageSec: 0,
        maxAgeSec: 2.2,
        alive: true,
      });
    }

    // Eject floor shell casing perpendicular to aim
    const perpAngle = p.aimAngle + (p.facingX >= 0 ? -Math.PI * 0.55 : Math.PI * 0.55);
    const ejectSpeed = 65 + this.rng() * 55;
    if (this.casings.length >= MAX_FLOOR_CASINGS) {
      this.casings.shift();
    }
    this.casings.push({
      id: this.allocId(),
      kind: def.casingKind,
      x: p.x,
      y: p.y + 4,
      vx: Math.cos(perpAngle) * ejectSpeed,
      vy: Math.sin(perpAngle) * ejectSpeed,
      rotation: this.rng() * Math.PI * 2,
      vRot: (this.rng() - 0.5) * 14,
      lifeSec: 0,
    });

    this.screenShake = Math.max(this.screenShake, def.shakeAmount);
    events.push({
      type: "gun-fire",
      gunId: def.id,
      x: muzzleX,
      y: muzzleY,
      shake: def.shakeAmount,
      aimAngle: p.aimAngle,
    });

    // Bello 3-strike shop retaliation when shooting inside Bello's Shop!
    if (room.kind === "shop" && !this.belloShopClosed && this.belloStrikeCooldownSec <= 0) {
      this.triggerBelloStrike(events);
    }

    if (slot.clip === 0 && (def.infiniteReserve || slot.reserve > 0)) {
      this.startReload(events);
    }
  }

  private triggerBelloStrike(events: SimEvent[]): void {
    if (this.belloShopClosed) {
      return;
    }
    this.belloStrikeCooldownSec = BELLO_STRIKE_COOLDOWN_SEC;
    this.belloStrikes = Math.min(3, this.belloStrikes + 1);
    const room = this.getCurrentRoom();

    if (this.belloStrikes === 1) {
      this.belloSpeechText = "Hey! Watch where you point that!";
      this.belloSpeechTimerSec = 3.2;
      events.push({ type: "bello-speak", text: this.belloSpeechText, angry: true });
      events.push({
        type: "world-popup",
        text: "BELLO WARNING (1/3)",
        x: room.width * 0.5,
        y: TILE_SIZE * 2.5,
        colorHex: "#FACC15",
      });
      return;
    }

    if (this.belloStrikes === 2) {
      this.belloSpeechText = "Last warning! Prices just DOUBLED!";
      this.belloSpeechTimerSec = 3.6;
      events.push({ type: "bello-speak", text: this.belloSpeechText, angry: true });
      events.push({
        type: "world-popup",
        text: "PRICES DOUBLED!",
        x: room.width * 0.5,
        y: TILE_SIZE * 2.5,
        colorHex: "#F97316",
      });
      this.roomRevision += 1;
      return;
    }

    // Strike 3: Shotgun Bullet Storm & Shop Closed!
    this.belloShopClosed = true;
    this.belloSpeechText = "THAT'S IT! GET OUT OF MY SHOP!";
    this.belloSpeechTimerSec = 4.2;
    const belloX = room.width * 0.5;
    const belloY = TILE_SIZE * 2.9;
    const aim = Math.atan2(this.player.y - belloY, this.player.x - belloX);
    this.spawnEnemySpread(belloX, belloY, aim, 9, 1.15, 290, 6.5, "enemy-red");
    this.spawnEnemyRing(belloX, belloY, 12, aim + 0.15, 230, 6, "enemy-orange");
    this.screenShake = Math.max(this.screenShake, 10);
    events.push({ type: "bello-speak", text: this.belloSpeechText, angry: true });
    events.push({ type: "enemy-fire", x: belloX, y: belloY, aimAngle: aim });
    events.push({
      type: "world-popup",
      text: "SHOP CLOSED!",
      x: belloX,
      y: TILE_SIZE * 2.5,
      colorHex: "#EF4444",
    });
    this.roomRevision += 1;
  }

  private findLockpickTargetChest(room: RoomData): ChestState | null {
    const p = this.player;
    let targetChest: ChestState | null = null;
    let bestDistSq = (INTERACT_RADIUS * 1.75) ** 2;
    for (let i = 0; i < room.chests.length; i += 1) {
      const chest = room.chests[i];
      if (!chest || chest.opened || chest.broken || chest.jammed) {
        continue;
      }
      const dx = chest.x - p.x;
      const dy = chest.y - p.y;
      const d2 = dx * dx + dy * dy;
      if (d2 <= bestDistSq) {
        bestDistSq = d2;
        targetChest = chest;
      }
    }
    return targetChest;
  }

  private canExecuteActiveSlot(slot: ActiveItemSlotState, room: RoomData): boolean {
    if (slot.consumed) {
      return false;
    }
    if (!slot.singleUse && slot.chargeCurrent < slot.chargeMax) {
      return false;
    }
    if (slot.itemId === "medkit") {
      return this.player.halfHearts < this.player.maxHalfHearts;
    }
    if (slot.itemId === "trusty-lockpicks") {
      return this.findLockpickTargetChest(room) !== null;
    }
    return true;
  }

  private useActiveItem(events: SimEvent[]): boolean {
    const p = this.player;
    const room = this.getCurrentRoom();

    // If current slot cannot execute right now and Pilot holds an executable alternate slot, smart-switch
    let slot = this.getActiveItemSlot();
    if (!slot) {
      return false;
    }
    if (!this.canExecuteActiveSlot(slot, room) && p.activeItems.length > 1) {
      for (let i = 0; i < p.activeItems.length; i += 1) {
        if (i === p.activeItemIndex) {
          continue;
        }
        const alt = p.activeItems[i];
        if (alt && this.canExecuteActiveSlot(alt, room)) {
          p.activeItemIndex = i;
          slot = alt;
          break;
        }
      }
    }

    if (!slot.singleUse && slot.chargeCurrent < slot.chargeMax) {
      events.push({ type: "shop-error", x: p.x, y: p.y });
      return false;
    }

    switch (slot.itemId) {
      case "supply-drop": {
        const dropPos = this.findClearPickupPosition(
          room,
          p.x + Math.cos(p.aimAngle) * 32,
          p.y + Math.sin(p.aimAngle) * 32,
        );
        this.pushRoomPickup(room, {
          id: this.allocId(),
          kind: "ammo-box",
          x: dropPos.x,
          y: dropPos.y,
          vx: 0,
          vy: 0,
          value: 1,
          label: "Ammo Box",
          collected: false,
          magnetized: false,
          ageSec: 0,
        });
        slot.consumed = true;
        this.advanceActiveItemAfterConsume();
        events.push({ type: "active-item-use", itemId: "supply-drop", x: p.x, y: p.y });
        events.push({
          type: "world-popup",
          text: "SUPPLY DROP!",
          x: dropPos.x,
          y: dropPos.y - 22,
          colorHex: "#38BDF8",
        });
        return true;
      }

      case "trusty-lockpicks": {
        const targetChest = this.findLockpickTargetChest(room);
        if (!targetChest) {
          events.push({ type: "shop-error", x: p.x, y: p.y });
          events.push({
            type: "world-popup",
            text: "NO CHEST NEARBY",
            x: p.x,
            y: p.y - 24,
            colorHex: "#F59E0B",
          });
          return false;
        }
        slot.chargeCurrent = 0;
        events.push({ type: "active-item-use", itemId: "trusty-lockpicks", x: p.x, y: p.y });
        if (this.rng() < 0.5) {
          targetChest.opened = true;
          this.spawnChestReward(room, targetChest);
          events.push({ type: "chest-open", x: targetChest.x, y: targetChest.y });
          events.push({
            type: "world-popup",
            text: "PICKED LOCK!",
            x: targetChest.x,
            y: targetChest.y - 28,
            colorHex: "#22C55E",
          });
        } else {
          targetChest.jammed = true;
          events.push({ type: "shop-error", x: targetChest.x, y: targetChest.y });
          events.push({
            type: "world-popup",
            text: "JAMMED!",
            x: targetChest.x,
            y: targetChest.y - 28,
            colorHex: "#EF4444",
          });
        }
        return true;
      }

      case "molotov": {
        const target = clampToRoomInterior(
          room,
          p.x + Math.cos(p.aimAngle) * 140,
          p.y + Math.sin(p.aimAngle) * 140,
          44,
        );
        this.pushHazard(
          {
            id: this.allocId(),
            kind: "fire",
            x: target.x,
            y: target.y,
            radius: 76,
            timerSec: 0,
            durationSec: 7.5,
            alive: true,
          },
          "Molotov Fire",
        );
        this.pushRoomDecal(room, "scorch", target.x, target.y, 1.25);
        slot.chargeCurrent = 0;
        events.push({ type: "active-item-use", itemId: "molotov", x: target.x, y: target.y });
        events.push({ type: "explosion", x: target.x, y: target.y, radius: 52 });
        return true;
      }

      case "medkit": {
        if (p.halfHearts >= p.maxHalfHearts) {
          events.push({ type: "shop-error", x: p.x, y: p.y });
          events.push({
            type: "world-popup",
            text: "FULL HEALTH",
            x: p.x,
            y: p.y - 24,
            colorHex: "#EF4444",
          });
          return false;
        }
        p.halfHearts = Math.min(p.maxHalfHearts, p.halfHearts + 4);
        slot.consumed = true;
        this.advanceActiveItemAfterConsume();
        events.push({ type: "active-item-use", itemId: "medkit", x: p.x, y: p.y });
        events.push({
          type: "world-popup",
          text: "+2 HEARTS",
          x: p.x,
          y: p.y - 24,
          colorHex: "#22C55E",
        });
        return true;
      }

      case "potion-of-lead-skin": {
        p.leadSkinSec = LEAD_SKIN_DURATION_SEC;
        slot.chargeCurrent = 0;
        events.push({ type: "active-item-use", itemId: "potion-of-lead-skin", x: p.x, y: p.y });
        events.push({
          type: "world-popup",
          text: "LEAD SKIN!",
          x: p.x,
          y: p.y - 24,
          colorHex: "#CBD5E1",
        });
        return true;
      }

      case "bomb": {
        const bx = clampToRoomInterior(
          room,
          p.x + Math.cos(p.aimAngle) * 28,
          p.y + Math.sin(p.aimAngle) * 28,
          24,
        );
        slot.chargeCurrent = 0;
        events.push({ type: "active-item-use", itemId: "bomb", x: bx.x, y: bx.y });
        this.triggerExplosion(bx.x, bx.y, 105, 55, events);
        return true;
      }
    }
  }

  private advanceActiveItemAfterConsume(): void {
    const list = this.player.activeItems;
    for (let i = 0; i < list.length; i += 1) {
      const slot = list[i];
      if (slot && !slot.consumed) {
        this.player.activeItemIndex = i;
        return;
      }
    }
    this.player.activeItemIndex = 0;
  }

  private performInteract(events: SimEvent[]): void {
    const prompt = this.getNearestInteractPrompt();
    if (!prompt) {
      return;
    }
    const room = this.getCurrentRoom();

    if (prompt.kind === "table") {
      const table = room.tables.find((t) => t.id === prompt.targetId && !t.flipped && !t.broken);
      if (table) {
        this.flipTable(table, events);
      }
      return;
    }

    if (prompt.kind === "chest") {
      const chest = room.chests.find((c) => c.id === prompt.targetId && !c.opened && !c.broken);
      if (chest) {
        if (chest.jammed) {
          events.push({ type: "shop-error", x: chest.x, y: chest.y });
          events.push({
            type: "world-popup",
            text: "LOCK JAMMED!",
            x: chest.x,
            y: chest.y - 24,
            colorHex: "#EF4444",
          });
        } else if (this.player.keys >= 1) {
          this.player.keys -= 1;
          chest.opened = true;
          this.spawnChestReward(room, chest);
          events.push({ type: "chest-open", x: chest.x, y: chest.y });
        } else {
          events.push({ type: "shop-error", x: chest.x, y: chest.y });
        }
      }
      return;
    }

    if (prompt.kind === "shop") {
      const item = room.shopItems.find((s) => s.id === prompt.targetId && !s.purchased);
      if (item) {
        const availability = this.checkShopItemUsable(item);
        const price = this.getEffectiveShopPrice(item);
        if (availability.usable && this.player.casings >= price) {
          this.player.casings -= price;
          item.purchased = true;
          this.applyShopPurchase(item, events);
          events.push({ type: "shop-buy", x: item.x, y: item.y });
        } else {
          events.push({ type: "shop-error", x: item.x, y: item.y });
        }
      }
      return;
    }

    if (prompt.kind === "heart-dispenser") {
      const disp = getHeartDispenserPosition(room);
      const missing = this.player.maxHalfHearts - this.player.halfHearts;
      if (this.savedHalfHearts > 0 && missing > 0) {
        const dispense = Math.min(2, missing, this.savedHalfHearts);
        this.savedHalfHearts -= dispense;
        this.player.halfHearts += dispense;
        events.push({
          type: "pickup",
          kind: dispense >= 2 ? "heart-full" : "heart-half",
          x: disp.x,
          y: disp.y,
        });
        events.push({
          type: "world-popup",
          text: dispense >= 2 ? "+1 HEART" : "+HALF HEART",
          x: disp.x,
          y: disp.y - 24,
          colorHex: "#EF4444",
        });
      } else {
        events.push({ type: "shop-error", x: disp.x, y: disp.y });
      }
      return;
    }

    if (prompt.kind === "pickup") {
      const pickup = room.pickups.find((pk) => pk.id === prompt.targetId && !pk.collected);
      if (pickup) {
        this.collectPickup(pickup, events);
      }
      return;
    }

    // Elevator interaction
    if (this.floor.chamber < 3) {
      this.advanceToNextChamber();
      events.push({ type: "chamber-enter", chamber: this.floor.chamber });
    } else {
      this.advanceToNextChamber();
    }
  }

  private flipTable(table: TableState, events: SimEvent[]): void {
    const room = this.getCurrentRoom();
    table.flipped = true;
    table.flipDir = computeDirectionFromVector(table.x - this.player.x, table.y - this.player.y);

    // Authentic EtG flip i-frames (0.26s)
    this.player.invulnSec = Math.max(this.player.invulnSec, TABLE_FLIP_IFRAME_SEC);

    const hasTableFlipper = this.hasSynergy("table-flipper");
    if (hasTableFlipper) {
      table.hp = Math.round(table.maxHp * 1.5);
    }

    // Ensure player is cleanly clear of flipped table and shove nearby enemies away
    this.moveEntityWithObstacles(this.player, PLAYER_RADIUS, 0, 0, room, false);
    const shoveRadiusSq = TABLE_FLIP_CLEAR_RADIUS * TABLE_FLIP_CLEAR_RADIUS;
    for (const enemy of this.enemies) {
      if (!enemy.alive) {
        continue;
      }
      const dx = enemy.x - table.x;
      const dy = enemy.y - table.y;
      const d2 = dx * dx + dy * dy;
      if (d2 <= shoveRadiusSq) {
        const dist = Math.sqrt(d2) || 1;
        const shove = enemy.isBoss ? 10 : 28;
        this.moveEntityWithObstacles(
          enemy,
          enemy.radius,
          (dx / dist) * shove,
          (dy / dist) * shove,
          room,
          !this.enemyFlies(enemy),
        );
      }
    }

    const hasTechBlank = this.hasPassive("table-tech-blank");
    if (hasTechBlank) {
      const blankRadius = hasTableFlipper
        ? Math.round(TABLE_TECH_BLANK_RADIUS * 1.4)
        : TABLE_TECH_BLANK_RADIUS;
      this.triggerBlankPulse(table.x, table.y, blankRadius, true, events);
    } else {
      const clearRadius = hasTableFlipper
        ? Math.round(TABLE_FLIP_CLEAR_RADIUS * 1.5)
        : TABLE_FLIP_CLEAR_RADIUS;
      this.clearEnemyBulletsInRadius(table.x, table.y, clearRadius);
    }
    events.push({ type: "table-flip", x: table.x, y: table.y });
  }

  private breakTable(table: TableState, room: RoomData, events: SimEvent[]): void {
    if (table.broken) {
      return;
    }
    table.broken = true;
    table.hp = 0;
    this.clearEnemyBulletsInRadius(table.x, table.y, TABLE_FLIP_CLEAR_RADIUS);
    this.pushRoomDecal(room, "splinters", table.x - 10, table.y + 4, 1.0);
    this.pushRoomDecal(room, "splinters", table.x + 12, table.y - 4, 0.85);
    this.hitstopSec = Math.max(this.hitstopSec, 0.03);
    events.push({ type: "table-break", x: table.x, y: table.y });
  }

  private breakBreakable(brk: BreakableState, room: RoomData, events: SimEvent[]): void {
    if (brk.broken) {
      return;
    }
    brk.broken = true;
    brk.hp = 0;

    switch (brk.kind) {
      case "barrel-explosive": {
        this.pushRoomDecal(room, "scorch", brk.x, brk.y, 1.3);
        this.triggerExplosion(brk.x, brk.y, 92, 36, events);
        this.pushHazard(
          {
            id: this.allocId(),
            kind: "fire",
            x: brk.x,
            y: brk.y,
            radius: 56,
            timerSec: 0,
            durationSec: 5.5,
            alive: true,
          },
          "Explosive Barrel",
        );
        break;
      }
      case "barrel-water": {
        this.pushHazard({
          id: this.allocId(),
          kind: "water",
          x: brk.x,
          y: brk.y,
          radius: 64,
          timerSec: 0,
          durationSec: 8.0,
          alive: true,
        });
        // Immediately extinguish overlapping fires
        this.extinguishFiresInRadius(brk.x, brk.y, 82);
        events.push({ type: "table-break", x: brk.x, y: brk.y });
        break;
      }
      case "barrel-poison": {
        this.pushHazard({
          id: this.allocId(),
          kind: "poison",
          x: brk.x,
          y: brk.y,
          radius: 64,
          timerSec: 0,
          durationSec: 7.5,
          alive: true,
        });
        this.pushRoomDecal(room, "slime", brk.x, brk.y, 1.15);
        events.push({ type: "table-break", x: brk.x, y: brk.y });
        break;
      }
      case "pot": {
        this.pushRoomDecal(room, "pot-shards", brk.x, brk.y, 1.0);
        if (this.rng() < 0.18) {
          this.spawnLooseCasing(room, brk.x, brk.y, 1);
        }
        events.push({ type: "table-break", x: brk.x, y: brk.y });
        break;
      }
      case "crate":
      case "barrel": {
        this.pushRoomDecal(room, "splinters", brk.x, brk.y, 0.9);
        if (this.rng() < 0.2) {
          this.spawnLooseCasing(room, brk.x, brk.y, brk.kind === "crate" ? 2 : 1);
        }
        events.push({ type: "table-break", x: brk.x, y: brk.y });
        break;
      }
    }
  }

  private extinguishFiresInRadius(x: number, y: number, radius: number): void {
    const rSq = radius * radius;
    for (const h of this.hazards) {
      if (!h.alive || (h.kind !== "fire" && h.kind !== "poison")) {
        continue;
      }
      const dx = h.x - x;
      const dy = h.y - y;
      if (dx * dx + dy * dy <= (radius + h.radius) ** 2 || dx * dx + dy * dy <= rSq) {
        h.alive = false;
      }
    }
  }

  private spawnLooseCasing(room: RoomData, x: number, y: number, value: number): void {
    const dropPos = this.findClearPickupPosition(room, x, y);
    this.pushRoomPickup(room, {
      id: this.allocId(),
      kind: "casing",
      x: dropPos.x,
      y: dropPos.y,
      vx: (this.rng() - 0.5) * 55,
      vy: (this.rng() - 0.5) * 55,
      value,
      collected: false,
      magnetized: room.cleared,
      ageSec: 0,
    });
  }

  private spawnChestReward(
    room: RoomData,
    chest: {
      x: number;
      y: number;
      rarity: "brown" | "blue" | "green" | "red" | "black";
      rewardKind: "gun" | "passive";
    },
  ): void {
    if (chest.rewardKind === "gun") {
      const owned = this.player.weapons.map((w) => w.gunId);
      const gunId = pickLootGun(chest.rarity, owned, this.rng);
      this.pushRoomPickup(room, {
        id: this.allocId(),
        kind: "gun-drop",
        x: chest.x,
        y: chest.y + 34,
        vx: 0,
        vy: 0,
        value: 1,
        gunId,
        label: GUNS[gunId].name,
        collected: false,
        magnetized: false,
        ageSec: 0,
      });
    } else {
      const passiveId = pickLootPassive(chest.rarity, this.player.passives, this.rng);
      this.pushRoomPickup(room, {
        id: this.allocId(),
        kind: "passive-drop",
        x: chest.x,
        y: chest.y + 34,
        vx: 0,
        vy: 0,
        value: 1,
        passiveId,
        label: PASSIVES[passiveId].name,
        collected: false,
        magnetized: false,
        ageSec: 0,
      });
    }
  }

  private applyShopPurchase(item: ShopItemState, events: SimEvent[]): void {
    switch (item.kind) {
      case "key":
        this.player.keys += 1;
        this.showBanner("KEY ACQUIRED", "Unlocks Gungeon Chests", "#CBD5E1");
        break;
      case "heart":
        this.player.halfHearts = Math.min(this.player.maxHalfHearts, this.player.halfHearts + 2);
        this.showBanner("FULL HEART", "Restored 1 Heart", "#E8332A");
        break;
      case "heart-half":
        this.player.halfHearts = Math.min(this.player.maxHalfHearts, this.player.halfHearts + 1);
        this.showBanner("HALF HEART", "Restored Half a Heart", "#E8332A");
        break;
      case "armor":
        this.player.armor += 1;
        this.showBanner("ARMOR ACQUIRED", "+1 Shield & Room Blank on Break", "#60A5FA");
        break;
      case "blank":
        this.player.blanks += 1;
        this.showBanner("BLANK ACQUIRED", "Press Y / Q to Clear Bullets", "#38BDF8");
        break;
      case "ammo": {
        const refilled = this.refillGreenAmmoBox();
        this.showBanner(
          "AMMO REFILLED",
          refilled ? `Refilled ${GUNS[refilled.gunId].name} (100%)` : "Restored Reserve Ammo",
          "#22C55E",
        );
        break;
      }
      case "gun":
        if (item.gunId) {
          this.grantWeapon(item.gunId, true, events);
        }
        break;
      case "passive":
        if (item.passiveId) {
          this.grantPassive(item.passiveId, events);
        }
        break;
      case "active":
        if (item.activeItemId) {
          this.grantActiveItem(item.activeItemId);
        }
        break;
    }
  }

  private getGunReserveCap(gunId: GunId): number {
    const ammoMult = this.hasPassive("disarming-personality") ? 1.1 : 1.0;
    return Math.round(GUNS[gunId].maxReserve * ammoMult);
  }

  private pickPrimaryAmmoTarget(): WeaponSlotState | null {
    const equipped = this.player.weapons[this.player.activeWeaponIndex];
    if (equipped) {
      const def = GUNS[equipped.gunId];
      if (!def.infiniteReserve && equipped.reserve < this.getGunReserveCap(equipped.gunId)) {
        return equipped;
      }
    }
    let bestSlot: WeaponSlotState | null = null;
    let lowestRatio = Number.POSITIVE_INFINITY;
    for (const slot of this.player.weapons) {
      const def = GUNS[slot.gunId];
      if (def.infiniteReserve) {
        continue;
      }
      const cap = this.getGunReserveCap(slot.gunId);
      if (cap <= 0 || slot.reserve >= cap) {
        continue;
      }
      const ratio = slot.reserve / cap;
      if (ratio < lowestRatio) {
        lowestRatio = ratio;
        bestSlot = slot;
      }
    }
    return bestSlot;
  }

  private refillGreenAmmoBox(): WeaponSlotState | null {
    const target = this.pickPrimaryAmmoTarget();
    if (!target) {
      return null;
    }
    target.reserve = this.getGunReserveCap(target.gunId);
    return target;
  }

  private refillSpreadAmmoBox(): WeaponSlotState | null {
    const primary = this.pickPrimaryAmmoTarget();
    for (const slot of this.player.weapons) {
      const def = GUNS[slot.gunId];
      if (def.infiniteReserve) {
        continue;
      }
      const cap = this.getGunReserveCap(slot.gunId);
      const fraction = slot === primary ? 0.5 : 0.2;
      slot.reserve = Math.min(cap, slot.reserve + Math.ceil(cap * fraction));
    }
    return primary;
  }

  private grantWeapon(gunId: GunId, equip: boolean, events?: SimEvent[]): void {
    const def = GUNS[gunId];
    const existingIdx = this.player.weapons.findIndex((w) => w.gunId === gunId);
    const ammoBonus = this.hasPassive("disarming-personality");
    if (existingIdx >= 0) {
      const slot = this.player.weapons[existingIdx];
      if (slot) {
        slot.clip = def.clipSize;
        if (!def.infiniteReserve) {
          slot.reserve = ammoBonus ? Math.round(def.maxReserve * 1.1) : def.maxReserve;
        }
      }
      if (equip) {
        this.player.activeWeaponIndex = existingIdx;
      }
    } else {
      this.player.weapons.push(this.createWeaponSlot(gunId, ammoBonus));
      if (equip) {
        this.player.activeWeaponIndex = this.player.weapons.length - 1;
      }
      this.gotGunThisFloor = true;
    }
    this.player.isReloading = false;
    this.lastWeaponSwapSec = 1.8;
    this.lastWeaponSwapName = def.name;
    this.showBanner(def.name.toUpperCase(), def.subtitle, CHEST_RARITY_COLORS[def.tier]);
    this.evaluateSynergies(events);
  }

  private grantPassive(passiveId: PassiveId, events?: SimEvent[]): void {
    const def = PASSIVES[passiveId];
    const alreadyHad = this.player.passives.includes(passiveId);
    if (!alreadyHad || passiveId === "master-round") {
      this.player.passives.push(passiveId);
    }
    if (passiveId === "heart-holster" || passiveId === "master-round") {
      this.player.maxHalfHearts += 2;
      this.player.halfHearts = Math.min(this.player.maxHalfHearts, this.player.halfHearts + 2);
    } else if (passiveId === "armor-vest") {
      this.player.armor += 2;
    } else if (passiveId === "dog-sense" && !this.companion) {
      this.companion = this.createCompanionIfEligible();
    }
    this.showBanner(def.name.toUpperCase(), def.subtitle, def.colorHex);
    this.evaluateSynergies(events);
  }

  private grantActiveItem(itemId: ActiveItemId, preservedCharge?: number): void {
    const p = this.player;
    const def = ACTIVE_ITEMS[itemId];
    const maxSlots = p.gungeoneerId === "pilot" ? 2 : 1;

    // Remove any consumed single-use items before inserting
    for (let i = p.activeItems.length - 1; i >= 0; i -= 1) {
      const cur = p.activeItems[i];
      if (cur?.consumed) {
        p.activeItems.splice(i, 1);
      }
    }
    if (p.activeItemIndex >= p.activeItems.length) {
      p.activeItemIndex = Math.max(0, p.activeItems.length - 1);
    }

    const existingIdx = p.activeItems.findIndex((s) => s.itemId === itemId);
    if (existingIdx >= 0) {
      const existing = p.activeItems[existingIdx];
      if (existing) {
        existing.chargeCurrent =
          preservedCharge !== undefined
            ? clampScalar(preservedCharge, 0, existing.chargeMax)
            : existing.chargeMax;
        existing.consumed = false;
      }
      p.activeItemIndex = existingIdx;
      this.showBanner(def.name.toUpperCase(), def.subtitle, def.colorHex);
      return;
    }

    const newSlot = this.createActiveItemSlot(itemId);
    if (preservedCharge !== undefined) {
      newSlot.chargeCurrent = clampScalar(preservedCharge, 0, newSlot.chargeMax);
    }
    if (p.activeItems.length < maxSlots) {
      p.activeItems.push(newSlot);
      p.activeItemIndex = p.activeItems.length - 1;
    } else {
      // Drop replaced active item on floor with its current charge preserved
      const replaced = p.activeItems[p.activeItemIndex];
      if (replaced && !replaced.consumed) {
        const room = this.getCurrentRoom();
        const dropPos = this.findClearPickupPosition(room, p.x, p.y + 24);
        this.pushRoomPickup(room, {
          id: this.allocId(),
          kind: "active-drop",
          x: dropPos.x,
          y: dropPos.y,
          vx: 0,
          vy: 0,
          value: 1,
          activeItemId: replaced.itemId,
          activeCharge: replaced.chargeCurrent,
          label: ACTIVE_ITEMS[replaced.itemId].name,
          collected: false,
          magnetized: false,
          ageSec: 0,
        });
      }
      p.activeItems[p.activeItemIndex] = newSlot;
    }
    this.showBanner(def.name.toUpperCase(), def.subtitle, def.colorHex);
  }

  private evaluateSynergies(events?: SimEvent[]): void {
    const p = this.player;
    for (const syn of SYNERGIES) {
      if (p.activeSynergies.includes(syn.id)) {
        continue;
      }
      if (syn.requiredGun !== undefined) {
        const hasGun = p.weapons.some((w) => w.gunId === syn.requiredGun);
        if (!hasGun) {
          continue;
        }
      }
      let hasAllPassives = true;
      for (const reqPassive of syn.requiredPassives) {
        if (!p.passives.includes(reqPassive)) {
          hasAllPassives = false;
          break;
        }
      }
      if (!hasAllPassives) {
        continue;
      }
      p.activeSynergies.push(syn.id);
      this.showBanner(`SYNERGY: ${syn.name.toUpperCase()}`, syn.subtitle, "#FACC15");
      const ev: SimEvent = { type: "synergy-unlock", synergyId: syn.id, name: syn.name };
      const popEv: SimEvent = {
        type: "world-popup",
        text: `SYNERGY: ${syn.name.toUpperCase()}!`,
        x: p.x,
        y: p.y - 34,
        colorHex: "#FACC15",
      };
      if (events) {
        events.push(ev, popEv);
      } else {
        this.pendingEvents.push(ev, popEv);
      }
    }
  }

  private triggerBlankPulse(
    x: number,
    y: number,
    radius: number,
    stunEnemies: boolean,
    events: SimEvent[],
  ): void {
    this.clearEnemyBulletsInRadius(x, y, radius);
    const rSq = radius * radius;
    for (const hazard of this.hazards) {
      if (hazard.kind === "fire" || hazard.kind === "missile-target") {
        const dx = hazard.x - x;
        const dy = hazard.y - y;
        if (dx * dx + dy * dy <= rSq) {
          hazard.alive = false;
        }
      }
    }
    if (!this.steppingHazards) {
      this.compactHazards();
    }

    const room = this.getCurrentRoom();
    if (stunEnemies) {
      for (const enemy of this.enemies) {
        if (!enemy.alive) {
          continue;
        }
        const dx = enemy.x - x;
        const dy = enemy.y - y;
        const dist = Math.hypot(dx, dy);
        if (dist <= radius) {
          enemy.stunSec = Math.max(enemy.stunSec, BLANK_STUN_SEC);
          // Cancel enemy attack telegraphs cleanly
          enemy.telegraphSec = 0;
          enemy.telegraphDurationSec = 0;
          if (dist > 0.1) {
            const knock = enemy.isBoss ? 14 : 38;
            this.moveEntityWithObstacles(
              enemy,
              enemy.radius,
              (dx / dist) * knock,
              (dy / dist) * knock,
              room,
              !this.enemyFlies(enemy),
            );
          }
        }
      }
    }

    // Blank shockwave reveals & cracks open Secret Wall!
    if (room.secretWall && !room.secretWall.opened && radius >= 200) {
      const dx = room.secretWall.x - x;
      const dy = room.secretWall.y - y;
      if (dx * dx + dy * dy <= rSq) {
        this.openSecretWall(room, events);
      }
    }

    this.blankWaves.push({
      x,
      y,
      radius: 24,
      maxRadius: radius,
      ageSec: 0,
      durationSec: BLANK_DURATION_SEC,
    });
    this.screenShake = Math.max(this.screenShake, 9);
    events.push({ type: "blank-blast", x, y });
  }

  private openSecretWall(room: RoomData, events: SimEvent[]): void {
    const wall = room.secretWall;
    if (!wall || wall.opened) {
      return;
    }
    wall.hp = 0;
    wall.revealed = true;
    wall.opened = true;
    this.roomRevision += 1;

    // Spawn secret reward stash cleanly inside the room just in front of the opened alcove
    const normal = getDirectionNormal(wall.dir);
    // Inward vector points opposite the wall direction
    const inX = wall.x - normal.nx * 54;
    const inY = wall.y - normal.ny * 54;
    const stashCenter = this.findClearPickupPosition(room, inX, inY);

    this.pushRoomDecal(room, "scorch", wall.x - normal.nx * 18, wall.y - normal.ny * 18, 1.2);
    this.pushRoomPickup(room, {
      id: this.allocId(),
      kind: "armor",
      x: stashCenter.x - 22,
      y: stashCenter.y,
      vx: 0,
      vy: 0,
      value: 1,
      collected: false,
      magnetized: false,
      ageSec: 0,
    });
    this.pushRoomPickup(room, {
      id: this.allocId(),
      kind: "blank",
      x: stashCenter.x + 22,
      y: stashCenter.y,
      vx: 0,
      vy: 0,
      value: 1,
      collected: false,
      magnetized: false,
      ageSec: 0,
    });
    this.pushRoomPickup(room, {
      id: this.allocId(),
      kind: "casing",
      x: stashCenter.x,
      y: stashCenter.y + 18,
      vx: 0,
      vy: 0,
      value: 15,
      collected: false,
      magnetized: room.cleared,
      ageSec: 0,
    });
    const activeId = pickLootActive(
      pickChestRarity(this.floor.chamber, this.rng),
      this.getOwnedActiveItemIds(),
      this.rng,
    );
    this.pushRoomPickup(room, {
      id: this.allocId(),
      kind: "active-drop",
      x: stashCenter.x,
      y: stashCenter.y - 18,
      vx: 0,
      vy: 0,
      value: 1,
      activeItemId: activeId,
      label: ACTIVE_ITEMS[activeId].name,
      collected: false,
      magnetized: false,
      ageSec: 0,
    });

    events.push({ type: "secret-open", x: wall.x, y: wall.y });
    events.push({
      type: "world-popup",
      text: "SECRET STASH FOUND!",
      x: stashCenter.x,
      y: stashCenter.y - 30,
      colorHex: "#FACC15",
    });
  }

  private clearEnemyBulletsInRadius(x: number, y: number, radius: number): void {
    const rSq = radius * radius;
    for (const proj of this.projectiles) {
      if (proj.owner !== "enemy" || !proj.alive) {
        continue;
      }
      const dx = proj.x - x;
      const dy = proj.y - y;
      if (dx * dx + dy * dy <= rSq) {
        proj.alive = false;
      }
    }
    if (!this.steppingProjectiles) {
      this.compactProjectiles();
    }
  }

  private stepDoorTransitions(events: SimEvent[]): void {
    const room = this.getCurrentRoom();
    if (room.locked || this.doorCooldownSec > 0) {
      return;
    }
    const p = this.player;
    const cx = room.width * 0.5;
    const cy = (WALL_MARGIN_TOP + (room.height - WALL_MARGIN_BOTTOM)) * 0.5;
    for (const door of room.doors) {
      let triggered: boolean;
      if (door.dir === "north") {
        triggered =
          Math.abs(p.x - cx) <= DOOR_TRIGGER_HALF_WIDTH &&
          p.y <= WALL_MARGIN_TOP + DOOR_TRIGGER_DEPTH;
      } else if (door.dir === "south") {
        triggered =
          Math.abs(p.x - cx) <= DOOR_TRIGGER_HALF_WIDTH &&
          p.y >= room.height - WALL_MARGIN_BOTTOM - DOOR_TRIGGER_DEPTH;
      } else if (door.dir === "west") {
        triggered =
          Math.abs(p.y - cy) <= DOOR_TRIGGER_HALF_WIDTH &&
          p.x <= WALL_MARGIN_X + DOOR_TRIGGER_DEPTH;
      } else {
        triggered =
          Math.abs(p.y - cy) <= DOOR_TRIGGER_HALF_WIDTH &&
          p.x >= room.width - WALL_MARGIN_X - DOOR_TRIGGER_DEPTH;
      }

      if (triggered) {
        this.enterRoom(door.targetRoomId, oppositeDirection(door.dir), events);
        return;
      }
    }
  }

  private enterRoom(targetRoomId: number, enteredDoorDir: Direction, events: SimEvent[]): void {
    const target = this.floor.rooms[targetRoomId];
    if (!target) {
      return;
    }
    this.currentRoomId = target.id;
    target.visited = true;
    this.clearRoomTransients();

    const spawn = getRoomSpawnAfterDoor(target, enteredDoorDir);
    this.player.x = spawn.x;
    this.player.y = spawn.y;
    this.player.safeX = spawn.x;
    this.player.safeY = spawn.y;
    this.player.isRolling = false;
    this.player.tableSliding = false;
    this.doorCooldownSec = DOOR_TRANSITION_COOLDOWN_SEC;
    this.repositionCompanionNearPlayer(target);
    this.roomRevision += 1;

    if (target.kind === "combat" && !target.cleared) {
      this.spawnCombatEnemies(target);
      events.push({ type: "room-lock" });
      this.roomRevision += 1;
    } else if (target.kind === "boss" && !target.cleared) {
      this.bossTookHit = false;
      this.bossDpsWindowDamage = 0;
      this.spawnChamberBoss(target);
      const intro = this.getChamberBossIntro();
      this.bossIntroKind = intro.kind;
      this.bossIntroTitle = intro.title;
      this.bossIntroSubtitle = intro.subtitle;
      this.bossIntroTimerSec = BOSS_INTRO_DURATION_SEC;
      this.phase = "boss-intro";
      events.push({ type: "room-lock" });
      events.push({ type: "boss-intro", title: intro.title, subtitle: intro.subtitle });
      this.roomRevision += 1;
    } else {
      this.onEnterNonCombatRoomHooks(target, events);
    }
  }

  private onEnterNonCombatRoomHooks(room: RoomData, events: SimEvent[]): void {
    if (room.kind === "shop" && !this.belloShopClosed) {
      this.belloSpeechText = "We aim to please!";
      this.belloSpeechTimerSec = 2.6;
      events.push({ type: "bello-speak", text: this.belloSpeechText, angry: false });
    }
    if (this.companion) {
      if (room.secretWall && !room.secretWall.opened) {
        this.companion.barkTimerSec = 1.4;
        events.push({
          type: "world-popup",
          text: "WOOF! (SECRET WALL?)",
          x: this.companion.x,
          y: this.companion.y - 20,
          colorHex: "#FDE047",
        });
      } else if (room.chests.some((c) => !c.opened && !c.broken)) {
        this.companion.barkTimerSec = 1.0;
      }
    }
  }

  private getChamberBossIntro(overrideKind?: BossKind): {
    readonly kind: BossKind;
    readonly title: string;
    readonly subtitle: string;
  } {
    const kind: BossKind =
      overrideKind ??
      (this.floor.chamber === 1
        ? "bullet-king"
        : this.floor.chamber === 2
          ? "trigger-smiley"
          : "gatling-gull");
    if (kind === "bullet-king") {
      return {
        kind: "bullet-king",
        title: BOSSES["bullet-king"].name,
        subtitle: BOSSES["bullet-king"].subtitle,
      };
    }
    if (kind === "trigger-smiley" || kind === "trigger-shades") {
      return {
        kind,
        title: "TRIGGER TWINS",
        subtitle: BOSSES["trigger-smiley"].subtitle,
      };
    }
    return {
      kind: "gatling-gull",
      title: BOSSES["gatling-gull"].name,
      subtitle: BOSSES["gatling-gull"].subtitle,
    };
  }

  private spawnCombatEnemies(room: RoomData): void {
    room.locked = true;
    room.enemiesSpawned = true;
    room.waveIndex = 1;
    room.waveCount = Math.max(2, room.waveCount);
    const wave1Count = 2 + this.floor.chamber;
    this.queueCombatWaveSigils(room, wave1Count);
  }

  private queueCombatWaveSigils(room: RoomData, count: number): void {
    const pool = CHAMBER_ENEMY_POOLS[this.floor.chamber];
    for (let i = 0; i < count; i += 1) {
      const kind = pool[Math.floor(this.rng() * pool.length)] ?? "bullet-kin";
      const def = ENEMIES[kind];
      const pos = this.findSafeEnemySpawn(room, def.radius);
      this.pushSummonSigil(kind, pos.x, pos.y);
    }
  }

  private stepSummonSigils(dt: number): void {
    if (this.summonSigils.length === 0) {
      return;
    }
    for (const sigil of this.summonSigils) {
      if (!sigil.alive) {
        continue;
      }
      sigil.timerSec += dt;
      if (sigil.timerSec >= sigil.durationSec) {
        sigil.alive = false;
        this.pushEnemy(this.createEnemyEntity(sigil.kind, false, sigil.x, sigil.y));
      }
    }
    this.compactSummonSigils();
  }

  private stepCombatWaves(): void {
    const room = this.getCurrentRoom();
    if (
      room.kind !== "combat" ||
      !room.locked ||
      !room.enemiesSpawned ||
      room.waveIndex >= room.waveCount ||
      this.summonSigils.length > 0
    ) {
      return;
    }
    let aliveCount = 0;
    for (const enemy of this.enemies) {
      if (enemy.alive) {
        aliveCount += 1;
      }
    }
    if (aliveCount <= 1) {
      room.waveIndex += 1;
      const wave2Count = 2 + this.floor.chamber;
      this.queueCombatWaveSigils(room, wave2Count);
    }
  }

  private spawnChamberBoss(room: RoomData): void {
    room.locked = true;
    room.enemiesSpawned = true;
    const cx = room.width * 0.5;
    const cy = room.height * 0.45;
    if (this.floor.chamber === 1) {
      // Bullet King index 0 + loyal passive Chancellor minion beside the throne
      this.pushEnemy(this.createEnemyEntity("bullet-king", true, cx, cy));
      const chancellor = this.createEnemyEntity("chancellor", false, cx + 68, cy + 16);
      chancellor.hostile = false;
      this.pushEnemy(chancellor);
    } else if (this.floor.chamber === 2) {
      this.pushEnemy(this.createEnemyEntity("trigger-smiley", true, cx - 110, cy));
      this.pushEnemy(this.createEnemyEntity("trigger-shades", true, cx + 110, cy));
    } else {
      this.pushEnemy(this.createEnemyEntity("gatling-gull", true, cx, cy));
    }
  }

  private findSafeEnemySpawn(
    room: RoomData,
    radius: number,
  ): { readonly x: number; readonly y: number } {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const x = WALL_MARGIN_X + 56 + this.rng() * (room.width - (WALL_MARGIN_X + 56) * 2);
      const y =
        WALL_MARGIN_TOP +
        48 +
        this.rng() * (room.height - WALL_MARGIN_TOP - WALL_MARGIN_BOTTOM - 96);
      if (Math.hypot(x - this.player.x, y - this.player.y) < 170) {
        continue;
      }
      if (!isCircleClearOfRoomObstacles(room, x, y, radius + 8)) {
        continue;
      }
      let hitsTable = false;
      for (const table of room.tables) {
        if (!table.broken && circleIntersectsBox(x, y, radius + 6, table.box)) {
          hitsTable = true;
          break;
        }
      }
      if (!hitsTable) {
        return { x, y };
      }
    }
    return clampToRoomInterior(room, room.width * 0.5, room.height * 0.5, radius);
  }

  private createEnemyEntity(
    kind: EnemyKind | BossKind,
    isBoss: boolean,
    x: number,
    y: number,
  ): EnemyState {
    if (isBoss) {
      const def = BOSSES[kind as BossKind];
      return {
        id: this.allocId(),
        kind,
        isBoss: true,
        x,
        y,
        vx: 0,
        vy: 0,
        radius: def.radius,
        hp: def.maxHp,
        maxHp: def.maxHp,
        facingX: -1,
        aimAngle: Math.PI,
        stateTimer: 0,
        attackCooldown: 0.75,
        attackIndex: 0,
        telegraphSec: 0,
        telegraphDurationSec: 0,
        chargeDirX: 0,
        chargeDirY: 0,
        dodgeRollSec: 0,
        dodgeDirX: 0,
        dodgeDirY: 0,
        burnSec: 0,
        poisonSec: 0,
        hostile: true,
        hitFlashSec: 0,
        stunSec: 0,
        enraged: false,
        alive: true,
        animTime: 0,
      };
    }
    const def = ENEMIES[kind as EnemyKind];
    const hpScale = 1 + (this.floor.chamber - 1) * 0.15;
    const maxHp = Math.round(def.maxHp * hpScale);
    return {
      id: this.allocId(),
      kind,
      isBoss: false,
      x,
      y,
      vx: 0,
      vy: 0,
      radius: def.radius,
      hp: maxHp,
      maxHp,
      facingX: -1,
      aimAngle: Math.PI,
      stateTimer: this.rng() * 2,
      attackCooldown: 0.5 + this.rng() * def.attackCooldown * 0.55,
      attackIndex: 0,
      telegraphSec: 0,
      telegraphDurationSec: 0,
      chargeDirX: 0,
      chargeDirY: 0,
      dodgeRollSec: 0,
      dodgeDirX: 0,
      dodgeDirY: 0,
      burnSec: 0,
      poisonSec: 0,
      hostile: true,
      hitFlashSec: 0,
      stunSec: 0,
      enraged: false,
      alive: true,
      animTime: this.rng() * 1.5,
    };
  }

  private stepCompanion(dt: number): void {
    const dog = this.companion;
    if (!dog) {
      return;
    }
    const p = this.player;
    const room = this.getCurrentRoom();
    dog.barkTimerSec = Math.max(0, dog.barkTimerSec - dt);
    if (dog.barkTimerSec <= 0) {
      dog.digging = false;
    }
    const targetX = p.x - p.facingX * 30;
    const targetY = p.y + 14;
    const dx = targetX - dog.x;
    const dy = targetY - dog.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 14 && !dog.digging) {
      const speed = Math.min(220, dist * 4.5);
      dog.x += (dx / dist) * speed * dt;
      dog.y += (dy / dist) * speed * dt;
      dog.facingX = dx < -1 ? -1 : dx > 1 ? 1 : dog.facingX;
      dog.animTime += dt;
      clampPosToRoomInPlace(dog, room, 10);
    }
  }

  private stepEnemies(dt: number, events: SimEvent[]): void {
    const room = this.getCurrentRoom();
    const p = this.player;
    const enemyCount = this.enemies.length;

    for (let i = 0; i < enemyCount; i += 1) {
      const enemy = this.enemies[i];
      if (!enemy || !enemy.alive) {
        continue;
      }
      enemy.animTime += dt;
      enemy.hitFlashSec = Math.max(0, enemy.hitFlashSec - dt);

      // Burn & Poison DoT ticks
      if (enemy.burnSec > 0) {
        enemy.burnSec = Math.max(0, enemy.burnSec - dt);
        enemy.hp -= ENEMY_BURN_DPS * dt;
        if (enemy.hp <= 0) {
          this.killEnemy(enemy, events);
          continue;
        }
      }
      if (enemy.poisonSec > 0) {
        enemy.poisonSec = Math.max(0, enemy.poisonSec - dt);
        enemy.hp -= ENEMY_POISON_DPS * dt;
        if (enemy.hp <= 0) {
          this.killEnemy(enemy, events);
          continue;
        }
      }

      if (enemy.stunSec > 0) {
        enemy.stunSec = Math.max(0, enemy.stunSec - dt);
        continue;
      }

      const dx = p.x - enemy.x;
      const dy = p.y - enemy.y;
      const dist = Math.hypot(dx, dy) || 1;
      enemy.aimAngle = Math.atan2(dy, dx);
      enemy.facingX = dx < 0 ? -1 : 1;
      enemy.stateTimer += dt;

      if (enemy.isBoss) {
        this.stepBossBehavior(enemy, dt, dx, dy, dist, room, events);
      } else {
        this.stepRegularEnemyBehavior(enemy, dt, dx, dy, dist, room, events);
      }

      // Contact damage check using post-movement distance (passive Chancellor does NOT deal contact damage)
      if (enemy.hostile && !this.isPlayerAirborne() && p.leadSkinSec <= 0) {
        const contactDx = p.x - enemy.x;
        const contactDy = p.y - enemy.y;
        const contactR = enemy.radius + PLAYER_RADIUS - 2;
        if (contactDx * contactDx + contactDy * contactDy < contactR * contactR) {
          const killerName = enemy.isBoss
            ? BOSSES[enemy.kind as BossKind].name
            : ENEMIES[enemy.kind as EnemyKind].name;
          this.damagePlayer(killerName, events, PLAYER_HIT_INVULN_SEC);
          if (this.phase !== "playing") {
            return;
          }
        }
      }
    }
  }

  private stepRegularEnemyBehavior(
    enemy: EnemyState,
    dt: number,
    dx: number,
    dy: number,
    dist: number,
    room: RoomData,
    events: SimEvent[],
  ): void {
    const kind = enemy.kind as EnemyKind;
    const def = ENEMIES[kind];

    // Passive Chancellor orbits nervously near Bullet King until provoked
    if (kind === "chancellor" && !enemy.hostile) {
      let king: EnemyState | undefined;
      for (let i = 0; i < this.enemies.length; i += 1) {
        const cand = this.enemies[i];
        if (cand && cand.alive && cand.kind === "bullet-king") {
          king = cand;
          break;
        }
      }
      if (king) {
        const orbitAngle = enemy.stateTimer * 1.4;
        const tx = king.x + Math.cos(orbitAngle) * 66;
        const ty = king.y + Math.sin(orbitAngle) * 52;
        const cdx = tx - enemy.x;
        const cdy = ty - enemy.y;
        const cdist = Math.hypot(cdx, cdy) || 1;
        enemy.vx = (cdx / cdist) * (def.speed * 0.65);
        enemy.vy = (cdy / cdist) * (def.speed * 0.65);
        this.moveEntityWithObstacles(enemy, enemy.radius, enemy.vx * dt, enemy.vy * dt, room, true);
      }
      return;
    }

    // Gun Cultist active dodge roll
    if (kind === "gun-cultist") {
      if (enemy.dodgeRollSec > 0) {
        enemy.dodgeRollSec = Math.max(0, enemy.dodgeRollSec - dt);
        enemy.vx = enemy.dodgeDirX * 260;
        enemy.vy = enemy.dodgeDirY * 260;
        this.moveEntityWithObstacles(enemy, enemy.radius, enemy.vx * dt, enemy.vy * dt, room, true);
        return;
      }
      // Reactively dodge incoming player projectiles
      if (enemy.stateTimer > 0.9) {
        for (const proj of this.projectiles) {
          if (!proj.alive || proj.owner !== "player") {
            continue;
          }
          const pdx = enemy.x - proj.x;
          const pdy = enemy.y - proj.y;
          const pdSq = pdx * pdx + pdy * pdy;
          if (pdSq < 78 * 78 && pdx * proj.vx + pdy * proj.vy > 0) {
            const pSpeed = Math.hypot(proj.vx, proj.vy) || 1;
            const perpSign = this.rng() < 0.5 ? 1 : -1;
            enemy.dodgeDirX = (-proj.vy / pSpeed) * perpSign;
            enemy.dodgeDirY = (proj.vx / pSpeed) * perpSign;
            enemy.dodgeRollSec = 0.36;
            enemy.stateTimer = 0;
            return;
          }
        }
      }
    }

    // Bullat kamikaze charge execution (re-uses dodgeRollSec as active charge dash timer)
    if (kind === "bullet-bat" && enemy.dodgeRollSec > 0) {
      enemy.dodgeRollSec = Math.max(0, enemy.dodgeRollSec - dt);
      const chargeSpeed = def.speed * 2.4;
      enemy.vx = enemy.chargeDirX * chargeSpeed;
      enemy.vy = enemy.chargeDirY * chargeSpeed;
      this.moveEntityWithObstacles(enemy, enemy.radius, enemy.vx * dt, enemy.vy * dt, room, false);
      return;
    }

    // Standard movement (slows slightly during telegraph windup for readable silhouette)
    const moveScale = enemy.telegraphSec > 0 ? 0.35 : 1.0;
    const nx = dx / dist;
    const ny = dy / dist;
    const strafe = Math.sin(enemy.stateTimer * 2.1 + enemy.id) * 0.55;
    let moveX = -ny * strafe;
    let moveY = nx * strafe;
    if (dist > def.preferredRange + 24) {
      moveX += nx;
      moveY += ny;
    } else if (dist < def.preferredRange - 36) {
      moveX -= nx * 0.7;
      moveY -= ny * 0.7;
    }
    const mag = Math.hypot(moveX, moveY) || 1;
    enemy.vx = (moveX / mag) * def.speed * moveScale;
    enemy.vy = (moveY / mag) * def.speed * moveScale;
    this.moveEntityWithObstacles(
      enemy,
      enemy.radius,
      enemy.vx * dt,
      enemy.vy * dt,
      room,
      !this.enemyFlies(enemy),
    );

    // Telegraph & Attack state machine
    if (enemy.telegraphSec > 0) {
      enemy.telegraphSec -= dt;
      if (enemy.telegraphSec <= 0) {
        enemy.telegraphSec = 0;
        enemy.telegraphDurationSec = 0;
        enemy.attackCooldown = def.attackCooldown * (0.85 + this.rng() * 0.3);
        this.fireEnemyPattern(enemy, kind, room, events);
      }
      return;
    }

    enemy.attackCooldown -= dt;
    if (enemy.attackCooldown <= 0) {
      const dur = getTelegraphDuration(kind, false);
      enemy.telegraphSec = dur;
      enemy.telegraphDurationSec = dur;
      enemy.chargeDirX = nx;
      enemy.chargeDirY = ny;
    }
  }

  private fireEnemyPattern(
    enemy: EnemyState,
    kind: EnemyKind,
    room: RoomData,
    events: SimEvent[],
  ): void {
    const angle = enemy.aimAngle;
    switch (kind) {
      case "bullet-kin":
        this.spawnEnemyBullet(enemy.x, enemy.y, angle, 240, 6, "enemy-red");
        break;
      case "red-shotgun":
        this.spawnEnemySpread(enemy.x, enemy.y, angle, 5, 0.52, 225, 6, "enemy-red");
        break;
      case "blue-shotgun":
        this.spawnEnemySpread(enemy.x, enemy.y, angle, 6, 0.64, 215, 6, "enemy-orange");
        break;
      case "bullet-bat":
        // Sparkle-charged kamikaze lunge + twin wing shots
        enemy.dodgeRollSec = 0.42;
        this.spawnEnemySpread(enemy.x, enemy.y, angle, 2, 0.24, 275, 5.5, "enemy-red");
        break;
      case "bookllet": {
        // Wall-checked 5-bullet letter/plus formation so shots never spawn inside walls or pillars
        for (const [ox, oy] of BOOKLLET_OFFSETS) {
          const bx = enemy.x + ox;
          const by = enemy.y + oy;
          if (isCircleClearOfRoomObstacles(room, bx, by, 6)) {
            this.spawnEnemyBullet(bx, by, angle, 230, 6, "enemy-magenta");
          } else {
            const safe = clampToRoomInterior(room, enemy.x, enemy.y, 6);
            this.spawnEnemyBullet(safe.x, safe.y, angle, 230, 6, "enemy-magenta");
          }
        }
        break;
      }
      case "blobulon":
        this.spawnEnemySpread(enemy.x, enemy.y, angle, 3, 0.48, 185, 6.5, "enemy-orange");
        break;
      case "mini-blobulon":
        this.spawnEnemyBullet(enemy.x, enemy.y, angle, 195, 5.5, "enemy-orange");
        break;
      case "gun-nut":
        // Authentic 15-bullet 90-degree (PI/2) crescent sword wave: 9 outer + 6 inner staggered
        this.spawnEnemySpread(enemy.x, enemy.y, angle, 9, Math.PI * 0.5, 220, 6.5, "enemy-orange");
        this.spawnEnemySpread(enemy.x, enemy.y, angle, 6, Math.PI * 0.36, 190, 6, "enemy-red");
        break;
      case "gun-cultist":
        this.spawnEnemyBullet(enemy.x, enemy.y, angle - 0.08, 285, 6, "enemy-magenta");
        this.spawnEnemyBullet(enemy.x, enemy.y, angle, 305, 6, "enemy-magenta");
        this.spawnEnemyBullet(enemy.x, enemy.y, angle + 0.08, 285, 6, "enemy-magenta");
        break;
      case "chancellor":
        this.spawnEnemySpread(enemy.x, enemy.y, angle, 3, 0.35, 250, 6, "enemy-orange");
        break;
    }
    events.push({ type: "enemy-fire", x: enemy.x, y: enemy.y, aimAngle: angle });
  }

  private stepBossBehavior(
    boss: EnemyState,
    dt: number,
    dx: number,
    dy: number,
    dist: number,
    room: RoomData,
    events: SimEvent[],
  ): void {
    const kind = boss.kind as BossKind;
    const def = BOSSES[kind];
    const rageMult = boss.enraged ? 1.32 : 1.0;

    // Gentle pursuit + orbit so bosses stay centered & readable
    const nx = dx / dist;
    const ny = dy / dist;
    const orbit = Math.sin(boss.stateTimer * 1.3 + boss.id) * 0.65;
    const moveScale = boss.telegraphSec > 0 ? 0.45 : 1.0;
    const moveX = (dist > 180 ? nx : -nx * 0.3) - ny * orbit;
    const moveY = (dist > 180 ? ny : -ny * 0.3) + nx * orbit;
    const mag = Math.hypot(moveX, moveY) || 1;
    boss.vx = (moveX / mag) * def.speed * rageMult * moveScale;
    boss.vy = (moveY / mag) * def.speed * rageMult * moveScale;
    this.moveEntityWithObstacles(boss, boss.radius, boss.vx * dt, boss.vy * dt, room, true);

    if (boss.telegraphSec > 0) {
      boss.telegraphSec -= dt;
      if (boss.telegraphSec <= 0) {
        boss.telegraphSec = 0;
        boss.telegraphDurationSec = 0;
        const pattern = boss.attackIndex;
        boss.attackIndex += 1;
        boss.attackCooldown = (def.attackCooldown / rageMult) * (0.9 + this.rng() * 0.2);
        this.fireBossPattern(boss, kind, pattern, room, events);
      }
      return;
    }

    boss.attackCooldown -= dt;
    if (boss.attackCooldown <= 0) {
      const dur = getTelegraphDuration(kind, true);
      boss.telegraphSec = dur;
      boss.telegraphDurationSec = dur;
    }
  }

  private fireBossPattern(
    boss: EnemyState,
    kind: BossKind,
    pattern: number,
    room: RoomData,
    events: SimEvent[],
  ): void {
    if (kind === "bullet-king") {
      switch (pattern % 4) {
        case 0: {
          // Rotating 12-bullet spiral ring
          const offset = boss.stateTimer * 1.4;
          this.spawnEnemyRing(boss.x, boss.y, 12, offset, 210, 6.5, "enemy-red");
          break;
        }
        case 1: {
          // Expanding solid 20-bullet dodge-roll ring
          this.spawnEnemyRing(boss.x, boss.y, 20, boss.aimAngle, 185, 6.5, "enemy-orange");
          break;
        }
        case 2: {
          // Giant splitting orb
          this.pushProjectile({
            id: this.allocId(),
            owner: "enemy",
            x: boss.x,
            y: boss.y,
            vx: Math.cos(boss.aimAngle) * 165,
            vy: Math.sin(boss.aimAngle) * 165,
            radius: 13,
            damage: 1,
            knockback: 0,
            visual: "enemy-large",
            pierceLeft: 0,
            bouncesLeft: 0,
            homingStrength: 0,
            explosiveRadius: 0,
            splitOnImpact: false,
            splitIntoEnemyRing: true,
            ageSec: 0,
            maxAgeSec: 1.45,
            alive: true,
          });
          break;
        }
        default: {
          // Fire flask puddle near player + 6-bullet spread
          const flaskPos = clampToRoomInterior(room, this.player.x, this.player.y, 32);
          this.pushHazard(
            {
              id: this.allocId(),
              kind: "fire",
              x: flaskPos.x,
              y: flaskPos.y,
              radius: 36,
              timerSec: 0,
              durationSec: 4.5,
              alive: true,
            },
            "Bullet King's Fire",
          );
          this.spawnEnemySpread(boss.x, boss.y, boss.aimAngle, 6, 0.72, 225, 6, "enemy-red");
          break;
        }
      }
      events.push({ type: "enemy-fire", x: boss.x, y: boss.y, aimAngle: boss.aimAngle });
      return;
    }

    if (kind === "trigger-smiley") {
      if (pattern % 3 === 2) {
        // Summon Bullet Kin reinforcements via summoning sigil
        const nonBossCount = this.countAliveNonBossEnemies();
        if (nonBossCount + this.summonSigils.length < 3) {
          const spawnPos = this.findSafeEnemySpawn(room, ENEMIES["bullet-kin"].radius);
          this.pushSummonSigil("bullet-kin", spawnPos.x, spawnPos.y);
        }
        this.spawnEnemySpread(
          boss.x,
          boss.y,
          boss.aimAngle,
          boss.enraged ? 7 : 5,
          0.55,
          boss.enraged ? 275 : 240,
          6,
          "enemy-red",
        );
      } else if (pattern % 2 === 0) {
        this.spawnEnemySpread(
          boss.x,
          boss.y,
          boss.aimAngle,
          boss.enraged ? 7 : 5,
          0.55,
          boss.enraged ? 275 : 240,
          6,
          "enemy-red",
        );
      } else {
        this.spawnEnemyRing(
          boss.x,
          boss.y,
          boss.enraged ? 16 : 12,
          boss.aimAngle,
          215,
          6,
          "enemy-orange",
        );
      }
      events.push({ type: "enemy-fire", x: boss.x, y: boss.y, aimAngle: boss.aimAngle });
      return;
    }

    if (kind === "trigger-shades") {
      if (pattern % 3 === 2) {
        const nonBossCount = this.countAliveNonBossEnemies();
        if (nonBossCount + this.summonSigils.length < 3) {
          const spawnPos = this.findSafeEnemySpawn(room, ENEMIES["bullet-kin"].radius);
          this.pushSummonSigil("bullet-kin", spawnPos.x, spawnPos.y);
        }
        this.spawnEnemySpread(boss.x, boss.y, boss.aimAngle, 4, 0.35, 270, 6, "enemy-magenta");
      } else if (pattern % 2 === 0) {
        this.spawnEnemySpread(
          boss.x,
          boss.y,
          boss.aimAngle,
          boss.enraged ? 9 : 6,
          0.85,
          boss.enraged ? 255 : 220,
          6.5,
          "enemy-orange",
        );
      } else {
        this.spawnEnemySpread(boss.x, boss.y, boss.aimAngle, 4, 0.35, 270, 6, "enemy-magenta");
      }
      events.push({ type: "enemy-fire", x: boss.x, y: boss.y, aimAngle: boss.aimAngle });
      return;
    }

    // Gatling Gull
    switch (pattern % 3) {
      case 0: {
        // Minigun rapid spread cone
        this.spawnEnemySpread(boss.x, boss.y, boss.aimAngle, 9, 0.68, 255, 6, "enemy-red");
        break;
      }
      case 1: {
        // 4 red-crosshair missile targets around player
        for (let i = 0; i < 4; i += 1) {
          const offsetAngle = (i / 4) * Math.PI * 2 + this.rng() * 0.6;
          const distOffset = i === 0 ? 18 : 68 + this.rng() * 64;
          const pos = clampToRoomInterior(
            room,
            this.player.x + Math.cos(offsetAngle) * distOffset,
            this.player.y + Math.sin(offsetAngle) * distOffset,
            34,
          );
          this.pushHazard({
            id: this.allocId(),
            kind: "missile-target",
            x: pos.x,
            y: pos.y,
            radius: 38,
            timerSec: 0,
            durationSec: 1.05,
            alive: true,
          });
        }
        break;
      }
      default: {
        // Leaping slam toward player clearing pillars + 14-bullet cross wave
        const leapDist = Math.min(
          140,
          Math.max(0, Math.hypot(this.player.x - boss.x, this.player.y - boss.y) - 96),
        );
        const leapTarget = clampToRoomInterior(
          room,
          boss.x + Math.cos(boss.aimAngle) * leapDist,
          boss.y + Math.sin(boss.aimAngle) * leapDist,
          boss.radius,
        );
        boss.x = leapTarget.x;
        boss.y = leapTarget.y;
        this.moveEntityWithObstacles(boss, boss.radius, 0, 0, room, true);
        this.screenShake = Math.max(this.screenShake, 7);
        this.spawnEnemyRing(boss.x, boss.y, 14, boss.aimAngle, 215, 6.5, "enemy-magenta");
        this.spawnEnemySpread(boss.x, boss.y, boss.aimAngle, 5, 0.45, 265, 6, "enemy-red");
        break;
      }
    }
    events.push({ type: "enemy-fire", x: boss.x, y: boss.y, aimAngle: boss.aimAngle });
  }

  private spawnEnemyBullet(
    x: number,
    y: number,
    angle: number,
    speed: number,
    radius: number,
    visual: "enemy-red" | "enemy-orange" | "enemy-magenta" | "enemy-large",
  ): void {
    this.pushProjectile({
      id: this.allocId(),
      owner: "enemy",
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius,
      damage: 1,
      knockback: 0,
      visual,
      pierceLeft: 0,
      bouncesLeft: 0,
      homingStrength: 0,
      explosiveRadius: 0,
      splitOnImpact: false,
      ageSec: 0,
      maxAgeSec: 4.5,
      alive: true,
    });
  }

  private spawnEnemySpread(
    x: number,
    y: number,
    centerAngle: number,
    count: number,
    arcRad: number,
    speed: number,
    radius: number,
    visual: "enemy-red" | "enemy-orange" | "enemy-magenta",
  ): void {
    for (let i = 0; i < count; i += 1) {
      const t = count > 1 ? i / (count - 1) - 0.5 : 0;
      this.spawnEnemyBullet(x, y, centerAngle + t * arcRad, speed, radius, visual);
    }
  }

  private spawnEnemyRing(
    x: number,
    y: number,
    count: number,
    offsetRad: number,
    speed: number,
    radius: number,
    visual: "enemy-red" | "enemy-orange" | "enemy-magenta",
  ): void {
    for (let i = 0; i < count; i += 1) {
      const a = offsetRad + (i / count) * Math.PI * 2;
      this.spawnEnemyBullet(x, y, a, speed, radius, visual);
    }
  }

  private stepProjectiles(dt: number, events: SimEvent[]): void {
    const room = this.getCurrentRoom();
    const p = this.player;
    const playerAirborne = this.isPlayerAirborne();
    const projCount = this.projectiles.length;

    this.steppingProjectiles = true;
    try {
      for (let i = 0; i < projCount; i += 1) {
        const proj = this.projectiles[i];
        if (!proj || !proj.alive) {
          continue;
        }

        proj.ageSec += dt;
        if (proj.ageSec >= proj.maxAgeSec) {
          if (proj.splitIntoEnemyRing) {
            this.spawnEnemyRing(proj.x, proj.y, 10, 0, 210, 6, "enemy-red");
          }
          proj.alive = false;
          continue;
        }

        // Homing steering for player homing guns (Scrambler)
        if (proj.owner === "player" && proj.homingStrength > 0) {
          this.applyHoming(proj, dt);
        }

        const prevX = proj.x;
        const prevY = proj.y;
        proj.x += proj.vx * dt;
        proj.y += proj.vy * dt;

        // Wall collision (with bounce support & secret wall cracking)
        const hitLeft = proj.x - proj.radius < WALL_MARGIN_X;
        const hitRight = proj.x + proj.radius > room.width - WALL_MARGIN_X;
        const hitTop = proj.y - proj.radius < WALL_MARGIN_TOP;
        const hitBottom = proj.y + proj.radius > room.height - WALL_MARGIN_BOTTOM;
        if (hitLeft || hitRight || hitTop || hitBottom) {
          // Player bullets hitting near an unrevealed secret wall crack & reveal it!
          if (proj.owner === "player" && room.secretWall && !room.secretWall.opened) {
            const wall = room.secretWall;
            const dWall = Math.hypot(proj.x - wall.x, proj.y - wall.y);
            if (dWall <= 54) {
              wall.hp = Math.max(0, wall.hp - proj.damage);
              if (!wall.revealed) {
                wall.revealed = true;
                this.roomRevision += 1;
                events.push({
                  type: "world-popup",
                  text: "CRACKED WALL!",
                  x: wall.x,
                  y: wall.y,
                  colorHex: "#FDE047",
                });
              }
            }
          }

          if (proj.bouncesLeft > 0) {
            proj.bouncesLeft -= 1;
            if (hitLeft) {
              proj.vx = Math.abs(proj.vx);
              proj.x = WALL_MARGIN_X + proj.radius;
            } else if (hitRight) {
              proj.vx = -Math.abs(proj.vx);
              proj.x = room.width - WALL_MARGIN_X - proj.radius;
            }
            if (hitTop) {
              proj.vy = Math.abs(proj.vy);
              proj.y = WALL_MARGIN_TOP + proj.radius;
            } else if (hitBottom) {
              proj.vy = -Math.abs(proj.vy);
              proj.y = room.height - WALL_MARGIN_BOTTOM - proj.radius;
            }
            events.push({ type: "bullet-ricochet", x: proj.x, y: proj.y });
          } else {
            this.onProjectileSurfaceImpact(proj, events);
            continue;
          }
        }

        // Pillar collision
        let hitPillar = false;
        for (const box of room.pillarBoxes) {
          if (circleIntersectsBox(proj.x, proj.y, proj.radius, box)) {
            hitPillar = true;
            if (proj.bouncesLeft > 0) {
              proj.bouncesLeft -= 1;
              const prevInX = prevX >= box.x && prevX <= box.x + box.w;
              if (prevInX) {
                proj.vy = -proj.vy;
              } else {
                proj.vx = -proj.vx;
              }
              proj.x = prevX;
              proj.y = prevY;
              hitPillar = false;
              events.push({ type: "bullet-ricochet", x: proj.x, y: proj.y });
            }
            break;
          }
        }
        if (hitPillar) {
          this.onProjectileSurfaceImpact(proj, events);
          continue;
        }

        if (proj.owner === "enemy") {
          // One-way directional flipped tables block enemy bullets arriving from front/flank
          let blockedByTable = false;
          for (const table of room.tables) {
            if (table.flipped && !table.broken) {
              if (circleIntersectsBox(proj.x, proj.y, proj.radius, table.box)) {
                const { nx, ny } = getDirectionNormal(table.flipDir);
                const dot = proj.vx * nx + proj.vy * ny;
                // Incoming from front or perpendicular -> blocked; strictly from behind -> passes over
                if (dot <= 0.001) {
                  table.hp -= TABLE_BULLET_DAMAGE;
                  proj.alive = false;
                  blockedByTable = true;
                  if (table.hp <= 0) {
                    this.breakTable(table, room, events);
                  }
                  break;
                }
              }
            }
          }
          if (blockedByTable) {
            continue;
          }

          // Player hit check (Lead Skin reflects enemy bullets back!)
          if (!playerAirborne) {
            const hitDist = proj.radius + PLAYER_RADIUS - 3;
            const dx = proj.x - p.x;
            const dy = proj.y - p.y;
            if (dx * dx + dy * dy <= hitDist * hitDist) {
              if (p.leadSkinSec > 0) {
                proj.alive = false;
                this.pushProjectile({
                  id: this.allocId(),
                  owner: "player",
                  x: proj.x,
                  y: proj.y,
                  vx: -proj.vx * 1.4,
                  vy: -proj.vy * 1.4,
                  radius: proj.radius,
                  damage: 14,
                  knockback: 90,
                  visual: "player-cyan",
                  pierceLeft: 0,
                  bouncesLeft: 1,
                  homingStrength: 0,
                  explosiveRadius: 0,
                  splitOnImpact: false,
                  ageSec: 0,
                  maxAgeSec: 2.0,
                  alive: true,
                });
                events.push({ type: "bullet-ricochet", x: proj.x, y: proj.y });
                continue;
              }
              proj.alive = false;
              this.damagePlayer("Gundead Crossfire", events, PLAYER_HIT_INVULN_SEC);
              if (this.phase !== "playing") {
                break;
              }
            }
          }
        } else {
          // Player bullets: pass OVER flipped tables from behind; blocked if fired from front into shield face
          let blockedByFrontTable = false;
          for (const table of room.tables) {
            if (table.flipped && !table.broken) {
              if (circleIntersectsBox(proj.x, proj.y, proj.radius, table.box)) {
                const { nx, ny } = getDirectionNormal(table.flipDir);
                const dot = proj.vx * nx + proj.vy * ny;
                const playerFrontSide = (p.x - table.x) * nx + (p.y - table.y) * ny > 0;
                if (dot < -0.001 && playerFrontSide) {
                  proj.alive = false;
                  blockedByFrontTable = true;
                  events.push({ type: "bullet-ricochet", x: proj.x, y: proj.y });
                  break;
                }
              }
            }
          }
          if (blockedByFrontTable) {
            continue;
          }

          // Hoist pierced-target lookup once per player projectile (0 Map.get when empty)
          let alreadyHit =
            this.piercedTargetIds.size > 0 ? this.piercedTargetIds.get(proj.id) : undefined;

          // Player bullets vs breakables
          let hitBreakable = false;
          for (const brk of room.breakables) {
            if (brk.broken) {
              continue;
            }
            const breakableKey = -brk.id;
            if (alreadyHit?.has(breakableKey)) {
              continue;
            }
            const r = proj.radius + BREAKABLE_RADIUS;
            const dx = proj.x - brk.x;
            const dy = proj.y - brk.y;
            if (dx * dx + dy * dy <= r * r) {
              brk.hp -= proj.damage;
              if (brk.hp <= 0) {
                this.breakBreakable(brk, room, events);
              }
              if (proj.pierceLeft > 0) {
                proj.pierceLeft -= 1;
                if (alreadyHit) {
                  alreadyHit.add(breakableKey);
                } else {
                  alreadyHit = new Set<number>([breakableKey]);
                  this.piercedTargetIds.set(proj.id, alreadyHit);
                }
              } else {
                this.onProjectileSurfaceImpact(proj, events);
                hitBreakable = true;
                break;
              }
            }
          }
          if (hitBreakable) {
            continue;
          }

          // Player bullets vs unopened chests (drops Junk + consolation half-heart & casings!)
          let hitChest = false;
          for (const chest of room.chests) {
            if (chest.opened || chest.broken) {
              continue;
            }
            const r = proj.radius + CHEST_RADIUS;
            const dx = proj.x - chest.x;
            const dy = proj.y - chest.y;
            if (dx * dx + dy * dy <= r * r) {
              chest.hp -= proj.damage;
              this.onProjectileSurfaceImpact(proj, events);
              hitChest = true;
              if (chest.hp <= 0) {
                chest.broken = true;
                this.pushRoomDecal(room, "splinters", chest.x, chest.y, 1.15);
                this.pushRoomPickup(room, {
                  id: this.allocId(),
                  kind: "junk",
                  x: chest.x,
                  y: chest.y + 6,
                  vx: 0,
                  vy: 0,
                  value: 1,
                  label: "Junk",
                  collected: false,
                  magnetized: false,
                  ageSec: 0,
                });
                this.pushRoomPickup(room, {
                  id: this.allocId(),
                  kind: "heart-half",
                  x: chest.x - 16,
                  y: chest.y + 20,
                  vx: 0,
                  vy: 0,
                  value: 1,
                  collected: false,
                  magnetized: false,
                  ageSec: 0,
                });
                this.pushRoomPickup(room, {
                  id: this.allocId(),
                  kind: "casing",
                  x: chest.x + 16,
                  y: chest.y + 20,
                  vx: 0,
                  vy: 0,
                  value: 4,
                  collected: false,
                  magnetized: room.cleared,
                  ageSec: 0,
                });
                events.push({ type: "table-break", x: chest.x, y: chest.y });
              }
              break;
            }
          }
          if (hitChest) {
            continue;
          }

          // Player bullets vs enemies (snapshot length so split spawns aren't hit on birth frame)
          const enemyCount = this.enemies.length;
          for (let ei = 0; ei < enemyCount; ei += 1) {
            const enemy = this.enemies[ei];
            if (!enemy || !enemy.alive) {
              continue;
            }
            // Gun Cultist has brief i-frames during the airborne first half of dodge roll
            if (enemy.kind === "gun-cultist" && enemy.dodgeRollSec > 0.16) {
              continue;
            }
            if (alreadyHit?.has(enemy.id)) {
              continue;
            }
            const r = proj.radius + enemy.radius;
            const dx = proj.x - enemy.x;
            const dy = proj.y - enemy.y;
            if (dx * dx + dy * dy <= r * r) {
              const survived = this.damageEnemy(
                enemy,
                proj.damage,
                proj.vx,
                proj.vy,
                events,
                proj.knockback,
              );
              // Hexagun arcane polymorph/hex feel on non-boss enemies (including final 3rd target!)
              if (
                survived &&
                proj.canHex === true &&
                !enemy.isBoss &&
                enemy.hp <= enemy.maxHp * 0.45
              ) {
                enemy.stunSec = Math.max(enemy.stunSec, 0.85);
                enemy.hp = Math.min(enemy.hp, 6);
                events.push({
                  type: "world-popup",
                  text: "HEXED!",
                  x: enemy.x,
                  y: enemy.y - 20,
                  colorHex: "#E879F9",
                });
              }
              if (proj.explosiveRadius > 0) {
                this.triggerExplosion(
                  proj.x,
                  proj.y,
                  proj.explosiveRadius,
                  proj.damage * 0.75,
                  events,
                  enemyCount,
                );
              }
              if (proj.splitOnImpact) {
                this.spawnScramblerSeekers(proj.x, proj.y);
              }
              if (proj.pierceLeft > 0) {
                proj.pierceLeft -= 1;
                if (alreadyHit) {
                  alreadyHit.add(enemy.id);
                } else {
                  alreadyHit = new Set<number>([enemy.id]);
                  this.piercedTargetIds.set(proj.id, alreadyHit);
                }
              } else {
                proj.alive = false;
                break;
              }
            }
          }
        }
      }
    } finally {
      this.steppingProjectiles = false;
      this.compactProjectiles();
    }
  }

  private applyHoming(proj: ProjectileState, dt: number): void {
    let target: EnemyState | null = null;
    let bestDistSq = 340 * 340;
    for (const enemy of this.enemies) {
      if (!enemy.alive) {
        continue;
      }
      const dx = enemy.x - proj.x;
      const dy = enemy.y - proj.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        target = enemy;
      }
    }
    if (!target) {
      return;
    }
    const speed = Math.hypot(proj.vx, proj.vy) || 1;
    const currentAngle = Math.atan2(proj.vy, proj.vx);
    const desiredAngle = Math.atan2(target.y - proj.y, target.x - proj.x);
    let diff = desiredAngle - currentAngle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const maxTurn = proj.homingStrength * dt;
    const nextAngle = currentAngle + Math.max(-maxTurn, Math.min(maxTurn, diff));
    proj.vx = Math.cos(nextAngle) * speed;
    proj.vy = Math.sin(nextAngle) * speed;
  }

  private onProjectileSurfaceImpact(proj: ProjectileState, events: SimEvent[]): void {
    proj.alive = false;
    if (proj.owner === "player") {
      if (proj.explosiveRadius > 0) {
        this.triggerExplosion(proj.x, proj.y, proj.explosiveRadius, proj.damage * 0.75, events);
      }
      if (proj.splitOnImpact) {
        this.spawnScramblerSeekers(proj.x, proj.y);
      }
    } else if (proj.splitIntoEnemyRing) {
      this.spawnEnemyRing(proj.x, proj.y, 10, 0, 210, 6, "enemy-red");
    }
  }

  private triggerExplosion(
    x: number,
    y: number,
    radius: number,
    splashDamage: number,
    events: SimEvent[],
    maxEnemyCount = this.enemies.length,
  ): void {
    const room = this.getCurrentRoom();
    this.clearEnemyBulletsInRadius(x, y, radius);
    this.pushRoomDecal(room, "scorch", x, y, Math.max(0.8, radius / 80));

    const rSq = radius * radius;
    const enemyCount = Math.min(maxEnemyCount, this.enemies.length);
    for (let i = 0; i < enemyCount; i += 1) {
      const enemy = this.enemies[i];
      if (!enemy || !enemy.alive) {
        continue;
      }
      const dx = enemy.x - x;
      const dy = enemy.y - y;
      if (dx * dx + dy * dy <= rSq) {
        this.damageEnemy(enemy, splashDamage, dx, dy, events, 180);
      }
    }

    // Chain-detonate nearby breakables (explosive barrel chain reactions!)
    for (const brk of room.breakables) {
      if (brk.broken) {
        continue;
      }
      const dx = brk.x - x;
      const dy = brk.y - y;
      if (dx * dx + dy * dy <= rSq) {
        this.breakBreakable(brk, room, events);
      }
    }

    // Explosions open Secret Walls within blast radius!
    if (room.secretWall && !room.secretWall.opened) {
      const dx = room.secretWall.x - x;
      const dy = room.secretWall.y - y;
      if (dx * dx + dy * dy <= (radius + 48) ** 2) {
        this.openSecretWall(room, events);
      }
    }

    this.screenShake = Math.max(this.screenShake, 10);
    this.hitstopSec = Math.max(this.hitstopSec, 0.035);
    events.push({ type: "explosion", x, y, radius });
  }

  private spawnScramblerSeekers(x: number, y: number): void {
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * Math.PI * 2 + this.rng() * 0.5;
      this.pushProjectile({
        id: this.allocId(),
        owner: "player",
        x,
        y,
        vx: Math.cos(a) * 320,
        vy: Math.sin(a) * 320,
        radius: 4.5,
        damage: 7,
        knockback: 45,
        visual: "player-magenta",
        pierceLeft: 0,
        bouncesLeft: 1,
        homingStrength: 7.5,
        explosiveRadius: 0,
        splitOnImpact: false,
        ageSec: 0,
        maxAgeSec: 1.5,
        alive: true,
      });
    }
  }

  private damageEnemy(
    enemy: EnemyState,
    amount: number,
    dirX: number,
    dirY: number,
    events: SimEvent[],
    knockback = 75,
  ): boolean {
    if (!enemy.alive) {
      return false;
    }

    // Provoke passive Chancellor if shot
    if (enemy.kind === "chancellor" && !enemy.hostile) {
      enemy.hostile = true;
      events.push({
        type: "world-popup",
        text: "CHANCELLOR PROVOKED!",
        x: enemy.x,
        y: enemy.y - 22,
        colorHex: "#FACC15",
      });
    }

    // Boss DPS Cap (soft-scales excess sustained damage over rolling 1s window)
    let appliedDamage = amount;
    if (enemy.isBoss) {
      const cap = BOSS_DPS_CAP_BY_CHAMBER[this.floor.chamber];
      const remainingFull = Math.max(0, cap - this.bossDpsWindowDamage);
      if (amount > remainingFull) {
        appliedDamage = remainingFull + (amount - remainingFull) * 0.35;
      }
      this.bossDpsWindowDamage = Math.min(cap * 2.5, this.bossDpsWindowDamage + appliedDamage);
    }

    enemy.hp -= appliedDamage;
    enemy.hitFlashSec = 0.085;

    // Damage-based Active Item recharge
    for (const activeSlot of this.player.activeItems) {
      if (!activeSlot.singleUse && !activeSlot.consumed && activeSlot.chargeMax > 0) {
        activeSlot.chargeCurrent = Math.min(
          activeSlot.chargeMax,
          activeSlot.chargeCurrent + appliedDamage,
        );
      }
    }

    const hitColor = enemy.isBoss
      ? BOSSES[enemy.kind as BossKind].hitColorHex
      : ENEMIES[enemy.kind as EnemyKind].hitColorHex;
    events.push({ type: "enemy-hit", x: enemy.x, y: enemy.y, colorHex: hitColor });

    // Real directional knockback (pushing non-flying enemies into pits kills them!)
    const mag = Math.hypot(dirX, dirY);
    const room = this.getCurrentRoom();
    if (mag > 0.01 && !enemy.isBoss && knockback > 0) {
      const resist = enemy.kind === "gun-nut" ? 0.25 : 1.0;
      const kbDist = (knockback / 75) * 14 * resist;
      this.moveEntityWithObstacles(
        enemy,
        enemy.radius,
        (dirX / mag) * kbDist,
        (dirY / mag) * kbDist,
        room,
        false,
      );
      if (!this.enemyFlies(enemy)) {
        for (const pit of room.pitBoxes) {
          if (isPointInBox(enemy.x, enemy.y, pit, -2)) {
            events.push({
              type: "world-popup",
              text: "PIT FALL!",
              x: enemy.x,
              y: enemy.y - 16,
              colorHex: "#38BDF8",
            });
            this.killEnemy(enemy, events);
            return false;
          }
        }
      }
    }

    if (enemy.hp <= 0) {
      this.killEnemy(enemy, events);
      return false;
    }
    return true;
  }

  private killEnemy(enemy: EnemyState, events: SimEvent[]): void {
    if (!enemy.alive) {
      return;
    }
    enemy.alive = false;
    enemy.hp = 0;
    this.kills += 1;
    const room = this.getCurrentRoom();

    if (enemy.isBoss) {
      const bossDef = BOSSES[enemy.kind as BossKind];
      this.score += bossDef.score;
      this.hitstopSec = Math.max(this.hitstopSec, 0.06);
      this.screenShake = Math.max(this.screenShake, 12);

      // Bullet King defeat: unprovoked Chancellor retreats cleanly
      if (enemy.kind === "bullet-king") {
        for (const other of this.enemies) {
          if (other.alive && other.kind === "chancellor" && !other.hostile) {
            other.alive = false;
            events.push({
              type: "world-popup",
              text: "CHANCELLOR FLED!",
              x: other.x,
              y: other.y - 20,
              colorHex: "#FACC15",
            });
          }
        }
      }

      // Trigger Twins Rage Phase when one twin falls while the other lives
      if (enemy.kind === "trigger-smiley" || enemy.kind === "trigger-shades") {
        let partner: EnemyState | undefined;
        for (let i = 0; i < this.enemies.length; i += 1) {
          const other = this.enemies[i];
          if (
            other &&
            other.alive &&
            (other.kind === "trigger-smiley" || other.kind === "trigger-shades")
          ) {
            partner = other;
            break;
          }
        }
        if (partner) {
          partner.enraged = true;
          partner.hp = Math.min(
            partner.maxHp,
            Math.max(partner.hp + Math.ceil(partner.maxHp * 0.25), Math.ceil(partner.maxHp * 0.5)),
          );
          partner.attackCooldown = 0.35;
          this.showBanner("TRIGGER TWIN ENRAGED!", "Survivor Healed & Enraged!", "#EF4444");
        }
      }
    } else {
      const def = ENEMIES[enemy.kind as EnemyKind];
      this.score += def.score;

      // Drop shell casings on clear floor (never trapped in pits/obstacles)
      const casingVal =
        def.casingMin + Math.floor(this.rng() * (def.casingMax - def.casingMin + 1));
      const dropPos = this.findClearPickupPosition(room, enemy.x, enemy.y);
      this.pushRoomPickup(room, {
        id: this.allocId(),
        kind: "casing",
        x: dropPos.x,
        y: dropPos.y,
        vx: (this.rng() - 0.5) * 60,
        vy: (this.rng() - 0.5) * 60,
        value: casingVal,
        collected: false,
        magnetized: room.cleared,
        ageSec: 0,
      });

      // Special enemy death behaviors
      if (enemy.kind === "red-shotgun") {
        this.spawnEnemyRing(enemy.x, enemy.y, 6, this.rng() * Math.PI, 185, 6, "enemy-red");
      } else if (enemy.kind === "blue-shotgun") {
        this.spawnEnemyRing(enemy.x, enemy.y, 8, this.rng() * Math.PI, 195, 6, "enemy-red");
      } else if (enemy.kind === "blobulon") {
        this.pushRoomDecal(room, "slime", enemy.x, enemy.y, 1.1);
        for (const [ox, oy] of BLOBULON_SPLIT_OFFSETS) {
          const spawnPos = { x: enemy.x + ox, y: enemy.y + oy };
          this.moveEntityWithObstacles(spawnPos, 10, 0, 0, room, true);
          this.pushEnemy(this.createEnemyEntity("mini-blobulon", false, spawnPos.x, spawnPos.y));
        }
      }
    }

    events.push({ type: "enemy-kill", x: enemy.x, y: enemy.y, isBoss: enemy.isBoss });
  }

  private damagePlayer(killedByLabel: string, events: SimEvent[], invulnDuration: number): void {
    const p = this.player;
    if (this.godMode || p.invulnSec > 0 || p.leadSkinSec > 0) {
      return;
    }

    let armorBroken = false;
    if (p.armor > 0) {
      p.armor -= 1;
      armorBroken = true;
      // Authentic EtG: Armor break auto-triggers a FULL room-wide Blank!
      this.triggerBlankPulse(p.x, p.y, BLANK_RADIUS, true, events);
    } else {
      p.halfHearts = Math.max(0, p.halfHearts - 1);
    }

    p.invulnSec = invulnDuration;
    p.hitFlashSec = 0.22;
    this.screenShake = Math.max(this.screenShake, 8);

    const room = this.getCurrentRoom();
    if (room.kind === "boss" && !room.cleared) {
      // Armor break STILL voids flawless Master Round!
      this.bossTookHit = true;
    }

    if (this.hasPassive("enraging-photo")) {
      p.rageSec = ENRAGING_PHOTO_DURATION_SEC;
      this.refillWeaponSlot(this.getActiveWeaponSlot());
      p.isReloading = false;
    }

    events.push({ type: "player-hit", x: p.x, y: p.y, armorBroken });

    if (p.halfHearts <= 0) {
      this.killedBy = killedByLabel;
      this.phase = "gameover";
    }
  }

  private stepHazards(dt: number, events: SimEvent[]): void {
    const p = this.player;
    const airborne = this.isPlayerAirborne();

    this.steppingHazards = true;
    try {
      for (let i = 0; i < this.hazards.length; i += 1) {
        const hazard = this.hazards[i];
        if (!hazard || !hazard.alive) {
          continue;
        }
        hazard.timerSec += dt;

        if (hazard.kind === "water") {
          // Water goop extinguishes overlapping fire & clears burn/poison
          for (const other of this.hazards) {
            if (other.alive && (other.kind === "fire" || other.kind === "poison")) {
              const dx = other.x - hazard.x;
              const dy = other.y - hazard.y;
              if (dx * dx + dy * dy <= (hazard.radius + other.radius) ** 2) {
                other.alive = false;
              }
            }
          }
          for (const enemy of this.enemies) {
            if (!enemy.alive || this.enemyFlies(enemy)) {
              continue;
            }
            const dx = enemy.x - hazard.x;
            const dy = enemy.y - hazard.y;
            if (dx * dx + dy * dy <= (hazard.radius + enemy.radius) ** 2) {
              enemy.burnSec = 0;
              enemy.poisonSec = 0;
            }
          }
          if (hazard.timerSec >= hazard.durationSec) {
            hazard.alive = false;
          }
        } else if (hazard.kind === "fire") {
          // Burn grounded enemies standing in fire
          for (const enemy of this.enemies) {
            if (!enemy.alive || this.enemyFlies(enemy)) {
              continue;
            }
            const dx = enemy.x - hazard.x;
            const dy = enemy.y - hazard.y;
            if (dx * dx + dy * dy <= (hazard.radius + enemy.radius) ** 2) {
              enemy.burnSec = Math.max(enemy.burnSec, 2.5);
            }
          }
          if (!airborne && hazard.timerSec >= FIRE_IGNITE_DELAY_SEC) {
            const dx = p.x - hazard.x;
            const dy = p.y - hazard.y;
            if (dx * dx + dy * dy <= (hazard.radius + PLAYER_RADIUS * 0.5) ** 2) {
              const fireSource = this.hazardSources.get(hazard.id) ?? "Fire";
              this.damagePlayer(fireSource, events, PLAYER_HIT_INVULN_SEC);
              if (this.phase !== "playing") {
                break;
              }
            }
          }
          if (hazard.timerSec >= hazard.durationSec) {
            hazard.alive = false;
          }
        } else if (hazard.kind === "poison") {
          for (const enemy of this.enemies) {
            if (!enemy.alive || this.enemyFlies(enemy)) {
              continue;
            }
            const dx = enemy.x - hazard.x;
            const dy = enemy.y - hazard.y;
            if (dx * dx + dy * dy <= (hazard.radius + enemy.radius) ** 2) {
              enemy.poisonSec = Math.max(enemy.poisonSec, 3.0);
            }
          }
          if (!airborne && hazard.timerSec >= FIRE_IGNITE_DELAY_SEC) {
            const dx = p.x - hazard.x;
            const dy = p.y - hazard.y;
            if (dx * dx + dy * dy <= (hazard.radius + PLAYER_RADIUS * 0.5) ** 2) {
              this.damagePlayer("Toxic Goop", events, PLAYER_HIT_INVULN_SEC);
              if (this.phase !== "playing") {
                break;
              }
            }
          }
          if (hazard.timerSec >= hazard.durationSec) {
            hazard.alive = false;
          }
        } else if (hazard.timerSec >= hazard.durationSec) {
          // Missile detonation
          hazard.alive = false;
          this.spawnEnemyRing(hazard.x, hazard.y, 8, this.rng() * 0.5, 210, 6, "enemy-orange");
          this.pushRoomDecal(this.getCurrentRoom(), "scorch", hazard.x, hazard.y, 0.9);
          events.push({ type: "explosion", x: hazard.x, y: hazard.y, radius: hazard.radius });
          if (!airborne) {
            const dx = p.x - hazard.x;
            const dy = p.y - hazard.y;
            if (dx * dx + dy * dy <= (hazard.radius + PLAYER_RADIUS) ** 2) {
              this.damagePlayer("Gatling Gull's Rockets", events, PLAYER_HIT_INVULN_SEC);
              if (this.phase !== "playing") {
                break;
              }
            }
          }
        }
      }
    } finally {
      this.steppingHazards = false;
      this.compactHazards();
    }
  }

  private stepPickups(dt: number, events: SimEvent[]): void {
    const room = this.getCurrentRoom();
    const p = this.player;

    for (const pickup of room.pickups) {
      if (pickup.collected) {
        continue;
      }
      pickup.ageSec += dt;
      pickup.x += pickup.vx * dt;
      pickup.y += pickup.vy * dt;
      pickup.vx *= Math.max(0, 1 - dt * 6);
      pickup.vy *= Math.max(0, 1 - dt * 6);
      clampPosToRoomInPlace(pickup, room, 12);

      const dx = p.x - pickup.x;
      const dy = p.y - pickup.y;
      const dist = Math.hypot(dx, dy);

      // Auto-magnet casings when nearby OR whenever room is cleared
      if (
        pickup.kind === "casing" &&
        (room.cleared || pickup.magnetized || dist < CASING_MAGNET_RADIUS)
      ) {
        if (room.cleared) {
          pickup.magnetized = true;
        }
        const pull = pickup.magnetized ? 460 : 260;
        if (dist > 0.1) {
          pickup.x += (dx / dist) * pull * dt;
          pickup.y += (dy / dist) * pull * dt;
        }
      }

      // Auto-collect non-interact pickups on touch
      if (!isInteractPickup(pickup) && dist <= PICKUP_COLLECT_RADIUS) {
        this.collectPickup(pickup, events);
      }
    }

    this.compactPickups(room);
  }

  private collectPickup(pickup: PickupState, events: SimEvent[]): void {
    const p = this.player;
    if (pickup.collected) {
      return;
    }

    switch (pickup.kind) {
      case "heart-full":
        if (p.halfHearts >= p.maxHalfHearts) {
          this.savedHalfHearts += 2;
          events.push({
            type: "world-popup",
            text: "SAVED TO DISPENSER",
            x: pickup.x,
            y: pickup.y - 18,
            colorHex: "#F87171",
          });
        } else {
          const missing = p.maxHalfHearts - p.halfHearts;
          const overflow = Math.max(0, 2 - missing);
          p.halfHearts = Math.min(p.maxHalfHearts, p.halfHearts + 2);
          if (overflow > 0) {
            this.savedHalfHearts += overflow;
            events.push({
              type: "world-popup",
              text: "SAVED +1 TO DISPENSER",
              x: pickup.x,
              y: pickup.y - 18,
              colorHex: "#F87171",
            });
          }
        }
        break;
      case "heart-half":
        if (p.halfHearts >= p.maxHalfHearts) {
          this.savedHalfHearts += 1;
          events.push({
            type: "world-popup",
            text: "SAVED TO DISPENSER",
            x: pickup.x,
            y: pickup.y - 18,
            colorHex: "#F87171",
          });
        } else {
          p.halfHearts = Math.min(p.maxHalfHearts, p.halfHearts + 1);
        }
        break;
      case "armor":
        p.armor += 1;
        break;
      case "blank":
        p.blanks += 1;
        break;
      case "key":
        p.keys += 1;
        break;
      case "casing":
        p.casings += pickup.value;
        this.score += pickup.value * 5;
        break;
      case "ammo-box": {
        if (!this.canUseAmmoRefill()) {
          return;
        }
        const refilled = this.refillGreenAmmoBox();
        this.showBanner(
          "AMMO BOX",
          refilled ? `Refilled ${GUNS[refilled.gunId].name} (100%)` : "Restored 100% Reserve Ammo",
          "#22C55E",
        );
        break;
      }
      case "spread-ammo-box":
        if (!this.canUseAmmoRefill()) {
          return;
        }
        this.refillSpreadAmmoBox();
        this.showBanner("SPREAD AMMO", "50% Primary · 20% All Other Guns", "#F59E0B");
        break;
      case "junk":
        p.junkCount += 1;
        events.push({
          type: "world-popup",
          text: `JUNK (+${String(Math.round(p.junkCount * JUNK_DAMAGE_BONUS_PER_STACK * 100))}% DMG)`,
          x: pickup.x,
          y: pickup.y - 18,
          colorHex: "#A8A29E",
        });
        break;
      case "master-round":
        this.grantPassive("master-round", events);
        break;
      case "gun-drop":
        if (pickup.gunId) {
          this.grantWeapon(pickup.gunId, true, events);
        }
        break;
      case "passive-drop":
        if (pickup.passiveId) {
          this.grantPassive(pickup.passiveId, events);
        }
        break;
      case "active-drop":
        if (pickup.activeItemId) {
          this.grantActiveItem(pickup.activeItemId, pickup.activeCharge);
        }
        break;
    }

    pickup.collected = true;
    events.push({ type: "pickup", kind: pickup.kind, x: pickup.x, y: pickup.y });
  }

  private stepCasings(dt: number, events: SimEvent[]): void {
    const room = this.getCurrentRoom();
    for (const casing of this.casings) {
      const prevLife = casing.lifeSec;
      casing.lifeSec += dt;
      if (casing.lifeSec < 0.35) {
        casing.x += casing.vx * dt;
        casing.y += casing.vy * dt;
        casing.vx *= Math.max(0, 1 - dt * 6);
        casing.vy *= Math.max(0, 1 - dt * 6);
        casing.rotation += casing.vRot * dt;
        clampPosToRoomInPlace(casing, room, 4);
        if (prevLife < 0.22 && casing.lifeSec >= 0.22) {
          events.push({ type: "casing-bounce" });
        }
      }
    }
  }

  private stepBlankWaves(dt: number): void {
    const list = this.blankWaves;
    let write = 0;
    for (let read = 0; read < list.length; read += 1) {
      const wave = list[read];
      if (!wave) {
        continue;
      }
      wave.ageSec += dt;
      if (
        !Number.isFinite(wave.durationSec) ||
        wave.durationSec <= 0 ||
        wave.ageSec >= wave.durationSec
      ) {
        continue;
      }
      const t = Math.min(1, Math.max(0, wave.ageSec / wave.durationSec));
      wave.radius = 24 + (wave.maxRadius - 24) * (1 - (1 - t) * (1 - t));
      if (write !== read) {
        list[write] = wave;
      }
      write += 1;
    }
    if (write < list.length) {
      list.length = write;
    }
  }

  private checkRoomClear(events: SimEvent[]): void {
    const room = this.getCurrentRoom();
    if (!room.locked || !room.enemiesSpawned) {
      return;
    }
    if (this.summonSigils.length > 0) {
      return;
    }
    if (room.kind === "combat" && room.waveIndex < room.waveCount) {
      return;
    }
    for (const enemy of this.enemies) {
      if (enemy.alive) {
        return;
      }
    }

    this.enemies.length = 0;
    room.locked = false;
    room.cleared = true;
    for (const proj of this.projectiles) {
      if (proj.owner !== "player") {
        proj.alive = false;
      }
    }
    this.compactProjectiles();
    this.hazards.length = 0;
    this.hazardSources.clear();
    for (const pk of room.pickups) {
      if (!pk.collected && pk.kind === "casing") {
        pk.magnetized = true;
      }
    }
    this.roomRevision += 1;

    if (room.kind === "combat") {
      this.score += 100;
      events.push({ type: "room-clear" });
      events.push({ type: "door-open" });

      const dropChance = this.hasPassive("dog-sense") ? 0.62 : 0.36;
      if (this.rng() < dropChance) {
        const dropRoll = this.rng();
        const dropKind: PickupState["kind"] =
          dropRoll < 0.28
            ? "heart-half"
            : dropRoll < 0.48
              ? "key"
              : dropRoll < 0.66
                ? "blank"
                : dropRoll < 0.8
                  ? "ammo-box"
                  : dropRoll < 0.9
                    ? "spread-ammo-box"
                    : "armor";
        const clearDropPos = this.findClearPickupPosition(
          room,
          room.width * 0.5,
          room.height * 0.5,
        );
        this.pushRoomPickup(room, {
          id: this.allocId(),
          kind: dropKind,
          x: clearDropPos.x,
          y: clearDropPos.y,
          vx: 0,
          vy: 0,
          value: 1,
          collected: false,
          magnetized: false,
          ageSec: 0,
        });
      }

      // Junior II Corgi companion digs up bonus pickup on room clear!
      if (this.companion) {
        this.companion.barkTimerSec = 1.2;
        if (this.rng() < 0.35) {
          this.companion.digging = true;
          const digRoll = this.rng();
          const digKind: PickupState["kind"] =
            digRoll < 0.35
              ? "key"
              : digRoll < 0.65
                ? "blank"
                : digRoll < 0.85
                  ? "heart-half"
                  : "armor";
          const digPos = this.findClearPickupPosition(room, this.companion.x, this.companion.y);
          this.pushRoomPickup(room, {
            id: this.allocId(),
            kind: digKind,
            x: digPos.x,
            y: digPos.y,
            vx: 0,
            vy: 0,
            value: 1,
            collected: false,
            magnetized: false,
            ageSec: 0,
          });
          events.push({
            type: "world-popup",
            text: "JUNIOR II DUG UP LOOT!",
            x: digPos.x,
            y: digPos.y - 22,
            colorHex: "#22C55E",
          });
        }
      }
      return;
    }

    if (room.kind === "boss") {
      this.bossesSlain += 1;
      room.elevatorOpen = true;
      this.roomRevision += 1;
      const flawless = !this.bossTookHit;
      const cx = room.width * 0.5;
      const cy = room.height * 0.52;

      // Boss Gun Guarantee: if player hasn't acquired a gun on this floor, guarantee a Gun pedestal!
      const rarity = pickChestRarity(this.floor.chamber, this.rng);
      const dropGun = !this.gotGunThisFloor || this.rng() < 0.72;
      if (dropGun) {
        const gunId = pickLootGun(
          rarity,
          this.player.weapons.map((w) => w.gunId),
          this.rng,
        );
        this.pushRoomPickup(room, {
          id: this.allocId(),
          kind: "gun-drop",
          x: cx - 44,
          y: cy,
          vx: 0,
          vy: 0,
          value: 1,
          gunId,
          label: GUNS[gunId].name,
          collected: false,
          magnetized: false,
          ageSec: 0,
        });
      } else {
        const passiveId = pickLootPassive(rarity, this.player.passives, this.rng);
        this.pushRoomPickup(room, {
          id: this.allocId(),
          kind: "passive-drop",
          x: cx - 44,
          y: cy,
          vx: 0,
          vy: 0,
          value: 1,
          passiveId,
          label: PASSIVES[passiveId].name,
          collected: false,
          magnetized: false,
          ageSec: 0,
        });
      }
      this.pushRoomPickup(room, {
        id: this.allocId(),
        kind: "casing",
        x: cx,
        y: cy + 32,
        vx: 0,
        vy: 0,
        value: 20 + this.floor.chamber * 10,
        collected: false,
        magnetized: true,
        ageSec: 0,
      });

      if (flawless) {
        this.masterRounds += 1;
        this.score += 500;
        this.pushRoomPickup(room, {
          id: this.allocId(),
          kind: "master-round",
          x: cx + 44,
          y: cy,
          vx: 0,
          vy: 0,
          value: 1,
          label: "Master Round",
          collected: false,
          magnetized: false,
          ageSec: 0,
        });
        this.showBanner("FLAWLESS VICTORY!", "Master Round Awarded — Elevator Open", "#FACC15");
      } else {
        this.showBanner("BOSS DEFEATED!", "Chamber Elevator Unlocked", "#22C55E");
      }

      events.push({ type: "door-open" });
      events.push({ type: "boss-defeated", flawless });
    }
  }

  private moveEntityWithObstacles(
    entity: { x: number; y: number },
    radius: number,
    dx: number,
    dy: number,
    room: RoomData,
    avoidPits = false,
    ignoreUnflippedTables = false,
  ): void {
    entity.x += dx;
    entity.y += dy;

    clampPosToRoomInPlace(entity, room, radius);

    for (const pillar of room.pillarBoxes) {
      resolveCircleVsRectInPlace(entity, radius, pillar.x, pillar.y, pillar.w, pillar.h);
    }

    for (const table of room.tables) {
      if (!table.broken && (!ignoreUnflippedTables || table.flipped)) {
        const box = table.box;
        resolveCircleVsRectInPlace(entity, radius, box.x, box.y, box.w, box.h);
      }
    }

    for (const chest of room.chests) {
      if (!chest.broken) {
        resolveCircleVsRectInPlace(
          entity,
          radius,
          chest.x - CHEST_SOLID_RADIUS,
          chest.y - CHEST_SOLID_RADIUS,
          CHEST_SOLID_RADIUS * 2,
          CHEST_SOLID_RADIUS * 2,
        );
      }
    }

    if (room.shopCounterBox) {
      const box = room.shopCounterBox;
      resolveCircleVsRectInPlace(entity, radius, box.x, box.y, box.w, box.h);
    }

    if (avoidPits) {
      for (const pit of room.pitBoxes) {
        resolveCircleVsRectInPlace(entity, radius, pit.x, pit.y, pit.w, pit.h);
      }
    }

    clampPosToRoomInPlace(entity, room, radius);
  }
}
