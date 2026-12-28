import type { GameDebugHandle } from "../../shared/debug.ts";
import {
  ACTIVE_ITEMS,
  BOSSES,
  BOSS_ENCOUNTERS,
  ENEMIES,
  GUNGEONEERS,
  GUNS,
  PASSIVES,
} from "./catalog.ts";
import type { GungeonSimulation } from "./simulation.ts";
import type {
  ActiveItemId,
  AmmonomiconTab,
  BossEncounterId,
  BossKind,
  BreakableKind,
  ChamberNumber,
  EnemyKind,
  GunId,
  GungeoneerId,
  HazardState,
  PassiveId,
  RoomKind,
} from "./types.ts";

export interface GungeonTelemetrySnapshot {
  readonly activeActors: number;
  readonly decalsCount: number;
  readonly summonSigilCount: number;
  readonly roomRedraws: number;
  readonly audioLoadedClips: number;
  readonly audioTotalClips: number;
  readonly cameraZoom?: number;
  readonly chamber?: ChamberNumber;
  readonly bossEncounter?: BossEncounterId;
  readonly corpsesCount?: number;
  readonly activeBeamsCount?: number;
}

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
  openAmmonomicon?(tab?: AmmonomiconTab): void;
  closeAmmonomicon?(): void;
  isAmmonomiconOpen?(): boolean;
  openGunWheel?(open?: boolean): void;
  teleportToKind(kind: RoomKind): boolean;
  teleportToRoom(roomId: number): boolean;
  enterSecretRoom?(): boolean;
  enterShrineRoom?(): boolean;
  enterNpcRoom?(): boolean;
  setChamber(chamber: ChamberNumber): void;
  setPlayerPos(x: number, y: number): void;
  setBreachPosition?(x: number, y: number): void;
  setAimAngle(rad: number): void;
  giveWeapon(gunId: GunId): void;
  givePassive(passiveId: PassiveId): void;
  spawnEnemy(kind: EnemyKind, x: number, y: number): void;
  spawnBoss(): void;
  spawnBossEncounter?(encounter: BossEncounterId): void;
  spawnMimicChest?(x?: number, y?: number): void;
  setCurse?(curse: number): void;
  triggerBurn?(level?: number): void;
  triggerBlank(): void;
  flipNearestTable(): void;
  clearRoom(): void;
  clearBullets(): void;
  triggerGameOver(killedBy?: string): void;
  triggerVictory(): void;
  setGamepadMode(enabled: boolean | null): void;
  syncVisualsNow(): void;
  giveActiveItem(itemId: ActiveItemId): void;
  useActiveItem(): void;
  triggerBossIntro(override?: BossKind | BossEncounterId): void;
  spawnBreakable(kind: BreakableKind, x: number, y: number): void;
  spawnHazard(kind: HazardState["kind"], x: number, y: number, radius?: number): void;
  triggerBelloStrike(): void;
  setSavedHearts(halfHearts: number): void;
  openSecretWall(): void;
  getTelemetry(): GungeonTelemetrySnapshot;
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

function isActiveItemId(value: unknown): value is ActiveItemId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(ACTIVE_ITEMS, value);
}

function isEnemyKind(value: unknown): value is EnemyKind {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(ENEMIES, value);
}

function isBossKind(value: unknown): value is BossKind {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(BOSSES, value);
}

function isBossEncounterId(value: unknown): value is BossEncounterId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(BOSS_ENCOUNTERS, value);
}

function isAmmonomiconTab(value: unknown): value is AmmonomiconTab {
  return (
    value === "equipment" ||
    value === "guns" ||
    value === "items" ||
    value === "enemies" ||
    value === "bosses"
  );
}

function isBreakableKind(value: unknown): value is BreakableKind {
  return (
    value === "barrel" ||
    value === "barrel-explosive" ||
    value === "barrel-water" ||
    value === "barrel-poison" ||
    value === "crate" ||
    value === "pot"
  );
}

function isHazardKind(value: unknown): value is HazardState["kind"] {
  return (
    value === "fire" ||
    value === "water" ||
    value === "poison" ||
    value === "oil" ||
    value === "electric-water" ||
    value === "missile-target" ||
    value === "dragun-pocket"
  );
}

function isRoomKind(value: unknown): value is RoomKind {
  return (
    value === "entry" ||
    value === "combat" ||
    value === "chest" ||
    value === "shop" ||
    value === "boss" ||
    value === "secret" ||
    value === "shrine" ||
    value === "npc"
  );
}

function toChamberNumber(value: unknown): ChamberNumber | null {
  if (!isFiniteNumber(value)) {
    return null;
  }
  const rounded = Math.round(value);
  if (rounded <= 1) return 1;
  if (rounded === 2) return 2;
  if (rounded === 3) return 3;
  if (rounded === 4) return 4;
  return 5;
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
      const activeItemSlot = sim.getActiveItemSlot();
      const telemetry = bridge.getTelemetry();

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
        bossEncounter: sim.floor.bossEncounter,
        roomId: sim.currentRoomId,
        roomKind: room.kind,
        roomCleared: room.cleared,
        roomLocked: room.locked,
        gungeoneer: sim.selectedGungeoneer,
        playerX: Math.round(sim.player.x),
        playerY: Math.round(sim.player.y),
        breachX: Math.round(sim.breach.x),
        breachY: Math.round(sim.breach.y),
        aimAngle: Math.round(sim.player.aimAngle * 1000) / 1000,
        halfHearts: sim.player.halfHearts,
        maxHalfHearts: sim.player.maxHalfHearts,
        armor: sim.player.armor,
        blanks: sim.player.blanks,
        keys: sim.player.keys,
        casings: sim.player.casings,
        curse: Math.round(sim.player.curse * 100) / 100,
        burnMeter: Math.round(sim.player.burnMeter * 100) / 100,
        hegemonyEarned: sim.hegemonyEarned,
        activeGun: activeSlot.gunId,
        clip: activeSlot.clip,
        reserve: Number.isFinite(activeSlot.reserve) ? activeSlot.reserve : "inf",
        previousWeaponIndex: sim.player.previousWeaponIndex,
        activeItem: activeItemSlot?.itemId ?? null,
        activeItemCharge: activeItemSlot ? Math.round(activeItemSlot.chargeCurrent) : 0,
        activeItemMaxCharge: activeItemSlot?.chargeMax ?? 0,
        synergyCount: sim.player.activeSynergies.length,
        belloStrikes: sim.belloStrikes,
        belloShopClosed: sim.belloShopClosed,
        savedHalfHearts: sim.savedHalfHearts,
        decalsCount: room.decals.length,
        corpsesCount: telemetry.corpsesCount ?? room.corpses.length,
        activeBeamsCount: telemetry.activeBeamsCount ?? sim.activeBeams.length,
        summonSigilCount: sim.summonSigils.length,
        cameraZoom: Math.round((telemetry.cameraZoom ?? 1) * 1000) / 1000,
        audioLoadedClips: telemetry.audioLoadedClips,
        audioTotalClips: telemetry.audioTotalClips,
        activeActorCount: telemetry.activeActors,
        isReloading: sim.player.isReloading,
        isRolling: sim.player.isRolling,
        gunWheelOpen: sim.gunWheel.open,
        gunWheelSelectedIndex: sim.gunWheel.selectedIndex,
        ammonomiconOpen: bridge.isAmmonomiconOpen?.() ?? false,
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
        max: 5,
        step: 1,
        presets: [1, 2, 3, 4, 5],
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
        id: "enterSecretRoom",
        label: "Teleport → Secret Room",
        run: () => {
          bridge.enterSecretRoom?.();
        },
      },
      {
        kind: "action",
        id: "enterShrineRoom",
        label: "Teleport → Shrine Room",
        run: () => {
          bridge.enterShrineRoom?.();
        },
      },
      {
        kind: "action",
        id: "enterNpcRoom",
        label: "Teleport → NPC Room",
        run: () => {
          bridge.enterNpcRoom?.();
        },
      },
      {
        kind: "action",
        id: "triggerBossIntro",
        label: "Trigger Boss Intro Card",
        run: () => {
          bridge.triggerBossIntro();
        },
      },
      {
        kind: "action",
        id: "openAmmonomicon",
        label: "Open Pause Ammonomicon",
        run: () => {
          bridge.openAmmonomicon?.("equipment");
        },
      },
      {
        kind: "action",
        id: "openGunWheel",
        label: "Toggle Slow-Mo Gun Wheel",
        run: () => {
          bridge.openGunWheel?.(!sim.gunWheel.open);
        },
      },
      {
        kind: "action",
        id: "spawnMimicChest",
        label: "Spawn Mimic Chest",
        run: () => {
          bridge.spawnMimicChest?.();
        },
      },
      {
        kind: "action",
        id: "useActiveItem",
        label: "Use Active Item",
        run: () => {
          bridge.useActiveItem();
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
        id: "triggerBelloStrike",
        label: "Trigger Bello Strike",
        run: () => {
          bridge.triggerBelloStrike();
        },
      },
      {
        kind: "action",
        id: "openSecretWall",
        label: "Reveal & Open Secret Wall",
        run: () => {
          bridge.openSecretWall();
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
      enterSecretRoom: () => bridge.enterSecretRoom?.() ?? sim.debugEnterSecretRoom(),
      enterShrineRoom: () => bridge.enterShrineRoom?.() ?? bridge.teleportToKind("shrine"),
      enterNpcRoom: () => bridge.enterNpcRoom?.() ?? bridge.teleportToKind("npc"),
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
      setBreachPosition: (x: unknown, y: unknown) => {
        if (isFiniteNumber(x) && isFiniteNumber(y)) {
          if (bridge.setBreachPosition) {
            bridge.setBreachPosition(x, y);
          } else {
            sim.setBreachPosition(x, y);
            bridge.syncVisualsNow();
          }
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
      giveActiveItem: (itemId: unknown) => {
        if (isActiveItemId(itemId)) {
          bridge.giveActiveItem(itemId);
        }
      },
      useActiveItem: () => {
        bridge.useActiveItem();
      },
      spawnEnemy: (kind: unknown, x: unknown, y: unknown) => {
        if (isEnemyKind(kind) && isFiniteNumber(x) && isFiniteNumber(y)) {
          bridge.spawnEnemy(kind, x, y);
        }
      },
      spawnBoss: () => {
        bridge.spawnBoss();
      },
      spawnBossEncounter: (encounter: unknown) => {
        if (isBossEncounterId(encounter)) {
          if (bridge.spawnBossEncounter) {
            bridge.spawnBossEncounter(encounter);
          } else {
            sim.debugSpawnBoss(encounter);
            bridge.syncVisualsNow();
          }
        }
      },
      spawnMimicChest: (x?: unknown, y?: unknown) => {
        const mx = isFiniteNumber(x) ? x : undefined;
        const my = isFiniteNumber(y) ? y : undefined;
        if (bridge.spawnMimicChest) {
          bridge.spawnMimicChest(mx, my);
        } else {
          sim.debugSpawnMimicChest(mx, my);
          bridge.syncVisualsNow();
        }
      },
      setCurse: (curse: unknown) => {
        if (isFiniteNumber(curse)) {
          if (bridge.setCurse) {
            bridge.setCurse(curse);
          } else {
            sim.debugSetCurse(curse);
            bridge.syncVisualsNow();
          }
        }
      },
      triggerBurn: (level?: unknown) => {
        const val = isFiniteNumber(level) ? level : undefined;
        if (bridge.triggerBurn) {
          bridge.triggerBurn(val);
        } else {
          sim.player.burnMeter = Math.max(0, Math.min(1, val ?? 0.72));
          bridge.syncVisualsNow();
        }
      },
      triggerBossIntro: (override?: unknown) => {
        if (isBossEncounterId(override) || isBossKind(override)) {
          bridge.triggerBossIntro(override);
        } else {
          bridge.triggerBossIntro(undefined);
        }
      },
      spawnBreakable: (kind: unknown, x: unknown, y: unknown) => {
        if (isBreakableKind(kind) && isFiniteNumber(x) && isFiniteNumber(y)) {
          bridge.spawnBreakable(kind, x, y);
        }
      },
      spawnHazard: (kind: unknown, x: unknown, y: unknown, radius?: unknown) => {
        if (isHazardKind(kind) && isFiniteNumber(x) && isFiniteNumber(y)) {
          bridge.spawnHazard(kind, x, y, isFiniteNumber(radius) ? radius : undefined);
        }
      },
      triggerBelloStrike: () => {
        bridge.triggerBelloStrike();
      },
      setSavedHearts: (halfHearts: unknown) => {
        if (isFiniteNumber(halfHearts)) {
          bridge.setSavedHearts(Math.max(0, Math.round(halfHearts)));
        }
      },
      openSecretWall: () => {
        bridge.openSecretWall();
      },
      openAmmonomicon: (tab?: unknown) => {
        if (tab === false) {
          bridge.closeAmmonomicon?.();
        } else {
          bridge.openAmmonomicon?.(isAmmonomiconTab(tab) ? tab : undefined);
        }
      },
      closeAmmonomicon: () => {
        bridge.closeAmmonomicon?.();
      },
      openGunWheel: (open?: unknown) => {
        const nextOpen = typeof open === "boolean" ? open : true;
        if (bridge.openGunWheel) {
          bridge.openGunWheel(nextOpen);
        } else {
          sim.openGunWheel(nextOpen);
          bridge.syncVisualsNow();
        }
      },
      getTelemetry: () => {
        const raw = bridge.getTelemetry();
        const room = sim.getCurrentRoom();
        return {
          ...raw,
          cameraZoom: raw.cameraZoom ?? 1,
          chamber: raw.chamber ?? sim.floor.chamber,
          bossEncounter: raw.bossEncounter ?? sim.floor.bossEncounter,
          corpsesCount: raw.corpsesCount ?? room.corpses.length,
          activeBeamsCount: raw.activeBeamsCount ?? sim.activeBeams.length,
        };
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
        if (isFiniteNumber(record["curse"])) {
          sim.debugSetCurse(record["curse"]);
        }
        bridge.syncVisualsNow();
      },
    },
  };
}
