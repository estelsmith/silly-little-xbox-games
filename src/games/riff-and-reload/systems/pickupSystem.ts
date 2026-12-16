import { Actor, System, SystemType, type Query, type Scene, type World } from "excalibur";
import type { MetalAudioEngine } from "../audio/metalAudio.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { PickupComponent } from "../components/pickupComponent.ts";
import { isLiveActor, releaseEntity } from "../../../shared/poolable.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import {
  PICKUP_BLINK_THRESHOLD_SEC,
  PICKUP_COLLECT_RADIUS,
  PICKUP_HEALTH_AMOUNT,
  PICKUP_MAGNET_RADIUS,
  PICKUP_MAGNET_SPEED,
  WEAPON_STATS,
} from "../config.ts";
import {
  createFloatingTextEntity,
  createWeaponFloatingTextEntity,
} from "../entities/floatingTextEntity.ts";
import type { RiffEntityPools } from "../scene/entityPools.ts";
import type { MatchState } from "../state/matchState.ts";
import { getPlayerSlot, isPlayerAlive } from "./arenaCollision.ts";

export class PickupSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly pickupQuery: Query<typeof PickupComponent>;
  private readonly playerQuery: Query<typeof WeaponComponent | typeof HealthComponent>;
  private readonly alivePlayersScratch: Actor[] = [];

  constructor(
    world: World,
    private readonly state: MatchState,
    private readonly audio: MetalAudioEngine,
    private readonly scene?: Scene,
    private readonly pools?: RiffEntityPools,
  ) {
    super();
    this.pickupQuery = world.query([PickupComponent]);
    this.playerQuery = world.query([WeaponComponent, HealthComponent]);
  }

  clearScratch(): void {
    this.alivePlayersScratch.length = 0;
  }

  override onUpdate(elapsedMs: number): void {
    if (this.state.isSimulationHalted) {
      return;
    }

    const dtSec = elapsedMs / 1000;
    const alivePlayers = this.alivePlayersScratch;
    alivePlayers.length = 0;
    for (const e of this.playerQuery.entities) {
      if (e instanceof Actor && isPlayerAlive(e)) {
        alivePlayers.push(e);
      }
    }

    for (const entity of this.pickupQuery.entities) {
      if (!isLiveActor(entity)) {
        continue;
      }
      const pickup = entity;
      const comp = entity.get(PickupComponent);

      comp.remainingLifetimeSec -= dtSec;
      comp.bobPhase += dtSec * 5;
      const scale = 1 + Math.sin(comp.bobPhase) * 0.1;
      pickup.scale.setTo(scale, scale);

      if (comp.remainingLifetimeSec <= 0) {
        releaseEntity(pickup);
        continue;
      }

      // Despawn warning blink during final seconds
      if (comp.remainingLifetimeSec <= PICKUP_BLINK_THRESHOLD_SEC) {
        pickup.graphics.opacity = Math.sin(comp.remainingLifetimeSec * 28) >= 0 ? 1 : 0.22;
      } else {
        pickup.graphics.opacity = 1;
      }

      // Find nearest standing player who can use this pickup
      let targetPlayer: Actor | undefined;
      let targetDistSq = Number.POSITIVE_INFINITY;
      for (const candidate of alivePlayers) {
        const candidateHealth = candidate.get(HealthComponent);
        const candidateWeapon = candidate.get(WeaponComponent);
        const canUse =
          comp.kind === "weapon" ||
          (comp.kind === "health" && candidateHealth.hp < candidateHealth.maxHp) ||
          (comp.kind === "grenade" && candidateWeapon.grenades < candidateWeapon.maxGrenades);
        if (!canUse) {
          continue;
        }
        const cdx = pickup.pos.x - candidate.pos.x;
        const cdy = pickup.pos.y - candidate.pos.y;
        const cDistSq = cdx * cdx + cdy * cdy;
        if (cDistSq < targetDistSq) {
          targetDistSq = cDistSq;
          targetPlayer = candidate;
        }
      }

      if (targetPlayer) {
        const playerHealth = targetPlayer.get(HealthComponent);
        const playerWeapon = targetPlayer.get(WeaponComponent);

        let dx = pickup.pos.x - targetPlayer.pos.x;
        let dy = pickup.pos.y - targetPlayer.pos.y;
        let distSq = targetDistSq;

        // Magnetic pull toward nearest eligible player
        if (
          distSq > PICKUP_COLLECT_RADIUS * PICKUP_COLLECT_RADIUS &&
          distSq <= PICKUP_MAGNET_RADIUS * PICKUP_MAGNET_RADIUS
        ) {
          const dist = Math.sqrt(distSq);
          const step = Math.min(dist, PICKUP_MAGNET_SPEED * dtSec);
          pickup.pos.x -= (dx / dist) * step;
          pickup.pos.y -= (dy / dist) * step;
          dx = pickup.pos.x - targetPlayer.pos.x;
          dy = pickup.pos.y - targetPlayer.pos.y;
          distSq = dx * dx + dy * dy;
        }

        if (distSq > PICKUP_COLLECT_RADIUS * PICKUP_COLLECT_RADIUS) {
          continue;
        }
        const px = pickup.pos.x;
        const py = pickup.pos.y;
        if (comp.kind === "health") {
          const healed = playerHealth.heal(PICKUP_HEALTH_AMOUNT);
          if (healed > 0) {
            this.audio.playPickup();
            this.spawnText(px, py - 16, `+${String(healed)} HP`, "#4ade80", 17);
            releaseEntity(pickup);
          }
        } else if (comp.kind === "grenade") {
          if (playerWeapon.addGrenade(1)) {
            this.audio.playPickup();
            this.spawnText(px, py - 16, "+1 GRENADE", "#fde047", 17);
            releaseEntity(pickup);
          }
        } else {
          // Weapon crate: unlock next locked weapon (for team!) or grant Amped Overcharge magazine
          const newlyUnlocked = playerWeapon.unlockNextLockedWeapon();
          if (newlyUnlocked) {
            playerWeapon.setWeapon(newlyUnlocked);
            for (const other of this.playerQuery.entities) {
              if (other instanceof Actor && isLiveActor(other) && other !== targetPlayer) {
                other.get(WeaponComponent).unlockWeapon(newlyUnlocked);
              }
            }
            this.audio.playReloadPerfect();
            if (this.pools) {
              this.pools.spawnWeaponCallout(
                px,
                py - 24,
                newlyUnlocked,
                `UNLOCKED ${WEAPON_STATS[newlyUnlocked].name}!`,
                WEAPON_STATS[newlyUnlocked].colorHex,
                19,
                1.1,
              );
            } else {
              this.scene?.add(
                createWeaponFloatingTextEntity(
                  px,
                  py - 24,
                  newlyUnlocked,
                  `UNLOCKED ${WEAPON_STATS[newlyUnlocked].name}!`,
                  WEAPON_STATS[newlyUnlocked].colorHex,
                  19,
                  1.1,
                ),
              );
            }
          } else {
            playerWeapon.refillAmpedMagazine();
            this.state.addOverdriveCharge(0.25, getPlayerSlot(targetPlayer));
            this.audio.playReloadPerfect();
            this.spawnText(px, py - 20, "AMPED MAG + CHARGE!", "#67e8f9", 18, 1.0);
          }
          releaseEntity(pickup);
        }
      }
    }
  }

  private spawnText(
    x: number,
    y: number,
    text: string,
    colorHex: string,
    size: number,
    lifetimeSec?: number,
  ): void {
    if (this.pools) {
      this.pools.spawnFloatingText(x, y, text, colorHex, size, lifetimeSec);
    } else {
      this.scene?.add(createFloatingTextEntity(x, y, text, colorHex, size, lifetimeSec));
    }
  }
}
