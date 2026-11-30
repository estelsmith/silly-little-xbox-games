import type { InputManager } from "./input.ts";

export interface GameContext {
  readonly input: InputManager;
  readonly exitToLauncher: () => void;
}

export interface GameModule {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly previewImage: string;
  mount(container: HTMLElement, context: GameContext): void;
  unmount(): void;
}
