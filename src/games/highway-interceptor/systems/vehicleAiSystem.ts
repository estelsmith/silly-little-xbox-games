import { System, SystemType, type Actor, type Query, type World } from "excalibur";
import type { InputReader } from "../../../shared/input.ts";
import type { HighwayAudioEngine } from "../audio/highwayAudio.ts";
import { isLiveActor, releaseEntity } from "../../../shared/poolable.ts";
import { VehicleComponent } from "../components/vehicleComponent.ts";
import {
  CRUISE_SPEED_MPH,
  ENEMY_SHOT_DAMAGE,
  ENEMY_SHOT_LIFETIME_SEC,
  ENEMY_SHOT_SPEED,
  ENEMY_SPECS,
  GADGET_TAKEDOWN_BONUS,
  GUARDRAIL_LEFT_X,
  GUARDRAIL_RIGHT_X,
  HIGHWAY_HEIGHT,
  RAM_OFFROAD_BONUS,
  ROAD_LEFT_X,
  ROAD_RIGHT_X,
  SKID_MARK_INTERVAL_SEC,
  SPEED_MPH_TO_PX_PER_SEC,
  VAN_CRUISE_SPEED_MPH,
  VAN_LIFETIME_SEC,
  getLaneCenter,
} from "../config.ts";
import { getWeaponsVanGraphic } from "../entities/vehicleGraphics.ts";
import type { HighwayEntityPools } from "../scene/entityPools.ts";
import type { HighwayMatchState } from "../state/matchState.ts";
import { triggerEnemyTakedown } from "./combatEffects.ts";

export class VehicleAiSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly vehicleQuery: Query<typeof VehicleComponent>;
  private readonly vehicles: Actor[] = [];

  constructor(
    world: World,
    private readonly state: HighwayMatchState,
    private readonly audio: HighwayAudioEngine,
    private readonly pools: HighwayEntityPools,
    private readonly input?: InputReader,
  ) {
    super();
    this.vehicleQuery = world.query([VehicleComponent]);
  }

  clearScratch(): void {
    this.vehicles.length = 0;
  }

  override onUpdate(elapsedMs: number): void {
    if (!this.state.shouldUpdateSim()) {
      return;
    }
    const dtSec = Math.min(0.05, Math.max(0, elapsedMs / 1000));

    let playerActor: Actor | null = null;
    this.vehicles.length = 0;
    for (const entity of this.vehicleQuery.entities) {
      if (!isLiveActor(entity)) continue;
      const v = entity.get(VehicleComponent);
      if (v.kind === "player") {
        playerActor = entity;
      } else {
        this.vehicles.push(entity);
      }
    }

    for (const actor of this.vehicles) {
      if (!isLiveActor(actor)) continue;
      const v = actor.get(VehicleComponent);
      v.ageSec += dtSec;
      if (v.ramCooldownSec > 0) {
        v.ramCooldownSec = Math.max(0, v.ramCooldownSec - dtSec);
      }
      if (v.wasRammedTimerSec > 0) {
        v.wasRammedTimerSec = Math.max(0, v.wasRammedTimerSec - dtSec);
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
        this.updateCivilian(actor, v, this.vehicles, dtSec);
        continue;
      }

      if (v.kind === "enemy") {
        this.updateEnemy(actor, v, playerActor, this.vehicles, dtSec);
      }
    }
  }

  private updateWeaponsVan(actor: Actor, v: VehicleComponent, dtSec: number): void {
    // Keep van safely inside its assigned lane
    const laneX = getLaneCenter(v.laneIndex);
    actor.pos.x += (laneX - actor.pos.x) * Math.min(1, dtSec * 4);

    // Never time out mid-dock; only swap graphic once when transitioning to leaving
    if (!v.vanLeaving && (v.vanDocked || (!this.state.isDocking && v.ageSec >= VAN_LIFETIME_SEC))) {
      v.vanLeaving = true;
      const closedGraphic = getWeaponsVanGraphic(false);
      if (actor.graphics.current !== closedGraphic) {
        actor.graphics.use(closedGraphic);
      }
    }

    const wasOnHighway = actor.pos.y >= 140;
    if (v.vanLeaving) {
      // Pull smoothly forward off the top of the highway once docked or timed out
      v.speedMph = this.state.speedMph + 62;
    } else if (this.state.isDocking) {
      v.speedMph = this.state.speedMph;
    } else if (!wasOnHighway) {
      // Roll visibly onto the upper highway even if the player is currently braking
      v.speedMph = Math.min(VAN_CRUISE_SPEED_MPH, Math.max(36, this.state.speedMph - 24));
    } else if (actor.pos.y <= 140 && this.state.speedMph < VAN_CRUISE_SPEED_MPH) {
      // Match player speed at the upper highway cruise anchor so braking below 94 MPH never oscillates
      v.speedMph = this.state.speedMph;
    } else {
      // Cruise at a steady, independent highway speed so accelerating (RT) catches the ramp
      // and braking (LT) lets the truck pull back ahead for alignment
      v.speedMph = VAN_CRUISE_SPEED_MPH;
    }

    const relVy = (this.state.speedMph - v.speedMph) * SPEED_MPH_TO_PX_PER_SEC;
    actor.pos.y += relVy * dtSec;

    if (!v.vanLeaving && !this.state.isDocking) {
      if (wasOnHighway && actor.pos.y < 140) {
        actor.pos.y = 140;
        v.speedMph = this.state.speedMph;
      } else if (!wasOnHighway && actor.pos.y > 140 && this.state.speedMph < VAN_CRUISE_SPEED_MPH) {
        actor.pos.y = 140;
        v.speedMph = this.state.speedMph;
      }
    }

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

    const laneX = getLaneCenter(v.laneIndex);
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
    allVehicles: readonly Actor[],
    dtSec: number,
  ): void {
    if (v.isSpinningOut) {
      v.spinTimerSec -= dtSec;
      actor.pos.x += v.spinDir * 330 * dtSec;
      actor.pos.y += this.state.speedMph * 0.45 * SPEED_MPH_TO_PX_PER_SEC * dtSec;
      actor.rotation += v.spinDir * 11.5 * dtSec;
      v.skidAccumSec += dtSec;
      if (v.skidAccumSec >= SKID_MARK_INTERVAL_SEC) {
        v.skidAccumSec = 0;
        this.pools.particles.spawnSkidMark(actor.pos.x, actor.pos.y, 18);
      }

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
    const halfWidth = v.width * 0.5;
    const minAsphaltX = ROAD_LEFT_X + halfWidth + 4;
    const maxAsphaltX = ROAD_RIGHT_X - halfWidth - 4;
    v.aiTimerSec += dtSec;

    if (playerActor && !this.state.isDocking) {
      // Clamp chase target onto the asphalt so enemies never self-destruct when the player hugs a guardrail
      const chaseTargetX = Math.max(minAsphaltX, Math.min(maxAsphaltX, playerActor.pos.x));
      const dx = chaseTargetX - actor.pos.x;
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
        // Road Lord: weaves across lanes ahead and fires rear warning bolts
        const patrolX = (ROAD_LEFT_X + ROAD_RIGHT_X) / 2 + Math.sin(v.aiTimerSec * 1.35) * 220;
        const patrolDx = patrolX - actor.pos.x;
        targetLatVel = Math.sign(patrolDx) * Math.min(spec.steerSpeed, Math.abs(patrolDx) * 1.8);

        v.fireCooldownSec -= dtSec;
        if (v.fireCooldownSec <= 0 && actor.pos.y > 70 && actor.pos.y < 380) {
          v.fireCooldownSec = 2.1;
          const shotVy =
            ENEMY_SHOT_SPEED + Math.max(0, (this.state.speedMph - CRUISE_SPEED_MPH) * 1.4);
          this.pools.spawnProjectile({
            x: actor.pos.x,
            y: actor.pos.y + 58,
            vx: 0,
            vy: shotVy,
            kind: "enemy_shot",
            faction: "enemy",
            damage: ENEMY_SHOT_DAMAGE,
            radius: 9,
            lifetimeSec: ENEMY_SHOT_LIFETIME_SEC,
          });
          this.audio.playEnemyShot();
        }
      }

      // Lightweight lateral separation so pursuers don't stack on top of each other or clip through traffic/Weapons Van
      for (const other of allVehicles) {
        if (other === actor || !isLiveActor(other)) continue;
        const otherV = other.get(VehicleComponent);
        if (otherV.isSpinningOut) continue;
        const verticalBand = (v.height + otherV.height) * 0.62;
        if (Math.abs(other.pos.y - actor.pos.y) >= verticalBand) continue;
        const minSepX = (v.width + otherV.width) * 0.5 + 10;
        const sepDx = actor.pos.x - other.pos.x;
        const absSepDx = Math.abs(sepDx);
        if (absSepDx < minSepX) {
          const awaySign = sepDx !== 0 ? Math.sign(sepDx) : actor.id > other.id ? 1 : -1;
          const strength = otherV.kind === "weapons_van" ? 320 : 190;
          targetLatVel += awaySign * strength * ((minSepX - absSepDx) / minSepX);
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

    // Only credit an off-road RAMMED! spin-out when shoved off the asphalt by the player
    if (v.wasRammedTimerSec > 0) {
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
    } else if (actor.pos.x < minAsphaltX) {
      actor.pos.x = minAsphaltX;
      if (v.lateralVel < 0) v.lateralVel = 0;
    } else if (actor.pos.x > maxAsphaltX) {
      actor.pos.x = maxAsphaltX;
      if (v.lateralVel > 0) v.lateralVel = 0;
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
    const tag =
      v.spinReason === "ram"
        ? "RAMMED!"
        : v.spinReason === "oil"
          ? "OIL SPIN!"
          : v.spinReason === "smoke"
            ? "SMOKE OUT!"
            : "";

    triggerEnemyTakedown({
      enemyActor: actor,
      basePoints: Math.max(v.scoreValue, bonus),
      tag,
      ringRadius: 72,
      shakeMagnitude: 6,
      shakeDurationSec: 0.2,
      state: this.state,
      audio: this.audio,
      pools: this.pools,
      input: this.input,
    });
  }
}
