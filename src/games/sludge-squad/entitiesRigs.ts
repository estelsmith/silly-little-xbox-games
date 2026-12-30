import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";

/** Fixed-size id -> start point table, so a tracer keeps the muzzle it left even as the gun moves on. */
export class ShotOriginCache {
  private readonly ids: Int32Array;
  private readonly points: Float32Array;
  private cursor = 0;

  constructor(capacity: number) {
    this.ids = new Int32Array(capacity).fill(-1);
    this.points = new Float32Array(capacity * 3);
  }

  /** Slot of a remembered id, or -1. */
  find(id: number): number {
    return this.ids.indexOf(id);
  }

  remember(id: number, x: number, y: number, z: number): number {
    const slot = this.cursor;
    this.cursor = (slot + 1) % this.ids.length;
    this.ids[slot] = id;
    this.points[slot * 3] = x;
    this.points[slot * 3 + 1] = y;
    this.points[slot * 3 + 2] = z;
    return slot;
  }

  axis(slot: number, axis: 0 | 1 | 2): number {
    return this.points[slot * 3 + axis] ?? 0;
  }

  clear(): void {
    this.ids.fill(-1);
    this.cursor = 0;
  }
}

const WALK_RATIO_MIN = 0.45;
const WALK_RATIO_MAX = 2.6;

/**
 * Walk-clip playback rate that keeps the planted foot still: ground speed over the speed the clip
 * was authored for. Falls back to `fallbackRatio` for models without a measured stride.
 */
export function walkPlaybackRatio(
  groundSpeed: number,
  strideMps: number | undefined,
  scale: number,
  fallbackRatio: number,
): number {
  if (strideMps === undefined || strideMps <= 0.01) {
    return fallbackRatio;
  }
  const ratio = groundSpeed / (strideMps * Math.max(0.1, scale));
  return Math.max(WALK_RATIO_MIN, Math.min(WALK_RATIO_MAX, ratio));
}

/** Low-passed ground speed from frame-to-frame displacement; ignores teleports. */
export function smoothGroundSpeed(previous: number, movedDist: number, dtSec: number): number {
  if (dtSec <= 0) {
    return previous;
  }
  const measured = movedDist / dtSec;
  if (measured > 20) {
    return previous;
  }
  return previous + (measured - previous) * Math.min(1, dtSec * 9);
}

/** Length of a clip in seconds at speed ratio 1. */
export function clipDurationSec(clip: AnimationGroup): number {
  const fps = clip.targetedAnimations[0]?.animation.framePerSecond ?? 60;
  return Math.max(0, (clip.to - clip.from) / Math.max(1, fps));
}

/** Rest pose of every joint a clip drives, so a pooled rig can leave its death pose cleanly. */
export class JointRestPose {
  private readonly nodes: TransformNode[] = [];
  private readonly values: Float32Array;

  constructor(clips: readonly AnimationGroup[]) {
    const seen = new Set<TransformNode>();
    for (const clip of clips) {
      for (const { target } of clip.targetedAnimations) {
        if (target instanceof TransformNode && !seen.has(target)) {
          seen.add(target);
          this.nodes.push(target);
        }
      }
    }
    this.values = new Float32Array(this.nodes.length * 10);
    this.nodes.forEach((node, i) => {
      const q = node.rotationQuaternion;
      this.values.set(
        [
          node.position.x,
          node.position.y,
          node.position.z,
          q?.x ?? 0,
          q?.y ?? 0,
          q?.z ?? 0,
          q?.w ?? 1,
          node.scaling.x,
          node.scaling.y,
          node.scaling.z,
        ],
        i * 10,
      );
    });
  }

  restore(): void {
    const v = this.values;
    for (let i = 0; i < this.nodes.length; i += 1) {
      const node = this.nodes[i];
      if (!node) continue;
      const o = i * 10;
      node.position.set(v[o] ?? 0, v[o + 1] ?? 0, v[o + 2] ?? 0);
      node.rotationQuaternion?.set(v[o + 3] ?? 0, v[o + 4] ?? 0, v[o + 5] ?? 0, v[o + 6] ?? 1);
      node.scaling.set(v[o + 7] ?? 1, v[o + 8] ?? 1, v[o + 9] ?? 1);
    }
  }
}
