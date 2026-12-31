import { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import { WORLD_SOLIDS } from "./config.ts";
import { LEVEL_ORDER } from "./levels.ts";
import { SquirrelSimulation, type SimEvent } from "./simulation.ts";
import { clampCameraAgainstSolids, SquirrelWorldRenderer } from "./worldRenderer.ts";

function createArticulatedMockLoader(mirrorGltfRoot = false): ModelContainerLoader {
  return (source, targetScene) => {
    const container = new AssetContainer(targetScene);
    const srcText = typeof source === "string" ? source : "";
    const root = new TransformNode("mock-root", targetScene);
    if (mirrorGltfRoot) {
      root.scaling.set(1, 1, -1);
    }
    targetScene.removeTransformNode(root);
    container.transformNodes.push(root);

    const addPivot = (name: string, parent: TransformNode): TransformNode => {
      const node = new TransformNode(name, targetScene);
      node.parent = parent;
      targetScene.removeTransformNode(node);
      container.transformNodes.push(node);
      return node;
    };

    const addMesh = (name: string, parent: TransformNode): void => {
      const mesh = CreateBox(name, { size: 0.2 }, targetScene);
      mesh.parent = parent;
      const mat = new StandardMaterial(`${name}-mat`, targetScene);
      mesh.material = mat;
      targetScene.removeMesh(mesh);
      targetScene.removeMaterial(mat);
      container.meshes.push(mesh);
      container.materials.push(mat);
    };

    if (srcText.includes("boss-tank")) {
      const hull = addPivot("HullPivot", root);
      const turret = addPivot("TurretPivot", hull);
      addPivot("BarrelPivot", turret);
      addPivot("HatchPivot", turret);
      const treadNames = ["TreadFL", "TreadFR", "TreadBL", "TreadBR"] as const;
      for (const tn of treadNames) {
        const tp = addPivot(tn, hull);
        addMesh(`${tn}GlowCore`, tp);
      }
      addMesh("TankHullArmor", hull);
    } else if (srcText.includes("squirrel")) {
      const body = addPivot("BodyPivot", root);
      addPivot("HeadPivot", body);
      addPivot("TailPivot", body);
      addPivot("ArmLeftPivot", body);
      addPivot("ArmRightPivot", body);
      addPivot("GunSocket", body);
      addPivot("LegLeftPivot", root);
      addPivot("LegRightPivot", root);
      addMesh("SquirrelTorso", body);
    } else if (srcText.includes("agent")) {
      const torso = addPivot("TorsoPivot", root);
      addPivot("HeadPivot", torso);
      addPivot("ArmLeftPivot", torso);
      const armR = addPivot("ArmRightPivot", torso);
      addPivot("WeaponHand", armR);
      addPivot("LegLeftPivot", root);
      addPivot("LegRightPivot", root);
      addMesh("AgentSuit", torso);
    } else {
      addMesh("PropMesh", root);
    }

    return Promise.resolve(container);
  };
}

describe("clampCameraAgainstSolids", () => {
  it("returns unobstructed camera coordinates clamped above ground", () => {
    const res = clampCameraAgainstSolids(0, 1.0, -28, 0, 1.5, -31, WORLD_SOLIDS);
    expect(res.x).toBeCloseTo(0, 4);
    expect(res.y).toBeCloseTo(1.5, 4);
    expect(res.z).toBeCloseTo(-31, 4);

    const low = clampCameraAgainstSolids(0, 0.5, -28, 0, -2.0, -28, WORLD_SOLIDS);
    expect(low.y).toBeGreaterThanOrEqual(0.35);
  });

  it("pulls the camera forward when a house wall blocks the ray", () => {
    const res = clampCameraAgainstSolids(-18, 1.5, -10, -24, 1.5, -10, WORLD_SOLIDS);
    expect(res.x).toBeGreaterThan(-19.5);
  });
});

describe("SquirrelWorldRenderer", () => {
  it("builds the sunlit neighborhood, animates all gameplay/VFX states, resets on worldRevision, and disposes cleanly", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const sim = new SquirrelSimulation(true);

    const renderer = new SquirrelWorldRenderer(scene, sim, {
      modelLoader: createArticulatedMockLoader(),
    });

    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(renderer.areModelsReady()).toBe(true);
    // Stage 1 loads 9 core models + oak-tree (10 total); Stage 5's boss-tank is lazy-loaded on demand
    expect(renderer.getLoadedModelCount()).toBe(10);
    expect(renderer.getTotalModelCount()).toBe(11);
    expect(renderer.getBuiltLevelId()).toBe("cookout-cul-de-sac");
    // Fallback brown acorn sphere is disposed once acorn.glb ThinInstance master mounts
    expect(scene.getMeshByName("sq-acorn-fb-proto")).toBeNull();
    // Tracers use 1 shared prototype + 18 instances; projectiles share 3 frozen materials
    expect(scene.getMeshByName("sq-tracer-proto")).not.toBeNull();
    expect(scene.getMaterialByName("sq-proj-rocket-mat")?.isFrozen).toBe(true);
    expect(scene.getMaterialByName("sq-exp-sphere-mat")?.isFrozen).toBe(true);

    // 1. Title screen framing
    renderer.update(0.016);
    expect(scene.activeCamera).not.toBeNull();

    // 2. Gameplay ADS, weapons, scurry, dash, reload, bite
    sim.startGame();
    sim.giveAllWeapons();
    sim.setAds(true);
    sim.player.vx = 4.5;
    sim.player.scurryPhase = 2.0;
    sim.player.dashTimer = 0.1;
    sim.player.biteTimer = 0.12;
    sim.player.reloadingTimer = 0.15;
    sim.player.muzzleFlashTimer = 0.08;
    sim.setWeapon("shotgun");
    renderer.update(0.016);

    // 3. Airborne inverted SMG recoil-jetpack pose
    sim.setAirborneJetpackPreview();
    renderer.update(0.016);

    // 4. Exercise every Agent visual state (alert, chase, aim_telegraph, staggered, ragdoll_launched, defeated)
    const agents = sim.agents;
    if (agents[0]) agents[0].state = "alert";
    if (agents[1]) agents[1].state = "chase";
    if (agents[2]) agents[2].state = "aim_telegraph";
    if (agents[3]) agents[3].state = "staggered";
    if (agents[4]) {
      agents[4].state = "ragdoll_launched";
      agents[4].ragdollSpinX = 6;
      agents[4].ragdollSpinZ = 4;
    }
    if (agents[5]) agents[5].state = "defeated";
    if (agents[6]) agents[6].disarmedTimer = 2.0;

    // Exercise active projectiles (including tank-shell), umbrella squash, exploded propane & vault unlock
    sim.projectiles.push(
      { id: 1, kind: "rocket", x: 0, y: 2, z: -10, vx: 0, vy: 0, vz: 10, ttl: 2, damage: 145 },
      {
        id: 2,
        kind: "agent-bullet",
        x: 2,
        y: 1.3,
        z: -12,
        vx: 0,
        vy: 0,
        vz: -10,
        ttl: 1,
        damage: 1,
      },
      {
        id: 3,
        kind: "tank-shell",
        x: 0,
        y: 1.9,
        z: 5,
        vx: 0,
        vy: 0,
        vz: -18,
        ttl: 2,
        damage: 1,
      },
    );
    if (sim.umbrellas[0]) sim.umbrellas[0].squashTimer = 0.18;
    if (sim.propaneTanks[0]) sim.propaneTanks[0].exploded = true;
    renderer.update(0.02);

    // 5. Cinematic slow-mo takedown camera
    sim.triggerTakedownState();
    renderer.update(0.02);

    // 6. Exercise all VFX events (including all 8 multi-biome events) and advance pools to expiration
    const events: SimEvent[] = [
      {
        type: "weapon-fired",
        weaponId: "pistol",
        originX: 0,
        originY: 0.4,
        originZ: -20,
        dirX: 0,
        dirY: 0,
        dirZ: 1,
        hitX: 0,
        hitY: 0.4,
        hitZ: 30,
        hitKind: "none",
      },
      {
        type: "weapon-fired",
        weaponId: "smg",
        originX: 0,
        originY: 0.4,
        originZ: -20,
        dirX: 0,
        dirY: 0,
        dirZ: 1,
        hitX: 0,
        hitY: 0.4,
        hitZ: -19.98,
        hitKind: "world",
      },
      {
        type: "weapon-fired",
        weaponId: "rocket",
        originX: 0,
        originY: 0.4,
        originZ: -20,
        dirX: 0,
        dirY: 0,
        dirZ: 1,
        hitX: 0,
        hitY: 0.4,
        hitZ: -18,
        hitKind: "none",
      },
      { type: "agent-hit", agentId: 0, crit: true, staggered: true, x: 1, y: 1.4, z: -15 },
      { type: "takedown-impact", agentId: 0, x: -2, y: 1.2, z: -17, weaponId: "pistol" },
      { type: "explosion", x: 5, y: 1, z: -5, radius: 4.2 },
      { type: "acorn-pickup", golden: true, x: -14, y: 2.5, z: -16, name: "Picket Fence" },
      { type: "acorn-pickup", golden: false, x: -5, y: 1.5, z: -18 },
      { type: "umbrella-bounce", umbrellaId: 0, x: 15, y: 2.3, z: -14 },
      { type: "trash-bin-hit", binId: 0, x: -13, y: 0.5, z: -12 },
      { type: "target-hit", targetId: 0, wingCleared: false, x: -28.8, y: 5.2, z: -7.5 },
      { type: "target-hit", targetId: 2, wingCleared: true, x: -28.8, y: 5.2, z: 7.5 },
      { type: "water-splash", x: 0, y: 0.2, z: -14 },
      { type: "slide-complete", slideId: 0, allCompleted: false, x: -10, y: 1.4, z: 0 },
      { type: "slide-complete", slideId: 2, allCompleted: true, x: 0, y: 1.4, z: 10 },
      { type: "hazard-respawn", kind: "lava", x: 0, y: 2.0, z: -26 },
      { type: "tank-fire", x: 0, y: 1.85, z: 7 },
      { type: "tank-tread-hit", treadId: "TreadFL", destroyed: false, x: -1.3, y: 0.5, z: 10.9 },
      { type: "tank-tread-hit", treadId: "TreadFL", destroyed: true, x: -1.3, y: 0.5, z: 10.9 },
      { type: "tank-stunned", phase: 1, x: 0, y: 2.25, z: 9.5 },
      { type: "tank-hatch-hit", phaseCleared: false, defeated: false, x: 0, y: 2.25, z: 9.5 },
      { type: "tank-hatch-hit", phaseCleared: true, defeated: false, x: 0, y: 2.25, z: 9.5 },
      { type: "tank-hatch-hit", phaseCleared: true, defeated: true, x: 0, y: 2.25, z: 9.5 },
      { type: "player-damaged", hp: 4, maxHp: 5 },
    ];
    renderer.handleEvents(events);
    for (let i = 0; i < 35; i += 1) {
      renderer.update(0.03);
    }

    // 7. World revision reset flushes VFX cleanly
    sim.reset(false);
    sim.vaultUnlocked = true;
    renderer.update(0.016);

    // 8. Clean idempotent dispose
    renderer.dispose();
    renderer.dispose();
    renderer.update(0.016);

    scene.dispose();
    engine.dispose();
  });

  it("rebuilds and disposes stage geometry cleanly across all 5 biomes, targets, slides, moving platforms, and Boss Tank", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const sim = new SquirrelSimulation(false, "cookout-cul-de-sac");

    const renderer = new SquirrelWorldRenderer(scene, sim, {
      modelLoader: createArticulatedMockLoader(true),
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(renderer.getLoadedModelCount()).toBe(10);

    // Level 2: Secret Bunker (lava pulse + shootable target panel red -> green flip)
    sim.setLevel("secret-bunker", false);
    renderer.update(0.016);
    expect(renderer.getBuiltLevelId()).toBe("secret-bunker");
    // Animated lava material stays unfrozen; static materials are frozen
    expect(scene.getMaterialByName("sq-bunker-lava-mat")?.isFrozen).toBe(false);
    expect(scene.getMaterialByName("sq-bunker-outer-wall")?.isFrozen).toBe(true);
    const targetOuter = scene.getMeshByName("sq-target-outer-0");
    expect(targetOuter).not.toBeNull();
    expect(targetOuter?.isWorldMatrixFrozen).toBe(true);
    const redMat = targetOuter?.material;
    if (sim.shootTargets[0]) sim.shootTargets[0].lit = true;
    renderer.update(0.016);
    expect(targetOuter?.material).not.toBe(redMat);
    // Resetting level flips target material back to red
    sim.reset(false);
    renderer.update(0.016);
    expect(targetOuter?.material).toBe(redMat);

    // Level 3: Splash Zone (water shimmer, ThinInstance ripples, sloped slide chutes turning GOLD on complete)
    sim.setLevel("splash-zone", false);
    renderer.update(0.016);
    expect(renderer.getBuiltLevelId()).toBe("splash-zone");
    expect(scene.getMaterialByName("sq-wp-water-mat")?.isFrozen).toBe(false);
    const rippleMesh = scene.getMeshByName("sq-wp-ripples");
    expect(rippleMesh).toBeInstanceOf(Mesh);
    expect(rippleMesh instanceof Mesh ? rippleMesh.thinInstanceCount : 0).toBeGreaterThan(0);
    const slideRail = scene.getMeshByName("sq-slide-rail-0--1");
    expect(slideRail).not.toBeNull();
    expect(slideRail?.isWorldMatrixFrozen).toBe(true);
    const defaultRailMat = slideRail?.material;
    if (sim.slideChutes[0]) sim.slideChutes[0].completed = true;
    renderer.update(0.016);
    expect(slideRail?.material).not.toBe(defaultRailMat);
    // Restarting resets rail back to default
    sim.reset(false);
    renderer.update(0.016);
    expect(slideRail?.material).toBe(defaultRailMat);

    // Level 4: Platforms in the Sky (cloud sea, summit flagpole pennant, moving platforms synced!)
    sim.setLevel("platforms-in-the-sky", false);
    renderer.update(0.016);
    expect(renderer.getBuiltLevelId()).toBe("platforms-in-the-sky");
    const mpNode = scene.getTransformNodeByName("sq-mp-mp-south-west");
    expect(mpNode).not.toBeNull();
    if (sim.movingPlatforms[0]) {
      sim.movingPlatforms[0].x = -9.5;
      sim.movingPlatforms[0].y = 4.4;
      sim.movingPlatforms[0].z = -18.5;
    }
    renderer.update(0.016);
    expect(mpNode?.position.y).toBeCloseTo(4.4, 3);

    // Level 5: Father's Tank Hangar (lazy-loads boss-tank.glb on demand, ThinInstance spotlights, hatch open sign, reinforcements!)
    sim.setLevel("fathers-tank-hangar", false);
    renderer.update(0.016);
    await new Promise((resolve) => setTimeout(resolve, 10));
    renderer.update(0.016);
    expect(renderer.getBuiltLevelId()).toBe("fathers-tank-hangar");
    expect(renderer.getLoadedModelCount()).toBe(11);
    const spotMesh = scene.getMeshByName("sq-hangar-spots");
    expect(spotMesh instanceof Mesh ? spotMesh.thinInstanceCount : 0).toBe(5);
    // boss-tank fallback is disposed once boss-tank.glb mounts
    expect(scene.getTransformNodeByName("sq-boss-tank-fb")).toBeNull();

    const tankLaser = scene.getMeshByName("sq-tank-aim-laser");
    const tankHalo = scene.getMeshByName("sq-tank-hatch-halo");
    expect(tankLaser).not.toBeNull();
    expect(tankHalo).not.toBeNull();

    // Telegraph laser turns on when tank.telegraphProgress > 0
    if (sim.bossTank) {
      sim.bossTank.state = "telegraph";
      sim.bossTank.telegraphProgress = 0.65;
    }
    renderer.handleEvents([{ type: "tank-fire", x: 0, y: 1.85, z: 7 }]);
    renderer.update(0.016);
    expect(tankLaser?.isEnabled()).toBe(true);
    expect(tankHalo?.isEnabled()).toBe(false);

    // Stunned state opens hatch with exact negative X rotation (-1.85 rad), shows golden halo, hides tread glow
    sim.setBossTankStunned();
    renderer.update(0.016);
    expect(tankHalo?.isEnabled()).toBe(true);
    expect(tankLaser?.isEnabled()).toBe(false);
    const hatchNode = scene.transformNodes.find((n) => n.name.endsWith("_HatchPivot"));
    expect(hatchNode?.rotation.x).toBeCloseTo(-1.85, 3);

    // Dynamically spawned Phase 2 reinforcement Agent renders cleanly on the fly
    const reinforcement = sim.level.bossTank?.reinforcementSpawns[0];
    expect(reinforcement).toBeDefined();
    if (reinforcement) {
      sim.agents.push({
        id: reinforcement.id,
        archetype: reinforcement.archetype,
        name: reinforcement.name,
        isBoss: false,
        x: reinforcement.x,
        y: reinforcement.y,
        z: reinforcement.z,
        vx: 0,
        vy: 0,
        vz: 0,
        yaw: reinforcement.yaw,
        hp: reinforcement.hp,
        maxHp: reinforcement.hp,
        weaponId: reinforcement.weaponId,
        state: "chase",
        stateTimer: 0,
        telegraphProgress: 0,
        fireCooldown: 0.5,
        staggerTimer: 0,
        disarmedTimer: 0,
        ragdollSpinX: 0,
        ragdollSpinZ: 0,
        hitFlashTimer: 0,
        patrolPoints: reinforcement.patrolPoints,
        patrolIndex: 0,
        alertOriginX: reinforcement.x,
        alertOriginZ: reinforcement.z,
        baseY: reinforcement.y,
      });
      renderer.update(0.016);
      expect(
        scene.getTransformNodeByName(`sq-agent-root-${String(reinforcement.id)}`),
      ).not.toBeNull();
    }

    // Defeated state tilts tank hull & hides halo/laser
    if (sim.bossTank) {
      sim.bossTank.state = "defeated";
    }
    renderer.update(0.016);
    expect(tankHalo?.isEnabled()).toBe(false);
    expect(tankLaser?.isEnabled()).toBe(false);

    // Leaving Stage 5 disposes boss-tank from the catalog (11 -> 10)
    sim.setLevel("cookout-cul-de-sac", true);
    renderer.update(0.016);
    expect(renderer.getLoadedModelCount()).toBe(10);
    // Rebuilding Stage 1 with models already loaded skips creating fallback primitives
    expect(scene.getTransformNodeByName("sq-agent-fb-0")).toBeNull();
    expect(scene.getMeshByName("sq-golden-fb-0")).toBeNull();

    // Switch back through all levels in menu mode to confirm Title Camera presets work for every stage
    for (const id of LEVEL_ORDER) {
      sim.setLevel(id, true);
      renderer.update(0.016);
      expect(renderer.getBuiltLevelId()).toBe(id);
    }

    renderer.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("restores Boss Agent overhead marker on same-stage retry and renders >96 compacted brown acorns via ThinInstance", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const sim = new SquirrelSimulation(false, "cookout-cul-de-sac");
    const renderer = new SquirrelWorldRenderer(scene, sim, {
      modelLoader: createArticulatedMockLoader(),
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    renderer.update(0.016);

    // 1. Boss Agent marker reappears after defeating Boss Agent and restarting the same stage
    const boss = sim.agents.find((a) => a.isBoss);
    expect(boss).toBeDefined();
    if (boss) {
      const markerRoot = scene.getTransformNodeByName(`sq-agent-marker-${String(boss.id)}`);
      expect(markerRoot?.isEnabled()).toBe(true);

      boss.state = "defeated";
      renderer.update(0.016);
      expect(markerRoot?.isEnabled()).toBe(false);

      sim.reset(false);
      renderer.update(0.016);
      expect(markerRoot?.isEnabled()).toBe(true);
    }

    // 2. Spawn > 96 uncollected brown acorns -> all render cleanly via ThinInstance batch (zero invisible acorns!)
    for (let i = 0; i < 70; i += 1) {
      sim.brownAcorns.push({
        id: 2000 + i,
        x: (i % 10) - 5,
        y: 0.4,
        z: Math.floor(i / 10) - 5,
        vx: 0,
        vy: 0,
        vz: 0,
        grounded: true,
        dynamic: true,
        collected: false,
        bobPhase: i * 0.2,
      });
    }
    const uncollected = sim.brownAcorns.filter((a) => !a.collected).length;
    expect(uncollected).toBeGreaterThan(96);
    renderer.update(0.016);

    const acornMesh = scene.meshes.find((m) => m.name.startsWith("acorn-thin-master_"));
    expect(acornMesh).toBeInstanceOf(Mesh);
    expect(acornMesh instanceof Mesh ? acornMesh.thinInstanceCount : 0).toBe(uncollected);

    renderer.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("renders all 5 biomes cleanly with primitive fallbacks in headless NullEngine (no model loader)", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const sim = new SquirrelSimulation(false, "fathers-tank-hangar");

    const renderer = new SquirrelWorldRenderer(scene, sim);
    expect(renderer.areModelsReady()).toBe(true);
    expect(renderer.getLoadedModelCount()).toBe(0);

    // Exercise fallback Boss Tank rig (stunned, destroyed tread, defeated)
    renderer.update(0.016);
    sim.setBossTankStunned();
    renderer.update(0.016);
    if (sim.bossTank) {
      sim.bossTank.state = "defeated";
    }
    renderer.update(0.016);

    // Cycle remaining biomes on fallback path
    for (const id of LEVEL_ORDER) {
      sim.setLevel(id, false);
      renderer.update(0.016);
      expect(renderer.getBuiltLevelId()).toBe(id);
    }

    renderer.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("supports deferBuild staged construction, 10-model Stage-1 progressive load (excluding boss-tank), and 2-pass shader warmup", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const sim = new SquirrelSimulation(true, "cookout-cul-de-sac");
    const loadedUrls: string[] = [];
    const baseLoader = createArticulatedMockLoader();
    const trackingLoader: ModelContainerLoader = (source, targetScene) => {
      if (typeof source === "string") {
        loadedUrls.push(source);
      }
      return baseLoader(source, targetScene);
    };

    const renderer = new SquirrelWorldRenderer(scene, sim, {
      modelLoader: trackingLoader,
      deferBuild: true,
    });

    // Deferred constructor does not build stage or kick off model loads yet
    expect(renderer.getBuiltLevelId()).toBeNull();
    expect(renderer.getLoadedModelCount()).toBe(0);
    expect(renderer.areModelsReady()).toBe(false);
    expect(renderer.getInitialModelCount()).toBe(10);
    expect(loadedUrls).toHaveLength(0);

    // Updating or dispatching events before persistent build is a safe no-op
    renderer.update(0.016);
    renderer.handleEvents([{ type: "player-damaged", hp: 4, maxHp: 5 }]);
    expect(renderer.getBuiltLevelId()).toBeNull();

    // Stage 1 progressive model load fetches exactly 10 models (9 core + oak-tree; NO boss-tank!)
    const progressCounts: number[] = [];
    const queue = renderer.startInitialModelLoad({
      concurrency: 6,
      onModelLoaded: (loaded) => {
        progressCounts.push(loaded);
      },
    });
    const ok = await queue.promise;
    expect(ok).toBe(true);
    expect(renderer.areModelsReady()).toBe(true);
    expect(renderer.getLoadedModelCount()).toBe(10);
    expect(progressCounts).toHaveLength(10);
    expect(loadedUrls.some((url) => url.includes("boss-tank"))).toBe(false);

    // Stage 2: persistent systems + Stage 1 neighborhood & models
    renderer.buildPersistentSystems();
    renderer.buildPersistentSystems(); // idempotent
    renderer.buildInitialStageAndPopulateModels();
    expect(renderer.getBuiltLevelId()).toBe("cookout-cul-de-sac");
    expect(scene.getMeshByName("sq-acorn-fb-proto")).toBeNull();

    // Stage 3: 2-pass wide-FOV shader warmup + 1 clean frame, restoring exact camera FOV/pose
    const renderSpy = vi.spyOn(scene, "render");
    const camFovBefore = sim.level.titleCamera.fov;
    renderer.runShaderWarmup();
    expect(renderSpy).toHaveBeenCalledTimes(3);
    expect(renderer.getCamera().fov).toBeCloseTo(camFovBefore, 4);

    renderer.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("disposes cleanly when deferBuild renderer is disposed before persistent build starts", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const sim = new SquirrelSimulation(true, "cookout-cul-de-sac");

    const renderer = new SquirrelWorldRenderer(scene, sim, {
      modelLoader: createArticulatedMockLoader(),
      deferBuild: true,
    });

    expect(() => {
      renderer.dispose();
      renderer.dispose();
    }).not.toThrow();

    scene.dispose();
    engine.dispose();
  });

  it("restores camera FOV and pose via try/finally even if scene.render throws during runShaderWarmup", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const sim = new SquirrelSimulation(true, "cookout-cul-de-sac");

    const renderer = new SquirrelWorldRenderer(scene, sim, {
      deferBuild: true,
    });
    renderer.buildPersistentSystems();
    renderer.buildInitialStageAndPopulateModels();
    renderer.update(0);

    const camera = renderer.getCamera();
    const origFov = camera.fov;
    const origPos = camera.position.clone();
    const origRot = camera.rotation.clone();

    let fovDuringRender = 0;
    vi.spyOn(scene, "render").mockImplementation(() => {
      fovDuringRender = camera.fov;
      throw new Error("warmup render failed");
    });

    expect(() => {
      renderer.runShaderWarmup();
    }).toThrow("warmup render failed");

    expect(fovDuringRender).toBeCloseTo(1.55, 4);
    expect(camera.fov).toBeCloseTo(origFov, 4);
    expect(camera.position.x).toBeCloseTo(origPos.x, 4);
    expect(camera.position.y).toBeCloseTo(origPos.y, 4);
    expect(camera.position.z).toBeCloseTo(origPos.z, 4);
    expect(camera.rotation.x).toBeCloseTo(origRot.x, 4);
    expect(camera.rotation.y).toBeCloseTo(origRot.y, 4);
    expect(camera.rotation.z).toBeCloseTo(origRot.z, 4);

    renderer.dispose();
    scene.dispose();
    engine.dispose();
  });
});
