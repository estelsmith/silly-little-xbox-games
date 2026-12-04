import { Actor, type Scene } from "excalibur";
import type { InputReader } from "../../../shared/input.ts";
import type { MetalAudioEngine } from "../audio/metalAudio.ts";
import { ArenaPropComponent } from "../components/arenaPropComponent.ts";
import { EnemyComponent } from "../components/enemyComponent.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import {
  ARENA_HEIGHT,
  ARENA_MARGIN,
  ARENA_WIDTH,
  HITSTOP_BIG_KILL_SEC,
  PLAYER_INVULN_SEC,
  PLAYER_RADIUS,
  PYRO_BARREL_BLAST_DAMAGE,
  PYRO_BARREL_BLAST_RADIUS,
  SCAVENGER_DROP_CHANCE_MULT,
  isBossArchetype,
} from "../config.ts";
import { createFloatingTextEntity } from "../entities/floatingTextEntity.ts";
import { createHitParticleEntity } from "../entities/hitParticleEntity.ts";
import { createPickupEntity } from "../entities/pickupEntity.ts";
import { createScorchMarkEntity, createShockwaveRingEntity } from "../entities/vfxEntity.ts";
import { rollPickupDrop, type MatchState } from "../state/matchState.ts";

export interface PlayerDamagedOptions {
  readonly scene: Scene;
  readonly state: MatchState;
  readonly audio: MetalAudioEngine;
  readonly input?: InputReader;
  readonly playerHealth: HealthComponent;
}

/**
 * Single authoritative player-damage handler shared by enemy bullets, enemy contact,
 * and Pyro death blasts so Game Over and combo reset can never be bypassed.
 */
export function handlePlayerDamaged(opts: PlayerDamagedOptions): void {
  opts.state.resetCombo();
  opts.state.damageFlashTimerSec = 0.32;
  opts.audio.playPlayerHit();
  opts.scene.camera.shake(9, 9, 180);
  opts.input?.rumble?.({ durationMs: 190, weakMagnitude: 0.75, strongMagnitude: 0.8 });
  opts.state.addIntensity(0.25);

  if (opts.playerHealth.isDead) {
    opts.state.persistRecord();
    opts.state.isGameOver = true;
  }
}

export interface EnemyDeathOptions {
  readonly scene: Scene;
  readonly state: MatchState;
  readonly audio: MetalAudioEngine;
  readonly input?: InputReader;
  readonly enemy: Actor;
  readonly enemyComp: EnemyComponent;
  readonly enemies: readonly Actor[];
  readonly props: readonly Actor[];
  readonly player?: Actor;
  readonly playerHealth?: HealthComponent;
  readonly grantOverdriveCharge?: boolean;
  readonly playDeathSfx?: boolean;
  readonly addKillIntensity?: boolean;
  readonly scoreColorHex?: string;
  readonly scoreSize?: number;
  readonly chainDepth?: number;
  readonly onPlayerDamaged?: (playerHealth: HealthComponent) => void;
}

/**
 * Single authoritative enemy-death resolver shared by bullets, grenades, barrels,
 * Stage-Dive Slam, and Amp Shockwave so Boss drops, Pyro chain explosions, Brute hitstop,
 * and Vampiric heals behave consistently across every damage source.
 */
export function resolveEnemyDeath(opts: EnemyDeathOptions): void {
  const { scene, state, audio, enemy, enemyComp } = opts;
  const chainDepth = opts.chainDepth ?? 0;

  const { pointsAwarded, shouldVampHeal } = state.registerKill(
    enemyComp.scoreValue,
    opts.grantOverdriveCharge ?? true,
  );
  if (shouldVampHeal && opts.playerHealth) {
    const healed = opts.playerHealth.heal(6);
    if (healed > 0) {
      scene.add(
        createFloatingTextEntity(
          enemy.pos.x,
          enemy.pos.y - 24,
          `+${String(healed)} HP`,
          "#4ade80",
          16,
        ),
      );
    }
  }

  const scoreColor = opts.scoreColorHex ?? (state.comboMultiplier >= 3 ? "#fb923c" : "#fde047");
  const scoreSize = opts.scoreSize ?? (state.comboMultiplier >= 3 ? 18 : 15);
  scene.add(
    createFloatingTextEntity(
      enemy.pos.x,
      enemy.pos.y - 10,
      `+${String(pointsAwarded)}`,
      scoreColor,
      scoreSize,
      0.65,
    ),
  );

  if (opts.playDeathSfx !== false) {
    audio.playEnemyDeath();
  }
  if (opts.addKillIntensity) {
    state.addIntensity(0.1);
  }

  const isBoss = isBossArchetype(enemyComp.archetype);
  const isPyro = enemyComp.archetype === "pyro";
  const isBrute = enemyComp.archetype === "brute";

  if (isBoss) {
    scene.add(createPickupEntity("health", enemy.pos.x - 20, enemy.pos.y));
    scene.add(createPickupEntity("grenade", enemy.pos.x + 20, enemy.pos.y));
    scene.add(
      createFloatingTextEntity(
        enemy.pos.x,
        enemy.pos.y - 36,
        enemyComp.archetype === "pyro_rig" ? "PYRO RIG SCRAPPED!" : "AMP GOLEM SHREDDED!",
        "#fde047",
        24,
        1.3,
      ),
    );
    state.triggerHitstop(HITSTOP_BIG_KILL_SEC * 1.8);
    scene.camera.shake(16, 16, 320);
    opts.input?.rumble?.({ durationMs: 280, weakMagnitude: 1, strongMagnitude: 0.9 });
  } else {
    const dropChanceMult = state.hasPerk("scavenger") ? SCAVENGER_DROP_CHANCE_MULT : 1;
    const drop = rollPickupDrop(Math.random, dropChanceMult);
    if (drop) {
      scene.add(createPickupEntity(drop, enemy.pos.x, enemy.pos.y));
    }
    if (isBrute) {
      state.triggerHitstop(HITSTOP_BIG_KILL_SEC);
    }
  }

  enemy.kill();

  // Pyro enemy chain-explodes on death, damaging nearby enemies (and player if too close)
  if (isPyro && chainDepth < 3) {
    detonateAreaBlast({
      scene,
      state,
      audio,
      input: opts.input,
      x: enemy.pos.x,
      y: enemy.pos.y,
      radius: 115,
      damage: 85,
      ringColorHex: "#eab308",
      enemies: opts.enemies,
      props: opts.props,
      player: opts.player,
      damagePlayerAmount: 18,
      labelText: "PYRO BOOM!",
      onPlayerDamaged: opts.onPlayerDamaged,
      chainDepth: chainDepth + 1,
    });
    scene.camera.shake(10, 10, 180);
  }
}

/**
 * Pushes a circular actor smoothly out of any solid Amp Pillar props and clamps to arena bounds.
 */
export function resolveActorAgainstPillars(
  actor: Actor,
  actorRadius: number,
  props: readonly Actor[],
): void {
  for (const prop of props) {
    if (prop.isKilled) continue;
    const comp = prop.get(ArenaPropComponent);
    if (comp.kind !== "pillar") continue;

    const half = comp.halfSize;
    const nearestX = Math.max(prop.pos.x - half, Math.min(prop.pos.x + half, actor.pos.x));
    const nearestY = Math.max(prop.pos.y - half, Math.min(prop.pos.y + half, actor.pos.y));
    const dx = actor.pos.x - nearestX;
    const dy = actor.pos.y - nearestY;
    const distSq = dx * dx + dy * dy;

    if (distSq < actorRadius * actorRadius) {
      if (distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        const push = actorRadius - dist;
        actor.pos.x += (dx / dist) * push;
        actor.pos.y += (dy / dist) * push;
      } else {
        // Center is inside AABB — push along shortest axis
        const overlapX = half + actorRadius - Math.abs(actor.pos.x - prop.pos.x);
        const overlapY = half + actorRadius - Math.abs(actor.pos.y - prop.pos.y);
        if (overlapX < overlapY) {
          actor.pos.x += actor.pos.x >= prop.pos.x ? overlapX : -overlapX;
        } else {
          actor.pos.y += actor.pos.y >= prop.pos.y ? overlapY : -overlapY;
        }
      }
    }
  }

  const minX = ARENA_MARGIN + actorRadius;
  const maxX = ARENA_WIDTH - ARENA_MARGIN - actorRadius;
  const minY = ARENA_MARGIN + actorRadius;
  const maxY = ARENA_HEIGHT - ARENA_MARGIN - actorRadius;
  actor.pos.x = Math.max(minX, Math.min(maxX, actor.pos.x));
  actor.pos.y = Math.max(minY, Math.min(maxY, actor.pos.y));
}

/**
 * Checks whether a projectile hits a solid pillar. Returns the bounce normal if hit, or null.
 */
export function testBulletAgainstPillar(
  bx: number,
  by: number,
  bRadius: number,
  prop: Actor,
): { readonly nx: number; readonly ny: number } | null {
  const comp = prop.get(ArenaPropComponent);
  if (comp.kind !== "pillar") return null;
  const half = comp.halfSize;
  const nearestX = Math.max(prop.pos.x - half, Math.min(prop.pos.x + half, bx));
  const nearestY = Math.max(prop.pos.y - half, Math.min(prop.pos.y + half, by));
  const dx = bx - nearestX;
  const dy = by - nearestY;
  if (dx * dx + dy * dy > bRadius * bRadius) {
    return null;
  }
  const absX = Math.abs(bx - prop.pos.x);
  const absY = Math.abs(by - prop.pos.y);
  if (absX >= absY) {
    return { nx: bx >= prop.pos.x ? 1 : -1, ny: 0 };
  }
  return { nx: 0, ny: by >= prop.pos.y ? 1 : -1 };
}

/**
 * Returns true if an incoming projectile hits the frontal shield arc (±55 deg) of a Shielded Roadie.
 */
export function isBlockedByFrontalShield(
  enemyFacingAngle: number,
  bulletPosX: number,
  bulletPosY: number,
  enemyPosX: number,
  enemyPosY: number,
): boolean {
  const incomingAngle = Math.atan2(bulletPosY - enemyPosY, bulletPosX - enemyPosX);
  let diff = incomingAngle - enemyFacingAngle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return Math.abs(diff) <= 0.96; // ~55 degrees each side
}

export interface AreaBlastOptions {
  readonly scene: Scene;
  readonly state: MatchState;
  readonly audio: MetalAudioEngine;
  readonly input?: InputReader;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly damage: number;
  readonly ringColorHex: string;
  readonly enemies: readonly Actor[];
  readonly props: readonly Actor[];
  readonly player?: Actor;
  readonly damagePlayerAmount?: number;
  readonly knockback?: number;
  readonly labelText?: string;
  readonly onPlayerDamaged?: (playerHealth: HealthComponent) => void;
  readonly chainDepth?: number;
}

/**
 * Shared AOE blast resolver for grenades, pyro barrels, pyro enemy deaths, and chain explosions.
 */
export function detonateAreaBlast(opts: AreaBlastOptions): number {
  const { scene, state, audio, x, y, radius, damage } = opts;
  const chainDepth = opts.chainDepth ?? 0;
  let killCount = 0;

  const playerHealth = opts.player?.get(HealthComponent);

  for (const enemy of opts.enemies) {
    if (enemy.isKilled) continue;
    const health = enemy.get(HealthComponent);
    const enemyComp = enemy.get(EnemyComponent);

    const dx = enemy.pos.x - x;
    const dy = enemy.pos.y - y;
    const maxDist = radius + enemyComp.radius;
    if (dx * dx + dy * dy <= maxDist * maxDist) {
      if (!health.applyDamage(damage)) {
        continue;
      }

      const pushAngle = Math.atan2(dy, dx);
      enemyComp.applyKnockback(pushAngle, opts.knockback ?? 320);

      for (let i = 0; i < 6; i += 1) {
        scene.add(
          createHitParticleEntity({
            x: enemy.pos.x,
            y: enemy.pos.y,
            directionAngle: pushAngle,
            colorHex: "#fde047",
            speed: 320,
            radius: 4,
            lifetimeSec: 0.35,
          }),
        );
      }

      if (health.isDead) {
        killCount += 1;
        resolveEnemyDeath({
          scene,
          state,
          audio,
          input: opts.input,
          enemy,
          enemyComp,
          enemies: opts.enemies,
          props: opts.props,
          player: opts.player,
          playerHealth,
          playDeathSfx: false,
          scoreColorHex: "#fde047",
          scoreSize: 16,
          chainDepth,
          onPlayerDamaged: opts.onPlayerDamaged,
        });
      }
    }
  }

  // Optional player self/hazard damage (used by Pyro enemy death blasts, not player grenades)
  if (
    opts.player &&
    playerHealth &&
    opts.damagePlayerAmount &&
    opts.damagePlayerAmount > 0 &&
    !state.isGodMode
  ) {
    const pdx = opts.player.pos.x - x;
    const pdy = opts.player.pos.y - y;
    const playerMaxDist = radius + PLAYER_RADIUS;
    if (pdx * pdx + pdy * pdy <= playerMaxDist * playerMaxDist) {
      if (playerHealth.applyDamage(opts.damagePlayerAmount, PLAYER_INVULN_SEC)) {
        if (opts.onPlayerDamaged) {
          opts.onPlayerDamaged(playerHealth);
        } else {
          handlePlayerDamaged({
            scene,
            state,
            audio,
            input: opts.input,
            playerHealth,
          });
        }
      }
    }
  }

  // Chain-detonate any Pyro Barrels inside blast radius
  if (chainDepth < 3) {
    for (const prop of opts.props) {
      if (prop.isKilled) continue;
      const propComp = prop.get(ArenaPropComponent);
      if (propComp.kind !== "barrel") continue;
      const bdx = prop.pos.x - x;
      const bdy = prop.pos.y - y;
      const barrelMaxDist = radius + propComp.radius;
      if (bdx * bdx + bdy * bdy <= barrelMaxDist * barrelMaxDist) {
        propComp.hp = 0;
        prop.kill();
        killCount += detonateAreaBlast({
          ...opts,
          x: prop.pos.x,
          y: prop.pos.y,
          radius: PYRO_BARREL_BLAST_RADIUS,
          damage: PYRO_BARREL_BLAST_DAMAGE,
          ringColorHex: "#f97316",
          damagePlayerAmount: 0,
          labelText: "PYRO CHAIN!",
          chainDepth: chainDepth + 1,
        });
      }
    }
  }

  // Radial explosion burst particles + shockwave ring + scorch mark
  const burstCount = chainDepth === 0 ? 22 : 14;
  for (let i = 0; i < burstCount; i += 1) {
    const angle = (i / burstCount) * Math.PI * 2;
    scene.add(
      createHitParticleEntity({
        x,
        y,
        directionAngle: angle,
        colorHex: i % 2 === 0 ? "#f97316" : "#fde047",
        speed: 360,
        radius: 5,
        lifetimeSec: 0.36,
      }),
    );
  }
  scene.add(createShockwaveRingEntity(x, y, radius, opts.ringColorHex, 0.3, 4));
  scene.add(createScorchMarkEntity(x, y, Math.min(48, radius * 0.28)));

  if (killCount >= 2) {
    state.triggerHitstop(HITSTOP_BIG_KILL_SEC);
    scene.add(
      createFloatingTextEntity(x, y - 24, `MULTI-KILL x${String(killCount)}!`, "#fb923c", 22, 1.0),
    );
  } else if (opts.labelText) {
    scene.add(createFloatingTextEntity(x, y - 22, opts.labelText, "#fde047", 19, 0.85));
  }

  audio.playGrenadeExplosion();
  return killCount;
}
