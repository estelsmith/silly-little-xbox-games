import { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, describe, expect, it } from "vitest";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import { PATRON_SPAWNS, WORLD_WEAPON_SPAWNS } from "./config.ts";
import { DISCO_LEVEL, PRISON_LEVEL } from "./levels.ts";
import { LEVEL_MODEL_IDS } from "./modelCatalog.ts";
import { BrawlSimulation, type SimEvent } from "./simulation.ts";
import { paintVoxelFaceToContext, type FaceCanvasContext } from "./voxelFighter.ts";
import { BarWorldRenderer } from "./worldRenderer.ts";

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
  it("builds the Biker Bar interior within the strict 4-light budget and spawns 22 voxel fighters", () => {
    const { scene, sim, renderer } = createHarness({ startInMenu: false });
    const stats = renderer.getStats();

    expect(scene.lights.length).toBe(4);
    expect(stats.activeLights).toBe(4);
    expect(stats.activeLevelId).toBe("biker-bar");
    expect(stats.fighterCount).toBe(PATRON_SPAWNS.length);
    expect(stats.modelsReady).toBe(true);
    expect(stats.totalModels).toBe(LEVEL_MODEL_IDS["biker-bar"].length);

    // Every StandardMaterial in the scene must stay within maxSimultaneousLights <= 4
    for (const mat of scene.materials) {
      if (mat instanceof StandardMaterial) {
        expect(mat.maxSimultaneousLights).toBeLessThanOrEqual(4);
      }
    }

    // Core landmarks & merged static architecture batches exist, with empty VFX pools disabled
    expect(scene.getMeshByName("main-floor")).not.toBeNull();
    expect(scene.getMeshByName("static-batch-mat-timber-dark")).not.toBeNull();
    expect(scene.getMeshByName("truss-gusset-proto")).not.toBeNull();
    expect(scene.getMeshByName("mezz-spindle-proto")).not.toBeNull();
    expect(scene.getMeshByName("back-steel-ibeam")).not.toBeNull();
    expect(scene.getMeshByName("vfx-voxel-proto")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("vfx-decal-proto")?.isEnabled()).toBe(false);

    // Static environment materials & shared fighter vertex-color material are frozen
    expect(scene.getMaterialByName("mat-timber-dark")?.isFrozen).toBe(true);
    expect(scene.getMaterialByName("fighter-shared-vcol")?.isFrozen).toBe(true);

    // Syncing once creates pickup visuals for all world spawns
    renderer.sync(sim.getStateSnapshot(), [], 1 / 60);
    expect(renderer.getStats().pickupCount).toBe(WORLD_WEAPON_SPAWNS.length);
  });

  it("handles menu camera vs first-person camera and dynamic zone accent lighting", () => {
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

  it("animates first-person weapons, swings, heavy charge, block, kick, and Berserk", () => {
    const { sim, renderer } = createHarness({ startInMenu: false });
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

    // Equip multiple distinct weapons (including all 5 new Disco & Prison weapons) + swing each phase
    for (const weaponId of [
      "beer-bottle",
      "broken-bottle",
      "pool-cue",
      "wooden-chair",
      "machete",
      "katana",
      "pimp-cane",
      "nunchucks",
      "police-baton",
      "cafeteria-tray",
      "dumbbell",
    ] as const) {
      sim.equipWeapon(weaponId);
      sim.swingDuration = 0.36;
      for (const rem of [0.32, 0.2, 0.06]) {
        sim.swingTimer = rem;
        renderer.sync(sim.getStateSnapshot(), [], 0.03);
      }
    }

    // Trigger Berserk -> FOV widens and super-fists engage
    sim.setRage(100);
    sim.triggerPower("berserk", false);
    const berserkEvents = sim.consumeEvents();
    const baseFov = cam.fov;
    for (let i = 0; i < 6; i += 1) {
      renderer.sync(sim.getStateSnapshot(), i === 0 ? berserkEvents : [], 0.08);
    }
    expect(cam.fov).toBeGreaterThan(baseFov);

    // End Berserk -> reverts cleanly
    sim.berserkTimer = 0;
    renderer.sync(sim.getStateSnapshot(), [{ type: "berserkEnd" }], 0.1);
  });

  it("spawns blood voxels, floor/wall splatters, debris, parry sparks, shockwave, and flushes on reset", () => {
    const { scene, sim, renderer } = createHarness({ startInMenu: false });

    const events: SimEvent[] = [
      {
        type: "bloodBurst",
        x: 0,
        y: 1.4,
        z: 0,
        dirX: 0,
        dirZ: 1,
        count: 24,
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
      { type: "parry", attackerId: "bar-biker-1", x: -2, y: 1.3, z: -1 },
      { type: "shockwave", x: 0, y: 1.0, z: 0, radius: 4.8 },
      { type: "kick", x: 0, y: 0.8, z: 0, dirX: 0, dirZ: 1 },
      { type: "playerHurt", damage: 12, blocked: false, fromX: 1, fromZ: 1 },
    ];

    renderer.sync(sim.getStateSnapshot(), events, 0.05);
    const afterBurst = renderer.getStats();
    expect(afterBurst.activeBloodVoxels).toBeGreaterThan(30);
    expect(afterBurst.activeBloodDecals).toBeGreaterThanOrEqual(8);

    // Step physics so flying cubes bounce, settle, and shockwave completes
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

    // Resetting simulation increments worldRevision -> flushes all blood voxels & decals cleanly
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
    // Flush async microtasks for BarModelCatalog.loadAll()
    await new Promise((resolve) => setTimeout(resolve, 10));

    sim.equipWeapon("machete");
    renderer.sync(sim.getStateSnapshot(), [], 0.05);

    const stats = renderer.getStats();
    expect(stats.modelsReady).toBe(true);
    expect(stats.loadedModels).toBe(LEVEL_MODEL_IDS["biker-bar"].length);
    // Upgraded static prop fallbacks are disposed cleanly (not left hidden in scene)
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

    // 1. Switch to The Disco
    sim.selectLevel("disco", true);
    renderer.sync(sim.getStateSnapshot(), [], 0.0);
    expect(renderer.getStats().activeLevelId).toBe("disco");
    expect(renderer.getStats().activeLights).toBe(4);
    expect(renderer.getStats().fighterCount).toBe(DISCO_LEVEL.patrons.length);
    expect(renderer.getStats().pickupCount).toBe(DISCO_LEVEL.weapons.length);
    expect(scene.getMeshByName("main-floor")).toBeNull();
    expect(scene.getMeshByName("disco-main-floor")).not.toBeNull();
    expect(scene.getMeshByName("disco-floor-ring-1")).not.toBeNull();
    expect(scene.getMeshByName("disco-floor-ring-2")).not.toBeNull();
    expect(scene.getTransformNodeByName("prop-slot-disco-ball-center")).not.toBeNull();
    expect(scene.getTransformNodeByName("prop-slot-disco-dj-booth-main")).not.toBeNull();
    expect(scene.getMeshByName("moose-glint-ring")?.isEnabled()).toBe(false);

    // Every material in Disco respects maxSimultaneousLights <= 4
    for (const mat of scene.materials) {
      if (mat instanceof StandardMaterial) {
        expect(mat.maxSimultaneousLights).toBeLessThanOrEqual(4);
      }
    }

    // Animate Disco LED dance floor & spinning mirror disco ball across several frames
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

    // Every material in Prison respects maxSimultaneousLights <= 4
    for (const mat of scene.materials) {
      if (mat instanceof StandardMaterial) {
        expect(mat.maxSimultaneousLights).toBeLessThanOrEqual(4);
      }
    }

    // Step Prison calm animations (weight-room, catwalk guards, inmates)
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

    // Look down steeply while taking combat trauma (triggers non-zero shakeRoll)
    sim.setPlayerPose(0, 0, -4, 0, -0.8);
    renderer.sync(
      sim.getStateSnapshot(),
      [{ type: "playerHurt", damage: 15, blocked: false, fromX: 0, fromZ: 0 }],
      0.016,
    );
    camera.getViewMatrix(true);

    // Let combat shake decay completely back to zero while still pitched downward
    for (let i = 0; i < 30; i += 1) {
      renderer.sync(sim.getStateSnapshot(), [], 0.05);
      camera.getViewMatrix(true);
    }

    // Look back to level and turn 90 degrees right: camera right vector must have 0 vertical tilt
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

    // Saturate bloodLevel to 1.0 before any arm hits occur
    patron.bloodLevel = 1.0;
    renderer.sync(sim.getStateSnapshot(), [], 0.05);
    const leftArmWound = scene.getMeshByName(`fighter-${patron.id}-wound-6`);
    expect(leftArmWound).not.toBeNull();
    expect(leftArmWound?.isEnabled()).toBe(false);

    // Accumulate a leftArm hit while bloodLevel remains 1.0 -> wound voxel must reveal!
    patron.zoneHits.leftArm = 1;
    renderer.sync(sim.getStateSnapshot(), [], 0.05);
    expect(leftArmWound?.isEnabled()).toBe(true);

    // Settled KO'd fighter skips rewriting pivots on subsequent frames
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
      // Mutate rotation manually to confirm settled KO early-return does NOT rewrite it
      headPivot.rotation.x = 1.234;
      renderer.sync(sim.getStateSnapshot(), [], 0.05);
      expect(headPivot.rotation.x).toBeCloseTo(1.234, 4);
    }
  });

  it("disposes cleanly and is idempotent", () => {
    const { sim, renderer } = createHarness({ startInMenu: false });
    renderer.sync(sim.getStateSnapshot(), [], 0.05);

    expect(() => {
      renderer.dispose();
      renderer.dispose();
      // Sync after dispose is a safe no-op
      renderer.sync(sim.getStateSnapshot(), [], 0.05);
    }).not.toThrow();
  });
});
