import { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import {
  PATRON_SPAWNS,
  PLAYER_CROUCH_EYE_HEIGHT,
  PLAYER_EYE_HEIGHT,
  WORLD_WEAPON_SPAWNS,
} from "./config.ts";
import { DISCO_LEVEL, PRISON_LEVEL } from "./levels.ts";
import { LEVEL_MODEL_IDS } from "./modelCatalog.ts";
import { BrawlSimulation, type BrawlStateSnapshot, type SimEvent } from "./simulation.ts";
import {
  evaluateFighterFaceRepaint,
  paintVoxelFaceToContext,
  VoxelFighterRig,
  VoxelFighterSharedAssets,
  type FaceCanvasContext,
  type FaceRepaintBudget,
} from "./voxelFighter.ts";
import {
  BarWorldRenderer,
  isHeroEnvShadowCaster,
  selectFighterShadowCaster,
  selectFighterShadowCasters,
} from "./worldRenderer.ts";

interface TestHarness {
  engine: NullEngine;
  scene: Scene;
  sim: BrawlSimulation;
  renderer: BarWorldRenderer;
}

const activeHarnesses: TestHarness[] = [];

function createHarness(options?: {
  startInMenu?: boolean;
  modelLoader?: ModelContainerLoader;
}): TestHarness {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const sim = new BrawlSimulation(options?.startInMenu ?? false, null);
  const renderer = new BarWorldRenderer(
    scene,
    sim,
    options?.modelLoader ? { modelLoader: options.modelLoader } : undefined,
  );
  const harness: TestHarness = { engine, scene, sim, renderer };
  activeHarnesses.push(harness);
  return harness;
}

afterEach(() => {
  while (activeHarnesses.length > 0) {
    const h = activeHarnesses.pop();
    if (!h) continue;
    h.renderer.dispose();
    h.scene.dispose();
    h.engine.dispose();
  }
});

describe("BarWorldRenderer (Headless NullEngine)", () => {
  it("builds the Biker Bar interior with disabled transient FX lights, flush blood decal proto, telemetry stats, and 22 voxel fighters", () => {
    const { scene, sim, renderer } = createHarness({ startInMenu: false });
    const stats = renderer.getStats();

    // 4 always-active scene lights; transient Berserk & Smite/Gunshot FX lights start disabled
    expect(stats.activeLights).toBe(4);
    expect(scene.getLightByName("bar-berserk-fx-light")?.isEnabled()).toBe(false);
    expect(scene.getLightByName("bar-fx-flash-light")?.isEnabled()).toBe(false);
    expect(stats.activeLevelId).toBe("biker-bar");
    expect(stats.fighterCount).toBe(PATRON_SPAWNS.length);
    expect(stats.modelsReady).toBe(true);
    expect(stats.totalModels).toBe(LEVEL_MODEL_IDS["biker-bar"].length);

    // Performance telemetry fields are populated accurately
    expect(stats.drawCalls).toBeGreaterThan(0);
    expect(stats.activeTriangles).toBeGreaterThan(0);
    expect(stats.decodedTextureMb).toBeGreaterThanOrEqual(0);

    // Every StandardMaterial stays within maxSimultaneousLights <= 6, with dynamic/viewmodel/blood at 6
    for (const mat of scene.materials) {
      if (mat instanceof StandardMaterial) {
        expect(mat.maxSimultaneousLights).toBeLessThanOrEqual(6);
      }
    }
    for (const dynMatName of [
      "fp-skin-mat",
      "fp-cuff-mat",
      "fp-sleeve-mat",
      "vfx-voxel-mat",
      "vfx-decal-mat",
      "vfx-severed-limb-mat",
    ]) {
      const mat = scene.getMaterialByName(dynMatName) as StandardMaterial | null;
      expect(mat?.maxSimultaneousLights).toBe(6);
    }

    // Glossy blood decal material uses crisp high-specular wet sheen
    const decalMat = scene.getMaterialByName("vfx-decal-mat") as StandardMaterial | null;
    expect(decalMat?.specularPower).toBeGreaterThanOrEqual(60);

    // Core landmarks & flush blood decal prototype (height <= 0.003m) exist, empty VFX pools disabled
    expect(scene.getMeshByName("main-floor")).not.toBeNull();
    expect(scene.getMeshByName("static-batch-mat-timber-dark")).not.toBeNull();
    expect(scene.getMeshByName("truss-gusset-proto")).not.toBeNull();
    expect(scene.getMeshByName("mezz-spindle-proto")).not.toBeNull();
    expect(scene.getMeshByName("back-steel-ibeam")).not.toBeNull();
    expect(scene.getMeshByName("vfx-voxel-proto")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("vfx-decal-proto")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("vfx-berserk-flame-proto")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("vfx-smite-root")?.isEnabled()).toBe(false);

    const decalProto = scene.getMeshByName("vfx-decal-proto");
    expect(decalProto).not.toBeNull();
    if (decalProto) {
      const bb = decalProto.getBoundingInfo().boundingBox;
      const decalHeight = bb.maximum.y - bb.minimum.y;
      expect(decalHeight).toBeLessThanOrEqual(0.003);
    }

    // Static environment materials & shared fighter vertex-color material are frozen
    expect(scene.getMaterialByName("mat-timber-dark")?.isFrozen).toBe(true);
    expect(scene.getMaterialByName("fighter-shared-vcol")?.isFrozen).toBe(true);

    // Syncing once creates pickup visuals for all world spawns & activates deeper fighter contact shadows
    renderer.sync(sim.getStateSnapshot(), [], 1 / 60);
    expect(renderer.getStats().pickupCount).toBe(WORLD_WEAPON_SPAWNS.length);
    expect(scene.getMeshByName("fighter-contact-shadow-proto")?.isEnabled()).toBe(true);
    const contactMat = scene.getMaterialByName(
      "fighter-contact-shadow-mat",
    ) as StandardMaterial | null;
    expect(contactMat?.alpha).toBeCloseTo(0.56, 2);
  });

  it("handles menu camera vs first-person camera, crouch eye height, and dynamic zone accent lighting", () => {
    const { sim, renderer } = createHarness({ startInMenu: true });
    const cam = renderer.getCamera();

    // Menu scenic overview camera
    renderer.sync(sim.getStateSnapshot(), [], 0.1);
    expect(cam.position.y).toBeGreaterThan(3.0);

    // Start playing -> snaps camera to first-person player eye
    sim.startGame();
    renderer.sync(sim.getStateSnapshot(), sim.consumeEvents(), 0.05);
    expect(cam.position.x).toBeCloseTo(sim.playerX, 1);
    expect(cam.position.z).toBeCloseTo(sim.playerZ, 1);
    expect(cam.position.y).toBeCloseTo(PLAYER_EYE_HEIGHT, 1);

    // Crouch smoothly lowers camera toward PLAYER_CROUCH_EYE_HEIGHT
    const crouchSnap = {
      ...sim.getStateSnapshot(),
      isCrouching: true,
    } as BrawlStateSnapshot;
    for (let i = 0; i < 20; i += 1) {
      renderer.sync(crouchSnap, [], 0.05);
    }
    expect(cam.position.y).toBeLessThan(PLAYER_EYE_HEIGHT - 0.35);
    expect(cam.position.y).toBeGreaterThanOrEqual(PLAYER_CROUCH_EYE_HEIGHT - 0.08);

    // Move across all 4 zones to verify dynamic 4th accent light transitions cleanly
    const poses: readonly [number, number, number][] = [
      [9.0, 0.55, -5.2], // stage
      [0.0, 3.2, 6.8], // mezzanine
      [0.0, 0.0, 11.5], // backroom
      [0.0, 0.0, 0.0], // main-hall
    ];
    for (const [x, y, z] of poses) {
      sim.setPlayerPose(x, y, z, 0, 0);
      renderer.sync(sim.getStateSnapshot(), [], 0.08);
    }
    expect(renderer.getStats().activeLights).toBe(4);
  });

  it("animates wrapped-finger FP weapons (including new firearms & broken-cue/wood-leg), blood staining, slash ribbon, Berserk flames, and Smite aim/strike", () => {
    const { scene, sim, renderer } = createHarness({ startInMenu: false });
    const cam = renderer.getCamera();

    // Unarmed combo & heavy charge
    sim.isChargingAttack = true;
    sim.heavyChargeSec = 0.45;
    renderer.sync(sim.getStateSnapshot(), [], 0.05);

    sim.isChargingAttack = false;
    sim.heavyChargeSec = 0;
    sim.swingTimer = 0.18;
    sim.swingDuration = 0.3;
    sim.swingComboStep = 1;
    renderer.sync(sim.getStateSnapshot(), [], 0.05);
    sim.swingComboStep = 2;
    renderer.sync(sim.getStateSnapshot(), [], 0.05);

    // Blocking & Front Kick
    sim.isBlocking = true;
    sim.kickTimer = 0.16;
    renderer.sync(sim.getStateSnapshot(), [], 0.05);
    sim.isBlocking = false;
    sim.kickTimer = 0;

    // Equip all weapons (including broken-cue, wood-leg, shotgun, pistol) + verify slash ribbon & blood staining
    for (const weaponId of [
      "beer-bottle",
      "broken-bottle",
      "pool-cue",
      "broken-cue",
      "wood-leg",
      "wooden-chair",
      "machete",
      "katana",
      "pimp-cane",
      "nunchucks",
      "police-baton",
      "cafeteria-tray",
      "dumbbell",
      "shotgun",
      "pistol",
    ] as const) {
      sim.equipWeapon(weaponId);
      sim.swingDuration = 0.36;
      for (const rem of [0.32, 0.2, 0.06]) {
        sim.swingTimer = rem;
        const snap = {
          ...sim.getStateSnapshot(),
          weaponBloodLevel: 0.75,
          hitstopRemainingSec: rem === 0.2 ? 0.04 : 0,
        } as BrawlStateSnapshot;
        renderer.sync(snap, [], 0.03);
      }
    }
    expect(scene.getMeshByName("fp-blood-knuckle-r")?.isEnabled()).toBe(true);

    // Gunshot triggers muzzle flash & transient FX light, then cleanly disables both
    sim.equipWeapon("shotgun");
    const gunshotEvent = {
      type: "gunshot",
      weaponId: "shotgun",
      x: 0,
      y: 1.5,
      z: -3,
      dirX: 0,
      dirY: 0,
      dirZ: 1,
      byPlayer: true,
    } as unknown as SimEvent;
    renderer.sync(sim.getStateSnapshot(), [gunshotEvent], 0.016);
    expect(scene.getTransformNodeByName("fp-muzzle-flash-root")?.isEnabled()).toBe(true);
    expect(scene.getLightByName("bar-fx-flash-light")?.isEnabled()).toBe(true);
    for (let i = 0; i < 6; i += 1) {
      renderer.sync(sim.getStateSnapshot(), [], 0.05);
    }
    expect(scene.getTransformNodeByName("fp-muzzle-flash-root")?.isEnabled()).toBe(false);
    expect(scene.getLightByName("bar-fx-flash-light")?.isEnabled()).toBe(false);

    // Smite finger-gun aiming pose activates cyan finger-tip indicator
    const smiteAimSnap = {
      ...sim.getStateSnapshot(),
      smiteAiming: true,
      smiteAimRemainingSec: 1.8,
    } as BrawlStateSnapshot;
    renderer.sync(smiteAimSnap, [], 0.03);
    expect(scene.getMeshByName("fp-smite-aim-tip")?.isEnabled()).toBe(true);

    // Verify crisp tapered crescent slash arc: peak 25% only, alpha ~0.34 (<= 0.38), compact scale, warm white-gold
    sim.equipWeapon("machete");
    sim.swingDuration = 1.0;
    sim.swingIsHeavy = true;
    const slashMesh = scene.getMeshByName("fp-slash-arc-ribbon");
    const slashMat = scene.getMaterialByName("fp-slash-arc-mat") as StandardMaterial | null;
    expect(slashMesh).not.toBeNull();
    expect(slashMat).not.toBeNull();

    // Early windup (p = 0.22) -> hidden
    sim.swingTimer = 0.78;
    renderer.sync(sim.getStateSnapshot(), [], 0.016);
    expect(slashMesh?.isEnabled()).toBe(false);

    // Peak 25% (p = 0.425) -> visible, crisp white-gold crescent, alpha ~0.34-0.36, compact scale
    sim.swingTimer = 0.575;
    renderer.sync(sim.getStateSnapshot(), [], 0.016);
    expect(slashMesh?.isEnabled()).toBe(true);
    expect(slashMat?.alpha ?? 0).toBeGreaterThanOrEqual(0.3);
    expect(slashMat?.alpha ?? 1).toBeLessThanOrEqual(0.38);
    expect(slashMesh?.scaling.x ?? 2).toBeLessThanOrEqual(0.7);
    expect(slashMat?.emissiveColor.g ?? 0).toBeGreaterThanOrEqual(0.75);
    expect(slashMat?.emissiveColor.b ?? 0).toBeGreaterThanOrEqual(0.7);

    // Late follow-through (p = 0.58) -> hidden again
    sim.swingTimer = 0.42;
    renderer.sync(sim.getStateSnapshot(), [], 0.016);
    expect(slashMesh?.isEnabled()).toBe(false);
    sim.swingTimer = 0;
    sim.swingIsHeavy = false;

    // Trigger Berserk -> FOV widens, incandescent white-gold fists -> glowing orange wrists -> crimson forearms, boosted firelight
    sim.setRage(100);
    sim.triggerPower("berserk", false);
    const berserkEvents = sim.consumeEvents();
    const baseFov = cam.fov;
    for (let i = 0; i < 6; i += 1) {
      renderer.sync(sim.getStateSnapshot(), i === 0 ? berserkEvents : [], 0.08);
    }
    expect(cam.fov).toBeGreaterThan(baseFov);
    expect(scene.getMeshByName("vfx-berserk-flame-proto")?.isEnabled()).toBe(true);
    const berserkLight = scene.getLightByName("bar-berserk-fx-light");
    expect(berserkLight?.isEnabled()).toBe(true);
    expect(berserkLight?.intensity ?? 0).toBeGreaterThanOrEqual(3.7);
    expect(berserkLight?.range ?? 0).toBeGreaterThanOrEqual(14);
    expect(renderer.getStats().activeLights).toBe(5);

    const fpSkinMat = scene.getMaterialByName("fp-skin-mat") as StandardMaterial | null;
    const fpForearmMidMat = scene.getMaterialByName(
      "fp-forearm-mid-mat",
    ) as StandardMaterial | null;
    const fpSleeveMat = scene.getMaterialByName("fp-sleeve-mat") as StandardMaterial | null;
    const fpCuffMat = scene.getMaterialByName("fp-cuff-mat") as StandardMaterial | null;
    // Rich golden-yellow (#FDD502) -> molten orange emissives with low blue channel (no white bloom clipping!)
    expect(fpSkinMat?.emissiveColor.r ?? 0).toBeGreaterThanOrEqual(1.6);
    expect(fpSkinMat?.emissiveColor.g ?? 0).toBeGreaterThanOrEqual(1.1);
    expect(fpSkinMat?.emissiveColor.b ?? 1).toBeLessThanOrEqual(0.2);
    expect(fpForearmMidMat?.emissiveColor.r ?? 0).toBeGreaterThanOrEqual(1.3);
    expect(fpSleeveMat?.emissiveColor.r ?? 0).toBeGreaterThan(0.35);
    expect(fpCuffMat?.emissiveColor.r ?? 0).toBeGreaterThan(0.5);

    // Symmetric wide glowing boxing guard in idle Berserk
    const leftPivot = scene.getTransformNodeByName("fp-arm-left");
    const rightPivot = scene.getTransformNodeByName("fp-arm-right");
    expect(leftPivot).not.toBeNull();
    expect(rightPivot).not.toBeNull();
    if (leftPivot && rightPivot) {
      expect(Math.abs(leftPivot.position.x + rightPivot.position.x)).toBeLessThan(0.06);
      expect(Math.abs(leftPivot.position.y - rightPivot.position.y)).toBeLessThan(0.02);
      expect(Math.abs(leftPivot.position.z - rightPivot.position.z)).toBeLessThan(0.02);
    }

    // End Berserk -> disables Berserk point light cleanly and restores fist/sleeve/cuff emissives to zero
    sim.berserkTimer = 0;
    for (let i = 0; i < 12; i += 1) {
      renderer.sync(sim.getStateSnapshot(), i === 0 ? [{ type: "berserkEnd" }] : [], 0.08);
    }
    expect(scene.getLightByName("bar-berserk-fx-light")?.isEnabled()).toBe(false);
    expect(fpSkinMat?.emissiveColor.r ?? 1).toBe(0);
    expect(fpForearmMidMat?.emissiveColor.r ?? 1).toBe(0);
    expect(fpSleeveMat?.emissiveColor.r ?? 1).toBe(0);
    expect(fpCuffMat?.emissiveColor.r ?? 1).toBe(0);
    expect(renderer.getStats().activeLights).toBe(4);
  });

  it("triggers multi-strand Smite plasma arcs, 2.5x denser 240-cube charcoal/crimson/ember debris storm, and deterministic scrub progress", () => {
    const { scene, sim, renderer } = createHarness({ startInMenu: false });

    renderer.triggerSmiteVisual(-1.6, 0, -0.8, 2.6);
    renderer.setSmiteVisualProgress(0.18);

    expect(scene.getTransformNodeByName("vfx-smite-root")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("vfx-smite-arc-proto")).not.toBeNull();
    expect(scene.getMeshByName("vfx-smite-rib-0")).toBeNull();
    const smiteFlashLight = scene.getLightByName("bar-fx-flash-light");
    expect(smiteFlashLight?.isEnabled()).toBe(true);
    expect(smiteFlashLight?.intensity ?? 0).toBeGreaterThanOrEqual(4.0);
    expect(smiteFlashLight?.range ?? 0).toBeGreaterThanOrEqual(18);
    const smiteCoreMat = scene.getMaterialByName("vfx-smite-core-mat") as StandardMaterial | null;
    expect(smiteCoreMat?.emissiveColor.b ?? 0).toBeGreaterThanOrEqual(3.0);
    expect(renderer.getStats().activeBloodVoxels).toBeGreaterThanOrEqual(220);
    expect(renderer.getStats().activeBloodDecals).toBeGreaterThanOrEqual(10);

    // Advance until Smite beam finishes & FX light turns off
    for (let i = 0; i < 20; i += 1) {
      renderer.sync(sim.getStateSnapshot(), [], 0.05);
    }
    expect(scene.getTransformNodeByName("vfx-smite-root")?.isEnabled()).toBe(false);
    expect(scene.getLightByName("bar-fx-flash-light")?.isEnabled()).toBe(false);

    // Slash sparks helper spawns golden spark voxels immediately
    const beforeSparks = renderer.getStats().activeBloodVoxels;
    renderer.triggerSlashSparkVisual(0, 1.4, -2);
    expect(renderer.getStats().activeBloodVoxels).toBeGreaterThan(beforeSparks);
  });

  it("spawns bimodal blood, tabletop/wall splatters, severed heads & arms, destructible props, debris, sparks, shockwave, and flushes on reset", () => {
    const { scene, sim, renderer } = createHarness({ startInMenu: false });

    // Attach mock destructibleProps on sim if not yet populated by Shard 1
    const carrier = sim as unknown as {
      destructibleProps?: {
        id: string;
        kind: "table" | "bar-stool" | "wooden-chair" | "glass-partition";
        x: number;
        y: number;
        z: number;
        rotY: number;
        radius: number;
        breakMaterial: "wood" | "glass" | "metal";
        hp: number;
        maxHp: number;
        broken: boolean;
      }[];
    };
    const injectedProps = !Array.isArray(carrier.destructibleProps);
    if (injectedProps) {
      carrier.destructibleProps = [
        {
          id: "test-table-1",
          kind: "table",
          x: -2,
          y: 0,
          z: -2,
          rotY: 0,
          radius: 0.7,
          breakMaterial: "wood",
          hp: 40,
          maxHp: 40,
          broken: false,
        },
        {
          id: "test-glass-1",
          kind: "glass-partition",
          x: 2,
          y: 0,
          z: -2,
          rotY: 0.5,
          radius: 0.75,
          breakMaterial: "glass",
          hp: 20,
          maxHp: 20,
          broken: false,
        },
        {
          id: "test-stool-1",
          kind: "bar-stool",
          x: -3,
          y: 0,
          z: -3,
          rotY: 0,
          radius: 0.35,
          breakMaterial: "wood",
          hp: 25,
          maxHp: 25,
          broken: false,
        },
      ];
    }

    const events: SimEvent[] = [
      {
        type: "bloodBurst",
        x: 0,
        y: 1.4,
        z: 0,
        dirX: 0,
        dirZ: 1,
        count: 28,
        heavy: true,
        sharp: true,
      },
      {
        type: "bloodSplatter",
        x: 0.2,
        y: 0.01,
        z: 0.3,
        normalX: 0,
        normalY: 1,
        normalZ: 0,
        scale: 0.42,
        count: 4,
      },
      {
        type: "bloodSplatter",
        x: 11.98,
        y: 1.5,
        z: 0.8,
        normalX: -1,
        normalY: 0,
        normalZ: 0,
        scale: 0.36,
        count: 2,
      },
      {
        type: "dismember",
        targetId: "bar-biker-1",
        limb: "head",
        x: 0.5,
        y: 1.55,
        z: -1.2,
        dirX: 0.3,
        dirZ: 0.95,
        skinHex: "#DCA682",
        shirtHex: "#211D34",
        hairHex: "#241914",
      } as unknown as SimEvent,
      {
        type: "dismember",
        targetId: "bar-biker-2",
        limb: "leftArm",
        x: -0.6,
        y: 1.25,
        z: -1.4,
        dirX: -0.5,
        dirZ: 0.85,
        skinHex: "#BC9F7D",
        shirtHex: "#2A2C34",
        hairHex: "#1E1A18",
      } as unknown as SimEvent,
      {
        type: "weaponBreak",
        weaponId: "beer-bottle",
        material: "glass",
        x: 1,
        y: 1.2,
        z: -1,
      },
      {
        type: "weaponBreak",
        weaponId: "wooden-chair",
        material: "wood",
        x: -1,
        y: 1.1,
        z: -2,
      },
      {
        type: "weaponBreak",
        weaponId: "machete",
        material: "metal",
        x: 0,
        y: 1.1,
        z: -2,
      },
      {
        type: "worldImpact",
        x: 1.2,
        y: 1.2,
        z: 0.5,
        material: "metal",
        weaponId: "machete",
      } as unknown as SimEvent,
      {
        type: "propBreak",
        propId: "test-glass-1",
        kind: "glass-partition",
        material: "glass",
        x: 2,
        y: 0,
        z: -2,
      } as unknown as SimEvent,
      { type: "parry", attackerId: "bar-biker-1", x: -2, y: 1.3, z: -1 },
      { type: "shockwave", x: 0, y: 1.0, z: 0, radius: 4.8 },
      { type: "kick", x: 0, y: 0.8, z: 0, dirX: 0, dirZ: 1, isKoKick: false },
      { type: "playerHurt", damage: 12, blocked: false, fromX: 1, fromZ: 1 },
      {
        type: "hit",
        targetId: "bar-biker-1",
        zone: "head",
        x: 0,
        y: 1.5,
        z: -1,
        dirX: 0,
        dirZ: 1,
        damage: 45,
        sharp: true,
        heavy: true,
        ko: true,
        headshot: true,
        byPlayer: true,
        weaponId: "machete",
      },
    ];

    renderer.sync(sim.getStateSnapshot(), events, 0.05);
    const afterBurst = renderer.getStats();
    expect(afterBurst.activeBloodVoxels).toBeGreaterThan(60);
    expect(afterBurst.activeBloodDecals).toBeGreaterThanOrEqual(8);
    expect(scene.getTransformNodeByName("vfx-severed-root-0")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("vfx-severed-root-1")?.isEnabled()).toBe(true);

    // Verify destructible prop visuals transition intact -> damaged -> broken
    if (carrier.destructibleProps && carrier.destructibleProps.length >= 2) {
      const p0 = carrier.destructibleProps[0];
      const p1 = carrier.destructibleProps[1];
      if (p0 && p1) {
        expect(scene.getTransformNodeByName(`destructible-root-${p0.id}`)).not.toBeNull();
        p0.hp = Math.max(1, p0.maxHp - 15);
        p1.broken = true;
        renderer.sync(sim.getStateSnapshot(), [], 0.05);
        expect(scene.getTransformNodeByName(`destructible-root-${p0.id}`)?.rotation.z).toBeCloseTo(
          0.08,
          2,
        );
        expect(scene.getTransformNodeByName(`destructible-root-${p1.id}`)).toBeNull();
      }
    }

    // Step physics so flying cubes, severed limbs, and shockwave bounce & settle
    for (let i = 0; i < 40; i += 1) {
      renderer.sync(sim.getStateSnapshot(), [], 0.05);
    }

    // Spawn test chaos (damaged & KO'd fighters across all zones)
    sim.spawnTestChaos(4);
    renderer.sync(sim.getStateSnapshot(), sim.consumeEvents(), 0.05);

    // Exercise every fighter AI pose branch directly
    const p0 = sim.patrons[0];
    const p1 = sim.patrons[1];
    const p2 = sim.patrons[2];
    const p3 = sim.patrons[3];
    if (p0 && p1 && p2 && p3) {
      p0.state = "windup";
      p1.state = "staggered";
      p2.state = "chase";
      p2.vx = 2.5;
      p2.weaponId = "baseball-bat";
      p3.state = "recover";
      p3.swingTimer = 0.2;
      p3.swingDuration = 0.35;
      p3.bloodLevel = 0.85;
      p3.zoneHits.head = 3;
      p3.zoneHits.torso = 3;
      p3.zoneHits.leftArm = 2;
      p3.zoneHits.rightArm = 2;
    }
    renderer.sync(sim.getStateSnapshot(), [], 0.05);

    // Exercise thrown projectile visual creation & cleanup
    sim.projectiles.push({
      id: "proj-test-1",
      weaponId: "beer-bottle",
      durability: 1,
      x: 0,
      y: 1.5,
      z: -2,
      vx: 0,
      vy: 0,
      vz: 12,
      yaw: 0,
      spin: 2.5,
      ageSec: 0.1,
      fromPlayer: true,
    });
    renderer.sync(sim.getStateSnapshot(), [], 0.05);
    expect(renderer.getStats().projectileCount).toBe(1);

    sim.projectiles.length = 0;
    renderer.sync(sim.getStateSnapshot(), [], 0.05);
    expect(renderer.getStats().projectileCount).toBe(0);

    // Resetting simulation increments worldRevision -> flushes all blood voxels, decals, severed limbs cleanly
    // and pools/reuses existing VoxelFighterRig instances in place on same-level restart!
    const existingRootNode = scene.getTransformNodeByName(
      `fighter-${sim.patrons[0]?.id ?? ""}-root`,
    );
    expect(existingRootNode).not.toBeNull();

    sim.resetRun(false);
    renderer.sync(sim.getStateSnapshot(), sim.consumeEvents(), 0.05);
    const afterReset = renderer.getStats();
    expect(afterReset.activeBloodVoxels).toBe(0);
    expect(afterReset.activeBloodDecals).toBe(0);
    expect(afterReset.fighterCount).toBe(PATRON_SPAWNS.length);
    expect(scene.getMeshByName("vfx-voxel-proto")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("vfx-decal-proto")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("vfx-severed-root-0")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName(`fighter-${sim.patrons[0]?.id ?? ""}-root`)).toBe(
      existingRootNode,
    );
  });

  it("upgrades static landmarks, pickups, and held weapons when compiled models load via loader", async () => {
    const mockLoader: ModelContainerLoader = (_source, scene) => {
      const container = new AssetContainer(scene);
      const mesh = CreateBox("mock-glb-mesh", { size: 0.3 }, scene);
      const mat = new StandardMaterial("mock-glb-mat", scene);
      mesh.material = mat;
      container.meshes.push(mesh);
      container.materials.push(mat);
      scene.removeMesh(mesh);
      return Promise.resolve(container);
    };

    const { scene, sim, renderer } = createHarness({ startInMenu: false, modelLoader: mockLoader });
    await new Promise((resolve) => setTimeout(resolve, 10));

    sim.equipWeapon("machete");
    renderer.sync(sim.getStateSnapshot(), [], 0.05);

    const stats = renderer.getStats();
    expect(stats.modelsReady).toBe(true);
    expect(stats.loadedModels).toBe(LEVEL_MODEL_IDS["biker-bar"].length);
    expect(scene.getTransformNodeByName("prop-fallback-moose-head-wall")).toBeNull();
    expect(scene.getMeshByName("moose-fb-plaque")).toBeNull();

    // Switching to Disco & Prison lazily loads each level's exclusive models and upgrades landmarks
    sim.selectLevel("disco", true);
    renderer.sync(sim.getStateSnapshot(), [], 0.05);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(renderer.getStats().activeLevelId).toBe("disco");
    expect(renderer.getStats().loadedModels).toBe(LEVEL_MODEL_IDS.disco.length);
    expect(scene.getMeshByName("disco-floor-ring-1")).not.toBeNull();
    expect(scene.getTransformNodeByName("prop-fallback-disco-ball-center")).toBeNull();

    sim.selectLevel("prison", true);
    renderer.sync(sim.getStateSnapshot(), [], 0.05);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(renderer.getStats().activeLevelId).toBe("prison");
    expect(renderer.getStats().loadedModels).toBe(LEVEL_MODEL_IDS.prison.length);
    expect(scene.getMeshByName("prison-floor-sage-slab")).not.toBeNull();
    expect(scene.getTransformNodeByName("prop-fallback-prison-table-1")).toBeNull();

    for (const weaponId of [
      "pimp-cane",
      "nunchucks",
      "police-baton",
      "cafeteria-tray",
      "dumbbell",
      "shotgun",
      "pistol",
      "broken-cue",
      "wood-leg",
    ] as const) {
      sim.startGame();
      sim.equipWeapon(weaponId);
      renderer.sync(sim.getStateSnapshot(), [], 0.05);
    }
  });

  it("switches levels biker-bar -> disco -> prison -> biker-bar with zero resource leaks and animates Disco LED floor", () => {
    const { scene, sim, renderer } = createHarness({ startInMenu: true });

    // Establish Biker Bar baseline after first sync
    renderer.sync(sim.getStateSnapshot(), [], 0.05);
    const baselineMeshes = scene.meshes.length;
    const baselineMaterials = scene.materials.length;
    const baselineNodes = scene.transformNodes.length;
    const baselineTextures = scene.textures.length;

    // 1. Switch to The Disco (includes optional regional LED floor bounce light)
    sim.selectLevel("disco", true);
    renderer.sync(sim.getStateSnapshot(), [], 0.0);
    expect(renderer.getStats().activeLevelId).toBe("disco");
    expect(renderer.getStats().activeLights).toBeGreaterThanOrEqual(4);
    expect(renderer.getStats().activeLights).toBeLessThanOrEqual(6);
    expect(renderer.getStats().fighterCount).toBe(DISCO_LEVEL.patrons.length);
    expect(renderer.getStats().pickupCount).toBe(DISCO_LEVEL.weapons.length);
    expect(scene.getMeshByName("main-floor")).toBeNull();
    expect(scene.getMeshByName("disco-main-floor")).not.toBeNull();
    expect(scene.getMeshByName("disco-floor-ring-1")).not.toBeNull();
    expect(scene.getMeshByName("disco-floor-ring-2")).not.toBeNull();
    expect(scene.getTransformNodeByName("prop-slot-disco-ball-center")).not.toBeNull();
    expect(scene.getTransformNodeByName("prop-slot-disco-dj-booth-main")).not.toBeNull();
    expect(scene.getMeshByName("moose-glint-ring")?.isEnabled()).toBe(false);

    for (const mat of scene.materials) {
      if (mat instanceof StandardMaterial) {
        expect(mat.maxSimultaneousLights).toBeLessThanOrEqual(6);
      }
    }

    const ballNode = scene.getTransformNodeByName("prop-slot-disco-ball-center");
    const ring3Mat = scene.getMaterialByName("disco-led-ring-3") as StandardMaterial | null;
    expect(ballNode).not.toBeNull();
    expect(ring3Mat).not.toBeNull();
    const initialBallRot = ballNode?.rotation.y ?? 0;
    const initialRing3R = ring3Mat?.emissiveColor.r ?? 0;

    for (let i = 0; i < 6; i += 1) {
      renderer.sync(sim.getStateSnapshot(), [], 0.05);
    }
    expect(ballNode?.rotation.y).toBeGreaterThan(initialBallRot);
    expect(ring3Mat?.emissiveColor.r).not.toBeCloseTo(initialRing3R, 3);

    // 2. Switch to The Prison
    sim.selectLevel("prison", true);
    renderer.sync(sim.getStateSnapshot(), [], 0.05);
    expect(renderer.getStats().activeLevelId).toBe("prison");
    expect(renderer.getStats().activeLights).toBe(4);
    expect(renderer.getStats().fighterCount).toBe(PRISON_LEVEL.patrons.length);
    expect(renderer.getStats().pickupCount).toBe(PRISON_LEVEL.weapons.length);
    expect(scene.getMeshByName("disco-main-floor")).toBeNull();
    expect(scene.getMeshByName("prison-floor-sage-slab")).not.toBeNull();
    expect(scene.getMeshByName("prison-floor-weight-mat")).not.toBeNull();
    expect(scene.getMeshByName("static-batch-prison-yellow-line")).not.toBeNull();
    expect(scene.getMeshByName("prison-cell-bars-proto")).not.toBeNull();
    expect(scene.getTransformNodeByName("prop-slot-prison-table-1")).not.toBeNull();

    for (const mat of scene.materials) {
      if (mat instanceof StandardMaterial) {
        expect(mat.maxSimultaneousLights).toBeLessThanOrEqual(6);
      }
    }

    renderer.sync(sim.getStateSnapshot(), [], 0.05);

    // 3. Switch back to Biker Bar -> exact zero-leak parity with baseline!
    sim.selectLevel("biker-bar", true);
    renderer.sync(sim.getStateSnapshot(), [], 0.05);
    expect(renderer.getStats().activeLevelId).toBe("biker-bar");
    expect(renderer.getStats().activeLights).toBe(4);
    expect(scene.getMeshByName("prison-floor-sage-slab")).toBeNull();
    expect(scene.getMeshByName("main-floor")).not.toBeNull();
    expect(scene.getMeshByName("moose-glint-ring")?.isEnabled()).toBe(true);

    expect(scene.meshes.length).toBe(baselineMeshes);
    expect(scene.materials.length).toBe(baselineMaterials);
    expect(scene.transformNodes.length).toBe(baselineNodes);
    expect(scene.textures.length).toBe(baselineTextures);
  });

  it("paints all 4 expressive voxel face states with beard and progressive blood splatter stages", () => {
    let rectCalls = 0;
    let strokeCalls = 0;
    let fillCalls = 0;
    const mockCtx: FaceCanvasContext = {
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      fillRect: () => {
        rectCalls += 1;
      },
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      closePath: () => {},
      fill: () => {
        fillCalls += 1;
      },
      stroke: () => {
        strokeCalls += 1;
      },
    };

    paintVoxelFaceToContext(mockCtx, "#E0AE88", "#3A2A20", "calm", false, 0, 1);
    paintVoxelFaceToContext(mockCtx, "#E0AE88", "#3A2A20", "angry", true, 2, 2);
    paintVoxelFaceToContext(mockCtx, "#E0AE88", "#3A2A20", "wince", true, 3, 3);
    paintVoxelFaceToContext(mockCtx, "#E0AE88", "#3A2A20", "ko", false, 4, 4);

    expect(rectCalls).toBeGreaterThan(40);
    expect(fillCalls).toBe(2);
    expect(strokeCalls).toBe(2);
  });

  it("never gets stuck leaning sideways after combat shake decays while looking up or down", () => {
    const { sim, renderer } = createHarness({ startInMenu: false });
    const camera = renderer.getCamera();

    sim.setPlayerPose(0, 0, -4, 0, -0.8);
    renderer.sync(
      sim.getStateSnapshot(),
      [{ type: "playerHurt", damage: 15, blocked: false, fromX: 0, fromZ: 0 }],
      0.016,
    );
    camera.getViewMatrix(true);

    for (let i = 0; i < 30; i += 1) {
      renderer.sync(sim.getStateSnapshot(), [], 0.05);
      camera.getViewMatrix(true);
    }

    sim.setPlayerPose(0, 0, -4, Math.PI / 2, 0);
    renderer.sync(sim.getStateSnapshot(), [], 0.016);
    const viewMatrix = camera.getViewMatrix(true);

    expect(Math.abs(viewMatrix.m[4] ?? 1)).toBeLessThan(1e-4);
    expect(viewMatrix.m[5] ?? 0).toBeGreaterThan(0.9999);
    expect(Math.abs(camera.upVector.x)).toBeLessThan(1e-4);
    expect(camera.upVector.y).toBeGreaterThan(0.9999);
    expect(Math.abs(camera.upVector.z)).toBeLessThan(1e-4);
  });

  it("reveals limb wounds even after bloodLevel saturates at 1.0 and skips settled KO pivot updates", () => {
    const { scene, sim, renderer } = createHarness({ startInMenu: false });
    const patron = sim.patrons[0];
    expect(patron).toBeDefined();
    if (!patron) return;

    patron.bloodLevel = 1.0;
    renderer.sync(sim.getStateSnapshot(), [], 0.05);
    const leftArmWound = scene.getMeshByName(`fighter-${patron.id}-wound-6`);
    expect(leftArmWound).not.toBeNull();
    expect(leftArmWound?.isEnabled()).toBe(false);

    patron.zoneHits.leftArm = 1;
    renderer.sync(sim.getStateSnapshot(), [], 0.05);
    expect(leftArmWound?.isEnabled()).toBe(true);

    patron.state = "downed";
    patron.koProgress = 1;
    patron.grounded = true;
    patron.vx = 0;
    patron.vy = 0;
    patron.vz = 0;
    renderer.sync(sim.getStateSnapshot(), [], 0.05);
    const headPivot = scene.getTransformNodeByName(`fighter-${patron.id}-head`);
    expect(headPivot).not.toBeNull();
    if (headPivot) {
      headPivot.rotation.x = 1.234;
      renderer.sync(sim.getStateSnapshot(), [], 0.05);
      expect(headPivot.rotation.x).toBeCloseTo(1.234, 4);
    }
  });

  it("prunes shadow casters to hero static furniture (including instanced landmarks) and both mutually-exclusive fighter torso proxies", () => {
    const { scene, sim } = createHarness({ startInMenu: false });

    const head = CreateBox("fighter-p1-head", { size: 0.3 }, scene);
    const torsoIntact = CreateBox("fighter-p1-torso-intact", { size: 0.5 }, scene);
    const torsoDamaged = CreateBox("fighter-p1-torso-damaged", { size: 0.5 }, scene);
    const arm = CreateBox("fighter-p1-arm-l", { size: 0.2 }, scene);
    const inst = torsoIntact.createInstance("fighter-p1-torso-inst");

    expect(selectFighterShadowCaster([head, torsoIntact, torsoDamaged, arm])).toBe(torsoIntact);
    expect(selectFighterShadowCasters([head, torsoIntact, torsoDamaged, arm])).toEqual([
      torsoIntact,
      torsoDamaged,
    ]);
    expect(selectFighterShadowCaster([inst, head])).toBe(head);
    expect(selectFighterShadowCaster([inst])).toBeNull();
    expect(selectFighterShadowCasters([inst])).toEqual([]);

    // P1-7: Verify real VoxelFighterRig exposes BOTH torso-intact and torso-damaged in getShadowMeshes()
    const firstPatron = sim.patrons[0];
    expect(firstPatron).toBeDefined();
    if (firstPatron) {
      const shared = new VoxelFighterSharedAssets(scene);
      const rig = new VoxelFighterRig(scene, firstPatron, shared);
      const shadowMeshes = rig.getShadowMeshes();
      const selected = selectFighterShadowCasters(shadowMeshes);
      expect(selected.map((m) => m.name)).toContain(`fighter-${firstPatron.id}-torso-intact`);
      expect(selected.map((m) => m.name)).toContain(`fighter-${firstPatron.id}-torso-damaged`);
      rig.dispose();
      shared.dispose();
    }

    const heroTable = CreateBox("static-batch-mat-timber-dark", { size: 1 }, scene);
    const poolTable = CreateBox("static-pool-table-1", { size: 1 }, scene);
    const poolTableInst = poolTable.createInstance("static-pool-table-2");
    const tinyBottle = CreateBox("prop-beer-bottle-1", { size: 0.2 }, scene);
    const tinyStool = CreateBox("prop-bar-stool-3", { size: 0.4 }, scene);
    const tinyStoolInst = tinyStool.createInstance("prop-bar-stool-4");
    const tinyLamp = CreateBox("pool-lamp-shade-1", { size: 0.5 }, scene);

    // P1-4: Hero static InstancedMesh landmarks cast shadows; small prop & fighter instances stay excluded
    expect(isHeroEnvShadowCaster(heroTable)).toBe(true);
    expect(isHeroEnvShadowCaster(poolTable)).toBe(true);
    expect(isHeroEnvShadowCaster(poolTableInst)).toBe(true);
    expect(isHeroEnvShadowCaster(tinyBottle)).toBe(false);
    expect(isHeroEnvShadowCaster(tinyStool)).toBe(false);
    expect(isHeroEnvShadowCaster(tinyStoolInst)).toBe(false);
    expect(isHeroEnvShadowCaster(tinyLamp)).toBe(false);
    expect(isHeroEnvShadowCaster(inst)).toBe(false);

    // Clean up extra test meshes before harness dispose
    poolTableInst.dispose();
    tinyStoolInst.dispose();
    inst.dispose();
    head.dispose();
    torsoIntact.dispose();
    torsoDamaged.dispose();
    arm.dispose();
    heroTable.dispose();
    poolTable.dispose();
    tinyBottle.dispose();
    tinyStool.dispose();
    tinyLamp.dispose();
  });

  it("activates shinRightGoreNode on sequential leg hits (P1-6) and uses instanced fallback held weapons (P2-8)", () => {
    const { scene, sim, renderer } = createHarness({ startInMenu: false });
    const patron = sim.patrons[0];
    expect(patron).toBeDefined();
    if (!patron) return;

    const leftShinGore = scene.getTransformNodeByName(`fighter-${patron.id}-shin-gore-l`);
    const rightShinGore = scene.getTransformNodeByName(`fighter-${patron.id}-shin-gore-r`);
    expect(leftShinGore).not.toBeNull();
    expect(rightShinGore).not.toBeNull();
    expect(leftShinGore?.isEnabled()).toBe(false);
    expect(rightShinGore?.isEnabled()).toBe(false);

    // Hit 2 -> enables left shin gore only
    patron.zoneHits.legs = 2;
    renderer.sync(sim.getStateSnapshot(), [], 0.016);
    expect(leftShinGore?.isEnabled()).toBe(true);
    expect(rightShinGore?.isEnabled()).toBe(false);

    // Sequential hit 3 -> MUST enable right shin gore as well!
    patron.zoneHits.legs = 3;
    renderer.sync(sim.getStateSnapshot(), [], 0.016);
    expect(leftShinGore?.isEnabled()).toBe(true);
    expect(rightShinGore?.isEnabled()).toBe(true);

    // Same-level reset restores both shin gore nodes to disabled
    sim.resetRun(false);
    renderer.sync(sim.getStateSnapshot(), sim.consumeEvents(), 0.016);
    expect(leftShinGore?.isEnabled()).toBe(false);
    expect(rightShinGore?.isEnabled()).toBe(false);

    // P2-8: Held weapon fallback mesh is an InstancedMesh from shared prototype
    const patron2 = sim.patrons[0];
    if (patron2) {
      patron2.weaponId = "baseball-bat";
      renderer.sync(sim.getStateSnapshot(), [], 0.016);
      const fbWeapon = scene.getMeshByName(`fighter-${patron2.id}-fallback-baseball-bat`);
      expect(fbWeapon).toBeInstanceOf(InstancedMesh);
    }
  });

  it("enforces per-frame fighter face repaint budget and skips redundant/distant wince repaints (P1-8)", () => {
    const budget: FaceRepaintBudget = { remaining: 3 };

    // Initial spawn (`lastFace === null`) always paints immediately without consuming combat budget
    expect(evaluateFighterFaceRepaint(null, -1, "calm", 0, 100, budget)).toBe("paint");
    expect(budget.remaining).toBe(3);

    // Unchanged state always skips with zero repaint
    expect(evaluateFighterFaceRepaint("angry", 1, "angry", 1, 4, budget)).toBe("skip");
    expect(budget.remaining).toBe(3);

    // Distant (> 8m, distSq > 64) transient angry -> wince at same bloodStage skips cleanly
    expect(evaluateFighterFaceRepaint("angry", 2, "wince", 2, 81, budget)).toBe("skip");
    expect(budget.remaining).toBe(3);

    // Close-up multi-hit burst consumes at most 3 repaints in a frame and defers overflow cleanly
    expect(evaluateFighterFaceRepaint("angry", 1, "wince", 1, 9, budget)).toBe("paint");
    expect(evaluateFighterFaceRepaint("angry", 1, "wince", 2, 16, budget)).toBe("paint");
    expect(evaluateFighterFaceRepaint("wince", 2, "ko", 3, 25, budget)).toBe("paint");
    expect(budget.remaining).toBe(0);
    expect(evaluateFighterFaceRepaint("angry", 1, "wince", 1, 4, budget)).toBe("defer");
    expect(evaluateFighterFaceRepaint("angry", 2, "ko", 4, 4, budget)).toBe("defer");
  });

  it("freezes immutable VFX/viewmodel mats (P2-10), guards NaN dtSec (P3-1), and keeps jaw bone & FP cuffs below bloom threshold", () => {
    const { scene, sim, renderer } = createHarness({ startInMenu: false });

    // P2-10: All immutable VFX & viewmodel materials are frozen
    for (const matName of [
      "fighter-contact-shadow-mat",
      "pickup-highlight-mat",
      "moose-machete-glint",
      "vfx-voxel-mat",
      "vfx-decal-mat",
      "vfx-berserk-flame-mat",
      "vfx-severed-limb-mat",
      "fp-blood-knuckle-mat",
      "fp-boot-mat",
      "fp-boot-toe-mat",
      "fp-jeans-mat",
    ]) {
      expect(scene.getMaterialByName(matName)?.isFrozen).toBe(true);
    }

    // Visual P2-3: FP white cuff stays below bloom threshold (<= 0.70)
    const fpCuffMat = scene.getMaterialByName("fp-cuff-mat") as StandardMaterial | null;
    expect(fpCuffMat).not.toBeNull();
    expect(fpCuffMat?.diffuseColor.r ?? 1).toBeLessThanOrEqual(0.7);
    expect(fpCuffMat?.diffuseColor.g ?? 1).toBeLessThanOrEqual(0.7);
    expect(fpCuffMat?.diffuseColor.b ?? 1).toBeLessThanOrEqual(0.7);

    // Visual P1-1: Jaw gore bone materials have zero emissive, low specular, and teeth recessed z <= 0.12
    const boneMat = scene.getMaterialByName("fighter-shared-bone") as StandardMaterial | null;
    const boneShadedMat = scene.getMaterialByName(
      "fighter-shared-bone-shaded",
    ) as StandardMaterial | null;
    expect(boneMat?.emissiveColor.r ?? 1).toBe(0);
    expect(boneMat?.diffuseColor.r ?? 1).toBeLessThanOrEqual(0.72);
    expect(boneShadedMat?.emissiveColor.r ?? 1).toBe(0);
    const patron = sim.patrons[0];
    if (patron) {
      const tooth = scene.getMeshByName(`fighter-${patron.id}-jaw-gore-tooth-u-1`);
      expect(tooth).not.toBeNull();
      expect(tooth?.position.z ?? 1).toBeLessThanOrEqual(0.12);
    }

    // P3-1: NaN / Infinity dtSec never poisons camera or animation state
    renderer.sync(sim.getStateSnapshot(), [], Number.NaN);
    renderer.sync(sim.getStateSnapshot(), [], Number.POSITIVE_INFINITY);
    expect(Number.isFinite(renderer.getCamera().position.x)).toBe(true);
    expect(Number.isFinite(renderer.getCamera().position.y)).toBe(true);
    expect(Number.isFinite(renderer.getCamera().position.z)).toBe(true);
  });

  it("disposes cleanly, leaves zero dangling lights/meshes owned by renderer, and is idempotent", () => {
    const { scene, sim, renderer } = createHarness({ startInMenu: false });
    renderer.triggerSmiteVisual(0, 0, 0, 2.6);
    renderer.sync(sim.getStateSnapshot(), [], 0.05);

    expect(() => {
      renderer.dispose();
      renderer.dispose();
      renderer.sync(sim.getStateSnapshot(), [], 0.05);
    }).not.toThrow();

    expect(scene.lights.length).toBe(0);
    expect(scene.meshes.length).toBe(0);
    expect(scene.materials.length).toBe(0);
    expect(scene.textures.length).toBe(0);
  });

  it("supports deferred progressive build stages, chunked fighter spawning, shader warmup, and mid-load disposal", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const sim = new BrawlSimulation(true, null);

    const mockLoader: ModelContainerLoader = (_source, targetScene) => {
      const container = new AssetContainer(targetScene);
      const mesh = CreateBox("prog-model-mesh", { size: 0.4 }, targetScene);
      const mat = new StandardMaterial("prog-model-mat", targetScene);
      mesh.material = mat;
      container.meshes.push(mesh);
      container.materials.push(mat);
      targetScene.removeMesh(mesh);
      return Promise.resolve(container);
    };

    const renderer = new BarWorldRenderer(scene, sim, {
      modelLoader: mockLoader,
      deferBuild: true,
    });
    activeHarnesses.push({ engine, scene, sim, renderer });

    // Before progressive stages run, heavy architecture/fighters/models are deferred and sync() safely no-ops
    expect(renderer.getStats().fighterCount).toBe(0);
    expect(renderer.getStats().modelsReady).toBe(false);
    expect(scene.getMeshByName("main-floor")).toBeNull();
    expect(() => {
      renderer.sync(sim.getStateSnapshot(), [], 1 / 60);
    }).not.toThrow();

    // Start concurrent 19-GLB load in parallel with Stage 1 & Stage 2
    const modelQueue = renderer.startInitialModelLoad({ concurrency: 6 });

    renderer.initPostProcessAndShadows();
    renderer.initLightingAndFighterAssets();
    renderer.initVfxDynamicTextures();
    renderer.buildInitialLevelEnvironment();
    expect(scene.getMeshByName("main-floor")).not.toBeNull();

    // Chunked fighter spawn (6 per batch)
    let spawned = 0;
    let batches = 0;
    while (spawned < sim.patrons.length) {
      spawned = renderer.spawnFightersBatch(spawned, 6);
      batches += 1;
    }
    expect(batches).toBeGreaterThanOrEqual(4);
    expect(renderer.getStats().fighterCount).toBe(PATRON_SPAWNS.length);

    renderer.finalizeInitialEntities();
    expect(await modelQueue.promise).toBe(true);
    renderer.upgradeLoadedModels(false);

    renderer.runStartupShaderWarmup(sim.getStateSnapshot());
    expect(renderer.getCamera().fov).toBeCloseTo(0.96, 3);

    const stats = renderer.getStats();
    expect(stats.modelsReady).toBe(true);
    expect(stats.loadedModels).toBe(LEVEL_MODEL_IDS["biker-bar"].length);
    expect(stats.activeLights).toBe(4);
    expect(scene.getMaterialByName("fighter-contact-shadow-mat")?.isFrozen).toBe(true);
    expect(scene.getMaterialByName("vfx-decal-mat")?.isFrozen).toBe(true);

    // Mid-load disposal before stages complete leaves zero dangling resources
    const engine2 = new NullEngine();
    const scene2 = new Scene(engine2);
    const sim2 = new BrawlSimulation(true, null);
    const renderer2 = new BarWorldRenderer(scene2, sim2, { deferBuild: true });
    expect(() => {
      renderer2.dispose();
    }).not.toThrow();
    expect(scene2.lights.length).toBe(0);
    expect(scene2.meshes.length).toBe(0);
    scene2.dispose();
    engine2.dispose();

    // Fallback completion helper finishes a partially constructed deferred renderer cleanly
    const engine3 = new NullEngine();
    const scene3 = new Scene(engine3);
    const sim3 = new BrawlSimulation(true, null);
    const renderer3 = new BarWorldRenderer(scene3, sim3, { deferBuild: true });
    activeHarnesses.push({ engine: engine3, scene: scene3, sim: sim3, renderer: renderer3 });
    renderer3.ensureFallbackBuildComplete();
    expect(renderer3.getStats().fighterCount).toBe(PATRON_SPAWNS.length);
    expect(scene3.getMeshByName("main-floor")).not.toBeNull();
  });

  it("restores camera FOV and pose in finally if scene.render() throws during runStartupShaderWarmup", () => {
    const { scene, sim, renderer } = createHarness({ startInMenu: false });
    const snapshot = sim.getStateSnapshot();
    renderer.sync(snapshot, [], 0);

    const camera = renderer.getCamera();
    const beforePos = camera.position.clone();
    const beforeRot = camera.rotation.clone();
    const beforeUp = camera.upVector.clone();
    const beforeFov = camera.fov;

    const renderSpy = vi.spyOn(scene, "render").mockImplementation(() => {
      throw new Error("simulated WebGL warmup failure");
    });

    try {
      expect(() => {
        renderer.runStartupShaderWarmup(snapshot);
      }).toThrow("simulated WebGL warmup failure");
      expect(camera.fov).toBeCloseTo(beforeFov, 5);
      expect(camera.position.x).toBeCloseTo(beforePos.x, 5);
      expect(camera.position.y).toBeCloseTo(beforePos.y, 5);
      expect(camera.position.z).toBeCloseTo(beforePos.z, 5);
      expect(camera.rotation.x).toBeCloseTo(beforeRot.x, 5);
      expect(camera.rotation.y).toBeCloseTo(beforeRot.y, 5);
      expect(camera.rotation.z).toBeCloseTo(beforeRot.z, 5);
      expect(camera.upVector.x).toBeCloseTo(beforeUp.x, 5);
      expect(camera.upVector.y).toBeCloseTo(beforeUp.y, 5);
      expect(camera.upVector.z).toBeCloseTo(beforeUp.z, 5);
    } finally {
      renderSpy.mockRestore();
    }
  });
});
