import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";

/** Saw trap and mortar, the two defences without a model file: vertex-coloured, one draw per part. */

type Rgb = readonly [number, number, number];
type Triple = readonly [number, number, number];

const GUNMETAL: Rgb = [0.11, 0.12, 0.13];
const STEEL: Rgb = [0.3, 0.32, 0.34];
const OLIVE: Rgb = [0.17, 0.2, 0.12];
const HAZARD_YELLOW: Rgb = [0.62, 0.42, 0.05];
const RUBBER: Rgb = [0.04, 0.04, 0.045];
const DRIED_BLOOD: Rgb = [0.2, 0.03, 0.02];

/** The tube leans this far forward; the legs in the base are made to meet it. */
export const MORTAR_TUBE_TILT_RAD = 0.48;
export const MORTAR_TUBE_REST_Y = 0.72;
export const MORTAR_TUBE_Z = 0.12;

const paint = (mesh: Mesh, [r, g, b]: Rgb): Mesh => {
  const count = mesh.getTotalVertices();
  const colors = new Float32Array(count * 4);
  for (let i = 0; i < count; i += 1) colors.set([r, g, b, 1], i * 4);
  mesh.setVerticesData(VertexBuffer.ColorKind, colors, false);
  return mesh;
};

const merge = (name: string, parts: Mesh[]): Mesh => {
  for (const part of parts) part.computeWorldMatrix(true);
  const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
  if (!merged) throw new Error(`could not merge ${name}`);
  merged.name = name;
  return merged;
};

const box = (scene: Scene, size: Triple, at: Triple, color: Rgb): Mesh => {
  const mesh = CreateBox("fort-part", { width: size[0], height: size[1], depth: size[2] }, scene);
  mesh.position.set(...at);
  return paint(mesh, color);
};

const rod = (scene: Scene, from: Triple, to: Triple, diameter: number, color: Rgb): Mesh => {
  const a = new Vector3(...from);
  const b = new Vector3(...to);
  const along = b.subtract(a);
  const mesh = CreateCylinder(
    "fort-part",
    { height: along.length(), diameter, tessellation: 8 },
    scene,
  );
  mesh.position.copyFrom(a.add(b).scale(0.5));
  mesh.rotationQuaternion = Quaternion.FromUnitVectorsToRef(
    Vector3.Up(),
    along.normalize(),
    new Quaternion(),
  );
  return paint(mesh, color);
};

/** Low steel bed with hazard stripes, two blade spindles and the motor between them. */
export function createSawTrapHousing(name: string, scene: Scene): Mesh {
  const parts = [
    box(scene, [2.2, 0.2, 0.6], [0, -0.02, 0], GUNMETAL),
    box(scene, [2.36, 0.06, 0.78], [0, -0.13, 0], STEEL),
    box(scene, [0.34, 0.24, 0.42], [0, 0.18, -0.06], OLIVE),
    box(scene, [0.36, 0.05, 0.1], [0, 0.23, 0.12], HAZARD_YELLOW),
  ];
  for (let i = 0; i < 12; i += 1) {
    const x = -1.01 + i * (2.02 / 11);
    const color = i % 2 === 0 ? HAZARD_YELLOW : RUBBER;
    parts.push(box(scene, [0.184, 0.14, 0.03], [x, -0.02, 0.31], color));
    parts.push(box(scene, [0.184, 0.14, 0.03], [x, -0.02, -0.31], color));
  }
  for (const side of [-1, 1]) {
    parts.push(rod(scene, [side * 0.62, 0.06, 0.16], [side * 0.62, 0.24, 0.16], 0.16, STEEL));
    parts.push(rod(scene, [side * 1.1, -0.2, 0.3], [side * 1.1, 0.02, 0.3], 0.09, STEEL));
    parts.push(rod(scene, [side * 1.1, -0.2, -0.3], [side * 1.1, 0.02, -0.3], 0.09, STEEL));
  }
  return merge(name, parts);
}

/** Toothed circular blade lying flat, so it reads as a saw while it spins about Y. */
export function createSawBlade(name: string, scene: Scene): Mesh {
  const teeth = 18;
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const add = (r: number, angle: number, y: number, color: Rgb, up: number): number => {
    positions.push(Math.cos(angle) * r, y, Math.sin(angle) * r);
    normals.push(0, up, 0);
    colors.push(...color, 1);
    return positions.length / 3 - 1;
  };
  for (const up of [1, -1]) {
    const y = up * 0.012;
    const face = (a: number, b: number, c: number): void => {
      if (up > 0) indices.push(a, b, c);
      else indices.push(a, c, b);
    };
    for (let i = 0; i < teeth; i += 1) {
      const a0 = (i / teeth) * Math.PI * 2;
      const a1 = ((i + 1) / teeth) * Math.PI * 2;
      const plate: Rgb = i % 7 < 2 ? DRIED_BLOOD : STEEL;
      const hub = add(0, 0, y, GUNMETAL, up);
      const inner0 = add(0.16, a0, y, GUNMETAL, up);
      const inner1 = add(0.16, a1, y, GUNMETAL, up);
      face(hub, inner0, inner1);
      const ring0 = add(0.16, a0, y, plate, up);
      const ring1 = add(0.16, a1, y, plate, up);
      const root0 = add(0.43, a0, y, plate, up);
      const root1 = add(0.43, a1, y, plate, up);
      face(ring0, root0, root1);
      face(ring0, root1, ring1);
      // Each tooth leans into the spin and ends in a point
      const tip = add(0.56, a1 + 0.04, y, [0.5, 0.52, 0.54], up);
      face(root0, tip, root1);
    }
  }
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.colors = colors;
  data.indices = indices;
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh, false);
  return mesh;
}

/** Base plate, bipod and two spare shells; the origin is 0.12 m above the ground. */
export function createMortarBase(name: string, scene: Scene): Mesh {
  const plate = CreateCylinder(
    "fort-part",
    { height: 0.1, diameterTop: 0.86, diameterBottom: 1.02, tessellation: 10 },
    scene,
  );
  plate.position.set(0, -0.07, -0.16);
  const collarY = MORTAR_TUBE_REST_Y - 0.12 + Math.cos(MORTAR_TUBE_TILT_RAD) * 0.36;
  const collarZ = MORTAR_TUBE_Z + Math.sin(MORTAR_TUBE_TILT_RAD) * 0.36;
  const parts = [
    paint(plate, OLIVE),
    rod(scene, [0, -0.04, -0.28], [0, 0.12, -0.2], 0.3, GUNMETAL),
    rod(scene, [-0.46, 0.14, 0.72], [0.46, 0.14, 0.72], 0.035, GUNMETAL),
    rod(scene, [-0.17, collarY, collarZ], [0.17, collarY, collarZ], 0.12, STEEL),
  ];
  for (const side of [-1, 1]) {
    parts.push(
      rod(scene, [side * 0.56, -0.1, 0.84], [side * 0.1, collarY, collarZ], 0.06, GUNMETAL),
      box(scene, [0.18, 0.04, 0.18], [side * 0.56, -0.1, 0.84], STEEL),
    );
  }
  for (const [x, z] of [
    [0.82, -0.1],
    [0.98, 0.12],
  ] as const) {
    const nose = CreateCylinder(
      "fort-part",
      { height: 0.16, diameterTop: 0.03, diameterBottom: 0.15, tessellation: 8 },
      scene,
    );
    nose.position.set(x, 0.32, z);
    parts.push(
      rod(scene, [x, -0.1, z], [x, 0.24, z], 0.15, OLIVE),
      rod(scene, [x, 0.16, z], [x, 0.2, z], 0.156, HAZARD_YELLOW),
      paint(nose, GUNMETAL),
    );
  }
  return merge(name, parts);
}

/** Open steel tube along Y, 1.48 m long and centred on its middle. */
export function createMortarTube(name: string, scene: Scene): Mesh {
  const bore = CreateCylinder(
    "fort-part",
    { height: 0.02, diameter: 0.22, tessellation: 12 },
    scene,
  );
  bore.position.y = 0.745;
  return merge(name, [
    rod(scene, [0, -0.74, 0], [0, 0.74, 0], 0.27, OLIVE),
    rod(scene, [0, 0.64, 0], [0, 0.745, 0], 0.32, GUNMETAL),
    rod(scene, [0, 0.3, 0], [0, 0.42, 0], 0.32, STEEL),
    rod(scene, [0, -0.74, 0], [0, -0.58, 0], 0.33, GUNMETAL),
    rod(scene, [0, 0.5, 0], [0, 0.54, 0], 0.278, HAZARD_YELLOW),
    paint(bore, RUBBER),
  ]);
}
