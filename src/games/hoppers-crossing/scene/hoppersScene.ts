import { Actor, Scene, type Engine, type System } from "excalibur";
import type { GameContext } from "../../../shared/types.ts";
import { CrossingAudioEngine } from "../audio/crossingAudio.ts";
import { FrogComponent } from "../components/frogComponent.ts";
import { LaneObjectComponent } from "../components/laneObjectComponent.ts";
import { VfxComponent } from "../components/vfxComponent.ts";
import {
  BOARD_LEFT_X,
  BOARD_WIDTH,
  CROSSING_HEIGHT,
  CROSSING_WIDTH,
  HIGHWAY_LANES,
  MAX_FLOATING_TEXTS,
  RIVER_LANES,
  ROW_START,
  START_COL,
  getBiomeTheme,
  getColCenterX,
  getDivingGroupCount,
  getLevelSpeedMultiplier,
  getLogLengthScale,
  getRiverSpeedMultiplier,
  getRowCenterY,
  hasRiverPredators,
} from "../config.ts";
import {
  createCrossingBackdropEntity,
  createCrossingFrameMaskEntity,
} from "../entities/crossingBackdropEntity.ts";
import { getFrogGraphic } from "../entities/crossingGraphics.ts";
import { createFloatingTextEntity } from "../entities/floatingTextEntity.ts";
import { createFrogEntity } from "../entities/frogEntity.ts";
import { createLaneObjectEntity } from "../entities/laneObjectEntity.ts";
import { CrossingParticleBatch } from "../entities/particleBatchEntity.ts";
import { HoppersMatchState } from "../state/matchState.ts";
import { CrossingRulesSystem } from "../systems/crossingRulesSystem.ts";
import { FrogControlSystem } from "../systems/frogControlSystem.ts";
import { LaneMotionSystem } from "../systems/laneMotionSystem.ts";
import { VfxSystem } from "../systems/vfxSystem.ts";
import { createHoppersDebugHandle } from "./debugHandle.ts";
import { HoppersHud } from "./hud.ts";

export class HoppersCrossingScene extends Scene {
  private readonly state = new HoppersMatchState();
  private readonly audio: CrossingAudioEngine;
  private readonly particles = new CrossingParticleBatch();
  private hud: HoppersHud | null = null;
  private frog: Actor | null = null;
  private readonly laneActors: Actor[] = [];
  private frogControlSystem: FrogControlSystem | null = null;
  private ecsSystems: System[] = [];
  private isActive = false;
  private initialized = false;

  constructor(private readonly context: GameContext) {
    super();
    this.audio = new CrossingAudioEngine(context.getAudioContext);
  }

  override onInitialize(_engine: Engine): void {
    if (this.initialized) {
      return;
    }
    this.initialized = true;

    this.frogControlSystem = new FrogControlSystem(
      this.world,
      this.context.input,
      this.state,
      this.audio,
      {
        onExtraLife: () => {
          this.particles.spawnScoreSparkle(
            this.frog?.pos.x ?? CROSSING_WIDTH / 2,
            this.frog?.pos.y ?? CROSSING_HEIGHT / 2,
            "#4ade80",
          );
        },
        onSpawnFloatingText: (x, y, text, colorHex, size) => {
          this.spawnFloatingText(x, y, text, colorHex, size);
        },
      },
    );

    this.ecsSystems = [
      new LaneMotionSystem(this.world, this.state),
      this.frogControlSystem,
      new CrossingRulesSystem(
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
      ),
      new VfxSystem(this.world, this.state, this.particles),
    ];

    for (const system of this.ecsSystems) {
      this.world.add(system);
    }

    this.add(createCrossingBackdropEntity(this.state));
    this.add(createCrossingFrameMaskEntity(this.state));
    this.particles.attachToScene(this);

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
    this.resetMatch();

    this.context.debug?.register(
      createHoppersDebugHandle({
        state: this.state,
        getFrog: () => this.frog,
        getLaneActors: () => this.laneActors,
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
    this.audio.dispose();
    this.context.debug?.unregister("hoppers-crossing");
    this.clearLaneActors();
    this.clearFloatingTexts();
    this.particles.clear();
    this.state.isGodMode = false;
    this.state.persistRecords();
    this.camera.pos.setTo(CROSSING_WIDTH / 2, CROSSING_HEIGHT / 2);
    this.setCanvasCursor("default");
  }

  override onPreUpdate(): void {
    const input = this.context.input;

    if (this.state.isDebugPanelPaused) {
      this.hud?.sync(this.state);
      return;
    }

    if (this.state.isGameOver) {
      this.handleGameOverInput();
      this.hud?.sync(this.state);
      return;
    }

    if (input.justPressed("pause")) {
      if (this.state.isPaused) {
        this.context.uiSounds?.playBack();
      }
      this.setPaused(!this.state.isPaused);
      this.hud?.sync(this.state);
      return;
    }

    if (this.state.isPaused) {
      this.camera.pos.setTo(CROSSING_WIDTH / 2, CROSSING_HEIGHT / 2);
      this.handlePauseInput();
      this.hud?.sync(this.state);
      return;
    }

    if (this.state.shouldUpdateSim()) {
      this.applyCameraShake();
    } else {
      this.camera.pos.setTo(CROSSING_WIDTH / 2, CROSSING_HEIGHT / 2);
    }

    this.hud?.sync(this.state);
  }

  private resetMatch(): void {
    this.clearFloatingTexts();
    this.particles.clear();
    this.state.reset();
    this.frogControlSystem?.reset();
    this.rebuildLanesForLevel(1);
    this.resetFrogToStart();

    this.state.pauseResumeGuardFrames = 2;
    this.hud?.resetPointers();
    this.hud?.setPauseFocus(0);
    this.hud?.setGameOverFocus(0);
    this.hud?.sync(this.state);
    this.camera.pos.setTo(CROSSING_WIDTH / 2, CROSSING_HEIGHT / 2);
    this.syncCanvasCursor();
  }

  private resetFrogToStart(): void {
    if (!this.frog) return;
    const startX = getColCenterX(START_COL);
    const startY = getRowCenterY(ROW_START);
    this.frog.pos.setTo(startX, startY);
    this.frog.scale.setTo(1, 1);
    this.frog.rotation = 0;
    this.frog.graphics.isVisible = true;
    this.frog.graphics.use(getFrogGraphic(false, false));
    this.frog.get(FrogComponent).resetToStart(startX, startY);
  }

  private rebuildLanesForLevel(level: number): void {
    this.clearLaneActors();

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
        const actor = createLaneObjectEntity(x, {
          category: "vehicle",
          row: spec.row,
          direction: spec.direction,
          speedPx,
          width: spec.width,
          height: spec.height,
          wrapSpan,
          vehicleKind: spec.vehicleKind,
        });
        this.laneActors.push(actor);
        this.add(actor);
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

        const actor = createLaneObjectEntity(x, {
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
        this.laneActors.push(actor);
        this.add(actor);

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
      const snake = createLaneObjectEntity(row3HostLog.pos.x, {
        category: "snake",
        row: 3,
        direction: 1,
        speedPx: hostComp.speedPx,
        width: 50,
        height: 24,
        wrapSpan: hostComp.wrapSpan,
        hostLog: row3HostLog,
        localOffsetX: -24,
        patrolSpeedPx: 44 + (level - 2) * 8,
        patrolHalfRange: Math.max(36, hostComp.width * 0.5 - 30),
      });
      this.laneActors.push(snake);
      this.add(snake);
    }

    // Spawn an escortable Lady Frog on the alternate long log in Row 3
    if (row3AltLog) {
      this.attachLadyFrogToLog(row3AltLog);
    }
  }

  private attachLadyFrogToLog(hostLog: Actor): void {
    // Reuse existing lady frog actor if one is already present
    for (const actor of this.laneActors) {
      if (actor.isKilled || !actor.has(LaneObjectComponent)) continue;
      const comp = actor.get(LaneObjectComponent);
      if (comp.category === "lady_frog") {
        comp.hostLog = hostLog;
        comp.localOffsetX = 0;
        comp.collected = false;
        actor.pos.setTo(hostLog.pos.x, hostLog.pos.y);
        actor.graphics.isVisible = true;
        return;
      }
    }

    const hostComp = hostLog.get(LaneObjectComponent);
    const lady = createLaneObjectEntity(hostLog.pos.x, {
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
    this.laneActors.push(lady);
    this.add(lady);
  }

  private spawnLadyFrogOnRiver(): boolean {
    if (this.state.carryingLadyFrog) {
      return false;
    }
    const row3Logs = this.laneActors.filter(
      (a) =>
        !a.isKilled &&
        a.has(LaneObjectComponent) &&
        a.get(LaneObjectComponent).category === "log" &&
        a.get(LaneObjectComponent).row === 3,
    );
    // Prefer a log that does NOT have a snake patrolling on it
    const snakeHost = this.laneActors
      .find(
        (a) =>
          !a.isKilled &&
          a.has(LaneObjectComponent) &&
          a.get(LaneObjectComponent).category === "snake",
      )
      ?.get(LaneObjectComponent).hostLog;
    const preferred = row3Logs.find((log) => log !== snakeHost) ?? row3Logs[0];
    if (!preferred) {
      return false;
    }
    this.attachLadyFrogToLog(preferred);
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
    const target = empty[0];
    if (target === undefined) {
      return false;
    }
    this.state.setBayState(target, "filled");
    this.state.totalBaysFilled += 1;
    this.hud?.sync(this.state);
    return true;
  }

  private setLevel(level: number): void {
    const safeLevel = Math.max(1, Math.min(4, Math.round(level)));
    this.clearFloatingTexts();
    this.particles.clear();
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

  private clearLaneActors(): void {
    for (const actor of this.laneActors) {
      if (!actor.isKilled) {
        actor.kill();
      }
    }
    this.laneActors.length = 0;
  }

  private clearFloatingTexts(): void {
    for (const actor of this.actors) {
      if (!actor.isKilled && actor.has(VfxComponent)) {
        actor.kill();
      }
    }
  }

  private spawnFloatingText(
    x: number,
    y: number,
    text: string,
    colorHex = "#fde047",
    size = 20,
  ): void {
    // Cap active floating text actors so bursts stay clean
    let liveCount = 0;
    let oldest: Actor | null = null;
    for (const actor of this.actors) {
      if (!actor.isKilled && actor.has(VfxComponent)) {
        liveCount += 1;
        oldest ??= actor;
      }
    }
    if (liveCount >= MAX_FLOATING_TEXTS && oldest) {
      oldest.kill();
    }
    this.add(createFloatingTextEntity(x, y, text, colorHex, size));
  }

  private setPaused(paused: boolean): void {
    if (this.state.isGameOver) {
      return;
    }
    this.state.isPaused = paused;
    if (paused) {
      this.hud?.setPauseFocus(0);
      this.hud?.resetPointers();
      this.camera.pos.setTo(CROSSING_WIDTH / 2, CROSSING_HEIGHT / 2);
    } else {
      this.state.pauseResumeGuardFrames = 2;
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
    this.hud?.setGameOverFocus(0);
    this.hud?.resetPointers();
    this.syncCanvasCursor();
    this.syncAudioPlayback();
    this.hud?.sync(this.state);
  }

  private handlePauseInput(): void {
    const input = this.context.input;
    const hud = this.hud;
    if (!hud) return;

    if (input.justPressed("left") || input.justPressed("right")) {
      hud.setPauseFocus(hud.getPauseFocusIndex() === 0 ? 1 : 0);
      this.context.uiSounds?.playMove();
    } else if (input.justPressed("cancel")) {
      this.context.uiSounds?.playBack();
      this.setPaused(false);
    } else if (input.justPressed("confirm")) {
      if (hud.getPauseFocusIndex() === 0) {
        this.context.uiSounds?.playConfirm();
        this.setPaused(false);
      } else {
        this.context.returnToLauncher();
      }
    }
  }

  private handleGameOverInput(): void {
    const input = this.context.input;
    const hud = this.hud;
    if (!hud) return;

    if (input.justPressed("left") || input.justPressed("right")) {
      hud.setGameOverFocus(hud.getGameOverFocusIndex() === 0 ? 1 : 0);
      this.context.uiSounds?.playMove();
    } else if (input.justPressed("cancel") || input.justPressed("pause")) {
      this.context.returnToLauncher();
    } else if (input.justPressed("confirm")) {
      if (hud.getGameOverFocusIndex() === 0) {
        this.context.uiSounds?.playConfirm();
        this.resetMatch();
        this.syncAudioPlayback();
      } else {
        this.context.returnToLauncher();
      }
    }
  }

  private stepSimulationFrame(dtMs = 16): void {
    const prevFrozen = this.state.isSimFrozen;
    const prevDebugPaused = this.state.isDebugPanelPaused;
    this.state.isSimFrozen = false;
    this.state.isDebugPanelPaused = false;

    for (const system of this.ecsSystems) {
      system.onUpdate(dtMs);
    }
    const dtSec = dtMs / 1000;
    for (const actor of this.actors) {
      if (actor.isKilled || !actor.has(VfxComponent)) continue;
      actor.pos.x += actor.vel.x * dtSec;
      actor.pos.y += actor.vel.y * dtSec;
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
