import { Scene } from "excalibur";
import type { DebugRegistry, GameDebugHandle } from "./debug.ts";
import type { InputController, InputReader } from "./input.ts";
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
  private disposePendingShellBackdrop: (() => void) | null = null;
  private excaliburSuspended = false;
  private launchGeneration = 0;
  private sceneTransitionQueue: Promise<void> | null = null;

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
    await this.transitionToScene(this.launcherSceneKey, generation);
    if (generation === this.launchGeneration) {
      this.debug?.setScene(this.launcherSceneKey);
    }
  }

  dispose(): void {
    this.launchGeneration += 1;
    this.disposeActiveCustomGame();
  }

  private transitionToScene(sceneKey: string, generation: number): Promise<void> {
    const execute = (): Promise<void> => {
      if (generation !== this.launchGeneration) {
        return Promise.resolve();
      }
      return this.engine.goToScene(sceneKey);
    };

    const previous = this.sceneTransitionQueue;
    const current = previous ? previous.then(execute, execute) : execute();
    const tracked = current.then(
      () => {
        if (this.sceneTransitionQueue === tracked) {
          this.sceneTransitionQueue = null;
        }
      },
      () => {
        if (this.sceneTransitionQueue === tracked) {
          this.sceneTransitionQueue = null;
        }
      },
    );
    this.sceneTransitionQueue = tracked;
    return current;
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
          await this.transitionToScene(this.launcherSceneKey, generation);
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
    await this.transitionToScene(game.id, generation);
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

  private createGuardedInput(generation: number): InputReader {
    const input = this.input;
    const isCurrent = (): boolean => generation === this.launchGeneration;
    const getChannelSnapshot = input.getChannelSnapshot?.bind(input);
    const getConnectedGamepadIndices = input.getConnectedGamepadIndices?.bind(input);
    const getLastActiveBinding = input.getLastActiveBinding?.bind(input);
    const rumble = input.rumble?.bind(input);
    const setMouseRightAsTriggerLeft = input.setMouseRightAsTriggerLeft?.bind(input);

    return {
      getSnapshot: () => input.getSnapshot(),
      ...(getChannelSnapshot ? { getChannelSnapshot } : {}),
      ...(getConnectedGamepadIndices ? { getConnectedGamepadIndices } : {}),
      ...(getLastActiveBinding ? { getLastActiveBinding } : {}),
      isHeld: (action) => input.isHeld(action),
      justPressed: (action) => input.justPressed(action),
      ...(rumble
        ? {
            rumble: (options) => {
              if (isCurrent()) {
                rumble(options);
              }
            },
          }
        : {}),
      ...(setMouseRightAsTriggerLeft
        ? {
            setMouseRightAsTriggerLeft: (enabled: boolean) => {
              if (isCurrent()) {
                setMouseRightAsTriggerLeft(enabled);
              }
            },
          }
        : {}),
    };
  }

  private createCustomGameContext(generation: number): CustomGameContext {
    return {
      input: this.createGuardedInput(generation),
      returnToLauncher: (): void => {
        if (generation === this.launchGeneration) {
          void this.returnToLauncher();
        }
      },
      debug: this.createGuardedDebug(generation),
      getAudioContext: this.gameContext.getAudioContext,
      uiSounds: this.uiSounds,
      pollInput: () => this.input.poll(),
      isCancelled: () => generation !== this.launchGeneration,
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

  private attachShellLoadingBackdrop(
    mountRoot: HTMLElement,
    game: CustomGameModule,
  ): (() => void) | null {
    if (typeof mountRoot.appendChild !== "function" || !("classList" in mountRoot)) {
      return null;
    }
    const ownerDoc = (mountRoot as Partial<HTMLElement>).ownerDocument;
    if (!ownerDoc || typeof Reflect.get(ownerDoc, "createElement") !== "function") {
      return null;
    }

    const backdrop = ownerDoc.createElement("div");
    backdrop.className = "shell-loading-backdrop";
    backdrop.dataset["shellLoading"] = "true";
    backdrop.dataset["shellLoadingGameId"] = game.id;
    backdrop.style.position = "absolute";
    backdrop.style.inset = "0";
    backdrop.style.zIndex = "2";
    backdrop.style.pointerEvents = "auto";

    const styleEl = ownerDoc.createElement("style");
    styleEl.textContent = [
      `@keyframes shell-loading-shimmer {`,
      `  0% { transform: translateX(-100%); }`,
      `  100% { transform: translateX(260%); }`,
      `}`,
      `.shell-loading-backdrop[data-shell-loading="true"] {`,
      `  background: radial-gradient(ellipse at 50% 24%, #0e241a 0%, #0c0f14 68%);`,
      `  display: flex;`,
      `  align-items: center;`,
      `  justify-content: center;`,
      `  padding: 40px;`,
      `  box-sizing: border-box;`,
      `  user-select: none;`,
      `  font-family: "Segoe UI", system-ui, -apple-system, sans-serif;`,
      `}`,
      `.shell-loading-backdrop .shell-loading-card {`,
      `  width: min(720px, 90%);`,
      `  padding: 40px 48px;`,
      `  border-radius: 16px;`,
      `  background: rgba(12, 18, 24, 0.94);`,
      `  border: 2px solid rgba(16, 185, 129, 0.48);`,
      `  border-top: 4px solid #10b981;`,
      `  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.58);`,
      `  display: flex;`,
      `  flex-direction: column;`,
      `  align-items: center;`,
      `  text-align: center;`,
      `  box-sizing: border-box;`,
      `}`,
      `.shell-loading-backdrop .shell-loading-eyebrow {`,
      `  font-size: 14px;`,
      `  font-weight: 800;`,
      `  letter-spacing: 0.24em;`,
      `  text-transform: uppercase;`,
      `  color: #34d399;`,
      `  margin-bottom: 12px;`,
      `}`,
      `.shell-loading-backdrop .shell-loading-title {`,
      `  font-size: 46px;`,
      `  font-weight: 900;`,
      `  letter-spacing: 0.06em;`,
      `  line-height: 1.08;`,
      `  text-transform: uppercase;`,
      `  color: #f8fafc;`,
      `  text-shadow: 0 4px 20px rgba(16, 185, 129, 0.32);`,
      `  margin: 0;`,
      `}`,
      `.shell-loading-backdrop .shell-loading-track {`,
      `  width: 100%;`,
      `  height: 12px;`,
      `  margin-top: 28px;`,
      `  border-radius: 999px;`,
      `  background: rgba(255, 255, 255, 0.08);`,
      `  border: 1px solid rgba(255, 255, 255, 0.12);`,
      `  overflow: hidden;`,
      `}`,
      `.shell-loading-backdrop .shell-loading-bar {`,
      `  width: 42%;`,
      `  height: 100%;`,
      `  border-radius: 999px;`,
      `  background: linear-gradient(90deg, #059669, #10b981, #34d399);`,
      `  will-change: transform;`,
      `  animation: shell-loading-shimmer 1.35s ease-in-out infinite;`,
      `}`,
      `.shell-loading-backdrop .shell-loading-status {`,
      `  margin-top: 16px;`,
      `  font-size: 16px;`,
      `  font-weight: 600;`,
      `  color: #cbd5e1;`,
      `}`,
    ].join("\n");
    backdrop.appendChild(styleEl);

    const card = ownerDoc.createElement("div");
    card.className = "shell-loading-card";
    backdrop.appendChild(card);

    const eyebrow = ownerDoc.createElement("div");
    eyebrow.className = "shell-loading-eyebrow";
    eyebrow.textContent = "LAUNCHING 3D GAME";
    card.appendChild(eyebrow);

    const title = ownerDoc.createElement("div");
    title.className = "shell-loading-title";
    title.textContent = game.title.toUpperCase();
    card.appendChild(title);

    const track = ownerDoc.createElement("div");
    track.className = "shell-loading-track";
    card.appendChild(track);

    const bar = ownerDoc.createElement("div");
    bar.className = "shell-loading-bar";
    track.appendChild(bar);

    const status = ownerDoc.createElement("div");
    status.className = "shell-loading-status";
    status.textContent = "Loading game modules...";
    card.appendChild(status);

    mountRoot.appendChild(backdrop);

    let disposed = false;
    const disposeBackdrop = (): void => {
      if (disposed) {
        return;
      }
      disposed = true;
      if (this.disposePendingShellBackdrop === disposeBackdrop) {
        this.disposePendingShellBackdrop = null;
      }
      if (typeof backdrop.remove === "function") {
        backdrop.remove();
      } else {
        backdrop.parentNode?.removeChild(backdrop);
      }
    };
    this.disposePendingShellBackdrop = disposeBackdrop;
    return disposeBackdrop;
  }

  private async launchCustomGame(game: CustomGameModule, generation: number): Promise<void> {
    this.disposeActiveCustomGame();

    if (!this.excaliburSuspended) {
      await this.transitionToScene(this.idleSceneKey, generation);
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
    const disposeBackdrop = this.attachShellLoadingBackdrop(mountRoot, game);
    const customContext = this.createCustomGameContext(generation);

    let handle: GameRuntimeHandle;
    try {
      handle = await game.mount(mountRoot, customContext);
    } catch (error) {
      disposeBackdrop?.();
      if (mountRoot !== this.hostContainer && typeof mountRoot.remove === "function") {
        mountRoot.remove();
      }
      if (generation === this.launchGeneration) {
        this.input.setMouseRightAsTriggerLeft?.(true);
        this.hostContainer.style.display = "none";
        this.hostContainer.replaceChildren();
        this.resumeExcaliburHost();
        await this.transitionToScene(this.launcherSceneKey, generation);
        if (generation === this.launchGeneration) {
          this.debug?.setScene(this.launcherSceneKey);
        }
      }
      throw error;
    }

    disposeBackdrop?.();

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
    const pendingBackdrop = this.disposePendingShellBackdrop;
    this.disposePendingShellBackdrop = null;
    pendingBackdrop?.();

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
