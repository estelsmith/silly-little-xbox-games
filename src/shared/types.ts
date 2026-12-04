import type { Scene } from "excalibur";
import type { DebugRegistry } from "./debug.ts";
import type { InputReader } from "./input.ts";

interface UiSoundEffects {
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

export interface GameModule {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly previewImage: string;
  createScene(context: GameContext): Scene | Promise<Scene>;
}
