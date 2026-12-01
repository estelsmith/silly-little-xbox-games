import type { Scene } from "excalibur";
import type { GameContext, GameModule } from "../../shared/types.ts";
import previewUrl from "./preview.svg";
import { RiffAndReloadScene } from "./scene/riffAndReloadScene.ts";

export const riffAndReload: GameModule = {
  id: "riff-and-reload",
  title: "Riff & Reload",
  description: "Twin-stick bullet-hell arena shooter with grenades and reactive heavy metal.",
  previewImage: previewUrl,
  createScene(context: GameContext): Scene {
    return new RiffAndReloadScene(context);
  },
};
