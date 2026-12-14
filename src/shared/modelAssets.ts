import "@babylonjs/loaders/glTF/2.0/glTFLoader";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import type { Material } from "@babylonjs/core/Materials/material";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Node as BabylonNode } from "@babylonjs/core/node";
import type { Scene } from "@babylonjs/core/scene";

export type ModelKind = "prop" | "vehicle" | "character" | "environment";
export type ModelPivot = "bottom-center" | "center" | "preserve";

interface ModelBounds {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
}

export interface CompiledModelAsset {
  readonly id: string;
  readonly url: string;
  readonly kind: ModelKind;
  readonly pivot: ModelPivot;
  readonly bounds: ModelBounds;
  readonly triangles: number;
  readonly materials: number;
  readonly animations: readonly string[];
}

export interface ModelInstanceOptions {
  readonly namePrefix?: string;
  readonly maxSimultaneousLights?: number;
  readonly freezeWorldMatrix?: boolean;
  readonly doNotInstantiate?: boolean;
}

export interface ModelInstance {
  readonly root: TransformNode;
  readonly rootNodes: readonly BabylonNode[];
  readonly animationGroups: readonly AnimationGroup[];
  dispose(): void;
}

export type ModelContainerLoader = (
  source: string | ArrayBufferView,
  scene: Scene,
) => Promise<AssetContainer>;

export interface ManagedModelAssetOptions {
  readonly source?: string | ArrayBufferView;
  readonly maxSimultaneousLights?: number;
  readonly loader?: ModelContainerLoader;
}

function hasMaxSimultaneousLights(
  material: Material,
): material is Material & { maxSimultaneousLights: number } {
  return (
    "maxSimultaneousLights" in material &&
    typeof (material as { readonly maxSimultaneousLights?: unknown }).maxSimultaneousLights ===
      "number"
  );
}

function applyMaterialLightCap(materials: readonly Material[], maxLights: number): void {
  const clamped = Math.max(1, Math.floor(maxLights));
  for (const material of materials) {
    if (hasMaxSimultaneousLights(material)) {
      material.maxSimultaneousLights = clamped;
    }
  }
}

const defaultContainerLoader: ModelContainerLoader = (source, scene) =>
  LoadAssetContainerAsync(source, scene, {
    pluginExtension: ".glb",
  });

export class ManagedModelAsset {
  readonly asset: CompiledModelAsset;

  private readonly scene: Scene;
  private readonly source: string | ArrayBufferView;
  private readonly loader: ModelContainerLoader;
  private readonly defaultMaxSimultaneousLights: number | undefined;

  private container: AssetContainer | null = null;
  private loadPromise: Promise<boolean> | null = null;
  private disposalGeneration = 0;
  private instanceCounter = 0;

  constructor(asset: CompiledModelAsset, scene: Scene, options: ManagedModelAssetOptions = {}) {
    this.asset = asset;
    this.scene = scene;
    this.source = options.source ?? asset.url;
    this.loader = options.loader ?? defaultContainerLoader;
    this.defaultMaxSimultaneousLights = options.maxSimultaneousLights;
  }

  isLoaded(): boolean {
    return this.container !== null;
  }

  getContainer(): AssetContainer | null {
    return this.container;
  }

  ensureLoaded(): Promise<boolean> {
    if (this.container) {
      return Promise.resolve(true);
    }
    if (this.loadPromise) {
      return this.loadPromise;
    }

    const generation = this.disposalGeneration;
    this.loadPromise = this.loader(this.source, this.scene)
      .then((loaded) => {
        if (generation !== this.disposalGeneration) {
          loaded.dispose();
          return false;
        }
        if (this.defaultMaxSimultaneousLights !== undefined) {
          applyMaterialLightCap(loaded.materials, this.defaultMaxSimultaneousLights);
        }
        this.container = loaded;
        return true;
      })
      .catch(() => {
        if (generation === this.disposalGeneration) {
          this.loadPromise = null;
        }
        return false;
      });
    return this.loadPromise;
  }

  instantiate(options: ModelInstanceOptions = {}): ModelInstance | null {
    if (!this.container) {
      return null;
    }

    const prefix = options.namePrefix ?? `${this.asset.id}-${String(this.instanceCounter)}`;
    this.instanceCounter += 1;

    if (options.maxSimultaneousLights !== undefined) {
      applyMaterialLightCap(this.container.materials, options.maxSimultaneousLights);
    }

    const instantiated = this.container.instantiateModelsToScene(
      (sourceName) => `${prefix}_${sourceName}`,
      false,
      {
        doNotInstantiate: options.doNotInstantiate ?? false,
      },
    );

    const root = new TransformNode(`${prefix}_root`, this.scene);
    for (const node of instantiated.rootNodes) {
      node.parent = root;
    }

    if (options.freezeWorldMatrix) {
      root.computeWorldMatrix(true);
      root.freezeWorldMatrix();
      for (const mesh of root.getChildMeshes(false)) {
        mesh.computeWorldMatrix(true);
        mesh.freezeWorldMatrix();
      }
    }

    let disposed = false;
    return {
      root,
      rootNodes: instantiated.rootNodes,
      animationGroups: instantiated.animationGroups,
      dispose(): void {
        if (disposed) {
          return;
        }
        disposed = true;
        instantiated.dispose();
        root.dispose();
      },
    };
  }

  dispose(): void {
    this.disposalGeneration += 1;
    this.loadPromise = null;
    if (this.container) {
      this.container.dispose();
      this.container = null;
    }
  }
}

export function createManagedModelAsset(
  asset: CompiledModelAsset,
  scene: Scene,
  options?: ManagedModelAssetOptions,
): ManagedModelAsset {
  return new ManagedModelAsset(asset, scene, options);
}
