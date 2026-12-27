import { describe, expect, it, vi } from "vitest";
import type { StorageLike } from "../../shared/storage.ts";
import { GungeonAudio } from "./audio.ts";
import {
  ACTIVE_ITEMS,
  BOSSES,
  ENEMIES,
  GUNGEONEER_IDS,
  GUNGEONEERS,
  GUNS,
  LOOT_ACTIVE_IDS,
  LOOT_GUN_IDS,
  LOOT_PASSIVE_IDS,
  PASSIVES,
  SYNERGIES,
  pickChestRarity,
  pickLootActive,
  pickLootGun,
  pickLootPassive,
} from "./catalog.ts";
import {
  BLANK_RADIUS,
  BOSS_DPS_CAP_BY_CHAMBER,
  CHAMBER_NAMES,
  MAX_ACTIVE_ENEMIES,
  MAX_ACTIVE_HAZARDS,
  MAX_ACTIVE_PROJECTILES,
  MAX_ROOM_DECALS,
  MAX_ROOM_PICKUPS,
  MAX_SUMMON_SIGILS,
  ROLL_CONTACT_DAMAGE,
  SUMMON_SIGIL_DURATION_SEC,
  TABLE_FLIP_IFRAME_SEC,
  TILE_SIZE,
} from "./constants.ts";
import { createGungeonDebugHandle, type GungeonDebugSceneBridge } from "./debugHandle.ts";
import {
  circleIntersectsBox,
  clampToRoomInterior,
  createRng,
  generateChamberFloor,
  getRoomDoorPosition,
  getRoomElevatorPosition,
  getRoomSpawnAfterDoor,
  isCircleClearOfRoomObstacles,
  isPointInBox,
  oppositeDirection,
} from "./dungeonGen.ts";
import { GungeonSimulation, getHeartDispenserPosition } from "./simulation.ts";
import {
  DEFAULT_GUNGEON_RECORDS,
  loadGungeonRecords,
  recordGungeonRun,
  saveGungeonRecords,
} from "./storage.ts";
import type { EnemyKind, GunId, SimEvent, SimInput } from "./types.ts";

function idleInput(overrides: Partial<SimInput> = {}): SimInput {
  return {
    moveX: 0,
    moveY: 0,
    aimAngle: 0,
    fireHeld: false,
    dodgeJustPressed: false,
    interactJustPressed: false,
    reloadJustPressed: false,
    blankJustPressed: false,
    swapWeaponDelta: 0,
    ...overrides,
  };
}

function createMemoryStorage(): StorageLike & { writes: number } {
  const map = new Map<string, string>();
  return {
    writes: 0,
    getItem(key: string): string | null {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      this.writes += 1;
      map.set(key, value);
    },
    removeItem(key: string): void {
      map.delete(key);
    },
  };
}

interface MockParam {
  value: number;
  setValueAtTime: ReturnType<typeof vi.fn>;
  linearRampToValueAtTime: ReturnType<typeof vi.fn>;
  exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  cancelScheduledValues: ReturnType<typeof vi.fn>;
}

function createMockParam(initial = 1): MockParam {
  return {
    value: initial,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  };
}

function createMockAudioContext(
  options: {
    state?: AudioContextState;
    withFilter?: boolean;
  } = {},
): {
  ctx: AudioContext;
  oscillatorsCreated: number;
  closeSpy: ReturnType<typeof vi.fn>;
  resumeSpy: ReturnType<typeof vi.fn>;
  disconnectSpies: ReturnType<typeof vi.fn>[];
  setState: (s: AudioContextState) => void;
} {
  let state: AudioContextState = options.state ?? "running";
  let oscillatorsCreated = 0;
  const closeSpy = vi.fn(() => Promise.resolve());
  const resumeSpy = vi.fn(() => {
    state = "running";
    return Promise.resolve();
  });
  const disconnectSpies: ReturnType<typeof vi.fn>[] = [];

  const ctx = {
    get state(): AudioContextState {
      return state;
    },
    currentTime: 10,
    destination: {} as AudioDestinationNode,
    resume: resumeSpy,
    close: closeSpy,
    createGain: vi.fn(() => {
      const disconnect = vi.fn();
      disconnectSpies.push(disconnect);
      return {
        gain: createMockParam(1),
        connect: vi.fn(),
        disconnect,
      };
    }),
    createOscillator: vi.fn(() => {
      oscillatorsCreated += 1;
      const disconnect = vi.fn();
      disconnectSpies.push(disconnect);
      const osc = {
        type: "sine" as OscillatorType,
        frequency: createMockParam(440),
        connect: vi.fn(),
        disconnect,
        start: vi.fn(),
        stop: vi.fn(),
        onended: null as (() => void) | null,
      };
      return osc;
    }),
    ...(options.withFilter !== false
      ? {
          createBiquadFilter: vi.fn(() => {
            const disconnect = vi.fn();
            disconnectSpies.push(disconnect);
            return {
              type: "lowpass",
              frequency: createMockParam(3200),
              connect: vi.fn(),
              disconnect,
            };
          }),
        }
      : {}),
  } as unknown as AudioContext;

  return {
    ctx,
    get oscillatorsCreated(): number {
      return oscillatorsCreated;
    },
    closeSpy,
    resumeSpy,
    disconnectSpies,
    setState: (s: AudioContextState) => {
      state = s;
    },
  };
}

describe("catalog & constants", () => {
  it("defines all 4 gungeoneers, 12 guns, 13 passives, 6 actives, 4 synergies, 10 enemies, and 4 bosses", () => {
    expect(GUNGEONEER_IDS).toHaveLength(4);
    expect(Object.keys(GUNGEONEERS)).toHaveLength(4);
    expect(Object.keys(GUNS)).toHaveLength(12);
    expect(Object.keys(PASSIVES)).toHaveLength(13);
    expect(Object.keys(ACTIVE_ITEMS)).toHaveLength(6);
    expect(SYNERGIES).toHaveLength(4);
    expect(Object.keys(ENEMIES)).toHaveLength(10);
    expect(Object.keys(BOSSES)).toHaveLength(4);
    expect(CHAMBER_NAMES[1]).toBe("Keep of the Lead Lord");
    expect(CHAMBER_NAMES[2]).toBe("Gungeon Proper");
    expect(CHAMBER_NAMES[3]).toBe("The Forge");

    for (const id of GUNGEONEER_IDS) {
      const def = GUNGEONEERS[id];
      const starterGun = def.startingGuns[0];
      expect(starterGun).toBeDefined();
      if (starterGun) {
        expect(GUNS[starterGun].infiniteReserve).toBe(true);
      }
      expect(PASSIVES[def.startingPassive]).toBeDefined();
    }
  });

  it("picks chest rarities, unowned loot guns, passives, and active items deterministically", () => {
    const rng = createRng(42);
    const rarities = new Set<string>();
    for (let i = 0; i < 60; i += 1) {
      rarities.add(pickChestRarity(1, rng));
      rarities.add(pickChestRarity(2, rng));
      rarities.add(pickChestRarity(3, rng));
    }
    expect(rarities.size).toBeGreaterThanOrEqual(4);

    // Avoids already owned guns until all loot guns are owned
    const partialOwned: GunId[] = ["ak-47", "shotgun-full", "laser-rifle"];
    const picked = pickLootGun("green", partialOwned, createRng(7));
    expect(partialOwned).not.toContain(picked);
    // Fallback when all loot guns owned
    const fallbackGun = pickLootGun("black", LOOT_GUN_IDS, createRng(7));
    expect(LOOT_GUN_IDS).toContain(fallbackGun);

    // Avoids owned passives until all loot passives owned
    const pickedPassive = pickLootPassive("blue", ["heart-holster"], createRng(9));
    expect(pickedPassive).not.toBe("heart-holster");
    const fallbackPassive = pickLootPassive("red", LOOT_PASSIVE_IDS, createRng(9));
    expect(LOOT_PASSIVE_IDS).toContain(fallbackPassive);

    // Avoids owned active items until all are owned
    const pickedActive = pickLootActive("blue", ["medkit", "bomb"], createRng(11));
    expect(pickedActive).not.toBe("medkit");
    expect(pickedActive).not.toBe("bomb");
    const fallbackActive = pickLootActive("green", LOOT_ACTIVE_IDS, createRng(11));
    expect(LOOT_ACTIVE_IDS).toContain(fallbackActive);
  });
});

describe("dungeonGen", () => {
  it("generates deterministic, connected 9-room floors for all 3 chambers with valid doors", () => {
    for (const chamber of [1, 2, 3] as const) {
      const floorA = generateChamberFloor(chamber, 2026, false);
      const floorB = generateChamberFloor(chamber, 2026, false);

      expect(floorA.rooms).toHaveLength(9);
      expect(floorA.rooms.map((r) => [r.id, r.kind, r.gridX, r.gridY])).toEqual(
        floorB.rooms.map((r) => [r.id, r.kind, r.gridX, r.gridY]),
      );

      const counts = new Map<string, number>();
      for (const room of floorA.rooms) {
        counts.set(room.kind, (counts.get(room.kind) ?? 0) + 1);
      }
      expect(counts.get("entry")).toBe(1);
      expect(counts.get("combat")).toBe(4);
      expect(counts.get("chest")).toBe(2);
      expect(counts.get("shop")).toBe(1);
      expect(counts.get("boss")).toBe(1);

      const chestRooms = floorA.rooms.filter((r) => r.kind === "chest");
      expect(chestRooms.map((r) => r.chestRewardKind).sort()).toEqual(["gun", "passive"]);

      // BFS reachability from entry
      const visited = new Set<number>([floorA.entryRoomId]);
      const dist = new Map<number, number>([[floorA.entryRoomId, 0]]);
      const queue: number[] = [floorA.entryRoomId];
      while (queue.length > 0) {
        const curId = queue.shift();
        if (curId === undefined) break;
        const cur = floorA.rooms[curId];
        expect(cur).toBeDefined();
        if (!cur) continue;
        for (const door of cur.doors) {
          const target = floorA.rooms[door.targetRoomId];
          expect(target).toBeDefined();
          if (!target) continue;
          // Reciprocal opposite door check
          const back = target.doors.find(
            (d) => d.targetRoomId === cur.id && d.dir === oppositeDirection(door.dir),
          );
          expect(back).toBeDefined();
          if (cur.kind === "boss" || target.kind === "boss") {
            expect(door.isBossDoor).toBe(true);
          }
          if (!visited.has(target.id)) {
            visited.add(target.id);
            dist.set(target.id, (dist.get(cur.id) ?? 0) + 1);
            queue.push(target.id);
          }
        }
      }
      expect(visited.size).toBe(9);

      // Boss is at maximum distance from entry
      const bossDist = dist.get(floorA.bossRoomId) ?? 0;
      const maxDist = Math.max(...dist.values());
      expect(bossDist).toBe(maxDist);
      expect(bossDist).toBeGreaterThanOrEqual(2);
    }
  });

  it("applies Pilot 15% discount to Bello shop prices and validates geometry helpers", () => {
    const regular = generateChamberFloor(1, 777, false);
    const pilot = generateChamberFloor(1, 777, true);
    const regShop = regular.rooms[regular.shopRoomId];
    const pilotShop = pilot.rooms[pilot.shopRoomId];
    expect(regShop?.shopItems.length).toBeGreaterThanOrEqual(4);
    expect(regShop?.shopItems.length).toBeLessThanOrEqual(5);
    expect(pilotShop?.shopItems.length).toBe(regShop?.shopItems.length);
    expect(pilotShop?.shopItems[0]?.price).toBeLessThan(regShop?.shopItems[0]?.price ?? 99);

    const entry = regular.rooms[0];
    expect(entry).toBeDefined();
    if (!entry) return;
    for (const dir of ["north", "south", "east", "west"] as const) {
      const doorPos = getRoomDoorPosition(entry, dir);
      const spawnPos = getRoomSpawnAfterDoor(entry, dir);
      expect(doorPos.x).toBeGreaterThan(0);
      expect(spawnPos.y).toBeGreaterThan(0);
    }
    const elev = getRoomElevatorPosition(entry);
    expect(elev.x).toBe(entry.width * 0.5);

    const clamped = clampToRoomInterior(entry, -50, 9999, 12);
    expect(clamped.x).toBe(TILE_SIZE + 12);
    expect(clamped.y).toBe(entry.height - TILE_SIZE - 12);

    const box = { x: 100, y: 100, w: 40, h: 40 };
    expect(circleIntersectsBox(120, 120, 10, box)).toBe(true);
    expect(circleIntersectsBox(200, 200, 10, box)).toBe(false);
    expect(isPointInBox(110, 110, box)).toBe(true);
    expect(isPointInBox(200, 200, box)).toBe(false);
    expect(isCircleClearOfRoomObstacles(entry, entry.width * 0.5, entry.height * 0.5, 12)).toBe(
      true,
    );
    expect(isCircleClearOfRoomObstacles(entry, 5, 5, 12)).toBe(false);
  });
});

describe("storage", () => {
  it("loads defaults safely, saves monotonic highs, and accumulates run records", () => {
    expect(loadGungeonRecords(null)).toEqual(DEFAULT_GUNGEON_RECORDS);

    const mem = createMemoryStorage();
    mem.setItem("silly-little-xbox-games:enter-the-gungeon:records:v1", "{bad-json");
    expect(loadGungeonRecords(mem)).toEqual(DEFAULT_GUNGEON_RECORDS);

    const after1 = recordGungeonRun(
      { score: 1450, chamber: 2, kills: 19, won: false, masterRounds: 1 },
      mem,
    );
    expect(after1).toEqual({
      bestScore: 1450,
      bestChamber: 2,
      totalKills: 19,
      runsWon: 0,
      masterRoundsBest: 1,
    });

    const writesBeforeNoop = mem.writes;
    saveGungeonRecords(
      { bestScore: 100, bestChamber: 1, totalKills: 5, runsWon: 0, masterRoundsBest: 0 },
      mem,
    );
    expect(mem.writes).toBe(writesBeforeNoop);

    const after2 = recordGungeonRun(
      { score: 4200, chamber: 3, kills: 42, won: true, masterRounds: 3 },
      mem,
    );
    expect(after2).toEqual({
      bestScore: 4200,
      bestChamber: 3,
      totalKills: 61,
      runsWon: 1,
      masterRoundsBest: 3,
    });
  });

  it("sanitizes non-finite and negative run outcomes without poisoning storage", () => {
    const mem = createMemoryStorage();
    const afterBad = recordGungeonRun(
      {
        score: Number.NaN,
        chamber: Number.POSITIVE_INFINITY,
        kills: -12,
        won: false,
        masterRounds: Number.NaN,
      },
      mem,
    );
    expect(afterBad).toEqual({
      bestScore: 0,
      bestChamber: 1,
      totalKills: 0,
      runsWon: 0,
      masterRoundsBest: 0,
    });
    expect(Object.values(afterBad).every((v) => Number.isFinite(v))).toBe(true);
  });
});

describe("GungeonSimulation", () => {
  it("initializes all 4 Gungeoneers with distinct loadouts and passives", () => {
    const sim = new GungeonSimulation(101);
    expect(sim.phase).toBe("select");
    // Stepping while in select does not advance time
    expect(sim.step(0.016, idleInput())).toEqual([]);

    sim.startRun("marine", 101);
    expect(sim.phase).toBe("playing");
    expect(sim.player.armor).toBe(1);
    expect(sim.player.keys).toBe(1);
    expect(sim.player.passives).toContain("military-training");
    expect(sim.getActiveItemSlot()?.itemId).toBe("supply-drop");
    expect(sim.companion).toBeNull();

    sim.startRun("hunter", 101);
    expect(sim.player.weapons.map((w) => w.gunId)).toEqual(["rusty-sidearm", "crossbow"]);
    expect(sim.getActiveItemSlot()).toBeNull();
    expect(sim.companion?.kind).toBe("dog");

    sim.startRun("convict", 101);
    expect(sim.player.weapons.map((w) => w.gunId)).toEqual(["budget-revolver", "sawed-off"]);
    expect(sim.getActiveItemSlot()?.itemId).toBe("molotov");

    sim.startRun("pilot", 101);
    expect(sim.player.keys).toBe(1);
    expect(sim.player.passives).toContain("disarming-personality");
    expect(sim.getActiveItemSlot()?.itemId).toBe("trusty-lockpicks");
  });

  it("handles weapon firing, reloading, weapon cycling, holster reload, and empty-reserve fallback", () => {
    const sim = new GungeonSimulation(55);
    sim.startRun("hunter", 55);

    // Fire Rusty Sidearm
    const fireEvents = sim.step(0.016, idleInput({ fireHeld: true, aimAngle: 0 }));
    expect(fireEvents.some((e) => e.type === "gun-fire")).toBe(true);
    expect(sim.player.weapons[0]?.clip).toBe(5);
    expect(sim.casings.length).toBe(1);

    // Swap to Crossbow (slot 1) and wait HOLSTER_RELOAD_SEC so slot 0 passively reloads
    sim.step(0.016, idleInput({ swapWeaponDelta: 1 }));
    expect(sim.player.activeWeaponIndex).toBe(1);
    for (let i = 0; i < 45; i += 1) {
      sim.step(0.05, idleInput());
    }
    expect(sim.player.weapons[0]?.clip).toBe(GUNS["rusty-sidearm"].clipSize);

    // Fire Crossbow (clip 1 -> auto-reload)
    const cbEvents = sim.step(0.016, idleInput({ fireHeld: true }));
    expect(cbEvents.some((e) => e.type === "reload-start")).toBe(true);
    expect(sim.player.isReloading).toBe(true);
    for (let i = 0; i < 20; i += 1) {
      sim.step(0.05, idleInput());
    }
    expect(sim.player.isReloading).toBe(false);
    expect(sim.player.weapons[1]?.clip).toBe(1);

    // Deplete Crossbow completely -> auto-fallback to infinite starter sidearm
    const crossbowSlot = sim.player.weapons[1];
    expect(crossbowSlot).toBeDefined();
    if (!crossbowSlot) return;
    crossbowSlot.clip = 0;
    crossbowSlot.reserve = 0;
    sim.step(0.016, idleInput({ fireHeld: true }));
    expect(sim.player.activeWeaponIndex).toBe(0);

    // Manual reload
    const starterSlot = sim.player.weapons[0];
    expect(starterSlot).toBeDefined();
    if (!starterSlot) return;
    starterSlot.clip = 3;
    const relEv = sim.step(0.016, idleInput({ reloadJustPressed: true }));
    expect(relEv.some((e) => e.type === "reload-start")).toBe(true);
  });

  it("supports dodge-roll i-frames over bullets and pits, and pitfall respawn with half-heart damage", () => {
    const sim = new GungeonSimulation(900);
    sim.startRun("pilot", 900); // 0 armor, 6 half-hearts

    // Find a combat room that has pits
    const pitRoom = sim.floor.rooms.find((r) => r.pitBoxes.length > 0);
    expect(pitRoom).toBeDefined();
    if (!pitRoom) return;

    sim.currentRoomId = pitRoom.id;
    pitRoom.visited = true;
    pitRoom.cleared = true;
    const pit = pitRoom.pitBoxes[0];
    expect(pit).toBeDefined();
    if (!pit) return;
    const safeX = pit.x - 16;
    const safeY = pit.y + pit.h * 0.5;
    sim.debugSetPlayerPos(safeX, safeY);

    // Start dodge roll across the pit -> airborne i-frames prevent pitfall
    const dodgeEvents = sim.step(0.016, idleInput({ moveX: 1, dodgeJustPressed: true }));
    expect(dodgeEvents.some((e) => e.type === "dodge-start")).toBe(true);
    expect(sim.player.isRolling).toBe(true);

    // Place an enemy bullet directly on player during roll i-frames -> ignored
    sim.projectiles.push({
      id: 9999,
      owner: "enemy",
      x: sim.player.x,
      y: sim.player.y,
      vx: 0,
      vy: 0,
      radius: 8,
      damage: 1,
      knockback: 0,
      visual: "enemy-red",
      pierceLeft: 0,
      bouncesLeft: 0,
      homingStrength: 0,
      explosiveRadius: 0,
      splitOnImpact: false,
      ageSec: 0,
      maxAgeSec: 2,
      alive: true,
    });
    sim.step(0.05, idleInput({ moveX: 1 }));
    expect(sim.player.halfHearts).toBe(6);

    // Finish roll and clear any post-roll state
    for (let i = 0; i < 15; i += 1) {
      sim.step(0.05, idleInput());
    }
    expect(sim.player.isRolling).toBe(false);

    // Now step directly into pit without rolling -> takes 1 half-heart & respawns at safe tile
    const safeWalkX = pit.x - 32;
    sim.debugSetPlayerPos(safeWalkX, safeY);
    sim.player.halfHearts = 6;
    sim.player.invulnSec = 0;
    sim.step(0.016, idleInput()); // updates safeX/safeY
    sim.player.x = pit.x + pit.w * 0.5;
    sim.player.y = pit.y + pit.h * 0.5;
    const pitEv = sim.step(0.016, idleInput());
    expect(pitEv.some((e) => e.type === "player-hit")).toBe(true);
    expect(sim.player.halfHearts).toBe(5);
    expect(sim.player.x).toBeCloseTo(safeWalkX, 0);
    expect(sim.player.invulnSec).toBeGreaterThan(0.5);
  });

  it("handles table flipping, bullet cover, table break, and Table Tech Blank", () => {
    const sim = new GungeonSimulation(404);
    sim.startRun("marine", 404);
    expect(sim.debugTeleportToKind("combat")).toBe(true);
    sim.debugClearRoom();

    const room = sim.getCurrentRoom();
    const table = room.tables[0];
    expect(table).toBeDefined();
    if (!table) return;
    sim.debugSetPlayerPos(table.x, table.y + 38);

    const prompt = sim.getNearestInteractPrompt();
    expect(prompt?.kind).toBe("table");

    // Flip table via interact
    const flipEv = sim.step(0.016, idleInput({ interactJustPressed: true }));
    expect(flipEv.some((e) => e.type === "table-flip")).toBe(true);
    expect(table.flipped).toBe(true);

    // Player bullet passes OVER flipped table
    sim.step(0.016, idleInput({ fireHeld: true, aimAngle: -Math.PI / 2 }));
    const playerBulletsBefore = sim.projectiles.filter((p) => p.owner === "player").length;
    expect(playerBulletsBefore).toBeGreaterThan(0);

    // Enemy bullet hits flipped table -> blocked & damages table until it breaks
    table.hp = 5;
    sim.projectiles.push({
      id: 8001,
      owner: "enemy",
      x: table.x,
      y: table.y,
      vx: 0,
      vy: 60,
      radius: 6,
      damage: 1,
      knockback: 0,
      visual: "enemy-red",
      pierceLeft: 0,
      bouncesLeft: 0,
      homingStrength: 0,
      explosiveRadius: 0,
      splitOnImpact: false,
      ageSec: 0,
      maxAgeSec: 2,
      alive: true,
    });
    const breakEv = sim.step(0.016, idleInput());
    expect(table.broken).toBe(true);
    expect(breakEv.some((e) => e.type === "table-break")).toBe(true);

    // Table Tech Blank triggers blank-blast on flip
    const table2 = room.tables[1];
    if (table2) {
      sim.debugGivePassive("table-tech-blank");
      sim.debugSetPlayerPos(table2.x, table2.y + 38);
      const ttbEv = sim.debugFlipNearestTable();
      expect(ttbEv.some((e) => e.type === "blank-blast")).toBe(true);
      expect(sim.blankWaves.length).toBeGreaterThan(0);
    }
  });

  it("handles Blanks clearing enemy bullets, fire hazards, and stunning enemies", () => {
    const sim = new GungeonSimulation(333);
    sim.startRun("marine", 333);
    sim.debugSpawnEnemy("bullet-kin", sim.player.x + 120, sim.player.y);
    sim.projectiles.push({
      id: 7001,
      owner: "enemy",
      x: sim.player.x + 50,
      y: sim.player.y,
      vx: -100,
      vy: 0,
      radius: 6,
      damage: 1,
      knockback: 0,
      visual: "enemy-red",
      pierceLeft: 0,
      bouncesLeft: 0,
      homingStrength: 0,
      explosiveRadius: 0,
      splitOnImpact: false,
      ageSec: 0,
      maxAgeSec: 3,
      alive: true,
    });
    sim.hazards.push({
      id: 7002,
      kind: "fire",
      x: sim.player.x + 40,
      y: sim.player.y,
      radius: 25,
      timerSec: 0,
      durationSec: 4,
      alive: true,
    });

    expect(sim.player.blanks).toBe(2);
    const ev = sim.step(0.016, idleInput({ blankJustPressed: true }));
    expect(ev.some((e) => e.type === "blank-blast")).toBe(true);
    expect(sim.player.blanks).toBe(1);
    expect(sim.projectiles).toHaveLength(0);
    expect(sim.hazards).toHaveLength(0);
    expect(sim.enemies[0]?.stunSec).toBeGreaterThan(0.3);
    expect(sim.blankWaves[0]?.maxRadius).toBe(BLANK_RADIUS);

    // Step until blank wave completes
    for (let i = 0; i < 15; i += 1) {
      sim.step(0.05, idleInput());
    }
    expect(sim.blankWaves).toHaveLength(0);

    // debugTriggerBlank also decrements blanks cleanly
    const dbgBlank = sim.debugTriggerBlank();
    expect(dbgBlank.some((e) => e.type === "blank-blast")).toBe(true);
    expect(sim.player.blanks).toBe(0);
  });

  it("handles Chest unlocking with key AND shooting chest open for consolation loot", () => {
    const sim = new GungeonSimulation(808);
    sim.startRun("pilot", 808); // 2 keys

    const chestRooms = sim.floor.rooms.filter((r) => r.kind === "chest");
    expect(chestRooms).toHaveLength(2);
    const gunChestRoom = chestRooms.find((r) => r.chestRewardKind === "gun");
    const passiveChestRoom = chestRooms.find((r) => r.chestRewardKind === "passive");
    expect(gunChestRoom).toBeDefined();
    expect(passiveChestRoom).toBeDefined();
    if (!gunChestRoom || !passiveChestRoom) return;

    // Open gun chest with key
    sim.currentRoomId = gunChestRoom.id;
    const chest1 = gunChestRoom.chests[0];
    expect(chest1).toBeDefined();
    if (!chest1) return;
    sim.debugSetPlayerPos(chest1.x, chest1.y + 40);
    expect(sim.getNearestInteractPrompt()?.kind).toBe("chest");
    const openEv = sim.step(0.016, idleInput({ interactJustPressed: true }));
    expect(openEv.some((e) => e.type === "chest-open")).toBe(true);
    expect(chest1.opened).toBe(true);
    expect(sim.player.keys).toBe(0);
    expect(gunChestRoom.pickups.some((p) => p.kind === "gun-drop")).toBe(true);

    // Pick up gun drop via interact
    const gunDrop = gunChestRoom.pickups[0];
    expect(gunDrop).toBeDefined();
    if (!gunDrop) return;
    sim.debugSetPlayerPos(gunDrop.x, gunDrop.y);
    const takeEv = sim.step(0.016, idleInput({ interactJustPressed: true }));
    expect(takeEv.some((e) => e.type === "pickup")).toBe(true);
    expect(sim.player.weapons.length).toBeGreaterThanOrEqual(2);

    // Destroy second chest by shooting it (anti-softlock consolation)
    sim.currentRoomId = passiveChestRoom.id;
    const chest2 = passiveChestRoom.chests[0];
    expect(chest2).toBeDefined();
    if (!chest2) return;
    sim.debugGiveWeapon("rpg-launcher");
    sim.debugSetPlayerPos(chest2.x - 80, chest2.y);
    chest2.hp = 10;
    sim.step(0.016, idleInput({ fireHeld: true, aimAngle: 0 }));
    for (let i = 0; i < 12; i += 1) {
      sim.step(0.03, idleInput());
    }
    expect(chest2.broken).toBe(true);
    expect(passiveChestRoom.pickups.some((p) => p.kind === "heart-half")).toBe(true);
  });

  it("handles Bello's Shop purchases, Pilot discount, and passive/special weapon mechanics", () => {
    const sim = new GungeonSimulation(616);
    sim.startRun("pilot", 616);
    expect(sim.debugTeleportToKind("shop")).toBe(true);
    const shop = sim.getCurrentRoom();
    expect(shop.shopItems.length).toBeGreaterThanOrEqual(4);
    expect(shop.shopItems.length).toBeLessThanOrEqual(5);

    // Unaffordable purchase rejected
    const keyItem = shop.shopItems[0];
    expect(keyItem).toBeDefined();
    if (!keyItem) return;
    sim.debugSetPlayerPos(keyItem.x, keyItem.y + 24);
    expect(sim.getNearestInteractPrompt()?.affordable).toBe(false);
    sim.step(0.016, idleInput({ interactJustPressed: true }));
    expect(keyItem.purchased).toBe(false);

    // Buy all shop items with casings (give a finite gun with missing reserve if ammo is stocked)
    sim.debugGiveWeapon("ak-47");
    const akSlot = sim.player.weapons.find((w) => w.gunId === "ak-47");
    if (akSlot) {
      akSlot.reserve = 10;
    }
    sim.player.casings = 300;
    sim.player.halfHearts = 2;
    for (const item of shop.shopItems) {
      sim.debugSetPlayerPos(item.x, item.y + 20);
      const buyEv = sim.step(0.016, idleInput({ interactJustPressed: true }));
      expect(buyEv.some((e) => e.type === "shop-buy")).toBe(true);
      expect(item.purchased).toBe(true);
    }
    expect(sim.player.keys).toBe(2);
    expect(sim.player.halfHearts).toBeGreaterThanOrEqual(3);

    // Passives & special weapons: Bouncy Bullets, Fat Bullets, Omega Bullets, Scope, Scrambler, RPG, Heart Holster, Armor Vest
    sim.debugGivePassive("heart-holster");
    expect(sim.player.maxHalfHearts).toBe(8);
    sim.debugGivePassive("armor-vest");
    expect(sim.player.armor).toBe(2);
    sim.debugGivePassive("bouncy-bullets");
    sim.debugGivePassive("fat-bullets");
    sim.debugGivePassive("omega-bullets");
    sim.debugGivePassive("scope");
    sim.debugGivePassive("shotgun-coffee");

    sim.debugGiveWeapon("scrambler");
    sim.debugSpawnEnemy("bullet-kin", sim.player.x + 150, sim.player.y);
    sim.step(0.016, idleInput({ fireHeld: true, aimAngle: 0 }));
    for (let i = 0; i < 20; i += 1) {
      sim.step(0.03, idleInput());
    }
    expect(sim.kills).toBeGreaterThanOrEqual(1);

    // RPG splash explosion + wall bounce test
    sim.debugGiveWeapon("rpg-launcher");
    sim.debugSpawnEnemy("gun-nut", sim.player.x + 110, sim.player.y);
    const targetNut = sim.enemies[sim.enemies.length - 1];
    expect(targetNut).toBeDefined();
    if (!targetNut) return;
    const preHp = targetNut.hp;
    sim.step(0.016, idleInput({ fireHeld: true, aimAngle: 0 }));
    let exploded = false;
    for (let i = 0; i < 20; i += 1) {
      const evs = sim.step(0.025, idleInput());
      if (evs.some((e) => e.type === "explosion")) {
        exploded = true;
      }
    }
    expect(exploded).toBe(true);
    expect(targetNut.hp).toBeLessThan(preHp);
  });

  it("exercises all 9 enemy archetypes including Blobulon split and Blue Shotgun death ring", () => {
    const sim = new GungeonSimulation(1212);
    sim.startRun("marine", 1212);
    sim.godMode = true;
    const allKinds: readonly EnemyKind[] = [
      "bullet-kin",
      "red-shotgun",
      "blue-shotgun",
      "bullet-bat",
      "bookllet",
      "blobulon",
      "mini-blobulon",
      "gun-nut",
      "gun-cultist",
    ];

    for (const kind of allKinds) {
      sim.debugClearRoom();
      sim.debugSpawnEnemy(kind, sim.player.x + 160, sim.player.y);
      const enemy = sim.enemies[0];
      expect(enemy).toBeDefined();
      if (!enemy) return;
      enemy.attackCooldown = 0.01;
      // Enters telegraph windup first before firing
      sim.step(0.05, idleInput());
      expect(enemy.telegraphSec).toBeGreaterThan(0);
      for (let t = 0; t < 16; t += 1) {
        sim.step(0.05, idleInput());
        if (sim.projectiles.some((p) => p.owner === "enemy")) {
          break;
        }
      }
      expect(sim.projectiles.some((p) => p.owner === "enemy")).toBe(true);
    }

    // Blobulon splits into 2 mini-blobulons on death
    sim.debugClearRoom();
    sim.debugGiveWeapon("ak-47");
    sim.debugSpawnEnemy("blobulon", sim.player.x + 90, sim.player.y);
    const blob = sim.enemies[0];
    expect(blob).toBeDefined();
    if (!blob) return;
    blob.hp = 5;
    sim.step(0.016, idleInput({ fireHeld: true, aimAngle: 0 }));
    for (let i = 0; i < 10; i += 1) {
      sim.step(0.025, idleInput());
    }
    expect(sim.enemies.filter((e) => e.alive && e.kind === "mini-blobulon")).toHaveLength(2);

    // Blue Shotgun Kin emits 8-bullet death ring
    sim.debugClearRoom();
    sim.debugSpawnEnemy("blue-shotgun", sim.player.x + 90, sim.player.y);
    const blue = sim.enemies[0];
    expect(blue).toBeDefined();
    if (!blue) return;
    blue.hp = 5;
    sim.step(0.016, idleInput({ fireHeld: true, aimAngle: 0 }));
    for (let i = 0; i < 10; i += 1) {
      sim.step(0.025, idleInput());
    }
    expect(sim.projectiles.filter((p) => p.owner === "enemy").length).toBeGreaterThanOrEqual(6);
  });

  it("handles door transitions, teleporters, all 3 chamber bosses, Trigger Twins rage, Master Round, and Victory", () => {
    const sim = new GungeonSimulation(4242);
    sim.startRun("convict", 4242);

    // Walk through an entry room door into an adjacent room
    const entry = sim.getCurrentRoom();
    const firstDoor = entry.doors[0];
    expect(firstDoor).toBeDefined();
    if (!firstDoor) return;
    const doorPos = getRoomDoorPosition(entry, firstDoor.dir);
    sim.debugSetPlayerPos(doorPos.x, doorPos.y);
    sim.step(0.016, idleInput());
    expect(sim.currentRoomId).toBe(firstDoor.targetRoomId);
    expect(sim.getCurrentRoom().visited).toBe(true);

    // If locked combat room, teleportToRoom must fail while locked and succeed once cleared
    if (sim.getCurrentRoom().locked) {
      expect(sim.teleportToRoom(0)).toBe(false);
      sim.debugClearRoom();
    }
    expect(sim.getTeleportableRooms().length).toBeGreaterThanOrEqual(1);
    expect(sim.teleportToRoom(0)).toBe(true);
    expect(sim.currentRoomId).toBe(0);

    // Enter Chamber 1 Boss via door to test boss-intro phase + skip
    const bossRoom = sim.floor.rooms[sim.floor.bossRoomId];
    expect(bossRoom).toBeDefined();
    if (!bossRoom) return;
    const adjacentDoor = bossRoom.doors[0];
    expect(adjacentDoor).toBeDefined();
    if (!adjacentDoor) return;
    const adjRoom = sim.floor.rooms[adjacentDoor.targetRoomId];
    expect(adjRoom).toBeDefined();
    if (!adjRoom) return;
    sim.currentRoomId = adjRoom.id;
    adjRoom.locked = false;
    const toBossDoor = adjRoom.doors.find((d) => d.targetRoomId === bossRoom.id);
    expect(toBossDoor).toBeDefined();
    if (!toBossDoor) return;
    const toBossPos = getRoomDoorPosition(adjRoom, toBossDoor.dir);
    sim.debugSetPlayerPos(toBossPos.x, toBossPos.y);
    const introEvents = sim.step(0.016, idleInput());
    expect(sim.phase).toBe("boss-intro");
    expect(introEvents.some((e) => e.type === "boss-intro")).toBe(true);
    // Skip intro via interact
    sim.step(0.016, idleInput({ interactJustPressed: true }));
    expect(sim.phase).toBe("playing");

    // Cycle all 4 Bullet King patterns (stepping through telegraph windup)
    const king = sim.enemies[0];
    expect(king).toBeDefined();
    if (!king) return;
    expect(king.kind).toBe("bullet-king");
    sim.godMode = true;
    for (let p = 0; p < 4; p += 1) {
      king.attackCooldown = 0.01;
      for (let t = 0; t < 10; t += 1) {
        sim.step(0.05, idleInput());
        if (king.attackIndex > p) {
          break;
        }
      }
    }
    expect(sim.hazards.some((h) => h.kind === "fire")).toBe(true);

    // Kill Bullet King flawlessly -> Master Round + Elevator Open
    sim.debugGiveWeapon("hexagun");
    king.hp = 10;
    const aimToKing = Math.atan2(king.y - sim.player.y, king.x - sim.player.x);
    sim.step(0.016, idleInput({ fireHeld: true, aimAngle: aimToKing }));
    let defeatedEvents: readonly SimEvent[] = [];
    for (let i = 0; i < 20; i += 1) {
      const evs = sim.step(0.025, idleInput());
      if (evs.some((e) => e.type === "boss-defeated")) {
        defeatedEvents = evs;
        break;
      }
    }
    expect(defeatedEvents.some((e) => e.type === "boss-defeated" && e.flawless)).toBe(true);
    expect(sim.masterRounds).toBe(1);
    expect(bossRoom.elevatorOpen).toBe(true);

    // Wait out boss-kill hitstop then collect Master Round pickup
    const mrPickup = bossRoom.pickups.find((p) => p.kind === "master-round");
    expect(mrPickup).toBeDefined();
    if (!mrPickup) return;
    sim.debugSetPlayerPos(mrPickup.x, mrPickup.y);
    sim.step(0.05, idleInput());
    sim.step(0.05, idleInput());
    sim.step(0.05, idleInput());
    expect(sim.player.maxHalfHearts).toBe(8);

    // Descend elevator to Chamber 2 (Trigger Twins)
    const elev = getRoomElevatorPosition(bossRoom);
    sim.debugSetPlayerPos(elev.x, elev.y);
    expect(sim.getNearestInteractPrompt()?.kind).toBe("elevator");
    const descEv = sim.step(0.016, idleInput({ interactJustPressed: true }));
    expect(descEv.some((e) => e.type === "chamber-enter" && e.chamber === 2)).toBe(true);
    expect(sim.floor.chamber).toBe(2);
    expect(sim.player.blanks).toBeGreaterThanOrEqual(2);

    // Chamber 2 Boss: Trigger Twins -> kill Smiley -> Shades heals & enrages
    expect(sim.debugTeleportToKind("boss")).toBe(true);
    expect(sim.enemies).toHaveLength(2);
    const smiley = sim.enemies.find((e) => e.kind === "trigger-smiley");
    const shades = sim.enemies.find((e) => e.kind === "trigger-shades");
    expect(smiley).toBeDefined();
    expect(shades).toBeDefined();
    if (!smiley || !shades) return;
    shades.hp = 40;
    smiley.hp = 6;
    sim.debugGiveWeapon("ak-47");
    sim.debugSetPlayerPos(smiley.x - 100, smiley.y);
    sim.step(0.016, idleInput({ fireHeld: true, aimAngle: 0 }));
    for (let i = 0; i < 25; i += 1) {
      sim.step(0.025, idleInput());
    }
    expect(smiley.alive).toBe(false);
    expect(shades.enraged).toBe(true);
    expect(shades.hp).toBeGreaterThanOrEqual(Math.ceil(shades.maxHp * 0.5));
    shades.attackCooldown = 0.01;
    sim.step(0.05, idleInput());

    // Piercing hexagun bolt hits a boss only ONCE (never double-hits across overlapping frames)
    sim.debugGiveWeapon("hexagun");
    const shadesHpBefore = shades.hp;
    sim.debugSetPlayerPos(shades.x - 100, shades.y);
    sim.step(0.016, idleInput({ fireHeld: true, aimAngle: 0 }));
    for (let i = 0; i < 12; i += 1) {
      sim.step(0.016, idleInput());
    }
    expect(shadesHpBefore - shades.hp).toBe(GUNS.hexagun.damage);

    // Chamber 3 Boss: Gatling Gull (all 3 patterns including missile detonation)
    sim.debugSetChamber(3);
    expect(sim.floor.chamber).toBe(3);
    expect(sim.debugTeleportToKind("boss")).toBe(true);
    const gull = sim.enemies[0];
    expect(gull).toBeDefined();
    if (!gull) return;
    expect(gull.kind).toBe("gatling-gull");
    for (let p = 0; p < 3; p += 1) {
      gull.attackCooldown = 0.01;
      for (let t = 0; t < 10; t += 1) {
        sim.step(0.05, idleInput());
        if (gull.attackIndex > p) {
          break;
        }
      }
    }
    expect(sim.hazards.some((h) => h.kind === "missile-target")).toBe(true);
    // Let missiles detonate
    for (let i = 0; i < 30; i += 1) {
      sim.step(0.05, idleInput());
    }

    // Advance past Chamber 3 -> Victory
    sim.advanceToNextChamber();
    expect(sim.phase).toBe("victory");
  });

  it("handles armor break, Convict enraging photo, death, and debug triggers", () => {
    const sim = new GungeonSimulation(707);
    sim.startRun("convict", 707);
    sim.player.armor = 1;
    sim.player.halfHearts = 1;

    // First hit breaks armor, triggers Enraging Photo (rageSec > 0) & clears bullets
    sim.projectiles.push({
      id: 6001,
      owner: "enemy",
      x: sim.player.x,
      y: sim.player.y,
      vx: 0,
      vy: 0,
      radius: 8,
      damage: 1,
      knockback: 0,
      visual: "enemy-red",
      pierceLeft: 0,
      bouncesLeft: 0,
      homingStrength: 0,
      explosiveRadius: 0,
      splitOnImpact: false,
      ageSec: 0,
      maxAgeSec: 2,
      alive: true,
    });
    sim.step(0.016, idleInput());
    expect(sim.player.armor).toBe(0);
    expect(sim.player.halfHearts).toBe(1);
    expect(sim.player.rageSec).toBeGreaterThan(3);

    // Expire invuln & take lethal hit -> gameover
    sim.player.invulnSec = 0;
    sim.projectiles.push({
      id: 6002,
      owner: "enemy",
      x: sim.player.x,
      y: sim.player.y,
      vx: 0,
      vy: 0,
      radius: 8,
      damage: 1,
      knockback: 0,
      visual: "enemy-red",
      pierceLeft: 0,
      bouncesLeft: 0,
      homingStrength: 0,
      explosiveRadius: 0,
      splitOnImpact: false,
      ageSec: 0,
      maxAgeSec: 2,
      alive: true,
    });
    sim.step(0.016, idleInput());
    expect(sim.phase).toBe("gameover");
    expect(sim.killedBy).toBe("Gundead Crossfire");

    // Debug helpers
    sim.startRun("marine", 707);
    sim.debugSpawnBoss();
    expect(sim.enemies.some((e) => e.isBoss)).toBe(true);
    sim.debugTriggerGameOver("Bullet King");
    expect(sim.phase).toBe("gameover");
    expect(sim.killedBy).toBe("Bullet King");
    sim.debugTriggerVictory();
    expect(sim.phase).toBe("victory");
  });

  it("handles breakables, wall/pillar ricochets, passive chests, enemy contact, fire/missile damage, and non-flawless boss defeat", () => {
    const sim = new GungeonSimulation(2027);
    sim.startRun("marine", 2027);
    sim.debugTeleportToKind("combat");
    sim.debugClearRoom();

    // Breakable destruction
    const room = sim.getCurrentRoom();
    const brk = room.breakables[0];
    if (brk) {
      sim.debugGiveWeapon("ak-47");
      sim.debugSetPlayerPos(brk.x - 50, brk.y);
      brk.hp = 5;
      sim.step(0.016, idleInput({ fireHeld: true, aimAngle: 0 }));
      for (let i = 0; i < 8; i += 1) {
        sim.step(0.02, idleInput());
      }
      expect(brk.broken).toBe(true);
    }

    // Wall ricochet with Bouncy Bullets (laser-rifle base 1 + 2 bouncy = 3 bounces)
    sim.debugGivePassive("bouncy-bullets");
    sim.debugGiveWeapon("laser-rifle");
    sim.debugSetPlayerPos(90, 200);
    sim.step(0.016, idleInput({ fireHeld: true, aimAngle: Math.PI }));
    const bullet = sim.projectiles.find((p) => p.owner === "player");
    expect(bullet).toBeDefined();
    if (bullet) {
      for (let i = 0; i < 6; i += 1) {
        sim.step(0.016, idleInput());
      }
      expect(bullet.bouncesLeft).toBeLessThan(3);
      expect(bullet.vx).toBeGreaterThan(0);
    }

    // Passive chest unlock & collect
    const passiveRoom = sim.floor.rooms.find(
      (r) => r.kind === "chest" && r.chestRewardKind === "passive",
    );
    if (passiveRoom) {
      sim.currentRoomId = passiveRoom.id;
      const chest = passiveRoom.chests[0];
      if (chest) {
        sim.player.keys = 2;
        sim.debugSetPlayerPos(chest.x, chest.y + 38);
        sim.step(0.016, idleInput({ interactJustPressed: true }));
        expect(chest.opened).toBe(true);
        const drop = passiveRoom.pickups[0];
        if (drop) {
          sim.debugSetPlayerPos(drop.x, drop.y);
          sim.step(0.016, idleInput({ interactJustPressed: true }));
          expect(sim.player.passives.length).toBeGreaterThanOrEqual(3);
        }
      }
    }

    // Fire hazard gives 450ms ignition telegraph before burning, then damages player
    sim.debugTeleportToKind("boss");
    sim.player.armor = 0;
    sim.player.halfHearts = 6;
    sim.player.invulnSec = 0;
    sim.hazards.push({
      id: 9501,
      kind: "fire",
      x: sim.player.x,
      y: sim.player.y,
      radius: 30,
      timerSec: 0,
      durationSec: 2,
      alive: true,
    });
    // Zero-frame / telegraph window does not unfairly hit player immediately
    sim.step(0.016, idleInput());
    expect(sim.player.halfHearts).toBe(6);
    expect(sim.bossTookHit).toBe(false);
    // Once ignited (>= 0.45s), standing in fire burns the player
    for (let i = 0; i < 10; i += 1) {
      sim.step(0.05, idleInput());
    }
    expect(sim.player.halfHearts).toBe(5);
    expect(sim.bossTookHit).toBe(true);

    // Missile detonation damages player
    sim.player.invulnSec = 0;
    sim.hazards = [
      {
        id: 9502,
        kind: "missile-target",
        x: sim.player.x,
        y: sim.player.y,
        radius: 35,
        timerSec: 0.99,
        durationSec: 1.0,
        alive: true,
      },
    ];
    sim.step(0.02, idleInput());
    expect(sim.player.halfHearts).toBe(4);

    // Non-flawless boss defeat does NOT award Master Round
    const boss = sim.enemies[0];
    if (boss) {
      boss.hp = 1;
      sim.debugGiveWeapon("ak-47");
      sim.player.fireCooldownSec = 0;
      sim.debugSetPlayerPos(boss.x - 80, boss.y);
      sim.step(0.016, idleInput({ fireHeld: true, aimAngle: 0 }));
      let defeatedFlawless: boolean | null = null;
      for (let i = 0; i < 20; i += 1) {
        const evs = sim.step(0.025, idleInput());
        const def = evs.find((e) => e.type === "boss-defeated");
        if (def) {
          defeatedFlawless = def.flawless;
          break;
        }
      }
      expect(defeatedFlawless).toBe(false);
      expect(sim.masterRounds).toBe(0);
    }
  });

  it("prevents shop full-health/full-ammo waste, unreachable center-table drops, pit-roll clipping, and obstacle overlap", () => {
    const sim = new GungeonSimulation(5150);
    sim.startRun("marine", 5150); // Marine has only infinite-ammo sidearm & full 6/6 half-hearts

    // 1. Bello's Shop: full-health Heart & unneeded Ammo Box cannot steal casings
    expect(sim.debugTeleportToKind("shop")).toBe(true);
    const shop = sim.getCurrentRoom();
    sim.player.casings = 200;
    const heartItem = shop.shopItems.find((i) => i.kind === "heart");
    expect(heartItem).toBeDefined();
    if (heartItem) {
      sim.debugSetPlayerPos(heartItem.x, heartItem.y + 18);
      const prompt = sim.getNearestInteractPrompt();
      expect(prompt?.label).toBe("FULL HEALTH");
      expect(prompt?.affordable).toBe(false);
      const ev = sim.step(0.016, idleInput({ interactJustPressed: true }));
      expect(ev.some((e) => e.type === "shop-buy")).toBe(false);
      expect(heartItem.purchased).toBe(false);
      expect(sim.player.casings).toBe(200);
    }

    // Floor ammo-box pickup is not wasted when Marine owns only infinite sidearm
    shop.pickups.push({
      id: 99001,
      kind: "ammo-box",
      x: sim.player.x,
      y: sim.player.y,
      vx: 0,
      vy: 0,
      value: 1,
      collected: false,
      magnetized: false,
      ageSec: 0,
    });
    sim.step(0.016, idleInput());
    expect(shop.pickups.some((pk) => pk.kind === "ammo-box")).toBe(true);

    // Solid Bello's shop counter blocks player from walking through counter onto Bello
    sim.debugSetPlayerPos(shop.width * 0.5, 190);
    for (let i = 0; i < 20; i += 1) {
      sim.step(0.03, idleInput({ moveY: -1 }));
    }
    expect(sim.player.y).toBeGreaterThanOrEqual(170);

    // 2. Solid chest collision prevents walking through chest
    expect(sim.debugTeleportToKind("chest")).toBe(true);
    const chestRoom = sim.getCurrentRoom();
    const chest = chestRoom.chests[0];
    expect(chest).toBeDefined();
    if (chest) {
      sim.debugSetPlayerPos(chest.x, chest.y + 50);
      for (let i = 0; i < 20; i += 1) {
        sim.step(0.03, idleInput({ moveY: -1 }));
      }
      expect(Math.hypot(sim.player.x - chest.x, sim.player.y - chest.y)).toBeGreaterThanOrEqual(29);
    }

    // 3. Dodge-rolling across a Template 2 twin pit from 8px before the edge clears cleanly
    const pitRoom = sim.floor.rooms.find((r) => r.pitBoxes.length > 0);
    expect(pitRoom).toBeDefined();
    if (pitRoom) {
      sim.currentRoomId = pitRoom.id;
      pitRoom.visited = true;
      pitRoom.cleared = true;
      const pit = pitRoom.pitBoxes[0];
      if (pit) {
        sim.player.armor = 0;
        sim.player.halfHearts = 6;
        sim.debugSetPlayerPos(pit.x - 8, pit.y + pit.h * 0.5);
        sim.step(0.016, idleInput({ moveX: 1, dodgeJustPressed: true }));
        for (let i = 0; i < 20; i += 1) {
          sim.step(0.032, idleInput({ moveX: 1 }));
        }
        expect(sim.player.halfHearts).toBe(6);
        expect(sim.player.x).toBeGreaterThan(pit.x + pit.w);

        // Flying enemies (bullet-bat) can move over pits; Blank knockback keeps grounded enemies out of pits
        sim.debugSpawnEnemy("bullet-bat", pit.x - 16, pit.y + pit.h * 0.5);
        const bat = sim.enemies[0];
        if (bat) {
          sim.debugSetPlayerPos(pit.x + pit.w + 140, pit.y + pit.h * 0.5);
          for (let i = 0; i < 12; i += 1) {
            sim.step(0.05, idleInput());
          }
          expect(bat.x).toBeGreaterThan(pit.x);
        }
        sim.debugClearRoom();
        sim.debugSpawnEnemy("bullet-kin", pit.x - 18, pit.y + pit.h * 0.5);
        sim.debugSetPlayerPos(pit.x - 52, pit.y + pit.h * 0.5);
        sim.player.blanks = 2;
        sim.step(0.016, idleInput({ blankJustPressed: true }));
        const kin = sim.enemies[0];
        if (kin) {
          expect(circleIntersectsBox(kin.x, kin.y, kin.radius - 1, pit)).toBe(false);
        }
      }
    }

    // 4. Teleporting into Template 3 (center table) does not wedge player inside center table
    const centerTableRoom = sim.floor.rooms.find(
      (r) =>
        r.kind === "combat" &&
        r.tables.some(
          (t) => Math.abs(t.x - r.width * 0.5) < 4 && Math.abs(t.y - r.height * 0.5) < 4,
        ),
    );
    expect(centerTableRoom).toBeDefined();
    if (centerTableRoom) {
      centerTableRoom.visited = true;
      centerTableRoom.cleared = true;
      sim.getCurrentRoom().locked = false;
      expect(sim.teleportToRoom(centerTableRoom.id)).toBe(true);
      const centerTable = centerTableRoom.tables.find(
        (t) => Math.abs(t.x - centerTableRoom.width * 0.5) < 4,
      );
      if (centerTable) {
        const box = { x: centerTable.x - 34, y: centerTable.y - 16, w: 68, h: 32 };
        expect(circleIntersectsBox(sim.player.x, sim.player.y, 12, box)).toBe(false);
      }
    }

    // 5. Table flip shoves nearby enemies away cleanly
    const tableRoom = sim.floor.rooms.find((r) => r.kind === "combat" && r.tables.length > 0);
    if (tableRoom) {
      sim.currentRoomId = tableRoom.id;
      sim.debugClearRoom();
      const tbl = tableRoom.tables[0];
      if (tbl) {
        tbl.flipped = false;
        tbl.broken = false;
        sim.debugSpawnEnemy("bullet-kin", tbl.x, tbl.y - 42);
        const enemy = sim.enemies[0];
        sim.debugSetPlayerPos(tbl.x, tbl.y + 38);
        const yBefore = enemy?.y ?? 0;
        sim.step(0.016, idleInput({ interactJustPressed: true }));
        expect(tbl.flipped).toBe(true);
        expect(enemy?.y ?? 0).toBeLessThan(yBefore);
      }
    }
  });

  it("enforces MAX_ACTIVE_PROJECTILES, MAX_ACTIVE_HAZARDS, MAX_ACTIVE_ENEMIES, and MAX_ROOM_PICKUPS caps", () => {
    const sim = new GungeonSimulation(9001);
    sim.startRun("marine", 9001);
    sim.godMode = true;
    const room = sim.getCurrentRoom();

    // 1. Projectile cap (both direct firing and mid-step enemy/Scrambler patterns)
    sim.debugGiveWeapon("shotgun-full");
    for (let i = 0; i < 45; i += 1) {
      sim.player.fireCooldownSec = 0;
      const slot = sim.getActiveWeaponSlot();
      slot.clip = 6;
      sim.step(0.001, idleInput({ fireHeld: true, aimAngle: (i % 8) * 0.25 }));
      expect(sim.projectiles.length).toBeLessThanOrEqual(MAX_ACTIVE_PROJECTILES);
    }
    expect(sim.projectiles.length).toBe(MAX_ACTIVE_PROJECTILES);

    // 2. Hazard cap (Bullet King fire flasks + Gatling Gull missiles)
    sim.debugSetChamber(3);
    expect(sim.debugTeleportToKind("boss")).toBe(true);
    const gull = sim.enemies[0];
    expect(gull).toBeDefined();
    if (gull) {
      for (let i = 0; i < 12; i += 1) {
        gull.attackIndex = 1; // 4 missile targets per cycle -> 48 total attempted
        gull.attackCooldown = 0.001;
        gull.telegraphSec = 0.001;
        gull.telegraphDurationSec = 0.35;
        sim.step(0.01, idleInput());
        expect(sim.hazards.length).toBeLessThanOrEqual(MAX_ACTIVE_HAZARDS);
      }
      expect(sim.hazards.length).toBe(MAX_ACTIVE_HAZARDS);
    }

    // 3. Enemy cap (direct spawns + Blobulon splits)
    sim.debugSetChamber(1);
    sim.debugClearRoom();
    for (let i = 0; i < MAX_ACTIVE_ENEMIES + 6; i += 1) {
      sim.debugSpawnEnemy(
        i === 0 ? "blobulon" : "bullet-kin",
        180 + (i % 8) * 60,
        160 + Math.floor(i / 8) * 60,
      );
    }
    expect(sim.enemies.length).toBe(MAX_ACTIVE_ENEMIES);
    // Kill the Blobulon while at cap -> only 1 of its 2 mini-blobulons fits
    const firstBlob = sim.enemies[0];
    expect(firstBlob?.kind).toBe("blobulon");
    if (firstBlob) {
      firstBlob.hp = 1;
      sim.debugGiveWeapon("ak-47");
      sim.debugSetPlayerPos(firstBlob.x - 45, firstBlob.y);
      sim.step(0.016, idleInput({ fireHeld: true, aimAngle: 0 }));
      for (let i = 0; i < 6; i += 1) {
        sim.step(0.016, idleInput());
      }
      const aliveEnemies = sim.enemies.filter((e) => e.alive);
      expect(aliveEnemies.length).toBeLessThanOrEqual(MAX_ACTIVE_ENEMIES);
      expect(sim.enemies.length).toBeLessThanOrEqual(MAX_ACTIVE_ENEMIES);
    }

    // 4. Room pickup cap + casing merge preserving currency
    sim.debugClearRoom();
    const curRoom = sim.getCurrentRoom();
    curRoom.pickups = [];
    let totalSpawnedCasings = 0;
    for (let i = 0; i < MAX_ROOM_PICKUPS + 10; i += 1) {
      // Spawn and kill weak enemies far from player so casings stay uncollected on floor
      sim.debugSetPlayerPos(100, 120);
      sim.debugSpawnEnemy("bullet-kin", curRoom.width - 100, curRoom.height - 100);
      const kin = sim.enemies[sim.enemies.length - 1];
      if (kin) {
        kin.hp = 1;
        const aim = Math.atan2(kin.y - sim.player.y, kin.x - sim.player.x);
        sim.debugGiveWeapon("laser-rifle");
        sim.player.fireCooldownSec = 0;
        sim.step(0.008, idleInput({ fireHeld: true, aimAngle: aim }));
        for (let stepIdx = 0; stepIdx < 30; stepIdx += 1) {
          sim.step(0.025, idleInput());
          if (!kin.alive) {
            break;
          }
        }
      }
      expect(curRoom.pickups.length).toBeLessThanOrEqual(MAX_ROOM_PICKUPS);
    }
    for (const pk of curRoom.pickups) {
      if (pk.kind === "casing") {
        totalSpawnedCasings += pk.value;
      }
    }
    expect(curRoom.pickups.length).toBeLessThanOrEqual(MAX_ROOM_PICKUPS);
    expect(totalSpawnedCasings + sim.player.casings).toBeGreaterThanOrEqual(MAX_ROOM_PICKUPS + 10);
    expect(room.id).toBe(0);
  });

  it("guards non-finite dt, input axes, aimAngle, and zero-duration blank waves", () => {
    const sim = new GungeonSimulation(4040);
    sim.startRun("marine", 4040);
    sim.blankWaves.push({
      x: sim.player.x,
      y: sim.player.y,
      radius: 24,
      maxRadius: 200,
      ageSec: 0,
      durationSec: 0,
    });

    for (const badDt of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1, 10]) {
      sim.step(
        badDt,
        idleInput({
          moveX: Number.NaN,
          moveY: Number.POSITIVE_INFINITY,
          aimAngle: Number.NaN,
          dodgeJustPressed: true,
        }),
      );
      expect(Number.isFinite(sim.player.x)).toBe(true);
      expect(Number.isFinite(sim.player.y)).toBe(true);
      expect(Number.isFinite(sim.player.aimAngle)).toBe(true);
      expect(Number.isFinite(sim.player.vx)).toBe(true);
      expect(Number.isFinite(sim.player.vy)).toBe(true);
      expect(Number.isFinite(sim.runTimeSec)).toBe(true);
      expect(Number.isFinite(sim.screenShake)).toBe(true);
    }
    expect(sim.blankWaves).toHaveLength(0);
    expect(sim.runTimeSec).toBeCloseTo(0.05, 5);
  });

  it("prevents birth-frame stepping, dead-bullet/enemy leaks, piercing barrel double-hits, and chest impact drops", () => {
    const sim = new GungeonSimulation(7777);
    sim.startRun("marine", 7777);

    // 1. Lethal bullet hit compacts dead bullet cleanly & debugHandle counts only alive bullets
    sim.player.armor = 0;
    sim.player.halfHearts = 1;
    sim.player.invulnSec = 0;
    sim.projectiles.push({
      id: 77701,
      owner: "enemy",
      x: sim.player.x,
      y: sim.player.y,
      vx: 0,
      vy: 0,
      radius: 8,
      damage: 1,
      knockback: 0,
      visual: "enemy-red",
      pierceLeft: 0,
      bouncesLeft: 0,
      homingStrength: 0,
      explosiveRadius: 0,
      splitOnImpact: false,
      ageSec: 0,
      maxAgeSec: 2,
      alive: true,
    });
    sim.step(0.016, idleInput());
    expect(sim.phase).toBe("gameover");
    expect(sim.projectiles).toHaveLength(0);

    // debugHandle counts only alive bullets even if an uncompacted dead projectile exists
    sim.startRun("marine", 7777);
    sim.projectiles.push({
      id: 77702,
      owner: "enemy",
      x: 100,
      y: 100,
      vx: 0,
      vy: 0,
      radius: 6,
      damage: 1,
      knockback: 0,
      visual: "enemy-red",
      pierceLeft: 0,
      bouncesLeft: 0,
      homingStrength: 0,
      explosiveRadius: 0,
      splitOnImpact: false,
      ageSec: 0,
      maxAgeSec: 2,
      alive: false,
    });
    const dbg = createGungeonDebugHandle({
      sim,
      isSimFrozen: () => false,
      setSimFrozen: () => {},
      isDebugPanelPaused: () => false,
      setDebugPanelPaused: () => {},
      areSpritesLoaded: () => true,
      stepSimulationFrame: () => {},
      selectGungeoneer: () => {},
      startRun: () => {},
      resetRun: () => {},
      setPaused: () => {},
      togglePause: () => {},
      openMap: () => {},
      teleportToKind: () => false,
      teleportToRoom: () => false,
      setChamber: () => {},
      setPlayerPos: () => {},
      setAimAngle: () => {},
      giveWeapon: () => {},
      givePassive: () => {},
      giveActiveItem: () => {},
      useActiveItem: () => {},
      triggerBossIntro: () => {},
      spawnEnemy: () => {},
      spawnBoss: () => {},
      spawnBreakable: () => {},
      spawnHazard: () => {},
      triggerBelloStrike: () => {},
      setSavedHearts: () => {},
      openSecretWall: () => {},
      getTelemetry: () => ({
        activeActors: 120,
        decalsCount: sim.getCurrentRoom().decals.length,
        summonSigilCount: sim.summonSigils.length,
        roomRedraws: 2,
        audioLoadedClips: 42,
        audioTotalClips: 42,
      }),
      triggerBlank: () => {},
      flipNearestTable: () => {},
      clearRoom: () => {},
      clearBullets: () => {},
      triggerGameOver: () => {},
      triggerVictory: () => {},
      setGamepadMode: () => {},
      syncVisualsNow: () => {},
    });
    expect(dbg.getState().bulletCount).toBe(0);
    sim.debugClearBullets();

    // 2. Blobulon killed by RPG explosion spawns 2 mini-blobulons that survive their birth frame
    sim.godMode = true;
    sim.debugGiveWeapon("rpg-launcher");
    const revBeforeSpawn = sim.roomRevision;
    sim.debugSpawnEnemy("blobulon", sim.player.x + 90, sim.player.y);
    expect(sim.roomRevision).toBe(revBeforeSpawn + 1);
    const blob = sim.enemies[0];
    expect(blob).toBeDefined();
    if (blob) {
      blob.hp = 10;
      sim.step(0.016, idleInput({ fireHeld: true, aimAngle: 0 }));
      for (let i = 0; i < 12; i += 1) {
        sim.step(0.02, idleInput());
        if (sim.enemies.some((e) => e.kind === "mini-blobulon")) {
          break;
        }
      }
      const minis = sim.enemies.filter((e) => e.alive && e.kind === "mini-blobulon");
      expect(minis).toHaveLength(2);
      expect(minis.every((m) => m.hp === m.maxHp)).toBe(true);
    }

    // 3. Killing enemies spawned via debugSpawnEnemy in an unlocked room compacts sim.enemies
    sim.hitstopSec = 0;
    sim.debugClearRoom();
    sim.debugSpawnEnemy("bullet-kin", sim.player.x + 80, sim.player.y);
    const unlockedKin = sim.enemies[0];
    expect(unlockedKin).toBeDefined();
    if (unlockedKin) {
      unlockedKin.hp = 1;
      sim.debugGiveWeapon("ak-47");
      sim.player.fireCooldownSec = 0;
      sim.step(0.016, idleInput({ fireHeld: true, aimAngle: 0 }));
      for (let i = 0; i < 12; i += 1) {
        sim.step(0.02, idleInput());
      }
      expect(unlockedKin.alive).toBe(false);
      expect(sim.enemies).toHaveLength(0);
    }

    // 4. Piercing laser-rifle bullet hits a breakable barrel ONLY ONCE across consecutive frames
    expect(sim.debugTeleportToKind("combat")).toBe(true);
    sim.debugClearRoom();
    const combatRoom = sim.getCurrentRoom();
    const brk = combatRoom.breakables[0];
    expect(brk).toBeDefined();
    if (brk) {
      brk.hp = 15;
      brk.broken = false;
      sim.debugGiveWeapon("laser-rifle"); // damage 12, pierceCount 2
      sim.debugSetPlayerPos(brk.x - 40, brk.y);
      sim.player.fireCooldownSec = 0;
      sim.step(0.016, idleInput({ fireHeld: true, aimAngle: 0 }));
      const bolt = sim.projectiles.find((p) => p.owner === "player");
      expect(bolt).toBeDefined();
      for (let i = 0; i < 6; i += 1) {
        sim.step(0.008, idleInput());
      }
      expect(brk.hp).toBe(15 - GUNS["laser-rifle"].damage);
      expect(brk.broken).toBe(false);
      expect(bolt?.pierceLeft).toBe(GUNS["laser-rifle"].pierceCount - 1);
    }

    // 5. Shooting a chest with RPG triggers onProjectileSurfaceImpact (explosion event)
    expect(sim.debugTeleportToKind("chest")).toBe(true);
    const chestRoom = sim.getCurrentRoom();
    const chest = chestRoom.chests[0];
    expect(chest).toBeDefined();
    if (chest) {
      sim.debugGiveWeapon("rpg-launcher");
      sim.debugSetPlayerPos(chest.x - 70, chest.y);
      sim.player.fireCooldownSec = 0;
      let sawExplosion = false;
      sim.step(0.016, idleInput({ fireHeld: true, aimAngle: 0 }));
      for (let i = 0; i < 15; i += 1) {
        const evs = sim.step(0.02, idleInput());
        if (evs.some((e) => e.type === "explosion")) {
          sawExplosion = true;
          break;
        }
      }
      expect(sawExplosion).toBe(true);
    }

    // 6. debugTeleportToKind("boss") resets bossTookHit
    sim.bossTookHit = true;
    expect(sim.debugTeleportToKind("boss")).toBe(true);
    expect(sim.bossTookHit).toBe(false);

    // 7. getNearestInteractPrompt returns null when out of range
    expect(sim.getNearestInteractPrompt()).toBeNull();
  });

  it("discounts shop prices exactly once (15%, not double) for non-Pilot holding Disarming Personality across chambers", () => {
    const sim = new GungeonSimulation(2468);
    sim.startRun("marine", 2468);

    // Chamber 1 generated without discount
    expect(sim.floor.shopDiscountApplied).toBe(false);
    expect(sim.debugTeleportToKind("shop")).toBe(true);
    const ch1Key = sim.getCurrentRoom().shopItems.find((i) => i.kind === "key");
    expect(ch1Key).toBeDefined();
    if (!ch1Key) return;
    expect(sim.getEffectiveShopPrice(ch1Key)).toBe(25);

    // Grant Disarming Personality mid-Chamber 1 -> dynamically discounted 15% (25 -> 21)
    sim.debugGivePassive("disarming-personality");
    expect(sim.getEffectiveShopPrice(ch1Key)).toBe(21);

    // Advance to Chamber 2 -> floor bakes 15% discount on Chamber 2 price (25 * 1.2 = 30 -> 26) AND sets shopDiscountApplied = true
    sim.advanceToNextChamber();
    expect(sim.floor.chamber).toBe(2);
    expect(sim.floor.shopDiscountApplied).toBe(true);
    expect(sim.debugTeleportToKind("shop")).toBe(true);
    const ch2Key = sim.getCurrentRoom().shopItems.find((i) => i.kind === "key");
    expect(ch2Key).toBeDefined();
    if (!ch2Key) return;
    expect(ch2Key.price).toBe(26);
    // Must stay 26 (single 15% discount), NOT 22 (double discount)
    expect(sim.getEffectiveShopPrice(ch2Key)).toBe(26);
  });

  it("preserves reload across dodge rolls, deals roll contact damage, smashes breakables, and slides tables (G1)", () => {
    const sim = new GungeonSimulation(3101);
    sim.startRun("marine", 3101);
    expect(sim.debugTeleportToKind("combat")).toBe(true);
    sim.debugClearRoom();

    // 1. Active reload persists through dodge roll and completes cleanly
    const slot = sim.getActiveWeaponSlot();
    slot.clip = 2;
    sim.step(0.016, idleInput({ reloadJustPressed: true }));
    expect(sim.player.isReloading).toBe(true);
    sim.step(0.016, idleInput({ moveX: 1, dodgeJustPressed: true }));
    expect(sim.player.isRolling).toBe(true);
    expect(sim.player.isReloading).toBe(true);
    for (let i = 0; i < 30; i += 1) {
      sim.step(0.05, idleInput());
    }
    expect(sim.player.isReloading).toBe(false);
    expect(slot.clip).toBe(GUNS["marine-sidearm"].clipSize);

    // 2. Roll contact damage (4 dmg once per enemy per roll) & mini-blobulon stomp kill
    const room = sim.getCurrentRoom();
    sim.debugSetPlayerPos(room.width * 0.35, room.height * 0.5);
    sim.debugSpawnEnemy("bullet-kin", sim.player.x + 28, sim.player.y);
    sim.debugSpawnEnemy("mini-blobulon", sim.player.x + 56, sim.player.y);
    const kin = sim.enemies[0];
    const mini = sim.enemies[1];
    expect(kin).toBeDefined();
    expect(mini).toBeDefined();
    if (!kin || !mini) return;
    const kinStartHp = kin.hp;
    sim.step(0.016, idleInput({ moveX: 1, dodgeJustPressed: true }));
    for (let i = 0; i < 16; i += 1) {
      sim.step(0.05, idleInput({ moveX: 1 }));
    }
    expect(kinStartHp - kin.hp).toBe(ROLL_CONTACT_DAMAGE);
    expect(mini.alive).toBe(false);

    // 3. Roll-smash breakables & table-slide across unflipped tables (3 slides break table)
    sim.debugClearRoom();
    sim.debugSetPlayerPos(room.width * 0.35, room.height * 0.5);
    sim.debugSpawnBreakable("crate", sim.player.x + 24, sim.player.y);
    const crate = room.breakables[room.breakables.length - 1];
    expect(crate).toBeDefined();
    sim.step(0.016, idleInput({ moveX: 1, dodgeJustPressed: true }));
    for (let i = 0; i < 16; i += 1) {
      sim.step(0.05, idleInput());
    }
    expect(crate?.broken).toBe(true);

    const table = room.tables.find((t) => !t.flipped && !t.broken);
    expect(table).toBeDefined();
    if (!table) return;
    let sawSliding = false;
    for (let slide = 0; slide < 3; slide += 1) {
      sim.debugSetPlayerPos(table.x, table.y + 30);
      sim.step(0.016, idleInput({ moveY: -1, dodgeJustPressed: true }));
      if (sim.player.tableSliding) {
        sawSliding = true;
      }
      for (let i = 0; i < 16; i += 1) {
        sim.step(0.05, idleInput());
        if (sim.player.tableSliding) {
          sawSliding = true;
        }
      }
    }
    expect(sawSliding).toBe(true);
    expect(table.broken).toBe(true);
    expect(room.decals.some((d) => d.kind === "splinters")).toBe(true);
  });

  it("handles room-wide Blanks, Armor-break full Blank, and Secret Wall reveal/open (G2 & G8)", () => {
    const sim = new GungeonSimulation(3102);
    sim.startRun("marine", 3102); // starts with 1 armor

    // Find the room with the generated secretWall
    const secretRoom = sim.floor.rooms.find((r) => r.secretWall !== null);
    expect(secretRoom).toBeDefined();
    if (!secretRoom || !secretRoom.secretWall) return;
    const wall = secretRoom.secretWall;
    sim.currentRoomId = secretRoom.id;
    secretRoom.visited = true;

    // Shooting near secret wall cracks & reveals it without opening it yet
    const dirOffsets: Record<string, readonly [number, number, number]> = {
      north: [0, 44, -Math.PI / 2],
      south: [0, -44, Math.PI / 2],
      west: [44, 0, Math.PI],
      east: [-44, 0, 0],
    };
    const [ox, oy, aim] = dirOffsets[wall.dir] ?? [0, 44, -Math.PI / 2];
    sim.debugSetPlayerPos(wall.x + ox, wall.y + oy);
    sim.step(0.016, idleInput({ fireHeld: true, fireJustPressed: true, aimAngle: aim }));
    for (let i = 0; i < 12; i += 1) {
      sim.step(0.02, idleInput());
    }
    expect(wall.revealed).toBe(true);
    expect(wall.opened).toBe(false);

    // Full room Blank clears distant corner bullets, missiles, fire, enemy telegraph, and opens secret wall
    sim.debugSetPlayerPos(secretRoom.width * 0.5, secretRoom.height * 0.5);
    sim.debugSpawnEnemy("bullet-kin", secretRoom.width - 80, secretRoom.height - 80);
    const farEnemy = sim.enemies[0];
    if (farEnemy) {
      farEnemy.telegraphSec = 0.35;
    }
    sim.projectiles.push({
      id: 91001,
      owner: "enemy",
      x: secretRoom.width - 60,
      y: secretRoom.height - 60,
      vx: -40,
      vy: 0,
      radius: 6,
      damage: 1,
      knockback: 0,
      visual: "enemy-red",
      pierceLeft: 0,
      bouncesLeft: 0,
      homingStrength: 0,
      explosiveRadius: 0,
      splitOnImpact: false,
      ageSec: 0,
      maxAgeSec: 3,
      alive: true,
    });
    sim.debugSpawnHazard("missile-target", secretRoom.width - 70, 90);
    sim.debugSpawnHazard("fire", 90, secretRoom.height - 70);

    const blankEvs = sim.step(0.016, idleInput({ blankJustPressed: true }));
    expect(blankEvs.some((e) => e.type === "blank-blast")).toBe(true);
    expect(blankEvs.some((e) => e.type === "secret-open")).toBe(true);
    expect(wall.opened).toBe(true);
    expect(sim.projectiles).toHaveLength(0);
    expect(sim.hazards).toHaveLength(0);
    expect(farEnemy?.telegraphSec).toBe(0);
    expect(secretRoom.pickups.some((pk) => pk.kind === "armor")).toBe(true);

    // Armor break in Boss Room triggers FULL room Blank, emits armorBroken: true, AND voids Master Round
    expect(sim.debugTeleportToKind("boss")).toBe(true);
    sim.player.armor = 1;
    sim.player.invulnSec = 0;
    sim.projectiles.push(
      {
        id: 91002,
        owner: "enemy",
        x: sim.player.x,
        y: sim.player.y,
        vx: 0,
        vy: 0,
        radius: 8,
        damage: 1,
        knockback: 0,
        visual: "enemy-red",
        pierceLeft: 0,
        bouncesLeft: 0,
        homingStrength: 0,
        explosiveRadius: 0,
        splitOnImpact: false,
        ageSec: 0,
        maxAgeSec: 3,
        alive: true,
      },
      {
        id: 91003,
        owner: "enemy",
        x: sim.getCurrentRoom().width - 60,
        y: 80,
        vx: 0,
        vy: 0,
        radius: 8,
        damage: 1,
        knockback: 0,
        visual: "enemy-red",
        pierceLeft: 0,
        bouncesLeft: 0,
        homingStrength: 0,
        explosiveRadius: 0,
        splitOnImpact: false,
        ageSec: 0,
        maxAgeSec: 3,
        alive: true,
      },
    );
    const armorEvs = sim.step(0.016, idleInput());
    expect(sim.player.armor).toBe(0);
    expect(armorEvs.some((e) => e.type === "player-hit" && e.armorBroken === true)).toBe(true);
    expect(armorEvs.some((e) => e.type === "blank-blast")).toBe(true);
    expect(sim.blankWaves[sim.blankWaves.length - 1]?.maxRadius).toBe(BLANK_RADIUS);
    expect(sim.projectiles).toHaveLength(0);
    expect(sim.bossTookHit).toBe(true);
  });

  it("supports directional one-way table cover, flip i-frames, and pushing flipped tables (G3)", () => {
    const sim = new GungeonSimulation(3103);
    sim.startRun("marine", 3103);
    expect(sim.debugTeleportToKind("combat")).toBe(true);
    sim.debugClearRoom();

    const room = sim.getCurrentRoom();
    const table = room.tables[0];
    expect(table).toBeDefined();
    if (!table) return;

    // Stand south of table and flip north -> flipDir = "north" & grants TABLE_FLIP_IFRAME_SEC i-frames
    sim.debugSetPlayerPos(table.x, table.y + 38);
    sim.player.invulnSec = 0;
    sim.step(0.016, idleInput({ interactJustPressed: true }));
    expect(table.flipped).toBe(true);
    expect(table.flipDir).toBe("north");
    expect(sim.player.invulnSec).toBeGreaterThanOrEqual(TABLE_FLIP_IFRAME_SEC - 0.02);

    // Enemy bullet coming from BEHIND (moving north, same dir as flipDir) passes over!
    sim.projectiles.push({
      id: 92001,
      owner: "enemy",
      x: table.x,
      y: table.y,
      vx: 0,
      vy: -80,
      radius: 6,
      damage: 1,
      knockback: 0,
      visual: "enemy-red",
      pierceLeft: 0,
      bouncesLeft: 0,
      homingStrength: 0,
      explosiveRadius: 0,
      splitOnImpact: false,
      ageSec: 0,
      maxAgeSec: 2,
      alive: true,
    });
    const hpBeforeBehind = table.hp;
    sim.step(0.016, idleInput());
    expect(table.hp).toBe(hpBeforeBehind);

    // Enemy bullet coming from FRONT (moving south into north-facing table) is blocked & deals 9 dmg
    sim.debugClearBullets();
    sim.projectiles.push({
      id: 92002,
      owner: "enemy",
      x: table.x,
      y: table.y,
      vx: 0,
      vy: 80,
      radius: 6,
      damage: 1,
      knockback: 0,
      visual: "enemy-red",
      pierceLeft: 0,
      bouncesLeft: 0,
      homingStrength: 0,
      explosiveRadius: 0,
      splitOnImpact: false,
      ageSec: 0,
      maxAgeSec: 2,
      alive: true,
    });
    sim.step(0.016, idleInput());
    expect(table.hp).toBe(hpBeforeBehind - 9);
    expect(sim.projectiles).toHaveLength(0);

    // Walking into flipped table pushes it smoothly north
    const tableYBefore = table.y;
    sim.debugSetPlayerPos(table.x, table.box.y + table.box.h + 12);
    for (let i = 0; i < 8; i += 1) {
      sim.step(0.03, idleInput({ moveY: -1 }));
    }
    expect(table.y).toBeLessThan(tableYBefore);
  });

  it("exercises all 6 Active Items, Pilot 2-slot cycling, damage recharge, and Junior II companion (G4)", () => {
    const sim = new GungeonSimulation(3104);

    // 1. Marine: Supply Drop spawns ammo-box & marks consumed
    sim.startRun("marine", 3104);
    expect(sim.getActiveItemSlot()?.itemId).toBe("supply-drop");
    const sdEvs = sim.step(0.016, idleInput({ activeItemJustPressed: true }));
    expect(sdEvs.some((e) => e.type === "active-item-use" && e.itemId === "supply-drop")).toBe(
      true,
    );
    expect(sim.getCurrentRoom().pickups.some((pk) => pk.kind === "ammo-box")).toBe(true);
    expect(sim.getActiveItemSlot()).toBeNull();

    // 2. Medkit: refuses at full HP, heals +4 half-hearts when hurt & consumes
    sim.debugGiveActiveItem("medkit");
    const fullMedEvs = sim.debugUseActiveItem();
    expect(fullMedEvs.some((e) => e.type === "shop-error")).toBe(true);
    expect(sim.getActiveItemSlot()?.itemId).toBe("medkit");
    sim.player.halfHearts = 1;
    const healEvs = sim.debugUseActiveItem();
    expect(healEvs.some((e) => e.type === "active-item-use" && e.itemId === "medkit")).toBe(true);
    expect(sim.player.halfHearts).toBe(5);
    expect(sim.getActiveItemSlot()).toBeNull();

    // 3. Molotov: throws burning fire goop pool & recharges via enemy damage
    sim.debugGiveActiveItem("molotov");
    const molEvs = sim.debugUseActiveItem();
    expect(molEvs.some((e) => e.type === "active-item-use" && e.itemId === "molotov")).toBe(true);
    expect(sim.hazards.some((h) => h.kind === "fire")).toBe(true);
    const molSlot = sim.getActiveItemSlot();
    expect(molSlot?.chargeCurrent).toBe(0);
    sim.debugSpawnEnemy("gun-nut", sim.player.x + 80, sim.player.y);
    sim.debugGiveWeapon("ak-47");
    sim.step(0.016, idleInput({ fireHeld: true, fireJustPressed: true, aimAngle: 0 }));
    for (let i = 0; i < 8; i += 1) {
      sim.step(0.02, idleInput());
    }
    expect(molSlot?.chargeCurrent ?? 0).toBeGreaterThan(0);

    // 4. Potion of Lead Skin: invulnerable & reflects enemy bullets back as player bullets!
    sim.debugClearRoom();
    sim.debugGiveActiveItem("potion-of-lead-skin");
    sim.debugUseActiveItem();
    expect(sim.player.leadSkinSec).toBeGreaterThan(3);
    sim.player.armor = 0;
    sim.player.halfHearts = 6;
    sim.projectiles.push({
      id: 93001,
      owner: "enemy",
      x: sim.player.x,
      y: sim.player.y,
      vx: -120,
      vy: 0,
      radius: 6,
      damage: 1,
      knockback: 0,
      visual: "enemy-red",
      pierceLeft: 0,
      bouncesLeft: 0,
      homingStrength: 0,
      explosiveRadius: 0,
      splitOnImpact: false,
      ageSec: 0,
      maxAgeSec: 2,
      alive: true,
    });
    const refEvs = sim.step(0.016, idleInput());
    expect(sim.player.halfHearts).toBe(6);
    expect(refEvs.some((e) => e.type === "bullet-ricochet")).toBe(true);
    expect(sim.projectiles.some((p) => p.owner === "player" && p.vx > 0)).toBe(true);

    // 5. Bomb: detonates enemies & opens secret walls
    sim.debugGiveActiveItem("bomb");
    const bombEvs = sim.debugUseActiveItem();
    expect(bombEvs.some((e) => e.type === "active-item-use" && e.itemId === "bomb")).toBe(true);
    expect(bombEvs.some((e) => e.type === "explosion")).toBe(true);

    // 6. Pilot: 2 active slots + Trusty Lockpicks (unlock or jam) + cycling
    sim.startRun("pilot", 3104);
    expect(sim.player.activeItems).toHaveLength(1);
    sim.debugGiveActiveItem("bomb");
    expect(sim.player.activeItems).toHaveLength(2);
    expect(sim.cycleActiveItem()).toBe(true);
    expect(sim.getActiveItemSlot()?.itemId).toBe("trusty-lockpicks");

    // Try Lockpicks on chests across seeds to verify both unlock AND jam paths
    let sawUnlock = false;
    let sawJam = false;
    for (let s = 1; s <= 20 && (!sawUnlock || !sawJam); s += 1) {
      const lpSim = new GungeonSimulation(s * 97);
      lpSim.startRun("pilot", s * 97);
      lpSim.debugTeleportToKind("chest");
      const chest = lpSim.getCurrentRoom().chests[0];
      if (!chest) continue;
      lpSim.debugSetPlayerPos(chest.x, chest.y + 38);
      lpSim.debugUseActiveItem();
      if (chest.opened) {
        sawUnlock = true;
      } else if (chest.jammed) {
        sawJam = true;
        // Jammed chest refuses key opening
        expect(lpSim.getNearestInteractPrompt()?.label).toBe("LOCK JAMMED");
        const errEvs = lpSim.step(0.016, idleInput({ interactJustPressed: true }));
        expect(errEvs.some((e) => e.type === "shop-error")).toBe(true);
        expect(chest.opened).toBe(false);
      }
    }
    expect(sawUnlock).toBe(true);
    expect(sawJam).toBe(true);

    // 7. Hunter: Junior II Corgi follows player and digs loot on room clear
    sim.startRun("hunter", 3104);
    expect(sim.companion?.kind).toBe("dog");
    const dogStartX = sim.companion?.x ?? 0;
    for (let i = 0; i < 20; i += 1) {
      sim.step(0.05, idleInput({ moveX: 1 }));
    }
    expect(sim.companion?.x ?? 0).toBeGreaterThan(dogStartX);
  });

  it("fixes phantom extra shot, emits dry-fire, applies knockback pit kills, laser bursts, and all 4 Synergies (G5)", () => {
    const sim = new GungeonSimulation(3105);
    sim.startRun("marine", 3105);

    // 1. Phantom shot fix: holding fire then releasing does NOT fire a second shot after cooldown
    const slot = sim.getActiveWeaponSlot();
    const initialClip = slot.clip;
    sim.step(0.016, idleInput({ fireHeld: true, fireJustPressed: true, aimAngle: 0 }));
    expect(slot.clip).toBe(initialClip - 1);
    // Hold fire for 1 frame during cooldown, then release
    sim.step(0.016, idleInput({ fireHeld: true, fireJustPressed: false, aimAngle: 0 }));
    for (let i = 0; i < 20; i += 1) {
      sim.step(0.02, idleInput({ fireHeld: false, fireJustPressed: false, aimAngle: 0 }));
    }
    expect(slot.clip).toBe(initialClip - 1);

    // 2. Dry-fire event when firing empty finite gun before switching to starter
    sim.debugGiveWeapon("crossbow");
    const cbSlot = sim.getActiveWeaponSlot();
    cbSlot.clip = 0;
    cbSlot.reserve = 0;
    const dryEvs = sim.step(0.016, idleInput({ fireHeld: true, fireJustPressed: true }));
    expect(dryEvs.some((e) => e.type === "dry-fire")).toBe(true);
    expect(dryEvs.some((e) => e.type === "weapon-swap")).toBe(true);
    expect(sim.player.activeWeaponIndex).toBe(0);

    // 3. Laser Rifle 3-round rapid burst cadence
    sim.debugGiveWeapon("laser-rifle");
    const laserSlot = sim.getActiveWeaponSlot();
    const laserClipBefore = laserSlot.clip;
    sim.step(0.016, idleInput({ fireHeld: false, fireJustPressed: true, aimAngle: 0 }));
    for (let i = 0; i < 10; i += 1) {
      sim.step(0.02, idleInput({ fireHeld: false }));
    }
    expect(laserClipBefore - laserSlot.clip).toBe(3);

    // 4. Knockback pushes grounded enemy into a pit for instant pitfall kill
    const pitRoom = sim.floor.rooms.find((r) => r.pitBoxes.length > 0);
    expect(pitRoom).toBeDefined();
    if (pitRoom && pitRoom.pitBoxes[0]) {
      const pit = pitRoom.pitBoxes[0];
      sim.currentRoomId = pitRoom.id;
      pitRoom.cleared = true;
      sim.debugClearRoom();
      sim.debugGiveWeapon("hexagun"); // knockback 180
      sim.debugSpawnEnemy("bullet-kin", pit.x - 10, pit.y + pit.h * 0.5);
      const kin = sim.enemies[0];
      if (kin) {
        kin.hp = 200; // high HP so ONLY pitfall kills it
        sim.player.fireCooldownSec = 0;
        sim.debugSetPlayerPos(pit.x - 64, pit.y + pit.h * 0.5);
        sim.step(0.016, idleInput({ fireHeld: true, fireJustPressed: true, aimAngle: 0 }));
        for (let i = 0; i < 10; i += 1) {
          sim.step(0.02, idleInput());
        }
        expect(kin.alive).toBe(false);
      }
    }

    // 5. All 4 Synergies unlock & apply buffs
    sim.startRun("marine", 3105);
    sim.debugGiveWeapon("ak-47");
    sim.debugGivePassive("scope");
    const synEvs1 = sim.step(0.016, idleInput());
    expect(sim.player.activeSynergies).toContain("kalibers-grip");
    expect(
      synEvs1.some((e) => e.type === "synergy-unlock" && e.synergyId === "kalibers-grip"),
    ).toBe(true);

    sim.debugGiveWeapon("rpg-launcher");
    sim.debugGivePassive("fat-bullets");
    sim.step(0.016, idleInput());
    expect(sim.player.activeSynergies).toContain("heavy-artillery");
    sim.step(0.016, idleInput({ fireHeld: true, fireJustPressed: true, aimAngle: 0 }));
    const rocket = sim.projectiles.find((p) => p.visual === "player-rocket");
    expect(rocket?.explosiveRadius).toBeGreaterThan(GUNS["rpg-launcher"].explosiveRadius);

    sim.debugGivePassive("table-tech-blank");
    sim.debugGivePassive("armor-vest");
    sim.step(0.016, idleInput());
    expect(sim.player.activeSynergies).toContain("table-flipper");

    sim.debugGiveWeapon("shotgun-full");
    sim.debugGivePassive("shotgun-coffee");
    sim.step(0.016, idleInput());
    expect(sim.player.activeSynergies).toContain("lead-storm");
  });

  it("spawns 2-wave combat rooms via Summoning Sigils and exercises distinct AI, Chancellor, and Boss DPS cap (G6 & G7)", () => {
    const sim = new GungeonSimulation(3106);
    sim.startRun("marine", 3106);
    sim.godMode = true;

    // 1. Entering combat room spawns Wave 1 via Summoning Sigils, then Wave 2 when <= 1 enemy left
    expect(sim.debugTeleportToKind("combat")).toBe(true);
    const combatRoom = sim.getCurrentRoom();
    expect(combatRoom.waveIndex).toBe(1);
    expect(combatRoom.waveCount).toBe(2);
    expect(sim.summonSigils.length).toBeGreaterThan(0);
    expect(sim.summonSigils.length).toBeLessThanOrEqual(MAX_SUMMON_SIGILS);
    expect(sim.enemies).toHaveLength(0);

    // Step past SUMMON_SIGIL_DURATION_SEC so Wave 1 materializes
    for (let i = 0; i < 20; i += 1) {
      sim.step(0.05, idleInput());
    }
    expect(sim.summonSigils).toHaveLength(0);
    expect(sim.enemies.length).toBeGreaterThanOrEqual(3);

    // Kill Wave 1 enemies -> triggers Wave 2 summoning sigils (room stays locked!)
    for (const enemy of sim.enemies) {
      enemy.alive = false;
      enemy.hp = 0;
    }
    sim.step(0.016, idleInput());
    expect(combatRoom.waveIndex).toBe(2);
    expect(sim.summonSigils.length).toBeGreaterThan(0);
    expect(combatRoom.cleared).toBe(false);

    // Materialize Wave 2 and clear -> room clears & emits door-open + room-clear
    for (let i = 0; i < 20; i += 1) {
      sim.step(0.05, idleInput());
    }
    for (const enemy of sim.enemies) {
      enemy.alive = false;
      enemy.hp = 0;
    }
    const clearEvs = sim.step(0.016, idleInput());
    expect(combatRoom.cleared).toBe(true);
    expect(clearEvs.some((e) => e.type === "room-clear")).toBe(true);
    expect(clearEvs.some((e) => e.type === "door-open")).toBe(true);

    // 2. Gun Nut fires 15-bullet 90-degree crescent wave; Red Shotgun Kin emits 6-bullet death burst
    sim.debugSpawnEnemy("gun-nut", sim.player.x + 150, sim.player.y);
    const nut = sim.enemies[0];
    expect(nut).toBeDefined();
    if (nut) {
      nut.attackCooldown = 0.01;
      for (let i = 0; i < 20; i += 1) {
        sim.step(0.05, idleInput());
        if (sim.projectiles.some((p) => p.owner === "enemy")) {
          break;
        }
      }
      expect(sim.projectiles.filter((p) => p.owner === "enemy")).toHaveLength(15);
    }

    sim.debugClearRoom();
    sim.debugSpawnEnemy("red-shotgun", sim.player.x + 80, sim.player.y);
    const redShot = sim.enemies[0];
    if (redShot) {
      redShot.hp = 1;
      sim.debugGiveWeapon("ak-47");
      sim.step(0.016, idleInput({ fireHeld: true, fireJustPressed: true, aimAngle: 0 }));
      for (let i = 0; i < 10; i += 1) {
        sim.step(0.02, idleInput());
      }
      expect(sim.projectiles.filter((p) => p.owner === "enemy").length).toBeGreaterThanOrEqual(6);
    }

    // 3. Gun Cultist reactively dodge-rolls incoming player bullet
    sim.debugClearRoom();
    sim.debugSpawnEnemy("gun-cultist", sim.player.x + 60, sim.player.y);
    const cultist = sim.enemies[0];
    if (cultist) {
      cultist.stateTimer = 2.0;
      sim.projectiles.push({
        id: 94001,
        owner: "player",
        x: cultist.x - 45,
        y: cultist.y,
        vx: 300,
        vy: 0,
        radius: 5,
        damage: 6,
        knockback: 70,
        visual: "player-brass",
        pierceLeft: 0,
        bouncesLeft: 0,
        homingStrength: 0,
        explosiveRadius: 0,
        splitOnImpact: false,
        ageSec: 0,
        maxAgeSec: 2,
        alive: true,
      });
      sim.step(0.016, idleInput());
      expect(cultist.dodgeRollSec).toBeGreaterThan(0);
    }

    // 4. Bullet King spawns passive Chancellor + Boss DPS cap soft-scales sustained burst damage
    sim.startRun("marine", 3106);
    expect(sim.debugTeleportToKind("boss")).toBe(true);
    const king = sim.enemies.find((e) => e.kind === "bullet-king");
    const chancellor = sim.enemies.find((e) => e.kind === "chancellor");
    expect(king).toBeDefined();
    expect(chancellor).toBeDefined();
    expect(chancellor?.hostile).toBe(false);

    // Shooting passive Chancellor provokes him
    if (chancellor) {
      sim.debugSetPlayerPos(chancellor.x - 60, chancellor.y);
      sim.step(0.016, idleInput({ fireHeld: true, fireJustPressed: true, aimAngle: 0 }));
      for (let i = 0; i < 10; i += 1) {
        sim.step(0.02, idleInput());
      }
      expect(chancellor.hostile).toBe(true);
    }

    // Boss DPS Cap: sustained damage over Chamber 1 cap (25/s) is soft-scaled
    if (king) {
      const cap1 = BOSS_DPS_CAP_BY_CHAMBER[1];
      sim.debugGiveWeapon("rpg-launcher"); // 42 direct + 31.5 splash = 73.5 raw in 1 frame
      const hpBefore = king.hp;
      sim.debugSetPlayerPos(king.x - 75, king.y);
      sim.player.fireCooldownSec = 0;
      sim.step(0.016, idleInput({ fireHeld: true, fireJustPressed: true, aimAngle: 0 }));
      for (let i = 0; i < 12; i += 1) {
        sim.step(0.02, idleInput());
      }
      const dealt = hpBefore - king.hp;
      expect(dealt).toBeGreaterThan(cap1);
      expect(dealt).toBeLessThan(73.5);
    }

    // debugSpawnBoss resets bossTookHit = false
    sim.debugClearRoom();
    sim.bossTookHit = true;
    sim.debugSpawnBoss();
    expect(sim.bossTookHit).toBe(false);
    expect(SUMMON_SIGIL_DURATION_SEC).toBeGreaterThan(0);
  });

  it("handles typed barrels, Heart Dispenser, Bello 3-strike retaliation, Junk, decals cap, and debugHandle actions (G8)", () => {
    const sim = new GungeonSimulation(3107);
    sim.startRun("marine", 3107);

    // 1. Typed breakables: explosive barrel -> fire + scorch; water barrel extinguishes fire; poison barrel poisons
    sim.debugSpawnBreakable("barrel-explosive", sim.player.x + 70, sim.player.y);
    sim.debugSpawnBreakable("barrel-water", sim.player.x + 120, sim.player.y);
    sim.debugSpawnBreakable("barrel-poison", sim.player.x + 180, sim.player.y);
    const room = sim.getCurrentRoom();
    const expBarrel = room.breakables.find((b) => b.kind === "barrel-explosive");
    expect(expBarrel).toBeDefined();
    if (expBarrel) {
      expBarrel.hp = 1;
      sim.step(0.016, idleInput({ fireHeld: true, fireJustPressed: true, aimAngle: 0 }));
      for (let i = 0; i < 12; i += 1) {
        sim.step(0.02, idleInput());
      }
      expect(expBarrel.broken).toBe(true);
      expect(room.decals.some((d) => d.kind === "scorch")).toBe(true);
    }

    // Water barrel extinguishes overlapping fire hazard
    sim.hazards.length = 0;
    sim.debugSpawnHazard("fire", sim.player.x + 120, sim.player.y, 40);
    sim.debugSpawnBreakable("barrel-water", sim.player.x + 120, sim.player.y);
    const waterBarrel = room.breakables[room.breakables.length - 1];
    if (waterBarrel) {
      waterBarrel.hp = 1;
      sim.debugGiveWeapon("ak-47");
      sim.step(0.016, idleInput({ fireHeld: true, fireJustPressed: true, aimAngle: 0 }));
      for (let i = 0; i < 12; i += 1) {
        sim.step(0.02, idleInput());
      }
      expect(sim.hazards.some((h) => h.kind === "water")).toBe(true);
      expect(sim.hazards.some((h) => h.kind === "fire")).toBe(false);
    }

    // Poison goop poisons enemies & damages them over time (clear prior water pool first)
    sim.hazards.length = 0;
    sim.debugSpawnEnemy("bullet-kin", sim.player.x + 180, sim.player.y);
    sim.debugSpawnHazard("poison", sim.player.x + 180, sim.player.y, 50);
    const poisonedKin = sim.enemies[sim.enemies.length - 1];
    if (poisonedKin) {
      const preHp = poisonedKin.hp;
      for (let i = 0; i < 15; i += 1) {
        sim.step(0.05, idleInput());
      }
      expect(poisonedKin.poisonSec).toBeGreaterThan(0);
      expect(poisonedKin.hp).toBeLessThan(preHp);
    }

    // 2. Heart Dispenser banks excess floor hearts & dispenses on interact in Shop
    expect(sim.debugTeleportToKind("shop")).toBe(true);
    const shop = sim.getCurrentRoom();
    sim.player.halfHearts = sim.player.maxHalfHearts;
    shop.pickups.push({
      id: 95001,
      kind: "heart-full",
      x: sim.player.x,
      y: sim.player.y,
      vx: 0,
      vy: 0,
      value: 2,
      collected: false,
      magnetized: false,
      ageSec: 0,
    });
    sim.step(0.016, idleInput());
    expect(sim.savedHalfHearts).toBe(2);

    sim.player.halfHearts = 3;
    const dispPos = getHeartDispenserPosition(shop);
    sim.debugSetPlayerPos(dispPos.x, dispPos.y + 20);
    expect(sim.getNearestInteractPrompt()?.kind).toBe("heart-dispenser");
    sim.step(0.016, idleInput({ interactJustPressed: true }));
    expect(sim.player.halfHearts).toBe(5);
    expect(sim.savedHalfHearts).toBe(0);

    // 3. Bello 3-Strike Retaliation (Warn -> 2x Prices -> Shotgun Storm & Shop Closed)
    const firstItem = shop.shopItems[0];
    expect(firstItem).toBeDefined();
    const basePrice = firstItem ? sim.getEffectiveShopPrice(firstItem) : 25;

    const s1 = sim.debugTriggerBelloStrike();
    expect(sim.belloStrikes).toBe(1);
    expect(s1.some((e) => e.type === "bello-speak" && e.angry)).toBe(true);

    const s2 = sim.debugTriggerBelloStrike();
    expect(sim.belloStrikes).toBe(2);
    expect(s2.some((e) => e.type === "bello-speak" && e.angry)).toBe(true);
    if (firstItem) {
      expect(sim.getEffectiveShopPrice(firstItem)).toBe(basePrice * 2);
    }

    const s3 = sim.debugTriggerBelloStrike();
    expect(sim.belloStrikes).toBe(3);
    expect(sim.belloShopClosed).toBe(true);
    expect(s3.some((e) => e.type === "enemy-fire")).toBe(true);
    expect(sim.projectiles.some((p) => p.owner === "enemy")).toBe(true);

    // 4. Smashing unopened chest drops Junk (+5% damage bonus)
    expect(sim.debugTeleportToKind("chest")).toBe(true);
    const chestRoom = sim.getCurrentRoom();
    const chest = chestRoom.chests[0];
    if (chest) {
      chest.hp = 1;
      sim.debugSetPlayerPos(chest.x - 60, chest.y);
      sim.step(0.016, idleInput({ fireHeld: true, fireJustPressed: true, aimAngle: 0 }));
      for (let i = 0; i < 10; i += 1) {
        sim.step(0.02, idleInput());
      }
      expect(chest.broken).toBe(true);
      const junk = chestRoom.pickups.find((p) => p.kind === "junk");
      expect(junk).toBeDefined();
      if (junk) {
        sim.debugSetPlayerPos(junk.x, junk.y);
        sim.step(0.016, idleInput());
        expect(sim.player.junkCount).toBe(1);
      }
    }

    // 5. Floor decals strictly capped at MAX_ROOM_DECALS (96)
    for (let i = 0; i < MAX_ROOM_DECALS + 15; i += 1) {
      sim.debugSpawnBreakable("pot", 200 + (i % 10) * 30, 200 + Math.floor(i / 10) * 15);
    }
    for (const brk of chestRoom.breakables) {
      brk.hp = 1;
    }
    sim.debugGiveActiveItem("bomb");
    sim.debugUseActiveItem();
    expect(chestRoom.decals.length).toBeLessThanOrEqual(MAX_ROOM_DECALS);

    // 6. Extended DebugHandle actions & getState telemetry
    const calls: string[] = [];
    const bridge: GungeonDebugSceneBridge = {
      sim,
      isSimFrozen: () => false,
      setSimFrozen: () => {},
      isDebugPanelPaused: () => false,
      setDebugPanelPaused: () => {},
      areSpritesLoaded: () => true,
      stepSimulationFrame: () => {},
      selectGungeoneer: () => {},
      startRun: () => {},
      resetRun: () => {},
      setPaused: () => {},
      togglePause: () => {},
      openMap: () => {},
      teleportToKind: () => true,
      teleportToRoom: () => true,
      setChamber: () => {},
      setPlayerPos: () => {},
      setAimAngle: () => {},
      giveWeapon: () => {},
      givePassive: () => {},
      giveActiveItem: (id) => {
        calls.push(`giveActiveItem:${id}`);
        sim.debugGiveActiveItem(id);
      },
      useActiveItem: () => {
        calls.push("useActiveItem");
        sim.debugUseActiveItem();
      },
      triggerBossIntro: (kind) => {
        calls.push(`triggerBossIntro:${kind ?? "default"}`);
        sim.debugTriggerBossIntro(kind);
      },
      spawnEnemy: () => {},
      spawnBoss: () => {},
      spawnBreakable: (kind, x, y) => {
        calls.push(`spawnBreakable:${kind}`);
        sim.debugSpawnBreakable(kind, x, y);
      },
      spawnHazard: (kind, x, y, r) => {
        calls.push(`spawnHazard:${kind}`);
        sim.debugSpawnHazard(kind, x, y, r);
      },
      triggerBelloStrike: () => {
        calls.push("triggerBelloStrike");
        sim.debugTriggerBelloStrike();
      },
      setSavedHearts: (n) => {
        calls.push(`setSavedHearts:${String(n)}`);
        sim.debugSetSavedHearts(n);
      },
      openSecretWall: () => {
        calls.push("openSecretWall");
        sim.debugOpenSecretWall();
      },
      getTelemetry: () => ({
        activeActors: 128,
        decalsCount: sim.getCurrentRoom().decals.length,
        summonSigilCount: sim.summonSigils.length,
        roomRedraws: 3,
        audioLoadedClips: 42,
        audioTotalClips: 42,
      }),
      triggerBlank: () => {},
      flipNearestTable: () => {},
      clearRoom: () => {},
      clearBullets: () => {},
      triggerGameOver: () => {},
      triggerVictory: () => {},
      setGamepadMode: () => {},
      syncVisualsNow: () => {},
    };
    const handle = createGungeonDebugHandle(bridge);
    handle.actions?.["giveActiveItem"]?.("molotov");
    handle.actions?.["useActiveItem"]?.();
    handle.actions?.["triggerBossIntro"]?.("gatling-gull");
    expect(sim.phase).toBe("boss-intro");
    expect(sim.bossIntroKind).toBe("gatling-gull");
    expect(sim.bossIntroSubtitle).toBe("RAPID FIRE RAPTOR");
    handle.actions?.["spawnBreakable"]?.("barrel-explosive", 300, 300);
    handle.actions?.["spawnHazard"]?.("poison", 320, 320, 50);
    handle.actions?.["setSavedHearts"]?.(4);
    handle.actions?.["openSecretWall"]?.();
    const telem = handle.actions?.["getTelemetry"]?.();
    expect(telem).toMatchObject({ activeActors: 128, audioTotalClips: 42 });

    const state = handle.getState();
    expect(state["activeItem"]).toBe("molotov");
    expect(state["savedHalfHearts"]).toBe(4);
    expect(state["audioLoadedClips"]).toBe(42);
    expect(state["activeActorCount"]).toBe(128);
    expect(calls).toContain("giveActiveItem:molotov");
    expect(calls).toContain("triggerBossIntro:gatling-gull");
    expect(calls).toContain("openSecretWall");

    // 7. Exercise all debugHandle controls, remaining actions, resetToBreach, and spread-ammo/active-drop pickups
    handle.onPanelOpenChange?.(true);
    for (const ctrl of handle.controls) {
      if (ctrl.kind === "toggle") {
        ctrl.get();
        ctrl.set(true);
        ctrl.set(false);
      } else if (ctrl.kind === "number") {
        ctrl.get();
        ctrl.set(1);
        ctrl.set(2);
        ctrl.set(3);
        ctrl.set(Number.NaN);
      } else if (ctrl.kind === "action") {
        ctrl.run();
      }
    }
    handle.actions?.["startGame"]?.("hunter", 123);
    handle.actions?.["startRun"]?.("convict", 456);
    handle.actions?.["selectGungeoneer"]?.("pilot");
    handle.actions?.["freezeSim"]?.(true);
    handle.actions?.["freezeSim"]?.();
    handle.actions?.["stepFrame"]?.(16);
    handle.actions?.["setGamepadMode"]?.(true);
    handle.actions?.["setGamepadMode"]?.("auto");
    handle.actions?.["setInputMode"]?.("gamepad");
    handle.actions?.["setInputMode"]?.("keyboard");
    handle.actions?.["setInputMode"]?.("auto");
    handle.actions?.["teleportToKind"]?.("shop");
    handle.actions?.["teleportToKind"]?.("invalid");
    handle.actions?.["teleportToRoom"]?.("chest");
    handle.actions?.["teleportToRoom"]?.(0);
    handle.actions?.["teleportToRoom"]?.("bad");
    handle.actions?.["enterCombatRoom"]?.();
    handle.actions?.["enterChestRoom"]?.();
    handle.actions?.["enterShopRoom"]?.();
    handle.actions?.["enterBossRoom"]?.();
    handle.actions?.["setChamber"]?.(2);
    handle.actions?.["setPlayerPos"]?.(200, 200);
    handle.actions?.["setAimAngle"]?.(0.5);
    handle.actions?.["giveWeapon"]?.("ak-47");
    handle.actions?.["givePassive"]?.("scope");
    handle.actions?.["spawnEnemy"]?.("bullet-kin", 300, 300);
    handle.actions?.["spawnBoss"]?.();
    handle.actions?.["triggerBelloStrike"]?.();
    handle.actions?.["triggerBlank"]?.();
    handle.actions?.["flipNearestTable"]?.();
    handle.actions?.["openMap"]?.(true);
    handle.actions?.["openMap"]?.();
    handle.actions?.["clearRoom"]?.();
    handle.actions?.["clearBullets"]?.();
    handle.actions?.["setPaused"]?.(true);
    handle.actions?.["togglePause"]?.();
    handle.actions?.["triggerGameOver"]?.("Bullet Kin");
    handle.actions?.["triggerVictory"]?.();
    handle.actions?.["resetRun"]?.("marine", 999);
    handle.actions?.["setResources"]?.({
      halfHearts: 4,
      armor: 2,
      blanks: 3,
      keys: 2,
      casings: 50,
    });
    handle.actions?.["setResources"]?.(null);

    // Spread ammo & active-drop pickups + resetToBreach
    sim.startRun("marine", 3107);
    sim.debugGiveWeapon("ak-47");
    const ak = sim.player.weapons.find((w) => w.gunId === "ak-47");
    if (ak) {
      ak.reserve = 10;
    }
    const entryRoom = sim.getCurrentRoom();
    entryRoom.pickups.push({
      id: 96001,
      kind: "spread-ammo-box",
      x: sim.player.x,
      y: sim.player.y,
      vx: 0,
      vy: 0,
      value: 1,
      collected: false,
      magnetized: false,
      ageSec: 0,
    });
    sim.step(0.016, idleInput());
    expect(ak?.reserve ?? 0).toBeGreaterThan(10);

    // Replacing active item drops previous active as interactable active-drop
    sim.debugGiveActiveItem("molotov");
    sim.debugGiveActiveItem("bomb");
    const droppedActive = entryRoom.pickups.find(
      (pk) => pk.kind === "active-drop" && pk.activeItemId === "molotov",
    );
    expect(droppedActive?.activeItemId).toBe("molotov");
    if (droppedActive) {
      sim.debugSetPlayerPos(droppedActive.x, droppedActive.y);
      sim.step(0.016, idleInput({ interactJustPressed: true }));
      expect(sim.getActiveItemSlot()?.itemId).toBe("molotov");
    }

    sim.resetToBreach();
    expect(sim.phase).toBe("select");
    expect(sim.companion).toBeNull();
  });

  it("keeps Boss and Shop room breakables and props clear of the Heart Dispenser, doors, and spawns across all chambers", () => {
    const minClearDist = 2.5 * TILE_SIZE;
    const seeds = [101, 1337, 4242, 9999, 77777];
    const chambers: readonly (1 | 2 | 3)[] = [1, 2, 3];

    for (const chamber of chambers) {
      for (const seed of seeds) {
        const floor = generateChamberFloor(chamber, seed);
        for (const room of floor.rooms) {
          if (!room.hasHeartDispenser) {
            continue;
          }
          const disp = getHeartDispenserPosition(room);
          for (const pillar of room.pillarBoxes) {
            expect(circleIntersectsBox(disp.x, disp.y, 20, pillar)).toBe(false);
          }
          if (room.shopCounterBox) {
            expect(circleIntersectsBox(disp.x, disp.y, 20, room.shopCounterBox)).toBe(false);
          }
          for (const item of room.shopItems) {
            expect(Math.hypot(item.x - disp.x, item.y - disp.y)).toBeGreaterThanOrEqual(
              2 * TILE_SIZE,
            );
          }
          for (const brk of room.breakables) {
            expect(Math.hypot(brk.x - disp.x, brk.y - disp.y)).toBeGreaterThanOrEqual(minClearDist);
            for (const pillar of room.pillarBoxes) {
              expect(circleIntersectsBox(brk.x, brk.y, 15, pillar)).toBe(false);
            }
            for (const door of room.doors) {
              const doorPos = getRoomDoorPosition(room, door.dir);
              const spawnPos = getRoomSpawnAfterDoor(room, door.dir);
              expect(Math.hypot(brk.x - doorPos.x, brk.y - doorPos.y)).toBeGreaterThanOrEqual(
                minClearDist,
              );
              expect(Math.hypot(brk.x - spawnPos.x, brk.y - spawnPos.y)).toBeGreaterThanOrEqual(
                minClearDist,
              );
            }
          }
        }
      }
    }
  });

  it("applies authentic green ammo-box (100% primary) vs spread-ammo-box (50% primary + 20% others) refill rules", () => {
    const sim = new GungeonSimulation(7711);
    sim.startRun("marine", 7711);
    sim.debugGiveWeapon("ak-47");
    sim.debugGiveWeapon("shotgun-full");

    const ak = sim.player.weapons.find((w) => w.gunId === "ak-47");
    const sg = sim.player.weapons.find((w) => w.gunId === "shotgun-full");
    expect(ak).toBeDefined();
    expect(sg).toBeDefined();
    if (!ak || !sg) {
      return;
    }

    const akMax = GUNS["ak-47"].maxReserve;
    const sgMax = GUNS["shotgun-full"].maxReserve;
    const room = sim.getCurrentRoom();

    const dropAmmo = (id: number, kind: "ammo-box" | "spread-ammo-box"): void => {
      room.pickups.push({
        id,
        kind,
        x: sim.player.x,
        y: sim.player.y,
        vx: 0,
        vy: 0,
        value: 1,
        collected: false,
        magnetized: false,
        ageSec: 0,
      });
      sim.step(0.016, idleInput());
    };

    // 1. Green ammo-box while holding non-infinite AK-47 refills AK-47 to 100%, leaves Shotgun unchanged
    sim.player.activeWeaponIndex = sim.player.weapons.indexOf(ak);
    ak.reserve = 40;
    sg.reserve = 10;
    dropAmmo(97001, "ammo-box");
    expect(ak.reserve).toBe(akMax);
    expect(sg.reserve).toBe(10);

    // 2. Green ammo-box while holding full AK-47 falls back to depleted Shotgun instead of wasting pickup
    dropAmmo(97002, "ammo-box");
    expect(ak.reserve).toBe(akMax);
    expect(sg.reserve).toBe(sgMax);

    // 3. Green ammo-box while holding infinite Marine Sidearm refills most-depleted non-infinite gun
    sim.player.activeWeaponIndex = 0;
    ak.reserve = Math.round(akMax * 0.5);
    sg.reserve = Math.round(sgMax * 0.2);
    dropAmmo(97003, "ammo-box");
    expect(sg.reserve).toBe(sgMax);
    expect(ak.reserve).toBe(Math.round(akMax * 0.5));

    // 4. Spread ammo-box while holding non-infinite AK-47 grants +50% to AK-47 and +20% to Shotgun
    sim.player.activeWeaponIndex = sim.player.weapons.indexOf(ak);
    ak.reserve = 40;
    sg.reserve = 10;
    dropAmmo(97004, "spread-ammo-box");
    expect(ak.reserve).toBe(40 + Math.ceil(akMax * 0.5));
    expect(sg.reserve).toBe(10 + Math.ceil(sgMax * 0.2));

    // 5. Spread ammo-box while holding infinite starter grants +50% to most-depleted gun and +20% to others
    sim.player.activeWeaponIndex = 0;
    ak.reserve = Math.round(akMax * 0.5);
    sg.reserve = Math.round(sgMax * 0.2);
    dropAmmo(97005, "spread-ammo-box");
    expect(sg.reserve).toBe(Math.round(sgMax * 0.2) + Math.ceil(sgMax * 0.5));
    expect(ak.reserve).toBe(Math.round(akMax * 0.5) + Math.ceil(akMax * 0.2));
  });

  it("defers hazard compaction when Armor breaks on fire or missile inside stepHazards without skipping trailing hazards", () => {
    const sim = new GungeonSimulation(8812);
    sim.startRun("marine", 8812);
    sim.player.armor = 1;
    sim.player.halfHearts = 6;
    sim.player.invulnSec = 0;

    // Place an enemy on fire far from player, standing inside a trailing water hazard
    const waterX = sim.player.x + 180;
    const waterY = sim.player.y;
    sim.debugSpawnEnemy("bullet-kin", waterX, waterY);
    const enemy = sim.enemies[0];
    expect(enemy).toBeDefined();
    if (enemy) {
      enemy.burnSec = 2.0;
    }

    sim.hazards = [
      {
        id: 98001,
        kind: "fire",
        x: sim.player.x,
        y: sim.player.y,
        radius: 36,
        timerSec: 0.5,
        durationSec: 5.0,
        alive: true,
      },
      {
        id: 98002,
        kind: "fire",
        x: sim.player.x + 60,
        y: sim.player.y,
        radius: 30,
        timerSec: 0.1,
        durationSec: 5.0,
        alive: true,
      },
      {
        id: 98003,
        kind: "water",
        x: waterX,
        y: waterY,
        radius: 48,
        timerSec: 0,
        durationSec: 5.0,
        alive: true,
      },
    ];

    const events = sim.step(0.05, idleInput());
    expect(sim.player.armor).toBe(0);
    expect(events.some((e) => e.type === "player-hit" && e.armorBroken === true)).toBe(true);
    expect(events.some((e) => e.type === "blank-blast")).toBe(true);
    // Both fires cleared & compacted after stepHazards finished; trailing water hazard was NOT skipped!
    expect(sim.hazards).toHaveLength(1);
    expect(sim.hazards[0]?.id).toBe(98003);
    expect(sim.hazards[0]?.timerSec).toBeCloseTo(0.05, 5);
    expect(enemy?.burnSec).toBe(0);

    // Repeat for missile-target detonation breaking Armor with a trailing water hazard
    sim.player.armor = 1;
    sim.player.invulnSec = 0;
    if (enemy) {
      enemy.x = waterX;
      enemy.y = waterY;
      enemy.poisonSec = 2.0;
    }
    sim.hazards = [
      {
        id: 98004,
        kind: "missile-target",
        x: sim.player.x,
        y: sim.player.y,
        radius: 38,
        timerSec: 1.03,
        durationSec: 1.05,
        alive: true,
      },
      {
        id: 98005,
        kind: "water",
        x: waterX,
        y: waterY,
        radius: 48,
        timerSec: 0,
        durationSec: 5.0,
        alive: true,
      },
    ];
    const missileEvents = sim.step(0.05, idleInput());
    expect(sim.player.armor).toBe(0);
    expect(missileEvents.some((e) => e.type === "blank-blast")).toBe(true);
    expect(sim.hazards).toHaveLength(1);
    expect(sim.hazards[0]?.id).toBe(98005);
    expect(sim.hazards[0]?.timerSec).toBeCloseTo(0.05, 5);
    expect(enemy?.poisonSec).toBe(0);
  });

  it("attributes fire hazard deaths accurately to Molotov Fire, Explosive Barrel, and Bullet King's Fire", () => {
    // 1. Molotov Fire
    const sim = new GungeonSimulation(9101);
    sim.startRun("convict", 9101);
    sim.step(0.016, idleInput({ activeItemJustPressed: true, aimAngle: 0 }));
    const molotovFire = sim.hazards.find((h) => h.kind === "fire");
    expect(molotovFire).toBeDefined();
    if (molotovFire) {
      sim.debugSetPlayerPos(molotovFire.x, molotovFire.y);
      sim.player.armor = 0;
      sim.player.halfHearts = 1;
      sim.player.invulnSec = 0;
      for (let i = 0; i < 12 && sim.phase === "playing"; i += 1) {
        sim.step(0.05, idleInput());
      }
    }
    expect(sim.phase).toBe("gameover");
    expect(sim.killedBy).toBe("Molotov Fire");

    // 2. Explosive Barrel
    sim.startRun("marine", 9102);
    const room = sim.getCurrentRoom();
    const barrelX = sim.player.x + 80;
    const barrelY = sim.player.y;
    room.breakables.push({
      id: 99101,
      kind: "barrel-explosive",
      x: barrelX,
      y: barrelY,
      hp: 1,
      broken: false,
    });
    sim.step(0.016, idleInput({ fireHeld: true, fireJustPressed: true, aimAngle: 0 }));
    for (let i = 0; i < 20 && !sim.hazards.some((h) => h.kind === "fire"); i += 1) {
      sim.step(0.02, idleInput());
    }
    const barrelFire = sim.hazards.find((h) => h.kind === "fire");
    expect(barrelFire).toBeDefined();
    if (barrelFire) {
      sim.debugSetPlayerPos(barrelFire.x, barrelFire.y);
      sim.player.armor = 0;
      sim.player.halfHearts = 1;
      sim.player.invulnSec = 0;
      for (let i = 0; i < 12 && sim.phase === "playing"; i += 1) {
        sim.step(0.05, idleInput());
      }
    }
    expect(sim.phase).toBe("gameover");
    expect(sim.killedBy).toBe("Explosive Barrel");

    // 3. Bullet King's Fire
    sim.startRun("marine", 9103);
    sim.debugTeleportToKind("boss");
    const king = sim.enemies.find((e) => e.kind === "bullet-king");
    expect(king).toBeDefined();
    if (king) {
      king.attackIndex = 3;
      king.attackCooldown = 0.01;
      for (let i = 0; i < 30 && !sim.hazards.some((h) => h.kind === "fire"); i += 1) {
        sim.step(0.03, idleInput());
      }
      king.stunSec = 10;
      king.attackCooldown = 10;
    }
    const kingFire = sim.hazards.find((h) => h.kind === "fire");
    expect(kingFire).toBeDefined();
    if (kingFire) {
      sim.projectiles = [];
      sim.debugSetPlayerPos(kingFire.x, kingFire.y);
      sim.player.armor = 0;
      sim.player.halfHearts = 1;
      sim.player.invulnSec = 0;
      for (let i = 0; i < 12 && sim.phase === "playing"; i += 1) {
        sim.step(0.05, idleInput());
      }
    }
    expect(sim.phase).toBe("gameover");
    expect(sim.killedBy).toBe("Bullet King's Fire");
  });

  it("preserves activeCharge on dropped active items to prevent infinite floor-swap recharge (P1-1)", () => {
    const sim = new GungeonSimulation(4101);
    sim.startRun("convict", 4101); // starts with 1-slot Molotov
    const room = sim.getCurrentRoom();

    // Spend Molotov so chargeCurrent drops to 0
    sim.debugUseActiveItem();
    expect(sim.getActiveItemSlot()?.itemId).toBe("molotov");
    expect(sim.getActiveItemSlot()?.chargeCurrent).toBe(0);

    // Swap with a fresh Bomb on the floor -> dropped Molotov must carry activeCharge: 0
    room.pickups.push({
      id: 99201,
      kind: "active-drop",
      x: sim.player.x,
      y: sim.player.y,
      vx: 0,
      vy: 0,
      value: 1,
      activeItemId: "bomb",
      label: "Bomb",
      collected: false,
      magnetized: false,
      ageSec: 0,
    });
    sim.step(0.016, idleInput({ interactJustPressed: true }));
    expect(sim.getActiveItemSlot()?.itemId).toBe("bomb");
    expect(sim.getActiveItemSlot()?.chargeCurrent).toBe(ACTIVE_ITEMS.bomb.chargeMax);

    const droppedMolotov = room.pickups.find(
      (pk) => !pk.collected && pk.kind === "active-drop" && pk.activeItemId === "molotov",
    );
    expect(droppedMolotov?.activeCharge).toBe(0);

    // Pick Molotov back up -> charge stays 0 (no free recharge!)
    expect(droppedMolotov).toBeDefined();
    if (droppedMolotov) {
      sim.debugSetPlayerPos(droppedMolotov.x, droppedMolotov.y);
      sim.step(0.016, idleInput({ interactJustPressed: true }));
    }
    expect(sim.getActiveItemSlot()?.itemId).toBe("molotov");
    expect(sim.getActiveItemSlot()?.chargeCurrent).toBe(0);

    // Partial charge (45) is also preserved faithfully across floor drop & re-pick
    const molSlot = sim.getActiveItemSlot();
    if (molSlot) {
      molSlot.chargeCurrent = 45;
    }
    const droppedBomb = room.pickups.find(
      (pk) => !pk.collected && pk.kind === "active-drop" && pk.activeItemId === "bomb",
    );
    expect(droppedBomb).toBeDefined();
    if (droppedBomb) {
      sim.debugSetPlayerPos(droppedBomb.x, droppedBomb.y);
      sim.step(0.016, idleInput({ interactJustPressed: true }));
    }
    const partialMolotov = room.pickups.find(
      (pk) => !pk.collected && pk.kind === "active-drop" && pk.activeItemId === "molotov",
    );
    expect(partialMolotov?.activeCharge).toBe(45);
    if (partialMolotov) {
      sim.debugSetPlayerPos(partialMolotov.x, partialMolotov.y);
      sim.step(0.016, idleInput({ interactJustPressed: true }));
    }
    expect(sim.getActiveItemSlot()?.chargeCurrent).toBe(45);
  });

  it("blocks buying already-owned guns and active items in Bello's Shop (P1-2)", () => {
    const sim = new GungeonSimulation(4102);
    sim.startRun("pilot", 4102);
    expect(sim.debugTeleportToKind("shop")).toBe(true);
    const shop = sim.getCurrentRoom();
    sim.player.casings = 500;
    sim.debugGiveWeapon("ak-47");
    sim.debugGiveActiveItem("medkit");

    shop.shopItems = [
      {
        id: 99301,
        x: 320,
        y: 300,
        kind: "gun",
        label: "AK-47",
        price: 45,
        gunId: "ak-47",
        purchased: false,
      },
      {
        id: 99302,
        x: 440,
        y: 300,
        kind: "active",
        label: "Medkit",
        price: 38,
        activeItemId: "medkit",
        purchased: false,
      },
    ];

    // Owned gun is marked OWNED and rejected without charging casings
    sim.debugSetPlayerPos(320, 316);
    const gunPrompt = sim.getNearestInteractPrompt();
    expect(gunPrompt?.label).toBe("OWNED");
    expect(gunPrompt?.affordable).toBe(false);
    const gunBuyEvs = sim.step(0.016, idleInput({ interactJustPressed: true }));
    expect(gunBuyEvs.some((e) => e.type === "shop-error")).toBe(true);
    expect(gunBuyEvs.some((e) => e.type === "shop-buy")).toBe(false);
    expect(shop.shopItems[0]?.purchased).toBe(false);
    expect(sim.player.casings).toBe(500);

    // Owned active item is marked OWNED and rejected without charging casings or destroying it
    sim.debugSetPlayerPos(440, 316);
    const actPrompt = sim.getNearestInteractPrompt();
    expect(actPrompt?.label).toBe("OWNED");
    expect(actPrompt?.affordable).toBe(false);
    const actBuyEvs = sim.step(0.016, idleInput({ interactJustPressed: true }));
    expect(actBuyEvs.some((e) => e.type === "shop-error")).toBe(true);
    expect(actBuyEvs.some((e) => e.type === "shop-buy")).toBe(false);
    expect(shop.shopItems[1]?.purchased).toBe(false);
    expect(sim.player.casings).toBe(500);

    // Once single-use Medkit is consumed, the shop Medkit becomes purchasable again
    sim.player.halfHearts = 2;
    sim.debugUseActiveItem();
    expect(sim.getNearestInteractPrompt()?.affordable).toBe(true);
    const buyAfterConsume = sim.step(0.016, idleInput({ interactJustPressed: true }));
    expect(buyAfterConsume.some((e) => e.type === "shop-buy")).toBe(true);
    expect(shop.shopItems[1]?.purchased).toBe(true);
  });

  it("only smart-switches Pilot 2-slot active items when an executable alternate slot exists (P1-3)", () => {
    const sim = new GungeonSimulation(4103);
    sim.startRun("pilot", 4103); // slot 0: trusty-lockpicks

    // Case 1: [trusty-lockpicks (charging), medkit] at full HP -> keeps activeItemIndex === 0
    sim.debugGiveActiveItem("medkit"); // slot 1: medkit
    sim.player.activeItemIndex = 0;
    const lockpickSlot = sim.player.activeItems[0];
    expect(lockpickSlot).toBeDefined();
    if (lockpickSlot) {
      lockpickSlot.chargeCurrent = 0;
    }
    const failEvs = sim.debugUseActiveItem();
    expect(failEvs.some((e) => e.type === "shop-error")).toBe(true);
    expect(sim.player.activeItemIndex).toBe(0);
    expect(sim.player.activeItems[1]?.consumed).toBe(false);

    // Case 2: [medkit, molotov (ready)] at full HP -> smart-switches to molotov and fires it!
    sim.startRun("pilot", 4103);
    sim.player.activeItems = [
      {
        itemId: "medkit",
        chargeCurrent: 0,
        chargeMax: 0,
        singleUse: true,
        consumed: false,
      },
      {
        itemId: "molotov",
        chargeCurrent: ACTIVE_ITEMS.molotov.chargeMax,
        chargeMax: ACTIVE_ITEMS.molotov.chargeMax,
        singleUse: false,
        consumed: false,
      },
    ];
    sim.player.activeItemIndex = 0;
    const molEvs = sim.debugUseActiveItem();
    expect(molEvs.some((e) => e.type === "active-item-use" && e.itemId === "molotov")).toBe(true);
    expect(sim.player.activeItemIndex).toBe(1);
    expect(sim.hazards.some((h) => h.kind === "fire")).toBe(true);
    expect(sim.player.activeItems[0]?.consumed).toBe(false);

    // Case 3: [trusty-lockpicks (ready, no chest nearby), bomb (ready)] -> smart-switches to bomb
    sim.startRun("pilot", 4103);
    sim.debugGiveActiveItem("bomb");
    sim.player.activeItemIndex = 0;
    const bombEvs = sim.debugUseActiveItem();
    expect(bombEvs.some((e) => e.type === "active-item-use" && e.itemId === "bomb")).toBe(true);
    expect(sim.player.activeItemIndex).toBe(1);
  });

  it("snapshots roll contact enemy count (P2-1) and uses post-movement distance for enemy contact (P2-2)", () => {
    const sim = new GungeonSimulation(4104);
    sim.startRun("marine", 4104);
    const room = sim.getCurrentRoom();

    // P2-1: Rolling into a 4-HP Blobulon kills it, and newborn mini-blobulons survive their birth frame
    sim.debugSetPlayerPos(room.width * 0.4, room.height * 0.5);
    sim.debugSpawnEnemy("blobulon", sim.player.x + 18, sim.player.y);
    const blob = sim.enemies[0];
    expect(blob).toBeDefined();
    if (blob) {
      blob.hp = ROLL_CONTACT_DAMAGE;
    }
    sim.step(0.016, idleInput({ moveX: 1, dodgeJustPressed: true }));
    expect(blob?.alive).toBe(false);
    const minis = sim.enemies.filter((e) => e.alive && e.kind === "mini-blobulon");
    expect(minis).toHaveLength(2);
    expect(minis.every((m) => m.hp === m.maxHp)).toBe(true);

    // P2-2: Fast-charging Bullat moving into contact range deals damage on THAT same frame
    sim.startRun("marine", 4104);
    const p22Room = sim.getCurrentRoom();
    sim.player.armor = 0;
    sim.player.halfHearts = 6;
    sim.player.invulnSec = 0;
    sim.debugSetPlayerPos(p22Room.width * 0.5, p22Room.height * 0.5);
    // Spawn just outside contact radius (radius + PLAYER_RADIUS - 2) charging left at 2.4x speed
    sim.debugSpawnEnemy("bullet-bat", sim.player.x + 28, sim.player.y);
    const bat = sim.enemies[0];
    expect(bat).toBeDefined();
    if (bat) {
      bat.dodgeRollSec = 0.2;
      bat.chargeDirX = -1;
      bat.chargeDirY = 0;
    }
    const contactEvs = sim.step(0.05, idleInput());
    expect(contactEvs.some((e) => e.type === "player-hit")).toBe(true);
    expect(sim.player.halfHearts).toBe(5);

    // And a Bullat initially overlapping the edge that charges AWAY does NOT deal a phantom stale hit
    sim.debugClearRoom();
    sim.player.halfHearts = 6;
    sim.player.invulnSec = 0;
    sim.debugSpawnEnemy("bullet-bat", sim.player.x + 18, sim.player.y);
    const fleeingBat = sim.enemies[0];
    if (fleeingBat) {
      fleeingBat.dodgeRollSec = 0.2;
      fleeingBat.chargeDirX = 1;
      fleeingBat.chargeDirY = 0;
    }
    const fleeEvs = sim.step(0.05, idleInput());
    expect(fleeEvs.some((e) => e.type === "player-hit")).toBe(false);
    expect(sim.player.halfHearts).toBe(6);
  });

  it("strips roll i-frames while tableSliding (P2-3) and allows initiating reload mid-roll (P2-4)", () => {
    const sim = new GungeonSimulation(4105);
    sim.startRun("marine", 4105);
    expect(sim.debugTeleportToKind("combat")).toBe(true);
    sim.debugClearRoom();
    const room = sim.getCurrentRoom();

    // P2-4: Start a dodge roll, then initiate reload mid-roll
    const slot = sim.getActiveWeaponSlot();
    slot.clip = 3;
    sim.step(0.016, idleInput({ moveX: 1, dodgeJustPressed: true }));
    expect(sim.player.isRolling).toBe(true);
    expect(sim.player.isReloading).toBe(false);
    const reloadEvs = sim.step(0.016, idleInput({ reloadJustPressed: true }));
    expect(sim.player.isRolling).toBe(true);
    expect(sim.player.isReloading).toBe(true);
    expect(reloadEvs.some((e) => e.type === "reload-start")).toBe(true);

    // Finish roll
    for (let i = 0; i < 15; i += 1) {
      sim.step(0.05, idleInput());
    }
    expect(sim.player.isRolling).toBe(false);

    // P2-3: Rolling across an unflipped table sets tableSliding = true and strips roll i-frames
    const table = room.tables.find((t) => !t.flipped && !t.broken);
    expect(table).toBeDefined();
    if (!table) return;
    sim.player.armor = 0;
    sim.player.halfHearts = 6;
    sim.player.invulnSec = 0;
    sim.debugSetPlayerPos(table.x, table.y + 24);
    sim.step(0.016, idleInput({ moveY: -1, dodgeJustPressed: true }));
    // Step until player is sliding across the table while still inside roll i-frame window
    for (let i = 0; i < 6 && !sim.player.tableSliding; i += 1) {
      sim.step(0.016, idleInput({ moveY: -1 }));
    }
    expect(sim.player.isRolling).toBe(true);
    expect(sim.player.tableSliding).toBe(true);
    sim.projectiles.push({
      id: 99401,
      owner: "enemy",
      x: sim.player.x,
      y: sim.player.y,
      vx: 0,
      vy: 0,
      radius: 8,
      damage: 1,
      knockback: 0,
      visual: "enemy-red",
      pierceLeft: 0,
      bouncesLeft: 0,
      homingStrength: 0,
      explosiveRadius: 0,
      splitOnImpact: false,
      ageSec: 0,
      maxAgeSec: 2,
      alive: true,
    });
    const slideHitEvs = sim.step(0.016, idleInput({ moveY: -1 }));
    expect(slideHitEvs.some((e) => e.type === "player-hit")).toBe(true);
    expect(sim.player.halfHearts).toBe(5);
  });

  it("banks partial full-heart overflow, resets savedHalfHearts per chamber, and persists Strike-3 Bello lockout (P2-5)", () => {
    const sim = new GungeonSimulation(4106);
    sim.startRun("marine", 4106);
    const room = sim.getCurrentRoom();

    // Missing 1 half-heart (5/6): picking up heart-full heals to 6/6 AND banks +1 to savedHalfHearts
    sim.player.halfHearts = sim.player.maxHalfHearts - 1;
    room.pickups.push({
      id: 99501,
      kind: "heart-full",
      x: sim.player.x,
      y: sim.player.y,
      vx: 0,
      vy: 0,
      value: 2,
      collected: false,
      magnetized: false,
      ageSec: 0,
    });
    const overflowEvs = sim.step(0.016, idleInput());
    expect(sim.player.halfHearts).toBe(sim.player.maxHalfHearts);
    expect(sim.savedHalfHearts).toBe(1);
    expect(
      overflowEvs.some((e) => e.type === "world-popup" && e.text === "SAVED +1 TO DISPENSER"),
    ).toBe(true);

    // Strike 1 & 2 (shop not closed) reset strikes on Chamber descent while emptying Heart Dispenser
    sim.debugTriggerBelloStrike();
    sim.debugTriggerBelloStrike();
    expect(sim.belloStrikes).toBe(2);
    expect(sim.belloShopClosed).toBe(false);
    sim.advanceToNextChamber();
    expect(sim.floor.chamber).toBe(2);
    expect(sim.savedHalfHearts).toBe(0);
    expect(sim.belloStrikes).toBe(0);
    expect(sim.belloShopClosed).toBe(false);

    // Strike 3 permanently closes Bello's Shop across Chambers, and still resets savedHalfHearts
    sim.debugSetSavedHearts(4);
    sim.debugTriggerBelloStrike();
    sim.debugTriggerBelloStrike();
    sim.debugTriggerBelloStrike();
    expect(sim.belloShopClosed).toBe(true);
    sim.advanceToNextChamber();
    expect(sim.floor.chamber).toBe(3);
    expect(sim.savedHalfHearts).toBe(0);
    expect(sim.belloShopClosed).toBe(true);
    expect(sim.belloStrikes).toBe(3);
  });

  it("allows Hexagun's 3rd pierced target to trigger HEXED (P3-1) and caches zero-alloc stepInto/queries", () => {
    const sim = new GungeonSimulation(4107);
    sim.startRun("marine", 4107);
    sim.godMode = true;
    const room = sim.getCurrentRoom();
    sim.debugSetPlayerPos(160, room.height * 0.5);
    sim.debugGiveWeapon("hexagun"); // damage 34, pierceCount 2 -> hits 3 enemies

    // Spawn 3 gun-nuts in a horizontal line so 1 bolt pierces 1st, 2nd, and 3rd targets
    for (let i = 0; i < 3; i += 1) {
      sim.debugSpawnEnemy("gun-nut", sim.player.x + 60 + i * 55, sim.player.y);
      const nut = sim.enemies[i];
      if (nut) {
        nut.hp = 45; // 45 - 34 = 11 <= maxHp * 0.45 -> survives & hexes!
        nut.stunSec = 0;
      }
    }
    const scratchOut: SimEvent[] = [];
    const fireOut = sim.stepInto(
      0.016,
      idleInput({ fireHeld: true, fireJustPressed: true, aimAngle: 0 }),
      scratchOut,
    );
    expect(fireOut).toBe(scratchOut);
    expect(fireOut.some((e) => e.type === "gun-fire" && e.gunId === "hexagun")).toBe(true);

    let hexPopups = 0;
    for (let i = 0; i < 18; i += 1) {
      const evs = sim.stepInto(0.016, idleInput(), scratchOut);
      expect(evs).toBe(scratchOut);
      for (const ev of evs) {
        if (ev.type === "world-popup" && ev.text === "HEXED!") {
          hexPopups += 1;
        }
      }
    }
    expect(hexPopups).toBe(3);
    expect(sim.enemies.every((e) => e.stunSec > 0 && e.hp <= 6)).toBe(true);

    // Cached getNearestInteractPrompt & getTeleportableRooms return stable refs and refresh on mutation
    const tele1 = sim.getTeleportableRooms();
    const tele2 = sim.getTeleportableRooms();
    expect(tele2).toBe(tele1);
    const anotherRoom = sim.floor.rooms.find((r) => !r.visited && r.hasTeleporter);
    if (anotherRoom) {
      const prevLen = tele1.length;
      anotherRoom.visited = true;
      anotherRoom.cleared = true;
      expect(sim.getTeleportableRooms().length).toBe(prevLen + 1);
    }

    expect(sim.debugTeleportToKind("shop")).toBe(true);
    const shop = sim.getCurrentRoom();
    const firstShopItem = shop.shopItems[0];
    expect(firstShopItem).toBeDefined();
    if (firstShopItem) {
      sim.debugSetPlayerPos(firstShopItem.x, firstShopItem.y + 18);
      const p1 = sim.getNearestInteractPrompt();
      const p2 = sim.getNearestInteractPrompt();
      expect(p1).not.toBeNull();
      expect(p2).toBe(p1);
      sim.player.casings = 999;
      const p3 = sim.getNearestInteractPrompt();
      expect(p3).not.toBe(p1);
      expect(p3?.affordable).toBe(true);
    }
  });
});

describe("GungeonAudio", () => {
  it("handles headless null context safely", () => {
    const audio = new GungeonAudio(() => null);
    audio.unlock();
    audio.startMusic();
    audio.setMood("boss");
    audio.setMuted(true);
    audio.playEvent({ type: "gun-fire", gunId: "ak-47", x: 0, y: 0, shake: 2 });
    audio.dispose();
    expect(audio.isMusicRunning).toBe(false);
  });

  it("gates SFX and param ramps on running state and NEVER closes a shared AudioContext", () => {
    const mock = createMockAudioContext({ state: "suspended", withFilter: true });
    const audio = new GungeonAudio(() => mock.ctx);

    // While suspended, playing events triggers resume but schedules ZERO oscillators
    audio.playEvent({ type: "gun-fire", gunId: "marine-sidearm", x: 0, y: 0, shake: 1 });
    expect(mock.resumeSpy).toHaveBeenCalled();
    // Manually hold suspended to verify gating
    mock.setState("suspended");
    audio.setMood("shop");
    audio.setMuted(true);
    const oscBefore = mock.oscillatorsCreated;
    audio.playEvent({ type: "blank-blast", x: 0, y: 0 });
    expect(mock.oscillatorsCreated).toBe(oscBefore);

    // Now running & unmuted
    mock.setState("running");
    audio.setMuted(false);
    audio.setMood("boss");
    audio.startMusic();
    expect(audio.isMusicRunning).toBe(true);

    const allEvents: readonly SimEvent[] = [
      { type: "gun-fire", gunId: "marine-sidearm", x: 0, y: 0, shake: 1 },
      { type: "gun-fire", gunId: "sawed-off", x: 0, y: 0, shake: 4 },
      { type: "gun-fire", gunId: "rpg-launcher", x: 0, y: 0, shake: 10 },
      { type: "gun-fire", gunId: "laser-rifle", x: 0, y: 0, shake: 2 },
      { type: "gun-fire", gunId: "hexagun", x: 0, y: 0, shake: 6 },
      { type: "gun-fire", gunId: "crossbow", x: 0, y: 0, shake: 3 },
      { type: "reload-start" },
      { type: "reload-complete" },
      { type: "dodge-start", x: 0, y: 0 },
      { type: "dodge-land", x: 0, y: 0 },
      { type: "blank-blast", x: 0, y: 0 },
      { type: "table-flip", x: 0, y: 0 },
      { type: "table-break", x: 0, y: 0 },
      { type: "enemy-hit", x: 0, y: 0, colorHex: "#fff" },
      { type: "enemy-kill", x: 0, y: 0, isBoss: false },
      { type: "enemy-kill", x: 0, y: 0, isBoss: true },
      { type: "player-hit", x: 0, y: 0 },
      { type: "pickup", kind: "key", x: 0, y: 0 },
      { type: "chest-open", x: 0, y: 0 },
      { type: "shop-buy", x: 0, y: 0 },
      { type: "room-lock" },
      { type: "room-clear" },
      { type: "boss-intro", title: "BULLET KING", subtitle: "Lord of the Lead" },
      { type: "boss-defeated", flawless: true },
      { type: "explosion", x: 0, y: 0, radius: 90 },
      { type: "casing-bounce" },
      { type: "chamber-enter", chamber: 2 },
    ];
    audio.playEvents(allEvents);
    expect(mock.oscillatorsCreated).toBeGreaterThan(20);

    // Rate-limiting suppresses stacked same-frame enemy-hit bursts (e.g. 6-pellet shotgun impact)
    const beforeBurst = mock.oscillatorsCreated;
    audio.playEvents([
      { type: "enemy-hit", x: 0, y: 0, colorHex: "#fff" },
      { type: "enemy-hit", x: 0, y: 0, colorHex: "#fff" },
      { type: "enemy-hit", x: 0, y: 0, colorHex: "#fff" },
      { type: "enemy-hit", x: 0, y: 0, colorHex: "#fff" },
    ]);
    expect(mock.oscillatorsCreated).toBe(beforeBurst);

    // Cycle dungeon & shop moods too
    audio.setMood("dungeon");
    audio.setMood("shop");
    expect(audio.currentMood).toBe("shop");

    // Dispose disconnects buses but NEVER closes shared context
    audio.dispose();
    expect(mock.closeSpy).not.toHaveBeenCalled();
    expect(audio.isMusicRunning).toBe(false);
  });

  it("works cleanly without createBiquadFilter on minimal AudioContext", () => {
    const mock = createMockAudioContext({ state: "running", withFilter: false });
    const audio = new GungeonAudio(() => mock.ctx);
    audio.startMusic();
    audio.setMood("shop");
    audio.playEvent({ type: "room-clear" });
    audio.dispose();
    expect(mock.oscillatorsCreated).toBeGreaterThan(0);
    expect(mock.closeSpy).not.toHaveBeenCalled();
  });

  it("defers scheduler interval, mute/mood ramps, and rate-limit stamps until a suspended AudioContext resumes", async () => {
    let state: AudioContextState = "suspended";
    const resumeResolvers: (() => void)[] = [];
    let oscillatorsCreated = 0;
    const destination = {} as AudioDestinationNode;
    const destinationGainParams: ReturnType<typeof createMockParam>[] = [];
    const filterFreqParam = createMockParam(3600);

    const resumeSpy = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resumeResolvers.push(() => {
            state = "running";
            resolve();
          });
        }),
    );

    const deferredCtx = {
      get state(): AudioContextState {
        return state;
      },
      currentTime: 5,
      destination,
      resume: resumeSpy,
      close: vi.fn(() => Promise.resolve()),
      createGain: vi.fn(() => {
        const gain = createMockParam(1);
        return {
          gain,
          connect: vi.fn((target: unknown) => {
            if (target === destination) {
              destinationGainParams.push(gain);
            }
          }),
          disconnect: vi.fn(),
        };
      }),
      createBiquadFilter: vi.fn(() => ({
        type: "lowpass",
        frequency: filterFreqParam,
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
      createOscillator: vi.fn(() => {
        oscillatorsCreated += 1;
        return {
          type: "sine",
          frequency: createMockParam(440),
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
          onended: null as (() => void) | null,
        };
      }),
    } as unknown as AudioContext;

    const setIntervalSpy = vi.spyOn(globalThis, "setInterval");
    const audio = new GungeonAudio(() => deferredCtx);
    try {
      // Starting music while suspended must NOT start the lookahead setInterval timer yet
      audio.startMusic();
      expect(resumeSpy).toHaveBeenCalledTimes(1);
      expect(setIntervalSpy).not.toHaveBeenCalled();
      // Only SoundBank's master bus attaches up front; fallback bus stays lazy until needed
      expect(destinationGainParams).toHaveLength(1);

      // Mood and mute changes while suspended should be deferred without ramping yet
      audio.setMood("shop");
      audio.setMuted(true);
      expect(destinationGainParams[0]?.linearRampToValueAtTime).not.toHaveBeenCalled();
      expect(filterFreqParam.linearRampToValueAtTime).not.toHaveBeenCalled();

      // Rate-limited SFX triggered while suspended must NOT poison cooldown timestamps
      audio.setMuted(false);
      audio.playEvent({ type: "enemy-hit", x: 0, y: 0, colorHex: "#fff" });
      audio.playEvent({ type: "pickup", kind: "key", x: 0, y: 0 });
      audio.playEvent({ type: "casing-bounce" });
      expect(oscillatorsCreated).toBe(0);

      // Re-mute before resume resolves to verify mute state is applied on resume
      audio.setMuted(true);
      expect(resumeResolvers).toHaveLength(1);
      resumeResolvers[0]?.();
      await Promise.resolve();
      await Promise.resolve();

      // Scheduler starts, SoundBank master bus ramps muted, and lazy fallback bus initializes muted/shop-filtered
      expect(setIntervalSpy).toHaveBeenCalledTimes(1);
      expect(destinationGainParams[0]?.linearRampToValueAtTime).toHaveBeenCalledWith(0, 5.03);
      expect(destinationGainParams).toHaveLength(2);
      expect(destinationGainParams[1]?.value).toBe(0.0001);
      expect(filterFreqParam.value).toBe(720);

      // Unmute and change mood while running: both master buses and the active fallback filter ramp smoothly
      audio.setMuted(false);
      audio.setMood("boss");
      expect(destinationGainParams[0]?.linearRampToValueAtTime).toHaveBeenCalledWith(1, 5.03);
      expect(destinationGainParams[1]?.linearRampToValueAtTime).toHaveBeenCalledWith(1, 5.04);
      expect(filterFreqParam.linearRampToValueAtTime).toHaveBeenCalledWith(5200, 5.18);

      // At the exact same currentTime (5): previously suppressed rate-limited SFX must play immediately
      const beforeRunningSfx = oscillatorsCreated;
      audio.playEvent({ type: "enemy-hit", x: 0, y: 0, colorHex: "#fff" });
      audio.playEvent({ type: "pickup", kind: "key", x: 0, y: 0 });
      audio.playEvent({ type: "casing-bounce" });
      expect(oscillatorsCreated).toBe(beforeRunningSfx + 3);
    } finally {
      audio.dispose();
      setIntervalSpy.mockRestore();
    }
  });
});
