import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import { HellbreakerArenaBuilder, type ArenaLightsRig } from "./arenaBuilder.ts";
import {
  ARENA_OBSTACLES,
  BASE_FOV_RAD,
  BRAZIER_PLACEMENTS,
  DEFAULT_DIFFICULTY_SLIDERS,
  SENTINEL_SHRINE_POS,
  ZONE_3_BASIN_FLOOR_Y,
} from "./constants.ts";
import { HellbreakerModelCatalog } from "./modelCatalog.ts";
import type { BiomeMood, PlayerState, SimSnapshot } from "./types.ts";

function makePlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    x: 0,
    y: 0,
    z: 41.5,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: Math.PI,
    pitch: 0,
    grounded: true,
    sprinting: false,
    stridePhase: 0,
    moveSpeedNorm: 0,
    hp: 100,
    maxHp: 100,
    armor: 25,
    maxArmor: 50,
    shells: 14,
    maxShells: 18,
    ammo: {
      shells: 14,
      maxShells: 18,
      spikes: 24,
      maxSpikes: 40,
      cells: 60,
      maxCells: 120,
      cores: 8,
      maxCores: 12,
      bfcBolts: 1,
      maxBfcBolts: 2,
    },
    equippedWeapon: "combat-shotgun",
    previousWeapon: "combat-shotgun",
    weaponSwapTimer: 0,
    weaponSwapDuration: 0.36,
    weaponCooldown: 0,
    weaponRecoil: 0,
    acceleratorHeat: 0,
    chainshotCharge: 0,
    chainshotParryCharged: false,
    impalerEmpowered: false,
    equippedMelee: "gauntlet",
    unlockedMelees: ["gauntlet"],
    equippedRune: "ground-fissure",
    runeCooldownTimer: 0,
    autoTurretTimer: 0,
    shieldState: "ready",
    shieldHp: 150,
    maxShieldHp: 150,
    shieldRaiseProgress: 0,
    guardBreakTimer: 0,
    parryWindowTimer: 0,
    parryFlashTimer: 0,
    shieldCharge: {
      active: false,
      timer: 0,
      maxDuration: 0.65,
      targetEnemyId: null,
      dirX: 0,
      dirZ: -1,
      cooldown: 0,
    },
    meleeCharges: 3,
    maxMeleeCharges: 3,
    meleeRechargeProgress: 0,
    meleeComboStep: 0,
    meleeAnimTimer: 0,
    meleeAnimDuration: 0.28,
    gloryStrikeTimer: 0,
    gloryStrikeTargetId: null,
    gloryLockTargetId: null,
    invulnTimer: 0,
    shotgunCooldown: 0,
    shotgunRecoil: 0,
    muzzleFlashTimer: 0,
    hitMarkerTimer: 0,
    killMarkerTimer: 0,
    damageFlashTimer: 0,
    damageDirectionRad: 0,
    cameraFovRad: BASE_FOV_RAD,
    screenShake: 0,
    portraitMood: "neutral",
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<SimSnapshot> = {}): SimSnapshot {
  return {
    worldRevision: 1,
    mode: "playing",
    simMode: "infantry",
    biomeMood: "siege-rain",
    activeZone: "viaduct",
    zoneGate1Open: false,
    zoneGate2Open: false,
    zoneGate1Breachable: false,
    wave: 1,
    totalWaves: 5,
    enemiesRemaining: 5,
    enemiesKilled: 0,
    parriesCount: 0,
    gloryStrikesCount: 0,
    score: 0,
    elapsedSec: 0,
    hitstopTimer: 0,
    slowMoTimer: 0,
    timeScale: 1,
    visualClockSec: 0,
    weaponWheelOpen: false,
    shrineAvailable: false,
    shrineNearPlayer: false,
    purchasedUpgrades: [],
    currencies: {
      gold: 0,
      rubies: 0,
      wraithstones: 0,
      essenceCount: 0,
      lifeSigils: 1,
      maxLifeSigils: 3,
    },
    sliders: DEFAULT_DIFFICULTY_SLIDERS,
    boss: {
      active: false,
      enemyId: null,
      name: "",
      hp: 0,
      maxHp: 0,
      stagger: 0,
      maxStagger: 0,
      phase: 1,
      isTitan: false,
    },
    atlan: {
      active: false,
      hullHp: 300,
      maxHullHp: 300,
      specialCharge: 0,
      maxSpecialCharge: 100,
      comboStep: 0,
      punchAnimTimer: 0,
      dodgeWindowTimer: 0,
      dodgeCooldown: 0,
      stompCooldown: 0,
      finisherReady: false,
      titanId: null,
    },
    activeWaypoint: null,
    brokenObstacleIds: [],
    player: makePlayer(),
    thrownShield: {
      active: false,
      x: 0,
      y: 1.5,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      spinAngle: 0,
      embeddedEnemyId: null,
      embedTimer: 0,
      recalling: false,
      traveledDist: 0,
    },
    enemies: [],
    projectiles: [],
    pickups: [],
    hazards: [],
    ...overrides,
  };
}

function createArenaMockLoader(): ModelContainerLoader {
  return (source, scene) => {
    const srcText = typeof source === "string" ? source : "model";
    const container = new AssetContainer(scene);

    const baseMat = new StandardMaterial(`mock-base-${srcText}`, scene);
    baseMat.diffuseColor = new Color3(0.4, 0.42, 0.45);
    baseMat.maxSimultaneousLights = 6;

    const glowMat = new StandardMaterial(`mock-glow-${srcText}`, scene);
    glowMat.emissiveColor = new Color3(0.95, 0.65, 0.2);

    const body = CreateBox(`Body_${srcText}`, { size: 1 }, scene);
    body.material = baseMat;
    scene.removeMesh(body);
    container.meshes.push(body);

    if (srcText.includes("prop-sentinel-shrine")) {
      const emblem = CreateBox("FloatingEmblem", { size: 0.5 }, scene);
      emblem.position.set(0, 2.0, 0);
      emblem.rotationQuaternion = Quaternion.Identity();
      emblem.material = glowMat;
      scene.removeMesh(emblem);
      container.meshes.push(emblem);
    } else if (srcText.includes("enemy-atlan-titan")) {
      const magma = CreateBox("HellTitan", { size: 4 }, scene);
      magma.material = glowMat;
      scene.removeMesh(magma);
      container.meshes.push(magma);
    }

    scene.removeMaterial(baseMat);
    scene.removeMaterial(glowMat);
    container.materials.push(baseMat, glowMat);
    return Promise.resolve(container);
  };
}

function createLightsRig(scene: Scene): ArenaLightsRig {
  const skyAmbient = new HemisphericLight("test-hemi", new Vector3(0.15, 1, 0.2), scene);
  const stormKey = new DirectionalLight("test-dir", new Vector3(0.26, -0.78, 0.56), scene);
  return { skyAmbient, stormKey };
}

describe("HellbreakerArenaBuilder", () => {
  it("builds connected 3-zone architecture (Viaduct, Courtyard, Sunken -1.2m Pit), 1:1 obstacles, braziers, shrine, skybox, and adds 0 lights", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const lights = createLightsRig(scene);
    const catalog = new HellbreakerModelCatalog(scene);
    const arena = new HellbreakerArenaBuilder(scene, catalog);

    // ArenaBuilder adds zero extra lights beyond the 2-light rig (strictly <= 4)
    expect(scene.lights.length).toBe(2);

    // Every StandardMaterial is either unlit (disableLighting = true) or capped <= 4 lights
    const mats = scene.materials.filter(
      (m): m is StandardMaterial => m instanceof StandardMaterial,
    );
    expect(mats.length).toBeGreaterThan(12);
    for (const mat of mats) {
      if (!mat.disableLighting) {
        expect(mat.maxSimultaneousLights).toBeLessThanOrEqual(4);
      }
    }

    // All 3 zone floors + stepped descent ramp exist, unindexed, frozen & shadow-receiving; flat orange ring removed!
    for (const floorName of [
      "hb-viaduct-floor",
      "hb-courtyard-floor",
      "hb-citadel-ramp",
      "hb-citadel-floor",
      "hb-outer-skirt",
    ]) {
      const mesh = scene.getMeshByName(floorName);
      expect(mesh).toBeInstanceOf(Mesh);
      expect((mesh as Mesh).isUnIndexed).toBe(true);
      expect(mesh?.isWorldMatrixFrozen).toBe(true);
      expect(mesh?.receiveShadows).toBe(true);
    }
    expect(scene.getMeshByName("hb-courtyard-ring")).toBeNull();

    // Zone 3 sunken pit sits at exact ZONE_3_BASIN_FLOOR_Y (-1.2m) with unlit molten lava fissures
    expect(scene.getMeshByName("hb-citadel-floor")?.position.y).toBeCloseTo(
      ZONE_3_BASIN_FLOOR_Y,
      3,
    );
    expect(scene.getMeshByName("hb-citadel-lava-fissure-0")?.position.y).toBeCloseTo(
      ZONE_3_BASIN_FLOOR_Y + 0.015,
      3,
    );
    const lavaMat = scene.getMaterialByName("hb-mat-lava-fissure") as StandardMaterial | null;
    expect(lavaMat?.disableLighting).toBe(true);

    // Glossy rain puddles instanced & frozen
    const puddleMat = scene.getMaterialByName("hb-mat-puddle") as StandardMaterial | null;
    expect(puddleMat?.specularPower).toBe(96);
    expect(scene.getMeshByName("hb-puddle-0")?.isWorldMatrixFrozen).toBe(true);

    // Static same-material walls, obstacles, rubble outcrops, spires & dead siege trees merged into frozen meshes
    for (const mergedName of [
      "hb-zone1-walls-merged",
      "hb-zone1-rubble-merged",
      "hb-zone2-walls-merged",
      "hb-zone2-pillar-merged",
      "hb-zone2-iron-merged",
      "hb-zone2-bronze-merged",
      "hb-zone2-obsidian-merged",
      "hb-zone3-obsidian-merged",
      "hb-zone3-iron-merged",
      "hb-zone3-bronze-merged",
      "hb-spires-merged",
      "hb-env-dead-trees-merged",
    ]) {
      const merged = scene.getMeshByName(mergedName);
      expect(merged).toBeInstanceOf(Mesh);
      expect((merged as Mesh).isUnIndexed).toBe(true);
      expect(merged?.isWorldMatrixFrozen).toBe(true);
      expect((merged as Mesh).getTotalVertices()).toBeGreaterThan(24);
    }

    // Dynamic destructible barricades remain individually toggleable with frozen geometry
    for (const obs of ARENA_OBSTACLES) {
      if (obs.kind === "barricade") {
        const body = scene.getMeshByName(`hb-${obs.id}-body`);
        const iron = scene.getMeshByName(`hb-${obs.id}-iron`);
        expect(body).not.toBeNull();
        expect(body?.isWorldMatrixFrozen).toBe(true);
        expect(iron).not.toBeNull();
        expect(iron?.isWorldMatrixFrozen).toBe(true);
      }
    }

    // All 14 braziers across 3 zones present & grounded cleanly (Zone 3 braziers at -1.2m floor!)
    for (let i = 0; i < BRAZIER_PLACEMENTS.length; i += 1) {
      const flame = scene.getMeshByName(`hb-brazier-flame-outer-${String(i)}`);
      expect(flame).not.toBeNull();
    }
    const lastBrazierFlame = scene.getMeshByName(
      `hb-brazier-flame-outer-${String(BRAZIER_PLACEMENTS.length - 1)}`,
    );
    expect(lastBrazierFlame?.position.y ?? 0).toBeLessThan(2.0);

    // Sentinel Shrine at exact coordinates
    const shrineRoot = scene.getTransformNodeByName("hb-sentinel-shrine-root");
    expect(shrineRoot?.position.x).toBeCloseTo(SENTINEL_SHRINE_POS.x, 3);
    expect(shrineRoot?.position.z).toBeCloseTo(SENTINEL_SHRINE_POS.z, 3);

    // Horizon titan fallback uses unlit disableLighting = true materials
    const horizonMat = scene.getMaterialByName(
      "hb-mat-horizon-silhouette",
    ) as StandardMaterial | null;
    expect(horizonMat?.disableLighting).toBe(true);

    // Sky dome & Hell Rift meshes exempt from fog + circular discs (> 16 vertices)
    expect(scene.getMeshByName("hb-sky-dome")?.applyFog).toBe(false);
    for (const name of [
      "hb-rift-aura",
      "hb-rift-glow",
      "hb-rift-core",
      "hb-rift-rune-ring",
      "hb-rift-outer-ring",
      "hb-rift-pentagram-0",
      "hb-rift-pentagram-4",
    ]) {
      const m = scene.getMeshByName(name);
      expect(m).not.toBeNull();
      expect(m?.applyFog).toBe(false);
    }
    for (const discName of ["hb-rift-aura", "hb-rift-glow", "hb-rift-core"]) {
      const disc = scene.getMeshByName(discName);
      expect(disc).toBeInstanceOf(Mesh);
      expect((disc as Mesh).getTotalVertices()).toBeGreaterThan(16);
    }

    // Title Slayer Diorama starts hidden
    expect(arena.isTitleDioramaVisible()).toBe(false);
    expect(scene.getTransformNodeByName("hb-title-diorama-root")?.isEnabled()).toBe(false);

    // Per-act lighting mood shifts across all 4 BiomeMoods
    const moods: readonly BiomeMood[] = [
      "siege-rain",
      "hell-citadel",
      "boss-acid",
      "atlan-warfront",
    ];
    const seenFogDensities = new Set<number>();
    for (const mood of moods) {
      arena.applyBiomeMood(mood, lights);
      expect(arena.getCurrentBiomeMood()).toBe(mood);
      expect(scene.fogMode).toBe(Scene.FOGMODE_EXP2);
      seenFogDensities.add(scene.fogDensity);
    }
    expect(seenFogDensities.size).toBe(4);
    arena.applyBiomeMood("atlan-warfront", lights);
    expect(arena.getCurrentBiomeMood()).toBe("atlan-warfront");

    arena.dispose();
    catalog.dispose();
    lights.skyAmbient.dispose();
    lights.stormKey.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("toggles Zone Gate 1 (breach glow -> shattered open), Zone Gate 2 (Obsidian Gate), barricades, Title Diorama, and zero per-frame allocs", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new HellbreakerModelCatalog(scene);
    const arena = new HellbreakerArenaBuilder(scene, catalog);

    const meshCountBefore = scene.meshes.length;
    const gate1Root = scene.getTransformNodeByName("hb-zone-gate-1-root");
    const gate1Breach = scene.getTransformNodeByName("hb-zone-gate-1-breach-glow");
    const gate1Shattered = scene.getTransformNodeByName("hb-zone-gate-1-shattered");
    const gate2Root = scene.getTransformNodeByName("hb-zone-gate-2-root");

    expect(gate1Root?.isEnabled()).toBe(true);
    expect(gate1Breach?.isEnabled()).toBe(false);
    expect(gate1Shattered?.isEnabled()).toBe(false);
    expect(gate2Root?.isEnabled()).toBe(true);

    // Wave 1 cleared -> Gate 1 glows breachable
    arena.update(
      0.016,
      makeSnapshot({
        visualClockSec: 1.2,
        zoneGate1Breachable: true,
        zoneGate1Open: false,
        zoneGate2Open: false,
      }),
    );
    expect(arena.isZoneGate1Breachable()).toBe(true);
    expect(arena.isZoneGate1Open()).toBe(false);
    expect(gate1Breach?.isEnabled()).toBe(true);

    // Gate 1 breached -> Iron Siege Gate hides and shattered threshold debris appears
    arena.update(
      0.016,
      makeSnapshot({
        visualClockSec: 2.0,
        activeZone: "courtyard",
        zoneGate1Breachable: true,
        zoneGate1Open: true,
        zoneGate2Open: false,
      }),
    );
    expect(arena.isZoneGate1Open()).toBe(true);
    expect(arena.isZoneGate1Breachable()).toBe(false);
    expect(gate1Root?.isEnabled()).toBe(false);
    expect(gate1Breach?.isEnabled()).toBe(false);
    expect(gate1Shattered?.isEnabled()).toBe(true);
    expect(gate2Root?.isEnabled()).toBe(true);

    // Wave 3 Leader Demon slain -> Gate 2 Obsidian Gate opens into Sunken Boss Pit
    arena.update(
      0.016,
      makeSnapshot({
        visualClockSec: 3.0,
        activeZone: "citadel",
        zoneGate1Open: true,
        zoneGate2Open: true,
      }),
    );
    expect(arena.isZoneGate2Open()).toBe(true);
    expect(gate2Root?.isEnabled()).toBe(false);

    // Title Diorama toggle + animation
    const dioramaRoot = scene.getTransformNodeByName("hb-title-diorama-root");
    arena.setTitleDioramaVisible(true);
    expect(arena.isTitleDioramaVisible()).toBe(true);
    expect(dioramaRoot?.isEnabled()).toBe(true);

    arena.update(0.016, makeSnapshot({ mode: "title", visualClockSec: 1.5 }));
    expect(dioramaRoot?.rotation.y).not.toBeCloseTo(0.24, 3);

    arena.setTitleDioramaVisible(false);
    expect(arena.isTitleDioramaVisible()).toBe(false);
    expect(dioramaRoot?.isEnabled()).toBe(false);

    // Barricade intact -> broken -> restored on new run
    const intactN = scene.getTransformNodeByName("hb-barricade-n-intact");
    const rubbleN = scene.getTransformNodeByName("hb-barricade-n-rubble");
    expect(intactN?.isEnabled()).toBe(true);
    expect(rubbleN?.isEnabled()).toBe(false);

    arena.update(
      0.016,
      makeSnapshot({
        visualClockSec: 2.0,
        brokenObstacleIds: ["barricade-n", "barricade-e"],
        shrineAvailable: true,
        shrineNearPlayer: true,
      }),
    );
    expect(arena.isBarricadeBroken("barricade-n")).toBe(true);
    expect(intactN?.isEnabled()).toBe(false);
    expect(rubbleN?.isEnabled()).toBe(true);

    arena.update(0.016, makeSnapshot({ visualClockSec: 3.0, brokenObstacleIds: [] }));
    expect(arena.isBarricadeBroken("barricade-n")).toBe(false);
    expect(intactN?.isEnabled()).toBe(true);

    // Wave 5 Atlan Climax hides horizon titan backdrop
    const horizonRoot = scene.getTransformNodeByName("hb-horizon-titan-root");
    expect(horizonRoot?.isEnabled()).toBe(true);
    arena.update(0.016, makeSnapshot({ simMode: "atlan", visualClockSec: 4.0 }));
    expect(horizonRoot?.isEnabled()).toBe(false);

    // Zero runtime mesh allocations during update()
    expect(scene.meshes.length).toBe(meshCountBefore);

    arena.dispose();
    arena.dispose();
    expect(() => {
      arena.setTitleDioramaVisible(true);
      arena.update(0.016, makeSnapshot());
    }).not.toThrow();

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("swaps procedural fallbacks to .glb instances on onModelsLoaded with unlit horizon titan silhouettes", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new HellbreakerModelCatalog(scene, { loader: createArenaMockLoader() });
    await catalog.load().promise;

    const arena = new HellbreakerArenaBuilder(scene, catalog);

    expect(scene.getTransformNodeByName("hb-gothic-arches-fallback")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-braziers-fallback")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-sentinel-shrine-fb")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-title-diorama-fb")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-horizon-titan-fb")?.isEnabled()).toBe(false);

    const horizonRoot = scene.getTransformNodeByName("hb-horizon-titan-root");
    const glbMeshes = horizonRoot?.getChildMeshes(false).filter((m) => m.isEnabled()) ?? [];
    expect(glbMeshes.length).toBeGreaterThan(0);
    for (const mesh of glbMeshes) {
      expect(mesh.material).toBeInstanceOf(StandardMaterial);
      expect((mesh.material as StandardMaterial).disableLighting).toBe(true);
    }

    arena.update(0.016, makeSnapshot({ visualClockSec: 2.5, shrineAvailable: true }));
    const emblem = scene
      .getTransformNodeByName("hb-sentinel-shrine-root")
      ?.getChildMeshes(false)
      .find((m) => m.name.includes("FloatingEmblem"));
    expect(emblem).toBeDefined();
    expect(emblem?.rotationQuaternion).toBeNull();
    expect(emblem?.rotation.y).toBeGreaterThan(1);

    arena.onModelsLoaded();

    arena.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("swaps all arena .glb assets reliably across partial staggered async loading and culls occluded zones", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    const baseLoader = createArenaMockLoader();
    const pendingResolvers: (() => void)[] = [];
    const staggeredLoader: ModelContainerLoader = (source, sc) => {
      const srcText = typeof source === "string" ? source : "model";
      // Frame 1: ONLY prop-brazier resolves immediately; all other arena models resolve on Frame 2!
      if (srcText.includes("prop-brazier")) {
        return baseLoader(source, sc);
      }
      return new Promise((resolve, reject) => {
        pendingResolvers.push(() => {
          baseLoader(source, sc).then(resolve, reject);
        });
      });
    };

    const catalog = new HellbreakerModelCatalog(scene, { loader: staggeredLoader });
    const arena = new HellbreakerArenaBuilder(scene, catalog);
    arena.setTitleDioramaVisible(true);

    const loadAllPromise = catalog.load({ concurrency: catalog.getTotalCount() }).promise;
    // Flush microtasks so prop-brazier resolves while remaining 21 models stay pending
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(catalog.getLoadedCount()).toBe(1);
    expect(catalog.isLoaded("prop-brazier")).toBe(true);
    expect(catalog.isLoaded("slayer-diorama")).toBe(false);

    // Frame 1 notification: swaps ONLY prop-brazier; remaining fallbacks remain visible until their .glb loads
    arena.onModelsLoaded();
    expect(scene.getTransformNodeByName("hb-braziers-fallback")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-zone1-braziers-fallback")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-title-diorama-fb")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("hb-sentinel-shrine-fb")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("hb-gothic-arches-fallback")?.isEnabled()).toBe(true);
    const braziersAfterFrame1 = scene.transformNodes.filter((n) =>
      n.name.startsWith("hb-brazier-glb-"),
    ).length;
    expect(braziersAfterFrame1).toBeGreaterThan(0);

    // Frame 2: resolve remaining models (slayer-diorama, shrine, arches, banners, horizon titan)
    for (const release of pendingResolvers) {
      release();
    }
    await loadAllPromise;

    arena.onModelsLoaded();
    // Every arena .glb MUST now be swapped in and its fallback cleanly hidden (no duplicate braziers!)
    expect(scene.getTransformNodeByName("hb-title-diorama-fb")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-sentinel-shrine-fb")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-gothic-arches-fallback")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-zone1-arches-fallback")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-zone3-arches-fallback")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-banner-fb-0")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-horizon-titan-fb")?.isEnabled()).toBe(false);

    const dioramaGlbMeshes =
      scene
        .getTransformNodeByName("hb-title-diorama-root")
        ?.getChildMeshes(false)
        .filter((m) => m.name.includes("hb-diorama-glb") && m.isEnabled()) ?? [];
    expect(dioramaGlbMeshes.length).toBeGreaterThan(0);

    const braziersAfterFrame2 = scene.transformNodes.filter((n) =>
      n.name.startsWith("hb-brazier-glb-"),
    ).length;
    expect(braziersAfterFrame2).toBe(braziersAfterFrame1);

    // Zone-based visibility culling across Viaduct -> Courtyard -> Citadel (Wave 4) -> Warfront (Wave 5)
    const zone1Root = scene.getTransformNodeByName("hb-zone1-root");
    const zone2Root = scene.getTransformNodeByName("hb-zone2-root");
    const zone3Root = scene.getTransformNodeByName("hb-zone3-root");
    const horizonRoot = scene.getTransformNodeByName("hb-horizon-titan-root");

    // Wave 1 (Viaduct): Zone 1 enabled, Zone 3 sunken pit hidden, horizon visible
    arena.update(0.016, makeSnapshot({ activeZone: "viaduct", visualClockSec: 1.0 }));
    expect(zone1Root?.isEnabled()).toBe(true);
    expect(zone2Root?.isEnabled()).toBe(true);
    expect(zone3Root?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("hb-citadel-lava-fissure-0")?.isEnabled()).toBe(false);
    expect(horizonRoot?.isEnabled()).toBe(true);

    // Wave 2/3 (Courtyard): all zones + horizon enabled
    arena.update(0.016, makeSnapshot({ activeZone: "courtyard", visualClockSec: 2.0 }));
    expect(zone1Root?.isEnabled()).toBe(true);
    expect(zone3Root?.isEnabled()).toBe(true);
    expect(horizonRoot?.isEnabled()).toBe(true);

    // Wave 4 Boss Pit (Citadel): Zone 1 props/walls/arches/braziers/banners + horizon titan culled!
    // When player is still on the upper ramp (z = -24 > -27), Zone 2 decorative props remain visible.
    const zone2PropsRoot = scene.getTransformNodeByName("hb-zone2-props-root");
    arena.update(
      0.016,
      makeSnapshot({
        activeZone: "citadel",
        zoneGate1Open: true,
        zoneGate2Open: true,
        visualClockSec: 3.0,
        player: makePlayer({ x: 0, y: -0.4, z: -24 }),
      }),
    );
    expect(zone1Root?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("hb-zone1-walls-merged")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("hb-brazier-flame-outer-0")?.isEnabled()).toBe(false);
    expect(horizonRoot?.isEnabled()).toBe(false);
    expect(zone2PropsRoot?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("hb-sentinel-shrine-root")?.isEnabled()).toBe(true);
    expect(zone3Root?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("hb-citadel-lava-fissure-0")?.isEnabled()).toBe(true);

    // Once player descends into the sunken Boss Pit (z <= -27), Zone 2 decorative props cull cleanly
    // (arches, braziers, banners, Shrine, barricades) while Zone 2's perimeter shell stays visible!
    arena.update(
      0.016,
      makeSnapshot({
        activeZone: "citadel",
        zoneGate1Open: true,
        zoneGate2Open: true,
        visualClockSec: 3.5,
        player: makePlayer({ x: 0, y: ZONE_3_BASIN_FLOOR_Y, z: -31 }),
      }),
    );
    expect(zone2PropsRoot?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-sentinel-shrine-root")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-barricade-n-intact")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("hb-brazier-flame-outer-4")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-arch-glb-4_root")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-banner-glb-4_root")?.isEnabled()).toBe(false);
    // Zone 2 perimeter shell & Zone 3 Boss Pit remain enabled
    expect(zone2Root?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("hb-courtyard-floor")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("hb-zone2-walls-merged")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("hb-zone2-obsidian-merged")?.isEnabled()).toBe(true);
    expect(zone3Root?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("hb-brazier-flame-outer-10")?.isEnabled()).toBe(true);

    // Wave 5 Warfront (Atlan, z <= -27): Zone 1, Zone 2 decorative props & horizon titan remain culled
    arena.update(
      0.016,
      makeSnapshot({
        activeZone: "warfront",
        simMode: "atlan",
        zoneGate1Open: true,
        zoneGate2Open: true,
        visualClockSec: 4.0,
        player: makePlayer({ x: 0, y: ZONE_3_BASIN_FLOOR_Y, z: -33 }),
      }),
    );
    expect(zone1Root?.isEnabled()).toBe(false);
    expect(zone2PropsRoot?.isEnabled()).toBe(false);
    expect(horizonRoot?.isEnabled()).toBe(false);
    expect(zone3Root?.isEnabled()).toBe(true);

    // Returning back to Courtyard re-enables Zone 2 decorative props cleanly
    arena.update(
      0.016,
      makeSnapshot({
        activeZone: "courtyard",
        zoneGate1Open: true,
        zoneGate2Open: true,
        visualClockSec: 4.5,
        player: makePlayer({ x: 0, y: 0, z: -10 }),
      }),
    );
    expect(zone2PropsRoot?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("hb-sentinel-shrine-root")?.isEnabled()).toBe(true);

    arena.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("generates procedural DynamicTextures + bump maps when 2D canvas is available and falls back safely if unavailable", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new HellbreakerModelCatalog(scene);

    const fakeGrad = {
      addColorStop: vi.fn(),
    };
    const fakeCtx = {
      fillStyle: "" as string | typeof fakeGrad,
      strokeStyle: "",
      lineWidth: 1,
      fillRect: vi.fn(),
      clearRect: vi.fn(),
      createRadialGradient: vi.fn(() => fakeGrad),
      createLinearGradient: vi.fn(() => fakeGrad),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      stroke: vi.fn(),
    };
    const fakeCanvas = {
      width: 512,
      height: 512,
      getContext: vi.fn(() => fakeCtx),
    };

    const origDocument = globalThis.document;
    const renderCanvasSpy = vi
      .spyOn(engine, "getRenderingCanvas")
      .mockReturnValue(fakeCanvas as unknown as HTMLCanvasElement);
    vi.stubGlobal("document", {
      createElement: vi.fn(() => ({ ...fakeCanvas })),
    });

    try {
      const lights = createLightsRig(scene);
      const arena = new HellbreakerArenaBuilder(scene, catalog);
      const basaltMat = scene.getMaterialByName("hb-mat-basalt") as StandardMaterial | null;
      const skyMat = scene.getMaterialByName("hb-mat-sky-dome") as StandardMaterial | null;
      const lavaMat = scene.getMaterialByName("hb-mat-lava-fissure") as StandardMaterial | null;
      const riftAuraMat = scene.getMaterialByName(
        "hb-mat-rift-aura-disc",
      ) as StandardMaterial | null;
      const riftGlowMat = scene.getMaterialByName(
        "hb-mat-rift-glow-disc",
      ) as StandardMaterial | null;
      const riftCoreMat = scene.getMaterialByName(
        "hb-mat-rift-core-disc",
      ) as StandardMaterial | null;

      expect(basaltMat?.diffuseTexture).not.toBeNull();
      expect(basaltMat?.bumpTexture).not.toBeNull();
      expect(lavaMat?.emissiveTexture).not.toBeNull();
      expect(lavaMat?.emissiveColor.r).toBe(0);
      expect(lavaMat?.emissiveColor.g).toBe(0);
      expect(lavaMat?.emissiveColor.b).toBe(0);
      expect(skyMat?.emissiveTexture).not.toBeNull();
      expect(skyMat?.emissiveColor.r).toBe(0);
      expect(skyMat?.emissiveColor.g).toBe(0);
      expect(skyMat?.emissiveColor.b).toBe(0);
      expect(fakeCtx.createLinearGradient).toHaveBeenCalled();

      // Update in citadel zone animates molten lava texture level & vOffset without washing out emissiveColor
      arena.update(0.016, makeSnapshot({ activeZone: "citadel", visualClockSec: 2.0 }));
      expect(lavaMat?.emissiveColor.r).toBe(0);

      for (const mat of [riftAuraMat, riftGlowMat, riftCoreMat]) {
        expect(mat?.emissiveTexture).not.toBeNull();
        expect(mat?.opacityTexture).not.toBeNull();
        expect(mat?.emissiveTexture?.hasAlpha).toBe(true);
        expect(mat?.emissiveColor.r).toBe(0);
        expect(mat?.emissiveColor.g).toBe(0);
        expect(mat?.emissiveColor.b).toBe(0);
      }

      const fillCallsBefore = fakeCtx.fillRect.mock.calls.length;
      arena.applyBiomeMood("hell-citadel", lights);
      arena.applyBiomeMood("boss-acid", lights);
      expect(fakeCtx.fillRect.mock.calls.length).toBeGreaterThan(fillCallsBefore);
      expect(skyMat?.emissiveColor.r).toBe(0);

      arena.dispose();
      lights.skyAmbient.dispose();
      lights.stormKey.dispose();
    } finally {
      renderCanvasSpy.mockRestore();
      vi.stubGlobal("document", origDocument);
    }

    const eng2 = new NullEngine();
    const sc2 = new Scene(eng2);
    const cat2 = new HellbreakerModelCatalog(sc2);
    const spy2 = vi
      .spyOn(eng2, "getRenderingCanvas")
      .mockReturnValue(fakeCanvas as unknown as HTMLCanvasElement);
    vi.stubGlobal("document", {
      createElement: vi.fn(() => {
        throw new Error("no 2d canvas");
      }),
    });

    try {
      const arena2 = new HellbreakerArenaBuilder(sc2, cat2);
      const basalt2 = sc2.getMaterialByName("hb-mat-basalt") as StandardMaterial | null;
      expect(basalt2?.diffuseTexture).toBeNull();
      arena2.dispose();
    } finally {
      spy2.mockRestore();
      vi.stubGlobal("document", origDocument);
    }

    catalog.dispose();
    scene.dispose();
    engine.dispose();
    cat2.dispose();
    sc2.dispose();
    eng2.dispose();
  });

  it("plays skeletal Idle look-around on Title Slayer Diorama while keeping skull plinth anchored", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    const idleStartCalls: { loop: boolean; speed: number }[] = [];
    let idleStopCalls = 0;
    const goToFrameCalls: number[] = [];

    const loader: ModelContainerLoader = (source, sc) => {
      const srcText = typeof source === "string" ? source : "model";
      const container = new AssetContainer(sc);
      const box = CreateBox("PraetorArmor", { size: 1 }, sc);
      sc.removeMesh(box);
      container.meshes.push(box);

      if (srcText.includes("slayer-diorama") || srcText.includes("enemy-atlan-titan")) {
        const idle = new AnimationGroup("Idle", sc);
        sc.removeAnimationGroup(idle);
        container.animationGroups.push(idle);
      }

      const origInstantiate = container.instantiateModelsToScene.bind(container);
      container.instantiateModelsToScene = (nameFn, cloneMaterials, options) => {
        const inst = origInstantiate(nameFn, cloneMaterials, options);
        if (srcText.includes("slayer-diorama")) {
          const idleAg = inst.animationGroups[0];
          if (idleAg) {
            vi.spyOn(idleAg, "start").mockImplementation((loop = false, speedRatio = 1) => {
              idleStartCalls.push({ loop, speed: speedRatio });
              return idleAg;
            });
            vi.spyOn(idleAg, "stop").mockImplementation(() => {
              idleStopCalls += 1;
              return idleAg;
            });
            vi.spyOn(idleAg, "goToFrame").mockImplementation((frame: number) => {
              goToFrameCalls.push(frame);
              return idleAg;
            });
          }
        }
        return inst;
      };
      return Promise.resolve(container);
    };

    const catalog = new HellbreakerModelCatalog(scene, { loader });
    const arena = new HellbreakerArenaBuilder(scene, catalog);
    arena.setTitleDioramaVisible(true);

    await catalog.load().promise;
    arena.onModelsLoaded();

    expect(arena.isTitleDioramaAnimated()).toBe(true);
    expect(idleStartCalls.length).toBe(1);
    expect(idleStartCalls[0]?.loop).toBe(true);

    // Rock-solid skull plinth: dioramaRoot.rotation.y stays locked at 0.24 while skeletal look-around plays
    const dioramaRoot = scene.getTransformNodeByName("hb-title-diorama-root");
    arena.update(0.016, makeSnapshot({ mode: "title", visualClockSec: 1.5 }));
    expect(dioramaRoot?.rotation.y).toBeCloseTo(0.24, 6);
    arena.update(0.016, makeSnapshot({ mode: "title", visualClockSec: 4.2 }));
    expect(dioramaRoot?.rotation.y).toBeCloseTo(0.24, 6);

    // Deterministic phase reset for E2E snapshots
    arena.resetAnimationPhases();
    expect(goToFrameCalls.length).toBeGreaterThanOrEqual(1);

    // Hiding Title screen stops & resets the diorama look-around animation
    const stopsBeforeHide = idleStopCalls;
    arena.setTitleDioramaVisible(false);
    expect(idleStopCalls).toBeGreaterThan(stopsBeforeHide);

    // Re-showing restarts looping look-around cleanly
    const startsBeforeShow = idleStartCalls.length;
    arena.setTitleDioramaVisible(true);
    expect(idleStartCalls.length).toBe(startsBeforeShow + 1);

    arena.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });
});
