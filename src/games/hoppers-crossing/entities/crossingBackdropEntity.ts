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
  BOARD_BOTTOM_Y,
  BOARD_HEIGHT,
  BOARD_LEFT_X,
  BOARD_RIGHT_X,
  BOARD_TOP_Y,
  BOARD_WIDTH,
  CROSSING_HEIGHT,
  CROSSING_WIDTH,
  GRID_COLS,
  HOME_BAY_COUNT,
  ROW_HIGHWAY_BOTTOM,
  ROW_HIGHWAY_TOP,
  ROW_HOME_BAYS,
  ROW_MEDIAN,
  ROW_RIVER_BOTTOM,
  ROW_RIVER_TOP,
  ROW_START,
  TILE_HEIGHT,
  TILE_WIDTH,
  getBiomeTheme,
  getHomeBayCenterX,
  getRowCenterY,
} from "../config.ts";
import type { HoppersMatchState } from "../state/matchState.ts";

interface BiomePalette {
  readonly waterDeep: Color;
  readonly waterMid: Color;
  readonly waterShimmer: Color;
  readonly grassDark: Color;
  readonly grassMid: Color;
  readonly hedge: Color;
  readonly median: Color;
  readonly road: Color;
  readonly accent: Color;
}

function createPalette(level: number): BiomePalette {
  const theme = getBiomeTheme(level);
  const shimmer = Color.fromHex(theme.waterShimmerHex);
  return {
    waterDeep: Color.fromHex(theme.waterDeepHex),
    waterMid: Color.fromHex(theme.waterMidHex),
    waterShimmer: Color.fromRGB(shimmer.r, shimmer.g, shimmer.b, 0.24),
    grassDark: Color.fromHex(theme.grassDarkHex),
    grassMid: Color.fromHex(theme.grassMidHex),
    hedge: Color.fromHex(theme.hedgeHex),
    median: Color.fromHex(theme.medianHex),
    road: Color.fromHex(theme.roadHex),
    accent: Color.fromHex(theme.accentHex),
  };
}

const BIOME_PALETTES: readonly [BiomePalette, ...BiomePalette[]] = [
  createPalette(1),
  createPalette(2),
  createPalette(3),
  createPalette(4),
];

const COLOR_MARGIN_BG = Color.fromHex("#090f1d");
const COLOR_FRAME_BORDER = Color.fromHex("#334155");
const COLOR_CURB = Color.fromHex("#64748b");
const COLOR_CURB_HI = Color.fromHex("#94a3b8");
const COLOR_ROAD_YELLOW = Color.fromHex("#facc15");
const COLOR_ROAD_DASH = Color.fromRGB(226, 232, 240, 0.72);
const COLOR_MEDIAN_TILE = Color.fromRGB(255, 255, 255, 0.08);
const COLOR_START_MARKER = Color.fromRGB(255, 255, 255, 0.09);
const COLOR_HEDGE_LEAF = Color.fromHex("#15803d");
const COLOR_HEDGE_HI = Color.fromHex("#22c55e");
const COLOR_LILY_PAD = Color.fromHex("#16a34a");
const COLOR_LILY_PAD_HI = Color.fromHex("#4ade80");
const COLOR_BAY_WATER = Color.fromHex("#082f49");
const COLOR_SEATED_FROG = Color.fromHex("#22c55e");
const COLOR_SEATED_FROG_HI = Color.fromHex("#a3e635");
const COLOR_EYE_GOLD = Color.fromHex("#fef08a");
const COLOR_EYE_PUPIL = Color.fromHex("#090d16");
const COLOR_FLY_GLOW = Color.fromRGB(253, 224, 71, 0.32);
const COLOR_FLY_WING = Color.fromRGB(240, 249, 255, 0.88);
const COLOR_FLY_BODY = Color.fromHex("#1e293b");
const COLOR_FLY_GOLD = Color.fromHex("#fde047");
const COLOR_CROC_HEAD = Color.fromHex("#15803d");
const COLOR_CROC_MOUTH = Color.fromHex("#dc2626");
const COLOR_CROC_TEETH = Color.fromHex("#ffffff");
const COLOR_CROC_EYE = Color.fromHex("#facc15");

const INITIAL_POOL_SIZE = 512;

export function createCrossingBackdropEntity(state: HoppersMatchState): Actor {
  const actor = new Actor({
    name: "hoppers-backdrop",
    pos: vec(0, 0),
    z: 0,
    collisionType: CollisionType.PreventCollision,
  });

  actor.graphics.localBounds = BoundingBox.fromDimension(
    CROSSING_WIDTH,
    CROSSING_HEIGHT,
    vec(0, 0),
  );
  const pointPool: Vector[] = Array.from({ length: INITIAL_POOL_SIZE }, () => vec(0, 0));

  actor.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
    const palette =
      BIOME_PALETTES[(Math.max(1, state.level) - 1) % BIOME_PALETTES.length] ?? BIOME_PALETTES[0];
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

    // 1. Deep dark background across whole screen
    ctx.drawRectangle(nextVec(0, 0), CROSSING_WIDTH, CROSSING_HEIGHT, COLOR_MARGIN_BG);

    // 2. River Zone (Rows 1..5)
    const riverY = BOARD_TOP_Y + ROW_RIVER_TOP * TILE_HEIGHT;
    const riverH = (ROW_RIVER_BOTTOM - ROW_RIVER_TOP + 1) * TILE_HEIGHT;
    ctx.drawRectangle(nextVec(BOARD_LEFT_X, riverY), BOARD_WIDTH, riverH, palette.waterDeep);

    // Subtle alternating river current bands & shimmering flow dashes
    for (let r = ROW_RIVER_TOP; r <= ROW_RIVER_BOTTOM; r += 1) {
      const y = BOARD_TOP_Y + r * TILE_HEIGHT;
      if (r % 2 === 0) {
        ctx.drawRectangle(nextVec(BOARD_LEFT_X, y), BOARD_WIDTH, TILE_HEIGHT, palette.waterMid);
      }
      const dir = r === 2 || r === 5 ? -1 : 1;
      const offset = (((state.waterScrollPx * dir * (0.8 + (r % 3) * 0.25)) % 120) + 120) % 120;
      for (let x = BOARD_LEFT_X - 120 + offset; x < BOARD_RIGHT_X; x += 120) {
        const clampedX = Math.max(BOARD_LEFT_X, x);
        const rightEdge = Math.min(BOARD_RIGHT_X, x + 44);
        const segW = rightEdge - clampedX;
        if (segW > 4) {
          ctx.drawRectangle(nextVec(clampedX, y + 14), segW, 3, palette.waterShimmer);
          ctx.drawRectangle(
            nextVec(clampedX + 12, y + 36),
            Math.max(4, segW - 14),
            2.5,
            palette.waterShimmer,
          );
        }
      }
    }

    // 3. Goal Zone (Row 0): Lush hedge embankment + 5 recessed lily-pad home bays
    const goalY = BOARD_TOP_Y + ROW_HOME_BAYS * TILE_HEIGHT;
    ctx.drawRectangle(nextVec(BOARD_LEFT_X, goalY), BOARD_WIDTH, TILE_HEIGHT + 4, palette.hedge);

    // Textured leafy embankment clusters
    for (let col = 0; col < GRID_COLS; col += 1) {
      const cx = BOARD_LEFT_X + (col + 0.5) * TILE_WIDTH;
      ctx.drawCircle(nextVec(cx - 12, goalY + 14), 13, COLOR_HEDGE_LEAF);
      ctx.drawCircle(nextVec(cx + 12, goalY + 18), 14, COLOR_HEDGE_LEAF);
      ctx.drawCircle(nextVec(cx, goalY + 10), 10, COLOR_HEDGE_HI);
    }

    // Carve out the 5 recessed home bay slots with lily pads and live occupants
    const bayCenterY = getRowCenterY(ROW_HOME_BAYS) + 2;
    for (let i = 0; i < HOME_BAY_COUNT; i += 1) {
      const bx = getHomeBayCenterX(i);
      const bayW = 58;
      const bayH = 44;

      // Recessed water pocket
      ctx.drawRectangle(nextVec(bx - bayW / 2, goalY + 8), bayW, bayH, COLOR_BAY_WATER);
      ctx.drawRectangle(
        nextVec(bx - bayW / 2 + 2, goalY + 10),
        bayW - 4,
        bayH - 2,
        palette.waterMid,
      );

      const bayState = state.bays[i] ?? "empty";
      if (bayState === "croc") {
        // Dangerous bay crocodile lurking in the water pocket with snapping red jaws & white teeth
        ctx.drawRectangle(nextVec(bx - 18, bayCenterY - 14), 36, 20, COLOR_CROC_HEAD);
        ctx.drawRectangle(nextVec(bx - 15, bayCenterY + 3), 30, 12, COLOR_CROC_MOUTH);
        for (let tx = bx - 11; tx <= bx + 11; tx += 7) {
          ctx.drawRectangle(nextVec(tx - 1.5, bayCenterY + 3), 3, 5, COLOR_CROC_TEETH);
          ctx.drawRectangle(nextVec(tx - 1.5, bayCenterY + 11), 3, 4, COLOR_CROC_TEETH);
        }
        ctx.drawCircle(nextVec(bx - 9, bayCenterY - 6), 4, COLOR_CROC_EYE);
        ctx.drawCircle(nextVec(bx + 9, bayCenterY - 6), 4, COLOR_CROC_EYE);
        ctx.drawCircle(nextVec(bx - 9, bayCenterY - 6), 1.6, COLOR_EYE_PUPIL);
        ctx.drawCircle(nextVec(bx + 9, bayCenterY - 6), 1.6, COLOR_EYE_PUPIL);
        continue;
      }

      // Vibrant floating lily pad inside bay
      ctx.drawCircle(nextVec(bx, bayCenterY + 1), 19, COLOR_LILY_PAD);
      ctx.drawCircle(nextVec(bx - 3, bayCenterY - 2), 14, COLOR_LILY_PAD_HI);
      // Lily pad notch at top
      ctx.drawRectangle(nextVec(bx - 2, bayCenterY - 20), 4, 10, palette.waterMid);

      if (bayState === "filled") {
        // Smiling seated frog celebrating on the lily pad!
        ctx.drawCircle(nextVec(bx, bayCenterY + 2), 12, COLOR_SEATED_FROG);
        ctx.drawCircle(nextVec(bx, bayCenterY + 2), 6, COLOR_SEATED_FROG_HI);
        ctx.drawCircle(nextVec(bx - 6, bayCenterY - 6), 4.5, COLOR_SEATED_FROG);
        ctx.drawCircle(nextVec(bx + 6, bayCenterY - 6), 4.5, COLOR_SEATED_FROG);
        ctx.drawCircle(nextVec(bx - 6, bayCenterY - 6), 2.8, COLOR_EYE_GOLD);
        ctx.drawCircle(nextVec(bx + 6, bayCenterY - 6), 2.8, COLOR_EYE_GOLD);
        ctx.drawCircle(nextVec(bx - 6, bayCenterY - 6), 1.3, COLOR_EYE_PUPIL);
        ctx.drawCircle(nextVec(bx + 6, bayCenterY - 6), 1.3, COLOR_EYE_PUPIL);
      } else if (bayState === "fly") {
        // Buzzing golden bonus fly hovering over the lily pad
        const flutter = Math.sin(state.elapsedSec * 24) * 2.5;
        const bob = Math.sin(state.elapsedSec * 7) * 2;
        ctx.drawCircle(nextVec(bx, bayCenterY + bob), 14, COLOR_FLY_GLOW);
        ctx.drawCircle(nextVec(bx - 6, bayCenterY - 3 + bob + flutter * 0.4), 5.5, COLOR_FLY_WING);
        ctx.drawCircle(nextVec(bx + 6, bayCenterY - 3 + bob - flutter * 0.4), 5.5, COLOR_FLY_WING);
        ctx.drawCircle(nextVec(bx, bayCenterY + bob), 5, COLOR_FLY_BODY);
        ctx.drawCircle(nextVec(bx, bayCenterY + 2 + bob), 2.5, COLOR_FLY_GOLD);
      }
    }

    // 4. Safe Median (Row 6) — zero hazards, stone-edged riverwalk
    const medianY = BOARD_TOP_Y + ROW_MEDIAN * TILE_HEIGHT;
    ctx.drawRectangle(nextVec(BOARD_LEFT_X, medianY), BOARD_WIDTH, TILE_HEIGHT, palette.median);
    ctx.drawRectangle(nextVec(BOARD_LEFT_X, medianY), BOARD_WIDTH, 4, COLOR_CURB_HI);
    ctx.drawRectangle(nextVec(BOARD_LEFT_X, medianY + TILE_HEIGHT - 4), BOARD_WIDTH, 4, COLOR_CURB);
    for (let col = 0; col < GRID_COLS; col += 1) {
      const tx = BOARD_LEFT_X + col * TILE_WIDTH + 6;
      ctx.drawRectangle(
        nextVec(tx, medianY + 10),
        TILE_WIDTH - 12,
        TILE_HEIGHT - 20,
        COLOR_MEDIAN_TILE,
      );
    }

    // 5. Highway Zone (Rows 7..11) — 5 lanes of dark asphalt & crisp road markings
    const roadY = BOARD_TOP_Y + ROW_HIGHWAY_TOP * TILE_HEIGHT;
    const roadH = (ROW_HIGHWAY_BOTTOM - ROW_HIGHWAY_TOP + 1) * TILE_HEIGHT;
    ctx.drawRectangle(nextVec(BOARD_LEFT_X, roadY), BOARD_WIDTH, roadH, palette.road);

    // Solid golden top & bottom highway shoulder lines
    ctx.drawRectangle(nextVec(BOARD_LEFT_X, roadY + 2), BOARD_WIDTH, 3, COLOR_ROAD_YELLOW);
    ctx.drawRectangle(nextVec(BOARD_LEFT_X, roadY + roadH - 5), BOARD_WIDTH, 3, COLOR_ROAD_YELLOW);

    // Dashed white lane dividers between the 5 traffic lanes
    for (let r = ROW_HIGHWAY_TOP + 1; r <= ROW_HIGHWAY_BOTTOM; r += 1) {
      const lineY = BOARD_TOP_Y + r * TILE_HEIGHT - 1.5;
      for (let x = BOARD_LEFT_X + 12; x < BOARD_RIGHT_X - 16; x += 50) {
        ctx.drawRectangle(nextVec(x, lineY), 24, 3, COLOR_ROAD_DASH);
      }
    }

    // 6. Start Bank (Row 12) — Lush grassy curb where the frog begins
    const startY = BOARD_TOP_Y + ROW_START * TILE_HEIGHT;
    ctx.drawRectangle(nextVec(BOARD_LEFT_X, startY), BOARD_WIDTH, TILE_HEIGHT, palette.grassDark);
    ctx.drawRectangle(nextVec(BOARD_LEFT_X, startY), BOARD_WIDTH, 4, COLOR_CURB_HI);
    for (let col = 0; col < GRID_COLS; col += 1) {
      const tx = BOARD_LEFT_X + col * TILE_WIDTH + 8;
      ctx.drawRectangle(
        nextVec(tx, startY + 10),
        TILE_WIDTH - 16,
        TILE_HEIGHT - 20,
        COLOR_START_MARKER,
      );
    }
  };

  return actor;
}

/**
 * Side curtain masks & crisp playfield frame at z=40 so wrapping traffic and logs
 * clip seamlessly at the left/right edges of the crossing board without ever
 * overlapping the left/right HUD sidebars (z=50+).
 */
export function createCrossingFrameMaskEntity(state: HoppersMatchState): Actor {
  const actor = new Actor({
    name: "hoppers-frame-mask",
    pos: vec(0, 0),
    z: 40,
    collisionType: CollisionType.PreventCollision,
  });

  actor.graphics.localBounds = BoundingBox.fromDimension(
    CROSSING_WIDTH,
    CROSSING_HEIGHT,
    vec(0, 0),
  );
  const pointPool: Vector[] = Array.from({ length: 32 }, () => vec(0, 0));

  actor.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
    const palette =
      BIOME_PALETTES[(Math.max(1, state.level) - 1) % BIOME_PALETTES.length] ?? BIOME_PALETTES[0];
    let ptIdx = 0;
    const nextVec = (x: number, y: number): Vector => {
      const v = pointPool[ptIdx];
      ptIdx += 1;
      if (v) {
        v.setTo(x, y);
        return v;
      }
      const created = vec(x, y);
      pointPool.push(created);
      return created;
    };

    // Left & right solid curtains masking off-board wrapping entities
    ctx.drawRectangle(nextVec(0, 0), BOARD_LEFT_X, CROSSING_HEIGHT, COLOR_MARGIN_BG);
    ctx.drawRectangle(
      nextVec(BOARD_RIGHT_X, 0),
      CROSSING_WIDTH - BOARD_RIGHT_X,
      CROSSING_HEIGHT,
      COLOR_MARGIN_BG,
    );
    // Top & bottom thin frame bands
    ctx.drawRectangle(nextVec(BOARD_LEFT_X, 0), BOARD_WIDTH, BOARD_TOP_Y, COLOR_MARGIN_BG);
    ctx.drawRectangle(
      nextVec(BOARD_LEFT_X, BOARD_BOTTOM_Y),
      BOARD_WIDTH,
      CROSSING_HEIGHT - BOARD_BOTTOM_Y,
      COLOR_MARGIN_BG,
    );

    // Crisp illuminated border framing the 15x13 playfield
    ctx.drawRectangle(
      nextVec(BOARD_LEFT_X - 3, BOARD_TOP_Y - 3),
      3,
      BOARD_HEIGHT + 6,
      COLOR_FRAME_BORDER,
    );
    ctx.drawRectangle(
      nextVec(BOARD_RIGHT_X, BOARD_TOP_Y - 3),
      3,
      BOARD_HEIGHT + 6,
      COLOR_FRAME_BORDER,
    );
    ctx.drawRectangle(
      nextVec(BOARD_LEFT_X - 3, BOARD_TOP_Y - 3),
      BOARD_WIDTH + 6,
      3,
      palette.accent,
    );
    ctx.drawRectangle(
      nextVec(BOARD_LEFT_X - 3, BOARD_BOTTOM_Y),
      BOARD_WIDTH + 6,
      3,
      COLOR_FRAME_BORDER,
    );
  };

  return actor;
}
