import fs from "node:fs";
import path from "node:path";
import { AssetContainer } from "@babylonjs/core/assetContainer";
import { Bone } from "@babylonjs/core/Bones/bone";
import { Skeleton } from "@babylonjs/core/Bones/skeleton";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { KhronosTextureContainer2 } from "@babylonjs/core/Misc/khronosTextureContainer2";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  configureSelfHostedKtx2Decoder,
  createManagedModelAsset,
  type CompiledModelAsset,
} from "../src/shared/modelAssets.ts";

const SAMPLE_MODEL: CompiledModelAsset = {
  id: "riding-mower",
  url: "./riding-mower.glb",
  kind: "vehicle",
  pivot: "bottom-center",
  bounds: { width: 0.9, height: 1.1, depth: 1.5 },
  triangles: 820,
  materials: 4,
  animations: [],
};

function createTestContainer(scene: Scene): AssetContainer {
  const container = new AssetContainer(scene);
  const subGroup = new TransformNode("BodyGroup", scene);
  const mesh = MeshBuilder.CreateBox("Chassis", { size: 1 }, scene);
  mesh.parent = subGroup;
  const mat = new StandardMaterial("RedPaint", scene);
  mat.maxSimultaneousLights = 8;
  mesh.material = mat;

  // Move nodes & material out of active scene into the AssetContainer
  scene.removeTransformNode(subGroup);
  scene.removeMesh(mesh);
  scene.removeMaterial(mat);
  container.rootNodes.push(subGroup);
  container.transformNodes.push(subGroup);
  container.meshes.push(mesh);
  container.materials.push(mat);
  return container;
}

describe("ManagedModelAsset", () => {
  let engine: NullEngine | null = null;
  let scene: Scene | null = null;

  afterEach(() => {
    scene?.dispose();
    engine?.dispose();
    scene = null;
    engine = null;
  });

  it("loads idempotently, applies maxSimultaneousLights, instantiates, and disposes cleanly", async () => {
    engine = new NullEngine();
    scene = new Scene(engine);
    const activeScene = scene;

    const loader = vi.fn(() => Promise.resolve(createTestContainer(activeScene)));
    const model = createManagedModelAsset(SAMPLE_MODEL, activeScene, {
      loader,
      maxSimultaneousLights: 3,
    });

    expect(model.isLoaded()).toBe(false);
    expect(model.instantiate()).toBeNull();

    const [first, second] = await Promise.all([model.ensureLoaded(), model.ensureLoaded()]);
    expect(first).toBe(true);
    expect(second).toBe(true);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(model.isLoaded()).toBe(true);

    const container = model.getContainer();
    expect(container).not.toBeNull();
    const mat = container?.materials[0] as StandardMaterial | undefined;
    expect(mat?.maxSimultaneousLights).toBe(3);

    const instanceA = model.instantiate({ namePrefix: "p1", freezeWorldMatrix: true });
    const instanceB = model.instantiate({ namePrefix: "p2", maxSimultaneousLights: 2 });
    expect(instanceA).not.toBeNull();
    expect(instanceB).not.toBeNull();
    expect(instanceA?.root.name).toBe("p1_root");
    expect(instanceA?.root.isWorldMatrixFrozen).toBe(true);
    expect(instanceA?.root.getChildTransformNodes(false)[0]?.isWorldMatrixFrozen).toBe(true);
    expect(instanceA?.root.getChildMeshes(false)[0]?.isWorldMatrixFrozen).toBe(true);
    // Shared container material stays at 3 while instanceB clones and overrides to 2
    expect(mat?.maxSimultaneousLights).toBe(3);
    const clonedMat = instanceB?.root.getChildMeshes(false)[0]?.material as
      StandardMaterial | undefined;
    expect(clonedMat).toBeDefined();
    expect(clonedMat).not.toBe(mat);
    expect(clonedMat?.maxSimultaneousLights).toBe(2);

    // Instance disposal is idempotent and leaves the shared container intact
    instanceA?.dispose();
    instanceA?.dispose();
    expect(model.isLoaded()).toBe(true);

    instanceB?.freeze();
    expect(instanceB?.root.isWorldMatrixFrozen).toBe(true);
    instanceB?.dispose();
    model.dispose();
    expect(model.isLoaded()).toBe(false);
    expect(model.getContainer()).toBeNull();
  });

  it("recovers after a failed load and discards late containers after disposal", async () => {
    engine = new NullEngine();
    scene = new Scene(engine);
    const activeScene = scene;

    let attempts = 0;
    const flakyLoader = vi.fn(() => {
      attempts += 1;
      if (attempts === 1) {
        return Promise.reject(new Error("network offline"));
      }
      return Promise.resolve(createTestContainer(activeScene));
    });

    const model = createManagedModelAsset(SAMPLE_MODEL, activeScene, { loader: flakyLoader });
    expect(await model.ensureLoaded()).toBe(false);
    expect(model.isLoaded()).toBe(false);
    expect(await model.ensureLoaded()).toBe(true);
    expect(model.isLoaded()).toBe(true);
    model.dispose();

    // Verify disposal mid-load disposes late container
    let resolveLate!: (container: AssetContainer) => void;
    const lateContainer = createTestContainer(activeScene);
    const disposeSpy = vi.spyOn(lateContainer, "dispose");
    const slowModel = createManagedModelAsset(SAMPLE_MODEL, activeScene, {
      loader: () =>
        new Promise<AssetContainer>((resolve) => {
          resolveLate = resolve;
        }),
    });

    const pending = slowModel.ensureLoaded();
    slowModel.dispose();
    resolveLate(lateContainer);
    expect(await pending).toBe(false);
    expect(disposeSpy).toHaveBeenCalledTimes(1);
    expect(slowModel.isLoaded()).toBe(false);

    // Verify scene disposal mid-load disposes late container even if model.dispose() wasn't called
    let resolveSceneLate!: (container: AssetContainer) => void;
    const lateSceneContainer = createTestContainer(activeScene);
    const sceneDisposedModel = createManagedModelAsset(SAMPLE_MODEL, activeScene, {
      loader: () =>
        new Promise<AssetContainer>((resolve) => {
          resolveSceneLate = resolve;
        }),
    });
    const pending2 = sceneDisposedModel.ensureLoaded();
    activeScene.dispose();
    scene = null;
    const lateSceneDisposeSpy = vi.spyOn(lateSceneContainer, "dispose");
    resolveSceneLate(lateSceneContainer);
    expect(await pending2).toBe(false);
    expect(lateSceneDisposeSpy).toHaveBeenCalledTimes(1);
    expect(sceneDisposedModel.isLoaded()).toBe(false);
  });

  it("does not clone or leak materials when doNotInstantiate is explicitly false with a light override", async () => {
    engine = new NullEngine();
    scene = new Scene(engine);
    const activeScene = scene;

    const model = createManagedModelAsset(SAMPLE_MODEL, activeScene, {
      loader: () => Promise.resolve(createTestContainer(activeScene)),
      maxSimultaneousLights: 4,
    });
    expect(await model.ensureLoaded()).toBe(true);

    const containerMat = model.getContainer()?.materials[0];
    const inst = model.instantiate({
      namePrefix: "instanced",
      doNotInstantiate: false,
      maxSimultaneousLights: 2,
    });
    expect(inst).not.toBeNull();
    // InstancedMesh must not trigger material cloning or leak cloned materials into scene.materials
    expect(activeScene.materials).toEqual([containerMat]);

    // Explicit doNotInstantiate: true shares one ref-counted light variant across instances and disposes on last release
    const clonedA = model.instantiate({
      namePrefix: "clonedA",
      doNotInstantiate: true,
      maxSimultaneousLights: 2,
    });
    const clonedB = model.instantiate({
      namePrefix: "clonedB",
      doNotInstantiate: true,
      maxSimultaneousLights: 2,
    });
    const matA = clonedA?.root.getChildMeshes(false)[0]?.material as StandardMaterial | undefined;
    const matB = clonedB?.root.getChildMeshes(false)[0]?.material as StandardMaterial | undefined;
    expect(matA).toBeDefined();
    expect(matA).toBe(matB);
    expect(matA?.maxSimultaneousLights).toBe(2);
    if (!matA) return;

    clonedA?.dispose();
    // Variant remains alive while clonedB still holds a reference
    expect(activeScene.materials.includes(matA)).toBe(true);
    clonedB?.dispose();
    // Variant is disposed once last instance releases it
    expect(activeScene.materials.includes(matA)).toBe(false);

    inst?.dispose();
    model.dispose();
  });

  it("converts textureless PBRMaterials to deduplicated ref-counted StandardMaterials and preserves emissiveIntensity", async () => {
    engine = new NullEngine();
    scene = new Scene(engine);
    const activeScene = scene;

    function createPbrContainer(
      targetScene: Scene,
      opts: {
        readonly name: string;
        readonly albedo: Color3;
        readonly emissive?: Color3;
        readonly emissiveIntensity?: number;
        readonly metallic?: number;
        readonly roughness?: number;
        readonly alpha?: number;
        readonly twoSided?: boolean;
        readonly withTexture?: boolean;
      },
    ): { readonly container: AssetContainer; readonly pbr: PBRMaterial } {
      const container = new AssetContainer(targetScene);
      const root = new TransformNode("Root", targetScene);
      const mesh = MeshBuilder.CreateBox("Mesh", { size: 1 }, targetScene);
      mesh.parent = root;
      const pbr = new PBRMaterial(opts.name, targetScene);
      pbr.albedoColor = opts.albedo;
      pbr.emissiveColor = opts.emissive ?? Color3.Black();
      pbr.emissiveIntensity = opts.emissiveIntensity ?? 1;
      pbr.metallic = opts.metallic ?? 0;
      pbr.roughness = opts.roughness ?? 0.6;
      pbr.alpha = opts.alpha ?? 1;
      pbr.backFaceCulling = !opts.twoSided;
      pbr.twoSidedLighting = Boolean(opts.twoSided);
      if (opts.withTexture) {
        pbr.albedoTexture = new Texture("data:image/png;base64,", targetScene);
      }
      mesh.material = pbr;
      targetScene.removeTransformNode(root);
      targetScene.removeMesh(mesh);
      targetScene.removeMaterial(pbr);
      container.rootNodes.push(root);
      container.transformNodes.push(root);
      container.meshes.push(mesh);
      container.materials.push(pbr);
      return { container, pbr };
    }

    const pbrA = createPbrContainer(activeScene, {
      name: "SharedRed",
      albedo: new Color3(0.5, 0.05, 0.05),
      metallic: 0.2,
      roughness: 0.4,
    });
    const pbrADispose = vi.spyOn(pbrA.pbr, "dispose");

    const pbrB = createPbrContainer(activeScene, {
      name: "SharedRedCopy",
      albedo: new Color3(0.5, 0.05, 0.05),
      metallic: 0.2,
      roughness: 0.4,
    });

    const pbrEmissive = createPbrContainer(activeScene, {
      name: "NeonCore",
      albedo: new Color3(0.01, 0.01, 0.01),
      emissive: new Color3(0.2, 0.8, 1.0),
      emissiveIntensity: 3.5,
      roughness: 0.2,
    });

    const pbrTextured = createPbrContainer(activeScene, {
      name: "TexturedMat",
      albedo: new Color3(1, 1, 1),
      withTexture: true,
    });

    const modelA = createManagedModelAsset(SAMPLE_MODEL, activeScene, {
      loader: () => Promise.resolve(pbrA.container),
      maxSimultaneousLights: 3,
      optimizeTexturelessPbr: true,
    });
    const modelB = createManagedModelAsset(SAMPLE_MODEL, activeScene, {
      loader: () => Promise.resolve(pbrB.container),
      maxSimultaneousLights: 3,
      optimizeTexturelessPbr: true,
    });
    const modelEmissive = createManagedModelAsset(SAMPLE_MODEL, activeScene, {
      loader: () => Promise.resolve(pbrEmissive.container),
      maxSimultaneousLights: 2,
      optimizeTexturelessPbr: true,
    });
    const modelTextured = createManagedModelAsset(SAMPLE_MODEL, activeScene, {
      loader: () => Promise.resolve(pbrTextured.container),
      maxSimultaneousLights: 4,
      optimizeTexturelessPbr: true,
    });

    expect(await modelA.ensureLoaded()).toBe(true);
    expect(await modelB.ensureLoaded()).toBe(true);
    expect(await modelEmissive.ensureLoaded()).toBe(true);
    expect(await modelTextured.ensureLoaded()).toBe(true);

    // Temporary PBRMaterial was disposed and replaced with deduplicated StandardMaterial
    expect(pbrADispose).toHaveBeenCalledTimes(1);
    const stdA = modelA.getContainer()?.materials[0];
    const stdB = modelB.getContainer()?.materials[0];
    expect(stdA).toBeInstanceOf(StandardMaterial);
    expect(stdA).toBe(stdB);
    expect((stdA as StandardMaterial).maxSimultaneousLights).toBe(3);
    expect((stdA as StandardMaterial).backFaceCulling).toBe(true);
    expect((stdA as StandardMaterial).disableLighting).toBe(false);
    expect((stdA as StandardMaterial).isFrozen).toBe(false);

    // Pure-emissive dark-albedo material scales by emissiveIntensity (> 1.0), disables lighting & freezes
    const stdEmissive = modelEmissive.getContainer()?.materials[0] as StandardMaterial;
    expect(stdEmissive).toBeInstanceOf(StandardMaterial);
    expect(stdEmissive.disableLighting).toBe(true);
    expect(stdEmissive.isFrozen).toBe(true);
    expect(stdEmissive.emissiveColor.b).toBeGreaterThan(1.0);

    // Textured PBRMaterial is preserved untouched
    expect(modelTextured.getContainer()?.materials[0]).toBe(pbrTextured.pbr);

    // Ref-counted disposal: disposing modelA keeps shared StandardMaterial alive for modelB
    expect(stdA).toBeDefined();
    if (!stdA) return;
    modelA.dispose();
    expect(activeScene.materials.includes(stdA)).toBe(true);
    // Disposing modelB drops refcount to 0 and disposes shared StandardMaterial
    modelB.dispose();
    expect(activeScene.materials.includes(stdA)).toBe(false);

    modelEmissive.dispose();
    expect(activeScene.materials.includes(stdEmissive)).toBe(false);
    modelTextured.dispose();
  });

  it("configures Babylon KTX2 decoder to self-hosted subpath URLs backed by public/ktx2 files", () => {
    const subpathBase = configureSelfHostedKtx2Decoder(
      "https://estelsmith.github.io/silly-little-xbox-games/index.html",
    );
    expect(subpathBase).toBe("https://estelsmith.github.io/silly-little-xbox-games/ktx2/");
    expect(KhronosTextureContainer2.URLConfig.jsDecoderModule).toBe(
      "https://estelsmith.github.io/silly-little-xbox-games/ktx2/babylon.ktx2Decoder.js",
    );
    expect(KhronosTextureContainer2.URLConfig.wasmUASTCToBC7).toBe(
      "https://estelsmith.github.io/silly-little-xbox-games/ktx2/uastc_bc7.wasm",
    );
    expect(KhronosTextureContainer2.URLConfig.wasmZSTDDecoder).toBe(
      "https://estelsmith.github.io/silly-little-xbox-games/ktx2/zstddec.wasm",
    );

    const ktx2Dir = path.resolve(import.meta.dirname, "..", "public", "ktx2");
    for (const url of Object.values(KhronosTextureContainer2.URLConfig)) {
      expect(typeof url).toBe("string");
      expect(url).not.toContain("cdn.babylonjs.com");
      const filename = path.basename(String(url));
      const filePath = path.join(ktx2Dir, filename);
      expect(fs.existsSync(filePath)).toBe(true);
      if (filename.endsWith(".wasm")) {
        const bytes = fs.readFileSync(filePath);
        expect(bytes.subarray(0, 4)).toEqual(Buffer.from([0x00, 0x61, 0x73, 0x6d]));
      }
    }

    // Headless / non-HTTP fallback stays relative cleanly without throwing
    expect(configureSelfHostedKtx2Decoder("about:blank")).toBe("./ktx2/");
    expect(KhronosTextureContainer2.URLConfig.jsDecoderModule).toBe(
      "./ktx2/babylon.ktx2Decoder.js",
    );
  });

  it("exposes cloned skeletons on ModelInstance and defaults to empty array when omitted", async () => {
    engine = new NullEngine();
    scene = new Scene(engine);
    const activeScene = scene;

    // 1. Container with a real Skeleton + Bone
    const skinnedContainer = createTestContainer(activeScene);
    const skeleton = new Skeleton("DinoArmature", "dino-skel-1", activeScene);
    new Bone("Pelvis", skeleton, null);
    const skinnedMesh = skinnedContainer.meshes[0];
    if (skinnedMesh) {
      skinnedMesh.skeleton = skeleton;
    }
    activeScene.removeSkeleton(skeleton);
    skinnedContainer.skeletons.push(skeleton);

    const riggedModel = createManagedModelAsset(SAMPLE_MODEL, activeScene, {
      loader: () => Promise.resolve(skinnedContainer),
    });
    expect(await riggedModel.ensureLoaded()).toBe(true);

    const instA = riggedModel.instantiate({ namePrefix: "dinoA" });
    const instB = riggedModel.instantiate({ namePrefix: "dinoB" });
    expect(instA).not.toBeNull();
    expect(instB).not.toBeNull();
    expect(instA?.skeletons).toHaveLength(1);
    expect(instB?.skeletons).toHaveLength(1);
    expect(instA?.skeletons[0]).not.toBe(skeleton);
    expect(instA?.skeletons[0]).not.toBe(instB?.skeletons[0]);

    instA?.dispose();
    instB?.dispose();
    riggedModel.dispose();

    // 2. Legacy mock container omitting `skeletons` on instantiateModelsToScene result
    const mockRoot = new TransformNode("MockRoot", activeScene);
    const mockContainer = {
      materials: [],
      meshes: [],
      multiMaterials: [],
      instantiateModelsToScene: vi.fn(() => ({
        rootNodes: [mockRoot],
        animationGroups: [],
        dispose: vi.fn(),
      })),
      dispose: vi.fn(),
    } as unknown as AssetContainer;

    const legacyModel = createManagedModelAsset(SAMPLE_MODEL, activeScene, {
      loader: () => Promise.resolve(mockContainer),
    });
    expect(await legacyModel.ensureLoaded()).toBe(true);
    const legacyInst = legacyModel.instantiate({ namePrefix: "legacy" });
    expect(legacyInst).not.toBeNull();
    expect(legacyInst?.skeletons).toEqual([]);
    legacyInst?.dispose();
    legacyModel.dispose();
  });
});
