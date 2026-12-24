import { Actor, FontCache, Scene, type Engine, type System } from "excalibur";
import {
  handleGameOverOverlayInput,
  handlePauseOverlayInput,
} from "../../../shared/pauseOverlay.ts";
import { detachNonLabelGraphics, flushSceneQueries } from "../../../shared/poolable.ts";
import type { GameContext } from "../../../shared/types.ts";
import { clearCachedUiFonts } from "../../../shared/ui.ts";
import { CrossingAudioEngine } from "../audio/crossingAudio.ts";
import { FrogComponent } from "../components/frogComponent.ts";
import { LaneObjectComponent } from "../components/laneObjectComponent.ts";
import {
  BOARD_LEFT_X,
  BOARD_WIDTH,
  CROSSING_HEIGHT,
  CROSSING_WIDTH,
  HIGHWAY_LANES,
  HOME_BAY_COUNT,
  LEVEL_CLEAR_FREEZE_SEC,
  RIVER_LANES,
  ROW_HOME_BAYS,
  SCORE_LEVEL_CLEAR,
  getBiomeTheme,
  getDivingGroupCount,
  getHomeBayCenterX,
  getLevelSpeedMultiplier,
  getLogLengthScale,
  getRiverSpeedMultiplier,
  getRowCenterY,
  hasRiverPredators,
} from "../config.ts";
import {
  clearCrossingBackdropCache,
  createCrossingBackdropEntity,
} from "../entities/crossingBackdropEntity.ts";
import {
  clearCrossingGraphicsCache,
  clearLevelScaledGraphicsCache,
} from "../entities/crossingGraphics.ts";
import { createFrogEntity, resetFrogEntityToStart } from "../entities/frogEntity.ts";
import { CrossingParticleBatch } from "../entities/particleBatchEntity.ts";
import { HoppersMatchState } from "../state/matchState.ts";
import { CrossingRulesSystem } from "../systems/crossingRulesSystem.ts";
import { FrogControlSystem } from "../systems/frogControlSystem.ts";
import { LaneMotionSystem } from "../systems/laneMotionSystem.ts";
import { VfxSystem } from "../systems/vfxSystem.ts";
import { createHoppersDebugHandle } from "./debugHandle.ts";
import { HoppersEntityPools } from "./entityPools.ts";
import { HoppersHud } from "./hud.ts";

export class HoppersCrossingScene extends Scene {
  private readonly state = new HoppersMatchState();
  private readonly audio: CrossingAudioEngine;
  private readonly particles = new CrossingParticleBatch();
  private readonly pools = new HoppersEntityPools(this);
  private hud: HoppersHud | null = null;
  private frog: Actor | null = null;
  private laneMotionSystem: LaneMotionSystem | null = null;
  private frogControlSystem: FrogControlSystem | null = null;
  private crossingRulesSystem: CrossingRulesSystem | null = null;
  private ecsSystems: System[] = [];
  private isActive = false;
  private systemsInitialized = false;
  private sceneBuilt = false;

  constructor(private readonly context: GameContext) {
    super();
    this.audio = new CrossingAudioEngine(context.getAudioContext);
  }

  override onInitialize(_engine: Engine): void {
    this.ensureSceneBuilt();
  }

  private ensureSystemsInitialized(): void {
    if (this.systemsInitialized) {
      return;
    }
    this.systemsInitialized = true;

    const laneMotionSystem = new LaneMotionSystem(this.world, this.state);
    const frogControlSystem = new FrogControlSystem(
      this.world,
      this.context.input,
      this.state,
      this.audio,
      this.pools,
    );
    const crossingRulesSystem = new CrossingRulesSystem(
      this.world,
      this.state,
      this.audio,
      this.context.input,
      this.particles,
      {
        onSpawnFloatingText: (x, y, text, colorHex, size) => {
          this.spawnFloatingText(x, y, text, colorHex, size);
        },
        onSpawnLadyFrog: () => {
          this.spawnLadyFrogOnRiver();
        },
        onLevelAdvance: () => {
          this.rebuildLanesForLevel(this.state.level);
        },
        onGameOver: () => {
          this.triggerGameOver();
        },
      },
      this.pools,
    );

    this.laneMotionSystem = laneMotionSystem;
    this.frogControlSystem = frogControlSystem;
    this.crossingRulesSystem = crossingRulesSystem;

    this.ecsSystems = [
      laneMotionSystem,
      frogControlSystem,
      crossingRulesSystem,
      new VfxSystem(this.world, this.state, this.particles),
    ];

    for (const system of this.ecsSystems) {
      this.world.add(system);
    }
  }

  private ensureSceneBuilt(): void {
    this.ensureSystemsInitialized();
    if (this.sceneBuilt) {
      return;
    }
    this.sceneBuilt = true;

    const backdrop = createCrossingBackdropEntity(this.state);
    this.add(backdrop);
    this.particles.attachToScene(this);
    this.pools.warm();

    this.frog = createFrogEntity();
    this.add(this.frog);

    this.hud = new HoppersHud(this, {
      onResume: () => {
        this.context.uiSounds?.playConfirm();
        this.setPaused(false);
      },
      onRestart: () => {
        this.context.uiSounds?.playConfirm();
        this.resetMatch();
        this.syncAudioPlayback();
      },
      onReturnToLauncher: () => {
        this.context.returnToLauncher();
      },
      onHoverPauseButton: (idx) => {
        if (
          this.state.isPaused &&
          !this.state.isGameOver &&
          this.hud &&
          (idx === 0 || idx === 1) &&
          idx !== this.hud.getPauseFocusIndex()
        ) {
          this.hud.setPauseFocus(idx);
          this.context.uiSounds?.playMove();
        }
      },
      onHoverGameOverButton: (idx) => {
        if (
          this.state.isGameOver &&
          this.hud &&
          (idx === 0 || idx === 1) &&
          idx !== this.hud.getGameOverFocusIndex()
        ) {
          this.hud.setGameOverFocus(idx);
          this.context.uiSounds?.playMove();
        }
      },
    });
  }

  override onActivate(): void {
    this.isActive = true;
    this.ensureSceneBuilt();
    this.resetMatch();

    this.context.debug?.register(
      createHoppersDebugHandle({
        state: this.state,
        getFrog: () => this.frog,
        getLaneActors: () => this.pools.activeLaneActors,
        setSimFrozen: (frozen) => {
          this.setSimFrozen(frozen);
        },
        setDebugPanelPaused: (paused) => {
          this.setDebugPanelPaused(paused);
        },
        stepSimulationFrame: (dtMs) => {
          this.stepSimulationFrame(dtMs);
        },
        setLevel: (level) => {
          this.setLevel(level);
        },
        fillNextBay: () => this.fillNextEmptyBay(),
        spawnDebugFly: () => this.spawnBayBonus("fly"),
        spawnDebugBayCroc: () => this.spawnBayBonus("croc"),
        spawnDebugLadyFrog: () => this.spawnLadyFrogOnRiver(),
        spawnDebugFloatingText: (x, y, text, colorHex) => {
          this.spawnFloatingText(x, y, text, colorHex);
        },
        setPaused: (paused) => {
          this.setPaused(paused);
        },
        triggerGameOver: () => {
          this.triggerGameOver();
        },
        restartMatch: () => {
          this.resetMatch();
          this.syncAudioPlayback();
        },
      }),
    );

    this.syncAudioPlayback();
  }

  override onDeactivate(): void {
    this.isActive = false;
    this.sceneBuilt = false;
    this.audio.dispose();
    this.context.debug?.unregister("hoppers-crossing");
    this.hud?.dispose();
    this.hud = null;
    this.frog = null;
    detachNonLabelGraphics(this.world.entityManager.entities);
    this.clear(false);
    this.pools.clear();
    this.particles.clear();
    this.clearSystemScratch();
    flushSceneQueries(this);
    clearCrossingGraphicsCache();
    clearCrossingBackdropCache();
    FontCache.clearCache();
    clearCachedUiFonts();
    this.state.isGodMode = false;
    this.state.isDebugPanelPaused = false;
    this.state.persistRecords();
    this.camera.clearAllStrategies();
    this.camera.pos.setTo(CROSSING_WIDTH / 2, CROSSING_HEIGHT / 2);
    this.setCanvasCursor("default");
  }

  override onPreUpdate(): void {
    const input = this.context.input;

    if (this.state.isDebugPanelPaused) {
      return;
    }

    if (this.state.isGameOver) {
      this.handleGameOverInput();
      return;
    }

    if (input.justPressed("pause")) {
      if (this.state.isPaused) {
        this.context.uiSounds?.playBack();
      }
      this.setPaused(!this.state.isPaused);
      return;
    }

    if (this.state.isPaused) {
      this.handlePauseInput();
      return;
    }
  }

  override onPostUpdate(): void {
    if (this.state.shouldUpdateSim()) {
      this.applyCameraShake();
    } else {
      this.camera.pos.setTo(CROSSING_WIDTH / 2, CROSSING_HEIGHT / 2);
    }

    this.hud?.sync(this.state);
  }

  private clearSystemScratch(): void {
    this.laneMotionSystem?.clearScratch();
    this.frogControlSystem?.clearScratch();
    this.crossingRulesSystem?.clearScratch();
  }

  private resetMatch(): void {
    const wasDebugPaused = this.state.isDebugPanelPaused;
    this.pools.releaseAllFloatingTexts();
    this.particles.clear();
    this.clearSystemScratch();
    this.audio.resetSequence();
    this.state.reset();
    this.state.isDebugPanelPaused = wasDebugPaused;
    this.rebuildLanesForLevel(1);
    this.resetFrogToStart();

    this.state.pauseResumeGuardFrames = 2;
    this.hud?.releasePauseCards();
    this.hud?.resetPointers();
    this.hud?.setPauseFocus(0);
    this.hud?.setGameOverFocus(0);
    this.hud?.sync(this.state);
    this.camera.pos.setTo(CROSSING_WIDTH / 2, CROSSING_HEIGHT / 2);
    this.syncCanvasCursor();
    this.syncAudioPlayback();
  }

  private resetFrogToStart(): void {
    if (!this.frog) return;
    resetFrogEntityToStart(this.frog, this.frog.get(FrogComponent), true);
  }

  private rebuildLanesForLevel(level: number): void {
    this.pools.detachAllLaneGraphics();
    clearLevelScaledGraphicsCache();

    const highwaySpeedMul = getLevelSpeedMultiplier(level);
    const riverSpeedMul = getRiverSpeedMultiplier(level);
    const logScale = getLogLengthScale(level);
    const predatorsActive = hasRiverPredators(level);

    // 1. Spawn the 5 Highway traffic lanes (Rows 7..11)
    for (let laneIdx = 0; laneIdx < HIGHWAY_LANES.length; laneIdx += 1) {
      const spec = HIGHWAY_LANES[laneIdx];
      if (!spec) continue;
      const count = spec.baseCount + (level >= 3 && spec.vehicleKind === "racecar" ? 1 : 0);
      const wrapSpan = BOARD_WIDTH + spec.width + 140;
      const spacing = wrapSpan / count;
      const speedPx = spec.baseSpeedPx * highwaySpeedMul;
      const laneOffset = ((laneIdx * 73) % 140) + 30;

      for (let i = 0; i < count; i += 1) {
        const x = BOARD_LEFT_X + ((laneOffset + i * spacing) % wrapSpan) - spec.width * 0.5;
        this.pools.acquireLaneActor(x, {
          category: "vehicle",
          row: spec.row,
          direction: spec.direction,
          speedPx,
          width: spec.width,
          height: spec.height,
          wrapSpan,
          vehicleKind: spec.vehicleKind,
        });
      }
    }

    // 2. Spawn the 5 River platform lanes (Rows 1..5)
    let row3HostLog: Actor | null = null;
    let row3AltLog: Actor | null = null;

    for (let laneIdx = 0; laneIdx < RIVER_LANES.length; laneIdx += 1) {
      const spec = RIVER_LANES[laneIdx];
      if (!spec) continue;

      const isTurtleLane = spec.platformKind === "turtles_2" || spec.platformKind === "turtles_3";
      const objWidth = isTurtleLane ? spec.width : Math.round(spec.width * logScale);
      const wrapSpan = BOARD_WIDTH + objWidth + 120;
      const spacing = wrapSpan / spec.count;
      const speedPx = spec.baseSpeedPx * riverSpeedMul;
      const divingGroups = getDivingGroupCount(spec.baseDivingCount, spec.count, level);
      const laneOffset = spec.row === 3 ? 210 : ((laneIdx * 91) % 150) + 40;

      for (let i = 0; i < spec.count; i += 1) {
        const x = BOARD_LEFT_X + ((laneOffset + i * spacing) % wrapSpan) - objWidth * 0.5;
        // On Level 2+, replace one medium log in Row 1 with a swimming Crocodile predator
        const isCroc = predatorsActive && spec.row === 1 && i === 1;
        const category = isCroc ? "croc" : isTurtleLane ? "turtle" : "log";
        const canDive = isTurtleLane && i < divingGroups;
        const diveCycleSec = Math.max(4.0, 5.6 - (level - 1) * 0.28);

        const actor = this.pools.acquireLaneActor(x, {
          category,
          row: spec.row,
          direction: spec.direction,
          speedPx,
          width: objWidth,
          height: spec.height,
          wrapSpan,
          platformKind: isCroc ? "croc" : spec.platformKind,
          canDive,
          divePhaseSec: canDive ? i * 1.9 + 0.8 : 0,
          diveCycleSec,
        });

        if (spec.row === 3 && category === "log") {
          if (!row3HostLog) {
            row3HostLog = actor;
          } else if (!row3AltLog) {
            row3AltLog = actor;
          }
        }
      }
    }

    // 3. On Level 2+, spawn a patrolling River Snake on a long log in Row 3
    if (predatorsActive && row3HostLog) {
      const hostComp = row3HostLog.get(LaneObjectComponent);
      this.pools.acquireLaneActor(row3HostLog.pos.x, {
        category: "snake",
        row: 3,
        direction: 1,
        speedPx: hostComp.speedPx,
        width: 50,
        height: 24,
        wrapSpan: hostComp.wrapSpan,
        hostLog: row3HostLog,
        localOffsetX: -24,
        patrolSpeedPx: Math.min(92, 44 + (level - 2) * 8),
        patrolHalfRange: Math.max(36, hostComp.width * 0.5 - 30),
      });
    }

    // Spawn an escortable Lady Frog on the alternate long log in Row 3
    if (row3AltLog) {
      this.attachLadyFrogToLog(row3AltLog);
    }
  }

  private attachLadyFrogToLog(hostLog: Actor): void {
    const hostComp = hostLog.get(LaneObjectComponent);
    // Reuse existing lady frog actor if one is already active in this level
    for (const actor of this.pools.activeLaneActors) {
      if (actor.isKilled || !actor.has(LaneObjectComponent)) continue;
      const comp = actor.get(LaneObjectComponent);
      if (comp.active && comp.category === "lady_frog") {
        comp.hostLog = hostLog;
        comp.row = hostComp.row;
        comp.direction = hostComp.direction;
        comp.speedPx = hostComp.speedPx;
        comp.wrapSpan = hostComp.wrapSpan;
        comp.localOffsetX = 0;
        comp.collected = false;
        actor.pos.setTo(hostLog.pos.x, hostLog.pos.y);
        actor.graphics.isVisible = true;
        return;
      }
    }

    this.pools.acquireLaneActor(hostLog.pos.x, {
      category: "lady_frog",
      row: hostComp.row,
      direction: hostComp.direction,
      speedPx: hostComp.speedPx,
      width: 40,
      height: 40,
      wrapSpan: hostComp.wrapSpan,
      hostLog,
      localOffsetX: 0,
    });
  }

  private spawnLadyFrogOnRiver(): boolean {
    if (this.state.carryingLadyFrog) {
      return false;
    }
    let snakeHost: Actor | null = null;
    let firstRow3Log: Actor | null = null;
    let preferredLog: Actor | null = null;

    for (const actor of this.pools.activeLaneActors) {
      if (actor.isKilled || !actor.has(LaneObjectComponent)) continue;
      const comp = actor.get(LaneObjectComponent);
      if (!comp.active) continue;
      if (comp.category === "snake") {
        snakeHost = comp.hostLog;
      }
    }

    for (const actor of this.pools.activeLaneActors) {
      if (actor.isKilled || !actor.has(LaneObjectComponent)) continue;
      const comp = actor.get(LaneObjectComponent);
      if (!comp.active || comp.category !== "log" || comp.row !== 3) continue;
      firstRow3Log ??= actor;
      if (actor !== snakeHost) {
        preferredLog = actor;
        break;
      }
    }

    const chosen = preferredLog ?? firstRow3Log;
    if (!chosen) {
      return false;
    }
    this.attachLadyFrogToLog(chosen);
    return true;
  }

  private spawnBayBonus(kind: "fly" | "croc"): boolean {
    const empty = this.state.getEmptyBayIndices();
    const target = empty[0];
    if (target === undefined) {
      return false;
    }
    return this.state.setBayState(target, kind);
  }

  private fillNextEmptyBay(): boolean {
    const empty = this.state.getEmptyBayIndices();
    let target = empty[0];
    if (target === undefined) {
      target = this.state.bays.findIndex((bay) => bay !== "filled");
    }
    if (target < 0) {
      return false;
    }
    this.state.setBayState(target, "filled");
    this.state.totalBaysFilled += 1;

    if (this.state.baysFilledThisLevel >= HOME_BAY_COUNT) {
      const bayX = getHomeBayCenterX(target);
      const bayY = getRowCenterY(ROW_HOME_BAYS);
      const earnedExtraLife = this.state.addScore(SCORE_LEVEL_CLEAR);
      if (earnedExtraLife) {
        this.audio.playExtraLife();
        this.spawnFloatingText(bayX, bayY + 52, "1UP!", "#4ade80", 22);
      } else {
        this.audio.playLevelClear();
      }
      this.state.levelClearTimerSec = LEVEL_CLEAR_FREEZE_SEC;
      this.state.carryingLadyFrog = false;
      if (this.frog && !this.frog.isKilled) {
        this.frog.graphics.isVisible = false;
      }
      this.particles.spawnScoreSparkle(bayX, bayY, "#fde047");
      const clearBanner = earnedExtraLife
        ? `LEVEL ${String(this.state.level)} CLEAR! +${String(SCORE_LEVEL_CLEAR)} · 1UP!`
        : `LEVEL ${String(this.state.level)} CLEAR! +${String(SCORE_LEVEL_CLEAR)}`;
      this.state.showBanner(clearBanner, "#fde047", LEVEL_CLEAR_FREEZE_SEC);
      this.context.input.rumble?.({ durationMs: 260, weakMagnitude: 0.5, strongMagnitude: 0.35 });
    }

    this.hud?.sync(this.state);
    return true;
  }

  private setLevel(level: number): void {
    const safeLevel = Math.max(1, Math.min(4, Math.round(level)));
    this.pools.releaseAllFloatingTexts();
    this.particles.clear();
    this.state.deathTimerSec = 0;
    this.state.levelClearTimerSec = 0;
    this.state.level = safeLevel;
    if (safeLevel > this.state.bestLevel) {
      this.state.bestLevel = safeLevel;
    }
    this.state.resetBays();
    this.state.resetAttemptTimer();
    this.rebuildLanesForLevel(safeLevel);
    this.resetFrogToStart();
    const theme = getBiomeTheme(safeLevel);
    this.state.showBanner(`LEVEL ${String(safeLevel)} · ${theme.name}`, theme.accentHex, 2.5);
    this.hud?.sync(this.state);
  }

  private spawnFloatingText(
    x: number,
    y: number,
    text: string,
    colorHex = "#fde047",
    size = 20,
  ): void {
    this.pools.spawnFloatingText(x, y, text, colorHex, size);
  }

  private setPaused(paused: boolean): void {
    if (this.state.isGameOver) {
      return;
    }
    this.state.isPaused = paused;
    if (paused) {
      if (this.frog && !this.frog.isKilled) {
        this.frog.get(FrogComponent).bufferedDirection = null;
      }
      this.hud?.setPauseFocus(0);
      this.hud?.resetPointers();
      this.camera.pos.setTo(CROSSING_WIDTH / 2, CROSSING_HEIGHT / 2);
    } else {
      this.state.pauseResumeGuardFrames = 2;
      this.hud?.releasePauseCards();
    }
    this.syncCanvasCursor();
    this.syncAudioPlayback();
    this.hud?.sync(this.state);
  }

  private setSimFrozen(frozen: boolean): void {
    this.state.isSimFrozen = frozen;
    this.syncAudioPlayback();
  }

  private setDebugPanelPaused(paused: boolean): void {
    this.state.isDebugPanelPaused = paused;
    this.syncCanvasCursor();
    this.syncAudioPlayback();
  }

  private triggerGameOver(): void {
    if (this.state.isGameOver) {
      return;
    }
    this.state.isGameOver = true;
    this.state.isPaused = false;
    this.camera.pos.setTo(CROSSING_WIDTH / 2, CROSSING_HEIGHT / 2);
    this.state.persistRecords();
    this.hud?.releasePauseCards();
    this.hud?.setGameOverFocus(0);
    this.hud?.resetPointers();
    this.syncCanvasCursor();
    this.syncAudioPlayback();
    this.hud?.sync(this.state);
  }

  private handlePauseInput(): void {
    handlePauseOverlayInput(
      this.context.input,
      this.hud?.overlay ?? null,
      this.context.uiSounds,
      () => {
        this.setPaused(false);
      },
      () => {
        this.context.returnToLauncher();
      },
    );
  }

  private handleGameOverInput(): void {
    handleGameOverOverlayInput(
      this.context.input,
      this.hud?.overlay ?? null,
      this.context.uiSounds,
      () => {
        this.resetMatch();
        this.syncAudioPlayback();
      },
      () => {
        this.context.returnToLauncher();
      },
    );
  }

  private stepSimulationFrame(dtMs = 16): void {
    const prevFrozen = this.state.isSimFrozen;
    const prevDebugPaused = this.state.isDebugPanelPaused;
    this.state.isSimFrozen = false;
    this.state.isDebugPanelPaused = false;

    for (const system of this.ecsSystems) {
      system.onUpdate(dtMs);
    }

    this.state.isSimFrozen = prevFrozen;
    this.state.isDebugPanelPaused = prevDebugPaused;
    this.hud?.sync(this.state);
  }

  private applyCameraShake(): void {
    if (this.state.screenShakeSec > 0 && this.state.screenShakeMagnitude > 0) {
      const mag = this.state.screenShakeMagnitude;
      const ox = (Math.random() * 2 - 1) * mag;
      const oy = (Math.random() * 2 - 1) * mag;
      this.camera.pos.setTo(CROSSING_WIDTH / 2 + ox, CROSSING_HEIGHT / 2 + oy);
    } else {
      this.camera.pos.setTo(CROSSING_WIDTH / 2, CROSSING_HEIGHT / 2);
    }
  }

  private setCanvasCursor(cursor: "none" | "default"): void {
    const engine = this.engine as Engine | undefined;
    if (engine) {
      engine.canvas.style.cursor = cursor;
    }
  }

  private syncCanvasCursor(): void {
    const showCursor =
      this.state.isPaused || this.state.isGameOver || this.state.isDebugPanelPaused;
    this.setCanvasCursor(showCursor ? "default" : "none");
  }

  private syncAudioPlayback(): void {
    const shouldPlay = this.isActive && this.state.shouldUpdateSim();
    if (shouldPlay) {
      this.audio.start();
    } else {
      this.audio.stop();
    }
  }
}
