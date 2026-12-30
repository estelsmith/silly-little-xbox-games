import type { Light } from "@babylonjs/core/Lights/light";
import type { Material } from "@babylonjs/core/Materials/material";
import type { Color3 } from "@babylonjs/core/Maths/math.color";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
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
  ENEMY_ATLAN_TITAN_MODEL,
  ENEMY_HELL_KNIGHT_MODEL,
  ENEMY_IMP_STALKER_MODEL,
  ENEMY_MANCUBUS_MODEL,
  ENEMY_SHIELD_SOLDIER_MODEL,
  ENEMY_VAGARY_BOSS_MODEL,
  PICKUP_AMMO_MODEL,
  PICKUP_ARMOR_MODEL,
  PICKUP_ESSENCE_MODEL,
  PICKUP_GOLD_MODEL,
  PICKUP_HEALTH_MODEL,
  PICKUP_RUBY_MODEL,
  PICKUP_SHELLS_MODEL,
  PICKUP_SIGIL_MODEL,
  PICKUP_WRAITHSTONE_MODEL,
  PROP_BRAZIER_MODEL,
  PROP_GOTHIC_ARCH_MODEL,
  PROP_SENTINEL_SHRINE_MODEL,
  PROP_WAR_BANNER_MODEL,
  SLAYER_DIORAMA_MODEL,
  VM_ACCELERATOR_MODEL,
  VM_ATLAN_GAUNTLET_MODEL,
  VM_BFC_MODEL,
  VM_CHAINSHOT_MODEL,
  VM_COMBAT_SHOTGUN_MODEL,
  VM_IMPALER_MODEL,
  VM_MELEE_FLAIL_MODEL,
  VM_MELEE_GAUNTLET_MODEL,
  VM_SHIELD_SAW_MODEL,
  VM_SHREDDER_MODEL,
  VM_SUPER_SHOTGUN_MODEL,
} from "./assets/models.generated.ts";
import type { HellbreakerModelId } from "./types.ts";

const MAX_SCENE_LIGHTS = 4;
const DISTANT_SKYBOX_LIGHTS = 2;

const PBR_DIRECT_INTENSITY_MIN = 1.48;
const PBR_ENV_INTENSITY_MIN = 0.92;
const PBR_SPECULAR_INTENSITY_MIN = 1.05;

interface CatalogEntrySpec {
  readonly id: HellbreakerModelId;
  readonly asset: CompiledModelAsset;
  readonly maxSimultaneousLights: number;
}

const CATALOG_SPECS: readonly CatalogEntrySpec[] = [
  // Critical Tier-1 Title Vista & Wave 1 models first so default load ordering prioritizes Title & Wave 1
  { id: "slayer-diorama", asset: SLAYER_DIORAMA_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  {
    id: "prop-sentinel-shrine",
    asset: PROP_SENTINEL_SHRINE_MODEL,
    maxSimultaneousLights: MAX_SCENE_LIGHTS,
  },
  {
    id: "prop-gothic-arch",
    asset: PROP_GOTHIC_ARCH_MODEL,
    maxSimultaneousLights: MAX_SCENE_LIGHTS,
  },
  { id: "prop-brazier", asset: PROP_BRAZIER_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "prop-war-banner", asset: PROP_WAR_BANNER_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  {
    id: "enemy-atlan-titan",
    asset: ENEMY_ATLAN_TITAN_MODEL,
    maxSimultaneousLights: DISTANT_SKYBOX_LIGHTS,
  },
  { id: "vm-shield-saw", asset: VM_SHIELD_SAW_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  {
    id: "vm-combat-shotgun",
    asset: VM_COMBAT_SHOTGUN_MODEL,
    maxSimultaneousLights: MAX_SCENE_LIGHTS,
  },
  {
    id: "vm-melee-gauntlet",
    asset: VM_MELEE_GAUNTLET_MODEL,
    maxSimultaneousLights: MAX_SCENE_LIGHTS,
  },
  {
    id: "enemy-imp-stalker",
    asset: ENEMY_IMP_STALKER_MODEL,
    maxSimultaneousLights: MAX_SCENE_LIGHTS,
  },
  {
    id: "enemy-shield-soldier",
    asset: ENEMY_SHIELD_SOLDIER_MODEL,
    maxSimultaneousLights: MAX_SCENE_LIGHTS,
  },
  { id: "pickup-health", asset: PICKUP_HEALTH_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "pickup-armor", asset: PICKUP_ARMOR_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "pickup-shells", asset: PICKUP_SHELLS_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "pickup-gold", asset: PICKUP_GOLD_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  // Tier-2 background streaming models (Wave 2-5 enemies, later firearms/melees, rare pickups)
  {
    id: "vm-super-shotgun",
    asset: VM_SUPER_SHOTGUN_MODEL,
    maxSimultaneousLights: MAX_SCENE_LIGHTS,
  },
  { id: "vm-accelerator", asset: VM_ACCELERATOR_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "vm-chainshot", asset: VM_CHAINSHOT_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "vm-shredder", asset: VM_SHREDDER_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "vm-impaler", asset: VM_IMPALER_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "vm-bfc", asset: VM_BFC_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "vm-melee-flail", asset: VM_MELEE_FLAIL_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  {
    id: "vm-atlan-gauntlet",
    asset: VM_ATLAN_GAUNTLET_MODEL,
    maxSimultaneousLights: MAX_SCENE_LIGHTS,
  },
  {
    id: "enemy-hell-knight",
    asset: ENEMY_HELL_KNIGHT_MODEL,
    maxSimultaneousLights: MAX_SCENE_LIGHTS,
  },
  { id: "enemy-mancubus", asset: ENEMY_MANCUBUS_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  {
    id: "enemy-vagary-boss",
    asset: ENEMY_VAGARY_BOSS_MODEL,
    maxSimultaneousLights: MAX_SCENE_LIGHTS,
  },
  { id: "pickup-ammo", asset: PICKUP_AMMO_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "pickup-ruby", asset: PICKUP_RUBY_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  {
    id: "pickup-wraithstone",
    asset: PICKUP_WRAITHSTONE_MODEL,
    maxSimultaneousLights: MAX_SCENE_LIGHTS,
  },
  { id: "pickup-essence", asset: PICKUP_ESSENCE_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
  { id: "pickup-sigil", asset: PICKUP_SIGIL_MODEL, maxSimultaneousLights: MAX_SCENE_LIGHTS },
];

interface LightCappedPbrMaterial extends Material {
  usePhysicalLightFalloff?: boolean;
  disableLighting?: boolean;
  unlit?: boolean;
  maxSimultaneousLights?: number;
  directIntensity?: number;
  environmentIntensity?: number;
  specularIntensity?: number;
  ambientColor?: Color3;
}

function normalizeMaterialForScene(material: Material, maxLights: number): void {
  const mat = material as LightCappedPbrMaterial;
  const clamped = Math.max(1, Math.min(MAX_SCENE_LIGHTS, Math.floor(maxLights)));

  if ("usePhysicalLightFalloff" in mat) {
    mat.usePhysicalLightFalloff = false;
  }

  const isUnlit = mat.disableLighting === true || mat.unlit === true;
  if (!isUnlit) {
    if (material.isFrozen) {
      material.unfreeze();
    }
    if (typeof mat.maxSimultaneousLights === "number") {
      mat.maxSimultaneousLights = Math.min(mat.maxSimultaneousLights, clamped);
    }

    // Preserve packed PBR albedo/roughness/normal maps while lifting fire-vs-storm specular & shadow fill
    if (material.getClassName() === "PBRMaterial") {
      if (typeof mat.directIntensity === "number") {
        mat.directIntensity = Math.max(mat.directIntensity, PBR_DIRECT_INTENSITY_MIN);
      }
      if (typeof mat.environmentIntensity === "number") {
        mat.environmentIntensity = Math.max(mat.environmentIntensity, PBR_ENV_INTENSITY_MIN);
      }
      if (typeof mat.specularIntensity === "number") {
        mat.specularIntensity = Math.max(mat.specularIntensity, PBR_SPECULAR_INTENSITY_MIN);
      }
      if (mat.ambientColor) {
        const lum = mat.ambientColor.r + mat.ambientColor.g + mat.ambientColor.b;
        if (lum < 0.05) {
          mat.ambientColor.set(0.34, 0.38, 0.44);
        }
      }
    }
  } else if (!material.isFrozen) {
    material.freeze();
  }
}

export const MAX_CONCURRENT_MODEL_LOADS = 6;

/**
 * Critical Tier-1 models visible on the Title Screen vista and during Wave 1
 * Outer Viaduct combat. Loaded first behind the gothic loading overlay so the
 * game reaches a crisp, animated Title Screen & stutter-free Wave 1 quickly,
 * while Wave 2-5 enemies, later firearms/melees, and rare pickups stream
 * silently in the background via Tier 2.
 */
export const TIER1_STARTUP_MODEL_IDS: readonly HellbreakerModelId[] = [
  "slayer-diorama",
  "prop-sentinel-shrine",
  "prop-gothic-arch",
  "prop-brazier",
  "prop-war-banner",
  "enemy-atlan-titan",
  "vm-shield-saw",
  "vm-combat-shotgun",
  "vm-melee-gauntlet",
  "enemy-imp-stalker",
  "enemy-shield-soldier",
  "pickup-health",
  "pickup-armor",
  "pickup-shells",
  "pickup-gold",
];

export interface ProgressiveModelLoadOptions {
  /** Sliding-window worker pool concurrency (defaults to `MAX_CONCURRENT_MODEL_LOADS`). */
  readonly concurrency?: number;
  /** Optional subset of model IDs to load in this pass (defaults to all remaining models). */
  readonly ids?: readonly HellbreakerModelId[];
  readonly yieldFrame?: () => Promise<void>;
  readonly onModelLoaded?: (loaded: number, total: number, id: HellbreakerModelId) => void;
}

interface HellbreakerInstanceOptions extends ModelInstanceOptions {
  readonly parent?: TransformNode;
}

/**
 * Manages two-tier priority sliding-window asynchronous loading, packed PBR material tuning,
 * light-budget capping (<= 4 lights), and instancing for all 31 compiled `.glb` models in `hellbreaker`.
 */
export class HellbreakerModelCatalog {
  static readonly MODEL_IDS: readonly HellbreakerModelId[] = CATALOG_SPECS.map((spec) => spec.id);

  private readonly scene: Scene;
  private readonly assets = new Map<HellbreakerModelId, ManagedModelAsset>();
  private readonly maxLightsById = new Map<HellbreakerModelId, number>();
  private readonly loadedIds = new Set<HellbreakerModelId>();
  private readonly hasCustomLoader: boolean;
  private readonly skipNetworkLoad: boolean;
  private activeLoadPromise: Promise<number> | null = null;
  private activeQueue: HellbreakerModelId[] = [];
  private disposed = false;

  constructor(scene: Scene, options?: { readonly loader?: ModelContainerLoader }) {
    this.scene = scene;
    this.hasCustomLoader = options?.loader !== undefined;
    const isHeadless = !scene.getEngine().getRenderingCanvas();
    this.skipNetworkLoad = isHeadless && !this.hasCustomLoader;

    if (scene.isDisposed) {
      return;
    }

    for (let i = 0; i < CATALOG_SPECS.length; i += 1) {
      const spec = CATALOG_SPECS[i];
      if (!spec) {
        continue;
      }
      this.maxLightsById.set(spec.id, spec.maxSimultaneousLights);
      this.assets.set(
        spec.id,
        createManagedModelAsset(spec.asset, scene, {
          maxSimultaneousLights: spec.maxSimultaneousLights,
          optimizeTexturelessPbr: false,
          ...(options?.loader ? { loader: options.loader } : {}),
        }),
      );
    }
  }

  private isInactive(): boolean {
    return this.disposed || this.scene.isDisposed;
  }

  ensureAllLoaded(): Promise<number> {
    if (this.isInactive() || this.skipNetworkLoad) {
      return Promise.resolve(0);
    }
    if (this.loadedIds.size >= this.assets.size) {
      return Promise.resolve(this.loadedIds.size);
    }
    const defaultConcurrency = this.hasCustomLoader ? this.assets.size : MAX_CONCURRENT_MODEL_LOADS;
    if (this.activeLoadPromise !== null && this.activeQueue.length === 0) {
      return this.activeLoadPromise.then(() =>
        this.loadedIds.size >= this.assets.size
          ? this.loadedIds.size
          : this.loadProgressive({ concurrency: defaultConcurrency }),
      );
    }
    return this.loadProgressive({ concurrency: defaultConcurrency });
  }

  preloadAll(): Promise<number> {
    return this.ensureAllLoaded();
  }

  async loadProgressive(options: ProgressiveModelLoadOptions = {}): Promise<number> {
    if (this.isInactive()) {
      return 0;
    }
    if (this.skipNetworkLoad) {
      await options.yieldFrame?.();
      return 0;
    }

    const requestedIds = options.ids ?? HellbreakerModelCatalog.MODEL_IDS;
    const seen = new Set<HellbreakerModelId>();
    const uniqueTargetIds: HellbreakerModelId[] = [];
    for (let i = 0; i < requestedIds.length; i += 1) {
      const id = requestedIds[i];
      if (id && this.assets.has(id) && !seen.has(id)) {
        seen.add(id);
        uniqueTargetIds.push(id);
      }
    }

    const total = uniqueTargetIds.length;
    let completed = 0;
    const pendingIds: HellbreakerModelId[] = [];
    for (let i = 0; i < uniqueTargetIds.length; i += 1) {
      const id = uniqueTargetIds[i];
      if (!id) {
        continue;
      }
      if (this.loadedIds.has(id)) {
        completed += 1;
      } else {
        pendingIds.push(id);
      }
    }

    if (pendingIds.length === 0) {
      return this.loadedIds.size;
    }

    const rawConcurrency = options.concurrency ?? MAX_CONCURRENT_MODEL_LOADS;
    const workerCount = Math.min(
      pendingIds.length,
      Number.isFinite(rawConcurrency)
        ? Math.max(1, Math.floor(rawConcurrency))
        : MAX_CONCURRENT_MODEL_LOADS,
    );

    const queue = [...pendingIds];
    this.activeQueue = queue;

    const run = (async (): Promise<number> => {
      const runWorker = async (): Promise<void> => {
        while (!this.isInactive()) {
          const id = queue.shift();
          if (!id) {
            return;
          }
          const ok = await this.loadSingleModel(id);
          if (this.isInactive()) {
            return;
          }
          if (ok) {
            completed += 1;
            options.onModelLoaded?.(completed, total, id);
          }
          if (options.yieldFrame && queue.length > 0) {
            await options.yieldFrame();
          }
        }
      };

      const workers: Promise<void>[] = [];
      for (let i = 0; i < workerCount; i += 1) {
        workers.push(runWorker());
      }
      await Promise.all(workers);

      if (this.activeQueue === queue) {
        this.activeQueue = [];
      }
      return this.isInactive() ? 0 : this.loadedIds.size;
    })().finally(() => {
      if (this.activeLoadPromise === run) {
        this.activeLoadPromise = null;
      }
    });

    this.activeLoadPromise = run;
    return run;
  }

  /**
   * Bumps a still-queued model ID to the front of the active background streaming queue
   * so on-demand weapon equips, Wave 2-5 enemies, or pickups get their compiled model next.
   */
  prioritize(id: HellbreakerModelId): void {
    if (this.isInactive() || this.loadedIds.has(id)) {
      return;
    }
    const idx = this.activeQueue.indexOf(id);
    if (idx > 0) {
      this.activeQueue.splice(idx, 1);
      this.activeQueue.unshift(id);
    }
  }

  areModelsReady(): boolean {
    return this.skipNetworkLoad || this.loadedIds.size >= this.assets.size;
  }

  getRemainingIds(): HellbreakerModelId[] {
    return HellbreakerModelCatalog.MODEL_IDS.filter((id) => !this.loadedIds.has(id));
  }

  isLoaded(id: HellbreakerModelId): boolean {
    return this.assets.get(id)?.isLoaded() ?? false;
  }

  getLoadedCount(): number {
    return this.loadedIds.size;
  }

  getTotalCount(): number {
    return this.assets.size;
  }

  getAssetSpec(id: HellbreakerModelId): CompiledModelAsset | undefined {
    return this.assets.get(id)?.asset;
  }

  instantiate(id: HellbreakerModelId, options?: HellbreakerInstanceOptions): ModelInstance | null {
    if (this.isInactive()) {
      return null;
    }
    const managed = this.assets.get(id);
    if (!managed || !managed.isLoaded()) {
      return null;
    }

    const defaultMaxLights = this.maxLightsById.get(id) ?? MAX_SCENE_LIGHTS;
    const clampedLights =
      options?.maxSimultaneousLights !== undefined
        ? Math.max(1, Math.min(MAX_SCENE_LIGHTS, Math.floor(options.maxSimultaneousLights)))
        : undefined;

    const inst = managed.instantiate({
      ...(options?.namePrefix !== undefined ? { namePrefix: options.namePrefix } : {}),
      ...(clampedLights !== undefined ? { maxSimultaneousLights: clampedLights } : {}),
      ...(options?.freezeWorldMatrix !== undefined
        ? { freezeWorldMatrix: options.freezeWorldMatrix }
        : {}),
      ...(options?.doNotInstantiate !== undefined
        ? { doNotInstantiate: options.doNotInstantiate }
        : {}),
    });

    if (!inst) {
      return null;
    }

    if (options?.parent) {
      inst.root.parent = options.parent;
    }

    const effectiveCap = clampedLights ?? defaultMaxLights;
    const childMeshes = inst.root.getChildMeshes(false);
    for (let i = 0; i < childMeshes.length; i += 1) {
      const mesh = childMeshes[i];
      if (!mesh) {
        continue;
      }
      mesh.isPickable = false;
      if (mesh.material) {
        normalizeMaterialForScene(mesh.material, effectiveCap);
      }
    }

    return inst;
  }

  private resyncManagedContainerLights(managed: ManagedModelAsset, light?: Light): void {
    const container = managed.getContainer();
    if (!container) {
      return;
    }
    const disposeOnDisable = light ? !light.isEnabled() : true;
    for (let i = 0; i < container.meshes.length; i += 1) {
      const mesh = container.meshes[i];
      if (!mesh) {
        continue;
      }
      if (light) {
        if (typeof mesh._resyncLightSource === "function") {
          mesh._resyncLightSource(light);
        }
      } else if (typeof mesh._resyncLightSources === "function") {
        mesh._resyncLightSources();
      }
      if (mesh instanceof Mesh && mesh.instances.length > 0) {
        for (let j = 0; j < mesh.instances.length; j += 1) {
          const inst = mesh.instances[j];
          if (inst && typeof inst._markSubMeshesAsLightDirty === "function") {
            inst._markSubMeshesAsLightDirty(disposeOnDisable);
          }
        }
      }
    }
  }

  /**
   * Resynchronizes `_lightSources` on a single loaded model's `AssetContainer` so
   * incremental Tier-2 upgrades never dirty unrelated scene instances.
   */
  resyncContainerLightsForModel(id: HellbreakerModelId): void {
    if (this.isInactive()) {
      return;
    }
    const managed = this.assets.get(id);
    if (managed) {
      this.resyncManagedContainerLights(managed);
    }
  }

  /**
   * Resynchronizes `_lightSources` on every loaded `AssetContainer` source mesh whenever
   * dynamic pooled PointLights toggle enabled/disabled so `InstancedMesh` surfaces stay lit.
   */
  resyncContainerLights(light?: Light): void {
    if (this.isInactive()) {
      return;
    }
    for (const managed of this.assets.values()) {
      this.resyncManagedContainerLights(managed, light);
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.activeLoadPromise = null;
    this.activeQueue = [];
    for (const managed of this.assets.values()) {
      managed.dispose();
    }
    this.assets.clear();
    this.maxLightsById.clear();
    this.loadedIds.clear();
  }

  private async loadSingleModel(id: HellbreakerModelId): Promise<boolean> {
    if (this.isInactive()) {
      return false;
    }
    if (this.loadedIds.has(id)) {
      return true;
    }
    const managed = this.assets.get(id);
    if (!managed) {
      return false;
    }
    const ok = await managed.ensureLoaded();
    if (!ok || this.isInactive()) {
      return false;
    }
    const maxLights = this.maxLightsById.get(id) ?? MAX_SCENE_LIGHTS;
    const container = managed.getContainer();
    if (container) {
      for (let i = 0; i < container.materials.length; i += 1) {
        const mat = container.materials[i];
        if (mat) {
          normalizeMaterialForScene(mat, maxLights);
        }
      }
      if (Array.isArray(container.animationGroups)) {
        for (let i = 0; i < container.animationGroups.length; i += 1) {
          container.animationGroups[i]?.stop();
        }
      }
      for (let i = 0; i < container.meshes.length; i += 1) {
        const mesh = container.meshes[i];
        if (!mesh) {
          continue;
        }
        mesh.isPickable = false;
        if (typeof mesh._resyncLightSources === "function") {
          mesh._resyncLightSources();
        }
      }
    }
    this.loadedIds.add(id);
    return true;
  }
}
