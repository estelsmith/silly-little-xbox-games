import type { GameContext, GameModule } from "../shared/types.ts";
import gameTwoPreviewUrl from "./game-two/preview.svg";
import riffAndReloadPreviewUrl from "./riff-and-reload/preview.svg";

export const games: readonly GameModule[] = [
  {
    id: "riff-and-reload",
    title: "Riff & Reload",
    description: "Heavy metal twin-stick arena with active reloads, dash, amp blasts & bosses.",
    previewImage: riffAndReloadPreviewUrl,
    async createScene(context: GameContext) {
      const { createRiffAndReloadScene } = await import("./riff-and-reload/index.ts");
      return createRiffAndReloadScene(context);
    },
  },
  {
    id: "game-two",
    title: "Game 2",
    description: "Second example Excalibur.js scene to verify switching between games.",
    previewImage: gameTwoPreviewUrl,
    async createScene(context: GameContext) {
      const { createGameTwoScene } = await import("./game-two/index.ts");
      return createGameTwoScene(context);
    },
  },
];
