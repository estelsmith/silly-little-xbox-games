import type { Light } from "@babylonjs/core/Lights/light";
import type { Material } from "@babylonjs/core/Materials/material";
import type { Color3 } from "@babylonjs/core/Maths/math.color";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";
import {
  createManagedModelAsset,
  type CompiledModelAsset,
  type ManagedModelAsset,
  type ModelContainerLoader,
  type ModelInstance,
  type ModelInstanceOptions,
} from "../../shared/modelAssets.ts";
import {
  ALIEN_OBELISK_MODEL,
  ANKY_MODEL,
  BERRY_BUSH_MODEL,
  BOLA_ITEM_MODEL,
  CAMPFIRE_MODEL,
  CARNO_MODEL,
  DILOPHOSAUR_MODEL,
  DODO_MODEL,
  EXPLORER_NOTE_MODEL,
  ISLAND_BOULDER_MODEL,
  JUNGLE_TREE_MODEL,
  MEGALODON_MODEL,
  METAL_HATCHET_MODEL,
  METAL_PICK_MODEL,
  MORTAR_PESTLE_MODEL,
  PALM_TREE_MODEL,
  PARASAUR_MODEL,
  PTERANODON_MODEL,
  RAPTOR_MODEL,
  REFINING_FORGE_MODEL,
  SLINGSHOT_MODEL,
  SMITHY_MODEL,
  STEGO_MODEL,
  STONE_HATCHET_MODEL,
  STONE_PICK_MODEL,
  STORAGE_BOX_MODEL,
  SUPPLY_BEACON_MODEL,
  THATCH_HUT_MODEL,
  TORCH_ITEM_MODEL,
  TRANQ_BOW_MODEL,
  TREX_MODEL,
  TRIKE_MODEL,
  WOODEN_CLUB_MODEL,
  WOODEN_SPEAR_MODEL,
  WOOD_SHELTER_MODEL,
} from "./assets/models.generated.ts";
import type { ArkModelId } from "./types.ts";

interface CatalogEntrySpec {
  readonly id: ArkModelId;
  readonly asset: CompiledModelAsset;
  readonly maxSimultaneousLights: number;
  readonly preservePbr?: boolean;
}

const CATALOG_SPECS: readonly CatalogEntrySpec[] = [
  // 11 Island dinosaurs (4-light budget: sun, hemi, campfire, torch)
  { id: "dodo", asset: DODO_MODEL, maxSimultaneousLights: 4 },
  { id: "dilophosaur", asset: DILOPHOSAUR_MODEL, maxSimultaneousLights: 4 },
  { id: "parasaur", asset: PARASAUR_MODEL, maxSimultaneousLights: 4 },
  { id: "trike", asset: TRIKE_MODEL, maxSimultaneousLights: 4 },
  { id: "raptor", asset: RAPTOR_MODEL, maxSimultaneousLights: 4 },
  { id: "trex", asset: TREX_MODEL, maxSimultaneousLights: 4 },
  { id: "pteranodon", asset: PTERANODON_MODEL, maxSimultaneousLights: 4 },
  { id: "stego", asset: STEGO_MODEL, maxSimultaneousLights: 4 },
  { id: "anky", asset: ANKY_MODEL, maxSimultaneousLights: 4 },
  { id: "carno", asset: CARNO_MODEL, maxSimultaneousLights: 4 },
  { id: "megalodon", asset: MEGALODON_MODEL, maxSimultaneousLights: 4 },
  // Iconic landmarks, ruins & placed structures/stations (4-light budget; metallic pieces preserve PBR IBL)
  { id: "alien-obelisk", asset: ALIEN_OBELISK_MODEL, maxSimultaneousLights: 4, preservePbr: true },
  { id: "supply-beacon", asset: SUPPLY_BEACON_MODEL, maxSimultaneousLights: 4, preservePbr: true },
  { id: "explorer-note", asset: EXPLORER_NOTE_MODEL, maxSimultaneousLights: 4 },
  { id: "campfire", asset: CAMPFIRE_MODEL, maxSimultaneousLights: 4 },
  { id: "thatch-hut", asset: THATCH_HUT_MODEL, maxSimultaneousLights: 4 },
  { id: "wood-shelter", asset: WOOD_SHELTER_MODEL, maxSimultaneousLights: 4 },
  { id: "storage-box", asset: STORAGE_BOX_MODEL, maxSimultaneousLights: 4 },
  { id: "mortar-pestle", asset: MORTAR_PESTLE_MODEL, maxSimultaneousLights: 4 },
  {
    id: "refining-forge",
    asset: REFINING_FORGE_MODEL,
    maxSimultaneousLights: 4,
    preservePbr: true,
  },
  { id: "smithy", asset: SMITHY_MODEL, maxSimultaneousLights: 4, preservePbr: true },
  // ThinInstance-batched tropical foliage & rocks (4-light budget so boulders/palms/bushes catch warm campfire & torch light)
  { id: "palm-tree", asset: PALM_TREE_MODEL, maxSimultaneousLights: 4 },
  { id: "jungle-tree", asset: JUNGLE_TREE_MODEL, maxSimultaneousLights: 4 },
  { id: "island-boulder", asset: ISLAND_BOULDER_MODEL, maxSimultaneousLights: 4 },
  { id: "berry-bush", asset: BERRY_BUSH_MODEL, maxSimultaneousLights: 4 },
  // 10 First-person primitive-to-metal survival tools (4-light budget)
  { id: "stone-pick", asset: STONE_PICK_MODEL, maxSimultaneousLights: 4 },
  { id: "stone-hatchet", asset: STONE_HATCHET_MODEL, maxSimultaneousLights: 4 },
  { id: "metal-pick", asset: METAL_PICK_MODEL, maxSimultaneousLights: 4, preservePbr: true },
  { id: "metal-hatchet", asset: METAL_HATCHET_MODEL, maxSimultaneousLights: 4, preservePbr: true },
  { id: "wooden-spear", asset: WOODEN_SPEAR_MODEL, maxSimultaneousLights: 4 },
  { id: "wooden-club", asset: WOODEN_CLUB_MODEL, maxSimultaneousLights: 4 },
  { id: "slingshot", asset: SLINGSHOT_MODEL, maxSimultaneousLights: 4 },
  { id: "tranq-bow", asset: TRANQ_BOW_MODEL, maxSimultaneousLights: 4 },
  { id: "torch-item", asset: TORCH_ITEM_MODEL, maxSimultaneousLights: 4 },
  { id: "bola-item", asset: BOLA_ITEM_MODEL, maxSimultaneousLights: 4 },
];

export const ARK_MODEL_IDS: readonly ArkModelId[] = CATALOG_SPECS.map((spec) => spec.id);

const METALLIC_LANDMARK_IDS: ReadonlySet<ArkModelId> = new Set([
  "alien-obelisk",
  "supply-beacon",
  "refining-forge",
  "smithy",
  "metal-pick",
  "metal-hatchet",
]);

const THATCH_MAX_ALBEDO_CHANNEL = 0.72;
const EMPTY_ANIMATIONS: readonly string[] = [];

interface PbrLikeMaterial extends Material {
  usePhysicalLightFalloff?: boolean;
  disableLighting?: boolean;
  maxSimultaneousLights?: number;
  metallic?: number | null;
  roughness?: number | null;
  albedoColor?: Color3;
  diffuseColor?: Color3;
  specularColor?: Color3;
  specularPower?: number;
  ambientColor?: Color3;
  emissiveColor?: Color3;
  environmentIntensity?: number;
}

function isPureEmissive(mat: PbrLikeMaterial): boolean {
  if (mat.disableLighting === true) {
    return true;
  }
  const em = mat.emissiveColor;
  return Boolean(em && Math.max(em.r, em.g, em.b) > 0.35);
}

function clampColorMaxChannel(color: Color3, maxAllowed: number): void {
  const maxCh = Math.max(color.r, color.g, color.b);
  if (maxCh > maxAllowed && maxCh > 0) {
    const scale = maxAllowed / maxCh;
    color.set(color.r * scale, color.g * scale, color.b * scale);
  }
}

function normalizeMaterialForScene(material: Material, id: ArkModelId): void {
  const mat = material as PbrLikeMaterial;
  const emissiveOnly = isPureEmissive(mat);
  if ("usePhysicalLightFalloff" in mat) {
    mat.usePhysicalLightFalloff = false;
  }

  // Keep lit 4-light model materials (including thatch-hut, campfire, foliage, dinos) unfrozen
  // so dynamic campfire/torch point lights always compile and bind cleanly at night.
  if (!emissiveOnly) {
    if (material.isFrozen) {
      material.unfreeze();
    }
    if (typeof mat.maxSimultaneousLights === "number" && mat.maxSimultaneousLights < 4) {
      mat.maxSimultaneousLights = 4;
    }
  }

  // Keep thatch-hut warm straw albedo normalized <= 0.72 so night campfire light never clips yellow
  if (id === "thatch-hut" && !emissiveOnly) {
    if (mat.albedoColor) {
      clampColorMaxChannel(mat.albedoColor, THATCH_MAX_ALBEDO_CHANNEL);
    }
    if (mat.diffuseColor) {
      clampColorMaxChannel(mat.diffuseColor, THATCH_MAX_ALBEDO_CHANNEL);
    }
    if (typeof mat.roughness === "number" && mat.roughness < 0.82) {
      mat.roughness = 0.82;
    }
    if (mat.specularColor) {
      mat.specularColor.set(0.05, 0.05, 0.05);
    }
  }

  // Keep island boulders matte so sunlit coastal limestone facets never blow out neon-yellow
  if (id === "island-boulder" && !emissiveOnly) {
    if (typeof mat.roughness === "number" && mat.roughness < 0.88) {
      mat.roughness = 0.88;
    }
    if (mat.specularColor) {
      mat.specularColor.set(0.04, 0.04, 0.04);
    }
    if (typeof mat.specularPower === "number") {
      mat.specularPower = 12;
    }
  }

  // Lift dark gunmetal/iron PBR/Standard response on metallic landmarks, metal stations & tools
  // so architectural ribbing & forged steel blades read crisply across day, fog, and night skies.
  if (METALLIC_LANDMARK_IDS.has(id) && !emissiveOnly) {
    if (typeof mat.metallic === "number" && mat.metallic > 0.36) {
      mat.metallic = 0.36;
    }
    if (typeof mat.roughness === "number" && mat.roughness < 0.36) {
      mat.roughness = 0.36;
    }
    if (mat.albedoColor) {
      const maxCh = Math.max(mat.albedoColor.r, mat.albedoColor.g, mat.albedoColor.b);
      if (maxCh < 0.32) {
        mat.albedoColor.set(
          Math.max(mat.albedoColor.r, 0.115),
          Math.max(mat.albedoColor.g, 0.15),
          Math.max(mat.albedoColor.b, 0.195),
        );
      }
    }
    if (mat.diffuseColor) {
      const maxCh = Math.max(mat.diffuseColor.r, mat.diffuseColor.g, mat.diffuseColor.b);
      if (maxCh < 0.55) {
        mat.diffuseColor.set(
          Math.max(mat.diffuseColor.r, 0.34),
          Math.max(mat.diffuseColor.g, 0.41),
          Math.max(mat.diffuseColor.b, 0.48),
        );
      }
    }
    if (mat.ambientColor) {
      mat.ambientColor.set(
        Math.max(mat.ambientColor.r, 0.14),
        Math.max(mat.ambientColor.g, 0.18),
        Math.max(mat.ambientColor.b, 0.22),
      );
    }
    if (typeof mat.environmentIntensity === "number") {
      mat.environmentIntensity = Math.max(mat.environmentIntensity, 1.25);
    }
  }

  if ("disableLighting" in mat && mat.disableLighting === true && !material.isFrozen) {
    material.freeze();
  }
}

export interface ArkModelCatalogOptions {
  readonly loader?: ModelContainerLoader;
  readonly onAllLoaded?: () => void;
}

/**
 * Manages asynchronous loading, light-budget capping, animation metadata, and instancing
 * for all 35 compiled `.glb` models in `ark-survival`.
 */
export class ArkModelCatalog {
  private readonly scene: Scene;
  private readonly assets = new Map<ArkModelId, ManagedModelAsset>();
  private readonly loadedIds = new Set<ArkModelId>();
  private readonly onAllLoaded: (() => void) | undefined;
  private disposed = false;
  private ready = false;

  constructor(scene: Scene, options: ArkModelCatalogOptions = {}) {
    this.scene = scene;
    this.onAllLoaded = options.onAllLoaded;

    if (scene.isDisposed) {
      return;
    }

    for (const spec of CATALOG_SPECS) {
      this.assets.set(
        spec.id,
        createManagedModelAsset(spec.asset, scene, {
          maxSimultaneousLights: spec.maxSimultaneousLights,
          ...(spec.preservePbr ? { optimizeTexturelessPbr: false } : {}),
          ...(options.loader ? { loader: options.loader } : {}),
        }),
      );
    }

    // In headless NullEngine unit tests without a mock loader, stay synchronous with procedural fallbacks
    const isHeadless = !scene.getEngine().getRenderingCanvas();
    if (isHeadless && !options.loader) {
      this.ready = true;
      return;
    }

    void this.loadAll();
  }

  areModelsReady(): boolean {
    return this.ready;
  }

  getLoadedCount(): number {
    return this.loadedIds.size;
  }

  getTotalCount(): number {
    return this.assets.size;
  }

  isLoaded(id: ArkModelId): boolean {
    return this.assets.get(id)?.isLoaded() ?? false;
  }

  getAssetSpec(id: ArkModelId): CompiledModelAsset | undefined {
    return this.assets.get(id)?.asset;
  }

  getAnimationNames(id: ArkModelId): readonly string[] {
    const managed = this.assets.get(id);
    if (!managed) {
      return EMPTY_ANIMATIONS;
    }
    return managed.asset.animations;
  }

  private isInactive(): boolean {
    return this.disposed || this.scene.isDisposed;
  }

  instantiate(id: ArkModelId, options: ModelInstanceOptions = {}): ModelInstance | null {
    if (this.isInactive()) {
      return null;
    }
    const managed = this.assets.get(id);
    if (!managed || !managed.isLoaded()) {
      return null;
    }
    const inst = managed.instantiate(options);
    if (inst) {
      for (const mesh of inst.root.getChildMeshes(false)) {
        mesh.isPickable = false;
      }
    }
    return inst;
  }

  /**
   * Resynchronizes `_lightSources` on every loaded `AssetContainer` source mesh.
   * Babylon `InstancedMesh` delegates `lightSources` to its `_sourceMesh`, which lives
   * inside the `AssetContainer` (outside `scene.meshes`) and is therefore skipped by
   * `Light._resyncMeshes()` whenever dynamic point lights toggle enabled/disabled.
   */
  resyncContainerLights(light?: Light): void {
    if (this.isInactive()) {
      return;
    }
    const disposeOnDisable = light ? !light.isEnabled() : true;
    for (const managed of this.assets.values()) {
      const container = managed.getContainer();
      if (!container) {
        continue;
      }
      for (const mesh of container.meshes) {
        if (light) {
          if (typeof mesh._resyncLightSource === "function") {
            mesh._resyncLightSource(light);
          }
        } else if (typeof mesh._resyncLightSources === "function") {
          mesh._resyncLightSources();
        }
        if (mesh instanceof Mesh && mesh.instances.length > 0) {
          for (let i = 0; i < mesh.instances.length; i += 1) {
            const inst = mesh.instances[i];
            if (inst && typeof inst._markSubMeshesAsLightDirty === "function") {
              inst._markSubMeshesAsLightDirty(disposeOnDisable);
            }
          }
        }
      }
    }
  }

  private async loadAll(): Promise<void> {
    if (this.isInactive()) {
      return;
    }

    await Promise.all(
      ARK_MODEL_IDS.map(async (id) => {
        if (this.isInactive()) {
          return;
        }
        const managed = this.assets.get(id);
        if (!managed) {
          return;
        }
        const ok = await managed.ensureLoaded();
        if (!ok || this.isInactive()) {
          return;
        }
        const container = managed.getContainer();
        if (container) {
          for (const mat of container.materials) {
            normalizeMaterialForScene(mat, id);
          }
          for (const mesh of container.meshes) {
            mesh.isPickable = false;
            if (typeof mesh._resyncLightSources === "function") {
              mesh._resyncLightSources();
            }
          }
        }
        this.loadedIds.add(id);
      }),
    );

    if (this.isInactive()) {
      return;
    }
    this.ready = true;
    this.onAllLoaded?.();
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    for (const managed of this.assets.values()) {
      managed.dispose();
    }
    this.assets.clear();
    this.loadedIds.clear();
  }
}
