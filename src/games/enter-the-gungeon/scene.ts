import { FontCache, Scene, type Engine, type SceneActivationContext } from "excalibur";
import type { RumbleOptions } from "../../shared/input.ts";
import { detachNonLabelGraphics, flushSceneQueries } from "../../shared/poolable.ts";
import type { GameContext } from "../../shared/types.ts";
import { clearCachedUiFonts } from "../../shared/ui.ts";
import { clearGungeonArtCaches, GungeonSpriteAtlas } from "./art.ts";
import { GungeonAudio, type GungeonMusicMood } from "./audio.ts";
import { createGungeonDebugHandle, type GungeonTelemetrySnapshot } from "./debugHandle.ts";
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
  InteractPrompt,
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

const CAMERA_ZOOM_STANDARD = 0.96;
const CAMERA_ZOOM_BOSS = 0.86;
const CAMERA_ZOOM_LERP_RATE = 8;
const CAMERA_LEAD_X = 16;
const CAMERA_LEAD_Y = 12;
const CAMERA_MAX_OFFSET_X = 18;
const CAMERA_MAX_OFFSET_Y = 14;
const CAMERA_BOSS_MAX_OFFSET_X = 12;
const CAMERA_BOSS_MAX_OFFSET_Y = 10;
const CAMERA_BOSS_BIAS_Y = 30;

// Hoisted static rumble presets (zero per-event object allocation)
const RUMBLE_BLANK_BLAST: RumbleOptions = {
  durationMs: 220,
  strongMagnitude: 0.8,
  weakMagnitude: 0.6,
};
const RUMBLE_ACTIVE_ITEM: RumbleOptions = {
  durationMs: 85,
  strongMagnitude: 0.3,
  weakMagnitude: 0.4,
};
const RUMBLE_PLAYER_HIT: RumbleOptions = {
  durationMs: 180,
  strongMagnitude: 0.75,
  weakMagnitude: 0.5,
};
const RUMBLE_PLAYER_ARMOR_BREAK: RumbleOptions = {
  durationMs: 230,
  strongMagnitude: 0.85,
  weakMagnitude: 0.65,
};
const RUMBLE_EXPLOSION: RumbleOptions = {
  durationMs: 140,
  strongMagnitude: 0.65,
  weakMagnitude: 0.45,
};
const RUMBLE_BOSS_KILL: RumbleOptions = {
  durationMs: 280,
  strongMagnitude: 0.9,
  weakMagnitude: 0.7,
};
const RUMBLE_TABLE_FLIP: RumbleOptions = {
  durationMs: 65,
  strongMagnitude: 0.2,
  weakMagnitude: 0.32,
};
const RUMBLE_SECRET_SYNERGY: RumbleOptions = {
  durationMs: 120,
  strongMagnitude: 0.35,
  weakMagnitude: 0.55,
};

interface MutableSimInput {
  moveX: number;
  moveY: number;
  aimAngle: number;
  fireHeld: boolean;
  fireJustPressed: boolean;
  dodgeJustPressed: boolean;
  interactJustPressed: boolean;
  reloadJustPressed: boolean;
  blankJustPressed: boolean;
  activeItemJustPressed: boolean;
  swapWeaponDelta: -1 | 0 | 1;
}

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

  private cameraZoom = CAMERA_ZOOM_STANDARD;
  private lastCameraRoomId = -1;

  private viewWidth = LOGICAL_WIDTH;
  private viewHeight = LOGICAL_HEIGHT;
  private lastEngine: Engine | null = null;
  private lastCursor: "none" | "default" | null = null;

  private atlasRefreshDirty = false;
  private atlasMicrotaskQueued = false;

  private audioSyncInitialized = false;
  private lastAudioFrozen = false;
  private lastAudioPhase: GamePhase | null = null;
  private lastAudioRoomId = -1;
  private lastAudioRoomKind: RoomKind | null = null;
  private lastAudioRoomLocked = false;
  private lastAudioBossAlive = false;

  private readonly scratchSimInput: MutableSimInput = {
    moveX: 0,
    moveY: 0,
    aimAngle: 0,
    fireHeld: false,
    fireJustPressed: false,
    dodgeJustPressed: false,
    interactJustPressed: false,
    reloadJustPressed: false,
    blankJustPressed: false,
    activeItemJustPressed: false,
    swapWeaponDelta: 0,
  };

  private readonly idleDebugInput: MutableSimInput = {
    moveX: 0,
    moveY: 0,
    aimAngle: 0,
    fireHeld: false,
    fireJustPressed: false,
    dodgeJustPressed: false,
    interactJustPressed: false,
    reloadJustPressed: false,
    blankJustPressed: false,
    activeItemJustPressed: false,
    swapWeaponDelta: 0,
  };

  private readonly scratchGunRumble: {
    durationMs: number;
    weakMagnitude: number;
    strongMagnitude: number;
  } = {
    durationMs: 48,
    weakMagnitude: 0.2,
    strongMagnitude: 0.08,
  };

  private readonly frameEvents: SimEvent[] = [];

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
    this.cameraZoom = CAMERA_ZOOM_STANDARD;
    this.lastCameraRoomId = -1;
    this.runOutcomeRecorded = false;
    this.runStarted = false;
    this.lastCursor = null;
    this.atlasRefreshDirty = false;
    this.atlasMicrotaskQueued = false;
    this.audioSyncInitialized = false;
    this.frameEvents.length = 0;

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
          this.syncAllVisuals(0);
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
        giveActiveItem: (itemId) => {
          this.sim.debugGiveActiveItem(itemId);
          this.syncAllVisuals(0);
        },
        useActiveItem: () => {
          const events = this.sim.debugUseActiveItem();
          this.dispatchSimEvents(events);
          this.syncAllVisuals(0);
        },
        spawnEnemy: (kind, x, y) => {
          this.sim.debugSpawnEnemy(kind, x, y);
          this.syncAllVisuals(0);
        },
        spawnBoss: () => {
          this.sim.debugSpawnBoss();
          this.syncAudioPlayback();
          this.syncAllVisuals(0);
        },
        triggerBossIntro: (bossKind) => {
          const events = this.sim.debugTriggerBossIntro(bossKind);
          this.dispatchSimEvents(events);
          this.syncCanvasCursor();
          this.syncAudioPlayback();
          this.syncAllVisuals(0);
        },
        spawnBreakable: (kind, x, y) => {
          this.sim.debugSpawnBreakable(kind, x, y);
          this.syncAllVisuals(0);
        },
        spawnHazard: (kind, x, y, radius) => {
          this.sim.debugSpawnHazard(kind, x, y, radius);
          this.syncAllVisuals(0);
        },
        triggerBelloStrike: () => {
          const events = this.sim.debugTriggerBelloStrike();
          this.dispatchSimEvents(events);
          this.syncAllVisuals(0);
        },
        setSavedHearts: (halfHearts) => {
          this.sim.debugSetSavedHearts(halfHearts);
          this.syncAllVisuals(0);
        },
        openSecretWall: () => {
          const events = this.sim.debugOpenSecretWall();
          this.dispatchSimEvents(events);
          this.syncAllVisuals(0);
        },
        getTelemetry: () => this.collectTelemetry(),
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
          this.syncAudioPlayback();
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
          this.flushAtlasRefreshIfDirty(false);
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
    this.cameraZoom = CAMERA_ZOOM_STANDARD;
    this.lastCameraRoomId = -1;
    this.runOutcomeRecorded = false;
    this.runStarted = false;
    this.lastCursor = null;
    this.atlasRefreshDirty = false;
    this.atlasMicrotaskQueued = false;
    this.audioSyncInitialized = false;
    this.frameEvents.length = 0;

    this.atlasRefreshDirty = false;
    this.atlasMicrotaskQueued = false;
    this.audioSyncInitialized = false;
    this.frameEvents.length = 0;
    this.camera.clearAllStrategies();
    this.camera.zoom = 1;
    this.camera.pos.setTo(LOGICAL_WIDTH / 2, LOGICAL_HEIGHT / 2);
    this.setCanvasCursor("default");
    this.lastCursor = null;
    this.lastEngine = null;
  }

  override onPreUpdate(engine: Engine, deltaMs: number): void {
    if (!this.isActive) {
      return;
    }
    this.lastEngine = engine;
    if (!this.sceneBuilt) {
      this.ensureSceneBuilt(engine);
    }

    const atlasFlushed = this.flushAtlasRefreshIfDirty(false);

    const input = this.context.input;
    const snapshot = input.getSnapshot();

    if (
      snapshot.justPressed.confirm ||
      snapshot.justPressed.triggerRight ||
      snapshot.justPressed.triggerLeft ||
      snapshot.justPressed.actionSecondary ||
      snapshot.justPressed.actionTertiary ||
      snapshot.justPressed.dpadLeft ||
      snapshot.justPressed.stickLeft
    ) {
      this.audio.unlock();
    }

    if (this.isDebugPanelPaused) {
      this.syncCanvasCursor();
      this.syncAudioPlayback();
      if (atlasFlushed) {
        this.syncAllVisuals(0);
      }
      return;
    }

    const guarded = this.postTransitionInputGuardFrames > 0;
    if (guarded) {
      this.postTransitionInputGuardFrames -= 1;
    }

    const phase = this.sim.phase;
    if (
      phase === "select" ||
      phase === "map" ||
      phase === "paused" ||
      phase === "gameover" ||
      phase === "victory"
    ) {
      if (!guarded) {
        this.overlays?.handleInput(this.sim, input, this.context.uiSounds);
      }
      this.syncCanvasCursor();
      this.syncAudioPlayback();
      if (atlasFlushed) {
        this.syncAllVisuals(0);
      } else {
        const postPhase = this.sim.phase;
        if (
          postPhase === "select" ||
          postPhase === "map" ||
          postPhase === "paused" ||
          postPhase === "gameover" ||
          postPhase === "victory"
        ) {
          this.overlays?.sync(this.sim, this.records, this.getEffectiveGamepadConnected());
        }
      }
      return;
    }

    // Playing (during boss-intro, Esc/Start skips cleanly via buildSimInput instead of pausing over the Title Card)
    if (!guarded && phase === "playing" && snapshot.justPressed.pause) {
      this.context.uiSounds?.playMove();
      this.setPaused(true);
      return;
    }

    if (!guarded && phase === "playing") {
      if (snapshot.justPressed.dpadUp) {
        this.context.uiSounds?.playMove();
        this.setMapOpen(true);
        return;
      }
      if (snapshot.justPressed.dpadDown) {
        const liveActives = this.countLiveActiveItems();
        if (liveActives > 1 && this.sim.cycleActiveItem()) {
          this.context.uiSounds?.playMove();
          this.syncAllVisuals(0);
          return;
        }
        this.context.uiSounds?.playMove();
        this.setMapOpen(true);
        return;
      }
    }

    this.updateAimFromInputs(engine, snapshot.aimX, snapshot.aimY);

    const dtSec = Number.isFinite(deltaMs)
      ? Math.min(Math.max(deltaMs / 1000, 0), MAX_STEP_DT_SEC)
      : 0;
    if (!this.isSimFrozen) {
      const simInput = this.buildSimInput(snapshot, guarded);
      const prevPhase: GamePhase = this.sim.phase;
      const events = this.sim.stepInto(dtSec, simInput, this.frameEvents);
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
      if (!this.isActive || !this.sceneBuilt || this.atlas !== atlas) {
        return;
      }
      this.atlasRefreshDirty = true;
      if (atlas.isAllLoaded() && !this.atlasMicrotaskQueued) {
        this.atlasMicrotaskQueued = true;
        queueMicrotask(() => {
          this.atlasMicrotaskQueued = false;
          if (!this.isActive || !this.sceneBuilt || this.atlas !== atlas) {
            return;
          }
          this.flushAtlasRefreshIfDirty(true);
        });
      }
    });
    void atlas.ensureLoaded().catch(() => {});
  }

  private flushAtlasRefreshIfDirty(syncVisuals: boolean): boolean {
    if (!this.atlasRefreshDirty) {
      return false;
    }
    this.atlasRefreshDirty = false;
    if (this.atlas?.isAllLoaded()) {
      this.atlas.clearFallbackCache();
    }
    this.entityRenderer?.forceRefreshSprites();
    this.hud?.forceRefreshSprites();
    this.overlays?.forceRefreshSprites();
    if (syncVisuals) {
      this.syncAllVisuals(0);
    }
    return true;
  }

  private countLiveActiveItems(): number {
    let count = 0;
    for (const slot of this.sim.player.activeItems) {
      if (!slot.consumed) {
        count += 1;
      }
    }
    return count;
  }

  private collectTelemetry(): GungeonTelemetrySnapshot {
    return {
      activeActors: this.actors.length,
      decalsCount: this.sim.getCurrentRoom().decals.length,
      summonSigilCount: this.sim.summonSigils.length,
      roomRedraws: this.worldRenderer?.redrawCount ?? 0,
      audioLoadedClips: this.audio.loadedClipCount,
      audioTotalClips: this.audio.totalClipCount,
    };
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
    this.lastCameraRoomId = -1;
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
    this.lastCameraRoomId = -1;
    this.fxOverlay?.clear();
    this.overlays?.resetPointers();
    this.syncCanvasCursor();
    this.syncAudioPlayback();
    this.syncAllVisuals(0);
  }

  private stepDebugFrame(dtMs: number): void {
    const dtSec = Number.isFinite(dtMs) ? Math.min(Math.max(dtMs / 1000, 0), MAX_STEP_DT_SEC) : 0;
    const prevPhase: GamePhase = this.sim.phase;
    this.idleDebugInput.aimAngle = this.aimAngle;
    const events = this.sim.stepInto(dtSec, this.idleDebugInput, this.frameEvents);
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
    // Exclude D-Pad from digital movement fallback so Xbox D-Pad weapon-swap / active / map inputs never twitch movement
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
      } else if (snapshot.justPressed.bumperLeft) {
        swapWeaponDelta = -1;
      }
    }

    const skipBossIntro =
      this.sim.phase === "boss-intro" &&
      (snapshot.justPressed.confirm || snapshot.justPressed.cancel || snapshot.justPressed.pause);

    const out = this.scratchSimInput;
    out.moveX = moveX;
    out.moveY = moveY;
    out.aimAngle = this.aimAngle;
    out.fireHeld = !guarded && snapshot.held.triggerRight;
    out.fireJustPressed = !guarded && snapshot.justPressed.triggerRight;
    out.dodgeJustPressed =
      !guarded &&
      (snapshot.justPressed.triggerLeft ||
        (snapshot.justPressed.cancel && !snapshot.justPressed.pause));
    out.interactJustPressed = !guarded && (snapshot.justPressed.confirm || skipBossIntro);
    out.reloadJustPressed = !guarded && snapshot.justPressed.actionSecondary;
    out.blankJustPressed = !guarded && snapshot.justPressed.actionTertiary;
    out.activeItemJustPressed =
      !guarded &&
      (snapshot.justPressed.dpadLeft ||
        (snapshot.justPressed.stickLeft && !snapshot.justPressed.bumperLeft));
    out.swapWeaponDelta = swapWeaponDelta;
    return out;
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
          const gunRumble = this.scratchGunRumble;
          gunRumble.durationMs = heavy ? 90 : 48;
          gunRumble.weakMagnitude = Math.min(0.6, 0.14 + ev.shake * 0.06);
          gunRumble.strongMagnitude = heavy ? 0.35 : 0.08;
          this.context.input.rumble(gunRumble);
          break;
        }
        case "blank-blast":
          this.context.input.rumble(RUMBLE_BLANK_BLAST);
          break;
        case "active-item-use":
          this.context.input.rumble(RUMBLE_ACTIVE_ITEM);
          break;
        case "player-hit":
          this.context.input.rumble(ev.armorBroken ? RUMBLE_PLAYER_ARMOR_BREAK : RUMBLE_PLAYER_HIT);
          break;
        case "explosion":
          this.context.input.rumble(RUMBLE_EXPLOSION);
          break;
        case "enemy-kill":
          if (ev.isBoss) {
            this.context.input.rumble(RUMBLE_BOSS_KILL);
          }
          break;
        case "table-flip":
          this.context.input.rumble(RUMBLE_TABLE_FLIP);
          break;
        case "secret-open":
        case "synergy-unlock":
          this.context.input.rumble(RUMBLE_SECRET_SYNERGY);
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
    if (prevPhase === "boss-intro" && nextPhase === "playing") {
      this.postTransitionInputGuardFrames = 1;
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
    this.audio.playStinger(won ? "victory" : "death");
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
    if (this.sim.phase === "select") {
      // Keep dungeon room canvas unbaked & hidden behind opaque Breach Select (saves 17.2 MB VRAM)
      this.worldRenderer?.setVisible(false);
      this.hud?.setVisible(false);
      this.overlays?.sync(this.sim, this.records, gamepadConnected);
      return;
    }

    const prompt: InteractPrompt | null =
      this.sim.phase === "playing" ? this.sim.getNearestInteractPrompt() : null;

    this.updateCamera(dtSec);
    this.worldRenderer?.sync(this.sim);
    this.entityRenderer?.sync(this.sim, prompt);

    const showReticle = this.sim.phase === "playing" && !this.isDebugPanelPaused;
    const usingGamepadReticle = this.aimMode === "gamepad";
    const reticleX = usingGamepadReticle
      ? this.sim.player.x + Math.cos(this.aimAngle) * GAMEPAD_RETICLE_DISTANCE
      : this.mouseAimWorldX;
    const reticleY = usingGamepadReticle
      ? this.sim.player.y + Math.sin(this.aimAngle) * GAMEPAD_RETICLE_DISTANCE
      : this.mouseAimWorldY;

    this.fxOverlay?.setAimState(reticleX, reticleY, usingGamepadReticle, showReticle);
    this.fxOverlay?.sync(this.sim, dtSec, gamepadConnected, prompt);

    this.hud?.setVisible(true);
    this.hud?.sync(this.sim, gamepadConnected, dtSec);
    this.overlays?.sync(this.sim, this.records, gamepadConnected);
  }

  private updateCamera(dtSec: number): void {
    const room = this.sim.getCurrentRoom();
    const isBossRoom = room.kind === "boss";
    const targetZoom = isBossRoom ? CAMERA_ZOOM_BOSS : CAMERA_ZOOM_STANDARD;

    if (dtSec <= 0 || room.id !== this.lastCameraRoomId) {
      this.cameraZoom = targetZoom;
      this.lastCameraRoomId = room.id;
    } else {
      const t = Math.min(1, dtSec * CAMERA_ZOOM_LERP_RATE);
      this.cameraZoom += (targetZoom - this.cameraZoom) * t;
    }
    if (this.camera.zoom !== this.cameraZoom) {
      this.camera.zoom = this.cameraZoom;
    }

    const centerX = room.width * 0.5;
    const centerY = room.height * 0.5;
    const maxOffsetX = isBossRoom ? CAMERA_BOSS_MAX_OFFSET_X : CAMERA_MAX_OFFSET_X;
    const maxOffsetY = isBossRoom ? CAMERA_BOSS_MAX_OFFSET_Y : CAMERA_MAX_OFFSET_Y;

    let targetX = centerX;
    let targetY = centerY + (isBossRoom ? CAMERA_BOSS_BIAS_Y : 0);

    if (this.sim.phase === "playing" || this.sim.phase === "boss-intro") {
      const rawLeadX =
        Math.cos(this.aimAngle) * CAMERA_LEAD_X + (this.sim.player.x - centerX) * 0.08;
      const rawLeadY =
        Math.sin(this.aimAngle) * CAMERA_LEAD_Y + (this.sim.player.y - centerY) * 0.08;
      targetX += Math.max(-maxOffsetX, Math.min(maxOffsetX, rawLeadX));
      targetY += Math.max(-maxOffsetY, Math.min(maxOffsetY, rawLeadY));

      if (this.sim.screenShake > 0.1 && !this.isSimFrozen && !this.isDebugPanelPaused) {
        const mag = Math.min(14, this.sim.screenShake);
        targetX += (Math.random() * 2 - 1) * mag;
        targetY += (Math.random() * 2 - 1) * mag;
      }
    }

    this.camera.pos.setTo(targetX, targetY);
    this.audio.setListenerX(targetX);
  }

  private getEffectiveGamepadConnected(): boolean {
    if (this.gamepadModeOverride !== null) {
      return this.gamepadModeOverride;
    }
    return this.context.input.getSnapshot().gamepadConnected;
  }

  private syncAudioPlayback(): void {
    const frozen = !this.isActive || this.isDebugPanelPaused || this.isSimFrozen;
    if (frozen) {
      if (!this.audioSyncInitialized || !this.lastAudioFrozen) {
        this.audioSyncInitialized = true;
        this.lastAudioFrozen = true;
        this.audio.stopMusic();
      }
      return;
    }

    const phase = this.sim.phase;
    if (phase === "gameover" || phase === "victory" || phase === "paused") {
      if (!this.audioSyncInitialized || this.lastAudioFrozen || this.lastAudioPhase !== phase) {
        this.audioSyncInitialized = true;
        this.lastAudioFrozen = false;
        this.lastAudioPhase = phase;
        this.audio.setMood("silent");
        this.audio.stopMusic();
      }
      return;
    }

    if (phase === "select") {
      if (!this.audioSyncInitialized || this.lastAudioFrozen || this.lastAudioPhase !== phase) {
        this.audioSyncInitialized = true;
        this.lastAudioFrozen = false;
        this.lastAudioPhase = phase;
        this.audio.setMood("title");
        this.audio.startMusic();
      }
      return;
    }

    const room = this.sim.getCurrentRoom();
    let bossAlive = false;
    if (room.kind === "boss") {
      const enemies = this.sim.enemies;
      for (let i = 0; i < enemies.length; i += 1) {
        const enemy = enemies[i];
        if (enemy && enemy.alive && enemy.isBoss) {
          bossAlive = true;
          break;
        }
      }
    }

    if (
      this.audioSyncInitialized &&
      !this.lastAudioFrozen &&
      this.lastAudioPhase === phase &&
      this.lastAudioRoomId === room.id &&
      this.lastAudioRoomKind === room.kind &&
      this.lastAudioRoomLocked === room.locked &&
      this.lastAudioBossAlive === bossAlive
    ) {
      return;
    }

    this.audioSyncInitialized = true;
    this.lastAudioFrozen = false;
    this.lastAudioPhase = phase;
    this.lastAudioRoomId = room.id;
    this.lastAudioRoomKind = room.kind;
    this.lastAudioRoomLocked = room.locked;
    this.lastAudioBossAlive = bossAlive;

    const mood: GungeonMusicMood =
      room.kind === "boss" && (phase === "boss-intro" || bossAlive || room.locked)
        ? "boss"
        : room.kind === "shop"
          ? "shop"
          : room.kind === "entry" || (room.kind === "boss" && !bossAlive && !room.locked)
            ? "breach"
            : "dungeon";
    this.audio.setMood(mood);
    this.audio.startMusic();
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
    if (cursor === this.lastCursor) {
      return;
    }
    const engine = this.lastEngine ?? (this.engine as Engine | undefined);
    if (engine) {
      engine.canvas.style.cursor = cursor;
      this.lastCursor = cursor;
    }
  }
}
