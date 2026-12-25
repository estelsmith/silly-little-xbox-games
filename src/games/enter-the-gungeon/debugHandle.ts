import type { GameDebugHandle } from "../../shared/debug.ts";
import { ENEMIES, GUNGEONEERS, GUNS, PASSIVES } from "./catalog.ts";
import type { GungeonSimulation } from "./simulation.ts";
import type { EnemyKind, GunId, GungeoneerId, PassiveId, RoomKind } from "./types.ts";

export interface GungeonDebugSceneBridge {
  readonly sim: GungeonSimulation;
  isSimFrozen(): boolean;
  setSimFrozen(frozen: boolean): void;
  isDebugPanelPaused(): boolean;
  setDebugPanelPaused(paused: boolean): void;
  areSpritesLoaded(): boolean;
  stepSimulationFrame(dtMs?: number): void;
  selectGungeoneer(id: GungeoneerId): void;
  startRun(id?: GungeoneerId, seed?: number): void;
  resetRun(id?: GungeoneerId, seed?: number): void;
  setPaused(paused: boolean): void;
  togglePause(): void;
  openMap(open?: boolean): void;
  teleportToKind(kind: RoomKind): boolean;
  teleportToRoom(roomId: number): boolean;
  setChamber(chamber: 1 | 2 | 3): void;
  setPlayerPos(x: number, y: number): void;
  setAimAngle(rad: number): void;
  giveWeapon(gunId: GunId): void;
  givePassive(passiveId: PassiveId): void;
  spawnEnemy(kind: EnemyKind, x: number, y: number): void;
  spawnBoss(): void;
  triggerBlank(): void;
  flipNearestTable(): void;
  clearRoom(): void;
  clearBullets(): void;
  triggerGameOver(killedBy?: string): void;
  triggerVictory(): void;
  setGamepadMode(enabled: boolean | null): void;
  syncVisualsNow(): void;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isGungeoneerId(value: unknown): value is GungeoneerId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(GUNGEONEERS, value);
}

function isGunId(value: unknown): value is GunId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(GUNS, value);
}

function isPassiveId(value: unknown): value is PassiveId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(PASSIVES, value);
}

function isEnemyKind(value: unknown): value is EnemyKind {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(ENEMIES, value);
}

function isRoomKind(value: unknown): value is RoomKind {
  return (
    value === "entry" ||
    value === "combat" ||
    value === "chest" ||
    value === "shop" ||
    value === "boss"
  );
}

function toChamberNumber(value: unknown): 1 | 2 | 3 | null {
  if (!isFiniteNumber(value)) {
    return null;
  }
  const rounded = Math.round(value);
  if (rounded <= 1) return 1;
  if (rounded === 2) return 2;
  return 3;
}

export function createGungeonDebugHandle(bridge: GungeonDebugSceneBridge): GameDebugHandle {
  const { sim } = bridge;

  return {
    gameId: "enter-the-gungeon",
    title: "Enter the Gungeon",
    onPanelOpenChange: (open) => {
      bridge.setDebugPanelPaused(open);
    },
    getState: () => {
      const room = sim.getCurrentRoom();
      const activeSlot = sim.getActiveWeaponSlot();
      let enemyCount = 0;
      let bossAlive = false;
      for (const enemy of sim.enemies) {
        if (!enemy.alive) continue;
        enemyCount += 1;
        if (enemy.isBoss) {
          bossAlive = true;
        }
      }
      let bulletCount = 0;
      for (const proj of sim.projectiles) {
        if (proj.alive) {
          bulletCount += 1;
        }
      }

      return {
        phase: sim.phase,
        chamber: sim.floor.chamber,
        roomId: sim.currentRoomId,
        roomKind: room.kind,
        roomCleared: room.cleared,
        roomLocked: room.locked,
        gungeoneer: sim.selectedGungeoneer,
        playerX: Math.round(sim.player.x),
        playerY: Math.round(sim.player.y),
        aimAngle: Math.round(sim.player.aimAngle * 1000) / 1000,
        halfHearts: sim.player.halfHearts,
        maxHalfHearts: sim.player.maxHalfHearts,
        armor: sim.player.armor,
        blanks: sim.player.blanks,
        keys: sim.player.keys,
        casings: sim.player.casings,
        activeGun: activeSlot.gunId,
        clip: activeSlot.clip,
        reserve: Number.isFinite(activeSlot.reserve) ? activeSlot.reserve : "inf",
        isReloading: sim.player.isReloading,
        isRolling: sim.player.isRolling,
        enemyCount,
        bulletCount,
        bossAlive,
        score: Math.floor(sim.score),
        kills: sim.kills,
        masterRounds: sim.masterRounds,
        isPaused: sim.phase === "paused",
        isGameOver: sim.phase === "gameover",
        isVictory: sim.phase === "victory",
        isSimFrozen: bridge.isSimFrozen(),
        isDebugPanelPaused: bridge.isDebugPanelPaused(),
        isGodMode: sim.godMode,
        spritesLoaded: bridge.areSpritesLoaded(),
      };
    },
    controls: [
      {
        kind: "toggle",
        id: "freezeSim",
        label: "Freeze Simulation (no Pause UI)",
        get: () => bridge.isSimFrozen(),
        set: (value) => {
          bridge.setSimFrozen(value);
        },
      },
      {
        kind: "action",
        id: "stepFrame",
        label: "Step 1 Frame (16ms)",
        run: () => {
          bridge.stepSimulationFrame(16);
        },
      },
      {
        kind: "toggle",
        id: "godMode",
        label: "God Mode (Invincible)",
        get: () => sim.godMode,
        set: (value) => {
          sim.godMode = value;
        },
      },
      {
        kind: "number",
        id: "chamber",
        label: "Chamber Floor",
        min: 1,
        max: 3,
        step: 1,
        presets: [1, 2, 3],
        get: () => sim.floor.chamber,
        set: (value) => {
          const chamber = toChamberNumber(value);
          if (chamber !== null) {
            bridge.setChamber(chamber);
          }
        },
      },
      {
        kind: "action",
        id: "startRun",
        label: "Start Run (Breach → Chamber 1)",
        run: () => {
          bridge.startRun();
        },
      },
      {
        kind: "action",
        id: "enterCombatRoom",
        label: "Teleport → Combat Room",
        run: () => {
          bridge.teleportToKind("combat");
        },
      },
      {
        kind: "action",
        id: "enterChestRoom",
        label: "Teleport → Chest Room",
        run: () => {
          bridge.teleportToKind("chest");
        },
      },
      {
        kind: "action",
        id: "enterShopRoom",
        label: "Teleport → Bello's Shop",
        run: () => {
          bridge.teleportToKind("shop");
        },
      },
      {
        kind: "action",
        id: "enterBossRoom",
        label: "Teleport → Boss Room",
        run: () => {
          bridge.teleportToKind("boss");
        },
      },
      {
        kind: "action",
        id: "triggerBlank",
        label: "Trigger Blank Shockwave",
        run: () => {
          bridge.triggerBlank();
        },
      },
      {
        kind: "action",
        id: "flipNearestTable",
        label: "Flip Nearest Table",
        run: () => {
          bridge.flipNearestTable();
        },
      },
      {
        kind: "action",
        id: "openMap",
        label: "Toggle Full Dungeon Map",
        run: () => {
          bridge.openMap(sim.phase !== "map");
        },
      },
      {
        kind: "action",
        id: "clearRoom",
        label: "Clear Current Room",
        run: () => {
          bridge.clearRoom();
        },
      },
      {
        kind: "action",
        id: "clearBullets",
        label: "Clear Active Bullets",
        run: () => {
          bridge.clearBullets();
        },
      },
      {
        kind: "action",
        id: "togglePause",
        label: "Toggle Pause Screen",
        run: () => {
          bridge.togglePause();
        },
      },
      {
        kind: "action",
        id: "triggerGameOver",
        label: "Trigger Game Over",
        run: () => {
          bridge.triggerGameOver();
        },
      },
      {
        kind: "action",
        id: "triggerVictory",
        label: "Trigger Victory",
        run: () => {
          bridge.triggerVictory();
        },
      },
      {
        kind: "action",
        id: "resetRun",
        label: "Reset Run",
        run: () => {
          bridge.resetRun();
        },
      },
    ],
    actions: {
      startGame: (gungeoneerId?: unknown, seed?: unknown) => {
        bridge.startRun(
          isGungeoneerId(gungeoneerId) ? gungeoneerId : undefined,
          isFiniteNumber(seed) ? seed : undefined,
        );
      },
      startRun: (gungeoneerId?: unknown, seed?: unknown) => {
        bridge.startRun(
          isGungeoneerId(gungeoneerId) ? gungeoneerId : undefined,
          isFiniteNumber(seed) ? seed : undefined,
        );
      },
      selectGungeoneer: (gungeoneerId: unknown) => {
        if (isGungeoneerId(gungeoneerId)) {
          bridge.selectGungeoneer(gungeoneerId);
        }
      },
      freezeSim: (frozen?: unknown) => {
        bridge.setSimFrozen(typeof frozen === "boolean" ? frozen : !bridge.isSimFrozen());
      },
      stepFrame: (dtMs?: unknown) => {
        bridge.stepSimulationFrame(isFiniteNumber(dtMs) ? dtMs : 16);
      },
      setGamepadMode: (enabled: unknown) => {
        if (typeof enabled === "boolean") {
          bridge.setGamepadMode(enabled);
        } else if (enabled === null || enabled === "auto") {
          bridge.setGamepadMode(null);
        }
      },
      setInputMode: (mode: unknown) => {
        if (mode === "gamepad" || mode === true) {
          bridge.setGamepadMode(true);
        } else if (mode === "keyboard" || mode === "kbm" || mode === false) {
          bridge.setGamepadMode(false);
        } else if (mode === "auto" || mode === null) {
          bridge.setGamepadMode(null);
        }
      },
      teleportToKind: (kind: unknown) => {
        if (isRoomKind(kind)) {
          return bridge.teleportToKind(kind);
        }
        return false;
      },
      teleportToRoom: (target: unknown) => {
        if (isRoomKind(target)) {
          return bridge.teleportToKind(target);
        }
        if (isFiniteNumber(target)) {
          return bridge.teleportToRoom(Math.floor(target));
        }
        return false;
      },
      enterCombatRoom: () => bridge.teleportToKind("combat"),
      enterChestRoom: () => bridge.teleportToKind("chest"),
      enterShopRoom: () => bridge.teleportToKind("shop"),
      enterBossRoom: () => bridge.teleportToKind("boss"),
      setChamber: (chamber: unknown) => {
        const next = toChamberNumber(chamber);
        if (next !== null) {
          bridge.setChamber(next);
        }
      },
      setPlayerPos: (x: unknown, y: unknown) => {
        if (isFiniteNumber(x) && isFiniteNumber(y)) {
          bridge.setPlayerPos(x, y);
        }
      },
      setAimAngle: (rad: unknown) => {
        if (isFiniteNumber(rad)) {
          bridge.setAimAngle(rad);
        }
      },
      giveWeapon: (gunId: unknown) => {
        if (isGunId(gunId)) {
          bridge.giveWeapon(gunId);
        }
      },
      givePassive: (passiveId: unknown) => {
        if (isPassiveId(passiveId)) {
          bridge.givePassive(passiveId);
        }
      },
      spawnEnemy: (kind: unknown, x: unknown, y: unknown) => {
        if (isEnemyKind(kind) && isFiniteNumber(x) && isFiniteNumber(y)) {
          bridge.spawnEnemy(kind, x, y);
        }
      },
      spawnBoss: () => {
        bridge.spawnBoss();
      },
      triggerBlank: () => {
        bridge.triggerBlank();
      },
      flipNearestTable: () => {
        bridge.flipNearestTable();
      },
      openMap: (open?: unknown) => {
        bridge.openMap(typeof open === "boolean" ? open : true);
      },
      clearRoom: () => {
        bridge.clearRoom();
      },
      clearBullets: () => {
        bridge.clearBullets();
      },
      setPaused: (paused: unknown) => {
        if (typeof paused === "boolean") {
          bridge.setPaused(paused);
        }
      },
      togglePause: () => {
        bridge.togglePause();
      },
      triggerGameOver: (killedBy?: unknown) => {
        bridge.triggerGameOver(typeof killedBy === "string" ? killedBy : undefined);
      },
      triggerVictory: () => {
        bridge.triggerVictory();
      },
      resetRun: (gungeoneerId?: unknown, seed?: unknown) => {
        bridge.resetRun(
          isGungeoneerId(gungeoneerId) ? gungeoneerId : undefined,
          isFiniteNumber(seed) ? seed : undefined,
        );
      },
      setResources: (opts: unknown) => {
        if (typeof opts !== "object" || opts === null) {
          return;
        }
        const record = opts as Record<string, unknown>;
        if (isFiniteNumber(record["halfHearts"])) {
          sim.player.halfHearts = Math.max(
            1,
            Math.min(sim.player.maxHalfHearts, Math.round(record["halfHearts"])),
          );
        }
        if (isFiniteNumber(record["armor"])) {
          sim.player.armor = Math.max(0, Math.round(record["armor"]));
        }
        if (isFiniteNumber(record["blanks"])) {
          sim.player.blanks = Math.max(0, Math.round(record["blanks"]));
        }
        if (isFiniteNumber(record["keys"])) {
          sim.player.keys = Math.max(0, Math.round(record["keys"]));
        }
        if (isFiniteNumber(record["casings"])) {
          sim.player.casings = Math.max(0, Math.round(record["casings"]));
        }
        bridge.syncVisualsNow();
      },
    },
  };
}
