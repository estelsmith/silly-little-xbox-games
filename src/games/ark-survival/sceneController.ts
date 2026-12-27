import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { SceneInstrumentation } from "@babylonjs/core/Instrumentation/sceneInstrumentation";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import type { GameDebugHandle } from "../../shared/debug.ts";
import type { InputSnapshot } from "../../shared/input.ts";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import type { StorageLike } from "../../shared/storage.ts";
import type { CustomGameContext } from "../../shared/types.ts";
import { ArkAudioEngine } from "./audio.ts";
import {
  ALL_PLAYER_STATS,
  CRAFT_RECIPES,
  DINO_SPECIES_SPECS,
  ENGRAM_SPECS,
  GAME_ID,
  GAME_TITLE,
  HOTBAR_SLOT_COUNT,
  OBELISK_POS,
  PLAYER_EYE_HEIGHT,
  PLAYER_SPAWN,
  REX_CLEARING_POS,
} from "./constants.ts";
import { ArkEntities3D } from "./entities3d.ts";
import { ArkHud, type HudActions } from "./hud.ts";
import { ArkModelCatalog } from "./modelCatalog.ts";
import { ArkSimulation } from "./simulation.ts";
import type {
  ArkSnapshot,
  CameraViewMode,
  CraftRecipeId,
  DinoSpeciesId,
  DinoStance,
  ImplantTab,
  InputMode,
  PlayerStatKey,
  SimEvent,
  SimInputFrame,
  WeatherKind,
} from "./types.ts";
import { ArkWorldBuilder } from "./worldBuilder.ts";
import { SUPPLY_BEACON_PADS, sampleTerrainHeight } from "./worldData.ts";

const FIXED_STEP_SECONDS = 1 / 60;
const BASE_CAMERA_FOV = 0.94;
const AIM_CAMERA_FOV = 0.72;
const MOUNTED_CAMERA_FOV = 1.02;
const THIRD_PERSON_CAMERA_DIST = 4.2;
const THIRD_PERSON_SHOULDER_OFFSET = 0.42;
const MOUSE_LOOK_SENSITIVITY = 0.0024;
const STICK_YAW_SPEED = 2.35;
const STICK_PITCH_SPEED = 1.65;
const IMPLANT_TABS: readonly ImplantTab[] = ["craft", "engrams", "dinos", "island"];
const DINO_STANCE_CYCLE: readonly DinoStance[] = ["passive", "neutral", "aggressive"];

const VALID_SPECIES: readonly DinoSpeciesId[] = [
  "dodo",
  "parasaur",
  "dilophosaur",
  "trike",
  "raptor",
  "trex",
];

interface TeleportPreset {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
}

const TELEPORT_PRESETS: Readonly<Record<string, TeleportPreset>> = {
  beach: { x: PLAYER_SPAWN.x, z: PLAYER_SPAWN.z, yaw: 0, pitch: 0.02 },
  "south-beach": { x: PLAYER_SPAWN.x, z: PLAYER_SPAWN.z, yaw: 0, pitch: 0.02 },
  river: { x: 0, z: -18, yaw: 0, pitch: 0.02 },
  jungle: { x: -4, z: -4, yaw: 0.12, pitch: 0.04 },
  highlands: { x: 0, z: 16, yaw: 0, pitch: 0.06 },
  rex: { x: REX_CLEARING_POS.x, z: REX_CLEARING_POS.z - 14, yaw: 0, pitch: 0.08 },
  obelisk: { x: OBELISK_POS.x, z: OBELISK_POS.z - 11, yaw: 0, pitch: 0.14 },
  "beacon-1": {
    x: (SUPPLY_BEACON_PADS[0]?.x ?? 34) - 6,
    z: (SUPPLY_BEACON_PADS[0]?.z ?? -16) - 4,
    yaw: 0.95,
    pitch: 0.05,
  },
};

const SCRATCH_TITLE_TARGET = new Vector3(0, 6.2, -10);
const SCRATCH_CHASE_TARGET = new Vector3();

interface MutableAudioEnvScratch {
  beachWeight: number;
  jungleWeight: number;
  isNight: boolean;
  campfireDistance: number;
  obeliskDistance: number;
  active: boolean;
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function isImplantTab(value: unknown): value is ImplantTab {
  return value === "craft" || value === "engrams" || value === "dinos" || value === "island";
}

function isDinoSpecies(value: unknown): value is DinoSpeciesId {
  return typeof value === "string" && (VALID_SPECIES as readonly string[]).includes(value);
}

function isWeatherKind(value: unknown): value is WeatherKind {
  return value === "clear" || value === "rain" || value === "fog";
}

function isCameraViewMode(value: unknown): value is CameraViewMode {
  return value === "first-person" || value === "third-person";
}

function isPlayerStatKey(value: unknown): value is PlayerStatKey {
  return value === "health" || value === "stamina" || value === "weight" || value === "melee";
}

function isDinoStance(value: unknown): value is DinoStance {
  return value === "passive" || value === "neutral" || value === "aggressive";
}

function isStructurePlacementRecipe(recipe: CraftRecipeId): boolean {
  return (
    recipe === "campfire" ||
    recipe === "thatch-hut" ||
    recipe === "storage-box" ||
    recipe === "wood-shelter"
  );
}

function exitPointerLockIfOwned(canvas: HTMLCanvasElement): void {
  if (typeof document === "undefined") {
    return;
  }
  try {
    if (document.pointerLockElement === canvas && typeof document.exitPointerLock === "function") {
      document.exitPointerLock();
    }
  } catch {
    // Ignore pointer lock errors in headless environments
  }
}

export interface CameraDebugState {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly fov: number;
}

export interface ArkSceneControllerOptions {
  readonly scene: Scene;
  readonly canvas: HTMLCanvasElement;
  readonly container: HTMLElement;
  readonly context: CustomGameContext;
  readonly fittedWidth: number;
  readonly fittedHeight: number;
  readonly modelLoader?: ModelContainerLoader;
  readonly storage?: StorageLike | null;
  readonly startInMenu?: boolean;
}

export class ArkSceneController {
  public readonly camera: UniversalCamera;
  public readonly sim: ArkSimulation;
  public readonly catalog: ArkModelCatalog;
  public readonly worldBuilder: ArkWorldBuilder;
  public readonly entities3d: ArkEntities3D;
  public readonly audio: ArkAudioEngine;
  public readonly hud: ArkHud;

  private readonly scene: Scene;
  private readonly sceneInstrumentation: SceneInstrumentation;
  private readonly canvas: HTMLCanvasElement;
  private readonly container: HTMLElement;
  private readonly context: CustomGameContext;

  private frozen = false;
  private debugPanelPaused = false;
  private debugInputModeOverride: InputMode | null = null;
  private menuFocusIndex = 0;
  private implantStatFocusIndex = 0;
  private lastMode: ArkSnapshot["mode"] = "title";
  private lastWorldRevision: number;
  private lastCameraView: CameraViewMode = "first-person";
  private lastSnapshot: ArkSnapshot;

  // Pointer-lock, mouse-look & transition-guard state
  private wasPointerLocked = false;
  private intentionalPointerUnlock = false;
  private pointerLockBlocked = false;
  private pointerLockAttempted = false;
  private interactLockUntilRelease = false;
  private aimingDownSights = false;
  private postTransitionGuardFrames = 0;
  private pendingMouseYaw = 0;
  private pendingMousePitch = 0;
  private returnedToLauncher = false;
  private disposed = false;

  // Camera & visual animation state
  private elapsedSeconds = 0;
  private titleOrbitPhase = 0;
  private walkBobPhase = 0;
  private currentFov = BASE_CAMERA_FOV;
  private shakeTime = 0;
  private shakeIntensity = 0;
  private chaseCamInitialized = false;
  private chaseCamX = 0;
  private chaseCamY = 0;
  private chaseCamZ = 0;
  private prevPlayerX: number = PLAYER_SPAWN.x;
  private prevPlayerZ: number = PLAYER_SPAWN.z;

  // Zero-alloc scratch buffer for spatial audio environment loops
  private readonly envAudioScratch: MutableAudioEnvScratch = {
    beachWeight: 1,
    jungleWeight: 0,
    isNight: false,
    campfireDistance: Infinity,
    obeliskDistance: 134,
    active: false,
  };

  // Bound DOM listeners (detached in dispose())
  private readonly handleCanvasMouseDown: (event: MouseEvent) => void;
  private readonly handleCanvasClick: () => void;
  private readonly handleCanvasWheel: (event: WheelEvent) => void;
  private readonly handlePointerLockChange: () => void;
  private readonly handlePointerLockError: () => void;
  private readonly handleDocumentMouseMove: (event: MouseEvent) => void;

  constructor(options: ArkSceneControllerOptions) {
    this.scene = options.scene;
    this.canvas = options.canvas;
    this.container = options.container;
    this.context = options.context;

    // Lightweight GPU draw-call instrumentation (all timing captures explicitly disabled)
    this.sceneInstrumentation = new SceneInstrumentation(options.scene);
    this.sceneInstrumentation.captureActiveMeshesEvaluationTime = false;
    this.sceneInstrumentation.captureFrameTime = false;
    this.sceneInstrumentation.captureRenderTime = false;
    this.sceneInstrumentation.captureInterFrameTime = false;
    this.sceneInstrumentation.captureRenderTargetsRenderTime = false;
    this.sceneInstrumentation.captureParticlesRenderTime = false;
    this.sceneInstrumentation.captureSpritesRenderTime = false;
    this.sceneInstrumentation.capturePhysicsTime = false;
    this.sceneInstrumentation.captureAnimationsTime = false;
    this.sceneInstrumentation.captureCameraRenderTime = false;

    // Bind right mouse button to triggerLeft (Aim / Throw / Dino Special) and restore on dispose
    this.context.input.setMouseRightAsTriggerLeft?.(true);

    // 1. UniversalCamera with Babylon default inputs removed so 100% flows via SharedInput
    const spawnY = sampleTerrainHeight(PLAYER_SPAWN.x, PLAYER_SPAWN.z);
    this.camera = new UniversalCamera(
      "ark-survival-camera",
      new Vector3(PLAYER_SPAWN.x, spawnY + PLAYER_EYE_HEIGHT, PLAYER_SPAWN.z),
      options.scene,
    );
    this.camera.inputs.clear();
    // Recompute upVector from (pitch, yaw, roll) every frame so decaying camera shakeRoll
    // while pitched up/down never leaves Babylon's cached upVector stuck tilted sideways.
    this.camera.updateUpVectorFromRotation = true;
    this.camera.minZ = 0.08;
    this.camera.maxZ = 440;
    this.camera.fov = BASE_CAMERA_FOV;
    options.scene.activeCamera = this.camera;

    // 2. Simulation, Audio, 3D Model Catalog, World Builder & Entities
    this.sim = new ArkSimulation(options.storage);
    if (options.startInMenu === false) {
      this.sim.startNewRun();
    }
    const initSnap = this.sim.getSnapshot();
    this.lastSnapshot = initSnap;
    this.lastMode = initSnap.mode;
    this.lastWorldRevision = initSnap.worldRevision;
    this.lastCameraView = initSnap.player.cameraView;
    this.prevPlayerX = initSnap.player.x;
    this.prevPlayerZ = initSnap.player.z;

    this.audio = new ArkAudioEngine(this.context.getAudioContext);

    this.catalog = new ArkModelCatalog(options.scene, {
      ...(options.modelLoader ? { loader: options.modelLoader } : {}),
      onAllLoaded: () => {
        if (this.disposed) {
          return;
        }
        this.worldBuilder.rebuildFromModels();
        this.entities3d.rebuildFromModels();
      },
    });
    this.worldBuilder = new ArkWorldBuilder(options.scene, this.catalog);
    this.entities3d = new ArkEntities3D(options.scene, this.camera, this.catalog);

    // 3. Wire all HudActions cleanly (including stat allocation, dino stances & pause audio mute)
    const hudActions: HudActions = {
      onStartNew: () => {
        this.audio.unlock();
        this.audio.playUiConfirm();
        this.sim.startNewRun();
        this.menuFocusIndex = 0;
        this.postTransitionGuardFrames = 2;
        this.interactLockUntilRelease = true;
        this.pointerLockAttempted = false;
        this.pendingMouseYaw = 0;
        this.pendingMousePitch = 0;
        this.flushAndSync(0);
      },
      onContinueSave: () => {
        this.audio.unlock();
        this.audio.playUiConfirm();
        if (!this.sim.continueSavedRun()) {
          this.sim.startNewRun();
        }
        this.menuFocusIndex = 0;
        this.postTransitionGuardFrames = 2;
        this.interactLockUntilRelease = true;
        this.pointerLockAttempted = false;
        this.pendingMouseYaw = 0;
        this.pendingMousePitch = 0;
        this.flushAndSync(0);
      },
      onResume: () => {
        this.audio.unlock();
        this.audio.playUiConfirm();
        this.sim.setPaused(false);
        this.postTransitionGuardFrames = 2;
        this.interactLockUntilRelease = true;
        this.pointerLockAttempted = false;
        this.pendingMouseYaw = 0;
        this.pendingMousePitch = 0;
        this.flushAndSync(0);
      },
      onResetRun: () => {
        this.audio.unlock();
        this.audio.playUiConfirm();
        this.sim.resetRun();
        this.menuFocusIndex = 0;
        this.postTransitionGuardFrames = 2;
        this.interactLockUntilRelease = true;
        this.pointerLockAttempted = false;
        this.pendingMouseYaw = 0;
        this.pendingMousePitch = 0;
        this.flushAndSync(0);
      },
      onReturnToLauncher: () => {
        this.audio.unlock();
        this.sim.saveToStorage();
        this.triggerReturnToLauncher();
      },
      onSelectImplantTab: (tab) => {
        this.audio.unlock();
        this.audio.playUiMove();
        this.sim.setImplantTab(tab);
        this.flushAndSync(0);
      },
      onSelectImplantItem: (index) => {
        this.audio.unlock();
        this.sim.setImplantSelection(index);
        this.flushAndSync(0);
      },
      onUnlockEngram: (engram) => {
        this.audio.unlock();
        if (!this.sim.unlockEngram(engram)) {
          this.audio.playUiBack();
        }
        this.flushAndSync(0);
      },
      onCraftRecipe: (recipe) => {
        this.audio.unlock();
        const crafted = this.sim.craftRecipe(recipe);
        if (crafted) {
          if (isStructurePlacementRecipe(recipe)) {
            this.audio.playUiConfirm();
            this.postTransitionGuardFrames = 2;
            this.interactLockUntilRelease = true;
            this.pointerLockAttempted = false;
          }
        } else {
          this.audio.playUiBack();
        }
        this.flushAndSync(0);
      },
      onCommandDino: (dinoId, order) => {
        this.audio.unlock();
        this.sim.commandDino(dinoId, order);
        this.flushAndSync(0);
      },
      onCloseImplant: () => {
        this.audio.unlock();
        this.audio.playUiBack();
        this.sim.closeImplant();
        this.postTransitionGuardFrames = 2;
        this.interactLockUntilRelease = true;
        this.pointerLockAttempted = false;
        this.pendingMouseYaw = 0;
        this.pendingMousePitch = 0;
        this.flushAndSync(0);
      },
      onRespawn: () => {
        this.audio.unlock();
        this.audio.playUiConfirm();
        this.sim.respawnPlayer();
        this.menuFocusIndex = 0;
        this.postTransitionGuardFrames = 2;
        this.interactLockUntilRelease = true;
        this.pointerLockAttempted = false;
        this.pendingMouseYaw = 0;
        this.pendingMousePitch = 0;
        this.flushAndSync(0);
      },
      onContinueSandbox: () => {
        this.audio.unlock();
        this.audio.playUiConfirm();
        this.sim.continueSandbox();
        this.menuFocusIndex = 0;
        this.postTransitionGuardFrames = 2;
        this.interactLockUntilRelease = true;
        this.pointerLockAttempted = false;
        this.pendingMouseYaw = 0;
        this.pendingMousePitch = 0;
        this.flushAndSync(0);
      },
      onSelectHotbarSlot: (index) => {
        this.audio.unlock();
        this.interactLockUntilRelease = true;
        this.sim.selectHotbarSlot(index);
        this.flushAndSync(0);
      },
      onAllocateStat: (stat) => {
        this.audio.unlock();
        const statIdx = ALL_PLAYER_STATS.indexOf(stat);
        if (statIdx >= 0) {
          this.implantStatFocusIndex = statIdx;
          this.hud.setImplantStatFocus(statIdx);
        }
        if (this.sim.allocateStat(stat)) {
          this.audio.playUiConfirm();
        } else {
          this.audio.playUiBack();
        }
        this.flushAndSync(0);
      },
      onSetDinoStance: (dinoId, stance) => {
        this.audio.unlock();
        if (this.sim.setDinoStance(dinoId, stance)) {
          this.audio.playUiConfirm();
        } else {
          this.audio.playUiBack();
        }
        this.flushAndSync(0);
      },
      onToggleAudioMute: () => {
        this.audio.unlock();
        const nextMuted = !this.audio.isMuted();
        this.audio.setMuted(nextMuted);
        if (!nextMuted) {
          this.audio.playUiConfirm();
        }
        this.flushAndSync(0);
      },
    };

    this.hud = new ArkHud(options.container, hudActions, options.fittedWidth, options.fittedHeight);
    this.hud.setImplantStatFocus(this.implantStatFocusIndex);
    this.wasPointerLocked = this.isPointerLocked();

    // 4. DOM event handlers for pointer lock, mouse look & wheel hotbar scroll
    this.handleCanvasMouseDown = (event: MouseEvent): void => {
      if (event.button !== 0 || !this.canAcquirePointerLock()) {
        return;
      }
      this.audio.unlock();
      if (
        !this.pointerLockBlocked &&
        !this.pointerLockAttempted &&
        typeof document !== "undefined" &&
        document.pointerLockElement !== this.canvas &&
        typeof this.canvas.requestPointerLock === "function"
      ) {
        this.interactLockUntilRelease = true;
      }
    };

    this.handleCanvasClick = (): void => {
      if (!this.canAcquirePointerLock()) {
        return;
      }
      this.audio.unlock();
      this.requestCanvasPointerLock();
    };

    this.handleCanvasWheel = (event: WheelEvent): void => {
      if (
        this.sim.getMode() !== "playing" ||
        this.sim.getActiveOverlay() !== "none" ||
        this.debugPanelPaused ||
        this.frozen
      ) {
        return;
      }
      if (event.deltaY !== 0) {
        if (this.sim.getPlacementKind() !== null) {
          this.sim.rotatePlacement(event.deltaY > 0 ? 1 : -1);
        } else {
          const delta = event.deltaY > 0 ? 1 : -1;
          const nextSlot =
            (this.sim.getSelectedSlot() + delta + HOTBAR_SLOT_COUNT) % HOTBAR_SLOT_COUNT;
          this.sim.selectHotbarSlot(nextSlot);
        }
        this.flushAndSync(0);
      }
    };

    this.handlePointerLockError = (): void => {
      this.pointerLockBlocked = true;
      this.interactLockUntilRelease = false;
    };

    this.handlePointerLockChange = (): void => {
      const locked = this.isPointerLocked();
      if (this.wasPointerLocked && !locked) {
        const shouldIgnore =
          this.intentionalPointerUnlock ||
          this.debugPanelPaused ||
          this.frozen ||
          this.sim.getMode() !== "playing" ||
          this.sim.getActiveOverlay() !== "none";
        this.intentionalPointerUnlock = false;
        if (!shouldIgnore) {
          this.sim.setPaused(true);
          this.menuFocusIndex = 0;
          this.postTransitionGuardFrames = 2;
          this.flushAndSync(0);
        }
      } else if (locked) {
        this.intentionalPointerUnlock = false;
        this.pointerLockBlocked = false;
        this.pointerLockAttempted = false;
      }
      this.wasPointerLocked = locked;
    };

    this.handleDocumentMouseMove = (event: MouseEvent): void => {
      if (
        !this.isPointerLocked() ||
        this.debugPanelPaused ||
        this.frozen ||
        this.sim.getMode() !== "playing" ||
        this.sim.getActiveOverlay() !== "none"
      ) {
        return;
      }
      const dx = event.movementX;
      const dy = event.movementY;
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
        return;
      }
      this.pendingMouseYaw += dx * MOUSE_LOOK_SENSITIVITY;
      this.pendingMousePitch -= dy * MOUSE_LOOK_SENSITIVITY;
    };

    if (typeof this.canvas.addEventListener === "function") {
      this.canvas.addEventListener("mousedown", this.handleCanvasMouseDown);
      this.canvas.addEventListener("click", this.handleCanvasClick);
      this.canvas.addEventListener("wheel", this.handleCanvasWheel, { passive: true });
    }
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("pointerlockchange", this.handlePointerLockChange);
      document.addEventListener("pointerlockerror", this.handlePointerLockError);
      document.addEventListener("mousemove", this.handleDocumentMouseMove);
    }

    // 5. Register GameDebugHandle
    this.context.debug?.register(this.createDebugHandle());

    // 6. Initial synchronous visual & HUD sync
    this.flushAndSync(0);
  }

  private isPointerLocked(): boolean {
    return typeof document !== "undefined" && document.pointerLockElement === this.canvas;
  }

  private canAcquirePointerLock(): boolean {
    return (
      this.sim.getMode() === "playing" &&
      this.sim.getActiveOverlay() === "none" &&
      !this.debugPanelPaused
    );
  }

  private getActiveInputMode(): InputMode {
    if (this.debugInputModeOverride !== null) {
      return this.debugInputModeOverride;
    }
    const activeBinding = this.context.input.getLastActiveBinding?.();
    if (activeBinding) {
      return activeBinding.kind === "gamepad" ? "xbox" : "keyboard-mouse";
    }
    return this.context.input.getSnapshot().gamepadConnected ? "xbox" : "keyboard-mouse";
  }

  private releasePointerLock(): void {
    if (this.isPointerLocked()) {
      this.intentionalPointerUnlock = true;
      exitPointerLockIfOwned(this.canvas);
    }
  }

  private requestCanvasPointerLock(): void {
    if (!this.canAcquirePointerLock()) {
      return;
    }
    if (
      typeof document !== "undefined" &&
      document.pointerLockElement !== this.canvas &&
      typeof this.canvas.requestPointerLock === "function"
    ) {
      if (!this.pointerLockBlocked && !this.pointerLockAttempted) {
        this.interactLockUntilRelease = true;
      }
      this.pointerLockAttempted = true;
      try {
        const result: unknown = this.canvas.requestPointerLock();
        if (result && typeof (result as Promise<void>).then === "function") {
          void (result as Promise<void>).then(
            () => {
              if (!this.disposed) {
                this.pointerLockBlocked = false;
              }
            },
            () => {
              if (!this.disposed) {
                this.pointerLockBlocked = true;
                this.interactLockUntilRelease = false;
              }
            },
          );
        }
      } catch {
        this.pointerLockBlocked = true;
        this.interactLockUntilRelease = false;
      }
    }
  }

  private triggerReturnToLauncher(): void {
    if (this.returnedToLauncher) {
      return;
    }
    this.returnedToLauncher = true;
    this.releasePointerLock();
    this.context.returnToLauncher();
  }

  private addCameraShake(intensity: number, durationSec: number): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeTime = Math.max(this.shakeTime, durationSec);
  }

  private computePanToPoint(snap: ArkSnapshot, wx: number, wz: number): number {
    const dx = wx - snap.player.x;
    const dz = wz - snap.player.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.35) {
      return 0;
    }
    const rightX = Math.cos(snap.player.yaw);
    const rightZ = -Math.sin(snap.player.yaw);
    const dot = (dx * rightX + dz * rightZ) / dist;
    const distGain = Math.min(1, dist / 6);
    return Math.max(-0.8, Math.min(0.8, dot * distGain * 0.8));
  }

  private computeSpatialPanForEvent(ev: SimEvent, snap: ArkSnapshot): number | undefined {
    switch (ev.type) {
      case "dino-hit":
      case "dino-ko":
      case "dino-roar":
      case "dino-mount":
      case "dino-died":
      case "bola-trap":
      case "carcass-harvest": {
        let bestX = snap.player.x;
        let bestZ = snap.player.z;
        let bestDist = Infinity;
        for (let i = 0; i < snap.dinos.length; i += 1) {
          const d = snap.dinos[i];
          if (!d || d.species !== ev.species) continue;
          const dist = Math.hypot(d.x - snap.player.x, d.z - snap.player.z);
          if (dist < bestDist) {
            bestDist = dist;
            bestX = d.x;
            bestZ = d.z;
          }
        }
        return bestDist < Infinity ? this.computePanToPoint(snap, bestX, bestZ) : undefined;
      }
      case "boss-summon": {
        for (let i = 0; i < snap.dinos.length; i += 1) {
          const d = snap.dinos[i];
          if (d?.isBoss) {
            return this.computePanToPoint(snap, d.x, d.z);
          }
        }
        return this.computePanToPoint(snap, OBELISK_POS.x, OBELISK_POS.z);
      }
      case "beacon-descend":
      case "beacon-loot": {
        let bestX = snap.player.x;
        let bestZ = snap.player.z;
        let bestDist = Infinity;
        for (let i = 0; i < snap.beacons.length; i += 1) {
          const b = snap.beacons[i];
          if (!b || b.looted) continue;
          const dist = Math.hypot(b.x - snap.player.x, b.z - snap.player.z);
          if (dist < bestDist) {
            bestDist = dist;
            bestX = b.x;
            bestZ = b.z;
          }
        }
        return bestDist < Infinity ? this.computePanToPoint(snap, bestX, bestZ) : undefined;
      }
      case "projectile-fire": {
        if (ev.kind === "venom") {
          let bestX = snap.player.x;
          let bestZ = snap.player.z;
          let bestDist = Infinity;
          for (let i = 0; i < snap.dinos.length; i += 1) {
            const d = snap.dinos[i];
            if (!d || d.species !== "dilophosaur" || d.aiState === "dead") continue;
            const dist = Math.hypot(d.x - snap.player.x, d.z - snap.player.z);
            if (dist < bestDist) {
              bestDist = dist;
              bestX = d.x;
              bestZ = d.z;
            }
          }
          return bestDist < Infinity ? this.computePanToPoint(snap, bestX, bestZ) : undefined;
        }
        return undefined;
      }
      default:
        return undefined;
    }
  }

  private dispatchEvents(events: readonly SimEvent[], snap: ArkSnapshot): void {
    if (events.length === 0) {
      return;
    }

    this.entities3d.triggerEventVfx(events, snap);

    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      if (!ev) continue;

      const pan = this.computeSpatialPanForEvent(ev, snap);
      this.audio.handleEvent(ev, pan);

      switch (ev.type) {
        case "harvest-hit":
          this.addCameraShake(ev.depleted ? 0.015 : 0.008, ev.depleted ? 0.14 : 0.09);
          this.context.input.rumble?.({
            durationMs: ev.depleted ? 150 : 80,
            weakMagnitude: ev.depleted ? 0.52 : 0.38,
            strongMagnitude: ev.depleted ? 0.48 : 0.2,
          });
          break;
        case "carcass-harvest":
          this.addCameraShake(ev.depleted ? 0.014 : 0.009, 0.11);
          this.context.input.rumble?.({
            durationMs: ev.depleted ? 140 : 85,
            weakMagnitude: 0.45,
            strongMagnitude: ev.depleted ? 0.42 : 0.25,
          });
          break;
        case "punch-bruise":
          this.addCameraShake(0.016, 0.13);
          this.context.input.rumble?.({
            durationMs: 110,
            weakMagnitude: 0.55,
            strongMagnitude: 0.38,
          });
          break;
        case "dino-hit":
          this.addCameraShake(0.014, 0.13);
          this.context.input.rumble?.({
            durationMs: 120,
            weakMagnitude: 0.5,
            strongMagnitude: ev.torporHit ? 0.35 : 0.52,
          });
          break;
        case "bola-trap":
          this.addCameraShake(0.014, 0.14);
          this.context.input.rumble?.({
            durationMs: 130,
            weakMagnitude: 0.52,
            strongMagnitude: 0.44,
          });
          break;
        case "dino-ko":
          this.addCameraShake(0.026, 0.22);
          this.context.input.rumble?.({
            durationMs: 240,
            weakMagnitude: 0.6,
            strongMagnitude: 0.8,
          });
          break;
        case "dino-tamed":
          this.addCameraShake(0.018, 0.24);
          this.context.input.rumble?.({
            durationMs: 260,
            weakMagnitude: 0.65,
            strongMagnitude: 0.58,
          });
          break;
        case "dino-died":
          if (ev.tamed) {
            this.addCameraShake(0.022, 0.22);
            this.context.input.rumble?.({
              durationMs: 220,
              weakMagnitude: 0.6,
              strongMagnitude: 0.72,
            });
          }
          break;
        case "dino-roar": {
          const heavy = ev.species === "trex" || ev.intense;
          this.addCameraShake(heavy ? 0.042 : 0.018, heavy ? 0.36 : 0.18);
          this.context.input.rumble?.({
            durationMs: heavy ? 340 : 160,
            weakMagnitude: heavy ? 0.85 : 0.45,
            strongMagnitude: heavy ? 1.0 : 0.5,
          });
          break;
        }
        case "boss-summon":
          this.addCameraShake(0.048, 0.44);
          this.context.input.rumble?.({
            durationMs: 420,
            weakMagnitude: 0.9,
            strongMagnitude: 1.0,
          });
          break;
        case "boss-defeated":
          this.addCameraShake(0.032, 0.36);
          this.context.input.rumble?.({
            durationMs: 360,
            weakMagnitude: 0.75,
            strongMagnitude: 0.85,
          });
          break;
        case "dino-mount":
          this.addCameraShake(0.01, 0.1);
          this.context.input.rumble?.({
            durationMs: 90,
            weakMagnitude: 0.35,
            strongMagnitude: 0.3,
          });
          break;
        case "player-hurt":
          this.addCameraShake(0.032, 0.22);
          this.context.input.rumble?.({
            durationMs: 200,
            weakMagnitude: 0.72,
            strongMagnitude: 0.86,
          });
          break;
        case "fall-damage":
          this.addCameraShake(0.028, 0.2);
          this.context.input.rumble?.({
            durationMs: 180,
            weakMagnitude: 0.65,
            strongMagnitude: 0.78,
          });
          break;
        case "player-death":
          this.addCameraShake(0.045, 0.35);
          this.context.input.rumble?.({
            durationMs: 360,
            weakMagnitude: 0.9,
            strongMagnitude: 1.0,
          });
          break;
        case "place-structure":
        case "level-up":
        case "beacon-loot":
          this.addCameraShake(0.012, 0.14);
          this.context.input.rumble?.({
            durationMs: 140,
            weakMagnitude: 0.45,
            strongMagnitude: 0.38,
          });
          break;
        case "ascension":
          this.addCameraShake(0.028, 0.4);
          this.context.input.rumble?.({
            durationMs: 420,
            weakMagnitude: 0.8,
            strongMagnitude: 0.9,
          });
          break;
        default:
          break;
      }
    }
  }

  private syncEnvironmentAudio(snap: ArkSnapshot): void {
    const px = snap.player.x;
    const pz = snap.player.z;

    // Smooth beach-vs-jungle ambient crossfade weights
    const beachWeight = clamp01((-20 - pz) / 26);
    const jungleSouth = clamp01((pz + 34) / 18);
    const jungleNorth = clamp01((28 - pz) / 18);
    const jungleWeight = clamp01(jungleSouth * jungleNorth);

    let campfireDistance = Infinity;
    for (let i = 0; i < snap.structures.length; i += 1) {
      const s = snap.structures[i];
      if (!s || s.kind !== "campfire" || !s.lit) continue;
      const d = Math.hypot(s.x - px, s.z - pz);
      if (d < campfireDistance) {
        campfireDistance = d;
      }
    }

    const obeliskDistance = Math.hypot(OBELISK_POS.x - px, OBELISK_POS.z - pz);

    this.envAudioScratch.beachWeight = beachWeight;
    this.envAudioScratch.jungleWeight = jungleWeight;
    this.envAudioScratch.isNight = snap.dayPhase === "night";
    this.envAudioScratch.campfireDistance = campfireDistance;
    this.envAudioScratch.obeliskDistance = obeliskDistance;
    this.envAudioScratch.active = snap.mode === "playing" && !this.frozen && !this.debugPanelPaused;

    this.audio.syncEnvironmentLoops(this.envAudioScratch);
  }

  private getActiveMeshCount(): number {
    const activeCount = this.scene.getActiveMeshes().length;
    if (activeCount > 0) {
      return activeCount;
    }
    let visibleCount = 0;
    const meshes = this.scene.meshes;
    for (let i = 0; i < meshes.length; i += 1) {
      const m = meshes[i];
      if (m && m.isEnabled() && m.isVisible) {
        visibleCount += 1;
      }
    }
    return visibleCount;
  }

  private getDrawCallCount(): number {
    const counter = this.sceneInstrumentation.drawCallsCounter;
    if (counter.current > 0) {
      return counter.current;
    }
    const engine = this.scene.getEngine() as {
      readonly _drawCalls?: { readonly current?: number };
    };
    const engineCalls = engine._drawCalls?.current ?? 0;
    if (engineCalls > 0) {
      return engineCalls;
    }
    if (counter.count > 0 && this.scene.getEngine().getRenderingCanvas()) {
      return 0;
    }
    return this.getActiveMeshCount();
  }

  private handleTitleInput(hasSavedRun: boolean, input: InputSnapshot): void {
    const optionCount = hasSavedRun ? 3 : 2;
    if (
      input.justPressed.left ||
      input.justPressed.up ||
      input.justPressed.dpadLeft ||
      input.justPressed.dpadUp
    ) {
      this.menuFocusIndex = (this.menuFocusIndex - 1 + optionCount) % optionCount;
      this.audio.playUiMove();
    } else if (
      input.justPressed.right ||
      input.justPressed.down ||
      input.justPressed.dpadRight ||
      input.justPressed.dpadDown
    ) {
      this.menuFocusIndex = (this.menuFocusIndex + 1) % optionCount;
      this.audio.playUiMove();
    }

    if (input.justPressed.confirm || input.justPressed.actionPrimary) {
      const idx = ((this.menuFocusIndex % optionCount) + optionCount) % optionCount;
      if (idx === 0) {
        this.audio.playUiConfirm();
        this.sim.startNewRun();
        this.menuFocusIndex = 0;
        this.postTransitionGuardFrames = 2;
        this.pointerLockAttempted = false;
      } else if (hasSavedRun && idx === 1) {
        this.audio.playUiConfirm();
        if (!this.sim.continueSavedRun()) {
          this.sim.startNewRun();
        }
        this.menuFocusIndex = 0;
        this.postTransitionGuardFrames = 2;
        this.pointerLockAttempted = false;
      } else {
        this.triggerReturnToLauncher();
      }
    } else if (input.justPressed.cancel) {
      this.triggerReturnToLauncher();
    }
  }

  private handlePauseInput(input: InputSnapshot): void {
    const optionCount = 3;
    if (
      input.justPressed.left ||
      input.justPressed.up ||
      input.justPressed.dpadLeft ||
      input.justPressed.dpadUp
    ) {
      this.menuFocusIndex = (this.menuFocusIndex - 1 + optionCount) % optionCount;
      this.audio.playUiMove();
    } else if (
      input.justPressed.right ||
      input.justPressed.down ||
      input.justPressed.dpadRight ||
      input.justPressed.dpadDown
    ) {
      this.menuFocusIndex = (this.menuFocusIndex + 1) % optionCount;
      this.audio.playUiMove();
    }

    if (input.justPressed.actionSecondary) {
      const nextMuted = !this.audio.isMuted();
      this.audio.setMuted(nextMuted);
      if (!nextMuted) {
        this.audio.playUiConfirm();
      }
      return;
    }

    if (input.justPressed.pause || input.justPressed.cancel) {
      this.audio.playUiBack();
      this.sim.setPaused(false);
      this.postTransitionGuardFrames = 2;
      this.pointerLockAttempted = false;
      return;
    }

    if (input.justPressed.confirm || input.justPressed.actionPrimary) {
      const idx = ((this.menuFocusIndex % optionCount) + optionCount) % optionCount;
      if (idx === 0) {
        this.audio.playUiConfirm();
        this.sim.setPaused(false);
        this.postTransitionGuardFrames = 2;
        this.pointerLockAttempted = false;
      } else if (idx === 1) {
        this.audio.playUiConfirm();
        this.sim.resetRun();
        this.menuFocusIndex = 0;
        this.postTransitionGuardFrames = 2;
        this.pointerLockAttempted = false;
      } else {
        this.sim.saveToStorage();
        this.triggerReturnToLauncher();
      }
    }
  }

  private handleDeathInput(input: InputSnapshot): void {
    const optionCount = 2;
    if (
      input.justPressed.left ||
      input.justPressed.up ||
      input.justPressed.dpadLeft ||
      input.justPressed.dpadUp
    ) {
      this.menuFocusIndex = (this.menuFocusIndex - 1 + optionCount) % optionCount;
      this.audio.playUiMove();
    } else if (
      input.justPressed.right ||
      input.justPressed.down ||
      input.justPressed.dpadRight ||
      input.justPressed.dpadDown
    ) {
      this.menuFocusIndex = (this.menuFocusIndex + 1) % optionCount;
      this.audio.playUiMove();
    }

    if (input.justPressed.confirm || input.justPressed.actionPrimary) {
      const idx = ((this.menuFocusIndex % optionCount) + optionCount) % optionCount;
      if (idx === 0) {
        this.audio.playUiConfirm();
        this.sim.respawnPlayer();
        this.menuFocusIndex = 0;
        this.postTransitionGuardFrames = 2;
        this.pointerLockAttempted = false;
      } else {
        this.sim.saveToStorage();
        this.triggerReturnToLauncher();
      }
    }
  }

  private handleAscendedInput(input: InputSnapshot): void {
    const optionCount = 3;
    if (
      input.justPressed.left ||
      input.justPressed.up ||
      input.justPressed.dpadLeft ||
      input.justPressed.dpadUp
    ) {
      this.menuFocusIndex = (this.menuFocusIndex - 1 + optionCount) % optionCount;
      this.audio.playUiMove();
    } else if (
      input.justPressed.right ||
      input.justPressed.down ||
      input.justPressed.dpadRight ||
      input.justPressed.dpadDown
    ) {
      this.menuFocusIndex = (this.menuFocusIndex + 1) % optionCount;
      this.audio.playUiMove();
    }

    if (input.justPressed.confirm || input.justPressed.actionPrimary) {
      const idx = ((this.menuFocusIndex % optionCount) + optionCount) % optionCount;
      if (idx === 0) {
        this.audio.playUiConfirm();
        this.sim.continueSandbox();
        this.menuFocusIndex = 0;
        this.postTransitionGuardFrames = 2;
        this.pointerLockAttempted = false;
      } else if (idx === 1) {
        this.audio.playUiConfirm();
        this.sim.startNewRun();
        this.menuFocusIndex = 0;
        this.postTransitionGuardFrames = 2;
        this.pointerLockAttempted = false;
      } else {
        this.sim.saveToStorage();
        this.triggerReturnToLauncher();
      }
    }
  }

  private findSelectedTamedDino(selectionIndex: number): ArkSnapshot["dinos"][number] | null {
    let seen = 0;
    const dinos = this.lastSnapshot.dinos;
    for (let i = 0; i < dinos.length; i += 1) {
      const d = dinos[i];
      if (!d || !d.tamed || d.aiState === "dead") continue;
      if (seen === selectionIndex) {
        return d;
      }
      seen += 1;
    }
    return null;
  }

  private handleImplantInput(input: InputSnapshot): void {
    if (input.justPressed.pause || input.justPressed.cancel) {
      this.audio.playUiBack();
      this.sim.closeImplant();
      this.postTransitionGuardFrames = 2;
      this.pointerLockAttempted = false;
      return;
    }

    const implantTab = this.sim.getImplantTab();
    if (input.justPressed.bumperLeft || input.justPressed.bumperRight) {
      const curIdx = IMPLANT_TABS.indexOf(implantTab);
      const delta = input.justPressed.bumperRight ? 1 : -1;
      const nextTab =
        IMPLANT_TABS[(curIdx + delta + IMPLANT_TABS.length) % IMPLANT_TABS.length] ?? "craft";
      this.sim.setImplantTab(nextTab);
      this.audio.playUiMove();
      return;
    }

    // Xbox Gamepad & Keyboard Survivor Stat Point allocation (uses cached lastSnapshot: 0 extra getSnapshot calls)
    if (this.lastSnapshot.player.statPoints > 0) {
      if (input.justPressed.actionTertiary) {
        this.implantStatFocusIndex = (this.implantStatFocusIndex + 1) % ALL_PLAYER_STATS.length;
        this.hud.setImplantStatFocus(this.implantStatFocusIndex);
        this.audio.playUiMove();
        return;
      }
      if (
        input.justPressed.triggerLeft ||
        (implantTab !== "dinos" && input.justPressed.actionSecondary)
      ) {
        const stat = ALL_PLAYER_STATS[this.implantStatFocusIndex];
        if (stat && this.sim.allocateStat(stat)) {
          this.audio.playUiConfirm();
        } else {
          this.audio.playUiBack();
        }
        return;
      }
    }

    const rowStride = implantTab === "dinos" ? 1 : 3;
    const prevSel = this.sim.getImplantSelection();
    let moved = false;
    if (input.justPressed.left || input.justPressed.dpadLeft) {
      this.sim.setImplantSelection(prevSel - 1);
      moved = true;
    } else if (input.justPressed.right || input.justPressed.dpadRight) {
      this.sim.setImplantSelection(prevSel + 1);
      moved = true;
    } else if (input.justPressed.up || input.justPressed.dpadUp) {
      this.sim.setImplantSelection(prevSel - rowStride);
      moved = true;
    } else if (input.justPressed.down || input.justPressed.dpadDown) {
      this.sim.setImplantSelection(prevSel + rowStride);
      moved = true;
    }
    const currentSel = this.sim.getImplantSelection();
    if (moved && currentSel !== prevSel) {
      this.audio.playUiMove();
    }

    if (implantTab === "dinos" && input.justPressed.actionSecondary) {
      const target = this.findSelectedTamedDino(currentSel);
      if (target) {
        const curStanceIdx = DINO_STANCE_CYCLE.indexOf(target.stance);
        const nextStance =
          DINO_STANCE_CYCLE[(curStanceIdx + 1) % DINO_STANCE_CYCLE.length] ?? "neutral";
        if (this.sim.setDinoStance(target.id, nextStance)) {
          this.audio.playUiConfirm();
        }
      }
      return;
    }

    if (input.justPressed.confirm || input.justPressed.actionPrimary) {
      if (implantTab === "craft") {
        const recipe = CRAFT_RECIPES[currentSel];
        if (recipe) {
          const ok = this.sim.craftRecipe(recipe.id);
          if (ok) {
            if (isStructurePlacementRecipe(recipe.id)) {
              this.audio.playUiConfirm();
              this.postTransitionGuardFrames = 2;
              this.pointerLockAttempted = false;
            }
          } else {
            this.audio.playUiBack();
          }
        }
      } else if (implantTab === "engrams") {
        const spec = ENGRAM_SPECS[currentSel];
        if (spec) {
          if (!this.sim.unlockEngram(spec.id)) {
            this.audio.playUiBack();
          }
        }
      } else if (implantTab === "dinos") {
        const target = this.findSelectedTamedDino(currentSel);
        if (target) {
          const nextOrder = target.whistleOrder === "follow" ? "stay" : "follow";
          this.sim.commandDino(target.id, nextOrder);
          this.audio.playUiConfirm();
        }
      }
    }
  }

  private handleGameplayFrame(input: InputSnapshot, dtSeconds: number, guarded: boolean): void {
    // Pause / Cancel placement / Implant toggle
    const placementKind = this.sim.getPlacementKind();
    if (!guarded) {
      if (placementKind !== null && (input.justPressed.pause || input.justPressed.cancel)) {
        this.sim.cancelPlacement();
        this.postTransitionGuardFrames = 2;
        this.audio.playUiBack();
        return;
      }
      if (input.justPressed.pause) {
        this.sim.setPaused(true);
        this.menuFocusIndex = 0;
        this.postTransitionGuardFrames = 2;
        this.audio.playUiBack();
        return;
      }
      if (input.justPressed.dpadUp || input.justPressed.cancel) {
        this.sim.openImplant();
        this.hud.setImplantStatFocus(this.implantStatFocusIndex);
        this.postTransitionGuardFrames = 2;
        this.audio.playUiConfirm();
        return;
      }
    }

    const activeTool = this.sim.getActiveTool();
    const mounted = this.sim.getMountedDinoId() !== null;
    const canAimZoom =
      !mounted &&
      placementKind === null &&
      (activeTool === "tranq-bow" || activeTool === "slingshot");
    this.aimingDownSights = !guarded && canAimZoom && input.held.triggerLeft;

    const effectiveDt = this.frozen ? 0 : dtSeconds;
    const aimScale = this.aimingDownSights ? 0.6 : 1;
    const lookYawDelta =
      (this.pendingMouseYaw + input.aimX * STICK_YAW_SPEED * Math.max(effectiveDt, 0)) * aimScale;
    const lookPitchDelta =
      (this.pendingMousePitch - input.aimY * STICK_PITCH_SPEED * Math.max(effectiveDt, 0)) *
      aimScale;
    this.pendingMouseYaw = 0;
    this.pendingMousePitch = 0;

    let hotbarDelta = 0;
    let rotatePlacementDelta = 0;
    if (!guarded) {
      if (placementKind !== null) {
        if (
          input.justPressed.bumperRight ||
          input.justPressed.dpadRight ||
          input.justPressed.triggerLeft ||
          input.justPressed.actionSecondary
        ) {
          rotatePlacementDelta = 1;
        } else if (
          input.justPressed.bumperLeft ||
          input.justPressed.dpadLeft ||
          input.justPressed.actionTertiary
        ) {
          rotatePlacementDelta = -1;
        }
      } else {
        if (input.justPressed.bumperRight || input.justPressed.dpadRight) {
          hotbarDelta = 1;
        } else if (input.justPressed.dpadLeft) {
          hotbarDelta = -1;
        }
      }
    }

    // Conflict-free camera view chord (LB/Shift + DpadDown/3) without conflicting with Whistle
    const toggleCameraPressed = !guarded && input.held.bumperLeft && input.justPressed.dpadDown;
    const whistlePressed = !guarded && !toggleCameraPressed && input.justPressed.dpadDown;

    // Gate demolish strictly to structure prompts so Y/Q mounting or feeding narcotics never demolishes base structures
    const promptKind = this.lastSnapshot.prompt.kind;
    const canDemolishPrompt =
      !mounted &&
      placementKind === null &&
      (promptKind === "demolish-structure" ||
        (promptKind === "storage-box" &&
          this.lastSnapshot.prompt.secondaryLabel === "Demolish (50% Refund)"));

    const primaryBlocked = guarded || this.interactLockUntilRelease;
    const simInput: SimInputFrame = {
      moveX: input.moveX,
      moveY: input.moveY,
      lookYawDelta,
      lookPitchDelta,
      sprint: input.held.bumperLeft || input.held.stickLeft,
      jumpPressed: !guarded && (input.justPressed.actionPrimary || input.justPressed.confirm),
      primaryHeld: !primaryBlocked && input.held.triggerRight,
      primaryPressed: !primaryBlocked && input.justPressed.triggerRight,
      secondaryHeld: !guarded && placementKind === null && input.held.triggerLeft,
      secondaryPressed: !guarded && placementKind === null && input.justPressed.triggerLeft,
      interactPressed: !guarded && placementKind === null && input.justPressed.actionSecondary,
      mountOrNarcoticPressed:
        !guarded &&
        placementKind === null &&
        !canDemolishPrompt &&
        input.justPressed.actionTertiary,
      hotbarDelta,
      whistlePressed,
      rotatePlacementDelta,
      demolishPressed: !guarded && canDemolishPrompt && input.justPressed.actionTertiary,
      toggleCameraPressed,
    };

    if (!this.frozen && effectiveDt > 0) {
      this.sim.step(effectiveDt, simInput);
    } else {
      if (hotbarDelta !== 0) {
        const nextSlot =
          (this.sim.getSelectedSlot() + hotbarDelta + HOTBAR_SLOT_COUNT) % HOTBAR_SLOT_COUNT;
        this.sim.selectHotbarSlot(nextSlot);
      }
      if (rotatePlacementDelta !== 0) {
        this.sim.rotatePlacement(rotatePlacementDelta);
      }
      if (toggleCameraPressed) {
        this.sim.toggleCameraView();
      }
    }
  }

  private syncCamera(snapshot: ArkSnapshot, dtSeconds: number): void {
    const dt = Number.isFinite(dtSeconds) ? Math.max(0, Math.min(0.1, dtSeconds)) : 0;

    // 1. Title screen scenic framing across turquoise cove shoreline + palms + towering Obelisk
    if (snapshot.mode === "title") {
      this.chaseCamInitialized = false;
      if (!this.frozen && !this.debugPanelPaused) {
        this.titleOrbitPhase = (this.titleOrbitPhase + dt * 0.14) % (Math.PI * 200);
      }
      const camX = -14 + Math.sin(this.titleOrbitPhase) * 2.6;
      const camZ = -74 + Math.cos(this.titleOrbitPhase) * 1.6;
      const camY = Math.max(sampleTerrainHeight(camX, camZ) + 2.8, 5.0);
      this.camera.upVector.set(0, 1, 0);
      this.camera.position.set(camX, camY, camZ);
      this.camera.setTarget(SCRATCH_TITLE_TARGET);
      this.camera.fov = BASE_CAMERA_FOV;
      return;
    }

    // Update camera shake decay
    let shakePitch = 0;
    let shakeYaw = 0;
    let shakeRoll = 0;
    if (this.shakeTime > 0 && !this.frozen && snapshot.mode === "playing") {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const decay =
        this.shakeIntensity * (this.shakeTime > 0 ? Math.min(1, this.shakeTime * 5) : 0);
      const t = this.shakeTime * 46;
      shakePitch = Math.sin(t * 1.3) * decay;
      shakeYaw = Math.cos(t * 1.7) * decay * 0.7;
      shakeRoll = Math.sin(t * 2.1) * decay * 0.8;
      if (this.shakeTime === 0) {
        this.shakeIntensity = 0;
      }
    }

    // 2. Third-person mounted dinosaur chase camera
    const mountedId = snapshot.player.mountedDinoId;
    if (mountedId !== null) {
      const mount = snapshot.dinos.find((d) => d.id === mountedId);
      if (mount) {
        const spec = DINO_SPECIES_SPECS[mount.species];
        const yaw = snapshot.player.yaw;
        const clampedPitch = Math.max(-0.55, Math.min(0.45, snapshot.player.pitch));
        const pivotY = mount.y + spec.height * 0.68;
        const horizDist = spec.cameraDistance * Math.cos(clampedPitch);
        const desiredX = mount.x - Math.sin(yaw) * horizDist;
        const desiredZ = mount.z - Math.cos(yaw) * horizDist;
        const rawY =
          pivotY + spec.height * 0.36 - Math.sin(clampedPitch) * spec.cameraDistance * 0.6;
        const desiredY = Math.max(sampleTerrainHeight(desiredX, desiredZ) + 0.65, rawY);

        if (!this.chaseCamInitialized || dt <= 0) {
          this.chaseCamX = desiredX;
          this.chaseCamY = desiredY;
          this.chaseCamZ = desiredZ;
          this.chaseCamInitialized = true;
        } else {
          const alpha = Math.min(1, dt * 10);
          this.chaseCamX += (desiredX - this.chaseCamX) * alpha;
          this.chaseCamY += (desiredY - this.chaseCamY) * alpha;
          this.chaseCamZ += (desiredZ - this.chaseCamZ) * alpha;
          this.chaseCamY = Math.max(
            sampleTerrainHeight(this.chaseCamX, this.chaseCamZ) + 0.65,
            this.chaseCamY,
          );
        }

        const fovAlpha = dt <= 0 ? 1 : Math.min(1, dt * 8);
        this.currentFov += (MOUNTED_CAMERA_FOV - this.currentFov) * fovAlpha;
        this.camera.fov = this.currentFov;

        this.camera.upVector.set(0, 1, 0);
        this.camera.position.set(
          this.chaseCamX + shakeYaw * 2.2,
          this.chaseCamY + shakePitch * 2.2,
          this.chaseCamZ,
        );
        SCRATCH_CHASE_TARGET.set(
          mount.x + Math.sin(yaw) * 4.5,
          pivotY + 0.4,
          mount.z + Math.cos(yaw) * 4.5,
        );
        this.camera.setTarget(SCRATCH_CHASE_TARGET);
        return;
      }
    }

    // 3. Third-person on-foot over-the-shoulder chase camera
    if (snapshot.player.cameraView === "third-person") {
      const yaw = snapshot.player.yaw;
      const clampedPitch = Math.max(-0.55, Math.min(0.45, snapshot.player.pitch));
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);
      const pivotY = snapshot.player.y + 1.55;
      const horizDist = THIRD_PERSON_CAMERA_DIST * Math.cos(clampedPitch);
      const desiredX =
        snapshot.player.x - Math.sin(yaw) * horizDist + rightX * THIRD_PERSON_SHOULDER_OFFSET;
      const desiredZ =
        snapshot.player.z - Math.cos(yaw) * horizDist + rightZ * THIRD_PERSON_SHOULDER_OFFSET;
      const rawY = pivotY + 0.55 - Math.sin(clampedPitch) * THIRD_PERSON_CAMERA_DIST * 0.65;
      const desiredY = Math.max(sampleTerrainHeight(desiredX, desiredZ) + 0.65, rawY);

      if (!this.chaseCamInitialized || dt <= 0) {
        this.chaseCamX = desiredX;
        this.chaseCamY = desiredY;
        this.chaseCamZ = desiredZ;
        this.chaseCamInitialized = true;
      } else {
        const alpha = Math.min(1, dt * 12);
        this.chaseCamX += (desiredX - this.chaseCamX) * alpha;
        this.chaseCamY += (desiredY - this.chaseCamY) * alpha;
        this.chaseCamZ += (desiredZ - this.chaseCamZ) * alpha;
        this.chaseCamY = Math.max(
          sampleTerrainHeight(this.chaseCamX, this.chaseCamZ) + 0.65,
          this.chaseCamY,
        );
      }

      const targetFov =
        this.aimingDownSights && snapshot.mode === "playing" && snapshot.activeOverlay === "none"
          ? AIM_CAMERA_FOV
          : BASE_CAMERA_FOV;
      const fovAlpha = dt <= 0 ? 1 : Math.min(1, dt * 10);
      this.currentFov += (targetFov - this.currentFov) * fovAlpha;
      this.camera.fov = this.currentFov;

      this.camera.upVector.set(0, 1, 0);
      this.camera.position.set(
        this.chaseCamX + shakeYaw * 1.4,
        this.chaseCamY + shakePitch * 1.4,
        this.chaseCamZ,
      );
      SCRATCH_CHASE_TARGET.set(
        snapshot.player.x + Math.sin(yaw) * 4.2 + rightX * 0.25,
        pivotY + Math.sin(clampedPitch) * 1.4,
        snapshot.player.z + Math.cos(yaw) * 4.2 + rightZ * 0.25,
      );
      this.camera.setTarget(SCRATCH_CHASE_TARGET);
      return;
    }

    // 4. First-person on-foot camera
    this.chaseCamInitialized = false;
    const movedDist = Math.hypot(
      snapshot.player.x - this.prevPlayerX,
      snapshot.player.z - this.prevPlayerZ,
    );
    this.prevPlayerX = snapshot.player.x;
    this.prevPlayerZ = snapshot.player.z;

    let bobX = 0;
    let bobY = 0;
    if (
      snapshot.mode === "playing" &&
      snapshot.activeOverlay === "none" &&
      snapshot.player.onGround &&
      !this.frozen &&
      dt > 0
    ) {
      const speedEst = movedDist / Math.max(0.001, dt);
      if (speedEst > 0.35) {
        const freq = snapshot.player.sprinting ? 11.5 : 8.2;
        this.walkBobPhase = (this.walkBobPhase + dt * freq) % (Math.PI * 200);
        const speedRatio = Math.min(1, speedEst / 6.5);
        bobY = Math.sin(this.walkBobPhase * 2) * 0.032 * speedRatio;
        bobX = Math.cos(this.walkBobPhase) * 0.018 * speedRatio;
      }
    }

    const rightX = Math.cos(snapshot.player.yaw);
    const rightZ = -Math.sin(snapshot.player.yaw);
    const camX = snapshot.player.x + rightX * bobX;
    const camZ = snapshot.player.z + rightZ * bobX;
    const minY = sampleTerrainHeight(camX, camZ) + 0.55;
    const camY = Math.max(minY, snapshot.player.y + PLAYER_EYE_HEIGHT + bobY);

    const targetFov =
      this.aimingDownSights && snapshot.mode === "playing" && snapshot.activeOverlay === "none"
        ? AIM_CAMERA_FOV
        : BASE_CAMERA_FOV;
    const fovAlpha = dt <= 0 ? 1 : Math.min(1, dt * 10);
    this.currentFov += (targetFov - this.currentFov) * fovAlpha;
    this.camera.fov = this.currentFov;

    this.camera.position.set(camX, camY, camZ);
    this.camera.rotation.set(
      -snapshot.player.pitch + shakePitch,
      snapshot.player.yaw + shakeYaw,
      shakeRoll,
    );
  }

  private flushAndSync(dtSeconds = 0): void {
    if (this.disposed) {
      return;
    }

    const snap = this.sim.getSnapshot();
    this.lastSnapshot = snap;

    if (snap.mode !== this.lastMode) {
      this.lastMode = snap.mode;
      this.menuFocusIndex = 0;
    }

    if (snap.player.cameraView !== this.lastCameraView) {
      this.lastCameraView = snap.player.cameraView;
      this.chaseCamInitialized = false;
    }

    if (snap.mode !== "playing" || snap.activeOverlay !== "none") {
      this.aimingDownSights = false;
      this.releasePointerLock();
    }

    if (snap.worldRevision !== this.lastWorldRevision) {
      this.lastWorldRevision = snap.worldRevision;
      this.implantStatFocusIndex = 0;
      this.hud.setImplantStatFocus(0);
      this.titleOrbitPhase = 0;
      this.walkBobPhase = 0;
      this.shakeTime = 0;
      this.shakeIntensity = 0;
      this.chaseCamInitialized = false;
      this.prevPlayerX = snap.player.x;
      this.prevPlayerZ = snap.player.z;
    }

    const events = this.sim.drainEvents();
    if (events.length > 0) {
      this.dispatchEvents(events, snap);
    }

    const isTitle = snap.mode === "title";
    const musicActive =
      (snap.mode === "playing" || isTitle) && !this.frozen && !this.debugPanelPaused;
    this.audio.setMusicState(musicActive, snap.dayPhase, snap.inCombat, snap.nearObelisk, isTitle);
    this.syncEnvironmentAudio(snap);

    const renderDt = snap.mode === "paused" || this.frozen || this.debugPanelPaused ? 0 : dtSeconds;
    if (renderDt > 0) {
      this.elapsedSeconds += renderDt;
    }

    this.syncCamera(snap, renderDt);
    this.worldBuilder.sync(snap, this.elapsedSeconds);
    const hideViewmodel =
      snap.mode === "title" ||
      snap.player.mountedDinoId !== null ||
      snap.player.cameraView === "third-person";
    this.entities3d.sync(snap, this.elapsedSeconds, hideViewmodel);
    this.hud.update(snap, this.getActiveInputMode(), this.menuFocusIndex, this.audio.isMuted());
  }

  public update(dtSeconds: number): void {
    if (this.disposed) {
      return;
    }
    const safeDt = Number.isFinite(dtSeconds) ? Math.max(0, Math.min(0.1, dtSeconds)) : 0;
    const inputSnap = this.context.input.getSnapshot();

    if (
      inputSnap.justPressed.confirm ||
      inputSnap.justPressed.triggerRight ||
      inputSnap.justPressed.actionPrimary ||
      inputSnap.justPressed.actionSecondary
    ) {
      this.audio.unlock();
    }

    // Clear pointer-lock click latch ONLY after triggerRight is released
    if (this.interactLockUntilRelease && !inputSnap.held.triggerRight) {
      this.interactLockUntilRelease = false;
    }

    const guarded = this.postTransitionGuardFrames > 0;
    if (this.postTransitionGuardFrames > 0) {
      this.postTransitionGuardFrames -= 1;
    }

    if (!this.debugPanelPaused) {
      const mode = this.sim.getMode();
      if (mode === "title") {
        if (!guarded) {
          this.handleTitleInput(this.sim.getHasSavedRun(), inputSnap);
        }
      } else if (mode === "paused") {
        if (!guarded) {
          this.handlePauseInput(inputSnap);
        }
      } else if (mode === "dead") {
        if (!guarded) {
          this.handleDeathInput(inputSnap);
        }
      } else if (mode === "ascended") {
        if (!guarded) {
          this.handleAscendedInput(inputSnap);
        }
      } else if (this.sim.getActiveOverlay() === "implant") {
        if (!guarded) {
          this.handleImplantInput(inputSnap);
        }
      } else {
        this.handleGameplayFrame(inputSnap, safeDt, guarded);
      }
    }

    this.flushAndSync(safeDt);
  }

  public resize(width: number, height: number): void {
    if (this.disposed) {
      return;
    }
    this.hud.resize(width, height);
  }

  public getCamera(): CameraDebugState {
    return {
      x: Number(this.camera.position.x.toFixed(2)),
      y: Number(this.camera.position.y.toFixed(2)),
      z: Number(this.camera.position.z.toFixed(2)),
      yaw: Number(this.camera.rotation.y.toFixed(3)),
      pitch: Number((-this.camera.rotation.x).toFixed(3)),
      fov: Number(this.camera.fov.toFixed(3)),
    };
  }

  private ensurePlayingMode(): void {
    const mode = this.sim.getMode();
    if (mode === "title" || mode === "dead" || mode === "ascended") {
      this.sim.startNewRun();
    } else if (mode === "paused") {
      this.sim.setPaused(false);
    }
  }

  private findNearestDinoId(filter?: (d: ArkSnapshot["dinos"][number]) => boolean): string | null {
    const snap = this.sim.getSnapshot();
    let bestId: string | null = null;
    let bestDist = Infinity;
    for (const d of snap.dinos) {
      if (d.aiState === "dead" || d.id === snap.player.mountedDinoId) {
        continue;
      }
      if (filter && !filter(d)) {
        continue;
      }
      const dist = Math.hypot(d.x - snap.player.x, d.z - snap.player.z);
      if (dist < bestDist) {
        bestDist = dist;
        bestId = d.id;
      }
    }
    return bestId;
  }

  private teleportPlayer(targetOrX: unknown, z?: unknown, yaw?: unknown, pitch?: unknown): boolean {
    if (typeof targetOrX === "string") {
      const preset = TELEPORT_PRESETS[targetOrX];
      if (!preset) {
        return false;
      }
      this.ensurePlayingMode();
      this.sim.closeImplant();
      this.sim.setPlayerPose(preset.x, null, preset.z, preset.yaw, preset.pitch);
      this.flushAndSync(0);
      return true;
    }
    if (typeof targetOrX === "number" && Number.isFinite(targetOrX)) {
      const p = this.sim.getSnapshot().player;
      const tz = typeof z === "number" && Number.isFinite(z) ? z : p.z;
      const tyaw = typeof yaw === "number" && Number.isFinite(yaw) ? yaw : p.yaw;
      const tpitch = typeof pitch === "number" && Number.isFinite(pitch) ? pitch : p.pitch;
      this.ensurePlayingMode();
      this.sim.closeImplant();
      this.sim.setPlayerPose(targetOrX, null, tz, tyaw, tpitch);
      this.flushAndSync(0);
      return true;
    }
    return false;
  }

  private createDebugHandle(): GameDebugHandle {
    const applyPose = (
      x: unknown,
      y: unknown,
      z: unknown,
      yaw?: unknown,
      pitch?: unknown,
    ): void => {
      const p = this.sim.getSnapshot().player;
      this.sim.setPlayerPose(
        typeof x === "number" && Number.isFinite(x) ? x : p.x,
        typeof y === "number" && Number.isFinite(y) ? y : null,
        typeof z === "number" && Number.isFinite(z) ? z : p.z,
        typeof yaw === "number" && Number.isFinite(yaw) ? yaw : p.yaw,
        typeof pitch === "number" && Number.isFinite(pitch) ? pitch : p.pitch,
      );
      this.flushAndSync(0);
    };

    const applyTime = (minutes: unknown): void => {
      if (typeof minutes === "number" && Number.isFinite(minutes)) {
        this.sim.setTimeMinutes(minutes);
        this.flushAndSync(0);
      }
    };

    const applyPaused = (paused: unknown): void => {
      if (typeof paused === "boolean") {
        if (paused) {
          this.ensurePlayingMode();
        }
        this.sim.setPaused(paused);
        this.flushAndSync(0);
      }
    };

    const clearToastsAction = (): void => {
      this.sim.clearToast();
      this.sim.clearHarvestFeed();
      this.flushAndSync(0);
    };

    const stepOneFrame = (dt?: unknown): void => {
      const stepDt =
        typeof dt === "number" && Number.isFinite(dt) && dt > 0 ? dt : FIXED_STEP_SECONDS;
      const prevFrozen = this.frozen;
      const prevDebugPaused = this.debugPanelPaused;
      this.frozen = false;
      this.debugPanelPaused = false;
      try {
        this.update(stepDt);
      } finally {
        this.frozen = prevFrozen;
        this.debugPanelPaused = prevDebugPaused;
      }
    };

    return {
      gameId: GAME_ID,
      title: GAME_TITLE,
      onPanelOpenChange: (open: boolean) => {
        this.debugPanelPaused = open;
        if (open) {
          this.releasePointerLock();
        }
        this.flushAndSync(0);
      },
      controls: [
        {
          kind: "toggle",
          id: "freezeSim",
          label: "Freeze Simulation",
          get: () => this.frozen,
          set: (value) => {
            this.frozen = value;
            this.flushAndSync(0);
          },
        },
        {
          kind: "action",
          id: "stepFrame",
          label: "Step Frame",
          run: () => {
            stepOneFrame(FIXED_STEP_SECONDS);
          },
        },
        {
          kind: "action",
          id: "togglePause",
          label: "Toggle Pause",
          run: () => {
            const mode = this.sim.getMode();
            if (mode === "playing") {
              this.sim.setPaused(true);
            } else if (mode === "paused") {
              this.sim.setPaused(false);
            }
            this.flushAndSync(0);
          },
        },
        {
          kind: "action",
          id: "grantStarterKit",
          label: "Grant Starter Kit",
          run: () => {
            this.ensurePlayingMode();
            this.sim.grantStarterKit();
            this.flushAndSync(0);
          },
        },
        {
          kind: "action",
          id: "toggleCameraView",
          label: "Toggle 1P / 3P Camera",
          run: () => {
            this.sim.toggleCameraView();
            this.chaseCamInitialized = false;
            this.flushAndSync(0);
          },
        },
        {
          kind: "action",
          id: "resetRun",
          label: "Reset Run",
          run: () => {
            this.sim.resetRun();
            this.flushAndSync(0);
          },
        },
        {
          kind: "action",
          id: "returnToLauncher",
          label: "Return to Launcher",
          run: () => {
            this.triggerReturnToLauncher();
          },
        },
      ],
      actions: {
        freezeSim: (enabled?: unknown) => {
          this.frozen = typeof enabled === "boolean" ? enabled : !this.frozen;
          this.flushAndSync(0);
        },
        stepFrame: (dt?: unknown) => {
          stepOneFrame(dt);
        },
        startGame: () => {
          this.sim.startNewRun();
          this.menuFocusIndex = 0;
          this.flushAndSync(0);
        },
        setPose: applyPose,
        setPlayerPose: applyPose,
        teleport: (targetOrX: unknown, z?: unknown, yaw?: unknown, pitch?: unknown) => {
          return this.teleportPlayer(targetOrX, z, yaw, pitch);
        },
        setTime: applyTime,
        setTimeOfDay: applyTime,
        setWeather: (weather: unknown) => {
          if (isWeatherKind(weather)) {
            this.sim.setWeather(weather);
            this.flushAndSync(0);
            return true;
          }
          return false;
        },
        setCameraView: (view: unknown) => {
          if (!isCameraViewMode(view)) {
            return false;
          }
          if (this.lastSnapshot.player.cameraView !== view) {
            this.sim.toggleCameraView();
            this.chaseCamInitialized = false;
          }
          this.flushAndSync(0);
          return true;
        },
        toggleCameraView: () => {
          const next = this.sim.toggleCameraView();
          this.chaseCamInitialized = false;
          this.flushAndSync(0);
          return next;
        },
        allocateStat: (stat: unknown) => {
          if (!isPlayerStatKey(stat)) {
            return false;
          }
          const ok = this.sim.allocateStat(stat);
          this.flushAndSync(0);
          return ok;
        },
        setDinoStance: (dinoId: unknown, stance: unknown) => {
          if (typeof dinoId !== "string" || !isDinoStance(stance)) {
            return false;
          }
          const ok = this.sim.setDinoStance(dinoId, stance);
          this.flushAndSync(0);
          return ok;
        },
        summonBoss: () => {
          this.ensurePlayingMode();
          const ok = this.sim.summonObeliskGuardian();
          this.flushAndSync(0);
          return ok;
        },
        toggleAudioMute: () => {
          const next = !this.audio.isMuted();
          this.audio.setMuted(next);
          this.flushAndSync(0);
          return next;
        },
        setAudioMuted: (muted: unknown) => {
          const next = Boolean(muted);
          this.audio.setMuted(next);
          this.flushAndSync(0);
          return next;
        },
        selectSlot: (index: unknown) => {
          if (typeof index !== "number" || !Number.isFinite(index)) {
            return false;
          }
          const wrapped =
            ((Math.trunc(index) % HOTBAR_SLOT_COUNT) + HOTBAR_SLOT_COUNT) % HOTBAR_SLOT_COUNT;
          this.sim.selectHotbarSlot(wrapped);
          this.flushAndSync(0);
          return true;
        },
        setPaused: applyPaused,
        setPause: applyPaused,
        togglePause: () => {
          const mode = this.sim.getMode();
          if (mode === "playing") {
            this.sim.setPaused(true);
          } else if (mode === "paused") {
            this.sim.setPaused(false);
          }
          this.flushAndSync(0);
        },
        setInputMode: (mode: unknown) => {
          if (mode === "xbox" || mode === "gamepad") {
            this.debugInputModeOverride = "xbox";
          } else if (mode === "keyboard-mouse" || mode === "keyboard") {
            this.debugInputModeOverride = "keyboard-mouse";
          } else {
            this.debugInputModeOverride = null;
          }
          this.flushAndSync(0);
        },
        openImplant: (tab?: unknown) => {
          this.ensurePlayingMode();
          this.sim.openImplant(isImplantTab(tab) ? tab : undefined);
          this.hud.setImplantStatFocus(this.implantStatFocusIndex);
          this.flushAndSync(0);
        },
        closeImplant: () => {
          this.sim.closeImplant();
          this.flushAndSync(0);
        },
        grantStarterKit: () => {
          this.ensurePlayingMode();
          this.sim.grantStarterKit();
          this.flushAndSync(0);
        },
        spawnDino: (
          species?: unknown,
          x?: unknown,
          z?: unknown,
          knockedOut?: unknown,
          tamed?: unknown,
        ) => {
          this.ensurePlayingMode();
          const sp: DinoSpeciesId = isDinoSpecies(species) ? species : "parasaur";
          const id = this.sim.spawnOrFocusDino(sp, {
            ...(typeof x === "number" && Number.isFinite(x) ? { x } : {}),
            ...(typeof z === "number" && Number.isFinite(z) ? { z } : {}),
            ...(knockedOut === true ? { knockedOut: true } : {}),
            ...(tamed === true ? { tamed: true, saddled: true } : {}),
          });
          this.flushAndSync(0);
          return id;
        },
        knockoutNearest: () => {
          this.ensurePlayingMode();
          const id = this.findNearestDinoId((d) => !d.tamed);
          const ok = id !== null ? this.sim.knockOutDino(id) : false;
          this.flushAndSync(0);
          return ok;
        },
        tameNearest: () => {
          this.ensurePlayingMode();
          const id = this.findNearestDinoId((d) => !d.tamed);
          const ok = id !== null ? this.sim.tameDino(id) : false;
          this.flushAndSync(0);
          return ok;
        },
        mountNearest: () => {
          this.ensurePlayingMode();
          const id = this.findNearestDinoId((d) => DINO_SPECIES_SPECS[d.species].rideable);
          if (!id) {
            return false;
          }
          this.sim.grantStarterKit();
          this.sim.tameDino(id);
          const ok = this.sim.mountDino(id);
          this.chaseCamInitialized = false;
          this.flushAndSync(0);
          return ok;
        },
        setupTameScene: (species?: unknown) => {
          this.ensurePlayingMode();
          this.sim.closeImplant();
          this.sim.dismountDino();
          this.sim.grantStarterKit();
          this.sim.selectHotbarSlot(3);
          this.sim.setTimeMinutes(570);
          this.sim.setPlayerPose(-8.6, null, -59.8, 0.22, -0.14);
          const sp: DinoSpeciesId = isDinoSpecies(species) ? species : "parasaur";
          const id = this.sim.spawnOrFocusDino(sp, {
            x: -7.8,
            z: -56.4,
            yaw: -1.15,
            knockedOut: true,
          });
          this.sim.placeStructureDirect("campfire", -10.8, -56.2, 0);
          this.sim.clearToast();
          this.sim.clearHarvestFeed();
          this.sim.resetVisualPhase();
          this.flushAndSync(0);
          return id;
        },
        setupMountedScene: (species?: unknown) => {
          this.ensurePlayingMode();
          this.sim.closeImplant();
          this.sim.dismountDino();
          this.sim.grantStarterKit();
          this.sim.setTimeMinutes(600);
          const sp: DinoSpeciesId =
            isDinoSpecies(species) && DINO_SPECIES_SPECS[species].rideable ? species : "trike";
          const id = this.sim.spawnOrFocusDino(sp, {
            x: 0,
            z: 12,
            yaw: 0,
            tamed: true,
            saddled: true,
          });
          this.sim.mountDino(id);
          this.sim.setPlayerPose(0, null, 12, 0, 0.06);
          this.sim.clearToast();
          this.sim.clearHarvestFeed();
          this.sim.resetVisualPhase();
          this.chaseCamInitialized = false;
          this.flushAndSync(0);
          return id;
        },
        setupNightCampScene: () => {
          this.ensurePlayingMode();
          this.sim.closeImplant();
          this.sim.dismountDino();
          this.sim.grantStarterKit();
          this.sim.selectHotbarSlot(4);
          this.sim.setTimeMinutes(1350);
          this.sim.placeStructureDirect("thatch-hut", -4.4, -55.2, 0.52);
          this.sim.placeStructureDirect("campfire", 0.3, -55.8, 0);
          this.sim.setPlayerPose(-0.6, null, -62.0, 0.03, 0.05);
          this.sim.clearToast();
          this.sim.clearHarvestFeed();
          this.sim.resetVisualPhase();
          this.flushAndSync(0);
        },
        triggerAscension: () => {
          this.ensurePlayingMode();
          this.sim.triggerAscension();
          this.flushAndSync(0);
        },
        triggerDeath: () => {
          this.ensurePlayingMode();
          this.sim.triggerDeath();
          this.flushAndSync(0);
        },
        clearToast: clearToastsAction,
        clearToasts: clearToastsAction,
        resetVisualPhase: () => {
          this.titleOrbitPhase = 0;
          this.walkBobPhase = 0;
          this.shakeTime = 0;
          this.shakeIntensity = 0;
          this.elapsedSeconds = 0;
          this.sim.resetVisualPhase();
          this.flushAndSync(0);
        },
        resetRun: () => {
          this.sim.resetRun();
          this.flushAndSync(0);
        },
        returnToLauncher: () => {
          this.triggerReturnToLauncher();
        },
      },
      getState: () => {
        const snap = this.sim.getSnapshot();
        return {
          runtime: "babylon",
          mode: snap.mode,
          isPaused: snap.mode === "paused",
          frozen: this.frozen,
          debugPanelPaused: this.debugPanelPaused,
          activeOverlay: snap.activeOverlay,
          implantTab: snap.implantTab,
          day: snap.day,
          timeMinutes: Number(snap.timeMinutes.toFixed(1)),
          dayPhase: snap.dayPhase,
          biome: snap.biome,
          weather: snap.weather,
          cameraView: snap.player.cameraView,
          modelsReady: this.catalog.areModelsReady(),
          loadedModels: this.catalog.getLoadedCount(),
          totalModels: this.catalog.getTotalCount(),
          activeLights: this.worldBuilder.getActiveLightCount(),
          drawCalls: this.getDrawCallCount(),
          activeMeshCount: this.getActiveMeshCount(),
          meshCount: this.scene.meshes.length,
          materialCount: this.scene.materials.length,
          audioMuted: this.audio.isMuted(),
          audioLoadedClips: this.audio.getLoadedClipCount(),
          audioTotalClips: this.audio.getTotalClipCount(),
          bossActive: snap.boss.active,
          bossDefeated: snap.boss.defeated,
          pointerLocked: this.isPointerLocked(),
          inputMode: this.getActiveInputMode(),
          selectedSlot: snap.player.selectedSlot,
          worldRevision: snap.worldRevision,
          level: snap.player.level,
          xp: snap.player.xp,
          dinosTamed: snap.stats.dinosTamed,
          artifacts: snap.milestones.artifactsCollected,
          mountedDinoId: snap.player.mountedDinoId,
          focusedDinoId: snap.focusedDinoId,
          camera: this.getCamera(),
          player: {
            x: Number(snap.player.x.toFixed(2)),
            y: Number(snap.player.y.toFixed(2)),
            z: Number(snap.player.z.toFixed(2)),
            yaw: Number(snap.player.yaw.toFixed(3)),
            pitch: Number(snap.player.pitch.toFixed(3)),
            hp: Math.round(snap.player.hp),
            stamina: Math.round(snap.player.stamina),
            food: Math.round(snap.player.food),
            water: Math.round(snap.player.water),
            temperatureC: snap.player.temperatureC,
            nearFire: snap.player.nearFire,
            sheltered: snap.player.sheltered,
          },
        };
      },
    };
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.debugPanelPaused = false;
    this.frozen = false;

    if (typeof this.canvas.removeEventListener === "function") {
      this.canvas.removeEventListener("mousedown", this.handleCanvasMouseDown);
      this.canvas.removeEventListener("click", this.handleCanvasClick);
      this.canvas.removeEventListener("wheel", this.handleCanvasWheel);
    }
    if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("pointerlockchange", this.handlePointerLockChange);
      document.removeEventListener("pointerlockerror", this.handlePointerLockError);
      document.removeEventListener("mousemove", this.handleDocumentMouseMove);
    }

    this.releasePointerLock();
    this.context.input.setMouseRightAsTriggerLeft?.(true);
    this.canvas.style.cursor = "default";
    this.container.style.cursor = "default";
    this.context.debug?.unregister(GAME_ID);

    this.audio.dispose();
    this.hud.dispose();
    this.entities3d.dispose();
    this.worldBuilder.dispose();
    this.catalog.dispose();
    this.sceneInstrumentation.dispose();
    this.camera.dispose();
  }
}
