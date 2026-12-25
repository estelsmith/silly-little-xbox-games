import {
  BOSSES,
  CHEST_RARITY_COLORS,
  ENEMIES,
  GUNGEONEERS,
  GUNS,
  PASSIVES,
  pickChestRarity,
  pickLootGun,
  pickLootPassive,
} from "./catalog.ts";
import {
  BANNER_DURATION_SEC,
  BLANK_DURATION_SEC,
  BLANK_RADIUS,
  BLANK_STUN_SEC,
  BOSS_INTRO_DURATION_SEC,
  BREAKABLE_RADIUS,
  CASING_MAGNET_RADIUS,
  CHAMBER_NAMES,
  CHEST_RADIUS,
  CHEST_SOLID_RADIUS,
  DOOR_TRIGGER_DEPTH,
  DOOR_TRIGGER_HALF_WIDTH,
  ENRAGING_PHOTO_DURATION_SEC,
  FIRE_BUFFER_SEC,
  FIRE_IGNITE_DELAY_SEC,
  HOLSTER_RELOAD_SEC,
  INTERACT_RADIUS,
  MAX_ACTIVE_ENEMIES,
  MAX_ACTIVE_HAZARDS,
  MAX_ACTIVE_PROJECTILES,
  MAX_FLOOR_CASINGS,
  MAX_ROOM_PICKUPS,
  PICKUP_COLLECT_RADIUS,
  PILOT_SHOP_DISCOUNT,
  PIT_INVULN_SEC,
  PIT_ROLL_GRACE_SEC,
  PLAYER_HIT_INVULN_SEC,
  PLAYER_RADIUS,
  PLAYER_SPEED,
  ROLL_BUFFER_SEC,
  ROLL_DURATION_SEC,
  ROLL_IFRAME_SEC,
  ROLL_SPEED,
  TABLE_FLIP_CLEAR_RADIUS,
  TABLE_TECH_BLANK_RADIUS,
  WALL_MARGIN_BOTTOM,
  WALL_MARGIN_TOP,
  WALL_MARGIN_X,
} from "./constants.ts";
import {
  circleIntersectsBox,
  clampToRoomInterior,
  createRng,
  generateChamberFloor,
  getRoomElevatorPosition,
  getRoomSpawnAfterDoor,
  isCircleClearOfRoomObstacles,
  isPointInBox,
  oppositeDirection,
} from "./dungeonGen.ts";
import type {
  BannerState,
  BlankWaveState,
  BossKind,
  ChamberFloor,
  ChestState,
  Direction,
  EnemyKind,
  EnemyState,
  GamePhase,
  GunId,
  GungeoneerId,
  HazardState,
  InteractPrompt,
  PassiveId,
  PickupState,
  PlayerState,
  ProjectileState,
  RoomData,
  RoomKind,
  ShellCasingState,
  ShopItemState,
  SimEvent,
  SimInput,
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
    pickup.kind === "gun-drop" || pickup.kind === "passive-drop" || pickup.kind === "master-round"
  );
}

function computeDirectionFromVector(dx: number, dy: number): Direction {
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? "east" : "west";
  }
  return dy >= 0 ? "south" : "north";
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
  casings: ShellCasingState[] = [];
  blankWaves: BlankWaveState[] = [];
  banner: BannerState | null = null;
  bossIntroTitle = "";
  bossIntroSubtitle = "";
  bossIntroTimerSec = 0;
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
  private steppingProjectiles = false;

  constructor(seed = 1337) {
    this.seed = seed >>> 0 || 1337;
    this.rng = createRng(this.seed);
    this.player = this.createInitialPlayer("marine");
    this.floor = generateChamberFloor(1, this.seed, false);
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
    this.floor = generateChamberFloor(1, this.seed, this.hasPassive("disarming-personality"));
    this.currentRoomId = this.floor.entryRoomId;
    this.clearRoomTransients();
    this.placePlayerAtRoomCenter(this.getCurrentRoom());
    this.phase = "playing";
    this.bossIntroTitle = "";
    this.bossIntroSubtitle = "";
    this.bossIntroTimerSec = 0;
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
    this.floor = generateChamberFloor(1, this.seed, false);
    this.currentRoomId = this.floor.entryRoomId;
    this.clearRoomTransients();
    this.placePlayerAtRoomCenter(this.getCurrentRoom());
    this.phase = "select";
    this.banner = null;
    this.bossIntroTitle = "";
    this.bossIntroSubtitle = "";
    this.bossIntroTimerSec = 0;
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

  getTeleportableRooms(): readonly RoomData[] {
    return this.floor.rooms.filter((room) => room.visited && room.hasTeleporter && room.cleared);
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
    this.floor = generateChamberFloor(
      nextChamber,
      this.seed,
      this.hasPassive("disarming-personality"),
      this.player.weapons.map((w) => w.gunId),
      this.player.passives,
    );
    this.currentRoomId = this.floor.entryRoomId;
    this.clearRoomTransients();
    this.placePlayerAtRoomCenter(this.getCurrentRoom());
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

    for (const pickup of room.pickups) {
      if (!pickup.collected && (pickup.kind === "gun-drop" || pickup.kind === "passive-drop")) {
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

    if (room.kind === "boss" && room.elevatorOpen) {
      const elev = getRoomElevatorPosition(room);
      const dx = elev.x - px;
      const dy = elev.y - py;
      const d2 = dx * dx + dy * dy;
      if (d2 <= bestDistSq) {
        bestKind = "elevator";
        bestElevX = elev.x;
        bestElevY = elev.y;
      }
    }

    if (bestKind === null) {
      return null;
    }
    if (bestKind === "table" && bestTable) {
      return {
        x: bestTable.x,
        y: bestTable.y - 24,
        label: "FLIP TABLE",
        kind: "table",
        targetId: bestTable.id,
        affordable: true,
      };
    }
    if (bestKind === "chest" && bestChest) {
      const canAfford = this.player.keys >= 1;
      return {
        x: bestChest.x,
        y: bestChest.y - 32,
        label: canAfford ? "OPEN (1 KEY)" : "NEED 1 KEY",
        kind: "chest",
        targetId: bestChest.id,
        affordable: canAfford,
      };
    }
    if (bestKind === "shop" && bestShop) {
      const price = this.getEffectiveShopPrice(bestShop);
      const availability = this.checkShopItemUsable(bestShop);
      const canAfford = availability.usable && this.player.casings >= price;
      const label = availability.usable
        ? `BUY ${bestShop.label.toUpperCase()} (${String(price)})`
        : availability.reason;
      return {
        x: bestShop.x,
        y: bestShop.y - 32,
        label,
        kind: "shop",
        targetId: bestShop.id,
        affordable: canAfford,
      };
    }
    if (bestKind === "pickup" && bestPickup) {
      return {
        x: bestPickup.x,
        y: bestPickup.y - 28,
        label: `TAKE ${(bestPickup.label ?? "LOOT").toUpperCase()}`,
        kind: "pickup",
        targetId: bestPickup.id,
        affordable: true,
      };
    }
    return {
      x: bestElevX,
      y: bestElevY - 36,
      label: this.floor.chamber < 3 ? "DESCEND ELEVATOR" : "CLAIM VICTORY",
      kind: "elevator",
      targetId: -1,
      affordable: true,
    };
  }

  step(dtSec: number, input: SimInput): readonly SimEvent[] {
    const dt = Number.isFinite(dtSec) ? Math.min(Math.max(dtSec, 0), 0.05) : 0;
    this.screenShake = Math.max(0, this.screenShake - dt * 28);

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
      return [];
    }

    if (this.phase !== "playing") {
      return [];
    }

    if (this.hitstopSec > 0) {
      this.hitstopSec = Math.max(0, this.hitstopSec - dt);
      return [];
    }

    const events: SimEvent[] = [];
    this.runTimeSec += dt;

    this.stepPlayer(dt, input, events);
    if (!this.isPlaying()) {
      return events;
    }

    this.stepDoorTransitions(events);
    if (!this.isPlaying()) {
      return events;
    }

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
    this.phase = "playing";
    this.bossIntroTimerSec = 0;
    if (kind === "combat" && !target.cleared) {
      this.spawnCombatEnemies(target);
    } else if (kind === "boss" && !target.cleared) {
      this.bossTookHit = false;
      this.placePlayerNearBossEntry(target);
      this.spawnChamberBoss(target);
    }
    this.roomRevision += 1;
    return true;
  }

  debugSetChamber(chamber: 1 | 2 | 3): void {
    this.floor = generateChamberFloor(chamber, this.seed, this.hasPassive("disarming-personality"));
    this.currentRoomId = this.floor.entryRoomId;
    this.clearRoomTransients();
    this.placePlayerAtRoomCenter(this.getCurrentRoom());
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
  }

  debugGiveWeapon(gunId: GunId): void {
    this.grantWeapon(gunId, true);
  }

  debugGivePassive(passiveId: PassiveId): void {
    this.grantPassive(passiveId);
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
      this.spawnChamberBoss(room);
      this.roomRevision += 1;
    }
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
    this.debugClearBullets();
    room.locked = false;
    room.cleared = true;
    if (room.kind === "boss") {
      room.elevatorOpen = true;
    }
    this.roomRevision += 1;
  }

  debugClearBullets(): void {
    this.projectiles = [];
    this.hazards = [];
    this.piercedTargetIds.clear();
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

  getEffectiveShopPrice(item: ShopItemState): number {
    // Prices generated at floor start reflect shopDiscountApplied; only apply dynamic discount
    // when the passive was acquired on a floor generated without the discount.
    if (!this.floor.shopDiscountApplied && this.hasPassive("disarming-personality")) {
      return Math.max(1, Math.round(item.price * PILOT_SHOP_DISCOUNT));
    }
    return item.price;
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

  private pushHazard(hazard: HazardState): void {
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
      this.hazards.splice(evictIdx, 1);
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
      if (hazard && hazard.alive) {
        if (write !== read) {
          list[write] = hazard;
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

  private createInitialPlayer(gungeoneerId: GungeoneerId): PlayerState {
    const def = GUNGEONEERS[gungeoneerId];
    const hasAmmoBonus = def.startingPassive === "disarming-personality";
    const weapons = def.startingGuns.map((id) => this.createWeaponSlot(id, hasAmmoBonus));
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
      hitFlashSec: 0,
      animTime: 0,
    };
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
    if (item.kind === "heart" && this.player.halfHearts >= this.player.maxHalfHearts) {
      return { usable: false, reason: "FULL HEALTH" };
    }
    if (item.kind === "ammo" && !this.canUseAmmoRefill()) {
      return { usable: false, reason: "AMMO FULL" };
    }
    return { usable: true };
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

  private clearRoomTransients(): void {
    this.enemies = [];
    this.projectiles = [];
    this.hazards = [];
    this.casings = [];
    this.blankWaves = [];
    this.piercedTargetIds.clear();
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
    p.hitFlashSec = Math.max(0, p.hitFlashSec - dt);

    if (input.dodgeJustPressed) {
      p.rollBufferSec = ROLL_BUFFER_SEC;
    }
    if (input.fireHeld) {
      p.fireBufferSec = FIRE_BUFFER_SEC;
    }

    // Weapon cycling
    if (input.swapWeaponDelta !== 0 && p.weapons.length > 1) {
      const len = p.weapons.length;
      p.activeWeaponIndex = (p.activeWeaponIndex + input.swapWeaponDelta + len) % len;
      p.isReloading = false;
      p.reloadElapsedSec = 0;
      p.fireCooldownSec = Math.min(p.fireCooldownSec, 0.08);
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

    // Trigger Dodge Roll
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
      p.isReloading = false;
      p.reloadElapsedSec = 0;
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
      this.moveEntityWithObstacles(p, PLAYER_RADIUS, p.vx * dt, p.vy * dt, room);
      p.animTime += dt * 2;
      if (p.rollElapsedSec >= ROLL_DURATION_SEC) {
        p.isRolling = false;
        p.rollElapsedSec = 0;
        events.push({ type: "dodge-land", x: p.x, y: p.y });
      }
    } else {
      let mx = rawMoveX;
      let my = rawMoveY;
      const mag = Math.hypot(mx, my);
      if (mag > 1) {
        mx /= mag;
        my /= mag;
      }
      p.vx = mx * PLAYER_SPEED * speedMult;
      p.vy = my * PLAYER_SPEED * speedMult;
      this.moveEntityWithObstacles(p, PLAYER_RADIUS, p.vx * dt, p.vy * dt, room);
      if (mag > 0.1) {
        p.animTime += dt;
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

    // Context-sensitive Interact
    if (input.interactJustPressed && !p.isRolling) {
      this.performInteract(events);
      if (this.phase !== "playing") {
        return;
      }
    }

    // Reloading
    const slot = this.getActiveWeaponSlot();
    const gunDef = GUNS[slot.gunId];
    if (
      input.reloadJustPressed &&
      !p.isRolling &&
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

    // Firing
    if ((input.fireHeld || p.fireBufferSec > 0) && !p.isRolling && !p.isReloading) {
      if (slot.clip <= 0) {
        if (gunDef.infiniteReserve || slot.reserve > 0) {
          this.startReload(events);
        } else if (p.activeWeaponIndex !== 0) {
          // Auto-fallback to infinite-ammo starter sidearm so player never softlocks
          p.activeWeaponIndex = 0;
          const starter = this.player.weapons[0];
          if (starter) {
            this.showBanner("OUT OF AMMO", `Switched to ${GUNS[starter.gunId].name}`, "#F87171");
          }
        }
      } else if (p.fireCooldownSec <= 0) {
        this.fireActiveWeapon(events);
        p.fireBufferSec = 0;
      }
    }
  }

  private startReload(events: SimEvent[]): void {
    const slot = this.getActiveWeaponSlot();
    const gunDef = GUNS[slot.gunId];
    const reloadMult = this.hasPassive("military-training") ? 0.72 : 1.0;
    this.player.isReloading = true;
    this.player.reloadElapsedSec = 0;
    this.player.reloadDurationSec = Math.max(0.2, gunDef.reloadSec * reloadMult);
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

  private fireActiveWeapon(events: SimEvent[]): void {
    const p = this.player;
    const slot = this.getActiveWeaponSlot();
    const def = GUNS[slot.gunId];

    slot.clip -= 1;
    p.fireCooldownSec = def.fireCooldownSec;

    let dmg = def.damage;
    let radius = def.bulletRadius;
    if (this.hasPassive("fat-bullets")) {
      dmg *= 1.3;
      radius *= 1.3;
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
    const speed = def.bulletSpeed * (this.hasPassive("scope") ? 1.15 : 1.0);
    const bounces = def.bounceCount + (this.hasPassive("bouncy-bullets") ? 2 : 0);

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
        visual: def.bulletVisual,
        pierceLeft: def.pierceCount,
        bouncesLeft: bounces,
        homingStrength: def.homingStrength,
        explosiveRadius: def.explosiveRadius,
        splitOnImpact: def.splitOnImpact,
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
    });

    if (slot.clip === 0 && (def.infiniteReserve || slot.reserve > 0)) {
      this.startReload(events);
    }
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
      if (chest && this.player.keys >= 1) {
        this.player.keys -= 1;
        chest.opened = true;
        this.spawnChestReward(room, chest);
        events.push({ type: "chest-open", x: chest.x, y: chest.y });
      }
      return;
    }

    if (prompt.kind === "shop") {
      const item = room.shopItems.find((s) => s.id === prompt.targetId && !s.purchased);
      if (item && this.checkShopItemUsable(item).usable) {
        const price = this.getEffectiveShopPrice(item);
        if (this.player.casings >= price) {
          this.player.casings -= price;
          item.purchased = true;
          this.applyShopPurchase(item);
          events.push({ type: "shop-buy", x: item.x, y: item.y });
        }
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
      this.triggerBlankPulse(table.x, table.y, TABLE_TECH_BLANK_RADIUS, true, events);
    } else {
      this.clearEnemyBulletsInRadius(table.x, table.y, TABLE_FLIP_CLEAR_RADIUS);
    }
    events.push({ type: "table-flip", x: table.x, y: table.y });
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
        ageSec: 0,
      });
    }
  }

  private applyShopPurchase(item: ShopItemState): void {
    switch (item.kind) {
      case "key":
        this.player.keys += 1;
        this.showBanner("KEY ACQUIRED", "Unlocks Gungeon Chests", "#CBD5E1");
        break;
      case "heart":
        this.player.halfHearts = Math.min(this.player.maxHalfHearts, this.player.halfHearts + 2);
        this.showBanner("FULL HEART", "Restored 1 Heart", "#E8332A");
        break;
      case "blank":
        this.player.blanks += 1;
        this.showBanner("BLANK ACQUIRED", "Press Y / Q to Clear Bullets", "#38BDF8");
        break;
      case "ammo":
        this.refillAllNonInfiniteAmmo(0.5);
        this.showBanner("AMMO REFILLED", "Restored Reserve Ammo", "#22C55E");
        break;
      case "gun":
        if (item.gunId) {
          this.grantWeapon(item.gunId, true);
        }
        break;
      case "passive":
        if (item.passiveId) {
          this.grantPassive(item.passiveId);
        }
        break;
    }
  }

  private refillAllNonInfiniteAmmo(fraction: number): void {
    const ammoMult = this.hasPassive("disarming-personality") ? 1.1 : 1.0;
    for (const slot of this.player.weapons) {
      const def = GUNS[slot.gunId];
      if (!def.infiniteReserve) {
        const cap = Math.round(def.maxReserve * ammoMult);
        slot.reserve = Math.min(cap, slot.reserve + Math.ceil(cap * fraction));
      }
    }
  }

  private grantWeapon(gunId: GunId, equip: boolean): void {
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
    }
    this.player.isReloading = false;
    this.showBanner(def.name.toUpperCase(), def.subtitle, CHEST_RARITY_COLORS[def.tier]);
  }

  private grantPassive(passiveId: PassiveId): void {
    const def = PASSIVES[passiveId];
    if (!this.player.passives.includes(passiveId) || passiveId === "master-round") {
      this.player.passives.push(passiveId);
    }
    if (passiveId === "heart-holster" || passiveId === "master-round") {
      this.player.maxHalfHearts += 2;
      this.player.halfHearts = Math.min(this.player.maxHalfHearts, this.player.halfHearts + 2);
    } else if (passiveId === "armor-vest") {
      this.player.armor += 2;
    }
    this.showBanner(def.name.toUpperCase(), def.subtitle, def.colorHex);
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
      if (hazard.kind === "fire") {
        const dx = hazard.x - x;
        const dy = hazard.y - y;
        if (dx * dx + dy * dy <= rSq) {
          hazard.alive = false;
        }
      }
    }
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
          if (dist > 0.1) {
            const knock = enemy.isBoss ? 14 : 38;
            this.moveEntityWithObstacles(
              enemy,
              enemy.radius,
              (dx / dist) * knock,
              (dy / dist) * knock,
              this.getCurrentRoom(),
              !this.enemyFlies(enemy),
            );
          }
        }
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
  }

  private stepDoorTransitions(events: SimEvent[]): void {
    const room = this.getCurrentRoom();
    if (room.locked) {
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
    this.roomRevision += 1;

    if (target.kind === "combat" && !target.cleared) {
      this.spawnCombatEnemies(target);
      events.push({ type: "room-lock" });
      this.roomRevision += 1;
    } else if (target.kind === "boss" && !target.cleared) {
      this.bossTookHit = false;
      this.spawnChamberBoss(target);
      const intro = this.getChamberBossIntro();
      this.bossIntroTitle = intro.title;
      this.bossIntroSubtitle = intro.subtitle;
      this.bossIntroTimerSec = BOSS_INTRO_DURATION_SEC;
      this.phase = "boss-intro";
      events.push({ type: "room-lock" });
      events.push({ type: "boss-intro", title: intro.title, subtitle: intro.subtitle });
      this.roomRevision += 1;
    }
  }

  private getChamberBossIntro(): { readonly title: string; readonly subtitle: string } {
    if (this.floor.chamber === 1) {
      return { title: BOSSES["bullet-king"].name, subtitle: BOSSES["bullet-king"].subtitle };
    }
    if (this.floor.chamber === 2) {
      return { title: "TRIGGER TWINS", subtitle: "Smiley & Shades" };
    }
    return { title: BOSSES["gatling-gull"].name, subtitle: BOSSES["gatling-gull"].subtitle };
  }

  private spawnCombatEnemies(room: RoomData): void {
    room.locked = true;
    room.enemiesSpawned = true;
    const pool = CHAMBER_ENEMY_POOLS[this.floor.chamber];
    const count = 3 + this.floor.chamber + Math.floor(this.rng() * 2);

    for (let i = 0; i < count; i += 1) {
      const kind = pool[Math.floor(this.rng() * pool.length)] ?? "bullet-kin";
      const def = ENEMIES[kind];
      const pos = this.findSafeEnemySpawn(room, def.radius);
      this.pushEnemy(this.createEnemyEntity(kind, false, pos.x, pos.y));
    }
  }

  private spawnChamberBoss(room: RoomData): void {
    room.locked = true;
    room.enemiesSpawned = true;
    const cx = room.width * 0.5;
    const cy = room.height * 0.45;
    if (this.floor.chamber === 1) {
      this.pushEnemy(this.createEnemyEntity("bullet-king", true, cx, cy));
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
        attackCooldown: 0.9,
        attackIndex: 0,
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
      attackCooldown: 0.65 + this.rng() * def.attackCooldown * 0.7,
      attackIndex: 0,
      hitFlashSec: 0,
      stunSec: 0,
      enraged: false,
      alive: true,
      animTime: this.rng() * 1.5,
    };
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
      enemy.attackCooldown -= dt;

      if (enemy.isBoss) {
        this.stepBossBehavior(enemy, dt, dx, dy, dist, room);
      } else {
        this.stepRegularEnemyBehavior(enemy, dt, dx, dy, dist, room);
      }

      // Contact damage check
      const airborne = p.isRolling && p.rollElapsedSec <= ROLL_IFRAME_SEC;
      if (!airborne && dist < enemy.radius + PLAYER_RADIUS - 2) {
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

  private stepRegularEnemyBehavior(
    enemy: EnemyState,
    dt: number,
    dx: number,
    dy: number,
    dist: number,
    room: RoomData,
  ): void {
    const kind = enemy.kind as EnemyKind;
    const def = ENEMIES[kind];

    // Move toward preferred range with subtle strafing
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
    enemy.vx = (moveX / mag) * def.speed;
    enemy.vy = (moveY / mag) * def.speed;
    this.moveEntityWithObstacles(
      enemy,
      enemy.radius,
      enemy.vx * dt,
      enemy.vy * dt,
      room,
      !this.enemyFlies(enemy),
    );

    if (enemy.attackCooldown <= 0) {
      enemy.attackCooldown = def.attackCooldown * (0.85 + this.rng() * 0.3);
      this.fireEnemyPattern(enemy, kind);
    }
  }

  private fireEnemyPattern(enemy: EnemyState, kind: EnemyKind): void {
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
        this.spawnEnemySpread(enemy.x, enemy.y, angle, 2, 0.2, 275, 5.5, "enemy-red");
        break;
      case "bookllet":
        // Iconic 5-bullet plus-shaped formation fired together
        this.spawnEnemyBullet(enemy.x, enemy.y, angle, 230, 6, "enemy-magenta");
        this.spawnEnemyBullet(enemy.x + 14, enemy.y, angle, 230, 6, "enemy-magenta");
        this.spawnEnemyBullet(enemy.x - 14, enemy.y, angle, 230, 6, "enemy-magenta");
        this.spawnEnemyBullet(enemy.x, enemy.y + 14, angle, 230, 6, "enemy-magenta");
        this.spawnEnemyBullet(enemy.x, enemy.y - 14, angle, 230, 6, "enemy-magenta");
        break;
      case "blobulon":
        this.spawnEnemySpread(enemy.x, enemy.y, angle, 3, 0.48, 185, 6.5, "enemy-orange");
        break;
      case "mini-blobulon":
        this.spawnEnemyBullet(enemy.x, enemy.y, angle, 195, 5.5, "enemy-orange");
        break;
      case "gun-nut":
        this.spawnEnemySpread(enemy.x, enemy.y, angle, 9, 1.35, 210, 6.5, "enemy-orange");
        break;
      case "gun-cultist":
        this.spawnEnemyBullet(enemy.x, enemy.y, angle - 0.08, 285, 6, "enemy-magenta");
        this.spawnEnemyBullet(enemy.x, enemy.y, angle, 305, 6, "enemy-magenta");
        this.spawnEnemyBullet(enemy.x, enemy.y, angle + 0.08, 285, 6, "enemy-magenta");
        break;
    }
  }

  private stepBossBehavior(
    boss: EnemyState,
    dt: number,
    dx: number,
    dy: number,
    dist: number,
    room: RoomData,
  ): void {
    const kind = boss.kind as BossKind;
    const def = BOSSES[kind];
    const rageMult = boss.enraged ? 1.32 : 1.0;

    // Gentle pursuit + orbit so bosses stay centered & readable
    const nx = dx / dist;
    const ny = dy / dist;
    const orbit = Math.sin(boss.stateTimer * 1.3 + boss.id) * 0.65;
    const moveX = (dist > 180 ? nx : -nx * 0.3) - ny * orbit;
    const moveY = (dist > 180 ? ny : -ny * 0.3) + nx * orbit;
    const mag = Math.hypot(moveX, moveY) || 1;
    boss.vx = (moveX / mag) * def.speed * rageMult;
    boss.vy = (moveY / mag) * def.speed * rageMult;
    this.moveEntityWithObstacles(boss, boss.radius, boss.vx * dt, boss.vy * dt, room, true);

    if (boss.attackCooldown > 0) {
      return;
    }

    const pattern = boss.attackIndex;
    boss.attackIndex += 1;
    boss.attackCooldown = (def.attackCooldown / rageMult) * (0.9 + this.rng() * 0.2);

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
          this.pushHazard({
            id: this.allocId(),
            kind: "fire",
            x: flaskPos.x,
            y: flaskPos.y,
            radius: 36,
            timerSec: 0,
            durationSec: 4.5,
            alive: true,
          });
          this.spawnEnemySpread(boss.x, boss.y, boss.aimAngle, 6, 0.72, 225, 6, "enemy-red");
          break;
        }
      }
      return;
    }

    if (kind === "trigger-smiley") {
      if (pattern % 2 === 0) {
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
      return;
    }

    if (kind === "trigger-shades") {
      if (pattern % 2 === 0) {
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
        // Sweeping 14-bullet cross wave
        this.spawnEnemyRing(boss.x, boss.y, 14, boss.aimAngle, 215, 6.5, "enemy-magenta");
        this.spawnEnemySpread(boss.x, boss.y, boss.aimAngle, 5, 0.45, 265, 6, "enemy-red");
        break;
      }
    }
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
    const playerAirborne = p.isRolling && p.rollElapsedSec <= ROLL_IFRAME_SEC;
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

        // Wall collision (with bounce support)
        const hitLeft = proj.x - proj.radius < WALL_MARGIN_X;
        const hitRight = proj.x + proj.radius > room.width - WALL_MARGIN_X;
        const hitTop = proj.y - proj.radius < WALL_MARGIN_TOP;
        const hitBottom = proj.y + proj.radius > room.height - WALL_MARGIN_BOTTOM;
        if (hitLeft || hitRight || hitTop || hitBottom) {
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
            }
            break;
          }
        }
        if (hitPillar) {
          this.onProjectileSurfaceImpact(proj, events);
          continue;
        }

        if (proj.owner === "enemy") {
          // Flipped tables block enemy bullets and take damage
          let blockedByTable = false;
          for (const table of room.tables) {
            if (table.flipped && !table.broken) {
              if (circleIntersectsBox(proj.x, proj.y, proj.radius, table.box)) {
                table.hp -= 5;
                proj.alive = false;
                blockedByTable = true;
                if (table.hp <= 0) {
                  table.broken = true;
                  this.clearEnemyBulletsInRadius(table.x, table.y, TABLE_FLIP_CLEAR_RADIUS);
                  this.hitstopSec = Math.max(this.hitstopSec, 0.03);
                  events.push({ type: "table-break", x: table.x, y: table.y });
                }
                break;
              }
            }
          }
          if (blockedByTable) {
            continue;
          }

          // Player hit check
          if (!playerAirborne) {
            const hitDist = proj.radius + PLAYER_RADIUS - 3;
            const dx = proj.x - p.x;
            const dy = proj.y - p.y;
            if (dx * dx + dy * dy <= hitDist * hitDist) {
              proj.alive = false;
              this.damagePlayer("Gundead Crossfire", events, PLAYER_HIT_INVULN_SEC);
              if (this.phase !== "playing") {
                break;
              }
            }
          }
        } else {
          // Player bullets vs breakables
          let hitBreakable = false;
          for (const brk of room.breakables) {
            if (brk.broken) {
              continue;
            }
            const breakableKey = -brk.id;
            const alreadyHit = this.piercedTargetIds.get(proj.id);
            if (alreadyHit?.has(breakableKey)) {
              continue;
            }
            const r = proj.radius + BREAKABLE_RADIUS;
            const dx = proj.x - brk.x;
            const dy = proj.y - brk.y;
            if (dx * dx + dy * dy <= r * r) {
              brk.hp -= proj.damage;
              if (brk.hp <= 0) {
                brk.broken = true;
              }
              if (proj.pierceLeft > 0) {
                proj.pierceLeft -= 1;
                if (alreadyHit) {
                  alreadyHit.add(breakableKey);
                } else {
                  this.piercedTargetIds.set(proj.id, new Set<number>([breakableKey]));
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

          // Player bullets vs unopened chests (anti-softlock consolation destruction!)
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
                // Consolation drop: half-heart + 4 casings
                this.pushRoomPickup(room, {
                  id: this.allocId(),
                  kind: "heart-half",
                  x: chest.x - 14,
                  y: chest.y + 18,
                  vx: 0,
                  vy: 0,
                  value: 1,
                  collected: false,
                  ageSec: 0,
                });
                this.pushRoomPickup(room, {
                  id: this.allocId(),
                  kind: "casing",
                  x: chest.x + 14,
                  y: chest.y + 18,
                  vx: 0,
                  vy: 0,
                  value: 4,
                  collected: false,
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
            const alreadyHit = this.piercedTargetIds.get(proj.id);
            if (alreadyHit?.has(enemy.id)) {
              continue;
            }
            const r = proj.radius + enemy.radius;
            const dx = proj.x - enemy.x;
            const dy = proj.y - enemy.y;
            if (dx * dx + dy * dy <= r * r) {
              this.damageEnemy(enemy, proj.damage, proj.vx, proj.vy, events);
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
                  this.piercedTargetIds.set(proj.id, new Set<number>([enemy.id]));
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
    this.clearEnemyBulletsInRadius(x, y, radius);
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
        this.damageEnemy(enemy, splashDamage, dx, dy, events);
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
  ): void {
    if (!enemy.alive) {
      return;
    }
    enemy.hp -= amount;
    enemy.hitFlashSec = 0.085;

    const hitColor = enemy.isBoss
      ? BOSSES[enemy.kind as BossKind].hitColorHex
      : ENEMIES[enemy.kind as EnemyKind].hitColorHex;
    events.push({ type: "enemy-hit", x: enemy.x, y: enemy.y, colorHex: hitColor });

    const mag = Math.hypot(dirX, dirY);
    if (mag > 0.01 && !enemy.isBoss) {
      this.moveEntityWithObstacles(
        enemy,
        enemy.radius,
        (dirX / mag) * 7,
        (dirY / mag) * 7,
        this.getCurrentRoom(),
        !this.enemyFlies(enemy),
      );
    }

    if (enemy.hp <= 0) {
      this.killEnemy(enemy, events);
    }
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

      // Trigger Twins Rage Phase when one twin falls while the other lives
      if (enemy.kind === "trigger-smiley" || enemy.kind === "trigger-shades") {
        const partner = this.enemies.find(
          (other) =>
            other.alive && (other.kind === "trigger-smiley" || other.kind === "trigger-shades"),
        );
        if (partner) {
          partner.enraged = true;
          partner.hp = Math.max(partner.hp, Math.ceil(partner.maxHp * 0.5));
          partner.attackCooldown = 0.4;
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
        ageSec: 0,
      });

      // Special enemy death behaviors
      if (enemy.kind === "blue-shotgun") {
        this.spawnEnemyRing(enemy.x, enemy.y, 8, this.rng() * Math.PI, 195, 6, "enemy-red");
      } else if (enemy.kind === "blobulon") {
        const offsets: readonly (readonly [number, number])[] = [
          [0, -22],
          [0, 22],
        ];
        for (const [ox, oy] of offsets) {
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
    if (this.godMode || p.invulnSec > 0) {
      return;
    }

    if (p.armor > 0) {
      p.armor -= 1;
      // Armor break triggers a defensive mini-Blank clearing nearby bullets
      this.triggerBlankPulse(p.x, p.y, BLANK_RADIUS * 0.6, false, events);
    } else {
      p.halfHearts = Math.max(0, p.halfHearts - 1);
    }

    p.invulnSec = invulnDuration;
    p.hitFlashSec = 0.22;
    this.screenShake = Math.max(this.screenShake, 8);

    const room = this.getCurrentRoom();
    if (room.kind === "boss" && !room.cleared) {
      this.bossTookHit = true;
    }

    if (this.hasPassive("enraging-photo")) {
      p.rageSec = ENRAGING_PHOTO_DURATION_SEC;
      this.refillWeaponSlot(this.getActiveWeaponSlot());
      p.isReloading = false;
    }

    events.push({ type: "player-hit", x: p.x, y: p.y });

    if (p.halfHearts <= 0) {
      this.killedBy = killedByLabel;
      this.phase = "gameover";
    }
  }

  private stepHazards(dt: number, events: SimEvent[]): void {
    const p = this.player;
    const airborne = p.isRolling && p.rollElapsedSec <= ROLL_IFRAME_SEC;

    for (const hazard of this.hazards) {
      if (!hazard.alive) {
        continue;
      }
      hazard.timerSec += dt;
      if (hazard.kind === "fire") {
        if (!airborne && hazard.timerSec >= FIRE_IGNITE_DELAY_SEC) {
          const dx = p.x - hazard.x;
          const dy = p.y - hazard.y;
          if (dx * dx + dy * dy <= (hazard.radius + PLAYER_RADIUS * 0.5) ** 2) {
            this.damagePlayer("Bullet King's Fire", events, PLAYER_HIT_INVULN_SEC);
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

    this.compactHazards();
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
      if (pickup.kind === "casing" && (room.cleared || dist < CASING_MAGNET_RADIUS)) {
        const pull = room.cleared ? 420 : 260;
        if (dist > 0.1) {
          pickup.x += (dx / dist) * pull * dt;
          pickup.y += (dy / dist) * pull * dt;
        }
      }

      // Auto-collect non-pedestal pickups on touch
      if (
        pickup.kind !== "gun-drop" &&
        pickup.kind !== "passive-drop" &&
        dist <= PICKUP_COLLECT_RADIUS
      ) {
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
          return;
        }
        p.halfHearts = Math.min(p.maxHalfHearts, p.halfHearts + 2);
        break;
      case "heart-half":
        if (p.halfHearts >= p.maxHalfHearts) {
          return;
        }
        p.halfHearts = Math.min(p.maxHalfHearts, p.halfHearts + 1);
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
      case "ammo-box":
        if (!this.canUseAmmoRefill()) {
          return;
        }
        this.refillAllNonInfiniteAmmo(0.5);
        this.showBanner("AMMO BOX", "Restored 50% Reserve Ammo", "#22C55E");
        break;
      case "master-round":
        this.grantPassive("master-round");
        break;
      case "gun-drop":
        if (pickup.gunId) {
          this.grantWeapon(pickup.gunId, true);
        }
        break;
      case "passive-drop":
        if (pickup.passiveId) {
          this.grantPassive(pickup.passiveId);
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
    this.roomRevision += 1;

    if (room.kind === "combat") {
      this.score += 100;
      events.push({ type: "room-clear" });
      const dropChance = this.hasPassive("dog-sense") ? 0.62 : 0.36;
      if (this.rng() < dropChance) {
        const dropRoll = this.rng();
        const dropKind: PickupState["kind"] =
          dropRoll < 0.3
            ? "heart-half"
            : dropRoll < 0.5
              ? "key"
              : dropRoll < 0.7
                ? "blank"
                : dropRoll < 0.85
                  ? "ammo-box"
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
          ageSec: 0,
        });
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

      // Guaranteed boss loot gun pedestal + casing shower
      const rarity = pickChestRarity(this.floor.chamber, this.rng);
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
        ageSec: 0,
      });
      this.pushRoomPickup(room, {
        id: this.allocId(),
        kind: "casing",
        x: cx,
        y: cy + 32,
        vx: 0,
        vy: 0,
        value: 20 + this.floor.chamber * 10,
        collected: false,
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
          ageSec: 0,
        });
        this.showBanner("FLAWLESS VICTORY!", "Master Round Awarded — Elevator Open", "#FACC15");
      } else {
        this.showBanner("BOSS DEFEATED!", "Chamber Elevator Unlocked", "#22C55E");
      }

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
  ): void {
    entity.x += dx;
    entity.y += dy;

    clampPosToRoomInPlace(entity, room, radius);

    for (const pillar of room.pillarBoxes) {
      resolveCircleVsRectInPlace(entity, radius, pillar.x, pillar.y, pillar.w, pillar.h);
    }

    for (const table of room.tables) {
      if (!table.broken) {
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
