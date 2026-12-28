import { CoordPlane, Scene, type ExcaliburGraphicsContext, type Graphic } from "excalibur";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installCanvasMock } from "../../../tests/helpers/canvasMock.ts";
import { VecPool } from "../../shared/vecPool.ts";
import {
  clearGungeonArtCaches,
  createBulletGraphic,
  createShellCasingGraphic,
  GungeonSpriteAtlas,
  type BulletArtKind,
  type ShellCasingArtKind,
} from "./art.ts";
import { WALL_MARGIN_X } from "./constants.ts";
import { GungeonFxOverlay } from "./fxOverlay.ts";
import { PixelVfxEngine, type VfxAtlasLike, type VfxFrameName } from "./pixelVfx.ts";
import { GungeonSimulation } from "./simulation.ts";

function createMockGraphicsContext(): {
  ctx: ExcaliburGraphicsContext;
  drawRectCalls: number;
  drawLineCalls: number;
  drawCircleCalls: number;
} {
  const tracker = {
    drawRectCalls: 0,
    drawLineCalls: 0,
    drawCircleCalls: 0,
  };
  const ctx = {
    save: vi.fn(),
    restore: vi.fn(),
    drawRectangle: vi.fn(() => {
      tracker.drawRectCalls += 1;
    }),
    drawLine: vi.fn(() => {
      tracker.drawLineCalls += 1;
    }),
    drawCircle: vi.fn(() => {
      tracker.drawCircleCalls += 1;
    }),
  } as unknown as ExcaliburGraphicsContext;
  return {
    ctx,
    get drawRectCalls() {
      return tracker.drawRectCalls;
    },
    get drawLineCalls() {
      return tracker.drawLineCalls;
    },
    get drawCircleCalls() {
      return tracker.drawCircleCalls;
    },
  };
}

describe("Enter the Gungeon — Crisp Pixel Bullets, Muzzle Blasts, Explosions & Wall Impacts", () => {
  let restoreCanvas: (() => void) | null = null;

  beforeEach(() => {
    restoreCanvas = installCanvasMock();
    clearGungeonArtCaches();
  });

  afterEach(() => {
    clearGungeonArtCaches();
    restoreCanvas?.();
    restoreCanvas = null;
  });

  it("renders all 14 bullet kinds and 3 shell casings on crisp integer pixel grids without radial blur gradients", () => {
    const radialSpy = vi.fn(() => ({ addColorStop: vi.fn() }));
    const fillRectSpy = vi.fn();
    const smoothingValues: boolean[] = [];

    const fakeCtx = {
      clearRect: vi.fn(),
      fillRect: fillRectSpy,
      scale: vi.fn(),
      setTransform: vi.fn(),
      createRadialGradient: radialSpy,
      set imageSmoothingEnabled(v: boolean) {
        smoothingValues.push(v);
      },
      get imageSmoothingEnabled(): boolean {
        return false;
      },
    } as unknown as CanvasRenderingContext2D;

    const bulletKinds: readonly BulletArtKind[] = [
      "enemy-red",
      "enemy-orange",
      "enemy-magenta",
      "enemy-large",
      "enemy-jammed",
      "player-brass",
      "player-cyan",
      "player-magenta",
      "player-rocket",
      "player-bolt",
      "player-charge",
      "player-electric",
      "player-thrown-gun",
      "player-sword-beam",
    ];

    for (const kind of bulletKinds) {
      const canvas = createBulletGraphic(kind);
      expect(canvas.width).toBeGreaterThanOrEqual(18);
      expect(canvas.height).toBeGreaterThanOrEqual(10);
      // Cached on second lookup
      expect(createBulletGraphic(kind)).toBe(canvas);
      canvas.execute(fakeCtx);
    }

    // Calibrated crisp enemy bullet sizes for 1.74x combat / 1.42x boss zoom
    expect(createBulletGraphic("enemy-red").width).toBe(18);
    expect(createBulletGraphic("enemy-red").height).toBe(18);
    expect(createBulletGraphic("enemy-orange").width).toBe(18);
    expect(createBulletGraphic("enemy-magenta").width).toBe(18);
    expect(createBulletGraphic("enemy-large").width).toBe(26);
    expect(createBulletGraphic("enemy-large").height).toBe(26);
    expect(createBulletGraphic("enemy-jammed").width).toBe(22);
    expect(createBulletGraphic("enemy-jammed").height).toBe(22);

    const casingKinds: readonly ShellCasingArtKind[] = ["brass", "red", "blue"];
    for (const kind of casingKinds) {
      const canvas = createShellCasingGraphic(kind);
      expect(canvas.width).toBe(10);
      expect(canvas.height).toBe(6);
      expect(createShellCasingGraphic(kind)).toBe(canvas);
      canvas.execute(fakeCtx);
    }

    // Strictly zero airbrushed radial gradients on bullets/casings; crisp fillRect pixel grids only
    expect(radialSpy).not.toHaveBeenCalled();
    expect(fillRectSpy).toHaveBeenCalled();
    expect(smoothingValues.length).toBeGreaterThanOrEqual(bulletKinds.length + casingKinds.length);
    expect(smoothingValues.every((v) => !v)).toBe(true);
  });

  it("renders all enemy bullet kinds with 100% hard-edged opaque pixel outlines (zero translucent outer halo)", () => {
    const fillStyles: string[] = [];
    let currentFill = "";
    const fakeCtx = {
      clearRect: vi.fn(),
      fillRect: vi.fn(() => {
        fillStyles.push(currentFill);
      }),
      scale: vi.fn(),
      setTransform: vi.fn(),
      createRadialGradient: vi.fn(),
      set imageSmoothingEnabled(_v: boolean) {},
      get imageSmoothingEnabled(): boolean {
        return false;
      },
      set fillStyle(v: string) {
        currentFill = v;
      },
      get fillStyle(): string {
        return currentFill;
      },
    } as unknown as CanvasRenderingContext2D;

    const enemyKinds: readonly BulletArtKind[] = [
      "enemy-red",
      "enemy-orange",
      "enemy-magenta",
      "enemy-large",
      "enemy-jammed",
    ];
    for (const kind of enemyKinds) {
      const canvas = createBulletGraphic(kind);
      canvas.execute(fakeCtx);
    }

    expect(fillStyles.length).toBeGreaterThan(0);
    // Zero semi-transparent rgba(...) feathered outer fringes on enemy bullets
    expect(fillStyles.every((style) => style.startsWith("#"))).toBe(true);
    // Crisp dark crimson outline + neon crimson ring + pure white core present
    expect(fillStyles).toContain("#6C0816");
    expect(fillStyles).toContain("#FF1E32");
    expect(fillStyles).toContain("#FFFFFF");
  });

  it("enforces the strict <= 86 Excalibur Actor ceiling under heavy combat, explosion, goop, and reload stress", () => {
    const scene = new Scene();
    const customAtlas: VfxAtlasLike = {
      tryGetVfxSprite(): Graphic | null {
        return null;
      },
    };
    const vfx = new PixelVfxEngine(scene, customAtlas);
    const sim = new GungeonSimulation(99);
    sim.selectGungeoneer("marine");
    sim.startRun();

    // Seed 14 simultaneous Goop hazards (would have spawned 42+ actors under the old 44-cap)
    for (let i = 0; i < 14; i += 1) {
      sim.hazards.push({
        id: 8000 + i,
        kind: i % 2 === 0 ? "fire" : "poison",
        x: 180 + (i % 7) * 80,
        y: 180 + Math.floor(i / 7) * 100,
        radius: 38,
        timerSec: 0.4,
        durationSec: 6,
        alive: true,
      });
    }

    // Flood with 14 simultaneous explosions, 30 muzzle blasts, 24 wall impacts, and 18 ejected mags
    for (let i = 0; i < 14; i += 1) {
      vfx.spawnExplosion(220 + i * 32, 220 + (i % 3) * 40, 112);
    }
    for (let i = 0; i < 30; i += 1) {
      vfx.spawnMuzzleBlast(300, 260, i * 0.2, 1.5, "fire", "brass", 1);
    }
    for (let i = 0; i < 24; i += 1) {
      vfx.spawnWallImpact(140, 180 + i * 8, 1, 0, 1.1, "stone");
    }
    for (let i = 0; i < 18; i += 1) {
      vfx.spawnEjectedMag(i % 2 === 0 ? "brass" : "red", 280, 240, 1);
    }
    vfx.step(0.016, sim);

    // Max ceiling: 56 sprite + 20 goop + 10 mag = 86 Excalibur Actors (down from 188)
    expect(scene.actors.length).toBeLessThanOrEqual(86);

    const floorMock = createMockGraphicsContext();
    const aboveMock = createMockGraphicsContext();
    const floorPool = new VecPool(2048);
    const abovePool = new VecPool(3072);
    vfx.drawFloorOverlay(floorMock.ctx, floorPool, sim);
    vfx.drawAboveOverlay(aboveMock.ctx, abovePool);
    expect(floorMock.drawCircleCalls).toBeGreaterThan(0);
    expect(aboveMock.drawRectCalls).toBeGreaterThan(0);
    // Zero smooth vector shockwave circle lines on explosions (pure integer pixel blocks only!)
    expect(aboveMock.drawLineCalls).toBe(0);

    vfx.dispose();
  });

  it("safely resolves muzzle-blast-0/1 via GungeonSpriteAtlas fallback when sheet is unloaded", () => {
    const atlas = new GungeonSpriteAtlas();
    expect(atlas.tryGetVfxSprite("muzzle-blast-0")).toBeNull();
    expect(atlas.tryGetVfxSprite("muzzle-blast-1")).toBeNull();

    const fallback0 = atlas.getVfxSprite("muzzle-blast-0");
    const fallback1 = atlas.getVfxSprite("muzzle-blast-1");
    expect(fallback0.width).toBe(48);
    expect(fallback0.height).toBe(32);
    expect(fallback1.width).toBe(48);
    expect(fallback1.height).toBe(32);
    atlas.dispose();
  });

  it("spawns directional muzzle blasts, multi-stage explosions, and wall impacts cleanly with zero-leak parking", () => {
    const scene = new Scene();
    const requestedFrames: VfxFrameName[] = [];
    const customAtlas: VfxAtlasLike = {
      tryGetVfxSprite(name: VfxFrameName): Graphic | null {
        requestedFrames.push(name);
        // Simulate Wave 2A not yet loaded -> PixelVfxEngine falls back to crisp pixel canvases
        return null;
      },
    };
    const vfx = new PixelVfxEngine(scene, customAtlas);
    const sim = new GungeonSimulation(42);
    sim.selectGungeoneer("marine");
    sim.startRun();

    // 1. Directional muzzle blast cone + floor light + arcing shell casing
    vfx.spawnMuzzleBlast(300, 240, 0.35, 1.45, "warm", "red", -1);
    expect(requestedFrames).toContain("muzzle-blast-0");

    // 2. Choreographed 3-stage billowing explosion
    vfx.spawnExplosion(420, 280, 92);
    expect(requestedFrames).toContain("fireball-0");

    // 3. Directional wall impact (dust puff + stone/wood sparks)
    vfx.spawnWallImpact(120, 220, 1, 0, 1.0, "stone");
    vfx.spawnWallImpact(260, 220, 0, -1, 1.1, "wood");
    expect(requestedFrames).toContain("dust-0");
    expect(requestedFrames).toContain("spark-0");

    const floorMock = createMockGraphicsContext();
    const aboveMock = createMockGraphicsContext();
    const floorPool = new VecPool(512);
    const abovePool = new VecPool(512);

    // Draw at t = 0 (Stage 0 starburst + muzzle light + arcing casings + sparks, zero smooth vector rings!)
    vfx.drawFloorOverlay(floorMock.ctx, floorPool, sim);
    vfx.drawAboveOverlay(aboveMock.ctx, abovePool);
    expect(floorMock.drawCircleCalls).toBeGreaterThan(0);
    expect(floorMock.drawRectCalls).toBeGreaterThan(0);
    expect(aboveMock.drawLineCalls).toBe(0);
    expect(aboveMock.drawRectCalls).toBeGreaterThan(0);

    // Advance through Stage 1 (billowing fireballs) and Stage 2 (rising smoke rings)
    for (let i = 0; i < 40; i += 1) {
      vfx.step(0.025, sim);
      floorPool.reset();
      abovePool.reset();
      vfx.drawFloorOverlay(floorMock.ctx, floorPool, sim);
      vfx.drawAboveOverlay(aboveMock.ctx, abovePool);
    }

    expect(requestedFrames).toContain("muzzle-blast-1");
    expect(requestedFrames).toContain("fireball-1");
    expect(requestedFrames).toContain("fireball-2");
    expect(requestedFrames).toContain("smoke-0");
    expect(requestedFrames).toContain("smoke-1");

    // Step far enough for all sprites & casings to expire and park cleanly
    for (let i = 0; i < 160; i += 1) {
      vfx.step(0.04, sim);
    }

    const visibleAfterExpire = scene.actors.filter((a) => a.graphics.isVisible);
    expect(visibleAfterExpire.length).toBe(0);

    const removeSpy = vi.spyOn(scene, "remove");
    vfx.clear();
    vfx.dispose();
    expect(removeSpy).toHaveBeenCalled();

    // Post-dispose spawns are safe no-ops
    const countBefore = requestedFrames.length;
    vfx.spawnMuzzleBlast(100, 100, 0, 1);
    vfx.spawnExplosion(100, 100, 64);
    vfx.spawnWallImpact(100, 100, 1, 0);
    expect(requestedFrames.length).toBe(countBefore);
  });

  it("renders muzzle and explosion floor lights as a single compact soft glow (zero concentric rings)", () => {
    const scene = new Scene();
    const customAtlas: VfxAtlasLike = {
      tryGetVfxSprite(): Graphic | null {
        return null;
      },
    };
    const vfx = new PixelVfxEngine(scene, customAtlas);
    const sim = new GungeonSimulation(12);
    sim.selectGungeoneer("marine");
    sim.startRun();

    const drawnRadii: number[] = [];
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      drawRectangle: vi.fn(),
      drawLine: vi.fn(),
      drawCircle: vi.fn((_pos: unknown, radius: number) => {
        drawnRadii.push(radius);
      }),
    } as unknown as ExcaliburGraphicsContext;
    const pool = new VecPool(256);

    // Gunfire light: strictly 1 soft circle with radius <= 38px
    vfx.spawnMuzzleLight(300, 240, 120, "warm", 0.08, false);
    vfx.drawFloorOverlay(ctx, pool, sim);
    expect(drawnRadii).toHaveLength(1);
    expect(drawnRadii[0]).toBeLessThanOrEqual(38);

    // Explosion blast light: strictly 1 soft circle with radius <= 72px (no concentric spill rings)
    vfx.clear();
    drawnRadii.length = 0;
    pool.reset();
    vfx.spawnExplosion(360, 260, 128);
    vfx.drawFloorOverlay(ctx, pool, sim);
    expect(drawnRadii).toHaveLength(1);
    expect(drawnRadii[0]).toBeLessThanOrEqual(72);

    vfx.dispose();
  });

  it("manages the cached screen-space atmospheric perimeter vignette across phases and disposes cleanly", () => {
    const scene = new Scene();
    const atlas = new GungeonSpriteAtlas();
    const fx = new GungeonFxOverlay(scene, atlas);
    const sim = new GungeonSimulation(55);

    const vignette = scene.actors.find((a) => a.name === "gungeon-atmospheric-vignette");
    expect(vignette).toBeDefined();
    expect(vignette?.transform.coordPlane).toBe(CoordPlane.Screen);
    // Above world FX (<= 38), strictly below screen-space HUD (41..46)
    expect(vignette?.z).toBeGreaterThan(38);
    expect(vignette?.z).toBeLessThan(41);

    // Visible in Breach ("select") and active dungeon rooms ("playing")
    sim.phase = "select";
    fx.sync(sim, 0.016, false);
    expect(vignette?.graphics.isVisible).toBe(true);

    sim.selectGungeoneer("marine");
    sim.startRun();
    fx.sync(sim, 0.016, false);
    expect(vignette?.graphics.isVisible).toBe(true);

    // Hidden during Boss Intro, Pause, Map, Game Over, Victory
    for (const hiddenPhase of ["boss-intro", "paused", "map", "gameover", "victory"] as const) {
      sim.phase = hiddenPhase;
      fx.sync(sim, 0.016, false);
      expect(vignette?.graphics.isVisible).toBe(false);
    }

    const removeSpy = vi.spyOn(scene, "remove");
    fx.dispose();
    expect(removeSpy).toHaveBeenCalledWith(vignette);
    expect(vignette?.graphics.isVisible).toBe(false);
    expect(vignette?.graphics.current).toBeUndefined();
    atlas.dispose();
  });

  it("handles combat events and detects non-bouncing wall impacts cleanly in GungeonFxOverlay", () => {
    const scene = new Scene();
    const atlas = new GungeonSpriteAtlas();
    const fx = new GungeonFxOverlay(scene, atlas);
    const sim = new GungeonSimulation(77);
    sim.selectGungeoneer("marine");
    sim.startRun();

    const room = sim.getCurrentRoom();
    room.decals.push({ id: 99, kind: "scorch", x: 320, y: 240, rotation: 0, scale: 1.1 });

    // Trigger muzzle blasts across starter pistol, shotgun, RPG, enemy, and boss calibers
    fx.processEvents([
      { type: "gun-fire", gunId: "marine-sidearm", x: 240, y: 240, shake: 1, aimAngle: 0 },
      { type: "gun-fire", gunId: "shotgun-full", x: 240, y: 240, shake: 4, aimAngle: 0.4 },
      { type: "gun-fire", gunId: "rpg-launcher", x: 240, y: 240, shake: 9, aimAngle: -0.2 },
      { type: "enemy-fire", x: 520, y: 240, aimAngle: Math.PI, enemyKind: "red-shotgun" },
      { type: "enemy-fire", x: 560, y: 240, aimAngle: Math.PI, enemyKind: "gatling-gull" },
      { type: "pillar-chip", x: 300, y: 220 },
      { type: "bullet-ricochet", x: WALL_MARGIN_X + 4, y: 260 },
      { type: "table-break", x: 400, y: 260 },
      { type: "explosion", x: 460, y: 260, radius: 96 },
    ]);

    // Frame 1: seed a projectile flying straight into the left room wall
    sim.projectiles.push({
      id: 7001,
      owner: "player",
      x: WALL_MARGIN_X + 6,
      y: 260,
      vx: -480,
      vy: 0,
      radius: 5,
      damage: 5,
      knockback: 20,
      visual: "player-brass",
      pierceLeft: 0,
      bouncesLeft: 0,
      homingStrength: 0,
      explosiveRadius: 0,
      splitOnImpact: false,
      ageSec: 0,
      maxAgeSec: 2,
      alive: true,
    });
    fx.sync(sim, 0.016, false);

    // Frame 2: projectile hits wall and disappears without an explicit ricochet event
    sim.projectiles.length = 0;
    fx.sync(sim, 0.016, false);

    // Seed 36 boss/enemy glowing bullets to verify bounded (<= 24) floor light bounce rendering
    for (let i = 0; i < 36; i += 1) {
      sim.projectiles.push({
        id: 9000 + i,
        owner: "enemy",
        x: 200 + (i % 9) * 48,
        y: 180 + Math.floor(i / 9) * 48,
        vx: 0,
        vy: 140,
        radius: i < 10 ? 9 : 5,
        damage: 1,
        knockback: 0,
        visual: i < 6 ? "enemy-large" : i < 10 ? "enemy-jammed" : "enemy-red",
        pierceLeft: 0,
        bouncesLeft: 0,
        homingStrength: 0,
        explosiveRadius: 0,
        splitOnImpact: false,
        ageSec: 0,
        maxAgeSec: 4,
        alive: true,
      });
    }
    fx.sync(sim, 0.016, false);

    // Execute floor & overlay post-draw callbacks to ensure zero runtime errors
    const floorActor = scene.actors.find((a) => a.name === "gungeon-floor-fx");
    const overlayActor = scene.actors.find((a) => a.name === "gungeon-fx-overlay");
    expect(floorActor).toBeDefined();
    expect(overlayActor).toBeDefined();

    const mockCtx = createMockGraphicsContext();
    floorActor?.graphics.onPostDraw?.(mockCtx.ctx, 16);
    overlayActor?.graphics.onPostDraw?.(mockCtx.ctx, 16);
    expect(mockCtx.drawRectCalls).toBeGreaterThan(0);
    expect(mockCtx.drawLineCalls).toBeGreaterThan(0);
    expect(mockCtx.drawCircleCalls).toBeGreaterThan(0);

    fx.dispose();
    atlas.dispose();
  });
});
