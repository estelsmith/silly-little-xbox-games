import type { Scene } from "excalibur";
import type { ExcaliburInput } from "./input.ts";

export interface GameContext {
  readonly input: ExcaliburInput;
  readonly returnToLauncher: () => void;
}

export interface GameModule {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly previewImage: string;
  createScene(context: GameContext): Scene;
}
