import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import type { GameDebugHandle } from "../../shared/debug.ts";
import type { InputSnapshot } from "../../shared/input.ts";
import type { StorageLike } from "../../shared/storage.ts";
import type { CustomGameContext } from "../../shared/types.ts";
import { HellbreakerAudio } from "./audio.ts";
import { GAME_ID, PLAYER_EYE_HEIGHT, PLAYER_MAX_HP, TOTAL_WAVES } from "./constants.ts";
import { HellbreakerHud } from "./hud.ts";
import { EMPTY_FRAME_INPUT, HellbreakerSimulation } from "./simulation.ts";
import { loadHellbreakerRecords, saveHellbreakerRun } from "./storage.ts";
import type {
  EnemyAiState,
  EnemyKind,
  FrameInput,
  GameMode,
  HellbreakerDebugState,
  HellbreakerHudActions,
  HellbreakerHudRenderState,
  HellbreakerRecords,
  HudMenuNavInput,
  InputMode,
  ProjectileKind,
  SimEvent,
  SimSnapshot,
} from "./types.ts";
import { HellbreakerWorldRenderer } from "./worldRenderer.ts";

const FIXED_STEP_SECONDS = 1 / 60;
const MOUSE_LOOK_SENSITIVITY = 0.0024;
const STICK_YAW_SPEED = 2.6;
const STICK_PITCH_SPEED = 1.9;
const MAX_MOUSE_DELTA_PX = 160;
const WAVE_BANNER_DURATION_SEC = 2.6;
const TOAST_DURATION_SEC = 2.2;
const EMPTY_EVENTS: readonly SimEvent[] = [];

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

const VALID_GAME_MODES: readonly GameMode[] = ["title", "playing", "paused", "victory", "defeat"];
const VALID_ENEMY_KINDS: readonly EnemyKind[] = ["imp-stalker", "hell-knight"];
const VALID_ENEMY_AI_STATES: readonly EnemyAiState[] = [
  "idle",
  "advance",
  "windup-green",
  "windup-red",
  "attack",
  "staggered",
  "embedded",
  "dead",
];
const VALID_PROJECTILE_KINDS: readonly ProjectileKind[] = [
  "green-surge",
  "red-fire",
  "reflected-surge",
];

function isGameMode(value: unknown): value is GameMode {
  return typeof value === "string" && (VALID_GAME_MODES as readonly string[]).includes(value);
}

function isEnemyKind(value: unknown): value is EnemyKind {
  return typeof value === "string" && (VALID_ENEMY_KINDS as readonly string[]).includes(value);
}

function isEnemyAiState(value: unknown): value is EnemyAiState {
  return typeof value === "string" && (VALID_ENEMY_AI_STATES as readonly string[]).includes(value);
}

function isProjectileKind(value: unknown): value is ProjectileKind {
  return typeof value === "string" && (VALID_PROJECTILE_KINDS as readonly string[]).includes(value);
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function applyStickCurve(raw: number): number {
  const mag = Math.min(1, Math.abs(raw));
  if (mag <= 0) {
    return 0;
  }
  return Math.sign(raw) * Math.pow(mag, 1.35);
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
    // Ignore pointer lock errors in headless contexts
  }
}

export interface HellbreakerSceneControllerOptions {
  readonly scene: Scene;
  readonly canvas: HTMLCanvasElement;
  readonly container: HTMLElement;
  readonly context: CustomGameContext;
  readonly fittedWidth: number;
  readonly fittedHeight: number;
  readonly storage?: StorageLike | null;
  readonly startInTitle?: boolean;
}

export class HellbreakerSceneController {
  public readonly camera: UniversalCamera;
  public readonly sim: HellbreakerSimulation;
  public readonly worldRenderer: HellbreakerWorldRenderer;
  public readonly hud: HellbreakerHud;
  public readonly audio: HellbreakerAudio;

  private readonly canvas: HTMLCanvasElement;
  private readonly container: HTMLElement;
  private readonly context: CustomGameContext;
  private readonly storage: StorageLike | null | undefined;

  private records: HellbreakerRecords;
  private persistedWorldRevision = -1;

  // Debug & lifecycle state
  private frozen = false;
  private godMode = false;
  private debugPanelPaused = false;
  private debugInputModeOverride: InputMode | null = null;
  private returnedToLauncher = false;
  private disposed = false;

  // Pointer-lock & input guardrails
  private wasPointerLocked = false;
  private intentionalPointerUnlock = false;
  private pointerLockBlocked = false;
  private fireLatchUntilRelease = false;
  private suppressNextPauseToggle = false;
  private postResumeGuardFrames = 0;
  private pendingMouseYaw = 0;
  private pendingMousePitch = 0;

  // Ephemeral HUD banners
  private waveBannerText: string | null = null;
  private waveBannerTimer = 0;
  private toastText: string | null = null;
  private toastTimer = 0;

  // Reusable per-frame scratch wrappers (zero-alloc 60 FPS hot loop)
  private readonly scratchFrameInput: Mutable<FrameInput> = { ...EMPTY_FRAME_INPUT };
  private readonly scratchMenuNav: Mutable<HudMenuNavInput> = {
    up: false,
    down: false,
    left: false,
    right: false,
    confirm: false,
    cancel: false,
  };
  private readonly scratchHudState: Mutable<HellbreakerHudRenderState>;

  // Bound DOM listeners (strictly detached in dispose())
  private readonly handleCanvasMouseDown: (event: MouseEvent) => void;
  private readonly handleCanvasClick: () => void;
  private readonly handlePointerLockChange: () => void;
  private readonly handlePointerLockError: () => void;
  private readonly handleDocumentMouseMove: (event: MouseEvent) => void;

  constructor(options: HellbreakerSceneControllerOptions) {
    this.canvas = options.canvas;
    this.container = options.container;
    this.context = options.context;
    this.storage = options.storage;

    // Bind RMB to triggerLeft (Shield Saw Block / Parry) and restore on dispose
    this.context.input.setMouseRightAsTriggerLeft?.(true);

    // 1. UniversalCamera with default Babylon camera inputs disabled (100% routed via SharedInput)
    this.camera = new UniversalCamera(
      "hellbreaker-camera",
      new Vector3(0, PLAYER_EYE_HEIGHT, 11),
      options.scene,
    );
    this.camera.inputs.clear();
    this.camera.updateUpVectorFromRotation = true;
    options.scene.activeCamera = this.camera;

    // 2. Load persistence, simulation, world renderer, audio & HUD
    this.records = loadHellbreakerRecords(this.storage);
    const startPlaying = options.startInTitle === false;
    this.sim = new HellbreakerSimulation(startPlaying);
    this.worldRenderer = new HellbreakerWorldRenderer(options.scene, this.camera);
    this.audio = new HellbreakerAudio(this.context.getAudioContext);
    this.audio.setCombatActive(startPlaying);
    this.scratchHudState = {
      snapshot: this.sim.getLiveView(),
      inputMode: "keyboard-mouse",
      records: this.records,
      pointerLocked: false,
      muted: false,
      waveBannerText: null,
      waveBannerTimer: 0,
      toastText: null,
    };

    const hudActions: HellbreakerHudActions = {
      onStartRun: () => {
        this.audio.unlock();
        this.audio.playUiConfirm();
        this.startNewRunFlow();
      },
      onResume: () => {
        this.audio.unlock();
        this.audio.playUiConfirm();
        this.resumeFromPause();
      },
      onRestart: () => {
        this.audio.unlock();
        this.audio.playUiConfirm();
        this.startNewRunFlow();
      },
      onReturnToTitle: () => {
        this.audio.unlock();
        this.audio.playUiCancel();
        this.returnToTitleFlow();
      },
      onReturnToLauncher: () => {
        this.audio.unlock();
        this.audio.playUiCancel();
        this.triggerReturnToLauncher();
      },
      onToggleMute: () => {
        this.audio.unlock();
        const nextMuted = !this.audio.isMuted();
        this.audio.setMuted(nextMuted);
        if (!nextMuted) {
          this.audio.playUiMove();
        }
        this.syncHudOnly();
      },
    };
    this.hud = new HellbreakerHud(options.container, hudActions);
    this.hud.resize(options.fittedWidth, options.fittedHeight);

    this.wasPointerLocked = this.isPointerLocked();

    // 3. Pointer lock & locked mouse look listeners
    this.handleCanvasMouseDown = (event: MouseEvent): void => {
      if (event.button !== 0 || !this.canAcquirePointerLock()) {
        return;
      }
      this.audio.unlock();
      if (
        !this.pointerLockBlocked &&
        typeof document !== "undefined" &&
        document.pointerLockElement !== this.canvas &&
        typeof this.canvas.requestPointerLock === "function"
      ) {
        // Latch fire on the lock-acquiring click until LMB is released so clicking to lock never misfires
        this.fireLatchUntilRelease = true;
      }
    };

    this.handleCanvasClick = (): void => {
      if (!this.canAcquirePointerLock()) {
        return;
      }
      this.audio.unlock();
      this.requestCanvasPointerLock();
    };

    this.handlePointerLockError = (): void => {
      this.pointerLockBlocked = true;
      this.fireLatchUntilRelease = false;
    };

    this.handlePointerLockChange = (): void => {
      const locked = this.isPointerLocked();
      if (this.wasPointerLocked && !locked) {
        const shouldIgnore =
          this.intentionalPointerUnlock ||
          this.debugPanelPaused ||
          this.frozen ||
          this.sim.getMode() !== "playing";
        this.intentionalPointerUnlock = false;
        if (!shouldIgnore) {
          this.sim.setMode("paused");
          this.audio.setCombatActive(false);
          this.suppressNextPauseToggle = true;
          this.pendingMouseYaw = 0;
          this.pendingMousePitch = 0;
          this.syncPresentation(0, EMPTY_EVENTS);
        }
      } else if (locked) {
        this.intentionalPointerUnlock = false;
        this.pointerLockBlocked = false;
        this.syncHudOnly();
      }
      this.wasPointerLocked = locked;
    };

    this.handleDocumentMouseMove = (event: MouseEvent): void => {
      if (
        !this.isPointerLocked() ||
        this.debugPanelPaused ||
        this.frozen ||
        this.sim.getMode() !== "playing"
      ) {
        return;
      }
      const dx = event.movementX;
      const dy = event.movementY;
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
        return;
      }
      this.pendingMouseYaw +=
        clamp(dx, -MAX_MOUSE_DELTA_PX, MAX_MOUSE_DELTA_PX) * MOUSE_LOOK_SENSITIVITY;
      this.pendingMousePitch +=
        clamp(dy, -MAX_MOUSE_DELTA_PX, MAX_MOUSE_DELTA_PX) * MOUSE_LOOK_SENSITIVITY;
    };

    if (typeof this.canvas.addEventListener === "function") {
      this.canvas.addEventListener("mousedown", this.handleCanvasMouseDown);
      this.canvas.addEventListener("click", this.handleCanvasClick);
    }
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("pointerlockchange", this.handlePointerLockChange);
      document.addEventListener("pointerlockerror", this.handlePointerLockError);
      document.addEventListener("mousemove", this.handleDocumentMouseMove);
    }

    // 4. Register GameDebugHandle
    this.context.debug?.register(this.createDebugHandle());

    // 5. Initial synchronous presentation sync
    const initEvents = this.sim.consumeEvents();
    this.handleSimEvents(initEvents);
    this.syncPresentation(0, initEvents);
  }

  private isPointerLocked(): boolean {
    return typeof document !== "undefined" && document.pointerLockElement === this.canvas;
  }

  private canAcquirePointerLock(): boolean {
    return this.sim.getMode() === "playing" && !this.debugPanelPaused && !this.frozen;
  }

  private getActiveInputMode(): InputMode {
    if (this.debugInputModeOverride !== null) {
      return this.debugInputModeOverride;
    }
    const activeBinding = this.context.input.getLastActiveBinding?.();
    if (activeBinding) {
      return activeBinding.kind === "gamepad" ? "gamepad" : "keyboard-mouse";
    }
    return this.context.input.getSnapshot().gamepadConnected ? "gamepad" : "keyboard-mouse";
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
      if (!this.pointerLockBlocked) {
        this.fireLatchUntilRelease = true;
      }
      try {
        const result: unknown = this.canvas.requestPointerLock();
        if (result && typeof (result as Promise<void>).then === "function") {
          void (result as Promise<void>).then(
            () => {
              if (this.disposed) {
                return;
              }
              this.pointerLockBlocked = false;
            },
            () => {
              if (this.disposed) {
                return;
              }
              this.pointerLockBlocked = true;
              this.fireLatchUntilRelease = false;
            },
          );
        }
      } catch {
        this.pointerLockBlocked = true;
        this.fireLatchUntilRelease = false;
      }
    }
  }

  private latchIfTriggerHeld(): void {
    if (this.context.input.getSnapshot().held.triggerRight) {
      this.fireLatchUntilRelease = true;
    }
  }

  private persistCurrentRun(victory: boolean): void {
    const snap = this.sim.getLiveView();
    if (this.persistedWorldRevision === snap.worldRevision) {
      return;
    }
    if (!victory && snap.score === 0 && snap.parriesCount === 0 && snap.enemiesKilled === 0) {
      return;
    }
    this.persistedWorldRevision = snap.worldRevision;
    this.records = saveHellbreakerRun(
      {
        score: snap.score,
        wave: snap.wave,
        victory,
        elapsedSec: snap.elapsedSec,
        parries: snap.parriesCount,
      },
      this.storage,
    );
  }

  private startNewRunFlow(): void {
    this.persistCurrentRun(this.sim.getMode() === "victory");
    this.hud.setControlsGuideOpen(false);
    this.waveBannerText = null;
    this.waveBannerTimer = 0;
    this.toastText = null;
    this.toastTimer = 0;
    this.pendingMouseYaw = 0;
    this.pendingMousePitch = 0;
    this.postResumeGuardFrames = 1;
    this.latchIfTriggerHeld();

    this.sim.resetRun(true);
    this.audio.setCombatActive(true);
    const events = this.sim.consumeEvents();
    this.handleSimEvents(events);
    this.syncPresentation(0, events);
  }

  private resumeFromPause(): void {
    this.hud.setControlsGuideOpen(false);
    this.pendingMouseYaw = 0;
    this.pendingMousePitch = 0;
    this.postResumeGuardFrames = 1;
    this.latchIfTriggerHeld();
    this.sim.setMode("playing");
    this.audio.setCombatActive(true);
    this.syncPresentation(0, EMPTY_EVENTS);
  }

  private returnToTitleFlow(): void {
    this.persistCurrentRun(this.sim.getMode() === "victory");
    this.hud.setControlsGuideOpen(false);
    this.releasePointerLock();
    this.waveBannerText = null;
    this.waveBannerTimer = 0;
    this.toastText = null;
    this.toastTimer = 0;
    this.pendingMouseYaw = 0;
    this.pendingMousePitch = 0;

    this.sim.resetRun(false);
    this.audio.setCombatActive(false);
    const events = this.sim.consumeEvents();
    this.syncPresentation(0, events);
  }

  private triggerReturnToLauncher(): void {
    if (this.returnedToLauncher) {
      return;
    }
    this.returnedToLauncher = true;
    this.persistCurrentRun(this.sim.getMode() === "victory");
    this.releasePointerLock();
    this.audio.setCombatActive(false);
    this.context.returnToLauncher();
  }

  private setToast(text: string): void {
    this.toastText = text;
    this.toastTimer = TOAST_DURATION_SEC;
  }

  private handleSimEvents(events: readonly SimEvent[]): void {
    if (events.length === 0) {
      return;
    }

    this.audio.handleEvents(events);

    for (const ev of events) {
      switch (ev.kind) {
        case "shotgun-fire":
          this.context.input.rumble?.({
            durationMs: 110,
            strongMagnitude: 0.65,
            weakMagnitude: 0.45,
          });
          break;

        case "shield-block":
          if (ev.guardBroken) {
            this.setToast("SHIELD GUARD BROKEN");
            this.context.input.rumble?.({
              durationMs: 260,
              strongMagnitude: 0.9,
              weakMagnitude: 0.7,
            });
          } else {
            this.context.input.rumble?.({
              durationMs: 85,
              strongMagnitude: 0.4,
              weakMagnitude: 0.35,
            });
          }
          break;

        case "shield-parry":
          this.setToast("HELL SURGE PARRIED · +1 MELEE");
          this.context.input.rumble?.({
            durationMs: 190,
            strongMagnitude: 0.85,
            weakMagnitude: 0.9,
          });
          break;

        case "shield-embed":
          this.setToast("SHIELD SAW EMBEDDED · HEAVY STUNNED");
          this.context.input.rumble?.({
            durationMs: 145,
            strongMagnitude: 0.55,
            weakMagnitude: 0.75,
          });
          break;

        case "melee-swing":
          if (ev.hit) {
            this.context.input.rumble?.({
              durationMs: ev.comboStep === 3 ? 165 : 95,
              strongMagnitude: ev.comboStep === 3 ? 0.8 : 0.45,
              weakMagnitude: 0.55,
            });
          }
          break;

        case "player-land":
          if (ev.heavy) {
            this.context.input.rumble?.({
              durationMs: 150,
              strongMagnitude: 0.75,
              weakMagnitude: 0.5,
            });
          }
          break;

        case "player-damage":
          this.context.input.rumble?.({
            durationMs: 145,
            strongMagnitude: 0.72,
            weakMagnitude: 0.42,
          });
          break;

        case "wave-started":
          this.waveBannerText = `WAVE ${String(ev.wave)} / ${String(TOTAL_WAVES)} · SENTINEL COURTYARD`;
          this.waveBannerTimer = WAVE_BANNER_DURATION_SEC;
          break;

        case "run-victory":
          this.context.input.rumble?.({
            durationMs: 240,
            strongMagnitude: 0.5,
            weakMagnitude: 0.65,
          });
          this.persistCurrentRun(true);
          this.releasePointerLock();
          this.audio.setCombatActive(false);
          break;

        case "run-defeat":
          this.context.input.rumble?.({
            durationMs: 300,
            strongMagnitude: 0.92,
            weakMagnitude: 0.62,
          });
          this.persistCurrentRun(false);
          this.releasePointerLock();
          this.audio.setCombatActive(false);
          break;

        case "shotgun-dry":
        case "shield-raise":
        case "shield-throw":
        case "shield-catch":
        case "player-jump":
        case "player-footstep":
        case "enemy-telegraph-green":
        case "enemy-hit":
        case "pickup-collected":
          break;
      }
    }

    if (this.godMode) {
      const liveView = this.sim.getLiveView();
      if (liveView.mode === "playing" && liveView.player.hp < PLAYER_MAX_HP) {
        this.sim.setPlayerVitals(PLAYER_MAX_HP);
      }
    }
  }

  private unlockAudioIfInputActive(snap: InputSnapshot): void {
    const jp = snap.justPressed;
    if (
      jp.confirm ||
      jp.cancel ||
      jp.pause ||
      jp.triggerRight ||
      jp.triggerLeft ||
      jp.bumperLeft ||
      jp.bumperRight ||
      jp.actionPrimary
    ) {
      this.audio.unlock();
    }
  }

  private buildGameplayFrameInput(
    snap: InputSnapshot,
    dtSec: number,
    guarded: boolean,
  ): FrameInput {
    const stickYaw = applyStickCurve(snap.aimX) * STICK_YAW_SPEED * dtSec;
    const stickPitch = applyStickCurve(snap.aimY) * STICK_PITCH_SPEED * dtSec;

    const yawDelta = this.pendingMouseYaw + stickYaw;
    const pitchDelta = this.pendingMousePitch + stickPitch;
    this.pendingMouseYaw = 0;
    this.pendingMousePitch = 0;

    const fireLatched = this.fireLatchUntilRelease;
    const out = this.scratchFrameInput;
    out.moveX = snap.moveX;
    out.moveY = snap.moveY;
    out.yawDelta = yawDelta;
    out.pitchDelta = pitchDelta;
    out.fireHeld = !fireLatched && !guarded && snap.held.triggerRight;
    out.fireJustPressed = !fireLatched && !guarded && snap.justPressed.triggerRight;
    out.blockHeld = snap.held.triggerLeft;
    out.blockJustPressed = !guarded && snap.justPressed.triggerLeft;
    out.shieldThrowJustPressed = !guarded && snap.justPressed.bumperLeft;
    out.meleeJustPressed = !guarded && snap.justPressed.bumperRight;
    out.jumpJustPressed = !guarded && snap.justPressed.actionPrimary;
    return out;
  }

  private stepSimulationWithEvents(dtSec: number, frameInput: FrameInput): readonly SimEvent[] {
    this.sim.step(dtSec, frameInput);
    if (this.godMode) {
      const liveView = this.sim.getLiveView();
      if (liveView.mode === "playing" && liveView.player.hp < PLAYER_MAX_HP) {
        this.sim.setPlayerVitals(PLAYER_MAX_HP);
      }
    }
    const events = this.sim.consumeEvents();
    this.handleSimEvents(events);
    return events;
  }

  private populateHudState(snapshot: SimSnapshot): HellbreakerHudRenderState {
    const state = this.scratchHudState;
    state.snapshot = snapshot;
    state.inputMode = this.getActiveInputMode();
    state.records = this.records;
    state.pointerLocked = this.isPointerLocked();
    state.muted = this.audio.isMuted();
    state.waveBannerText = this.waveBannerText;
    state.waveBannerTimer = this.waveBannerTimer;
    state.toastText = this.toastText;
    return state;
  }

  private syncHudOnly(): void {
    if (this.disposed) {
      return;
    }
    this.hud.render(this.populateHudState(this.sim.getLiveView()));
  }

  private syncPresentation(dtSec: number, events: readonly SimEvent[]): void {
    if (this.disposed) {
      return;
    }
    const snapshot = this.sim.getLiveView();
    this.worldRenderer.sync(snapshot, events, dtSec);
    this.audio.update(dtSec, snapshot);
    this.hud.render(this.populateHudState(snapshot));
  }

  public update(dtSeconds: number): void {
    if (this.disposed) {
      return;
    }

    const dtSec = Number.isFinite(dtSeconds) && dtSeconds > 0 ? Math.min(dtSeconds, 0.1) : 0;
    const snap = this.context.input.getSnapshot();

    // Release fire latch only once LMB / RT is released
    if (this.fireLatchUntilRelease && !snap.held.triggerRight) {
      this.fireLatchUntilRelease = false;
    }

    if (!snap.justPressed.pause) {
      this.suppressNextPauseToggle = false;
    }

    this.unlockAudioIfInputActive(snap);

    if (this.debugPanelPaused) {
      this.pendingMouseYaw = 0;
      this.pendingMousePitch = 0;
      this.syncHudOnly();
      return;
    }

    if (this.frozen) {
      this.pendingMouseYaw = 0;
      this.pendingMousePitch = 0;
      this.syncHudOnly();
      return;
    }

    // Decay ephemeral HUD banners during active play
    if (this.sim.getMode() === "playing") {
      if (this.waveBannerTimer > 0) {
        this.waveBannerTimer = Math.max(0, this.waveBannerTimer - dtSec);
        if (this.waveBannerTimer <= 0) {
          this.waveBannerText = null;
        }
      }
      if (this.toastTimer > 0) {
        this.toastTimer = Math.max(0, this.toastTimer - dtSec);
        if (this.toastTimer <= 0) {
          this.toastText = null;
        }
      }
    }

    const mode = this.sim.getMode();

    if (mode === "playing") {
      const guarded = this.postResumeGuardFrames > 0;
      if (guarded) {
        this.postResumeGuardFrames -= 1;
      }

      if (!guarded && snap.justPressed.pause && !this.suppressNextPauseToggle) {
        this.sim.setMode("paused");
        this.audio.setCombatActive(false);
        this.audio.playUiCancel();
        this.releasePointerLock();
        this.pendingMouseYaw = 0;
        this.pendingMousePitch = 0;
        this.syncPresentation(0, EMPTY_EVENTS);
        return;
      }

      const frameInput = this.buildGameplayFrameInput(snap, dtSec, guarded);
      const events = this.stepSimulationWithEvents(dtSec, frameInput);
      this.syncPresentation(dtSec, events);
      return;
    }

    // Non-playing modes (Title, Paused, Victory, Defeat)
    this.pendingMouseYaw = 0;
    this.pendingMousePitch = 0;

    // SharedInput maps Escape to both pause and cancel; suppress cancel too on the
    // pointer-lock-exit frame so Escape never immediately unpauses the game.
    const suppressedPauseEscape = this.suppressNextPauseToggle && snap.justPressed.pause;
    const pauseCancel =
      mode === "paused" && snap.justPressed.pause && !this.suppressNextPauseToggle;
    if (suppressedPauseEscape) {
      this.suppressNextPauseToggle = false;
    }

    const nav = this.scratchMenuNav;
    nav.up = snap.justPressed.up || snap.justPressed.dpadUp;
    nav.down = snap.justPressed.down || snap.justPressed.dpadDown;
    nav.left = snap.justPressed.left || snap.justPressed.dpadLeft;
    nav.right = snap.justPressed.right || snap.justPressed.dpadRight;
    nav.confirm = snap.justPressed.confirm;
    nav.cancel = (!suppressedPauseEscape && snap.justPressed.cancel) || pauseCancel;

    const navMoved = nav.up || nav.down || nav.left || nav.right;
    const navHandled = this.hud.handleMenuNav(nav, mode);
    if (navHandled && navMoved) {
      this.audio.playUiMove();
    }

    if (this.returnedToLauncher) {
      return;
    }

    // Advance scenic title diorama orbit while on Title screen
    if (this.sim.getMode() === "title") {
      const events = this.stepSimulationWithEvents(dtSec, EMPTY_FRAME_INPUT);
      this.syncPresentation(dtSec, events);
      return;
    }

    this.syncPresentation(0, EMPTY_EVENTS);
  }

  public resize(width: number, height: number): void {
    if (this.disposed) {
      return;
    }
    this.hud.resize(width, height);
  }

  private getDebugState(): HellbreakerDebugState {
    const snap = this.sim.getSnapshot();
    return {
      mode: snap.mode,
      inputMode: this.getActiveInputMode(),
      frozen: this.frozen,
      worldRevision: snap.worldRevision,
      wave: snap.wave,
      totalWaves: snap.totalWaves,
      enemiesRemaining: snap.enemiesRemaining,
      enemiesKilled: snap.enemiesKilled,
      parriesCount: snap.parriesCount,
      score: snap.score,
      hp: snap.player.hp,
      armor: snap.player.armor,
      shells: snap.player.shells,
      shieldState: snap.player.shieldState,
      shieldHp: snap.player.shieldHp,
      meleeCharges: snap.player.meleeCharges,
      playerPos: { x: snap.player.x, y: snap.player.y, z: snap.player.z },
      playerYaw: snap.player.yaw,
      playerPitch: snap.player.pitch,
      activeLights: this.worldRenderer.getActiveLightCount(),
      controlsGuideOpen: this.hud.isControlsGuideOpen(),
      pointerLocked: this.isPointerLocked(),
      muted: this.audio.isMuted(),
    };
  }

  private createDebugHandle(): GameDebugHandle {
    const resetRunAction = (startPlayingArg?: unknown): void => {
      const startPlaying = typeof startPlayingArg === "boolean" ? startPlayingArg : true;
      this.persistCurrentRun(this.sim.getMode() === "victory");
      this.hud.setControlsGuideOpen(false);
      this.waveBannerText = null;
      this.waveBannerTimer = 0;
      this.toastText = null;
      this.toastTimer = 0;
      this.pendingMouseYaw = 0;
      this.pendingMousePitch = 0;
      this.sim.resetRun(startPlaying);
      this.audio.setCombatActive(startPlaying);
      const events = this.sim.consumeEvents();
      this.handleSimEvents(events);
      this.syncPresentation(0, events);
    };

    const setModeAction = (rawMode: unknown): void => {
      if (!isGameMode(rawMode)) {
        return;
      }
      if (rawMode !== "playing") {
        this.releasePointerLock();
      }
      if (rawMode !== "paused") {
        this.hud.setControlsGuideOpen(false);
      }
      this.sim.setMode(rawMode);
      this.audio.setCombatActive(rawMode === "playing");
      const events = this.sim.consumeEvents();
      this.handleSimEvents(events);
      this.syncPresentation(0, events);
    };

    const stepSimAction = (secondsArg?: unknown): void => {
      const dt =
        typeof secondsArg === "number" && Number.isFinite(secondsArg) && secondsArg > 0
          ? secondsArg
          : FIXED_STEP_SECONDS;
      const events = this.stepSimulationWithEvents(dt, EMPTY_FRAME_INPUT);
      this.syncPresentation(dt, events);
    };

    const forceOutcomeAction = (outcome: unknown): void => {
      if (outcome !== "victory" && outcome !== "defeat") {
        return;
      }
      this.sim.forceOutcome(outcome);
      const events = this.sim.consumeEvents();
      this.handleSimEvents(events);
      this.syncPresentation(0, events);
    };

    return {
      gameId: GAME_ID,
      title: "Hellbreaker",
      controls: [
        {
          kind: "toggle",
          id: "freezeSim",
          label: "Freeze Simulation",
          get: () => this.frozen,
          set: (value: boolean) => {
            this.frozen = value;
            this.syncHudOnly();
          },
        },
        {
          kind: "action",
          id: "stepFrame",
          label: "Step Frame (1/60s)",
          run: () => {
            stepSimAction(FIXED_STEP_SECONDS);
          },
        },
        {
          kind: "action",
          id: "resetRun",
          label: "Reset Run",
          run: () => {
            resetRunAction(true);
          },
        },
        {
          kind: "toggle",
          id: "godMode",
          label: "God Mode",
          get: () => this.godMode,
          set: (value: boolean) => {
            this.godMode = value;
            if (value) {
              this.sim.setPlayerVitals(PLAYER_MAX_HP);
              this.syncHudOnly();
            }
          },
        },
      ],
      actions: {
        startRun: () => {
          resetRunAction(true);
        },
        setMode: setModeAction,
        setPaused: (paused: unknown) => {
          if (typeof paused === "boolean") {
            setModeAction(paused ? "paused" : "playing");
          }
        },
        resetRun: resetRunAction,
        setFreezeSim: (frozen: unknown) => {
          if (typeof frozen === "boolean") {
            this.frozen = frozen;
            this.syncHudOnly();
          }
        },
        stepSim: stepSimAction,
        setInputMode: (mode: unknown) => {
          if (mode === "gamepad" || mode === "xbox") {
            this.debugInputModeOverride = "gamepad";
          } else if (mode === "keyboard-mouse" || mode === "keyboard") {
            this.debugInputModeOverride = "keyboard-mouse";
          } else {
            this.debugInputModeOverride = null;
          }
          this.syncHudOnly();
        },
        setPlayerPose: (x: unknown, y: unknown, z: unknown, yaw?: unknown, pitch?: unknown) => {
          const cur = this.sim.getSnapshot().player;
          this.sim.setPlayerPose(
            finiteNumber(x, cur.x),
            finiteNumber(y, cur.y),
            finiteNumber(z, cur.z),
            finiteNumber(yaw, cur.yaw),
            finiteNumber(pitch, cur.pitch),
          );
          this.syncPresentation(0, EMPTY_EVENTS);
        },
        setPlayerVitals: (hp: unknown, armor?: unknown, shells?: unknown, shieldHp?: unknown) => {
          const cur = this.sim.getSnapshot().player;
          this.sim.setPlayerVitals(
            finiteNumber(hp, cur.hp),
            typeof armor === "number" && Number.isFinite(armor) ? armor : undefined,
            typeof shells === "number" && Number.isFinite(shells) ? shells : undefined,
            typeof shieldHp === "number" && Number.isFinite(shieldHp) ? shieldHp : undefined,
          );
          this.syncHudOnly();
        },
        spawnEnemy: (kind: unknown, x: unknown, z: unknown, aiState?: unknown) => {
          if (!isEnemyKind(kind)) {
            return -1;
          }
          const id = this.sim.spawnEnemy(
            kind,
            finiteNumber(x, 0),
            finiteNumber(z, -6),
            isEnemyAiState(aiState) ? aiState : "advance",
          );
          this.syncPresentation(0, EMPTY_EVENTS);
          return id;
        },
        spawnProjectile: (
          kind: unknown,
          x: unknown,
          y: unknown,
          z: unknown,
          vx: unknown,
          vy: unknown,
          vz: unknown,
        ) => {
          if (!isProjectileKind(kind)) {
            return -1;
          }
          const id = this.sim.spawnProjectile(
            kind,
            finiteNumber(x, 0),
            finiteNumber(y, 1.4),
            finiteNumber(z, 0),
            finiteNumber(vx, 0),
            finiteNumber(vy, 0),
            finiteNumber(vz, 0),
          );
          this.syncPresentation(0, EMPTY_EVENTS);
          return id;
        },
        clearEnemiesAndProjectiles: () => {
          this.sim.clearEnemiesAndProjectiles();
          this.syncPresentation(0, EMPTY_EVENTS);
        },
        triggerParryShowcase: () => {
          this.sim.triggerParryShowcase();
          const events = this.sim.consumeEvents();
          this.handleSimEvents(events);
          this.syncPresentation(FIXED_STEP_SECONDS, events);
        },
        spawnCombatShowcase: () => {
          resetRunAction(true);
          this.sim.clearEnemiesAndProjectiles();
          this.sim.setPlayerPose(0, 0, 10.5, Math.PI, -0.04);
          this.sim.setPlayerVitals(88, 32, 12, 150);
          // Frame an Armored Hell Knight center-right & two Imp Stalkers flanking in front of the Hell Rift
          this.sim.spawnEnemy("hell-knight", 2.4, -1.5, "advance");
          this.sim.spawnEnemy("imp-stalker", -4.2, -3.5, "windup-green");
          this.sim.spawnEnemy("imp-stalker", 5.2, -6.0, "windup-red");
          // Mid-air orthogonal projectiles (Green Hell Surge + Red Hell Fire)
          this.sim.spawnProjectile("green-surge", -2.5, 1.55, 2.5, 0.9, 0, 5.2);
          this.sim.spawnProjectile("red-fire", 3.4, 1.5, 1.8, -1.0, 0, 5.4);
          this.waveBannerText = null;
          this.waveBannerTimer = 0;
          this.toastText = null;
          this.toastTimer = 0;
          this.sim.resetVisualPhase();
          this.syncPresentation(0, EMPTY_EVENTS);
        },
        spawnIncomingParryOrb: () => {
          const p = this.sim.getSnapshot().player;
          const dirX = Math.sin(p.yaw);
          const dirZ = Math.cos(p.yaw);
          const dist = 2.4;
          const id = this.sim.spawnProjectile(
            "green-surge",
            p.x + dirX * dist,
            p.y + 1.45,
            p.z + dirZ * dist,
            -dirX * 14,
            0,
            -dirZ * 14,
          );
          this.syncPresentation(0, EMPTY_EVENTS);
          return id;
        },
        triggerShieldBlock: () => {
          const blockInput: FrameInput = {
            ...EMPTY_FRAME_INPUT,
            blockJustPressed: true,
            blockHeld: true,
          };
          const events = this.stepSimulationWithEvents(0.06, blockInput);
          this.syncPresentation(0.06, events);
        },
        triggerShieldThrow: () => {
          const throwInput: FrameInput = {
            ...EMPTY_FRAME_INPUT,
            shieldThrowJustPressed: true,
          };
          const events: SimEvent[] = [
            ...this.stepSimulationWithEvents(FIXED_STEP_SECONDS, throwInput),
          ];
          for (let i = 0; i < 12; i += 1) {
            events.push(...this.stepSimulationWithEvents(FIXED_STEP_SECONDS, EMPTY_FRAME_INPUT));
            if (this.sim.getSnapshot().thrownShield.embeddedEnemyId !== null) {
              break;
            }
          }
          this.syncPresentation(FIXED_STEP_SECONDS, events);
        },
        triggerMelee: () => {
          const meleeInput: FrameInput = {
            ...EMPTY_FRAME_INPUT,
            meleeJustPressed: true,
          };
          const events = this.stepSimulationWithEvents(FIXED_STEP_SECONDS, meleeInput);
          this.syncPresentation(FIXED_STEP_SECONDS, events);
        },
        forceWave: (wave: unknown) => {
          this.sim.forceWave(finiteNumber(wave, 1));
          const events = this.sim.consumeEvents();
          this.handleSimEvents(events);
          this.syncPresentation(0, events);
        },
        forceOutcome: forceOutcomeAction,
        forceVictory: () => {
          forceOutcomeAction("victory");
        },
        forceDefeat: () => {
          forceOutcomeAction("defeat");
        },
        setControlsGuideOpen: (open: unknown) => {
          if (typeof open === "boolean") {
            this.hud.setControlsGuideOpen(open);
            this.syncHudOnly();
          }
        },
        clearBannerAndToast: () => {
          this.waveBannerText = null;
          this.waveBannerTimer = 0;
          this.toastText = null;
          this.toastTimer = 0;
          this.syncHudOnly();
        },
        resetVisualPhase: () => {
          this.sim.resetVisualPhase();
          this.syncPresentation(0, EMPTY_EVENTS);
        },
        returnToLauncher: () => {
          this.triggerReturnToLauncher();
        },
      },
      onPanelOpenChange: (open: boolean) => {
        this.debugPanelPaused = open;
        this.audio.setSuspended(open);
        if (open) {
          this.releasePointerLock();
        }
        this.syncHudOnly();
      },
      getState: () => this.getDebugState(),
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
    }
    if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("pointerlockchange", this.handlePointerLockChange);
      document.removeEventListener("pointerlockerror", this.handlePointerLockError);
      document.removeEventListener("mousemove", this.handleDocumentMouseMove);
    }

    this.releasePointerLock();
    this.context.input.setMouseRightAsTriggerLeft?.(true);
    this.context.debug?.unregister(GAME_ID);
    this.container.style.cursor = "default";

    this.audio.dispose();
    this.hud.dispose();
    this.worldRenderer.dispose();
    this.camera.dispose();
  }
}
