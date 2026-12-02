import { Actor, System, SystemType, vec, type Query, type World } from "excalibur";
import type { MetalAudioEngine } from "../audio/metalAudio.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { PickupComponent } from "../components/pickupComponent.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import { PICKUP_COLLECT_RADIUS, PICKUP_HEALTH_AMOUNT } from "../config.ts";
import type { MatchState } from "../state/matchState.ts";

export class PickupSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly pickupQuery: Query<typeof PickupComponent>;
  private readonly playerQuery: Query<typeof WeaponComponent | typeof HealthComponent>;

  constructor(
    world: World,
    private readonly state: MatchState,
    private readonly audio: MetalAudioEngine,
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
    const firstPlayer = this.playerQuery.entities[0];
    const player = firstPlayer instanceof Actor ? firstPlayer : undefined;
    const playerHealth = player?.get(HealthComponent);
    const playerWeapon = player?.get(WeaponComponent);

    for (const entity of this.pickupQuery.entities) {
      if (!(entity instanceof Actor)) {
        continue;
      }
      const pickup = entity;
      const comp = entity.get(PickupComponent);

      comp.remainingLifetimeSec -= dtSec;
      comp.bobPhase += dtSec * 5;
      const scale = 1 + Math.sin(comp.bobPhase) * 0.1;
      pickup.scale = vec(scale, scale);

      if (comp.remainingLifetimeSec <= 0) {
        pickup.kill();
        continue;
      }

      if (
        player &&
        playerHealth &&
        playerWeapon &&
        pickup.pos.distance(player.pos) <= PICKUP_COLLECT_RADIUS
      ) {
        const collected =
          comp.kind === "health"
            ? playerHealth.heal(PICKUP_HEALTH_AMOUNT) > 0
            : playerWeapon.addGrenade(1);
        if (collected) {
          this.audio.playPickup();
          pickup.kill();
        }
      }
    }
  }
}
