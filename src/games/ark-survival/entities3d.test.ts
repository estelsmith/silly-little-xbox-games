import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import { ArkEntities3D } from "./entities3d.ts";
import { ArkModelCatalog } from "./modelCatalog.ts";
import { ArkSimulation, createIdleSimInput } from "./simulation.ts";

function createArticulatedMockLoader() {
  return vi.fn((_source: string | ArrayBufferView, targetScene: Scene) => {
    const hideMat = new StandardMaterial("DodoFeathers_std", targetScene);
    const container = {
      materials: [hideMat],
      meshes: [],
      instantiateModelsToScene: (nameFn: (n: string) => string) => {
        const rootNode = new TransformNode(nameFn("__root__"), targetScene);
        const parts = [
          "Dino_Body",
          "Dino_Head",
          "Dino_Tail",
          "Dino_LegL",
          "Dino_LegR",
          "Dino_FrontLegL",
          "Dino_FrontLegR",
        ];
        const created: TransformNode[] = [rootNode];
        for (const partName of parts) {
          const partNode = new TransformNode(nameFn(partName), targetScene);
          partNode.parent = rootNode;
          const prim = new Mesh(nameFn(`${partName}_primitive0`), targetScene);
          prim.material = hideMat;
          prim.parent = partNode;
          created.push(partNode, prim);
        }
        return {
          rootNodes: [rootNode],
          animationGroups: [],
          dispose: () => {
            for (let i = created.length - 1; i >= 0; i -= 1) {
              created[i]?.dispose();
            }
          },
        };
      },
      dispose: () => {
        hideMat.dispose();
      },
    } as unknown as AssetContainer;
    return Promise.resolve(container);
  });
}

describe("ArkEntities3D", () => {
  it("syncs articulated dinosaurs, unconscious sleep stars, saddles, rider, projectiles, and 1st-person viewmodel", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("ark-cam", new Vector3(0, 2, -66), scene);
    const catalog = new ArkModelCatalog(scene);
    const entities = new ArkEntities3D(scene, camera, catalog);
    const sim = new ArkSimulation(null);

    // Title mode hides viewmodel cleanly
    entities.sync(sim.getSnapshot(), 0.1, false);
    expect(entities.isViewmodelVisible()).toBe(false);
    expect(entities.getDinoCount()).toBe(16);

    // Playing on foot shows viewmodel & cycles all equipped hotbar tools
    sim.startNewRun();
    sim.grantStarterKit();
    for (let slot = 0; slot < 6; slot += 1) {
      sim.selectHotbarSlot(slot);
      entities.sync(sim.getSnapshot(), 0.2 + slot * 0.1, false);
      expect(entities.isViewmodelVisible()).toBe(true);
    }

    // Fire a Tranq Arrow projectile and verify projectile visual creation & cleanup
    sim.selectHotbarSlot(3); // Tranq Bow
    sim.step(0.05, { ...createIdleSimInput(), primaryPressed: true, primaryHeld: true });
    entities.sync(sim.getSnapshot(), 1.0, false);
    expect(entities.getActiveProjectileCount()).toBeGreaterThanOrEqual(1);

    // Knock out a dino -> unconscious side-roll & orbiting sleep stars
    const dodoId = sim.getSnapshot().dinos.find((d) => d.species === "dodo")?.id ?? "dino-dodo-1";
    sim.knockOutDino(dodoId);
    entities.sync(sim.getSnapshot(), 1.5, false);

    // Tame & mount a Trike -> hides viewmodel & renders saddle + rider + roar shockwave
    const trikeId =
      sim.getSnapshot().dinos.find((d) => d.species === "trike")?.id ?? "dino-trike-1";
    sim.tameDino(trikeId);
    sim.mountDino(trikeId);
    sim.step(0.05, { ...createIdleSimInput(), secondaryPressed: true });
    entities.sync(sim.getSnapshot(), 2.0, true);
    expect(entities.isViewmodelVisible()).toBe(false);

    // worldRevision reset flushes dynamic rigs cleanly
    sim.resetRun();
    entities.sync(sim.getSnapshot(), 2.5, false);
    expect(entities.getDinoCount()).toBe(16);
    expect(entities.getActiveProjectileCount()).toBe(0);

    // Idempotent dispose
    entities.dispose();
    entities.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("upgrades dinosaurs and Stone Pick to compiled .glb models with articulated child nodes and color variants", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("ark-cam", new Vector3(0, 2, -66), scene);
    const loader = createArticulatedMockLoader();
    const catalog = new ArkModelCatalog(scene, { loader });
    const entities = new ArkEntities3D(scene, camera, catalog);
    const sim = new ArkSimulation(null);

    sim.startNewRun();
    sim.grantStarterKit();
    sim.selectHotbarSlot(0); // Stone Pick
    entities.sync(sim.getSnapshot(), 0.2, false);

    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    entities.rebuildFromModels();
    sim.step(0.1, createIdleSimInput());
    entities.sync(sim.getSnapshot(), 0.4, false);
    expect(entities.getDinoCount()).toBe(16);
    expect(entities.getActiveViewmodelTool()).toBe("stone-pick");

    entities.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("shares frozen particle/shockwave materials, instances dino accessories & projectiles, and disposes with zero leaks", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("ark-cam", new Vector3(0, 2, -66), scene);
    const catalog = new ArkModelCatalog(scene);
    const entities = new ArkEntities3D(scene, camera, catalog);
    const sim = new ArkSimulation(null);

    // 1. Pooled impact particles share 5 frozen burst materials & 1 prototype geometry
    const burstMats = scene.materials.filter((m) => m.name.startsWith("ark-burst-"));
    expect(burstMats).toHaveLength(5);
    for (const mat of burstMats) {
      expect(mat.isFrozen).toBe(true);
    }
    expect(scene.materials.filter((m) => m.name.startsWith("ark-particle-mat-"))).toHaveLength(0);

    const particleProto = scene.getMeshByName("ark-proto-particle");
    expect(particleProto).toBeInstanceOf(Mesh);
    const particleMeshes = scene.meshes.filter((m) => m.name.startsWith("ark-particle-"));
    expect(particleMeshes).toHaveLength(24);
    for (const pm of particleMeshes) {
      expect(pm).toBeInstanceOf(Mesh);
      expect((pm as Mesh).geometry).toBe((particleProto as Mesh).geometry);
    }

    // 2. Shockwave rings share 6 frozen species materials & 1 prototype torus geometry
    const shockwaveMats = scene.materials.filter((m) => m.name.startsWith("ark-shockwave-mat-"));
    expect(shockwaveMats).toHaveLength(6);
    for (const mat of shockwaveMats) {
      expect(mat.isFrozen).toBe(true);
    }

    sim.startNewRun();
    sim.grantStarterKit();
    entities.sync(sim.getSnapshot(), 0.2, false);

    // 3. Dino accessories (collars, saddles, rider parts, sleep stars) are InstancedMeshes
    const collarMeshes = scene.meshes.filter((m) => m.name.startsWith("ark-dino-collar-"));
    expect(collarMeshes.length).toBe(16);
    for (const collar of collarMeshes) {
      expect(collar).toBeInstanceOf(InstancedMesh);
    }
    const sleepStarMeshes = scene.meshes.filter((m) => m.name.startsWith("ark-sleep-star-"));
    expect(sleepStarMeshes.length).toBe(48);
    for (const star of sleepStarMeshes) {
      expect(star).toBeInstanceOf(InstancedMesh);
    }
    const shockwaveProto = scene.getMeshByName("ark-proto-shockwave") as Mesh;
    const shockwaveRings = scene.meshes.filter((m) => m.name.startsWith("ark-shockwave-"));
    expect(shockwaveRings.length).toBe(16);
    for (const ring of shockwaveRings) {
      expect((ring as Mesh).geometry).toBe(shockwaveProto.geometry);
    }

    // 4. Repeated projectile fire & expiry creates InstancedMeshes (0 extra geometries) & leaks 0 meshes
    const meshCountBeforeShots = scene.meshes.length;
    const geomCountBeforeShots = scene.geometries.length;

    const baseSnap = sim.getSnapshot();
    const withProjectiles = {
      ...baseSnap,
      projectiles: [
        { id: "p-spear", kind: "spear" as const, x: 0, y: 2, z: 0, vx: 0, vy: 0, vz: 10 },
        { id: "p-arrow", kind: "tranq-arrow" as const, x: 1, y: 2, z: 0, vx: 0, vy: 0, vz: 10 },
        { id: "p-venom", kind: "venom" as const, x: 2, y: 2, z: 0, vx: 0, vy: 0, vz: 10 },
        { id: "p-stone", kind: "stone" as const, x: 3, y: 2, z: 0, vx: 0, vy: 0, vz: 10 },
      ],
    };
    entities.sync(withProjectiles, 0.5, false);
    expect(entities.getActiveProjectileCount()).toBe(4);
    expect(scene.geometries.length).toBe(geomCountBeforeShots);

    const projMeshes = scene.meshes.filter((m) => m.name.startsWith("ark-proj-"));
    expect(projMeshes).toHaveLength(6); // spear(2) + arrow(2) + venom(1) + stone(1)
    for (const pm of projMeshes) {
      expect(pm).toBeInstanceOf(InstancedMesh);
    }

    // Expire all projectiles and verify zero leaked meshes or geometries
    entities.sync({ ...baseSnap, projectiles: [] }, 0.8, false);
    expect(entities.getActiveProjectileCount()).toBe(0);
    expect(scene.meshes.length).toBe(meshCountBeforeShots);
    expect(scene.geometries.length).toBe(geomCountBeforeShots);

    // 5. Node impact burst triggers on hitShake spike & clears tracking when idle
    const firstNode = baseSnap.nodes[0];
    expect(firstNode).toBeDefined();
    if (firstNode) {
      const shakenNodes = baseSnap.nodes.map((n, idx) => (idx === 0 ? { ...n, hitShake: 0.9 } : n));
      entities.sync({ ...baseSnap, nodes: shakenNodes }, 0.9, false);
      const activeParticles = particleMeshes.filter((pm) => pm.isEnabled());
      expect(activeParticles.length).toBeGreaterThanOrEqual(4);
      for (const pm of activeParticles) {
        expect(burstMats).toContain(pm.material);
      }

      // Return hitShake to 0 -> particle burst settles and tracking stays clean
      entities.sync(baseSnap, 1.0, false);
    }

    // 6. Full dispose cleans up all meshes, prototypes, particles, and materials cleanly
    entities.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);

    scene.dispose();
    engine.dispose();
  });
});
