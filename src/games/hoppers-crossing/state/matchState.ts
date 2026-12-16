import {
  BAY_CROC_DURATION_SEC,
  BASE_ROUND_TIME_SEC,
  EXTRA_LIFE_SCORE,
  FLY_DURATION_SEC,
  FLY_SPAWN_MIN_SEC,
  HOME_BAY_COUNT,
  LADY_FROG_RESPAWN_SEC,
  MAX_LIVES,
  ROW_START,
  STARTING_LIVES,
  WATER_SCROLL_CYCLE_PX,
  WATER_SCROLL_SPEED_PX,
  getRoundTimeLimitSec,
  type BayState,
  type DeathReason,
} from "../config.ts";
import { loadHoppersHighScore, saveHoppersHighScore } from "./highScore.ts";

export class HoppersMatchState {
  score = 0;
  bestScore = 0;
  bestLevel = 1;
  level = 1;
  lives = STARTING_LIVES;
  extraLifeAwarded = false;

  roundTimeLimitSec = BASE_ROUND_TIME_SEC;
  timeRemainingSec = BASE_ROUND_TIME_SEC;
  lastWarningSecond = -1;

  furthestRowReached = ROW_START;
  baysFilledThisLevel = 0;
  totalBaysFilled = 0;
  fliesCollected = 0;
  ladyFrogsEscorted = 0;
  carryingLadyFrog = false;

  readonly bays: BayState[] = Array.from({ length: HOME_BAY_COUNT }, () => "empty");
  activeBonusBayIndex = -1;
  activeBonusBayTimerSec = 0;
  nextBayEventTimerSec = FLY_SPAWN_MIN_SEC;

  ladyFrogRespawnTimerSec = LADY_FROG_RESPAWN_SEC * 0.6;

  elapsedSec = 0;
  waterScrollPx = 0;
  deathTimerSec = 0;
  lastDeathReason: DeathReason | null = null;
  levelClearTimerSec = 0;
  screenShakeSec = 0;
  screenShakeMagnitude = 0;

  bannerText = "";
  bannerColorHex = "#4ade80";
  bannerTimerSec = 0;

  isPaused = false;
  isGameOver = false;
  isSimFrozen = false;
  isDebugPanelPaused = false;
  isGodMode = false;
  pauseResumeGuardFrames = 0;

  constructor() {
    const records = loadHoppersHighScore();
    this.bestScore = records.bestScore;
    this.bestLevel = records.bestLevel;
  }

  reset(): void {
    const records = loadHoppersHighScore();
    this.score = 0;
    this.bestScore = Math.max(this.bestScore, records.bestScore);
    this.bestLevel = Math.max(this.bestLevel, records.bestLevel);
    this.level = 1;
    this.lives = STARTING_LIVES;
    this.extraLifeAwarded = false;

    this.roundTimeLimitSec = getRoundTimeLimitSec(1);
    this.timeRemainingSec = this.roundTimeLimitSec;
    this.lastWarningSecond = -1;

    this.furthestRowReached = ROW_START;
    this.baysFilledThisLevel = 0;
    this.totalBaysFilled = 0;
    this.fliesCollected = 0;
    this.ladyFrogsEscorted = 0;
    this.carryingLadyFrog = false;

    this.resetBays();
    this.ladyFrogRespawnTimerSec = LADY_FROG_RESPAWN_SEC * 0.6;

    this.elapsedSec = 0;
    this.waterScrollPx = 0;
    this.deathTimerSec = 0;
    this.lastDeathReason = null;
    this.levelClearTimerSec = 0;
    this.screenShakeSec = 0;
    this.screenShakeMagnitude = 0;

    this.bannerText = "";
    this.bannerColorHex = "#4ade80";
    this.bannerTimerSec = 0;

    this.isPaused = false;
    this.isGameOver = false;
    this.isSimFrozen = false;
    this.isDebugPanelPaused = false;
    this.pauseResumeGuardFrames = 0;
  }

  resetBays(): void {
    for (let i = 0; i < this.bays.length; i += 1) {
      this.bays[i] = "empty";
    }
    this.baysFilledThisLevel = 0;
    this.activeBonusBayIndex = -1;
    this.activeBonusBayTimerSec = 0;
    this.nextBayEventTimerSec = FLY_SPAWN_MIN_SEC;
  }

  resetAttemptTimer(): void {
    this.roundTimeLimitSec = getRoundTimeLimitSec(this.level);
    this.timeRemainingSec = this.roundTimeLimitSec;
    this.lastWarningSecond = -1;
    this.furthestRowReached = ROW_START;
    this.carryingLadyFrog = false;
  }

  shouldUpdateSim(): boolean {
    return !this.isPaused && !this.isGameOver && !this.isSimFrozen && !this.isDebugPanelPaused;
  }

  isFrogControllable(): boolean {
    return this.shouldUpdateSim() && this.deathTimerSec <= 0 && this.levelClearTimerSec <= 0;
  }

  addScore(points: number): boolean {
    if (!Number.isFinite(points) || points <= 0) {
      return false;
    }
    this.score += Math.floor(points);
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
    }
    if (!this.extraLifeAwarded && this.score >= EXTRA_LIFE_SCORE) {
      this.extraLifeAwarded = true;
      if (this.lives < MAX_LIVES) {
        this.lives += 1;
        this.showBanner("EXTRA LIFE! +1 FROG", "#4ade80", 2.4);
        return true;
      }
    }
    return false;
  }

  setBayState(index: number, next: BayState): boolean {
    if (index < 0 || index >= this.bays.length) {
      return false;
    }
    const prev = this.bays[index];
    if (prev === next) {
      return false;
    }
    // Clear any previous transient fly/croc when setting a new transient bonus bay
    if (next === "fly" || next === "croc") {
      this.clearTransientBayEvents();
      this.bays[index] = next;
      this.activeBonusBayIndex = index;
      this.activeBonusBayTimerSec = next === "fly" ? FLY_DURATION_SEC : BAY_CROC_DURATION_SEC;
    } else {
      if (this.activeBonusBayIndex === index) {
        this.activeBonusBayIndex = -1;
        this.activeBonusBayTimerSec = 0;
      }
      this.bays[index] = next;
    }
    this.recountFilledBays();
    return true;
  }

  clearTransientBayEvents(): void {
    for (let i = 0; i < this.bays.length; i += 1) {
      if (this.bays[i] === "fly" || this.bays[i] === "croc") {
        this.bays[i] = "empty";
      }
    }
    this.activeBonusBayIndex = -1;
    this.activeBonusBayTimerSec = 0;
  }

  getEmptyBayIndices(): number[] {
    const indices: number[] = [];
    for (let i = 0; i < this.bays.length; i += 1) {
      if (this.bays[i] === "empty") {
        indices.push(i);
      }
    }
    return indices;
  }

  recountFilledBays(): void {
    let filled = 0;
    for (const bay of this.bays) {
      if (bay === "filled") {
        filled += 1;
      }
    }
    this.baysFilledThisLevel = filled;
  }

  showBanner(text: string, colorHex = "#4ade80", durationSec = 2.2): void {
    this.bannerText = text;
    this.bannerColorHex = colorHex;
    this.bannerTimerSec = durationSec;
  }

  triggerScreenShake(magnitude: number, durationSec: number): void {
    this.screenShakeMagnitude = Math.max(this.screenShakeMagnitude, magnitude);
    this.screenShakeSec = Math.max(this.screenShakeSec, durationSec);
  }

  tickTimers(dtSec: number): void {
    this.elapsedSec += dtSec;
    this.waterScrollPx =
      (this.waterScrollPx + dtSec * WATER_SCROLL_SPEED_PX) % WATER_SCROLL_CYCLE_PX;
    if (this.screenShakeSec > 0) {
      this.screenShakeSec = Math.max(0, this.screenShakeSec - dtSec);
      if (this.screenShakeSec === 0) {
        this.screenShakeMagnitude = 0;
      }
    }
    if (this.bannerTimerSec > 0) {
      this.bannerTimerSec = Math.max(0, this.bannerTimerSec - dtSec);
      if (this.bannerTimerSec === 0) {
        this.bannerText = "";
      }
    }
  }

  persistRecords(): void {
    const saved = saveHoppersHighScore(
      Math.max(this.score, this.bestScore),
      Math.max(this.level, this.bestLevel),
    );
    this.bestScore = saved.bestScore;
    this.bestLevel = saved.bestLevel;
  }
}
