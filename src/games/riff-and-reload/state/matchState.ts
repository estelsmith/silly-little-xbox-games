import {
  ARENA_HEIGHT,
  ARENA_MARGIN,
  ARENA_WIDTH,
  COMBO_DECAY_SEC,
  OVERDRIVE_THRESHOLD,
  PICKUP_DROP_CHANCE,
  type EnemyArchetype,
} from "../config.ts";
import { loadHighScoreRecord, saveHighScoreRecord } from "./highScore.ts";
import type { EncorePerkDefinition, EncorePerkId } from "./perks.ts";

export type PickupKind = "health" | "grenade" | "weapon";

export interface SpawnEdgePoint {
  readonly x: number;
  readonly y: number;
  readonly edge: "top" | "bottom" | "left" | "right";
}

export interface ComboTierInfo {
  readonly rank: string;
  readonly colorHex: string;
}

export function computeComboMultiplier(combo: number): number {
  if (combo >= 24) return 8;
  if (combo >= 16) return 6;
  if (combo >= 10) return 4;
  if (combo >= 6) return 3;
  if (combo >= 3) return 2;
  return 1;
}

export function getComboTierInfo(multiplier: number): ComboTierInfo {
  if (multiplier >= 8) return { rank: "METAL GOD", colorHex: "#e879f9" };
  if (multiplier >= 6) return { rank: "FACE MELTER", colorHex: "#f43f5e" };
  if (multiplier >= 4) return { rank: "SHREDDING", colorHex: "#f97316" };
  if (multiplier >= 3) return { rank: "RIFFING", colorHex: "#fb923c" };
  if (multiplier >= 2) return { rank: "AMPED", colorHex: "#fde047" };
  return { rank: "STREAK", colorHex: "#38bdf8" };
}

export class MatchState {
  score = 0;
  bestScore = 0;
  bestWave = 0;
  wave = 0;
  enemiesRemainingInWave = 0;
  intensity = 0;
  overdriveCharge = 0;
  combo = 0;
  comboTimerSec = 0;
  comboPopTimerSec = 0;
  private pendingTierUpMultiplier: number | null = null;
  killsSinceHeal = 0;
  hitstopTimerSec = 0;
  beatPhase = 0;
  bossHp = 0;
  bossMaxHp = 0;
  isPaused = false;
  isGameOver = false;
  isSimFrozen = false;
  isDebugPanelPaused = false;
  isGodMode = false;
  isChoosingPerk = false;
  perkChoices: EncorePerkDefinition[] = [];
  selectedPerkIndex = 0;
  perkSelectLockoutSec = 0;
  selectedOverlayButtonIndex = 0;
  readonly ownedPerks = new Set<EncorePerkId>();
  inputConsumedThisFrame = false;

  constructor() {
    const record = loadHighScoreRecord();
    this.bestScore = record.bestScore;
    this.bestWave = record.bestWave;
  }

  get isSimulationHalted(): boolean {
    return (
      this.isPaused ||
      this.isGameOver ||
      this.isSimFrozen ||
      this.isDebugPanelPaused ||
      this.isChoosingPerk ||
      this.hitstopTimerSec > 0
    );
  }

  get isOverdrive(): boolean {
    return this.intensity >= OVERDRIVE_THRESHOLD;
  }

  get isAmpBlastReady(): boolean {
    return this.overdriveCharge >= 1;
  }

  get comboMultiplier(): number {
    const base = computeComboMultiplier(this.combo);
    return this.isOverdrive ? Math.min(8, base * 2) : base;
  }

  hasPerk(id: EncorePerkId): boolean {
    return this.ownedPerks.has(id);
  }

  addScore(basePoints: number, useCombo = true): number {
    const gained = Math.round(basePoints * (useCombo ? this.comboMultiplier : 1));
    this.score += gained;
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
    }
    return gained;
  }

  registerKill(
    basePoints: number,
    grantOverdriveCharge = true,
  ): {
    readonly pointsAwarded: number;
    readonly shouldVampHeal: boolean;
    readonly tierUpMultiplier: number | null;
  } {
    const prevMultiplier = this.comboMultiplier;
    const pointsAwarded = this.addScore(basePoints, true);
    this.combo += 1;
    this.comboTimerSec = COMBO_DECAY_SEC;
    const nextMultiplier = this.comboMultiplier;
    let tierUpMultiplier: number | null = null;
    if (nextMultiplier > prevMultiplier) {
      this.comboPopTimerSec = 0.4;
      this.pendingTierUpMultiplier = nextMultiplier;
      tierUpMultiplier = nextMultiplier;
    } else {
      this.comboPopTimerSec = Math.max(this.comboPopTimerSec, 0.2);
    }

    if (grantOverdriveCharge) {
      const chargeStep = this.hasPerk("amp_surge") ? 0.11 : 0.08;
      this.addOverdriveCharge(chargeStep);
    }

    let shouldVampHeal = false;
    if (this.hasPerk("vampiric_riff")) {
      this.killsSinceHeal += 1;
      if (this.killsSinceHeal >= 4) {
        this.killsSinceHeal = 0;
        shouldVampHeal = true;
      }
    }
    return { pointsAwarded, shouldVampHeal, tierUpMultiplier };
  }

  consumeTierUpMultiplier(): number | null {
    const value = this.pendingTierUpMultiplier;
    this.pendingTierUpMultiplier = null;
    return value;
  }

  resetCombo(): void {
    this.combo = 0;
    this.comboTimerSec = 0;
    this.comboPopTimerSec = 0;
    this.pendingTierUpMultiplier = null;
  }

  tickCombo(dtSec: number): void {
    if (this.comboPopTimerSec > 0) {
      this.comboPopTimerSec = Math.max(0, this.comboPopTimerSec - dtSec);
    }
    if (this.comboTimerSec > 0) {
      this.comboTimerSec = Math.max(0, this.comboTimerSec - dtSec);
      if (this.comboTimerSec === 0) {
        this.combo = 0;
      }
    }
  }

  addOverdriveCharge(amount: number): void {
    this.overdriveCharge = Math.max(0, Math.min(1, this.overdriveCharge + amount));
  }

  consumeAmpBlast(): boolean {
    if (this.overdriveCharge < 1) {
      return false;
    }
    this.overdriveCharge = 0;
    return true;
  }

  triggerHitstop(durationSec: number): void {
    this.hitstopTimerSec = Math.max(this.hitstopTimerSec, durationSec);
  }

  persistRecord(): void {
    const saved = saveHighScoreRecord(this.score, this.wave);
    this.bestScore = saved.bestScore;
    this.bestWave = saved.bestWave;
  }

  addIntensity(amount: number): void {
    this.intensity = Math.max(0, Math.min(1, this.intensity + amount));
  }

  decayIntensity(dtSec: number, activeEnemies: number, enemyBullets: number): void {
    const activityFloor = Math.min(0.85, activeEnemies * 0.055 + enemyBullets * 0.035);
    if (this.intensity > activityFloor) {
      this.intensity = Math.max(activityFloor, this.intensity - dtSec * 0.2);
    } else {
      this.intensity = Math.min(activityFloor, this.intensity + dtSec * 0.45);
    }
  }

  reset(): void {
    const record = loadHighScoreRecord();
    this.bestScore = record.bestScore;
    this.bestWave = record.bestWave;
    this.score = 0;
    this.wave = 0;
    this.enemiesRemainingInWave = 0;
    this.intensity = 0;
    this.overdriveCharge = 0;
    this.combo = 0;
    this.comboTimerSec = 0;
    this.comboPopTimerSec = 0;
    this.pendingTierUpMultiplier = null;
    this.killsSinceHeal = 0;
    this.hitstopTimerSec = 0;
    this.beatPhase = 0;
    this.bossHp = 0;
    this.bossMaxHp = 0;
    this.isPaused = false;
    this.isGameOver = false;
    this.isSimFrozen = false;
    this.isDebugPanelPaused = false;
    this.isGodMode = false;
    this.isChoosingPerk = false;
    this.perkChoices = [];
    this.selectedPerkIndex = 0;
    this.perkSelectLockoutSec = 0;
    this.selectedOverlayButtonIndex = 0;
    this.ownedPerks.clear();
    this.inputConsumedThisFrame = false;
  }
}

export function buildWaveRoster(wave: number): EnemyArchetype[] {
  const safeWave = Math.max(1, Math.floor(wave));
  const isBossWave = safeWave % 5 === 0;
  const totalCount = isBossWave ? 4 + Math.floor(safeWave * 1.1) : 4 + safeWave * 2;
  const roster: EnemyArchetype[] = [];

  if (isBossWave) {
    roster.push("boss");
  }

  for (let i = 0; i < totalCount; i += 1) {
    if (safeWave >= 4 && i % 6 === 5) {
      roster.push("brute");
    } else if (safeWave >= 4 && i % 7 === 4) {
      roster.push("shielded");
    } else if (safeWave >= 3 && i % 5 === 4) {
      roster.push("pyro");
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

export function rollPickupDrop(
  rng: () => number = Math.random,
  dropChanceMultiplier = 1,
): PickupKind | null {
  const effectiveChance = Math.min(1, PICKUP_DROP_CHANCE * Math.max(0, dropChanceMultiplier));
  if (rng() >= effectiveChance) {
    return null;
  }
  const roll = rng();
  if (roll < 0.5) return "health";
  if (roll < 0.85) return "grenade";
  return "weapon";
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
