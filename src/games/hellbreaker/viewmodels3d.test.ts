import { AssetContainer } from "@babylonjs/core/assetContainer";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it } from "vitest";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import { BASE_FOV_RAD, DEFAULT_DIFFICULTY_SLIDERS, PLAYER_EYE_HEIGHT } from "./constants.ts";
import { HellbreakerModelCatalog } from "./modelCatalog.ts";
import type { MeleeWeaponId, PlayerState, SimSnapshot, WeaponId } from "./types.ts";
import { HellbreakerViewmodels3d } from "./viewmodels3d.ts";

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

function makeSnapshot(overrides: Partial<SimSnapshot> = {}): SimSnapshot {
  return {
    worldRevision: 1,
    mode: "playing",
    simMode: "infantry",
    biomeMood: "siege-rain",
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
    } else if (srcText.includes("vm-") && !srcText.includes("melee")) {
      const muzzle = CreateBox("MuzzlePivot", { size: 0.05 }, scene);
      muzzle.position.set(0, 0.08, 0.72);
      muzzle.material = mat;
      scene.removeMesh(muzzle);
      container.meshes.push(muzzle);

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
    }

    scene.removeMaterial(mat);
    container.materials.push(mat);
    return Promise.resolve(container);
  };
}

describe("HellbreakerViewmodels3d", () => {
  it("handles Title hiding, HUD-safe Shield Saw block/parry/charge/break/throw, and enforces <= 4 light caps", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("hb-vm-cam", new Vector3(0, PLAYER_EYE_HEIGHT, 12), scene);
    const catalog = new HellbreakerModelCatalog(scene);
    const vm = new HellbreakerViewmodels3d(scene, camera, catalog);

    const vmRoot = scene.getTransformNodeByName("hb-vm-root");
    const shieldRoot = scene.getTransformNodeByName("hb-vm-shield-root");
    const parryGlow = scene.getMeshByName("hb-vm-shield-parry-glow");
    const shieldPlate = scene.getMeshByName("hb-vm-shield-plate");

    // Material light cap enforcement
    const mats = scene.materials.filter(
      (m): m is StandardMaterial => m instanceof StandardMaterial,
    );
    for (const mat of mats) {
      if (!mat.disableLighting) {
        expect(mat.maxSimultaneousLights).toBeLessThanOrEqual(4);
      }
    }

    // Title mode hides all viewmodels
    vm.update(makeSnapshot({ mode: "title" }), 0.016);
    expect(vmRoot?.isEnabled()).toBe(false);

    // Idle playing pose keeps Shield Saw clear of bottom-left Shield Dial HUD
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
    expect(shieldRoot?.position.x ?? 0).toBeLessThanOrEqual(-0.5);
    expect(shieldRoot?.position.y ?? 0).toBeLessThanOrEqual(-0.3);
    expect(parryGlow?.isEnabled()).toBe(false);

    // Blocking + Parry window moves lower-center-left (clear of center reticle) & enables emerald rim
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
    expect(shieldRoot?.position.x ?? 0).toBeGreaterThan(-0.42);
    expect(shieldRoot?.position.x ?? 0).toBeLessThanOrEqual(-0.34);
    expect(shieldRoot?.position.y ?? 0).toBeLessThanOrEqual(-0.18);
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
    expect(shieldRoot?.position.z ?? 0).toBeGreaterThanOrEqual(0.9);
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
    expect(shieldRoot?.position.y ?? 0).toBeLessThan(-0.42);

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
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("animates all 8 firearms, 0.32-0.38s weapon swap dip/raise, 3 melees, Glory Strike, and Wave 5 Atlan dual fists", () => {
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

    // Cycle all 8 firearms + muzzle flash class color switching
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

    // 0.36s Weapon swap dip/raise: first half shows previousWeapon dipping, second half shows equippedWeapon rising
    const restingY = weaponRoot?.position.y ?? 0;
    vm.update(
      makeSnapshot({
        player: makePlayer({
          previousWeapon: "combat-shotgun",
          equippedWeapon: "super-shotgun",
          weaponSwapDuration: 0.36,
          weaponSwapTimer: 0.27, // 25% progress -> still dipping previousWeapon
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
          weaponSwapTimer: 0.09, // 75% progress -> raising equippedWeapon
        }),
      }),
      0.016,
    );
    expect(vm.getDisplayedWeapon()).toBe("super-shotgun");

    // All 3 Heavy Melees + combo steps 1..4 + Glory Strike execution lunge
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
        expect(scene.getTransformNodeByName(`hb-vm-melee-${meleeId}`)?.isEnabled()).toBe(true);
      }
    }

    // Glory Strike lunge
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

    // Wave 5 Atlan Mech Colossal Dual Fists (hides infantry hands, animates 3-hit combo & dodge)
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
            stompCooldown: 0,
            finisherReady: step === 3,
            titanId: 99,
          },
        }),
        0.016,
      );
      expect(infantryRoot?.isEnabled()).toBe(false);
      expect(atlanRoot?.isEnabled()).toBe(true);
      if (step === 1) {
        expect((atlanLeft?.position.z ?? 0) > (atlanRight?.position.z ?? 0)).toBe(true);
      } else {
        expect((atlanRight?.position.z ?? 0) > (atlanLeft?.position.z ?? 0)).toBe(true);
      }
    }

    vm.dispose();
    vm.dispose();
    expect(() => {
      vm.update(makeSnapshot(), 0.016);
    }).not.toThrow();

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("mounts all .glb viewmodels on onModelsLoaded and drives SawTeethRing, GrinderDrum, HeatVentEmber, and MuzzlePivot", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("hb-vm-cam", new Vector3(0, PLAYER_EYE_HEIGHT, 12), scene);
    const catalog = new HellbreakerModelCatalog(scene, { loader: createViewmodelMockLoader() });
    await catalog.ensureAllLoaded();

    const vm = new HellbreakerViewmodels3d(scene, camera, catalog);

    // Procedural fallbacks disabled once .glb viewmodels mount
    expect(scene.getTransformNodeByName("hb-vm-shield-fb")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-vm-fb-combat-shotgun")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-vm-fb-cycler")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-vm-melee-fb-gauntlet")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-vm-melee-fb-flail")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-vm-melee-fb-dreadmace")?.isEnabled()).toBe(false);

    // SawTeethRing spins and retracts/extends cleanly on .glb Shield Saw
    const sawTeeth = scene
      .getTransformNodeByName("hb-vm-shield-root")
      ?.getChildMeshes(false)
      .find((m) => m.name.includes("SawTeethRing"));
    expect(sawTeeth).toBeDefined();
    expect(sawTeeth?.rotationQuaternion).toBeNull();

    vm.update(
      makeSnapshot({
        player: makePlayer({
          equippedWeapon: "shredder",
          weaponRecoil: 0.7,
          muzzleFlashTimer: 0.05,
          shieldRaiseProgress: 1,
        }),
      }),
      0.05,
    );
    expect(sawTeeth?.rotation.z).toBeGreaterThan(0.2);
    expect(sawTeeth?.scaling.x).toBeCloseTo(1.06, 2);

    // Shredder GrinderDrum rotates on fire
    const drum = scene
      .getTransformNodeByName("hb-vm-slot-shredder")
      ?.getChildMeshes(false)
      .find((m) => m.name.includes("GrinderDrum"));
    expect(drum).toBeDefined();
    expect(drum?.rotation.x).toBeGreaterThan(0.5);

    // Accelerator & Cycler scale HeatVentEmber with heat while Cycler retains cyan arc overlay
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

    // Repeated onModelsLoaded is idempotent
    vm.onModelsLoaded();

    vm.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });
});
