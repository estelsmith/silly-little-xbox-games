import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, describe, expect, it } from "vitest";

import { createFarMesh, IndexLodSwitch, simplifyIndices } from "./meshSimplify.ts";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const run of cleanups.splice(0)) run();
});

/** A closed ball with a UV seam, so vertices are doubled along one meridian and at the poles. */
function ball(): Mesh {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  cleanups.push(() => {
    scene.dispose();
    engine.dispose();
  });
  return CreateSphere("ball", { diameter: 2, segments: 16 }, scene);
}

function positionsOf(mesh: Mesh): Float32Array {
  return new Float32Array(mesh.getVerticesData(VertexBuffer.PositionKind) ?? []);
}

/** Signed volume; a hole or a flipped face changes it. */
function volume(positions: ArrayLike<number>, indices: ArrayLike<number>): number {
  let six = 0;
  const at = (i: number, k: number): number => positions[(indices[i] ?? 0) * 3 + k] ?? 0;
  for (let i = 0; i < indices.length; i += 3) {
    six +=
      at(i, 0) * (at(i + 1, 1) * at(i + 2, 2) - at(i + 1, 2) * at(i + 2, 1)) -
      at(i, 1) * (at(i + 1, 0) * at(i + 2, 2) - at(i + 1, 2) * at(i + 2, 0)) +
      at(i, 2) * (at(i + 1, 0) * at(i + 2, 1) - at(i + 1, 1) * at(i + 2, 0));
  }
  return Math.abs(six / 6);
}

/** Edges, by position, that do not have exactly one neighbour running the other way. */
function openEdges(positions: ArrayLike<number>, indices: ArrayLike<number>): number {
  const key = (v: number): string =>
    [0, 1, 2]
      .map((k) => (positions[v * 3 + k] ?? 0).toFixed(4).replace("-0.0000", "0.0000"))
      .join();
  const count = new Map<string, number>();
  for (let i = 0; i < indices.length; i += 3) {
    const tri = [0, 1, 2].map((k) => key(indices[i + k] ?? 0));
    if (new Set(tri).size < 3) continue;
    for (let k = 0; k < 3; k += 1) {
      const [a = "", b = ""] = [tri[k], tri[(k + 1) % 3]];
      const [edge, dir] = a < b ? [`${a}|${b}`, 1] : [`${b}|${a}`, -1];
      count.set(edge, (count.get(edge) ?? 0) + dir);
    }
  }
  return [...count.values()].filter((n) => n !== 0).length;
}

describe("simplifyIndices", () => {
  it("removes most triangles without opening holes along the UV seam or changing the shape", () => {
    const mesh = ball();
    const positions = positionsOf(mesh);
    const full = mesh.getIndices() ?? [];
    expect(openEdges(positions, full)).toBe(0);

    const target = Math.round((full.length / 3) * 0.3);
    const far = simplifyIndices(positions, full, target);
    expect(far.length / 3).toBeLessThan(target * 1.15);
    expect(far.length).toBeGreaterThan(0);
    expect(Math.max(...far)).toBeLessThan(positions.length / 3);
    expect(openEdges(positions, far)).toBe(0);
    expect(volume(positions, far) / volume(positions, full)).toBeGreaterThan(0.93);
  });
});

describe("createFarMesh", () => {
  it("copies only the vertices it still uses and shares the material", () => {
    const mesh = ball();
    mesh.position.set(1, 2, 3);
    const far = createFarMesh(mesh, "ball-far", 0.3);
    expect(far).not.toBeNull();
    expect(far?.getTotalVertices()).toBeLessThan(mesh.getTotalVertices() * 0.6);
    expect(far?.isVerticesDataPresent(VertexBuffer.UVKind)).toBe(true);
    expect(far?.position.equals(mesh.position)).toBe(true);
    expect(far?.material).toBe(mesh.material);
  });
});

describe("IndexLodSwitch", () => {
  it("draws the short index range when far, and the whole model again when near", () => {
    const mesh = ball();
    const full = mesh.getTotalIndices();
    const lod = IndexLodSwitch.attach(mesh, 0.3);
    const drawn = (): [number, number] => [
      mesh.subMeshes[0]?.indexStart ?? -1,
      mesh.subMeshes[0]?.indexCount ?? -1,
    ];
    expect(drawn()).toEqual([0, full]);
    lod?.setFar(true);
    const [start, count] = drawn();
    expect(start).toBe(full);
    expect(count).toBeLessThan(full * 0.4);
    expect(start + count).toBe(mesh.getTotalIndices());
    lod?.setFar(false);
    expect(drawn()).toEqual([0, full]);
  });

  it("appends the far triangles once per geometry, however many copies share it", () => {
    const mesh = ball();
    const copy = mesh.clone("copy");
    IndexLodSwitch.attach(mesh, 0.3);
    const total = mesh.getTotalIndices();
    const second = IndexLodSwitch.attach(copy, 0.3);
    expect(copy.getTotalIndices()).toBe(total);
    second?.setFar(true);
    expect(mesh.subMeshes[0]?.indexStart).toBe(0);
    expect((copy.subMeshes[0]?.indexStart ?? 0) + (copy.subMeshes[0]?.indexCount ?? 0)).toBe(total);
  });
});
