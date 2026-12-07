import { System, SystemType, type Actor, type Query, type World } from "excalibur";
import type { HighwayAudioEngine } from "../audio/highwayAudio.ts";
import { isLiveActor, releaseEntity } from "../components/poolableComponent.ts";
import { VehicleComponent } from "../components/vehicleComponent.ts";
import {
  ENEMY_SHOT_DAMAGE,
  ENEMY_SHOT_LIFETIME_SEC,
  ENEMY_SHOT_SPEED,
  ENEMY_SPECS,
  GADGET_TAKEDOWN_BONUS,
  GUARDRAIL_LEFT_X,
  GUARDRAIL_RIGHT_X,
  HIGHWAY_HEIGHT,
  LANE_CENTERS,
  RAM_OFFROAD_BONUS,
  ROAD_LEFT_X,
  ROAD_RIGHT_X,
  SPEED_MPH_TO_PX_PER_SEC,
  VAN_CRUISE_SPEED_MPH,
  VAN_LIFETIME_SEC,
} from "../config.ts";
import { getWeaponsVanGraphic } from "../entities/vehicleGraphics.ts";
import type { HighwayEntityPools } from "../scene/entityPools.ts";
import type { HighwayMatchState } from "../state/matchState.ts";

export class VehicleAiSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly vehicleQuery: Query<typeof VehicleComponent>;

  constructor(
    world: World,
    private readonly state: HighwayMatchState,
    private readonly audio: HighwayAudioEngine,
    private readonly pools: HighwayEntityPools,
  ) {
    super();
    this.vehicleQuery = world.query([VehicleComponent]);
  }

  override onUpdate(elapsedMs: number): void {
    if (!this.state.shouldUpdateSim()) {
      return;
    }
    const dtSec = Math.min(0.05, Math.max(0, elapsedMs / 1000));

    let playerActor: Actor | null = null;
    const vehicles: Actor[] = [];
    for (const entity of this.vehicleQuery.entities) {
      if (!isLiveActor(entity)) continue;
      const v = entity.get(VehicleComponent);
      if (v.kind === "player") {
        playerActor = entity;
      } else {
        vehicles.push(entity);
      }
    }

    for (const actor of vehicles) {
      if (!isLiveActor(actor)) continue;
      const v = actor.get(VehicleComponent);
      v.ageSec += dtSec;
      if (v.ramCooldownSec > 0) {
        v.ramCooldownSec = Math.max(0, v.ramCooldownSec - dtSec);
      }
      if (v.hitFlashSec > 0) {
        v.hitFlashSec = Math.max(0, v.hitFlashSec - dtSec);
        actor.graphics.opacity = v.hitFlashSec > 0 ? 0.65 : 1;
      }

      if (v.kind === "weapons_van") {
        this.updateWeaponsVan(actor, v, dtSec);
        continue;
      }

      if (v.kind === "civilian") {
        this.updateCivilian(actor, v, vehicles, dtSec);
        continue;
      }

      if (v.kind === "enemy") {
        this.updateEnemy(actor, v, playerActor, dtSec);
      }
    }
  }

  private updateWeaponsVan(actor: Actor, v: VehicleComponent, dtSec: number): void {
    // Keep van safely inside its assigned lane
    const laneX = LANE_CENTERS[v.laneIndex] ?? actor.pos.x;
    actor.pos.x += (laneX - actor.pos.x) * Math.min(1, dtSec * 4);

    if (v.vanDocked || v.ageSec >= VAN_LIFETIME_SEC) {
      v.vanLeaving = true;
      actor.graphics.use(getWeaponsVanGraphic(false));
    }

    if (v.vanLeaving) {
      // Pull smoothly forward off the top of the highway once docked or timed out
      v.speedMph = this.state.speedMph + 62;
    } else if (this.state.isDocking) {
      v.speedMph = this.state.speedMph;
    } else if (actor.pos.y < 140) {
      // Roll visibly onto the upper highway even if the player is currently braking
      v.speedMph = Math.min(VAN_CRUISE_SPEED_MPH, Math.max(36, this.state.speedMph - 24));
    } else {
      // Cruise at a steady, independent highway speed so accelerating (RT) catches the ramp
      // and braking (LT) lets the truck pull back ahead for alignment
      v.speedMph = VAN_CRUISE_SPEED_MPH;
    }

    const relVy = (this.state.speedMph - v.speedMph) * SPEED_MPH_TO_PX_PER_SEC;
    actor.pos.y += relVy * dtSec;

    if (actor.pos.y < -280 || actor.pos.y > HIGHWAY_HEIGHT + 280) {
      this.state.vanActive = false;
      releaseEntity(actor);
    }
  }

  private updateCivilian(
    actor: Actor,
    v: VehicleComponent,
    allVehicles: readonly Actor[],
    dtSec: number,
  ): void {
    if (v.isSpinningOut) {
      actor.pos.x += v.spinDir * 240 * dtSec;
      actor.pos.y += this.state.speedMph * 0.75 * SPEED_MPH_TO_PX_PER_SEC * dtSec;
      actor.rotation += v.spinDir * 8 * dtSec;
      v.spinTimerSec -= dtSec;
      if (v.spinTimerSec <= 0 || actor.pos.y > HIGHWAY_HEIGHT + 160) {
        releaseEntity(actor);
      }
      return;
    }

    // Gentle lane-keeping & spacing behind slower traffic in the same lane
    let effectiveSpeed = v.speedMph;
    for (const other of allVehicles) {
      if (other === actor || !isLiveActor(other)) continue;
      if (Math.abs(other.pos.x - actor.pos.x) < 42 && other.pos.y < actor.pos.y) {
        const gap = actor.pos.y - other.pos.y;
        if (gap < 150) {
          effectiveSpeed = Math.min(effectiveSpeed, other.get(VehicleComponent).speedMph);
        }
      }
    }

    const laneX = LANE_CENTERS[v.laneIndex] ?? v.targetLaneX;
    actor.pos.x += (laneX - actor.pos.x) * Math.min(1, dtSec * 3.5);
    const relVy = (this.state.speedMph - effectiveSpeed) * SPEED_MPH_TO_PX_PER_SEC;
    actor.pos.y += relVy * dtSec;

    if (actor.pos.y < -240 || actor.pos.y > HIGHWAY_HEIGHT + 220) {
      releaseEntity(actor);
    }
  }

  private updateEnemy(
    actor: Actor,
    v: VehicleComponent,
    playerActor: Actor | null,
    dtSec: number,
  ): void {
    if (v.isSpinningOut) {
      v.spinTimerSec -= dtSec;
      actor.pos.x += v.spinDir * 330 * dtSec;
      actor.pos.y += this.state.speedMph * 0.45 * SPEED_MPH_TO_PX_PER_SEC * dtSec;
      actor.rotation += v.spinDir * 11.5 * dtSec;
      this.pools.particles.spawnSkidMark(actor.pos.x, actor.pos.y, 18);

      const hitBoundary =
        actor.pos.x <= GUARDRAIL_LEFT_X - 8 ||
        actor.pos.x >= GUARDRAIL_RIGHT_X + 8 ||
        v.spinTimerSec <= 0;
      if (hitBoundary) {
        this.detonateSpinningEnemy(actor, v);
      }
      return;
    }

    const archetype = v.enemyArchetype ?? "switcher";
    const spec = ENEMY_SPECS[archetype];
    v.aiTimerSec += dtSec;

    if (playerActor && !this.state.isDocking) {
      const dx = playerActor.pos.x - actor.pos.x;
      const desiredY =
        archetype === "road_lord"
          ? 210
          : archetype === "enforcer"
            ? playerActor.pos.y - 75
            : playerActor.pos.y - 12;

      // Vertical pursuit speed matching with per-archetype top speed & acceleration caps so
      // the player's Interceptor can reliably slingshot ahead to deploy rear Smoke & Oil Slicks
      const dy = desiredY - actor.pos.y;
      const desiredSpeed = Math.max(52, Math.min(spec.maxSpeedMph, this.state.speedMph - dy * 0.2));
      const speedDiff = desiredSpeed - v.speedMph;
      const maxDelta = (speedDiff >= 0 ? spec.accelMphPerSec : spec.accelMphPerSec * 1.45) * dtSec;
      v.speedMph += Math.max(-maxDelta, Math.min(maxDelta, speedDiff));

      // Lateral pursuit behavior per archetype
      let targetLatVel: number;
      if (archetype === "switcher") {
        // Actively tries to pull alongside and ram the player laterally
        targetLatVel = Math.sign(dx) * Math.min(spec.steerSpeed, Math.abs(dx) * 2.2);
      } else if (archetype === "enforcer") {
        // Blocks the player's lane ahead with steady heavy drift
        targetLatVel = Math.sign(dx) * Math.min(spec.steerSpeed, Math.abs(dx) * 1.4);
      } else if (archetype === "tire_slasher") {
        // Lunges in sharp side-swipes every 1.4s when near player's Y band
        const lungeBoost = Math.abs(dy) < 95 && Math.sin(v.aiTimerSec * 4.4) > 0.35 ? 1.45 : 0.75;
        targetLatVel = Math.sign(dx) * Math.min(spec.steerSpeed * lungeBoost, Math.abs(dx) * 2.8);
      } else {
        // Road Lord: weaves across lanes ahead and fires rear warning bolts / oil
        const patrolX = (ROAD_LEFT_X + ROAD_RIGHT_X) / 2 + Math.sin(v.aiTimerSec * 1.35) * 220;
        const patrolDx = patrolX - actor.pos.x;
        targetLatVel = Math.sign(patrolDx) * Math.min(spec.steerSpeed, Math.abs(patrolDx) * 1.8);

        v.fireCooldownSec -= dtSec;
        if (v.fireCooldownSec <= 0 && actor.pos.y > 70 && actor.pos.y < 380) {
          v.fireCooldownSec = 2.1;
          this.pools.spawnProjectile({
            x: actor.pos.x,
            y: actor.pos.y + 58,
            vx: 0,
            vy: ENEMY_SHOT_SPEED,
            kind: "enemy_shot",
            faction: "enemy",
            damage: ENEMY_SHOT_DAMAGE,
            radius: 9,
            lifetimeSec: ENEMY_SHOT_LIFETIME_SEC,
          });
        }
      }

      v.lateralVel += (targetLatVel - v.lateralVel) * Math.min(1, dtSec * 4.2);
    } else {
      v.lateralVel *= Math.exp(-5 * dtSec);
    }

    actor.pos.x += v.lateralVel * dtSec;
    const relVy = (this.state.speedMph - v.speedMph) * SPEED_MPH_TO_PX_PER_SEC;
    actor.pos.y += relVy * dtSec;
    actor.rotation = Math.max(-0.24, Math.min(0.24, v.lateralVel / 1800));

    // If shoved far off the asphalt onto the coastal cliff/beach edge -> RAMMED OFF ROAD spin-out!
    if (actor.pos.x < ROAD_LEFT_X - 24) {
      v.startSpinOut(-1, "ram", 0.55);
      this.audio.playSpinOut();
      return;
    }
    if (actor.pos.x > ROAD_RIGHT_X + 24) {
      v.startSpinOut(1, "ram", 0.55);
      this.audio.playSpinOut();
      return;
    }

    if (actor.pos.y < -260 || actor.pos.y > HIGHWAY_HEIGHT + 260) {
      releaseEntity(actor);
    }
  }

  private detonateSpinningEnemy(actor: Actor, v: VehicleComponent): void {
    const bonus =
      v.spinReason === "ram"
        ? RAM_OFFROAD_BONUS
        : v.spinReason === "oil" || v.spinReason === "smoke"
          ? GADGET_TAKEDOWN_BONUS
          : v.scoreValue;
    const awarded = this.state.registerEnemyTakedown(Math.max(v.scoreValue, bonus));
    const callout =
      v.spinReason === "ram"
        ? `RAMMED! +${String(awarded)}`
        : v.spinReason === "oil"
          ? `OIL SPIN! +${String(awarded)}`
          : v.spinReason === "smoke"
            ? `SMOKE OUT! +${String(awarded)}`
            : `+${String(awarded)}`;

    this.pools.spawnShockwaveRing(actor.pos.x, actor.pos.y, 72, "#f97316", 0.34, 5);
    this.pools.spawnScorch(actor.pos.x, actor.pos.y, 34);
    this.pools.particles.spawnBurst(actor.pos.x, actor.pos.y, 16, "#f97316", 290, 5, 0.45);
    this.pools.particles.spawnBurst(actor.pos.x, actor.pos.y, 10, "#fde047", 220, 3.5, 0.32);
    this.pools.spawnFloatingText(actor.pos.x, actor.pos.y - 18, callout, "#fde047", 20, 1.0);
    this.state.triggerScreenShake(6, 0.2);
    this.audio.playExplosion();
    releaseEntity(actor);
  }
}
