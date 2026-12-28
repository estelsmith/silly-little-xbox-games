import { FontCache, Scene, type Actor, type Engine, type SceneActivationContext } from "excalibur";
import type {
  InputAction,
  InputBinding,
  InputReader,
  InputSnapshot,
  RumbleOptions,
} from "../../shared/input.ts";
import { detachNonLabelGraphics, flushSceneQueries } from "../../shared/poolable.ts";
import type { GameContext } from "../../shared/types.ts";
import { clearCachedUiFonts } from "../../shared/ui.ts";
import { clearGungeonArtCaches, GungeonSpriteAtlas } from "./art.ts";
import { GungeonAudio, type GungeonFloorSurface, type GungeonMusicMood } from "./audio.ts";
import {
  BREACH_ROOM_HEIGHT,
  BREACH_ROOM_WIDTH,
  BREACH_UNLOCK_STAND_POS,
  tryBuyBreachUnlock,
} from "./breach.ts";
import { GUNS } from "./catalog.ts";
import {
  CAMERA_AIM_LEAD_MAX,
  CAMERA_ZOOM_BOSS,
  CAMERA_ZOOM_STANDARD,
  DROP_HOLD_SEC,
  GUN_WHEEL_HOLD_SEC,
} from "./constants.ts";
import { createGungeonDebugHandle, type GungeonTelemetrySnapshot } from "./debugHandle.ts";
import { GungeonEntityRenderer } from "./entityRenderer.ts";
import { GungeonFxOverlay } from "./fxOverlay.ts";
import { GungeonGunWheel } from "./gunWheel.ts";
import { GungeonHud } from "./hud.ts";
import { GungeonOverlays } from "./overlays.ts";
import { GungeonSimulation } from "./simulation.ts";
import {
  DEFAULT_GUNGEON_RECORDS,
  loadGungeonRecords,
  recordGungeonRun,
  saveGungeonRecords,
} from "./storage.ts";
import type {
  AmmonomiconTab,
  BossEncounterId,
  ChamberNumber,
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

const CAMERA_ZOOM_BREACH = 1.34;
const CAMERA_ZOOM_SHOP = 1.48;
const CAMERA_ZOOM_LERP_RATE = 8;
const CAMERA_FOLLOW_RATE = 12;
const CAMERA_AIM_LEAD_RATE = 10;
const CAMERA_RECOIL_DECAY_RATE = 26;
const CAMERA_MARGIN_X = 24;
const CAMERA_MARGIN_TOP = 18;
const CAMERA_MARGIN_BOTTOM = 30;
const CAMERA_BOSS_MARGIN_BOTTOM = 44;
const CAMERA_BREACH_BIAS_Y = 18;
const CAMERA_SHOP_BIAS_Y = -36;

const LEGACY_FX_UI_ACTOR_NAMES: ReadonlySet<string> = new Set([
  "gungeon-interact-pill",
  "gungeon-shop-prices",
  "gungeon-bello-speech",
  "gungeon-breach-hints",
]);

// Breach Ammonomicon lectern coordinates (symmetric opposite Ox & Cadence stand)
const BREACH_LECTERN_X = BREACH_ROOM_WIDTH - BREACH_UNLOCK_STAND_POS.x;
const BREACH_LECTERN_Y = BREACH_UNLOCK_STAND_POS.y;
const BREACH_LECTERN_INTERACT_RADIUS = 80;

const CHAMBER_MUSIC_MOODS: Readonly<Record<ChamberNumber, GungeonMusicMood>> = {
  1: "chamber-1",
  2: "chamber-2",
  3: "chamber-3",
  4: "chamber-4",
  5: "chamber-5",
};

const KEYBOARD_BINDING: InputBinding = Object.freeze({ kind: "keyboard-mouse" });
const GAMEPAD_BINDINGS: readonly InputBinding[] = Object.freeze([
  Object.freeze({ kind: "gamepad", index: 0 }),
  Object.freeze({ kind: "gamepad", index: 1 }),
  Object.freeze({ kind: "gamepad", index: 2 }),
  Object.freeze({ kind: "gamepad", index: 3 }),
]);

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
const RUMBLE_MELEE_DEFLECT: RumbleOptions = {
  durationMs: 70,
  strongMagnitude: 0.28,
  weakMagnitude: 0.48,
};

interface MutableSimInput {
  moveX: number;
  moveY: number;
  aimAngle: number;
  fireHeld: boolean;
  fireJustPressed: boolean;
  fireReleased: boolean;
  dodgeJustPressed: boolean;
  interactJustPressed: boolean;
  reloadJustPressed: boolean;
  blankJustPressed: boolean;
  activeItemJustPressed: boolean;
  swapWeaponDelta: -1 | 0 | 1;
  quickSwapJustPressed: boolean;
  dropGunJustPressed: boolean;
  selectWeaponIndex: number;
}

interface MutableWheelInput {
  moveX: number;
  moveY: number;
  aimX: number;
  aimY: number;
  leftJustPressed: boolean;
  rightJustPressed: boolean;
  upJustPressed: boolean;
  downJustPressed: boolean;
  dropJustPressed: boolean;
  confirmJustPressed: boolean;
  pointerScreenX: number | null;
  pointerScreenY: number | null;
  pointerClicked: boolean;
}

interface MergedChannelState {
  hasChannels: boolean;
  fireHeld: boolean;
  fireJustPressed: boolean;
  dodgeJustPressed: boolean;
  interactJustPressed: boolean;
  reloadJustPressed: boolean;
  blankJustPressed: boolean;
  activeItemJustPressed: boolean;
  nextGunJustPressed: boolean;
  wheelHeld: boolean;
  wheelJustPressed: boolean;
  mapToggleJustPressed: boolean;
  dpadDownHeld: boolean;
  dpadDownJustPressed: boolean;
  wheelDropJustPressed: boolean;
}

type AimMode = "gamepad" | "mouse";

function clampCameraAxis(
  target: number,
  roomSpan: number,
  viewSpan: number,
  marginMin: number,
  marginMax: number,
): number {
  const halfView = viewSpan * 0.5;
  const minPos = halfView - marginMin;
  const maxPos = roomSpan - halfView + marginMax;
  if (minPos >= maxPos) {
    return roomSpan * 0.5 + (marginMax - marginMin) * 0.5;
  }
  return target < minPos ? minPos : target > maxPos ? maxPos : target;
}

export class EnterTheGungeonScene extends Scene {
  private readonly sim = new GungeonSimulation(1337);
  private readonly audio: GungeonAudio;
  private atlas: GungeonSpriteAtlas | null = null;
  private atlasUnsub: (() => void) | null = null;
  private worldRenderer: GungeonWorldRenderer | null = null;
  private entityRenderer: GungeonEntityRenderer | null = null;
  private fxOverlay: GungeonFxOverlay | null = null;
  private readonly legacyFxUiActors: Actor[] = [];
  private hud: GungeonHud | null = null;
  private gunWheel: GungeonGunWheel | null = null;
  private overlays: GungeonOverlays | null = null;

  private records: GungeonRecords = DEFAULT_GUNGEON_RECORDS;
  private runOutcomeRecorded = false;
  private runStarted = false;
  private persistedHegemonyEarned = 0;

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
  private lastWheelPointerX: number | null = null;
  private lastWheelPointerY: number | null = null;
  private mouseAimWorldX = 0;
  private mouseAimWorldY = 0;
  private breachWalkingThisFrame = false;

  private cameraZoom = CAMERA_ZOOM_BREACH;
  private cameraPosX = BREACH_ROOM_WIDTH * 0.5;
  private cameraPosY = BREACH_ROOM_HEIGHT * 0.5 + CAMERA_BREACH_BIAS_Y;
  private cameraAimLeadX = 0;
  private cameraAimLeadY = 0;
  private cameraRecoilX = 0;
  private cameraRecoilY = 0;
  private lastCameraRoomId = -1;
  private lastCameraPhase: GamePhase | null = null;

  // Dual-channel PC KBM + Xbox hold/tap gesture state
  private prevFireHeld = false;
  private gunWheelHoldActive = false;
  private gunWheelHoldSec = 0;
  private dropHoldActive = false;
  private dropHoldSec = 0;
  private dropHoldTriggered = false;
  private ctrlHeld = false;
  private pendingWheelSwapDelta: -1 | 0 | 1 = 0;
  private pendingRmbDodge = false;
  private pendingTabMapToggle = false;
  private windowListenersAttached = false;

  private viewWidth = LOGICAL_WIDTH;
  private viewHeight = LOGICAL_HEIGHT;
  private lastEngine: Engine | null = null;
  private lastCursor: "none" | "default" | null = null;

  private atlasRefreshDirty = false;
  private atlasMicrotaskQueued = false;

  private audioSyncInitialized = false;
  private lastAudioFrozen = false;
  private lastAudioPhase: GamePhase | null = null;
  private lastAudioChamber: ChamberNumber | 0 = 0;
  private lastAudioRoomId = -1;
  private lastAudioRoomKind: RoomKind | null = null;
  private lastAudioRoomLocked = false;
  private lastAudioBossAlive = false;
  private lastAudioBossEncounter: BossEncounterId | null = null;
  private lastAudioSlowMo = false;
  private lastAudioSurface: GungeonFloorSurface | null = null;

  private readonly scratchSimInput: MutableSimInput = {
    moveX: 0,
    moveY: 0,
    aimAngle: 0,
    fireHeld: false,
    fireJustPressed: false,
    fireReleased: false,
    dodgeJustPressed: false,
    interactJustPressed: false,
    reloadJustPressed: false,
    blankJustPressed: false,
    activeItemJustPressed: false,
    swapWeaponDelta: 0,
    quickSwapJustPressed: false,
    dropGunJustPressed: false,
    selectWeaponIndex: -1,
  };

  private readonly idleDebugInput: MutableSimInput = {
    moveX: 0,
    moveY: 0,
    aimAngle: 0,
    fireHeld: false,
    fireJustPressed: false,
    fireReleased: false,
    dodgeJustPressed: false,
    interactJustPressed: false,
    reloadJustPressed: false,
    blankJustPressed: false,
    activeItemJustPressed: false,
    swapWeaponDelta: 0,
    quickSwapJustPressed: false,
    dropGunJustPressed: false,
    selectWeaponIndex: -1,
  };

  private readonly scratchWheelInput: MutableWheelInput = {
    moveX: 0,
    moveY: 0,
    aimX: 0,
    aimY: 0,
    leftJustPressed: false,
    rightJustPressed: false,
    upJustPressed: false,
    downJustPressed: false,
    dropJustPressed: false,
    confirmJustPressed: false,
    pointerScreenX: null,
    pointerScreenY: null,
    pointerClicked: false,
  };

  private readonly scratchChannelState: MergedChannelState = {
    hasChannels: false,
    fireHeld: false,
    fireJustPressed: false,
    dodgeJustPressed: false,
    interactJustPressed: false,
    reloadJustPressed: false,
    blankJustPressed: false,
    activeItemJustPressed: false,
    nextGunJustPressed: false,
    wheelHeld: false,
    wheelJustPressed: false,
    mapToggleJustPressed: false,
    dpadDownHeld: false,
    dpadDownJustPressed: false,
    wheelDropJustPressed: false,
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

  // Zero-alloc Breach input adapter: prevents WASD/Left-Stick walking from hijacking hero/button cycling
  private readonly breachOverlayInput: InputReader = {
    getSnapshot: () => this.context.input.getSnapshot(),
    isHeld: (action: InputAction) => this.context.input.isHeld(action),
    justPressed: (action: InputAction) => {
      if (this.breachWalkingThisFrame) {
        if (action === "left") {
          return this.context.input.justPressed("dpadLeft");
        }
        if (action === "right") {
          return this.context.input.justPressed("dpadRight");
        }
        if (action === "up") {
          return this.context.input.justPressed("dpadUp");
        }
        if (action === "down") {
          return this.context.input.justPressed("dpadDown");
        }
      }
      return this.context.input.justPressed(action);
    },
  };

  // Zero-alloc Full Map input adapter: routes D-Pad Down to teleporter navigation instead of closing map
  private readonly mapOverlayInput: InputReader = {
    getSnapshot: () => this.context.input.getSnapshot(),
    isHeld: (action: InputAction) => this.context.input.isHeld(action),
    justPressed: (action: InputAction) => {
      if (action === "dpadDown") {
        return false;
      }
      if (action === "down") {
        return (
          this.context.input.justPressed("down") && !this.context.input.justPressed("dpadDown")
        );
      }
      if (action === "right") {
        return (
          this.context.input.justPressed("right") || this.context.input.justPressed("dpadDown")
        );
      }
      return this.context.input.justPressed(action);
    },
  };

  private readonly handleWindowWheel = (event: WheelEvent): void => {
    if (!this.isActive || this.isDebugPanelPaused) {
      return;
    }
    if (this.sim.phase !== "playing") {
      return;
    }
    const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
    if (Math.abs(delta) >= 4) {
      this.pendingWheelSwapDelta = delta > 0 ? 1 : -1;
    }
  };

  private readonly handleWindowMouseDown = (event: MouseEvent): void => {
    if (!this.isActive || this.isDebugPanelPaused) {
      return;
    }
    if (event.button === 2 && this.sim.phase === "playing" && !this.sim.gunWheel.open) {
      this.pendingRmbDodge = true;
      this.audio.unlock();
    }
  };

  private readonly handleWindowKeyDown = (event: KeyboardEvent): void => {
    if (!this.isActive || this.isDebugPanelPaused) {
      return;
    }
    if (event.code === "ControlLeft" || event.code === "ControlRight") {
      this.ctrlHeld = true;
      return;
    }
    if (event.code === "Tab" && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      if (!event.repeat && (this.sim.phase === "playing" || this.sim.phase === "map")) {
        this.pendingTabMapToggle = true;
      }
    }
  };

  private readonly handleWindowKeyUp = (event: KeyboardEvent): void => {
    if (event.code === "ControlLeft" || event.code === "ControlRight") {
      this.ctrlHeld = false;
    }
  };

  private readonly handleWindowBlur = (): void => {
    this.ctrlHeld = false;
    this.pendingWheelSwapDelta = 0;
    this.pendingRmbDodge = false;
    this.pendingTabMapToggle = false;
  };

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
    this.lastWheelPointerX = null;
    this.lastWheelPointerY = null;
    this.breachWalkingThisFrame = false;
    this.cameraZoom = CAMERA_ZOOM_BREACH;
    this.cameraPosX = BREACH_ROOM_WIDTH * 0.5;
    this.cameraPosY = BREACH_ROOM_HEIGHT * 0.5 + CAMERA_BREACH_BIAS_Y;
    this.cameraAimLeadX = 0;
    this.cameraAimLeadY = 0;
    this.cameraRecoilX = 0;
    this.cameraRecoilY = 0;
    this.lastCameraRoomId = -1;
    this.lastCameraPhase = null;
    this.prevFireHeld = false;
    this.gunWheelHoldActive = false;
    this.gunWheelHoldSec = 0;
    this.dropHoldActive = false;
    this.dropHoldSec = 0;
    this.dropHoldTriggered = false;
    this.ctrlHeld = false;
    this.pendingWheelSwapDelta = 0;
    this.pendingRmbDodge = false;
    this.pendingTabMapToggle = false;
    this.runOutcomeRecorded = false;
    this.runStarted = false;
    this.persistedHegemonyEarned = 0;
    this.lastCursor = null;
    this.atlasRefreshDirty = false;
    this.atlasMicrotaskQueued = false;
    this.audioSyncInitialized = false;
    this.lastAudioSlowMo = false;
    this.lastAudioSurface = null;
    this.frameEvents.length = 0;

    if (activeEngine) {
      this.ensureSceneBuilt(activeEngine);
    }

    // Separate KBM RMB (Dodge Roll) from KeyE (Interact/Flip) without modifying src/shared/input.ts
    this.context.input.setMouseRightAsTriggerLeft?.(false);
    this.attachWindowListeners();

    this.records = loadGungeonRecords();
    this.sim.setUnlockedGuns(this.records.unlockedGuns);
    this.sim.resetToBreach();
    this.fxOverlay?.clear();
    this.overlays?.closeAmmonomicon();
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
        openAmmonomicon: (tab) => {
          this.debugOpenAmmonomicon(tab);
        },
        closeAmmonomicon: () => {
          this.overlays?.closeAmmonomicon();
          this.syncCanvasCursor();
          this.syncAllVisuals(0);
        },
        isAmmonomiconOpen: () => this.overlays?.isAmmonomiconOpen() ?? false,
        openGunWheel: (open = true) => {
          this.debugSetGunWheelOpen(open);
        },
        teleportToKind: (kind) => this.debugTeleportToKind(kind),
        teleportToRoom: (roomId) => this.debugTeleportToRoom(roomId),
        enterSecretRoom: () => this.debugEnterSecretRoom(),
        enterShrineRoom: () => this.debugTeleportToKind("shrine"),
        enterNpcRoom: () => this.debugTeleportToKind("npc"),
        setChamber: (chamber) => {
          this.debugSetChamber(chamber);
        },
        setPlayerPos: (x, y) => {
          this.sim.debugSetPlayerPos(x, y);
          this.syncAllVisuals(0);
        },
        setBreachPosition: (x, y) => {
          this.sim.setBreachPosition(x, y, this.records);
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
        spawnBossEncounter: (encounter) => {
          this.debugSpawnBossEncounter(encounter);
        },
        spawnMimicChest: (x, y) => {
          this.sim.debugSpawnMimicChest(x, y);
          this.syncAllVisuals(0);
        },
        setCurse: (curse) => {
          this.sim.debugSetCurse(curse);
          this.syncAllVisuals(0);
        },
        triggerBurn: (level = 0.72) => {
          const clamped = Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : 0.72;
          this.sim.player.burnMeter = clamped;
          this.syncAllVisuals(0);
        },
        triggerBossIntro: (override) => {
          const events = this.sim.debugTriggerBossIntro(override);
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

    this.detachWindowListeners();
    this.context.input.setMouseRightAsTriggerLeft?.(true);

    this.atlasUnsub?.();
    this.atlasUnsub = null;

    this.audio.setSlowMo(false);
    this.audio.syncBeamLoop(null);
    this.audio.syncFireLoop(false);
    this.audio.dispose();
    this.context.debug?.unregister("enter-the-gungeon");

    this.gunWheel?.dispose();
    this.gunWheel = null;
    this.overlays?.dispose();
    this.overlays = null;
    this.hud?.dispose();
    this.hud = null;
    this.fxOverlay?.dispose();
    this.fxOverlay = null;
    this.legacyFxUiActors.length = 0;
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
    this.sim.openGunWheel(false);
    this.isSimFrozen = false;
    this.isDebugPanelPaused = false;
    this.gamepadModeOverride = null;
    this.postTransitionInputGuardFrames = 0;
    this.aimMode = "gamepad";
    this.aimAngle = 0;
    this.lastPointerX = null;
    this.lastPointerY = null;
    this.lastWheelPointerX = null;
    this.lastWheelPointerY = null;
    this.breachWalkingThisFrame = false;
    this.cameraZoom = CAMERA_ZOOM_BREACH;
    this.cameraAimLeadX = 0;
    this.cameraAimLeadY = 0;
    this.cameraRecoilX = 0;
    this.cameraRecoilY = 0;
    this.lastCameraRoomId = -1;
    this.lastCameraPhase = null;
    this.prevFireHeld = false;
    this.gunWheelHoldActive = false;
    this.gunWheelHoldSec = 0;
    this.dropHoldActive = false;
    this.dropHoldSec = 0;
    this.dropHoldTriggered = false;
    this.ctrlHeld = false;
    this.pendingWheelSwapDelta = 0;
    this.pendingRmbDodge = false;
    this.pendingTabMapToggle = false;
    this.runOutcomeRecorded = false;
    this.runStarted = false;
    this.persistedHegemonyEarned = 0;
    this.lastCursor = null;
    this.atlasRefreshDirty = false;
    this.atlasMicrotaskQueued = false;
    this.audioSyncInitialized = false;
    this.lastAudioSlowMo = false;
    this.lastAudioSurface = null;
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
    const dtSec = Number.isFinite(deltaMs)
      ? Math.min(Math.max(deltaMs / 1000, 0), MAX_STEP_DT_SEC)
      : 0;

    const input = this.context.input;
    const snapshot = input.getSnapshot();

    if (
      snapshot.justPressed.confirm ||
      snapshot.justPressed.actionPrimary ||
      snapshot.justPressed.triggerRight ||
      snapshot.justPressed.triggerLeft ||
      snapshot.justPressed.actionSecondary ||
      snapshot.justPressed.actionTertiary ||
      snapshot.justPressed.dpadLeft ||
      snapshot.justPressed.stickLeft ||
      snapshot.justPressed.bumperLeft ||
      snapshot.justPressed.bumperRight
    ) {
      this.audio.unlock();
    }

    if (this.isDebugPanelPaused) {
      this.pendingWheelSwapDelta = 0;
      this.pendingRmbDodge = false;
      this.pendingTabMapToggle = false;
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
      this.pendingWheelSwapDelta = 0;
      this.pendingRmbDodge = false;
      this.pendingTabMapToggle = false;
    }

    const phase = this.sim.phase;

    // --- 1. Walkable Breach ("select") ---
    if (phase === "select") {
      this.resetPlayingHoldStates();
      this.pendingWheelSwapDelta = 0;
      this.pendingRmbDodge = false;
      this.pendingTabMapToggle = false;

      const bookOpen = this.overlays?.isAmmonomiconOpen() ?? false;
      if (bookOpen) {
        if (!guarded) {
          this.overlays?.handleInput(this.sim, input, this.context.uiSounds, this.records);
        }
      } else {
        let openedBookFromLectern = false;
        let handledBreachStationInteract = false;
        this.breachWalkingThisFrame = false;

        if (!guarded && !this.isSimFrozen) {
          const nearLectern =
            Math.hypot(
              this.sim.breach.x - BREACH_LECTERN_X,
              this.sim.breach.y - BREACH_LECTERN_Y,
            ) <= BREACH_LECTERN_INTERACT_RADIUS;
          const kbTriggerLeft = input.getChannelSnapshot
            ? input.getChannelSnapshot(KEYBOARD_BINDING).justPressed.triggerLeft
            : snapshot.justPressed.triggerLeft;
          const breachInteract =
            kbTriggerLeft ||
            snapshot.justPressed.actionSecondary ||
            snapshot.justPressed.actionPrimary ||
            snapshot.justPressed.confirm;

          if (nearLectern && breachInteract) {
            this.audio.playPageTurn();
            this.overlays?.openAmmonomicon("guns");
            openedBookFromLectern = true;
          } else {
            // Walk smoothly around the Breach courtyard via Left Stick or held WASD/Arrow keys
            const breachMoveX = Number.isFinite(snapshot.moveX) ? snapshot.moveX : 0;
            const breachMoveY = Number.isFinite(snapshot.moveY) ? snapshot.moveY : 0;
            this.breachWalkingThisFrame =
              Math.abs(breachMoveX) > 0.01 || Math.abs(breachMoveY) > 0.01;
            // Handle E / Xbox X / A / Confirm interact on Breach stations (Gungeoneer, Unlock Stand, Keep Door)
            const stepInteract = breachInteract && !nearLectern;
            const breachRes = this.sim.stepBreach(
              dtSec,
              breachMoveX,
              breachMoveY,
              stepInteract,
              this.records,
            );
            if (breachRes.events.length > 0) {
              this.dispatchSimEvents(breachRes.events);
            }
            if (breachRes.updatedRecords !== null) {
              this.records = saveGungeonRecords(breachRes.updatedRecords);
              this.sim.setUnlockedGuns(this.records.unlockedGuns);
            }
            if (breachRes.startedRun) {
              this.onBreachWalkStartedRun();
              return;
            }
            if (
              stepInteract &&
              (this.sim.breach.nearbyGungeoneer !== null ||
                this.sim.breach.nearKeepDoor ||
                this.sim.breach.nearbyUnlockStand)
            ) {
              handledBreachStationInteract = true;
            }
          }
        }

        if (!guarded && !openedBookFromLectern && !handledBreachStationInteract) {
          this.overlays?.handleInput(
            this.sim,
            this.breachOverlayInput,
            this.context.uiSounds,
            this.records,
          );
        }
      }

      this.syncCanvasCursor();
      this.syncAudioPlayback();
      this.syncAllVisuals(this.isSimFrozen ? 0 : dtSec);
      return;
    }

    // --- 2. Full Map / Pause / Game Over / Victory Overlays ---
    if (phase === "map" || phase === "paused" || phase === "gameover" || phase === "victory") {
      this.resetPlayingHoldStates();
      this.pendingWheelSwapDelta = 0;
      this.pendingRmbDodge = false;

      if (phase === "map" && !guarded && this.pendingTabMapToggle) {
        this.pendingTabMapToggle = false;
        this.audio.playUiCancel();
        this.setMapOpen(false);
        return;
      }
      this.pendingTabMapToggle = false;

      if (!guarded) {
        const overlayInput = phase === "map" ? this.mapOverlayInput : input;
        this.overlays?.handleInput(this.sim, overlayInput, this.context.uiSounds, this.records);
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
          this.overlays?.sync(
            this.sim,
            this.records,
            this.getEffectiveGamepadConnected(),
            this.sim.breach,
          );
        }
      }
      return;
    }

    // --- 3. Playing & Boss Intro ---
    const channelState = this.resolveGameplayChannels(snapshot);

    // Pause hotkey (only during playing; during boss-intro Esc/Start skips the card)
    if (!guarded && phase === "playing" && snapshot.justPressed.pause) {
      if (this.sim.gunWheel.open) {
        this.sim.openGunWheel(false);
        this.lastWheelPointerX = null;
        this.lastWheelPointerY = null;
        this.gunWheelHoldActive = false;
        this.gunWheelHoldSec = 0;
        this.audio.setSlowMo(false);
        this.audio.playUiCancel();
        this.syncCanvasCursor();
        this.syncAllVisuals(0);
        return;
      }
      this.audio.playUiHover();
      this.setPaused(true);
      return;
    }

    // Full Map hotkey (Tab / 1 / Xbox D-Pad Up)
    const tabMapToggle = this.pendingTabMapToggle;
    this.pendingTabMapToggle = false;
    if (!guarded && phase === "playing" && !this.sim.gunWheel.open) {
      if (channelState.mapToggleJustPressed || tabMapToggle) {
        this.audio.playUiHover();
        this.setMapOpen(true);
        return;
      }
    }

    // Slow-Mo Gun Wheel (Hold LB / Shift / Ctrl >= 0.20s) & Tap Quick-Swap (< 0.20s)
    let quickSwapJustPressed = false;
    let wheelDirectSelect = -1;
    const wheelDelta = this.pendingWheelSwapDelta;
    this.pendingWheelSwapDelta = 0;

    if (!guarded && phase === "playing") {
      const wheelHeld = channelState.wheelHeld || this.ctrlHeld;
      if (wheelHeld) {
        if (!this.gunWheelHoldActive) {
          this.gunWheelHoldActive = true;
          this.gunWheelHoldSec = 0;
          this.sim.gunWheel.holdElapsedSec = 0;
        } else {
          this.gunWheelHoldSec += dtSec;
          this.sim.gunWheel.holdElapsedSec = this.gunWheelHoldSec;
        }
        if (
          !this.sim.gunWheel.open &&
          this.gunWheelHoldSec >= GUN_WHEEL_HOLD_SEC &&
          this.sim.player.weapons.length > 0
        ) {
          this.sim.openGunWheel(true);
          this.cancelWeaponChargeOnWheelOpen();
          this.lastWheelPointerX = null;
          this.lastWheelPointerY = null;
          this.audio.playUiFoley("wheel-open");
          this.audio.setSlowMo(true);
          this.syncCanvasCursor();
        }
      } else if (this.gunWheelHoldActive) {
        this.gunWheelHoldActive = false;
        if (this.sim.gunWheel.open) {
          const pickedIdx = this.sim.gunWheel.selectedIndex;
          this.sim.openGunWheel(false);
          this.lastWheelPointerX = null;
          this.lastWheelPointerY = null;
          this.audio.setSlowMo(false);
          this.syncCanvasCursor();
          wheelDirectSelect = pickedIdx;
          this.postTransitionInputGuardFrames = 1;
        } else if (this.gunWheelHoldSec < GUN_WHEEL_HOLD_SEC) {
          quickSwapJustPressed = true;
        }
        this.gunWheelHoldSec = 0;
        this.sim.gunWheel.holdElapsedSec = 0;
      } else if (channelState.wheelJustPressed && !this.sim.gunWheel.open) {
        // Synthetic single-frame tap (e.g. unit test where justPressed.bumperLeft is set without held)
        quickSwapJustPressed = true;
      }

      // While Slow-Mo Gun Wheel is open, drive radial navigation / hover / click / drop
      if (this.sim.gunWheel.open) {
        const rawScreenPos = engine.input.pointers.primary.lastScreenPos as
          { readonly x: number; readonly y: number } | null | undefined;
        let wheelPtrX: number | null = null;
        let wheelPtrY: number | null = null;
        if (
          rawScreenPos !== null &&
          rawScreenPos !== undefined &&
          Number.isFinite(rawScreenPos.x) &&
          Number.isFinite(rawScreenPos.y)
        ) {
          if (this.lastWheelPointerX === null || this.lastWheelPointerY === null) {
            this.lastWheelPointerX = rawScreenPos.x;
            this.lastWheelPointerY = rawScreenPos.y;
            if (channelState.fireJustPressed) {
              wheelPtrX = rawScreenPos.x;
              wheelPtrY = rawScreenPos.y;
            }
          } else {
            const ptrDist = Math.hypot(
              rawScreenPos.x - this.lastWheelPointerX,
              rawScreenPos.y - this.lastWheelPointerY,
            );
            if (ptrDist > POINTER_MOVE_THRESHOLD_PX || channelState.fireJustPressed) {
              this.lastWheelPointerX = rawScreenPos.x;
              this.lastWheelPointerY = rawScreenPos.y;
              wheelPtrX = rawScreenPos.x;
              wheelPtrY = rawScreenPos.y;
            }
          }
        }
        const dropTriggered = channelState.wheelDropJustPressed;
        const wheelIn = this.scratchWheelInput;
        wheelIn.moveX = Number.isFinite(snapshot.moveX) ? snapshot.moveX : 0;
        wheelIn.moveY = Number.isFinite(snapshot.moveY) ? snapshot.moveY : 0;
        wheelIn.aimX = Number.isFinite(snapshot.aimX) ? snapshot.aimX : 0;
        wheelIn.aimY = Number.isFinite(snapshot.aimY) ? snapshot.aimY : 0;
        wheelIn.leftJustPressed =
          !dropTriggered &&
          (snapshot.justPressed.left || snapshot.justPressed.dpadLeft || wheelDelta < 0);
        wheelIn.rightJustPressed =
          !dropTriggered &&
          (snapshot.justPressed.right || snapshot.justPressed.dpadRight || wheelDelta > 0);
        wheelIn.upJustPressed =
          !dropTriggered && (snapshot.justPressed.up || snapshot.justPressed.dpadUp);
        wheelIn.downJustPressed =
          !dropTriggered && snapshot.justPressed.down && !snapshot.justPressed.dpadDown;
        wheelIn.dropJustPressed = dropTriggered;
        wheelIn.confirmJustPressed = snapshot.justPressed.confirm;
        wheelIn.pointerScreenX = wheelPtrX;
        wheelIn.pointerScreenY = wheelPtrY;
        wheelIn.pointerClicked = channelState.fireJustPressed;

        const wheelRes = this.gunWheel?.handleInput(this.sim, this.sim.gunWheel, wheelIn);
        if (wheelRes?.selectionChanged) {
          this.audio.playUiHover();
        }
        if (wheelRes?.dropSelected) {
          const dropIdx = this.sim.gunWheel.selectedIndex;
          if (this.dropWeaponByIndex(dropIdx)) {
            this.audio.playUiConfirm();
          } else {
            this.audio.playUiCancel();
          }
        }
        if (wheelRes?.confirmEquip) {
          const pickedIdx = this.sim.gunWheel.selectedIndex;
          this.sim.openGunWheel(false);
          this.lastWheelPointerX = null;
          this.lastWheelPointerY = null;
          this.gunWheelHoldActive = false;
          this.gunWheelHoldSec = 0;
          this.audio.setSlowMo(false);
          this.audio.playUiConfirm();
          this.syncCanvasCursor();
          wheelDirectSelect = pickedIdx;
          this.postTransitionInputGuardFrames = 1;
        } else if (snapshot.justPressed.cancel) {
          this.sim.openGunWheel(false);
          this.lastWheelPointerX = null;
          this.lastWheelPointerY = null;
          this.gunWheelHoldActive = false;
          this.gunWheelHoldSec = 0;
          this.audio.setSlowMo(false);
          this.audio.playUiCancel();
          this.syncCanvasCursor();
          this.postTransitionInputGuardFrames = 1;
        }
      }
    }

    // Hold D-Pad Down / 3 (>= 0.55s) = Drop Gun; Tap = Cycle Pilot secondary Active Item (or open Map if <= 1 active)
    let dropGunJustPressed = false;
    if (!guarded && phase === "playing" && !this.sim.gunWheel.open) {
      if (channelState.dpadDownHeld) {
        if (!this.dropHoldActive) {
          this.dropHoldActive = true;
          this.dropHoldSec = 0;
          this.dropHoldTriggered = false;
        } else {
          this.dropHoldSec += dtSec;
        }
        if (!this.dropHoldTriggered && this.dropHoldSec >= DROP_HOLD_SEC) {
          this.dropHoldTriggered = true;
          dropGunJustPressed = true;
        }
      } else if (this.dropHoldActive) {
        this.dropHoldActive = false;
        const wasTriggered = this.dropHoldTriggered;
        this.dropHoldSec = 0;
        this.dropHoldTriggered = false;
        if (!wasTriggered) {
          this.tryCycleActiveItem();
        }
      } else if (channelState.dpadDownJustPressed) {
        // Synthetic single-frame tap (unit tests where justPressed.dpadDown is true without held)
        this.tryCycleActiveItem();
      }
    }

    this.updateAimFromInputs(engine, snapshot.aimX, snapshot.aimY);

    const rmbDodge = this.pendingRmbDodge;
    this.pendingRmbDodge = false;

    if (!this.isSimFrozen) {
      const simInput = this.buildSimInput(
        snapshot,
        channelState,
        guarded,
        rmbDodge,
        this.sim.gunWheel.open ? 0 : wheelDelta,
        quickSwapJustPressed,
        dropGunJustPressed,
        wheelDirectSelect,
      );
      const prevPhase: GamePhase = this.sim.phase;
      const events = this.sim.stepInto(dtSec, simInput, this.frameEvents);
      this.dispatchSimEvents(events);
      this.handlePhaseTransitionAfterStep(prevPhase);
    }

    this.syncCanvasCursor();
    this.syncAudioPlayback();
    this.syncAllVisuals(this.isSimFrozen ? 0 : dtSec);
  }

  private attachWindowListeners(): void {
    if (this.windowListenersAttached || typeof window === "undefined") {
      return;
    }
    this.windowListenersAttached = true;
    window.addEventListener("wheel", this.handleWindowWheel, { passive: true });
    window.addEventListener("mousedown", this.handleWindowMouseDown);
    window.addEventListener("keydown", this.handleWindowKeyDown);
    window.addEventListener("keyup", this.handleWindowKeyUp);
    window.addEventListener("blur", this.handleWindowBlur);
  }

  private detachWindowListeners(): void {
    if (!this.windowListenersAttached || typeof window === "undefined") {
      return;
    }
    this.windowListenersAttached = false;
    window.removeEventListener("wheel", this.handleWindowWheel);
    window.removeEventListener("mousedown", this.handleWindowMouseDown);
    window.removeEventListener("keydown", this.handleWindowKeyDown);
    window.removeEventListener("keyup", this.handleWindowKeyUp);
    window.removeEventListener("blur", this.handleWindowBlur);
  }

  private resetPlayingHoldStates(): void {
    this.prevFireHeld = false;
    this.gunWheelHoldActive = false;
    this.gunWheelHoldSec = 0;
    this.dropHoldActive = false;
    this.dropHoldSec = 0;
    this.dropHoldTriggered = false;
    this.lastWheelPointerX = null;
    this.lastWheelPointerY = null;
    if (this.sim.gunWheel.open) {
      this.sim.openGunWheel(false);
    }
  }

  private cancelWeaponChargeOnWheelOpen(): void {
    this.sim.player.chargeSec = 0;
    this.sim.player.emptyThrowChargeSec = 0;
    this.sim.player.fireBufferSec = 0;
    this.prevFireHeld = false;
  }

  private tryCycleActiveItem(): boolean {
    const liveActives = this.countLiveActiveItems();
    if (liveActives > 1 && this.sim.cycleActiveItem()) {
      this.audio.playUiHover();
      return true;
    }
    return false;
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
    this.fxOverlay = new GungeonFxOverlay(this, atlas);
    this.legacyFxUiActors.length = 0;
    for (const actor of this.actors) {
      if (LEGACY_FX_UI_ACTOR_NAMES.has(actor.name)) {
        actor.graphics.isVisible = false;
        this.legacyFxUiActors.push(actor);
      }
    }
    this.hud = new GungeonHud(this, atlas, this.viewWidth, this.viewHeight);
    this.gunWheel = new GungeonGunWheel(this, atlas, this.viewWidth, this.viewHeight);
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
      onReturnToBreach: () => {
        this.returnToBreach();
      },
      onReturnToLauncher: () => {
        this.context.returnToLauncher();
      },
      onBuyBreachUnlock: () => {
        this.buyBreachUnlock();
      },
      onOpenAmmonomicon: () => {
        this.syncCanvasCursor();
        this.syncAllVisuals(0);
      },
      onCloseAmmonomicon: () => {
        this.postTransitionInputGuardFrames = 1;
        this.overlays?.resetPointers();
        this.syncCanvasCursor();
        this.syncAllVisuals(0);
      },
      onDropWeapon: (weaponIndex) => this.dropWeaponByIndex(weaponIndex),
      onDropActive: (activeIndex) => this.dropActiveByIndex(activeIndex),
      onDropPassive: (passiveIndex) => this.dropPassiveByIndex(passiveIndex),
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
      onUiHover: () => {
        this.audio.playUiHover();
      },
      onUiConfirm: () => {
        this.audio.playUiConfirm();
      },
      onUiCancel: () => {
        this.audio.playUiCancel();
      },
      onPageTurn: () => {
        this.audio.playPageTurn();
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
    this.fxOverlay?.forceRefreshSprites();
    this.hud?.forceRefreshSprites();
    this.gunWheel?.forceRefreshSprites();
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
    const room = this.sim.getCurrentRoom();
    return {
      activeActors: this.actors.length,
      decalsCount: room.decals.length,
      summonSigilCount: this.sim.summonSigils.length,
      roomRedraws: this.worldRenderer?.redrawCount ?? 0,
      audioLoadedClips: this.audio.loadedClipCount,
      audioTotalClips: this.audio.totalClipCount,
      cameraZoom: this.cameraZoom,
      chamber: this.sim.floor.chamber,
      bossEncounter: this.sim.floor.bossEncounter,
      corpsesCount: room.corpses.length,
      activeBeamsCount: this.sim.activeBeams.length,
    };
  }

  private selectGungeoneer(id: GungeoneerId): void {
    this.sim.selectGungeoneer(id);
    this.syncAllVisuals(0);
  }

  private buyBreachUnlock(): void {
    const purchase = tryBuyBreachUnlock(this.records);
    if (purchase.unlockedGun !== null) {
      this.records = saveGungeonRecords(purchase.nextRecords);
      this.sim.setUnlockedGuns(this.records.unlockedGuns);
      this.sim.recordDiscovery("gun", purchase.unlockedGun);
      const gunName = GUNS[purchase.unlockedGun].name.toUpperCase();
      this.sim.breach.unlockNotice = `UNLOCKED ${gunName}!`;
      this.sim.breach.unlockNoticeTimerSec = 3.0;
      this.dispatchSimEvents([
        {
          type: "shop-buy",
          x: BREACH_UNLOCK_STAND_POS.x,
          y: BREACH_UNLOCK_STAND_POS.y,
        },
        {
          type: "world-popup",
          text: `UNLOCKED ${gunName}!`,
          x: BREACH_UNLOCK_STAND_POS.x,
          y: BREACH_UNLOCK_STAND_POS.y - 28,
          colorHex: "#FACC15",
        },
      ]);
    } else {
      this.sim.breach.unlockNotice =
        purchase.cost > 0 ? `NEED ${String(purchase.cost)} HEGEMONY CREDITS` : "ALL GUNS UNLOCKED!";
      this.sim.breach.unlockNoticeTimerSec = 2.4;
      this.dispatchSimEvents([
        {
          type: "shop-error",
          x: BREACH_UNLOCK_STAND_POS.x,
          y: BREACH_UNLOCK_STAND_POS.y,
        },
      ]);
    }
    this.syncAllVisuals(0);
  }

  private onBreachWalkStartedRun(): void {
    this.runStarted = true;
    this.runOutcomeRecorded = false;
    this.persistedHegemonyEarned = 0;
    this.postTransitionInputGuardFrames = 1;
    this.phaseBeforePause = "playing";
    this.aimAngle = this.sim.player.aimAngle;
    this.lastPointerX = null;
    this.lastPointerY = null;
    this.lastCameraRoomId = -1;
    this.lastCameraPhase = null;
    this.cameraRecoilX = 0;
    this.cameraRecoilY = 0;
    this.audio.setSlowMo(false);
    this.fxOverlay?.clear();
    this.overlays?.closeAmmonomicon();
    this.overlays?.resetPointers();
    this.syncCanvasCursor();
    this.syncAudioPlayback();
    this.syncAllVisuals(0);
  }

  private startRun(gungeoneerId: GungeoneerId, seed?: number): void {
    this.sim.startRun(gungeoneerId, seed, this.records.unlockedGuns);
    this.onBreachWalkStartedRun();
  }

  private returnToBreach(): void {
    if (this.runStarted && !this.runOutcomeRecorded && (this.sim.score > 0 || this.sim.kills > 0)) {
      this.persistRunOutcome(this.sim.phase === "victory");
    }
    this.records = loadGungeonRecords();
    this.sim.setUnlockedGuns(this.records.unlockedGuns);
    this.sim.resetToBreach();
    this.runStarted = false;
    this.runOutcomeRecorded = false;
    this.persistedHegemonyEarned = 0;
    this.postTransitionInputGuardFrames = 1;
    this.resetPlayingHoldStates();
    this.lastCameraRoomId = -1;
    this.lastCameraPhase = null;
    this.audio.setSlowMo(false);
    this.audio.syncBeamLoop(null);
    this.audio.syncFireLoop(false);
    this.fxOverlay?.clear();
    this.overlays?.closeAmmonomicon();
    this.overlays?.resetPointers();
    this.syncCanvasCursor();
    this.syncAudioPlayback();
    this.syncAllVisuals(0);
  }

  private dropWeaponByIndex(weaponIndex: number): boolean {
    if (this.sim.phase !== "playing" && this.sim.phase !== "paused") {
      return false;
    }
    const p = this.sim.player;
    if (weaponIndex < 0 || weaponIndex >= p.weapons.length) {
      return false;
    }
    const prevActive = p.activeWeaponIndex;
    p.activeWeaponIndex = weaponIndex;
    this.frameEvents.length = 0;
    const dropped = this.sim.dropCurrentGun(this.frameEvents);
    if (!dropped) {
      p.activeWeaponIndex = prevActive;
      return false;
    }
    if (prevActive !== weaponIndex) {
      const adjusted = prevActive > weaponIndex ? prevActive - 1 : prevActive;
      p.activeWeaponIndex = Math.max(0, Math.min(adjusted, p.weapons.length - 1));
    }
    this.dispatchSimEvents(this.frameEvents);
    this.syncAllVisuals(0);
    return true;
  }

  private dropActiveByIndex(activeIndex: number): boolean {
    if (this.sim.phase !== "playing" && this.sim.phase !== "paused") {
      return false;
    }
    const p = this.sim.player;
    if (activeIndex < 0 || activeIndex >= p.activeItems.length) {
      return false;
    }
    const prevActive = p.activeItemIndex;
    p.activeItemIndex = activeIndex;
    this.frameEvents.length = 0;
    const dropped = this.sim.dropCurrentActive(this.frameEvents);
    if (!dropped) {
      p.activeItemIndex = prevActive;
      return false;
    }
    if (prevActive !== activeIndex) {
      const adjusted = prevActive > activeIndex ? prevActive - 1 : prevActive;
      p.activeItemIndex = Math.max(0, Math.min(adjusted, p.activeItems.length - 1));
    }
    this.dispatchSimEvents(this.frameEvents);
    this.syncAllVisuals(0);
    return true;
  }

  private dropPassiveByIndex(passiveIndex: number): boolean {
    if (this.sim.phase !== "playing" && this.sim.phase !== "paused") {
      return false;
    }
    const passiveId = this.sim.player.passives[passiveIndex];
    if (!passiveId) {
      return false;
    }
    this.frameEvents.length = 0;
    const dropped = this.sim.dropPassive(passiveId, this.frameEvents);
    if (!dropped) {
      return false;
    }
    this.dispatchSimEvents(this.frameEvents);
    this.syncAllVisuals(0);
    return true;
  }

  private setPaused(paused: boolean): void {
    if (paused) {
      if (this.sim.phase !== "playing" && this.sim.phase !== "boss-intro") {
        return;
      }
      this.resetPlayingHoldStates();
      this.audio.setSlowMo(false);
      this.phaseBeforePause = this.sim.phase;
      this.sim.phase = "paused";
      this.overlays?.closeAmmonomicon();
      this.overlays?.setPauseFocus(0);
      this.overlays?.resetPointers();
    } else {
      if (this.sim.phase !== "paused") {
        return;
      }
      this.overlays?.closeAmmonomicon();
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
      this.resetPlayingHoldStates();
      this.audio.setSlowMo(false);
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

  private debugOpenAmmonomicon(tab: AmmonomiconTab = "equipment"): void {
    if (this.sim.phase === "playing" || this.sim.phase === "boss-intro") {
      this.setPaused(true);
    }
    this.overlays?.openAmmonomicon(tab);
    this.syncCanvasCursor();
    this.syncAudioPlayback();
    this.syncAllVisuals(0);
  }

  private debugSetGunWheelOpen(open: boolean): void {
    if (open && this.sim.phase === "select") {
      this.startRun(this.sim.selectedGungeoneer, 1337);
    }
    this.sim.openGunWheel(open);
    if (this.sim.gunWheel.open) {
      this.cancelWeaponChargeOnWheelOpen();
    }
    this.lastWheelPointerX = null;
    this.lastWheelPointerY = null;
    this.gunWheelHoldActive = false;
    this.gunWheelHoldSec = 0;
    this.audio.setSlowMo(this.sim.gunWheel.open);
    this.syncCanvasCursor();
    this.syncAudioPlayback();
    this.syncAllVisuals(0);
  }

  private debugTeleportToKind(kind: RoomKind): boolean {
    if (this.sim.phase === "select") {
      this.sim.startRun(this.sim.selectedGungeoneer, 1337, this.records.unlockedGuns);
      this.runStarted = true;
      this.runOutcomeRecorded = false;
      this.persistedHegemonyEarned = 0;
    }
    const ok = this.sim.debugTeleportToKind(kind);
    if (ok) {
      this.lastCameraRoomId = -1;
      this.fxOverlay?.clear();
      this.overlays?.resetPointers();
      this.syncCanvasCursor();
      this.syncAudioPlayback();
      this.syncAllVisuals(0);
    }
    return ok;
  }

  private debugEnterSecretRoom(): boolean {
    if (this.sim.phase === "select") {
      this.sim.startRun(this.sim.selectedGungeoneer, 1337, this.records.unlockedGuns);
      this.runStarted = true;
      this.runOutcomeRecorded = false;
      this.persistedHegemonyEarned = 0;
    }
    const ok = this.sim.debugEnterSecretRoom();
    if (ok) {
      this.lastCameraRoomId = -1;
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
      this.sim.startRun(this.sim.selectedGungeoneer, 1337, this.records.unlockedGuns);
      this.runStarted = true;
      this.runOutcomeRecorded = false;
      this.persistedHegemonyEarned = 0;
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
      this.lastCameraRoomId = -1;
      this.fxOverlay?.clear();
      this.overlays?.resetPointers();
      this.syncCanvasCursor();
      this.syncAudioPlayback();
      this.syncAllVisuals(0);
    }
    return ok;
  }

  private debugSetChamber(chamber: ChamberNumber): void {
    if (this.sim.phase === "select") {
      this.sim.startRun(this.sim.selectedGungeoneer, 1337, this.records.unlockedGuns);
      this.runStarted = true;
      this.runOutcomeRecorded = false;
      this.persistedHegemonyEarned = 0;
    }
    this.sim.debugSetChamber(chamber);
    this.lastCameraRoomId = -1;
    this.fxOverlay?.clear();
    this.overlays?.resetPointers();
    this.syncCanvasCursor();
    this.syncAudioPlayback();
    this.syncAllVisuals(0);
  }

  private debugSpawnBossEncounter(encounter: BossEncounterId): void {
    if (this.sim.phase === "select") {
      this.sim.startRun(this.sim.selectedGungeoneer, 1337, this.records.unlockedGuns);
      this.runStarted = true;
      this.runOutcomeRecorded = false;
      this.persistedHegemonyEarned = 0;
    }
    this.sim.debugClearRoom();
    this.sim.debugSpawnBoss(encounter);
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

  private resolveGameplayChannels(snapshot: InputSnapshot): MergedChannelState {
    const out = this.scratchChannelState;
    const input = this.context.input;
    if (!input.getChannelSnapshot) {
      // Legacy / headless mock InputReader without per-device channels
      out.hasChannels = false;
      out.fireHeld = snapshot.held.triggerRight;
      out.fireJustPressed = snapshot.justPressed.triggerRight;
      out.dodgeJustPressed =
        snapshot.justPressed.triggerLeft ||
        (snapshot.justPressed.cancel && !snapshot.justPressed.pause);
      out.interactJustPressed = snapshot.justPressed.confirm;
      out.reloadJustPressed = snapshot.justPressed.actionSecondary;
      out.blankJustPressed = snapshot.justPressed.actionTertiary;
      out.activeItemJustPressed =
        snapshot.justPressed.dpadLeft ||
        (snapshot.justPressed.stickLeft && !snapshot.justPressed.bumperLeft);
      out.nextGunJustPressed = snapshot.justPressed.bumperRight || snapshot.justPressed.dpadRight;
      out.wheelHeld = snapshot.held.bumperLeft;
      out.wheelJustPressed = snapshot.justPressed.bumperLeft;
      out.mapToggleJustPressed = snapshot.justPressed.dpadUp;
      out.dpadDownHeld = snapshot.held.dpadDown;
      out.dpadDownJustPressed = snapshot.justPressed.dpadDown;
      out.wheelDropJustPressed =
        snapshot.justPressed.dpadDown ||
        (!this.getEffectiveGamepadConnected() && snapshot.justPressed.bumperRight);
      return out;
    }

    const kb = input.getChannelSnapshot(KEYBOARD_BINDING);
    let gpFireHeld = false;
    let gpFireJust = false;
    let gpDodgeJust = false;
    let gpInteractJust = false;
    let gpReloadJust = false;
    let gpBlankJust = false;
    let gpActiveJust = false;
    let gpNextGunJust = false;
    let gpWheelHeld = false;
    let gpWheelJust = false;
    let gpMapJust = false;
    let gpDpadDownHeld = false;
    let gpDpadDownJust = false;

    const connectedIndices = this.context.input.getConnectedGamepadIndices?.();
    if (connectedIndices && connectedIndices.length > 0) {
      for (let i = 0; i < connectedIndices.length; i += 1) {
        const idx = connectedIndices[i];
        const binding = idx !== undefined ? GAMEPAD_BINDINGS[idx] : undefined;
        if (!binding) continue;
        const gp = input.getChannelSnapshot(binding);
        if (!gp.gamepadConnected) continue;
        gpFireHeld = gpFireHeld || gp.held.triggerRight;
        gpFireJust = gpFireJust || gp.justPressed.triggerRight;
        gpDodgeJust = gpDodgeJust || gp.justPressed.triggerLeft || gp.justPressed.cancel;
        gpInteractJust = gpInteractJust || gp.justPressed.confirm;
        gpReloadJust = gpReloadJust || gp.justPressed.actionSecondary;
        gpBlankJust = gpBlankJust || gp.justPressed.actionTertiary;
        gpActiveJust = gpActiveJust || gp.justPressed.dpadLeft || gp.justPressed.stickLeft;
        gpNextGunJust = gpNextGunJust || gp.justPressed.bumperRight || gp.justPressed.dpadRight;
        gpWheelHeld = gpWheelHeld || gp.held.bumperLeft;
        gpWheelJust = gpWheelJust || gp.justPressed.bumperLeft;
        gpMapJust = gpMapJust || gp.justPressed.dpadUp;
        gpDpadDownHeld = gpDpadDownHeld || gp.held.dpadDown;
        gpDpadDownJust = gpDpadDownJust || gp.justPressed.dpadDown;
      }
    }

    // Authentic PC EtG KBM defaults (Space/RMB=Dodge, E=Interact, R=Reload, Q=Blank, G/4=Active, Shift/Ctrl=Wheel/Quick-Swap, F/2=Next Gun, 1/Tab=Map, Hold 3=Drop)
    // + 100% Xbox Gamepad Parity (RT=Fire, LT/B=Dodge, A=Interact, X=Reload, Y=Blank, DPAD-L/L3=Active, LB=Wheel/Quick-Swap, RB/DPAD-R=Next Gun, DPAD-U=Map, Hold DPAD-D=Drop)
    out.hasChannels = true;
    out.fireHeld = kb.held.triggerRight || gpFireHeld;
    out.fireJustPressed = kb.justPressed.triggerRight || gpFireJust;
    out.dodgeJustPressed =
      kb.justPressed.confirm || (kb.justPressed.cancel && !kb.justPressed.pause) || gpDodgeJust;
    out.interactJustPressed = kb.justPressed.triggerLeft || gpInteractJust;
    out.reloadJustPressed = kb.justPressed.actionSecondary || gpReloadJust;
    out.blankJustPressed = kb.justPressed.actionTertiary || gpBlankJust;
    out.activeItemJustPressed = kb.justPressed.dpadLeft || gpActiveJust;
    out.nextGunJustPressed =
      kb.justPressed.bumperRight || kb.justPressed.dpadRight || gpNextGunJust;
    out.wheelHeld = kb.held.bumperLeft || gpWheelHeld;
    out.wheelJustPressed = kb.justPressed.bumperLeft || gpWheelJust;
    out.mapToggleJustPressed = kb.justPressed.dpadUp || gpMapJust;
    out.dpadDownHeld = kb.held.dpadDown || gpDpadDownHeld;
    out.dpadDownJustPressed = kb.justPressed.dpadDown || gpDpadDownJust;
    out.wheelDropJustPressed =
      gpDpadDownJust || kb.justPressed.dpadDown || kb.justPressed.bumperRight;
    return out;
  }

  private buildSimInput(
    snapshot: InputSnapshot,
    channels: MergedChannelState,
    guarded: boolean,
    rmbDodge: boolean,
    wheelSwapDelta: -1 | 0 | 1,
    quickSwapJustPressed: boolean,
    dropGunJustPressed: boolean,
    selectWeaponIndex: number,
  ): SimInput {
    const wheelOpen = this.sim.gunWheel.open;

    // Exclude D-Pad from digital movement fallback so Xbox D-Pad weapon-swap / active / map inputs never twitch movement
    const digitalX =
      (snapshot.held.right && !snapshot.held.dpadRight ? 1 : 0) -
      (snapshot.held.left && !snapshot.held.dpadLeft ? 1 : 0);
    const digitalY =
      (snapshot.held.down && !snapshot.held.dpadDown ? 1 : 0) -
      (snapshot.held.up && !snapshot.held.dpadUp ? 1 : 0);
    const rawMoveX = Number.isFinite(snapshot.moveX) ? snapshot.moveX : 0;
    const rawMoveY = Number.isFinite(snapshot.moveY) ? snapshot.moveY : 0;
    const moveX = wheelOpen ? 0 : Math.abs(rawMoveX) > 0.01 ? rawMoveX : digitalX;
    const moveY = wheelOpen ? 0 : Math.abs(rawMoveY) > 0.01 ? rawMoveY : digitalY;

    let swapWeaponDelta: -1 | 0 | 1 = 0;
    if (!guarded && !wheelOpen) {
      if (wheelSwapDelta !== 0) {
        swapWeaponDelta = wheelSwapDelta;
      } else if (channels.nextGunJustPressed) {
        swapWeaponDelta = 1;
      }
    }

    const skipBossIntro =
      this.sim.phase === "boss-intro" &&
      (snapshot.justPressed.confirm ||
        snapshot.justPressed.cancel ||
        snapshot.justPressed.pause ||
        snapshot.justPressed.triggerLeft);

    const fireHeld = !guarded && !wheelOpen && channels.fireHeld;
    const fireReleased = !guarded && !wheelOpen && this.prevFireHeld && !fireHeld;
    this.prevFireHeld = fireHeld;

    const out = this.scratchSimInput;
    out.moveX = moveX;
    out.moveY = moveY;
    out.aimAngle = this.aimAngle;
    out.fireHeld = fireHeld;
    out.fireJustPressed = !guarded && !wheelOpen && channels.fireJustPressed;
    out.fireReleased = fireReleased;
    out.dodgeJustPressed =
      !guarded &&
      !wheelOpen &&
      this.sim.phase === "playing" &&
      (channels.dodgeJustPressed || rmbDodge);
    out.interactJustPressed =
      !guarded && !wheelOpen && (channels.interactJustPressed || skipBossIntro);
    out.reloadJustPressed = !guarded && !wheelOpen && channels.reloadJustPressed;
    out.blankJustPressed = !guarded && !wheelOpen && channels.blankJustPressed;
    out.activeItemJustPressed = !guarded && !wheelOpen && channels.activeItemJustPressed;
    out.swapWeaponDelta = swapWeaponDelta;
    out.quickSwapJustPressed = !guarded && !wheelOpen && quickSwapJustPressed;
    out.dropGunJustPressed = !guarded && !wheelOpen && dropGunJustPressed;
    out.selectWeaponIndex = !guarded && selectWeaponIndex >= 0 ? selectWeaponIndex : -1;
    return out;
  }

  private dispatchSimEvents(events: readonly SimEvent[]): void {
    if (events.length === 0) {
      return;
    }
    this.audio.playEvents(events);
    this.fxOverlay?.processEvents(events);
    this.triggerRumbleForEvents(events);
    this.processCameraAndPersistenceEvents(events);
  }

  private processCameraAndPersistenceEvents(events: readonly SimEvent[]): void {
    for (const ev of events) {
      if (ev.type === "gun-fire") {
        const angle =
          ev.aimAngle !== undefined && Number.isFinite(ev.aimAngle) ? ev.aimAngle : this.aimAngle;
        const kick = Math.min(4, Math.max(2, ev.shake * 0.7));
        this.cameraRecoilX = -Math.cos(angle) * kick;
        this.cameraRecoilY = -Math.sin(angle) * kick;
      } else if (ev.type === "boss-defeated") {
        this.persistBossProgress();
      }
    }
  }

  private persistBossProgress(): void {
    const deltaHegemony = Math.max(0, this.sim.hegemonyEarned - this.persistedHegemonyEarned);
    this.persistedHegemonyEarned = this.sim.hegemonyEarned;
    this.records = saveGungeonRecords({
      ...this.records,
      bestChamber: Math.max(this.records.bestChamber, this.sim.floor.chamber),
      masterRoundsBest: Math.max(this.records.masterRoundsBest, this.sim.masterRounds),
      hegemonyCredits: this.records.hegemonyCredits + deltaHegemony,
      discoveredGuns: this.sim.discoveredGuns,
      discoveredPassives: this.sim.discoveredPassives,
      discoveredActives: this.sim.discoveredActives,
      discoveredEnemies: this.sim.discoveredEnemies,
      discoveredBosses: this.sim.discoveredBosses,
    });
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
        case "melee-swing":
          if (ev.deflected) {
            this.context.input.rumble(RUMBLE_MELEE_DEFLECT);
          }
          break;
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
        case "shrine-use":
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
    this.resetPlayingHoldStates();
    this.audio.setSlowMo(false);
    this.audio.syncBeamLoop(null);
    this.audio.syncFireLoop(false);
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
    const outcome = this.sim.getRunOutcome(won);
    const remainingHegemony = Math.max(
      0,
      (outcome.hegemonyEarned ?? 0) - this.persistedHegemonyEarned,
    );
    this.persistedHegemonyEarned = outcome.hegemonyEarned ?? 0;
    this.records = recordGungeonRun({
      ...outcome,
      hegemonyEarned: remainingHegemony,
    });
  }

  private suppressLegacyFxUiActors(): void {
    for (let i = 0; i < this.legacyFxUiActors.length; i += 1) {
      const actor = this.legacyFxUiActors[i];
      if (actor && actor.graphics.isVisible) {
        actor.graphics.isVisible = false;
      }
    }
  }

  private syncAllVisuals(dtSec: number): void {
    const gamepadConnected = this.getEffectiveGamepadConnected();
    if (this.sim.phase === "select") {
      const bookOpen = this.overlays?.isAmmonomiconOpen() ?? false;
      const prompt: InteractPrompt | null = bookOpen ? null : this.sim.getNearestInteractPrompt();
      this.updateCamera(dtSec);
      this.worldRenderer?.sync(this.sim);
      this.entityRenderer?.sync(this.sim, prompt);
      this.fxOverlay?.setAimState(0, 0, false, false);
      this.fxOverlay?.sync(this.sim, dtSec, gamepadConnected, null, this.sim.breach);
      this.suppressLegacyFxUiActors();
      this.hud?.sync(
        this.sim,
        gamepadConnected,
        dtSec,
        this.records.hegemonyCredits,
        prompt,
        bookOpen ? null : this.sim.breach,
      );
      this.gunWheel?.sync(this.sim, this.sim.gunWheel, gamepadConnected);
      this.overlays?.sync(this.sim, this.records, gamepadConnected, this.sim.breach);
      return;
    }

    const prompt: InteractPrompt | null =
      this.sim.phase === "playing" && !this.sim.gunWheel.open
        ? this.sim.getNearestInteractPrompt()
        : null;

    this.updateCamera(dtSec);
    this.worldRenderer?.sync(this.sim);
    this.entityRenderer?.sync(this.sim, prompt);

    const showReticle =
      this.sim.phase === "playing" && !this.isDebugPanelPaused && !this.sim.gunWheel.open;
    const usingGamepadReticle = this.aimMode === "gamepad";
    const reticleX = usingGamepadReticle
      ? this.sim.player.x + Math.cos(this.aimAngle) * GAMEPAD_RETICLE_DISTANCE
      : this.mouseAimWorldX;
    const reticleY = usingGamepadReticle
      ? this.sim.player.y + Math.sin(this.aimAngle) * GAMEPAD_RETICLE_DISTANCE
      : this.mouseAimWorldY;

    this.fxOverlay?.setAimState(reticleX, reticleY, usingGamepadReticle, showReticle);
    this.fxOverlay?.sync(this.sim, dtSec, gamepadConnected, null);
    this.suppressLegacyFxUiActors();

    this.hud?.setVisible(this.sim.phase !== "map" && this.sim.phase !== "boss-intro");
    this.hud?.sync(this.sim, gamepadConnected, dtSec, this.records.hegemonyCredits, prompt);
    this.gunWheel?.sync(this.sim, this.sim.gunWheel, gamepadConnected);
    this.overlays?.sync(this.sim, this.records, gamepadConnected, this.sim.breach);
  }

  private updateCamera(dtSec: number): void {
    // --- Walkable Breach Framing (1.34x full-bleed zoom eliminates side black bars on 1280x720) ---
    if (this.sim.phase === "select") {
      const snap = dtSec <= 0 || this.lastCameraPhase !== "select";
      this.lastCameraPhase = "select";
      this.lastCameraRoomId = -1;
      if (snap) {
        this.cameraZoom = CAMERA_ZOOM_BREACH;
      } else {
        const zt = Math.min(1, dtSec * CAMERA_ZOOM_LERP_RATE);
        this.cameraZoom += (CAMERA_ZOOM_BREACH - this.cameraZoom) * zt;
      }
      if (this.camera.zoom !== this.cameraZoom) {
        this.camera.zoom = this.cameraZoom;
      }

      // Subtle follow blended toward Breach courtyard center, clamped horizontally for full-bleed framing
      const centerX = BREACH_ROOM_WIDTH * 0.5;
      const centerY = BREACH_ROOM_HEIGHT * 0.5 + CAMERA_BREACH_BIAS_Y;
      const offsetX = Math.max(-32, Math.min(32, (this.sim.breach.x - centerX) * 0.14));
      const offsetY = Math.max(
        -18,
        Math.min(18, (this.sim.breach.y - BREACH_ROOM_HEIGHT * 0.5) * 0.12),
      );
      const breachViewW = this.viewWidth / this.cameraZoom;
      const targetX = clampCameraAxis(centerX + offsetX, BREACH_ROOM_WIDTH, breachViewW, 0, 0);
      const targetY = centerY + offsetY;

      if (snap) {
        this.cameraPosX = targetX;
        this.cameraPosY = targetY;
      } else {
        const ft = 1 - Math.exp(-dtSec * CAMERA_FOLLOW_RATE);
        this.cameraPosX += (targetX - this.cameraPosX) * ft;
        this.cameraPosY += (targetY - this.cameraPosY) * ft;
      }

      this.camera.pos.setTo(this.cameraPosX, this.cameraPosY);
      this.audio.setListenerX(this.cameraPosX);
      return;
    }

    // --- Chunky EtG Action Follow Camera (1.74x Standard / 1.48x Shop / 1.42x Boss) ---
    const room = this.sim.getCurrentRoom();
    const isBossRoom = room.kind === "boss";
    const isShopRoom = room.kind === "shop";
    const targetZoom = isBossRoom
      ? CAMERA_ZOOM_BOSS
      : isShopRoom
        ? CAMERA_ZOOM_SHOP
        : CAMERA_ZOOM_STANDARD;
    const roomChanged = room.id !== this.lastCameraRoomId || this.lastCameraPhase === "select";
    this.lastCameraPhase = this.sim.phase;

    if (dtSec <= 0 || roomChanged) {
      this.cameraZoom = targetZoom;
      this.lastCameraRoomId = room.id;
    } else {
      const zt = Math.min(1, dtSec * CAMERA_ZOOM_LERP_RATE);
      this.cameraZoom += (targetZoom - this.cameraZoom) * zt;
    }
    if (this.camera.zoom !== this.cameraZoom) {
      this.camera.zoom = this.cameraZoom;
    }

    // Smooth directional aim-lead (±CAMERA_AIM_LEAD_MAX = 52px; suppressed in Shop for steady framing)
    const desiredLeadX =
      this.sim.phase === "playing" && !isShopRoom
        ? Math.cos(this.aimAngle) * CAMERA_AIM_LEAD_MAX
        : 0;
    const desiredLeadY =
      this.sim.phase === "playing" && !isShopRoom
        ? Math.sin(this.aimAngle) * CAMERA_AIM_LEAD_MAX
        : 0;
    if (dtSec <= 0 || roomChanged) {
      this.cameraAimLeadX = desiredLeadX;
      this.cameraAimLeadY = desiredLeadY;
      this.cameraRecoilX = 0;
      this.cameraRecoilY = 0;
    } else {
      const lt = 1 - Math.exp(-dtSec * CAMERA_AIM_LEAD_RATE);
      this.cameraAimLeadX += (desiredLeadX - this.cameraAimLeadX) * lt;
      this.cameraAimLeadY += (desiredLeadY - this.cameraAimLeadY) * lt;
      const recoilDecay = Math.exp(-dtSec * CAMERA_RECOIL_DECAY_RATE);
      this.cameraRecoilX *= recoilDecay;
      this.cameraRecoilY *= recoilDecay;
      if (Math.abs(this.cameraRecoilX) < 0.05) this.cameraRecoilX = 0;
      if (Math.abs(this.cameraRecoilY) < 0.05) this.cameraRecoilY = 0;
    }

    const viewW = this.viewWidth / this.cameraZoom;
    const viewH = this.viewHeight / this.cameraZoom;
    let clampedX: number;
    let clampedY: number;
    if (isShopRoom) {
      // Frame Bello's head, dual north shelves, L-counter, candlelit map table, and all shop goods cleanly
      const shopFocusX = room.width * 0.5 + (this.sim.player.x - room.width * 0.5) * 0.12;
      const shopFocusY =
        room.height * 0.5 + CAMERA_SHOP_BIAS_Y + (this.sim.player.y - room.height * 0.5) * 0.12;
      clampedX = clampCameraAxis(shopFocusX, room.width, viewW, 4, 4);
      clampedY = clampCameraAxis(shopFocusY, room.height, viewH, 0, 0);
    } else {
      const focusX = this.sim.player.x + this.cameraAimLeadX;
      const focusY = this.sim.player.y + this.cameraAimLeadY;
      clampedX = clampCameraAxis(focusX, room.width, viewW, CAMERA_MARGIN_X, CAMERA_MARGIN_X);
      clampedY = clampCameraAxis(
        focusY,
        room.height,
        viewH,
        CAMERA_MARGIN_TOP,
        isBossRoom ? CAMERA_BOSS_MARGIN_BOTTOM : CAMERA_MARGIN_BOTTOM,
      );
    }

    if (dtSec <= 0 || roomChanged) {
      this.cameraPosX = clampedX;
      this.cameraPosY = clampedY;
    } else {
      const ft = 1 - Math.exp(-dtSec * CAMERA_FOLLOW_RATE);
      this.cameraPosX += (clampedX - this.cameraPosX) * ft;
      this.cameraPosY += (clampedY - this.cameraPosY) * ft;
    }

    let finalX = this.cameraPosX + this.cameraRecoilX;
    let finalY = this.cameraPosY + this.cameraRecoilY;

    if (
      (this.sim.phase === "playing" || this.sim.phase === "boss-intro") &&
      this.sim.screenShake > 0.1 &&
      !this.isSimFrozen &&
      !this.isDebugPanelPaused
    ) {
      const mag = Math.min(14, this.sim.screenShake);
      finalX += (Math.random() * 2 - 1) * mag;
      finalY += (Math.random() * 2 - 1) * mag;
    }

    this.camera.pos.setTo(finalX, finalY);
    this.audio.setListenerX(finalX);
  }

  private getEffectiveGamepadConnected(): boolean {
    if (this.gamepadModeOverride !== null) {
      return this.gamepadModeOverride;
    }
    return this.context.input.getSnapshot().gamepadConnected;
  }

  private syncAudioPlayback(): void {
    const frozen = !this.isActive || this.isDebugPanelPaused || this.isSimFrozen;
    const phase = this.sim.phase;
    const activePlaying = !frozen && phase === "playing";

    // Sync continuous beam & fire crackle loops + slow-mo filter every tick
    this.audio.syncBeamLoop(activePlaying ? this.sim.getActiveBeamElement() : null);
    this.audio.syncFireLoop(activePlaying ? this.sim.hasActiveFireHazard() : false);

    const slowMo = activePlaying && this.sim.gunWheel.open;
    if (slowMo !== this.lastAudioSlowMo) {
      this.lastAudioSlowMo = slowMo;
      this.audio.setSlowMo(slowMo);
    }

    if (frozen) {
      if (!this.audioSyncInitialized || !this.lastAudioFrozen) {
        this.audioSyncInitialized = true;
        this.lastAudioFrozen = true;
        this.audio.setCombatIntensity(false);
        this.audio.stopMusic();
      }
      return;
    }

    if (phase === "gameover" || phase === "victory" || phase === "paused") {
      if (!this.audioSyncInitialized || this.lastAudioFrozen || this.lastAudioPhase !== phase) {
        this.audioSyncInitialized = true;
        this.lastAudioFrozen = false;
        this.lastAudioPhase = phase;
        this.audio.setCombatIntensity(false);
        this.audio.setMood("silent");
        this.audio.stopMusic();
      }
      return;
    }

    if (phase === "select") {
      if (this.lastAudioSurface !== "stone") {
        this.lastAudioSurface = "stone";
        this.audio.setSurface("stone");
      }
      if (!this.audioSyncInitialized || this.lastAudioFrozen || this.lastAudioPhase !== phase) {
        this.audioSyncInitialized = true;
        this.lastAudioFrozen = false;
        this.lastAudioPhase = phase;
        this.audio.setCombatIntensity(false);
        this.audio.setMood("breach");
        this.audio.startMusic();
      }
      return;
    }

    const chamber = this.sim.floor.chamber;
    const room = this.sim.getCurrentRoom();
    const bossEncounter = this.sim.floor.bossEncounter;
    const surface: GungeonFloorSurface =
      room.kind === "shop" || room.kind === "chest" || chamber === 3 ? "wood" : "stone";
    if (surface !== this.lastAudioSurface) {
      this.lastAudioSurface = surface;
      this.audio.setSurface(surface);
    }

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
      this.lastAudioChamber === chamber &&
      this.lastAudioRoomId === room.id &&
      this.lastAudioRoomKind === room.kind &&
      this.lastAudioRoomLocked === room.locked &&
      this.lastAudioBossAlive === bossAlive &&
      this.lastAudioBossEncounter === bossEncounter
    ) {
      return;
    }

    this.audioSyncInitialized = true;
    this.lastAudioFrozen = false;
    this.lastAudioPhase = phase;
    this.lastAudioChamber = chamber;
    this.lastAudioRoomId = room.id;
    this.lastAudioRoomKind = room.kind;
    this.lastAudioRoomLocked = room.locked;
    this.lastAudioBossAlive = bossAlive;
    this.lastAudioBossEncounter = bossEncounter;

    this.audio.setChamber(chamber);

    const bossEngaged =
      room.kind === "boss" && (phase === "boss-intro" || bossAlive || room.locked);
    const mood: GungeonMusicMood = bossEngaged
      ? bossEncounter === "high-dragun"
        ? "dragun"
        : "boss"
      : room.kind === "shop"
        ? "shop"
        : CHAMBER_MUSIC_MOODS[chamber];

    const inCombat = phase === "playing" && room.locked && room.kind === "combat";
    this.audio.setMood(mood);
    this.audio.setCombatIntensity(inCombat);
    this.audio.startMusic();
  }

  private syncCanvasCursor(): void {
    const showCursor =
      this.isDebugPanelPaused ||
      this.sim.phase === "select" ||
      this.sim.phase === "map" ||
      this.sim.phase === "paused" ||
      this.sim.phase === "gameover" ||
      this.sim.phase === "victory" ||
      this.sim.gunWheel.open ||
      (this.overlays?.isAmmonomiconOpen() ?? false);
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
