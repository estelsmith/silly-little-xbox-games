import { FontCache, Scene, type Engine, type SceneActivationContext } from "excalibur";
import { detachNonLabelGraphics, flushSceneQueries } from "../../shared/poolable.ts";
import type { GameContext } from "../../shared/types.ts";
import { clearCachedUiFonts } from "../../shared/ui.ts";
import { clearGungeonArtCaches, GungeonSpriteAtlas } from "./art.ts";
import { GungeonAudio, type GungeonMusicMood } from "./audio.ts";
import { createGungeonDebugHandle } from "./debugHandle.ts";
import { GungeonEntityRenderer } from "./entityRenderer.ts";
import { GungeonFxOverlay } from "./fxOverlay.ts";
import { GungeonHud } from "./hud.ts";
import { GungeonOverlays } from "./overlays.ts";
import { GungeonSimulation } from "./simulation.ts";
import { DEFAULT_GUNGEON_RECORDS, loadGungeonRecords, recordGungeonRun } from "./storage.ts";
import type {
  GamePhase,
  GungeoneerId,
  GungeonRecords,
  RoomKind,
  SimEvent,
  SimInput,
} from "./types.ts";
import { GungeonWorldRenderer } from "./worldRenderer.ts";

const LOGICAL_WIDTH = 1280;
const LOGICAL_HEIGHT = 720;
const POINTER_MOVE_THRESHOLD_PX = 1.5;
const AIM_STICK_DEADZONE = 0.05;
const GAMEPAD_RETICLE_DISTANCE = 112;
const MAX_STEP_DT_SEC = 0.05;
const CAMERA_LEAD_X = 24;
const CAMERA_LEAD_Y = 18;
const CAMERA_MAX_OFFSET_X = 36;
const CAMERA_MAX_OFFSET_Y = 24;

type AimMode = "gamepad" | "mouse";

export class EnterTheGungeonScene extends Scene {
  private readonly sim = new GungeonSimulation(1337);
  private readonly audio: GungeonAudio;
  private atlas: GungeonSpriteAtlas | null = null;
  private atlasUnsub: (() => void) | null = null;
  private worldRenderer: GungeonWorldRenderer | null = null;
  private entityRenderer: GungeonEntityRenderer | null = null;
  private fxOverlay: GungeonFxOverlay | null = null;
  private hud: GungeonHud | null = null;
  private overlays: GungeonOverlays | null = null;

  private records: GungeonRecords = DEFAULT_GUNGEON_RECORDS;
  private runOutcomeRecorded = false;
  private runStarted = false;

  private isActive = false;
  private sceneBuilt = false;
  private isSimFrozen = false;
  private isDebugPanelPaused = false;
  private gamepadModeOverride: boolean | null = null;
  private postTransitionInputGuardFrames = 0;
  private phaseBeforePause: "playing" | "boss-intro" = "playing";

  private aimMode: AimMode = "gamepad";
  private aimAngle = 0;
  private lastPointerX: number | null = null;
  private lastPointerY: number | null = null;
  private mouseAimWorldX = 0;
  private mouseAimWorldY = 0;

  private viewWidth = LOGICAL_WIDTH;
  private viewHeight = LOGICAL_HEIGHT;
  private lastEngine: Engine | null = null;

  constructor(private readonly context: GameContext) {
    super();
    this.audio = new GungeonAudio(context.getAudioContext);
  }

  override onInitialize(engine: Engine): void {
    this.ensureSceneBuilt(engine);
  }

  override onActivate(context?: SceneActivationContext<unknown>): void {
    const activeEngine = context?.engine ?? this.lastEngine ?? (this.engine as Engine | undefined);
    this.isActive = true;
    this.isSimFrozen = false;
    this.isDebugPanelPaused = false;
    this.gamepadModeOverride = null;
    this.postTransitionInputGuardFrames = 1;
    this.phaseBeforePause = "playing";
    this.aimMode = "gamepad";
    this.aimAngle = 0;
    this.lastPointerX = null;
    this.lastPointerY = null;
    this.runOutcomeRecorded = false;
    this.runStarted = false;

    if (activeEngine) {
      this.ensureSceneBuilt(activeEngine);
    }

    this.records = loadGungeonRecords();
    this.sim.resetToBreach();
    this.fxOverlay?.clear();
    this.overlays?.resetPointers();

    this.context.debug?.register(
      createGungeonDebugHandle({
        sim: this.sim,
        isSimFrozen: () => this.isSimFrozen,
        setSimFrozen: (frozen) => {
          this.isSimFrozen = frozen;
          this.syncAudioPlayback();
        },
        isDebugPanelPaused: () => this.isDebugPanelPaused,
        setDebugPanelPaused: (paused) => {
          this.isDebugPanelPaused = paused;
          if (!paused) {
            this.lastPointerX = null;
            this.lastPointerY = null;
          }
          this.syncCanvasCursor();
          this.syncAudioPlayback();
        },
        areSpritesLoaded: () => this.atlas?.isAllLoaded() ?? false,
        stepSimulationFrame: (dtMs = 16) => {
          this.stepDebugFrame(dtMs);
        },
        selectGungeoneer: (id) => {
          this.selectGungeoneer(id);
        },
        startRun: (id, seed) => {
          this.startRun(id ?? this.sim.selectedGungeoneer, seed);
        },
        resetRun: (id, seed) => {
          this.startRun(id ?? this.sim.selectedGungeoneer, seed);
        },
        setPaused: (paused) => {
          this.setPaused(paused);
        },
        togglePause: () => {
          this.togglePause();
        },
        openMap: (open = true) => {
          this.setMapOpen(open);
        },
        teleportToKind: (kind) => this.debugTeleportToKind(kind),
        teleportToRoom: (roomId) => this.debugTeleportToRoom(roomId),
        setChamber: (chamber) => {
          this.debugSetChamber(chamber);
        },
        setPlayerPos: (x, y) => {
          this.sim.debugSetPlayerPos(x, y);
          this.syncAllVisuals(0);
        },
        setAimAngle: (rad) => {
          if (!Number.isFinite(rad)) {
            return;
          }
          this.aimMode = "gamepad";
          this.aimAngle = rad;
          this.sim.player.aimAngle = rad;
          this.sim.player.facingX = Math.cos(rad) < 0 ? -1 : 1;
          this.lastPointerX = null;
          this.lastPointerY = null;
          this.syncAllVisuals(0);
        },
        giveWeapon: (gunId) => {
          this.sim.debugGiveWeapon(gunId);
          this.syncAllVisuals(0);
        },
        givePassive: (passiveId) => {
          this.sim.debugGivePassive(passiveId);
          this.syncAllVisuals(0);
        },
        spawnEnemy: (kind, x, y) => {
          this.sim.debugSpawnEnemy(kind, x, y);
          this.syncAllVisuals(0);
        },
        spawnBoss: () => {
          this.sim.debugSpawnBoss();
          this.syncAllVisuals(0);
        },
        triggerBlank: () => {
          const events = this.sim.debugTriggerBlank();
          this.dispatchSimEvents(events);
          this.syncAllVisuals(0);
        },
        flipNearestTable: () => {
          const events = this.sim.debugFlipNearestTable();
          this.dispatchSimEvents(events);
          this.syncAllVisuals(0);
        },
        clearRoom: () => {
          this.sim.debugClearRoom();
          this.syncAllVisuals(0);
        },
        clearBullets: () => {
          this.sim.debugClearBullets();
          this.syncAllVisuals(0);
        },
        triggerGameOver: (killedBy) => {
          this.sim.debugTriggerGameOver(killedBy);
          this.onEnterTerminalPhase(false);
          this.syncAllVisuals(0);
        },
        triggerVictory: () => {
          this.sim.debugTriggerVictory();
          this.onEnterTerminalPhase(true);
          this.syncAllVisuals(0);
        },
        setGamepadMode: (enabled) => {
          this.gamepadModeOverride = enabled;
          this.syncAllVisuals(0);
        },
        syncVisualsNow: () => {
          this.syncAllVisuals(0);
        },
      }),
    );

    this.syncCanvasCursor();
    this.syncAudioPlayback();
    this.syncAllVisuals(0);
  }

  override onDeactivate(): void {
    this.isActive = false;
    this.sceneBuilt = false;

    if (this.runStarted && !this.runOutcomeRecorded && (this.sim.score > 0 || this.sim.kills > 0)) {
      this.persistRunOutcome(this.sim.phase === "victory");
    }

    this.atlasUnsub?.();
    this.atlasUnsub = null;

    this.audio.dispose();
    this.context.debug?.unregister("enter-the-gungeon");

    this.overlays?.dispose();
    this.overlays = null;
    this.hud?.dispose();
    this.hud = null;
    this.fxOverlay?.dispose();
    this.fxOverlay = null;
    this.entityRenderer?.dispose();
    this.entityRenderer = null;
    this.worldRenderer?.dispose();
    this.worldRenderer = null;
    this.atlas?.dispose();
    this.atlas = null;

    detachNonLabelGraphics(this.world.entityManager.entities);
    this.clear(false);
    flushSceneQueries(this);
    clearGungeonArtCaches();
    FontCache.clearCache();
    clearCachedUiFonts();

    this.sim.godMode = false;
    this.isSimFrozen = false;
    this.isDebugPanelPaused = false;
    this.gamepadModeOverride = null;
    this.postTransitionInputGuardFrames = 0;
    this.aimMode = "gamepad";
    this.aimAngle = 0;
    this.lastPointerX = null;
    this.lastPointerY = null;
    this.runOutcomeRecorded = false;
    this.runStarted = false;

    this.camera.clearAllStrategies();
    this.camera.pos.setTo(LOGICAL_WIDTH / 2, LOGICAL_HEIGHT / 2);
    this.setCanvasCursor("default");
  }

  override onPreUpdate(engine: Engine, deltaMs: number): void {
    if (!this.isActive) {
      return;
    }
    this.lastEngine = engine;
    if (!this.sceneBuilt) {
      this.ensureSceneBuilt(engine);
    }

    const input = this.context.input;
    const snapshot = input.getSnapshot();

    if (
      snapshot.justPressed.confirm ||
      snapshot.justPressed.triggerRight ||
      snapshot.justPressed.triggerLeft ||
      snapshot.justPressed.actionSecondary ||
      snapshot.justPressed.actionTertiary
    ) {
      this.audio.unlock();
    }

    if (this.isDebugPanelPaused) {
      this.syncCanvasCursor();
      this.syncAudioPlayback();
      this.syncAllVisuals(0);
      return;
    }

    const phase = this.sim.phase;
    if (
      phase === "select" ||
      phase === "map" ||
      phase === "paused" ||
      phase === "gameover" ||
      phase === "victory"
    ) {
      this.overlays?.handleInput(this.sim, input, this.context.uiSounds);
      this.syncCanvasCursor();
      this.syncAudioPlayback();
      this.syncAllVisuals(0);
      return;
    }

    // Playing or Boss Intro
    if (snapshot.justPressed.pause) {
      this.context.uiSounds?.playMove();
      this.setPaused(true);
      return;
    }

    if (phase === "playing" && (snapshot.justPressed.dpadUp || snapshot.justPressed.dpadDown)) {
      this.context.uiSounds?.playMove();
      this.setMapOpen(true);
      return;
    }

    const guarded = this.postTransitionInputGuardFrames > 0;
    if (guarded) {
      this.postTransitionInputGuardFrames -= 1;
    }

    this.updateAimFromInputs(engine, snapshot.aimX, snapshot.aimY);

    const dtSec = Number.isFinite(deltaMs)
      ? Math.min(Math.max(deltaMs / 1000, 0), MAX_STEP_DT_SEC)
      : 0;
    if (!this.isSimFrozen) {
      const simInput = this.buildSimInput(snapshot, guarded);
      const prevPhase: GamePhase = this.sim.phase;
      const events = this.sim.step(dtSec, simInput);
      this.dispatchSimEvents(events);
      this.handlePhaseTransitionAfterStep(prevPhase);
    }

    this.syncCanvasCursor();
    this.syncAudioPlayback();
    this.syncAllVisuals(this.isSimFrozen ? 0 : dtSec);
  }

  private ensureSceneBuilt(engine: Engine): void {
    this.lastEngine = engine;
    if (engine.drawWidth > 0) {
      this.viewWidth = engine.drawWidth;
    }
    if (engine.drawHeight > 0) {
      this.viewHeight = engine.drawHeight;
    }
    if (this.sceneBuilt) {
      return;
    }
    this.sceneBuilt = true;

    const atlas = new GungeonSpriteAtlas();
    this.atlas = atlas;

    this.worldRenderer = new GungeonWorldRenderer(this);
    this.entityRenderer = new GungeonEntityRenderer(this, atlas);
    this.fxOverlay = new GungeonFxOverlay(this);
    this.hud = new GungeonHud(this, atlas, this.viewWidth, this.viewHeight);
    this.overlays = new GungeonOverlays(this, atlas, this.viewWidth, this.viewHeight, {
      onSelectGungeoneer: (id) => {
        this.selectGungeoneer(id);
      },
      onStartRun: (id) => {
        this.audio.unlock();
        this.startRun(id);
      },
      onResume: () => {
        this.setPaused(false);
      },
      onRestart: () => {
        this.audio.unlock();
        this.startRun(this.sim.selectedGungeoneer);
      },
      onReturnToLauncher: () => {
        this.context.returnToLauncher();
      },
      onTeleportRoom: (roomId) => {
        if (this.sim.teleportToRoom(roomId)) {
          this.sim.phase = "playing";
          this.postTransitionInputGuardFrames = 1;
          this.lastPointerX = null;
          this.lastPointerY = null;
          this.overlays?.resetPointers();
          this.fxOverlay?.clear();
          this.syncCanvasCursor();
          this.syncAudioPlayback();
          this.syncAllVisuals(0);
        }
      },
      onCloseMap: () => {
        this.setMapOpen(false);
      },
    });

    this.atlasUnsub = atlas.onAnyLoaded(() => {
      if (!this.sceneBuilt || this.atlas !== atlas) {
        return;
      }
      this.entityRenderer?.forceRefreshSprites();
      this.hud?.forceRefreshSprites();
      this.overlays?.forceRefreshSprites();
    });
    void atlas.ensureLoaded().catch(() => {});
  }

  private selectGungeoneer(id: GungeoneerId): void {
    this.sim.selectedGungeoneer = id;
    this.syncAllVisuals(0);
  }

  private startRun(gungeoneerId: GungeoneerId, seed?: number): void {
    this.sim.startRun(gungeoneerId, seed);
    this.runStarted = true;
    this.runOutcomeRecorded = false;
    this.postTransitionInputGuardFrames = 1;
    this.phaseBeforePause = "playing";
    this.aimAngle = this.sim.player.aimAngle;
    this.lastPointerX = null;
    this.lastPointerY = null;
    this.fxOverlay?.clear();
    this.overlays?.resetPointers();
    this.syncCanvasCursor();
    this.syncAudioPlayback();
    this.syncAllVisuals(0);
  }

  private setPaused(paused: boolean): void {
    if (paused) {
      if (this.sim.phase !== "playing" && this.sim.phase !== "boss-intro") {
        return;
      }
      this.phaseBeforePause = this.sim.phase;
      this.sim.phase = "paused";
      this.overlays?.setPauseFocus(0);
      this.overlays?.resetPointers();
    } else {
      if (this.sim.phase !== "paused") {
        return;
      }
      this.sim.phase = this.phaseBeforePause;
      this.postTransitionInputGuardFrames = 1;
      this.lastPointerX = null;
      this.lastPointerY = null;
      this.overlays?.resetPointers();
    }
    this.syncCanvasCursor();
    this.syncAudioPlayback();
    this.syncAllVisuals(0);
  }

  private togglePause(): void {
    if (this.sim.phase === "paused") {
      this.setPaused(false);
    } else if (this.sim.phase === "playing" || this.sim.phase === "boss-intro") {
      this.setPaused(true);
    }
  }

  private setMapOpen(open: boolean): void {
    if (open) {
      if (this.sim.phase !== "playing") {
        return;
      }
      this.sim.phase = "map";
      this.overlays?.resetPointers();
    } else {
      if (this.sim.phase !== "map") {
        return;
      }
      this.sim.phase = "playing";
      this.postTransitionInputGuardFrames = 1;
      this.lastPointerX = null;
      this.lastPointerY = null;
      this.overlays?.resetPointers();
    }
    this.syncCanvasCursor();
    this.syncAudioPlayback();
    this.syncAllVisuals(0);
  }

  private debugTeleportToKind(kind: RoomKind): boolean {
    if (this.sim.phase === "select") {
      this.sim.startRun(this.sim.selectedGungeoneer, 1337);
      this.runStarted = true;
      this.runOutcomeRecorded = false;
    }
    const ok = this.sim.debugTeleportToKind(kind);
    if (ok) {
      this.fxOverlay?.clear();
      this.overlays?.resetPointers();
      this.syncCanvasCursor();
      this.syncAudioPlayback();
      this.syncAllVisuals(0);
    }
    return ok;
  }

  private debugTeleportToRoom(roomId: number): boolean {
    if (this.sim.phase === "select") {
      this.sim.startRun(this.sim.selectedGungeoneer, 1337);
      this.runStarted = true;
      this.runOutcomeRecorded = false;
    }
    const target = this.sim.floor.rooms.find((room) => room.id === roomId);
    if (!target) {
      return false;
    }
    target.visited = true;
    target.cleared = true;
    const current = this.sim.getCurrentRoom();
    current.locked = false;
    const ok = this.sim.teleportToRoom(roomId);
    if (ok) {
      this.sim.phase = "playing";
      this.fxOverlay?.clear();
      this.overlays?.resetPointers();
      this.syncCanvasCursor();
      this.syncAudioPlayback();
      this.syncAllVisuals(0);
    }
    return ok;
  }

  private debugSetChamber(chamber: 1 | 2 | 3): void {
    if (this.sim.phase === "select") {
      this.sim.startRun(this.sim.selectedGungeoneer, 1337);
      this.runStarted = true;
      this.runOutcomeRecorded = false;
    }
    this.sim.debugSetChamber(chamber);
    this.fxOverlay?.clear();
    this.overlays?.resetPointers();
    this.syncCanvasCursor();
    this.syncAudioPlayback();
    this.syncAllVisuals(0);
  }

  private stepDebugFrame(dtMs: number): void {
    const dtSec = Number.isFinite(dtMs) ? Math.min(Math.max(dtMs / 1000, 0), MAX_STEP_DT_SEC) : 0;
    const prevPhase: GamePhase = this.sim.phase;
    const idleInput: SimInput = {
      moveX: 0,
      moveY: 0,
      aimAngle: this.aimAngle,
      fireHeld: false,
      dodgeJustPressed: false,
      interactJustPressed: false,
      reloadJustPressed: false,
      blankJustPressed: false,
      swapWeaponDelta: 0,
    };
    const events = this.sim.step(dtSec, idleInput);
    this.dispatchSimEvents(events);
    this.handlePhaseTransitionAfterStep(prevPhase);
    this.syncAllVisuals(dtSec);
  }

  private updateAimFromInputs(engine: Engine, aimX: number, aimY: number): void {
    const pointerWorldPos = engine.input.pointers.primary.lastWorldPos as {
      readonly x: number;
      readonly y: number;
    } | null;
    const hasFiniteWorldPos =
      pointerWorldPos !== null &&
      Number.isFinite(pointerWorldPos.x) &&
      Number.isFinite(pointerWorldPos.y);
    const rawScreenPos = engine.input.pointers.primary.lastScreenPos as
      { readonly x: number; readonly y: number } | null | undefined;
    const pointerScreenPos = rawScreenPos ?? pointerWorldPos;
    if (
      pointerScreenPos !== null &&
      Number.isFinite(pointerScreenPos.x) &&
      Number.isFinite(pointerScreenPos.y)
    ) {
      if (this.lastPointerX !== null && this.lastPointerY !== null) {
        const dist = Math.hypot(
          pointerScreenPos.x - this.lastPointerX,
          pointerScreenPos.y - this.lastPointerY,
        );
        if (dist > POINTER_MOVE_THRESHOLD_PX && hasFiniteWorldPos) {
          this.aimMode = "mouse";
          this.mouseAimWorldX = pointerWorldPos.x;
          this.mouseAimWorldY = pointerWorldPos.y;
        }
      }
      this.lastPointerX = pointerScreenPos.x;
      this.lastPointerY = pointerScreenPos.y;
    }

    const safeAimX = Number.isFinite(aimX) ? aimX : 0;
    const safeAimY = Number.isFinite(aimY) ? aimY : 0;
    const stickMag = Math.hypot(safeAimX, safeAimY);
    if (stickMag > AIM_STICK_DEADZONE) {
      this.aimMode = "gamepad";
      this.aimAngle = Math.atan2(safeAimY, safeAimX);
    } else if (this.aimMode === "mouse" && hasFiniteWorldPos) {
      this.mouseAimWorldX = pointerWorldPos.x;
      this.mouseAimWorldY = pointerWorldPos.y;
      const dx = pointerWorldPos.x - this.sim.player.x;
      const dy = pointerWorldPos.y - this.sim.player.y;
      if (Number.isFinite(dx) && Number.isFinite(dy) && dx * dx + dy * dy > 1) {
        this.aimAngle = Math.atan2(dy, dx);
      }
    }
  }

  private buildSimInput(
    snapshot: ReturnType<GameContext["input"]["getSnapshot"]>,
    guarded: boolean,
  ): SimInput {
    // Exclude D-Pad from digital movement fallback so Xbox D-Pad weapon-swap / map inputs never twitch movement
    const digitalX =
      (snapshot.held.right && !snapshot.held.dpadRight ? 1 : 0) -
      (snapshot.held.left && !snapshot.held.dpadLeft ? 1 : 0);
    const digitalY =
      (snapshot.held.down && !snapshot.held.dpadDown ? 1 : 0) -
      (snapshot.held.up && !snapshot.held.dpadUp ? 1 : 0);
    const rawMoveX = Number.isFinite(snapshot.moveX) ? snapshot.moveX : 0;
    const rawMoveY = Number.isFinite(snapshot.moveY) ? snapshot.moveY : 0;
    const moveX = Math.abs(rawMoveX) > 0.01 ? rawMoveX : digitalX;
    const moveY = Math.abs(rawMoveY) > 0.01 ? rawMoveY : digitalY;

    let swapWeaponDelta: -1 | 0 | 1 = 0;
    if (!guarded) {
      if (snapshot.justPressed.bumperRight || snapshot.justPressed.dpadRight) {
        swapWeaponDelta = 1;
      } else if (snapshot.justPressed.bumperLeft || snapshot.justPressed.dpadLeft) {
        swapWeaponDelta = -1;
      }
    }

    return {
      moveX,
      moveY,
      aimAngle: this.aimAngle,
      fireHeld: !guarded && snapshot.held.triggerRight,
      dodgeJustPressed:
        !guarded &&
        (snapshot.justPressed.triggerLeft ||
          (snapshot.justPressed.cancel && !snapshot.justPressed.pause)),
      interactJustPressed: !guarded && snapshot.justPressed.confirm,
      reloadJustPressed: !guarded && snapshot.justPressed.actionSecondary,
      blankJustPressed: !guarded && snapshot.justPressed.actionTertiary,
      swapWeaponDelta,
    };
  }

  private dispatchSimEvents(events: readonly SimEvent[]): void {
    if (events.length === 0) {
      return;
    }
    this.audio.playEvents(events);
    this.fxOverlay?.processEvents(events);
    this.triggerRumbleForEvents(events);
  }

  private triggerRumbleForEvents(events: readonly SimEvent[]): void {
    if (!this.context.input.rumble) {
      return;
    }

    for (const ev of events) {
      switch (ev.type) {
        case "gun-fire": {
          const heavy = ev.shake >= 4;
          this.context.input.rumble({
            durationMs: heavy ? 90 : 48,
            weakMagnitude: Math.min(0.6, 0.14 + ev.shake * 0.06),
            strongMagnitude: heavy ? 0.35 : 0.08,
          });
          break;
        }
        case "blank-blast":
          this.context.input.rumble({ durationMs: 220, strongMagnitude: 0.8, weakMagnitude: 0.6 });
          break;
        case "player-hit":
          this.context.input.rumble({ durationMs: 180, strongMagnitude: 0.75, weakMagnitude: 0.5 });
          break;
        case "explosion":
          this.context.input.rumble({
            durationMs: 140,
            strongMagnitude: 0.65,
            weakMagnitude: 0.45,
          });
          break;
        case "enemy-kill":
          if (ev.isBoss) {
            this.context.input.rumble({
              durationMs: 280,
              strongMagnitude: 0.9,
              weakMagnitude: 0.7,
            });
          }
          break;
        case "table-flip":
          this.context.input.rumble({ durationMs: 65, strongMagnitude: 0.2, weakMagnitude: 0.32 });
          break;
        default:
          break;
      }
    }
  }

  private handlePhaseTransitionAfterStep(prevPhase: GamePhase): void {
    const nextPhase = this.sim.phase;
    if (prevPhase === nextPhase) {
      return;
    }
    if (nextPhase === "gameover") {
      this.onEnterTerminalPhase(false);
    } else if (nextPhase === "victory") {
      this.onEnterTerminalPhase(true);
    }
  }

  private onEnterTerminalPhase(won: boolean): void {
    this.persistRunOutcome(won);
    this.overlays?.resetPointers();
    this.syncCanvasCursor();
    this.syncAudioPlayback();
  }

  private persistRunOutcome(won: boolean): void {
    if (this.runOutcomeRecorded) {
      return;
    }
    this.runOutcomeRecorded = true;
    this.records = recordGungeonRun({
      score: this.sim.score,
      chamber: this.sim.floor.chamber,
      kills: this.sim.kills,
      won,
      masterRounds: this.sim.masterRounds,
    });
  }

  private syncAllVisuals(dtSec: number): void {
    const gamepadConnected = this.getEffectiveGamepadConnected();
    this.updateCamera();
    this.worldRenderer?.sync(this.sim);
    this.entityRenderer?.sync(this.sim);

    const showReticle = this.sim.phase === "playing" && !this.isDebugPanelPaused;
    const usingGamepadReticle = this.aimMode === "gamepad";
    const reticleX = usingGamepadReticle
      ? this.sim.player.x + Math.cos(this.aimAngle) * GAMEPAD_RETICLE_DISTANCE
      : this.mouseAimWorldX;
    const reticleY = usingGamepadReticle
      ? this.sim.player.y + Math.sin(this.aimAngle) * GAMEPAD_RETICLE_DISTANCE
      : this.mouseAimWorldY;

    this.fxOverlay?.setAimState(reticleX, reticleY, usingGamepadReticle, showReticle);
    this.fxOverlay?.sync(this.sim, dtSec, gamepadConnected);

    this.hud?.setVisible(this.sim.phase !== "select");
    this.hud?.sync(this.sim, gamepadConnected);
    this.overlays?.sync(this.sim, this.records, gamepadConnected);
  }

  private updateCamera(): void {
    const room = this.sim.getCurrentRoom();
    const centerX = room.width * 0.5;
    const centerY = room.height * 0.5;

    let targetX = centerX;
    let targetY = centerY;

    if (this.sim.phase === "playing" || this.sim.phase === "boss-intro") {
      const rawLeadX =
        Math.cos(this.aimAngle) * CAMERA_LEAD_X + (this.sim.player.x - centerX) * 0.08;
      const rawLeadY =
        Math.sin(this.aimAngle) * CAMERA_LEAD_Y + (this.sim.player.y - centerY) * 0.08;
      targetX += Math.max(-CAMERA_MAX_OFFSET_X, Math.min(CAMERA_MAX_OFFSET_X, rawLeadX));
      targetY += Math.max(-CAMERA_MAX_OFFSET_Y, Math.min(CAMERA_MAX_OFFSET_Y, rawLeadY));

      if (this.sim.screenShake > 0.1 && !this.isSimFrozen && !this.isDebugPanelPaused) {
        const mag = Math.min(14, this.sim.screenShake);
        targetX += (Math.random() * 2 - 1) * mag;
        targetY += (Math.random() * 2 - 1) * mag;
      }
    }

    this.camera.pos.setTo(targetX, targetY);
  }

  private getEffectiveGamepadConnected(): boolean {
    if (this.gamepadModeOverride !== null) {
      return this.gamepadModeOverride;
    }
    return this.context.input.getSnapshot().gamepadConnected;
  }

  private syncAudioPlayback(): void {
    const phase = this.sim.phase;
    const shouldPlay =
      this.isActive &&
      !this.isDebugPanelPaused &&
      !this.isSimFrozen &&
      (phase === "playing" || phase === "boss-intro");

    if (shouldPlay) {
      const room = this.sim.getCurrentRoom();
      let bossAlive = false;
      const enemies = this.sim.enemies;
      for (let i = 0; i < enemies.length; i += 1) {
        const enemy = enemies[i];
        if (enemy && enemy.alive && enemy.isBoss) {
          bossAlive = true;
          break;
        }
      }
      const mood: GungeonMusicMood =
        room.kind === "boss" && (phase === "boss-intro" || bossAlive)
          ? "boss"
          : room.kind === "shop"
            ? "shop"
            : "dungeon";
      this.audio.setMood(mood);
      this.audio.startMusic();
    } else {
      this.audio.stopMusic();
    }
  }

  private syncCanvasCursor(): void {
    const showCursor =
      this.isDebugPanelPaused ||
      this.sim.phase === "select" ||
      this.sim.phase === "map" ||
      this.sim.phase === "paused" ||
      this.sim.phase === "gameover" ||
      this.sim.phase === "victory";
    this.setCanvasCursor(showCursor ? "default" : "none");
  }

  private setCanvasCursor(cursor: "none" | "default"): void {
    const engine = this.lastEngine ?? (this.engine as Engine | undefined);
    if (engine) {
      engine.canvas.style.cursor = cursor;
    }
  }
}
