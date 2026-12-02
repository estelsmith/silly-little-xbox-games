import {
  ARENA_HEIGHT,
  ARENA_MARGIN,
  ARENA_WIDTH,
  PICKUP_DROP_CHANCE,
  type EnemyArchetype,
} from "../config.ts";

export type PickupKind = "health" | "grenade";

export interface SpawnEdgePoint {
  readonly x: number;
  readonly y: number;
  readonly edge: "top" | "bottom" | "left" | "right";
}

export class MatchState {
  score = 0;
  wave = 0;
  enemiesRemainingInWave = 0;
  intensity = 0;
  isPaused = false;
  isGameOver = false;
  isSimFrozen = false;
  isGodMode = false;
  inputConsumedThisFrame = false;

  get isSimulationHalted(): boolean {
    return this.isPaused || this.isGameOver || this.isSimFrozen;
  }

  addIntensity(amount: number): void {
    this.intensity = Math.max(0, Math.min(1, this.intensity + amount));
  }

  decayIntensity(dtSec: number, activeEnemies: number, enemyBullets: number): void {
    const activityFloor = Math.min(0.85, activeEnemies * 0.055 + enemyBullets * 0.035);
    if (this.intensity > activityFloor) {
      this.intensity = Math.max(activityFloor, this.intensity - dtSec * 0.22);
    } else {
      this.intensity = Math.min(activityFloor, this.intensity + dtSec * 0.45);
    }
  }

  reset(): void {
    this.score = 0;
    this.wave = 0;
    this.enemiesRemainingInWave = 0;
    this.intensity = 0;
    this.isPaused = false;
    this.isGameOver = false;
    this.isSimFrozen = false;
    this.isGodMode = false;
    this.inputConsumedThisFrame = false;
  }
}

export function buildWaveRoster(wave: number): EnemyArchetype[] {
  const safeWave = Math.max(1, Math.floor(wave));
  const totalCount = 4 + safeWave * 2;
  const roster: EnemyArchetype[] = [];

  for (let i = 0; i < totalCount; i += 1) {
    if (safeWave >= 4 && i % 6 === 5) {
      roster.push("brute");
    } else if (safeWave >= 3 && i % 4 === 3) {
      roster.push("spreader");
    } else if (safeWave >= 2 && i % 3 === 2) {
      roster.push("shooter");
    } else {
      roster.push("rusher");
    }
  }

  return roster;
}

export function computeGrenadeBlinkRateHz(remainingFuseSec: number, totalFuseSec: number): number {
  const progress = Math.max(0, Math.min(1, 1 - remainingFuseSec / Math.max(0.01, totalFuseSec)));
  // Starts at ~3 Hz and accelerates up to ~18 Hz right before detonation
  return 3 + progress * progress * 15;
}

export function rollPickupDrop(rng: () => number = Math.random): PickupKind | null {
  if (rng() >= PICKUP_DROP_CHANCE) {
    return null;
  }
  return rng() < 0.55 ? "health" : "grenade";
}

export function pickEdgeSpawnPoint(rng: () => number = Math.random): SpawnEdgePoint {
  const edgeIndex = Math.floor(rng() * 4);
  const pad = ARENA_MARGIN + 20;

  switch (edgeIndex) {
    case 0:
      return {
        x: pad + rng() * (ARENA_WIDTH - pad * 2),
        y: ARENA_MARGIN,
        edge: "top",
      };
    case 1:
      return {
        x: pad + rng() * (ARENA_WIDTH - pad * 2),
        y: ARENA_HEIGHT - ARENA_MARGIN,
        edge: "bottom",
      };
    case 2:
      return {
        x: ARENA_MARGIN,
        y: pad + rng() * (ARENA_HEIGHT - pad * 2),
        edge: "left",
      };
    default:
      return {
        x: ARENA_WIDTH - ARENA_MARGIN,
        y: pad + rng() * (ARENA_HEIGHT - pad * 2),
        edge: "right",
      };
  }
}
