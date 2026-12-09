import {
  COMBO_DECAY_SEC,
  CRUISE_SPEED_MPH,
  GADGET_CYCLE,
  GADGET_SPECS,
  PLAYER_MAX_HP,
  SECTOR_DISTANCE_METERS,
  VAN_FIRST_SPAWN_METERS,
  type ActiveGadgetKind,
  type GadgetKind,
} from "../config.ts";
import { loadHighwayHighScore, saveHighwayHighScore } from "./highScore.ts";

export interface ComboTierInfo {
  readonly multiplier: number;
  readonly label: string;
}

export function computeComboMultiplier(combo: number): number {
  if (combo >= 16) return 8;
  if (combo >= 11) return 6;
  if (combo >= 7) return 4;
  if (combo >= 4) return 3;
  if (combo >= 2) return 2;
  return 1;
}

export function getComboTierInfo(combo: number): ComboTierInfo {
  const multiplier = computeComboMultiplier(combo);
  if (multiplier >= 8) return { multiplier, label: "INTERCEPTOR ACE" };
  if (multiplier >= 6) return { multiplier, label: "REDLINE FURY" };
  if (multiplier >= 4) return { multiplier, label: "ROAD WARRIOR" };
  if (multiplier >= 3) return { multiplier, label: "HOT PURSUIT" };
  if (multiplier >= 2) return { multiplier, label: "LOCKED IN" };
  return { multiplier: 1, label: "" };
}

export function computeSectorForDistance(distanceMeters: number): number {
  return Math.max(1, Math.floor(Math.max(0, distanceMeters) / SECTOR_DISTANCE_METERS) + 1);
}

export class HighwayMatchState {
  score = 0;
  bestScore = 0;
  distanceMeters = 0;
  bestDistanceMeters = 0;
  sector = 1;

  speedMph = CRUISE_SPEED_MPH;
  roadScrollY = 0;
  elapsedSec = 0;

  combo = 0;
  comboTimerSec = 0;
  enemiesDestroyed = 0;
  civiliansHit = 0;
  vansDocked = 0;

  activeGadget: GadgetKind = "none";
  gadgetAmmo = 0;
  gadgetCooldownSec = 0;
  nextGadgetCycleIndex = 0;

  nextVanDistanceMeters = VAN_FIRST_SPAWN_METERS;
  vanActive = false;
  vanLaneIndex = 2;
  vanApproachTimerSec = 0;
  isDocking = false;
  dockingTimerSec = 0;

  isPaused = false;
  isGameOver = false;
  isSimFrozen = false;
  isDebugPanelPaused = false;
  isGodMode = false;

  screenShakeSec = 0;
  screenShakeMagnitude = 0;
  damageFlashAlpha = 0;
  dockingFlashAlpha = 0;
  pauseResumeGuardFrames = 0;

  statusBannerText = "";
  statusBannerColorHex = "#38bdf8";
  statusBannerTimerSec = 0;

  playerHp = PLAYER_MAX_HP;
  playerMaxHp = PLAYER_MAX_HP;
  playerBraking = false;

  constructor() {
    this.syncRecordsFromStorage();
  }

  get comboMultiplier(): number {
    return computeComboMultiplier(this.combo);
  }

  shouldUpdateSim(): boolean {
    return !this.isPaused && !this.isGameOver && !this.isSimFrozen && !this.isDebugPanelPaused;
  }

  reset(): void {
    this.syncRecordsFromStorage();
    this.score = 0;
    this.distanceMeters = 0;
    this.sector = 1;
    this.speedMph = CRUISE_SPEED_MPH;
    this.roadScrollY = 0;
    this.elapsedSec = 0;
    this.combo = 0;
    this.comboTimerSec = 0;
    this.enemiesDestroyed = 0;
    this.civiliansHit = 0;
    this.vansDocked = 0;
    this.activeGadget = "none";
    this.gadgetAmmo = 0;
    this.gadgetCooldownSec = 0;
    this.nextGadgetCycleIndex = 0;
    this.nextVanDistanceMeters = VAN_FIRST_SPAWN_METERS;
    this.vanActive = false;
    this.vanLaneIndex = 2;
    this.vanApproachTimerSec = 0;
    this.isDocking = false;
    this.dockingTimerSec = 0;
    this.isPaused = false;
    this.isGameOver = false;
    this.isSimFrozen = false;
    this.isDebugPanelPaused = false;
    this.screenShakeSec = 0;
    this.screenShakeMagnitude = 0;
    this.damageFlashAlpha = 0;
    this.dockingFlashAlpha = 0;
    this.pauseResumeGuardFrames = 0;
    this.statusBannerText = "SECTOR 1 · SUNSET COAST";
    this.statusBannerColorHex = "#38bdf8";
    this.statusBannerTimerSec = 2.4;
    this.playerHp = PLAYER_MAX_HP;
    this.playerMaxHp = PLAYER_MAX_HP;
    this.playerBraking = false;
  }

  syncRecordsFromStorage(): void {
    const rec = loadHighwayHighScore();
    this.bestScore = Math.max(this.bestScore, rec.bestScore);
    this.bestDistanceMeters = Math.max(this.bestDistanceMeters, rec.bestDistanceMeters);
  }

  persistRecords(): void {
    const saved = saveHighwayHighScore(
      Math.max(this.score, this.bestScore),
      Math.max(this.distanceMeters, this.bestDistanceMeters),
    );
    this.bestScore = saved.bestScore;
    this.bestDistanceMeters = saved.bestDistanceMeters;
  }

  addScore(basePoints: number, applyMultiplier = true): number {
    const delta = Math.max(
      0,
      Math.round(basePoints * (applyMultiplier ? this.comboMultiplier : 1)),
    );
    this.score += delta;
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
    }
    return delta;
  }

  deductScore(points: number): void {
    this.score = Math.max(0, this.score - Math.max(0, Math.round(points)));
  }

  registerEnemyTakedown(basePoints: number): number {
    this.enemiesDestroyed += 1;
    this.combo += 1;
    this.comboTimerSec = COMBO_DECAY_SEC;
    return this.addScore(basePoints, true);
  }

  resetCombo(): void {
    this.combo = 0;
    this.comboTimerSec = 0;
  }

  equipGadget(kind: GadgetKind): void {
    if (kind === "none") {
      this.activeGadget = "none";
      this.gadgetAmmo = 0;
      this.gadgetCooldownSec = 0;
      return;
    }
    const spec = GADGET_SPECS[kind];
    this.activeGadget = kind;
    this.gadgetAmmo = spec.maxAmmo;
    this.gadgetCooldownSec = 0;
  }

  pickNextVanGadget(): ActiveGadgetKind {
    const chosen = GADGET_CYCLE[this.nextGadgetCycleIndex % GADGET_CYCLE.length] ?? "smoke_screen";
    this.nextGadgetCycleIndex = (this.nextGadgetCycleIndex + 1) % GADGET_CYCLE.length;
    return chosen;
  }

  consumeGadgetCharge(): ActiveGadgetKind | null {
    if (this.activeGadget === "none" || this.gadgetAmmo <= 0 || this.gadgetCooldownSec > 0) {
      return null;
    }
    const used = this.activeGadget;
    const spec = GADGET_SPECS[used];
    this.gadgetAmmo -= 1;
    this.gadgetCooldownSec = spec.cooldownSec;
    if (this.gadgetAmmo <= 0) {
      this.activeGadget = "none";
      this.gadgetAmmo = 0;
    }
    return used;
  }

  triggerScreenShake(magnitude: number, durationSec: number): void {
    if (magnitude >= this.screenShakeMagnitude || this.screenShakeSec <= 0) {
      this.screenShakeMagnitude = magnitude;
    }
    this.screenShakeSec = Math.max(this.screenShakeSec, durationSec);
  }

  showBanner(text: string, colorHex: string, durationSec = 2.4): void {
    this.statusBannerText = text;
    this.statusBannerColorHex = colorHex;
    this.statusBannerTimerSec = durationSec;
  }

  stepTimers(dtSec: number): void {
    if (dtSec <= 0) {
      return;
    }
    this.elapsedSec += dtSec;

    if (this.combo > 0) {
      this.comboTimerSec = Math.max(0, this.comboTimerSec - dtSec);
      if (this.comboTimerSec <= 0) {
        this.combo = 0;
      }
    }

    if (this.gadgetCooldownSec > 0) {
      this.gadgetCooldownSec = Math.max(0, this.gadgetCooldownSec - dtSec);
    }

    if (this.screenShakeSec > 0) {
      this.screenShakeSec = Math.max(0, this.screenShakeSec - dtSec);
      if (this.screenShakeSec <= 0) {
        this.screenShakeMagnitude = 0;
      }
    }

    if (this.damageFlashAlpha > 0) {
      this.damageFlashAlpha = Math.max(0, this.damageFlashAlpha - dtSec * 2.2);
    }

    if (this.dockingFlashAlpha > 0) {
      this.dockingFlashAlpha = Math.max(0, this.dockingFlashAlpha - dtSec * 1.9);
    }

    if (this.statusBannerTimerSec > 0) {
      this.statusBannerTimerSec = Math.max(0, this.statusBannerTimerSec - dtSec);
      if (this.statusBannerTimerSec <= 0) {
        this.statusBannerText = "";
      }
    }
  }
}
