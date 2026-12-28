import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import "@babylonjs/core/Meshes/instancedMesh";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { ARENA_HALF_SIZE, PALETTE } from "./constants.ts";
import type { EnemyState, ShieldRuneId, SimEvent, SimSnapshot, Vec3, WeaponId } from "./types.ts";

const MAX_VFX_PARTICLES = 64;
const MAX_TRACERS = 12;
const MAX_SHOCKWAVES = 8;
const RAIN_STREAK_COUNT = 40;
const EMBER_STREAK_COUNT = 48;
const MIST_CARD_COUNT = 10;
const FISSURE_SEGMENTS = 4;
const HOLY_DAGGER_STREAKS = 4;
const HEAVEN_ARC_SEGMENTS = 4;
const CHARGE_SPEEDLINES = 8;

type ParticleStyle =
  | "parry"
  | "spark"
  | "blood"
  | "fire"
  | "daze"
  | "superheat"
  | "plasma"
  | "acid"
  | "wood"
  | "gold"
  | "sigil";

type ShockwaveStyle =
  "parry" | "landing" | "embed" | "superheat" | "plasma" | "glory" | "sigil" | "gold";

type TracerStyle = "amber" | "cyan" | "molten" | "bfc" | "turret";

interface VfxParticleSlot {
  readonly mesh: Mesh;
  active: boolean;
  age: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  baseScale: number;
  elongate: number;
  style: ParticleStyle;
}

interface TracerSlot {
  readonly mesh: Mesh;
  active: boolean;
  age: number;
  life: number;
  style: TracerStyle;
  baseThickness: number;
}

interface ShockwaveSlot {
  readonly mesh: Mesh;
  active: boolean;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  flatOnFloor: boolean;
  style: ShockwaveStyle;
}

interface PlasmaSphereRig {
  readonly mesh: Mesh;
  active: boolean;
  age: number;
  life: number;
  maxRadius: number;
}

interface GroundFissureRig {
  readonly root: TransformNode;
  readonly plates: readonly Mesh[];
  active: boolean;
  age: number;
  life: number;
}

interface HolySwarmRig {
  readonly streaks: readonly Mesh[];
  readonly startX: number[];
  readonly startY: number[];
  readonly startZ: number[];
  targetX: number;
  targetY: number;
  targetZ: number;
  active: boolean;
  age: number;
  life: number;
}

interface HeavenSplitterRig {
  readonly root: TransformNode;
  readonly bolt: Mesh;
  readonly aura: Mesh;
  readonly arcs: readonly Mesh[];
  readonly halo: Mesh;
  active: boolean;
  age: number;
  life: number;
}

interface AtmosphereStreak {
  readonly mesh: InstancedMesh;
  readonly angleOffset: number;
  readonly radius: number;
  readonly speed: number;
  readonly heightOffset: number;
  readonly isRain: boolean;
}

interface MistCard {
  readonly mesh: InstancedMesh;
  readonly baseAngle: number;
  readonly radius: number;
  readonly baseY: number;
  readonly speed: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function deterministicHash(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function createUnlitMaterial(
  name: string,
  scene: Scene,
  emissiveHex: string,
  alpha = 1,
  backFaceCulling = true,
): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.disableLighting = true;
  mat.diffuseColor = Color3.Black();
  mat.specularColor = Color3.Black();
  mat.emissiveColor = Color3.FromHexString(emissiveHex);
  mat.alpha = alpha;
  mat.backFaceCulling = backFaceCulling;
  return mat;
}

function getTracerStyleForWeapon(weaponId: WeaponId): {
  readonly style: TracerStyle;
  readonly thickness: number;
  readonly count: number;
} {
  switch (weaponId) {
    case "super-shotgun":
      return { style: "amber", thickness: 1.5, count: 3 };
    case "combat-shotgun":
      return { style: "amber", thickness: 1.15, count: 2 };
    case "shredder":
      return { style: "amber", thickness: 0.75, count: 1 };
    case "impaler":
      return { style: "amber", thickness: 1.4, count: 1 };
    case "accelerator":
    case "cycler":
      return { style: "cyan", thickness: 1.1, count: 1 };
    case "chainshot":
      return { style: "molten", thickness: 1.65, count: 1 };
    case "bfc":
      return { style: "bfc", thickness: 2.8, count: 3 };
  }
}

/**
 * Strictly capped, zero-alloc 3D VFX, atmosphere & world waypoint subsystem:
 * - 64 elongated particles, 12 weapon tracers, 8 shockwave rings, Plasma Overload sphere
 * - Dedicated rigs for all 4 Shield Runes (ground-fissure, holy-swarm, auto-turret, heaven-splitter)
 * - Shield Charge speedlines, embedded Shield Saw sparks, Glory Strike & Life Sigil blasts
 * - 40 diagonal rain streaks, 48 rising embers, 10 perimeter ash-mist cards, golden double-diamond waypoint
 * Flushed deterministically on `worldRevision`.
 */
export class HellbreakerVfx3d {
  private readonly scene: Scene;
  private readonly disposables: { dispose(): void }[] = [];
  private readonly materials: StandardMaterial[] = [];

  // Particle & shockwave unlit materials (all disableLighting = true)
  private readonly matParry: StandardMaterial;
  private readonly matSpark: StandardMaterial;
  private readonly matBlood: StandardMaterial;
  private readonly matFire: StandardMaterial;
  private readonly matDaze: StandardMaterial;
  private readonly matSuperheat: StandardMaterial;
  private readonly matPlasma: StandardMaterial;
  private readonly matAcid: StandardMaterial;
  private readonly matWood: StandardMaterial;
  private readonly matGold: StandardMaterial;
  private readonly matSigil: StandardMaterial;

  private readonly matRingParry: StandardMaterial;
  private readonly matRingLanding: StandardMaterial;
  private readonly matRingEmbed: StandardMaterial;
  private readonly matRingSuperheat: StandardMaterial;
  private readonly matRingPlasma: StandardMaterial;
  private readonly matRingGlory: StandardMaterial;
  private readonly matRingSigil: StandardMaterial;
  private readonly matRingGold: StandardMaterial;

  private readonly matTracerAmber: StandardMaterial;
  private readonly matTracerCyan: StandardMaterial;
  private readonly matTracerMolten: StandardMaterial;
  private readonly matTracerBfc: StandardMaterial;
  private readonly matPlasmaSphere: StandardMaterial;
  private readonly matHeavenCore: StandardMaterial;
  private readonly matHeavenAura: StandardMaterial;
  private readonly matHeavenHalo: StandardMaterial;
  private readonly matWaypointGold: StandardMaterial;

  // Pooled combat VFX
  private readonly particles: VfxParticleSlot[] = [];
  private readonly tracers: TracerSlot[] = [];
  private readonly shockwaves: ShockwaveSlot[] = [];
  private readonly plasmaSphere: PlasmaSphereRig;
  private readonly groundFissure: GroundFissureRig;
  private readonly holySwarm: HolySwarmRig;
  private readonly heavenSplitter: HeavenSplitterRig;
  private readonly chargeSpeedlinesRoot: TransformNode;
  private readonly chargeLines: Mesh[] = [];

  // Atmosphere & world waypoint
  private readonly atmosphereStreaks: AtmosphereStreak[] = [];
  private readonly mistCards: MistCard[] = [];
  private readonly waypointRoot: TransformNode;
  private readonly waypointOuter: Mesh;
  private readonly waypointInner: Mesh;

  // Scratch vectors & cursors (zero per-frame allocations)
  private readonly tmpVecA = new Vector3();
  private readonly tmpVecB = new Vector3();
  private readonly tmpVecC = new Vector3();
  private readonly tmpPosScratch: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 };

  private particleCursor = 0;
  private tracerCursor = 0;
  private shockwaveCursor = 0;
  private seedCounter = 1;
  private embedSparkAccum = 0;
  private disposed = false;

  constructor(scene: Scene) {
    this.scene = scene;

    // Unlit emissive VFX materials
    this.matParry = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-parry", scene, PALETTE.parryGreenCore, 1),
    );
    this.matSpark = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-spark", scene, PALETTE.hellRiftCore, 1),
    );
    this.matBlood = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-blood", scene, PALETTE.bloodDark, 0.94),
    );
    this.matFire = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-fire", scene, PALETTE.hellRiftGlow, 0.92),
    );
    this.matDaze = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-daze", scene, PALETTE.dazeViolet, 0.92),
    );
    this.matSuperheat = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-superheat", scene, PALETTE.superheatWhite, 1),
    );
    this.matPlasma = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-plasma", scene, PALETTE.plasmaCore, 1),
    );
    this.matAcid = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-acid", scene, PALETTE.acidChartreuse, 0.94),
    );
    this.matWood = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-wood", scene, PALETTE.bronze, 0.95),
    );
    this.matGold = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-gold", scene, PALETTE.moraleGold, 1),
    );
    this.matSigil = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-sigil", scene, PALETTE.sigilEmerald, 1),
    );

    this.matRingParry = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-ring-parry", scene, PALETTE.parryGreenCore, 0.85, false),
    );
    this.matRingLanding = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-ring-landing", scene, "#FF9447", 0.78, false),
    );
    this.matRingEmbed = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-ring-embed", scene, PALETTE.shieldCyan, 0.85, false),
    );
    this.matRingSuperheat = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-ring-superheat", scene, PALETTE.superheatWhite, 0.9, false),
    );
    this.matRingPlasma = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-ring-plasma", scene, PALETTE.plasmaBlue, 0.88, false),
    );
    this.matRingGlory = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-ring-glory", scene, PALETTE.dazeViolet, 0.88, false),
    );
    this.matRingSigil = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-ring-sigil", scene, PALETTE.sigilEmerald, 0.9, false),
    );
    this.matRingGold = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-ring-gold", scene, PALETTE.moraleGold, 0.9, false),
    );

    this.matTracerAmber = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-tracer-amber", scene, PALETTE.hellRiftCore, 0.94, false),
    );
    this.matTracerCyan = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-tracer-cyan", scene, PALETTE.plasmaCore, 0.94, false),
    );
    this.matTracerMolten = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-tracer-molten", scene, PALETTE.hellRiftGlow, 0.94, false),
    );
    this.matTracerBfc = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-tracer-bfc", scene, PALETTE.parryGreenCore, 0.96, false),
    );
    this.matPlasmaSphere = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-plasma-sphere", scene, PALETTE.plasmaBlue, 0.42, false),
    );
    this.matHeavenCore = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-heaven-core", scene, "#E6FCFF", 0.94, false),
    );
    this.matHeavenAura = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-heaven-aura", scene, "#5CD2EB", 0.42, false),
    );
    this.matHeavenHalo = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-heaven-halo", scene, "#5CD2EB", 0.72, false),
    );
    this.matWaypointGold = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-waypoint-gold", scene, PALETTE.waypointGold, 0.94, false),
    );

    const rainMat = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-rain", scene, "#9CB3C7", 0.16, false),
    );
    const emberMat = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-ember", scene, "#FF8533", 0.85, false),
    );
    const mistMat = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-mist", scene, "#36404A", 0.14, false),
    );

    this.buildParticleAndTracerPools();
    this.plasmaSphere = this.buildPlasmaSphere();
    this.groundFissure = this.buildGroundFissureRig();
    this.holySwarm = this.buildHolySwarmRig();
    this.heavenSplitter = this.buildHeavenSplitterRig();

    const charge = this.buildChargeSpeedlines();
    this.chargeSpeedlinesRoot = charge.root;

    this.buildAtmosphere(rainMat, emberMat, mistMat);

    const wp = this.buildWorldWaypoint();
    this.waypointRoot = wp.root;
    this.waypointOuter = wp.outer;
    this.waypointInner = wp.inner;
  }

  public flush(): void {
    if (this.disposed) {
      return;
    }

    for (let i = 0; i < this.particles.length; i += 1) {
      const p = this.particles[i];
      if (p) {
        p.active = false;
        p.mesh.setEnabled(false);
      }
    }
    for (let i = 0; i < this.tracers.length; i += 1) {
      const tr = this.tracers[i];
      if (tr) {
        tr.active = false;
        tr.mesh.setEnabled(false);
      }
    }
    for (let i = 0; i < this.shockwaves.length; i += 1) {
      const sw = this.shockwaves[i];
      if (sw) {
        sw.active = false;
        sw.mesh.setEnabled(false);
      }
    }

    this.plasmaSphere.active = false;
    this.plasmaSphere.mesh.setEnabled(false);

    this.groundFissure.active = false;
    this.groundFissure.root.setEnabled(false);

    this.holySwarm.active = false;
    for (let i = 0; i < this.holySwarm.streaks.length; i += 1) {
      this.holySwarm.streaks[i]?.setEnabled(false);
    }

    this.heavenSplitter.active = false;
    this.heavenSplitter.root.setEnabled(false);
    this.heavenSplitter.bolt.setEnabled(false);
    this.heavenSplitter.aura.setEnabled(false);
    for (let i = 0; i < this.heavenSplitter.arcs.length; i += 1) {
      this.heavenSplitter.arcs[i]?.setEnabled(false);
    }
    this.heavenSplitter.halo.setEnabled(false);

    this.chargeSpeedlinesRoot.setEnabled(false);
    this.embedSparkAccum = 0;
  }

  public handleEvents(events: readonly SimEvent[], snapshot: SimSnapshot): void {
    if (this.disposed) {
      return;
    }

    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      if (!ev) {
        continue;
      }
      this.dispatchEvent(ev, snapshot);
    }
  }

  public update(snapshot: SimSnapshot, dtSec: number): void {
    if (this.disposed) {
      return;
    }

    const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 0.1) : 0;
    const clock = snapshot.visualClockSec;

    this.updateParticles(safeDt);
    this.updateTracers(safeDt);
    this.updateShockwaves(safeDt);
    this.updateSpecialRigs(safeDt, clock);
    this.updateEmbeddedShieldSparks(snapshot, safeDt);
    this.updateChargeSpeedlines(snapshot, clock);
    this.updateAtmosphere(clock, snapshot.simMode === "atlan");
    this.updateWorldWaypoint(snapshot, clock);
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    for (let i = this.disposables.length - 1; i >= 0; i -= 1) {
      this.disposables[i]?.dispose();
    }
    this.disposables.length = 0;

    for (let i = 0; i < this.materials.length; i += 1) {
      this.materials[i]?.dispose();
    }
    this.materials.length = 0;

    this.particles.length = 0;
    this.tracers.length = 0;
    this.shockwaves.length = 0;
    this.chargeLines.length = 0;
    this.atmosphereStreaks.length = 0;
    this.mistCards.length = 0;
  }

  private registerMaterial(mat: StandardMaterial): StandardMaterial {
    this.materials.push(mat);
    return mat;
  }

  private trackMesh(mesh: Mesh): Mesh {
    mesh.isPickable = false;
    this.disposables.push(mesh);
    return mesh;
  }

  private trackNode(node: TransformNode): TransformNode {
    this.disposables.push(node);
    return node;
  }

  private nextRand(): number {
    this.seedCounter = (this.seedCounter + 1) % 100000;
    return deterministicHash(this.seedCounter * 1.37);
  }

  private getParticleMaterial(style: ParticleStyle): StandardMaterial {
    switch (style) {
      case "parry":
        return this.matParry;
      case "spark":
        return this.matSpark;
      case "blood":
        return this.matBlood;
      case "fire":
        return this.matFire;
      case "daze":
        return this.matDaze;
      case "superheat":
        return this.matSuperheat;
      case "plasma":
        return this.matPlasma;
      case "acid":
        return this.matAcid;
      case "wood":
        return this.matWood;
      case "gold":
        return this.matGold;
      case "sigil":
        return this.matSigil;
    }
  }

  private getShockwaveMaterial(style: ShockwaveStyle): StandardMaterial {
    switch (style) {
      case "parry":
        return this.matRingParry;
      case "landing":
        return this.matRingLanding;
      case "embed":
        return this.matRingEmbed;
      case "superheat":
        return this.matRingSuperheat;
      case "plasma":
        return this.matRingPlasma;
      case "glory":
        return this.matRingGlory;
      case "sigil":
        return this.matRingSigil;
      case "gold":
        return this.matRingGold;
    }
  }

  private getTracerMaterial(style: TracerStyle): StandardMaterial {
    switch (style) {
      case "amber":
      case "turret":
        return this.matTracerAmber;
      case "cyan":
        return this.matTracerCyan;
      case "molten":
        return this.matTracerMolten;
      case "bfc":
        return this.matTracerBfc;
    }
  }

  private buildParticleAndTracerPools(): void {
    for (let i = 0; i < MAX_VFX_PARTICLES; i += 1) {
      const mesh = this.trackMesh(
        CreateBox(`hb-vfx-p-${String(i)}`, { width: 0.12, height: 0.12, depth: 0.24 }, this.scene),
      );
      mesh.material = this.matSpark;
      mesh.setEnabled(false);
      this.particles.push({
        mesh,
        active: false,
        age: 0,
        life: 0.3,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: 12,
        baseScale: 1,
        elongate: 1,
        style: "spark",
      });
    }

    for (let i = 0; i < MAX_TRACERS; i += 1) {
      const mesh = this.trackMesh(
        CreateBox(
          `hb-vfx-tracer-${String(i)}`,
          { width: 0.05, height: 0.05, depth: 1.0 },
          this.scene,
        ),
      );
      mesh.material = this.matTracerAmber;
      mesh.setEnabled(false);
      this.tracers.push({
        mesh,
        active: false,
        age: 0,
        life: 0.09,
        style: "amber",
        baseThickness: 1,
      });
    }

    for (let i = 0; i < MAX_SHOCKWAVES; i += 1) {
      const mesh = this.trackMesh(
        CreateTorus(
          `hb-vfx-ring-${String(i)}`,
          { diameter: 1.0, thickness: 0.14, tessellation: 22 },
          this.scene,
        ),
      );
      mesh.material = this.matRingParry;
      mesh.setEnabled(false);
      this.shockwaves.push({
        mesh,
        active: false,
        age: 0,
        life: 0.35,
        startScale: 0.5,
        endScale: 4.5,
        flatOnFloor: true,
        style: "parry",
      });
    }
  }

  private buildPlasmaSphere(): PlasmaSphereRig {
    const mesh = this.trackMesh(
      CreateSphere("hb-vfx-plasma-overload", { diameter: 2.0, segments: 14 }, this.scene),
    );
    mesh.material = this.matPlasmaSphere;
    mesh.setEnabled(false);
    return { mesh, active: false, age: 0, life: 0.38, maxRadius: 5.5 };
  }

  private buildGroundFissureRig(): GroundFissureRig {
    const root = this.trackNode(new TransformNode("hb-vfx-rune-fissure-root", this.scene));
    root.setEnabled(false);
    const plates: Mesh[] = [];
    for (let i = 0; i < FISSURE_SEGMENTS; i += 1) {
      const plate = this.trackMesh(
        CreateBox(
          `hb-vfx-rune-fissure-${String(i)}`,
          { width: 0.85, height: 0.12, depth: 2.2 },
          this.scene,
        ),
      );
      plate.parent = root;
      plate.position.set(0, 0.06, 1.4 + i * 2.35);
      plate.material = i % 2 === 0 ? this.matFire : this.matSpark;
      plate.setEnabled(false);
      plates.push(plate);
    }
    return { root, plates, active: false, age: 0, life: 0.58 };
  }

  private buildHolySwarmRig(): HolySwarmRig {
    const streaks: Mesh[] = [];
    const startX: number[] = [];
    const startY: number[] = [];
    const startZ: number[] = [];
    for (let i = 0; i < HOLY_DAGGER_STREAKS; i += 1) {
      const dagger = this.trackMesh(
        CreateCylinder(
          `hb-vfx-rune-holy-${String(i)}`,
          { height: 1.05, diameterTop: 0.04, diameterBottom: 0.2, tessellation: 5 },
          this.scene,
        ),
      );
      dagger.material = i % 2 === 0 ? this.matGold : this.matParry;
      dagger.setEnabled(false);
      streaks.push(dagger);
      startX.push(0);
      startY.push(0);
      startZ.push(0);
    }
    return {
      streaks,
      startX,
      startY,
      startZ,
      targetX: 0,
      targetY: 1,
      targetZ: 0,
      active: false,
      age: 0,
      life: 0.42,
    };
  }

  private buildHeavenSplitterRig(): HeavenSplitterRig {
    const root = this.trackNode(new TransformNode("hb-vfx-rune-heaven-root", this.scene));
    root.setEnabled(false);

    // Slim bright white-cyan core bolt (0.22m max diameter) keeping target & reticle readable
    const bolt = this.trackMesh(
      CreateCylinder(
        "hb-vfx-rune-heaven-bolt",
        { height: 22, diameterTop: 0.16, diameterBottom: 0.22, tessellation: 8 },
        this.scene,
      ),
    );
    bolt.parent = root;
    bolt.position.set(0, 11.0, 0);
    bolt.material = this.matHeavenCore;
    bolt.setEnabled(false);

    // Translucent cyan outer lightning aura (0.48m diameter, alpha 0.42)
    const aura = this.trackMesh(
      CreateCylinder(
        "hb-vfx-rune-heaven-aura",
        { height: 22, diameterTop: 0.36, diameterBottom: 0.48, tessellation: 10 },
        this.scene,
      ),
    );
    aura.parent = root;
    aura.position.set(0, 11.0, 0);
    aura.material = this.matHeavenAura;
    aura.setEnabled(false);

    // Jagged offset lightning arc segments crackling around the core beam
    const arcs: Mesh[] = [];
    for (let i = 0; i < HEAVEN_ARC_SEGMENTS; i += 1) {
      const seg = this.trackMesh(
        CreateCylinder(
          `hb-vfx-rune-heaven-arc-${String(i)}`,
          { height: 3.4, diameterTop: 0.07, diameterBottom: 0.13, tessellation: 6 },
          this.scene,
        ),
      );
      const sign = i % 2 === 0 ? 1 : -1;
      seg.parent = root;
      seg.position.set(sign * 0.2, 2.0 + i * 3.1, -sign * 0.14);
      seg.rotation.set(sign * 0.1, i * 0.9, -sign * 0.14);
      seg.material = this.matHeavenCore;
      seg.setEnabled(false);
      arcs.push(seg);
    }

    // Crisp ground impact halo ring hugging the basalt floor
    const halo = this.trackMesh(
      CreateTorus(
        "hb-vfx-rune-heaven-halo",
        { diameter: 2.0, thickness: 0.1, tessellation: 24 },
        this.scene,
      ),
    );
    halo.parent = root;
    halo.position.set(0, 0.1, 0);
    halo.material = this.matHeavenHalo;
    halo.setEnabled(false);

    return { root, bolt, aura, arcs, halo, active: false, age: 0, life: 0.42 };
  }

  private buildChargeSpeedlines(): { readonly root: TransformNode } {
    const root = this.trackNode(new TransformNode("hb-vfx-charge-lines-root", this.scene));
    root.setEnabled(false);
    for (let i = 0; i < CHARGE_SPEEDLINES; i += 1) {
      const angle = (i / CHARGE_SPEEDLINES) * Math.PI * 2;
      const line = this.trackMesh(
        CreateBox(
          `hb-vfx-charge-line-${String(i)}`,
          { width: 0.04, height: 0.04, depth: 2.4 },
          this.scene,
        ),
      );
      line.parent = root;
      line.position.set(Math.cos(angle) * 1.4, Math.sin(angle) * 0.9 + 1.4, 2.2);
      line.material = i % 2 === 0 ? this.matParry : this.matPlasma;
      this.chargeLines.push(line);
    }
    return { root };
  }

  private buildAtmosphere(
    rainMat: StandardMaterial,
    emberMat: StandardMaterial,
    mistMat: StandardMaterial,
  ): void {
    const rainProto = this.trackMesh(
      CreateBox("hb-rain-proto", { width: 0.024, height: 1.5, depth: 0.024 }, this.scene),
    );
    rainProto.material = rainMat;
    rainProto.setEnabled(false);

    for (let i = 0; i < RAIN_STREAK_COUNT; i += 1) {
      const streak = rainProto.createInstance(`hb-rain-${String(i)}`);
      streak.isPickable = false;
      streak.rotation.z = 0.22;
      this.disposables.push(streak);
      this.atmosphereStreaks.push({
        mesh: streak,
        angleOffset: deterministicHash(i * 11 + 1) * Math.PI * 2,
        radius: 3.5 + deterministicHash(i * 11 + 2) * (ARENA_HALF_SIZE - 5),
        speed: 14.5 + deterministicHash(i * 11 + 3) * 6.5,
        heightOffset: deterministicHash(i * 11 + 4) * 15,
        isRain: true,
      });
    }

    const emberProto = this.trackMesh(CreateBox("hb-ember-proto", { size: 0.09 }, this.scene));
    emberProto.material = emberMat;
    emberProto.setEnabled(false);

    for (let i = 0; i < EMBER_STREAK_COUNT; i += 1) {
      const ember = emberProto.createInstance(`hb-ember-${String(i)}`);
      ember.isPickable = false;
      this.disposables.push(ember);
      this.atmosphereStreaks.push({
        mesh: ember,
        angleOffset: deterministicHash(i * 17 + 7) * Math.PI * 2,
        radius: 5 + deterministicHash(i * 17 + 8) * (ARENA_HALF_SIZE - 4),
        speed: 1.15 + deterministicHash(i * 17 + 9) * 1.45,
        heightOffset: deterministicHash(i * 17 + 10) * 10,
        isRain: false,
      });
    }

    const mistProto = this.trackMesh(
      CreatePlane("hb-mist-proto", { width: 9.5, height: 3.6 }, this.scene),
    );
    mistProto.material = mistMat;
    mistProto.setEnabled(false);

    for (let i = 0; i < MIST_CARD_COUNT; i += 1) {
      const card = mistProto.createInstance(`hb-mist-${String(i)}`);
      card.isPickable = false;
      this.disposables.push(card);
      this.mistCards.push({
        mesh: card,
        baseAngle: (i / MIST_CARD_COUNT) * Math.PI * 2,
        radius: ARENA_HALF_SIZE - 3.2,
        baseY: 1.8 + deterministicHash(i * 23 + 3) * 1.6,
        speed: 0.03 + deterministicHash(i * 23 + 4) * 0.03,
      });
    }
  }

  private buildWorldWaypoint(): {
    readonly root: TransformNode;
    readonly outer: Mesh;
    readonly inner: Mesh;
  } {
    const root = this.trackNode(new TransformNode("hb-vfx-waypoint-root", this.scene));
    root.setEnabled(false);

    // Golden Double-Diamond World Waypoint (#E8A338)
    const outer = this.trackMesh(
      CreateTorus(
        "hb-vfx-waypoint-outer",
        { diameter: 0.92, thickness: 0.075, tessellation: 4 },
        this.scene,
      ),
    );
    outer.parent = root;
    outer.rotation.x = Math.PI * 0.5;
    outer.material = this.matWaypointGold;

    const inner = this.trackMesh(
      CreateTorus(
        "hb-vfx-waypoint-inner",
        { diameter: 0.52, thickness: 0.07, tessellation: 4 },
        this.scene,
      ),
    );
    inner.parent = root;
    inner.rotation.x = Math.PI * 0.5;
    inner.material = this.matSpark;

    return { root, outer, inner };
  }

  private dispatchEvent(ev: SimEvent, snapshot: SimSnapshot): void {
    switch (ev.kind) {
      case "weapon-fire": {
        const cfg = getTracerStyleForWeapon(ev.weaponId);
        for (let t = 0; t < cfg.count; t += 1) {
          const jitter = t === 0 ? 0 : (this.nextRand() - 0.5) * 0.28;
          this.tmpPosScratch.x = ev.target.x + jitter;
          this.tmpPosScratch.y = ev.target.y + (t === 0 ? 0 : (this.nextRand() - 0.5) * 0.22);
          this.tmpPosScratch.z = ev.target.z + jitter;
          this.spawnTracer(ev.origin, this.tmpPosScratch, cfg.style, cfg.thickness);
        }
        if (ev.hit) {
          this.spawnParticleBurst(
            ev.target,
            ev.headshot ? 8 : 5,
            ev.weaponId === "bfc"
              ? "parry"
              : ev.weaponId === "accelerator" || ev.weaponId === "cycler"
                ? "plasma"
                : "spark",
            6.8,
            0.24,
            1.6,
          );
        }
        break;
      }
      case "shield-parry": {
        this.spawnShockwave(ev.position, "parry", 0.5, ev.heavy ? 5.6 : 4.2, 0.34, false);
        this.spawnParticleBurst(ev.position, ev.heavy ? 18 : 14, "parry", 9.5, 0.38, 2.2);
        this.spawnParticleBurst(ev.position, 6, "spark", 7.8, 0.28, 1.8);
        break;
      }
      case "shield-block": {
        const p = snapshot.player;
        const fx = p.x + Math.sin(p.yaw) * 1.1;
        const fz = p.z + Math.cos(p.yaw) * 1.1;
        this.tmpPosScratch.x = fx;
        this.tmpPosScratch.y = p.y + 1.45;
        this.tmpPosScratch.z = fz;
        this.spawnParticleBurst(
          this.tmpPosScratch,
          ev.guardBroken ? 12 : 6,
          ev.guardBroken ? "fire" : "spark",
          6.5,
          0.26,
          1.4,
        );
        break;
      }
      case "shield-embed": {
        this.spawnShockwave(ev.position, "embed", 0.45, 2.9, 0.28, false);
        this.spawnParticleBurst(ev.position, 10, "spark", 7.2, 0.3, 1.8);
        break;
      }
      case "shield-charge-start": {
        this.spawnShockwave(ev.origin, "embed", 0.6, 3.2, 0.26, false);
        this.spawnParticleBurst(ev.origin, 8, "parry", 6.0, 0.25, 1.8);
        break;
      }
      case "shield-charge-impact": {
        this.spawnShockwave(ev.position, "landing", 0.7, 5.2, 0.34, true);
        this.spawnParticleBurst(ev.position, 14, "spark", 8.8, 0.34, 2.0);
        if (ev.brokeBarricade) {
          this.spawnParticleBurst(ev.position, 12, "wood", 7.8, 0.44, 1.4);
        }
        break;
      }
      case "barricade-shatter": {
        this.spawnShockwave(ev.position, "landing", 0.6, 4.4, 0.34, true);
        this.spawnParticleBurst(ev.position, 16, "wood", 8.4, 0.48, 1.5);
        this.spawnParticleBurst(ev.position, 8, "spark", 6.5, 0.3, 1.4);
        break;
      }
      case "melee-swing": {
        if (ev.hit) {
          const heavy = ev.comboStep >= 3 || ev.meleeId === "dreadmace";
          this.spawnParticleBurst(
            ev.position,
            heavy ? 12 : 7,
            ev.meleeId === "dreadmace" ? "fire" : "spark",
            heavy ? 8.2 : 6.0,
            0.28,
            1.6,
          );
          if (heavy) {
            this.spawnShockwave(ev.position, "landing", 0.5, 3.8, 0.28, false);
          }
        }
        break;
      }
      case "glory-strike": {
        this.spawnShockwave(ev.position, "glory", 0.5, 4.8, 0.36, false);
        this.spawnParticleBurst(ev.position, 14, "daze", 8.5, 0.36, 2.0);
        this.spawnParticleBurst(ev.position, 14, "blood", 7.8, 0.42, 1.5);
        break;
      }
      case "armor-superheated": {
        this.spawnParticleBurst(ev.position, 10, "superheat", 5.8, 0.32, 1.5);
        break;
      }
      case "armor-shatter": {
        // Superheated Metal Shatter: radial white-hot / molten shrapnel explosion!
        this.spawnShockwave(ev.position, "superheat", 0.6, 6.2, 0.38, true);
        this.spawnParticleBurst(ev.position, 18, "superheat", 11.2, 0.44, 2.4);
        this.spawnParticleBurst(ev.position, 12, "fire", 8.6, 0.38, 1.8);
        break;
      }
      case "plasma-overload": {
        // Plasma Energy Shield Overload: expanding electric-blue chain-lightning sphere!
        this.triggerPlasmaOverloadSphere(ev.position);
        this.spawnShockwave(ev.position, "plasma", 0.7, 6.4, 0.38, true);
        this.spawnParticleBurst(ev.position, 18, "plasma", 10.4, 0.4, 2.2);
        break;
      }
      case "pincushion-detonate": {
        this.spawnShockwave(ev.position, "landing", 0.5, 4.6, 0.32, false);
        this.spawnParticleBurst(
          ev.position,
          Math.min(18, 8 + ev.spikes * 2),
          "spark",
          9.6,
          0.36,
          2.1,
        );
        this.spawnParticleBurst(ev.position, 8, "blood", 7.2, 0.38, 1.4);
        break;
      }
      case "shield-rune-proc": {
        this.triggerShieldRuneVfx(ev.runeId, ev.origin, ev.target);
        break;
      }
      case "morale-shield-broken": {
        this.spawnShockwave(ev.position, "gold", 0.8, 6.8, 0.44, false);
        this.spawnParticleBurst(ev.position, 18, "gold", 10.0, 0.44, 2.0);
        break;
      }
      case "boss-phase-shift": {
        this.spawnShockwave(ev.position, "gold", 1.0, 7.6, 0.46, true);
        this.spawnParticleBurst(ev.position, 14, "acid", 9.2, 0.42, 1.8);
        break;
      }
      case "acid-pool-spawn": {
        this.spawnParticleBurst(ev.position, 10, "acid", 5.8, 0.36, 1.4);
        break;
      }
      case "life-sigil-revive": {
        this.spawnShockwave(ev.position, "sigil", 0.7, 7.2, 0.46, true);
        this.spawnParticleBurst(ev.position, 20, "sigil", 10.4, 0.46, 2.2);
        break;
      }
      case "player-land": {
        if (ev.heavy) {
          this.spawnShockwave(ev.position, "landing", 0.7, 5.4, 0.38, true);
          this.spawnParticleBurst(ev.position, 12, "fire", 7.2, 0.34, 1.6);
        }
        break;
      }
      case "enemy-hit": {
        // Dark arterial crimson blood/gore spray (#7D1111)
        this.spawnParticleBurst(
          ev.position,
          ev.killed ? 14 : 6,
          "blood",
          ev.killed ? 7.8 : 5.4,
          0.36,
          1.4,
        );
        if (ev.burningKill) {
          this.spawnParticleBurst(ev.position, 10, "fire", 6.8, 0.4, 1.6);
        }
        break;
      }
      case "atlan-punch": {
        if (ev.hit) {
          this.spawnShockwave(ev.position, "landing", 1.2, 8.5, 0.38, false);
          this.spawnParticleBurst(ev.position, 16, "spark", 12.0, 0.42, 2.2);
        }
        break;
      }
      case "atlan-perfect-dodge": {
        this.spawnShockwave(ev.position, "plasma", 1.0, 6.5, 0.34, true);
        this.spawnParticleBurst(ev.position, 12, "plasma", 9.0, 0.36, 2.0);
        break;
      }
      case "atlan-stomp": {
        this.spawnShockwave(ev.position, "sigil", 1.2, 10.0, 0.45, true);
        this.spawnParticleBurst(ev.position, 16, "fire", 10.5, 0.44, 1.8);
        break;
      }
      case "atlan-finisher": {
        this.spawnShockwave(ev.position, "gold", 1.5, 13.5, 0.52, false);
        this.spawnParticleBurst(ev.position, 24, "superheat", 14.0, 0.52, 2.6);
        break;
      }
      default:
        break;
    }
  }

  private triggerPlasmaOverloadSphere(pos: Vec3): void {
    this.plasmaSphere.active = true;
    this.plasmaSphere.age = 0;
    this.plasmaSphere.life = 0.38;
    this.plasmaSphere.maxRadius = 5.5;
    this.plasmaSphere.mesh.position.set(pos.x, Math.max(0.8, pos.y), pos.z);
    this.plasmaSphere.mesh.scaling.set(0.4, 0.4, 0.4);
    this.plasmaSphere.mesh.setEnabled(true);
  }

  private triggerShieldRuneVfx(runeId: ShieldRuneId, origin: Vec3, target: Vec3): void {
    if (runeId === "ground-fissure") {
      // Advancing molten ground crack beam from origin toward target
      this.groundFissure.active = true;
      this.groundFissure.age = 0;
      this.groundFissure.life = 0.58;
      this.groundFissure.root.position.set(origin.x, 0.04, origin.z);
      const yaw = Math.atan2(target.x - origin.x, target.z - origin.z);
      this.groundFissure.root.rotation.y = yaw;
      this.groundFissure.root.setEnabled(true);
      for (let i = 0; i < this.groundFissure.plates.length; i += 1) {
        this.groundFissure.plates[i]?.setEnabled(false);
      }
      this.spawnShockwave(target, "landing", 0.6, 5.2, 0.4, true);
      this.spawnParticleBurst(target, 14, "fire", 8.5, 0.4, 1.8);
      return;
    }

    if (runeId === "holy-swarm") {
      // Emerald-gold homing dagger streaks arcing from origin to target
      this.holySwarm.active = true;
      this.holySwarm.age = 0;
      this.holySwarm.life = 0.42;
      this.holySwarm.targetX = target.x;
      this.holySwarm.targetY = Math.max(1.0, target.y);
      this.holySwarm.targetZ = target.z;
      for (let i = 0; i < this.holySwarm.streaks.length; i += 1) {
        const spreadAngle = (i - 1.5) * 0.55;
        this.holySwarm.startX[i] = origin.x + Math.cos(spreadAngle) * 0.9;
        this.holySwarm.startY[i] = origin.y + 0.35 + (i % 2) * 0.4;
        this.holySwarm.startZ[i] = origin.z + Math.sin(spreadAngle) * 0.9;
        const streak = this.holySwarm.streaks[i];
        if (streak) {
          streak.position.set(
            this.holySwarm.startX[i] ?? origin.x,
            this.holySwarm.startY[i] ?? origin.y,
            this.holySwarm.startZ[i] ?? origin.z,
          );
          streak.setEnabled(true);
        }
      }
      this.spawnParticleBurst(origin, 8, "gold", 6.4, 0.3, 1.8);
      return;
    }

    if (runeId === "auto-turret") {
      // Shoulder-side rapid tracer bursts + muzzle sparks
      for (let b = 0; b < 3; b += 1) {
        this.tmpPosScratch.x = target.x + (b - 1) * 0.25;
        this.tmpPosScratch.y = Math.max(0.8, target.y) + (b === 1 ? 0.12 : -0.08);
        this.tmpPosScratch.z = target.z + (b - 1) * 0.2;
        this.spawnTracer(origin, this.tmpPosScratch, "turret", 1.05);
      }
      this.spawnParticleBurst(origin, 6, "spark", 5.5, 0.22, 1.5);
      this.spawnParticleBurst(target, 8, "spark", 7.0, 0.26, 1.8);
      return;
    }

    // heaven-splitter: crisp slim sky-to-ground cyan bolt + jagged arcs + ground shock ring
    this.heavenSplitter.active = true;
    this.heavenSplitter.age = 0;
    this.heavenSplitter.life = 0.42;
    this.heavenSplitter.root.position.set(target.x, 0, target.z);
    this.heavenSplitter.root.rotation.y = this.nextRand() * Math.PI * 2;
    this.heavenSplitter.root.setEnabled(true);
    this.heavenSplitter.bolt.scaling.set(1, 1, 1);
    this.heavenSplitter.bolt.setEnabled(true);
    this.heavenSplitter.aura.scaling.set(1, 1, 1);
    this.heavenSplitter.aura.setEnabled(true);
    for (let i = 0; i < this.heavenSplitter.arcs.length; i += 1) {
      const arc = this.heavenSplitter.arcs[i];
      if (arc) {
        arc.scaling.set(1, 1, 1);
        arc.setEnabled(true);
      }
    }
    this.heavenSplitter.halo.scaling.set(0.45, 0.4, 0.45);
    this.heavenSplitter.halo.setEnabled(true);
    this.tmpPosScratch.x = target.x;
    this.tmpPosScratch.y = 0.04;
    this.tmpPosScratch.z = target.z;
    this.spawnShockwave(this.tmpPosScratch, "gold", 0.5, 4.0, 0.38, true);
    this.spawnParticleBurst(target, 14, "plasma", 9.4, 0.38, 2.2);
  }

  private spawnParticleBurst(
    pos: Vec3,
    count: number,
    style: ParticleStyle,
    speed: number,
    life: number,
    elongate: number,
  ): void {
    const mat = this.getParticleMaterial(style);
    for (let i = 0; i < count; i += 1) {
      const slot = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % this.particles.length;
      if (!slot) {
        continue;
      }

      const theta = this.nextRand() * Math.PI * 2;
      const up = 0.25 + this.nextRand() * 0.95;
      const spd = speed * (0.45 + this.nextRand() * 0.7);

      slot.active = true;
      slot.age = 0;
      slot.life = life * (0.72 + this.nextRand() * 0.56);
      slot.vx = Math.cos(theta) * spd;
      slot.vy = up * spd;
      slot.vz = Math.sin(theta) * spd;
      slot.gravity = style === "blood" || style === "wood" ? 16 : 11;
      slot.baseScale = style === "superheat" ? 1.25 : 0.75 + this.nextRand() * 0.65;
      slot.elongate = elongate;

      if (slot.style !== style) {
        slot.style = style;
        slot.mesh.material = mat;
      }
      slot.mesh.position.set(pos.x, pos.y, pos.z);
      slot.mesh.scaling.set(slot.baseScale, slot.baseScale, slot.baseScale * elongate);
      slot.mesh.rotation.set(
        -Math.atan2(slot.vy, Math.hypot(slot.vx, slot.vz) + 0.01),
        Math.atan2(slot.vx, slot.vz),
        0,
      );
      slot.mesh.setEnabled(true);
    }
  }

  private spawnTracer(origin: Vec3, target: Vec3, style: TracerStyle, thickness: number): void {
    const slot = this.tracers[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % this.tracers.length;
    if (!slot) {
      return;
    }

    this.tmpVecA.set(origin.x, origin.y, origin.z);
    this.tmpVecB.set(target.x, target.y, target.z);
    this.tmpVecB.subtractToRef(this.tmpVecA, this.tmpVecC);
    const len = this.tmpVecC.length();
    if (len < 0.1) {
      return;
    }

    slot.active = true;
    slot.age = 0;
    slot.life = style === "bfc" ? 0.16 : 0.085;
    slot.baseThickness = thickness;
    if (slot.style !== style) {
      slot.style = style;
      slot.mesh.material = this.getTracerMaterial(style);
    }

    slot.mesh.position.set(
      (origin.x + target.x) * 0.5,
      (origin.y + target.y) * 0.5,
      (origin.z + target.z) * 0.5,
    );
    slot.mesh.scaling.set(thickness, thickness, len);
    slot.mesh.lookAt(this.tmpVecB);
    slot.mesh.setEnabled(true);
  }

  private spawnShockwave(
    pos: Vec3,
    style: ShockwaveStyle,
    startScale: number,
    endScale: number,
    life: number,
    flatOnFloor: boolean,
  ): void {
    const slot = this.shockwaves[this.shockwaveCursor];
    this.shockwaveCursor = (this.shockwaveCursor + 1) % this.shockwaves.length;
    if (!slot) {
      return;
    }

    slot.active = true;
    slot.age = 0;
    slot.life = life;
    slot.startScale = startScale;
    slot.endScale = endScale;
    slot.flatOnFloor = flatOnFloor;
    if (slot.style !== style) {
      slot.style = style;
      slot.mesh.material = this.getShockwaveMaterial(style);
    }

    slot.mesh.position.set(pos.x, flatOnFloor ? Math.max(0.08, pos.y + 0.08) : pos.y, pos.z);
    slot.mesh.rotation.set(flatOnFloor ? 0 : Math.PI * 0.5, 0, 0);
    slot.mesh.scaling.set(startScale, flatOnFloor ? 0.65 : startScale, startScale);
    slot.mesh.setEnabled(true);
  }

  private updateParticles(dtSec: number): void {
    for (let i = 0; i < this.particles.length; i += 1) {
      const p = this.particles[i];
      if (!p || !p.active) {
        continue;
      }
      p.age += dtSec;
      if (p.age >= p.life) {
        p.active = false;
        p.mesh.setEnabled(false);
        continue;
      }
      p.vy -= p.gravity * dtSec;
      p.mesh.position.x += p.vx * dtSec;
      p.mesh.position.y = Math.max(0.05, p.mesh.position.y + p.vy * dtSec);
      p.mesh.position.z += p.vz * dtSec;
      const remain = 1 - p.age / p.life;
      const s = p.baseScale * remain;
      p.mesh.scaling.set(s, s, s * p.elongate);
    }
  }

  private updateTracers(dtSec: number): void {
    for (let i = 0; i < this.tracers.length; i += 1) {
      const tr = this.tracers[i];
      if (!tr || !tr.active) {
        continue;
      }
      tr.age += dtSec;
      if (tr.age >= tr.life) {
        tr.active = false;
        tr.mesh.setEnabled(false);
        continue;
      }
      const fade = 1 - tr.age / tr.life;
      const w = Math.max(0.15, tr.baseThickness * fade);
      tr.mesh.scaling.x = w;
      tr.mesh.scaling.y = w;
    }
  }

  private updateShockwaves(dtSec: number): void {
    for (let i = 0; i < this.shockwaves.length; i += 1) {
      const sw = this.shockwaves[i];
      if (!sw || !sw.active) {
        continue;
      }
      sw.age += dtSec;
      if (sw.age >= sw.life) {
        sw.active = false;
        sw.mesh.setEnabled(false);
        continue;
      }
      const t = sw.age / sw.life;
      const s = lerp(sw.startScale, sw.endScale, 1 - (1 - t) * (1 - t));
      const yScale = sw.flatOnFloor ? Math.max(0.16, (1 - t) * 0.65) : s * (1 - t * 0.6);
      sw.mesh.scaling.set(s, yScale, s);
    }
  }

  private updateSpecialRigs(dtSec: number, clock: number): void {
    // 1. Plasma Overload expanding electric-blue sphere
    if (this.plasmaSphere.active) {
      this.plasmaSphere.age += dtSec;
      if (this.plasmaSphere.age >= this.plasmaSphere.life) {
        this.plasmaSphere.active = false;
        this.plasmaSphere.mesh.setEnabled(false);
      } else {
        const t = this.plasmaSphere.age / this.plasmaSphere.life;
        const r = lerp(0.5, this.plasmaSphere.maxRadius, 1 - (1 - t) * (1 - t));
        this.plasmaSphere.mesh.scaling.set(r, r, r);
        this.plasmaSphere.mesh.rotation.y = clock * 14;
      }
    }

    // 2. Ground Fissure advancing molten crack plates
    if (this.groundFissure.active) {
      this.groundFissure.age += dtSec;
      if (this.groundFissure.age >= this.groundFissure.life) {
        this.groundFissure.active = false;
        this.groundFissure.root.setEnabled(false);
      } else {
        const t = this.groundFissure.age / this.groundFissure.life;
        for (let i = 0; i < this.groundFissure.plates.length; i += 1) {
          const plate = this.groundFissure.plates[i];
          if (!plate) {
            continue;
          }
          const revealAt = i * 0.12;
          const visible = t >= revealAt;
          if (plate.isEnabled() !== visible) {
            plate.setEnabled(visible);
          }
          if (visible) {
            const fade = clamp(1 - (t - revealAt) / (1 - revealAt + 0.01), 0.1, 1);
            plate.scaling.set(1 + (1 - fade) * 0.4, fade, 1);
          }
        }
      }
    }

    // 3. Holy Swarm arcing emerald-gold homing daggers
    if (this.holySwarm.active) {
      this.holySwarm.age += dtSec;
      if (this.holySwarm.age >= this.holySwarm.life) {
        this.holySwarm.active = false;
        for (let i = 0; i < this.holySwarm.streaks.length; i += 1) {
          this.holySwarm.streaks[i]?.setEnabled(false);
        }
      } else {
        const t = this.holySwarm.age / this.holySwarm.life;
        for (let i = 0; i < this.holySwarm.streaks.length; i += 1) {
          const streak = this.holySwarm.streaks[i];
          if (!streak) {
            continue;
          }
          const sx = this.holySwarm.startX[i] ?? 0;
          const sy = this.holySwarm.startY[i] ?? 1;
          const sz = this.holySwarm.startZ[i] ?? 0;
          const arcLift = Math.sin(t * Math.PI) * (1.2 + (i % 2) * 0.6);
          const x = lerp(sx, this.holySwarm.targetX, t);
          const y = lerp(sy, this.holySwarm.targetY, t) + arcLift;
          const z = lerp(sz, this.holySwarm.targetZ, t);
          streak.position.set(x, y, z);
          streak.rotation.set(Math.PI * 0.5, clock * 8 + i, t * 4);
        }
      }
    }

    // 4. Heaven Splitter slim sky-to-ground cyan bolt + crackling arcs + ground shock ring
    if (this.heavenSplitter.active) {
      this.heavenSplitter.age += dtSec;
      if (this.heavenSplitter.age >= this.heavenSplitter.life) {
        this.heavenSplitter.active = false;
        this.heavenSplitter.root.setEnabled(false);
        this.heavenSplitter.bolt.setEnabled(false);
        this.heavenSplitter.aura.setEnabled(false);
        for (let i = 0; i < this.heavenSplitter.arcs.length; i += 1) {
          this.heavenSplitter.arcs[i]?.setEnabled(false);
        }
        this.heavenSplitter.halo.setEnabled(false);
      } else {
        const t = this.heavenSplitter.age / this.heavenSplitter.life;
        const coreW = Math.max(0.14, (1 - t) * (1 - t * 0.35));
        const auraW = Math.max(0.18, (1 - t) * 1.0);
        this.heavenSplitter.bolt.scaling.set(coreW, 1, coreW);
        this.heavenSplitter.aura.scaling.set(auraW, 1, auraW);
        this.heavenSplitter.root.rotation.y = clock * 26;
        for (let i = 0; i < this.heavenSplitter.arcs.length; i += 1) {
          const arc = this.heavenSplitter.arcs[i];
          if (arc) {
            arc.scaling.set(coreW, 1, coreW);
            arc.rotation.y = clock * 32 + i * 1.6;
          }
        }
        const haloS = lerp(0.45, 2.75, 1 - (1 - t) * (1 - t));
        this.heavenSplitter.halo.scaling.set(haloS, Math.max(0.16, (1 - t) * 0.45), haloS);
      }
    }
  }

  private updateEmbeddedShieldSparks(snapshot: SimSnapshot, dtSec: number): void {
    const thrown = snapshot.thrownShield;
    if (!thrown.active || thrown.embeddedEnemyId === null) {
      this.embedSparkAccum = 0;
      return;
    }

    this.embedSparkAccum += dtSec;
    if (this.embedSparkAccum < 0.055) {
      return;
    }
    this.embedSparkAccum = 0;

    let host: EnemyState | null = null;
    for (let i = 0; i < snapshot.enemies.length; i += 1) {
      const candidate = snapshot.enemies[i];
      if (
        candidate &&
        candidate.id === thrown.embeddedEnemyId &&
        candidate.aiState !== "dead" &&
        candidate.hp > 0
      ) {
        host = candidate;
        break;
      }
    }

    if (host !== null) {
      const fwd = host.radius + 0.14;
      this.tmpPosScratch.x = host.x + Math.sin(host.yaw) * fwd;
      this.tmpPosScratch.y = host.y + host.height * 0.56;
      this.tmpPosScratch.z = host.z + Math.cos(host.yaw) * fwd;
    } else {
      this.tmpPosScratch.x = thrown.x;
      this.tmpPosScratch.y = thrown.y;
      this.tmpPosScratch.z = thrown.z;
    }

    this.spawnParticleBurst(this.tmpPosScratch, 3, "spark", 5.8, 0.24, 1.8);
  }

  private updateChargeSpeedlines(snapshot: SimSnapshot, clock: number): void {
    const active = snapshot.mode === "playing" && snapshot.player.shieldCharge.active;
    if (this.chargeSpeedlinesRoot.isEnabled() !== active) {
      this.chargeSpeedlinesRoot.setEnabled(active);
    }
    if (!active) {
      return;
    }
    const p = snapshot.player;
    this.chargeSpeedlinesRoot.position.set(p.x, p.y, p.z);
    this.chargeSpeedlinesRoot.rotation.y = p.yaw;
    for (let i = 0; i < this.chargeLines.length; i += 1) {
      const line = this.chargeLines[i];
      if (!line) {
        continue;
      }
      const zCycle = 1.4 + ((clock * 16 + i * 0.45) % 2.6);
      line.position.z = zCycle;
    }
  }

  private updateAtmosphere(clock: number, isAtlan: boolean): void {
    const heightSpan = isAtlan ? 24 : 15;
    for (let i = 0; i < this.atmosphereStreaks.length; i += 1) {
      const s = this.atmosphereStreaks[i];
      if (!s) {
        continue;
      }
      if (s.isRain) {
        const y = heightSpan - ((clock * s.speed + s.heightOffset) % heightSpan);
        const angle = s.angleOffset + clock * 0.05;
        s.mesh.position.set(Math.cos(angle) * s.radius, y, Math.sin(angle) * s.radius);
      } else {
        const y = 0.4 + ((clock * s.speed + s.heightOffset) % 10.5);
        const angle = s.angleOffset + clock * 0.18 + Math.sin(clock * 0.9 + i) * 0.08;
        s.mesh.position.set(Math.cos(angle) * s.radius, y, Math.sin(angle) * s.radius);
        s.mesh.rotation.y = clock * 2.2 + i;
      }
    }

    for (let i = 0; i < this.mistCards.length; i += 1) {
      const card = this.mistCards[i];
      if (!card) {
        continue;
      }
      const a = card.baseAngle + clock * card.speed;
      const x = Math.cos(a) * card.radius;
      const z = Math.sin(a) * card.radius;
      card.mesh.position.set(x, card.baseY + Math.sin(clock * 0.6 + i) * 0.25, z);
      card.mesh.rotation.y = Math.atan2(-x, -z);
    }
  }

  private updateWorldWaypoint(snapshot: SimSnapshot, clock: number): void {
    const wp = snapshot.activeWaypoint;
    const show = wp !== null && snapshot.mode === "playing";
    if (this.waypointRoot.isEnabled() !== show) {
      this.waypointRoot.setEnabled(show);
    }
    if (!wp || !show) {
      return;
    }

    const hoverY = wp.y + 0.55 + Math.sin(clock * 3.4) * 0.16;
    this.waypointRoot.position.set(wp.x, hoverY, wp.z);

    // Fade/shrink slightly when near reticle center so aiming is never obstructed
    const p = snapshot.player;
    const dx = wp.x - p.x;
    const dy = hoverY - (p.y + (snapshot.simMode === "atlan" ? 4.8 : 1.75));
    const dz = wp.z - p.z;
    const dist = Math.hypot(dx, dy, dz) || 1;
    const cosPitch = Math.cos(p.pitch);
    const lookX = Math.sin(p.yaw) * cosPitch;
    const lookY = -Math.sin(p.pitch);
    const lookZ = Math.cos(p.yaw) * cosPitch;
    const dot = (dx * lookX + dy * lookY + dz * lookZ) / dist;
    const reticleShrink = dot > 0.96 ? 0.58 : 1.0;

    const scale = (wp.kind === "titan" ? 1.85 : wp.kind === "boss" ? 1.35 : 1.0) * reticleShrink;
    this.waypointRoot.scaling.set(scale, scale, scale);
    this.waypointOuter.rotation.y = clock * 1.9;
    this.waypointInner.rotation.y = -clock * 2.8;
  }
}
