import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import type { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { SceneInstrumentation } from "@babylonjs/core/Instrumentation/sceneInstrumentation";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import { RenderTargetTexture } from "@babylonjs/core/Materials/Textures/renderTargetTexture";
import { DefaultRenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Observer } from "@babylonjs/core/Misc/observable";
import type { Scene } from "@babylonjs/core/scene";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import { HellbreakerArenaBuilder, type ArenaLightsRig } from "./arenaBuilder.ts";
import { BASE_FOV_RAD, PLAYER_EYE_HEIGHT } from "./constants.ts";
import { HellbreakerEntities3d } from "./entities3d.ts";
import { HellbreakerModelCatalog, type ProgressiveModelLoadOptions } from "./modelCatalog.ts";
import type {
  BiomeMood,
  HellbreakerModelId,
  PickupKind,
  ProjectileKind,
  SimEvent,
  SimSnapshot,
} from "./types.ts";
import { HellbreakerVfx3d } from "./vfx3d.ts";
import { HellbreakerViewmodels3d } from "./viewmodels3d.ts";

const ATLAN_EYE_HEIGHT = 4.8;
const TOTAL_LIGHT_BUDGET = 4;
const SHADOW_MAP_SIZE = 1024;
const SHADOW_ORTHO_HALF = 24;
const SHADOW_LIGHT_OFFSET_DIST = 34;
const GLORY_FOV_SURGE_RAD = (5 * Math.PI) / 180;
const GLORY_ROLL_MAX_RAD = 0.07;
const LANDING_FOV_SURGE_RAD = (3.5 * Math.PI) / 180;
const CHARGE_FOV_SURGE_RAD = (3.0 * Math.PI) / 180;

const FLOOR_RECEIVER_NAMES: readonly string[] = [
  "hb-viaduct-floor",
  "hb-courtyard-floor",
  "hb-citadel-ramp",
  "hb-citadel-floor",
];

interface ChiaroscuroPreset {
  readonly skyDiffuse: Color3;
  readonly skyGround: Color3;
  readonly skySpecular: Color3;
  readonly skyIntensity: number;
  readonly keyDiffuse: Color3;
  readonly keySpecular: Color3;
  readonly keyIntensity: number;
}

// Dramatic warm firelight (#FFB870 key from front-above-right) vs cool moody storm ambient (#6A8499 / #2A1C16)
const CHIAROSCURO_PRESETS: Readonly<Record<BiomeMood, ChiaroscuroPreset>> = {
  "siege-rain": {
    skyDiffuse: Color3.FromHexString("#6A8499"),
    skyGround: Color3.FromHexString("#2A1C16"),
    skySpecular: Color3.FromHexString("#4E667A"),
    skyIntensity: 0.86,
    keyDiffuse: Color3.FromHexString("#FFB870"),
    keySpecular: Color3.FromHexString("#FFE4B5"),
    keyIntensity: 1.66,
  },
  "hell-citadel": {
    skyDiffuse: Color3.FromHexString("#6E7A90"),
    skyGround: Color3.FromHexString("#301B14"),
    skySpecular: Color3.FromHexString("#525E74"),
    skyIntensity: 0.84,
    keyDiffuse: Color3.FromHexString("#FFB062"),
    keySpecular: Color3.FromHexString("#FFDEB0"),
    keyIntensity: 1.7,
  },
  "boss-acid": {
    skyDiffuse: Color3.FromHexString("#648688"),
    skyGround: Color3.FromHexString("#2A1C16"),
    skySpecular: Color3.FromHexString("#4E6E6C"),
    skyIntensity: 0.84,
    keyDiffuse: Color3.FromHexString("#FFC26B"),
    keySpecular: Color3.FromHexString("#FFF0BC"),
    keyIntensity: 1.72,
  },
  "atlan-warfront": {
    skyDiffuse: Color3.FromHexString("#6A7C96"),
    skyGround: Color3.FromHexString("#2C1C16"),
    skySpecular: Color3.FromHexString("#50627C"),
    skyIntensity: 0.88,
    keyDiffuse: Color3.FromHexString("#FFB868"),
    keySpecular: Color3.FromHexString("#FFE8B8"),
    keyIntensity: 1.76,
  },
};

const PARRY_GREEN_LIGHT = Color3.FromHexString("#4BFF88");
const MUZZLE_AMBER_LIGHT = Color3.FromHexString("#FFB84D");
const PLASMA_CYAN_LIGHT = Color3.FromHexString("#5CD2EB");
const SUPERHEAT_WHITE_LIGHT = Color3.FromHexString("#FFF0C2");
const GLORY_VIOLET_LIGHT = Color3.FromHexString("#B25CFF");
const THROWN_SHIELD_LIGHT = Color3.FromHexString("#66E8C4");
const HEAVY_LAND_LIGHT = Color3.FromHexString("#FF7A2A");
const GOLD_SHATTER_LIGHT = Color3.FromHexString("#FFD166");
const PICKUP_HEALTH_LIGHT = Color3.FromHexString("#2E9CFF");
const PICKUP_ARMOR_LIGHT = Color3.FromHexString("#28E068");
const PICKUP_AMMO_LIGHT = Color3.FromHexString("#7EE6F2");
const ENEMY_FIRE_LIGHT = Color3.FromHexString("#FF5A1A");
const ACID_LIGHT = Color3.FromHexString("#C8F228");

function getPickupLightColor(kind: PickupKind): Color3 {
  switch (kind) {
    case "health":
      return PICKUP_HEALTH_LIGHT;
    case "armor":
    case "life-sigil":
      return PICKUP_ARMOR_LIGHT;
    case "shells":
      return MUZZLE_AMBER_LIGHT;
    case "universal-ammo":
      return PICKUP_AMMO_LIGHT;
    case "gold":
      return GOLD_SHATTER_LIGHT;
    case "ruby":
      return ENEMY_FIRE_LIGHT;
    case "wraithstone":
      return GLORY_VIOLET_LIGHT;
    case "demonic-essence":
      return HEAVY_LAND_LIGHT;
  }
}

function getProjectileLightColor(kind: ProjectileKind | undefined, isGreen?: boolean): Color3 {
  if (kind === "green-surge" || kind === "reflected-surge" || kind === "bfc-bolt" || isGreen) {
    return PARRY_GREEN_LIGHT;
  }
  if (kind === "plasma-enemy") {
    return PLASMA_CYAN_LIGHT;
  }
  if (kind === "acid-glob") {
    return ACID_LIGHT;
  }
  return ENEMY_FIRE_LIGHT;
}

export type ShaderWarmupMode = "off" | "pass1-4light" | "pass2-3light" | "pass3-2light";

export interface HellbreakerRendererTelemetry {
  readonly activeLights: number;
  readonly totalLights: number;
  readonly loadedModelCount: number;
  readonly meshCount: number;
  readonly materialCount: number;
  readonly worldRevision: number;
  readonly activeTriangles: number;
  readonly drawCalls: number;
  readonly lastFrameMainThreadMs: number;
  readonly decodedTextureMB: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function nowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function canUseWebGlShadows(scene: Scene): boolean {
  const engine = scene.getEngine();
  if (!engine.getRenderingCanvas()) {
    return false;
  }
  return Boolean(Reflect.get(engine, "_gl"));
}

/**
 * Groups multi-primitive `.glb` character meshes by their instance prefix so each
 * character registers at most one primary torso mesh as a directional shadow caster.
 */
export function getShadowCasterGroupKey(mesh: AbstractMesh): string {
  const name = mesh.name;
  if (name.startsWith("hb-ent-glb-")) {
    const sep = name.indexOf("_");
    return sep > 0 ? name.slice(0, sep) : name;
  }
  return name;
}

/**
 * Scores a mesh as a single-caster soft-shadow proxy for its character rig.
 * Strongly prefers the largest torso / armor body primitive (`Torso`, `HellTitanTorso`,
 * `PraetorArmor`, `Body`) and rejects plinths, muzzles, and translucent energy shields.
 */
export function scoreShadowCasterMesh(mesh: AbstractMesh): number {
  const lower = mesh.name.toLowerCase();
  if (lower.includes("plinth") || lower.includes("muzzle") || lower.includes("energytowershield")) {
    return -1;
  }
  const indices = mesh.getTotalIndices();
  const verts = mesh.getTotalVertices();
  const geomSize = indices > 0 ? indices : verts;
  const isPrimaryBody =
    lower.includes("torso") || lower.includes("praetorarmor") || lower.includes("body");
  return (isPrimaryBody ? 1_000_000_000 : 0) + geomSize;
}

/**
 * Thin 3D world renderer orchestrator combining:
 * - `HellbreakerModelCatalog` (31 Blender `.glb` assets, `<= 4` lights/material)
 * - `HellbreakerArenaBuilder` (connected 3-zone Gothic Siege, gates, barricades, Shrine, Title Diorama, 4 biome moods)
 * - `HellbreakerViewmodels3d` (heroic angled Shield Saw, 8 firearms w/ MuzzlePivot, 3 melees, Wave 5 dual Atlan gauntlets)
 * - `HellbreakerEntities3d` (articulated 8 enemy/boss rigs, 6 status overlays, 3-layer bubbling acid pools, thrown shield)
 * - `HellbreakerVfx3d` (muzzle smoke/brass casings, tumbling molten armor/gore/gate debris, Shield Runes, atmosphere & waypoints)
 * Enforces a strict Xbox WebView2 4-light rig (2 idle, <= 4 peak), deterministic `worldRevision` VFX flush,
 * hardware-accurate render telemetry (`activeTriangles`, `drawCalls`, `lastFrameMainThreadMs`), and zero sync() allocations.
 */
export class HellbreakerWorldRenderer {
  private readonly scene: Scene;
  private readonly camera: UniversalCamera;

  private readonly catalog: HellbreakerModelCatalog;
  private readonly arena: HellbreakerArenaBuilder;
  private readonly viewmodels: HellbreakerViewmodels3d;
  private readonly entities: HellbreakerEntities3d;
  private readonly vfx: HellbreakerVfx3d;

  // Strict Xbox WebView2 4-light rig: 2 always-on + 2 pooled PointLights (disabled when idle)
  private readonly skyAmbient: HemisphericLight;
  private readonly stormKey: DirectionalLight;
  private readonly combatFlashLight: PointLight;
  private readonly brazierFocusLight: PointLight;
  private readonly arenaLightsRig: ArenaLightsRig;
  private shadowGenerator: ShadowGenerator | null = null;
  private postPipeline: DefaultRenderingPipeline | null = null;
  private readonly registeredShadowCasters = new Set<AbstractMesh>();
  private readonly primaryEntityShadowCasters = new Map<
    string,
    { readonly mesh: AbstractMesh; readonly score: number }
  >();
  private dioramaShadowCaster: AbstractMesh | null = null;
  private lastShadowMapActive: boolean | null = null;
  private lastChiaroscuroMood: BiomeMood | null = null;

  // Render telemetry instrumentation (detached strictly in dispose())
  private readonly instrumentation: SceneInstrumentation;
  private beforeRenderObserver: Observer<Scene> | null = null;
  private afterRenderObserver: Observer<Scene> | null = null;
  private frameRenderStartMs = 0;
  private lastFrameMainThreadMs = 0;
  private lastActiveTriangles = 0;
  private lastDrawCalls = 0;

  // Camera impact punch state (Glory Strike FOV/roll smash + heavy landing / Shield Charge punch)
  private gloryPunchAmount = 0;
  private gloryRollSign = 1;
  private impactPunchAmount = 0;
  private impactDipAmount = 0;

  private combatLightTimer = 0;
  private accentLightTimer = 0;
  private lastWorldRevision = -1;
  private modelsNotifiedCount = 0;
  private readonly managedProgressiveStreaming: boolean;
  private shaderWarmupMode: ShaderWarmupMode = "off";
  private disposed = false;

  // Scratch vectors for zero-alloc camera look target & active barrel muzzle position
  private readonly tmpLookTarget = new Vector3();
  private readonly tmpMuzzlePos = new Vector3();

  constructor(
    scene: Scene,
    camera: UniversalCamera,
    catalogOptions?: {
      readonly loader?: ModelContainerLoader;
      readonly autoPreload?: boolean;
    },
  ) {
    this.scene = scene;
    this.camera = camera;
    this.managedProgressiveStreaming = catalogOptions?.autoPreload === false;

    // Disable default Babylon camera inputs; camera is driven deterministically from SimSnapshot
    if (typeof camera.inputs.clear === "function") {
      camera.inputs.clear();
    }
    camera.minZ = 0.08;
    camera.maxZ = 240;
    camera.fov = BASE_FOV_RAD;

    // Zero-pass built-in ACES filmic tone mapping + optional lightweight half-res bloom & vignette in WebGL2
    scene.imageProcessingConfiguration.toneMappingEnabled = true;
    scene.imageProcessingConfiguration.toneMappingType =
      ImageProcessingConfiguration.TONEMAPPING_ACES;
    scene.imageProcessingConfiguration.exposure = 1.18;
    scene.imageProcessingConfiguration.contrast = 1.15;

    if (canUseWebGlShadows(scene)) {
      const pipeline = new DefaultRenderingPipeline("hb-post-pipeline", true, scene, [camera]);
      pipeline.samples = 1;
      pipeline.fxaaEnabled = false;
      pipeline.bloomEnabled = true;
      pipeline.bloomThreshold = 0.78;
      pipeline.bloomWeight = 0.22;
      pipeline.bloomKernel = 40;
      pipeline.bloomScale = 0.5;
      pipeline.imageProcessingEnabled = true;
      pipeline.imageProcessing.toneMappingEnabled = true;
      pipeline.imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
      pipeline.imageProcessing.exposure = 1.18;
      pipeline.imageProcessing.contrast = 1.15;
      pipeline.imageProcessing.vignetteEnabled = true;
      pipeline.imageProcessing.vignetteWeight = 1.35;
      pipeline.imageProcessing.vignetteStretch = 0.45;
      this.postPipeline = pipeline;
    }

    // 1. Strict 4-light rig (2 always-on + 2 pooled disabled at rest -> 2 active idle, <= 4 peak)
    this.skyAmbient = new HemisphericLight("hb-storm-hemi", new Vector3(-0.18, 1, 0.22), scene);
    // Warm gold-orange key light shining from front-above-right (-X, +Y, +Z in Babylon LH)
    this.stormKey = new DirectionalLight(
      "hb-rift-dir",
      new Vector3(0.42, -0.72, -0.55).normalize(),
      scene,
    );
    this.stormKey.shadowMinZ = 1;
    this.stormKey.shadowMaxZ = 88;
    this.stormKey.autoCalcShadowZBounds = false;
    this.stormKey.autoUpdateExtends = false;
    this.stormKey.shadowOrthoScale = 0;
    this.stormKey.orthoLeft = -SHADOW_ORTHO_HALF;
    this.stormKey.orthoRight = SHADOW_ORTHO_HALF;
    this.stormKey.orthoTop = SHADOW_ORTHO_HALF;
    this.stormKey.orthoBottom = -SHADOW_ORTHO_HALF;
    this.stormKey.position.set(-14, 24, 18);

    // Lean 1024px PCF ShadowGenerator on existing stormKey (0 extra lights; safely skipped in NullEngine)
    if (canUseWebGlShadows(scene)) {
      const sg = new ShadowGenerator(SHADOW_MAP_SIZE, this.stormKey);
      sg.usePercentageCloserFiltering = true;
      sg.filteringQuality = ShadowGenerator.QUALITY_LOW;
      sg.bias = 0.0008;
      sg.normalBias = 0.022;
      sg.darkness = 0.28;
      this.shadowGenerator = sg;
    }

    this.combatFlashLight = new PointLight("hb-action-point", new Vector3(0, 2, 0), scene);
    this.combatFlashLight.range = 18;
    this.combatFlashLight.intensity = 0;
    this.combatFlashLight.setEnabled(false);

    this.brazierFocusLight = new PointLight("hb-accent-point", new Vector3(0, 2, 0), scene);
    this.brazierFocusLight.range = 14;
    this.brazierFocusLight.intensity = 0;
    this.brazierFocusLight.setEnabled(false);

    this.arenaLightsRig = {
      skyAmbient: this.skyAmbient,
      stormKey: this.stormKey,
    };

    // 2. Initialize modular 3D subsystems
    this.catalog = new HellbreakerModelCatalog(scene, catalogOptions);
    this.arena = new HellbreakerArenaBuilder(scene, this.catalog);
    this.applyChiaroscuroLighting("siege-rain");
    this.viewmodels = new HellbreakerViewmodels3d(scene, camera, this.catalog);
    this.entities = new HellbreakerEntities3d(scene, this.catalog);
    if (this.managedProgressiveStreaming) {
      this.entities.setManagedProgressiveStreaming(true);
    }
    this.vfx = new HellbreakerVfx3d(scene);

    // Wire floor shadow receivers + single-torso hero enemy/boss/Slayer Diorama shadow casters
    this.enableFloorShadowReceivers();
    this.registerTitleDioramaShadowCasters();
    this.entities.setShadowCasterCallback((mesh) => {
      this.registerEntityShadowCaster(mesh);
    });

    // 3. Hardware-accurate render telemetry (drawCalls, activeTriangles, main-thread frame time)
    this.instrumentation = new SceneInstrumentation(scene);
    this.beforeRenderObserver = scene.onBeforeRenderObservable.add(() => {
      this.frameRenderStartMs = nowMs();
    });
    this.afterRenderObserver = scene.onAfterRenderObservable.add(() => {
      const elapsed = nowMs() - this.frameRenderStartMs;
      this.lastFrameMainThreadMs = Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : 0;
      const activeIndices = this.scene.getActiveIndices();
      this.lastActiveTriangles = activeIndices > 0 ? Math.round(activeIndices / 3) : 0;
      const counterDraws = Math.round(this.instrumentation.drawCallsCounter.current);
      this.lastDrawCalls = counterDraws > 0 ? counterDraws : this.scene.getActiveMeshes().length;
    });

    // Automatically start asynchronous .glb preload in real browser/WebView2 runtimes unless managed progressively
    if (catalogOptions?.autoPreload !== false && scene.getEngine().getRenderingCanvas()) {
      void this.preloadModels();
    }
  }

  private isInactive(): boolean {
    return this.disposed || this.scene.isDisposed;
  }

  public async preloadModels(): Promise<number> {
    if (this.isInactive()) {
      return 0;
    }
    const loaded = await this.catalog.ensureAllLoaded();
    if (this.isInactive()) {
      return 0;
    }
    if (loaded > 0) {
      this.notifyModelsLoaded();
    }
    return loaded;
  }

  public loadModelsProgressive(options?: ProgressiveModelLoadOptions): Promise<number> {
    if (this.isInactive()) {
      return Promise.resolve(0);
    }
    return this.catalog.loadProgressive(options);
  }

  public prioritizeModel(id: HellbreakerModelId): void {
    this.catalog.prioritize(id);
  }

  public getRemainingModelIds(): HellbreakerModelId[] {
    return this.catalog.getRemainingIds();
  }

  public areModelsReady(): boolean {
    return this.catalog.areModelsReady();
  }

  public getTotalModelCount(): number {
    return this.catalog.getTotalCount();
  }

  /**
   * Incrementally upgrades a single newly-loaded `.glb` across arena props, viewmodels,
   * and entity/pickup pools without disturbing unrelated scene containers.
   */
  public upgradeLoadedModel(id: HellbreakerModelId): boolean {
    if (this.isInactive() || !this.catalog.isLoaded(id)) {
      return false;
    }
    let upgraded = false;
    if (this.arena.upgradeLoadedModel(id)) {
      upgraded = true;
    }
    if (this.viewmodels.upgradeLoadedModel(id)) {
      upgraded = true;
    }
    if (this.entities.upgradeLoadedModel(id)) {
      upgraded = true;
    }
    if (id === "slayer-diorama") {
      this.registerTitleDioramaShadowCasters();
    }
    this.catalog.resyncContainerLightsForModel(id);
    this.modelsNotifiedCount = this.catalog.getLoadedCount();
    return upgraded;
  }

  public upgradeAllLoadedModels(): void {
    if (this.isInactive()) {
      return;
    }
    this.notifyModelsLoaded();
  }

  public prewarmWave1EnemyRigs(): void {
    if (this.isInactive()) {
      return;
    }
    this.entities.prewarmWave1EnemyRigs();
  }

  public resyncAllContainerLights(): void {
    if (this.isInactive()) {
      return;
    }
    this.catalog.resyncContainerLights();
  }

  /**
   * Drives multi-pass shader warmup behind the opaque loading screen so 4-light, 3-light,
   * and 2-light PBR + skeletal skinning + viewmodel + shadow-caster shaders compile before
   * the player enters Title or Wave 1 combat.
   */
  public setShaderWarmupMode(mode: ShaderWarmupMode): void {
    if (this.isInactive()) {
      return;
    }
    this.shaderWarmupMode = mode;

    if (mode === "off") {
      this.viewmodels.setShaderWarmupVisible(false);
      this.entities.setShaderWarmupActive(false);
      this.vfx.setShaderWarmupActive(false);
      this.combatLightTimer = 0;
      this.accentLightTimer = 0;
      this.combatFlashLight.intensity = 0;
      this.brazierFocusLight.intensity = 0;
      this.setPooledLightEnabled(this.combatFlashLight, false);
      this.setPooledLightEnabled(this.brazierFocusLight, false);
      this.lastShadowMapActive = null;
      return;
    }

    const shadowMap = this.shadowGenerator?.getShadowMap();
    if (shadowMap) {
      shadowMap.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONEVERYFRAME;
    }

    if (mode === "pass1-4light") {
      this.arena.setTitleDioramaVisible(true);
      this.viewmodels.setShaderWarmupVisible(true);
      this.entities.setShaderWarmupActive(false);
      this.entities.setShaderWarmupActive(true, 3.6, 0, 7.6, true);
      this.vfx.setShaderWarmupActive(true, 3.6, 1.2, 4.6);
      this.camera.position.set(4.65, 1.72, 10.85);
      this.tmpLookTarget.set(3.4, 1.62, -14.0);
      this.camera.setTarget(this.tmpLookTarget);
      this.camera.rotation.z = 0;
      this.camera.fov = BASE_FOV_RAD;

      this.combatFlashLight.position.set(3.6, 2.0, 7.6);
      this.combatFlashLight.intensity = 0.001;
      this.brazierFocusLight.position.set(4.6, 2.0, 9.2);
      this.brazierFocusLight.intensity = 0.001;
      this.combatFlashLight.setEnabled(true);
      this.brazierFocusLight.setEnabled(true);
      this.catalog.resyncContainerLights();
      return;
    }

    if (mode === "pass2-3light") {
      this.arena.setTitleDioramaVisible(false);
      this.viewmodels.setShaderWarmupVisible(true);
      this.entities.setShaderWarmupActive(false);
      // Keep thrown shield disabled in pass2 so single-instance (non-INSTANCES) Shield Saw compiles too
      this.entities.setShaderWarmupActive(true, 0, 0, 36.0, false);
      this.vfx.setShaderWarmupActive(true, 0, 1.2, 33.0);
      this.camera.position.set(0, 1.72, 41.5);
      this.tmpLookTarget.set(0, 1.45, 22.0);
      this.camera.setTarget(this.tmpLookTarget);
      this.camera.rotation.z = 0;
      this.camera.fov = BASE_FOV_RAD;

      this.combatFlashLight.position.set(0, 2.0, 35.5);
      this.combatFlashLight.intensity = 0.001;
      this.combatFlashLight.setEnabled(true);
      this.brazierFocusLight.intensity = 0;
      this.brazierFocusLight.setEnabled(false);
      this.catalog.resyncContainerLights();
      return;
    }

    // pass3-2light: restore idle 2-light permutation while caching 2-light viewmodel + courtyard shaders
    this.arena.setTitleDioramaVisible(true);
    this.viewmodels.setShaderWarmupVisible(true);
    this.entities.setShaderWarmupActive(false);
    this.vfx.setShaderWarmupActive(false);
    this.camera.position.set(4.65, 1.72, 10.85);
    this.tmpLookTarget.set(3.4, 1.62, -14.0);
    this.camera.setTarget(this.tmpLookTarget);
    this.camera.rotation.z = 0;
    this.camera.fov = BASE_FOV_RAD;

    this.combatFlashLight.intensity = 0;
    this.brazierFocusLight.intensity = 0;
    this.combatFlashLight.setEnabled(false);
    this.brazierFocusLight.setEnabled(false);
    this.catalog.resyncContainerLights();
  }

  public getActiveLightCount(): number {
    let count = 0;
    if (this.skyAmbient.isEnabled()) {
      count += 1;
    }
    if (this.stormKey.isEnabled()) {
      count += 1;
    }
    if (this.combatFlashLight.isEnabled()) {
      count += 1;
    }
    if (this.brazierFocusLight.isEnabled()) {
      count += 1;
    }
    return count;
  }

  public getLoadedModelCount(): number {
    return this.catalog.getLoadedCount();
  }

  public getWorldRevision(): number {
    return this.lastWorldRevision;
  }

  public hasShadowGenerator(): boolean {
    return this.shadowGenerator !== null;
  }

  public getShadowCasterCount(): number {
    return this.registeredShadowCasters.size;
  }

  public getRiggedEnemyCount(): number {
    return this.entities.getRiggedEnemyCount();
  }

  public isTitleDioramaAnimated(): boolean {
    return this.arena.isTitleDioramaAnimated();
  }

  public resetAnimationPhases(): void {
    if (this.disposed) {
      return;
    }
    this.arena.resetAnimationPhases();
    this.entities.resetAnimationPhases();
  }

  public setAnimationsEnabled(enabled: boolean): void {
    if (this.disposed || this.scene.isDisposed) {
      return;
    }
    this.scene.animationsEnabled = enabled;
  }

  private computeDecodedTextureMB(): number {
    const seen = new Set<unknown>();
    let totalBytes = 0;
    for (let i = 0; i < this.scene.textures.length; i += 1) {
      const tex = this.scene.textures[i];
      if (!tex) {
        continue;
      }
      const internal = tex.getInternalTexture();
      const dedupeKey: unknown = internal ?? tex;
      if (seen.has(dedupeKey)) {
        continue;
      }
      seen.add(dedupeKey);
      const size = tex.getSize();
      const width = internal && internal.width > 0 ? internal.width : size.width;
      const height = internal && internal.height > 0 ? internal.height : size.height;
      if (width <= 0 || height <= 0) {
        continue;
      }
      const faces = internal?.isCube ? 6 : 1;
      const mipFactor = internal?.generateMipMaps === false ? 1 : 4 / 3;
      totalBytes += width * height * 4 * faces * mipFactor;
    }
    return Math.round((totalBytes / (1024 * 1024)) * 100) / 100;
  }

  public getTelemetry(): HellbreakerRendererTelemetry {
    const activeIndices = this.scene.getActiveIndices();
    const activeTriangles =
      activeIndices > 0 ? Math.round(activeIndices / 3) : this.lastActiveTriangles;
    const counterDraws = Math.round(this.instrumentation.drawCallsCounter.current);
    const drawCalls =
      counterDraws > 0
        ? counterDraws
        : this.lastDrawCalls > 0
          ? this.lastDrawCalls
          : this.scene.getActiveMeshes().length;
    return {
      activeLights: this.getActiveLightCount(),
      totalLights: Math.min(this.scene.lights.length, TOTAL_LIGHT_BUDGET),
      loadedModelCount: this.catalog.getLoadedCount(),
      meshCount: this.scene.meshes.length,
      materialCount: this.scene.materials.length,
      worldRevision: this.lastWorldRevision,
      activeTriangles,
      drawCalls,
      lastFrameMainThreadMs: this.lastFrameMainThreadMs,
      decodedTextureMB: this.computeDecodedTextureMB(),
    };
  }

  public sync(snapshot: SimSnapshot, events: readonly SimEvent[], dtSec: number): void {
    if (this.disposed) {
      return;
    }

    if (!this.managedProgressiveStreaming) {
      const loadedNow = this.catalog.getLoadedCount();
      if (loadedNow > this.modelsNotifiedCount) {
        this.notifyModelsLoaded();
      }
    }

    const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 0.1) : 0;

    // Deterministic worldRevision flush for VFX, collapses, camera punches & transient combat lights
    if (snapshot.worldRevision !== this.lastWorldRevision) {
      this.flushTransientState();
      this.lastWorldRevision = snapshot.worldRevision;
    }

    // 1. Dynamic biome lighting mood + dramatic warm-firelight vs cool-storm chiaroscuro contrast
    this.applyChiaroscuroLighting(snapshot.biomeMood);
    if (this.shaderWarmupMode !== "off") {
      this.arena.update(safeDt, snapshot);
      this.viewmodels.update(snapshot, safeDt);
      return;
    }
    this.updateShadowFrustumAnchor(snapshot);
    this.updateShadowMapActivity(snapshot);

    // 2. Camera framing & combat punches (Title Diorama vs Infantry FPS vs Wave 5 Atlan 4.8m cockpit)
    this.updateCameraPunches(snapshot, events, safeDt);
    this.updateCamera(snapshot);

    // 3. Arena props, 3-zone gates, destructible barricades, braziers, Shrine, Hell Rift & Diorama
    this.arena.update(safeDt, snapshot);

    // 4. Dual-hand first-person viewmodels (or Wave 5 Atlan dual gauntlets)
    this.viewmodels.update(snapshot, safeDt);
    const hasMuzzle = this.viewmodels.getActiveMuzzleWorldPosition(this.tmpMuzzlePos);

    // 5. Articulated enemies (all 8 archetypes + 6 overlays), projectiles, pickups, organic acid pools & thrown shield
    this.entities.sync(snapshot, safeDt);

    // 6. Combat VFX events (muzzle-anchored tracers/smoke/casings, tumbling debris), atmosphere & waypoints
    this.vfx.handleEvents(events, snapshot, hasMuzzle ? this.tmpMuzzlePos : null);
    this.vfx.update(snapshot, safeDt);

    // 7. Pooled combat PointLights (strictly <= 4 active lights total, snapped to active muzzle on shot)
    this.updatePooledLights(snapshot, events, safeDt, hasMuzzle ? this.tmpMuzzlePos : null);
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    if (this.beforeRenderObserver) {
      this.scene.onBeforeRenderObservable.remove(this.beforeRenderObserver);
      this.beforeRenderObserver = null;
    }
    if (this.afterRenderObserver) {
      this.scene.onAfterRenderObservable.remove(this.afterRenderObserver);
      this.afterRenderObserver = null;
    }
    this.instrumentation.dispose();

    this.entities.setShadowCasterCallback(null);
    if (this.postPipeline) {
      this.postPipeline.dispose();
      this.postPipeline = null;
    }
    if (this.shadowGenerator) {
      this.shadowGenerator.dispose();
      this.shadowGenerator = null;
    }
    this.registeredShadowCasters.clear();
    this.primaryEntityShadowCasters.clear();
    this.dioramaShadowCaster = null;
    this.lastShadowMapActive = null;

    this.vfx.dispose();
    this.entities.dispose();
    this.viewmodels.dispose();
    this.arena.dispose();
    this.catalog.dispose();

    this.combatFlashLight.dispose();
    this.brazierFocusLight.dispose();
    this.stormKey.dispose();
    this.skyAmbient.dispose();
  }

  private applyChiaroscuroLighting(mood: BiomeMood): void {
    this.arena.applyBiomeMood(mood, this.arenaLightsRig);
    if (this.lastChiaroscuroMood === mood) {
      return;
    }
    this.lastChiaroscuroMood = mood;
    const preset = CHIAROSCURO_PRESETS[mood];
    this.skyAmbient.diffuse.copyFrom(preset.skyDiffuse);
    this.skyAmbient.groundColor.copyFrom(preset.skyGround);
    this.skyAmbient.specular.copyFrom(preset.skySpecular);
    this.skyAmbient.intensity = preset.skyIntensity;
    this.stormKey.diffuse.copyFrom(preset.keyDiffuse);
    this.stormKey.specular.copyFrom(preset.keySpecular);
    this.stormKey.intensity = preset.keyIntensity;
  }

  private enableFloorShadowReceivers(): void {
    for (let i = 0; i < FLOOR_RECEIVER_NAMES.length; i += 1) {
      const name = FLOOR_RECEIVER_NAMES[i];
      if (!name) {
        continue;
      }
      const mesh = this.scene.getMeshByName(name);
      if (mesh) {
        mesh.receiveShadows = true;
      }
    }
  }

  private registerEntityShadowCaster(mesh: AbstractMesh): void {
    if (!this.shadowGenerator) {
      return;
    }
    const score = scoreShadowCasterMesh(mesh);
    if (score < 0) {
      return;
    }
    const groupKey = getShadowCasterGroupKey(mesh);
    const existing = this.primaryEntityShadowCasters.get(groupKey);
    if (existing) {
      if (existing.mesh === mesh || score <= existing.score) {
        return;
      }
      this.shadowGenerator.removeShadowCaster(existing.mesh, false);
      this.registeredShadowCasters.delete(existing.mesh);
    }
    this.primaryEntityShadowCasters.set(groupKey, { mesh, score });
    this.registeredShadowCasters.add(mesh);
    this.shadowGenerator.addShadowCaster(mesh, false);
  }

  private registerTitleDioramaShadowCasters(): void {
    const dioramaRoot = this.scene.getTransformNodeByName("hb-title-diorama-root");
    if (!dioramaRoot) {
      return;
    }
    const meshes = dioramaRoot.getChildMeshes(false);
    let hasGlbMeshes = false;
    for (let i = 0; i < meshes.length; i += 1) {
      const m = meshes[i];
      if (!m) {
        continue;
      }
      if (m.name.includes("plinth") || m.name.includes("Plinth")) {
        m.receiveShadows = true;
      }
      if (m.name.includes("hb-diorama-glb")) {
        hasGlbMeshes = true;
      }
    }
    if (!this.shadowGenerator) {
      return;
    }
    let bestMesh: AbstractMesh | null = null;
    let bestScore = -1;
    for (let i = 0; i < meshes.length; i += 1) {
      const m = meshes[i];
      if (!m) {
        continue;
      }
      if (hasGlbMeshes && !m.name.includes("hb-diorama-glb")) {
        continue;
      }
      const score = scoreShadowCasterMesh(m);
      if (score > bestScore) {
        bestScore = score;
        bestMesh = m;
      }
    }
    if (bestMesh === this.dioramaShadowCaster) {
      return;
    }
    if (this.dioramaShadowCaster) {
      this.shadowGenerator.removeShadowCaster(this.dioramaShadowCaster, false);
      this.registeredShadowCasters.delete(this.dioramaShadowCaster);
    }
    this.dioramaShadowCaster = bestMesh;
    if (bestMesh) {
      this.registeredShadowCasters.add(bestMesh);
      this.shadowGenerator.addShadowCaster(bestMesh, false);
    }
  }

  private updateShadowMapActivity(snapshot: SimSnapshot): void {
    if (!this.shadowGenerator) {
      return;
    }
    let hasActiveCasters = false;
    if (snapshot.mode === "title") {
      hasActiveCasters = this.dioramaShadowCaster !== null;
    } else {
      for (let i = 0; i < snapshot.enemies.length; i += 1) {
        const e = snapshot.enemies[i];
        if (e && e.hp > 0 && e.aiState !== "dead") {
          hasActiveCasters = true;
          break;
        }
      }
    }
    if (hasActiveCasters === this.lastShadowMapActive) {
      return;
    }
    this.lastShadowMapActive = hasActiveCasters;
    const shadowMap = this.shadowGenerator.getShadowMap();
    if (!shadowMap) {
      return;
    }
    if (hasActiveCasters) {
      shadowMap.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONEVERYFRAME;
    } else {
      shadowMap.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
      shadowMap.resetRefreshCounter();
    }
  }

  private updateShadowFrustumAnchor(snapshot: SimSnapshot): void {
    if (!this.shadowGenerator) {
      return;
    }
    const focusX =
      snapshot.mode === "title"
        ? HellbreakerArenaBuilder.TITLE_DIORAMA_POS.x
        : Math.round(snapshot.player.x * 2) * 0.5;
    const focusY = snapshot.mode === "title" ? 0.5 : Math.round(snapshot.player.y * 2) * 0.5;
    const focusZ =
      snapshot.mode === "title"
        ? HellbreakerArenaBuilder.TITLE_DIORAMA_POS.z
        : Math.round(snapshot.player.z * 2) * 0.5;
    const dir = this.stormKey.direction;
    this.stormKey.position.set(
      focusX - dir.x * SHADOW_LIGHT_OFFSET_DIST,
      focusY - dir.y * SHADOW_LIGHT_OFFSET_DIST,
      focusZ - dir.z * SHADOW_LIGHT_OFFSET_DIST,
    );
  }

  private notifyModelsLoaded(): void {
    this.modelsNotifiedCount = this.catalog.getLoadedCount();
    this.arena.onModelsLoaded();
    this.viewmodels.onModelsLoaded();
    this.entities.onModelsLoaded();
    this.registerTitleDioramaShadowCasters();
    this.catalog.resyncContainerLights();
  }

  private flushTransientState(): void {
    this.vfx.flush();
    this.entities.flush();
    this.gloryPunchAmount = 0;
    this.impactPunchAmount = 0;
    this.impactDipAmount = 0;
    this.combatLightTimer = 0;
    this.accentLightTimer = 0;
    this.setPooledLightEnabled(this.combatFlashLight, false);
    this.combatFlashLight.intensity = 0;
    this.setPooledLightEnabled(this.brazierFocusLight, false);
    this.brazierFocusLight.intensity = 0;
  }

  private setPooledLightEnabled(light: PointLight, enabled: boolean): void {
    if (light.isEnabled() === enabled) {
      return;
    }
    light.setEnabled(enabled);
    if (this.catalog.getLoadedCount() > 0) {
      this.catalog.resyncContainerLights(light);
    }
  }

  private updateCameraPunches(
    snapshot: SimSnapshot,
    events: readonly SimEvent[],
    dtSec: number,
  ): void {
    if (snapshot.mode === "title") {
      this.gloryPunchAmount = 0;
      this.impactPunchAmount = 0;
      this.impactDipAmount = 0;
      return;
    }

    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      if (!ev) {
        continue;
      }
      if (ev.kind === "glory-strike") {
        this.gloryRollSign = -this.gloryRollSign;
        this.gloryPunchAmount = 1;
      } else if (ev.kind === "shield-parry") {
        this.impactPunchAmount = Math.max(this.impactPunchAmount, 0.45);
      } else if (ev.kind === "shield-block") {
        this.impactPunchAmount = Math.max(this.impactPunchAmount, ev.guardBroken ? 0.85 : 0.28);
        if (ev.guardBroken) {
          this.impactDipAmount = Math.max(this.impactDipAmount, 0.14);
        }
      } else if (ev.kind === "enemy-melee-attack") {
        if (ev.enemyKind === "hell-titan") {
          this.impactPunchAmount = Math.max(this.impactPunchAmount, 0.75);
          this.impactDipAmount = Math.max(this.impactDipAmount, 0.22);
        } else {
          const dist = Math.hypot(
            ev.position.x - snapshot.player.x,
            ev.position.z - snapshot.player.z,
          );
          if (dist <= 6.5) {
            this.impactPunchAmount = Math.max(this.impactPunchAmount, 0.35);
            this.impactDipAmount = Math.max(this.impactDipAmount, 0.08);
          }
        }
      } else if (ev.kind === "player-land" && ev.heavy) {
        this.impactPunchAmount = Math.max(this.impactPunchAmount, 0.85);
        this.impactDipAmount = Math.max(this.impactDipAmount, 0.22);
      } else if (ev.kind === "shield-charge-impact" || ev.kind === "gate-breached") {
        this.impactPunchAmount = 1;
        this.impactDipAmount = Math.max(this.impactDipAmount, 0.14);
      } else if (ev.kind === "atlan-stomp") {
        this.impactPunchAmount = 1;
        this.impactDipAmount = Math.max(this.impactDipAmount, 0.32);
      }
    }

    this.impactPunchAmount = clamp(this.impactPunchAmount, 0, 1);
    this.impactDipAmount = clamp(this.impactDipAmount, 0, 0.36);

    if (snapshot.player.gloryStrikeTimer > 0) {
      const timerRatio = clamp(snapshot.player.gloryStrikeTimer / 0.35, 0.25, 1);
      this.gloryPunchAmount = Math.max(this.gloryPunchAmount, timerRatio);
    } else if (this.gloryPunchAmount > 0) {
      this.gloryPunchAmount = Math.max(0, this.gloryPunchAmount - dtSec * 3.8);
    }

    if (this.impactPunchAmount > 0) {
      this.impactPunchAmount = Math.max(0, this.impactPunchAmount - dtSec * 4.2);
    }
    if (this.impactDipAmount > 0) {
      this.impactDipAmount = Math.max(0, this.impactDipAmount - dtSec * 1.4);
    }
  }

  private updateCamera(snapshot: SimSnapshot): void {
    const isTitle = snapshot.mode === "title";
    this.arena.setTitleDioramaVisible(isTitle);

    if (isTitle) {
      // Frame live 3D Slayer Diorama (x: 2.4, z: 7.4) right-of-center (~62%–90% screen X)
      // with unobstructed sightline to the blazing Hell Rift & Atlan vs. Titan horizon
      const t = snapshot.visualClockSec;
      const sway = t * 0.14;
      const camX = 4.65 + Math.sin(sway) * 0.35;
      const camY = 1.72 + Math.sin(t * 0.22) * 0.06;
      const camZ = 10.85 + Math.cos(sway) * 0.25;

      this.camera.position.set(camX, camY, camZ);
      this.tmpLookTarget.set(3.4, 1.62, -14.0);
      this.camera.setTarget(this.tmpLookTarget);
      this.camera.rotation.z = 0;
      this.camera.fov = BASE_FOV_RAD;
      return;
    }

    const p = snapshot.player;
    const isAtlan = snapshot.simMode === "atlan";
    const baseEyeHeight = isAtlan ? ATLAN_EYE_HEIGHT : PLAYER_EYE_HEIGHT;

    const strideWeight = p.grounded ? clamp(p.moveSpeedNorm, 0, 1) : 0;
    const bobAmp = isAtlan ? 0.09 : 0.045;
    const bobY = Math.sin(p.stridePhase * 2) * bobAmp * strideWeight;

    const shake = p.screenShake;
    const shakeX = shake > 0 ? Math.sin(snapshot.visualClockSec * 57) * shake * 0.14 : 0;
    const shakeY = shake > 0 ? Math.cos(snapshot.visualClockSec * 63) * shake * 0.14 : 0;

    const cosPitch = Math.cos(p.pitch);
    const lookX = Math.sin(p.yaw) * cosPitch;
    const lookY = -Math.sin(p.pitch);
    const lookZ = Math.cos(p.yaw) * cosPitch;

    // Glory Strike forward lunge & heavy landing/Shield Charge camera dip
    const gloryLunge = this.gloryPunchAmount * 0.28;
    const eyeX = p.x + shakeX + lookX * gloryLunge;
    const eyeY = p.y + baseEyeHeight + bobY + shakeY - this.impactDipAmount;
    const eyeZ = p.z + lookZ * gloryLunge;

    this.camera.position.set(eyeX, eyeY, eyeZ);

    this.tmpLookTarget.set(eyeX + lookX, eyeY + lookY, eyeZ + lookZ);
    this.camera.setTarget(this.tmpLookTarget);

    // Subtle impact Dutch roll on Glory Strike / Shield Charge (applied after setTarget)
    const chargeRoll = p.shieldCharge.active ? -0.025 : 0;
    const gloryRoll = this.gloryPunchAmount * GLORY_ROLL_MAX_RAD * this.gloryRollSign;
    this.camera.rotation.z = gloryRoll + chargeRoll;

    const baseFov = p.cameraFovRad > 0.2 ? p.cameraFovRad : BASE_FOV_RAD;
    const fovPunch =
      this.gloryPunchAmount * GLORY_FOV_SURGE_RAD +
      this.impactPunchAmount * LANDING_FOV_SURGE_RAD +
      (p.shieldCharge.active ? CHARGE_FOV_SURGE_RAD : 0);
    this.camera.fov = baseFov + fovPunch;
  }

  private triggerCombatLight(
    x: number,
    y: number,
    z: number,
    color: Color3,
    intensity: number,
    durationSec: number,
  ): void {
    this.combatFlashLight.position.set(x, y, z);
    this.combatFlashLight.diffuse.copyFrom(color);
    this.combatFlashLight.specular.copyFrom(color);
    this.combatFlashLight.intensity = intensity;
    this.combatLightTimer = Math.max(this.combatLightTimer, durationSec);
    this.setPooledLightEnabled(this.combatFlashLight, true);
  }

  private triggerAccentLight(
    x: number,
    y: number,
    z: number,
    color: Color3,
    intensity: number,
    durationSec: number,
  ): void {
    this.brazierFocusLight.position.set(x, y, z);
    this.brazierFocusLight.diffuse.copyFrom(color);
    color.scaleToRef(0.35, this.brazierFocusLight.specular);
    this.brazierFocusLight.intensity = intensity;
    this.accentLightTimer = Math.max(this.accentLightTimer, durationSec);
    this.setPooledLightEnabled(this.brazierFocusLight, true);
  }

  private updatePooledLights(
    snapshot: SimSnapshot,
    events: readonly SimEvent[],
    dtSec: number,
    muzzleWorldPos: Vector3 | null,
  ): void {
    const p = snapshot.player;
    const eyeH = snapshot.simMode === "atlan" ? ATLAN_EYE_HEIGHT : PLAYER_EYE_HEIGHT;

    // 1. Trigger transient lights from combat & pickup events
    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      if (!ev) {
        continue;
      }
      switch (ev.kind) {
        case "shield-parry":
          this.triggerCombatLight(
            ev.position.x,
            ev.position.y + 0.3,
            ev.position.z,
            PARRY_GREEN_LIGHT,
            4.2,
            0.22,
          );
          break;
        case "shield-block":
          this.triggerCombatLight(
            p.x + Math.sin(p.yaw) * 1.1,
            p.y + eyeH - 0.15,
            p.z + Math.cos(p.yaw) * 1.1,
            ev.guardBroken ? ENEMY_FIRE_LIGHT : THROWN_SHIELD_LIGHT,
            ev.guardBroken ? 3.8 : 2.8,
            ev.guardBroken ? 0.2 : 0.12,
          );
          break;
        case "armor-shatter":
          this.triggerCombatLight(
            ev.position.x,
            ev.position.y + 0.8,
            ev.position.z,
            SUPERHEAT_WHITE_LIGHT,
            4.6,
            0.26,
          );
          break;
        case "gate-breached":
          this.triggerCombatLight(
            ev.position.x,
            ev.position.y + 1.8,
            ev.position.z,
            HEAVY_LAND_LIGHT,
            4.8,
            0.34,
          );
          break;
        case "plasma-overload":
          this.triggerCombatLight(
            ev.position.x,
            ev.position.y + 0.8,
            ev.position.z,
            PLASMA_CYAN_LIGHT,
            4.4,
            0.26,
          );
          break;
        case "glory-strike":
          this.triggerCombatLight(
            ev.position.x,
            ev.position.y + 1.0,
            ev.position.z,
            GLORY_VIOLET_LIGHT,
            4.0,
            0.24,
          );
          break;
        case "morale-shield-broken":
          this.triggerAccentLight(
            ev.position.x,
            ev.position.y + 1.4,
            ev.position.z,
            GOLD_SHATTER_LIGHT,
            4.2,
            0.3,
          );
          break;
        case "shield-rune-proc":
          this.triggerAccentLight(
            ev.target.x,
            ev.target.y + 1.2,
            ev.target.z,
            ev.runeId === "heaven-splitter" ? PLASMA_CYAN_LIGHT : HEAVY_LAND_LIGHT,
            3.8,
            0.26,
          );
          break;
        case "player-land":
          if (ev.heavy) {
            this.triggerAccentLight(
              ev.position.x,
              ev.position.y + 0.8,
              ev.position.z,
              HEAVY_LAND_LIGHT,
              3.4,
              0.24,
            );
          }
          break;
        case "atlan-stomp":
        case "atlan-finisher":
          this.triggerAccentLight(
            ev.position.x,
            ev.position.y + 2.5,
            ev.position.z,
            GOLD_SHATTER_LIGHT,
            4.8,
            0.32,
          );
          break;
        case "pickup-collected":
          if (this.accentLightTimer < 0.06) {
            const px = ev.position ? ev.position.x : p.x + Math.sin(p.yaw) * 1.0;
            const py = ev.position ? ev.position.y + 0.3 : p.y + eyeH - 0.35;
            const pz = ev.position ? ev.position.z : p.z + Math.cos(p.yaw) * 1.0;
            this.triggerAccentLight(px, py, pz, getPickupLightColor(ev.pickupKind), 2.6, 0.12);
          }
          break;
        case "enemy-telegraph-green":
          if (this.accentLightTimer < 0.05) {
            this.triggerAccentLight(
              ev.position.x,
              ev.position.y + 0.4,
              ev.position.z,
              PARRY_GREEN_LIGHT,
              2.0,
              0.1,
            );
          }
          break;
        case "enemy-telegraph-red":
          if (this.accentLightTimer < 0.05) {
            this.triggerAccentLight(
              ev.position.x,
              ev.position.y + 0.4,
              ev.position.z,
              ENEMY_FIRE_LIGHT,
              2.0,
              0.1,
            );
          }
          break;
        case "enemy-fireball":
          if (this.accentLightTimer < 0.06) {
            this.triggerAccentLight(
              ev.position.x,
              ev.position.y + 0.3,
              ev.position.z,
              getProjectileLightColor(ev.projectileKind, ev.isGreen),
              2.2,
              0.11,
            );
          }
          break;
        case "enemy-melee-attack":
          this.triggerAccentLight(
            ev.position.x,
            ev.position.y + 0.5,
            ev.position.z,
            ev.isGreen ? PARRY_GREEN_LIGHT : ENEMY_FIRE_LIGHT,
            ev.enemyKind === "hell-titan" ? 4.4 : 3.4,
            0.18,
          );
          break;
        case "projectile-impact":
          if (this.accentLightTimer < 0.06) {
            this.triggerAccentLight(
              ev.position.x,
              ev.position.y + 0.3,
              ev.position.z,
              getProjectileLightColor(ev.projectileKind),
              ev.projectileKind === "reflected-surge" ? 2.2 : 2.6,
              0.12,
            );
          }
          break;
        default:
          break;
      }
    }

    // 2. Continuous per-frame combat flash checks (parry flash / weapon muzzle flash)
    if (p.parryFlashTimer > 0) {
      this.triggerCombatLight(
        p.x + Math.sin(p.yaw) * 1.1,
        p.y + eyeH - 0.15,
        p.z + Math.cos(p.yaw) * 1.1,
        PARRY_GREEN_LIGHT,
        3.6,
        0.1,
      );
    } else if (p.muzzleFlashTimer > 0) {
      const flashColor =
        p.equippedWeapon === "accelerator" || p.equippedWeapon === "cycler"
          ? PLASMA_CYAN_LIGHT
          : p.equippedWeapon === "bfc"
            ? PARRY_GREEN_LIGHT
            : MUZZLE_AMBER_LIGHT;
      const mx = muzzleWorldPos ? muzzleWorldPos.x : p.x + Math.sin(p.yaw) * 1.25;
      const my = muzzleWorldPos ? muzzleWorldPos.y : p.y + eyeH - 0.1;
      const mz = muzzleWorldPos ? muzzleWorldPos.z : p.z + Math.cos(p.yaw) * 1.25;
      this.triggerCombatLight(mx, my, mz, flashColor, 3.2, 0.09);
    }

    // 3. Thrown / embedded Shield Saw accent light
    if (snapshot.thrownShield.active) {
      const pos = this.entities.getThrownShieldWorldPos();
      this.triggerAccentLight(pos.x, pos.y + 0.2, pos.z, THROWN_SHIELD_LIGHT, 2.8, 0.08);
    }

    // 4. Decay and disable idle pooled lights (strictly 2 active idle!)
    if (this.combatLightTimer > 0) {
      this.combatLightTimer = Math.max(0, this.combatLightTimer - dtSec);
      if (this.combatLightTimer <= 0) {
        this.combatFlashLight.intensity = 0;
        this.setPooledLightEnabled(this.combatFlashLight, false);
      } else {
        this.combatFlashLight.intensity *= clamp(1 - dtSec * 3.5, 0.4, 1);
      }
    }

    if (this.accentLightTimer > 0) {
      this.accentLightTimer = Math.max(0, this.accentLightTimer - dtSec);
      if (this.accentLightTimer <= 0) {
        this.brazierFocusLight.intensity = 0;
        this.setPooledLightEnabled(this.brazierFocusLight, false);
      } else {
        this.brazierFocusLight.intensity *= clamp(1 - dtSec * 3.5, 0.4, 1);
      }
    }
  }
}
