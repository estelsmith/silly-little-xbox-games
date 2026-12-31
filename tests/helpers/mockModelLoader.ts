import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { ModelContainerLoader } from "../../src/shared/modelAssets.ts";

export interface MockModelLoader {
  readonly loader: ModelContainerLoader;
  /** One physically lit PBR material per loaded container, in load order. */
  readonly createdMaterials: PBRMaterial[];
}

/** Resolves every model instantly to a one-mesh container that can be instantiated headlessly. */
export function createMockModelLoader(): MockModelLoader {
  const createdMaterials: PBRMaterial[] = [];
  const loader: ModelContainerLoader = (_source: string | ArrayBufferView, scene: Scene) => {
    const material = new PBRMaterial("mock-model-pbr", scene);
    material.usePhysicalLightFalloff = true;
    createdMaterials.push(material);
    const mesh = new Mesh("mock-model-mesh", scene);
    mesh.material = material;
    mesh.isPickable = true;
    // Like a real AssetContainer, the sources are kept out of the scene
    scene.removeMesh(mesh);
    scene.removeMaterial(material);

    const container = {
      materials: [material],
      meshes: [mesh],
      instantiateModelsToScene: (nameFn: (name: string) => string) => {
        const root = new TransformNode(nameFn("Root"), scene);
        const child = new Mesh(nameFn("Child"), scene);
        child.parent = root;
        child.isPickable = true;
        return {
          rootNodes: [root],
          animationGroups: [],
          dispose: () => {
            child.dispose();
            root.dispose();
          },
        };
      },
      dispose: () => {
        mesh.dispose();
        material.dispose();
      },
    } as unknown as AssetContainer;
    return Promise.resolve(container);
  };
  return { loader, createdMaterials };
}
