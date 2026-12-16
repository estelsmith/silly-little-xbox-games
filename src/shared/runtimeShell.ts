import { Scene } from "excalibur";
import type { DebugRegistry, GameDebugHandle } from "./debug.ts";
import type { InputController } from "./input.ts";
import {
  isCustomGameModule,
  type CustomGameContext,
  type CustomGameModule,
  type ExcaliburGameModule,
  type GameContext,
  type GameModule,
  type GameRuntimeHandle,
  type UiSoundEffects,
} from "./types.ts";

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
  readonly onSuspend?: () => void;
  readonly onResume?: () => void;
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
  private readonly onSuspend?: () => void;
  private readonly onResume?: () => void;
  private readonly gameContext: GameContext;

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
    this.onSuspend = options.onSuspend;
    this.onResume = options.onResume;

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
        let scenePromise: Promise<Scene>;
        try {
          scenePromise = Promise.resolve(game.createScene(this.gameContext));
        } catch (error) {
          scenePromise = Promise.reject(error instanceof Error ? error : new Error(String(error)));
        }
        pending = scenePromise
          .then((scene) => {
            this.engine.addScene(game.id, scene);
            this.loadedExcaliburScenes.add(game.id);
          })
          .finally(() => {
            this.pendingExcaliburLoads.delete(game.id);
          });
        this.pendingExcaliburLoads.set(game.id, pending);
      }
      try {
        await pending;
      } catch (error) {
        if (generation === this.launchGeneration) {
          await this.engine.goToScene(this.launcherSceneKey);
          if (generation === this.launchGeneration) {
            this.debug?.setScene(this.launcherSceneKey);
          }
        }
        throw error;
      }
    }

    if (generation !== this.launchGeneration) {
      return;
    }
    await this.engine.goToScene(game.id);
  }

  private createGuardedDebug(generation: number): DebugRegistry | undefined {
    const debug = this.debug;
    if (!debug) {
      return undefined;
    }
    const isCurrent = (): boolean => generation === this.launchGeneration;
    const register = (handle: GameDebugHandle): void => {
      if (isCurrent()) {
        debug.register(handle);
      }
    };
    const unregister = (gameId: string): void => {
      if (isCurrent()) {
        debug.unregister(gameId);
      }
    };
    const setScene = (sceneKey: string): void => {
      if (isCurrent()) {
        debug.setScene(sceneKey);
      }
    };
    const boundCache = new Map<PropertyKey, unknown>([
      ["register", register],
      ["unregister", unregister],
      ["setScene", setScene],
    ]);
    return new Proxy(debug, {
      get(target, prop): unknown {
        if (boundCache.has(prop)) {
          return boundCache.get(prop);
        }
        const value: unknown = Reflect.get(target, prop, target);
        if (typeof value === "function") {
          const bound = (value as (...args: unknown[]) => unknown).bind(target);
          boundCache.set(prop, bound);
          return bound;
        }
        return value;
      },
    });
  }

  private createCustomGameContext(generation: number): CustomGameContext {
    return {
      input: this.input,
      returnToLauncher: (): void => {
        if (generation === this.launchGeneration) {
          void this.returnToLauncher();
        }
      },
      debug: this.createGuardedDebug(generation),
      getAudioContext: this.gameContext.getAudioContext,
      uiSounds: this.uiSounds,
      pollInput: () => this.input.poll(),
    };
  }

  private createCustomMountRoot(): HTMLElement {
    const ownerDoc = (this.hostContainer as Partial<HTMLElement>).ownerDocument;
    if (ownerDoc) {
      const wrapper = ownerDoc.createElement("div");
      wrapper.style.position = "relative";
      wrapper.style.width = "100%";
      wrapper.style.height = "100%";
      wrapper.style.display = "flex";
      wrapper.style.alignItems = "center";
      wrapper.style.justifyContent = "center";
      this.hostContainer.replaceChildren(wrapper);
      return wrapper;
    }
    this.hostContainer.replaceChildren();
    return this.hostContainer;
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
      this.onSuspend?.();
      this.engine.canvas.style.display = "none";
      this.excaliburSuspended = true;
    }

    const mountRoot = this.createCustomMountRoot();
    this.hostContainer.style.display = "flex";
    const customContext = this.createCustomGameContext(generation);

    let handle: GameRuntimeHandle;
    try {
      handle = await game.mount(mountRoot, customContext);
    } catch (error) {
      if (mountRoot !== this.hostContainer && typeof mountRoot.remove === "function") {
        mountRoot.remove();
      }
      if (generation === this.launchGeneration) {
        this.input.setMouseRightAsTriggerLeft?.(true);
        this.hostContainer.style.display = "none";
        this.hostContainer.replaceChildren();
        this.resumeExcaliburHost();
        await this.engine.goToScene(this.launcherSceneKey);
        if (generation === this.launchGeneration) {
          this.debug?.setScene(this.launcherSceneKey);
        }
      }
      throw error;
    }

    if (generation !== this.launchGeneration) {
      handle.dispose();
      if (mountRoot !== this.hostContainer && typeof mountRoot.remove === "function") {
        mountRoot.remove();
      }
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
    this.input.setMouseRightAsTriggerLeft?.(true);
    this.hostContainer.style.display = "none";
    this.hostContainer.replaceChildren();
  }

  private resumeExcaliburHost(): void {
    if (!this.excaliburSuspended) {
      return;
    }
    this.onResume?.();
    this.engine.canvas.style.display = "block";
    this.engine.setInputEnabled(true);
    if (!this.engine.clock.isRunning) {
      this.engine.clock.start();
    }
    this.excaliburSuspended = false;
  }
}
