import { AssetContainer } from "@babylonjs/core/assetContainer";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import {
  GRENADE_RELEASE_SEC,
  GRENADE_THROW_ANIM_SEC,
  PLAYER_EYE_HEIGHT,
  WEAPON_SPECS,
  WEAPONS_WITH_SIGHT_RETICLE,
} from "./constants.ts";
import { ToxicModelCatalog } from "./modelCatalog.ts";
import { createMuzzleFlashRig } from "./muzzleFlash.ts";
import { SludgeSquadSimulation } from "./simulation.ts";
import type {
  CommandoClassId,
  GameMode,
  HubModalKind,
  PlayerSimState,
  SimInputFrame,
  WeaponId,
} from "./types.ts";
import {
  thumperImpactAngleRad,
  ToxicViewmodelRenderer,
  type ViewmodelMotionInput,
} from "./viewmodels.ts";
import { sampleTerrainHeight } from "./worldData.ts";

interface MutableTestSim {
  worldRevision: number;
  mode: GameMode;
  hubModal?: HubModalKind;
  classId?: CommandoClassId;
  visualTimeSec: number;
  player: PlayerSimState;
}

function createTestSim(overrides?: Partial<MutableTestSim>): MutableTestSim {
  return {
    worldRevision: 1,
    mode: "playing",
    hubModal: "none",
    visualTimeSec: 0,
    player: {
      x: 0,
      y: 2.4,
      z: -70,
      vy: 0,
      yaw: 0,
      pitch: 0,
      hp: 100,
      maxHp: 100,
      sludgeContamination: 0,
      inMud: false,
      inVehicle: false,
      activeWeapon: "assault-rifle",
      weaponSwapTimerSec: 0,
      weaponSwapDurationSec: 0,
      weaponSwapFrom: "assault-rifle",
      ammo: {
        "assault-rifle": { mag: 32, reserve: 160 },
        "holo-shotgun": { mag: 6, reserve: 36 },
        "keris-smg": { mag: 40, reserve: 200 },
        "mk110-sniper": { mag: 8, reserve: 40 },
        "casull-revolver": { mag: 6, reserve: 42 },
        flamethrower: { mag: 80, reserve: 240 },
        "thumper-gl": { mag: 1, reserve: 12 },
      },
      reloadingSec: 0,
      reloadDurationSec: 0,
      shotgunReloadPhase: "none",
      shotgunPhaseElapsedSec: 0,
      shotgunPhaseDurationSec: 0,
      shotgunShellsLoaded: 0,
      shotgunShellsTarget: 0,
      fireCooldownSec: 0,
      meleeSwingSec: 0,
      meleeCooldownSec: 0,
      meleeStamina: 3,
      maxMeleeStamina: 3,
      meleeStaminaRegenDelaySec: 0,
      grenades: 3,
      maxGrenades: 4,
      grenadeCooldownSec: 0,
      grenadeThrowTimerSec: 0,
      skillCooldownSec: 0,
      skillActiveSec: 0,
      adsBlend: 0,
      sprinting: false,
      recoilKick: 0,
      damageFlashSec: 0,
      hitMarkerSec: 0,
      hitMarkerCrit: false,
      walkPhase: 0,
      screenBloodSec: 0,
      screenBloodIntensity: 0,
      screenBloodSeed: 0,
      hearts: 4,
      maxHearts: 4,
      downed: false,
      bleedoutSec: 0,
      reviveProgress: 0,
      medkits: 1,
      maxMedkits: 2,
      hasSludgeSeed: false,
      hitIndicator: { bearingDeg: 0, ttlSec: 0, intensity: 0 },
      loadout: {
        primary: "assault-rifle",
        secondary: "holo-shotgun",
        heavy: "flamethrower",
        melee: "wonderboy-bat",
        throwable: "frag",
      },
      equippedMelee: "wonderboy-bat",
      equippedThrowable: "frag",
      crouching: false,
      dodgeSec: 0,
      dodgeCooldownSec: 0,
      dodgeDirX: 0,
      dodgeDirZ: 0,
      carryingFuelCanId: null,
      snaredByEnemyId: null,
      snareBreakHp: 0,
      aimTargetDistanceM: 25,
    },
    ...overrides,
  };
}

function createZeroMotion(overrides?: Partial<ViewmodelMotionInput>): ViewmodelMotionInput {
  return {
    lookDeltaYaw: 0,
    lookDeltaPitch: 0,
    strafeVel: 0,
    forwardVel: 0,
    verticalVel: 0,
    landedImpulse: 0,
    ...overrides,
  };
}

function createMockSubPartContainer(scene: Scene, url: string): AssetContainer {
  const container = new AssetContainer(scene);
  const root = new TransformNode(`mock-root-${url}`, scene);
  container.transformNodes.push(root);

  const addPart = (
    name: string,
    withQuaternion = false,
    parent: TransformNode = root,
    position: readonly [number, number, number] = [0, 0, 0],
  ): Mesh => {
    const mesh = CreateBox(name, { size: 0.05 }, scene);
    mesh.parent = parent;
    mesh.position.set(...position);
    if (withQuaternion) {
      mesh.rotationQuaternion = Quaternion.Identity();
    }
    scene.removeMesh(mesh);
    container.meshes.push(mesh);
    return mesh;
  };

  if (url.includes("assault-rifle")) {
    addPart("ARBody");
    addPart("ARMagazine", true);
    addPart("ARChargingHandle");
    addPart("ARBoltCarrier");
  } else if (url.includes("holo-shotgun")) {
    addPart("ShotgunBody");
    addPart("ShotgunPumpForend");
    addPart("ShotgunReloadShell");
  } else if (url.includes("flamethrower")) {
    addPart("FlamerBody");
    addPart("FlamerFuelTankL");
    addPart("FlamerFuelTankR");
  } else if (url.includes("tactical-hands")) {
    addPart("HandRight");
    addPart("HandLeft", true);
  } else if (url.includes("frag-grenade")) {
    addPart("FragGrenadeBody");
  } else if (url.includes("vm-smg")) {
    const body = addPart("SmgBody");
    addPart("SmgMagazine", false, body, [0, -0.031, 0.122]);
  } else if (url.includes("vm-sniper")) {
    const body = addPart("Mk110SniperBody");
    addPart("Mk110Magazine", false, body, [0, 0, 0.106]);
    addPart("Mk110Bolt", false, body, [0, 0.072, -0.016]);
    addPart("Mk110ScopeGlassMesh");
  } else if (url.includes("vm-sidearm")) {
    const body = addPart("CasullRevolverBody");
    addPart("CasullCylinder", false, body, [0.015, 0.031, 0.0415]);
    addPart("CasullOpticReticle");
  } else if (url.includes("vm-thumper")) {
    const receiver = addPart("ThumperReceiver");
    const barrel = addPart("ThumperBarrel", false, receiver, [0, 0.022, 0.096]);
    addPart("ThumperShell", false, barrel, [0, 0.046, -0.012]);
  } else if (url.includes("throwable-molotov")) {
    addPart("Molotov");
  } else if (url.includes("throwable-bait")) {
    addPart("BaitGrenade");
  } else if (url.includes("vm-katana")) {
    addPart("KatanaBlade");
  } else if (url.includes("vm-fire-axe")) {
    addPart("FireAxeHead");
  } else {
    addPart("WonderboyBat");
  }

  scene.removeTransformNode(root);
  return container;
}

function createRig(options?: { readonly withMockModels?: boolean }): {
  engine: NullEngine;
  scene: Scene;
  camera: UniversalCamera;
  catalog: ToxicModelCatalog;
  renderer: ToxicViewmodelRenderer;
  baselineCounts: {
    meshes: number;
    materials: number;
    textures: number;
    nodes: number;
  };
} {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const camera = new UniversalCamera("test-cam", new Vector3(0, 4.1, -70), scene);
  camera.rotation.set(0, 0, 0);

  const mockLoader: ModelContainerLoader | undefined = options?.withMockModels
    ? (url, targetScene) =>
        Promise.resolve(createMockSubPartContainer(targetScene, typeof url === "string" ? url : ""))
    : undefined;

  const catalog = new ToxicModelCatalog(scene, {
    autoLoad: false,
    ...(mockLoader ? { loader: mockLoader } : {}),
  });

  const baselineCounts = {
    meshes: scene.meshes.length,
    materials: scene.materials.length,
    textures: scene.textures.length,
    nodes: scene.transformNodes.length,
  };

  const renderer = new ToxicViewmodelRenderer(scene, camera, catalog);
  return { engine, scene, camera, catalog, renderer, baselineCounts };
}

/** Fires the shotgun and works its pump, which is what throws the spent hull out. */
function ejectShotgunHull(renderer: ToxicViewmodelRenderer, sim: MutableTestSim): void {
  const previous = sim.player.activeWeapon;
  sim.player.activeWeapon = "holo-shotgun";
  renderer.sync(sim, 0);
  renderer.spawnShellCasing("holo-shotgun");
  sim.player.weaponCycleRatio = 0.5;
  renderer.sync(sim, 0);
  sim.player.weaponCycleRatio = 0;
  sim.player.activeWeapon = previous;
  renderer.sync(sim, 0);
}

function getEnabledMeshesByPrefix(scene: Scene, prefix: string) {
  return scene.meshes.filter(
    (m) => m.name.startsWith(prefix) && !m.name.endsWith("-proto") && m.isEnabled(),
  );
}

describe("ToxicViewmodelRenderer", () => {
  const cleanups: (() => void)[] = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
    vi.restoreAllMocks();
  });

  it("renders viewmodels in playing mode and in hub mode only when hubModal is none and on foot", () => {
    const { engine, scene, catalog, renderer } = createRig();
    cleanups.push(() => {
      renderer.dispose();
      catalog.dispose();
      scene.dispose();
      engine.dispose();
    });

    const vmRoot = scene.getTransformNodeByName("toxic-vm-root");
    expect(vmRoot).not.toBeNull();

    const sim = createTestSim({ mode: "hub", hubModal: "none" });
    renderer.sync(sim, 1 / 60);
    expect(vmRoot?.isEnabled()).toBe(true);

    // Opening Barracks terminal or Class Locker hides the weapon cleanly
    sim.hubModal = "barracks";
    renderer.sync(sim, 1 / 60);
    expect(vmRoot?.isEnabled()).toBe(false);

    sim.hubModal = "locker";
    renderer.sync(sim, 1 / 60);
    expect(vmRoot?.isEnabled()).toBe(false);

    // Back to free Outpost Hub roaming restores viewmodel
    sim.hubModal = "none";
    renderer.sync(sim, 1 / 60);
    expect(vmRoot?.isEnabled()).toBe(true);

    // Omitted hubModal also defaults to "none" for backwards compatibility
    delete sim.hubModal;
    renderer.sync(sim, 1 / 60);
    expect(vmRoot?.isEnabled()).toBe(true);

    // Entering Maverick hides FPS viewmodel
    sim.player.inVehicle = true;
    renderer.sync(sim, 1 / 60);
    expect(vmRoot?.isEnabled()).toBe(false);

    // Playing on foot shows viewmodel; victory/defeat hides it
    sim.mode = "playing";
    sim.player.inVehicle = false;
    renderer.sync(sim, 1 / 60);
    expect(vmRoot?.isEnabled()).toBe(true);

    sim.mode = "victory";
    renderer.sync(sim, 1 / 60);
    expect(vmRoot?.isEnabled()).toBe(false);

    sim.mode = "defeat";
    renderer.sync(sim, 1 / 60);
    expect(vmRoot?.isEnabled()).toBe(false);
  });

  it("drives 2nd-order spring look sway, 80% ADS damping, strafe roll, sprint cant, jump rise, and landing dip", () => {
    const { engine, scene, catalog, renderer } = createRig();
    cleanups.push(() => {
      renderer.dispose();
      catalog.dispose();
      scene.dispose();
      engine.dispose();
    });

    const gunPivot = scene.getTransformNodeByName("toxic-vm-gun-pivot");
    expect(gunPivot).not.toBeNull();

    const sim = createTestSim({ mode: "playing" });
    // Settle neutral baseline
    renderer.sync(sim, 1 / 60, createZeroMotion());
    const baseHipX = gunPivot?.position.x ?? 0;
    const baseHipY = gunPivot?.position.y ?? 0;
    const baseHipRotZ = gunPivot?.rotation.z ?? 0;

    // 1. Hipfire horizontal & vertical look inertia sway
    for (let i = 0; i < 6; i += 1) {
      renderer.sync(sim, 1 / 60, createZeroMotion({ lookDeltaYaw: 0.06, lookDeltaPitch: 0.04 }));
    }
    const hipSwayDeltaX = Math.abs((gunPivot?.position.x ?? 0) - baseHipX);
    const hipSwayDeltaY = Math.abs((gunPivot?.position.y ?? 0) - baseHipY);
    expect(hipSwayDeltaX).toBeGreaterThan(0.015);
    expect(hipSwayDeltaY).toBeGreaterThan(0.01);

    // Return smoothly toward rest once look stops
    for (let i = 0; i < 45; i += 1) {
      renderer.sync(sim, 1 / 60, createZeroMotion());
    }
    expect(Math.abs((gunPivot?.position.x ?? 0) - baseHipX)).toBeLessThan(0.004);

    // 2. ADS dampens look inertia sway by ~80%
    sim.worldRevision += 1;
    sim.player.adsBlend = 1;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    const baseAdsX = gunPivot?.position.x ?? 0;
    for (let i = 0; i < 6; i += 1) {
      renderer.sync(sim, 1 / 60, createZeroMotion({ lookDeltaYaw: 0.06, lookDeltaPitch: 0.04 }));
    }
    const adsSwayDeltaX = Math.abs((gunPivot?.position.x ?? 0) - baseAdsX);
    expect(adsSwayDeltaX).toBeGreaterThan(0.001);
    expect(adsSwayDeltaX).toBeLessThan(hipSwayDeltaX * 0.3);

    // 3. Strafe roll banking left vs right
    sim.worldRevision += 1;
    sim.player.adsBlend = 0;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    for (let i = 0; i < 12; i += 1) {
      renderer.sync(sim, 1 / 60, createZeroMotion({ strafeVel: 8 }));
    }
    const rightStrafeRotZ = gunPivot?.rotation.z ?? 0;
    expect(rightStrafeRotZ).toBeLessThan(baseHipRotZ - 0.02);

    for (let i = 0; i < 24; i += 1) {
      renderer.sync(sim, 1 / 60, createZeroMotion({ strafeVel: -8 }));
    }
    const leftStrafeRotZ = gunPivot?.rotation.z ?? 0;
    expect(leftStrafeRotZ).toBeGreaterThan(baseHipRotZ + 0.02);

    // 4. Sprint diagonal cant
    sim.worldRevision += 1;
    sim.player.sprinting = true;
    renderer.sync(sim, 1 / 60, createZeroMotion({ forwardVel: 10 }));
    for (let i = 0; i < 20; i += 1) {
      renderer.sync(sim, 1 / 60, createZeroMotion({ forwardVel: 10 }));
    }
    expect(gunPivot?.rotation.z ?? 0).toBeGreaterThan(baseHipRotZ + 0.15);
    expect(gunPivot?.position.x ?? 0).toBeLessThan(baseHipX - 0.025);

    // 5. Jump ascent lifts weapon & landing impulse dips weight then settles
    sim.worldRevision += 1;
    sim.player.sprinting = false;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    const neutralY = gunPivot?.position.y ?? 0;

    for (let i = 0; i < 12; i += 1) {
      renderer.sync(sim, 1 / 60, createZeroMotion({ verticalVel: 6.5 }));
    }
    expect(gunPivot?.position.y ?? 0).toBeGreaterThan(neutralY + 0.01);

    // Reset to rest then trigger heavy landing impulse
    sim.worldRevision += 1;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    renderer.sync(sim, 1 / 60, createZeroMotion({ landedImpulse: 1.0 }));
    let minDipY = gunPivot?.position.y ?? 0;
    for (let i = 0; i < 12; i += 1) {
      renderer.sync(sim, 1 / 60, createZeroMotion());
      minDipY = Math.min(minDipY, gunPivot?.position.y ?? 0);
    }
    expect(minDipY).toBeLessThan(neutralY - 0.01);

    for (let i = 0; i < 50; i += 1) {
      renderer.sync(sim, 1 / 60, createZeroMotion());
    }
    expect(Math.abs((gunPivot?.position.y ?? 0) - neutralY)).toBeLessThan(0.004);
  });

  it("applies progressive spring recoil kick, muzzle climb, rattle, and non-finite dt safety", () => {
    const { engine, scene, catalog, renderer } = createRig();
    cleanups.push(() => {
      renderer.dispose();
      catalog.dispose();
      scene.dispose();
      engine.dispose();
    });

    const gunPivot = scene.getTransformNodeByName("toxic-vm-gun-pivot");
    const sim = createTestSim();
    renderer.sync(sim, 1 / 60);
    const restZ = gunPivot?.position.z ?? 0;
    const restRotX = gunPivot?.rotation.x ?? 0;

    // Trigger shot spike
    sim.player.recoilKick = 0.85;
    sim.player.fireCooldownSec = 0.09;
    renderer.sync(sim, 1 / 60);
    expect(gunPivot?.position.z ?? 0).toBeLessThan(restZ - 0.04);
    expect(gunPivot?.rotation.x ?? 0).toBeLessThan(restRotX - 0.08);

    // Non-finite dt / huge dt does not produce NaN transforms
    renderer.sync(sim, Number.NaN, {
      lookDeltaYaw: Number.NaN,
      lookDeltaPitch: Number.POSITIVE_INFINITY,
      strafeVel: Number.NaN,
      forwardVel: Number.NaN,
      verticalVel: Number.NaN,
      landedImpulse: Number.NaN,
    });
    expect(Number.isFinite(gunPivot?.position.x ?? Number.NaN)).toBe(true);
    expect(Number.isFinite(gunPivot?.position.y ?? Number.NaN)).toBe(true);
    expect(Number.isFinite(gunPivot?.position.z ?? Number.NaN)).toBe(true);
    expect(Number.isFinite(gunPivot?.rotation.x ?? Number.NaN)).toBe(true);

    // Muzzle flash toggles for flamethrower (tight nozzle pilot, zero cones!) & shotgun
    sim.player.activeWeapon = "flamethrower";
    sim.player.fireCooldownSec = 0.08;
    sim.player.recoilKick = 0.25;
    sim.visualTimeSec = 1.2;
    renderer.sync(sim, 1 / 60);
    expect(scene.getTransformNodeByName("vm-muzzle-node")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("vm-flame-cone")).toBeNull();
    expect(scene.getMeshByName("vm-flame-inner-cone")).toBeNull();
    expect(scene.getMeshByName("vm-flame-nozzle-flare")?.isEnabled()).toBe(true);

    sim.player.activeWeapon = "holo-shotgun";
    sim.player.recoilKick = 0.9;
    sim.player.fireCooldownSec = 0.6;
    renderer.sync(sim, 1 / 60);
    expect(scene.getMeshByName("vm-flame-nozzle-flare")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("vm-muzzle-star")?.isEnabled()).toBe(true);
  });

  it("animates spline-eased AR, Shotgun, Flamethrower reloads, post-shot pump, and Wonderboy melee with loaded sub-parts", async () => {
    const { engine, scene, catalog, renderer } = createRig({ withMockModels: true });
    cleanups.push(() => {
      renderer.dispose();
      catalog.dispose();
      scene.dispose();
      engine.dispose();
    });

    await catalog.loadProgressive();
    renderer.rebuildFromModels();
    // Second rebuild is an idempotent no-op
    renderer.rebuildFromModels();

    const sim = createTestSim();
    const gunPivot = scene.getTransformNodeByName("toxic-vm-gun-pivot");

    // 1. AR reload across entry, mag drop/swap, seat thump, bolt rack, recovery + ADS un-blend
    sim.player.activeWeapon = "assault-rifle";
    sim.player.adsBlend = 1;
    renderer.sync(sim, 1 / 60);
    sim.player.reloadDurationSec = 1.6;
    const arSteps = [0.08, 0.25, 0.4, 0.62, 0.78, 0.94];
    for (const frac of arSteps) {
      sim.player.reloadingSec = sim.player.reloadDurationSec * (1 - frac);
      renderer.sync(sim, 1 / 60);
      expect(Number.isFinite(gunPivot?.position.y ?? Number.NaN)).toBe(true);
    }

    // Verify AR magazine hid during swap window (frac = 0.38) and re-enabled on insert
    sim.player.reloadingSec = sim.player.reloadDurationSec * (1 - 0.38);
    renderer.sync(sim, 1 / 60);
    const arMagMesh = scene.meshes.find((m) => m.name.endsWith("_ARMagazine"));
    expect(arMagMesh?.isEnabled()).toBe(false);

    sim.player.reloadingSec = sim.player.reloadDurationSec * (1 - 0.62);
    renderer.sync(sim, 1 / 60);
    expect(arMagMesh?.isEnabled()).toBe(true);

    // 2. Shotgun phase-driven reload ("enter", "shell" visible & hidden, "pump") + fallback ("none")
    sim.player.activeWeapon = "holo-shotgun";
    sim.player.reloadDurationSec = 1.8;
    sim.player.reloadingSec = 1.2;

    sim.player.shotgunReloadPhase = "enter";
    sim.player.shotgunPhaseDurationSec = 0.3;
    sim.player.shotgunPhaseElapsedSec = 0.15;
    renderer.sync(sim, 1 / 60);

    sim.player.shotgunReloadPhase = "shell";
    sim.player.shotgunPhaseDurationSec = 0.4;
    sim.player.shotgunPhaseElapsedSec = 0.2;
    renderer.sync(sim, 1 / 60);
    const reloadShellMesh = scene.meshes.find((m) => m.name.endsWith("_ShotgunReloadShell"));
    expect(reloadShellMesh?.isEnabled()).toBe(true);

    sim.player.shotgunPhaseElapsedSec = 0.38;
    renderer.sync(sim, 1 / 60);
    expect(reloadShellMesh?.isEnabled()).toBe(false);

    sim.player.shotgunReloadPhase = "pump";
    sim.player.shotgunPhaseDurationSec = 0.42;
    sim.player.shotgunPhaseElapsedSec = 0.22;
    renderer.sync(sim, 1 / 60);

    // Fallback when shotgunReloadPhase is "none"
    sim.player.shotgunReloadPhase = "none";
    for (const frac of [0.1, 0.45, 0.85]) {
      sim.player.reloadingSec = sim.player.reloadDurationSec * (1 - frac);
      renderer.sync(sim, 1 / 60);
    }

    // Shotgun post-shot pump choreography
    sim.player.reloadingSec = 0;
    sim.player.weaponCycleRatio = 0.42;
    renderer.sync(sim, 1 / 60);
    sim.player.weaponCycleRatio = 0.7;
    renderer.sync(sim, 1 / 60);

    // Clear dirty subparts cleanly
    sim.player.weaponCycleRatio = 0;
    renderer.sync(sim, 1 / 60);

    // 3. Flamethrower reload across tank unlatch, drop, swap, and lock thump
    sim.player.activeWeapon = "flamethrower";
    sim.player.reloadDurationSec = 2.0;
    for (const frac of [0.1, 0.22, 0.46, 0.78, 0.94]) {
      sim.player.reloadingSec = sim.player.reloadDurationSec * (1 - frac);
      renderer.sync(sim, 1 / 60);
    }

    // 4. Wonderboy bat melee swing switches pivots and resets dirty reload subparts
    sim.player.meleeSwingSec = 0.2;
    renderer.sync(sim, 1 / 60);
    expect(scene.getTransformNodeByName("toxic-vm-bat-pivot")?.isEnabled()).toBe(true);
    expect(gunPivot?.isEnabled()).toBe(false);

    sim.player.meleeSwingSec = 0;
    sim.player.reloadingSec = 0;
    renderer.sync(sim, 1 / 60);
    expect(scene.getTransformNodeByName("toxic-vm-bat-pivot")?.isEnabled()).toBe(false);
    expect(gunPivot?.isEnabled()).toBe(true);
  });

  it("spawns ballistic AR brass casings, 12ga shotgun hulls, and dropped mags/canisters that bounce on 3D terrain and respect ring buffers", async () => {
    const { engine, scene, camera, catalog, renderer } = createRig({ withMockModels: true });
    cleanups.push(() => {
      renderer.dispose();
      catalog.dispose();
      scene.dispose();
      engine.dispose();
    });

    const ballisticsRoot = scene.getTransformNodeByName("toxic-vm-ballistics-root");
    expect(ballisticsRoot).not.toBeNull();
    expect(ballisticsRoot?.parent).toBeNull();
    await catalog.loadProgressive();
    renderer.rebuildFromModels();

    // Position camera above elevated Outpost Hub Terrace (terrain y = +2.40m at (0, -70))
    const terraceY = sampleTerrainHeight(0, -70);
    expect(terraceY).toBeCloseTo(2.4, 2);
    camera.position.set(0, terraceY + 1.65, -70);
    camera.rotation.set(0, 0, 0);

    const sim = createTestSim({ mode: "hub", hubModal: "none" });
    renderer.sync(sim, 1 / 60);

    // Spawn AR shell, shotgun hull, AR dropped mag, and flamethrower canister
    renderer.spawnShellCasing("assault-rifle");
    ejectShotgunHull(renderer, sim);
    renderer.spawnShellCasing("flamethrower"); // no-op
    renderer.spawnDroppedMag("assault-rifle");
    renderer.spawnDroppedMag("flamethrower");
    renderer.spawnDroppedMag("holo-shotgun"); // no-op

    const activeAr = getEnabledMeshesByPrefix(scene, "vm-shell-ar-");
    const activeSg = getEnabledMeshesByPrefix(scene, "vm-shell-sg-");
    const activeMags = getEnabledMeshesByPrefix(scene, "vm-dropped-mesh-");

    expect(activeAr).toHaveLength(1);
    expect(activeSg).toHaveLength(1);
    // The rifle's own magazine and both of the flamethrower's own tanks
    expect(activeMags).toHaveLength(3);
    expect(activeAr[0]?.renderingGroupId).toBe(0);
    expect(activeSg[0]?.renderingGroupId).toBe(0);
    expect(activeMags[0]?.renderingGroupId).toBe(0);

    const shellMesh = activeAr[0];
    expect(shellMesh).toBeDefined();
    if (!shellMesh) {
      throw new Error("Expected active AR shell mesh");
    }

    const startX = shellMesh.position.x;
    const startRotX = shellMesh.rotation.x;

    // Step ballistic flight until terrain contact and bounce
    let minHeightAboveFloor = Number.POSITIVE_INFINITY;
    let maxHeightAfterFirstTouch = -Number.POSITIVE_INFINITY;
    let touchedFloor = false;

    for (let i = 0; i < 120; i += 1) {
      renderer.sync(sim, 1 / 60);
      const groundY = sampleTerrainHeight(shellMesh.position.x, shellMesh.position.z);
      const clearance = shellMesh.position.y - groundY;
      // Never penetrates below terrain surface
      expect(clearance).toBeGreaterThanOrEqual(0);
      if (clearance < 0.025) {
        touchedFloor = true;
      } else if (touchedFloor) {
        maxHeightAfterFirstTouch = Math.max(maxHeightAfterFirstTouch, clearance);
      }
      minHeightAboveFloor = Math.min(minHeightAboveFloor, clearance);
    }

    expect(shellMesh.position.x).toBeGreaterThan(startX + 0.4); // Ejected to camera right
    expect(shellMesh.rotation.x).not.toBe(startRotX); // Spun in flight
    expect(touchedFloor).toBe(true);
    expect(minHeightAboveFloor).toBeLessThan(0.02);
    expect(maxHeightAfterFirstTouch).toBeGreaterThan(0.03); // Visibly bounced off 3D terrain!

    // Step another ~3.2s so settled shells/mags finish their ~2.2s rest timer and recycle
    for (let i = 0; i < 200; i += 1) {
      renderer.sync(sim, 1 / 60);
    }
    expect(getEnabledMeshesByPrefix(scene, "vm-shell-ar-")).toHaveLength(0);
    expect(getEnabledMeshesByPrefix(scene, "vm-shell-sg-")).toHaveLength(0);
    expect(getEnabledMeshesByPrefix(scene, "vm-dropped-mesh-")).toHaveLength(0);

    // Also test terrain bounce at sunken marsh elevation (y < 0)
    const marshY = sampleTerrainHeight(-12, -20);
    expect(marshY).toBeLessThan(0);
    camera.position.set(-12, marshY + 1.65, -20);
    renderer.spawnShellCasing("assault-rifle");
    const marshShell = getEnabledMeshesByPrefix(scene, "vm-shell-ar-")[0];
    expect(marshShell).toBeDefined();
    for (let i = 0; i < 90; i += 1) {
      renderer.sync(sim, 1 / 60);
    }
    if (marshShell) {
      const floorAtMarsh = sampleTerrainHeight(marshShell.position.x, marshShell.position.z);
      expect(marshShell.position.y).toBeGreaterThanOrEqual(floorAtMarsh);
      expect(marshShell.position.y).toBeLessThan(0.2);
    }

    // Ring-buffer capping: 40 AR shells -> max 24, 20 SG shells -> max 12, 2 of each dropped part
    sim.worldRevision += 1;
    renderer.sync(sim, 1 / 60);
    expect(getEnabledMeshesByPrefix(scene, "vm-shell-ar-")).toHaveLength(0);

    for (let i = 0; i < 40; i += 1) {
      renderer.spawnShellCasing("assault-rifle");
    }
    for (let i = 0; i < 20; i += 1) {
      ejectShotgunHull(renderer, sim);
    }
    for (let i = 0; i < 12; i += 1) {
      renderer.spawnDroppedMag(i % 2 === 0 ? "assault-rifle" : "flamethrower");
    }

    expect(getEnabledMeshesByPrefix(scene, "vm-shell-ar-")).toHaveLength(24);
    expect(getEnabledMeshesByPrefix(scene, "vm-shell-sg-")).toHaveLength(12);
    expect(getEnabledMeshesByPrefix(scene, "vm-dropped-mesh-")).toHaveLength(6);

    // worldRevision bump clears all active shells & dropped mags deterministically
    sim.worldRevision += 1;
    renderer.sync(sim, 1 / 60);
    expect(getEnabledMeshesByPrefix(scene, "vm-shell-ar-")).toHaveLength(0);
    expect(getEnabledMeshesByPrefix(scene, "vm-shell-sg-")).toHaveLength(0);
    expect(getEnabledMeshesByPrefix(scene, "vm-dropped-mesh-")).toHaveLength(0);

    // Deterministic PRNG replay check across worldRevision resets
    renderer.spawnShellCasing("assault-rifle");
    renderer.sync(sim, 1 / 60);
    const firstPos = getEnabledMeshesByPrefix(scene, "vm-shell-ar-")[0]?.position.clone();

    sim.worldRevision += 1;
    renderer.sync(sim, 1 / 60);
    renderer.spawnShellCasing("assault-rifle");
    renderer.sync(sim, 1 / 60);
    const secondPos = getEnabledMeshesByPrefix(scene, "vm-shell-ar-")[0]?.position.clone();

    expect(firstPos).toBeDefined();
    expect(secondPos).toBeDefined();
    expect(secondPos?.x).toBeCloseTo(firstPos?.x ?? 999, 6);
    expect(secondPos?.y).toBeCloseTo(firstPos?.y ?? 999, 6);
    expect(secondPos?.z).toBeCloseTo(firstPos?.z ?? 999, 6);
  });

  it("disposes every mesh, material, texture, and transform node cleanly with zero leaks", async () => {
    const { engine, scene, catalog, renderer, baselineCounts } = createRig({
      withMockModels: true,
    });
    cleanups.push(() => {
      catalog.dispose();
      scene.dispose();
      engine.dispose();
    });

    await catalog.loadProgressive();
    renderer.rebuildFromModels();

    const sim = createTestSim();
    renderer.sync(sim, 1 / 60, createZeroMotion({ lookDeltaYaw: 0.05 }));
    renderer.spawnShellCasing("assault-rifle");
    renderer.spawnShellCasing("holo-shotgun");
    renderer.spawnDroppedMag("assault-rifle");
    renderer.spawnDroppedMag("flamethrower");
    renderer.sync(sim, 1 / 60);

    // Dispose renderer and assert exact return to baseline scene resource counts
    renderer.dispose();
    // Idempotent second dispose & safe post-dispose calls
    renderer.dispose();
    renderer.rebuildFromModels();
    renderer.spawnShellCasing("assault-rifle");
    renderer.spawnDroppedMag("assault-rifle");
    renderer.sync(sim, 1 / 60);

    expect(scene.meshes.length).toBe(baselineCounts.meshes);
    expect(scene.materials.length).toBe(baselineCounts.materials);
    expect(scene.textures.length).toBe(baselineCounts.textures);
    expect(scene.transformNodes.length).toBe(baselineCounts.nodes);
  });

  it("builds procedural additive flash & flame jet Canvas 2D textures when a 2D canvas context is available and disposes them cleanly", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("tex-cam", new Vector3(0, 4, -70), scene);
    const catalog = new ToxicModelCatalog(scene, { autoLoad: false });

    const fakeGradient = { addColorStop: vi.fn() };
    const createFake2dCtx = (width: number, height: number) => ({
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      fillText: vi.fn(),
      createRadialGradient: vi.fn(() => fakeGradient),
      createLinearGradient: vi.fn(() => fakeGradient),
      beginPath: vi.fn(),
      arc: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      save: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      restore: vi.fn(),
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      lineCap: "butt",
      getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(width * height * 4) })),
      putImageData: vi.fn(),
    });

    const createFakeCanvas = () => {
      const canvas = {
        width: 128,
        height: 128,
        getContext: vi.fn(() => createFake2dCtx(canvas.width || 128, canvas.height || 128)),
      };
      return canvas;
    };

    const fakeCanvasEl = createFakeCanvas();
    vi.spyOn(engine, "getRenderingCanvas").mockReturnValue(
      fakeCanvasEl as unknown as HTMLCanvasElement,
    );
    const prevDocument = globalThis.document;
    vi.stubGlobal("document", {
      createElement: vi.fn(() => createFakeCanvas()),
    });

    cleanups.push(() => {
      vi.stubGlobal("document", prevDocument);
      catalog.dispose();
      scene.dispose();
      engine.dispose();
    });

    const baseTextures = scene.textures.length;
    const baseMaterials = scene.materials.length;
    const baseMeshes = scene.meshes.length;
    const baseNodes = scene.transformNodes.length;

    const renderer = new ToxicViewmodelRenderer(scene, camera, catalog);
    expect(scene.textures.length).toBe(baseTextures + 17);
    const starMat = scene.getMaterialByName("vm-muzzle-mat") as StandardMaterial | null;
    expect(starMat?.emissiveTexture?.name).toBe("vm-tex-soft-muzzle-glow");

    const weapons: readonly WeaponId[] = ["assault-rifle", "holo-shotgun", "flamethrower"];
    const sim = createTestSim();
    for (const weapon of weapons) {
      sim.player.activeWeapon = weapon;
      sim.player.recoilKick = 0.85;
      sim.player.fireCooldownSec = 0.09;
      renderer.sync(sim, 1 / 60);
    }

    renderer.dispose();
    expect(scene.textures.length).toBe(baseTextures);
    expect(scene.materials.length).toBe(baseMaterials);
    expect(scene.meshes.length).toBe(baseMeshes);
    expect(scene.transformNodes.length).toBe(baseNodes);
  });

  it("keeps all viewmodel meshes in renderingGroupId 1 (non-pickable) and skips idle scaling/ballistic churn", async () => {
    const { engine, scene, catalog, renderer } = createRig({ withMockModels: true });
    cleanups.push(() => {
      renderer.dispose();
      catalog.dispose();
      scene.dispose();
      engine.dispose();
    });

    await catalog.loadProgressive();
    renderer.rebuildFromModels();

    const vmRoot = scene.getTransformNodeByName("toxic-vm-root");
    expect(vmRoot).not.toBeNull();
    const vmMeshes = vmRoot?.getChildMeshes(false) ?? [];
    expect(vmMeshes.length).toBeGreaterThan(0);
    for (const mesh of vmMeshes) {
      expect(mesh.renderingGroupId).toBe(1);
      expect(mesh.isPickable).toBe(false);
    }

    const sim = createTestSim({ mode: "playing" });
    const gunPivot = scene.getTransformNodeByName("toxic-vm-gun-pivot");
    expect(gunPivot).not.toBeNull();

    // First sync sets initial weapon scale; steady-state syncs with same weapon skip gunRigPivot.scaling.set
    renderer.sync(sim, 1 / 60);
    if (gunPivot) {
      const scaleSpy = vi.spyOn(gunPivot.scaling, "set");
      renderer.sync(sim, 1 / 60);
      renderer.sync(sim, 1 / 60);
      expect(scaleSpy).not.toHaveBeenCalled();

      // Switching weapon updates scaling once
      sim.player.activeWeapon = "holo-shotgun";
      renderer.sync(sim, 1 / 60);
      expect(scaleSpy).toHaveBeenCalledTimes(1);
      scaleSpy.mockRestore();
    }

    // Shader warmup enables flash/nozzle/flame-stream ThinInstance batches/offhand/ballistic pools & preserves them during sync, then cleans up on false
    renderer.setShaderWarmupActive(true);
    const puffWarmupProto = scene.getMeshByName("vm-flame-puff-proto") as Mesh | null;
    const sparkWarmupProto = scene.getMeshByName("vm-flame-spark-proto") as Mesh | null;
    const smokeWarmupProto = scene.getMeshByName("vm-flame-smoke-proto") as Mesh | null;
    expect(scene.getTransformNodeByName("vm-muzzle-node")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("vm-flame-nozzle-flare")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("vm-flame-puff-0")).toBeNull();
    expect(scene.getMeshByName("vm-flame-spark-0")).toBeNull();
    expect(scene.getMeshByName("vm-flame-smoke-0")).toBeNull();
    expect(puffWarmupProto?.isEnabled()).toBe(true);
    expect(puffWarmupProto?.thinInstanceCount).toBe(1);
    expect(sparkWarmupProto?.isEnabled()).toBe(true);
    expect(sparkWarmupProto?.thinInstanceCount).toBe(1);
    expect(smokeWarmupProto?.isEnabled()).toBe(true);
    expect(smokeWarmupProto?.thinInstanceCount).toBe(1);
    expect(scene.getTransformNodeByName("toxic-vm-offhand-throw-root")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("vm-skill-cast-flare")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("vm-skill-cast-core")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("vm-bat-slash-arc")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("vm-shell-ar-0")?.isEnabled()).toBe(true);
    renderer.sync(sim, 1 / 60);
    expect(scene.getTransformNodeByName("vm-muzzle-node")?.isEnabled()).toBe(true);

    renderer.setShaderWarmupActive(false);
    expect(scene.getTransformNodeByName("vm-muzzle-node")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("vm-flame-nozzle-flare")?.isEnabled()).toBe(false);
    expect(puffWarmupProto?.isEnabled()).toBe(false);
    expect(puffWarmupProto?.thinInstanceCount).toBe(0);
    expect(sparkWarmupProto?.isEnabled()).toBe(false);
    expect(sparkWarmupProto?.thinInstanceCount).toBe(0);
    expect(smokeWarmupProto?.isEnabled()).toBe(false);
    expect(smokeWarmupProto?.thinInstanceCount).toBe(0);
    expect(scene.getTransformNodeByName("toxic-vm-offhand-throw-root")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("vm-skill-cast-flare")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("vm-skill-cast-core")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("vm-bat-slash-arc")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("vm-shell-ar-0")?.isEnabled()).toBe(false);
  });

  it("animates smooth 2-phase weapon swaps: holds weaponSwapFrom during holster drop (<0.44), dips deep at trough, and draws target weapon (>=0.44)", () => {
    const { engine, scene, catalog, renderer } = createRig();
    cleanups.push(() => {
      renderer.dispose();
      catalog.dispose();
      scene.dispose();
      engine.dispose();
    });

    const gunPivot = scene.getTransformNodeByName("toxic-vm-gun-pivot");
    const arRoot = scene.getTransformNodeByName("vm-slot-assault-rifle");
    const sgRoot = scene.getTransformNodeByName("vm-slot-holo-shotgun");
    expect(gunPivot).not.toBeNull();
    expect(arRoot).not.toBeNull();
    expect(sgRoot).not.toBeNull();

    const sim = createTestSim({ mode: "playing" });
    renderer.sync(sim, 1 / 60, createZeroMotion());
    const restY = gunPivot?.position.y ?? 0;
    expect(arRoot?.isEnabled()).toBe(true);
    expect(sgRoot?.isEnabled()).toBe(false);

    // Initiate swap from Assault Rifle -> Holo Shotgun (0.46s)
    sim.player.weaponSwapFrom = "assault-rifle";
    sim.player.activeWeapon = "holo-shotgun";
    sim.player.weaponSwapDurationSec = 0.46;

    // Phase 1 Holster Drop (progress = 0.25): outgoing AR stays visible and drops downward
    sim.player.weaponSwapTimerSec = 0.46 * (1 - 0.25);
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(arRoot?.isEnabled()).toBe(true);
    expect(sgRoot?.isEnabled()).toBe(false);
    expect(gunPivot?.position.y ?? 0).toBeLessThan(restY - 0.08);

    // Approaching nadir (progress = 0.42): outgoing AR is deeply tucked off bottom edge
    sim.player.weaponSwapTimerSec = 0.46 * (1 - 0.42);
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(arRoot?.isEnabled()).toBe(true);
    expect(sgRoot?.isEnabled()).toBe(false);
    const troughY = gunPivot?.position.y ?? 0;
    expect(troughY).toBeLessThan(restY - 0.28);

    // Phase 2 Draw Rise right after cutover (progress = 0.46): target Shotgun swaps in while offscreen
    sim.player.weaponSwapTimerSec = 0.46 * (1 - 0.46);
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(arRoot?.isEnabled()).toBe(false);
    expect(sgRoot?.isEnabled()).toBe(true);
    expect(gunPivot?.position.y ?? 0).toBeLessThan(restY - 0.25);

    // Mid-draw rise (progress = 0.78): climbs smoothly back toward hip pose
    sim.player.weaponSwapTimerSec = 0.46 * (1 - 0.78);
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(sgRoot?.isEnabled()).toBe(true);
    expect(gunPivot?.position.y ?? 0).toBeGreaterThan(troughY + 0.2);

    // Complete swap (timer = 0): cleanly settled on target weapon hip pose
    sim.player.weaponSwapTimerSec = 0;
    sim.player.weaponSwapDurationSec = 0;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(sgRoot?.isEnabled()).toBe(true);
    expect(Math.abs((gunPivot?.position.y ?? 0) - -0.23)).toBeLessThan(0.02);
  });

  it("smoothly dips firearm, swaps offhand frag-grenade model, hides held grenade on release, and keeps throw arc strictly in lower-left quadrant", async () => {
    const { engine, scene, catalog, renderer } = createRig({ withMockModels: true });
    cleanups.push(() => {
      renderer.dispose();
      catalog.dispose();
      scene.dispose();
      engine.dispose();
    });

    await catalog.loadProgressive();
    renderer.rebuildFromModels();

    const gunPivot = scene.getTransformNodeByName("toxic-vm-gun-pivot");
    const offhandRoot = scene.getTransformNodeByName("toxic-vm-offhand-throw-root");
    const offhandAnchor = scene.getTransformNodeByName("toxic-vm-offhand-hand-anchor");
    const offhandGrenade = scene.getTransformNodeByName("toxic-vm-offhand-grenade-root");
    const handLeftMesh = scene.meshes.find((m) => m.name === "vm-tactical-hands_HandLeft");
    const offhandHandLeftMesh = scene.meshes.find((m) => m.name === "vm-offhand-hands_HandLeft");
    expect(offhandRoot?.isEnabled()).toBe(false);
    expect(offhandAnchor).not.toBeNull();
    expect(offhandGrenade?.isEnabled()).toBe(false);
    // Real tactical-hands.glb HandLeft replaced all 7 primitive offhand fallback meshes & 5 fallback materials
    expect(offhandHandLeftMesh).toBeDefined();
    expect(offhandHandLeftMesh?.position.x).toBe(0);
    expect(offhandHandLeftMesh?.position.y).toBe(0);
    expect(offhandHandLeftMesh?.position.z).toBe(0);
    expect(offhandHandLeftMesh?.rotationQuaternion).toBeNull();
    expect(
      scene.meshes.find(
        (m) => m.name.startsWith("vm-offhand-hands_") && m.name.endsWith("HandRight"),
      ),
    ).toBeUndefined();
    for (const fbName of [
      "vm-offhand-forearm",
      "vm-offhand-cuff",
      "vm-offhand-wrist",
      "vm-offhand-glove",
      "vm-offhand-knuckles",
      "vm-offhand-fingers",
      "vm-offhand-thumb",
    ]) {
      expect(scene.getMeshByName(fbName)).toBeNull();
    }
    for (const fbMatName of [
      "vm-offhand-sleeve-mat",
      "vm-offhand-cuff-mat",
      "vm-offhand-skin-mat",
      "vm-offhand-glove-mat",
      "vm-offhand-knuckle-mat",
    ]) {
      expect(scene.getMaterialByName(fbMatName)).toBeNull();
    }
    // Even during shader warmup, no ghost HandRight exists under offhandThrowRoot
    renderer.setShaderWarmupActive(true);
    expect(scene.meshes.some((m) => m.name === "vm-offhand-hands_HandRight")).toBe(false);
    renderer.setShaderWarmupActive(false);

    // Real frag-grenade model replaced the procedural fallback meshes
    expect(scene.getMeshByName("vm-offhand-grenade-body")).toBeNull();
    expect(scene.meshes.some((m) => m.name.startsWith("vm-offhand-frag_"))).toBe(true);

    const sim = createTestSim({ mode: "playing" });
    renderer.sync(sim, 1 / 60, createZeroMotion());
    const restX = gunPivot?.position.x ?? 0;
    const restY = gunPivot?.position.y ?? 0;
    const restRotZ = gunPivot?.rotation.z ?? 0;

    // Wind-up, up to the release: offhand + real frag-grenade briefly visible, gun HandLeft hidden
    sim.player.grenadeThrowTimerSec = 0.5 * (1 - 0.2);
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(offhandRoot?.isEnabled()).toBe(true);
    expect(offhandGrenade?.isEnabled()).toBe(true);
    expect(handLeftMesh?.isEnabled()).toBe(false);

    // From the release on the live projectile is in the air, so the held one must be gone
    sim.player.grenadeThrowTimerSec = GRENADE_THROW_ANIM_SEC - GRENADE_RELEASE_SEC;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(offhandRoot?.isEnabled()).toBe(true);
    expect(offhandGrenade?.isEnabled()).toBe(false);

    // Mid-throw follow-through (throwT = 0.28): gun dips down-right, offhand stays open-handed
    sim.player.grenadeThrowTimerSec = 0.5 * (1 - 0.28);
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(gunPivot?.position.y ?? 0).toBeLessThan(restY - 0.12);
    expect(gunPivot?.position.x ?? 0).toBeGreaterThan(restX + 0.04);
    expect(gunPivot?.rotation.z ?? 0).toBeLessThan(restRotZ - 0.16);
    expect(offhandRoot?.isEnabled()).toBe(true);
    expect(offhandGrenade?.isEnabled()).toBe(false);
    expect(handLeftMesh?.isEnabled()).toBe(false);

    // Sweep the full throw arc and verify offhand stays strictly in lower-left quadrant (never crossing crosshair)
    for (let step = 0; step < 50; step += 1) {
      const throwT = step * 0.02;
      sim.player.grenadeThrowTimerSec = Math.max(0.001, 0.5 * (1 - throwT));
      renderer.sync(sim, 1 / 60, createZeroMotion());
      expect(offhandRoot?.position.x ?? 0).toBeLessThanOrEqual(-0.21);
      expect(offhandRoot?.position.x ?? 0).toBeGreaterThanOrEqual(-0.43);
      expect(offhandRoot?.position.y ?? 0).toBeLessThanOrEqual(-0.14);
      expect(offhandGrenade?.isEnabled()).toBe(
        throwT < GRENADE_RELEASE_SEC / GRENADE_THROW_ANIM_SEC,
      );
    }

    // Idle (timer = 0): offhand hides cleanly and gun HandLeft restores
    sim.player.grenadeThrowTimerSec = 0;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(offhandRoot?.isEnabled()).toBe(false);
    expect(offhandGrenade?.isEnabled()).toBe(false);
    expect(handLeftMesh?.isEnabled()).toBe(true);
    expect(Math.abs((gunPivot?.position.y ?? 0) - restY)).toBeLessThan(0.015);
  });

  it("batches world-space billowing flamethrower puffs, sparks, and smoke into 3 volumetric ThinInstance protos with zero cone geometry, terrain skimming, clean expiry, and zero leaks", () => {
    const { engine, scene, camera, catalog, renderer, baselineCounts } = createRig();
    cleanups.push(() => {
      renderer.dispose();
      catalog.dispose();
      scene.dispose();
      engine.dispose();
    });

    // Zero geometric cone meshes exist anywhere in the scene
    expect(scene.getMeshByName("vm-flame-cone")).toBeNull();
    expect(scene.getMeshByName("vm-flame-inner-cone")).toBeNull();

    // Zero individual per-particle flame meshes exist (84 meshes collapsed into 3 ThinInstance batches)
    expect(scene.getMeshByName("vm-flame-puff-0")).toBeNull();
    expect(scene.getMeshByName("vm-flame-spark-0")).toBeNull();
    expect(scene.getMeshByName("vm-flame-smoke-0")).toBeNull();
    expect(scene.meshes.filter((m) => m.name.startsWith("vm-flame-puff-"))).toHaveLength(1);
    expect(scene.meshes.filter((m) => m.name.startsWith("vm-flame-spark-"))).toHaveLength(1);
    expect(scene.meshes.filter((m) => m.name.startsWith("vm-flame-smoke-"))).toHaveLength(1);

    const flameRoot = scene.getTransformNodeByName("toxic-vm-flame-stream-root");
    expect(flameRoot).not.toBeNull();
    expect(flameRoot?.parent).toBeNull();

    const puffProto = scene.getMeshByName("vm-flame-puff-proto") as Mesh | null;
    const sparkProto = scene.getMeshByName("vm-flame-spark-proto") as Mesh | null;
    const smokeProto = scene.getMeshByName("vm-flame-smoke-proto") as Mesh | null;
    expect(puffProto).not.toBeNull();
    expect(sparkProto).not.toBeNull();
    expect(smokeProto).not.toBeNull();

    for (const proto of [puffProto, sparkProto, smokeProto]) {
      expect(proto?.parent).toBe(flameRoot);
      expect(proto?.billboardMode).toBe(AbstractMesh.BILLBOARDMODE_NONE);
      expect(proto?.renderingGroupId).toBe(0);
      expect(proto?.isPickable).toBe(false);
      expect(proto?.useVertexColors).toBe(true);
      // 3-crossed-quad volumetric geometry: 3 planes * 4 vertices = 12 vertices, 3 * 6 = 18 indices
      expect(proto?.getTotalVertices()).toBe(12);
      expect(proto?.getTotalIndices()).toBe(18);
      expect(proto?.thinInstanceCount).toBe(0);
      expect(proto?.isEnabled()).toBe(false);
      const mat = proto?.material as StandardMaterial | null;
      expect(mat?.disableLighting).toBe(true);
      expect(mat?.maxSimultaneousLights).toBe(0);
      expect(mat?.isFrozen).toBe(true);
    }

    const groundY = sampleTerrainHeight(0, -70);
    camera.position.set(0, groundY + 1.65, -70);
    camera.rotation.set(0.32, 0, 0); // Aim slightly downward toward terrain so puffs skim mud!

    const sim = createTestSim({ mode: "playing" });
    sim.player.activeWeapon = "flamethrower";
    sim.player.fireCooldownSec = 0.08;
    sim.player.recoilKick = 0.25;

    // Fire for 24 frames (~0.4s) while sweeping yaw left->right to create a curving world-space fire ribbon
    for (let i = 0; i < 24; i += 1) {
      camera.rotation.y = (i - 12) * 0.03;
      sim.visualTimeSec += 1 / 60;
      renderer.sync(sim, 1 / 60, createZeroMotion());
    }

    const activePuffCount = puffProto?.thinInstanceCount ?? 0;
    const activeSparkCount = sparkProto?.thinInstanceCount ?? 0;
    const activeSmokeCount = smokeProto?.thinInstanceCount ?? 0;

    expect(puffProto?.isEnabled()).toBe(true);
    expect(sparkProto?.isEnabled()).toBe(true);
    expect(smokeProto?.isEnabled()).toBe(true);
    expect(activePuffCount).toBeGreaterThanOrEqual(12);
    expect(activePuffCount).toBeLessThanOrEqual(44);
    expect(activeSparkCount).toBeGreaterThanOrEqual(6);
    expect(activeSparkCount).toBeLessThanOrEqual(26);
    expect(activeSmokeCount).toBeGreaterThanOrEqual(3);
    expect(activeSmokeCount).toBeLessThanOrEqual(14);

    // Inspect active puff world matrices for terrain skimming, forward billowing expansion, and curving sweep
    const puffWorldMatrices = puffProto?.thinInstanceGetWorldMatrices() ?? [];
    expect(puffWorldMatrices.length).toBeGreaterThanOrEqual(activePuffCount);
    let maxPuffScale = 0;
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < activePuffCount; i += 1) {
      const mat = puffWorldMatrices[i];
      expect(mat).toBeDefined();
      if (!mat) continue;
      const m = mat.m;
      const px = m[12] ?? 0;
      const py = m[13] ?? 0;
      const pz = m[14] ?? 0;
      const scale = Math.hypot(m[0] ?? 0, m[1] ?? 0, m[2] ?? 0);
      maxPuffScale = Math.max(maxPuffScale, scale);
      minX = Math.min(minX, px);
      maxX = Math.max(maxX, px);
      minZ = Math.min(minZ, pz);
      maxZ = Math.max(maxZ, pz);
      const floor = sampleTerrainHeight(px, pz);
      expect(py).toBeGreaterThanOrEqual(floor + 0.2);
    }
    expect(maxPuffScale).toBeGreaterThan(0.5);
    expect(maxX - minX).toBeGreaterThan(0.2);
    expect(maxZ - minZ).toBeGreaterThan(1.0);

    // Per-instance RGBA color buffer encodes multiple temperature tiers across active puffs
    const puffColorData = puffProto?._userThinInstanceBuffersStorage.data["instanceColor"];
    expect(puffColorData).toBeDefined();
    const seenRgbTiers = new Set<string>();
    if (puffColorData) {
      for (let i = 0; i < activePuffCount; i += 1) {
        const ci = i * 4;
        const r = Math.round((puffColorData[ci] ?? 0) * 255);
        const g = Math.round((puffColorData[ci + 1] ?? 0) * 255);
        const b = Math.round((puffColorData[ci + 2] ?? 0) * 255);
        seenRgbTiers.add(`${String(r)},${String(g)},${String(b)}`);
      }
    }
    expect(seenRgbTiers.size).toBeGreaterThanOrEqual(2);

    // Stop firing and advance 1.1s -> all 3 ThinInstance batches cool and recycle cleanly to 0
    sim.player.fireCooldownSec = 0;
    sim.player.recoilKick = 0;
    for (let i = 0; i < 70; i += 1) {
      sim.visualTimeSec += 1 / 60;
      renderer.sync(sim, 1 / 60, createZeroMotion());
    }
    expect(puffProto?.thinInstanceCount).toBe(0);
    expect(puffProto?.isEnabled()).toBe(false);
    expect(sparkProto?.thinInstanceCount).toBe(0);
    expect(sparkProto?.isEnabled()).toBe(false);
    expect(smokeProto?.thinInstanceCount).toBe(0);
    expect(smokeProto?.isEnabled()).toBe(false);

    // Emit again and verify worldRevision bump clears all 3 ThinInstance batches immediately
    sim.player.fireCooldownSec = 0.08;
    sim.player.recoilKick = 0.25;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(puffProto?.thinInstanceCount ?? 0).toBeGreaterThan(0);

    sim.player.fireCooldownSec = 0;
    sim.player.recoilKick = 0;
    sim.worldRevision += 1;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(puffProto?.thinInstanceCount).toBe(0);
    expect(puffProto?.isEnabled()).toBe(false);
    expect(sparkProto?.thinInstanceCount).toBe(0);
    expect(sparkProto?.isEnabled()).toBe(false);
    expect(smokeProto?.thinInstanceCount).toBe(0);
    expect(smokeProto?.isEnabled()).toBe(false);

    // Dispose cleans up all 3 ThinInstance batches & materials with zero leaks
    renderer.dispose();
    expect(scene.getMeshByName("vm-flame-puff-proto")).toBeNull();
    expect(scene.getMeshByName("vm-flame-spark-proto")).toBeNull();
    expect(scene.getMeshByName("vm-flame-smoke-proto")).toBeNull();
    expect(scene.meshes.length).toBe(baselineCounts.meshes);
    expect(scene.materials.length).toBe(baselineCounts.materials);
    expect(scene.textures.length).toBe(baselineCounts.textures);
    expect(scene.transformNodes.length).toBe(baselineCounts.nodes);
  });

  it("drives upgraded 6-plane AR/Shotgun muzzle flashes with compensator vents, spark starbursts, and clean multi-rig texture ref-counting", () => {
    const { engine, scene, catalog, renderer } = createRig();
    cleanups.push(() => {
      renderer.dispose();
      catalog.dispose();
      scene.dispose();
      engine.dispose();
    });

    // All 6 upgraded firearm flash planes exist under vm-muzzle-node
    const star = scene.getMeshByName("vm-muzzle-star");
    const plumeH = scene.getMeshByName("vm-muzzle-plume-h");
    const plumeV = scene.getMeshByName("vm-muzzle-plume-v");
    const vent = scene.getMeshByName("vm-muzzle-vent");
    const core = scene.getMeshByName("vm-muzzle-core-glow");
    const spark = scene.getMeshByName("vm-muzzle-spark");
    for (const m of [star, plumeH, plumeV, vent, core, spark]) {
      expect(m).not.toBeNull();
      expect(m?.renderingGroupId).toBe(1);
      expect(m?.isPickable).toBe(false);
    }

    const sim = createTestSim({ mode: "playing" });
    // AR extended ~60ms flash window (fireCooldownSec > 0.045 && recoil > 0.14)
    sim.player.activeWeapon = "assault-rifle";
    sim.player.fireCooldownSec = 0.055;
    sim.player.recoilKick = 0.2;
    renderer.sync(sim, 1 / 60);
    expect(scene.getTransformNodeByName("vm-muzzle-node")?.isEnabled()).toBe(true);
    const arStarScale = star?.scaling.x ?? 0;
    const arVentScaleX = vent?.scaling.x ?? 0;
    const arSparkVis = spark?.visibility ?? 0;
    const arRoll1 = star?.rotation.z ?? 0;

    // Second AR shot spike randomizes axial roll
    sim.player.recoilKick = 0.85;
    sim.player.fireCooldownSec = 0.1;
    renderer.sync(sim, 1 / 60);
    expect(star?.rotation.z ?? 0).not.toBeCloseTo(arRoll1, 3);

    // Shotgun produces punchier starburst, wider bilateral side-vent jets, and blazing radial spark needles
    sim.player.activeWeapon = "holo-shotgun";
    sim.player.recoilKick = 0.9;
    sim.player.fireCooldownSec = 0.7;
    renderer.sync(sim, 1 / 60);
    expect(star?.scaling.x ?? 0).toBeGreaterThan(arStarScale * 1.25);
    expect(vent?.scaling.x ?? 0).toBeGreaterThan(arVentScaleX * 1.8);
    expect(spark?.visibility ?? 0).toBeGreaterThan(0.9);
    expect(spark?.visibility ?? 0).toBeGreaterThan(arSparkVis);

    // Direct createMuzzleFlashRig contract test (includeInGlow / excludeFromGlow / non-finite pulse / dispose)
    const includedMeshes: unknown[] = [];
    const excludedMeshes: unknown[] = [];
    scene.effectLayers.push({
      addIncludedOnlyMesh: (m: unknown) => {
        includedMeshes.push(m);
      },
      addExcludedMesh: (m: unknown) => {
        excludedMeshes.push(m);
      },
    } as never);

    const rigParent = new TransformNode("test-turret-parent", scene);
    const rigA = createMuzzleFlashRig(scene, {
      namePrefix: "test-hmg-flash",
      parent: rigParent,
      starSize: 0.88,
      plumeLength: 1.3,
      plumeWidth: 0.44,
      sideVentWidth: 0.82,
      sideVentHeight: 0.28,
      coreSize: 0.42,
      includeInGlow: true,
    });
    const rigB = createMuzzleFlashRig(scene, {
      namePrefix: "test-excl-flash",
      parent: rigParent,
      starSize: 0.4,
      plumeLength: 0.6,
      plumeWidth: 0.2,
      sideVentWidth: 0.35,
      sideVentHeight: 0.12,
      coreSize: 0.2,
      excludeFromGlow: true,
    });

    expect(rigA.getMeshes()).toHaveLength(6);
    expect(includedMeshes).toEqual([rigA.starPlane, rigA.coreGlow]);
    expect(excludedMeshes).toHaveLength(6);
    expect(rigA.isEnabled()).toBe(false);
    rigA.setEnabled(true);
    expect(rigA.isEnabled()).toBe(true);
    rigA.updatePulse(Number.NaN, Number.POSITIVE_INFINITY, Number.NaN, Number.NaN, Number.NaN);
    expect(Number.isFinite(rigA.starPlane.scaling.x)).toBe(true);
    expect(Number.isFinite(rigA.plumeH.position.z)).toBe(true);

    rigA.dispose();
    rigA.dispose(); // idempotent
    rigB.dispose();
    rigParent.dispose();
    scene.effectLayers.length = 0;
  });

  it("animates all 4 class skill offhand casts with distinct palm flares, weapon dip, and clean HandLeft restoration", async () => {
    const { engine, scene, catalog, renderer, baselineCounts } = createRig({
      withMockModels: true,
    });
    cleanups.push(() => {
      catalog.dispose();
      scene.dispose();
      engine.dispose();
    });

    await catalog.loadProgressive();
    renderer.rebuildFromModels();

    const gunPivot = scene.getTransformNodeByName("toxic-vm-gun-pivot");
    const offhandRoot = scene.getTransformNodeByName("toxic-vm-offhand-throw-root");
    const offhandGrenade = scene.getTransformNodeByName("toxic-vm-offhand-grenade-root");
    const flareMesh = scene.getMeshByName("vm-skill-cast-flare");
    const coreMesh = scene.getMeshByName("vm-skill-cast-core");
    const handLeftMesh = scene.meshes.find((m) => m.name === "vm-tactical-hands_HandLeft");

    expect(flareMesh?.renderingGroupId).toBe(1);
    expect(flareMesh?.isPickable).toBe(false);
    expect(coreMesh?.renderingGroupId).toBe(1);
    expect(coreMesh?.isPickable).toBe(false);

    const sim = createTestSim({ mode: "playing", classId: "strike" });
    renderer.sync(sim, 1 / 60, createZeroMotion());
    const restGunY = gunPivot?.position.y ?? 0;

    const classes: readonly CommandoClassId[] = ["strike", "medic", "defender", "operator"];
    const observedRotZ = new Map<CommandoClassId, number>();

    for (const classId of classes) {
      sim.classId = classId;
      sim.player.skillCastDurationSec = 0.42;
      // Mid-cast (castT = 0.42): offhand HandLeft raised, class-tinted flare active, gun dipped, held grenade hidden
      sim.player.skillCastTimerSec = 0.42 * (1 - 0.42);
      sim.visualTimeSec += 0.1;
      renderer.sync(sim, 1 / 60, createZeroMotion());

      expect(offhandRoot?.isEnabled()).toBe(true);
      expect(offhandGrenade?.isEnabled()).toBe(false);
      expect(handLeftMesh?.isEnabled()).toBe(false);
      expect(flareMesh?.isEnabled()).toBe(true);
      expect(coreMesh?.isEnabled()).toBe(true);
      expect(flareMesh?.material?.name).toBe(`vm-skill-${classId}-outer`);
      expect(coreMesh?.material?.name).toBe(`vm-skill-${classId}-core`);
      expect(gunPivot?.position.y ?? 0).toBeLessThan(restGunY - 0.08);
      observedRotZ.set(classId, offhandRoot?.rotation.z ?? 0);

      // Late retract phase (castT = 0.90) runs cleanly without NaN
      sim.player.skillCastTimerSec = 0.42 * (1 - 0.9);
      renderer.sync(sim, 1 / 60, createZeroMotion());
      expect(Number.isFinite(offhandRoot?.position.y ?? Number.NaN)).toBe(true);
    }

    // Distinct gestures across classes (e.g. Medic palm-up vs Defender downward forearm slam)
    expect(observedRotZ.get("medic")).not.toBeCloseTo(observedRotZ.get("defender") ?? 0, 2);

    // Grenade throw takes priority over skill cast and hides the skill flare cleanly
    sim.player.grenadeThrowTimerSec = 0.35;
    sim.player.skillCastTimerSec = 0.25;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(flareMesh?.isEnabled()).toBe(false);
    expect(coreMesh?.isEnabled()).toBe(false);

    // Completing both restores gun HandLeft and hides offhand + flare
    sim.player.grenadeThrowTimerSec = 0;
    sim.player.skillCastTimerSec = 0;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(offhandRoot?.isEnabled()).toBe(false);
    expect(flareMesh?.isEnabled()).toBe(false);
    expect(handLeftMesh?.isEnabled()).toBe(true);

    renderer.dispose();
    expect(scene.meshes.length).toBe(baselineCounts.meshes);
    expect(scene.materials.length).toBe(baselineCounts.materials);
    expect(scene.textures.length).toBe(baselineCounts.textures);
    expect(scene.transformNodes.length).toBe(baselineCounts.nodes);
  });

  it("modulates EOTech holo reticle & tinted optical glass strictly inside hollow apertures, matches exact ADS Y negation, and disables legacy shotgun tritium dots on GLB load", async () => {
    const { engine, scene, catalog, renderer } = createRig({ withMockModels: true });
    cleanups.push(() => {
      renderer.dispose();
      catalog.dispose();
      scene.dispose();
      engine.dispose();
    });

    const arGlass = scene.getMeshByName("vm-ar-optic-glass");
    const arReticle = scene.getMeshByName("vm-ar-holo-reticle");
    const sgGlass = scene.getMeshByName("vm-sg-optic-glass");
    const sgReticle = scene.getMeshByName("vm-sg-holo-reticle");
    const sgTritFront = scene.getMeshByName("vm-sg-tritium-front");
    const sgTritRearL = scene.getMeshByName("vm-sg-tritium-rear-l");
    const sgTritRearR = scene.getMeshByName("vm-sg-tritium-rear-r");
    const gunPivot = scene.getTransformNodeByName("toxic-vm-gun-pivot");

    for (const m of [
      arGlass,
      arReticle,
      sgGlass,
      sgReticle,
      sgTritFront,
      sgTritRearL,
      sgTritRearR,
    ]) {
      expect(m).not.toBeNull();
      expect(m?.renderingGroupId).toBe(1);
      expect(m?.isPickable).toBe(false);
    }

    // Verify optic glass material is genuinely transparent (never opaque) and holo reticles are additive
    const opticGlassMat = arGlass?.material as StandardMaterial | null;
    expect(opticGlassMat?.disableLighting).toBe(true);
    expect(opticGlassMat?.backFaceCulling).toBe(false);
    expect(opticGlassMat?.needDepthPrePass).toBe(false);
    expect(opticGlassMat?.disableDepthWrite).toBe(true);
    expect(opticGlassMat?.alpha ?? 1).toBeGreaterThanOrEqual(0.1);
    expect(opticGlassMat?.alpha ?? 1).toBeLessThanOrEqual(0.16);

    const arHoloMat = arReticle?.material as StandardMaterial | null;
    const sgHoloMat = sgReticle?.material as StandardMaterial | null;
    expect(arHoloMat?.disableLighting).toBe(true);
    expect(arHoloMat?.disableDepthWrite).toBe(true);
    expect(sgHoloMat?.disableLighting).toBe(true);
    expect(sgHoloMat?.disableDepthWrite).toBe(true);

    // Verify AR glass (0.042x0.034) & reticle (0.030x0.030) sit strictly inside hollow aperture 0.044x0.036 @ (0, 0.120, 0.060)
    const arGlassBounds = arGlass?.getBoundingInfo().boundingBox;
    const arReticleBounds = arReticle?.getBoundingInfo().boundingBox;
    expect(arGlass?.position.x).toBeCloseTo(0, 5);
    expect(arGlass?.position.y).toBeCloseTo(0.12, 5);
    expect(arGlass?.position.z).toBeCloseTo(0.059, 5);
    expect(arReticle?.position.x).toBeCloseTo(0, 5);
    expect(arReticle?.position.y).toBeCloseTo(0.12, 5);
    expect(arReticle?.position.z).toBeCloseTo(0.061, 5);
    expect(arGlassBounds?.extendSize.x ?? 1).toBeLessThan(0.044 * 0.5);
    expect(arGlassBounds?.extendSize.y ?? 1).toBeLessThan(0.036 * 0.5);
    expect(arReticleBounds?.extendSize.x ?? 1).toBeLessThan(0.044 * 0.5);
    expect(arReticleBounds?.extendSize.y ?? 1).toBeLessThan(0.036 * 0.5);

    // Verify Shotgun glass (0.044x0.036) & reticle (0.032x0.032) sit strictly inside hollow aperture 0.046x0.038 @ (0, 0.141, 0.070)
    const sgGlassBounds = sgGlass?.getBoundingInfo().boundingBox;
    const sgReticleBounds = sgReticle?.getBoundingInfo().boundingBox;
    expect(sgGlass?.position.x).toBeCloseTo(0, 5);
    expect(sgGlass?.position.y).toBeCloseTo(0.141, 5);
    expect(sgGlass?.position.z).toBeCloseTo(0.069, 5);
    expect(sgReticle?.position.x).toBeCloseTo(0, 5);
    expect(sgReticle?.position.y).toBeCloseTo(0.141, 5);
    expect(sgReticle?.position.z).toBeCloseTo(0.071, 5);
    expect(sgGlassBounds?.extendSize.x ?? 1).toBeLessThan(0.046 * 0.5);
    expect(sgGlassBounds?.extendSize.y ?? 1).toBeLessThan(0.038 * 0.5);
    expect(sgReticleBounds?.extendSize.x ?? 1).toBeLessThan(0.046 * 0.5);
    expect(sgReticleBounds?.extendSize.y ?? 1).toBeLessThan(0.038 * 0.5);

    // Before GLB load, fallback shotgun tritium dots still modulate with ADS
    const sim = createTestSim({ mode: "playing" });
    sim.player.activeWeapon = "holo-shotgun";
    sim.player.adsBlend = 0;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    const tritHipVis = sgTritFront?.visibility ?? 0;
    sim.player.adsBlend = 1;
    for (let i = 0; i < 25; i += 1) {
      renderer.sync(sim, 1 / 60, createZeroMotion());
    }
    expect(sgTritFront?.isEnabled()).toBe(true);
    expect(sgTritFront?.visibility ?? 0).toBeGreaterThan(tritHipVis + 0.45);

    // Mount GLB models -> legacy floating tritium dots disable cleanly so only hollow EOTech reticle shows
    await catalog.loadProgressive();
    renderer.rebuildFromModels();
    expect(sgTritFront?.isEnabled()).toBe(false);
    expect(sgTritRearL?.isEnabled()).toBe(false);
    expect(sgTritRearR?.isEnabled()).toBe(false);

    // Check AR ADS brightness & exact optic-center Y negation (-0.120)
    sim.player.activeWeapon = "assault-rifle";
    sim.player.walkPhase = Math.PI * 0.25; // zero cos(2*walkPhase) vertical bob for exact ADS Y verification
    sim.player.adsBlend = 0;
    sim.worldRevision += 1;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    const arHipVis = arReticle?.visibility ?? 0;
    const arGlassHipVis = arGlass?.visibility ?? 0;

    sim.player.adsBlend = 1;
    for (let i = 0; i < 25; i += 1) {
      renderer.sync(sim, 1 / 60, createZeroMotion());
    }
    expect(arReticle?.visibility ?? 0).toBeGreaterThan(arHipVis + 0.55);
    expect(arGlass?.visibility ?? 0).toBeGreaterThan(arGlassHipVis + 0.35);
    expect(gunPivot?.position.x ?? 99).toBeCloseTo(0, 2);
    expect(gunPivot?.position.y ?? 99).toBeCloseTo(-0.12, 3);
    expect(gunPivot?.position.z ?? 99).toBeCloseTo(0.23, 3);

    // Check Shotgun ADS brightness & exact optic-center Y negation (-0.141)
    sim.player.activeWeapon = "holo-shotgun";
    sim.player.walkPhase = Math.PI * 0.25;
    sim.player.adsBlend = 0;
    sim.worldRevision += 1;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    const sgHipVis = sgReticle?.visibility ?? 0;

    sim.player.adsBlend = 1;
    for (let i = 0; i < 25; i += 1) {
      renderer.sync(sim, 1 / 60, createZeroMotion());
    }
    expect(sgReticle?.visibility ?? 0).toBeGreaterThan(sgHipVis + 0.55);
    expect(gunPivot?.position.x ?? 99).toBeCloseTo(0, 2);
    expect(gunPivot?.position.y ?? 99).toBeCloseTo(-0.141, 3);
    expect(gunPivot?.position.z ?? 99).toBeCloseTo(0.24, 3);
    expect(sgTritFront?.isEnabled()).toBe(false);
  });

  it("choreographs M4 ARMagazine drop/hide/insert & ARChargingHandle rack across 0.15/0.34/0.36/0.51/0.58/0.78, shotgun shell/pump & procedural fallback shell with zero leaks", async () => {
    // Part A: Full GLB sub-parts choreography (ARMagazine, ARChargingHandle, ShotgunReloadShell, ShotgunPumpForend)
    const { engine, scene, catalog, renderer, baselineCounts } = createRig({
      withMockModels: true,
    });
    cleanups.push(() => {
      catalog.dispose();
      scene.dispose();
      engine.dispose();
    });

    await catalog.loadProgressive();
    renderer.rebuildFromModels();

    const arMag = scene.meshes.find((m) => m.name.endsWith("_ARMagazine"));
    const arCharge = scene.meshes.find((m) => m.name.endsWith("_ARChargingHandle"));
    const sgShell = scene.meshes.find((m) => m.name.endsWith("_ShotgunReloadShell"));
    const sgPump = scene.meshes.find((m) => m.name.endsWith("_ShotgunPumpForend"));
    expect(arMag).toBeDefined();
    expect(arCharge).toBeDefined();
    expect(sgShell).toBeDefined();
    expect(sgPump).toBeDefined();

    const gunPivot = scene.getTransformNodeByName("toxic-vm-gun-pivot");
    const handRight = scene.meshes.find((m) => m.name.endsWith("_HandRight"));
    expect(gunPivot).not.toBeNull();
    expect(handRight).toBeDefined();

    const arMagBaseY = arMag?.position.y ?? 0;
    const arChargeBaseZ = arCharge?.position.z ?? 0;
    const sgPumpBaseZ = sgPump?.position.z ?? 0;
    const sgShellBaseY = sgShell?.position.y ?? 0;
    const handRightBaseX = handRight?.position.x ?? 0;
    const handRightBaseY = handRight?.position.y ?? 0;
    const handRightBaseZ = handRight?.position.z ?? 0;

    // Shotgun shell starts hidden at rest
    expect(sgShell?.isEnabled()).toBe(false);

    const sim = createTestSim({ mode: "playing" });
    sim.player.activeWeapon = "assault-rifle";
    renderer.sync(sim, 1 / 60, createZeroMotion());
    const arHipRestY = gunPivot?.position.y ?? 0;
    sim.player.reloadDurationSec = 1.85;

    // Progress 0.15: ARMagazine visible and beginning downward drop out of magwell
    sim.player.reloadingSec = 1.85 * (1 - 0.15);
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(arMag?.isEnabled()).toBe(true);
    expect(arMag?.position.y ?? 0).toBeLessThan(arMagBaseY - 0.01);

    // Progress 0.25-0.34: ARMagazine visibly drops in-frame (<= 0.145m drop) with elevated rig.posY right through "mag-out" cue
    for (const frac of [0.25, 0.3, 0.34]) {
      sim.player.reloadingSec = 1.85 * (1 - frac);
      renderer.sync(sim, 1 / 60, createZeroMotion());
      expect(arMag?.isEnabled()).toBe(true);
      expect(arMag?.position.y ?? 0).toBeGreaterThanOrEqual(arMagBaseY - 0.145);
      expect((gunPivot?.position.y ?? 0) - arHipRestY).toBeGreaterThan(0.14);
    }
    expect(arMag?.position.y ?? 0).toBeLessThan(arMagBaseY - 0.125);

    // Progress 0.36: ARMagazine hidden off-screen while grabbing fresh STANAG mag
    sim.player.reloadingSec = 1.85 * (1 - 0.36);
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(arMag?.isEnabled()).toBe(false);

    // Progress 0.51: fresh ARMagazine re-enabled and rising smoothly into magwell
    sim.player.reloadingSec = 1.85 * (1 - 0.51);
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(arMag?.isEnabled()).toBe(true);
    expect(arMag?.position.y ?? 0).toBeLessThan(arMagBaseY - 0.02);
    expect(arMag?.position.y ?? 0).toBeGreaterThan(arMagBaseY - 0.2);

    // Progress 0.58: seated exactly on the simulation's "mag-in" cue
    sim.player.reloadingSec = 1.85 * (1 - 0.58);
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(arMag?.position.y ?? 0).toBeCloseTo(arMagBaseY, 4);

    // Progress 0.78: ARChargingHandle fully rearward on the "bolt-rack" cue
    sim.player.reloadingSec = 1.85 * (1 - 0.78);
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(arMag?.isEnabled()).toBe(true);
    expect(arMag?.position.y ?? 0).toBeCloseTo(arMagBaseY, 4);
    expect(arCharge?.position.z ?? 0).toBeLessThan(arChargeBaseZ - 0.04);

    // Canceling reload / swapping weapons resets AR sub-parts cleanly to rest transforms
    sim.player.activeWeapon = "holo-shotgun";
    sim.player.reloadingSec = 0;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(arMag?.position.y ?? 0).toBeCloseTo(arMagBaseY, 5);
    expect(arCharge?.position.z ?? 0).toBeCloseTo(arChargeBaseZ, 5);
    expect(sgShell?.isEnabled()).toBe(false);

    // Shotgun enter phase: HandRight seats firmly onto rearward/higher shotgun pistol grip
    sim.player.reloadDurationSec = 1.6;
    sim.player.reloadingSec = 1.4;
    sim.player.shotgunReloadPhase = "enter";
    sim.player.shotgunPhaseDurationSec = 0.25;
    sim.player.shotgunPhaseElapsedSec = 0.15;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(handRight?.position.x ?? 0).toBeCloseTo(handRightBaseX + 0.002, 5);
    expect(handRight?.position.y ?? 0).toBeCloseTo(handRightBaseY + 0.02, 5);
    expect(handRight?.position.z ?? 0).toBeCloseTo(handRightBaseZ - 0.058, 5);

    // Shotgun shell phase: GLB ShotgunReloadShell visible and rises upward into underside port while HandRight stays gripped
    sim.player.reloadingSec = 1.0;
    sim.player.shotgunReloadPhase = "shell";
    sim.player.shotgunPhaseDurationSec = 0.44;
    sim.player.shotgunPhaseElapsedSec = 0.44 * 0.2;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(sgShell?.isEnabled()).toBe(true);
    expect(handRight?.position.y ?? 0).toBeCloseTo(handRightBaseY + 0.02, 5);
    expect(handRight?.position.z ?? 0).toBeCloseTo(handRightBaseZ - 0.058, 5);
    const earlyShellY = sgShell?.position.y ?? -99;
    expect(earlyShellY).toBeLessThan(sgShellBaseY - 0.05);

    sim.player.shotgunPhaseElapsedSec = 0.44 * 0.72;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(sgShell?.isEnabled()).toBe(true);
    expect(handRight?.position.z ?? 0).toBeCloseTo(handRightBaseZ - 0.058, 5);
    const lateShellY = sgShell?.position.y ?? -99;
    expect(lateShellY).toBeGreaterThan(earlyShellY + 0.05);

    // Shotgun pump phase: shell hides cleanly, ShotgunPumpForend racks rearward (-0.095m), HandRight stays gripped
    sim.player.shotgunReloadPhase = "pump";
    sim.player.shotgunPhaseDurationSec = 0.45;
    sim.player.shotgunPhaseElapsedSec = 0.45 * 0.5;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(sgShell?.isEnabled()).toBe(false);
    expect(sgPump?.position.z ?? 0).toBeLessThan(sgPumpBaseZ - 0.08);
    expect(handRight?.position.y ?? 0).toBeCloseTo(handRightBaseY + 0.02, 5);
    expect(handRight?.position.z ?? 0).toBeCloseTo(handRightBaseZ - 0.058, 5);

    // Exiting reload resets ShotgunPumpForend & HandRight cleanly to rest
    sim.player.shotgunReloadPhase = "none";
    sim.player.reloadingSec = 0;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(sgPump?.position.z ?? 0).toBeCloseTo(sgPumpBaseZ, 5);
    expect(handRight?.position.y ?? 0).toBeCloseTo(handRightBaseY, 5);
    expect(handRight?.position.z ?? 0).toBeCloseTo(handRightBaseZ, 5);
    expect(sgShell?.isEnabled()).toBe(false);

    // No procedural fallback shell was allocated because GLB provided ShotgunReloadShell
    expect(scene.getTransformNodeByName("vm-sg-fallback-shell-root")).toBeNull();

    renderer.dispose();
    expect(scene.meshes.length).toBe(baselineCounts.meshes);
    expect(scene.materials.length).toBe(baselineCounts.materials);
    expect(scene.textures.length).toBe(baselineCounts.textures);
    expect(scene.transformNodes.length).toBe(baselineCounts.nodes);

    // Part B: Procedural 12ga fallback shell activates when GLB lacks ShotgunReloadShell and leaks zero resources
    const fbRig = createRig({ withMockModels: false });
    cleanups.push(() => {
      fbRig.catalog.dispose();
      fbRig.scene.dispose();
      fbRig.engine.dispose();
    });
    const fbSim = createTestSim({ mode: "playing" });
    fbSim.player.activeWeapon = "holo-shotgun";
    fbSim.player.reloadDurationSec = 1.6;
    fbSim.player.reloadingSec = 1.0;
    fbSim.player.shotgunReloadPhase = "shell";
    fbSim.player.shotgunPhaseDurationSec = 0.44;
    fbSim.player.shotgunPhaseElapsedSec = 0.44 * 0.25;
    fbRig.renderer.sync(fbSim, 1 / 60, createZeroMotion());

    const fbShellRoot = fbRig.scene.getTransformNodeByName("vm-sg-fallback-shell-root");
    expect(fbShellRoot).not.toBeNull();
    expect(fbShellRoot?.isEnabled()).toBe(true);
    const fbEarlyY = fbShellRoot?.position.y ?? -99;

    fbSim.player.shotgunPhaseElapsedSec = 0.44 * 0.72;
    fbRig.renderer.sync(fbSim, 1 / 60, createZeroMotion());
    expect(fbShellRoot?.isEnabled()).toBe(true);
    expect(fbShellRoot?.position.y ?? -99).toBeGreaterThan(fbEarlyY + 0.04);

    // Ending reload hides procedural fallback shell cleanly
    fbSim.player.shotgunReloadPhase = "none";
    fbSim.player.reloadingSec = 0;
    fbRig.renderer.sync(fbSim, 1 / 60, createZeroMotion());
    expect(fbShellRoot?.isEnabled()).toBe(false);

    fbRig.renderer.dispose();
    expect(fbRig.scene.meshes.length).toBe(fbRig.baselineCounts.meshes);
    expect(fbRig.scene.materials.length).toBe(fbRig.baselineCounts.materials);
    expect(fbRig.scene.textures.length).toBe(fbRig.baselineCounts.textures);
    expect(fbRig.scene.transformNodes.length).toBe(fbRig.baselineCounts.nodes);
  });

  it("alternates Wonderboy bat forehand vs backhand cleaves with a motion trail on the weapon edge and honors meleeHitstopSec freeze", () => {
    const { engine, scene, catalog, renderer } = createRig();
    cleanups.push(() => {
      renderer.dispose();
      catalog.dispose();
      scene.dispose();
      engine.dispose();
    });

    const batPivot = scene.getTransformNodeByName("toxic-vm-bat-pivot");
    const slashArc = scene.getMeshByName("vm-bat-slash-arc");
    const vmRoot = scene.getTransformNodeByName("toxic-vm-root");
    expect(batPivot).not.toBeNull();
    expect(slashArc).not.toBeNull();
    expect(slashArc?.renderingGroupId).toBe(1);
    expect(slashArc?.isPickable).toBe(false);

    const sim = createTestSim({ mode: "playing" });

    // The newest edge of the trail must coincide with the bat itself, whichever way it swings
    const expectTrailOnBat = (): void => {
      const positions = slashArc?.getVerticesData(VertexBuffer.PositionKind);
      batPivot?.computeWorldMatrix(true);
      vmRoot?.computeWorldMatrix(true);
      if (!positions || !batPivot || !vmRoot) {
        throw new Error("Expected trail and bat");
      }
      const toBat = batPivot.getWorldMatrix().clone().invert();
      for (const offset of [0, 3]) {
        const world = Vector3.TransformCoordinates(
          Vector3.FromArray(positions, offset),
          vmRoot.getWorldMatrix(),
        );
        const onBat = Vector3.TransformCoordinates(world, toBat);
        expect(Math.abs(onBat.x)).toBeLessThan(0.002);
        expect(onBat.y).toBeGreaterThan(0.3);
        expect(onBat.y).toBeLessThan(0.7);
      }
    };

    // Swing 0 (forehand high-right -> low-left)
    sim.player.meleeSwingIndex = 0;
    sim.player.meleeSwingSec = 0.28; // early progress ~0.125
    renderer.sync(sim, 1 / 60, createZeroMotion());
    const forehandStartX = batPivot?.position.x ?? 0;
    const forehandStartY = batPivot?.position.y ?? 0;

    // Mid-swing peaks slash arc
    sim.player.meleeSwingSec = 0.16; // progress = 0.5
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(slashArc?.isEnabled()).toBe(true);
    expectTrailOnBat();

    // Swing 1 (reverse low-left -> high-right backhand slash)
    sim.player.meleeSwingIndex = 1;
    sim.player.meleeSwingSec = 0.28;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    const backhandStartX = batPivot?.position.x ?? 0;
    const backhandStartY = batPivot?.position.y ?? 0;
    expect(forehandStartX).toBeGreaterThan(0.2);
    expect(backhandStartX).toBeLessThan(-0.1);
    expect(forehandStartY).toBeGreaterThan(backhandStartY + 0.05);

    sim.player.meleeSwingSec = 0.16;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(slashArc?.isEnabled()).toBe(true);
    expectTrailOnBat();

    // Hitstop freeze holds swing angle/position across frames while meleeHitstopSec > 0
    sim.player.meleeSwingSec = 0.18;
    sim.player.meleeHitstopSec = 0.038;
    sim.visualTimeSec = 1.0;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    const frozenRotY = batPivot?.rotation.y ?? 0;

    sim.player.meleeSwingSec = 0.12; // raw progress advanced, but hitstop holds pose!
    sim.player.meleeHitstopSec = 0.02;
    sim.visualTimeSec = 1.016;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(batPivot?.rotation.y ?? 0).toBeCloseTo(frozenRotY, 4);

    // Once hitstop expires, swing resumes smoothly; when swing ends, slash arc hides cleanly
    sim.player.meleeHitstopSec = 0;
    sim.player.meleeSwingSec = 0.05;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(batPivot?.rotation.y ?? 0).not.toBeCloseTo(frozenRotY, 2);

    sim.player.meleeSwingSec = 0;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(slashArc?.isEnabled()).toBe(false);
  });

  it("swaps Wonderboy bat vm-bat-glove fallback for tactical-hands HandRight, disposes HandLeft & vm-fb-glove, and leaks zero resources", async () => {
    const { engine, scene, catalog, renderer, baselineCounts } = createRig({
      withMockModels: true,
    });
    cleanups.push(() => {
      catalog.dispose();
      scene.dispose();
      engine.dispose();
    });

    const batPivot = scene.getTransformNodeByName("toxic-vm-bat-pivot");
    const batHandAnchor = scene.getTransformNodeByName("toxic-vm-bat-hand-anchor");
    const fallbackBatGlove = scene.getMeshByName("vm-bat-glove");
    expect(batPivot).not.toBeNull();
    expect(batHandAnchor).not.toBeNull();
    expect(batHandAnchor?.parent).toBe(batPivot);
    expect(fallbackBatGlove).not.toBeNull();
    expect(fallbackBatGlove?.parent).toBe(batHandAnchor);
    expect(fallbackBatGlove?.renderingGroupId).toBe(1);
    expect(fallbackBatGlove?.isPickable).toBe(false);
    expect(scene.getMaterialByName("vm-fb-glove")?.isFrozen).toBe(true);

    // Load models & swap in sculpted tactical-hands HandRight on batHandAnchor
    await catalog.loadProgressive();
    renderer.rebuildFromModels();

    // Fallback box and shared glove fallback material are disposed cleanly
    expect(scene.getMeshByName("vm-bat-glove")).toBeNull();
    expect(scene.getMeshByName("vm-glove")).toBeNull();
    expect(scene.getMaterialByName("vm-fb-glove")).toBeNull();

    const batHandsRoot = scene.getTransformNodeByName("vm-bat-hands_root");
    expect(batHandsRoot).not.toBeNull();
    expect(batHandsRoot?.parent).toBe(batHandAnchor);

    // ONLY HandRight remains under vm-bat-hands; HandLeft is permanently disposed
    const batHandRight = scene.meshes.find((m) => m.name === "vm-bat-hands_HandRight");
    expect(batHandRight).toBeDefined();
    expect(batHandRight?.renderingGroupId).toBe(1);
    expect(batHandRight?.isPickable).toBe(false);
    expect(batHandRight?.rotationQuaternion).toBeNull();
    expect(batHandRight?.position.x).toBe(0);
    expect(batHandRight?.position.y).toBe(0);
    expect(batHandRight?.position.z).toBe(0);
    expect(
      scene.meshes.find((m) => m.name.startsWith("vm-bat-hands_") && m.name.endsWith("HandLeft")),
    ).toBeUndefined();
    expect(
      scene.transformNodes.find(
        (n) => n.name.startsWith("vm-bat-hands_") && n.name.endsWith("HandLeft"),
      ),
    ).toBeUndefined();

    // Even during shader warmup, batHandAnchor is active and no ghost HandLeft exists
    renderer.setShaderWarmupActive(true);
    expect(batPivot?.isEnabled()).toBe(true);
    expect(batHandAnchor?.isEnabled()).toBe(true);
    expect(scene.meshes.some((m) => m.name === "vm-bat-hands_HandLeft")).toBe(false);
    renderer.setShaderWarmupActive(false);
    expect(batPivot?.isEnabled()).toBe(false);

    // Place camera at origin looking +Z so world space === camera space for exact frustum/grip checks
    const cam = scene.activeCamera;
    if (cam) {
      cam.position.set(0, 0, 0);
      cam.computeWorldMatrix();
    }
    const vmRoot = scene.getTransformNodeByName("toxic-vm-root");
    const gripCavityLocal = new Vector3(-0.014, 0.003, 0.018);
    const batGripLocal = new Vector3(0, 0.035, -0.009);
    const elbowCapLocal = new Vector3(0.09, -0.122, -0.258);
    const elbowRimOffsets = [
      new Vector3(0, 0, 0),
      new Vector3(0.05, 0, 0),
      new Vector3(-0.05, 0, 0),
      new Vector3(0, 0.05, 0),
      new Vector3(0, -0.05, 0),
      new Vector3(0, 0, 0.05),
      new Vector3(0, 0, -0.05),
    ];
    const tanHalfY = Math.tan(0.96 * 0.5);
    const tanHalfX = tanHalfY * (1280 / 720);

    // Sweep BOTH forehand (0) and backhand (1) arcs: HandRight locks onto the bat grip while the elbow cap stays clear of camera lens & outside viewport
    const sim = createTestSim({ mode: "playing" });
    for (const swingIndex of [0, 1]) {
      sim.player.meleeSwingIndex = swingIndex;
      for (let step = 0; step <= 10; step += 1) {
        const progress = step / 10;
        sim.player.meleeSwingSec = Math.max(0.001, 0.32 * (1 - progress));
        renderer.sync(sim, 1 / 60, createZeroMotion());
        expect(batPivot?.isEnabled()).toBe(true);
        expect(batHandRight?.isEnabled()).toBe(true);

        vmRoot?.computeWorldMatrix(true);
        const batWorld = batPivot?.computeWorldMatrix(true);
        const anchorWorld = batHandAnchor?.computeWorldMatrix(true);
        expect(batWorld).toBeDefined();
        expect(anchorWorld).toBeDefined();
        if (!batWorld || !anchorWorld) {
          throw new Error("Expected bat & anchor world matrices");
        }

        const gripExpectedCam = Vector3.TransformCoordinates(batGripLocal, batWorld);
        const gripActualCam = Vector3.TransformCoordinates(gripCavityLocal, anchorWorld);
        expect(Vector3.Distance(gripActualCam, gripExpectedCam)).toBeLessThan(0.002);

        const capCenterCam = Vector3.TransformCoordinates(elbowCapLocal, anchorWorld);
        // Forearm always trails downward (strictly below crosshair) and rightward toward the player's lower-right shoulder
        expect(capCenterCam.y).toBeLessThan(gripExpectedCam.y - 0.05);
        expect(capCenterCam.y).toBeLessThan(-0.2);
        expect(capCenterCam.x).toBeGreaterThan(gripExpectedCam.x);

        for (const rimOff of elbowRimOffsets) {
          const rimCam = Vector3.TransformCoordinates(elbowCapLocal.add(rimOff), anchorWorld);
          // Strictly clear of camera near-plane (minZ = 0.08)
          expect(rimCam.z).toBeGreaterThanOrEqual(0.18);
          // Cut-off sleeve end-cap never appears inside the 1280x720 viewport or over the crosshair
          const insideX = Math.abs(rimCam.x) <= rimCam.z * tanHalfX;
          const insideY = Math.abs(rimCam.y) <= rimCam.z * tanHalfY;
          expect(insideX && insideY).toBe(false);
        }
      }
    }

    // Dispose returns scene to exact baseline counts (zero leaked meshes/materials/textures/nodes)
    renderer.dispose();
    expect(scene.meshes.length).toBe(baselineCounts.meshes);
    expect(scene.materials.length).toBe(baselineCounts.materials);
    expect(scene.textures.length).toBe(baselineCounts.textures);
    expect(scene.transformNodes.length).toBe(baselineCounts.nodes);

    // Fallback-only disposal (when tactical-hands never loads) also leaks zero resources
    const fallbackRig = createRig({ withMockModels: false });
    cleanups.push(() => {
      fallbackRig.catalog.dispose();
      fallbackRig.scene.dispose();
      fallbackRig.engine.dispose();
    });
    expect(fallbackRig.scene.getMeshByName("vm-bat-glove")).not.toBeNull();
    expect(fallbackRig.scene.getMaterialByName("vm-fb-glove")).not.toBeNull();
    fallbackRig.renderer.dispose();
    expect(fallbackRig.scene.meshes.length).toBe(fallbackRig.baselineCounts.meshes);
    expect(fallbackRig.scene.materials.length).toBe(fallbackRig.baselineCounts.materials);
    expect(fallbackRig.scene.textures.length).toBe(fallbackRig.baselineCounts.textures);
    expect(fallbackRig.scene.transformNodes.length).toBe(fallbackRig.baselineCounts.nodes);
  });

  it("supports all 7 firearms, 3 melee weapons, sniper ADS scope hiding, and 3 offhand throwables with zero leaks", async () => {
    const { engine, scene, catalog, renderer, baselineCounts } = createRig({
      withMockModels: true,
    });
    cleanups.push(() => {
      catalog.dispose();
      scene.dispose();
      engine.dispose();
    });

    await catalog.loadProgressive();
    renderer.rebuildFromModels();

    const sim = createTestSim({ mode: "playing" });
    const gunPivot = scene.getTransformNodeByName("toxic-vm-gun-pivot");
    const batPivot = scene.getTransformNodeByName("toxic-vm-bat-pivot");
    expect(gunPivot).not.toBeNull();
    expect(batPivot).not.toBeNull();

    // 1. All 7 firearm viewmodels activate cleanly, including procedural thumper-gl & break-action reloads
    const allFirearms: readonly WeaponId[] = [
      "assault-rifle",
      "holo-shotgun",
      "keris-smg",
      "mk110-sniper",
      "casull-revolver",
      "flamethrower",
      "thumper-gl",
    ];
    for (const weapon of allFirearms) {
      sim.player.activeWeapon = weapon;
      sim.player.adsBlend = 0;
      sim.player.reloadingSec = 0;
      sim.player.fireCooldownSec = 0.08;
      sim.player.recoilKick = 0.65;
      renderer.sync(sim, 1 / 60, createZeroMotion());
      expect(gunPivot?.isEnabled()).toBe(true);
      expect(scene.getTransformNodeByName(`vm-slot-${weapon}`)?.isEnabled()).toBe(true);

      // Exercise reload animation & casing/mag hooks for every firearm
      sim.player.reloadDurationSec = 1.6;
      sim.player.reloadingSec = 0.8;
      renderer.sync(sim, 1 / 60, createZeroMotion());
      renderer.spawnShellCasing(weapon);
      renderer.spawnDroppedMag(weapon);
    }

    // Single-mesh holo-shotgun (no legacy ShotgunPumpForend/ShotgunReloadShell sub-meshes) animates post-shot pump & reload cleanly
    sim.player.activeWeapon = "holo-shotgun";
    sim.player.reloadingSec = 0;
    sim.player.fireCooldownSec = 0.36;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(gunPivot?.isEnabled()).toBe(true);
    sim.player.fireCooldownSec = 0;
    sim.player.reloadingSec = 0.6;
    sim.player.reloadDurationSec = 1.2;
    sim.player.shotgunReloadPhase = "pump";
    sim.player.shotgunPhaseElapsedSec = 0.22;
    sim.player.shotgunPhaseDurationSec = 0.45;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(Math.abs(gunPivot?.rotation.z ?? 0)).toBeGreaterThan(0.01);
    sim.player.shotgunReloadPhase = "none";
    sim.player.reloadingSec = 0;
    sim.player.fireCooldownSec = 0;

    // 2. MK110 Sniper hides 1P gunRigPivot & muzzle flash cleanly and enables the 3D optical ADS scope housing
    const adsScopeRoot = scene.getTransformNodeByName("vm-sniper-ads-scope-root");
    expect(adsScopeRoot).not.toBeNull();
    expect(adsScopeRoot?.isEnabled()).toBe(false);
    sim.player.activeWeapon = "mk110-sniper";
    sim.player.adsBlend = 1;
    sim.player.recoilKick = 0.5;
    sim.player.fireCooldownSec = 0.1;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(gunPivot?.isEnabled()).toBe(false);
    expect(adsScopeRoot?.isEnabled()).toBe(true);
    expect(adsScopeRoot?.scaling.x ?? 0).toBeGreaterThan(0.05);
    expect(scene.getTransformNodeByName("vm-muzzle-node")?.isEnabled()).toBe(false);

    // Dropping out of ADS restores the 1P sniper mesh and hides the 3D scope housing immediately
    sim.player.adsBlend = 0;
    for (let i = 0; i < 20; i += 1) {
      renderer.sync(sim, 1 / 60, createZeroMotion());
    }
    expect(gunPivot?.isEnabled()).toBe(true);
    expect(adsScopeRoot?.isEnabled()).toBe(false);

    // 3. All 3 melee viewmodels toggle under batRigPivot based on equippedMelee
    const allMelees = ["wonderboy-bat", "katana", "fire-axe"] as const;
    for (const meleeId of allMelees) {
      sim.player.equippedMelee = meleeId;
      sim.player.meleeSwingSec = 0.18;
      renderer.sync(sim, 1 / 60, createZeroMotion());
      expect(batPivot?.isEnabled()).toBe(true);
      for (const other of allMelees) {
        expect(scene.getTransformNodeByName(`vm-slot-${other}`)?.isEnabled()).toBe(
          other === meleeId,
        );
      }
    }
    sim.player.meleeSwingSec = 0;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(batPivot?.isEnabled()).toBe(false);

    // 4. All 3 offhand throwables activate their distinct offhand rigs during throw
    const fragRoot = scene.getTransformNodeByName("toxic-vm-offhand-grenade-root");
    const molotovRoot = scene.getTransformNodeByName("toxic-vm-offhand-molotov-root");
    const baitRoot = scene.getTransformNodeByName("toxic-vm-offhand-bait-root");
    expect(fragRoot).not.toBeNull();
    expect(molotovRoot).not.toBeNull();
    expect(baitRoot).not.toBeNull();

    sim.player.equippedThrowable = "frag";
    sim.player.grenadeThrowTimerSec = 0.49;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(fragRoot?.isEnabled()).toBe(true);
    expect(molotovRoot?.isEnabled()).toBe(false);
    expect(baitRoot?.isEnabled()).toBe(false);

    sim.player.equippedThrowable = "molotov";
    sim.player.grenadeThrowTimerSec = 0.49;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(fragRoot?.isEnabled()).toBe(false);
    expect(molotovRoot?.isEnabled()).toBe(true);
    expect(baitRoot?.isEnabled()).toBe(false);

    sim.player.equippedThrowable = "bait-grenade";
    sim.player.grenadeThrowTimerSec = 0.49;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(fragRoot?.isEnabled()).toBe(false);
    expect(molotovRoot?.isEnabled()).toBe(false);
    expect(baitRoot?.isEnabled()).toBe(true);

    sim.player.grenadeThrowTimerSec = 0;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(fragRoot?.isEnabled()).toBe(false);
    expect(molotovRoot?.isEnabled()).toBe(false);
    expect(baitRoot?.isEnabled()).toBe(false);

    // Zero resource leaks after exercising all 7 guns, 3 melees, sniper scope, and 3 throwables
    renderer.dispose();
    expect(scene.meshes.length).toBe(baselineCounts.meshes);
    expect(scene.materials.length).toBe(baselineCounts.materials);
    expect(scene.textures.length).toBe(baselineCounts.textures);
    expect(scene.transformNodes.length).toBe(baselineCounts.nodes);
  });

  it("consolidates same-material viewmodel subparts & crossed muzzle plumes for idle/firing draw reduction while preserving reload/throw animations and zero leaks", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("merge-cam", new Vector3(0, 4.1, -70), scene);
    camera.rotation.set(0, 0, 0);

    const mockLoader: ModelContainerLoader = (url, targetScene) => {
      const urlStr = typeof url === "string" ? url : "";
      const container = new AssetContainer(targetScene);
      const root = new TransformNode(`mock-merge-root-${urlStr}`, targetScene);
      container.transformNodes.push(root);

      const getMat = (name: string): StandardMaterial => {
        const found = container.materials.find((m) => m.name === name);
        if (found instanceof StandardMaterial) {
          return found;
        }
        const mat = new StandardMaterial(name, targetScene);
        targetScene.removeMaterial(mat);
        container.materials.push(mat);
        return mat;
      };

      const addBox = (name: string, matName: string, parentNode: TransformNode = root): void => {
        const mesh = CreateBox(name, { size: 0.05 }, targetScene);
        mesh.parent = parentNode;
        mesh.material = getMat(matName);
        targetScene.removeMesh(mesh);
        container.meshes.push(mesh);
      };

      if (urlStr.includes("assault-rifle")) {
        addBox("ARReceiverAndOptic", "ARMatteGunmetal");
        addBox("ARChargingHandle", "ARMatteGunmetal");
        addBox("ARSteelHardware", "ARTacticalSteel");
        addBox("ARBoltCarrier", "ARTacticalSteel");
        addBox("ARPolymerParts", "ARPolymerGrip");
        addBox("ARMagazine", "ARPolymerGrip");
        addBox("AROrangeHandguard", "ARSafetyOrange");
      } else if (urlStr.includes("tactical-hands")) {
        const handL = new TransformNode("HandLeft", targetScene);
        handL.parent = root;
        targetScene.removeTransformNode(handL);
        container.transformNodes.push(handL);

        const handR = new TransformNode("HandRight", targetScene);
        handR.parent = root;
        targetScene.removeTransformNode(handR);
        container.transformNodes.push(handR);

        for (let m = 0; m < 6; m += 1) {
          addBox(`HandLeft_primitive${String(m)}`, `HandsMat${String(m)}`, handL);
          addBox(`HandRight_primitive${String(m)}`, `HandsMat${String(m)}`, handR);
        }
      } else {
        addBox("GenericPart", "GenericMat");
      }

      targetScene.removeTransformNode(root);
      return Promise.resolve(container);
    };

    const catalog = new ToxicModelCatalog(scene, { autoLoad: false, loader: mockLoader });
    const baselineCounts = {
      meshes: scene.meshes.length,
      materials: scene.materials.length,
      textures: scene.textures.length,
      nodes: scene.transformNodes.length,
    };
    const renderer = new ToxicViewmodelRenderer(scene, camera, catalog);
    cleanups.push(() => {
      catalog.dispose();
      scene.dispose();
      engine.dispose();
    });

    // Crossed muzzle flash plumes are merged into plumeH (8 verts / 12 indices) with plumeV hidden (0 draws)
    const plumeH = scene.getMeshByName("vm-muzzle-plume-h");
    const plumeV = scene.getMeshByName("vm-muzzle-plume-v");
    expect(plumeH?.getTotalVertices()).toBe(8);
    expect(plumeH?.getTotalIndices()).toBe(12);
    expect(plumeH?.isVisible).toBe(true);
    expect(plumeV?.isVisible).toBe(false);

    // Thumper procedural steel breech + barrel are merged into 1 draw
    expect(scene.getMeshByName("vm-gl-steel-merged")).not.toBeNull();
    expect(scene.getMeshByName("vm-gl-breech")).toBeNull();
    expect(scene.getMeshByName("vm-gl-barrel")).toBeNull();

    await catalog.loadProgressive();
    renderer.rebuildFromModels();

    const sim = createTestSim({ mode: "playing" });
    sim.player.activeWeapon = "assault-rifle";
    sim.player.fireCooldownSec = 0.08;
    sim.player.recoilKick = 0.65;
    renderer.sync(sim, 1 / 60, createZeroMotion());

    // Merged plumeH scales Z symmetrically with Y during gunfire pulse
    expect(plumeH?.scaling.z).toBeCloseTo(plumeH?.scaling.y ?? 0, 5);

    const countVisibleDraws = (rootName: string): number => {
      const node = scene.getTransformNodeByName(rootName);
      if (!node) return 0;
      return node.getChildMeshes(false).filter((m) => m.isEnabled() && m.isVisible).length;
    };

    // Idle/firing: 12 hand primitives consolidate to 6 draws (-6); 7 AR meshes consolidate to 4 draws (-3)
    expect(countVisibleDraws("vm-tactical-hands_root")).toBe(6);
    expect(countVisibleDraws("vm-assault-rifle_root")).toBe(4);

    // During AR reload: merged idle meshes deactivate so articulated subparts & HandLeft animate freely
    sim.player.reloadDurationSec = 1.6;
    sim.player.reloadingSec = 1.1;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(countVisibleDraws("vm-tactical-hands_root")).toBe(12);
    expect(countVisibleDraws("vm-assault-rifle_root")).toBe(7);

    // Completing reload restores idle merged consolidation automatically
    sim.player.reloadingSec = 0;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(countVisibleDraws("vm-tactical-hands_root")).toBe(6);
    expect(countVisibleDraws("vm-assault-rifle_root")).toBe(4);

    // Grenade throw splits hands so gun HandLeft hides cleanly, then restores merged hands when idle
    sim.player.grenadeThrowTimerSec = 0.35;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(countVisibleDraws("vm-tactical-hands_root")).toBe(6); // Only HandRight (6 prims) visible while HandLeft disabled
    sim.player.grenadeThrowTimerSec = 0;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(countVisibleDraws("vm-tactical-hands_root")).toBe(6);

    // Dispose cleans up all merged idle meshes with zero leaks (mock catalog materials clear on catalog.dispose)
    renderer.dispose();
    expect(scene.meshes.length).toBe(baselineCounts.meshes);
    expect(scene.textures.length).toBe(baselineCounts.textures);
    expect(scene.transformNodes.length).toBe(baselineCounts.nodes);
    catalog.dispose();
    expect(scene.materials.length).toBe(baselineCounts.materials);
  });

  it("handles single-mesh organic Hunyuan3D assault-rifle and vm-smg without legacy sub-parts across ADS, recoil, and reload", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("single-mesh-vm-cam", new Vector3(0, 4.1, -70), scene);
    camera.rotation.set(0, 0, 0);

    const singleMeshLoader: ModelContainerLoader = (url, targetScene) => {
      const container = new AssetContainer(targetScene);
      const root = new TransformNode(
        `single-root-${typeof url === "string" ? url : "buf"}`,
        targetScene,
      );
      container.transformNodes.push(root);
      const mesh = CreateBox("SingleOrganicWeaponMesh", { size: 0.08 }, targetScene);
      mesh.parent = root;
      targetScene.removeMesh(mesh);
      container.meshes.push(mesh);
      targetScene.removeTransformNode(root);
      return Promise.resolve(container);
    };

    const catalog = new ToxicModelCatalog(scene, { autoLoad: false, loader: singleMeshLoader });
    const renderer = new ToxicViewmodelRenderer(scene, camera, catalog);
    cleanups.push(() => {
      renderer.dispose();
      catalog.dispose();
      scene.dispose();
      engine.dispose();
    });

    await catalog.loadProgressive({ batchSize: 55 });
    renderer.rebuildFromModels();

    const gunPivot = scene.getTransformNodeByName("toxic-vm-gun-pivot");
    const sim = createTestSim({ mode: "playing" });

    for (const weapon of ["assault-rifle", "keris-smg"] as const) {
      sim.player.activeWeapon = weapon;
      sim.player.adsBlend = 0;
      sim.player.reloadingSec = 0;
      sim.player.recoilKick = 0.7;
      sim.player.fireCooldownSec = 0.08;
      renderer.sync(sim, 1 / 60, createZeroMotion({ lookDeltaYaw: 0.04 }));
      expect(Number.isFinite(gunPivot?.position.z ?? Number.NaN)).toBe(true);

      sim.player.adsBlend = 1;
      sim.player.recoilKick = 0;
      sim.player.reloadDurationSec = 1.6;
      sim.player.reloadingSec = 0.8;
      renderer.sync(sim, 1 / 60, createZeroMotion());
      expect(Number.isFinite(gunPivot?.rotation.z ?? Number.NaN)).toBe(true);
    }
  });

  it("unconditionally hides shotgun reload shells when reload is interrupted into grenade throw or skill cast", async () => {
    // 1. GLB ShotgunReloadShell interrupted directly into grenadeActive & skillCastActive
    const { engine, scene, catalog, renderer } = createRig({ withMockModels: true });
    cleanups.push(() => {
      renderer.dispose();
      catalog.dispose();
      scene.dispose();
      engine.dispose();
    });

    await catalog.loadProgressive();
    renderer.rebuildFromModels();

    const sgShell = scene.meshes.find((m) => m.name.endsWith("_ShotgunReloadShell"));
    const handLeft = scene.meshes.find((m) => m.name === "vm-tactical-hands_HandLeft");
    expect(sgShell).toBeDefined();
    expect(handLeft).toBeDefined();

    const sim = createTestSim({ mode: "playing", classId: "strike" });
    sim.player.activeWeapon = "holo-shotgun";
    sim.player.reloadDurationSec = 1.6;
    sim.player.reloadingSec = 1.0;
    sim.player.shotgunReloadPhase = "shell";
    sim.player.shotgunPhaseDurationSec = 0.44;
    sim.player.shotgunPhaseElapsedSec = 0.2;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(sgShell?.isEnabled()).toBe(true);
    expect(sgShell?.scaling.x).toBeCloseTo(1.15, 4);

    // Interrupt shotgun reload directly into a grenade throw -> shell hides & unscales immediately while HandLeft hides for offhand throw
    sim.player.reloadingSec = 0;
    sim.player.shotgunReloadPhase = "none";
    sim.player.grenadeThrowTimerSec = 0.35;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(sgShell?.isEnabled()).toBe(false);
    expect(sgShell?.scaling.x).toBeCloseTo(1, 4);
    expect(handLeft?.isEnabled()).toBe(false);

    // Re-enter shell phase, then interrupt directly into a class skill cast -> shell hides & unscales immediately
    sim.player.grenadeThrowTimerSec = 0;
    sim.player.reloadingSec = 1.0;
    sim.player.shotgunReloadPhase = "shell";
    sim.player.shotgunPhaseElapsedSec = 0.2;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(sgShell?.isEnabled()).toBe(true);

    sim.player.reloadingSec = 0;
    sim.player.shotgunReloadPhase = "none";
    sim.player.skillCastDurationSec = 0.42;
    sim.player.skillCastTimerSec = 0.28;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(sgShell?.isEnabled()).toBe(false);
    expect(sgShell?.scaling.x).toBeCloseTo(1, 4);
    expect(handLeft?.isEnabled()).toBe(false);

    // 2. Procedural fallback shell also hides & unscales unconditionally on grenade/skill interrupt
    const fbRig = createRig({ withMockModels: false });
    cleanups.push(() => {
      fbRig.renderer.dispose();
      fbRig.catalog.dispose();
      fbRig.scene.dispose();
      fbRig.engine.dispose();
    });
    const fbSim = createTestSim({ mode: "playing", classId: "medic" });
    fbSim.player.activeWeapon = "holo-shotgun";
    fbSim.player.reloadDurationSec = 1.6;
    fbSim.player.reloadingSec = 1.0;
    fbSim.player.shotgunReloadPhase = "shell";
    fbSim.player.shotgunPhaseDurationSec = 0.44;
    fbSim.player.shotgunPhaseElapsedSec = 0.2;
    fbRig.renderer.sync(fbSim, 1 / 60, createZeroMotion());
    const fbShellRoot = fbRig.scene.getTransformNodeByName("vm-sg-fallback-shell-root");
    expect(fbShellRoot?.isEnabled()).toBe(true);
    expect(fbShellRoot?.scaling.x).toBeCloseTo(1.15, 4);

    fbSim.player.reloadingSec = 0;
    fbSim.player.shotgunReloadPhase = "none";
    fbSim.player.grenadeThrowTimerSec = 0.35;
    fbRig.renderer.sync(fbSim, 1 / 60, createZeroMotion());
    expect(fbShellRoot?.isEnabled()).toBe(false);
    expect(fbShellRoot?.scaling.x).toBeCloseTo(1, 4);
  });

  it("requires exact or delimiter-prefixed (_ or .) suffix matches when capturing weapon sub-parts", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("suffix-cam", new Vector3(0, 4.1, -70), scene);
    camera.rotation.set(0, 0, 0);

    const suffixLoader: ModelContainerLoader = (url, targetScene) => {
      const urlStr = typeof url === "string" ? url : "";
      const container = new AssetContainer(targetScene);
      const root = new TransformNode(`suffix-root-${urlStr}`, targetScene);
      container.transformNodes.push(root);

      const addBox = (name: string): void => {
        const mesh = CreateBox(name, { size: 0.05 }, targetScene);
        mesh.parent = root;
        targetScene.removeMesh(mesh);
        container.meshes.push(mesh);
      };

      if (urlStr.includes("assault-rifle")) {
        // Non-delimiter decoy MUST be ignored; dot-delimited sub-part MUST be captured
        addBox("DecoyARMagazine");
        addBox("Sub.ARMagazine");
        addBox("DecoyARChargingHandle");
      } else if (urlStr.includes("holo-shotgun")) {
        // Non-delimiter decoy MUST NOT be captured as ShotgunReloadShell
        addBox("FakeShotgunReloadShell");
        addBox("ShotgunBody");
      } else {
        addBox("GenericPart");
      }

      targetScene.removeTransformNode(root);
      return Promise.resolve(container);
    };

    const catalog = new ToxicModelCatalog(scene, { autoLoad: false, loader: suffixLoader });
    const renderer = new ToxicViewmodelRenderer(scene, camera, catalog);
    cleanups.push(() => {
      renderer.dispose();
      catalog.dispose();
      scene.dispose();
      engine.dispose();
    });

    await catalog.loadProgressive({ batchSize: 55 });
    renderer.rebuildFromModels();

    const decoyMag = scene.meshes.find((m) => m.name.endsWith("DecoyARMagazine"));
    const realDotMag = scene.meshes.find((m) => m.name.endsWith("Sub.ARMagazine"));
    const decoyCharge = scene.meshes.find((m) => m.name.endsWith("DecoyARChargingHandle"));
    const fakeShell = scene.meshes.find((m) => m.name.endsWith("FakeShotgunReloadShell"));
    expect(decoyMag).toBeDefined();
    expect(realDotMag).toBeDefined();
    expect(decoyCharge).toBeDefined();
    expect(fakeShell).toBeDefined();
    // FakeShotgunReloadShell was NOT treated as ShotgunReloadShell so its own enabled flag stays true at rest
    expect(fakeShell?.isEnabled(false)).toBe(true);

    const sim = createTestSim({ mode: "playing" });
    sim.player.activeWeapon = "assault-rifle";
    sim.player.reloadDurationSec = 1.85;
    sim.player.reloadingSec = 1.85 * (1 - 0.34);
    renderer.sync(sim, 1 / 60, createZeroMotion());

    // Dot-delimited Sub.ARMagazine animated downward, while non-delimiter DecoyARMagazine stayed untouched
    expect(realDotMag?.position.y ?? 0).toBeLessThan(-0.12);
    expect(decoyMag?.position.y ?? 0).toBeCloseTo(0, 5);

    sim.player.reloadingSec = 1.85 * (1 - 0.85);
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(decoyCharge?.position.z ?? 0).toBeCloseTo(0, 5);

    // Equipping holo-shotgun leaves FakeShotgunReloadShell enabled and uses fallback shell on reload
    sim.player.activeWeapon = "holo-shotgun";
    sim.player.reloadingSec = 0;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(fakeShell?.isEnabled()).toBe(true);
    sim.player.reloadingSec = 1.0;
    sim.player.shotgunReloadPhase = "shell";
    sim.player.shotgunPhaseDurationSec = 0.44;
    sim.player.shotgunPhaseElapsedSec = 0.2;
    renderer.sync(sim, 1 / 60, createZeroMotion());
    expect(scene.getTransformNodeByName("vm-sg-fallback-shell-root")?.isEnabled()).toBe(true);
  });

  describe("sights, reloads and hands", () => {
    async function createLoadedRig(): Promise<
      ReturnType<typeof createRig> & {
        sim: MutableTestSim;
        part: (suffix: string) => AbstractMesh;
        reloadAt: (weapon: WeaponId, progress: number) => void;
      }
    > {
      const rig = createRig({ withMockModels: true });
      cleanups.push(() => {
        rig.renderer.dispose();
        rig.catalog.dispose();
        rig.scene.dispose();
        rig.engine.dispose();
      });
      await rig.catalog.loadProgressive();
      rig.renderer.rebuildFromModels();
      const sim = createTestSim();
      return {
        ...rig,
        sim,
        part: (suffix) => {
          const found = rig.scene.meshes.find((m) => m.name.endsWith(`_${suffix}`));
          if (!found) {
            throw new Error(`Missing part ${suffix}`);
          }
          return found;
        },
        reloadAt: (weapon, progress) => {
          sim.player.activeWeapon = weapon;
          sim.player.reloadDurationSec = 1.6;
          sim.player.reloadingSec = 1.6 * (1 - progress);
          rig.renderer.sync(sim, 1 / 60, createZeroMotion());
        },
      };
    }

    const SIGHTS: readonly (readonly [WeaponId, string])[] = [
      ["assault-rifle", "vm-ar-holo-reticle"],
      ["holo-shotgun", "vm-sg-holo-reticle"],
      ["keris-smg", "vm-smg-holo-reticle"],
      ["flamethrower", "vm-fl-holo-reticle"],
      ["casull-revolver", "vm-rev-dot-reticle"],
      ["thumper-gl", "vm-gl-ladder-reticle"],
    ];

    it("shows a reticle on the true line of fire for every gun in ADS, at rest and while the camera kicks", async () => {
      const { scene, camera, renderer, sim } = await createLoadedRig();
      for (const [weapon, reticleName] of SIGHTS) {
        const reticle = scene.getMeshByName(reticleName);
        if (!reticle) {
          throw new Error(`Missing reticle ${reticleName}`);
        }
        sim.player.activeWeapon = weapon;
        sim.player.adsBlend = 0;
        for (let i = 0; i < 30; i += 1) {
          renderer.sync(sim, 1 / 60, createZeroMotion());
        }
        expect(reticle.visibility).toBeLessThan(0.05);

        sim.player.adsBlend = 1;
        // Second pass: the camera is pitched up by recoil, the shots are not
        for (const cameraKick of [0, -0.012]) {
          camera.rotation.x = sim.player.pitch + cameraKick;
          for (let i = 0; i < 60; i += 1) {
            renderer.sync(sim, 1 / 60, createZeroMotion());
          }
          expect(reticle.isEnabled()).toBe(true);
          expect(reticle.visibility).toBeGreaterThan(0.6);
          camera.computeWorldMatrix();
          const at = reticle.computeWorldMatrix(true).getTranslation();
          const dx = at.x - camera.position.x;
          const dy = at.y - camera.position.y;
          const dz = at.z - camera.position.z;
          // Player aims along +Z, level
          expect(dz).toBeGreaterThan(0.1);
          expect(Math.abs(Math.atan2(dx, dz))).toBeLessThan(0.0015);
          expect(Math.abs(Math.atan2(dy, dz))).toBeLessThan(0.0015);
        }
        camera.rotation.x = 0;
      }
    });

    it("tells the HUD exactly which guns bring their own reticle", () => {
      expect(SIGHTS.map(([weapon]) => weapon).sort()).toEqual(
        [...WEAPONS_WITH_SIGHT_RETICLE].sort(),
      );
    });

    it("burns as far as the flamethrower does damage, along the crosshair", () => {
      const { engine, scene, camera, catalog, renderer } = createRig();
      cleanups.push(() => {
        renderer.dispose();
        catalog.dispose();
        scene.dispose();
        engine.dispose();
      });
      camera.position.set(0, 60, 0);
      camera.rotation.set(0, 0, 0);
      const sim = createTestSim();
      sim.player.activeWeapon = "flamethrower";
      sim.player.fireCooldownSec = 0.05;
      sim.player.recoilKick = 0.25;
      for (let i = 0; i < 90; i += 1) {
        sim.visualTimeSec += 1 / 60;
        renderer.sync(sim, 1 / 60, createZeroMotion());
      }
      const puffs = scene.getMeshByName("vm-flame-puff-proto") as Mesh;
      const at = puffs.thinInstanceGetWorldMatrices().slice(0, puffs.thinInstanceCount);
      const reach = Math.max(...at.map((m) => m.getTranslation().z));
      const range = WEAPON_SPECS.flamethrower.range;
      expect(reach).toBeGreaterThan(range * 0.9);
      expect(reach).toBeLessThan(range * 1.15);
      // No holes: every metre of the stream has a tongue in it
      for (let z = 2; z < range * 0.85; z += 1) {
        const near = at.filter((m) => Math.abs(m.getTranslation().z - z) < 0.75);
        expect(near.length, `at ${String(z)} m`).toBeGreaterThan(0);
        const mean = near.reduce((sum, m) => sum + m.getTranslation().y - 60, 0) / near.length;
        expect(Math.abs(mean) / z, `at ${String(z)} m`).toBeLessThan(0.12);
      }
    });

    it("marks where the simulated 40 mm round really is at each ladder range", () => {
      const sim = new SludgeSquadSimulation();
      sim.startMission("operator");
      sim.setPlayerPose(0, -60, 0, 0);
      sim.setActiveWeapon("thumper-gl");
      const fire: SimInputFrame = {
        moveX: 0,
        moveY: 0,
        aimDeltaYaw: 0,
        aimDeltaPitch: 0,
        fireHeld: true,
        adsHeld: true,
        sprintHeld: false,
        winchHeld: false,
        jumpPressed: false,
        meleePressed: false,
        interactOrReloadPressed: false,
        interactOrReloadHeld: false,
        cycleWeaponPressed: false,
        selectWeapon: null,
        grenadePressed: false,
        skillPressed: false,
        empPressed: false,
      };
      // Bring the sight fully up before firing
      for (let i = 0; i < 60; i += 1) {
        sim.step(1 / 60, { ...fire, fireHeld: false });
      }
      expect(sim.player.adsBlend).toBeCloseTo(1, 3);
      let farthestM = 0;
      for (let i = 0; i < 150; i += 1) {
        sim.step(1 / 60, fire);
        const round = sim.projectiles.find((p) => p.kind === "thumper");
        if (!round) {
          if (farthestM > 0) {
            break;
          }
          continue;
        }
        const forwardM = round.z - sim.player.z;
        if (forwardM < 5) {
          continue;
        }
        farthestM = Math.max(farthestM, forwardM);
        const heightM = round.y - (sim.player.y + PLAYER_EYE_HEIGHT);
        const errorRad = Math.atan2(heightM, forwardM) - thumperImpactAngleRad(forwardM);
        expect(Math.abs(errorRad), `at ${forwardM.toFixed(1)} m`).toBeLessThan(0.002);
      }
      expect(farthestM).toBeGreaterThan(15);
    });

    it("works the shotgun pump and rifle bolt from weaponCycleRatio and throws the held case mid-stroke", async () => {
      const { scene, renderer, sim, part } = await createLoadedRig();
      const cases = [
        ["holo-shotgun", "ShotgunPumpForend", "vm-shell-sg-", 0.08],
        ["mk110-sniper", "Mk110Bolt", "vm-shell-ar-", 0.04],
      ] as const;
      for (const [weapon, partName, shellPrefix, minTravel] of cases) {
        const moving = part(partName);
        const restZ = moving.position.z;
        sim.player.activeWeapon = weapon;
        renderer.sync(sim, 1 / 60);
        const before = getEnabledMeshesByPrefix(scene, shellPrefix).length;

        // The shot itself neither moves the action nor ejects anything
        renderer.spawnShellCasing(weapon);
        sim.player.fireCooldownSec = 0.5;
        renderer.sync(sim, 1 / 60);
        expect(moving.position.z).toBeCloseTo(restZ, 6);
        expect(getEnabledMeshesByPrefix(scene, shellPrefix)).toHaveLength(before);

        let maxTravel = 0;
        let ejectedAt = -1;
        for (let ratio = 0.05; ratio < 1; ratio += 0.05) {
          sim.player.weaponCycleRatio = ratio;
          renderer.sync(sim, 1 / 60);
          maxTravel = Math.max(maxTravel, restZ - moving.position.z);
          if (ejectedAt < 0 && getEnabledMeshesByPrefix(scene, shellPrefix).length > before) {
            ejectedAt = ratio;
          }
        }
        expect(maxTravel).toBeGreaterThan(minTravel);
        expect(ejectedAt).toBeGreaterThan(0.3);
        expect(ejectedAt).toBeLessThan(0.6);

        sim.player.weaponCycleRatio = 0;
        sim.player.fireCooldownSec = 0;
        renderer.sync(sim, 1 / 60);
        expect(moving.position.z).toBeCloseTo(restZ, 6);
        expect(getEnabledMeshesByPrefix(scene, shellPrefix)).toHaveLength(before + 1);
      }
    });

    it("takes each magazine out at its cue, brings a fresh one back and seats it on mag-in", async () => {
      const { part, reloadAt, renderer, sim } = await createLoadedRig();
      const magazines = [
        ["keris-smg", "SmgMagazine", 0.2, 0.28],
        ["mk110-sniper", "Mk110Magazine", 0.2, 0.28],
        ["assault-rifle", "ARMagazine", 0.34, 0.37],
      ] as const;
      for (const [weapon, name, outP, goneP] of magazines) {
        const mag = part(name);
        const restY = mag.position.y;
        reloadAt(weapon, outP);
        expect(mag.isEnabled()).toBe(true);
        expect(mag.position.y).toBeLessThan(restY - 0.03);
        reloadAt(weapon, goneP);
        expect(mag.isEnabled()).toBe(false);
        reloadAt(weapon, 0.5);
        expect(mag.isEnabled()).toBe(true);
        expect(mag.position.y).toBeLessThan(restY - 0.02);
        reloadAt(weapon, 0.58);
        expect(mag.position.y).toBeCloseTo(restY, 4);

        // Cancelled half way: the magazine must be back in the gun
        reloadAt(weapon, goneP);
        sim.player.reloadingSec = 0;
        renderer.sync(sim, 1 / 60);
        expect(mag.isEnabled()).toBe(true);
        expect(mag.position.y).toBeCloseTo(restY, 5);
      }
    });

    it("breaks the Thumper open, swaps its shell and closes on the bolt-rack cue", async () => {
      const { part, reloadAt } = await createLoadedRig();
      const barrel = part("ThumperBarrel");
      const shell = part("ThumperShell");
      reloadAt("thumper-gl", 0.26);
      expect(barrel.rotation.x).toBeGreaterThan(0.6);
      expect(shell.isEnabled()).toBe(false);
      reloadAt("thumper-gl", 0.45);
      expect(shell.isEnabled()).toBe(true);
      const outsideZ = shell.position.z;
      reloadAt("thumper-gl", 0.58);
      expect(shell.position.z).toBeCloseTo(-0.012, 4);
      expect(outsideZ).toBeLessThan(shell.position.z - 0.05);
      expect(barrel.rotation.x).toBeGreaterThan(0.6);
      reloadAt("thumper-gl", 0.78);
      expect(barrel.rotation.x).toBeCloseTo(0, 4);
    });

    it("swings the revolver cylinder out to the left, shows the speedloader and closes again", async () => {
      const { part, reloadAt, scene } = await createLoadedRig();
      const cylinder = part("CasullCylinder");
      const loader = scene.getTransformNodeByName("vm-rev-speedloader");
      expect(loader?.isEnabled()).toBe(false);
      reloadAt("casull-revolver", 0.3);
      expect(cylinder.rotation.z).toBeLessThan(-1.5);
      reloadAt("casull-revolver", 0.5);
      expect(loader?.isEnabled()).toBe(true);
      reloadAt("casull-revolver", 0.79);
      expect(cylinder.rotation.z).toBeCloseTo(0, 3);
      expect(loader?.isEnabled()).toBe(false);
    });

    it("drops the weapon's own magazine from where it is in the gun, once per reload", async () => {
      const { part, reloadAt, renderer, scene } = await createLoadedRig();
      const mag = part("SmgMagazine");
      reloadAt("keris-smg", 0.2);
      const from = mag.computeWorldMatrix(true).getTranslation().clone();
      renderer.spawnDroppedMag("keris-smg");
      const dropped = getEnabledMeshesByPrefix(scene, "vm-dropped-mesh-");
      expect(dropped).toHaveLength(1);
      const copy = dropped[0] as Mesh | undefined;
      expect(copy?.geometry).toBe((mag as Mesh).geometry);
      const at = copy?.computeWorldMatrix(true).getTranslation();
      expect(Vector3.Distance(at ?? Vector3.Zero(), from)).toBeLessThan(0.02);

      // The flamethrower hisses twice; only the first one empties the clamps
      reloadAt("flamethrower", 0.22);
      renderer.spawnDroppedMag("flamethrower");
      const afterFirst = getEnabledMeshesByPrefix(scene, "vm-dropped-mesh-").length;
      expect(afterFirst).toBe(3);
      reloadAt("flamethrower", 0.68);
      renderer.spawnDroppedMag("flamethrower");
      expect(getEnabledMeshesByPrefix(scene, "vm-dropped-mesh-")).toHaveLength(afterFirst);
    });

    it("drops nothing, rather than a blank box, when a model has no separate magazine", () => {
      const { engine, scene, catalog, renderer } = createRig();
      cleanups.push(() => {
        renderer.dispose();
        catalog.dispose();
        scene.dispose();
        engine.dispose();
      });
      const before = scene.meshes.filter((m) => m.isEnabled()).length;
      for (const [weapon] of SIGHTS) {
        renderer.spawnDroppedMag(weapon);
      }
      expect(
        scene.meshes.filter((m) => m.name.startsWith("vm-dropped") && m.isEnabled()),
      ).toHaveLength(0);
      // Only the revolver's loose cases may appear
      expect(scene.meshes.filter((m) => m.isEnabled()).length - before).toBeLessThanOrEqual(6);
    });

    it("points the left forearm down out of the picture through every reload and the bolt cycle", async () => {
      const { reloadAt, renderer, sim, scene } = await createLoadedRig();
      const hand = scene.meshes.find((m) => m.name === "vm-tactical-hands_HandLeft");
      if (!hand) {
        throw new Error("Missing left hand");
      }
      // Hand to elbow, in the hand model's space
      const sleeve = new Vector3(0.2, -0.16, -0.32).normalize();
      const drop = (): number =>
        Vector3.TransformNormal(sleeve, hand.computeWorldMatrix(true)).normalize().y;
      // Charging-handle phase: the raised rifles used to carry the sleeve across the screen
      for (const weapon of ["assault-rifle", "keris-smg", "mk110-sniper"] as const) {
        for (const progress of [0.68, 0.72, 0.76]) {
          reloadAt(weapon, progress);
          expect(drop(), `${weapon} at ${progress.toFixed(2)}`).toBeLessThan(-0.9);
        }
      }
      for (const progress of [0.2, 0.32, 0.44, 0.56, 0.68]) {
        reloadAt("thumper-gl", progress);
        expect(drop(), `thumper-gl at ${progress.toFixed(2)}`).toBeLessThan(-0.55);
      }

      sim.player.reloadingSec = 0;
      sim.player.activeWeapon = "mk110-sniper";
      sim.player.weaponCycleRatio = 0.5;
      renderer.sync(sim, 1 / 60, createZeroMotion());
      expect(drop()).toBeLessThan(-0.75);
    });

    it("has every melee weapon in view on the first frame of both swings", async () => {
      const { renderer, sim, scene, camera } = await createLoadedRig();
      const pivot = scene.getTransformNodeByName("toxic-vm-bat-pivot");
      const tanHalfY = Math.tan(camera.fov * 0.5);
      const tanHalfX = tanHalfY * (16 / 9);
      for (const melee of ["wonderboy-bat", "katana", "fire-axe"] as const) {
        sim.player.equippedMelee = melee;
        for (const swingIndex of [0, 1]) {
          sim.player.meleeSwingIndex = swingIndex;
          sim.player.meleeSwingSec = 0.32;
          renderer.sync(sim, 1 / 60, createZeroMotion());
          camera.computeWorldMatrix();
          const middle = Vector3.TransformCoordinates(
            new Vector3(0, 0.3, -0.08),
            pivot?.computeWorldMatrix(true) ?? camera.getWorldMatrix(),
          ).subtract(camera.position);
          expect(middle.z).toBeGreaterThan(0.2);
          expect(Math.abs(middle.x)).toBeLessThan(middle.z * tanHalfX * 0.9);
          expect(Math.abs(middle.y)).toBeLessThan(middle.z * tanHalfY * 0.9);
        }
      }
    });

    it("puts the matching throwable model in the hand", async () => {
      const { renderer, sim, part } = await createLoadedRig();
      const props = [
        ["frag", "FragGrenadeBody"],
        ["molotov", "Molotov"],
        ["bait-grenade", "BaitGrenade"],
      ] as const;
      for (const [kind] of props) {
        sim.player.equippedThrowable = kind;
        sim.player.grenadeThrowTimerSec = 0.495;
        renderer.sync(sim, 1 / 60);
        for (const [otherKind, node] of props) {
          expect(part(node).isEnabled(), `${kind} shows ${node}`).toBe(otherKind === kind);
        }
        sim.player.grenadeThrowTimerSec = 0;
        renderer.sync(sim, 1 / 60);
      }
    });

    it("gives the sniper scope a glass material and compiles late-shown parts during warm-up", async () => {
      const { part, renderer, scene, sim } = await createLoadedRig();
      expect(part("Mk110ScopeGlassMesh").material?.name).toBe("vm-scope-lens");

      renderer.sync(sim, 1 / 60);
      const late = (): boolean[] => [
        scene.getTransformNodeByName("vm-rev-speedloader")?.isEnabled() ?? false,
        getEnabledMeshesByPrefix(scene, "vm-dropped-mesh-").length > 0,
        getEnabledMeshesByPrefix(scene, "vm-shell-sg-").length > 0,
        (scene.getMeshByName("vm-gl-ladder-reticle")?.visibility ?? 0) > 0.5,
        scene.getTransformNodeByName("vm-sniper-ads-scope-root")?.isEnabled() ?? false,
      ];
      expect(late()).toEqual([false, false, false, false, false]);
      renderer.setShaderWarmupActive(true);
      expect(late()).toEqual([true, true, true, true, true]);
      renderer.setShaderWarmupActive(false);
      renderer.sync(sim, 1 / 60);
      expect(late()).toEqual([false, false, false, false, false]);
    });
  });
});
