import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import {
  ARENA_OBSTACLES,
  BASE_FOV_RAD,
  BRAZIER_PLACEMENTS,
  PLAYER_EYE_HEIGHT,
} from "./constants.ts";
import type {
  EnemyState,
  PickupState,
  PlayerState,
  ProjectileState,
  SimEvent,
  SimSnapshot,
  ThrownShieldState,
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
    shieldState: "ready",
    shieldHp: 150,
    maxShieldHp: 150,
    shieldRaiseProgress: 0,
    guardBreakTimer: 0,
    parryWindowTimer: 0,
    parryFlashTimer: 0,
    meleeCharges: 3,
    maxMeleeCharges: 3,
    meleeRechargeProgress: 0,
    meleeComboStep: 0,
    meleeAnimTimer: 0,
    meleeAnimDuration: 0.28,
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

function makeSnapshot(overrides: Partial<SimSnapshot> = {}): SimSnapshot {
  return {
    worldRevision: 1,
    mode: "playing",
    wave: 1,
    totalWaves: 3,
    enemiesRemaining: 4,
    enemiesKilled: 0,
    parriesCount: 0,
    score: 0,
    elapsedSec: 0,
    hitstopTimer: 0,
    slowMoTimer: 0,
    timeScale: 1,
    visualClockSec: 0,
    player: makePlayer(),
    thrownShield: makeThrownShield(),
    enemies: [],
    projectiles: [],
    pickups: [],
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

describe("HellbreakerWorldRenderer", () => {
  it("builds Sentinel Courtyard with strict <= 4 lights, capped lit materials, unlit emissives, and frozen static meshes", () => {
    const { engine, scene, camera } = createHeadlessHarness();
    const renderer = new HellbreakerWorldRenderer(scene, camera);

    // Default Babylon camera inputs cleared
    expect(Object.keys(camera.inputs.attached)).toHaveLength(0);
    expect(scene.fogMode).toBe(Scene.FOGMODE_EXP2);

    // Strictly <= 4 total lights; only 2 always-on enabled while idle
    expect(scene.lights.length).toBeLessThanOrEqual(4);
    expect(renderer.getActiveLightCount()).toBe(2);
    expect(renderer.getWorldRevision()).toBe(-1);

    // Every StandardMaterial must either disableLighting (emissive/VFX) or cap maxSimultaneousLights <= 4
    const standardMats = scene.materials.filter(
      (m): m is StandardMaterial => m instanceof StandardMaterial,
    );
    expect(standardMats.length).toBeGreaterThan(10);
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
    expect(unlitCount).toBeGreaterThan(8);
    expect(litCount).toBeGreaterThan(5);

    // Hit-flash material must be lit with <= 4 simultaneous lights (not flat unlit peach)
    const hitFlashMat = scene.getMaterialByName("hb-mat-hit-flash");
    expect(hitFlashMat).toBeInstanceOf(StandardMaterial);
    if (hitFlashMat instanceof StandardMaterial) {
      expect(hitFlashMat.disableLighting).toBe(false);
      expect(hitFlashMat.maxSimultaneousLights).toBeLessThanOrEqual(4);
      expect(hitFlashMat.emissiveColor.r).toBeGreaterThan(0.4);
      expect(hitFlashMat.emissiveColor.r).toBeLessThan(0.85);
    }

    // Courtyard floor, walls, and obstacles are unindexed & frozen
    const floor = scene.getMeshByName("hb-courtyard-floor");
    expect(floor).toBeInstanceOf(Mesh);
    if (floor instanceof Mesh) {
      expect(floor.isUnIndexed).toBe(true);
    }
    expect(floor?.isWorldMatrixFrozen).toBe(true);

    for (const obs of ARENA_OBSTACLES) {
      const name = obs.kind === "pillar" ? `hb-${obs.id}-shaft` : `hb-${obs.id}-body`;
      const mesh = scene.getMeshByName(name);
      expect(mesh).not.toBeNull();
      expect(mesh?.isWorldMatrixFrozen).toBe(true);
    }

    for (let i = 0; i < BRAZIER_PLACEMENTS.length; i += 1) {
      expect(scene.getMeshByName(`hb-brazier-flame-outer-${String(i)}`)).not.toBeNull();
    }

    renderer.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("handles title diorama orbit vs playing camera, Shield Saw raise/parry/break/throw, Shotgun flash, and Gauntlet combo", () => {
    const { engine, scene, camera } = createHeadlessHarness();
    const renderer = new HellbreakerWorldRenderer(scene, camera);

    const vmRoot = scene.getTransformNodeByName("hb-vm-root");
    const shieldVm = scene.getTransformNodeByName("hb-vm-shield-root");
    const shieldParryGlow = scene.getMeshByName("hb-vm-shield-parry-glow");
    const muzzleFlash = scene.getTransformNodeByName("hb-vm-muzzle-flash");
    const gauntletVm = scene.getTransformNodeByName("hb-vm-gauntlet-root");
    const thrownShield = scene.getTransformNodeByName("hb-thrown-shield-root");

    // Title mode: viewmodels hidden, camera orbits unobstructed central lane clear of ARENA_OBSTACLES
    renderer.sync(makeSnapshot({ mode: "title", visualClockSec: 0 }), [], 0.016);
    expect(vmRoot?.isEnabled()).toBe(false);
    const titleX0 = camera.position.x;
    for (let step = 0; step < 32; step += 1) {
      const clock = (step / 32) * ((Math.PI * 2) / 0.14);
      renderer.sync(makeSnapshot({ mode: "title", visualClockSec: clock }), [], 0.016);
      // Camera position must remain outside every obstacle AABB with comfortable margin
      for (const obs of ARENA_OBSTACLES) {
        const insideX = Math.abs(camera.position.x - obs.x) < obs.halfW + 1.0;
        const insideZ = Math.abs(camera.position.z - obs.z) < obs.halfD + 1.0;
        expect(insideX && insideZ).toBe(false);
      }
      // Sightline toward north Hell Rift (0, 17, -46) must never intersect any pillar
      for (const obs of ARENA_OBSTACLES) {
        if (obs.kind !== "pillar") {
          continue;
        }
        const t = (obs.z - camera.position.z) / (-46 - camera.position.z);
        if (t > 0 && t < 1) {
          const rayX = camera.position.x + (0 - camera.position.x) * t;
          expect(Math.abs(rayX - obs.x)).toBeGreaterThan(obs.halfW + 2.0);
        }
      }
    }
    renderer.sync(makeSnapshot({ mode: "title", visualClockSec: 4.0 }), [], 0.016);
    expect(camera.position.x).not.toBeCloseTo(titleX0, 2);

    // Playing mode: viewmodels shown, sprint stride bob & camera pose applied
    renderer.sync(
      makeSnapshot({
        mode: "playing",
        visualClockSec: 1.2,
        player: makePlayer({
          x: 2,
          y: 0.2,
          z: 8,
          yaw: 2.8,
          pitch: -0.1,
          sprinting: true,
          stridePhase: 1.1,
          moveSpeedNorm: 1,
          screenShake: 0.4,
          cameraFovRad: 1.32,
          muzzleFlashTimer: 0.05,
          shotgunRecoil: 0.6,
        }),
      }),
      [],
      0.016,
    );
    expect(vmRoot?.isEnabled()).toBe(true);
    expect(shieldVm?.isEnabled()).toBe(true);
    expect(muzzleFlash?.isEnabled()).toBe(true);
    expect(gauntletVm?.isEnabled()).toBe(false);
    expect(camera.fov).toBeCloseTo(1.32, 3);
    const idleShieldX = shieldVm?.position.x ?? 0;

    // Raised Shield Saw + emerald parry flash stays framed lower-center-left off center reticle
    renderer.sync(
      makeSnapshot({
        player: makePlayer({
          shieldState: "blocking",
          shieldRaiseProgress: 1,
          parryWindowTimer: 0.2,
          parryFlashTimer: 0.12,
        }),
      }),
      [],
      0.016,
    );
    expect((shieldVm?.position.x ?? -1) > idleShieldX).toBe(true);
    expect(shieldVm?.position.x ?? 0).toBeLessThanOrEqual(-0.3);
    expect(shieldVm?.position.y ?? 0).toBeLessThanOrEqual(-0.2);
    expect(shieldVm?.position.z ?? 0).toBeGreaterThanOrEqual(0.72);
    expect(shieldParryGlow?.isEnabled()).toBe(true);
    expect(renderer.getActiveLightCount()).toBe(3);
    expect(renderer.getActiveLightCount()).toBeLessThanOrEqual(4);

    // Guard-broken state swaps plate material cleanly and recovers when ready
    renderer.sync(
      makeSnapshot({
        player: makePlayer({ shieldState: "guard-broken", shieldRaiseProgress: 0 }),
      }),
      [],
      0.016,
    );
    const plate = scene.getMeshByName("hb-vm-shield-plate");
    expect(plate?.material?.name).toBe("hb-mat-shield-broken");

    // Shield Throw hides left-hand viewmodel and displays spinning world shield + accent light
    renderer.sync(
      makeSnapshot({
        player: makePlayer({ shieldState: "thrown", grounded: false, cameraFovRad: 0 }),
        thrownShield: makeThrownShield({
          active: true,
          x: 1,
          y: 1.6,
          z: -4,
          spinAngle: 5,
          recalling: true,
        }),
      }),
      [],
      0.016,
    );
    expect(shieldVm?.isEnabled()).toBe(false);
    expect(thrownShield?.isEnabled()).toBe(true);
    expect(renderer.getActiveLightCount()).toBe(3);

    // Embedded thrown shield protrudes from host Knight's front chest facing host.yaw and emits sparks
    const hostYaw = 0.6;
    const embeddedKnight: EnemyState = {
      id: 99,
      kind: "hell-knight",
      x: 1,
      y: 0,
      z: -6,
      yaw: hostYaw,
      radius: 0.95,
      height: 2.65,
      hp: 180,
      maxHp: 260,
      aiState: "embedded",
      stateTimer: 2.0,
      hitFlashTimer: 0.1,
      burningTimer: 0,
      staggerTimer: 2.0,
      walkPhase: 0,
    };
    renderer.sync(
      makeSnapshot({
        player: makePlayer({ shieldState: "embedded" }),
        enemies: [embeddedKnight],
        thrownShield: makeThrownShield({
          active: true,
          x: embeddedKnight.x,
          y: 1.46,
          z: embeddedKnight.z,
          spinAngle: 12,
          embeddedEnemyId: embeddedKnight.id,
          embedTimer: 2.0,
        }),
      }),
      [{ kind: "shield-embed", position: { x: embeddedKnight.x, y: 1.46, z: embeddedKnight.z } }],
      0.06,
    );
    expect(thrownShield?.isEnabled()).toBe(true);
    expect(thrownShield?.position.x ?? 0).toBeCloseTo(
      embeddedKnight.x + Math.sin(hostYaw) * 0.68,
      2,
    );
    expect(thrownShield?.position.z ?? 0).toBeCloseTo(
      embeddedKnight.z + Math.cos(hostYaw) * 0.68,
      2,
    );
    expect(thrownShield?.rotation.y ?? -1).toBeCloseTo(hostYaw, 3);
    expect(renderer.getActiveLightCount()).toBeLessThanOrEqual(4);

    // Embedded fallback when host enemy is absent still renders safely
    renderer.sync(
      makeSnapshot({
        player: makePlayer({ shieldState: "embedded" }),
        enemies: [],
        thrownShield: makeThrownShield({
          active: true,
          x: 0,
          y: 1.7,
          z: -6,
          spinAngle: 14,
          embeddedEnemyId: 999,
          embedTimer: 1.8,
        }),
      }),
      [],
      0.1,
    );
    expect(thrownShield?.isEnabled()).toBe(true);
    expect(thrownShield?.position.z ?? 0).toBeCloseTo(-6, 2);

    // Power Gauntlet melee combo steps 1, 2, 3
    for (const step of [1, 2, 3] as const) {
      renderer.sync(
        makeSnapshot({
          player: makePlayer({
            meleeComboStep: step,
            meleeAnimTimer: 0.14,
            meleeAnimDuration: step === 3 ? 0 : 0.28,
          }),
        }),
        [],
        0.016,
      );
      expect(gauntletVm?.isEnabled()).toBe(true);
    }

    renderer.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("syncs Imp Stalkers, Armored Hell Knights, projectiles, pickups, VFX events, and flushes cleanly on worldRevision", () => {
    const { engine, scene, camera } = createHeadlessHarness();
    const renderer = new HellbreakerWorldRenderer(scene, camera);

    const enemies: EnemyState[] = [
      {
        id: 1,
        kind: "imp-stalker",
        x: -4,
        y: 0,
        z: -6,
        yaw: 0,
        radius: 0.65,
        height: 1.85,
        hp: 50,
        maxHp: 65,
        aiState: "windup-green",
        stateTimer: 0.5,
        hitFlashTimer: 0.1,
        burningTimer: 1.5,
        staggerTimer: 0,
        walkPhase: 1.2,
      },
      {
        id: 2,
        kind: "imp-stalker",
        x: 4,
        y: 0,
        z: -7,
        yaw: 0.3,
        radius: 0.65,
        height: 1.85,
        hp: 65,
        maxHp: 65,
        aiState: "windup-red",
        stateTimer: 0.4,
        hitFlashTimer: 0,
        burningTimer: 0,
        staggerTimer: 0,
        walkPhase: 2.4,
      },
      {
        id: 3,
        kind: "imp-stalker",
        x: 7,
        y: 0,
        z: -8,
        yaw: 0,
        radius: 0.65,
        height: 1.85,
        hp: 0,
        maxHp: 65,
        aiState: "dead",
        stateTimer: 0,
        hitFlashTimer: 0,
        burningTimer: 0,
        staggerTimer: 0,
        walkPhase: 0,
      },
      {
        id: 4,
        kind: "hell-knight",
        x: 0,
        y: 0,
        z: -10,
        yaw: 0,
        radius: 0.95,
        height: 2.65,
        hp: 200,
        maxHp: 260,
        aiState: "windup-green",
        stateTimer: 0.4,
        hitFlashTimer: 0.1,
        burningTimer: 2.0,
        staggerTimer: 0,
        walkPhase: 0.8,
      },
      {
        id: 5,
        kind: "hell-knight",
        x: 5,
        y: 0,
        z: -12,
        yaw: 0,
        radius: 0.95,
        height: 2.65,
        hp: 150,
        maxHp: 260,
        aiState: "embedded",
        stateTimer: 2.0,
        hitFlashTimer: 0,
        burningTimer: 0,
        staggerTimer: 2.0,
        walkPhase: 0,
      },
      {
        id: 6,
        kind: "hell-knight",
        x: -6,
        y: 0,
        z: -12,
        yaw: 0,
        radius: 0.95,
        height: 2.65,
        hp: 180,
        maxHp: 260,
        aiState: "attack",
        stateTimer: 0.2,
        hitFlashTimer: 0,
        burningTimer: 0,
        staggerTimer: 0,
        walkPhase: 1.5,
      },
    ];

    const projectiles: ProjectileState[] = [
      {
        id: 10,
        kind: "green-surge",
        x: -2,
        y: 1.4,
        z: -2,
        vx: 0,
        vy: 0,
        vz: 10,
        radius: 0.35,
        damage: 16,
        life: 3,
        ownerEnemyId: 1,
      },
      {
        id: 11,
        kind: "red-fire",
        x: 2,
        y: 1.4,
        z: -2,
        vx: 0,
        vy: 0,
        vz: 10,
        radius: 0.35,
        damage: 16,
        life: 3,
        ownerEnemyId: 2,
      },
      {
        id: 12,
        kind: "reflected-surge",
        x: 0,
        y: 1.5,
        z: -5,
        vx: 0,
        vy: 0,
        vz: -25,
        radius: 0.45,
        damage: 40,
        life: 2,
        ownerEnemyId: null,
      },
    ];

    const pickups: PickupState[] = [
      { id: 20, kind: "health", x: -3, y: 0, z: 3, amount: 25, life: 15, bobPhase: 0.2 },
      { id: 21, kind: "armor", x: 0, y: 0, z: 3, amount: 12, life: 15, bobPhase: 1.2 },
      { id: 22, kind: "shells", x: 3, y: 0, z: 3, amount: 3, life: 15, bobPhase: 2.2 },
    ];

    const events: SimEvent[] = [
      {
        kind: "shotgun-fire",
        origin: { x: 0, y: 1.6, z: 10 },
        target: { x: 0, y: 1.5, z: -6 },
        hit: true,
      },
      { kind: "shotgun-dry" },
      { kind: "shield-parry", position: { x: 0, y: 1.5, z: 8 }, reflected: true },
      { kind: "shield-block", absorbed: 20, guardBroken: false },
      { kind: "shield-block", absorbed: 150, guardBroken: true },
      { kind: "shield-embed", position: { x: 5, y: 1.6, z: -12 } },
      { kind: "melee-swing", comboStep: 1, hit: true, position: { x: 0, y: 1.5, z: 6 } },
      { kind: "melee-swing", comboStep: 3, hit: true, position: { x: 0, y: 1.5, z: 6 } },
      { kind: "melee-swing", comboStep: 2, hit: false, position: { x: 0, y: 1.5, z: 6 } },
      {
        kind: "enemy-hit",
        position: { x: -4, y: 1.2, z: -6 },
        enemyKind: "imp-stalker",
        killed: false,
        burningKill: false,
      },
      {
        kind: "enemy-hit",
        position: { x: 4, y: 1.2, z: -7 },
        enemyKind: "imp-stalker",
        killed: true,
        burningKill: true,
      },
      { kind: "player-land", heavy: true, position: { x: 0, y: 0, z: 10 } },
      { kind: "player-land", heavy: false, position: { x: 0, y: 0, z: 10 } },
    ];

    const meshCountBefore = scene.meshes.length;
    renderer.sync(
      makeSnapshot({
        worldRevision: 1,
        visualClockSec: 2.5,
        enemies,
        projectiles,
        pickups,
      }),
      events,
      0.016,
    );

    // Zero runtime mesh allocations during sync
    expect(scene.meshes.length).toBe(meshCountBefore);
    expect(renderer.getWorldRevision()).toBe(1);
    expect(renderer.getActiveLightCount()).toBeLessThanOrEqual(4);
    expect(renderer.getActiveLightCount()).toBe(4);

    // Imp & Knight rigs enabled with telegraphs/auras/daze rings
    expect(scene.getTransformNodeByName("hb-imp-0")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("hb-imp-tele-0")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("hb-imp-burn-0")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("hb-knight-0")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("hb-knight-parry-aura-0")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("hb-knight-daze-1")?.isEnabled()).toBe(true);

    const firstImp = enemies[0];
    const firstKnight = enemies[3];
    const secondProj = projectiles[1];
    const secondPickup = pickups[1];
    expect(firstImp).toBeDefined();
    expect(firstKnight).toBeDefined();
    expect(secondProj).toBeDefined();
    expect(secondPickup).toBeDefined();

    // Update pickups to verify kind switch back to health & shells
    renderer.sync(
      makeSnapshot({
        worldRevision: 1,
        visualClockSec: 2.7,
        enemies:
          firstImp !== undefined && firstKnight !== undefined
            ? [
                { ...firstImp, aiState: "staggered", hitFlashTimer: 0, burningTimer: 0 },
                { ...firstKnight, aiState: "advance", hitFlashTimer: 0, burningTimer: 0 },
              ]
            : [],
        projectiles: secondProj !== undefined ? [{ ...secondProj, kind: "green-surge" }] : [],
        pickups: secondPickup !== undefined ? [{ ...secondPickup, kind: "health" }] : [],
      }),
      [],
      0.05,
    );
    expect(scene.getMeshByName("hb-imp-daze-0")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("hb-imp-1")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("hb-knight-1")?.isEnabled()).toBe(false);

    // Advance enough time so VFX particles, tracers, shockwaves, and pooled lights decay cleanly
    for (let i = 0; i < 12; i += 1) {
      renderer.sync(makeSnapshot({ worldRevision: 1, visualClockSec: 3 + i * 0.1 }), [], 0.08);
    }
    expect(renderer.getActiveLightCount()).toBe(2);

    // Trigger VFX again then bump worldRevision -> immediate flush!
    renderer.sync(
      makeSnapshot({ worldRevision: 1, visualClockSec: 5.0 }),
      [
        { kind: "shield-parry", position: { x: 0, y: 1.5, z: 5 }, reflected: true },
        { kind: "player-land", heavy: true, position: { x: 0, y: 0, z: 5 } },
      ],
      0.016,
    );
    expect(renderer.getActiveLightCount()).toBe(4);
    expect(scene.getMeshByName("hb-vfx-ring-0")?.isEnabled()).toBe(true);

    renderer.sync(makeSnapshot({ worldRevision: 2, visualClockSec: 0 }), [], 0.016);
    expect(renderer.getWorldRevision()).toBe(2);
    expect(renderer.getActiveLightCount()).toBe(2);
    expect(scene.getMeshByName("hb-vfx-ring-0")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("hb-vfx-p-0")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("hb-vfx-tracer-0")?.isEnabled()).toBe(false);

    // Idempotent dispose + post-dispose sync safety
    renderer.dispose();
    renderer.dispose();
    expect(() => {
      renderer.sync(makeSnapshot({ worldRevision: 3 }), [], 0.016);
    }).not.toThrow();

    scene.dispose();
    engine.dispose();
  });

  it("generates procedural DynamicTextures when a 2D canvas context is available and falls back safely if unavailable", () => {
    const { engine, scene, camera } = createHeadlessHarness();
    const fakeCtx = {
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      fillRect: vi.fn(),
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
      const renderer = new HellbreakerWorldRenderer(scene, camera);
      const basaltMat = scene.getMaterialByName("hb-mat-basalt") as StandardMaterial | null;
      const wallMat = scene.getMaterialByName("hb-mat-wall") as StandardMaterial | null;
      const bannerMat = scene.getMaterialByName("hb-mat-banner") as StandardMaterial | null;
      expect(basaltMat?.diffuseTexture).not.toBeNull();
      expect(wallMat?.diffuseTexture).not.toBeNull();
      expect(bannerMat?.diffuseTexture).not.toBeNull();
      expect(fakeCtx.fillRect).toHaveBeenCalled();
      renderer.dispose();
    } finally {
      renderCanvasSpy.mockRestore();
      vi.stubGlobal("document", origDocument);
    }

    // Also verify graceful fallback if document.createElement throws
    const { engine: eng2, scene: sc2, camera: cam2 } = createHeadlessHarness();
    const spy2 = vi
      .spyOn(eng2, "getRenderingCanvas")
      .mockReturnValue(fakeCanvas as unknown as HTMLCanvasElement);
    vi.stubGlobal("document", {
      createElement: vi.fn(() => {
        throw new Error("no canvas");
      }),
    });
    try {
      const r2 = new HellbreakerWorldRenderer(sc2, cam2);
      const basalt2 = sc2.getMaterialByName("hb-mat-basalt") as StandardMaterial | null;
      expect(basalt2?.diffuseTexture).toBeNull();
      r2.dispose();
    } finally {
      spy2.mockRestore();
      vi.stubGlobal("document", origDocument);
    }

    scene.dispose();
    engine.dispose();
    sc2.dispose();
    eng2.dispose();
  });
});
