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
import { FIRE_IGNITE_DELAY_SEC, ROLL_IFRAME_SEC, TILE_SIZE } from "./constants.ts";
import type { GungeonSimulation } from "./simulation.ts";
import type { InteractPrompt, RoomData, SimEvent } from "./types.ts";

const Z_SHOP_PRICES = 11;
const Z_PARTICLES = 30;
const Z_FX_OVERLAY = 35;
const Z_INTERACT_PILL = 36;

const PARTICLE_CAPACITY = 180;
const BLANK_RING_SEGMENTS = 28;
const HAZARD_RING_SEGMENTS = 18;
const AURA_RING_SEGMENTS = 20;
const FADE_PALETTE_STEPS = 16;
const SIGHT_DOT_COUNT = 7;

const INTERACT_PILL_WIDTH = 276;
const INTERACT_PILL_HEIGHT = 36;
const SHOP_PRICE_STRIP_WIDTH = 540;
const SHOP_PRICE_STRIP_HEIGHT = 34;
const SHOP_PRICE_CENTER_X = 11.75 * TILE_SIZE;
const SHOP_PRICE_BASE_Y = 8.4 * TILE_SIZE + 26;

const MAX_EXPLOSION_RINGS = 8;
const EXPLOSION_RING_DURATION_SEC = 0.28;
const MUZZLE_FLASH_DURATION_SEC = 0.065;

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

const AURA_COS: readonly number[] = Array.from({ length: AURA_RING_SEGMENTS }, (_, i) =>
  Math.cos((i / AURA_RING_SEGMENTS) * Math.PI * 2),
);
const AURA_SIN: readonly number[] = Array.from({ length: AURA_RING_SEGMENTS }, (_, i) =>
  Math.sin((i / AURA_RING_SEGMENTS) * Math.PI * 2),
);

const BLANK_OUTER_COLORS: readonly Color[] = Array.from(
  { length: FADE_PALETTE_STEPS + 1 },
  (_, i) => Color.fromRGB(50, 184, 255, (i / FADE_PALETTE_STEPS) * 0.88),
);
const BLANK_INNER_COLORS: readonly Color[] = Array.from(
  { length: FADE_PALETTE_STEPS + 1 },
  (_, i) => Color.fromRGB(224, 252, 255, (i / FADE_PALETTE_STEPS) * 0.95),
);
const EXPLOSION_RING_COLORS: readonly Color[] = Array.from(
  { length: FADE_PALETTE_STEPS + 1 },
  (_, i) => Color.fromRGB(255, 168, 42, (i / FADE_PALETTE_STEPS) * 0.9),
);
const SIGHT_DOT_COLORS: readonly Color[] = Array.from({ length: SIGHT_DOT_COUNT }, (_, i) => {
  const fade = 1 - (i + 0.5) / SIGHT_DOT_COUNT;
  return Color.fromRGB(255, 244, 200, 0.42 * fade);
});

const COLOR_CHEST_SHAFT_OUTER = Color.fromRGB(255, 232, 168, 0.085);
const COLOR_CHEST_SHAFT_INNER = Color.fromRGB(255, 248, 214, 0.13);
const COLOR_CHEST_GLOW = Color.fromRGB(255, 218, 128, 0.16);

const COLOR_FIRE_OUTER = Color.fromRGB(255, 76, 24, 0.56);
const COLOR_FIRE_MID = Color.fromRGB(255, 152, 32, 0.68);
const COLOR_FIRE_CORE = Color.fromRGB(255, 238, 128, 0.84);

const COLOR_MISSILE_FILL = Color.fromRGB(255, 30, 45, 0.18);
const COLOR_MISSILE_RING = Color.fromRGB(255, 42, 54, 0.92);
const COLOR_MISSILE_INNER = Color.fromRGB(255, 224, 120, 0.88);

const COLOR_DODGE_TRAIL_0 = Color.fromRGB(238, 232, 220, 0.34);
const COLOR_DODGE_TRAIL_1 = Color.fromRGB(238, 232, 220, 0.22);
const COLOR_DODGE_TRAIL_2 = Color.fromRGB(238, 232, 220, 0.12);
const COLOR_DODGE_IFRAME_RING = Color.fromRGB(168, 238, 255, 0.52);

const COLOR_RAGE_AURA = Color.fromRGB(239, 68, 68, 0.58);
const COLOR_BOSS_ENRAGE_RING = Color.fromRGB(255, 64, 48, 0.72);
const COLOR_STUN_STAR = Color.fromRGB(126, 242, 255, 0.92);

const COLOR_TABLE_HP_BG = Color.fromRGB(14, 17, 24, 0.85);
const COLOR_TABLE_HP_FILL = Color.fromRGB(230, 158, 72, 0.92);

const COLOR_RELOAD_BG = Color.fromRGB(14, 17, 24, 0.9);
const COLOR_RELOAD_BORDER = Color.fromRGB(224, 230, 240, 0.85);
const COLOR_RELOAD_FILL = Color.fromRGB(250, 204, 21, 0.94);
const COLOR_RELOAD_NEEDLE = Color.fromHex("#FFFFFF");

const COLOR_RETICLE_SHADOW = Color.fromRGB(10, 12, 16, 0.78);
const COLOR_RETICLE_NORMAL = Color.fromRGB(255, 248, 224, 0.95);
const COLOR_RETICLE_RELOAD = Color.fromRGB(255, 196, 56, 0.92);
const COLOR_RETICLE_CENTER = Color.fromRGB(255, 76, 66, 0.95);

const COLOR_MUZZLE_OUTER = Color.fromRGB(255, 164, 36, 0.78);
const COLOR_MUZZLE_CORE = Color.fromRGB(255, 252, 220, 0.96);

interface ExplosionRing {
  active: boolean;
  x: number;
  y: number;
  maxRadius: number;
  ageSec: number;
}

interface ShopPriceEntry {
  x: number;
  price: number;
  affordable: boolean;
}

function clampUnit(value: number, fallback = 0): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;
}

/**
 * Renders world-space visual effects, particle bursts (`CircleParticleBatch`),
 * aim reticle & gamepad sightline, reload bar, Blank shockwaves, fire & missile
 * hazards, chest room volumetric light shafts, shop price tags, and floating
 * contextual `[A]` interact prompts.
 */
export class GungeonFxOverlay {
  private readonly scene: Scene;
  private readonly particles: CircleParticleBatch;
  private readonly overlayActor: Actor;
  private readonly points = new VecPool(512);

  private readonly interactActor: Actor;
  private readonly interactCanvas: Canvas;
  private interactLabel = "";
  private interactAffordable = true;
  private interactGamepad = false;

  private readonly shopPriceActor: Actor;
  private readonly shopPriceCanvas: Canvas;
  private readonly shopPriceEntries: ShopPriceEntry[] = Array.from({ length: 8 }, () => ({
    x: 0,
    price: 0,
    affordable: false,
  }));
  private shopPriceCount = 0;
  private shopPriceRoomId = -1;
  private shopPriceChamber = -1;

  private readonly explosionRings: readonly ExplosionRing[];
  private explosionCursor = 0;

  private muzzleFlashSec = 0;
  private muzzleFlashX = 0;
  private muzzleFlashY = 0;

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

    this.explosionRings = Array.from({ length: MAX_EXPLOSION_RINGS }, () => ({
      active: false,
      x: 0,
      y: 0,
      maxRadius: 80,
      ageSec: 0,
    }));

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

    this.shopPriceCanvas = createCrispCanvas({
      width: SHOP_PRICE_STRIP_WIDTH,
      height: SHOP_PRICE_STRIP_HEIGHT,
      cache: true,
      draw: (ctx: CanvasRenderingContext2D) => {
        this.drawShopPrices(ctx);
      },
    });
    this.shopPriceActor = new Actor({
      name: "gungeon-shop-prices",
      pos: vec(SHOP_PRICE_CENTER_X, SHOP_PRICE_BASE_Y),
      z: Z_SHOP_PRICES,
      collisionType: CollisionType.PreventCollision,
    });
    optimizeStaticActor(this.shopPriceActor, { forceOnScreen: true });
    this.shopPriceActor.graphics.use(this.shopPriceCanvas);
    this.shopPriceActor.graphics.isVisible = false;
    this.scene.add(this.shopPriceActor);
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
        case "gun-fire":
          this.muzzleFlashSec = MUZZLE_FLASH_DURATION_SEC;
          this.muzzleFlashX = event.x;
          this.muzzleFlashY = event.y;
          this.particles.spawnBurst(event.x, event.y, 4, "#FFE65C", 130, 3.2, 0.13, 0.8);
          break;
        case "dodge-start":
          this.particles.spawnBurst(event.x, event.y + 12, 6, "#D8CBB8", 75, 4.2, 0.26, 0.7);
          break;
        case "dodge-land":
          this.particles.spawnBurst(event.x, event.y + 14, 8, "#E6D8C4", 95, 3.8, 0.24, 0.6);
          break;
        case "blank-blast":
          this.particles.spawnBurst(event.x, event.y, 18, "#5CE8FF", 340, 4.8, 0.36, 0.35);
          this.particles.spawnBurst(event.x, event.y, 8, "#FFFFFF", 260, 3.5, 0.26, 0.4);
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
            this.particles.spawnBurst(event.x, event.y, 24, "#FF8C24", 310, 6.2, 0.56, 0.5);
            this.particles.spawnBurst(event.x, event.y, 14, "#FFE65C", 240, 5.0, 0.44, 0.6);
            this.spawnExplosionRing(event.x, event.y, 145);
          } else {
            this.particles.spawnBurst(event.x, event.y, 10, "#FFE254", 210, 4.2, 0.36, 0.6);
            this.particles.spawnBurst(event.x, event.y, 5, "#FF4848", 170, 3.6, 0.3, 0.7);
          }
          break;
        case "player-hit":
          this.particles.spawnBurst(event.x, event.y, 12, "#FF2E38", 220, 4.4, 0.32, 0.6);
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
        case "explosion":
          this.particles.spawnBurst(event.x, event.y, 16, "#FF521B", 290, 6.2, 0.44, 0.55);
          this.particles.spawnBurst(event.x, event.y, 10, "#FFE254", 220, 4.8, 0.34, 0.65);
          this.spawnExplosionRing(event.x, event.y, event.radius);
          break;
        default:
          break;
      }
    }
  }

  sync(sim: GungeonSimulation, dtSec: number, gamepadConnected = false): void {
    if (this.disposed) {
      return;
    }
    this.latestSim = sim;

    const dt = Number.isFinite(dtSec) ? Math.min(Math.max(dtSec, 0), 0.05) : 0;
    this.particles.step(dt);

    if (this.muzzleFlashSec > 0) {
      this.muzzleFlashSec = Math.max(0, this.muzzleFlashSec - dt);
    }

    for (const ring of this.explosionRings) {
      if (!ring.active) {
        continue;
      }
      ring.ageSec += dt;
      if (ring.ageSec >= EXPLOSION_RING_DURATION_SEC) {
        ring.active = false;
      }
    }

    this.syncInteractPill(sim, gamepadConnected);
    this.syncShopPrices(sim);
  }

  clear(): void {
    this.particles.clear();
    for (const ring of this.explosionRings) {
      ring.active = false;
      ring.ageSec = 0;
    }
    this.explosionCursor = 0;
    this.muzzleFlashSec = 0;
    this.interactActor.graphics.isVisible = false;
    this.shopPriceActor.graphics.isVisible = false;
    this.shopPriceCount = 0;
    this.shopPriceRoomId = -1;
    this.shopPriceChamber = -1;
    this.latestSim = null;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.clear();
    this.overlayActor.graphics.onPostDraw = null;

    const owned: Actor[] = [
      this.particles.actor,
      this.overlayActor,
      this.interactActor,
      this.shopPriceActor,
    ];
    detachNonLabelGraphics(owned);
    for (const actor of owned) {
      if (!actor.isKilled) {
        this.scene.remove(actor);
      }
    }
  }

  private spawnExplosionRing(x: number, y: number, radius: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    const slot = this.explosionRings[this.explosionCursor];
    this.explosionCursor = (this.explosionCursor + 1) % MAX_EXPLOSION_RINGS;
    if (!slot) {
      return;
    }
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.maxRadius = Number.isFinite(radius) ? Math.max(24, radius) : 24;
    slot.ageSec = 0;
  }

  private syncInteractPill(sim: GungeonSimulation, gamepadConnected: boolean): void {
    if (sim.phase !== "playing") {
      this.interactActor.graphics.isVisible = false;
      return;
    }
    const prompt: InteractPrompt | null = sim.getNearestInteractPrompt();
    if (!prompt) {
      this.interactActor.graphics.isVisible = false;
      return;
    }

    const bob = Math.sin(sim.runTimeSec * 5) * 2.5;
    this.interactActor.pos.setTo(prompt.x, prompt.y - 10 + bob);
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
    const cx = INTERACT_PILL_WIDTH / 2;
    const cy = INTERACT_PILL_HEIGHT / 2;

    const keyPrefix = this.interactGamepad ? "" : "[SPACE] ";
    ctx.font = `700 12px ${UI_FONT_FAMILY}`;
    const textW = ctx.measureText(`${keyPrefix}${this.interactLabel}`).width;
    const extraPad = this.interactGamepad ? 46 : 24;
    const pillW = Math.min(INTERACT_PILL_WIDTH - 8, Math.max(108, textW + extraPad));
    const pillH = 26;
    const x = cx - pillW / 2;
    const y = cy - pillH / 2;

    traceRoundedRect(ctx, x, y, pillW, pillH, 13);
    ctx.fillStyle = "rgba(14, 17, 24, 0.92)";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = this.interactAffordable ? "#FFE254" : "#94A3B8";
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

  private syncShopPrices(sim: GungeonSimulation): void {
    const room = sim.getCurrentRoom();
    if (room.kind !== "shop") {
      this.shopPriceActor.graphics.isVisible = false;
      return;
    }

    let visibleCount = 0;
    let dirty = room.id !== this.shopPriceRoomId || sim.floor.chamber !== this.shopPriceChamber;

    for (const item of room.shopItems) {
      if (item.purchased) {
        continue;
      }
      const price = sim.getEffectiveShopPrice(item);
      const affordable = sim.player.casings >= price;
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
      this.shopPriceCount = 0;
      this.shopPriceRoomId = room.id;
      this.shopPriceChamber = sim.floor.chamber;
      this.shopPriceActor.graphics.isVisible = false;
      return;
    }

    if (visibleCount !== this.shopPriceCount) {
      dirty = true;
    }

    this.shopPriceCount = visibleCount;
    this.shopPriceRoomId = room.id;
    this.shopPriceChamber = sim.floor.chamber;
    this.shopPriceActor.graphics.isVisible = true;
    if (dirty) {
      this.shopPriceCanvas.flagDirty();
    }
  }

  private drawShopPrices(ctx: CanvasRenderingContext2D): void {
    const originX = SHOP_PRICE_CENTER_X - SHOP_PRICE_STRIP_WIDTH / 2;
    const cy = SHOP_PRICE_STRIP_HEIGHT / 2;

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

      traceRoundedRect(ctx, lx - pillW / 2, cy - pillH / 2, pillW, pillH, 6);
      ctx.fillStyle = "rgba(14, 17, 24, 0.88)";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = entry.affordable ? "#F4B41B" : "#7F1D1D";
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

  private drawOverlay(ctx: ExcaliburGraphicsContext): void {
    const sim = this.latestSim;
    if (!sim) {
      return;
    }

    this.points.reset();
    const room = sim.getCurrentRoom();

    ctx.save();

    if (room.kind === "chest") {
      this.drawChestLightShaft(ctx, room);
    }

    this.drawHazards(ctx, sim);
    this.drawTableDurability(ctx, room);
    this.drawDodgeAndAuras(ctx, sim);
    this.drawEnemyStatusFX(ctx, sim);
    this.drawMuzzleFlash(ctx);
    this.drawExplosionRings(ctx);
    this.drawBlankWaves(ctx, sim);
    this.drawReloadBar(ctx, sim);
    this.drawAimReticle(ctx, sim);

    ctx.restore();
  }

  private drawChestLightShaft(ctx: ExcaliburGraphicsContext, room: RoomData): void {
    const cx = room.width * 0.5;
    const cy = room.height * 0.5;
    const topX = cx + 115;
    const topY = TILE_SIZE * 0.85;

    ctx.drawLine(
      this.points.next(topX, topY),
      this.points.next(cx - 12, cy + 28),
      COLOR_CHEST_SHAFT_OUTER,
      86,
    );
    ctx.drawLine(
      this.points.next(topX - 6, topY),
      this.points.next(cx - 4, cy + 16),
      COLOR_CHEST_SHAFT_INNER,
      42,
    );
    ctx.drawCircle(this.points.next(cx, cy + 4), 56, COLOR_CHEST_GLOW);
  }

  private drawHazards(ctx: ExcaliburGraphicsContext, sim: GungeonSimulation): void {
    for (const hazard of sim.hazards) {
      if (!hazard.alive) {
        continue;
      }
      if (hazard.kind === "fire") {
        if (hazard.timerSec < FIRE_IGNITE_DELAY_SEC) {
          // Clear 450ms ignition telegraph before fire deals damage
          const t = clampUnit(hazard.timerSec / FIRE_IGNITE_DELAY_SEC);
          this.drawRing(
            ctx,
            hazard.x,
            hazard.y,
            hazard.radius * (0.45 + 0.55 * t),
            HAZARD_COS,
            HAZARD_SIN,
            COLOR_FIRE_MID,
            2.4,
          );
          ctx.drawCircle(
            this.points.next(hazard.x, hazard.y),
            Math.max(6, hazard.radius * 0.35 * t),
            COLOR_FIRE_OUTER,
          );
          continue;
        }
        const flicker = Math.sin(sim.runTimeSec * 15 + hazard.id * 1.7);
        const rOuter = hazard.radius * (0.94 + flicker * 0.06);
        const rMid = hazard.radius * (0.64 - flicker * 0.05);
        ctx.drawCircle(this.points.next(hazard.x, hazard.y), rOuter, COLOR_FIRE_OUTER);
        ctx.drawCircle(this.points.next(hazard.x, hazard.y), rMid, COLOR_FIRE_MID);
        ctx.drawCircle(
          this.points.next(hazard.x + flicker * 4, hazard.y - 3),
          Math.max(5, hazard.radius * 0.28),
          COLOR_FIRE_CORE,
        );
      } else {
        // Pulsing red Gatling Gull missile crosshair
        const progress =
          Number.isFinite(hazard.durationSec) && hazard.durationSec > 0
            ? clampUnit(hazard.timerSec / hazard.durationSec)
            : 0;
        const pulse = 1 + Math.sin(sim.runTimeSec * 22 + hazard.id) * 0.06;
        const r = hazard.radius * pulse;
        ctx.drawCircle(this.points.next(hazard.x, hazard.y), r, COLOR_MISSILE_FILL);
        this.drawRing(ctx, hazard.x, hazard.y, r, HAZARD_COS, HAZARD_SIN, COLOR_MISSILE_RING, 2.5);

        const innerR = Math.max(4, hazard.radius * (1 - progress * 0.85));
        this.drawRing(
          ctx,
          hazard.x,
          hazard.y,
          innerR,
          HAZARD_COS,
          HAZARD_SIN,
          COLOR_MISSILE_INNER,
          1.8,
        );

        // 4 crosshair arms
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
      const bx = table.x - barW / 2;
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
      ctx.drawCircle(
        this.points.next(p.x - p.rollDirX * 14, p.y + 8 - p.rollDirY * 14),
        7.5,
        COLOR_DODGE_TRAIL_0,
      );
      ctx.drawCircle(
        this.points.next(p.x - p.rollDirX * 26, p.y + 10 - p.rollDirY * 26),
        5.5,
        COLOR_DODGE_TRAIL_1,
      );
      ctx.drawCircle(
        this.points.next(p.x - p.rollDirX * 38, p.y + 11 - p.rollDirY * 38),
        3.8,
        COLOR_DODGE_TRAIL_2,
      );
      if (p.rollElapsedSec <= ROLL_IFRAME_SEC) {
        this.drawRing(ctx, p.x, p.y - 4, 21, AURA_COS, AURA_SIN, COLOR_DODGE_IFRAME_RING, 2.2);
      }
    }

    if (p.rageSec > 0) {
      const r = 24 + Math.sin(sim.runTimeSec * 16) * 2.5;
      this.drawRing(ctx, p.x, p.y, r, AURA_COS, AURA_SIN, COLOR_RAGE_AURA, 2.5);
    }
  }

  private drawEnemyStatusFX(ctx: ExcaliburGraphicsContext, sim: GungeonSimulation): void {
    for (const enemy of sim.enemies) {
      if (!enemy.alive) {
        continue;
      }
      if (enemy.enraged) {
        const r = enemy.radius + 10 + Math.sin(sim.runTimeSec * 14) * 3;
        this.drawRing(ctx, enemy.x, enemy.y, r, AURA_COS, AURA_SIN, COLOR_BOSS_ENRAGE_RING, 3);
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

  private drawMuzzleFlash(ctx: ExcaliburGraphicsContext): void {
    if (this.muzzleFlashSec <= 0) {
      return;
    }
    const ratio = this.muzzleFlashSec / MUZZLE_FLASH_DURATION_SEC;
    ctx.drawCircle(
      this.points.next(this.muzzleFlashX, this.muzzleFlashY),
      10 * ratio + 4,
      COLOR_MUZZLE_OUTER,
    );
    ctx.drawCircle(
      this.points.next(this.muzzleFlashX, this.muzzleFlashY),
      5.5 * ratio + 2,
      COLOR_MUZZLE_CORE,
    );
  }

  private drawExplosionRings(ctx: ExcaliburGraphicsContext): void {
    for (const ring of this.explosionRings) {
      if (!ring.active) {
        continue;
      }
      const t = clampUnit(ring.ageSec / EXPLOSION_RING_DURATION_SEC, 1);
      const radius = ring.maxRadius * (0.25 + t * 0.85);
      const stepIdx = Math.max(
        0,
        Math.min(FADE_PALETTE_STEPS, Math.round((1 - t) * FADE_PALETTE_STEPS)),
      );
      const color = EXPLOSION_RING_COLORS[stepIdx];
      if (!color) {
        continue;
      }
      this.drawRing(
        ctx,
        ring.x,
        ring.y,
        radius,
        HAZARD_COS,
        HAZARD_SIN,
        color,
        4.5 * (1 - t * 0.5),
      );
    }
  }

  private drawBlankWaves(ctx: ExcaliburGraphicsContext, sim: GungeonSimulation): void {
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
      const outerColor = BLANK_OUTER_COLORS[stepIdx];
      const innerColor = BLANK_INNER_COLORS[stepIdx];
      if (!outerColor || !innerColor) {
        continue;
      }
      this.drawRing(ctx, wave.x, wave.y, wave.radius, BLANK_COS, BLANK_SIN, outerColor, 7);
      if (wave.radius > 10) {
        this.drawRing(ctx, wave.x, wave.y, wave.radius - 5, BLANK_COS, BLANK_SIN, innerColor, 2.5);
      }
    }
  }

  private drawReloadBar(ctx: ExcaliburGraphicsContext, sim: GungeonSimulation): void {
    const p = sim.player;
    if (!p.isReloading || sim.phase !== "playing") {
      return;
    }
    const ratio =
      Number.isFinite(p.reloadDurationSec) && p.reloadDurationSec > 0
        ? clampUnit(p.reloadElapsedSec / p.reloadDurationSec, 1)
        : 1;
    const barW = 42;
    const barH = 6;
    const bx = p.x - barW / 2;
    const by = p.y - 34;

    ctx.drawRectangle(this.points.next(bx - 1, by - 1), barW + 2, barH + 2, COLOR_RELOAD_BORDER);
    ctx.drawRectangle(this.points.next(bx, by), barW, barH, COLOR_RELOAD_BG);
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
      2,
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

    // Subtle dotted sightline when aiming with gamepad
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

    // Iconic Gungeon 4-tick crosshair with dark contrast backing
    const gap = p.isReloading ? 8.5 : 5.5;
    const tick = 6.5;
    const tickColor = p.isReloading ? COLOR_RETICLE_RELOAD : COLOR_RETICLE_NORMAL;

    // Shadow ticks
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

    // Bright foreground ticks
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

  private drawRing(
    ctx: ExcaliburGraphicsContext,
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
        this.points.next(cx + c0 * radius, cy + s0 * radius),
        this.points.next(cx + c1 * radius, cy + s1 * radius),
        color,
        lineWidth,
      );
    }
  }
}
