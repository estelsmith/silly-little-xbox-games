import { AssetContainer } from "@babylonjs/core/assetContainer";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it } from "vitest";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import { HellbreakerArenaBuilder } from "./arenaBuilder.ts";
import {
  ARENA_OBSTACLES,
  BASE_FOV_RAD,
  DEFAULT_DIFFICULTY_SLIDERS,
  PLAYER_EYE_HEIGHT,
} from "./constants.ts";
import { getLookDirection } from "./simGeometry.ts";
import type {
  BiomeMood,
  EnemyKind,
  EnemyState,
  HazardZoneState,
  PickupKind,
  PickupState,
  PlayerState,
  ProjectileKind,
  ProjectileState,
  ShieldRuneId,
  SimEvent,
  SimSnapshot,
  ThrownShieldState,
  WeaponId,
} from "./types.ts";
import { HellbreakerWorldRenderer } from "./worldRenderer.ts";

function makePlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    x: 0,
    y: 0,
    z: 12,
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
    unlockedMelees: ["gauntlet", "flail", "dreadmace"],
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

function makeThrownShield(overrides: Partial<ThrownShieldState> = {}): ThrownShieldState {
  return {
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
    ...overrides,
  };
}

function makeEnemy(id: number, kind: EnemyKind, overrides: Partial<EnemyState> = {}): EnemyState {
  const heightMap: Readonly<Record<EnemyKind, number>> = {
    "imp-stalker": 1.85,
    "shield-soldier-metal": 1.85,
    "shield-soldier-energy": 1.85,
    "hell-knight": 2.65,
    mancubus: 3.25,
    "leader-demon": 3.2,
    "vagary-champion": 4.5,
    "hell-titan": 18.0,
  };
  const radiusMap: Readonly<Record<EnemyKind, number>> = {
    "imp-stalker": 0.65,
    "shield-soldier-metal": 0.7,
    "shield-soldier-energy": 0.7,
    "hell-knight": 0.95,
    mancubus: 1.25,
    "leader-demon": 1.15,
    "vagary-champion": 1.85,
    "hell-titan": 3.2,
  };
  return {
    id,
    kind,
    tier: kind === "hell-titan" ? "titan" : kind === "vagary-champion" ? "boss" : "heavy",
    x: 0,
    y: 0,
    z: -8,
    yaw: 0,
    radius: radiusMap[kind],
    height: heightMap[kind],
    hp: 200,
    maxHp: 200,
    metalArmor: kind === "shield-soldier-metal" || kind === "hell-knight" ? 100 : 0,
    maxMetalArmor: kind === "shield-soldier-metal" || kind === "hell-knight" ? 100 : 0,
    armorHeat: 0,
    superheated: false,
    energyShield: kind === "shield-soldier-energy" ? 95 : 0,
    maxEnergyShield: kind === "shield-soldier-energy" ? 95 : 0,
    plasmaOverload: 0,
    moraleShieldActive: kind === "leader-demon",
    moraleLinkGroupId: kind === "leader-demon" ? 1 : null,
    stagger: 0,
    maxStagger: 120,
    bossPhase: 1,
    embeddedSpikes: 0,
    shockedTimer: 0,
    dazeTimer: 0,
    aiState: "advance",
    stateTimer: 1.0,
    hitFlashTimer: 0,
    burningTimer: 0,
    staggerTimer: 0,
    walkPhase: 0.8,
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<SimSnapshot> = {}): SimSnapshot {
  return {
    worldRevision: 1,
    mode: "playing",
    simMode: "infantry",
    biomeMood: "siege-rain",
    wave: 1,
    totalWaves: 5,
    enemiesRemaining: 4,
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
      gold: 50,
      rubies: 1,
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
      hullHp: 1000,
      maxHullHp: 1000,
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
    thrownShield: makeThrownShield(),
    enemies: [],
    projectiles: [],
    pickups: [],
    hazards: [],
    ...overrides,
  };
}

function createHeadlessHarness(): {
  readonly engine: NullEngine;
  readonly scene: Scene;
  readonly camera: UniversalCamera;
} {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const camera = new UniversalCamera("hb-test-cam", new Vector3(0, PLAYER_EYE_HEIGHT, 12), scene);
  return { engine, scene, camera };
}

function createMockModelLoader(): ModelContainerLoader {
  return (url, scene) => {
    const urlStr = typeof url === "string" ? url : "buffer";
    const container = new AssetContainer(scene);
    const mat = new StandardMaterial(`mock-mat-${urlStr}`, scene);
    mat.maxSimultaneousLights = 8;
    container.materials.push(mat);

    const addPart = (name: string, x = 0): Mesh => {
      const m = CreateBox(name, { size: 1 }, scene);
      m.position.x = x;
      m.rotationQuaternion = Quaternion.Identity();
      m.material = mat;
      scene.removeMesh(m);
      container.meshes.push(m);
      return m;
    };

    if (urlStr.includes("vm-shield-saw")) {
      addPart("ShieldPlate");
      addPart("SawTeethRing");
    } else if (urlStr.includes("enemy-shield-soldier")) {
      addPart("SoldierBody");
      addPart("MetalArmorShield");
      addPart("EnergyTowerShield");
    } else if (urlStr.includes("enemy-vagary-boss")) {
      addPart("CentaurTorso");
      addPart("AcidSac");
    } else if (urlStr.includes("enemy-atlan-titan")) {
      addPart("AtlanMech", 13.5);
      addPart("HellTitan", -13.5);
    } else if (urlStr.includes("prop-sentinel-shrine")) {
      addPart("BasaltPlinth");
      addPart("FloatingEmblem");
    } else {
      addPart("MainMesh");
      addPart("MuzzlePivot");
    }

    return Promise.resolve(container);
  };
}

describe("HellbreakerWorldRenderer, HellbreakerEntities3d & HellbreakerVfx3d", () => {
  it("enforces strict 4-light rig (2 idle, <= 4 peak), capped lit materials, unlit emissives, and telemetry", () => {
    const { engine, scene, camera } = createHeadlessHarness();
    const renderer = new HellbreakerWorldRenderer(scene, camera);

    // Default Babylon camera inputs cleared
    expect(Object.keys(camera.inputs.attached)).toHaveLength(0);
    expect(scene.fogMode).toBe(Scene.FOGMODE_EXP2);

    // Strict Xbox WebView2 4-light budget: 4 total, 2 active idle
    expect(scene.lights.length).toBe(4);
    expect(renderer.getActiveLightCount()).toBe(2);
    expect(renderer.getWorldRevision()).toBe(-1);
    expect(renderer.getLoadedModelCount()).toBe(0);

    const telemetry = renderer.getTelemetry();
    expect(telemetry.activeLights).toBe(2);
    expect(telemetry.totalLights).toBe(4);
    expect(telemetry.loadedModelCount).toBe(0);
    expect(telemetry.meshCount).toBeGreaterThan(20);
    expect(telemetry.materialCount).toBeGreaterThan(20);
    expect(telemetry.worldRevision).toBe(-1);

    // Every StandardMaterial must either disableLighting or cap maxSimultaneousLights <= 4
    const standardMats = scene.materials.filter(
      (m): m is StandardMaterial => m instanceof StandardMaterial,
    );
    let unlitCount = 0;
    let litCount = 0;
    for (const mat of standardMats) {
      if (mat.disableLighting) {
        unlitCount += 1;
      } else {
        litCount += 1;
        expect(mat.maxSimultaneousLights).toBeLessThanOrEqual(4);
      }
    }
    expect(unlitCount).toBeGreaterThan(12);
    expect(litCount).toBeGreaterThan(8);

    // Lit warm-emissive hit flash preserves armor shading (disableLighting = false, <= 4 lights)
    const hitFlashMat = scene.getMaterialByName("hb-mat-hit-flash");
    expect(hitFlashMat).toBeInstanceOf(StandardMaterial);
    if (hitFlashMat instanceof StandardMaterial) {
      expect(hitFlashMat.disableLighting).toBe(false);
      expect(hitFlashMat.maxSimultaneousLights).toBeLessThanOrEqual(4);
      expect(hitFlashMat.emissiveColor.r).toBeGreaterThan(0.4);
    }

    renderer.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("frames Title Slayer Diorama cleanly unobstructed, switches all 4 biome moods, and elevates camera to ~4.8m in Wave 5 Atlan", () => {
    const { engine, scene, camera } = createHeadlessHarness();
    const renderer = new HellbreakerWorldRenderer(scene, camera);

    const dioramaRoot = scene.getTransformNodeByName("hb-title-diorama-root");
    const vmRoot = scene.getTransformNodeByName("hb-vm-root");

    // Title mode: diorama shown, viewmodels hidden, camera stays clear of all ARENA_OBSTACLES & pillar sightlines
    for (let step = 0; step < 24; step += 1) {
      const clock = (step / 24) * ((Math.PI * 2) / 0.14);
      renderer.sync(makeSnapshot({ mode: "title", visualClockSec: clock }), [], 0.016);
      expect(dioramaRoot?.isEnabled()).toBe(true);
      expect(vmRoot?.isEnabled()).toBe(false);

      for (const obs of ARENA_OBSTACLES) {
        const insideX = Math.abs(camera.position.x - obs.x) < obs.halfW + 1.0;
        const insideZ = Math.abs(camera.position.z - obs.z) < obs.halfD + 1.0;
        expect(insideX && insideZ).toBe(false);
      }
      // Diorama stands to camera-right (camera.x > diorama.x while looking along -Z in Babylon LH)
      expect(camera.position.x).toBeGreaterThan(HellbreakerArenaBuilder.TITLE_DIORAMA_POS.x + 1.5);
    }

    // Switch through all 4 biome moods cleanly
    const moods: readonly BiomeMood[] = [
      "siege-rain",
      "hell-citadel",
      "boss-acid",
      "atlan-warfront",
    ];
    for (const mood of moods) {
      renderer.sync(
        makeSnapshot({
          mode: "playing",
          biomeMood: mood,
          brokenObstacleIds: ["barricade-n", "barricade-e"],
        }),
        [],
        0.016,
      );
      expect(dioramaRoot?.isEnabled()).toBe(false);
      expect(scene.fogMode).toBe(Scene.FOGMODE_EXP2);
    }

    // Destructible barricade hides intact mesh and reveals rubble
    expect(scene.getTransformNodeByName("hb-barricade-n-intact")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-barricade-n-rubble")?.isEnabled()).toBe(true);

    // Infantry eye height (~1.75m)
    renderer.sync(
      makeSnapshot({
        mode: "playing",
        simMode: "infantry",
        player: makePlayer({ x: 1, y: 0, z: 8, moveSpeedNorm: 0, screenShake: 0 }),
      }),
      [],
      0.016,
    );
    expect(camera.position.y).toBeCloseTo(PLAYER_EYE_HEIGHT, 2);

    // Wave 5 Atlan Mech towering cockpit eye height (~4.8m) + screenShake + Atlan fists active
    renderer.sync(
      makeSnapshot({
        mode: "playing",
        simMode: "atlan",
        biomeMood: "atlan-warfront",
        wave: 5,
        visualClockSec: 2.2,
        player: makePlayer({
          x: 0,
          y: 0,
          z: 10,
          moveSpeedNorm: 0.8,
          stridePhase: 0.5,
          screenShake: 0.25,
          cameraFovRad: 1.32,
        }),
      }),
      [],
      0.016,
    );
    expect(camera.position.y).toBeGreaterThan(4.5);
    expect(camera.position.y).toBeLessThan(5.2);
    expect(camera.fov).toBeCloseTo(1.32, 3);
    expect(scene.getTransformNodeByName("hb-vm-atlan-root")?.isEnabled()).toBe(true);

    renderer.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("renders all 8 enemy archetypes, all 6 orthogonal status visuals, all 9 projectiles & pickups, acid/fissure hazards, and canted embedded Shield Saw with zero sync allocations", () => {
    const { engine, scene, camera } = createHeadlessHarness();
    const renderer = new HellbreakerWorldRenderer(scene, camera);

    const allEnemies: EnemyState[] = [
      makeEnemy(1, "imp-stalker", {
        x: -6,
        z: -6,
        aiState: "windup-green",
        burningTimer: 1.5,
        hitFlashTimer: 0.1,
      }),
      makeEnemy(2, "shield-soldier-metal", {
        x: -3,
        z: -6,
        metalArmor: 85,
        armorHeat: 0.55,
        aiState: "windup-red",
      }),
      makeEnemy(3, "shield-soldier-energy", {
        x: 3,
        z: -6,
        energyShield: 95,
        plasmaOverload: 0.65,
        shockedTimer: 1.2,
      }),
      makeEnemy(4, "hell-knight", {
        x: 6,
        z: -6,
        yaw: 0.6,
        metalArmor: 110,
        armorHeat: 1.0,
        superheated: true,
        aiState: "embedded",
        staggerTimer: 2.0,
      }),
      makeEnemy(5, "mancubus", {
        x: -5,
        z: -11,
        aiState: "dazed",
        dazeTimer: 3.5,
      }),
      makeEnemy(6, "leader-demon", {
        x: 0,
        z: -12,
        moraleShieldActive: true,
        aiState: "attack",
      }),
      makeEnemy(7, "vagary-champion", {
        x: 5,
        z: -12,
        aiState: "windup-green",
      }),
      makeEnemy(8, "hell-titan", {
        x: 0,
        z: -16,
        aiState: "advance",
      }),
      // Dead enemy must be ignored
      makeEnemy(9, "imp-stalker", {
        x: 8,
        z: -8,
        hp: 0,
        aiState: "dead",
      }),
    ];

    const projKinds: readonly ProjectileKind[] = [
      "green-surge",
      "red-fire",
      "reflected-surge",
      "acid-glob",
      "plasma-enemy",
      "chainshot-ball",
      "bfc-bolt",
      "holy-dagger",
      "turret-bolt",
    ];
    const projectiles: ProjectileState[] = projKinds.map((kind, idx) => ({
      id: 100 + idx,
      kind,
      x: -8 + idx * 2,
      y: 1.5,
      z: -3,
      vx: 0,
      vy: 0.5,
      vz: 12,
      radius: 0.35,
      damage: 20,
      life: 3,
      ownerEnemyId: 1,
      fromPlayer: idx >= 5,
      charged: kind === "chainshot-ball",
    }));

    const pickupKinds: readonly PickupKind[] = [
      "health",
      "armor",
      "shells",
      "universal-ammo",
      "gold",
      "ruby",
      "wraithstone",
      "demonic-essence",
      "life-sigil",
    ];
    const pickups: PickupState[] = pickupKinds.map((kind, idx) => ({
      id: 200 + idx,
      kind,
      x: -8 + idx * 2,
      y: 0,
      z: 3,
      amount: 10,
      life: 12,
      bobPhase: idx * 0.6,
    }));

    const hazards: HazardZoneState[] = [
      { id: 301, kind: "acid-pool", x: -4, y: 0, z: -2, radius: 2.4, dps: 12, life: 6, maxLife: 8 },
      {
        id: 302,
        kind: "fissure-burn",
        x: 4,
        y: 0,
        z: -2,
        radius: 2.0,
        dps: 16,
        life: 0.3,
        maxLife: 4,
      },
    ];

    const meshCountBefore = scene.meshes.length;
    const knightHost = allEnemies[3];
    expect(knightHost).toBeDefined();

    renderer.sync(
      makeSnapshot({
        worldRevision: 1,
        visualClockSec: 1.5,
        enemies: allEnemies,
        projectiles,
        pickups,
        hazards,
        activeWaypoint: { id: "wp-boss", label: "BOSS", kind: "boss", x: 5, y: 4.5, z: -12 },
        thrownShield: makeThrownShield({
          active: true,
          x: knightHost?.x ?? 6,
          y: 1.5,
          z: knightHost?.z ?? -6,
          spinAngle: 10,
          embeddedEnemyId: 4,
          embedTimer: 2.0,
        }),
      }),
      [],
      0.06,
    );

    // Zero runtime mesh allocations in sync()
    expect(scene.meshes.length).toBe(meshCountBefore);
    expect(renderer.getActiveLightCount()).toBeLessThanOrEqual(4);

    // Verify orthogonal status & telegraph overlays are active on the appropriate enemy slots
    const enabledTelegraphs = scene.meshes.filter(
      (m) => m.name.startsWith("hb-enemy-tele-orb-") && m.isEnabled(),
    );
    const enabledSuperheat = scene.meshes.filter(
      (m) => m.name.startsWith("hb-enemy-superheat-") && m.isEnabled(),
    );
    const enabledEnergyDomes = scene.meshes.filter(
      (m) => m.name.startsWith("hb-enemy-energy-shield-") && m.isEnabled(),
    );
    const enabledMoraleDomes = scene.meshes.filter(
      (m) => m.name.startsWith("hb-enemy-morale-dome-") && m.isEnabled(),
    );
    const enabledDazeHalos = scene.meshes.filter(
      (m) => m.name.startsWith("hb-enemy-daze-") && m.isEnabled(),
    );
    const enabledBurnAuras = scene.meshes.filter(
      (m) => m.name.startsWith("hb-enemy-burn-") && m.isEnabled(),
    );
    const enabledShockRings = scene.meshes.filter(
      (m) => m.name.startsWith("hb-enemy-shock-") && m.isEnabled(),
    );
    const enabledHitRims = scene.meshes.filter(
      (m) => m.name.startsWith("hb-enemy-hit-rim-") && m.isEnabled(),
    );

    expect(enabledTelegraphs.length).toBe(3); // imp green + soldier red + vagary green
    expect(enabledSuperheat.length).toBe(2); // soldier warm (0.55) + knight superheated (white-hot)
    expect(enabledEnergyDomes.length).toBe(1); // shield-soldier-energy
    expect(enabledMoraleDomes.length).toBe(1); // leader-demon
    expect(enabledDazeHalos.length).toBe(2); // embedded knight + dazed mancubus
    expect(enabledBurnAuras.length).toBe(1); // burning imp
    expect(enabledShockRings.length).toBe(1); // shocked energy soldier
    expect(enabledHitRims.length).toBe(1); // hit-flashing imp

    // Persistent chartreuse acid pool & molten fissure burn active (disableLighting = true)
    expect(scene.getTransformNodeByName("hb-hazard-0")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("hb-hazard-1")?.isEnabled()).toBe(true);
    expect(
      (scene.getMaterialByName("hb-mat-acid-pool") as StandardMaterial | null)?.disableLighting,
    ).toBe(true);

    // Embedded Shield Saw canted onto host chest at host.radius + 0.14 along host.yaw
    const thrownNode = scene.getTransformNodeByName("hb-thrown-shield-root");
    expect(thrownNode?.isEnabled()).toBe(true);
    const expectedFwd = (knightHost?.radius ?? 0.95) + 0.14;
    expect(thrownNode?.position.x ?? 0).toBeCloseTo(
      (knightHost?.x ?? 6) + Math.sin(0.6) * expectedFwd,
      2,
    );
    expect(thrownNode?.position.z ?? 0).toBeCloseTo(
      (knightHost?.z ?? -6) + Math.cos(0.6) * expectedFwd,
      2,
    );
    expect(thrownNode?.rotation.y ?? -1).toBeCloseTo(0.6, 3);

    // Golden double-diamond world waypoint active
    expect(scene.getTransformNodeByName("hb-vfx-waypoint-root")?.isEnabled()).toBe(true);

    // Flying (non-embedded) thrown shield & embedded host-absent fallback
    renderer.sync(
      makeSnapshot({
        worldRevision: 1,
        visualClockSec: 2.0,
        enemies: [],
        thrownShield: makeThrownShield({
          active: true,
          x: 2,
          y: 1.6,
          z: -5,
          spinAngle: 14,
          embeddedEnemyId: 999,
        }),
        activeWaypoint: { id: "wp-titan", label: "TITAN", kind: "titan", x: 0, y: 1.75, z: -10 },
      }),
      [],
      0.06,
    );
    expect(thrownNode?.position.x ?? 0).toBeCloseTo(2, 2);
    expect(thrownNode?.position.z ?? 0).toBeCloseTo(-5, 2);

    renderer.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("handles all 4 Shield Rune VFX, Superheat Shatter, Plasma Overload, Shield Charge, Glory Strike, Life Sigil, Atlan VFX, weapon tracers, and deterministic worldRevision flush", () => {
    const { engine, scene, camera } = createHeadlessHarness();
    const renderer = new HellbreakerWorldRenderer(scene, camera);

    const weapons: readonly WeaponId[] = [
      "combat-shotgun",
      "super-shotgun",
      "shredder",
      "impaler",
      "accelerator",
      "cycler",
      "chainshot",
      "bfc",
    ];
    const weaponEvents: SimEvent[] = weapons.map((weaponId, idx) => ({
      kind: "weapon-fire",
      weaponId,
      origin: { x: 0, y: 1.6, z: 10 },
      target: { x: idx - 3, y: 1.5, z: -6 },
      hit: idx % 2 === 0,
      headshot: weaponId === "impaler",
      charged: weaponId === "chainshot",
    }));

    const runes: readonly ShieldRuneId[] = [
      "ground-fissure",
      "holy-swarm",
      "auto-turret",
      "heaven-splitter",
    ];
    const runeEvents: SimEvent[] = runes.map((runeId) => ({
      kind: "shield-rune-proc",
      runeId,
      origin: { x: 0, y: 1.5, z: 8 },
      target: { x: 0, y: 1.2, z: -6 },
    }));

    const combatEvents: SimEvent[] = [
      ...weaponEvents,
      ...runeEvents,
      { kind: "shield-parry", position: { x: 0, y: 1.5, z: 8 }, reflected: true, heavy: true },
      { kind: "shield-block", absorbed: 40, guardBroken: true },
      { kind: "shield-embed", position: { x: 2, y: 1.6, z: -6 } },
      { kind: "shield-charge-start", origin: { x: 0, y: 1.4, z: 10 } },
      { kind: "shield-charge-impact", position: { x: 0, y: 1.2, z: -2 }, brokeBarricade: true },
      {
        kind: "barricade-shatter",
        obstacleId: "barricade-n",
        position: { x: 0, y: 1.0, z: -16.8 },
      },
      {
        kind: "melee-swing",
        meleeId: "dreadmace",
        comboStep: 3,
        hit: true,
        position: { x: 0, y: 1.4, z: 6 },
      },
      { kind: "glory-strike", position: { x: 0, y: 1.4, z: 4 }, enemyKind: "hell-knight" },
      { kind: "armor-superheated", position: { x: 2, y: 1.5, z: -6 } },
      { kind: "armor-shatter", position: { x: 2, y: 1.5, z: -6 }, pan: 0 },
      { kind: "plasma-overload", position: { x: -2, y: 1.5, z: -6 }, pan: -0.2 },
      { kind: "pincushion-detonate", position: { x: 1, y: 1.5, z: -5 }, spikes: 5 },
      { kind: "morale-shield-broken", position: { x: 0, y: 2.0, z: -12 } },
      { kind: "boss-phase-shift", phase: 2, position: { x: 0, y: 2.2, z: -12 } },
      { kind: "acid-pool-spawn", position: { x: -3, y: 0.1, z: -4 } },
      { kind: "life-sigil-revive", position: { x: 0, y: 1.0, z: 10 }, remaining: 1 },
      { kind: "player-land", heavy: true, position: { x: 0, y: 0, z: 10 } },
      {
        kind: "enemy-hit",
        position: { x: 2, y: 1.4, z: -6 },
        enemyKind: "imp-stalker",
        killed: true,
        burningKill: true,
        pan: 0,
      },
      { kind: "atlan-punch", comboStep: 3, hit: true, position: { x: 0, y: 5, z: -6 } },
      { kind: "atlan-perfect-dodge", position: { x: 0, y: 4, z: 4 } },
      { kind: "atlan-stomp", position: { x: 0, y: 0, z: 6 } },
      { kind: "atlan-finisher", position: { x: 0, y: 6, z: -8 } },
    ];

    renderer.sync(
      makeSnapshot({
        worldRevision: 1,
        visualClockSec: 1.0,
        player: makePlayer({
          parryFlashTimer: 0.12,
          shieldCharge: {
            active: true,
            timer: 0.4,
            maxDuration: 0.65,
            targetEnemyId: null,
            dirX: 0,
            dirZ: -1,
            cooldown: 0,
          },
        }),
      }),
      combatEvents,
      0.016,
    );

    // Peak light budget strictly <= 4
    expect(renderer.getActiveLightCount()).toBe(4);
    expect(renderer.getActiveLightCount()).toBeLessThanOrEqual(4);

    // Verify dedicated VFX rigs activated
    expect(scene.getMeshByName("hb-vfx-plasma-overload")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("hb-vfx-rune-fissure-root")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("hb-vfx-rune-holy-0")?.isEnabled()).toBe(true);
    const heavenBolt = scene.getMeshByName("hb-vfx-rune-heaven-bolt") as Mesh | null;
    const heavenAura = scene.getMeshByName("hb-vfx-rune-heaven-aura") as Mesh | null;
    const heavenArc0 = scene.getMeshByName("hb-vfx-rune-heaven-arc-0") as Mesh | null;
    const heavenHalo = scene.getMeshByName("hb-vfx-rune-heaven-halo") as Mesh | null;
    expect(heavenBolt?.isEnabled()).toBe(true);
    expect(heavenAura?.isEnabled()).toBe(true);
    expect(heavenArc0?.isEnabled()).toBe(true);
    expect(heavenHalo?.isEnabled()).toBe(true);
    // Slim bolt profile (0.22m core, 0.48m translucent #5CD2EB aura, ground-level halo) so center reticle stays clear
    const boltDiameter = (heavenBolt?.getBoundingInfo().boundingBox.extendSize.x ?? 99) * 2;
    const auraDiameter = (heavenAura?.getBoundingInfo().boundingBox.extendSize.x ?? 99) * 2;
    expect(boltDiameter).toBeCloseTo(0.22, 2);
    expect(auraDiameter).toBeCloseTo(0.48, 2);
    expect(heavenBolt?.scaling.x ?? 99).toBeLessThanOrEqual(1);
    expect(heavenAura?.scaling.x ?? 99).toBeLessThanOrEqual(1);
    const heavenAuraMat = scene.getMaterialByName(
      "hb-vfx-mat-heaven-aura",
    ) as StandardMaterial | null;
    expect(heavenAuraMat?.alpha).toBeCloseTo(0.42, 2);
    expect(heavenHalo?.position.y ?? 99).toBeLessThan(0.25);
    expect(scene.getTransformNodeByName("hb-vfx-charge-lines-root")?.isEnabled()).toBe(true);

    // Step forward so Ground Fissure plates reveal, Holy Swarm arcs, and Heaven Splitter animates
    renderer.sync(makeSnapshot({ worldRevision: 1, visualClockSec: 1.25 }), [], 0.1);
    expect(scene.getMeshByName("hb-vfx-rune-fissure-0")?.isEnabled()).toBe(true);

    // Advance enough time so all VFX & transient lights decay cleanly back to 2 idle lights
    for (let i = 0; i < 12; i += 1) {
      renderer.sync(
        makeSnapshot({
          worldRevision: 1,
          visualClockSec: 2.0 + i * 0.1,
          player: makePlayer({
            muzzleFlashTimer: i === 0 ? 0.05 : 0,
            equippedWeapon: "accelerator",
          }),
        }),
        [],
        0.08,
      );
    }
    expect(renderer.getActiveLightCount()).toBe(2);
    expect(scene.getMeshByName("hb-vfx-plasma-overload")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("hb-vfx-rune-heaven-bolt")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("hb-vfx-rune-heaven-aura")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("hb-vfx-rune-heaven-arc-0")?.isEnabled()).toBe(false);

    // Trigger VFX again then bump worldRevision -> immediate deterministic flush!
    renderer.sync(
      makeSnapshot({ worldRevision: 1, visualClockSec: 4.0 }),
      [
        { kind: "plasma-overload", position: { x: 0, y: 1.5, z: -4 }, pan: 0 },
        {
          kind: "shield-rune-proc",
          runeId: "heaven-splitter",
          origin: { x: 0, y: 1.5, z: 6 },
          target: { x: 0, y: 1.0, z: -6 },
        },
      ],
      0.016,
    );
    expect(scene.getMeshByName("hb-vfx-plasma-overload")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("hb-vfx-rune-heaven-bolt")?.isEnabled()).toBe(true);
    expect(renderer.getActiveLightCount()).toBe(4);

    renderer.sync(makeSnapshot({ worldRevision: 2, visualClockSec: 0 }), [], 0.016);
    expect(renderer.getWorldRevision()).toBe(2);
    expect(renderer.getActiveLightCount()).toBe(2);
    expect(scene.getMeshByName("hb-vfx-plasma-overload")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("hb-vfx-rune-heaven-bolt")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("hb-vfx-rune-heaven-aura")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("hb-vfx-rune-heaven-arc-0")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("hb-vfx-ring-0")?.isEnabled()).toBe(false);

    renderer.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("smoothly upgrades all 8 enemy archetypes & thrown Shield Saw to .glb models via preloadModels(), toggles Shield Soldier sub-meshes, isolates HellTitan, and disposes idempotently", async () => {
    const { engine, scene, camera } = createHeadlessHarness();
    const renderer = new HellbreakerWorldRenderer(scene, camera, {
      loader: createMockModelLoader(),
    });

    // Before preload: procedural fallbacks active
    expect(renderer.getLoadedModelCount()).toBe(0);

    const loaded = await renderer.preloadModels();
    expect(loaded).toBe(21);
    expect(renderer.getLoadedModelCount()).toBe(21);
    expect(renderer.getTelemetry().loadedModelCount).toBe(21);

    const enemies: EnemyState[] = [
      makeEnemy(1, "shield-soldier-metal", { x: -4, z: -6, metalArmor: 85, energyShield: 0 }),
      makeEnemy(2, "shield-soldier-energy", { x: 4, z: -6, metalArmor: 0, energyShield: 95 }),
      makeEnemy(3, "vagary-champion", { x: 0, z: -10 }),
      makeEnemy(4, "hell-titan", { x: 0, z: -14 }),
    ];

    renderer.sync(
      makeSnapshot({
        worldRevision: 1,
        visualClockSec: 1.0,
        enemies,
        thrownShield: makeThrownShield({ active: true, x: 0, y: 1.5, z: -2, spinAngle: 4 }),
      }),
      [],
      0.016,
    );

    // Thrown Shield Saw upgraded to vm-shield-saw.glb and fallback hidden
    expect(scene.getTransformNodeByName("hb-thrown-shield-fb")?.isEnabled()).toBe(false);
    expect(scene.meshes.some((m) => m.name.includes("hb-thrown-shield-glb"))).toBe(true);

    // Shield Soldier sub-meshes toggled cleanly (Metal vs Energy)
    const metalMeshes = scene.meshes.filter((m) => m.name.includes("MetalArmorShield"));
    const energyMeshes = scene.meshes.filter((m) => m.name.includes("EnergyTowerShield"));
    expect(metalMeshes.length).toBeGreaterThanOrEqual(2);
    expect(energyMeshes.length).toBeGreaterThanOrEqual(2);
    expect(metalMeshes.some((m) => m.isEnabled())).toBe(true);
    expect(metalMeshes.some((m) => !m.isEnabled())).toBe(true);
    expect(energyMeshes.some((m) => m.isEnabled())).toBe(true);
    expect(energyMeshes.some((m) => !m.isEnabled())).toBe(true);

    // HellTitan isolates HellTitan sub-mesh and disables AtlanMech sub-mesh
    const titanAtlanMeshes = scene.meshes.filter(
      (m) => m.name.includes("hb-ent-glb-enemy-atlan-titan") && m.name.includes("AtlanMech"),
    );
    const titanDemonMeshes = scene.meshes.filter(
      (m) => m.name.includes("hb-ent-glb-enemy-atlan-titan") && m.name.includes("HellTitan"),
    );
    expect(titanAtlanMeshes.length).toBe(1);
    expect(titanAtlanMeshes[0]?.isEnabled()).toBe(false);
    expect(titanDemonMeshes.length).toBe(1);
    expect(titanDemonMeshes[0]?.isEnabled()).toBe(true);

    // Idempotent dispose + post-dispose safety
    renderer.dispose();
    renderer.dispose();
    expect(await renderer.preloadModels()).toBe(0);
    expect(() => {
      renderer.sync(makeSnapshot({ worldRevision: 3 }), [], 0.016);
    }).not.toThrow();

    scene.dispose();
    engine.dispose();
  });

  it("aligns camera pitch and VFX waypoint look vector with simGeometry getLookDirection (positive pitch looks down)", () => {
    const { engine, scene, camera } = createHeadlessHarness();
    const renderer = new HellbreakerWorldRenderer(scene, camera);

    // Positive pitch looks DOWN (matching simGeometry.getLookDirection)
    const downPitch = 0.45;
    const yaw = 0.35;
    const expectedDown = getLookDirection(yaw, downPitch);
    expect(expectedDown.y).toBeLessThan(0);

    renderer.sync(
      makeSnapshot({
        mode: "playing",
        player: makePlayer({ x: 2, y: 0, z: 8, yaw, pitch: downPitch }),
      }),
      [],
      0.016,
    );
    camera.getViewMatrix(true);
    const downTarget = camera.getTarget();
    const downDir = downTarget.subtract(camera.position).normalize();
    expect(downTarget.y).toBeLessThan(camera.position.y);
    expect(downDir.x).toBeCloseTo(expectedDown.x, 4);
    expect(downDir.y).toBeCloseTo(expectedDown.y, 4);
    expect(downDir.z).toBeCloseTo(expectedDown.z, 4);

    // Negative pitch looks UP
    const upPitch = -0.4;
    const expectedUp = getLookDirection(yaw, upPitch);
    expect(expectedUp.y).toBeGreaterThan(0);

    renderer.sync(
      makeSnapshot({
        mode: "playing",
        player: makePlayer({ x: 2, y: 0, z: 8, yaw, pitch: upPitch }),
      }),
      [],
      0.016,
    );
    camera.getViewMatrix(true);
    const upTarget = camera.getTarget();
    const upDir = upTarget.subtract(camera.position).normalize();
    expect(upTarget.y).toBeGreaterThan(camera.position.y);
    expect(upDir.x).toBeCloseTo(expectedUp.x, 4);
    expect(upDir.y).toBeCloseTo(expectedUp.y, 4);
    expect(upDir.z).toBeCloseTo(expectedUp.z, 4);

    // VFX waypoint reticle shrink matches -Math.sin(pitch) when looking down at a low waypoint
    const waypointRoot = scene.getTransformNodeByName("hb-vfx-waypoint-root");
    const lowWp = { id: "wp-low", label: "TARGET", kind: "leader" as const, x: 0, y: 0.2, z: 0 };
    // Player at (0, 3, 2) -> eye at (0, 4.75, 2), waypoint hover at (0, ~0.75, 0) -> dy = -4, dz = -2 -> pitch > 0
    const aimDownPitch = Math.atan2(4.0, 2.0);
    renderer.sync(
      makeSnapshot({
        mode: "playing",
        visualClockSec: 0,
        player: makePlayer({ x: 0, y: 3, z: 2, yaw: Math.PI, pitch: aimDownPitch }),
        activeWaypoint: lowWp,
      }),
      [],
      0.016,
    );
    expect(waypointRoot?.scaling.x ?? 1).toBeCloseTo(0.58, 2);

    // Looking up away from the low waypoint (negative pitch) must NOT trigger reticle shrink
    renderer.sync(
      makeSnapshot({
        mode: "playing",
        visualClockSec: 0,
        player: makePlayer({ x: 0, y: 3, z: 2, yaw: Math.PI, pitch: -aimDownPitch }),
        activeWaypoint: lowWp,
      }),
      [],
      0.016,
    );
    expect(waypointRoot?.scaling.x ?? 0).toBeCloseTo(1.0, 2);

    renderer.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("hides multi-primitive EnergyTowerShield_primitive0/1 on metal soldiers, isolates & centers HellTitan under glTF __root__ 180deg Y rotation, softens superheat alpha, and hides enemies in title mode", async () => {
    const { engine, scene, camera } = createHeadlessHarness();

    // Realistic glTF hierarchy loader simulating Babylon glTFLoader's __root__ (180deg Y rotation + Z flip)
    // and multi-material split primitives (_primitive0, _primitive1, ...)
    const gltfMultiPrimitiveLoader: ModelContainerLoader = (url, targetScene) => {
      const urlStr = typeof url === "string" ? url : "buffer";
      const container = new AssetContainer(targetScene);
      const baseMat = new StandardMaterial(`gltf-mat-${urlStr}`, targetScene);
      baseMat.maxSimultaneousLights = 4;
      container.materials.push(baseMat);

      const gltfRoot = new TransformNode("__root__", targetScene);
      gltfRoot.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), Math.PI);
      gltfRoot.scaling.set(1, 1, -1);
      targetScene.removeTransformNode(gltfRoot);
      container.transformNodes.push(gltfRoot);

      const addPrim = (
        name: string,
        x = 0,
        z = 0,
        mat: StandardMaterial = baseMat,
        parent: TransformNode = gltfRoot,
      ): Mesh => {
        const m = CreateBox(name, { size: 1 }, targetScene);
        m.position.set(x, 0.5, z);
        m.material = mat;
        m.parent = parent;
        targetScene.removeMesh(m);
        container.meshes.push(m);
        return m;
      };

      if (urlStr.includes("enemy-shield-soldier")) {
        const amberMat = new StandardMaterial("SoldierAmberEnergy", targetScene);
        amberMat.maxSimultaneousLights = 4;
        container.materials.push(amberMat);
        addPrim("SoldierBody_primitive0");
        addPrim("MetalArmorShield_primitive0");
        addPrim("MetalArmorShield_primitive1");
        addPrim("EnergyTowerShield_primitive0");
        addPrim("EnergyTowerShield_primitive1", 0, 0, amberMat);
      } else if (urlStr.includes("enemy-atlan-titan")) {
        addPrim("AtlanMech_primitive0", 13.5, 0.5);
        addPrim("AtlanMech_primitive1", 13.5, 0.5);
        addPrim("HellTitan_primitive0", -13.5, 1.2);
        addPrim("HellTitan_primitive1", -13.5, 1.2);
        addPrim("HellTitan_primitive2", -13.5, 1.2);
      } else if (urlStr.includes("vm-shield-saw")) {
        addPrim("ShieldDome");
        addPrim("SawTeethRing_primitive0");
        addPrim("SawTeethRing_primitive1");
      } else {
        addPrim("MainMesh");
      }

      return Promise.resolve(container);
    };

    const renderer = new HellbreakerWorldRenderer(scene, camera, {
      loader: gltfMultiPrimitiveLoader,
    });
    expect(await renderer.preloadModels()).toBe(21);

    // 1. Superheat materials stay translucent (<= 0.4 alpha) so Hell Knight armor stays crisp inside glow
    const superheatHot = scene.getMaterialByName("hb-mat-superheat-hot") as StandardMaterial | null;
    const superheatWarm = scene.getMaterialByName(
      "hb-mat-superheat-warm",
    ) as StandardMaterial | null;
    expect(superheatHot).not.toBeNull();
    expect(superheatHot?.alpha ?? 1).toBeLessThanOrEqual(0.4);
    expect(superheatWarm?.alpha ?? 1).toBeLessThanOrEqual(0.4);

    // 2. Title mode hides all active enemy rigs even if snapshot.enemies is non-empty
    const metalSoldier = makeEnemy(11, "shield-soldier-metal", {
      x: -5,
      z: -6,
      metalArmor: 90,
      energyShield: 0,
    });
    const energySoldier = makeEnemy(12, "shield-soldier-energy", {
      x: 5,
      z: -6,
      metalArmor: 0,
      energyShield: 95,
    });
    const hellTitan = makeEnemy(13, "hell-titan", {
      x: 2.5,
      z: -14.0,
      yaw: 0.35,
      height: 18.0,
      aiState: "idle",
    });

    renderer.sync(
      makeSnapshot({
        mode: "title",
        enemies: [metalSoldier, energySoldier, hellTitan],
      }),
      [],
      0.016,
    );
    const titleEnabledEnemyRoots = scene.transformNodes.filter(
      (n) => /^hb-enemy-\d+$/.test(n.name) && n.isEnabled(),
    );
    expect(titleEnabledEnemyRoots).toHaveLength(0);

    // 3. Switch to playing mode -> verify multi-primitive toggles and HellTitan centering
    renderer.sync(
      makeSnapshot({
        mode: "playing",
        visualClockSec: 1.0,
        enemies: [metalSoldier, energySoldier, hellTitan],
      }),
      [],
      0.016,
    );

    const enabledEnemyRoots = scene.transformNodes.filter(
      (n) => /^hb-enemy-\d+$/.test(n.name) && n.isEnabled(),
    );
    expect(enabledEnemyRoots).toHaveLength(3);

    // Find the metal soldier rig root (positioned at x = -5) and energy soldier rig root (x = +5)
    const metalRigRoot = enabledEnemyRoots.find((n) => Math.abs(n.position.x - -5) < 0.01);
    const energyRigRoot = enabledEnemyRoots.find((n) => Math.abs(n.position.x - 5) < 0.01);
    const titanRigRoot = enabledEnemyRoots.find((n) => Math.abs(n.position.x - 2.5) < 0.01);
    expect(metalRigRoot).toBeDefined();
    expect(energyRigRoot).toBeDefined();
    expect(titanRigRoot).toBeDefined();

    // Metal soldier: BOTH EnergyTowerShield_primitive0 and _primitive1 MUST be disabled; BOTH MetalArmorShield primitives enabled
    const metalChildren = metalRigRoot?.getChildMeshes(false) ?? [];
    const metalRigEnergyPrims = metalChildren.filter((m) => m.name.includes("EnergyTowerShield"));
    const metalRigMetalPrims = metalChildren.filter((m) => m.name.includes("MetalArmorShield"));
    expect(metalRigEnergyPrims).toHaveLength(2);
    expect(metalRigEnergyPrims.every((m) => !m.isEnabled())).toBe(true);
    expect(metalRigMetalPrims).toHaveLength(2);
    expect(metalRigMetalPrims.every((m) => m.isEnabled())).toBe(true);

    // Energy soldier: BOTH MetalArmorShield primitives disabled; BOTH EnergyTowerShield primitives enabled & pane uses Plasma Blue material
    const energyChildren = energyRigRoot?.getChildMeshes(false) ?? [];
    const energyRigMetalPrims = energyChildren.filter((m) => m.name.includes("MetalArmorShield"));
    const energyRigEnergyPrims = energyChildren.filter((m) => m.name.includes("EnergyTowerShield"));
    expect(energyRigMetalPrims).toHaveLength(2);
    expect(energyRigMetalPrims.every((m) => !m.isEnabled())).toBe(true);
    expect(energyRigEnergyPrims).toHaveLength(2);
    expect(energyRigEnergyPrims.every((m) => m.isEnabled())).toBe(true);
    const energyPanePrim = energyRigEnergyPrims.find((m) => m.name.includes("_primitive1"));
    expect(energyPanePrim?.material?.name).toBe("hb-mat-energy-tower-pane");

    // HellTitan: ALL AtlanMech primitives disabled, ALL HellTitan primitives enabled and centered within 0.1m of (enemy.x, enemy.z)
    titanRigRoot?.computeWorldMatrix(true);
    const titanChildNodes = titanRigRoot?.getChildTransformNodes(false) ?? [];
    for (const node of titanChildNodes) {
      node.computeWorldMatrix(true);
    }
    const titanChildren = titanRigRoot?.getChildMeshes(false) ?? [];
    const atlanPrims = titanChildren.filter((m) => m.name.includes("AtlanMech"));
    const hellTitanPrims = titanChildren.filter((m) => m.name.includes("HellTitan"));
    expect(atlanPrims).toHaveLength(2);
    expect(atlanPrims.every((m) => !m.isEnabled())).toBe(true);
    expect(hellTitanPrims).toHaveLength(3);
    expect(hellTitanPrims.every((m) => m.isEnabled())).toBe(true);

    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (const mesh of hellTitanPrims) {
      mesh.computeWorldMatrix(true);
      const bi = mesh.getBoundingInfo();
      bi.update(mesh.getWorldMatrix());
      minX = Math.min(minX, bi.boundingBox.minimumWorld.x);
      maxX = Math.max(maxX, bi.boundingBox.maximumWorld.x);
      minZ = Math.min(minZ, bi.boundingBox.minimumWorld.z);
      maxZ = Math.max(maxZ, bi.boundingBox.maximumWorld.z);
    }
    const worldCenterX = (minX + maxX) * 0.5;
    const worldCenterZ = (minZ + maxZ) * 0.5;
    expect(Math.abs(worldCenterX - hellTitan.x)).toBeLessThan(0.1);
    expect(Math.abs(worldCenterZ - hellTitan.z)).toBeLessThan(0.1);

    renderer.dispose();
    scene.dispose();
    engine.dispose();
  });
});
