import type { Actor, Label, Scene } from "excalibur";
import { LaneObjectComponent, type LaneObjectConfig } from "../components/laneObjectComponent.ts";
import { VfxComponent } from "../components/vfxComponent.ts";
import { MAX_FLOATING_TEXTS } from "../config.ts";
import {
  VFX_PARK_X,
  VFX_PARK_Y,
  configureFloatingTextEntity,
  createPooledFloatingTextEntity,
} from "../entities/floatingTextEntity.ts";
import { configureLaneObjectEntity, createLaneObjectEntity } from "../entities/laneObjectEntity.ts";

/**
 * Pre-warmed entity pools for Hopper's Crossing:
 * - Floating text Labels: zero steady-state new Label() / .kill() churn
 * - Lane object Actors: reused cleanly across level transitions & restarts
 */
export class HoppersEntityPools {
  private readonly floatingTextSlots: Label[] = [];
  private readonly laneFree: Actor[] = [];
  private readonly laneActive: Actor[] = [];
  private spawnSequence = 0;
  private warmed = false;

  constructor(private readonly scene: Scene) {}

  get activeLaneActors(): readonly Actor[] {
    return this.laneActive;
  }

  warm(): void {
    if (this.warmed) {
      return;
    }
    this.warmed = true;
    for (let i = 0; i < MAX_FLOATING_TEXTS; i += 1) {
      const label = createPooledFloatingTextEntity();
      this.floatingTextSlots.push(label);
      this.scene.add(label);
    }
  }

  acquireLaneActor(x: number, config: LaneObjectConfig): Actor {
    const reused = this.laneFree.pop();
    if (reused && !reused.isKilled) {
      configureLaneObjectEntity(reused, x, config);
      this.laneActive.push(reused);
      return reused;
    }
    const created = createLaneObjectEntity(x, config);
    this.scene.add(created);
    this.laneActive.push(created);
    return created;
  }

  releaseAllLaneActors(): void {
    for (const actor of this.laneActive) {
      if (actor.isKilled) {
        continue;
      }
      const comp = actor.get(LaneObjectComponent);
      comp.deactivate();
      actor.graphics.isVisible = false;
      actor.pos.setTo(VFX_PARK_X, VFX_PARK_Y);
      this.laneFree.push(actor);
    }
    this.laneActive.length = 0;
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
    if (!this.floatingTextSlots.includes(chosen)) {
      this.floatingTextSlots.push(chosen);
      this.scene.add(chosen);
    }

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
      slot.get(VfxComponent).deactivate();
      slot.graphics.isVisible = false;
      slot.pos.setTo(VFX_PARK_X, VFX_PARK_Y);
    }
  }
}
