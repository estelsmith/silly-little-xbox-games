import { type Actor, type Scene } from "excalibur";
import type { InputReader, RumbleOptions } from "../../../shared/input.ts";
import type { MetalAudioEngine } from "../audio/metalAudio.ts";
import { ArenaPropComponent } from "../components/arenaPropComponent.ts";
import { EnemyComponent } from "../components/enemyComponent.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { PlayerComponent, type PlayerSlot } from "../components/playerComponent.ts";
import { isLiveActor, releaseEntity } from "../../../shared/poolable.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import {
  ARENA_HEIGHT,
  ARENA_MARGIN,
  ARENA_WIDTH,
  COOP_PICKUP_DROP_MULT,
  GAME_OVER_LOCKOUT_SEC,
  HITSTOP_BIG_KILL_SEC,
  PLAYER_INVULN_SEC,
  PLAYER_RADIUS,
  PYRO_BARREL_BLAST_DAMAGE,
  PYRO_BARREL_BLAST_RADIUS,
  SCAVENGER_DROP_CHANCE_MULT,
  isBossArchetype,
} from "../config.ts";
import { createFloatingTextEntity } from "../entities/floatingTextEntity.ts";
import { createPickupEntity } from "../entities/pickupEntity.ts";
import { createScorchMarkEntity, createShockwaveRingEntity } from "../entities/vfxEntity.ts";
import type { RiffEntityPools } from "../scene/entityPools.ts";
import { rollPickupDrop, type MatchState } from "../state/matchState.ts";

export function getPlayerSlot(player?: Actor): PlayerSlot {
  if (player?.has(PlayerComponent)) {
    return player.get(PlayerComponent).slot;
  }
  return 0;
}

export function clearPlayerTransientCombatState(player: Actor): void {
  if (player.has(PlayerComponent)) {
    const comp = player.get(PlayerComponent);
    comp.kickVelX = 0;
    comp.kickVelY = 0;
  }
  if (player.has(WeaponComponent)) {
    const weapon = player.get(WeaponComponent);
    weapon.dashTimerSec = 0;
    weapon.isReloading = false;
    weapon.reloadElapsedSec = 0;
    weapon.reloadJammed = false;
  }
  if (player.has(HealthComponent)) {
    player.get(HealthComponent).hitFlashTimerSec = 0;
  }
}

export function isPlayerAlive(player: Actor): boolean {
  if (!isLiveActor(player)) {
    return false;
  }
  if (player.has(PlayerComponent) && player.get(PlayerComponent).isDowned) {
    return false;
  }
  return player.has(HealthComponent) && !player.get(HealthComponent).isDead;
}

export function rumbleForPlayer(
  input: InputReader | undefined,
  state: MatchState,
  playerComp: PlayerComponent | undefined,
  options: Omit<RumbleOptions, "gamepadIndex">,
): void {
  if (!input?.rumble) {
    return;
  }
  if (state.playerCount === 2) {
    if (playerComp?.binding.kind !== "gamepad") {
      return;
    }
    input.rumble({ ...options, gamepadIndex: playerComp.binding.index });
    return;
  }
  input.rumble({ ...options, gamepadIndex: playerComp?.gamepadIndex });
}

export interface PlayerDamagedOptions {
  readonly scene: Scene;
  readonly state: MatchState;
  readonly audio: MetalAudioEngine;
  readonly input?: InputReader;
  readonly pools?: RiffEntityPools;
  readonly playerHealth: HealthComponent;
  readonly player?: Actor;
  readonly allPlayers?: readonly Actor[];
}

/**
 * Single authoritative player-damage handler shared by enemy bullets, enemy contact,
 * stage hazards, and Pyro death blasts so Downed state, Game Over, and combo reset
 * can never be bypassed.
 */
export function handlePlayerDamaged(opts: PlayerDamagedOptions): void {
  const playerComp = opts.player?.has(PlayerComponent)
    ? opts.player.get(PlayerComponent)
    : undefined;

  opts.state.resetCombo();
  opts.state.damageFlashTimerSec = 0.32;
  opts.audio.playPlayerHit();
  opts.scene.camera.shake(9, 9, 180);
  rumbleForPlayer(opts.input, opts.state, playerComp, {
    durationMs: 190,
    weakMagnitude: 0.75,
    strongMagnitude: 0.8,
  });
  opts.state.addIntensity(0.25);

  if (opts.playerHealth.isDead) {
    if (opts.state.playerCount === 2 && opts.player && playerComp) {
      if (!playerComp.isDowned) {
        playerComp.lifeState = "downed";
        playerComp.reviveProgressSec = 0;
        clearPlayerTransientCombatState(opts.player);
        opts.player.vel.setTo(0, 0);
        if (playerComp.currentGraphicName !== "downed") {
          playerComp.currentGraphicName = "downed";
          opts.player.graphics.use("downed");
        }
        opts.player.graphics.opacity = 1;
        addFloatingText(
          opts.scene,
          opts.pools,
          opts.player.pos.x,
          opts.player.pos.y - 32,
          `${playerComp.label} DOWN!`,
          "#f87171",
          22,
          1.3,
        );
      }

      const anyStanding = opts.allPlayers?.some((p) => isPlayerAlive(p)) ?? false;
      if (!anyStanding) {
        opts.state.persistRecord();
        opts.state.gameOverInputLockoutSec = GAME_OVER_LOCKOUT_SEC;
        opts.state.isGameOver = true;
      }
      return;
    }

    opts.state.persistRecord();
    opts.state.gameOverInputLockoutSec = GAME_OVER_LOCKOUT_SEC;
    opts.state.isGameOver = true;
  }
}

export interface EnemyDeathOptions {
  readonly scene: Scene;
  readonly state: MatchState;
  readonly audio: MetalAudioEngine;
  readonly input?: InputReader;
  readonly pools?: RiffEntityPools;
  readonly enemy: Actor;
  readonly enemyComp: EnemyComponent;
  readonly enemies: readonly Actor[];
  readonly props: readonly Actor[];
  readonly player?: Actor;
  readonly playerHealth?: HealthComponent;
  readonly players?: readonly Actor[];
  readonly killerSlot?: PlayerSlot;
  readonly grantOverdriveCharge?: boolean;
  readonly playDeathSfx?: boolean;
  readonly addKillIntensity?: boolean;
  readonly scoreColorHex?: string;
  readonly scoreSize?: number;
  readonly chainDepth?: number;
  readonly onPlayerDamaged?: (playerHealth: HealthComponent, player?: Actor) => void;
}

function addFloatingText(
  scene: Scene,
  pools: RiffEntityPools | undefined,
  x: number,
  y: number,
  text: string,
  colorHex: string,
  size: number,
  lifetimeSec?: number,
): void {
  if (pools) {
    pools.spawnFloatingText(x, y, text, colorHex, size, lifetimeSec);
  } else {
    scene.add(createFloatingTextEntity(x, y, text, colorHex, size, lifetimeSec));
  }
}

/**
 * Single authoritative enemy-death resolver shared by bullets, grenades, barrels,
 * Stage-Dive Slam, and Amp Shockwave so Boss drops, Pyro chain explosions, Brute hitstop,
 * and Vampiric heals behave consistently across every damage source.
 */
export function resolveEnemyDeath(opts: EnemyDeathOptions): void {
  const { scene, state, audio, pools, enemy, enemyComp } = opts;
  const chainDepth = opts.chainDepth ?? 0;
  const deathX = enemy.pos.x;
  const deathY = enemy.pos.y;
  const killerSlot = opts.killerSlot ?? getPlayerSlot(opts.player);

  const { pointsAwarded, shouldVampHeal } = state.registerKill(
    enemyComp.scoreValue,
    opts.grantOverdriveCharge ?? true,
    killerSlot,
  );
  if (shouldVampHeal) {
    const killerPlayer =
      opts.players?.find((p) => getPlayerSlot(p) === killerSlot && isPlayerAlive(p)) ??
      (opts.player && isPlayerAlive(opts.player) ? opts.player : undefined);
    const killerHealth = killerPlayer
      ? killerPlayer.get(HealthComponent)
      : opts.playerHealth && !opts.playerHealth.isDead
        ? opts.playerHealth
        : undefined;
    if (killerHealth) {
      const healed = killerHealth.heal(6);
      if (healed > 0) {
        addFloatingText(scene, pools, deathX, deathY - 24, `+${String(healed)} HP`, "#4ade80", 16);
      }
    }
  }

  const scoreColor = opts.scoreColorHex ?? (state.comboMultiplier >= 3 ? "#fb923c" : "#fde047");
  const scoreSize = opts.scoreSize ?? (state.comboMultiplier >= 3 ? 18 : 15);
  addFloatingText(
    scene,
    pools,
    deathX,
    deathY - 10,
    `+${String(pointsAwarded)}`,
    scoreColor,
    scoreSize,
    0.65,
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
    if (pools) {
      pools.spawnPickup("health", deathX - 20, deathY);
      pools.spawnPickup("grenade", deathX + 20, deathY);
    } else {
      scene.add(createPickupEntity("health", deathX - 20, deathY));
      scene.add(createPickupEntity("grenade", deathX + 20, deathY));
    }
    addFloatingText(
      scene,
      pools,
      deathX,
      deathY - 36,
      enemyComp.archetype === "pyro_rig" ? "PYRO RIG SCRAPPED!" : "AMP GOLEM SHREDDED!",
      "#fde047",
      24,
      1.3,
    );
    state.triggerHitstop(HITSTOP_BIG_KILL_SEC * 1.8);
    scene.camera.shake(16, 16, 320);
    if (state.playerCount === 2 && opts.players) {
      for (const p of opts.players) {
        const pComp = p.has(PlayerComponent) ? p.get(PlayerComponent) : undefined;
        rumbleForPlayer(opts.input, state, pComp, {
          durationMs: 280,
          weakMagnitude: 1,
          strongMagnitude: 0.9,
        });
      }
    } else {
      const pComp = opts.player?.has(PlayerComponent)
        ? opts.player.get(PlayerComponent)
        : undefined;
      rumbleForPlayer(opts.input, state, pComp, {
        durationMs: 280,
        weakMagnitude: 1,
        strongMagnitude: 0.9,
      });
    }
  } else {
    const scavengerMult = state.anyPlayerHasPerk("scavenger") ? SCAVENGER_DROP_CHANCE_MULT : 1;
    const coopMult = state.playerCount === 2 ? COOP_PICKUP_DROP_MULT : 1;
    const drop = rollPickupDrop(Math.random, scavengerMult * coopMult);
    if (drop) {
      if (pools) {
        pools.spawnPickup(drop, deathX, deathY);
      } else {
        scene.add(createPickupEntity(drop, deathX, deathY));
      }
    }
    if (isBrute) {
      state.triggerHitstop(HITSTOP_BIG_KILL_SEC);
    }
  }

  releaseEntity(enemy);

  // Pyro enemy chain-explodes on death, damaging nearby enemies (and players if too close)
  if (isPyro && chainDepth < 3) {
    detonateAreaBlast({
      scene,
      state,
      audio,
      input: opts.input,
      pools,
      x: deathX,
      y: deathY,
      radius: 115,
      damage: 85,
      ringColorHex: "#eab308",
      enemies: opts.enemies,
      props: opts.props,
      player: opts.player,
      players: opts.players,
      killerSlot,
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

export interface PillarHitNormal {
  nx: number;
  ny: number;
  hitX?: number;
  hitY?: number;
}

/**
 * Swept segment-vs-expanded-AABB slab test against a solid Amp Pillar so fast
 * bullets cannot tunnel through cover on frame hitches. Returns the bounce normal
 * and contact point if hit, or null.
 */
export function testBulletAgainstPillar(
  prevX: number,
  prevY: number,
  bx: number,
  by: number,
  bRadius: number,
  prop: Actor,
  out: PillarHitNormal = { nx: 0, ny: 0 },
): Readonly<PillarHitNormal> | null {
  const comp = prop.get(ArenaPropComponent);
  if (comp.kind !== "pillar") return null;

  const px = prop.pos.x;
  const py = prop.pos.y;
  const half = comp.halfSize;
  const dx = bx - prevX;
  const dy = by - prevY;

  // Zero-displacement fallback: exact circle-vs-AABB overlap test
  if (dx * dx + dy * dy <= 1e-8) {
    const nearestX = Math.max(px - half, Math.min(px + half, bx));
    const nearestY = Math.max(py - half, Math.min(py + half, by));
    const cx = bx - nearestX;
    const cy = by - nearestY;
    if (cx * cx + cy * cy > bRadius * bRadius) {
      return null;
    }
    const absX = Math.abs(bx - px);
    const absY = Math.abs(by - py);
    if (absX >= absY) {
      out.nx = bx >= px ? 1 : -1;
      out.ny = 0;
    } else {
      out.nx = 0;
      out.ny = by >= py ? 1 : -1;
    }
    out.hitX = bx;
    out.hitY = by;
    return out;
  }

  const expandedHalf = half + bRadius;
  const minX = px - expandedHalf;
  const maxX = px + expandedHalf;
  const minY = py - expandedHalf;
  const maxY = py + expandedHalf;

  let tMin = 0;
  let tMax = 1;
  let hitAxis: "none" | "x" | "y" = "none";
  let hitSign = 0;

  if (Math.abs(dx) < 1e-8) {
    if (prevX < minX || prevX > maxX) {
      return null;
    }
  } else {
    const invDx = 1 / dx;
    let tx1 = (minX - prevX) * invDx;
    let tx2 = (maxX - prevX) * invDx;
    let nx = -1;
    if (tx1 > tx2) {
      const tmp = tx1;
      tx1 = tx2;
      tx2 = tmp;
      nx = 1;
    }
    if (tx1 > tMin) {
      tMin = tx1;
      hitAxis = "x";
      hitSign = nx;
    }
    tMax = Math.min(tMax, tx2);
    if (tMin > tMax) {
      return null;
    }
  }

  if (Math.abs(dy) < 1e-8) {
    if (prevY < minY || prevY > maxY) {
      return null;
    }
  } else {
    const invDy = 1 / dy;
    let ty1 = (minY - prevY) * invDy;
    let ty2 = (maxY - prevY) * invDy;
    let ny = -1;
    if (ty1 > ty2) {
      const tmp = ty1;
      ty1 = ty2;
      ty2 = tmp;
      ny = 1;
    }
    if (ty1 > tMin) {
      tMin = ty1;
      hitAxis = "y";
      hitSign = ny;
    }
    tMax = Math.min(tMax, ty2);
    if (tMin > tMax) {
      return null;
    }
  }

  if (hitAxis === "x") {
    out.nx = hitSign;
    out.ny = 0;
  } else if (hitAxis === "y") {
    out.nx = 0;
    out.ny = hitSign;
  } else {
    // Segment started inside the expanded AABB (tMin === 0).
    // If the bullet's current position is already outside and moving away from the pillar
    // (e.g., synthetic prevPos projected backward right after a ricochet or firing away from cover),
    // do not re-collide with the pillar it is leaving.
    const endInside = bx >= minX && bx <= maxX && by >= minY && by <= maxY;
    if (!endInside && (px - prevX) * dx + (py - prevY) * dy <= 0) {
      return null;
    }
    const absX = Math.abs(prevX - px);
    const absY = Math.abs(prevY - py);
    if (absX >= absY) {
      out.nx = prevX >= px ? 1 : -1;
      out.ny = 0;
    } else {
      out.nx = 0;
      out.ny = prevY >= py ? 1 : -1;
    }
  }
  out.hitX = prevX + dx * tMin;
  out.hitY = prevY + dy * tMin;
  return out;
}

/**
 * Returns true if an incoming projectile hits the frontal shield arc (±55 deg) of a Shielded Roadie.
 * Uses incoming velocity direction (`atan2(-vy, -vx)`) when provided so fast bullets stepping past
 * enemy center on a frame hitch cannot bypass the shield head-on.
 */
export function isBlockedByFrontalShield(
  enemyFacingAngle: number,
  bulletPosX: number,
  bulletPosY: number,
  enemyPosX: number,
  enemyPosY: number,
  bulletVelX?: number,
  bulletVelY?: number,
): boolean {
  const hasVel =
    bulletVelX !== undefined &&
    bulletVelY !== undefined &&
    bulletVelX * bulletVelX + bulletVelY * bulletVelY > 1e-6;
  const incomingAngle = hasVel
    ? Math.atan2(-bulletVelY, -bulletVelX)
    : Math.atan2(bulletPosY - enemyPosY, bulletPosX - enemyPosX);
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
  readonly pools?: RiffEntityPools;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly damage: number;
  readonly ringColorHex: string;
  readonly enemies: readonly Actor[];
  readonly props: readonly Actor[];
  readonly player?: Actor;
  readonly players?: readonly Actor[];
  readonly killerSlot?: PlayerSlot;
  readonly damagePlayerAmount?: number;
  readonly knockback?: number;
  readonly labelText?: string;
  readonly onPlayerDamaged?: (playerHealth: HealthComponent, player?: Actor) => void;
  readonly chainDepth?: number;
}

/**
 * Shared AOE blast resolver for grenades, pyro barrels, pyro enemy deaths, and chain explosions.
 */
export function detonateAreaBlast(opts: AreaBlastOptions): number {
  const { scene, state, audio, pools, x, y, radius, damage } = opts;
  const chainDepth = opts.chainDepth ?? 0;
  const killerSlot = opts.killerSlot ?? getPlayerSlot(opts.player);
  let killCount = 0;

  const allPlayers =
    opts.players && opts.players.length > 0 ? opts.players : opts.player ? [opts.player] : [];
  const killerPlayer =
    opts.player ?? allPlayers.find((p) => getPlayerSlot(p) === killerSlot) ?? allPlayers[0];
  const playerHealth = killerPlayer?.get(HealthComponent);

  for (const enemy of opts.enemies) {
    if (!isLiveActor(enemy)) continue;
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

      if (pools) {
        for (let i = 0; i < 6; i += 1) {
          pools.spawnHitParticle({
            x: enemy.pos.x,
            y: enemy.pos.y,
            directionAngle: pushAngle,
            colorHex: "#fde047",
            speed: 320,
            radius: 4,
            lifetimeSec: 0.35,
          });
        }
      }

      if (health.isDead) {
        killCount += 1;
        resolveEnemyDeath({
          scene,
          state,
          audio,
          input: opts.input,
          pools,
          enemy,
          enemyComp,
          enemies: opts.enemies,
          props: opts.props,
          player: killerPlayer,
          playerHealth,
          players: allPlayers,
          killerSlot,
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
  if (opts.damagePlayerAmount && opts.damagePlayerAmount > 0 && !state.isGodMode) {
    const playerMaxDist = radius + PLAYER_RADIUS;
    const playerMaxDistSq = playerMaxDist * playerMaxDist;
    for (const target of allPlayers) {
      if (!isPlayerAlive(target)) {
        continue;
      }
      const targetHealth = target.get(HealthComponent);
      const pdx = target.pos.x - x;
      const pdy = target.pos.y - y;
      if (pdx * pdx + pdy * pdy <= playerMaxDistSq) {
        if (targetHealth.applyDamage(opts.damagePlayerAmount, PLAYER_INVULN_SEC)) {
          if (opts.onPlayerDamaged) {
            opts.onPlayerDamaged(targetHealth, target);
          } else {
            handlePlayerDamaged({
              scene,
              state,
              audio,
              input: opts.input,
              pools,
              playerHealth: targetHealth,
              player: target,
              allPlayers,
            });
          }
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
  if (pools) {
    const burstCount = chainDepth === 0 ? 22 : 14;
    for (let i = 0; i < burstCount; i += 1) {
      const angle = (i / burstCount) * Math.PI * 2;
      pools.spawnHitParticle({
        x,
        y,
        directionAngle: angle,
        colorHex: i % 2 === 0 ? "#f97316" : "#fde047",
        speed: 360,
        radius: 5,
        lifetimeSec: 0.36,
      });
    }
    pools.spawnShockwaveRing(x, y, radius, opts.ringColorHex, 0.3, 4);
    pools.spawnScorchMark(x, y, Math.min(48, radius * 0.28));
  } else {
    scene.add(createShockwaveRingEntity(x, y, radius, opts.ringColorHex, 0.3, 4));
    scene.add(createScorchMarkEntity(x, y, Math.min(48, radius * 0.28)));
  }

  if (killCount >= 2) {
    state.triggerHitstop(HITSTOP_BIG_KILL_SEC);
    addFloatingText(
      scene,
      pools,
      x,
      y - 24,
      `MULTI-KILL x${String(killCount)}!`,
      "#fb923c",
      22,
      1.0,
    );
  } else if (opts.labelText) {
    addFloatingText(scene, pools, x, y - 22, opts.labelText, "#fde047", 19, 0.85);
  }

  audio.playGrenadeExplosion();
  return killCount;
}
