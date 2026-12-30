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
  BERRY_HANDFUL_MODEL,
  BOLA_ITEM_MODEL,
  CAMPFIRE_MODEL,
  CARNO_MODEL,
  COOKED_MEAT_MODEL,
  CROSSBOW_MODEL,
  DILOPHOSAUR_MODEL,
  DODO_MODEL,
  FIELD_JOURNAL_MODEL,
  ISLAND_BOULDER_MODEL,
  JUNGLE_TREE_MODEL,
  MEGALODON_MODEL,
  METAL_HATCHET_MODEL,
  METAL_PICK_MODEL,
  METAL_PIKE_MODEL,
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
  SURVIVOR_HANDS_MODEL,
  SURVIVOR_MODEL,
  THATCH_HUT_MODEL,
  TORCH_ITEM_MODEL,
  TRANQ_BOW_MODEL,
  TREX_MODEL,
  TRIKE_MODEL,
  WOODEN_CLUB_MODEL,
  WOODEN_SPEAR_MODEL,
  WOOD_SHELTER_MODEL,
} from "./assets/models.generated.ts";
import type { PrimalModelId } from "./types.ts";

interface CatalogEntrySpec {
  readonly id: PrimalModelId;
  readonly asset: CompiledModelAsset;
  readonly maxSimultaneousLights: number;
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
  // Iconic landmarks, ruins & placed structures/stations (4-light budget, full UV-PBR preserved)
  { id: "alien-obelisk", asset: ALIEN_OBELISK_MODEL, maxSimultaneousLights: 4 },
  { id: "supply-beacon", asset: SUPPLY_BEACON_MODEL, maxSimultaneousLights: 4 },
  { id: "field-journal", asset: FIELD_JOURNAL_MODEL, maxSimultaneousLights: 4 },
  { id: "campfire", asset: CAMPFIRE_MODEL, maxSimultaneousLights: 4 },
  { id: "thatch-hut", asset: THATCH_HUT_MODEL, maxSimultaneousLights: 4 },
  { id: "wood-shelter", asset: WOOD_SHELTER_MODEL, maxSimultaneousLights: 4 },
  { id: "storage-box", asset: STORAGE_BOX_MODEL, maxSimultaneousLights: 4 },
  { id: "mortar-pestle", asset: MORTAR_PESTLE_MODEL, maxSimultaneousLights: 4 },
  { id: "refining-forge", asset: REFINING_FORGE_MODEL, maxSimultaneousLights: 4 },
  { id: "smithy", asset: SMITHY_MODEL, maxSimultaneousLights: 4 },
  // ThinInstance-batched tropical foliage & rocks (4-light budget so boulders/palms/bushes catch warm campfire & torch light)
  { id: "palm-tree", asset: PALM_TREE_MODEL, maxSimultaneousLights: 4 },
  { id: "jungle-tree", asset: JUNGLE_TREE_MODEL, maxSimultaneousLights: 4 },
  { id: "island-boulder", asset: ISLAND_BOULDER_MODEL, maxSimultaneousLights: 4 },
  { id: "berry-bush", asset: BERRY_BUSH_MODEL, maxSimultaneousLights: 4 },
  // 14 held survival tools, weapons & foods shared by 1P and 3P (4-light budget, full UV-PBR preserved)
  { id: "stone-pick", asset: STONE_PICK_MODEL, maxSimultaneousLights: 4 },
  { id: "stone-hatchet", asset: STONE_HATCHET_MODEL, maxSimultaneousLights: 4 },
  { id: "metal-pick", asset: METAL_PICK_MODEL, maxSimultaneousLights: 4 },
  { id: "metal-hatchet", asset: METAL_HATCHET_MODEL, maxSimultaneousLights: 4 },
  { id: "wooden-spear", asset: WOODEN_SPEAR_MODEL, maxSimultaneousLights: 4 },
  { id: "wooden-club", asset: WOODEN_CLUB_MODEL, maxSimultaneousLights: 4 },
  { id: "slingshot", asset: SLINGSHOT_MODEL, maxSimultaneousLights: 4 },
  { id: "tranq-bow", asset: TRANQ_BOW_MODEL, maxSimultaneousLights: 4 },
  { id: "torch-item", asset: TORCH_ITEM_MODEL, maxSimultaneousLights: 4 },
  { id: "bola-item", asset: BOLA_ITEM_MODEL, maxSimultaneousLights: 4 },
  { id: "metal-pike", asset: METAL_PIKE_MODEL, maxSimultaneousLights: 4 },
  { id: "crossbow", asset: CROSSBOW_MODEL, maxSimultaneousLights: 4 },
  { id: "cooked-meat", asset: COOKED_MEAT_MODEL, maxSimultaneousLights: 4 },
  { id: "berry-handful", asset: BERRY_HANDFUL_MODEL, maxSimultaneousLights: 4 },
  // Sculpted 1P survivor hands & 17-bone rigged 3P organic survivor (4-light budget, full UV-PBR preserved)
  { id: "survivor-hands", asset: SURVIVOR_HANDS_MODEL, maxSimultaneousLights: 4 },
  { id: "survivor", asset: SURVIVOR_MODEL, maxSimultaneousLights: 4 },
];

export const PRIMAL_MODEL_IDS: readonly PrimalModelId[] = CATALOG_SPECS.map((spec) => spec.id);
export const MAX_CONCURRENT_MODEL_LOADS = 6;

/**
 * Critical Tier-1 models visible on the Title Screen and South Beach spawn.
 * Loaded first behind the loading overlay so the game becomes playable quickly,
 * while distant-biome dinos, non-starter tools, unbuilt structures, and the 3P
 * survivor stream silently in the background via Tier 2.
 */
export const TIER1_STARTUP_MODEL_IDS: readonly PrimalModelId[] = [
  "alien-obelisk",
  "palm-tree",
  "jungle-tree",
  "island-boulder",
  "berry-bush",
  "supply-beacon",
  "field-journal",
  "dodo",
  "parasaur",
  "dilophosaur",
  "survivor-hands",
  "stone-pick",
];

const METALLIC_LANDMARK_IDS: ReadonlySet<PrimalModelId> = new Set([
  "alien-obelisk",
  "supply-beacon",
  "refining-forge",
  "smithy",
  "metal-pick",
  "metal-hatchet",
  "metal-pike",
  "crossbow",
]);

const THATCH_MAX_ALBEDO_CHANNEL = 0.72;
const THATCH_TEXTURED_MAX_ALBEDO_CHANNEL = 0.84;
const PBR_ORGANIC_ENV_INTENSITY = 1.12;
const PBR_METALLIC_ENV_INTENSITY = 1.22;
const PURE_EMISSIVE_NAME_PATTERN = /flame|plasma|core|holo|crystal/i;
const PURE_EMISSIVE_INTENSITY_THRESHOLD = 1.5;
const EMPTY_ANIMATIONS: readonly string[] = [];

interface PbrLikeMaterial extends Material {
  usePhysicalLightFalloff?: boolean;
  disableLighting?: boolean;
  unlit?: boolean;
  emissiveIntensity?: number;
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
  albedoTexture?: unknown;
  bumpTexture?: unknown;
  metallicTexture?: unknown;
  emissiveTexture?: unknown;
  ambientTexture?: unknown;
  opacityTexture?: unknown;
}

function hasPbrSurfaceTextures(mat: PbrLikeMaterial): boolean {
  return Boolean(mat.albedoTexture || mat.bumpTexture || mat.metallicTexture || mat.ambientTexture);
}

function hasEmissiveEnabled(mat: PbrLikeMaterial): boolean {
  const em = mat.emissiveColor;
  const hasBrightColor = Boolean(em && Math.max(em.r, em.g, em.b) > 0.01);
  if (mat.emissiveTexture) {
    return !em || hasBrightColor;
  }
  return hasBrightColor;
}

function isPureEmissivePbr(mat: PbrLikeMaterial): boolean {
  if (!("unlit" in mat) || !hasEmissiveEnabled(mat)) {
    return false;
  }
  if (
    typeof mat.emissiveIntensity === "number" &&
    mat.emissiveIntensity >= PURE_EMISSIVE_INTENSITY_THRESHOLD
  ) {
    return true;
  }
  return PURE_EMISSIVE_NAME_PATTERN.test(mat.name);
}

function isPureEmissive(mat: PbrLikeMaterial): boolean {
  if (mat.disableLighting === true || mat.unlit === true) {
    return true;
  }
  if (isPureEmissivePbr(mat)) {
    return true;
  }
  // Lit PBR surfaces carrying albedo/normal/ORM maps with emissive circuit accents remain lit
  if (hasPbrSurfaceTextures(mat)) {
    return false;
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

function normalizeMaterialForScene(material: Material, id: PrimalModelId): void {
  const mat = material as PbrLikeMaterial;
  const pureEmissivePbr = isPureEmissivePbr(mat);
  const emissiveOnly = pureEmissivePbr || isPureEmissive(mat);
  const hasOrmTexture = Boolean(mat.metallicTexture);
  const hasAlbedoTexture = Boolean(mat.albedoTexture);

  // Pure flame/plasma/core/holo PBR emissives skip 4-light directional/point shader work
  // and stay frozen while preserving their authored emissive texture + intensity glow.
  if (pureEmissivePbr) {
    if (material.isFrozen) {
      material.unfreeze();
    }
    mat.unlit = true;
    material.freeze();
    return;
  }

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
    if (typeof mat.environmentIntensity === "number") {
      mat.environmentIntensity = METALLIC_LANDMARK_IDS.has(id)
        ? PBR_METALLIC_ENV_INTENSITY
        : PBR_ORGANIC_ENV_INTENSITY;
    }
  }

  // Keep thatch-hut warm straw albedo normalized so night campfire light never clips yellow
  if (id === "thatch-hut" && !emissiveOnly) {
    const maxThatchCh = hasAlbedoTexture
      ? THATCH_TEXTURED_MAX_ALBEDO_CHANNEL
      : THATCH_MAX_ALBEDO_CHANNEL;
    if (mat.albedoColor) {
      clampColorMaxChannel(mat.albedoColor, maxThatchCh);
    }
    if (mat.diffuseColor) {
      clampColorMaxChannel(mat.diffuseColor, THATCH_MAX_ALBEDO_CHANNEL);
    }
    if (!hasOrmTexture && typeof mat.roughness === "number" && mat.roughness < 0.82) {
      mat.roughness = 0.82;
    }
    if (mat.specularColor) {
      mat.specularColor.set(0.05, 0.05, 0.05);
    }
  }

  // Keep untextured island boulders matte so sunlit coastal limestone facets never blow out neon-yellow
  if (id === "island-boulder" && !emissiveOnly) {
    if (!hasOrmTexture && typeof mat.roughness === "number" && mat.roughness < 0.88) {
      mat.roughness = 0.88;
    }
    if (mat.specularColor) {
      mat.specularColor.set(0.04, 0.04, 0.04);
    }
    if (typeof mat.specularPower === "number") {
      mat.specularPower = 12;
    }
  }

  // Lift textureless dark gunmetal/iron fallback response on metallic landmarks, metal stations & tools;
  // when UV-PBR ORM/albedo textures are embedded, preserve authored metallic/roughness & albedo maps intact.
  if (METALLIC_LANDMARK_IDS.has(id) && !emissiveOnly) {
    if (!hasOrmTexture) {
      if (typeof mat.metallic === "number" && mat.metallic > 0.36) {
        mat.metallic = 0.36;
      }
      if (typeof mat.roughness === "number" && mat.roughness < 0.36) {
        mat.roughness = 0.36;
      }
    }
    if (!hasAlbedoTexture && mat.albedoColor) {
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
  }

  if (
    (("disableLighting" in mat && mat.disableLighting === true) ||
      ("unlit" in mat && mat.unlit === true)) &&
    !material.isFrozen
  ) {
    material.freeze();
  }
}

export interface PrimalModelCatalogOptions {
  readonly loader?: ModelContainerLoader;
  readonly onAllLoaded?: () => void;
  /** Default `true` for backward compatibility; pass `false` when using `loadProgressive()`. */
  readonly autoLoad?: boolean;
}

export interface ProgressiveModelLoadOptions {
  /** Lockstep batch size (used when `concurrency` is omitted). */
  readonly batchSize?: number;
  /**
   * Sliding-window worker pool concurrency. Keeps N fetches/KTX2 transcodes continuously
   * saturated with zero head-of-line stalls between models.
   */
  readonly concurrency?: number;
  /** Optional subset of model IDs to load in this pass (defaults to all remaining models). */
  readonly ids?: readonly PrimalModelId[];
  readonly yieldFrame?: () => Promise<void>;
  readonly onModelLoaded?: (loaded: number, total: number, id: PrimalModelId) => void;
}

/**
 * Manages asynchronous loading, light-budget capping, animation metadata, and instancing
 * for all 41 compiled `.glb` models in `primal-survival`.
 */
export class PrimalModelCatalog {
  private readonly scene: Scene;
  private readonly assets = new Map<PrimalModelId, ManagedModelAsset>();
  private readonly loadedIds = new Set<PrimalModelId>();
  private readonly onAllLoaded: (() => void) | undefined;
  private readonly skipNetworkLoad: boolean;
  private activeLoadPromise: Promise<boolean> | null = null;
  private activeQueue: PrimalModelId[] = [];
  private allLoadedNotified = false;
  private disposed = false;
  private ready = false;

  constructor(scene: Scene, options: PrimalModelCatalogOptions = {}) {
    this.scene = scene;
    this.onAllLoaded = options.onAllLoaded;

    if (scene.isDisposed) {
      this.skipNetworkLoad = false;
      return;
    }

    for (const spec of CATALOG_SPECS) {
      this.assets.set(
        spec.id,
        createManagedModelAsset(spec.asset, scene, {
          maxSimultaneousLights: spec.maxSimultaneousLights,
          optimizeTexturelessPbr: false,
          ...(options.loader ? { loader: options.loader } : {}),
        }),
      );
    }

    // In headless NullEngine unit tests without a mock loader, stay synchronous with procedural fallbacks
    const isHeadless = !scene.getEngine().getRenderingCanvas();
    this.skipNetworkLoad = isHeadless && !options.loader;
    if (this.skipNetworkLoad) {
      if (options.autoLoad !== false) {
        this.ready = true;
      }
      return;
    }

    if (options.autoLoad !== false) {
      void this.startTrackedLoad(() => this.loadAll());
    }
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

  getRemainingIds(): PrimalModelId[] {
    return PRIMAL_MODEL_IDS.filter((id) => !this.loadedIds.has(id));
  }

  /**
   * Bumps a still-queued model ID to the front of the active background streaming queue
   * so on-demand equips, placements, or camera switches get their compiled model next.
   */
  prioritize(id: PrimalModelId): void {
    if (this.isInactive() || this.loadedIds.has(id)) {
      return;
    }
    const idx = this.activeQueue.indexOf(id);
    if (idx > 0) {
      this.activeQueue.splice(idx, 1);
      this.activeQueue.unshift(id);
    }
  }

  isLoaded(id: PrimalModelId): boolean {
    return this.assets.get(id)?.isLoaded() ?? false;
  }

  getAssetSpec(id: PrimalModelId): CompiledModelAsset | undefined {
    return this.assets.get(id)?.asset;
  }

  getAnimationNames(id: PrimalModelId): readonly string[] {
    const managed = this.assets.get(id);
    if (!managed) {
      return EMPTY_ANIMATIONS;
    }
    return managed.asset.animations;
  }

  private isInactive(): boolean {
    return this.disposed || this.scene.isDisposed;
  }

  instantiate(id: PrimalModelId, options: ModelInstanceOptions = {}): ModelInstance | null {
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

  async loadProgressive(options: ProgressiveModelLoadOptions = {}): Promise<boolean> {
    if (this.isInactive()) {
      return false;
    }
    if (this.ready) {
      return true;
    }
    if (options.ids === undefined && this.activeLoadPromise) {
      return this.activeLoadPromise;
    }
    return this.startTrackedLoad(() => this.runProgressiveLoad(options));
  }

  private startTrackedLoad(factory: () => Promise<boolean>): Promise<boolean> {
    const run = factory().finally(() => {
      if (this.activeLoadPromise === run) {
        this.activeLoadPromise = null;
      }
    });
    this.activeLoadPromise = run;
    return run;
  }

  private markAllLoadedIfComplete(isFullPass: boolean): void {
    if (this.isInactive()) {
      return;
    }
    if (isFullPass || this.loadedIds.size >= PRIMAL_MODEL_IDS.length) {
      this.ready = true;
      if (!this.allLoadedNotified) {
        this.allLoadedNotified = true;
        this.onAllLoaded?.();
      }
    }
  }

  private async runProgressiveLoad(options: ProgressiveModelLoadOptions): Promise<boolean> {
    if (this.isInactive()) {
      return false;
    }

    const isFullPass = options.ids === undefined;

    if (this.skipNetworkLoad) {
      await options.yieldFrame?.();
      if (this.isInactive()) {
        return false;
      }
      this.markAllLoadedIfComplete(isFullPass);
      return true;
    }

    const requestedIds = options.ids ?? PRIMAL_MODEL_IDS;
    const seen = new Set<PrimalModelId>();
    const uniqueTargetIds: PrimalModelId[] = [];
    for (const id of requestedIds) {
      if (this.assets.has(id) && !seen.has(id)) {
        seen.add(id);
        uniqueTargetIds.push(id);
      }
    }

    const total = uniqueTargetIds.length;
    let completed = 0;
    const pendingIds: PrimalModelId[] = [];
    for (const id of uniqueTargetIds) {
      if (this.loadedIds.has(id)) {
        completed += 1;
      } else {
        pendingIds.push(id);
      }
    }

    if (options.concurrency !== undefined) {
      const rawConcurrency = options.concurrency;
      const workerCount = Math.min(
        pendingIds.length,
        Number.isFinite(rawConcurrency) ? Math.max(1, Math.floor(rawConcurrency)) : 6,
      );
      this.activeQueue = [...pendingIds];

      const runWorker = async (): Promise<void> => {
        while (!this.isInactive()) {
          const id = this.activeQueue.shift();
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
          if (options.yieldFrame && this.activeQueue.length > 0) {
            await options.yieldFrame();
          }
        }
      };

      const workers: Promise<void>[] = [];
      for (let i = 0; i < workerCount; i += 1) {
        workers.push(runWorker());
      }
      await Promise.all(workers);
      this.activeQueue = [];

      if (this.isInactive()) {
        return false;
      }
      this.markAllLoadedIfComplete(isFullPass);
      return true;
    }

    const rawBatchSize = options.batchSize ?? 3;
    const batchSize = Number.isFinite(rawBatchSize) ? Math.max(1, Math.floor(rawBatchSize)) : 3;

    for (let i = 0; i < pendingIds.length; i += batchSize) {
      if (this.isInactive()) {
        return false;
      }

      const batch = pendingIds.slice(i, i + batchSize);
      await Promise.all(
        batch.map(async (id) => {
          const ok = await this.loadSingleModel(id);
          if (this.isInactive()) {
            return;
          }
          if (ok) {
            completed += 1;
            options.onModelLoaded?.(completed, total, id);
          }
        }),
      );

      if (this.isInactive()) {
        return false;
      }

      if (i + batchSize < pendingIds.length && options.yieldFrame) {
        await options.yieldFrame();
        if (this.isInactive()) {
          return false;
        }
      }
    }

    if (this.isInactive()) {
      return false;
    }

    this.markAllLoadedIfComplete(isFullPass);
    return true;
  }

  private async loadSingleModel(id: PrimalModelId): Promise<boolean> {
    const managed = this.assets.get(id);
    if (!managed) {
      return false;
    }
    const ok = await managed.ensureLoaded();
    if (this.isInactive() || !ok) {
      return false;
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
    return true;
  }

  private async loadAll(): Promise<boolean> {
    if (this.isInactive()) {
      return false;
    }

    let nextIndex = 0;
    const workerCount = Math.min(MAX_CONCURRENT_MODEL_LOADS, PRIMAL_MODEL_IDS.length);

    const runWorker = async (): Promise<void> => {
      while (!this.isInactive()) {
        const index = nextIndex;
        if (index >= PRIMAL_MODEL_IDS.length) {
          return;
        }
        nextIndex = index + 1;
        const id = PRIMAL_MODEL_IDS[index];
        if (!id) {
          continue;
        }
        await this.loadSingleModel(id);
      }
    };

    const workers: Promise<void>[] = [];
    for (let i = 0; i < workerCount; i += 1) {
      workers.push(runWorker());
    }
    await Promise.all(workers);

    if (this.isInactive()) {
      return false;
    }
    this.ready = true;
    this.onAllLoaded?.();
    return true;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.activeQueue = [];
    for (const managed of this.assets.values()) {
      managed.dispose();
    }
    this.assets.clear();
    this.loadedIds.clear();
  }
}
