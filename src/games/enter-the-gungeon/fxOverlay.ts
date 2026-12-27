import {
  Actor,
  BoundingBox,
  CollisionType,
  Color,
  vec,
  type Canvas,
  type ExcaliburGraphicsContext,
  type Scene,
} from "excalibur";
import { CircleParticleBatch } from "../../shared/particleBatch.ts";
import { detachNonLabelGraphics, optimizeStaticActor } from "../../shared/poolable.ts";
import { createCrispCanvas, traceRoundedRect, UI_FONT_FAMILY } from "../../shared/ui.ts";
import { VecPool } from "../../shared/vecPool.ts";
import { drawInlineHintLine, type InlineHintToken } from "../../shared/xboxIcons.ts";
import {
  evictTorchGlowsExcept,
  getChestSunbeamCanvas,
  getTorchGlowCanvas,
  releaseChestSunbeamCache,
  type TorchGlowVariant,
} from "./art.ts";
import { FIRE_IGNITE_DELAY_SEC, ROLL_IFRAME_SEC, TILE_SIZE } from "./constants.ts";
import type { GungeonSimulation } from "./simulation.ts";
import type { InteractPrompt, RoomData, SimEvent } from "./types.ts";

const Z_TORCH_GLOW = 1.5;
const Z_FLOOR_FX = 2;
const Z_SHOP_PRICES = 11;
const Z_PARTICLES = 30;
const Z_CHEST_SUNBEAM = 34.5;
const Z_FX_OVERLAY = 35;
const Z_INTERACT_PILL = 36;
const Z_BELLO_SPEECH = 37;
const Z_WORLD_POPUP = 38;

const PARTICLE_CAPACITY = 220;
const BLANK_RING_SEGMENTS = 44;
const HAZARD_RING_SEGMENTS = 20;
const TELEGRAPH_RING_SEGMENTS = 12;
const FADE_PALETTE_STEPS = 16;
const SIGHT_DOT_COUNT = 7;

const INTERACT_PILL_WIDTH = 288;
const INTERACT_PILL_HEIGHT = 36;
const SHOP_PRICE_STRIP_WIDTH = 560;
const SHOP_PRICE_STRIP_HEIGHT = 34;
const BELLO_SPEECH_WIDTH = 340;
const BELLO_SPEECH_HEIGHT = 56;
const WORLD_POPUP_WIDTH = 260;
const WORLD_POPUP_HEIGHT = 34;

const MAX_EXPLOSIONS = 8;
const EXPLOSION_DURATION_SEC = 0.36;
const MAX_MUZZLE_FLASHES = 10;
const MUZZLE_FLASH_DURATION_SEC = 0.07;
const RELOAD_COMPLETE_FLASH_SEC = 0.16;
const BLANK_FLASH_DURATION_SEC = 0.09;
const WORLD_POPUP_DURATION_SEC = 1.15;

const BLANK_COS: readonly number[] = Array.from({ length: BLANK_RING_SEGMENTS }, (_, i) =>
  Math.cos((i / BLANK_RING_SEGMENTS) * Math.PI * 2),
);
const BLANK_SIN: readonly number[] = Array.from({ length: BLANK_RING_SEGMENTS }, (_, i) =>
  Math.sin((i / BLANK_RING_SEGMENTS) * Math.PI * 2),
);

const HAZARD_COS: readonly number[] = Array.from({ length: HAZARD_RING_SEGMENTS }, (_, i) =>
  Math.cos((i / HAZARD_RING_SEGMENTS) * Math.PI * 2),
);
const HAZARD_SIN: readonly number[] = Array.from({ length: HAZARD_RING_SEGMENTS }, (_, i) =>
  Math.sin((i / HAZARD_RING_SEGMENTS) * Math.PI * 2),
);

const TELEGRAPH_COS: readonly number[] = Array.from({ length: TELEGRAPH_RING_SEGMENTS }, (_, i) =>
  Math.cos((i / TELEGRAPH_RING_SEGMENTS) * Math.PI * 2),
);
const TELEGRAPH_SIN: readonly number[] = Array.from({ length: TELEGRAPH_RING_SEGMENTS }, (_, i) =>
  Math.sin((i / TELEGRAPH_RING_SEGMENTS) * Math.PI * 2),
);

const FIREBALL_LOBE_ANGLES: readonly number[] = [0, 1.05, 2.1, 3.15, 4.2, 5.25];
const FIREBALL_LOBE_COS: readonly number[] = FIREBALL_LOBE_ANGLES.map((a) => Math.cos(a));
const FIREBALL_LOBE_SIN: readonly number[] = FIREBALL_LOBE_ANGLES.map((a) => Math.sin(a));
const FIREBALL_WEB_COS: readonly number[] = FIREBALL_LOBE_ANGLES.map((a) => Math.cos(a + 0.35));
const FIREBALL_WEB_SIN: readonly number[] = FIREBALL_LOBE_ANGLES.map((a) => Math.sin(a + 0.35));
const SMOKE_TRAIL_ANGLES: readonly number[] = [0.35, 1.38, 2.42, 3.48, 4.52, 5.55];
const SMOKE_TRAIL_COS: readonly number[] = SMOKE_TRAIL_ANGLES.map((a) => Math.cos(a));
const SMOKE_TRAIL_SIN: readonly number[] = SMOKE_TRAIL_ANGLES.map((a) => Math.sin(a));

const BLANK_GLOW_COLORS: readonly Color[] = Array.from({ length: FADE_PALETTE_STEPS + 1 }, (_, i) =>
  Color.fromRGB(48, 206, 255, (i / FADE_PALETTE_STEPS) * 0.3),
);
const BLANK_OUTER_COLORS: readonly Color[] = Array.from(
  { length: FADE_PALETTE_STEPS + 1 },
  (_, i) => Color.fromRGB(50, 184, 255, (i / FADE_PALETTE_STEPS) * 0.88),
);
const BLANK_INNER_COLORS: readonly Color[] = Array.from(
  { length: FADE_PALETTE_STEPS + 1 },
  (_, i) => Color.fromRGB(224, 252, 255, (i / FADE_PALETTE_STEPS) * 0.96),
);
const EXPLOSION_RING_COLORS: readonly Color[] = Array.from(
  { length: FADE_PALETTE_STEPS + 1 },
  (_, i) => Color.fromRGB(255, 48, 42, (i / FADE_PALETTE_STEPS) * 0.92),
);
const SMOKE_PUFF_COLORS: readonly Color[] = Array.from(
  { length: FADE_PALETTE_STEPS + 1 },
  (_, i) => {
    const f = i / FADE_PALETTE_STEPS;
    return Color.fromRGB(
      Math.round(94 + f * 72),
      Math.round(76 + f * 66),
      Math.round(66 + f * 58),
      f * 0.72,
    );
  },
);
const BLANK_FLASH_COLORS: readonly Color[] = Array.from(
  { length: FADE_PALETTE_STEPS + 1 },
  (_, i) => Color.fromRGB(210, 248, 255, (i / FADE_PALETTE_STEPS) * 0.19),
);
const SIGHT_DOT_COLORS: readonly Color[] = Array.from({ length: SIGHT_DOT_COUNT }, (_, i) => {
  const fade = 1 - (i + 0.5) / SIGHT_DOT_COUNT;
  return Color.fromRGB(255, 244, 200, 0.42 * fade);
});

// Torch & Brazier live flame core colors (soft radial light pools use cached Canvas actors)
const COLOR_TORCH_FLAME_OUTER = Color.fromRGB(255, 95, 14, 0.92);
const COLOR_TORCH_FLAME_MID = Color.fromRGB(255, 184, 42, 0.96);
const COLOR_TORCH_FLAME_CORE = Color.fromRGB(255, 248, 168, 0.98);
const COLOR_TORCH_FLAME_PROPER_OUTER = Color.fromRGB(36, 184, 255, 0.92);
const COLOR_TORCH_FLAME_PROPER_MID = Color.fromRGB(130, 240, 255, 0.96);

// Volumetric Chest Sunbeam drifting dust motes (tapered light shaft uses cached Canvas actor)
const SUNBEAM_MOTE_COLORS: readonly Color[] = [
  Color.fromRGB(255, 248, 206, 0.28),
  Color.fromRGB(255, 248, 208, 0.48),
  Color.fromRGB(255, 250, 218, 0.68),
  Color.fromRGB(255, 252, 232, 0.82),
];

// Persistent Floor Decals
const COLOR_DECAL_SCORCH_OUTER = Color.fromRGB(10, 7, 8, 0.44);
const COLOR_DECAL_SCORCH_INNER = Color.fromRGB(6, 4, 6, 0.58);
const COLOR_DECAL_SPLINTER = Color.fromRGB(122, 74, 38, 0.82);
const COLOR_DECAL_POT_SHARD = Color.fromRGB(86, 108, 168, 0.82);
const COLOR_DECAL_SLIME = Color.fromRGB(178, 28, 46, 0.52);
const COLOR_DECAL_SLIME_HI = Color.fromRGB(238, 86, 106, 0.45);
const COLOR_DECAL_BRASS = Color.fromRGB(34, 24, 18, 0.34);

// Organic Multi-Lobe Goop Pools (Fire / Water / Poison) & Missile Reticle
const COLOR_FIRE_RIM = Color.fromRGB(154, 28, 10, 0.72);
const COLOR_FIRE_OUTER = Color.fromRGB(255, 76, 18, 0.72);
const COLOR_FIRE_MID = Color.fromRGB(255, 166, 34, 0.78);
const COLOR_FIRE_CORE = Color.fromRGB(255, 244, 148, 0.92);
const COLOR_FIRE_EMBER = Color.fromRGB(255, 214, 96, 0.9);
const COLOR_WATER_RIM = Color.fromRGB(24, 96, 184, 0.5);
const COLOR_WATER_OUTER = Color.fromRGB(52, 152, 238, 0.48);
const COLOR_WATER_INNER = Color.fromRGB(118, 208, 255, 0.44);
const COLOR_WATER_GLINT = Color.fromRGB(218, 246, 255, 0.76);
const COLOR_WATER_SPARKLE = Color.fromRGB(255, 255, 255, 0.85);
const COLOR_POISON_RIM = Color.fromRGB(24, 114, 26, 0.62);
const COLOR_POISON_OUTER = Color.fromRGB(58, 184, 46, 0.56);
const COLOR_POISON_INNER = Color.fromRGB(134, 242, 68, 0.58);
const COLOR_POISON_BUBBLE_RIM = Color.fromRGB(32, 128, 28, 0.85);
const COLOR_POISON_BUBBLE = Color.fromRGB(218, 255, 156, 0.92);

// Precomputed irregular multi-lobe puddle unit offsets { dx, dy, r } (zero per-lobe trig at runtime)
interface GoopLobePrecomputed {
  readonly dx: number;
  readonly dy: number;
  readonly r: number;
}

function buildGoopLobes(
  specs: readonly (readonly [number, number, number])[],
): readonly GoopLobePrecomputed[] {
  return specs.map(([angleRad, distFrac, radiusFrac]) => ({
    dx: Math.cos(angleRad) * distFrac,
    dy: Math.sin(angleRad) * distFrac,
    r: radiusFrac,
  }));
}

const GOOP_LOBE_TEMPLATES: readonly (readonly GoopLobePrecomputed[])[] = [
  buildGoopLobes([
    [0.0, 0.0, 0.66],
    [0.24, 0.5, 0.5],
    [1.76, 0.54, 0.48],
    [3.24, 0.48, 0.52],
    [4.88, 0.53, 0.49],
  ]),
  buildGoopLobes([
    [0.0, 0.0, 0.65],
    [0.54, 0.53, 0.49],
    [2.08, 0.48, 0.51],
    [3.68, 0.54, 0.48],
    [5.22, 0.49, 0.5],
  ]),
  buildGoopLobes([
    [0.0, 0.0, 0.67],
    [0.12, 0.54, 0.47],
    [1.58, 0.49, 0.52],
    [3.12, 0.55, 0.48],
    [4.66, 0.47, 0.51],
  ]),
  buildGoopLobes([
    [0.0, 0.0, 0.65],
    [0.72, 0.52, 0.5],
    [2.26, 0.55, 0.47],
    [3.84, 0.48, 0.52],
    [5.44, 0.54, 0.48],
  ]),
];

const GOOP_DROPLET_OFFSETS: readonly (readonly GoopLobePrecomputed[])[] = [
  buildGoopLobes([
    [0.92, 1.0, 0.12],
    [4.12, 0.98, 0.11],
  ]),
  buildGoopLobes([
    [1.24, 1.02, 0.11],
    [4.48, 0.97, 0.12],
  ]),
  buildGoopLobes([
    [0.78, 1.01, 0.11],
    [3.88, 0.99, 0.12],
  ]),
  buildGoopLobes([
    [1.46, 0.98, 0.12],
    [4.66, 1.02, 0.11],
  ]),
];

const COLOR_MISSILE_FILL = Color.fromRGB(255, 30, 45, 0.18);
const COLOR_MISSILE_RING = Color.fromRGB(255, 42, 54, 0.92);
const COLOR_MISSILE_INNER = Color.fromRGB(255, 224, 120, 0.88);

// Summoning Sigils
const COLOR_SIGIL_GLOW = Color.fromRGB(255, 28, 46, 0.24);
const COLOR_SIGIL_RING = Color.fromRGB(255, 42, 58, 0.88);
const COLOR_SIGIL_INNER = Color.fromRGB(255, 188, 176, 0.92);
const COLOR_SIGIL_BEAM = Color.fromRGB(255, 92, 98, 0.38);

// Player Bullet Trails (enemy bullet halos are baked directly into bullet sprites in art.ts)
const COLOR_PLAYER_BRASS_TRAIL = Color.fromRGB(255, 214, 92, 0.48);
const COLOR_PLAYER_CYAN_TRAIL = Color.fromRGB(72, 236, 255, 0.55);
const COLOR_PLAYER_MAGENTA_TRAIL = Color.fromRGB(236, 98, 255, 0.55);

// Dodge Roll, Auras & Enemy Telegraphs
const COLOR_DODGE_SMEAR_0 = Color.fromRGB(218, 208, 196, 0.42);
const COLOR_DODGE_SMEAR_1 = Color.fromRGB(218, 208, 196, 0.28);
const COLOR_DODGE_SMEAR_2 = Color.fromRGB(218, 208, 196, 0.14);
const COLOR_DODGE_IFRAME_RING = Color.fromRGB(168, 238, 255, 0.52);
const COLOR_LEAD_SKIN_AURA = Color.fromRGB(206, 224, 242, 0.74);

const COLOR_RAGE_AURA = Color.fromRGB(239, 68, 68, 0.62);
const COLOR_BOSS_ENRAGE_RING = Color.fromRGB(255, 64, 48, 0.74);
const COLOR_STUN_STAR = Color.fromRGB(126, 242, 255, 0.92);
const COLOR_TELEGRAPH_RING = Color.fromRGB(255, 232, 118, 0.92);
const COLOR_TELEGRAPH_CORE = Color.fromRGB(255, 255, 255, 0.96);

const COLOR_TABLE_HP_BG = Color.fromRGB(14, 17, 24, 0.85);
const COLOR_TABLE_HP_FILL = Color.fromRGB(230, 158, 72, 0.92);

const COLOR_RELOAD_BG = Color.fromRGB(14, 17, 24, 0.92);
const COLOR_RELOAD_BORDER = Color.fromRGB(224, 230, 240, 0.88);
const COLOR_RELOAD_TRACK = Color.fromRGB(102, 107, 120, 0.9);
const COLOR_RELOAD_FILL = Color.fromRGB(250, 204, 21, 0.94);
const COLOR_RELOAD_FLASH = Color.fromRGB(255, 248, 172, 0.96);
const COLOR_RELOAD_NEEDLE = Color.fromHex("#FFFFFF");

const COLOR_RETICLE_SHADOW = Color.fromRGB(10, 12, 16, 0.78);
const COLOR_RETICLE_NORMAL = Color.fromRGB(255, 248, 224, 0.95);
const COLOR_RETICLE_RELOAD = Color.fromRGB(255, 196, 56, 0.92);
const COLOR_RETICLE_CENTER = Color.fromRGB(255, 76, 66, 0.95);

// Muzzle Flashes & Multi-Lobed Fireball Explosions (ref-03)
const COLOR_MUZZLE_TIP = Color.fromRGB(255, 118, 24, 0.88);
const COLOR_MUZZLE_MID = Color.fromRGB(255, 234, 84, 0.94);
const COLOR_MUZZLE_CORE = Color.fromRGB(255, 255, 240, 0.98);
const COLOR_FIREBALL_FRINGE = Color.fromRGB(255, 59, 20, 0.92);
const COLOR_FIREBALL_WEB = Color.fromRGB(255, 190, 46, 0.95);
const COLOR_FIREBALL_POD = Color.fromRGB(255, 255, 246, 0.98);

interface ExplosionState {
  active: boolean;
  x: number;
  y: number;
  maxRadius: number;
  ageSec: number;
}

interface MuzzleFlashState {
  active: boolean;
  x: number;
  y: number;
  aimAngle: number;
  scale: number;
  remainingSec: number;
}

interface ShopPriceEntry {
  x: number;
  price: number;
  affordable: boolean;
}

interface TorchGlowSlot {
  readonly actor: Actor;
  readonly variant: TorchGlowVariant;
  readonly anchorX: number;
  readonly anchorY: number;
  lastChamber: number;
}

function clampUnit(value: number, fallback = 0): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;
}

function sampleTorchFlicker(timeSec: number, phase: number): number {
  // Subtle organic ~5-6 Hz torch/brazier flicker
  return Math.sin(timeSec * 32 + phase) * 0.55 + Math.sin(timeSec * 37.5 + phase * 2.1) * 0.45;
}

/**
 * Renders dynamic floor lighting (soft cached radial-gradient wall sconces & corner braziers
 * clipped to room bounds), persistent decals, organic multi-lobe Goop pools, crimson Summoning
 * Sigils, cached smooth tapered volumetric chest sunbeams + dust motes, bullet halos & trails,
 * enemy attack telegraphs, directional starburst muzzle flashes, multi-lobed cartoon fireball
 * explosions, smooth 64-segment Blank shockwaves + micro-flash, overhead reload bar with
 * completion flash, dynamic shop price tags, Bello parchment speech bubble, clamped floating
 * world popups, and contextual interact pills.
 */
export class GungeonFxOverlay {
  private readonly scene: Scene;
  private readonly particles: CircleParticleBatch;
  private readonly torchGlowSlots: readonly TorchGlowSlot[];
  private lastTorchChamber: 1 | 2 | 3 | null = null;
  private readonly chestSunbeamActor: Actor;
  private chestSunbeamAttached = false;
  private readonly floorFxActor: Actor;
  private readonly floorPoints = new VecPool(1536);
  private readonly overlayActor: Actor;
  private readonly points = new VecPool(2048);

  private readonly interactActor: Actor;
  private readonly interactCanvas: Canvas;
  private interactLabel = "";
  private interactAffordable = true;
  private interactGamepad = false;

  private readonly shopPriceActor: Actor;
  private shopPriceCanvas: Canvas | null = null;
  private readonly shopPriceEntries: ShopPriceEntry[] = Array.from({ length: 8 }, () => ({
    x: 0,
    price: 0,
    affordable: false,
  }));
  private shopPriceCount = 0;
  private shopPriceRoomId = -1;
  private shopPriceChamber = -1;
  private shopPriceCenterX = 12 * TILE_SIZE;
  private shopPriceBaseY = 8.4 * TILE_SIZE + 26;

  private readonly belloSpeechActor: Actor;
  private belloSpeechCanvas: Canvas | null = null;
  private belloSpeechText = "";
  private belloSpeechAngry = false;

  private readonly worldPopupActor: Actor;
  private readonly worldPopupCanvas: Canvas;
  private worldPopupText = "";
  private worldPopupColor = "#FFE254";
  private worldPopupX = 0;
  private worldPopupY = 0;
  private worldPopupTimerSec = 0;

  private readonly explosions: readonly ExplosionState[];
  private explosionCursor = 0;

  private readonly muzzleFlashes: readonly MuzzleFlashState[];
  private muzzleFlashCursor = 0;

  private reloadCompleteFlashSec = 0;
  private blankFlashSec = 0;

  private aimWorldX = 0;
  private aimWorldY = 0;
  private usingGamepad = false;
  private showReticle = false;

  private latestSim: GungeonSimulation | null = null;
  private disposed = false;

  constructor(scene: Scene) {
    this.scene = scene;

    this.particles = new CircleParticleBatch({
      name: "gungeon-fx-particles",
      width: 1600,
      height: 1200,
      maxParticles: PARTICLE_CAPACITY,
      z: Z_PARTICLES,
      defaultDrag: 5.5,
      minLifetimeSec: 0.05,
    });
    this.particles.attachToScene(this.scene);

    this.explosions = Array.from({ length: MAX_EXPLOSIONS }, () => ({
      active: false,
      x: 0,
      y: 0,
      maxRadius: 80,
      ageSec: 0,
    }));

    this.muzzleFlashes = Array.from({ length: MAX_MUZZLE_FLASHES }, () => ({
      active: false,
      x: 0,
      y: 0,
      aimAngle: 0,
      scale: 1,
      remainingSec: 0,
    }));

    // Pre-warmed soft radial-gradient torch & corner brazier glow actors (z = 1.5, clipped to room interior)
    const torchConfigs: readonly (readonly [string, TorchGlowVariant, number, number])[] = [
      ["gungeon-torch-glow-nw", "sconce", 0.5, 0],
      ["gungeon-torch-glow-ne", "sconce", 0.5, 0],
      ["gungeon-torch-glow-boss-w", "sconce", 0.5, 0],
      ["gungeon-torch-glow-boss-e", "sconce", 0.5, 0],
      ["gungeon-brazier-glow-sw", "brazier-sw", 0, 1],
      ["gungeon-brazier-glow-se", "brazier-se", 1, 1],
    ];
    this.torchGlowSlots = torchConfigs.map(([name, variant, anchorX, anchorY]) => {
      const actor = new Actor({
        name,
        pos: vec(-4000, -4000),
        anchor: vec(anchorX, anchorY),
        z: Z_TORCH_GLOW,
        collisionType: CollisionType.PreventCollision,
      });
      optimizeStaticActor(actor, { forceOnScreen: true });
      actor.graphics.isVisible = false;
      this.scene.add(actor);
      return { actor, variant, anchorX, anchorY, lastChamber: -1 };
    });

    // Cached smooth tapered volumetric sunbeam actor for Chest Rooms (z = 34.5)
    this.chestSunbeamActor = new Actor({
      name: "gungeon-chest-sunbeam",
      pos: vec(-4000, -4000),
      anchor: vec(0, 0),
      z: Z_CHEST_SUNBEAM,
      collisionType: CollisionType.PreventCollision,
    });
    optimizeStaticActor(this.chestSunbeamActor, { forceOnScreen: true });
    this.chestSunbeamActor.graphics.isVisible = false;
    this.scene.add(this.chestSunbeamActor);

    // Below-entity floor FX pass (decals, goop pools, summoning sigils, flickering torch flames)
    this.floorFxActor = new Actor({
      name: "gungeon-floor-fx",
      pos: vec(0, 0),
      z: Z_FLOOR_FX,
      collisionType: CollisionType.PreventCollision,
    });
    optimizeStaticActor(this.floorFxActor, { forceOnScreen: true });
    this.floorFxActor.graphics.localBounds = BoundingBox.fromDimension(2000, 2000, vec(0, 0));
    this.floorFxActor.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
      this.drawFloorFx(ctx);
    };
    this.scene.add(this.floorFxActor);

    // Above-entity combat FX pass (sunbeam, trails, telegraphs, starburst flashes, fireballs, blank, reticle)
    this.overlayActor = new Actor({
      name: "gungeon-fx-overlay",
      pos: vec(0, 0),
      z: Z_FX_OVERLAY,
      collisionType: CollisionType.PreventCollision,
    });
    optimizeStaticActor(this.overlayActor, { forceOnScreen: true });
    this.overlayActor.graphics.localBounds = BoundingBox.fromDimension(2000, 2000, vec(0, 0));
    this.overlayActor.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
      this.drawOverlay(ctx);
    };
    this.scene.add(this.overlayActor);

    this.interactCanvas = createCrispCanvas({
      width: INTERACT_PILL_WIDTH,
      height: INTERACT_PILL_HEIGHT,
      cache: true,
      draw: (ctx: CanvasRenderingContext2D) => {
        this.drawInteractPill(ctx);
      },
    });
    this.interactActor = new Actor({
      name: "gungeon-interact-pill",
      pos: vec(-4000, -4000),
      z: Z_INTERACT_PILL,
      collisionType: CollisionType.PreventCollision,
    });
    optimizeStaticActor(this.interactActor, { forceOnScreen: true });
    this.interactActor.graphics.use(this.interactCanvas);
    this.interactActor.graphics.isVisible = false;
    this.scene.add(this.interactActor);

    this.shopPriceActor = new Actor({
      name: "gungeon-shop-prices",
      pos: vec(this.shopPriceCenterX, this.shopPriceBaseY),
      z: Z_SHOP_PRICES,
      collisionType: CollisionType.PreventCollision,
    });
    optimizeStaticActor(this.shopPriceActor, { forceOnScreen: true });
    this.shopPriceActor.graphics.isVisible = false;
    this.scene.add(this.shopPriceActor);

    this.belloSpeechActor = new Actor({
      name: "gungeon-bello-speech",
      pos: vec(-4000, -4000),
      z: Z_BELLO_SPEECH,
      collisionType: CollisionType.PreventCollision,
    });
    optimizeStaticActor(this.belloSpeechActor, { forceOnScreen: true });
    this.belloSpeechActor.graphics.isVisible = false;
    this.scene.add(this.belloSpeechActor);

    this.worldPopupCanvas = createCrispCanvas({
      width: WORLD_POPUP_WIDTH,
      height: WORLD_POPUP_HEIGHT,
      cache: true,
      draw: (ctx: CanvasRenderingContext2D) => {
        this.drawWorldPopup(ctx);
      },
    });
    this.worldPopupActor = new Actor({
      name: "gungeon-world-popup",
      pos: vec(-4000, -4000),
      z: Z_WORLD_POPUP,
      collisionType: CollisionType.PreventCollision,
    });
    optimizeStaticActor(this.worldPopupActor, { forceOnScreen: true });
    this.worldPopupActor.graphics.use(this.worldPopupCanvas);
    this.worldPopupActor.graphics.isVisible = false;
    this.scene.add(this.worldPopupActor);
  }

  setAimState(worldX: number, worldY: number, usingGamepad: boolean, showReticle: boolean): void {
    if (Number.isFinite(worldX)) {
      this.aimWorldX = worldX;
    }
    if (Number.isFinite(worldY)) {
      this.aimWorldY = worldY;
    }
    this.usingGamepad = usingGamepad;
    this.showReticle = showReticle;
  }

  processEvents(events: readonly SimEvent[]): void {
    if (this.disposed || events.length === 0) {
      return;
    }

    for (const event of events) {
      switch (event.type) {
        case "gun-fire": {
          const angle =
            event.aimAngle !== undefined && Number.isFinite(event.aimAngle)
              ? event.aimAngle
              : (this.latestSim?.player.aimAngle ?? 0);
          const scale = event.shake >= 4 ? 1.35 : 1.0;
          this.spawnMuzzleFlash(event.x, event.y, angle, scale);
          this.particles.spawnBurst(event.x, event.y, 4, "#FFE65C", 135, 3.0, 0.13, 0.8);
          break;
        }
        case "enemy-fire":
          this.spawnMuzzleFlash(event.x, event.y, event.aimAngle, 0.92);
          this.particles.spawnBurst(event.x, event.y, 3, "#FF8A38", 110, 2.6, 0.12, 0.75);
          break;
        case "reload-complete":
          this.reloadCompleteFlashSec = RELOAD_COMPLETE_FLASH_SEC;
          if (this.latestSim) {
            this.particles.spawnBurst(
              this.latestSim.player.x,
              this.latestSim.player.y - 26,
              6,
              "#FFF49C",
              85,
              2.6,
              0.2,
              0.7,
            );
          }
          break;
        case "dodge-start":
          this.particles.spawnBurst(event.x, event.y + 12, 6, "#D8CBB8", 78, 4.0, 0.25, 0.7);
          break;
        case "dodge-land":
          this.particles.spawnBurst(event.x, event.y + 14, 8, "#E6D8C4", 98, 3.8, 0.24, 0.6);
          break;
        case "blank-blast":
          this.blankFlashSec = BLANK_FLASH_DURATION_SEC;
          this.particles.spawnBurst(event.x, event.y, 20, "#6BE4FF", 360, 4.6, 0.36, 0.35);
          this.particles.spawnBurst(event.x, event.y, 10, "#FFFFFF", 280, 3.4, 0.26, 0.4);
          break;
        case "active-item-use":
          this.particles.spawnBurst(event.x, event.y, 12, "#FFE472", 160, 3.8, 0.32, 0.55);
          break;
        case "table-flip":
          this.particles.spawnBurst(event.x, event.y, 10, "#C48448", 135, 3.8, 0.28, 0.6);
          break;
        case "table-break":
          this.particles.spawnBurst(event.x, event.y, 16, "#8C5028", 210, 4.8, 0.4, 0.7);
          break;
        case "enemy-hit":
          this.particles.spawnBurst(event.x, event.y, 5, event.colorHex, 165, 3.2, 0.2, 0.7);
          break;
        case "enemy-kill":
          if (event.isBoss) {
            this.particles.spawnBurst(event.x, event.y, 26, "#FF8C24", 320, 6.2, 0.56, 0.5);
            this.particles.spawnBurst(event.x, event.y, 16, "#FFE65C", 240, 5.0, 0.44, 0.6);
            this.spawnExplosion(event.x, event.y, 150);
          } else {
            this.particles.spawnBurst(event.x, event.y, 10, "#FFE254", 210, 4.2, 0.36, 0.6);
            this.particles.spawnBurst(event.x, event.y, 6, "#FF4848", 170, 3.6, 0.3, 0.7);
          }
          break;
        case "player-hit":
          if (event.armorBroken) {
            this.blankFlashSec = BLANK_FLASH_DURATION_SEC;
            this.particles.spawnBurst(event.x, event.y, 16, "#72B8FF", 260, 4.6, 0.36, 0.5);
            this.particles.spawnBurst(event.x, event.y, 10, "#FFFFFF", 220, 3.6, 0.28, 0.55);
          } else {
            this.particles.spawnBurst(event.x, event.y, 12, "#FF2E38", 220, 4.4, 0.32, 0.6);
          }
          break;
        case "bullet-ricochet":
          this.particles.spawnBurst(event.x, event.y, 4, "#FFF4A8", 130, 2.4, 0.14, 0.75);
          this.particles.spawnBurst(event.x, event.y, 2, "#9C948C", 65, 3.2, 0.22, 0.6);
          break;
        case "pickup": {
          const color =
            event.kind === "blank" || event.kind === "armor"
              ? "#5CE8FF"
              : event.kind === "heart-full" || event.kind === "heart-half"
                ? "#FF5454"
                : "#FFE878";
          this.particles.spawnBurst(event.x, event.y, 6, color, 115, 3.0, 0.28, 0.6);
          break;
        }
        case "chest-open":
          this.particles.spawnBurst(event.x, event.y, 16, "#FFD84A", 185, 4.5, 0.44, 0.55);
          break;
        case "shop-buy":
          this.particles.spawnBurst(event.x, event.y, 10, "#F4B41B", 125, 3.4, 0.3, 0.6);
          break;
        case "shop-error":
          this.particles.spawnBurst(event.x, event.y, 6, "#F87171", 90, 3.0, 0.22, 0.6);
          break;
        case "secret-open":
          this.blankFlashSec = BLANK_FLASH_DURATION_SEC * 0.8;
          this.particles.spawnBurst(event.x, event.y, 18, "#FFD864", 220, 4.8, 0.45, 0.5);
          this.showWorldPopup("SECRET ROOM!", event.x, event.y - 20, "#FFE472");
          break;
        case "synergy-unlock":
          if (this.latestSim) {
            this.particles.spawnBurst(
              this.latestSim.player.x,
              this.latestSim.player.y,
              20,
              "#6BFF9C",
              220,
              4.2,
              0.45,
              0.45,
            );
            this.showWorldPopup(
              `SYNERGY: ${event.name.toUpperCase()}`,
              this.latestSim.player.x,
              this.latestSim.player.y - 34,
              "#6BFF9C",
            );
          }
          break;
        case "world-popup":
          this.showWorldPopup(event.text, event.x, event.y, event.colorHex);
          break;
        case "explosion":
          this.particles.spawnBurst(event.x, event.y, 16, "#FF521B", 290, 5.8, 0.44, 0.55);
          this.particles.spawnBurst(event.x, event.y, 10, "#FFE254", 220, 4.6, 0.34, 0.65);
          this.spawnExplosion(event.x, event.y, event.radius);
          break;
        default:
          break;
      }
    }
  }

  sync(
    sim: GungeonSimulation,
    dtSec: number,
    gamepadConnected = false,
    nearestPrompt?: InteractPrompt | null,
  ): void {
    if (this.disposed) {
      return;
    }
    this.latestSim = sim;

    if (sim.phase === "select") {
      if (this.worldPopupActor.graphics.isVisible) {
        this.worldPopupActor.graphics.isVisible = false;
      }
      if (this.interactActor.graphics.isVisible) {
        this.interactActor.graphics.isVisible = false;
      }
      this.syncTorchGlows(sim);
      this.releaseChestSunbeam();
      this.releaseShopPriceCanvas();
      this.releaseBelloSpeechCanvas();
      return;
    }

    const dt = Number.isFinite(dtSec) ? Math.min(Math.max(dtSec, 0), 0.05) : 0;
    this.particles.step(dt);

    if (this.reloadCompleteFlashSec > 0) {
      this.reloadCompleteFlashSec = Math.max(0, this.reloadCompleteFlashSec - dt);
    }
    if (this.blankFlashSec > 0) {
      this.blankFlashSec = Math.max(0, this.blankFlashSec - dt);
    }

    for (const flash of this.muzzleFlashes) {
      if (!flash.active) {
        continue;
      }
      flash.remainingSec -= dt;
      if (flash.remainingSec <= 0) {
        flash.active = false;
      }
    }

    for (const exp of this.explosions) {
      if (!exp.active) {
        continue;
      }
      exp.ageSec += dt;
      if (exp.ageSec >= EXPLOSION_DURATION_SEC) {
        exp.active = false;
      }
    }

    if (this.worldPopupTimerSec > 0) {
      this.worldPopupTimerSec = Math.max(0, this.worldPopupTimerSec - dt);
      const progress = 1 - this.worldPopupTimerSec / WORLD_POPUP_DURATION_SEC;
      this.worldPopupActor.pos.setTo(this.worldPopupX, this.worldPopupY - progress * 24);
      this.worldPopupActor.graphics.opacity =
        this.worldPopupTimerSec < 0.25 ? Math.max(0, this.worldPopupTimerSec / 0.25) : 1;
      this.worldPopupActor.graphics.isVisible = this.worldPopupTimerSec > 0;
    } else if (this.worldPopupActor.graphics.isVisible) {
      this.worldPopupActor.graphics.isVisible = false;
    }

    this.syncTorchGlows(sim);
    this.syncChestSunbeam(sim);
    this.syncInteractPill(sim, gamepadConnected, nearestPrompt);
    this.syncShopPrices(sim);
    this.syncBelloSpeech(sim);
  }

  clear(): void {
    this.particles.clear();
    for (const exp of this.explosions) {
      exp.active = false;
      exp.ageSec = 0;
    }
    this.explosionCursor = 0;
    for (const flash of this.muzzleFlashes) {
      flash.active = false;
      flash.remainingSec = 0;
    }
    this.muzzleFlashCursor = 0;
    this.reloadCompleteFlashSec = 0;
    this.blankFlashSec = 0;
    this.worldPopupTimerSec = 0;
    this.worldPopupActor.graphics.isVisible = false;
    this.interactActor.graphics.isVisible = false;
    this.releaseShopPriceCanvas();
    this.releaseBelloSpeechCanvas();
    this.releaseChestSunbeam();
    for (const slot of this.torchGlowSlots) {
      slot.actor.graphics.isVisible = false;
    }
    this.latestSim = null;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.clear();
    this.floorFxActor.graphics.onPostDraw = null;
    this.overlayActor.graphics.onPostDraw = null;
    this.lastTorchChamber = null;

    const owned: Actor[] = [
      this.particles.actor,
      this.chestSunbeamActor,
      this.floorFxActor,
      this.overlayActor,
      this.interactActor,
      this.shopPriceActor,
      this.belloSpeechActor,
      this.worldPopupActor,
    ];
    for (const slot of this.torchGlowSlots) {
      slot.lastChamber = -1;
      owned.push(slot.actor);
    }
    detachNonLabelGraphics(owned);
    for (const actor of owned) {
      if (!actor.isKilled) {
        this.scene.remove(actor);
      }
    }
  }

  private spawnMuzzleFlash(x: number, y: number, aimAngle: number, scale: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const slot = this.muzzleFlashes[this.muzzleFlashCursor];
    this.muzzleFlashCursor = (this.muzzleFlashCursor + 1) % MAX_MUZZLE_FLASHES;
    if (!slot) {
      return;
    }
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.aimAngle = Number.isFinite(aimAngle) ? aimAngle : 0;
    slot.scale = Number.isFinite(scale) ? scale : 1;
    slot.remainingSec = MUZZLE_FLASH_DURATION_SEC;
  }

  private spawnExplosion(x: number, y: number, radius: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const slot = this.explosions[this.explosionCursor];
    this.explosionCursor = (this.explosionCursor + 1) % MAX_EXPLOSIONS;
    if (!slot) {
      return;
    }
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.maxRadius = Number.isFinite(radius) ? Math.max(32, radius) : 64;
    slot.ageSec = 0;
  }

  private showWorldPopup(text: string, x: number, y: number, colorHex: string): void {
    if (!Number.isFinite(x) || !Number.isFinite(y) || text.length === 0) {
      return;
    }
    let clampedX = x;
    let clampedY = y;
    const room = this.latestSim?.getCurrentRoom();
    if (room) {
      const minX = TILE_SIZE + 108;
      const maxX = room.width - TILE_SIZE - 108;
      if (minX <= maxX) {
        clampedX = Math.max(minX, Math.min(maxX, clampedX));
      }
      const minY = TILE_SIZE * 1.5 + 26;
      const maxY = room.height - TILE_SIZE - 24;
      if (minY <= maxY) {
        clampedY = Math.max(minY, Math.min(maxY, clampedY));
      }
    }
    this.worldPopupX = clampedX;
    this.worldPopupY = clampedY;
    this.worldPopupTimerSec = WORLD_POPUP_DURATION_SEC;
    if (text !== this.worldPopupText || colorHex !== this.worldPopupColor) {
      this.worldPopupText = text;
      this.worldPopupColor = colorHex;
      this.worldPopupCanvas.flagDirty();
    }
    this.worldPopupActor.pos.setTo(clampedX, clampedY);
    this.worldPopupActor.graphics.opacity = 1;
    this.worldPopupActor.graphics.isVisible = true;
  }

  private drawWorldPopup(ctx: CanvasRenderingContext2D): void {
    if (this.worldPopupText.length === 0) {
      return;
    }
    const cx = WORLD_POPUP_WIDTH * 0.5;
    const cy = WORLD_POPUP_HEIGHT * 0.5;
    ctx.font = `800 13px ${UI_FONT_FAMILY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = "#0E0C12";
    ctx.strokeText(this.worldPopupText, cx, cy);
    ctx.fillStyle = this.worldPopupColor;
    ctx.fillText(this.worldPopupText, cx, cy);
  }

  private syncInteractPill(
    sim: GungeonSimulation,
    gamepadConnected: boolean,
    nearestPrompt?: InteractPrompt | null,
  ): void {
    if (sim.phase !== "playing") {
      this.interactActor.graphics.isVisible = false;
      return;
    }
    const prompt: InteractPrompt | null =
      nearestPrompt !== undefined ? nearestPrompt : sim.getNearestInteractPrompt();
    if (!prompt) {
      this.interactActor.graphics.isVisible = false;
      return;
    }

    const bob = Math.sin(sim.runTimeSec * 5) * 2.2;
    this.interactActor.pos.setTo(prompt.x, prompt.y - 12 + bob);
    this.interactActor.graphics.isVisible = true;

    if (
      prompt.label !== this.interactLabel ||
      prompt.affordable !== this.interactAffordable ||
      gamepadConnected !== this.interactGamepad
    ) {
      this.interactLabel = prompt.label;
      this.interactAffordable = prompt.affordable;
      this.interactGamepad = gamepadConnected;
      this.interactCanvas.flagDirty();
    }
  }

  private drawInteractPill(ctx: CanvasRenderingContext2D): void {
    if (this.interactLabel.length === 0) {
      return;
    }
    const cx = INTERACT_PILL_WIDTH * 0.5;
    const cy = INTERACT_PILL_HEIGHT * 0.5;

    const keyPrefix = this.interactGamepad ? "" : "[SPACE] ";
    ctx.font = `700 12px ${UI_FONT_FAMILY}`;
    const textW = ctx.measureText(`${keyPrefix}${this.interactLabel}`).width;
    const extraPad = this.interactGamepad ? 46 : 24;
    const pillW = Math.min(INTERACT_PILL_WIDTH - 8, Math.max(108, textW + extraPad));
    const pillH = 26;
    const x = cx - pillW * 0.5;
    const y = cy - pillH * 0.5;

    traceRoundedRect(ctx, x, y, pillW, pillH, 13);
    ctx.fillStyle = "rgba(12, 14, 20, 0.92)";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = this.interactAffordable ? "#FFFFFF" : "#94A3B8";
    ctx.stroke();

    const tokens: readonly InlineHintToken[] = this.interactGamepad
      ? [{ glyph: "A" }, ` ${this.interactLabel}`]
      : [`[SPACE] ${this.interactLabel}`];
    drawInlineHintLine(ctx, tokens, cx, cy, {
      fontSize: 12,
      bold: true,
      color: this.interactAffordable ? "#F8FAFC" : "#F87171",
      align: "center",
      glyphHeight: 17,
    });
  }

  private ensureShopPriceCanvas(): Canvas {
    if (this.shopPriceCanvas === null) {
      const canvas = createCrispCanvas({
        width: SHOP_PRICE_STRIP_WIDTH,
        height: SHOP_PRICE_STRIP_HEIGHT,
        cache: true,
        draw: (ctx: CanvasRenderingContext2D) => {
          this.drawShopPrices(ctx);
        },
      });
      this.shopPriceCanvas = canvas;
      this.shopPriceActor.graphics.use(canvas);
    }
    return this.shopPriceCanvas;
  }

  private releaseShopPriceCanvas(): void {
    if (this.shopPriceActor.graphics.isVisible) {
      this.shopPriceActor.graphics.isVisible = false;
    }
    if (this.shopPriceCanvas !== null) {
      this.shopPriceActor.graphics.remove("default");
      this.shopPriceCanvas = null;
    }
    this.shopPriceCount = 0;
    this.shopPriceRoomId = -1;
    this.shopPriceChamber = -1;
  }

  private ensureBelloSpeechCanvas(): Canvas {
    if (this.belloSpeechCanvas === null) {
      const canvas = createCrispCanvas({
        width: BELLO_SPEECH_WIDTH,
        height: BELLO_SPEECH_HEIGHT,
        cache: true,
        draw: (ctx: CanvasRenderingContext2D) => {
          this.drawBelloSpeechBubble(ctx);
        },
      });
      this.belloSpeechCanvas = canvas;
      this.belloSpeechActor.graphics.use(canvas);
    }
    return this.belloSpeechCanvas;
  }

  private releaseBelloSpeechCanvas(): void {
    if (this.belloSpeechActor.graphics.isVisible) {
      this.belloSpeechActor.graphics.isVisible = false;
    }
    if (this.belloSpeechCanvas !== null) {
      this.belloSpeechActor.graphics.remove("default");
      this.belloSpeechCanvas = null;
    }
    this.belloSpeechText = "";
    this.belloSpeechAngry = false;
  }

  private releaseChestSunbeam(): void {
    if (this.chestSunbeamActor.graphics.isVisible) {
      this.chestSunbeamActor.graphics.isVisible = false;
    }
    if (this.chestSunbeamAttached) {
      this.chestSunbeamActor.graphics.remove("default");
      this.chestSunbeamAttached = false;
      releaseChestSunbeamCache();
    }
  }

  private syncShopPrices(sim: GungeonSimulation): void {
    const room = sim.getCurrentRoom();
    if (room.kind !== "shop" || sim.belloShopClosed) {
      this.releaseShopPriceCanvas();
      return;
    }

    let visibleCount = 0;
    let sumY = 0;
    let dirty = room.id !== this.shopPriceRoomId || sim.floor.chamber !== this.shopPriceChamber;

    for (const item of room.shopItems) {
      if (item.purchased) {
        continue;
      }
      const price = sim.getEffectiveShopPrice(item);
      const affordable = sim.player.casings >= price;
      sumY += item.y;
      let entry = this.shopPriceEntries[visibleCount];
      if (!entry) {
        entry = { x: item.x, price, affordable };
        this.shopPriceEntries.push(entry);
        dirty = true;
      } else if (entry.x !== item.x || entry.price !== price || entry.affordable !== affordable) {
        entry.x = item.x;
        entry.price = price;
        entry.affordable = affordable;
        dirty = true;
      }
      visibleCount += 1;
    }

    if (visibleCount === 0) {
      this.releaseShopPriceCanvas();
      this.shopPriceRoomId = room.id;
      this.shopPriceChamber = sim.floor.chamber;
      return;
    }

    const nextCenterX = room.width * 0.5;
    const nextBaseY = sumY / visibleCount + 26;
    if (nextCenterX !== this.shopPriceCenterX || nextBaseY !== this.shopPriceBaseY) {
      this.shopPriceCenterX = nextCenterX;
      this.shopPriceBaseY = nextBaseY;
      this.shopPriceActor.pos.setTo(nextCenterX, nextBaseY);
      dirty = true;
    }

    if (visibleCount !== this.shopPriceCount) {
      dirty = true;
    }

    this.shopPriceCount = visibleCount;
    this.shopPriceRoomId = room.id;
    this.shopPriceChamber = sim.floor.chamber;
    const created = this.shopPriceCanvas === null;
    const canvas = this.ensureShopPriceCanvas();
    this.shopPriceActor.graphics.isVisible = true;
    if (dirty && !created) {
      canvas.flagDirty();
    }
  }

  private drawShopPrices(ctx: CanvasRenderingContext2D): void {
    const originX = this.shopPriceCenterX - SHOP_PRICE_STRIP_WIDTH * 0.5;
    const cy = SHOP_PRICE_STRIP_HEIGHT * 0.5;

    ctx.font = `700 13px ${UI_FONT_FAMILY}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";

    for (let i = 0; i < this.shopPriceCount; i += 1) {
      const entry = this.shopPriceEntries[i];
      if (!entry) {
        continue;
      }
      const lx = entry.x - originX;
      const pillW = 54;
      const pillH = 22;

      traceRoundedRect(ctx, lx - pillW * 0.5, cy - pillH * 0.5, pillW, pillH, 6);
      ctx.fillStyle = "rgba(14, 17, 24, 0.9)";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = entry.affordable ? "#F4B41B" : "#991B1B";
      ctx.stroke();

      // Gold shell casing pip
      ctx.fillStyle = "#F4B41B";
      ctx.beginPath();
      ctx.arc(lx - 14, cy, 4.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = entry.affordable ? "#FEF08A" : "#F87171";
      ctx.fillText(String(entry.price), lx - 6, cy + 0.5);
    }
  }

  private syncBelloSpeech(sim: GungeonSimulation): void {
    const room = sim.getCurrentRoom();
    if (room.kind !== "shop") {
      this.releaseBelloSpeechCanvas();
      return;
    }
    if (
      sim.phase !== "playing" ||
      sim.belloSpeechTimerSec <= 0 ||
      sim.belloSpeechText.length === 0
    ) {
      if (this.belloSpeechActor.graphics.isVisible) {
        this.belloSpeechActor.graphics.isVisible = false;
      }
      return;
    }

    const angry = sim.belloStrikes >= 1 || sim.belloShopClosed;
    const created = this.belloSpeechCanvas === null;
    const canvas = this.ensureBelloSpeechCanvas();
    if (
      created ||
      sim.belloSpeechText !== this.belloSpeechText ||
      angry !== this.belloSpeechAngry
    ) {
      this.belloSpeechText = sim.belloSpeechText;
      this.belloSpeechAngry = angry;
      if (!created) {
        canvas.flagDirty();
      }
    }

    this.belloSpeechActor.pos.setTo(room.width * 0.5, TILE_SIZE * 1.95);
    this.belloSpeechActor.graphics.opacity =
      sim.belloSpeechTimerSec < 0.3 ? Math.max(0, sim.belloSpeechTimerSec / 0.3) : 1;
    this.belloSpeechActor.graphics.isVisible = true;
  }

  private drawBelloSpeechBubble(ctx: CanvasRenderingContext2D): void {
    if (this.belloSpeechText.length === 0) {
      return;
    }
    const cx = BELLO_SPEECH_WIDTH * 0.5;
    ctx.font = `700 13px ${UI_FONT_FAMILY}`;
    const textW = ctx.measureText(this.belloSpeechText).width;
    const boxW = Math.min(BELLO_SPEECH_WIDTH - 12, Math.max(146, textW + 28));
    const boxH = 34;
    const bx = cx - boxW * 0.5;
    const by = 4;

    // Classic EtG cream parchment speech box (ref-04)
    traceRoundedRect(ctx, bx, by, boxW, boxH, 5);
    ctx.fillStyle = this.belloSpeechAngry ? "#F7DDD8" : "#E2DFC8";
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#0E0C12";
    ctx.stroke();

    // Inner parchment bevel shadow
    ctx.strokeStyle = this.belloSpeechAngry ? "#D89A92" : "#BFB89C";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx + 2.5, by + 2.5, boxW - 5, boxH - 5);

    // Downward pointer tail toward Bello
    ctx.fillStyle = this.belloSpeechAngry ? "#F7DDD8" : "#E2DFC8";
    ctx.beginPath();
    ctx.moveTo(cx - 7, by + boxH - 1);
    ctx.lineTo(cx, by + boxH + 10);
    ctx.lineTo(cx + 7, by + boxH - 1);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#0E0C12";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx - 7, by + boxH);
    ctx.lineTo(cx, by + boxH + 10);
    ctx.lineTo(cx + 7, by + boxH);
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = this.belloSpeechAngry ? "#7F1D1D" : "#141010";
    ctx.fillText(this.belloSpeechText, cx, by + boxH * 0.5 + 0.5);
  }

  private syncTorchGlows(sim: GungeonSimulation): void {
    if (sim.phase === "select") {
      for (const slot of this.torchGlowSlots) {
        if (slot.actor.graphics.isVisible) {
          slot.actor.graphics.isVisible = false;
        }
      }
      return;
    }

    const room = sim.getCurrentRoom();
    const chamber = sim.floor.chamber;
    const tile = TILE_SIZE;
    const width = room.width;
    const height = room.height;
    const t = sim.runTimeSec;
    const hasInnerBossSconces = room.cols >= 26;
    const hasCornerBraziers = room.kind !== "shop";

    this.applyTorchGlowSlot(this.torchGlowSlots[0], chamber, true, tile * 3.5, tile * 0.5, t, 0);
    this.applyTorchGlowSlot(
      this.torchGlowSlots[1],
      chamber,
      true,
      width - tile * 3.5,
      tile * 0.5,
      t,
      1.7,
    );
    this.applyTorchGlowSlot(
      this.torchGlowSlots[2],
      chamber,
      hasInnerBossSconces,
      tile * 8.5,
      tile * 0.5,
      t,
      3.1,
    );
    this.applyTorchGlowSlot(
      this.torchGlowSlots[3],
      chamber,
      hasInnerBossSconces,
      width - tile * 8.5,
      tile * 0.5,
      t,
      4.6,
    );
    this.applyTorchGlowSlot(
      this.torchGlowSlots[4],
      chamber,
      hasCornerBraziers,
      tile,
      height - tile,
      t,
      2.4,
    );
    this.applyTorchGlowSlot(
      this.torchGlowSlots[5],
      chamber,
      hasCornerBraziers,
      width - tile,
      height - tile,
      t,
      5.2,
    );

    if (this.lastTorchChamber !== chamber) {
      this.lastTorchChamber = chamber;
      evictTorchGlowsExcept(chamber);
    }
  }

  private applyTorchGlowSlot(
    slot: TorchGlowSlot | undefined,
    chamber: 1 | 2 | 3,
    visible: boolean,
    x: number,
    y: number,
    timeSec: number,
    phase: number,
  ): void {
    if (!slot) {
      return;
    }
    if (!visible) {
      if (slot.actor.graphics.isVisible) {
        slot.actor.graphics.isVisible = false;
      }
      if (slot.lastChamber !== -1 && slot.lastChamber !== chamber) {
        slot.actor.graphics.remove("default");
        slot.lastChamber = -1;
      }
      return;
    }
    if (slot.lastChamber !== chamber) {
      slot.lastChamber = chamber;
      slot.actor.graphics.use(getTorchGlowCanvas(chamber, slot.variant));
      slot.actor.graphics.anchor = vec(slot.anchorX, slot.anchorY);
    }
    const flicker = sampleTorchFlicker(timeSec, phase);
    const scale = slot.variant === "sconce" ? 0.98 + flicker * 0.025 : 0.97 + flicker * 0.03;
    slot.actor.pos.setTo(x, y);
    slot.actor.scale.setTo(scale, scale);
    slot.actor.graphics.opacity = 0.88 + flicker * 0.1;
    slot.actor.graphics.isVisible = true;
  }

  private syncChestSunbeam(sim: GungeonSimulation): void {
    const room = sim.getCurrentRoom();
    if (sim.phase === "select" || room.kind !== "chest") {
      this.releaseChestSunbeam();
      return;
    }

    if (!this.chestSunbeamAttached) {
      this.chestSunbeamAttached = true;
      this.chestSunbeamActor.graphics.use(getChestSunbeamCanvas());
      this.chestSunbeamActor.graphics.anchor = vec(0, 0);
    }
    const scaleY = (room.height * 0.5 - TILE_SIZE * 0.5) / 260;
    this.chestSunbeamActor.pos.setTo(room.width * 0.5 - 120, TILE_SIZE * 0.5);
    this.chestSunbeamActor.scale.setTo(1, Number.isFinite(scaleY) && scaleY > 0 ? scaleY : 1);
    this.chestSunbeamActor.graphics.opacity = 0.9 + Math.sin(sim.runTimeSec * 1.4) * 0.08;
    this.chestSunbeamActor.graphics.isVisible = true;
  }

  // ============================================================================
  // Below-Entity Floor FX Pass (z = 2): Decals, Goop, Summoning Sigils, Torches
  // ============================================================================

  private drawFloorFx(ctx: ExcaliburGraphicsContext): void {
    const sim = this.latestSim;
    if (!sim || sim.phase === "select") {
      return;
    }
    this.floorPoints.reset();
    const room = sim.getCurrentRoom();

    ctx.save();
    this.drawFloorDecals(ctx, room);
    this.drawGoopHazards(ctx, sim);
    this.drawSummonSigils(ctx, sim);
    this.drawLiveTorchesAndBraziers(ctx, sim, room);
    ctx.restore();
  }

  private drawFloorDecals(ctx: ExcaliburGraphicsContext, room: RoomData): void {
    for (const decal of room.decals) {
      const s = decal.scale > 0 ? decal.scale : 1;
      if (decal.kind === "scorch") {
        ctx.drawCircle(this.floorPoints.next(decal.x, decal.y), 22 * s, COLOR_DECAL_SCORCH_OUTER);
        ctx.drawCircle(this.floorPoints.next(decal.x, decal.y), 12 * s, COLOR_DECAL_SCORCH_INNER);
      } else if (decal.kind === "splinters") {
        const c = Math.cos(decal.rotation);
        const sn = Math.sin(decal.rotation);
        ctx.drawLine(
          this.floorPoints.next(decal.x - c * 10 * s, decal.y - sn * 10 * s),
          this.floorPoints.next(decal.x + c * 10 * s, decal.y + sn * 10 * s),
          COLOR_DECAL_SPLINTER,
          2.6,
        );
        ctx.drawLine(
          this.floorPoints.next(decal.x - sn * 7 * s, decal.y + c * 7 * s),
          this.floorPoints.next(decal.x + sn * 8 * s, decal.y - c * 4 * s),
          COLOR_DECAL_SPLINTER,
          2.0,
        );
      } else if (decal.kind === "pot-shards") {
        ctx.drawCircle(
          this.floorPoints.next(decal.x - 5, decal.y - 2),
          3.2 * s,
          COLOR_DECAL_POT_SHARD,
        );
        ctx.drawCircle(
          this.floorPoints.next(decal.x + 5, decal.y + 3),
          2.8 * s,
          COLOR_DECAL_POT_SHARD,
        );
        ctx.drawCircle(
          this.floorPoints.next(decal.x + 1, decal.y - 5),
          2.4 * s,
          COLOR_DECAL_POT_SHARD,
        );
      } else if (decal.kind === "slime") {
        ctx.drawCircle(this.floorPoints.next(decal.x, decal.y), 14 * s, COLOR_DECAL_SLIME);
        ctx.drawCircle(
          this.floorPoints.next(decal.x - 4 * s, decal.y - 3 * s),
          4 * s,
          COLOR_DECAL_SLIME_HI,
        );
      } else {
        ctx.drawCircle(this.floorPoints.next(decal.x, decal.y), 8 * s, COLOR_DECAL_BRASS);
      }
    }
  }

  private drawGoopHazards(ctx: ExcaliburGraphicsContext, sim: GungeonSimulation): void {
    const t = sim.runTimeSec;
    for (const hazard of sim.hazards) {
      if (!hazard.alive || hazard.kind === "missile-target") {
        continue;
      }

      const tplIdx = Math.abs(hazard.id) & 3;
      const lobes = GOOP_LOBE_TEMPLATES[tplIdx] ?? GOOP_LOBE_TEMPLATES[0];
      const droplets = GOOP_DROPLET_OFFSETS[tplIdx] ?? GOOP_DROPLET_OFFSETS[0];
      if (!lobes || !droplets) {
        continue;
      }
      const rot = (hazard.id * 1.6180339) % (Math.PI * 2);
      const rotCos = Math.cos(rot);
      const rotSin = Math.sin(rot);

      if (hazard.kind === "fire") {
        if (hazard.timerSec < FIRE_IGNITE_DELAY_SEC) {
          const prog = clampUnit(hazard.timerSec / FIRE_IGNITE_DELAY_SEC);
          const spreadR = hazard.radius * (0.42 + 0.58 * prog);
          for (let i = 0; i < lobes.length; i += 1) {
            const lobe = lobes[i];
            if (!lobe) {
              continue;
            }
            const lx = hazard.x + (lobe.dx * rotCos - lobe.dy * rotSin) * spreadR;
            const ly = hazard.y + (lobe.dx * rotSin + lobe.dy * rotCos) * spreadR * 0.86;
            ctx.drawCircle(
              this.floorPoints.next(lx, ly),
              Math.max(4, spreadR * lobe.r),
              COLOR_FIRE_RIM,
            );
          }
          this.drawRingWithPool(
            ctx,
            this.floorPoints,
            hazard.x,
            hazard.y,
            spreadR * 0.92,
            HAZARD_COS,
            HAZARD_SIN,
            COLOR_FIRE_MID,
            2.2,
          );
          ctx.drawCircle(
            this.floorPoints.next(hazard.x, hazard.y),
            Math.max(5, spreadR * 0.28),
            COLOR_FIRE_CORE,
          );
          continue;
        }

        const r = hazard.radius;
        const breath = 1 + Math.sin(t * 11 + hazard.id) * 0.035;
        const pulse = 0.82 + Math.sin(t * 14 + hazard.id * 1.3) * 0.045;

        // Pass 1: Continuous irregular crimson-scorched oil rim + satellite ember droplets
        for (let i = 0; i < lobes.length; i += 1) {
          const lobe = lobes[i];
          if (!lobe) {
            continue;
          }
          const lx = hazard.x + (lobe.dx * rotCos - lobe.dy * rotSin) * r;
          const ly = hazard.y + (lobe.dx * rotSin + lobe.dy * rotCos) * r * 0.86;
          ctx.drawCircle(this.floorPoints.next(lx, ly), r * lobe.r * breath, COLOR_FIRE_RIM);
        }
        for (let i = 0; i < droplets.length; i += 1) {
          const d = droplets[i];
          if (!d) {
            continue;
          }
          ctx.drawCircle(
            this.floorPoints.next(
              hazard.x + (d.dx * rotCos - d.dy * rotSin) * r,
              hazard.y + (d.dx * rotSin + d.dy * rotCos) * r * 0.86,
            ),
            Math.max(2.6, r * d.r),
            COLOR_FIRE_OUTER,
          );
        }

        // Pass 2: Vivid molten orange flame bed + glowing golden-amber interior core
        for (let i = 0; i < lobes.length; i += 1) {
          const lobe = lobes[i];
          if (!lobe) {
            continue;
          }
          const lx = hazard.x + (lobe.dx * rotCos - lobe.dy * rotSin) * r * 0.88;
          const ly = hazard.y + (lobe.dx * rotSin + lobe.dy * rotCos) * r * 0.76;
          ctx.drawCircle(this.floorPoints.next(lx, ly), r * lobe.r * pulse, COLOR_FIRE_OUTER);
        }
        ctx.drawCircle(
          this.floorPoints.next(hazard.x + Math.sin(t * 16 + hazard.id) * 2.5, hazard.y - 1.5),
          Math.max(6, r * 0.44),
          COLOR_FIRE_MID,
        );

        // Pass 3: 4 animated dancing flame tongues distributed across organic lobes
        for (let i = 0; i < 4; i += 1) {
          const lobe = lobes[i + 1] ?? lobes[0];
          if (!lobe) {
            continue;
          }
          const distScale = i === 0 ? 0.32 : 0.8;
          const fx = hazard.x + (lobe.dx * rotCos - lobe.dy * rotSin) * r * distScale;
          const fy = hazard.y + (lobe.dx * rotSin + lobe.dy * rotCos) * r * distScale * 0.8;
          const phase = hazard.id * 1.7 + i * 2.3;
          const sway = Math.sin(t * 18 + phase) * 3.8;
          const tongueH = 11 + (i % 3) * 3.2 + Math.sin(t * 15 + phase) * 2.8;
          const baseR = Math.max(4.2, r * (i === 0 ? 0.18 : 0.14));

          ctx.drawCircle(this.floorPoints.next(fx, fy), baseR, COLOR_FIRE_MID);
          ctx.drawLine(
            this.floorPoints.next(fx, fy - 1),
            this.floorPoints.next(fx + sway, fy - tongueH * 1.1),
            COLOR_FIRE_CORE,
            Math.max(2.4, baseR * 0.82),
          );
        }

        // Pass 4: 2 rising glowing ember sparks
        for (let i = 0; i < 2; i += 1) {
          const emberT = (t * 1.35 + hazard.id * 0.29 + i * 0.47) % 1;
          const sign = i === 0 ? 1 : -1;
          const ex = hazard.x + sign * rotCos * r * 0.36 + Math.sin(emberT * 7 + i * 2.1) * 5;
          const ey = hazard.y + sign * rotSin * r * 0.28 - 4 - emberT * 26;
          ctx.drawCircle(
            this.floorPoints.next(ex, ey),
            Math.max(1.2, 2.2 * (1 - emberT * 0.55)),
            COLOR_FIRE_EMBER,
          );
        }
      } else if (hazard.kind === "water") {
        const r = hazard.radius;
        const ripple = 1 + Math.sin(t * 4.2 + hazard.id) * 0.028;

        // Pass 1: Irregular dark wet puddle edge + splashed satellite droplet
        for (let i = 0; i < lobes.length; i += 1) {
          const lobe = lobes[i];
          if (!lobe) {
            continue;
          }
          const lx = hazard.x + (lobe.dx * rotCos - lobe.dy * rotSin) * r;
          const ly = hazard.y + (lobe.dx * rotSin + lobe.dy * rotCos) * r * 0.86;
          ctx.drawCircle(this.floorPoints.next(lx, ly), r * lobe.r * ripple, COLOR_WATER_RIM);
        }
        const drop = droplets[0];
        if (drop) {
          ctx.drawCircle(
            this.floorPoints.next(
              hazard.x + (drop.dx * rotCos - drop.dy * rotSin) * r,
              hazard.y + (drop.dx * rotSin + drop.dy * rotCos) * r * 0.86,
            ),
            Math.max(2.6, r * drop.r),
            COLOR_WATER_OUTER,
          );
        }

        // Pass 2: Translucent cerulean interior body
        for (let i = 0; i < lobes.length; i += 1) {
          const lobe = lobes[i];
          if (!lobe) {
            continue;
          }
          const lx = hazard.x + (lobe.dx * rotCos - lobe.dy * rotSin) * r * 0.88;
          const ly = hazard.y + (lobe.dx * rotSin + lobe.dy * rotCos) * r * 0.76;
          ctx.drawCircle(this.floorPoints.next(lx, ly), r * lobe.r * 0.84, COLOR_WATER_OUTER);
        }

        // Pass 3: Shallow shimmer pool + crisp animated specular glint ripples & sparkle
        ctx.drawCircle(
          this.floorPoints.next(hazard.x - 2, hazard.y - 2),
          r * 0.42,
          COLOR_WATER_INNER,
        );
        const seg = Math.max(6, r * 0.22);
        for (let i = 0; i < 2; i += 1) {
          const phase = t * 3.6 + hazard.id * 1.4 + i * 2.2;
          const wx = hazard.x + (i === 0 ? -0.18 : 0.16) * r + Math.sin(phase) * 2.5;
          const wy = hazard.y + (i === 0 ? -0.18 : 0.18) * r;
          const waveY = Math.sin(phase * 1.3) * 2.2;
          ctx.drawLine(
            this.floorPoints.next(wx - seg, wy),
            this.floorPoints.next(wx + seg, wy + waveY),
            COLOR_WATER_GLINT,
            2.0,
          );
        }
        ctx.drawCircle(
          this.floorPoints.next(
            hazard.x - r * 0.24 + Math.sin(t * 2.8 + hazard.id) * 2,
            hazard.y - r * 0.2,
          ),
          2.6,
          COLOR_WATER_SPARKLE,
        );
      } else {
        // Poison goop: irregular toxic splatter + luminous core + animated rising bubbles
        const r = hazard.radius;
        const pulse = 1 + Math.sin(t * 5.2 + hazard.id) * 0.035;

        // Pass 1: Dark toxic moss-green edge
        for (let i = 0; i < lobes.length; i += 1) {
          const lobe = lobes[i];
          if (!lobe) {
            continue;
          }
          const lx = hazard.x + (lobe.dx * rotCos - lobe.dy * rotSin) * r;
          const ly = hazard.y + (lobe.dx * rotSin + lobe.dy * rotCos) * r * 0.86;
          ctx.drawCircle(this.floorPoints.next(lx, ly), r * lobe.r * pulse, COLOR_POISON_RIM);
        }

        // Pass 2: Vibrant emerald acid body + luminous chartreuse bubbling core
        for (let i = 0; i < lobes.length; i += 1) {
          const lobe = lobes[i];
          if (!lobe) {
            continue;
          }
          const lx = hazard.x + (lobe.dx * rotCos - lobe.dy * rotSin) * r * 0.88;
          const ly = hazard.y + (lobe.dx * rotSin + lobe.dy * rotCos) * r * 0.76;
          ctx.drawCircle(this.floorPoints.next(lx, ly), r * lobe.r * 0.82, COLOR_POISON_OUTER);
        }
        ctx.drawCircle(this.floorPoints.next(hazard.x, hazard.y), r * 0.42, COLOR_POISON_INNER);

        // Pass 3: 3 animated swelling & popping toxic bubbles distributed across lobes
        for (let i = 0; i < 3; i += 1) {
          const lobe = lobes[i + 1] ?? lobes[0];
          if (!lobe) {
            continue;
          }
          const bubblePhase = (t * 1.9 + hazard.id * 0.43 + i * 0.31) % 1;
          const bx = hazard.x + (lobe.dx * rotCos - lobe.dy * rotSin) * r * 0.78;
          const by = hazard.y + (lobe.dx * rotSin + lobe.dy * rotCos) * r * 0.66 - bubblePhase * 7;
          const br = 2.2 + Math.sin(bubblePhase * Math.PI) * 3.0;
          ctx.drawCircle(this.floorPoints.next(bx, by), br + 1.0, COLOR_POISON_BUBBLE_RIM);
          ctx.drawCircle(
            this.floorPoints.next(bx - br * 0.16, by - br * 0.16),
            Math.max(1.4, br * 0.85),
            COLOR_POISON_BUBBLE,
          );
        }
      }
    }
  }

  private drawSummonSigils(ctx: ExcaliburGraphicsContext, sim: GungeonSimulation): void {
    for (const sigil of sim.summonSigils) {
      if (!sigil.alive) {
        continue;
      }
      const progress = sigil.durationSec > 0 ? clampUnit(sigil.timerSec / sigil.durationSec, 0) : 0;
      const baseR = 16 + progress * 10;
      const rot = sim.runTimeSec * 4.5 + sigil.id;

      ctx.drawCircle(this.floorPoints.next(sigil.x, sigil.y), baseR + 4, COLOR_SIGIL_GLOW);
      this.drawRingWithPool(
        ctx,
        this.floorPoints,
        sigil.x,
        sigil.y,
        baseR,
        HAZARD_COS,
        HAZARD_SIN,
        COLOR_SIGIL_RING,
        2.4,
      );

      // Rotating inner 4-point arcane cross
      for (let i = 0; i < 4; i += 1) {
        const a = rot + (i * Math.PI) / 2;
        const c = Math.cos(a);
        const s = Math.sin(a);
        ctx.drawLine(
          this.floorPoints.next(sigil.x + c * 4, sigil.y + s * 4),
          this.floorPoints.next(sigil.x + c * baseR, sigil.y + s * baseR),
          COLOR_SIGIL_INNER,
          1.8,
        );
      }

      // Vertical summoning beam intensifying just before spawn
      const beamH = 18 + progress * 48;
      ctx.drawLine(
        this.floorPoints.next(sigil.x, sigil.y),
        this.floorPoints.next(sigil.x, sigil.y - beamH),
        COLOR_SIGIL_BEAM,
        4 + progress * 8,
      );
      ctx.drawCircle(
        this.floorPoints.next(sigil.x, sigil.y),
        3.5 + progress * 4,
        COLOR_SIGIL_INNER,
      );
    }
  }

  private drawLiveTorchesAndBraziers(
    ctx: ExcaliburGraphicsContext,
    sim: GungeonSimulation,
    room: RoomData,
  ): void {
    const tile = TILE_SIZE;
    const width = room.width;
    const height = room.height;
    const chamber = sim.floor.chamber;
    const t = sim.runTimeSec;

    const flameOuter = chamber === 2 ? COLOR_TORCH_FLAME_PROPER_OUTER : COLOR_TORCH_FLAME_OUTER;
    const flameMid = chamber === 2 ? COLOR_TORCH_FLAME_PROPER_MID : COLOR_TORCH_FLAME_MID;

    // North wall sconces (mounted cleanly on iron brackets drawn in art.ts; soft radial glows live on torchGlowSlots)
    this.drawTorchFlame(ctx, tile * 3.5, tile * 1.02, t, 0, flameOuter, flameMid);
    this.drawTorchFlame(ctx, width - tile * 3.5, tile * 1.02, t, 1.7, flameOuter, flameMid);
    if (room.cols >= 26) {
      this.drawTorchFlame(ctx, tile * 8.5, tile * 1.02, t, 3.1, flameOuter, flameMid);
      this.drawTorchFlame(ctx, width - tile * 8.5, tile * 1.02, t, 4.6, flameOuter, flameMid);
    }

    // Standing corner iron braziers (outside shop)
    if (room.kind !== "shop") {
      this.drawTorchFlame(ctx, tile * 1.55, height - tile * 1.62, t, 2.4, flameOuter, flameMid);
      this.drawTorchFlame(
        ctx,
        width - tile * 1.55,
        height - tile * 1.62,
        t,
        5.2,
        flameOuter,
        flameMid,
      );
    }
  }

  private drawTorchFlame(
    ctx: ExcaliburGraphicsContext,
    cx: number,
    cy: number,
    timeSec: number,
    phase: number,
    flameOuter: Color,
    flameMid: Color,
  ): void {
    const flicker = sampleTorchFlicker(timeSec, phase);

    // 3-layer flickering teardrop flame
    const sway = flicker * 1.4;
    ctx.drawCircle(this.floorPoints.next(cx + sway * 0.5, cy - 2), 6.2 + flicker * 0.7, flameOuter);
    ctx.drawCircle(this.floorPoints.next(cx + sway, cy - 5), 4.2 + flicker * 0.45, flameMid);
    ctx.drawCircle(this.floorPoints.next(cx + sway * 0.6, cy - 3), 2.4, COLOR_TORCH_FLAME_CORE);

    // Tiny rising ember spark
    const emberT = (timeSec * 1.4 + phase * 0.37) % 1;
    const ex = cx + Math.sin(emberT * 6 + phase) * 5;
    const ey = cy - 7 - emberT * 22;
    ctx.drawCircle(this.floorPoints.next(ex, ey), 1.5 * (1 - emberT * 0.5), COLOR_TORCH_FLAME_CORE);
  }

  // ============================================================================
  // Above-Entity Combat FX Pass (z = 35)
  // ============================================================================

  private drawOverlay(ctx: ExcaliburGraphicsContext): void {
    const sim = this.latestSim;
    if (!sim || sim.phase === "select") {
      return;
    }

    this.points.reset();
    const room = sim.getCurrentRoom();

    ctx.save();

    if (room.kind === "chest") {
      this.drawChestLightShaft(ctx, sim, room);
    }

    this.drawMissileTargets(ctx, sim);
    this.drawTableDurability(ctx, room);
    this.drawBulletHalosAndTrails(ctx, sim);
    this.drawDodgeAndAuras(ctx, sim);
    this.drawEnemyTelegraphsAndStatus(ctx, sim);
    this.drawMuzzleFlashes(ctx);
    this.drawFireballExplosions(ctx);
    this.drawBlankWaves(ctx, sim, room);
    this.drawReloadBar(ctx, sim);
    this.drawAimReticle(ctx, sim);

    ctx.restore();
  }

  private drawChestLightShaft(
    ctx: ExcaliburGraphicsContext,
    sim: GungeonSimulation,
    room: RoomData,
  ): void {
    const cx = room.width * 0.5;
    const cy = room.height * 0.5;
    const topX = cx + 84;
    const topY = TILE_SIZE * 0.65;

    // Smooth tapered volumetric god-ray shaft lives on cached chestSunbeamActor (z = 34.5);
    // render gently drifting, softly twinkling golden dust motes inside the shaft (ref-08).
    const moteCount = 9;
    for (let i = 0; i < moteCount; i += 1) {
      const moteT = (sim.runTimeSec * 0.11 + i * (1 / moteCount)) % 1;
      const halfSpan = 10 + moteT * 28;
      const driftX = Math.sin(sim.runTimeSec * 1.15 + i * 2.1) * halfSpan;
      const mx = topX + (cx - topX) * moteT + driftX;
      const my = topY + (cy + 6 - topY) * moteT;
      const twinkle =
        Math.sin(moteT * Math.PI) * (0.65 + 0.35 * Math.sin(sim.runTimeSec * 3.2 + i * 1.7));
      const colorIdx = Math.max(
        0,
        Math.min(SUNBEAM_MOTE_COLORS.length - 1, Math.floor(twinkle * SUNBEAM_MOTE_COLORS.length)),
      );
      const moteColor = SUNBEAM_MOTE_COLORS[colorIdx];
      if (!moteColor) {
        continue;
      }
      ctx.drawCircle(this.points.next(mx, my), 1.3 + (i % 3) * 0.45, moteColor);
    }
  }

  private drawMissileTargets(ctx: ExcaliburGraphicsContext, sim: GungeonSimulation): void {
    for (const hazard of sim.hazards) {
      if (!hazard.alive || hazard.kind !== "missile-target") {
        continue;
      }
      const progress =
        Number.isFinite(hazard.durationSec) && hazard.durationSec > 0
          ? clampUnit(hazard.timerSec / hazard.durationSec)
          : 0;
      const pulse = 1 + Math.sin(sim.runTimeSec * 22 + hazard.id) * 0.06;
      const r = hazard.radius * pulse;
      ctx.drawCircle(this.points.next(hazard.x, hazard.y), r, COLOR_MISSILE_FILL);
      this.drawRingWithPool(
        ctx,
        this.points,
        hazard.x,
        hazard.y,
        r,
        HAZARD_COS,
        HAZARD_SIN,
        COLOR_MISSILE_RING,
        2.5,
      );

      const innerR = Math.max(4, hazard.radius * (1 - progress * 0.85));
      const innerCos = innerR <= 14 ? TELEGRAPH_COS : HAZARD_COS;
      const innerSin = innerR <= 14 ? TELEGRAPH_SIN : HAZARD_SIN;
      this.drawRingWithPool(
        ctx,
        this.points,
        hazard.x,
        hazard.y,
        innerR,
        innerCos,
        innerSin,
        COLOR_MISSILE_INNER,
        1.8,
      );

      const armOuter = r + 7;
      const armInner = Math.max(6, r * 0.45);
      ctx.drawLine(
        this.points.next(hazard.x - armOuter, hazard.y),
        this.points.next(hazard.x - armInner, hazard.y),
        COLOR_MISSILE_RING,
        2.2,
      );
      ctx.drawLine(
        this.points.next(hazard.x + armInner, hazard.y),
        this.points.next(hazard.x + armOuter, hazard.y),
        COLOR_MISSILE_RING,
        2.2,
      );
      ctx.drawLine(
        this.points.next(hazard.x, hazard.y - armOuter),
        this.points.next(hazard.x, hazard.y - armInner),
        COLOR_MISSILE_RING,
        2.2,
      );
      ctx.drawLine(
        this.points.next(hazard.x, hazard.y + armInner),
        this.points.next(hazard.x, hazard.y + armOuter),
        COLOR_MISSILE_RING,
        2.2,
      );
    }
  }

  private drawBulletHalosAndTrails(ctx: ExcaliburGraphicsContext, sim: GungeonSimulation): void {
    for (const proj of sim.projectiles) {
      if (!proj.alive || proj.owner === "enemy") {
        continue;
      }
      const speed = Math.hypot(proj.vx, proj.vy);
      if (speed > 40) {
        const inv = 1 / speed;
        const tailLen = proj.visual === "player-rocket" ? 18 : 13;
        const trailColor =
          proj.visual === "player-cyan"
            ? COLOR_PLAYER_CYAN_TRAIL
            : proj.visual === "player-magenta"
              ? COLOR_PLAYER_MAGENTA_TRAIL
              : COLOR_PLAYER_BRASS_TRAIL;
        ctx.drawLine(
          this.points.next(proj.x, proj.y),
          this.points.next(proj.x - proj.vx * inv * tailLen, proj.y - proj.vy * inv * tailLen),
          trailColor,
          Math.max(2.2, proj.radius * 0.65),
        );
      }
    }
  }

  private drawTableDurability(ctx: ExcaliburGraphicsContext, room: RoomData): void {
    for (const table of room.tables) {
      if (table.broken || !table.flipped || table.hp >= table.maxHp) {
        continue;
      }
      const ratio =
        Number.isFinite(table.maxHp) && table.maxHp > 0 ? clampUnit(table.hp / table.maxHp) : 0;
      const barW = 36;
      const barH = 4;
      const bx = table.x - barW * 0.5;
      const by = table.y + (table.orientation === "vertical" ? 34 : 20);
      ctx.drawRectangle(this.points.next(bx, by), barW, barH, COLOR_TABLE_HP_BG);
      if (ratio > 0) {
        ctx.drawRectangle(
          this.points.next(bx + 1, by + 1),
          (barW - 2) * ratio,
          barH - 2,
          COLOR_TABLE_HP_FILL,
        );
      }
    }
  }

  private drawDodgeAndAuras(ctx: ExcaliburGraphicsContext, sim: GungeonSimulation): void {
    const p = sim.player;
    if (p.isRolling) {
      // Curved pale-grey motion/dust smear arc trailing behind airborne dodge roll (ref-01)
      const perpX = -p.rollDirY;
      const perpY = p.rollDirX;
      ctx.drawLine(
        this.points.next(p.x - p.rollDirX * 8, p.y + 6 - p.rollDirY * 8),
        this.points.next(p.x - p.rollDirX * 24 + perpX * 4, p.y + 10 - p.rollDirY * 24 + perpY * 4),
        COLOR_DODGE_SMEAR_0,
        5.5,
      );
      ctx.drawLine(
        this.points.next(p.x - p.rollDirX * 24 + perpX * 4, p.y + 10 - p.rollDirY * 24 + perpY * 4),
        this.points.next(p.x - p.rollDirX * 40 - perpX * 2, p.y + 12 - p.rollDirY * 40 - perpY * 2),
        COLOR_DODGE_SMEAR_1,
        3.5,
      );
      ctx.drawCircle(
        this.points.next(p.x - p.rollDirX * 42, p.y + 12 - p.rollDirY * 42),
        3.8,
        COLOR_DODGE_SMEAR_2,
      );
      if (p.rollElapsedSec <= ROLL_IFRAME_SEC) {
        this.drawRingWithPool(
          ctx,
          this.points,
          p.x,
          p.y - 4,
          20,
          HAZARD_COS,
          HAZARD_SIN,
          COLOR_DODGE_IFRAME_RING,
          2.0,
        );
      }
    }

    if (p.rageSec > 0) {
      const r = 24 + Math.sin(sim.runTimeSec * 16) * 2.5;
      this.drawRingWithPool(
        ctx,
        this.points,
        p.x,
        p.y,
        r,
        HAZARD_COS,
        HAZARD_SIN,
        COLOR_RAGE_AURA,
        2.5,
      );
    }

    if (p.leadSkinSec > 0) {
      const r = 23 + Math.sin(sim.runTimeSec * 20) * 2;
      this.drawRingWithPool(
        ctx,
        this.points,
        p.x,
        p.y,
        r,
        HAZARD_COS,
        HAZARD_SIN,
        COLOR_LEAD_SKIN_AURA,
        2.8,
      );
    }
  }

  private drawEnemyTelegraphsAndStatus(
    ctx: ExcaliburGraphicsContext,
    sim: GungeonSimulation,
  ): void {
    for (const enemy of sim.enemies) {
      if (!enemy.alive) {
        continue;
      }

      // Enemy attack telegraph glint ring + 4-point star near weapon muzzle
      if (enemy.telegraphSec > 0 && enemy.telegraphDurationSec > 0) {
        const progress = 1 - clampUnit(enemy.telegraphSec / enemy.telegraphDurationSec, 0);
        const aim = Number.isFinite(enemy.aimAngle) ? enemy.aimAngle : 0;
        const dist = enemy.isBoss ? 34 : 18;
        const gx = enemy.x + Math.cos(aim) * dist;
        const gy = enemy.y + Math.sin(aim) * dist;
        const ringR = Math.max(3, 13 * (1 - progress * 0.65));

        this.drawRingWithPool(
          ctx,
          this.points,
          gx,
          gy,
          ringR,
          TELEGRAPH_COS,
          TELEGRAPH_SIN,
          COLOR_TELEGRAPH_RING,
          2.0,
        );
        const starLen = 5 + progress * 7;
        ctx.drawLine(
          this.points.next(gx - starLen, gy),
          this.points.next(gx + starLen, gy),
          COLOR_TELEGRAPH_CORE,
          2.0,
        );
        ctx.drawLine(
          this.points.next(gx, gy - starLen),
          this.points.next(gx, gy + starLen),
          COLOR_TELEGRAPH_CORE,
          2.0,
        );
      }

      if (enemy.enraged) {
        const r = enemy.radius + 10 + Math.sin(sim.runTimeSec * 14) * 3;
        this.drawRingWithPool(
          ctx,
          this.points,
          enemy.x,
          enemy.y,
          r,
          HAZARD_COS,
          HAZARD_SIN,
          COLOR_BOSS_ENRAGE_RING,
          3,
        );
      }

      if (enemy.burnSec > 0) {
        const f = Math.sin(sim.runTimeSec * 20 + enemy.id) * 4;
        ctx.drawCircle(this.points.next(enemy.x + f, enemy.y - 10), 4.5, COLOR_FIRE_MID);
        ctx.drawCircle(this.points.next(enemy.x - f * 0.6, enemy.y - 14), 2.5, COLOR_FIRE_CORE);
      }

      if (enemy.poisonSec > 0) {
        const b = Math.sin(sim.runTimeSec * 10 + enemy.id) * 5;
        ctx.drawCircle(this.points.next(enemy.x + b, enemy.y - 12), 3.2, COLOR_POISON_BUBBLE);
      }

      if (enemy.stunSec > 0) {
        const headY = enemy.y - (enemy.isBoss ? 48 : 26);
        for (let i = 0; i < 3; i += 1) {
          const angle = sim.runTimeSec * 7 + (i * Math.PI * 2) / 3;
          const sx = enemy.x + Math.cos(angle) * 14;
          const sy = headY + Math.sin(angle) * 4.5;
          ctx.drawCircle(this.points.next(sx, sy), 2.8, COLOR_STUN_STAR);
        }
      }
    }
  }

  private drawMuzzleFlashes(ctx: ExcaliburGraphicsContext): void {
    for (const flash of this.muzzleFlashes) {
      if (!flash.active) {
        continue;
      }
      const ratio = clampUnit(flash.remainingSec / MUZZLE_FLASH_DURATION_SEC, 0);
      const s = flash.scale * (0.65 + ratio * 0.55);
      const c = Math.cos(flash.aimAngle);
      const sn = Math.sin(flash.aimAngle);
      const px = -sn;
      const py = c;

      // Directional jagged starburst flame cone (ref-01 / ref-05)
      const fwdLen = 22 * s;
      const sideLen = 11 * s;
      ctx.drawLine(
        this.points.next(flash.x, flash.y),
        this.points.next(flash.x + c * fwdLen, flash.y + sn * fwdLen),
        COLOR_MUZZLE_TIP,
        6 * s,
      );
      ctx.drawLine(
        this.points.next(flash.x + c * 3, flash.y + sn * 3),
        this.points.next(
          flash.x + c * (fwdLen * 0.65) + px * sideLen,
          flash.y + sn * (fwdLen * 0.65) + py * sideLen,
        ),
        COLOR_MUZZLE_TIP,
        3.2 * s,
      );
      ctx.drawLine(
        this.points.next(flash.x + c * 3, flash.y + sn * 3),
        this.points.next(
          flash.x + c * (fwdLen * 0.65) - px * sideLen,
          flash.y + sn * (fwdLen * 0.65) - py * sideLen,
        ),
        COLOR_MUZZLE_TIP,
        3.2 * s,
      );
      ctx.drawLine(
        this.points.next(flash.x, flash.y),
        this.points.next(flash.x + c * (fwdLen * 0.72), flash.y + sn * (fwdLen * 0.72)),
        COLOR_MUZZLE_MID,
        4.2 * s,
      );
      ctx.drawCircle(
        this.points.next(flash.x + c * 4 * s, flash.y + sn * 4 * s),
        5.2 * s,
        COLOR_MUZZLE_CORE,
      );
    }
  }

  private drawFireballExplosions(ctx: ExcaliburGraphicsContext): void {
    for (const exp of this.explosions) {
      if (!exp.active) {
        continue;
      }
      const t = clampUnit(exp.ageSec / EXPLOSION_DURATION_SEC, 1);
      const invT = 1 - t;
      const stepIdx = Math.max(
        0,
        Math.min(FADE_PALETTE_STEPS, Math.round(invT * FADE_PALETTE_STEPS)),
      );
      const ringColor = EXPLOSION_RING_COLORS[stepIdx];
      const smokeColor = SMOKE_PUFF_COLORS[stepIdx];

      // 6 radial trails of expanding tan-grey smoke puffs (ref-03)
      if (smokeColor) {
        for (let i = 0; i < SMOKE_TRAIL_COS.length; i += 1) {
          const ca = SMOKE_TRAIL_COS[i] ?? 1;
          const sa = SMOKE_TRAIL_SIN[i] ?? 0;
          const reach = exp.maxRadius * (0.42 + t * 0.85);
          ctx.drawCircle(
            this.points.next(exp.x + ca * reach, exp.y + sa * reach),
            (6 + t * 5) * invT + 2.5,
            smokeColor,
          );
          ctx.drawCircle(
            this.points.next(exp.x + ca * reach * 0.65, exp.y + sa * reach * 0.65),
            (4.5 + t * 3.5) * invT + 2,
            smokeColor,
          );
        }
      }

      // Multi-lobed stylized cartoon fireball (red-orange fringe -> gold web -> pure white pods, ref-03)
      if (t < 0.76) {
        const fireT = t / 0.76;
        const expand = Math.sin(Math.min(1, fireT * 1.35) * Math.PI * 0.5) * (1 - fireT * 0.35);
        const coreR = exp.maxRadius * 0.56 * expand;

        // Outer fiery red-orange lobes
        for (let i = 0; i < FIREBALL_LOBE_COS.length; i += 1) {
          const lx = exp.x + (FIREBALL_LOBE_COS[i] ?? 1) * coreR * 0.52;
          const ly = exp.y + (FIREBALL_LOBE_SIN[i] ?? 0) * coreR * 0.52;
          ctx.drawCircle(this.points.next(lx, ly), coreR * 0.64, COLOR_FIREBALL_FRINGE);
        }

        // Golden-yellow flame webbing
        ctx.drawCircle(this.points.next(exp.x, exp.y), coreR * 0.92, COLOR_FIREBALL_WEB);
        for (let i = 0; i < FIREBALL_WEB_COS.length; i += 1) {
          const lx = exp.x + (FIREBALL_WEB_COS[i] ?? 1) * coreR * 0.38;
          const ly = exp.y + (FIREBALL_WEB_SIN[i] ?? 0) * coreR * 0.38;
          ctx.drawCircle(this.points.next(lx, ly), coreR * 0.5, COLOR_FIREBALL_WEB);
        }

        // Pure white hot inner pods
        if (fireT < 0.62) {
          const podR = coreR * 0.52 * (1 - fireT * 0.5);
          ctx.drawCircle(this.points.next(exp.x, exp.y), podR, COLOR_FIREBALL_POD);
          ctx.drawCircle(
            this.points.next(exp.x - podR * 0.5, exp.y - podR * 0.3),
            podR * 0.65,
            COLOR_FIREBALL_POD,
          );
          ctx.drawCircle(
            this.points.next(exp.x + podR * 0.5, exp.y + podR * 0.28),
            podR * 0.6,
            COLOR_FIREBALL_POD,
          );
        }
      }

      // Expanding crimson shockwave ring
      if (ringColor) {
        const ringR = exp.maxRadius * (0.28 + t * 0.95);
        this.drawRingWithPool(
          ctx,
          this.points,
          exp.x,
          exp.y,
          ringR,
          HAZARD_COS,
          HAZARD_SIN,
          ringColor,
          4.2 * (1 - t * 0.55),
        );
      }
    }
  }

  private drawBlankWaves(
    ctx: ExcaliburGraphicsContext,
    sim: GungeonSimulation,
    room: RoomData,
  ): void {
    // Brief cyan-white room micro-flash on Blank / Armor break
    if (this.blankFlashSec > 0) {
      const idx = Math.max(
        0,
        Math.min(
          FADE_PALETTE_STEPS,
          Math.round((this.blankFlashSec / BLANK_FLASH_DURATION_SEC) * FADE_PALETTE_STEPS),
        ),
      );
      const flashColor = BLANK_FLASH_COLORS[idx];
      if (flashColor) {
        ctx.drawRectangle(this.points.next(0, 0), room.width, room.height, flashColor);
      }
    }

    for (const wave of sim.blankWaves) {
      const t =
        Number.isFinite(wave.durationSec) && wave.durationSec > 0
          ? clampUnit(wave.ageSec / wave.durationSec, 1)
          : 1;
      const fade = Math.max(0, 1 - t);
      const stepIdx = Math.max(
        0,
        Math.min(FADE_PALETTE_STEPS, Math.round(fade * FADE_PALETTE_STEPS)),
      );
      const glowColor = BLANK_GLOW_COLORS[stepIdx];
      const outerColor = BLANK_OUTER_COLORS[stepIdx];
      const innerColor = BLANK_INNER_COLORS[stepIdx];
      if (!glowColor || !outerColor || !innerColor) {
        continue;
      }
      this.drawRingWithPool(
        ctx,
        this.points,
        wave.x,
        wave.y,
        wave.radius + 2,
        BLANK_COS,
        BLANK_SIN,
        glowColor,
        14,
      );
      this.drawRingWithPool(
        ctx,
        this.points,
        wave.x,
        wave.y,
        wave.radius,
        BLANK_COS,
        BLANK_SIN,
        outerColor,
        6.5,
      );
      if (wave.radius > 10) {
        this.drawRingWithPool(
          ctx,
          this.points,
          wave.x,
          wave.y,
          wave.radius - 4.5,
          BLANK_COS,
          BLANK_SIN,
          innerColor,
          2.4,
        );
      }
    }
  }

  private drawReloadBar(ctx: ExcaliburGraphicsContext, sim: GungeonSimulation): void {
    const p = sim.player;
    if (sim.phase !== "playing") {
      return;
    }

    const barW = 42;
    const barH = 5;
    const bx = p.x - barW * 0.5;
    const by = p.y - 34;

    if (!p.isReloading) {
      if (this.reloadCompleteFlashSec > 0) {
        ctx.drawRectangle(this.points.next(bx - 1, by - 1), barW + 2, barH + 2, COLOR_RELOAD_FLASH);
      }
      return;
    }

    const ratio =
      Number.isFinite(p.reloadDurationSec) && p.reloadDurationSec > 0
        ? clampUnit(p.reloadElapsedSec / p.reloadDurationSec, 1)
        : 1;

    ctx.drawRectangle(this.points.next(bx - 1, by - 1), barW + 2, barH + 2, COLOR_RELOAD_BORDER);
    ctx.drawRectangle(this.points.next(bx, by), barW, barH, COLOR_RELOAD_BG);
    ctx.drawRectangle(this.points.next(bx + 1, by + 1), barW - 2, barH - 2, COLOR_RELOAD_TRACK);
    if (ratio > 0) {
      ctx.drawRectangle(
        this.points.next(bx + 1, by + 1),
        (barW - 2) * ratio,
        barH - 2,
        COLOR_RELOAD_FILL,
      );
    }
    const needleX = bx + 1 + (barW - 2) * ratio;
    ctx.drawLine(
      this.points.next(needleX, by - 2),
      this.points.next(needleX, by + barH + 2),
      COLOR_RELOAD_NEEDLE,
      2.5,
    );
  }

  private drawAimReticle(ctx: ExcaliburGraphicsContext, sim: GungeonSimulation): void {
    if (!this.showReticle || sim.phase !== "playing") {
      return;
    }

    const p = sim.player;
    const tx = this.aimWorldX;
    const ty = this.aimWorldY;
    if (
      !Number.isFinite(tx) ||
      !Number.isFinite(ty) ||
      !Number.isFinite(p.x) ||
      !Number.isFinite(p.y)
    ) {
      return;
    }

    if (this.usingGamepad) {
      const dx = tx - p.x;
      const dy = ty - p.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 38) {
        const nx = dx / dist;
        const ny = dy / dist;
        const startDist = 26;
        const usable = dist - startDist - 12;
        if (usable > 8) {
          for (let i = 0; i < SIGHT_DOT_COUNT; i += 1) {
            const frac = (i + 0.5) / SIGHT_DOT_COUNT;
            const d = startDist + usable * frac;
            const dotColor = SIGHT_DOT_COLORS[i];
            if (!dotColor) {
              continue;
            }
            ctx.drawCircle(this.points.next(p.x + nx * d, p.y + ny * d), 2.1, dotColor);
          }
        }
      }
    }

    const gap = p.isReloading ? 8.5 : 5.5;
    const tick = 6.5;
    const tickColor = p.isReloading ? COLOR_RETICLE_RELOAD : COLOR_RETICLE_NORMAL;

    ctx.drawLine(
      this.points.next(tx - gap - tick - 1, ty),
      this.points.next(tx - gap + 1, ty),
      COLOR_RETICLE_SHADOW,
      4.5,
    );
    ctx.drawLine(
      this.points.next(tx + gap - 1, ty),
      this.points.next(tx + gap + tick + 1, ty),
      COLOR_RETICLE_SHADOW,
      4.5,
    );
    ctx.drawLine(
      this.points.next(tx, ty - gap - tick - 1),
      this.points.next(tx, ty - gap + 1),
      COLOR_RETICLE_SHADOW,
      4.5,
    );
    ctx.drawLine(
      this.points.next(tx, ty + gap - 1),
      this.points.next(tx, ty + gap + tick + 1),
      COLOR_RETICLE_SHADOW,
      4.5,
    );

    ctx.drawLine(
      this.points.next(tx - gap - tick, ty),
      this.points.next(tx - gap, ty),
      tickColor,
      2.2,
    );
    ctx.drawLine(
      this.points.next(tx + gap, ty),
      this.points.next(tx + gap + tick, ty),
      tickColor,
      2.2,
    );
    ctx.drawLine(
      this.points.next(tx, ty - gap - tick),
      this.points.next(tx, ty - gap),
      tickColor,
      2.2,
    );
    ctx.drawLine(
      this.points.next(tx, ty + gap),
      this.points.next(tx, ty + gap + tick),
      tickColor,
      2.2,
    );

    ctx.drawCircle(this.points.next(tx, ty), 2.2, COLOR_RETICLE_CENTER);
  }

  private drawRingWithPool(
    ctx: ExcaliburGraphicsContext,
    pool: VecPool,
    cx: number,
    cy: number,
    radius: number,
    cosTable: readonly number[],
    sinTable: readonly number[],
    color: Color,
    lineWidth: number,
  ): void {
    const count = cosTable.length;
    for (let i = 0; i < count; i += 1) {
      const next = (i + 1) % count;
      const c0 = cosTable[i] ?? 0;
      const s0 = sinTable[i] ?? 0;
      const c1 = cosTable[next] ?? 0;
      const s1 = sinTable[next] ?? 0;
      ctx.drawLine(
        pool.next(cx + c0 * radius, cy + s0 * radius),
        pool.next(cx + c1 * radius, cy + s1 * radius),
        color,
        lineWidth,
      );
    }
  }
}
