import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Scene, type Engine, type SceneActivationContext } from "excalibur";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { games } from "../src/games/registry.ts";
import { DebugRegistry } from "../src/shared/debug.ts";
import { createEmptyActionMap, type InputReader } from "../src/shared/input.ts";
import { isCustomGameModule } from "../src/shared/types.ts";
import { installCanvasMock } from "./helpers/canvasMock.ts";

vi.mock("@babylonjs/core/Engines/engine", () => ({
  Engine: class HeadlessBabylonEngine extends NullEngine {},
}));

describe("Game Module Contracts", () => {
  let restoreCanvas: () => void;

  beforeAll(() => {
    restoreCanvas = installCanvasMock();
  });

  afterAll(() => {
    restoreCanvas();
  });

  it("registers every game module under src/games/*/index.ts in src/games/registry.ts", () => {
    const discovered = import.meta.glob("../src/games/*/index.ts");
    const diskGameIds = Object.keys(discovered)
      .map((filePath) => /\/games\/([^/]+)\/index\.ts$/.exec(filePath)?.[1] ?? "")
      .filter((id) => id.length > 0)
      .sort();

    const registeredIds = games.map((g) => g.id).sort();
    expect(registeredIds).toEqual(diskGameIds);
  });

  it("enforces debug handle registration/unregistration and cursor restoration across all games", async () => {
    const mockInput: InputReader = {
      getSnapshot: () => ({
        held: createEmptyActionMap(),
        justPressed: createEmptyActionMap(),
        moveX: 0,
        moveY: 0,
        aimX: 0,
        aimY: 0,
        gamepadConnected: false,
      }),
      isHeld: () => false,
      justPressed: () => false,
    };

    for (const game of games) {
      const debug = new DebugRegistry();
      const returnToLauncher = vi.fn();

      if (isCustomGameModule(game)) {
        const children: unknown[] = [];
        const container = {
          clientWidth: 1280,
          clientHeight: 720,
          style: { cursor: "default" },
          ownerDocument: {
            createElement: () => ({
              dataset: {},
              style: { width: "", height: "", display: "", touchAction: "", outline: "" },
              width: 0,
              height: 0,
              tabIndex: 0,
              getContext: () => null,
              remove: () => {},
            }),
          },
          appendChild: (node: unknown) => {
            children.push(node);
            return node;
          },
        } as unknown as HTMLElement;

        const handle = await game.mount(container, {
          input: mockInput,
          pollInput: () => mockInput.getSnapshot(),
          returnToLauncher,
          debug,
          getAudioContext: () => null,
        });
        expect(debug.getActive()?.gameId).toBe(game.id);
        expect(debug.getState()).not.toBeNull();

        handle.dispose();
        expect(debug.getActive()).toBeNull();
        expect(container.style.cursor).toBe("default");
        continue;
      }

      const scene = await game.createScene({
        input: mockInput,
        returnToLauncher,
        debug,
        getAudioContext: () => null,
      });
      expect(scene).toBeInstanceOf(Scene);

      const canvasStyle = { cursor: "default" };
      const fakeEngine = {
        drawWidth: 1280,
        drawHeight: 720,
        canvas: { style: canvasStyle },
        input: { pointers: { primary: { lastWorldPos: null } } },
        stats: { currFrame: { actors: { killed: 0 } } },
      } as unknown as Engine;

      Object.defineProperty(scene, "engine", {
        configurable: true,
        value: fakeEngine,
      });

      scene.onInitialize(fakeEngine);
      scene.onActivate({ engine: fakeEngine } as SceneActivationContext<unknown>);

      // Every game must register its own GameDebugHandle matching its registry id
      expect(debug.getActive()?.gameId).toBe(game.id);
      expect(debug.getState()).not.toBeNull();

      // Every game must unregister its debug handle and restore the default cursor on deactivate
      scene.onDeactivate({ engine: fakeEngine } as SceneActivationContext);
      expect(debug.getActive()).toBeNull();
      expect(canvasStyle.cursor).toBe("default");
    }
  }, 20_000);
});
