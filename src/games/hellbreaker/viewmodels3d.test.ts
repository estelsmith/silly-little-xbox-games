import { AssetContainer } from "@babylonjs/core/assetContainer";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Constants } from "@babylonjs/core/Engines/constants";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it } from "vitest";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import { BASE_FOV_RAD, DEFAULT_DIFFICULTY_SLIDERS, PLAYER_EYE_HEIGHT } from "./constants.ts";
import { HellbreakerModelCatalog } from "./modelCatalog.ts";
import type {
  MeleeWeaponId,
  PickupKind,
  PlayerState,
  ProjectileKind,
  ProjectileState,
  SimEvent,
  SimSnapshot,
  WeaponId,
} from "./types.ts";
import { HellbreakerVfx3d } from "./vfx3d.ts";
import { HellbreakerViewmodels3d } from "./viewmodels3d.ts";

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

function createViewmodelMockLoader(): ModelContainerLoader {
  return (source, scene) => {
    const srcText = typeof source === "string" ? source : "vm";
    const container = new AssetContainer(scene);
    const mat = new StandardMaterial(`mock-vm-mat-${srcText}`, scene);
    mat.maxSimultaneousLights = 4;

    const main = CreateBox(`MainBody_${srcText}`, { size: 0.4 }, scene);
    main.material = mat;
    scene.removeMesh(main);
    container.meshes.push(main);

    if (srcText.includes("vm-shield-saw")) {
      const teeth = CreateBox("SawTeethRing", { size: 0.7 }, scene);
      teeth.rotationQuaternion = Quaternion.Identity();
      teeth.material = mat;
      scene.removeMesh(teeth);
      container.meshes.push(teeth);
    } else if (srcText.includes("vm-atlan-gauntlet")) {
      const vents = CreateBox("ReactorVents", { size: 0.14 }, scene);
      vents.material = mat;
      scene.removeMesh(vents);
      container.meshes.push(vents);
    } else if (srcText.includes("vm-") && !srcText.includes("melee")) {
      const muzzle = CreateBox("MuzzlePivot", { size: 0.05 }, scene);
      muzzle.position.set(0, 0.08, 0.72);
      muzzle.material = mat;
      scene.removeMesh(muzzle);
      container.meshes.push(muzzle);

      if (srcText.includes("vm-combat-shotgun")) {
        const pump = CreateBox("PumpForend", { size: 0.12 }, scene);
        pump.position.set(0, -0.02, 0.25);
        pump.material = mat;
        scene.removeMesh(pump);
        container.meshes.push(pump);
      }
      if (srcText.includes("vm-shredder")) {
        const drum = CreateBox("GrinderDrum", { size: 0.16 }, scene);
        drum.rotationQuaternion = Quaternion.Identity();
        drum.material = mat;
        scene.removeMesh(drum);
        container.meshes.push(drum);
      }
      if (srcText.includes("vm-accelerator")) {
        const heat = CreateBox("HeatVentEmber", { size: 0.08 }, scene);
        heat.material = mat;
        scene.removeMesh(heat);
        container.meshes.push(heat);
      }
      if (srcText.includes("vm-chainshot")) {
        const sphere = CreateBox("ChainSphere", { size: 0.18 }, scene);
        sphere.rotationQuaternion = Quaternion.Identity();
        sphere.material = mat;
        scene.removeMesh(sphere);
        container.meshes.push(sphere);
      }
      if (srcText.includes("vm-impaler")) {
        const drum = CreateBox("BrassDrum", { size: 0.14 }, scene);
        drum.rotationQuaternion = Quaternion.Identity();
        drum.material = mat;
        scene.removeMesh(drum);
        container.meshes.push(drum);
      }
      if (srcText.includes("vm-bfc")) {
        const limbs = CreateBox("BowLimbs", { size: 0.4 }, scene);
        limbs.material = mat;
        scene.removeMesh(limbs);
        container.meshes.push(limbs);
      }
    }

    scene.removeMaterial(mat);
    container.materials.push(mat);
    return Promise.resolve(container);
  };
}

describe("HellbreakerViewmodels3d", () => {
  it("holds Shield Saw on the Slayer's left forearm facing forward toward enemies (idle low-left -> braced upright block), clear of reticle, and enforces <= 4 lights", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("hb-vm-cam", new Vector3(0, PLAYER_EYE_HEIGHT, 12), scene);
    const catalog = new HellbreakerModelCatalog(scene);
    const vm = new HellbreakerViewmodels3d(scene, camera, catalog);

    const vmRoot = scene.getTransformNodeByName("hb-vm-root");
    const shieldRoot = scene.getTransformNodeByName("hb-vm-shield-root");
    const parryGlow = scene.getMeshByName("hb-vm-shield-parry-glow");
    const shieldPlate = scene.getMeshByName("hb-vm-shield-plate");

    const mats = scene.materials.filter(
      (m): m is StandardMaterial => m instanceof StandardMaterial,
    );
    for (const mat of mats) {
      if (!mat.disableLighting) {
        expect(mat.maxSimultaneousLights).toBeLessThanOrEqual(4);
      }
    }

    // Title mode hides all viewmodels & getActiveMuzzleWorldPosition returns false
    const muzzleOut = new Vector3();
    vm.update(makeSnapshot({ mode: "title" }), 0.016);
    expect(vmRoot?.isEnabled()).toBe(false);
    expect(vm.getActiveMuzzleWorldPosition(muzzleOut)).toBe(false);

    // Idle playing pose: Shield Saw strapped low on left forearm, front (+Z) facing forward toward enemies
    // (negative rotY near 0, positive rotX tilting top saw rim forward so player sees inner bronze rim & teeth)
    const meshCountBefore = scene.meshes.length;
    vm.update(
      makeSnapshot({
        mode: "playing",
        visualClockSec: 1.0,
        player: makePlayer({ stridePhase: 0.8, moveSpeedNorm: 0.9 }),
      }),
      0.016,
    );
    expect(vmRoot?.isEnabled()).toBe(true);
    expect(shieldRoot?.isEnabled()).toBe(true);
    expect(shieldRoot?.position.x ?? 0).toBeLessThan(-0.38);
    expect(shieldRoot?.position.y ?? 0).toBeLessThan(-0.48);
    expect(shieldRoot?.rotation.x ?? 0).toBeGreaterThan(0.6);
    expect(shieldRoot?.rotation.y ?? 99).toBeLessThan(0);
    expect(shieldRoot?.rotation.y ?? -99).toBeGreaterThan(-0.5);
    expect(parryGlow?.isEnabled()).toBe(false);

    // getActiveMuzzleWorldPosition returns true and writes valid world coordinates into out
    expect(vm.getActiveMuzzleWorldPosition(muzzleOut)).toBe(true);
    expect(Number.isFinite(muzzleOut.x)).toBe(true);
    expect(Number.isFinite(muzzleOut.y)).toBe(true);
    expect(Number.isFinite(muzzleOut.z)).toBe(true);
    expect(muzzleOut.z).toBeGreaterThan(12.5);

    // Blocking + Parry window heaves left forearm up & inward into braced guard (front still facing forward!)
    vm.update(
      makeSnapshot({
        visualClockSec: 1.2,
        player: makePlayer({
          shieldState: "blocking",
          shieldRaiseProgress: 1,
          parryWindowTimer: 0.22,
          parryFlashTimer: 0.1,
        }),
      }),
      0.016,
    );
    expect(shieldRoot?.position.x ?? 0).toBeGreaterThan(-0.34);
    expect(shieldRoot?.position.x ?? 0).toBeLessThan(-0.24);
    expect(shieldRoot?.position.y ?? -99).toBeGreaterThan(-0.38);
    expect(shieldRoot?.rotation.x ?? 99).toBeLessThan(0.36);
    expect(shieldRoot?.rotation.y ?? 99).toBeLessThan(0);
    expect(shieldRoot?.rotation.y ?? -99).toBeGreaterThan(-0.4);
    expect(parryGlow?.isEnabled()).toBe(true);

    // Shield Charge forward ram lunge
    vm.update(
      makeSnapshot({
        visualClockSec: 1.4,
        player: makePlayer({
          shieldState: "charging",
          shieldCharge: {
            active: true,
            timer: 0.4,
            maxDuration: 0.65,
            targetEnemyId: 1,
            dirX: 0,
            dirZ: -1,
            cooldown: 0,
          },
        }),
      }),
      0.016,
    );
    expect(shieldRoot?.position.z ?? 0).toBeGreaterThanOrEqual(0.6);
    expect(shieldRoot?.position.x ?? -99).toBeGreaterThan(-0.26);
    expect(parryGlow?.isEnabled()).toBe(true);

    // Guard Break swaps fallback plate material and drops shield
    vm.update(
      makeSnapshot({
        visualClockSec: 1.6,
        player: makePlayer({ shieldState: "guard-broken", shieldRaiseProgress: 0 }),
      }),
      0.016,
    );
    expect(shieldPlate?.material?.name).toBe("hb-mat-shield-broken");
    expect(shieldRoot?.position.y ?? 0).toBeLessThan(-0.62);

    // Thrown Shield hides left-hand viewmodel
    vm.update(
      makeSnapshot({
        visualClockSec: 1.8,
        player: makePlayer({ shieldState: "thrown", grounded: false }),
        thrownShield: {
          active: true,
          x: 0,
          y: 1.5,
          z: 4,
          vx: 0,
          vy: 0,
          vz: -30,
          spinAngle: 4,
          embeddedEnemyId: null,
          embedTimer: 0,
          recalling: false,
          traveledDist: 8,
        },
      }),
      0.016,
    );
    expect(shieldRoot?.isEnabled()).toBe(false);

    // Zero runtime mesh allocations
    expect(scene.meshes.length).toBe(meshCountBefore);

    vm.dispose();
    expect(vm.getActiveMuzzleWorldPosition(muzzleOut)).toBe(false);
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("animates all 8 firearms, swap dip/raise, 3 melees, Glory Strike, and Wave 5 Atlan dual gauntlets (punch/dodge/stomp)", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("hb-vm-cam", new Vector3(0, PLAYER_EYE_HEIGHT, 12), scene);
    const catalog = new HellbreakerModelCatalog(scene);
    const vm = new HellbreakerViewmodels3d(scene, camera, catalog);

    const weaponRoot = scene.getTransformNodeByName("hb-vm-weapon-root");
    const muzzleFlash = scene.getTransformNodeByName("hb-vm-muzzle-flash");
    const meleeRoot = scene.getTransformNodeByName("hb-vm-melee-root");
    const infantryRoot = scene.getTransformNodeByName("hb-vm-infantry-root");
    const atlanRoot = scene.getTransformNodeByName("hb-vm-atlan-root");
    const atlanLeft = scene.getTransformNodeByName("hb-vm-atlan-fist-l");
    const atlanRight = scene.getTransformNodeByName("hb-vm-atlan-fist-r");

    const allWeapons: readonly WeaponId[] = [
      "combat-shotgun",
      "super-shotgun",
      "shredder",
      "impaler",
      "accelerator",
      "cycler",
      "chainshot",
      "bfc",
    ];
    for (const weaponId of allWeapons) {
      vm.update(
        makeSnapshot({
          visualClockSec: 2.0,
          player: makePlayer({
            equippedWeapon: weaponId,
            muzzleFlashTimer: 0.05,
            weaponRecoil: 0.4,
            chainshotCharge: weaponId === "chainshot" ? 0.85 : 0,
          }),
        }),
        0.016,
      );
      expect(vm.getDisplayedWeapon()).toBe(weaponId);
      expect(scene.getTransformNodeByName(`hb-vm-slot-${weaponId}`)?.isEnabled()).toBe(true);
      expect(muzzleFlash?.isEnabled()).toBe(true);
    }

    // Weapon swap dip/raise
    const restingY = weaponRoot?.position.y ?? 0;
    vm.update(
      makeSnapshot({
        player: makePlayer({
          previousWeapon: "combat-shotgun",
          equippedWeapon: "super-shotgun",
          weaponSwapDuration: 0.36,
          weaponSwapTimer: 0.27,
          muzzleFlashTimer: 0.05,
        }),
      }),
      0.016,
    );
    expect(vm.getDisplayedWeapon()).toBe("combat-shotgun");
    expect((weaponRoot?.position.y ?? 0) < restingY - 0.1).toBe(true);
    expect(muzzleFlash?.isEnabled()).toBe(false);

    vm.update(
      makeSnapshot({
        player: makePlayer({
          previousWeapon: "combat-shotgun",
          equippedWeapon: "super-shotgun",
          weaponSwapDuration: 0.36,
          weaponSwapTimer: 0.09,
        }),
      }),
      0.016,
    );
    expect(vm.getDisplayedWeapon()).toBe("super-shotgun");

    // 3 Heavy Melees + combo steps 1..4 + Glory Strike
    const melees: readonly MeleeWeaponId[] = ["gauntlet", "flail", "dreadmace"];
    for (const meleeId of melees) {
      for (const step of [1, 2, 3, 4] as const) {
        vm.update(
          makeSnapshot({
            player: makePlayer({
              equippedMelee: meleeId,
              meleeComboStep: step,
              meleeAnimTimer: 0.14,
              meleeAnimDuration: step === 4 ? 0 : 0.28,
            }),
          }),
          0.016,
        );
        expect(meleeRoot?.isEnabled()).toBe(true);
        expect(vm.getDisplayedMelee()).toBe(meleeId);
      }
    }

    vm.update(
      makeSnapshot({
        player: makePlayer({
          equippedMelee: "gauntlet",
          gloryStrikeTimer: 0.18,
          gloryStrikeTargetId: 5,
        }),
      }),
      0.016,
    );
    expect(meleeRoot?.isEnabled()).toBe(true);
    expect(meleeRoot?.position.z ?? 0).toBeGreaterThan(0.7);

    // Wave 5 Atlan Mech: hides infantry hands, getActiveMuzzleWorldPosition returns false, drives punch/dodge/stomp
    const muzzleOut = new Vector3();
    for (const step of [1, 2, 3] as const) {
      vm.update(
        makeSnapshot({
          simMode: "atlan",
          visualClockSec: 3.0 + step * 0.2,
          player: makePlayer({ moveSpeedNorm: 0.8, stridePhase: step }),
          atlan: {
            active: true,
            hullHp: 280,
            maxHullHp: 300,
            specialCharge: 100,
            maxSpecialCharge: 100,
            comboStep: step,
            punchAnimTimer: 0.17,
            dodgeWindowTimer: step === 2 ? 0.2 : 0,
            dodgeCooldown: 0,
            stompCooldown: step === 3 ? 6.0 : 0,
            finisherReady: step === 3,
            titanId: 99,
          },
        }),
        0.016,
      );
      expect(infantryRoot?.isEnabled()).toBe(false);
      expect(atlanRoot?.isEnabled()).toBe(true);
      expect(vm.getActiveMuzzleWorldPosition(muzzleOut)).toBe(false);
      if (step === 1) {
        expect((atlanLeft?.position.z ?? 0) > (atlanRight?.position.z ?? 0)).toBe(true);
      } else {
        expect((atlanRight?.position.z ?? 0) > (atlanLeft?.position.z ?? 0)).toBe(true);
      }
    }

    // Stomp slam pitches gauntlets downward on next frame
    vm.update(
      makeSnapshot({
        simMode: "atlan",
        visualClockSec: 3.8,
        atlan: {
          active: true,
          hullHp: 280,
          maxHullHp: 300,
          specialCharge: 100,
          maxSpecialCharge: 100,
          comboStep: 0,
          punchAnimTimer: 0,
          dodgeWindowTimer: 0,
          dodgeCooldown: 0,
          stompCooldown: 5.8,
          finisherReady: true,
          titanId: 99,
        },
      }),
      0.16,
    );
    expect(atlanLeft?.rotation.x ?? 0).toBeGreaterThan(0.2);
    expect(atlanRight?.rotation.x ?? 0).toBeGreaterThan(0.2);

    vm.dispose();
    vm.dispose();
    expect(() => {
      vm.update(makeSnapshot(), 0.016);
    }).not.toThrow();

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("mounts all .glb viewmodels including mirrored vm-atlan-gauntlet dual fists and drives sculpted sub-parts", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("hb-vm-cam", new Vector3(0, PLAYER_EYE_HEIGHT, 12), scene);
    const catalog = new HellbreakerModelCatalog(scene, { loader: createViewmodelMockLoader() });
    await catalog.load().promise;

    const vm = new HellbreakerViewmodels3d(scene, camera, catalog);

    // Procedural fallbacks disabled once .glb viewmodels mount (including both Atlan fists!)
    expect(scene.getTransformNodeByName("hb-vm-shield-fb")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-vm-fb-combat-shotgun")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-vm-fb-cycler")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-vm-melee-fb-gauntlet")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-vm-melee-fb-flail")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-vm-melee-fb-dreadmace")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-vm-atlan-fb-l")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-vm-atlan-fb-r")?.isEnabled()).toBe(false);

    // Left and right Atlan .glb gauntlets are mirrored along X so both thumbs face inward
    const atlanLeftGlbRoot = scene.getTransformNodeByName("hb-vm-atlan-glb-l_root");
    const atlanRightGlbRoot = scene.getTransformNodeByName("hb-vm-atlan-glb-r_root");
    expect(atlanLeftGlbRoot?.scaling.x ?? 0).toBeGreaterThan(0);
    expect(atlanRightGlbRoot?.scaling.x ?? 0).toBeLessThan(0);

    // SawTeethRing spins and retracts/extends cleanly on .glb Shield Saw
    const sawTeeth = scene
      .getTransformNodeByName("hb-vm-shield-root")
      ?.getChildMeshes(false)
      .find((m) => m.name.includes("SawTeethRing"));
    expect(sawTeeth).toBeDefined();
    expect(sawTeeth?.rotationQuaternion).toBeNull();

    // Combat Shotgun PumpForend slides during cooldown rack
    vm.update(
      makeSnapshot({
        player: makePlayer({
          equippedWeapon: "combat-shotgun",
          weaponCooldown: 0.25,
          shieldRaiseProgress: 1,
        }),
      }),
      0.05,
    );
    expect(sawTeeth?.rotation.z).toBeGreaterThan(0.5);
    expect(sawTeeth?.scaling.x).toBeCloseTo(1.06, 2);

    // Shredder GrinderDrum rotates on fire
    vm.update(
      makeSnapshot({
        player: makePlayer({
          equippedWeapon: "shredder",
          weaponRecoil: 0.7,
          muzzleFlashTimer: 0.05,
        }),
      }),
      0.05,
    );
    const drum = scene
      .getTransformNodeByName("hb-vm-slot-shredder")
      ?.getChildMeshes(false)
      .find((m) => m.name.includes("GrinderDrum"));
    expect(drum?.rotation.x).toBeGreaterThan(0.5);

    // Chainshot ChainSphere spins & swells when charged; Impaler BrassDrum & BFC BowLimbs animate
    vm.update(
      makeSnapshot({
        player: makePlayer({ equippedWeapon: "chainshot", chainshotCharge: 0.9 }),
      }),
      0.05,
    );
    const sphere = scene
      .getTransformNodeByName("hb-vm-slot-chainshot")
      ?.getChildMeshes(false)
      .find((m) => m.name.includes("ChainSphere"));
    expect(sphere?.scaling.x).toBeGreaterThan(1.1);

    vm.update(
      makeSnapshot({
        player: makePlayer({ equippedWeapon: "impaler", weaponRecoil: 0.6 }),
      }),
      0.05,
    );
    const brassDrum = scene
      .getTransformNodeByName("hb-vm-slot-impaler")
      ?.getChildMeshes(false)
      .find((m) => m.name.includes("BrassDrum"));
    expect(brassDrum?.rotation.z).toBeGreaterThan(0.4);

    vm.update(
      makeSnapshot({
        player: makePlayer({ equippedWeapon: "bfc", weaponRecoil: 0.8 }),
      }),
      0.05,
    );
    const bowLimbs = scene
      .getTransformNodeByName("hb-vm-slot-bfc")
      ?.getChildMeshes(false)
      .find((m) => m.name.includes("BowLimbs"));
    expect(bowLimbs?.scaling.x).toBeLessThan(0.96);

    // Cycler scales HeatVentEmber with heat while retaining cyan arc overlay
    vm.update(
      makeSnapshot({
        visualClockSec: 1.5,
        player: makePlayer({
          equippedWeapon: "cycler",
          acceleratorHeat: 0.9,
          muzzleFlashTimer: 0.04,
        }),
      }),
      0.016,
    );
    const heat = scene
      .getTransformNodeByName("hb-vm-slot-cycler")
      ?.getChildMeshes(false)
      .find((m) => m.name.includes("HeatVentEmber"));
    expect(heat?.scaling.x).toBeGreaterThan(1.1);
    expect(scene.getTransformNodeByName("hb-vm-cycler-arcs")?.isEnabled()).toBe(true);

    // Atlan ReactorVents pulse on finisherReady
    vm.update(
      makeSnapshot({
        simMode: "atlan",
        visualClockSec: 0.13,
        atlan: {
          active: true,
          hullHp: 300,
          maxHullHp: 300,
          specialCharge: 100,
          maxSpecialCharge: 100,
          comboStep: 0,
          punchAnimTimer: 0,
          dodgeWindowTimer: 0,
          dodgeCooldown: 0,
          stompCooldown: 0,
          finisherReady: true,
          titanId: 1,
        },
      }),
      0.016,
    );
    const leftVents = scene
      .getTransformNodeByName("hb-vm-atlan-fist-l")
      ?.getChildMeshes(false)
      .find((m) => m.name.includes("ReactorVents"));
    expect(leftVents?.scaling.x).toBeGreaterThan(1.05);

    vm.onModelsLoaded();

    vm.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("swaps all viewmodel .glb assets cleanly across partial staggered async loading without leaving fallbacks stuck", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("hb-vm-cam", new Vector3(0, PLAYER_EYE_HEIGHT, 12), scene);

    const baseLoader = createViewmodelMockLoader();
    const pendingResolvers: (() => void)[] = [];
    const staggeredLoader: ModelContainerLoader = (source, sc) => {
      const srcText = typeof source === "string" ? source : "vm";
      // Frame 1: ONLY vm-shield-saw resolves; all firearms, melees & Atlan gauntlets resolve on Frame 2!
      if (srcText.includes("vm-shield-saw")) {
        return baseLoader(source, sc);
      }
      return new Promise((resolve, reject) => {
        pendingResolvers.push(() => {
          baseLoader(source, sc).then(resolve, reject);
        });
      });
    };

    const catalog = new HellbreakerModelCatalog(scene, { loader: staggeredLoader });
    const vm = new HellbreakerViewmodels3d(scene, camera, catalog);

    const loadAllPromise = catalog.load({ concurrency: catalog.getTotalCount() }).promise;
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(catalog.getLoadedCount()).toBe(1);
    expect(catalog.isLoaded("vm-shield-saw")).toBe(true);
    expect(catalog.isLoaded("vm-combat-shotgun")).toBe(false);

    // Frame 1: ONLY Shield Saw swaps; firearms/melees/Atlan stay on fallbacks (check local isEnabled(false) since inactive slots have disabled parent roots)
    vm.onModelsLoaded();
    expect(scene.getTransformNodeByName("hb-vm-shield-fb")?.isEnabled(false)).toBe(false);
    expect(scene.getTransformNodeByName("hb-vm-fb-combat-shotgun")?.isEnabled(false)).toBe(true);
    expect(scene.getTransformNodeByName("hb-vm-fb-cycler")?.isEnabled(false)).toBe(true);
    expect(scene.getTransformNodeByName("hb-vm-melee-fb-gauntlet")?.isEnabled(false)).toBe(true);
    expect(scene.getTransformNodeByName("hb-vm-melee-fb-dreadmace")?.isEnabled(false)).toBe(true);
    expect(scene.getTransformNodeByName("hb-vm-atlan-fb-l")?.isEnabled(false)).toBe(true);
    expect(scene.getTransformNodeByName("hb-vm-atlan-fb-r")?.isEnabled(false)).toBe(true);
    const shieldGlbsAfterFrame1 = scene.transformNodes.filter((n) =>
      n.name.startsWith("hb-vm-shield-glb"),
    ).length;
    expect(shieldGlbsAfterFrame1).toBe(1);

    // Frame 2: resolve remaining models
    for (const release of pendingResolvers) {
      release();
    }
    await loadAllPromise;

    vm.onModelsLoaded();
    // All remaining viewmodels swap cleanly (including shared vm-accelerator -> accelerator+cycler & vm-melee-flail -> flail+dreadmace!)
    expect(scene.getTransformNodeByName("hb-vm-fb-combat-shotgun")?.isEnabled(false)).toBe(false);
    expect(scene.getTransformNodeByName("hb-vm-fb-super-shotgun")?.isEnabled(false)).toBe(false);
    expect(scene.getTransformNodeByName("hb-vm-fb-accelerator")?.isEnabled(false)).toBe(false);
    expect(scene.getTransformNodeByName("hb-vm-fb-cycler")?.isEnabled(false)).toBe(false);
    expect(scene.getTransformNodeByName("hb-vm-fb-bfc")?.isEnabled(false)).toBe(false);
    expect(scene.getTransformNodeByName("hb-vm-melee-fb-gauntlet")?.isEnabled(false)).toBe(false);
    expect(scene.getTransformNodeByName("hb-vm-melee-fb-flail")?.isEnabled(false)).toBe(false);
    expect(scene.getTransformNodeByName("hb-vm-melee-fb-dreadmace")?.isEnabled(false)).toBe(false);
    expect(scene.getTransformNodeByName("hb-vm-atlan-fb-l")?.isEnabled(false)).toBe(false);
    expect(scene.getTransformNodeByName("hb-vm-atlan-fb-r")?.isEnabled(false)).toBe(false);

    // Shield Saw was NOT duplicated on Frame 2
    const shieldGlbsAfterFrame2 = scene.transformNodes.filter((n) =>
      n.name.startsWith("hb-vm-shield-glb"),
    ).length;
    expect(shieldGlbsAfterFrame2).toBe(1);

    vm.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("renders Shield Saw parry rim seated inside the beveled rim with rich translucent additive emerald glow and disposes cleanly", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("hb-vm-cam", new Vector3(0, PLAYER_EYE_HEIGHT, 12), scene);
    const catalog = new HellbreakerModelCatalog(scene);
    const vm = new HellbreakerViewmodels3d(scene, camera, catalog);

    const parryGlow = scene.getMeshByName("hb-vm-shield-parry-glow");
    const parryGlowMat = parryGlow?.material as StandardMaterial | null;
    expect(parryGlow).not.toBeNull();
    expect(parryGlowMat).toBeInstanceOf(StandardMaterial);
    expect(parryGlowMat?.disableLighting).toBe(true);
    expect(parryGlowMat?.alphaMode).toBe(Constants.ALPHA_ADD);
    expect(parryGlowMat?.disableDepthWrite).toBe(true);
    expect(parryGlowMat?.alpha ?? 1).toBeGreaterThanOrEqual(0.28);
    expect(parryGlowMat?.alpha ?? 1).toBeLessThanOrEqual(0.34);

    // Seated inside the rear inner bronze bezel (-Z facing player, outer diameter ~0.549, thickness 0.009)
    const ext = parryGlow?.getBoundingInfo().boundingBox.extendSize;
    const outerDiameter = (ext?.x ?? 99) * 2;
    const tubeThickness = (ext?.y ?? 99) * 2;
    expect(outerDiameter).toBeGreaterThanOrEqual(0.53);
    expect(outerDiameter).toBeLessThanOrEqual(0.57);
    expect(tubeThickness).toBeCloseTo(0.009, 3);
    expect(parryGlow?.position.z ?? 99).toBeCloseTo(-0.052, 3);

    // Parry window pulses subtly while staying within 0.28..0.34 alpha and <= 1.02 scale
    vm.update(
      makeSnapshot({
        visualClockSec: 0.5,
        player: makePlayer({
          shieldState: "blocking",
          shieldRaiseProgress: 1,
          parryWindowTimer: 0.2,
          parryFlashTimer: 0,
        }),
      }),
      0.016,
    );
    expect(parryGlow?.isEnabled()).toBe(true);
    expect(parryGlow?.scaling.x ?? 99).toBeLessThanOrEqual(1.02);
    expect(parryGlowMat?.alpha ?? 1).toBeGreaterThanOrEqual(0.28);
    expect(parryGlowMat?.alpha ?? 1).toBeLessThanOrEqual(0.34);

    // Parry flash pops crisply while staying snug (<= 1.02) and translucent (0.28..0.34)
    vm.update(
      makeSnapshot({
        visualClockSec: 0.6,
        player: makePlayer({
          shieldState: "blocking",
          shieldRaiseProgress: 1,
          parryWindowTimer: 0,
          parryFlashTimer: 0.12,
        }),
      }),
      0.016,
    );
    expect(parryGlow?.isEnabled()).toBe(true);
    expect(parryGlow?.scaling.x ?? 99).toBeLessThanOrEqual(1.02);
    expect(parryGlowMat?.alpha ?? 1).toBeGreaterThanOrEqual(0.28);
    expect(parryGlowMat?.alpha ?? 1).toBeLessThanOrEqual(0.34);

    // Idle disables rim cleanly and resets scaling
    vm.update(
      makeSnapshot({
        visualClockSec: 0.8,
        player: makePlayer({ shieldState: "ready", parryWindowTimer: 0, parryFlashTimer: 0 }),
      }),
      0.016,
    );
    expect(parryGlow?.isEnabled()).toBe(false);
    expect(parryGlow?.scaling.x).toBeCloseTo(1, 3);

    vm.dispose();
    expect(scene.getMeshByName("hb-vm-shield-parry-glow")).toBeNull();
    expect(scene.getMaterialByName("hb-vm-mat-parry-glow")).toBeNull();

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });
});

describe("HellbreakerVfx3d (combat, pickup & projectile trail VFX)", () => {
  it("enforces exact 24 parry sparks, translucent additive parry ring (alpha <= 0.55), and zero runtime mesh allocations across all new events and trails", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const vfx = new HellbreakerVfx3d(scene);
    const meshCountBefore = scene.meshes.length;

    // 1. Exact 24 hb-vfx-p-* particles on single shield-parry + parry ring alpha <= 0.55 & ALPHA_ADD
    const baseSnap = makeSnapshot({ worldRevision: 1, visualClockSec: 0 });
    vfx.handleEvents(
      [{ kind: "shield-parry", position: { x: 0, y: 1.5, z: 6 }, reflected: true, heavy: true }],
      baseSnap,
    );
    vfx.update(baseSnap, 0.016);

    const parryRingMat = scene.getMaterialByName(
      "hb-vfx-mat-ring-parry",
    ) as StandardMaterial | null;
    expect(parryRingMat?.alpha ?? 1).toBeGreaterThanOrEqual(0.26);
    expect(parryRingMat?.alpha ?? 1).toBeLessThanOrEqual(0.32);
    expect(parryRingMat?.alphaMode).toBe(Constants.ALPHA_ADD);
    expect(parryRingMat?.disableLighting).toBe(true);
    const activeParryParticles = scene.meshes.filter(
      (m) => m.name.startsWith("hb-vfx-p-") && m.isEnabled(),
    );
    expect(activeParryParticles).toHaveLength(24);
    for (const spark of activeParryParticles) {
      const radialDist = Math.hypot(
        spark.position.x - 0,
        spark.position.y - 1.5,
        spark.position.z - 6,
      );
      expect(radialDist).toBeGreaterThanOrEqual(0.28);
    }
    // Floor-pinned parry shockwave strictly hugs floorY + 0.06 rather than lifting to eye height
    const activeParryRings = scene.meshes.filter(
      (m) => m.name.startsWith("hb-vfx-ring-") && m.isEnabled(),
    );
    expect(activeParryRings.some((r) => Math.abs(r.position.y - 0.06) < 0.02)).toBe(true);

    // 1b. Vacuumed pickup right at player chest pins floor ring to floorY + 0.06 and clamps sparkles >= 1.8m away
    vfx.flush();
    vfx.handleEvents(
      [
        {
          kind: "pickup-collected",
          pickupKind: "armor",
          amount: 15,
          position: { x: baseSnap.player.x, y: baseSnap.player.y + 1.05, z: baseSnap.player.z },
        },
      ],
      baseSnap,
    );
    vfx.update(baseSnap, 0.001);
    const vacuumRings = scene.meshes.filter(
      (m) => m.name.startsWith("hb-vfx-ring-") && m.isEnabled(),
    );
    expect(vacuumRings).toHaveLength(1);
    expect(vacuumRings[0]?.position.y ?? 99).toBeCloseTo(0.06, 2);
    const vacuumSparkles = scene.meshes.filter(
      (m) => m.name.startsWith("hb-vfx-p-") && m.isEnabled(),
    );
    expect(vacuumSparkles.length).toBeGreaterThanOrEqual(8);
    for (const mote of vacuumSparkles) {
      const horizDist = Math.hypot(
        mote.position.x - baseSnap.player.x,
        mote.position.z - baseSnap.player.z,
      );
      expect(horizDist).toBeGreaterThanOrEqual(1.55);
      expect(mote.scaling.x).toBeLessThanOrEqual(0.42);
    }

    // 1c. Additive particle materials stay moderated (<= 0.72 alpha) to prevent white clipping
    const additiveParticleMats = [
      "hb-vfx-mat-parry",
      "hb-vfx-mat-parry-white",
      "hb-vfx-mat-spark",
      "hb-vfx-mat-fire",
      "hb-vfx-mat-daze",
      "hb-vfx-mat-superheat",
      "hb-vfx-mat-plasma",
      "hb-vfx-mat-acid",
      "hb-vfx-mat-gold",
      "hb-vfx-mat-sigil",
    ];
    for (const matName of additiveParticleMats) {
      const mat = scene.getMaterialByName(matName) as StandardMaterial | null;
      expect(mat?.alpha ?? 1).toBeLessThanOrEqual(0.72);
    }

    // 2. Wire all pickup-collected kinds (with explicit position and player-relative fallback)
    vfx.flush();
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
    const pickupEvents: SimEvent[] = pickupKinds.map((pickupKind, idx) =>
      idx === 0
        ? { kind: "pickup-collected", pickupKind, amount: 25 }
        : {
            kind: "pickup-collected",
            pickupKind,
            amount: 10,
            position: { x: idx - 4, y: 0.6, z: 4 },
          },
    );
    vfx.handleEvents(pickupEvents, baseSnap);
    vfx.update(baseSnap, 0.016);
    expect(
      scene.meshes.filter((m) => m.name.startsWith("hb-vfx-p-") && m.isEnabled()).length,
    ).toBeGreaterThan(20);
    expect(
      scene.meshes.filter((m) => m.name.startsWith("hb-vfx-ring-") && m.isEnabled()).length,
    ).toBeGreaterThan(0);

    // 3. Wire enemy telegraphs, roars, fireballs, melee attacks, projectile impacts, shield-block & player-damage
    vfx.flush();
    const projKinds: readonly ProjectileKind[] = [
      "red-fire",
      "green-surge",
      "reflected-surge",
      "plasma-enemy",
      "acid-glob",
      "chainshot-ball",
      "bfc-bolt",
      "holy-dagger",
      "turret-bolt",
    ];
    const attackEvents: SimEvent[] = [
      { kind: "enemy-telegraph-green", position: { x: -2, y: 1.4, z: -4 }, pan: -0.2 },
      {
        kind: "enemy-telegraph-red",
        enemyKind: "hell-titan",
        position: { x: 0, y: 5.0, z: -12 },
        pan: 0,
      },
      {
        kind: "enemy-telegraph-red",
        enemyKind: "imp-stalker",
        position: { x: 2, y: 1.2, z: -4 },
        pan: 0.2,
      },
      { kind: "enemy-roar", enemyKind: "imp-stalker", position: { x: -3, y: 1.4, z: -5 }, pan: 0 },
      { kind: "enemy-roar", enemyKind: "hell-titan", position: { x: 0, y: 6.0, z: -14 }, pan: 0 },
      {
        kind: "enemy-fireball",
        position: { x: -2, y: 1.4, z: -5 },
        pan: -0.2,
        isGreen: true,
        projectileKind: "green-surge",
        enemyKind: "imp-stalker",
      },
      {
        kind: "enemy-fireball",
        position: { x: 2, y: 1.4, z: -5 },
        pan: 0.2,
        isGreen: false,
        projectileKind: "plasma-enemy",
        enemyKind: "shield-soldier-energy",
      },
      {
        kind: "enemy-fireball",
        position: { x: 3, y: 2.2, z: -8 },
        pan: 0.3,
        isGreen: false,
        projectileKind: "acid-glob",
        enemyKind: "vagary-champion",
      },
      {
        kind: "enemy-fireball",
        position: { x: 0, y: 4.5, z: -12 },
        pan: 0,
        isGreen: false,
        projectileKind: "red-fire",
        enemyKind: "hell-titan",
      },
      {
        kind: "enemy-melee-attack",
        enemyKind: "hell-knight",
        position: { x: 1, y: 1.2, z: 3 },
        isGreen: true,
        hit: false,
        pan: 0.1,
      },
      {
        kind: "enemy-melee-attack",
        enemyKind: "hell-titan",
        position: { x: 0, y: 0.4, z: -8 },
        isGreen: false,
        hit: true,
        pan: 0,
      },
      { kind: "shield-block", absorbed: 24, guardBroken: false },
      { kind: "shield-block", absorbed: 60, guardBroken: true },
      { kind: "player-damage", amount: 18, angleRad: 0.4 },
      ...projKinds.map((projectileKind, idx): SimEvent => ({
        kind: "projectile-impact",
        projectileKind,
        position: { x: idx - 4, y: 0.8, z: -2 },
        hitType: idx % 2 === 0 ? "floor" : "wall",
        pan: 0,
      })),
    ];
    vfx.handleEvents(attackEvents, baseSnap);
    vfx.update(baseSnap, 0.016);
    expect(
      scene.meshes.filter((m) => m.name.startsWith("hb-vfx-gate-debris-") && m.isEnabled()).length,
    ).toBeGreaterThanOrEqual(6);
    expect(
      scene.meshes.filter((m) => m.name.startsWith("hb-vfx-smoke-") && m.isEnabled()).length,
    ).toBeGreaterThan(0);

    // 4. Continuous projectile wake trails (throttled every 0.045s, capped <= 6 per tick, zero allocs)
    vfx.flush();
    const liveProjectiles: ProjectileState[] = projKinds.map((kind, idx) => ({
      id: 50 + idx,
      kind,
      x: idx - 4,
      y: 1.6,
      z: -3,
      vx: 0,
      vy: 0,
      vz: 14,
      radius: kind === "red-fire" ? 0.72 : 0.36,
      damage: 15,
      life: 2.5,
      ownerEnemyId: 1,
      fromPlayer: kind === "reflected-surge" || kind === "chainshot-ball" || kind === "bfc-bolt",
      charged: false,
    }));
    const trailSnap = makeSnapshot({ projectiles: liveProjectiles });
    vfx.update(trailSnap, 0.02);
    expect(
      scene.meshes.filter((m) => m.name.startsWith("hb-vfx-p-") && m.isEnabled()),
    ).toHaveLength(0);
    vfx.update(trailSnap, 0.03);
    const trailActive = scene.meshes.filter((m) => m.name.startsWith("hb-vfx-p-") && m.isEnabled());
    expect(trailActive.length).toBeGreaterThan(0);
    expect(trailActive.length).toBeLessThanOrEqual(6);

    // Zero runtime mesh allocations across all events & trails
    expect(scene.meshes.length).toBe(meshCountBefore);

    // All unlit VFX materials have disableLighting = true
    for (const mat of scene.materials) {
      if (mat instanceof StandardMaterial) {
        expect(mat.disableLighting).toBe(true);
      }
    }

    vfx.dispose();
    expect(scene.meshes.length).toBe(0);
    expect(scene.materials.length).toBe(0);
    scene.dispose();
    engine.dispose();
  });
});
