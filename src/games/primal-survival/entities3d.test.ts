import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Constants } from "@babylonjs/core/Engines/constants";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import { ALL_DINO_SPECIES, DINO_COLOR_PALETTES, HOTBAR_SLOT_COUNT } from "./constants.ts";
import {
  PrimalEntities3D,
  applyDinoPbrScaleSheen,
  computeDinoAttackSpeedRatio,
  computeDinoVariantTintColor4,
  isDinoHideMesh,
} from "./entities3d.ts";
import { PrimalModelCatalog } from "./modelCatalog.ts";
import { PrimalSimulation, createIdleSimInput } from "./simulation.ts";
import type { PrimalSnapshot, DinoSnapshot, SimEvent } from "./types.ts";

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
          "Dino_Jaw",
          "Dino_Tail",
          "Dino_LegL",
          "Dino_LegR",
          "Dino_FrontLegL",
          "Dino_FrontLegR",
          "Dino_FrillL",
          "Dino_FrillR",
          "Dino_WingL",
          "Dino_WingR",
          "TorchFlameOuter",
          "TorchFlameInner",
          "BowString",
          "BowFletching",
          "BowTranqTip",
          "SlingshotBands",
          "SlingshotStone",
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
        const mockAnimGroup = {
          name: nameFn("MockAnim"),
          speedRatio: 1,
          start: vi.fn(),
          stop: vi.fn(),
          dispose: vi.fn(),
        };
        return {
          rootNodes: [rootNode],
          animationGroups: [mockAnimGroup],
          dispose: () => {
            mockAnimGroup.stop();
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

interface MockClip {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  isPlaying: boolean;
  speedRatio: number;
  enableBlending: boolean;
  blendingSpeed: number;
  readonly start: ReturnType<typeof vi.fn>;
  readonly stop: ReturnType<typeof vi.fn>;
  readonly goToFrame: ReturnType<typeof vi.fn>;
  readonly dispose: ReturnType<typeof vi.fn>;
}

function makeMockClip(name: string): MockClip {
  const clip: MockClip = {
    name,
    from: 0,
    to: 24,
    isPlaying: false,
    speedRatio: 1,
    enableBlending: false,
    blendingSpeed: 0,
    start: vi.fn(() => {
      clip.isPlaying = true;
    }),
    stop: vi.fn(() => {
      clip.isPlaying = false;
    }),
    goToFrame: vi.fn(),
    dispose: vi.fn(),
  };
  return clip;
}

describe("PrimalEntities3D", () => {
  it("syncs articulated dinosaurs, unconscious torpor motes, saddles, rider, projectiles, and 7-slot 1st-person viewmodel", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("primal-cam", new Vector3(0, 2, -66), scene);
    const catalog = new PrimalModelCatalog(scene);
    const entities = new PrimalEntities3D(scene, camera, catalog);
    const sim = new PrimalSimulation(null);

    // Title mode hides viewmodel cleanly
    const initialDinoCount = sim.getSnapshot().dinos.length;
    expect(initialDinoCount).toBeGreaterThanOrEqual(25);
    entities.sync(sim.getSnapshot(), 0.1, false);
    expect(entities.isViewmodelVisible()).toBe(false);
    expect(entities.isThirdPersonSurvivorVisible()).toBe(false);
    expect(entities.getDinoCount()).toBe(initialDinoCount);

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
    expect(entities.getDinoCount()).toBe(sim.getSnapshot().dinos.length);
    expect(entities.getActiveProjectileCount()).toBe(0);

    // Idempotent dispose
    entities.dispose();
    entities.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("preserves unfrozen PBRMaterial tinting for dino variants, resyncs variant lights, and mounts all 14 compiled .glb viewmodel tools", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("primal-cam", new Vector3(0, 2, -66), scene);
    const loader = createArticulatedPbrMockLoader();
    const catalog = new PrimalModelCatalog(scene, { loader });
    const entities = new PrimalEntities3D(scene, camera, catalog);
    const sim = new PrimalSimulation(null);

    sim.startNewRun();
    sim.grantStarterKit();
    sim.selectHotbarSlot(4); // Torch
    entities.sync(sim.getSnapshot(), 0.2, false);

    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    entities.rebuildFromModels();
    expect(entities.getCompiledToolCount()).toBe(14);

    sim.step(0.1, createIdleSimInput());
    entities.sync(sim.getSnapshot(), 0.4, false);
    expect(entities.getDinoCount()).toBe(sim.getSnapshot().dinos.length);
    expect(entities.getActiveViewmodelTool()).toBe("torch");

    // Verify non-zero color variants stay PBRMaterial with palette albedoColor AND stay UNFROZEN (P1 Fix V1!)
    const variantDodoMesh = scene.meshes.find(
      (m) => m.name.includes("primal-dino-dodo-2") && m.name.includes("Dino_Body_primitive0"),
    );
    expect(variantDodoMesh).toBeDefined();
    expect(variantDodoMesh?.material).toBeInstanceOf(PBRMaterial);
    const variantMat = variantDodoMesh?.material as PBRMaterial;
    const expectedColor = Color3.FromHexString(DINO_COLOR_PALETTES.dodo[1]);
    expect(variantMat.albedoColor.r).toBeCloseTo(expectedColor.r, 3);
    expect(variantMat.albedoColor.g).toBeCloseTo(expectedColor.g, 3);
    expect(variantMat.albedoColor.b).toBeCloseTo(expectedColor.b, 3);
    expect(variantMat.isFrozen).toBe(false);
    expect(variantMat.maxSimultaneousLights).toBe(4);

    // resyncVariantLights() updates dynamic point-light binding cleanly without throwing
    const fireLight = new PointLight("mock-fire-light", new Vector3(0, 1, -50), scene);
    entities.resyncVariantLights();
    entities.resyncVariantLights(fireLight);
    fireLight.dispose();

    // Verify Tranq Bow smooth draw pullback shifts compiled BowString/BowFletching/BowTranqTip rearward
    const baseSnap = sim.getSnapshot();
    const bowSnap: PrimalSnapshot = {
      ...baseSnap,
      hotbar: baseSnap.hotbar.map((slot, idx) =>
        idx === 3 ? { ...slot, itemId: "tranq-bow", unlocked: true, count: 12 } : slot,
      ),
      player: { ...baseSnap.player, selectedSlot: 3 },
    };
    entities.sync(bowSnap, 0.5, false, 0);
    const bowString = scene.meshes.find(
      (m) => m.name.includes("primal-vm-tranq-bow") && m.name.includes("BowString_primitive0"),
    );
    const restZ = bowString?.position.z ?? 0;
    entities.sync(bowSnap, 0.6, false, 1);
    const drawnZ = bowString?.position.z ?? 0;
    expect(drawnZ).toBeLessThan(restZ - 0.05);

    // Verify Bola slot animates cleanly with compiled model
    const withBolaSnap: PrimalSnapshot = {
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
    expect(scene.textures.filter((t) => t.name.startsWith("primal-"))).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });

  it("renders grounded contact shadows, Bola snares, harvestable carcasses, Alpha Rex Boss aura, 3rd-person survivor, and pooled event VFX", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("primal-cam", new Vector3(0, 2, -66), scene);
    const catalog = new PrimalModelCatalog(scene);
    const entities = new PrimalEntities3D(scene, camera, catalog);
    const sim = new PrimalSimulation(null);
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
        return { ...d, x: -6, z: -48, bolaTimer: 12 };
      }
      if (d.id === trex.id) {
        return { ...d, isBoss: true };
      }
      return d;
    });

    const thirdPersonSnap: PrimalSnapshot = {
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
    const dodoRoot = scene.getTransformNodeByName(`primal-dino-${dodo.id}`);
    expect(dodoRoot?.isEnabled()).toBe(true);

    // Bola snare root enabled on snared raptor
    const bolaRoot = scene.getTransformNodeByName(`primal-dino-bola-${raptor.id}`);
    expect(bolaRoot?.isEnabled()).toBe(true);

    // Alpha Rex Boss scaled to 1.18x with glowing aura ring enabled
    const trexRoot = scene.getTransformNodeByName(`primal-dino-${trex.id}`);
    const bossAura = scene.getMeshByName(`primal-boss-aura-${trex.id}`);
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

    const pillar = scene.getMeshByName("primal-level-up-pillar");
    expect(pillar?.isEnabled()).toBe(true);

    const activeRings = scene.meshes.filter(
      (m) => m.name.startsWith("primal-vfx-ring-") && m.isEnabled(),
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
    const camera = new UniversalCamera("primal-cam", new Vector3(0, 2, -66), scene);
    const catalog = new PrimalModelCatalog(scene);
    const entities = new PrimalEntities3D(scene, camera, catalog);
    const sim = new PrimalSimulation(null);

    // 1. Pooled impact particles share 10 frozen burst materials & 1 prototype geometry
    const burstMats = scene.materials.filter((m) => m.name.startsWith("primal-burst-"));
    expect(burstMats).toHaveLength(10);
    for (const mat of burstMats) {
      expect(mat.isFrozen).toBe(true);
    }
    expect(scene.materials.filter((m) => m.name.startsWith("primal-particle-mat-"))).toHaveLength(
      0,
    );

    const particleProto = scene.getMeshByName("primal-proto-particle");
    expect(particleProto).toBeInstanceOf(Mesh);
    const particleMeshes = scene.meshes.filter((m) => m.name.startsWith("primal-particle-"));
    expect(particleMeshes).toHaveLength(48);
    for (const pm of particleMeshes) {
      expect(pm).toBeInstanceOf(Mesh);
      expect((pm as Mesh).geometry).toBe((particleProto as Mesh).geometry);
    }

    // 2. Shockwave rings share 11 frozen species materials & 1 prototype torus geometry
    const shockwaveMats = scene.materials.filter((m) => m.name.startsWith("primal-shockwave-mat-"));
    expect(shockwaveMats).toHaveLength(11);
    for (const mat of shockwaveMats) {
      expect(mat.isFrozen).toBe(true);
    }

    // Soft radial-alpha dino contact shadow uses RawTexture opacityTexture (P1 Fix V2)
    const contactShadowMat = scene.getMaterialByName(
      "primal-dino-contact-shadow-mat",
    ) as StandardMaterial | null;
    expect(contactShadowMat).toBeInstanceOf(StandardMaterial);
    expect(contactShadowMat?.opacityTexture).toBeInstanceOf(RawTexture);
    expect(contactShadowMat?.disableDepthWrite).toBe(true);
    expect(contactShadowMat?.isFrozen).toBe(true);

    sim.startNewRun();
    sim.grantStarterKit();
    entities.sync(sim.getSnapshot(), 0.2, false);

    // 3. Batched ThinInstance dinosaur contact shadows (1 frozen mesh, 0 per-dino shadow instances)
    //    & lazily created dino accessories (0 idle saddles/riders/bossAuras on wild beach!)
    expect(scene.meshes.filter((m) => m.name.startsWith("primal-dino-shadow-"))).toHaveLength(0);
    const dinoShadows = scene.getMeshByName("primal-dino-contact-shadows") as Mesh | null;
    expect(dinoShadows).toBeInstanceOf(Mesh);
    expect(dinoShadows?.material?.name).toBe("primal-dino-contact-shadow-mat");
    expect(dinoShadows?.isWorldMatrixFrozen).toBe(true);
    expect(dinoShadows?.doNotSyncBoundingInfo).toBe(true);
    expect(dinoShadows?.isVisible).toBe(true);
    const visibleGroundedDinos = sim.getSnapshot().dinos.filter((d) => {
      if (d.flying || d.aquatic || d.aiState === "dead") return false;
      return scene.getTransformNodeByName(`primal-dino-${d.id}`)?.isEnabled() === true;
    });
    expect(dinoShadows?.thinInstanceCount).toBe(visibleGroundedDinos.length);
    expect(dinoShadows?.thinInstanceCount ?? 0).toBeGreaterThan(0);
    expect(scene.meshes.filter((m) => m.name.startsWith("primal-saddle-"))).toHaveLength(0);
    expect(scene.meshes.filter((m) => m.name.startsWith("primal-rider-"))).toHaveLength(0);
    expect(scene.meshes.filter((m) => m.name.startsWith("primal-boss-aura-"))).toHaveLength(0);
    expect(scene.meshes.filter((m) => m.name.startsWith("primal-sleep-star-"))).toHaveLength(0);
    expect(scene.meshes.filter((m) => m.name.startsWith("primal-bola-rope-"))).toHaveLength(0);

    // Triggering KO, Bola, Tame/Saddle/Mount & Roar lazily creates InstancedMesh / shared-geom accessories
    const baseState = sim.getSnapshot();
    const dodoTarget = baseState.dinos.find((d) => d.species === "dodo") as DinoSnapshot;
    const diloTarget = baseState.dinos.find((d) => d.species === "dilophosaur") as DinoSnapshot;
    const parasaurTarget = baseState.dinos.find((d) => d.species === "parasaur") as DinoSnapshot;
    const trikeTarget = baseState.dinos.find((d) => d.species === "trike") as DinoSnapshot;
    const activeAccessorySnap: PrimalSnapshot = {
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
    expect(scene.getTransformNodeByName(`primal-dino-saddle-${dodoTarget.id}`)).toBeNull();
    expect(scene.getTransformNodeByName(`primal-dino-rider-${dodoTarget.id}`)).toBeNull();
    expect(scene.getTransformNodeByName(`primal-dino-saddle-${diloTarget.id}`)).toBeNull();
    expect(scene.getTransformNodeByName(`primal-dino-rider-${diloTarget.id}`)).toBeNull();

    // Rideable saddled & mounted trike creates saddle & rider meshes AND hides tamedCollar (zero belly clipping!)
    expect(scene.getTransformNodeByName(`primal-dino-saddle-${trikeTarget.id}`)).not.toBeNull();
    expect(scene.getTransformNodeByName(`primal-dino-rider-${trikeTarget.id}`)).not.toBeNull();
    expect(scene.getMeshByName(`primal-dino-collar-${trikeTarget.id}`)).toBeNull();

    // Non-rideable tames (dodo, dilophosaur) still display their tamed collars cleanly
    const collarMeshes = scene.meshes.filter((m) => m.name.startsWith("primal-dino-collar-"));
    expect(collarMeshes.length).toBe(2);
    for (const collar of collarMeshes) {
      expect(collar).toBeInstanceOf(InstancedMesh);
    }
    const sleepStarMeshes = scene.meshes.filter((m) => m.name.startsWith("primal-sleep-star-"));
    expect(sleepStarMeshes.length).toBe(3);
    for (const star of sleepStarMeshes) {
      expect(star).toBeInstanceOf(InstancedMesh);
    }
    const parasaurSleepRoot = scene.getTransformNodeByName(
      `primal-dino-sleep-${parasaurTarget.id}`,
    );
    expect(parasaurSleepRoot?.position.y).toBeGreaterThanOrEqual(0.85);
    for (const star of sleepStarMeshes) {
      expect(star.scaling.x).toBeGreaterThanOrEqual(0.15);
      expect(star.scaling.x).toBeLessThanOrEqual(0.3);
    }

    // First-person arm/hand & bracer materials stay frozen with steady 4-light cap (all 4 lights stay enabled)
    for (const matName of [
      "primal-survivor-skin-mat",
      "primal-survivor-cloth-mat",
      "primal-tool-rawhide-mat",
      "primal-codex-bezel-mat",
    ]) {
      const mat = scene.getMaterialByName(matName) as StandardMaterial | null;
      expect(mat).toBeInstanceOf(StandardMaterial);
      expect(mat?.isFrozen).toBe(true);
      expect(mat?.maxSimultaneousLights).toBe(4);
    }

    // Torpor bursts & sleep stars use soft translucent unlit lavender materials (alpha 0.45)
    const torporMat = scene.getMaterialByName("primal-burst-torpor-mat") as StandardMaterial | null;
    const sleepMat = scene.getMaterialByName("primal-sleep-star-mat") as StandardMaterial | null;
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

    const bolaRopeMeshes = scene.meshes.filter((m) => m.name.startsWith("primal-bola-rope-"));
    expect(bolaRopeMeshes.length).toBe(2);
    for (const rope of bolaRopeMeshes) {
      expect(rope).toBeInstanceOf(InstancedMesh);
    }
    const shockwaveProto = scene.getMeshByName("primal-proto-shockwave") as Mesh;
    const shockwaveRings = scene.meshes.filter((m) => m.name.startsWith("primal-shockwave-"));
    expect(shockwaveRings.length).toBe(1);
    for (const ring of shockwaveRings) {
      expect((ring as Mesh).geometry).toBe(shockwaveProto.geometry);
    }
    // Still 0 boss aura rings because no dino is a boss
    expect(scene.meshes.filter((m) => m.name.startsWith("primal-boss-aura-"))).toHaveLength(0);

    // Connected 3rd-person survivor has torso, neck, hips, backpack, shoulders, upper arms, forearms, hands, thighs, boots
    expect(scene.getMeshByName("primal-3p-neck")).not.toBeNull();
    expect(scene.getMeshByName("primal-3p-hips")).not.toBeNull();
    expect(scene.getMeshByName("primal-3p-backpack")).not.toBeNull();
    expect(scene.getMeshByName("primal-3p-shoulder-l")).not.toBeNull();
    expect(scene.getMeshByName("primal-3p-hand-r")).not.toBeNull();
    expect(scene.getMeshByName("primal-3p-boot-foot-l")).not.toBeNull();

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

    const projMeshes = scene.meshes.filter((m) => m.name.startsWith("primal-proj-"));
    expect(projMeshes).toHaveLength(9); // spear(2) + arrow(2) + venom(1) + stone(1) + bola(3)
    for (const pm of projMeshes) {
      expect(pm).toBeInstanceOf(InstancedMesh);
    }

    // Expire all projectiles and verify zero leaked meshes or geometries
    entities.sync({ ...baseSnap, projectiles: [] }, 0.8, false);
    expect(entities.getActiveProjectileCount()).toBe(0);
    expect(scene.meshes.length).toBe(meshCountBeforeShots);
    expect(scene.geometries.length).toBe(geomCountBeforeShots);

    // 5. Node impact burst triggers on hitShake spike & clears tracking when idle.
    //    Harvest bursts (wood, stone, leaf, gold) use lit shaded materials (disableLighting === false,
    //    maxSimultaneousLights <= 2), compact splinter scale (~0.24-0.42), and lateral/upward velocity
    //    that NEVER flies toward the active 1P camera lens.
    for (const harvestMatName of [
      "primal-burst-wood-mat",
      "primal-burst-stone-mat",
      "primal-burst-leaf-mat",
      "primal-burst-gold-mat",
    ]) {
      const harvestMat = scene.getMaterialByName(harvestMatName) as StandardMaterial | null;
      expect(harvestMat).toBeInstanceOf(StandardMaterial);
      expect(harvestMat?.disableLighting).toBe(false);
      expect(harvestMat?.maxSimultaneousLights).toBeLessThanOrEqual(2);
      expect(harvestMat?.specularColor.r).toBe(0);
      expect(harvestMat?.specularColor.g).toBe(0);
      expect(harvestMat?.specularColor.b).toBe(0);
      expect(harvestMat?.isFrozen).toBe(true);
    }

    const palmNode = baseSnap.nodes.find((n) => n.kind === "palm-tree");
    expect(palmNode).toBeDefined();
    if (palmNode) {
      const woodMat = scene.getMaterialByName("primal-burst-wood-mat") as StandardMaterial;
      // Place 1P camera directly south (-Z) of the palm trunk looking north (+Z)
      camera.position.set(palmNode.x, palmNode.y + 1.65, palmNode.z - 1.0);
      const shakenNodes = baseSnap.nodes.map((n) =>
        n.id === palmNode.id ? { ...n, hitShake: 0.9 } : n,
      );
      entities.sync({ ...baseSnap, nodes: shakenNodes }, 0.8, false);
      const activeWoodParticles = particleMeshes.filter(
        (pm) => pm.isEnabled() && pm.material === woodMat,
      );
      expect(activeWoodParticles.length).toBeGreaterThanOrEqual(5);
      const startPosByMesh = new Map<string, { x: number; y: number; z: number }>();
      for (const pm of activeWoodParticles) {
        expect(pm.scaling.x).toBeGreaterThanOrEqual(0.24);
        expect(pm.scaling.x).toBeLessThanOrEqual(0.42);
        // Biased laterally off the trunk centerline so splinters never block the crosshair
        expect(Math.abs(pm.position.x - palmNode.x)).toBeGreaterThanOrEqual(0.2);
        startPosByMesh.set(pm.name, { x: pm.position.x, y: pm.position.y, z: pm.position.z });
      }
      // Step 0.05s and verify splinters fly laterally & upward and NEVER toward the camera (-Z)
      entities.sync({ ...baseSnap, nodes: shakenNodes }, 0.85, false);
      for (const pm of activeWoodParticles) {
        const prev = startPosByMesh.get(pm.name);
        expect(prev).toBeDefined();
        if (prev) {
          expect(pm.position.z).toBeGreaterThanOrEqual(prev.z);
          expect(pm.position.y).toBeGreaterThan(prev.y);
          expect(Math.abs(pm.position.x - palmNode.x)).toBeGreaterThan(
            Math.abs(prev.x - palmNode.x),
          );
        }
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
    const camera = new UniversalCamera("primal-cam", new Vector3(0, 2, -66), scene);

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

    const catalog = new PrimalModelCatalog(scene, { loader: instancingLoader });
    const entities = new PrimalEntities3D(scene, camera, catalog);
    const sim = new PrimalSimulation(null);

    // Before .glb models load, procedural fallback dino hide materials are created
    sim.startNewRun();
    entities.sync(sim.getSnapshot(), 0.1, false);
    const fallbackMatsBefore = scene.materials.filter((m) =>
      m.name.startsWith("primal-dino-hide-"),
    );
    expect(fallbackMatsBefore.length).toBeGreaterThanOrEqual(10);

    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    entities.rebuildFromModels();
    entities.sync(sim.getSnapshot(), 0.2, false);

    // All dead procedural dinoFallbackMats are disposed once .glb dino models upgrade
    const fallbackMatsAfter = scene.materials.filter((m) => m.name.startsWith("primal-dino-hide-"));
    expect(fallbackMatsAfter).toHaveLength(0);

    // On color-variant dino (dodo-2, colorVariant = 1):
    // - Primary hide mesh stays an InstancedMesh using Babylon's hardware instanced "color" buffer
    // - Zero cloned hide meshes & zero cloned PBR variant materials for normal wild dinos!
    // - Non-hide meshes (eye, teeth) stay InstancedMeshes!
    const variantHide = scene.meshes.find(
      (m) => m.name.includes("primal-dino-dodo-2") && m.name.includes("Dino_Body_primitive0"),
    );
    const variantEye = scene.meshes.find(
      (m) => m.name.includes("primal-dino-dodo-2") && m.name.includes("Dino_Head_primitive1"),
    );
    const variantTeeth = scene.meshes.find(
      (m) => m.name.includes("primal-dino-dodo-2") && m.name.includes("Dino_Head_primitive2"),
    );
    expect(variantHide instanceof InstancedMesh).toBe(true);
    expect(variantHide?.material).toBeInstanceOf(PBRMaterial);
    const variantBuffers = (variantHide as InstancedMesh).instancedBuffers as
      Record<string, unknown> | undefined;
    const variantColor = variantBuffers?.["color"];
    expect(variantColor).toBeInstanceOf(Color4);
    expect(
      (variantColor as Color4).r !== 1 ||
        (variantColor as Color4).g !== 1 ||
        (variantColor as Color4).b !== 1,
    ).toBe(true);
    expect((variantColor as Color4).a).toBe(1);
    expect(variantEye instanceof InstancedMesh).toBe(true);
    expect(variantTeeth instanceof InstancedMesh).toBe(true);

    // Zero cloned variant PBR materials for normal wild dinos
    expect(scene.materials.filter((m) => m.name.startsWith("primal-dino-pbr-"))).toHaveLength(0);

    // On variant-0 dino (dodo-1), primary hide stays an InstancedMesh with neutral white (1,1,1,1) buffer
    const defaultHide = scene.meshes.find(
      (m) => m.name.includes("primal-dino-dodo-1") && m.name.includes("Dino_Body_primitive0"),
    );
    expect(defaultHide instanceof InstancedMesh).toBe(true);
    const defaultBuffers = (defaultHide as InstancedMesh).instancedBuffers as
      Record<string, unknown> | undefined;
    const defaultColor = defaultBuffers?.["color"] as Color4 | undefined;
    expect(defaultColor).toBeInstanceOf(Color4);
    expect(defaultColor?.r).toBe(1);
    expect(defaultColor?.g).toBe(1);
    expect(defaultColor?.b).toBe(1);
    expect(defaultColor?.a).toBe(1);

    entities.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.textures.filter((t) => t.name.startsWith("primal-"))).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });

  it("animates all 11 species (Pteranodon flight/barrel-roll, Stego plate glow, Anky tail club, Carno bleed, Megalodon swim), glTF AnimationGroups, damage scuffs, metal/pike/crossbow tools, 3P right-hand tools, dropped spears, and shadow casters", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("primal-cam", new Vector3(0, 2, -66), scene);
    const addedCasters: string[] = [];
    const removedCasters: string[] = [];
    const loader = createArticulatedPbrMockLoader();
    const catalog = new PrimalModelCatalog(scene, { loader });
    const entities = new PrimalEntities3D(scene, camera, catalog, {
      onAddShadowCaster: (m) => addedCasters.push(m.name),
      onRemoveShadowCaster: (m) => removedCasters.push(m.name),
    });
    const sim = new PrimalSimulation(null);
    sim.startNewRun();
    sim.grantStarterKit();

    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    const baseSnap = sim.getSnapshot();
    const ptera = baseSnap.dinos.find((d) => d.species === "pteranodon") as DinoSnapshot;
    const stego = baseSnap.dinos.find((d) => d.species === "stego") as DinoSnapshot;
    const anky = baseSnap.dinos.find((d) => d.species === "anky") as DinoSnapshot;
    const carno = baseSnap.dinos.find((d) => d.species === "carno") as DinoSnapshot;
    const mega = baseSnap.dinos.find((d) => d.species === "megalodon") as DinoSnapshot;
    const trex = baseSnap.dinos.find((d) => d.species === "trex") as DinoSnapshot;
    const dilo = baseSnap.dinos.find((d) => d.species === "dilophosaur") as DinoSnapshot;
    const raptor = baseSnap.dinos.find((d) => d.species === "raptor") as DinoSnapshot;
    const trike = baseSnap.dinos.find((d) => d.species === "trike") as DinoSnapshot;
    expect(ptera).toBeDefined();
    expect(stego).toBeDefined();
    expect(anky).toBeDefined();
    expect(carno).toBeDefined();
    expect(mega).toBeDefined();

    // Position camera centrally so all 11 test species sit inside the 62m/92m visibility radius
    camera.position.set(0, 2, -5);

    // Activate glTF animations across all 5 animated hero species + Stego plate glow + Carno bleed + <25% damage scuff
    const activeDinos: DinoSnapshot[] = baseSnap.dinos.map((d) => {
      if (d.id === ptera.id) return { ...d, flying: true, speed: 12, roarPulse: 0.5 };
      if (d.id === stego.id)
        return { ...d, tamed: true, plateMode: "sharpened" as const, attackTimer: 0.4 };
      if (d.id === anky.id) return { ...d, attackTimer: 0.5, hp: d.maxHp * 0.2 };
      if (d.id === carno.id) return { ...d, attackTimer: 0.4, bleedTimer: 4.0, hp: d.maxHp * 0.4 };
      if (d.id === mega.id)
        return { ...d, x: 0, z: -20, aquatic: true, speed: 7, attackTimer: 0.3 };
      if (d.id === trex.id) return { ...d, roarPulse: 0.8 };
      if (d.id === dilo.id) return { ...d, aiState: "chase" as const };
      if (d.id === raptor.id) return { ...d, speed: 8.5 };
      if (d.id === trike.id) return { ...d, speed: 7.5 };
      return d;
    });

    // Test Crossbow, Metal Pick, Metal Hatchet, Pike viewmodels + draw pullback + dropped spears + underwater bubbles
    const expandedSnap: PrimalSnapshot = {
      ...baseSnap,
      dinos: activeDinos,
      droppedSpears: [{ id: "stuck-1", x: 1.5, y: 2.0, z: -60, yaw: 0.4, pitch: -0.35 }],
      nodes: baseSnap.nodes.map((n) =>
        n.kind === "metal-node" || n.kind === "silica-pearl" ? { ...n, hitShake: 0.9 } : n,
      ),
      hotbar: baseSnap.hotbar.map((slot, idx) => {
        if (idx === 0) return { ...slot, itemId: "metal-pick", unlocked: true };
        if (idx === 1) return { ...slot, itemId: "metal-hatchet", unlocked: true };
        if (idx === 2) return { ...slot, itemId: "pike", unlocked: true };
        if (idx === 3) return { ...slot, itemId: "crossbow", unlocked: true };
        return slot;
      }),
      player: { ...baseSnap.player, selectedSlot: 3, underwater: true },
    };

    entities.sync(expandedSnap, 0.2, false, 0.95);
    expect(entities.getActiveAnimationCount()).toBeGreaterThanOrEqual(5);
    expect(entities.getDroppedSpearCount()).toBe(1);
    expect(addedCasters.length).toBeGreaterThan(0);

    // Batched dino contact shadow excludes aquatic Megalodon & flying Pteranodon; Stego plate accent & Anky/Carno damage scuffs visible
    const batchedShadows = scene.getMeshByName("primal-dino-contact-shadows") as Mesh | null;
    const expectedShadowCount = expandedSnap.dinos.filter((d) => {
      if (d.flying || d.aquatic) return false;
      const isLiveOrCarcass = d.aiState !== "dead" || d.carcassRemaining > 0;
      if (!isLiveOrCarcass) return false;
      return scene.getTransformNodeByName(`primal-dino-${d.id}`)?.isEnabled() === true;
    }).length;
    expect(batchedShadows?.thinInstanceCount).toBe(expectedShadowCount);
    expect(scene.getMeshByName(`primal-stego-plate-${stego.id}`)?.isEnabled()).toBe(true);
    expect(scene.getMeshByName(`primal-dino-scuff-${anky.id}`)?.isEnabled()).toBe(true);
    expect(scene.getMeshByName(`primal-dino-scuff-${carno.id}`)?.isEnabled()).toBe(true);

    // Trigger expanded Event VFX + advance for bleed droplets & underwater breath bubbles
    entities.triggerEventVfx(
      [
        { type: "field-journal", journalId: "note-clara-beach", title: "Clara's Beach Journal" },
        { type: "stego-plate-swap", mode: "sharpened" },
        { type: "water-submerge", submerged: true },
        { type: "footstep", surface: "swim", mounted: false },
        { type: "spear-break" },
      ],
      expandedSnap,
    );
    for (let step = 1; step <= 8; step += 1) {
      entities.sync(expandedSnap, 0.2 + step * 0.1, false, 1.0);
    }

    // Equip tools in 3rd-person survivor's right hand (crouched & standing)
    const tpSnap: PrimalSnapshot = {
      ...expandedSnap,
      player: {
        ...expandedSnap.player,
        cameraView: "third-person",
        underwater: false,
        crouching: true,
        selectedSlot: 2, // pike
      },
      droppedSpears: [],
    };
    entities.sync(tpSnap, 1.2, true, 0);
    expect(entities.isThirdPersonSurvivorVisible()).toBe(true);
    expect(entities.getDroppedSpearCount()).toBe(0);
    expect(scene.getTransformNodeByName("primal-3p-tool-pike")?.isEnabled()).toBe(true);

    // Clean disposal removes all shadow casters, textures, meshes, and materials
    entities.dispose();
    catalog.dispose();
    expect(removedCasters.length).toBe(addedCasters.length);
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.textures.filter((t) => t.name.startsWith("primal-"))).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });

  it("registers only single primary hide/body shadow caster within 38m/42m (skipping dodos), culls far wild dinos at 85m/90m & 105m/110m while keeping tamed/boss/mounted visible, and cleans up stale boss casters", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("primal-cam", new Vector3(0, 2, -66), scene);
    const activeCasters = new Set<string>();
    const disposedCasterAdds: string[] = [];
    const addedCasterNames: string[] = [];
    const removedCasterNames: string[] = [];
    const loader = createArticulatedPbrMockLoader();
    const catalog = new PrimalModelCatalog(scene, { loader });
    const entities = new PrimalEntities3D(scene, camera, catalog, {
      onAddShadowCaster: (m) => {
        addedCasterNames.push(m.name);
        if (m.isDisposed()) {
          disposedCasterAdds.push(m.name);
        }
        activeCasters.add(m.name);
      },
      onRemoveShadowCaster: (m) => {
        removedCasterNames.push(m.name);
        activeCasters.delete(m.name);
      },
    });
    const sim = new PrimalSimulation(null);
    sim.startNewRun();

    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    const baseSnap = sim.getSnapshot();
    const dodoNear = baseSnap.dinos.find((d) => d.id === "dino-dodo-1") as DinoSnapshot;
    const parasaurNear = baseSnap.dinos.find((d) => d.id === "dino-parasaur-1") as DinoSnapshot;
    const parasaurMid = baseSnap.dinos.find((d) => d.id === "dino-parasaur-2") as DinoSnapshot;
    const stegoFar = baseSnap.dinos.find((d) => d.id === "dino-stego-1") as DinoSnapshot;
    const pteraFly = baseSnap.dinos.find((d) => d.id === "dino-ptera-2") as DinoSnapshot;
    const trex = baseSnap.dinos.find((d) => d.id === "dino-trex-1") as DinoSnapshot;

    // 1. From South Beach (0, -66):
    //    - dodoNear (~15m) is visible, skips shadow casting (relies on contact-shadow disc)
    //    - parasaurNear placed at (10, -34) (~33.5m <= 38m) registers ONLY its single Dino_Body hide mesh (not Dino_Head!)
    //    - parasaurMid placed at (0, -18) (48m > 38m, <= 85m) stays visible with 0 shadow casters
    //    - stegoFar placed at (0, 26) (92m > 85m) is culled (disabled) with 0 shadow casters
    //    - pteraFly flying at 98m (<= 105m) stays visible but > 38m so 0 shadow casters
    //    - trex placed at (0, 48) (114m > 105m) is culled (disabled) with 0 shadow casters
    const snap1: PrimalSnapshot = {
      ...baseSnap,
      dinos: baseSnap.dinos.map((d) => {
        if (d.id === parasaurNear.id) {
          return { ...d, x: 10, z: -34 };
        }
        if (d.id === parasaurMid.id) {
          return { ...d, x: 0, z: -18 };
        }
        if (d.id === stegoFar.id) {
          return { ...d, x: 0, z: 26 };
        }
        if (d.id === pteraFly.id) {
          return { ...d, x: 0, z: 32, flying: true };
        }
        if (d.id === trex.id) {
          return { ...d, x: 0, z: 48 };
        }
        return d;
      }),
    };
    const stegoPos = snap1.dinos.find((d) => d.id === stegoFar.id) as DinoSnapshot;
    const trexPos = snap1.dinos.find((d) => d.id === trex.id) as DinoSnapshot;
    entities.sync(snap1, 0.1, false);

    const dodoRoot = scene.getTransformNodeByName(`primal-dino-${dodoNear.id}`);
    const stegoRoot = scene.getTransformNodeByName(`primal-dino-${stegoFar.id}`);
    const pteraRoot = scene.getTransformNodeByName(`primal-dino-${pteraFly.id}`);
    const trexRoot = scene.getTransformNodeByName(`primal-dino-${trex.id}`);

    expect(dodoRoot?.isEnabled()).toBe(true);
    expect(stegoRoot?.isEnabled()).toBe(false);
    expect(pteraRoot?.isEnabled()).toBe(true);
    expect(trexRoot?.isEnabled()).toBe(false);

    // Dodos NEVER register directional shadow casters
    expect(Array.from(activeCasters).filter((n) => n.includes("primal-dino-dodo-"))).toHaveLength(
      0,
    );

    // Nearby non-dodo registers ONLY its single primary Dino_Body silhouette mesh
    const parasaurNearCasters = Array.from(activeCasters).filter((n) =>
      n.includes(`primal-${parasaurNear.id}`),
    );
    expect(parasaurNearCasters).toHaveLength(1);
    expect(parasaurNearCasters[0]).toContain("Dino_Body");
    expect(parasaurNearCasters.some((n) => n.includes("Dino_Head"))).toBe(false);
    expect(Array.from(activeCasters).some((n) => n.includes(`primal-${parasaurMid.id}`))).toBe(
      false,
    );
    expect(Array.from(activeCasters).some((n) => n.includes(`primal-${stegoFar.id}`))).toBe(false);
    expect(Array.from(activeCasters).some((n) => n.includes(`primal-${trex.id}`))).toBe(false);

    // 2. Shadow proximity hysteresis (38m add / 42m remove) with zero thrashing
    camera.position.set(stegoPos.x, 2, stegoPos.z + 34);
    entities.sync(snap1, 0.2, false);
    expect(stegoRoot?.isEnabled()).toBe(true);
    expect(dodoRoot?.isEnabled()).toBe(false);
    const stegoCastersNear = Array.from(activeCasters).filter((n) =>
      n.includes(`primal-${stegoFar.id}`),
    );
    expect(stegoCastersNear).toHaveLength(1);
    expect(stegoCastersNear[0]).toContain("Dino_Body");

    // Stepping to 40m (inside 38..42m hysteresis band) keeps stegoFar caster active with zero add/remove churn
    const stegoAddsBeforeHyst = addedCasterNames.filter((n) =>
      n.includes(`primal-${stegoFar.id}`),
    ).length;
    const stegoRemovesBeforeHyst = removedCasterNames.filter((n) =>
      n.includes(`primal-${stegoFar.id}`),
    ).length;
    camera.position.set(stegoPos.x, 2, stegoPos.z + 40);
    entities.sync(snap1, 0.25, false);
    expect(
      Array.from(activeCasters).filter((n) => n.includes(`primal-${stegoFar.id}`)),
    ).toHaveLength(1);
    expect(addedCasterNames.filter((n) => n.includes(`primal-${stegoFar.id}`)).length).toBe(
      stegoAddsBeforeHyst,
    );
    expect(removedCasterNames.filter((n) => n.includes(`primal-${stegoFar.id}`)).length).toBe(
      stegoRemovesBeforeHyst,
    );

    // Stepping past 42m (44m) removes the shadow caster cleanly
    camera.position.set(stegoPos.x, 2, stegoPos.z + 44);
    entities.sync(snap1, 0.3, false);
    expect(
      Array.from(activeCasters).filter((n) => n.includes(`primal-${stegoFar.id}`)),
    ).toHaveLength(0);

    // Stepping back to 40m (outside 38m add radius) stays unregistered until <= 38m
    camera.position.set(stegoPos.x, 2, stegoPos.z + 40);
    entities.sync(snap1, 0.35, false);
    expect(
      Array.from(activeCasters).filter((n) => n.includes(`primal-${stegoFar.id}`)),
    ).toHaveLength(0);

    // 2b. Default wild dino distance culling hysteresis (85m show / 90m hide)
    camera.position.set(stegoPos.x, 2, stegoPos.z + 88);
    entities.sync(snap1, 0.36, false);
    expect(stegoRoot?.isEnabled()).toBe(true); // inside 85..90m hysteresis band

    camera.position.set(stegoPos.x, 2, stegoPos.z + 92);
    entities.sync(snap1, 0.37, false);
    expect(stegoRoot?.isEnabled()).toBe(false); // > 90m -> culled

    camera.position.set(stegoPos.x, 2, stegoPos.z + 88);
    entities.sync(snap1, 0.38, false);
    expect(stegoRoot?.isEnabled()).toBe(false); // stays culled until <= 85m

    // 2c. Large wild dino distance culling hysteresis (105m show / 110m hide) on wild T-Rex
    camera.position.set(trexPos.x, 2, trexPos.z - 102);
    entities.sync(snap1, 0.385, false);
    expect(trexRoot?.isEnabled()).toBe(true); // <= 105m -> visible

    camera.position.set(trexPos.x, 2, trexPos.z - 108);
    entities.sync(snap1, 0.39, false);
    expect(trexRoot?.isEnabled()).toBe(true); // inside 105..110m hysteresis band

    camera.position.set(trexPos.x, 2, trexPos.z - 112);
    entities.sync(snap1, 0.395, false);
    expect(trexRoot?.isEnabled()).toBe(false); // > 110m -> culled

    // 3. Far-horizon culling (> 110m): wild dinos culled, while tamed, boss, and mounted dinos stay visible!
    camera.position.set(0, 2, -66);
    const farHorizonSnap: PrimalSnapshot = {
      ...snap1,
      player: { ...snap1.player, mountedDinoId: stegoFar.id },
      dinos: snap1.dinos.map((d) => {
        if (d.id === stegoFar.id) {
          return { ...d, x: 0, z: 70 }; // 136m away, mounted -> stays visible + casts shadow
        }
        if (d.id === parasaurMid.id) {
          return { ...d, x: 0, z: 74, tamed: true }; // 140m away, tamed -> stays visible, 0 shadow
        }
        if (d.id === trex.id) {
          return { ...d, x: 0, z: 78, isBoss: true }; // 144m away, boss -> stays visible, 0 shadow
        }
        if (d.id === pteraFly.id) {
          return { ...d, x: 0, z: 50, flying: true }; // 116m away (> 110m), wild -> culled!
        }
        return d;
      }),
    };
    entities.sync(farHorizonSnap, 0.4, true);
    const parasaurMidRoot = scene.getTransformNodeByName(`primal-dino-${parasaurMid.id}`);
    expect(stegoRoot?.isEnabled()).toBe(true);
    expect(parasaurMidRoot?.isEnabled()).toBe(true);
    expect(trexRoot?.isEnabled()).toBe(true);
    expect(pteraRoot?.isEnabled()).toBe(false);
    expect(
      Array.from(activeCasters).filter((n) => n.includes(`primal-${stegoFar.id}`)),
    ).toHaveLength(1);
    expect(Array.from(activeCasters).some((n) => n.includes(`primal-${parasaurMid.id}`))).toBe(
      false,
    );
    expect(Array.from(activeCasters).some((n) => n.includes(`primal-${trex.id}`))).toBe(false);
    expect(Array.from(activeCasters).some((n) => n.includes(`primal-${pteraFly.id}`))).toBe(false);

    // 4. Flipping isBoss on a nearby T-Rex cleanly replaces its single primary shadow caster with zero stale/disposed entries
    camera.position.set(trexPos.x, 2, trexPos.z - 18);
    entities.sync(snap1, 0.5, false);
    const trexWildCasters = Array.from(activeCasters).filter((n) =>
      n.includes(`primal-${trex.id}`),
    );
    expect(trexWildCasters).toHaveLength(1);
    expect(trexWildCasters[0]).toContain("Dino_Body");

    const bossSnap: PrimalSnapshot = {
      ...snap1,
      dinos: snap1.dinos.map((d) => (d.id === trex.id ? { ...d, isBoss: true } : d)),
    };
    entities.sync(bossSnap, 0.6, false);
    const bossCasters = Array.from(activeCasters).filter((n) => n.includes(`primal-${trex.id}`));
    expect(bossCasters).toHaveLength(1);
    expect(bossCasters[0]).toContain("Dino_Body");
    expect(bossCasters.some((n) => n.includes("Dino_Head"))).toBe(false);
    expect(disposedCasterAdds).toHaveLength(0);

    // 5. Disposing removes 100% of active shadow casters cleanly
    entities.dispose();
    catalog.dispose();
    expect(activeCasters.size).toBe(0);
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });

  it("excludes eyes/teeth/claws from dino shadow casters and distance-culls micro-detail submeshes at 26m/30m independently of 38m/42m shadows", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("primal-cam", new Vector3(0, 2, -66), scene);
    const activeCasters = new Set<string>();

    const detailLoader = vi.fn((_source: string | ArrayBufferView, targetScene: Scene) => {
      const hideMat = new PBRMaterial("RexHideMossOlive", targetScene);
      const bellyMat = new PBRMaterial("RexBellySage", targetScene);
      const eyeMat = new PBRMaterial("RexEyeFieryAmber", targetScene);
      const teethMat = new PBRMaterial("RexTeethIvory", targetScene);
      const clawMat = new PBRMaterial("RaptorClawIvory", targetScene);

      const srcHide = new Mesh("src_Dino_Body_0_RexHideMossOlive", targetScene);
      srcHide.material = hideMat;
      srcHide.setEnabled(false);
      targetScene.removeMesh(srcHide);

      const srcBelly = new Mesh("src_Dino_Body_1_RexBellySage", targetScene);
      srcBelly.material = bellyMat;
      srcBelly.setEnabled(false);
      targetScene.removeMesh(srcBelly);

      const srcEye = new Mesh("src_Dino_Head_3_RexEyeFieryAmber", targetScene);
      srcEye.material = eyeMat;
      srcEye.setEnabled(false);
      targetScene.removeMesh(srcEye);

      const srcTeeth = new Mesh("src_Dino_Head_5_RexTeethIvory", targetScene);
      srcTeeth.material = teethMat;
      srcTeeth.setEnabled(false);
      targetScene.removeMesh(srcTeeth);

      const srcClaw = new Mesh("src_Dino_LegL_2_RaptorClawIvory", targetScene);
      srcClaw.material = clawMat;
      srcClaw.setEnabled(false);
      targetScene.removeMesh(srcClaw);

      const container = {
        materials: [hideMat, bellyMat, eyeMat, teethMat, clawMat],
        meshes: [srcHide, srcBelly, srcEye, srcTeeth, srcClaw],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const rootNode = new TransformNode(nameFn("__root__"), targetScene);
          const hideInst = srcHide.createInstance(nameFn("Dino_Body_0_RexHideMossOlive"));
          hideInst.parent = rootNode;
          const bellyInst = srcBelly.createInstance(nameFn("Dino_Body_1_RexBellySage"));
          bellyInst.parent = rootNode;
          const eyeInst = srcEye.createInstance(nameFn("Dino_Head_3_RexEyeFieryAmber"));
          eyeInst.parent = rootNode;
          const teethInst = srcTeeth.createInstance(nameFn("Dino_Head_5_RexTeethIvory"));
          teethInst.parent = rootNode;
          const clawInst = srcClaw.createInstance(nameFn("Dino_LegL_2_RaptorClawIvory"));
          clawInst.parent = rootNode;
          const created: TransformNode[] = [
            rootNode,
            hideInst,
            bellyInst,
            eyeInst,
            teethInst,
            clawInst,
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
          srcHide.dispose();
          srcBelly.dispose();
          srcEye.dispose();
          srcTeeth.dispose();
          srcClaw.dispose();
          hideMat.dispose();
          bellyMat.dispose();
          eyeMat.dispose();
          teethMat.dispose();
          clawMat.dispose();
        },
      } as unknown as AssetContainer;
      return Promise.resolve(container);
    });

    const catalog = new PrimalModelCatalog(scene, { loader: detailLoader });
    const entities = new PrimalEntities3D(scene, camera, catalog, {
      onAddShadowCaster: (m) => {
        activeCasters.add(m.name);
      },
      onRemoveShadowCaster: (m) => {
        activeCasters.delete(m.name);
      },
    });
    const sim = new PrimalSimulation(null);
    sim.startNewRun();

    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    const snap = sim.getSnapshot();
    const trex = snap.dinos.find((d) => d.id === "dino-trex-1") as DinoSnapshot;

    // Close up (20m <= 26m): ONLY hide mesh casts shadow; eyes/teeth/claws are enabled for close inspection
    camera.position.set(trex.x, 2, trex.z - 20);
    entities.sync(snap, 0.1, false);

    const trexCasters = Array.from(activeCasters).filter((n) => n.includes(`primal-${trex.id}`));
    expect(trexCasters).toHaveLength(1);
    expect(trexCasters[0]).toContain("Dino_Body_0_RexHideMossOlive");
    expect(trexCasters.some((n) => /Eye|Teeth|Claw|Belly/.test(n))).toBe(false);

    const rexEye = scene.meshes.find(
      (m) => m.name.includes(`primal-${trex.id}`) && m.name.includes("RexEyeFieryAmber"),
    );
    const rexTeeth = scene.meshes.find(
      (m) => m.name.includes(`primal-${trex.id}`) && m.name.includes("RexTeethIvory"),
    );
    const rexClaw = scene.meshes.find(
      (m) => m.name.includes(`primal-${trex.id}`) && m.name.includes("RaptorClawIvory"),
    );
    expect(rexEye?.isEnabled()).toBe(true);
    expect(rexTeeth?.isEnabled()).toBe(true);
    expect(rexClaw?.isEnabled()).toBe(true);

    // 28m (inside 26..30m micro-detail hysteresis & <= 42m shadow): both stay active
    camera.position.set(trex.x, 2, trex.z - 28);
    entities.sync(snap, 0.15, false);
    expect(Array.from(activeCasters).filter((n) => n.includes(`primal-${trex.id}`))).toHaveLength(
      1,
    );
    expect(rexEye?.isEnabled()).toBe(true);
    expect(rexTeeth?.isEnabled()).toBe(true);
    expect(rexClaw?.isEnabled()).toBe(true);

    // 31m (> 30m micro-detail hide, still <= 42m shadow): eyes/teeth/claws disable while shadow caster remains active
    camera.position.set(trex.x, 2, trex.z - 31);
    entities.sync(snap, 0.2, false);
    expect(Array.from(activeCasters).filter((n) => n.includes(`primal-${trex.id}`))).toHaveLength(
      1,
    );
    expect(rexEye?.isEnabled()).toBe(false);
    expect(rexTeeth?.isEnabled()).toBe(false);
    expect(rexClaw?.isEnabled()).toBe(false);

    // 44m (> 42m shadow remove, still visible <= 105m): shadow caster also removed & micro-detail stays disabled
    camera.position.set(trex.x, 2, trex.z - 44);
    entities.sync(snap, 0.25, false);
    expect(Array.from(activeCasters).filter((n) => n.includes(`primal-${trex.id}`))).toHaveLength(
      0,
    );
    expect(rexEye?.isEnabled()).toBe(false);
    expect(rexTeeth?.isEnabled()).toBe(false);
    expect(rexClaw?.isEnabled()).toBe(false);

    // Stepping back to 36m (<= 38m shadow add, > 26m micro-detail show): shadow re-enables while micro-detail waits for <= 26m
    camera.position.set(trex.x, 2, trex.z - 36);
    entities.sync(snap, 0.3, false);
    expect(Array.from(activeCasters).filter((n) => n.includes(`primal-${trex.id}`))).toHaveLength(
      1,
    );
    expect(rexEye?.isEnabled()).toBe(false);
    expect(rexTeeth?.isEnabled()).toBe(false);
    expect(rexClaw?.isEnabled()).toBe(false);

    // Walking back within 26m (24m) re-enables eyes/teeth/claws alongside the single primary shadow caster
    camera.position.set(trex.x, 2, trex.z - 24);
    entities.sync(snap, 0.35, false);
    expect(Array.from(activeCasters).filter((n) => n.includes(`primal-${trex.id}`))).toHaveLength(
      1,
    );
    expect(rexEye?.isEnabled()).toBe(true);
    expect(rexTeeth?.isEnabled()).toBe(true);
    expect(rexClaw?.isEnabled()).toBe(true);

    // Mounted dino keeps micro-detail visible even far from camera (55m > 30m)
    camera.position.set(trex.x, 2, trex.z - 55);
    entities.sync({ ...snap, player: { ...snap.player, mountedDinoId: trex.id } }, 0.4, true);
    expect(Array.from(activeCasters).filter((n) => n.includes(`primal-${trex.id}`))).toHaveLength(
      1,
    );
    expect(rexEye?.isEnabled()).toBe(true);
    expect(rexTeeth?.isEnabled()).toBe(true);
    expect(rexClaw?.isEnabled()).toBe(true);

    entities.dispose();
    catalog.dispose();
    expect(activeCasters.size).toBe(0);
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });

  it("hides tamedCollar when saddled or mounted, tightens unsaddled Trike/Parasaur neck collars, sharpens diamond wrist codex bezel, and suppresses stray mounted tame rings", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("primal-cam", new Vector3(0, 2, -66), scene);
    const catalog = new PrimalModelCatalog(scene);
    const entities = new PrimalEntities3D(scene, camera, catalog);
    const sim = new PrimalSimulation(null);
    sim.startNewRun();
    sim.grantStarterKit();

    const baseSnap = sim.getSnapshot();
    const trike = baseSnap.dinos.find((d) => d.species === "trike") as DinoSnapshot;
    const parasaur = baseSnap.dinos.find((d) => d.species === "parasaur") as DinoSnapshot;
    camera.position.set(trike.x, 2, trike.z - 8);

    // 1. Unsaddled tamed Trike & Parasaur show tightened non-clipping neck collars
    const unsaddledSnap: PrimalSnapshot = {
      ...baseSnap,
      dinos: baseSnap.dinos.map((d) => {
        if (d.id === trike.id) {
          return { ...d, tamed: true, saddled: false };
        }
        if (d.id === parasaur.id) {
          return { ...d, x: trike.x + 4, z: trike.z, tamed: true, saddled: false };
        }
        return d;
      }),
    };
    entities.sync(unsaddledSnap, 0.1, false);

    const trikeCollar = scene.getMeshByName(`primal-dino-collar-${trike.id}`);
    const parasaurCollar = scene.getMeshByName(`primal-dino-collar-${parasaur.id}`);
    expect(trikeCollar?.isEnabled()).toBe(true);
    expect(trikeCollar?.position.y).toBeCloseTo(1.48, 2);
    expect(trikeCollar?.position.z).toBeCloseTo(1.18, 2);
    expect(trikeCollar?.scaling.x).toBeCloseTo(0.64, 2);
    expect(trikeCollar?.rotation.x).toBeCloseTo(0.35, 2);

    expect(parasaurCollar?.isEnabled()).toBe(true);
    expect(parasaurCollar?.position.y).toBeCloseTo(1.54, 2);
    expect(parasaurCollar?.position.z).toBeCloseTo(0.96, 2);
    expect(parasaurCollar?.scaling.x).toBeCloseTo(0.42, 2);
    expect(parasaurCollar?.rotation.x).toBeCloseTo(0.42, 2);

    // 2. Saddling Trike immediately hides tamedCollar (zero belly/saddle clipping)
    const saddledSnap: PrimalSnapshot = {
      ...unsaddledSnap,
      dinos: unsaddledSnap.dinos.map((d) => (d.id === trike.id ? { ...d, saddled: true } : d)),
    };
    entities.sync(saddledSnap, 0.2, false);
    expect(trikeCollar?.isEnabled()).toBe(false);
    expect(parasaurCollar?.isEnabled()).toBe(true);

    // 3. Mounting even an unsaddled Parasaur hides tamedCollar, and dino-tamed skips stray ring beneath mount
    const mountedSnap: PrimalSnapshot = {
      ...unsaddledSnap,
      player: { ...unsaddledSnap.player, mountedDinoId: parasaur.id },
    };
    entities.sync(mountedSnap, 0.3, true);
    expect(parasaurCollar?.isEnabled()).toBe(false);

    entities.triggerEventVfx([{ type: "dino-tamed", species: "parasaur" }], mountedSnap);
    const activeRingsWhileMounted = scene.meshes.filter(
      (m) => m.name.startsWith("primal-vfx-ring-") && m.isEnabled(),
    );
    expect(activeRingsWhileMounted).toHaveLength(0);

    // 4. Unmounted dino-tamed spawns crisp ring that fades and disables within 0.8s
    entities.triggerEventVfx([{ type: "dino-tamed", species: "trike" }], unsaddledSnap);
    const activeRingsUnmounted = scene.meshes.filter(
      (m) => m.name.startsWith("primal-vfx-ring-") && m.isEnabled(),
    );
    expect(activeRingsUnmounted).toHaveLength(1);
    for (let step = 1; step <= 9; step += 1) {
      entities.sync(unsaddledSnap, 0.3 + step * 0.1, false);
    }
    expect(
      scene.meshes.filter((m) => m.name.startsWith("primal-vfx-ring-") && m.isEnabled()),
    ).toHaveLength(0);

    // 5. Left-wrist Wrist Codex has faceted diamond gunmetal bezel + metallic rim aligned to diamond axes
    const codexBezel = scene.getMeshByName("primal-vm-codex-bezel");
    const codexRim = scene.getMeshByName("primal-vm-codex-rim");
    const codexCrystal = scene.getMeshByName("primal-vm-codex-crystal");
    expect(codexBezel).not.toBeNull();
    expect(codexRim).not.toBeNull();
    expect(codexCrystal).not.toBeNull();
    expect(codexBezel?.rotation.y).toBeCloseTo(0, 4);
    expect(codexRim?.rotation.y).toBeCloseTo(0, 4);
    expect(codexCrystal?.rotation.y).toBeCloseTo(0, 4);

    // 6. Clean zero-leak disposal
    entities.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.textures.filter((t) => t.name.startsWith("primal-"))).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });

  it("computes subtle [0.65..1.25] PBR variant tints across all 11 species, filters hide vs accent meshes, tints textured PBR dinos via instanced buffers, and resyncs PBR source lights", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("primal-cam", new Vector3(0, 2, -66), scene);

    // 1. Verify computeDinoVariantTintColor4 bounds & variant-0 identity across all 11 species
    for (const species of ALL_DINO_SPECIES) {
      const v0 = computeDinoVariantTintColor4(species, 0);
      expect(v0.r).toBe(1);
      expect(v0.g).toBe(1);
      expect(v0.b).toBe(1);
      expect(v0.a).toBe(1);
      expect(computeDinoVariantTintColor4(species, 4)).toBe(v0);

      for (const variant of [1, 2, 3]) {
        const tint = computeDinoVariantTintColor4(species, variant);
        expect(tint.r).toBeGreaterThanOrEqual(0.65);
        expect(tint.r).toBeLessThanOrEqual(1.25);
        expect(tint.g).toBeGreaterThanOrEqual(0.65);
        expect(tint.g).toBeLessThanOrEqual(1.25);
        expect(tint.b).toBeGreaterThanOrEqual(0.65);
        expect(tint.b).toBeLessThanOrEqual(1.25);
        expect(tint.a).toBe(1);
        expect(tint.r !== 1 || tint.g !== 1 || tint.b !== 1).toBe(true);
        // Cached instance avoids per-frame allocations
        expect(computeDinoVariantTintColor4(species, variant)).toBe(tint);
      }
    }

    // 2. Verify isDinoHideMesh identifies all 11 species hide materials (PBR & Standard) and rejects accents
    const probeMesh = new Mesh("probe-mesh", scene);
    expect(isDinoHideMesh(probeMesh)).toBe(false);

    const hideMaterialNames = [
      "DodoFeathers",
      "DiloHideEmerald",
      "ParasaurHideJade",
      "TrikeHideTerracotta",
      "RaptorHideCrimson",
      "RexHideMossOlive",
      "PteraHideSlateTeal",
      "StegoHideOlive",
      "AnkyHideIronRust",
      "CarnoHideCrimson",
      "MegaHideSlateBlue",
      "MegaSharkSkin_pbr",
      "RexScalesPBR",
      "DodoPlumage",
      "DinoBodyPBR",
    ];
    for (let i = 0; i < hideMaterialNames.length; i += 1) {
      const name = hideMaterialNames[i] ?? "DinoHide";
      const mat = i % 2 === 0 ? new PBRMaterial(name, scene) : new StandardMaterial(name, scene);
      probeMesh.material = mat;
      expect(isDinoHideMesh(probeMesh)).toBe(true);
      mat.dispose();
    }

    const nonHideMaterialNames = [
      "DodoEyeDark",
      "DiloEyeAmber",
      "DiloTeethIvory",
      "RaptorClawIvory",
      "RaptorFeatherOrange",
      "PteraWingMembrane",
      "TrikeHornIvory",
      "AnkySpikeBone",
      "StegoThagomizerIvory",
      "DodoBeakAmber",
      "RexMouthCrimson",
      "MegaGillDark",
      "RexBellySage",
      "GlowHideMembrane",
    ];
    for (const name of nonHideMaterialNames) {
      const mat = new PBRMaterial(name, scene);
      probeMesh.material = mat;
      expect(isDinoHideMesh(probeMesh)).toBe(false);
      mat.dispose();
    }

    // Pure emissive / unlit materials are never tinted even if named "Hide"
    const unlitHide = new StandardMaterial("GlowHideUnlit", scene);
    unlitHide.disableLighting = true;
    probeMesh.material = unlitHide;
    expect(isDinoHideMesh(probeMesh)).toBe(false);
    unlitHide.dispose();

    const emissiveHide = new PBRMaterial("GlowingDinoHide", scene);
    emissiveHide.emissiveColor = new Color3(0.6, 0.9, 0.2);
    probeMesh.material = emissiveHide;
    expect(isDinoHideMesh(probeMesh)).toBe(false);
    emissiveHide.dispose();
    probeMesh.dispose();

    // 3. Verify instanced tinting over textured PBRMaterial (with albedoTexture) + Alpha Boss + resyncVariantLights
    const createdSourceMeshes: Mesh[] = [];
    const texturedPbrLoader = vi.fn((_source: string | ArrayBufferView, targetScene: Scene) => {
      const dummyPixels = new Uint8Array([
        180, 170, 150, 255, 160, 150, 130, 255, 170, 160, 140, 255, 150, 140, 120, 255,
      ]);
      const albedoTex = RawTexture.CreateRGBATexture(dummyPixels, 2, 2, targetScene, false, false);
      albedoTex.name = "mock-dino-albedo-tex";

      const hideMat = new PBRMaterial("RexHideMossOlive", targetScene);
      hideMat.albedoColor = new Color3(1, 1, 1);
      hideMat.albedoTexture = albedoTex;
      hideMat.maxSimultaneousLights = 2;
      hideMat.freeze();

      const clawMat = new PBRMaterial("RaptorClawIvory", targetScene);
      clawMat.albedoColor = Color3.FromHexString("#f2e8cc");
      const membraneMat = new PBRMaterial("PteraWingMembrane", targetScene);
      membraneMat.albedoColor = Color3.FromHexString("#c28c4e");
      const eyeMat = new PBRMaterial("RexEyeFieryAmber", targetScene);
      eyeMat.emissiveColor = Color3.FromHexString("#ffa628");

      const srcHide = new Mesh("src_Dino_Body_hide", targetScene);
      srcHide.material = hideMat;
      srcHide.setEnabled(false);
      targetScene.removeMesh(srcHide);

      const srcClaw = new Mesh("src_Dino_Head_claw", targetScene);
      srcClaw.material = clawMat;
      srcClaw.setEnabled(false);
      targetScene.removeMesh(srcClaw);

      const srcMembrane = new Mesh("src_Dino_WingL_membrane", targetScene);
      srcMembrane.material = membraneMat;
      srcMembrane.setEnabled(false);
      targetScene.removeMesh(srcMembrane);

      const srcEye = new Mesh("src_Dino_Head_eye", targetScene);
      srcEye.material = eyeMat;
      srcEye.setEnabled(false);
      targetScene.removeMesh(srcEye);

      createdSourceMeshes.push(srcHide);

      const container = {
        materials: [hideMat, clawMat, membraneMat, eyeMat],
        meshes: [srcHide, srcClaw, srcMembrane, srcEye],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const rootNode = new TransformNode(nameFn("__root__"), targetScene);
          const bodyNode = new TransformNode(nameFn("Dino_Body"), targetScene);
          bodyNode.parent = rootNode;
          const hideInst = srcHide.createInstance(nameFn("Dino_Body_primitive0"));
          hideInst.parent = bodyNode;
          const clawInst = srcClaw.createInstance(nameFn("Dino_Head_claw"));
          clawInst.parent = bodyNode;
          const membraneInst = srcMembrane.createInstance(nameFn("Dino_WingL_membrane"));
          membraneInst.parent = bodyNode;
          const eyeInst = srcEye.createInstance(nameFn("Dino_Head_eye"));
          eyeInst.parent = bodyNode;
          const created: TransformNode[] = [
            rootNode,
            bodyNode,
            hideInst,
            clawInst,
            membraneInst,
            eyeInst,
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
          srcHide.dispose();
          srcClaw.dispose();
          srcMembrane.dispose();
          srcEye.dispose();
          hideMat.dispose();
          clawMat.dispose();
          membraneMat.dispose();
          eyeMat.dispose();
          albedoTex.dispose();
        },
      } as unknown as AssetContainer;
      return Promise.resolve(container);
    });

    const catalog = new PrimalModelCatalog(scene, { loader: texturedPbrLoader });
    const entities = new PrimalEntities3D(scene, camera, catalog);
    const sim = new PrimalSimulation(null);
    sim.startNewRun();
    entities.sync(sim.getSnapshot(), 0.1, false);

    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    entities.rebuildFromModels();
    const snap = sim.getSnapshot();
    const trex = snap.dinos.find((d) => d.species === "trex") as DinoSnapshot;
    const bossSnap: PrimalSnapshot = {
      ...snap,
      dinos: snap.dinos.map((d) => (d.id === trex.id ? { ...d, isBoss: true } : d)),
    };
    camera.position.set(trex.x, 2, trex.z - 12);
    entities.sync(bossSnap, 0.2, false);

    // Variant dino hide stays instanced with [0.65..1.25] Color4; claw/membrane/eye have no color buffer
    const dodoVariantHide = scene.meshes.find(
      (m) => m.name.includes("primal-dino-dodo-2") && m.name.includes("Dino_Body_primitive0"),
    ) as InstancedMesh | undefined;
    const dodoVariantClaw = scene.meshes.find(
      (m) => m.name.includes("primal-dino-dodo-2") && m.name.includes("Dino_Head_claw"),
    ) as InstancedMesh | undefined;
    const dodoVariantMembrane = scene.meshes.find(
      (m) => m.name.includes("primal-dino-dodo-2") && m.name.includes("Dino_WingL_membrane"),
    ) as InstancedMesh | undefined;
    const dodoVariantEye = scene.meshes.find(
      (m) => m.name.includes("primal-dino-dodo-2") && m.name.includes("Dino_Head_eye"),
    ) as InstancedMesh | undefined;

    expect(dodoVariantHide).toBeInstanceOf(InstancedMesh);
    const tintBuf = dodoVariantHide?.instancedBuffers["color"] as Color4 | undefined;
    expect(tintBuf).toBeInstanceOf(Color4);
    expect(tintBuf?.r).toBeGreaterThanOrEqual(0.65);
    expect(tintBuf?.r).toBeLessThanOrEqual(1.25);
    expect(tintBuf?.g).toBeGreaterThanOrEqual(0.65);
    expect(tintBuf?.g).toBeLessThanOrEqual(1.25);
    expect(tintBuf?.b).toBeGreaterThanOrEqual(0.65);
    expect(tintBuf?.b).toBeLessThanOrEqual(1.25);
    expect(dodoVariantClaw?.instancedBuffers).toBeUndefined();
    expect(dodoVariantMembrane?.instancedBuffers).toBeUndefined();
    expect(dodoVariantEye?.instancedBuffers).toBeUndefined();

    // Alpha Rex Boss keeps textured PBRMaterial albedoTexture with crimson multiplier & emissive glow
    const bossHide = scene.meshes.find(
      (m) => m.name.includes(`primal-${trex.id}`) && m.name.includes("Dino_Body_primitive0"),
    );
    expect(bossHide?.material).toBeInstanceOf(PBRMaterial);
    const bossMat = bossHide?.material as PBRMaterial;
    expect(bossMat.albedoTexture).not.toBeNull();
    expect(bossMat.albedoColor.r).toBeGreaterThan(1.0);
    expect(bossMat.emissiveColor.r).toBeGreaterThan(0.1);
    expect(bossMat.isFrozen).toBe(false);

    // resyncVariantLights() resyncs textured PBR source meshes and ensures unfrozen 4-light cap
    const campfireLight = new PointLight("mock-campfire-light", new Vector3(0, 1, -60), scene);
    const resyncSpy = vi.spyOn(createdSourceMeshes[0] as Mesh, "_resyncLightSource");
    entities.resyncVariantLights(campfireLight);
    expect(resyncSpy).toHaveBeenCalledWith(campfireLight);
    for (const src of createdSourceMeshes) {
      const m = src.material as PBRMaterial | null;
      if (m) {
        expect(m.maxSimultaneousLights).toBe(4);
      }
    }
    campfireLight.dispose();

    // 4. Verify 1P & 3P survivor procedural 128x128 albedo + normal micro-detail textures & clean disposal
    for (const matName of [
      "primal-survivor-skin-mat",
      "primal-survivor-cloth-mat",
      "primal-survivor-tunic-mat",
      "primal-tool-rawhide-mat",
      "primal-saddle-leather-mat",
      "primal-survivor-boot-mat",
    ]) {
      const mat = scene.getMaterialByName(matName) as StandardMaterial | null;
      expect(mat).toBeInstanceOf(StandardMaterial);
      expect(mat?.diffuseTexture).toBeInstanceOf(RawTexture);
      expect(mat?.bumpTexture).toBeInstanceOf(RawTexture);
      expect(mat?.diffuseTexture?.getSize().width).toBe(128);
      expect(mat?.bumpTexture?.getSize().width).toBe(128);
      expect(mat?.isFrozen).toBe(true);
      expect(mat?.maxSimultaneousLights).toBe(4);
    }

    // 1P right stitched leather wrist bracer & gunmetal bezel around bright cyan Wrist Codex
    expect(scene.getMeshByName("primal-vm-right-bracer")).not.toBeNull();
    const bezelMat = scene.getMaterialByName("primal-codex-bezel-mat") as StandardMaterial | null;
    expect(bezelMat?.specularPower).toBeGreaterThanOrEqual(50);
    const codexCyanMat = scene.getMaterialByName(
      "primal-codex-cyan-mat",
    ) as StandardMaterial | null;
    expect(codexCyanMat?.disableLighting).toBe(true);
    expect(codexCyanMat?.isFrozen).toBe(true);

    // 6 procedural survivor textures + 1 contact shadow + 1 breath bubble texture = 8 primal- textures before dispose
    const primalTexturesBefore = scene.textures.filter((t) => t.name.startsWith("primal-"));
    expect(primalTexturesBefore).toHaveLength(8);

    entities.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.textures.filter((t) => t.name.startsWith("primal-"))).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });

  it("disposes cloned PBRMaterial texture wrappers without leaking, deduplicates resyncVariantLights, poses two-handed tranq-bow grip, and builds sculpted 1P/3P/saddle & subtle boss ring", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("primal-cam", new Vector3(0, 2, -66), scene);

    const baseTextures: RawTexture[] = [];
    const multiMapPbrLoader = vi.fn((_source: string | ArrayBufferView, targetScene: Scene) => {
      const px = new Uint8Array([
        200, 180, 160, 255, 190, 170, 150, 255, 180, 160, 140, 255, 170, 150, 130, 255,
      ]);
      const albedoTex = RawTexture.CreateRGBATexture(px, 2, 2, targetScene, false, false);
      albedoTex.name = "base-pbr-albedo";
      const bumpTex = RawTexture.CreateRGBATexture(px, 2, 2, targetScene, false, false);
      bumpTex.name = "base-pbr-bump";
      const metallicTex = RawTexture.CreateRGBATexture(px, 2, 2, targetScene, false, false);
      metallicTex.name = "base-pbr-metallic";
      baseTextures.push(albedoTex, bumpTex, metallicTex);

      const hideMat = new PBRMaterial("RexHideMossOlive", targetScene);
      hideMat.albedoColor = new Color3(1, 1, 1);
      hideMat.albedoTexture = albedoTex;
      hideMat.bumpTexture = bumpTex;
      hideMat.metallicTexture = metallicTex;

      const srcHide = new Mesh("src_Dino_Body_hide", targetScene);
      srcHide.material = hideMat;
      srcHide.setEnabled(false);
      targetScene.removeMesh(srcHide);

      const container = {
        materials: [hideMat],
        meshes: [srcHide],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const rootNode = new TransformNode(nameFn("__root__"), targetScene);
          const bodyNode = new TransformNode(nameFn("Dino_Body"), targetScene);
          bodyNode.parent = rootNode;
          const hideInst = srcHide.createInstance(nameFn("Dino_Body_primitive0"));
          hideInst.parent = bodyNode;
          const created: TransformNode[] = [rootNode, bodyNode, hideInst];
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
          srcHide.dispose();
          hideMat.dispose(true, true);
        },
      } as unknown as AssetContainer;
      return Promise.resolve(container);
    });

    const baselineTextureCount = scene.textures.length;
    expect(baselineTextureCount).toBe(0);

    const catalog = new PrimalModelCatalog(scene, { loader: multiMapPbrLoader });
    const entities = new PrimalEntities3D(scene, camera, catalog);
    const sim = new PrimalSimulation(null);
    sim.startNewRun();
    sim.grantStarterKit();

    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    const baseSnap = sim.getSnapshot();
    const trex = baseSnap.dinos.find((d) => d.species === "trex") as DinoSnapshot;
    const trike = baseSnap.dinos.find((d) => d.species === "trike") as DinoSnapshot;
    camera.position.set(trex.x, 2, trex.z - 12);

    // 1. Trigger boss cloned PBRMaterial (with albedo, bump & metallic textures) + mounted contoured saddle
    const bossAndSaddleSnap: PrimalSnapshot = {
      ...baseSnap,
      dinos: baseSnap.dinos.map((d) => {
        if (d.id === trex.id) {
          return { ...d, isBoss: true };
        }
        if (d.id === trike.id) {
          return { ...d, x: trex.x + 5, z: trex.z, tamed: true, saddled: true };
        }
        return d;
      }),
      player: { ...baseSnap.player, selectedSlot: 0 },
    };
    entities.sync(bossAndSaddleSnap, 0.25, false, 0);

    const bossHide = scene.meshes.find(
      (m) => m.name.includes(`primal-${trex.id}`) && m.name.includes("Dino_Body_primitive0"),
    );
    expect(bossHide).toBeDefined();
    expect(bossHide?.material).toBeInstanceOf(PBRMaterial);
    const bossMat = bossHide?.material as PBRMaterial;
    expect(bossMat.albedoTexture).not.toBeNull();
    expect(bossMat.bumpTexture).not.toBeNull();
    expect(bossMat.metallicTexture).not.toBeNull();

    // Cloned PBRMaterial adds 3 cloned texture wrappers on top of catalog base textures + 8 primal textures
    const nonBrdfTextures = () => scene.textures.filter((t) => t !== scene.environmentBRDFTexture);
    expect(nonBrdfTextures()).toHaveLength(baseTextures.length + 8 + 3);

    // 2. Deduplicated resyncVariantLights() visits boss cloned hide mesh exactly ONCE (not twice!)
    const dynamicLight = new PointLight("mock-dedup-light", new Vector3(0, 2, 0), scene);
    const bossResyncSpy = vi.spyOn(bossHide as Mesh, "_resyncLightSource");
    entities.resyncVariantLights(dynamicLight);
    expect(bossResyncSpy).toHaveBeenCalledTimes(1);
    expect(bossResyncSpy).toHaveBeenCalledWith(dynamicLight);
    dynamicLight.dispose();

    // 3. Sculpted 1P hands, sleek dermal-flush Wrist Codex, and two-handed Tranq Bow grip
    const skinMat = scene.getMaterialByName("primal-survivor-skin-mat");
    for (const partName of [
      "primal-vm-left-knuckles",
      "primal-vm-left-fingers-tip",
      "primal-vm-left-thumb-base",
      "primal-vm-right-knuckles",
      "primal-vm-right-fingers",
      "primal-vm-right-fingers-tip",
      "primal-vm-right-thumb-base",
    ]) {
      const part = scene.getMeshByName(partName);
      expect(part).not.toBeNull();
      expect(part?.material).toBe(skinMat);
    }

    const codexCrystal = scene.getMeshByName("primal-vm-codex-crystal");
    expect(codexCrystal).not.toBeNull();
    const codexExtentY = codexCrystal?.getBoundingInfo().boundingBox.extendSize.y ?? 1;
    expect(codexExtentY).toBeLessThanOrEqual(0.008);

    const leftArm = scene.getTransformNodeByName("primal-vm-left-arm");
    expect(leftArm).not.toBeNull();
    const meleeLeftX = leftArm?.position.x ?? 0;
    expect(meleeLeftX).toBeLessThan(-0.25);

    const bowSnap: PrimalSnapshot = {
      ...bossAndSaddleSnap,
      hotbar: bossAndSaddleSnap.hotbar.map((slot, idx) =>
        idx === 3 ? { ...slot, itemId: "tranq-bow", unlocked: true, count: 12 } : slot,
      ),
      player: { ...bossAndSaddleSnap.player, selectedSlot: 3 },
    };
    entities.sync(bowSnap, 0.35, false, 0);
    expect(leftArm?.position.x ?? -1).toBeGreaterThan(-0.12);
    expect(leftArm?.position.z ?? 0).toBeGreaterThan(0.58);

    // 4. Upgraded contoured leather saddle & organic 3P survivor parts
    for (const saddlePart of [
      `primal-saddle-bolster-${trike.id}-l`,
      `primal-saddle-bolster-${trike.id}-r`,
      `primal-saddle-horn-${trike.id}`,
      `primal-saddle-bag-${trike.id}-l`,
      `primal-saddle-bag-${trike.id}-r`,
      `primal-saddle-clasp-${trike.id}-l`,
    ]) {
      expect(scene.getMeshByName(saddlePart)).toBeInstanceOf(InstancedMesh);
    }
    for (const tpPart of [
      "primal-3p-waist",
      "primal-3p-bandana",
      "primal-3p-hair-tail",
      "primal-3p-belt",
      "primal-3p-pack-pouch",
      "primal-3p-pack-strap-l",
      "primal-3p-pack-strap-r",
    ]) {
      expect(scene.getMeshByName(tpPart)).toBeInstanceOf(InstancedMesh);
    }

    // 5. Subtle translucent predator outer threat ring (no bright arcade red disc)
    const bossAuraMat = scene.getMaterialByName("primal-boss-aura-mat") as StandardMaterial | null;
    const bossAuraRing = scene.getMeshByName(`primal-boss-aura-${trex.id}`);
    expect(bossAuraMat?.alpha).toBeLessThanOrEqual(0.3);
    expect(bossAuraMat?.disableDepthWrite).toBe(true);
    expect(bossAuraMat?.backFaceCulling).toBe(true);
    expect(bossAuraRing?.scaling.y).toBeLessThanOrEqual(0.35);
    expect(bossAuraRing?.visibility).toBeLessThanOrEqual(0.55);

    // 6. Disposing entities frees cloned PBRMaterial texture wrappers while keeping catalog base textures intact
    entities.dispose();
    expect(nonBrdfTextures()).toHaveLength(baseTextures.length);
    for (const baseTex of baseTextures) {
      const internal = baseTex.getInternalTexture();
      expect(internal).not.toBeNull();
      expect(internal?._references).toBe(1);
    }

    // Disposing catalog returns scene.textures cleanly to baseline (0 non-BRDF textures)
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(nonBrdfTextures()).toHaveLength(baselineTextureCount);
    scene.dispose();
    engine.dispose();
  });

  it("avoids redundant light dirtying on continuous-enabled lights & tool swaps, poses 2H tranq-bow drawing hand cleanly, and seats tapered 3P survivor shoulders", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("primal-cam", new Vector3(0, 2, -66), scene);

    // 4 continuously-enabled scene lights (simulating Shard 2 intensity modulation without enable/disable toggles)
    const sunLight = new PointLight("mock-sun", new Vector3(0, 30, 0), scene);
    const hemiLight = new PointLight("mock-hemi", new Vector3(0, 20, 0), scene);
    const campfireLight = new PointLight("mock-campfire", new Vector3(2, 2, -60), scene);
    const torchLight = new PointLight("mock-torch", new Vector3(0, 2, -65), scene);
    campfireLight.intensity = 0;
    torchLight.intensity = 0;

    const loader = createArticulatedPbrMockLoader();
    const catalog = new PrimalModelCatalog(scene, { loader });
    const entities = new PrimalEntities3D(scene, camera, catalog);
    const sim = new PrimalSimulation(null);
    sim.startNewRun();
    sim.grantStarterKit();

    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    entities.rebuildFromModels();
    const baseSnap = sim.getSnapshot();
    entities.sync(baseSnap, 0.1, false, 0);

    // First resync binds any meshes missing lights; subsequent calls with unchanged enabled lights
    // MUST NOT call _resyncLightSources() or _markSubMeshesAsLightDirty()!
    entities.resyncVariantLights();

    const rightPalm = scene.getMeshByName("primal-vm-right-palm") as Mesh;
    const codexCrystal = scene.getMeshByName("primal-vm-codex-crystal") as Mesh;
    expect(rightPalm).not.toBeNull();
    expect(codexCrystal).not.toBeNull();

    const resyncAllSpy = vi.spyOn(rightPalm, "_resyncLightSources");
    const dirtySpy = vi.spyOn(rightPalm, "_markSubMeshesAsLightDirty");
    const unlitResyncSpy = vi.spyOn(codexCrystal, "_resyncLightSources");

    // Modulate torchLight intensity (simulating Torch equip/unequip) with lights continuously enabled
    torchLight.intensity = 1.1;
    entities.resyncVariantLights();
    entities.resyncVariantLights(torchLight);
    torchLight.intensity = 0;
    entities.resyncVariantLights();
    entities.resyncVariantLights(torchLight);

    expect(resyncAllSpy).not.toHaveBeenCalled();
    expect(dirtySpy).not.toHaveBeenCalled();
    expect(unlitResyncSpy).not.toHaveBeenCalled();

    // Even when a light toggles, in-scene meshes already synced by Babylon's Light.setEnabled()
    // are NOT redundantly dirtied a second time by resyncVariantLights()
    torchLight.setEnabled(false);
    dirtySpy.mockClear();
    entities.resyncVariantLights();
    expect(resyncAllSpy).not.toHaveBeenCalled();
    expect(dirtySpy).not.toHaveBeenCalled();
    expect(unlitResyncSpy).not.toHaveBeenCalled();

    // When a mesh's lightSources genuinely lacks an enabled light (e.g. an AssetContainer source
    // mesh loaded before a light enabled), resyncVariantLights() DOES resync it cleanly once
    rightPalm.lightSources.length = 0;
    entities.resyncVariantLights();
    expect(resyncAllSpy).toHaveBeenCalledTimes(1);
    expect(dirtySpy).toHaveBeenCalledTimes(1);

    torchLight.setEnabled(true);
    dirtySpy.mockClear();
    entities.resyncVariantLights(torchLight);
    expect(dirtySpy).not.toHaveBeenCalled();

    // Rapid tool swaps across Pick, Hatchet, Spear, Tranq Bow, Torch, Bola create zero meshes & zero light dirtying
    resyncAllSpy.mockClear();
    dirtySpy.mockClear();
    const meshCountBeforeSwaps = scene.meshes.length;
    const matCountBeforeSwaps = scene.materials.length;
    for (const slotIdx of [0, 1, 2, 3, 4, 6, 4, 3, 0]) {
      entities.sync(
        {
          ...baseSnap,
          player: { ...baseSnap.player, selectedSlot: slotIdx },
        },
        0.2 + slotIdx * 0.05,
        false,
        0,
      );
    }
    expect(scene.meshes).toHaveLength(meshCountBeforeSwaps);
    expect(scene.materials).toHaveLength(matCountBeforeSwaps);
    expect(resyncAllSpy).not.toHaveBeenCalled();
    expect(dirtySpy).not.toHaveBeenCalled();

    // 2H Tranq Bow right drawing hand: clean pinch/draw alignment, pulls back on draw, restores on swap
    const rightArmVisuals = scene.getTransformNodeByName("primal-vm-right-arm-visuals");
    const rightFingers = scene.getMeshByName("primal-vm-right-fingers");
    const rightFingersTip = scene.getMeshByName("primal-vm-right-fingers-tip");
    const rightThumb = scene.getMeshByName("primal-vm-right-thumb");
    expect(rightArmVisuals).not.toBeNull();
    expect(rightFingers).not.toBeNull();
    expect(rightFingersTip).not.toBeNull();
    expect(rightThumb).not.toBeNull();

    // Melee grip baseline (slot 0 = Stone Pick)
    expect(rightArmVisuals?.position.z).toBeCloseTo(0, 4);
    const meleeFingersZ = rightFingers?.position.z ?? 0;

    // Equip Tranq Bow (slot 3): right hand shifts cleanly to bowstring nock & separates upper/lower finger stacks
    const bowSnap: PrimalSnapshot = {
      ...baseSnap,
      hotbar: baseSnap.hotbar.map((slot, idx) =>
        idx === 3 ? { ...slot, itemId: "tranq-bow", unlocked: true, count: 12 } : slot,
      ),
      player: { ...baseSnap.player, selectedSlot: 3 },
    };
    entities.sync(bowSnap, 0.5, false, 0);
    const restArmZ = rightArmVisuals?.position.z ?? 0;
    expect(restArmZ).toBeLessThan(-0.04);
    expect(rightFingers?.position.z ?? 1).toBeLessThan(meleeFingersZ);
    // Upper draw fingers sit cleanly above lower curled fingers (no vertical overlapping cluster)
    expect((rightFingers?.position.y ?? 0) - (rightFingersTip?.position.y ?? 0)).toBeGreaterThan(
      0.02,
    );
    // Thumb anchors cleanly above draw fingers
    expect(rightThumb?.position.y ?? 0).toBeGreaterThan(rightFingers?.position.y ?? 0);

    // Full draw pulls right drawing hand rearward synchronously with the bowstring
    entities.sync(bowSnap, 0.6, false, 1);
    expect(rightArmVisuals?.position.z ?? 0).toBeLessThan(restArmZ - 0.1);

    // Swapping to Torch restores melee handle grip cleanly
    entities.sync(
      {
        ...bowSnap,
        player: { ...bowSnap.player, selectedSlot: 4 },
      },
      0.7,
      false,
      0,
    );
    expect(rightArmVisuals?.position.z).toBeCloseTo(0, 4);
    expect(rightFingers?.position.z).toBeCloseTo(meleeFingersZ, 4);

    // 3P Survivor tapered deltoid shoulders seated smoothly into torso & upper sleeves (no sphere bulge)
    const shoulderProto = scene.getMeshByName("primal-proto-survivor-shoulder") as Mesh | null;
    expect(shoulderProto).not.toBeNull();
    const protoExtents = shoulderProto?.getBoundingInfo().boundingBox.extendSize;
    expect(protoExtents?.y ?? 0).toBeGreaterThan((protoExtents?.x ?? 1) * 1.15);

    const shoulderL = scene.getMeshByName("primal-3p-shoulder-l");
    const shoulderR = scene.getMeshByName("primal-3p-shoulder-r");
    const armPivotR = scene.getTransformNodeByName("primal-3p-arm-r-pivot");
    expect(shoulderL).toBeInstanceOf(InstancedMesh);
    expect(shoulderR).toBeInstanceOf(InstancedMesh);
    expect(armPivotR?.position.x ?? 1).toBeLessThan(0.215);
    expect(shoulderR?.rotation.z ?? 0).toBeGreaterThan(0.12);
    expect(shoulderL?.rotation.z ?? 0).toBeLessThan(-0.12);

    // Zero-leak disposal
    entities.dispose();
    catalog.dispose();
    sunLight.dispose();
    hemiLight.dispose();
    campfireLight.dispose();
    torchLight.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.textures.filter((t) => t.name.startsWith("primal-"))).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });

  it("supports single-mesh Hunyuan3D KTX2 hero dinos & 1P tools with subtle [0.86..1.12] tinting, whole-body expressive locomotion, shadow selection, and anchor bow draw", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("primal-cam", new Vector3(0, 2, -66), scene);
    const activeCasters = new Set<string>();

    // 1. Verify subtle single-mesh tint range [0.86..1.12] & variant-0 pure white across all 11 species
    for (const species of ALL_DINO_SPECIES) {
      const v0 = computeDinoVariantTintColor4(species, 0, true);
      expect(v0.r).toBe(1);
      expect(v0.g).toBe(1);
      expect(v0.b).toBe(1);
      expect(v0.a).toBe(1);
      for (const variant of [1, 2, 3]) {
        const tint = computeDinoVariantTintColor4(species, variant, true);
        expect(tint.r).toBeGreaterThanOrEqual(0.86);
        expect(tint.r).toBeLessThanOrEqual(1.12);
        expect(tint.g).toBeGreaterThanOrEqual(0.86);
        expect(tint.g).toBeLessThanOrEqual(1.12);
        expect(tint.b).toBeGreaterThanOrEqual(0.86);
        expect(tint.b).toBeLessThanOrEqual(1.12);
        expect(tint.a).toBe(1);
        expect(tint.r !== 1 || tint.g !== 1 || tint.b !== 1).toBe(true);
      }
    }

    // 2. Verify isDinoHideMesh matches Hunyuan3D Material_0 / material_0 & single-mesh rigs while rejecting unlit/emissive
    const probe = new Mesh("Dino_Body", scene);
    for (const matName of ["Material_0", "material_0", "Material", "Hunyuan_0"]) {
      const mat = new PBRMaterial(matName, scene);
      probe.material = mat;
      expect(isDinoHideMesh(probe)).toBe(true);
      mat.dispose();
    }
    const customSingleMat = new PBRMaterial("SculptedAtlas_PBR", scene);
    probe.material = customSingleMat;
    expect(isDinoHideMesh(probe, true)).toBe(true);
    customSingleMat.unlit = true;
    expect(isDinoHideMesh(probe, true)).toBe(false);
    customSingleMat.dispose();
    probe.dispose();

    // 3. Single-mesh Hunyuan3D mock loader (1 mesh "Dino_Body", 1 textured PBRMaterial "Material_0", 0 animationGroups)
    const hunyuanSingleMeshLoader = vi.fn(
      (_source: string | ArrayBufferView, targetScene: Scene) => {
        const px = new Uint8Array([190, 175, 155, 255]);
        const albedoTex = RawTexture.CreateRGBATexture(px, 1, 1, targetScene, false, false);
        const ormTex = RawTexture.CreateRGBATexture(px, 1, 1, targetScene, false, false);
        const bumpTex = RawTexture.CreateRGBATexture(px, 1, 1, targetScene, false, false);

        const pbrMat = new PBRMaterial("Material_0", targetScene);
        pbrMat.albedoColor = new Color3(1, 1, 1);
        pbrMat.albedoTexture = albedoTex;
        pbrMat.metallicTexture = ormTex;
        pbrMat.bumpTexture = bumpTex;

        const sourceBody = new Mesh("src_Dino_Body", targetScene);
        sourceBody.material = pbrMat;
        sourceBody.setEnabled(false);
        targetScene.removeMesh(sourceBody);

        const container = {
          materials: [pbrMat],
          meshes: [sourceBody],
          instantiateModelsToScene: (nameFn: (n: string) => string) => {
            const rootNode = new TransformNode(nameFn("__root__"), targetScene);
            const bodyInst = sourceBody.createInstance(nameFn("Dino_Body"));
            bodyInst.parent = rootNode;
            return {
              rootNodes: [rootNode],
              animationGroups: [],
              dispose: () => {
                if (!bodyInst.isDisposed()) bodyInst.dispose();
                if (!rootNode.isDisposed()) rootNode.dispose();
              },
            };
          },
          dispose: () => {
            sourceBody.dispose();
            pbrMat.dispose(true, true);
          },
        } as unknown as AssetContainer;
        return Promise.resolve(container);
      },
    );

    const catalog = new PrimalModelCatalog(scene, { loader: hunyuanSingleMeshLoader });
    const entities = new PrimalEntities3D(scene, camera, catalog, {
      onAddShadowCaster: (m) => {
        activeCasters.add(m.name);
      },
      onRemoveShadowCaster: (m) => {
        activeCasters.delete(m.name);
      },
    });
    const sim = new PrimalSimulation(null);
    sim.startNewRun();
    sim.grantStarterKit();

    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    entities.rebuildFromModels();
    expect(entities.getCompiledToolCount()).toBe(14);

    const baseSnap = sim.getSnapshot();
    const trex = baseSnap.dinos.find((d) => d.species === "trex") as DinoSnapshot;
    const ptera = baseSnap.dinos.find((d) => d.species === "pteranodon") as DinoSnapshot;
    const mega = baseSnap.dinos.find((d) => d.species === "megalodon") as DinoSnapshot;
    const parasaur = baseSnap.dinos.find((d) => d.species === "parasaur") as DinoSnapshot;

    camera.position.set(0, 2, -30);

    // 4. Test Idle breathing + head-scan sway, Walk/Sprint bounce/lean/turn-bank, Pteranodon soaring, Megalodon swim
    const idleSnap: PrimalSnapshot = {
      ...baseSnap,
      dinos: baseSnap.dinos.map((d) => {
        if (d.id === trex.id)
          return { ...d, x: 0, z: -15, speed: 0, yaw: 0, attackTimer: 0, roarPulse: 0 };
        if (d.id === parasaur.id)
          return { ...d, x: 4, z: -15, speed: 6.5, yaw: 0.2, colorVariant: 1 };
        if (d.id === ptera.id) return { ...d, x: -5, z: -15, flying: true, speed: 10, yaw: 0.3 };
        if (d.id === mega.id) return { ...d, x: 8, z: -15, aquatic: true, speed: 6, yaw: 0 };
        return d;
      }),
    };
    entities.sync(idleSnap, 0.4, false);

    // Variant 0 dino (trex) keeps pure white (1,1,1,1); non-zero variant (parasaur) gets subtle [0.86..1.12]
    const rexMesh = scene.meshes.find(
      (m) => m.name.includes(`primal-${trex.id}`) && m.name.includes("Dino_Body"),
    ) as InstancedMesh | undefined;
    const paraMesh = scene.meshes.find(
      (m) => m.name.includes(`primal-${parasaur.id}`) && m.name.includes("Dino_Body"),
    ) as InstancedMesh | undefined;
    expect(rexMesh).toBeInstanceOf(InstancedMesh);
    expect(paraMesh).toBeInstanceOf(InstancedMesh);
    const paraTint = paraMesh?.instancedBuffers["color"] as Color4 | undefined;
    expect(paraTint).toBeInstanceOf(Color4);
    expect(paraTint?.r).toBeGreaterThanOrEqual(0.86);
    expect(paraTint?.r).toBeLessThanOrEqual(1.12);
    expect(paraTint?.g).toBeGreaterThanOrEqual(0.86);
    expect(paraTint?.g).toBeLessThanOrEqual(1.12);
    expect(paraTint?.b).toBeGreaterThanOrEqual(0.86);
    expect(paraTint?.b).toBeLessThanOrEqual(1.12);

    // Shadow caster cleanly selects the single Dino_Body mesh within <= 38m
    expect(
      Array.from(activeCasters).some(
        (n) => n.includes(`primal-${trex.id}`) && n.includes("Dino_Body"),
      ),
    ).toBe(true);
    expect(
      Array.from(activeCasters).some(
        (n) => n.includes(`primal-${parasaur.id}`) && n.includes("Dino_Body"),
      ),
    ).toBe(true);

    const rexPivot = scene.getTransformNodeByName(`primal-dino-pivot-${trex.id}`);
    const paraPivot = scene.getTransformNodeByName(`primal-dino-pivot-${parasaur.id}`);
    const pteraPivot = scene.getTransformNodeByName(`primal-dino-pivot-${ptera.id}`);
    const megaPivot = scene.getTransformNodeByName(`primal-dino-pivot-${mega.id}`);

    // Idle T-Rex: organic breathing scale pulse (within 1 ± 0.015) + gentle yaw head-scan sway (<= 0.05 rad)
    expect(rexPivot?.scaling.y ?? 0).toBeGreaterThanOrEqual(0.985);
    expect(rexPivot?.scaling.y ?? 2).toBeLessThanOrEqual(1.015);
    expect(Math.abs(rexPivot?.rotation.y ?? 1)).toBeLessThanOrEqual(0.051);

    // Moving Parasaur with turn yaw change: bounce, forward lean, and hip + turn-bank roll
    const turningSnap: PrimalSnapshot = {
      ...idleSnap,
      dinos: idleSnap.dinos.map((d) =>
        d.id === parasaur.id ? { ...d, yaw: 0.55, speed: 7.5 } : d,
      ),
    };
    entities.sync(turningSnap, 0.5, false);
    expect(paraPivot?.position.y ?? -1).toBeGreaterThanOrEqual(0);
    expect(paraPivot?.rotation.x ?? 0).toBeGreaterThan(0.03);
    expect(Math.abs(paraPivot?.rotation.z ?? 0)).toBeGreaterThan(0.001);

    // Soaring Pteranodon & swimming Megalodon have non-zero expressive poses
    expect(Math.abs(pteraPivot?.rotation.z ?? 0)).toBeGreaterThan(0.001);
    expect(Math.abs(megaPivot?.rotation.y ?? 0)).toBeGreaterThan(0.001);

    // 5. Attack windup (rear up < -0.10 rad) -> forward strike lunge (> +0.15 rad) + scale recoil
    const windupSnap: PrimalSnapshot = {
      ...idleSnap,
      dinos: idleSnap.dinos.map((d) => (d.id === trex.id ? { ...d, attackTimer: 0.3 } : d)),
    };
    entities.sync(windupSnap, 0.6, false);
    expect(rexPivot?.rotation.x ?? 0).toBeLessThan(-0.12);

    const lungeSnap: PrimalSnapshot = {
      ...idleSnap,
      dinos: idleSnap.dinos.map((d) => (d.id === trex.id ? { ...d, attackTimer: 0.16 } : d)),
    };
    entities.sync(lungeSnap, 0.65, false);
    expect(rexPivot?.rotation.x ?? 0).toBeGreaterThan(0.15);
    expect(rexPivot?.scaling.z ?? 1).toBeGreaterThan(1.01);

    // 6. Unconscious (KO) smooth dramatic flank roll (~1.42 rad) + grounded flush + heavy breathing
    const koSnap: PrimalSnapshot = {
      ...idleSnap,
      dinos: idleSnap.dinos.map((d) =>
        d.id === trex.id ? { ...d, aiState: "unconscious" as const, attackTimer: 0 } : d,
      ),
    };
    for (let step = 1; step <= 18; step += 1) {
      entities.sync(koSnap, 0.65 + step * 0.08, false);
    }
    expect(Math.abs(rexPivot?.rotation.z ?? 0)).toBeCloseTo(1.42, 1);
    expect(rexPivot?.position.y ?? 0).toBeGreaterThan(0.3);

    // 7. Single-mesh Hunyuan3D 1P tools (stone-pick & tranq-bow) attach cleanly and support draw tension flex
    const pickSnap: PrimalSnapshot = {
      ...idleSnap,
      hotbar: idleSnap.hotbar.map((slot, idx) =>
        idx === 0
          ? { ...slot, itemId: "stone-pick", unlocked: true }
          : idx === 3
            ? { ...slot, itemId: "tranq-bow", unlocked: true, count: 10 }
            : slot,
      ),
      player: { ...idleSnap.player, selectedSlot: 0 },
    };
    entities.sync(pickSnap, 2.2, false, 0);
    expect(entities.getActiveViewmodelTool()).toBe("stone-pick");

    const bowSnap: PrimalSnapshot = {
      ...pickSnap,
      player: { ...pickSnap.player, selectedSlot: 3 },
    };
    entities.sync(bowSnap, 2.3, false, 0);
    const bowAnchor = scene.getTransformNodeByName("primal-vm-tool-tranq-bow");
    expect(bowAnchor?.position.z).toBeCloseTo(0, 4);
    expect(bowAnchor?.scaling.z).toBeCloseTo(1, 4);

    entities.sync(bowSnap, 2.4, false, 1);
    expect(bowAnchor?.position.z ?? 0).toBeLessThan(-0.02);
    expect(bowAnchor?.scaling.z ?? 1).toBeGreaterThan(1.04);

    // Swapping back to stone-pick resets tranq-bow anchor transform cleanly
    entities.sync(pickSnap, 2.5, false, 0);
    expect(bowAnchor?.position.z).toBeCloseTo(0, 4);
    expect(bowAnchor?.scaling.z).toBeCloseTo(1, 4);

    // Zero-leak disposal
    entities.dispose();
    catalog.dispose();
    expect(activeCasters.size).toBe(0);
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.textures.filter((t) => t !== scene.environmentBRDFTexture)).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });

  it("gives dinosaur PBR hides a dry matte response without clear coat, builds 3-card additive volumetric 1P/3P torch flames with rising embers, and layers plasma level-up/ascension pillar ribbons & motes", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    // 1. Direct unit test of applyDinoPbrScaleSheen() on matte, glossy, and pure emissive PBR materials
    const matteDinoMat = new PBRMaterial("test-dino-matte", scene);
    matteDinoMat.roughness = 0.92;
    matteDinoMat.environmentIntensity = 1.12;
    applyDinoPbrScaleSheen(matteDinoMat);
    expect(matteDinoMat.environmentIntensity).toBeCloseTo(1.05, 3);
    expect(matteDinoMat.roughness).toBeCloseTo(1.3, 3);
    expect(matteDinoMat.metallicF0Factor).toBeCloseTo(0.5, 3);
    expect(matteDinoMat.clearCoat.isEnabled).toBe(false);

    const glossyDinoMat = new PBRMaterial("test-dino-glossy", scene);
    glossyDinoMat.roughness = 0.18;
    glossyDinoMat.clearCoat.isEnabled = true;
    applyDinoPbrScaleSheen(glossyDinoMat);
    expect(glossyDinoMat.roughness).toBeCloseTo(1.3, 3);
    expect(glossyDinoMat.clearCoat.isEnabled).toBe(false);

    const emissiveMat = new PBRMaterial("test-pure-emissive", scene);
    emissiveMat.unlit = true;
    emissiveMat.roughness = 0.95;
    applyDinoPbrScaleSheen(emissiveMat);
    expect(emissiveMat.roughness).toBeCloseTo(0.95, 3);
    expect(emissiveMat.clearCoat.isEnabled).toBe(false);

    matteDinoMat.dispose();
    glossyDinoMat.dispose();
    emissiveMat.dispose();

    // 2. End-to-end verification in PrimalEntities3D: fallback -> compiled torch, 3P torch, dino PBR sheen, plasma pillar
    const camera = new UniversalCamera("primal-cam", new Vector3(0, 2, -66), scene);
    const loader = createArticulatedPbrMockLoader();
    const catalog = new PrimalModelCatalog(scene, { loader });
    const entities = new PrimalEntities3D(scene, camera, catalog);
    const sim = new PrimalSimulation(null);

    sim.startNewRun();
    sim.grantStarterKit();
    sim.selectHotbarSlot(4); // Torch

    // Fallback 1P torch has 1 merged 3-quad additive flame mesh (12 verts / 6 tris) + 1 batched 6-instance ThinInstance ember mesh
    expect(scene.getMeshByName("primal-vm-torch-fb-flame")).toBeNull();
    expect(scene.getMeshByName("primal-vm-torch-fb-flame-card-0")).toBeNull();
    expect(scene.getMeshByName("primal-vm-torch-fb-ember-0")).toBeNull();
    const fbFlame = scene.getMeshByName("primal-vm-torch-fb-flame-cards") as Mesh | null;
    const fbEmbers = scene.getMeshByName("primal-vm-torch-fb-embers") as Mesh | null;
    expect(fbFlame).toBeInstanceOf(Mesh);
    expect(fbFlame?.getTotalVertices()).toBe(12);
    expect(fbFlame?.getTotalIndices()).toBe(18);
    expect(fbFlame?.doNotSyncBoundingInfo).toBe(true);
    expect(fbEmbers).toBeInstanceOf(Mesh);
    expect(fbEmbers?.thinInstanceCount).toBe(6);
    expect(fbEmbers?.doNotSyncBoundingInfo).toBe(true);
    expect(fbEmbers?.material?.name).toBe("primal-vm-torch-ember-mat");

    const torchVolMat = fbFlame?.material as StandardMaterial | null;
    expect(torchVolMat?.alphaMode).toBe(Constants.ALPHA_ADD);
    expect(torchVolMat?.transparencyMode).toBe(2); // Material.MATERIAL_ALPHABLEND
    expect(torchVolMat?.disableDepthWrite).toBe(true);
    expect(torchVolMat?.backFaceCulling).toBe(false);
    expect(torchVolMat?.disableLighting).toBe(true);
    expect(torchVolMat?.emissiveColor.r).toBeCloseTo(1.0, 2);
    expect(torchVolMat?.emissiveColor.g).toBeCloseTo(0.88, 2);
    expect(torchVolMat?.emissiveColor.b).toBeCloseTo(0.72, 2);

    // 3P survivor torch uses 1 merged 2-quad additive crossed flame mesh (8 verts / 4 tris)
    expect(scene.getMeshByName("primal-3p-torch-flame-0")).toBeNull();
    const tpFlame = scene.getMeshByName("primal-3p-torch-flame") as Mesh | null;
    expect(tpFlame).toBeInstanceOf(Mesh);
    expect(tpFlame?.getTotalVertices()).toBe(8);
    expect(tpFlame?.getTotalIndices()).toBe(12);
    expect(tpFlame?.material).toBe(torchVolMat);

    // Upgrade to compiled .glb models -> hides TorchFlameOuter/Inner cones & mounts merged 3-quad flame + 6-instance embers
    entities.sync(sim.getSnapshot(), 0.1, false);
    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });
    entities.rebuildFromModels();

    expect(scene.getMeshByName("primal-vm-torch-fb-flame-cards")).toBeNull();
    expect(scene.getMeshByName("primal-vm-torch-fb-embers")).toBeNull();
    const compiledTorchCones = scene.meshes.filter(
      (m) => m.name.includes("primal-vm-torch-item") && m.name.includes("TorchFlame"),
    );
    expect(compiledTorchCones.length).toBeGreaterThanOrEqual(2);
    for (const cone of compiledTorchCones) {
      expect(cone.isEnabled()).toBe(false);
      expect(cone.isVisible).toBe(false);
    }

    const volFlame = scene.getMeshByName("primal-vm-torch-flame-cards") as Mesh | null;
    const volEmbers = scene.getMeshByName("primal-vm-torch-embers") as Mesh | null;
    expect(volFlame).toBeInstanceOf(Mesh);
    expect(volFlame?.getTotalVertices()).toBe(12);
    expect(volFlame?.getTotalIndices()).toBe(18);
    expect(volEmbers).toBeInstanceOf(Mesh);
    expect(volEmbers?.thinInstanceCount).toBe(6);
    expect(volEmbers?.doNotSyncBoundingInfo).toBe(true);
    // A mesh with an unsynced bounding box is frustum-culled unless it is always active
    expect(volFlame?.alwaysSelectAsActiveMesh).toBe(true);
    expect(tpFlame?.isDisposed()).toBe(false);
    expect(tpFlame?.parent?.name).toBe("primal-3p-torch-item_root");

    // Animate 1P torch flicker/sway & rising ThinInstance ember motion across two ticks
    const rawEmberStorage: unknown = volEmbers
      ? Reflect.get(volEmbers, "_thinInstanceDataStorage")
      : null;
    const emberBuf: unknown =
      typeof rawEmberStorage === "object" && rawEmberStorage !== null
        ? Reflect.get(rawEmberStorage, "matrixData")
        : null;
    expect(emberBuf).toBeInstanceOf(Float32Array);
    entities.sync(sim.getSnapshot(), 0.25, false);
    const emberY1 = emberBuf instanceof Float32Array ? (emberBuf[13] ?? 0) : 0;
    const flameScaleY1 = volFlame?.scaling.y ?? 0;
    entities.sync(sim.getSnapshot(), 0.55, false);
    const emberY2 = emberBuf instanceof Float32Array ? (emberBuf[13] ?? 0) : 0;
    expect(emberY2).not.toBeCloseTo(emberY1, 3);
    expect(volFlame?.scaling.y).not.toBeCloseTo(flameScaleY1, 3);

    // Animate 3P torch flame in third-person camera mode
    const tpSnap: PrimalSnapshot = {
      ...sim.getSnapshot(),
      player: { ...sim.getSnapshot().player, cameraView: "third-person" },
    };
    entities.sync(tpSnap, 0.7, false);
    const tpScaleY1 = tpFlame?.scaling.y ?? 0;
    entities.sync(tpSnap, 0.95, false);
    expect(tpFlame?.scaling.y).not.toBeCloseTo(tpScaleY1, 3);

    // Water puts the flame out in both views and it relights on surfacing
    entities.sync({ ...tpSnap, player: { ...tpSnap.player, underwater: true } }, 0.96, false);
    expect(volFlame?.isEnabled(false) && volFlame.parent?.isEnabled(false)).toBe(false);
    expect(tpFlame?.isEnabled(false)).toBe(false);
    entities.sync(tpSnap, 0.97, false);
    expect(volFlame?.parent?.isEnabled(false)).toBe(true);
    expect(tpFlame?.isEnabled(false)).toBe(true);

    // When zero grounded dinos are visible (empty dinos list), batched contact shadow hides cleanly
    entities.sync({ ...sim.getSnapshot(), dinos: [] }, 1.0, false);
    const emptyShadows = scene.getMeshByName("primal-dino-contact-shadows") as Mesh | null;
    expect(emptyShadows?.thinInstanceCount).toBe(0);
    expect(emptyShadows?.isVisible).toBe(false);

    // Compiled dinosaur PBR material reads as dry hide: rough, low reflectance, no clear coat
    const compiledDinoMesh = scene.meshes.find(
      (m) => m.name.includes("primal-dino-") && m.name.includes("Dino_Body_primitive0"),
    );
    const compiledDinoMat = compiledDinoMesh?.material as PBRMaterial | null;
    expect(compiledDinoMat).toBeInstanceOf(PBRMaterial);
    expect(compiledDinoMat?.environmentIntensity).toBeCloseTo(1.05, 2);
    expect(compiledDinoMat?.roughness).toBeCloseTo(1.3, 2);
    expect(compiledDinoMat?.clearCoat.isEnabled).toBe(false);

    // Level-Up & Ascension volumetric plasma pillar (4 crossed additive ribbons + 14 rising motes)
    const ribbon0 = scene.getMeshByName("primal-level-up-ribbon-0");
    const ribbon3 = scene.getMeshByName("primal-level-up-ribbon-3");
    const mote0 = scene.getMeshByName("primal-level-up-mote-0");
    const mote13 = scene.getMeshByName("primal-level-up-mote-13");
    expect(ribbon0).not.toBeNull();
    expect(ribbon3).not.toBeNull();
    expect(mote0).not.toBeNull();
    expect(mote13).not.toBeNull();

    const snap = sim.getSnapshot();
    const levelEvent: SimEvent[] = [{ type: "level-up", level: 2 }];
    entities.triggerEventVfx(levelEvent, snap);
    expect(ribbon0?.material?.name).toBe("primal-level-beam-ribbon-mat");
    expect((ribbon0?.material as StandardMaterial | null)?.alphaMode).toBe(Constants.ALPHA_ADD);
    entities.sync(snap, 1.05, false);
    const moteY1 = mote0?.position.y ?? 0;
    entities.sync(snap, 1.25, false);
    expect(mote0?.position.y).not.toBeCloseTo(moteY1, 2);

    const ascEvent: SimEvent[] = [{ type: "ascension" }];
    entities.triggerEventVfx(ascEvent, snap);
    expect(ribbon0?.material?.name).toBe("primal-ascension-beam-ribbon-mat");
    expect(mote0?.material?.name).toBe("primal-ascension-beam-mote-mat");

    // Zero-leak disposal across all new volumetric meshes, materials, and textures
    entities.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.textures.filter((t) => t !== scene.environmentBRDFTexture)).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });

  it("drives skeletal Idle/Walk/Attack AnimationGroups with zero terrestrial hopping, speed-scaled Walk, phase stagger, and stops clips on KO/carcass/cull", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("primal-cam", new Vector3(0, 2, -28), scene);

    interface MockSkeletalClip {
      name: string;
      from: number;
      to: number;
      speedRatio: number;
      isPlaying: boolean;
      enableBlending: boolean | null;
      blendingSpeed: number | null;
      start: ReturnType<typeof vi.fn>;
      stop: ReturnType<typeof vi.fn>;
      goToFrame: ReturnType<typeof vi.fn>;
      dispose: ReturnType<typeof vi.fn>;
    }

    const clipsByPrefix = new Map<
      string,
      { idle: MockSkeletalClip; walk: MockSkeletalClip; attack: MockSkeletalClip }
    >();

    const makeClip = (name: string): MockSkeletalClip => {
      const clip: MockSkeletalClip = {
        name,
        from: 0,
        to: 24,
        speedRatio: 1,
        isPlaying: false,
        enableBlending: false,
        blendingSpeed: 0,
        start: vi.fn(() => {
          clip.isPlaying = true;
        }),
        stop: vi.fn(() => {
          clip.isPlaying = false;
        }),
        goToFrame: vi.fn(),
        dispose: vi.fn(),
      };
      return clip;
    };

    const skeletalDinoLoader = vi.fn((_source: string | ArrayBufferView, targetScene: Scene) => {
      const mat = new PBRMaterial("Material_0", targetScene);
      mat.albedoColor = new Color3(1, 1, 1);

      const container = {
        materials: [mat],
        meshes: [],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const rootNode = new TransformNode(nameFn("__root__"), targetScene);
          const bodyMesh = new Mesh(nameFn("Dino_Body"), targetScene);
          bodyMesh.material = mat;
          bodyMesh.parent = rootNode;

          const idle = makeClip(nameFn("Idle"));
          // Exercise both Babylon's "Clone of <Clip>" and `${prefix}_<Clip>` naming patterns
          const walk = makeClip("Clone of Walk");
          const attack = makeClip(nameFn("Attack"));
          const mockSkeleton = {
            name: nameFn("Armature"),
            dispose: vi.fn(),
          };
          const prefixKey = nameFn("").replace(/_$/, "");
          clipsByPrefix.set(prefixKey, { idle, walk, attack });

          return {
            rootNodes: [rootNode],
            animationGroups: [idle, walk, attack],
            skeletons: [mockSkeleton],
            dispose: () => {
              idle.dispose();
              walk.dispose();
              attack.dispose();
              mockSkeleton.dispose();
              if (!bodyMesh.isDisposed()) bodyMesh.dispose();
              if (!rootNode.isDisposed()) rootNode.dispose();
            },
          };
        },
        dispose: () => {
          mat.dispose();
        },
      } as unknown as AssetContainer;
      return Promise.resolve(container);
    });

    const catalog = new PrimalModelCatalog(scene, { loader: skeletalDinoLoader });
    const entities = new PrimalEntities3D(scene, camera, catalog);
    const sim = new PrimalSimulation(null);
    sim.startNewRun();

    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    const baseSnap = sim.getSnapshot();
    const trex = baseSnap.dinos.find((d) => d.species === "trex") as DinoSnapshot;
    const raptor = baseSnap.dinos.find((d) => d.species === "raptor") as DinoSnapshot;
    const trike = baseSnap.dinos.find((d) => d.species === "trike") as DinoSnapshot;
    const parasaur = baseSnap.dinos.find((d) => d.species === "parasaur") as DinoSnapshot;
    const ptera = baseSnap.dinos.find((d) => d.species === "pteranodon") as DinoSnapshot;
    const mega = baseSnap.dinos.find((d) => d.species === "megalodon") as DinoSnapshot;

    // 1. Stationary Idle + Walking Bipeds & Quadrupeds + Airborne Flyer + Swimming Aquatic
    const frame1Snap: PrimalSnapshot = {
      ...baseSnap,
      dinos: baseSnap.dinos.map((d) => {
        if (d.id === trex.id) {
          return { ...d, x: 0, z: -16, speed: 0, yaw: 0, attackTimer: 0, roarPulse: 0 };
        }
        if (d.id === raptor.id) {
          return { ...d, x: 4, z: -16, speed: 5.5, yaw: 0.1, attackTimer: 0, roarPulse: 0 };
        }
        if (d.id === trike.id) {
          return { ...d, x: -4, z: -16, speed: 4.5, yaw: 0, attackTimer: 0, roarPulse: 0 };
        }
        if (d.id === parasaur.id) {
          return { ...d, x: 7, z: -16, speed: 4.0, yaw: 0.2, attackTimer: 0, roarPulse: 0 };
        }
        if (d.id === ptera.id) {
          return { ...d, x: -7, z: -16, flying: true, speed: 9.0, yaw: 0 };
        }
        if (d.id === mega.id) {
          return { ...d, x: 10, z: -16, aquatic: true, speed: 5.0, yaw: 0 };
        }
        return { ...d, x: 400, z: 400, tamed: false, isBoss: false };
      }),
    };

    entities.sync(frame1Snap, 0.2, false);
    expect(entities.getRiggedDinoCount()).toBe(baseSnap.dinos.length);
    expect(entities.getActiveAnimationCount()).toBeGreaterThanOrEqual(6);

    const trexClips = clipsByPrefix.get(`primal-${trex.id}`);
    const raptorClips = clipsByPrefix.get(`primal-${raptor.id}`);
    const trikeClips = clipsByPrefix.get(`primal-${trike.id}`);
    const paraClips = clipsByPrefix.get(`primal-${parasaur.id}`);
    const pteraClips = clipsByPrefix.get(`primal-${ptera.id}`);
    const megaClips = clipsByPrefix.get(`primal-${mega.id}`);
    expect(trexClips).toBeDefined();
    expect(raptorClips).toBeDefined();
    expect(trikeClips).toBeDefined();
    expect(paraClips).toBeDefined();
    expect(pteraClips).toBeDefined();
    expect(megaClips).toBeDefined();

    // Blending configured on all matched clips
    expect(trexClips?.idle.enableBlending).toBe(true);
    expect(trexClips?.idle.blendingSpeed).toBeCloseTo(0.14, 3);
    expect(trexClips?.walk.enableBlending).toBe(true);
    expect(trexClips?.attack.enableBlending).toBe(true);

    // Stationary T-Rex plays Idle with phase stagger; walking raptor/trike/parasaur play Walk
    expect(trexClips?.idle.start).toHaveBeenCalledWith(true, 1.0);
    expect(trexClips?.idle.goToFrame).toHaveBeenCalledTimes(1);
    expect(trexClips?.walk.start).not.toHaveBeenCalled();
    expect(raptorClips?.walk.start).toHaveBeenCalledTimes(1);
    expect(trikeClips?.walk.start).toHaveBeenCalledTimes(1);
    expect(paraClips?.walk.start).toHaveBeenCalledTimes(1);
    expect(pteraClips?.walk.start).toHaveBeenCalledTimes(1);
    expect(megaClips?.walk.start).toHaveBeenCalledTimes(1);

    const rexPivot = scene.getTransformNodeByName(`primal-dino-pivot-${trex.id}`);
    const raptorPivot = scene.getTransformNodeByName(`primal-dino-pivot-${raptor.id}`);
    const trikePivot = scene.getTransformNodeByName(`primal-dino-pivot-${trike.id}`);
    const paraPivot = scene.getTransformNodeByName(`primal-dino-pivot-${parasaur.id}`);

    // ZERO rigid-mesh hopping across multiple walking frames for bipeds & quadrupeds
    const slowRaptorSpeedRatio = raptorClips?.walk.speedRatio ?? 0;
    for (let step = 1; step <= 6; step += 1) {
      const walkSnap: PrimalSnapshot = {
        ...frame1Snap,
        dinos: frame1Snap.dinos.map((d) => {
          if (d.id === trex.id) return { ...d, speed: 6.0, yaw: step * 0.08 };
          if (d.id === raptor.id) return { ...d, speed: 12.0, yaw: step * 0.1 };
          if (d.id === trike.id) return { ...d, speed: 6.5, yaw: -step * 0.05 };
          if (d.id === parasaur.id) return { ...d, speed: 7.0, yaw: step * 0.06 };
          return d;
        }),
      };
      entities.sync(walkSnap, 0.2 + step * 0.08, false);
      expect(rexPivot?.position.y).toBe(0);
      expect(raptorPivot?.position.y).toBe(0);
      expect(trikePivot?.position.y).toBe(0);
      expect(paraPivot?.position.y).toBe(0);
    }

    // Walk speedRatio dynamically scales upward when speed increases
    expect(raptorClips?.walk.speedRatio ?? 0).toBeGreaterThan(slowRaptorSpeedRatio);
    // T-Rex switched cleanly from Idle -> Walk (stopping Idle)
    expect(trexClips?.idle.stop).toHaveBeenCalled();
    expect(trexClips?.walk.start).toHaveBeenCalledTimes(1);

    // Grounded Pteranodon keeps zero hop as well
    const groundedPteraSnap: PrimalSnapshot = {
      ...frame1Snap,
      dinos: frame1Snap.dinos.map((d) =>
        d.id === ptera.id ? { ...d, flying: false, speed: 2.0 } : d,
      ),
    };
    entities.sync(groundedPteraSnap, 0.85, false);
    const pteraPivot = scene.getTransformNodeByName(`primal-dino-pivot-${ptera.id}`);
    expect(pteraPivot?.position.y).toBe(0);

    // 2. Attack & Roar trigger Attack clip cleanly, and consecutive non-looping attacks replay
    //    when animAttack finishes (!isPlaying) while attackTimer > 0.02
    const attackSnap: PrimalSnapshot = {
      ...frame1Snap,
      dinos: frame1Snap.dinos.map((d) => {
        if (d.id === trex.id)
          return { ...d, aiState: "chase" as const, attackTimer: 0.35, speed: 0 };
        if (d.id === trike.id) return { ...d, roarPulse: 0.6, speed: 0 };
        return d;
      }),
    };
    entities.sync(attackSnap, 0.95, false);
    expect(trexClips?.attack.start).toHaveBeenCalledTimes(1);
    const swingRatio = computeDinoAttackSpeedRatio(0.35);
    expect(trexClips?.attack.start).toHaveBeenLastCalledWith(false, swingRatio);
    expect(trexClips?.walk.stop).toHaveBeenCalled();
    expect(trikeClips?.attack.start).toHaveBeenCalledTimes(1);
    expect(trikeClips?.walk.stop).toHaveBeenCalled();

    // While attack clip is still playing, staying in attack does not redundantly restart it
    entities.sync(attackSnap, 0.98, false);
    expect(trexClips?.attack.start).toHaveBeenCalledTimes(1);

    // Once the non-looping attack clip completes (!isPlaying) while attackTimer > 0.02, it replays cleanly
    if (trexClips) {
      trexClips.attack.isPlaying = false;
    }
    entities.sync(attackSnap, 1.01, false);
    expect(trexClips?.attack.start).toHaveBeenCalledTimes(2);
    expect(trexClips?.attack.start).toHaveBeenLastCalledWith(false, swingRatio);

    // 3. Unconscious, Carcass, and Distance-Culled immediately stop all clips
    trexClips?.attack.stop.mockClear();
    raptorClips?.walk.stop.mockClear();
    trikeClips?.attack.stop.mockClear();

    const stoppedSnap: PrimalSnapshot = {
      ...attackSnap,
      dinos: attackSnap.dinos.map((d) => {
        if (d.id === trex.id) {
          return { ...d, aiState: "unconscious" as const, attackTimer: 0, speed: 0 };
        }
        if (d.id === raptor.id) {
          return { ...d, aiState: "dead" as const, hp: 0, carcassRemaining: 0.8, speed: 0 };
        }
        if (d.id === trike.id) {
          return { ...d, x: 450, z: 450, roarPulse: 0, speed: 0 };
        }
        return d;
      }),
    };
    entities.sync(stoppedSnap, 1.05, false);
    expect(trexClips?.attack.stop).toHaveBeenCalled();
    expect(raptorClips?.walk.stop).toHaveBeenCalled();
    expect(trikeClips?.attack.stop).toHaveBeenCalled();

    // Advance KO roll and verify unconscious side-roll & carcass slump still work
    for (let s = 1; s <= 15; s += 1) {
      entities.sync(stoppedSnap, 1.05 + s * 0.08, false);
    }
    expect(Math.abs(rexPivot?.rotation.z ?? 0)).toBeCloseTo(1.42, 1);
    expect(Math.abs(raptorPivot?.rotation.z ?? 0)).toBeCloseTo(1.48, 1);

    entities.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });

  it("supports deferBuild progressive staging, shared VFX texture reuse without double-disposal, and shader warmup viewmodel visibility", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("primal-cam", new Vector3(0, 2, -66), scene);
    const loader = createArticulatedPbrMockLoader();
    const catalog = new PrimalModelCatalog(scene, { loader, autoLoad: false });
    const sim = new PrimalSimulation(null);

    // 1. deferBuild: true creates ZERO meshes/materials/textures in constructor and disposes safely pre-build
    const earlyDisposed = new PrimalEntities3D(scene, camera, catalog, { deferBuild: true });
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.textures.filter((t) => t.name.startsWith("primal-"))).toHaveLength(0);
    expect(earlyDisposed.isViewmodelVisible()).toBe(false);
    expect(earlyDisposed.isThirdPersonSurvivorVisible()).toBe(false);
    expect(earlyDisposed.getRiggedDinoCount()).toBe(0);
    expect(earlyDisposed.getCompiledToolCount()).toBe(0);
    // Safe no-ops before buildBaseResources()
    earlyDisposed.sync(sim.getSnapshot(), 0.1, false);
    earlyDisposed.triggerEventVfx([{ type: "level-up", level: 2 }], sim.getSnapshot());
    earlyDisposed.rebuildDinoModelsFromCatalog();
    earlyDisposed.rebuildToolModelsFromCatalog();
    earlyDisposed.finalizeModelRebuild();
    earlyDisposed.resyncVariantLights();
    earlyDisposed.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);

    // 2. Staged build with shared VFX textures from WorldBuilder
    const sharedFlame = new Texture(null, scene);
    sharedFlame.name = "world-shared-flame";
    const sharedBeam = new Texture(null, scene);
    sharedBeam.name = "world-shared-beam";
    const flameDisposeSpy = vi.spyOn(sharedFlame, "dispose");
    const beamDisposeSpy = vi.spyOn(sharedBeam, "dispose");

    const entities = new PrimalEntities3D(scene, camera, catalog, { deferBuild: true });
    entities.setSharedVfxTextures(sharedFlame, sharedBeam);
    entities.buildBaseResources();
    // Idempotent second call creates zero duplicates
    const meshCountAfterBuild = scene.meshes.length;
    const matCountAfterBuild = scene.materials.length;
    entities.buildBaseResources();
    expect(scene.meshes).toHaveLength(meshCountAfterBuild);
    expect(scene.materials).toHaveLength(matCountAfterBuild);

    const torchMat = scene.getMaterialByName("primal-vm-torch-flame-mat") as StandardMaterial;
    const levelRibbonMat = scene.getMaterialByName(
      "primal-level-beam-ribbon-mat",
    ) as StandardMaterial;
    const ascRibbonMat = scene.getMaterialByName(
      "primal-ascension-beam-ribbon-mat",
    ) as StandardMaterial;
    expect(torchMat.diffuseTexture).toBe(sharedFlame);
    expect(levelRibbonMat.diffuseTexture).toBe(sharedBeam);
    expect(ascRibbonMat.diffuseTexture).toBe(sharedBeam);

    // 3. Stage 2 sync on title hides viewmodel; Stage 4 staged rebuild upgrades dinos & tools separately
    const titleSnap = sim.getSnapshot();
    entities.sync(titleSnap, 0.05, true);
    expect(entities.isViewmodelVisible()).toBe(false);
    expect(entities.getCompiledToolCount()).toBe(0);

    expect(entities.upgradeLoadedModel("crossbow")).toBe(false);
    await catalog.loadProgressive({ batchSize: 12 });
    expect(entities.upgradeLoadedModel("survivor")).toBe(true);
    expect(entities.upgradeLoadedModel("crossbow")).toBe(true);
    expect(entities.getCompiledToolCount()).toBe(1);
    entities.rebuildDinoModelsFromCatalog();
    entities.rebuildToolModelsFromCatalog();
    expect(entities.getCompiledToolCount()).toBe(14);
    entities.finalizeModelRebuild();
    expect(scene.materials.filter((m) => m.name.startsWith("primal-dino-hide-"))).toHaveLength(0);

    // 4. Stage 5 shader warmup reveals 1P viewmodel & ALL tool anchors even on Title screen, then restores
    const pickAnchor = scene.getTransformNodeByName("primal-vm-tool-stone-pick");
    const bowAnchor = scene.getTransformNodeByName("primal-vm-tool-tranq-bow");
    const torchAnchor = scene.getTransformNodeByName("primal-vm-tool-torch");
    expect(pickAnchor?.isEnabled()).toBe(false);
    expect(bowAnchor?.isEnabled()).toBe(false);
    expect(torchAnchor?.isEnabled()).toBe(false);

    entities.setShaderWarmupViewmodelVisible(true);
    expect(entities.isViewmodelVisible()).toBe(true);
    expect(pickAnchor?.isEnabled()).toBe(true);
    expect(bowAnchor?.isEnabled()).toBe(true);
    expect(torchAnchor?.isEnabled()).toBe(true);

    // Remains visible across sync(titleSnap, ..., hideViewmodel = true) while warmup is active
    entities.sync(titleSnap, 0.1, true);
    expect(entities.isViewmodelVisible()).toBe(true);
    expect(torchAnchor?.isEnabled()).toBe(true);

    entities.setShaderWarmupViewmodelVisible(false);
    expect(entities.isViewmodelVisible()).toBe(false);
    expect(pickAnchor?.isEnabled()).toBe(false);
    expect(bowAnchor?.isEnabled()).toBe(false);
    expect(torchAnchor?.isEnabled()).toBe(false);

    // 5. Shared skyBeamTex.vOffset is NEVER mutated by stepLevelUpPillar() when owned externally
    sharedBeam.vOffset = 0.42;
    entities.triggerEventVfx([{ type: "level-up", level: 3 }], titleSnap);
    entities.sync(titleSnap, 0.2, false);
    expect(sharedBeam.vOffset).toBe(0.42);

    // 6. Updating shared textures post-build rebinds materials cleanly & dispose() NEVER disposes shared textures
    const sharedFlame2 = new Texture(null, scene);
    sharedFlame2.name = "world-shared-flame-2";
    const sharedBeam2 = new Texture(null, scene);
    sharedBeam2.name = "world-shared-beam-2";
    const flame2DisposeSpy = vi.spyOn(sharedFlame2, "dispose");
    const beam2DisposeSpy = vi.spyOn(sharedBeam2, "dispose");
    entities.setSharedVfxTextures(sharedFlame2, sharedBeam2);
    expect(torchMat.diffuseTexture).toBe(sharedFlame2);
    expect(levelRibbonMat.diffuseTexture).toBe(sharedBeam2);
    expect(ascRibbonMat.diffuseTexture).toBe(sharedBeam2);

    entities.dispose();
    expect(flameDisposeSpy).not.toHaveBeenCalled();
    expect(beamDisposeSpy).not.toHaveBeenCalled();
    expect(flame2DisposeSpy).not.toHaveBeenCalled();
    expect(beam2DisposeSpy).not.toHaveBeenCalled();

    // Clean up external textures & catalog -> zero leaks
    sharedFlame.dispose();
    sharedBeam.dispose();
    sharedFlame2.dispose();
    sharedBeam2.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.textures.filter((t) => t !== scene.environmentBRDFTexture)).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });

  it("upgrades 1P hands to compiled survivor-hands (flip wrapper, grip/bow toggle, CodexCrystal pulse), upgrades 3P & mounted survivor with 6 skeletal clips + Hand_R tool anchor, covers Stage 5 warmup, and disposes cleanly", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("primal-cam", new Vector3(0, 2, -66), scene);
    const sunLight = new PointLight("mock-sun", new Vector3(0, 30, 0), scene);
    const activeCasters = new Set<string>();

    interface MockAnimClip {
      name: string;
      from: number;
      to: number;
      speedRatio: number;
      enableBlending: boolean;
      blendingSpeed: number;
      isPlaying: boolean;
      start: ReturnType<typeof vi.fn>;
      stop: ReturnType<typeof vi.fn>;
      goToFrame: ReturnType<typeof vi.fn>;
      dispose: ReturnType<typeof vi.fn>;
    }

    const survivorClipsByPrefix = new Map<string, Record<string, MockAnimClip>>();
    const makeAnimClip = (fullName: string): MockAnimClip => {
      const clip: MockAnimClip = {
        name: fullName,
        from: 0,
        to: 24,
        speedRatio: 1,
        enableBlending: false,
        blendingSpeed: 0.05,
        isPlaying: false,
        start: vi.fn((_loop?: boolean, speedRatio?: number) => {
          clip.isPlaying = true;
          if (typeof speedRatio === "number") {
            clip.speedRatio = speedRatio;
          }
        }),
        stop: vi.fn(() => {
          clip.isPlaying = false;
        }),
        goToFrame: vi.fn(),
        dispose: vi.fn(),
      };
      return clip;
    };

    const compiledSurvivorLoader = vi.fn((source: string | ArrayBufferView, targetScene: Scene) => {
      const srcStr = typeof source === "string" ? source : "buf";

      if (srcStr.includes("survivor-hands")) {
        const skinMat = new PBRMaterial("SurvivorSkinMat", targetScene);
        skinMat.albedoColor = new Color3(0.75, 0.56, 0.42);
        skinMat.maxSimultaneousLights = 2;
        const crystalMat = new PBRMaterial("CodexCrystalMat", targetScene);
        crystalMat.emissiveColor = new Color3(0.2, 0.95, 1.0);
        crystalMat.emissiveIntensity = 3.4;

        const container = {
          materials: [skinMat, crystalMat],
          meshes: [],
          instantiateModelsToScene: (nameFn: (n: string) => string) => {
            const gltfRoot = new TransformNode(nameFn("__root__"), targetScene);
            gltfRoot.rotationQuaternion = new Quaternion(0, 1, 0, 0);
            gltfRoot.scaling.set(1, 1, -1);

            const handLeft = new TransformNode(nameFn("SurvivorHandLeft"), targetScene);
            handLeft.position.set(0.187, 0, 0);
            handLeft.parent = gltfRoot;
            const leftPrim = new Mesh(nameFn("SurvivorHandLeft_primitive0"), targetScene);
            leftPrim.material = skinMat;
            leftPrim.isPickable = true;
            leftPrim.parent = handLeft;

            const codex = new Mesh(nameFn("CodexCrystal"), targetScene);
            codex.material = crystalMat;
            codex.position.set(-0.048, 0.05, 0.152);
            codex.isPickable = true;
            codex.parent = handLeft;

            const handRightGrip = new TransformNode(nameFn("SurvivorHandRightGrip"), targetScene);
            handRightGrip.position.set(0, 0, 0);
            handRightGrip.parent = gltfRoot;
            const gripPrim = new Mesh(nameFn("SurvivorHandRightGrip_primitive0"), targetScene);
            gripPrim.material = skinMat;
            gripPrim.isPickable = true;
            gripPrim.parent = handRightGrip;

            const handRightBow = new TransformNode(nameFn("SurvivorHandRightBow"), targetScene);
            handRightBow.position.set(-0.187, 0, 0);
            handRightBow.parent = gltfRoot;
            const bowPrim = new Mesh(nameFn("SurvivorHandRightBow_primitive0"), targetScene);
            bowPrim.material = skinMat;
            bowPrim.isPickable = true;
            bowPrim.parent = handRightBow;

            const created: TransformNode[] = [
              gltfRoot,
              handLeft,
              leftPrim,
              codex,
              handRightGrip,
              gripPrim,
              handRightBow,
              bowPrim,
            ];
            return {
              rootNodes: [gltfRoot],
              animationGroups: [],
              skeletons: [],
              dispose: () => {
                for (let i = created.length - 1; i >= 0; i -= 1) {
                  const node = created[i];
                  if (node && !node.isDisposed()) {
                    node.dispose();
                  }
                }
              },
            };
          },
          dispose: () => {
            skinMat.dispose();
            crystalMat.dispose();
          },
        } as unknown as AssetContainer;
        return Promise.resolve(container);
      }

      if (srcStr.includes("survivor")) {
        const bodyMat = new PBRMaterial("SurvivorBodyMat", targetScene);
        bodyMat.albedoColor = new Color3(0.65, 0.55, 0.45);
        bodyMat.maxSimultaneousLights = 2;

        const container = {
          materials: [bodyMat],
          meshes: [],
          instantiateModelsToScene: (nameFn: (n: string) => string) => {
            const gltfRoot = new TransformNode(nameFn("__root__"), targetScene);
            gltfRoot.rotationQuaternion = new Quaternion(0, 1, 0, 0);
            gltfRoot.scaling.set(1, 1, -1);

            const armature = new TransformNode(nameFn("Survivor_Armature"), targetScene);
            armature.parent = gltfRoot;
            const bodyMesh = new Mesh(nameFn("Survivor_Body"), targetScene);
            bodyMesh.material = bodyMat;
            bodyMesh.isPickable = true;
            bodyMesh.parent = armature;

            const handRNode = new TransformNode(nameFn("Hand_R"), targetScene);
            handRNode.parent = armature;

            const clipNames = ["Idle", "Walk", "Run", "Swim", "Attack", "Ride"] as const;
            const clips: Record<string, MockAnimClip> = {};
            const groups: MockAnimClip[] = [];
            for (const clipName of clipNames) {
              const clip = makeAnimClip(nameFn(clipName));
              clips[clipName] = clip;
              groups.push(clip);
            }
            const prefixKey = nameFn("probe").replace(/_probe$/, "");
            survivorClipsByPrefix.set(prefixKey, clips);

            const created: TransformNode[] = [gltfRoot, armature, bodyMesh, handRNode];
            return {
              rootNodes: [gltfRoot],
              animationGroups: groups,
              skeletons: [
                {
                  name: nameFn("Survivor_Skeleton"),
                  bones: [
                    {
                      name: nameFn("Hand_R"),
                      getTransformNode: () => handRNode,
                    },
                  ],
                },
              ],
              dispose: () => {
                for (const g of groups) {
                  g.stop();
                }
                for (let i = created.length - 1; i >= 0; i -= 1) {
                  const node = created[i];
                  if (node && !node.isDisposed()) {
                    node.dispose();
                  }
                }
              },
            };
          },
          dispose: () => {
            bodyMat.dispose();
          },
        } as unknown as AssetContainer;
        return Promise.resolve(container);
      }

      // Generic dino/tool container
      const genericMat = new PBRMaterial("GenericPbr", targetScene);
      const container = {
        materials: [genericMat],
        meshes: [],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const rootNode = new TransformNode(nameFn("__root__"), targetScene);
          const body = new Mesh(nameFn("Dino_Body"), targetScene);
          body.material = genericMat;
          body.parent = rootNode;
          return {
            rootNodes: [rootNode],
            animationGroups: [],
            skeletons: [],
            dispose: () => {
              if (!body.isDisposed()) body.dispose();
              if (!rootNode.isDisposed()) rootNode.dispose();
            },
          };
        },
        dispose: () => {
          genericMat.dispose();
        },
      } as unknown as AssetContainer;
      return Promise.resolve(container);
    });

    const catalog = new PrimalModelCatalog(scene, {
      loader: compiledSurvivorLoader,
      autoLoad: false,
    });
    const entities = new PrimalEntities3D(scene, camera, catalog, {
      onAddShadowCaster: (m) => {
        activeCasters.add(m.name);
      },
      onRemoveShadowCaster: (m) => {
        activeCasters.delete(m.name);
      },
    });
    const sim = new PrimalSimulation(null);

    // 1. Pre-load fallback path: procedural 1P hands & 3P mannequin exist, mounted Raptor builds fallback rider
    const titleSnap = sim.getSnapshot();
    expect(scene.getMeshByName("primal-vm-right-palm")).not.toBeNull();
    expect(scene.getMeshByName("primal-vm-codex-crystal")).not.toBeNull();
    expect(scene.getMeshByName("primal-3p-neck")).not.toBeNull();

    sim.startNewRun();
    sim.grantStarterKit();
    const startSnap = sim.getSnapshot();
    const raptor = startSnap.dinos.find((d) => d.species === "raptor") as DinoSnapshot;
    const mountedRaptorSnap: PrimalSnapshot = {
      ...startSnap,
      player: { ...startSnap.player, mountedDinoId: raptor.id },
      dinos: startSnap.dinos.map((d) =>
        d.id === raptor.id ? { ...d, tamed: true, saddled: true } : d,
      ),
    };
    entities.sync(mountedRaptorSnap, 0.05, false);
    expect(scene.getMeshByName(`primal-rider-torso-${raptor.id}`)).not.toBeNull();

    // 2. Load all 41 compiled models and upgrade dinos/survivor/rider + 1P hands/tools
    await catalog.loadProgressive({ batchSize: 12 });
    entities.rebuildFromModels();

    // Procedural fallback hand & 3P body meshes disposed; food fallback replaced; pivots & shadow preserved
    expect(scene.getMeshByName("primal-vm-right-palm")).toBeNull();
    expect(scene.getMeshByName("primal-vm-codex-crystal")).toBeNull();
    expect(scene.getMeshByName("primal-3p-neck")).toBeNull();
    expect(scene.getMeshByName("primal-vm-food-meat-fb")).toBeNull();
    expect(scene.getTransformNodeByName("primal-vm-cooked-meat_root")).not.toBeNull();
    expect(scene.getTransformNodeByName("primal-vm-berry-handful_root")).not.toBeNull();
    expect(scene.getMeshByName("primal-3p-shadow")).not.toBeNull();
    expect(scene.getTransformNodeByName("primal-vm-left-arm")).not.toBeNull();
    expect(scene.getTransformNodeByName("primal-vm-right-arm-visuals")).not.toBeNull();

    // Flip wrappers preserve glTF __root__ handedness/Z-forward transform
    const leftFlip = scene.getTransformNodeByName("primal-vm-hands-left-flip");
    const rightFlip = scene.getTransformNodeByName("primal-vm-hands-right-flip");
    expect(leftFlip?.scaling.z).toBe(-1);
    expect(rightFlip?.scaling.z).toBe(-1);
    expect(leftFlip?.rotationQuaternion?.y).toBeCloseTo(1, 4);
    expect(rightFlip?.rotationQuaternion?.y).toBeCloseTo(1, 4);

    // Compiled hand nodes zeroed to local (0,0,0) under their flip wrappers
    const handLeft = scene.getTransformNodeByName("primal-vm-hands_SurvivorHandLeft");
    const handRightGrip = scene.getTransformNodeByName("primal-vm-hands_SurvivorHandRightGrip");
    const handRightBow = scene.getTransformNodeByName("primal-vm-hands_SurvivorHandRightBow");
    const compiledCodex = scene.getMeshByName("primal-vm-hands_CodexCrystal");
    const gripPrim = scene.getMeshByName("primal-vm-hands_SurvivorHandRightGrip_primitive0");
    expect(handLeft?.parent).toBe(leftFlip);
    expect(handRightGrip?.parent).toBe(rightFlip);
    expect(handRightBow?.parent).toBe(rightFlip);
    expect(handLeft?.position.x).toBe(0);
    expect(handRightGrip?.position.x).toBe(0);
    expect(handRightBow?.position.x).toBe(0);
    expect(gripPrim?.isPickable).toBe(false);
    expect(gripPrim?.doNotSyncBoundingInfo).toBe(true);
    expect(gripPrim?.alwaysSelectAsActiveMesh).toBe(true);
    expect(gripPrim?.renderingGroupId).toBe(0);
    expect((gripPrim?.material as PBRMaterial | null)?.maxSimultaneousLights).toBe(4);
    expect((compiledCodex?.material as PBRMaterial | null)?.unlit).toBe(true);
    expect(compiledCodex?.material?.isFrozen).toBe(true);

    // 3. Grip <-> Bow pose toggle & uniform CodexCrystal pulse
    const pickSnap: PrimalSnapshot = {
      ...startSnap,
      player: {
        ...startSnap.player,
        mountedDinoId: null,
        selectedSlot: 0,
        awakeningProgress: 0.5,
      },
    };
    entities.sync(pickSnap, 0.2, false, 0);
    expect(handRightGrip?.isEnabled()).toBe(true);
    expect(handRightBow?.isEnabled()).toBe(false);
    expect(compiledCodex?.scaling.x).toBeGreaterThan(1.1);
    expect(compiledCodex?.scaling.y).toBeCloseTo(compiledCodex?.scaling.x ?? 0, 5);
    expect(compiledCodex?.scaling.z).toBeCloseTo(compiledCodex?.scaling.x ?? 0, 5);

    const bowSnap: PrimalSnapshot = {
      ...pickSnap,
      hotbar: pickSnap.hotbar.map((slot, idx) =>
        idx === 3 ? { ...slot, itemId: "tranq-bow", unlocked: true, count: 10 } : slot,
      ),
      player: { ...pickSnap.player, selectedSlot: 3, awakeningProgress: 0 },
    };
    entities.sync(bowSnap, 0.3, false, 0.8);
    expect(handRightGrip?.isEnabled()).toBe(false);
    expect(handRightBow?.isEnabled()).toBe(true);

    // Swap back to pick -> restores grip pose
    entities.sync(pickSnap, 0.4, false, 0);
    expect(handRightGrip?.isEnabled()).toBe(true);
    expect(handRightBow?.isEnabled()).toBe(false);

    // 4. Mounted Raptor rider upgraded from fallback -> compiled survivor playing Ride at y = -0.31
    expect(scene.getMeshByName(`primal-rider-torso-${raptor.id}`)).toBeNull();
    const riderCompiledRoot = scene.getTransformNodeByName(`primal-rider-${raptor.id}_root`);
    expect(riderCompiledRoot).not.toBeNull();
    expect(riderCompiledRoot?.position.y).toBeCloseTo(-0.31, 4);
    const riderClips = survivorClipsByPrefix.get(`primal-rider-${raptor.id}`);
    expect(riderClips?.Ride?.enableBlending).toBe(true);
    expect(riderClips?.Ride?.start).toHaveBeenCalledWith(true, 1.0);
    // Dismounted on pickSnap above -> Ride clip stops cleanly
    expect(riderClips?.Ride?.stop).toHaveBeenCalled();

    // 5. 3P On-Foot Survivor: Hand_R tool anchor, shadow caster, and Idle -> Walk -> Run -> Attack -> Swim transitions
    const toolAnchor3p = scene.getTransformNodeByName("primal-3p-hand-tool-anchor");
    const handR3p = scene.getTransformNodeByName("primal-3p-survivor_Hand_R");
    const body3p = scene.getMeshByName("primal-3p-survivor_Survivor_Body");
    expect(toolAnchor3p?.parent).toBe(handR3p);
    expect(toolAnchor3p?.position.x).toBeCloseTo(0.025, 3);
    expect(toolAnchor3p?.position.y).toBeCloseTo(0.068, 3);
    expect(toolAnchor3p?.position.z).toBeCloseTo(0.015, 3);
    expect(toolAnchor3p?.rotation.x).toBeCloseTo(-0.68, 3);
    expect(toolAnchor3p?.rotation.y).toBeCloseTo(0.22, 3);
    expect(toolAnchor3p?.rotation.z).toBeCloseTo(Math.PI, 4);
    expect(toolAnchor3p?.scaling.x).toBe(-1);
    expect(body3p?.isPickable).toBe(false);

    // 5b. 1P compiled tool grip alignment inside SurvivorHandRightGrip cavity (x ≈ 0, z ≈ +0.056)
    const torchRoot1p = scene.getTransformNodeByName("primal-vm-torch-item_root");
    const stonePickRoot1p = scene.getTransformNodeByName("primal-vm-stone-pick_root");
    const tranqBowRoot1p = scene.getTransformNodeByName("primal-vm-tranq-bow_root");
    expect(Math.abs(torchRoot1p?.position.x ?? 99)).toBeLessThanOrEqual(0.01);
    expect(torchRoot1p?.position.y).toBeCloseTo(0.01, 3);
    expect(torchRoot1p?.position.z).toBeCloseTo(0.058, 3);
    expect(Math.abs(stonePickRoot1p?.position.x ?? 99)).toBeLessThanOrEqual(0.01);
    expect(stonePickRoot1p?.position.y).toBeCloseTo(-0.1, 3);
    expect(stonePickRoot1p?.position.z).toBeCloseTo(0.104, 3);
    expect(tranqBowRoot1p?.position.x).toBeCloseTo(-0.024, 3);
    expect(tranqBowRoot1p?.position.z).toBeCloseTo(0.236, 3);

    const onFootClips = survivorClipsByPrefix.get("primal-3p-survivor");
    expect(onFootClips?.Idle?.enableBlending).toBe(true);
    expect(onFootClips?.Idle?.blendingSpeed).toBeCloseTo(0.16, 4);

    // Stationary 3P -> Idle + shadow caster registered
    const tpIdleSnap: PrimalSnapshot = {
      ...pickSnap,
      player: {
        ...pickSnap.player,
        cameraView: "third-person",
        x: 10,
        y: 1,
        z: 10,
        sprinting: false,
        inWater: false,
        underwater: false,
        swingProgress: 0,
      },
    };
    entities.sync(tpIdleSnap, 0.5, false);
    entities.sync(tpIdleSnap, 0.6, false);
    expect(entities.isThirdPersonSurvivorVisible()).toBe(true);
    expect(activeCasters.has("primal-3p-survivor_Survivor_Body")).toBe(true);
    expect(onFootClips?.Idle?.start).toHaveBeenCalled();

    // Walking -> Walk
    entities.sync(
      {
        ...tpIdleSnap,
        player: { ...tpIdleSnap.player, x: 10.6, sprinting: false },
      },
      0.7,
      false,
    );
    expect(onFootClips?.Walk?.start).toHaveBeenCalled();

    // Sprinting -> Run
    entities.sync(
      {
        ...tpIdleSnap,
        player: { ...tpIdleSnap.player, x: 11.6, sprinting: true },
      },
      0.8,
      false,
    );
    expect(onFootClips?.Run?.start).toHaveBeenCalled();

    // Attacking -> Attack
    entities.sync(
      {
        ...tpIdleSnap,
        player: { ...tpIdleSnap.player, x: 11.6, swingProgress: 0.4 },
      },
      0.9,
      false,
    );
    expect(onFootClips?.Attack?.start).toHaveBeenCalled();

    // Swimming -> Swim
    entities.sync(
      {
        ...tpIdleSnap,
        player: { ...tpIdleSnap.player, x: 11.6, inWater: true, swingProgress: 0 },
      },
      1.0,
      false,
    );
    expect(onFootClips?.Swim?.start).toHaveBeenCalled();

    // Returning to Title hides 3P survivor, stops clips, and unregisters shadow caster
    entities.sync(titleSnap, 1.1, true);
    expect(entities.isViewmodelVisible()).toBe(false);
    expect(entities.isThirdPersonSurvivorVisible()).toBe(false);
    expect(activeCasters.has("primal-3p-survivor_Survivor_Body")).toBe(false);
    expect(onFootClips?.Swim?.stop).toHaveBeenCalled();

    // 6. Stage 5 shader warmup exposes BOTH grip & bow hands AND skinned 3P survivor with alwaysSelectAsActiveMesh, then restores cleanly
    entities.setShaderWarmupViewmodelVisible(true);
    expect(entities.isViewmodelVisible()).toBe(true);
    expect(entities.isThirdPersonSurvivorVisible()).toBe(true);
    expect(handRightGrip?.isEnabled()).toBe(true);
    expect(handRightBow?.isEnabled()).toBe(true);
    expect(body3p?.alwaysSelectAsActiveMesh).toBe(true);

    entities.sync(titleSnap, 1.2, true);
    expect(entities.isViewmodelVisible()).toBe(true);
    expect(entities.isThirdPersonSurvivorVisible()).toBe(true);
    expect(handRightBow?.isEnabled()).toBe(true);

    entities.setShaderWarmupViewmodelVisible(false);
    expect(entities.isViewmodelVisible()).toBe(false);
    expect(entities.isThirdPersonSurvivorVisible()).toBe(false);
    expect(handRightGrip?.isEnabled(false)).toBe(true);
    expect(handRightBow?.isEnabled(false)).toBe(false);
    expect(body3p?.alwaysSelectAsActiveMesh).toBe(false);

    // Light resync covers compiled hands, 3P survivor, and rider without error
    entities.resyncVariantLights(sunLight);

    // 7. Zero-leak disposal
    entities.dispose();
    catalog.dispose();
    sunLight.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.textures.filter((t) => t.name.startsWith("primal-"))).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });

  it("calibrates forward saddle & rider placement across rideable dinos (Raptor, Megalodon, Carno, T-Rex, Anky, Pteranodon) and disables collar, saddle, and rider when unclaimed", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("primal-cam", new Vector3(0, 2, -66), scene);
    const catalog = new PrimalModelCatalog(scene);
    const entities = new PrimalEntities3D(scene, camera, catalog);
    const sim = new PrimalSimulation(null);
    sim.startNewRun();

    const baseSnap = sim.getSnapshot();
    const raptor = baseSnap.dinos.find((d) => d.species === "raptor") as DinoSnapshot;
    const megalodon = baseSnap.dinos.find((d) => d.species === "megalodon") as DinoSnapshot;
    const carno = baseSnap.dinos.find((d) => d.species === "carno") as DinoSnapshot;
    const trex = baseSnap.dinos.find((d) => d.species === "trex") as DinoSnapshot;
    const anky = baseSnap.dinos.find((d) => d.species === "anky") as DinoSnapshot;
    const ptera = baseSnap.dinos.find((d) => d.species === "pteranodon") as DinoSnapshot;

    const targetIds = new Set([raptor.id, megalodon.id, carno.id, trex.id, anky.id, ptera.id]);

    // Step 1: Tame Raptor unsaddled first so tamedCollar is created
    entities.sync(
      {
        ...baseSnap,
        dinos: baseSnap.dinos.map((d) =>
          d.id === raptor.id
            ? { ...d, x: 0, z: -60, tamed: true, saddled: false }
            : targetIds.has(d.id)
              ? { ...d, x: 0, z: -60, tamed: true, saddled: true }
              : d,
        ),
      },
      0.1,
      false,
    );
    const raptorCollar = scene.getMeshByName(`primal-dino-collar-${raptor.id}`);
    expect(raptorCollar?.isEnabled()).toBe(true);

    // Step 2: Saddle & mount Raptor -> verify forward saddle & aligned rider
    entities.sync(
      {
        ...baseSnap,
        player: { ...baseSnap.player, mountedDinoId: raptor.id },
        dinos: baseSnap.dinos.map((d) =>
          targetIds.has(d.id) ? { ...d, x: 0, z: -60, tamed: true, saddled: true } : d,
        ),
      },
      0.2,
      false,
    );
    const raptorSaddle = scene.getTransformNodeByName(`primal-dino-saddle-${raptor.id}`);
    const raptorRider = scene.getTransformNodeByName(`primal-dino-rider-${raptor.id}`);
    expect(raptorCollar?.isEnabled()).toBe(false);
    expect(raptorSaddle?.isEnabled()).toBe(true);
    expect(raptorRider?.isEnabled()).toBe(true);
    expect(raptorSaddle?.position.z).toBeCloseTo(0.78, 3);
    expect(raptorSaddle?.position.z ?? 0).toBeGreaterThanOrEqual(0.7);
    expect(raptorSaddle?.position.y).toBeCloseTo(1.43, 3);
    expect(raptorSaddle?.scaling.x).toBeCloseTo(0.68, 3);
    expect(raptorRider?.position.z).toBeCloseTo(raptorSaddle?.position.z ?? -99, 5);
    expect(raptorRider?.position.y).toBeCloseTo(1.43 + 0.08 * 0.68, 4);

    // Step 3: Mount Megalodon -> verify shoulder saddle (behind snout, ahead of dorsal fin), tucked strap & aligned rider
    entities.sync(
      {
        ...baseSnap,
        player: { ...baseSnap.player, mountedDinoId: megalodon.id },
        dinos: baseSnap.dinos.map((d) =>
          targetIds.has(d.id) ? { ...d, x: 0, z: -60, tamed: true, saddled: true } : d,
        ),
      },
      0.3,
      false,
    );
    const megaSaddle = scene.getTransformNodeByName(`primal-dino-saddle-${megalodon.id}`);
    const megaRider = scene.getTransformNodeByName(`primal-dino-rider-${megalodon.id}`);
    const megaStrapL = scene.getMeshByName(`primal-saddle-strap-${megalodon.id}-l`);
    expect(megaSaddle?.position.z).toBeCloseTo(0.88, 3);
    expect(megaSaddle?.position.z ?? 0).toBeGreaterThanOrEqual(0.78);
    expect(megaSaddle?.position.z ?? 99).toBeLessThanOrEqual(0.95);
    expect(megaSaddle?.position.y).toBeCloseTo(1.62, 3);
    expect(megaSaddle?.scaling.x).toBeCloseTo(0.86, 3);
    expect(megaStrapL?.scaling.y ?? 99).toBeLessThanOrEqual(0.5);
    expect(megaStrapL?.position.y ?? -99).toBeGreaterThanOrEqual(-0.12);
    expect(megaRider?.position.z).toBeCloseTo(megaSaddle?.position.z ?? -99, 5);
    expect(megaRider?.position.y).toBeCloseTo(1.62 + 0.08 * 0.86, 4);

    // Verify sister calibrated rideable species anchors
    const carnoSaddle = scene.getTransformNodeByName(`primal-dino-saddle-${carno.id}`);
    const trexSaddle = scene.getTransformNodeByName(`primal-dino-saddle-${trex.id}`);
    const ankySaddle = scene.getTransformNodeByName(`primal-dino-saddle-${anky.id}`);
    const pteraSaddle = scene.getTransformNodeByName(`primal-dino-saddle-${ptera.id}`);
    expect(carnoSaddle?.position.z).toBeCloseTo(1.1, 3);
    expect(carnoSaddle?.position.y).toBeCloseTo(2.66, 3);
    expect(trexSaddle?.position.z).toBeCloseTo(1.65, 3);
    expect(trexSaddle?.position.y).toBeCloseTo(4.1, 3);
    expect(ankySaddle?.position.z).toBeCloseTo(0.28, 3);
    expect(ankySaddle?.position.y).toBeCloseTo(1.72, 3);
    expect(pteraSaddle?.position.z).toBeCloseTo(-0.08, 3);
    expect(pteraSaddle?.position.y).toBeCloseTo(0.86, 3);

    // Step 4: Unclaim Raptor (tamed: false, saddled: false, dismounted) -> collar, saddle & rider all disable cleanly
    entities.sync(
      {
        ...baseSnap,
        player: { ...baseSnap.player, mountedDinoId: null },
        dinos: baseSnap.dinos.map((d) =>
          d.id === raptor.id ? { ...d, x: 0, z: -60, tamed: false, saddled: false } : d,
        ),
      },
      0.4,
      false,
    );
    expect(raptorCollar?.isEnabled()).toBe(false);
    expect(raptorSaddle?.isEnabled()).toBe(false);
    expect(raptorRider?.isEnabled()).toBe(false);

    entities.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });

  it("plays each dinosaur swing once with the strike on the hit, lets the recoil finish, and blends into KO and carcass poses", async () => {
    // Contact (clip second 0.5) lands when attackTimer reaches the 0.16 s follow-through
    for (const windUp of [0.3, 0.38, 0.45]) {
      const ratio = computeDinoAttackSpeedRatio(windUp + 0.16);
      expect(0.5 / ratio).toBeCloseTo(windUp, 2);
    }
    expect(computeDinoAttackSpeedRatio(0.05)).toBeLessThanOrEqual(1.8);
    expect(computeDinoAttackSpeedRatio(5)).toBeGreaterThanOrEqual(0.85);

    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("primal-cam", new Vector3(0, 2, -66), scene);
    const clips = new Map<string, Record<"Idle" | "Walk" | "Attack", MockClip>>();
    const loader = vi.fn((_source: string | ArrayBufferView, targetScene: Scene) => {
      const mat = new PBRMaterial("Material_0", targetScene);
      return Promise.resolve({
        materials: [mat],
        meshes: [],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const rootNode = new TransformNode(nameFn("__root__"), targetScene);
          const body = new Mesh(nameFn("Dino_Body"), targetScene);
          body.material = mat;
          body.parent = rootNode;
          const set = {
            Idle: makeMockClip(nameFn("Idle")),
            Walk: makeMockClip(nameFn("Walk")),
            Attack: makeMockClip(nameFn("Attack")),
          };
          clips.set(nameFn("").replace(/_$/, ""), set);
          return {
            rootNodes: [rootNode],
            animationGroups: [set.Idle, set.Walk, set.Attack],
            skeletons: [{ name: "Armature", dispose: vi.fn() }],
            dispose: () => {
              body.dispose();
              rootNode.dispose();
            },
          };
        },
        dispose: () => {
          mat.dispose();
        },
      } as unknown as AssetContainer);
    });
    const catalog = new PrimalModelCatalog(scene, { loader });
    const entities = new PrimalEntities3D(scene, camera, catalog);
    const sim = new PrimalSimulation(null);
    sim.startNewRun();
    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });
    const base = sim.getSnapshot();
    const raptor = base.dinos.find((d) => d.species === "raptor") as DinoSnapshot;
    let time = 0.1;
    const step = (over: Partial<DinoSnapshot>, dt = 0.03): void => {
      time += dt;
      entities.sync(
        {
          ...base,
          dinos: base.dinos.map((d) =>
            d.id === raptor.id
              ? { ...d, x: 0, z: -58, speed: 0, attackTimer: 0, roarPulse: 0, ...over }
              : d,
          ),
        },
        time,
        false,
      );
    };

    step({ aiState: "idle" });
    const rc = clips.get(`primal-${raptor.id}`);
    expect(rc).toBeDefined();
    if (!rc) return;
    step({ aiState: "attack", attackTimer: 0.46 });
    expect(rc.Attack.start).toHaveBeenCalledTimes(1);
    expect(rc.Attack.start).toHaveBeenLastCalledWith(false, computeDinoAttackSpeedRatio(0.46));
    // Timer running out does not cut the recoil or loop the clip while the cooldown ticks
    step({ aiState: "attack", attackTimer: 0.1 });
    step({ aiState: "attack" });
    expect(rc.Attack.start).toHaveBeenCalledTimes(1);
    expect(rc.Attack.isPlaying).toBe(true);
    // A second swing restarts it from the wind-up even if the first recoil is still running
    step({ aiState: "attack", attackTimer: 0.46 });
    expect(rc.Attack.start).toHaveBeenCalledTimes(2);
    // Once finished, the dinosaur idles between swings instead of biting the air
    rc.Attack.isPlaying = false;
    step({ aiState: "attack" });
    expect(rc.Idle.isPlaying).toBe(true);

    // Death on its feet: topples over several frames and blends to the limp pose, no snap
    step({ aiState: "chase", speed: 7 });
    expect(rc.Walk.isPlaying).toBe(true);
    const pivot = scene.getTransformNodeByName(`primal-dino-pivot-${raptor.id}`);
    rc.Idle.goToFrame.mockClear();
    let previousRoll = Math.abs(pivot?.rotation.z ?? 0);
    for (let i = 0; i < 40; i += 1) {
      step({ aiState: "dead", hp: 0, carcassRemaining: 1 });
      const roll = Math.abs(pivot?.rotation.z ?? 0);
      expect(Math.abs(roll - previousRoll)).toBeLessThan(0.35);
      previousRoll = roll;
      if (i === 0) {
        expect(rc.Walk.isPlaying).toBe(false);
        expect(rc.Idle.start).toHaveBeenLastCalledWith(true, 0.02);
      }
    }
    expect(previousRoll).toBeCloseTo(1.48, 1);
    expect(rc.Idle.isPlaying).toBe(false);
    expect(rc.Idle.goToFrame).not.toHaveBeenCalled();

    entities.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });

  it("puts the same compiled tool models in the third-person hand, swaps held food, and never swings a ranged weapon", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("primal-cam", new Vector3(0, 2, -66), scene);
    const catalog = new PrimalModelCatalog(scene, { loader: createArticulatedPbrMockLoader() });
    const entities = new PrimalEntities3D(scene, camera, catalog);
    const sim = new PrimalSimulation(null);
    sim.startNewRun();
    sim.grantStarterKit();
    expect(entities.getCompiledHandToolCount()).toBe(0);
    expect(scene.getMeshByName("primal-3p-pike-shaft")).not.toBeNull();
    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });
    entities.rebuildFromModels();
    entities.rebuildToolModelsFromCatalog();
    expect(entities.getCompiledHandToolCount()).toBe(14);

    // Every primitive stand-in is gone and each model hangs under its own hand node
    for (const name of [
      "primal-3p-pike-shaft",
      "primal-3p-crossbow-frame",
      "primal-3p-stone-pick-handle",
      "primal-3p-club-body",
      "primal-3p-torch-stick",
      "primal-3p-bola",
      "primal-3p-food-meat-fb",
    ]) {
      expect(scene.getMeshByName(name)).toBeNull();
    }
    for (const [toolId, modelId] of [
      ["pike", "metal-pike"],
      ["crossbow", "crossbow"],
      ["torch", "torch-item"],
      ["bola", "bola-item"],
      ["tranq-bow", "tranq-bow"],
    ] as const) {
      const root = scene.getTransformNodeByName(`primal-3p-${modelId}_root`);
      expect(root?.parent?.name).toBe(`primal-3p-tool-${toolId}`);
    }

    // Cooked meat is held while there is some, berries otherwise, in both views
    const base = sim.getSnapshot();
    const meatVm = scene.getTransformNodeByName("primal-vm-food-meat");
    const berryVm = scene.getTransformNodeByName("primal-vm-food-berries");
    const meat3p = scene.getTransformNodeByName("primal-3p-food-meat");
    const berry3p = scene.getTransformNodeByName("primal-3p-food-berries");
    const withFood = (cookedMeat: number): PrimalSnapshot => ({
      ...base,
      resources: { ...base.resources, cookedMeat },
      player: { ...base.player, selectedSlot: 5 },
    });
    entities.sync(withFood(3), 0.2, false);
    expect([meatVm, berryVm, meat3p, berry3p].map((n) => n?.isEnabled(false))).toEqual([
      true,
      false,
      true,
      false,
    ]);
    entities.sync(withFood(0), 0.3, false);
    expect([meatVm, berryVm, meat3p, berry3p].map((n) => n?.isEnabled(false))).toEqual([
      false,
      true,
      false,
      true,
    ]);

    // Warm-up shows both foods, then restores the held one
    entities.setShaderWarmupViewmodelVisible(true);
    expect(meatVm?.isEnabled(false)).toBe(true);
    entities.setShaderWarmupViewmodelVisible(false);
    expect(meatVm?.isEnabled(false)).toBe(false);
    expect(berryVm?.isEnabled(false)).toBe(true);
    expect(entities.getActiveBubbleCount()).toBe(0);

    entities.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.transformNodes.filter((n) => n.name.startsWith("primal-3p"))).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });

  it("breathes small bubbles beside the first-person view and keeps burst chips off the lens", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("primal-cam", new Vector3(0, -3, -66), scene);
    const catalog = new PrimalModelCatalog(scene);
    const entities = new PrimalEntities3D(scene, camera, catalog);
    const sim = new PrimalSimulation(null);
    sim.startNewRun();
    const base = sim.getSnapshot();
    const under: PrimalSnapshot = {
      ...base,
      dinos: [],
      mode: "playing",
      player: { ...base.player, x: 0, y: -4.6, z: -66, yaw: 0, inWater: true, underwater: true },
    };
    const mesh = scene.getMeshByName("primal-breath-bubbles") as Mesh | null;
    expect(mesh?.isVisible).toBe(false);
    const storage: unknown = mesh ? Reflect.get(mesh, "_thinInstanceDataStorage") : null;
    const matrices: unknown =
      typeof storage === "object" && storage !== null ? Reflect.get(storage, "matrixData") : null;
    expect(matrices).toBeInstanceOf(Float32Array);
    if (!(matrices instanceof Float32Array)) return;

    let seen = 0;
    for (let i = 1; i <= 90; i += 1) {
      entities.sync(under, 0.1 + i / 30, false);
      const count = entities.getActiveBubbleCount();
      seen = Math.max(seen, count);
      for (let b = 0; b < count; b += 1) {
        const o = b * 16;
        const radius = Math.hypot(matrices[o] ?? 0, matrices[o + 1] ?? 0, matrices[o + 2] ?? 0);
        const dx = Math.abs(matrices[o + 12] ?? 0);
        const dist = Math.hypot(dx, (matrices[o + 13] ?? 0) + 3, (matrices[o + 14] ?? 0) + 66);
        expect(radius).toBeLessThan(0.03);
        // About 25 px at 720p with the 1 rad camera
        expect((radius / dist) * 660).toBeLessThan(25);
        expect(dx).toBeGreaterThan(0.3);
      }
    }
    expect(seen).toBeGreaterThan(1);
    expect(seen).toBeLessThanOrEqual(24);

    // Surfacing lets the last bubbles expire and stops the draw call
    const dry = { ...under, player: { ...under.player, inWater: false, underwater: false } };
    for (let i = 1; i <= 80; i += 1) {
      entities.sync(dry, 3.1 + i / 30, false);
    }
    expect(entities.getActiveBubbleCount()).toBe(0);
    expect(mesh?.isVisible).toBe(false);

    // Chips spawned on the camera are hidden; nearby ones are capped to a small angular size
    entities.triggerEventVfx([{ type: "level-up", level: 3 }, { type: "spear-break" }], dry);
    entities.sync(dry, 5.9, false);
    const cam = camera.position;
    const chips = scene.meshes.filter((m) => /^primal-particle-\d/.test(m.name) && m.isEnabled());
    expect(chips.length).toBeGreaterThan(4);
    for (const chip of chips) {
      const dist = Vector3.Distance(chip.position, cam);
      expect(chip.scaling.x).toBeLessThanOrEqual(dist * 0.41 + 1e-6);
      if (dist < 0.4) expect(chip.scaling.x).toBe(0);
    }

    entities.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.textures.filter((t) => t.name.startsWith("primal-"))).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });
});
