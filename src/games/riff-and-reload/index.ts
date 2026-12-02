import type { Scene } from "excalibur";
import type { GameContext, GameModule } from "../../shared/types.ts";
import previewUrl from "./preview.svg";
import { RiffAndReloadScene } from "./scene/riffAndReloadScene.ts";

export const riffAndReload: GameModule = {
  id: "riff-and-reload",
  title: "Riff & Reload",
  description: "Heavy metal twin-stick arena with active reloads, dash, amp blasts & bosses.",
  previewImage: previewUrl,
  createScene(context: GameContext): Scene {
    return new RiffAndReloadScene(context);
  },
};
