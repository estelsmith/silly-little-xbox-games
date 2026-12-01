import { Actor, System, SystemType, vec, type Query, type Scene, type World } from "excalibur";
import { EnemyComponent } from "../components/enemyComponent.ts";
import { SpawnTelegraphComponent } from "../components/spawnTelegraphComponent.ts";
import { WAVE_BREATHER_SEC, type EnemyArchetype } from "../config.ts";
import { createEnemyEntity } from "../entities/enemyEntity.ts";
import { createSpawnTelegraphEntity } from "../entities/spawnTelegraphEntity.ts";
import {
  buildWaveRoster,
  pickEdgeSpawnPoint,
  type MatchState,
} from "../state/matchState.ts";

export class SpawnWaveSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly enemyQuery: Query<typeof EnemyComponent>;
  private readonly telegraphQuery: Query<typeof SpawnTelegraphComponent>;

  private pendingSpawns: EnemyArchetype[] = [];
  private spawnIntervalSec = 0.75;
  private spawnTimerSec = 0;
  private waveBreatherTimerSec = 0.8;

  constructor(
    world: World,
    private readonly scene: Scene,
    private readonly state: MatchState,
  ) {
    super();
    this.enemyQuery = world.query([EnemyComponent]);
    this.telegraphQuery = world.query([SpawnTelegraphComponent]);
  }

  reset(): void {
    this.pendingSpawns = [];
    this.spawnIntervalSec = 0.75;
    this.spawnTimerSec = 0;
    this.waveBreatherTimerSec = 0.8;
  }

  jumpToWave(wave: number): void {
    const safeWave = Math.max(1, Math.floor(wave));
    for (const entity of this.enemyQuery.entities) {
      entity.kill();
    }
    for (const entity of this.telegraphQuery.entities) {
      entity.kill();
    }
    this.state.wave = safeWave;
    this.pendingSpawns = buildWaveRoster(safeWave);
    this.spawnIntervalSec = Math.max(0.32, 0.82 - safeWave * 0.05);
    this.spawnTimerSec = 0.05;
    this.waveBreatherTimerSec = WAVE_BREATHER_SEC;
    this.state.enemiesRemainingInWave = this.pendingSpawns.length;
  }

  override onUpdate(elapsedMs: number): void {
    if (this.state.isSimulationHalted) {
      return;
    }

    const dtSec = elapsedMs / 1000;

    // 1. Update active edge spawn telegraphs
    for (const entity of this.telegraphQuery.entities) {
      if (!(entity instanceof Actor)) {
        continue;
      }
      const indicator = entity;
      const telegraph = entity.get(SpawnTelegraphComponent);
      telegraph.remainingSec -= dtSec;

      const progress = 1 - Math.max(0, telegraph.remainingSec) / telegraph.totalSec;
      const pulse = 0.75 + Math.sin(progress * Math.PI * 8) * 0.25;
      indicator.scale = vec(pulse, pulse);

      if (telegraph.remainingSec <= 0) {
        this.scene.add(createEnemyEntity(telegraph.archetype, indicator.pos.x, indicator.pos.y));
        indicator.kill();
      }
    }

    // 2. Drain pending spawns for the current wave
    if (this.pendingSpawns.length > 0) {
      this.spawnTimerSec -= dtSec;
      if (this.spawnTimerSec <= 0) {
        const nextArchetype = this.pendingSpawns.shift();
        if (nextArchetype) {
          const point = pickEdgeSpawnPoint();
          this.scene.add(createSpawnTelegraphEntity(nextArchetype, point.x, point.y));
          this.state.addIntensity(0.05);
        }
        this.spawnTimerSec = this.spawnIntervalSec;
      }
    }

    // 3. Check if wave is cleared and start next wave after breather
    const activeCount = this.enemyQuery.entities.length + this.telegraphQuery.entities.length;
    this.state.enemiesRemainingInWave = activeCount + this.pendingSpawns.length;

    if (this.state.enemiesRemainingInWave === 0) {
      this.waveBreatherTimerSec -= dtSec;
      if (this.waveBreatherTimerSec <= 0) {
        this.state.wave += 1;
        this.pendingSpawns = buildWaveRoster(this.state.wave);
        this.spawnIntervalSec = Math.max(0.32, 0.82 - this.state.wave * 0.05);
        this.spawnTimerSec = 0.2;
        this.waveBreatherTimerSec = WAVE_BREATHER_SEC;
        this.state.enemiesRemainingInWave = this.pendingSpawns.length;
      }
    }
  }
}
