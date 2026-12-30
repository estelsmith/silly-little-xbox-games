import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

interface GltfNode {
  readonly name?: string;
  readonly mesh?: number;
  readonly children?: readonly number[];
  readonly translation?: readonly number[];
  readonly scale?: readonly number[];
}

interface GltfJson {
  readonly nodes: readonly GltfNode[];
  readonly meshes: readonly {
    readonly primitives: readonly {
      readonly attributes: Readonly<Record<string, number>>;
      readonly indices: number;
    }[];
  }[];
  readonly accessors: readonly {
    readonly count: number;
    readonly min?: readonly number[];
    readonly max?: readonly number[];
  }[];
  readonly materials: readonly {
    readonly name?: string;
    readonly emissiveFactor?: readonly number[];
    readonly pbrMetallicRoughness?: { readonly baseColorFactor?: readonly number[] };
  }[];
}

/** Reads the node tree of a built GLB. The checked nodes carry no rest rotation. */
class BuiltModel {
  private readonly gltf: GltfJson;
  private readonly parents = new Map<number, number>();

  constructor(id: string) {
    const glb = readFileSync(new URL(`./assets/${id}.glb`, import.meta.url));
    this.gltf = JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12))) as GltfJson;
    this.gltf.nodes.forEach((node, index) => {
      for (const child of node.children ?? []) this.parents.set(child, index);
    });
  }

  private indexOf(name: string): number {
    const index = this.gltf.nodes.findIndex((node) => node.name === name);
    expect(index, `missing node ${name}`).toBeGreaterThanOrEqual(0);
    return index;
  }

  /** Node names from the given node up to the root. */
  chain(name: string): string[] {
    const names: string[] = [];
    let index: number | undefined = this.indexOf(name);
    while (index !== undefined) {
      names.push(this.gltf.nodes[index]?.name ?? "");
      index = this.parents.get(index);
    }
    return names;
  }

  /** Rest position of a point given in the node's own space. */
  position(name: string, local: readonly number[] = [0, 0, 0]): [number, number, number] {
    const p: [number, number, number] = [local[0] ?? 0, local[1] ?? 0, local[2] ?? 0];
    let index: number | undefined = this.indexOf(name);
    while (index !== undefined) {
      const node: GltfNode | undefined = this.gltf.nodes[index];
      for (const axis of [0, 1, 2] as const) {
        p[axis] = p[axis] * (node?.scale?.[axis] ?? 1) + (node?.translation?.[axis] ?? 0);
      }
      index = this.parents.get(index);
    }
    return p;
  }

  private accessorOf(name: string): GltfJson["accessors"][number][] {
    const mesh = this.gltf.nodes[this.indexOf(name)]?.mesh;
    const primitives = mesh === undefined ? [] : (this.gltf.meshes[mesh]?.primitives ?? []);
    return primitives.flatMap((p) => this.gltf.accessors[p.attributes["POSITION"] ?? -1] ?? []);
  }

  top(name: string): number {
    return Math.max(...this.accessorOf(name).map((a) => this.position(name, a.max)[1]));
  }

  bottom(name: string): number {
    return Math.min(...this.accessorOf(name).map((a) => this.position(name, a.min)[1]));
  }

  triangles(): number {
    const primitives = this.gltf.meshes.flatMap((mesh) => mesh.primitives);
    return primitives.reduce((sum, p) => sum + (this.gltf.accessors[p.indices]?.count ?? 0) / 3, 0);
  }

  material(name: string): GltfJson["materials"][number] | undefined {
    return this.gltf.materials.find((material) => material.name === name);
  }
}

describe("sludge squad hardware models", () => {
  it.each(["vehicle-thunder", "vehicle-ambulance"])("%s has a separate roof gun", (id) => {
    const model = new BuiltModel(id);
    expect(model.chain("Muzzle").slice(0, 3)).toEqual(["Muzzle", "TurretPitch", "TurretYaw"]);
    const pitch = model.position("TurretPitch");
    const muzzle = model.position("Muzzle");
    // No gun left in the body: the hull ends below the trunnion, and the muzzle is well ahead of it
    expect(model.top("geometry_0")).toBeLessThan(pitch[1]);
    expect(muzzle[2] - pitch[2]).toBeGreaterThan(0.5);
    expect(muzzle[0]).toBeCloseTo(0, 3);
  });

  it.each(["squad-rifle", "squad-shotgun", "squad-smg"])(
    "%s stays light and has a muzzle",
    (id) => {
      const model = new BuiltModel(id);
      expect(model.triangles()).toBeLessThanOrEqual(1200);
      expect(model.position("Muzzle")[2]).toBeGreaterThan(0.4);
    },
  );

  it("hinges the Thumper barrel below its bore, with the shell inside it", () => {
    const model = new BuiltModel("vm-thumper");
    expect(model.chain("ThumperShell")).toEqual([
      "ThumperShell",
      "ThumperBarrel",
      "ThumperReceiver",
    ]);
    expect(model.chain("Muzzle")[1]).toBe("ThumperBarrel");
    const shell = model.position("ThumperShell");
    expect(model.position("Muzzle")[1]).toBeCloseTo(shell[1], 4);
    expect(model.position("ThumperBarrel")[1]).toBeLessThan(shell[1]);
    // The receiver must stay below the sight line at y = 0.152
    expect(model.top("ThumperReceiver")).toBeLessThan(0.13);
  });

  it("splits the SMG magazine and keeps the body out of the optic window", () => {
    const model = new BuiltModel("vm-smg");
    expect(model.chain("SmgMagazine")).toEqual(["SmgMagazine", "SmgBody"]);
    expect(model.bottom("SmgBody")).toBeGreaterThan(model.bottom("SmgMagazine"));
    expect(model.top("SmgBody")).toBeLessThan(0.062);
    expect(model.top("SmgOpticHood")).toBeGreaterThan(0.094);
  });

  it("splits the sniper magazine and bolt and gives the scope dark, unlit lenses", () => {
    const model = new BuiltModel("vm-sniper");
    expect(model.chain("Mk110Bolt")).toEqual(["Mk110Bolt", "Mk110SniperBody"]);
    expect(model.chain("Mk110Magazine")).toEqual(["Mk110Magazine", "Mk110SniperBody"]);
    expect(model.bottom("Mk110SniperBody")).toBeGreaterThan(model.bottom("Mk110Magazine"));
    const glass = model.material("Mk110ScopeGlass");
    expect(glass?.emissiveFactor ?? [0, 0, 0]).toEqual([0, 0, 0]);
    expect(
      Math.max(...(glass?.pbrMetallicRoughness?.baseColorFactor ?? []).slice(0, 3)),
    ).toBeLessThan(0.05);
  });

  it("puts the revolver cylinder on a crane axis beside and below its centre", () => {
    const model = new BuiltModel("vm-sidearm");
    expect(model.chain("CasullCylinder")).toEqual(["CasullCylinder", "CasullRevolverBody"]);
    const crane = model.position("CasullCylinder");
    expect(crane[0]).toBeGreaterThan(0.01);
    expect(crane[1]).toBeLessThan(
      (model.top("CasullCylinder") + model.bottom("CasullCylinder")) / 2,
    );
  });

  it("places the steering wheel in front of and below the driver's eye", () => {
    const wheel = new BuiltModel("vehicle-cab-interior").position("SteeringWheel");
    expect(wheel[0]).toBeCloseTo(0, 3);
    expect(wheel[1]).toBeLessThan(-0.1);
    expect(wheel[2]).toBeGreaterThan(0.25);
  });
});
