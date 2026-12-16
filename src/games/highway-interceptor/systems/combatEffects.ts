import type { Actor } from "excalibur";
import type { InputReader } from "../../../shared/input.ts";
import { releaseEntity } from "../../../shared/poolable.ts";
import type { HighwayAudioEngine } from "../audio/highwayAudio.ts";
import { HIGHWAY_HEIGHT } from "../config.ts";
import type { HighwayEntityPools } from "../scene/entityPools.ts";
import type { HighwayMatchState } from "../state/matchState.ts";

export interface EnemyTakedownOptions {
  readonly enemyActor: Actor;
  readonly basePoints: number;
  readonly tag: string;
  readonly ringRadius?: number;
  readonly shakeMagnitude?: number;
  readonly shakeDurationSec?: number;
  readonly state: HighwayMatchState;
  readonly audio: HighwayAudioEngine;
  readonly pools: HighwayEntityPools;
  readonly input?: InputReader;
}

/**
 * Shared enemy takedown pipeline used by gun/rocket kills, ram-offs, and gadget spin-outs
 * so score, combo, shockwave/scorch/particle VFX, audio, screen shake, and rumble stay uniform.
 */
export function triggerEnemyTakedown(options: EnemyTakedownOptions): number {
  const { enemyActor, basePoints, tag, state, audio, pools, input } = options;
  const awarded = state.registerEnemyTakedown(basePoints);
  const callout = tag.length > 0 ? `${tag} +${String(awarded)}` : `+${String(awarded)}`;

  pools.spawnShockwaveRing(
    enemyActor.pos.x,
    enemyActor.pos.y,
    options.ringRadius ?? 70,
    "#f97316",
    0.34,
    5,
  );
  pools.spawnScorch(enemyActor.pos.x, enemyActor.pos.y, 34);
  pools.particles.spawnBurst(enemyActor.pos.x, enemyActor.pos.y, 16, "#f97316", 285, 5, 0.44);
  pools.particles.spawnBurst(enemyActor.pos.x, enemyActor.pos.y, 9, "#fde047", 210, 3.5, 0.3);
  const clampedTextY = Math.max(56, Math.min(HIGHWAY_HEIGHT - 40, enemyActor.pos.y - 18));
  pools.spawnFloatingText(enemyActor.pos.x, clampedTextY, callout, "#fde047", 20, 0.95);
  state.triggerScreenShake(options.shakeMagnitude ?? 5.5, options.shakeDurationSec ?? 0.18);
  audio.playExplosion();
  input?.rumble?.({ durationMs: 120, weakMagnitude: 0.45, strongMagnitude: 0.42 });
  releaseEntity(enemyActor);
  return awarded;
}
