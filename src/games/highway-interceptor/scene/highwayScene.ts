import { Actor, FontCache, Scene, type Engine, type System } from "excalibur";
import type { GameContext } from "../../../shared/types.ts";
import { HighwayAudioEngine } from "../audio/highwayAudio.ts";
import type { RoadHazardKind } from "../components/hazardComponent.ts";
import {
  detachNonLabelGraphics,
  flushSceneQueries,
  freezeActors,
  isLiveActor,
  optimizeStaticActor,
  unfreezeActors,
  type SavedMotion,
} from "../../../shared/poolable.ts";
import {
  handleGameOverOverlayInput,
  handlePauseOverlayInput,
} from "../../../shared/pauseOverlay.ts";
import { clearCachedUiFonts } from "../../../shared/ui.ts";
import { VehicleComponent } from "../components/vehicleComponent.ts";
import {
  CRUISE_SPEED_MPH,
  HIGHWAY_HEIGHT,
  HIGHWAY_WIDTH,
  LANE_CENTERS,
  PLAYER_BASE_Y,
  PLAYER_MASS,
  PLAYER_MAX_HP,
  getLaneCenter,
  type ActiveGadgetKind,
  type CivilianArchetype,
  type EnemyArchetype,
} from "../config.ts";
import { createHighwayVignetteEntity } from "../entities/damageVignetteEntity.ts";
import {
  clearHighwayBackdropCache,
  createHighwayBackdropEntity,
} from "../entities/highwayBackdropEntity.ts";
import { createPlayerVehicleEntity } from "../entities/vehicleEntity.ts";
import { clearVehicleGraphicsCache, getPlayerVehicleGraphic } from "../entities/vehicleGraphics.ts";
import { clearVfxGraphicsCache } from "../entities/vfxEntity.ts";
import { HighwayMatchState } from "../state/matchState.ts";
import { HighwayCollisionSystem } from "../systems/highwayCollisionSystem.ts";
import { LifetimeSystem } from "../systems/lifetimeSystem.ts";
import { PlayerDriveSystem } from "../systems/playerDriveSystem.ts";
import { TrafficSpawnSystem } from "../systems/trafficSpawnSystem.ts";
import { VehicleAiSystem } from "../systems/vehicleAiSystem.ts";
import { createHighwayDebugHandle } from "./debugHandle.ts";
import { HighwayEntityPools } from "./entityPools.ts";
import { HighwayHud } from "./hud.ts";

function nearestLaneIndex(x: number): number {
  let best = 0;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < LANE_CENTERS.length; i += 1) {
    const cx = LANE_CENTERS[i] ?? 0;
    const d = Math.abs(x - cx);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

export class HighwayInterceptorScene extends Scene {
  private readonly state = new HighwayMatchState();
  private readonly audio: HighwayAudioEngine;
  private readonly pools: HighwayEntityPools;
  private hud: HighwayHud | null = null;
  private player: Actor | null = null;
  private driveSystem: PlayerDriveSystem | null = null;
  private spawnSystem: TrafficSpawnSystem | null = null;
  private aiSystem: VehicleAiSystem | null = null;
  private collisionSystem: HighwayCollisionSystem | null = null;
  private ecsSystems: System[] = [];
  private readonly frozenMotion = new Map<Actor, SavedMotion>();
  private isMotionFrozen = false;
  private isActive = false;
  private systemsInitialized = false;
  private sceneBuilt = false;

  constructor(private readonly context: GameContext) {
    super();
    this.audio = new HighwayAudioEngine(context.getAudioContext);
    this.pools = new HighwayEntityPools(this);
  }

  override onInitialize(_engine: Engine): void {
    this.ensureSceneBuilt();
  }

  private ensureSystemsInitialized(): void {
    if (this.systemsInitialized) {
      return;
    }
    this.systemsInitialized = true;

    this.driveSystem = new PlayerDriveSystem(
      this.world,
      this.context.input,
      this.state,
      this.audio,
      this.pools,
    );
    this.spawnSystem = new TrafficSpawnSystem(this.world, this.state, this.audio, this.pools);
    this.aiSystem = new VehicleAiSystem(
      this.world,
      this.state,
      this.audio,
      this.pools,
      this.context.input,
    );
    this.collisionSystem = new HighwayCollisionSystem(
      this.world,
      this.state,
      this.audio,
      this.context.input,
      this.pools,
      () => {
        this.triggerGameOver();
      },
    );

    this.ecsSystems = [
      this.driveSystem,
      this.spawnSystem,
      this.aiSystem,
      this.collisionSystem,
      new LifetimeSystem(this.world, this.state, this.pools),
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

    this.add(createHighwayBackdropEntity(this.state));
    this.add(createHighwayVignetteEntity(this.state));
    this.pools.attachAndWarm();

    this.player = createPlayerVehicleEntity();
    optimizeStaticActor(this.player, { staticMotion: true, forceOnScreen: true });
    this.add(this.player);

    this.hud = new HighwayHud(this, {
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
      createHighwayDebugHandle({
        state: this.state,
        getPlayer: () => this.player,
        getActors: () => this.actors,
        setSimFrozen: (frozen) => {
          this.setSimFrozen(frozen);
        },
        setDebugPanelPaused: (paused) => {
          this.setDebugPanelPaused(paused);
        },
        stepSimulationFrame: (dtMs) => {
          this.stepSimulationFrame(dtMs);
        },
        spawnDebugEnemy: (archetype, x, y) => this.spawnDebugEnemy(archetype, x, y),
        spawnDebugCivilian: (archetype, x, y) => this.spawnDebugCivilian(archetype, x, y),
        spawnDebugWeaponsVan: (gadget, x, y) => this.spawnDebugWeaponsVan(gadget, x, y),
        spawnDebugHazard: (kind, x, y) => this.spawnDebugHazard(kind, x, y),
        fireDebugGuns: () => {
          if (this.player) {
            this.driveSystem?.fireMachineGuns(this.player.pos.x, this.player.pos.y);
            this.syncMotionFreeze(true);
          }
        },
        deployDebugGadget: () => {
          if (!this.player) return false;
          const deployed =
            this.driveSystem?.deployActiveGadget(this.player.pos.x, this.player.pos.y) ?? false;
          if (deployed) {
            this.syncMotionFreeze(true);
          }
          return deployed;
        },
        clearTraffic: () => {
          this.clearTraffic();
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
    this.context.debug?.unregister("highway-interceptor");
    this.unfreezeSimulationMotion();
    this.frozenMotion.clear();
    this.driveSystem?.reset();
    this.spawnSystem?.reset();
    this.aiSystem?.clearScratch();
    this.collisionSystem?.clearScratch();
    this.hud?.dispose();
    this.hud = null;
    this.player = null;
    detachNonLabelGraphics(this.world.entityManager.entities);
    this.clear(false);
    this.pools.clear();
    flushSceneQueries(this);
    clearHighwayBackdropCache();
    clearVehicleGraphicsCache();
    clearVfxGraphicsCache();
    FontCache.clearCache();
    clearCachedUiFonts();
    this.state.isGodMode = false;
    this.state.isDebugPanelPaused = false;
    this.state.persistRecords();
    this.camera.clearAllStrategies();
    this.camera.pos.setTo(HIGHWAY_WIDTH / 2, HIGHWAY_HEIGHT / 2);
    this.setCanvasCursor("default");
  }

  override onPreUpdate(): void {
    const input = this.context.input;

    // Debug panel pause freezes gameplay without showing the player Pause overlay
    if (this.state.isDebugPanelPaused) {
      this.syncMotionFreeze();
      this.hud?.sync(this.state);
      return;
    }

    if (this.state.isGameOver) {
      this.handleGameOverInput();
      this.syncMotionFreeze();
      this.hud?.sync(this.state);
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
      this.camera.pos.setTo(HIGHWAY_WIDTH / 2, HIGHWAY_HEIGHT / 2);
      this.handlePauseInput();
      this.syncMotionFreeze();
      this.hud?.sync(this.state);
      return;
    }

    this.syncMotionFreeze();
    if (this.state.shouldUpdateSim()) {
      this.applyCameraShake();
    } else {
      this.camera.pos.setTo(HIGHWAY_WIDTH / 2, HIGHWAY_HEIGHT / 2);
    }
    this.hud?.sync(this.state);
  }

  private resetMatch(): void {
    const wasDebugPaused = this.state.isDebugPanelPaused;
    this.unfreezeSimulationMotion();
    this.pools.releaseAll();
    this.audio.resetSequence();
    this.state.reset();
    this.state.isDebugPanelPaused = wasDebugPaused;
    this.driveSystem?.reset();
    this.spawnSystem?.reset();
    this.aiSystem?.clearScratch();
    this.collisionSystem?.clearScratch();

    if (this.player) {
      const startX = getLaneCenter(1);
      this.player.pos.setTo(startX, PLAYER_BASE_Y);
      this.player.vel.setTo(0, 0);
      this.player.rotation = 0;
      this.player.angularVelocity = 0;
      this.player.graphics.opacity = 1;
      this.player.graphics.isVisible = true;
      const defaultGraphic = getPlayerVehicleGraphic(false, false);
      if (this.player.graphics.current !== defaultGraphic) {
        this.player.graphics.use(defaultGraphic);
      }
      const v = this.player.get(VehicleComponent);
      v.reconfigure({
        kind: "player",
        laneIndex: 1,
        speedMph: CRUISE_SPEED_MPH,
        width: v.width,
        height: v.height,
        hp: PLAYER_MAX_HP,
        maxHp: PLAYER_MAX_HP,
        mass: PLAYER_MASS,
      });
    }

    this.state.pauseResumeGuardFrames = 2;
    this.hud?.releasePauseCards();
    this.hud?.resetPointers();
    this.hud?.setPauseFocus(0);
    this.hud?.setGameOverFocus(0);
    this.hud?.sync(this.state);
    this.camera.pos.setTo(HIGHWAY_WIDTH / 2, HIGHWAY_HEIGHT / 2);
    this.syncMotionFreeze();
    this.syncCanvasCursor();
  }

  private setPaused(paused: boolean): void {
    if (this.state.isGameOver) {
      return;
    }
    this.state.isPaused = paused;
    if (paused) {
      this.hud?.setPauseFocus(0);
      this.hud?.resetPointers();
      this.camera.pos.setTo(HIGHWAY_WIDTH / 2, HIGHWAY_HEIGHT / 2);
    } else {
      this.state.pauseResumeGuardFrames = 2;
      this.hud?.releasePauseCards();
    }
    this.syncMotionFreeze();
    this.syncCanvasCursor();
    this.syncAudioPlayback();
    this.hud?.sync(this.state);
  }

  private setSimFrozen(frozen: boolean): void {
    this.state.isSimFrozen = frozen;
    this.syncMotionFreeze();
    this.syncAudioPlayback();
  }

  private setDebugPanelPaused(paused: boolean): void {
    this.state.isDebugPanelPaused = paused;
    this.syncMotionFreeze();
    this.syncCanvasCursor();
    this.syncAudioPlayback();
  }

  private triggerGameOver(): void {
    if (this.state.isGameOver) {
      return;
    }
    this.state.isGameOver = true;
    this.state.isPaused = false;
    this.state.isDocking = false;
    this.camera.pos.setTo(HIGHWAY_WIDTH / 2, HIGHWAY_HEIGHT / 2);
    this.state.persistRecords();
    this.hud?.releasePauseCards();
    this.hud?.setGameOverFocus(0);
    this.hud?.resetPointers();
    this.syncMotionFreeze();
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
    if (this.state.isPaused || this.state.isGameOver) {
      return;
    }
    const prevFrozen = this.state.isSimFrozen;
    const prevDebugPaused = this.state.isDebugPanelPaused;
    this.state.isSimFrozen = false;
    this.state.isDebugPanelPaused = false;
    this.unfreezeSimulationMotion();

    for (const system of this.ecsSystems) {
      system.onUpdate(dtMs);
    }
    // Advance projectile velocities during deterministic stepFrame
    const dtSec = dtMs / 1000;
    for (const entity of this.world.entityManager.entities) {
      if (!(entity instanceof Actor) || !isLiveActor(entity)) continue;
      if (entity.vel.x !== 0 || entity.vel.y !== 0) {
        entity.pos.x += entity.vel.x * dtSec;
        entity.pos.y += entity.vel.y * dtSec;
      }
    }

    this.state.isSimFrozen = prevFrozen;
    this.state.isDebugPanelPaused = prevDebugPaused;
    this.syncMotionFreeze(true);
    this.hud?.sync(this.state);
  }

  private spawnDebugEnemy(archetype: EnemyArchetype, x?: number, y?: number): Actor {
    const spawnX = x ?? getLaneCenter(2);
    const spawnY = y ?? 220;
    return this.pools.spawnEnemy(archetype, spawnX, spawnY, nearestLaneIndex(spawnX));
  }

  private spawnDebugCivilian(archetype: CivilianArchetype, x?: number, y?: number): Actor {
    const spawnX = x ?? getLaneCenter(0);
    const spawnY = y ?? 260;
    return this.pools.spawnCivilian(archetype, spawnX, spawnY, nearestLaneIndex(spawnX));
  }

  private spawnDebugWeaponsVan(gadget?: ActiveGadgetKind, x?: number, y?: number): Actor {
    const spawnX = x ?? getLaneCenter(2);
    const spawnY = y ?? 250;
    const chosen = gadget ?? this.state.pickNextVanGadget();
    this.spawnSystem?.cancelPendingVan();
    this.pools.releaseActiveWeaponsVans();
    this.state.vanActive = true;
    this.state.vanApproachTimerSec = 0;
    return this.pools.spawnWeaponsVan(spawnX, spawnY, nearestLaneIndex(spawnX), chosen);
  }

  private spawnDebugHazard(kind: RoadHazardKind, x?: number, y?: number): Actor {
    const spawnX = x ?? getLaneCenter(1);
    const spawnY = y ?? 340;
    return this.pools.spawnHazard({ kind, x: spawnX, y: spawnY });
  }

  private clearTraffic(): void {
    this.pools.releaseTrafficAndHazards();
    for (const actor of this.frozenMotion.keys()) {
      if (!isLiveActor(actor)) {
        this.frozenMotion.delete(actor);
      }
    }
    this.spawnSystem?.cancelPendingVan();
    this.state.vanActive = false;
    this.state.vanApproachTimerSec = 0;
    this.state.isDocking = false;
    this.state.dockingTimerSec = 0;
    if (this.player) {
      this.player.graphics.opacity = 1;
    }
  }

  private syncMotionFreeze(force = false): void {
    const shouldFreeze = !this.state.shouldUpdateSim();
    if (shouldFreeze) {
      if (!this.isMotionFrozen || force) {
        this.isMotionFrozen = true;
        freezeActors(this.world.entityManager.entities, this.frozenMotion);
      }
    } else if (this.isMotionFrozen) {
      this.unfreezeSimulationMotion();
    }
  }

  private unfreezeSimulationMotion(): void {
    if (!this.isMotionFrozen) {
      return;
    }
    this.isMotionFrozen = false;
    unfreezeActors(this.frozenMotion);
  }

  private applyCameraShake(): void {
    if (this.state.screenShakeSec > 0 && this.state.screenShakeMagnitude > 0) {
      const mag = this.state.screenShakeMagnitude;
      const ox = (Math.random() * 2 - 1) * mag;
      const oy = (Math.random() * 2 - 1) * mag;
      this.camera.pos.setTo(HIGHWAY_WIDTH / 2 + ox, HIGHWAY_HEIGHT / 2 + oy);
    } else {
      this.camera.pos.setTo(HIGHWAY_WIDTH / 2, HIGHWAY_HEIGHT / 2);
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
