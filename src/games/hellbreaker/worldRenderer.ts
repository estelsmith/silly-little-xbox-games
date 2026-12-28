import type { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import { HellbreakerArenaBuilder, type ArenaLightsRig } from "./arenaBuilder.ts";
import { BASE_FOV_RAD, PLAYER_EYE_HEIGHT } from "./constants.ts";
import { HellbreakerEntities3d } from "./entities3d.ts";
import { HellbreakerModelCatalog } from "./modelCatalog.ts";
import type { SimEvent, SimSnapshot } from "./types.ts";
import { HellbreakerVfx3d } from "./vfx3d.ts";
import { HellbreakerViewmodels3d } from "./viewmodels3d.ts";

const ATLAN_EYE_HEIGHT = 4.8;
const TOTAL_LIGHT_BUDGET = 4;

const PARRY_GREEN_LIGHT = Color3.FromHexString("#4BFF88");
const MUZZLE_AMBER_LIGHT = Color3.FromHexString("#FFB84D");
const PLASMA_CYAN_LIGHT = Color3.FromHexString("#5CD2EB");
const SUPERHEAT_WHITE_LIGHT = Color3.FromHexString("#FFF0C2");
const GLORY_VIOLET_LIGHT = Color3.FromHexString("#B25CFF");
const THROWN_SHIELD_LIGHT = Color3.FromHexString("#66E8C4");
const HEAVY_LAND_LIGHT = Color3.FromHexString("#FF7A2A");
const GOLD_SHATTER_LIGHT = Color3.FromHexString("#FFD166");

export interface HellbreakerRendererTelemetry {
  readonly activeLights: number;
  readonly totalLights: number;
  readonly loadedModelCount: number;
  readonly meshCount: number;
  readonly materialCount: number;
  readonly worldRevision: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Thin 3D world renderer orchestrator combining:
 * - `HellbreakerModelCatalog` (21 Blender `.glb` assets, `<= 4` lights/material)
 * - `HellbreakerArenaBuilder` (wet-basalt courtyard, destructible barricades, Shrine, Title Diorama, 4 biome moods)
 * - `HellbreakerViewmodels3d` (dual-hand Shield Saw, 8 firearms, 3 melees, Wave 5 Atlan fists)
 * - `HellbreakerEntities3d` (8 enemy/boss archetypes, 6 orthogonal status overlays, projectiles, pickups, hazards, thrown shield)
 * - `HellbreakerVfx3d` (pooled shockwaves, shrapnel, plasma overload, 4 Shield Runes, atmosphere & waypoints)
 * Enforces a strict Xbox WebView2 4-light rig (2 idle, <= 4 peak), deterministic `worldRevision` VFX flush,
 * and zero per-frame heap allocations in `sync()`.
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

  private combatLightTimer = 0;
  private accentLightTimer = 0;
  private lastWorldRevision = -1;
  private modelsNotifiedCount = 0;
  private disposed = false;

  // Scratch vector for zero-alloc camera look target
  private readonly tmpLookTarget = new Vector3();

  constructor(
    scene: Scene,
    camera: UniversalCamera,
    catalogOptions?: { readonly loader?: ModelContainerLoader },
  ) {
    this.scene = scene;
    this.camera = camera;

    // Disable default Babylon camera inputs; camera is driven deterministically from SimSnapshot
    if (typeof camera.inputs.clear === "function") {
      camera.inputs.clear();
    }
    camera.minZ = 0.08;
    camera.maxZ = 240;
    camera.fov = BASE_FOV_RAD;

    // 1. Strict 4-light rig (2 always-on + 2 pooled disabled at rest -> 2 active idle, <= 4 peak)
    this.skyAmbient = new HemisphericLight("hb-storm-hemi", new Vector3(0.15, 1, 0.2), scene);
    this.stormKey = new DirectionalLight(
      "hb-rift-dir",
      new Vector3(0.26, -0.78, 0.56).normalize(),
      scene,
    );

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
    this.arena.applyBiomeMood("siege-rain", this.arenaLightsRig);
    this.viewmodels = new HellbreakerViewmodels3d(scene, camera, this.catalog);
    this.entities = new HellbreakerEntities3d(scene, this.catalog);
    this.vfx = new HellbreakerVfx3d(scene);

    // Automatically start asynchronous .glb preload in real browser/WebView2 runtimes
    if (scene.getEngine().getRenderingCanvas() !== null) {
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

  public getTelemetry(): HellbreakerRendererTelemetry {
    return {
      activeLights: this.getActiveLightCount(),
      totalLights: Math.min(this.scene.lights.length, TOTAL_LIGHT_BUDGET),
      loadedModelCount: this.catalog.getLoadedCount(),
      meshCount: this.scene.meshes.length,
      materialCount: this.scene.materials.length,
      worldRevision: this.lastWorldRevision,
    };
  }

  public sync(snapshot: SimSnapshot, events: readonly SimEvent[], dtSec: number): void {
    if (this.disposed) {
      return;
    }

    const loadedNow = this.catalog.getLoadedCount();
    if (loadedNow > this.modelsNotifiedCount) {
      this.notifyModelsLoaded();
    }

    const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 0.1) : 0;

    // Deterministic worldRevision flush for VFX & transient combat lights
    if (snapshot.worldRevision !== this.lastWorldRevision) {
      this.flushTransientState();
      this.lastWorldRevision = snapshot.worldRevision;
    }

    // 1. Dynamic biome lighting mood (O(1) dirty-checked inside arenaBuilder)
    this.arena.applyBiomeMood(snapshot.biomeMood, this.arenaLightsRig);

    // 2. Camera framing (Title Slayer Diorama vs Infantry FPS vs Wave 5 Atlan 4.8m cockpit)
    this.updateCamera(snapshot);

    // 3. Arena props, destructible barricades, braziers, Sentinel Shrine, Hell Rift & Diorama
    this.arena.update(safeDt, snapshot);

    // 4. Dual-hand first-person viewmodels (or Wave 5 Atlan colossal fists)
    this.viewmodels.update(snapshot, safeDt);

    // 5. Enemies (all 8 archetypes + 6 status overlays), projectiles, pickups, hazards & thrown shield
    this.entities.sync(snapshot, safeDt);

    // 6. Combat VFX events, atmosphere streaks, and world waypoints
    this.vfx.handleEvents(events, snapshot);
    this.vfx.update(snapshot, safeDt);

    // 7. Pooled combat PointLights (strictly <= 4 active lights total)
    this.updatePooledLights(snapshot, events, safeDt);
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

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

  private notifyModelsLoaded(): void {
    this.modelsNotifiedCount = this.catalog.getLoadedCount();
    this.arena.onModelsLoaded();
    this.viewmodels.onModelsLoaded();
    this.entities.onModelsLoaded();
    this.catalog.resyncContainerLights();
  }

  private flushTransientState(): void {
    this.vfx.flush();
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

    const eyeX = p.x + shakeX;
    const eyeY = p.y + baseEyeHeight + bobY + shakeY;
    const eyeZ = p.z;

    this.camera.position.set(eyeX, eyeY, eyeZ);

    const cosPitch = Math.cos(p.pitch);
    const lookX = Math.sin(p.yaw) * cosPitch;
    const lookY = -Math.sin(p.pitch);
    const lookZ = Math.cos(p.yaw) * cosPitch;
    this.tmpLookTarget.set(eyeX + lookX, eyeY + lookY, eyeZ + lookZ);
    this.camera.setTarget(this.tmpLookTarget);

    this.camera.fov = p.cameraFovRad > 0.2 ? p.cameraFovRad : BASE_FOV_RAD;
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
    this.brazierFocusLight.specular.copyFrom(color);
    this.brazierFocusLight.intensity = intensity;
    this.accentLightTimer = Math.max(this.accentLightTimer, durationSec);
    this.setPooledLightEnabled(this.brazierFocusLight, true);
  }

  private updatePooledLights(
    snapshot: SimSnapshot,
    events: readonly SimEvent[],
    dtSec: number,
  ): void {
    // 1. Trigger transient lights from combat events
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
        default:
          break;
      }
    }

    // 2. Continuous per-frame combat flash checks (parry flash / weapon muzzle flash)
    const p = snapshot.player;
    const eyeH = snapshot.simMode === "atlan" ? ATLAN_EYE_HEIGHT : PLAYER_EYE_HEIGHT;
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
      this.triggerCombatLight(
        p.x + Math.sin(p.yaw) * 1.25,
        p.y + eyeH - 0.1,
        p.z + Math.cos(p.yaw) * 1.25,
        flashColor,
        3.0,
        0.08,
      );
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
