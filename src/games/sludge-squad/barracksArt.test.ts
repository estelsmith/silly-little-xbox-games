import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { RenderTargetTexture } from "@babylonjs/core/Materials/Textures/renderTargetTexture";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BarracksArtStudio } from "./barracksArt.ts";
import type { ToxicModelCatalog } from "./modelCatalog.ts";

describe("BarracksArtStudio", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Asks for the same picture on every frame, as the open Barracks does. */
  async function browse(frames: number, readPixels: () => Promise<ArrayBufferView> | null) {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const render = vi
      .spyOn(RenderTargetTexture.prototype, "render")
      .mockImplementation(() => undefined);
    vi.spyOn(RenderTargetTexture.prototype, "isReadyForRendering").mockReturnValue(true);
    vi.spyOn(RenderTargetTexture.prototype, "readPixels").mockImplementation(readPixels);
    const instantiate = vi.fn(() => {
      const root = CreateBox("gun", {}, scene);
      CreateBox("part", {}, scene).parent = root;
      const dispose = (): void => {
        root.dispose();
      };
      return { root, animationGroups: [], dispose };
    });
    const pixels = { putImageData: vi.fn(), createImageData: (): object => ({ data: [] }) };
    const canvas = { getContext: (): object => pixels };
    const doc = { createElement: (): object => canvas };
    const onReady = vi.fn();
    const studio = new BarracksArtStudio(
      scene,
      { instantiate } as unknown as ToxicModelCatalog,
      doc as unknown as Document,
      onReady,
    );
    const run = async (count: number): Promise<void> => {
      for (let i = 0; i < count; i += 1) {
        studio.request("katana");
        studio.update();
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      }
    };
    await run(frames);
    return { studio, render, onReady, run, engine };
  }

  it("renders a picture once and hands it over", async () => {
    const still = new Float32Array(512 * 512 * 4).fill(1);
    const { render, onReady, engine } = await browse(40, () => Promise.resolve(still));
    expect(render).toHaveBeenCalledTimes(1);
    expect(onReady).toHaveBeenCalledTimes(1);
    engine.dispose();
  });

  const failures: readonly [string, () => Promise<ArrayBufferView> | null][] = [
    ["an empty picture", () => Promise.resolve(new Float32Array(512 * 512 * 4))],
    ["an unexpected pixel format", () => Promise.resolve(new Uint8Array(16))],
    ["a rejected read", () => Promise.reject(new Error("context lost"))],
    ["no read at all", () => null],
    [
      "a render that throws",
      () => {
        throw new Error("lost");
      },
    ],
  ];

  it.each(failures)(
    "gives up after %s instead of rendering it for ever",
    async (_name, readPixels) => {
      const { studio, render, onReady, run, engine } = await browse(40, readPixels);
      expect(render).toHaveBeenCalledTimes(1);
      expect(onReady).not.toHaveBeenCalled();
      // Reopening the Barracks is a fresh start
      studio.clear();
      await run(40);
      expect(render).toHaveBeenCalledTimes(2);
      engine.dispose();
    },
  );
});
