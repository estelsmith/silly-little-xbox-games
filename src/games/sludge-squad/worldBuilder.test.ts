import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Ray } from "@babylonjs/core/Culling/ray";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import type { Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ToxicModelCatalog } from "./modelCatalog.ts";
import { SludgeSquadSimulation } from "./simulation.ts";
import type { OperationId, WorldLayout } from "./types.ts";
import { ToxicWorldRenderer } from "./worldBuilder.ts";
import { createWorldLayoutForOperation, sampleTerrainHeightAnalytical } from "./worldData.ts";

describe("ToxicWorldRenderer across operations", () => {
  let engine: NullEngine;
  let scene: Scene;
  let catalog: ToxicModelCatalog;
  let sim: SludgeSquadSimulation;
  let world: ToxicWorldRenderer;

  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    new FreeCamera("cam", new Vector3(0, 4, -78), scene).computeWorldMatrix();
    sim = new SludgeSquadSimulation("operator");
    catalog = new ToxicModelCatalog(scene, {
      loader: () => Promise.reject(new Error("no models")),
    });
    world = new ToxicWorldRenderer(scene, sim.world, catalog);
  });

  afterEach(() => {
    world.dispose();
    catalog.dispose();
    engine.dispose();
  });

  const mesh = (name: string): Mesh => {
    const found = scene.getMeshByName(name);
    if (!(found instanceof Mesh)) throw new Error(`no mesh ${name}`);
    return found;
  };

  const deploy = (operationId: OperationId): void => {
    sim.mode = "playing";
    sim.operationId = operationId;
    sim.world = createWorldLayoutForOperation(operationId);
    world.sync(sim);
  };

  it("lets no slab of dry road show through the sludge where the road is flooded", () => {
    const road = mesh("static-valley-roads");
    const sludge = mesh("static-mud-sludge");
    const heightOf = (surface: Mesh, x: number, z: number): number | null =>
      new Ray(new Vector3(x, 30, z), new Vector3(0, -1, 0), 60).intersectsMesh(surface).pickedPoint
        ?.y ?? null;
    const flooded = sim.world.mudZones.filter((zone) => zone.floodsRoad);
    expect(flooded.length).toBeGreaterThan(0);
    let checked = 0;
    for (const zone of flooded) {
      for (let x = -5.8; x <= 5.8; x += 0.29) {
        for (let dz = -0.6; dz <= 0.6; dz += 0.05) {
          const z = zone.z + dz * zone.radiusZ;
          if (Math.hypot((x - zone.x) / zone.radiusX, dz) > 0.6) continue;
          const roadY = heightOf(road, x, z);
          const sludgeY = heightOf(sludge, x, z);
          if (roadY === null || sludgeY === null) continue;
          checked += 1;
          expect(sludgeY - roadY).toBeGreaterThan(0);
        }
      }
    }
    expect(checked).toBeGreaterThan(500);
  });

  it("draws the sunset beams only in the Outpost and each operation's beams only there", () => {
    const camera = scene.activeCamera as FreeCamera;
    const shown = (name: string): boolean => mesh(name).isEnabled() && mesh(name).isVisible;

    sim.mode = "hub";
    world.sync(sim);
    expect(shown("hub-sunset-light-cones")).toBe(true);
    expect(shown("op1-storm-light-shafts")).toBe(false);

    camera.position.set(0, 2, -40);
    camera.computeWorldMatrix();
    deploy("sludge-valley");
    expect(shown("hub-sunset-light-cones")).toBe(false);
    expect(shown("op1-storm-light-shafts")).toBe(true);
    expect(shown("op3-sunrise-god-rays")).toBe(false);

    deploy("slob-blitz");
    expect(shown("op1-storm-light-shafts")).toBe(false);
    expect(shown("op3-sunrise-god-rays")).toBe(true);
  });

  it("moves the cattails to the new operation's bogs", () => {
    const reeds = mesh("toxic-marsh-reed-proto");
    for (const operationId of ["red-tide", "slob-blitz", "sludge-valley"] as const) {
      deploy(operationId);
      const { mudZones, biomeId } = sim.world;
      const matrices = reeds.thinInstanceGetWorldMatrices();
      expect(matrices.length).toBeGreaterThan(20);
      for (const matrix of matrices) {
        const { x, z } = matrix.getTranslation();
        const inBog = mudZones.some(
          (zone) => Math.hypot((x - zone.x) / zone.radiusX, (z - zone.z) / zone.radiusZ) < 1.13,
        );
        expect(inBog).toBe(true);
        expect(sampleTerrainHeightAnalytical(x, z, biomeId)).toBeLessThan(0);
      }
    }
  });

  it("turns mist cards to the camera, clears them near it, and keeps them above each ground", () => {
    const camera = scene.activeCamera as FreeCamera;
    const cards = mesh("toxic-ground-mist-proto").instances;
    expect(cards.length).toBeGreaterThan(20);
    const first = cards[0];
    if (!first) throw new Error("no mist");

    for (const operationId of ["red-tide", "slob-blitz", "sludge-valley"] as const) {
      camera.position.set(first.position.x + 4, 2.4, first.position.z);
      camera.computeWorldMatrix();
      deploy(operationId);
      for (const card of cards) {
        const { x, y, z } = card.position;
        const alpha = (card.instancedBuffers["color"] as Color4).a;
        const dx = camera.position.x - x;
        const dz = camera.position.z - z;
        const distance = Math.hypot(dx, dz);
        expect(alpha).toBe(distance <= 7 ? 0 : distance >= 19 ? 1 : alpha);
        // Its face, not its edge, points at the camera
        const facing = (Math.sin(card.rotation.y) * dx + Math.cos(card.rotation.y) * dz) / distance;
        expect(Math.abs(facing)).toBeCloseTo(1, 5);
        expect(y).toBeGreaterThan(sampleTerrainHeightAnalytical(x, z, sim.world.biomeId));
      }
      expect((first.instancedBuffers["color"] as Color4).a).toBeLessThan(0.05);
    }
  });

  it("draws no raised earth where people walk, because gameplay stands on the bare terrain", () => {
    const relief = scene.meshes.filter((m) => /berm|mud-ruts/.test(m.name));
    expect(relief.map((m) => m.name)).toContain("op1-wall-base-berms");
    for (const operationId of ["sludge-valley", "red-tide", "slob-blitz"] as const) {
      deploy(operationId);
      const { biomeId } = sim.world;
      for (const m of relief) {
        if (!m.isEnabled()) continue;
        const positions = m.getVerticesData(VertexBuffer.PositionKind) ?? [];
        for (let i = 0; i < positions.length; i += 3) {
          const x = positions[i] ?? 0;
          const z = positions[i + 2] ?? 0;
          const outsideOutpostWalls = z < -46 && Math.abs(x) > 21;
          const insideGateWall = Math.abs(z - 10.8) < 0.9;
          if (outsideOutpostWalls || insideGateWall) continue;
          const rise = (positions[i + 1] ?? 0) - sampleTerrainHeightAnalytical(x, z, biomeId);
          expect(rise, `${m.name} at ${String(x)}, ${String(z)}`).toBeLessThan(0.35);
        }
      }
    }
  });

  it("keeps the undergrowth beside the highway below the player's eyes", () => {
    const ferns = mesh("op2-pnw-fern-proto");
    const heights = (ferns.getVerticesData(VertexBuffer.PositionKind) ?? []).filter(
      (_, i) => i % 3 === 1,
    );
    const height = Math.max(...heights);
    const matrices = ferns.thinInstanceGetWorldMatrices();
    expect(matrices.length).toBeGreaterThan(100);
    for (const matrix of matrices) {
      const [, up = 0] = matrix.getRow(1)?.asArray() ?? [];
      expect(height * up).toBeLessThan(1.35);
    }
  });

  it("keeps cliff boulders, which people walk through, off arenas, defences, nests and loot", () => {
    const builder = world as unknown as {
      buildCliffBoulderMatrices(layout: WorldLayout): { readonly matrices: Float32Array | null };
    };
    for (const operationId of ["sludge-valley", "red-tide", "slob-blitz"] as const) {
      const layout = createWorldLayoutForOperation(operationId);
      const matrices = builder.buildCliffBoulderMatrices(layout).matrices ?? [];
      expect(matrices.length / 16).toBeGreaterThan(15);
      const spots = [
        layout.extractionCenter,
        ...layout.fortificationSlots,
        ...layout.nestSpawns,
        ...layout.crateSpawns,
      ];
      for (let i = 0; i < matrices.length; i += 16) {
        const x = matrices[i + 12] ?? 0;
        const z = matrices[i + 14] ?? 0;
        // The model is 5.5 m wide at scale 1
        const drawnRadius = 2.7 * Math.hypot(matrices[i] ?? 0, matrices[i + 2] ?? 0);
        for (const spot of spots) {
          const clear = "radius" in spot ? spot.radius : 0;
          expect(Math.hypot(spot.x - x, spot.z - z)).toBeGreaterThan(drawnRadius + clear);
        }
        // The road out of the Outpost
        if (z > -48 && z < -36) expect(Math.abs(x) - drawnRadius).toBeGreaterThan(14);
      }
    }
  });

  it("reuses each operation's terrain on a deploy instead of computing it again", () => {
    const ground = mesh("toxic-valley-ground");
    deploy("red-tide");
    const church = ground.getVerticesData(VertexBuffer.PositionKind);
    deploy("slob-blitz");
    const motel = ground.getVerticesData(VertexBuffer.PositionKind);
    expect(motel).not.toEqual(church);

    deploy("red-tide");
    expect(ground.getVerticesData(VertexBuffer.PositionKind)).toBe(church);
  });

  it("keeps wrecks in the far view when the cataclysm starts, whose haze does not hide them", () => {
    const camera = scene.activeCamera as FreeCamera;
    const wreck = createWorldLayoutForOperation("slob-blitz").wreckedCars[0];
    if (!wreck) throw new Error("no wreck");
    // The rigs are built once, for the first operation, and then moved
    const rigId = sim.world.wreckedCars[0]?.id ?? "";
    const root = scene.getMeshByName(`fb-wreck-chassis-${rigId}`)?.parent;
    const lookFrom = (distance: number): boolean | undefined => {
      camera.position.set(wreck.x, 2.4, wreck.z - distance);
      camera.computeWorldMatrix();
      world.sync(sim);
      return root?.isEnabled();
    };
    deploy("slob-blitz");
    expect(lookFrom(75)).toBe(true);
    sim.cataclysmStormActive = true;
    expect(lookFrom(75)).toBe(true);
    expect(lookFrom(120)).toBe(false);
  });

  it("resumes shadow updates after a pause at the rate they had before it", () => {
    // Real shadow maps need a GPU, so stand in for one with the rate the renderer sets up
    const shadowMap = { refreshRate: 3 };
    Reflect.set(world, "shadowGenerator", { getShadowMap: () => shadowMap, dispose: () => null });

    world.setShadowsPaused(true);
    expect(shadowMap.refreshRate).toBe(0);
    world.setShadowsPaused(false);
    expect(shadowMap.refreshRate).toBe(3);
    Reflect.set(world, "shadowGenerator", null);
  });
});
