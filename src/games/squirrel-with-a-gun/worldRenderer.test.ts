import { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it } from "vitest";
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
    expect(renderer.getLoadedModelCount()).toBe(11);
    expect(renderer.getTotalModelCount()).toBe(11);
    expect(renderer.getBuiltLevelId()).toBe("cookout-cul-de-sac");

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
    expect(renderer.getLoadedModelCount()).toBe(11);

    // Level 2: Secret Bunker (lava pulse + shootable target panel red -> green flip)
    sim.setLevel("secret-bunker", false);
    renderer.update(0.016);
    expect(renderer.getBuiltLevelId()).toBe("secret-bunker");
    const targetOuter = scene.getMeshByName("sq-target-outer-0");
    expect(targetOuter).not.toBeNull();
    const redMat = targetOuter?.material;
    if (sim.shootTargets[0]) sim.shootTargets[0].lit = true;
    renderer.update(0.016);
    expect(targetOuter?.material).not.toBe(redMat);
    // Resetting level flips target material back to red
    sim.reset(false);
    renderer.update(0.016);
    expect(targetOuter?.material).toBe(redMat);

    // Level 3: Splash Zone (water shimmer, pool rings, sloped slide chutes turning GOLD on complete)
    sim.setLevel("splash-zone", false);
    renderer.update(0.016);
    expect(renderer.getBuiltLevelId()).toBe("splash-zone");
    const slideRail = scene.getMeshByName("sq-slide-rail-0--1");
    expect(slideRail).not.toBeNull();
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

    // Level 5: Father's Tank Hangar (articulated boss-tank.glb, hatch open sign, tread glow hide, telegraph laser, reinforcements!)
    sim.setLevel("fathers-tank-hangar", false);
    renderer.update(0.016);
    expect(renderer.getBuiltLevelId()).toBe("fathers-tank-hangar");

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
});
