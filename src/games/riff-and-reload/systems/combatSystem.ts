import { Actor, System, SystemType, type Query, type Scene, type World } from "excalibur";
import type { InputReader } from "../../../shared/input.ts";
import type { MetalAudioEngine } from "../audio/metalAudio.ts";
import { ArenaPropComponent } from "../components/arenaPropComponent.ts";
import { EnemyComponent } from "../components/enemyComponent.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { PlayerComponent, type PlayerSlot } from "../components/playerComponent.ts";
import { isLiveActor, PoolableComponent, releaseEntity } from "../../../shared/poolable.ts";
import { ProjectileComponent } from "../components/projectileComponent.ts";
import { StageHazardComponent } from "../components/stageHazardComponent.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import {
  AMP_PILLAR_ARC_COOLDOWN_SEC,
  AMP_PILLAR_ARC_DAMAGE,
  AMP_PILLAR_ARC_MAX_TARGETS,
  AMP_PILLAR_ARC_RADIUS,
  ARENA_HEIGHT,
  ARENA_MARGIN,
  ARENA_WIDTH,
  PLAYER_INVULN_SEC,
  PLAYER_RADIUS,
  PYRO_BARREL_BLAST_DAMAGE,
  PYRO_BARREL_BLAST_RADIUS,
  isBossArchetype,
} from "../config.ts";
import { createFloatingTextEntity } from "../entities/floatingTextEntity.ts";
import {
  createBeamTrailEntity,
  createScorchMarkEntity,
  createShockwaveRingEntity,
} from "../entities/vfxEntity.ts";
import type { RiffEntityPools } from "../scene/entityPools.ts";
import type { MatchState } from "../state/matchState.ts";
import {
  detonateAreaBlast,
  getPlayerSlot,
  handlePlayerDamaged,
  isBlockedByFrontalShield,
  isPlayerAlive,
  resolveEnemyDeath,
  rumbleForPlayer,
  testBulletAgainstPillar,
  type PillarHitNormal,
} from "./arenaCollision.ts";

function segmentIntersectsCircleSq(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  rSq: number,
): boolean {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq <= 1e-6) {
    const dx = bx - cx;
    const dy = by - cy;
    return dx * dx + dy * dy <= rSq;
  }
  const t = Math.max(0, Math.min(1, ((cx - ax) * abx + (cy - ay) * aby) / lenSq));
  const px = ax + abx * t;
  const py = ay + aby * t;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy <= rSq;
}

interface CachedEnemyEntry {
  actor: Actor;
  comp: EnemyComponent;
  health: HealthComponent;
  poolable: PoolableComponent | undefined;
}

function isLiveEnemyEntry(entry: CachedEnemyEntry): boolean {
  return !entry.actor.isKilled && entry.poolable?.inPool !== true;
}

export class CombatSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly projectileQuery: Query<typeof ProjectileComponent>;
  private readonly enemyQuery: Query<typeof EnemyComponent | typeof HealthComponent>;
  private readonly playerQuery: Query<typeof WeaponComponent | typeof HealthComponent>;
  private readonly propQuery: Query<typeof ArenaPropComponent>;
  private readonly hazardQuery: Query<typeof StageHazardComponent>;
  private readonly enemyActorsScratch: Actor[] = [];
  private readonly enemyEntriesPool: CachedEnemyEntry[] = [];
  private readonly enemyEntriesScratch: CachedEnemyEntry[] = [];
  private readonly propsScratch: Actor[] = [];
  private readonly playersScratch: Actor[] = [];
  private readonly alivePlayersScratch: Actor[] = [];
  private readonly arcTopEntriesScratch: CachedEnemyEntry[] = [];
  private readonly arcTopDistSqScratch: number[] = [];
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
    this.projectileQuery = world.query([ProjectileComponent]);
    this.enemyQuery = world.query([EnemyComponent, HealthComponent]);
    this.playerQuery = world.query([WeaponComponent, HealthComponent]);
    this.propQuery = world.query([ArenaPropComponent]);
    this.hazardQuery = world.query([StageHazardComponent]);
  }

  clearScratch(): void {
    this.enemyActorsScratch.length = 0;
    this.enemyEntriesPool.length = 0;
    this.enemyEntriesScratch.length = 0;
    this.arcTopEntriesScratch.length = 0;
    this.arcTopDistSqScratch.length = 0;
    this.propsScratch.length = 0;
    this.playersScratch.length = 0;
    this.alivePlayersScratch.length = 0;
  }

  private findPlayerBySlot(players: readonly Actor[], slot: PlayerSlot): Actor | undefined {
    return players.find((p) => getPlayerSlot(p) === slot) ?? players[0];
  }

  override onUpdate(elapsedMs: number): void {
    if (this.state.isSimulationHalted) {
      return;
    }

    const dtSec = elapsedMs / 1000;
    this.state.tickCombo(dtSec);

    const players = this.playersScratch;
    const alivePlayers = this.alivePlayersScratch;
    players.length = 0;
    alivePlayers.length = 0;
    for (const e of this.playerQuery.entities) {
      if (isLiveActor(e)) {
        players.push(e);
        if (isPlayerAlive(e)) {
          alivePlayers.push(e);
        }
      }
    }
    const enemies = this.enemyActorsScratch;
    const enemyEntries = this.enemyEntriesScratch;
    enemies.length = 0;
    enemyEntries.length = 0;
    let enemyEntryIdx = 0;
    for (const e of this.enemyQuery.entities) {
      if (!(e instanceof Actor) || e.isKilled) {
        continue;
      }
      const poolable = e.has(PoolableComponent) ? e.get(PoolableComponent) : undefined;
      if (poolable?.inPool === true) {
        continue;
      }
      enemies.push(e);
      let entry = this.enemyEntriesPool[enemyEntryIdx];
      if (!entry) {
        entry = {
          actor: e,
          comp: e.get(EnemyComponent),
          health: e.get(HealthComponent),
          poolable,
        };
        this.enemyEntriesPool.push(entry);
      } else {
        entry.actor = e;
        entry.comp = e.get(EnemyComponent);
        entry.health = e.get(HealthComponent);
        entry.poolable = poolable;
      }
      enemyEntries.push(entry);
      enemyEntryIdx += 1;
    }

    const props = this.propsScratch;
    props.length = 0;
    for (const e of this.propQuery.entities) {
      if (e instanceof Actor && !e.isKilled) {
        props.push(e);
      }
    }

    let enemyBulletCount = 0;

    // Tick prop flashes & Amp Pillar overcharge timers
    for (const prop of props) {
      const comp = prop.get(ArenaPropComponent);
      if (comp.kind === "barrel" && comp.hitFlashTimerSec > 0) {
        comp.hitFlashTimerSec = Math.max(0, comp.hitFlashTimerSec - dtSec);
        const nextGraphic = comp.hitFlashTimerSec > 0 ? "flash" : "default";
        if (comp.currentGraphicName !== nextGraphic) {
          comp.currentGraphicName = nextGraphic;
          prop.graphics.use(nextGraphic);
        }
      } else if (comp.kind === "pillar") {
        if (comp.overchargeCooldownSec > 0) {
          comp.overchargeCooldownSec = Math.max(0, comp.overchargeCooldownSec - dtSec);
        }
        if (comp.overchargeGlowTimerSec > 0) {
          comp.overchargeGlowTimerSec = Math.max(0, comp.overchargeGlowTimerSec - dtSec);
          if (comp.overchargeGlowTimerSec <= 0 && comp.currentGraphicName !== "default") {
            comp.currentGraphicName = "default";
            prop.graphics.use("default");
          }
        }
      }
    }

    // 1. Projectiles vs Arena Walls (Ricochet), Props (Pillars & Barrels), Enemies, and Player
    for (const projEntity of this.projectileQuery.entities) {
      if (!isLiveActor(projEntity)) {
        continue;
      }
      const bullet = projEntity;
      const proj = projEntity.get(ProjectileComponent);

      // Capture swept segment start BEFORE any wall/pillar ricochet negates bullet.vel
      let segStartX = bullet.pos.x - bullet.vel.x * dtSec;
      let segStartY = bullet.pos.y - bullet.vel.y * dtSec;

      // Arena perimeter ricochet for player bullets with Ricochet Rounds perk
      if (proj.faction === "player" && proj.ricochetsRemaining > 0) {
        let bounced = false;
        if (bullet.pos.x <= ARENA_MARGIN + proj.radius && bullet.vel.x < 0) {
          bullet.vel.x *= -1;
          bullet.pos.x = ARENA_MARGIN + proj.radius;
          bounced = true;
        } else if (bullet.pos.x >= ARENA_WIDTH - ARENA_MARGIN - proj.radius && bullet.vel.x > 0) {
          bullet.vel.x *= -1;
          bullet.pos.x = ARENA_WIDTH - ARENA_MARGIN - proj.radius;
          bounced = true;
        }
        if (bullet.pos.y <= ARENA_MARGIN + proj.radius && bullet.vel.y < 0) {
          bullet.vel.y *= -1;
          bullet.pos.y = ARENA_MARGIN + proj.radius;
          bounced = true;
        } else if (bullet.pos.y >= ARENA_HEIGHT - ARENA_MARGIN - proj.radius && bullet.vel.y > 0) {
          bullet.vel.y *= -1;
          bullet.pos.y = ARENA_HEIGHT - ARENA_MARGIN - proj.radius;
          bounced = true;
        }
        if (bounced) {
          proj.ricochetsRemaining -= 1;
          bullet.rotation = Math.atan2(bullet.vel.y, bullet.vel.x);
          proj.hitEntityIds.clear();
          segStartX = bullet.pos.x;
          segStartY = bullet.pos.y;
        }
      }

      // Check solid Amp Pillars first (swept segment-vs-expanded-AABB so fast shots cannot tunnel)
      let bulletConsumedByProp = false;
      for (const prop of props) {
        if (prop.isKilled) continue;
        const propComp = prop.get(ArenaPropComponent);
        if (propComp.kind !== "pillar") continue;

        const hitNormal = testBulletAgainstPillar(
          segStartX,
          segStartY,
          bullet.pos.x,
          bullet.pos.y,
          proj.radius,
          prop,
          this.pillarHitNormalScratch,
        );
        if (hitNormal) {
          // Amped or Railgun player shots overcharge the Amp Pillar into chain-lightning!
          if (
            proj.faction === "player" &&
            (proj.amped || proj.isRailgun) &&
            propComp.canOvercharge()
          ) {
            const shooter = this.findPlayerBySlot(players, proj.ownerSlot);
            this.triggerAmpPillarArc(
              prop,
              propComp,
              enemyEntries,
              enemies,
              props,
              shooter,
              shooter?.get(HealthComponent),
              players,
              proj.ownerSlot,
            );
          }

          if (proj.faction === "player" && proj.ricochetsRemaining > 0) {
            proj.ricochetsRemaining -= 1;
            if (hitNormal.nx !== 0) {
              bullet.pos.x = prop.pos.x + hitNormal.nx * (propComp.halfSize + proj.radius + 1);
              bullet.pos.y = hitNormal.hitY ?? bullet.pos.y;
              bullet.vel.x = Math.abs(bullet.vel.x) * hitNormal.nx;
            }
            if (hitNormal.ny !== 0) {
              bullet.pos.x = hitNormal.hitX ?? bullet.pos.x;
              bullet.pos.y = prop.pos.y + hitNormal.ny * (propComp.halfSize + proj.radius + 1);
              bullet.vel.y = Math.abs(bullet.vel.y) * hitNormal.ny;
            }
            bullet.rotation = Math.atan2(bullet.vel.y, bullet.vel.x);
            proj.hitEntityIds.clear();
            segStartX = bullet.pos.x;
            segStartY = bullet.pos.y;
          } else {
            if (this.pools) {
              const sparkX = hitNormal.hitX ?? bullet.pos.x;
              const sparkY = hitNormal.hitY ?? bullet.pos.y;
              for (let i = 0; i < 3; i += 1) {
                this.pools.spawnHitParticle({
                  x: sparkX,
                  y: sparkY,
                  directionAngle: Math.atan2(hitNormal.ny, hitNormal.nx),
                  colorHex: "#94a3b8",
                  speed: 180,
                  radius: 2.5,
                  lifetimeSec: 0.2,
                });
              }
            }
            releaseEntity(bullet);
            bulletConsumedByProp = true;
          }
          break;
        }
      }

      // Check Explosive Pyro Barrels (only if not consumed by a solid Amp Pillar)
      if (!bulletConsumedByProp && proj.faction === "player") {
        for (const prop of props) {
          if (prop.isKilled) continue;
          const propComp = prop.get(ArenaPropComponent);
          if (propComp.kind !== "barrel") continue;

          const barrelHitKey = -(prop.id + 1);
          if (proj.hitEntityIds.has(barrelHitKey)) {
            continue;
          }
          const rSum = proj.radius + propComp.radius;
          if (
            segmentIntersectsCircleSq(
              segStartX,
              segStartY,
              bullet.pos.x,
              bullet.pos.y,
              prop.pos.x,
              prop.pos.y,
              rSum * rSum,
            )
          ) {
            proj.hitEntityIds.add(barrelHitKey);
            if (propComp.applyDamage(proj.damage)) {
              if (propComp.currentGraphicName !== "flash") {
                propComp.currentGraphicName = "flash";
                prop.graphics.use("flash");
              }
              this.audio.playEnemyHit();
              if (propComp.isDestroyed) {
                prop.kill();
                const shooter = this.findPlayerBySlot(players, proj.ownerSlot);
                detonateAreaBlast({
                  scene: this.scene,
                  state: this.state,
                  audio: this.audio,
                  input: this.input,
                  pools: this.pools,
                  x: prop.pos.x,
                  y: prop.pos.y,
                  radius: PYRO_BARREL_BLAST_RADIUS,
                  damage: PYRO_BARREL_BLAST_DAMAGE,
                  ringColorHex: "#f97316",
                  enemies,
                  props,
                  player: shooter,
                  players,
                  killerSlot: proj.ownerSlot,
                  labelText: "PYRO BLAST!",
                });
                this.scene.camera.shake(12, 12, 220);
                const shooterComp = shooter?.has(PlayerComponent)
                  ? shooter.get(PlayerComponent)
                  : undefined;
                rumbleForPlayer(this.input, this.state, shooterComp, {
                  durationMs: 180,
                  weakMagnitude: 0.8,
                  strongMagnitude: 0.7,
                });
                this.state.addIntensity(0.28);
              }
            }
            if (proj.pierceRemaining > 0) {
              proj.pierceRemaining -= 1;
            } else {
              releaseEntity(bullet);
              bulletConsumedByProp = true;
            }
            break;
          }
        }
      }

      if (bulletConsumedByProp || !isLiveActor(bullet)) {
        continue;
      }

      if (proj.faction === "player") {
        const bx = bullet.pos.x;
        const by = bullet.pos.y;
        const bRadius = proj.radius;
        for (const entry of enemyEntries) {
          const enemy = entry.actor;
          const enemyComp = entry.comp;
          if (!isLiveEnemyEntry(entry) || proj.hitEntityIds.has(enemyComp.instanceId)) {
            continue;
          }
          const enemyHealth = entry.health;

          const hitDist = bRadius + enemyComp.radius;
          if (
            segmentIntersectsCircleSq(
              segStartX,
              segStartY,
              bx,
              by,
              enemy.pos.x,
              enemy.pos.y,
              hitDist * hitDist,
            )
          ) {
            // Check frontal shield block on Shielded Roadie using incoming velocity / pre-step position
            if (
              enemyComp.archetype === "shielded" &&
              !proj.bypassShield &&
              isBlockedByFrontalShield(
                enemy.rotation,
                segStartX,
                segStartY,
                enemy.pos.x,
                enemy.pos.y,
                bullet.vel.x,
                bullet.vel.y,
              )
            ) {
              enemyComp.shieldFlashTimerSec = 0.14;
              if (enemyComp.currentGraphicName !== "shield_flash") {
                enemyComp.currentGraphicName = "shield_flash";
                enemy.graphics.use("shield_flash");
              }
              this.audio.playShieldBlock();
              if (this.pools) {
                const bounceAngle =
                  bullet.vel.x * bullet.vel.x + bullet.vel.y * bullet.vel.y > 1e-6
                    ? Math.atan2(-bullet.vel.y, -bullet.vel.x)
                    : Math.atan2(segStartY - enemy.pos.y, segStartX - enemy.pos.x);
                for (let i = 0; i < 6; i += 1) {
                  this.pools.spawnHitParticle({
                    x: bx,
                    y: by,
                    directionAngle: bounceAngle,
                    colorHex: "#67e8f9",
                    speed: 255,
                    radius: 3.2,
                    lifetimeSec: 0.24,
                  });
                }
              }
              releaseEntity(bullet);
              break;
            }

            if (!enemyHealth.applyDamage(proj.damage)) {
              continue;
            }
            proj.hitEntityIds.add(enemyComp.instanceId);
            this.audio.playEnemyHit();
            this.state.addIntensity(0.055);

            // Directional knockback + impact particles
            const impactAngle = Math.atan2(bullet.vel.y, bullet.vel.x);
            enemyComp.applyKnockback(impactAngle, proj.knockback);
            if (this.pools) {
              for (let i = 0; i < 6; i += 1) {
                this.pools.spawnHitParticle({
                  x: enemy.pos.x,
                  y: enemy.pos.y,
                  directionAngle: impactAngle,
                  colorHex: proj.amped ? "#fde047" : enemyComp.baseColorHex,
                });
              }
              if (proj.onBeat) {
                for (let i = 0; i < 3; i += 1) {
                  this.pools.spawnHitParticle({
                    x: enemy.pos.x,
                    y: enemy.pos.y,
                    directionAngle: impactAngle + (i - 1) * 0.45,
                    colorHex: "#fde047",
                    speed: 260,
                    radius: 3.6,
                    lifetimeSec: 0.24,
                  });
                }
              }
            }

            if (enemyHealth.isDead) {
              const shooter = this.findPlayerBySlot(players, proj.ownerSlot);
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
                player: shooter,
                playerHealth: shooter?.get(HealthComponent),
                players,
                killerSlot: proj.ownerSlot,
                addKillIntensity: true,
              });
            }

            if (proj.pierceRemaining > 0) {
              proj.pierceRemaining -= 1;
            } else {
              releaseEntity(bullet);
              break;
            }
          }
        }
      } else {
        enemyBulletCount += 1;
        for (const target of alivePlayers) {
          if (!isPlayerAlive(target)) {
            continue;
          }
          const dx = bullet.pos.x - target.pos.x;
          const dy = bullet.pos.y - target.pos.y;
          const hitDist = proj.radius + PLAYER_RADIUS;
          if (dx * dx + dy * dy <= hitDist * hitDist) {
            const targetHealth = target.get(HealthComponent);
            if (!this.state.isGodMode && targetHealth.applyDamage(proj.damage, PLAYER_INVULN_SEC)) {
              handlePlayerDamaged({
                scene: this.scene,
                state: this.state,
                audio: this.audio,
                input: this.input,
                pools: this.pools,
                playerHealth: targetHealth,
                player: target,
                allPlayers: players,
              });
            }
            releaseEntity(bullet);
            break;
          }
        }
      }
    }

    // 2. Stage Hazards (Flame Vents & Boss Mortar Strikes)
    for (const hazardEntity of this.hazardQuery.entities) {
      if (!isLiveActor(hazardEntity)) {
        continue;
      }
      const hazard = hazardEntity;
      const comp = hazardEntity.get(StageHazardComponent);
      comp.remainingSec -= dtSec;

      if (comp.phase === "telegraph") {
        if (comp.remainingSec <= 0) {
          comp.phase = "active";
          comp.remainingSec = comp.activeSec;
          this.audio.playFlameVent();
          const ringColor = comp.kind === "mortar" ? "#ef4444" : "#f97316";
          if (this.pools) {
            this.pools.spawnShockwaveRing(
              hazard.pos.x,
              hazard.pos.y,
              comp.radius,
              ringColor,
              0.28,
              4,
            );
            this.pools.spawnScorchMark(hazard.pos.x, hazard.pos.y, comp.radius * 0.58);
          } else {
            this.scene.add(
              createShockwaveRingEntity(
                hazard.pos.x,
                hazard.pos.y,
                comp.radius,
                ringColor,
                0.28,
                4,
              ),
            );
            this.scene.add(createScorchMarkEntity(hazard.pos.x, hazard.pos.y, comp.radius * 0.58));
          }
          if (comp.kind === "mortar") {
            this.scene.camera.shake(6, 6, 120);
          }
        }
      }

      if (comp.phase === "active") {
        // Damage enemies inside active hazard zone
        for (const entry of enemyEntries) {
          const enemy = entry.actor;
          if (!isLiveEnemyEntry(entry) || comp.damagedEnemyIds.has(entry.comp.instanceId)) {
            continue;
          }
          const dx = enemy.pos.x - hazard.pos.x;
          const dy = enemy.pos.y - hazard.pos.y;
          const maxDist = comp.radius + entry.comp.radius;
          if (dx * dx + dy * dy <= maxDist * maxDist) {
            if (entry.health.applyDamage(comp.enemyDamage)) {
              comp.damagedEnemyIds.add(entry.comp.instanceId);
              const pushAngle = Math.atan2(dy, dx);
              entry.comp.applyKnockback(pushAngle, 220);
              if (entry.health.isDead) {
                let creditPlayer: Actor | undefined;
                let nearestDistSq = Number.POSITIVE_INFINITY;
                for (const candidate of alivePlayers) {
                  if (!isPlayerAlive(candidate)) continue;
                  const cdx = candidate.pos.x - enemy.pos.x;
                  const cdy = candidate.pos.y - enemy.pos.y;
                  const distSq = cdx * cdx + cdy * cdy;
                  if (distSq < nearestDistSq) {
                    nearestDistSq = distSq;
                    creditPlayer = candidate;
                  }
                }
                resolveEnemyDeath({
                  scene: this.scene,
                  state: this.state,
                  audio: this.audio,
                  input: this.input,
                  pools: this.pools,
                  enemy,
                  enemyComp: entry.comp,
                  enemies,
                  props,
                  player: creditPlayer,
                  playerHealth: creditPlayer?.get(HealthComponent),
                  players,
                  killerSlot: creditPlayer ? getPlayerSlot(creditPlayer) : undefined,
                  grantOverdriveCharge: creditPlayer !== undefined,
                  scoreColorHex: "#fb923c",
                });
              }
            }
          }
        }

        // Damage alive players inside active hazard zone (at most once per player per hazard)
        if (!this.state.isGodMode) {
          const playerMaxDist = comp.radius + PLAYER_RADIUS;
          const playerMaxDistSq = playerMaxDist * playerMaxDist;
          for (const target of alivePlayers) {
            if (!isPlayerAlive(target)) {
              continue;
            }
            const targetSlot = getPlayerSlot(target);
            if (comp.damagedPlayerSlots.has(targetSlot)) {
              continue;
            }
            const pdx = target.pos.x - hazard.pos.x;
            const pdy = target.pos.y - hazard.pos.y;
            if (pdx * pdx + pdy * pdy <= playerMaxDistSq) {
              const targetHealth = target.get(HealthComponent);
              if (targetHealth.applyDamage(comp.playerDamage, PLAYER_INVULN_SEC)) {
                comp.damagedPlayerSlots.add(targetSlot);
                handlePlayerDamaged({
                  scene: this.scene,
                  state: this.state,
                  audio: this.audio,
                  input: this.input,
                  pools: this.pools,
                  playerHealth: targetHealth,
                  player: target,
                  allPlayers: players,
                });
              }
            }
          }
        }

        if (comp.remainingSec <= 0) {
          releaseEntity(hazard);
        }
      }
    }

    // 3. Enemy contact damage vs Player + Boss HP/Name/Enrage tracking
    let activeBossHp = 0;
    let activeBossMaxHp = 0;
    let activeBossName = "THE AMP GOLEM";
    let activeBossEnraged = false;
    let activeEnemyCount = 0;

    for (const entry of enemyEntries) {
      const enemy = entry.actor;
      if (!isLiveEnemyEntry(entry)) {
        continue;
      }
      activeEnemyCount += 1;
      const enemyComp = entry.comp;
      const enemyHealth = entry.health;

      if (isBossArchetype(enemyComp.archetype)) {
        activeBossHp = enemyHealth.hp;
        activeBossMaxHp = enemyHealth.maxHp;
        activeBossName =
          enemyComp.archetype === "pyro_rig" ? "THE PYRO STAGE RIG" : "THE AMP GOLEM";
        activeBossEnraged = enemyComp.bossEnraged;
      }

      if (!this.state.isGodMode) {
        const hitDist = enemyComp.radius + PLAYER_RADIUS;
        const hitDistSq = hitDist * hitDist;
        for (const target of alivePlayers) {
          if (!isPlayerAlive(target)) {
            continue;
          }
          const dx = enemy.pos.x - target.pos.x;
          const dy = enemy.pos.y - target.pos.y;
          if (dx * dx + dy * dy <= hitDistSq) {
            const targetHealth = target.get(HealthComponent);
            if (targetHealth.applyDamage(enemyComp.contactDamage, PLAYER_INVULN_SEC)) {
              handlePlayerDamaged({
                scene: this.scene,
                state: this.state,
                audio: this.audio,
                input: this.input,
                pools: this.pools,
                playerHealth: targetHealth,
                player: target,
                allPlayers: players,
              });
            }
          }
        }
      }
    }

    this.state.bossHp = activeBossHp;
    this.state.bossMaxHp = activeBossMaxHp;
    this.state.bossName = activeBossName;
    this.state.bossEnraged = activeBossEnraged;

    // 4. Update reactive metal intensity, overdrive, boss breakdown, and beat phase
    this.state.decayIntensity(dtSec, activeEnemyCount, enemyBulletCount);
    this.audio.setIntensity(this.state.intensity);
    this.audio.setOverdrive(this.state.isOverdrive);
    this.audio.setBossMode(activeBossMaxHp > 0);
    this.state.beatPhase = this.audio.getBeatPhase();
  }

  private triggerAmpPillarArc(
    pillar: Actor,
    propComp: ArenaPropComponent,
    enemyEntries: readonly CachedEnemyEntry[],
    enemies: readonly Actor[],
    props: readonly Actor[],
    player: Actor | undefined,
    playerHealth: HealthComponent | undefined,
    players: readonly Actor[],
    killerSlot: PlayerSlot,
  ): void {
    if (!propComp.triggerOvercharge(AMP_PILLAR_ARC_COOLDOWN_SEC)) {
      return;
    }
    if (propComp.currentGraphicName !== "overcharged") {
      propComp.currentGraphicName = "overcharged";
      pillar.graphics.use("overcharged");
    }
    this.audio.playAmpArc();
    if (this.pools) {
      this.pools.spawnShockwaveRing(
        pillar.pos.x,
        pillar.pos.y,
        AMP_PILLAR_ARC_RADIUS * 0.55,
        "#22d3ee",
        0.26,
        3.5,
      );
    } else {
      this.scene.add(
        createShockwaveRingEntity(
          pillar.pos.x,
          pillar.pos.y,
          AMP_PILLAR_ARC_RADIUS * 0.55,
          "#22d3ee",
          0.26,
          3.5,
        ),
      );
    }

    const maxDistSq = AMP_PILLAR_ARC_RADIUS * AMP_PILLAR_ARC_RADIUS;
    const targets = this.arcTopEntriesScratch;
    const targetDistSq = this.arcTopDistSqScratch;
    targets.length = 0;
    targetDistSq.length = 0;
    for (const entry of enemyEntries) {
      if (!isLiveEnemyEntry(entry)) continue;
      const dx = entry.actor.pos.x - pillar.pos.x;
      const dy = entry.actor.pos.y - pillar.pos.y;
      const distSq = dx * dx + dy * dy;
      if (distSq > maxDistSq) continue;
      let insertIdx = targets.length;
      while (insertIdx > 0 && distSq < (targetDistSq[insertIdx - 1] ?? Number.POSITIVE_INFINITY)) {
        insertIdx -= 1;
      }
      if (insertIdx < AMP_PILLAR_ARC_MAX_TARGETS) {
        targets.splice(insertIdx, 0, entry);
        targetDistSq.splice(insertIdx, 0, distSq);
        if (targets.length > AMP_PILLAR_ARC_MAX_TARGETS) {
          targets.pop();
          targetDistSq.pop();
        }
      }
    }

    for (const entry of targets) {
      const target = entry.actor;
      if (!isLiveEnemyEntry(entry)) continue;
      if (this.pools) {
        this.pools.spawnBeamTrail(
          pillar.pos.x,
          pillar.pos.y,
          target.pos.x,
          target.pos.y,
          "#22d3ee",
          6,
          0.18,
        );
      } else {
        this.scene.add(
          createBeamTrailEntity(
            pillar.pos.x,
            pillar.pos.y,
            target.pos.x,
            target.pos.y,
            "#22d3ee",
            6,
            0.18,
          ),
        );
      }
      if (entry.health.applyDamage(AMP_PILLAR_ARC_DAMAGE)) {
        const pushAngle = Math.atan2(target.pos.y - pillar.pos.y, target.pos.x - pillar.pos.x);
        entry.comp.applyKnockback(pushAngle, 240);
        if (this.pools) {
          for (let i = 0; i < 4; i += 1) {
            this.pools.spawnHitParticle({
              x: target.pos.x,
              y: target.pos.y,
              directionAngle: pushAngle,
              colorHex: "#67e8f9",
              speed: 240,
              radius: 3.2,
              lifetimeSec: 0.22,
            });
          }
        }
        if (entry.health.isDead) {
          resolveEnemyDeath({
            scene: this.scene,
            state: this.state,
            audio: this.audio,
            input: this.input,
            pools: this.pools,
            enemy: target,
            enemyComp: entry.comp,
            enemies,
            props,
            player,
            playerHealth,
            players,
            killerSlot,
            scoreColorHex: "#67e8f9",
            scoreSize: 17,
          });
        }
      }
    }

    if (targets.length > 0) {
      if (this.pools) {
        this.pools.spawnFloatingText(
          pillar.pos.x,
          pillar.pos.y - 34,
          `AMP ARC x${String(targets.length)}!`,
          "#67e8f9",
          19,
          0.85,
        );
      } else {
        this.scene.add(
          createFloatingTextEntity(
            pillar.pos.x,
            pillar.pos.y - 34,
            `AMP ARC x${String(targets.length)}!`,
            "#67e8f9",
            19,
            0.85,
          ),
        );
      }
      this.state.addIntensity(0.14);
    }
    targets.length = 0;
    targetDistSq.length = 0;
  }
}
