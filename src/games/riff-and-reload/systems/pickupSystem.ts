import { System, SystemType, type Actor, type Query, type Scene, type World } from "excalibur";
import type { MetalAudioEngine } from "../audio/metalAudio.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { PickupComponent } from "../components/pickupComponent.ts";
import { isLiveActor, releaseEntity } from "../components/poolableComponent.ts";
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

export class PickupSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly pickupQuery: Query<typeof PickupComponent>;
  private readonly playerQuery: Query<typeof WeaponComponent | typeof HealthComponent>;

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

  override onUpdate(elapsedMs: number): void {
    if (this.state.isSimulationHalted) {
      return;
    }

    const dtSec = elapsedMs / 1000;
    const player = this.playerQuery.entities.find((e): e is Actor => isLiveActor(e));
    const playerHealth = player?.get(HealthComponent);
    const playerWeapon = player?.get(WeaponComponent);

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

      if (player && playerHealth && playerWeapon) {
        const canUse =
          comp.kind === "weapon" ||
          (comp.kind === "health" && playerHealth.hp < playerHealth.maxHp) ||
          (comp.kind === "grenade" && playerWeapon.grenades < playerWeapon.maxGrenades);

        let dx = pickup.pos.x - player.pos.x;
        let dy = pickup.pos.y - player.pos.y;
        let distSq = dx * dx + dy * dy;

        // Magnetic pull toward player when pickup is usable and nearby
        if (
          canUse &&
          distSq > PICKUP_COLLECT_RADIUS * PICKUP_COLLECT_RADIUS &&
          distSq <= PICKUP_MAGNET_RADIUS * PICKUP_MAGNET_RADIUS
        ) {
          const dist = Math.sqrt(distSq);
          const step = Math.min(dist, PICKUP_MAGNET_SPEED * dtSec);
          pickup.pos.x -= (dx / dist) * step;
          pickup.pos.y -= (dy / dist) * step;
          dx = pickup.pos.x - player.pos.x;
          dy = pickup.pos.y - player.pos.y;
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
          // Weapon crate: unlock next locked weapon or grant Amped Overcharge magazine!
          const newlyUnlocked = playerWeapon.unlockNextLockedWeapon();
          if (newlyUnlocked) {
            playerWeapon.setWeapon(newlyUnlocked);
            this.audio.playReloadPerfect();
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
          } else {
            playerWeapon.currentAmmo = playerWeapon.maxAmmo;
            playerWeapon.ampedRoundsRemaining = playerWeapon.maxAmmo;
            this.state.addOverdriveCharge(0.25);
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
