import { describe, expect, it, vi } from "vitest";
import { createSeededRandom } from "../../shared/gameMath.ts";
import { BOSSES, BREACH_UNLOCK_CATALOG, CHAMBERS, ENEMIES } from "./catalog.ts";
import { pickBossEncounterForChamber, spawnBossEncounter, stepBossEnemy } from "./bossAi.ts";
import {
  BREACH_CHAR_SPOTS,
  BREACH_KEEP_DOOR_POS,
  BREACH_ROOM_HEIGHT,
  BREACH_ROOM_WIDTH,
  BREACH_UNLOCK_STAND_POS,
  createWalkableBreachState,
  stepWalkableBreach,
  tryBuyBreachUnlock,
} from "./breach.ts";
import {
  CHEST_FUSE_DURATION_SEC,
  PLAYER_RADIUS,
  TILE_SIZE,
  WALL_MARGIN_BOTTOM,
  WALL_MARGIN_TOP,
  WALL_MARGIN_X,
} from "./constants.ts";
import {
  circleIntersectsBox,
  generateChamberFloor,
  getRoomDoorPosition,
  getRoomSpawnAfterDoor,
  isCircleClearOfRoomObstacles,
  oppositeDirection,
} from "./dungeonGen.ts";
import {
  type AiCombatContext,
  type EnemyBulletOptions,
  type EnemyBulletVisual,
  dealsContactDamage,
  getEnemyTelegraphDuration,
  isCircleClearOfRoom,
  isEnemyFlying,
  moveEnemyInRoom,
  pointToSegmentDistSq,
  raycastRoomEndpoint,
  stepRegularEnemy,
} from "./enemyAi.ts";
import { RoomFlowField, computeEnemySeparation, hasLineOfSight } from "./pathfinding.ts";
import { DEFAULT_GUNGEON_RECORDS } from "./storage.ts";
import type {
  BeamState,
  BossEncounterId,
  BossKind,
  ChamberNumber,
  EnemyKind,
  EnemyState,
  GungeonRecords,
  HazardState,
  PlayerState,
  ProjectileState,
  RectBox,
  RoomData,
  RoomShape,
  SimEvent,
} from "./types.ts";

function makeOpenRoom(overrides: Partial<RoomData> = {}): RoomData {
  const cols = overrides.cols ?? 24;
  const rows = overrides.rows ?? 14;
  return {
    id: 1,
    gridX: 0,
    gridY: 0,
    kind: "combat",
    shape: "rect",
    cols,
    rows,
    width: cols * TILE_SIZE,
    height: rows * TILE_SIZE,
    pits: [],
    pillars: [],
    pillarBoxes: [],
    pitBoxes: [],
    voidBoxes: [],
    iceBoxes: [],
    shopCounterBox: null,
    doors: [],
    hasTeleporter: true,
    hasHeartDispenser: false,
    seed: 101,
    visited: true,
    cleared: false,
    locked: true,
    enemiesSpawned: true,
    waveIndex: 1,
    waveCount: 1,
    pillarDamage: [],
    tables: [],
    chests: [],
    shrines: [],
    npcs: [],
    corpses: [],
    shopItems: [],
    breakables: [],
    pickups: [],
    decals: [],
    secretWall: null,
    elevatorOpen: false,
    ...overrides,
  };
}

function makePlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    gungeoneerId: "marine",
    x: 480,
    y: 300,
    vx: 0,
    vy: 0,
    safeX: 480,
    safeY: 300,
    aimAngle: 0,
    facingX: 1,
    halfHearts: 6,
    maxHalfHearts: 6,
    armor: 0,
    blanks: 2,
    keys: 1,
    casings: 0,
    weapons: [],
    activeWeaponIndex: 0,
    previousWeaponIndex: 0,
    passives: [],
    activeItems: [],
    activeItemIndex: 0,
    activeSynergies: [],
    junkCount: 0,
    curse: 0,
    coolness: 0,
    burnMeter: 0,
    pitFallSec: 0,
    chargeSec: 0,
    emptyThrowChargeSec: 0,
    doubleVisionSec: 0,
    tableSightSec: 0,
    tableRageSec: 0,
    petrifiedSec: 0,
    chaffStealReady: false,
    recoilKick: 0,
    fireCooldownSec: 0,
    isReloading: false,
    reloadElapsedSec: 0,
    reloadDurationSec: 1,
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
    ...overrides,
  };
}

let nextTestEnemyId = 1;

function makeEnemy(
  kind: EnemyKind | BossKind,
  isBoss: boolean,
  overrides: Partial<EnemyState> = {},
): EnemyState {
  const id = nextTestEnemyId;
  nextTestEnemyId += 1;
  const maxHp = isBoss ? BOSSES[kind as BossKind].maxHp : ENEMIES[kind as EnemyKind].maxHp;
  const radius = isBoss ? BOSSES[kind as BossKind].radius : ENEMIES[kind as EnemyKind].radius;
  const x = overrides.x ?? 320;
  const y = overrides.y ?? 260;
  return {
    id,
    kind,
    isBoss,
    x,
    y,
    vx: 0,
    vy: 0,
    radius,
    hp: maxHp,
    maxHp,
    facingX: 1,
    aimAngle: 0,
    stateTimer: 0,
    attackCooldown: 0.05,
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
    jammed: false,
    chillSec: 0,
    airborneSec: 0,
    airborneDurationSec: 0,
    leapStartX: x,
    leapStartY: y,
    leapTargetX: x,
    leapTargetY: y,
    shellClosed: !isBoss && kind === "lead-maiden",
    skullReviveSec: 0,
    phase: 1,
    darknessSec: 0,
    petrifyFlashSec: 0,
    sniperSightX: x,
    sniperSightY: y,
    sniperSightActive: false,
    heartExposedSec: 0,
    ...overrides,
  };
}

interface RecordedBullet {
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly speed: number;
  readonly radius: number;
  readonly visual: EnemyBulletVisual;
  readonly opts?: EnemyBulletOptions;
}

interface RecordedHazard {
  readonly kind: HazardState["kind"];
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly durationSec: number;
  readonly sourceLabel?: string;
}

interface AiHarness {
  readonly room: RoomData;
  readonly player: PlayerState;
  readonly enemies: EnemyState[];
  readonly projectiles: ProjectileState[];
  readonly bullets: RecordedBullet[];
  readonly hazards: RecordedHazard[];
  readonly beams: BeamState[];
  readonly explosions: { x: number; y: number; radius: number; damagePlayer?: boolean }[];
  readonly sigils: { kind: EnemyKind; x: number; y: number }[];
  readonly events: SimEvent[];
  readonly damagePlayerSpy: ReturnType<typeof vi.fn>;
  readonly knockbackPlayerSpy: ReturnType<typeof vi.fn>;
  readonly shakeSpy: ReturnType<typeof vi.fn>;
  readonly flowField: RoomFlowField;
  ctx: AiCombatContext;
  stepRegular(enemy: EnemyState, dtSec: number, index?: number): void;
  stepBoss(boss: EnemyState, dtSec: number): void;
}

function createAiHarness(
  options: {
    room?: RoomData;
    player?: PlayerState;
    chamber?: ChamberNumber;
    seed?: number;
    useSigils?: boolean;
    useCustomKnockback?: boolean;
  } = {},
): AiHarness {
  const room = options.room ?? makeOpenRoom();
  const player = options.player ?? makePlayer();
  const enemies: EnemyState[] = [];
  const projectiles: ProjectileState[] = [];
  const bullets: RecordedBullet[] = [];
  const hazards: RecordedHazard[] = [];
  const beams: BeamState[] = [];
  const explosions: { x: number; y: number; radius: number; damagePlayer?: boolean }[] = [];
  const sigils: { kind: EnemyKind; x: number; y: number }[] = [];
  const events: SimEvent[] = [];
  const damagePlayerSpy = vi.fn();
  const knockbackPlayerSpy = vi.fn();
  const shakeSpy = vi.fn();
  const rng = createSeededRandom(options.seed ?? 4242);
  const flowField = new RoomFlowField();
  flowField.rebuild(room, player.x, player.y);

  const mutableCtx = {
    room,
    player,
    enemies,
    projectiles,
    chamber: options.chamber ?? 1,
    dtSec: 0.05,
    rng,
    flowField,
    hasLineOfSight,
    computeSeparation: computeEnemySeparation,
    spawnEnemyBullet: (
      x: number,
      y: number,
      angle: number,
      speed: number,
      radius: number,
      visual: EnemyBulletVisual,
      opts?: EnemyBulletOptions,
    ) => {
      bullets.push({
        x,
        y,
        angle,
        speed,
        radius,
        visual,
        ...(opts ? { opts: { ...opts } } : {}),
      });
    },
    spawnEnemy: (
      kind: EnemyKind | BossKind,
      isBoss: boolean,
      x: number,
      y: number,
      opts?: { readonly hostile?: boolean; readonly jammed?: boolean },
    ) => {
      const entity = makeEnemy(kind, isBoss, {
        x,
        y,
        hostile: opts?.hostile ?? true,
        jammed: opts?.jammed ?? false,
      });
      enemies.push(entity);
      return entity;
    },
    ...(options.useSigils !== false
      ? {
          queueSummonSigil: (kind: EnemyKind, x: number, y: number) => {
            sigils.push({ kind, x, y });
          },
        }
      : {}),
    spawnHazard: (
      kind: HazardState["kind"],
      x: number,
      y: number,
      radius: number,
      durationSec: number,
      sourceLabel?: string,
    ) => {
      hazards.push({
        kind,
        x,
        y,
        radius,
        durationSec,
        ...(sourceLabel !== undefined ? { sourceLabel } : {}),
      });
    },
    spawnBeam: (beam: BeamState) => {
      beams.push(beam);
    },
    spawnExplosion: (x: number, y: number, radius: number, damagePlayer?: boolean) => {
      explosions.push({ x, y, radius, ...(damagePlayer !== undefined ? { damagePlayer } : {}) });
    },
    damagePlayer: damagePlayerSpy,
    ...(options.useCustomKnockback !== false ? { knockbackPlayer: knockbackPlayerSpy } : {}),
    addScreenShake: shakeSpy,
    emit: (ev: SimEvent) => {
      events.push(ev);
    },
  };

  return {
    room,
    player,
    enemies,
    projectiles,
    bullets,
    hazards,
    beams,
    explosions,
    sigils,
    events,
    damagePlayerSpy,
    knockbackPlayerSpy,
    shakeSpy,
    flowField,
    ctx: mutableCtx,
    stepRegular(enemy: EnemyState, dtSec: number, index?: number): void {
      mutableCtx.dtSec = dtSec;
      enemy.stateTimer += dtSec;
      enemy.aimAngle = Math.atan2(player.y - enemy.y, player.x - enemy.x);
      const idx = index ?? enemies.indexOf(enemy);
      stepRegularEnemy(enemy, idx >= 0 ? idx : 0, mutableCtx);
    },
    stepBoss(boss: EnemyState, dtSec: number): void {
      mutableCtx.dtSec = dtSec;
      boss.stateTimer += dtSec;
      boss.aimAngle = Math.atan2(player.y - boss.y, player.x - boss.x);
      stepBossEnemy(boss, mutableCtx);
    },
  };
}

describe("pathfinding.ts", () => {
  it("builds a cached BFS RoomFlowField routing around pillars, pits, voidBoxes, and shop counters", () => {
    const flow = new RoomFlowField();
    const out = { x: 0, y: 0 };

    // Before rebuild: returns false cleanly
    expect(flow.sampleDirection(200, 200, out)).toBe(false);
    expect(out).toEqual({ x: 0, y: 0 });

    // Vertical wall of pillars + pits + void corner blocking north through row 10, leaving ONLY south gap open
    const barrierPillar: RectBox = {
      x: 11 * TILE_SIZE,
      y: 1 * TILE_SIZE,
      w: 2 * TILE_SIZE,
      h: 8 * TILE_SIZE,
    };
    const pitBox: RectBox = {
      x: 11 * TILE_SIZE,
      y: 9 * TILE_SIZE,
      w: 2 * TILE_SIZE,
      h: 2 * TILE_SIZE,
    };
    const voidBox: RectBox = {
      x: 1 * TILE_SIZE,
      y: 1 * TILE_SIZE,
      w: 3 * TILE_SIZE,
      h: 3 * TILE_SIZE,
    };
    const shopCounterBox: RectBox = {
      x: 6 * TILE_SIZE,
      y: 3 * TILE_SIZE,
      w: 3 * TILE_SIZE,
      h: 1 * TILE_SIZE,
    };
    const room = makeOpenRoom({
      pillarBoxes: [barrierPillar],
      pitBoxes: [pitBox],
      voidBoxes: [voidBox],
      shopCounterBox,
    });

    // Target on east side (col 16, row 6)
    const targetX = 16.5 * TILE_SIZE;
    const targetY = 6.5 * TILE_SIZE;
    flow.rebuild(room, targetX, targetY);

    // Same tile cache hit: calling rebuild again with slightly shifted coords in same tile is a no-op
    flow.rebuild(room, targetX + 4, targetY - 4);

    // Sampling at the target tile itself returns false (curDist === 0)
    expect(flow.sampleDirection(targetX, targetY, out)).toBe(false);

    // Sampling on west side of barrier routes AROUND the barrier (southward through row 11/12 gap)
    const westX = 9.5 * TILE_SIZE;
    const westY = 6.5 * TILE_SIZE;
    expect(flow.sampleDirection(westX, westY, out)).toBe(true);
    expect(Math.hypot(out.x, out.y)).toBeCloseTo(1, 3);
    // Must not steer straight east into the solid pillar barrier
    expect(out.y).toBeGreaterThan(0.5);

    // Target inside a blocked pillar still seeds from nearest walkable neighbor
    flow.rebuild(room, 11.5 * TILE_SIZE, 5.5 * TILE_SIZE);
    expect(flow.sampleDirection(15.5 * TILE_SIZE, 5.5 * TILE_SIZE, out)).toBe(true);
    expect(out.x).toBeLessThan(0);

    // Invalidate forces rebuild & oversized room (> 32x20) grows typed arrays cleanly
    flow.invalidate();
    const giantRoom = makeOpenRoom({ id: 99, cols: 36, rows: 24 });
    flow.rebuild(giantRoom, 30.5 * TILE_SIZE, 18.5 * TILE_SIZE);
    expect(flow.sampleDirection(5.5 * TILE_SIZE, 5.5 * TILE_SIZE, out)).toBe(true);
    expect(out.x).toBeGreaterThan(0);
    expect(out.y).toBeGreaterThan(0);

    // Fully blocked room fails gracefully without throwing
    const blockedRoom = makeOpenRoom({
      id: 100,
      cols: 6,
      rows: 6,
      pillarBoxes: [{ x: 0, y: 0, w: 6 * TILE_SIZE, h: 6 * TILE_SIZE }],
    });
    flow.rebuild(blockedRoom, 100, 100);
    expect(flow.sampleDirection(100, 100, out)).toBe(false);
  });

  it("evaluates slab raycast hasLineOfSight against pillars and voidBoxes (ignoring pits)", () => {
    const room = makeOpenRoom({
      pillarBoxes: [{ x: 300, y: 200, w: 80, h: 80 }],
      voidBoxes: [{ x: 600, y: 100, w: 120, h: 100 }],
      pitBoxes: [{ x: 450, y: 340, w: 80, h: 80 }],
    });

    // Clear horizontal, vertical, and diagonal sightlines
    expect(hasLineOfSight(room, 120, 120, 480, 120)).toBe(true);
    expect(hasLineOfSight(room, 120, 120, 120, 400)).toBe(true);
    expect(hasLineOfSight(room, 120, 380, 560, 380)).toBe(true); // crosses pit -> LOS still true!

    // Blocked by pillar (horizontal, vertical, diagonal)
    expect(hasLineOfSight(room, 200, 240, 450, 240)).toBe(false);
    expect(hasLineOfSight(room, 340, 120, 340, 360)).toBe(false);
    expect(hasLineOfSight(room, 240, 180, 420, 310)).toBe(false);
    // Vertical ray strictly outside pillar X range stays clear
    expect(hasLineOfSight(room, 200, 120, 200, 360)).toBe(true);
    // Horizontal ray strictly outside pillar Y range stays clear
    expect(hasLineOfSight(room, 200, 320, 450, 320)).toBe(true);

    // Blocked by voidBox
    expect(hasLineOfSight(room, 540, 150, 760, 150)).toBe(false);
    expect(hasLineOfSight(room, 760, 150, 540, 150)).toBe(false);
  });

  it("computes pairwise enemy separation with airborne exclusion, coincidence breaking, and magnitude cap", () => {
    const out = { x: 0, y: 0 };

    // Dead or missing index yields zero
    const dead = makeEnemy("bullet-kin", false, { alive: false, x: 200, y: 200 });
    computeEnemySeparation([dead], 0, out);
    expect(out).toEqual({ x: 0, y: 0 });
    computeEnemySeparation([dead], 5, out);
    expect(out).toEqual({ x: 0, y: 0 });

    // Nearby alive pair pushes apart; airborne and far enemies ignored
    const e1 = makeEnemy("bullet-kin", false, { x: 200, y: 200 });
    const e2 = makeEnemy("bullet-kin", false, { x: 214, y: 200 });
    const airborne = makeEnemy("gatling-gull", true, { x: 202, y: 200, airborneSec: 0.4 });
    const far = makeEnemy("bullet-kin", false, { x: 500, y: 500 });
    computeEnemySeparation([e1, e2, airborne, far], 0, out);
    expect(out.x).toBeLessThan(0);
    expect(Math.abs(out.y)).toBeLessThan(0.01);

    // Coincident enemies break symmetry deterministically
    const c1 = makeEnemy("bullet-kin", false, { x: 300, y: 300 });
    const c2 = makeEnemy("bullet-kin", false, { x: 300, y: 300 });
    computeEnemySeparation([c1, c2], 0, out);
    expect(Math.hypot(out.x, out.y)).toBeGreaterThan(0.5);

    // Dense crowd clamps magnitude to <= 1.5
    const crowd: EnemyState[] = [makeEnemy("bullet-kin", false, { x: 300, y: 300 })];
    for (let i = 0; i < 8; i += 1) {
      crowd.push(makeEnemy("bullet-kin", false, { x: 304, y: 300 + (i % 2) * 2 }));
    }
    computeEnemySeparation(crowd, 0, out);
    expect(Math.hypot(out.x, out.y)).toBeCloseTo(1.5, 3);
  });
});

describe("breach.ts", () => {
  it("handles walkable movement, central blue-orb table collision, Raider stations, unlock stand, and Keep stairwell", () => {
    const state = createWalkableBreachState("marine");
    expect(state.x).toBe(BREACH_ROOM_WIDTH * 0.5);
    expect(state.y).toBe(392);
    expect(state.facingX).toBe(-1);

    const pilotState = createWalkableBreachState("pilot");
    expect(pilotState.facingX).toBe(1);

    // Idle animates slowly and clears expired unlockNotice
    state.unlockNotice = "TEST NOTICE";
    state.unlockNoticeTimerSec = 0.04;
    const idleRes = stepWalkableBreach(state, 0.05, 0, 0, DEFAULT_GUNGEON_RECORDS);
    expect(idleRes.selected).toBeNull();
    expect(idleRes.enterKeep).toBe(false);
    expect(state.unlockNotice).toBe("");
    expect(state.animTime).toBeGreaterThan(0);

    // Diagonal movement normalizes speed and updates facingX
    const startX = state.x;
    const startY = state.y;
    stepWalkableBreach(state, 0.05, 1, 1, DEFAULT_GUNGEON_RECORDS);
    expect(state.facingX).toBe(1);
    expect(Math.hypot(state.x - startX, state.y - startY)).toBeLessThanOrEqual(215 * 0.05 + 0.5);

    // Central blue-orb table collision pushes player out cleanly from outside AND when placed inside
    const tableCx = BREACH_ROOM_WIDTH * 0.5;
    state.x = tableCx;
    state.y = 330;
    for (let i = 0; i < 12; i += 1) {
      stepWalkableBreach(state, 0.05, 0, -1, DEFAULT_GUNGEON_RECORDS);
    }
    expect(state.y).toBeGreaterThanOrEqual(256 + 68 + PLAYER_RADIUS - 1);

    // Inside-box edge ejection along all 4 sides
    for (const [ix, iy] of [
      [tableCx - 45, 290], // left edge
      [tableCx + 45, 290], // right edge
      [tableCx, 260], // top edge
      [tableCx, 320], // bottom edge
    ] as const) {
      state.x = ix;
      state.y = iy;
      stepWalkableBreach(state, 0.016, 0, 0, DEFAULT_GUNGEON_RECORDS);
      expect(
        circleIntersectsBox(state.x, state.y, PLAYER_RADIUS - 0.5, {
          x: BREACH_ROOM_WIDTH * 0.5 - 48,
          y: 256,
          w: 96,
          h: 68,
        }),
      ).toBe(false);
    }

    // Room bounds clamping
    state.x = -200;
    state.y = BREACH_ROOM_HEIGHT + 200;
    stepWalkableBreach(state, 0.05, -1, 1, DEFAULT_GUNGEON_RECORDS);
    expect(state.x).toBe(72);
    expect(state.y).toBe(BREACH_ROOM_HEIGHT - 64);

    // Proximity detection for all 4 lounging Raider stations
    for (const spot of BREACH_CHAR_SPOTS) {
      state.x = spot.x + 12;
      state.y = spot.y + 10;
      const res = stepWalkableBreach(state, 0.016, 0, 0, DEFAULT_GUNGEON_RECORDS);
      expect(res.selected).toBe(spot.id);
      expect(state.nearbyGungeoneer).toBe(spot.id);
    }

    // Bolt & Sprocket unlock stand proximity (active when unlocks remain, false once all unlocked)
    state.x = BREACH_UNLOCK_STAND_POS.x + 10;
    state.y = BREACH_UNLOCK_STAND_POS.y + 10;
    const standRes = stepWalkableBreach(state, 0.016, 0, 0, DEFAULT_GUNGEON_RECORDS);
    expect(standRes.unlockStandNearby).toBe(true);
    expect(state.nearbyUnlockStand).toBe(true);

    const allUnlockedRecords: GungeonRecords = {
      ...DEFAULT_GUNGEON_RECORDS,
      unlockedGuns: BREACH_UNLOCK_CATALOG.map((e) => e.gunId),
    };
    const doneRes = stepWalkableBreach(state, 0.016, 0, 0, allUnlockedRecords);
    expect(doneRes.unlockStandNearby).toBe(false);

    // North Keep archway prompt & stairwell auto-entry
    state.x = BREACH_KEEP_DOOR_POS.x;
    state.y = BREACH_KEEP_DOOR_POS.y + 50;
    const nearRes = stepWalkableBreach(state, 0.016, 0, 0, DEFAULT_GUNGEON_RECORDS);
    expect(state.nearKeepDoor).toBe(true);
    expect(nearRes.enterKeep).toBe(false);

    state.x = BREACH_KEEP_DOOR_POS.x;
    state.y = 100;
    const enterRes = stepWalkableBreach(state, 0.016, 0, -1, DEFAULT_GUNGEON_RECORDS);
    expect(enterRes.enterKeep).toBe(true);
  });

  it("purchases Garrison Bolt & Sprocket gun unlocks sequentially with Keep Credits", () => {
    // Insufficient credits rejected without mutation
    const poor = tryBuyBreachUnlock({ ...DEFAULT_GUNGEON_RECORDS, hegemonyCredits: 2 });
    expect(poor.unlockedGun).toBeNull();
    expect(poor.cost).toBe(BREACH_UNLOCK_CATALOG[0]?.cost);
    expect(poor.nextRecords.hegemonyCredits).toBe(2);

    // Buy every gun in catalog sequentially
    let records: GungeonRecords = { ...DEFAULT_GUNGEON_RECORDS, hegemonyCredits: 200 };
    for (const entry of BREACH_UNLOCK_CATALOG) {
      const before = records.hegemonyCredits;
      const buy = tryBuyBreachUnlock(records);
      expect(buy.unlockedGun).toBe(entry.gunId);
      expect(buy.cost).toBe(entry.cost);
      expect(buy.nextRecords.hegemonyCredits).toBe(before - entry.cost);
      expect(buy.nextRecords.unlockedGuns).toContain(entry.gunId);
      records = buy.nextRecords;
    }

    // All unlocked -> returns null with 0 cost
    const exhausted = tryBuyBreachUnlock(records);
    expect(exhausted.unlockedGun).toBeNull();
    expect(exhausted.cost).toBe(0);
    expect(exhausted.nextRecords).toBe(records);
  });
});

describe("dungeonGen.ts (5 Chambers, Shapes, Secret Rooms, Shrines, NPCs, Mimics/Fuses)", () => {
  it("generates connected 12-room floors across all 5 Chambers with enterable Secret Room symmetry", () => {
    for (const chamber of [1, 2, 3, 4, 5] as const) {
      const floorA = generateChamberFloor(chamber, 2026, false);
      const floorB = generateChamberFloor(chamber, 2026, false);

      expect(floorA.chamber).toBe(chamber);
      expect(floorA.name).toBe(CHAMBERS[chamber].name);
      expect(CHAMBERS[chamber].bossPool).toContain(floorA.bossEncounter);
      expect(floorA.rooms).toHaveLength(12);
      expect(floorA.rooms.map((r) => [r.id, r.kind, r.gridX, r.gridY, r.shape])).toEqual(
        floorB.rooms.map((r) => [r.id, r.kind, r.gridX, r.gridY, r.shape]),
      );

      const counts = new Map<string, number>();
      for (const room of floorA.rooms) {
        counts.set(room.kind, (counts.get(room.kind) ?? 0) + 1);
      }
      expect(counts.get("entry")).toBe(1);
      expect(counts.get("combat")).toBe(4);
      expect(counts.get("chest")).toBe(2);
      expect(counts.get("shop")).toBe(1);
      expect(counts.get("shrine")).toBe(1);
      expect(counts.get("npc")).toBe(1);
      expect(counts.get("boss")).toBe(1);
      expect(counts.get("secret")).toBe(1);

      // All 11 main rooms reachable via reciprocal doors; Boss at max BFS distance >= 2
      const visited = new Set<number>([floorA.entryRoomId]);
      const dist = new Map<number, number>([[floorA.entryRoomId, 0]]);
      const queue: number[] = [floorA.entryRoomId];
      while (queue.length > 0) {
        const curId = queue.shift();
        if (curId === undefined) break;
        const cur = floorA.rooms[curId];
        if (!cur) continue;
        for (const door of cur.doors) {
          const target = floorA.rooms[door.targetRoomId];
          expect(target).toBeDefined();
          if (!target) continue;
          expect(
            target.doors.find(
              (d) => d.targetRoomId === cur.id && d.dir === oppositeDirection(door.dir),
            ),
          ).toBeDefined();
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
      expect(visited.size).toBe(11);
      const bossDist = dist.get(floorA.bossRoomId) ?? 0;
      expect(bossDist).toBe(Math.max(...dist.values()));
      expect(bossDist).toBeGreaterThanOrEqual(2);

      // Enterable Secret Room symmetry
      expect(floorA.secretRoomId).not.toBeNull();
      const secretRoom = floorA.rooms.find((r) => r.id === floorA.secretRoomId);
      expect(secretRoom?.kind).toBe("secret");
      expect(secretRoom?.chests).toHaveLength(2);
      expect(secretRoom?.pickups.length).toBeGreaterThanOrEqual(2);
      expect(secretRoom?.secretWall?.opened).toBe(true);

      const hostRoom = floorA.rooms.find((r) => r.id === secretRoom?.secretTargetRoomId);
      expect(hostRoom).toBeDefined();
      expect(hostRoom?.secretTargetRoomId).toBe(secretRoom?.id);
      expect(hostRoom?.secretWall?.opened).toBe(false);
      expect(hostRoom?.secretWall?.revealed).toBe(false);
      if (hostRoom?.secretWall && secretRoom?.secretWall) {
        expect(secretRoom.secretWall.dir).toBe(oppositeDirection(hostRoom.secretWall.dir));
      }

      // L-shaped Bram shop counter is clear of north spawn and Heart Dispenser
      const shop = floorA.rooms[floorA.shopRoomId];
      expect(shop?.shopCounterBox).not.toBeNull();
      expect(shop?.shopItems.length).toBeGreaterThanOrEqual(4);
      expect(shop?.shopItems.length).toBeLessThanOrEqual(5);
    }
  });

  it("exercises all 6 RoomShapes, seed-shuffled templates, Frost Crypt iceBoxes, Shrines, NPCs, Mimics, fuses, and all 8 boss arenas", () => {
    const shapesSeen = new Set<RoomShape>();
    const shrinesSeen = new Set<string>();
    const npcsSeen = new Set<string>();
    const chestRewardsSeen = new Set<string>();
    const bossesSeen = new Set<BossEncounterId>();
    let sawMimic = false;
    let sawFuse = false;
    let sawHollowIce = false;

    for (let s = 1; s <= 75; s += 1) {
      const seed = s * 197 + 13;
      const chamber = (((s - 1) % 5) + 1) as ChamberNumber;
      const floor = generateChamberFloor(chamber, seed, s % 2 === 0);
      bossesSeen.add(floor.bossEncounter);

      for (const room of floor.rooms) {
        shapesSeen.add(room.shape);

        // Verify voidBoxes never block any door position or door spawn
        for (const door of room.doors) {
          const dPos = getRoomDoorPosition(room, door.dir);
          const sPos = getRoomSpawnAfterDoor(room, door.dir);
          for (const vBox of room.voidBoxes) {
            expect(circleIntersectsBox(dPos.x, dPos.y, 12, vBox)).toBe(false);
            expect(circleIntersectsBox(sPos.x, sPos.y, 12, vBox)).toBe(false);
          }
        }
        // Verify breakables are always clear of obstacles
        for (const brk of room.breakables) {
          expect(isCircleClearOfRoomObstacles(room, brk.x, brk.y, 14)).toBe(true);
        }

        if (chamber === 4 && room.kind === "combat" && room.iceBoxes.length > 0) {
          sawHollowIce = true;
        }
        for (const shrine of room.shrines) {
          shrinesSeen.add(shrine.kind);
        }
        for (const npc of room.npcs) {
          npcsSeen.add(npc.kind);
          if (npc.kind === "cursula") {
            expect(room.shopItems).toHaveLength(3);
          }
        }
        for (const chest of room.chests) {
          chestRewardsSeen.add(chest.rewardKind);
          if (chest.isMimic) {
            expect(chest.rarity).not.toBe("brown");
            sawMimic = true;
          }
          if (chest.fuseTimerSec > 0) {
            expect(chest.fuseTimerSec).toBe(CHEST_FUSE_DURATION_SEC);
            expect(chest.isMimic).toBe(false);
            sawFuse = true;
          }
        }
      }
    }

    expect(shapesSeen).toEqual(
      new Set<RoomShape>([
        "rect",
        "chamfered",
        "l-north-east",
        "l-south-west",
        "t-north",
        "bridge-arena",
      ]),
    );
    expect(shrinesSeen).toEqual(new Set(["dice", "angel", "cleanse"]));
    expect(npcsSeen).toEqual(new Set(["sell-creep", "cursula"]));
    expect(chestRewardsSeen).toEqual(new Set(["gun", "passive", "active"]));
    expect(bossesSeen.size).toBe(8);
    expect(sawMimic).toBe(true);
    expect(sawFuse).toBe(true);
    expect(sawHollowIce).toBe(true);

    // Seed-shuffled combat templates vary across seeds
    const floor1 = generateChamberFloor(1, 1001, false);
    const floor2 = generateChamberFloor(1, 9009, false);
    const sig1 = floor1.rooms
      .filter((r) => r.kind === "combat")
      .map((r) => `${r.shape}:${String(r.pillars.length)}:${String(r.pits.length)}`)
      .join("|");
    const sig2 = floor2.rooms
      .filter((r) => r.kind === "combat")
      .map((r) => `${r.shape}:${String(r.pillars.length)}:${String(r.pits.length)}`)
      .join("|");
    expect(sig1).not.toBe(sig2);

    // Doom Pillars boss room has 4 Frost Crypt iceBoxes
    const ch4 = generateChamberFloor(4, 555, false);
    const ch4Boss = ch4.rooms[ch4.bossRoomId];
    expect(ch4.bossEncounter).toBe("kill-pillars");
    expect(ch4Boss?.iceBoxes).toHaveLength(4);
  });
});

describe("enemyAi.ts (All 12 New Shellkin, Helpers, LOS, Hexed/Chill)", () => {
  it("validates enemy helper functions (flying, contact damage, telegraphs, raycast, fallback collision)", () => {
    expect(isEnemyFlying("bullet-bat")).toBe(true);
    expect(isEnemyFlying("bookllet")).toBe(true);
    expect(isEnemyFlying("beadie")).toBe(true);
    expect(isEnemyFlying("beholster")).toBe(true);
    expect(isEnemyFlying("high-dragun")).toBe(true);
    expect(isEnemyFlying("bullet-kin")).toBe(false);

    expect(dealsContactDamage(makeEnemy("bullet-kin", false))).toBe(true);
    expect(dealsContactDamage(makeEnemy("bullet-kin", false, { alive: false }))).toBe(false);
    expect(dealsContactDamage(makeEnemy("chancellor", false, { hostile: false }))).toBe(false);
    expect(dealsContactDamage(makeEnemy("gatling-gull", true, { airborneSec: 0.3 }))).toBe(false);
    expect(dealsContactDamage(makeEnemy("shelleton", false, { skullReviveSec: 2.0 }))).toBe(false);
    expect(dealsContactDamage(makeEnemy("rubber-kin", false))).toBe(false);
    expect(dealsContactDamage(makeEnemy("dragun-knife", false))).toBe(false);

    for (const kind of Object.keys(ENEMIES) as EnemyKind[]) {
      expect(getEnemyTelegraphDuration(kind, false)).toBeGreaterThan(0);
    }
    for (const kind of Object.keys(BOSSES) as BossKind[]) {
      expect(getEnemyTelegraphDuration(kind, true)).toBeGreaterThan(0);
    }

    const room = makeOpenRoom({
      pillarBoxes: [{ x: 300, y: 200, w: 60, h: 60 }],
      voidBoxes: [{ x: 600, y: 200, w: 60, h: 60 }],
      pitBoxes: [{ x: 450, y: 340, w: 60, h: 60 }],
      shopCounterBox: { x: 200, y: 120, w: 80, h: 30 },
    });
    expect(isCircleClearOfRoom(room, 10, 10, 12, true)).toBe(false);
    expect(isCircleClearOfRoom(room, 330, 230, 12, true)).toBe(false);
    expect(isCircleClearOfRoom(room, 630, 230, 12, true)).toBe(false);
    expect(isCircleClearOfRoom(room, 480, 370, 12, true)).toBe(false);
    expect(isCircleClearOfRoom(room, 480, 370, 12, false)).toBe(true);
    expect(isCircleClearOfRoom(room, 240, 135, 12, true)).toBe(false);
    expect(isCircleClearOfRoom(room, 160, 300, 12, true)).toBe(true);

    // raycastRoomEndpoint hits pillar before wall
    const rayOut = { x: 0, y: 0 };
    raycastRoomEndpoint(room, 180, 230, 0, 800, rayOut);
    expect(rayOut.x).toBeCloseTo(300, 1);
    // raycast hitting west & north walls
    raycastRoomEndpoint(room, 180, 230, Math.PI, 800, rayOut);
    expect(rayOut.x).toBeCloseTo(WALL_MARGIN_X, 1);
    raycastRoomEndpoint(room, 180, 230, -Math.PI / 2, 800, rayOut);
    expect(rayOut.y).toBeCloseTo(WALL_MARGIN_TOP, 1);
    raycastRoomEndpoint(room, 180, 230, Math.PI / 2, 800, rayOut);
    expect(rayOut.y).toBeCloseTo(room.height - WALL_MARGIN_BOTTOM, 1);

    // pointToSegmentDistSq handles degenerate zero-length segment and midpoint projection
    expect(pointToSegmentDistSq(3, 4, 0, 0, 0, 0)).toBe(25);
    expect(pointToSegmentDistSq(5, 3, 0, 0, 10, 0)).toBe(9);

    // Fallback moveEnemyInRoom pushes out of pillar/void/pit/shopCounter
    const h = createAiHarness({ room });
    const mover = makeEnemy("bullet-kin", false, { x: 300, y: 230 });
    moveEnemyInRoom(mover, 10, 0, true, h.ctx);
    const firstPillar = room.pillarBoxes[0];
    expect(firstPillar).toBeDefined();
    if (firstPillar) {
      expect(circleIntersectsBox(mover.x, mover.y, mover.radius - 1, firstPillar)).toBe(false);
    }
  });

  it("exercises Fuse Runner self-destruct, Bumper Shell 0-dmg knockback, Spent lunge, and Prism Cube square wall", () => {
    // 1. Fuse Runner rushes & self-destructs into 10-bullet ring + explosion
    const h1 = createAiHarness({ player: makePlayer({ x: 360, y: 260 }) });
    const pin = makeEnemy("pinhead", false, { x: 310, y: 260 });
    h1.enemies.push(pin);
    h1.stepRegular(pin, 0.05); // lights fuse
    expect(pin.telegraphSec).toBeGreaterThan(0);
    expect(h1.events.some((e) => e.type === "world-popup" && e.text === "FUSE LIT!")).toBe(true);
    for (let i = 0; i < 15 && pin.alive; i += 1) {
      h1.stepRegular(pin, 0.05);
    }
    expect(pin.alive).toBe(false);
    expect(h1.bullets).toHaveLength(10);
    expect(h1.explosions).toHaveLength(1);
    expect(h1.events.some((e) => e.type === "enemy-kill" && e.enemyKind === "pinhead")).toBe(true);

    // 2. Bumper Shell lunges & bounces player with knockback (0 direct damage), both custom & fallback knockback
    const h2 = createAiHarness({
      player: makePlayer({ x: 350, y: 260 }),
      useCustomKnockback: true,
    });
    const rubber = makeEnemy("rubber-kin", false, { x: 325, y: 260, attackCooldown: 0.01 });
    h2.enemies.push(rubber);
    for (let i = 0; i < 14; i += 1) {
      h2.stepRegular(rubber, 0.05);
    }
    expect(h2.knockbackPlayerSpy).toHaveBeenCalled();
    expect(h2.damagePlayerSpy).not.toHaveBeenCalled();
    expect(h2.events.some((e) => e.type === "world-popup" && e.text === "BOING!")).toBe(true);

    // Fallback knockback path (when ctx.knockbackPlayer is omitted)
    const h2b = createAiHarness({
      player: makePlayer({ x: 335, y: 260 }),
      useCustomKnockback: false,
    });
    const rubber2 = makeEnemy("rubber-kin", false, {
      x: 320,
      y: 260,
      dodgeRollSec: 0.3,
      chargeDirX: 1,
      chargeDirY: 0,
    });
    h2b.enemies.push(rubber2);
    h2b.stepRegular(rubber2, 0.05);
    expect(h2b.player.x).toBeGreaterThan(335);

    // 3. Spent melee lunge without bullets
    const h3 = createAiHarness({ player: makePlayer({ x: 370, y: 260 }) });
    const spent = makeEnemy("spent", false, { x: 310, y: 260, attackCooldown: 0.01 });
    h3.enemies.push(spent);
    for (let i = 0; i < 12; i += 1) {
      h3.stepRegular(spent, 0.05);
    }
    expect(h3.bullets).toHaveLength(0);
    expect(spent.x).toBeGreaterThan(310);

    // 4. Prism Cube 16-bullet 4-sided expanding square wall
    const h4 = createAiHarness();
    const cub = makeEnemy("cubulon", false, { x: 300, y: 260, attackCooldown: 0.01 });
    h4.enemies.push(cub);
    for (let i = 0; i < 15 && h4.bullets.length === 0; i += 1) {
      h4.stepRegular(cub, 0.05);
    }
    expect(h4.bullets).toHaveLength(16);
    expect(h4.bullets.every((b) => b.visual === "enemy-orange")).toBe(true);
  });

  it("exercises Iron Maiden open/close shell + redirect arrows, Veteran Trooper lead aim, Deadeye Trooper laser, and Rift Weaver blink", () => {
    // 1. Iron Maiden opens shell, fires 3 bursts of 8 pause-redirect homing arrows, then closes shell
    const h1 = createAiHarness();
    const maiden = makeEnemy("lead-maiden", false, { x: 300, y: 260, attackCooldown: 0.01 });
    expect(maiden.shellClosed).toBe(true);
    h1.enemies.push(maiden);
    h1.stepRegular(maiden, 0.05); // opens shell & enters telegraph
    expect(maiden.shellClosed).toBe(false);
    for (let i = 0; i < 80 && !maiden.shellClosed; i += 1) {
      h1.stepRegular(maiden, 0.05);
    }
    expect(maiden.shellClosed).toBe(true);
    expect(h1.bullets).toHaveLength(24); // 3 bursts x 8 arrows
    expect(h1.bullets.every((b) => (b.opts?.pauseRedirectSec ?? 0) > 0)).toBe(true);
    expect(h1.bullets.every((b) => (b.opts?.homingStrength ?? 0) > 0)).toBe(true);

    // 2. Veteran Trooper predictive lead aim shifts ahead of player velocity
    const h2 = createAiHarness({
      player: makePlayer({ x: 520, y: 260, vx: 0, vy: 220 }),
    });
    const vet = makeEnemy("veteran-kin", false, { x: 260, y: 260, attackCooldown: 0.01 });
    h2.enemies.push(vet);
    for (let i = 0; i < 12 && h2.bullets.length === 0; i += 1) {
      h2.stepRegular(vet, 0.05);
    }
    expect(h2.bullets).toHaveLength(2);
    // Straight aim is 0 rad; predictive lead aim must aim south (> 0.1 rad)
    expect(h2.bullets[0]?.angle).toBeGreaterThan(0.15);

    // 2b. Veteran Trooper aiming west across the +-PI branch cut never fires backwards east
    const h2West = createAiHarness({
      player: makePlayer({ x: 220, y: 264, vx: 0, vy: -220 }),
    });
    const vetWest = makeEnemy("veteran-kin", false, { x: 520, y: 260, attackCooldown: 0.01 });
    h2West.enemies.push(vetWest);
    for (let i = 0; i < 12 && h2West.bullets.length === 0; i += 1) {
      h2West.stepRegular(vetWest, 0.05);
    }
    expect(h2West.bullets).toHaveLength(2);
    // Direct angle is slightly south of west (~+3.128 rad) and lead angle crosses +-PI to negative (~-2.7 rad);
    // both bullets must travel west (cos < -0.7), never wrap to ~0 rad (east)!
    for (const bullet of h2West.bullets) {
      expect(Math.cos(bullet.angle)).toBeLessThan(-0.7);
    }

    // 3. Deadeye Trooper tracks laser sightline, locks during last 0.23s, then fires 520-speed round
    const h3 = createAiHarness({ player: makePlayer({ x: 580, y: 260 }) });
    const sniper = makeEnemy("sniper-shell", false, { x: 220, y: 260, attackCooldown: 0.01 });
    h3.enemies.push(sniper);
    h3.stepRegular(sniper, 0.05);
    expect(sniper.sniperSightActive).toBe(true);
    expect(h3.events.some((e) => e.type === "enemy-vocal" && e.cue === "sniper-lock")).toBe(true);
    // Advance until telegraph <= 0.23s, move player, confirm sightline stays locked before shot
    while (sniper.telegraphSec > 0.2) {
      h3.stepRegular(sniper, 0.05);
    }
    const lockedY = sniper.sniperSightY;
    h3.player.y = 420;
    h3.stepRegular(sniper, 0.05);
    expect(sniper.sniperSightY).toBe(lockedY);
    for (let i = 0; i < 10 && h3.bullets.length === 0; i += 1) {
      h3.stepRegular(sniper, 0.05);
    }
    expect(sniper.sniperSightActive).toBe(false);
    expect(h3.bullets[0]?.speed).toBe(520);

    // 4. Rift Weaver alternates geometric wave & dimensional blink leaving Oil Slick
    const h4 = createAiHarness();
    const spider = makeEnemy("phaser-spider", false, { x: 260, y: 260, attackCooldown: 0.01 });
    h4.enemies.push(spider);
    // Attack 0: 6+5 geometric wave
    for (let i = 0; i < 15 && spider.attackIndex < 1; i += 1) {
      h4.stepRegular(spider, 0.05);
    }
    expect(h4.bullets).toHaveLength(11);
    // Attack 1: blink + oil hazard + 8-bullet ring
    const preX = spider.x;
    const preY = spider.y;
    spider.attackCooldown = 0.01;
    for (let i = 0; i < 15 && spider.attackIndex < 2; i += 1) {
      h4.stepRegular(spider, 0.05);
    }
    expect(h4.hazards.some((hz) => hz.kind === "oil")).toBe(true);
    expect(Math.hypot(spider.x - preX, spider.y - preY)).toBeGreaterThan(20);
    expect(h4.bullets).toHaveLength(19);
  });

  it("exercises Bone Trooper beam + 4s skull revive, Chest Mimic 3 patterns, Eyeling, Foundry Blade, LOS blocking, and Hexed/Chill scaling", () => {
    // 1. Bone Trooper eye-laser hits player + 4s skull revive restores 75% HP with ring
    const h1 = createAiHarness({ player: makePlayer({ x: 420, y: 260 }) });
    const shelly = makeEnemy("shelleton", false, { x: 260, y: 260, attackCooldown: 0.01 });
    h1.enemies.push(shelly);
    // Attack 0 triggers sweeping laser
    for (let i = 0; i < 20; i += 1) {
      h1.stepRegular(shelly, 0.05);
    }
    expect(h1.beams.length).toBeGreaterThan(0);
    expect(h1.damagePlayerSpy).toHaveBeenCalled();

    // Attack 1 triggers 7+4 spread
    shelly.dodgeRollSec = 0;
    shelly.attackIndex = 1;
    shelly.attackCooldown = 0.01;
    for (let i = 0; i < 15 && h1.bullets.length === 0; i += 1) {
      h1.stepRegular(shelly, 0.05);
    }
    expect(h1.bullets).toHaveLength(11);

    // Skull revive after 4s countdown
    shelly.phase = 2;
    shelly.skullReviveSec = 0.1;
    shelly.hp = 5;
    h1.stepRegular(shelly, 0.05);
    expect(shelly.skullReviveSec).toBeCloseTo(0.05, 4);
    h1.stepRegular(shelly, 0.06);
    expect(shelly.skullReviveSec).toBe(0);
    expect(shelly.phase).toBe(1);
    expect(shelly.hp).toBe(Math.round(shelly.maxHp * 0.75));
    expect(
      h1.events.some((e) => e.type === "world-popup" && e.text === "BONE TROOPER REVIVED!"),
    ).toBe(true);

    // 2. Chest Mimic cycles all 3 patterns (lunge+spread, ring+spread, hexed bite+ring)
    const h2 = createAiHarness();
    const mimic = makeEnemy("chest-mimic", false, { x: 300, y: 260 });
    h2.enemies.push(mimic);
    for (let pat = 0; pat < 3; pat += 1) {
      mimic.dodgeRollSec = 0;
      mimic.attackCooldown = 0.01;
      for (let i = 0; i < 15 && mimic.attackIndex <= pat; i += 1) {
        h2.stepRegular(mimic, 0.05);
      }
    }
    expect(h2.bullets.some((b) => b.visual === "enemy-jammed")).toBe(true);
    expect(h2.bullets.length).toBeGreaterThanOrEqual(4 + 19 + 11);

    // 3. Eyeling orbits The Oculus & fires magenta bolt
    const h3 = createAiHarness();
    const beh = makeEnemy("beholster", true, { x: 400, y: 260 });
    const beadie = makeEnemy("beadie", false, { x: 300, y: 260, attackCooldown: 0.01 });
    h3.enemies.push(beh, beadie);
    for (let i = 0; i < 12 && h3.bullets.length === 0; i += 1) {
      h3.stepRegular(beadie, 0.05, 1);
    }
    expect(h3.bullets[0]?.visual).toBe("enemy-magenta");

    // 4. Foundry Blade stays immobile and alternates 5- and 6-bullet spreads
    const h4 = createAiHarness();
    const knife = makeEnemy("dragun-knife", false, { x: 82, y: 280, attackCooldown: 0.01 });
    h4.enemies.push(knife);
    for (let p = 0; p < 2; p += 1) {
      knife.attackCooldown = 0.01;
      for (let i = 0; i < 12 && knife.attackIndex <= p; i += 1) {
        h4.stepRegular(knife, 0.05);
      }
    }
    expect(knife.x).toBe(82);
    expect(knife.y).toBe(280);
    expect(h4.bullets).toHaveLength(11);

    // 5. LOS blocking prevents Brass Trooper from firing through a pillar
    const pillarRoom = makeOpenRoom({
      pillarBoxes: [{ x: 360, y: 180, w: 60, h: 160 }],
    });
    const h5 = createAiHarness({ room: pillarRoom, player: makePlayer({ x: 520, y: 260 }) });
    const blockedKin = makeEnemy("bullet-kin", false, { x: 260, y: 260, attackCooldown: 0.01 });
    h5.enemies.push(blockedKin);
    h5.stepRegular(blockedKin, 0.05);
    expect(blockedKin.telegraphSec).toBe(0);
    expect(blockedKin.attackCooldown).toBeCloseTo(0.22, 3);

    // 6. Hexed & Chill scaling on Brass Trooper
    const h6 = createAiHarness({ player: makePlayer({ x: 520, y: 260 }) });
    const jammedKin = makeEnemy("bullet-kin", false, {
      x: 260,
      y: 260,
      jammed: true,
      attackCooldown: 0.01,
    });
    const chilledKin = makeEnemy("bullet-kin", false, {
      x: 260,
      y: 340,
      chillSec: 3.0,
      attackCooldown: 0.5,
    });
    h6.enemies.push(jammedKin, chilledKin);
    for (let i = 0; i < 12 && h6.bullets.length === 0; i += 1) {
      h6.stepRegular(jammedKin, 0.05, 0);
    }
    expect(h6.bullets[0]?.visual).toBe("enemy-jammed");
    expect(h6.bullets[0]?.opts?.jammed).toBe(true);
    expect(h6.bullets[0]?.speed).toBeCloseTo(245 * 1.18, 1);

    const chillBefore = chilledKin.attackCooldown;
    h6.stepRegular(chilledKin, 0.1, 1);
    expect(chillBefore - chilledKin.attackCooldown).toBeCloseTo(0.1 * 0.7, 3);
  });
});

describe("bossAi.ts (All 8 Boss Encounters / 9 BossKinds)", () => {
  it("picks valid boss encounters for all 5 Chambers", () => {
    const ch1 = new Set<BossEncounterId>();
    const ch2 = new Set<BossEncounterId>();
    const rng = createSeededRandom(12345);
    for (let i = 0; i < 40; i += 1) {
      ch1.add(pickBossEncounterForChamber(1, rng));
      ch2.add(pickBossEncounterForChamber(2, rng));
    }
    expect(ch1).toEqual(new Set(["bullet-king", "trigger-twins", "gatling-gull"]));
    expect(ch2).toEqual(new Set(["beholster", "gorgun"]));
    expect(pickBossEncounterForChamber(3, rng)).toBe("cannonbalrog");
    expect(pickBossEncounterForChamber(4, rng)).toBe("kill-pillars");
    expect(pickBossEncounterForChamber(5, rng)).toBe("high-dragun");
  });

  it("runs King Cartridge, Barrel Bros (with survivor enrage), and Minigun Gull (parabolic leap arc)", () => {
    // 1. King Cartridge + passive Royal Herald
    const hKing = createAiHarness({ room: makeOpenRoom({ cols: 28, rows: 16, kind: "boss" }) });
    spawnBossEncounter("bullet-king", 1, hKing.room, hKing.ctx);
    expect(hKing.enemies.map((e) => e.kind)).toEqual(["bullet-king", "chancellor"]);
    const king = hKing.enemies[0];
    const chanc = hKing.enemies[1];
    expect(king).toBeDefined();
    expect(chanc).toBeDefined();
    if (!king || !chanc) return;
    expect(chanc.hostile).toBe(false);
    // Passive Royal Herald orbits King
    const chancStartX = chanc.x;
    hKing.stepRegular(chanc, 0.1, 1);
    expect(chanc.x).not.toBe(chancStartX);
    for (let p = 0; p < 4; p += 1) {
      king.attackCooldown = 0.01;
      for (let t = 0; t < 15 && king.attackIndex <= p; t += 1) {
        hKing.stepBoss(king, 0.05);
      }
    }
    expect(hKing.events.some((e) => e.type === "boss-cue" && e.cue === "king-laugh")).toBe(true);
    expect(hKing.bullets.some((b) => b.opts?.splitIntoEnemyRing === true)).toBe(true);
    expect(hKing.hazards.some((hz) => hz.kind === "fire")).toBe(true);

    // 2. Barrel Bros: Grin + Shade patterns & survivor enrage
    const hTwins = createAiHarness({ room: makeOpenRoom({ cols: 28, rows: 16, kind: "boss" }) });
    spawnBossEncounter("trigger-twins", 1, hTwins.room, hTwins.ctx);
    expect(hTwins.enemies.map((e) => e.kind)).toEqual(["trigger-smiley", "trigger-shades"]);
    const smiley = hTwins.enemies[0];
    const shades = hTwins.enemies[1];
    expect(smiley).toBeDefined();
    expect(shades).toBeDefined();
    if (!smiley || !shades) return;
    for (let p = 0; p < 3; p += 1) {
      smiley.attackCooldown = 0.01;
      shades.dodgeRollSec = 0;
      shades.attackCooldown = 0.01;
      for (let t = 0; t < 15 && (smiley.attackIndex <= p || shades.attackIndex <= p); t += 1) {
        hTwins.stepBoss(smiley, 0.05);
        hTwins.stepBoss(shades, 0.05);
      }
    }
    expect(hTwins.sigils.length).toBeGreaterThanOrEqual(1);
    expect(hTwins.events.some((e) => e.type === "boss-cue" && e.cue === "twins-whistle")).toBe(
      true,
    );
    // Kill Grin -> Shade enrages & heals
    smiley.alive = false;
    shades.hp = 40;
    shades.dodgeRollSec = 0;
    hTwins.stepBoss(shades, 0.05);
    expect(shades.enraged).toBe(true);
    expect(shades.hp).toBeGreaterThanOrEqual(Math.ceil(shades.maxHp * 0.5));
    expect(hTwins.events.some((e) => e.type === "boss-cue" && e.cue === "twins-rage")).toBe(true);

    // 3. Minigun Gull: minigun spray, suppressive sweep, 4-reticle missiles, parabolic leap arc
    const hGull = createAiHarness({
      room: makeOpenRoom({ cols: 28, rows: 16, kind: "boss" }),
      player: makePlayer({ x: 760, y: 420 }),
    });
    spawnBossEncounter("gatling-gull", 1, hGull.room, hGull.ctx);
    const gull = hGull.enemies[0];
    expect(gull).toBeDefined();
    if (!gull) return;
    let sawAirborne = false;
    for (let p = 0; p < 4; p += 1) {
      gull.attackCooldown = 0.01;
      for (let t = 0; t < 35; t += 1) {
        hGull.stepBoss(gull, 0.05);
        if (gull.airborneSec > 0) {
          sawAirborne = true;
        }
        if (gull.attackIndex > p && gull.dodgeRollSec <= 0 && gull.airborneSec <= 0) {
          break;
        }
      }
    }
    expect(sawAirborne).toBe(true);
    expect(hGull.events.some((e) => e.type === "boss-cue" && e.cue === "gull-spinup")).toBe(true);
    expect(hGull.events.some((e) => e.type === "boss-cue" && e.cue === "gull-squawk")).toBe(true);
    expect(hGull.hazards.filter((hz) => hz.kind === "missile-target")).toHaveLength(4);
    expect(hGull.events.some((e) => e.type === "explosion")).toBe(true);
  });

  it("runs The Oculus (eye-laser + Eyelings), Viper Medusa (petrify gaze + poison dive), and Iron Juggernaut (ball wall-slam + darkness)", () => {
    // 4. The Oculus: 6-gun spread, sweeping eye-laser, homing rockets, Eyeling summons
    const hBeh = createAiHarness({
      room: makeOpenRoom({ cols: 28, rows: 16, kind: "boss" }),
      player: makePlayer({ x: 640, y: 320 }),
    });
    spawnBossEncounter("beholster", 2, hBeh.room, hBeh.ctx);
    const beh = hBeh.enemies[0];
    expect(beh).toBeDefined();
    if (!beh) return;
    for (let p = 0; p < 4; p += 1) {
      beh.attackCooldown = 0.01;
      for (let t = 0; t < 40; t += 1) {
        hBeh.stepBoss(beh, 0.05);
        if (beh.attackIndex > p && beh.dodgeRollSec <= 0) {
          break;
        }
      }
    }
    expect(hBeh.events.some((e) => e.type === "boss-cue" && e.cue === "beholster-beam")).toBe(true);
    expect(hBeh.beams.length).toBeGreaterThan(0);
    expect(hBeh.bullets.some((b) => (b.opts?.homingStrength ?? 0) > 0)).toBe(true);
    expect(hBeh.enemies.filter((e) => e.kind === "beadie")).toHaveLength(2);

    // 5. Viper Medusa: spirals, weave rings, petrify scream (stuns when looking, safe when looking away!), poison dive
    const hGor = createAiHarness({
      room: makeOpenRoom({ cols: 28, rows: 16, kind: "boss" }),
      player: makePlayer({ x: 720, y: 288, aimAngle: Math.PI }), // looking directly west at Viper Medusa!
    });
    spawnBossEncounter("gorgun", 2, hGor.room, hGor.ctx);
    const gorgun = hGor.enemies[0];
    expect(gorgun).toBeDefined();
    if (!gorgun) return;
    for (let p = 0; p < 4; p += 1) {
      gorgun.attackCooldown = 0.01;
      for (let t = 0; t < 35; t += 1) {
        hGor.stepBoss(gorgun, 0.05);
        if (gorgun.attackIndex > p && gorgun.petrifyFlashSec <= 0 && gorgun.airborneSec <= 0) {
          break;
        }
      }
    }
    expect(hGor.events.some((e) => e.type === "boss-cue" && e.cue === "gorgun-shriek")).toBe(true);
    expect(hGor.player.petrifiedSec).toBeGreaterThanOrEqual(0.9);
    expect(hGor.hazards.filter((hz) => hz.kind === "poison").length).toBeGreaterThanOrEqual(2);

    // Looking away from Viper Medusa during petrify flash prevents petrification
    hGor.player.petrifiedSec = 0;
    hGor.player.aimAngle = Math.atan2(hGor.player.y - gorgun.y, hGor.player.x - gorgun.x); // facing away
    gorgun.petrifyFlashSec = 0.04;
    hGor.stepBoss(gorgun, 0.05);
    expect(hGor.player.petrifiedSec).toBe(0);

    // 6. Iron Juggernaut: bouncing cannonballs, cross-fire, rolling wall-slam, darkness teleport phase
    const hBal = createAiHarness({
      room: makeOpenRoom({ cols: 28, rows: 16, kind: "boss" }),
      player: makePlayer({ x: 960, y: 320 }),
    });
    spawnBossEncounter("cannonbalrog", 3, hBal.room, hBal.ctx);
    const balrog = hBal.enemies[0];
    expect(balrog).toBeDefined();
    if (!balrog) return;
    let sawBallClosed = false;
    let sawDarkness = false;
    for (let p = 0; p < 4; p += 1) {
      balrog.attackCooldown = 0.01;
      for (let t = 0; t < 80; t += 1) {
        hBal.stepBoss(balrog, 0.05);
        if (balrog.shellClosed && balrog.dodgeRollSec > 0) {
          sawBallClosed = true;
        }
        if (balrog.darknessSec > 0) {
          sawDarkness = true;
        }
        if (balrog.attackIndex > p && balrog.dodgeRollSec <= 0 && balrog.darknessSec <= 0) {
          break;
        }
      }
    }
    expect(sawBallClosed).toBe(true);
    expect(sawDarkness).toBe(true);
    expect(balrog.shellClosed).toBe(false);
    expect(hBal.bullets.some((b) => (b.opts?.bouncesLeft ?? 0) >= 2)).toBe(true);
    expect(hBal.events.some((e) => e.type === "bullet-ricochet")).toBe(true);
    expect(hBal.events.some((e) => e.type === "world-popup" && e.text === "UNSEEN EVIL!")).toBe(
      true,
    );
  });

  it("runs Doom Pillars (x4 Death Carousel + solo Brassia rage) and Iron Wyrm (Phase 1 knives/flames + Phase 2 safe-pocket curtain & exposed Heart)", () => {
    // 7. Doom Pillars x4
    const hKP = createAiHarness({
      room: makeOpenRoom({ cols: 28, rows: 16, kind: "boss" }),
      player: makePlayer({ x: 560, y: 480 }),
    });
    spawnBossEncounter("kill-pillars", 4, hKP.room, hKP.ctx);
    expect(hKP.enemies).toHaveLength(4);
    const pillars = hKP.enemies;

    // Phase A (0..4.2s): Death Carousel shoots hexed spokes
    for (let t = 0; t < 20; t += 1) {
      for (const p of pillars) {
        hKP.stepBoss(p, 0.05);
      }
    }
    expect(hKP.bullets.some((b) => b.visual === "enemy-jammed")).toBe(true);

    // Phase B (4.2..7.4s): Synchronized leaping cardinal stomps
    const p0 = pillars[0];
    const p1 = pillars[1];
    const p2 = pillars[2];
    const p3 = pillars[3];
    expect(p0 && p1 && p2 && p3).toBeTruthy();
    if (!p0 || !p1 || !p2 || !p3) return;
    p0.stateTimer = 4.5;
    let sawStompLeap = false;
    for (let t = 0; t < 25; t += 1) {
      for (const p of pillars) {
        hKP.stepBoss(p, 0.05);
        if (p.airborneSec > 0) {
          sawStompLeap = true;
        }
      }
    }
    expect(sawStompLeap).toBe(true);

    // Phase C (7.4..10.5s): Cardinal cross-room volleys
    p0.stateTimer = 7.8;
    for (const p of pillars) {
      p.airborneSec = 0;
      p.attackCooldown = 0.01;
    }
    for (const p of pillars) {
      hKP.stepBoss(p, 0.05);
    }
    expect(hKP.bullets.some((b) => b.visual === "enemy-orange")).toBe(true);

    // Kill 3 pillars -> final survivor enters enraged solo slam mode!
    p1.alive = false;
    p2.alive = false;
    p3.alive = false;
    const solo = p0;
    solo.hp = 50;
    for (let t = 0; t < 30; t += 1) {
      hKP.stepBoss(solo, 0.05);
    }
    expect(solo.enraged).toBe(true);
    expect(solo.phase).toBe(2);
    expect(hKP.events.some((e) => e.type === "world-popup" && e.text === "WARDEN AWAKENS!")).toBe(
      true,
    );

    // 8. Iron Wyrm: Phase 1 (curtains, bouncing wings, wall knives, RPGs) -> Phase 2 (safe pockets + exposed Heart!)
    const hDragun = createAiHarness({
      room: makeOpenRoom({ cols: 28, rows: 16, kind: "boss" }),
      player: makePlayer({ x: 560, y: 460 }),
    });
    spawnBossEncounter("high-dragun", 5, hDragun.room, hDragun.ctx);
    const dragun = hDragun.enemies[0];
    expect(dragun).toBeDefined();
    if (!dragun) return;
    expect(dragun.kind).toBe("high-dragun");
    expect(dragun.phase).toBe(1);

    for (let p = 0; p < 4; p += 1) {
      dragun.attackCooldown = 0.01;
      for (let t = 0; t < 16 && dragun.attackIndex <= p; t += 1) {
        hDragun.stepBoss(dragun, 0.05);
      }
    }
    expect(hDragun.events.some((e) => e.type === "boss-cue" && e.cue === "dragun-roar")).toBe(true);
    expect(hDragun.hazards.some((hz) => hz.kind === "fire")).toBe(true);
    expect(hDragun.hazards.some((hz) => hz.kind === "missile-target")).toBe(true);
    expect(hDragun.enemies.filter((e) => e.kind === "dragun-knife")).toHaveLength(2);
    expect(hDragun.bullets.some((b) => (b.opts?.curveRadPerSec ?? 0) !== 0)).toBe(true);

    // Drop Iron Wyrm HP <= 30% -> Phase 2 bullet-hell curtain + dragun-pocket -> exposed Heart window -> re-armor!
    dragun.hp = Math.floor(dragun.maxHp * 0.25);
    let sawHeartExposed = false;
    let sawRearmoredAfterHeart = false;
    for (let t = 0; t < 200; t += 1) {
      hDragun.stepBoss(dragun, 0.05);
      if (dragun.heartExposedSec > 0) {
        expect(dragun.shellClosed).toBe(false);
        sawHeartExposed = true;
      } else if (sawHeartExposed && dragun.shellClosed) {
        sawRearmoredAfterHeart = true;
        break;
      }
    }
    expect(dragun.phase).toBe(2);
    expect(hDragun.enemies.filter((e) => e.kind === "dragun-knife" && e.alive)).toHaveLength(0);
    expect(hDragun.hazards.some((hz) => hz.kind === "dragun-pocket")).toBe(true);
    expect(sawHeartExposed).toBe(true);
    expect(sawRearmoredAfterHeart).toBe(true);
    expect(
      hDragun.events.some((e) => e.type === "world-popup" && e.text === "WYRM HEART EXPOSED!"),
    ).toBe(true);
  });

  it("C-07: Iron Juggernaut armored rolling wall-slam bounces and emits ricochet ring during Slow-Mo (0.18x)", () => {
    const hBalrog = createAiHarness({
      room: makeOpenRoom({ cols: 22, rows: 14, kind: "boss" }),
      player: makePlayer({ x: 300, y: 260 }),
    });
    const balrog = makeEnemy("cannonbalrog", true, {
      x: hBalrog.room.width - 78,
      y: 260,
      shellClosed: true,
      dodgeRollSec: 2.0,
      chargeDirX: 1,
      chargeDirY: 0,
    });
    hBalrog.enemies.push(balrog);

    // Step at 60 FPS Gun Wheel slow-mo timescale (dt ≈ 0.003s -> step ≈ 1.02px < old 1.5px bug threshold)
    let bounced = false;
    for (let t = 0; t < 40; t += 1) {
      hBalrog.stepBoss(balrog, 0.003);
      if (balrog.chargeDirX < 0) {
        bounced = true;
        break;
      }
    }
    expect(bounced).toBe(true);
    expect(hBalrog.events.some((e) => e.type === "bullet-ricochet")).toBe(true);
    expect(hBalrog.bullets.some((b) => b.visual === "enemy-orange")).toBe(true);
  });
});
