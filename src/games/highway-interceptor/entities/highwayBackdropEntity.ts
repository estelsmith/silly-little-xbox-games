import {
  Actor,
  BoundingBox,
  CollisionType,
  Color,
  vec,
  type ExcaliburGraphicsContext,
  type Vector,
} from "excalibur";
import {
  GUARDRAIL_LEFT_X,
  GUARDRAIL_RIGHT_X,
  HIGHWAY_HEIGHT,
  HIGHWAY_WIDTH,
  LANE_CENTERS,
  LANE_COUNT,
  LANE_WIDTH,
  ROAD_LEFT_X,
  ROAD_RIGHT_X,
  ROAD_WIDTH,
  SHOULDER_WIDTH,
  getSectorTheme,
} from "../config.ts";
import type { HighwayMatchState } from "../state/matchState.ts";

interface SectorColorPalette {
  readonly oceanDeep: Color;
  readonly oceanMid: Color;
  readonly sand: Color;
  readonly cliff: Color;
  readonly road: Color;
  readonly shoulder: Color;
}

const SECTOR_PALETTES: readonly SectorColorPalette[] = [1, 2, 3, 4].map((sector) => {
  const theme = getSectorTheme(sector);
  return {
    oceanDeep: Color.fromHex(theme.oceanDeepHex),
    oceanMid: Color.fromHex(theme.oceanMidHex),
    sand: Color.fromHex(theme.sandHex),
    cliff: Color.fromHex(theme.cliffHex),
    road: Color.fromHex(theme.roadHex),
    shoulder: Color.fromHex(theme.shoulderHex),
  };
});

const COLOR_WAVE_FOAM = Color.fromRGB(224, 242, 254, 0.36);
const COLOR_SURF_EDGE = Color.fromRGB(240, 249, 255, 0.62);
const COLOR_CLIFF_ROCK = Color.fromHex("#4b5563");
const COLOR_PALM_TRUNK = Color.fromHex("#78350f");
const COLOR_PALM_FROND = Color.fromHex("#15803d");
const COLOR_PALM_FROND_HI = Color.fromHex("#22c55e");
const COLOR_GUARDRAIL = Color.fromHex("#cbd5e1");
const COLOR_GUARDRAIL_POST = Color.fromHex("#64748b");
const COLOR_EDGE_LINE = Color.fromHex("#facc15");
const COLOR_LANE_DASH = Color.fromHex("#e2e8f0");
const COLOR_RUMBLE_RED = Color.fromHex("#dc2626");
const COLOR_RUMBLE_WHITE = Color.fromHex("#f1f5f9");
const COLOR_SPEED_LINE = Color.fromRGB(224, 242, 254, 0.25);
const COLOR_VAN_ARROW = Color.fromHex("#4ade80");
const COLOR_VAN_ARROW_BG = Color.fromRGB(15, 23, 42, 0.82);

const INITIAL_POOL_SIZE = 384;

export function createHighwayBackdropEntity(state: HighwayMatchState): Actor {
  const actor = new Actor({
    name: "highway-backdrop",
    pos: vec(0, 0),
    z: 0,
    collisionType: CollisionType.PreventCollision,
  });

  // Explicit bounds so Excalibur's OffscreenSystem never culls the full-screen road renderer
  actor.graphics.localBounds = BoundingBox.fromDimension(HIGHWAY_WIDTH, HIGHWAY_HEIGHT, vec(0, 0));

  // Pre-allocated distinct Vectors for WebGL queued draw calls (never wrap or alias within a frame!)
  const pointPool: Vector[] = Array.from({ length: INITIAL_POOL_SIZE }, () => vec(0, 0));

  const fallbackPalette: SectorColorPalette = {
    oceanDeep: Color.fromHex("#0b4f78"),
    oceanMid: Color.fromHex("#0e7490"),
    sand: Color.fromHex("#d9b37c"),
    cliff: Color.fromHex("#2d4a36"),
    road: Color.fromHex("#272c38"),
    shoulder: Color.fromHex("#363c4a"),
  };

  actor.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
    const palette =
      SECTOR_PALETTES[(Math.max(1, state.sector) - 1) % SECTOR_PALETTES.length] ?? fallbackPalette;
    const scrollY = state.roadScrollY;
    let ptIdx = 0;
    const nextVec = (x: number, y: number): Vector => {
      let v = pointPool[ptIdx];
      if (!v) {
        v = vec(x, y);
        pointPool.push(v);
      } else {
        v.setTo(x, y);
      }
      ptIdx += 1;
      return v;
    };

    // 1. Coastal Ocean (left) & Cliffside Terrain (right)
    ctx.drawRectangle(nextVec(0, 0), 210, HIGHWAY_HEIGHT, palette.oceanDeep);
    ctx.drawRectangle(nextVec(165, 0), 72, HIGHWAY_HEIGHT, palette.oceanMid);
    ctx.drawRectangle(nextVec(230, 0), GUARDRAIL_LEFT_X - 230, HIGHWAY_HEIGHT, palette.sand);
    ctx.drawRectangle(
      nextVec(GUARDRAIL_RIGHT_X, 0),
      HIGHWAY_WIDTH - GUARDRAIL_RIGHT_X,
      HIGHWAY_HEIGHT,
      palette.cliff,
    );

    // 2. Animated coastal ocean waves & shoreline foam
    const waveCycle = 120;
    const waveOffset = (((scrollY * 0.55) % waveCycle) + waveCycle) % waveCycle;
    const sway = Math.sin(state.elapsedSec * 2.2) * 8;
    for (let y = -waveCycle + waveOffset; y < HIGHWAY_HEIGHT + waveCycle; y += waveCycle) {
      ctx.drawRectangle(nextVec(220 + sway * 0.45, y), 14, 58, COLOR_SURF_EDGE);
      ctx.drawRectangle(nextVec(120 + sway, y + 26), 10, 44, COLOR_WAVE_FOAM);
      ctx.drawRectangle(nextVec(52 - sway * 0.7, y + 60), 8, 38, COLOR_WAVE_FOAM);
    }

    // 3. Highway asphalt & shoulders
    ctx.drawRectangle(
      nextVec(GUARDRAIL_LEFT_X, 0),
      SHOULDER_WIDTH,
      HIGHWAY_HEIGHT,
      palette.shoulder,
    );
    ctx.drawRectangle(nextVec(ROAD_RIGHT_X, 0), SHOULDER_WIDTH, HIGHWAY_HEIGHT, palette.shoulder);
    ctx.drawRectangle(nextVec(ROAD_LEFT_X, 0), ROAD_WIDTH, HIGHWAY_HEIGHT, palette.road);

    // 4. Rumble strips along road edges
    const rumblePeriod = 48;
    const rumbleOffset = ((scrollY % rumblePeriod) + rumblePeriod) % rumblePeriod;
    for (
      let y = -rumblePeriod + rumbleOffset;
      y < HIGHWAY_HEIGHT + rumblePeriod;
      y += rumblePeriod
    ) {
      ctx.drawRectangle(nextVec(ROAD_LEFT_X - 6, y), 6, 24, COLOR_RUMBLE_RED);
      ctx.drawRectangle(nextVec(ROAD_LEFT_X - 6, y + 24), 6, 24, COLOR_RUMBLE_WHITE);
      ctx.drawRectangle(nextVec(ROAD_RIGHT_X, y), 6, 24, COLOR_RUMBLE_RED);
      ctx.drawRectangle(nextVec(ROAD_RIGHT_X, y + 24), 6, 24, COLOR_RUMBLE_WHITE);
    }

    // 5. Steel guardrails & scrolling posts
    ctx.drawRectangle(nextVec(GUARDRAIL_LEFT_X - 5, 0), 6, HIGHWAY_HEIGHT, COLOR_GUARDRAIL);
    ctx.drawRectangle(nextVec(GUARDRAIL_RIGHT_X - 1, 0), 6, HIGHWAY_HEIGHT, COLOR_GUARDRAIL);
    const postPeriod = 80;
    const postOffset = ((scrollY % postPeriod) + postPeriod) % postPeriod;
    for (let y = -postPeriod + postOffset; y < HIGHWAY_HEIGHT + postPeriod; y += postPeriod) {
      ctx.drawRectangle(nextVec(GUARDRAIL_LEFT_X - 9, y), 5, 10, COLOR_GUARDRAIL_POST);
      ctx.drawRectangle(nextVec(GUARDRAIL_RIGHT_X + 4, y), 5, 10, COLOR_GUARDRAIL_POST);
    }

    // 6. Solid golden road edge lines
    ctx.drawRectangle(nextVec(ROAD_LEFT_X + 3, 0), 4, HIGHWAY_HEIGHT, COLOR_EDGE_LINE);
    ctx.drawRectangle(nextVec(ROAD_RIGHT_X - 7, 0), 4, HIGHWAY_HEIGHT, COLOR_EDGE_LINE);

    // 7. Scrolling dashed white lane dividers
    const dashPeriod = 84;
    const dashLen = 42;
    const dashOffset = ((scrollY % dashPeriod) + dashPeriod) % dashPeriod;
    for (let lane = 1; lane < LANE_COUNT; lane += 1) {
      const dividerX = ROAD_LEFT_X + lane * LANE_WIDTH - 2.5;
      for (let y = -dashPeriod + dashOffset; y < HIGHWAY_HEIGHT + dashPeriod; y += dashPeriod) {
        ctx.drawRectangle(nextVec(dividerX, y), 5, dashLen, COLOR_LANE_DASH);
      }
    }

    // 8. Scrolling palm trees & coastal rocks on the beach and cliffside
    const sceneryPeriod = 220;
    const sceneryOffset = ((scrollY % sceneryPeriod) + sceneryPeriod) % sceneryPeriod;
    for (
      let y = -sceneryPeriod + sceneryOffset;
      y < HIGHWAY_HEIGHT + sceneryPeriod;
      y += sceneryPeriod
    ) {
      // Right cliffside rock outcrop
      ctx.drawCircle(nextVec(1170, y + 40), 30, COLOR_CLIFF_ROCK);
      ctx.drawCircle(nextVec(1195, y + 66), 22, COLOR_CLIFF_ROCK);

      // Right palm tree
      const rx = 1072;
      const ry = y + 120;
      ctx.drawCircle(nextVec(rx, ry), 26, COLOR_PALM_FROND);
      ctx.drawCircle(nextVec(rx - 14, ry - 12), 14, COLOR_PALM_FROND_HI);
      ctx.drawCircle(nextVec(rx + 15, ry + 10), 14, COLOR_PALM_FROND_HI);
      ctx.drawCircle(nextVec(rx, ry), 6, COLOR_PALM_TRUNK);

      // Left beachside palm tree
      const lx = 256;
      const ly = y + 30;
      ctx.drawCircle(nextVec(lx, ly), 22, COLOR_PALM_FROND);
      ctx.drawCircle(nextVec(lx - 11, ly + 10), 11, COLOR_PALM_FROND_HI);
      ctx.drawCircle(nextVec(lx + 11, ly - 10), 11, COLOR_PALM_FROND_HI);
      ctx.drawCircle(nextVec(lx, ly), 5, COLOR_PALM_TRUNK);
    }

    // 9. High-speed edge wind streaks above 140 MPH
    if (state.speedMph > 140) {
      const streakPeriod = 140;
      const streakOffset = (((scrollY * 1.6) % streakPeriod) + streakPeriod) % streakPeriod;
      for (
        let y = -streakPeriod + streakOffset;
        y < HIGHWAY_HEIGHT + streakPeriod;
        y += streakPeriod
      ) {
        ctx.drawRectangle(nextVec(306, y), 3, 46, COLOR_SPEED_LINE);
        ctx.drawRectangle(nextVec(970, y + 64), 3, 46, COLOR_SPEED_LINE);
      }
    }

    // 10. Weapons Van approach lane beacon at bottom of highway
    if (state.vanApproachTimerSec > 0 && !state.vanActive) {
      const laneX = LANE_CENTERS[state.vanLaneIndex] ?? LANE_CENTERS[2] ?? 717.5;
      const pulse = 0.55 + 0.45 * Math.sin(state.elapsedSec * 12);
      ctx.save();
      ctx.opacity = pulse;
      ctx.drawCircle(nextVec(laneX, HIGHWAY_HEIGHT - 64), 22, COLOR_VAN_ARROW_BG);
      ctx.drawLine(
        nextVec(laneX - 10, HIGHWAY_HEIGHT - 58),
        nextVec(laneX, HIGHWAY_HEIGHT - 72),
        COLOR_VAN_ARROW,
        4,
      );
      ctx.drawLine(
        nextVec(laneX, HIGHWAY_HEIGHT - 72),
        nextVec(laneX + 10, HIGHWAY_HEIGHT - 58),
        COLOR_VAN_ARROW,
        4,
      );
      ctx.restore();
    }
  };

  return actor;
}
