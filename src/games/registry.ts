import type { CustomGameContext, GameContext, GameModule } from "../shared/types.ts";
import highwayInterceptorPreviewUrl from "./highway-interceptor/preview.svg";
import hoppersCrossingPreviewUrl from "./hoppers-crossing/preview.svg";
import imDigginYourHolePreviewUrl from "./im-diggin-your-hole/preview.svg";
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
    id: "highway-interceptor",
    title: "Highway Interceptor",
    description: "Spy-action coastal pursuit: ram rivals, dodge traffic & dock the Weapons Van.",
    previewImage: highwayInterceptorPreviewUrl,
    async createScene(context: GameContext) {
      const { createHighwayInterceptorScene } = await import("./highway-interceptor/index.ts");
      return createHighwayInterceptorScene(context);
    },
  },
  {
    id: "hoppers-crossing",
    title: "Hopper's Crossing",
    description: "Dodge busy traffic, ride logs & diving turtles, and fill 5 lily-pad bays.",
    previewImage: hoppersCrossingPreviewUrl,
    async createScene(context: GameContext) {
      const { createHoppersCrossingScene } = await import("./hoppers-crossing/index.ts");
      return createHoppersCrossingScene(context);
    },
  },
  {
    id: "im-diggin-your-hole",
    title: "I'm Diggin' Your Hole",
    description: "3D backyard excavation: carve deep holes, sell buried loot & upgrade gear.",
    previewImage: imDigginYourHolePreviewUrl,
    runtime: "babylon",
    async mount(container: HTMLElement, context: CustomGameContext) {
      const { mountImDigginYourHole } = await import("./im-diggin-your-hole/index.ts");
      return mountImDigginYourHole(container, context);
    },
  },
];
