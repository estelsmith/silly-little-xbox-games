import { Scene } from "excalibur";
import type { DebugRegistry } from "./debug.ts";
import type { InputController } from "./input.ts";
import {
  isCustomGameModule,
  type CustomGameContext,
  type CustomGameModule,
  type ExcaliburGameModule,
  type GameContext,
  type GameModule,
  type GameRuntimeHandle,
} from "./types.ts";

interface UiSoundEffects {
  playMove(): void;
  playConfirm(): void;
  playBack(): void;
}

export interface ExcaliburHostEngine {
  readonly canvas: { readonly style: { display: string } };
  readonly clock: {
    readonly isRunning: boolean;
    start(): void;
    stop(): void;
  };
  addScene(key: string, scene: Scene): void;
  goToScene(key: string): Promise<void>;
  setInputEnabled(enabled: boolean): void;
}

export interface GameRuntimeShellOptions {
  readonly engine: ExcaliburHostEngine;
  readonly input: InputController;
  readonly launcherSceneKey: string;
  readonly hostContainer: HTMLElement;
  readonly idleSceneKey?: string;
  readonly debug?: DebugRegistry;
  readonly getAudioContext?: () => AudioContext | null;
  readonly uiSounds?: UiSoundEffects;
}

interface ActiveCustomGame {
  readonly id: string;
  readonly handle: GameRuntimeHandle;
}

export class GameRuntimeShell {
  private readonly engine: ExcaliburHostEngine;
  private readonly input: InputController;
  private readonly launcherSceneKey: string;
  private readonly idleSceneKey: string;
  private readonly hostContainer: HTMLElement;
  private readonly debug?: DebugRegistry;
  private readonly uiSounds?: UiSoundEffects;
  private readonly gameContext: GameContext;
  private readonly customGameContext: CustomGameContext;

  private readonly loadedExcaliburScenes = new Set<string>();
  private readonly pendingExcaliburLoads = new Map<string, Promise<void>>();
  private activeCustomGame: ActiveCustomGame | null = null;
  private excaliburSuspended = false;
  private launchGeneration = 0;

  constructor(options: GameRuntimeShellOptions) {
    this.engine = options.engine;
    this.input = options.input;
    this.launcherSceneKey = options.launcherSceneKey;
    this.idleSceneKey = options.idleSceneKey ?? "__idle__";
    this.hostContainer = options.hostContainer;
    this.debug = options.debug;
    this.uiSounds = options.uiSounds;

    this.engine.addScene(this.idleSceneKey, new Scene());

    const returnToLauncher = (): void => {
      void this.returnToLauncher();
    };

    this.gameContext = {
      input: this.input,
      returnToLauncher,
      debug: this.debug,
      getAudioContext: options.getAudioContext,
      uiSounds: this.uiSounds,
    };

    this.customGameContext = {
      ...this.gameContext,
      pollInput: () => this.input.poll(),
    };
  }

  isCustomRuntimeActive(): boolean {
    return this.activeCustomGame !== null || this.excaliburSuspended;
  }

  getActiveCustomGameId(): string | null {
    return this.activeCustomGame?.id ?? null;
  }

  async launch(game: GameModule): Promise<void> {
    const generation = ++this.launchGeneration;

    if (isCustomGameModule(game)) {
      await this.launchCustomGame(game, generation);
      return;
    }

    await this.launchExcaliburGame(game, generation);
  }

  async returnToLauncher(): Promise<void> {
    const generation = ++this.launchGeneration;
    this.uiSounds?.playBack();
    this.disposeActiveCustomGame();
    this.resumeExcaliburHost();

    if (generation !== this.launchGeneration) {
      return;
    }
    await this.engine.goToScene(this.launcherSceneKey);
    if (generation === this.launchGeneration) {
      this.debug?.setScene(this.launcherSceneKey);
    }
  }

  dispose(): void {
    this.launchGeneration += 1;
    this.disposeActiveCustomGame();
  }

  private async launchExcaliburGame(game: ExcaliburGameModule, generation: number): Promise<void> {
    this.disposeActiveCustomGame();
    this.resumeExcaliburHost();

    if (!this.loadedExcaliburScenes.has(game.id)) {
      let pending = this.pendingExcaliburLoads.get(game.id);
      if (!pending) {
        pending = Promise.resolve(game.createScene(this.gameContext))
          .then((scene) => {
            this.engine.addScene(game.id, scene);
            this.loadedExcaliburScenes.add(game.id);
          })
          .finally(() => {
            this.pendingExcaliburLoads.delete(game.id);
          });
        this.pendingExcaliburLoads.set(game.id, pending);
      }
      await pending;
    }

    if (generation !== this.launchGeneration) {
      return;
    }
    await this.engine.goToScene(game.id);
  }

  private async launchCustomGame(game: CustomGameModule, generation: number): Promise<void> {
    this.disposeActiveCustomGame();

    if (!this.excaliburSuspended) {
      await this.engine.goToScene(this.idleSceneKey);
      if (generation !== this.launchGeneration) {
        return;
      }
      this.engine.setInputEnabled(false);
      if (this.engine.clock.isRunning) {
        this.engine.clock.stop();
      }
      this.engine.canvas.style.display = "none";
      this.excaliburSuspended = true;
    }

    this.hostContainer.replaceChildren();
    this.hostContainer.style.display = "flex";

    let handle: GameRuntimeHandle;
    try {
      handle = await game.mount(this.hostContainer, this.customGameContext);
    } catch (error) {
      if (generation === this.launchGeneration) {
        this.resumeExcaliburHost();
        await this.engine.goToScene(this.launcherSceneKey);
        this.debug?.setScene(this.launcherSceneKey);
      }
      throw error;
    }

    if (generation !== this.launchGeneration) {
      handle.dispose();
      return;
    }

    this.activeCustomGame = { id: game.id, handle };
    this.debug?.setScene(game.id);
    handle.start();
  }

  private disposeActiveCustomGame(): void {
    const active = this.activeCustomGame;
    this.activeCustomGame = null;
    if (active) {
      active.handle.dispose();
      this.debug?.unregister(active.id);
    }
    this.hostContainer.style.display = "none";
    this.hostContainer.replaceChildren();
  }

  private resumeExcaliburHost(): void {
    if (!this.excaliburSuspended) {
      return;
    }
    this.engine.canvas.style.display = "block";
    this.engine.setInputEnabled(true);
    if (!this.engine.clock.isRunning) {
      this.engine.clock.start();
    }
    this.excaliburSuspended = false;
  }
}
