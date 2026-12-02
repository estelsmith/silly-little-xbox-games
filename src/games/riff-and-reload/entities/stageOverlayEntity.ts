import { Actor, BoundingBox, Color, vec, type ExcaliburGraphicsContext } from "excalibur";
import { ARENA_HEIGHT, ARENA_MARGIN, ARENA_WIDTH } from "../config.ts";
import type { MatchState } from "../state/matchState.ts";

const GRID_STEP = 80;
const COLOR_FLOOR_GRID = Color.fromRGB(48, 34, 64, 0.24);
const COLOR_CENTER_RING = Color.fromRGB(92, 42, 68, 0.28);
const COLOR_STAGE_BORDER_BASE = Color.fromRGB(91, 33, 52, 0.9);
const COLOR_STAGE_BORDER_OVERDRIVE = Color.fromRGB(239, 68, 68, 0.95);
const COLOR_STAGE_BORDER_BEAT = Color.fromRGB(249, 115, 22, 0.88);
const COLOR_SPOTLIGHT_LOW = Color.fromRGB(56, 189, 248, 0.045);
const COLOR_SPOTLIGHT_MID = Color.fromRGB(249, 115, 22, 0.065);
const COLOR_SPOTLIGHT_HIGH = Color.fromRGB(239, 68, 68, 0.095);
const CENTER_RING_SEGMENTS = 32;

export function createStageOverlayEntity(state: MatchState): Actor {
  const stage = new Actor({
    pos: vec(0, 0),
    z: 1,
  });
  stage.graphics.localBounds = BoundingBox.fromDimension(ARENA_WIDTH, ARENA_HEIGHT, vec(0, 0));

  const left = ARENA_MARGIN;
  const right = ARENA_WIDTH - ARENA_MARGIN;
  const top = ARENA_MARGIN;
  const bottom = ARENA_HEIGHT - ARENA_MARGIN;
  const cx = ARENA_WIDTH / 2;
  const cy = ARENA_HEIGHT / 2;

  stage.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
    // 1. Subtle concert-stage floor grid
    for (let x = left + GRID_STEP; x < right; x += GRID_STEP) {
      ctx.drawLine(vec(x, top), vec(x, bottom), COLOR_FLOOR_GRID, 1);
    }
    for (let y = top + GRID_STEP; y < bottom; y += GRID_STEP) {
      ctx.drawLine(vec(left, y), vec(right, y), COLOR_FLOOR_GRID, 1);
    }

    // 2. Center stage beat ring
    const beatPulse = Math.max(0, 1 - Math.min(state.beatPhase, 1 - state.beatPhase) * 6);
    const ringRadius = 110 + beatPulse * 10;
    for (let i = 0; i < CENTER_RING_SEGMENTS; i += 1) {
      const a0 = (i / CENTER_RING_SEGMENTS) * Math.PI * 2;
      const a1 = ((i + 1) / CENTER_RING_SEGMENTS) * Math.PI * 2;
      ctx.drawLine(
        vec(cx + Math.cos(a0) * ringRadius, cy + Math.sin(a0) * ringRadius),
        vec(cx + Math.cos(a1) * ringRadius, cy + Math.sin(a1) * ringRadius),
        COLOR_CENTER_RING,
        2,
      );
    }

    // 3. Overhead reactive stage spotlights
    const spotColor = state.isOverdrive
      ? COLOR_SPOTLIGHT_HIGH
      : state.intensity >= 0.35
        ? COLOR_SPOTLIGHT_MID
        : COLOR_SPOTLIGHT_LOW;
    const spotRadius = 180 + state.intensity * 65 + beatPulse * 18;
    ctx.drawCircle(vec(220, 140), spotRadius, spotColor);
    ctx.drawCircle(vec(ARENA_WIDTH - 220, 140), spotRadius, spotColor);

    // 4. Reactive arena perimeter border (pulses with beat & Overdrive)
    const borderColor = state.isOverdrive
      ? COLOR_STAGE_BORDER_OVERDRIVE
      : beatPulse > 0.35 && state.intensity >= 0.28
        ? COLOR_STAGE_BORDER_BEAT
        : COLOR_STAGE_BORDER_BASE;
    const borderWidth = state.isOverdrive ? 5 : 4;
    ctx.drawLine(vec(left, top), vec(right, top), borderColor, borderWidth);
    ctx.drawLine(vec(right, top), vec(right, bottom), borderColor, borderWidth);
    ctx.drawLine(vec(right, bottom), vec(left, bottom), borderColor, borderWidth);
    ctx.drawLine(vec(left, bottom), vec(left, top), borderColor, borderWidth);
  };

  return stage;
}
