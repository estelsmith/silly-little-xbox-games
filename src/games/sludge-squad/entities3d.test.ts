import { Animation } from "@babylonjs/core/Animations/animation";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { Skeleton } from "@babylonjs/core/Bones/skeleton";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, describe, expect, it } from "vitest";
import type { ModelInstance, ModelInstanceOptions } from "../../shared/modelAssets.ts";
import { THUNDER_FLAME_RANGE_M } from "./constants.ts";
import { ToxicEntitiesRenderer } from "./entities3d.ts";
import {
  type CatalogModelId,
  MODEL_WALK_STRIDE_MPS,
  type ToxicModelCatalog,
} from "./modelCatalog.ts";
import { SludgeSquadSimulation } from "./simulation.ts";
import type { EnemySimState, ExplosionVfxState, SquadmateSimState } from "./types.ts";
import { sampleTerrainHeight } from "./worldData.ts";

const DT = 1 / 60;

/** Node tree of a stand-in model: [name, parent name, position]. */
type NodeSpec = readonly [string, string | null, readonly [number, number, number]];

const TURRET_NODES: readonly NodeSpec[] = [
  ["TurretYaw", null, [0, 1.8, -1.4]],
  ["TurretPitch", "TurretYaw", [0, 0.2, 0]],
  ["Muzzle", "TurretPitch", [0, 0, 1.3]],
];

const HIPS: readonly NodeSpec[] = [["Hips", null, [0, 0.9, 0]]];

const COMMANDO: readonly NodeSpec[] = [
  ["Pelvis", null, [0, 0.9, 0]],
  ["Chest", "Pelvis", [0, 0.3, 0]],
  ["WeaponSocket_R", "Chest", [0.2, 0, 0.3]],
];

const MODEL_NODES: Partial<Record<CatalogModelId, readonly NodeSpec[]>> = {
  "zombie-roamer": HIPS,
  "zombie-sprinter": HIPS,
  "zombie-nuker": HIPS,
  "zombie-spitter": HIPS,
  "zombie-goon": HIPS,
  "zombie-skunk": HIPS,
  "zombie-snare": HIPS,
  "zombie-stalker": HIPS,
  "vehicle-thunder": TURRET_NODES,
  "vehicle-ambulance": TURRET_NODES,
  "vehicle-cab-interior": [["SteeringWheel", null, [0, -0.15, 0.35]]],
  "commando-walter": COMMANDO,
  "commando-ruby": COMMANDO,
  "commando-cato": COMMANDO,
  "commando-astrid": COMMANDO,
  "squad-rifle": [["Muzzle", null, [0, 0.05, 0.6]]],
  "squad-shotgun": [["Muzzle", null, [0, 0.05, 0.6]]],
  "squad-smg": [["Muzzle", null, [0, 0.05, 0.4]]],
  "fort-auto-turret": [["TurretHead", null, [0, 1.38, 0]]],
  "fort-shock-coil": [],
  "fort-floodlight": [],
  "fort-barbed-wire": [],
  "throwable-molotov": [],
  "throwable-bait": [],
  "jerry-can": [],
  "slob-boss": [["Hips", null, [0, 1.4, 0]]],
};

class FakeCatalog {
  readonly clips = new Map<string, AnimationGroup>();
  private readonly scene: Scene;

  constructor(scene: Scene) {
    this.scene = scene;
  }

  isLoaded(id: CatalogModelId): boolean {
    return MODEL_NODES[id] !== undefined;
  }

  instantiate(id: CatalogModelId, options: ModelInstanceOptions = {}): ModelInstance | null {
    const spec = MODEL_NODES[id];
    const prefix = options.namePrefix ?? id;
    if (!spec) {
      return null;
    }
    const root = new TransformNode(`${prefix}_root`, this.scene);
    const body = new Mesh(`${prefix}_body`, this.scene);
    body.parent = root;
    // Babylon's glTF loader hangs everything under a mirrored node, which flips yaw and roll
    const mirrored = new TransformNode(`${prefix}___root__`, this.scene);
    mirrored.parent = root;
    mirrored.scaling.x = -1;
    const nodes = new Map<string, TransformNode>();
    for (const [name, parent, at] of spec) {
      const node = new TransformNode(`${prefix}_${name}`, this.scene);
      node.parent = parent === null ? mirrored : (nodes.get(parent) ?? mirrored);
      node.position.set(at[0], at[1], at[2]);
      node.rotationQuaternion = Quaternion.Identity();
      nodes.set(name, node);
    }
    const animationGroups: AnimationGroup[] = [];
    const skeletons: Skeleton[] = [];
    const animated = ["Hips", "Pelvis", "Chest"].flatMap((name) => nodes.get(name) ?? []);
    if (animated.length > 0) {
      skeletons.push(new Skeleton(`${prefix}_skel`, prefix, this.scene));
      for (const name of ["Idle", "Walk", "Attack", "Death", "Death_B"]) {
        const group = new AnimationGroup(`${prefix}_${name}`, this.scene);
        for (const node of animated) {
          const anim = new Animation(name, "position", 30, Animation.ANIMATIONTYPE_VECTOR3);
          anim.setKeys([
            { frame: 0, value: node.position.clone() },
            { frame: 30, value: new Vector3(0, 0.1, 0) },
          ]);
          group.addTargetedAnimation(anim, node);
        }
        animationGroups.push(group);
        this.clips.set(`${prefix}_${name}`, group);
      }
    }
    return {
      root,
      rootNodes: [root],
      animationGroups,
      skeletons,
      freeze: () => undefined,
      dispose: () => {
        root.dispose();
      },
    };
  }
}

interface Rig {
  readonly scene: Scene;
  readonly camera: UniversalCamera;
  readonly sim: SludgeSquadSimulation;
  readonly entities: ToxicEntitiesRenderer;
  readonly clips: ReadonlyMap<string, AnimationGroup>;
  readonly sync: (frames?: number) => void;
}

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup();
  }
});

function createRig(): Rig {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const camera = new UniversalCamera("cam", new Vector3(0, 3, -12), scene);
  scene.activeCamera = camera;
  const catalog = new FakeCatalog(scene);
  const entities = new ToxicEntitiesRenderer(scene, catalog as unknown as ToxicModelCatalog);
  const sim = new SludgeSquadSimulation("strike");
  sim.startMission("strike");
  sim.enemies.length = 0;
  cleanups.push(() => {
    entities.dispose();
    scene.dispose();
    engine.dispose();
  });
  return {
    scene,
    camera,
    sim,
    entities,
    clips: catalog.clips,
    sync: (frames = 1) => {
      for (let i = 0; i < frames; i += 1) {
        entities.sync(sim, DT);
      }
    },
  };
}

function nodeNamed(scene: Scene, name: string): TransformNode {
  const node = scene.getTransformNodeByName(name);
  if (!node) {
    throw new Error(`missing node ${name}`);
  }
  return node;
}

function meshNamed(scene: Scene, name: string): Mesh {
  const mesh = scene.getMeshByName(name);
  if (!(mesh instanceof Mesh)) {
    throw new Error(`missing mesh ${name}`);
  }
  return mesh;
}

function worldOf(node: TransformNode): Vector3 {
  const chain: TransformNode[] = [];
  for (let n: TransformNode | null = node; n; n = n.parent as TransformNode | null) {
    chain.unshift(n);
  }
  chain.forEach((n) => n.computeWorldMatrix(true));
  return node.getAbsolutePosition().clone();
}

/** Translation and local +Y length axis of thin instance `index`. */
function thinPositions(mesh: Mesh): Vector3[] {
  const count = mesh.thinInstanceCount;
  return mesh
    .thinInstanceGetWorldMatrices()
    .slice(0, count)
    .map((m: Matrix) => m.getTranslation());
}

function explosion(style: "fireball" | "ground-slam", x = 0, z = 6): ExplosionVfxState {
  return {
    id: 900,
    x,
    y: sampleTerrainHeight(x, z) + 0.6,
    z,
    radius: 6,
    style,
    colorHex: "#FF7A14",
    ttlSec: 1.1,
    maxTtlSec: 1.55,
  };
}

function firstMate(sim: SludgeSquadSimulation): SquadmateSimState {
  const mate = sim.squadmates[0];
  if (!mate) {
    throw new Error("no squadmate");
  }
  return mate;
}

function onlyEnemy(sim: SludgeSquadSimulation): EnemySimState {
  const enemy = sim.enemies[0];
  if (!enemy) {
    throw new Error("no enemy");
  }
  return enemy;
}

describe("explosions", () => {
  it("burns from the ground up and turns every puff to the camera", () => {
    const { scene, sim, camera, sync } = createRig();
    sim.explosions.push(explosion("fireball"));
    sync();
    const fire = meshNamed(scene, "explosion-fire-proto");
    expect(fire.thinInstanceCount).toBeGreaterThan(4);
    const ground = sampleTerrainHeight(0, 6);
    const puffs = thinPositions(fire);
    expect(Math.min(...puffs.map((p) => p.y)) - ground).toBeLessThan(1.6);
    for (const m of fire.thinInstanceGetWorldMatrices().slice(0, fire.thinInstanceCount)) {
      const facing = Vector3.TransformNormal(new Vector3(0, 0, 1), m).normalize();
      const away = m.getTranslation().subtract(camera.position).normalize();
      expect(Vector3.Dot(facing, away)).toBeGreaterThan(0.999);
    }
  });

  it("stays about as tall as it is wide, with its foot on the ground, until it burns out", () => {
    const { scene, sim, sync } = createRig();
    const blast = explosion("fireball");
    sim.explosions.push(blast);
    const ground = sampleTerrainHeight(0, 6);
    const fire = meshNamed(scene, "explosion-fire-proto");
    const quadHalf = Math.max(...(fire.getVerticesData("position") ?? []));
    let highest = 0;
    let lowestAtPeak = Infinity;
    for (let ttl = 1.5; ttl > 0.6; ttl -= 0.05) {
      Object.assign(blast, { ttlSec: ttl });
      sync();
      if (!fire.isEnabled() || fire.thinInstanceCount === 0) continue;
      fire._thinInstanceDataStorage.worldMatrices = null; // Babylon keeps the first read
      const edges = fire
        .thinInstanceGetWorldMatrices()
        .slice(0, fire.thinInstanceCount)
        .map((m) => {
          const half = Vector3.TransformNormal(Vector3.Up(), m).length() * quadHalf;
          const y = m.getTranslation().y - ground;
          return { top: y + half, bottom: y - half };
        });
      const top = Math.max(...edges.map((e) => e.top));
      if (top > highest) {
        highest = top;
        lowestAtPeak = Math.min(...edges.map((e) => e.bottom));
      }
    }
    expect(highest).toBeGreaterThan(blast.radius * 0.5);
    expect(highest).toBeLessThan(blast.radius);
    expect(lowestAtPeak).toBeLessThan(0.5);
  });

  it("draws after the alpha-blended road instead of being sorted at the world origin", () => {
    const { scene, sim, camera, sync } = createRig();
    sim.explosions.push(explosion("fireball"));
    sync();
    for (const name of ["explosion-fire-proto", "explosion-smoke-proto"]) {
      const mesh = meshNamed(scene, name);
      if (!mesh.isEnabled()) continue;
      mesh.computeWorldMatrix(true);
      const center = mesh.getBoundingInfo().boundingSphere.centerWorld;
      expect(Vector3.Distance(center, camera.position)).toBeLessThan(0.5);
    }
  });

  it("shows a ground slam as dust, with no fireball", () => {
    const { scene, sim, entities, sync } = createRig();
    sim.explosions.push(explosion("ground-slam"));
    sync();
    expect(entities.getExplosionBatchCounts()).toEqual({ fire: 0, smoke: 0 });
    const goo = scene.meshes.filter(
      (m) => m instanceof Mesh && m.isEnabled() && /goo/i.test(m.name) && m.thinInstanceCount > 10,
    );
    expect(goo).toHaveLength(1);
  });
});

describe("vehicle turrets", () => {
  for (const kind of ["thunder", "ambulance"] as const) {
    it(`points the ${kind} turret where the sim aims`, () => {
      const { scene, sim, sync } = createRig();
      sim.vehicle.kind = kind;
      sim.setInVehicle(true);
      const muzzle = nodeNamed(scene, `glb-vehicle-${kind}_Muzzle`);
      const pitch = nodeNamed(scene, `glb-vehicle-${kind}_TurretPitch`);
      for (const [yaw, down] of [
        [0.3, 0],
        [1.9, 0.35],
        [-2.2, -0.3],
      ] as const) {
        sim.vehicle.turretAimYaw = yaw;
        sim.vehicle.turretAimPitch = down;
        sync(2);
        const along = worldOf(muzzle).subtract(worldOf(pitch)).normalize();
        const aim = new Vector3(
          Math.sin(yaw) * Math.cos(down),
          -Math.sin(down),
          Math.cos(yaw) * Math.cos(down),
        );
        expect(Vector3.Dot(along, aim)).toBeGreaterThan(0.995);
      }
    });
  }

  it("starts the Thunder flame at the nozzle and keeps it alight between shot cooldowns", () => {
    const { scene, sim, sync } = createRig();
    sim.vehicle.kind = "thunder";
    sim.setInVehicle(true);
    sim.vehicle.turretCooldownSec = 0.05;
    sync(6);
    const flame = meshNamed(scene, "thunder-flame-jet-batch");
    const nozzle = worldOf(nodeNamed(scene, "glb-vehicle-thunder_Muzzle"));
    const nearest = (): number =>
      Math.min(...thinPositions(flame).map((p) => Vector3.Distance(p, nozzle)));
    expect(nearest()).toBeLessThan(0.7);
    sim.vehicle.turretCooldownSec = 0;
    sync(3);
    expect(nearest()).toBeLessThan(0.7);
  });

  it("carries the Thunder flame as far as it does damage, along the line of aim", () => {
    const { scene, sim, sync } = createRig();
    sim.vehicle.kind = "thunder";
    sim.setInVehicle(true);
    for (let i = 0; i < 60; i += 1) {
      sim.vehicle.turretCooldownSec = 0.05;
      sync();
    }
    const nozzle = worldOf(nodeNamed(scene, "glb-vehicle-thunder_Muzzle"));
    const yaw = sim.vehicle.turretAimYaw;
    const pitch = sim.vehicle.turretAimPitch;
    const puffs = thinPositions(meshNamed(scene, "thunder-flame-jet-batch")).map((p) => {
      const d = p.subtract(nozzle);
      const ahead = d.x * Math.sin(yaw) + d.z * Math.cos(yaw);
      return { ahead, above: d.y + Math.tan(pitch) * ahead };
    });
    const furthest = Math.max(...puffs.map((p) => p.ahead));
    expect(furthest).toBeGreaterThan(THUNDER_FLAME_RANGE_M * 0.88);
    expect(furthest).toBeLessThan(THUNDER_FLAME_RANGE_M * 1.12);
    const tip = puffs.filter((p) => p.ahead > THUNDER_FLAME_RANGE_M * 0.8);
    const drift = tip.reduce((sum, p) => sum + p.above, 0) / tip.length;
    expect(Math.abs(drift)).toBeLessThan(0.5);
  });

  it("hides the vehicle's own body from the driver's seat and shows it again outside", () => {
    const { scene, sim, entities, sync } = createRig();
    sim.vehicle.kind = "thunder";
    sim.setInVehicle(true);
    sync();
    const body = meshNamed(scene, "glb-vehicle-thunder_body");
    expect(body.isVisible).toBe(true);
    entities.setVehicleCameraMode("cab");
    sync();
    expect(body.isVisible).toBe(false);
    entities.setVehicleCameraMode("chase");
    sync();
    expect(body.isVisible).toBe(true);
  });

  it("seats only the bed gunner in view on the Thunder", () => {
    const { scene, sim, sync } = createRig();
    sim.vehicle.kind = "thunder";
    sim.setInVehicle(true);
    for (const mate of sim.squadmates) {
      mate.inVehicle = true;
    }
    sync(2);
    const visible = sim.squadmates.filter((mate) =>
      nodeNamed(scene, `glb-${mate.modelId}_root`).isEnabled(),
    );
    expect(visible).toHaveLength(1);
  });

  it("turns the cab's steering wheel about its own column", () => {
    const { scene, sim, entities, sync } = createRig();
    sim.vehicle.kind = "maverick";
    sim.setInVehicle(true);
    entities.setVehicleCameraMode("cab");
    sync(2);
    const wheel = nodeNamed(scene, "glb-vehicle-cab-interior_SteeringWheel");
    expect(wheel.isEnabled()).toBe(true);
    const columnOf = (): Vector3 => {
      worldOf(wheel);
      return Vector3.TransformNormal(Vector3.Up(), wheel.getWorldMatrix());
    };
    const column = columnOf();
    const straight = wheel.rotationQuaternion?.clone() ?? Quaternion.Identity();
    sim.vehicle.steerAngle = 0.3;
    sync();
    const turned = wheel.rotationQuaternion ?? Quaternion.Identity();
    expect(Math.abs(Quaternion.Dot(straight, turned))).toBeLessThan(0.95);
    expect(Vector3.Distance(columnOf(), column)).toBeLessThan(1e-3);
  });
});

describe("squadmates", () => {
  it("hold their class weapon and fire from its muzzle", () => {
    const { scene, sim, sync } = createRig();
    for (const mate of sim.squadmates) {
      const socket = nodeNamed(scene, `glb-${mate.modelId}_WeaponSocket_R`);
      const held = socket.getChildTransformNodes(true)[0];
      expect(held?.name).toMatch(/^glb-squad-(rifle|shotgun|smg)-/);
    }
    const mate = firstMate(sim);
    sim.tracers.length = 0;
    mate.fireFlashSec = 0.08;
    sync();
    const socket = nodeNamed(scene, `glb-${mate.modelId}_WeaponSocket_R`);
    const muzzle = socket.getChildTransformNodes(false).find((n) => n.name.endsWith("_Muzzle"));
    if (!muzzle) {
      throw new Error("no muzzle");
    }
    const muzzleAt = worldOf(muzzle);
    const end = new Vector3(mate.x, mate.y + 1.2, mate.z + 20);
    sim.tracers.push({
      id: 7001,
      x0: mate.x,
      y0: mate.y + 1.4,
      z0: mate.z,
      x1: end.x,
      y1: end.y,
      z1: end.z,
      colorHex: "#FFE8A3",
      ttlSec: 0.1,
      maxTtlSec: 0.1,
    });
    sync();
    const at = thinPositions(meshNamed(scene, "tracer-slot-0"))[0] ?? Vector3.Zero();
    const expected = muzzleAt.add(end).scale(0.5);
    expect(Vector3.Distance(at, expected)).toBeLessThan(0.03);
  });
});

describe("walking", () => {
  it("keeps a squadmate's legs walking while the upper body shoots", () => {
    const { scene, sim, sync } = createRig();
    const mate = firstMate(sim);
    const playing = (): string[] =>
      scene.animationGroups
        .filter((g) => g.isPlaying && g.name.startsWith(`glb-${mate.modelId}_`))
        .map((g) => g.name.replace(`glb-${mate.modelId}_`, ""));
    const step = (): void => {
      mate.x += 3 * DT;
      mate.walkPhase += 0.1;
      sync();
    };
    for (let i = 0; i < 10; i += 1) step();
    expect(playing()).toEqual(["Walk"]);
    mate.fireFlashSec = 0.05;
    step();
    expect(playing().sort()).toEqual(["Attack_Arms", "Walk_Legs"]);
    const jointsOf = (clip: string): string[] =>
      (scene.getAnimationGroupByName(`glb-${mate.modelId}_${clip}`)?.targetedAnimations ?? []).map(
        ({ target }) => (target as TransformNode).name.replace(`glb-${mate.modelId}_`, ""),
      );
    expect(jointsOf("Walk_Legs")).toEqual(["Pelvis"]);
    expect(jointsOf("Attack_Arms")).toEqual(["Chest"]);
    // Standing still, the whole body takes the firing stance
    sync(20);
    expect(playing()).toEqual(["Attack"]);
  });

  const walkRatioAt = (kind: "roamer" | "slob-boss", mps: number): number => {
    const { sim, sync, clips } = createRig();
    sim.player.x = 0;
    sim.player.z = 0;
    if (kind === "slob-boss") {
      sim.spawnSlobBossAt(0, 24);
    } else {
      sim.spawnHordeAround(0, 12, 1);
      sim.enemies.splice(1);
    }
    const enemy = onlyEnemy(sim);
    Object.assign(enemy, {
      kind,
      emergeSec: 0,
      attackCooldownSec: 0,
      attackAnimSec: 0,
      x: -4,
      z: 8,
    });
    for (let i = 0; i < 60; i += 1) {
      enemy.x += mps * DT;
      enemy.walkPhase += 0.1;
      sync();
    }
    const walking = [...clips.entries()].filter(
      ([name, clip]) => name.endsWith("_Walk") && /zombie|boss/.test(name) && clip.isPlaying,
    );
    expect(walking).toHaveLength(1);
    return walking[0]?.[1].speedRatio ?? 0;
  };

  it.each(["roamer", "slob-boss"] as const)("steps at the speed the %s covers ground", (kind) => {
    const id = kind === "slob-boss" ? "slob-boss" : "zombie-roamer";
    const stride = MODEL_WALK_STRIDE_MPS[id] ?? 0;
    expect(stride).toBeGreaterThan(0);
    expect(walkRatioAt(kind, stride)).toBeCloseTo(1, 1);
    expect(walkRatioAt(kind, stride * 1.6)).toBeCloseTo(1.6, 1);
  });
});

describe("deaths", () => {
  it("plays a non-looping death clip on a killed zombie and leaves the root on the ground", () => {
    const { sim, sync, clips, scene } = createRig();
    sim.player.x = 0;
    sim.player.z = 0;
    sim.spawnHordeAround(0, 5, 1);
    sim.enemies.splice(1);
    const enemy = onlyEnemy(sim);
    if (enemy.kind !== "roamer") {
      Object.assign(enemy, { kind: "roamer" });
    }
    enemy.emergeSec = 0;
    sync(3);
    enemy.alive = false;
    enemy.hp = 0;
    enemy.ragdollSec = 8;
    enemy.deathElapsedSec = 0.02;
    enemy.deathDurationSec = 1;
    sync(2);
    const playing = [...clips.entries()].filter(
      ([name, clip]) => /zombie-roamer.*_Death(_B)?$/.test(name) && clip.isPlaying,
    );
    expect(playing).toHaveLength(1);
    expect(playing[0]?.[1].loopAnimation).toBe(false);
    const prefix = playing[0]?.[0].replace(/_Death(_B)?$/, "") ?? "";
    const root = nodeNamed(scene, `${prefix}_root`);
    expect(worldOf(root).y).toBeCloseTo(sampleTerrainHeight(enemy.x, enemy.z), 1);
    expect(root.isEnabled()).toBe(true);
  });

  it("keeps the dead boss in the world, collapsing instead of vanishing", () => {
    const { sim, sync, clips, scene } = createRig();
    sim.spawnSlobBossAt(0, 12);
    const boss = onlyEnemy(sim);
    boss.emergeSec = 0;
    sync(3);
    boss.alive = false;
    boss.hp = 0;
    boss.deathDurationSec = 3.5;
    boss.deathElapsedSec = 0.02;
    sync(2);
    const root = nodeNamed(scene, "glb-slob-boss_root");
    expect(root.isEnabled()).toBe(true);
    expect(clips.get("glb-slob-boss_Death")?.isPlaying).toBe(true);
    boss.deathElapsedSec = 9;
    sync(2);
    expect(root.isEnabled()).toBe(true);
  });
});

describe("bodies on the ground", () => {
  it("shows a pile near the player as full models, and only the overflow as limp stand-ins", () => {
    const { scene, sim, sync } = createRig();
    sim.player.x = 0;
    sim.player.z = 0;
    for (let n = 0; n < 4 && sim.enemies.length < 20; n += 1) {
      sim.spawnHordeAround(0, 6, 20 - sim.enemies.length);
    }
    const bodies = sim.enemies.length;
    expect(bodies).toBeGreaterThan(16);
    for (const enemy of sim.enemies) {
      enemy.emergeSec = 0;
      enemy.alive = false;
      enemy.hp = 0;
      enemy.ragdollSec = 12;
      enemy.deathElapsedSec = 2;
      enemy.deathDurationSec = 1;
    }
    sync(2);
    const full = scene.transformNodes.filter(
      (n) => /^glb-zombie-.*_root$/.test(n.name) && !/___root__$/.test(n.name) && n.isEnabled(),
    );
    expect(full.length).toBeGreaterThanOrEqual(12);
    const limp = meshNamed(scene, "corpse-lod-batch").thinInstanceCount;
    expect(full.length + limp).toBe(bodies);
    expect(meshNamed(scene, "zombie-lod-batch").thinInstanceCount).toBe(0);
  });
});

describe("wheel spray", () => {
  const airborne = (mudDepth: number): number => {
    const { scene, sim, sync } = createRig();
    sim.vehicle.kind = "maverick";
    sim.setInVehicle(true);
    sim.vehicle.wheelSlip = 1;
    sim.vehicle.speed = 6;
    sim.vehicle.mudDepth = mudDepth;
    sync(3);
    return meshNamed(scene, "fx-goo-batch").thinInstanceCount;
  };

  it("throws clods only while the wheels are in mud", () => {
    const dry = airborne(0);
    const wet = airborne(0.7);
    expect(dry).toBeLessThanOrEqual(8); // pale tyre dust only
    expect(wet).toBeGreaterThan(dry * 2);
  });
});

describe("shader warm-up", () => {
  it("compiles the scrolled-texture and thrown-body variants before play, then parks them", () => {
    const { scene, entities, sync } = createRig();
    const thrown = (): number =>
      scene.transformNodes.filter(
        (n) => /^glb-throwable-(molotov|bait)-\d+_root$/.test(n.name) && n.isEnabled(),
      ).length;
    // Headless runs have no canvas to paint these on, so give the renderer blank ones
    const scrolled = ["medicDomeTex", "barricadeHexTex", "chargeLaneTex"].map((field) => {
      const texture = new Texture(null, scene);
      Reflect.set(entities, field, texture);
      return texture;
    });
    entities.setShaderWarmupActive(true);
    expect(thrown()).toBe(2);
    // An unscrolled texture compiles another program than the one these effects use in play
    for (const texture of scrolled) {
      expect(texture.getTextureMatrix().isIdentityAs3x2()).toBe(false);
    }
    entities.setShaderWarmupActive(false);
    sync();
    expect(thrown()).toBe(0);
  });
});

describe("throwables", () => {
  const thrownRoot = (scene: Scene, id: string): TransformNode[] =>
    scene.transformNodes.filter((n) => n.name.startsWith(`glb-${id}-`) && n.name.endsWith("_root"));

  it("flies the item that was thrown, and never leaves the last one in the slot", () => {
    const { scene, sim, sync } = createRig();
    const fly = (kind: "molotov" | "bait-grenade", id: number): void => {
      sim.projectiles.length = 0;
      sim.projectiles.push({
        id,
        kind,
        x: 0,
        y: 3,
        z: 4,
        vx: 0,
        vy: 1,
        vz: 12,
        ttlSec: 1.2,
        fromPlayer: true,
      });
      sync();
    };
    const shown = (id: string): number => thrownRoot(scene, id).filter((n) => n.isEnabled()).length;
    fly("molotov", 41);
    expect([shown("throwable-molotov"), shown("throwable-bait")]).toEqual([1, 0]);
    // A new mission empties the pools while the bottle is still in the air
    sim.startMission("strike");
    sim.enemies.length = 0;
    fly("bait-grenade", 42);
    expect([shown("throwable-molotov"), shown("throwable-bait")]).toEqual([0, 1]);
  });
});

describe("defences", () => {
  /** The defence model standing on a spot, by the name of its model instance or built part. */
  const builtAt = (scene: Scene, x: number, z: number): string[] =>
    scene.meshes
      .filter((m) => /^(glb-fort-.*_body|fort-saw-housing-|fort-mortar-base-)/.test(m.name))
      .filter((m) => m.isEnabled() && !m.name.endsWith("-proto"))
      .filter((m) => Math.hypot(worldOf(m).x - x, worldOf(m).z - z) < 0.1)
      .map((m) => m.name);

  it("draws all 6 slots of the later operations, each as the kind that was built there", () => {
    const rig = createRig();
    const drawnAs = {
      "auto-turret": /turret/,
      "shock-coil": /coil|west-ramp/,
      "floodlight-generator": /flood|east-ramp/,
      "barbed-wire": /wire/,
      "saw-trap": /^fort-saw/,
      mortar: /^fort-mortar/,
    } as const;
    for (const operationId of ["red-tide", "slob-blitz"] as const) {
      rig.sim.selectOperation(operationId);
      rig.sim.startMission("strike");
      const slots = rig.sim.fortifications;
      expect(slots).toHaveLength(6);
      const check = (): void => {
        for (const slot of slots) {
          slot.built = true;
          slot.hp = slot.maxHp;
          rig.sim.player.x = slot.x + 3;
          rig.sim.player.z = slot.z;
          rig.sync();
          const drawn = builtAt(rig.scene, slot.x, slot.z);
          expect(drawn).toHaveLength(1);
          expect(drawn[0]).toMatch(drawnAs[slot.kind]);
        }
      };
      check();
      // Three of one kind is more than there are rigs built for it
      for (const slot of slots.slice(0, 3)) slot.kind = "auto-turret";
      check();
    }
  });

  it("clears the hologram and price out of the view of a player who stands on the slot", () => {
    const rig = createRig();
    const slot = rig.sim.fortifications[2];
    if (!slot) throw new Error("no slot");
    const badge = (): readonly [boolean, number] => {
      const mesh = rig.scene.getMeshByName(`fort-holo-cost-${slot.id}`);
      return [mesh?.isVisible ?? false, mesh?.scaling.x ?? 0];
    };
    const standAt = (distance: number): void => {
      rig.sim.player.x = slot.x;
      rig.sim.player.z = slot.z - distance;
      rig.sync();
    };
    standAt(8);
    expect(badge()).toEqual([true, 1]);
    expect(rig.scene.getMeshByName(`fort-holo-3d-${slot.id}`)?.isVisible).toBe(true);
    standAt(2.25);
    expect(badge()[0]).toBe(true);
    expect(badge()[1]).toBeCloseTo(0.5, 5);
    standAt(0.5);
    expect(badge()[0]).toBe(false);
    expect(rig.scene.getMeshByName(`fort-holo-3d-${slot.id}`)?.isVisible).toBe(false);
    standAt(8);
    expect(badge()).toEqual([true, 1]);
  });

  it("turns the head of every turret, also one that borrows another defence's rig", () => {
    const rig = createRig();
    const slots = rig.sim.fortifications;
    for (const slot of slots) {
      slot.kind = "auto-turret";
      slot.built = true;
      slot.hp = slot.maxHp;
      slot.turretYaw = slot.yaw + 0.5;
    }
    rig.sim.player.x = 0;
    rig.sim.player.z = 68;
    rig.sync();
    const heads = rig.scene.transformNodes.filter(
      (n) => n.name.endsWith("_TurretHead") && n.isEnabled(),
    );
    expect(heads).toHaveLength(slots.length);
    for (const head of heads) expect(head.rotation.y).toBeCloseTo(-0.5, 5);
  });
});

describe("mesh budget", () => {
  it("keeps blood, sparks and trails in a handful of batches rather than pools of meshes", () => {
    const { scene } = createRig();
    const pooled = scene.meshes.filter((m) =>
      /blood|spark|trail|fleck|satellite|mist|gib/i.test(m.name),
    );
    expect(pooled.length).toBeLessThan(40);
  });
});
