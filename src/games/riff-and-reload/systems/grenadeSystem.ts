import { Actor, System, SystemType, type Query, type Scene, type World } from "excalibur";
import type { InputReader } from "../../../shared/input.ts";
import type { MetalAudioEngine } from "../audio/metalAudio.ts";
import { ArenaPropComponent } from "../components/arenaPropComponent.ts";
import { EnemyComponent } from "../components/enemyComponent.ts";
import { GrenadeComponent } from "../components/grenadeComponent.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { isLiveActor, releaseEntity } from "../../../shared/poolable.ts";
import { PlayerComponent } from "../components/playerComponent.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import {
  ARENA_HEIGHT,
  ARENA_MARGIN,
  ARENA_WIDTH,
  GRENADE_SHAKE_DURATION_MS,
  GRENADE_SHAKE_INTENSITY,
} from "../config.ts";
import { createGrenadeEntity } from "../entities/grenadeEntity.ts";
import type { RiffEntityPools } from "../scene/entityPools.ts";
import { computeGrenadeBlinkRateHz, type MatchState } from "../state/matchState.ts";
import {
  detonateAreaBlast,
  getPlayerSlot,
  rumbleForPlayer,
  testBulletAgainstPillar,
  type PillarHitNormal,
} from "./arenaCollision.ts";

export class GrenadeSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly grenadeQuery: Query<typeof GrenadeComponent>;
  private readonly enemyQuery: Query<typeof EnemyComponent | typeof HealthComponent>;
  private readonly propQuery: Query<typeof ArenaPropComponent>;
  private readonly playerQuery: Query<typeof WeaponComponent | typeof HealthComponent>;
  private readonly propsScratch: Actor[] = [];
  private readonly enemiesScratch: Actor[] = [];
  private readonly playersScratch: Actor[] = [];
  private readonly pillarHitNormalScratch: PillarHitNormal = { nx: 0, ny: 0 };

  constructor(
    world: World,
    private readonly scene: Scene,
    private readonly state: MatchState,
    private readonly audio: MetalAudioEngine,
    private readonly input?: InputReader,
    private readonly pools?: RiffEntityPools,
  ) {
    super();
    this.grenadeQuery = world.query([GrenadeComponent]);
    this.enemyQuery = world.query([EnemyComponent, HealthComponent]);
    this.propQuery = world.query([ArenaPropComponent]);
    this.playerQuery = world.query([WeaponComponent, HealthComponent]);
  }

  clearScratch(): void {
    this.propsScratch.length = 0;
    this.enemiesScratch.length = 0;
    this.playersScratch.length = 0;
  }

  override onUpdate(elapsedMs: number): void {
    if (this.state.isSimulationHalted) {
      return;
    }

    const dtSec = elapsedMs / 1000;
    const props = this.propsScratch;
    props.length = 0;
    for (const e of this.propQuery.entities) {
      if (e instanceof Actor && !e.isKilled) {
        props.push(e);
      }
    }

    for (const entity of this.grenadeQuery.entities) {
      if (!isLiveActor(entity)) {
        continue;
      }
      const grenade = entity;
      const comp = entity.get(GrenadeComponent);

      let segStartX = grenade.pos.x - grenade.vel.x * dtSec;
      let segStartY = grenade.pos.y - grenade.vel.y * dtSec;

      // Apply frame-rate-independent exponential friction so grenade slides to a stop
      const damping = Math.exp(-comp.drag * dtSec);
      grenade.vel.scaleEqual(damping);

      // Bounce off arena walls
      if (grenade.pos.x < ARENA_MARGIN || grenade.pos.x > ARENA_WIDTH - ARENA_MARGIN) {
        grenade.vel.x *= -0.6;
        grenade.pos.x = Math.max(ARENA_MARGIN, Math.min(ARENA_WIDTH - ARENA_MARGIN, grenade.pos.x));
        segStartX = grenade.pos.x;
        segStartY = grenade.pos.y;
      }
      if (grenade.pos.y < ARENA_MARGIN || grenade.pos.y > ARENA_HEIGHT - ARENA_MARGIN) {
        grenade.vel.y *= -0.6;
        grenade.pos.y = Math.max(
          ARENA_MARGIN,
          Math.min(ARENA_HEIGHT - ARENA_MARGIN, grenade.pos.y),
        );
        segStartX = grenade.pos.x;
        segStartY = grenade.pos.y;
      }

      // Bounce off solid amp pillars
      const radius = comp.isClusterBomblet ? 6 : 9;
      for (const prop of props) {
        if (prop.isKilled) continue;
        const hitNormal = testBulletAgainstPillar(
          segStartX,
          segStartY,
          grenade.pos.x,
          grenade.pos.y,
          radius,
          prop,
          this.pillarHitNormalScratch,
        );
        if (hitNormal) {
          const propComp = prop.get(ArenaPropComponent);
          if (hitNormal.nx !== 0) {
            grenade.vel.x = Math.abs(grenade.vel.x) * hitNormal.nx * 0.65;
            grenade.pos.x = prop.pos.x + hitNormal.nx * (propComp.halfSize + radius + 1);
            grenade.pos.y = hitNormal.hitY ?? grenade.pos.y;
          }
          if (hitNormal.ny !== 0) {
            grenade.vel.y = Math.abs(grenade.vel.y) * hitNormal.ny * 0.65;
            grenade.pos.x = hitNormal.hitX ?? grenade.pos.x;
            grenade.pos.y = prop.pos.y + hitNormal.ny * (propComp.halfSize + radius + 1);
          }
          segStartX = grenade.pos.x;
          segStartY = grenade.pos.y;
        }
      }

      // Fuse countdown + accelerating blink
      comp.remainingFuseSec -= dtSec;
      const blinkHz = computeGrenadeBlinkRateHz(comp.remainingFuseSec, comp.totalFuseSec);
      comp.blinkPhase += dtSec * blinkHz * Math.PI * 2;
      const isLit = Math.sin(comp.blinkPhase) >= 0;
      grenade.graphics.opacity = isLit ? 1 : 0.25;
      const scale = isLit ? 1.18 : 0.92;
      grenade.scale.setTo(scale, scale);

      if (comp.remainingFuseSec <= 0) {
        this.detonate(grenade, comp, props);
      }
    }
  }

  private detonate(grenade: Actor, comp: GrenadeComponent, props: readonly Actor[]): void {
    const enemies = this.enemiesScratch;
    enemies.length = 0;
    for (const e of this.enemyQuery.entities) {
      if (isLiveActor(e)) {
        enemies.push(e);
      }
    }
    const players = this.playersScratch;
    players.length = 0;
    for (const e of this.playerQuery.entities) {
      if (isLiveActor(e)) {
        players.push(e);
      }
    }
    const player = players.find((p) => getPlayerSlot(p) === comp.ownerSlot) ?? players[0];

    detonateAreaBlast({
      scene: this.scene,
      state: this.state,
      audio: this.audio,
      input: this.input,
      pools: this.pools,
      x: grenade.pos.x,
      y: grenade.pos.y,
      radius: comp.explosionRadius,
      damage: comp.damage,
      ringColorHex: comp.isClusterBomblet ? "#fde047" : "#f97316",
      enemies,
      props,
      player,
      players,
      killerSlot: comp.ownerSlot,
    });

    // Cluster Bombs Encore Perk: split primary grenade into 3 fast mini-bomblets
    if (!comp.isClusterBomblet && this.state.hasPerk("cluster_grenades", comp.ownerSlot)) {
      for (let i = 0; i < 3; i += 1) {
        const angle = (i / 3) * Math.PI * 2 + 0.35;
        const bombletOpts = {
          speed: 250,
          fuseSec: 0.55,
          explosionRadius: 90,
          damage: 65,
          isClusterBomblet: true,
          ownerSlot: comp.ownerSlot,
        };
        if (this.pools) {
          this.pools.spawnGrenade(grenade.pos.x, grenade.pos.y, angle, bombletOpts);
        } else {
          this.scene.add(createGrenadeEntity(grenade.pos.x, grenade.pos.y, angle, bombletOpts));
        }
      }
    }

    const shakeScale = comp.isClusterBomblet ? 0.55 : 1;
    this.scene.camera.shake(
      GRENADE_SHAKE_INTENSITY * shakeScale,
      GRENADE_SHAKE_INTENSITY * shakeScale,
      GRENADE_SHAKE_DURATION_MS,
    );
    const ownerComp = player?.has(PlayerComponent) ? player.get(PlayerComponent) : undefined;
    rumbleForPlayer(this.input, this.state, ownerComp, {
      durationMs: comp.isClusterBomblet ? 110 : 210,
      weakMagnitude: comp.isClusterBomblet ? 0.5 : 0.85,
      strongMagnitude: comp.isClusterBomblet ? 0.45 : 0.8,
    });
    this.state.addIntensity(comp.isClusterBomblet ? 0.14 : 0.35);
    releaseEntity(grenade);
  }
}
