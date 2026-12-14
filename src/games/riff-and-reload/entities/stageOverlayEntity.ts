import {
  Actor,
  BoundingBox,
  Canvas,
  Color,
  vec,
  type ExcaliburGraphicsContext,
  type Vector,
} from "excalibur";
import { ARENA_HEIGHT, ARENA_MARGIN, ARENA_WIDTH } from "../config.ts";
import type { MatchState } from "../state/matchState.ts";

const GRID_STEP = 80;
const COLOR_CENTER_RING = Color.fromRGB(92, 42, 68, 0.28);
const COLOR_STAGE_BORDER_BASE = Color.fromRGB(91, 33, 52, 0.9);
const COLOR_STAGE_BORDER_OVERDRIVE = Color.fromRGB(239, 68, 68, 0.95);
const COLOR_STAGE_BORDER_BEAT = Color.fromRGB(249, 115, 22, 0.88);
const COLOR_SPOTLIGHT_LOW = Color.fromRGB(56, 189, 248, 0.045);
const COLOR_SPOTLIGHT_LOW_INNER = Color.fromRGB(56, 189, 248, 0.035);
const COLOR_SPOTLIGHT_MID = Color.fromRGB(249, 115, 22, 0.065);
const COLOR_SPOTLIGHT_MID_INNER = Color.fromRGB(249, 115, 22, 0.045);
const COLOR_SPOTLIGHT_HIGH = Color.fromRGB(239, 68, 68, 0.09);
const COLOR_SPOTLIGHT_HIGH_INNER = Color.fromRGB(239, 68, 68, 0.055);
const COLOR_SPOTLIGHT_STROBE = Color.fromRGB(254, 240, 138, 0.085);
const COLOR_SPOTLIGHT_STROBE_INNER = Color.fromRGB(254, 240, 138, 0.055);
const COLOR_CROWD_BASE = Color.fromRGB(36, 26, 56, 0.82);
const COLOR_CROWD_OVERDRIVE = Color.fromRGB(88, 28, 48, 0.88);
const COLOR_VIGNETTE_RED = Color.fromHex("#ef4444");
const CENTER_RING_SEGMENTS = 32;

const LEFT = ARENA_MARGIN;
const RIGHT = ARENA_WIDTH - ARENA_MARGIN;
const TOP = ARENA_MARGIN;
const BOTTOM = ARENA_HEIGHT - ARENA_MARGIN;
const CX = ARENA_WIDTH / 2;
const CY = ARENA_HEIGHT / 2;

const CORNER_TL = vec(LEFT, TOP);
const CORNER_TR = vec(RIGHT, TOP);
const CORNER_BR = vec(RIGHT, BOTTOM);
const CORNER_BL = vec(LEFT, BOTTOM);

const CROWD_Y_SLOTS: readonly number[] = [292, 320, 348, 376, 404, 432];

const RING_COS: readonly number[] = Array.from({ length: CENTER_RING_SEGMENTS }, (_, i) =>
  Math.cos((i / CENTER_RING_SEGMENTS) * Math.PI * 2),
);
const RING_SIN: readonly number[] = Array.from({ length: CENTER_RING_SEGMENTS }, (_, i) =>
  Math.sin((i / CENTER_RING_SEGMENTS) * Math.PI * 2),
);

const VIGNETTE_OUTER_TOP = vec(0, 0);
const VIGNETTE_OUTER_BOTTOM = vec(0, ARENA_HEIGHT - 22);
const VIGNETTE_OUTER_LEFT = vec(0, 22);
const VIGNETTE_OUTER_RIGHT = vec(ARENA_WIDTH - 22, 22);
const VIGNETTE_INNER_TOP = vec(22, 22);
const VIGNETTE_INNER_BOTTOM = vec(22, ARENA_HEIGHT - 44);
const VIGNETTE_INNER_LEFT = vec(22, 44);
const VIGNETTE_INNER_RIGHT = vec(ARENA_WIDTH - 44, 44);

let cachedStageFloorGraphic: Canvas | null = null;

export function clearStageFloorGraphicCache(): void {
  cachedStageFloorGraphic = null;
}

function drawSpeakerStack(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.fillStyle = "#181422";
  ctx.strokeStyle = "#3f3254";
  ctx.lineWidth = 1.5;
  ctx.fillRect(x, y, 22, 76);
  ctx.strokeRect(x, y, 22, 76);

  ctx.fillStyle = "#241d34";
  ctx.strokeStyle = "#5b4875";
  ctx.lineWidth = 1;
  for (const cy of [y + 18, y + 38, y + 58]) {
    ctx.beginPath();
    ctx.arc(x + 11, cy, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#0b0910";
    ctx.beginPath();
    ctx.arc(x + 11, cy, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#241d34";
  }
}

/**
 * Renders the static concert-stage backdrop, floor grid, and side speaker stacks
 * once into a cached Canvas so per-frame stage drawing never re-issues static geometry.
 */
export function getStageFloorGraphic(): Canvas {
  if (!cachedStageFloorGraphic) {
    cachedStageFloorGraphic = new Canvas({
      width: ARENA_WIDTH,
      height: ARENA_HEIGHT,
      cache: true,
      draw: (ctx: CanvasRenderingContext2D) => {
        ctx.fillStyle = "#0e0c14";
        ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

        // Subtle outer concert-pit darkness around stage perimeter
        ctx.fillStyle = "#09070e";
        ctx.fillRect(0, 0, LEFT, ARENA_HEIGHT);
        ctx.fillRect(RIGHT, 0, LEFT, ARENA_HEIGHT);

        ctx.strokeStyle = "rgba(48, 34, 64, 0.24)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = LEFT + GRID_STEP; x < RIGHT; x += GRID_STEP) {
          ctx.moveTo(x, TOP);
          ctx.lineTo(x, BOTTOM);
        }
        for (let y = TOP + GRID_STEP; y < BOTTOM; y += GRID_STEP) {
          ctx.moveTo(LEFT, y);
          ctx.lineTo(RIGHT, y);
        }
        ctx.stroke();

        // Stage-edge speaker stacks in left/right outer margins (clear of HUD & crowd pit)
        drawSpeakerStack(ctx, 6, 178);
        drawSpeakerStack(ctx, 6, 468);
        drawSpeakerStack(ctx, ARENA_WIDTH - 28, 178);
        drawSpeakerStack(ctx, ARENA_WIDTH - 28, 468);
      },
    });
  }
  return cachedStageFloorGraphic;
}

export interface StageSpotlightTargets {
  readonly playerPos?: Vector;
  readonly bossPos?: Vector;
}

export function createStageOverlayEntity(
  state: MatchState,
  getTargets?: () => StageSpotlightTargets,
): Actor {
  const stage = new Actor({
    pos: vec(0, 0),
    z: 1,
  });
  stage.graphics.localBounds = BoundingBox.fromDimension(ARENA_WIDTH, ARENA_HEIGHT, vec(0, 0));

  // Distinct per-vertex Vectors so Excalibur's deferred WebGL draw queue never aliases endpoints
  const ringPoints: readonly Vector[] = Array.from({ length: CENTER_RING_SEGMENTS }, () =>
    vec(0, 0),
  );
  const spotLeftPos = vec(240, 180);
  const spotRightPos = vec(ARENA_WIDTH - 240, 180);
  const crowdLeftHeads: readonly Vector[] = CROWD_Y_SLOTS.map((y) => vec(16, y));
  const crowdLeftShoulders: readonly Vector[] = CROWD_Y_SLOTS.map((y) => vec(11, y));
  const crowdRightHeads: readonly Vector[] = CROWD_Y_SLOTS.map((y) => vec(ARENA_WIDTH - 16, y));
  const crowdRightShoulders: readonly Vector[] = CROWD_Y_SLOTS.map((y) => vec(ARENA_WIDTH - 11, y));

  stage.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
    const beatPulse = Math.max(0, 1 - Math.min(state.beatPhase, 1 - state.beatPhase) * 6);

    // 1. Center stage beat ring
    const ringRadius = 110 + beatPulse * 10;
    for (let i = 0; i < CENTER_RING_SEGMENTS; i += 1) {
      const pt = ringPoints[i];
      if (pt) {
        const c = RING_COS[i] ?? 1;
        const s = RING_SIN[i] ?? 0;
        pt.setTo(CX + c * ringRadius, CY + s * ringRadius);
      }
    }
    for (let i = 0; i < CENTER_RING_SEGMENTS; i += 1) {
      const p0 = ringPoints[i];
      const p1 = ringPoints[(i + 1) % CENTER_RING_SEGMENTS];
      if (p0 && p1) {
        ctx.drawLine(p0, p1, COLOR_CENTER_RING, 2);
      }
    }

    // 2. Dynamic sweeping overhead spotlights (tracking player/boss, strobing on Overdrive/Enraged)
    const sweepAngle = state.beatPhase * Math.PI * 2;
    const targets = getTargets?.();
    let leftX = 270 + Math.sin(sweepAngle) * 70;
    let leftY = 200 + Math.cos(sweepAngle) * 45;
    if (targets?.playerPos) {
      leftX = leftX * 0.68 + targets.playerPos.x * 0.32;
      leftY = leftY * 0.68 + targets.playerPos.y * 0.32;
    }
    let rightX = ARENA_WIDTH - 270 - Math.sin(sweepAngle) * 70;
    let rightY = 200 - Math.cos(sweepAngle) * 45;
    if (targets?.bossPos) {
      rightX = rightX * 0.55 + targets.bossPos.x * 0.45;
      rightY = rightY * 0.55 + targets.bossPos.y * 0.45;
    } else if (targets?.playerPos) {
      rightX = rightX * 0.8 + (ARENA_WIDTH - targets.playerPos.x) * 0.2;
      rightY = rightY * 0.8 + targets.playerPos.y * 0.2;
    }
    spotLeftPos.setTo(leftX, leftY);
    spotRightPos.setTo(rightX, rightY);

    const isHighEnergy = state.isOverdrive || state.bossEnraged;
    const strobeOnBeat = isHighEnergy && beatPulse > 0.45;
    const spotColor = strobeOnBeat
      ? COLOR_SPOTLIGHT_STROBE
      : isHighEnergy
        ? COLOR_SPOTLIGHT_HIGH
        : state.intensity >= 0.35
          ? COLOR_SPOTLIGHT_MID
          : COLOR_SPOTLIGHT_LOW;
    const innerSpotColor = strobeOnBeat
      ? COLOR_SPOTLIGHT_STROBE_INNER
      : isHighEnergy
        ? COLOR_SPOTLIGHT_HIGH_INNER
        : state.intensity >= 0.35
          ? COLOR_SPOTLIGHT_MID_INNER
          : COLOR_SPOTLIGHT_LOW_INNER;
    const spotRadius = 175 + state.intensity * 65 + beatPulse * 20;

    ctx.drawCircle(spotLeftPos, spotRadius, spotColor);
    ctx.drawCircle(spotLeftPos, spotRadius * 0.62, innerSpotColor);
    ctx.drawCircle(spotRightPos, spotRadius, spotColor);
    ctx.drawCircle(spotRightPos, spotRadius * 0.62, innerSpotColor);

    // 3. Beat-bouncing crowd silhouettes along outer side margins
    const crowdColor = isHighEnergy ? COLOR_CROWD_OVERDRIVE : COLOR_CROWD_BASE;
    for (let i = 0; i < CROWD_Y_SLOTS.length; i += 1) {
      const baseY = CROWD_Y_SLOTS[i] ?? 320;
      const bounce = (i % 2 === 0 ? beatPulse : 1 - beatPulse) * 3.5;

      const lh = crowdLeftHeads[i];
      const ls = crowdLeftShoulders[i];
      if (lh && ls) {
        lh.setTo(18 + bounce, baseY);
        ls.setTo(11 + bounce * 0.6, baseY);
        ctx.drawCircle(ls, 9.5, crowdColor);
        ctx.drawCircle(lh, 5.5, crowdColor);
      }

      const rh = crowdRightHeads[i];
      const rs = crowdRightShoulders[i];
      if (rh && rs) {
        rh.setTo(ARENA_WIDTH - 18 - bounce, baseY);
        rs.setTo(ARENA_WIDTH - 11 - bounce * 0.6, baseY);
        ctx.drawCircle(rs, 9.5, crowdColor);
        ctx.drawCircle(rh, 5.5, crowdColor);
      }
    }

    // 4. Reactive arena perimeter border (pulses with beat & Overdrive)
    const borderColor = isHighEnergy
      ? COLOR_STAGE_BORDER_OVERDRIVE
      : beatPulse > 0.35 && state.intensity >= 0.28
        ? COLOR_STAGE_BORDER_BEAT
        : COLOR_STAGE_BORDER_BASE;
    const borderWidth = isHighEnergy ? 5 : 4;
    ctx.drawLine(CORNER_TL, CORNER_TR, borderColor, borderWidth);
    ctx.drawLine(CORNER_TR, CORNER_BR, borderColor, borderWidth);
    ctx.drawLine(CORNER_BR, CORNER_BL, borderColor, borderWidth);
    ctx.drawLine(CORNER_BL, CORNER_TL, borderColor, borderWidth);
  };

  return stage;
}

export function createDamageVignetteEntity(
  state: MatchState,
  getPlayerHpRatio: () => number,
): Actor {
  const vignette = new Actor({
    pos: vec(0, 0),
    z: 48,
  });
  vignette.graphics.localBounds = BoundingBox.fromDimension(ARENA_WIDTH, ARENA_HEIGHT, vec(0, 0));

  vignette.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
    const damageAlpha = Math.max(0, Math.min(1, state.damageFlashTimerSec / 0.32)) * 0.42;
    const hpRatio = getPlayerHpRatio();
    let lowHpAlpha = 0;
    if (
      hpRatio > 0 &&
      hpRatio <= 0.25 &&
      !state.isGameOver &&
      !state.isPaused &&
      !state.isChoosingPerk &&
      !state.isLobby
    ) {
      const beatPulse = Math.max(0, 1 - Math.min(state.beatPhase, 1 - state.beatPhase) * 6);
      const urgency = 0.5 + ((0.25 - hpRatio) / 0.25) * 0.5;
      lowHpAlpha = (0.12 + beatPulse * 0.16) * urgency;
    }

    const outerAlpha = Math.min(0.52, Math.max(damageAlpha, lowHpAlpha));
    if (outerAlpha <= 0.01) {
      return;
    }

    ctx.save();
    ctx.opacity = outerAlpha;
    ctx.drawRectangle(VIGNETTE_OUTER_TOP, ARENA_WIDTH, 22, COLOR_VIGNETTE_RED);
    ctx.drawRectangle(VIGNETTE_OUTER_BOTTOM, ARENA_WIDTH, 22, COLOR_VIGNETTE_RED);
    ctx.drawRectangle(VIGNETTE_OUTER_LEFT, 22, ARENA_HEIGHT - 44, COLOR_VIGNETTE_RED);
    ctx.drawRectangle(VIGNETTE_OUTER_RIGHT, 22, ARENA_HEIGHT - 44, COLOR_VIGNETTE_RED);

    ctx.opacity = outerAlpha * 0.45;
    ctx.drawRectangle(VIGNETTE_INNER_TOP, ARENA_WIDTH - 44, 22, COLOR_VIGNETTE_RED);
    ctx.drawRectangle(VIGNETTE_INNER_BOTTOM, ARENA_WIDTH - 44, 22, COLOR_VIGNETTE_RED);
    ctx.drawRectangle(VIGNETTE_INNER_LEFT, 22, ARENA_HEIGHT - 88, COLOR_VIGNETTE_RED);
    ctx.drawRectangle(VIGNETTE_INNER_RIGHT, 22, ARENA_HEIGHT - 88, COLOR_VIGNETTE_RED);
    ctx.restore();
  };

  return vignette;
}
