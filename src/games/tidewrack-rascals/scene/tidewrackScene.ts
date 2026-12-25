/** Runs the game: one frame of input in, fixed simulation steps, then pictures and sound out. */
import { type Engine, FontCache, Scene } from "excalibur";
import { handlePauseOverlayInput } from "../../../shared/pauseOverlay.ts";
import { detachNonLabelGraphics, flushSceneQueries } from "../../../shared/poolable.ts";
import type { GameContext } from "../../../shared/types.ts";
import { clearCachedUiFonts } from "../../../shared/ui.ts";
import { clearTidewrackArt } from "../art/artRegistry.ts";
import { TidewrackAudio } from "../audio/tidewrackAudio.ts";
import { CHEER_GLUM } from "../config.ts";
import {
  type CaptainIntent,
  type DifficultyId,
  type GameCommand,
  type GameSettings,
  type GameState,
  type MusicMood,
  type PhaseId,
  type Point,
  type RunState,
  type SimEvent,
  STEP_SEC,
  VIEW_H,
  VIEW_W,
} from "../contracts.ts";
import { neutralIntent } from "../simulation/captain.ts";
import { isRaftPhase } from "../simulation/crew.ts";
import { regionIndex } from "../simulation/duel.ts";
import { createPose, type PoseId } from "../simulation/poses.ts";
import { findPart } from "../simulation/raft.ts";
import { duelMuzzle } from "../simulation/shots.ts";
import { applyCommand, createGameState, stepGame } from "../simulation/voyage.ts";
import {
  clearRun,
  loadRecords,
  loadRun,
  loadSettings,
  saveRecords,
  saveRun,
  saveSettings,
  type TidewrackRecords,
} from "../storage.ts";
import { isPlayPhase } from "../ui/notices.ts";
import { PauseMenu } from "../ui/pauseCards.ts";
import { UiRoot } from "../ui/uiRoot.ts";
import { WorldView } from "../world/worldView.ts";
import { createTidewrackDebugHandle, type TidewrackDebugBridge } from "./debugHandle.ts";
import { InputMapper } from "./inputMapper.ts";

const GAME_ID = "tidewrack-rascals";
/** A frame this close to a step gets exactly one, so 60 Hz screens never judder. */
const STEP_SLACK_SEC = 0.002;
const MAX_STEPS = 3;
/** The longest frame the pictures are asked to catch up on. */
const MAX_VIEW_SEC = 0.1;
/** Frames after a pause in which nothing the player presses reaches the game. */
const RESUME_GUARD_FRAMES = 2;
/**
 * How long a menu that follows on from play turns a deaf ear, so a player still mashing the button
 * that won the fight does not choose something they have not read. The last page asks for longer.
 */
const MENU_GUARD_SEC = 0.5;
const RESULT_GUARD_SEC = 1;
/** Where wobble and waves stand still for screenshots. */
const STILL_CLOCK_SEC = 1;

const MOODS: Readonly<Record<PhaseId, MusicMood>> = {
  title: "quay",
  chart: "quay",
  sailing: "sailing",
  fight: "battle",
  brawl: "brawl",
  dig: "dig",
  oddity: "sailing",
  harbour: "quay",
  finale: "finale",
  result: "quay",
};

function isGlum(run: RunState): boolean {
  const cheer = run.crew.reduce((sum, member) => sum + member.cheer, 0);
  return cheer < CHEER_GLUM * run.crew.length;
}

function randomSeed(): number {
  return Math.floor(Math.random() * 0x1_0000_0000);
}

export class TidewrackScene extends Scene {
  private readonly mapper = new InputMapper();
  private readonly audio: TidewrackAudio;
  private readonly happened: SimEvent[] = [];
  private readonly muzzle: Point = { x: 0, y: 0 };
  private readonly pointer: Point = { x: 0, y: 0 };
  private game: GameState = createGameState(1, "blustery");
  private worldView: WorldView | null = null;
  private ui: UiRoot | null = null;
  private pauseMenu: PauseMenu | null = null;
  private settings: GameSettings = loadSettings(null);
  private records: TidewrackRecords = { bestScore: 0, voyagesWon: 0 };
  /** The voyage as it stood at its last chart, or where a Cork washed it up. This gets saved. */
  private savedRun: RunState | null = null;
  private isActive = false;
  private isPaused = false;
  private isPanelPaused = false;
  private isSimFrozen = false;
  /** A showcase state from the debug panel: it must never touch the player's save. */
  private isPose = false;
  private guardFrames = 0;
  private guardSec = 0;
  private spareSec = 0;
  private padCount = 0;
  private cursor = "";

  constructor(private readonly context: GameContext) {
    super();
    this.audio = new TidewrackAudio(context.getAudioContext);
  }

  // -------------------------------------------------------------- lifecycle

  override onInitialize(_engine: Engine): void {
    this.ensureSceneBuilt();
  }

  private ensureSceneBuilt(): void {
    if (this.ui) {
      return;
    }
    const { context } = this;
    this.worldView = new WorldView(this);
    this.worldView.build();
    this.ui = new UiRoot(this, {
      dispatch: (command) => this.dispatch(command),
      getDevice: () => this.mapper.device,
      getSettings: () => this.settings,
      setSettings: (settings) => {
        this.applySettings(settings);
        saveSettings(settings);
      },
      getSavedRun: () => this.savedRun,
      getRecords: () => this.records,
      newSeed: randomSeed,
      returnToLauncher: context.returnToLauncher,
      uiSounds: context.uiSounds,
    });
    this.ui.build();
    this.pauseMenu = new PauseMenu(this, {
      onResume: () => {
        context.uiSounds?.playConfirm();
        this.setPaused(false);
      },
      onReturnToLauncher: context.returnToLauncher,
      onHoverPauseButton: (index) => {
        const overlay = this.pauseMenu?.overlay;
        if (this.isPaused && overlay && index !== overlay.getPauseFocusIndex()) {
          overlay.setPauseFocus(index);
          context.uiSounds?.playMove();
        }
      },
    });
  }

  override onActivate(): void {
    this.isActive = true;
    this.ensureSceneBuilt();
    this.settings = loadSettings();
    this.records = loadRecords();
    this.savedRun = loadRun() ?? this.savedRun;
    this.mapper.reset();
    this.mapper.latch(this.context.input);
    this.padCount = this.countPads();
    this.cursor = "";
    this.isPose = false;
    this.replaceGame(createGameState(randomSeed(), this.settings.difficulty));
    this.applySettings(this.settings);
    this.context.debug?.register(createTidewrackDebugHandle(this.createDebugBridge()));
    this.syncViews(0);
  }

  override onDeactivate(): void {
    // The voyage was saved when its chart opened; leaving half way goes back to that point.
    this.isActive = false;
    this.audio.dispose();
    this.context.debug?.unregister(GAME_ID);
    this.pauseMenu?.dispose();
    this.ui?.dispose();
    this.worldView?.dispose();
    this.pauseMenu = null;
    this.ui = null;
    this.worldView = null;
    detachNonLabelGraphics(this.world.entityManager.entities);
    this.clear(false);
    flushSceneQueries(this);
    clearTidewrackArt(this.engine);
    FontCache.clearCache();
    clearCachedUiFonts();
    this.happened.length = 0;
    this.mapper.reset();
    this.isPaused = false;
    this.isPanelPaused = false;
    this.isSimFrozen = false;
    this.camera.clearAllStrategies();
    this.camera.pos.setTo(VIEW_W / 2, VIEW_H / 2);
    this.setCursor("default");
  }

  // -------------------------------------------------------------- frame

  override onPreUpdate(_engine: Engine, elapsedMs: number): void {
    if (!this.isActive) {
      return;
    }
    const { input, uiSounds } = this.context;
    const { mapper } = this;
    const dtSec = elapsedMs / 1000;
    const wasOnPad = mapper.device === "gamepad";
    mapper.read(input, dtSec, this.readPointer());
    if (this.guardFrames > 0) {
      this.guardFrames -= 1;
      mapper.latch(input);
    }
    if (this.guardSec > 0 && !this.isPaused && !this.isPanelPaused) {
      // Only as much as play would have moved on, so one slow frame cannot use the wait up.
      this.guardSec -= Math.min(dtSec, STEP_SEC * MAX_STEPS);
      mapper.latch(input);
      this.ui?.resetPointers();
    }
    const lostPad = this.padWasPulled() && wasOnPad;

    if (this.isPanelPaused) {
      return;
    }
    if (this.isPaused) {
      if (mapper.pausePressed) {
        uiSounds?.playBack();
        this.setPaused(false);
      } else {
        handlePauseOverlayInput(
          input,
          this.pauseMenu?.overlay ?? null,
          uiSounds,
          () => {
            this.setPaused(false);
          },
          this.context.returnToLauncher,
        );
      }
      return;
    }
    if (this.wantsPause() || (lostPad && isPlayPhase(this.game.phase))) {
      this.setPaused(true);
      return;
    }

    this.ui?.handleInput(mapper.ui, this.game);
    this.flushEvents();
    this.handleRaftKeys();
    this.advance(dtSec);
  }

  override onPostUpdate(_engine: Engine, elapsedMs: number): void {
    if (this.isActive) {
      this.syncViews(Math.min(MAX_VIEW_SEC, elapsedMs / 1000));
    }
  }

  private wantsPause(): boolean {
    const { mapper } = this;
    if (!mapper.pausePressed) {
      return false;
    }
    // Escape is also "back": where something can be closed, that is what it means.
    return !(mapper.escapePressed && this.ui?.hasClosableLayer(this.game));
  }

  private handleRaftKeys(): void {
    const { game, mapper } = this;
    if (!isRaftPhase(game.phase) || game.overlay !== "none") {
      return;
    }
    const whistle = mapper.whistlePressed;
    if (whistle) {
      this.dispatch({ type: "whistle", whistle });
    }
    if (mapper.buildPressed && game.phase === "sailing") {
      this.dispatch({ type: "openOverlay", overlay: "build" });
    } else if (mapper.crewPressed) {
      this.dispatch({ type: "openOverlay", overlay: "crew" });
    }
    this.flushEvents();
  }

  private isSteering(): boolean {
    return isPlayPhase(this.game.phase) && this.game.overlay === "none";
  }

  private advance(dtSec: number): void {
    if (this.isSimFrozen || !this.isSteering()) {
      this.spareSec = 0;
      this.mapper.dropPresses();
      return;
    }
    let steps = 1;
    if (Math.abs(dtSec - STEP_SEC) < STEP_SLACK_SEC) {
      this.spareSec = 0;
    } else {
      const wanted = this.spareSec + dtSec;
      steps = Math.min(MAX_STEPS, Math.floor(wanted / STEP_SEC + 1e-6));
      // Time beyond the last allowed step is dropped: a slow frame slows the game, briefly.
      this.spareSec = steps === MAX_STEPS ? 0 : Math.max(0, wanted - steps * STEP_SEC);
    }
    for (let i = 0; i < steps && this.isSteering(); i += 1) {
      this.step(this.mapper.takeIntent(this.gunMuzzle(), this.game.captain.aimDeg));
    }
  }

  private step(intent: Readonly<CaptainIntent>): void {
    stepGame(this.game, intent, STEP_SEC, this.happened);
    this.flushEvents();
  }

  /** Where the captain's gun fires from, or null when nobody is aiming. */
  private gunMuzzle(): Point | null {
    const { captain, duel, run } = this.game;
    const gun = duel ? findPart(run.raft, captain.stationPartId) : null;
    if (!gun) {
      return null;
    }
    duelMuzzle(gun, this.muzzle);
    return this.muzzle;
  }

  private readPointer(): Point | null {
    // Unset until the first event, whatever the types say.
    const at = this.engine.input.pointers.primary.lastScreenPos as Point | null | undefined;
    if (!at) {
      return null;
    }
    this.pointer.x = at.x;
    this.pointer.y = at.y;
    return this.pointer;
  }

  private countPads(): number {
    const { input } = this.context;
    return (
      input.getConnectedGamepadIndices?.().length ?? Number(input.getSnapshot().gamepadConnected)
    );
  }

  private padWasPulled(): boolean {
    const before = this.padCount;
    this.padCount = this.countPads();
    return this.padCount < before;
  }

  // -------------------------------------------------------------- game

  private dispatch(command: GameCommand): boolean {
    const accepted = applyCommand(this.game, command, this.happened);
    if (accepted && (command.type === "newRun" || command.type === "continueRun")) {
      this.isPose = false;
      if (command.type === "newRun") {
        this.savedRun = null;
        clearRun();
      }
    }
    return accepted;
  }

  /** Tells everyone what just happened, once. */
  private flushEvents(): void {
    const { game, happened } = this;
    if (happened.length === 0) {
      return;
    }
    const heard = happened.splice(0);
    let turned = false;
    for (const event of heard) {
      this.rumbleFor(event);
      if (event.type === "phaseChanged") {
        turned = true;
        this.enterPhase(event.from, event.to);
      } else if (event.type === "overlayChanged") {
        turned = true;
      }
    }
    this.audio.handleEvents(heard);
    this.worldView?.handleEvents(heard, game);
    this.ui?.handleEvents(heard, game);
    if (turned) {
      this.mapper.latch(this.context.input);
    }
  }

  private enterPhase(from: PhaseId, phase: PhaseId): void {
    const { game } = this;
    this.spareSec = 0;
    this.guardSec = 0;
    if (isPlayPhase(from) && !isPlayPhase(phase)) {
      this.guardSec = phase === "result" ? RESULT_GUARD_SEC : MENU_GUARD_SEC;
    }
    this.audio.setCrew(game.run.crew);
    if (this.isPose) {
      return;
    }
    // Losing a Cork is final too: leaving from the quay it washed you up at must not bring it back.
    if (phase === "chart" || (phase === "harbour" && game.run.isAshore)) {
      this.savedRun = structuredClone(game.run);
      saveRun(this.savedRun);
    } else if (phase === "result" && game.result) {
      this.savedRun = null;
      clearRun();
      const { outcome, score } = game.result;
      const { bestScore, voyagesWon } = this.records;
      this.records = saveRecords({
        bestScore: Math.max(bestScore, score),
        voyagesWon: voyagesWon + Number(outcome === "won"),
      });
    }
  }

  private rumbleFor(event: SimEvent): void {
    const { input } = this.context;
    if (this.mapper.device !== "gamepad") {
      return;
    }
    if (event.type === "shotFired" && event.owner === "captain") {
      input.rumble?.({ durationMs: 60, weakMagnitude: 0.3, strongMagnitude: 0 });
    } else if (event.type === "partChanged" && event.change === "holed") {
      input.rumble?.({ durationMs: 140, weakMagnitude: 0, strongMagnitude: 0.7 });
    } else if (event.type === "swamped") {
      input.rumble?.({ durationMs: 300, weakMagnitude: 0.8, strongMagnitude: 0.8 });
    }
  }

  private applySettings(settings: GameSettings): void {
    this.settings = settings;
    this.audio.setVolumes(settings.music, settings.sfx);
    this.worldView?.setMotion(settings.shake, settings.wobble);
  }

  /** Drops everything left over from the game before. The debug panel keeps its own pause. */
  private replaceGame(game: GameState): void {
    this.game = game;
    this.happened.length = 0;
    this.spareSec = 0;
    this.guardFrames = 0;
    this.guardSec = 0;
    this.isPaused = false;
    this.setSimFrozen(false);
    this.ui?.openStall(null);
    this.ui?.clearNotices();
    this.ui?.resetPointers();
    this.worldView?.clearVfx();
    this.pauseMenu?.resetPointers();
    this.audio.setCrew(game.run.crew);
    this.mapper.latch(this.context.input);
    this.syncSuspended();
  }

  // -------------------------------------------------------------- pausing

  private setPaused(paused: boolean): void {
    if (paused === this.isPaused) {
      return;
    }
    this.isPaused = paused;
    this.pauseMenu?.overlay.setPauseFocus(0);
    this.pauseMenu?.resetPointers();
    this.leavePause(paused);
  }

  private setPanelPaused(paused: boolean): void {
    if (paused !== this.isPanelPaused) {
      this.isPanelPaused = paused;
      this.leavePause(paused);
    }
  }

  private leavePause(paused: boolean): void {
    this.spareSec = 0;
    this.guardFrames = paused ? 0 : RESUME_GUARD_FRAMES;
    this.mapper.latch(this.context.input);
    this.syncSuspended();
  }

  private syncSuspended(): void {
    this.ui?.setSuspended(this.isPaused || this.isPanelPaused);
  }

  private setSimFrozen(frozen: boolean): void {
    this.isSimFrozen = frozen;
    this.worldView?.setFixedClock(frozen ? STILL_CLOCK_SEC : null);
    this.ui?.setStill(frozen);
  }

  // -------------------------------------------------------------- pictures and sound

  private syncViews(viewDtSec: number): void {
    const { game, mapper } = this;
    const halted = this.isPaused || this.isPanelPaused;
    const dtSec = halted ? 0 : viewDtSec;
    this.worldView?.sync(game, dtSec);
    this.ui?.sync(game, dtSec);
    this.pauseMenu?.sync(this.isPaused, mapper.device);
    this.setCursor(halted || !this.hidesCursor() ? "default" : "none");
    this.audio.setMood(MOODS[game.phase], regionIndex(game.run), isGlum(game.run));
    if (halted) {
      this.audio.stop();
    } else if (!this.audio.isRunning) {
      // The shared context may only turn up later, so this keeps asking.
      this.audio.start();
    }
  }

  private hidesCursor(): boolean {
    const aimsByMouse =
      this.mapper.device === "keyboardMouse" && this.game.captain.stationPartId >= 0;
    return this.isSteering() && !(aimsByMouse && isRaftPhase(this.game.phase));
  }

  private setCursor(cursor: "none" | "default"): void {
    if (cursor !== this.cursor) {
      this.cursor = cursor;
      this.engine.canvas.style.cursor = cursor;
    }
  }

  // -------------------------------------------------------------- debug

  private startGame(seed: number, difficulty: DifficultyId): void {
    const { godMode } = this.game;
    const fresh = createGameState(seed, difficulty);
    fresh.godMode = godMode;
    this.replaceGame(fresh);
    this.dispatch({ type: "newRun", seed, difficulty });
    this.flushEvents();
    this.syncViews(0);
  }

  private showPose(pose: PoseId): void {
    const { godMode } = this.game;
    const game = createPose(pose);
    game.godMode = godMode;
    this.isPose = true;
    this.replaceGame(game);
    this.setSimFrozen(true);
    this.syncViews(0);
  }

  private createDebugBridge(): TidewrackDebugBridge {
    return {
      getGame: () => this.game,
      isPaused: () => this.isPaused,
      isPanelPaused: () => this.isPanelPaused,
      isSimFrozen: () => this.isSimFrozen,
      setSimFrozen: (frozen) => {
        this.setSimFrozen(frozen);
      },
      setPaused: (paused) => {
        this.setPaused(paused);
        this.syncViews(0);
      },
      setPanelPaused: (paused) => {
        this.setPanelPaused(paused);
      },
      stepFrames: (count) => {
        const intent = neutralIntent();
        for (let i = 0; i < count && this.isSteering(); i += 1) {
          this.step(intent);
        }
        this.syncViews(count * STEP_SEC);
      },
      showPose: (pose) => {
        this.showPose(pose);
      },
      startGame: (seed, difficulty = this.settings.difficulty) => {
        this.startGame(seed, difficulty);
      },
      command: (command) => {
        const accepted = this.dispatch(command);
        this.flushEvents();
        this.syncViews(0);
        return accepted;
      },
      change: (edit) => {
        const result = edit(this.game, this.happened);
        this.flushEvents();
        this.syncViews(0);
        return result;
      },
      getDevice: () => this.mapper.device,
      setDevice: (device) => {
        this.mapper.setDeviceOverride(device);
        this.syncViews(0);
      },
      getSettings: () => this.settings,
      setSettings: (settings) => {
        this.applySettings(settings);
      },
      getWorld: () => this.worldView,
      getUi: () => this.ui,
    };
  }
}
