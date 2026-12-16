import type { Actor, Label, Scene } from "excalibur";
import { PoolableComponent, optimizeStaticActor } from "../../../shared/poolable.ts";
import { LaneObjectComponent, type LaneObjectConfig } from "../components/laneObjectComponent.ts";
import { VfxComponent } from "../components/vfxComponent.ts";
import { GRID_ROWS, MAX_FLOATING_TEXTS } from "../config.ts";
import {
  VFX_PARK_X,
  VFX_PARK_Y,
  configureFloatingTextEntity,
  createPooledFloatingTextEntity,
} from "../entities/floatingTextEntity.ts";
import { configureLaneObjectEntity, createLaneObjectEntity } from "../entities/laneObjectEntity.ts";

/**
 * Pre-warmed entity pools for Hopper's Crossing:
 * - Floating text Labels: PoolableComponent-managed, zero steady-state new Label() / .kill() churn
 * - Lane object Actors: PoolableComponent-managed + row-indexed lookup buckets (`lanesByRow`)
 */
export class HoppersEntityPools {
  private readonly floatingTextSlots: Label[] = [];
  private readonly laneFree: Actor[] = [];
  private readonly laneActive: Actor[] = [];
  private readonly lanesByRow: Actor[][] = Array.from({ length: GRID_ROWS }, () => []);
  private spawnSequence = 0;
  private warmed = false;

  constructor(private readonly scene: Scene) {}

  get activeLaneActors(): readonly Actor[] {
    return this.laneActive;
  }

  getLanesInRow(row: number): readonly Actor[] {
    return this.lanesByRow[row] ?? [];
  }

  warm(): void {
    if (this.warmed) {
      return;
    }
    this.warmed = true;
    for (let i = 0; i < MAX_FLOATING_TEXTS; i += 1) {
      const label = createPooledFloatingTextEntity();
      const poolable = new PoolableComponent(() => {
        if (poolable.inPool) return;
        poolable.inPool = true;
        label.get(VfxComponent).deactivate();
        label.graphics.isVisible = false;
        label.pos.setTo(VFX_PARK_X, VFX_PARK_Y);
      });
      poolable.inPool = true;
      label.addComponent(poolable);
      this.floatingTextSlots.push(label);
      this.scene.add(label);
    }
  }

  acquireLaneActor(x: number, config: LaneObjectConfig): Actor {
    let actor = this.laneFree.pop();
    if (actor && !actor.isKilled) {
      configureLaneObjectEntity(actor, x, config);
    } else {
      actor = createLaneObjectEntity(x, config);
      optimizeStaticActor(actor, { staticMotion: true, forceOnScreen: false });
      const created = actor;
      const poolable = new PoolableComponent(() => {
        if (poolable.inPool) return;
        poolable.inPool = true;
        created.get(LaneObjectComponent).deactivate();
        created.graphics.isVisible = false;
        created.pos.setTo(VFX_PARK_X, VFX_PARK_Y);
        this.laneFree.push(created);
      });
      actor.addComponent(poolable);
      this.scene.add(actor);
    }
    actor.get(PoolableComponent).inPool = false;
    this.laneActive.push(actor);
    const bucket = this.lanesByRow[config.row];
    if (bucket) {
      bucket.push(actor);
    }
    return actor;
  }

  releaseAllLaneActors(): void {
    for (const actor of this.laneActive) {
      if (actor.isKilled) {
        continue;
      }
      const poolable = actor.get(PoolableComponent);
      if (!poolable.inPool) {
        poolable.releaseToPool();
      }
    }
    this.laneActive.length = 0;
    for (const bucket of this.lanesByRow) {
      bucket.length = 0;
    }
  }

  detachAllLaneGraphics(): void {
    this.releaseAllLaneActors();
    for (const actor of this.laneFree) {
      if (actor.isKilled) {
        continue;
      }
      actor.graphics.remove("default");
      actor.get(LaneObjectComponent).lastGraphicKey = "";
    }
  }

  clear(): void {
    this.floatingTextSlots.length = 0;
    this.laneFree.length = 0;
    this.laneActive.length = 0;
    for (const bucket of this.lanesByRow) {
      bucket.length = 0;
    }
    this.spawnSequence = 0;
    this.warmed = false;
  }

  spawnFloatingText(
    x: number,
    y: number,
    text: string,
    colorHex = "#fde047",
    size = 20,
    lifetimeSec = 0.95,
  ): Label {
    this.warm();
    let target: Label | null = null;
    let oldestActive: Label | null = null;
    let oldestOrder = Number.POSITIVE_INFINITY;

    for (const slot of this.floatingTextSlots) {
      if (slot.isKilled) {
        continue;
      }
      const vfx = slot.get(VfxComponent);
      if (!vfx.active) {
        target = slot;
        break;
      }
      if (vfx.spawnOrder < oldestOrder) {
        oldestOrder = vfx.spawnOrder;
        oldestActive = slot;
      }
    }

    const chosen = target ?? oldestActive ?? createPooledFloatingTextEntity();
    if (!chosen.has(PoolableComponent)) {
      const poolable = new PoolableComponent(() => {
        if (poolable.inPool) return;
        poolable.inPool = true;
        chosen.get(VfxComponent).deactivate();
        chosen.graphics.isVisible = false;
        chosen.pos.setTo(VFX_PARK_X, VFX_PARK_Y);
      });
      chosen.addComponent(poolable);
    }
    if (!this.floatingTextSlots.includes(chosen)) {
      this.floatingTextSlots.push(chosen);
      this.scene.add(chosen);
    }

    chosen.get(PoolableComponent).inPool = false;
    this.spawnSequence += 1;
    configureFloatingTextEntity(
      chosen,
      x,
      y,
      text,
      colorHex,
      size,
      lifetimeSec,
      this.spawnSequence,
    );
    return chosen;
  }

  releaseAllFloatingTexts(): void {
    for (const slot of this.floatingTextSlots) {
      if (slot.isKilled) {
        continue;
      }
      const poolable = slot.get(PoolableComponent);
      if (!poolable.inPool) {
        poolable.releaseToPool();
      }
    }
  }
}
