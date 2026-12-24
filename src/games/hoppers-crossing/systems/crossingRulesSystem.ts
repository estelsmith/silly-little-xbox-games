import { Actor, System, SystemType, type Query, type World } from "excalibur";
import type { InputReader } from "../../../shared/input.ts";
import type { CrossingAudioEngine } from "../audio/crossingAudio.ts";
import { FrogComponent } from "../components/frogComponent.ts";
import { LaneObjectComponent } from "../components/laneObjectComponent.ts";
import {
  BAY_OPENING_HALF_WIDTH,
  BOARD_EDGE_MARGIN_PX,
  BOARD_LEFT_X,
  BOARD_RIGHT_X,
  CRITICAL_TIME_THRESHOLD_SEC,
  DEATH_FREEZE_SEC,
  FLY_SPAWN_MAX_SEC,
  FLY_SPAWN_MIN_SEC,
  FROG_HITBOX_HALF_W,
  HOME_BAY_COUNT,
  HOP_MIDPOINT_SEC,
  LADY_FROG_PICKUP_HALF_W,
  LADY_FROG_RESPAWN_SEC,
  LEVEL_CLEAR_FREEZE_SEC,
  MAX_FRAME_DT_SEC,
  RIVER_PLATFORM_GRACE_PX,
  ROW_HOME_BAYS,
  SCORE_BONUS_FLY,
  SCORE_FORWARD_STEP,
  SCORE_HOME_BAY,
  SCORE_LADY_FROG,
  SCORE_LEVEL_CLEAR,
  SCORE_TIME_PER_SEC,
  TILE_HEIGHT,
  TILE_WIDTH,
  getBiomeTheme,
  getHomeBayCenterX,
  getNearestCol,
  getRowCenterY,
  hasRiverPredators,
  isHighwayRow,
  isRiverRow,
  type DeathReason,
} from "../config.ts";
import { resetFrogEntityToStart, syncFrogGraphic } from "../entities/frogEntity.ts";
import type { CrossingParticleBatch } from "../entities/particleBatchEntity.ts";
import type { HoppersEntityPools } from "../scene/entityPools.ts";
import type { HoppersMatchState } from "../state/matchState.ts";
import { isLocalXOnCrocDangerHead } from "./platformSlots.ts";

export interface CrossingRulesCallbacks {
  readonly onSpawnFloatingText: (
    x: number,
    y: number,
    text: string,
    colorHex?: string,
    size?: number,
  ) => void;
  readonly onSpawnLadyFrog: () => void;
  readonly onLevelAdvance: () => void;
  readonly onGameOver: () => void;
}

export function findMatchingHomeBay(x: number): number {
  for (let i = 0; i < HOME_BAY_COUNT; i += 1) {
    const bayX = getHomeBayCenterX(i);
    if (Math.abs(x - bayX) <= BAY_OPENING_HALF_WIDTH) {
      return i;
    }
  }
  return -1;
}

export function isPointOnCrocDangerHead(
  x: number,
  crocX: number,
  crocWidth: number,
  direction: -1 | 1,
): boolean {
  return isLocalXOnCrocDangerHead(x - crocX, crocWidth, direction);
}

/**
 * Returns true if the line segment `(x1, y1) -> (x2, y2)` passes within `(halfW, halfH)` of `(px, py)`.
 * Used so hopping directly over/across the Lady Frog always picks her up rather than leaping over her.
 */
export function isSegmentTouchingPoint(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  px: number,
  py: number,
  halfW: number,
  halfH: number,
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let t = 0;
  if (lenSq > 0.0001) {
    t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  }
  const cx = x1 + dx * t;
  const cy = y1 + dy * t;
  return Math.abs(cx - px) <= halfW && Math.abs(cy - py) <= halfH;
}

export interface RiverEvaluationResult {
  readonly supported: boolean;
  readonly carrierVx: number;
  readonly hitPredator: boolean;
}

interface MutableRiverEvaluation {
  supported: boolean;
  carrierVx: number;
  hitPredator: boolean;
}

function evaluateRiverSupportInto(
  frogX: number,
  frogRow: number,
  laneActors: readonly Actor[],
  out: MutableRiverEvaluation,
): void {
  out.supported = false;
  out.carrierVx = 0;
  out.hitPredator = false;

  for (const actor of laneActors) {
    if (actor.isKilled || !actor.has(LaneObjectComponent)) continue;
    const comp = actor.get(LaneObjectComponent);
    if (!comp.active || comp.row !== frogRow) continue;

    if (comp.category === "snake") {
      if (Math.abs(frogX - actor.pos.x) <= comp.width * 0.45 + FROG_HITBOX_HALF_W * 0.7) {
        out.hitPredator = true;
      }
      continue;
    }

    if (!comp.isSafePlatform()) {
      continue;
    }

    const halfReach = comp.width * 0.5 + RIVER_PLATFORM_GRACE_PX;
    if (Math.abs(frogX - actor.pos.x) <= halfReach) {
      if (
        comp.category === "croc" &&
        comp.jawsOpen &&
        isPointOnCrocDangerHead(frogX, actor.pos.x, comp.width, comp.direction)
      ) {
        out.hitPredator = true;
      } else {
        out.supported = true;
        out.carrierVx = comp.velocityX;
      }
    }
  }
}

export function evaluateRiverSupport(
  frogX: number,
  frogRow: number,
  laneActors: readonly Actor[],
): RiverEvaluationResult {
  const result: MutableRiverEvaluation = { supported: false, carrierVx: 0, hitPredator: false };
  evaluateRiverSupportInto(frogX, frogRow, laneActors, result);
  return result;
}

export function checkVehicleCollision(
  frogX: number,
  frogRow: number,
  laneActors: readonly Actor[],
): boolean {
  for (const actor of laneActors) {
    if (actor.isKilled || !actor.has(LaneObjectComponent)) continue;
    const comp = actor.get(LaneObjectComponent);
    if (!comp.active || comp.category !== "vehicle" || comp.row !== frogRow) continue;

    // Slight forgiveness inset on vehicle bumpers so tight lane squeezes feel great
    const hitHalfW = comp.width * 0.5 - 4 + FROG_HITBOX_HALF_W;
    if (Math.abs(frogX - actor.pos.x) <= hitHalfW) {
      return true;
    }
  }
  return false;
}

export class CrossingRulesSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly frogQuery: Query<typeof FrogComponent>;
  private readonly laneQuery: Query<typeof LaneObjectComponent>;
  private readonly liveLaneActors: Actor[] = [];
  private readonly riverEval: MutableRiverEvaluation = {
    supported: false,
    carrierVx: 0,
    hitPredator: false,
  };

  constructor(
    world: World,
    private readonly state: HoppersMatchState,
    private readonly audio: CrossingAudioEngine,
    private readonly input: InputReader,
    private readonly particles: CrossingParticleBatch,
    private readonly callbacks: CrossingRulesCallbacks,
    private readonly pools?: HoppersEntityPools,
  ) {
    super();
    this.frogQuery = world.query([FrogComponent]);
    this.laneQuery = world.query([LaneObjectComponent]);
  }

  clearScratch(): void {
    this.liveLaneActors.length = 0;
  }

  override onUpdate(elapsedMs: number): void {
    if (!this.state.shouldUpdateSim()) {
      return;
    }

    const dtSec = Math.min(elapsedMs / 1000, MAX_FRAME_DT_SEC);
    this.state.tickTimers(dtSec);

    const frogActor = this.frogQuery.entities[0];
    if (!(frogActor instanceof Actor) || frogActor.isKilled) {
      return;
    }
    const frog = frogActor.get(FrogComponent);

    // 1. Handle Level Clear celebration pause
    if (this.state.levelClearTimerSec > 0) {
      this.state.levelClearTimerSec = Math.max(0, this.state.levelClearTimerSec - dtSec);
      if (this.state.levelClearTimerSec === 0) {
        this.state.level += 1;
        if (this.state.level > this.state.bestLevel) {
          this.state.bestLevel = this.state.level;
        }
        this.state.resetBays();
        this.state.resetAttemptTimer();
        resetFrogEntityToStart(frogActor, frog);
        this.callbacks.onLevelAdvance();
        const theme = getBiomeTheme(this.state.level);
        this.state.showBanner(
          `LEVEL ${String(this.state.level)} · ${theme.name}`,
          theme.accentHex,
          2.6,
        );
      }
      return;
    }

    // 2. Handle Death freeze & respawn
    if (this.state.deathTimerSec > 0) {
      this.state.deathTimerSec = Math.max(0, this.state.deathTimerSec - dtSec);
      if (this.state.deathTimerSec === 0) {
        if (this.state.lives <= 0) {
          this.callbacks.onGameOver();
          return;
        }
        this.state.resetAttemptTimer();
        resetFrogEntityToStart(frogActor, frog);
      }
      return;
    }

    // 3. Countdown timer
    if (!this.state.isGodMode) {
      this.state.timeRemainingSec = Math.max(0, this.state.timeRemainingSec - dtSec);
      if (
        this.state.timeRemainingSec > 0 &&
        this.state.timeRemainingSec <= CRITICAL_TIME_THRESHOLD_SEC
      ) {
        const secCeil = Math.ceil(this.state.timeRemainingSec);
        if (secCeil !== this.state.lastWarningSecond) {
          this.state.lastWarningSecond = secCeil;
          this.audio.playTimeWarning();
        }
      }
      if (this.state.timeRemainingSec <= 0) {
        this.triggerFrogDeath(frogActor, frog, "timeout");
        return;
      }
    }

    // 4. Update transient Home Bay bonus events (Fly & Level 2+ Bay Crocodile)
    this.updateBayBonusEvents(dtSec);

    // 5. Resolve Goal Zone (Home Bays) when the frog lands on row 0
    if (frog.row === ROW_HOME_BAYS && !frog.isHopping) {
      frog.justLanded = false;
      frog.lastCarrierVx = 0;
      this.resolveHomeBayLanding(frogActor, frog);
      return;
    }

    // 6. Highway traffic collision check (evaluates on active highway rows)
    const effectiveRow =
      frog.isHopping && frog.hopElapsedSec > HOP_MIDPOINT_SEC ? frog.hopTargetRow : frog.row;
    if (isHighwayRow(effectiveRow)) {
      frog.lastCarrierVx = 0;
      if (checkVehicleCollision(frogActor.pos.x, effectiveRow, this.getLanesForRow(effectiveRow))) {
        if (!this.state.isGodMode) {
          this.triggerFrogDeath(frogActor, frog, "vehicle");
          return;
        }
      }
    }

    // 7. River platform riding, water splash, predator hazards & screen edge carry-off
    if (isRiverRow(frog.row) && !frog.isHopping) {
      const riverLanes = this.getLanesForRow(frog.row);
      let usedCarriedEval = false;
      const carriedX = frogActor.pos.x + frog.lastCarrierVx * dtSec;
      // LaneMotionSystem already advanced host logs, crocs, and snakes to timestamp t;
      // evaluate the frog's carried X first so support and predator hitboxes share timestamp t.
      if (!frog.justLandedOnPlatform && frog.lastCarrierVx !== 0) {
        evaluateRiverSupportInto(carriedX, frog.row, riverLanes, this.riverEval);
        if (this.riverEval.supported || this.riverEval.hitPredator) {
          usedCarriedEval = true;
        } else {
          evaluateRiverSupportInto(frogActor.pos.x, frog.row, riverLanes, this.riverEval);
        }
      } else {
        evaluateRiverSupportInto(frogActor.pos.x, frog.row, riverLanes, this.riverEval);
      }

      if (this.riverEval.hitPredator) {
        frog.lastCarrierVx = 0;
        if (!this.state.isGodMode) {
          if (usedCarriedEval) {
            frogActor.pos.x = carriedX;
            frog.col = getNearestCol(frogActor.pos.x);
          }
          this.triggerFrogDeath(frogActor, frog, "predator");
          return;
        }
      }
      if (!this.riverEval.supported) {
        frog.lastCarrierVx = 0;
        if (!this.state.isGodMode) {
          this.triggerFrogDeath(frogActor, frog, "water");
          return;
        }
      } else {
        frog.lastCarrierVx = this.riverEval.carrierVx;
        if (frog.justLandedOnPlatform) {
          frog.justLandedOnPlatform = false;
        } else if (usedCarriedEval) {
          frogActor.pos.x = carriedX;
        } else {
          frogActor.pos.x += this.riverEval.carrierVx * dtSec;
        }
        frog.col = getNearestCol(frogActor.pos.x);
        if (
          frogActor.pos.x < BOARD_LEFT_X + BOARD_EDGE_MARGIN_PX ||
          frogActor.pos.x > BOARD_RIGHT_X - BOARD_EDGE_MARGIN_PX
        ) {
          if (this.state.isGodMode) {
            frogActor.pos.x = Math.max(
              BOARD_LEFT_X + BOARD_EDGE_MARGIN_PX,
              Math.min(BOARD_RIGHT_X - BOARD_EDGE_MARGIN_PX, frogActor.pos.x),
            );
            frog.col = getNearestCol(frogActor.pos.x);
          } else {
            this.triggerFrogDeath(frogActor, frog, "edge");
            return;
          }
        }
      }
    } else if (!isRiverRow(frog.row)) {
      frog.lastCarrierVx = 0;
    }

    // 8. Award forward-step points once per new furthest row after confirming survival
    if (frog.justLanded) {
      frog.justLanded = false;
      if (frog.row > ROW_HOME_BAYS && frog.row < this.state.furthestRowReached) {
        this.state.furthestRowReached = frog.row;
        const gotExtraLife = this.state.addScore(SCORE_FORWARD_STEP);
        if (gotExtraLife) {
          this.audio.playExtraLife();
          this.particles.spawnScoreSparkle(frogActor.pos.x, frogActor.pos.y, "#4ade80");
          this.callbacks.onSpawnFloatingText(
            frogActor.pos.x,
            frogActor.pos.y - 20,
            "1UP!",
            "#4ade80",
            22,
          );
        }
      }
    }

    // 9. Update optional Lady Frog respawn & pickup after confirming survival
    this.updateLadyFrogBonus(dtSec, frogActor, frog, this.getLanesForRow(3));
  }

  private getLanesForRow(row: number): readonly Actor[] {
    if (this.pools) {
      return this.pools.getLanesInRow(row);
    }
    this.liveLaneActors.length = 0;
    for (const entity of this.laneQuery.entities) {
      if (entity instanceof Actor && !entity.isKilled && entity.get(LaneObjectComponent).active) {
        this.liveLaneActors.push(entity);
      }
    }
    return this.liveLaneActors;
  }

  private updateBayBonusEvents(dtSec: number): void {
    if (this.state.activeBonusBayIndex >= 0) {
      this.state.activeBonusBayTimerSec -= dtSec;
      if (this.state.activeBonusBayTimerSec <= 0) {
        this.state.clearTransientBayEvents();
        this.state.nextBayEventTimerSec =
          FLY_SPAWN_MIN_SEC + Math.random() * (FLY_SPAWN_MAX_SEC - FLY_SPAWN_MIN_SEC);
      }
      return;
    }

    this.state.nextBayEventTimerSec -= dtSec;
    if (this.state.nextBayEventTimerSec <= 0) {
      const emptyBays = this.state.getEmptyBayIndices();
      if (emptyBays.length > 0) {
        const chosen = emptyBays[Math.floor(Math.random() * emptyBays.length)];
        if (chosen !== undefined) {
          const spawnCroc = hasRiverPredators(this.state.level) && Math.random() < 0.35;
          this.state.setBayState(chosen, spawnCroc ? "croc" : "fly");
        }
      }
      this.state.nextBayEventTimerSec =
        FLY_SPAWN_MIN_SEC + Math.random() * (FLY_SPAWN_MAX_SEC - FLY_SPAWN_MIN_SEC);
    }
  }

  private updateLadyFrogBonus(
    dtSec: number,
    frogActor: Actor,
    frog: FrogComponent,
    laneActors: readonly Actor[],
  ): void {
    let activeLadyActor: Actor | null = null;
    let activeLadyComp: LaneObjectComponent | null = null;
    for (const actor of laneActors) {
      const comp = actor.get(LaneObjectComponent);
      if (comp.category === "lady_frog" && !comp.collected) {
        activeLadyActor = actor;
        activeLadyComp = comp;
        break;
      }
    }

    if (activeLadyActor && activeLadyComp) {
      const movedDist = Math.hypot(frogActor.pos.x - frog.prevX, frogActor.pos.y - frog.prevY);
      const useSweep = movedDist <= TILE_WIDTH * 1.6;
      const startX = useSweep ? frog.prevX : frogActor.pos.x;
      const startY = useSweep ? frog.prevY : frogActor.pos.y;
      if (
        !this.state.carryingLadyFrog &&
        isSegmentTouchingPoint(
          startX,
          startY,
          frogActor.pos.x,
          frogActor.pos.y,
          activeLadyActor.pos.x,
          activeLadyActor.pos.y,
          LADY_FROG_PICKUP_HALF_W,
          TILE_HEIGHT * 0.55,
        )
      ) {
        activeLadyComp.collected = true;
        activeLadyActor.graphics.isVisible = false;
        this.state.carryingLadyFrog = true;
        syncFrogGraphic(frogActor, frog, true);
        this.audio.playBonusPickup();
        this.particles.spawnScoreSparkle(frogActor.pos.x, frogActor.pos.y, "#f472b6");
        this.state.showBanner("ESCORTING LADY FROG! (+200)", "#f472b6", 2.2);
        this.callbacks.onSpawnFloatingText(
          frogActor.pos.x,
          frogActor.pos.y - 18,
          "ESCORT!",
          "#f472b6",
          18,
        );
      }
      return;
    }

    if (!this.state.carryingLadyFrog) {
      this.state.ladyFrogRespawnTimerSec -= dtSec;
      if (this.state.ladyFrogRespawnTimerSec <= 0) {
        this.state.ladyFrogRespawnTimerSec = LADY_FROG_RESPAWN_SEC;
        this.callbacks.onSpawnLadyFrog();
      }
    }
  }

  private resolveHomeBayLanding(frogActor: Actor, frog: FrogComponent): void {
    const bayIdx = findMatchingHomeBay(frogActor.pos.x);
    if (bayIdx < 0) {
      if (this.state.isGodMode) {
        resetFrogEntityToStart(frogActor, frog);
        return;
      }
      this.triggerFrogDeath(frogActor, frog, "bay_wall");
      return;
    }

    const bayState = this.state.bays[bayIdx];
    if (bayState === "filled" || bayState === "croc") {
      if (this.state.isGodMode) {
        resetFrogEntityToStart(frogActor, frog);
        return;
      }
      this.triggerFrogDeath(frogActor, frog, bayState === "croc" ? "predator" : "bay_wall");
      return;
    }

    const hadFly = bayState === "fly";
    const hadLadyFrog = this.state.carryingLadyFrog;

    this.state.setBayState(bayIdx, "filled");
    this.state.totalBaysFilled += 1;

    const timeBonus = Math.ceil(this.state.timeRemainingSec) * SCORE_TIME_PER_SEC;
    let totalAward = SCORE_HOME_BAY + timeBonus;
    if (hadFly) {
      totalAward += SCORE_BONUS_FLY;
      this.state.fliesCollected += 1;
    }
    if (hadLadyFrog) {
      totalAward += SCORE_LADY_FROG;
      this.state.ladyFrogsEscorted += 1;
    }

    const bayX = getHomeBayCenterX(bayIdx);
    const bayY = getRowCenterY(ROW_HOME_BAYS);

    const gotExtraLife = this.state.addScore(totalAward);
    this.particles.spawnScoreSparkle(bayX, bayY, hadLadyFrog ? "#f472b6" : "#4ade80");

    let popupText = `+${String(totalAward)}`;
    if (hadFly && hadLadyFrog) {
      popupText = `FLY & ESCORT +${String(totalAward)}!`;
    } else if (hadFly) {
      popupText = `FLY +${String(totalAward)}!`;
    } else if (hadLadyFrog) {
      popupText = `ESCORT +${String(totalAward)}!`;
    }
    this.callbacks.onSpawnFloatingText(
      bayX,
      bayY + 26,
      popupText,
      hadLadyFrog ? "#f472b6" : "#fde047",
      19,
    );

    if (this.state.baysFilledThisLevel >= HOME_BAY_COUNT) {
      const extraFromClear = this.state.addScore(SCORE_LEVEL_CLEAR);
      const earnedExtraLife = gotExtraLife || extraFromClear;
      if (earnedExtraLife) {
        this.audio.playExtraLife();
        this.callbacks.onSpawnFloatingText(bayX, bayY + 52, "1UP!", "#4ade80", 22);
      } else {
        this.audio.playLevelClear();
      }
      this.state.levelClearTimerSec = LEVEL_CLEAR_FREEZE_SEC;
      this.state.carryingLadyFrog = false;
      frogActor.graphics.isVisible = false;
      this.particles.spawnScoreSparkle(bayX, bayY, "#fde047");
      const clearBanner = earnedExtraLife
        ? `LEVEL ${String(this.state.level)} CLEAR! +${String(SCORE_LEVEL_CLEAR)} · 1UP!`
        : `LEVEL ${String(this.state.level)} CLEAR! +${String(SCORE_LEVEL_CLEAR)}`;
      this.state.showBanner(clearBanner, "#fde047", LEVEL_CLEAR_FREEZE_SEC);
      this.input.rumble?.({ durationMs: 260, weakMagnitude: 0.5, strongMagnitude: 0.35 });
    } else {
      if (gotExtraLife) {
        this.audio.playExtraLife();
        this.callbacks.onSpawnFloatingText(bayX, bayY + 52, "1UP!", "#4ade80", 22);
      } else {
        this.audio.playBayScored();
      }
      this.state.resetAttemptTimer();
      resetFrogEntityToStart(frogActor, frog);
      this.input.rumble?.({ durationMs: 110, weakMagnitude: 0.3, strongMagnitude: 0.15 });
    }
  }

  private triggerFrogDeath(frogActor: Actor, frog: FrogComponent, reason: DeathReason): void {
    this.state.lives = Math.max(0, this.state.lives - 1);
    this.state.lastDeathReason = reason;
    this.state.deathTimerSec = DEATH_FREEZE_SEC;
    this.state.carryingLadyFrog = false;
    frog.isHopping = false;
    frog.hopElapsedSec = 0;
    frog.hopTargetPlatform = null;
    frog.hopTargetSlotOffsetX = 0;
    frog.justLanded = false;
    frog.justLandedOnPlatform = false;
    frog.bufferedDirection = null;
    frog.lastCarrierVx = 0;
    frogActor.scale.setTo(1, 1);
    frogActor.graphics.isVisible = false;

    const x = frogActor.pos.x;
    const y = frogActor.pos.y;

    if (reason === "water" || reason === "edge") {
      this.audio.playSplash();
      this.particles.spawnSplash(x, y);
      this.callbacks.onSpawnFloatingText(
        x,
        y,
        reason === "edge" ? "SWEPT AWAY!" : "SPLASH!",
        "#38bdf8",
        18,
      );
    } else if (reason === "timeout") {
      this.audio.playSplat();
      this.particles.spawnSplat(x, y);
      this.state.showBanner("TIME UP!", "#f87171", 1.2);
      this.callbacks.onSpawnFloatingText(x, y, "TIME UP!", "#f87171", 20);
    } else if (reason === "predator") {
      this.audio.playSplat();
      this.particles.spawnSplat(x, y);
      this.callbacks.onSpawnFloatingText(x, y, "CHOMPED!", "#fb923c", 19);
    } else {
      this.audio.playSplat();
      this.particles.spawnSplat(x, y);
      this.callbacks.onSpawnFloatingText(
        x,
        y,
        reason === "bay_wall" ? "BONK!" : "SPLAT!",
        "#f87171",
        19,
      );
    }

    this.state.triggerScreenShake(7, 0.25);
    this.input.rumble?.({ durationMs: 220, weakMagnitude: 0.65, strongMagnitude: 0.5 });
  }
}
