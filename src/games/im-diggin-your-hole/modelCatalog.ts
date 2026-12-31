import type { Light } from "@babylonjs/core/Lights/light";
import type { Material } from "@babylonjs/core/Materials/material";
import type { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Scene } from "@babylonjs/core/scene";
import { runConcurrentQueue, type ConcurrentQueueHandle } from "../../shared/babylonLoading.ts";
import {
  createManagedModelAsset,
  type CompiledModelAsset,
  type ManagedModelAsset,
  type ModelContainerLoader,
  type ModelInstance,
  type ModelInstanceOptions,
} from "../../shared/modelAssets.ts";
import { LAYER_SURFACE } from "./config.ts";
import {
  BACKYARD_HOUSE_MODEL,
  BACKYARD_OAK_MODEL,
  BACKYARD_PINE_MODEL,
  BACKYARD_SHED_MODEL,
  DYNAMITE_BUNDLE_MODEL,
  FLUFFY_CLOUD_MODEL,
  GLOW_LAMP_MODEL,
  LAWN_FLAMINGO_MODEL,
  LOOT_BOTTLECAP_MODEL,
  LOOT_BOWLING_BALL_MODEL,
  LOOT_BRICK_PHONE_MODEL,
  LOOT_COPPER_SCRAP_MODEL,
  LOOT_DIAMOND_MODEL,
  LOOT_EMERALD_MODEL,
  LOOT_FOSSIL_MODEL,
  LOOT_GARDEN_GNOME_MODEL,
  LOOT_GOLD_NUGGET_MODEL,
  LOOT_GOLDEN_FLAMINGO_MODEL,
  LOOT_HOA_SIGN_MODEL,
  LOOT_IRON_ORE_MODEL,
  LOOT_METEORITE_MODEL,
  LOOT_QUARTZ_MODEL,
  LOOT_RUBY_MODEL,
  LOOT_SAPPHIRE_MODEL,
  LOOT_SILVER_COIN_MODEL,
  LOOT_SPRINKLER_MODEL,
  LOOT_TIME_CAPSULE_MODEL,
  LOOT_VAULT_811_MODEL,
  MARKING_FLAG_MODEL,
  PICKET_FENCE_SECTION_MODEL,
  PIPE_FIBER_MODEL,
  PIPE_TRUNK_MODEL,
  PIPE_WATER_MODEL,
  SOLAR_CHARGER_MODEL,
  TOOL_PLASMA_BORE_MODEL,
  TOOL_PNEUMATIC_DRILL_MODEL,
  TOOL_RUSTY_SHOVEL_MODEL,
  TOOL_STEEL_SPADE_MODEL,
} from "./assets/models.generated.ts";

export type DigModelId =
  | "tool-rusty-shovel"
  | "tool-steel-spade"
  | "tool-pneumatic-drill"
  | "tool-plasma-bore"
  | "glow-lamp"
  | "dynamite-bundle"
  | "loot-bottlecap"
  | "loot-sprinkler"
  | "loot-copper-scrap"
  | "loot-garden-gnome"
  | "loot-quartz"
  | "loot-iron-ore"
  | "loot-silver-coin"
  | "loot-brick-phone"
  | "loot-hoa-sign"
  | "loot-gold-nugget"
  | "loot-fossil"
  | "loot-emerald"
  | "loot-bowling-ball"
  | "loot-ruby"
  | "loot-sapphire"
  | "loot-time-capsule"
  | "loot-diamond"
  | "loot-meteorite"
  | "loot-golden-flamingo"
  | "loot-vault-811"
  | "pipe-fiber"
  | "pipe-water"
  | "pipe-trunk"
  | "backyard-house"
  | "backyard-shed"
  | "solar-charger"
  | "lawn-flamingo"
  | "backyard-oak"
  | "backyard-pine"
  | "fluffy-cloud"
  | "picket-fence-section"
  | "marking-flag";

export const TOOL_MODEL_IDS: readonly DigModelId[] = [
  "tool-rusty-shovel",
  "tool-steel-spade",
  "tool-pneumatic-drill",
  "tool-plasma-bore",
];

export const LOOT_ID_TO_MODEL_ID: Readonly<Record<string, DigModelId>> = {
  bottlecap: "loot-bottlecap",
  sprinkler: "loot-sprinkler",
  "copper-scrap": "loot-copper-scrap",
  "garden-gnome": "loot-garden-gnome",
  quartz: "loot-quartz",
  "iron-ore": "loot-iron-ore",
  "silver-coin": "loot-silver-coin",
  "brick-phone": "loot-brick-phone",
  "hoa-sign": "loot-hoa-sign",
  "gold-nugget": "loot-gold-nugget",
  fossil: "loot-fossil",
  emerald: "loot-emerald",
  "bowling-ball": "loot-bowling-ball",
  ruby: "loot-ruby",
  sapphire: "loot-sapphire",
  "time-capsule": "loot-time-capsule",
  diamond: "loot-diamond",
  meteorite: "loot-meteorite",
  "golden-flamingo": "loot-golden-flamingo",
  "vault-811": "loot-vault-811",
};

export const PIPE_ID_TO_MODEL_ID: Readonly<Record<string, DigModelId>> = {
  "fiber-line": "pipe-fiber",
  "water-main": "pipe-water",
  "mystery-cable": "pipe-trunk",
};

interface CatalogEntrySpec {
  readonly id: DigModelId;
  readonly asset: CompiledModelAsset;
  readonly maxSimultaneousLights: number;
  readonly unlit?: boolean;
  readonly layerMask?: number;
}

const CATALOG_SPECS: readonly CatalogEntrySpec[] = [
  // First-person tools (underground + surface lighting, capped to 6 lights)
  { id: "tool-rusty-shovel", asset: TOOL_RUSTY_SHOVEL_MODEL, maxSimultaneousLights: 6 },
  { id: "tool-steel-spade", asset: TOOL_STEEL_SPADE_MODEL, maxSimultaneousLights: 6 },
  { id: "tool-pneumatic-drill", asset: TOOL_PNEUMATIC_DRILL_MODEL, maxSimultaneousLights: 6 },
  { id: "tool-plasma-bore", asset: TOOL_PLASMA_BORE_MODEL, maxSimultaneousLights: 6 },
  // Consumables
  { id: "glow-lamp", asset: GLOW_LAMP_MODEL, maxSimultaneousLights: 6 },
  { id: "dynamite-bundle", asset: DYNAMITE_BUNDLE_MODEL, maxSimultaneousLights: 6 },
  // Buried loot + Ancient 811 Utility Vault
  { id: "loot-bottlecap", asset: LOOT_BOTTLECAP_MODEL, maxSimultaneousLights: 6 },
  { id: "loot-sprinkler", asset: LOOT_SPRINKLER_MODEL, maxSimultaneousLights: 6 },
  { id: "loot-copper-scrap", asset: LOOT_COPPER_SCRAP_MODEL, maxSimultaneousLights: 6 },
  { id: "loot-garden-gnome", asset: LOOT_GARDEN_GNOME_MODEL, maxSimultaneousLights: 6 },
  { id: "loot-quartz", asset: LOOT_QUARTZ_MODEL, maxSimultaneousLights: 6 },
  { id: "loot-iron-ore", asset: LOOT_IRON_ORE_MODEL, maxSimultaneousLights: 6 },
  { id: "loot-silver-coin", asset: LOOT_SILVER_COIN_MODEL, maxSimultaneousLights: 6 },
  { id: "loot-brick-phone", asset: LOOT_BRICK_PHONE_MODEL, maxSimultaneousLights: 6 },
  { id: "loot-hoa-sign", asset: LOOT_HOA_SIGN_MODEL, maxSimultaneousLights: 6 },
  { id: "loot-gold-nugget", asset: LOOT_GOLD_NUGGET_MODEL, maxSimultaneousLights: 6 },
  { id: "loot-fossil", asset: LOOT_FOSSIL_MODEL, maxSimultaneousLights: 6 },
  { id: "loot-emerald", asset: LOOT_EMERALD_MODEL, maxSimultaneousLights: 6 },
  { id: "loot-bowling-ball", asset: LOOT_BOWLING_BALL_MODEL, maxSimultaneousLights: 6 },
  { id: "loot-ruby", asset: LOOT_RUBY_MODEL, maxSimultaneousLights: 6 },
  { id: "loot-sapphire", asset: LOOT_SAPPHIRE_MODEL, maxSimultaneousLights: 6 },
  { id: "loot-time-capsule", asset: LOOT_TIME_CAPSULE_MODEL, maxSimultaneousLights: 6 },
  { id: "loot-diamond", asset: LOOT_DIAMOND_MODEL, maxSimultaneousLights: 6 },
  { id: "loot-meteorite", asset: LOOT_METEORITE_MODEL, maxSimultaneousLights: 6 },
  { id: "loot-golden-flamingo", asset: LOOT_GOLDEN_FLAMINGO_MODEL, maxSimultaneousLights: 6 },
  { id: "loot-vault-811", asset: LOOT_VAULT_811_MODEL, maxSimultaneousLights: 6 },
  // Underground utility pipes
  { id: "pipe-fiber", asset: PIPE_FIBER_MODEL, maxSimultaneousLights: 6 },
  { id: "pipe-water", asset: PIPE_WATER_MODEL, maxSimultaneousLights: 6 },
  { id: "pipe-trunk", asset: PIPE_TRUNK_MODEL, maxSimultaneousLights: 6 },
  // Backyard surface environment (scoped to LAYER_SURFACE so underground lamp lights skip them)
  {
    id: "backyard-house",
    asset: BACKYARD_HOUSE_MODEL,
    maxSimultaneousLights: 2,
    layerMask: LAYER_SURFACE,
  },
  {
    id: "backyard-shed",
    asset: BACKYARD_SHED_MODEL,
    maxSimultaneousLights: 4,
    layerMask: LAYER_SURFACE,
  },
  {
    id: "solar-charger",
    asset: SOLAR_CHARGER_MODEL,
    maxSimultaneousLights: 4,
    layerMask: LAYER_SURFACE,
  },
  {
    id: "lawn-flamingo",
    asset: LAWN_FLAMINGO_MODEL,
    maxSimultaneousLights: 4,
    layerMask: LAYER_SURFACE,
  },
  {
    id: "backyard-oak",
    asset: BACKYARD_OAK_MODEL,
    maxSimultaneousLights: 2,
    layerMask: LAYER_SURFACE,
  },
  {
    id: "backyard-pine",
    asset: BACKYARD_PINE_MODEL,
    maxSimultaneousLights: 2,
    layerMask: LAYER_SURFACE,
  },
  {
    id: "fluffy-cloud",
    asset: FLUFFY_CLOUD_MODEL,
    maxSimultaneousLights: 2,
    unlit: true,
    layerMask: LAYER_SURFACE,
  },
  {
    id: "picket-fence-section",
    asset: PICKET_FENCE_SECTION_MODEL,
    maxSimultaneousLights: 2,
    layerMask: LAYER_SURFACE,
  },
  {
    id: "marking-flag",
    asset: MARKING_FLAG_MODEL,
    maxSimultaneousLights: 4,
    layerMask: LAYER_SURFACE,
  },
];

interface SceneMaterialLike extends Material {
  usePhysicalLightFalloff?: boolean;
  unlit?: boolean;
  disableLighting?: boolean;
  diffuseColor?: Color3;
  emissiveColor?: Color3;
}

function normalizeMaterialForScene(material: Material, unlit: boolean): void {
  const mat = material as SceneMaterialLike;
  // Match StandardMaterial linear/range attenuation so PointLights & Headlamp light props consistently
  if ("usePhysicalLightFalloff" in mat && typeof mat.usePhysicalLightFalloff === "boolean") {
    mat.usePhysicalLightFalloff = false;
  }
  if (unlit) {
    if ("unlit" in mat && typeof mat.unlit === "boolean") {
      mat.unlit = true;
    } else if ("disableLighting" in mat && typeof mat.disableLighting === "boolean") {
      mat.disableLighting = true;
      // StandardMaterial with disableLighting renders via emissiveColor; promote diffuseColor when black
      if (
        mat.diffuseColor &&
        mat.emissiveColor &&
        mat.emissiveColor.r === 0 &&
        mat.emissiveColor.g === 0 &&
        mat.emissiveColor.b === 0
      ) {
        mat.emissiveColor.copyFrom(mat.diffuseColor);
      }
    }
  }
}

export const WAVE1_MODEL_IDS: readonly DigModelId[] = [
  "tool-rusty-shovel",
  "backyard-house",
  "backyard-shed",
  "solar-charger",
  "lawn-flamingo",
  "backyard-oak",
  "backyard-pine",
  "fluffy-cloud",
  "picket-fence-section",
  "marking-flag",
];

interface DepthBandSpec {
  readonly minDepth: number;
  readonly models: readonly DigModelId[];
}

const DEPTH_BAND_SPECS: readonly DepthBandSpec[] = [
  {
    minDepth: 0,
    models: [
      "glow-lamp",
      "dynamite-bundle",
      "loot-bottlecap",
      "loot-sprinkler",
      "loot-copper-scrap",
      "loot-garden-gnome",
      "loot-quartz",
    ],
  },
  {
    minDepth: 4.0,
    models: [
      "loot-iron-ore",
      "loot-silver-coin",
      "loot-brick-phone",
      "loot-hoa-sign",
      "pipe-fiber",
    ],
  },
  {
    minDepth: 10.0,
    models: ["loot-gold-nugget", "loot-fossil", "loot-emerald", "loot-bowling-ball", "pipe-water"],
  },
  {
    minDepth: 17.0,
    models: ["loot-ruby", "loot-sapphire", "loot-time-capsule", "pipe-trunk"],
  },
  {
    minDepth: 24.0,
    models: ["loot-diamond", "loot-meteorite", "loot-golden-flamingo", "loot-vault-811"],
  },
];

export interface DigModelCatalogOptions {
  readonly loader?: ModelContainerLoader;
  readonly autoLoad?: boolean;
  readonly onSurfaceReady?: () => void;
  readonly onModelLoaded?: (id: DigModelId) => void;
  readonly onAllLoaded?: () => void;
}

export interface DigModelWave1LoadOptions {
  readonly concurrency?: number;
  readonly yieldFrame?: () => Promise<void>;
  readonly onProgress?: (loaded: number, total: number, id: DigModelId, ok: boolean) => void;
}

export class DigModelCatalog {
  private readonly assets = new Map<DigModelId, ManagedModelAsset>();
  private readonly specs = new Map<DigModelId, CatalogEntrySpec>();
  private readonly completedIds = new Set<DigModelId>();
  private readonly pendingLoads = new Map<DigModelId, Promise<boolean>>();
  private readonly onSurfaceReady: (() => void) | undefined;
  private readonly onModelLoaded: ((id: DigModelId) => void) | undefined;
  private readonly onAllLoaded: (() => void) | undefined;
  private readonly synchronousFallback: boolean;
  private wave1Queue: ConcurrentQueueHandle<DigModelId> | null = null;
  private wave1Promise: Promise<boolean> | null = null;
  private loadedDepthBandMask = 0;
  private disposed = false;
  private surfaceReady = false;
  private allLoaded = false;

  constructor(scene: Scene, options: DigModelCatalogOptions = {}) {
    this.onSurfaceReady = options.onSurfaceReady;
    this.onModelLoaded = options.onModelLoaded;
    this.onAllLoaded = options.onAllLoaded;

    for (const spec of CATALOG_SPECS) {
      this.specs.set(spec.id, spec);
      this.assets.set(
        spec.id,
        createManagedModelAsset(spec.asset, scene, {
          maxSimultaneousLights: spec.maxSimultaneousLights,
          ...(options.loader ? { loader: options.loader } : {}),
        }),
      );
    }

    // In headless NullEngine unit tests without an injected mock loader, stay synchronous with fallbacks
    const engine = scene.getEngine();
    const isNullEngine = !engine.getRenderingCanvas() || engine.name === "NullEngine";
    this.synchronousFallback = isNullEngine && !options.loader;
    if (this.synchronousFallback) {
      this.surfaceReady = true;
      this.allLoaded = true;
      return;
    }

    if (options.autoLoad !== false) {
      void this.loadWave1();
    }
  }

  get totalCount(): number {
    return this.assets.size;
  }

  get loadedModelCount(): number {
    return this.completedIds.size;
  }

  isReady(): boolean {
    return this.surfaceReady;
  }

  isAllLoaded(): boolean {
    return this.allLoaded;
  }

  isLoaded(id: DigModelId): boolean {
    return this.completedIds.has(id) && (this.assets.get(id)?.isLoaded() ?? false);
  }

  requestModel(id: DigModelId): void {
    if (this.disposed || this.synchronousFallback || this.completedIds.has(id)) {
      return;
    }
    void this.loadSingle(id);
  }

  preloadDepthBand(depth: number): void {
    if (this.disposed || this.synchronousFallback) {
      return;
    }
    const clampedDepth = Math.max(0, depth);
    for (let i = 0; i < DEPTH_BAND_SPECS.length; i += 1) {
      const bit = 1 << i;
      if ((this.loadedDepthBandMask & bit) !== 0) {
        continue;
      }
      const band = DEPTH_BAND_SPECS[i];
      if (!band || clampedDepth < band.minDepth) {
        continue;
      }
      this.loadedDepthBandMask |= bit;
      for (const modelId of band.models) {
        this.requestModel(modelId);
      }
    }
  }

  async preloadAll(): Promise<void> {
    if (this.disposed || this.synchronousFallback) {
      return;
    }
    const loads: Promise<boolean>[] = [];
    for (const id of this.assets.keys()) {
      loads.push(this.loadSingle(id));
    }
    await Promise.all(loads);
  }

  resyncLightSources(light?: Light): void {
    if (this.disposed) {
      return;
    }
    for (const managed of this.assets.values()) {
      const container = managed.getContainer();
      if (!container) {
        continue;
      }
      for (const mesh of container.meshes) {
        if (light) {
          mesh._resyncLightSource(light);
        } else {
          mesh._resyncLightSources();
        }
      }
    }
  }

  instantiate(id: DigModelId, options: ModelInstanceOptions = {}): ModelInstance | null {
    const managed = this.assets.get(id);
    const spec = this.specs.get(id);
    if (!managed || !managed.isLoaded()) {
      return null;
    }
    const inst = managed.instantiate(options);
    if (inst) {
      for (const mesh of inst.root.getChildMeshes(false)) {
        mesh.isPickable = false;
        if (spec?.layerMask !== undefined) {
          mesh.layerMask = spec.layerMask;
        }
      }
    }
    return inst;
  }

  private loadSingle(id: DigModelId): Promise<boolean> {
    if (this.disposed || this.synchronousFallback) {
      return Promise.resolve(false);
    }
    if (this.completedIds.has(id)) {
      return Promise.resolve(true);
    }
    const inFlight = this.pendingLoads.get(id);
    if (inFlight) {
      return inFlight;
    }
    const managed = this.assets.get(id);
    const spec = this.specs.get(id);
    if (!managed || !spec) {
      return Promise.resolve(false);
    }

    const promise = managed
      .ensureLoaded()
      .then((ok) => {
        this.pendingLoads.delete(id);
        if (!ok || this.disposed) {
          return false;
        }
        const container = managed.getContainer();
        if (container) {
          for (const mat of container.materials) {
            normalizeMaterialForScene(mat, Boolean(spec.unlit));
          }
          for (const mesh of container.meshes) {
            mesh.isPickable = false;
            if (spec.layerMask !== undefined) {
              mesh.layerMask = spec.layerMask;
            }
            mesh._resyncLightSources();
          }
        }
        this.completedIds.add(id);
        this.onModelLoaded?.(id);
        if (!this.allLoaded && this.completedIds.size === this.assets.size) {
          this.allLoaded = true;
          this.onAllLoaded?.();
        }
        return true;
      })
      .catch(() => {
        this.pendingLoads.delete(id);
        return false;
      });
    this.pendingLoads.set(id, promise);
    return promise;
  }

  loadWave1(options?: DigModelWave1LoadOptions): Promise<boolean> {
    if (this.disposed) {
      return Promise.resolve(false);
    }
    if (this.synchronousFallback || this.surfaceReady) {
      return Promise.resolve(true);
    }
    if (this.wave1Promise) {
      return this.wave1Promise;
    }
    const pendingIds = WAVE1_MODEL_IDS.filter((id) => !this.completedIds.has(id));
    const alreadyLoaded = WAVE1_MODEL_IDS.length - pendingIds.length;
    const queue = runConcurrentQueue(pendingIds, (id) => this.loadSingle(id), {
      concurrency: options?.concurrency ?? 6,
      alreadyLoaded,
      totalCount: WAVE1_MODEL_IDS.length,
      isInactive: () => this.disposed,
      ...(options?.yieldFrame ? { yieldFrame: options.yieldFrame } : {}),
      onItemLoaded: (loaded, total, id, ok) => {
        options?.onProgress?.(loaded, total, id, ok);
      },
    });
    this.wave1Queue = queue;
    this.wave1Promise = queue.promise.then((completed) => {
      if (this.wave1Queue === queue) {
        this.wave1Queue = null;
      }
      if (this.disposed || !completed) {
        return false;
      }
      if (!this.surfaceReady) {
        this.surfaceReady = true;
        this.onSurfaceReady?.();
      }
      return true;
    });
    return this.wave1Promise;
  }

  cancelWave1Load(): void {
    this.wave1Queue?.cancel();
    this.wave1Queue = null;
    this.wave1Promise = null;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.wave1Queue?.cancel();
    this.wave1Queue = null;
    this.wave1Promise = null;
    this.pendingLoads.clear();
    this.completedIds.clear();
    for (const [, managed] of this.assets) {
      managed.dispose();
    }
    this.assets.clear();
  }
}
