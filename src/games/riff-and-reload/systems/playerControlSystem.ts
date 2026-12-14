import {
  Actor,
  System,
  SystemType,
  TransformComponent,
  type Engine,
  type Query,
  type Scene,
  type World,
} from "excalibur";
import type { InputReader } from "../../../shared/input.ts";
import type { MetalAudioEngine } from "../audio/metalAudio.ts";
import { ArenaPropComponent } from "../components/arenaPropComponent.ts";
import { EnemyComponent } from "../components/enemyComponent.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { PlayerComponent, type PlayerSlot } from "../components/playerComponent.ts";
import { isLiveActor, releaseEntity } from "../../../shared/poolable.ts";
import { ProjectileComponent } from "../components/projectileComponent.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import {
  AMPED_DAMAGE_MULT,
  AMP_SHOCKWAVE_DAMAGE,
  AMP_SHOCKWAVE_KNOCKBACK,
  AMP_SHOCKWAVE_RADIUS,
  ARENA_HEIGHT,
  ARENA_MARGIN,
  ARENA_WIDTH,
  BEAT_DAMAGE_MULT,
  BEAT_INTENSITY_BONUS,
  COOP_REVIVE_DURATION_SEC,
  COOP_REVIVE_HP_RATIO,
  COOP_REVIVE_INVULN_SEC,
  COOP_REVIVE_RADIUS,
  DASH_INVULN_SEC,
  DASH_SHOCKWAVE_DAMAGE,
  DASH_SHOCKWAVE_RADIUS,
  DASH_SPEED,
  GAMEPAD_AIM_MAX_TURN_RATE_RAD_PER_SEC,
  GAMEPAD_AIM_SMOOTH_SPEED,
  GAMEPAD_AIM_THRESHOLD,
  GAMEPAD_RETICLE_DISTANCE,
  GRENADE_RADIUS,
  HITSTOP_BIG_KILL_SEC,
  OVERDRIVE_DAMAGE_MULT,
  PLAYER_RADIUS,
  PLAYER_SPEED,
  SHOTGUN_KICKBACK_SPEED,
  type WeaponId,
} from "../config.ts";
import { createBulletEntity } from "../entities/bulletEntity.ts";
import {
  createFloatingTextEntity,
  createWeaponFloatingTextEntity,
} from "../entities/floatingTextEntity.ts";
import { createGrenadeEntity } from "../entities/grenadeEntity.ts";
import {
  createBeamTrailEntity,
  createDashGhostEntity,
  createMuzzleFlashEntity,
  createShockwaveRingEntity,
} from "../entities/vfxEntity.ts";
import type { RiffEntityPools } from "../scene/entityPools.ts";
import type { MatchState } from "../state/matchState.ts";
import {
  clearPlayerTransientCombatState,
  isPlayerAlive,
  resolveActorAgainstPillars,
  resolveEnemyDeath,
} from "./arenaCollision.ts";

const HEAVY_WEAPON_ORDER: readonly WeaponId[] = [
  "railgun",
  "assault_rifle",
  "smg",
  "shotgun",
  "pistol",
];
const CLOSE_WEAPON_ORDER: readonly WeaponId[] = [
  "shotgun",
  "pistol",
  "smg",
  "assault_rifle",
  "railgun",
];

/** Wraps an angle or angular delta into the shortest signed range [-PI, PI]. */
export function normalizeAngleDelta(angle: number): number {
  let wrapped = (angle + Math.PI) % (Math.PI * 2);
  if (wrapped < 0) {
    wrapped += Math.PI * 2;
  }
  return wrapped - Math.PI;
}

export interface GamepadAimStepResult {
  angle: number;
  active: boolean;
}

/**
 * Smoothly rotates the player's aim toward the right-stick direction using a
 * deflection-weighted exponential damper + max angular turn rate cap so gamepad
 * aiming feels steady and precise instead of snapping instantaneously.
 */
export function stepGamepadAimAngle(
  currentAngle: number,
  aimX: number,
  aimY: number,
  dtSec: number,
  out: GamepadAimStepResult = { angle: currentAngle, active: false },
): Readonly<GamepadAimStepResult> {
  const mag = Math.hypot(aimX, aimY);
  if (mag <= GAMEPAD_AIM_THRESHOLD) {
    out.angle = currentAngle;
    out.active = false;
    return out;
  }

  const targetAngle = Math.atan2(aimY, aimX);
  const delta = normalizeAngleDelta(targetAngle - currentAngle);
  if (Math.abs(delta) < 0.001 || dtSec <= 0) {
    out.angle = targetAngle;
    out.active = true;
    return out;
  }

  const deflection = Math.min(1, (mag - GAMEPAD_AIM_THRESHOLD) / (1 - GAMEPAD_AIM_THRESHOLD));
  const speedScale = 0.3 + 0.7 * Math.pow(deflection, 1.5);
  const expAlpha = 1 - Math.exp(-GAMEPAD_AIM_SMOOTH_SPEED * speedScale * dtSec);
  const expStep = delta * expAlpha;
  const maxStep = GAMEPAD_AIM_MAX_TURN_RATE_RAD_PER_SEC * speedScale * dtSec;
  const clampedStep = Math.sign(delta) * Math.min(Math.abs(expStep), maxStep);

  out.angle = normalizeAngleDelta(currentAngle + clampedStep);
  out.active = true;
  return out;
}

function traceBeamEndpoint(
  startX: number,
  startY: number,
  angle: number,
  props: readonly Actor[],
): { readonly x: number; readonly y: number } {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  let tBest = 1400;

  // Clip against arena walls
  if (dx > 0.0001) {
    tBest = Math.min(tBest, (ARENA_WIDTH - ARENA_MARGIN - startX) / dx);
  } else if (dx < -0.0001) {
    tBest = Math.min(tBest, (ARENA_MARGIN - startX) / dx);
  }
  if (dy > 0.0001) {
    tBest = Math.min(tBest, (ARENA_HEIGHT - ARENA_MARGIN - startY) / dy);
  } else if (dy < -0.0001) {
    tBest = Math.min(tBest, (ARENA_MARGIN - startY) / dy);
  }

  // Clip against solid Amp Pillars (ray-AABB slab test)
  for (const prop of props) {
    if (prop.isKilled) continue;
    const comp = prop.get(ArenaPropComponent);
    if (comp.kind !== "pillar") continue;
    const half = comp.halfSize;
    const minX = prop.pos.x - half;
    const maxX = prop.pos.x + half;
    const minY = prop.pos.y - half;
    const maxY = prop.pos.y + half;

    let tMin = 0;
    let tMax = tBest;
    if (Math.abs(dx) < 0.0001) {
      if (startX < minX || startX > maxX) continue;
    } else {
      const tx1 = (minX - startX) / dx;
      const tx2 = (maxX - startX) / dx;
      tMin = Math.max(tMin, Math.min(tx1, tx2));
      tMax = Math.min(tMax, Math.max(tx1, tx2));
    }
    if (Math.abs(dy) < 0.0001) {
      if (startY < minY || startY > maxY) continue;
    } else {
      const ty1 = (minY - startY) / dy;
      const ty2 = (maxY - startY) / dy;
      tMin = Math.max(tMin, Math.min(ty1, ty2));
      tMax = Math.min(tMax, Math.max(ty1, ty2));
    }
    if (tMax >= tMin && tMin >= 0 && tMin < tBest) {
      tBest = tMin;
    }
  }

  const safeT = Math.max(8, tBest);
  return {
    x: startX + dx * safeT,
    y: startY + dy * safeT,
  };
}

export class PlayerControlSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly query: Query<
    typeof WeaponComponent | typeof HealthComponent | typeof TransformComponent
  >;
  private readonly propQuery: Query<typeof ArenaPropComponent>;
  private readonly enemyQuery: Query<typeof EnemyComponent | typeof HealthComponent>;
  private readonly projectileQuery: Query<typeof ProjectileComponent>;
  private readonly propsScratch: Actor[] = [];
  private readonly enemiesScratch: Actor[] = [];
  private readonly playersScratch: Actor[] = [];
  private readonly gamepadAimScratch: GamepadAimStepResult = { angle: 0, active: false };
  private fallbackLastPointerX: number | null = null;
  private fallbackLastPointerY: number | null = null;
  private fallbackHasPointerMoved = false;
  private fallbackAimMode: "mouse" | "gamepad" = "mouse";
  private fallbackLastWeaponId: WeaponId | null = null;
  private fallbackKickVelX = 0;
  private fallbackKickVelY = 0;

  constructor(
    world: World,
    private readonly scene: Scene,
    private readonly input: InputReader,
    private readonly state: MatchState,
    private readonly audio: MetalAudioEngine,
    private readonly pools?: RiffEntityPools,
  ) {
    super();
    this.query = world.query([WeaponComponent, HealthComponent, TransformComponent]);
    this.propQuery = world.query([ArenaPropComponent]);
    this.enemyQuery = world.query([EnemyComponent, HealthComponent]);
    this.projectileQuery = world.query([ProjectileComponent]);
  }

  clearScratch(): void {
    this.propsScratch.length = 0;
    this.enemiesScratch.length = 0;
    this.playersScratch.length = 0;
  }

  reset(): void {
    this.clearScratch();
    this.fallbackLastPointerX = null;
    this.fallbackLastPointerY = null;
    this.fallbackHasPointerMoved = false;
    this.fallbackAimMode = "mouse";
    this.fallbackLastWeaponId = null;
    this.fallbackKickVelX = 0;
    this.fallbackKickVelY = 0;
  }

  override onUpdate(elapsedMs: number): void {
    if (this.state.isSimulationHalted) {
      return;
    }

    const suppressCombatActions = this.state.inputConsumedThisFrame;
    this.state.inputConsumedThisFrame = false;

    const dtSec = elapsedMs / 1000;
    const props = this.propsScratch;
    props.length = 0;
    for (const e of this.propQuery.entities) {
      if (e instanceof Actor && !e.isKilled) {
        props.push(e);
      }
    }

    const players = this.playersScratch;
    players.length = 0;
    for (const entity of this.query.entities) {
      if (isLiveActor(entity)) {
        players.push(entity);
      }
    }

    // Co-op proximity revive loop for any downed players
    if (this.state.playerCount === 2 && players.length > 1) {
      this.updateCoopRevives(players, dtSec);
    }

    for (const player of players) {
      const weapon = player.get(WeaponComponent);
      const health = player.get(HealthComponent);
      const playerComp = player.has(PlayerComponent) ? player.get(PlayerComponent) : undefined;
      const slot: PlayerSlot = playerComp?.slot ?? 0;
      const gamepadIndex = playerComp?.gamepadIndex;

      if (playerComp?.isDowned) {
        player.vel.setTo(0, 0);
        if (playerComp.currentGraphicName !== "downed") {
          playerComp.currentGraphicName = "downed";
          player.graphics.use("downed");
        }
        player.graphics.opacity = 1;
        continue;
      }
      if (health.isDead) {
        continue;
      }

      const snapshot =
        this.state.playerCount === 2 && playerComp && this.input.getChannelSnapshot
          ? this.input.getChannelSnapshot(playerComp.binding)
          : this.input.getSnapshot();

      // Sync weapon-matched player silhouette whenever active weapon changes
      if (playerComp) {
        if (playerComp.currentGraphicName !== weapon.weaponId) {
          playerComp.currentGraphicName = weapon.weaponId;
          player.graphics.use(weapon.weaponId);
        }
        playerComp.lastWeaponId = weapon.weaponId;
      } else if (this.fallbackLastWeaponId !== weapon.weaponId) {
        this.fallbackLastWeaponId = weapon.weaponId;
        player.graphics.use(weapon.weaponId);
      }

      health.tickTimers(dtSec);
      const reloadResult = weapon.tick(dtSec);
      if (reloadResult === "perfect") {
        this.triggerPerfectReloadEffects(player, slot, gamepadIndex);
      } else if (reloadResult === "complete") {
        this.audio.playReloadComplete();
      }

      // Decay weapon recoil kickback velocity
      const kickDecay = Math.exp(-14 * dtSec);
      let kickVelX = (playerComp ? playerComp.kickVelX : this.fallbackKickVelX) * kickDecay;
      let kickVelY = (playerComp ? playerComp.kickVelY : this.fallbackKickVelY) * kickDecay;
      if (kickVelX * kickVelX + kickVelY * kickVelY < 9) {
        kickVelX = 0;
        kickVelY = 0;
      }
      if (playerComp) {
        playerComp.kickVelX = kickVelX;
        playerComp.kickVelY = kickVelY;
      } else {
        this.fallbackKickVelX = kickVelX;
        this.fallbackKickVelY = kickVelY;
      }

      // Blink slightly while invulnerable (unless dashing, where ghosts show invuln)
      player.graphics.opacity =
        !weapon.isDashing && health.invulnerableTimerSec > 0
          ? Math.floor(health.invulnerableTimerSec * 20) % 2 === 0
            ? 0.45
            : 1
          : 1;

      // Stage-Dive / Dash trigger (LB / Shift)
      if (!suppressCombatActions && snapshot.justPressed.bumperLeft && weapon.canDash) {
        if (weapon.startDash(snapshot.moveX, snapshot.moveY)) {
          health.invulnerableTimerSec = Math.max(health.invulnerableTimerSec, DASH_INVULN_SEC);
          if (playerComp) {
            playerComp.kickVelX = 0;
            playerComp.kickVelY = 0;
          } else {
            this.fallbackKickVelX = 0;
            this.fallbackKickVelY = 0;
          }
          kickVelX = 0;
          kickVelY = 0;
          this.audio.playDash();
          this.input.rumble?.({
            durationMs: 65,
            weakMagnitude: 0.4,
            strongMagnitude: 0.2,
            gamepadIndex,
          });
          if (this.audio.isOnBeat()) {
            this.state.addIntensity(BEAT_INTENSITY_BONUS);
          }
        }
      }

      // Movement (Left stick or WASD + weapon kickback, overridden by Dash velocity while dashing)
      if (weapon.isDashing) {
        player.vel.setTo(weapon.dashDirX * DASH_SPEED, weapon.dashDirY * DASH_SPEED);
        weapon.dashAfterimageTimerSec -= dtSec;
        if (weapon.dashAfterimageTimerSec <= 0) {
          weapon.dashAfterimageTimerSec = 0.032;
          if (this.pools) {
            this.pools.spawnDashGhost(player.pos.x, player.pos.y, player.rotation, slot);
          } else {
            this.scene.add(
              createDashGhostEntity(player.pos.x, player.pos.y, player.rotation, slot),
            );
          }
        }
        // Shockwave Dash Encore Perk: damage & knockback nearby foes while dashing
        if (this.state.hasPerk("shockwave_dash", slot)) {
          this.applyShockwaveDashDamage(player, weapon, health, props, players, slot);
        }
      } else {
        let vx = snapshot.moveX;
        let vy = snapshot.moveY;
        const mag = Math.hypot(vx, vy);
        if (mag > 1) {
          vx /= mag;
          vy /= mag;
        }
        player.vel.setTo(vx * PLAYER_SPEED + kickVelX, vy * PLAYER_SPEED + kickVelY);
      }

      // Clamp to arena bounds & push out of solid amp pillars
      resolveActorAgainstPillars(player, PLAYER_RADIUS, props);

      // Aiming: Right Stick takes priority when pushed; preserve last gamepad aim when released
      // until the mouse pointer actually moves (mouse aiming only for keyboard-mouse or 1P hybrid).
      const canUseMouseAim =
        this.state.playerCount === 1 || !playerComp || playerComp.binding.kind === "keyboard-mouse";
      const engine = this.scene.engine as Engine | undefined;
      const pointerPos =
        canUseMouseAim && engine ? engine.input.pointers.primary.lastWorldPos : null;
      const lastPointerX = playerComp ? playerComp.lastPointerX : this.fallbackLastPointerX;
      const lastPointerY = playerComp ? playerComp.lastPointerY : this.fallbackLastPointerY;
      const pointerChanged =
        pointerPos !== null &&
        lastPointerX !== null &&
        lastPointerY !== null &&
        Math.hypot(pointerPos.x - lastPointerX, pointerPos.y - lastPointerY) > 1;

      if (pointerPos !== null) {
        if (pointerChanged) {
          if (playerComp) {
            playerComp.hasPointerMoved = true;
            playerComp.aimMode = "mouse";
          } else {
            this.fallbackHasPointerMoved = true;
            this.fallbackAimMode = "mouse";
          }
        }
        if (playerComp) {
          playerComp.lastPointerX = pointerPos.x;
          playerComp.lastPointerY = pointerPos.y;
        } else {
          this.fallbackLastPointerX = pointerPos.x;
          this.fallbackLastPointerY = pointerPos.y;
        }
      }

      const gamepadAim = stepGamepadAimAngle(
        weapon.aimAngle,
        snapshot.aimX,
        snapshot.aimY,
        dtSec,
        this.gamepadAimScratch,
      );
      if (gamepadAim.active) {
        if (playerComp) {
          playerComp.aimMode = "gamepad";
        } else {
          this.fallbackAimMode = "gamepad";
        }
        weapon.aimAngle = gamepadAim.angle;
      } else {
        const aimMode = playerComp ? playerComp.aimMode : this.fallbackAimMode;
        const hasPointerMoved = playerComp
          ? playerComp.hasPointerMoved
          : this.fallbackHasPointerMoved;
        if (
          pointerPos !== null &&
          aimMode === "mouse" &&
          (!snapshot.gamepadConnected || hasPointerMoved)
        ) {
          const dx = pointerPos.x - player.pos.x;
          const dy = pointerPos.y - player.pos.y;
          if (Math.hypot(dx, dy) > 4) {
            weapon.aimAngle = Math.atan2(dy, dx);
          }
        }
      }

      const activeAimMode = playerComp ? playerComp.aimMode : this.fallbackAimMode;
      const activeHasPointerMoved = playerComp
        ? playerComp.hasPointerMoved
        : this.fallbackHasPointerMoved;
      if (
        pointerPos !== null &&
        activeAimMode === "mouse" &&
        (!snapshot.gamepadConnected || activeHasPointerMoved)
      ) {
        weapon.aimTargetX = Math.max(0, Math.min(ARENA_WIDTH, pointerPos.x));
        weapon.aimTargetY = Math.max(0, Math.min(ARENA_HEIGHT, pointerPos.y));
      } else {
        const projectedX = player.pos.x + Math.cos(weapon.aimAngle) * GAMEPAD_RETICLE_DISTANCE;
        const projectedY = player.pos.y + Math.sin(weapon.aimAngle) * GAMEPAD_RETICLE_DISTANCE;
        weapon.aimTargetX = Math.max(
          ARENA_MARGIN,
          Math.min(ARENA_WIDTH - ARENA_MARGIN, projectedX),
        );
        weapon.aimTargetY = Math.max(
          ARENA_MARGIN,
          Math.min(ARENA_HEIGHT - ARENA_MARGIN, projectedY),
        );
      }

      player.rotation = weapon.aimAngle;

      if (suppressCombatActions) {
        continue;
      }

      // Fast Weapon Switching: Y / Q cycles forward, D-Pad / 1-4 gives instant directional switching
      if (weapon.unlockedWeapons.length > 1) {
        const prevWeaponId = weapon.weaponId;
        if (snapshot.justPressed.actionTertiary || snapshot.justPressed.dpadRight) {
          weapon.cycleWeapon(1);
        } else if (snapshot.justPressed.dpadLeft) {
          weapon.cycleWeapon(-1);
        } else if (snapshot.justPressed.dpadUp) {
          weapon.selectPreferredWeapon(HEAVY_WEAPON_ORDER);
        } else if (snapshot.justPressed.dpadDown) {
          weapon.selectPreferredWeapon(CLOSE_WEAPON_ORDER);
        }

        if (weapon.weaponId !== prevWeaponId) {
          if (playerComp) {
            if (playerComp.currentGraphicName !== weapon.weaponId) {
              playerComp.currentGraphicName = weapon.weaponId;
              player.graphics.use(weapon.weaponId);
            }
            playerComp.lastWeaponId = weapon.weaponId;
          } else {
            player.graphics.use(weapon.weaponId);
            this.fallbackLastWeaponId = weapon.weaponId;
          }
          this.audio.playReloadStart();
          this.scene.add(
            createWeaponFloatingTextEntity(
              player.pos.x,
              player.pos.y - 26,
              weapon.weaponId,
              weapon.stats.name,
              weapon.stats.colorHex,
              17,
              0.75,
            ),
          );
        }
      }

      // Active Reload (dedicated reload button X / R only — firing never jams an active reload)
      if (snapshot.justPressed.actionSecondary) {
        if (weapon.isReloading) {
          this.handleActiveReloadAttempt(player, weapon, slot, gamepadIndex);
        } else if (weapon.startReload()) {
          this.audio.playReloadStart();
        }
      }

      // Amp Shockwave Ultimate (RB / F / A when this player's Amp charge is full)
      if (
        (snapshot.justPressed.bumperRight || snapshot.justPressed.actionPrimary) &&
        this.state.isAmpBlastReadyFor(slot)
      ) {
        this.triggerAmpShockwave(player, health, props, players, slot, gamepadIndex);
      }

      // Firing Weapon (semi-auto on justPressed, or full-auto on held for auto weapons)
      const wantsFire = weapon.stats.autoFire
        ? snapshot.held.triggerRight
        : snapshot.justPressed.triggerRight;

      if (wantsFire) {
        if (weapon.canFire()) {
          this.fireCurrentWeapon(player, weapon, props, playerComp, slot, gamepadIndex);
        } else if (!weapon.isReloading && weapon.currentAmmo <= 0) {
          if (weapon.startReload()) {
            this.audio.playReloadStart();
          }
        }
      }

      // Throw Grenade (Left trigger / Right click / E)
      if (snapshot.justPressed.triggerLeft && weapon.consumeGrenade()) {
        const startX = player.pos.x + Math.cos(weapon.aimAngle) * (PLAYER_RADIUS + 8);
        const startY = player.pos.y + Math.sin(weapon.aimAngle) * (PLAYER_RADIUS + 8);
        const radiusMult = this.state.hasPerk("mega_blast", slot) ? 1.35 : 1;
        this.scene.add(
          createGrenadeEntity(startX, startY, weapon.aimAngle, {
            explosionRadius: Math.round(GRENADE_RADIUS * radiusMult),
            ownerSlot: slot,
          }),
        );
        this.audio.playGrenadeThrow();
        this.state.addIntensity(0.12);
      }
    }
  }

  private updateCoopRevives(players: readonly Actor[], dtSec: number): void {
    const reviveRadiusSq = COOP_REVIVE_RADIUS * COOP_REVIVE_RADIUS;
    for (const downed of players) {
      if (!downed.has(PlayerComponent)) continue;
      const downedComp = downed.get(PlayerComponent);
      if (!downedComp.isDowned) continue;

      let teammateInRange = false;
      for (const mate of players) {
        if (mate === downed || !isPlayerAlive(mate)) continue;
        const dx = mate.pos.x - downed.pos.x;
        const dy = mate.pos.y - downed.pos.y;
        if (dx * dx + dy * dy <= reviveRadiusSq) {
          teammateInRange = true;
          break;
        }
      }

      if (teammateInRange) {
        downedComp.reviveProgressSec += dtSec;
        if (downedComp.reviveProgressSec >= COOP_REVIVE_DURATION_SEC) {
          const downedHealth = downed.get(HealthComponent);
          const downedWeapon = downed.get(WeaponComponent);
          downedComp.lifeState = "alive";
          downedComp.reviveProgressSec = 0;
          clearPlayerTransientCombatState(downed);
          downedHealth.hp = Math.max(1, Math.round(downedHealth.maxHp * COOP_REVIVE_HP_RATIO));
          downedHealth.invulnerableTimerSec = COOP_REVIVE_INVULN_SEC;
          if (downedComp.currentGraphicName !== downedWeapon.weaponId) {
            downedComp.currentGraphicName = downedWeapon.weaponId;
            downed.graphics.use(downedWeapon.weaponId);
          }
          downedComp.lastWeaponId = downedWeapon.weaponId;
          this.audio.playReloadPerfect();
          this.spawnRing(downed.pos.x, downed.pos.y, 76, "#4ade80", 0.32, 4);
          this.spawnText(
            downed.pos.x,
            downed.pos.y - 34,
            `${downedComp.label} REVIVED!`,
            "#4ade80",
            20,
            1.1,
          );
          this.input.rumble?.({
            durationMs: 140,
            weakMagnitude: 0.6,
            strongMagnitude: 0.4,
            gamepadIndex: downedComp.gamepadIndex,
          });
        }
      } else if (downedComp.reviveProgressSec > 0) {
        downedComp.reviveProgressSec = Math.max(0, downedComp.reviveProgressSec - dtSec * 0.5);
      }
    }
  }

  private spawnText(
    x: number,
    y: number,
    text: string,
    colorHex: string,
    size: number,
    lifetimeSec: number,
  ): void {
    if (this.pools) {
      this.pools.spawnFloatingText(x, y, text, colorHex, size, lifetimeSec);
    } else {
      this.scene.add(createFloatingTextEntity(x, y, text, colorHex, size, lifetimeSec));
    }
  }

  private spawnRing(
    x: number,
    y: number,
    maxRadius: number,
    colorHex: string,
    lifetimeSec: number,
    lineWidth: number,
  ): void {
    if (this.pools) {
      this.pools.spawnShockwaveRing(x, y, maxRadius, colorHex, lifetimeSec, lineWidth);
    } else {
      this.scene.add(createShockwaveRingEntity(x, y, maxRadius, colorHex, lifetimeSec, lineWidth));
    }
  }

  private triggerPerfectReloadEffects(
    player: Actor,
    slot: PlayerSlot,
    gamepadIndex?: number,
  ): void {
    this.state.perfectReloads += 1;
    this.audio.playReloadPerfect();
    this.state.addIntensity(0.2);
    this.state.addOverdriveCharge(0.15, slot);
    this.input.rumble?.({
      durationMs: 90,
      weakMagnitude: 0.65,
      strongMagnitude: 0.35,
      gamepadIndex,
    });
    this.spawnRing(player.pos.x, player.pos.y, 68, "#fde047", 0.24, 3);
    this.spawnText(player.pos.x, player.pos.y - 28, "POWER CHORD RELOAD!", "#fde047", 19, 0.95);
  }

  private handleActiveReloadAttempt(
    player: Actor,
    weapon: WeaponComponent,
    slot: PlayerSlot,
    gamepadIndex?: number,
  ): void {
    const result = weapon.attemptActiveReload();
    if (result === "perfect") {
      this.triggerPerfectReloadEffects(player, slot, gamepadIndex);
    } else if (result === "jam") {
      this.audio.playReloadJam();
      this.spawnText(player.pos.x, player.pos.y - 26, "JAMMED!", "#ef4444", 16, 0.6);
    }
  }

  private fireCurrentWeapon(
    player: Actor,
    weapon: WeaponComponent,
    props: readonly Actor[],
    playerComp: PlayerComponent | undefined,
    slot: PlayerSlot,
    gamepadIndex?: number,
  ): void {
    const stats = weapon.stats;
    const isOverdrive = this.state.isOverdrive;
    const onBeat = this.audio.isOnBeat();
    const amped = weapon.consumeShot(isOverdrive);
    const beatResult = this.state.registerBeatShot(onBeat, slot);

    const muzzleX = player.pos.x + Math.cos(weapon.aimAngle) * (PLAYER_RADIUS + 11);
    const muzzleY = player.pos.y + Math.sin(weapon.aimAngle) * (PLAYER_RADIUS + 11);

    let damage = stats.damage;
    if (amped) damage *= AMPED_DAMAGE_MULT;
    if (isOverdrive) damage *= OVERDRIVE_DAMAGE_MULT;
    if (onBeat) damage *= BEAT_DAMAGE_MULT;
    const finalDamage = Math.round(damage);

    const pierce = stats.pierce + (amped ? 1 : 0) + (isOverdrive ? 1 : 0);
    const ricochets = this.state.hasPerk("ricochet_rounds", slot) ? 1 : 0;
    const bypassShield = stats.id === "railgun" || amped;

    let primaryShotAngle = weapon.aimAngle;
    for (let i = 0; i < stats.pellets; i += 1) {
      let shotAngle: number;
      if (stats.pellets > 1) {
        const fanSpread = stats.baseSpreadRad + weapon.recoil * stats.maxRecoilSpreadRad;
        const fanOffset =
          ((i / (stats.pellets - 1)) * 2 - 1) * fanSpread +
          (Math.random() * 2 - 1) * (0.05 * weapon.recoilMultiplier);
        shotAngle = weapon.aimAngle + fanOffset;
      } else {
        shotAngle = weapon.computeShotAngle();
        primaryShotAngle = shotAngle;
      }

      const bulletOpts = {
        x: muzzleX,
        y: muzzleY,
        angle: shotAngle,
        speed: stats.bulletSpeed,
        damage: finalDamage,
        faction: "player" as const,
        ownerSlot: slot,
        isRailgun: stats.id === "railgun",
        pierce,
        ricochets,
        knockback: stats.knockback,
        amped,
        onBeat,
        bypassShield,
      };
      if (this.pools) {
        this.pools.spawnBullet(bulletOpts);
      } else {
        this.scene.add(createBulletEntity(bulletOpts));
      }
    }

    // Glowing laser beam trail for Railgun shots
    if (stats.id === "railgun") {
      const end = traceBeamEndpoint(muzzleX, muzzleY, primaryShotAngle, props);
      if (this.pools) {
        this.pools.spawnBeamTrail(
          muzzleX,
          muzzleY,
          end.x,
          end.y,
          amped ? "#fde047" : "#f43f5e",
          amped ? 10 : 8,
          0.14,
        );
      } else {
        this.scene.add(
          createBeamTrailEntity(
            muzzleX,
            muzzleY,
            end.x,
            end.y,
            amped ? "#fde047" : "#f43f5e",
            amped ? 10 : 8,
            0.14,
          ),
        );
      }
    }

    // Subtle backward recoil kickback (strongest on Sawed-Off Shotgun)
    const kickSpeed =
      stats.id === "shotgun"
        ? SHOTGUN_KICKBACK_SPEED
        : stats.id === "railgun"
          ? 85
          : stats.id === "smg"
            ? 16
            : 28;
    const kickDx = Math.cos(weapon.aimAngle) * kickSpeed;
    const kickDy = Math.sin(weapon.aimAngle) * kickSpeed;
    if (playerComp) {
      playerComp.kickVelX -= kickDx;
      playerComp.kickVelY -= kickDy;
    } else {
      this.fallbackKickVelX -= kickDx;
      this.fallbackKickVelY -= kickDy;
    }

    const flashColor = amped ? "#fb7185" : onBeat ? "#fde047" : stats.colorHex;
    const flashScale = stats.id === "shotgun" ? 1.35 : stats.id === "railgun" ? 1.45 : 1;
    if (this.pools) {
      this.pools.spawnMuzzleFlash(
        muzzleX,
        muzzleY,
        weapon.aimAngle,
        flashColor,
        flashScale,
        stats.id === "shotgun",
      );
      this.pools.spawnShellCasing(player.pos.x, player.pos.y, weapon.aimAngle);
    } else {
      this.scene.add(
        createMuzzleFlashEntity(
          muzzleX,
          muzzleY,
          weapon.aimAngle,
          flashColor,
          flashScale,
          stats.id === "shotgun",
        ),
      );
    }

    // Beat-sync payoff: gold sparks + harmonic chime + milestone callout
    if (onBeat) {
      this.audio.playBeatHit(beatResult.beatStreak);
      if (this.pools) {
        for (let i = 0; i < 4; i += 1) {
          this.pools.spawnHitParticle({
            x: muzzleX,
            y: muzzleY,
            directionAngle: weapon.aimAngle + (i - 1.5) * 0.35,
            colorHex: "#fde047",
            speed: 220,
            radius: 3.2,
            lifetimeSec: 0.22,
          });
        }
      }
      if (beatResult.milestoneReached) {
        this.spawnText(
          player.pos.x,
          player.pos.y - 40,
          `BEAT x${String(beatResult.beatStreak)}!`,
          "#fde047",
          19,
          0.85,
        );
      }
    }

    this.scene.camera.shake(stats.shakeIntensity, stats.shakeIntensity, stats.shakeDurationMs);

    if (stats.id === "shotgun") {
      this.audio.playShotgunBlast(amped);
      this.input.rumble?.({
        durationMs: 85,
        weakMagnitude: 0.55,
        strongMagnitude: 0.45,
        gamepadIndex,
      });
    } else if (stats.id === "smg") {
      this.audio.playSmgShot(amped);
      this.input.rumble?.({
        durationMs: 28,
        weakMagnitude: 0.22,
        strongMagnitude: 0.1,
        gamepadIndex,
      });
    } else if (stats.id === "assault_rifle") {
      this.audio.playAssaultRifleShot(amped);
      this.input.rumble?.({
        durationMs: 38,
        weakMagnitude: 0.28,
        strongMagnitude: 0.16,
        gamepadIndex,
      });
    } else if (stats.id === "railgun") {
      this.audio.playRailgunBlast();
      this.input.rumble?.({
        durationMs: 110,
        weakMagnitude: 0.7,
        strongMagnitude: 0.55,
        gamepadIndex,
      });
    } else {
      this.audio.playPistolShot(amped);
      this.input.rumble?.({
        durationMs: 42,
        weakMagnitude: 0.3,
        strongMagnitude: 0.15,
        gamepadIndex,
      });
    }

    this.state.addIntensity(0.065 + (onBeat ? BEAT_INTENSITY_BONUS : 0));

    // Auto-start reload when emptying the magazine so active reload bar pops immediately!
    if (weapon.currentAmmo === 0) {
      weapon.startReload();
    }
  }

  private collectLiveEnemies(): Actor[] {
    const enemies = this.enemiesScratch;
    enemies.length = 0;
    for (const entity of this.enemyQuery.entities) {
      if (isLiveActor(entity)) {
        enemies.push(entity);
      }
    }
    return enemies;
  }

  private applyShockwaveDashDamage(
    player: Actor,
    weapon: WeaponComponent,
    playerHealth: HealthComponent,
    props: readonly Actor[],
    players: readonly Actor[],
    slot: PlayerSlot,
  ): void {
    const enemies = this.collectLiveEnemies();
    for (const enemy of enemies) {
      if (!isLiveActor(enemy)) continue;
      const enemyComp = enemy.get(EnemyComponent);
      if (weapon.dashDamageHitIds.has(enemyComp.instanceId)) continue;

      const enemyHealth = enemy.get(HealthComponent);
      const dx = enemy.pos.x - player.pos.x;
      const dy = enemy.pos.y - player.pos.y;
      const maxDist = DASH_SHOCKWAVE_RADIUS + enemyComp.radius;
      if (dx * dx + dy * dy <= maxDist * maxDist) {
        if (enemyHealth.applyDamage(DASH_SHOCKWAVE_DAMAGE)) {
          weapon.dashDamageHitIds.add(enemyComp.instanceId);
          const pushAngle = Math.atan2(dy, dx);
          enemyComp.applyKnockback(pushAngle, 340);
          this.audio.playEnemyHit();
          if (enemyHealth.isDead) {
            resolveEnemyDeath({
              scene: this.scene,
              state: this.state,
              audio: this.audio,
              input: this.input,
              pools: this.pools,
              enemy,
              enemyComp,
              enemies,
              props,
              player,
              playerHealth,
              players,
              killerSlot: slot,
              scoreColorHex: "#4ade80",
              scoreSize: 16,
            });
          }
        }
      }
    }
  }

  private triggerAmpShockwave(
    player: Actor,
    playerHealth: HealthComponent,
    props: readonly Actor[],
    players: readonly Actor[],
    slot: PlayerSlot,
    gamepadIndex?: number,
  ): void {
    if (!this.state.consumeAmpBlast(slot)) {
      return;
    }

    const radius = this.state.hasPerk("amp_surge", slot)
      ? Math.round(AMP_SHOCKWAVE_RADIUS * 1.32)
      : AMP_SHOCKWAVE_RADIUS;
    const radiusSq = radius * radius;

    // 1. Vaporize all enemy bullets in radius
    for (const entity of this.projectileQuery.entities) {
      if (!isLiveActor(entity)) continue;
      const proj = entity.get(ProjectileComponent);
      if (proj.faction === "enemy") {
        const dx = entity.pos.x - player.pos.x;
        const dy = entity.pos.y - player.pos.y;
        if (dx * dx + dy * dy <= radiusSq) {
          releaseEntity(entity);
        }
      }
    }

    // 2. Blast & knock back all enemies in radius
    const enemies = this.collectLiveEnemies();
    let kills = 0;
    for (const enemy of enemies) {
      if (!isLiveActor(enemy)) continue;
      const enemyComp = enemy.get(EnemyComponent);
      const enemyHealth = enemy.get(HealthComponent);
      const dx = enemy.pos.x - player.pos.x;
      const dy = enemy.pos.y - player.pos.y;
      const maxDist = radius + enemyComp.radius;
      if (dx * dx + dy * dy <= maxDist * maxDist) {
        const pushAngle = Math.atan2(dy, dx);
        enemyComp.applyKnockback(pushAngle, AMP_SHOCKWAVE_KNOCKBACK);
        if (enemyHealth.applyDamage(AMP_SHOCKWAVE_DAMAGE)) {
          if (this.pools) {
            for (let i = 0; i < 6; i += 1) {
              this.pools.spawnHitParticle({
                x: enemy.pos.x,
                y: enemy.pos.y,
                directionAngle: pushAngle,
                colorHex: "#a855f7",
                speed: 350,
                radius: 4.5,
                lifetimeSec: 0.35,
              });
            }
          }
          if (enemyHealth.isDead) {
            kills += 1;
            resolveEnemyDeath({
              scene: this.scene,
              state: this.state,
              audio: this.audio,
              input: this.input,
              pools: this.pools,
              enemy,
              enemyComp,
              enemies,
              props,
              player,
              playerHealth,
              players,
              killerSlot: slot,
              grantOverdriveCharge: false,
              scoreColorHex: "#c084fc",
              scoreSize: 17,
            });
          }
        }
      }
    }

    this.spawnRing(player.pos.x, player.pos.y, radius, "#c084fc", 0.35, 6);
    this.spawnRing(player.pos.x, player.pos.y, radius * 0.72, "#fde047", 0.28, 3);
    this.spawnText(
      player.pos.x,
      player.pos.y - 34,
      kills >= 2 ? `AMP BLAST x${String(kills)}!` : "AMP SHOCKWAVE!",
      "#e879f9",
      24,
      1.0,
    );
    this.scene.camera.shake(13, 13, 240);
    this.audio.playAmpShockwave();
    this.input.rumble?.({
      durationMs: 220,
      weakMagnitude: 0.9,
      strongMagnitude: 0.85,
      gamepadIndex,
    });
    this.state.addIntensity(0.35);
    if (kills >= 2) {
      this.state.triggerHitstop(HITSTOP_BIG_KILL_SEC);
    }
  }
}
