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
  | "slash-1";

export type MuzzleLightPalette = "warm" | "cyan" | "fire" | "electric" | "purple";

export interface VfxAtlasLike {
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
const Z_FIREBALL_VFX = 33;

const SPRITE_POOL_INITIAL = 12;
const SPRITE_POOL_CHUNK = 12;
const SPRITE_POOL_MAX = 108;
const GOOP_POOL_INITIAL = 0;
const GOOP_POOL_CHUNK = 6;
const GOOP_POOL_MAX = 44;
const MAG_POOL_INITIAL = 0;
const MAG_POOL_CHUNK = 4;
const MAG_POOL_MAX = 20;
const MAX_SHOCKWAVES = 8;
const MAX_MUZZLE_LIGHTS = 12;

const SHOCKWAVE_DURATION_SEC = 0.36;
const SHOCKWAVE_SEGMENTS = 24;
const FADE_STEPS = 16;

const MAG_GRAVITY = 420;
const MAG_SETTLED_LIFE_SEC = 9.5;
const MAG_FADE_WINDOW_SEC = 1.6;
const MAG_MIN_OPACITY = 0.25;

// Frozen animation frame sequences (zero per-spawn array allocation)
const FRAMES_FIREBALL: readonly VfxFrameName[] = [
  "fireball-0",
  "fireball-1",
  "fireball-2",
  "fireball-3",
];
const FRAMES_SMOKE: readonly VfxFrameName[] = ["smoke-0", "smoke-1", "smoke-2"];
const FRAMES_SPARK: readonly VfxFrameName[] = ["spark-0", "spark-1"];
const FRAMES_DUST: readonly VfxFrameName[] = ["dust-0", "dust-1"];
const FRAMES_SLASH_CYAN: readonly VfxFrameName[] = ["slash-0"];
const FRAMES_SLASH_GOLD: readonly VfxFrameName[] = ["slash-1"];
const FRAMES_GOOP_WATER: readonly VfxFrameName[] = ["goop-water"];
const FRAMES_GOOP_POISON: readonly VfxFrameName[] = ["goop-poison"];
const FRAMES_GOOP_OIL: readonly VfxFrameName[] = ["goop-oil"];
const FRAMES_GOOP_ELECTRIC: readonly VfxFrameName[] = ["goop-electric"];

// Precomputed radial explosion geometry (6 smoke trails + 4 satellite fireball lobes, ref-03)
const SMOKE_TRAIL_ANGLES: readonly number[] = [0.35, 1.38, 2.42, 3.48, 4.52, 5.55];
const SMOKE_TRAIL_COS: readonly number[] = SMOKE_TRAIL_ANGLES.map((a) => Math.cos(a));
const SMOKE_TRAIL_SIN: readonly number[] = SMOKE_TRAIL_ANGLES.map((a) => Math.sin(a));

const FIREBALL_LOBE_ANGLES: readonly number[] = [0.4, 1.95, 3.55, 5.1];
const FIREBALL_LOBE_COS: readonly number[] = FIREBALL_LOBE_ANGLES.map((a) => Math.cos(a));
const FIREBALL_LOBE_SIN: readonly number[] = FIREBALL_LOBE_ANGLES.map((a) => Math.sin(a));

const SHOCKWAVE_COS: readonly number[] = Array.from({ length: SHOCKWAVE_SEGMENTS }, (_, i) =>
  Math.cos((i / SHOCKWAVE_SEGMENTS) * Math.PI * 2),
);
const SHOCKWAVE_SIN: readonly number[] = Array.from({ length: SHOCKWAVE_SEGMENTS }, (_, i) =>
  Math.sin((i / SHOCKWAVE_SEGMENTS) * Math.PI * 2),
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
const SHOCKWAVE_CRIMSON_COLORS: readonly Color[] = Array.from({ length: FADE_STEPS + 1 }, (_, i) =>
  Color.fromRGB(255, 44, 38, (i / FADE_STEPS) * 0.94),
);
const SHOCKWAVE_GOLD_COLORS: readonly Color[] = Array.from({ length: FADE_STEPS + 1 }, (_, i) =>
  Color.fromRGB(255, 224, 96, (i / FADE_STEPS) * 0.82),
);

function buildLightRamp(r: number, g: number, b: number, maxAlpha: number): readonly Color[] {
  return Array.from({ length: FADE_STEPS + 1 }, (_, i) =>
    Color.fromRGB(r, g, b, (i / FADE_STEPS) * maxAlpha),
  );
}

const MUZZLE_LIGHT_OUTER: Readonly<Record<MuzzleLightPalette, readonly Color[]>> = {
  warm: buildLightRamp(255, 178, 64, 0.24),
  cyan: buildLightRamp(66, 226, 255, 0.24),
  fire: buildLightRamp(255, 96, 24, 0.28),
  electric: buildLightRamp(96, 210, 255, 0.26),
  purple: buildLightRamp(214, 92, 255, 0.24),
};

const MUZZLE_LIGHT_INNER: Readonly<Record<MuzzleLightPalette, readonly Color[]>> = {
  warm: buildLightRamp(255, 244, 176, 0.34),
  cyan: buildLightRamp(204, 250, 255, 0.34),
  fire: buildLightRamp(255, 214, 92, 0.36),
  electric: buildLightRamp(236, 252, 255, 0.36),
  purple: buildLightRamp(250, 206, 255, 0.32),
};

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
  frames: readonly VfxFrameName[];
  lastFrame: VfxFrameName | "";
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

function createFallbackVfxCanvas(frame: VfxFrameName): Canvas {
  return createCrispCanvas({
    width: 32,
    height: 32,
    cache: true,
    draw(ctx) {
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, 32, 32);

      if (frame.startsWith("fireball-")) {
        const idx = Number(frame.slice(-1)) || 0;
        const outerR = idx === 0 ? 9 : idx === 1 ? 13 : idx === 2 ? 15 : 13;
        ctx.fillStyle = idx === 3 ? "#4B4240" : "#FF3418";
        ctx.fillRect(16 - outerR, 16 - outerR + 2, outerR * 2, outerR * 2 - 4);
        ctx.fillRect(16 - outerR + 2, 16 - outerR, outerR * 2 - 4, outerR * 2);
        if (idx < 3) {
          const midR = Math.max(4, outerR - 3);
          ctx.fillStyle = "#FFAC24";
          ctx.fillRect(16 - midR, 16 - midR, midR * 2, midR * 2);
          const coreR = Math.max(2, outerR - 6);
          ctx.fillStyle = "#FFFBE6";
          ctx.fillRect(16 - coreR, 16 - coreR, coreR * 2, coreR * 2);
        } else {
          ctx.fillStyle = "#FF5A1E";
          ctx.fillRect(12, 14, 6, 6);
        }
        return;
      }

      if (frame.startsWith("smoke-")) {
        const idx = Number(frame.slice(-1)) || 0;
        ctx.fillStyle = idx === 0 ? "#A49B8E" : idx === 1 ? "#7E756B" : "#5F5852";
        const r = idx === 2 ? 8 : 11;
        ctx.fillRect(16 - r, 16 - r + 2, r * 2, r * 2 - 4);
        ctx.fillRect(16 - r + 2, 16 - r, r * 2 - 4, r * 2);
        ctx.fillStyle = "#C6BCB0";
        ctx.fillRect(13, 11, 6, 5);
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
  private readonly fallbackCache = new Map<VfxFrameName, Canvas>();

  private readonly spriteSlots: SpriteVfxSlot[] = [];
  private readonly goopSlots: GoopTileSlot[] = [];
  private readonly magSlots: EjectedMagSlot[] = [];
  private readonly shockwaves: readonly ShockwaveSlot[];
  private readonly muzzleLights: readonly MuzzleLightSlot[];

  private activeGoopCount = 0;
  private magCursor = 0;
  private shockwaveCursor = 0;
  private muzzleLightCursor = 0;
  private randState = 0x51a7c3d1;
  private disposed = false;

  constructor(scene: Scene, atlas?: VfxAtlasLike | null) {
    this.scene = scene;
    this.atlas = atlas ?? null;

    const atlasProvidesVfx =
      atlas !== null &&
      atlas !== undefined &&
      (typeof atlas.getVfxSprite === "function" || typeof atlas.getVfxGraphic === "function");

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
      ageSec: 0,
    }));

    this.muzzleLights = Array.from({ length: MAX_MUZZLE_LIGHTS }, () => ({
      active: false,
      x: 0,
      y: 0,
      radius: 48,
      remainingSec: 0,
      durationSec: 0.08,
      palette: "warm",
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
   * Chunky multi-lobed pixel-art fireball (`fireball-0..3`) + 6 radial pixel smoke trails
   * (`smoke-0..2`) + crisp crimson shockwave ring + warm floor light flash (`ref-03`).
   */
  spawnExplosion(x: number, y: number, radius: number): void {
    if (this.disposed || !Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const r = Number.isFinite(radius) ? Math.max(36, Math.min(180, radius)) : 72;
    const baseScale = Math.max(1.25, r / 28);

    // 1. Central chunky fireball core
    this.spawnSprite({
      frames: FRAMES_FIREBALL,
      x,
      y,
      vx: 0,
      vy: 0,
      drag: 1,
      durationSec: 0.36,
      delaySec: 0,
      rotation: (this.nextRand() - 0.5) * 0.6,
      vRot: (this.nextRand() - 0.5) * 1.4,
      scaleStart: baseScale * 0.72,
      scaleEnd: baseScale * 1.42,
      fadeStartFrac: 0.74,
      baseOpacity: 1,
      z: Z_FIREBALL_VFX + 0.2,
    });

    // 2. 4 staggered satellite fireball lobes for iconic chunky cartoon cloud silhouette
    for (let i = 0; i < FIREBALL_LOBE_COS.length; i += 1) {
      const ca = FIREBALL_LOBE_COS[i] ?? 1;
      const sa = FIREBALL_LOBE_SIN[i] ?? 0;
      const offDist = r * (0.24 + this.nextRand() * 0.14);
      this.spawnSprite({
        frames: FRAMES_FIREBALL,
        x: x + ca * offDist,
        y: y + sa * offDist,
        vx: ca * (28 + this.nextRand() * 24),
        vy: sa * (28 + this.nextRand() * 24),
        drag: 4.5,
        durationSec: 0.32 + this.nextRand() * 0.06,
        delaySec: 0.018 * (i + 1),
        rotation: this.nextRand() * Math.PI * 2,
        vRot: (this.nextRand() - 0.5) * 2.2,
        scaleStart: baseScale * 0.54,
        scaleEnd: baseScale * 1.05,
        fadeStartFrac: 0.7,
        baseOpacity: 0.96,
        z: Z_FIREBALL_VFX,
      });
    }

    // 3. 6 radial smoke puff trails (2 puffs per spoke, ref-03)
    for (let i = 0; i < SMOKE_TRAIL_COS.length; i += 1) {
      const ca = SMOKE_TRAIL_COS[i] ?? 1;
      const sa = SMOKE_TRAIL_SIN[i] ?? 0;
      const leadSpeed = r * (2.6 + this.nextRand() * 0.8);
      this.spawnSprite({
        frames: FRAMES_SMOKE,
        x: x + ca * r * 0.22,
        y: y + sa * r * 0.22,
        vx: ca * leadSpeed,
        vy: sa * leadSpeed,
        drag: 3.4,
        durationSec: 0.44 + this.nextRand() * 0.1,
        delaySec: 0.02,
        rotation: this.nextRand() * Math.PI * 2,
        vRot: (this.nextRand() - 0.5) * 2.4,
        scaleStart: 0.52 + baseScale * 0.14,
        scaleEnd: 0.96 + baseScale * 0.24,
        fadeStartFrac: 0.52,
        baseOpacity: 0.88,
        z: Z_COMBAT_VFX,
      });
      this.spawnSprite({
        frames: FRAMES_SMOKE,
        x: x + ca * r * 0.12,
        y: y + sa * r * 0.12,
        vx: ca * leadSpeed * 0.58,
        vy: sa * leadSpeed * 0.58,
        drag: 3.8,
        durationSec: 0.38 + this.nextRand() * 0.08,
        delaySec: 0.055,
        rotation: this.nextRand() * Math.PI * 2,
        vRot: (this.nextRand() - 0.5) * 1.8,
        scaleStart: 0.44 + baseScale * 0.12,
        scaleEnd: 0.78 + baseScale * 0.18,
        fadeStartFrac: 0.5,
        baseOpacity: 0.78,
        z: Z_COMBAT_VFX - 0.1,
      });
    }

    // 4. Crisp pixel spark spray around blast
    this.spawnWallSparks(x, y, 4, 1.1);

    // 5. Expanding crimson shockwave ring + warm floor flash light
    const sw = this.shockwaves[this.shockwaveCursor];
    this.shockwaveCursor = (this.shockwaveCursor + 1) % MAX_SHOCKWAVES;
    if (sw) {
      sw.active = true;
      sw.x = x;
      sw.y = y;
      sw.maxRadius = r;
      sw.ageSec = 0;
    }

    this.spawnMuzzleLight(x, y, Math.max(76, r * 1.35), "fire", 0.18);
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
   * Crisp pixel wall-chip / hit / ricochet sparks (`spark-0..1`).
   */
  spawnWallSparks(x: number, y: number, count = 3, scale = 0.72): void {
    if (this.disposed || !Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const safeCount = Math.max(1, Math.min(8, Math.floor(count)));
    for (let i = 0; i < safeCount; i += 1) {
      const a = this.nextRand() * Math.PI * 2;
      const speed = 65 + this.nextRand() * 125;
      this.spawnSprite({
        frames: FRAMES_SPARK,
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        drag: 7.5,
        durationSec: 0.14 + this.nextRand() * 0.08,
        delaySec: 0,
        rotation: a,
        vRot: (this.nextRand() - 0.5) * 8,
        scaleStart: scale * (0.72 + this.nextRand() * 0.35),
        scaleEnd: scale * 0.25,
        fadeStartFrac: 0.55,
        baseOpacity: 0.98,
        z: Z_COMBAT_VFX + 0.4,
      });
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
    this.spawnSprite({
      frames: FRAMES_DUST,
      x: x - nx * 10,
      y: y - ny * 10,
      vx: -nx * 46,
      vy: -ny * 46,
      drag: 5.5,
      durationSec: 0.28,
      delaySec: 0,
      rotation: angle,
      vRot: 0,
      scaleStart: 0.92,
      scaleEnd: 1.24,
      fadeStartFrac: 0.48,
      baseOpacity: 0.9,
      z: Z_DUST_VFX,
    });

    // Secondary staggered trailing cloud
    this.spawnSprite({
      frames: FRAMES_DUST,
      x: x - nx * 16,
      y: y - ny * 16 + 2,
      vx: -nx * 24,
      vy: -ny * 24,
      drag: 4.8,
      durationSec: 0.24,
      delaySec: 0.04,
      rotation: angle + 0.2,
      vRot: (this.nextRand() - 0.5) * 1.4,
      scaleStart: 0.62,
      scaleEnd: 0.92,
      fadeStartFrac: 0.45,
      baseOpacity: 0.72,
      z: Z_DUST_VFX,
    });
  }

  /**
   * Generic grey pixel dust burst for roll landing, table flip/slide, or pit dust.
   */
  spawnDustBurst(x: number, y: number, count = 3, scale = 0.78): void {
    if (this.disposed || !Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const safeCount = Math.max(1, Math.min(6, Math.floor(count)));
    for (let i = 0; i < safeCount; i += 1) {
      const a = (i / safeCount) * Math.PI * 2 + this.nextRand() * 0.7;
      const speed = 38 + this.nextRand() * 56;
      this.spawnSprite({
        frames: FRAMES_DUST,
        x: x + Math.cos(a) * 4,
        y: y + Math.sin(a) * 4,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        drag: 5.8,
        durationSec: 0.24 + this.nextRand() * 0.08,
        delaySec: 0,
        rotation: a,
        vRot: (this.nextRand() - 0.5) * 2.2,
        scaleStart: scale * 0.75,
        scaleEnd: scale * 1.15,
        fadeStartFrac: 0.45,
        baseOpacity: 0.82,
        z: Z_DUST_VFX,
      });
    }
  }

  /**
   * Pixel smoke puff burst for deaths, burn extinguish steam, or gun blasts.
   */
  spawnSmokeBurst(x: number, y: number, count = 4, scale = 0.72): void {
    if (this.disposed || !Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const safeCount = Math.max(1, Math.min(8, Math.floor(count)));
    for (let i = 0; i < safeCount; i += 1) {
      const a = (i / safeCount) * Math.PI * 2 + this.nextRand() * 0.6;
      const speed = 42 + this.nextRand() * 72;
      this.spawnSprite({
        frames: FRAMES_SMOKE,
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        drag: 4.2,
        durationSec: 0.3 + this.nextRand() * 0.1,
        delaySec: 0,
        rotation: this.nextRand() * Math.PI * 2,
        vRot: (this.nextRand() - 0.5) * 2.6,
        scaleStart: scale * 0.65,
        scaleEnd: scale * 1.15,
        fadeStartFrac: 0.48,
        baseOpacity: 0.84,
        z: Z_COMBAT_VFX,
      });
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

    this.spawnSprite({
      frames,
      x: x + c * 22,
      y: y + s * 22,
      vx: c * 85,
      vy: s * 85,
      drag: 9,
      durationSec: 0.17,
      delaySec: 0,
      rotation: angle,
      vRot: 0,
      scaleStart: isCasey ? 1.5 : 1.32,
      scaleEnd: isCasey ? 1.95 : 1.7,
      fadeStartFrac: 0.42,
      baseOpacity: 0.98,
      z: Z_SLASH_VFX,
    });

    this.spawnMuzzleLight(x + c * 20, y + s * 20, 56, isCasey ? "warm" : "cyan", 0.08);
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
      this.spawnSprite({
        frames,
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        drag: 6,
        durationSec: 0.24 + this.nextRand() * 0.08,
        delaySec: 0,
        rotation: a,
        vRot: (this.nextRand() - 0.5) * 3,
        scaleStart: 0.44,
        scaleEnd: 0.18,
        fadeStartFrac: 0.5,
        baseOpacity: 0.9,
        z: Z_COMBAT_VFX - 0.2,
      });
    }
    if (kind === "electric") {
      this.spawnWallSparks(x, y, 4, 0.85);
      this.spawnMuzzleLight(x, y, 68, "electric", 0.11);
    }
  }

  /**
   * Transient muzzle-flash / explosion / beam floor light bounce pulse (`V6`).
   */
  spawnMuzzleLight(
    x: number,
    y: number,
    radius = 52,
    palette: MuzzleLightPalette = "warm",
    durationSec = 0.085,
  ): void {
    if (this.disposed || !Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const slot = this.muzzleLights[this.muzzleLightCursor];
    this.muzzleLightCursor = (this.muzzleLightCursor + 1) % MAX_MUZZLE_LIGHTS;
    if (!slot) {
      return;
    }
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.radius = Number.isFinite(radius) ? Math.max(20, radius) : 52;
    slot.durationSec = Math.max(0.04, durationSec);
    slot.remainingSec = slot.durationSec;
    slot.palette = palette;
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

    // 3. Step crimson shockwaves & muzzle floor lights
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

    // 4. Sync pixel Goop tile sprites to active hazards
    this.syncGoopTiles(sim);
  }

  /**
   * Draws floor-pass dynamic accents: transient muzzle-flash floor light bounce pools (`V6`)
   * and crisp pixel accents on active Goop puddles (embers, water glints, poison bubbles,
   * oil sheen, crackling electric-water arcs).
   */
  drawFloorOverlay(
    ctx: ExcaliburGraphicsContext,
    floorPoints: VecPool,
    sim: GungeonSimulation,
  ): void {
    // 1. Transient muzzle-flash / explosion floor light pools
    for (const light of this.muzzleLights) {
      if (!light.active) {
        continue;
      }
      const frac = clampUnit(light.remainingSec / light.durationSec, 0);
      const stepIdx = Math.max(0, Math.min(FADE_STEPS, Math.round(frac * FADE_STEPS)));
      const outerColor = MUZZLE_LIGHT_OUTER[light.palette][stepIdx];
      const innerColor = MUZZLE_LIGHT_INNER[light.palette][stepIdx];
      const r = light.radius * (0.72 + frac * 0.28);
      if (outerColor) {
        ctx.drawCircle(floorPoints.next(light.x, light.y), r, outerColor);
      }
      if (innerColor) {
        ctx.drawCircle(floorPoints.next(light.x, light.y), r * 0.46, innerColor);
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
          this.drawRing(ctx, floorPoints, hazard.x, hazard.y, ringR, COLOR_FIRE_IGNITE_RING, 2.0);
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
   * Draws above-entity crimson pixel shockwave rings for explosions (`ref-03`).
   */
  drawAboveOverlay(ctx: ExcaliburGraphicsContext, points: VecPool): void {
    for (const sw of this.shockwaves) {
      if (!sw.active) {
        continue;
      }
      const t = clampUnit(sw.ageSec / SHOCKWAVE_DURATION_SEC, 1);
      const invT = 1 - t;
      const stepIdx = Math.max(0, Math.min(FADE_STEPS, Math.round(invT * FADE_STEPS)));
      const crimson = SHOCKWAVE_CRIMSON_COLORS[stepIdx];
      const ringR = sw.maxRadius * (0.28 + t * 0.96);
      if (crimson) {
        this.drawRing(ctx, points, sw.x, sw.y, ringR, crimson, 4.0 * (1 - t * 0.5));
      }
      if (t < 0.45) {
        const goldStep = Math.max(0, Math.min(FADE_STEPS, Math.round((1 - t / 0.45) * FADE_STEPS)));
        const gold = SHOCKWAVE_GOLD_COLORS[goldStep];
        if (gold) {
          this.drawRing(ctx, points, sw.x, sw.y, ringR * 0.84, gold, 2.2);
        }
      }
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

  private resolveGraphic(frame: VfxFrameName): Graphic {
    const fromAtlas = this.atlas?.getVfxSprite?.(frame) ?? this.atlas?.getVfxGraphic?.(frame);
    if (fromAtlas) {
      return fromAtlas;
    }
    const fromOwned = this.ownedSheet?.getFrameSpriteByName(frame) ?? null;
    if (fromOwned) {
      return fromOwned;
    }
    let fallback = this.fallbackCache.get(frame);
    if (!fallback) {
      fallback = createFallbackVfxCanvas(frame);
      this.fallbackCache.set(frame, fallback);
    }
    return fallback;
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
    for (let i = 0; i < this.spriteSlots.length; i += 1) {
      const slot = this.spriteSlots[i];
      if (!slot) {
        continue;
      }
      if (!slot.active) {
        return slot;
      }
      const remaining = slot.durationSec - slot.ageSec + slot.delaySec;
      if (remaining < minRemaining) {
        minRemaining = remaining;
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

  private spawnSprite(opts: {
    readonly frames: readonly VfxFrameName[];
    readonly x: number;
    readonly y: number;
    readonly vx: number;
    readonly vy: number;
    readonly drag: number;
    readonly durationSec: number;
    readonly delaySec: number;
    readonly rotation: number;
    readonly vRot: number;
    readonly scaleStart: number;
    readonly scaleEnd: number;
    readonly fadeStartFrac: number;
    readonly baseOpacity: number;
    readonly z: number;
  }): void {
    const slot = this.acquireSpriteSlot();
    if (!slot) {
      return;
    }
    slot.active = true;
    slot.frames = opts.frames;
    slot.delaySec = Math.max(0, opts.delaySec);
    slot.ageSec = 0;
    slot.durationSec = Math.max(0.05, opts.durationSec);
    slot.x = opts.x;
    slot.y = opts.y;
    slot.vx = opts.vx;
    slot.vy = opts.vy;
    slot.drag = opts.drag;
    slot.rotation = opts.rotation;
    slot.vRot = opts.vRot;
    slot.scaleStart = opts.scaleStart;
    slot.scaleEnd = opts.scaleEnd;
    slot.fadeStartFrac = opts.fadeStartFrac;
    slot.baseOpacity = opts.baseOpacity;
    slot.z = opts.z;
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
        const tileCount = hazard.radius >= 30 ? tpl.length : 1;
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

  private drawRing(
    ctx: ExcaliburGraphicsContext,
    pool: VecPool,
    cx: number,
    cy: number,
    radius: number,
    color: Color,
    lineWidth: number,
  ): void {
    const count = SHOCKWAVE_COS.length;
    for (let i = 0; i < count; i += 1) {
      const next = (i + 1) % count;
      const c0 = SHOCKWAVE_COS[i] ?? 0;
      const s0 = SHOCKWAVE_SIN[i] ?? 0;
      const c1 = SHOCKWAVE_COS[next] ?? 0;
      const s1 = SHOCKWAVE_SIN[next] ?? 0;
      ctx.drawLine(
        pool.next(cx + c0 * radius, cy + s0 * radius),
        pool.next(cx + c1 * radius, cy + s1 * radius),
        color,
        lineWidth,
      );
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
