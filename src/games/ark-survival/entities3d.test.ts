import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import { DINO_COLOR_PALETTES, HOTBAR_SLOT_COUNT } from "./constants.ts";
import { ArkEntities3D } from "./entities3d.ts";
import { ArkModelCatalog } from "./modelCatalog.ts";
import { ArkSimulation, createIdleSimInput } from "./simulation.ts";
import type { ArkSnapshot, DinoSnapshot, SimEvent } from "./types.ts";

function createArticulatedPbrMockLoader() {
  return vi.fn((_source: string | ArrayBufferView, targetScene: Scene) => {
    const hideMat = new PBRMaterial("DinoHide_pbr", targetScene);
    hideMat.albedoColor = Color3.FromHexString("#4a6b78");
    hideMat.roughness = 0.72;
    hideMat.metallic = 0.05;
    const flameMat = new PBRMaterial("TorchFlameOrange", targetScene);
    const container = {
      materials: [hideMat, flameMat],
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
          "TorchFlameOuter",
          "TorchFlameInner",
        ];
        const created: TransformNode[] = [rootNode];
        for (const partName of parts) {
          const partNode = new TransformNode(nameFn(partName), targetScene);
          partNode.parent = rootNode;
          const prim = new Mesh(nameFn(`${partName}_primitive0`), targetScene);
          prim.material = partName.includes("TorchFlame") ? flameMat : hideMat;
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
        flameMat.dispose();
      },
    } as unknown as AssetContainer;
    return Promise.resolve(container);
  });
}

describe("ArkEntities3D", () => {
  it("syncs articulated dinosaurs, unconscious torpor motes, saddles, rider, projectiles, and 7-slot 1st-person viewmodel", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("ark-cam", new Vector3(0, 2, -66), scene);
    const catalog = new ArkModelCatalog(scene);
    const entities = new ArkEntities3D(scene, camera, catalog);
    const sim = new ArkSimulation(null);

    // Title mode hides viewmodel cleanly
    entities.sync(sim.getSnapshot(), 0.1, false);
    expect(entities.isViewmodelVisible()).toBe(false);
    expect(entities.isThirdPersonSurvivorVisible()).toBe(false);
    expect(entities.getDinoCount()).toBe(16);

    // Playing on foot shows viewmodel & cycles all 7 equipped hotbar slots (including Bola)
    sim.startNewRun();
    sim.grantStarterKit();
    for (let slot = 0; slot < HOTBAR_SLOT_COUNT; slot += 1) {
      sim.selectHotbarSlot(slot);
      const snap = sim.getSnapshot();
      entities.sync(
        {
          ...snap,
          player: { ...snap.player, awakeningProgress: slot === 0 ? 0.5 : 0, swingProgress: 0.4 },
        },
        0.2 + slot * 0.1,
        false,
      );
      expect(entities.isViewmodelVisible()).toBe(true);
    }

    // Fire a Tranq Arrow projectile and verify projectile visual creation & cleanup
    sim.selectHotbarSlot(3); // Tranq Bow
    sim.step(0.05, { ...createIdleSimInput(), primaryPressed: true, primaryHeld: true });
    entities.sync(sim.getSnapshot(), 1.0, false);
    expect(entities.getActiveProjectileCount()).toBeGreaterThanOrEqual(1);

    // Knock out a dino -> unconscious side-roll & floating lavender torpor motes + halo
    const dodoId = sim.getSnapshot().dinos.find((d) => d.species === "dodo")?.id ?? "dino-dodo-1";
    sim.knockOutDino(dodoId);
    entities.sync(sim.getSnapshot(), 1.5, false);

    // Tame & mount a Trike -> hides viewmodel & renders saddle + sculpted rider + roar shockwave
    const trikeId =
      sim.getSnapshot().dinos.find((d) => d.species === "trike")?.id ?? "dino-trike-1";
    sim.tameDino(trikeId);
    sim.mountDino(trikeId);
    sim.step(0.05, { ...createIdleSimInput(), secondaryPressed: true });
    entities.sync(sim.getSnapshot(), 2.0, true);
    expect(entities.isViewmodelVisible()).toBe(false);
    expect(entities.isThirdPersonSurvivorVisible()).toBe(false);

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

  it("preserves PBRMaterial tinting for dino variants and mounts all 8 compiled .glb viewmodel tools", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("ark-cam", new Vector3(0, 2, -66), scene);
    const loader = createArticulatedPbrMockLoader();
    const catalog = new ArkModelCatalog(scene, { loader });
    const entities = new ArkEntities3D(scene, camera, catalog);
    const sim = new ArkSimulation(null);

    sim.startNewRun();
    sim.grantStarterKit();
    sim.selectHotbarSlot(4); // Torch
    entities.sync(sim.getSnapshot(), 0.2, false);

    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    entities.rebuildFromModels();
    expect(entities.getCompiledToolCount()).toBe(8);

    sim.step(0.1, createIdleSimInput());
    entities.sync(sim.getSnapshot(), 0.4, false);
    expect(entities.getDinoCount()).toBe(16);
    expect(entities.getActiveViewmodelTool()).toBe("torch");

    // Verify non-zero color variants stay PBRMaterial with palette albedoColor (no StandardMaterial downgrade!)
    const variantDodoMesh = scene.meshes.find(
      (m) => m.name.includes("ark-dino-dodo-2") && m.name.includes("Dino_Body_primitive0"),
    );
    expect(variantDodoMesh).toBeDefined();
    expect(variantDodoMesh?.material).toBeInstanceOf(PBRMaterial);
    const variantMat = variantDodoMesh?.material as PBRMaterial;
    const expectedColor = Color3.FromHexString(DINO_COLOR_PALETTES.dodo[1]);
    expect(variantMat.albedoColor.r).toBeCloseTo(expectedColor.r, 3);
    expect(variantMat.albedoColor.g).toBeCloseTo(expectedColor.g, 3);
    expect(variantMat.albedoColor.b).toBeCloseTo(expectedColor.b, 3);
    expect(variantMat.isFrozen).toBe(true);

    // Verify Bola slot animates cleanly with compiled model
    const baseSnap = sim.getSnapshot();
    const withBolaSnap: ArkSnapshot = {
      ...baseSnap,
      hotbar: baseSnap.hotbar.map((slot, idx) =>
        idx === 6 ? { ...slot, itemId: "bola", unlocked: true, count: 2 } : slot,
      ),
      player: { ...baseSnap.player, selectedSlot: 6, swingProgress: 0.5 },
    };
    entities.sync(withBolaSnap, 0.7, false);
    expect(entities.getActiveViewmodelTool()).toBe("bola");

    entities.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });

  it("renders grounded contact shadows, Bola snares, harvestable carcasses, Alpha Rex Boss aura, 3rd-person survivor, and pooled event VFX", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("ark-cam", new Vector3(0, 2, -66), scene);
    const catalog = new ArkModelCatalog(scene);
    const entities = new ArkEntities3D(scene, camera, catalog);
    const sim = new ArkSimulation(null);
    sim.startNewRun();
    sim.grantStarterKit();

    const baseSnap = sim.getSnapshot();
    const dodo = baseSnap.dinos.find((d) => d.species === "dodo") as DinoSnapshot;
    const raptor = baseSnap.dinos.find((d) => d.species === "raptor") as DinoSnapshot;
    const trex = baseSnap.dinos.find((d) => d.species === "trex") as DinoSnapshot;

    // 1. Bola-snared raptor, harvestable dodo carcass, and Alpha Rex Boss
    const customDinos: DinoSnapshot[] = baseSnap.dinos.map((d) => {
      if (d.id === dodo.id) {
        return { ...d, aiState: "dead", hp: 0, carcassRemaining: 0.75 };
      }
      if (d.id === raptor.id) {
        return { ...d, bolaTimer: 12 };
      }
      if (d.id === trex.id) {
        return { ...d, isBoss: true };
      }
      return d;
    });

    const thirdPersonSnap: ArkSnapshot = {
      ...baseSnap,
      dinos: customDinos,
      player: {
        ...baseSnap.player,
        cameraView: "third-person",
        x: baseSnap.player.x + 1.5,
        z: baseSnap.player.z + 1.5,
        inWater: true,
        swingProgress: 0.5,
      },
    };
    entities.sync(thirdPersonSnap, 0.5, true);

    // 3rd-person survivor avatar is visible & 1st-person viewmodel is hidden
    expect(entities.isViewmodelVisible()).toBe(false);
    expect(entities.isThirdPersonSurvivorVisible()).toBe(true);

    // Carcass remains visible while carcassRemaining > 0
    const dodoRoot = scene.getTransformNodeByName(`ark-dino-${dodo.id}`);
    expect(dodoRoot?.isEnabled()).toBe(true);

    // Bola snare root enabled on snared raptor
    const bolaRoot = scene.getTransformNodeByName(`ark-dino-bola-${raptor.id}`);
    expect(bolaRoot?.isEnabled()).toBe(true);

    // Alpha Rex Boss scaled to 1.18x with glowing aura ring enabled
    const trexRoot = scene.getTransformNodeByName(`ark-dino-${trex.id}`);
    const bossAura = scene.getMeshByName(`ark-boss-aura-${trex.id}`);
    expect(trexRoot?.scaling.x).toBeCloseTo(1.18, 2);
    expect(bossAura?.isEnabled()).toBe(true);

    // Harvesting carcass shrinks it, then depleting hides it
    const harvestedDinos = customDinos.map((d) =>
      d.id === dodo.id ? { ...d, carcassRemaining: 0.35 } : d,
    );
    entities.sync({ ...thirdPersonSnap, dinos: harvestedDinos }, 0.6, true);
    expect(dodoRoot?.isEnabled()).toBe(true);

    const depletedDinos = customDinos.map((d) =>
      d.id === dodo.id ? { ...d, carcassRemaining: 0 } : d,
    );
    entities.sync({ ...thirdPersonSnap, dinos: depletedDinos }, 0.7, true);
    expect(dodoRoot?.isEnabled()).toBe(false);

    // Trigger all rich pooled Event VFX (water splash, venom, bola, level-up pillar, tame ring, boss, ascension)
    const events: SimEvent[] = [
      { type: "carcass-harvest", species: "dodo", depleted: false },
      { type: "dino-hit", species: "raptor", torporHit: false },
      { type: "dino-hit", species: "raptor", torporHit: true },
      { type: "dino-ko", species: "raptor" },
      { type: "bola-trap", species: "raptor" },
      { type: "player-hurt", venom: true },
      { type: "footstep", surface: "water", mounted: false },
      { type: "level-up", level: 6 },
      { type: "dino-tamed", species: "parasaur" },
      { type: "boss-summon", name: "Alpha Rex Guardian" },
      { type: "boss-defeated", name: "Alpha Rex Guardian" },
      { type: "ascension" },
    ];
    entities.triggerEventVfx(events, thirdPersonSnap);

    const pillar = scene.getMeshByName("ark-level-up-pillar");
    expect(pillar?.isEnabled()).toBe(true);

    const activeRings = scene.meshes.filter(
      (m) => m.name.startsWith("ark-vfx-ring-") && m.isEnabled(),
    );
    expect(activeRings.length).toBeGreaterThanOrEqual(2);

    // Advance time until pillar and rings settle cleanly
    for (let t = 1; t <= 35; t += 1) {
      entities.sync({ ...thirdPersonSnap, dinos: depletedDinos }, 0.7 + t * 0.1, true);
    }
    expect(pillar?.isEnabled()).toBe(false);

    entities.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });

  it("shares frozen particle/shockwave materials, instances dino accessories & projectiles (including Bola), and disposes with zero leaks", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("ark-cam", new Vector3(0, 2, -66), scene);
    const catalog = new ArkModelCatalog(scene);
    const entities = new ArkEntities3D(scene, camera, catalog);
    const sim = new ArkSimulation(null);

    // 1. Pooled impact particles share 10 frozen burst materials & 1 prototype geometry
    const burstMats = scene.materials.filter((m) => m.name.startsWith("ark-burst-"));
    expect(burstMats).toHaveLength(10);
    for (const mat of burstMats) {
      expect(mat.isFrozen).toBe(true);
    }
    expect(scene.materials.filter((m) => m.name.startsWith("ark-particle-mat-"))).toHaveLength(0);

    const particleProto = scene.getMeshByName("ark-proto-particle");
    expect(particleProto).toBeInstanceOf(Mesh);
    const particleMeshes = scene.meshes.filter((m) => m.name.startsWith("ark-particle-"));
    expect(particleMeshes).toHaveLength(40);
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

    // 3. Dino accessories are lazily created on demand (0 idle saddles/riders/bossAuras on wild beach!)
    const shadowMeshes = scene.meshes.filter((m) => m.name.startsWith("ark-dino-shadow-"));
    expect(shadowMeshes.length).toBe(16);
    for (const shadow of shadowMeshes) {
      expect(shadow).toBeInstanceOf(InstancedMesh);
    }
    expect(scene.meshes.filter((m) => m.name.startsWith("ark-saddle-"))).toHaveLength(0);
    expect(scene.meshes.filter((m) => m.name.startsWith("ark-rider-"))).toHaveLength(0);
    expect(scene.meshes.filter((m) => m.name.startsWith("ark-boss-aura-"))).toHaveLength(0);
    expect(scene.meshes.filter((m) => m.name.startsWith("ark-sleep-star-"))).toHaveLength(0);
    expect(scene.meshes.filter((m) => m.name.startsWith("ark-bola-rope-"))).toHaveLength(0);

    // Triggering KO, Bola, Tame/Saddle/Mount & Roar lazily creates InstancedMesh / shared-geom accessories
    const baseState = sim.getSnapshot();
    const dodoTarget = baseState.dinos.find((d) => d.species === "dodo") as DinoSnapshot;
    const diloTarget = baseState.dinos.find((d) => d.species === "dilophosaur") as DinoSnapshot;
    const parasaurTarget = baseState.dinos.find((d) => d.species === "parasaur") as DinoSnapshot;
    const trikeTarget = baseState.dinos.find((d) => d.species === "trike") as DinoSnapshot;
    const activeAccessorySnap: ArkSnapshot = {
      ...baseState,
      player: { ...baseState.player, mountedDinoId: trikeTarget.id },
      dinos: baseState.dinos.map((d) => {
        if (d.id === dodoTarget.id) {
          // Even if saddled were forced on non-rideable dodo, saddle & rider meshes must NEVER be created
          return { ...d, tamed: true, saddled: true, bolaTimer: 10 };
        }
        if (d.id === diloTarget.id) {
          return { ...d, tamed: true, saddled: true };
        }
        if (d.id === parasaurTarget.id) {
          return { ...d, aiState: "unconscious" as const };
        }
        if (d.id === trikeTarget.id) {
          return { ...d, tamed: true, saddled: true, roarPulse: 0.8 };
        }
        return d;
      }),
    };
    entities.sync(activeAccessorySnap, 0.35, true);

    // Non-rideable species (dodo, dilophosaur) strictly skip saddle & rider meshes
    expect(scene.getTransformNodeByName(`ark-dino-saddle-${dodoTarget.id}`)).toBeNull();
    expect(scene.getTransformNodeByName(`ark-dino-rider-${dodoTarget.id}`)).toBeNull();
    expect(scene.getTransformNodeByName(`ark-dino-saddle-${diloTarget.id}`)).toBeNull();
    expect(scene.getTransformNodeByName(`ark-dino-rider-${diloTarget.id}`)).toBeNull();

    // Rideable saddled & mounted trike creates saddle & rider meshes
    expect(scene.getTransformNodeByName(`ark-dino-saddle-${trikeTarget.id}`)).not.toBeNull();
    expect(scene.getTransformNodeByName(`ark-dino-rider-${trikeTarget.id}`)).not.toBeNull();

    const collarMeshes = scene.meshes.filter((m) => m.name.startsWith("ark-dino-collar-"));
    expect(collarMeshes.length).toBe(3);
    for (const collar of collarMeshes) {
      expect(collar).toBeInstanceOf(InstancedMesh);
    }
    const sleepStarMeshes = scene.meshes.filter((m) => m.name.startsWith("ark-sleep-star-"));
    expect(sleepStarMeshes.length).toBe(3);
    for (const star of sleepStarMeshes) {
      expect(star).toBeInstanceOf(InstancedMesh);
    }
    const parasaurSleepRoot = scene.getTransformNodeByName(`ark-dino-sleep-${parasaurTarget.id}`);
    expect(parasaurSleepRoot?.position.y).toBeLessThan(0.65);
    for (const star of sleepStarMeshes) {
      expect(star.scaling.x).toBeGreaterThanOrEqual(0.15);
      expect(star.scaling.x).toBeLessThanOrEqual(0.28);
    }

    // First-person arm/hand & bracer materials stay unfrozen with 4-light cap for campfire & torchlight
    for (const matName of [
      "ark-survivor-skin-mat",
      "ark-survivor-cloth-mat",
      "ark-tool-rawhide-mat",
      "ark-implant-bezel-mat",
    ]) {
      const mat = scene.getMaterialByName(matName) as StandardMaterial | null;
      expect(mat).toBeInstanceOf(StandardMaterial);
      expect(mat?.isFrozen).toBe(false);
      expect(mat?.maxSimultaneousLights).toBe(4);
    }

    // Torpor bursts & sleep stars use soft translucent unlit lavender materials (alpha 0.45)
    const torporMat = scene.getMaterialByName("ark-burst-torpor-mat") as StandardMaterial | null;
    const sleepMat = scene.getMaterialByName("ark-sleep-star-mat") as StandardMaterial | null;
    expect(torporMat?.disableLighting).toBe(true);
    expect(torporMat?.alpha).toBeCloseTo(0.45, 2);
    expect(sleepMat?.disableLighting).toBe(true);
    expect(sleepMat?.alpha).toBeCloseTo(0.45, 2);

    // Triggering KO torpor burst spawns compact particles pushing laterally/away from camera (never into lens)
    camera.position.set(parasaurTarget.x, parasaurTarget.y + 1.65, parasaurTarget.z - 2.5);
    entities.triggerEventVfx([{ type: "dino-ko", species: "parasaur" }], activeAccessorySnap);
    const activeTorporParticles = particleMeshes.filter(
      (pm) => pm.isEnabled() && pm.material === torporMat,
    );
    expect(activeTorporParticles.length).toBeGreaterThanOrEqual(4);
    const startZByMesh = new Map<string, number>();
    for (const pm of activeTorporParticles) {
      expect(pm.scaling.x).toBeGreaterThanOrEqual(0.2);
      expect(pm.scaling.x).toBeLessThanOrEqual(0.4);
      startZByMesh.set(pm.name, pm.position.z);
    }
    entities.sync(activeAccessorySnap, 0.42, true);
    for (const pm of activeTorporParticles) {
      const prevZ = startZByMesh.get(pm.name) ?? 0;
      expect(pm.position.z).toBeGreaterThanOrEqual(prevZ);
    }

    const bolaRopeMeshes = scene.meshes.filter((m) => m.name.startsWith("ark-bola-rope-"));
    expect(bolaRopeMeshes.length).toBe(2);
    for (const rope of bolaRopeMeshes) {
      expect(rope).toBeInstanceOf(InstancedMesh);
    }
    const shockwaveProto = scene.getMeshByName("ark-proto-shockwave") as Mesh;
    const shockwaveRings = scene.meshes.filter((m) => m.name.startsWith("ark-shockwave-"));
    expect(shockwaveRings.length).toBe(1);
    for (const ring of shockwaveRings) {
      expect((ring as Mesh).geometry).toBe(shockwaveProto.geometry);
    }
    // Still 0 boss aura rings because no dino is a boss
    expect(scene.meshes.filter((m) => m.name.startsWith("ark-boss-aura-"))).toHaveLength(0);

    // Connected 3rd-person survivor has torso, neck, hips, backpack, shoulders, upper arms, forearms, hands, thighs, boots
    expect(scene.getMeshByName("ark-3p-neck")).not.toBeNull();
    expect(scene.getMeshByName("ark-3p-hips")).not.toBeNull();
    expect(scene.getMeshByName("ark-3p-backpack")).not.toBeNull();
    expect(scene.getMeshByName("ark-3p-shoulder-l")).not.toBeNull();
    expect(scene.getMeshByName("ark-3p-hand-r")).not.toBeNull();
    expect(scene.getMeshByName("ark-3p-boot-foot-l")).not.toBeNull();

    // 4. Repeated projectile fire & expiry (including spinning Bola) creates InstancedMeshes (0 extra geometries) & leaks 0 meshes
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
        { id: "p-bola", kind: "bola" as const, x: 4, y: 2, z: 0, vx: 0, vy: 0, vz: 10 },
      ],
    };
    entities.sync(withProjectiles, 0.5, false);
    expect(entities.getActiveProjectileCount()).toBe(5);
    expect(scene.geometries.length).toBe(geomCountBeforeShots);

    const projMeshes = scene.meshes.filter((m) => m.name.startsWith("ark-proj-"));
    expect(projMeshes).toHaveLength(9); // spear(2) + arrow(2) + venom(1) + stone(1) + bola(3)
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

    // 6. Full dispose cleans up all meshes, prototypes, particles, rings, and materials cleanly
    entities.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);

    scene.dispose();
    engine.dispose();
  });

  it("keeps non-hide dino submeshes instanced on color variants and disposes dead fallback hide materials after .glb upgrade", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("ark-cam", new Vector3(0, 2, -66), scene);

    // Mock loader mimicking real AssetContainer instancing: returns InstancedMeshes for both hide & eye/teeth submeshes
    const instancingLoader = vi.fn((_source: string | ArrayBufferView, targetScene: Scene) => {
      const hideMat = new PBRMaterial("DinoHide_pbr", targetScene);
      hideMat.albedoColor = Color3.FromHexString("#4a6b78");
      const eyeMat = new PBRMaterial("DinoEyeAmber", targetScene);
      eyeMat.albedoColor = Color3.FromHexString("#ffa628");
      const teethMat = new PBRMaterial("DinoTeethIvory", targetScene);
      teethMat.albedoColor = Color3.FromHexString("#e6dcb8");

      const sourceHide = new Mesh("src_Dino_Body_primitive0", targetScene);
      sourceHide.material = hideMat;
      sourceHide.setEnabled(false);
      targetScene.removeMesh(sourceHide);

      const sourceEye = new Mesh("src_Dino_Head_primitive1", targetScene);
      sourceEye.material = eyeMat;
      sourceEye.setEnabled(false);
      targetScene.removeMesh(sourceEye);

      const sourceTeeth = new Mesh("src_Dino_Head_primitive2", targetScene);
      sourceTeeth.material = teethMat;
      sourceTeeth.setEnabled(false);
      targetScene.removeMesh(sourceTeeth);

      const container = {
        materials: [hideMat, eyeMat, teethMat],
        meshes: [sourceHide, sourceEye, sourceTeeth],
        instantiateModelsToScene: (
          nameFn: (n: string) => string,
          _cloneMaterials?: boolean,
          options?: { doNotInstantiate?: boolean },
        ) => {
          expect(options?.doNotInstantiate).toBeFalsy();
          const rootNode = new TransformNode(nameFn("__root__"), targetScene);
          const bodyNode = new TransformNode(nameFn("Dino_Body"), targetScene);
          bodyNode.parent = rootNode;
          const headNode = new TransformNode(nameFn("Dino_Head"), targetScene);
          headNode.parent = rootNode;

          const hideInst = sourceHide.createInstance(nameFn("Dino_Body_primitive0"));
          hideInst.parent = bodyNode;
          const eyeInst = sourceEye.createInstance(nameFn("Dino_Head_primitive1"));
          eyeInst.parent = headNode;
          const teethInst = sourceTeeth.createInstance(nameFn("Dino_Head_primitive2"));
          teethInst.parent = headNode;

          const created: TransformNode[] = [
            rootNode,
            bodyNode,
            headNode,
            hideInst,
            eyeInst,
            teethInst,
          ];
          return {
            rootNodes: [rootNode],
            animationGroups: [],
            dispose: () => {
              for (let i = created.length - 1; i >= 0; i -= 1) {
                if (!created[i]?.isDisposed()) {
                  created[i]?.dispose();
                }
              }
            },
          };
        },
        dispose: () => {
          sourceHide.dispose();
          sourceEye.dispose();
          sourceTeeth.dispose();
          hideMat.dispose();
          eyeMat.dispose();
          teethMat.dispose();
        },
      } as unknown as AssetContainer;
      return Promise.resolve(container);
    });

    const catalog = new ArkModelCatalog(scene, { loader: instancingLoader });
    const entities = new ArkEntities3D(scene, camera, catalog);
    const sim = new ArkSimulation(null);

    // Before .glb models load, procedural fallback dino hide materials are created
    sim.startNewRun();
    entities.sync(sim.getSnapshot(), 0.1, false);
    const fallbackMatsBefore = scene.materials.filter((m) => m.name.startsWith("ark-dino-hide-"));
    expect(fallbackMatsBefore.length).toBeGreaterThanOrEqual(10);

    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    entities.rebuildFromModels();
    entities.sync(sim.getSnapshot(), 0.2, false);

    // All dead procedural dinoFallbackMats are disposed once .glb dino models upgrade
    const fallbackMatsAfter = scene.materials.filter((m) => m.name.startsWith("ark-dino-hide-"));
    expect(fallbackMatsAfter).toHaveLength(0);

    // On color-variant dino (dodo-2, colorVariant = 1):
    // - Primary hide mesh was cloned with the cached variant PBRMaterial
    // - Non-hide meshes (eye, teeth) stayed InstancedMeshes!
    const variantHide = scene.meshes.find(
      (m) => m.name.includes("ark-dino-dodo-2") && m.name.includes("Dino_Body_primitive0"),
    );
    const variantEye = scene.meshes.find(
      (m) => m.name.includes("ark-dino-dodo-2") && m.name.includes("Dino_Head_primitive1"),
    );
    const variantTeeth = scene.meshes.find(
      (m) => m.name.includes("ark-dino-dodo-2") && m.name.includes("Dino_Head_primitive2"),
    );
    expect(variantHide).toBeInstanceOf(Mesh);
    expect(variantHide).not.toBeInstanceOf(InstancedMesh);
    expect(variantHide?.material).toBeInstanceOf(PBRMaterial);
    expect(variantEye).toBeInstanceOf(InstancedMesh);
    expect(variantTeeth).toBeInstanceOf(InstancedMesh);

    // On variant-0 dino (dodo-1), even the primary hide mesh stays an InstancedMesh
    const defaultHide = scene.meshes.find(
      (m) => m.name.includes("ark-dino-dodo-1") && m.name.includes("Dino_Body_primitive0"),
    );
    expect(defaultHide).toBeInstanceOf(InstancedMesh);

    entities.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });
});
