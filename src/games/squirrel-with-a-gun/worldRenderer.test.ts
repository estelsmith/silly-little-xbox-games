import { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it } from "vitest";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import { WORLD_SOLIDS } from "./config.ts";
import { SquirrelSimulation, type SimEvent } from "./simulation.ts";
import { clampCameraAgainstSolids, SquirrelWorldRenderer } from "./worldRenderer.ts";

function createArticulatedMockLoader(): ModelContainerLoader {
  return (source, targetScene) => {
    const container = new AssetContainer(targetScene);
    const srcText = typeof source === "string" ? source : "";
    const root = new TransformNode("mock-root", targetScene);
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

    if (srcText.includes("squirrel")) {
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

    // Clamps below-ground desired Y
    const low = clampCameraAgainstSolids(0, 0.5, -28, 0, -2.0, -28, WORLD_SOLIDS);
    expect(low.y).toBeGreaterThanOrEqual(0.35);
  });

  it("pulls the camera forward when a house wall blocks the ray", () => {
    // Yellow house wall spans x in [-31, -19], y in [0, 3.6], z in [-15, -5]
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

    // Wait for mock articulated models to populate
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(renderer.areModelsReady()).toBe(true);
    expect(renderer.getLoadedModelCount()).toBe(10);
    expect(renderer.getTotalModelCount()).toBe(10);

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

    // Exercise active projectiles, umbrella squash, exploded propane & vault unlock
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
    );
    if (sim.umbrellas[0]) sim.umbrellas[0].squashTimer = 0.18;
    if (sim.propaneTanks[0]) sim.propaneTanks[0].exploded = true;
    renderer.update(0.02);

    // 5. Cinematic slow-mo takedown camera
    sim.triggerTakedownState();
    renderer.update(0.02);

    // 6. Exercise all VFX events and advance pools to expiration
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

  it("renders cleanly with primitive fallbacks in headless NullEngine", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const sim = new SquirrelSimulation(false);

    const renderer = new SquirrelWorldRenderer(scene, sim);
    expect(renderer.areModelsReady()).toBe(true);
    expect(renderer.getLoadedModelCount()).toBe(0);
    renderer.update(0.016);

    renderer.dispose();
    scene.dispose();
    engine.dispose();
  });
});
