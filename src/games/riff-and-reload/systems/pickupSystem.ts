import { Actor, System, SystemType, type Query, type Scene, type World } from "excalibur";
import type { MetalAudioEngine } from "../audio/metalAudio.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { PickupComponent } from "../components/pickupComponent.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import { PICKUP_COLLECT_RADIUS, PICKUP_HEALTH_AMOUNT, WEAPON_STATS } from "../config.ts";
import {
  createFloatingTextEntity,
  createWeaponFloatingTextEntity,
} from "../entities/floatingTextEntity.ts";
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
    const player = this.playerQuery.entities.find(
      (e): e is Actor => e instanceof Actor && !e.isKilled,
    );
    const playerHealth = player?.get(HealthComponent);
    const playerWeapon = player?.get(WeaponComponent);

    for (const entity of this.pickupQuery.entities) {
      if (!(entity instanceof Actor) || entity.isKilled) {
        continue;
      }
      const pickup = entity;
      const comp = entity.get(PickupComponent);

      comp.remainingLifetimeSec -= dtSec;
      comp.bobPhase += dtSec * 5;
      const scale = 1 + Math.sin(comp.bobPhase) * 0.1;
      pickup.scale.setTo(scale, scale);

      if (comp.remainingLifetimeSec <= 0) {
        pickup.kill();
        continue;
      }

      if (player && playerHealth && playerWeapon) {
        const dx = pickup.pos.x - player.pos.x;
        const dy = pickup.pos.y - player.pos.y;
        if (dx * dx + dy * dy > PICKUP_COLLECT_RADIUS * PICKUP_COLLECT_RADIUS) {
          continue;
        }
        if (comp.kind === "health") {
          const healed = playerHealth.heal(PICKUP_HEALTH_AMOUNT);
          if (healed > 0) {
            this.audio.playPickup();
            this.scene?.add(
              createFloatingTextEntity(
                pickup.pos.x,
                pickup.pos.y - 16,
                `+${String(healed)} HP`,
                "#4ade80",
                17,
              ),
            );
            pickup.kill();
          }
        } else if (comp.kind === "grenade") {
          if (playerWeapon.addGrenade(1)) {
            this.audio.playPickup();
            this.scene?.add(
              createFloatingTextEntity(
                pickup.pos.x,
                pickup.pos.y - 16,
                "+1 GRENADE",
                "#fde047",
                17,
              ),
            );
            pickup.kill();
          }
        } else {
          // Weapon crate: unlock next locked weapon or grant Amped Overcharge magazine!
          const newlyUnlocked = playerWeapon.unlockNextLockedWeapon();
          if (newlyUnlocked) {
            playerWeapon.setWeapon(newlyUnlocked);
            this.audio.playReloadPerfect();
            this.scene?.add(
              createWeaponFloatingTextEntity(
                pickup.pos.x,
                pickup.pos.y - 24,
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
            this.scene?.add(
              createFloatingTextEntity(
                pickup.pos.x,
                pickup.pos.y - 20,
                "AMPED MAG + CHARGE!",
                "#67e8f9",
                18,
                1.0,
              ),
            );
          }
          pickup.kill();
        }
      }
    }
  }
}
