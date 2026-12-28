import {
  Actor,
  BoundingBox,
  CollisionType,
  Color,
  CoordPlane,
  vec,
  type Canvas,
  type ExcaliburGraphicsContext,
  type Scene,
} from "excalibur";
import { detachNonLabelGraphics, optimizeStaticActor } from "../../shared/poolable.ts";
import { createCrispCanvas, traceRoundedRect, UI_FONT_FAMILY } from "../../shared/ui.ts";
import { VecPool } from "../../shared/vecPool.ts";
import {
  drawInlineHintLine,
  type InlineHintToken,
  type XboxGlyphId,
} from "../../shared/xboxIcons.ts";
import {
  evictTorchGlowsExcept,
  getChestSunbeamCanvas,
  getTorchGlowCanvas,
  releaseChestSunbeamCache,
  type TorchGlowVariant,
} from "./art.ts";
import {
  BREACH_CHAR_SPOTS,
  BREACH_KEEP_DOOR_POS,
  BREACH_ROOM_HEIGHT,
  BREACH_ROOM_WIDTH,
  BREACH_UNLOCK_STAND_POS,
} from "./breach.ts";
import { GUNS } from "./catalog.ts";
import {
  CHEST_FUSE_DURATION_SEC,
  EMPTY_THROW_CHARGE_SEC,
  MAX_ACTIVE_PROJECTILES,
  ROLL_IFRAME_SEC,
  TILE_SIZE,
  WALL_MARGIN_BOTTOM,
  WALL_MARGIN_TOP,
  WALL_MARGIN_X,
} from "./constants.ts";
import { PixelVfxEngine, type MuzzleLightPalette, type VfxAtlasLike } from "./pixelVfx.ts";
import type { GungeonSimulation } from "./simulation.ts";
import type {
  BeamState,
  BossKind,
  ChamberNumber,
  EnemyKind,
  GamePhase,
  GunId,
  GungeoneerId,
  InteractPrompt,
  RectBox,
  RoomData,
  SimEvent,
  WalkableBreachState,
} from "./types.ts";

const Z_TORCH_GLOW = 1.5;
const Z_FLOOR_FX = 2;
const Z_SHOP_PRICES = 11;
const Z_BREACH_HINTS = 34;
const Z_CHEST_SUNBEAM = 34.5;
const Z_DARKNESS = 34.6;
const Z_FX_OVERLAY = 35;
const Z_INTERACT_PILL = 36;
const Z_BELLO_SPEECH = 37;
const Z_WORLD_POPUP = 38;
// Screen-space atmospheric perimeter vignette: above dungeon world & FX (<= 38), strictly below HUD (41..46) & overlays (>= 56)
const Z_ATMOSPHERIC_VIGNETTE = 39.5;
const VIGNETTE_CANVAS_W = 640;
const VIGNETTE_CANVAS_H = 360;

const BLANK_RING_SEGMENTS = 44;
const HAZARD_RING_SEGMENTS = 20;
const TELEGRAPH_RING_SEGMENTS = 12;
const FADE_PALETTE_STEPS = 16;
const SIGHT_DOT_COUNT = 7;
const CURVED_BEAM_SEGMENTS = 8;

const INTERACT_PILL_WIDTH = 304;
const INTERACT_PILL_HEIGHT = 36;
const SHOP_PRICE_STRIP_WIDTH = 560;
const SHOP_PRICE_STRIP_HEIGHT = 34;
const BELLO_SPEECH_WIDTH = 340;
const BELLO_SPEECH_HEIGHT = 56;
const WORLD_POPUP_WIDTH = 260;
const WORLD_POPUP_HEIGHT = 34;
const DARKNESS_SPOTLIGHT_SIZE = 512;
const DARKNESS_HALF = DARKNESS_SPOTLIGHT_SIZE * 0.5;

const MAX_MUZZLE_FLASHES = 12;
const MUZZLE_FLASH_DURATION_SEC = 0.068;
const MAX_FRAME_EVENT_SKIPS = 24;
const MAX_BULLET_FLOOR_GLOWS = 16;
const RELOAD_COMPLETE_FLASH_SEC = 0.16;
const BLANK_FLASH_DURATION_SEC = 0.09;
const WORLD_POPUP_DURATION_SEC = 1.15;

// Ammonomicon lectern position in walkable Breach (symmetric opposite Ox & Cadence stand)
const BREACH_AMMONOMICON_POS = { x: 775, y: 145 } as const;
const BREACH_ORB_TABLE_POS = { x: BREACH_ROOM_WIDTH * 0.5, y: 286 } as const;

const BREACH_CHAR_LABELS: Readonly<Record<GungeoneerId, string>> = {
  marine: "MARINE",
  hunter: "HUNTER",
  convict: "CONVICT",
  pilot: "PILOT",
};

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
const BLANK_FLASH_COLORS: readonly Color[] = Array.from(
  { length: FADE_PALETTE_STEPS + 1 },
  (_, i) => Color.fromRGB(210, 248, 255, (i / FADE_PALETTE_STEPS) * 0.19),
);
const SIGHT_DOT_COLORS: readonly Color[] = Array.from({ length: SIGHT_DOT_COUNT }, (_, i) => {
  const fade = 1 - (i + 0.5) / SIGHT_DOT_COUNT;
  return Color.fromRGB(255, 244, 200, 0.42 * fade);
});

// 5-Chamber Torch / Lantern / Brazier / Lava flame core colors
const COLOR_TORCH_FLAME_KEEP_OUTER = Color.fromRGB(255, 95, 14, 0.92);
const COLOR_TORCH_FLAME_KEEP_MID = Color.fromRGB(255, 184, 42, 0.96);
const COLOR_TORCH_FLAME_PROPER_OUTER = Color.fromRGB(36, 184, 255, 0.92);
const COLOR_TORCH_FLAME_PROPER_MID = Color.fromRGB(130, 240, 255, 0.96);
const COLOR_TORCH_FLAME_MINE_OUTER = Color.fromRGB(232, 134, 18, 0.92);
const COLOR_TORCH_FLAME_MINE_MID = Color.fromRGB(255, 212, 86, 0.96);
const COLOR_TORCH_FLAME_HOLLOW_OUTER = Color.fromRGB(24, 198, 240, 0.94);
const COLOR_TORCH_FLAME_HOLLOW_MID = Color.fromRGB(142, 244, 255, 0.98);
const COLOR_TORCH_FLAME_FORGE_OUTER = Color.fromRGB(255, 58, 16, 0.95);
const COLOR_TORCH_FLAME_FORGE_MID = Color.fromRGB(255, 164, 34, 0.98);
const COLOR_TORCH_FLAME_CORE = Color.fromRGB(255, 248, 168, 0.98);
const COLOR_TORCH_LANTERN_FRAME = Color.fromRGB(48, 36, 26, 0.92);

// Chamber 5 Forge lava pit shimmer
const COLOR_FORGE_LAVA_RIM = Color.fromRGB(255, 84, 18, 0.52);
const COLOR_FORGE_LAVA_CORE = Color.fromRGB(255, 196, 56, 0.64);

// Breach central blue-orb table pulse
const COLOR_BREACH_ORB_GLOW = Color.fromRGB(56, 198, 255, 0.24);
const COLOR_BREACH_ORB_RING = Color.fromRGB(146, 236, 255, 0.62);

// Volumetric Chest Sunbeam drifting dust motes
const SUNBEAM_MOTE_COLORS: readonly Color[] = [
  Color.fromRGB(255, 248, 206, 0.28),
  Color.fromRGB(255, 248, 208, 0.48),
  Color.fromRGB(255, 250, 218, 0.68),
  Color.fromRGB(255, 252, 232, 0.82),
];

// Persistent Floor Decals
const COLOR_DECAL_SCORCH_OUTER = Color.fromRGB(16, 11, 18, 0.48);
const COLOR_DECAL_SCORCH_INNER = Color.fromRGB(9, 6, 12, 0.68);
const COLOR_DECAL_SCORCH_CORE = Color.fromRGB(4, 3, 6, 0.8);
const COLOR_DECAL_SCORCH_CRACK = Color.fromRGB(46, 38, 54, 0.72);
const COLOR_DECAL_SPLINTER = Color.fromRGB(122, 74, 38, 0.82);
const COLOR_DECAL_POT_SHARD = Color.fromRGB(86, 108, 168, 0.82);
const COLOR_DECAL_SLIME = Color.fromRGB(178, 28, 46, 0.52);
const COLOR_DECAL_SLIME_HI = Color.fromRGB(238, 86, 106, 0.45);
const COLOR_DECAL_BRASS = Color.fromRGB(34, 24, 18, 0.34);
const COLOR_CASING_FLOOR_GLINT = Color.fromRGB(255, 250, 214, 0.94);

// Subtle tight ground shadow-tint strictly beneath giant boss/jammed/rocket projectiles (zero halos on normal bullets!)
const COLOR_BULLET_GLOW_BOSS = Color.fromRGB(255, 58, 26, 0.11);
const COLOR_BULLET_GLOW_ORANGE = Color.fromRGB(255, 128, 32, 0.1);
const COLOR_BULLET_GLOW_JAMMED = Color.fromRGB(196, 20, 32, 0.11);

// Missile Target Reticle & High Dragun Phase 2 Safe-Pocket / Heart
const COLOR_MISSILE_FILL = Color.fromRGB(255, 30, 45, 0.18);
const COLOR_MISSILE_RING = Color.fromRGB(255, 42, 54, 0.92);
const COLOR_MISSILE_INNER = Color.fromRGB(255, 224, 120, 0.88);
const COLOR_DRAGUN_POCKET_FILL = Color.fromRGB(38, 244, 176, 0.18);
const COLOR_DRAGUN_POCKET_RING = Color.fromRGB(58, 252, 188, 0.92);
const COLOR_DRAGUN_POCKET_INNER = Color.fromRGB(218, 255, 240, 0.88);
const COLOR_DRAGUN_HEART_GLOW = Color.fromRGB(255, 38, 66, 0.28);
const COLOR_DRAGUN_HEART_RING = Color.fromRGB(255, 82, 92, 0.94);
const COLOR_DRAGUN_HEART_GOLD = Color.fromRGB(255, 224, 96, 0.92);

// Summoning Sigils
const COLOR_SIGIL_GLOW = Color.fromRGB(255, 28, 46, 0.24);
const COLOR_SIGIL_RING = Color.fromRGB(255, 42, 58, 0.88);
const COLOR_SIGIL_INNER = Color.fromRGB(255, 188, 176, 0.92);
const COLOR_SIGIL_BEAM = Color.fromRGB(255, 92, 98, 0.38);

// Player Bullet Trails
const COLOR_PLAYER_BRASS_TRAIL = Color.fromRGB(255, 214, 92, 0.48);
const COLOR_PLAYER_CYAN_TRAIL = Color.fromRGB(72, 236, 255, 0.55);
const COLOR_PLAYER_MAGENTA_TRAIL = Color.fromRGB(236, 98, 255, 0.55);
const COLOR_PLAYER_ELECTRIC_TRAIL = Color.fromRGB(116, 232, 255, 0.72);
const COLOR_PLAYER_SWORD_TRAIL = Color.fromRGB(130, 248, 255, 0.74);

// Continuous Beams & Sniper Laser Sightline (ref-09)
const COLOR_BEAM_CORE_WHITE = Color.fromRGB(255, 255, 255, 0.97);
const COLOR_BEAM_HELIX_MAGENTA = Color.fromRGB(255, 88, 198, 0.88);
const COLOR_BEAM_WATER_FOAM = Color.fromRGB(210, 248, 255, 0.86);
const COLOR_BEAM_FIRE_GOLD = Color.fromRGB(255, 228, 92, 0.94);
const COLOR_SNIPER_GLOW = Color.fromRGB(255, 24, 36, 0.32);
const COLOR_SNIPER_LINE = Color.fromRGB(255, 48, 56, 0.88);
const COLOR_SNIPER_LOCK = Color.fromRGB(255, 218, 212, 0.96);

// Burning Chest Fuse
const COLOR_FUSE_CORD = Color.fromRGB(54, 42, 34, 0.95);
const COLOR_FUSE_SPARK_OUTER = Color.fromRGB(255, 92, 20, 0.94);
const COLOR_FUSE_SPARK_CORE = Color.fromRGB(255, 248, 152, 0.98);
const COLOR_FUSE_DANGER_RING = Color.fromRGB(255, 56, 42, 0.72);

// Cannonbalrog Shadow Darkness & Glowing Eyes
const COLOR_DARKNESS_CURTAIN = Color.fromRGB(4, 3, 10, 0.88);
const COLOR_BOSS_EYE_GLOW = Color.fromRGB(255, 32, 96, 0.52);
const COLOR_BOSS_EYE_IRIS = Color.fromRGB(255, 84, 138, 0.96);
const COLOR_BOSS_EYE_PUPIL = Color.fromRGB(255, 244, 248, 0.98);

// Dodge Roll, Auras & Enemy Telegraphs / Status
const COLOR_DODGE_IFRAME_RING = Color.fromRGB(168, 238, 255, 0.52);
const COLOR_LEAD_SKIN_AURA = Color.fromRGB(206, 224, 242, 0.74);
const COLOR_RAGE_AURA = Color.fromRGB(239, 68, 68, 0.62);
const COLOR_PETRIFIED_RING = Color.fromRGB(164, 174, 192, 0.84);
const COLOR_BOSS_ENRAGE_RING = Color.fromRGB(255, 64, 48, 0.74);
const COLOR_JAMMED_AURA = Color.fromRGB(168, 14, 24, 0.72);
const COLOR_JAMMED_CORE = Color.fromRGB(255, 44, 52, 0.88);
const COLOR_GORGUN_GAZE_RING = Color.fromRGB(214, 114, 255, 0.88);
const COLOR_GORGUN_GAZE_CORE = Color.fromRGB(255, 236, 255, 0.92);
const COLOR_STUN_STAR = Color.fromRGB(126, 242, 255, 0.92);
const COLOR_FIRE_MID = Color.fromRGB(255, 166, 34, 0.86);
const COLOR_FIRE_CORE = Color.fromRGB(255, 244, 148, 0.94);
const COLOR_POISON_BUBBLE = Color.fromRGB(218, 255, 156, 0.92);
const COLOR_CHILL_CRYSTAL = Color.fromRGB(130, 236, 255, 0.88);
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

const COLOR_BURN_BORDER = Color.fromRGB(255, 176, 82, 0.94);
const COLOR_BURN_BG = Color.fromRGB(24, 10, 10, 0.92);
const COLOR_BURN_FILL_LOW = Color.fromRGB(255, 126, 28, 0.96);
const COLOR_BURN_FILL_HIGH = Color.fromRGB(255, 48, 28, 0.98);
const COLOR_CHARGE_CYAN = Color.fromRGB(72, 232, 255, 0.95);
const COLOR_CHARGE_READY = Color.fromRGB(255, 244, 144, 0.98);

const COLOR_RETICLE_SHADOW = Color.fromRGB(10, 12, 16, 0.78);
const COLOR_RETICLE_NORMAL = Color.fromRGB(255, 248, 224, 0.95);
const COLOR_RETICLE_RELOAD = Color.fromRGB(255, 196, 56, 0.92);
const COLOR_RETICLE_CENTER = Color.fromRGB(255, 76, 66, 0.95);

// Muzzle Flashes (ref-01 / ref-05) — crisp pixel-stepped jagged cone accents per weapon palette
const COLOR_MUZZLE_TIP = Color.fromRGB(255, 114, 24, 0.94);
const COLOR_MUZZLE_MID = Color.fromRGB(255, 228, 62, 0.96);
const COLOR_MUZZLE_CORE = Color.fromRGB(255, 255, 244, 0.99);
const COLOR_MUZZLE_CYAN_TIP = Color.fromRGB(38, 186, 255, 0.94);
const COLOR_MUZZLE_CYAN_MID = Color.fromRGB(142, 244, 255, 0.96);
const COLOR_MUZZLE_PURPLE_TIP = Color.fromRGB(196, 64, 255, 0.94);
const COLOR_MUZZLE_PURPLE_MID = Color.fromRGB(244, 164, 255, 0.96);
const COLOR_MUZZLE_FIRE_TIP = Color.fromRGB(255, 68, 18, 0.96);
const COLOR_MUZZLE_FIRE_MID = Color.fromRGB(255, 206, 56, 0.98);

interface FxSimReadView {
  readonly phase: GamePhase;
  readonly activeBeams?: readonly BeamState[];
  readonly breach?: WalkableBreachState | null;
  readonly darknessSec?: number;
}

interface RoomDarknessView {
  readonly id: number;
  readonly darknessSec?: number;
}

interface BeamColorSet {
  readonly glow: Color;
  readonly mid: Color;
  readonly spark: Color;
}

interface MuzzleFlashState {
  active: boolean;
  x: number;
  y: number;
  aimAngle: number;
  scale: number;
  remainingSec: number;
  palette: MuzzleLightPalette;
}

interface SurfaceNormalScratch {
  nx: number;
  ny: number;
  surface: "stone" | "wood";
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
  lastKey: string;
}

interface ExtendedTorchRgb {
  readonly core: readonly [number, number, number];
  readonly mid: readonly [number, number, number];
  readonly outer: readonly [number, number, number];
  readonly peakAlpha: number;
}

const EXTENDED_TORCH_PALETTE: Readonly<Record<4 | 5 | "breach", ExtendedTorchRgb>> = {
  // Chamber 4: The Hollow (spectral icy cyan torches, ref-12)
  4: { core: [204, 252, 255], mid: [82, 228, 255], outer: [24, 148, 232], peakAlpha: 0.36 },
  // Chamber 5: The Forge (molten lava orange-crimson glows)
  5: { core: [255, 198, 92], mid: [255, 96, 22], outer: [198, 36, 12], peakAlpha: 0.38 },
  // Walkable Breach twilight courtyard warm fireplace & archway torches
  breach: { core: [255, 218, 122], mid: [255, 148, 46], outer: [204, 84, 20], peakAlpha: 0.36 },
};

const extendedTorchGlowCache = new Map<string, Canvas>();
const beamColorCache = new Map<string, BeamColorSet>();

function readSimExtensions(sim: FxSimReadView): FxSimReadView {
  return sim;
}

function readRoomDarkness(room: RoomDarknessView): number {
  return room.darknessSec ?? 0;
}

function clampUnit(value: number, fallback = 0): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;
}

function sampleTorchFlicker(timeSec: number, phase: number): number {
  return Math.sin(timeSec * 32 + phase) * 0.55 + Math.sin(timeSec * 37.5 + phase * 2.1) * 0.45;
}

function rgbaStr(rgb: readonly [number, number, number], alpha: number): string {
  return `rgba(${String(rgb[0])}, ${String(rgb[1])}, ${String(rgb[2])}, ${alpha.toFixed(4)})`;
}

function getExtendedTorchGlowCanvas(keyKind: 4 | 5 | "breach", variant: TorchGlowVariant): Canvas {
  const key = `${String(keyKind)}|${variant}`;
  const existing = extendedTorchGlowCache.get(key);
  if (existing) {
    return existing;
  }

  const pal = EXTENDED_TORCH_PALETTE[keyKind];
  const isSconce = variant === "sconce";
  const w = isSconce ? 192 : 144;
  const h = isSconce ? 148 : 144;

  const canvas = createCrispCanvas({
    width: w,
    height: h,
    quality: 1,
    cache: true,
    draw(ctx) {
      ctx.clearRect(0, 0, w, h);
      if (isSconce) {
        const cx = w * 0.5;
        const floorGrad = ctx.createRadialGradient(cx, 54, 4, cx, 54, 92);
        floorGrad.addColorStop(0, rgbaStr(pal.mid, pal.peakAlpha * 0.62));
        floorGrad.addColorStop(0.28, rgbaStr(pal.mid, pal.peakAlpha * 0.38));
        floorGrad.addColorStop(0.58, rgbaStr(pal.outer, pal.peakAlpha * 0.16));
        floorGrad.addColorStop(1, rgbaStr(pal.outer, 0));
        ctx.fillStyle = floorGrad;
        ctx.fillRect(0, 0, w, h);

        const wallGrad = ctx.createRadialGradient(cx, 24, 2, cx, 24, 72);
        wallGrad.addColorStop(0, rgbaStr(pal.core, pal.peakAlpha * 0.86));
        wallGrad.addColorStop(0.26, rgbaStr(pal.mid, pal.peakAlpha * 0.5));
        wallGrad.addColorStop(0.62, rgbaStr(pal.outer, pal.peakAlpha * 0.16));
        wallGrad.addColorStop(1, rgbaStr(pal.outer, 0));
        ctx.fillStyle = wallGrad;
        ctx.fillRect(0, 0, w, h);
        return;
      }

      const gx = variant === "brazier-sw" ? 22 : w - 22;
      const gy = h - 25;
      const grad = ctx.createRadialGradient(gx, gy, 3, gx, gy, 114);
      grad.addColorStop(0, rgbaStr(pal.core, pal.peakAlpha * 0.96));
      grad.addColorStop(0.22, rgbaStr(pal.mid, pal.peakAlpha * 0.62));
      grad.addColorStop(0.55, rgbaStr(pal.outer, pal.peakAlpha * 0.22));
      grad.addColorStop(1, rgbaStr(pal.outer, 0));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    },
  });

  extendedTorchGlowCache.set(key, canvas);
  return canvas;
}

function evictExtendedTorchGlowsExcept(keep: 4 | 5 | "breach" | null): void {
  const prefix = keep === null ? null : `${String(keep)}|`;
  for (const key of extendedTorchGlowCache.keys()) {
    if (prefix === null || !key.startsWith(prefix)) {
      extendedTorchGlowCache.delete(key);
    }
  }
}

function parseHexRgb(hex: string): readonly [number, number, number] {
  const clean = hex.startsWith("#") ? hex.slice(1) : hex;
  if (clean.length === 6) {
    const r = Number.parseInt(clean.slice(0, 2), 16);
    const g = Number.parseInt(clean.slice(2, 4), 16);
    const b = Number.parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r, g, b];
    }
  }
  return [255, 160, 48];
}

function getBeamColors(colorHex: string): BeamColorSet {
  const cached = beamColorCache.get(colorHex);
  if (cached) {
    return cached;
  }
  const [r, g, b] = parseHexRgb(colorHex);
  const set: BeamColorSet = {
    glow: Color.fromRGB(r, g, b, 0.28),
    mid: Color.fromRGB(r, g, b, 0.9),
    spark: Color.fromRGB(Math.min(255, r + 60), Math.min(255, g + 60), Math.min(255, b + 60), 0.94),
  };
  if (beamColorCache.size < 32) {
    beamColorCache.set(colorHex, set);
  }
  return set;
}

function getMuzzlePaletteForGun(gunId: GunId): MuzzleLightPalette {
  const def = GUNS[gunId];
  if (def.beamElement === "fire" || def.explosiveRadius > 0) {
    return "fire";
  }
  if (def.bulletVisual === "player-electric") {
    return "electric";
  }
  if (def.bulletVisual === "player-cyan" || def.beamElement === "water") {
    return "cyan";
  }
  if (def.bulletVisual === "player-magenta") {
    return "purple";
  }
  return "warm";
}

function getMuzzleScaleForGun(gunId: GunId, shake: number): number {
  const def = GUNS[gunId];
  if (def.explosiveRadius > 0 || gunId === "railgun" || gunId === "megahand") {
    return 1.62;
  }
  if (def.pelletCount >= 4 || gunId === "sniper-rifle" || gunId === "magnum") {
    return 1.38;
  }
  if (shake >= 4) {
    return 1.32;
  }
  if (
    gunId === "marine-sidearm" ||
    gunId === "rusty-sidearm" ||
    gunId === "budget-revolver" ||
    gunId === "rogue-special"
  ) {
    return 0.88;
  }
  return 1.08;
}

function getEnemyMuzzleProfile(enemyKind?: EnemyKind | BossKind): {
  readonly scale: number;
  readonly casingKind: "brass" | "red" | "blue";
} {
  if (enemyKind === "gatling-gull" || enemyKind === "high-dragun") {
    return { scale: 1.72, casingKind: "brass" };
  }
  if (
    enemyKind === "bullet-king" ||
    enemyKind === "beholster" ||
    enemyKind === "cannonbalrog" ||
    enemyKind === "kill-pillar" ||
    enemyKind === "gorgun" ||
    enemyKind === "trigger-smiley" ||
    enemyKind === "trigger-shades"
  ) {
    return { scale: 1.5, casingKind: "brass" };
  }
  if (enemyKind === "red-shotgun") {
    return { scale: 1.28, casingKind: "red" };
  }
  if (enemyKind === "blue-shotgun") {
    return { scale: 1.28, casingKind: "blue" };
  }
  if (enemyKind === "sniper-shell" || enemyKind === "gun-nut") {
    return { scale: 1.18, casingKind: "brass" };
  }
  return { scale: 0.94, casingKind: "brass" };
}

function computeBoxOutwardNormal(
  px: number,
  py: number,
  box: RectBox,
  out: SurfaceNormalScratch,
  surface: "stone" | "wood",
): number {
  const cx = Math.max(box.x, Math.min(box.x + box.w, px));
  const cy = Math.max(box.y, Math.min(box.y + box.h, py));
  const dx = px - cx;
  const dy = py - cy;
  const distSq = dx * dx + dy * dy;
  if (distSq > 0.001) {
    const d = Math.sqrt(distSq);
    out.nx = dx / d;
    out.ny = dy / d;
    out.surface = surface;
    return d;
  }
  // Inside box: push out toward nearest edge
  const dLeft = Math.abs(px - box.x);
  const dRight = Math.abs(box.x + box.w - px);
  const dTop = Math.abs(py - box.y);
  const dBot = Math.abs(box.y + box.h - py);
  const minD = Math.min(dLeft, dRight, dTop, dBot);
  out.surface = surface;
  if (minD === dLeft) {
    out.nx = -1;
    out.ny = 0;
  } else if (minD === dRight) {
    out.nx = 1;
    out.ny = 0;
  } else if (minD === dTop) {
    out.nx = 0;
    out.ny = -1;
  } else {
    out.nx = 0;
    out.ny = 1;
  }
  return minD;
}

const SURFACE_NORMAL_CANDIDATE: SurfaceNormalScratch = { nx: 0, ny: 1, surface: "stone" };

function computeRoomSurfaceNormal(
  room: RoomData | null | undefined,
  x: number,
  y: number,
  fallbackVx: number,
  fallbackVy: number,
  out: SurfaceNormalScratch,
): number {
  let bestDist = Number.POSITIVE_INFINITY;
  out.nx = 0;
  out.ny = 1;
  out.surface = "stone";

  if (room) {
    // 1. Outer room walls
    const dLeft = Math.abs(x - WALL_MARGIN_X);
    if (dLeft < bestDist) {
      bestDist = dLeft;
      out.nx = 1;
      out.ny = 0;
      out.surface = "stone";
    }
    const dRight = Math.abs(room.width - WALL_MARGIN_X - x);
    if (dRight < bestDist) {
      bestDist = dRight;
      out.nx = -1;
      out.ny = 0;
      out.surface = "stone";
    }
    const dTop = Math.abs(y - WALL_MARGIN_TOP);
    if (dTop < bestDist) {
      bestDist = dTop;
      out.nx = 0;
      out.ny = 1;
      out.surface = "stone";
    }
    const dBottom = Math.abs(room.height - WALL_MARGIN_BOTTOM - y);
    if (dBottom < bestDist) {
      bestDist = dBottom;
      out.nx = 0;
      out.ny = -1;
      out.surface = "stone";
    }

    // 2. Stone pillars
    const candidate = SURFACE_NORMAL_CANDIDATE;
    for (let i = 0; i < room.pillarBoxes.length; i += 1) {
      const box = room.pillarBoxes[i];
      if (!box) {
        continue;
      }
      const d = computeBoxOutwardNormal(x, y, box, candidate, "stone");
      if (d < bestDist) {
        bestDist = d;
        out.nx = candidate.nx;
        out.ny = candidate.ny;
        out.surface = "stone";
      }
    }

    // 3. Non-rectangular voidBoxes (chamfered/L/T room walls)
    for (let i = 0; i < room.voidBoxes.length; i += 1) {
      const box = room.voidBoxes[i];
      if (!box) {
        continue;
      }
      const d = computeBoxOutwardNormal(x, y, box, candidate, "stone");
      if (d < bestDist) {
        bestDist = d;
        out.nx = candidate.nx;
        out.ny = candidate.ny;
        out.surface = "stone";
      }
    }

    // 4. Flipped wooden cover tables
    for (let i = 0; i < room.tables.length; i += 1) {
      const table = room.tables[i];
      if (!table || table.broken || !table.flipped) {
        continue;
      }
      const d = computeBoxOutwardNormal(x, y, table.box, candidate, "wood");
      if (d < bestDist) {
        bestDist = d;
        out.nx = candidate.nx;
        out.ny = candidate.ny;
        out.surface = "wood";
      }
    }
  }

  if (bestDist > 34) {
    const mag = Math.hypot(fallbackVx, fallbackVy);
    if (mag > 0.01) {
      out.nx = -fallbackVx / mag;
      out.ny = -fallbackVy / mag;
    }
  }
  return bestDist;
}

function isPointClearOfVoidBoxes(
  x: number,
  y: number,
  margin: number,
  voidBoxes: readonly RectBox[],
): boolean {
  for (let i = 0; i < voidBoxes.length; i += 1) {
    const box = voidBoxes[i];
    if (!box) {
      continue;
    }
    if (
      x >= box.x - margin &&
      x <= box.x + box.w + margin &&
      y >= box.y - margin &&
      y <= box.y + box.h + margin
    ) {
      return false;
    }
  }
  return true;
}

function getChamberFlameColors(chamber: ChamberNumber): readonly [Color, Color] {
  switch (chamber) {
    case 1:
      return [COLOR_TORCH_FLAME_KEEP_OUTER, COLOR_TORCH_FLAME_KEEP_MID];
    case 2:
      return [COLOR_TORCH_FLAME_PROPER_OUTER, COLOR_TORCH_FLAME_PROPER_MID];
    case 3:
      return [COLOR_TORCH_FLAME_MINE_OUTER, COLOR_TORCH_FLAME_MINE_MID];
    case 4:
      return [COLOR_TORCH_FLAME_HOLLOW_OUTER, COLOR_TORCH_FLAME_HOLLOW_MID];
    case 5:
      return [COLOR_TORCH_FLAME_FORGE_OUTER, COLOR_TORCH_FLAME_FORGE_MID];
  }
}

/**
 * Renders 5-chamber dynamic floor lighting (wall sconces, cave lanterns, cyan torches,
 * corner braziers, Forge lava glows, and Breach courtyard hearth/torches clipped inside
 * non-rectangular `room.voidBoxes`), pooled pixel-art VFX (`PixelVfxEngine`: fireballs,
 * smoke trails, pixel Goop tiles, ejected reload mags, sparks, dodge dust, melee slashes,
 * muzzle light pulses), continuous Beams & Eye-Lasers, Sniper Shell red laser sightlines,
 * burning Chest Fuses, Cannonbalrog shadow darkness spotlight + glowing eyes, High Dragun
 * Phase 2 safe-pocket glow & exposed Heart pulse, player overhead Reload + Burn + Charge
 * bars, shop price strips, Bello speech bubbles, floating Breach hints, and interact pills.
 */
export class GungeonFxOverlay {
  private readonly scene: Scene;
  private readonly pixelVfx: PixelVfxEngine;
  private readonly torchGlowSlots: readonly TorchGlowSlot[];
  private lastTorchChamber: ChamberNumber | "breach" | null = null;
  private readonly chestSunbeamActor: Actor;
  private chestSunbeamAttached = false;
  private readonly darknessActor: Actor;
  private darknessCanvas: Canvas | null = null;
  private activeDarknessSec = 0;
  private readonly breachHintsActor: Actor;
  private breachHintsCanvas: Canvas | null = null;
  private breachHintsGamepad = false;
  private breachHintsHighlight = "";
  private readonly floorFxActor: Actor;
  private readonly floorPoints = new VecPool(2048);
  private readonly overlayActor: Actor;
  private readonly points = new VecPool(3072);

  private readonly interactActor: Actor;
  private readonly interactCanvas: Canvas;
  private interactLabel = "";
  private interactAffordable = true;
  private interactGamepad = false;
  private interactGlyph: XboxGlyphId = "A";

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
  private readonly vignetteActor: Actor;
  private vignetteCanvas: Canvas | null = null;
  private worldPopupText = "";
  private worldPopupColor = "#FFE254";
  private worldPopupX = 0;
  private worldPopupY = 0;
  private worldPopupTimerSec = 0;

  private readonly muzzleFlashes: readonly MuzzleFlashState[];
  private muzzleFlashCursor = 0;
  private readonly normalScratch: SurfaceNormalScratch = { nx: 0, ny: 1, surface: "stone" };
  private readonly prevProjIds = new Int32Array(MAX_ACTIVE_PROJECTILES);
  private readonly prevProjX = new Float32Array(MAX_ACTIVE_PROJECTILES);
  private readonly prevProjY = new Float32Array(MAX_ACTIVE_PROJECTILES);
  private readonly prevProjVx = new Float32Array(MAX_ACTIVE_PROJECTILES);
  private readonly prevProjVy = new Float32Array(MAX_ACTIVE_PROJECTILES);
  private readonly prevProjRadius = new Float32Array(MAX_ACTIVE_PROJECTILES);
  private prevProjCount = 0;
  private prevProjRoomId = -1;
  private prevProjChamber = -1;
  private readonly frameSkipX = new Float32Array(MAX_FRAME_EVENT_SKIPS);
  private readonly frameSkipY = new Float32Array(MAX_FRAME_EVENT_SKIPS);
  private frameSkipCount = 0;
  private frameBlankTriggered = false;

  private reloadCompleteFlashSec = 0;
  private blankFlashSec = 0;
  private beamLightPulseTimer = 0;
  private breachAnimTimeSec = 0;

  private aimWorldX = 0;
  private aimWorldY = 0;
  private usingGamepad = false;
  private showReticle = false;

  private latestSim: GungeonSimulation | null = null;
  private latestBreach: WalkableBreachState | null = null;
  private disposed = false;

  constructor(scene: Scene, atlas?: VfxAtlasLike | null) {
    this.scene = scene;
    this.pixelVfx = new PixelVfxEngine(scene, atlas);

    this.muzzleFlashes = Array.from({ length: MAX_MUZZLE_FLASHES }, () => ({
      active: false,
      x: 0,
      y: 0,
      aimAngle: 0,
      scale: 1,
      remainingSec: 0,
      palette: "warm",
    }));

    // Pre-warmed soft radial-gradient torch & corner brazier glow actors (z = 1.5)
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
      return { actor, variant, anchorX, anchorY, lastKey: "" };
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

    // Lazy Cannonbalrog shadow darkness spotlight actor (z = 34.6; 0 MB when inactive)
    this.darknessActor = new Actor({
      name: "gungeon-darkness-spotlight",
      pos: vec(-4000, -4000),
      anchor: vec(0.5, 0.5),
      z: Z_DARKNESS,
      collisionType: CollisionType.PreventCollision,
    });
    optimizeStaticActor(this.darknessActor, { forceOnScreen: true });
    this.darknessActor.graphics.isVisible = false;
    this.scene.add(this.darknessActor);

    // Lazy Walkable Breach world station labels (z = 34; 0 MB during dungeon runs)
    this.breachHintsActor = new Actor({
      name: "gungeon-breach-hints",
      pos: vec(BREACH_ROOM_WIDTH * 0.5, BREACH_ROOM_HEIGHT * 0.5),
      anchor: vec(0.5, 0.5),
      z: Z_BREACH_HINTS,
      collisionType: CollisionType.PreventCollision,
    });
    optimizeStaticActor(this.breachHintsActor, { forceOnScreen: true });
    this.breachHintsActor.graphics.isVisible = false;
    this.scene.add(this.breachHintsActor);

    // Below-entity floor FX pass (decals, muzzle floor lights, goop accents, sigils, torches, lava)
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

    // Above-entity combat FX pass (beams, sightlines, fuses, darkness curtains+eyes, Dragun, bars)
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

    // Pre-baked cached screen-space atmospheric perimeter vignette (+1 Actor, 0 per-frame allocations)
    // Stretched 2x from 640x360 -> 1280x720 at z = 39.5 (above world <= 38, strictly below HUD 41..46)
    this.vignetteCanvas = createCrispCanvas({
      width: VIGNETTE_CANVAS_W,
      height: VIGNETTE_CANVAS_H,
      quality: 1,
      cache: true,
      draw(ctx) {
        ctx.clearRect(0, 0, VIGNETTE_CANVAS_W, VIGNETTE_CANVAS_H);
        const cx = VIGNETTE_CANVAS_W * 0.5;
        const cy = VIGNETTE_CANVAS_H * 0.5;
        const aspectY = VIGNETTE_CANVAS_H / VIGNETTE_CANVAS_W;
        // Elliptical radial gradient mapped cleanly onto 16:9 viewport:
        // center (0..0.52) = 0.0, mid-edges (~0.71) = 0.24, far corners (1.0) = 0.56
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(1, aspectY);
        const cornerR = Math.hypot(cx, cx);
        const grad = ctx.createRadialGradient(0, 0, cornerR * 0.48, 0, 0, cornerR);
        grad.addColorStop(0, "rgba(6, 5, 12, 0)");
        grad.addColorStop(0.45, "rgba(6, 5, 12, 0.24)");
        grad.addColorStop(0.76, "rgba(5, 4, 10, 0.42)");
        grad.addColorStop(1, "rgba(5, 4, 10, 0.56)");
        ctx.fillStyle = grad;
        ctx.fillRect(-cx, -cx, VIGNETTE_CANVAS_W, VIGNETTE_CANVAS_W);
        ctx.restore();
      },
    });
    this.vignetteActor = new Actor({
      name: "gungeon-atmospheric-vignette",
      pos: vec(0, 0),
      anchor: vec(0, 0),
      z: Z_ATMOSPHERIC_VIGNETTE,
      coordPlane: CoordPlane.Screen,
      collisionType: CollisionType.PreventCollision,
    });
    optimizeStaticActor(this.vignetteActor, { screenSpace: true });
    this.vignetteActor.scale.setTo(2, 2);
    this.vignetteActor.graphics.use(this.vignetteCanvas);
    this.vignetteActor.graphics.anchor = vec(0, 0);
    this.vignetteActor.graphics.isVisible = false;
    this.scene.add(this.vignetteActor);
  }

  forceRefreshSprites(): void {
    this.pixelVfx.forceRefreshSprites();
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
          const scale = getMuzzleScaleForGun(event.gunId, event.shake);
          const lightPalette = getMuzzlePaletteForGun(event.gunId);
          this.spawnMuzzleFlash(event.x, event.y, angle, scale, lightPalette);
          this.pixelVfx.spawnMuzzleBlast(event.x, event.y, angle, scale, lightPalette);
          break;
        }
        case "enemy-fire": {
          const profile = getEnemyMuzzleProfile(event.enemyKind);
          const ejectSide = Math.cos(event.aimAngle) >= 0 ? -1 : 1;
          this.spawnMuzzleFlash(event.x, event.y, event.aimAngle, profile.scale, "warm");
          this.pixelVfx.spawnMuzzleBlast(
            event.x,
            event.y,
            event.aimAngle,
            profile.scale,
            "warm",
            profile.casingKind,
            ejectSide,
          );
          break;
        }
        case "reload-complete":
          this.reloadCompleteFlashSec = RELOAD_COMPLETE_FLASH_SEC;
          if (this.latestSim) {
            this.pixelVfx.spawnWallSparks(
              this.latestSim.player.x,
              this.latestSim.player.y - 26,
              3,
              0.68,
            );
          }
          break;
        case "mag-eject":
          this.pixelVfx.spawnEjectedMag(event.kind, event.x, event.y, event.facingX);
          break;
        case "dodge-start": {
          const dirX = this.latestSim?.player.rollDirX ?? 1;
          const dirY = this.latestSim?.player.rollDirY ?? 0;
          this.pixelVfx.spawnDodgeDust(event.x, event.y + 10, dirX, dirY);
          break;
        }
        case "dodge-land":
          this.pixelVfx.spawnDustBurst(event.x, event.y + 12, 3, 0.74);
          break;
        case "blank-blast":
          this.blankFlashSec = BLANK_FLASH_DURATION_SEC;
          this.frameBlankTriggered = true;
          this.pixelVfx.spawnWallSparks(event.x, event.y, 6, 1.05);
          this.pixelVfx.spawnMuzzleLight(event.x, event.y, 68, "cyan", 0.12, true);
          break;
        case "active-item-use":
          this.pixelVfx.spawnWallSparks(event.x, event.y, 4, 0.85);
          this.pixelVfx.spawnMuzzleLight(event.x, event.y, 34, "warm", 0.08, false);
          break;
        case "active-result":
          if (event.result === "reflect") {
            this.pixelVfx.spawnWallSparks(event.x, event.y, 5, 0.9);
            this.pixelVfx.spawnMuzzleLight(event.x, event.y, 32, "cyan", 0.08, false);
          } else {
            this.pixelVfx.spawnDustBurst(event.x, event.y, 2, 0.65);
          }
          break;
        case "table-flip":
        case "table-slide":
          this.pixelVfx.spawnDustBurst(event.x, event.y + 6, 3, 0.8);
          break;
        case "table-break":
          this.recordFrameSkip(event.x, event.y);
          this.pixelVfx.spawnWallImpact(event.x, event.y, 0, -1, 1.15, "wood");
          this.pixelVfx.spawnDustBurst(event.x, event.y, 3, 0.88);
          break;
        case "pot-shatter":
          this.recordFrameSkip(event.x, event.y);
          this.pixelVfx.spawnWallImpact(event.x, event.y, 0, -1, 0.95, "stone");
          this.pixelVfx.spawnDustBurst(event.x, event.y, 2, 0.82);
          break;
        case "enemy-hit":
          this.recordFrameSkip(event.x, event.y);
          this.pixelVfx.spawnWallSparks(event.x, event.y, 2, 0.62);
          break;
        case "enemy-kill":
          this.recordFrameSkip(event.x, event.y);
          if (event.isBoss) {
            this.pixelVfx.spawnExplosion(event.x, event.y, 148);
          } else {
            this.pixelVfx.spawnSmokeBurst(event.x, event.y, 4, 0.72);
            this.pixelVfx.spawnWallSparks(event.x, event.y, 3, 0.78);
          }
          break;
        case "player-hit":
          this.recordFrameSkip(event.x, event.y);
          if (event.armorBroken) {
            this.blankFlashSec = BLANK_FLASH_DURATION_SEC;
            this.frameBlankTriggered = true;
            this.pixelVfx.spawnWallSparks(event.x, event.y, 6, 0.98);
            this.pixelVfx.spawnMuzzleLight(event.x, event.y, 60, "cyan", 0.11, true);
          } else {
            this.pixelVfx.spawnWallSparks(event.x, event.y, 4, 0.82);
            this.pixelVfx.spawnSmokeBurst(event.x, event.y, 2, 0.6);
          }
          break;
        case "pit-fall":
          this.pixelVfx.spawnDustBurst(event.x, event.y, 4, 0.92);
          break;
        case "burn-extinguish":
          this.pixelVfx.spawnSmokeBurst(event.x, event.y - 6, 4, 0.78);
          break;
        case "bullet-ricochet":
        case "pillar-chip": {
          this.recordFrameSkip(event.x, event.y);
          const room = this.latestSim?.getCurrentRoom();
          computeRoomSurfaceNormal(room, event.x, event.y, 0, 0, this.normalScratch);
          this.pixelVfx.spawnWallImpact(
            event.x,
            event.y,
            this.normalScratch.nx,
            this.normalScratch.ny,
            event.type === "pillar-chip" ? 1.05 : 0.92,
            event.type === "pillar-chip" ? "stone" : this.normalScratch.surface,
          );
          break;
        }
        case "melee-swing":
          this.pixelVfx.spawnMeleeSlash(
            event.gunId,
            event.x,
            event.y,
            event.aimAngle,
            event.deflected,
          );
          break;
        case "goop-splash":
          this.pixelVfx.spawnGoopSplash(event.kind, event.x, event.y);
          break;
        case "gun-throw":
          this.pixelVfx.spawnDustBurst(event.x, event.y, 2, 0.62);
          break;
        case "pickup":
        case "shop-buy":
        case "heart-dispenser-use":
          this.pixelVfx.spawnWallSparks(event.x, event.y, 2, 0.6);
          break;
        case "chest-open":
          this.pixelVfx.spawnWallSparks(event.x, event.y, 5, 0.88);
          this.pixelVfx.spawnMuzzleLight(event.x, event.y, 36, "warm", 0.11, false);
          break;
        case "shrine-use":
          this.pixelVfx.spawnWallSparks(event.x, event.y, 5, 0.9);
          this.pixelVfx.spawnMuzzleLight(event.x, event.y, 38, "purple", 0.12, false);
          break;
        case "teleporter-warp":
          this.pixelVfx.spawnWallSparks(event.x, event.y, 5, 0.88);
          this.pixelVfx.spawnMuzzleLight(event.x, event.y, 38, "cyan", 0.12, false);
          break;
        case "shop-error":
          this.pixelVfx.spawnDustBurst(event.x, event.y, 2, 0.58);
          break;
        case "secret-open":
          this.blankFlashSec = BLANK_FLASH_DURATION_SEC * 0.8;
          this.pixelVfx.spawnExplosion(event.x, event.y, 64);
          this.showWorldPopup("SECRET ROOM!", event.x, event.y - 20, "#FFE472");
          break;
        case "synergy-unlock":
          if (this.latestSim) {
            this.pixelVfx.spawnWallSparks(
              this.latestSim.player.x,
              this.latestSim.player.y,
              6,
              0.92,
            );
            this.pixelVfx.spawnMuzzleLight(
              this.latestSim.player.x,
              this.latestSim.player.y,
              38,
              "cyan",
              0.14,
              false,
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
          this.recordFrameSkip(event.x, event.y);
          this.pixelVfx.spawnExplosion(event.x, event.y, event.radius);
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
    breachState?: WalkableBreachState | null,
  ): void {
    if (this.disposed) {
      return;
    }
    this.latestSim = sim;
    const ext = readSimExtensions(sim);
    const activeBreach = breachState ?? ext.breach ?? null;
    this.latestBreach = activeBreach;

    const dt = Number.isFinite(dtSec) ? Math.min(Math.max(dtSec, 0), 0.05) : 0;

    // Show moody peripheral screen-space vignette during active gameplay & Breach only
    // (hidden cleanly during Boss Intro / Pause / Map / Game Over / Victory)
    const showVignette = sim.phase === "playing" || sim.phase === "select";
    if (this.vignetteActor.graphics.isVisible !== showVignette) {
      this.vignetteActor.graphics.isVisible = showVignette;
    }

    if (sim.phase === "select") {
      this.breachAnimTimeSec += dt;
      this.prevProjCount = 0;
      this.frameSkipCount = 0;
      this.frameBlankTriggered = false;
      if (this.worldPopupActor.graphics.isVisible) {
        this.worldPopupActor.graphics.isVisible = false;
      }
      this.releaseChestSunbeam();
      this.releaseDarknessOverlay();
      this.releaseShopPriceCanvas();
      this.releaseBelloSpeechCanvas();
      this.pixelVfx.step(dt, sim);
      this.syncBreachTorchGlows(this.breachAnimTimeSec);
      this.syncBreachWorldHints(activeBreach, gamepadConnected);
      this.syncBreachInteractPill(activeBreach, gamepadConnected, nearestPrompt);
      return;
    }

    this.releaseBreachWorldHints();
    this.detectWallImpacts(sim, dt);
    this.frameSkipCount = 0;
    this.frameBlankTriggered = false;
    this.pixelVfx.step(dt, sim);

    // Emit subtle floor light bounce pulses at active continuous beam endpoints
    const beams = ext.activeBeams;
    if (beams && beams.length > 0) {
      this.beamLightPulseTimer -= dt;
      if (this.beamLightPulseTimer <= 0) {
        this.beamLightPulseTimer = 0.06;
        for (const beam of beams) {
          const pal: MuzzleLightPalette =
            beam.element === "fire"
              ? "fire"
              : beam.element === "water"
                ? "cyan"
                : beam.element === "laser"
                  ? "electric"
                  : "cyan";
          this.pixelVfx.spawnMuzzleLight(beam.x2, beam.y2, 26, pal, 0.07, false);
        }
      }
    } else {
      this.beamLightPulseTimer = 0;
    }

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
    this.syncDarknessOverlay(sim);
    this.syncInteractPill(sim, gamepadConnected, nearestPrompt);
    this.syncShopPrices(sim);
    this.syncBelloSpeech(sim);
  }

  clear(): void {
    this.pixelVfx.clear();
    for (const flash of this.muzzleFlashes) {
      flash.active = false;
      flash.remainingSec = 0;
    }
    this.muzzleFlashCursor = 0;
    this.prevProjCount = 0;
    this.prevProjRoomId = -1;
    this.prevProjChamber = -1;
    this.frameSkipCount = 0;
    this.frameBlankTriggered = false;
    this.reloadCompleteFlashSec = 0;
    this.blankFlashSec = 0;
    this.beamLightPulseTimer = 0;
    this.activeDarknessSec = 0;
    this.worldPopupTimerSec = 0;
    this.worldPopupActor.graphics.isVisible = false;
    this.interactActor.graphics.isVisible = false;
    this.vignetteActor.graphics.isVisible = false;
    this.releaseShopPriceCanvas();
    this.releaseBelloSpeechCanvas();
    this.releaseChestSunbeam();
    this.releaseDarknessOverlay();
    this.releaseBreachWorldHints();
    for (const slot of this.torchGlowSlots) {
      slot.actor.graphics.isVisible = false;
    }
    this.latestSim = null;
    this.latestBreach = null;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.clear();
    this.pixelVfx.dispose();
    this.floorFxActor.graphics.onPostDraw = null;
    this.overlayActor.graphics.onPostDraw = null;
    this.lastTorchChamber = null;
    extendedTorchGlowCache.clear();
    beamColorCache.clear();

    const owned: Actor[] = [
      this.chestSunbeamActor,
      this.darknessActor,
      this.breachHintsActor,
      this.floorFxActor,
      this.overlayActor,
      this.interactActor,
      this.shopPriceActor,
      this.belloSpeechActor,
      this.worldPopupActor,
      this.vignetteActor,
    ];
    this.vignetteCanvas = null;
    for (const slot of this.torchGlowSlots) {
      slot.lastKey = "";
      owned.push(slot.actor);
    }
    detachNonLabelGraphics(owned);
    for (const actor of owned) {
      if (!actor.isKilled) {
        this.scene.remove(actor);
      }
    }
  }

  private recordFrameSkip(x: number, y: number): void {
    if (
      this.frameSkipCount >= MAX_FRAME_EVENT_SKIPS ||
      !Number.isFinite(x) ||
      !Number.isFinite(y)
    ) {
      return;
    }
    const idx = this.frameSkipCount;
    this.frameSkipX[idx] = x;
    this.frameSkipY[idx] = y;
    this.frameSkipCount = idx + 1;
  }

  private isNearFrameSkip(x: number, y: number): boolean {
    for (let i = 0; i < this.frameSkipCount; i += 1) {
      const dx = (this.frameSkipX[i] ?? 0) - x;
      const dy = (this.frameSkipY[i] ?? 0) - y;
      if (dx * dx + dy * dy <= 34 * 34) {
        return true;
      }
    }
    return false;
  }

  private detectWallImpacts(sim: GungeonSimulation, dt: number): void {
    const room = sim.getCurrentRoom();
    const roomChanged =
      room.id !== this.prevProjRoomId || sim.floor.chamber !== this.prevProjChamber;
    if (
      !roomChanged &&
      !this.frameBlankTriggered &&
      sim.phase === "playing" &&
      this.prevProjCount > 0
    ) {
      const projs = sim.projectiles;
      const stepDt = dt > 0 ? dt : 0.016;
      let spawnedThisFrame = 0;

      for (let i = 0; i < this.prevProjCount && spawnedThisFrame < 6; i += 1) {
        const prevId = this.prevProjIds[i] ?? 0;
        let stillAlive = false;
        for (let j = 0; j < projs.length; j += 1) {
          const p = projs[j];
          if (p && p.alive && p.id === prevId) {
            stillAlive = true;
            break;
          }
        }
        if (stillAlive) {
          continue;
        }
        const px = this.prevProjX[i] ?? 0;
        const py = this.prevProjY[i] ?? 0;
        const vx = this.prevProjVx[i] ?? 0;
        const vy = this.prevProjVy[i] ?? 0;
        const r = this.prevProjRadius[i] ?? 5;
        const estX = Math.max(
          WALL_MARGIN_X,
          Math.min(room.width - WALL_MARGIN_X, px + vx * stepDt),
        );
        const estY = Math.max(
          WALL_MARGIN_TOP,
          Math.min(room.height - WALL_MARGIN_BOTTOM, py + vy * stepDt),
        );
        if (this.isNearFrameSkip(estX, estY) || this.isNearFrameSkip(px, py)) {
          continue;
        }
        const dist = computeRoomSurfaceNormal(room, estX, estY, vx, vy, this.normalScratch);
        if (dist <= r + 18) {
          this.pixelVfx.spawnWallImpact(
            estX,
            estY,
            this.normalScratch.nx,
            this.normalScratch.ny,
            r >= 8 ? 1.05 : 0.84,
            this.normalScratch.surface,
          );
          spawnedThisFrame += 1;
        }
      }
    }

    // Snapshot currently alive projectiles into fixed typed arrays (zero allocations)
    this.prevProjRoomId = room.id;
    this.prevProjChamber = sim.floor.chamber;
    let count = 0;
    for (let i = 0; i < sim.projectiles.length && count < MAX_ACTIVE_PROJECTILES; i += 1) {
      const p = sim.projectiles[i];
      if (!p || !p.alive) {
        continue;
      }
      this.prevProjIds[count] = p.id;
      this.prevProjX[count] = p.x;
      this.prevProjY[count] = p.y;
      this.prevProjVx[count] = p.vx;
      this.prevProjVy[count] = p.vy;
      this.prevProjRadius[count] = p.radius;
      count += 1;
    }
    this.prevProjCount = count;
  }

  private spawnMuzzleFlash(
    x: number,
    y: number,
    aimAngle: number,
    scale: number,
    palette: MuzzleLightPalette = "warm",
  ): void {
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
    slot.palette = palette;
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
    const glyph: XboxGlyphId = "A";

    if (
      prompt.label !== this.interactLabel ||
      prompt.affordable !== this.interactAffordable ||
      gamepadConnected !== this.interactGamepad ||
      glyph !== this.interactGlyph
    ) {
      this.interactLabel = prompt.label;
      this.interactAffordable = prompt.affordable;
      this.interactGamepad = gamepadConnected;
      this.interactGlyph = glyph;
      this.interactCanvas.flagDirty();
    }
  }

  private syncBreachInteractPill(
    breach: WalkableBreachState | null,
    gamepadConnected: boolean,
    nearestPrompt?: InteractPrompt | null,
  ): void {
    let px = 0;
    let py = 0;
    let label = "";
    let affordable = true;

    if (nearestPrompt) {
      px = nearestPrompt.x;
      py = nearestPrompt.y;
      label = nearestPrompt.label;
      affordable = nearestPrompt.affordable;
    } else if (breach) {
      if (breach.nearKeepDoor) {
        px = BREACH_KEEP_DOOR_POS.x;
        // Offset cleanly below Keep archway sill (y + 28px after -10px pill lift) so it clears top Breach header
        py = BREACH_KEEP_DOOR_POS.y + 38;
        label = "ENTER THE KEEP";
      } else if (breach.nearbyUnlockStand) {
        px = BREACH_UNLOCK_STAND_POS.x;
        py = BREACH_UNLOCK_STAND_POS.y - 32;
        label = "OX & CADENCE";
      } else if (breach.nearbyGungeoneer) {
        const spot = BREACH_CHAR_SPOTS.find((s) => s.id === breach.nearbyGungeoneer);
        if (spot) {
          px = spot.x;
          py = spot.y - 34;
          label = `SELECT ${BREACH_CHAR_LABELS[spot.id]}`;
        }
      } else if (
        Math.hypot(breach.x - BREACH_AMMONOMICON_POS.x, breach.y - BREACH_AMMONOMICON_POS.y) <= 78
      ) {
        px = BREACH_AMMONOMICON_POS.x;
        py = BREACH_AMMONOMICON_POS.y - 32;
        label = "AMMONOMICON";
      }
    }

    if (label.length === 0) {
      this.interactActor.graphics.isVisible = false;
      return;
    }

    const bob = Math.sin(this.breachAnimTimeSec * 4.5) * 2.2;
    this.interactActor.pos.setTo(px, py - 10 + bob);
    this.interactActor.graphics.isVisible = true;
    const glyph: XboxGlyphId = "X";

    if (
      label !== this.interactLabel ||
      affordable !== this.interactAffordable ||
      gamepadConnected !== this.interactGamepad ||
      glyph !== this.interactGlyph
    ) {
      this.interactLabel = label;
      this.interactAffordable = affordable;
      this.interactGamepad = gamepadConnected;
      this.interactGlyph = glyph;
      this.interactCanvas.flagDirty();
    }
  }

  private drawInteractPill(ctx: CanvasRenderingContext2D): void {
    if (this.interactLabel.length === 0) {
      return;
    }
    const cx = INTERACT_PILL_WIDTH * 0.5;
    const cy = INTERACT_PILL_HEIGHT * 0.5;

    const keyPrefix = this.interactGamepad ? "" : "[E] ";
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
      ? [{ glyph: this.interactGlyph }, ` ${this.interactLabel}`]
      : [`[E] ${this.interactLabel}`];
    drawInlineHintLine(ctx, tokens, cx, cy, {
      fontSize: 12,
      bold: true,
      color: this.interactAffordable ? "#F8FAFC" : "#F87171",
      align: "center",
      glyphHeight: 17,
    });
  }

  private syncBreachWorldHints(
    breach: WalkableBreachState | null,
    gamepadConnected: boolean,
  ): void {
    const nearAmmonomicon =
      breach !== null &&
      Math.hypot(breach.x - BREACH_AMMONOMICON_POS.x, breach.y - BREACH_AMMONOMICON_POS.y) <= 78;
    const highlight = breach
      ? breach.nearKeepDoor
        ? "door"
        : breach.nearbyUnlockStand
          ? "unlock"
          : breach.nearbyGungeoneer
            ? breach.nearbyGungeoneer
            : nearAmmonomicon
              ? "ammonomicon"
              : ""
      : "";
    const created = this.breachHintsCanvas === null;
    if (created) {
      const canvas = createCrispCanvas({
        width: BREACH_ROOM_WIDTH,
        height: BREACH_ROOM_HEIGHT,
        quality: 1,
        cache: true,
        draw: (ctx: CanvasRenderingContext2D) => {
          this.drawBreachWorldHints(ctx);
        },
      });
      this.breachHintsCanvas = canvas;
      this.breachHintsActor.graphics.use(canvas);
    }

    if (
      created ||
      gamepadConnected !== this.breachHintsGamepad ||
      highlight !== this.breachHintsHighlight
    ) {
      this.breachHintsGamepad = gamepadConnected;
      this.breachHintsHighlight = highlight;
      if (!created) {
        this.breachHintsCanvas?.flagDirty();
      }
    }
    this.breachHintsActor.graphics.isVisible = true;
  }

  private releaseBreachWorldHints(): void {
    if (this.breachHintsActor.graphics.isVisible) {
      this.breachHintsActor.graphics.isVisible = false;
    }
    if (this.breachHintsCanvas !== null) {
      this.breachHintsActor.graphics.remove("default");
      this.breachHintsCanvas = null;
    }
    this.breachHintsHighlight = "";
  }

  private drawBreachWorldHints(ctx: CanvasRenderingContext2D): void {
    ctx.clearRect(0, 0, BREACH_ROOM_WIDTH, BREACH_ROOM_HEIGHT);
    const drawBadge = (
      x: number,
      y: number,
      title: string,
      active: boolean,
      accentHex: string,
    ): void => {
      ctx.font = `700 11px ${UI_FONT_FAMILY}`;
      const prefix = this.breachHintsGamepad ? "" : "[E] ";
      const textW = ctx.measureText(`${prefix}${title}`).width;
      const pillW = Math.max(84, textW + (this.breachHintsGamepad ? 34 : 18));
      const pillH = 20;
      const rx = x - pillW * 0.5;
      const ry = y - pillH * 0.5;

      traceRoundedRect(ctx, rx, ry, pillW, pillH, 6);
      ctx.fillStyle = active ? "rgba(18, 22, 34, 0.94)" : "rgba(10, 12, 20, 0.72)";
      ctx.fill();
      ctx.lineWidth = active ? 1.8 : 1.1;
      ctx.strokeStyle = active ? accentHex : "rgba(186, 198, 220, 0.48)";
      ctx.stroke();

      const tokens: readonly InlineHintToken[] = this.breachHintsGamepad
        ? [{ glyph: "X" }, ` ${title}`]
        : [`[E] ${title}`];
      drawInlineHintLine(ctx, tokens, x, y, {
        fontSize: 11,
        bold: true,
        color: active ? "#FEF9C3" : "#CBD5E1",
        align: "center",
        glyphHeight: 14,
      });
    };

    for (const spot of BREACH_CHAR_SPOTS) {
      drawBadge(
        spot.x,
        spot.y - 34,
        BREACH_CHAR_LABELS[spot.id],
        this.breachHintsHighlight === spot.id,
        "#FACC15",
      );
    }
    drawBadge(
      BREACH_UNLOCK_STAND_POS.x,
      BREACH_UNLOCK_STAND_POS.y - 34,
      "OX & CADENCE",
      this.breachHintsHighlight === "unlock",
      "#38BDF8",
    );
    drawBadge(
      BREACH_AMMONOMICON_POS.x,
      BREACH_AMMONOMICON_POS.y - 34,
      "AMMONOMICON",
      this.breachHintsHighlight === "ammonomicon",
      "#E879F9",
    );
    drawBadge(
      BREACH_KEEP_DOOR_POS.x,
      BREACH_KEEP_DOOR_POS.y + 28,
      "ENTER THE KEEP",
      this.breachHintsHighlight === "door",
      "#F97316",
    );
  }

  private ensureDarknessCanvas(): Canvas {
    if (this.darknessCanvas === null) {
      const canvas = createCrispCanvas({
        width: DARKNESS_SPOTLIGHT_SIZE,
        height: DARKNESS_SPOTLIGHT_SIZE,
        quality: 1,
        cache: true,
        draw(ctx) {
          ctx.clearRect(0, 0, DARKNESS_SPOTLIGHT_SIZE, DARKNESS_SPOTLIGHT_SIZE);
          const grad = ctx.createRadialGradient(
            DARKNESS_HALF,
            DARKNESS_HALF,
            64,
            DARKNESS_HALF,
            DARKNESS_HALF,
            DARKNESS_HALF,
          );
          grad.addColorStop(0, "rgba(4, 3, 10, 0)");
          grad.addColorStop(0.45, "rgba(4, 3, 10, 0.16)");
          grad.addColorStop(0.76, "rgba(4, 3, 10, 0.76)");
          grad.addColorStop(1, "rgba(4, 3, 10, 0.88)");
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, DARKNESS_SPOTLIGHT_SIZE, DARKNESS_SPOTLIGHT_SIZE);
        },
      });
      this.darknessCanvas = canvas;
      this.darknessActor.graphics.use(canvas);
    }
    return this.darknessCanvas;
  }

  private releaseDarknessOverlay(): void {
    this.activeDarknessSec = 0;
    if (this.darknessActor.graphics.isVisible) {
      this.darknessActor.graphics.isVisible = false;
    }
    if (this.darknessCanvas !== null) {
      this.darknessActor.graphics.remove("default");
      this.darknessCanvas = null;
    }
  }

  private syncDarknessOverlay(sim: GungeonSimulation): void {
    const room = sim.getCurrentRoom();
    const ext = readSimExtensions(sim);
    let maxDarkness = Math.max(readRoomDarkness(room), ext.darknessSec ?? 0);
    for (const enemy of sim.enemies) {
      if (enemy.alive && enemy.darknessSec > maxDarkness) {
        maxDarkness = enemy.darknessSec;
      }
    }

    this.activeDarknessSec = maxDarkness;
    if (maxDarkness <= 0 || sim.phase !== "playing") {
      this.releaseDarknessOverlay();
      return;
    }

    this.ensureDarknessCanvas();
    const fade = Math.min(1, maxDarkness / 0.35);
    this.darknessActor.pos.setTo(sim.player.x, sim.player.y);
    this.darknessActor.graphics.opacity = fade;
    this.darknessActor.graphics.isVisible = true;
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

    traceRoundedRect(ctx, bx, by, boxW, boxH, 5);
    ctx.fillStyle = this.belloSpeechAngry ? "#F7DDD8" : "#E2DFC8";
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#0E0C12";
    ctx.stroke();

    ctx.strokeStyle = this.belloSpeechAngry ? "#D89A92" : "#BFB89C";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx + 2.5, by + 2.5, boxW - 5, boxH - 5);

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

  private syncBreachTorchGlows(t: number): void {
    // Cozy twilight fireplace & Keep archway sconces in Walkable Breach
    this.applyTorchGlowSlot(this.torchGlowSlots[0], "breach", true, 408, 60, t, 0);
    this.applyTorchGlowSlot(this.torchGlowSlots[1], "breach", true, 552, 60, t, 1.4);
    this.applyTorchGlowSlot(this.torchGlowSlots[2], "breach", true, 128, 76, t, 2.7);
    this.applyTorchGlowSlot(this.torchGlowSlots[3], "breach", true, 832, 76, t, 4.1);
    this.applyTorchGlowSlot(
      this.torchGlowSlots[4],
      "breach",
      true,
      54,
      BREACH_ROOM_HEIGHT - 54,
      t,
      2.2,
    );
    this.applyTorchGlowSlot(
      this.torchGlowSlots[5],
      "breach",
      true,
      BREACH_ROOM_WIDTH - 54,
      BREACH_ROOM_HEIGHT - 54,
      t,
      5.0,
    );

    if (this.lastTorchChamber !== "breach") {
      this.lastTorchChamber = "breach";
      evictExtendedTorchGlowsExcept("breach");
    }
  }

  private syncTorchGlows(sim: GungeonSimulation): void {
    const room = sim.getCurrentRoom();
    const chamber = sim.floor.chamber;
    const tile = TILE_SIZE;
    const width = room.width;
    const height = room.height;
    const t = sim.runTimeSec;
    const voids = room.voidBoxes;
    const hasInnerBossSconces = room.cols >= 26;
    const hasCornerBraziers = room.kind !== "shop";

    const nwX = tile * 3.5;
    const neX = width - tile * 3.5;
    const bossWX = tile * 8.5;
    const bossEX = width - tile * 8.5;
    const sconceY = tile * 0.5;
    const sconceFlameY = tile * 1.02;

    const nwClear = isPointClearOfVoidBoxes(nwX, sconceFlameY, 26, voids);
    const neClear = isPointClearOfVoidBoxes(neX, sconceFlameY, 26, voids);
    const bossWClear =
      hasInnerBossSconces && isPointClearOfVoidBoxes(bossWX, sconceFlameY, 26, voids);
    const bossEClear =
      hasInnerBossSconces && isPointClearOfVoidBoxes(bossEX, sconceFlameY, 26, voids);
    const swClear =
      hasCornerBraziers && isPointClearOfVoidBoxes(tile * 1.55, height - tile * 1.62, 26, voids);
    const seClear =
      hasCornerBraziers &&
      isPointClearOfVoidBoxes(width - tile * 1.55, height - tile * 1.62, 26, voids);

    this.applyTorchGlowSlot(this.torchGlowSlots[0], chamber, nwClear, nwX, sconceY, t, 0);
    this.applyTorchGlowSlot(this.torchGlowSlots[1], chamber, neClear, neX, sconceY, t, 1.7);
    this.applyTorchGlowSlot(this.torchGlowSlots[2], chamber, bossWClear, bossWX, sconceY, t, 3.1);
    this.applyTorchGlowSlot(this.torchGlowSlots[3], chamber, bossEClear, bossEX, sconceY, t, 4.6);
    this.applyTorchGlowSlot(this.torchGlowSlots[4], chamber, swClear, tile, height - tile, t, 2.4);
    this.applyTorchGlowSlot(
      this.torchGlowSlots[5],
      chamber,
      seClear,
      width - tile,
      height - tile,
      t,
      5.2,
    );

    if (this.lastTorchChamber !== chamber) {
      this.lastTorchChamber = chamber;
      if (chamber === 1 || chamber === 2 || chamber === 3) {
        evictTorchGlowsExcept(chamber);
        evictExtendedTorchGlowsExcept(null);
      } else {
        evictExtendedTorchGlowsExcept(chamber);
      }
    }
  }

  private applyTorchGlowSlot(
    slot: TorchGlowSlot | undefined,
    mode: ChamberNumber | "breach",
    visible: boolean,
    x: number,
    y: number,
    timeSec: number,
    phase: number,
  ): void {
    if (!slot) {
      return;
    }
    const nextKey = `${String(mode)}|${slot.variant}`;
    if (!visible) {
      if (slot.actor.graphics.isVisible) {
        slot.actor.graphics.isVisible = false;
      }
      if (slot.lastKey !== "" && slot.lastKey !== nextKey) {
        slot.actor.graphics.remove("default");
        slot.lastKey = "";
      }
      return;
    }
    if (slot.lastKey !== nextKey) {
      slot.lastKey = nextKey;
      const canvas =
        mode === 1 || mode === 2 || mode === 3
          ? getTorchGlowCanvas(mode, slot.variant)
          : getExtendedTorchGlowCanvas(mode, slot.variant);
      slot.actor.graphics.use(canvas);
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
  // Below-Entity Floor FX Pass (z = 2): Decals, Muzzle Lights, Goop Accents, Torches
  // ============================================================================

  private drawFloorFx(ctx: ExcaliburGraphicsContext): void {
    const sim = this.latestSim;
    if (!sim) {
      return;
    }
    this.floorPoints.reset();

    if (sim.phase === "select") {
      ctx.save();
      this.drawBreachFloorTorches(ctx, this.breachAnimTimeSec);
      ctx.restore();
      return;
    }

    const room = sim.getCurrentRoom();

    ctx.save();
    this.drawFloorDecals(ctx, room);
    this.drawFloorCasingGlints(ctx, sim);
    this.drawBulletFloorGlows(ctx, sim);
    this.pixelVfx.drawFloorOverlay(ctx, this.floorPoints, sim);
    this.drawSummonSigils(ctx, sim);
    this.drawLiveTorchesAndBraziers(ctx, sim, room);
    if (sim.floor.chamber === 5) {
      this.drawForgeLavaPitGlows(ctx, sim, room);
    }
    ctx.restore();
  }

  /**
   * Renders a subtle ground-offset floor tint strictly beneath giant boss / jammed / rocket
   * projectiles (`radius >= 10` or `enemy-large` / `enemy-jammed` / `player-rocket`), leaving
   * all standard enemy bullets 100% halo-free for razor-sharp pixel contrast against the floor!
   */
  private drawBulletFloorGlows(ctx: ExcaliburGraphicsContext, sim: GungeonSimulation): void {
    const projs = sim.projectiles;
    if (projs.length === 0) {
      return;
    }

    let drawn = 0;

    for (let i = 0; i < projs.length && drawn < MAX_BULLET_FLOOR_GLOWS; i += 1) {
      const p = projs[i];
      if (!p || !p.alive) {
        continue;
      }
      const isGiant =
        p.visual === "enemy-large" ||
        p.visual === "enemy-jammed" ||
        p.visual === "player-rocket" ||
        p.radius >= 10;
      if (!isGiant) {
        continue;
      }
      this.drawSingleBulletFloorGlow(ctx, p.x, p.y, p.radius, p.visual);
      drawn += 1;
    }
  }

  private drawSingleBulletFloorGlow(
    ctx: ExcaliburGraphicsContext,
    x: number,
    y: number,
    radius: number,
    visual: string,
  ): void {
    const tintColor =
      visual === "enemy-jammed"
        ? COLOR_BULLET_GLOW_JAMMED
        : visual === "player-rocket"
          ? COLOR_BULLET_GLOW_ORANGE
          : COLOR_BULLET_GLOW_BOSS;

    // Tiny ground-offset warm floor shadow strictly under giant boss/jammed rounds (no halo around bullet!)
    const baseR = Math.max(9, Math.min(14, radius * 1.15));
    ctx.drawCircle(this.floorPoints.next(x, y + 7), baseR, tintColor);
  }

  private drawBreachFloorTorches(ctx: ExcaliburGraphicsContext, t: number): void {
    // Archway & hearth wall torches + cozy fireplace flames
    this.drawTorchFlame(
      ctx,
      408,
      82,
      t,
      0,
      COLOR_TORCH_FLAME_KEEP_OUTER,
      COLOR_TORCH_FLAME_KEEP_MID,
      false,
    );
    this.drawTorchFlame(
      ctx,
      552,
      82,
      t,
      1.4,
      COLOR_TORCH_FLAME_KEEP_OUTER,
      COLOR_TORCH_FLAME_KEEP_MID,
      false,
    );
    this.drawTorchFlame(
      ctx,
      128,
      98,
      t,
      2.7,
      COLOR_TORCH_FLAME_KEEP_OUTER,
      COLOR_TORCH_FLAME_KEEP_MID,
      false,
    );
    this.drawTorchFlame(
      ctx,
      832,
      98,
      t,
      4.1,
      COLOR_TORCH_FLAME_KEEP_OUTER,
      COLOR_TORCH_FLAME_KEEP_MID,
      false,
    );
    this.drawTorchFlame(
      ctx,
      78,
      BREACH_ROOM_HEIGHT - 78,
      t,
      2.2,
      COLOR_TORCH_FLAME_KEEP_OUTER,
      COLOR_TORCH_FLAME_KEEP_MID,
      false,
    );
    this.drawTorchFlame(
      ctx,
      BREACH_ROOM_WIDTH - 78,
      BREACH_ROOM_HEIGHT - 78,
      t,
      5.0,
      COLOR_TORCH_FLAME_KEEP_OUTER,
      COLOR_TORCH_FLAME_KEEP_MID,
      false,
    );

    // Subtle magical blue-orb glow pulsing over the central Breach lounge table
    const orbPulse = 1 + Math.sin(t * 2.8) * 0.08;
    ctx.drawCircle(
      this.floorPoints.next(BREACH_ORB_TABLE_POS.x, BREACH_ORB_TABLE_POS.y),
      36 * orbPulse,
      COLOR_BREACH_ORB_GLOW,
    );
    this.drawRingWithPool(
      ctx,
      this.floorPoints,
      BREACH_ORB_TABLE_POS.x,
      BREACH_ORB_TABLE_POS.y,
      22 * orbPulse,
      HAZARD_COS,
      HAZARD_SIN,
      COLOR_BREACH_ORB_RING,
      1.8,
    );
  }

  private drawFloorCasingGlints(ctx: ExcaliburGraphicsContext, sim: GungeonSimulation): void {
    const casings = sim.casings;
    for (let i = 0; i < casings.length; i += 1) {
      const casing = casings[i];
      if (!casing || casing.lifeSec > 0.72) {
        continue;
      }
      if (Math.sin(casing.rotation * 2.5 + casing.id) > 0.62) {
        ctx.drawRectangle(
          this.floorPoints.next(Math.round(casing.x - 1), Math.round(casing.y - 2)),
          2,
          2,
          COLOR_CASING_FLOOR_GLINT,
        );
      }
    }
  }

  private drawFloorDecals(ctx: ExcaliburGraphicsContext, room: RoomData): void {
    for (const decal of room.decals) {
      const s = decal.scale > 0 ? decal.scale : 1;
      if (decal.kind === "scorch") {
        // Crisp stepped EtG pixel scorch crater with ragged soot rim & cracked masonry fissures
        const dx = Math.round(decal.x);
        const dy = Math.round(decal.y);
        const outer = Math.round(20 * s);
        const mid = Math.round(13 * s);
        const inner = Math.round(9 * s);
        const core = Math.max(4, Math.round(5 * s));

        // Subtle stepped pixel stone cracks radiating outward
        ctx.drawRectangle(
          this.floorPoints.next(dx - outer - 4, dy - 1),
          (outer + 4) * 2,
          2,
          COLOR_DECAL_SCORCH_CRACK,
        );
        ctx.drawRectangle(
          this.floorPoints.next(dx - 1, dy - outer - 4),
          2,
          (outer + 4) * 2,
          COLOR_DECAL_SCORCH_CRACK,
        );

        // Stepped octagonal soot crater
        ctx.drawRectangle(
          this.floorPoints.next(dx - outer, dy - mid),
          outer * 2,
          mid * 2,
          COLOR_DECAL_SCORCH_OUTER,
        );
        ctx.drawRectangle(
          this.floorPoints.next(dx - mid, dy - outer),
          mid * 2,
          outer * 2,
          COLOR_DECAL_SCORCH_OUTER,
        );
        ctx.drawRectangle(
          this.floorPoints.next(dx - inner, dy - Math.round(inner * 0.75)),
          inner * 2,
          Math.round(inner * 1.5),
          COLOR_DECAL_SCORCH_INNER,
        );
        ctx.drawRectangle(
          this.floorPoints.next(dx - Math.round(inner * 0.75), dy - inner),
          Math.round(inner * 1.5),
          inner * 2,
          COLOR_DECAL_SCORCH_INNER,
        );
        ctx.drawRectangle(
          this.floorPoints.next(dx - core, dy - core),
          core * 2,
          core * 2,
          COLOR_DECAL_SCORCH_CORE,
        );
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
    const voids = room.voidBoxes;
    const [flameOuter, flameMid] = getChamberFlameColors(chamber);
    const isLantern = chamber === 3;
    const fy = tile * 1.02;

    if (isPointClearOfVoidBoxes(tile * 3.5, fy, 26, voids)) {
      this.drawTorchFlame(ctx, tile * 3.5, fy, t, 0, flameOuter, flameMid, isLantern);
    }
    if (isPointClearOfVoidBoxes(width - tile * 3.5, fy, 26, voids)) {
      this.drawTorchFlame(ctx, width - tile * 3.5, fy, t, 1.7, flameOuter, flameMid, isLantern);
    }
    if (room.cols >= 26) {
      if (isPointClearOfVoidBoxes(tile * 8.5, fy, 26, voids)) {
        this.drawTorchFlame(ctx, tile * 8.5, fy, t, 3.1, flameOuter, flameMid, isLantern);
      }
      if (isPointClearOfVoidBoxes(width - tile * 8.5, fy, 26, voids)) {
        this.drawTorchFlame(ctx, width - tile * 8.5, fy, t, 4.6, flameOuter, flameMid, isLantern);
      }
    }

    if (room.kind !== "shop") {
      const swX = tile * 1.55;
      const seX = width - tile * 1.55;
      const bY = height - tile * 1.62;
      if (isPointClearOfVoidBoxes(swX, bY, 26, voids)) {
        this.drawTorchFlame(ctx, swX, bY, t, 2.4, flameOuter, flameMid, isLantern);
      }
      if (isPointClearOfVoidBoxes(seX, bY, 26, voids)) {
        this.drawTorchFlame(ctx, seX, bY, t, 5.2, flameOuter, flameMid, isLantern);
      }
    }
  }

  private drawForgeLavaPitGlows(
    ctx: ExcaliburGraphicsContext,
    sim: GungeonSimulation,
    room: RoomData,
  ): void {
    const t = sim.runTimeSec;
    for (let i = 0; i < room.pitBoxes.length; i += 1) {
      const pit = room.pitBoxes[i];
      if (!pit) {
        continue;
      }
      const pulse = 0.8 + Math.sin(t * 4.2 + i * 1.9) * 0.2;
      const gx = pit.x + pit.w * 0.5;
      const gy = pit.y + pit.h * 0.5;
      ctx.drawRectangle(
        this.floorPoints.next(pit.x + 2, pit.y + 2),
        Math.max(4, pit.w - 4),
        4,
        COLOR_FORGE_LAVA_RIM,
      );
      ctx.drawCircle(
        this.floorPoints.next(gx + Math.sin(t * 2.5 + i) * 6, gy),
        Math.min(22, Math.min(pit.w, pit.h) * 0.34) * pulse,
        COLOR_FORGE_LAVA_CORE,
      );
    }
    if (room.kind === "boss") {
      // Animated pixel-stepped molten shimmer bars across the Ch.5 Forge Dragun north lava chasm
      const cx = room.width * 0.5;
      const topY = TILE_SIZE * 1.5;
      const chasmW = Math.min(room.width - TILE_SIZE * 6, 464);
      const startX = cx - chasmW * 0.5 + 24;
      const stepX = Math.max(48, (chasmW - 48) / 5);
      for (let i = 0; i < 6; i += 1) {
        const pulse = Math.sin(t * 3.8 + i * 1.45);
        const lx = Math.round(startX + i * stepX + Math.sin(t * 1.8 + i) * 5);
        const ly = Math.round(topY + 14 + (i % 2) * 16 + pulse * 3);
        const lw = Math.round(16 + (pulse + 1) * 6);
        ctx.drawRectangle(this.floorPoints.next(lx, ly), lw, 4, COLOR_FORGE_LAVA_CORE);
        ctx.drawRectangle(this.floorPoints.next(lx - 4, ly + 4), lw + 8, 3, COLOR_FORGE_LAVA_RIM);
      }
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
    isMineLantern: boolean,
  ): void {
    const flicker = sampleTorchFlicker(timeSec, phase);
    const sway = Math.round(flicker * (isMineLantern ? 1.8 : 1.4));

    if (isMineLantern) {
      // Black Powder Mine brass cave lantern housing around flickering flame
      ctx.drawRectangle(this.floorPoints.next(cx - 5, cy - 10), 10, 11, COLOR_TORCH_LANTERN_FRAME);
    }

    // Crisp pixel-stepped layered flame + rising pixel ember (replaces smooth drawCircle blobs)
    const outerH = Math.round(10 + flicker * 1.8);
    const midH = Math.round(7 + flicker * 1.2);
    ctx.drawRectangle(
      this.floorPoints.next(Math.round(cx - 5 + sway * 0.5), Math.round(cy - outerH + 2)),
      10,
      outerH,
      flameOuter,
    );
    ctx.drawRectangle(
      this.floorPoints.next(Math.round(cx - 3 + sway), Math.round(cy - midH - 2)),
      6,
      midH,
      flameMid,
    );
    ctx.drawRectangle(
      this.floorPoints.next(Math.round(cx - 2 + sway * 0.5), Math.round(cy - 5)),
      4,
      4,
      COLOR_TORCH_FLAME_CORE,
    );

    const emberT = (timeSec * 1.4 + phase * 0.37) % 1;
    const ex = Math.round(cx + Math.sin(emberT * 6 + phase) * 5);
    const ey = Math.round(cy - 8 - emberT * 22);
    const emberSz = emberT < 0.6 ? 3 : 2;
    ctx.drawRectangle(this.floorPoints.next(ex, ey), emberSz, emberSz, COLOR_TORCH_FLAME_CORE);
  }

  // ============================================================================
  // Above-Entity Combat FX Pass (z = 35)
  // ============================================================================

  private drawOverlay(ctx: ExcaliburGraphicsContext): void {
    const sim = this.latestSim;
    if (!sim) {
      return;
    }

    this.points.reset();

    if (sim.phase === "select") {
      if (this.latestBreach && this.latestBreach.unlockNoticeTimerSec > 0) {
        // Breach unlock feedback handled cleanly by worldPopup or overlays; keep overlay clean
      }
      return;
    }

    const room = sim.getCurrentRoom();

    ctx.save();

    if (room.kind === "chest") {
      this.drawChestLightShaft(ctx, sim, room);
    }

    this.drawMissileAndDragunPockets(ctx, sim);
    this.drawChestFuses(ctx, sim, room);
    this.drawTableDurability(ctx, room);
    this.drawBulletTrails(ctx, sim);
    this.drawSniperSightlines(ctx, sim);
    this.drawActiveBeams(ctx, sim);
    this.drawDodgeAndAuras(ctx, sim);
    this.drawEnemyTelegraphsAndStatus(ctx, sim);
    this.drawMuzzleFlashes(ctx);
    this.pixelVfx.drawAboveOverlay(ctx, this.points);
    this.drawDarknessCurtainsAndEyes(ctx, sim, room);
    this.drawBlankWaves(ctx, sim, room);
    this.drawPlayerOverheadBars(ctx, sim);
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

  private drawMissileAndDragunPockets(ctx: ExcaliburGraphicsContext, sim: GungeonSimulation): void {
    const t = sim.runTimeSec;
    for (const hazard of sim.hazards) {
      if (!hazard.alive) {
        continue;
      }

      if (hazard.kind === "dragun-pocket") {
        // High Dragun Phase 2 Safe-Pocket Glow
        const pulse = 1 + Math.sin(t * 11 + hazard.id) * 0.055;
        const r = hazard.radius * pulse;
        ctx.drawCircle(this.points.next(hazard.x, hazard.y), r, COLOR_DRAGUN_POCKET_FILL);
        this.drawRingWithPool(
          ctx,
          this.points,
          hazard.x,
          hazard.y,
          r,
          HAZARD_COS,
          HAZARD_SIN,
          COLOR_DRAGUN_POCKET_RING,
          2.6,
        );
        this.drawRingWithPool(
          ctx,
          this.points,
          hazard.x,
          hazard.y,
          Math.max(8, r * 0.68),
          TELEGRAPH_COS,
          TELEGRAPH_SIN,
          COLOR_DRAGUN_POCKET_INNER,
          1.6,
        );
        continue;
      }

      if (hazard.kind !== "missile-target") {
        continue;
      }
      const progress =
        Number.isFinite(hazard.durationSec) && hazard.durationSec > 0
          ? clampUnit(hazard.timerSec / hazard.durationSec)
          : 0;
      const pulse = 1 + Math.sin(t * 22 + hazard.id) * 0.06;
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

  private drawChestFuses(
    ctx: ExcaliburGraphicsContext,
    sim: GungeonSimulation,
    room: RoomData,
  ): void {
    const t = sim.runTimeSec;
    for (const chest of room.chests) {
      if (chest.opened || chest.broken || chest.fuseDoused || chest.fuseTimerSec <= 0) {
        continue;
      }
      const frac = clampUnit(chest.fuseTimerSec / CHEST_FUSE_DURATION_SEC, 0);
      const startX = chest.x + 15;
      const startY = chest.y + 6;
      const cordLen = 6 + frac * 22;
      const midX = startX + cordLen * 0.55;
      const midY = startY + 5;
      const tipX = startX + cordLen;
      const tipY = startY + 2 + Math.sin(t * 28 + chest.id) * 1.5;

      // Dark braided burning fuse cord
      ctx.drawLine(
        this.points.next(startX, startY),
        this.points.next(midX, midY),
        COLOR_FUSE_CORD,
        3.0,
      );
      ctx.drawLine(
        this.points.next(midX, midY),
        this.points.next(tipX, tipY),
        COLOR_FUSE_CORD,
        2.6,
      );

      // Sizzling animated spark star at fuse tip
      const jitter = 4 + Math.sin(t * 42 + chest.id) * 2.4;
      ctx.drawLine(
        this.points.next(tipX - jitter, tipY - jitter * 0.6),
        this.points.next(tipX + jitter, tipY + jitter * 0.6),
        COLOR_FUSE_SPARK_OUTER,
        2.4,
      );
      ctx.drawLine(
        this.points.next(tipX - jitter * 0.6, tipY + jitter),
        this.points.next(tipX + jitter * 0.6, tipY - jitter),
        COLOR_FUSE_SPARK_OUTER,
        2.4,
      );
      ctx.drawCircle(this.points.next(tipX, tipY), 3.4, COLOR_FUSE_SPARK_CORE);

      // Urgency warning pulse ring when < 2.2s remain
      if (chest.fuseTimerSec < 2.2) {
        const warnR = 24 + Math.sin(t * 24) * 3.5;
        this.drawRingWithPool(
          ctx,
          this.points,
          chest.x,
          chest.y,
          warnR,
          TELEGRAPH_COS,
          TELEGRAPH_SIN,
          COLOR_FUSE_DANGER_RING,
          2.2,
        );
      }
    }
  }

  private drawActiveBeams(ctx: ExcaliburGraphicsContext, sim: GungeonSimulation): void {
    const beams = readSimExtensions(sim).activeBeams;
    if (!beams || beams.length === 0) {
      return;
    }

    const t = sim.runTimeSec;
    for (const beam of beams) {
      if (
        !Number.isFinite(beam.x1) ||
        !Number.isFinite(beam.y1) ||
        !Number.isFinite(beam.x2) ||
        !Number.isFinite(beam.y2)
      ) {
        continue;
      }

      const colors = getBeamColors(beam.colorHex);
      const pulse = 1 + Math.sin(t * 36 + beam.sourceId) * 0.1;
      const baseW = Math.max(4, beam.width) * pulse;
      const glowW = baseW * 2.15;
      const outerW = baseW * 1.15;
      const coreW = Math.max(2.6, baseW * 0.44);

      const dx = beam.x2 - beam.x1;
      const dy = beam.y2 - beam.y1;
      const len = Math.hypot(dx, dy);
      if (len < 2) {
        continue;
      }
      const nx = dx / len;
      const ny = dy / len;
      const px = -ny;
      const py = nx;

      if (beam.curving) {
        // Curving Proton Backpack stream with crackling magenta energy helix (ref-09)
        let prevX = beam.x1;
        let prevY = beam.y1;
        let prevHx = beam.x1;
        let prevHy = beam.y1;
        for (let i = 1; i <= CURVED_BEAM_SEGMENTS; i += 1) {
          const u = i / CURVED_BEAM_SEGMENTS;
          const envelope = Math.sin(u * Math.PI);
          const sway = Math.sin(u * Math.PI * 2.5 - t * 22 + beam.sourceId) * 10 * envelope;
          const cx = beam.x1 + dx * u + px * sway;
          const cy = beam.y1 + dy * u + py * sway;

          ctx.drawLine(
            this.points.next(prevX, prevY),
            this.points.next(cx, cy),
            colors.glow,
            glowW,
          );
          ctx.drawLine(
            this.points.next(prevX, prevY),
            this.points.next(cx, cy),
            colors.mid,
            outerW,
          );
          ctx.drawLine(
            this.points.next(prevX, prevY),
            this.points.next(cx, cy),
            COLOR_BEAM_CORE_WHITE,
            coreW,
          );

          // Crackling secondary helix tendril
          const helixOff = Math.sin(u * Math.PI * 6 - t * 34) * (baseW * 0.95) * envelope;
          const hx = cx + px * helixOff;
          const hy = cy + py * helixOff;
          ctx.drawLine(
            this.points.next(prevHx, prevHy),
            this.points.next(hx, hy),
            COLOR_BEAM_HELIX_MAGENTA,
            2.2,
          );

          prevX = cx;
          prevY = cy;
          prevHx = hx;
          prevHy = hy;
        }
      } else {
        // Straight high-energy beam / eye-laser (Demon Head, Flamethrower, Mega Douser, Beholster, Shelleton)
        ctx.drawLine(
          this.points.next(beam.x1, beam.y1),
          this.points.next(beam.x2, beam.y2),
          colors.glow,
          glowW,
        );
        ctx.drawLine(
          this.points.next(beam.x1, beam.y1),
          this.points.next(beam.x2, beam.y2),
          colors.mid,
          outerW,
        );
        ctx.drawLine(
          this.points.next(beam.x1, beam.y1),
          this.points.next(beam.x2, beam.y2),
          COLOR_BEAM_CORE_WHITE,
          coreW,
        );

        // Element-specific shimmer beads traveling down the beam
        const beadCount = Math.max(2, Math.min(6, Math.floor(len / 70)));
        const beadColor =
          beam.element === "water"
            ? COLOR_BEAM_WATER_FOAM
            : beam.element === "fire"
              ? COLOR_BEAM_FIRE_GOLD
              : colors.spark;
        for (let i = 0; i < beadCount; i += 1) {
          const u = ((t * 3.8 + i / beadCount) % 1) * 0.92 + 0.04;
          const wobble = Math.sin(t * 26 + i * 2.1) * (baseW * 0.32);
          const bx = beam.x1 + dx * u + px * wobble;
          const by = beam.y1 + dy * u + py * wobble;
          ctx.drawCircle(this.points.next(bx, by), Math.max(2.2, baseW * 0.34), beadColor);
        }
      }

      // Origin emitter bloom
      ctx.drawCircle(this.points.next(beam.x1, beam.y1), baseW * 0.72, colors.mid);
      ctx.drawCircle(this.points.next(beam.x1, beam.y1), baseW * 0.38, COLOR_BEAM_CORE_WHITE);

      // Shimmering impact flare at raycast endpoint (x2, y2)
      const flareR = baseW * (0.95 + Math.sin(t * 44 + beam.sourceId) * 0.22);
      ctx.drawCircle(this.points.next(beam.x2, beam.y2), flareR * 1.45, colors.glow);
      ctx.drawCircle(this.points.next(beam.x2, beam.y2), flareR * 0.85, colors.mid);
      ctx.drawCircle(this.points.next(beam.x2, beam.y2), flareR * 0.45, COLOR_BEAM_CORE_WHITE);

      const starAngle = t * 14 + beam.sourceId;
      const sc = Math.cos(starAngle);
      const ss = Math.sin(starAngle);
      const starLen = flareR * 1.45;
      ctx.drawLine(
        this.points.next(beam.x2 - sc * starLen, beam.y2 - ss * starLen),
        this.points.next(beam.x2 + sc * starLen, beam.y2 + ss * starLen),
        COLOR_BEAM_CORE_WHITE,
        2.4,
      );
      ctx.drawLine(
        this.points.next(beam.x2 + ss * starLen, beam.y2 - sc * starLen),
        this.points.next(beam.x2 - ss * starLen, beam.y2 + sc * starLen),
        COLOR_BEAM_CORE_WHITE,
        2.4,
      );
    }
  }

  private drawSniperSightlines(ctx: ExcaliburGraphicsContext, sim: GungeonSimulation): void {
    const t = sim.runTimeSec;
    for (const enemy of sim.enemies) {
      if (!enemy.alive || !enemy.sniperSightActive) {
        continue;
      }
      if (!Number.isFinite(enemy.sniperSightX) || !Number.isFinite(enemy.sniperSightY)) {
        continue;
      }
      const almostFiring = enemy.telegraphSec > 0 && enemy.telegraphSec <= 0.24;
      const flashWhite = almostFiring && Math.floor(t * 32) % 2 === 0;
      const coreColor = flashWhite ? COLOR_SNIPER_LOCK : COLOR_SNIPER_LINE;
      const coreWidth = almostFiring ? 2.4 : 1.5;

      ctx.drawLine(
        this.points.next(enemy.x, enemy.y),
        this.points.next(enemy.sniperSightX, enemy.sniperSightY),
        COLOR_SNIPER_GLOW,
        almostFiring ? 5.6 : 3.8,
      );
      ctx.drawLine(
        this.points.next(enemy.x, enemy.y),
        this.points.next(enemy.sniperSightX, enemy.sniperSightY),
        coreColor,
        coreWidth,
      );
      // Laser lock dot on target endpoint
      ctx.drawCircle(
        this.points.next(enemy.sniperSightX, enemy.sniperSightY),
        almostFiring ? 4.2 : 2.8,
        coreColor,
      );
    }
  }

  private drawBulletTrails(ctx: ExcaliburGraphicsContext, sim: GungeonSimulation): void {
    for (const proj of sim.projectiles) {
      if (!proj.alive || proj.owner === "enemy") {
        continue;
      }
      const speed = Math.hypot(proj.vx, proj.vy);
      if (speed > 40) {
        const inv = 1 / speed;
        const tailLen = proj.visual === "player-rocket" ? 18 : 13;
        const trailColor =
          proj.visual === "player-electric"
            ? COLOR_PLAYER_ELECTRIC_TRAIL
            : proj.visual === "player-sword-beam"
              ? COLOR_PLAYER_SWORD_TRAIL
              : proj.visual === "player-cyan"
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
    if (p.isRolling && p.rollElapsedSec <= ROLL_IFRAME_SEC) {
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

    if (p.rageSec > 0 || p.tableRageSec > 0) {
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

    if (p.petrifiedSec > 0) {
      this.drawRingWithPool(
        ctx,
        this.points,
        p.x,
        p.y,
        21,
        TELEGRAPH_COS,
        TELEGRAPH_SIN,
        COLOR_PETRIFIED_RING,
        3.0,
      );
    }
  }

  private drawEnemyTelegraphsAndStatus(
    ctx: ExcaliburGraphicsContext,
    sim: GungeonSimulation,
  ): void {
    const t = sim.runTimeSec;
    for (const enemy of sim.enemies) {
      if (!enemy.alive) {
        continue;
      }

      // High Dragun Phase 2 Exposed Heart pulsing target aura
      if (enemy.kind === "high-dragun" && enemy.heartExposedSec > 0) {
        const beat = 1 + Math.sin(t * 18) * 0.14;
        const hx = enemy.x;
        const hy = enemy.y + 12;
        ctx.drawCircle(this.points.next(hx, hy), 26 * beat, COLOR_DRAGUN_HEART_GLOW);
        this.drawRingWithPool(
          ctx,
          this.points,
          hx,
          hy,
          22 * beat,
          HAZARD_COS,
          HAZARD_SIN,
          COLOR_DRAGUN_HEART_RING,
          3.0,
        );
        this.drawRingWithPool(
          ctx,
          this.points,
          hx,
          hy,
          13 * beat,
          TELEGRAPH_COS,
          TELEGRAPH_SIN,
          COLOR_DRAGUN_HEART_GOLD,
          2.0,
        );
      }

      // Gorgun petrifying gaze expanding shriek ring
      if (enemy.petrifyFlashSec > 0) {
        const prog = 1 - clampUnit(enemy.petrifyFlashSec / 0.65, 0);
        const gazeR = 26 + prog * 150;
        this.drawRingWithPool(
          ctx,
          this.points,
          enemy.x,
          enemy.y,
          gazeR,
          HAZARD_COS,
          HAZARD_SIN,
          COLOR_GORGUN_GAZE_RING,
          3.2,
        );
        this.drawRingWithPool(
          ctx,
          this.points,
          enemy.x,
          enemy.y,
          Math.max(8, gazeR * 0.65),
          TELEGRAPH_COS,
          TELEGRAPH_SIN,
          COLOR_GORGUN_GAZE_CORE,
          2.0,
        );
      }

      // Jammed dark-crimson flame aura
      if (enemy.jammed) {
        const jr = enemy.radius + 6 + Math.sin(t * 16 + enemy.id) * 2.2;
        this.drawRingWithPool(
          ctx,
          this.points,
          enemy.x,
          enemy.y,
          jr,
          TELEGRAPH_COS,
          TELEGRAPH_SIN,
          COLOR_JAMMED_AURA,
          2.6,
        );
        const wispY = enemy.y - enemy.radius - ((t * 28 + enemy.id * 7) % 14);
        ctx.drawRectangle(
          this.points.next(enemy.x + Math.sin(t * 14 + enemy.id) * 6 - 1.5, wispY),
          3,
          5,
          COLOR_JAMMED_CORE,
        );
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
        const r = enemy.radius + 10 + Math.sin(t * 14) * 3;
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
        const f = Math.sin(t * 20 + enemy.id) * 4;
        ctx.drawRectangle(this.points.next(enemy.x + f - 2.5, enemy.y - 13), 5, 7, COLOR_FIRE_MID);
        ctx.drawRectangle(
          this.points.next(enemy.x - f * 0.6 - 1.5, enemy.y - 16),
          3,
          5,
          COLOR_FIRE_CORE,
        );
      }

      if (enemy.poisonSec > 0) {
        const b = Math.sin(t * 10 + enemy.id) * 5;
        ctx.drawRectangle(
          this.points.next(enemy.x + b - 2, enemy.y - 14),
          4,
          4,
          COLOR_POISON_BUBBLE,
        );
      }

      if (enemy.chillSec > 0) {
        ctx.drawRectangle(
          this.points.next(enemy.x - enemy.radius * 0.6, enemy.y - enemy.radius * 0.5),
          4,
          4,
          COLOR_CHILL_CRYSTAL,
        );
        ctx.drawRectangle(
          this.points.next(enemy.x + enemy.radius * 0.4, enemy.y - enemy.radius * 0.3),
          3.5,
          3.5,
          COLOR_CHILL_CRYSTAL,
        );
      }

      if (enemy.stunSec > 0) {
        const headY = enemy.y - (enemy.isBoss ? 48 : 26);
        for (let i = 0; i < 3; i += 1) {
          const angle = t * 7 + (i * Math.PI * 2) / 3;
          const sx = enemy.x + Math.cos(angle) * 14;
          const sy = headY + Math.sin(angle) * 4.5;
          ctx.drawCircle(this.points.next(sx, sy), 2.8, COLOR_STUN_STAR);
        }
      }
    }
  }

  private drawDarknessCurtainsAndEyes(
    ctx: ExcaliburGraphicsContext,
    sim: GungeonSimulation,
    room: RoomData,
  ): void {
    if (this.activeDarknessSec <= 0 || sim.phase !== "playing") {
      return;
    }

    // 4 non-overlapping dark shadow curtains framing the 512x512 radial spotlight canvas
    const px = sim.player.x;
    const py = sim.player.y;
    const leftEdge = px - DARKNESS_HALF;
    const rightEdge = px + DARKNESS_HALF;
    const topEdge = py - DARKNESS_HALF;
    const botEdge = py + DARKNESS_HALF;
    const minX = -320;
    const minY = -320;
    const maxX = room.width + 320;
    const maxY = room.height + 320;

    if (topEdge > minY) {
      ctx.drawRectangle(
        this.points.next(minX, minY),
        maxX - minX,
        topEdge - minY,
        COLOR_DARKNESS_CURTAIN,
      );
    }
    if (botEdge < maxY) {
      ctx.drawRectangle(
        this.points.next(minX, botEdge),
        maxX - minX,
        maxY - botEdge,
        COLOR_DARKNESS_CURTAIN,
      );
    }
    if (leftEdge > minX) {
      ctx.drawRectangle(
        this.points.next(minX, topEdge),
        leftEdge - minX,
        DARKNESS_SPOTLIGHT_SIZE,
        COLOR_DARKNESS_CURTAIN,
      );
    }
    if (rightEdge < maxX) {
      ctx.drawRectangle(
        this.points.next(rightEdge, topEdge),
        maxX - rightEdge,
        DARKNESS_SPOTLIGHT_SIZE,
        COLOR_DARKNESS_CURTAIN,
      );
    }

    // Glowing menacing boss eyes piercing through Cannonbalrog's darkness!
    const t = sim.runTimeSec;
    for (const enemy of sim.enemies) {
      if (!enemy.alive || !enemy.isBoss) {
        continue;
      }
      const pulse = 1 + Math.sin(t * 14) * 0.16;
      const eyeY = enemy.y - 6;
      const leftEyeX = enemy.x - 10;
      const rightEyeX = enemy.x + 10;

      ctx.drawCircle(this.points.next(leftEyeX, eyeY), 7.5 * pulse, COLOR_BOSS_EYE_GLOW);
      ctx.drawCircle(this.points.next(rightEyeX, eyeY), 7.5 * pulse, COLOR_BOSS_EYE_GLOW);
      ctx.drawCircle(this.points.next(leftEyeX, eyeY), 4.0, COLOR_BOSS_EYE_IRIS);
      ctx.drawCircle(this.points.next(rightEyeX, eyeY), 4.0, COLOR_BOSS_EYE_IRIS);
      ctx.drawCircle(this.points.next(leftEyeX, eyeY), 1.8, COLOR_BOSS_EYE_PUPIL);
      ctx.drawCircle(this.points.next(rightEyeX, eyeY), 1.8, COLOR_BOSS_EYE_PUPIL);
    }
  }

  private drawMuzzleFlashes(ctx: ExcaliburGraphicsContext): void {
    for (const flash of this.muzzleFlashes) {
      if (!flash.active) {
        continue;
      }
      const ratio = clampUnit(flash.remainingSec / MUZZLE_FLASH_DURATION_SEC, 0);
      const s = flash.scale * (0.72 + ratio * 0.42);
      const c = Math.cos(flash.aimAngle);
      const sn = Math.sin(flash.aimAngle);
      const px = -sn;
      const py = c;

      const tipColor =
        flash.palette === "cyan" || flash.palette === "electric"
          ? COLOR_MUZZLE_CYAN_TIP
          : flash.palette === "purple"
            ? COLOR_MUZZLE_PURPLE_TIP
            : flash.palette === "fire"
              ? COLOR_MUZZLE_FIRE_TIP
              : COLOR_MUZZLE_TIP;
      const midColor =
        flash.palette === "cyan" || flash.palette === "electric"
          ? COLOR_MUZZLE_CYAN_MID
          : flash.palette === "purple"
            ? COLOR_MUZZLE_PURPLE_MID
            : flash.palette === "fire"
              ? COLOR_MUZZLE_FIRE_MID
              : COLOR_MUZZLE_MID;

      // Tight jagged multi-prong EtG pixel ignition cone accent over barrel tip (ref-01 / ref-05)
      const fwdLen = 20 * s;
      const sideLen = 9 * s;
      const baseX = flash.x + c * 2;
      const baseY = flash.y + sn * 2;

      // Side muzzle-brake flare vents perpendicular to aim angle
      ctx.drawLine(
        this.points.next(baseX + px * sideLen, baseY + py * sideLen),
        this.points.next(baseX - px * sideLen, baseY - py * sideLen),
        tipColor,
        3.4 * s,
      );
      // Forward jagged central spear & diagonal wing tongues
      ctx.drawLine(
        this.points.next(baseX, baseY),
        this.points.next(baseX + c * fwdLen, baseY + sn * fwdLen),
        tipColor,
        6.5 * s,
      );
      ctx.drawLine(
        this.points.next(baseX + c * 4 * s, baseY + sn * 4 * s),
        this.points.next(
          baseX + c * (fwdLen * 0.72) + px * (sideLen * 0.78),
          baseY + sn * (fwdLen * 0.72) + py * (sideLen * 0.78),
        ),
        tipColor,
        3.6 * s,
      );
      ctx.drawLine(
        this.points.next(baseX + c * 4 * s, baseY + sn * 4 * s),
        this.points.next(
          baseX + c * (fwdLen * 0.72) - px * (sideLen * 0.78),
          baseY + sn * (fwdLen * 0.72) - py * (sideLen * 0.78),
        ),
        tipColor,
        3.6 * s,
      );
      // Blazing yellow inner cone
      ctx.drawLine(
        this.points.next(baseX, baseY),
        this.points.next(baseX + c * (fwdLen * 0.78), baseY + sn * (fwdLen * 0.78)),
        midColor,
        4.6 * s,
      );
      // Crisp pixel-snapped blinding white-hot barrel core + trailing hot spark pixels
      const coreSz = Math.max(4, Math.round(7 * s));
      const coreX = Math.round(baseX + c * 5 * s - coreSz * 0.5);
      const coreY = Math.round(baseY + sn * 5 * s - coreSz * 0.5);
      ctx.drawRectangle(this.points.next(coreX, coreY), coreSz, coreSz, COLOR_MUZZLE_CORE);
      if (ratio > 0.32) {
        const sparkX = Math.round(baseX + c * (fwdLen * 1.06));
        const sparkY = Math.round(baseY + sn * (fwdLen * 1.06));
        ctx.drawRectangle(this.points.next(sparkX - 1, sparkY - 1), 3, 3, midColor);
      }
    }
  }

  private drawBlankWaves(
    ctx: ExcaliburGraphicsContext,
    sim: GungeonSimulation,
    room: RoomData,
  ): void {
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
      // Chunky pixel-stepped Blank shockwave blocks (zero thin smooth vector circle outlines!)
      this.drawPixelWaveRing(ctx, this.points, wave.x, wave.y, wave.radius + 3, glowColor, 10);
      this.drawPixelWaveRing(ctx, this.points, wave.x, wave.y, wave.radius, outerColor, 6);
      if (wave.radius > 10) {
        this.drawPixelWaveRing(ctx, this.points, wave.x, wave.y, wave.radius - 4, innerColor, 4);
      }
    }
  }

  private drawPixelWaveRing(
    ctx: ExcaliburGraphicsContext,
    pool: VecPool,
    cx: number,
    cy: number,
    radius: number,
    color: Color,
    blockSize: number,
  ): void {
    const px = Math.max(2, Math.round(blockSize));
    const half = px >> 1;
    const count = BLANK_COS.length;
    for (let i = 0; i < count; i += 1) {
      const c = BLANK_COS[i] ?? 0;
      const s = BLANK_SIN[i] ?? 0;
      const x = Math.round((cx + c * radius) / 2) * 2 - half;
      const y = Math.round((cy + s * radius) / 2) * 2 - half;
      ctx.drawRectangle(pool.next(x, y), px, px, color);
    }
  }

  private drawPlayerOverheadBars(ctx: ExcaliburGraphicsContext, sim: GungeonSimulation): void {
    const p = sim.player;
    if (sim.phase !== "playing") {
      return;
    }

    const barW = 42;
    const barH = 5;
    const bx = p.x - barW * 0.5;
    const reloadY = p.y - 34;

    // 1. Overhead Reload Bar
    if (p.isReloading) {
      const ratio =
        Number.isFinite(p.reloadDurationSec) && p.reloadDurationSec > 0
          ? clampUnit(p.reloadElapsedSec / p.reloadDurationSec, 1)
          : 1;

      ctx.drawRectangle(
        this.points.next(bx - 1, reloadY - 1),
        barW + 2,
        barH + 2,
        COLOR_RELOAD_BORDER,
      );
      ctx.drawRectangle(this.points.next(bx, reloadY), barW, barH, COLOR_RELOAD_BG);
      ctx.drawRectangle(
        this.points.next(bx + 1, reloadY + 1),
        barW - 2,
        barH - 2,
        COLOR_RELOAD_TRACK,
      );
      if (ratio > 0) {
        ctx.drawRectangle(
          this.points.next(bx + 1, reloadY + 1),
          (barW - 2) * ratio,
          barH - 2,
          COLOR_RELOAD_FILL,
        );
      }
      const needleX = bx + 1 + (barW - 2) * ratio;
      ctx.drawLine(
        this.points.next(needleX, reloadY - 2),
        this.points.next(needleX, reloadY + barH + 2),
        COLOR_RELOAD_NEEDLE,
        2.5,
      );
    } else if (this.reloadCompleteFlashSec > 0) {
      ctx.drawRectangle(
        this.points.next(bx - 1, reloadY - 1),
        barW + 2,
        barH + 2,
        COLOR_RELOAD_FLASH,
      );
    }

    // 2. Player Overhead Burn Meter (player.burnMeter > 0)
    if (p.burnMeter > 0.01) {
      const burnRatio = clampUnit(p.burnMeter, 0);
      const burnY = p.isReloading ? reloadY - 10 : reloadY;
      const flicker = Math.sin(sim.runTimeSec * 28) > 0;
      const fillColor = burnRatio >= 0.65 && flicker ? COLOR_BURN_FILL_HIGH : COLOR_BURN_FILL_LOW;

      ctx.drawRectangle(this.points.next(bx - 1, burnY - 1), barW + 2, barH + 2, COLOR_BURN_BORDER);
      ctx.drawRectangle(this.points.next(bx, burnY), barW, barH, COLOR_BURN_BG);
      ctx.drawRectangle(
        this.points.next(bx + 1, burnY + 1),
        (barW - 2) * burnRatio,
        barH - 2,
        fillColor,
      );
      // Flickering pixel flame pip on left side of Burn Meter
      const flameH = flicker ? 7 : 5;
      ctx.drawRectangle(
        this.points.next(bx - 5, burnY + barH - flameH),
        3.5,
        flameH,
        COLOR_FIRE_MID,
      );
      ctx.drawRectangle(
        this.points.next(bx - 4.2, burnY + barH - flameH + 1.5),
        2,
        Math.max(2, flameH - 3),
        COLOR_FIRE_CORE,
      );
    }

    // 3. Weapon Charge / Empty-Gun Throw Bar
    const activeSlot = p.weapons[p.activeWeaponIndex];
    const activeGun = activeSlot ? GUNS[activeSlot.gunId] : null;
    let chargeRatio = 0;
    let isThrowCharge = false;
    if (p.chargeSec > 0.04 && activeGun?.chargeSec && activeGun.chargeSec > 0) {
      chargeRatio = clampUnit(p.chargeSec / activeGun.chargeSec, 0);
    } else if (p.emptyThrowChargeSec > 0.04) {
      chargeRatio = clampUnit(p.emptyThrowChargeSec / EMPTY_THROW_CHARGE_SEC, 0);
      isThrowCharge = true;
    }
    if (chargeRatio > 0) {
      const cy = reloadY + 7;
      const fillColor =
        chargeRatio >= 0.99 || isThrowCharge ? COLOR_CHARGE_READY : COLOR_CHARGE_CYAN;
      ctx.drawRectangle(this.points.next(bx, cy), barW, 4, COLOR_RELOAD_BG);
      ctx.drawRectangle(this.points.next(bx + 1, cy + 1), (barW - 2) * chargeRatio, 2, fillColor);
    }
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
