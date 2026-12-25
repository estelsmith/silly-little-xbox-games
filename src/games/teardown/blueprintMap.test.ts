import { describe, expect, it, vi } from "vitest";
import {
  BLUEPRINT_MAP_SIZE,
  BlueprintMapRenderer,
  classifyBlueprintCell,
  renderBlueprintMap,
  worldToMapPoint,
} from "./blueprintMap.ts";
import { WORLD_SIZE_X, WORLD_SIZE_Z } from "./constants.ts";
import { TeardownSimulation } from "./simulation.ts";
import { VoxelMaterial } from "./types.ts";

function createMockCanvasContext(): {
  ctx: CanvasRenderingContext2D;
  calls: Record<string, number>;
  texts: string[];
} {
  const calls: Record<string, number> = {
    fillRect: 0,
    strokeRect: 0,
    fillText: 0,
    arc: 0,
    stroke: 0,
    fill: 0,
    beginPath: 0,
    moveTo: 0,
    lineTo: 0,
  };
  const texts: string[] = [];
  const bump = (name: string): void => {
    calls[name] = (calls[name] ?? 0) + 1;
  };
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    setLineDash: vi.fn(),
    closePath: vi.fn(),
    beginPath: vi.fn(() => {
      bump("beginPath");
    }),
    moveTo: vi.fn(() => {
      bump("moveTo");
    }),
    lineTo: vi.fn(() => {
      bump("lineTo");
    }),
    arc: vi.fn(() => {
      bump("arc");
    }),
    fill: vi.fn(() => {
      bump("fill");
    }),
    stroke: vi.fn(() => {
      bump("stroke");
    }),
    fillRect: vi.fn(() => {
      bump("fillRect");
    }),
    strokeRect: vi.fn(() => {
      bump("strokeRect");
    }),
    fillText: vi.fn((text: string) => {
      bump("fillText");
      texts.push(text);
    }),
  } as unknown as CanvasRenderingContext2D;
  return { ctx, calls, texts };
}

describe("blueprintMap", () => {
  it("projects world coordinates cleanly into padded blueprint canvas space", () => {
    const origin = worldToMapPoint(0, 0, BLUEPRINT_MAP_SIZE);
    const center = worldToMapPoint(WORLD_SIZE_X / 2, WORLD_SIZE_Z / 2, BLUEPRINT_MAP_SIZE);
    const far = worldToMapPoint(WORLD_SIZE_X, WORLD_SIZE_Z, BLUEPRINT_MAP_SIZE);

    expect(origin.x).toBeGreaterThan(0);
    expect(origin.y).toBeGreaterThan(0);
    expect(center.x).toBeCloseTo(BLUEPRINT_MAP_SIZE / 2, 4);
    expect(center.y).toBeCloseTo(BLUEPRINT_MAP_SIZE / 2, 4);
    expect(far.x).toBeLessThan(BLUEPRINT_MAP_SIZE);
    expect(far.y).toBeLessThan(BLUEPRINT_MAP_SIZE);

    // Clamps out-of-bounds world coordinates safely
    const clampedNeg = worldToMapPoint(-20, -10, BLUEPRINT_MAP_SIZE);
    expect(clampedNeg).toEqual(origin);
    const clampedPos = worldToMapPoint(999, 999, BLUEPRINT_MAP_SIZE);
    expect(clampedPos).toEqual(far);
  });

  it("classifies intact walls, glass, steel, water, foliage, and live carved breaches", () => {
    const sim = new TeardownSimulation("lee-chemicals", false);

    // Intact south brick wall of Main Warehouse (gx 11, gz 30)
    expect(classifyBlueprintCell(sim.world, 11, 30, sim.buildingFootprints)).toBe("wall");

    // Blast a hole directly through that wall section
    sim.world.setVoxel(11, 1, 30, VoxelMaterial.Air, 0);
    sim.world.setVoxel(11, 2, 30, VoxelMaterial.Air, 0);
    expect(classifyBlueprintCell(sim.world, 11, 30, sim.buildingFootprints)).toBe("breach");

    // Designed open south doorway (gx 22, gz 30) reads as open breach/doorway
    expect(classifyBlueprintCell(sim.world, 22, 30, sim.buildingFootprints)).toBe("breach");

    // Yard stripe and asphalt
    expect(classifyBlueprintCell(sim.world, 36, 38, sim.buildingFootprints)).toBe("stripe");
    expect(classifyBlueprintCell(sim.world, 34, 50, sim.buildingFootprints)).toBe("asphalt");

    // West Point Marina: steel vault bars & canal water
    sim.loadMission("west-point-marina", { startPlaying: true });
    expect(classifyBlueprintCell(sim.world, 46, 19, sim.buildingFootprints)).toBe("steel");
    expect(classifyBlueprintCell(sim.world, 35, 20, sim.buildingFootprints)).toBe("water");

    // Villa Gordon: panoramic glass, foliage hedges, and 2nd-floor upper wall
    sim.loadMission("villa-gordon", { startPlaying: true });
    expect(classifyBlueprintCell(sim.world, 20, 32, sim.buildingFootprints)).toBe("glass");
    expect(classifyBlueprintCell(sim.world, 7, 20, sim.buildingFootprints)).toBe("foliage");
    // 2nd floor wall at gz 29 (gy 7..10) over open ground interior
    expect(classifyBlueprintCell(sim.world, 22, 29, sim.buildingFootprints)).toBe("upper-wall");
  });

  it("renders full blueprint layers including planks, spray trail, targets, vehicles, and 2F tags", () => {
    const sim = new TeardownSimulation("villa-gordon", false);
    sim.placePlankDirect({ x: 16, y: 3.7, z: 28 }, { x: 18, y: 5.2, z: 25 });
    sim.addSprayMarkDirect({ x: 24, y: 0.8, z: 36 }, { x: 0, y: 1, z: 0 }, 0, true);
    sim.collectTarget(0);
    sim.enterVehicle("vg-dump-truck");

    const { ctx, calls, texts } = createMockCanvasContext();
    renderBlueprintMap(ctx, sim, BLUEPRINT_MAP_SIZE);

    expect(calls["fillRect"]).toBeGreaterThan(200);
    expect(calls["stroke"]).toBeGreaterThan(20);
    expect(calls["arc"]).toBeGreaterThan(5);
    expect(texts).toContain("VILLA GORDON");
    expect(texts).toContain("VAN");
    expect(texts).toContain("2F");
    expect(texts).toContain("N ▲");
  });

  it("caches renders in BlueprintMapRenderer and redraws on demolition or invalidate()", () => {
    const sim = new TeardownSimulation("lee-chemicals", false);
    const { ctx } = createMockCanvasContext();

    let currentCtx: CanvasRenderingContext2D | null = ctx;
    const fakeCanvas = {
      width: 0,
      height: 0,
      dataset: {} as Record<string, string>,
      getContext: vi.fn(() => currentCtx),
    };
    const fakeDoc = {
      createElement: vi.fn(() => fakeCanvas),
    } as unknown as Document;

    const renderer = new BlueprintMapRenderer(fakeDoc, 520);
    expect(fakeCanvas.width).toBe(520);
    expect(fakeCanvas.height).toBe(520);
    expect(fakeCanvas.dataset["mapCanvas"]).toBe("true");

    // Initial render draws
    expect(renderer.render(sim)).toBe(true);
    // Identical state skips redraw
    expect(renderer.render(sim)).toBe(false);

    // Explosion changes demolished count -> redraws
    sim.detonateAt({ x: 12, y: 1.5, z: 22.5 }, 2.2, 5);
    expect(renderer.render(sim)).toBe(true);
    expect(renderer.render(sim)).toBe(false);

    // Vehicle rotation and moved propane tank invalidate render signature -> redraws
    const veh = sim.vehicles[0];
    if (veh) {
      veh.yaw += 0.5;
      expect(renderer.render(sim)).toBe(true);
      expect(renderer.render(sim)).toBe(false);
    }
    const tank = sim.propaneTanks.find((p) => !p.exploded);
    if (tank) {
      tank.x += 2.0;
      expect(renderer.render(sim)).toBe(true);
      expect(renderer.render(sim)).toBe(false);
    }

    // Explicit invalidate forces next redraw
    renderer.invalidate();
    expect(renderer.render(sim)).toBe(true);

    // Gracefully returns false when 2D context is unavailable (headless stub)
    currentCtx = null;
    renderer.invalidate();
    expect(renderer.render(sim)).toBe(false);

    // dispose() releases canvas backing buffer dimensions
    renderer.dispose();
    expect(fakeCanvas.width).toBe(0);
    expect(fakeCanvas.height).toBe(0);
  });
});
