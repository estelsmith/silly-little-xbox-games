import {
  ActionsComponent,
  Actor,
  BodyComponent,
  ColliderComponent,
  CollisionType,
  Color,
  MotionComponent,
  vec,
  type Canvas,
  type ExcaliburGraphicsContext,
  type Graphic,
  type Scene,
} from "excalibur";
import {
  PoolableComponent,
  detachNonLabelGraphics,
  optimizeStaticActor,
} from "../../shared/poolable.ts";
import { createManagedSpriteSheet, type ManagedSpriteSheet } from "../../shared/spriteAssets.ts";
import { createCrispCanvas } from "../../shared/ui.ts";
import type { VecPool } from "../../shared/vecPool.ts";
import { VFX_ASSET } from "./assets/assets.generated.ts";
import { FIRE_IGNITE_DELAY_SEC } from "./constants.ts";
import type { GungeonSimulation } from "./simulation.ts";
import type { GunId, HazardState } from "./types.ts";

export type VfxFrameName =
  | "fireball-0"
  | "fireball-1"
  | "fireball-2"
  | "fireball-3"
  | "smoke-0"
  | "smoke-1"
  | "smoke-2"
  | "goop-fire"
  | "goop-water"
  | "goop-poison"
  | "goop-oil"
  | "goop-electric"
  | "spark-0"
  | "spark-1"
  | "mag-brass"
  | "mag-red"
  | "mag-blue"
  | "dust-0"
  | "dust-1"
  | "slash-0"
  | "slash-1"
  | "muzzle-blast-0"
  | "muzzle-blast-1";

export type MuzzleLightPalette = "warm" | "cyan" | "fire" | "electric" | "purple";

export interface VfxAtlasLike {
  tryGetVfxSprite?(name: VfxFrameName): Graphic | null;
  getVfxSprite?(name: VfxFrameName): Graphic | null;
  getVfxGraphic?(name: VfxFrameName): Graphic | null;
}

const PARK_X = -9999;
const PARK_Y = -9999;

const Z_GOOP_SPRITES = 2.4;
const Z_EJECTED_MAG = 3.8;
const Z_DUST_VFX = 14.5;
const Z_COMBAT_VFX = 31;
const Z_SLASH_VFX = 32;
const Z_FIREBALL_VFX = 35.4;
const Z_MUZZLE_BLAST_VFX = 35.6;

const SPRITE_POOL_INITIAL = 12;
const SPRITE_POOL_CHUNK = 8;
const SPRITE_POOL_MAX = 56;
const GOOP_POOL_INITIAL = 0;
const GOOP_POOL_CHUNK = 4;
const GOOP_POOL_MAX = 20;
const MAG_POOL_INITIAL = 0;
const MAG_POOL_CHUNK = 2;
const MAG_POOL_MAX = 10;
const MAX_SHOCKWAVES = 8;
const MAX_MUZZLE_LIGHTS = 20;
const MAX_PIXEL_DEBRIS = 96;
const MAX_VFX_CASINGS = 28;
const MAX_SCORCH_GLOWS = 10;
const MAX_RADIAL_SMOKE = 140;
const MAX_PIXEL_STARBURSTS = 24;

const SHOCKWAVE_DURATION_SEC = 0.14;
const PIXEL_RING_STEPS = 16;
const FADE_STEPS = 16;

const MAG_GRAVITY = 420;
const MAG_SETTLED_LIFE_SEC = 9.5;
const MAG_FADE_WINDOW_SEC = 1.6;
const MAG_MIN_OPACITY = 0.25;
const DEBRIS_GRAVITY = 380;
const CASING_GRAVITY = 460;
const CASING_SETTLED_LIFE_SEC = 4.2;
const SCORCH_GLOW_DURATION_SEC = 0.52;

const MUZZLE_LIGHT_MAX_RADIUS_GUN = 38;
const MUZZLE_LIGHT_MAX_RADIUS_BLAST = 72;

// Frozen animation frame sequences (zero per-spawn array allocation)
type InternalVfxFrameName = VfxFrameName | "whitehot-core";

const FRAMES_IGNITION: readonly InternalVfxFrameName[] = ["fireball-0"];
const FRAMES_WHITEHOT_CORE: readonly InternalVfxFrameName[] = ["whitehot-core"];
const FRAMES_FIREBALL_BILLOW: readonly InternalVfxFrameName[] = [
  "fireball-1",
  "fireball-2",
  "fireball-3",
];
const FRAMES_FIREBALL_LOBE: readonly InternalVfxFrameName[] = ["fireball-1", "fireball-2"];
const FRAMES_SMOKE: readonly InternalVfxFrameName[] = ["smoke-0", "smoke-1", "smoke-2"];
const FRAMES_SPARK: readonly InternalVfxFrameName[] = ["spark-0", "spark-1"];
const FRAMES_DUST: readonly InternalVfxFrameName[] = ["dust-0", "dust-1"];
const FRAMES_SLASH_CYAN: readonly InternalVfxFrameName[] = ["slash-0"];
const FRAMES_SLASH_GOLD: readonly InternalVfxFrameName[] = ["slash-1"];
const FRAMES_MUZZLE_BLAST: readonly InternalVfxFrameName[] = ["muzzle-blast-0", "muzzle-blast-1"];
const FRAMES_GOOP_WATER: readonly InternalVfxFrameName[] = ["goop-water"];
const FRAMES_GOOP_POISON: readonly InternalVfxFrameName[] = ["goop-poison"];
const FRAMES_GOOP_OIL: readonly InternalVfxFrameName[] = ["goop-oil"];
const FRAMES_GOOP_ELECTRIC: readonly InternalVfxFrameName[] = ["goop-electric"];

// Precomputed radial explosion geometry (7 crisp radial smoke jet spokes + 2 scalloped fireball satellite lobes)
const SMOKE_TRAIL_ANGLES: readonly number[] = [0.24, 1.14, 2.04, 2.94, 3.84, 4.74, 5.62];
const SMOKE_TRAIL_COS: readonly number[] = SMOKE_TRAIL_ANGLES.map((a) => Math.cos(a));
const SMOKE_TRAIL_SIN: readonly number[] = SMOKE_TRAIL_ANGLES.map((a) => Math.sin(a));

const FIREBALL_LOBE_ANGLES: readonly number[] = [0.58, 3.72];
const FIREBALL_LOBE_COS: readonly number[] = FIREBALL_LOBE_ANGLES.map((a) => Math.cos(a));
const FIREBALL_LOBE_SIN: readonly number[] = FIREBALL_LOBE_ANGLES.map((a) => Math.sin(a));

const PIXEL_RING_COS: readonly number[] = Array.from({ length: PIXEL_RING_STEPS }, (_, i) =>
  Math.cos((i / PIXEL_RING_STEPS) * Math.PI * 2),
);
const PIXEL_RING_SIN: readonly number[] = Array.from({ length: PIXEL_RING_STEPS }, (_, i) =>
  Math.sin((i / PIXEL_RING_STEPS) * Math.PI * 2),
);

interface GoopTileOffset {
  readonly dx: number;
  readonly dy: number;
  readonly scale: number;
  readonly rot: number;
}

const GOOP_CLUSTER_TEMPLATES: readonly (readonly GoopTileOffset[])[] = [
  [
    { dx: 0, dy: 0, scale: 1.0, rot: 0 },
    { dx: 0.44, dy: -0.24, scale: 0.72, rot: 0.5 },
    { dx: -0.42, dy: 0.26, scale: 0.68, rot: -0.6 },
  ],
  [
    { dx: 0, dy: 0, scale: 1.0, rot: 0.25 },
    { dx: -0.44, dy: -0.22, scale: 0.74, rot: -0.4 },
    { dx: 0.4, dy: 0.28, scale: 0.66, rot: 0.7 },
  ],
  [
    { dx: 0, dy: 0, scale: 1.0, rot: -0.2 },
    { dx: 0.36, dy: 0.3, scale: 0.7, rot: 0.8 },
    { dx: -0.45, dy: -0.15, scale: 0.72, rot: -0.5 },
  ],
  [
    { dx: 0, dy: 0, scale: 1.0, rot: 0.15 },
    { dx: -0.35, dy: 0.32, scale: 0.7, rot: -0.7 },
    { dx: 0.46, dy: -0.18, scale: 0.72, rot: 0.4 },
  ],
];

// Hoisted step-fade color palettes (zero per-frame Color allocation)
const BLAST_STREAK_ORANGE_COLORS: readonly Color[] = Array.from(
  { length: FADE_STEPS + 1 },
  (_, i) => Color.fromRGB(255, 118, 28, (i / FADE_STEPS) * 0.96),
);
const BLAST_STREAK_GOLD_COLORS: readonly Color[] = Array.from({ length: FADE_STEPS + 1 }, (_, i) =>
  Color.fromRGB(255, 234, 96, (i / FADE_STEPS) * 0.98),
);
const SHOCKWAVE_WHITE_COLORS: readonly Color[] = Array.from({ length: FADE_STEPS + 1 }, (_, i) =>
  Color.fromRGB(255, 255, 240, (i / FADE_STEPS) * 0.98),
);
const SCORCH_EMBER_COLORS: readonly Color[] = Array.from({ length: FADE_STEPS + 1 }, (_, i) =>
  Color.fromRGB(255, 96, 26, (i / FADE_STEPS) * 0.84),
);
const SCORCH_CORE_COLORS: readonly Color[] = Array.from({ length: FADE_STEPS + 1 }, (_, i) =>
  Color.fromRGB(255, 224, 96, (i / FADE_STEPS) * 0.9),
);

function buildLightRamp(r: number, g: number, b: number, maxAlpha: number): readonly Color[] {
  return Array.from({ length: FADE_STEPS + 1 }, (_, i) =>
    Color.fromRGB(r, g, b, (i / FADE_STEPS) * maxAlpha),
  );
}

// Compact single-circle soft warm/elemental glow (ZERO banded concentric target rings!)
const MUZZLE_LIGHT_SOFT: Readonly<Record<MuzzleLightPalette, readonly Color[]>> = {
  warm: buildLightRamp(255, 168, 56, 0.16),
  cyan: buildLightRamp(76, 218, 255, 0.15),
  fire: buildLightRamp(255, 138, 38, 0.16),
  electric: buildLightRamp(112, 224, 255, 0.16),
  purple: buildLightRamp(204, 102, 255, 0.15),
};

const MUZZLE_LIGHT_BLAST: Readonly<Record<MuzzleLightPalette, readonly Color[]>> = {
  warm: buildLightRamp(255, 152, 44, 0.22),
  cyan: buildLightRamp(76, 218, 255, 0.2),
  fire: buildLightRamp(255, 128, 36, 0.22),
  electric: buildLightRamp(112, 224, 255, 0.2),
  purple: buildLightRamp(204, 102, 255, 0.19),
};

// Crisp dark-outlined bright cream/white-yellow radiating pixel smoke trails & fiery tips (ref-03-explosion-vfx.jpg)
const RADIAL_SMOKE_RIM = buildLightRamp(40, 28, 26, 0.96);
const RADIAL_SMOKE_SHADE = buildLightRamp(168, 144, 122, 0.96);
const RADIAL_SMOKE_BODY = buildLightRamp(224, 206, 182, 0.98);
const RADIAL_SMOKE_HI = buildLightRamp(255, 248, 224, 0.98);
const RADIAL_SMOKE_TIP_OUTER = buildLightRamp(232, 86, 24, 0.98);
const RADIAL_SMOKE_TIP_CORE = buildLightRamp(255, 212, 68, 0.98);
const RADIAL_SMOKE_TIP_SPARK = buildLightRamp(255, 252, 224, 1.0);
const STARBURST_RED_RING = buildLightRamp(255, 24, 34, 0.98);
const STARBURST_GOLD = buildLightRamp(255, 224, 68, 0.96);
const STARBURST_WHITE = buildLightRamp(255, 255, 244, 0.98);

// Hoisted crisp pixel debris / spark / stone chip / shell casing colors (zero per-frame alloc)
type PixelDebrisKind =
  "spark-white" | "spark-amber" | "ember-red" | "stone-chip" | "stone-dark" | "wood-chip";

const DEBRIS_COLORS: Readonly<Record<PixelDebrisKind, readonly Color[]>> = {
  "spark-white": buildLightRamp(255, 244, 184, 0.98),
  "spark-amber": buildLightRamp(255, 156, 42, 0.96),
  "ember-red": buildLightRamp(255, 58, 28, 0.94),
  "stone-chip": buildLightRamp(154, 150, 168, 0.94),
  "stone-dark": buildLightRamp(88, 82, 102, 0.92),
  "wood-chip": buildLightRamp(176, 114, 60, 0.94),
};
const COLOR_DEBRIS_SHADOW = Color.fromRGB(14, 10, 18, 0.56);

const COLOR_CASING_OUTLINE = Color.fromRGB(22, 16, 12, 0.92);
const COLOR_CASING_BRASS = Color.fromRGB(234, 182, 44, 0.96);
const COLOR_CASING_RED = Color.fromRGB(216, 42, 36, 0.96);
const COLOR_CASING_BLUE = Color.fromRGB(48, 112, 218, 0.96);
const COLOR_CASING_GLINT = Color.fromRGB(255, 252, 220, 0.98);

// Goop live pixel accent colors
const COLOR_FIRE_IGNITE_RING = Color.fromRGB(255, 166, 36, 0.85);
const COLOR_FIRE_FLAME_TIP = Color.fromRGB(255, 238, 128, 0.94);
const COLOR_FIRE_EMBER = Color.fromRGB(255, 146, 32, 0.92);
const COLOR_WATER_GLINT = Color.fromRGB(224, 248, 255, 0.78);
const COLOR_POISON_BUBBLE_RIM = Color.fromRGB(26, 118, 24, 0.88);
const COLOR_POISON_BUBBLE = Color.fromRGB(214, 255, 148, 0.94);
const COLOR_OIL_SHEEN = Color.fromRGB(116, 84, 176, 0.56);
const COLOR_ELEC_OUTER = Color.fromRGB(56, 216, 255, 0.88);
const COLOR_ELEC_CORE = Color.fromRGB(255, 248, 128, 0.96);

interface SpriteVfxSlot {
  readonly actor: Actor;
  readonly poolable: PoolableComponent;
  active: boolean;
  spawnSeq: number;
  frames: readonly InternalVfxFrameName[];
  lastFrame: InternalVfxFrameName | "";
  delaySec: number;
  ageSec: number;
  durationSec: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  drag: number;
  rotation: number;
  vRot: number;
  scaleStart: number;
  scaleEnd: number;
  fadeStartFrac: number;
  baseOpacity: number;
  z: number;
  visible: boolean;
  lastPosX: number;
  lastPosY: number;
  lastScale: number;
  lastRot: number;
  lastOpacity: number;
  lastZ: number;
}

interface GoopTileSlot {
  readonly actor: Actor;
  readonly poolable: PoolableComponent;
  lastFrame: VfxFrameName | "";
  visible: boolean;
  lastPosX: number;
  lastPosY: number;
  lastScaleX: number;
  lastScaleY: number;
  lastRot: number;
  lastOpacity: number;
}

interface EjectedMagSlot {
  readonly actor: Actor;
  readonly poolable: PoolableComponent;
  active: boolean;
  frame: "mag-brass" | "mag-red" | "mag-blue";
  lastFrame: VfxFrameName | "";
  x: number;
  y: number;
  vx: number;
  vy: number;
  zHeight: number;
  vz: number;
  rotation: number;
  vRot: number;
  bounced: boolean;
  settled: boolean;
  lifeSec: number;
  visible: boolean;
  lastPosX: number;
  lastPosY: number;
  lastRot: number;
  lastOpacity: number;
}

interface ShockwaveSlot {
  active: boolean;
  x: number;
  y: number;
  maxRadius: number;
  spokeRot: number;
  ageSec: number;
}

interface MuzzleLightSlot {
  active: boolean;
  x: number;
  y: number;
  radius: number;
  remainingSec: number;
  durationSec: number;
  palette: MuzzleLightPalette;
  isBlast: boolean;
}

interface PixelDebrisSlot {
  active: boolean;
  kind: PixelDebrisKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  zHeight: number;
  vz: number;
  drag: number;
  size: number;
  ageSec: number;
  durationSec: number;
  bounced: boolean;
}

interface VfxCasingSlot {
  active: boolean;
  kind: "brass" | "red" | "blue";
  x: number;
  y: number;
  vx: number;
  vy: number;
  zHeight: number;
  vz: number;
  spinPhase: number;
  vSpin: number;
  bounces: number;
  lifeSec: number;
  maxLifeSec: number;
}

interface ScorchGlowSlot {
  active: boolean;
  x: number;
  y: number;
  radius: number;
  ageSec: number;
}

interface RadialSmokePuffSlot {
  active: boolean;
  isHotTip: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  drag: number;
  sizeStart: number;
  sizeEnd: number;
  delaySec: number;
  ageSec: number;
  durationSec: number;
}

interface PixelStarburstSlot {
  active: boolean;
  kind: "spark-star" | "red-ring";
  x: number;
  y: number;
  vx: number;
  vy: number;
  radiusStart: number;
  radiusEnd: number;
  ageSec: number;
  durationSec: number;
}

function clampUnit(value: number, fallback = 0): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;
}

function stripUnusedActorComponents(actor: Actor): void {
  optimizeStaticActor(actor, { forceOnScreen: true });
  actor.removeComponent(ActionsComponent, true);
  actor.removeComponent(ColliderComponent, true);
  actor.removeComponent(MotionComponent, true);
  actor.removeComponent(BodyComponent, true);
  actor.graphics.isVisible = false;
}

function createWhiteHotFireballCanvas(): Canvas {
  return createCrispCanvas({
    width: 44,
    height: 44,
    cache: true,
    draw(ctx) {
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, 44, 44);

      // Pure integer-pixel scalloped white-hot EtG cauliflower fireball (ref-03-explosion-vfx.jpg)
      const drawPixelBlob = (cx: number, cy: number, r: number, color: string): void => {
        const ix = Math.round(cx);
        const iy = Math.round(cy);
        const ir = Math.max(2, Math.round(r));
        const cut = Math.max(2, Math.floor(ir * 0.34));
        ctx.fillStyle = color;
        ctx.fillRect(ix - ir, iy - (ir - cut), ir * 2, Math.max(2, (ir - cut) * 2));
        ctx.fillRect(ix - (ir - cut), iy - ir, Math.max(2, (ir - cut) * 2), ir * 2);
        const mid = Math.max(2, ir - Math.max(1, Math.floor(cut * 0.5)));
        ctx.fillRect(ix - mid, iy - mid, mid * 2, mid * 2);
      };

      const outerLobes: readonly (readonly [number, number, number])[] = [
        [22, 22, 16],
        [13, 14, 11],
        [31, 14, 11],
        [32, 29, 11],
        [13, 30, 11],
        [22, 10, 9],
        [22, 34, 9],
        [10, 22, 9],
        [34, 22, 9],
      ];

      // 1. Crisp fiery crimson scalloped outer edge
      for (const [lx, ly, r] of outerLobes) {
        drawPixelBlob(lx, ly, r, "#FF2614");
      }
      // 2. Vivid electric orange mid-shell
      for (const [lx, ly, r] of outerLobes) {
        drawPixelBlob(lx, ly, Math.max(3, r - 2), "#FF7E14");
      }
      // 3. Blazing golden-yellow cauliflower ring
      for (const [lx, ly, r] of outerLobes) {
        drawPixelBlob(lx, ly, Math.max(2, r - 4), "#FFE440");
      }
      // 4. Huge blinding white-hot multi-lobed pixel interior (dominates blast center like ref-03!)
      const whiteLobes: readonly (readonly [number, number, number])[] = [
        [22, 22, 10],
        [15, 15, 7],
        [29, 16, 7],
        [28, 28, 7],
        [15, 28, 7],
        [22, 13, 5],
        [22, 31, 5],
      ];
      for (const [lx, ly, r] of whiteLobes) {
        drawPixelBlob(lx, ly, r, "#FFFFFF");
      }
      // Subtle golden pixel fracture seams breaking up the white-hot clouds (ref-03 signature!)
      ctx.fillStyle = "#FFE248";
      ctx.fillRect(19, 13, 2, 7);
      ctx.fillRect(25, 23, 2, 7);
      ctx.fillRect(13, 21, 6, 2);
      ctx.fillRect(25, 19, 6, 2);
      // Bright outer white rim flecks on select petals for high-contrast arcade pop
      ctx.fillStyle = "#FFFCE8";
      ctx.fillRect(6, 18, 2, 6);
      ctx.fillRect(36, 20, 2, 6);
      ctx.fillRect(19, 4, 6, 2);
    },
  });
}

function createFallbackVfxCanvas(frame: InternalVfxFrameName): Canvas {
  if (frame === "whitehot-core") {
    return createWhiteHotFireballCanvas();
  }
  if (frame === "muzzle-blast-0" || frame === "muzzle-blast-1") {
    return createCrispCanvas({
      width: 48,
      height: 32,
      cache: true,
      draw(ctx) {
        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, 48, 32);
        if (frame === "muzzle-blast-0") {
          // Dramatic jagged EtG multi-prong pixel muzzle blast cone (+X facing)
          ctx.fillStyle = "#FF6A14";
          // Side muzzle-brake vent prongs
          ctx.fillRect(8, 2, 4, 28);
          ctx.fillRect(6, 6, 8, 20);
          // Forward jagged flame spear outer edge
          ctx.fillRect(4, 10, 26, 12);
          ctx.fillRect(18, 6, 10, 20);
          ctx.fillRect(26, 12, 16, 8);
          ctx.fillRect(40, 14, 6, 4);
          // Mid blazing yellow jagged body
          ctx.fillStyle = "#FFE238";
          ctx.fillRect(8, 6, 4, 20);
          ctx.fillRect(4, 11, 22, 10);
          ctx.fillRect(20, 9, 8, 14);
          ctx.fillRect(26, 13, 12, 6);
          // Blinding white-hot stepped inner core
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(2, 12, 20, 8);
          ctx.fillRect(8, 10, 8, 12);
          ctx.fillRect(22, 14, 10, 4);
        } else {
          // Dissipating fractured jagged flame tips + detached hot pixel embers
          ctx.fillStyle = "#FF7818";
          ctx.fillRect(10, 4, 4, 4);
          ctx.fillRect(10, 24, 4, 4);
          ctx.fillRect(6, 12, 14, 8);
          ctx.fillRect(22, 11, 12, 10);
          ctx.fillRect(38, 14, 4, 4);
          ctx.fillStyle = "#FFE238";
          ctx.fillRect(8, 13, 10, 6);
          ctx.fillRect(24, 13, 8, 6);
          ctx.fillRect(36, 10, 4, 2);
          ctx.fillRect(34, 20, 4, 2);
          ctx.fillStyle = "#FFFCE0";
          ctx.fillRect(10, 14, 6, 4);
          ctx.fillRect(26, 14, 4, 4);
        }
      },
    });
  }

  return createCrispCanvas({
    width: 32,
    height: 32,
    cache: true,
    draw(ctx) {
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, 32, 32);

      if (frame.startsWith("fireball-")) {
        const idx = Number(frame.slice(-1)) || 0;
        const drawLobe = (lx: number, ly: number, r: number, color: string): void => {
          ctx.fillStyle = color;
          ctx.fillRect(lx - r, ly - r + 2, r * 2, Math.max(2, r * 2 - 4));
          ctx.fillRect(lx - r + 2, ly - r, Math.max(2, r * 2 - 4), r * 2);
        };
        if (idx === 0) {
          // Blinding pixel ignition starburst
          ctx.fillStyle = "#FF6418";
          ctx.fillRect(14, 1, 4, 30);
          ctx.fillRect(1, 14, 30, 4);
          ctx.fillStyle = "#FFE040";
          ctx.fillRect(15, 3, 2, 26);
          ctx.fillRect(3, 15, 26, 2);
          drawLobe(16, 16, 9, "#FFE040");
          drawLobe(16, 16, 6, "#FFFFFF");
        } else if (idx < 3) {
          // Sculpted scalloped cauliflower fireball silhouette (fallback when vfx.png is unloaded)
          const lobes: readonly (readonly [number, number, number])[] =
            idx === 1
              ? [
                  [16, 16, 10],
                  [10, 11, 7],
                  [22, 11, 7],
                  [22, 21, 7],
                  [10, 21, 7],
                  [16, 8, 6],
                  [16, 24, 6],
                ]
              : [
                  [16, 16, 11],
                  [9, 10, 8],
                  [23, 10, 8],
                  [23, 22, 8],
                  [9, 22, 8],
                  [16, 7, 7],
                  [16, 25, 7],
                ];
          for (const [lx, ly, r] of lobes) {
            drawLobe(lx, ly, r, "#A81E14");
          }
          for (const [lx, ly, r] of lobes) {
            drawLobe(lx, ly, Math.max(3, r - 2), "#FF6418");
          }
          for (const [lx, ly, r] of lobes) {
            drawLobe(lx, ly, Math.max(2, r - 4), "#FFE040");
          }
          drawLobe(16, 16, idx === 1 ? 6 : 5, "#FFFFFF");
          drawLobe(12, 13, 3, "#FFFFFF");
          drawLobe(20, 19, 3, "#FFFFFF");
        } else {
          // Hollowing scalloped flame ring
          const ringLobes: readonly (readonly [number, number, number])[] = [
            [10, 9, 6],
            [22, 9, 6],
            [24, 17, 6],
            [21, 24, 6],
            [11, 24, 6],
            [8, 17, 6],
          ];
          for (const [lx, ly, r] of ringLobes) {
            drawLobe(lx, ly, r, "#9E1E14");
          }
          for (const [lx, ly, r] of ringLobes) {
            drawLobe(lx, ly, Math.max(2, r - 2), "#FF6418");
          }
          for (const [lx, ly, r] of ringLobes) {
            drawLobe(lx, ly, Math.max(2, r - 4), "#FFE040");
          }
          ctx.clearRect(12, 12, 8, 8);
        }
        return;
      }

      if (frame.startsWith("smoke-")) {
        const idx = Number(frame.slice(-1)) || 0;
        // Compact dark-rimmed EtG ash-tan pixel smoke puff
        const r = idx === 2 ? 7 : idx === 1 ? 9 : 10;
        ctx.fillStyle = "#3A2C2A";
        ctx.fillRect(16 - r, 16 - r + 2, r * 2, r * 2 - 4);
        ctx.fillRect(16 - r + 2, 16 - r, r * 2 - 4, r * 2);
        ctx.fillStyle = idx === 0 ? "#8E7666" : idx === 1 ? "#746054" : "#5A4A44";
        const ir = Math.max(3, r - 2);
        ctx.fillRect(16 - ir, 16 - ir, ir * 2, ir * 2);
        ctx.fillStyle = idx === 0 ? "#C0A692" : "#9E8878";
        ctx.fillRect(16 - ir, 16 - ir, Math.max(2, ir), Math.max(2, ir - 1));
        return;
      }

      if (frame.startsWith("goop-")) {
        const rim =
          frame === "goop-fire"
            ? "#A82410"
            : frame === "goop-water"
              ? "#1C6EC2"
              : frame === "goop-poison"
                ? "#1D7C24"
                : frame === "goop-oil"
                  ? "#12101C"
                  : "#1D80D8";
        const body =
          frame === "goop-fire"
            ? "#FF6A14"
            : frame === "goop-water"
              ? "#3CA2F2"
              : frame === "goop-poison"
                ? "#4CC838"
                : frame === "goop-oil"
                  ? "#241E34"
                  : "#38C6FF";
        const accent =
          frame === "goop-fire"
            ? "#FFE658"
            : frame === "goop-water"
              ? "#BCEEFF"
              : frame === "goop-poison"
                ? "#C4FF72"
                : frame === "goop-oil"
                  ? "#564482"
                  : "#FFF05A";
        ctx.fillStyle = rim;
        ctx.fillRect(3, 8, 26, 16);
        ctx.fillRect(6, 5, 20, 22);
        ctx.fillStyle = body;
        ctx.fillRect(5, 9, 22, 13);
        ctx.fillRect(8, 7, 16, 17);
        ctx.fillStyle = accent;
        ctx.fillRect(9, 11, 6, 4);
        ctx.fillRect(18, 15, 5, 4);
        return;
      }

      if (frame === "spark-0" || frame === "spark-1") {
        ctx.fillStyle = "#FF9E24";
        if (frame === "spark-0") {
          ctx.fillRect(14, 4, 4, 24);
          ctx.fillRect(4, 14, 24, 4);
          ctx.fillStyle = "#FFFBE6";
          ctx.fillRect(13, 13, 6, 6);
        } else {
          ctx.fillRect(8, 8, 4, 4);
          ctx.fillRect(20, 10, 4, 4);
          ctx.fillRect(10, 20, 4, 4);
          ctx.fillRect(20, 20, 4, 4);
        }
        return;
      }

      if (frame.startsWith("mag-")) {
        const body = frame === "mag-red" ? "#D62828" : frame === "mag-blue" ? "#2E7CE8" : "#D69E2E";
        const hi = frame === "mag-red" ? "#FF7060" : frame === "mag-blue" ? "#7EE8FF" : "#FFE872";
        ctx.fillStyle = "#0E0C12";
        ctx.fillRect(11, 8, 10, 16);
        ctx.fillStyle = body;
        ctx.fillRect(13, 10, 6, 12);
        ctx.fillStyle = hi;
        ctx.fillRect(13, 10, 2, 8);
        return;
      }

      if (frame === "dust-0" || frame === "dust-1") {
        ctx.fillStyle = "#ABA49A";
        if (frame === "dust-0") {
          ctx.fillRect(6, 16, 18, 6);
          ctx.fillRect(10, 11, 10, 6);
          ctx.fillStyle = "#D8D2C8";
          ctx.fillRect(12, 13, 6, 4);
        } else {
          ctx.fillRect(7, 14, 8, 8);
          ctx.fillRect(17, 11, 6, 6);
          ctx.fillRect(20, 19, 5, 5);
        }
        return;
      }

      // slash-0 (cyan blade arc) / slash-1 (gold bat deflect arc)
      const outer = frame === "slash-0" ? "#4CE8FF" : "#FFD43B";
      ctx.fillStyle = outer;
      ctx.fillRect(12, 3, 7, 26);
      ctx.fillRect(16, 6, 7, 20);
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(17, 5, 5, 22);
    },
  });
}

function goopFrameForKind(kind: HazardState["kind"]): VfxFrameName | null {
  switch (kind) {
    case "fire":
      return "goop-fire";
    case "water":
      return "goop-water";
    case "poison":
      return "goop-poison";
    case "oil":
      return "goop-oil";
    case "electric-water":
      return "goop-electric";
    case "missile-target":
    case "dragun-pocket":
      return null;
  }
}

/**
 * Pooled pixel-art VFX engine backed by compiled `vfx.png` sprites (`VFX_ASSET`).
 * Uses chunked lazy-growing Excalibur actor pools with persistent `GraphicsComponent`s
 * parked offscreen (zero `.kill()` churn, zero `GraphicsSystem` sort thrash, zero per-frame
 * allocations) for multi-lobed pixel fireballs, radial smoke puffs, pixel Goop puddles,
 * ejected reload magazines, wall-chip sparks, curved dodge-roll dust arcs, melee-deflect
 * slashes, shockwave rings, and transient muzzle-flash floor light pulses.
 */
export class PixelVfxEngine {
  private readonly scene: Scene;
  private readonly atlas: VfxAtlasLike | null;
  private readonly ownedSheet: ManagedSpriteSheet | null;
  private readonly ownedSheetUnsub: (() => void) | null;
  private readonly fallbackCache = new Map<InternalVfxFrameName, Canvas>();

  private readonly spriteSlots: SpriteVfxSlot[] = [];
  private readonly goopSlots: GoopTileSlot[] = [];
  private readonly magSlots: EjectedMagSlot[] = [];
  private readonly shockwaves: readonly ShockwaveSlot[];
  private readonly muzzleLights: readonly MuzzleLightSlot[];
  private readonly debrisSlots: readonly PixelDebrisSlot[];
  private readonly vfxCasings: readonly VfxCasingSlot[];
  private readonly scorchGlows: readonly ScorchGlowSlot[];
  private readonly radialSmokePuffs: readonly RadialSmokePuffSlot[];
  private readonly pixelStarbursts: readonly PixelStarburstSlot[];

  private activeGoopCount = 0;
  private spriteSpawnSeq = 0;
  private magCursor = 0;
  private shockwaveCursor = 0;
  private muzzleLightCursor = 0;
  private debrisCursor = 0;
  private vfxCasingCursor = 0;
  private scorchGlowCursor = 0;
  private radialSmokeCursor = 0;
  private starburstCursor = 0;
  private randState = 0x51a7c3d1;
  private disposed = false;

  constructor(scene: Scene, atlas?: VfxAtlasLike | null) {
    this.scene = scene;
    this.atlas = atlas ?? null;

    const atlasProvidesVfx =
      atlas !== null &&
      atlas !== undefined &&
      (typeof atlas.tryGetVfxSprite === "function" ||
        typeof atlas.getVfxSprite === "function" ||
        typeof atlas.getVfxGraphic === "function");

    if (atlasProvidesVfx) {
      this.ownedSheet = null;
      this.ownedSheetUnsub = null;
    } else {
      const sheet = createManagedSpriteSheet(VFX_ASSET);
      this.ownedSheet = sheet;
      this.ownedSheetUnsub = sheet.onLoaded(() => {
        if (!this.disposed) {
          this.fallbackCache.clear();
          this.forceRefreshSprites();
        }
      });
      void sheet.ensureLoaded().catch(() => {});
    }

    // 1. Pre-warm small initial transient pixel VFX sprite pool; lazy-grow in chunks up to cap
    this.growSpritePool(SPRITE_POOL_INITIAL);
    // 2. Pixel Goop & ejected magazine pools start empty and lazy-grow in chunks on demand
    this.growGoopPool(GOOP_POOL_INITIAL);
    this.growMagPool(MAG_POOL_INITIAL);

    this.shockwaves = Array.from({ length: MAX_SHOCKWAVES }, () => ({
      active: false,
      x: 0,
      y: 0,
      maxRadius: 72,
      spokeRot: 0,
      ageSec: 0,
    }));

    this.muzzleLights = Array.from({ length: MAX_MUZZLE_LIGHTS }, () => ({
      active: false,
      x: 0,
      y: 0,
      radius: 30,
      remainingSec: 0,
      durationSec: 0.075,
      palette: "warm",
      isBlast: false,
    }));

    this.debrisSlots = Array.from({ length: MAX_PIXEL_DEBRIS }, () => ({
      active: false,
      kind: "spark-white",
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      zHeight: 0,
      vz: 0,
      drag: 5,
      size: 3,
      ageSec: 0,
      durationSec: 0.25,
      bounced: false,
    }));

    this.vfxCasings = Array.from({ length: MAX_VFX_CASINGS }, () => ({
      active: false,
      kind: "brass",
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      zHeight: 0,
      vz: 0,
      spinPhase: 0,
      vSpin: 0,
      bounces: 0,
      lifeSec: 0,
      maxLifeSec: CASING_SETTLED_LIFE_SEC,
    }));

    this.scorchGlows = Array.from({ length: MAX_SCORCH_GLOWS }, () => ({
      active: false,
      x: 0,
      y: 0,
      radius: 22,
      ageSec: 0,
    }));

    this.radialSmokePuffs = Array.from({ length: MAX_RADIAL_SMOKE }, () => ({
      active: false,
      isHotTip: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      drag: 3.4,
      sizeStart: 8,
      sizeEnd: 4,
      delaySec: 0,
      ageSec: 0,
      durationSec: 0.32,
    }));

    this.pixelStarbursts = Array.from({ length: MAX_PIXEL_STARBURSTS }, () => ({
      active: false,
      kind: "spark-star",
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      radiusStart: 6,
      radiusEnd: 12,
      ageSec: 0,
      durationSec: 0.16,
    }));
  }

  forceRefreshSprites(): void {
    if (this.disposed) {
      return;
    }
    for (const slot of this.spriteSlots) {
      slot.lastFrame = "";
    }
    for (const slot of this.goopSlots) {
      slot.lastFrame = "";
    }
    for (const slot of this.magSlots) {
      slot.lastFrame = "";
    }
  }

  /**
   * Dramatic directional jagged pixel muzzle blast cone (`muzzle-blast-0..1` when present on
   * the VFX sheet, or crisp jagged pixel-art fallback cone) offset forward along `aimAngle`,
   * paired with warm floor light bounce, hot forward sparks, and optional arcing shell casing.
   */
  spawnMuzzleBlast(
    x: number,
    y: number,
    aimAngle: number,
    scale = 1.0,
    palette: MuzzleLightPalette = "warm",
    casingKind?: "brass" | "red" | "blue",
    ejectSide = 1,
  ): void {
    if (this.disposed || !Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const angle = Number.isFinite(aimAngle) ? aimAngle : 0;
    const s = Number.isFinite(scale) ? Math.max(0.55, Math.min(2.2, scale)) : 1.0;
    const c = Math.cos(angle);
    const sn = Math.sin(angle);

    // Offset slightly forward along aimAngle so the blast cone erupts from the barrel tip
    const forwardDist = 11 * s;
    const bx = x + c * forwardDist;
    const by = y + sn * forwardDist;

    this.spawnSprite(
      FRAMES_MUZZLE_BLAST,
      bx,
      by,
      c * 38 * s,
      sn * 38 * s,
      11,
      0.088 + (s > 1.2 ? 0.018 : 0),
      0,
      angle,
      0,
      s * 1.08,
      s * 0.92,
      0.58,
      1,
      Z_MUZZLE_BLAST_VFX,
    );

    // Compact single soft warm (or weapon-matched) floor glow under muzzle (<= 38px, alpha <= 0.16)
    this.spawnMuzzleLight(
      x + c * (12 * s),
      y + sn * (12 * s),
      Math.max(22, Math.min(MUZZLE_LIGHT_MAX_RADIUS_GUN, 28 * s)),
      palette,
      s >= 1.3 ? 0.08 : 0.065,
      false,
    );

    // Crisp hot muzzle sparks shooting forward in a tight cone along the aim vector
    const sparkCount = s >= 1.3 ? 4 : 2;
    for (let i = 0; i < sparkCount; i += 1) {
      const spread = (this.nextRand() - 0.5) * 0.62;
      const a = angle + spread;
      const spd = (115 + this.nextRand() * 110) * Math.min(1.4, s);
      this.spawnPixelDebris(
        i === 0 ? "spark-white" : "spark-amber",
        x + c * 6,
        y + sn * 6,
        Math.cos(a) * spd,
        Math.sin(a) * spd,
        4,
        35 + this.nextRand() * 35,
        7.2,
        s >= 1.3 ? 3 : 2,
        0.1 + this.nextRand() * 0.07,
      );
    }

    if (casingKind !== undefined) {
      this.spawnArcingCasing(casingKind, x - c * 8, y - sn * 8, angle, ejectSide);
    }
  }

  /**
   * Arcing pixel brass/red/blue shell casing ejected perpendicular to the aim angle that
   * bounces twice with tiny pixel specular glints (used for enemy gunfire & heavy weapons).
   */
  spawnArcingCasing(
    kind: "brass" | "red" | "blue",
    x: number,
    y: number,
    aimAngle: number,
    ejectSide = 1,
  ): void {
    if (this.disposed || !Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const slot = this.vfxCasings[this.vfxCasingCursor];
    this.vfxCasingCursor = (this.vfxCasingCursor + 1) % MAX_VFX_CASINGS;
    if (!slot) {
      return;
    }
    const side = ejectSide < 0 ? -1 : 1;
    const perp = aimAngle + side * (Math.PI * 0.5 + (this.nextRand() - 0.5) * 0.36);
    const speed = 56 + this.nextRand() * 48;
    slot.active = true;
    slot.kind = kind;
    slot.x = x;
    slot.y = y + 3;
    slot.vx = Math.cos(perp) * speed;
    slot.vy = Math.sin(perp) * speed;
    slot.zHeight = 7;
    slot.vz = 76 + this.nextRand() * 42;
    slot.spinPhase = this.nextRand() * Math.PI * 2;
    slot.vSpin = side * (16 + this.nextRand() * 10);
    slot.bounces = 0;
    slot.maxLifeSec = CASING_SETTLED_LIFE_SEC;
    slot.lifeSec = CASING_SETTLED_LIFE_SEC;
  }

  /**
   * Choreographed Enter the Gungeon bold white-hot pixel explosion (`ref-03-explosion-vfx.jpg`):
   * - Stage 0 (0-88ms): blinding white-yellow starburst ignition (`fireball-0`), radiating crisp
   *   pixel flare streaks along 7 spokes (ZERO smooth vector shockwave circles!), compact soft
   *   warm floor glow (`<= 72px`, `alpha <= 0.22`), and tight hot-ember crater glint.
   * - Stage 1 (8-260ms): bold high-contrast white-hot scalloped pixel fireball core (`1.65x-1.95x`)
   *   layered cleanly over vivid `fireball-1..3` scalloped orange-yellow-crimson blast + 2 bright
   *   outer satellite lobes, with 3 crisp pixel-stepped bright-red perimeter rings.
   * - Stage 2 (16-420ms): 7 clean radiating dark-outlined bright cream/white-yellow pixel smoke
   *   jet trails shooting sharply outward beyond the fireball rim with blazing fiery spark tips,
   *   plus 2 delayed outer `smoke-0..2` puffs (zero murky brown center overlap!).
   */
  spawnExplosion(x: number, y: number, radius: number): void {
    if (this.disposed || !Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const r = Number.isFinite(radius) ? Math.max(36, Math.min(180, radius)) : 72;
    // Bold high-impact hero fireball scale (1.65x-1.95x) matching ref-03-explosion-vfx.jpg
    const heroScale = Math.max(1.65, Math.min(1.95, 1.65 + ((r - 48) / 132) * 0.3));
    const heroRadius = heroScale * 22;
    const baseSpin = this.nextRand() * Math.PI * 2;
    const spokeRot = (this.nextRand() - 0.5) * 0.4;

    // Stage 0 (0-88ms): crisp blinding white-yellow pixel starburst flash core (`fireball-0`)
    this.spawnSprite(
      FRAMES_IGNITION,
      x,
      y,
      0,
      0,
      1,
      0.088,
      0,
      (this.nextRand() - 0.5) * 0.5,
      (this.nextRand() - 0.5) * 1.2,
      heroScale * 1.12,
      heroScale * 1.36,
      0.56,
      1,
      Z_FIREBALL_VFX + 0.45,
    );

    // Stage 1A: bold white-hot scalloped pixel cauliflower core blazing cleanly over blast center
    this.spawnSprite(
      FRAMES_WHITEHOT_CORE,
      x,
      y,
      0,
      -3,
      2.6,
      0.21,
      0.008,
      baseSpin * 0.25,
      (this.nextRand() - 0.5) * 0.5,
      heroScale * 1.02,
      heroScale * 1.16,
      0.58,
      1,
      Z_FIREBALL_VFX + 0.32,
    );

    const sw = this.shockwaves[this.shockwaveCursor];
    this.shockwaveCursor = (this.shockwaveCursor + 1) % MAX_SHOCKWAVES;
    if (sw) {
      sw.active = true;
      sw.x = x;
      sw.y = y;
      sw.maxRadius = Math.max(54, Math.min(138, r * 0.96));
      sw.spokeRot = spokeRot;
      sw.ageSec = 0;
    }

    const scorch = this.scorchGlows[this.scorchGlowCursor];
    this.scorchGlowCursor = (this.scorchGlowCursor + 1) % MAX_SCORCH_GLOWS;
    if (scorch) {
      scorch.active = true;
      scorch.x = x;
      scorch.y = y;
      scorch.radius = Math.max(18, Math.min(34, r * 0.28));
      scorch.ageSec = 0;
    }

    // Compact single soft warm floor glow (radius <= 72px, alpha <= 0.22 — zero concentric rings!)
    this.spawnMuzzleLight(
      x,
      y,
      Math.max(48, Math.min(MUZZLE_LIGHT_MAX_RADIUS_BLAST, r * 0.72)),
      "fire",
      0.22,
      true,
    );

    // Stage 1B: vivid scalloped orange-yellow-crimson `fireball-1..3` blast backing the white-hot core
    this.spawnSprite(
      FRAMES_FIREBALL_BILLOW,
      x,
      y,
      0,
      -4,
      2.4,
      0.25,
      0.014,
      baseSpin,
      (this.nextRand() - 0.5) * 0.8,
      heroScale * 0.98,
      heroScale * 1.16,
      0.66,
      1,
      Z_FIREBALL_VFX + 0.16,
    );

    // 2 bright outer scalloped `fireball-1/2` satellite lobes expanding the cauliflower rim cleanly
    const lrc = Math.cos(baseSpin);
    const lrs = Math.sin(baseSpin);
    for (let i = 0; i < FIREBALL_LOBE_COS.length; i += 1) {
      const bc = FIREBALL_LOBE_COS[i] ?? 1;
      const bs = FIREBALL_LOBE_SIN[i] ?? 0;
      const ca = bc * lrc - bs * lrs;
      const sa = bc * lrs + bs * lrc;
      const offDist = heroRadius * (0.52 + this.nextRand() * 0.14);
      const lobeScale = heroScale * (0.54 + this.nextRand() * 0.12);
      this.spawnSprite(
        FRAMES_FIREBALL_LOBE,
        x + ca * offDist,
        y + sa * offDist,
        ca * (28 + this.nextRand() * 18),
        sa * (28 + this.nextRand() * 18) - 5,
        5.0,
        0.18 + this.nextRand() * 0.04,
        0.02 + i * 0.014,
        baseSpin + i * 3.1,
        (this.nextRand() - 0.5) * 1.2,
        lobeScale * 0.88,
        lobeScale * 1.06,
        0.6,
        0.96,
        Z_FIREBALL_VFX + 0.06 + i * 0.04,
      );
    }

    // 2 delayed outer `smoke-0..2` sprites curling cleanly OUTSIDE the rim as the fireball clears
    for (let i = 0; i < 2; i += 1) {
      const a = baseSpin + (i === 0 ? 0.9 : 4.0) + (this.nextRand() - 0.5) * 0.35;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      this.spawnSprite(
        FRAMES_SMOKE,
        x + ca * heroRadius * 0.88,
        y + sa * heroRadius * 0.88,
        ca * (38 + this.nextRand() * 18),
        sa * (38 + this.nextRand() * 18) - 10,
        3.2,
        0.28 + this.nextRand() * 0.06,
        0.19 + i * 0.035,
        this.nextRand() * Math.PI * 2,
        (this.nextRand() - 0.5) * 1.4,
        heroScale * 0.42,
        heroScale * 0.64,
        0.44,
        0.68,
        Z_COMBAT_VFX,
      );
    }

    // Stage 2: 7 clean radiating dark-outlined bright cream/white-yellow smoke jet trails + fiery tips
    const rc = Math.cos(spokeRot);
    const rs = Math.sin(spokeRot);
    const spokeSpan = Math.max(108, Math.min(188, r * 1.78));
    for (let i = 0; i < SMOKE_TRAIL_COS.length; i += 1) {
      const baseC = SMOKE_TRAIL_COS[i] ?? 1;
      const baseS = SMOKE_TRAIL_SIN[i] ?? 0;
      const ca = baseC * rc - baseS * rs;
      const sa = baseC * rs + baseS * rc;
      const tipSpeed = spokeSpan * (2.8 + this.nextRand() * 0.38);

      // Fiery orange-gold spark tip leading each radial smoke trail (ref-03-explosion-vfx.jpg)
      this.spawnRadialSmokePuff(
        true,
        x + ca * heroRadius * 0.92,
        y + sa * heroRadius * 0.92,
        ca * tipSpeed,
        sa * tipSpeed,
        2.9,
        8,
        4,
        0.012 + i * 0.004,
        0.34 + this.nextRand() * 0.07,
      );

      // 5 crisp dark-outlined bright cream/white-yellow smoke puffs shooting cleanly outward
      for (let b = 0; b < 5; b += 1) {
        const speedFrac = 0.88 - b * 0.13;
        const startDist = heroRadius * (0.86 - b * 0.05);
        // Taper: bold bright puffs near rim -> crisp smaller beads toward the fiery outer tip
        const beadSize = 6 + b * 1.75;
        this.spawnRadialSmokePuff(
          false,
          x + ca * startDist,
          y + sa * startDist,
          ca * tipSpeed * speedFrac,
          sa * tipSpeed * speedFrac - 4,
          3.3,
          beadSize,
          Math.max(4, beadSize * 0.72),
          0.018 + b * 0.01 + i * 0.003,
          0.34 + this.nextRand() * 0.08,
        );
      }
    }

    // 3 small crisp bright-red pixel-stepped shock rings scattered near blast edge (ref-03-explosion-vfx.jpg)
    for (let i = 0; i < 3; i += 1) {
      const a = spokeRot + 0.65 + i * 2.1 + (this.nextRand() - 0.5) * 0.35;
      const dist = heroRadius * (0.98 + this.nextRand() * 0.44);
      this.spawnPixelStarburst(
        "red-ring",
        x + Math.cos(a) * dist,
        y + Math.sin(a) * dist,
        Math.cos(a) * 28,
        Math.sin(a) * 28,
        5,
        11 + this.nextRand() * 4,
        0.24 + this.nextRand() * 0.08,
      );
    }

    // Fine bright fiery pixel sparks shooting past the smoke tips (2-3px embers, zero blocky square clutter)
    const emberCount = r >= 100 ? 14 : 11;
    for (let i = 0; i < emberCount; i += 1) {
      const a = (i / emberCount) * Math.PI * 2 + (this.nextRand() - 0.5) * 0.35;
      const spd = r * (2.2 + this.nextRand() * 1.8);
      const kind: PixelDebrisKind =
        i % 3 === 0 ? "spark-white" : i % 3 === 1 ? "spark-amber" : "ember-red";
      this.spawnPixelDebris(
        kind,
        x + Math.cos(a) * heroRadius * 0.72,
        y + Math.sin(a) * heroRadius * 0.72,
        Math.cos(a) * spd,
        Math.sin(a) * spd - 12,
        6 + this.nextRand() * 6,
        65 + this.nextRand() * 80,
        3.4,
        kind === "spark-white" ? 2 : 3,
        0.22 + this.nextRand() * 0.16,
      );
    }

    // Crisp starburst spark accent on the blast rim (1 sprite + zero-alloc starbursts)
    this.spawnWallSparks(x, y, 2, 0.92);
  }

  /**
   * Wall, pillar, or flipped-table bullet impact: directional stone/wood chips + hot sparks
   * (`#FFF4B8`, `#FF9C2A`, `#9A96A8`) + a small billowing pixel dust puff (`dust-0..1`)
   * bouncing back along the surface normal!
   */
  spawnWallImpact(
    x: number,
    y: number,
    normalX = 0,
    normalY = 1,
    scale = 1.0,
    surface: "stone" | "wood" = "stone",
  ): void {
    if (this.disposed || !Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const s = Number.isFinite(scale) ? Math.max(0.5, Math.min(1.8, scale)) : 1.0;
    const len = Math.hypot(normalX, normalY);
    const nx = len > 0.001 ? normalX / len : 0;
    const ny = len > 0.001 ? normalY / len : 1;
    const baseAngle = Math.atan2(ny, nx);

    // 1. Small billowing pixel dust puff rebounding off the wall normal
    this.spawnSprite(
      FRAMES_DUST,
      x + nx * 4,
      y + ny * 4,
      nx * (38 + this.nextRand() * 24),
      ny * (38 + this.nextRand() * 24) - 8,
      6.4,
      0.22 + this.nextRand() * 0.06,
      0,
      baseAngle + (this.nextRand() - 0.5) * 0.5,
      (this.nextRand() - 0.5) * 2.4,
      0.54 * s,
      0.96 * s,
      0.44,
      0.86,
      Z_DUST_VFX + 0.3,
    );

    // 2. Crisp directional impact spark flash sprite
    this.spawnSprite(
      FRAMES_SPARK,
      x + nx * 2,
      y + ny * 2,
      nx * 46,
      ny * 46,
      9.2,
      0.11,
      0,
      baseAngle,
      (this.nextRand() - 0.5) * 6,
      0.72 * s,
      0.28 * s,
      0.5,
      0.98,
      Z_COMBAT_VFX + 0.5,
    );

    // 3. Directional bouncing pixel stone/wood chips + hot ricochet sparks along normal cone
    const chipCount = s >= 1.1 ? 7 : 5;
    for (let i = 0; i < chipCount; i += 1) {
      const spread = (this.nextRand() - 0.5) * 1.95;
      const a = baseAngle + spread;
      const spd = (68 + this.nextRand() * 112) * s;
      let kind: PixelDebrisKind;
      if (i === 0) {
        kind = "spark-white";
      } else if (i === 1 || i === 2) {
        kind = "spark-amber";
      } else if (surface === "wood") {
        kind = "wood-chip";
      } else {
        kind = i % 2 === 0 ? "stone-chip" : "stone-dark";
      }
      const isChip = kind === "stone-chip" || kind === "stone-dark" || kind === "wood-chip";
      this.spawnPixelDebris(
        kind,
        x + nx * 2,
        y + ny * 2,
        Math.cos(a) * spd,
        Math.sin(a) * spd,
        4 + this.nextRand() * 4,
        isChip ? 62 + this.nextRand() * 56 : 38 + this.nextRand() * 42,
        isChip ? 4.4 : 6.2,
        isChip ? 3 : 2,
        (isChip ? 0.24 : 0.14) + this.nextRand() * 0.1,
      );
    }
  }

  /**
   * Ejected reload magazine (`mag-brass` / `mag-red` / `mag-blue`) that pops out,
   * spins, bounces once, and settles onto the dungeon floor.
   */
  spawnEjectedMag(kind: "brass" | "red" | "blue", x: number, y: number, facingX: number): void {
    if (this.disposed || !Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const slot = this.acquireMagSlot();
    if (!slot) {
      return;
    }
    const dir = facingX < 0 ? 1 : -1;
    slot.active = true;
    slot.frame = kind === "red" ? "mag-red" : kind === "blue" ? "mag-blue" : "mag-brass";
    slot.x = x + dir * 6;
    slot.y = y + 4;
    slot.vx = dir * (44 + this.nextRand() * 34);
    slot.vy = (this.nextRand() - 0.5) * 32;
    slot.zHeight = 10;
    slot.vz = 92 + this.nextRand() * 32;
    slot.rotation = this.nextRand() * Math.PI;
    slot.vRot = dir * (10 + this.nextRand() * 7);
    slot.bounced = false;
    slot.settled = false;
    slot.lifeSec = MAG_SETTLED_LIFE_SEC;
    slot.poolable.inPool = false;
    this.syncMagSlotVisual(slot);
  }

  /**
   * Crisp pixel wall-chip / hit / ricochet sparks (capped sprite actors + zero-alloc starbursts & flecks).
   */
  spawnWallSparks(x: number, y: number, count = 3, scale = 0.72): void {
    if (this.disposed || !Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const safeCount = Math.max(1, Math.min(8, Math.floor(count)));
    const spriteCap = Math.min(2, safeCount);
    for (let i = 0; i < safeCount; i += 1) {
      const a = this.nextRand() * Math.PI * 2;
      const speed = 65 + this.nextRand() * 125;
      if (i < spriteCap) {
        this.spawnSprite(
          FRAMES_SPARK,
          x,
          y,
          Math.cos(a) * speed,
          Math.sin(a) * speed,
          7.5,
          0.14 + this.nextRand() * 0.08,
          0,
          a,
          (this.nextRand() - 0.5) * 8,
          scale * (0.72 + this.nextRand() * 0.35),
          scale * 0.25,
          0.55,
          0.98,
          Z_COMBAT_VFX + 0.4,
        );
      } else {
        this.spawnPixelStarburst(
          "spark-star",
          x,
          y,
          Math.cos(a) * speed * 0.72,
          Math.sin(a) * speed * 0.72,
          Math.max(4, 7 * scale),
          2,
          0.13 + this.nextRand() * 0.06,
        );
      }
      if (i < 4) {
        this.spawnPixelDebris(
          i === 0 ? "spark-white" : "spark-amber",
          x,
          y,
          Math.cos(a) * (speed * 1.15),
          Math.sin(a) * (speed * 1.15),
          3,
          36 + this.nextRand() * 34,
          6.8,
          2,
          0.14 + this.nextRand() * 0.08,
        );
      }
    }
  }

  /**
   * Curved grey pixel dodge-roll dust arc (`dust-0..1`, ref-01).
   */
  spawnDodgeDust(x: number, y: number, dirX: number, dirY: number): void {
    if (this.disposed || !Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const mag = Math.hypot(dirX, dirY);
    const nx = mag > 0.01 ? dirX / mag : 1;
    const ny = mag > 0.01 ? dirY / mag : 0;
    const angle = Math.atan2(ny, nx);

    // Primary curved dust smear puff trailing right behind boots
    this.spawnSprite(
      FRAMES_DUST,
      x - nx * 10,
      y - ny * 10,
      -nx * 46,
      -ny * 46,
      5.5,
      0.28,
      0,
      angle,
      0,
      0.92,
      1.24,
      0.48,
      0.9,
      Z_DUST_VFX,
    );

    // Secondary staggered trailing cloud
    this.spawnSprite(
      FRAMES_DUST,
      x - nx * 16,
      y - ny * 16 + 2,
      -nx * 24,
      -ny * 24,
      4.8,
      0.24,
      0.04,
      angle + 0.2,
      (this.nextRand() - 0.5) * 1.4,
      0.62,
      0.92,
      0.45,
      0.72,
      Z_DUST_VFX,
    );
  }

  /**
   * Generic grey pixel dust burst for roll landing, table flip/slide, or pit dust.
   */
  spawnDustBurst(x: number, y: number, count = 3, scale = 0.78): void {
    if (this.disposed || !Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const safeCount = Math.max(1, Math.min(3, Math.floor(count)));
    for (let i = 0; i < safeCount; i += 1) {
      const a = (i / safeCount) * Math.PI * 2 + this.nextRand() * 0.7;
      const speed = 38 + this.nextRand() * 56;
      this.spawnSprite(
        FRAMES_DUST,
        x + Math.cos(a) * 4,
        y + Math.sin(a) * 4,
        Math.cos(a) * speed,
        Math.sin(a) * speed,
        5.8,
        0.24 + this.nextRand() * 0.08,
        0,
        a,
        (this.nextRand() - 0.5) * 2.2,
        scale * 0.75,
        scale * 1.15,
        0.45,
        0.82,
        Z_DUST_VFX,
      );
    }
  }

  /**
   * Pixel smoke puff burst for deaths, burn extinguish steam, or gun blasts
   * (compact sprite accent + zero-alloc dark-rimmed radial pixel puffs).
   */
  spawnSmokeBurst(x: number, y: number, count = 4, scale = 0.72): void {
    if (this.disposed || !Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const safeCount = Math.max(1, Math.min(8, Math.floor(count)));
    const spriteCap = Math.min(2, safeCount);
    for (let i = 0; i < safeCount; i += 1) {
      const a = (i / safeCount) * Math.PI * 2 + this.nextRand() * 0.6;
      const speed = 42 + this.nextRand() * 72;
      if (i < spriteCap) {
        this.spawnSprite(
          FRAMES_SMOKE,
          x,
          y,
          Math.cos(a) * speed,
          Math.sin(a) * speed - 10,
          4.4,
          0.26 + this.nextRand() * 0.08,
          0,
          this.nextRand() * Math.PI * 2,
          (this.nextRand() - 0.5) * 2.4,
          scale * 0.52,
          scale * 0.82,
          0.48,
          0.82,
          Z_COMBAT_VFX,
        );
      } else {
        this.spawnRadialSmokePuff(
          false,
          x,
          y,
          Math.cos(a) * speed,
          Math.sin(a) * speed - 10,
          4.0,
          Math.max(6, 10 * scale),
          Math.max(4, 6 * scale),
          0,
          0.28 + this.nextRand() * 0.1,
        );
      }
    }
  }

  /**
   * Melee-deflect crescent slash (`slash-0` cyan for Blasphemy, `slash-1` gold for Casey/deflect).
   */
  spawnMeleeSlash(gunId: GunId, x: number, y: number, aimAngle: number, deflected: boolean): void {
    if (this.disposed || !Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const angle = Number.isFinite(aimAngle) ? aimAngle : 0;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const isCasey = gunId === "casey";
    const frames = isCasey || deflected ? FRAMES_SLASH_GOLD : FRAMES_SLASH_CYAN;

    this.spawnSprite(
      frames,
      x + c * 22,
      y + s * 22,
      c * 85,
      s * 85,
      9,
      0.17,
      0,
      angle,
      0,
      isCasey ? 1.5 : 1.32,
      isCasey ? 1.95 : 1.7,
      0.42,
      0.98,
      Z_SLASH_VFX,
    );

    this.spawnMuzzleLight(x + c * 20, y + s * 20, 30, isCasey ? "warm" : "cyan", 0.07, false);
    if (deflected) {
      this.spawnWallSparks(x + c * 26, y + s * 26, 5, 0.95);
    }
  }

  /**
   * Pixel Goop splash droplets on barrel shatter / electric conduction.
   */
  spawnGoopSplash(kind: "water" | "poison" | "oil" | "electric", x: number, y: number): void {
    if (this.disposed || !Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const frames =
      kind === "water"
        ? FRAMES_GOOP_WATER
        : kind === "poison"
          ? FRAMES_GOOP_POISON
          : kind === "oil"
            ? FRAMES_GOOP_OIL
            : FRAMES_GOOP_ELECTRIC;
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * Math.PI * 2 + this.nextRand() * 0.7;
      const speed = 46 + this.nextRand() * 68;
      this.spawnSprite(
        frames,
        x,
        y,
        Math.cos(a) * speed,
        Math.sin(a) * speed,
        6,
        0.24 + this.nextRand() * 0.08,
        0,
        a,
        (this.nextRand() - 0.5) * 3,
        0.44,
        0.18,
        0.5,
        0.9,
        Z_COMBAT_VFX - 0.2,
      );
    }
    if (kind === "electric") {
      this.spawnWallSparks(x, y, 4, 0.85);
      this.spawnMuzzleLight(x, y, 36, "electric", 0.09, false);
    }
  }

  /**
   * Compact, natural single-glow muzzle-flash / explosion / beam floor light pulse (`V6`).
   * Strictly capped at `<= 38px` for gunfire (`alpha <= 0.16`) and `<= 72px` for explosions
   * (`alpha <= 0.22`) — zero banded concentric orange target rings!
   */
  spawnMuzzleLight(
    x: number,
    y: number,
    radius = 30,
    palette: MuzzleLightPalette = "warm",
    durationSec = 0.075,
    isBlast = false,
  ): void {
    if (this.disposed || !Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const slot = this.muzzleLights[this.muzzleLightCursor];
    this.muzzleLightCursor = (this.muzzleLightCursor + 1) % MAX_MUZZLE_LIGHTS;
    if (!slot) {
      return;
    }
    const maxR = isBlast ? MUZZLE_LIGHT_MAX_RADIUS_BLAST : MUZZLE_LIGHT_MAX_RADIUS_GUN;
    const minR = isBlast ? 36 : 16;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.radius = Number.isFinite(radius) ? Math.max(minR, Math.min(maxR, radius)) : minR;
    slot.durationSec = Math.max(0.04, durationSec);
    slot.remainingSec = slot.durationSec;
    slot.palette = palette;
    slot.isBlast = isBlast;
  }

  step(dtSec: number, sim: GungeonSimulation | null): void {
    if (this.disposed) {
      return;
    }
    const dt = Number.isFinite(dtSec) ? Math.min(Math.max(dtSec, 0), 0.05) : 0;

    // 1. Step pooled pixel VFX sprites
    for (const slot of this.spriteSlots) {
      if (!slot.active) {
        continue;
      }
      if (slot.delaySec > 0) {
        slot.delaySec = Math.max(0, slot.delaySec - dt);
        continue;
      }
      slot.ageSec += dt;
      if (slot.ageSec >= slot.durationSec) {
        this.parkSpriteSlot(slot);
        continue;
      }

      if (dt > 0) {
        const damp = Math.exp(-slot.drag * dt);
        slot.vx *= damp;
        slot.vy *= damp;
        slot.x += slot.vx * dt;
        slot.y += slot.vy * dt;
        slot.rotation += slot.vRot * dt;
      }

      this.syncSpriteSlotVisual(slot);
    }

    // 2. Step ejected reload magazines
    for (const slot of this.magSlots) {
      if (!slot.active) {
        continue;
      }
      slot.lifeSec -= dt;
      if (slot.lifeSec <= 0) {
        this.parkMagSlot(slot);
        continue;
      }
      if (!slot.settled && dt > 0) {
        slot.x += slot.vx * dt;
        slot.y += slot.vy * dt;
        slot.vz -= MAG_GRAVITY * dt;
        slot.zHeight += slot.vz * dt;
        slot.rotation += slot.vRot * dt;
        if (slot.zHeight <= 0) {
          slot.zHeight = 0;
          if (!slot.bounced) {
            slot.bounced = true;
            slot.vz = 42;
            slot.vx *= 0.42;
            slot.vy *= 0.42;
            slot.vRot *= 0.45;
          } else {
            slot.settled = true;
            slot.vx = 0;
            slot.vy = 0;
            slot.vz = 0;
            slot.vRot = 0;
          }
        }
      }
      this.syncMagSlotVisual(slot);
    }

    // 3. Step crimson shockwaves, muzzle floor lights, cooling scorch glows, pixel debris, and arcing casings
    for (const sw of this.shockwaves) {
      if (!sw.active) {
        continue;
      }
      sw.ageSec += dt;
      if (sw.ageSec >= SHOCKWAVE_DURATION_SEC) {
        sw.active = false;
      }
    }
    for (const light of this.muzzleLights) {
      if (!light.active) {
        continue;
      }
      light.remainingSec -= dt;
      if (light.remainingSec <= 0) {
        light.active = false;
      }
    }
    for (const scorch of this.scorchGlows) {
      if (!scorch.active) {
        continue;
      }
      scorch.ageSec += dt;
      if (scorch.ageSec >= SCORCH_GLOW_DURATION_SEC) {
        scorch.active = false;
      }
    }
    for (const puff of this.radialSmokePuffs) {
      if (!puff.active) {
        continue;
      }
      if (puff.delaySec > 0) {
        puff.delaySec = Math.max(0, puff.delaySec - dt);
        continue;
      }
      puff.ageSec += dt;
      if (puff.ageSec >= puff.durationSec) {
        puff.active = false;
        continue;
      }
      if (dt > 0) {
        const damp = Math.exp(-puff.drag * dt);
        puff.vx *= damp;
        puff.vy *= damp;
        puff.x += puff.vx * dt;
        puff.y += puff.vy * dt;
      }
    }
    for (const star of this.pixelStarbursts) {
      if (!star.active) {
        continue;
      }
      star.ageSec += dt;
      if (star.ageSec >= star.durationSec) {
        star.active = false;
        continue;
      }
      if (dt > 0) {
        const damp = Math.exp(-5.0 * dt);
        star.vx *= damp;
        star.vy *= damp;
        star.x += star.vx * dt;
        star.y += star.vy * dt;
      }
    }
    for (const d of this.debrisSlots) {
      if (!d.active) {
        continue;
      }
      d.ageSec += dt;
      if (d.ageSec >= d.durationSec) {
        d.active = false;
        continue;
      }
      if (dt > 0) {
        const damp = Math.exp(-d.drag * dt);
        d.vx *= damp;
        d.vy *= damp;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.vz -= DEBRIS_GRAVITY * dt;
        d.zHeight += d.vz * dt;
        if (d.zHeight <= 0) {
          d.zHeight = 0;
          if (!d.bounced) {
            d.bounced = true;
            d.vz = Math.abs(d.vz) * 0.42;
            d.vx *= 0.55;
            d.vy *= 0.55;
          } else {
            d.vz = 0;
            d.vx *= 0.72;
            d.vy *= 0.72;
          }
        }
      }
    }
    for (const c of this.vfxCasings) {
      if (!c.active) {
        continue;
      }
      c.lifeSec -= dt;
      if (c.lifeSec <= 0) {
        c.active = false;
        continue;
      }
      if (dt > 0 && c.bounces < 2) {
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.vz -= CASING_GRAVITY * dt;
        c.zHeight += c.vz * dt;
        c.spinPhase += c.vSpin * dt;
        if (c.zHeight <= 0) {
          c.zHeight = 0;
          c.bounces += 1;
          if (c.bounces === 1) {
            c.vz = 42;
            c.vx *= 0.48;
            c.vy *= 0.48;
            c.vSpin *= 0.55;
          } else {
            c.vz = 0;
            c.vx = 0;
            c.vy = 0;
            c.vSpin = 0;
          }
        }
      }
    }

    // 4. Sync pixel Goop tile sprites to active hazards
    this.syncGoopTiles(sim);
  }

  /**
   * Draws floor-pass dynamic accents: transient muzzle-flash floor light bounce pools (`V6`),
   * cooling explosion hot-ember craters, arcing pixel shell casings, and crisp pixel accents
   * on active Goop puddles.
   */
  drawFloorOverlay(
    ctx: ExcaliburGraphicsContext,
    floorPoints: VecPool,
    sim: GungeonSimulation,
  ): void {
    // 1. Compact single soft warm/elemental floor glow (<= 38px gunfire @ 0.16, <= 72px blast @ 0.22; ZERO concentric target rings!)
    for (const light of this.muzzleLights) {
      if (!light.active) {
        continue;
      }
      const frac = clampUnit(light.remainingSec / light.durationSec, 0);
      const stepIdx = Math.max(0, Math.min(FADE_STEPS, Math.round(frac * FADE_STEPS)));
      const ramp = light.isBlast
        ? MUZZLE_LIGHT_BLAST[light.palette]
        : MUZZLE_LIGHT_SOFT[light.palette];
      const glowColor = ramp[stepIdx];
      const r = light.radius * (0.82 + frac * 0.18);
      if (glowColor) {
        ctx.drawCircle(floorPoints.next(light.x, light.y), r, glowColor);
      }
    }

    // 2. Tight cooling hot-ember pixel crater glint from fresh explosions (no concentric orange spill circles)
    for (const scorch of this.scorchGlows) {
      if (!scorch.active) {
        continue;
      }
      const inv = 1 - clampUnit(scorch.ageSec / SCORCH_GLOW_DURATION_SEC, 1);
      const stepIdx = Math.max(0, Math.min(FADE_STEPS, Math.round(inv * FADE_STEPS)));
      const ember = SCORCH_EMBER_COLORS[stepIdx];
      const core = SCORCH_CORE_COLORS[stepIdx];
      const r = Math.min(22, Math.round(scorch.radius * (0.62 + inv * 0.38)));
      const sx = Math.round(scorch.x);
      const sy = Math.round(scorch.y);
      if (ember) {
        ctx.drawRectangle(
          floorPoints.next(sx - r, sy - Math.round(r * 0.4)),
          r * 2,
          Math.max(4, Math.round(r * 0.8)),
          ember,
        );
        ctx.drawRectangle(
          floorPoints.next(sx - Math.round(r * 0.4), sy - r),
          Math.max(4, Math.round(r * 0.8)),
          r * 2,
          ember,
        );
      }
      if (core && inv > 0.32) {
        const cr = Math.max(3, Math.round(r * 0.42));
        ctx.drawRectangle(floorPoints.next(sx - cr, sy - cr), cr * 2, cr * 2, core);
      }
    }

    // 3. Arcing & bouncing pixel shell casings with specular pixel glint
    for (const c of this.vfxCasings) {
      if (!c.active) {
        continue;
      }
      const cx = Math.round(c.x);
      const cy = Math.round(c.y - c.zHeight);
      const horiz = Math.abs(Math.cos(c.spinPhase)) >= 0.45;
      const w = horiz ? 6 : 4;
      const h = horiz ? 4 : 6;
      const fill =
        c.kind === "red"
          ? COLOR_CASING_RED
          : c.kind === "blue"
            ? COLOR_CASING_BLUE
            : COLOR_CASING_BRASS;
      if (c.zHeight > 1.5) {
        ctx.drawRectangle(floorPoints.next(cx - 2, Math.round(c.y)), 4, 2, COLOR_DEBRIS_SHADOW);
      }
      ctx.drawRectangle(floorPoints.next(cx - 1, cy - 1), w + 2, h + 2, COLOR_CASING_OUTLINE);
      ctx.drawRectangle(floorPoints.next(cx, cy), w, h, fill);
      if (c.bounces < 2 && Math.sin(c.spinPhase * 2) > 0.55) {
        ctx.drawRectangle(floorPoints.next(cx, cy), 2, 2, COLOR_CASING_GLINT);
      }
    }

    // 2. Crisp pixel accents over active Goop tiles
    const t = sim.runTimeSec;
    for (const hazard of sim.hazards) {
      if (!hazard.alive) {
        continue;
      }
      const r = hazard.radius;
      if (hazard.kind === "fire") {
        if (hazard.timerSec < FIRE_IGNITE_DELAY_SEC) {
          const prog = clampUnit(hazard.timerSec / FIRE_IGNITE_DELAY_SEC);
          const ringR = r * (0.45 + 0.55 * prog);
          this.drawPixelRing(
            ctx,
            floorPoints,
            hazard.x,
            hazard.y,
            ringR,
            COLOR_FIRE_IGNITE_RING,
            3,
          );
          continue;
        }
        // Flickering pixel flame tips & rising embers
        for (let i = 0; i < 3; i += 1) {
          const phase = hazard.id * 1.7 + i * 2.1;
          const ox = Math.cos(phase) * r * 0.48;
          const oy = Math.sin(phase) * r * 0.36;
          const sway = Math.sin(t * 17 + phase) * 3.2;
          const h = 7 + (i % 2) * 3 + Math.sin(t * 14 + phase) * 2;
          ctx.drawRectangle(
            floorPoints.next(hazard.x + ox + sway - 2, hazard.y + oy - h),
            4,
            h,
            COLOR_FIRE_FLAME_TIP,
          );
        }
        const emberT = (t * 1.4 + hazard.id * 0.31) % 1;
        ctx.drawRectangle(
          floorPoints.next(
            hazard.x + Math.sin(emberT * 7 + hazard.id) * r * 0.4,
            hazard.y - 4 - emberT * 22,
          ),
          2.5,
          2.5,
          COLOR_FIRE_EMBER,
        );
      } else if (hazard.kind === "water") {
        const seg = Math.max(5, r * 0.22);
        const phase = t * 3.4 + hazard.id;
        const wx = hazard.x + Math.sin(phase) * 3;
        const wy = hazard.y - r * 0.14;
        ctx.drawLine(
          floorPoints.next(wx - seg, wy),
          floorPoints.next(wx + seg, wy),
          COLOR_WATER_GLINT,
          2.0,
        );
      } else if (hazard.kind === "poison") {
        for (let i = 0; i < 2; i += 1) {
          const bPhase = (t * 1.8 + hazard.id * 0.41 + i * 0.48) % 1;
          const bx = hazard.x + (i === 0 ? -0.32 : 0.3) * r;
          const by = hazard.y + (i === 0 ? 0.14 : -0.16) * r - bPhase * 6;
          const bSize = 3 + Math.sin(bPhase * Math.PI) * 3;
          ctx.drawRectangle(
            floorPoints.next(bx - bSize * 0.5 - 1, by - bSize * 0.5 - 1),
            bSize + 2,
            bSize + 2,
            COLOR_POISON_BUBBLE_RIM,
          );
          ctx.drawRectangle(
            floorPoints.next(bx - bSize * 0.5, by - bSize * 0.5),
            bSize,
            bSize,
            COLOR_POISON_BUBBLE,
          );
        }
      } else if (hazard.kind === "oil") {
        const sheenX = hazard.x - r * 0.22 + Math.sin(t * 2.2 + hazard.id) * 2;
        const sheenY = hazard.y - r * 0.12;
        ctx.drawRectangle(
          floorPoints.next(sheenX, sheenY),
          Math.max(6, r * 0.28),
          3,
          COLOR_OIL_SHEEN,
        );
      } else if (hazard.kind === "electric-water") {
        // Crackling jagged pixel lightning zig-zags across electrified water
        const step = Math.floor(t * 18 + hazard.id * 3);
        const angle = (step * 1.17) % (Math.PI * 2);
        const ca = Math.cos(angle);
        const sa = Math.sin(angle);
        const px = -sa;
        const py = ca;
        const span = r * 0.72;
        const x0 = hazard.x - ca * span;
        const y0 = hazard.y - sa * span * 0.78;
        const x1 = hazard.x - ca * (span * 0.25) + px * 7;
        const y1 = hazard.y - sa * (span * 0.25) * 0.78 + py * 6;
        const x2 = hazard.x + ca * (span * 0.25) - px * 7;
        const y2 = hazard.y + sa * (span * 0.25) * 0.78 - py * 6;
        const x3 = hazard.x + ca * span;
        const y3 = hazard.y + sa * span * 0.78;

        ctx.drawLine(floorPoints.next(x0, y0), floorPoints.next(x1, y1), COLOR_ELEC_OUTER, 4.0);
        ctx.drawLine(floorPoints.next(x1, y1), floorPoints.next(x2, y2), COLOR_ELEC_OUTER, 4.0);
        ctx.drawLine(floorPoints.next(x2, y2), floorPoints.next(x3, y3), COLOR_ELEC_OUTER, 4.0);
        ctx.drawLine(floorPoints.next(x0, y0), floorPoints.next(x1, y1), COLOR_ELEC_CORE, 1.8);
        ctx.drawLine(floorPoints.next(x1, y1), floorPoints.next(x2, y2), COLOR_ELEC_CORE, 1.8);
        ctx.drawLine(floorPoints.next(x2, y2), floorPoints.next(x3, y3), COLOR_ELEC_CORE, 1.8);
      }
    }
  }

  /**
   * Draws tapered dark-outlined billowing radial pixel smoke jet streaks + fiery spark tips,
   * crimson+gold shockwave rings, small red puff-rings & starbursts, and crisp pixel-snapped
   * ricochet sparks, explosion embers, and stone/wood chips (`ref-03`).
   * Runs at `z = 35` so compiled scalloped `fireball-0..3` hero sprites (`z = 35.4`) blaze cleanly on top!
   */
  drawAboveOverlay(ctx: ExcaliburGraphicsContext, points: VecPool): void {
    // 1. Tapered dark-outlined billowing radial smoke jet streaks & fiery spark tips (under scalloped fireball hero)
    for (const puff of this.radialSmokePuffs) {
      if (!puff.active || puff.delaySec > 0) {
        continue;
      }
      const frac = clampUnit(puff.ageSec / puff.durationSec, 1);
      const fade = frac < 0.58 ? 1 : clampUnit(1 - (frac - 0.58) / 0.42, 0);
      const stepIdx = Math.max(0, Math.min(FADE_STEPS, Math.round(fade * FADE_STEPS)));
      const sz = Math.max(4, Math.round(puff.sizeStart + (puff.sizeEnd - puff.sizeStart) * frac));
      const half = sz >> 1;
      const px = Math.round(puff.x);
      const py = Math.round(puff.y);

      if (puff.isHotTip) {
        const tipOuter = RADIAL_SMOKE_TIP_OUTER[stepIdx];
        const tipCore = RADIAL_SMOKE_TIP_CORE[stepIdx];
        const tipSpark = RADIAL_SMOKE_TIP_SPARK[stepIdx];
        if (tipOuter) {
          ctx.drawRectangle(points.next(px - half - 1, py - half), sz + 2, sz, tipOuter);
          ctx.drawRectangle(points.next(px - half, py - half - 1), sz, sz + 2, tipOuter);
        }
        if (tipCore) {
          const coreSz = Math.max(2, sz - 2);
          const ch = coreSz >> 1;
          ctx.drawRectangle(points.next(px - ch, py - ch), coreSz, coreSz, tipCore);
        }
        if (tipSpark && frac < 0.72) {
          ctx.drawRectangle(points.next(px - 1, py - 1), 2, 2, tipSpark);
        }
        continue;
      }

      const rim = RADIAL_SMOKE_RIM[stepIdx];
      const shade = RADIAL_SMOKE_SHADE[stepIdx];
      const body = RADIAL_SMOKE_BODY[stepIdx];
      const hi = RADIAL_SMOKE_HI[stepIdx];
      const outerW = sz + 2;
      const outerHalf = outerW >> 1;
      const inset = Math.max(1, Math.round(sz * 0.22));
      if (rim) {
        // Rounded stepped pixel-art dark outline for billowing cloud puff
        ctx.drawRectangle(
          points.next(px - outerHalf, py - (half - inset)),
          outerW,
          Math.max(2, sz - inset * 2),
          rim,
        );
        ctx.drawRectangle(
          points.next(px - (half - inset), py - outerHalf),
          Math.max(2, sz - inset * 2),
          outerW,
          rim,
        );
        ctx.drawRectangle(points.next(px - half, py - half), sz, sz, rim);
      }
      if (shade && sz >= 6) {
        const innerSz = sz - 2;
        const ih = innerSz >> 1;
        ctx.drawRectangle(points.next(px - ih, py - ih), innerSz, innerSz, shade);
      }
      if (body) {
        const bodySz = Math.max(2, sz - 3);
        const bh = bodySz >> 1;
        ctx.drawRectangle(points.next(px - bh, py - bh), bodySz, bodySz, body);
      }
      if (hi && sz >= 6) {
        const hiSz = Math.max(2, Math.round(sz * 0.36));
        ctx.drawRectangle(points.next(px - half + 2, py - half + 2), hiSz, hiSz, hi);
      }
    }

    // 2. Crisp fiery pixel blast streaks along 7 radial spokes + brief white-hot flash cross (ZERO smooth vector rings!)
    for (const sw of this.shockwaves) {
      if (!sw.active) {
        continue;
      }
      const t = clampUnit(sw.ageSec / SHOCKWAVE_DURATION_SEC, 1);
      const invT = 1 - t;
      const stepIdx = Math.max(0, Math.min(FADE_STEPS, Math.round(invT * FADE_STEPS)));
      const streakOrange = BLAST_STREAK_ORANGE_COLORS[stepIdx];
      const streakGold = BLAST_STREAK_GOLD_COLORS[stepIdx];
      const rc = Math.cos(sw.spokeRot);
      const rs = Math.sin(sw.spokeRot);
      const innerR = sw.maxRadius * (0.38 + t * 0.35);
      const outerR = sw.maxRadius * (0.64 + t * 0.56);
      for (let i = 0; i < SMOKE_TRAIL_COS.length; i += 1) {
        const bc = SMOKE_TRAIL_COS[i] ?? 1;
        const bs = SMOKE_TRAIL_SIN[i] ?? 0;
        const ca = bc * rc - bs * rs;
        const sa = bc * rs + bs * rc;
        if (streakOrange) {
          const ox = Math.round(sw.x + ca * outerR);
          const oy = Math.round(sw.y + sa * outerR);
          ctx.drawRectangle(points.next(ox - 2, oy - 2), 4, 4, streakOrange);
        }
        if (streakGold && t < 0.72) {
          const gx = Math.round(sw.x + ca * ((innerR + outerR) * 0.52));
          const gy = Math.round(sw.y + sa * ((innerR + outerR) * 0.52));
          ctx.drawRectangle(points.next(gx - 2, gy - 2), 4, 4, streakGold);
        }
      }
      if (sw.ageSec <= 0.062) {
        const flashFrac = 1 - clampUnit(sw.ageSec / 0.062, 1);
        const wStep = Math.max(0, Math.min(FADE_STEPS, Math.round(flashFrac * FADE_STEPS)));
        const white = SHOCKWAVE_WHITE_COLORS[wStep];
        if (white) {
          const rCore = Math.round(sw.maxRadius * (0.34 + (1 - flashFrac) * 0.24));
          const sx = Math.round(sw.x);
          const sy = Math.round(sw.y);
          // Crisp brief pixel flash cross
          ctx.drawRectangle(points.next(sx - rCore, sy - 2), rCore * 2, 4, white);
          ctx.drawRectangle(points.next(sx - 2, sy - rCore), 4, rCore * 2, white);
        }
      }
    }

    // 3. Crisp small red pixel-stepped shock rings & graphic pixel spark starbursts
    for (const star of this.pixelStarbursts) {
      if (!star.active) {
        continue;
      }
      const frac = clampUnit(star.ageSec / star.durationSec, 1);
      const inv = 1 - frac;
      const stepIdx = Math.max(0, Math.min(FADE_STEPS, Math.round(inv * FADE_STEPS)));
      const r = star.radiusStart + (star.radiusEnd - star.radiusStart) * frac;
      if (star.kind === "red-ring") {
        const red = STARBURST_RED_RING[stepIdx];
        if (red) {
          this.drawPixelRing(ctx, points, star.x, star.y, r, red, 2);
        }
      } else {
        const gold = STARBURST_GOLD[stepIdx];
        const white = STARBURST_WHITE[stepIdx];
        const sx = Math.round(star.x);
        const sy = Math.round(star.y);
        const arm = Math.max(2, Math.round(r));
        if (gold) {
          ctx.drawRectangle(points.next(sx - arm, sy - 1), arm * 2, 2, gold);
          ctx.drawRectangle(points.next(sx - 1, sy - arm), 2, arm * 2, gold);
        }
        if (white) {
          ctx.drawRectangle(points.next(sx - 2, sy - 2), 4, 4, white);
        }
      }
    }

    // 5. Crisp pixel sparks, explosion embers & bouncing stone/wood chips
    for (const d of this.debrisSlots) {
      if (!d.active) {
        continue;
      }
      const frac = clampUnit(d.ageSec / d.durationSec, 1);
      const inv = frac < 0.55 ? 1 : clampUnit(1 - (frac - 0.55) / 0.45, 0);
      const stepIdx = Math.max(0, Math.min(FADE_STEPS, Math.round(inv * FADE_STEPS)));
      const color = DEBRIS_COLORS[d.kind][stepIdx];
      if (!color) {
        continue;
      }
      const dx = Math.round(d.x);
      const dy = Math.round(d.y - d.zHeight);
      const sz = d.size;
      if (
        d.zHeight > 2 &&
        (d.kind === "stone-chip" || d.kind === "stone-dark" || d.kind === "wood-chip")
      ) {
        ctx.drawRectangle(points.next(dx - 1, Math.round(d.y)), sz, 2, COLOR_DEBRIS_SHADOW);
      }
      ctx.drawRectangle(points.next(dx - (sz >> 1), dy - (sz >> 1)), sz, sz, color);
    }
  }

  clear(): void {
    for (const slot of this.spriteSlots) {
      if (slot.active || slot.visible) {
        this.parkSpriteSlot(slot);
      }
    }
    for (let i = 0; i < this.activeGoopCount; i += 1) {
      const slot = this.goopSlots[i];
      if (slot) {
        this.parkGoopSlot(slot);
      }
    }
    this.activeGoopCount = 0;
    for (const slot of this.magSlots) {
      if (slot.active || slot.visible) {
        this.parkMagSlot(slot);
      }
    }
    this.magCursor = 0;
    for (const sw of this.shockwaves) {
      sw.active = false;
      sw.ageSec = 0;
    }
    this.shockwaveCursor = 0;
    for (const light of this.muzzleLights) {
      light.active = false;
      light.remainingSec = 0;
    }
    this.muzzleLightCursor = 0;
    for (const d of this.debrisSlots) {
      d.active = false;
      d.ageSec = 0;
    }
    this.debrisCursor = 0;
    for (const c of this.vfxCasings) {
      c.active = false;
      c.lifeSec = 0;
    }
    this.vfxCasingCursor = 0;
    for (const s of this.scorchGlows) {
      s.active = false;
      s.ageSec = 0;
    }
    this.scorchGlowCursor = 0;
    for (const p of this.radialSmokePuffs) {
      p.active = false;
      p.ageSec = 0;
      p.delaySec = 0;
    }
    this.radialSmokeCursor = 0;
    for (const st of this.pixelStarbursts) {
      st.active = false;
      st.ageSec = 0;
    }
    this.starburstCursor = 0;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.clear();

    this.ownedSheetUnsub?.();
    this.ownedSheet?.dispose();
    this.fallbackCache.clear();

    const ownedActors: Actor[] = [];
    for (const slot of this.spriteSlots) {
      ownedActors.push(slot.actor);
    }
    for (const slot of this.goopSlots) {
      ownedActors.push(slot.actor);
    }
    for (const slot of this.magSlots) {
      ownedActors.push(slot.actor);
    }
    detachNonLabelGraphics(ownedActors);
    for (const actor of ownedActors) {
      if (!actor.isKilled) {
        this.scene.remove(actor);
      }
    }
  }

  private resolveGraphic(frame: InternalVfxFrameName): Graphic {
    if (frame !== "whitehot-core") {
      if (this.atlas?.tryGetVfxSprite) {
        const exact = this.atlas.tryGetVfxSprite(frame);
        if (exact) {
          return exact;
        }
      } else if (this.atlas) {
        const fromAtlas = this.atlas.getVfxSprite?.(frame) ?? this.atlas.getVfxGraphic?.(frame);
        if (fromAtlas) {
          return fromAtlas;
        }
      }
      const fromOwned = this.ownedSheet?.getFrameSpriteByName(frame) ?? null;
      if (fromOwned) {
        return fromOwned;
      }
    }
    let fallback = this.fallbackCache.get(frame);
    if (!fallback) {
      fallback = createFallbackVfxCanvas(frame);
      this.fallbackCache.set(frame, fallback);
    }
    return fallback;
  }

  private spawnRadialSmokePuff(
    isHotTip: boolean,
    x: number,
    y: number,
    vx: number,
    vy: number,
    drag: number,
    sizeStart: number,
    sizeEnd: number,
    delaySec: number,
    durationSec: number,
  ): void {
    const slot = this.radialSmokePuffs[this.radialSmokeCursor];
    this.radialSmokeCursor = (this.radialSmokeCursor + 1) % MAX_RADIAL_SMOKE;
    if (!slot) {
      return;
    }
    slot.active = true;
    slot.isHotTip = isHotTip;
    slot.x = x;
    slot.y = y;
    slot.vx = vx;
    slot.vy = vy;
    slot.drag = drag;
    slot.sizeStart = sizeStart;
    slot.sizeEnd = sizeEnd;
    slot.delaySec = Math.max(0, delaySec);
    slot.ageSec = 0;
    slot.durationSec = Math.max(0.08, durationSec);
  }

  private spawnPixelStarburst(
    kind: "spark-star" | "red-ring",
    x: number,
    y: number,
    vx: number,
    vy: number,
    radiusStart: number,
    radiusEnd: number,
    durationSec: number,
  ): void {
    const slot = this.pixelStarbursts[this.starburstCursor];
    this.starburstCursor = (this.starburstCursor + 1) % MAX_PIXEL_STARBURSTS;
    if (!slot) {
      return;
    }
    slot.active = true;
    slot.kind = kind;
    slot.x = x;
    slot.y = y;
    slot.vx = vx;
    slot.vy = vy;
    slot.radiusStart = radiusStart;
    slot.radiusEnd = radiusEnd;
    slot.ageSec = 0;
    slot.durationSec = Math.max(0.06, durationSec);
  }

  private spawnPixelDebris(
    kind: PixelDebrisKind,
    x: number,
    y: number,
    vx: number,
    vy: number,
    zHeight: number,
    vz: number,
    drag: number,
    size: number,
    durationSec: number,
  ): void {
    const slot = this.debrisSlots[this.debrisCursor];
    this.debrisCursor = (this.debrisCursor + 1) % MAX_PIXEL_DEBRIS;
    if (!slot) {
      return;
    }
    slot.active = true;
    slot.kind = kind;
    slot.x = x;
    slot.y = y;
    slot.vx = vx;
    slot.vy = vy;
    slot.zHeight = zHeight;
    slot.vz = vz;
    slot.drag = drag;
    slot.size = size;
    slot.ageSec = 0;
    slot.durationSec = Math.max(0.05, durationSec);
    slot.bounced = false;
  }

  private growSpritePool(minLength: number): void {
    if (minLength <= this.spriteSlots.length || this.spriteSlots.length >= SPRITE_POOL_MAX) {
      return;
    }
    const targetLen = Math.min(
      SPRITE_POOL_MAX,
      Math.max(minLength, this.spriteSlots.length + SPRITE_POOL_CHUNK),
    );
    for (let i = this.spriteSlots.length; i < targetLen; i += 1) {
      const actor = new Actor({
        name: `gungeon-vfx-sprite-${String(i)}`,
        pos: vec(PARK_X, PARK_Y),
        z: Z_COMBAT_VFX,
        collisionType: CollisionType.PreventCollision,
      });
      stripUnusedActorComponents(actor);
      const slot: SpriteVfxSlot = {
        actor,
        poolable: new PoolableComponent(() => {
          this.parkSpriteSlot(slot);
        }),
        active: false,
        spawnSeq: 0,
        frames: FRAMES_SPARK,
        lastFrame: "",
        delaySec: 0,
        ageSec: 0,
        durationSec: 0.25,
        x: PARK_X,
        y: PARK_Y,
        vx: 0,
        vy: 0,
        drag: 4,
        rotation: 0,
        vRot: 0,
        scaleStart: 1,
        scaleEnd: 1,
        fadeStartFrac: 0.6,
        baseOpacity: 1,
        z: Z_COMBAT_VFX,
        visible: false,
        lastPosX: PARK_X,
        lastPosY: PARK_Y,
        lastScale: 1,
        lastRot: 0,
        lastOpacity: 1,
        lastZ: Z_COMBAT_VFX,
      };
      slot.poolable.inPool = true;
      actor.addComponent(slot.poolable);
      this.scene.add(actor);
      this.spriteSlots.push(slot);
    }
  }

  private growGoopPool(minLength: number): void {
    if (minLength <= this.goopSlots.length || this.goopSlots.length >= GOOP_POOL_MAX) {
      return;
    }
    const targetLen = Math.min(
      GOOP_POOL_MAX,
      Math.max(minLength, this.goopSlots.length + GOOP_POOL_CHUNK),
    );
    for (let i = this.goopSlots.length; i < targetLen; i += 1) {
      const actor = new Actor({
        name: `gungeon-vfx-goop-${String(i)}`,
        pos: vec(PARK_X, PARK_Y),
        z: Z_GOOP_SPRITES,
        collisionType: CollisionType.PreventCollision,
      });
      stripUnusedActorComponents(actor);
      const slot: GoopTileSlot = {
        actor,
        poolable: new PoolableComponent(() => {
          this.parkGoopSlot(slot);
        }),
        lastFrame: "",
        visible: false,
        lastPosX: PARK_X,
        lastPosY: PARK_Y,
        lastScaleX: 1,
        lastScaleY: 1,
        lastRot: 0,
        lastOpacity: 1,
      };
      slot.poolable.inPool = true;
      actor.addComponent(slot.poolable);
      this.scene.add(actor);
      this.goopSlots.push(slot);
    }
  }

  private growMagPool(minLength: number): void {
    if (minLength <= this.magSlots.length || this.magSlots.length >= MAG_POOL_MAX) {
      return;
    }
    const targetLen = Math.min(
      MAG_POOL_MAX,
      Math.max(minLength, this.magSlots.length + MAG_POOL_CHUNK),
    );
    for (let i = this.magSlots.length; i < targetLen; i += 1) {
      const actor = new Actor({
        name: `gungeon-vfx-mag-${String(i)}`,
        pos: vec(PARK_X, PARK_Y),
        z: Z_EJECTED_MAG,
        collisionType: CollisionType.PreventCollision,
      });
      stripUnusedActorComponents(actor);
      const slot: EjectedMagSlot = {
        actor,
        poolable: new PoolableComponent(() => {
          this.parkMagSlot(slot);
        }),
        active: false,
        frame: "mag-brass",
        lastFrame: "",
        x: PARK_X,
        y: PARK_Y,
        vx: 0,
        vy: 0,
        zHeight: 0,
        vz: 0,
        rotation: 0,
        vRot: 0,
        bounced: false,
        settled: false,
        lifeSec: 0,
        visible: false,
        lastPosX: PARK_X,
        lastPosY: PARK_Y,
        lastRot: 0,
        lastOpacity: 1,
      };
      slot.poolable.inPool = true;
      actor.addComponent(slot.poolable);
      this.scene.add(actor);
      this.magSlots.push(slot);
    }
  }

  private acquireMagSlot(): EjectedMagSlot | null {
    for (let i = 0; i < this.magSlots.length; i += 1) {
      const slot = this.magSlots[i];
      if (slot && !slot.active) {
        return slot;
      }
    }
    if (this.magSlots.length < MAG_POOL_MAX) {
      const nextIdx = this.magSlots.length;
      this.growMagPool(nextIdx + 1);
      return this.magSlots[nextIdx] ?? null;
    }
    const slot = this.magSlots[this.magCursor] ?? null;
    this.magCursor = (this.magCursor + 1) % this.magSlots.length;
    return slot;
  }

  private acquireSpriteSlot(): SpriteVfxSlot | null {
    let oldest: SpriteVfxSlot | null = null;
    let minRemaining = Number.POSITIVE_INFINITY;
    let oldestSeq = Number.POSITIVE_INFINITY;
    for (let i = 0; i < this.spriteSlots.length; i += 1) {
      const slot = this.spriteSlots[i];
      if (!slot) {
        continue;
      }
      if (!slot.active) {
        return slot;
      }
      const remaining = slot.durationSec - slot.ageSec + slot.delaySec;
      if (
        remaining < minRemaining - 0.005 ||
        (Math.abs(remaining - minRemaining) <= 0.005 && slot.spawnSeq < oldestSeq)
      ) {
        minRemaining = remaining;
        oldestSeq = slot.spawnSeq;
        oldest = slot;
      }
    }
    if (this.spriteSlots.length < SPRITE_POOL_MAX) {
      const nextIdx = this.spriteSlots.length;
      this.growSpritePool(nextIdx + 1);
      return this.spriteSlots[nextIdx] ?? oldest;
    }
    return oldest;
  }

  private spawnSprite(
    frames: readonly InternalVfxFrameName[],
    x: number,
    y: number,
    vx: number,
    vy: number,
    drag: number,
    durationSec: number,
    delaySec: number,
    rotation: number,
    vRot: number,
    scaleStart: number,
    scaleEnd: number,
    fadeStartFrac: number,
    baseOpacity: number,
    z: number,
  ): void {
    const slot = this.acquireSpriteSlot();
    if (!slot) {
      return;
    }
    this.spriteSpawnSeq += 1;
    slot.active = true;
    slot.spawnSeq = this.spriteSpawnSeq;
    slot.frames = frames;
    slot.delaySec = Math.max(0, delaySec);
    slot.ageSec = 0;
    slot.durationSec = Math.max(0.05, durationSec);
    slot.x = x;
    slot.y = y;
    slot.vx = vx;
    slot.vy = vy;
    slot.drag = drag;
    slot.rotation = rotation;
    slot.vRot = vRot;
    slot.scaleStart = scaleStart;
    slot.scaleEnd = scaleEnd;
    slot.fadeStartFrac = fadeStartFrac;
    slot.baseOpacity = baseOpacity;
    slot.z = z;
    slot.poolable.inPool = false;

    if (slot.delaySec <= 0) {
      this.syncSpriteSlotVisual(slot);
    } else if (slot.visible) {
      slot.visible = false;
      slot.actor.graphics.isVisible = false;
      if (slot.lastPosX !== PARK_X || slot.lastPosY !== PARK_Y) {
        slot.lastPosX = PARK_X;
        slot.lastPosY = PARK_Y;
        slot.actor.pos.setTo(PARK_X, PARK_Y);
      }
    }
  }

  private syncSpriteSlotVisual(slot: SpriteVfxSlot): void {
    const frac = clampUnit(slot.ageSec / slot.durationSec, 0);
    const frameIdx = Math.min(slot.frames.length - 1, Math.floor(frac * slot.frames.length));
    const frame = slot.frames[frameIdx] ?? slot.frames[0] ?? "spark-0";

    if (!slot.visible) {
      slot.visible = true;
      slot.actor.graphics.isVisible = true;
    }
    if (slot.lastFrame !== frame) {
      slot.lastFrame = frame;
      slot.actor.graphics.use(this.resolveGraphic(frame));
    }
    if (slot.lastZ !== slot.z) {
      slot.lastZ = slot.z;
      slot.actor.z = slot.z;
    }
    if (slot.lastPosX !== slot.x || slot.lastPosY !== slot.y) {
      slot.lastPosX = slot.x;
      slot.lastPosY = slot.y;
      slot.actor.pos.setTo(slot.x, slot.y);
    }
    const scale = slot.scaleStart + (slot.scaleEnd - slot.scaleStart) * frac;
    if (Math.abs(slot.lastScale - scale) > 0.004) {
      slot.lastScale = scale;
      slot.actor.scale.setTo(scale, scale);
    }
    if (Math.abs(slot.lastRot - slot.rotation) > 0.004) {
      slot.lastRot = slot.rotation;
      slot.actor.rotation = slot.rotation;
    }
    const fadeWindow = Math.max(0.05, 1 - slot.fadeStartFrac);
    const alpha =
      frac <= slot.fadeStartFrac
        ? slot.baseOpacity
        : slot.baseOpacity * Math.max(0, 1 - (frac - slot.fadeStartFrac) / fadeWindow);
    if (Math.abs(slot.lastOpacity - alpha) > 0.01) {
      slot.lastOpacity = alpha;
      slot.actor.graphics.opacity = alpha;
    }
  }

  private parkSpriteSlot(slot: SpriteVfxSlot): void {
    slot.active = false;
    slot.poolable.inPool = true;
    if (slot.visible) {
      slot.visible = false;
      slot.actor.graphics.isVisible = false;
    }
    if (slot.lastPosX !== PARK_X || slot.lastPosY !== PARK_Y) {
      slot.lastPosX = PARK_X;
      slot.lastPosY = PARK_Y;
      slot.actor.pos.setTo(PARK_X, PARK_Y);
    }
  }

  private syncGoopTiles(sim: GungeonSimulation | null): void {
    let used = 0;
    if (sim && sim.phase !== "select") {
      const t = sim.runTimeSec;
      for (const hazard of sim.hazards) {
        if (!hazard.alive) {
          continue;
        }
        const frame = goopFrameForKind(hazard.kind);
        if (!frame) {
          continue;
        }
        const tpl = GOOP_CLUSTER_TEMPLATES[Math.abs(hazard.id) & 3] ?? GOOP_CLUSTER_TEMPLATES[0];
        if (!tpl) {
          continue;
        }
        const maxTilesPerHazard = sim.hazards.length > 6 ? 1 : hazard.radius >= 34 ? 2 : 1;
        const tileCount = Math.min(tpl.length, maxTilesPerHazard);
        const igniteScale =
          hazard.kind === "fire" && hazard.timerSec < FIRE_IGNITE_DELAY_SEC
            ? 0.45 + 0.55 * clampUnit(hazard.timerSec / FIRE_IGNITE_DELAY_SEC)
            : 1;
        const breath =
          hazard.kind === "fire"
            ? 1 + Math.sin(t * 11 + hazard.id) * 0.04
            : 1 + Math.sin(t * 4.5 + hazard.id) * 0.025;
        const baseScale = Math.max(0.8, (hazard.radius / 15.5) * igniteScale * breath);
        const remainingFrac =
          hazard.durationSec > 0 ? clampUnit(1 - hazard.timerSec / hazard.durationSec, 1) : 1;
        const opacity = remainingFrac < 0.14 ? Math.max(0.25, remainingFrac / 0.14) : 0.94;

        for (let i = 0; i < tileCount && used < GOOP_POOL_MAX; i += 1) {
          const off = tpl[i];
          if (!off) {
            continue;
          }
          if (used >= this.goopSlots.length) {
            this.growGoopPool(used + 1);
          }
          const slot = this.goopSlots[used];
          if (!slot) {
            continue;
          }
          used += 1;
          slot.poolable.inPool = false;
          if (!slot.visible) {
            slot.visible = true;
            slot.actor.graphics.isVisible = true;
          }
          if (slot.lastFrame !== frame) {
            slot.lastFrame = frame;
            slot.actor.graphics.use(this.resolveGraphic(frame));
          }
          const gx = hazard.x + off.dx * hazard.radius;
          const gy = hazard.y + off.dy * hazard.radius * 0.85;
          if (Math.abs(slot.lastPosX - gx) > 0.25 || Math.abs(slot.lastPosY - gy) > 0.25) {
            slot.lastPosX = gx;
            slot.lastPosY = gy;
            slot.actor.pos.setTo(gx, gy);
          }
          const sx = baseScale * off.scale;
          const sy = baseScale * off.scale * 0.92;
          if (Math.abs(slot.lastScaleX - sx) > 0.01 || Math.abs(slot.lastScaleY - sy) > 0.01) {
            slot.lastScaleX = sx;
            slot.lastScaleY = sy;
            slot.actor.scale.setTo(sx, sy);
          }
          if (Math.abs(slot.lastRot - off.rot) > 0.01) {
            slot.lastRot = off.rot;
            slot.actor.rotation = off.rot;
          }
          if (Math.abs(slot.lastOpacity - opacity) > 0.01) {
            slot.lastOpacity = opacity;
            slot.actor.graphics.opacity = opacity;
          }
        }
      }
    }

    for (let i = used; i < this.activeGoopCount; i += 1) {
      const slot = this.goopSlots[i];
      if (slot) {
        this.parkGoopSlot(slot);
      }
    }
    this.activeGoopCount = used;
  }

  private parkGoopSlot(slot: GoopTileSlot): void {
    slot.poolable.inPool = true;
    if (slot.visible) {
      slot.visible = false;
      slot.actor.graphics.isVisible = false;
    }
    if (slot.lastPosX !== PARK_X || slot.lastPosY !== PARK_Y) {
      slot.lastPosX = PARK_X;
      slot.lastPosY = PARK_Y;
      slot.actor.pos.setTo(PARK_X, PARK_Y);
    }
  }

  private syncMagSlotVisual(slot: EjectedMagSlot): void {
    if (!slot.visible) {
      slot.visible = true;
      slot.actor.graphics.isVisible = true;
    }
    if (slot.lastFrame !== slot.frame) {
      slot.lastFrame = slot.frame;
      slot.actor.graphics.use(this.resolveGraphic(slot.frame));
    }
    const drawY = slot.y - slot.zHeight;
    if (Math.abs(slot.lastPosX - slot.x) > 0.2 || Math.abs(slot.lastPosY - drawY) > 0.2) {
      slot.lastPosX = slot.x;
      slot.lastPosY = drawY;
      slot.actor.pos.setTo(slot.x, drawY);
    }
    if (Math.abs(slot.lastRot - slot.rotation) > 0.01) {
      slot.lastRot = slot.rotation;
      slot.actor.rotation = slot.rotation;
    }
    const opacity =
      slot.lifeSec < MAG_FADE_WINDOW_SEC
        ? Math.max(MAG_MIN_OPACITY, slot.lifeSec / MAG_FADE_WINDOW_SEC)
        : 0.96;
    if (Math.abs(slot.lastOpacity - opacity) > 0.01) {
      slot.lastOpacity = opacity;
      slot.actor.graphics.opacity = opacity;
    }
  }

  private parkMagSlot(slot: EjectedMagSlot): void {
    slot.active = false;
    slot.poolable.inPool = true;
    if (slot.visible) {
      slot.visible = false;
      slot.actor.graphics.isVisible = false;
    }
    if (slot.lastPosX !== PARK_X || slot.lastPosY !== PARK_Y) {
      slot.lastPosX = PARK_X;
      slot.lastPosY = PARK_Y;
      slot.actor.pos.setTo(PARK_X, PARK_Y);
    }
  }

  /**
   * Draws an integer-snapped chunky pixel-stepped ring using `drawRectangle` blocks
   * (zero smooth anti-aliased vector line circles!).
   */
  private drawPixelRing(
    ctx: ExcaliburGraphicsContext,
    pool: VecPool,
    cx: number,
    cy: number,
    radius: number,
    color: Color,
    pixelSize: number,
  ): void {
    const px = Math.max(2, Math.round(pixelSize));
    const half = px >> 1;
    const count = PIXEL_RING_COS.length;
    for (let i = 0; i < count; i += 1) {
      const c = PIXEL_RING_COS[i] ?? 0;
      const s = PIXEL_RING_SIN[i] ?? 0;
      const x = Math.round((cx + c * radius) / px) * px - half;
      const y = Math.round((cy + s * radius) / px) * px - half;
      ctx.drawRectangle(pool.next(x, y), px, px, color);
    }
  }

  private nextRand(): number {
    let x = this.randState | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.randState = x;
    return (x >>> 0) / 4294967296;
  }
}
