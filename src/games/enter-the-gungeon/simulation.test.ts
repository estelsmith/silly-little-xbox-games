import { describe, expect, it, vi } from "vitest";
import type { StorageLike } from "../../shared/storage.ts";
import { GungeonAudio } from "./audio.ts";
import {
  BOSSES,
  ENEMIES,
  GUNGEONEER_IDS,
  GUNGEONEERS,
  GUNS,
  LOOT_GUN_IDS,
  LOOT_PASSIVE_IDS,
  PASSIVES,
  pickChestRarity,
  pickLootGun,
  pickLootPassive,
} from "./catalog.ts";
import {
  BLANK_RADIUS,
  CHAMBER_NAMES,
  MAX_ACTIVE_ENEMIES,
  MAX_ACTIVE_HAZARDS,
  MAX_ACTIVE_PROJECTILES,
  MAX_ROOM_PICKUPS,
  TILE_SIZE,
} from "./constants.ts";
import { createGungeonDebugHandle } from "./debugHandle.ts";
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
import { GungeonSimulation } from "./simulation.ts";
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
  it("defines all 4 gungeoneers, 12 guns, 13 passives, 9 enemies, and 4 bosses", () => {
    expect(GUNGEONEER_IDS).toHaveLength(4);
    expect(Object.keys(GUNGEONEERS)).toHaveLength(4);
    expect(Object.keys(GUNS)).toHaveLength(12);
    expect(Object.keys(PASSIVES)).toHaveLength(13);
    expect(Object.keys(ENEMIES)).toHaveLength(9);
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

  it("picks chest rarities, unowned loot guns, and unowned loot passives deterministically", () => {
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

  it("applies Pilot 20% discount to Bello shop prices and validates geometry helpers", () => {
    const regular = generateChamberFloor(1, 777, false);
    const pilot = generateChamberFloor(1, 777, true);
    const regShop = regular.rooms[regular.shopRoomId];
    const pilotShop = pilot.rooms[pilot.shopRoomId];
    expect(regShop?.shopItems).toHaveLength(4);
    expect(pilotShop?.shopItems).toHaveLength(4);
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

    sim.startRun("hunter", 101);
    expect(sim.player.weapons.map((w) => w.gunId)).toEqual(["rusty-sidearm", "crossbow"]);

    sim.startRun("convict", 101);
    expect(sim.player.weapons.map((w) => w.gunId)).toEqual(["budget-revolver", "sawed-off"]);

    sim.startRun("pilot", 101);
    expect(sim.player.keys).toBe(2);
    expect(sim.player.passives).toContain("disarming-personality");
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
    expect(sim.player.keys).toBe(1);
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
    expect(shop.shopItems).toHaveLength(4);

    // Unaffordable purchase rejected
    const keyItem = shop.shopItems[0];
    expect(keyItem).toBeDefined();
    if (!keyItem) return;
    sim.debugSetPlayerPos(keyItem.x, keyItem.y + 24);
    expect(sim.getNearestInteractPrompt()?.affordable).toBe(false);
    sim.step(0.016, idleInput({ interactJustPressed: true }));
    expect(keyItem.purchased).toBe(false);

    // Buy all 4 items with casings
    sim.player.casings = 200;
    sim.player.halfHearts = 2;
    for (const item of shop.shopItems) {
      sim.debugSetPlayerPos(item.x, item.y + 20);
      const buyEv = sim.step(0.016, idleInput({ interactJustPressed: true }));
      expect(buyEv.some((e) => e.type === "shop-buy")).toBe(true);
      expect(item.purchased).toBe(true);
    }
    expect(sim.player.keys).toBe(3);
    expect(sim.player.halfHearts).toBe(4);
    expect(sim.player.blanks).toBe(3);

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
      sim.step(0.05, idleInput());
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

    // Cycle all 4 Bullet King patterns
    const king = sim.enemies[0];
    expect(king).toBeDefined();
    if (!king) return;
    expect(king.kind).toBe("bullet-king");
    sim.godMode = true;
    for (let p = 0; p < 4; p += 1) {
      king.attackCooldown = 0.01;
      sim.step(0.05, idleInput());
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
      sim.step(0.05, idleInput());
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
      spawnEnemy: () => {},
      spawnBoss: () => {},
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

  it("discounts shop prices exactly once (20%, not 36%) for non-Pilot holding Disarming Personality across chambers", () => {
    const sim = new GungeonSimulation(2468);
    sim.startRun("marine", 2468);

    // Chamber 1 generated without discount
    expect(sim.floor.shopDiscountApplied).toBe(false);
    expect(sim.debugTeleportToKind("shop")).toBe(true);
    const ch1Key = sim.getCurrentRoom().shopItems.find((i) => i.kind === "key");
    expect(ch1Key).toBeDefined();
    if (!ch1Key) return;
    expect(sim.getEffectiveShopPrice(ch1Key)).toBe(25);

    // Grant Disarming Personality mid-Chamber 1 -> dynamically discounted 20% (25 -> 20)
    sim.debugGivePassive("disarming-personality");
    expect(sim.getEffectiveShopPrice(ch1Key)).toBe(20);

    // Advance to Chamber 2 -> floor bakes 20% discount AND sets shopDiscountApplied = true
    sim.advanceToNextChamber();
    expect(sim.floor.chamber).toBe(2);
    expect(sim.floor.shopDiscountApplied).toBe(true);
    expect(sim.debugTeleportToKind("shop")).toBe(true);
    const ch2Key = sim.getCurrentRoom().shopItems.find((i) => i.kind === "key");
    expect(ch2Key).toBeDefined();
    if (!ch2Key) return;
    expect(ch2Key.price).toBe(20);
    // Must stay 20 (single 20% discount), NOT 16 (double 36% discount)
    expect(sim.getEffectiveShopPrice(ch2Key)).toBe(20);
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
    const masterGainParam = createMockParam(1);
    const filterFreqParam = createMockParam(3600);
    let gainCallCount = 0;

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
      destination: {} as AudioDestinationNode,
      resume: resumeSpy,
      close: vi.fn(() => Promise.resolve()),
      createGain: vi.fn(() => {
        gainCallCount += 1;
        return {
          gain: gainCallCount === 1 ? masterGainParam : createMockParam(1),
          connect: vi.fn(),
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

      // Mood and mute changes while suspended should be deferred without ramping yet
      audio.setMood("shop");
      audio.setMuted(true);
      expect(masterGainParam.linearRampToValueAtTime).not.toHaveBeenCalled();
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

      // Scheduler starts and deferred mute/mood ramps apply once running
      expect(setIntervalSpy).toHaveBeenCalledTimes(1);
      expect(masterGainParam.linearRampToValueAtTime).toHaveBeenCalledWith(0.0001, 5.04);
      expect(filterFreqParam.linearRampToValueAtTime).toHaveBeenCalledWith(720, 5.18);

      // Unmute at the exact same currentTime (5): previously suppressed SFX must play immediately
      audio.setMuted(false);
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
