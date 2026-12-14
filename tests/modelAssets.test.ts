import { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createManagedModelAsset, type CompiledModelAsset } from "../src/shared/modelAssets.ts";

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
  const mesh = MeshBuilder.CreateBox("Chassis", { size: 1 }, scene);
  const mat = new StandardMaterial("RedPaint", scene);
  mat.maxSimultaneousLights = 8;
  mesh.material = mat;

  // Move mesh & material out of active scene into the AssetContainer
  scene.removeMesh(mesh);
  scene.removeMaterial(mat);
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
    expect(mat?.maxSimultaneousLights).toBe(2);

    // Instance disposal is idempotent and leaves the shared container intact
    instanceA?.dispose();
    instanceA?.dispose();
    expect(model.isLoaded()).toBe(true);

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
  });
});
