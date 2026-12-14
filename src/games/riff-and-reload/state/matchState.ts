import type { InputBinding } from "../../../shared/input.ts";
import type { PlayerSlot } from "../components/playerComponent.ts";
import {
  ARENA_HEIGHT,
  ARENA_MARGIN,
  ARENA_WIDTH,
  BEAT_STREAK_CHARGE_BONUS,
  BEAT_STREAK_MILESTONE,
  BEAT_STREAK_MILESTONE_CHARGE,
  COMBO_DECAY_SEC,
  COOP_WAVE_ENEMY_MULT,
  OVERDRIVE_THRESHOLD,
  PICKUP_DROP_CHANCE,
  type EnemyArchetype,
} from "../config.ts";
import { loadHighScoreRecord, saveHighScoreRecord } from "./highScore.ts";
import type { EncorePerkDefinition, EncorePerkId } from "./perks.ts";

export type PickupKind = "health" | "grenade" | "weapon";

export type WaveMutatorId = "mosh_pit" | "pyro_show" | "double_time";

export interface WaveMutatorDefinition {
  readonly id: WaveMutatorId;
  readonly title: string;
  readonly colorHex: string;
  readonly scoreMultiplier: number;
  readonly spawnIntervalMultiplier: number;
}

export const WAVE_MUTATORS: Readonly<Record<WaveMutatorId, WaveMutatorDefinition>> = {
  mosh_pit: {
    id: "mosh_pit",
    title: "MOSH PIT",
    colorHex: "#ef4444",
    scoreMultiplier: 1.25,
    spawnIntervalMultiplier: 0.78,
  },
  pyro_show: {
    id: "pyro_show",
    title: "PYRO SHOW",
    colorHex: "#f97316",
    scoreMultiplier: 1.25,
    spawnIntervalMultiplier: 0.95,
  },
  double_time: {
    id: "double_time",
    title: "DOUBLE TIME",
    colorHex: "#c084fc",
    scoreMultiplier: 1.5,
    spawnIntervalMultiplier: 0.65,
  },
};

const MUTATOR_ROTATION: readonly WaveMutatorId[] = ["mosh_pit", "pyro_show", "double_time"];

export function pickWaveMutator(wave: number): WaveMutatorDefinition | null {
  const safeWave = Math.floor(wave);
  if (safeWave < 6 || safeWave % 5 === 0 || safeWave % 2 !== 0) {
    return null;
  }
  const skippedBossTens = Math.floor(safeWave / 10);
  const idx = ((safeWave - 6) / 2 - skippedBossTens) % MUTATOR_ROTATION.length;
  const id = MUTATOR_ROTATION[idx] ?? "mosh_pit";
  return WAVE_MUTATORS[id];
}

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

const COMBO_TIER_1X: ComboTierInfo = { rank: "STREAK", colorHex: "#38bdf8" };
const COMBO_TIER_2X: ComboTierInfo = { rank: "AMPED", colorHex: "#fde047" };
const COMBO_TIER_3X: ComboTierInfo = { rank: "RIFFING", colorHex: "#fb923c" };
const COMBO_TIER_4X: ComboTierInfo = { rank: "SHREDDING", colorHex: "#f97316" };
const COMBO_TIER_6X: ComboTierInfo = { rank: "FACE MELTER", colorHex: "#f43f5e" };
const COMBO_TIER_8X: ComboTierInfo = { rank: "METAL GOD", colorHex: "#e879f9" };

export function getComboTierInfo(multiplier: number): ComboTierInfo {
  if (multiplier >= 8) return COMBO_TIER_8X;
  if (multiplier >= 6) return COMBO_TIER_6X;
  if (multiplier >= 4) return COMBO_TIER_4X;
  if (multiplier >= 3) return COMBO_TIER_3X;
  if (multiplier >= 2) return COMBO_TIER_2X;
  return COMBO_TIER_1X;
}

class TrackedPerkSet extends Set<EncorePerkId> {
  constructor(private readonly onChange: () => void) {
    super();
  }

  override add(value: EncorePerkId): this {
    if (!this.has(value)) {
      super.add(value);
      this.onChange();
    }
    return this;
  }

  override delete(value: EncorePerkId): boolean {
    const removed = super.delete(value);
    if (removed) {
      this.onChange();
    }
    return removed;
  }

  override clear(): void {
    if (this.size > 0) {
      super.clear();
      this.onChange();
    }
  }
}

export class MatchState {
  score = 0;
  bestScore = 0;
  bestWave = 0;
  private startingBestScore = 0;
  isNewBestScore = false;
  wave = 0;
  enemiesRemainingInWave = 0;
  intensity = 0;
  overdriveChargeByPlayer: [number, number] = [0, 0];
  combo = 0;
  bestCombo = 0;
  totalKills = 0;
  perfectReloads = 0;
  beatStreakByPlayer: [number, number] = [0, 0];
  bestBeatStreak = 0;
  comboTimerSec = 0;
  comboPopTimerSec = 0;
  damageFlashTimerSec = 0;
  private pendingTierUpMultiplier: number | null = null;
  killsSinceHealByPlayer: [number, number] = [0, 0];
  hitstopTimerSec = 0;
  beatPhase = 0;
  bossHp = 0;
  bossMaxHp = 0;
  bossName = "THE AMP GOLEM";
  bossEnraged = false;
  activeMutator: WaveMutatorDefinition | null = null;
  isLobby = false;
  playerCount: 1 | 2 = 1;
  playerBindings: [InputBinding | null, InputBinding | null] = [{ kind: "keyboard-mouse" }, null];
  isPaused = false;
  isGameOver = false;
  isSimFrozen = false;
  isDebugPanelPaused = false;
  isGodMode = false;
  isChoosingPerk = false;
  perkChoices: EncorePerkDefinition[] = [];
  selectedPerkIndex = 0;
  p2PerkChoices: EncorePerkDefinition[] = [];
  p2SelectedPerkIndex = 0;
  perkLockedByPlayer: [boolean, boolean] = [false, false];
  perkSelectLockoutSec = 0;
  gameOverInputLockoutSec = 0;
  selectedOverlayButtonIndex = 0;
  perksVersion = 0;
  readonly ownedPerks: Set<EncorePerkId> = new TrackedPerkSet(() => {
    this.perksVersion += 1;
  });
  readonly p2OwnedPerks: Set<EncorePerkId> = new TrackedPerkSet(() => {
    this.perksVersion += 1;
  });
  readonly ownedPerksByPlayer: readonly [Set<EncorePerkId>, Set<EncorePerkId>] = [
    this.ownedPerks,
    this.p2OwnedPerks,
  ];
  inputConsumedThisFrame = false;

  get beatStreak(): number {
    return this.beatStreakByPlayer[0];
  }

  set beatStreak(value: number) {
    this.beatStreakByPlayer[0] = value;
  }

  getBeatStreak(slot: PlayerSlot = 0): number {
    return this.beatStreakByPlayer[slot];
  }

  get killsSinceHeal(): number {
    return this.killsSinceHealByPlayer[0];
  }

  set killsSinceHeal(value: number) {
    this.killsSinceHealByPlayer[0] = value;
  }

  get overdriveCharge(): number {
    return this.overdriveChargeByPlayer[0];
  }

  set overdriveCharge(value: number) {
    this.overdriveChargeByPlayer[0] = Math.max(0, Math.min(1, value));
  }

  getOverdriveCharge(slot: PlayerSlot = 0): number {
    return this.overdriveChargeByPlayer[slot];
  }

  constructor() {
    const record = loadHighScoreRecord();
    this.bestScore = record.bestScore;
    this.startingBestScore = record.bestScore;
    this.bestWave = record.bestWave;
  }

  get isSimulationHalted(): boolean {
    return (
      this.isLobby ||
      this.isPaused ||
      this.isGameOver ||
      this.isSimFrozen ||
      this.isDebugPanelPaused ||
      this.isChoosingPerk ||
      this.hitstopTimerSec > 0
    );
  }

  get joinedPlayerCount(): 0 | 1 | 2 {
    const count = (this.playerBindings[0] ? 1 : 0) + (this.playerBindings[1] ? 1 : 0);
    return count as 0 | 1 | 2;
  }

  get isOverdrive(): boolean {
    return this.intensity >= OVERDRIVE_THRESHOLD;
  }

  get isAmpBlastReady(): boolean {
    return this.isAmpBlastReadyFor(0);
  }

  isAmpBlastReadyFor(slot: PlayerSlot = 0): boolean {
    return this.overdriveChargeByPlayer[slot] >= 1;
  }

  get comboMultiplier(): number {
    const base = computeComboMultiplier(this.combo);
    return this.isOverdrive ? Math.min(8, base * 2) : base;
  }

  getOwnedPerks(slot: PlayerSlot): Set<EncorePerkId> {
    return this.ownedPerksByPlayer[slot];
  }

  hasPerk(id: EncorePerkId, slot: PlayerSlot = 0): boolean {
    return this.ownedPerksByPlayer[slot].has(id);
  }

  anyPlayerHasPerk(id: EncorePerkId): boolean {
    return this.ownedPerks.has(id) || (this.playerCount === 2 && this.p2OwnedPerks.has(id));
  }

  addScore(basePoints: number, useCombo = true): number {
    const mutatorMult = this.activeMutator?.scoreMultiplier ?? 1;
    const gained = Math.round(basePoints * (useCombo ? this.comboMultiplier : 1) * mutatorMult);
    this.score += gained;
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      if (this.score > this.startingBestScore) {
        this.isNewBestScore = true;
      }
    }
    return gained;
  }

  registerBeatShot(
    onBeat: boolean,
    slot: PlayerSlot = 0,
  ): {
    readonly beatStreak: number;
    readonly milestoneReached: boolean;
  } {
    if (!onBeat) {
      this.beatStreakByPlayer[slot] = 0;
      return { beatStreak: 0, milestoneReached: false };
    }
    const nextStreak = this.beatStreakByPlayer[slot] + 1;
    this.beatStreakByPlayer[slot] = nextStreak;
    if (nextStreak > this.bestBeatStreak) {
      this.bestBeatStreak = nextStreak;
    }
    const milestoneReached = nextStreak % BEAT_STREAK_MILESTONE === 0;
    this.addOverdriveCharge(
      BEAT_STREAK_CHARGE_BONUS + (milestoneReached ? BEAT_STREAK_MILESTONE_CHARGE : 0),
      slot,
    );
    return { beatStreak: nextStreak, milestoneReached };
  }

  registerKill(
    basePoints: number,
    grantOverdriveCharge = true,
    killerSlot: PlayerSlot = 0,
  ): {
    readonly pointsAwarded: number;
    readonly shouldVampHeal: boolean;
    readonly tierUpMultiplier: number | null;
  } {
    const prevMultiplier = this.comboMultiplier;
    const pointsAwarded = this.addScore(basePoints, true);
    this.totalKills += 1;
    this.combo += 1;
    if (this.combo > this.bestCombo) {
      this.bestCombo = this.combo;
    }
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
      const chargeStep = this.hasPerk("amp_surge", killerSlot) ? 0.11 : 0.08;
      this.addOverdriveCharge(chargeStep, killerSlot);
    }

    let shouldVampHeal = false;
    if (this.hasPerk("vampiric_riff", killerSlot)) {
      this.killsSinceHealByPlayer[killerSlot] += 1;
      if (this.killsSinceHealByPlayer[killerSlot] >= 4) {
        this.killsSinceHealByPlayer[killerSlot] = 0;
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

  addOverdriveCharge(amount: number, slot: PlayerSlot = 0): void {
    this.overdriveChargeByPlayer[slot] = Math.max(
      0,
      Math.min(1, this.overdriveChargeByPlayer[slot] + amount),
    );
  }

  consumeAmpBlast(slot: PlayerSlot = 0): boolean {
    if (this.overdriveChargeByPlayer[slot] < 1) {
      return false;
    }
    this.overdriveChargeByPlayer[slot] = 0;
    return true;
  }

  triggerHitstop(durationSec: number): void {
    this.hitstopTimerSec = Math.max(this.hitstopTimerSec, durationSec);
  }

  persistRecord(): void {
    const saved = saveHighScoreRecord(this.score, this.wave);
    if (this.score > 0 && this.score > this.startingBestScore) {
      this.isNewBestScore = true;
    }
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

  reset(options?: { readonly preserveCoop?: boolean }): void {
    const record = loadHighScoreRecord();
    this.bestScore = record.bestScore;
    this.startingBestScore = record.bestScore;
    this.bestWave = record.bestWave;
    this.isNewBestScore = false;
    this.score = 0;
    this.wave = 0;
    this.enemiesRemainingInWave = 0;
    this.intensity = 0;
    this.overdriveChargeByPlayer = [0, 0];
    this.combo = 0;
    this.bestCombo = 0;
    this.totalKills = 0;
    this.perfectReloads = 0;
    this.beatStreakByPlayer = [0, 0];
    this.bestBeatStreak = 0;
    this.comboTimerSec = 0;
    this.comboPopTimerSec = 0;
    this.damageFlashTimerSec = 0;
    this.pendingTierUpMultiplier = null;
    this.killsSinceHealByPlayer = [0, 0];
    this.hitstopTimerSec = 0;
    this.beatPhase = 0;
    this.bossHp = 0;
    this.bossMaxHp = 0;
    this.bossName = "THE AMP GOLEM";
    this.bossEnraged = false;
    this.activeMutator = null;
    this.isLobby = false;
    if (options?.preserveCoop !== true) {
      this.playerCount = 1;
      this.playerBindings = [{ kind: "keyboard-mouse" }, null];
    }
    this.isPaused = false;
    this.isGameOver = false;
    this.isSimFrozen = false;
    this.isDebugPanelPaused = false;
    this.isGodMode = false;
    this.isChoosingPerk = false;
    this.perkChoices = [];
    this.selectedPerkIndex = 0;
    this.p2PerkChoices = [];
    this.p2SelectedPerkIndex = 0;
    this.perkLockedByPlayer = [false, false];
    this.perkSelectLockoutSec = 0;
    this.gameOverInputLockoutSec = 0;
    this.selectedOverlayButtonIndex = 0;
    this.ownedPerks.clear();
    this.p2OwnedPerks.clear();
    this.perksVersion += 1;
    this.inputConsumedThisFrame = false;
  }
}

export function buildWaveRoster(
  wave: number,
  mutator?: WaveMutatorId | null,
  playerCount: 1 | 2 = 1,
): EnemyArchetype[] {
  const safeWave = Math.max(1, Math.floor(wave));
  const isBossWave = safeWave % 5 === 0;
  const rawBaseCount = isBossWave ? 4 + Math.floor(safeWave * 1.1) : 4 + safeWave * 2;
  const baseCount =
    playerCount === 2 ? Math.round(rawBaseCount * COOP_WAVE_ENEMY_MULT) : rawBaseCount;
  const totalCount = mutator === "mosh_pit" ? Math.round(baseCount * 1.4) : baseCount;
  const roster: EnemyArchetype[] = [];

  if (isBossWave) {
    roster.push(safeWave % 10 === 0 ? "pyro_rig" : "boss");
  }

  for (let i = 0; i < totalCount; i += 1) {
    if (mutator === "mosh_pit") {
      if (i % 7 === 6) {
        roster.push("brute");
      } else {
        roster.push("rusher");
      }
      continue;
    }
    if (mutator === "pyro_show" && i % 3 === 1) {
      roster.push("pyro");
      continue;
    }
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
