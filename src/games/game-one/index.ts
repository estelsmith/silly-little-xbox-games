import type { GameContext, GameModule } from "../../shared/types.ts";
import previewUrl from "./preview.svg";

let cleanup: (() => void) | null = null;

export const gameOne: GameModule = {
  id: "game-one",
  title: "Game 1",
  description: "Example placeholder game to verify launching, controls, and returning to the menu.",
  previewImage: previewUrl,

  mount(container: HTMLElement, context: GameContext): void {
    const wrapper = document.createElement("div");
    wrapper.className = "placeholder-game placeholder-game--one";

    const heading = document.createElement("h1");
    heading.className = "placeholder-game-title";
    heading.textContent = "Game 1";

    const hint = document.createElement("p");
    hint.className = "placeholder-game-hint";
    hint.textContent = "Press Menu / Esc or click below to return to the launcher.";

    const backButton = document.createElement("button");
    backButton.type = "button";
    backButton.className = "placeholder-back-button";
    backButton.textContent = "Back to Launcher";

    const handleBack = (): void => {
      context.exitToLauncher();
    };
    backButton.addEventListener("click", handleBack);

    wrapper.append(heading, hint, backButton);
    container.append(wrapper);

    cleanup = (): void => {
      backButton.removeEventListener("click", handleBack);
      wrapper.remove();
    };
  },

  unmount(): void {
    cleanup?.();
    cleanup = null;
  },
};
