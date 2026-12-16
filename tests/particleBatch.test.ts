import { Scene } from "excalibur";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CircleParticleBatch } from "../src/shared/particleBatch.ts";
import { installCanvasMock } from "./helpers/canvasMock.ts";

describe("CircleParticleBatch", () => {
  let restoreCanvas: () => void;

  beforeAll(() => {
    restoreCanvas = installCanvasMock();
  });

  afterAll(() => {
    restoreCanvas();
  });

  it("caps active slots in a ring buffer, steps physics with scroll, draws, and clears", () => {
    const scene = new Scene();
    const batch = new CircleParticleBatch({
      name: "test-particles",
      width: 1280,
      height: 720,
      maxParticles: 6,
      z: 20,
      defaultDrag: 4.5,
    });
    batch.attachToScene(scene);
    expect(scene.actors).toContain(batch.actor);

    batch.spawnBurst(100, 100, 10, "#fde047", 120, 4, 0.4);
    expect(batch.activeCount).toBe(6);

    batch.spawnParticle(200, 200, 50, 0, "#ef4444", 3, 0.25, 2.0);
    expect(batch.activeCount).toBe(6);

    const drawCircle = vi.fn();
    const save = vi.fn();
    const restore = vi.fn();
    batch.actor.graphics.onPostDraw?.({ drawCircle, save, restore, opacity: 1 } as never, 16);
    expect(save).toHaveBeenCalledOnce();
    expect(restore).toHaveBeenCalledOnce();
    expect(drawCircle).toHaveBeenCalledTimes(6);

    batch.step(0.1, 10);
    expect(batch.activeCount).toBeGreaterThan(0);

    batch.step(1.0);
    expect(batch.activeCount).toBe(0);

    batch.spawnBurst(50, 50, 3, "#38bdf8");
    expect(batch.activeCount).toBe(3);
    batch.clear();
    expect(batch.activeCount).toBe(0);
  });
});
