import { Scene, type ExcaliburGraphicsContext } from "excalibur";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { installCanvasMock } from "../../../tests/helpers/canvasMock.ts";
import { PoolableComponent, isLiveLabel } from "../../shared/poolable.ts";
import { createEmptyActionMap, type InputAction, type InputReader } from "../../shared/input.ts";
import { CrossingAudioEngine } from "./audio/crossingAudio.ts";
import { FrogComponent } from "./components/frogComponent.ts";
import { LaneObjectComponent } from "./components/laneObjectComponent.ts";
import {
  BOARD_EDGE_MARGIN_PX,
  BOARD_LEFT_X,
  BOARD_RIGHT_X,
  EXTRA_LIFE_SCORE,
  HOME_BAY_COUNT,
  MAX_FLOATING_TEXTS,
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
  HEDGE_STRIP_HEIGHT,
  createCrossingBackdropEntity,
} from "./entities/crossingBackdropEntity.ts";
import {
  clearCrossingGraphicsCache,
  clearLevelScaledGraphicsCache,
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
import { HoppersEntityPools } from "./scene/entityPools.ts";
import {
  createHudPillCanvas,
  createLivesCanvas,
  createPauseControlsCanvas,
  createPauseTipsCanvas,
} from "./scene/hudArt.ts";
import { loadHoppersHighScore, saveHoppersHighScore } from "./state/highScore.ts";
import { HoppersMatchState } from "./state/matchState.ts";
import {
  CrossingRulesSystem,
  checkVehicleCollision,
  evaluateRiverSupport,
  findMatchingHomeBay,
  isPointOnCrocDangerHead,
  isSegmentTouchingPoint,
} from "./systems/crossingRulesSystem.ts";
import { FrogControlSystem } from "./systems/frogControlSystem.ts";
import { LaneMotionSystem, computeTurtleDiveState, wrapLaneX } from "./systems/laneMotionSystem.ts";
import {
  findHorizontalPlatformHopSlot,
  findPlatformLandingSlot,
  getNearestPlatformSlotIndex,
  getPlatformSlotCount,
  getPlatformSlotLocalX,
} from "./systems/platformSlots.ts";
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
    expect(getNearestCol(BOARD_RIGHT_X + 50)).toBe(20);

    expect(isRiverRow(ROW_RIVER_TOP)).toBe(true);
    expect(isRiverRow(ROW_MEDIAN)).toBe(false);
    expect(isHighwayRow(ROW_HIGHWAY_BOTTOM)).toBe(true);
    expect(isHighwayRow(ROW_MEDIAN)).toBe(false);
    expect(isHighwayRow(ROW_START)).toBe(false);

    expect(findMatchingHomeBay(getHomeBayCenterX(0))).toBe(0);
    expect(findMatchingHomeBay(getHomeBayCenterX(2) + 12)).toBe(2);
    expect(findMatchingHomeBay(getHomeBayCenterX(0) + 90)).toBe(-1);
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

  it("loads and saves high scores safely across normal, non-finite, and corrupted storage", () => {
    const store = new Map<string, string>();
    const setItem = vi.fn((k: string, v: string) => {
      store.set(k, v);
    });
    const fakeStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem,
    } as unknown as Storage;
    vi.stubGlobal("window", { localStorage: fakeStorage });
    try {
      expect(loadHoppersHighScore()).toEqual({ bestScore: 0, bestLevel: 1 });
      expect(saveHoppersHighScore(2450, 3)).toEqual({ bestScore: 2450, bestLevel: 3 });
      expect(setItem).toHaveBeenCalledTimes(1);

      // Lower or NaN/Infinity values never overwrite or trigger redundant storage writes
      expect(saveHoppersHighScore(1200, 2)).toEqual({ bestScore: 2450, bestLevel: 3 });
      expect(saveHoppersHighScore(Number.NaN, Number.POSITIVE_INFINITY)).toEqual({
        bestScore: 2450,
        bestLevel: 3,
      });
      expect(setItem).toHaveBeenCalledTimes(1);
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

    // Clearing only level-scaled caches evicts logs/crocs while preserving frog/vehicle/turtle/snake caches
    const frogBeforeLevelClear = getFrogGraphic(false, false);
    const vehicleBeforeLevelClear = getVehicleGraphic("sedan", 60, 32, 1);
    const logBeforeLevelClear = getLogGraphic(180, 36);
    const crocBeforeLevelClear = getCrocodileGraphic(176, 36, 1, false);
    clearLevelScaledGraphicsCache();
    expect(getFrogGraphic(false, false)).toBe(frogBeforeLevelClear);
    expect(getVehicleGraphic("sedan", 60, 32, 1)).toBe(vehicleBeforeLevelClear);
    expect(getLogGraphic(180, 36)).not.toBe(logBeforeLevelClear);
    expect(getCrocodileGraphic(176, 36, 1, false)).not.toBe(crocBeforeLevelClear);

    // Clearing the full graphics cache releases all cached bitmaps for texture GC
    const beforeClear = getFrogGraphic(false, false);
    clearCrossingGraphicsCache();
    expect(getFrogGraphic(false, false)).not.toBe(beforeClear);

    // Rasterize all static/dynamic HUD canvases cleanly
    const noop = (): void => {};
    const fake2d = new Proxy<Record<string, unknown>>(
      {},
      {
        get: (_target, prop) => {
          if (prop === "measureText") {
            return (text: string) => ({ width: text.length * 8 });
          }
          return noop;
        },
      },
    ) as unknown as CanvasRenderingContext2D;
    createHudPillCanvas(200, 38).execute(fake2d);
    createLivesCanvas(() => 4).execute(fake2d);
    createLivesCanvas(() => 0).execute(fake2d);
    createPauseControlsCanvas().execute(fake2d);
    createPauseTipsCanvas().execute(fake2d);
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
      const startedAt: number[] = [];
      const fakeOsc = () => ({
        type: "sine",
        frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn((when?: number) => {
          if (typeof when === "number") {
            startedAt.push(when);
          }
        }),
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
        currentTime: 10.0,
        destination: {},
        createOscillator,
        createGain: vi.fn(fakeGain),
        resume: vi.fn().mockResolvedValue(undefined),
        close: vi.fn().mockResolvedValue(undefined),
      } as unknown as AudioContext;

      const audio = new CrossingAudioEngine(() => fakeCtx);
      audio.start();
      expect(audio.isRunning).toBe(true);
      // Opening music step is pumped immediately in the future (never in the past)
      expect(startedAt.length).toBeGreaterThan(0);
      expect(startedAt[0]).toBeCloseTo(10.01, 4);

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

      // Resuming later also schedules the next step strictly ahead of currentTime
      (fakeCtx as unknown as { currentTime: number }).currentTime = 25.0;
      const countBeforeResume = startedAt.length;
      audio.start();
      expect(startedAt.length).toBeGreaterThan(countBeforeResume);
      expect(startedAt[countBeforeResume]).toBeCloseTo(25.01, 4);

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
    const particles = new CrossingParticleBatch();
    const onSpawnFloatingText = vi.fn();
    const control = new FrogControlSystem(scene.world, input.reader, state, audio);
    const rules = new CrossingRulesSystem(scene.world, state, audio, input.reader, particles, {
      onSpawnFloatingText,
      onSpawnLadyFrog: vi.fn(),
      onLevelAdvance: vi.fn(),
      onGameOver: vi.fn(),
    });
    const step = (ms: number): void => {
      control.onUpdate(ms);
      rules.onUpdate(ms);
    };

    const frog = createFrogEntity();
    scene.add(frog);

    // Pause guard consumes 1 frame cleanly
    state.pauseResumeGuardFrames = 1;
    input.setJustPressed({ up: true });
    step(16);
    expect(frog.get(FrogComponent).isHopping).toBe(false);

    // Hop up from row 12 -> row 11
    step(16);
    expect(frog.get(FrogComponent).isHopping).toBe(true);

    // Buffer a right press while mid-hop; 16ms + 50ms + 50ms = 116ms completes the 110ms hop
    input.setJustPressed({ right: true });
    step(50);
    input.clear();
    step(50);
    expect(frog.get(FrogComponent).isHopping).toBe(false);
    expect(frog.get(FrogComponent).row).toBe(11);
    expect(state.score).toBe(SCORE_FORWARD_STEP);

    // Next frame consumes buffered right hop -> col 11
    step(16);
    expect(frog.get(FrogComponent).isHopping).toBe(true);
    step(50);
    step(50);
    step(50);
    expect(frog.get(FrogComponent).col).toBe(START_COL + 1);

    // Stepping down to 12 and back up to 11 does NOT award duplicate forward points
    input.setJustPressed({ down: true });
    step(16);
    input.clear();
    step(50);
    step(50);
    step(50);
    expect(frog.get(FrogComponent).row).toBe(12);

    input.setJustPressed({ up: true });
    step(16);
    input.clear();
    // Pause resume guard suppresses new input while letting an in-flight hop finish smoothly
    state.pauseResumeGuardFrames = 1;
    input.setJustPressed({ left: true });
    step(50);
    expect(frog.get(FrogComponent).bufferedDirection).toBeNull();
    input.clear();
    step(50);
    step(50);
    expect(frog.get(FrogComponent).row).toBe(11);
    expect(state.score).toBe(SCORE_FORWARD_STEP);
  });

  it("does not award forward-step points or 1UP on fatal landings, but awards them on safe landings", () => {
    const scene = new Scene();
    const state = new HoppersMatchState();
    state.reset();
    const input = createControllableInput();
    const audio = new CrossingAudioEngine(() => null);
    const particles = new CrossingParticleBatch();
    const onSpawnFloatingText = vi.fn();
    const control = new FrogControlSystem(scene.world, input.reader, state, audio);
    const rules = new CrossingRulesSystem(scene.world, state, audio, input.reader, particles, {
      onSpawnFloatingText,
      onSpawnLadyFrog: vi.fn(),
      onLevelAdvance: vi.fn(),
      onGameOver: vi.fn(),
    });
    const step = (ms: number): void => {
      control.onUpdate(ms);
      rules.onUpdate(ms);
    };

    const frog = createFrogEntity();
    scene.add(frog);

    // 1. Fatal highway landing onto a vehicle at 9,990 pts awards 0 pts and no 1UP!
    const car = createLaneObjectEntity(getColCenterX(START_COL), {
      category: "vehicle",
      row: 11,
      direction: -1,
      speedPx: 0,
      width: 60,
      height: 34,
      wrapSpan: 1000,
      vehicleKind: "sedan",
    });
    scene.add(car);

    state.score = EXTRA_LIFE_SCORE - SCORE_FORWARD_STEP;
    state.lives = 3;
    input.setJustPressed({ up: true });
    step(50);
    input.clear();
    step(50);
    step(20);
    expect(state.lastDeathReason).toBe("vehicle");
    expect(state.score).toBe(EXTRA_LIFE_SCORE - SCORE_FORWARD_STEP);
    expect(state.furthestRowReached).toBe(ROW_START);
    expect(state.lives).toBe(2);
    expect(state.extraLifeAwarded).toBe(false);
    expect(onSpawnFloatingText).not.toHaveBeenCalledWith(
      expect.any(Number),
      expect.any(Number),
      "1UP!",
      expect.anything(),
      expect.anything(),
    );

    // 2. Fatal water landing onto submerged turtle awards 0 pts and no 1UP!
    car.get(LaneObjectComponent).deactivate();
    const submergedTurtle = createLaneObjectEntity(getColCenterX(START_COL), {
      category: "turtle",
      row: 5,
      direction: -1,
      speedPx: 0,
      width: 154,
      height: 36,
      wrapSpan: 1000,
      platformKind: "turtles_3",
      canDive: true,
    });
    submergedTurtle.get(LaneObjectComponent).diveState = "submerged";
    scene.add(submergedTurtle);

    state.deathTimerSec = 0;
    state.lives = 3;
    state.furthestRowReached = ROW_MEDIAN;
    frog.pos.setTo(getColCenterX(START_COL), getRowCenterY(ROW_MEDIAN));
    const frogComp = frog.get(FrogComponent);
    frogComp.row = ROW_MEDIAN;
    frogComp.col = START_COL;
    frogComp.prevX = frog.pos.x;
    frogComp.prevY = frog.pos.y;
    frog.graphics.isVisible = true;

    input.setJustPressed({ up: true });
    step(50);
    input.clear();
    step(50);
    step(20);
    expect(state.lastDeathReason).toBe("water");
    expect(state.score).toBe(EXTRA_LIFE_SCORE - SCORE_FORWARD_STEP);
    expect(state.furthestRowReached).toBe(ROW_MEDIAN);
    expect(state.lives).toBe(2);
    expect(state.extraLifeAwarded).toBe(false);

    // 3. Fatal predator landing onto a snake awards 0 pts and no 1UP!
    const log = createLaneObjectEntity(getColCenterX(START_COL), {
      category: "log",
      row: 3,
      direction: 1,
      speedPx: 0,
      width: 240,
      height: 38,
      wrapSpan: 1000,
      platformKind: "log_long",
    });
    const snake = createLaneObjectEntity(getColCenterX(START_COL), {
      category: "snake",
      row: 3,
      direction: 1,
      speedPx: 0,
      width: 50,
      height: 24,
      wrapSpan: 1000,
      hostLog: log,
    });
    scene.add(log);
    scene.add(snake);

    state.deathTimerSec = 0;
    state.lives = 3;
    state.furthestRowReached = 4;
    frog.pos.setTo(getColCenterX(START_COL), getRowCenterY(4));
    frogComp.row = 4;
    frogComp.col = START_COL;
    frogComp.prevX = frog.pos.x;
    frogComp.prevY = frog.pos.y;
    frog.graphics.isVisible = true;

    // Add a safe row-4 log underneath so the frog is safe before hopping up onto the row-3 snake
    const row4Log = createLaneObjectEntity(getColCenterX(START_COL), {
      category: "log",
      row: 4,
      direction: 1,
      speedPx: 0,
      width: 154,
      height: 38,
      wrapSpan: 1000,
      platformKind: "log_short",
    });
    scene.add(row4Log);

    input.setJustPressed({ up: true });
    step(50);
    input.clear();
    step(50);
    step(20);
    expect(state.lastDeathReason).toBe("predator");
    expect(state.score).toBe(EXTRA_LIFE_SCORE - SCORE_FORWARD_STEP);
    expect(state.furthestRowReached).toBe(4);
    expect(state.lives).toBe(2);
    expect(state.extraLifeAwarded).toBe(false);

    // 4. Safe forward landing at 9,990 pts awards +10 and triggers 1UP!
    state.deathTimerSec = 0;
    state.lives = 3;
    state.furthestRowReached = ROW_START;
    frog.pos.setTo(getColCenterX(START_COL), getRowCenterY(ROW_START));
    frogComp.resetToStart(frog.pos.x, frog.pos.y);
    frog.graphics.isVisible = true;

    input.setJustPressed({ up: true });
    step(50);
    input.clear();
    step(50);
    step(20);
    expect(state.score).toBe(EXTRA_LIFE_SCORE);
    expect(state.furthestRowReached).toBe(11);
    expect(state.lives).toBe(4);
    expect(state.extraLifeAwarded).toBe(true);
    expect(onSpawnFloatingText).toHaveBeenCalledWith(
      expect.any(Number),
      expect.any(Number),
      "1UP!",
      "#4ade80",
      22,
    );
  });

  it("does not pick up the Lady Frog or play escort feedback on a fatal landing", () => {
    const scene = new Scene();
    const state = new HoppersMatchState();
    state.reset();
    const input = createControllableInput();
    const audio = new CrossingAudioEngine(() => null);
    const particles = new CrossingParticleBatch();
    const onSpawnFloatingText = vi.fn();
    const rules = new CrossingRulesSystem(scene.world, state, audio, input.reader, particles, {
      onSpawnFloatingText,
      onSpawnLadyFrog: vi.fn(),
      onLevelAdvance: vi.fn(),
      onGameOver: vi.fn(),
    });

    const log = createLaneObjectEntity(640, {
      category: "log",
      row: 3,
      direction: 1,
      speedPx: 0,
      width: 220,
      height: 38,
      wrapSpan: 1000,
      platformKind: "log_long",
    });
    const lady = createLaneObjectEntity(640, {
      category: "lady_frog",
      row: 3,
      direction: 1,
      speedPx: 0,
      width: 40,
      height: 40,
      wrapSpan: 1000,
      hostLog: log,
    });
    const snake = createLaneObjectEntity(640, {
      category: "snake",
      row: 3,
      direction: 1,
      speedPx: 0,
      width: 50,
      height: 24,
      wrapSpan: 1000,
      hostLog: log,
    });
    scene.add(log);
    scene.add(lady);
    scene.add(snake);

    const frog = createFrogEntity();
    frog.pos.setTo(640, getRowCenterY(3));
    const frogComp = frog.get(FrogComponent);
    frogComp.row = 3;
    frogComp.prevX = 640;
    frogComp.prevY = getRowCenterY(3);
    scene.add(frog);

    // Landing on a snake co-located with the Lady Frog kills the frog without triggering escort pickup
    rules.onUpdate(16);
    expect(state.lastDeathReason).toBe("predator");
    expect(state.carryingLadyFrog).toBe(false);
    expect(lady.get(LaneObjectComponent).collected).toBe(false);
    expect(state.bannerText).not.toContain("ESCORTING");
    expect(onSpawnFloatingText).not.toHaveBeenCalledWith(
      expect.any(Number),
      expect.any(Number),
      "ESCORT!",
      expect.anything(),
      expect.anything(),
    );

    // Jumping over the Lady Frog directly into water on the landing frame also skips escort pickup
    state.deathTimerSec = 0;
    state.lives = 3;
    state.bannerText = "";
    snake.get(LaneObjectComponent).deactivate();
    log.pos.setTo(500, getRowCenterY(3));
    lady.pos.setTo(600, getRowCenterY(3));
    frog.pos.setTo(630, getRowCenterY(3)); // outside log [390..610 + 10 grace = 620] -> water
    frogComp.row = 3;
    frogComp.prevX = 590;
    frogComp.prevY = getRowCenterY(3);
    frog.graphics.isVisible = true;

    rules.onUpdate(16);
    expect(state.lastDeathReason).toBe("water");
    expect(state.carryingLadyFrog).toBe(false);
    expect(lady.get(LaneObjectComponent).collected).toBe(false);
    expect(state.bannerText).not.toContain("ESCORTING");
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

  it("evaluates crocodile open vs closed jaws, trailing-edge river carry, and 1UP bay feedback", () => {
    const scene = new Scene();
    const state = new HoppersMatchState();
    state.reset();
    const input = createControllableInput();
    const audio = new CrossingAudioEngine(() => null);
    const particles = new CrossingParticleBatch();
    const onSpawnFloatingText = vi.fn();
    const rules = new CrossingRulesSystem(scene.world, state, audio, input.reader, particles, {
      onSpawnFloatingText,
      onSpawnLadyFrog: vi.fn(),
      onLevelAdvance: vi.fn(),
      onGameOver: vi.fn(),
    });
    const motion = new LaneMotionSystem(scene.world, state);
    const frog = createFrogEntity();
    scene.add(frog);

    // Crocodile closed jaws are rideable; open jaws are deadly on the head
    const croc = createLaneObjectEntity(500, {
      category: "croc",
      row: 1,
      direction: 1,
      speedPx: 90,
      width: 180,
      height: 36,
      wrapSpan: 1000,
      platformKind: "croc",
    });
    croc.get(LaneObjectComponent).jawsOpen = false;
    expect(evaluateRiverSupport(570, 1, [croc])).toEqual({
      supported: true,
      carrierVx: 90,
      hitPredator: false,
    });
    croc.get(LaneObjectComponent).jawsOpen = true;
    expect(evaluateRiverSupport(570, 1, [croc]).hitPredator).toBe(true);

    // Trailing-edge river carry: log advances before rules run without false water death
    const fastLog = createLaneObjectEntity(600, {
      category: "log",
      row: 3,
      direction: 1,
      speedPx: 200,
      width: 140,
      height: 36,
      wrapSpan: 1000,
      platformKind: "log_short",
    });
    scene.add(fastLog);

    // Stand near trailing left edge (halfReach = 70 + 10 = 80 -> 600 - 76 = 524)
    frog.pos.setTo(524, getRowCenterY(3));
    frog.get(FrogComponent).row = 3;
    frog.get(FrogComponent).lastCarrierVx = 200;
    motion.onUpdate(50); // log advances +10px to 610 (frog at 524 is 86px behind center)
    rules.onUpdate(50);
    expect(state.lives).toBe(3);
    expect(frog.pos.x).toBeCloseTo(534, 1);
    expect(frog.get(FrogComponent).col).toBe(getNearestCol(534));

    // Crossing 10,000 points on a home bay spawns 1UP! floating text
    state.score = EXTRA_LIFE_SCORE - 20;
    state.timeRemainingSec = 5;
    frog.pos.setTo(getHomeBayCenterX(0), getRowCenterY(ROW_HOME_BAYS));
    frog.get(FrogComponent).row = ROW_HOME_BAYS;
    rules.onUpdate(16);
    expect(state.lives).toBe(4);
    expect(onSpawnFloatingText).toHaveBeenCalledWith(
      expect.any(Number),
      expect.any(Number),
      "1UP!",
      "#4ade80",
      22,
    );
  });

  it("VfxSystem moves/fades floating text, freezes while paused, and recycles pooled entities", () => {
    const scene = new Scene();
    const state = new HoppersMatchState();
    state.reset();
    const particles = new CrossingParticleBatch();
    const vfxSystem = new VfxSystem(scene.world, state, particles);

    // Non-pooled label fades, rises, freezes on pause, and kills on expiry
    const text = createFloatingTextEntity(640, 200, "+200!", "#fde047", 20, 0.04);
    scene.add(text);
    particles.spawnScoreSparkle(640, 200);

    state.isPaused = true;
    vfxSystem.onUpdate(20);
    expect(text.pos.y).toBe(200);
    expect(text.graphics.opacity).toBe(1);

    state.isPaused = false;
    vfxSystem.onUpdate(20);
    expect(text.isKilled).toBe(false);
    expect(text.pos.y).toBeLessThan(200);
    expect(text.graphics.opacity).toBeLessThan(1);

    vfxSystem.onUpdate(30);
    expect(text.isKilled).toBe(true);

    // Pooled floating text recycles oldest slot cleanly when full and parks on expiry
    const pools = new HoppersEntityPools(scene);
    pools.warm();
    const firstPooled = pools.spawnFloatingText(640, 220, "FIRST", "#f472b6", 18, 0.5);
    for (let i = 1; i < MAX_FLOATING_TEXTS; i += 1) {
      pools.spawnFloatingText(640, 220, `MSG-${String(i)}`, "#fde047", 18, 0.5);
    }
    const recycled = pools.spawnFloatingText(640, 220, "RECYCLED", "#4ade80", 18, 0.03);
    expect(recycled).toBe(firstPooled);
    expect(recycled.text).toBe("RECYCLED");
    vfxSystem.onUpdate(50);
    expect(recycled.isKilled).toBe(false);
    expect(recycled.graphics.isVisible).toBe(false);
    expect(recycled.get(PoolableComponent).inPool).toBe(true);
    expect(isLiveLabel(recycled)).toBe(false);
    pools.releaseAllFloatingTexts();

    const lane1 = pools.acquireLaneActor(500, {
      category: "vehicle",
      row: 11,
      direction: -1,
      speedPx: 100,
      width: 50,
      height: 32,
      wrapSpan: 950,
      vehicleKind: "compact",
    });
    pools.releaseAllLaneActors();
    expect(lane1.graphics.isVisible).toBe(false);
    expect(lane1.get(LaneObjectComponent).active).toBe(false);

    const lane2 = pools.acquireLaneActor(550, {
      category: "log",
      row: 3,
      direction: 1,
      speedPx: 80,
      width: 180,
      height: 36,
      wrapSpan: 1000,
      platformKind: "log_medium",
    });
    expect(lane2).toBe(lane1);
    expect(lane2.get(LaneObjectComponent).active).toBe(true);
    expect(lane2.graphics.isVisible).toBe(true);
  });

  it("snaps frog jumps onto discrete platform squares on turtles, logs, and crocodiles", () => {
    const scene = new Scene();
    const state = new HoppersMatchState();
    state.reset();
    const input = createControllableInput();
    const audio = new CrossingAudioEngine(() => null);
    const motion = new LaneMotionSystem(scene.world, state);
    const control = new FrogControlSystem(scene.world, input.reader, state, audio);
    const particles = new CrossingParticleBatch();
    const rules = new CrossingRulesSystem(scene.world, state, audio, input.reader, particles, {
      onSpawnFloatingText: vi.fn(),
      onSpawnLadyFrog: vi.fn(),
      onLevelAdvance: vi.fn(),
      onGameOver: vi.fn(),
    });

    // Verify discrete slot counts & centers for turtles, logs, and crocodiles
    const turtles3 = createLaneObjectEntity(640, {
      category: "turtle",
      row: 5,
      direction: -1,
      speedPx: 90,
      width: 154,
      height: 36,
      wrapSpan: 1534,
      platformKind: "turtles_3",
    });
    const turtles3Comp = turtles3.get(LaneObjectComponent);
    expect(getPlatformSlotCount(turtles3Comp)).toBe(3);
    expect(getPlatformSlotLocalX(turtles3Comp, 0)).toBeCloseTo(-154 / 3, 1);
    expect(getPlatformSlotLocalX(turtles3Comp, 1)).toBeCloseTo(0, 1);
    expect(getPlatformSlotLocalX(turtles3Comp, 2)).toBeCloseTo(154 / 3, 1);

    const croc = createLaneObjectEntity(640, {
      category: "croc",
      row: 1,
      direction: 1,
      speedPx: 98,
      width: 200,
      height: 38,
      wrapSpan: 1580,
      platformKind: "croc",
    });
    const crocComp = croc.get(LaneObjectComponent);
    crocComp.jawsOpen = true;
    // Landing safely just behind the crocodile's open jaws should never snap INTO the open jaws
    const safeBackSlot = getNearestPlatformSlotIndex(crocComp, 30, true);
    expect(
      isPointOnCrocDangerHead(
        croc.pos.x + getPlatformSlotLocalX(crocComp, safeBackSlot),
        croc.pos.x,
        crocComp.width,
        crocComp.direction,
      ),
    ).toBe(false);

    scene.add(turtles3);
    scene.add(croc);

    // 1. Jumping up from the median slightly off-center (between middle & right turtle)
    //    snaps dead-center onto a full turtle shell instead of landing in-between!
    const frog = createFrogEntity();
    frog.pos.setTo(662, getRowCenterY(ROW_MEDIAN));
    const frogComp = frog.get(FrogComponent);
    frogComp.row = ROW_MEDIAN;
    frogComp.prevX = frog.pos.x;
    frogComp.prevY = frog.pos.y;
    scene.add(frog);

    const stepAll = (ms: number): void => {
      motion.onUpdate(ms);
      control.onUpdate(ms);
      rules.onUpdate(ms);
    };

    input.setJustPressed({ up: true });
    stepAll(20);
    input.clear();
    stepAll(50);
    stepAll(50);

    expect(frogComp.isHopping).toBe(false);
    expect(frogComp.row).toBe(5);
    const landedOffset = frog.pos.x - turtles3.pos.x;
    const expectedSlotOffset = getPlatformSlotLocalX(turtles3Comp, 2);
    expect(landedOffset).toBeCloseTo(expectedSlotOffset, 1);

    // 2. Hopping left from the rightmost turtle (slot 2) lands dead-center on middle turtle (slot 1)
    //    even while the turtles keep swimming left!
    input.setJustPressed({ left: true });
    stepAll(20);
    input.clear();
    stepAll(50);
    stepAll(50);
    expect(frog.pos.x - turtles3.pos.x).toBeCloseTo(getPlatformSlotLocalX(turtles3Comp, 1), 1);

    // 3. Hopping left again lands dead-center on leftmost turtle (slot 0)
    input.setJustPressed({ left: true });
    stepAll(20);
    input.clear();
    stepAll(50);
    stepAll(50);
    expect(frog.pos.x - turtles3.pos.x).toBeCloseTo(getPlatformSlotLocalX(turtles3Comp, 0), 1);

    // 4. Hopping left off slot 0 (no turtle there) hops into water and splashes
    expect(findHorizontalPlatformHopSlot(frog.pos.x, 5, -1, [turtles3], 0.11)).toBeNull();
    expect(findPlatformLandingSlot(200, 5, [turtles3], 0)).toBeNull();
    input.setJustPressed({ left: true });
    stepAll(20);
    input.clear();
    stepAll(50);
    stepAll(50);
    expect(state.lastDeathReason).toBe("water");
  });

  it("picks up the Lady Frog even when hopping horizontally over top of her", () => {
    expect(isSegmentTouchingPoint(580, 200, 660, 200, 620, 200, 34, 30)).toBe(true);
    expect(isSegmentTouchingPoint(580, 200, 660, 200, 620, 260, 34, 30)).toBe(false);

    const scene = new Scene();
    const state = new HoppersMatchState();
    state.reset();
    const input = createControllableInput();
    const audio = new CrossingAudioEngine(() => null);
    const motion = new LaneMotionSystem(scene.world, state);
    const control = new FrogControlSystem(scene.world, input.reader, state, audio);
    const particles = new CrossingParticleBatch();
    const rules = new CrossingRulesSystem(scene.world, state, audio, input.reader, particles, {
      onSpawnFloatingText: vi.fn(),
      onSpawnLadyFrog: vi.fn(),
      onLevelAdvance: vi.fn(),
      onGameOver: vi.fn(),
    });

    const log = createLaneObjectEntity(640, {
      category: "log",
      row: 3,
      direction: 1,
      speedPx: 118,
      width: 264,
      height: 38,
      wrapSpan: 1644,
      platformKind: "log_long",
    });
    // Place Lady Frog slightly between slot 1 and slot 2 so hopping right crosses straight over her
    const lady = createLaneObjectEntity(640, {
      category: "lady_frog",
      row: 3,
      direction: 1,
      speedPx: 118,
      width: 40,
      height: 40,
      wrapSpan: 1644,
      hostLog: log,
      localOffsetX: -26,
    });
    scene.add(log);
    scene.add(lady);

    const frog = createFrogEntity();
    const logComp = log.get(LaneObjectComponent);
    const slot1X = log.pos.x + getPlatformSlotLocalX(logComp, 1); // -52.8 from log center
    frog.pos.setTo(slot1X, getRowCenterY(3));
    const frogComp = frog.get(FrogComponent);
    frogComp.row = 3;
    frogComp.prevX = slot1X;
    frogComp.prevY = frog.pos.y;
    scene.add(frog);

    // Hop RIGHT from slot 1 (-52.8) to slot 2 (0) — crossing directly over Lady Frog at -26!
    input.setJustPressed({ right: true });
    motion.onUpdate(50);
    control.onUpdate(50);
    rules.onUpdate(50);

    // Picked up mid-hop while crossing over top of her!
    expect(state.carryingLadyFrog).toBe(true);
    expect(lady.get(LaneObjectComponent).collected).toBe(true);
  });

  it("clamps edge-overlapping river platform landings inside board bounds and skips unsafe clamps", () => {
    const minX = BOARD_LEFT_X + BOARD_EDGE_MARGIN_PX;
    const maxX = BOARD_RIGHT_X - BOARD_EDGE_MARGIN_PX;

    // 1. Left-edge log: center at 0, width 160 (extends to +80, well past minX = 42).
    //    Nearest discrete slot center is ~+26.7 (< minX); clamping to minX stays on the log!
    const leftEdgeLog = createLaneObjectEntity(0, {
      category: "log",
      row: 5,
      direction: 1,
      speedPx: 0,
      width: 160,
      height: 36,
      wrapSpan: 1500,
      platformKind: "log_medium",
    });
    const leftSlot = findPlatformLandingSlot(minX + 4, 5, [leftEdgeLog], 0);
    expect(leftSlot).not.toBeNull();
    expect(leftSlot?.predictedWorldX).toBe(minX);
    expect(leftSlot?.localOffsetX).toBeCloseTo(minX - leftEdgeLog.pos.x, 5);

    // 2. Right-edge log: center at BOARD_RIGHT_X, width 160 (extends to BOARD_RIGHT_X - 80, well inside maxX).
    const rightEdgeLog = createLaneObjectEntity(BOARD_RIGHT_X, {
      category: "log",
      row: 5,
      direction: -1,
      speedPx: 0,
      width: 160,
      height: 36,
      wrapSpan: 1500,
      platformKind: "log_medium",
    });
    const rightSlot = findPlatformLandingSlot(maxX - 4, 5, [rightEdgeLog], 0);
    expect(rightSlot).not.toBeNull();
    expect(rightSlot?.predictedWorldX).toBe(maxX);
    expect(rightSlot?.localOffsetX).toBeCloseTo(maxX - rightEdgeLog.pos.x, 5);

    // 3. Almost-offscreen log: right edge at minX - 4 (only reachable via grace), so clamping to minX falls off log -> skipped
    const offscreenLog = createLaneObjectEntity(minX - 84, {
      category: "log",
      row: 5,
      direction: -1,
      speedPx: 0,
      width: 160,
      height: 36,
      wrapSpan: 1500,
      platformKind: "log_medium",
    });
    expect(findPlatformLandingSlot(minX, 5, [offscreenLog], 0)).toBeNull();

    // 4. Open crocodile jaws near left edge: clamping into open head skips the platform, while closed jaws allow it
    const edgeCroc = createLaneObjectEntity(-20, {
      category: "croc",
      row: 1,
      direction: 1,
      speedPx: 0,
      width: 200,
      height: 38,
      wrapSpan: 1580,
      platformKind: "croc",
    });
    const crocComp = edgeCroc.get(LaneObjectComponent);
    // Slot 2 is at localX ~+25 -> worldX ~+5 (< minX = 42); clamping to minX gives localX = +62 (in open jaws!)
    crocComp.jawsOpen = true;
    expect(findPlatformLandingSlot(minX, 1, [edgeCroc], 0)).toBeNull();
    crocComp.jawsOpen = false;
    const closedCrocSlot = findPlatformLandingSlot(minX, 1, [edgeCroc], 0);
    expect(closedCrocSlot).not.toBeNull();
    expect(closedCrocSlot?.predictedWorldX).toBe(minX);

    // 5. Full ECS vertical hop from median onto a left-edge log moving slowly right survives (no instant "edge" death!)
    const scene = new Scene();
    const state = new HoppersMatchState();
    state.reset();
    const input = createControllableInput();
    const audio = new CrossingAudioEngine(() => null);
    const motion = new LaneMotionSystem(scene.world, state);
    const control = new FrogControlSystem(scene.world, input.reader, state, audio);
    const particles = new CrossingParticleBatch();
    const rules = new CrossingRulesSystem(scene.world, state, audio, input.reader, particles, {
      onSpawnFloatingText: vi.fn(),
      onSpawnLadyFrog: vi.fn(),
      onLevelAdvance: vi.fn(),
      onGameOver: vi.fn(),
    });

    const movingEdgeLog = createLaneObjectEntity(-10, {
      category: "log",
      row: 5,
      direction: 1,
      speedPx: 60,
      width: 160,
      height: 36,
      wrapSpan: 1500,
      platformKind: "log_medium",
    });
    scene.add(movingEdgeLog);

    const frog = createFrogEntity();
    frog.pos.setTo(minX + 4, getRowCenterY(ROW_MEDIAN));
    const frogComp = frog.get(FrogComponent);
    frogComp.row = ROW_MEDIAN;
    frogComp.prevX = frog.pos.x;
    frogComp.prevY = frog.pos.y;
    scene.add(frog);

    const stepAll = (ms: number): void => {
      motion.onUpdate(ms);
      control.onUpdate(ms);
      rules.onUpdate(ms);
    };

    input.setJustPressed({ up: true });
    stepAll(20);
    input.clear();
    stepAll(50);
    stepAll(50);

    expect(frogComp.isHopping).toBe(false);
    expect(frogComp.row).toBe(5);
    expect(frog.pos.x).toBeGreaterThanOrEqual(minX);
    expect(state.lastDeathReason).toBeNull();
    expect(state.lives).toBe(3);
  });

  it("preserves mid-run records across reset/persist, buckets pools by row, and resets audio stepIndex", () => {
    // 1. Mid-run reset and persistRecords preserve peak bestScore & bestLevel
    const state = new HoppersMatchState();
    state.score = 12340;
    state.bestScore = 12340;
    state.level = 3;
    state.bestLevel = 3;
    state.reset();
    expect(state.bestScore).toBe(12340);
    expect(state.bestLevel).toBe(3);
    state.persistRecords();
    expect(state.bestScore).toBe(12340);
    expect(state.bestLevel).toBe(3);

    // 2. HoppersEntityPools indexes active actors per row and clears buckets cleanly
    const scene = new Scene();
    const pools = new HoppersEntityPools(scene);
    pools.acquireLaneActor(300, {
      category: "vehicle",
      row: 7,
      direction: 1,
      speedPx: 100,
      width: 60,
      height: 36,
      wrapSpan: 1400,
      vehicleKind: "sedan",
    });
    pools.acquireLaneActor(420, {
      category: "log",
      row: 2,
      direction: -1,
      speedPx: 80,
      width: 140,
      height: 36,
      wrapSpan: 1400,
      platformKind: "log_medium",
    });
    expect(pools.getLanesInRow(7)).toHaveLength(1);
    expect(pools.getLanesInRow(2)).toHaveLength(1);
    expect(pools.getLanesInRow(3)).toHaveLength(0);
    pools.releaseAllLaneActors();
    expect(pools.getLanesInRow(7)).toHaveLength(0);
    pools.clear();
    expect(pools.activeLaneActors).toHaveLength(0);

    // 3. CrossingAudioEngine.resetSequence() and dispose() reset musicStepIndex to 0
    const audio = new CrossingAudioEngine(() => null);
    audio.resetSequence();
    expect(audio.musicStepIndex).toBe(0);
    audio.dispose();
    expect(audio.musicStepIndex).toBe(0);
  });

  it("aligns carried river frog coordinates with host logs, snakes, and open crocodile jaws at shared timestamp t", () => {
    const scene = new Scene();
    const state = new HoppersMatchState();
    state.reset();
    const input = createControllableInput();
    const audio = new CrossingAudioEngine(() => null);
    const particles = new CrossingParticleBatch();
    const motion = new LaneMotionSystem(scene.world, state);
    const rules = new CrossingRulesSystem(scene.world, state, audio, input.reader, particles, {
      onSpawnFloatingText: vi.fn(),
      onSpawnLadyFrog: vi.fn(),
      onLevelAdvance: vi.fn(),
      onGameOver: vi.fn(),
    });
    const frog = createFrogEntity();
    scene.add(frog);

    // 1. Snake patrolling behind a frog riding a fast log (+200 px/s) on a 50ms frame hitch:
    //    Log-relative distance is 37px (> 32.3px hit radius), whereas stale pre-carry frog X
    //    would lag 10px behind (27px <= 32.3px) and falsely trigger predator death.
    const fastLog = createLaneObjectEntity(600, {
      category: "log",
      row: 3,
      direction: 1,
      speedPx: 200,
      width: 260,
      height: 38,
      wrapSpan: 1400,
      platformKind: "log_long",
    });
    const snake = createLaneObjectEntity(563, {
      category: "snake",
      row: 3,
      direction: 1,
      speedPx: 200,
      width: 50,
      height: 24,
      wrapSpan: 1400,
      hostLog: fastLog,
      localOffsetX: -37,
      patrolSpeedPx: 0,
      patrolHalfRange: 90,
    });
    scene.add(fastLog);
    scene.add(snake);

    const frogComp = frog.get(FrogComponent);
    frog.pos.setTo(600, getRowCenterY(3));
    frogComp.row = 3;
    frogComp.lastCarrierVx = 200;
    frogComp.justLandedOnPlatform = false;

    motion.onUpdate(50); // log -> 610, snake -> 573
    rules.onUpdate(50); // evaluates frog at carriedX = 610 (37px ahead of snake -> safe!)
    expect(state.lives).toBe(3);
    expect(state.lastDeathReason).toBeNull();
    expect(frog.pos.x).toBeCloseTo(610, 4);

    // 2. Crocodile moving right (+200 px/s) with open jaws: frog at localX = +40 (inside danger head
    //    > 200 * 0.18 = 36) is chomped accurately at timestamp t rather than lagging behind to +30.
    const croc = createLaneObjectEntity(500, {
      category: "croc",
      row: 1,
      direction: 1,
      speedPx: 200,
      width: 200,
      height: 38,
      wrapSpan: 1400,
      platformKind: "croc",
    });
    croc.get(LaneObjectComponent).jawPhaseSec = 2.0; // inside open window [1.8..2.75]
    croc.get(LaneObjectComponent).jawsOpen = true;
    scene.add(croc);

    frog.pos.setTo(540, getRowCenterY(1)); // localX = +40 inside danger head
    frogComp.row = 1;
    frogComp.lastCarrierVx = 200;
    frogComp.justLandedOnPlatform = false;

    motion.onUpdate(50); // croc -> 510, jaws stay open
    rules.onUpdate(50); // evaluates frog at carriedX = 550 (localX = +40 -> chomped!)
    expect(state.lives).toBe(2);
    expect(state.lastDeathReason).toBe("predator");

    // 3. Clearing system scratch arrays drops retained references cleanly
    motion.clearScratch();
    rules.clearScratch();
    expect((motion as unknown as { passengers: unknown[] }).passengers).toHaveLength(0);
    expect((rules as unknown as { liveLaneActors: unknown[] }).liveLaneActors).toHaveLength(0);
  });

  it("backdrop caches only the slim top hedge strip and batches bay crocodile rects before circles", () => {
    const state = new HoppersMatchState();
    state.reset();
    state.setBayState(0, "filled");
    state.setBayState(1, "croc");
    state.setBayState(2, "fly");

    const backdrop = createCrossingBackdropEntity(state);
    const hedgeGraphic = backdrop.graphics.current;
    expect(hedgeGraphic).toBeDefined();
    expect(hedgeGraphic?.height).toBe(HEDGE_STRIP_HEIGHT);
    expect(HEDGE_STRIP_HEIGHT).toBeLessThanOrEqual(64);
    expect(backdrop.graphics.localBounds.width).toBe(1280);
    expect(backdrop.graphics.localBounds.height).toBe(720);

    const drawOrder: ("rect" | "circle")[] = [];
    const fakeCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      drawRectangle: vi.fn(() => {
        drawOrder.push("rect");
      }),
      drawCircle: vi.fn(() => {
        drawOrder.push("circle");
      }),
      drawLine: vi.fn(),
      opacity: 1,
    } as unknown as ExcaliburGraphicsContext;

    backdrop.graphics.onPreDraw?.(fakeCtx, 16);
    backdrop.graphics.onPostDraw?.(fakeCtx, 16);

    // Count contiguous rect <-> circle batch transitions (should be exactly 4 batches:
    // 1. static zones + shimmers + bay croc rects, 2. croc eyes + lily pads,
    // 3. lily-pad notches, 4. seated frogs + flies — zero mid-loop VBO switches!)
    let batches = 0;
    let prev: "rect" | "circle" | null = null;
    for (const kind of drawOrder) {
      if (kind !== prev) {
        batches += 1;
        prev = kind;
      }
    }
    expect(batches).toBe(4);
    expect(drawOrder[0]).toBe("rect");
  });
});
