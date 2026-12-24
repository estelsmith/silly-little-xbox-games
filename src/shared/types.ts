import type { Scene } from "excalibur";
import type { DebugRegistry } from "./debug.ts";
import type { InputReader, InputSnapshot } from "./input.ts";

export interface UiSoundEffects {
  playMove(): void;
  playConfirm(): void;
  playBack(): void;
}

export interface GameContext {
  readonly input: InputReader;
  readonly returnToLauncher: () => void;
  readonly debug?: DebugRegistry;
  readonly getAudioContext?: () => AudioContext | null;
  readonly uiSounds?: UiSoundEffects;
}

export interface CustomGameContext extends GameContext {
  readonly pollInput: () => InputSnapshot;
  readonly isCancelled?: () => boolean;
}

export interface GameRuntimeHandle {
  start(): void;
  dispose(): void;
}

interface GameMetadata {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly previewImage: string;
}

export interface ExcaliburGameModule extends GameMetadata {
  readonly runtime?: "excalibur";
  createScene(context: GameContext): Scene | Promise<Scene>;
}

export interface CustomGameModule extends GameMetadata {
  readonly runtime: "babylon";
  mount(
    container: HTMLElement,
    context: CustomGameContext,
  ): GameRuntimeHandle | Promise<GameRuntimeHandle>;
}

export type GameModule = ExcaliburGameModule | CustomGameModule;

export function isCustomGameModule(game: GameModule): game is CustomGameModule {
  return game.runtime === "babylon";
}
