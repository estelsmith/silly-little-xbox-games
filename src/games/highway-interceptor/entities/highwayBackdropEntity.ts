import {
  Actor,
  BoundingBox,
  CollisionType,
  Color,
  ImageFiltering,
  ImageSourceAttributeConstants,
  vec,
  type ExcaliburGraphicsContext,
} from "excalibur";
import { optimizeStaticActor } from "../../../shared/poolable.ts";
import { VecPool } from "../../../shared/vecPool.ts";
import {
  GUARDRAIL_LEFT_X,
  GUARDRAIL_RIGHT_X,
  HIGHWAY_HEIGHT,
  HIGHWAY_WIDTH,
  LANE_COUNT,
  LANE_WIDTH,
  ROAD_LEFT_X,
  ROAD_RIGHT_X,
  ROAD_WIDTH,
  SHOULDER_WIDTH,
  getLaneCenter,
  getSectorTheme,
} from "../config.ts";
import type { HighwayMatchState } from "../state/matchState.ts";

const COLOR_WAVE_FOAM_CSS = "rgba(224, 242, 254, 0.36)";
const COLOR_SURF_EDGE_CSS = "rgba(240, 249, 255, 0.62)";
const COLOR_CLIFF_ROCK_CSS = "#4b5563";
const COLOR_PALM_TRUNK_CSS = "#78350f";
const COLOR_PALM_FROND_CSS = "#15803d";
const COLOR_PALM_FROND_HI_CSS = "#22c55e";
const COLOR_GUARDRAIL_CSS = "#cbd5e1";
const COLOR_GUARDRAIL_POST_CSS = "#64748b";
const COLOR_EDGE_LINE_CSS = "#facc15";
const COLOR_LANE_DASH_CSS = "#e2e8f0";
const COLOR_RUMBLE_RED_CSS = "#dc2626";
const COLOR_RUMBLE_WHITE_CSS = "#f1f5f9";
const COLOR_SPEED_LINE_CSS = "rgba(224, 242, 254, 0.25)";

const COLOR_VAN_ARROW = Color.fromHex("#4ade80");
const COLOR_VAN_ARROW_BG = Color.fromRGB(15, 23, 42, 0.82);

const STATIC_BAND_HEIGHT = 2;
const WAVE_CYCLE = 120;
const RUMBLE_PERIOD = 48;
const POST_PERIOD = 80;
const DASH_PERIOD = 84;
const DASH_LEN = 42;
const SCENERY_PERIOD = 220;
const STREAK_PERIOD = 140;
const SCENERY_QUALITY = 2;

const CLIFF_ROCK_W = 82;
const CLIFF_ROCK_H = 82;
const RIGHT_PALM_W = 64;
const RIGHT_PALM_H = 56;
const LEFT_PALM_W = 48;
const LEFT_PALM_H = 48;

const BEACON_VEC_POOL_SIZE = 8;
const VAN_BEACON_Y = 205;

interface BackdropTextures {
  readonly surfEdgeStrip: HTMLCanvasElement;
  readonly waveMidStrip: HTMLCanvasElement;
  readonly waveFarStrip: HTMLCanvasElement;
  readonly rumbleStrip: HTMLCanvasElement;
  readonly postStrip: HTMLCanvasElement;
  readonly dashStrip: HTMLCanvasElement;
  readonly streakStrip: HTMLCanvasElement;
  readonly cliffRockSprite: HTMLCanvasElement;
  readonly rightPalmSprite: HTMLCanvasElement;
  readonly leftPalmSprite: HTMLCanvasElement;
}

const sectorBandCache = new Map<number, HTMLCanvasElement>();
let backdropTextures: BackdropTextures | null = null;

function createCachedCanvas(
  width: number,
  height: number,
  filtering: ImageFiltering,
  draw: (ctx: CanvasRenderingContext2D) => void,
  quality = 1,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width * quality;
  canvas.height = height * quality;
  canvas.setAttribute(ImageSourceAttributeConstants.Filtering, filtering);
  canvas.setAttribute(ImageSourceAttributeConstants.ForceUpload, "true");
  const ctx = canvas.getContext("2d");
  if (ctx) {
    if (quality !== 1) {
      ctx.scale(quality, quality);
    }
    ctx.imageSmoothingEnabled = filtering === ImageFiltering.Blended;
    draw(ctx);
  }
  return canvas;
}

function drawFilledCircle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  fillStyle: string,
): void {
  ctx.fillStyle = fillStyle;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
}

function getSectorBandCanvas(sector: number): HTMLCanvasElement {
  const sectorIndex = (Math.max(1, sector) - 1) % 4;
  const cached = sectorBandCache.get(sectorIndex);
  if (cached) {
    return cached;
  }
  const theme = getSectorTheme(sectorIndex + 1);
  const canvas = createCachedCanvas(
    HIGHWAY_WIDTH,
    STATIC_BAND_HEIGHT,
    ImageFiltering.Pixel,
    (c) => {
      // Coastal ocean (left) & cliffside terrain (right)
      c.fillStyle = theme.oceanDeepHex;
      c.fillRect(0, 0, 165, STATIC_BAND_HEIGHT);
      c.fillStyle = theme.oceanMidHex;
      c.fillRect(165, 0, 65, STATIC_BAND_HEIGHT);
      c.fillStyle = theme.sandHex;
      c.fillRect(230, 0, GUARDRAIL_LEFT_X - 230, STATIC_BAND_HEIGHT);
      c.fillStyle = theme.cliffHex;
      c.fillRect(GUARDRAIL_RIGHT_X, 0, HIGHWAY_WIDTH - GUARDRAIL_RIGHT_X, STATIC_BAND_HEIGHT);

      // Highway shoulders & asphalt
      c.fillStyle = theme.shoulderHex;
      c.fillRect(GUARDRAIL_LEFT_X, 0, SHOULDER_WIDTH, STATIC_BAND_HEIGHT);
      c.fillRect(ROAD_RIGHT_X, 0, SHOULDER_WIDTH, STATIC_BAND_HEIGHT);
      c.fillStyle = theme.roadHex;
      c.fillRect(ROAD_LEFT_X, 0, ROAD_WIDTH, STATIC_BAND_HEIGHT);

      // Steel guardrails
      c.fillStyle = COLOR_GUARDRAIL_CSS;
      c.fillRect(GUARDRAIL_LEFT_X - 5, 0, 6, STATIC_BAND_HEIGHT);
      c.fillRect(GUARDRAIL_RIGHT_X - 1, 0, 6, STATIC_BAND_HEIGHT);

      // Solid golden road edge lines
      c.fillStyle = COLOR_EDGE_LINE_CSS;
      c.fillRect(ROAD_LEFT_X + 3, 0, 4, STATIC_BAND_HEIGHT);
      c.fillRect(ROAD_RIGHT_X - 7, 0, 4, STATIC_BAND_HEIGHT);
    },
  );
  sectorBandCache.set(sectorIndex, canvas);
  return canvas;
}

function getBackdropTextures(): BackdropTextures {
  if (backdropTextures) {
    return backdropTextures;
  }

  const waveStripH = HIGHWAY_HEIGHT + WAVE_CYCLE;
  const surfEdgeStrip = createCachedCanvas(14, waveStripH, ImageFiltering.Pixel, (c) => {
    c.fillStyle = COLOR_SURF_EDGE_CSS;
    for (let y = 0; y < waveStripH; y += WAVE_CYCLE) {
      c.fillRect(0, y, 14, 58);
    }
  });
  const waveMidStrip = createCachedCanvas(10, waveStripH, ImageFiltering.Pixel, (c) => {
    c.fillStyle = COLOR_WAVE_FOAM_CSS;
    for (let y = 0; y < waveStripH; y += WAVE_CYCLE) {
      c.fillRect(0, y + 26, 10, 44);
    }
  });
  const waveFarStrip = createCachedCanvas(8, waveStripH, ImageFiltering.Pixel, (c) => {
    c.fillStyle = COLOR_WAVE_FOAM_CSS;
    for (let y = 0; y < waveStripH; y += WAVE_CYCLE) {
      c.fillRect(0, y + 60, 8, 38);
    }
  });

  const rumbleStripH = HIGHWAY_HEIGHT + RUMBLE_PERIOD;
  const rumbleStrip = createCachedCanvas(6, rumbleStripH, ImageFiltering.Pixel, (c) => {
    for (let y = 0; y < rumbleStripH; y += RUMBLE_PERIOD) {
      c.fillStyle = COLOR_RUMBLE_RED_CSS;
      c.fillRect(0, y, 6, 24);
      c.fillStyle = COLOR_RUMBLE_WHITE_CSS;
      c.fillRect(0, y + 24, 6, 24);
    }
  });

  const postStripH = HIGHWAY_HEIGHT + POST_PERIOD;
  const postStrip = createCachedCanvas(5, postStripH, ImageFiltering.Pixel, (c) => {
    c.fillStyle = COLOR_GUARDRAIL_POST_CSS;
    for (let y = 0; y < postStripH; y += POST_PERIOD) {
      c.fillRect(0, y, 5, 10);
    }
  });

  const dashStripH = HIGHWAY_HEIGHT + DASH_PERIOD;
  const dashStrip = createCachedCanvas(5, dashStripH, ImageFiltering.Pixel, (c) => {
    c.fillStyle = COLOR_LANE_DASH_CSS;
    for (let y = 0; y < dashStripH; y += DASH_PERIOD) {
      c.fillRect(0, y, 5, DASH_LEN);
    }
  });

  const streakStripH = HIGHWAY_HEIGHT + STREAK_PERIOD;
  const streakStrip = createCachedCanvas(3, streakStripH, ImageFiltering.Pixel, (c) => {
    c.fillStyle = COLOR_SPEED_LINE_CSS;
    for (let y = 0; y < streakStripH; y += STREAK_PERIOD) {
      c.fillRect(0, y, 3, 46);
    }
  });

  const cliffRockSprite = createCachedCanvas(
    CLIFF_ROCK_W,
    CLIFF_ROCK_H,
    ImageFiltering.Blended,
    (c) => {
      drawFilledCircle(c, 32, 32, 30, COLOR_CLIFF_ROCK_CSS);
      drawFilledCircle(c, 57, 58, 22, COLOR_CLIFF_ROCK_CSS);
    },
    SCENERY_QUALITY,
  );

  const rightPalmSprite = createCachedCanvas(
    RIGHT_PALM_W,
    RIGHT_PALM_H,
    ImageFiltering.Blended,
    (c) => {
      drawFilledCircle(c, 32, 28, 26, COLOR_PALM_FROND_CSS);
      drawFilledCircle(c, 18, 16, 14, COLOR_PALM_FROND_HI_CSS);
      drawFilledCircle(c, 47, 38, 14, COLOR_PALM_FROND_HI_CSS);
      drawFilledCircle(c, 32, 28, 6, COLOR_PALM_TRUNK_CSS);
    },
    SCENERY_QUALITY,
  );

  const leftPalmSprite = createCachedCanvas(
    LEFT_PALM_W,
    LEFT_PALM_H,
    ImageFiltering.Blended,
    (c) => {
      drawFilledCircle(c, 24, 24, 22, COLOR_PALM_FROND_CSS);
      drawFilledCircle(c, 13, 34, 11, COLOR_PALM_FROND_HI_CSS);
      drawFilledCircle(c, 35, 14, 11, COLOR_PALM_FROND_HI_CSS);
      drawFilledCircle(c, 24, 24, 5, COLOR_PALM_TRUNK_CSS);
    },
    SCENERY_QUALITY,
  );

  backdropTextures = {
    surfEdgeStrip,
    waveMidStrip,
    waveFarStrip,
    rumbleStrip,
    postStrip,
    dashStrip,
    streakStrip,
    cliffRockSprite,
    rightPalmSprite,
    leftPalmSprite,
  };
  return backdropTextures;
}

export function clearHighwayBackdropCache(): void {
  sectorBandCache.clear();
  backdropTextures = null;
}

export function createHighwayBackdropEntity(state: HighwayMatchState): Actor {
  const actor = new Actor({
    name: "highway-backdrop",
    pos: vec(0, 0),
    z: 0,
    collisionType: CollisionType.PreventCollision,
  });
  optimizeStaticActor(actor);

  // Explicit bounds so Excalibur's OffscreenSystem never culls the full-screen road renderer
  actor.graphics.localBounds = BoundingBox.fromDimension(HIGHWAY_WIDTH, HIGHWAY_HEIGHT, vec(0, 0));

  const points = new VecPool(BEACON_VEC_POOL_SIZE);
  const nextVec = (x: number, y: number) => points.next(x, y);

  actor.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
    points.reset();
    const scrollY = state.roadScrollY;
    const bandCanvas = getSectorBandCanvas(state.sector);
    const textures = getBackdropTextures();

    // 1. Static coastal bands, highway asphalt, shoulders, guardrails & edge lines (1 drawImage call)
    ctx.drawImage(
      bandCanvas,
      0,
      0,
      HIGHWAY_WIDTH,
      STATIC_BAND_HEIGHT,
      0,
      0,
      HIGHWAY_WIDTH,
      HIGHWAY_HEIGHT,
    );

    // 2. Animated coastal ocean waves & shoreline foam (3 drawImage calls)
    const waveOffset = (((scrollY * 0.55) % WAVE_CYCLE) + WAVE_CYCLE) % WAVE_CYCLE;
    const waveSy = WAVE_CYCLE - waveOffset;
    const sway = Math.sin(state.elapsedSec * 2.2) * 8;
    ctx.drawImage(
      textures.surfEdgeStrip,
      0,
      waveSy,
      14,
      HIGHWAY_HEIGHT,
      220 + sway * 0.45,
      0,
      14,
      HIGHWAY_HEIGHT,
    );
    ctx.drawImage(
      textures.waveMidStrip,
      0,
      waveSy,
      10,
      HIGHWAY_HEIGHT,
      120 + sway,
      0,
      10,
      HIGHWAY_HEIGHT,
    );
    ctx.drawImage(
      textures.waveFarStrip,
      0,
      waveSy,
      8,
      HIGHWAY_HEIGHT,
      52 - sway * 0.7,
      0,
      8,
      HIGHWAY_HEIGHT,
    );

    // 3. Rumble strips along road edges (2 drawImage calls)
    const rumbleOffset = ((scrollY % RUMBLE_PERIOD) + RUMBLE_PERIOD) % RUMBLE_PERIOD;
    const rumbleSy = RUMBLE_PERIOD - rumbleOffset;
    ctx.drawImage(
      textures.rumbleStrip,
      0,
      rumbleSy,
      6,
      HIGHWAY_HEIGHT,
      ROAD_LEFT_X - 6,
      0,
      6,
      HIGHWAY_HEIGHT,
    );
    ctx.drawImage(
      textures.rumbleStrip,
      0,
      rumbleSy,
      6,
      HIGHWAY_HEIGHT,
      ROAD_RIGHT_X,
      0,
      6,
      HIGHWAY_HEIGHT,
    );

    // 4. Scrolling guardrail posts (2 drawImage calls)
    const postOffset = ((scrollY % POST_PERIOD) + POST_PERIOD) % POST_PERIOD;
    const postSy = POST_PERIOD - postOffset;
    ctx.drawImage(
      textures.postStrip,
      0,
      postSy,
      5,
      HIGHWAY_HEIGHT,
      GUARDRAIL_LEFT_X - 9,
      0,
      5,
      HIGHWAY_HEIGHT,
    );
    ctx.drawImage(
      textures.postStrip,
      0,
      postSy,
      5,
      HIGHWAY_HEIGHT,
      GUARDRAIL_RIGHT_X + 4,
      0,
      5,
      HIGHWAY_HEIGHT,
    );

    // 5. Scrolling dashed white lane dividers (3 drawImage calls)
    const dashOffset = ((scrollY % DASH_PERIOD) + DASH_PERIOD) % DASH_PERIOD;
    const dashSy = DASH_PERIOD - dashOffset;
    for (let lane = 1; lane < LANE_COUNT; lane += 1) {
      const dividerX = ROAD_LEFT_X + lane * LANE_WIDTH - 2.5;
      ctx.drawImage(
        textures.dashStrip,
        0,
        dashSy,
        5,
        HIGHWAY_HEIGHT,
        dividerX,
        0,
        5,
        HIGHWAY_HEIGHT,
      );
    }

    // 6. Scrolling palm trees & coastal rocks on the beach and cliffside
    const sceneryOffset = ((scrollY % SCENERY_PERIOD) + SCENERY_PERIOD) % SCENERY_PERIOD;
    const rockSrcW = CLIFF_ROCK_W * SCENERY_QUALITY;
    const rockSrcH = CLIFF_ROCK_H * SCENERY_QUALITY;
    const rightPalmSrcW = RIGHT_PALM_W * SCENERY_QUALITY;
    const rightPalmSrcH = RIGHT_PALM_H * SCENERY_QUALITY;
    const leftPalmSrcW = LEFT_PALM_W * SCENERY_QUALITY;
    const leftPalmSrcH = LEFT_PALM_H * SCENERY_QUALITY;
    for (let y = -SCENERY_PERIOD + sceneryOffset; y < HIGHWAY_HEIGHT; y += SCENERY_PERIOD) {
      const rockY = y + 8;
      if (rockY + CLIFF_ROCK_H > 0 && rockY < HIGHWAY_HEIGHT) {
        ctx.drawImage(
          textures.cliffRockSprite,
          0,
          0,
          rockSrcW,
          rockSrcH,
          1138,
          rockY,
          CLIFF_ROCK_W,
          CLIFF_ROCK_H,
        );
      }
      const rightPalmY = y + 92;
      if (rightPalmY + RIGHT_PALM_H > 0 && rightPalmY < HIGHWAY_HEIGHT) {
        ctx.drawImage(
          textures.rightPalmSprite,
          0,
          0,
          rightPalmSrcW,
          rightPalmSrcH,
          1040,
          rightPalmY,
          RIGHT_PALM_W,
          RIGHT_PALM_H,
        );
      }
      const leftPalmY = y + 6;
      if (leftPalmY + LEFT_PALM_H > 0 && leftPalmY < HIGHWAY_HEIGHT) {
        ctx.drawImage(
          textures.leftPalmSprite,
          0,
          0,
          leftPalmSrcW,
          leftPalmSrcH,
          232,
          leftPalmY,
          LEFT_PALM_W,
          LEFT_PALM_H,
        );
      }
    }

    // 7. High-speed edge wind streaks above 140 MPH (2 drawImage calls)
    if (state.speedMph > 140) {
      const streakOffset = (((scrollY * 1.6) % STREAK_PERIOD) + STREAK_PERIOD) % STREAK_PERIOD;
      const leftStreakSy = STREAK_PERIOD - streakOffset;
      const rightStreakOffset = (streakOffset + 64) % STREAK_PERIOD;
      const rightStreakSy = STREAK_PERIOD - rightStreakOffset;
      ctx.drawImage(
        textures.streakStrip,
        0,
        leftStreakSy,
        3,
        HIGHWAY_HEIGHT,
        306,
        0,
        3,
        HIGHWAY_HEIGHT,
      );
      ctx.drawImage(
        textures.streakStrip,
        0,
        rightStreakSy,
        3,
        HIGHWAY_HEIGHT,
        970,
        0,
        3,
        HIGHWAY_HEIGHT,
      );
    }

    // 8. Weapons Van approach lane beacon below the top HUD stack (van enters from y = -150)
    if (state.vanApproachTimerSec > 0 && !state.vanActive) {
      const laneX = getLaneCenter(state.vanLaneIndex);
      const pulse = 0.55 + 0.45 * Math.sin(state.elapsedSec * 12);
      ctx.save();
      ctx.opacity = pulse;
      ctx.z = 0.1;
      ctx.drawCircle(nextVec(laneX, VAN_BEACON_Y), 22, COLOR_VAN_ARROW_BG);
      ctx.z = 0.2;
      ctx.drawLine(
        nextVec(laneX - 10, VAN_BEACON_Y - 6),
        nextVec(laneX, VAN_BEACON_Y + 8),
        COLOR_VAN_ARROW,
        4,
      );
      ctx.drawLine(
        nextVec(laneX, VAN_BEACON_Y + 8),
        nextVec(laneX + 10, VAN_BEACON_Y - 6),
        COLOR_VAN_ARROW,
        4,
      );
      ctx.restore();
    }
  };

  return actor;
}
