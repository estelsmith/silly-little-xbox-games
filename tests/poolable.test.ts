import { Actor, CoordPlane, Label, PointerComponent, Rectangle, Scene, vec } from "excalibur";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  PoolableComponent,
  detachNonLabelGraphics,
  findOldestLivePoolActor,
  flushSceneQueries,
  freezeActors,
  isLiveActor,
  isLiveLabel,
  optimizeStaticActor,
  parkPooledEntity,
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

  it("parks a live pooled entity once and never kills a standalone one", () => {
    const pooled = new Actor();
    const release = vi.fn(() => {
      pooled.get(PoolableComponent).inPool = true;
    });
    pooled.addComponent(new PoolableComponent(release));
    parkPooledEntity(pooled);
    parkPooledEntity(pooled);
    expect(release).toHaveBeenCalledTimes(1);

    const standalone = new Actor();
    parkPooledEntity(standalone);
    expect(standalone.isKilled).toBe(false);

    const killed = new Actor();
    new Scene().add(killed);
    const releaseKilled = vi.fn();
    killed.addComponent(new PoolableComponent(releaseKilled));
    killed.kill();
    parkPooledEntity(killed);
    expect(releaseKilled).not.toHaveBeenCalled();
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

  it("detaches non-Label graphics, flushes scene queries, optimizes static actors, and finds oldest pool slots", () => {
    const scene = new Scene();
    const q = scene.world.query([PointerComponent]);
    const spriteActor = new Actor({ pos: vec(10, 10), width: 20, height: 20 });
    spriteActor.graphics.use(new Rectangle({ width: 20, height: 20 }));
    const label = new Label({ text: "Keep", pos: vec(20, 20) });
    scene.add(spriteActor);
    scene.add(label);
    expect(q.entities).toHaveLength(2);

    optimizeStaticActor(spriteActor, { screenSpace: true });
    expect(spriteActor.has(PointerComponent)).toBe(false);
    expect(spriteActor.hasTag("ex.is_sleeping")).toBe(true);
    expect(spriteActor.graphics.forceOnScreen).toBe(true);
    expect(spriteActor.transform.coordPlane).toBe(CoordPlane.Screen);

    detachNonLabelGraphics(scene.world.entityManager.entities);
    expect(spriteActor.graphics.current).toBeUndefined();
    expect(label.graphics.current).toBeDefined();

    scene.clear(false);
    flushSceneQueries(scene);
    expect(q.entities).toHaveLength(0);

    const a1 = new Actor();
    const a2 = new Actor();
    const a3 = new Actor();
    scene.add(a3);
    a3.kill();
    expect(a3.isKilled).toBe(true);
    const ages = new Map<Actor, number>([
      [a1, 1.8],
      [a2, 0.15],
      [a3, 0.01],
    ]);
    expect(findOldestLivePoolActor([a1, a2, a3], (a) => ages.get(a) ?? 0)).toBe(a2);
  });
});
