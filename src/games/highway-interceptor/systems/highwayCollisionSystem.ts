import { System, SystemType, type Actor, type Query, type World } from "excalibur";
import type { InputReader } from "../../../shared/input.ts";
import type { HighwayAudioEngine } from "../audio/highwayAudio.ts";
import { HazardComponent } from "../components/hazardComponent.ts";
import { isLiveActor, releaseEntity } from "../components/poolableComponent.ts";
import { ProjectileComponent } from "../components/projectileComponent.ts";
import { VehicleComponent } from "../components/vehicleComponent.ts";
import {
  CIVILIAN_PENALTY_SCORE,
  PLAYER_INVULN_SEC,
  PLAYER_SPIN_DURATION_SEC,
  VAN_DOCK_DURATION_SEC,
} from "../config.ts";
import type { HighwayEntityPools } from "../scene/entityPools.ts";
import type { HighwayMatchState } from "../state/matchState.ts";

function rectsOverlap(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
): boolean {
  return Math.abs(ax - bx) < (aw + bw) * 0.48 && Math.abs(ay - by) < (ah + bh) * 0.48;
}

export class HighwayCollisionSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly vehicleQuery: Query<typeof VehicleComponent>;
  private readonly projectileQuery: Query<typeof ProjectileComponent>;
  private readonly hazardQuery: Query<typeof HazardComponent>;

  constructor(
    world: World,
    private readonly state: HighwayMatchState,
    private readonly audio: HighwayAudioEngine,
    private readonly input: InputReader,
    private readonly pools: HighwayEntityPools,
    private readonly onPlayerDestroyed: () => void,
  ) {
    super();
    this.vehicleQuery = world.query([VehicleComponent]);
    this.projectileQuery = world.query([ProjectileComponent]);
    this.hazardQuery = world.query([HazardComponent]);
  }

  override onUpdate(): void {
    if (!this.state.shouldUpdateSim()) {
      return;
    }

    let playerActor: Actor | null = null;
    let vanActor: Actor | null = null;
    const enemies: Actor[] = [];
    const civilians: Actor[] = [];

    for (const entity of this.vehicleQuery.entities) {
      if (!isLiveActor(entity)) continue;
      const v = entity.get(VehicleComponent);
      if (v.kind === "player") {
        playerActor = entity;
      } else if (v.kind === "weapons_van") {
        vanActor = entity;
      } else if (v.kind === "enemy") {
        enemies.push(entity);
      } else {
        civilians.push(entity);
      }
    }

    this.resolveProjectiles(playerActor, enemies, civilians);
    this.resolveHazards(playerActor, enemies);

    if (playerActor && !this.state.isDocking) {
      this.resolveWeaponsVanDocking(playerActor, vanActor);
      this.resolveVehicleRamming(playerActor, enemies, civilians);
    }
  }

  private resolveWeaponsVanDocking(playerActor: Actor, vanActor: Actor | null): void {
    if (!vanActor || !isLiveActor(vanActor)) {
      return;
    }
    const van = vanActor.get(VehicleComponent);
    if (van.vanDocked || van.vanLeaving) {
      return;
    }

    // Generous glowing rear ramp docking zone behind the semi-truck trailer
    const rampX = vanActor.pos.x;
    const rampY = vanActor.pos.y + van.height * 0.5;
    const dx = Math.abs(playerActor.pos.x - rampX);
    const dy = playerActor.pos.y - rampY;

    if (dx <= 42 && dy >= -48 && dy <= 64) {
      this.state.isDocking = true;
      this.state.dockingTimerSec = VAN_DOCK_DURATION_SEC;
      this.state.dockingFlashAlpha = 0.35;
      this.state.showBanner("DOCKING... REARMING INTERCEPTOR", "#4ade80", 0.8);
      this.audio.playVanAlert();
      this.input.rumble?.({ durationMs: 90, weakMagnitude: 0.25, strongMagnitude: 0.2 });
      return;
    }

    // Gentle non-damaging side bump if the player brushes the side of the trailer while lining up
    const player = playerActor.get(VehicleComponent);
    if (
      rectsOverlap(
        playerActor.pos.x,
        playerActor.pos.y,
        player.width,
        player.height,
        vanActor.pos.x,
        vanActor.pos.y,
        van.width,
        van.height * 0.9,
      )
    ) {
      const pushSign = playerActor.pos.x >= vanActor.pos.x ? 1 : -1;
      const overlapX =
        (player.width + van.width) * 0.5 - Math.abs(playerActor.pos.x - vanActor.pos.x);
      if (overlapX > 0) {
        playerActor.pos.x += pushSign * (overlapX + 2);
      }
      player.lateralVel = pushSign * 140;
    }
  }

  private resolveVehicleRamming(
    playerActor: Actor,
    enemies: readonly Actor[],
    civilians: readonly Actor[],
  ): void {
    const player = playerActor.get(VehicleComponent);

    // 1. Player vs Enemy Pursuit Cars (Core Spy Hunter side-ramming!)
    for (const enemyActor of enemies) {
      if (!isLiveActor(enemyActor)) continue;
      const enemy = enemyActor.get(VehicleComponent);
      if (enemy.isSpinningOut) continue;

      if (
        !rectsOverlap(
          playerActor.pos.x,
          playerActor.pos.y,
          player.width,
          player.height,
          enemyActor.pos.x,
          enemyActor.pos.y,
          enemy.width,
          enemy.height,
        )
      ) {
        continue;
      }

      const pushSign = enemyActor.pos.x >= playerActor.pos.x ? 1 : -1;
      const overlapX =
        (player.width + enemy.width) * 0.5 - Math.abs(enemyActor.pos.x - playerActor.pos.x);
      if (overlapX > 0) {
        enemyActor.pos.x += pushSign * (overlapX * 0.68 + 6);
        playerActor.pos.x -= pushSign * (overlapX * 0.32 + 2);
      }

      // Strong player lateral ram shove into enemy!
      const playerShoving =
        Math.sign(player.lateralVel) === pushSign && Math.abs(player.lateralVel) > 120;
      const enemyShoveImpulse = (playerShoving ? 540 : 340) / Math.max(0.85, enemy.mass * 0.82);
      enemy.lateralVel = pushSign * enemyShoveImpulse;
      player.lateralVel = -pushSign * (playerShoving ? 160 : 240);

      const sparkX = (playerActor.pos.x + enemyActor.pos.x) * 0.5;
      const sparkY = (playerActor.pos.y + enemyActor.pos.y) * 0.5;
      this.pools.particles.spawnBurst(sparkX, sparkY, 10, "#fde047", 240, 3.5, 0.26);
      this.audio.playRamImpact();
      this.state.triggerScreenShake(4.5, 0.14);
      this.input.rumble?.({ durationMs: 95, weakMagnitude: 0.45, strongMagnitude: 0.4 });

      if (enemy.ramCooldownSec <= 0) {
        enemy.ramCooldownSec = 0.25;
        // Side-ramming deals light hull damage and rewards aggressive shoving
        enemy.applyDamage(playerShoving ? 18 : 8);
        if (enemy.hp <= 0) {
          this.destroyEnemy(enemyActor, enemy, "RAMMED!");
          continue;
        }
      }

      // Tire Slashers & Enforcers chip player hull on collision if not actively ramming them cleanly
      if (!playerShoving && player.ramCooldownSec <= 0) {
        player.ramCooldownSec = 0.4;
        const dmg = enemy.enemyArchetype === "tire_slasher" ? 14 : 9;
        this.damagePlayer(playerActor, player, dmg);
      }
    }

    // 2. Player vs Civilian Traffic (Penalty + reset combo)
    for (const civActor of civilians) {
      if (!isLiveActor(civActor)) continue;
      const civ = civActor.get(VehicleComponent);
      if (civ.isSpinningOut) continue;

      if (
        !rectsOverlap(
          playerActor.pos.x,
          playerActor.pos.y,
          player.width,
          player.height,
          civActor.pos.x,
          civActor.pos.y,
          civ.width,
          civ.height,
        )
      ) {
        continue;
      }

      const pushSign = civActor.pos.x >= playerActor.pos.x ? 1 : -1;
      civ.startSpinOut(pushSign, "ram", 0.8);
      player.lateralVel = -pushSign * 220;
      this.penalizeCivilianHit(civActor.pos.x, civActor.pos.y);
      this.damagePlayer(playerActor, player, 10);
    }
  }

  private resolveProjectiles(
    playerActor: Actor | null,
    enemies: readonly Actor[],
    civilians: readonly Actor[],
  ): void {
    for (const entity of this.projectileQuery.entities) {
      if (!isLiveActor(entity)) continue;
      const proj = entity.get(ProjectileComponent);

      if (proj.faction === "player") {
        let hit = false;

        // Check enemies first
        for (const enemyActor of enemies) {
          if (!isLiveActor(enemyActor)) continue;
          const enemy = enemyActor.get(VehicleComponent);
          if (
            rectsOverlap(
              entity.pos.x,
              entity.pos.y,
              proj.radius * 2,
              proj.radius * 2,
              enemyActor.pos.x,
              enemyActor.pos.y,
              enemy.width,
              enemy.height,
            )
          ) {
            hit = true;
            if (proj.kind === "rocket") {
              this.detonateRocket(
                entity.pos.x,
                entity.pos.y,
                proj.damage,
                proj.blastRadius,
                enemies,
              );
            } else {
              const effectiveDmg = Math.max(2, Math.round(proj.damage * enemy.mgDamageScale));
              enemy.applyDamage(effectiveDmg);
              const sparkColor = enemy.mgDamageScale < 0.5 ? "#94a3b8" : "#fde047";
              this.pools.particles.spawnBurst(
                entity.pos.x,
                entity.pos.y,
                4,
                sparkColor,
                170,
                3,
                0.2,
              );
              if (enemy.hp <= 0) {
                this.destroyEnemy(enemyActor, enemy, "WRECKED!");
              }
            }
            break;
          }
        }

        // Check civilians (shooting civilians triggers Spy Hunter penalty!)
        if (!hit) {
          for (const civActor of civilians) {
            if (!isLiveActor(civActor)) continue;
            const civ = civActor.get(VehicleComponent);
            if (civ.isSpinningOut) continue;
            if (
              rectsOverlap(
                entity.pos.x,
                entity.pos.y,
                proj.radius * 2,
                proj.radius * 2,
                civActor.pos.x,
                civActor.pos.y,
                civ.width,
                civ.height,
              )
            ) {
              hit = true;
              civ.applyDamage(proj.damage);
              this.pools.particles.spawnBurst(
                entity.pos.x,
                entity.pos.y,
                5,
                "#fb7185",
                160,
                3,
                0.22,
              );
              if (civ.hp <= 0) {
                civ.startSpinOut(Math.random() < 0.5 ? -1 : 1, "ram", 0.75);
                this.penalizeCivilianHit(civActor.pos.x, civActor.pos.y);
              }
              break;
            }
          }
        }

        if (hit) {
          releaseEntity(entity);
        }
      } else if (playerActor && isLiveActor(playerActor) && !this.state.isDocking) {
        const player = playerActor.get(VehicleComponent);
        if (
          rectsOverlap(
            entity.pos.x,
            entity.pos.y,
            proj.radius * 2,
            proj.radius * 2,
            playerActor.pos.x,
            playerActor.pos.y,
            player.width,
            player.height,
          )
        ) {
          this.damagePlayer(playerActor, player, proj.damage);
          releaseEntity(entity);
        }
      }
    }
  }

  private resolveHazards(playerActor: Actor | null, enemies: readonly Actor[]): void {
    for (const entity of this.hazardQuery.entities) {
      if (!isLiveActor(entity)) continue;
      const hazard = entity.get(HazardComponent);

      // Player-deployed Oil Slicks & Smoke Clouds spin out enemy pursuit cars!
      if (hazard.kind === "player_oil" || hazard.kind === "smoke_cloud") {
        for (const enemyActor of enemies) {
          if (!isLiveActor(enemyActor)) continue;
          const enemy = enemyActor.get(VehicleComponent);
          if (enemy.isSpinningOut) continue;
          const dist = Math.hypot(enemyActor.pos.x - entity.pos.x, enemyActor.pos.y - entity.pos.y);
          if (dist <= hazard.radius + enemy.width * 0.45) {
            const spinDir = enemyActor.pos.x >= 640 ? 1 : -1;
            enemy.startSpinOut(spinDir, hazard.kind === "player_oil" ? "oil" : "smoke", 0.72);
            this.audio.playSpinOut();
            this.pools.particles.spawnBurst(
              enemyActor.pos.x,
              enemyActor.pos.y,
              8,
              hazard.kind === "player_oil" ? "#c084fc" : "#e2e8f0",
              180,
              4,
              0.3,
            );
          }
        }
        continue;
      }

      // World Oil Slicks make the player fishtail briefly if not invulnerable/docking
      if (playerActor && isLiveActor(playerActor) && !this.state.isDocking) {
        const player = playerActor.get(VehicleComponent);
        if (player.invulnTimerSec > 0 || player.spinTimerSec > 0) {
          continue;
        }
        const dist = Math.hypot(playerActor.pos.x - entity.pos.x, playerActor.pos.y - entity.pos.y);
        if (dist <= hazard.radius + player.width * 0.35) {
          const spinDir = player.lateralVel >= 0 ? 1 : -1;
          player.startSpinOut(spinDir, "oil", PLAYER_SPIN_DURATION_SEC);
          this.audio.playSpinOut();
          this.pools.spawnFloatingText(
            playerActor.pos.x,
            playerActor.pos.y - 46,
            "OIL SLICK!",
            "#38bdf8",
            19,
            0.8,
          );
          this.input.rumble?.({ durationMs: 120, weakMagnitude: 0.45, strongMagnitude: 0.25 });
        }
      }
    }
  }

  private detonateRocket(
    x: number,
    y: number,
    damage: number,
    blastRadius: number,
    enemies: readonly Actor[],
  ): void {
    this.pools.spawnShockwaveRing(x, y, blastRadius, "#fb923c", 0.34, 6);
    this.pools.spawnScorch(x, y, 42);
    this.pools.particles.spawnBurst(x, y, 20, "#f97316", 310, 5.5, 0.44);
    this.pools.particles.spawnBurst(x, y, 12, "#fef08a", 230, 3.8, 0.3);
    this.state.triggerScreenShake(7, 0.22);
    this.audio.playExplosion();
    this.input.rumble?.({ durationMs: 150, weakMagnitude: 0.55, strongMagnitude: 0.55 });

    for (const enemyActor of enemies) {
      if (!isLiveActor(enemyActor)) continue;
      const dist = Math.hypot(enemyActor.pos.x - x, enemyActor.pos.y - y);
      if (dist <= blastRadius + 24) {
        const enemy = enemyActor.get(VehicleComponent);
        enemy.applyDamage(damage);
        if (enemy.hp <= 0) {
          this.destroyEnemy(enemyActor, enemy, "ROCKET KILL!");
        }
      }
    }
  }

  private destroyEnemy(enemyActor: Actor, enemy: VehicleComponent, tag: string): void {
    const awarded = this.state.registerEnemyTakedown(enemy.scoreValue);
    this.pools.spawnShockwaveRing(enemyActor.pos.x, enemyActor.pos.y, 68, "#f97316", 0.32, 5);
    this.pools.spawnScorch(enemyActor.pos.x, enemyActor.pos.y, 34);
    this.pools.particles.spawnBurst(
      enemyActor.pos.x,
      enemyActor.pos.y,
      16,
      "#f97316",
      280,
      5,
      0.42,
    );
    this.pools.particles.spawnBurst(
      enemyActor.pos.x,
      enemyActor.pos.y,
      8,
      "#fde047",
      200,
      3.5,
      0.28,
    );
    this.pools.spawnFloatingText(
      enemyActor.pos.x,
      enemyActor.pos.y - 18,
      `${tag} +${String(awarded)}`,
      "#fde047",
      20,
      0.95,
    );
    this.state.triggerScreenShake(5.5, 0.18);
    this.audio.playExplosion();
    this.input.rumble?.({ durationMs: 120, weakMagnitude: 0.45, strongMagnitude: 0.42 });
    releaseEntity(enemyActor);
  }

  private penalizeCivilianHit(x: number, y: number): void {
    this.state.civiliansHit += 1;
    this.state.deductScore(CIVILIAN_PENALTY_SCORE);
    this.state.resetCombo();
    this.pools.spawnFloatingText(
      x,
      y - 26,
      `CIVILIAN! -${String(CIVILIAN_PENALTY_SCORE)}`,
      "#fb7185",
      20,
      1.0,
    );
    this.audio.playCivilianPenalty();
  }

  private damagePlayer(playerActor: Actor, player: VehicleComponent, amount: number): void {
    if (this.state.isGodMode || player.invulnTimerSec > 0) {
      return;
    }
    if (!player.applyDamage(amount)) {
      return;
    }
    player.invulnTimerSec = PLAYER_INVULN_SEC;
    this.state.playerHp = player.hp;
    this.state.resetCombo();
    this.state.damageFlashAlpha = 0.55;
    this.state.triggerScreenShake(6.5, 0.2);
    this.audio.playPlayerHit();
    this.input.rumble?.({ durationMs: 160, weakMagnitude: 0.6, strongMagnitude: 0.65 });

    if (player.hp <= 0) {
      this.pools.spawnShockwaveRing(playerActor.pos.x, playerActor.pos.y, 92, "#ef4444", 0.4, 6);
      this.pools.particles.spawnBurst(
        playerActor.pos.x,
        playerActor.pos.y,
        24,
        "#f97316",
        320,
        5.5,
        0.5,
      );
      this.audio.playExplosion();
      this.onPlayerDestroyed();
    }
  }
}
