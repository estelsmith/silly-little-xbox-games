import { BOSSES, CHAMBERS, ENEMIES } from "./catalog.ts";
import { PLAYER_RADIUS, WALL_MARGIN_BOTTOM, WALL_MARGIN_TOP, WALL_MARGIN_X } from "./constants.ts";
import {
  clampPointInRoom,
  fireSingleBullet,
  getEnemyTelegraphDuration,
  isCircleClearOfRoom,
  isEnemyFlying,
  isPlayerAirborneState,
  moveEnemyInRoom,
  pointToSegmentDistSq,
  raycastRoomEndpoint,
  spawnEnemyRing,
  spawnEnemySpread,
} from "./enemyAi.ts";
import type { AiCombatContext, EnemyBulletOptions } from "./enemyAi.ts";
import type { BossEncounterId, BossKind, ChamberNumber, EnemyState, RoomData } from "./types.ts";

export type { AiCombatContext };

const SPLIT_ORB_OPTS: EnemyBulletOptions = {
  splitIntoEnemyRing: true,
  maxAgeSec: 1.45,
};

const HOMING_ROCKET_OPTS: EnemyBulletOptions = {
  homingStrength: 2.6,
  explosiveRadius: 48,
  maxAgeSec: 3.8,
};

const BOUNCING_CANNONBALL_OPTS: EnemyBulletOptions = {
  bouncesLeft: 2,
  maxAgeSec: 4.5,
};

const SINGLE_BOUNCE_OPTS: EnemyBulletOptions = {
  bouncesLeft: 1,
  maxAgeSec: 4.0,
};

const JAMMED_WHEEL_OPTS: EnemyBulletOptions = {
  jammed: true,
  maxAgeSec: 4.4,
};

const DRAGUN_RPG_OPTS: EnemyBulletOptions = {
  explosiveRadius: 68,
  splitIntoEnemyRing: true,
  maxAgeSec: 2.2,
};

const DRAGUN_WAVE_LEFT_OPTS: EnemyBulletOptions = {
  curveRadPerSec: 0.48,
  maxAgeSec: 4.2,
};

const DRAGUN_WAVE_RIGHT_OPTS: EnemyBulletOptions = {
  curveRadPerSec: -0.48,
  maxAgeSec: 4.2,
};

const SCRATCH_POS = { x: 0, y: 0 };
const SCRATCH_RAY = { x: 0, y: 0 };

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) {
    a -= Math.PI * 2;
  }
  while (a < -Math.PI) {
    a += Math.PI * 2;
  }
  return a;
}

function countAliveNonBoss(enemies: readonly EnemyState[]): number {
  let count = 0;
  for (let i = 0; i < enemies.length; i += 1) {
    const e = enemies[i];
    if (e && e.alive && !e.isBoss) {
      count += 1;
    }
  }
  return count;
}

function countAliveByKind(enemies: readonly EnemyState[], kind: EnemyState["kind"]): number {
  let count = 0;
  for (let i = 0; i < enemies.length; i += 1) {
    const e = enemies[i];
    if (e && e.alive && e.kind === kind) {
      count += 1;
    }
  }
  return count;
}

function findSafeArenaSpot(
  room: RoomData,
  avoidX: number,
  avoidY: number,
  minDist: number,
  radius: number,
  rng: () => number,
  out: { x: number; y: number },
): void {
  const minDistSq = minDist * minDist;
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const x = WALL_MARGIN_X + 64 + rng() * Math.max(40, room.width - (WALL_MARGIN_X + 64) * 2);
    const y =
      WALL_MARGIN_TOP +
      56 +
      rng() * Math.max(40, room.height - WALL_MARGIN_TOP - WALL_MARGIN_BOTTOM - 112);
    const dx = x - avoidX;
    const dy = y - avoidY;
    if (dx * dx + dy * dy < minDistSq) {
      continue;
    }
    if (isCircleClearOfRoom(room, x, y, radius + 6, true)) {
      out.x = x;
      out.y = y;
      return;
    }
  }
  clampPointInRoom(room, room.width * 0.5, room.height * 0.45, radius, out);
}

export function pickBossEncounterForChamber(
  chamber: ChamberNumber,
  rng: () => number,
): BossEncounterId {
  const pool = CHAMBERS[chamber].bossPool;
  const idx = Math.floor(rng() * pool.length);
  return pool[idx] ?? pool[0] ?? "bullet-king";
}

export function spawnBossEncounter(
  encounter: BossEncounterId,
  _chamber: ChamberNumber,
  room: RoomData,
  ctx: AiCombatContext,
): void {
  room.locked = true;
  room.enemiesSpawned = true;
  const cx = room.width * 0.5;
  const cy = room.height * 0.45;

  switch (encounter) {
    case "bullet-king": {
      ctx.spawnEnemy("bullet-king", true, cx, cy);
      clampPointInRoom(room, cx + 68, cy + 16, ENEMIES.chancellor.radius, SCRATCH_POS);
      ctx.spawnEnemy("chancellor", false, SCRATCH_POS.x, SCRATCH_POS.y, { hostile: false });
      break;
    }
    case "trigger-twins": {
      clampPointInRoom(room, cx - 110, cy, BOSSES["trigger-smiley"].radius, SCRATCH_POS);
      ctx.spawnEnemy("trigger-smiley", true, SCRATCH_POS.x, SCRATCH_POS.y);
      clampPointInRoom(room, cx + 110, cy, BOSSES["trigger-shades"].radius, SCRATCH_POS);
      ctx.spawnEnemy("trigger-shades", true, SCRATCH_POS.x, SCRATCH_POS.y);
      break;
    }
    case "gatling-gull": {
      ctx.spawnEnemy("gatling-gull", true, cx, cy);
      break;
    }
    case "beholster": {
      ctx.spawnEnemy("beholster", true, cx, cy);
      break;
    }
    case "gorgun": {
      ctx.spawnEnemy("gorgun", true, cx, cy);
      break;
    }
    case "cannonbalrog": {
      ctx.spawnEnemy("cannonbalrog", true, cx, cy);
      break;
    }
    case "kill-pillars": {
      const r = BOSSES["kill-pillar"].radius;
      const offsets: readonly (readonly [number, number])[] = [
        [-115, -78],
        [115, -78],
        [115, 78],
        [-115, 78],
      ];
      for (let i = 0; i < offsets.length; i += 1) {
        const pair = offsets[i];
        if (!pair) {
          continue;
        }
        clampPointInRoom(room, cx + pair[0], cy + pair[1], r, SCRATCH_POS);
        const pillar = ctx.spawnEnemy("kill-pillar", true, SCRATCH_POS.x, SCRATCH_POS.y);
        if (pillar) {
          pillar.stateTimer = 0;
          pillar.attackCooldown = 0.55;
        }
      }
      break;
    }
    case "high-dragun": {
      const r = BOSSES["high-dragun"].radius;
      clampPointInRoom(room, cx, WALL_MARGIN_TOP + 68, r, SCRATCH_POS);
      const dragun = ctx.spawnEnemy("high-dragun", true, SCRATCH_POS.x, SCRATCH_POS.y);
      if (dragun) {
        dragun.phase = 1;
        dragun.heartExposedSec = 0;
      }
      break;
    }
  }
}

function startSmoothLeap(
  boss: EnemyState,
  targetX: number,
  targetY: number,
  durationSec: number,
  room: RoomData,
): void {
  clampPointInRoom(room, targetX, targetY, boss.radius + 6, SCRATCH_POS);
  boss.leapStartX = boss.x;
  boss.leapStartY = boss.y;
  boss.leapTargetX = SCRATCH_POS.x;
  boss.leapTargetY = SCRATCH_POS.y;
  boss.airborneDurationSec = durationSec;
  boss.airborneSec = durationSec;
  boss.vx = 0;
  boss.vy = 0;
}

function advanceSmoothLeap(boss: EnemyState, dt: number): boolean {
  boss.airborneSec = Math.max(0, boss.airborneSec - dt);
  const dur = boss.airborneDurationSec > 0.001 ? boss.airborneDurationSec : 0.6;
  const raw = 1 - boss.airborneSec / dur;
  // Smoothstep easing for crisp parabolic takeoff/landing feel
  const t = raw * raw * (3 - 2 * raw);
  boss.x = boss.leapStartX + (boss.leapTargetX - boss.leapStartX) * t;
  boss.y = boss.leapStartY + (boss.leapTargetY - boss.leapStartY) * t;
  boss.vx = 0;
  boss.vy = 0;
  return boss.airborneSec <= 0;
}

function stepBossStandardMovement(
  boss: EnemyState,
  speed: number,
  preferredDist: number,
  dt: number,
  ctx: AiCombatContext,
): void {
  const dx = ctx.player.x - boss.x;
  const dy = ctx.player.y - boss.y;
  const dist = Math.hypot(dx, dy) || 1;
  const nx = dx / dist;
  const ny = dy / dist;
  const orbit = Math.sin(boss.stateTimer * 1.3 + boss.id) * 0.65;
  const moveScale = boss.telegraphSec > 0 ? 0.45 : 1.0;
  const approach = dist > preferredDist ? 1 : -0.35;
  const moveX = nx * approach - ny * orbit;
  const moveY = ny * approach + nx * orbit;
  const mag = Math.hypot(moveX, moveY) || 1;
  boss.vx = (moveX / mag) * speed * moveScale;
  boss.vy = (moveY / mag) * speed * moveScale;
  moveEnemyInRoom(boss, boss.vx * dt, boss.vy * dt, !isEnemyFlying(boss.kind), ctx);
}

// ---------------------------------------------------------------------------
// 1. BULLET KING (Chamber 1)
// ---------------------------------------------------------------------------
function fireBulletKingPattern(boss: EnemyState, pattern: number, ctx: AiCombatContext): void {
  const room = ctx.room;
  switch (pattern % 4) {
    case 0: {
      // Throne spiral streams
      const offset = boss.stateTimer * 1.4;
      spawnEnemyRing(ctx, boss, boss.x, boss.y, 12, offset, 210, 6.5, "enemy-red");
      spawnEnemyRing(ctx, boss, boss.x, boss.y, 6, offset + 0.26, 175, 6, "enemy-orange");
      break;
    }
    case 1: {
      // Expanding solid 20-bullet dodge-roll ring + royal laugh tell
      ctx.emit({ type: "boss-cue", cue: "king-laugh", x: boss.x, y: boss.y });
      spawnEnemyRing(ctx, boss, boss.x, boss.y, 20, boss.aimAngle, 185, 6.5, "enemy-orange");
      break;
    }
    case 2: {
      // Giant explosive splitting bullet cluster orb
      fireSingleBullet(
        ctx,
        boss,
        boss.x,
        boss.y,
        boss.aimAngle,
        165,
        13,
        "enemy-large",
        SPLIT_ORB_OPTS,
      );
      break;
    }
    default: {
      // Molotov flask fire puddle near player + 6-bullet spread
      clampPointInRoom(room, ctx.player.x, ctx.player.y, 32, SCRATCH_POS);
      ctx.spawnHazard("fire", SCRATCH_POS.x, SCRATCH_POS.y, 38, 4.8, "King Cartridge's Fire");
      spawnEnemySpread(ctx, boss, boss.x, boss.y, boss.aimAngle, 6, 0.72, 225, 6, "enemy-red");
      break;
    }
  }
  ctx.emit({
    type: "enemy-fire",
    x: boss.x,
    y: boss.y,
    aimAngle: boss.aimAngle,
    enemyKind: "bullet-king",
  });
}

// ---------------------------------------------------------------------------
// 2. TRIGGER TWINS (Chamber 1 — Smiley + Shades)
// ---------------------------------------------------------------------------
function checkTriggerTwinSurvivorEnrage(boss: EnemyState, ctx: AiCombatContext): void {
  if (boss.enraged) {
    return;
  }
  const partnerKind: BossKind =
    boss.kind === "trigger-smiley" ? "trigger-shades" : "trigger-smiley";
  if (countAliveByKind(ctx.enemies, partnerKind) === 0) {
    boss.enraged = true;
    boss.hp = Math.min(
      boss.maxHp,
      Math.max(boss.hp + Math.ceil(boss.maxHp * 0.25), Math.ceil(boss.maxHp * 0.5)),
    );
    boss.attackCooldown = 0.35;
    ctx.emit({ type: "boss-cue", cue: "twins-rage", x: boss.x, y: boss.y });
    ctx.emit({
      type: "world-popup",
      text: "TWIN ENRAGED!",
      x: boss.x,
      y: boss.y - 28,
      colorHex: "#EF4444",
    });
  }
}

function fireTriggerTwinPattern(
  boss: EnemyState,
  kind: "trigger-smiley" | "trigger-shades",
  pattern: number,
  ctx: AiCombatContext,
): void {
  const room = ctx.room;
  if (kind === "trigger-smiley") {
    if (pattern % 3 === 2) {
      ctx.emit({ type: "boss-cue", cue: "twins-whistle", x: boss.x, y: boss.y });
      if (countAliveNonBoss(ctx.enemies) < 3) {
        findSafeArenaSpot(
          room,
          ctx.player.x,
          ctx.player.y,
          150,
          ENEMIES["bullet-kin"].radius,
          ctx.rng,
          SCRATCH_POS,
        );
        if (ctx.queueSummonSigil) {
          ctx.queueSummonSigil("bullet-kin", SCRATCH_POS.x, SCRATCH_POS.y);
        } else {
          ctx.spawnEnemy("bullet-kin", false, SCRATCH_POS.x, SCRATCH_POS.y);
        }
      }
      spawnEnemySpread(
        ctx,
        boss,
        boss.x,
        boss.y,
        boss.aimAngle,
        boss.enraged ? 7 : 5,
        0.55,
        boss.enraged ? 275 : 240,
        6,
        "enemy-red",
      );
    } else if (pattern % 3 === 0) {
      spawnEnemySpread(
        ctx,
        boss,
        boss.x,
        boss.y,
        boss.aimAngle,
        boss.enraged ? 7 : 5,
        0.55,
        boss.enraged ? 275 : 240,
        6,
        "enemy-red",
      );
    } else {
      spawnEnemyRing(
        ctx,
        boss,
        boss.x,
        boss.y,
        boss.enraged ? 16 : 12,
        boss.aimAngle,
        215,
        6,
        "enemy-orange",
      );
    }
  } else {
    // trigger-shades
    if (pattern % 3 === 2) {
      ctx.emit({ type: "boss-cue", cue: "twins-whistle", x: boss.x, y: boss.y });
      if (countAliveNonBoss(ctx.enemies) < 3) {
        findSafeArenaSpot(
          room,
          ctx.player.x,
          ctx.player.y,
          150,
          ENEMIES["bullet-kin"].radius,
          ctx.rng,
          SCRATCH_POS,
        );
        if (ctx.queueSummonSigil) {
          ctx.queueSummonSigil("bullet-kin", SCRATCH_POS.x, SCRATCH_POS.y);
        } else {
          ctx.spawnEnemy("bullet-kin", false, SCRATCH_POS.x, SCRATCH_POS.y);
        }
      }
      spawnEnemySpread(ctx, boss, boss.x, boss.y, boss.aimAngle, 4, 0.35, 270, 6, "enemy-magenta");
    } else if (pattern % 3 === 0) {
      spawnEnemySpread(
        ctx,
        boss,
        boss.x,
        boss.y,
        boss.aimAngle,
        boss.enraged ? 9 : 6,
        0.85,
        boss.enraged ? 255 : 220,
        6.5,
        "enemy-orange",
      );
    } else {
      // Tactical strafe hop + tight magenta volley
      const hopSign = ctx.rng() < 0.5 ? 1 : -1;
      boss.dodgeRollSec = 0.28;
      boss.dodgeDirX = -Math.sin(boss.aimAngle) * hopSign;
      boss.dodgeDirY = Math.cos(boss.aimAngle) * hopSign;
      spawnEnemySpread(ctx, boss, boss.x, boss.y, boss.aimAngle, 4, 0.35, 270, 6, "enemy-magenta");
    }
  }
  ctx.emit({ type: "enemy-fire", x: boss.x, y: boss.y, aimAngle: boss.aimAngle, enemyKind: kind });
}

// ---------------------------------------------------------------------------
// 3. GATLING GULL (Chamber 1 — Smooth Parabolic Airborne Leap + Minigun + Missiles)
// ---------------------------------------------------------------------------
function stepGatlingGull(boss: EnemyState, dt: number, ctx: AiCombatContext): void {
  const room = ctx.room;
  const def = BOSSES["gatling-gull"];

  // Smooth parabolic airborne leap arc (invincible mid-air -> shockwave slam on landing!)
  if (boss.airborneSec > 0) {
    if (advanceSmoothLeap(boss, dt)) {
      moveEnemyInRoom(boss, 0, 0, true, ctx);
      ctx.addScreenShake?.(8);
      spawnEnemyRing(ctx, boss, boss.x, boss.y, 14, boss.aimAngle, 215, 6.5, "enemy-magenta");
      spawnEnemySpread(ctx, boss, boss.x, boss.y, boss.aimAngle, 5, 0.45, 265, 6, "enemy-red");
      ctx.emit({ type: "explosion", x: boss.x, y: boss.y, radius: 52 });
      ctx.emit({
        type: "enemy-fire",
        x: boss.x,
        y: boss.y,
        aimAngle: boss.aimAngle,
        enemyKind: "gatling-gull",
      });
      boss.attackCooldown = 1.15;
    }
    return;
  }

  // Active minigun tracking spray stream (dodgeRollSec = spray remaining; chargeDirX = shot timer)
  if (boss.dodgeRollSec > 0) {
    boss.dodgeRollSec = Math.max(0, boss.dodgeRollSec - dt);
    boss.chargeDirX -= dt;
    stepBossStandardMovement(boss, def.speed * 0.55, 210, dt, ctx);
    if (boss.chargeDirX <= 0) {
      boss.chargeDirX = 0.095;
      const jitter = (ctx.rng() - 0.5) * 0.24;
      fireSingleBullet(ctx, boss, boss.x, boss.y, boss.aimAngle + jitter, 270, 5.5, "enemy-red");
      ctx.emit({
        type: "enemy-fire",
        x: boss.x,
        y: boss.y,
        aimAngle: boss.aimAngle,
        enemyKind: "gatling-gull",
      });
    }
    return;
  }

  stepBossStandardMovement(boss, def.speed, 195, dt, ctx);

  if (boss.telegraphSec > 0) {
    boss.telegraphSec -= dt;
    if (boss.telegraphSec <= 0) {
      boss.telegraphSec = 0;
      boss.telegraphDurationSec = 0;
      const pattern = boss.attackIndex;
      boss.attackIndex += 1;
      boss.attackCooldown = def.attackCooldown * (0.9 + ctx.rng() * 0.2);

      switch (pattern % 4) {
        case 0: {
          // Minigun tracking spray
          ctx.emit({ type: "boss-cue", cue: "gull-spinup", x: boss.x, y: boss.y });
          boss.dodgeRollSec = 0.72;
          boss.chargeDirX = 0;
          break;
        }
        case 1: {
          // Wide stationary suppressive sweep
          spawnEnemySpread(ctx, boss, boss.x, boss.y, boss.aimAngle, 11, 0.82, 255, 6, "enemy-red");
          spawnEnemySpread(
            ctx,
            boss,
            boss.x,
            boss.y,
            boss.aimAngle,
            5,
            0.5,
            220,
            6,
            "enemy-orange",
          );
          ctx.emit({
            type: "enemy-fire",
            x: boss.x,
            y: boss.y,
            aimAngle: boss.aimAngle,
            enemyKind: "gatling-gull",
          });
          break;
        }
        case 2: {
          // Missile barrage with 4 floor reticles
          ctx.emit({ type: "boss-cue", cue: "gull-squawk", x: boss.x, y: boss.y });
          for (let i = 0; i < 4; i += 1) {
            const offsetAngle = (i / 4) * Math.PI * 2 + ctx.rng() * 0.6;
            const distOffset = i === 0 ? 18 : 68 + ctx.rng() * 64;
            clampPointInRoom(
              room,
              ctx.player.x + Math.cos(offsetAngle) * distOffset,
              ctx.player.y + Math.sin(offsetAngle) * distOffset,
              34,
              SCRATCH_POS,
            );
            ctx.spawnHazard(
              "missile-target",
              SCRATCH_POS.x,
              SCRATCH_POS.y,
              38,
              1.05,
              "Minigun Gull's Rockets",
            );
          }
          break;
        }
        default: {
          // Smooth parabolic airborne leap arc toward player
          ctx.emit({ type: "boss-cue", cue: "gull-squawk", x: boss.x, y: boss.y });
          const distToPlayer = Math.hypot(ctx.player.x - boss.x, ctx.player.y - boss.y);
          const leapDist = Math.min(220, Math.max(80, distToPlayer - 70));
          startSmoothLeap(
            boss,
            boss.x + Math.cos(boss.aimAngle) * leapDist,
            boss.y + Math.sin(boss.aimAngle) * leapDist,
            0.72,
            room,
          );
          break;
        }
      }
    }
    return;
  }

  boss.attackCooldown -= dt;
  if (boss.attackCooldown <= 0) {
    const dur = getEnemyTelegraphDuration("gatling-gull", true);
    boss.telegraphSec = dur;
    boss.telegraphDurationSec = dur;
  }
}

// ---------------------------------------------------------------------------
// 4. BEHOLSTER (Chamber 2 — Rotating Eye-Laser, 6-Gun Spread, Homing Rockets, Beadies)
// ---------------------------------------------------------------------------
function stepBeholster(boss: EnemyState, dt: number, ctx: AiCombatContext): void {
  const def = BOSSES.beholster;
  const room = ctx.room;

  // Active giant rotating eye-laser sweep (dodgeRollSec = remaining duration, chargeDirX = start angle, chargeDirY = angular velocity)
  if (boss.dodgeRollSec > 0) {
    const elapsed = 1.35 - boss.dodgeRollSec;
    boss.dodgeRollSec = Math.max(0, boss.dodgeRollSec - dt);
    const beamAngle = boss.chargeDirX + boss.chargeDirY * elapsed;
    boss.aimAngle = beamAngle;
    boss.vx = 0;
    boss.vy = 0;

    raycastRoomEndpoint(room, boss.x, boss.y, beamAngle, 780, SCRATCH_RAY);
    ctx.spawnBeam({
      owner: "enemy",
      sourceId: boss.id,
      x1: boss.x,
      y1: boss.y,
      x2: SCRATCH_RAY.x,
      y2: SCRATCH_RAY.y,
      colorHex: boss.jammed ? "#DC2626" : "#38BDF8",
      width: 18,
      element: "laser",
    });

    const p = ctx.player;
    if (!isPlayerAirborneState(p) && p.leadSkinSec <= 0) {
      const dSq = pointToSegmentDistSq(p.x, p.y, boss.x, boss.y, SCRATCH_RAY.x, SCRATCH_RAY.y);
      const hitR = PLAYER_RADIUS + 10;
      if (dSq <= hitR * hitR) {
        ctx.damagePlayer?.("The Oculus's Eye-Beam", boss.jammed);
      }
    }
    return;
  }

  stepBossStandardMovement(boss, def.speed, 210, dt, ctx);

  if (boss.telegraphSec > 0) {
    boss.telegraphSec -= dt;
    if (boss.telegraphSec <= 0) {
      boss.telegraphSec = 0;
      boss.telegraphDurationSec = 0;
      const pattern = boss.attackIndex;
      boss.attackIndex += 1;
      boss.attackCooldown = def.attackCooldown * (0.9 + ctx.rng() * 0.2);

      switch (pattern % 4) {
        case 0: {
          // 6-gun radial spreads around all 6 tentacles
          for (let gun = 0; gun < 6; gun += 1) {
            const gunAngle = boss.aimAngle + (gun / 6) * Math.PI * 2;
            spawnEnemySpread(
              ctx,
              boss,
              boss.x + Math.cos(gunAngle) * 24,
              boss.y + Math.sin(gunAngle) * 24,
              gunAngle,
              3,
              0.24,
              220,
              6,
              gun % 2 === 0 ? "enemy-red" : "enemy-orange",
            );
          }
          break;
        }
        case 1: {
          // Continuous giant rotating eye-laser
          ctx.emit({ type: "boss-cue", cue: "beholster-beam", x: boss.x, y: boss.y });
          const sweepDir = ctx.rng() < 0.5 ? 1 : -1;
          boss.dodgeRollSec = 1.35;
          boss.chargeDirX = boss.aimAngle - sweepDir * 0.75;
          boss.chargeDirY = (sweepDir * 1.5) / 1.35;
          ctx.addScreenShake?.(6);
          return;
        }
        case 2: {
          // Twin homing rockets + aimed burst
          fireSingleBullet(
            ctx,
            boss,
            boss.x,
            boss.y,
            boss.aimAngle - 0.35,
            155,
            10,
            "enemy-large",
            HOMING_ROCKET_OPTS,
          );
          fireSingleBullet(
            ctx,
            boss,
            boss.x,
            boss.y,
            boss.aimAngle + 0.35,
            155,
            10,
            "enemy-large",
            HOMING_ROCKET_OPTS,
          );
          spawnEnemySpread(
            ctx,
            boss,
            boss.x,
            boss.y,
            boss.aimAngle,
            5,
            0.5,
            240,
            6,
            "enemy-orange",
          );
          break;
        }
        default: {
          // Spawn up to 2 Beadie minions + radial fan
          const aliveAdds = countAliveNonBoss(ctx.enemies);
          const toSpawn = Math.min(2, Math.max(0, 4 - aliveAdds));
          for (let i = 0; i < toSpawn; i += 1) {
            const a = boss.aimAngle + (i === 0 ? -1.1 : 1.1);
            clampPointInRoom(
              room,
              boss.x + Math.cos(a) * 62,
              boss.y + Math.sin(a) * 62,
              ENEMIES.beadie.radius,
              SCRATCH_POS,
            );
            ctx.spawnEnemy("beadie", false, SCRATCH_POS.x, SCRATCH_POS.y);
          }
          spawnEnemySpread(
            ctx,
            boss,
            boss.x,
            boss.y,
            boss.aimAngle,
            7,
            0.68,
            235,
            6,
            "enemy-magenta",
          );
          break;
        }
      }
      ctx.emit({
        type: "enemy-fire",
        x: boss.x,
        y: boss.y,
        aimAngle: boss.aimAngle,
        enemyKind: "beholster",
      });
    }
    return;
  }

  boss.attackCooldown -= dt;
  if (boss.attackCooldown <= 0) {
    const dur = getEnemyTelegraphDuration("beholster", true);
    boss.telegraphSec = dur;
    boss.telegraphDurationSec = dur;
  }
}

// ---------------------------------------------------------------------------
// 5. THE GORGUN (Chamber 2 — Expanding Rings, Petrifying Scream, Poison Dive)
// ---------------------------------------------------------------------------
function stepGorgun(boss: EnemyState, dt: number, ctx: AiCombatContext): void {
  const def = BOSSES.gorgun;
  const room = ctx.room;

  // Underwater dive & poison puddle re-emergence
  if (boss.airborneSec > 0) {
    if (advanceSmoothLeap(boss, dt)) {
      moveEnemyInRoom(boss, 0, 0, true, ctx);
      ctx.spawnHazard("poison", boss.x, boss.y, 46, 6.5, "Viper Medusa's Poison");
      ctx.emit({ type: "goop-splash", kind: "poison", x: boss.x, y: boss.y });
      spawnEnemyRing(ctx, boss, boss.x, boss.y, 14, boss.aimAngle, 205, 6, "enemy-magenta");
      ctx.emit({
        type: "enemy-fire",
        x: boss.x,
        y: boss.y,
        aimAngle: boss.aimAngle,
        enemyKind: "gorgun",
      });
      boss.attackCooldown = 1.1;
    }
    return;
  }

  // Petrifying scream flash warning -> check player gaze angle (safe if looking away or dodge-rolling!)
  if (boss.petrifyFlashSec > 0) {
    boss.vx = 0;
    boss.vy = 0;
    boss.petrifyFlashSec -= dt;
    if (boss.petrifyFlashSec <= 0) {
      boss.petrifyFlashSec = 0;
      const p = ctx.player;
      const angleToGorgun = Math.atan2(boss.y - p.y, boss.x - p.x);
      const angleDiff = Math.abs(normalizeAngle(p.aimAngle - angleToGorgun));
      const lookingAtGorgun = angleDiff <= Math.PI * 0.45;
      if (lookingAtGorgun && !isPlayerAirborneState(p) && p.leadSkinSec <= 0) {
        p.petrifiedSec = Math.max(p.petrifiedSec, 0.9);
        ctx.emit({
          type: "world-popup",
          text: "PETRIFIED!",
          x: p.x,
          y: p.y - 24,
          colorHex: "#4ADE80",
        });
      }
      // Expanding scream wave ring with clean dodge-roll gap
      for (let i = 0; i < 18; i += 1) {
        if (i === 0 || i === 1) {
          continue;
        }
        const a = boss.aimAngle + (i / 18) * Math.PI * 2;
        fireSingleBullet(ctx, boss, boss.x, boss.y, a, 195, 6, "enemy-magenta");
      }
      ctx.addScreenShake?.(7);
      boss.attackCooldown = 1.25;
    }
    return;
  }

  stepBossStandardMovement(boss, def.speed, 185, dt, ctx);

  if (boss.telegraphSec > 0) {
    boss.telegraphSec -= dt;
    if (boss.telegraphSec <= 0) {
      boss.telegraphSec = 0;
      boss.telegraphDurationSec = 0;
      const pattern = boss.attackIndex;
      boss.attackIndex += 1;
      boss.attackCooldown = def.attackCooldown * (0.9 + ctx.rng() * 0.2);

      switch (pattern % 4) {
        case 0: {
          // Dual-UZI spiral bullet waves
          spawnEnemyRing(
            ctx,
            boss,
            boss.x,
            boss.y,
            16,
            boss.stateTimer * 1.5,
            215,
            6,
            "enemy-orange",
          );
          spawnEnemyRing(
            ctx,
            boss,
            boss.x,
            boss.y,
            10,
            boss.stateTimer * 1.5 + 0.18,
            180,
            6,
            "enemy-red",
          );
          break;
        }
        case 1: {
          // Staggered expanding bullet rings with clear weave lanes
          for (let i = 0; i < 14; i += 1) {
            if (i === 0) {
              continue;
            }
            const a = boss.aimAngle + (i / 14) * Math.PI * 2;
            fireSingleBullet(ctx, boss, boss.x, boss.y, a, 210, 6, "enemy-red");
            fireSingleBullet(ctx, boss, boss.x, boss.y, a + 0.14, 175, 5.5, "enemy-orange");
          }
          break;
        }
        case 2: {
          // Petrifying gaze scream telegraph
          ctx.emit({ type: "boss-cue", cue: "gorgun-shriek", x: boss.x, y: boss.y });
          boss.petrifyFlashSec = 0.65;
          return;
        }
        default: {
          // Underwater dive leaving poison puddle and emerging across arena
          ctx.spawnHazard("poison", boss.x, boss.y, 44, 6.5, "Viper Medusa's Poison");
          ctx.emit({ type: "goop-splash", kind: "poison", x: boss.x, y: boss.y });
          findSafeArenaSpot(
            room,
            ctx.player.x,
            ctx.player.y,
            150,
            boss.radius,
            ctx.rng,
            SCRATCH_POS,
          );
          startSmoothLeap(boss, SCRATCH_POS.x, SCRATCH_POS.y, 0.85, room);
          return;
        }
      }
      ctx.emit({
        type: "enemy-fire",
        x: boss.x,
        y: boss.y,
        aimAngle: boss.aimAngle,
        enemyKind: "gorgun",
      });
    }
    return;
  }

  boss.attackCooldown -= dt;
  if (boss.attackCooldown <= 0) {
    const dur = getEnemyTelegraphDuration("gorgun", true);
    boss.telegraphSec = dur;
    boss.telegraphDurationSec = dur;
  }
}

// ---------------------------------------------------------------------------
// 6. CANNONBALROG (Chamber 3 — Bouncing Cannonballs, Rolling Wall-Slam, Darkness Phase)
// ---------------------------------------------------------------------------
function stepCannonbalrog(boss: EnemyState, dt: number, ctx: AiCombatContext): void {
  const def = BOSSES.cannonbalrog;
  const room = ctx.room;

  // Shadow darkness teleporting phase
  if (boss.darknessSec > 0) {
    boss.darknessSec = Math.max(0, boss.darknessSec - dt);
    boss.vx = 0;
    boss.vy = 0;
    boss.attackCooldown -= dt;
    if (boss.attackCooldown <= 0 && boss.darknessSec > 0.25) {
      boss.attackCooldown = 0.92;
      findSafeArenaSpot(room, ctx.player.x, ctx.player.y, 150, boss.radius, ctx.rng, SCRATCH_POS);
      boss.x = SCRATCH_POS.x;
      boss.y = SCRATCH_POS.y;
      spawnEnemyRing(ctx, boss, boss.x, boss.y, 10, boss.aimAngle, 210, 6.5, "enemy-magenta");
      ctx.emit({
        type: "enemy-fire",
        x: boss.x,
        y: boss.y,
        aimAngle: boss.aimAngle,
        enemyKind: "cannonbalrog",
      });
    }
    if (boss.darknessSec <= 0) {
      boss.phase = 1;
      boss.shellClosed = false;
      spawnEnemyRing(ctx, boss, boss.x, boss.y, 12, boss.aimAngle, 195, 6.5, "enemy-orange");
      boss.attackCooldown = 1.25;
    }
    return;
  }

  // Armored rolling wall-slam charge (shellClosed = true, dodgeRollSec > 0)
  if (boss.shellClosed && boss.dodgeRollSec > 0) {
    boss.dodgeRollSec = Math.max(0, boss.dodgeRollSec - dt);
    const rollSpeed = 340;
    const stepX = boss.chargeDirX * rollSpeed * dt;
    const stepY = boss.chargeDirY * rollSpeed * dt;
    const prevX = boss.x;
    const prevY = boss.y;
    boss.vx = boss.chargeDirX * rollSpeed;
    boss.vy = boss.chargeDirY * rollSpeed;
    moveEnemyInRoom(boss, stepX, stepY, false, ctx);

    const hitX =
      Math.abs(stepX) > 0.01 &&
      Math.abs(boss.x - (prevX + stepX)) > Math.max(0.15, Math.abs(stepX) * 0.35);
    const hitY =
      Math.abs(stepY) > 0.01 &&
      Math.abs(boss.y - (prevY + stepY)) > Math.max(0.15, Math.abs(stepY) * 0.35);
    if (hitX || hitY) {
      if (hitX) {
        boss.chargeDirX = -boss.chargeDirX;
      }
      if (hitY) {
        boss.chargeDirY = -boss.chargeDirY;
      }
      // Subtle bias toward player on wall bounce
      const toPx = ctx.player.x - boss.x;
      const toPy = ctx.player.y - boss.y;
      const toDist = Math.hypot(toPx, toPy) || 1;
      const bx = boss.chargeDirX * 0.72 + (toPx / toDist) * 0.28;
      const by = boss.chargeDirY * 0.72 + (toPy / toDist) * 0.28;
      const bMag = Math.hypot(bx, by) || 1;
      boss.chargeDirX = bx / bMag;
      boss.chargeDirY = by / bMag;

      ctx.addScreenShake?.(7);
      ctx.emit({ type: "bullet-ricochet", x: boss.x, y: boss.y });
      spawnEnemyRing(
        ctx,
        boss,
        boss.x,
        boss.y,
        8,
        boss.aimAngle,
        195,
        6,
        "enemy-orange",
        SINGLE_BOUNCE_OPTS,
      );
    }

    if (boss.dodgeRollSec <= 0) {
      boss.shellClosed = false;
      boss.attackCooldown = 1.1;
    }
    return;
  }

  stepBossStandardMovement(boss, def.speed, 190, dt, ctx);

  if (boss.telegraphSec > 0) {
    boss.telegraphSec -= dt;
    if (boss.telegraphSec <= 0) {
      boss.telegraphSec = 0;
      boss.telegraphDurationSec = 0;
      const pattern = boss.attackIndex;
      boss.attackIndex += 1;
      boss.attackCooldown = def.attackCooldown * (0.9 + ctx.rng() * 0.2);

      switch (pattern % 4) {
        case 0: {
          // Giant ricocheting cannonball burst
          spawnEnemySpread(
            ctx,
            boss,
            boss.x,
            boss.y,
            boss.aimAngle,
            5,
            0.88,
            210,
            11,
            "enemy-large",
            BOUNCING_CANNONBALL_OPTS,
          );
          break;
        }
        case 1: {
          // Cross-fire rings with bouncing diagonals
          spawnEnemyRing(ctx, boss, boss.x, boss.y, 16, boss.aimAngle, 215, 6, "enemy-orange");
          spawnEnemyRing(
            ctx,
            boss,
            boss.x,
            boss.y,
            8,
            Math.PI * 0.25,
            190,
            6.5,
            "enemy-red",
            SINGLE_BOUNCE_OPTS,
          );
          break;
        }
        case 2: {
          // Curl into armored rolling cannonball wall-slam
          boss.shellClosed = true;
          boss.dodgeRollSec = 2.1;
          boss.chargeDirX = Math.cos(boss.aimAngle);
          boss.chargeDirY = Math.sin(boss.aimAngle);
          ctx.addScreenShake?.(5);
          return;
        }
        default: {
          // Plunge arena into brief shadow darkness
          boss.phase = 2;
          boss.shellClosed = true;
          boss.darknessSec = 3.2;
          boss.attackCooldown = 0.45;
          ctx.emit({
            type: "world-popup",
            text: "UNSEEN EVIL!",
            x: boss.x,
            y: boss.y - 30,
            colorHex: "#A855F7",
          });
          return;
        }
      }
      ctx.emit({
        type: "enemy-fire",
        x: boss.x,
        y: boss.y,
        aimAngle: boss.aimAngle,
        enemyKind: "cannonbalrog",
      });
    }
    return;
  }

  boss.attackCooldown -= dt;
  if (boss.attackCooldown <= 0) {
    const dur = getEnemyTelegraphDuration("cannonbalrog", true);
    boss.telegraphSec = dur;
    boss.telegraphDurationSec = dur;
  }
}

// ---------------------------------------------------------------------------
// 7. KILL PILLARS (Chamber 4 — ×4 Synced Statues Death Carousel + Enraged Solo Slam)
// ---------------------------------------------------------------------------
function stepKillPillar(boss: EnemyState, dt: number, ctx: AiCombatContext): void {
  const def = BOSSES["kill-pillar"];
  const room = ctx.room;

  // Count alive Kill Pillars and identify synced leader + formation rank
  let aliveCount = 0;
  let myRank = 0;
  let leader: EnemyState = boss;
  for (let i = 0; i < ctx.enemies.length; i += 1) {
    const e = ctx.enemies[i];
    if (e && e.alive && e.kind === "kill-pillar") {
      if (aliveCount === 0) {
        leader = e;
      }
      if (e.id === boss.id) {
        myRank = aliveCount;
      }
      aliveCount += 1;
    }
  }

  // Smooth airborne stomp arc
  if (boss.airborneSec > 0) {
    if (advanceSmoothLeap(boss, dt)) {
      moveEnemyInRoom(boss, 0, 0, true, ctx);
      ctx.addScreenShake?.(boss.enraged ? 9 : 6);
      if (boss.enraged) {
        // Solo Kaliber Slam: 16 jammed + 8 outer red ring
        spawnEnemyRing(
          ctx,
          boss,
          boss.x,
          boss.y,
          16,
          boss.aimAngle,
          205,
          6.5,
          "enemy-jammed",
          JAMMED_WHEEL_OPTS,
        );
        spawnEnemyRing(ctx, boss, boss.x, boss.y, 8, boss.aimAngle + 0.2, 245, 6, "enemy-red");
      } else {
        spawnEnemyRing(ctx, boss, boss.x, boss.y, 10, boss.aimAngle, 205, 6, "enemy-magenta");
      }
      ctx.emit({
        type: "enemy-fire",
        x: boss.x,
        y: boss.y,
        aimAngle: boss.aimAngle,
        enemyKind: "kill-pillar",
      });
      boss.attackCooldown = boss.enraged ? 0.72 : 1.15;
    }
    return;
  }

  // Final enraged solo pillar mode
  if (aliveCount <= 1) {
    if (!boss.enraged) {
      boss.enraged = true;
      boss.phase = 2;
      boss.hp = Math.min(boss.maxHp, boss.hp + Math.ceil(boss.maxHp * 0.15));
      boss.attackCooldown = 0.45;
      ctx.emit({
        type: "world-popup",
        text: "WARDEN AWAKENS!",
        x: boss.x,
        y: boss.y - 28,
        colorHex: "#EF4444",
      });
    }
    stepBossStandardMovement(boss, def.speed * 1.35, 130, dt, ctx);
    boss.attackCooldown -= dt;
    if (boss.attackCooldown <= 0) {
      const distToP = Math.hypot(ctx.player.x - boss.x, ctx.player.y - boss.y);
      const leapDist = Math.min(230, Math.max(70, distToP - 32));
      startSmoothLeap(
        boss,
        boss.x + Math.cos(boss.aimAngle) * leapDist,
        boss.y + Math.sin(boss.aimAngle) * leapDist,
        0.52,
        room,
      );
    }
    return;
  }

  // Multi-statue synchronized formation clock
  const cycleSec = leader.stateTimer % 10.5;
  const cx = room.width * 0.5;
  const cy = room.height * 0.48;

  if (cycleSec < 4.2) {
    // Phase A: Death Carousel — rotating jammed-wheel cross lasers/streams!
    const orbitAngle = leader.stateTimer * 1.35 + (myRank / aliveCount) * Math.PI * 2;
    const tx = cx + Math.cos(orbitAngle) * 148;
    const ty = cy + Math.sin(orbitAngle) * 102;
    const dx = tx - boss.x;
    const dy = ty - boss.y;
    const d = Math.hypot(dx, dy) || 1;
    const speed = Math.min(def.speed * 2.1, d * 5.2);
    boss.vx = (dx / d) * speed;
    boss.vy = (dy / d) * speed;
    moveEnemyInRoom(boss, boss.vx * dt, boss.vy * dt, true, ctx);

    boss.attackCooldown -= dt;
    if (boss.attackCooldown <= 0) {
      boss.attackCooldown = 0.28;
      // Project jammed-wheel spoke outward from carousel
      fireSingleBullet(
        ctx,
        boss,
        boss.x,
        boss.y,
        orbitAngle,
        165,
        6.5,
        "enemy-jammed",
        JAMMED_WHEEL_OPTS,
      );
      fireSingleBullet(
        ctx,
        boss,
        boss.x,
        boss.y,
        orbitAngle,
        215,
        6.5,
        "enemy-jammed",
        JAMMED_WHEEL_OPTS,
      );
      fireSingleBullet(ctx, boss, boss.x, boss.y, orbitAngle + Math.PI, 175, 6, "enemy-red");
    }
  } else if (cycleSec < 7.4) {
    // Phase B: Synchronized leaping cardinal stomp waves around player
    boss.attackCooldown -= dt;
    if (boss.attackCooldown <= 0) {
      const cardinalAngle = (myRank / aliveCount) * Math.PI * 2;
      startSmoothLeap(
        boss,
        ctx.player.x + Math.cos(cardinalAngle) * 125,
        ctx.player.y + Math.sin(cardinalAngle) * 108,
        0.58,
        room,
      );
    }
  } else {
    // Phase C: Cardinal cross-room pinning volleys
    stepBossStandardMovement(boss, def.speed * 0.85, 200, dt, ctx);
    boss.attackCooldown -= dt;
    if (boss.attackCooldown <= 0) {
      boss.attackCooldown = 0.9;
      spawnEnemyRing(
        ctx,
        boss,
        boss.x,
        boss.y,
        4,
        (myRank % 2) * (Math.PI * 0.25),
        240,
        6,
        "enemy-orange",
      );
      ctx.emit({
        type: "enemy-fire",
        x: boss.x,
        y: boss.y,
        aimAngle: boss.aimAngle,
        enemyKind: "kill-pillar",
      });
    }
  }
}

// ---------------------------------------------------------------------------
// 8. HIGH DRAGUN (Chamber 5 — 2-Phase Epic Finale w/ Knives, Curtains, Exposed Heart!)
// ---------------------------------------------------------------------------
function stepHighDragun(boss: EnemyState, dt: number, ctx: AiCombatContext): void {
  const def = BOSSES["high-dragun"];
  const room = ctx.room;

  // Phase 1 -> Phase 2 threshold at <= 30% HP
  if (boss.phase === 1 && boss.hp <= boss.maxHp * 0.3) {
    boss.phase = 2;
    boss.enraged = true;
    boss.shellClosed = true;
    boss.heartExposedSec = 0;
    boss.dodgeRollSec = 4.2;
    boss.attackCooldown = 0.25;
    boss.telegraphSec = 0;
    boss.attackIndex = 0;
    // Clear lingering Phase 1 wall-embedded Dragun Knives so Phase 2 safe pockets stay fair
    for (let i = 0; i < ctx.enemies.length; i += 1) {
      const other = ctx.enemies[i];
      if (other && other.alive && other.kind === "dragun-knife") {
        other.alive = false;
        other.hp = 0;
        ctx.emit({
          type: "enemy-kill",
          x: other.x,
          y: other.y,
          isBoss: false,
          enemyKind: "dragun-knife",
        });
      }
    }
    ctx.addScreenShake?.(12);
    ctx.emit({ type: "boss-cue", cue: "dragun-roar", x: boss.x, y: boss.y });
    ctx.emit({
      type: "world-popup",
      text: "PHASE 2 — IRON WYRM FURY!",
      x: boss.x,
      y: boss.y + 38,
      colorHex: "#EF4444",
    });
  }

  // Keep Dragun perched along the northern Forge ledge
  const ledgeY = WALL_MARGIN_TOP + 68;

  if (boss.phase === 2) {
    // Phase 2 State B: Collapsed vulnerable Dragun Heart window!
    if (boss.heartExposedSec > 0) {
      boss.shellClosed = false;
      boss.vx = 0;
      boss.vy = 0;
      boss.heartExposedSec = Math.max(0, boss.heartExposedSec - dt);
      if (boss.heartExposedSec <= 0) {
        // Re-armor and launch next bullet-hell curtain gauntlet
        boss.shellClosed = true;
        boss.dodgeRollSec = 4.2;
        boss.attackCooldown = 0.25;
        ctx.emit({ type: "boss-cue", cue: "dragun-roar", x: boss.x, y: boss.y });
      }
      return;
    }

    // Phase 2 State A: Full-arena bullet-hell wave curtain with rolling safe pockets
    boss.shellClosed = true;
    boss.vx = 0;
    boss.vy = 0;
    boss.dodgeRollSec = Math.max(0, boss.dodgeRollSec - dt);
    boss.attackCooldown -= dt;

    if (boss.attackCooldown <= 0 && boss.dodgeRollSec > 0) {
      boss.attackCooldown = 0.36;
      const pocketX = room.width * 0.5 + Math.sin(boss.stateTimer * 1.45) * (room.width * 0.28);
      const pocketHalfWidth = 52;
      ctx.spawnHazard("dragun-pocket", pocketX, WALL_MARGIN_TOP + 145, 44, 1.2, "Safe Pocket");

      const leftX = WALL_MARGIN_X + 26;
      const rightX = room.width - WALL_MARGIN_X - 26;
      const spawnY = WALL_MARGIN_TOP + 76;
      let colIndex = 0;
      for (let x = leftX; x <= rightX; x += 34) {
        colIndex += 1;
        if (Math.abs(x - pocketX) < pocketHalfWidth) {
          continue;
        }
        const isJammed = colIndex % 4 === 0;
        fireSingleBullet(
          ctx,
          boss,
          x,
          spawnY,
          Math.PI * 0.5,
          215,
          6.5,
          isJammed ? "enemy-jammed" : "enemy-red",
          isJammed ? JAMMED_WHEEL_OPTS : undefined,
        );
      }
      ctx.emit({
        type: "enemy-fire",
        x: boss.x,
        y: boss.y,
        aimAngle: Math.PI * 0.5,
        enemyKind: "high-dragun",
      });
    }

    if (boss.dodgeRollSec <= 0) {
      // Collapse and expose glowing Dragun Heart!
      boss.heartExposedSec = 3.8;
      boss.shellClosed = false;
      ctx.addScreenShake?.(6);
      ctx.emit({
        type: "world-popup",
        text: "WYRM HEART EXPOSED!",
        x: boss.x,
        y: boss.y + 42,
        colorHex: "#FACC15",
      });
    }
    return;
  }

  // Phase 1: Patrol north Forge wall tracking player horizontally
  const minX = WALL_MARGIN_X + 120;
  const maxX = room.width - WALL_MARGIN_X - 120;
  const targetX = Math.max(minX, Math.min(maxX, ctx.player.x));
  const dx = targetX - boss.x;
  const dy = ledgeY - boss.y;
  const moveScale = boss.telegraphSec > 0 ? 0.35 : 1.0;
  boss.vx = Math.max(-def.speed, Math.min(def.speed, dx * 1.4)) * moveScale;
  boss.vy = Math.max(-def.speed, Math.min(def.speed, dy * 2.0)) * moveScale;
  moveEnemyInRoom(boss, boss.vx * dt, boss.vy * dt, false, ctx);

  if (boss.telegraphSec > 0) {
    boss.telegraphSec -= dt;
    if (boss.telegraphSec <= 0) {
      boss.telegraphSec = 0;
      boss.telegraphDurationSec = 0;
      const pattern = boss.attackIndex;
      boss.attackIndex += 1;
      boss.attackCooldown = def.attackCooldown * (0.9 + ctx.rng() * 0.2);

      switch (pattern % 4) {
        case 0: {
          // Sweeping horizontal flame curtains + fire patches
          ctx.emit({ type: "boss-cue", cue: "dragun-roar", x: boss.x, y: boss.y });
          spawnEnemySpread(
            ctx,
            boss,
            boss.x - 44,
            boss.y + 20,
            Math.PI * 0.5,
            7,
            1.1,
            230,
            6.5,
            "enemy-orange",
            DRAGUN_WAVE_LEFT_OPTS,
          );
          spawnEnemySpread(
            ctx,
            boss,
            boss.x + 44,
            boss.y + 20,
            Math.PI * 0.5,
            7,
            1.1,
            210,
            6.5,
            "enemy-red",
            DRAGUN_WAVE_RIGHT_OPTS,
          );
          ctx.spawnHazard(
            "fire",
            room.width * 0.32,
            room.height * 0.55,
            42,
            4.5,
            "Iron Wyrm's Flame",
          );
          ctx.spawnHazard(
            "fire",
            room.width * 0.68,
            room.height * 0.55,
            42,
            4.5,
            "Iron Wyrm's Flame",
          );
          break;
        }
        case 1: {
          // Bouncing shotgun breath from both wingtips
          spawnEnemySpread(
            ctx,
            boss,
            boss.x - 56,
            boss.y + 18,
            boss.aimAngle,
            9,
            0.95,
            245,
            6,
            "enemy-red",
            SINGLE_BOUNCE_OPTS,
          );
          spawnEnemySpread(
            ctx,
            boss,
            boss.x + 56,
            boss.y + 18,
            boss.aimAngle,
            9,
            0.95,
            220,
            6,
            "enemy-orange",
            SINGLE_BOUNCE_OPTS,
          );
          break;
        }
        case 2: {
          // Plant up to 2 destructible Dragun Knives on left & right walls + center breath
          const aliveKnives = countAliveByKind(ctx.enemies, "dragun-knife");
          if (aliveKnives < 2) {
            const wallY = room.height * 0.48;
            if (aliveKnives === 0) {
              ctx.spawnEnemy("dragun-knife", false, WALL_MARGIN_X + 42, wallY);
              ctx.spawnEnemy("dragun-knife", false, room.width - WALL_MARGIN_X - 42, wallY);
            } else {
              const sideX =
                ctx.player.x > room.width * 0.5
                  ? WALL_MARGIN_X + 42
                  : room.width - WALL_MARGIN_X - 42;
              ctx.spawnEnemy("dragun-knife", false, sideX, wallY);
            }
          }
          spawnEnemySpread(
            ctx,
            boss,
            boss.x,
            boss.y + 24,
            boss.aimAngle,
            7,
            0.78,
            250,
            6.5,
            "enemy-magenta",
          );
          break;
        }
        default: {
          // RPG blast volley + targeted missile reticles
          ctx.emit({ type: "boss-cue", cue: "dragun-roar", x: boss.x, y: boss.y });
          for (let i = -1; i <= 1; i += 1) {
            fireSingleBullet(
              ctx,
              boss,
              boss.x + i * 36,
              boss.y + 24,
              boss.aimAngle + i * 0.28,
              220,
              10,
              "enemy-large",
              DRAGUN_RPG_OPTS,
            );
          }
          for (let i = 0; i < 3; i += 1) {
            const a = (i / 3) * Math.PI * 2 + ctx.rng() * 0.5;
            clampPointInRoom(
              room,
              ctx.player.x + Math.cos(a) * (i === 0 ? 18 : 88),
              ctx.player.y + Math.sin(a) * (i === 0 ? 18 : 88),
              36,
              SCRATCH_POS,
            );
            ctx.spawnHazard(
              "missile-target",
              SCRATCH_POS.x,
              SCRATCH_POS.y,
              40,
              1.05,
              "Iron Wyrm's RPG",
            );
          }
          break;
        }
      }
      ctx.emit({
        type: "enemy-fire",
        x: boss.x,
        y: boss.y,
        aimAngle: boss.aimAngle,
        enemyKind: "high-dragun",
      });
    }
    return;
  }

  boss.attackCooldown -= dt;
  if (boss.attackCooldown <= 0) {
    const dur = getEnemyTelegraphDuration("high-dragun", true);
    boss.telegraphSec = dur;
    boss.telegraphDurationSec = dur;
  }
}

// ---------------------------------------------------------------------------
// Unified Boss Dispatcher (All 9 BossKinds / 8 Authentic Encounters)
// ---------------------------------------------------------------------------
export function stepBossEnemy(boss: EnemyState, ctx: AiCombatContext): void {
  if (!boss.alive) {
    return;
  }
  const dt = ctx.dtSec * (boss.chillSec > 0 ? 0.72 : 1.0) * (boss.jammed ? 1.2 : 1.0);
  const kind = boss.kind as BossKind;

  switch (kind) {
    case "gatling-gull":
      stepGatlingGull(boss, dt, ctx);
      return;
    case "beholster":
      stepBeholster(boss, dt, ctx);
      return;
    case "gorgun":
      stepGorgun(boss, dt, ctx);
      return;
    case "cannonbalrog":
      stepCannonbalrog(boss, dt, ctx);
      return;
    case "kill-pillar":
      stepKillPillar(boss, dt, ctx);
      return;
    case "high-dragun":
      stepHighDragun(boss, dt, ctx);
      return;
    case "bullet-king": {
      const def = BOSSES["bullet-king"];
      stepBossStandardMovement(boss, def.speed, 180, dt, ctx);
      if (boss.telegraphSec > 0) {
        boss.telegraphSec -= dt;
        if (boss.telegraphSec <= 0) {
          boss.telegraphSec = 0;
          boss.telegraphDurationSec = 0;
          const pattern = boss.attackIndex;
          boss.attackIndex += 1;
          boss.attackCooldown = def.attackCooldown * (0.9 + ctx.rng() * 0.2);
          fireBulletKingPattern(boss, pattern, ctx);
        }
        return;
      }
      boss.attackCooldown -= dt;
      if (boss.attackCooldown <= 0) {
        const dur = getEnemyTelegraphDuration(kind, true);
        boss.telegraphSec = dur;
        boss.telegraphDurationSec = dur;
      }
      return;
    }
    case "trigger-smiley":
    case "trigger-shades": {
      checkTriggerTwinSurvivorEnrage(boss, ctx);
      const def = BOSSES[kind];
      const rageMult = boss.enraged ? 1.32 : 1.0;

      // Shades tactical strafe hop
      if (boss.dodgeRollSec > 0) {
        boss.dodgeRollSec = Math.max(0, boss.dodgeRollSec - dt);
        boss.vx = boss.dodgeDirX * 240 * rageMult;
        boss.vy = boss.dodgeDirY * 240 * rageMult;
        moveEnemyInRoom(boss, boss.vx * dt, boss.vy * dt, true, ctx);
        return;
      }

      stepBossStandardMovement(boss, def.speed * rageMult, 175, dt, ctx);

      if (boss.telegraphSec > 0) {
        boss.telegraphSec -= dt;
        if (boss.telegraphSec <= 0) {
          boss.telegraphSec = 0;
          boss.telegraphDurationSec = 0;
          const pattern = boss.attackIndex;
          boss.attackIndex += 1;
          boss.attackCooldown = (def.attackCooldown / rageMult) * (0.9 + ctx.rng() * 0.2);
          fireTriggerTwinPattern(boss, kind, pattern, ctx);
        }
        return;
      }
      boss.attackCooldown -= dt;
      if (boss.attackCooldown <= 0) {
        const dur = getEnemyTelegraphDuration(kind, true);
        boss.telegraphSec = dur;
        boss.telegraphDurationSec = dur;
      }
      return;
    }
  }
}
