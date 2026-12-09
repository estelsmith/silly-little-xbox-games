import { Actor, Label, Scene, vec } from "excalibur";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  PoolableComponent,
  freezeActors,
  isLiveActor,
  isLiveLabel,
  releaseEntity,
  unfreezeActors,
} from "../src/shared/poolable.ts";
import { installCanvasMock } from "./helpers/canvasMock.ts";

describe("shared poolable & pause-freeze helpers", () => {
  let restoreCanvas: () => void;

  beforeAll(() => {
    restoreCanvas = installCanvasMock();
  });

  afterAll(() => {
    restoreCanvas();
  });
  it("tracks pooled and standalone actors/labels accurately and releases idempotently", () => {
    const scene = new Scene();
    const actor = new Actor({ pos: vec(10, 20) });
    const label = new Label({ text: "+100", pos: vec(10, 20) });
    scene.add(actor);
    scene.add(label);

    expect(isLiveActor(actor)).toBe(true);
    expect(isLiveLabel(label)).toBe(true);
    expect(isLiveActor(label)).toBe(true); // Label extends Actor in Excalibur

    const releaseSpy = vi.fn(() => {
      actor.get(PoolableComponent).inPool = true;
    });
    actor.addComponent(new PoolableComponent(releaseSpy));

    releaseEntity(actor);
    expect(releaseSpy).toHaveBeenCalledOnce();
    expect(isLiveActor(actor)).toBe(false);
    expect(actor.isKilled).toBe(false);

    // Second release while already inPool is a no-op
    releaseEntity(actor);
    expect(releaseSpy).toHaveBeenCalledOnce();

    // Standalone entity falls back to kill()
    releaseEntity(label);
    expect(label.isKilled).toBe(true);
    expect(isLiveLabel(label)).toBe(false);
    releaseEntity(label);
    expect(label.isKilled).toBe(true);
  });

  it("freezes and restores live actor velocities without clobbering or leaking to parked entities", () => {
    const mover = new Actor({ pos: vec(0, 0), vel: vec(120, -45) });
    mover.angularVelocity = 3.5;
    const stationary = new Actor({ pos: vec(0, 0), vel: vec(0, 0) });
    const pooled = new Actor({ pos: vec(0, 0), vel: vec(200, 0) });
    pooled.addComponent(
      new PoolableComponent(() => {
        pooled.get(PoolableComponent).inPool = true;
        pooled.vel.setTo(0, 0);
      }),
    );

    const saved = freezeActors([mover, stationary, pooled]);
    expect(saved.has(mover)).toBe(true);
    expect(saved.has(stationary)).toBe(false);
    expect(saved.has(pooled)).toBe(true);
    expect(mover.vel.x).toBe(0);
    expect(mover.vel.y).toBe(0);
    expect(mover.angularVelocity).toBe(0);

    // Calling freezeActors a second time while already frozen preserves the original velocity
    freezeActors([mover, stationary, pooled], saved);
    expect(saved.get(mover)).toEqual({ vx: 120, vy: -45, angularVelocity: 3.5 });

    // Releasing a pooled actor while paused prevents velocity restoration on unfreeze
    releaseEntity(pooled);

    unfreezeActors(saved);
    expect(saved.size).toBe(0);
    expect(mover.vel.x).toBe(120);
    expect(mover.vel.y).toBe(-45);
    expect(mover.angularVelocity).toBe(3.5);
    expect(pooled.vel.x).toBe(0);
  });
});
