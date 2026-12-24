import { Actor, System, SystemType, vec, type Query, type Scene, type World } from "excalibur";
import type { MetalAudioEngine } from "../audio/metalAudio.ts";
import { ArenaPropComponent } from "../components/arenaPropComponent.ts";
import { EnemyComponent } from "../components/enemyComponent.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { PlayerComponent } from "../components/playerComponent.ts";
import { isLiveActor, releaseEntity } from "../../../shared/poolable.ts";
import { SpawnTelegraphComponent } from "../components/spawnTelegraphComponent.ts";
import { StageHazardComponent } from "../components/stageHazardComponent.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import {
  ALL_WEAPON_IDS,
  ARENA_HEIGHT,
  ARENA_WIDTH,
  COOP_BOSS_HP_MULT,
  COOP_REVIVE_INVULN_SEC,
  COOP_WAVE_CLEAR_REVIVE_HP_RATIO,
  ENEMY_STATS,
  PYRO_BARREL_SLOTS,
  STAGE_FLAME_VENT_SLOTS,
  WAVE_BREATHER_SEC,
  WEAPON_STATS,
  isBossArchetype,
  type EnemyArchetype,
} from "../config.ts";
import { createPyroBarrelEntity } from "../entities/arenaPropEntity.ts";
import { createEnemyEntity } from "../entities/enemyEntity.ts";
import {
  createFloatingTextEntity,
  createWeaponFloatingTextEntity,
} from "../entities/floatingTextEntity.ts";
import { createSpawnTelegraphEntity } from "../entities/spawnTelegraphEntity.ts";
import { createStageHazardEntity } from "../entities/stageHazardEntity.ts";
import { MAX_POOL_ENEMIES_PER_TYPE, type RiffEntityPools } from "../scene/entityPools.ts";
import {
  buildWaveRoster,
  pickEdgeSpawnPoint,
  pickWaveMutator,
  WAVE_MUTATORS,
  type MatchState,
  type WaveMutatorId,
} from "../state/matchState.ts";
import { ENCORE_PERKS } from "../state/perks.ts";
import { clearPlayerTransientCombatState } from "./arenaCollision.ts";

export interface SpawnWaveCallbacks {
  readonly audio?: MetalAudioEngine;
  readonly onOfferEncorePerk?: () => void;
}

export class SpawnWaveSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly enemyQuery: Query<typeof EnemyComponent>;
  private readonly telegraphQuery: Query<typeof SpawnTelegraphComponent>;
  private readonly hazardQuery: Query<typeof StageHazardComponent>;
  private readonly propQuery: Query<typeof ArenaPropComponent>;
  private readonly playerQuery: Query<typeof WeaponComponent>;

  private pendingSpawns: EnemyArchetype[] = [];
  private spawnIntervalSec = 0.75;
  private spawnTimerSec = 0;
  private waveBreatherTimerSec = 0.8;
  private waveClearedAnnounced = false;
  private perkOfferedForWave = 0;
  private flameVentTimerSec = 3.5;
  private flameVentSlotIndex = 0;

  constructor(
    world: World,
    private readonly scene: Scene,
    private readonly state: MatchState,
    private readonly callbacks: SpawnWaveCallbacks = {},
    private readonly pools?: RiffEntityPools,
  ) {
    super();
    this.enemyQuery = world.query([EnemyComponent]);
    this.telegraphQuery = world.query([SpawnTelegraphComponent]);
    this.hazardQuery = world.query([StageHazardComponent]);
    this.propQuery = world.query([ArenaPropComponent]);
    this.playerQuery = world.query([WeaponComponent]);
  }

  reset(): void {
    this.pendingSpawns = [];
    this.spawnIntervalSec = 0.75;
    this.spawnTimerSec = 0;
    this.waveBreatherTimerSec = 0.8;
    this.waveClearedAnnounced = false;
    this.perkOfferedForWave = 0;
    this.flameVentTimerSec = 3.5;
    this.flameVentSlotIndex = 0;
  }

  jumpToWave(
    wave: number,
    options: {
      readonly mutatorOverride?: WaveMutatorId | null;
      readonly announceMutator?: boolean;
    } = {},
  ): void {
    const safeWave = Math.max(1, Math.floor(wave));
    for (const entity of this.enemyQuery.entities) {
      if (isLiveActor(entity)) {
        releaseEntity(entity);
      }
    }
    for (const entity of this.telegraphQuery.entities) {
      if (isLiveActor(entity)) {
        releaseEntity(entity);
      }
    }
    for (const entity of this.hazardQuery.entities) {
      if (isLiveActor(entity)) {
        releaseEntity(entity);
      }
    }
    this.state.bossHp = 0;
    this.state.bossMaxHp = 0;
    this.state.bossEnraged = false;
    this.callbacks.audio?.setBossMode(false);
    const mutator =
      options.mutatorOverride !== undefined
        ? options.mutatorOverride
          ? WAVE_MUTATORS[options.mutatorOverride]
          : null
        : pickWaveMutator(safeWave);
    this.state.wave = safeWave;
    this.state.activeMutator = mutator;
    this.pendingSpawns = buildWaveRoster(safeWave, mutator?.id, this.state.playerCount);
    const baseInterval = Math.max(0.32, 0.82 - safeWave * 0.05);
    this.spawnIntervalSec = Math.max(0.24, baseInterval * (mutator?.spawnIntervalMultiplier ?? 1));
    this.spawnTimerSec = 0.05;
    this.waveBreatherTimerSec = WAVE_BREATHER_SEC;
    this.waveClearedAnnounced = false;
    this.perkOfferedForWave = safeWave - 1;
    this.flameVentTimerSec = mutator?.id === "pyro_show" ? 2.2 : 4.0;
    this.state.enemiesRemainingInWave = this.pendingSpawns.length;
    this.unlockWeaponsForWave(safeWave, false);
    this.refreshPyroBarrels(mutator?.id === "pyro_show" ? 4 : 3);

    if (options.announceMutator && mutator) {
      this.spawnText(
        ARENA_WIDTH / 2,
        ARENA_HEIGHT / 2 - 90,
        mutator.title,
        mutator.colorHex,
        24,
        1.6,
      );
    }
  }

  startMutatorWave(mutatorId: WaveMutatorId): void {
    const targetWave = mutatorId === "mosh_pit" ? 6 : mutatorId === "pyro_show" ? 8 : 12;
    this.jumpToWave(targetWave, { mutatorOverride: mutatorId, announceMutator: true });
  }

  override onUpdate(elapsedMs: number): void {
    if (this.state.isSimulationHalted) {
      return;
    }

    const dtSec = elapsedMs / 1000;

    // 1. Update active edge spawn telegraphs
    for (const entity of this.telegraphQuery.entities) {
      if (!isLiveActor(entity)) {
        continue;
      }
      const indicator = entity;
      const telegraph = entity.get(SpawnTelegraphComponent);
      telegraph.remainingSec -= dtSec;

      const progress = 1 - Math.max(0, telegraph.remainingSec) / telegraph.totalSec;
      const pulse = 0.75 + Math.sin(progress * Math.PI * 8) * 0.25;
      indicator.scale.setTo(pulse, pulse);

      if (telegraph.remainingSec <= 0) {
        let hpOverride: number | undefined;
        if (isBossArchetype(telegraph.archetype)) {
          const baseBossHp =
            ENEMY_STATS[telegraph.archetype].hp + Math.max(0, this.state.wave - 5) * 90;
          hpOverride =
            this.state.playerCount === 2 ? Math.round(baseBossHp * COOP_BOSS_HP_MULT) : baseBossHp;
        }
        const spawnX = indicator.pos.x;
        const spawnY = indicator.pos.y;
        const spawnArchetype = telegraph.archetype;
        releaseEntity(indicator);
        if (this.pools) {
          this.pools.spawnEnemy(spawnArchetype, spawnX, spawnY, hpOverride);
        } else {
          this.scene.add(createEnemyEntity(spawnArchetype, spawnX, spawnY, hpOverride));
        }
      }
    }

    // 2. Drain pending spawns for the current wave (pausing while next archetype is at cap)
    if (this.pendingSpawns.length > 0) {
      this.spawnTimerSec -= dtSec;
      if (this.spawnTimerSec <= 0) {
        const peekArchetype = this.pendingSpawns[0];
        if (peekArchetype && this.countActiveOfType(peekArchetype) >= MAX_POOL_ENEMIES_PER_TYPE) {
          this.spawnTimerSec = 0;
        } else {
          const nextArchetype = this.pendingSpawns.shift();
          if (nextArchetype) {
            const isBoss = isBossArchetype(nextArchetype);
            const point = isBoss
              ? { x: ARENA_WIDTH / 2, y: 120, edge: "top" as const }
              : pickEdgeSpawnPoint();
            if (this.pools) {
              this.pools.spawnTelegraph(nextArchetype, point.x, point.y);
            } else {
              this.scene.add(createSpawnTelegraphEntity(nextArchetype, point.x, point.y));
            }
            this.state.addIntensity(isBoss ? 0.35 : 0.05);
          }
          this.spawnTimerSec = this.spawnIntervalSec;
        }
      }
    }

    // 3. Check if wave is cleared and start next wave after breather
    let activeCount = 0;
    for (const entity of this.enemyQuery.entities) {
      if (isLiveActor(entity)) activeCount += 1;
    }
    for (const entity of this.telegraphQuery.entities) {
      if (isLiveActor(entity)) activeCount += 1;
    }
    this.state.enemiesRemainingInWave = activeCount + this.pendingSpawns.length;

    // 4. Beat-synced Stage-Edge Pyrotechnic Flame Vents on Wave 4+
    if (this.state.wave >= 4 && this.state.enemiesRemainingInWave > 0) {
      this.flameVentTimerSec -= dtSec;
      const onBeat = this.callbacks.audio?.isOnBeat() ?? true;
      if (this.flameVentTimerSec <= 0 && (onBeat || this.flameVentTimerSec <= -0.35)) {
        const totalSlots = STAGE_FLAME_VENT_SLOTS.length;
        const slotA = STAGE_FLAME_VENT_SLOTS[this.flameVentSlotIndex % totalSlots];
        const slotB =
          STAGE_FLAME_VENT_SLOTS[
            (this.flameVentSlotIndex + Math.floor(totalSlots / 2)) % totalSlots
          ];
        if (slotA) {
          if (this.pools) {
            this.pools.spawnStageHazard("flame_vent", slotA.x, slotA.y);
          } else {
            this.scene.add(createStageHazardEntity("flame_vent", slotA.x, slotA.y));
          }
        }
        if (slotB) {
          if (this.pools) {
            this.pools.spawnStageHazard("flame_vent", slotB.x, slotB.y);
          } else {
            this.scene.add(createStageHazardEntity("flame_vent", slotB.x, slotB.y));
          }
        }
        this.flameVentSlotIndex = (this.flameVentSlotIndex + 1) % totalSlots;
        this.flameVentTimerSec = this.state.activeMutator?.id === "pyro_show" ? 3.2 : 5.4;
      }
    }

    if (this.state.enemiesRemainingInWave === 0) {
      // Announce wave clear bonus & offer Encore Perk every 2 waves
      if (this.state.wave > 0 && !this.waveClearedAnnounced) {
        this.waveClearedAnnounced = true;
        const clearBonus = this.state.addScore(this.state.wave * 250, true);
        this.state.persistRecord();
        this.callbacks.audio?.playWaveClear();
        this.spawnText(
          ARENA_WIDTH / 2,
          ARENA_HEIGHT / 2 - 70,
          `WAVE ${String(this.state.wave)} CLEAR! +${String(clearBonus)}`,
          "#4ade80",
          26,
          1.4,
        );

        // Auto-revive any downed co-op teammate at 50% HP on wave clear
        this.reviveDownedPlayersOnWaveClear();

        const anyPlayerCanPickPerk =
          this.state.ownedPerks.size < ENCORE_PERKS.length ||
          (this.state.playerCount === 2 && this.state.p2OwnedPerks.size < ENCORE_PERKS.length);

        if (
          this.state.wave % 2 === 0 &&
          this.perkOfferedForWave < this.state.wave &&
          anyPlayerCanPickPerk &&
          this.callbacks.onOfferEncorePerk
        ) {
          this.perkOfferedForWave = this.state.wave;
          this.callbacks.onOfferEncorePerk();
          return;
        }
      }

      this.waveBreatherTimerSec -= dtSec;
      if (this.waveBreatherTimerSec <= 0) {
        this.state.wave += 1;
        const mutator = pickWaveMutator(this.state.wave);
        this.state.activeMutator = mutator;
        this.pendingSpawns = buildWaveRoster(this.state.wave, mutator?.id, this.state.playerCount);
        const baseInterval = Math.max(0.32, 0.82 - this.state.wave * 0.05);
        this.spawnIntervalSec = Math.max(
          0.24,
          baseInterval * (mutator?.spawnIntervalMultiplier ?? 1),
        );
        this.spawnTimerSec = 0.2;
        this.waveBreatherTimerSec = WAVE_BREATHER_SEC;
        this.waveClearedAnnounced = false;
        this.flameVentTimerSec = mutator?.id === "pyro_show" ? 2.2 : 4.2;
        this.state.enemiesRemainingInWave = this.pendingSpawns.length;

        this.unlockWeaponsForWave(this.state.wave, true);
        this.refreshPyroBarrels(mutator?.id === "pyro_show" ? 4 : 3);

        if (this.state.wave % 5 === 0) {
          this.callbacks.audio?.playBossIntro();
          const bossBanner =
            this.state.wave % 10 === 0
              ? "BOSS WAVE: THE PYRO STAGE RIG!"
              : "BOSS WAVE: THE AMP GOLEM!";
          this.spawnText(ARENA_WIDTH / 2, ARENA_HEIGHT / 2 - 90, bossBanner, "#ef4444", 28, 1.6);
        } else if (mutator) {
          this.spawnText(
            ARENA_WIDTH / 2,
            ARENA_HEIGHT / 2 - 90,
            mutator.title,
            mutator.colorHex,
            24,
            1.6,
          );
        }
      }
    }
  }

  private countActiveOfType(archetype: EnemyArchetype): number {
    let count = 0;
    for (const entity of this.enemyQuery.entities) {
      if (isLiveActor(entity) && entity.get(EnemyComponent).archetype === archetype) {
        count += 1;
      }
    }
    for (const entity of this.telegraphQuery.entities) {
      if (isLiveActor(entity) && entity.get(SpawnTelegraphComponent).archetype === archetype) {
        count += 1;
      }
    }
    return count;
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

  private reviveDownedPlayersOnWaveClear(): void {
    for (const entity of this.playerQuery.entities) {
      if (!isLiveActor(entity) || !entity.has(PlayerComponent) || !entity.has(HealthComponent)) {
        continue;
      }
      const playerComp = entity.get(PlayerComponent);
      if (!playerComp.isDowned) {
        continue;
      }
      const health = entity.get(HealthComponent);
      const weapon = entity.get(WeaponComponent);
      playerComp.lifeState = "alive";
      playerComp.reviveProgressSec = 0;
      clearPlayerTransientCombatState(entity);
      health.hp = Math.max(1, Math.round(health.maxHp * COOP_WAVE_CLEAR_REVIVE_HP_RATIO));
      health.invulnerableTimerSec = COOP_REVIVE_INVULN_SEC;
      if (playerComp.currentGraphicName !== weapon.weaponId) {
        playerComp.currentGraphicName = weapon.weaponId;
        entity.graphics.use(weapon.weaponId);
      }
      this.spawnText(entity.pos.x, entity.pos.y - 34, "ENCORE REVIVE!", "#4ade80", 20, 1.2);
    }
  }

  private unlockWeaponsForWave(wave: number, announce: boolean): void {
    const livePlayers: Actor[] = [];
    for (const e of this.playerQuery.entities) {
      if (isLiveActor(e)) {
        livePlayers.push(e);
      }
    }
    if (livePlayers.length === 0) {
      return;
    }
    for (const id of ALL_WEAPON_IDS) {
      const stats = WEAPON_STATS[id];
      if (wave < stats.unlockWave) {
        continue;
      }
      let newlyUnlocked = false;
      for (const player of livePlayers) {
        const weapon = player.get(WeaponComponent);
        if (weapon.unlockWeapon(id)) {
          newlyUnlocked = true;
        }
      }
      if (newlyUnlocked && announce && id !== "pistol") {
        if (this.pools) {
          this.pools.spawnWeaponCallout(
            ARENA_WIDTH / 2,
            ARENA_HEIGHT / 2 - 115,
            id,
            `NEW WEAPON: ${stats.name}`,
            stats.colorHex,
            22,
            1.6,
          );
        } else {
          this.scene.add(
            createWeaponFloatingTextEntity(
              ARENA_WIDTH / 2,
              ARENA_HEIGHT / 2 - 115,
              id,
              `NEW WEAPON: ${stats.name}`,
              stats.colorHex,
              22,
              1.6,
            ),
          );
        }
      }
    }
  }

  private refreshPyroBarrels(maxBarrels = 3): void {
    const existingBarrels = this.propQuery.entities.filter(
      (e): e is Actor =>
        e instanceof Actor && !e.isKilled && e.get(ArenaPropComponent).kind === "barrel",
    );
    if (existingBarrels.length >= maxBarrels) {
      return;
    }

    for (const slot of PYRO_BARREL_SLOTS) {
      if (existingBarrels.length >= maxBarrels) {
        break;
      }
      const occupied = existingBarrels.some((b) => b.pos.distance(vec(slot.x, slot.y)) < 40);
      if (!occupied) {
        const barrel = createPyroBarrelEntity(slot.x, slot.y);
        this.scene.add(barrel);
        existingBarrels.push(barrel);
      }
    }
  }
}
