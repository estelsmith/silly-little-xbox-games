import {
  Actor,
  BoundingBox,
  CollisionType,
  Color,
  vec,
  type Canvas,
  type ExcaliburGraphicsContext,
} from "excalibur";
import { createCrispCanvas } from "../../../shared/ui.ts";
import { optimizeStaticActor } from "../../../shared/poolable.ts";
import { VecPool } from "../../../shared/vecPool.ts";
import {
  BOARD_LEFT_X,
  BOARD_TOP_Y,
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
  readonly median: Color;
  readonly road: Color;
  readonly grassDark: Color;
}

function createPalette(level: number): BiomePalette {
  const theme = getBiomeTheme(level);
  const shimmer = Color.fromHex(theme.waterShimmerHex);
  return {
    waterDeep: Color.fromHex(theme.waterDeepHex),
    waterMid: Color.fromHex(theme.waterMidHex),
    waterShimmer: Color.fromRGB(shimmer.r, shimmer.g, shimmer.b, 0.24),
    median: Color.fromHex(theme.medianHex),
    road: Color.fromHex(theme.roadHex),
    grassDark: Color.fromHex(theme.grassDarkHex),
  };
}

const BIOME_PALETTES: readonly [BiomePalette, ...BiomePalette[]] = [
  createPalette(1),
  createPalette(2),
  createPalette(3),
  createPalette(4),
];

const COLOR_LILY_PAD = Color.fromHex("#16a34a");
const COLOR_LILY_PAD_HI = Color.fromHex("#4ade80");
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

const COLOR_CURB = Color.fromHex("#64748b");
const COLOR_CURB_HI = Color.fromHex("#94a3b8");
const COLOR_ROAD_YELLOW = Color.fromHex("#facc15");
const COLOR_ROAD_DASH = Color.fromRGB(226, 232, 240, 0.72);
const COLOR_MEDIAN_TILE = Color.fromRGB(255, 255, 255, 0.08);
const COLOR_START_MARKER = Color.fromRGB(255, 255, 255, 0.09);

const HEX_HEDGE_LEAF = "#15803d";
const HEX_HEDGE_HI = "#22c55e";
const HEX_BAY_WATER = "#082f49";

const GOAL_Y = BOARD_TOP_Y + ROW_HOME_BAYS * TILE_HEIGHT;
export const HEDGE_STRIP_HEIGHT = GOAL_Y + TILE_HEIGHT + 4;
const RIVER_BOTTOM_Y = BOARD_TOP_Y + (ROW_RIVER_BOTTOM + 1) * TILE_HEIGHT;
const MEDIAN_Y = BOARD_TOP_Y + ROW_MEDIAN * TILE_HEIGHT;
const ROAD_Y = BOARD_TOP_Y + ROW_HIGHWAY_TOP * TILE_HEIGHT;
const ROAD_H = (ROW_HIGHWAY_BOTTOM - ROW_HIGHWAY_TOP + 1) * TILE_HEIGHT;
const START_Y = BOARD_TOP_Y + ROW_START * TILE_HEIGHT;
const BACKDROP_BOUNDS = BoundingBox.fromDimension(CROSSING_WIDTH, CROSSING_HEIGHT, vec(0, 0));

// Keep at most one slim top hedge strip texture cached at a time to bound GPU memory.
let cachedStaticBackdropBiomeIdx = -1;
let cachedStaticBackdropCanvas: Canvas | null = null;

export function clearCrossingBackdropCache(): void {
  cachedStaticBackdropBiomeIdx = -1;
  cachedStaticBackdropCanvas = null;
}

function getStaticBackdropCanvas(level: number): Canvas {
  const biomeIdx = (Math.max(1, Math.floor(level)) - 1) % BIOME_PALETTES.length;
  if (cachedStaticBackdropCanvas && cachedStaticBackdropBiomeIdx === biomeIdx) {
    return cachedStaticBackdropCanvas;
  }

  const theme = getBiomeTheme(level);
  const canvas = createCrispCanvas({
    width: CROSSING_WIDTH,
    height: HEDGE_STRIP_HEIGHT,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      // Goal Zone (Row 0): Full-bleed lush hedge embankment + 5 recessed water pockets
      ctx.fillStyle = theme.hedgeHex;
      ctx.fillRect(0, 0, CROSSING_WIDTH, HEDGE_STRIP_HEIGHT);

      for (let col = 0; col < GRID_COLS; col += 1) {
        const cx = BOARD_LEFT_X + (col + 0.5) * TILE_WIDTH;
        ctx.fillStyle = HEX_HEDGE_LEAF;
        ctx.beginPath();
        ctx.arc(cx - 14, GOAL_Y + 14, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(cx + 14, GOAL_Y + 18, 15, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = HEX_HEDGE_HI;
        ctx.beginPath();
        ctx.arc(cx, GOAL_Y + 10, 11, 0, Math.PI * 2);
        ctx.fill();
      }

      const bayW = 66;
      const bayH = 48;
      for (let i = 0; i < HOME_BAY_COUNT; i += 1) {
        const bx = getHomeBayCenterX(i);
        ctx.fillStyle = HEX_BAY_WATER;
        ctx.fillRect(bx - bayW / 2, GOAL_Y + 7, bayW, bayH);
        ctx.fillStyle = theme.waterMidHex;
        ctx.fillRect(bx - bayW / 2 + 2, GOAL_Y + 9, bayW - 4, bayH - 2);
      }
    },
  });

  cachedStaticBackdropBiomeIdx = biomeIdx;
  cachedStaticBackdropCanvas = canvas;
  return canvas;
}

export function createCrossingBackdropEntity(state: HoppersMatchState): Actor {
  const actor = new Actor({
    name: "hoppers-backdrop",
    pos: vec(0, 0),
    anchor: vec(0, 0),
    z: 0,
    collisionType: CollisionType.PreventCollision,
  });
  optimizeStaticActor(actor);

  let activeBiomeIdx = -1;
  const syncStaticLayer = (): void => {
    const nextIdx = (Math.max(1, Math.floor(state.level)) - 1) % BIOME_PALETTES.length;
    if (nextIdx !== activeBiomeIdx || cachedStaticBackdropCanvas === null) {
      activeBiomeIdx = nextIdx;
      actor.graphics.use(getStaticBackdropCanvas(state.level));
      actor.graphics.localBounds = BACKDROP_BOUNDS;
    }
  };
  syncStaticLayer();

  const points = new VecPool(384);

  actor.graphics.onPreDraw = (): void => {
    syncStaticLayer();
  };

  actor.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
    const palette =
      BIOME_PALETTES[(Math.max(1, Math.floor(state.level)) - 1) % BIOME_PALETTES.length] ??
      BIOME_PALETTES[0];
    points.reset();

    // 1. Flat biome zones drawn directly as batched WebGL rectangles (zero full-screen texture VRAM)
    // River Zone (Rows 1..5 below the top hedge embankment)
    ctx.drawRectangle(
      points.next(0, HEDGE_STRIP_HEIGHT),
      CROSSING_WIDTH,
      RIVER_BOTTOM_Y - HEDGE_STRIP_HEIGHT,
      palette.waterDeep,
    );
    for (let r = ROW_RIVER_TOP; r <= ROW_RIVER_BOTTOM; r += 1) {
      if (r % 2 === 0) {
        ctx.drawRectangle(
          points.next(0, BOARD_TOP_Y + r * TILE_HEIGHT),
          CROSSING_WIDTH,
          TILE_HEIGHT,
          palette.waterMid,
        );
      }
    }

    // Safe Median (Row 6) — zero hazards, stone-edged riverwalk across full width
    ctx.drawRectangle(points.next(0, MEDIAN_Y), CROSSING_WIDTH, TILE_HEIGHT, palette.median);
    ctx.drawRectangle(points.next(0, MEDIAN_Y), CROSSING_WIDTH, 4, COLOR_CURB_HI);
    ctx.drawRectangle(points.next(0, MEDIAN_Y + TILE_HEIGHT - 4), CROSSING_WIDTH, 4, COLOR_CURB);
    for (let col = 0; col < GRID_COLS; col += 1) {
      const tx = BOARD_LEFT_X + col * TILE_WIDTH + 7;
      ctx.drawRectangle(
        points.next(tx, MEDIAN_Y + 10),
        TILE_WIDTH - 14,
        TILE_HEIGHT - 20,
        COLOR_MEDIAN_TILE,
      );
    }

    // Highway Zone (Rows 7..11) — 5 full-width lanes of dark asphalt & crisp road markings
    ctx.drawRectangle(points.next(0, ROAD_Y), CROSSING_WIDTH, ROAD_H, palette.road);
    ctx.drawRectangle(points.next(0, ROAD_Y + 2), CROSSING_WIDTH, 3, COLOR_ROAD_YELLOW);
    ctx.drawRectangle(points.next(0, ROAD_Y + ROAD_H - 5), CROSSING_WIDTH, 3, COLOR_ROAD_YELLOW);
    for (let r = ROW_HIGHWAY_TOP + 1; r <= ROW_HIGHWAY_BOTTOM; r += 1) {
      const lineY = BOARD_TOP_Y + r * TILE_HEIGHT - 1.5;
      for (let x = 18; x < CROSSING_WIDTH - 18; x += 60) {
        ctx.drawRectangle(points.next(x, lineY), 28, 3, COLOR_ROAD_DASH);
      }
    }

    // Start Bank (Row 12) — Full-bleed lush grassy curb to bottom edge
    ctx.drawRectangle(
      points.next(0, START_Y),
      CROSSING_WIDTH,
      CROSSING_HEIGHT - START_Y,
      palette.grassDark,
    );
    ctx.drawRectangle(points.next(0, START_Y), CROSSING_WIDTH, 4, COLOR_CURB_HI);
    for (let col = 0; col < GRID_COLS; col += 1) {
      const tx = BOARD_LEFT_X + col * TILE_WIDTH + 9;
      ctx.drawRectangle(
        points.next(tx, START_Y + 11),
        TILE_WIDTH - 18,
        TILE_HEIGHT - 22,
        COLOR_START_MARKER,
      );
    }

    // 2. Animated river shimmer bands spanning full screen width (same ex.rectangle batch)
    for (let r = ROW_RIVER_TOP; r <= ROW_RIVER_BOTTOM; r += 1) {
      const y = BOARD_TOP_Y + r * TILE_HEIGHT;
      const dir = r === 2 || r === 5 ? -1 : 1;
      const offset = (((state.waterScrollPx * dir * (0.8 + (r % 3) * 0.25)) % 140) + 140) % 140;
      for (let x = -140 + offset; x < CROSSING_WIDTH; x += 140) {
        const clampedX = Math.max(0, x);
        const rightEdge = Math.min(CROSSING_WIDTH, x + 52);
        const segW = rightEdge - clampedX;
        if (segW > 4) {
          ctx.drawRectangle(points.next(clampedX, y + 15), segW, 3, palette.waterShimmer);
          ctx.drawRectangle(
            points.next(clampedX + 14, y + 38),
            Math.max(4, segW - 16),
            2.5,
            palette.waterShimmer,
          );
        }
      }
    }

    // 3. Dynamic Home Bay crocodile rectangles batched before circle draws (zero mid-loop VBO switches)
    const bayCenterY = getRowCenterY(ROW_HOME_BAYS) + 2;
    for (let i = 0; i < HOME_BAY_COUNT; i += 1) {
      if (state.bays[i] !== "croc") continue;
      const bx = getHomeBayCenterX(i);
      ctx.drawRectangle(points.next(bx - 19, bayCenterY - 14), 38, 20, COLOR_CROC_HEAD);
      ctx.drawRectangle(points.next(bx - 16, bayCenterY + 3), 32, 12, COLOR_CROC_MOUTH);
      for (let tx = bx - 12; tx <= bx + 12; tx += 7) {
        ctx.drawRectangle(points.next(tx - 1.5, bayCenterY + 3), 3, 5, COLOR_CROC_TEETH);
        ctx.drawRectangle(points.next(tx - 1.5, bayCenterY + 11), 3, 4, COLOR_CROC_TEETH);
      }
    }

    // 4. Bay crocodile eyes & floating lily pads batched in one ex.circle pass
    for (let i = 0; i < HOME_BAY_COUNT; i += 1) {
      const bx = getHomeBayCenterX(i);
      const bayState = state.bays[i] ?? "empty";
      if (bayState === "croc") {
        ctx.drawCircle(points.next(bx - 9, bayCenterY - 6), 4, COLOR_CROC_EYE);
        ctx.drawCircle(points.next(bx + 9, bayCenterY - 6), 4, COLOR_CROC_EYE);
        ctx.drawCircle(points.next(bx - 9, bayCenterY - 6), 1.6, COLOR_EYE_PUPIL);
        ctx.drawCircle(points.next(bx + 9, bayCenterY - 6), 1.6, COLOR_EYE_PUPIL);
        continue;
      }

      // Vibrant floating lily pad inside bay
      ctx.drawCircle(points.next(bx, bayCenterY + 1), 20, COLOR_LILY_PAD);
      ctx.drawCircle(points.next(bx - 3, bayCenterY - 2), 15, COLOR_LILY_PAD_HI);
    }

    // Draw all lily-pad top notches in a separate rect batch to cut WebGL VBO flushes
    for (let i = 0; i < HOME_BAY_COUNT; i += 1) {
      const bayState = state.bays[i] ?? "empty";
      if (bayState === "croc") continue;
      const bx = getHomeBayCenterX(i);
      ctx.drawRectangle(points.next(bx - 2, bayCenterY - 21), 4, 10, palette.waterMid);
    }

    for (let i = 0; i < HOME_BAY_COUNT; i += 1) {
      const bayState = state.bays[i] ?? "empty";
      if (bayState !== "filled" && bayState !== "fly") continue;
      const bx = getHomeBayCenterX(i);

      if (bayState === "filled") {
        // Smiling seated frog celebrating on the lily pad!
        ctx.drawCircle(points.next(bx, bayCenterY + 2), 13, COLOR_SEATED_FROG);
        ctx.drawCircle(points.next(bx, bayCenterY + 2), 6.5, COLOR_SEATED_FROG_HI);
        ctx.drawCircle(points.next(bx - 6.5, bayCenterY - 6), 4.8, COLOR_SEATED_FROG);
        ctx.drawCircle(points.next(bx + 6.5, bayCenterY - 6), 4.8, COLOR_SEATED_FROG);
        ctx.drawCircle(points.next(bx - 6.5, bayCenterY - 6), 3, COLOR_EYE_GOLD);
        ctx.drawCircle(points.next(bx + 6.5, bayCenterY - 6), 3, COLOR_EYE_GOLD);
        ctx.drawCircle(points.next(bx - 6.5, bayCenterY - 6), 1.4, COLOR_EYE_PUPIL);
        ctx.drawCircle(points.next(bx + 6.5, bayCenterY - 6), 1.4, COLOR_EYE_PUPIL);
      } else {
        // Buzzing golden bonus fly hovering over the lily pad
        const flutter = Math.sin(state.elapsedSec * 24) * 2.5;
        const bob = Math.sin(state.elapsedSec * 7) * 2;
        ctx.drawCircle(points.next(bx, bayCenterY + bob), 15, COLOR_FLY_GLOW);
        ctx.drawCircle(
          points.next(bx - 6, bayCenterY - 3 + bob + flutter * 0.4),
          5.8,
          COLOR_FLY_WING,
        );
        ctx.drawCircle(
          points.next(bx + 6, bayCenterY - 3 + bob - flutter * 0.4),
          5.8,
          COLOR_FLY_WING,
        );
        ctx.drawCircle(points.next(bx, bayCenterY + bob), 5.2, COLOR_FLY_BODY);
        ctx.drawCircle(points.next(bx, bayCenterY + 2 + bob), 2.6, COLOR_FLY_GOLD);
      }
    }
  };

  return actor;
}
