import { Scene, type ExcaliburGraphicsContext } from "excalibur";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { installCanvasMock } from "../../../tests/helpers/canvasMock.ts";
import { createEmptyActionMap, type InputAction, type InputReader } from "../../shared/input.ts";
import { CrossingAudioEngine } from "./audio/crossingAudio.ts";
import { FrogComponent } from "./components/frogComponent.ts";
import { LaneObjectComponent } from "./components/laneObjectComponent.ts";
import {
  BOARD_LEFT_X,
  BOARD_RIGHT_X,
  EXTRA_LIFE_SCORE,
  HOME_BAY_COUNT,
  ROW_HIGHWAY_BOTTOM,
  ROW_HOME_BAYS,
  ROW_MEDIAN,
  ROW_RIVER_TOP,
  ROW_START,
  SCORE_BONUS_FLY,
  SCORE_FORWARD_STEP,
  SCORE_HOME_BAY,
  SCORE_LADY_FROG,
  SCORE_LEVEL_CLEAR,
  SCORE_TIME_PER_SEC,
  START_COL,
  getBiomeTheme,
  getColCenterX,
  getDivingGroupCount,
  getHomeBayCenterX,
  getLevelSpeedMultiplier,
  getLogLengthScale,
  getNearestCol,
  getRiverSpeedMultiplier,
  getRoundTimeLimitSec,
  getRowCenterY,
  hasRiverPredators,
  isHighwayRow,
  isRiverRow,
} from "./config.ts";
import {
  getCrocodileGraphic,
  getFrogGraphic,
  getLadyFrogGraphic,
  getLogGraphic,
  getSnakeGraphic,
  getTurtleGroupGraphic,
  getVehicleGraphic,
} from "./entities/crossingGraphics.ts";
import { createFloatingTextEntity } from "./entities/floatingTextEntity.ts";
import { createFrogEntity, facingToRadians } from "./entities/frogEntity.ts";
import { createLaneObjectEntity } from "./entities/laneObjectEntity.ts";
import { CrossingParticleBatch } from "./entities/particleBatchEntity.ts";
import { loadHoppersHighScore, saveHoppersHighScore } from "./state/highScore.ts";
import { HoppersMatchState } from "./state/matchState.ts";
import {
  CrossingRulesSystem,
  checkVehicleCollision,
  evaluateRiverSupport,
  findMatchingHomeBay,
  isPointOnCrocDangerHead,
} from "./systems/crossingRulesSystem.ts";
import { FrogControlSystem } from "./systems/frogControlSystem.ts";
import { LaneMotionSystem, computeTurtleDiveState, wrapLaneX } from "./systems/laneMotionSystem.ts";
import { VfxSystem } from "./systems/vfxSystem.ts";

function createControllableInput(): {
  readonly reader: InputReader;
  setJustPressed(actions: Partial<Record<InputAction, boolean>>): void;
  clear(): void;
} {
  let justPressed = createEmptyActionMap();
  const reader: InputReader = {
    getSnapshot: () => ({
      held: createEmptyActionMap(),
      justPressed: { ...justPressed },
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      gamepadConnected: false,
    }),
    isHeld: () => false,
    justPressed: (action) => justPressed[action],
    rumble: vi.fn(),
  };

  return {
    reader,
    setJustPressed(actions): void {
      justPressed = { ...createEmptyActionMap(), ...actions };
    },
    clear(): void {
      justPressed = createEmptyActionMap();
    },
  };
}

describe("Hopper's Crossing config, scaling & pure helpers", () => {
  it("computes grid centers, nearest columns, and zone predicates accurately", () => {
    expect(getNearestCol(getColCenterX(0))).toBe(0);
    expect(getNearestCol(getColCenterX(START_COL))).toBe(START_COL);
    expect(getNearestCol(BOARD_LEFT_X - 50)).toBe(0);
    expect(getNearestCol(BOARD_RIGHT_X + 50)).toBe(14);

    expect(isRiverRow(ROW_RIVER_TOP)).toBe(true);
    expect(isRiverRow(ROW_MEDIAN)).toBe(false);
    expect(isHighwayRow(ROW_HIGHWAY_BOTTOM)).toBe(true);
    expect(isHighwayRow(ROW_MEDIAN)).toBe(false);
    expect(isHighwayRow(ROW_START)).toBe(false);

    expect(findMatchingHomeBay(getHomeBayCenterX(0))).toBe(0);
    expect(findMatchingHomeBay(getHomeBayCenterX(2) + 12)).toBe(2);
    expect(findMatchingHomeBay(getHomeBayCenterX(0) + 75)).toBe(-1);
  });

  it("scales difficulty cleanly across levels and cycles biome themes", () => {
    expect(getLevelSpeedMultiplier(1)).toBe(1);
    expect(getLevelSpeedMultiplier(3)).toBeGreaterThan(getLevelSpeedMultiplier(1));
    expect(getRiverSpeedMultiplier(4)).toBeGreaterThan(getRiverSpeedMultiplier(1));
    expect(getLogLengthScale(1)).toBe(1);
    expect(getLogLengthScale(4)).toBeLessThan(1);
    expect(getLogLengthScale(20)).toBeGreaterThanOrEqual(0.76);

    expect(getDivingGroupCount(0, 3, 4)).toBe(0);
    expect(getDivingGroupCount(1, 4, 1)).toBe(1);
    expect(getDivingGroupCount(1, 4, 5)).toBe(3);

    expect(getRoundTimeLimitSec(1)).toBe(30);
    expect(getRoundTimeLimitSec(5)).toBeLessThan(30);
    expect(getRoundTimeLimitSec(99)).toBe(22);

    expect(hasRiverPredators(1)).toBe(false);
    expect(hasRiverPredators(2)).toBe(true);

    expect(getBiomeTheme(1).name).toBe("SUNLIT MARSH");
    expect(getBiomeTheme(2).name).toBe("GOLDEN BAYOU");
    expect(getBiomeTheme(5).name).toBe("SUNLIT MARSH");
  });

  it("computes diving turtle phases, lane wraparound, and crocodile jaw danger zones", () => {
    expect(computeTurtleDiveState(false, 4.5, 5)).toBe("surface");
    expect(computeTurtleDiveState(true, 1.0, 5)).toBe("surface");
    expect(computeTurtleDiveState(true, 3.2, 5)).toBe("warning");
    expect(computeTurtleDiveState(true, 4.1, 5)).toBe("submerged");
    expect(computeTurtleDiveState(true, 4.8, 5)).toBe("warning");

    expect(wrapLaneX(BOARD_RIGHT_X + 140, 1, 60, 950)).toBeLessThan(BOARD_LEFT_X + 200);
    expect(wrapLaneX(BOARD_LEFT_X - 140, -1, 60, 950)).toBeGreaterThan(BOARD_RIGHT_X - 200);

    // Facing right (+1): front 32% on right is deadly, rear tail/back on left is safe
    expect(isPointOnCrocDangerHead(570, 500, 180, 1)).toBe(true);
    expect(isPointOnCrocDangerHead(470, 500, 180, 1)).toBe(false);
    // Facing left (-1): front 32% on left is deadly
    expect(isPointOnCrocDangerHead(430, 500, 180, -1)).toBe(true);
    expect(isPointOnCrocDangerHead(530, 500, 180, -1)).toBe(false);

    expect(facingToRadians("up")).toBe(0);
    expect(facingToRadians("right")).toBeCloseTo(Math.PI / 2);
    expect(facingToRadians("down")).toBeCloseTo(Math.PI);
    expect(facingToRadians("left")).toBeCloseTo(-Math.PI / 2);
  });
});

describe("HoppersMatchState & High Score persistence", () => {
  it("tracks score, extra life at 10,000 pts, bays, banners, and timers", () => {
    const state = new HoppersMatchState();
    state.reset();
    expect(state.lives).toBe(3);
    expect(state.addScore(0)).toBe(false);
    expect(state.addScore(500)).toBe(false);
    expect(state.score).toBe(500);

    // Reaching 10,000 awards +1 frog life once
    expect(state.addScore(EXTRA_LIFE_SCORE)).toBe(true);
    expect(state.lives).toBe(4);
    expect(state.addScore(EXTRA_LIFE_SCORE)).toBe(false);
    expect(state.lives).toBe(4);

    // Bay transitions & transient fly/croc replacement
    expect(state.setBayState(0, "fly")).toBe(true);
    expect(state.bays[0]).toBe("fly");
    expect(state.setBayState(1, "croc")).toBe(true);
    expect(state.bays[0]).toBe("empty");
    expect(state.bays[1]).toBe("croc");
    expect(state.setBayState(1, "filled")).toBe(true);
    expect(state.baysFilledThisLevel).toBe(1);
    expect(state.setBayState(-1, "filled")).toBe(false);

    state.showBanner("BONUS!", "#fde047", 0.5);
    state.triggerScreenShake(6, 0.2);
    state.tickTimers(0.6);
    expect(state.bannerText).toBe("");
    expect(state.screenShakeSec).toBe(0);
  });

  it("loads and saves high scores safely across normal and corrupted storage", () => {
    const store = new Map<string, string>();
    const fakeStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    } as Storage;
    vi.stubGlobal("window", { localStorage: fakeStorage });
    try {
      expect(loadHoppersHighScore()).toEqual({ bestScore: 0, bestLevel: 1 });
      expect(saveHoppersHighScore(2450, 3)).toEqual({ bestScore: 2450, bestLevel: 3 });
      expect(saveHoppersHighScore(1200, 2)).toEqual({ bestScore: 2450, bestLevel: 3 });
      expect(loadHoppersHighScore()).toEqual({ bestScore: 2450, bestLevel: 3 });

      store.set("silly-little-xbox-games:hoppers-crossing:records:v1", "{bad-json");
      expect(loadHoppersHighScore()).toEqual({ bestScore: 0, bestLevel: 1 });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("Hopper's Crossing graphics, particles, and audio", () => {
  let restoreCanvas: () => void;

  beforeAll(() => {
    restoreCanvas = installCanvasMock();
  });

  afterAll(() => {
    restoreCanvas();
  });

  it("caches and rasterizes all procedural sprite graphics without throwing", () => {
    expect(getFrogGraphic(false, false)).toBe(getFrogGraphic(false, false));
    expect(getFrogGraphic(true, true)).toBe(getFrogGraphic(true, true));
    expect(getLadyFrogGraphic()).toBe(getLadyFrogGraphic());
    expect(getLogGraphic(180, 36)).toBe(getLogGraphic(180, 36));
    expect(getSnakeGraphic(1)).toBe(getSnakeGraphic(1));
    expect(getSnakeGraphic(-1)).toBe(getSnakeGraphic(-1));

    for (const kind of ["compact", "bulldozer", "sedan", "racecar", "semi"] as const) {
      expect(getVehicleGraphic(kind, 60, 32, 1)).toBe(getVehicleGraphic(kind, 60, 32, 1));
      expect(getVehicleGraphic(kind, 60, 32, -1)).toBe(getVehicleGraphic(kind, 60, 32, -1));
    }
    for (const diveState of ["surface", "warning", "submerged"] as const) {
      expect(getTurtleGroupGraphic(2, 96, 34, -1, diveState)).toBe(
        getTurtleGroupGraphic(2, 96, 34, -1, diveState),
      );
      expect(getTurtleGroupGraphic(3, 142, 34, 1, diveState)).toBe(
        getTurtleGroupGraphic(3, 142, 34, 1, diveState),
      );
    }
    expect(getCrocodileGraphic(176, 36, 1, false)).toBe(getCrocodileGraphic(176, 36, 1, false));
    expect(getCrocodileGraphic(176, 36, -1, true)).toBe(getCrocodileGraphic(176, 36, -1, true));
  });

  it("spawns, steps, draws, and clears particle bursts and ripples", () => {
    const batch = new CrossingParticleBatch();
    batch.spawnSplash(500, 300);
    batch.spawnSplat(520, 480);
    batch.spawnScoreSparkle(640, 60);
    expect(batch.activeParticles).toBeGreaterThan(0);
    expect(batch.activeRipples).toBeGreaterThan(0);

    const drawCircle = vi.fn();
    const fakeCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      opacity: 1,
      drawCircle,
    } as unknown as ExcaliburGraphicsContext;

    batch.particleActor.graphics.onPostDraw?.(fakeCtx, 16);
    batch.rippleActor.graphics.onPostDraw?.(fakeCtx, 16);
    expect(drawCircle).toHaveBeenCalled();

    batch.step(1.0);
    expect(batch.activeParticles).toBe(0);
    expect(batch.activeRipples).toBe(0);

    batch.spawnSplash(500, 300);
    batch.clear();
    expect(batch.activeParticles).toBe(0);
    expect(batch.activeRipples).toBe(0);
  });

  it("runs procedural audio music steps and SFX safely", () => {
    vi.useFakeTimers();
    try {
      const fakeOsc = () => ({
        type: "sine",
        frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null as (() => void) | null,
      });
      const fakeGain = () => ({
        gain: { value: 1, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
      });
      const createOscillator = vi.fn(fakeOsc);
      const fakeCtx = {
        state: "running",
        currentTime: 0,
        destination: {},
        createOscillator,
        createGain: vi.fn(fakeGain),
        resume: vi.fn().mockResolvedValue(undefined),
        close: vi.fn().mockResolvedValue(undefined),
      } as unknown as AudioContext;

      const audio = new CrossingAudioEngine(() => fakeCtx);
      audio.start();
      expect(audio.isRunning).toBe(true);
      vi.advanceTimersByTime(350);

      audio.playHop();
      audio.playSplash();
      audio.playSplat();
      audio.playBayScored();
      audio.playBonusPickup();
      audio.playLevelClear();
      audio.playTimeWarning();
      audio.playExtraLife();

      expect(createOscillator).toHaveBeenCalled();
      audio.stop();
      expect(audio.isRunning).toBe(false);
      audio.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Hopper's Crossing ECS Systems", () => {
  let restoreCanvas: () => void;

  beforeAll(() => {
    restoreCanvas = installCanvasMock();
  });

  afterAll(() => {
    restoreCanvas();
  });

  it("LaneMotionSystem moves vehicles/logs, cycles diving turtles & crocs, and patrols snakes", () => {
    const scene = new Scene();
    const state = new HoppersMatchState();
    state.reset();
    const system = new LaneMotionSystem(scene.world, state);

    const car = createLaneObjectEntity(500, {
      category: "vehicle",
      row: 11,
      direction: -1,
      speedPx: 100,
      width: 50,
      height: 32,
      wrapSpan: 950,
      vehicleKind: "compact",
    });
    const turtle = createLaneObjectEntity(600, {
      category: "turtle",
      row: 5,
      direction: -1,
      speedPx: 80,
      width: 142,
      height: 34,
      wrapSpan: 1000,
      platformKind: "turtles_3",
      canDive: true,
      divePhaseSec: 4.1,
      diveCycleSec: 5.0,
    });
    const croc = createLaneObjectEntity(500, {
      category: "croc",
      row: 1,
      direction: 1,
      speedPx: 90,
      width: 176,
      height: 36,
      wrapSpan: 1000,
      platformKind: "croc",
    });
    croc.get(LaneObjectComponent).jawPhaseSec = 2.0;

    const log = createLaneObjectEntity(550, {
      category: "log",
      row: 3,
      direction: 1,
      speedPx: 100,
      width: 228,
      height: 36,
      wrapSpan: 1050,
      platformKind: "log_long",
    });
    const snake = createLaneObjectEntity(550, {
      category: "snake",
      row: 3,
      direction: 1,
      speedPx: 100,
      width: 50,
      height: 24,
      wrapSpan: 1050,
      hostLog: log,
      localOffsetX: 60,
      patrolSpeedPx: 100,
      patrolHalfRange: 62,
    });
    const lady = createLaneObjectEntity(550, {
      category: "lady_frog",
      row: 3,
      direction: 1,
      speedPx: 100,
      width: 40,
      height: 40,
      wrapSpan: 1050,
      hostLog: log,
      localOffsetX: -10,
    });

    scene.add(car);
    scene.add(turtle);
    scene.add(croc);
    scene.add(log);
    scene.add(snake);
    scene.add(lady);

    system.onUpdate(50);

    expect(car.pos.x).toBeLessThan(500);
    expect(turtle.get(LaneObjectComponent).diveState).toBe("submerged");
    expect(turtle.get(LaneObjectComponent).isSafePlatform()).toBe(false);
    expect(croc.get(LaneObjectComponent).jawsOpen).toBe(true);
    expect(snake.get(LaneObjectComponent).patrolDir).toBe(-1);
    expect(lady.pos.x).toBeCloseTo(log.pos.x - 10, 1);
  });

  it("FrogControlSystem handles grid hops, 1-step input buffer, and non-farmable forward scoring", () => {
    const scene = new Scene();
    const state = new HoppersMatchState();
    state.reset();
    const input = createControllableInput();
    const audio = new CrossingAudioEngine(() => null);
    const onSpawnFloatingText = vi.fn();
    const system = new FrogControlSystem(scene.world, input.reader, state, audio, {
      onExtraLife: vi.fn(),
      onSpawnFloatingText,
    });

    const frog = createFrogEntity();
    scene.add(frog);

    // Pause guard consumes 1 frame cleanly
    state.pauseResumeGuardFrames = 1;
    input.setJustPressed({ up: true });
    system.onUpdate(16);
    expect(frog.get(FrogComponent).isHopping).toBe(false);

    // Hop up from row 12 -> row 11
    system.onUpdate(16);
    expect(frog.get(FrogComponent).isHopping).toBe(true);

    // Buffer a right press while mid-hop; 16ms + 50ms + 50ms = 116ms completes the 110ms hop
    input.setJustPressed({ right: true });
    system.onUpdate(50);
    input.clear();
    system.onUpdate(50);
    expect(frog.get(FrogComponent).isHopping).toBe(false);
    expect(frog.get(FrogComponent).row).toBe(11);
    expect(state.score).toBe(SCORE_FORWARD_STEP);

    // Next frame consumes buffered right hop -> col 8
    system.onUpdate(16);
    expect(frog.get(FrogComponent).isHopping).toBe(true);
    system.onUpdate(50);
    system.onUpdate(50);
    system.onUpdate(50);
    expect(frog.get(FrogComponent).col).toBe(START_COL + 1);

    // Stepping down to 12 and back up to 11 does NOT award duplicate forward points
    input.setJustPressed({ down: true });
    system.onUpdate(16);
    input.clear();
    system.onUpdate(50);
    system.onUpdate(50);
    system.onUpdate(50);
    expect(frog.get(FrogComponent).row).toBe(12);

    input.setJustPressed({ up: true });
    system.onUpdate(16);
    input.clear();
    system.onUpdate(50);
    system.onUpdate(50);
    system.onUpdate(50);
    expect(frog.get(FrogComponent).row).toBe(11);
    expect(state.score).toBe(SCORE_FORWARD_STEP);
  });

  it("CrossingRulesSystem enforces traffic collision, river support/carrying, predators, escort, bays & level clear", () => {
    const scene = new Scene();
    const state = new HoppersMatchState();
    state.reset();
    const input = createControllableInput();
    const audio = new CrossingAudioEngine(() => null);
    const particles = new CrossingParticleBatch();
    const onSpawnFloatingText = vi.fn();
    const onSpawnLadyFrog = vi.fn();
    const onLevelAdvance = vi.fn();
    const onGameOver = vi.fn();

    const rules = new CrossingRulesSystem(scene.world, state, audio, input.reader, particles, {
      onSpawnFloatingText,
      onSpawnLadyFrog,
      onLevelAdvance,
      onGameOver,
    });

    const frog = createFrogEntity();
    scene.add(frog);

    // 1. Vehicle collision kills frog
    const car = createLaneObjectEntity(getColCenterX(7), {
      category: "vehicle",
      row: 11,
      direction: -1,
      speedPx: 100,
      width: 50,
      height: 32,
      wrapSpan: 950,
      vehicleKind: "compact",
    });
    scene.add(car);

    expect(checkVehicleCollision(getColCenterX(7), 11, [car])).toBe(true);
    expect(checkVehicleCollision(getColCenterX(7), ROW_MEDIAN, [car])).toBe(false);

    frog.pos.setTo(getColCenterX(7), getRowCenterY(11));
    frog.get(FrogComponent).row = 11;
    rules.onUpdate(16);
    expect(state.lives).toBe(2);
    expect(state.lastDeathReason).toBe("vehicle");
    expect(state.deathTimerSec).toBeGreaterThan(0);

    // Advance death timer to respawn cleanly
    state.deathTimerSec = 0.01;
    rules.onUpdate(20);
    expect(frog.get(FrogComponent).row).toBe(ROW_START);
    expect(frog.graphics.isVisible).toBe(true);

    // 2. River riding & Lady Frog pickup
    const log = createLaneObjectEntity(600, {
      category: "log",
      row: 3,
      direction: 1,
      speedPx: 100,
      width: 228,
      height: 36,
      wrapSpan: 1050,
      platformKind: "log_long",
    });
    const lady = createLaneObjectEntity(600, {
      category: "lady_frog",
      row: 3,
      direction: 1,
      speedPx: 100,
      width: 40,
      height: 40,
      wrapSpan: 1050,
      hostLog: log,
    });
    scene.add(log);
    scene.add(lady);

    const support = evaluateRiverSupport(600, 3, [log, lady]);
    expect(support.supported).toBe(true);
    expect(support.carrierVx).toBe(100);
    expect(support.hitPredator).toBe(false);

    frog.pos.setTo(600, getRowCenterY(3));
    frog.get(FrogComponent).row = 3;
    rules.onUpdate(50);
    expect(state.carryingLadyFrog).toBe(true);
    expect(frog.pos.x).toBeGreaterThan(600);

    // 3. Landing in a Home Bay with Fly + Lady Frog awards combined bonuses
    state.setBayState(2, "fly");
    state.timeRemainingSec = 10;
    const prevScore = state.score;
    frog.pos.setTo(getHomeBayCenterX(2), getRowCenterY(ROW_HOME_BAYS));
    frog.get(FrogComponent).row = ROW_HOME_BAYS;
    rules.onUpdate(16);

    const expectedAward =
      SCORE_HOME_BAY + 10 * SCORE_TIME_PER_SEC + SCORE_BONUS_FLY + SCORE_LADY_FROG;
    expect(state.score).toBe(prevScore + expectedAward);
    expect(state.bays[2]).toBe("filled");
    expect(state.fliesCollected).toBe(1);
    expect(state.ladyFrogsEscorted).toBe(1);
    expect(state.carryingLadyFrog).toBe(false);

    // 4. Filling the 5th and final bay triggers Level Clear (+1000) & advances level
    state.setBayState(0, "filled");
    state.setBayState(1, "filled");
    state.setBayState(3, "filled");
    state.timeRemainingSec = 5;
    const scoreBeforeClear = state.score;
    frog.pos.setTo(getHomeBayCenterX(4), getRowCenterY(ROW_HOME_BAYS));
    frog.get(FrogComponent).row = ROW_HOME_BAYS;
    rules.onUpdate(16);

    expect(state.baysFilledThisLevel).toBe(HOME_BAY_COUNT);
    expect(state.score).toBe(
      scoreBeforeClear + SCORE_HOME_BAY + 5 * SCORE_TIME_PER_SEC + SCORE_LEVEL_CLEAR,
    );
    expect(state.levelClearTimerSec).toBeGreaterThan(0);

    state.levelClearTimerSec = 0.01;
    rules.onUpdate(20);
    expect(state.level).toBe(2);
    expect(onLevelAdvance).toHaveBeenCalledOnce();

    // 5. Water drowning & Game Over on last life
    state.lives = 1;
    frog.pos.setTo(BOARD_LEFT_X + 20, getRowCenterY(4));
    frog.get(FrogComponent).row = 4;
    rules.onUpdate(16);
    expect(state.lives).toBe(0);
    expect(state.lastDeathReason).toBe("water");
    state.deathTimerSec = 0.01;
    rules.onUpdate(20);
    expect(onGameOver).toHaveBeenCalledOnce();
  });

  it("CrossingRulesSystem handles timeout, bay croc, bay wall, and edge sweep deaths", () => {
    const scene = new Scene();
    const state = new HoppersMatchState();
    state.reset();
    const input = createControllableInput();
    const audio = new CrossingAudioEngine(() => null);
    const particles = new CrossingParticleBatch();
    const rules = new CrossingRulesSystem(scene.world, state, audio, input.reader, particles, {
      onSpawnFloatingText: vi.fn(),
      onSpawnLadyFrog: vi.fn(),
      onLevelAdvance: vi.fn(),
      onGameOver: vi.fn(),
    });
    const frog = createFrogEntity();
    scene.add(frog);

    // Timeout
    state.lives = 5;
    state.timeRemainingSec = 0.01;
    rules.onUpdate(30);
    expect(state.lastDeathReason).toBe("timeout");
    state.deathTimerSec = 0;
    state.timeRemainingSec = 20;

    // Bay croc
    state.setBayState(0, "croc");
    frog.pos.setTo(getHomeBayCenterX(0), getRowCenterY(ROW_HOME_BAYS));
    frog.get(FrogComponent).row = ROW_HOME_BAYS;
    rules.onUpdate(16);
    expect(state.lastDeathReason).toBe("predator");
    state.deathTimerSec = 0;
    state.timeRemainingSec = 20;

    // Hedge wall between bays
    frog.pos.setTo(getHomeBayCenterX(0) + 75, getRowCenterY(ROW_HOME_BAYS));
    frog.get(FrogComponent).row = ROW_HOME_BAYS;
    rules.onUpdate(16);
    expect(state.lastDeathReason).toBe("bay_wall");
    state.deathTimerSec = 0;

    // Edge carry-off while riding a log past the right edge
    const log = createLaneObjectEntity(BOARD_RIGHT_X, {
      category: "log",
      row: 4,
      direction: 1,
      speedPx: 200,
      width: 140,
      height: 36,
      wrapSpan: 1000,
      platformKind: "log_short",
    });
    scene.add(log);
    frog.pos.setTo(BOARD_RIGHT_X - 10, getRowCenterY(4));
    frog.get(FrogComponent).row = 4;
    rules.onUpdate(50);
    expect(state.lastDeathReason).toBe("edge");
  });

  it("VfxSystem fades and kills expired floating text actors", () => {
    const scene = new Scene();
    const state = new HoppersMatchState();
    state.reset();
    const particles = new CrossingParticleBatch();
    const vfxSystem = new VfxSystem(scene.world, state, particles);

    const text = createFloatingTextEntity(640, 200, "+200!", "#fde047", 20, 0.04);
    scene.add(text);
    particles.spawnScoreSparkle(640, 200);

    vfxSystem.onUpdate(20);
    expect(text.isKilled).toBe(false);
    expect(text.graphics.opacity).toBeLessThan(1);

    vfxSystem.onUpdate(30);
    expect(text.isKilled).toBe(true);
  });
});
