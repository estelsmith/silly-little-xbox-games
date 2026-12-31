import "@babylonjs/loaders/glTF/2.0/glTFLoader";
import "@babylonjs/loaders/glTF/2.0/Extensions/EXT_meshopt_compression";
import "@babylonjs/loaders/glTF/2.0/Extensions/KHR_materials_emissive_strength";
import "@babylonjs/loaders/glTF/2.0/Extensions/KHR_texture_basisu";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { Skeleton } from "@babylonjs/core/Bones/skeleton";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import type { Material } from "@babylonjs/core/Materials/material";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { MeshoptCompression } from "@babylonjs/core/Meshes/Compression/meshoptCompression";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { KhronosTextureContainer2 } from "@babylonjs/core/Misc/khronosTextureContainer2";
import type { Node as BabylonNode } from "@babylonjs/core/node";
import type { Scene } from "@babylonjs/core/scene";

const KTX2_BASE_RELATIVE_PATH = "./ktx2/";
const MESHOPT_BASE_RELATIVE_PATH = "./meshopt/";

function resolveSelfHostedBaseUrl(relativePath: string, baseHref?: string): string {
  const globalLocation = (globalThis as { readonly location?: { readonly href?: unknown } })
    .location;
  const candidateHref =
    baseHref ?? (typeof globalLocation?.href === "string" ? globalLocation.href : undefined);

  if (candidateHref && /^https?:\/\//i.test(candidateHref)) {
    try {
      return new URL(relativePath, candidateHref).href;
    } catch {
      return relativePath;
    }
  }
  return relativePath;
}

/**
 * Points Babylon.js's KTX2 / Basis Universal decoder and WASM transcoders at
 * self-hosted files under `public/ktx2/` (copied to `dist/ktx2/`) so GitHub Pages
 * and Xbox UWP WebView2 never depend on external CDN fetches.
 */
export function configureSelfHostedKtx2Decoder(baseHref?: string): string {
  const baseUrl = resolveSelfHostedBaseUrl(KTX2_BASE_RELATIVE_PATH, baseHref);
  KhronosTextureContainer2.URLConfig = {
    jsDecoderModule: `${baseUrl}babylon.ktx2Decoder.js`,
    wasmUASTCToASTC: `${baseUrl}uastc_astc.wasm`,
    wasmUASTCToBC7: `${baseUrl}uastc_bc7.wasm`,
    wasmUASTCToRGBA_UNORM: `${baseUrl}uastc_rgba8_unorm_v2.wasm`,
    wasmUASTCToRGBA_SRGB: `${baseUrl}uastc_rgba8_srgb_v2.wasm`,
    wasmUASTCToR8_UNORM: `${baseUrl}uastc_r8_unorm.wasm`,
    wasmUASTCToRG8_UNORM: `${baseUrl}uastc_rg8_unorm.wasm`,
    jsMSCTranscoder: `${baseUrl}msc_basis_transcoder.js`,
    wasmMSCTranscoder: `${baseUrl}msc_basis_transcoder.wasm`,
    wasmZSTDDecoder: `${baseUrl}zstddec.wasm`,
  };
  return baseUrl;
}

/**
 * Points Babylon.js's `EXT_meshopt_compression` geometry decoder at the self-hosted copy under
 * `public/meshopt/` (copied to `dist/meshopt/`), for the same reason. Its WASM is inlined.
 */
export function configureSelfHostedMeshoptDecoder(baseHref?: string): string {
  const url = `${resolveSelfHostedBaseUrl(MESHOPT_BASE_RELATIVE_PATH, baseHref)}meshopt_decoder.js`;
  MeshoptCompression.Configuration = { decoder: { url } };
  return url;
}

configureSelfHostedKtx2Decoder();
configureSelfHostedMeshoptDecoder();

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
  readonly skeletons: readonly Skeleton[];
  freeze(): void;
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
  /**
   * Convert textureless solid-color glTF PBRMaterials into deduplicated scene-level
   * StandardMaterials to avoid PBR shader compilation & BRDF LUT overhead.
   * Defaults to `true` when using the default glTF loader (`options.loader === undefined`).
   */
  readonly optimizeTexturelessPbr?: boolean;
  /**
   * Controls whether converted StandardMaterials are frozen:
   * - `true`: freeze all converted materials
   * - `false`: do not freeze converted materials
   * - `undefined` (default): freeze only pure-emissive unlit materials (`disableLighting = true`)
   */
  readonly freezeMaterials?: boolean;
}

interface PbrMaterialLike extends Material {
  readonly albedoColor?: Color3;
  readonly emissiveColor?: Color3;
  readonly emissiveIntensity?: number;
  readonly metallic?: number | null;
  readonly roughness?: number | null;
  readonly unlit?: boolean;
  readonly twoSidedLighting?: boolean;
  readonly maxSimultaneousLights?: number;
  readonly albedoTexture?: unknown;
  readonly emissiveTexture?: unknown;
  readonly metallicTexture?: unknown;
  readonly bumpTexture?: unknown;
  readonly ambientTexture?: unknown;
  readonly opacityTexture?: unknown;
  readonly reflectionTexture?: unknown;
  readonly refractionTexture?: unknown;
  readonly microSurfaceTexture?: unknown;
  readonly lightmapTexture?: unknown;
  readonly clearCoat?: { readonly isEnabled?: boolean };
  readonly sheen?: { readonly isEnabled?: boolean };
  readonly subSurface?: {
    readonly isRefractionEnabled?: boolean;
    readonly isTranslucencyEnabled?: boolean;
  };
  readonly anisotropy?: { readonly isEnabled?: boolean };
  readonly iridescence?: { readonly isEnabled?: boolean };
}

interface CachedMaterialEntry<T extends Material> {
  readonly material: T;
  refCount: number;
}

interface SceneStandardMaterialCache {
  readonly entries: Map<string, CachedMaterialEntry<StandardMaterial>>;
}

const sceneStandardMaterialCaches = new WeakMap<Scene, SceneStandardMaterialCache>();

function getSceneStandardMaterialCache(scene: Scene): SceneStandardMaterialCache {
  let cache = sceneStandardMaterialCaches.get(scene);
  if (!cache) {
    cache = { entries: new Map() };
    sceneStandardMaterialCaches.set(scene, cache);
    scene.onDisposeObservable.addOnce(() => {
      cache?.entries.clear();
    });
  }
  return cache;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function linearChannelToSrgb(value: number, maxOut = 1): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (value <= 0.0031308) {
    return Math.min(maxOut, 12.92 * value);
  }
  return Math.min(maxOut, 1.055 * Math.pow(value, 1 / 2.4) - 0.055);
}

function linearColorToSrgb(color: Color3, maxOut = 1): Color3 {
  return new Color3(
    linearChannelToSrgb(color.r, maxOut),
    linearChannelToSrgb(color.g, maxOut),
    linearChannelToSrgb(color.b, maxOut),
  );
}

function q4(value: number): string {
  return (Math.round(value * 10000) / 10000).toFixed(4);
}

function isTexturelessPbrMaterial(material: Material): material is PbrMaterialLike {
  if (material.getClassName() !== "PBRMaterial") {
    return false;
  }
  const pbr = material as PbrMaterialLike;
  if (
    pbr.albedoTexture ||
    pbr.emissiveTexture ||
    pbr.metallicTexture ||
    pbr.bumpTexture ||
    pbr.ambientTexture ||
    pbr.opacityTexture ||
    pbr.reflectionTexture ||
    pbr.refractionTexture ||
    pbr.microSurfaceTexture ||
    pbr.lightmapTexture
  ) {
    return false;
  }
  if (typeof pbr.getActiveTextures === "function" && pbr.getActiveTextures().length > 0) {
    return false;
  }
  if (
    pbr.clearCoat?.isEnabled ||
    pbr.sheen?.isEnabled ||
    pbr.subSurface?.isRefractionEnabled ||
    pbr.subSurface?.isTranslucencyEnabled ||
    pbr.anisotropy?.isEnabled ||
    pbr.iridescence?.isEnabled
  ) {
    return false;
  }
  return true;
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

interface ConvertedStandardParams {
  readonly key: string;
  readonly diffuseColor: Color3;
  readonly specularColor: Color3;
  readonly specularPower: number;
  readonly emissiveColor: Color3;
  readonly alpha: number;
  readonly transparencyMode: number | null;
  readonly needDepthPrePass: boolean;
  readonly backFaceCulling: boolean;
  readonly twoSidedLighting: boolean;
  readonly disableLighting: boolean;
  readonly maxSimultaneousLights: number;
  readonly shouldFreeze: boolean;
}

function buildConvertedStandardParams(
  pbr: PbrMaterialLike,
  defaultMaxSimultaneousLights: number | undefined,
  freezeMaterials: boolean | undefined,
): ConvertedStandardParams {
  const albedoLinear = pbr.albedoColor ?? Color3.White();
  const albedoSrgb = linearColorToSrgb(albedoLinear, 1);
  const metallic = clamp01(pbr.metallic ?? 0);
  const roughness = clamp01(pbr.roughness ?? 1);
  const smoothness = 1 - roughness;

  // Preserve readable diffuse fill on metals even without an IBL environmentTexture
  const diffuseScale = 1 - metallic * 0.42;
  const diffuseColor = new Color3(
    clamp01(albedoSrgb.r * diffuseScale),
    clamp01(albedoSrgb.g * diffuseScale),
    clamp01(albedoSrgb.b * diffuseScale),
  );

  const dielectricSpec = (0.08 + smoothness * 0.45) * (1 - metallic);
  const metalSpecScale = (0.35 + smoothness * 0.65) * metallic;
  const specularColor = new Color3(
    clamp01(dielectricSpec + albedoSrgb.r * metalSpecScale),
    clamp01(dielectricSpec + albedoSrgb.g * metalSpecScale),
    clamp01(dielectricSpec + albedoSrgb.b * metalSpecScale),
  );
  const specularPower = Math.round(8 + smoothness * smoothness * 120);

  const emissiveRaw = pbr.emissiveColor ?? Color3.Black();
  const emissiveIntensity =
    typeof pbr.emissiveIntensity === "number" && Number.isFinite(pbr.emissiveIntensity)
      ? Math.max(0, pbr.emissiveIntensity)
      : 1;
  const emissiveScaled = new Color3(
    emissiveRaw.r * emissiveIntensity,
    emissiveRaw.g * emissiveIntensity,
    emissiveRaw.b * emissiveIntensity,
  );
  let emissiveColor = linearColorToSrgb(emissiveScaled, 2.0);
  const hasEmissive = emissiveColor.r > 0.001 || emissiveColor.g > 0.001 || emissiveColor.b > 0.001;
  const maxAlbedo = Math.max(albedoLinear.r, albedoLinear.g, albedoLinear.b);
  const isUnlit = Boolean(pbr.unlit);
  const disableLighting = isUnlit || (hasEmissive && maxAlbedo < 0.05);
  if (isUnlit && !hasEmissive) {
    emissiveColor = albedoSrgb.clone();
  }

  const alpha = clamp01(pbr.alpha);
  const transparencyMode = pbr.transparencyMode ?? null;
  const needDepthPrePass = pbr.needDepthPrePass;
  const backFaceCulling = pbr.backFaceCulling && !pbr.twoSidedLighting;
  const twoSidedLighting = !backFaceCulling;

  const rawLights = defaultMaxSimultaneousLights ?? pbr.maxSimultaneousLights ?? 4;
  const maxSimultaneousLights = Math.max(1, Math.floor(rawLights));
  const shouldFreeze = freezeMaterials === true || (freezeMaterials !== false && disableLighting);

  const key = [
    q4(diffuseColor.r),
    q4(diffuseColor.g),
    q4(diffuseColor.b),
    q4(specularColor.r),
    q4(specularColor.g),
    q4(specularColor.b),
    String(specularPower),
    q4(emissiveColor.r),
    q4(emissiveColor.g),
    q4(emissiveColor.b),
    q4(alpha),
    String(transparencyMode ?? "null"),
    needDepthPrePass ? "1" : "0",
    backFaceCulling ? "1" : "0",
    disableLighting ? "1" : "0",
    String(maxSimultaneousLights),
    shouldFreeze ? "1" : "0",
  ].join("|");

  return {
    key,
    diffuseColor,
    specularColor,
    specularPower,
    emissiveColor,
    alpha,
    transparencyMode,
    needDepthPrePass,
    backFaceCulling,
    twoSidedLighting,
    disableLighting,
    maxSimultaneousLights,
    shouldFreeze,
  };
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
  private readonly optimizeTexturelessPbr: boolean;
  private readonly freezeMaterials: boolean | undefined;

  private container: AssetContainer | null = null;
  private loadPromise: Promise<boolean> | null = null;
  private disposalGeneration = 0;
  private instanceCounter = 0;
  private readonly acquiredSharedKeys: string[] = [];
  private readonly acquiredSharedMaterials = new Set<Material>();
  private readonly lightVariants = new Map<string, CachedMaterialEntry<Material>>();

  constructor(asset: CompiledModelAsset, scene: Scene, options: ManagedModelAssetOptions = {}) {
    this.asset = asset;
    this.scene = scene;
    this.source = options.source ?? asset.url;
    this.loader = options.loader ?? defaultContainerLoader;
    this.defaultMaxSimultaneousLights = options.maxSimultaneousLights;
    this.optimizeTexturelessPbr = options.optimizeTexturelessPbr ?? options.loader === undefined;
    this.freezeMaterials = options.freezeMaterials;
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
        if (generation !== this.disposalGeneration || this.scene.isDisposed) {
          loaded.dispose();
          return false;
        }
        if (this.optimizeTexturelessPbr) {
          this.convertTexturelessPbrMaterials(loaded);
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

    const requestedLights = options.maxSimultaneousLights;
    const hasLightOverride =
      requestedLights !== undefined &&
      (this.defaultMaxSimultaneousLights === undefined ||
        Math.max(1, Math.floor(requestedLights)) !==
          Math.max(1, Math.floor(this.defaultMaxSimultaneousLights)));
    const doNotInstantiate = options.doNotInstantiate ?? hasLightOverride;

    const instantiated = this.container.instantiateModelsToScene(
      (sourceName) => `${prefix}_${sourceName}`,
      false,
      {
        doNotInstantiate,
      },
    );

    const root = new TransformNode(`${prefix}_root`, this.scene);
    for (const node of instantiated.rootNodes) {
      node.parent = root;
    }

    // Only clone/swap materials when doNotInstantiate is true — InstancedMesh.material setter is a no-op
    const acquiredVariantKeys: string[] = [];
    if (doNotInstantiate && requestedLights !== undefined && hasLightOverride) {
      const clampedLights = Math.max(1, Math.floor(requestedLights));
      const instanceAcquiredSet = new Set<string>();
      for (const mesh of root.getChildMeshes(false)) {
        const currentMat = mesh.material;
        if (!currentMat || !hasMaxSimultaneousLights(currentMat)) {
          continue;
        }
        const variantKey = `${String(currentMat.uniqueId)}:${String(clampedLights)}`;
        let variantEntry = this.lightVariants.get(variantKey);
        if (!variantEntry) {
          const wasFrozen = currentMat.isFrozen;
          const cloned = currentMat.clone(`${currentMat.name}_l${String(clampedLights)}`);
          if (cloned && hasMaxSimultaneousLights(cloned)) {
            if (cloned.isFrozen) {
              cloned.unfreeze();
            }
            cloned.maxSimultaneousLights = clampedLights;
            if (wasFrozen) {
              cloned.freeze();
            }
            variantEntry = { material: cloned, refCount: 0 };
            this.lightVariants.set(variantKey, variantEntry);
          }
        }
        if (variantEntry) {
          if (!instanceAcquiredSet.has(variantKey)) {
            instanceAcquiredSet.add(variantKey);
            variantEntry.refCount += 1;
            acquiredVariantKeys.push(variantKey);
          }
          mesh.material = variantEntry.material;
        }
      }
    }

    const freeze = (): void => {
      root.computeWorldMatrix(true);
      root.freezeWorldMatrix();
      for (const node of root.getChildTransformNodes(false)) {
        node.computeWorldMatrix(true);
        node.freezeWorldMatrix();
      }
      for (const mesh of root.getChildMeshes(false)) {
        mesh.computeWorldMatrix(true);
        mesh.freezeWorldMatrix();
      }
    };

    if (options.freezeWorldMatrix) {
      freeze();
    }

    let disposed = false;
    const releaseLightVariant = (key: string): void => {
      const entry = this.lightVariants.get(key);
      if (!entry) {
        return;
      }
      entry.refCount -= 1;
      if (entry.refCount <= 0) {
        this.lightVariants.delete(key);
        if (!this.scene.isDisposed) {
          entry.material.dispose();
        }
      }
    };

    return {
      root,
      rootNodes: instantiated.rootNodes,
      animationGroups: instantiated.animationGroups,
      skeletons: Array.isArray(instantiated.skeletons) ? instantiated.skeletons : [],
      freeze,
      dispose(): void {
        if (disposed) {
          return;
        }
        disposed = true;
        instantiated.dispose();
        for (const key of acquiredVariantKeys) {
          releaseLightVariant(key);
        }
        root.dispose();
      },
    };
  }

  dispose(): void {
    this.disposalGeneration += 1;
    this.loadPromise = null;

    for (const entry of this.lightVariants.values()) {
      if (!this.scene.isDisposed) {
        entry.material.dispose();
      }
    }
    this.lightVariants.clear();

    if (this.container) {
      // Detach scene-shared StandardMaterials before container.dispose() so other
      // ManagedModelAssets sharing those materials do not lose active materials.
      if (this.acquiredSharedMaterials.size > 0 && Array.isArray(this.container.materials)) {
        for (let i = this.container.materials.length - 1; i >= 0; i -= 1) {
          const mat = this.container.materials[i];
          if (mat && this.acquiredSharedMaterials.has(mat)) {
            this.container.materials.splice(i, 1);
          }
        }
      }
      this.container.dispose();
      this.container = null;
    }

    if (this.acquiredSharedKeys.length > 0) {
      const cache = sceneStandardMaterialCaches.get(this.scene);
      for (const key of this.acquiredSharedKeys) {
        const entry = cache?.entries.get(key);
        if (!entry) {
          continue;
        }
        entry.refCount -= 1;
        if (entry.refCount <= 0) {
          cache?.entries.delete(key);
          if (!this.scene.isDisposed) {
            entry.material.dispose();
          }
        }
      }
      this.acquiredSharedKeys.length = 0;
    }
    this.acquiredSharedMaterials.clear();
  }

  private convertTexturelessPbrMaterials(loaded: AssetContainer): void {
    const materials = loaded.materials;
    if (!Array.isArray(materials) || materials.length === 0) {
      return;
    }

    const cache = getSceneStandardMaterialCache(this.scene);
    const replacementMap = new Map<Material, StandardMaterial>();
    const pbrToDispose: Material[] = [];
    const acquiredInThisContainer = new Set<string>(this.acquiredSharedKeys);
    const nextContainerMaterials: Material[] = [];
    const seenContainerMaterials = new Set<Material>();

    for (const mat of materials) {
      if (!isTexturelessPbrMaterial(mat)) {
        if (!seenContainerMaterials.has(mat)) {
          seenContainerMaterials.add(mat);
          nextContainerMaterials.push(mat);
        }
        continue;
      }

      const params = buildConvertedStandardParams(
        mat,
        this.defaultMaxSimultaneousLights,
        this.freezeMaterials,
      );

      let entry = cache.entries.get(params.key);
      if (!entry) {
        const std = new StandardMaterial(`${mat.name || this.asset.id}_std`, this.scene);
        std.diffuseColor = params.diffuseColor;
        std.specularColor = params.specularColor;
        std.specularPower = params.specularPower;
        std.emissiveColor = params.emissiveColor;
        std.alpha = params.alpha;
        if (params.transparencyMode !== null) {
          std.transparencyMode = params.transparencyMode;
        }
        std.needDepthPrePass = params.needDepthPrePass;
        std.backFaceCulling = params.backFaceCulling;
        std.twoSidedLighting = params.twoSidedLighting;
        std.disableLighting = params.disableLighting;
        std.maxSimultaneousLights = params.maxSimultaneousLights;
        if (params.shouldFreeze) {
          std.freeze();
        }
        entry = { material: std, refCount: 0 };
        cache.entries.set(params.key, entry);
      }

      if (!acquiredInThisContainer.has(params.key)) {
        acquiredInThisContainer.add(params.key);
        entry.refCount += 1;
        this.acquiredSharedKeys.push(params.key);
        this.acquiredSharedMaterials.add(entry.material);
      }

      replacementMap.set(mat, entry.material);
      pbrToDispose.push(mat);

      if (!seenContainerMaterials.has(entry.material)) {
        seenContainerMaterials.add(entry.material);
        nextContainerMaterials.push(entry.material);
      }
    }

    if (replacementMap.size === 0) {
      return;
    }

    for (const mesh of loaded.meshes) {
      const current = mesh.material;
      if (current) {
        const replacement = replacementMap.get(current);
        if (replacement) {
          mesh.material = replacement;
        }
      }
    }

    if (Array.isArray(loaded.multiMaterials)) {
      for (const multiMat of loaded.multiMaterials) {
        for (let i = 0; i < multiMat.subMaterials.length; i += 1) {
          const sub = multiMat.subMaterials[i];
          if (sub) {
            const replacement = replacementMap.get(sub);
            if (replacement) {
              multiMat.subMaterials[i] = replacement;
            }
          }
        }
      }
    }

    loaded.materials.length = 0;
    for (const mat of nextContainerMaterials) {
      loaded.materials.push(mat);
    }

    for (const oldPbr of pbrToDispose) {
      oldPbr.dispose();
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
