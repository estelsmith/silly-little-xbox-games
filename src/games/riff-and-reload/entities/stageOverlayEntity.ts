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
const COLOR_SPOTLIGHT_MID = Color.fromRGB(249, 115, 22, 0.065);
const COLOR_SPOTLIGHT_HIGH = Color.fromRGB(239, 68, 68, 0.095);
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
const SPOTLIGHT_LEFT = vec(220, 140);
const SPOTLIGHT_RIGHT = vec(ARENA_WIDTH - 220, 140);

const RING_COS: readonly number[] = Array.from({ length: CENTER_RING_SEGMENTS }, (_, i) =>
  Math.cos((i / CENTER_RING_SEGMENTS) * Math.PI * 2),
);
const RING_SIN: readonly number[] = Array.from({ length: CENTER_RING_SEGMENTS }, (_, i) =>
  Math.sin((i / CENTER_RING_SEGMENTS) * Math.PI * 2),
);

let cachedStageFloorGraphic: Canvas | null = null;

/**
 * Renders the static concert-stage backdrop + grid once into a cached Canvas
 * so per-frame stage drawing never re-issues static floor grid drawLine calls.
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
      },
    });
  }
  return cachedStageFloorGraphic;
}

export function createStageOverlayEntity(state: MatchState): Actor {
  const stage = new Actor({
    pos: vec(0, 0),
    z: 1,
  });
  stage.graphics.localBounds = BoundingBox.fromDimension(ARENA_WIDTH, ARENA_HEIGHT, vec(0, 0));

  // Distinct per-vertex Vectors so Excalibur's deferred WebGL draw queue never aliases endpoints
  const ringPoints: readonly Vector[] = Array.from({ length: CENTER_RING_SEGMENTS }, () =>
    vec(0, 0),
  );

  stage.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
    // 1. Center stage beat ring
    const beatPulse = Math.max(0, 1 - Math.min(state.beatPhase, 1 - state.beatPhase) * 6);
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

    // 2. Overhead reactive stage spotlights
    const spotColor = state.isOverdrive
      ? COLOR_SPOTLIGHT_HIGH
      : state.intensity >= 0.35
        ? COLOR_SPOTLIGHT_MID
        : COLOR_SPOTLIGHT_LOW;
    const spotRadius = 180 + state.intensity * 65 + beatPulse * 18;
    ctx.drawCircle(SPOTLIGHT_LEFT, spotRadius, spotColor);
    ctx.drawCircle(SPOTLIGHT_RIGHT, spotRadius, spotColor);

    // 3. Reactive arena perimeter border (pulses with beat & Overdrive)
    const borderColor = state.isOverdrive
      ? COLOR_STAGE_BORDER_OVERDRIVE
      : beatPulse > 0.35 && state.intensity >= 0.28
        ? COLOR_STAGE_BORDER_BEAT
        : COLOR_STAGE_BORDER_BASE;
    const borderWidth = state.isOverdrive ? 5 : 4;
    ctx.drawLine(CORNER_TL, CORNER_TR, borderColor, borderWidth);
    ctx.drawLine(CORNER_TR, CORNER_BR, borderColor, borderWidth);
    ctx.drawLine(CORNER_BR, CORNER_BL, borderColor, borderWidth);
    ctx.drawLine(CORNER_BL, CORNER_TL, borderColor, borderWidth);
  };

  return stage;
}
